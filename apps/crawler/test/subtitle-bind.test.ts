import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { deflateRawSync } from 'node:zlib'
import { recordSubtitleMaterial, withBusyRetry } from '../src/subtitle/material.ts'
import { normalizeLang, storeSubtitle, subtitleRelativePath } from '../src/subtitle/store.ts'
import {
  pickSubtitleEntry,
  readZipEntries,
  subtitleLangOf,
  ZipPathError,
  type ZipEntry,
} from '../src/subtitle/zip.ts'
import { startHarness, type Harness } from './support.ts'

const SRT_ZH = '1\n00:00:01,000 --> 00:00:03,000\n流浪地球 简体\n'
const SRT_JA = '1\n00:00:01,000 --> 00:00:03,000\n流浪地球 日本語\n'

interface ZipSeed {
  name: string
  data: string
  deflate?: boolean
}

/** 手搓最小 ZIP：本地头 + 中央目录 + EOCD，够 `readZipEntries` 读 */
export function buildZip(entries: ZipSeed[]): Uint8Array {
  const chunks: Buffer[] = []
  const central: Buffer[] = []
  let offset = 0
  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8')
    const raw = Buffer.from(entry.data, 'utf8')
    const payload = entry.deflate === true ? deflateRawSync(raw) : raw
    const method = entry.deflate === true ? 8 : 0

    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(0, 6)
    local.writeUInt16LE(method, 8)
    local.writeUInt32LE(0, 10)
    local.writeUInt32LE(0, 14)
    local.writeUInt32LE(payload.length, 18)
    local.writeUInt32LE(raw.length, 22)
    local.writeUInt16LE(nameBuf.length, 26)
    local.writeUInt16LE(0, 28)
    chunks.push(local, nameBuf, payload)

    const cd = Buffer.alloc(46)
    cd.writeUInt32LE(0x02014b50, 0)
    cd.writeUInt16LE(20, 4)
    cd.writeUInt16LE(20, 6)
    cd.writeUInt16LE(0, 8)
    cd.writeUInt16LE(method, 10)
    cd.writeUInt32LE(0, 12)
    cd.writeUInt32LE(0, 16)
    cd.writeUInt32LE(payload.length, 20)
    cd.writeUInt32LE(raw.length, 24)
    cd.writeUInt16LE(nameBuf.length, 28)
    cd.writeUInt16LE(0, 30)
    cd.writeUInt16LE(0, 32)
    cd.writeUInt16LE(0, 34)
    cd.writeUInt16LE(0, 36)
    cd.writeUInt32LE(0, 38)
    cd.writeUInt32LE(offset, 42)
    central.push(Buffer.concat([cd, nameBuf]))
    offset += local.length + nameBuf.length + payload.length
  }
  const cdBuf = Buffer.concat(central)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(0, 4)
  eocd.writeUInt16LE(0, 6)
  eocd.writeUInt16LE(entries.length, 8)
  eocd.writeUInt16LE(entries.length, 10)
  eocd.writeUInt32LE(cdBuf.length, 12)
  eocd.writeUInt32LE(offset, 16)
  eocd.writeUInt16LE(0, 20)
  return new Uint8Array(Buffer.concat([...chunks, cdBuf, eocd]))
}

function count(db: Harness['libraryDb'], table: string, where = '1 = 1'): number {
  return (db.prepare(`SELECT count(*) AS n FROM ${table} WHERE ${where}`).get() as { n: number }).n
}

test('P5 TC-B3-14 subtitle path layout and material shape', async () => {
  const h = await startHarness()
  try {
    const resourceRoot = join(h.root, 'resources')
    const stored = storeSubtitle({
      resourceRoot,
      ipId: 'ip-wandering',
      lang: 'zh',
      ext: 'srt',
      bytes: new Uint8Array(Buffer.from(SRT_ZH, 'utf8')),
    })
    assert.equal(stored.ok, true, stored.reason)
    assert.match(stored.path as string, /^media\/subtitles\/ip-wandering\/zh\.srt$/, 'subtitle path layout')
    assert.equal(stored.path, subtitleRelativePath('ip-wandering', 'zh', 'srt'))

    const absolute = join(resourceRoot, 'media', 'subtitles', 'ip-wandering', 'zh.srt')
    assert.equal(existsSync(absolute), true, '字幕文件确实存在')
    assert.ok(statSync(absolute).size > 0, '字幕文件非空')
    assert.equal(existsSync(`${absolute}.part`), false, '半成品不留')

    const material = await recordSubtitleMaterial({
      libraryDb: h.libraryDb,
      ipId: 'ip-wandering',
      path: stored.path as string,
      lang: 'zh',
      sizeBytes: Buffer.byteLength(SRT_ZH),
      now: 1_700_000_000_000,
    })
    assert.equal(material.created, true)

    const file = h.libraryDb.prepare('SELECT * FROM library_file WHERE id = ?').get(material.fileId) as Record<
      string,
      unknown
    >
    assert.equal(file.kind, 'subtitle', 'kind 为字幕类')
    assert.equal(file.lang, 'zh', 'material.lang 有值')
    assert.equal(file.probe_json, null, 'duration_ms 一类的探测值留空')
    assert.equal(file.state, 'usable')

    const binding = h.libraryDb
      .prepare('SELECT * FROM library_binding WHERE material_id = ?')
      .get(material.fileId) as Record<string, unknown>
    assert.equal(binding.role, 'subtitle', 'material_binding.role = subtitle')
    assert.equal(binding.ip_id, 'ip-wandering')

    // SQLITE_BUSY 退避：100ms 起、翻倍、3 次后放弃
    const delays: number[] = []
    let attempts = 0
    const out = await withBusyRetry(
      () => {
        attempts += 1
        if (attempts <= 2) throw new Error('SQLITE_BUSY: database is locked')
        return 'ok'
      },
      {
        sleep: async (ms) => {
          delays.push(ms)
        },
      },
    )
    assert.equal(out.value, 'ok')
    assert.equal(out.retries, 2)
    assert.deepEqual(delays, [100, 200], '退避 100ms 起')

    await assert.rejects(
      () =>
        withBusyRetry(
          () => {
            throw new Error('SQLITE_BUSY: database is locked')
          },
          { sleep: async () => {} },
        ),
      /SQLITE_BUSY/,
      '3 次退避后判失败',
    )
  } finally {
    await h.close()
  }
})

test('P5 TC-B3-15 archive picks same name only, rejects traversal', async () => {
  const h = await startHarness()
  try {
    const resourceRoot = join(h.root, 'resources')

    // 包内 3 个不同名 .srt（其中一个是 deflate）→ 只取与视频同名的 1 个
    const entries: ZipEntry[] = readZipEntries(
      buildZip([
        { name: 'movie.zh.srt', data: SRT_ZH, deflate: true },
        { name: 'other.zh.srt', data: SRT_ZH },
        { name: 'third.zh.srt', data: SRT_ZH },
      ]),
    )
    assert.equal(entries.length, 3)
    assert.equal(Buffer.from(entries[0].data).toString('utf8'), SRT_ZH, 'deflate 也能解')

    const picked = pickSubtitleEntry(entries, { videoFileName: 'movie.mkv' })
    assert.ok(picked !== null, 'archive picks same name only')
    assert.equal(picked?.name, 'movie.zh.srt', '只取与视频同名者')

    const stored = storeSubtitle({
      resourceRoot,
      ipId: 'ip-zip',
      lang: subtitleLangOf(picked?.name ?? ''),
      ext: 'srt',
      bytes: picked?.data as Uint8Array,
    })
    assert.equal(stored.ok, true, stored.reason)
    const dir = join(resourceRoot, 'media', 'subtitles', 'ip-zip')
    assert.deepEqual(
      readdirOf(dir),
      ['zh.srt'],
      'archive picks same name only：目录里只有落盘的那 1 个',
    )

    // 无同名 → no_match，不落文件
    const noName = pickSubtitleEntry(
      readZipEntries(buildZip([{ name: 'alpha.zh.srt', data: SRT_ZH }, { name: 'beta.zh.srt', data: SRT_ZH }])),
      { videoFileName: 'movie.mkv' },
    )
    assert.equal(noName, null, '包内无同名 → no_match')
    assert.equal(existsSync(join(dir, 'alpha.srt')), false)

    // 路径穿越一律拒绝
    assert.throws(
      () => readZipEntries(buildZip([{ name: '../evil.srt', data: SRT_ZH }])),
      ZipPathError,
      '含 ../ 的包内路径被拒',
    )
    assert.equal(existsSync(join(resourceRoot, 'evil.srt')), false)
    assert.equal(existsSync(join(h.root, 'evil.srt')), false)

    // 语言未知 → und 兜底，不写空 lang 的 material
    assert.equal(subtitleLangOf('movie.12345.srt'), null)
    assert.equal(normalizeLang(null), 'und')
    const undMaterial = await recordSubtitleMaterial({
      libraryDb: h.libraryDb,
      ipId: 'ip-zip',
      path: 'media/subtitles/ip-zip/und.srt',
      lang: normalizeLang(subtitleLangOf('movie.12345.srt')),
      sizeBytes: 1,
      now: 1,
    })
    const undRow = h.libraryDb.prepare('SELECT lang FROM library_file WHERE id = ?').get(undMaterial.fileId) as {
      lang: string
    }
    assert.equal(undRow.lang, 'und', '未知语种按 und 兜底，不为空')
  } finally {
    await h.close()
  }
})

test('P5 TC-B3-16 no overwrite same language, multi language kept apart', async () => {
  const h = await startHarness()
  try {
    const resourceRoot = join(h.root, 'resources')
    const first = storeSubtitle({
      resourceRoot,
      ipId: 'ip-multi',
      lang: 'zh',
      ext: 'srt',
      bytes: new Uint8Array(Buffer.from(SRT_ZH, 'utf8')),
    })
    assert.equal(first.written, true)
    const zhPath = join(resourceRoot, 'media', 'subtitles', 'ip-multi', 'zh.srt')
    const original = readFileSync(zhPath)

    const again = storeSubtitle({
      resourceRoot,
      ipId: 'ip-multi',
      lang: 'zh',
      ext: 'srt',
      bytes: new Uint8Array(Buffer.from('后来的一份\n', 'utf8')),
    })
    assert.equal(again.ok, true)
    assert.equal(again.written, false, 'no overwrite same language')
    assert.deepEqual(readFileSync(zhPath), original, '原文件字节不变')

    await recordSubtitleMaterial({
      libraryDb: h.libraryDb,
      ipId: 'ip-multi',
      path: again.path as string,
      lang: 'zh',
      sizeBytes: original.byteLength,
      now: 1,
    })
    assert.equal(count(h.libraryDb, 'library_file', "kind = 'subtitle'"), 1, '同语种不新增 material')

    // 显式替换：文件被换、物料仍 1 行
    const replaced = storeSubtitle({
      resourceRoot,
      ipId: 'ip-multi',
      lang: 'zh',
      ext: 'srt',
      bytes: new Uint8Array(Buffer.from('替换版本\n', 'utf8')),
      replace: true,
    })
    assert.equal(replaced.written, true)
    assert.equal(replaced.overwritten, true)
    assert.equal(readFileSync(zhPath, 'utf8'), '替换版本\n', '显式替换覆盖原文件')
    await recordSubtitleMaterial({
      libraryDb: h.libraryDb,
      ipId: 'ip-multi',
      path: replaced.path as string,
      lang: 'zh',
      sizeBytes: 13,
      now: 2,
    })
    assert.equal(count(h.libraryDb, 'library_file', "kind = 'subtitle'"), 1, '替换不新增重复物料')
    assert.equal(count(h.libraryDb, 'library_binding', "role = 'subtitle'"), 1)

    // 不同语种各留一份
    const ja = storeSubtitle({
      resourceRoot,
      ipId: 'ip-multi',
      lang: 'ja',
      ext: 'srt',
      bytes: new Uint8Array(Buffer.from(SRT_JA, 'utf8')),
    })
    assert.equal(ja.written, true)
    const jaPath = join(resourceRoot, 'media', 'subtitles', 'ip-multi', 'ja.srt')
    assert.equal(existsSync(jaPath), true, 'ja.srt 存在')
    assert.equal(existsSync(zhPath), true, 'zh.srt 仍在，各留一份')

    // 半成品清理：rename 抛 ENOSPC 时既不留目标也不留 .part
    const brokenPath = join(resourceRoot, 'media', 'subtitles', 'ip-multi', 'en.srt')
    const failed = storeSubtitle({
      resourceRoot,
      ipId: 'ip-multi',
      lang: 'en',
      ext: 'srt',
      bytes: new Uint8Array(Buffer.from('EN subtitle\n', 'utf8')),
      renameFile: () => {
        const err = new Error('ENOSPC: no space left on device')
        throw err
      },
    })
    assert.equal(failed.ok, false)
    assert.match(failed.reason ?? '', /写入失败/)
    assert.equal(existsSync(brokenPath), false, '失败不留 0 字节目标文件')
    assert.equal(existsSync(`${brokenPath}.part`), false, '半成品被清理')

    // ipId 白名单拦住路径穿越
    const evil = storeSubtitle({
      resourceRoot,
      ipId: '../evil',
      lang: 'zh',
      ext: 'srt',
      bytes: new Uint8Array(Buffer.from(SRT_ZH, 'utf8')),
    })
    assert.equal(evil.ok, false)
    assert.match(evil.reason ?? '', /ipId 非法/)
  } finally {
    await h.close()
  }
})

function readdirOf(dir: string): string[] {
  return readdirSync(dir).sort()
}
