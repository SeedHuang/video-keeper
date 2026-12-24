### Task 13: 上线前人工抽检（B3）

**S**：S-27｜**TC**：TC-B3-07、TC-B3-08、TC-B3-09

**Files:**
- Create: `docs/prds/20261224123941-p5-1-crawler-render/artifacts/spike/recipe-run-series.expect.json`
- Create: `docs/prds/20261224123941-p5-1-crawler-render/artifacts/TC-B3-07-1-dryrun.png`、`TC-B3-07-2-job.png`、`TC-B3-07-3-pending.png`、`TC-B3-07-4-library.png`
- Create: `docs/prds/20261224123941-p5-1-crawler-render/artifacts/TC-B3-08-1-dryrun-series.png`、`TC-B3-08-values.txt`
- Create（命中挑战页时）: `docs/prds/20261224123941-p5-1-crawler-render/artifacts/TC-B3-09-1-blocked.png`、`TC-B3-09-blocked.txt`

**Interfaces:**
- Consumes: B0–B2 的干跑字段面板、B3 的任务/待确认/合并链路；对照基线 `docs/prds/20261224080625-p5-crawler-subtitle/artifacts/spike/recipe-run-movie.json`（电影）与 `recipe-run-series.json`（剧集原件，保留 `target: "episode"`）
- Produces: `artifacts/` 下 5 张截图 + 剧集期望基线 `recipe-run-series.expect.json`（剧集 `episodes=30`、`directors.length=2`）

- [ ] **Step 1: 建目录与剧集期望基线（抽检的「失败判据」先落盘）**

```json
// artifacts/spike/recipe-run-series.expect.json（新建；只抄关键值，不抄 spike 的 target: "episode"）
{
  "title": "九门",
  "year": 2026,
  "episodes": 30,
  "directorsLength": 2,
  "castLength": 5,
  "target": "TVSeries"
}
```

- [ ] **Step 2: 跑一遍确认失败**：`cd d:\Seed\video-keeper; Test-Path .\docs\prds\20261224123941-p5-1-crawler-render\artifacts\TC-B3-07-1-dryrun.png; Test-Path .\docs\prds\20261224123941-p5-1-crawler-render\artifacts\TC-B3-08-1-dryrun-series.png; Test-Path .\docs\prds\20261224123941-p5-1-crawler-render\artifacts\TC-B3-07-4-library.png` → 期望三行都是 `False`（截图未产 = 未执行，不算通过）。

- [ ] **Step 3: 执行人工抽检（电影 4 张 + 剧集 1 张 + 挑战页记录）**

1. 打开应用 → 抓取页 → 新建抓取 → 选已导入的豆瓣配方 → 入口填 `https://movie.douban.com/subject/1292052/`；干跑后截图存 `artifacts/TC-B3-07-1-dryrun.png`，对照值 `year=1994`、`directors` 1 条、`cast` 5 条。
2. 提交建任务，跑完截图存 `artifacts/TC-B3-07-2-job.png`，对照 `总条目 1 / 已完成 1`。
3. 切「待确认」Tab，截图存 `artifacts/TC-B3-07-3-pending.png`，行内须有「导演」标签与至少 1 位演员名。
4. 确认 → 回资源库页，截图存 `artifacts/TC-B3-07-4-library.png`，标题 `肖申克的救赎`、年份 1994，`library.db` 的 `dataVersion:library` 比合并前 +1。
5. 同一配方入口改 `https://movie.douban.com/subject/26811535/`，只干跑一次，截图存 `artifacts/TC-B3-08-1-dryrun-series.png`，把 `title`/`year`/`episodes`/`directors.length`/`cast.length`/目标类型抄进 `artifacts/TC-B3-08-values.txt`（须为 `九门`/2026/30/2/5/`TVSeries`）。
6. 若第 1 步命中挑战页：截图存 `artifacts/TC-B3-09-1-blocked.png`，把最终 URL 与文案抄进 `artifacts/TC-B3-09-blocked.txt`（URL 须以 `https://sec.` 开头），并确认 30 秒内无第 2 次尝试、列表里没多出空标题行。

- [ ] **Step 4: 跑一遍确认通过**

`cd d:\Seed\video-keeper; Test-Path .\docs\prds\20261224123941-p5-1-crawler-render\artifacts\TC-B3-07-1-dryrun.png; Test-Path .\docs\prds\20261224123941-p5-1-crawler-render\artifacts\TC-B3-07-2-job.png; Test-Path .\docs\prds\20261224123941-p5-1-crawler-render\artifacts\TC-B3-07-3-pending.png; Test-Path .\docs\prds\20261224123941-p5-1-crawler-render\artifacts\TC-B3-07-4-library.png; Test-Path .\docs\prds\20261224123941-p5-1-crawler-render\artifacts\TC-B3-08-1-dryrun-series.png` → 期望五行都是 `True`；`TC-B3-09` 未命中挑战页时在 `TC-B3-08-values.txt` 末尾写「本次抽检无挑战页，挑战页路径由 TC-B1-05 覆盖」，不得写「通过」。

- [ ] **Step 5: 提交**：`cd d:\Seed\video-keeper; git add docs/prds/20261224123941-p5-1-crawler-render/artifacts; git commit -m "docs(p5.1): 上线前抽检 5 张截图与剧集期望基线"`。


