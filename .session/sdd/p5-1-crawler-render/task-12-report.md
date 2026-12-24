# Task 12 报告：合并闭环用例（P5.1 / B3）

- 仓库：`d:\Seed\video-keeper`，分支 `master`，基线 HEAD `bb1863d`
- 提交：`378980f test(p5.1): 合并闭环用例（title/year 与 dataVersion）`
- 只改测试，未动业务源码

## 实现了什么

`apps/pc/test/crawler-confirm.test.ts` 追加（保留 Task 11 的 TC-B3-03 用例不动）：

- `makeLibrary()`：`mkdtempSync` 临时根 + `media/{video,audio,subtitles}` 目录 + `ensureDatabases(root)`；
  预置一行 `library_ip`（`id='ip-1'`, `kind='video'`, `content_type='movie'`, `title='旧标题'`, `year=2000`, `shard='local'`）
  与 `library_meta('dataVersion:library','3')`（未撞主键，实测通过，无需 `INSERT OR REPLACE`）。
- `versionOf(db)`：读 `dataVersion:library` 转数字。
- `test('P5.1 TC-B3-04 merge updates title and bumps version')`：确认项合并后断言
  `outcome.ok === true`、`title === '肖申克的救赎'`（消息字符串逐字保留）、`year === 1994`、
  `kind === 'video'`、`shard === 'local'`（其余列不变）、`dataVersion` 恰好 `before + 1`；
  再用同内容二次合并，断言 `ok` 仍 true 且 `dataVersion` 不再涨（`buildShards` 按 `shardHash:library` 短路）。
- `test('P5.1 TC-B3-04 merge target missing reverts')`：`ipId='ip-missing'` 时
  `outcome.ok === false`（消息字符串逐字保留）、`outcome.reverted` 深等于 `['r9']`、`dataVersion` 不变（回滚）。
- `finally { db.close() }`；临时目录不清理，与 `apps/pc/test/crawler-merge.test.ts:17-24` 等仓内既有做法一致。

## 判别力证据（临时改 → 红 → 复原 → 绿）

实现本已存在，Step 2 的「造红」按判别力验证执行。

1. 追加用例后首跑：`cd apps\pc; node --test test/crawler-confirm.test.ts; $LASTEXITCODE`

```
✔ P5.1 TC-B3-03 pending row shows actors (0.6964ms)
✔ P5.1 TC-B3-04 merge updates title and bumps version (134.6352ms)
✔ P5.1 TC-B3-04 merge target missing reverts (122.2135ms)
ℹ tests 3
ℹ pass 3
ℹ fail 0
0
```

2. 临时把第一处 `items[0].matchStatus` 改为 `'pending'`，重跑：

```
✖ P5.1 TC-B3-04 merge updates title and bumps version (122.4572ms)
AssertionError [ERR_ASSERTION]: merge updates title and bumps version

'旧标题' !== '肖申克的救赎'

    at TestContext.<anonymous> (file:///D:/Seed/video-keeper/apps/pc/test/crawler-confirm.test.ts:48:12)
  actual: '旧标题'
  expected: '肖申克的救赎'
1
```

   （`title` 仍 `旧标题` → 用例确实依赖 `matchStatus === 'confirmed'` 分支。）

3. 为同时取到「`dataVersion:library` 不动」的实证，在 pending 状态下临时把
   `assert.equal(versionOf(db), before + 1)` 提到 title 断言之前，重跑：

```
✖ P5.1 TC-B3-04 merge updates title and bumps version (128.934ms)
AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:

3 !== 4

    at TestContext.<anonymous> (file:///D:/Seed/video-keeper/apps/pc/test/crawler-confirm.test.ts:47:12)
  actual: 3
  expected: 4
1
```

   （`3 !== 4` → 未应用任何项时 `dataVersion` 停在 3，未前移。）

4. 复原（`matchStatus` 回 `'confirmed'`，删掉临时插入的版本断言，保留原位置断言），重跑：

```
✔ P5.1 TC-B3-03 pending row shows actors (0.7693ms)
✔ P5.1 TC-B3-04 merge updates title and bumps version (134.9759ms)
✔ P5.1 TC-B3-04 merge target missing reverts (119.8722ms)
ℹ tests 3
ℹ pass 3
ℹ fail 0
0
```

临时改动未提交；`git diff` 复核后的提交内容与最终绿态一致。

## 验证命令与结果

| 命令 | 末行 |
| --- | --- |
| `cd apps\pc; node --test test/crawler-confirm.test.ts; $LASTEXITCODE` | `0`（`# fail 0`，tests 3 / pass 3） |
| `cd apps\pc; node --test; $LASTEXITCODE` | `0`（tests 213 / pass 213 / fail 0；基线 211，+2 为本任务新增） |
| `cd apps\pc; npx tsc --noEmit; $LASTEXITCODE` | `0` |

## 改动文件

- `apps/pc/test/crawler-confirm.test.ts`（+60 −1，仅此一个文件进入提交）
- 未暂存、未改动：`apps/pc/src/main/db/migrate.ts`、`apps/pc/test/crawler-pages.test.ts`、
  `apps/pc/test/db-repair.test.ts`、`apps/pc/test/crawler-supervisor.test.ts`、`.session/`、`docs/prds/` 下的新目录

## 自审发现

- 用例断言的是数据库真实状态（重新 `SELECT` 出的行与 `library_meta`），不是自拼字符串。
- 无多余 fixture：只预置 1 行 IP + 1 个 meta 键；未引 `scanAll`/`bindAll`（合并路径不需要文件表）。
- 测试输出干净：无警告噪音（只有 git 的 `LF will be replaced by CRLF` 属仓级换行提示，非测试输出）。
- 局部变量 `root` 与文件顶层 `root`（TC-B3-03 读源码用）同名遮蔽；两个新用例不调用 `read`，
  闭包捕获模块级绑定不受影响，行为正确。为使 diff 与 brief 的 Step 1 代码保持一致而保留原名。
- `dataVersion:library` 插入未撞主键（`ensureDatabases(root)` 只 seed `schemaVersion`），无需 `INSERT OR REPLACE`。
- 临时目录未 `rmSync` 清理，与 `crawler-merge.test.ts`、`db-library.test.ts` 等同目录既有用例一致。

## 顾虑

- 无功能性顾虑。两点可留意：
  1. 第二用例只覆盖「目标不存在」这一失败分支；`shard_failed`（`opts.write` 抛错）回滚已被
     `apps/pc/test/crawler-merge.test.ts:109` 覆盖，本任务按 S-26 未重复。
  2. 用例断言 `shard === 'local'` 依赖 fixture 自设的字面值；若将来 `library_ip.shard` 语义变化
     （例如改为按设备/分桶派生），该断言需随之调整，但不影响闭环结论。
