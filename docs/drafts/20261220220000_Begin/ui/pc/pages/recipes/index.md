# 配方库（PC · 抓取页第四 Tab）

抓取站的**配方管理**：用 YAML 描述「入口、分页、字段、归一化、限速」，保存后成为新建抓取的下拉项。

它不是通用代码编辑器：只认这一套配方结构，解析失败给行号，试跑通过才建议保存，运行中的任务永远用创建时的快照。

## 一、入口与定位

| 项 | 约定 |
|---|---|
| 入口 | 抓取页第四个 Tab「配方库」；「新建抓取」无配方时的「去添加配方」也落在这里 |
| 新建方式 | 空白新建 / 从模板新建 / 导入 YAML；三种都进入编辑态，不直接保存 |
| 形态 | 左侧配方清单，右侧 900px 编辑抽屉；不跳二级路由 |
| 数据 | [抓取服务](../../../../servcies/pc/crawler/index.md)：`GET/POST/PUT/DELETE /sources`、`POST /sources/validate` |
| 契约 | [RecipesPanelVM](../../../../types/pc/index.md) / `RecipeDraftVM` |

- 配方只影响抓取，不影响同步与媒体库；删配方不删已抓结果。
- 运行中任务不换配方：任务创建时已带 `source_version` 与配方快照。

## 二、布局

```text
┌──────────┬──────────────────────────────────────────────────────────────┐
│ 侧栏      │ 标题条：抓取与待确认                     [导入][＋ 新建配方]    │
│          ├──────────────────────────────────────────────────────────────┤
│          │ Tab：任务 · 待确认 · 字幕 · 配方库 ●                          │
│          ├──────────────────────────────────────────────────────────────┤
│          │ 清单：名称 / 引擎 / 匹配 / 状态 / 版本 / 更新时间 / 操作        │
│          │ …                                                            │
│          │                    ┌─────────────────────────────────────────┐│
│          │                    │ 编辑抽屉 900px                          ││
│          │                    │ YAML 编辑 640 │ 解析面板 260             ││
│          │                    │ 试跑：URL + 最多 5 条样本                ││
│          │                    │ [取消]                     [保存]      ││
│          │                    └─────────────────────────────────────────┘│
└──────────┴──────────────────────────────────────────────────────────────┘
```

| 区域 | 规则 |
|---|---|
| 清单 | 一页 20 条，按更新时间倒序；支持搜索名称 / id |
| 编辑抽屉 | 宽 900px，覆盖内容区、不遮侧栏；同一时刻只开一个 |
| YAML 区 | 等宽字体、显示行号、300ms 防抖解析 |
| 解析面板 | 只读：必填项检查、归一化目标、字段数、错误行号 |
| 试跑区 | 在抽屉底部，可折叠；结果最多 5 条样本 |

## 三、配方清单

| 列 | 内容 |
|---|---|
| 名称 / ID | 名称主行，`id` 副行 |
| 引擎 | `http` / `browser` |
| 匹配 | `match` 模式，过长截断 |
| 状态 | 启用 / 停用 |
| 版本 | `version`，编辑保存后 +1 |
| 更新时间 | 本地化 |
| 操作 | 编辑、启用/停用、删除 |

- 停用只影响新建抓取的下拉，不影响已有任务。
- 删除要 confirm，写明：运行中的任务会继续用快照跑完，已抓结果与待确认结果都保留。
- 搜索只匹配名称与 id；不做全文检索。

### 3.1 导入 YAML

从标题条「导入 YAML」或 `Ctrl/Cmd + O` 打开导入弹层：

| 步骤 | 行为 |
|---|---|
| 1 选文件 | 系统文件选择器，或把文件拖进弹层；只收 `.yaml` / `.yml` / `.json` |
| 2 读取 | 本地读文本，不进网络、不入库；超过 256 KB 直接拒绝 |
| 3 解析 | 复用编辑器的 YAML 解析与结构校验，失败给行号 |
| 4 预览 | 只读摘要：`name` / `id` / 引擎 / 字段数 / 归一化目标，展开可看前 20 行原文 |
| 5 冲突 | `id` 已存在时给「覆盖现有」或「另存为副本」，不静默改 id |
| 6 进入编辑 | 确认后打开编辑抽屉并载入原文，**不自动保存**；保存仍走 `POST / PUT` |

- 一个文件只导一个配方；多文档 YAML（`---` 分隔）直接拒绝并提示。
- 导入后进入编辑态而不是直接保存：用户可以改完再存，避免把坏配方灌进库。
- 拖拽与文件选择等价；拖入非 YAML 文件只提示，不读取内容。

### 3.2 编码检测

| 字节特征 | 判定 | 处理 |
|---|---|---|
| `EF BB BF` 开头 | UTF-8 BOM | 去掉 BOM 后按 UTF-8 解码 |
| `FF FE` / `FE FF` 开头 | UTF-16 LE / BE | 拒绝：请另存为 UTF-8 |
| 无 BOM，严格 UTF-8 解码成功 | UTF-8 | 通过 |
| 严格 UTF-8 解码失败 | 非 UTF-8（可能是 GBK / GB18030） | 拒绝，不自动转码 |

- 检测顺序固定：先看 BOM，再用 fatal 模式的 UTF-8 解码；不靠「像不像乱码」的启发式。
- 拒绝文案要带原因与下一步：「这个文件不是 UTF-8（可能是 GBK），请用编辑器另存为 UTF-8 再导入」。
- 先看大小再解码，超过 256 KB 不读内容；避免把二进制当文本灌进编辑器。
- 不提供「强制按 GBK 读取」：一次猜错会把整份配方写坏，宁可让用户转码。

### 3.3 副本 id 规则

- 首次冲突后缀 `-copy`；仍冲突依次为 `-copy-2`、`-copy-3`，从 2 递增。
- 生成后重新查重并做格式校验（小写、数字、连字符）；最多尝试 99 次，仍冲突则要求手动改 `id`。
- 只改编辑器里的草稿，不动原文件；保存前用户仍可继续改。
- 副本的 `name` 追加「（副本）」，便于在清单里区分。

### 3.4 Electron 文件选择

| 项 | 约定 |
|---|---|
| 入口 | renderer 调 `window.keeper.pickRecipeFile()`，主进程用 `dialog.showOpenDialog` |
| 过滤器 | `{ name: 'Recipe', extensions: ['yaml', 'yml', 'json'] }` |
| 主进程 | 读文件 → 判 BOM / UTF-8 → 返回 `{ canceled, fileName, sizeBytes, text?, encoding?, error? }` |
| renderer | 只拿文本与元信息，**不拿绝对路径**，避免路径泄露到页面 |
| 拖拽 | 用 `webUtils.getPathForFile(file)` 取路径后交主进程读，不用已移除的 `file.path` |
| 取消 | `canceled: true` 时静默关闭，不报错 |

- 大小与编码检查都在主进程完成，renderer 不重复读盘。
- 预加载脚本只暴露这一个方法，不暴露 `fs` 或 `dialog` 本身。

## 四、YAML 结构

```yaml
id: example-movie-site
name: 示例电影站
match: "https://example.com/movie/*"
engine: browser            # http | browser
list:
  url: "https://example.com/movies?page={page}"
  item: ".movie-item"
  pagination: { type: "page", max: 50 }
fields:
  title:  { from: "css", selector: ".title", type: "text" }
  year:   { from: "css", selector: ".year", type: "number" }
  poster: { from: "attr", selector: "img", attr: "src" }
  rating: { from: "jsonld", path: "aggregateRating.ratingValue" }
  tags:   { from: "css", selector: ".tags a", type: "list" }
normalize:
  target: "Movie"          # Movie / TVSeries / Season / Episode / Music / Album / Audiobook
  map: { title: "zhName", year: "releaseYear", poster: "poster" }
rate: { concurrency: 2, delayMs: 800 }
```

### 4.1 必填与校验

| 键 | 必填 | 规则 |
|---|---|---|
| `id` | 是 | 小写字母、数字、连字符；全局唯一；编辑时不可改 |
| `name` | 是 | 1–40 字；给用户看的名字 |
| `engine` | 是 | 只能是 `http` / `browser` |
| `match` | 否 | 站点匹配模式，仅用于提示与默认选择 |
| `list.url` | 是 | 含 `{page}` 或 `{cursor}` 之一 |
| `list.item` | 是 | 非空选择器 |
| `list.pagination` | 是 | `page` / `cursor` / `nextSelector` 之一，且必须有终止条件（`max` 或 `endSelector`） |
| `fields` | 是 | 至少 1 个字段；取值方式只能是 `css` / `xpath` / `jsonld` / `api` |
| `normalize.target` | 是 | 必须是项目支持的七种类型之一 |
| `rate` | 否 | `concurrency` ≤ 2、`delayMs` ≥ 300 |

- 校验分两层：**YAML 解析**（语法、缩进、重复键）与**结构校验**（上表）；两层都过才允许保存。
- 同一 `match` 命中的多个配方不报错，只在清单里标黄提示「可能重复覆盖同一站点」。
- 选择器里的伪类、`nth-child` 不拦，但 Ruby 试跑失败时会指出具体字段。

## 五、解析与编辑

| 项 | 规则 |
|---|---|
| 解析时机 | 输入后 300ms 防抖；切走抽屉前立即解析一次 |
| 行号 | 语法错误给出行号与列号；结构错误给键路径（如 `fields.title.selector`） |
| 高亮 | 不做完整语法高亮，只做当前行与错误行底色，避免误以为编辑器能力很强 |
| 缩进 | `Tab` 插入两个空格；`Shift+Tab` 减少两个空格 |
| 只读项 | 编辑已有配方时 `id` 只读，避免改 id 后任务引用断掉 |
| 未保存 | 关闭抽屉前 confirm「有未保存修改」；不做自动草稿 |

## 六、试跑

| 项 | 规则 |
|---|---|
| 触发 | 抽屉底部「试跑」，或 `Ctrl/Cmd + Enter` |
| 入参 | 当前 YAML + 一个入口 URL；草稿未保存也能跑 |
| 结果 | 通过：预估条目数 + 最多 5 条样本（标题 / 年份）；失败：字段与选择器错误分列 |
| 不落库 | 试跑结果不进 `crawl_result`，不产生任务 |
| 耗时 | 超过 15 秒中止并提示「试跑超时，可换入口或降低页数」 |
| 与保存的关系 | 试跑不是保存的前置；结构校验通过即可保存，试跑只用于确认站点可抓 |

- 试跑通过后保存，服务端把草稿的解析结果作为一次「干跑结论」保留 10 分钟，新建抓取可直接复用。
- 改了 YAML 任一处即作废上一次试跑结果。

## 七、保存、版本与冲突

1. 新建调 `POST /sources`，`version = 1`；编辑调 `PUT /sources/:id`，`version + 1`。
2. 编辑时带 `baseVersion`；服务端当前版本更高返回 409，页面提示「配方已被修改」并给「重新载入 / 覆盖」。
3. 保存成功刷新清单，不改动运行中任务。
4. 启用状态随保存一起写；新建默认启用，可在清单里单独停用。
5. 保存失败不关抽屉，保留 YAML 并标出错误，不吞内容。

```mermaid
flowchart TD
    A["编辑 YAML"] --> B{"解析通过"}
    B -->|否| B1["标行号，保存禁用"]
    B -->|是| C{"结构校验通过"}
    C -->|否| C1["标键路径，保存禁用"]
    C -->|是| D["允许保存 / 试跑"]
    D --> E["POST 或 PUT 带 baseVersion"]
    E --> F{"409 冲突"}
    F -->|是| F1["重新载入 / 覆盖"]
    F -->|否| G["保存成功，version+1，刷新清单"]
```

## 八、删除

- 仅对 `enabled = false` 或没有运行中任务的配方提供「直接删除」；否则 confirm 额外说明「运行中任务会用快照跑完」。
- 删除不影响 `crawl_result` 与待确认结果；来源 URL 仍可追溯。
- 删除后若有排队任务引用该配方，任务保持排队但会在启动时报「配方已删除」，需重新指定。

## 九、空态与异常

| 场景 | 展示 | 动作 |
|---|---|---|
| 没有配方 | 空态：说明配方是什么、给示例 | 新建配方 / 导入 |
| YAML 语法错 | 行号错误 + 保存禁用 | 修正 |
| 结构缺失 | 键路径错误 + 保存禁用 | 补齐 |
| 试跑超时 | 抽屉底部提示 | 重试 / 换 URL |
| 保存 409 | 冲突提示 | 重新载入 / 覆盖 |
| 配方被删但任务在跑 | 任务行标黄 | 查看快照 / 重新指定 |
| sidecar 未启动 | 清单只读，编辑与试跑禁用 | 启动服务 |
| 导入文件过大 | 弹层红字：超过 256 KB | 换文件 |
| 导入编码非 UTF-8 | 弹层红字：不是 UTF-8（可能是 GBK），请另存为 UTF-8 | 换文件 / 另存 |
| 导入 YAML 解析失败 | 行号错误 + 导入禁用 | 修正后重选 |
| 导入 id 冲突 | 黄色提示 + 两个选项 | 覆盖现有 / 另存为副本 |
| 副本 id 仍冲突 | 提示「已尝试到 -copy-99，请手动改 id」 | 手动修改 |
| 多文档 YAML | 拒绝：只允许一个配方 | 拆分文件 |

## 十、键盘与焦点

| 键 | 行为 |
|---|---|
| `Ctrl/Cmd + S` | 保存（校验未过时无效） |
| `Ctrl/Cmd + O` | 打开导入 YAML |
| `Ctrl/Cmd + Enter` | 试跑 |
| `Tab` / `Shift+Tab` | 在 YAML 内缩进 / 反缩进 |
| `Esc` | 退出编辑器焦点；再按关闭抽屉（有修改先 confirm） |

- 保存按钮的禁用原因要可读：`aria-describedby` 指向当前第一条校验错误。

## 十一、状态与数据来源

| 展示 | 来源 | 说明 |
|---|---|---|
| `list` | `GET /sources` | `ListBlock<CrawlSourceVM>` |
| `draft` | 本地编辑态 | 打开编辑时从 `recipe_json` 反序列化成 YAML |
| `import` | `window.keeper.pickRecipeFile()` + 主进程读取 | 文件不离开本机；返回文本与编码，不返回路径 |
| 解析 | 前端 YAML 解析 + 结构校验 | 与 sidecar 用同一份 schema |
| 试跑 | `POST /sources/validate`（带 `yaml`） | 返回样本与错误 |
| 保存 | `POST /sources` / `PUT /sources/:id` | 成功 `version+1` |

- 前端只做「能不能保存」的判断，真正的选择器有效性以 sidecar 试跑为准。
- 清单与新建抓取下拉同源，保存后同步刷新。

## 十二、复用关系

| 用到 | 来自 |
|---|---|
| 表格、勾选（不需要） | [components/table.md](../../../../types/pc/components/table.md) |
| 抽屉、工具条 | [components/panel.md](../../../../types/pc/components/panel.md) |
| 确认、Toast | [components/feedback.md](../../../../types/pc/components/feedback.md) |
| `ListBlock` / `EmptyVM` / `ErrorVM` | [types/ui.md](../../../../types/ui.md) |
| `CrawlSourceVM` / `RecipeDraftVM` / `RecipeParseVM` | [types/pc/index.md](../../../../types/pc/index.md) |

## 十三、与其它文档

| 文档 | 关系 |
|---|---|
| [抓取与待确认页](../crawler/index.md) | 本 Tab 所在的页面，新建抓取复用配方清单 |
| [抓取服务](../../../../servcies/pc/crawler/index.md) | 配方表、版本、CRUD 与试跑接口 |
| [types/pc/pages.md](../../../../types/pc/pages.md) | `PcCrawlerPageData.recipes` |
| [预览](preview.html) | 本页的可交互静态稿 |
