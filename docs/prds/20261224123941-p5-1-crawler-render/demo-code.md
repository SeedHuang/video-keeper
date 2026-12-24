# 附录 A 参考件：配方 v2 与渲染桥契约

> **参考件，不是实现。** 本文件只归档设计阶段已验证的形状与取值，设计阶段不落实现；`apps/` 下不建同名文件，开工批次按 §4 的 B0–B4 落地。
> 上游 PRD：[index.md](index.md)。原始验证产物：`docs/prds/20261224080625-p5-crawler-subtitle/artifacts/spike/`。

## 1 配方 v2 全文（已验证：同一份配方跑通电影与剧集）

落点：用户自建/导入的配方内容；解析入口 `apps/crawler/src/recipe/schema.ts` 的 v2 分支。

```json
{
  "id": "douban-subject",
  "name": "豆瓣详情页",
  "engine": { "type": "browser", "wait": { "selector": "#info", "timeoutMs": 20000 } },
  "entry": { "detail": { "url": "{{url}}" } },
  "fields": {
    "title": {
      "from": "css",
      "selector": "#content h1",
      "transforms": ["removePattern:\\((?:19|20)\\d{2}\\)", "takeBeforeLatin"]
    },
    "originalTitle": {
      "from": "css",
      "selector": "#content h1",
      "transforms": ["removePattern:\\((?:19|20)\\d{2}\\)", "takeLatin"]
    },
    "year": { "from": "css", "selector": "#content h1", "pattern": "(?:19|20)\\d{2}", "type": "number" },
    "poster": { "from": "attr", "selector": "#mainpic img", "attr": "src" },
    "rating": { "from": "css", "selector": "strong.rating_num" },
    "genres": { "from": "css", "selector": "#info span[property=\"v:genre\"]", "list": true },
    "releaseDates": { "from": "css", "selector": "#info span[property=\"v:initialReleaseDate\"]", "list": true },
    "durationMinutes": { "from": "label", "label": "片长", "type": "minutes" },
    "episodes": { "from": "label", "label": "集数", "type": "number" },
    "firstAirDate": { "from": "label", "label": "首播" },
    "episodeMinutes": { "from": "label", "label": "单集片长", "type": "minutes" },
    "imdb": { "from": "label", "label": "IMDb" },
    "screenwriters": { "from": "label", "label": "编剧", "split": "/", "list": true },
    "countries": { "from": "label", "label": "制片国家/地区", "split": "/", "list": true },
    "languages": { "from": "label", "label": "语言", "split": "/", "list": true },
    "directors": {
      "unique": true,
      "sources": [
        { "from": "label", "label": "导演", "split": "/", "list": true },
        {
          "scopeList": true,
          "selector": ".celebrities .celebrity",
          "where": { "role": "contains:导演" },
          "value": "name"
        }
      ]
    },
    "cast": {
      "unique": true,
      "drop": "更多",
      "sources": [
        { "from": "label", "label": "主演", "split": "/", "list": true },
        {
          "scopeList": true,
          "selector": ".celebrities .celebrity",
          "where": { "role": "notContains:导演" },
          "value": "name"
        }
      ]
    },
    "characters": {
      "scopeList": true,
      "selector": ".celebrities .celebrity",
      "where": { "role": "startsWith:饰" },
      "key": "name",
      "value": { "field": "role", "transforms": ["stripPrefix:饰 ", "takeBeforeLatin"] }
    }
  },
  "normalize": { "target": "auto" }
}
```

### 1.1 字段语法清单（v2 新增部分；v1 键全部保留）

| 键 | 取值 | 语义 | 冲突规则 |
|---|---|---|---|
| `engine` | 字符串（v1）或 `{ type, wait }`（v2） | v2 的 `wait.selector` 是「渲染完成」的判据 | 两种形态都收；同一配方写两种即报 `keyPath: 'engine'` |
| `entry.detail.url` | 字符串，可含 `{{url}}` | 详情入口；任务把用户填的 URL 代入 | 与 v1 的 `list` 互斥：二者都写报 `keyPath: 'entry'` |
| `from` | `css` / `attr` / `label` | v2 新增 `attr`（取属性）与 `label`（按「片长:」这类标签取同行值）；v1 的 `type: 'attr'` + `attr` 与 v2 的 `from: 'attr'` 等价（v1 现状见 `apps/crawler/src/engine/runner.ts:146`），两种写法并存都支持 | 未知取数方式报 `keyPath: 'fields.<名>.from'`；同一字段同时写 `from: 'attr'` 与 `type: 'attr'` 不算冲突，按 `from` 生效 |
| `transforms` | 数组，形如 `removePattern:<正则>`、`takeBeforeLatin`、`takeLatin`、`stripPrefix:<前缀>` | 按数组顺序串行；只支持清单内 4 种 | 未知变换报 `keyPath: 'fields.<名>.transforms[<i>]'` |
| `pattern` | 正则字符串 | 先按 `pattern` 抓第一个匹配，再走 `transforms` | 正则不合法报 `keyPath: 'fields.<名>.pattern'` |
| `split` | 字符串（如 `/`） | 按分隔符切分为数组，配合 `list: true` | `split` 无 `list` 时按单值取首段 |
| `list` | 布尔 | `true` 时收集全部命中 | 与 `type: 'attr'` 同用报错（语义冲突） |
| `type` | `text` / `number` / `minutes` | `minutes` 把「142分钟」转 142；`number` 只保留数字 | 未知类型报 `keyPath: 'fields.<名>.type'` |
| `sources` | 数组 | 多个来源按顺序合并（前者优先） | 与顶层 `from` 同用报错 |
| `unique` | 布尔 | 合并后去重（保持首次出现顺序） | — |
| `drop` | 字符串 | 合并后剔除等于该值的项（用于「更多」） | — |
| `scopeList` | 布尔 | 表示按列表块逐项取，配合 `selector` + `where` + `key`/`value` | 缺 `selector` 报 `keyPath: 'fields.<名>.selector'` |
| `where` | `{ 字段: 操作符:值 }`，操作符 `contains` / `notContains` / `startsWith` | 过滤列表块；取「演员列表」而非正文的关键 | 未知操作符报 `keyPath: 'fields.<名>.where.<字段>'` |
| `key` / `value` | `key` 取文本做键；`value` 为 `"字段名"` 或 `{ field, transforms }` | 生成「演员 → 角色」映射 | 缺 `key` 报 `keyPath: 'fields.<名>.key'` |
| `normalize.target` | 目标类型或 `auto` | `auto`：`episodes > 0` → `TVSeries`，否则 `Movie`；显式值优先 | 未知目标报 `keyPath: 'normalize.target'` |

## 2 干跑响应形状（v2 追加部分）

落点：`POST /sources/validate` 的响应；v1 的 `ok / itemCount / samples / selectorErrors / fieldErrors / recipeErrors / draftId` 全部保留。

```json
{
  "ok": true,
  "itemCount": 1,
  "samples": [{ "title": "肖申克的救赎", "year": 1994 }],
  "selectorErrors": [],
  "fieldErrors": [],
  "recipeErrors": [],
  "draftId": "d_7f1c…",
  "fields": {
    "title": { "value": "肖申克的救赎" },
    "year": { "value": 1994 },
    "genres": { "count": 2, "sample": ["剧情", "犯罪"] },
    "episodes": { "value": null },
    "directors": { "count": 1, "sample": ["弗兰克·德拉邦特"] },
    "cast": { "count": 5, "sample": ["蒂姆·罗宾斯", "摩根·弗里曼", "鲍勃·冈顿"] },
    "characters": { "value": { "蒂姆·罗宾斯": "安迪·杜佛兰", "摩根·弗里曼": "艾利斯·波伊德·“瑞德”·瑞丁" } }
  },
  "normalized": {
    "id": "1292052",
    "title": "肖申克的救赎",
    "year": 1994,
    "characters": { "蒂姆·罗宾斯": "安迪·杜佛兰" },
    "directors": [{ "name": "弗兰克·德拉邦特", "role": "director" }],
    "cast": [{ "actor": "蒂姆·罗宾斯", "character": "安迪·杜佛兰" }]
  }
}
```

约定：

- `fields` 每个键必然出现；取到值给 `value`，列表给 `count` + `sample`（`sample` ≤ 3），没取到给 `value: null` 并在 `fieldErrors` 里补一条带 `keyPath` 的原因。
- `normalized` 是「合并进库前的预览」，只有 `title` / `year` 会被合并写入（Q-4 选 A），其余字段供页面展示与后续 PRD 使用；`crawl_result.payload_json` 存**整份** `normalized`（含 `directors` / `cast` / `characters`），V-5 的 payload 断言以此为准。
- 判定 `ok`：`itemCount > 0` 且 `selectorErrors` 与 `fieldErrors` 均为空（沿用 v1 口径）。

## 3 渲染桥契约（主进程侧，仅回环）

落点：`apps/pc/src/main/crawler/render-bridge.ts`（新建）。只有 sidecar 能调，渲染层拿不到 endpoint 与 token。

请求：

```json
POST /render
Authorization: Bearer <一次性 token>
Content-Type: application/json

{
  "url": "https://movie.douban.com/subject/1292052/",
  "wait": { "selector": "#info", "timeoutMs": 20000 },
  "script": "(() => ({ title: document.querySelector('#content h1')?.textContent }))()"
}
```

成功响应：

```json
{
  "ok": true,
  "result": { "title": "肖申克的救赎 (豆瓣)" },
  "finalUrl": "https://movie.douban.com/subject/1292052/",
  "durationMs": 5210
}
```

失败响应（业务错误一律 200，错误在 body 里，便于 sidecar 统一记账；只有鉴权失败是 HTTP 401）：

```json
{ "ok": false, "code": "E_RENDER_TIMEOUT", "message": "等待 #info 超时（20000ms）", "finalUrl": "https://…", "title": "豆瓣电影" }
```

| 错误码 | 触发条件 | sidecar 处置 |
|---|---|---|
| `E_RENDER_UNAUTHORIZED` | token 缺失/不符（HTTP 401） | 记 `auth` 类失败，不重试 |
| `E_RENDER_TIMEOUT` | `wait.selector` 在 `timeoutMs` 内未出现 | 该条结果标 `pending` 并留原因；不重试 |
| `E_RENDER_BLOCKED` | `finalUrl` 落在已知挑战域（如 `sec.`）或页面无正文 | 停止该任务并提示「站点要求人工验证」 |
| `E_RENDER_FAILED` | 导航失败、`script` 抛错、窗口崩溃 | 计入连续失败计数，达 5 次转 `paused`（沿用 `apps/crawler/src/job/scheduler.ts:10`） |

并发与超时：桥内队列长度 1；单页上限 20s；`script` 上限 64 KB；不允许 `wait.selector` 为空。

## 4 期望 `normalized` 关键值（V-6 的对照基线）

来自 `artifacts/spike/recipe-run-movie.json` 与剧集期望基线 `artifacts/spike/recipe-run-series.expect.json`（B0 另存，原件 `recipe-run-series.json` 保留 spike 原值，见 PRD §7 遗留 3），只列会被判据断言的关键字段。

| 字段 | 电影（`1292052`） | 剧集（`26811535`） |
|---|---|---|
| `title` | 肖申克的救赎 | 九门 |
| `year` | 1994 | 2026 |
| `episodes` | null | 30 |
| `durationMinutes` | 142 | 45 |
| `imdb` | tt0111161 | tt37118307 |
| `directors.length` | 1 | 2 |
| `cast.length` | 5 | 5 |
| `characters` | 5 条（演员 → 角色） | 3 条 |
| `normalize.target` | `Movie` | `TVSeries`（spike 当时记为 `episode`，见 PRD Q-7） |

## 5 落点对照（开工批次用）

| 批次 | 文件 | 动作 |
|---|---|---|
| B0 | `apps/crawler/src/recipe/schema.ts` | 加 v2 分支与字段语法，保留 v1 路径 |
| B0 | `apps/crawler/src/recipe/validate.ts` | v2 校验产出 `keyPath` + 行号；`renderRecipeYaml` 补 v2 回显（现状只写 v1 键，见 `:34`） |
| B0 | `apps/crawler/src/recipe/normalize.ts`（新建） | 新增 `targetOf(raw, explicit?)` 与 normalize 主流程 |
| B0 | `apps/crawler/test/recipe-v2.test.ts`、`normalize.test.ts` | 新建用例（含「解析 → 回显 → 再解析」等价断言） |
| B1 | `apps/pc/src/main/crawler/render-bridge.ts`、`supervisor.ts` | 新建桥（`Renderer` 可注入）+ 注入 endpoint/token |
| B1 | `apps/pc/test/render-bridge.test.ts` | 新建用例，全部注入 fake `Renderer`（`node --test` 无 Electron 运行时） |
| B2 | `apps/crawler/src/engine/browser.ts`、`engine/runner.ts`、`http/routes/validate.ts`、`http/routes/jobs.ts` | 加 browser 分支、去掉两处 415、补 `fields`/`normalized`、干跑上限改为按 `wait.timeoutMs` 取大 |
| B3 | `apps/crawler/src/job/scheduler.ts`、`http/routes/jobs.ts`、`http/routes/results.ts` | 详情任务分支（1 URL = 1 条）、payload 全量、`toResultVM` 补 `directors`/`cast`；待确认列显示导演/演员/角色 |
| B4 | `apps/pc/src/renderer/pages/recipes/*`、`pages/crawler/*` | 字段面板、v2 导入 |
