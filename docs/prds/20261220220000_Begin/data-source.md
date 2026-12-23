# 信息来源

PC 端抓什么、从哪里抓、按什么顺序抓。手机只同步结果，不直连任何来源。

两类来源分开设计：**元数据**靠站点配方，**字幕**靠 provider 链；两者的凭证、配额与失败语义都不同。

## 一、边界

| 做 | 不做 |
|---|---|
| 抓公开页面与官方 API | 不绕过登录、DRM、付费墙 |
| 保留来源 URL 与抓取时间 | 不内置盗版站点清单 |
| 结果先落待确认，人工确认后入库 | 不把抓取结果直接写手机库 |
| 字幕落 `resource/media/subtitles`，再建物料 | 不在手机上直连字幕站 |

- 默认不预置具体影视站配方：只带示例配方，用户自行添加或导入 YAML。
- 站点禁止抓取时不作技术绕过；配方失效就停，不换 IP 硬刷。

## 二、元数据

| 层 | 说明 |
|---|---|
| 取数方式 | 官方 API 优先，其次公开页面；动态站点用浏览器渲染 |
| 描述方式 | YAML 配方：入口、分页、字段、归一化、限速（见 [抓取服务](servcies/pc/crawler/index.md)） |
| 产出 | `crawl_result`（pending）→ 人工确认 → 资源库合并 |
| 匹配 | 路径 / hash / 标题 + 年份 + 季集号；综合分 = 标题 1.0 + 年份 0.3 + 季集号 0.2，< 0.8 记为低置信度，不覆盖已有 IP、进待确认 |
| 合规 | 遵守 robots / ToS / 限速；每条结果带来源 URL |

- 官方 API 需要 key 的，key 由用户自备，存 `secrets.json`，不进 `config.json`、不下发手机。
- 不承诺「内置多少站点」：站点由用户在配方库维护，新增站点不改代码。
- 抓取失败与「没匹配到」是两种状态，不能都记成 failed。

## 三、字幕

按顺序尝试，前一步命中就不进下一步：

| 顺序 | 来源 | 定位 | 前置条件 |
|---|---|---|---|
| 1 | 本地已有 | 同目录字幕、内嵌字幕轨 | 无 |
| 2 | assrt（伪射手） | 中文优先，第一版唯一实装 | 用户自备 token；限速 5 次/分钟 |
| 3 | OpenSubtitles | 多语言主源，后续接入 | Api-Key + User-Agent；免费档限速较低 |
| 4 | SubDL | 补充源，后续接入 | 免费 key 可搜索 / 下载；高额度与 AI 翻译需付费 |
| 5 | Whisper | 兜底转写，不默认开启 | 本地算力；耗时长 |

- **assrt 配额**按账号面板实际值 5 次/分钟，token 与 IP 共享；搜索、详情、下载共用一个令牌桶，不是每类各 5 次。
- **OpenSubtitles** 每个请求必须带 `Api-Key` 与 `User-Agent`，缺一即 403；匿名下载额度很小，登录后按账号额度。
- **SubDL** 用 `Authorization: Bearer` 或 `X-API-Key`；免费 key 不得作为共享 key 支撑商业服务。
- 字幕由 PC 抓取并落 `resource/media/subtitles`，手机只按同步白名单拿文件；手机端不新增抓取链路。
- 同一片名的搜索结果缓存 7 天；`no_match` 不自动重试；配额超限退避，不计失败。
- 按 assrt 要求标注来源：「字幕服务由 assrt.net 提供」。

## 四、凭证与配额

| 项 | 约定 |
|---|---|
| 存放 | `%USERPROFILE%\.video-keeper\secrets.json`，`safeStorage` 加密 |
| 禁止 | 不进 `config.json`、不进 `resource`、不下发手机、不入日志、不进诊断包 |
| 配额计数 | 每个 provider 独立记剩余额度与窗口重置时间，写 `crawl_meta` |
| 失败分类 | 配额超限 / 鉴权失败 / 网络错误 / 无结果，四类不同处理 |
| 未配置 | 对应能力整体禁用，不发请求、不反复 401 |

## 五、默认策略

| 项 | 默认 |
|---|---|
| 元数据 | 只带示例配方与内置模板，用户自建或导入 |
| 字幕 | assrt 优先；OpenSubtitles / SubDL 未接入前不出现 |
| Whisper | 关闭；需要时手动开 |
| 抓取并发 | 单站点串行，全局并发 ≤ 2 |
| 结果确认 | 必须人工确认，低置信度不自动合并 |

## 六、与其它文档

| 文档 | 关系 |
|---|---|
| [抓取服务](servcies/pc/crawler/index.md) | 配方、任务、字幕任务、配额与落盘 |
| [资源库服务](servcies/pc/library/index.md) | 消费 `confirmed` 结果，重建分片 |
| [配置服务](servcies/pc/config/index.md) | `secrets.json` 与 provider token |
| [抓取与待确认页](ui/pc/pages/crawler/index.md) | 任务、结果确认、字幕与配额界面 |
| [配方库](ui/pc/pages/recipes/index.md) | YAML 编辑、导入与试跑 |

## 七、外部参考

- assrt API 文档：<https://assrt.net/api/doc>
- OpenSubtitles API 入口：<https://www.opensubtitles.com/en/consumers>
- SubDL 开发者文档：<https://subdl.com/developers>

> 平台条款与配额会变，接入时以当时文档与账号面板为准；本文只记录设计顺序，不复制对方的完整规则。
