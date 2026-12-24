### Task 12: 合并闭环用例（B3）

**S**：S-26｜**TC**：TC-B3-04

**Files:**
- Test: `apps/pc/test/crawler-confirm.test.ts`（追加）
- Modify: 无（`apps/pc/src/main/library/merge.ts:73` 的 `mergeConfirmed` 原样复用）

**Interfaces:**
- Consumes: `mergeConfirmed(db: DatabaseSync, resourceRoot: string, opts: MergeOptions): MergeOutcome`（`apps/pc/src/main/library/merge.ts:73`）；`ensureDatabases(root)`（`apps/pc/src/main/db/migrate.ts`）
- Produces: 用例证明「合并只写 `title`/`year`、`dataVersion:library` 恰好 +1、同内容二次合并不再涨」

- [ ] **Step 1: 写失败用例**（追加到 `apps/pc/test/crawler-confirm.test.ts`）

```ts
import { mkdirSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { DatabaseSync } from 'node:sqlite'
import { ensureDatabases } from '../src/main/db/migrate.ts'
import { mergeConfirmed } from '../src/main/library/merge.ts'

function makeLibrary(): { root: string; db: DatabaseSync } {
  const root = mkdtempSync(join(tmpdir(), 'keeper-confirm-'))
  for (const d of ['media/video', 'media/audio', 'media/subtitles']) mkdirSync(join(root, ...d.split('/')), { recursive: true })
  ensureDatabases(root)
  const db = new DatabaseSync(join(root, 'library.db'))
  db.prepare("INSERT INTO library_ip (id, kind, content_type, title, year, shard, updated_at) VALUES ('ip-1', 'video', 'movie', '旧标题', 2000, 'local', ?)").run(Date.now())
  db.prepare("INSERT INTO library_meta (key, value) VALUES ('dataVersion:library', '3')").run()
  return { root, db }
}

test('P5.1 TC-B3-04 merge updates title and bumps version', () => {
  const { root, db } = makeLibrary()
  try {
    const before = db.prepare("SELECT value FROM library_meta WHERE key = 'dataVersion:library'").get() as { value: string }
    const outcome = mergeConfirmed(db, root, {
      items: [{ resultId: 'r1', matchStatus: 'confirmed', ipId: 'ip-1', title: '肖申克的救赎', year: 1994 }],
    })
    assert.equal(outcome.ok, true)
    const row = db.prepare("SELECT title, year, kind FROM library_ip WHERE id = 'ip-1'").get() as { title: string; year: number; kind: string }
    assert.equal(row.title, '肖申克的救赎', 'merge updates title and bumps version')
    assert.equal(row.year, 1994)
    assert.equal(row.kind, 'video')
    const after = db.prepare("SELECT value FROM library_meta WHERE key = 'dataVersion:library'").get() as { value: string }
    assert.equal(Number(after.value), Number(before.value) + 1)
    const again = mergeConfirmed(db, root, {
      items: [{ resultId: 'r1', matchStatus: 'confirmed', ipId: 'ip-1', title: '肖申克的救赎', year: 1994 }],
    })
    const pinned = db.prepare("SELECT value FROM library_meta WHERE key = 'dataVersion:library'").get() as { value: string }
    assert.equal(again.ok, true)
    assert.equal(Number(pinned.value), Number(after.value))
  } finally {
    db.close()
  }
})

test('P5.1 TC-B3-04 merge target missing reverts', () => {
  const { root, db } = makeLibrary()
  try {
    const outcome = mergeConfirmed(db, root, {
      items: [{ resultId: 'r9', matchStatus: 'confirmed', ipId: 'ip-missing', title: '肖申克的救赎', year: 1994 }],
    })
    assert.equal(outcome.ok, false, 'merge target missing reverts')
    if (!outcome.ok) assert.deepEqual(outcome.reverted, ['r9'])
  } finally {
    db.close()
  }
})
```

- [ ] **Step 2: 跑一遍确认失败**：`cd apps\pc; node --test test/crawler-confirm.test.ts; $LASTEXITCODE` → 期望 `FAIL`（非 0）：把 Step 1 里 `items[0].matchStatus` 临时改成 `'pending'` 后重跑，`merge updates title and bumps version` 必须转红（`title` 仍是 `旧标题`、`dataVersion:library` 不动）；复原成 `'confirmed'` 后该断言才允许变绿。造红是这一步的目的，若改成 `'pending'` 仍绿说明用例无判别力。

- [ ] **Step 3: 最小实现**（无业务源码改动：把用例对齐真实表结构与 `mergeConfirmed` 入参形状）

```ts
// `library_ip` 七列照 apps/pc/src/main/db/migrations/library.ts:21 的真实结构，不另加列
db.prepare(
  "INSERT INTO library_ip (id, kind, content_type, title, year, shard, updated_at) VALUES ('ip-1', 'video', 'movie', '旧标题', 2000, 'local', ?)",
).run(Date.now())
// mergeConfirmed 入参形状照 merge.ts:8 的 MergeItem：{ resultId, matchStatus, ipId, title, year }
// 断言面只到 title / year / kind / shard 不变与 dataVersion:library 恰好 +1（S-26）
```

- [ ] **Step 4: 跑一遍确认通过**：`cd apps\pc; node --test test/crawler-confirm.test.ts; $LASTEXITCODE` → `0`，输出含 `# fail 0`。

- [ ] **Step 5: 提交**：`cd d:\Seed\video-keeper; git add apps/pc/test/crawler-confirm.test.ts; git commit -m "test(p5.1): 合并闭环用例（title/year 与 dataVersion）"`。


