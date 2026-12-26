import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ensureDatabases } from '../src/main/db/migrate.ts'
import { ensureLeafIp, ensureSeriesRoot } from '../src/main/library/deepseek-sync/merge.ts'
import { readMergeOverride, writeMergeOverride } from '../src/main/library/merge.ts'
import { CoverService, coverFilePath, COVER_ROUTE_PREFIX } from '../src/main/library/covers/service.ts'

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46])

function jsonResponse(value: unknown): Response {
  return new Response(JSON.stringify(value), { status: 200, headers: { 'content-type': 'application/json' } })
}

function imageResponse(bytes: Buffer, type = 'image/jpeg'): Response {
  const copy = new Uint8Array(bytes)
  return new Response(copy.buffer as ArrayBuffer, { status: 200, headers: { 'content-type': type } })
}

async function setup(opts: { kugou?: boolean; poster?: string | null; tmdbToken?: string | null } = {}) {
  const dataRoot = mkdtempSync(join(tmpdir(), 'keeper-cover-svc-'))
  const mediaRoot = join(dataRoot, 'media-root')
  mkdirSync(join(mediaRoot, 'media', 'music'), { recursive: true })
  const audioRel = 'media/music/告白气球.mp3'
  writeFileSync(join(mediaRoot, ...audioRel.split('/')), Buffer.from('audio'))
  ensureDatabases(dataRoot)
  const db = new DatabaseSync(join(dataRoot, 'library.db'))
  const ipId = ensureLeafIp(db, { kind: 'music', title: '告白气球', year: 2016, now: 1 })
  db.prepare(
    `INSERT INTO library_file (id, path, kind, format, size_bytes, mtime, state, created_at, updated_at)
     VALUES ('f1', ?, 'audio', 'mp3', 5, 1, 'usable', 1, 1)`,
  ).run(audioRel)
  db.prepare("INSERT INTO library_binding (material_id, ip_id, role, ord) VALUES ('f1', ?, 'primary', 1)").run(ipId)
  db.prepare("INSERT INTO library_person (id, name, is_character, updated_at) VALUES ('p1', '周杰伦', 0, 1)").run()
  db.prepare("INSERT INTO library_credit (ip_id, person_id, role, ord) VALUES (?, 'p1', 'voicer', 1)").run(ipId)
  if (opts.poster !== undefined && opts.poster !== null) {
    db.prepare('UPDATE library_ip SET poster = ? WHERE id = ?').run(opts.poster, ipId)
    writeMergeOverride(db, ipId, { title: '告白气球', year: 2016, poster: opts.poster, source: 'deepseek', at: 1 })
  }
  let kugouEnabled = opts.kugou === true
  const coversDir = join(dataRoot, 'cache', 'covers')
  return {
    db,
    ipId,
    dataRoot,
    mediaRoot,
    coversDir,
    setKugou: (v: boolean) => {
      kugouEnabled = v
    },
    make: (fetchImpl: typeof fetch) =>
      new CoverService({
        db,
        coversDir,
        getResourceRoot: () => mediaRoot,
        isKugouEnabled: () => kugouEnabled,
        getTmdbToken: () => opts.tmdbToken ?? null,
        fetchImpl,
        now: () => 999,
        timeoutMs: 1000,
        ffmpegPath: null,
      }),
  }
}

function onlineFetch(opts: {
  itunes?: unknown[]
  mb?: unknown[]
  kugou?: unknown[]
  imageUrl?: (url: string) => Response | null
  calls?: string[]
}): typeof fetch {
  return (async (input: string) => {
    const url = String(input)
    opts.calls?.push(url)
    if (url.includes('itunes.apple.com')) return jsonResponse({ results: opts.itunes ?? [] })
    if (url.includes('musicbrainz.org')) return jsonResponse({ recordings: opts.mb ?? [] })
    if (url.includes('mobilecdn.kugou.com')) return jsonResponse({ data: { info: opts.kugou ?? [] } })
    const img = opts.imageUrl?.(url)
    if (img) return img
    return new Response('not found', { status: 404 })
  }) as unknown as typeof fetch
}

test('TC-COVER-S1 本地同目录封面优先，写入 poster 与 override，且不再请求在线源', async () => {
  const env = await setup()
  writeFileSync(join(env.mediaRoot, 'media', 'music', 'Folder.jpg'), JPEG)
  const calls: string[] = []
  const svc = env.make(
    onlineFetch({
      calls,
      itunes: [{ trackName: '告白气球', artistName: '周杰伦', artworkUrl100: 'https://is1/100x100bb.jpg' }],
    }),
  )
  const r = await svc.resolveForIp(env.ipId)
  assert.equal(r.ok, true)
  assert.equal(r.source, 'local')
  assert.equal(r.poster, `${COVER_ROUTE_PREFIX}${env.ipId}`)
  assert.equal(calls.length, 0, '本地命中不应发在线请求')
  const row = env.db.prepare('SELECT poster FROM library_ip WHERE id = ?').get(env.ipId) as { poster: string }
  assert.equal(row.poster, `${COVER_ROUTE_PREFIX}${env.ipId}`)
  const file = coverFilePath(env.coversDir, env.ipId)
  assert.ok(file && existsSync(file))
  assert.deepEqual(readFileSync(file!), JPEG)
})

test('TC-COVER-S9 外部海报地址兜底：豆瓣图片带 Referer 下载并转本地缓存', async () => {
  const env = await setup({ poster: 'https://img9.doubanio.com/view/photo/m_ratio_poster/public/p2934488566.jpg' })
  let sawReferer = false
  const svc = env.make((async (input: string, init?: RequestInit) => {
    const url = String(input)
    if (url.includes('doubanio.com')) {
      const headers = (init?.headers ?? {}) as Record<string, string>
      sawReferer = headers.referer === 'https://movie.douban.com/'
      return sawReferer ? imageResponse(JPEG) : new Response('teapot', { status: 418 })
    }
    return new Response('not found', { status: 404 })
  }) as unknown as typeof fetch)
  const r = await svc.resolveForIp(env.ipId)
  assert.equal(r.ok, true)
  assert.equal(r.source, 'local')
  assert.equal(r.poster, `${COVER_ROUTE_PREFIX}${env.ipId}`)
  assert.equal(sawReferer, true, '豆瓣图片请求必须带 Referer 绕过防盗链')
  assert.ok(coverFilePath(env.coversDir, env.ipId))
})

test('TC-COVER-S2 iTunes 命中：下载封面并同步更新 mergeOverride.poster', async () => {
  const env = await setup({ poster: 'https://model.example/old.jpg' })
  const calls: string[] = []
  const artUrl = 'https://is1-ssl.mzstatic.com/image/thumb/a/600x600bb.jpg'
  const svc = env.make(
    onlineFetch({
      calls,
      itunes: [
        {
          trackName: '告白气球',
          artistName: '周杰伦',
          artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/a/100x100bb.jpg',
        },
      ],
      imageUrl: (url) => (url === artUrl ? imageResponse(JPEG) : null),
    }),
  )
  const r = await svc.resolveForIp(env.ipId)
  assert.equal(r.ok, true)
  assert.equal(r.source, 'itunes')
  assert.ok(calls.some((u) => u.includes('itunes.apple.com')))
  assert.ok(calls.includes(artUrl))
  assert.ok(!calls.some((u) => u.includes('kugou')))
  const override = readMergeOverride(env.db, env.ipId)
  assert.equal(override?.poster, `${COVER_ROUTE_PREFIX}${env.ipId}`)
})

test('TC-COVER-S3 酷狗是可选兜底：关闭时不请求；打开后才在 iTunes/MusicBrainz 无果时兜底', async () => {
  const sample = [
    {
      songname: '告白气球',
      singername: '周杰伦',
      trans_param: { union_cover: 'http://imge.kugou.com/stdmusic/{size}/x.jpg' },
    },
  ]
  const coverUrl = 'https://imge.kugou.com/stdmusic/400/x.jpg'

  // 默认关闭：不请求酷狗
  const off = await setup({ kugou: false })
  const offCalls: string[] = []
  const offSvc = off.make(
    onlineFetch({
      calls: offCalls,
      kugou: sample,
      imageUrl: (url) => (url === coverUrl ? imageResponse(JPEG) : null),
    }),
  )
  const offRes = await offSvc.resolveForIp(off.ipId)
  assert.equal(offRes.ok, false)
  assert.equal(offRes.poster, null)
  assert.ok(!offCalls.some((u) => u.includes('kugou')), '开关关闭时绝不请求酷狗')
  assert.equal(coverFilePath(off.coversDir, off.ipId), null)

  // 打开：iTunes/MB 无结果后走酷狗兜底
  const on = await setup({ kugou: true })
  const onCalls: string[] = []
  const onSvc = on.make(
    onlineFetch({
      calls: onCalls,
      kugou: sample,
      imageUrl: (url) => (url === coverUrl ? imageResponse(JPEG) : null),
    }),
  )
  const onRes = await onSvc.resolveForIp(on.ipId)
  assert.equal(onRes.ok, true)
  assert.equal(onRes.source, 'kugou')
  assert.equal(onRes.poster, `${COVER_ROUTE_PREFIX}${on.ipId}`)
  const ki = onCalls.findIndex((u) => u.includes('itunes.apple.com'))
  const km = onCalls.findIndex((u) => u.includes('musicbrainz.org'))
  const kk = onCalls.findIndex((u) => u.includes('kugou'))
  assert.ok(ki >= 0 && km > ki && kk > km, '顺序为 iTunes → MusicBrainz → 酷狗')
  assert.ok(onCalls.includes(coverUrl))
})

test('TC-COVER-S4 MusicBrainz/Cover Art Archive 兜底命中', async () => {
  const env = await setup()
  const art = 'https://coverartarchive.org/release/rel-1/front-500'
  const svc = env.make(
    onlineFetch({
      mb: [{ score: 100, title: '告白气球', releases: [{ id: 'rel-1' }] }],
      imageUrl: (url) => (url === art ? imageResponse(JPEG) : null),
    }),
  )
  const r = await svc.resolveForIp(env.ipId)
  assert.equal(r.ok, true)
  assert.equal(r.source, 'musicbrainz')
})

test('TC-COVER-S5 非法图片/HTML 拒绝落库；已有本地封面再次解析直接命中缓存', async () => {
  const env = await setup()
  const svc = env.make(
    onlineFetch({
      itunes: [{ trackName: '告白气球', artistName: '周杰伦', artworkUrl100: 'https://is1/100x100bb.jpg' }],
      imageUrl: () => new Response('<html>bad</html>', { status: 200, headers: { 'content-type': 'text/html' } }),
    }),
  )
  const bad = await svc.resolveForIp(env.ipId)
  assert.equal(bad.ok, false)
  assert.equal(coverFilePath(env.coversDir, env.ipId), null)

  // 写入合法封面后再次解析：直接返回缓存，不再请求网络
  writeFileSync(join(env.mediaRoot, 'media', 'music', 'cover.jpg'), JPEG)
  const calls: string[] = []
  const localSvc = env.make(onlineFetch({ calls }))
  const first = await localSvc.resolveForIp(env.ipId)
  assert.equal(first.ok, true)
  const second = await localSvc.resolveForIp(env.ipId)
  assert.equal(second.ok, true)
  assert.equal(second.source, 'cache')
  assert.equal(calls.length, 0)
})

test('TC-COVER-S6 影视 IP 走 TMDB（有令牌时），无令牌不发请求也不误用音乐源', async () => {
  // 有令牌：movie 命中 TMDB 且不请求 iTunes/MusicBrainz/酷狗
  const env = await setup({ tmdbToken: 'tmdb-read-token' })
  const movieId = ensureLeafIp(env.db, { kind: 'movie', title: '九门', year: 2026, now: 1 })
  env.db.prepare("UPDATE library_ip SET foreign_name = 'The Nine Gates' WHERE id = ?").run(movieId)
  const calls: string[] = []
  const posterUrl = 'https://image.tmdb.org/t/p/w500/nine.jpg'
  const fakeFetch = (async (input: string, init?: RequestInit) => {
    const url = String(input)
    calls.push(url)
    if (url.startsWith('https://api.themoviedb.org/3/search/movie?')) {
      const headers = new Headers(init?.headers)
      assert.equal(headers.get('authorization'), 'Bearer tmdb-read-token')
      return jsonResponse({
        results: [{ title: '九门', release_date: '2026-01-01', poster_path: '/nine.jpg' }],
      })
    }
    if (url === posterUrl) return imageResponse(JPEG)
    return new Response('not found', { status: 404 })
  }) as unknown as typeof fetch
  const svc = env.make(fakeFetch)
  const r = await svc.resolveForIp(movieId)
  assert.equal(r.ok, true)
  assert.equal(r.source, 'tmdb')
  assert.equal(r.poster, `${COVER_ROUTE_PREFIX}${movieId}`)
  assert.ok(!calls.some((u) => u.includes('itunes.apple.com')))
  assert.ok(!calls.some((u) => u.includes('kugou')))
  assert.ok(!calls.some((u) => u.includes('musicbrainz')))

  // 无令牌：影视仍可查豆瓣（免令牌），但不调用 TMDB 或音乐源
  const noTokenEnv = await setup()
  const movie2 = ensureSeriesRoot(noTokenEnv.db, { title: '九门', year: 2026, now: 1 })
  const noTokenCalls: string[] = []
  const noTokenSvc = noTokenEnv.make(onlineFetch({ calls: noTokenCalls }))
  const r2 = await noTokenSvc.resolveForIp(movie2)
  assert.equal(r2.ok, false)
  assert.ok(noTokenCalls.length > 0 && noTokenCalls.every((u) => u.includes('movie.douban.com')))

  // 非封面覆盖类型：直接跳过，不发任何请求
  const videoId = ensureLeafIp(noTokenEnv.db, { kind: 'shortVideo', title: '片段', year: null, now: 1 })
  const callsBeforeSkip = noTokenCalls.length
  const r3 = await noTokenSvc.resolveForIp(videoId)
  assert.equal(r3.ok, false)
  assert.equal(noTokenCalls.length, callsBeforeSkip)
})

test('TC-COVER-S10 影视作品不把旧 PNG 视频帧缓存当封面，重新走 TMDB 自愈', async () => {
  const env = await setup({ tmdbToken: 'tmdb-read-token' })
  const movieId = ensureLeafIp(env.db, { kind: 'movie', title: '鹿鼎记Ⅱ：神龙教', year: 1992, now: 1 })
  env.db.prepare("UPDATE library_ip SET foreign_name = 'Royal Tramp II' WHERE id = ?").run(movieId)
  mkdirSync(env.coversDir, { recursive: true })
  // 模拟旧版本 ffmpeg 抽帧留下的 PNG 缓存
  writeFileSync(
    join(env.coversDir, `${movieId}.png`),
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  )
  env.db.prepare('UPDATE library_ip SET poster = ? WHERE id = ?').run(`${COVER_ROUTE_PREFIX}${movieId}`, movieId)
  let calledSearch = false
  const posterUrl = 'https://image.tmdb.org/t/p/w500/royal-tramp-ii.jpg'
  const fakeFetch = (async (input: string) => {
    const url = String(input)
    if (url.startsWith('https://api.themoviedb.org/3/search/movie?')) {
      calledSearch = true
      return jsonResponse({
        results: [{ title: 'Royal Tramp II', release_date: '1992-01-01', poster_path: '/royal-tramp-ii.jpg' }],
      })
    }
    if (url === posterUrl) return imageResponse(JPEG)
    return new Response('not found', { status: 404 })
  }) as unknown as typeof fetch
  const svc = env.make(fakeFetch)
  const r = await svc.resolveForIp(movieId)
  assert.equal(calledSearch, true, '可疑 PNG 缓存不应直接短路')
  assert.equal(r.ok, true)
  assert.equal(r.source, 'tmdb')
  assert.ok(coverFilePath(env.coversDir, movieId)?.endsWith('.jpg'), '自愈后缓存为正常 JPG 海报')
  assert.equal(existsSync(join(env.coversDir, `${movieId}.png`)), false, '旧 PNG 视频帧缓存被替换清理')
})

test('TC-COVER-S11 神龙教：豆瓣联想补封面（罗马数字标题转数字），旧 PNG 缓存被替换', async () => {
  const env = await setup()
  const movieId = ensureLeafIp(env.db, { kind: 'movie', title: '鹿鼎记Ⅱ：神龙教', year: 1992, now: 1 })
  env.db.prepare("UPDATE library_ip SET foreign_name = 'Royal Tramp II' WHERE id = ?").run(movieId)
  mkdirSync(env.coversDir, { recursive: true })
  writeFileSync(join(env.coversDir, `${movieId}.png`), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  env.db.prepare('UPDATE library_ip SET poster = ? WHERE id = ?').run(`${COVER_ROUTE_PREFIX}${movieId}`, movieId)
  const imgUrl = 'https://img9.doubanio.com/view/photo/s_ratio_poster/public/p2929349766.jpg'
  const calls: string[] = []
  let sawReferer = false
  const fakeFetch = (async (input: string, init?: RequestInit) => {
    const url = String(input)
    calls.push(url)
    if (url.startsWith('https://movie.douban.com/j/subject_suggest')) {
      if (decodeURIComponent(url).includes('鹿鼎记2')) {
        return jsonResponse([
          { title: '鹿鼎记2', sub_title: '鹿鼎記II 神龍教', year: '1992', img: imgUrl, id: '1306951' },
        ])
      }
      return jsonResponse([])
    }
    if (url === imgUrl) {
      const headers = (init?.headers ?? {}) as Record<string, string>
      sawReferer = headers.referer === 'https://movie.douban.com/'
      return imageResponse(JPEG)
    }
    return new Response('not found', { status: 404 })
  }) as unknown as typeof fetch
  const svc = env.make(fakeFetch)
  const r = await svc.resolveForIp(movieId)
  assert.equal(r.ok, true)
  assert.equal(r.source, 'douban')
  assert.equal(sawReferer, true, '豆瓣图片必须带 Referer')
  assert.ok(
    calls.some(
      (u) => u.includes('movie.douban.com/j/subject_suggest') && decodeURIComponent(u).includes('鹿鼎记2'),
    ),
  )
  assert.ok(coverFilePath(env.coversDir, movieId)?.endsWith('.jpg'))
  assert.equal(existsSync(join(env.coversDir, `${movieId}.png`)), false)
})
