import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { FFPROBE_MISSING_HINT, markPendingProbesFailed, resolveFfprobe } from '../src/main/media/ffprobe.ts'
import { ensureDatabases } from '../src/main/db/migrate.ts'

const repoRoot = new URL('../../../', import.meta.url).pathname.replace(/^\//, '')

test('TC-B0-11 拉取脚本用 SHA-256 校验，产物可执行时才报版本', () => {
  const script = readFileSync(join(repoRoot, 'tools', 'bin', 'fetch-ffprobe.ps1'), 'utf8')
  assert.match(script, /Get-FileHash/)
  assert.match(script, /SHA256/)
  assert.match(script, /-Algorithm/)
  assert.match(script, /SHA-256 校验失败/)
})

test('TC-B0-12 校验失败即失败退出，且 finally 清理半成品', () => {
  const script = readFileSync(join(repoRoot, 'tools', 'bin', 'fetch-ffprobe.ps1'), 'utf8')
  assert.match(script, /exit 1/)
  assert.match(script, /finally/)
  assert.match(script, /Remove-Item.*\$tmpZip/)
})

test('TC-B0-13 解析顺序：KEEPER_FFPROBE > tools/bin/win-x64/ > PATH', () => {
  const repo = mkdtempSync(join(tmpdir(), 'keeper-repo-'))
  const localBin = join(repo, 'tools', 'bin', 'win-x64', 'ffprobe.exe')
  const overrideBin = 'C:\\override\\ffprobe.exe'
  const pathBin = 'C:\\path\\ffprobe.exe'

  // 例 A：环境变量优先于 tools/bin 下的同名文件
  assert.equal(
    resolveFfprobe({
      env: { KEEPER_FFPROBE: overrideBin },
      repoRoot: repo,
      exists: (p) => p === overrideBin || p === localBin,
      lookupPath: () => pathBin,
    }),
    overrideBin,
  )

  // 例 B：没有环境变量时落到 tools/bin
  assert.equal(
    resolveFfprobe({ env: {}, repoRoot: repo, exists: (p) => p === localBin, lookupPath: () => pathBin }),
    localBin,
  )

  // 例 C：两者都不在才轮到 PATH
  assert.equal(
    resolveFfprobe({ env: {}, repoRoot: repo, exists: () => false, lookupPath: () => pathBin }),
    pathBin,
  )

  // 例 C 的兜底：PATH 也没有就返回 null，不抛
  assert.equal(resolveFfprobe({ env: {}, repoRoot: repo, exists: () => false, lookupPath: () => null }), null)
})

test('TC-B0-14 三级全缺：待探测全标 failed，索引照样在，且有安装提示', () => {
  const root = mkdtempSync(join(tmpdir(), 'keeper-p3-probe-'))
  ensureDatabases(root)
  const db = new DatabaseSync(join(root, 'library.db'))
  const insert = db.prepare(
    `INSERT INTO library_file (id, path, kind, format, size_bytes, mtime, created_at, updated_at)
     VALUES (?, ?, 'video', 'MP4', 1024, 1, 1, 1)`,
  )
  for (let i = 1; i <= 3; i += 1) insert.run(`mat_${i}`, `media/video/s${i}.mp4`)

  assert.equal(resolveFfprobe({ env: {}, repoRoot: root, exists: () => false, lookupPath: () => null }), null)

  const changed = markPendingProbesFailed(db, 2)
  assert.equal(changed, 3)

  const rows = db.prepare('SELECT probe_state FROM library_file').all() as { probe_state: string }[]
  assert.equal(rows.length, 3, '索引不被探测失败阻塞')
  assert.deepEqual([...new Set(rows.map((r) => r.probe_state))], ['failed'])
  db.close()

  assert.match(FFPROBE_MISSING_HINT, /安装/)
  assert.match(FFPROBE_MISSING_HINT, /指定/)
})

test('TC-B0-15 .gitignore 覆盖 tools/bin，二进制不入仓库', () => {
  const ignore = readFileSync(join(repoRoot, '.gitignore'), 'utf8')
  assert.match(ignore, /tools\/bin/)
  const lines = ignore.split(/\r?\n/).filter((l) => l.trim().length > 0)
  assert.ok(lines.length > 13, `.gitignore 行数应大于 13，实得 ${lines.length}`)
})
