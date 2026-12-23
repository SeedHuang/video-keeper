# 守藏 / Keeper 设计稿 · 待决项裁定记录

> 适用范围：`d:\Seed\video-keeper\docs\prds\20261220220000_Begin`
> 裁定前提：单人开发、个人自用、一台 Windows PC + 一台 Android；v1 不接远端 CI、不做自动更新。

## 一、首轮 8 项

| # | 议题 | 裁定 | 落地 |
|---|---|---|---|
| 1 | 配方 DSL 是否降档 | 保留 | 不改；`data-source.md` 的 YAML 配方与配方库页面保留 |
| 2 | 手机多台同时在线 | 保留单机在线 | 不改；`security.md`、`servcies/pc/user` 的排他会话保留 |
| 3 | `forked` 分叉链 | 协议保留，v1 不出选基线 UI | `servcies/android/sync` 改为「只在诊断抽屉列出，选基线与 `.conflict-*` 留多 PC 场景」 |
| 4 | `POST /sync/offer` | 保留但默认关闭 | `servcies/pc/sync` 改为「第一版默认定时同步，offer 由用户手动开启」 |
| 5 | `counts` 与任务卡六字段 | 保留现状 | `types/android/pages.md` 以「渲染以任务卡字段为准」注释约束 |
| 6 | 两套配对流程 | 合并 | `ui/pc/pages/login` 二维码注明「与同步页添加手机同一张码」 |
| 7 | 锁定阈值可配 | 删除设置项 | `ui/pc/pages/settings` 改为只读「5 次 / 5 分钟」；字段留作默认 |
| 8 | `-copy` 命名链 | 简化 | `ui/pc/pages/recipes` 只试一次 `-copy`，再冲突报 `E_SOURCE_EXISTS` |

## 二、次轮 5 项

| # | 议题 | 裁定 | 落地 |
|---|---|---|---|
| 9 | 动效令牌合并 | 合并 | `--dur-210/220/280` 删除，并入 `--dur-200` / `--dur-240`；全局字面值 210/220→200、280→240 |
| 10 | 中卡变体 | 保留结构 | 不改；`components/card` 已标「暂无页面使用，先不实现」 |
| 11 | 登录页 `sessionReplaced` 分支 | 删除 | PC 与 Android 登录页的顶下线提示分支删除，统一为「会话失效，请重新登录」；服务端会话吊销保留 |
| 12 | 同步中心存储管理 | 留 v2 | 不改；`ui/android/pages/syncCenter` 已加「v1 已知成本、拆页留 v2」 |
| 13 | 搜索结果页 chips 与排序 | 留 v2 | 不改；`ui/android/pages/searchResult` 已加「成本自认、收敛留 v2」 |

## 三、保留未改的服务端语义

「被顶下线」仍作为服务端事实存在（`E_SESSION_REPLACED`、`security.md` 的会话吊销、`servcies/*/user` 的失效条款），只是页面不再为它做专用提示分支，统一按「会话失效」处理。
