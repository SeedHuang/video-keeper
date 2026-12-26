import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { SidecarLogger } from '../src/http/types.ts'
import {
  declaresCapabilities,
  ProviderError,
  providerDetail,
  providerDownload,
  providerSearch,
  type ProviderFetch,
  type SubtitleProvider,
} from '../src/subtitle/provider.ts'
import { ASSRT_LIMIT_PER_MIN, ASSRT_WINDOW_MS, AssrtProvider, assrtQueryText } from '../src/subtitle/providers/assrt.ts'

const TOKEN = 'assrt-token-9f3c2b'
const SRT = '1\n00:00:01,000 --> 00:00:03,000\n流浪地球\n'

const SEARCH_BODY = JSON.stringify({
  status: 0,
  sub: {
    subs: [
      {
        id: 101,
        native_name: '流浪地球',
        langdesc: '简体&英文',
        videoname: 'The.Wandering.Earth.2019.1080p.BluRay',
        hash: 'abc123',
      },
      { id: 102, native_name: '流浪地球', langdesc: '繁體', videoname: 'The.Wandering.Earth.2019.2160p' },
    ],
  },
})

const DETAIL_BODY = JSON.stringify({
  status: 0,
  sub: {
    subs: [
      {
        id: 101,
        native_name: '流浪地球',
        langdesc: '简体',
        videoname: 'The.Wandering.Earth.2019.1080p.BluRay',
        hash: 'abc123',
        lang: 'chs',
        filelist: [
          {
            s: '45KB',
            f: 'The.Wandering.Earth.2019.1080p.BluRay.cht.ass',
            url: 'http://file0.assrt.net/onthefly/101/-/2/x.cht.ass?api=1',
          },
          {
            s: '45KB',
            f: 'The.Wandering.Earth.2019.1080p.BluRay.chs.ass',
            url: 'http://file0.assrt.net/onthefly/101/-/1/x.chs.ass?api=1',
          },
        ],
      },
    ],
  },
})

interface FakeReply {
  status?: number
  body?: string
  bytes?: Uint8Array
}

function fakeFetch(handler: (url: string) => FakeReply): { fetchImpl: ProviderFetch; calls: string[] } {
  const calls: string[] = []
  const fetchImpl: ProviderFetch = async (url) => {
    calls.push(url)
    const out = handler(url)
    return {
      status: out.status ?? 200,
      text: async () => out.body ?? '',
      bytes: async () => out.bytes ?? new Uint8Array(),
    }
  }
  return { fetchImpl, calls }
}

function memoryLogger(): { logger: SidecarLogger; lines: string[] } {
  const lines: string[] = []
  const push = (message: string, meta?: Record<string, unknown>): void => {
    lines.push(`${message} ${JSON.stringify(meta ?? {})}`)
  }
  return { logger: { info: push, warn: push, error: push }, lines }
}

function walk(dir: string): string[] {
  const out: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) out.push(...walk(full))
    else if (entry.name.endsWith('.ts')) out.push(full)
  }
  return out
}

function stubProvider(calls: string[], name: string): SubtitleProvider {
  const meta = { needsToken: true, limitPerMin: 5, quota: { limitPerMin: 5, windowMs: 60000 }, languages: ['zh'] }
  return {
    ...meta,
    search: async () => {
      calls.push(`search:${name}`)
      return []
    },
    detail: async () => {
      calls.push(`detail:${name}`)
      return {
        providerSubId: 'x',
        title: 'x',
        lang: 'zh',
        release: null,
        fileName: null,
        hash: null,
        downloadUrl: 'https://example.com/x.zip',
      }
    },
    download: async () => {
      calls.push(`download:${name}`)
      return { bytes: new Uint8Array([1]), fileName: null }
    },
  }
}

test('P5 TC-B3-04 assrt provider implements three methods, token only in request', async () => {
  const fake = fakeFetch((url) => {
    if (url.includes('/sub/search')) return { body: SEARCH_BODY }
    if (url.includes('/sub/detail')) return { body: DETAIL_BODY }
    if (url.includes('/sub/download') || url.includes('file0.assrt.net')) {
      return { bytes: new Uint8Array(Buffer.from(SRT, 'utf8')) }
    }
    return { status: 404, body: '' }
  })
  const provider = new AssrtProvider({ token: TOKEN, fetch: fake.fetchImpl })

  const found = await provider.search({ title: '流浪地球', year: 2019 })
  assert.equal(found.length, 2, 'three methods implemented：search 可用')
  assert.equal(found[0].providerSubId, '101')
  assert.equal(found[0].lang, 'chs', '简体 → chs')
  assert.equal(found[1].lang, 'cht', '繁體 → cht')
  assert.equal(found[0].hash, 'abc123')

  const detail = await provider.detail(found[0].providerSubId)
  assert.equal(detail.providerSubId, '101')
  assert.ok(detail.downloadUrl.includes('x.chs.ass'), 'detail 从 filelist 选简体文件并给出直链')
  assert.equal(detail.lang, 'chs', '详情语言按选中文件名为准')
  assert.equal(detail.fileName, 'The.Wandering.Earth.2019.1080p.BluRay.chs.ass')

  const payload = await provider.download(detail.downloadUrl)
  assert.equal(Buffer.from(payload.bytes).toString('utf8'), SRT, 'three methods implemented：download 可用')

  assert.equal(fake.calls.length, 3, '三个方法各被调用一次')
  const searchUrl = new URL(fake.calls[0])
  assert.equal(searchUrl.searchParams.get('q'), assrtQueryText({ title: '流浪地球', year: 2019 }), 'search 入参含片名与年份')
  assert.ok(searchUrl.searchParams.get('q')?.includes('2019'))
  assert.equal(new URL(fake.calls[1]).searchParams.get('id'), '101', 'detail 入参是 provider 内部 id')
  assert.ok(fake.calls[2].includes('x.chs.ass'), 'download 入参是详情给出的直链')

  for (const call of fake.calls) assert.ok(call.includes('token='), 'token only in request：请求里带 token')
  const persisted = JSON.stringify({ found, detail })
  assert.equal(persisted.includes(TOKEN), false, 'token only in request：返回体里没有 token')

  const failing = new AssrtProvider({
    token: TOKEN,
    fetch: async () => {
      throw new Error('getaddrinfo ENOTFOUND api.assrt.net')
    },
  })
  await assert.rejects(
    () => failing.search({ title: '流浪地球' }),
    (err: unknown) =>
      err instanceof ProviderError &&
      err.kind === 'network' &&
      !/ENOTFOUND|getaddrinfo/.test((err as Error).message),
    '网络错误翻译成 network，不透传上游英文原文',
  )
})

test('P5 TC-B3-05 no provider branch upstream', async () => {
  const srcRoot = fileURLToPath(new URL('../src', import.meta.url))
  const branch = /provider\s*===?\s*['"]assrt['"]|['"]assrt['"]\s*===?\s*provider/
  const files = walk(srcRoot)
  const branchHits = files.filter((file) => branch.test(readFileSync(file, 'utf8')))
  assert.deepEqual(branchHits, [], 'src 内没有按 provider 名分支的代码')

  const assrtImport = files
    .filter((file) => !file.includes(`${join('subtitle', 'providers')}`))
    .filter((file) => /from\s+['"].*providers\/assrt\.ts['"]/.test(readFileSync(file, 'utf8')))
  assert.deepEqual(assrtImport, [], '适配层之外没有 import assrt')

  const calls: string[] = []
  const first = stubProvider(calls, 'assrt-fake')
  const second = stubProvider(calls, 'other-fake')
  for (const provider of [first, second]) {
    await providerSearch(provider, { title: 'x', year: 2019 })
    await providerDetail(provider, '1')
    await providerDownload(provider, 'https://example.com/x.zip')
  }
  assert.deepEqual(
    calls,
    ['search:assrt-fake', 'detail:assrt-fake', 'download:assrt-fake', 'search:other-fake', 'detail:other-fake', 'download:other-fake'],
    'no provider branch upstream：两个 provider 走同一条函数路径',
  )
})

test('P5 TC-B3-06 provider declares capabilities, token never logged', async () => {
  const fake = fakeFetch((url) => {
    if (url.includes('/sub/search')) return { body: SEARCH_BODY }
    return { status: 401, body: '{"status":40101}' }
  })
  const { logger, lines } = memoryLogger()
  const provider = new AssrtProvider({ token: TOKEN, fetch: fake.fetchImpl, logger })

  assert.equal(provider.needsToken, true, 'provider declares capabilities：needsToken')
  assert.equal(provider.limitPerMin, ASSRT_LIMIT_PER_MIN, 'provider declares capabilities：limitPerMin')
  assert.equal(provider.limitPerMin, 5)
  assert.ok(provider.quota.limitPerMin > 0 && provider.quota.windowMs === ASSRT_WINDOW_MS, 'provider declares capabilities：quota')
  assert.ok(provider.languages.length > 0, 'provider declares capabilities：languages')
  assert.equal(declaresCapabilities(provider), true)

  await provider.search({ title: '流浪地球', year: 2019 })
  await assert.rejects(
    () => provider.detail('101'),
    (err: unknown) => err instanceof ProviderError && err.kind === 'auth',
    '401 → auth 分类',
  )
  assert.ok(lines.length >= 2, '请求与错误路径都打了日志')
  for (const line of lines) {
    assert.equal(line.includes(TOKEN), false, 'token 明文在日志行里命中 0')
  }
  assert.ok(lines.some((line) => line.includes('token=***')), '日志里 token 被抹成 ***')

  const empty = fakeFetch(() => ({ body: SEARCH_BODY }))
  const disabled = new AssrtProvider({ token: '', fetch: empty.fetchImpl })
  await assert.rejects(() => disabled.search({ title: '流浪地球' }), /token/, '空 token 连 URL 都不拼')
  assert.equal(empty.calls.length, 0, '空 token 不发请求')
})
