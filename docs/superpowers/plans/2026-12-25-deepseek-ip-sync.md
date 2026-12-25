# DeepSeek 批量 IP 信息同步 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 用 DeepSeek 批量补全/覆盖库内可播放 IP 与未绑定文件的元数据，提供增量/全量同步、候选确认、取消/重试与独立 IP 同步中心页，并补齐 Begin 的 OriginWork 与分片投影。

**Architecture:** 在 PC main 进程新增独立子系统 `apps/pc/src/main/library/deepseek-sync/`（normalize → planner → prompts → client → merge → service），复用 `DeepSeekConfig`、`people.addCredit/rebuildCastPairs`、`mergeOverride:*` 与 `buildShards`；`library.db` 升到 v5 存同步状态与运行记录；PC 查询与分片投影层做剧集继承回退；前端新增 `/ip-sync` 页并改造资源页/概览/侧栏。

**Tech Stack:** TypeScript、Node 24（`node:sqlite`、`node:test`）、Fastify 5、React 18 + UmiJS + antd（`apps/pc/web`）、vitest + @testing-library/react。

**Spec:** `docs/superpowers/specs/2026-12-25-deepseek-ip-sync-design.md`

## Global Constraints

- 目标分支/工作区：`d:\Seed\video-keeper`，PowerShell 5（多命令用 `;`，不用 `&&`）。
- 后端单测：`cd d:\Seed\video-keeper\apps\pc` 后 `node --test test/<name>.test.ts`；类型检查 `pnpm --filter @keeper/pc typecheck`。
- 前端单测：`cd d:\Seed\video-keeper\apps\pc\web` 后 `pnpm vitest run src/<path>`。
- 门禁：`cd d:\Seed\video-keeper` 后 `pnpm check` 必须全绿。
- 不访问真实 DeepSeek：全部测试用注入的假 `fetch` 与假 `sleep`；日志/响应/任务表/分片不得出现 API Key。
- 枚举：分类 `movie|tvseries|shortVideo|music|audiobook|unknown`；内容类型仅叶子写 `movie|episode|shortVideo|music|audiobook`，`tvseries/season/album/origin` 的 `content_type` 为 `NULL`。
- 批次：分类每批 20；详情（作品根 / 同剧同季单集）每批固定 5；并发 1；最小间隔 1.2s；每批 3 次尝试（首次 + 2 次重试）；退避 2s→5s；429 `Retry-After` 优先且封顶 30s；截断直接拆半不重试；非截断 JSON 非法原批重试 1 次后拆半；拆半 `n → ceil(n/2) + floor(n/2)` 最低 1。
- 同步表状态：`library_deepseek_sync.status ∈ success|ambiguous|failed|skipped`，`kind` 独立保存分类/详情类型不互相覆盖；`failed` 时 `fail_count+1`，增量下 `fail_count>=3` 跳过；成功时 `fail_count=0`。
- 写库只经 `addCredit` + `rebuildCastPairs`，不直写 `library_cast_pair`；写入同时写 `mergeOverride:<ipId>`（`source:'deepseek'`），`bindAll` 之后值保持。
- 分片节点 `kind` 只用 Begin 命名：`origin` / `person` / `album`；关系只用 `ip_origin` / `ip_director` / `ip_voicer` / `album_item` / `series_season` / `season_episode`；不升 `SHARD_SCHEMA_VERSION='2'`。
- 抓取功能只隐藏入口（侧栏/概览），保留路由 `/crawler`、`/recipes`、旧 API、数据与 `CrawlerSupervisor`。
- 所有新代码注释用中文；不新增依赖；不写 TBD/TODO。

---

### Task 1: `library.db` v5 迁移与 `db-repair`

**Files:**
- Modify: `apps/pc/src/main/db/migrations/library.ts`
- Modify: `apps/pc/src/main/db/migrate.ts`
- Modify: `apps/pc/test/db-library.test.ts`（两处旧断言）
- Test: `apps/pc/test/db-v5-tables.test.ts`

**Interfaces:**
- Produces: `LIBRARY_CHAIN.target === 5`；表 `library_deepseek_sync(key, ip_id, kind, status, synced_at, model, schema_version, candidates_json, error, fail_count, updated_at)`、`library_sync_run(id, mode, status, total, done, succeeded, failed, ambiguous, skipped, cancelled, error, started_at, finished_at)`、`library_sync_item(run_id, key, label, source_paths, kind, stage, status, candidates_json, error, attempts, updated_at)`；索引 `idx_ldsync_ip`、`idx_lsync_item_run`。

- [ ] **Step 1: 写失败测试 `apps/pc/test/db-v5-tables.test.ts`**

```ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ensureDatabases } from '../src/main/db/migrate.ts'
import { LIBRARY_CHAIN } from '../src/main/db/migrations/library.ts'

const tables = (db: DatabaseSync): string[] =>
  (db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all() as { name: string }[]).map(
    (r) => r.name,
  )

test('TC-DSV5-01 新库 user_version=5、schemaVersion=5、三张同步表与索引存在', () => {
  const root = mkdtempSync(join(tmpdir(), 'keeper-v5-'))
  ensureDatabases(root)
  const db = new DatabaseSync(join(root, 'library.db'))
  try {
    assert.equal(LIBRARY_CHAIN.target, 5)
    assert.equal((db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version, 5)
    const meta = db.prepare("SELECT value FROM library_meta WHERE key = 'schemaVersion'").get() as { value: string }
    assert.equal(meta.value, '5')
    const names = tables(db)
    for (const t of ['library_deepseek_sync', 'library_sync_run', 'library_sync_item']) {
      assert.ok(names.includes(t), `缺表 ${t}`)
    }
    const idx = (db.prepare("SELECT name FROM sqlite_master WHERE type='index'").all() as { name: string }[]).map(
      (r) => r.name,
    )
    assert.ok(idx.includes('idx_ldsync_ip'))
    assert.ok(idx.includes('idx_lsync_item_run'))
    const cols = (db.prepare('PRAGMA table_info(library_deepseek_sync)').all() as { name: string }[]).map((c) => c.name)
    for (const c of ['key', 'ip_id', 'kind', 'status', 'synced_at', 'model', 'schema_version', 'candidates_json', 'error', 'fail_count', 'updated_at']) {
      assert.ok(cols.includes(c), `缺列 ${c}`)
    }
    const runCols = (db.prepare('PRAGMA table_info(library_sync_run)').all() as { name: string }[]).map((c) => c.name)
    for (const c of ['cancelled', 'ambiguous', 'skipped', 'error', 'started_at', 'finished_at']) {
      assert.ok(runCols.includes(c), `library_sync_run 缺列 ${c}`)
    }
  } finally {
    db.close()
  }
})

test('TC-DSV5-02 v4 旧库升级到 v5：旧行保留、新表补齐，可重复启动', () => {
  const root = mkdtempSync(join(tmpdir(), 'keeper-v5-up-'))
  const path = join(root, 'library.db')
  const old = new DatabaseSync(path)
  old.exec(LIBRARY_CHAIN.steps[1] as string)
  old.exec('PRAGMA user_version = 1')
  for (const v of [2, 3, 4]) old.exec(LIBRARY_CHAIN.steps[v] as string)
  old.exec('PRAGMA user_version = 4')
  old.prepare("INSERT INTO library_ip (id, kind, content_type, title, year, shard, updated_at) VALUES ('ip_old','movie',NULL,'旧片',2020,'',1)").run()
  old.close()

  ensureDatabases(root)
  ensureDatabases(root)
  const db = new DatabaseSync(path)
  try {
    assert.equal((db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version, 5)
    assert.equal((db.prepare("SELECT value FROM library_meta WHERE key = 'schemaVersion'").get() as { value: string }).value, '5')
    const kept = db.prepare("SELECT title FROM library_ip WHERE id = 'ip_old'").get() as { title: string } | undefined
    assert.equal(kept?.title, '旧片')
    for (const t of ['library_deepseek_sync', 'library_sync_run', 'library_sync_item']) {
      assert.ok(tables(db).includes(t), `升级后缺表 ${t}`)
    }
  } finally {
    db.close()
  }
})

test('TC-DSV5-03 db-repair 对版本已到 5 但缺表的库补齐（OPTIONAL_TABLES）', () => {
  const root = mkdtempSync(join(tmpdir(), 'keeper-v5-repair-'))
  ensureDatabases(root)
  const path = join(root, 'library.db')
  const db = new DatabaseSync(path)
  db.exec('DROP TABLE library_deepseek_sync')
  db.close()
  ensureDatabases(root)
  const db2 = new DatabaseSync(path)
  try {
    assert.ok(tables(db2).includes('library_deepseek_sync'))
  } finally {
    db2.close()
  }
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `cd d:\Seed\video-keeper\apps\pc; node --test test/db-v5-tables.test.ts`
Expected: FAIL（`target` 为 4 / 缺表）

- [ ] **Step 3: 修改 `library.ts` 与 `migrate.ts`**

`apps/pc/src/main/db/migrations/library.ts` 在 `SCHEMA_LIBRARY_V4` 后追加：

```ts
/** v5：DeepSeek 同步记录 / 运行 / 明细（设计 §9） */
const SCHEMA_LIBRARY_V5 = `
CREATE TABLE IF NOT EXISTS library_deepseek_sync (
  key             TEXT PRIMARY KEY,
  ip_id           TEXT,
  kind            TEXT,
  status          TEXT NOT NULL,
  synced_at       INTEGER,
  model           TEXT,
  schema_version  INTEGER,
  candidates_json TEXT,
  error           TEXT,
  fail_count      INTEGER NOT NULL DEFAULT 0,
  updated_at      INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ldsync_ip ON library_deepseek_sync(ip_id);

CREATE TABLE IF NOT EXISTS library_sync_run (
  id         TEXT PRIMARY KEY,
  mode       TEXT NOT NULL,
  status     TEXT NOT NULL,
  total      INTEGER NOT NULL DEFAULT 0,
  done       INTEGER NOT NULL DEFAULT 0,
  succeeded  INTEGER NOT NULL DEFAULT 0,
  failed     INTEGER NOT NULL DEFAULT 0,
  ambiguous  INTEGER NOT NULL DEFAULT 0,
  skipped    INTEGER NOT NULL DEFAULT 0,
  cancelled  INTEGER NOT NULL DEFAULT 0,
  error      TEXT,
  started_at INTEGER NOT NULL,
  finished_at INTEGER
);

CREATE TABLE IF NOT EXISTS library_sync_item (
  run_id          TEXT NOT NULL,
  key             TEXT NOT NULL,
  label           TEXT NOT NULL,
  source_paths    TEXT,
  kind            TEXT,
  stage           TEXT NOT NULL,
  status          TEXT NOT NULL,
  candidates_json TEXT,
  error           TEXT,
  attempts        INTEGER NOT NULL DEFAULT 0,
  updated_at      INTEGER NOT NULL,
  PRIMARY KEY (run_id, key)
);
CREATE INDEX IF NOT EXISTS idx_lsync_item_run ON library_sync_item(run_id, status);

UPDATE library_meta SET value = '5' WHERE key = 'schemaVersion';
`
```

链尾改为：

```ts
export const LIBRARY_CHAIN: MigrationChain = {
  target: 5,
  steps: {
    1: SCHEMA_LIBRARY_V1,
    2: `
ALTER TABLE library_file ADD COLUMN probe_error TEXT;
ALTER TABLE library_file ADD COLUMN lang TEXT;
`,
    3: SCHEMA_LIBRARY_V3,
    4: SCHEMA_LIBRARY_V4,
    5: SCHEMA_LIBRARY_V5,
  },
}
```

`apps/pc/src/main/db/migrate.ts` 把 `OPTIONAL_TABLES` 的 `library.db` 登记在 `const SCHEMA_LIBRARY_V5_REPAIR` 常量（与 V5 相同三个 `CREATE TABLE` + `CREATE INDEX`，不写 UPDATE meta）：

```ts
const LIBRARY_V5_REPAIR = `
CREATE TABLE IF NOT EXISTS library_deepseek_sync (key TEXT PRIMARY KEY, ip_id TEXT, kind TEXT, status TEXT NOT NULL, synced_at INTEGER, model TEXT, schema_version INTEGER, candidates_json TEXT, error TEXT, fail_count INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_ldsync_ip ON library_deepseek_sync(ip_id);
CREATE TABLE IF NOT EXISTS library_sync_run (id TEXT PRIMARY KEY, mode TEXT NOT NULL, status TEXT NOT NULL, total INTEGER NOT NULL DEFAULT 0, done INTEGER NOT NULL DEFAULT 0, succeeded INTEGER NOT NULL DEFAULT 0, failed INTEGER NOT NULL DEFAULT 0, ambiguous INTEGER NOT NULL DEFAULT 0, skipped INTEGER NOT NULL DEFAULT 0, cancelled INTEGER NOT NULL DEFAULT 0, error TEXT, started_at INTEGER NOT NULL, finished_at INTEGER);
CREATE TABLE IF NOT EXISTS library_sync_item (run_id TEXT NOT NULL, key TEXT NOT NULL, label TEXT NOT NULL, source_paths TEXT, kind TEXT, stage TEXT NOT NULL, status TEXT NOT NULL, candidates_json TEXT, error TEXT, attempts INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL, PRIMARY KEY (run_id, key));
CREATE INDEX IF NOT EXISTS idx_lsync_item_run ON library_sync_item(run_id, status);
`

const OPTIONAL_TABLES: Record<string, { table: string; ddl: string }[]> = {
  'crawler.db': [{ table: 'crawl_job', ddl: CRAWLER_V3 }],
  'library.db': [
    { table: 'library_deepseek_sync', ddl: LIBRARY_V5_REPAIR },
    { table: 'library_sync_run', ddl: LIBRARY_V5_REPAIR },
    { table: 'library_sync_item', ddl: LIBRARY_V5_REPAIR },
  ],
}
```

- [ ] **Step 4: 修既有断言（`apps/pc/test/db-library.test.ts`）**

- `assert.equal(version(db), 4, 'user_version = 4')` → `assert.equal(version(db), 5, 'user_version = 5')`
- `assert.equal(meta.value, '4', ...)` → `assert.equal(meta.value, '5', ...)`
- 原 `seed.exec('PRAGMA user_version = 5')` 的「版本高于目标」用例改为 `seed.exec('PRAGMA user_version = 6')`，正则 `/library\.db.*6.*5|6.*5/`。

- [ ] **Step 5: 运行测试**

Run: `cd d:\Seed\video-keeper\apps\pc; node --test test/db-v5-tables.test.ts test/db-library.test.ts test/db-repair.test.ts`
Expected: PASS

- [ ] **Step 6: Commit**

```powershell
cd d:\Seed\video-keeper; git add apps/pc/src/main/db/migrations/library.ts apps/pc/src/main/db/migrate.ts apps/pc/test/db-v5-tables.test.ts apps/pc/test/db-library.test.ts; git commit -m "feat(db): library.db v5 增加 DeepSeek 同步记录/运行/明细表"
```

---

### Task 2: 归一化与确定性键 `normalize.ts`

**Files:**
- Create: `apps/pc/src/main/library/deepseek-sync/normalize.ts`
- Test: `apps/pc/test/deepseek-normalize.test.ts`

**Interfaces:**
- Produces:
  - `normalizeQueryTitle(raw: string): string`
  - `unescapeQueryTitle(raw: string): string`
  - `syncRootKey(title: string, year?: number | null): string`
  - `syncEpisodeKey(rootKey: string, season?: number | null, episode?: number | null): string`
  - `syncKeyOf(input: { title: string; year?: number | null; season?: number | null; episode?: number | null }): string`
  - `resolveEpisodeRootKey(key: string): string | null`（`episode|` 开头返回去掉前缀与 `|SxxExx` 的 rootKey，否则 `null`）
  - `parseSyncKey(key: string): { target: 'root' | 'episode'; title: string; year: number | null; season: number | null; episode: number | null }`
  - `clueFromPath(relPath: string): { title: string; year: number | null; season: number | null; episode: number | null; isEpisode: boolean }`
  - `isGarbageTitle(title: string): boolean`

- [ ] **Step 1: 写失败测试 `apps/pc/test/deepseek-normalize.test.ts`**

```ts
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  clueFromPath,
  isGarbageTitle,
  normalizeQueryTitle,
  parseSyncKey,
  resolveEpisodeRootKey,
  syncEpisodeKey,
  syncKeyOf,
  syncRootKey,
  unescapeQueryTitle,
} from '../src/main/library/deepseek-sync/normalize.ts'

test('TC-DS-N1 syncKeyOf 确定性：全半角/空白/大小写/年份缺失/转义', () => {
  assert.equal(normalizeQueryTitle('  九门　Ａ  B '), '九门 a b')
  const rootA = syncRootKey('九门', 2026)
  assert.equal(rootA, 'root|九门|2026')
  assert.equal(syncRootKey('九门', null), 'root|九门|0000')
  assert.equal(syncRootKey('九门', 2026) === syncRootKey('九 门 ', 2026), false, '空白折叠为单空格仍区分')
  assert.equal(syncRootKey('A|B%c', 2024), 'root|a%7Cb%25c|2024')
  assert.equal(unescapeQueryTitle('a%7Cb%25c'), 'a|b%c')

  const ep = syncEpisodeKey(rootA, 1, 2)
  assert.equal(ep, 'episode|root|九门|2026|S01E02')
  assert.equal(syncKeyOf({ title: '九门', year: 2026, season: 1, episode: 2 }), ep)
  assert.equal(syncKeyOf({ title: '九门', year: 2026 }), rootA)
  assert.equal(syncEpisodeKey(rootA, null, 5), 'episode|root|九门|2026|S01E05', '季缺失默认 01')
  assert.equal(syncKeyOf({ title: '九门', year: 2026, episode: 2 }), syncKeyOf({ title: '九门', year: 2026, episode: 2 }))
})

test('TC-DS-N2 resolveEpisodeRootKey / parseSyncKey 往返', () => {
  const root = syncRootKey('九门', 2026)
  const ep = syncEpisodeKey(root, 2, 10)
  assert.equal(resolveEpisodeRootKey(ep), root)
  assert.equal(resolveEpisodeRootKey(root), null)
  assert.deepEqual(parseSyncKey(root), { target: 'root', title: '九门', year: 2026, season: null, episode: null })
  assert.deepEqual(parseSyncKey(ep), { target: 'episode', title: '九门', year: 2026, season: 2, episode: 10 })
  assert.equal(parseSyncKey(syncRootKey('九门', null)).year, null)
})

test('TC-DS-N3 clueFromPath 与垃圾名', () => {
  assert.deepEqual(clueFromPath('media/video/九门.E01.mkv'), {
    title: '九门',
    year: null,
    season: 1,
    episode: 1,
    isEpisode: true,
  })
  const s = clueFromPath('media/video/九门.S02E03.2026.1080p.mp4')
  assert.equal(s.title, '九门')
  assert.equal(s.year, 2026)
  assert.equal(s.season, 2)
  assert.equal(s.episode, 3)
  assert.equal(clueFromPath('media/video/纪录片.mp4').isEpisode, false)

  assert.equal(isGarbageTitle(''), true)
  assert.equal(isGarbageTitle('123--__'), true)
  assert.equal(isGarbageTitle('a'), true)
  assert.equal(isGarbageTitle('九门'), false)
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `cd d:\Seed\video-keeper\apps\pc; node --test test/deepseek-normalize.test.ts`
Expected: FAIL（模块不存在）

- [ ] **Step 3: 实现 `normalize.ts`**

```ts
import { parseMediaName } from '../identity.ts'

/** 查询标题规范化：NFKC、trim、空白折叠、小写，`%`/`|` 转义避免键分隔冲突 */
export function normalizeQueryTitle(raw: string): string {
  const base = raw.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase()
  return base.replace(/%/g, '%25').replace(/\|/g, '%7C')
}

export function unescapeQueryTitle(raw: string): string {
  return raw.replace(/%7C/g, '|').replace(/%25/g, '%')
}

export function syncRootKey(title: string, year?: number | null): string {
  const y = typeof year === 'number' && Number.isFinite(year) && year > 0 ? String(Math.trunc(year)) : '0000'
  return `root|${normalizeQueryTitle(title)}|${y}`
}

export function syncEpisodeKey(rootKey: string, season?: number | null, episode?: number | null): string {
  const s = String(season && season > 0 ? Math.trunc(season) : 1).padStart(2, '0')
  const e = String(episode && episode > 0 ? Math.trunc(episode) : 1).padStart(2, '0')
  return `episode|${rootKey}|S${s}E${e}`
}

export function syncKeyOf(input: {
  title: string
  year?: number | null
  season?: number | null
  episode?: number | null
}): string {
  const root = syncRootKey(input.title, input.year)
  if (input.episode !== null && input.episode !== undefined) return syncEpisodeKey(root, input.season, input.episode)
  return root
}

export function resolveEpisodeRootKey(key: string): string | null {
  if (!key.startsWith('episode|')) return null
  const rest = key.slice('episode|'.length)
  const at = rest.lastIndexOf('|S')
  if (at <= 0) return null
  return rest.slice(0, at)
}

export function parseSyncKey(key: string): {
  target: 'root' | 'episode'
  title: string
  year: number | null
  season: number | null
  episode: number | null
} {
  if (key.startsWith('episode|')) {
    const rootKey = resolveEpisodeRootKey(key)
    const tail = key.slice(key.lastIndexOf('|S') + 2)
    const m = /^(\d+)E(\d+)$/.exec(tail)
    const inner = rootKey ? parseSyncKey(rootKey) : { title: '', year: null }
    return {
      target: 'episode',
      title: inner.title,
      year: inner.year,
      season: m ? Number(m[1]) : 1,
      episode: m ? Number(m[2]) : 1,
    }
  }
  const parts = key.split('|')
  const title = unescapeQueryTitle(parts[1] ?? '')
  const rawYear = parts[2] ?? '0000'
  const year = /^\d{4}$/.test(rawYear) && rawYear !== '0000' ? Number(rawYear) : null
  return { target: 'root', title, year, season: null, episode: null }
}

/** 从文件名线索解析查询对象；季号缺失的集号按虚拟第 1 季，与 bind.ts 一致 */
export function clueFromPath(relPath: string): {
  title: string
  year: number | null
  season: number | null
  episode: number | null
  isEpisode: boolean
} {
  const base = relPath.slice(relPath.lastIndexOf('/') + 1)
  const parsed = parseMediaName(base)
  const title = normalizeQueryTitle(parsed.title)
  const isEpisode = parsed.episode !== null
  return {
    title,
    year: parsed.year,
    season: isEpisode ? parsed.season ?? 1 : null,
    episode: parsed.episode,
    isEpisode,
  }
}

export function isGarbageTitle(title: string): boolean {
  const t = title.trim()
  if (t === '') return true
  if (/^[\d\s\p{P}\p{S}]+$/u.test(t)) return true
  return t.replace(/[^\p{L}\p{N}]/gu, '').length < 2
}
```

- [ ] **Step 4: 运行测试**

Run: `cd d:\Seed\video-keeper\apps\pc; node --test test/deepseek-normalize.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```powershell
cd d:\Seed\video-keeper; git add apps/pc/src/main/library/deepseek-sync/normalize.ts apps/pc/test/deepseek-normalize.test.ts; git commit -m "feat(sync): 查询键归一化与确定性 syncKeyOf"
```

---

### Task 3: 提示词与响应校验 `prompts.ts`

**Files:**
- Create: `apps/pc/src/main/library/deepseek-sync/prompts.ts`
- Test: `apps/pc/test/deepseek-prompts.test.ts`

**Interfaces:**
- Produces（后续任务依赖的名字与形状）：
  - `CLASSIFY_TYPES`、`CAST_ROLES`、`ClassifyType`、`RootDetailKind`、`DetailKind`
  - `Candidate`（`{ title; foreignName; year; type; overview }`）
  - `DetailData`（可选字段：`zhName/foreignName/year/overview/poster/airDate/directors/cast/tags/voicers/album/originWork`）
  - `buildClassifyRequest(items: ClassifyRequestItem[]) → { system; user; maxTokens }`
  - `parseClassifyResponse(content, keys) → { ok: true; kinds: Record<string, ClassifyType> } | { ok: false; reason: 'json' | 'keys' | 'enum' }`
  - `buildDetailRequest(kind: DetailKind, items: DetailRequestItem[]) → { system; user; maxTokens }`
  - `parseDetailResponse(content, keys, kindOf: (key: string) => DetailKind) → { ok: true; items: ParsedDetail[] } | { ok: false; reason: 'json' | 'keys' | 'enum' }`
  - `sanitizeDetailData(raw, kind) → DetailData | null`

- [ ] **Step 1: 写失败测试 `apps/pc/test/deepseek-prompts.test.ts`**

```ts
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildClassifyRequest,
  buildDetailRequest,
  parseClassifyResponse,
  parseDetailResponse,
  sanitizeDetailData,
} from '../src/main/library/deepseek-sync/prompts.ts'

test('TC-DS-P1 分类请求含 key/name 与严格枚举，maxTokens ≤ 1024', () => {
  const req = buildClassifyRequest([{ key: 'root|九门|2026', name: '九门.E01.mkv', year: 2026, hint: 'video' }])
  assert.ok(req.system.includes('movie|tvseries|shortVideo|music|audiobook|unknown'))
  assert.ok(req.user.includes('root|九门|2026'))
  assert.ok(req.maxTokens > 0 && req.maxTokens <= 1024)
  assert.ok(buildClassifyRequest(Array.from({ length: 100 }, (_, i) => ({ key: `k${i}`, name: `n${i}`, year: null, hint: 'video' }))).maxTokens <= 1024)
})

test('TC-DS-P2 分类响应校验：json / keys / enum 三类失败', () => {
  assert.deepEqual(parseClassifyResponse('{"items":[{"key":"k1","type":"movie"}]}', ['k1']), {
    ok: true,
    kinds: { k1: 'movie' },
  })
  assert.deepEqual(parseClassifyResponse('not json', ['k1']), { ok: false, reason: 'json' })
  assert.deepEqual(parseClassifyResponse('{"items":[]}', ['k1']), { ok: false, reason: 'keys' })
  assert.deepEqual(parseClassifyResponse('{"items":[{"key":"k2","type":"movie"}]}', ['k1']), { ok: false, reason: 'keys' })
  assert.deepEqual(parseClassifyResponse('{"items":[{"key":"k1","type":"video"}]}', ['k1']), { ok: false, reason: 'enum' })
  assert.deepEqual(parseClassifyResponse('{"items":[{"key":"k1","type":"movie"},{"key":"k1","type":"movie"}]}', ['k1']), {
    ok: false,
    reason: 'keys',
  })
})

test('TC-DS-P3 详情请求按类型给 schema，maxTokens = min(8192, n*800)', () => {
  const movie = buildDetailRequest('movie', [{ key: 'root|九门|2026', name: '九门', year: 2026 }])
  assert.ok(movie.system.includes('originWork'))
  assert.ok(movie.system.includes('lead/supporting/guest/cameo/self/narrator'))
  assert.equal(movie.maxTokens, 800)
  const ep = buildDetailRequest('episode', [{ key: 'episode|root|九门|2026|S01E01', name: '九门', year: 2026, season: 1, episode: 1 }])
  assert.ok(ep.system.includes('airDate'))
  assert.ok(ep.user.includes('"season":1'))
  assert.equal(buildDetailRequest('movie', Array.from({ length: 20 }, (_, i) => ({ key: `k${i}`, name: `n${i}`, year: null }))).maxTokens, 8192)
})

test('TC-DS-P4 详情响应校验：key 一一对应、status 枚举、单字段丢弃、候选校验', () => {
  const okBody = JSON.stringify({
    items: [
      {
        key: 'k1',
        status: 'ok',
        data: {
          zhName: '九门',
          year: 2026,
          overview: '简介',
          tags: ['悬疑', ''],
          cast: [
            { actor: '张三', character: '李四', role: 'lead', ord: 1 },
            { actor: '', character: '', role: 'lead' },
            { actor: '王五', role: 'boss' },
          ],
          originWork: { zhName: '原著小说', year: 2010, author: [{ name: '作者甲', foreignName: 'A' }, { name: '' }] },
        },
        candidates: [],
        error: null,
      },
    ],
  })
  const parsed = parseDetailResponse(okBody, ['k1'], () => 'movie')
  assert.equal(parsed.ok, true)
  if (parsed.ok) {
    const item = parsed.items[0]
    assert.equal(item.status, 'ok')
    assert.equal(item.data?.zhName, '九门')
    assert.deepEqual(item.data?.tags, ['悬疑'])
    assert.equal(item.data?.cast?.length, 1, '非法 cast 项被丢弃')
    assert.equal(item.data?.originWork?.author.length, 1)
  }

  const multi = JSON.stringify({
    items: [
      { key: 'k1', status: 'ambiguous', data: null, candidates: [{ title: '九门', foreignName: null, year: 2026, type: 'tvseries', overview: 'x' }], error: null },
      { key: 'k2', status: 'ambiguous', data: null, candidates: [], error: null },
      { key: 'k3', status: 'ok', data: { zhName: 123 }, candidates: [], error: null },
    ],
  })
  const parsedMulti = parseDetailResponse(multi, ['k1', 'k2', 'k3'], () => 'tvseries')
  assert.equal(parsedMulti.ok, true)
  if (parsedMulti.ok) {
    assert.equal(parsedMulti.items[0].status, 'ambiguous')
    assert.equal(parsedMulti.items[0].candidates.length, 1)
    assert.equal(parsedMulti.items[1].status, 'failed', '空候选记 failed')
    assert.equal(parsedMulti.items[2].status, 'ok', 'data 字段类型错只丢弃该字段')
    assert.deepEqual(parsedMulti.items[2].data, {})
  }

  assert.deepEqual(parseDetailResponse('{', ['k1'], () => 'movie'), { ok: false, reason: 'json' })
  assert.deepEqual(parseDetailResponse('{"items":[{"key":"k1","status":"weird"}]}', ['k1'], () => 'movie'), {
    ok: false,
    reason: 'enum',
  })
  assert.deepEqual(parseDetailResponse('{"items":[]}', ['k1'], () => 'movie'), { ok: false, reason: 'keys' })
})

test('TC-DS-P5 sanitizeDetailData：非对象返回 null，episode 不收 originWork，music 收 album', () => {
  assert.equal(sanitizeDetailData(null, 'movie'), null)
  assert.equal(sanitizeDetailData([], 'movie'), null)
  const music = sanitizeDetailData(
    { zhName: '歌', voicers: ['歌手甲'], album: { zhName: '专辑', year: 2020 }, originWork: { zhName: '原曲' } },
    'music',
  )
  assert.deepEqual(music?.voicers, ['歌手甲'])
  assert.equal(music?.album?.zhName, '专辑')
  assert.equal(music?.originWork?.zhName, '原曲')
  const ep = sanitizeDetailData({ zhName: '第一集', airDate: '2026-01-02', originWork: { zhName: '不应保留' } }, 'episode')
  assert.equal(ep?.airDate, '2026-01-02')
  assert.equal(ep?.originWork, undefined)
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `cd d:\Seed\video-keeper\apps\pc; node --test test/deepseek-prompts.test.ts`
Expected: FAIL（模块不存在）

- [ ] **Step 3: 实现 `prompts.ts`**

```ts
export const CLASSIFY_TYPES = ['movie', 'tvseries', 'shortVideo', 'music', 'audiobook', 'unknown'] as const
export type ClassifyType = (typeof CLASSIFY_TYPES)[number]
export type RootDetailKind = 'movie' | 'tvseries' | 'shortVideo' | 'music' | 'audiobook'
export type DetailKind = RootDetailKind | 'episode'
export const CAST_ROLES = ['lead', 'supporting', 'guest', 'cameo', 'self', 'narrator'] as const

export interface Candidate {
  title: string
  foreignName: string | null
  year: number | null
  type: string
  overview: string | null
}

export interface OriginAuthor {
  name: string
  foreignName?: string | null
}
export interface OriginWorkData {
  zhName: string
  foreignName?: string | null
  year?: number | null
  overview?: string | null
  poster?: string | null
  author: OriginAuthor[]
}
export interface CastData {
  actor?: string | null
  character?: string | null
  role?: string | null
  ord?: number | null
}
export interface AlbumRef {
  zhName: string
  year?: number | null
}
export interface DetailData {
  zhName?: string
  foreignName?: string
  year?: number
  overview?: string
  poster?: string
  airDate?: string
  directors?: string[]
  cast?: CastData[]
  tags?: string[]
  voicers?: string[]
  album?: AlbumRef
  originWork?: OriginWorkData
}

export interface ClassifyRequestItem {
  key: string
  name: string
  year: number | null
  hint: string
}

export function classifyMaxTokens(count: number): number {
  return Math.min(1024, 256 + Math.max(0, count) * 24)
}
export function detailMaxTokens(count: number): number {
  return Math.min(8192, Math.max(1, count) * 800)
}

const CLASSIFY_SYSTEM =
  '你是影视/音乐/有声书元数据分类器。只输出 JSON：{"items":[{"key":"...","type":"movie|tvseries|shortVideo|music|audiobook|unknown"}]}。' +
  'tvseries 代表剧集分组根；无法判断返回 unknown，严禁猜测；不输出任何解释文字。'

export function buildClassifyRequest(items: ClassifyRequestItem[]): { system: string; user: string; maxTokens: number } {
  return {
    system: CLASSIFY_SYSTEM,
    user: JSON.stringify({ items: items.map((i) => ({ key: i.key, name: i.name, year: i.year, hint: i.hint })) }),
    maxTokens: classifyMaxTokens(items.length),
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export function parseClassifyResponse(
  content: string,
  keys: string[],
): { ok: true; kinds: Record<string, ClassifyType> } | { ok: false; reason: 'json' | 'keys' | 'enum' } {
  let raw: unknown
  try {
    raw = JSON.parse(content)
  } catch {
    return { ok: false, reason: 'json' }
  }
  if (!isPlainObject(raw) || !Array.isArray(raw.items)) return { ok: false, reason: 'json' }
  const want = new Set(keys)
  const kinds: Record<string, ClassifyType> = {}
  for (const entry of raw.items) {
    if (!isPlainObject(entry) || typeof entry.key !== 'string' || !want.has(entry.key)) return { ok: false, reason: 'keys' }
    if (entry.key in kinds) return { ok: false, reason: 'keys' }
    if (typeof entry.type !== 'string' || !(CLASSIFY_TYPES as readonly string[]).includes(entry.type)) {
      return { ok: false, reason: 'enum' }
    }
    kinds[entry.key] = entry.type as ClassifyType
  }
  if (Object.keys(kinds).length !== want.size) return { ok: false, reason: 'keys' }
  return { ok: true, kinds }
}

export interface DetailRequestItem {
  key: string
  name: string
  year: number | null
  season?: number | null
  episode?: number | null
  candidate?: Candidate | null
}

const FIELD_HINTS: Record<DetailKind, string> = {
  movie:
    '字段：zhName, foreignName, year, overview, poster, directors(字符串数组), cast(数组，每项 {actor, character, role, ord}，role∈lead/supporting/guest/cameo/self/narrator，ord 从 1 起), tags(字符串数组), originWork({zhName, foreignName, year, overview, poster, author:[{name, foreignName}]})',
  shortVideo: '同 movie 字段：zhName, foreignName, year, overview, poster, directors, cast, tags, originWork',
  tvseries:
    '剧集根公共字段：zhName, foreignName, year, overview, poster, directors, cast, tags, originWork（与 movie 同结构，作为缺省回退基线）',
  episode:
    '单集字段：zhName(单集标题), overview, airDate(YYYY-MM-DD), directors(字符串数组), cast(数组，含客串与角色，字段同 movie), tags(字符串数组)；不要返回 originWork',
  music:
    '字段：zhName, foreignName, year, overview, poster, voicers(歌手字符串数组), album({zhName, year}), originWork(同 movie 结构), tags(字符串数组)',
  audiobook:
    '字段：zhName, foreignName, year, overview, poster, voicers(演播者字符串数组), cast(角色-演播者，字段同 movie), originWork, tags(字符串数组)',
}

const DETAIL_RESPONSE_HINT =
  '只输出 JSON：{"items":[{"key":"...","status":"ok|ambiguous|not_found","data":{...},"candidates":[],"error":null}]}。' +
  '每条必须原样回显 key；缺失字段返回 null 或省略，不得编造；status=ambiguous 时 candidates 为非空数组，每项含 title/foreignName/year/type/overview；不输出解释。'

export function buildDetailRequest(
  kind: DetailKind,
  items: DetailRequestItem[],
): { system: string; user: string; maxTokens: number } {
  const system = `你是影视/音乐/有声书元数据补全器。当前对象类型=${kind}。${FIELD_HINTS[kind]}。${DETAIL_RESPONSE_HINT}`
  const payload = {
    kind,
    items: items.map((it) => ({
      key: it.key,
      name: it.name,
      year: it.year,
      ...(it.season !== undefined && it.season !== null ? { season: it.season, episode: it.episode ?? 1 } : {}),
      ...(it.candidate ? { chosen: it.candidate } : {}),
    })),
  }
  return { system, user: JSON.stringify(payload), maxTokens: detailMaxTokens(items.length) }
}

const cleanStr = (v: unknown): string | null => {
  if (typeof v !== 'string') return null
  const t = v.trim()
  return t === '' ? null : t
}
const cleanInt = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) && Number.isInteger(v) ? v : null

function cleanStrArr(v: unknown): string[] | undefined {
  if (!Array.isArray(v)) return undefined
  const out = [...new Set(v.map(cleanStr).filter((x): x is string => x !== null))]
  return out.length > 0 ? out : undefined
}

function parseCandidate(raw: unknown): Candidate | null {
  if (!isPlainObject(raw)) return null
  const title = cleanStr(raw.title)
  const type = cleanStr(raw.type)
  if (title === null || type === null) return null
  if (!('year' in raw)) return null
  const year = raw.year === null ? null : cleanInt(raw.year)
  if (raw.year !== null && year === null) return null
  return {
    title,
    foreignName: cleanStr(raw.foreignName),
    year,
    type,
    overview: cleanStr(raw.overview),
  }
}

function parseCast(raw: unknown): CastData[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const out: CastData[] = []
  for (const entry of raw) {
    if (!isPlainObject(entry)) continue
    const actor = cleanStr(entry.actor)
    const character = cleanStr(entry.character)
    if (actor === null && character === null) continue
    const role = cleanStr(entry.role)
    if (role !== null && !(CAST_ROLES as readonly string[]).includes(role)) continue
    const ord = cleanInt(entry.ord)
    out.push({
      actor,
      character,
      role,
      ord: ord !== null && ord > 0 ? ord : null,
    })
  }
  return out.length > 0 ? out : undefined
}

function parseOriginWork(raw: unknown): OriginWorkData | undefined {
  if (!isPlainObject(raw)) return undefined
  const zhName = cleanStr(raw.zhName)
  if (zhName === null) return undefined
  const authors: OriginAuthor[] = []
  if (Array.isArray(raw.author)) {
    for (const entry of raw.author) {
      if (!isPlainObject(entry)) continue
      const name = cleanStr(entry.name)
      if (name === null) continue
      authors.push({ name, foreignName: cleanStr(entry.foreignName) })
    }
  }
  return {
    zhName,
    foreignName: cleanStr(raw.foreignName),
    year: cleanInt(raw.year),
    overview: cleanStr(raw.overview),
    poster: cleanStr(raw.poster),
    author: authors,
  }
}

function parseAlbum(raw: unknown): AlbumRef | undefined {
  if (!isPlainObject(raw)) return undefined
  const zhName = cleanStr(raw.zhName)
  if (zhName === null) return undefined
  return { zhName, year: cleanInt(raw.year) }
}

/** 单条 data 清洗：类型错只丢该字段；非对象返回 null（调用方记 failed） */
export function sanitizeDetailData(raw: unknown, kind: DetailKind): DetailData | null {
  if (!isPlainObject(raw)) return null
  const out: DetailData = {}
  const zhName = cleanStr(raw.zhName)
  if (zhName !== null) out.zhName = zhName
  const foreignName = cleanStr(raw.foreignName)
  if (foreignName !== null && kind !== 'episode') out.foreignName = foreignName
  const year = cleanInt(raw.year)
  if (year !== null && kind !== 'episode') out.year = year
  const overview = cleanStr(raw.overview)
  if (overview !== null) out.overview = overview
  const poster = cleanStr(raw.poster)
  if (poster !== null && kind !== 'episode') out.poster = poster
  const airDate = cleanStr(raw.airDate)
  if (airDate !== null && kind === 'episode') out.airDate = airDate
  const directors = cleanStrArr(raw.directors)
  if (directors !== undefined) out.directors = directors
  const tags = cleanStrArr(raw.tags)
  if (tags !== undefined) out.tags = tags
  if (kind === 'music' || kind === 'audiobook') {
    const voicers = cleanStrArr(raw.voicers)
    if (voicers !== undefined) out.voicers = voicers
  }
  if (kind !== 'episode') {
    const cast = parseCast(raw.cast)
    if (cast !== undefined) out.cast = cast
    const originWork = parseOriginWork(raw.originWork)
    if (originWork !== undefined) out.originWork = originWork
  } else {
    const cast = parseCast(raw.cast)
    if (cast !== undefined) out.cast = cast
  }
  if (kind === 'music') {
    const album = parseAlbum(raw.album)
    if (album !== undefined) out.album = album
  }
  return out
}

export type ParsedDetailStatus = 'ok' | 'ambiguous' | 'not_found' | 'failed'
export interface ParsedDetail {
  key: string
  status: ParsedDetailStatus
  data: DetailData | null
  candidates: Candidate[]
  error: string | null
}

export function parseDetailResponse(
  content: string,
  keys: string[],
  kindOf: (key: string) => DetailKind,
): { ok: true; items: ParsedDetail[] } | { ok: false; reason: 'json' | 'keys' | 'enum' } {
  let raw: unknown
  try {
    raw = JSON.parse(content)
  } catch {
    return { ok: false, reason: 'json' }
  }
  if (!isPlainObject(raw) || !Array.isArray(raw.items)) return { ok: false, reason: 'json' }
  const want = new Set(keys)
  const byKey = new Map<string, Record<string, unknown>>()
  for (const entry of raw.items) {
    if (!isPlainObject(entry) || typeof entry.key !== 'string' || !want.has(entry.key)) return { ok: false, reason: 'keys' }
    if (byKey.has(entry.key)) return { ok: false, reason: 'keys' }
    byKey.set(entry.key, entry)
  }
  if (byKey.size !== want.size) return { ok: false, reason: 'keys' }

  const out: ParsedDetail[] = []
  for (const key of keys) {
    const entry = byKey.get(key) as Record<string, unknown>
    const status = entry.status
    if (status !== 'ok' && status !== 'ambiguous' && status !== 'not_found') return { ok: false, reason: 'enum' }
    if (status === 'ambiguous') {
      const rawCands = Array.isArray(entry.candidates) ? entry.candidates : []
      const cands = rawCands.map(parseCandidate)
      if (rawCands.length === 0 || cands.some((c) => c === null)) {
        out.push({ key, status: 'failed', data: null, candidates: [], error: 'E_BAD_CANDIDATES' })
      } else {
        out.push({ key, status: 'ambiguous', data: null, candidates: cands as Candidate[], error: null })
      }
      continue
    }
    if (status === 'not_found') {
      out.push({ key, status: 'not_found', data: null, candidates: [], error: null })
      continue
    }
    const data = sanitizeDetailData(entry.data, kindOf(key))
    if (data === null) out.push({ key, status: 'failed', data: null, candidates: [], error: 'E_BAD_DATA' })
    else out.push({ key, status: 'ok', data, candidates: [], error: null })
  }
  return { ok: true, items: out }
}
```

- [ ] **Step 4: 运行测试**

Run: `cd d:\Seed\video-keeper\apps\pc; node --test test/deepseek-prompts.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```powershell
cd d:\Seed\video-keeper; git add apps/pc/src/main/library/deepseek-sync/prompts.ts apps/pc/test/deepseek-prompts.test.ts; git commit -m "feat(sync): 分类/详情提示词与响应校验"
```

---

### Task 4: `DeepSeekConfig.chatJson` 内部调用

**Files:**
- Modify: `apps/pc/src/main/config/deepseek.ts`
- Test: `apps/pc/test/deepseek-chat.test.ts`

**Interfaces:**
- Produces:
  - `type ChatJsonOutcome = { ok: true; content: string; finishReason: string } | { ok: false; kind: 'not_configured' } | { ok: false; kind: 'unauthorized'; status: number } | { ok: false; kind: 'rate_limited'; status: number; retryAfterMs: number | null } | { ok: false; kind: 'http'; status: number } | { ok: false; kind: 'network' | 'timeout' | 'cancelled'; message: string }`
  - `DeepSeekConfig.chatJson(opts: { messages: Array<{ role: 'system' | 'user'; content: string }>; maxTokens: number; signal?: AbortSignal; timeoutMs?: number }): Promise<ChatJsonOutcome>`
  - 解析工具 `parseRetryAfter(value: string | null): number | null`

- [ ] **Step 1: 写失败测试 `apps/pc/test/deepseek-chat.test.ts`**

```ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DeepSeekConfig, parseRetryAfter } from '../src/main/config/deepseek.ts'

const KEY = 'sk-chat-secret-001'

function makeConfig(handler: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  const dir = mkdtempSync(join(tmpdir(), 'keeper-dschat-'))
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) =>
    handler(String(input), init)) as unknown as typeof fetch
  const config = new DeepSeekConfig({ dir, cipher: null, fetchImpl })
  config.update({ apiKey: KEY })
  return config
}

const okBody = (content: string, finish = 'stop') =>
  new Response(JSON.stringify({ choices: [{ message: { content }, finish_reason: finish }] }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  })

test('TC-DS-CJ1 请求体含 model/messages/max_tokens/response_format 与 Bearer，Key 不进结果', async () => {
  const calls: Array<{ url: string; body: Record<string, unknown>; auth: string | null }> = []
  const config = makeConfig((url, init) => {
    const headers = (init?.headers ?? {}) as Record<string, string>
    calls.push({ url, body: JSON.parse(String(init?.body)) as Record<string, unknown>, auth: headers.Authorization ?? null })
    return okBody('{"items":[]}')
  })
  const out = await config.chatJson({
    messages: [
      { role: 'system', content: 's' },
      { role: 'user', content: 'u' },
    ],
    maxTokens: 800,
  })
  assert.equal(out.ok, true)
  if (out.ok) {
    assert.equal(out.content, '{"items":[]}')
    assert.equal(out.finishReason, 'stop')
    assert.equal(JSON.stringify(out).includes(KEY), false)
  }
  assert.equal(calls.length, 1)
  assert.equal(calls[0].url, 'https://api.deepseek.com/chat/completions')
  assert.equal(calls[0].auth, `Bearer ${KEY}`)
  assert.equal(calls[0].body.model, 'deepseek-flash')
  assert.equal(calls[0].body.max_tokens, 800)
  assert.deepEqual(calls[0].body.messages, [
    { role: 'system', content: 's' },
    { role: 'user', content: 'u' },
  ])
})

test('TC-DS-CJ2 状态映射：401/403 unauthorized、429 rate_limited + Retry-After、5xx http', async () => {
  const c401 = makeConfig(() => new Response('', { status: 401 }))
  assert.deepEqual(await c401.chatJson({ messages: [{ role: 'user', content: 'x' }], maxTokens: 10 }), {
    ok: false,
    kind: 'unauthorized',
    status: 401,
  })
  const c429 = makeConfig(() => new Response('', { status: 429, headers: { 'retry-after': '7' } }))
  assert.deepEqual(await c429.chatJson({ messages: [{ role: 'user', content: 'x' }], maxTokens: 10 }), {
    ok: false,
    kind: 'rate_limited',
    status: 429,
    retryAfterMs: 7000,
  })
  const c500 = makeConfig(() => new Response('', { status: 500 }))
  assert.deepEqual(await c500.chatJson({ messages: [{ role: 'user', content: 'x' }], maxTokens: 10 }), {
    ok: false,
    kind: 'http',
    status: 500,
  })
  assert.equal(parseRetryAfter(null), null)
  assert.equal(parseRetryAfter('abc'), null)
  assert.equal(parseRetryAfter('3'), 3000)
  assert.equal(parseRetryAfter('Wed, 21 Oct 2026 07:28:00 GMT'), Date.parse('Wed, 21 Oct 2026 07:28:00 GMT'))
})

test('TC-DS-CJ3 无 Key 不请求；外部取消 cancelled；超时 timeout；断网 network', async () => {
  let called = 0
  const bare = new DeepSeekConfig({
    dir: mkdtempSync(join(tmpdir(), 'keeper-dschat-')),
    cipher: null,
    fetchImpl: (async () => {
      called += 1
      return new Response('', { status: 200 })
    }) as unknown as typeof fetch,
  })
  assert.deepEqual(await bare.chatJson({ messages: [{ role: 'user', content: 'x' }], maxTokens: 10 }), {
    ok: false,
    kind: 'not_configured',
  })
  assert.equal(called, 0)

  const aborted = new AbortController()
  aborted.abort()
  const slow = makeConfig(async () => {
    if (aborted.signal.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' })
    return okBody('{}')
  })
  const c1 = await slow.chatJson({ messages: [{ role: 'user', content: 'x' }], maxTokens: 10, signal: aborted.signal })
  assert.equal(c1.ok, false)
  if (!c1.ok) assert.equal(c1.kind, 'cancelled')

  const timeoutCfg = makeConfig(() => {
    throw Object.assign(new Error('timed out'), { name: 'TimeoutError' })
  })
  const c2 = await timeoutCfg.chatJson({ messages: [{ role: 'user', content: 'x' }], maxTokens: 10, timeoutMs: 20 })
  assert.equal(c2.ok, false)
  if (!c2.ok) assert.equal(c2.kind, 'timeout')

  const netCfg = makeConfig(() => {
    throw new TypeError('fetch failed')
  })
  const c3 = await netCfg.chatJson({ messages: [{ role: 'user', content: 'x' }], maxTokens: 10 })
  assert.equal(c3.ok, false)
  if (!c3.ok) assert.equal(c3.kind, 'network')
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `cd d:\Seed\video-keeper\apps\pc; node --test test/deepseek-chat.test.ts`
Expected: FAIL（`chatJson` / `parseRetryAfter` 不存在）

- [ ] **Step 3: 扩展 `deepseek.ts`**

在 `DeepSeekTestResult` 后新增类型与函数，并在类内新增方法：

```ts
export type ChatJsonOutcome =
  | { ok: true; content: string; finishReason: string }
  | { ok: false; kind: 'not_configured' }
  | { ok: false; kind: 'unauthorized'; status: number }
  | { ok: false; kind: 'rate_limited'; status: number; retryAfterMs: number | null }
  | { ok: false; kind: 'http'; status: number }
  | { ok: false; kind: 'network' | 'timeout' | 'cancelled'; message: string }

export interface ChatJsonOptions {
  messages: Array<{ role: 'system' | 'user'; content: string }>
  maxTokens: number
  signal?: AbortSignal
  timeoutMs?: number
}

/** Retry-After 支持秒数或 HTTP 日期；非法返回 null */
export function parseRetryAfter(value: string | null): number | null {
  if (value === null) return null
  const trimmed = value.trim()
  if (trimmed === '') return null
  if (/^\d+$/.test(trimmed)) return Number(trimmed) * 1000
  const at = Date.parse(trimmed)
  return Number.isNaN(at) ? null : Math.max(0, at - Date.now())
}
```

类内方法（放在 `test()` 之后）：

```ts
  /** 内部 chat 调用：Key 只在本方法内使用，返回值与错误文案永不携带 Key */
  async chatJson(opts: ChatJsonOptions): Promise<ChatJsonOutcome> {
    this.ensureLoaded()
    const key = this.memoryKey
    if (key === null) return { ok: false, kind: 'not_configured' }
    const timeoutSignal = AbortSignal.timeout(opts.timeoutMs ?? 60_000)
    const signal = opts.signal ? AbortSignal.any([opts.signal, timeoutSignal]) : timeoutSignal
    try {
      const res = await this.fetchImpl(`${this.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          model: this.model,
          messages: opts.messages,
          max_tokens: opts.maxTokens,
          temperature: 0,
          response_format: { type: 'json_object' },
          stream: false,
        }),
        signal,
      })
      if (res.status === 401 || res.status === 403) return { ok: false, kind: 'unauthorized', status: res.status }
      if (res.status === 429) {
        return { ok: false, kind: 'rate_limited', status: 429, retryAfterMs: parseRetryAfter(res.headers.get('retry-after')) }
      }
      if (!res.ok) return { ok: false, kind: 'http', status: res.status }
      const body = (await res.json().catch(() => null)) as
        | { choices?: Array<{ message?: { content?: unknown }; finish_reason?: unknown }> }
        | null
      const choice = body?.choices?.[0]
      if (!choice || typeof choice.message?.content !== 'string') return { ok: false, kind: 'http', status: res.status }
      return {
        ok: true,
        content: choice.message.content,
        finishReason: typeof choice.finish_reason === 'string' ? choice.finish_reason : 'stop',
      }
    } catch (err) {
      if (opts.signal?.aborted) return { ok: false, kind: 'cancelled', message: '已取消' }
      const name = err instanceof Error ? err.name : ''
      if (timeoutSignal.aborted || name === 'TimeoutError' || name === 'AbortError') {
        return { ok: false, kind: 'timeout', message: '请求超时' }
      }
      return { ok: false, kind: 'network', message: '网络不可达' }
    }
  }
```

- [ ] **Step 4: 运行测试**

Run: `cd d:\Seed\video-keeper\apps\pc; node --test test/deepseek-chat.test.ts test/settings-deepseek.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```powershell
cd d:\Seed\video-keeper; git add apps/pc/src/main/config/deepseek.ts apps/pc/test/deepseek-chat.test.ts; git commit -m "feat(deepseek): 内部 chatJson 调用与状态映射"
```

---

### Task 5: 限频/重试/拆批客户端 `client.ts`

**Files:**
- Create: `apps/pc/src/main/library/deepseek-sync/client.ts`
- Test: `apps/pc/test/deepseek-client.test.ts`

**Interfaces:**
- Produces:
  - 常量 `MIN_INTERVAL_MS = 1200`、`BACKOFF_MS = [2000, 5000] as const`、`MAX_ATTEMPTS = 3`、`RETRY_AFTER_CAP_MS = 30_000`
  - `defaultSleep(ms: number, signal?: AbortSignal): Promise<void>`
  - `class DeepSeekClient { constructor(opts: { config: DeepSeekConfig; sleep?: typeof defaultSleep; now?: () => number; maxRequests?: number | null }); get requests(): number; requestParsed<T>(req: { system: string; user: string; maxTokens: number }, parse: (content: string) => { ok: true; value: T } | { ok: false }, signal: AbortSignal): Promise<ParsedOutcome<T>> }`
  - `type ParsedOutcome<T> = { ok: true; value: T } | { ok: false; kind: 'unauthorized' | 'cancelled' | 'failed' | 'split' | 'limit' }`（`limit` = 已达 `maxRequests` 上限未派发）

- [ ] **Step 1: 写失败测试 `apps/pc/test/deepseek-client.test.ts`**

```ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DeepSeekConfig } from '../src/main/config/deepseek.ts'
import { BACKOFF_MS, DeepSeekClient, MIN_INTERVAL_MS } from '../src/main/library/deepseek-sync/client.ts'

function setup(handler: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  const config = new DeepSeekConfig({
    dir: mkdtempSync(join(tmpdir(), 'keeper-dsclient-')),
    cipher: null,
    fetchImpl: (async (input: string | URL | Request, init?: RequestInit) => handler(String(input), init)) as unknown as typeof fetch,
  })
  config.update({ apiKey: 'sk-client-001' })
  const sleeps: number[] = []
  let clock = 0
  const client = new DeepSeekClient({
    config,
    now: () => clock,
    sleep: async (ms: number) => {
      sleeps.push(ms)
      clock += ms
    },
  })
  return { client, sleeps }
}

const chat = (content: string, finish = 'stop') =>
  new Response(JSON.stringify({ choices: [{ message: { content }, finish_reason: finish }] }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  })

const parseOk = (content: string) =>
  content === '""' ? ({ ok: false } as const) : ({ ok: true, value: content } as const)

const req = { system: 's', user: 'x', maxTokens: 10 }

test('TC-DS-CL1 并发串行 + 请求间隔 ≥1200ms', async () => {
  const { client, sleeps } = setup(() => chat('"ok"'))
  const r1 = await client.requestParsed(req, parseOk, new AbortController().signal)
  const r2 = await client.requestParsed(req, parseOk, new AbortController().signal)
  assert.equal(r1.ok, true)
  assert.equal(r2.ok, true)
  assert.equal(client.requests, 2)
  assert.ok(sleeps.some((ms) => ms >= MIN_INTERVAL_MS), '第二个请求前等待最小间隔')
})

test('TC-DS-CL1b maxRequests 达上限返回 limit 且不再发请求', async () => {
  let calls = 0
  const config = new DeepSeekConfig({
    dir: mkdtempSync(join(tmpdir(), 'keeper-dsclient-')),
    cipher: null,
    fetchImpl: (async () => {
      calls += 1
      return chat('"ok"')
    }) as unknown as typeof fetch,
  })
  config.update({ apiKey: 'sk-client-001' })
  const client = new DeepSeekClient({ config, now: () => 0, sleep: async () => {}, maxRequests: 1 })
  const first = await client.requestParsed(req, parseOk, new AbortController().signal)
  assert.equal(first.ok, true)
  const second = await client.requestParsed(req, parseOk, new AbortController().signal)
  assert.deepEqual(second, { ok: false, kind: 'limit' })
  assert.equal(calls, 1)
})

test('TC-DS-CL2 5xx 最多 3 次尝试，退避 2000 → 5000', async () => {
  let calls = 0
  const { client, sleeps } = setup(() => {
    calls += 1
    return new Response('', { status: 500 })
  })
  const r = await client.requestParsed(req, parseOk, new AbortController().signal)
  assert.deepEqual(r, { ok: false, kind: 'failed' })
  assert.equal(calls, 3)
  assert.ok(sleeps.includes(BACKOFF_MS[0]))
  assert.ok(sleeps.includes(BACKOFF_MS[1]))
})

test('TC-DS-CL3 429 优先 Retry-After 且封顶 30s', async () => {
  let calls = 0
  const { client, sleeps } = setup(() => {
    calls += 1
    if (calls === 1) return new Response('', { status: 429, headers: { 'retry-after': '5' } })
    return chat('"ok"')
  })
  const r = await client.requestParsed(req, parseOk, new AbortController().signal)
  assert.equal(r.ok, true)
  assert.ok(sleeps.includes(5000))

  let calls2 = 0
  const capped = setup(() => {
    calls2 += 1
    if (calls2 === 1) return new Response('', { status: 429, headers: { 'retry-after': '999' } })
    return chat('"ok"')
  })
  await capped.client.requestParsed(req, parseOk, new AbortController().signal)
  assert.ok(capped.sleeps.some((ms) => ms === 30_000), 'Retry-After 封顶 30 秒')
})

test('TC-DS-CL4 截断直接返回 split 不重试；非截断非法 JSON 重试 1 次后 split', async () => {
  let calls = 0
  const trunc = setup(() => {
    calls += 1
    return chat('{"items":[', 'length')
  })
  const r1 = await trunc.client.requestParsed(req, parseOk, new AbortController().signal)
  assert.deepEqual(r1, { ok: false, kind: 'split' })
  assert.equal(calls, 1, '截断不原批重试')

  let badCalls = 0
  const bad = setup(() => {
    badCalls += 1
    return chat('""')
  })
  const r2 = await bad.client.requestParsed(req, parseOk, new AbortController().signal)
  assert.deepEqual(r2, { ok: false, kind: 'split' })
  assert.equal(badCalls, 2, '非法 JSON 原批重试 1 次后拆半')
})

test('TC-DS-CL5 401 立即停止；退避中取消立刻返回 cancelled', async () => {
  let calls = 0
  const unauth = setup(() => {
    calls += 1
    return new Response('', { status: 401 })
  })
  assert.deepEqual(await unauth.client.requestParsed(req, parseOk, new AbortController().signal), {
    ok: false,
    kind: 'unauthorized',
  })
  assert.equal(calls, 1)

  const controller = new AbortController()
  const config = new DeepSeekConfig({
    dir: mkdtempSync(join(tmpdir(), 'keeper-dsclient-')),
    cipher: null,
    fetchImpl: (async () => new Response('', { status: 500 })) as unknown as typeof fetch,
  })
  config.update({ apiKey: 'sk-client-001' })
  const cancelClient = new DeepSeekClient({
    config,
    now: () => 0,
    sleep: (ms, signal) =>
      new Promise((_resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('timeout')), 0)
        timer.unref?.()
        const onAbort = () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))
        if (signal?.aborted) onAbort()
        else signal?.addEventListener('abort', onAbort, { once: true })
        controller.signal.addEventListener('abort', () => onAbort(), { once: true })
        if (ms > 100_000) throw new Error('unexpected wait')
      }),
  })
  const pending = cancelClient.requestParsed(req, parseOk, controller.signal)
  setTimeout(() => controller.abort(), 5)
  const r = await pending
  assert.deepEqual(r, { ok: false, kind: 'cancelled' })
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `cd d:\Seed\video-keeper\apps\pc; node --test test/deepseek-client.test.ts`
Expected: FAIL（模块不存在）

- [ ] **Step 3: 实现 `client.ts`**

```ts
import type { ChatJsonOutcome, DeepSeekConfig } from '../../config/deepseek.ts'

export const MIN_INTERVAL_MS = 1200
export const BACKOFF_MS = [2000, 5000] as const
export const MAX_ATTEMPTS = 3
export const RETRY_AFTER_CAP_MS = 30_000

export function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))
      return
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      clearTimeout(timer)
      reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

export type ParsedOutcome<T> =
  | { ok: true; value: T }
  | { ok: false; kind: 'unauthorized' | 'cancelled' | 'failed' | 'split' | 'limit' }

export interface BatchRequest {
  system: string
  user: string
  maxTokens: number
}

export interface ClientOptions {
  config: DeepSeekConfig
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>
  now?: () => number
  /** 本轮请求总次数上限；达到后不再派发，返回 limit */
  maxRequests?: number | null
}

/**
 * 同步专用客户端：单并发顺序调用（由调用方 await 保证）、最小请求间隔、429/5xx 重试、
 * 截断/非法 JSON 交给调用方拆批。所有等待均可被 AbortSignal 打断。
 */
export class DeepSeekClient {
  private readonly config: DeepSeekConfig
  private readonly sleep: (ms: number, signal?: AbortSignal) => Promise<void>
  private readonly now: () => number
  private readonly maxRequests: number | null
  private lastEndedAt = Number.NEGATIVE_INFINITY
  private requestCount = 0

  constructor(opts: ClientOptions) {
    this.config = opts.config
    this.sleep = opts.sleep ?? defaultSleep
    this.now = opts.now ?? Date.now
    this.maxRequests = opts.maxRequests ?? null
  }

  get requests(): number {
    return this.requestCount
  }

  private async single(req: BatchRequest, signal: AbortSignal): Promise<ChatJsonOutcome> {
    if (signal.aborted) return { ok: false, kind: 'cancelled', message: '已取消' }
    const wait = MIN_INTERVAL_MS - (this.now() - this.lastEndedAt)
    if (Number.isFinite(this.lastEndedAt) && wait > 0) {
      try {
        await this.sleep(wait, signal)
      } catch {
        return { ok: false, kind: 'cancelled', message: '已取消' }
      }
    }
    if (signal.aborted) return { ok: false, kind: 'cancelled', message: '已取消' }
    this.requestCount += 1
    const out = await this.config.chatJson({
      messages: [
        { role: 'system', content: req.system },
        { role: 'user', content: req.user },
      ],
      maxTokens: req.maxTokens,
      signal,
    })
    this.lastEndedAt = this.now()
    return out
  }

  /** 单批请求 + 重试 + 解析校验；返回 split 时调用方按拆半规则递归 */
  async requestParsed<T>(
    req: BatchRequest,
    parse: (content: string) => { ok: true; value: T } | { ok: false },
    signal: AbortSignal,
  ): Promise<ParsedOutcome<T>> {
    let parseFailures = 0
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
      if (this.maxRequests !== null && this.requestCount >= this.maxRequests) return { ok: false, kind: 'limit' }
      const out = await this.single(req, signal)
      if (signal.aborted || (!out.ok && out.kind === 'cancelled')) return { ok: false, kind: 'cancelled' }
      if (!out.ok && (out.kind === 'unauthorized' || out.kind === 'not_configured')) {
        return { ok: false, kind: 'unauthorized' }
      }
      if (out.ok) {
        if (out.finishReason === 'length') return { ok: false, kind: 'split' }
        const parsed = parse(out.content)
        if (parsed.ok) return { ok: true, value: parsed.value }
        parseFailures += 1
        if (parseFailures >= 2) return { ok: false, kind: 'split' }
        continue
      }
      if (out.kind === 'rate_limited') {
        if (attempt >= MAX_ATTEMPTS) return { ok: false, kind: 'failed' }
        const wait =
          out.retryAfterMs !== null
            ? Math.min(out.retryAfterMs, RETRY_AFTER_CAP_MS)
            : BACKOFF_MS[Math.min(attempt - 1, BACKOFF_MS.length - 1)]
        try {
          await this.sleep(wait, signal)
        } catch {
          return { ok: false, kind: 'cancelled' }
        }
        continue
      }
      // http / network / timeout
      if (attempt >= MAX_ATTEMPTS) return { ok: false, kind: 'failed' }
      try {
        await this.sleep(BACKOFF_MS[Math.min(attempt - 1, BACKOFF_MS.length - 1)], signal)
      } catch {
        return { ok: false, kind: 'cancelled' }
      }
    }
    return { ok: false, kind: 'failed' }
  }
}
```

- [ ] **Step 4: 运行测试**

Run: `cd d:\Seed\video-keeper\apps\pc; node --test test/deepseek-client.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```powershell
cd d:\Seed\video-keeper; git add apps/pc/src/main/library/deepseek-sync/client.ts apps/pc/test/deepseek-client.test.ts; git commit -m "feat(sync): DeepSeek 限频/重试/截断拆批客户端"
```

---

### Task 6: 覆盖重放 + 写入器 `deepseek-sync/merge.ts`

**Files:**
- Modify: `apps/pc/src/main/library/identity.ts`（`IpKind` 增 `'origin'`）
- Modify: `apps/pc/src/main/library/merge.ts`（导出 `tagIdOf`、`MergeOverride`、`writeMergeOverride`；override 增 `poster`/`source`，重放同步恢复 poster）
- Create: `apps/pc/src/main/library/deepseek-sync/merge.ts`
- Test: `apps/pc/test/deepseek-merge.test.ts`

**Interfaces:**
- Consumes: `addCredit` / `rebuildCastPairs`（`people.ts`）、`computeGroupId` / `computeIpId` / `normalizeTitle`（`identity.ts`）、`DetailData`/`DetailKind`（`prompts.ts`）
- Produces:
  - `identity.ts`：`IpKind` 含 `'origin'`
  - `merge.ts`：`export interface MergeOverride { title; year; overview?; airDate?; foreignName?; poster?; source?; at }`、`export function writeMergeOverride(db, ipId, override)`、`export function tagIdOf(name)`
  - `deepseek-sync/merge.ts`：`originIdOf(zhName, year?)`、`albumIdOf(zhName, year?)`、`ensureSeriesRoot(db,{title,year,now})`、`ensureSeason(db,seriesId,season,now)`、`ensureEpisodeIp(db,{seriesTitle,seriesYear,season,episode,now})`、`ensureLeafIp(db,{kind,title,year,now})`、`bindMaterial(db,materialId,ipId,now)`、`applyDetailResult(db,{ipId,kind,data,now})`

- [ ] **Step 1: 写失败测试 `apps/pc/test/deepseek-merge.test.ts`**

```ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ensureDatabases } from '../src/main/db/migrate.ts'
import { scanAll } from '../src/main/library/scan.ts'
import { bindAll } from '../src/main/library/bind.ts'
import { MERGE_OVERRIDE_PREFIX } from '../src/main/library/merge.ts'
import {
  albumIdOf,
  applyDetailResult,
  ensureEpisodeIp,
  ensureLeafIp,
  originIdOf,
} from '../src/main/library/deepseek-sync/merge.ts'

function fresh(): { root: string; db: DatabaseSync } {
  const root = mkdtempSync(join(tmpdir(), 'keeper-dsmerge-'))
  ensureDatabases(root)
  return { root, db: new DatabaseSync(join(root, 'library.db')) }
}

test('TC-DS-M1 电影写入：标量覆盖 + 人物/出演/标签/原著/override', () => {
  const { db } = fresh()
  const ipId = ensureLeafIp(db, { kind: 'movie', title: '九门', year: 2026, now: 1 })
  applyDetailResult(db, {
    ipId,
    kind: 'movie',
    now: 100,
    data: {
      zhName: '九门 电影',
      foreignName: 'Nine Gates',
      year: 2026,
      overview: '简介',
      poster: 'p.jpg',
      directors: ['导演甲'],
      cast: [{ actor: '张三', character: '李四', role: 'lead', ord: 1 }],
      tags: ['悬疑', '奇幻'],
      originWork: { zhName: '九门小说', year: 2010, author: [{ name: '作者甲' }] },
    },
  })

  const ip = db.prepare('SELECT title, year, overview, poster, foreign_name, content_type FROM library_ip WHERE id = ?').get(ipId) as Record<string, unknown>
  assert.equal(ip.title, '九门 电影')
  assert.equal(ip.content_type, 'movie')
  assert.equal(ip.poster, 'p.jpg')

  const credits = db
    .prepare("SELECT p.name, c.role, c.cast_role AS castRole FROM library_credit c JOIN library_person p ON p.id = c.person_id WHERE c.ip_id = ? ORDER BY c.role, p.name")
    .all(ipId) as { name: string; role: string; castRole: string | null }[]
  assert.ok(credits.some((c) => c.name === '导演甲' && c.role === 'director'))
  assert.ok(credits.some((c) => c.name === '张三' && c.role === 'actor' && c.castRole === 'lead'))
  assert.ok(credits.some((c) => c.name === '李四' && c.role === 'character'))
  const pairs = db.prepare('SELECT role, ord FROM library_cast_pair WHERE ip_id = ?').all(ipId) as { role: string; ord: number }[]
  assert.deepEqual(pairs, [{ role: 'lead', ord: 1 }])

  const tags = db.prepare('SELECT t.zh_name AS name FROM library_ip_tag it JOIN library_tag t ON t.id = it.tag_id WHERE it.ip_id = ? ORDER BY it.ord').all(ipId) as { name: string }[]
  assert.deepEqual(tags.map((t) => t.name), ['悬疑', '奇幻'])

  const originId = originIdOf('九门小说', 2010)
  const origin = db.prepare('SELECT kind, content_type, title, year FROM library_ip WHERE id = ?').get(originId) as Record<string, unknown>
  assert.equal(origin.kind, 'origin')
  assert.equal(origin.content_type, null)
  const edge = db.prepare("SELECT 1 AS x FROM library_edge WHERE parent_id = ? AND child_id = ? AND relation = 'ip_origin'").get(ipId, originId)
  assert.ok(edge !== undefined)
  const authors = db.prepare("SELECT p.name FROM library_credit c JOIN library_person p ON p.id = c.person_id WHERE c.ip_id = ? AND c.role = 'author'").all(originId) as { name: string }[]
  assert.deepEqual(authors.map((a) => a.name), ['作者甲'])

  const raw = db.prepare('SELECT value FROM library_meta WHERE key = ?').get(`${MERGE_OVERRIDE_PREFIX}${ipId}`) as { value: string }
  const override = JSON.parse(raw.value) as { title: string; poster: string; source: string }
  assert.equal(override.title, '九门 电影')
  assert.equal(override.poster, 'p.jpg')
  assert.equal(override.source, 'deepseek')
  db.close()
})

test('TC-DS-M2 写回后跑 bindAll 值保持；空值不清空旧值', () => {
  const { root, db } = fresh()
  for (const d of ['media/video', 'media/audio', 'media/subtitles']) mkdirSync(join(root, ...d.split('/')), { recursive: true })
  writeFileSync(join(root, 'media', 'video', '九门.2026.mp4'), Buffer.alloc(512))
  scanAll(db, root)
  db.prepare("UPDATE library_file SET probe_state = 'ok', probe_json = '{}'").run()
  bindAll(db, 10)
  const row = db.prepare("SELECT id FROM library_ip WHERE kind = 'movie'").get() as { id: string }
  applyDetailResult(db, {
    ipId: row.id,
    kind: 'movie',
    now: 100,
    data: { zhName: '九门 电影', year: 2026, overview: '简介', poster: 'p.jpg', tags: ['悬疑'], directors: ['导演甲'] },
  })

  bindAll(db, 200)
  const kept = db.prepare('SELECT title, year, overview, poster FROM library_ip WHERE id = ?').get(row.id) as Record<string, unknown>
  assert.equal(kept.title, '九门 电影')
  assert.equal(kept.year, 2026)
  assert.equal(kept.overview, '简介')
  assert.equal(kept.poster, 'p.jpg')

  applyDetailResult(db, { ipId: row.id, kind: 'movie', now: 300, data: {} })
  const after = db.prepare('SELECT title, overview, poster FROM library_ip WHERE id = ?').get(row.id) as Record<string, unknown>
  assert.equal(after.title, '九门 电影')
  assert.equal(after.overview, '简介')
  assert.equal(after.poster, 'p.jpg')
  const tagCount = (db.prepare('SELECT COUNT(*) AS c FROM library_ip_tag WHERE ip_id = ?').get(row.id) as { c: number }).c
  assert.equal(tagCount, 1, '空数组不替换已有标签')
  db.close()
})

test('TC-DS-M3 剧集：TVSeries 不存标签、根 tags 落叶子、各集导演不同', () => {
  const { db } = fresh()
  const ep1 = ensureEpisodeIp(db, { seriesTitle: '权游', seriesYear: 2020, season: 7, episode: 1, now: 1 })
  const ep2 = ensureEpisodeIp(db, { seriesTitle: '权游', seriesYear: 2020, season: 7, episode: 2, now: 1 })
  const series = db.prepare("SELECT id FROM library_ip WHERE kind = 'tvseries'").get() as { id: string }

  applyDetailResult(db, {
    ipId: series.id,
    kind: 'tvseries',
    now: 100,
    data: { zhName: '权游', overview: '剧集简介', tags: ['奇幻'], originWork: { zhName: '原著', author: [{ name: '马丁' }] } },
  })
  applyDetailResult(db, { ipId: ep1, kind: 'episode', now: 101, data: { zhName: '第一集', directors: ['导演甲'], cast: [{ actor: '演员甲', role: 'guest', ord: 2 }] } })
  applyDetailResult(db, { ipId: ep2, kind: 'episode', now: 102, data: { zhName: '第二集', directors: ['导演乙'] } })

  const seriesTags = (db.prepare('SELECT COUNT(*) AS c FROM library_ip_tag WHERE ip_id = ?').get(series.id) as { c: number }).c
  assert.equal(seriesTags, 0, 'TVSeries 本身不存标签')
  for (const id of [ep1, ep2]) {
    const names = (db.prepare('SELECT t.zh_name AS name FROM library_ip_tag it JOIN library_tag t ON t.id = it.tag_id WHERE it.ip_id = ?').all(id) as { name: string }[]).map((t) => t.name)
    assert.deepEqual(names, ['奇幻'], '根 tags 落到每集')
  }
  const dirOf = (ipId: string) =>
    (db.prepare("SELECT p.name FROM library_credit c JOIN library_person p ON p.id = c.person_id WHERE c.ip_id = ? AND c.role = 'director'").all(ipId) as { name: string }[]).map((d) => d.name)
  assert.deepEqual(dirOf(ep1), ['导演甲'])
  assert.deepEqual(dirOf(ep2), ['导演乙'])
  db.close()
})

test('TC-DS-M4 音乐专辑持有歌手与原著；原著替换清理孤儿', () => {
  const { db } = fresh()
  const song = ensureLeafIp(db, { kind: 'music', title: '歌', year: 2021, now: 1 })
  applyDetailResult(db, {
    ipId: song,
    kind: 'music',
    now: 100,
    data: { zhName: '歌', voicers: ['歌手甲'], album: { zhName: '专辑', year: 2020 }, originWork: { zhName: '原曲', author: [{ name: '作者甲' }] } },
  })
  const albumId = albumIdOf('专辑', 2020)
  const album = db.prepare('SELECT kind, content_type, title FROM library_ip WHERE id = ?').get(albumId) as Record<string, unknown>
  assert.equal(album.kind, 'album')
  assert.equal(album.content_type, null)
  const edge = db.prepare("SELECT 1 AS x FROM library_edge WHERE parent_id = ? AND child_id = ? AND relation = 'album_item'").get(albumId, song)
  assert.ok(edge !== undefined)
  const voicer = db.prepare("SELECT 1 AS x FROM library_credit WHERE ip_id = ? AND role = 'voicer'").get(albumId)
  assert.ok(voicer !== undefined, '歌手写在专辑上')
  const oldOrigin = originIdOf('原曲', null)
  assert.ok(db.prepare('SELECT 1 AS x FROM library_ip WHERE id = ?').get(oldOrigin) !== undefined)

  applyDetailResult(db, { ipId: song, kind: 'music', now: 200, data: { originWork: { zhName: '另一首原曲' } } })
  assert.equal(db.prepare('SELECT 1 AS x FROM library_ip WHERE id = ?').get(oldOrigin), undefined, '孤儿原著被清理')
  assert.equal((db.prepare('SELECT COUNT(*) AS c FROM library_credit WHERE ip_id = ?').get(oldOrigin) as { c: number }).c, 0)
  db.close()
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `cd d:\Seed\video-keeper\apps\pc; node --test test/deepseek-merge.test.ts`
Expected: FAIL（模块不存在 / `writeMergeOverride` 不存在）

- [ ] **Step 3: 修改 `identity.ts` 与 `merge.ts`**

`identity.ts:4`：

```ts
export type IpKind = 'movie' | 'tvseries' | 'season' | 'episode' | 'shortVideo' | 'music' | 'album' | 'audiobook' | 'origin'
```

`merge.ts` 把私有 `MergeOverride` 改为导出并增字段与写入函数：

```ts
export interface MergeOverride {
  title: string
  year: number | null
  overview?: string | null
  airDate?: string | null
  foreignName?: string | null
  poster?: string | null
  source?: string
  at: number
}

export function writeMergeOverride(db: DatabaseSync, ipId: string, override: MergeOverride): void {
  writeMeta(db, `${MERGE_OVERRIDE_PREFIX}${ipId}`, JSON.stringify(override))
}
```

- 私有 `writeOverride` 改为调用 `writeMergeOverride(db, ipId, override)`；删除原接口定义。
- `mergeConfirmed` 内 `writeOverride(db, ipId, {...})` 增 `poster: clean(item.poster)`。
- `reapplyMergeOverrides` 的 UPDATE 改为：

```sql
UPDATE library_ip SET
  title = ?,
  year = ?,
  overview = COALESCE(?, overview),
  air_date = COALESCE(?, air_date),
  foreign_name = COALESCE(?, foreign_name),
  poster = COALESCE(?, poster),
  updated_at = COALESCE(?, updated_at)
WHERE id = ?
```

对应 `update.run(override.title, override.year ?? null, clean(override.overview), clean(override.airDate), clean(override.foreignName), clean(override.poster), override.at ?? null, ipId)`。
- `tagIdOf` 前加 `export`。

- [ ] **Step 4: 实现 `deepseek-sync/merge.ts`**

```ts
import { createHash } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { computeGroupId, computeIpId, normalizeTitle } from '../identity.ts'
import { tagIdOf, writeMergeOverride } from '../merge.ts'
import { addCredit, rebuildCastPairs } from '../people.ts'
import type { AlbumRef, CastData, DetailData, DetailKind, OriginWorkData } from './prompts.ts'

export interface ApplyInput {
  ipId: string
  kind: DetailKind
  data: DetailData
  now: number
}

const clean = (v: string | null | undefined): string | null => {
  if (v === null || v === undefined) return null
  const t = v.trim()
  return t === '' ? null : t
}
const sha1 = (s: string): string => createHash('sha1').update(s).digest('hex')

export function originIdOf(zhName: string, year?: number | null): string {
  return `ip_origin_${sha1(`${normalizeTitle(zhName)}|${year ?? '0000'}`)}`
}
export function albumIdOf(zhName: string, year?: number | null): string {
  return `ip_album_${sha1(`${normalizeTitle(zhName)}|${year ?? '0000'}`)}`
}

export function ensureSeriesRoot(db: DatabaseSync, opts: { title: string; year: number | null; now: number }): string {
  const id = computeGroupId('tvseries', '', normalizeTitle(opts.title))
  db.prepare(
    `INSERT INTO library_ip (id, kind, content_type, title, year, shard, updated_at) VALUES (?, 'tvseries', NULL, ?, ?, '', ?)
     ON CONFLICT(id) DO UPDATE SET
       title = CASE WHEN library_ip.title = '' THEN excluded.title ELSE library_ip.title END,
       year = COALESCE(library_ip.year, excluded.year),
       updated_at = excluded.updated_at`,
  ).run(id, opts.title, opts.year, opts.now)
  return id
}

export function ensureSeason(db: DatabaseSync, seriesId: string, season: number, now: number): string {
  const id = computeGroupId('season', seriesId, String(season))
  const series = db.prepare('SELECT title, year FROM library_ip WHERE id = ?').get(seriesId) as
    | { title: string; year: number | null }
    | undefined
  db.prepare(
    `INSERT INTO library_ip (id, kind, content_type, title, year, num, season, shard, updated_at)
     VALUES (?, 'season', NULL, ?, ?, ?, ?, '', ?)
     ON CONFLICT(id) DO UPDATE SET num = excluded.num, season = excluded.season, updated_at = excluded.updated_at`,
  ).run(id, series?.title ?? '', series?.year ?? null, season, season, now)
  db.prepare("INSERT OR IGNORE INTO library_edge (parent_id, child_id, relation, ord) VALUES (?, ?, 'series_season', ?)").run(
    seriesId,
    id,
    season,
  )
  return id
}

export function ensureEpisodeIp(
  db: DatabaseSync,
  opts: { seriesTitle: string; seriesYear: number | null; season: number; episode: number; now: number },
): string {
  const seriesId = ensureSeriesRoot(db, { title: opts.seriesTitle, year: opts.seriesYear, now: opts.now })
  const seasonId = ensureSeason(db, seriesId, opts.season, opts.now)
  const id = computeIpId({
    kind: 'episode',
    title: opts.seriesTitle,
    year: opts.seriesYear,
    season: opts.season,
    episode: opts.episode,
  })
  db.prepare(
    `INSERT INTO library_ip (id, kind, content_type, title, year, num, season, episode, shard, updated_at)
     VALUES (?, 'episode', 'episode', ?, ?, ?, ?, ?, '', ?)
     ON CONFLICT(id) DO UPDATE SET num = excluded.num, season = excluded.season, episode = excluded.episode,
       content_type = 'episode', updated_at = excluded.updated_at`,
  ).run(id, opts.seriesTitle, opts.seriesYear, opts.episode, opts.season, opts.episode, opts.now)
  db.prepare("INSERT OR IGNORE INTO library_edge (parent_id, child_id, relation, ord) VALUES (?, ?, 'season_episode', ?)").run(
    seasonId,
    id,
    opts.episode,
  )
  return id
}

export function ensureLeafIp(
  db: DatabaseSync,
  opts: { kind: 'movie' | 'shortVideo' | 'music' | 'audiobook'; title: string; year: number | null; now: number },
): string {
  const id = computeIpId({ kind: opts.kind, title: opts.title, year: opts.year, season: null, episode: null })
  db.prepare(
    `INSERT INTO library_ip (id, kind, content_type, title, year, shard, updated_at) VALUES (?, ?, ?, ?, ?, '', ?)
     ON CONFLICT(id) DO UPDATE SET content_type = excluded.content_type, updated_at = excluded.updated_at`,
  ).run(id, opts.kind, opts.kind, opts.title, opts.year, opts.now)
  return id
}

export function bindMaterial(db: DatabaseSync, materialId: string, ipId: string, now: number): void {
  db.prepare(
    `INSERT INTO library_binding (material_id, ip_id, role, ord) VALUES (?, ?, 'primary', 0)
     ON CONFLICT(material_id) DO UPDATE SET ip_id = excluded.ip_id, role = excluded.role, ord = excluded.ord`,
  ).run(materialId, ipId)
  db.prepare("UPDATE library_file SET state = 'usable', updated_at = ? WHERE id = ?").run(now, materialId)
}

function replaceTags(db: DatabaseSync, ipId: string, tags: string[]): void {
  db.prepare('DELETE FROM library_ip_tag WHERE ip_id = ?').run(ipId)
  const insertTag = db.prepare('INSERT OR IGNORE INTO library_tag (id, zh_name, foreign_name) VALUES (?, ?, NULL)')
  const insertIpTag = db.prepare('INSERT OR IGNORE INTO library_ip_tag (ip_id, tag_id, ord) VALUES (?, ?, ?)')
  tags.forEach((name, index) => {
    const tagId = tagIdOf(name)
    insertTag.run(tagId, name)
    insertIpTag.run(ipId, tagId, index + 1)
  })
}

function replaceRoleCredits(
  db: DatabaseSync,
  ipId: string,
  role: 'director' | 'voicer',
  names: string[],
  now: number,
): void {
  db.prepare('DELETE FROM library_credit WHERE ip_id = ? AND role = ?').run(ipId, role)
  names.forEach((name, index) => {
    addCredit(db, { ipId, name, role, ord: index + 1 }, now)
  })
}

function replaceCastCredits(db: DatabaseSync, ipId: string, cast: CastData[], now: number): void {
  db.prepare("DELETE FROM library_credit WHERE ip_id = ? AND role IN ('actor','character')").run(ipId)
  cast.forEach((entry, index) => {
    const actor = clean(entry.actor)
    const character = clean(entry.character)
    const ord = entry.ord ?? index + 1
    if (actor !== null) {
      addCredit(
        db,
        { ipId, name: actor, role: 'actor', ord, characterName: character ?? undefined, castRole: entry.role ?? 'supporting' },
        now,
      )
    }
    if (character !== null) addCredit(db, { ipId, name: character, role: 'character', ord }, now)
  })
  rebuildCastPairs(db)
}

function cleanupOrphanOrigin(db: DatabaseSync, originId: string): void {
  const ref = db.prepare("SELECT 1 AS x FROM library_edge WHERE child_id = ? AND relation = 'ip_origin'").get(originId)
  if (ref !== undefined) return
  db.prepare('DELETE FROM library_credit WHERE ip_id = ?').run(originId)
  db.prepare("DELETE FROM library_ip WHERE id = ? AND kind = 'origin'").run(originId)
}

function replaceOrigin(db: DatabaseSync, ownerId: string, origin: OriginWorkData, now: number): void {
  const old = db
    .prepare("SELECT child_id FROM library_edge WHERE parent_id = ? AND relation = 'ip_origin'")
    .all(ownerId) as { child_id: string }[]
  db.prepare("DELETE FROM library_edge WHERE parent_id = ? AND relation = 'ip_origin'").run(ownerId)
  for (const row of old) cleanupOrphanOrigin(db, row.child_id)

  const id = originIdOf(origin.zhName, origin.year)
  db.prepare(
    `INSERT INTO library_ip (id, kind, content_type, title, year, overview, poster, foreign_name, shard, updated_at)
     VALUES (?, 'origin', NULL, ?, ?, ?, ?, ?, '', ?)
     ON CONFLICT(id) DO UPDATE SET title = excluded.title, year = excluded.year,
       overview = COALESCE(excluded.overview, library_ip.overview),
       poster = COALESCE(excluded.poster, library_ip.poster),
       foreign_name = COALESCE(excluded.foreign_name, library_ip.foreign_name),
       updated_at = excluded.updated_at`,
  ).run(id, origin.zhName, origin.year ?? null, clean(origin.overview), clean(origin.poster), clean(origin.foreignName), now)
  db.prepare("INSERT OR IGNORE INTO library_edge (parent_id, child_id, relation, ord) VALUES (?, ?, 'ip_origin', 1)").run(
    ownerId,
    id,
  )
  db.prepare("DELETE FROM library_credit WHERE ip_id = ? AND role = 'author'").run(id)
  origin.author.forEach((author, index) => {
    addCredit(db, { ipId: id, name: author.name, role: 'author', ord: index + 1 }, now)
  })
}

function ensureAlbum(db: DatabaseSync, album: AlbumRef, now: number): string {
  const id = albumIdOf(album.zhName, album.year)
  db.prepare(
    `INSERT INTO library_ip (id, kind, content_type, title, year, shard, updated_at) VALUES (?, 'album', NULL, ?, ?, '', ?)
     ON CONFLICT(id) DO UPDATE SET title = excluded.title, year = COALESCE(excluded.year, library_ip.year), updated_at = excluded.updated_at`,
  ).run(id, album.zhName, album.year ?? null, now)
  return id
}

function seriesEpisodeIds(db: DatabaseSync, seriesId: string): string[] {
  const rows = db
    .prepare(
      `SELECT se.child_id AS episode_id
       FROM library_edge ss
       JOIN library_edge se ON se.parent_id = ss.child_id AND se.relation = 'season_episode'
       WHERE ss.parent_id = ? AND ss.relation = 'series_season'
       ORDER BY se.ord`,
    )
    .all(seriesId) as { episode_id: string }[]
  return rows.map((r) => r.episode_id)
}

/** 把一条详情结果写入 IP（调用方负责事务）：非空标量覆盖、集合非空才替换、写 mergeOverride */
export function applyDetailResult(db: DatabaseSync, input: ApplyInput): void {
  const { ipId, kind, data, now } = input
  const existing = db.prepare('SELECT title, year FROM library_ip WHERE id = ?').get(ipId) as
    | { title: string; year: number | null }
    | undefined
  if (!existing) return

  const title = clean(data.zhName) ?? existing.title
  const contentType = kind === 'tvseries' ? null : kind
  db.prepare(
    `UPDATE library_ip SET
       title = ?,
       foreign_name = COALESCE(?, foreign_name),
       year = ?,
       overview = COALESCE(?, overview),
       poster = COALESCE(?, poster),
       air_date = COALESCE(?, air_date),
       content_type = ?,
       updated_at = ?
     WHERE id = ?`,
  ).run(
    title,
    clean(data.foreignName),
    data.year ?? existing.year ?? null,
    clean(data.overview),
    clean(data.poster),
    clean(data.airDate),
    contentType,
    now,
    ipId,
  )

  const row = db
    .prepare('SELECT title, year, overview, air_date, foreign_name, poster FROM library_ip WHERE id = ?')
    .get(ipId) as {
    title: string
    year: number | null
    overview: string | null
    air_date: string | null
    foreign_name: string | null
    poster: string | null
  }
  writeMergeOverride(db, ipId, {
    title: row.title,
    year: row.year,
    overview: row.overview,
    airDate: row.air_date,
    foreignName: row.foreign_name,
    poster: row.poster,
    source: 'deepseek',
    at: now,
  })

  const directors = data.directors ?? []
  if (directors.length > 0) replaceRoleCredits(db, ipId, 'director', directors, now)
  if (data.cast && data.cast.length > 0) replaceCastCredits(db, ipId, data.cast, now)

  if (kind === 'tvseries') {
    if (data.tags && data.tags.length > 0) {
      for (const epId of seriesEpisodeIds(db, ipId)) replaceTags(db, epId, data.tags)
    }
    if (data.originWork) replaceOrigin(db, ipId, data.originWork, now)
    return
  }
  if (kind === 'episode') {
    if (data.tags && data.tags.length > 0) replaceTags(db, ipId, data.tags)
    return
  }
  if (data.tags && data.tags.length > 0) replaceTags(db, ipId, data.tags)

  let holder = ipId
  if ((kind === 'music' || kind === 'audiobook') && data.album) {
    const albumId = ensureAlbum(db, data.album, now)
    db.prepare("INSERT OR IGNORE INTO library_edge (parent_id, child_id, relation, ord) VALUES (?, ?, 'album_item', 1)").run(
      albumId,
      ipId,
    )
    holder = albumId
  }
  const voicers = data.voicers ?? []
  if (voicers.length > 0) replaceRoleCredits(db, holder, 'voicer', voicers, now)
  if (holder !== ipId && data.cast && data.cast.length > 0) replaceCastCredits(db, holder, data.cast, now)
  if (data.originWork) replaceOrigin(db, holder, data.originWork, now)
}
```

- [ ] **Step 5: 运行测试**

Run: `cd d:\Seed\video-keeper\apps\pc; node --test test/deepseek-merge.test.ts test/crawler-merge.test.ts`
Expected: PASS

- [ ] **Step 6: Commit**

```powershell
cd d:\Seed\video-keeper; git add apps/pc/src/main/library/identity.ts apps/pc/src/main/library/merge.ts apps/pc/src/main/library/deepseek-sync/merge.ts apps/pc/test/deepseek-merge.test.ts; git commit -m "feat(sync): DeepSeek 结果写入器与 mergeOverride 覆盖重放"
```

---

### Task 7: 层级回退 + 分片投影 + 详情接口原著

**Files:**
- Create: `apps/pc/src/main/library/hierarchy.ts`
- Modify: `apps/pc/src/main/library/shards.ts`
- Modify: `apps/pc/src/main/library/query.ts`
- Modify: `apps/pc/src/main/library/people.ts`（新增 `getEffectiveCredits`）
- Modify: `apps/pc/src/main/server/routes/library.ts`
- Test: `apps/pc/test/deepseek-projection.test.ts`

**Interfaces:**
- Consumes: 写入器产物（`ip_origin`/`album_item` 边、`library_credit`、`library_person`、`library_edge`）
- Produces:
  - `hierarchy.ts`：`resolveIpParents(db, ipId) → { seasonId: string | null; seriesId: string | null }`、`fallbackChain(db, ipId, kind) → Record<string, unknown>[]`（自身 → 季 → 剧集）
  - `people.ts`：`getEffectiveCredits(db, ipId): PersonCredit[]`（自身缺失 director/actor 时回退季/剧集）
  - `query.ts`：`getIpDetail` 返回 `{ ip: { id, kind, title, year, foreignName, overview, poster, airDate } | null, origin: { id, title, year, authors: string[] } | null, materials }`（episode/season 回退季节元数据与原著）
  - `shards.ts`：`collectShardPayload` 投影 `kind='person'` 节点、`ip_director`/`ip_voicer` 边、季节回退的元数据/人物/cast_pair；`ip_node`/`ip_edge`/`cast_pair` 结构不变，`SHARD_SCHEMA_VERSION` 仍为 `'2'`

- [ ] **Step 1: 写失败测试 `apps/pc/test/deepseek-projection.test.ts`**

```ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ensureDatabases } from '../src/main/db/migrate.ts'
import { scanAll } from '../src/main/library/scan.ts'
import { bindAll } from '../src/main/library/bind.ts'
import { collectShardPayload, SHARD_SCHEMA_VERSION } from '../src/main/library/shards.ts'
import { getIpDetail, listIps } from '../src/main/library/query.ts'
import { getEffectiveCredits } from '../src/main/library/people.ts'
import { applyDetailResult, ensureEpisodeIp, ensureLeafIp } from '../src/main/library/deepseek-sync/merge.ts'

function withEpisodes(): { db: DatabaseSync; seriesId: string; ep1: string; ep2: string } {
  const root = mkdtempSync(join(tmpdir(), 'keeper-proj-'))
  for (const d of ['media/video', 'media/audio', 'media/subtitles']) mkdirSync(join(root, ...d.split('/')), { recursive: true })
  writeFileSync(join(root, 'media', 'video', '权游.S07E01.mkv'), Buffer.alloc(256))
  writeFileSync(join(root, 'media', 'video', '权游.S07E02.mkv'), Buffer.alloc(256))
  ensureDatabases(root)
  const db = new DatabaseSync(join(root, 'library.db'))
  scanAll(db, root)
  db.prepare("UPDATE library_file SET probe_state = 'ok', probe_json = '{}'").run()
  bindAll(db, 10)
  const series = db.prepare("SELECT id FROM library_ip WHERE kind = 'tvseries'").get() as { id: string }
  const eps = db.prepare("SELECT id, episode FROM library_ip WHERE kind = 'episode' ORDER BY episode").all() as {
    id: string
    episode: number
  }[]
  return { db, seriesId: series.id, ep1: eps[0].id, ep2: eps[1].id }
}

test('TC-DS-PRJ1 分片投影：person/origin 节点、导演/原著边、季节回退、cast 回退', () => {
  const { db, seriesId, ep1, ep2 } = withEpisodes()
  applyDetailResult(db, {
    ipId: seriesId,
    kind: 'tvseries',
    now: 100,
    data: {
      zhName: '权游',
      overview: '剧集简介',
      poster: 'p.jpg',
      foreignName: 'GoT',
      year: 2020,
      directors: ['总导演'],
      cast: [{ actor: '张三', character: '李四', role: 'lead', ord: 1 }],
      tags: ['奇幻'],
      originWork: { zhName: '原著小说', year: 1996, author: [{ name: '马丁' }] },
    },
  })
  applyDetailResult(db, { ipId: ep1, kind: 'episode', now: 101, data: { zhName: '第一集', overview: '第一集简介', directors: ['单集导演'] } })

  const payload = collectShardPayload(db)
  assert.equal(SHARD_SCHEMA_VERSION, '2')
  const nodes = payload.ip_node as Array<Record<string, unknown>>
  const origin = nodes.find((n) => n.kind === 'origin')
  assert.equal(origin?.zh_name, '原著小说')
  const person = nodes.find((n) => n.kind === 'person' && n.zh_name === '马丁')
  assert.ok(person !== undefined, '作者投影为 person 节点')
  assert.equal(person?.content_type, null)

  const edges = payload.ip_edge as Array<Record<string, unknown>>
  assert.ok(edges.some((e) => e.parent_id === seriesId && e.relation === 'ip_origin'))
  assert.ok(edges.some((e) => e.parent_id === seriesId && e.relation === 'ip_director'))
  assert.ok(edges.some((e) => e.parent_id === ep1 && e.relation === 'ip_director' && e.child_id !== undefined), 'ep1 自身导演边')

  const ep2Node = nodes.find((n) => n.id === ep2) as Record<string, unknown>
  assert.equal(ep2Node.overview, '剧集简介', 'ep2 缺简介回退剧集')
  assert.equal(ep2Node.poster, 'p.jpg')
  assert.equal(ep2Node.foreign_name, 'GoT')
  assert.equal(ep2Node.year, 2020)
  const ep1Node = nodes.find((n) => n.id === ep1) as Record<string, unknown>
  assert.equal(ep1Node.overview, '第一集简介', 'ep1 自身值优先')

  const pairs = payload.cast_pair as Array<Record<string, unknown>>
  assert.ok(pairs.some((p) => p.ip_id === seriesId), '剧集自身 cast')
  assert.ok(pairs.some((p) => p.ip_id === ep2), 'ep2 缺自身 cast 时继承剧集')
  assert.ok(pairs.some((p) => p.ip_id === ep1), 'ep1 缺自身 cast 时继承剧集')

  applyDetailResult(db, { ipId: ep1, kind: 'episode', now: 102, data: { cast: [{ actor: '客串甲', role: 'guest', ord: 1 }] } })
  const pairsAfter = collectShardPayload(db).cast_pair as Array<Record<string, unknown>>
  assert.ok(pairsAfter.some((p) => p.ip_id === ep1 && p.actor_id !== undefined), 'ep1 有自身 cast 后用自身')
  assert.equal((pairsAfter.filter((p) => p.ip_id === ep1) as unknown[]).length, 1, 'ep1 有自身 cast 时不继承剧集')

  const detail = getIpDetail(db, ep2)
  assert.equal(detail.origin?.title, '原著小说')
  assert.deepEqual(detail.origin?.authors, ['马丁'])
  assert.equal(detail.ip?.overview, '剧集简介')

  const ep1Credits = getEffectiveCredits(db, ep1)
  assert.ok(ep1Credits.some((c) => c.role === 'director' && c.name === '单集导演'))
  assert.ok(!ep1Credits.some((c) => c.role === 'director' && c.name === '总导演'), '自身有导演不回退')
  assert.ok(ep1Credits.some((c) => c.role === 'actor' && c.name === '张三'), '缺演员时回退剧集')
  const ep2Credits = getEffectiveCredits(db, ep2)
  assert.ok(ep2Credits.some((c) => c.role === 'director' && c.name === '总导演'))
  db.close()
})

test('TC-DS-PRJ2 专辑投影与可播放白名单不含 origin/person/album', () => {
  const { db } = withEpisodes()
  const song = ensureLeafIp(db, { kind: 'music', title: '歌', year: 2021, now: 1 })
  applyDetailResult(db, {
    ipId: song,
    kind: 'music',
    now: 100,
    data: { zhName: '歌', voicers: ['歌手甲'], album: { zhName: '专辑', year: 2020 }, originWork: { zhName: '原曲', author: [{ name: '作者甲' }] } },
  })
  const payload = collectShardPayload(db)
  const nodes = payload.ip_node as Array<Record<string, unknown>>
  const album = nodes.find((n) => n.kind === 'album')
  assert.equal(album?.zh_name, '专辑')
  assert.equal(album?.content_type, null)
  const edges = payload.ip_edge as Array<Record<string, unknown>>
  assert.ok(edges.some((e) => e.relation === 'album_item' && e.child_id === song))
  assert.ok(edges.some((e) => e.relation === 'ip_voicer'), '歌手投影为 ip_voicer 边')
  const list = listIps(db, { pageSize: 200 })
  const ids = list.items.map((i) => i.id)
  assert.ok(ids.includes(song))
  assert.ok(!(list.items as Array<{ kind: string }>).some((i) => ['origin', 'album', 'person'].includes(i.kind)))
  db.close()
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `cd d:\Seed\video-keeper\apps\pc; node --test test/deepseek-projection.test.ts`
Expected: FAIL（缺 `hierarchy.ts` / `getEffectiveCredits` / 投影未实现）

- [ ] **Step 3: 新建 `hierarchy.ts`**

```ts
import type { DatabaseSync } from 'node:sqlite'

export interface IpParents {
  seasonId: string | null
  seriesId: string | null
}

/** 剧集层级父子：episode → season → tvseries；season 也可直接查到 seriesId */
export function resolveIpParents(db: DatabaseSync, ipId: string): IpParents {
  const seriesOf = (seasonId: string | null): string | null => {
    if (seasonId === null) return null
    const row = db
      .prepare("SELECT parent_id FROM library_edge WHERE child_id = ? AND relation = 'series_season'")
      .get(seasonId) as { parent_id: string } | undefined
    return row?.parent_id ?? null
  }
  const seasonEdge = db
    .prepare("SELECT parent_id FROM library_edge WHERE child_id = ? AND relation = 'season_episode'")
    .get(ipId) as { parent_id: string } | undefined
  if (seasonEdge) return { seasonId: seasonEdge.parent_id, seriesId: seriesOf(seasonEdge.parent_id) }
  return { seasonId: null, seriesId: seriesOf(ipId) }
}

/** 回退链：自身 → 季（仅 episode）→ 剧集 */
export function fallbackChain(db: DatabaseSync, ipId: string, kind: string): Array<Record<string, unknown>> {
  const chain: Array<Record<string, unknown>> = []
  const self = db.prepare('SELECT * FROM library_ip WHERE id = ?').get(ipId) as Record<string, unknown> | undefined
  if (!self) return chain
  chain.push(self)
  if (kind !== 'episode' && kind !== 'season') return chain
  const parents = resolveIpParents(db, ipId)
  if (kind === 'episode' && parents.seasonId !== null) {
    const season = db.prepare('SELECT * FROM library_ip WHERE id = ?').get(parents.seasonId) as Record<string, unknown> | undefined
    if (season) chain.push(season)
  }
  if (parents.seriesId !== null) {
    const series = db.prepare('SELECT * FROM library_ip WHERE id = ?').get(parents.seriesId) as Record<string, unknown> | undefined
    if (series) chain.push(series)
  }
  return chain
}
```

- [ ] **Step 4: 改 `shards.ts`（替换 `collectShardPayload` 及内部查询）**

文件内新增行类型与辅助函数，`collectShardPayload` 改为（其余导出与 `buildShards` 不动）：

```ts
interface IpRow {
  id: string
  kind: string
  content_type: string | null
  title: string
  year: number | null
  overview: string | null
  air_date: string | null
  num: number | null
  is_character: number | null
  foreign_name: string | null
  poster: string | null
  season: number | null
  episode: number | null
}
interface EdgeRow {
  parent_id: string
  child_id: string
  relation: string
  ord: number
}
interface CastPairRow {
  id: string
  ip_id: string
  character_id: string | null
  actor_id: string | null
  role: string | null
  ord: number
}

export function collectShardPayload(db: DatabaseSync): ShardPayload {
  const ipRows = db
    .prepare(
      `SELECT id, kind, content_type, title, year, overview, air_date, num, is_character, foreign_name, poster, season, episode
       FROM library_ip ORDER BY id`,
    )
    .all() as unknown as IpRow[]
  const ipById = new Map(ipRows.map((r) => [r.id, r]))

  const edgeRows = db
    .prepare('SELECT parent_id, child_id, relation, ord FROM library_edge ORDER BY parent_id, child_id, relation')
    .all() as unknown as EdgeRow[]
  const seasonByEpisode = new Map<string, string>()
  const seriesBySeason = new Map<string, string>()
  for (const e of edgeRows) {
    if (e.relation === 'season_episode') seasonByEpisode.set(e.child_id, e.parent_id)
    if (e.relation === 'series_season') seriesBySeason.set(e.child_id, e.parent_id)
  }
  const parentsOf = (ipId: string): string[] => {
    const out: string[] = []
    const seasonId = seasonByEpisode.get(ipId)
    if (seasonId) out.push(seasonId)
    const seriesId = seriesBySeason.get(ipId) ?? (seasonId ? seriesBySeason.get(seasonId) : undefined)
    if (seriesId && !out.includes(seriesId)) out.push(seriesId)
    return out
  }
  const effective = (ipId: string, field: 'overview' | 'poster' | 'foreign_name' | 'year'): unknown => {
    for (const id of [ipId, ...parentsOf(ipId)]) {
      const row = ipById.get(id)
      const value = row ? (row as unknown as Record<string, unknown>)[field] : null
      if (value !== null && value !== undefined) return value
    }
    return null
  }

  const ipNode: ShardIpNode[] = ipRows.map((row) => {
    const inherits = row.kind === 'episode' || row.kind === 'season'
    return {
      id: row.id,
      kind: row.kind,
      content_type: row.content_type,
      zh_name: row.title,
      foreign_name: inherits ? (effective(row.id, 'foreign_name') as string | null) : row.foreign_name,
      poster: inherits ? (effective(row.id, 'poster') as string | null) : row.poster,
      num: row.num,
      is_character: row.is_character,
      year: inherits ? (effective(row.id, 'year') as number | null) : row.year,
      overview: inherits ? (effective(row.id, 'overview') as string | null) : row.overview,
      air_date: row.air_date,
    }
  })
  const personNodes = (
    db.prepare('SELECT id, name, is_character FROM library_person ORDER BY id').all() as unknown as {
      id: string
      name: string
      is_character: number
    }[]
  ).map<ShardIpNode>((p) => ({
    id: p.id,
    kind: 'person',
    content_type: null,
    zh_name: p.name,
    foreign_name: null,
    poster: null,
    num: null,
    is_character: p.is_character,
    year: null,
    overview: null,
    air_date: null,
  }))
  ipNode.push(...personNodes)
  ipNode.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))

  const edgeSeen = new Set<string>()
  const ipEdge: Array<Record<string, unknown>> = []
  const pushEdge = (parentId: string, childId: string, relation: string, ord: number) => {
    const k = `${parentId}|${childId}|${relation}`
    if (edgeSeen.has(k)) return
    edgeSeen.add(k)
    ipEdge.push({ parent_id: parentId, child_id: childId, relation, ord })
  }
  for (const e of edgeRows) pushEdge(e.parent_id, e.child_id, e.relation, e.ord)

  const personEdges = new Map<string, Array<{ child_id: string; ord: number }>>()
  const credits = db
    .prepare("SELECT ip_id, person_id, role, ord FROM library_credit WHERE role IN ('director','voicer') ORDER BY ip_id, ord")
    .all() as unknown as { ip_id: string; person_id: string; role: string; ord: number }[]
  for (const c of credits) {
    const relation = c.role === 'director' ? 'ip_director' : 'ip_voicer'
    const key = `${c.ip_id}|${relation}`
    const list = personEdges.get(key) ?? []
    list.push({ child_id: c.person_id, ord: c.ord })
    personEdges.set(key, list)
  }
  for (const [key, entries] of personEdges) {
    const sep = key.lastIndexOf('|')
    const ipId = key.slice(0, sep)
    const relation = key.slice(sep + 1)
    for (const e of entries) pushEdge(ipId, e.child_id, relation, e.ord)
  }
  for (const row of ipRows) {
    if (row.kind !== 'episode' && row.kind !== 'season') continue
    for (const relation of ['ip_director', 'ip_voicer']) {
      if (personEdges.has(`${row.id}|${relation}`)) continue
      for (const parentId of parentsOf(row.id)) {
        const inherited = personEdges.get(`${parentId}|${relation}`)
        if (inherited && inherited.length > 0) {
          for (const e of inherited) pushEdge(row.id, e.child_id, relation, e.ord)
          break
        }
      }
    }
  }

  const castRows = db
    .prepare('SELECT id, ip_id, character_id, actor_id, role, ord FROM library_cast_pair ORDER BY id')
    .all() as unknown as CastPairRow[]
  const castByIp = new Map<string, CastPairRow[]>()
  for (const row of castRows) {
    const list = castByIp.get(row.ip_id) ?? []
    list.push(row)
    castByIp.set(row.ip_id, list)
  }
  const castPair: Array<Record<string, unknown>> = castRows.map((r) => ({ ...r }))
  for (const row of ipRows) {
    if (row.kind !== 'episode' && row.kind !== 'season') continue
    if ((castByIp.get(row.id) ?? []).length > 0) continue
    for (const parentId of parentsOf(row.id)) {
      const inherited = castByIp.get(parentId)
      if (inherited && inherited.length > 0) {
        for (const r of inherited) {
          const id = 'cp_inh_' + createHash('sha256').update(`${row.id}|${r.id}`).digest('hex').slice(0, 24)
          castPair.push({ id, ip_id: row.id, character_id: r.character_id, actor_id: r.actor_id, role: r.role, ord: r.ord })
        }
        break
      }
    }
  }

  const tag = db.prepare('SELECT id, zh_name, foreign_name FROM library_tag ORDER BY id').all()
  const material = db
    .prepare(
      `SELECT id, path, kind, format, size_bytes, mtime, probe_state
       FROM library_file WHERE state = 'usable' AND probe_state = 'ok' ORDER BY id`,
    )
    .all()
  const binding = db
    .prepare(
      `SELECT b.material_id, b.ip_id, b.role, b.ord
       FROM library_binding b JOIN library_file f ON f.id = b.material_id
       WHERE f.state = 'usable' AND f.probe_state = 'ok' ORDER BY b.material_id`,
    )
    .all()
  return { ip_node: ipNode, ip_edge: ipEdge, cast_pair: castPair, tag, material, material_binding: binding }
}
```

- [ ] **Step 5: 改 `query.ts` 与 `people.ts` 与 `routes/library.ts`**

`query.ts` 顶部加 `import { fallbackChain, resolveIpParents } from './hierarchy.ts'`，替换 `IpDetail` 与 `getIpDetail`：

```ts
export interface IpOriginDetail {
  id: string
  title: string
  year: number | null
  authors: string[]
}

export interface IpDetail {
  ip: {
    id: string
    kind: string
    title: string
    year: number | null
    foreignName: string | null
    overview: string | null
    poster: string | null
    airDate: string | null
  } | null
  origin: IpOriginDetail | null
  materials: LibraryFileRow[]
}
```

```ts
function readOrigin(db: DatabaseSync, ipId: string): IpOriginDetail | null {
  const row = db
    .prepare(
      `SELECT o.id, o.title, o.year FROM library_edge e JOIN library_ip o ON o.id = e.child_id
       WHERE e.parent_id = ? AND e.relation = 'ip_origin' AND o.kind = 'origin' LIMIT 1`,
    )
    .get(ipId) as { id: string; title: string; year: number | null } | undefined
  if (!row) return null
  const authors = (
    db
      .prepare(
        `SELECT p.name FROM library_credit c JOIN library_person p ON p.id = c.person_id
         WHERE c.ip_id = ? AND c.role = 'author' ORDER BY c.ord, p.name`,
      )
      .all(row.id) as { name: string }[]
  ).map((r) => r.name)
  return { id: row.id, title: row.title, year: row.year, authors }
}

export function getIpDetail(db: DatabaseSync, ipId: string): IpDetail {
  const base = db.prepare('SELECT * FROM library_ip WHERE id = ?').get(ipId) as Record<string, unknown> | undefined
  if (!base) return { ip: null, origin: null, materials: [] }
  const kind = String(base.kind)
  const chain = fallbackChain(db, ipId, kind)
  const effective = (field: string): unknown => {
    for (const row of chain) {
      const v = row[field]
      if (v !== null && v !== undefined) return v
    }
    return null
  }
  const parents = resolveIpParents(db, ipId)
  let origin = readOrigin(db, ipId)
  if (!origin && kind === 'episode' && parents.seasonId) origin = readOrigin(db, parents.seasonId)
  if (!origin && (kind === 'episode' || kind === 'season') && parents.seriesId) origin = readOrigin(db, parents.seriesId)

  // materials 沿用原函数上方已查好的变量与 LibraryFileRow 投影，不改其 SQL
  return {
    ip: {
      id: String(base.id),
      kind,
      title: formatIpTitle({
        kind,
        title: String(base.title),
        season: (base.season as number | null) ?? null,
        episode: (base.episode as number | null) ?? null,
      }),
      year: (effective('year') as number | null) ?? null,
      foreignName: (effective('foreign_name') as string | null) ?? null,
      overview: (effective('overview') as string | null) ?? null,
      poster: (effective('poster') as string | null) ?? null,
      airDate: (base.air_date as string | null) ?? null,
    },
    origin,
    materials,
  }
}
```

> 实现提示：先保留原 `getIpDetail` 开头到 `materials` 查询（含 `durationSeconds` 投影）的既有代码，删除旧的 `return`，替换为上面的 `return`（新增 `foreignName/overview/poster/airDate` 与 `origin`）；不要改 materials 的 SQL 与字段名。

`people.ts` 顶部加 `import { resolveIpParents } from './hierarchy.ts'`，文件尾追加：

```ts
/** 查询用人物关系：Episode/Season 自身缺 director 或 actor 时回退所属季/剧集；不写回库 */
export function getEffectiveCredits(db: DatabaseSync, ipId: string): PersonCredit[] {
  const row = db.prepare('SELECT kind FROM library_ip WHERE id = ?').get(ipId) as { kind: string } | undefined
  if (!row) return []
  const own = getIpCredits(db, ipId)
  const parents = resolveIpParents(db, ipId)
  const chain: string[] = []
  if (row.kind === 'episode' && parents.seasonId) chain.push(parents.seasonId)
  if ((row.kind === 'episode' || row.kind === 'season') && parents.seriesId) chain.push(parents.seriesId)
  const out = [...own]
  for (const role of ['director', 'actor'] as const) {
    const hasOwn = own.some((c) => (role === 'actor' ? c.role === 'actor' : c.role === role))
    if (hasOwn) continue
    for (const parentId of chain) {
      const inherited = getIpCredits(db, parentId).filter((c) =>
        role === 'actor' ? c.role === 'actor' || c.role === 'character' : c.role === role,
      )
      if (inherited.length > 0) {
        out.push(...inherited)
        break
      }
    }
  }
  return out
}
```

`routes/library.ts`：import 改 `getEffectiveCredits`（不再用 `getIpCredits`），详情路由返回：

```ts
return { ...getIpDetail(data, id), credits: getEffectiveCredits(data, id) }
```

- [ ] **Step 6: 运行测试**

Run: `cd d:\Seed\video-keeper\apps\pc; node --test test/deepseek-projection.test.ts test/shards.test.ts test/people.test.ts test/library-routes.test.ts`
Expected: PASS（若既有测试断言 `getIpDetail` 字段集合，按新形状同步）

- [ ] **Step 7: Commit**

```powershell
cd d:\Seed\video-keeper; git add apps/pc/src/main/library/hierarchy.ts apps/pc/src/main/library/shards.ts apps/pc/src/main/library/query.ts apps/pc/src/main/library/people.ts apps/pc/src/main/server/routes/library.ts apps/pc/test/deepseek-projection.test.ts; git commit -m "feat(library): Begin 分片人物/原著/专辑投影与剧集回退"
```

---

### Task 8: 同步计划器 `planner.ts`

**Files:**
- Create: `apps/pc/src/main/library/deepseek-sync/planner.ts`
- Test: `apps/pc/test/deepseek-planner.test.ts`

**Interfaces:**
- Consumes: `normalize.ts`（`syncRootKey`/`syncEpisodeKey`/`clueFromPath`/`isGarbageTitle`/`unescapeQueryTitle`/`resolveEpisodeRootKey`）、`hierarchy.resolveIpParents`、`query.PLAYABLE_IP_KINDS`
- Produces:
  - `type SyncMode = 'incremental' | 'full'`
  - `type PlanAction = 'sync' | 'reuse_ambiguous' | 'skip_garbage' | 'rebind'`
  - `type DetailKindName = RootDetailKind | 'episode'`
  - `interface PlanItem { key; label; title; year; season; episode; kind: ClassifyType | null; detailKind: DetailKindName | null; ipId: string | null; action: PlanAction; candidatesJson: string | null; materialIds: string[]; sourcePaths: string[] }`
  - `interface PlanSummary { mode; items: PlanItem[]; counts: { roots; episodes; unboundFiles; objects; byKind; skipped }; estimatedBatches: { classify; detail }; estimatedTokens: { min; max } }`
  - `buildPlan(db, mode) → PlanSummary`（纯读，不写库、不调 DeepSeek）
  - `detailKindOfKind(kind: ClassifyType): DetailKindName | null`
  - 口径补充：本期音频叶子（music/audiobook）即使已有 `album` 根也按叶子自身查询（`album` 字段由详情结果回填并建 album 节点，不单独给 album 根发请求）；剧集根若增量已跳过，其集对象的根 kind 由 service 从 `library_deepseek_sync` 缓存补齐。

- [ ] **Step 1: 写失败测试 `apps/pc/test/deepseek-planner.test.ts`**

```ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ensureDatabases } from '../src/main/db/migrate.ts'
import { scanAll } from '../src/main/library/scan.ts'
import { bindAll } from '../src/main/library/bind.ts'
import { insertPendingFile } from '../src/main/library/identity.ts'
import { buildPlan } from '../src/main/library/deepseek-sync/planner.ts'
import { syncEpisodeKey, syncRootKey } from '../src/main/library/deepseek-sync/normalize.ts'

function rootWith(files: string[]): { root: string; db: DatabaseSync } {
  const root = mkdtempSync(join(tmpdir(), 'keeper-plan-'))
  for (const d of ['media/video', 'media/audio', 'media/subtitles']) mkdirSync(join(root, ...d.split('/')), { recursive: true })
  for (const f of files) writeFileSync(join(root, ...f.split('/')), Buffer.alloc(128))
  ensureDatabases(root)
  const db = new DatabaseSync(join(root, 'library.db'))
  scanAll(db, root)
  db.prepare("UPDATE library_file SET probe_state = 'ok', probe_json = '{}'").run()
  bindAll(db, 10)
  return { root, db }
}

test('TC-DS-PL1 已绑定剧集：1 根 + 2 集，纯读不写同步表', () => {
  const { db } = rootWith(['media/video/九门.S01E01.mkv', 'media/video/九门.S01E02.mkv'])
  const plan = buildPlan(db, 'incremental')
  const rootKey = syncRootKey('九门', null)
  assert.equal(plan.counts.roots, 1)
  assert.equal(plan.counts.episodes, 2)
  assert.equal(plan.counts.unboundFiles, 0)
  assert.equal(plan.counts.objects, 3)
  const keys = plan.items.map((i) => i.key).sort()
  assert.deepEqual(keys, [rootKey, syncEpisodeKey(rootKey, 1, 1), syncEpisodeKey(rootKey, 1, 2)].sort())
  const root = plan.items.find((i) => i.key === rootKey)
  assert.equal(root?.action, 'sync')
  assert.equal(root?.kind, null, '未缓存分类需先分类')
  assert.equal(root?.detailKind, null)
  const ep = plan.items.find((i) => i.key === syncEpisodeKey(rootKey, 1, 1))
  assert.equal(ep?.detailKind, 'episode')
  assert.equal(ep?.ipId !== null, true)
  assert.equal((db.prepare('SELECT COUNT(*) AS c FROM library_sync_run').get() as { c: number }).c, 0)
  assert.equal((db.prepare('SELECT COUNT(*) AS c FROM library_deepseek_sync').get() as { c: number }).c, 0)
  db.close()
})

test('TC-DS-PL2 未绑定文件归组：集文件建根+集，垃圾名 skip_garbage', () => {
  const root = mkdtempSync(join(tmpdir(), 'keeper-plan-un-'))
  ensureDatabases(root)
  const db = new DatabaseSync(join(root, 'library.db'))
  const now = 1
  insertPendingFile(db, { relPath: 'media/video/九门.E01.mkv', kind: 'video', format: 'mkv', size: 10, mtime: now, now })
  insertPendingFile(db, { relPath: 'media/video/九门.E02.mkv', kind: 'video', format: 'mkv', size: 10, mtime: now, now })
  insertPendingFile(db, { relPath: 'media/video/123--.mp4', kind: 'video', format: 'mp4', size: 10, mtime: now, now })

  const plan = buildPlan(db, 'incremental')
  assert.equal(plan.counts.roots, 1)
  assert.equal(plan.counts.episodes, 2)
  assert.equal(plan.counts.unboundFiles, 2)
  assert.equal(plan.counts.skipped, 1)
  const rootKey = syncRootKey('九门', null)
  assert.ok(plan.items.some((i) => i.key === rootKey && i.ipId === null && i.materialIds.length === 0))
  const ep1 = plan.items.find((i) => i.key === syncEpisodeKey(rootKey, 1, 1))
  assert.equal(ep1?.materialIds.length, 1)
  assert.equal(ep1?.ipId, null)
  const garbage = plan.items.find((i) => i.action === 'skip_garbage')
  assert.ok(garbage?.key.startsWith('skip|'))
  assert.equal(garbage?.label, '123--.mp4')
  db.close()
})

test('TC-DS-PL3 增量/全量过滤：success/skipped 跳过、ambiguous 复用、failed 上限 3、unknown 全量也跳', () => {
  const { db } = rootWith([
    'media/video/成功片.2020.mp4',
    'media/video/未知片.2020.mp4',
    'media/video/多候选.2020.mp4',
    'media/video/失败片.2020.mp4',
  ])
  const ipOf = (title: string): string =>
    (db.prepare('SELECT id FROM library_ip WHERE title = ?').get(title) as { id: string }).id
  const keyOf = (title: string): string => syncRootKey(title, 2020)
  const insert = db.prepare(
    'INSERT INTO library_deepseek_sync (key, ip_id, kind, status, candidates_json, error, fail_count, updated_at) VALUES (?,?,?,?,?,?,?,1)',
  )
  insert.run(keyOf('成功片'), ipOf('成功片'), 'movie', 'success', null, null, 0)
  insert.run(keyOf('未知片'), ipOf('未知片'), 'unknown', 'skipped', null, null, 0)
  insert.run(keyOf('多候选'), ipOf('多候选'), 'movie', 'ambiguous', JSON.stringify([{ title: '多候选', foreignName: null, year: 2020, type: 'movie', overview: null }]), null, 0)
  insert.run(keyOf('失败片'), ipOf('失败片'), 'movie', 'failed', null, 'E_BATCH_FAILED', 3)

  const inc = buildPlan(db, 'incremental')
  assert.equal(inc.items.some((i) => i.key === keyOf('成功片')), false)
  assert.equal(inc.items.some((i) => i.key === keyOf('未知片')), false)
  assert.equal(inc.items.some((i) => i.key === keyOf('失败片')), false)
  const amb = inc.items.find((i) => i.key === keyOf('多候选'))
  assert.equal(amb?.action, 'reuse_ambiguous')
  assert.ok((amb?.candidatesJson ?? '').includes('多候选'))
  assert.equal(inc.counts.objects, 1, 'ambiguous 计入对象但不发请求')

  // 失败次数未到上限时增量重试
  db.prepare("UPDATE library_deepseek_sync SET fail_count = 2 WHERE key = ?").run(keyOf('失败片'))
  const inc2 = buildPlan(db, 'incremental')
  assert.ok(inc2.items.some((i) => i.key === keyOf('失败片') && i.action === 'sync'))

  const full = buildPlan(db, 'full')
  assert.ok(full.items.some((i) => i.key === keyOf('成功片') && i.action === 'sync'))
  assert.ok(full.items.some((i) => i.key === keyOf('多候选') && i.action === 'sync'))
  assert.ok(full.items.some((i) => i.key === keyOf('失败片') && i.action === 'sync'))
  assert.equal(full.items.some((i) => i.key === keyOf('未知片')), false, 'unknown 全量也跳过')
  db.close()
})

test('TC-DS-PL4 ip_id 映射稳定 key；未绑定文件匹配已有 IP 走 rebind', () => {
  const { db } = rootWith(['media/video/九门.2026.mp4'])
  const ipId = (db.prepare('SELECT id FROM library_ip WHERE title = ?').get('九门') as { id: string }).id
  db.prepare('UPDATE library_ip SET title = ? WHERE id = ?').run('模型改过的名字', ipId)
  db.prepare(
    'INSERT INTO library_deepseek_sync (key, ip_id, kind, status, fail_count, updated_at) VALUES (?,?,?,?,0,1)',
  ).run('root|原名|2026', ipId, 'movie', 'success')

  // 未绑定文件：解析标题与新标题不同，只按文件名键匹配不到 → rebind 不成立；改用同键原名文件验证直接绑定
  const now = 2
  insertPendingFile(db, { relPath: 'media/video/原名.2026.mkv', kind: 'video', format: 'mkv', size: 10, mtime: now, now })
  const plan = buildPlan(db, 'incremental')
  const mapped = plan.items.find((i) => i.key === 'root|原名|2026')
  assert.ok(mapped !== undefined, '复用 ip_id 映射的旧 key，不按新标题重算')
  assert.equal(mapped?.action, 'rebind')
  assert.equal(mapped?.ipId, ipId)
  assert.equal(mapped?.materialIds.length, 1)
  assert.equal(plan.counts.objects, 0, 'rebind 不计入 DeepSeek 对象')
  db.close()
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `cd d:\Seed\video-keeper\apps\pc; node --test test/deepseek-planner.test.ts`
Expected: FAIL（模块不存在）

- [ ] **Step 3: 实现 `planner.ts`**

```ts
import type { DatabaseSync } from 'node:sqlite'
import { resolveIpParents } from '../hierarchy.ts'
import { PLAYABLE_IP_KINDS } from '../query.ts'
import {
  clueFromPath,
  isGarbageTitle,
  syncEpisodeKey,
  syncRootKey,
  unescapeQueryTitle,
} from './normalize.ts'
import type { ClassifyType, RootDetailKind } from './prompts.ts'

export type SyncMode = 'incremental' | 'full'
export type PlanAction = 'sync' | 'reuse_ambiguous' | 'skip_garbage' | 'rebind'
export type DetailKindName = RootDetailKind | 'episode'

export interface PlanItem {
  key: string
  label: string
  title: string
  year: number | null
  season: number | null
  episode: number | null
  kind: ClassifyType | null
  detailKind: DetailKindName | null
  ipId: string | null
  action: PlanAction
  candidatesJson: string | null
  materialIds: string[]
  sourcePaths: string[]
}

export interface PlanSummary {
  mode: SyncMode
  items: PlanItem[]
  counts: {
    roots: number
    episodes: number
    unboundFiles: number
    objects: number
    byKind: Record<string, number>
    skipped: number
  }
  estimatedBatches: { classify: number; detail: number }
  estimatedTokens: { min: number; max: number }
}

interface SyncRow {
  key: string
  ip_id: string | null
  kind: string | null
  status: string
  candidates_json: string | null
  fail_count: number
}
interface IpRow {
  id: string
  kind: string
  title: string
  year: number | null
  season: number | null
  episode: number | null
}

export function detailKindOfKind(kind: ClassifyType): DetailKindName | null {
  return kind === 'unknown' ? null : kind
}

const isEpisodeKey = (key: string): boolean => key.startsWith('episode|')

export function buildPlan(db: DatabaseSync, mode: SyncMode): PlanSummary {
  const syncRows = db
    .prepare('SELECT key, ip_id, kind, status, candidates_json, fail_count FROM library_deepseek_sync')
    .all() as unknown as SyncRow[]
  const byKey = new Map(syncRows.map((r) => [r.key, r]))
  const byIp = new Map<string, SyncRow>()
  for (const r of syncRows) if (r.ip_id) byIp.set(r.ip_id, r)

  const ipPlaceholders = [...PLAYABLE_IP_KINDS, 'tvseries'].map(() => '?').join(',')
  const ipRows = db
    .prepare(`SELECT id, kind, title, year, season, episode FROM library_ip WHERE kind IN (${ipPlaceholders})`)
    .all(...PLAYABLE_IP_KINDS, 'tvseries') as unknown as IpRow[]
  const ipById = new Map(ipRows.map((r) => [r.id, r]))

  const items = new Map<string, PlanItem>()
  const ensure = (seed: Partial<PlanItem> & { key: string }): PlanItem => {
    const existing = items.get(seed.key)
    if (existing) return existing
    const item: PlanItem = {
      key: seed.key,
      label: seed.label ?? seed.key,
      title: seed.title ?? '',
      year: seed.year ?? null,
      season: seed.season ?? null,
      episode: seed.episode ?? null,
      kind: seed.kind ?? null,
      detailKind: seed.detailKind ?? null,
      ipId: seed.ipId ?? null,
      action: seed.action ?? 'sync',
      candidatesJson: seed.candidatesJson ?? null,
      materialIds: seed.materialIds ?? [],
      sourcePaths: seed.sourcePaths ?? [],
    }
    items.set(item.key, item)
    return item
  }

  // 1) 已绑定的非剧集叶子：movie / shortVideo / music / audiobook
  for (const row of ipRows) {
    if (row.kind === 'episode' || row.kind === 'tvseries') continue
    const mapped = byIp.get(row.id)
    const key = mapped?.key ?? syncRootKey(row.title, row.year)
    const sync = mapped ?? byKey.get(key) ?? null
    ensure({
      key,
      label: row.title,
      title: row.title,
      year: row.year,
      kind: (sync?.kind as ClassifyType | null) ?? null,
      ipId: row.id,
    })
  }

  // 2) 已绑定剧集：剧集根对象 + 每集对象
  const seriesKeyCache = new Map<string, string>()
  for (const row of ipRows) {
    if (row.kind !== 'episode') continue
    const parents = resolveIpParents(db, row.id)
    const seriesId = parents.seriesId ?? parents.seasonId
    const seriesRow = seriesId ? ipById.get(seriesId) : undefined
    const seriesTitle = seriesRow?.kind === 'tvseries' ? seriesRow.title : row.title
    const seriesYear = seriesRow?.kind === 'tvseries' ? seriesRow.year : row.year
    let rootKey: string
    if (seriesId) {
      const mappedRoot = byIp.get(seriesId)?.key
      rootKey = mappedRoot ?? seriesKeyCache.get(seriesId) ?? syncRootKey(seriesTitle, seriesYear)
      seriesKeyCache.set(seriesId, rootKey)
    } else {
      rootKey = syncRootKey(seriesTitle, seriesYear)
    }
    const rootSync = (seriesId ? byIp.get(seriesId) : undefined) ?? byKey.get(rootKey) ?? null
    ensure({
      key: rootKey,
      label: seriesTitle,
      title: seriesTitle,
      year: seriesYear,
      kind: (rootSync?.kind as ClassifyType | null) ?? null,
      ipId: seriesId ?? null,
    })
    const mappedEp = byIp.get(row.id)
    const epKey = mappedEp?.key ?? syncEpisodeKey(rootKey, row.season ?? 1, row.episode ?? 1)
    const epSync = mappedEp ?? byKey.get(epKey) ?? null
    ensure({
      key: epKey,
      label: row.title,
      title: seriesTitle,
      year: seriesYear,
      season: row.season ?? 1,
      episode: row.episode ?? 1,
      kind: (epSync?.kind as ClassifyType | null) ?? null,
      detailKind: 'episode',
      ipId: row.id,
    })
  }

  // 3) 未绑定可播放文件：按文件名线索归组 / 匹配已有 IP
  const unbound = db
    .prepare(
      `SELECT f.id, f.path, f.kind FROM library_file f
       WHERE f.state = 'usable' AND f.kind IN ('video','audio')
         AND NOT EXISTS (SELECT 1 FROM library_binding b WHERE b.material_id = f.id)
       ORDER BY f.path`,
    )
    .all() as unknown as { id: string; path: string; kind: string }[]
  const isSeriesRoot = (item: PlanItem): boolean =>
    item.detailKind === 'tvseries' ||
    [...items.values()].some((i) => isEpisodeKey(i.key) && i.key.startsWith(`episode|${item.key}|`))

  for (const file of unbound) {
    const clue = clueFromPath(file.path)
    const base = file.path.slice(file.path.lastIndexOf('/') + 1)
    if (isGarbageTitle(clue.title)) {
      ensure({
        key: `skip|${file.id}`,
        label: base,
        title: '',
        action: 'skip_garbage',
        materialIds: [file.id],
        sourcePaths: [file.path],
      })
      continue
    }
    const title = unescapeQueryTitle(clue.title)
    const rootKey = syncRootKey(clue.title, clue.year)
    if (clue.isEpisode) {
      ensure({ key: rootKey, label: title, title, year: clue.year })
      const epKey = syncEpisodeKey(rootKey, clue.season, clue.episode)
      const existingEp = items.get(epKey)
      if (existingEp) {
        existingEp.sourcePaths.push(file.path)
        existingEp.materialIds.push(file.id)
        if (existingEp.ipId !== null) existingEp.action = 'rebind'
      } else {
        ensure({
          key: epKey,
          label: base,
          title,
          year: clue.year,
          season: clue.season,
          episode: clue.episode,
          detailKind: 'episode',
          materialIds: [file.id],
          sourcePaths: [file.path],
        })
      }
      continue
    }
    const existing = items.get(rootKey)
    if (existing && existing.ipId !== null && !isSeriesRoot(existing)) {
      existing.action = 'rebind'
      existing.sourcePaths.push(file.path)
      existing.materialIds.push(file.id)
      continue
    }
    if (existing && isSeriesRoot(existing)) {
      const epKey = syncEpisodeKey(rootKey, 1, 1)
      const ep = ensure({
        key: epKey,
        label: base,
        title,
        year: clue.year,
        season: 1,
        episode: 1,
        detailKind: 'episode',
        materialIds: [file.id],
        sourcePaths: [file.path],
      })
      if (ep.ipId !== null) ep.action = 'rebind'
      continue
    }
    const item = ensure({ key: rootKey, label: base, title, year: clue.year })
    item.sourcePaths.push(file.path)
    item.materialIds.push(file.id)
  }

  // 4) detailKind 推导 + 增量/全量过滤
  for (const item of [...items.values()]) {
    if (item.action !== 'sync') continue
    if (isEpisodeKey(item.key)) item.detailKind = 'episode'
    else if (item.kind) item.detailKind = detailKindOfKind(item.kind)

    const mapped = item.ipId ? byIp.get(item.ipId) : undefined
    const sync = mapped ?? byKey.get(item.key) ?? null
    if (!sync) continue
    if (item.kind === null && sync.kind) item.kind = sync.kind as ClassifyType
    if (mode === 'incremental') {
      if (sync.status === 'success' || sync.status === 'skipped') {
        items.delete(item.key)
        continue
      }
      if (sync.status === 'ambiguous') {
        item.action = 'reuse_ambiguous'
        item.candidatesJson = sync.candidates_json
        continue
      }
      if (sync.status === 'failed' && sync.fail_count >= 3) {
        items.delete(item.key)
      }
      continue
    }
    if (sync.kind === 'unknown' || sync.status === 'skipped') items.delete(item.key)
  }

  const all = [...items.values()]
  const actionable = all.filter((i) => i.action === 'sync' || i.action === 'reuse_ambiguous')
  const roots = actionable.filter((i) => !isEpisodeKey(i.key)).length
  const episodes = actionable.length - roots
  const unboundFiles = actionable.reduce((n, i) => n + (i.ipId === null ? i.materialIds.length : 0), 0)
  const byKind: Record<string, number> = {}
  for (const item of actionable) {
    const k = item.detailKind ?? item.kind ?? 'pending'
    byKind[k] = (byKind[k] ?? 0) + 1
  }
  const uncachedRoots = actionable.filter((i) => !isEpisodeKey(i.key) && i.kind === null).length
  const classifyBatches = Math.ceil(uncachedRoots / 20)
  const detailBatches = Math.ceil(roots / 5) + Math.ceil(episodes / 5)
  return {
    mode,
    items: all,
    counts: {
      roots,
      episodes,
      unboundFiles,
      objects: roots + episodes,
      byKind,
      skipped: all.filter((i) => i.action === 'skip_garbage').length,
    },
    estimatedBatches: { classify: classifyBatches, detail: detailBatches },
    estimatedTokens: {
      min: classifyBatches * 800 + detailBatches * 2500,
      max: classifyBatches * 1500 + detailBatches * 4500,
    },
  }
}
```

- [ ] **Step 4: 运行测试**

Run: `cd d:\Seed\video-keeper\apps\pc; node --test test/deepseek-planner.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```powershell
cd d:\Seed\video-keeper; git add apps/pc/src/main/library/deepseek-sync/planner.ts apps/pc/test/deepseek-planner.test.ts; git commit -m "feat(sync): 同步计划器（对象归组/去重/增量与全量过滤/预览估算）"
```

---

### Task 9: 同步状态机 `service.ts`

**Files:**
- Create: `apps/pc/src/main/library/deepseek-sync/service.ts`
- Test: `apps/pc/test/deepseek-service.test.ts`

**Interfaces:**
- Consumes: `planner.buildPlan`、`prompts`（builders/parsers）、`client.DeepSeekClient`、`merge`（写库函数）、`shards.buildShards`、`normalize.parseSyncKey/resolveEpisodeRootKey`
- Produces:
  - 类型 `SyncRunVM`、`SyncItemVM`、`CandidateInput = Candidate`、`PendingChoice`、`SyncPreviewVM`、`SyncStateVM`、`ListBlock<SyncItemVM>`（带 `counts`）
  - `class DeepSeekSyncService`：
    - `constructor(deps: { db; deepseek: DeepSeekConfig; getResourceRoot: () => string; deviceId?: string; now?: () => number; sleep?: (ms, signal?) => Promise<void>; shardWrite?: (path, value) => void })`
    - `preview(mode: SyncMode): SyncPreviewVM`
    - `start(mode: SyncMode, opts?: { maxRequests?: number | null }): StartResult`（`{ ok: true; runId } | { ok: false; error: 'not_configured' | 'E_INVALID_MODE' | 'E_SYNC_RUNNING'; status }`）
    - `state(): SyncStateVM`
    - `items(runId, q?: { status?: string; page?: number; pageSize?: number }): ListBlock<SyncItemVM>`
    - `choose(key, candidate): { ok: true; status: 'choosing' } | { ok: false; code: 'E_AMBIGUOUS_NOT_FOUND' | 'E_CANDIDATE_INVALID' | 'E_CHOOSE_IN_PROGRESS'; status: number }`
    - `cancel(runId): { ok: true } | { error: 'E_RUN_NOT_FOUND' | 'E_RUN_NOT_RUNNING'; status: number }`
    - `retry(runId): { ok: true; runId: string | null; count: number } | { error: 'E_RUN_NOT_FOUND' | 'E_SYNC_RUNNING'; status: number }`
    - `waitForIdle(): Promise<void>`（测试与关闭时等待当前 run/choose 收尾）
  - run 状态口径：`succeeded` = 流程跑完（可能含 `failed` 项，见计数）；`failed` = 鉴权失败 `E_DEEPSEEK_UNAUTHORIZED` / 分片失败 `E_SHARD_BUILD_FAILED`；`cancelled` = 用户取消或 `E_REQUEST_LIMIT`；`interrupted` = 启动恢复 `E_INTERRUPTED`
  - 日志口径：不在任何处打印 API Key、完整提示词或响应正文；如需日志只经 `deps.logger`（可选）记 runId、对象 key、状态与错误码摘要

- [ ] **Step 1: 写失败测试 `apps/pc/test/deepseek-service.test.ts`**

```ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ensureDatabases } from '../src/main/db/migrate.ts'
import { scanAll } from '../src/main/library/scan.ts'
import { bindAll } from '../src/main/library/bind.ts'
import { DeepSeekConfig } from '../src/main/config/deepseek.ts'
import { DeepSeekSyncService } from '../src/main/library/deepseek-sync/service.ts'
import { syncRootKey } from '../src/main/library/deepseek-sync/normalize.ts'

interface Reply {
  status?: number
  content: string
  finish?: string
}
interface ParsedReq {
  system: string
  user: Record<string, unknown>
  maxTokens: number
}

function extractRequest(init?: RequestInit): ParsedReq {
  const body = JSON.parse(String(init?.body)) as { messages: Array<{ content: string }>; max_tokens: number }
  return {
    system: body.messages[0].content,
    user: JSON.parse(body.messages[1].content) as Record<string, unknown>,
    maxTokens: body.max_tokens,
  }
}

function makeEnv(files: string[], handler: (req: ParsedReq, signal?: AbortSignal) => Reply | Promise<Reply>) {
  const root = mkdtempSync(join(tmpdir(), 'keeper-dssvc-'))
  for (const d of ['media/video', 'media/audio', 'media/subtitles']) mkdirSync(join(root, ...d.split('/')), { recursive: true })
  for (const f of files) writeFileSync(join(root, ...f.split('/')), Buffer.alloc(128))
  ensureDatabases(root)
  const db = new DatabaseSync(join(root, 'library.db'))
  scanAll(db, root)
  db.prepare("UPDATE library_file SET probe_state = 'ok', probe_json = '{}'").run()
  bindAll(db, 10)
  let calls = 0
  let classifyCalls = 0
  const fetchImpl = (async (_url: string, init?: RequestInit) => {
    calls += 1
    const req = extractRequest(init)
    if (req.system.includes('分类器')) classifyCalls += 1
    const reply = await handler(req, init?.signal ?? undefined)
    const status = reply.status ?? 200
    if (status !== 200) return new Response('', { status })
    return new Response(JSON.stringify({ choices: [{ message: { content: reply.content }, finish_reason: reply.finish ?? 'stop' }] }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  }) as unknown as typeof fetch
  const config = new DeepSeekConfig({ dir: join(root, 'cfg'), cipher: null, fetchImpl })
  config.update({ apiKey: 'sk-svc-001' })
  const service = new DeepSeekSyncService({
    db,
    deepseek: config,
    getResourceRoot: () => root,
    now: () => 1_000,
    sleep: async () => {},
  })
  return { root, db, config, service, calls: () => calls, classifyCalls: () => classifyCalls }
}

test('TC-DS-SV1 全流程：分类→详情→写库→分片；增量零请求；全量复用分类缓存', async () => {
  const env = makeEnv(['media/video/九门.S01E01.mkv'], (req) => {
    const items = req.user.items as Array<{ key: string }>
    if (req.system.includes('分类器')) {
      return { content: JSON.stringify({ items: items.map((i) => ({ key: i.key, type: 'tvseries' })) }) }
    }
    if (req.user.kind === 'tvseries') {
      return {
        content: JSON.stringify({
          items: items.map((i) => ({
            key: i.key,
            status: 'ok',
            data: { zhName: '九门', overview: '剧集简介', tags: ['悬疑'], originWork: { zhName: '九门原著', author: [{ name: '作者甲' }] } },
            candidates: [],
            error: null,
          })),
        }),
      }
    }
    return {
      content: JSON.stringify({ items: items.map((i) => ({ key: i.key, status: 'ok', data: { zhName: '第一集', directors: ['单集导演'] }, candidates: [], error: null })) }),
    }
  })

  const preview = env.service.preview('incremental')
  assert.equal(preview.objects, 2)
  assert.equal(preview.roots, 1)
  assert.equal(preview.episodes, 1)
  assert.deepEqual(preview.estimatedBatches, { classify: 1, detail: 2 })

  const started = env.service.start('incremental')
  assert.equal(started.ok, true)
  await env.service.waitForIdle()
  const state = env.service.state()
  assert.equal(state.latest?.status, 'succeeded')
  assert.equal(state.latest?.succeeded, 2)
  assert.equal(state.latest?.total, 2)

  const series = env.db.prepare("SELECT title, content_type FROM library_ip WHERE kind = 'tvseries'").get() as { title: string; content_type: string | null }
  assert.equal(series.title, '九门')
  assert.equal(series.content_type, null)
  const ep = env.db.prepare("SELECT title FROM library_ip WHERE kind = 'episode'").get() as { title: string }
  assert.equal(ep.title, '第一集')
  assert.equal((env.db.prepare("SELECT COUNT(*) AS c FROM library_edge WHERE relation = 'ip_origin'").get() as { c: number }).c, 1)
  assert.ok(existsSync(join(env.root, 'ipinfo', 'meta.json')), '结束后重建分片')
  const syncRows = env.db.prepare('SELECT status, kind FROM library_deepseek_sync ORDER BY key').all() as { status: string; kind: string }[]
  assert.equal(syncRows.length, 2)
  assert.ok(syncRows.every((r) => r.status === 'success' && r.kind === 'tvseries'))

  const callsAfterFirst = env.calls()
  const classifyAfterFirst = env.classifyCalls()
  env.service.start('incremental')
  await env.service.waitForIdle()
  assert.equal(env.service.state().latest?.total, 0, '增量全部跳过')
  assert.equal(env.calls(), callsAfterFirst, '第二次增量不发请求')

  env.service.start('full')
  await env.service.waitForIdle()
  assert.equal(env.service.state().latest?.succeeded, 2)
  assert.equal(env.classifyCalls(), classifyAfterFirst, '全量复用分类缓存')
  assert.ok(env.calls() > callsAfterFirst)
  env.db.close()
})

test('TC-DS-SV2 多候选：待选列表、choose 校验、并发 409、选择后二次查询成功', async () => {
  const candidates = [
    { title: '多候选A', foreignName: null, year: 2024, type: 'movie', overview: 'A' },
    { title: '多候选B', foreignName: null, year: 2024, type: 'movie', overview: 'B' },
  ]
  const env = makeEnv(['media/video/多候选.2024.mp4'], (req) => {
    const items = req.user.items as Array<{ key: string; chosen?: unknown }>
    if (req.system.includes('分类器')) {
      return { content: JSON.stringify({ items: items.map((i) => ({ key: i.key, type: 'movie' })) }) }
    }
    if (items[0].chosen) {
      return {
        content: JSON.stringify({ items: items.map((i) => ({ key: i.key, status: 'ok', data: { zhName: '选中的多候选', overview: '选中简介' }, candidates: [], error: null })) }),
      }
    }
    return { content: JSON.stringify({ items: items.map((i) => ({ key: i.key, status: 'ambiguous', data: null, candidates, error: null })) }) }
  })
  const key = syncRootKey('多候选', 2024)
  env.service.start('incremental')
  await env.service.waitForIdle()
  const s1 = env.service.state()
  assert.equal(s1.latest?.ambiguous, 1)
  assert.equal(s1.pendingChoices.length, 1)
  assert.equal(s1.pendingChoices[0].key, key)
  assert.equal(s1.pendingChoices[0].candidates.length, 2)
  assert.equal(s1.pendingChoices[0].localTitle, '多候选')

  assert.deepEqual(env.service.choose('root|不存在|0000', candidates[0]), { ok: false, code: 'E_AMBIGUOUS_NOT_FOUND', status: 404 })
  assert.deepEqual(env.service.choose(key, { ...candidates[0], title: '伪造' }), { ok: false, code: 'E_CANDIDATE_INVALID', status: 422 })
  assert.deepEqual(env.service.choose(key, candidates[1]), { ok: true, status: 'choosing' })
  assert.deepEqual(env.service.choose(key, candidates[1]), { ok: false, code: 'E_CHOOSE_IN_PROGRESS', status: 409 })
  await env.service.waitForIdle()
  assert.equal(env.service.state().pendingChoices.length, 0)
  const row = env.db.prepare('SELECT status, ip_id FROM library_deepseek_sync WHERE key = ?').get(key) as { status: string; ip_id: string }
  assert.equal(row.status, 'success')
  const ip = env.db.prepare('SELECT title, overview FROM library_ip WHERE id = ?').get(row.ip_id) as { title: string; overview: string }
  assert.equal(ip.title, '选中的多候选')
  assert.equal(ip.overview, '选中简介')
  env.db.close()
})

test('TC-DS-SV3 二次仍 ambiguous 记 failed/E_STILL_AMBIGUOUS', async () => {
  const amb = [{ title: '反复', foreignName: null, year: 2024, type: 'movie', overview: null }]
  const env = makeEnv(['media/video/反复.2024.mp4'], (req) => {
    const items = req.user.items as Array<{ key: string }>
    if (req.system.includes('分类器')) {
      return { content: JSON.stringify({ items: items.map((i) => ({ key: i.key, type: 'movie' })) }) }
    }
    return { content: JSON.stringify({ items: items.map((i) => ({ key: i.key, status: 'ambiguous', data: null, candidates: amb, error: null })) }) }
  })
  const key = syncRootKey('反复', 2024)
  env.service.start('incremental')
  await env.service.waitForIdle()
  env.service.choose(key, amb[0])
  await env.service.waitForIdle()
  const row = env.db.prepare('SELECT status, error, fail_count FROM library_deepseek_sync WHERE key = ?').get(key) as { status: string; error: string; fail_count: number }
  assert.equal(row.status, 'failed')
  assert.equal(row.error, 'E_STILL_AMBIGUOUS')
  assert.equal(row.fail_count, 1)
  assert.equal(env.service.state().pendingChoices.length, 0)
  env.db.close()
})

test('TC-DS-SV4 失败→retry 成功且重置 fail_count；未知 run 报 404', async () => {
  let mode: 'fail' | 'ok' = 'fail'
  const env = makeEnv(['media/video/坏片.2024.mp4'], (req) => {
    if (mode === 'fail') return { status: 500, content: '' }
    const items = req.user.items as Array<{ key: string }>
    if (req.system.includes('分类器')) {
      return { content: JSON.stringify({ items: items.map((i) => ({ key: i.key, type: 'movie' })) }) }
    }
    return { content: JSON.stringify({ items: items.map((i) => ({ key: i.key, status: 'ok', data: { zhName: '坏片', overview: '好了' }, candidates: [], error: null })) }) }
  })
  env.service.start('incremental')
  await env.service.waitForIdle()
  const failedState = env.service.state()
  assert.equal(failedState.latest?.status, 'succeeded')
  assert.equal(failedState.latest?.failed, 1)
  const failedRow = env.db.prepare('SELECT status, error, fail_count FROM library_deepseek_sync').get() as { status: string; error: string; fail_count: number }
  assert.equal(failedRow.status, 'failed')
  assert.equal(failedRow.error, 'E_BATCH_FAILED')
  assert.equal(failedRow.fail_count, 1)

  mode = 'ok'
  const retried = env.service.retry(failedState.latest?.id as string)
  assert.equal(retried.ok, true)
  if (retried.ok) {
    assert.equal(retried.count, 1)
    await env.service.waitForIdle()
    assert.equal(env.service.state().latest?.succeeded, 1)
  }
  const okRow = env.db.prepare('SELECT status, fail_count FROM library_deepseek_sync WHERE key = ?').get(syncRootKey('坏片', 2024)) as { status: string; fail_count: number }
  assert.equal(okRow.status, 'success')
  assert.equal(okRow.fail_count, 0)
  assert.deepEqual(env.service.cancel('run_missing'), { error: 'E_RUN_NOT_FOUND', status: 404 })
  assert.deepEqual(env.service.retry('run_missing'), { error: 'E_RUN_NOT_FOUND', status: 404 })
  env.db.close()
})

test('TC-DS-SV5 取消/竞态 409/limit/401/未配置/崩溃恢复', async () => {
  const slow = makeEnv(['media/video/慢片.2024.mp4'], (_req, signal) =>
    new Promise<Reply>((_resolve, reject) => {
      signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })), { once: true })
    }),
  )
  const r = slow.service.start('incremental')
  assert.equal(r.ok, true)
  assert.ok(slow.service.state().active !== null)
  assert.deepEqual(slow.service.start('incremental'), { ok: false, error: 'E_SYNC_RUNNING', status: 409 })
  assert.deepEqual(slow.service.cancel(r.ok ? r.runId : ''), { ok: true })
  await slow.service.waitForIdle()
  assert.equal(slow.service.state().latest?.status, 'cancelled')
  assert.ok((slow.service.state().latest?.cancelled ?? 0) >= 1)
  assert.deepEqual(slow.service.cancel(r.ok ? r.runId : ''), { error: 'E_RUN_NOT_RUNNING', status: 409 })

  const lim = makeEnv(['media/video/甲.2024.mp4', 'media/video/乙.2024.mp4'], (req) => {
    const items = req.user.items as Array<{ key: string }>
    if (req.system.includes('分类器')) {
      return { content: JSON.stringify({ items: items.map((i) => ({ key: i.key, type: 'movie' })) }) }
    }
    return { content: JSON.stringify({ items: items.map((i) => ({ key: i.key, status: 'ok', data: { zhName: '片' }, candidates: [], error: null })) }) }
  })
  lim.service.start('incremental', { maxRequests: 1 })
  await lim.service.waitForIdle()
  assert.equal(lim.service.state().latest?.status, 'cancelled')
  assert.equal(lim.service.state().latest?.error, 'E_REQUEST_LIMIT')
  assert.equal(lim.calls(), 1)

  const un = makeEnv(['media/video/鉴权.2024.mp4'], () => ({ status: 401, content: '' }))
  un.service.start('incremental')
  await un.service.waitForIdle()
  assert.equal(un.service.state().latest?.status, 'failed')
  assert.equal(un.service.state().latest?.error, 'E_DEEPSEEK_UNAUTHORIZED')
  const unRow = un.db.prepare('SELECT error FROM library_deepseek_sync').get() as { error: string }
  assert.equal(unRow.error, 'E_DEEPSEEK_UNAUTHORIZED')

  const bare = new DeepSeekSyncService({
    db: un.db,
    deepseek: new DeepSeekConfig({ dir: join(un.root, 'bare'), cipher: null }),
    getResourceRoot: () => un.root,
    now: () => 1,
    sleep: async () => {},
  })
  assert.deepEqual(bare.start('incremental'), { ok: false, error: 'not_configured', status: 400 })
  assert.deepEqual(bare.start('wrong' as 'full'), { ok: false, error: 'E_INVALID_MODE', status: 400 })

  un.db.prepare("INSERT INTO library_sync_run (id, mode, status, total, started_at) VALUES ('run_crash', 'full', 'running', 1, 1)").run()
  un.db
    .prepare("INSERT INTO library_sync_item (run_id, key, label, stage, status, attempts, updated_at) VALUES ('run_crash', 'root|九门|0000', '九门', 'detail', 'choosing', 0, 1)")
    .run()
  const revived = new DeepSeekSyncService({ db: un.db, deepseek: un.config, getResourceRoot: () => un.root, now: () => 5, sleep: async () => {} })
  const crashedRun = revived.state().runs.find((x) => x.id === 'run_crash')
  assert.equal(crashedRun?.status, 'interrupted')
  assert.equal(crashedRun?.error, 'E_INTERRUPTED')
  const crashedItem = un.db.prepare("SELECT status FROM library_sync_item WHERE run_id = 'run_crash'").get() as { status: string }
  assert.equal(crashedItem.status, 'ambiguous')
  un.db.close()
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `cd d:\Seed\video-keeper\apps\pc; node --test test/deepseek-service.test.ts`
Expected: FAIL（模块不存在）

- [ ] **Step 3: 实现 `service.ts`**

```ts
import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { DeepSeekConfig } from '../../config/deepseek.ts'
import { DeepSeekClient } from './client.ts'
import { applyDetailResult, bindMaterial, ensureEpisodeIp, ensureLeafIp, ensureSeriesRoot } from './merge.ts'
import { parseSyncKey, resolveEpisodeRootKey } from './normalize.ts'
import { buildPlan, detailKindOfKind, type PlanAction, type PlanItem, type SyncMode } from './planner.ts'
import {
  buildClassifyRequest,
  buildDetailRequest,
  parseClassifyResponse,
  parseDetailResponse,
  type Candidate,
  type ClassifyType,
  type DetailData,
  type DetailKind,
  type DetailRequestItem,
} from './prompts.ts'
import { buildShards } from '../shards.ts'

export const SYNC_SCHEMA_VERSION = 1

export interface SyncRunVM {
  id: string
  mode: SyncMode
  status: 'running' | 'succeeded' | 'cancelled' | 'failed' | 'interrupted'
  total: number
  done: number
  succeeded: number
  failed: number
  ambiguous: number
  skipped: number
  cancelled: number
  error: string | null
  startedAt: number
  finishedAt: number | null
}

export interface SyncItemVM {
  runId: string
  key: string
  label: string
  kind: string | null
  stage: string
  status: string
  candidates: Candidate[]
  error: string | null
  attempts: number
  updatedAt: number
}

export type CandidateInput = Candidate

export interface PendingChoice {
  key: string
  label: string
  localTitle: string | null
  candidates: Candidate[]
}

export interface SyncPreviewVM {
  mode: SyncMode
  roots: number
  episodes: number
  unboundFiles: number
  objects: number
  byKind: Record<string, number>
  estimatedBatches: { classify: number; detail: number }
  estimatedTokens: { min: number; max: number }
}

export interface SyncStateVM {
  active: SyncRunVM | null
  latest: SyncRunVM | null
  pendingChoices: PendingChoice[]
  runs: SyncRunVM[]
}

export interface ListBlock<T> {
  items: T[]
  total: number
  page: number
  pageSize: number
  counts: Record<string, number>
}

export type StartResult =
  | { ok: true; runId: string }
  | { ok: false; error: 'not_configured' | 'E_INVALID_MODE' | 'E_SYNC_RUNNING'; status: number }
export type ChooseResult =
  | { ok: true; status: 'choosing' }
  | { ok: false; code: 'E_AMBIGUOUS_NOT_FOUND' | 'E_CANDIDATE_INVALID' | 'E_CHOOSE_IN_PROGRESS'; status: number }
export type CancelResult = { ok: true } | { error: 'E_RUN_NOT_FOUND' | 'E_RUN_NOT_RUNNING'; status: number }
export type RetryResult =
  | { ok: true; runId: string | null; count: number }
  | { error: 'E_RUN_NOT_FOUND' | 'E_SYNC_RUNNING'; status: number }

export interface DeepSeekSyncDeps {
  db: DatabaseSync
  deepseek: DeepSeekConfig
  getResourceRoot: () => string
  deviceId?: string
  now?: () => number
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>
  shardWrite?: (path: string, value: unknown) => void
}

interface RunRow {
  id: string
  mode: string
  status: string
  total: number
  done: number
  succeeded: number
  failed: number
  ambiguous: number
  skipped: number
  cancelled: number
  error: string | null
  started_at: number
  finished_at: number | null
}
interface ItemRow {
  run_id: string
  key: string
  label: string
  source_paths: string | null
  kind: string | null
  stage: string
  status: string
  candidates_json: string | null
  error: string | null
  attempts: number
  updated_at: number
}
interface SyncRow {
  key: string
  ip_id: string | null
  kind: string | null
  status: string
  candidates_json: string | null
  fail_count: number
}

const mapRun = (row: RunRow): SyncRunVM => ({
  id: row.id,
  mode: row.mode as SyncMode,
  status: row.status as SyncRunVM['status'],
  total: row.total,
  done: row.done,
  succeeded: row.succeeded,
  failed: row.failed,
  ambiguous: row.ambiguous,
  skipped: row.skipped,
  cancelled: row.cancelled,
  error: row.error,
  startedAt: row.started_at,
  finishedAt: row.finished_at,
})

const parseJsonArray = <T>(raw: string | null): T[] => {
  if (!raw) return []
  try {
    const v = JSON.parse(raw) as unknown
    return Array.isArray(v) ? (v as T[]) : []
  } catch {
    return []
  }
}

const mapItem = (row: ItemRow): SyncItemVM => ({
  runId: row.run_id,
  key: row.key,
  label: row.label,
  kind: row.kind,
  stage: row.stage,
  status: row.status,
  candidates: parseJsonArray<Candidate>(row.candidates_json),
  error: row.error,
  attempts: row.attempts,
  updatedAt: row.updated_at,
})

const chunk = <T>(list: T[], size: number): T[][] => {
  const out: T[][] = []
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size))
  return out
}
const byKey = (a: PlanItem, b: PlanItem): number => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)

const isCandidate = (value: unknown): value is Candidate => {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const v = value as Record<string, unknown>
  if (typeof v.title !== 'string' || v.title.trim() === '') return false
  if (typeof v.type !== 'string' || v.type.trim() === '') return false
  if (v.year !== null && !(typeof v.year === 'number' && Number.isInteger(v.year))) return false
  if (v.foreignName !== null && v.foreignName !== undefined && typeof v.foreignName !== 'string') return false
  if (v.overview !== null && v.overview !== undefined && typeof v.overview !== 'string') return false
  return true
}

const sameCandidate = (a: Candidate, b: Candidate): boolean =>
  a.title === b.title &&
  (a.foreignName ?? null) === (b.foreignName ?? null) &&
  (a.year ?? null) === (b.year ?? null) &&
  a.type === b.type &&
  (a.overview ?? null) === (b.overview ?? null)

interface ItemPatch {
  kind?: string | null
  stage?: string
  status?: string
  candidatesJson?: string | null
  error?: string | null
}

export class DeepSeekSyncService {
  private readonly deps: DeepSeekSyncDeps
  private readonly now: () => number
  private readonly choosing = new Set<string>()
  private chooseTasks: Array<Promise<void>> = []
  private controller: AbortController | null = null
  private running: string | null = null
  private runTask: Promise<void> | null = null
  private lastWrote = false

  constructor(deps: DeepSeekSyncDeps) {
    this.deps = deps
    this.now = deps.now ?? Date.now
    this.recover()
  }

  get activeRunId(): string | null {
    return this.running
  }

  preview(mode: SyncMode): SyncPreviewVM {
    const plan = buildPlan(this.deps.db, mode)
    return {
      mode,
      roots: plan.counts.roots,
      episodes: plan.counts.episodes,
      unboundFiles: plan.counts.unboundFiles,
      objects: plan.counts.objects,
      byKind: plan.counts.byKind,
      estimatedBatches: plan.estimatedBatches,
      estimatedTokens: plan.estimatedTokens,
    }
  }

  start(mode: SyncMode, opts: { maxRequests?: number | null } = {}): StartResult {
    if (mode !== 'incremental' && mode !== 'full') return { ok: false, error: 'E_INVALID_MODE', status: 400 }
    if (!this.deps.deepseek.getStatus().configured) return { ok: false, error: 'not_configured', status: 400 }
    if (this.running !== null) return { ok: false, error: 'E_SYNC_RUNNING', status: 409 }
    const now = this.now()
    const plan = buildPlan(this.deps.db, mode)
    const runId = this.newRunId()
    this.deps.db
      .prepare("INSERT INTO library_sync_run (id, mode, status, total, started_at) VALUES (?, ?, 'running', ?, ?)")
      .run(runId, mode, plan.items.filter((i) => i.action !== 'skip_garbage').length, now)
    this.insertItemRows(runId, plan.items, now)
    const controller = new AbortController()
    this.controller = controller
    this.running = runId
    this.runTask = this.execute(runId, plan.items, controller.signal, opts.maxRequests ?? null).finally(() => {
      if (this.running === runId) {
        this.running = null
        this.controller = null
      }
    })
    return { ok: true, runId }
  }

  state(): SyncStateVM {
    const db = this.deps.db
    const runs = (
      db.prepare('SELECT * FROM library_sync_run ORDER BY started_at DESC, rowid DESC LIMIT 20').all() as unknown as RunRow[]
    ).map(mapRun)
    const active = runs.find((r) => r.status === 'running') ?? null
    const latest = runs[0] ?? null
    const syncRows = db.prepare("SELECT * FROM library_deepseek_sync WHERE status = 'ambiguous' ORDER BY key").all() as unknown as SyncRow[]
    const pendingChoices: PendingChoice[] = []
    for (const row of syncRows) {
      if (this.choosing.has(row.key)) continue
      const labelRow = db
        .prepare('SELECT label FROM library_sync_item WHERE key = ? ORDER BY updated_at DESC, rowid DESC LIMIT 1')
        .get(row.key) as { label: string } | undefined
      const ipRow = row.ip_id
        ? (db.prepare('SELECT title FROM library_ip WHERE id = ?').get(row.ip_id) as { title: string } | undefined)
        : undefined
      pendingChoices.push({
        key: row.key,
        label: labelRow?.label ?? row.key,
        localTitle: ipRow?.title ?? null,
        candidates: parseJsonArray<Candidate>(row.candidates_json),
      })
    }
    return { active, latest, pendingChoices, runs }
  }

  items(runId: string, q: { status?: string; page?: number; pageSize?: number } = {}): ListBlock<SyncItemVM> {
    const db = this.deps.db
    const page = Math.max(1, Math.trunc(q.page ?? 1))
    const pageSize = Math.min(200, Math.max(1, Math.trunc(q.pageSize ?? 50)))
    const where: string[] = ['run_id = ?']
    const params: Array<string | number> = [runId]
    if (q.status) {
      where.push('status = ?')
      params.push(q.status)
    }
    const whereSql = where.join(' AND ')
    const total = (db.prepare(`SELECT COUNT(*) AS c FROM library_sync_item WHERE ${whereSql}`).get(...params) as { c: number }).c
    const rows = db
      .prepare(`SELECT * FROM library_sync_item WHERE ${whereSql} ORDER BY key LIMIT ? OFFSET ?`)
      .all(...params, pageSize, (page - 1) * pageSize) as unknown as ItemRow[]
    const countRows = db
      .prepare('SELECT status, COUNT(*) AS c FROM library_sync_item WHERE run_id = ? GROUP BY status')
      .all(runId) as { status: string; c: number }[]
    const counts: Record<string, number> = {}
    for (const r of countRows) counts[r.status] = r.c
    return { items: rows.map(mapItem), total, page, pageSize, counts }
  }

  choose(key: string, candidate: Candidate): ChooseResult {
    if (!isCandidate(candidate)) return { ok: false, code: 'E_CANDIDATE_INVALID', status: 422 }
    const row = this.deps.db
      .prepare('SELECT key, ip_id, kind, status, candidates_json, fail_count FROM library_deepseek_sync WHERE key = ?')
      .get(key) as SyncRow | undefined
    if (!row || row.status !== 'ambiguous') return { ok: false, code: 'E_AMBIGUOUS_NOT_FOUND', status: 404 }
    if (this.choosing.has(key)) return { ok: false, code: 'E_CHOOSE_IN_PROGRESS', status: 409 }
    const candidates = parseJsonArray<Candidate>(row.candidates_json)
    const normalized: Candidate = {
      title: candidate.title,
      foreignName: candidate.foreignName ?? null,
      year: candidate.year ?? null,
      type: candidate.type,
      overview: candidate.overview ?? null,
    }
    if (!candidates.some((c) => sameCandidate(c, normalized))) {
      return { ok: false, code: 'E_CANDIDATE_INVALID', status: 422 }
    }
    this.choosing.add(key)
    const latest = this.latestItemRow(key)
    if (latest) this.updateItem(latest.run_id, key, { status: 'choosing', stage: 'detail', error: null })
    const task = this.runChoose(key, normalized).finally(() => {
      this.chooseTasks = this.chooseTasks.filter((t) => t !== task)
    })
    this.chooseTasks.push(task)
    return { ok: true, status: 'choosing' }
  }

  cancel(runId: string): CancelResult {
    const row = this.deps.db.prepare('SELECT id, status FROM library_sync_run WHERE id = ?').get(runId) as
      | { id: string; status: string }
      | undefined
    if (!row) return { error: 'E_RUN_NOT_FOUND', status: 404 }
    if (row.status !== 'running') return { error: 'E_RUN_NOT_RUNNING', status: 409 }
    if (this.running === runId) this.controller?.abort()
    else this.deps.db.prepare("UPDATE library_sync_run SET status = 'cancelled', finished_at = ? WHERE id = ?").run(this.now(), runId)
    return { ok: true }
  }

  retry(runId: string): RetryResult {
    const db = this.deps.db
    const run = db.prepare('SELECT id, status FROM library_sync_run WHERE id = ?').get(runId) as
      | { id: string; status: string }
      | undefined
    if (!run) return { error: 'E_RUN_NOT_FOUND', status: 404 }
    if (this.running !== null) return { error: 'E_SYNC_RUNNING', status: 409 }
    const rows = db
      .prepare("SELECT * FROM library_sync_item WHERE run_id = ? AND status IN ('failed','cancelled','ambiguous','pending') ORDER BY key")
      .all(runId) as unknown as ItemRow[]
    if (rows.length === 0) return { ok: true, runId: null, count: 0 }
    const planItems = rows.map((row) => this.planItemFromRow(row))
    const now = this.now()
    const newRunId = this.newRunId()
    db.prepare("INSERT INTO library_sync_run (id, mode, status, total, started_at) VALUES (?, 'incremental', 'running', ?, ?)").run(
      newRunId,
      planItems.filter((i) => i.action !== 'skip_garbage').length,
      now,
    )
    this.insertItemRows(newRunId, planItems, now)
    const controller = new AbortController()
    this.controller = controller
    this.running = newRunId
    this.runTask = this.execute(newRunId, planItems, controller.signal, null).finally(() => {
      if (this.running === newRunId) {
        this.running = null
        this.controller = null
      }
    })
    return { ok: true, runId: newRunId, count: planItems.length }
  }

  async waitForIdle(): Promise<void> {
    if (this.runTask) await this.runTask
    const tasks = [...this.chooseTasks]
    if (tasks.length > 0) await Promise.all(tasks)
  }

  // ---------- 执行 ----------

  private async execute(
    runId: string,
    planItems: PlanItem[],
    signal: AbortSignal,
    maxRequests: number | null,
  ): Promise<void> {
    const db = this.deps.db
    const client = new DeepSeekClient({ config: this.deps.deepseek, sleep: this.deps.sleep, now: this.now, maxRequests })
    let wrote = false
    let stop: 'none' | 'cancelled' | 'unauthorized' | 'limit' = 'none'
    this.lastWrote = false
    try {
      const now = this.now()
      for (const item of planItems) {
        if (item.action === 'rebind') {
          try {
            db.exec('BEGIN')
            const targetId = this.resolveTargetIpId(item, (item.detailKind ?? 'movie') as DetailKind, now)
            for (const materialId of item.materialIds) bindMaterial(db, materialId, targetId, now)
            db.exec('COMMIT')
            wrote = true
            this.updateItem(runId, item.key, { status: 'success', stage: 'done', kind: item.detailKind ?? null })
          } catch {
            db.exec('ROLLBACK')
            this.failItem(runId, item, item.detailKind, 'E_WRITE_FAILED')
          }
        } else if (item.action === 'skip_garbage') {
          this.updateItem(runId, item.key, { status: 'skipped', stage: 'done' })
        } else if (item.action === 'reuse_ambiguous') {
          this.updateItem(runId, item.key, { status: 'ambiguous', stage: 'done' })
        }
      }
      this.refreshCounts(runId)

      // 阶段一：分类未缓存 kind 的根对象
      const rootKind = new Map<string, ClassifyType>()
      for (const item of planItems) if (item.kind) rootKind.set(item.key, item.kind)
      const toClassify = planItems.filter((it) => it.action === 'sync' && !it.key.startsWith('episode|') && it.kind === null)
      for (const batch of chunk([...toClassify].sort(byKey), 20)) {
        if (stop !== 'none') break
        for (const it of batch) this.updateItem(runId, it.key, { status: 'classifying', stage: 'classify' })
        const res = await this.classifyWithSplit(runId, batch, client, signal)
        if ('stop' in res) {
          stop = res.stop
          break
        }
        for (const it of batch) {
          const kind = res.kinds[it.key] ?? 'unknown'
          rootKind.set(it.key, kind)
          it.kind = kind
          it.detailKind = detailKindOfKind(kind)
          if (kind === 'unknown') {
            this.writeSyncRow({ key: it.key, ipId: it.ipId, kind: 'unknown', status: 'skipped', now: this.now() })
            this.updateItem(runId, it.key, { status: 'skipped', stage: 'done', kind: 'unknown' })
          } else {
            this.updateItem(runId, it.key, { status: 'pending', stage: 'detail', kind })
          }
        }
        this.refreshCounts(runId)
      }

      // 阶段二：按类型 / 同剧同季分组，每批 5
      if (stop === 'none') {
        const detailItems = planItems.filter((it) => it.action === 'sync')
        for (const it of detailItems) {
          if (it.key.startsWith('episode|')) {
            const rootKey = resolveEpisodeRootKey(it.key)
            const k = rootKey ? rootKind.get(rootKey) ?? this.cachedKindOf(rootKey) : null
            if (k === 'tvseries') it.detailKind = 'episode'
            else {
              it.detailKind = null
              this.writeSyncRow({ key: it.key, ipId: it.ipId, kind: 'unknown', status: 'skipped', now: this.now() })
              this.updateItem(runId, it.key, { status: 'skipped', stage: 'done' })
            }
          } else if (it.kind) {
            it.detailKind = detailKindOfKind(it.kind)
          }
        }
        const groups = new Map<string, PlanItem[]>()
        for (const it of detailItems) {
          if (it.detailKind === null) continue
          let groupKey: string
          if (it.key.startsWith('episode|')) {
            const rootKey = resolveEpisodeRootKey(it.key) ?? it.key
            groupKey = `episode|${rootKey}|S${it.season ?? 1}`
          } else {
            groupKey = `root|${it.detailKind}`
          }
          const list = groups.get(groupKey) ?? []
          list.push(it)
          groups.set(groupKey, list)
        }
        const ordered = [...groups.entries()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
        outer: for (const [, group] of ordered) {
          const kind: DetailKind = group[0].key.startsWith('episode|') ? 'episode' : (group[0].detailKind as DetailKind)
          for (const batch of chunk([...group].sort(byKey), 5)) {
            if (stop !== 'none') break outer
            for (const it of batch) this.updateItem(runId, it.key, { status: 'querying', stage: 'detail' })
            const r = await this.detailWithSplit(runId, kind, batch, client, signal)
            if (r !== 'ok') {
              stop = r
              break outer
            }
            this.refreshCounts(runId)
          }
        }
      }
      if (stop !== 'none') this.cancelRemaining(runId)
    } catch {
      stop = stop === 'none' ? 'cancelled' : stop
      this.cancelRemaining(runId)
    } finally {
      let status: SyncRunVM['status'] = 'succeeded'
      let error: string | null = null
      if (stop === 'cancelled') status = 'cancelled'
      else if (stop === 'unauthorized') {
        status = 'failed'
        error = 'E_DEEPSEEK_UNAUTHORIZED'
      } else if (stop === 'limit') {
        status = 'cancelled'
        error = 'E_REQUEST_LIMIT'
      }
      if (this.lastWrote || wrote) {
        try {
          this.rebuildShards()
        } catch {
          if (status === 'succeeded') {
            status = 'failed'
            error = 'E_SHARD_BUILD_FAILED'
          }
        }
      }
      this.refreshCounts(runId)
      db.prepare('UPDATE library_sync_run SET status = ?, error = ?, finished_at = ? WHERE id = ?').run(
        status,
        error,
        this.now(),
        runId,
      )
      this.lastWrote = false
    }
  }

  private async classifyWithSplit(
    runId: string,
    batch: PlanItem[],
    client: DeepSeekClient,
    signal: AbortSignal,
  ): Promise<{ kinds: Record<string, ClassifyType> } | { stop: 'cancelled' | 'unauthorized' | 'limit' }> {
    const keys = batch.map((i) => i.key)
    const req = buildClassifyRequest(
      batch.map((it) => ({ key: it.key, name: it.label, year: it.year, hint: it.year === null ? 'file' : 'video' })),
    )
    const out = await client.requestParsed(
      req,
      (content) => {
        const p = parseClassifyResponse(content, keys)
        return p.ok ? { ok: true, value: p.kinds } : { ok: false }
      },
      signal,
    )
    if (out.ok) return { kinds: out.value }
    if (out.kind === 'unauthorized') {
      this.failBatch(runId, batch, 'E_DEEPSEEK_UNAUTHORIZED')
      return { stop: 'unauthorized' }
    }
    if (out.kind === 'cancelled') {
      this.cancelBatch(runId, batch)
      return { stop: 'cancelled' }
    }
    if (out.kind === 'limit') {
      this.cancelBatch(runId, batch)
      return { stop: 'limit' }
    }
    if (out.kind === 'split' && batch.length > 1) {
      const mid = Math.ceil(batch.length / 2)
      const left = await this.classifyWithSplit(runId, batch.slice(0, mid), client, signal)
      if ('stop' in left) return left
      const right = await this.classifyWithSplit(runId, batch.slice(mid), client, signal)
      if ('stop' in right) return right
      return { kinds: { ...left.kinds, ...right.kinds } }
    }
    this.failBatch(runId, batch, out.kind === 'split' ? 'E_BATCH_INVALID' : 'E_BATCH_FAILED')
    return { kinds: {} }
  }

  private async detailWithSplit(
    runId: string,
    kind: DetailKind,
    batch: PlanItem[],
    client: DeepSeekClient,
    signal: AbortSignal,
  ): Promise<'ok' | 'cancelled' | 'unauthorized' | 'limit'> {
    const keys = batch.map((i) => i.key)
    const req = buildDetailRequest(kind, batch.map((it) => this.toDetailRequestItem(it)))
    const out = await client.requestParsed(
      req,
      (content) => {
        const p = parseDetailResponse(content, keys, () => kind)
        return p.ok ? { ok: true, value: p.items } : { ok: false }
      },
      signal,
    )
    if (out.ok) {
      for (const parsed of out.value) {
        const item = batch.find((b) => b.key === parsed.key)
        if (item) this.applyParsed(runId, item, kind, parsed)
      }
      return 'ok'
    }
    if (out.kind === 'unauthorized') {
      this.failBatch(runId, batch, 'E_DEEPSEEK_UNAUTHORIZED')
      return 'unauthorized'
    }
    if (out.kind === 'cancelled') {
      this.cancelBatch(runId, batch)
      return 'cancelled'
    }
    if (out.kind === 'limit') {
      this.cancelBatch(runId, batch)
      return 'limit'
    }
    if (out.kind === 'split' && batch.length > 1) {
      const mid = Math.ceil(batch.length / 2)
      const left = await this.detailWithSplit(runId, kind, batch.slice(0, mid), client, signal)
      if (left !== 'ok') return left
      return this.detailWithSplit(runId, kind, batch.slice(mid), client, signal)
    }
    this.failBatch(runId, batch, out.kind === 'split' ? 'E_BATCH_INVALID' : 'E_BATCH_FAILED')
    return 'ok'
  }

  private toDetailRequestItem(it: PlanItem): DetailRequestItem {
    const base: DetailRequestItem = { key: it.key, name: it.title || it.label, year: it.year }
    if (it.key.startsWith('episode|')) {
      base.season = it.season ?? 1
      base.episode = it.episode ?? 1
    }
    return base
  }

  private applyParsed(
    runId: string,
    item: PlanItem,
    kind: DetailKind,
    parsed: { key: string; status: string; data: DetailData | null; candidates: Candidate[]; error: string | null },
  ): void {
    if (parsed.status === 'ok' && parsed.data) {
      this.commitSuccess(runId, item, kind, parsed.data)
      return
    }
    if (parsed.status === 'ambiguous') {
      const candidatesJson = JSON.stringify(parsed.candidates)
      this.writeSyncRow({
        key: item.key,
        ipId: item.ipId,
        kind: kind === 'episode' ? 'tvseries' : kind,
        status: 'ambiguous',
        candidatesJson,
        now: this.now(),
      })
      this.updateItem(runId, item.key, { status: 'ambiguous', stage: 'done', candidatesJson, error: null })
      return
    }
    if (parsed.status === 'not_found') {
      this.failItem(runId, item, kind, 'E_NOT_FOUND')
      return
    }
    this.failItem(runId, item, kind, parsed.error ?? 'E_BATCH_FAILED')
  }

  private commitSuccess(runId: string, item: PlanItem, kind: DetailKind, data: DetailData): void {
    try {
      this.writeSuccess(item, kind, data)
      this.updateItem(runId, item.key, {
        status: 'success',
        stage: 'done',
        kind: kind === 'episode' ? 'episode' : kind,
        error: null,
      })
    } catch {
      this.failItem(runId, item, kind, 'E_WRITE_FAILED')
    }
  }

  /** 在调用方事务外完成：写 IP/绑定/同步记录（BEGIN…COMMIT 内部自包） */
  private writeSuccess(item: PlanItem, kind: DetailKind, data: DetailData): void {
    const db = this.deps.db
    const now = this.now()
    db.exec('BEGIN')
    try {
      const ipId = this.resolveTargetIpId(item, kind, now)
      applyDetailResult(db, { ipId, kind, data, now })
      if (kind === 'tvseries' && item.materialIds.length > 0) {
        const parsed = parseSyncKey(item.key)
        const epId = ensureEpisodeIp(db, { seriesTitle: parsed.title, seriesYear: parsed.year, season: 1, episode: 1, now })
        for (const materialId of item.materialIds) bindMaterial(db, materialId, epId, now)
      } else {
        for (const materialId of item.materialIds) bindMaterial(db, materialId, ipId, now)
      }
      db.exec('COMMIT')
    } catch (err) {
      db.exec('ROLLBACK')
      throw err
    }
    this.lastWrote = true
    this.writeSyncRow({ key: item.key, ipId: item.ipId, kind: kind === 'episode' ? 'tvseries' : kind, status: 'success', now })
  }

  private resolveTargetIpId(item: PlanItem, kind: DetailKind, now: number): string {
    if (item.ipId) return item.ipId
    const parsed = parseSyncKey(item.key)
    let id: string
    if (kind === 'episode') {
      id = ensureEpisodeIp(this.deps.db, {
        seriesTitle: parsed.title,
        seriesYear: parsed.year,
        season: parsed.season ?? 1,
        episode: parsed.episode ?? 1,
        now,
      })
    } else if (kind === 'tvseries') {
      id = ensureSeriesRoot(this.deps.db, { title: parsed.title, year: parsed.year, now })
    } else {
      id = ensureLeafIp(this.deps.db, { kind, title: parsed.title, year: parsed.year, now })
    }
    item.ipId = id
    return id
  }

  private failItem(runId: string, item: PlanItem, kind: DetailKind | null, code: string): void {
    this.writeSyncRow({ key: item.key, ipId: item.ipId, kind: kind === 'episode' ? 'tvseries' : kind, status: 'failed', error: code, now: this.now() })
    this.updateItem(runId, item.key, {
      status: 'failed',
      stage: 'done',
      kind: kind === 'episode' ? 'episode' : kind,
      error: code,
    })
  }

  private failBatch(runId: string, batch: PlanItem[], code: string): void {
    for (const it of batch) {
      const k = it.detailKind ?? (it.kind && it.kind !== 'unknown' ? it.kind : null)
      this.failItem(runId, it, k as DetailKind | null, code)
    }
  }

  private cancelBatch(runId: string, batch: PlanItem[]): void {
    for (const it of batch) this.updateItem(runId, it.key, { status: 'cancelled', stage: 'done' })
  }

  private cancelRemaining(runId: string): void {
    this.deps.db
      .prepare(
        "UPDATE library_sync_item SET status = 'cancelled', stage = 'done', updated_at = ? WHERE run_id = ? AND status IN ('pending','classifying','classified','querying')",
      )
      .run(this.now(), runId)
  }

  private async runChoose(key: string, candidate: Candidate): Promise<void> {
    const db = this.deps.db
    try {
      const row = db
        .prepare('SELECT key, ip_id, kind, status, candidates_json, fail_count FROM library_deepseek_sync WHERE key = ?')
        .get(key) as SyncRow | undefined
      if (!row) return
      const parsed = parseSyncKey(key)
      const kind: DetailKind = key.startsWith('episode|') ? 'episode' : ((row.kind as DetailKind | null) ?? 'movie')
      const latest = this.latestItemRow(key)
      const sourcePaths = parseJsonArray<string>(latest?.source_paths ?? null)
      const item: PlanItem = {
        key,
        label: latest?.label ?? key,
        title: parsed.title,
        year: parsed.year,
        season: parsed.season,
        episode: parsed.episode,
        kind: (row.kind as ClassifyType | null) ?? null,
        detailKind: kind,
        ipId: row.ip_id,
        action: 'sync',
        candidatesJson: null,
        materialIds: this.materialIdsByPaths(sourcePaths),
        sourcePaths,
      }
      const client = new DeepSeekClient({ config: this.deps.deepseek, sleep: this.deps.sleep, now: this.now })
      const req = buildDetailRequest(kind, [
        { key, name: parsed.title, year: parsed.year, season: parsed.season, episode: parsed.episode, candidate },
      ])
      const out = await client.requestParsed(
        req,
        (content) => {
          const p = parseDetailResponse(content, [key], () => kind)
          return p.ok ? { ok: true, value: p.items[0] } : { ok: false }
        },
        new AbortController().signal,
      )
      if (out.ok && out.value.status === 'ok' && out.value.data) {
        try {
          this.writeSuccess(item, kind, out.value.data)
          this.markLatestItemDone(key, 'success')
        } catch {
          this.failSyncRowOnly(key, kind, 'E_WRITE_FAILED')
          this.markLatestItemDone(key, 'failed')
        }
      } else if (out.ok && out.value.status === 'ambiguous') {
        this.failSyncRowOnly(key, kind, 'E_STILL_AMBIGUOUS')
        this.markLatestItemDone(key, 'failed')
      } else if (out.ok && out.value.status === 'not_found') {
        this.failSyncRowOnly(key, kind, 'E_NOT_FOUND')
        this.markLatestItemDone(key, 'failed')
      } else {
        const code = out.ok
          ? out.value.error ?? 'E_BATCH_FAILED'
          : out.kind === 'unauthorized'
            ? 'E_DEEPSEEK_UNAUTHORIZED'
            : out.kind === 'cancelled'
              ? 'E_CANCELLED'
              : 'E_BATCH_FAILED'
        this.failSyncRowOnly(key, kind, code)
        this.markLatestItemDone(key, 'failed')
      }
      if (this.lastWrote) {
        try {
          this.rebuildShards()
        } catch {
          // 分片失败不回滚已写库数据
        }
        this.lastWrote = false
      }
    } catch {
      // 异常已逐分支记账，不外溢
    } finally {
      this.choosing.delete(key)
    }
  }

  private failSyncRowOnly(key: string, kind: DetailKind, code: string): void {
    this.writeSyncRow({
      key,
      ipId: null,
      kind: kind === 'episode' ? 'tvseries' : kind,
      status: 'failed',
      error: code,
      now: this.now(),
    })
  }

  // ---------- 数据访问 ----------

  private latestItemRow(key: string): ItemRow | undefined {
    return this.deps.db
      .prepare('SELECT * FROM library_sync_item WHERE key = ? ORDER BY updated_at DESC, rowid DESC LIMIT 1')
      .get(key) as unknown as ItemRow | undefined
  }

  private markLatestItemDone(key: string, status: string): void {
    const row = this.latestItemRow(key)
    if (row) this.updateItem(row.run_id, key, { status, stage: 'done' })
  }

  private materialIdsByPaths(paths: string[]): string[] {
    if (paths.length === 0) return []
    const placeholders = paths.map(() => '?').join(',')
    const rows = this.deps.db.prepare(`SELECT id FROM library_file WHERE path IN (${placeholders})`).all(...paths) as {
      id: string
    }[]
    return rows.map((r) => r.id)
  }

  private cachedKindOf(key: string): ClassifyType | null {
    const row = this.deps.db.prepare('SELECT kind FROM library_deepseek_sync WHERE key = ?').get(key) as
      | { kind: string | null }
      | undefined
    return (row?.kind as ClassifyType | null) ?? null
  }

  private newRunId(): string {
    return `run_${randomUUID().replace(/-/g, '').slice(0, 16)}`
  }

  private planItemFromRow(row: ItemRow): PlanItem {
    const parsed = parseSyncKey(row.key)
    const isEpisode = row.key.startsWith('episode|')
    const action: PlanAction = row.status === 'ambiguous' ? 'reuse_ambiguous' : 'sync'
    const syncKind = row.kind === 'unknown' ? null : (row.kind as ClassifyType | null)
    const detailKind = isEpisode ? 'episode' : syncKind ? detailKindOfKind(syncKind) : null
    let candidatesJson: string | null = null
    let ipId: string | null = null
    const sync = this.deps.db.prepare('SELECT ip_id, candidates_json FROM library_deepseek_sync WHERE key = ?').get(row.key) as
      | { ip_id: string | null; candidates_json: string | null }
      | undefined
    if (sync) ipId = sync.ip_id
    if (action === 'reuse_ambiguous') candidatesJson = sync?.candidates_json ?? row.candidates_json
    const sourcePaths = parseJsonArray<string>(row.source_paths)
    return {
      key: row.key,
      label: row.label,
      title: parsed.title,
      year: parsed.year,
      season: parsed.season,
      episode: parsed.episode,
      kind: isEpisode ? null : syncKind,
      detailKind,
      ipId,
      action,
      candidatesJson,
      materialIds: this.materialIdsByPaths(sourcePaths),
      sourcePaths,
    }
  }

  private insertItemRows(runId: string, planItems: PlanItem[], now: number): void {
    const insert = this.deps.db.prepare(
      `INSERT INTO library_sync_item (run_id, key, label, source_paths, kind, stage, status, candidates_json, error, attempts, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, 0, ?)`,
    )
    for (const item of planItems) {
      const isEp = item.key.startsWith('episode|')
      let stage = 'done'
      let status = 'pending'
      if (item.action === 'sync') stage = isEp || item.kind !== null ? 'detail' : 'classify'
      else if (item.action === 'skip_garbage') status = 'skipped'
      else if (item.action === 'reuse_ambiguous') status = 'ambiguous'
      const candidates = item.action === 'reuse_ambiguous' ? item.candidatesJson : null
      insert.run(runId, item.key, item.label, JSON.stringify(item.sourcePaths), item.kind, stage, status, candidates, now)
    }
  }

  private updateItem(runId: string, key: string, patch: ItemPatch): void {
    const sets: string[] = ['updated_at = ?']
    const params: Array<string | number | null> = [this.now()]
    if (patch.kind !== undefined) {
      sets.push('kind = ?')
      params.push(patch.kind)
    }
    if (patch.stage !== undefined) {
      sets.push('stage = ?')
      params.push(patch.stage)
    }
    if (patch.status !== undefined) {
      sets.push('status = ?')
      params.push(patch.status)
    }
    if (patch.candidatesJson !== undefined) {
      sets.push('candidates_json = ?')
      params.push(patch.candidatesJson)
    }
    if (patch.error !== undefined) {
      sets.push('error = ?')
      params.push(patch.error)
    }
    params.push(runId, key)
    this.deps.db.prepare(`UPDATE library_sync_item SET ${sets.join(', ')} WHERE run_id = ? AND key = ?`).run(...params)
  }

  private writeSyncRow(input: {
    key: string
    ipId: string | null
    kind: string | null
    status: 'success' | 'ambiguous' | 'failed' | 'skipped'
    candidatesJson?: string | null
    error?: string | null
    now: number
  }): void {
    const db = this.deps.db
    const prev = db.prepare('SELECT fail_count FROM library_deepseek_sync WHERE key = ?').get(input.key) as
      | { fail_count: number }
      | undefined
    const failCount =
      input.status === 'failed' ? (prev?.fail_count ?? 0) + 1 : input.status === 'success' ? 0 : (prev?.fail_count ?? 0)
    const model = input.status === 'success' ? this.deps.deepseek.getStatus().model : null
    db.prepare(
      `INSERT INTO library_deepseek_sync (key, ip_id, kind, status, synced_at, model, schema_version, candidates_json, error, fail_count, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET
         ip_id = COALESCE(excluded.ip_id, library_deepseek_sync.ip_id),
         kind = COALESCE(excluded.kind, library_deepseek_sync.kind),
         status = excluded.status,
         synced_at = COALESCE(excluded.synced_at, library_deepseek_sync.synced_at),
         model = COALESCE(excluded.model, library_deepseek_sync.model),
         schema_version = excluded.schema_version,
         candidates_json = excluded.candidates_json,
         error = excluded.error,
         fail_count = excluded.fail_count,
         updated_at = excluded.updated_at`,
    ).run(
      input.key,
      input.ipId,
      input.kind,
      input.status,
      input.status === 'success' ? input.now : null,
      model,
      SYNC_SCHEMA_VERSION,
      input.candidatesJson ?? null,
      input.error ?? null,
      failCount,
      input.now,
    )
  }

  private refreshCounts(runId: string): void {
    const rows = this.deps.db
      .prepare('SELECT status, COUNT(*) AS c FROM library_sync_item WHERE run_id = ? GROUP BY status')
      .all(runId) as { status: string; c: number }[]
    const counts: Record<string, number> = {}
    for (const r of rows) counts[r.status] = r.c
    const total = Object.values(counts).reduce((a, b) => a + b, 0)
    const inFlight =
      (counts.pending ?? 0) + (counts.classifying ?? 0) + (counts.classified ?? 0) + (counts.querying ?? 0)
    this.deps.db
      .prepare(
        'UPDATE library_sync_run SET total = ?, done = ?, succeeded = ?, failed = ?, ambiguous = ?, skipped = ?, cancelled = ? WHERE id = ?',
      )
      .run(
        total,
        total - inFlight,
        counts.success ?? 0,
        counts.failed ?? 0,
        counts.ambiguous ?? 0,
        counts.skipped ?? 0,
        counts.cancelled ?? 0,
        runId,
      )
  }

  private rebuildShards(): void {
    buildShards(this.deps.db, this.deps.getResourceRoot(), {
      deviceId: this.deps.deviceId ?? 'local-pc',
      now: this.now(),
      write: this.deps.shardWrite,
    })
  }

  /** 启动恢复：上次崩溃遗留的 running 改 interrupted；choosing 项退回 ambiguous */
  private recover(): void {
    const now = this.now()
    this.deps.db
      .prepare("UPDATE library_sync_run SET status = 'interrupted', error = 'E_INTERRUPTED', finished_at = ? WHERE status = 'running'")
      .run(now)
    this.deps.db
      .prepare("UPDATE library_sync_item SET status = 'ambiguous', stage = 'done', updated_at = ? WHERE status = 'choosing'")
      .run(now)
  }
}
```

- [ ] **Step 4: 运行测试**

Run: `cd d:\Seed\video-keeper\apps\pc; node --test test/deepseek-service.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```powershell
cd d:\Seed\video-keeper; git add apps/pc/src/main/library/deepseek-sync/service.ts apps/pc/test/deepseek-service.test.ts; git commit -m "feat(sync): 同步状态机（分批/取消/重试/候选确认/崩溃恢复/分片收尾）"
```

---

### Task 10: 同步 API 路由

**Files:**
- Create: `apps/pc/src/main/server/routes/deepseek-sync.ts`
- Modify: `apps/pc/src/main/server/routes/index.ts`
- Modify: `apps/pc/test/helpers/server.ts`
- Test: `apps/pc/test/deepseek-sync-routes.test.ts`

**Interfaces:**
- Consumes: `DeepSeekSyncService`（Task 9）、`requireSession` / `UNAUTHORIZED`（`routes/guard.ts`）
- Produces：端点（全部 `requireSession`，未登录 401 `UNAUTHORIZED`）
  - `POST /api/library/deepseek-sync/preview` body `{ mode }` → `SyncPreviewVM`；非法 mode 400 `{ error:'E_INVALID_MODE', message }`
  - `POST /api/library/deepseek-sync/start` body `{ mode, maxRequests? }` → `{ ok:true, runId }`；未配置 400 `{ error:'not_configured', message:'尚未配置 DeepSeek API Key' }`；运行中 409 `E_SYNC_RUNNING`
  - `GET /api/library/deepseek-sync/state` → `SyncStateVM`
  - `GET /api/library/deepseek-sync/items?runId=&status=&page=&pageSize=` → `ListBlock<SyncItemVM>`；缺 runId 400 `E_BAD_REQUEST`
  - `POST /api/library/deepseek-sync/choose` body `{ key, candidate }` → `{ key, status:'choosing' }`；404 `E_AMBIGUOUS_NOT_FOUND` / 422 `E_CANDIDATE_INVALID` / 409 `E_CHOOSE_IN_PROGRESS`
  - `POST /api/library/deepseek-sync/:runId/cancel` → `{ ok:true }`；404 `E_RUN_NOT_FOUND` / 409 `E_RUN_NOT_RUNNING`
  - `POST /api/library/deepseek-sync/:runId/retry` → `{ runId, count }`；404 `E_RUN_NOT_FOUND` / 409 `E_SYNC_RUNNING`
  - 所有响应/错误体不含 API Key
- `RouteDeps` 新增 `deepseekSync?: DeepSeekSyncService`；未注入时按 `libraryDb` + `deepseek` + `config.getResourceRoot` 新建（构造即执行崩溃恢复）

- [ ] **Step 1: 写失败测试 `apps/pc/test/deepseek-sync-routes.test.ts`**

```ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ensureDatabases } from '../src/main/db/migrate.ts'
import { createAccount, findAccount } from '../src/main/account/store.ts'
import { issueSession } from '../src/main/auth/session.ts'
import { systemClock } from '../src/main/clock.ts'
import { scanAll } from '../src/main/library/scan.ts'
import { bindAll } from '../src/main/library/bind.ts'
import { DeepSeekConfig } from '../src/main/config/deepseek.ts'
import { DeepSeekSyncService } from '../src/main/library/deepseek-sync/service.ts'
import { startTestServer } from './helpers/server.ts'

const KEY = 'sk-route-secret-001'

async function setup() {
  const dataRoot = mkdtempSync(join(tmpdir(), 'keeper-dsroute-'))
  const mediaRoot = join(dataRoot, 'media-root')
  for (const d of ['media/video', 'media/audio', 'media/subtitles']) mkdirSync(join(mediaRoot, ...d.split('/')), { recursive: true })
  writeFileSync(join(mediaRoot, 'media', 'video', '九门.S01E01.mkv'), Buffer.alloc(256))
  ensureDatabases(dataRoot)
  const db = new DatabaseSync(join(dataRoot, 'user.db'))
  createAccount(db, 'admin', 'Keeper2026pw', Date.now())
  const session = issueSession(db, findAccount(db, 'admin')!.account_id, systemClock)
  const libraryDb = new DatabaseSync(join(dataRoot, 'library.db'))
  scanAll(libraryDb, mediaRoot)
  libraryDb.prepare("UPDATE library_file SET probe_state = 'ok', probe_json = '{}'").run()
  bindAll(libraryDb, 10)
  writeFileSync(join(dataRoot, 'config.json'), JSON.stringify({ resourcePath: mediaRoot }), 'utf8')

  const fetchImpl = (async (_url: string, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as { messages: Array<{ content: string }> }
    const system = body.messages[0].content
    const user = JSON.parse(body.messages[1].content) as { kind?: string; items: Array<{ key: string }> }
    if (system.includes('分类器')) {
      const content = JSON.stringify({ items: user.items.map((i) => ({ key: i.key, type: 'tvseries' })) })
      return new Response(JSON.stringify({ choices: [{ message: { content }, finish_reason: 'stop' }] }), { status: 200 })
    }
    const data = user.kind === 'tvseries' ? { zhName: '九门', overview: '剧集简介' } : { zhName: '第一集' }
    const content = JSON.stringify({ items: user.items.map((i) => ({ key: i.key, status: 'ok', data, candidates: [], error: null })) })
    return new Response(JSON.stringify({ choices: [{ message: { content }, finish_reason: 'stop' }] }), { status: 200 })
  }) as unknown as typeof fetch
  const deepseek = new DeepSeekConfig({ dir: join(dataRoot, 'ds'), cipher: null, fetchImpl })
  deepseek.update({ apiKey: KEY })
  const service = new DeepSeekSyncService({
    db: libraryDb,
    deepseek,
    getResourceRoot: () => mediaRoot,
    now: () => 1_000,
    sleep: async () => {},
  })
  const server = await startTestServer({ root: dataRoot, db, libraryDb, deepseek, deepseekSync: service })
  const base = `http://127.0.0.1:${server.port}`
  const token = session.token as string
  const call = async (method: string, path: string, body?: unknown) => {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: { 'x-keeper-token': token, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const text = await res.text()
    return { status: res.status, text, json: (text ? JSON.parse(text) : {}) as Record<string, unknown> }
  }
  return { server, db, libraryDb, deepseek, service, call, base, token }
}

test('TC-DS-API1 未登录 401；预览不调用 DeepSeek；start 未配置 400', async () => {
  const env = await setup()
  try {
    const noAuth = await fetch(`${env.base}/api/library/deepseek-sync/state`)
    assert.equal(noAuth.status, 401)

    const preview = await env.call('POST', '/api/library/deepseek-sync/preview', { mode: 'full' })
    assert.equal(preview.status, 200)
    assert.equal(preview.json.objects, 2)
    assert.ok(typeof preview.json.estimatedTokens === 'object')
    assert.ok(!preview.text.includes(KEY))

    const badMode = await env.call('POST', '/api/library/deepseek-sync/preview', { mode: 'nope' })
    assert.equal(badMode.status, 400)
    assert.equal(badMode.json.error, 'E_INVALID_MODE')

    env.deepseek.clearKey()
    const notCfg = await env.call('POST', '/api/library/deepseek-sync/start', { mode: 'incremental' })
    assert.equal(notCfg.status, 400)
    assert.equal(notCfg.json.error, 'not_configured')
    assert.equal(notCfg.json.message, '尚未配置 DeepSeek API Key')
  } finally {
    await env.server.close()
    env.db.close()
  }
})

test('TC-DS-API2 start → 轮询 state → items；响应脱敏；choose/cancel/retry 各错误码', async () => {
  const env = await setup()
  try {
    const started = await env.call('POST', '/api/library/deepseek-sync/start', { mode: 'incremental' })
    assert.equal(started.status, 200)
    const runId = started.json.runId as string
    await env.service.waitForIdle()

    const state = await env.call('GET', '/api/library/deepseek-sync/state')
    assert.equal(state.status, 200)
    const latest = state.json.latest as { id: string; status: string; succeeded: number; total: number }
    assert.equal(latest.id, runId)
    assert.equal(latest.status, 'succeeded')
    assert.equal(latest.succeeded, 2)
    assert.equal(latest.total, 2)
    assert.deepEqual(state.json.pendingChoices, [])
    assert.ok(!state.text.includes(KEY))

    const items = await env.call('GET', `/api/library/deepseek-sync/items?runId=${runId}&status=success&pageSize=10`)
    assert.equal(items.status, 200)
    assert.equal(items.json.total, 2)
    assert.deepEqual(items.json.counts, { success: 2 })
    const missingRun = await env.call('GET', `/api/library/deepseek-sync/items?runId=`)
    assert.equal(missingRun.status, 400)
    assert.equal(missingRun.json.error, 'E_BAD_REQUEST')

    const chooseMissing = await env.call('POST', '/api/library/deepseek-sync/choose', {
      key: 'root|不存在|0000',
      candidate: { title: 'x', foreignName: null, year: null, type: 'movie', overview: null },
    })
    assert.equal(chooseMissing.status, 404)
    assert.equal(chooseMissing.json.error, 'E_AMBIGUOUS_NOT_FOUND')
    const chooseBad = await env.call('POST', '/api/library/deepseek-sync/choose', { key: 'k', candidate: { title: '' } })
    assert.equal(chooseBad.status, 422)
    assert.equal(chooseBad.json.error, 'E_CANDIDATE_INVALID')

    const cancelMissing = await env.call('POST', '/api/library/deepseek-sync/run_x/cancel')
    assert.equal(cancelMissing.status, 404)
    assert.equal(cancelMissing.json.error, 'E_RUN_NOT_FOUND')
    const retryMissing = await env.call('POST', '/api/library/deepseek-sync/run_x/retry')
    assert.equal(retryMissing.status, 404)
    assert.equal(retryMissing.json.error, 'E_RUN_NOT_FOUND')
    const retryNone = await env.call('POST', `/api/library/deepseek-sync/${runId}/retry`)
    assert.equal(retryNone.status, 200)
    assert.equal(retryNone.json.runId, null)
    assert.equal(retryNone.json.count, 0)
    const cancelDone = await env.call('POST', `/api/library/deepseek-sync/${runId}/cancel`)
    assert.equal(cancelDone.status, 409)
    assert.equal(cancelDone.json.error, 'E_RUN_NOT_RUNNING')
  } finally {
    await env.server.close()
    env.db.close()
  }
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `cd d:\Seed\video-keeper\apps\pc; node --test test/deepseek-sync-routes.test.ts`
Expected: FAIL（路由 404 / helper 未透传）

- [ ] **Step 3: 实现 `routes/deepseek-sync.ts`**

```ts
import type { FastifyInstance } from 'fastify'
import type { DatabaseSync } from 'node:sqlite'
import type { Clock } from '../../clock.ts'
import type { CandidateInput, DeepSeekSyncService, SyncMode } from '../../library/deepseek-sync/service.ts'
import { requireSession, UNAUTHORIZED } from './guard.ts'

export interface DeepSeekSyncRouteDeps {
  db: DatabaseSync
  clock: Clock
  service: DeepSeekSyncService
}

const isMode = (value: unknown): value is SyncMode => value === 'incremental' || value === 'full'

const START_MESSAGE: Record<string, string> = {
  not_configured: '尚未配置 DeepSeek API Key',
  E_SYNC_RUNNING: '已有同步任务在运行',
  E_INVALID_MODE: 'mode 只能是 incremental 或 full',
}
const CHOOSE_MESSAGE: Record<string, string> = {
  E_AMBIGUOUS_NOT_FOUND: '该对象不在待选择状态',
  E_CANDIDATE_INVALID: '候选不在已存列表中',
  E_CHOOSE_IN_PROGRESS: '该对象正在二次查询',
}

export function registerDeepSeekSync(app: FastifyInstance, deps: DeepSeekSyncRouteDeps) {
  const { db, clock, service } = deps

  app.post('/api/library/deepseek-sync/preview', async (req, reply) => {
    if (!requireSession(db, clock, req).ok) {
      reply.code(401)
      return UNAUTHORIZED
    }
    const body = (req.body ?? {}) as { mode?: unknown }
    if (!isMode(body.mode)) {
      reply.code(400)
      return { error: 'E_INVALID_MODE', message: 'mode 只能是 incremental 或 full' }
    }
    return service.preview(body.mode)
  })

  app.post('/api/library/deepseek-sync/start', async (req, reply) => {
    if (!requireSession(db, clock, req).ok) {
      reply.code(401)
      return UNAUTHORIZED
    }
    const body = (req.body ?? {}) as { mode?: unknown; maxRequests?: unknown }
    if (!isMode(body.mode)) {
      reply.code(400)
      return { error: 'E_INVALID_MODE', message: 'mode 只能是 incremental 或 full' }
    }
    const maxRequests =
      typeof body.maxRequests === 'number' && Number.isInteger(body.maxRequests) && body.maxRequests > 0
        ? body.maxRequests
        : null
    const res = service.start(body.mode, { maxRequests })
    if (!res.ok) {
      reply.code(res.status)
      return { error: res.error, message: START_MESSAGE[res.error] ?? '启动失败' }
    }
    return { ok: true, runId: res.runId }
  })

  app.get('/api/library/deepseek-sync/state', async (req, reply) => {
    if (!requireSession(db, clock, req).ok) {
      reply.code(401)
      return UNAUTHORIZED
    }
    return service.state()
  })

  app.get('/api/library/deepseek-sync/items', async (req, reply) => {
    if (!requireSession(db, clock, req).ok) {
      reply.code(401)
      return UNAUTHORIZED
    }
    const q = req.query as { runId?: string; status?: string; page?: string; pageSize?: string }
    if (!q.runId) {
      reply.code(400)
      return { error: 'E_BAD_REQUEST', message: 'runId 不能为空' }
    }
    return service.items(q.runId, {
      status: q.status ?? undefined,
      page: q.page ? Number(q.page) : undefined,
      pageSize: q.pageSize ? Number(q.pageSize) : undefined,
    })
  })

  app.post('/api/library/deepseek-sync/choose', async (req, reply) => {
    if (!requireSession(db, clock, req).ok) {
      reply.code(401)
      return UNAUTHORIZED
    }
    const body = (req.body ?? {}) as { key?: unknown; candidate?: unknown }
    if (typeof body.key !== 'string' || body.key === '') {
      reply.code(400)
      return { error: 'E_BAD_REQUEST', message: 'key 不能为空' }
    }
    const res = service.choose(body.key, body.candidate as CandidateInput)
    if (!res.ok) {
      reply.code(res.status)
      return { error: res.code, message: CHOOSE_MESSAGE[res.code] ?? '选择失败' }
    }
    return { key: body.key, status: res.status }
  })

  app.post('/api/library/deepseek-sync/:runId/cancel', async (req, reply) => {
    if (!requireSession(db, clock, req).ok) {
      reply.code(401)
      return UNAUTHORIZED
    }
    const runId = (req.params as { runId?: string }).runId ?? ''
    const res = service.cancel(runId)
    if (!('ok' in res)) {
      reply.code(res.status)
      return {
        error: res.error,
        message: res.error === 'E_RUN_NOT_FOUND' ? '同步记录不存在' : '任务不在运行中',
      }
    }
    return { ok: true }
  })

  app.post('/api/library/deepseek-sync/:runId/retry', async (req, reply) => {
    if (!requireSession(db, clock, req).ok) {
      reply.code(401)
      return UNAUTHORIZED
    }
    const runId = (req.params as { runId?: string }).runId ?? ''
    const res = service.retry(runId)
    if (!('ok' in res)) {
      reply.code(res.status)
      return {
        error: res.error,
        message: res.error === 'E_RUN_NOT_FOUND' ? '同步记录不存在' : '已有同步任务在运行',
      }
    }
    return { runId: res.runId, count: res.count }
  })
}
```

- [ ] **Step 4: 接线 `routes/index.ts` 与 `test/helpers/server.ts`**

`routes/index.ts`（只做下面 4 处修改，其余保持原样）：
1. import 区追加：

```ts
import { DeepSeekSyncService } from '../../library/deepseek-sync/service.ts'
import { registerDeepSeekSync } from './deepseek-sync.ts'
```

2. `RouteDeps` 末尾（`getRootSwitchError` 之后）追加：

```ts
  /** DeepSeek 同步服务：缺省按 libraryDb + deepseek 新建（构造时会做崩溃恢复） */
  deepseekSync?: DeepSeekSyncService
```

3. 第 46–48 行之后新增局部常量（`deepseek` 与 `libraryDb` 复用避免重复 new）：

```ts
  const deepseek = deps.deepseek ?? new DeepSeekConfig()
  const libraryDb = deps.libraryDb ?? deps.db
```

4. 第 61 行 `registerSettings(...)` 改为传 `deepseek`；第 63–71 行 `registerLibrary(...)` 的 `libraryDb` 改用上面的 `libraryDb`；在 `registerSync(...)`（第 72–80 行）之后追加：

```ts
  const deepseekSync =
    deps.deepseekSync ??
    new DeepSeekSyncService({
      db: libraryDb,
      deepseek,
      getResourceRoot: () => config.getResourceRoot(),
      deviceId: deps.deviceId ?? 'local-pc',
      now: () => clock.now(),
    })
  registerDeepSeekSync(app, { db: deps.db, clock, service: deepseekSync })
```

`test/helpers/server.ts`：`startTestServer` 参数对象与 `registerRoutes` 调用里各加一项 `deepseekSync?: DeepSeekSyncService`（import 类型自 `../../src/main/library/deepseek-sync/service.ts`）。

- [ ] **Step 5: 运行测试**

Run: `cd d:\Seed\video-keeper\apps\pc; node --test test/deepseek-sync-routes.test.ts test/settings-deepseek.test.ts test/library-routes.test.ts`
Expected: PASS

- [ ] **Step 6: Commit**

```powershell
cd d:\Seed\video-keeper; git add apps/pc/src/main/server/routes/deepseek-sync.ts apps/pc/src/main/server/routes/index.ts apps/pc/test/helpers/server.ts apps/pc/test/deepseek-sync-routes.test.ts; git commit -m "feat(api): DeepSeek 同步预览/启动/状态/明细/候选/取消/重试路由"
```

---

### Task 11: 前端收口（路由/侧栏/概览/IP 同步中心/资源页入口与原著行）

**Files:**
- Create: `apps/pc/web/src/pages/ip-sync/index.tsx`
- Modify: `apps/pc/web/.umirc.ts`
- Modify: `apps/pc/web/src/layouts/menu.ts`
- Modify: `apps/pc/web/src/layouts/app-shell.tsx`
- Modify: `apps/pc/web/src/layouts/app-shell.test.tsx`
- Modify: `apps/pc/web/src/routes-config.test.ts`
- Modify: `apps/pc/web/src/pages/overview/index.tsx`
- Modify: `apps/pc/web/src/pages/overview/overview.test.tsx`
- Modify: `apps/pc/web/src/pages/library/index.tsx`
- Modify: `apps/pc/web/src/pages/library/library.test.tsx`
- Test: `apps/pc/web/src/pages/ip-sync/ip-sync.test.tsx`

**Interfaces:**
- Consumes: Task 10 的 7 个端点与 VM 形状；`GET /api/settings/deepseek`（`{ configured: boolean }`）；`GET /api/library/ip/:id` 新增 `origin: { id, title, year, authors } | null`
- Produces：路由 `/ip-sync`；侧栏项 `ip-sync`（label `IP 同步`，位于 `uploads` 之后）；`crawler` 组 `hidden: true`（路由保留、侧栏不渲染、不高亮）；资源页两个按钮 testid `library.deepseek-incremental` / `library.deepseek-full`；抽屉原著区 testid `library.sec-origin` / `library.drawer-origin`；IP 同步页 testid `page.ip-sync`、`ip-sync.run`、`ip-sync.progress`、`ip-sync.cancel`、`ip-sync.retry`、`ip-sync.pending`、`ip-sync.items`、`ip-sync.choice-modal`、`ip-sync.choice-confirm`、`ip-sync.runs`

#### 11.1 路由、侧栏、概览

- [ ] **Step 1: 改 `.umirc.ts`、`menu.ts`、`app-shell.tsx`**

`.umirc.ts` 在 `{ path: '/uploads', component: '@/pages/uploads' },` 后插入：

```ts
            { path: '/ip-sync', component: '@/pages/ip-sync' },
```

`menu.ts` 全文替换为：

```ts
export type NavGroup = 'overview' | 'library' | 'uploads' | 'ip-sync' | 'crawler' | 'sync' | 'settings'

export interface NavGroupItem {
  key: NavGroup
  label: string
  path: string
  /** 隐藏入口：路由与页面保留，但侧栏不渲染、不高亮 */
  hidden?: boolean
}

export const NAV_GROUPS: NavGroupItem[] = [
  { key: 'overview', label: '概览', path: '/overview' },
  { key: 'library', label: '资源', path: '/library' },
  { key: 'uploads', label: '上传中心', path: '/uploads' },
  { key: 'ip-sync', label: 'IP 同步', path: '/ip-sync' },
  { key: 'crawler', label: '抓取', path: '/crawler', hidden: true },
  { key: 'sync', label: '同步', path: '/sync' },
  { key: 'settings', label: '设置', path: '/settings' },
]

/** /recipes 属「抓取」组：配方库是抓取源的配置面 */
export function navGroupOf(pathname: string): NavGroup {
  if (pathname.startsWith('/recipes')) return 'crawler'
  const hit = NAV_GROUPS.find((g) => pathname.startsWith(g.path))
  return hit ? hit.key : 'overview'
}
```

`app-shell.tsx`：
- 第 6 行 `SHELL_PAGES` 增 `'ip-sync'`
- `NAV_ICONS` 增 `'ip-sync': '⇅'`
- 组件内改：

```tsx
  const active = navGroupOf(pathname)
  const page = pageOf(pathname)
  const visibleGroups = NAV_GROUPS.filter((g) => !g.hidden)
  const activeVisible = visibleGroups.some((g) => g.key === active)
```

```tsx
          selectedKeys={activeVisible ? [active] : []}
          onClick={({ key }) => {
            const target = visibleGroups.find((g) => g.key === key)
            if (target) navigate(target.path)
          }}
          items={visibleGroups.map((g) => ({
```

- [ ] **Step 2: 改 `routes-config.test.ts`**

- 第一处：数组加 `'/ip-sync'`，`toHaveLength(10)`，`it('业务路由恰 10 条，且只有一条 * 兜底', ...)`。
- 第二处：`expect(paths).toEqual(['/overview', '/library', '/uploads', '/ip-sync', '/crawler', '/sync', '/recipes', '/settings'])`，并加：

```ts
    const ipSync = children.find((c) => c.path === '/ip-sync')
    expect(ipSync?.component).toBe('@/pages/ip-sync')
```

- [ ] **Step 3: 重写 `app-shell.test.tsx`**

```tsx
import { describe, expect, it } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import { HashRouter, Route, Routes } from 'react-router-dom'
import AppShell from './app-shell'
import { navGroupOf } from './menu'

function renderAt(hash: string) {
  window.location.hash = hash
  return render(
    <HashRouter>
      <Routes>
        <Route path="/" element={<AppShell />}>
          <Route path="/overview" element={<div>概览页</div>} />
          <Route path="/library" element={<div>资源页</div>} />
          <Route path="/uploads" element={<div>上传中心页</div>} />
          <Route path="/ip-sync" element={<div>IP 同步页</div>} />
          <Route path="/crawler" element={<div>抓取页</div>} />
          <Route path="/recipes" element={<div>配方页</div>} />
          <Route path="/sync" element={<div>同步页</div>} />
          <Route path="/settings" element={<div>设置页</div>} />
          <Route path="/login" element={<div>登录页</div>} />
        </Route>
      </Routes>
    </HashRouter>,
  )
}

describe('TC-047 壳层单例与侧栏高亮', () => {
  it('只有 1 个 app-shell，且 /recipes 仍归 crawler 组（但侧栏不渲染抓取）', () => {
    renderAt('#/overview')
    expect(document.querySelectorAll('[data-testid=app-shell]').length).toBe(1)
    expect(navGroupOf('/recipes')).toBe('crawler')
    expect(navGroupOf('/uploads')).toBe('uploads')
    expect(navGroupOf('/ip-sync')).toBe('ip-sync')
    expect(screen.queryByTestId('nav.crawler')).toBeNull()
  })

  it('侧栏选中项随路由变化', () => {
    renderAt('#/library')
    expect(screen.getByTestId('nav.library')).toHaveAttribute('aria-selected', 'true')
  })

  it('/recipes 不高亮任何项（抓取入口已隐藏）', () => {
    renderAt('#/recipes')
    expect(screen.queryByTestId('nav.crawler')).toBeNull()
    expect(screen.getByTestId('nav.library')).toHaveAttribute('aria-selected', 'false')
    expect(screen.getByTestId('nav.ip-sync')).toHaveAttribute('aria-selected', 'false')
  })

  it('/overview 时高亮「概览」', () => {
    renderAt('#/overview')
    expect(screen.getByTestId('nav.overview')).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByTestId('nav.library')).toHaveAttribute('aria-selected', 'false')
  })
})

async function renderSettled(hash: string) {
  renderAt(hash)
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

describe('R-21 壳层按路由输出 page.sidebar / page.topbar-meta', () => {
  it('/library 输出 library.sidebar 与 library.topbar-meta', async () => {
    await renderSettled('#/library')
    expect(screen.getByTestId('library.sidebar')).toBeInTheDocument()
    expect(screen.getByTestId('library.topbar-meta')).toBeInTheDocument()
    expect(screen.queryByTestId('overview.sidebar')).toBeNull()
  })

  it('/ip-sync 输出 ip-sync.sidebar 与 ip-sync.topbar-meta', async () => {
    await renderSettled('#/ip-sync')
    expect(screen.getByTestId('ip-sync.sidebar')).toBeInTheDocument()
    expect(screen.getByTestId('ip-sync.topbar-meta')).toBeInTheDocument()
    expect(screen.getByTestId('nav.ip-sync')).toHaveAttribute('aria-selected', 'true')
    expect(screen.queryByTestId('library.sidebar')).toBeNull()
  })

  it('/sync 下前缀随路由变', async () => {
    await renderSettled('#/sync')
    expect(screen.getByTestId('sync.sidebar')).toBeInTheDocument()
    expect(screen.getByTestId('sync.topbar-meta')).toBeInTheDocument()
    expect(screen.queryByTestId('library.sidebar')).toBeNull()
  })

  it('/login 等非壳层页不输出页级 testid', async () => {
    await renderSettled('#/login')
    expect(document.querySelectorAll('.sidebar').length).toBe(1)
    expect(document.querySelector('.sidebar')?.getAttribute('data-testid')).toBeNull()
    expect(document.querySelector('.topbar')?.getAttribute('data-testid')).toBeNull()
  })
})

describe('TC-SET-01 侧栏导航项与「设置」', () => {
  it('导航六项可见（含 IP 同步）且不渲染抓取；上传中心在 IP 同步之前', () => {
    renderAt('#/overview')
    for (const key of ['overview', 'library', 'uploads', 'ip-sync', 'sync', 'settings']) {
      expect(screen.getByTestId(`nav.${key}`)).toBeInTheDocument()
    }
    expect(screen.queryByTestId('nav.crawler')).toBeNull()
    expect(screen.getByTestId('nav.uploads')).toHaveTextContent('上传中心')
    expect(screen.getByTestId('nav.ip-sync')).toHaveTextContent('IP 同步')
    expect(screen.getByTestId('nav.settings')).toHaveTextContent('设置')
    const order = ['nav.uploads', 'nav.ip-sync', 'nav.sync'].map((id) => screen.getByTestId(id))
    for (let i = 1; i < order.length; i += 1) {
      expect(order[i - 1].compareDocumentPosition(order[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    }
    expect(navGroupOf('/settings')).toBe('settings')
  })

  it('/settings 高亮「设置」且其余项不高亮', () => {
    renderAt('#/settings')
    expect(screen.getByTestId('nav.settings')).toHaveAttribute('aria-selected', 'true')
    for (const key of ['overview', 'library', 'uploads', 'ip-sync', 'sync']) {
      expect(screen.getByTestId(`nav.${key}`)).toHaveAttribute('aria-selected', 'false')
    }
  })

  it('/uploads 高亮「上传中心」且资源不高亮', () => {
    renderAt('#/uploads')
    expect(screen.getByTestId('nav.uploads')).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByTestId('nav.library')).toHaveAttribute('aria-selected', 'false')
  })

  it.each(['/overview', '/library', '/uploads', '/ip-sync', '/crawler', '/sync', '/recipes'])(
    '%s 不高亮「设置」；隐藏路由 /crawler、/recipes 无抓取项也不误选其它项',
    (path) => {
      renderAt(`#${path}`)
      expect(screen.getByTestId('nav.settings')).toHaveAttribute('aria-selected', 'false')
      if (path === '/crawler' || path === '/recipes') {
        expect(screen.queryByTestId('nav.crawler')).toBeNull()
        expect(screen.getByTestId('nav.overview')).toHaveAttribute('aria-selected', 'false')
        expect(screen.getByTestId('nav.ip-sync')).toHaveAttribute('aria-selected', 'false')
      }
    },
  )
})

describe('TC-SET-04 /settings 输出 settings.sidebar 与 settings.topbar-meta', () => {
  it('/settings 输出页级 testid 且侧栏高亮「设置」', async () => {
    await renderSettled('#/settings')
    expect(screen.getByTestId('settings.sidebar')).toBeInTheDocument()
    expect(screen.getByTestId('settings.topbar-meta')).toBeInTheDocument()
    expect(screen.getByTestId('nav.settings')).toHaveAttribute('aria-selected', 'true')
    expect(screen.queryByTestId('overview.sidebar')).toBeNull()
  })
})
```

- [ ] **Step 4: 改 `overview/index.tsx`**

1. 删除第 90 行 `const [pending, setPending] = useState('0')`。
2. 替换 198–221 行的 `try { ... } catch { ... }` 为（保留任务摘要，不再统计待确认）：

```tsx
    try {
      const res = await api('/api/crawler/overview')
      if (!alive.current) return
      if (res.status === 503) {
        setTasks('抓取服务未启动')
      } else if (!res.ok) {
        setTasks('抓取摘要加载失败')
      } else {
        const body = (await res.json().catch(() => ({}))) as CrawlerOverview
        if (!alive.current) return
        const counts = body.jobs ?? {}
        setTasks(
          `运行 ${counts.running ?? 0} · 排队 ${counts.queued ?? 0} · 待确认 ${body.pendingResults ?? 0} · 失败 ${counts.failed ?? 0}`,
        )
      }
    } catch {
      if (alive.current) setTasks('抓取摘要加载失败')
    }
```

3. 第 425 行按钮改为：

```tsx
          <Button autoInsertSpace={false} data-testid="overview.ip-sync" onClick={() => navigate('/ip-sync')}>IP 同步</Button>
```

4. 删除第 467–478 行整个 `overview.stat-pending` 的 `<Card ...>…</Card>`。
5. 删除第 544–546 行后台任务卡里的「全部」按钮块（`<div className="right">…全部…</div>`）。
6. 第 579 行快捷动作按钮改为：

```tsx
                <Button size="small" autoInsertSpace={false} data-testid="overview.quick-ip-sync" onClick={() => navigate('/ip-sync')}>IP 同步</Button>
```

- [ ] **Step 5: 改 `overview.test.tsx`**

- `renderOverview` 路由加 `<Route path="/ip-sync" element={<div data-testid="page.ip-sync" />} />`。
- 「概览四卡深链」删除 `['overview.stat-pending', '#/crawler?tab=pending']` 一行。
- 第 191 行删除 `expect(screen.getByTestId('overview.stat-pending')...)`，替换为：

```ts
    expect(screen.queryByTestId('overview.stat-pending')).toBeNull()
    expect(screen.getByTestId('overview.tasks')).toBeInTheDocument()
```

- 第 289 行删除 `expect(screen.getByTestId('overview.stat-pending')...)`。
- 末尾新增：

```tsx
describe('抓取入口退役 → IP 同步入口', () => {
  it('工具栏按钮跳 /ip-sync，页面上没有「开始抓取」', async () => {
    makeFetch()
    renderOverview()
    await waitFor(() => expect(screen.getByTestId('overview.tasks')).toHaveTextContent('运行 1'))
    expect(screen.queryByText('开始抓取')).toBeNull()
    const user = userEvent.setup()
    await user.click(screen.getByTestId('overview.ip-sync'))
    await waitFor(() => expect(window.location.hash).toBe('#/ip-sync'))
  })

  it('快捷动作按钮跳 /ip-sync', async () => {
    makeFetch()
    renderOverview()
    await waitFor(() => expect(screen.getByTestId('overview.quick-ip-sync')).toBeInTheDocument())
    const user = userEvent.setup()
    await user.click(screen.getByTestId('overview.quick-ip-sync'))
    await waitFor(() => expect(window.location.hash).toBe('#/ip-sync'))
  })
})
```

- [ ] **Step 6: 跑前端相关测试**

Run: `cd d:\Seed\video-keeper\apps\pc\web; pnpm vitest run src/layouts/app-shell.test.tsx src/routes-config.test.ts src/pages/overview/overview.test.tsx`
Expected: PASS

#### 11.2 IP 同步中心页

- [ ] **Step 7: 写失败测试 `apps/pc/web/src/pages/ip-sync/ip-sync.test.tsx`**

```tsx
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { HashRouter, Route, Routes } from 'react-router-dom'
import { App as AntdApp } from 'antd'
import IpSync from './index'

function jsonResponse(body: unknown, status = 200) {
  return { ok: status < 400, status, json: async () => body } as Response
}

const RUN = {
  id: 'run_1',
  mode: 'incremental',
  status: 'succeeded',
  total: 2,
  done: 2,
  succeeded: 2,
  failed: 0,
  ambiguous: 0,
  skipped: 0,
  cancelled: 0,
  error: null,
  startedAt: 1700000000000,
  finishedAt: 1700000005000,
}
const ITEMS = [
  { runId: 'run_1', key: 'root|九门|0000', label: '九门', kind: 'tvseries', stage: 'done', status: 'success', candidates: [], error: null, attempts: 0, updatedAt: 1 },
]
const CANDIDATES = [
  { title: '九门A', foreignName: null, year: 2026, type: 'tvseries', overview: '候选 A' },
  { title: '九门B', foreignName: null, year: 2026, type: 'tvseries', overview: '候选 B' },
]

let stateBody: Record<string, unknown>
let fetchMock: ReturnType<typeof vi.fn>

function mount() {
  window.location.hash = '#/ip-sync'
  return render(
    <AntdApp>
      <HashRouter>
        <Routes>
          <Route path="/ip-sync" element={<IpSync />} />
          <Route path="/library" element={<div data-testid="page.library" />} />
        </Routes>
      </HashRouter>
    </AntdApp>,
  )
}

beforeEach(() => {
  localStorage.setItem('keeper.token', 't0ken')
  stateBody = { active: null, latest: RUN, pendingChoices: [], runs: [RUN] }
  fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.includes('/api/library/deepseek-sync/state')) return jsonResponse(stateBody)
    if (url.includes('/api/library/deepseek-sync/items')) return jsonResponse({ items: ITEMS, total: 1, counts: { success: 1 } })
    if (url.includes('/cancel')) return jsonResponse({ ok: true })
    if (url.includes('/retry')) return jsonResponse({ runId: 'run_2', count: 1 })
    if (url.includes('/choose')) return jsonResponse({ key: 'root|九门|0000', status: 'choosing' })
    return jsonResponse({})
  })
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('IP 同步页', () => {
  it('渲染进度/计数/明细；成功运行不轮询', async () => {
    mount()
    await waitFor(() => expect(screen.getByTestId('ip-sync.progress')).toHaveTextContent('已完成 2/2 · 成功 2'))
    await waitFor(() => expect(screen.getByTestId('ip-sync.items')).toHaveTextContent('九门'))
    expect(screen.getByTestId('ip-sync.run-status')).toHaveTextContent('已完成')
    const stateCalls = fetchMock.mock.calls.filter((c) => String(c[0]).includes('/state')).length
    expect(stateCalls).toBe(1)
  })

  it('运行中轮询 state；点取消调用 cancel；结束后停止轮询', async () => {
    vi.useFakeTimers()
    const running = { ...RUN, id: 'run_live', status: 'running', done: 1, succeeded: 1 }
    stateBody = { active: running, latest: running, pendingChoices: [], runs: [running] }
    mount()
    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })
    const stateCount = () => fetchMock.mock.calls.filter((c) => String(c[0]).includes('/state')).length
    expect(stateCount()).toBe(1)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2100)
    })
    expect(stateCount()).toBeGreaterThanOrEqual(2)

    fireEvent.click(screen.getByTestId('ip-sync.cancel'))
    await act(async () => {
      await Promise.resolve()
    })
    expect(fetchMock.mock.calls.some((c) => String(c[0]).includes('/cancel'))).toBe(true)

    const cancelled = { ...running, status: 'cancelled', cancelled: 1 }
    stateBody = { active: null, latest: cancelled, pendingChoices: [], runs: [cancelled] }
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2100)
    })
    const settled = stateCount()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000)
    })
    expect(stateCount()).toBe(settled)
  })

  it('待选择弹窗：关闭后本轮会话不再自动弹；从待选择卡片重开并确认 choose', async () => {
    const pending = { key: 'root|九门|0000', label: '九门', localTitle: '九门', candidates: CANDIDATES }
    stateBody = { active: null, latest: { ...RUN, ambiguous: 1 }, pendingChoices: [pending], runs: [{ ...RUN, ambiguous: 1 }] }
    mount()
    await waitFor(() => expect(screen.getByText('候选 A')).toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: '关闭' }))
    await waitFor(() => expect(screen.queryByText('候选 A')).toBeNull())

    await act(async () => {
      window.dispatchEvent(new Event('focus'))
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(screen.queryByText('候选 A')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: '选择' }))
    await waitFor(() => expect(screen.getByText('候选 B')).toBeInTheDocument())
    fireEvent.click(screen.getByRole('radio', { name: /九门B/ }))
    fireEvent.click(screen.getByRole('button', { name: '确认并再次查询' }))
    await waitFor(() => {
      const call = fetchMock.mock.calls.find((c) => String(c[0]).includes('/choose'))
      expect(call).toBeDefined()
      const init = (call as [RequestInfo, RequestInit])[1]
      const body = JSON.parse(String(init?.body ?? '{}')) as { key: string; candidate: { title: string } }
      expect(body.key).toBe('root|九门|0000')
      expect(body.candidate.title).toBe('九门B')
    })
  })
})
```

- [ ] **Step 8: 实现 `pages/ip-sync/index.tsx`**

```tsx
// src/pages/ip-sync/index.tsx
import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from '@umijs/max'
import { Alert, Button, Card, Empty, Modal, Progress, Radio, Select, Table, Tag } from 'antd'
import type { TableColumnsType } from 'antd'
import { api } from '@/services/api'
import { usePolling } from '@/hooks/usePolling'

interface SyncRunVM {
  id: string
  mode: string
  status: string
  total: number
  done: number
  succeeded: number
  failed: number
  ambiguous: number
  skipped: number
  cancelled: number
  error: string | null
  startedAt: number
  finishedAt: number | null
}
interface Candidate {
  title: string
  foreignName: string | null
  year: number | null
  type: string
  overview: string | null
}
interface SyncItemVM {
  runId: string
  key: string
  label: string
  kind: string | null
  stage: string
  status: string
  candidates: Candidate[]
  error: string | null
  attempts: number
  updatedAt: number
}
interface PendingChoice {
  key: string
  label: string
  localTitle: string | null
  candidates: Candidate[]
}
interface SyncStateVM {
  active: SyncRunVM | null
  latest: SyncRunVM | null
  pendingChoices: PendingChoice[]
  runs: SyncRunVM[]
}
interface ItemsBlock {
  items: SyncItemVM[]
  total: number
}

const RUN_STATUS_LABEL: Record<string, string> = {
  running: '运行中',
  succeeded: '已完成',
  cancelled: '已取消',
  failed: '失败',
  interrupted: '已中断',
}
const ITEM_STATUS_LABEL: Record<string, string> = {
  pending: '待处理',
  classifying: '分类中',
  classified: '已分类',
  querying: '查询中',
  choosing: '二次查询中',
  success: '成功',
  failed: '失败',
  ambiguous: '待选择',
  skipped: '已跳过',
  cancelled: '已取消',
}
const STAGE_LABEL: Record<string, string> = { classify: '分类', detail: '详情', done: '完成' }
const KIND_LABEL: Record<string, string> = {
  movie: '电影',
  tvseries: '剧集',
  shortVideo: '短视频',
  music: '音乐',
  audiobook: '有声书',
  episode: '单集',
  unknown: '未知',
}
const ERROR_TEXT: Record<string, string> = {
  E_DEEPSEEK_UNAUTHORIZED: 'DeepSeek API Key 无效或无权限，已停止本轮',
  E_SHARD_BUILD_FAILED: '分片重建失败，已写入的 IP 数据保留',
  E_INTERRUPTED: '上次运行被中断，已恢复',
  E_REQUEST_LIMIT: '达到本轮请求上限，已停止',
  E_STILL_AMBIGUOUS: '二次查询仍返回多个候选',
  E_NOT_FOUND: '未找到匹配信息',
}

export default function IpSync() {
  const navigate = useNavigate()
  const aliveRef = useRef(true)
  const dismissedRef = useRef<Set<string>>(new Set())
  const choiceRef = useRef<{ pending: PendingChoice; index: number } | null>(null)
  const [state, setState] = useState<SyncStateVM>({ active: null, latest: null, pendingChoices: [], runs: [] })
  const [error, setError] = useState('')
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null)
  const [items, setItems] = useState<SyncItemVM[]>([])
  const [choice, setChoice] = useState<{ pending: PendingChoice; index: number } | null>(null)
  const [busy, setBusy] = useState(false)
  choiceRef.current = choice

  const refreshState = useCallback(async () => {
    try {
      const res = await api('/api/library/deepseek-sync/state')
      if (!aliveRef.current) return
      if (!res.ok) {
        setError('同步状态加载失败，请稍后重试')
        return
      }
      const body = (await res.json()) as SyncStateVM
      if (!aliveRef.current) return
      setError('')
      setState(body)
      const nextRun = body.active?.id ?? body.latest?.id ?? null
      setSelectedRunId((prev) => (prev !== null && body.runs.some((r) => r.id === prev) ? prev : nextRun))
      const nextToAsk = body.pendingChoices.find((p) => !dismissedRef.current.has(p.key))
      if (nextToAsk && choiceRef.current === null) setChoice({ pending: nextToAsk, index: 0 })
    } catch {
      if (aliveRef.current) setError('同步状态加载失败，请稍后重试')
    }
  }, [])

  const refreshItems = useCallback(async (runId: string) => {
    try {
      const res = await api(`/api/library/deepseek-sync/items?runId=${encodeURIComponent(runId)}&pageSize=200`)
      if (!aliveRef.current || !res.ok) return
      const body = (await res.json()) as ItemsBlock
      if (!aliveRef.current) return
      setItems(Array.isArray(body.items) ? body.items : [])
    } catch {
      // 明细加载失败保留旧列表，下次刷新再试
    }
  }, [])

  useEffect(() => {
    aliveRef.current = true
    void refreshState()
    const onFocus = () => {
      void refreshState()
    }
    window.addEventListener('focus', onFocus)
    return () => {
      aliveRef.current = false
      window.removeEventListener('focus', onFocus)
    }
  }, [refreshState])

  useEffect(() => {
    if (selectedRunId !== null) void refreshItems(selectedRunId)
    else setItems([])
  }, [selectedRunId, refreshItems, state.latest?.done, state.latest?.status, state.latest?.id])

  const polling = state.active?.status === 'running'
  usePolling(
    async () => {
      await refreshState()
    },
    2000,
    polling,
  )

  const latest = state.latest
  const percent = latest && latest.total > 0 ? Math.round((latest.done / latest.total) * 100) : 0

  async function handleCancel() {
    const runId = state.active?.id
    if (!runId) return
    try {
      const res = await api(`/api/library/deepseek-sync/${encodeURIComponent(runId)}/cancel`, { method: 'POST', body: '{}' })
      if (!res.ok) setError('取消失败，任务可能已结束')
    } catch {
      setError('取消失败，任务可能已结束')
    }
    await refreshState()
  }

  async function handleRetry() {
    const runId = state.latest?.id
    if (!runId) return
    try {
      const res = await api(`/api/library/deepseek-sync/${encodeURIComponent(runId)}/retry`, { method: 'POST', body: '{}' })
      const body = (await res.json().catch(() => ({}))) as { runId?: string | null; count?: number; message?: string }
      if (!res.ok) {
        setError(body.message ?? '重试失败')
        await refreshState()
        return
      }
      if (body.runId === null || body.runId === undefined) setError('没有可重试的对象')
      else setSelectedRunId(body.runId)
    } catch {
      setError('重试失败')
    }
    await refreshState()
  }

  async function handleConfirmChoice() {
    if (choice === null) return
    const candidate = choice.pending.candidates[choice.index]
    if (!candidate) return
    setBusy(true)
    try {
      const res = await api('/api/library/deepseek-sync/choose', {
        method: 'POST',
        body: JSON.stringify({ key: choice.pending.key, candidate }),
      })
      const body = (await res.json().catch(() => ({}))) as { message?: string }
      if (!res.ok) {
        setError(body.message ?? '选择失败，请重试')
        return
      }
      setChoice(null)
    } catch {
      setError('选择失败，请重试')
    } finally {
      setBusy(false)
      await refreshState()
    }
  }

  function dismissChoice() {
    if (choice !== null) dismissedRef.current.add(choice.pending.key)
    setChoice(null)
  }

  const columns: TableColumnsType<SyncItemVM> = [
    { title: '名称', dataIndex: 'label', key: 'label', ellipsis: true },
    {
      title: '类型',
      dataIndex: 'kind',
      key: 'kind',
      width: 100,
      render: (value: string | null) => KIND_LABEL[value ?? ''] ?? (value ?? '—'),
    },
    { title: '阶段', dataIndex: 'stage', key: 'stage', width: 80, render: (value: string) => STAGE_LABEL[value] ?? value },
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      width: 120,
      render: (value: string) => <Tag data-testid={`ip-sync.item-status.${value}`}>{ITEM_STATUS_LABEL[value] ?? value}</Tag>,
    },
    {
      title: '错误',
      dataIndex: 'error',
      key: 'error',
      width: 240,
      render: (value: string | null) => (value ? ERROR_TEXT[value] ?? value : '—'),
    },
  ]

  return (
    <div data-testid="page.ip-sync" style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
      <div className="main" data-testid="ip-sync.main">
        <header className="topbar">
          <div>
            <h1>IP 同步</h1>
            <div className="meta">用 DeepSeek 批量补全或覆盖 IP 信息</div>
          </div>
          <div className="top-actions">
            <Button autoInsertSpace={false} data-testid="ip-sync.back" onClick={() => navigate('/library')}>
              返回资源
            </Button>
          </div>
        </header>

        <div className="scroll">
          {error !== '' ? (
            <Alert type="error" showIcon message={error} data-testid="ip-sync.error" style={{ marginBottom: 12 }} />
          ) : null}

          <Card className="panel" data-testid="ip-sync.run" style={{ marginBottom: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              <Select
                data-testid="ip-sync.runs"
                style={{ minWidth: 280 }}
                placeholder="同步记录"
                value={selectedRunId ?? undefined}
                onChange={(value: string) => setSelectedRunId(value)}
                options={state.runs.map((run) => ({
                  value: run.id,
                  label: `${new Date(run.startedAt).toLocaleString()} · ${run.mode === 'full' ? '全量' : '增量'} · ${RUN_STATUS_LABEL[run.status] ?? run.status}`,
                }))}
              />
              {latest ? <Tag data-testid="ip-sync.run-status">{RUN_STATUS_LABEL[latest.status] ?? latest.status}</Tag> : null}
              <span className="grow" />
              <Button
                autoInsertSpace={false}
                danger
                data-testid="ip-sync.cancel"
                disabled={state.active === null}
                onClick={() => void handleCancel()}
              >
                取消本轮
              </Button>
              <Button
                autoInsertSpace={false}
                data-testid="ip-sync.retry"
                disabled={state.active !== null || latest === null}
                onClick={() => void handleRetry()}
              >
                重试未完成项
              </Button>
            </div>
            {latest ? (
              <div data-testid="ip-sync.progress" style={{ marginTop: 12 }}>
                <Progress percent={percent} status={latest.status === 'failed' ? 'exception' : undefined} />
                <div className="meta">
                  已完成 {latest.done}/{latest.total} · 成功 {latest.succeeded} · 失败 {latest.failed} · 待选择 {latest.ambiguous} · 跳过 {latest.skipped} · 取消 {latest.cancelled}
                  {latest.error ? ` · 错误：${ERROR_TEXT[latest.error] ?? latest.error}` : ''}
                </div>
              </div>
            ) : (
              <Empty image={false} description="还没有同步记录，去资源页发起增量同步或重新同步" />
            )}
          </Card>

          <Card
            className="panel"
            data-testid="ip-sync.pending"
            style={{ marginBottom: 12, display: state.pendingChoices.length > 0 ? undefined : 'none' }}
          >
            <h3>待选择（{state.pendingChoices.length}）</h3>
            {state.pendingChoices.map((pending) => (
              <div className="mrow" key={pending.key} data-testid="ip-sync.pending-item">
                <span>{pending.label}</span>
                {pending.localTitle ? <span className="meta">本地：{pending.localTitle}</span> : null}
                <Button size="small" autoInsertSpace={false} onClick={() => setChoice({ pending, index: 0 })}>
                  选择
                </Button>
              </div>
            ))}
          </Card>

          <Card className="panel" data-testid="ip-sync.items">
            <Table<SyncItemVM>
              rowKey="key"
              size="small"
              columns={columns}
              dataSource={items}
              pagination={false}
              locale={{ emptyText: '暂无同步明细' }}
            />
          </Card>
        </div>

        <Modal
          open={choice !== null}
          title={choice ? `选择要同步的 IP：${choice.pending.label}` : '选择'}
          data-testid="ip-sync.choice-modal"
          okText="确认并再次查询"
          cancelText="关闭"
          confirmLoading={busy}
          okButtonProps={{ 'data-testid': 'ip-sync.choice-confirm' } as Record<string, unknown>}
          onOk={() => void handleConfirmChoice()}
          onCancel={dismissChoice}
        >
          {choice ? (
            <Radio.Group
              value={choice.index}
              onChange={(event) => setChoice({ pending: choice.pending, index: Number(event.target.value) })}
              style={{ display: 'flex', flexDirection: 'column', gap: 8 }}
            >
              {choice.pending.candidates.map((candidate, index) => (
                <Radio key={`${candidate.title}-${index}`} value={index}>
                  <b>{candidate.title}</b>
                  {candidate.year ? ` (${candidate.year})` : ''} · {KIND_LABEL[candidate.type] ?? candidate.type}
                  {candidate.foreignName ? ` · ${candidate.foreignName}` : ''}
                  {candidate.overview ? <div className="meta">{candidate.overview}</div> : null}
                </Radio>
              ))}
            </Radio.Group>
          ) : null}
        </Modal>
      </div>
    </div>
  )
}
```

- [ ] **Step 9: 运行测试**

Run: `cd d:\Seed\video-keeper\apps\pc\web; pnpm vitest run src/pages/ip-sync/ip-sync.test.tsx`
Expected: PASS（如 `Radio` 的 name 定位不到，改用 `screen.getByText('九门B').closest('label')` 上的 `input` 触发 click）

- [ ] **Step 10: Commit**

```powershell
cd d:\Seed\video-keeper; git add apps/pc/web/.umirc.ts apps/pc/web/src/layouts/menu.ts apps/pc/web/src/layouts/app-shell.tsx apps/pc/web/src/layouts/app-shell.test.tsx apps/pc/web/src/routes-config.test.ts apps/pc/web/src/pages/overview/index.tsx apps/pc/web/src/pages/overview/overview.test.tsx apps/pc/web/src/pages/ip-sync; git commit -m "feat(pc-web): 新增 IP 同步中心页，抓取入口退役并改跳 /ip-sync"
```

#### 11.3 资源页入口与原著行

- [ ] **Step 11: 改 `pages/library/index.tsx`**

1. `IpDetail` 类型（文件顶部 `interface IpDetail`）增：

```ts
  origin?: { title?: string; year?: number | null; authors?: string[] } | null
```

2. 状态区（与 `rebuilding` 等并列）增：

```ts
  const [deepseekConfigured, setDeepseekConfigured] = useState(false)
  const [syncBusy, setSyncBusy] = useState<'incremental' | 'full' | null>(null)
```

3. 在 `handleRebuild` 之后插入：

```ts
  const refreshDeepSeekStatus = useCallback(async () => {
    try {
      const res = await api('/api/settings/deepseek')
      if (!aliveRef.current || !res.ok) return
      const body = (await res.json().catch(() => ({}))) as { configured?: boolean }
      if (aliveRef.current) setDeepseekConfigured(body.configured === true)
    } catch {
      // 状态读取失败保持禁用，不影响页面
    }
  }, [])

  useEffect(() => {
    void refreshDeepSeekStatus()
    const onFocus = () => {
      void refreshDeepSeekStatus()
    }
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [refreshDeepSeekStatus])

  async function handleStartIncrementalSync() {
    if (syncBusy !== null) return
    if (!deepseekConfigured) {
      await alertDialog('尚未配置 DeepSeek', '请先到「设置」页配置 DeepSeek API Key 再同步。')
      return
    }
    setSyncBusy('incremental')
    try {
      const res = await api('/api/library/deepseek-sync/start', {
        method: 'POST',
        body: JSON.stringify({ mode: 'incremental' }),
      })
      const body = (await res.json().catch(() => ({}))) as { error?: string; message?: string }
      if (!res.ok) {
        if (body.error === 'not_configured') setDeepseekConfigured(false)
        if (body.error === 'E_SYNC_RUNNING') {
          showToast('已有同步任务在运行')
          navigate('/ip-sync')
          return
        }
        await alertDialog('无法开始同步', body.message ?? '同步没有开始，请稍后重试。')
        return
      }
      navigate('/ip-sync')
    } catch {
      await alertDialog('无法开始同步', '同步没有开始，请稍后重试。')
    } finally {
      setSyncBusy(null)
    }
  }

  async function handleStartFullSync() {
    if (syncBusy !== null) return
    if (!deepseekConfigured) {
      await alertDialog('尚未配置 DeepSeek', '请先到「设置」页配置 DeepSeek API Key 再同步。')
      return
    }
    setSyncBusy('full')
    try {
      const previewRes = await api('/api/library/deepseek-sync/preview', {
        method: 'POST',
        body: JSON.stringify({ mode: 'full' }),
      })
      const preview = (await previewRes.json().catch(() => ({}))) as {
        message?: string
        objects?: number
        roots?: number
        episodes?: number
        unboundFiles?: number
        estimatedBatches?: { classify: number; detail: number }
        estimatedTokens?: { min: number; max: number }
      }
      if (!previewRes.ok) {
        await alertDialog('无法预览同步范围', preview.message ?? '预览失败，请稍后重试。')
        return
      }
      const batches = preview.estimatedBatches
      const tokens = preview.estimatedTokens
      const ok = await confirmDialog({
        title: '重新同步所有 IP 信息',
        message:
          `将重新向 DeepSeek 查询并覆盖现有 IP 信息。\n` +
          `对象 ${preview.objects ?? 0} 个（作品 ${preview.roots ?? 0} · 单集 ${preview.episodes ?? 0}），其中未绑定文件 ${preview.unboundFiles ?? 0} 个。\n` +
          `预计请求 ${(batches?.classify ?? 0) + (batches?.detail ?? 0)} 批（分类 ${batches?.classify ?? 0} · 详情 ${batches?.detail ?? 0}），token 量级约 ${tokens?.min ?? 0}~${tokens?.max ?? 0}。\n` +
          '耗时可能较长且会消耗 token，确认继续？',
        okText: '确认重新同步',
      })
      if (!ok) return
      const res = await api('/api/library/deepseek-sync/start', {
        method: 'POST',
        body: JSON.stringify({ mode: 'full' }),
      })
      const body = (await res.json().catch(() => ({}))) as { error?: string; message?: string }
      if (!res.ok) {
        if (body.error === 'not_configured') setDeepseekConfigured(false)
        if (body.error === 'E_SYNC_RUNNING') {
          showToast('已有同步任务在运行')
          navigate('/ip-sync')
          return
        }
        await alertDialog('无法开始同步', body.message ?? '同步没有开始，请稍后重试。')
        return
      }
      navigate('/ip-sync')
    } catch {
      await alertDialog('无法开始同步', '同步没有开始，请稍后重试。')
    } finally {
      setSyncBusy(null)
    }
  }
```

4. 顶部操作区在 `data-testid="library.rebuild"` 的按钮之后、添加文件按钮之前插入：

```tsx
            <Button
              autoInsertSpace={false}
              data-testid="library.deepseek-incremental"
              disabled={!deepseekConfigured || syncBusy !== null}
              title={deepseekConfigured ? '只同步未成功或需重试的 IP 信息' : '请先在设置页配置 DeepSeek API Key'}
              onClick={() => void handleStartIncrementalSync()}
            >
              {syncBusy === 'incremental' ? '同步中…' : '增量同步所有IP信息'}
            </Button>
            <Button
              autoInsertSpace={false}
              data-testid="library.deepseek-full"
              disabled={!deepseekConfigured || syncBusy !== null}
              title={deepseekConfigured ? '重新查询并覆盖所有 IP 信息' : '请先在设置页配置 DeepSeek API Key'}
              onClick={() => void handleStartFullSync()}
            >
              {syncBusy === 'full' ? '同步中…' : '重新同步所有IP信息'}
            </Button>
```

5. `showOrigin` 与区块（`const showActions = ...` 之后加）：

```ts
  const showOrigin = drawerMode === 'ip' && ipDetail?.origin != null
```

在 JSX 里 `data-testid="library.sec-works"` 所在的 `<div className="dsec" ...>` 之前插入：

```tsx
            <div className="dsec" data-testid="library.sec-origin" hidden={!showOrigin}>
              <h4>原著</h4>
              <div data-testid="library.drawer-origin">
                {drawerMode === 'ip' && ipDetail?.origin ? (
                  <>
                    <div className="name">
                      {asString(ipDetail.origin.title)}
                      {ipDetail.origin.year ? ` (${ipDetail.origin.year})` : ''}
                    </div>
                    <div className="meta">{(ipDetail.origin.authors ?? []).join(' / ')}</div>
                  </>
                ) : (
                  <p className="meta">暂无原著信息</p>
                )}
              </div>
            </div>
```

- [ ] **Step 12: 追加 `library.test.tsx` 用例**

在文件末尾追加：

```tsx
describe('DeepSeek 同步入口与原著行', () => {
  it('未配置时两个同步按钮禁用；配置后点增量 → POST start 并跳 /ip-sync', async () => {
    const fetchMock = stubFetch((url, init) => {
      if (url.includes('/api/config/resource-root')) return jsonResponse({ ok: true })
      if (url.includes('/api/config')) return jsonResponse({ resourceRoot: 'D:/media' })
      if (url.includes('/api/settings/deepseek')) return jsonResponse({ configured: true })
      if (url.includes('/api/library/summary')) return jsonResponse({ usedBytes: 1, reclaimableBytes: 0, ipCount: 0, fileCount: 0 })
      if (url.includes('/api/library/deepseek-sync/start')) return jsonResponse({ ok: true, runId: 'run_1' })
      if (url.includes('/api/library/files') || url.includes('/api/library/ips')) return jsonResponse({ items: [], total: 0, counts: {} })
      return jsonResponse({ items: [], counts: {} })
    })
    window.location.hash = ''
    render(
      <AntdApp>
        <MemoryRouter initialEntries={['/library']}>
          <Routes>
            <Route path="/library" element={<Library />} />
            <Route path="/ip-sync" element={<div data-testid="ip-sync.stub">IP 同步页</div>} />
          </Routes>
        </MemoryRouter>
      </AntdApp>,
    )
    await waitFor(() => expect(screen.getByTestId('library.deepseek-incremental')).not.toBeDisabled())
    expect(screen.getByTestId('library.deepseek-full')).not.toBeDisabled()
    fireEvent.click(screen.getByTestId('library.deepseek-incremental'))
    await waitFor(() => expect(screen.getByTestId('ip-sync.stub')).toBeInTheDocument())
    const call = callsTo(fetchMock, '/api/library/deepseek-sync/start')[0]
    expect(JSON.parse(String((call as [RequestInfo, RequestInit])[1]?.body))).toEqual({ mode: 'incremental' })
  })

  it('未配置时按钮禁用', async () => {
    stubFetch((url) => {
      if (url.includes('/api/settings/deepseek')) return jsonResponse({ configured: false })
      if (url.includes('/api/config')) return jsonResponse({ resourceRoot: 'D:/media' })
      return jsonResponse({ items: [], total: 0, counts: {} })
    })
    renderAt('/library')
    await waitFor(() => expect(screen.getByTestId('library.deepseek-incremental')).toBeDisabled())
    expect(screen.getByTestId('library.deepseek-full')).toBeDisabled()
  })

  it('全量先预览再二次确认，确认后 POST start { mode: full }', async () => {
    const fetchMock = stubFetch((url) => {
      if (url.includes('/api/settings/deepseek')) return jsonResponse({ configured: true })
      if (url.includes('/api/config')) return jsonResponse({ resourceRoot: 'D:/media' })
      if (url.includes('/api/library/summary')) return jsonResponse({ usedBytes: 1, reclaimableBytes: 0, ipCount: 0, fileCount: 0 })
      if (url.includes('/api/library/deepseek-sync/preview')) {
        return jsonResponse({
          mode: 'full',
          roots: 3,
          episodes: 4,
          unboundFiles: 2,
          objects: 7,
          byKind: {},
          estimatedBatches: { classify: 1, detail: 2 },
          estimatedTokens: { min: 5800, max: 10500 },
        })
      }
      if (url.includes('/api/library/deepseek-sync/start')) return jsonResponse({ ok: true, runId: 'run_2' })
      return jsonResponse({ items: [], total: 0, counts: {} })
    })
    renderAt('/library')
    await waitFor(() => expect(screen.getByTestId('library.deepseek-full')).not.toBeDisabled())
    fireEvent.click(screen.getByTestId('library.deepseek-full'))
    expect(await screen.findByText('重新同步所有 IP 信息')).toBeInTheDocument()
    await waitFor(() =>
      expect(screen.getByText(/对象 7 个（作品 3 · 单集 4），其中未绑定文件 2 个/)).toBeInTheDocument(),
    )
    expect(screen.getByText(/预计请求 3 批（分类 1 · 详情 2），token 量级约 5800~10500/)).toBeInTheDocument()
    expect(callsTo(fetchMock, '/api/library/deepseek-sync/start')).toHaveLength(0)
    fireEvent.click(screen.getByRole('button', { name: '确认重新同步' }))
    await waitFor(() => expect(callsTo(fetchMock, '/api/library/deepseek-sync/start')).toHaveLength(1))
    const call = callsTo(fetchMock, '/api/library/deepseek-sync/start')[0]
    expect(JSON.parse(String((call as [RequestInfo, RequestInit])[1]?.body))).toEqual({ mode: 'full' })
  })

  it('IP 抽屉：带原著渲染标题/作者，无原著隐藏原著区', async () => {
    const ips = [
      { id: 'ip1', kind: 'movie', title: '九门', year: 2026, updated_at: 1 },
      { id: 'ip2', kind: 'movie', title: '无原著', year: 2025, updated_at: 1 },
    ]
    stubFetch((url) => {
      if (url.includes('/api/config')) return jsonResponse({ resourceRoot: 'D:/media' })
      if (url.includes('/api/settings/deepseek')) return jsonResponse({ configured: false })
      if (url.includes('/api/library/summary')) return jsonResponse({ usedBytes: 1, reclaimableBytes: 0, ipCount: 2, fileCount: 2 })
      if (url.includes('/api/library/ips')) return jsonResponse({ items: ips, total: 2, counts: { all: 2 } })
      if (url.includes('/api/library/ip/ip1')) {
        return jsonResponse({
          ip: { id: 'ip1', kind: 'movie', title: '九门', year: 2026, foreignName: null, overview: null, poster: null, airDate: null },
          origin: { id: 'o1', title: '九门原著', year: 2010, authors: ['作者甲'] },
          materials: [],
          credits: [],
        })
      }
      if (url.includes('/api/library/ip/ip2')) {
        return jsonResponse({
          ip: { id: 'ip2', kind: 'movie', title: '无原著', year: 2025, foreignName: null, overview: null, poster: null, airDate: null },
          origin: null,
          materials: [],
          credits: [],
        })
      }
      return jsonResponse({ items: [], total: 0, counts: {} })
    })
    renderAt('/library')
    const open = await waitFor(() => {
      const el = document.querySelector('[data-open-ip="ip1"]') as HTMLElement | null
      expect(el).not.toBeNull()
      return el as HTMLElement
    })
    fireEvent.click(open)
    await waitFor(() => expect(screen.getByTestId('library.drawer-origin')).toHaveTextContent('九门原著'))
    expect(screen.getByTestId('library.drawer-origin')).toHaveTextContent('作者甲')
    expect(screen.getByTestId('library.sec-origin')).not.toHaveAttribute('hidden')

    fireEvent.click(document.querySelector('[data-open-ip="ip2"]') as HTMLElement)
    await waitFor(() => expect(screen.getByTestId('library.sec-origin')).toHaveAttribute('hidden'))
  })
})
```

- [ ] **Step 13: 运行前端全部测试**

Run: `cd d:\Seed\video-keeper\apps\pc\web; pnpm vitest run`
Expected: PASS（既有 parity / 路由 / 壳层断言已按上文同步）

- [ ] **Step 14: Commit**

```powershell
cd d:\Seed\video-keeper; git add apps/pc/web/src/pages/library/index.tsx apps/pc/web/src/pages/library/library.test.tsx; git commit -m "feat(pc-web): 资源页增量/全量同步入口、二次确认与原著展示"
```

---

### Task 12: 全量门禁与交付验收

**Files:** 无新增（只跑检查与修残留）

- [ ] **Step 1: 后端类型检查与全部单测**

Run: `cd d:\Seed\video-keeper\apps\pc; pnpm typecheck; node --test test/*.test.ts`
Expected: 全绿（若既有 `db-library` / `shards` / `library-routes` 断言因 v5 或详情形状变化，按 Task 1 / Task 7 的说明同步）

- [ ] **Step 2: 前端类型检查与测试**

Run: `cd d:\Seed\video-keeper\apps\pc\web; pnpm typecheck; pnpm vitest run`
Expected: 全绿

- [ ] **Step 3: 仓级门禁**

Run: `cd d:\Seed\video-keeper; pnpm check`
Expected: 全绿（`lint` + typecheck + 单测 + 文档树/规则检查等）

- [ ] **Step 4: 逐条对照设计文档 §14 验收清单**

- §14.1 夹具矩阵：行写入/覆盖重放/空值保留、分类缓存、增量过滤、ambiguous 复用与 choose、截断拆半、401、取消与退避、崩溃恢复、分片投影、原著详情与抽屉。
- §14.2 错误码矩阵：`not_configured`、`E_INVALID_MODE`、`E_SYNC_RUNNING`、`E_AMBIGUOUS_NOT_FOUND`、`E_CANDIDATE_INVALID`、`E_CHOOSE_IN_PROGRESS`、`E_RUN_NOT_FOUND`、`E_RUN_NOT_RUNNING`、`E_BATCH_FAILED`、`E_BATCH_INVALID`、`E_STILL_AMBIGUOUS`、`E_NOT_FOUND`、`E_DEEPSEEK_UNAUTHORIZED`、`E_REQUEST_LIMIT`、`E_SHARD_BUILD_FAILED`、`E_INTERRUPTED`、`E_WRITE_FAILED` 均在代码与测试中出现。
- §14.3 前端清单：资源页两按钮与确认弹窗、`/ip-sync` 页、侧栏与路由、概览入口替换、抽屉原著行。
- §14.4 手工验收（可选）：配置 Key → 拖入一个视频与字幕 → 资源页点「增量同步所有IP信息」→ 跳 `/ip-sync` 看进度与明细 → 有候选时弹窗选择 → 结束后资源页出现正规名称、导演/演员/标签/原著 → 再点增量无请求 → 点全量出现二次确认与估算。

- [ ] **Step 5: Commit（若上一步有修）**

```powershell
cd d:\Seed\video-keeper; git add -A apps/pc; git commit -m "test(pc): 同步功能回归与门禁修复"
```

