# 工程架构

仓库形态、目录结构、共享契约与三方依赖的落点。设计文档已定，这里回答「代码怎么摆、装什么、装在哪」。

## 一、结论：一个仓库，三个产物

| 方案 | 结论 | 原因 |
|---|---|---|
| monorepo | **采用** | 协议、错误码、令牌、分片 schema 要在 PC / sidecar / Android 之间同步；一个 PR 能改完三端 |
| 多仓（polyrepo） | 不采用 | 协议版本、错误码、分片 schema 会漂移；容易出现「手机升了、电脑没升」的半兼容状态 |
| 单应用仓 | 不适用 | 这里有多端产物，不是单个应用 |

具体形态：

- **一个 Git 仓库**（就是现在的 `video-keeper`），`pnpm` workspaces 管 TypeScript 包；Android 用独立 Gradle 构建，放同一仓库的 `apps/android`。
- 不引入 Nx；先用 pnpm scripts，构建慢到影响日常再考虑 Turborepo。
- 版本策略：PC 与 sidecar 同步版本号；协议用整数 `protocolVersion` 握手；Android 独立版本，但声明支持的协议版本。

## 二、三个产物

| 产物 | 位置 | 说明 |
|---|---|---|
| PC Electron 应用 | `apps/pc` | 窗口、托盘、通知、资源管理、抓取、同步、设置、登录都在这里；`main` 管系统能力，`renderer` 只画页面 |
| 爬虫 sidecar | `apps/crawler` | **唯一独立子进程**，由 PC 主进程 spawn；**随 PC 安装包分发**，不是单独给用户装的软件 |
| Android App | `apps/android` | 独立 APK，只消费 `protocol` 生成的 Kotlin 模型与 `tokens` 常量 |

- PC 应用不是「只有渲染层」：托盘、系统通知、文件对话框、SQLite、本地服务、sidecar 生命周期都在 `apps/pc/main`。
- **只有爬虫是独立进程**：`user` / `config` / `library` / `sync` 四个服务在 Electron 主进程内起 Fastify，不各自 spawn。少一层进程生命周期，也不会出现「点 X 收进托盘后服务还在不在」这种问题。
- sidecar 与 PC 通过本地 HTTP + 一次性 token 通信；打包进安装包的 `resources/crawler/`。
- Android 不依赖任何 TS 包，也不共享 UI 组件；只共享生成的模型与常量。

## 三、目录结构

```text
video-keeper/
├─ apps/
│  ├─ pc/                      # Electron 管理端
│  │  ├─ src/main/             # 窗口、托盘、通知、IPC、本地服务（user/config/library/sync）
│  │  ├─ src/preload/          # 白名单 API（文件选择、窗口/托盘、通知）
│  │  └─ src/renderer/         # React 页面（对应 ui/pc/pages）
│  ├─ crawler/                 # Node/TS sidecar（Fastify + Crawlee + Playwright）
│  └─ android/                 # Gradle：Compose + Media3 + Room
├─ packages/
│  ├─ protocol/                # DTO、JSON Schema、错误码、协议版本
│  ├─ tokens/                  # 设计令牌 JSON → CSS 变量 / Compose 常量
│  └─ tsconfig/                # 共享 tsconfig / eslint
├─ tools/
│  ├─ gen/                     # 由 protocol / tokens 生成代码
│  ├─ dev/                     # dev 编排：服务 → 渲染层 → Electron，端口写文件
│  ├─ serve-docs/              # docs 静态预览
│  └─ bin/                     # ffprobe 等本地二进制（gitignore）
├─ docs/                       # 现有设计与预览
├─ pnpm-workspace.yaml
└─ package.json
```

- `apps/android` 不进 pnpm workspace：两套构建系统混在一起只会互相拖慢；Android Studio 直接打开该目录。
- 预览 HTML 留在 `docs/`，不参与构建；联调时用 `tools/serve-docs` 起静态服务。

## 四、依赖方向

```mermaid
flowchart LR
    DOCS["docs / 预览"]
    PROTO["packages/protocol"]
    TOKENS["packages/tokens"]
    PC["apps/pc"]
    CRAWL["apps/crawler"]
    AND["apps/android"]

    DOCS -.->|只读参考| PROTO
    PC --> PROTO
    PC --> TOKENS
    CRAWL --> PROTO
    AND -->|生成 Kotlin| PROTO
    AND -->|生成 Compose 常量| TOKENS
```

- `protocol` 是唯一契约源：错误码、同步端点 DTO、分片 schema 版本、provider 状态。
- `tokens` 是唯一视觉源：颜色、间距、切角、动效；输出 CSS 变量与 Compose 常量，**不共享组件代码**。
- 主进程与爬虫 sidecar 各自持有数据库（主进程侧 `user.db` / `sync.db` / `library.db`，sidecar 侧 `crawler.db`），不共享运行时；两者用本地 HTTP + 一次性 token 通信，renderer 不直连 sidecar 端口。

## 五、共享契约怎么生成

| 源 | 产物 | 使用方 |
|---|---|---|
| `protocol/errors.json` | TS 联合类型 + Kotlin enum | PC / sidecar / Android |
| `protocol/sync/*.schema.json` | TS 类型 + Kotlin `@Serializable` | 同步 DTO |
| `protocol/ipinfo/*.schema.json` | TS 类型；Kotlin Room 实体按该 schema 手写映射 | 分片导入 |
| `tokens/tokens.json` | `tokens.css` + `Tokens.kt` | renderer / Android |

- 生成脚本放 `tools/gen`，由 `pnpm check` 校验「生成物与源一致」（前三类产物），不允许手改生成物。
- 协议版本不兼容时：握手失败返回 `E_VERSION_MISMATCH`，不尝试降级解析。

## 六、技术栈与三方库

### 6.1 PC（Electron）

| 层 | 依赖 |
|---|---|
| 构建 | `electron`、`electron-vite`、`electron-builder`、`typescript` |
| 渲染 | `react`、`react-dom`、`react-router-dom`、`zustand` |
| 表格 | `@tanstack/react-table`、`@tanstack/react-virtual` |
| 基础组件 | Radix 原语（`@radix-ui/react-dialog`、`dropdown-menu`、`select`、`switch`、`tooltip`、`tabs`）、`clsx` |
| 校验 | `zod` |
| 本地库 | `node:sqlite`（Electron 内置 Node 自带，零原生编译） |
| 文件监听 | `chokidar` |
| 发现 | `bonjour-service` |
| 哈希 | `@noble/hashes`（BLAKE3） |
| 日志 | `pino` + `rotating-file-stream` |
| 时间 | `date-fns` |
| 图标 | `lucide-react` + 自定义 SVG |
| 媒体探测 | `ffprobe` 可执行文件（见第八节） |

- 不用 UI 套件（MUI / AntD）：切角、零圆角、扫描线这套视觉自己写更省事。
- SQLite 走 Electron 内置的 `node:sqlite`（`DatabaseSync`），**不引原生模块**：不需要 `electron-rebuild`、VS Build Tools 或 Python。代价是 API 比 `better-sqlite3` 少——WAL 显式 `exec('PRAGMA journal_mode=WAL')`，迁移前备份用 `VACUUM INTO` 或直接拷文件（见 [数据与迁移](storage-migration.md)）。

### 6.2 抓取 sidecar（唯一独立子进程）

| 层 | 依赖 |
|---|---|
| 服务 | `fastify`、`zod` |
| 抓取 | `crawlee`、`playwright` |
| 解析 | `yaml`、`cheerio` |
| 队列 | `p-queue` |
| 库 | `node:sqlite`（sidecar 用 Electron 自带的 Node 跑，见下） |
| HTTP | 内置 `fetch` 或 `undici` |
| 哈希 | `@noble/hashes` |

- sidecar 用 Electron 自带的 Node 运行（`ELECTRON_RUN_AS_NODE`），不额外装 Node 运行时。
- Playwright 浏览器只在第一个任务时启动，浏览器文件在用户缓存目录。

### 6.3 Android

| 层 | 依赖 |
|---|---|
| UI | Compose BOM、`material3`（只用基础件，视觉走 tokens）、`navigation-compose`、`lifecycle-viewmodel-compose` |
| 播放 | Media3（`media3-exoplayer`、`media3-ui`、`media3-session`）、`media3-decoder-ffmpeg`（音频） |
| 存储 | Room（runtime / ktx / compiler 走 KSP） |
| 网络 | `okhttp` |
| 序列化 | `kotlinx-serialization-json` |
| 图片 | `coil-compose` |
| 调度 | `workmanager` |
| DI | Hilt（`hilt-android` + `hilt-compiler`） |
| 发现 | 系统 `NsdManager`，不加库 |
| 哈希 | v1 用 `MessageDigest` SHA-256；BLAKE3 需要 JNI 库，等有性能证据再引 |

### 6.4 工具链

`pnpm`、`typescript`、`eslint`、`prettier`、`vitest`、`tsx`；Android 用 Gradle wrapper + Android Studio 自带 JBR（只有 AGP / Gradle 报兼容问题才装 JDK 21）。

### 6.5 Electron 安全基线与 renderer 通路

窗口三件套固定：`contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`。

- `sandbox: true` 之后 preload 里拿不到 `fs` / `path` / `child_process`，只能 `contextBridge` 暴露**纯函数能力**；所以「选目录」「在资源管理器中显示」这类事必须由主进程做，页面只收到结果或 `null`。
- preload 暴露面只留三组：文件与目录选择、窗口与托盘控制、通知。通道命名 `keeper:<domain>:<action>`，统一返回 `{ ok, message? }` 或 `null`，**不把异常原样抛给页面**。
- 外链一律 `setWindowOpenHandler` → `deny` + `shell.openExternal`，不允许新开无 preload 的裸窗口。
- `sandbox` 开启后 preload 不能引第三方原生模块，它只能是纯 JS + `electron` 的薄壳。

renderer 到服务的通路只有两条，不许混用：

| 调用方 | 走哪 | 理由 |
|---|---|---|
| renderer → `user` / `config` / `library` / `sync` | 主进程内 Fastify 的 `http://127.0.0.1:<port>` + 一次性 token | 与 Android 同步入口共用同一套 DTO 与错误码，不必为页面再写一层 IPC 转发 |
| renderer → 爬虫 sidecar | **不直连**，经主进程 IPC 转发 | sidecar 的 token 与端口只留在主进程，页面拿不到 |

- token 在主进程启动时 `randomBytes` 生成，只存内存；renderer 从 preload 取一次性值，不写 `localStorage`。
- 本地 token 防的是「别的本机程序误调或探测端口」，不是防同机恶意进程——真正的边界是 Windows 用户权限。
- `<img>` / `<video>` / `EventSource` 带不了 header：这类地址走 query token，并在守卫里单独豁免（参考实现见 12.1）。

### 6.6 端口与环境变量

| 谁 | 端口 | 说明 |
|---|---|---|
| 主进程内 Fastify | 开发固定 `7311`；生产 `port: 0` 由系统分配 | 实际端口由主进程持有，配置服务写入 `config.json` 的 `syncPort`（运行时值，重启即变）；renderer 经 preload 取当前值 |
| 爬虫 sidecar | `port: 0` | 同上，另配一次性 token |
| 渲染层 dev server | 从 `5173` 起找第一个空闲 | 由 `tools/dev` 挑定并写端口文件，Electron 只信这个文件 |

- `EADDRINUSE` 就重新找空闲端口重试，最多 3 次；仍失败弹「本地服务未启动」并退出，**绝不回退到写死端口**——否则可能把别人的 dev server 页面装进我们的窗口。
- 环境变量只认这几个，其余配置一律走配置服务：

| 变量 | 用途 | 谁读 |
|---|---|---|
| `KEEPER_DEV` | 标记开发态（数据落 `.keeper/`） | `tools/dev`、主进程 |
| `KEEPER_DATA_DIR` | 覆盖运行时数据根（测试用） | 主进程 |
| `KEEPER_RESOURCE_ROOT` | 覆盖资源目录（测试用，正常由配置服务给） | 主进程 |
| `PLAYWRIGHT_BROWSERS_PATH` | Playwright 浏览器位置（见 7.1） | sidecar |

- 生产不读任何用户环境变量；后三项只存在于开发与测试。

### 6.7 测试与门禁

| 层 | 测试放哪 | 跑什么 |
|---|---|---|
| `packages/protocol` | 源文件旁 `*.test.ts` | schema 快照、错误码唯一、生成物与源一致 |
| `apps/pc/main` | 源文件旁 `*.test.ts` | repo 与路由（`:memory:`）、迁移、token 守卫、Range 头 |
| `apps/pc/renderer` | 源文件旁 `*.test.tsx` | 只测纯函数与 VM 组装（分页、分组、错误映射），不测像素 |
| `apps/crawler` | 源文件旁 `*.test.ts` | 配方解析、样本抽取、错误码映射；真实出网用例加 `@network` 标签，默认不跑 |
| `apps/android` | `app/src/test/`（JVM） | 无需真机即可跑的都放这里；`androidTest/` 只留播放器与 Room 迁移 |

- 统一 `vitest`，不引第二个 runner；覆盖率阈值写进 vitest 配置（`protocol` 行覆盖 ≥ 80%、服务层 ≥ 70%，低于阈值 `pnpm -r test` 直接失败），UI 不卡。
- **契约漂移靠生成物比对**：`pnpm gen` 后 `git diff --exit-code`，生成物与源不一致即失败，顺带挡住手改生成物。
- 数据库测试一律 `:memory:`，不往仓库写 `.db`；要测迁移就拷 fixture 到临时目录再跑。
- 时间、随机、网络只在边界注入，不在测试里 mock 模块内部——否则测到的是 mock，不是代码。

一条命令跑完全部门禁，本地与 CI 共用：

```text
pnpm check 依次执行四步，任一步退出码非 0 即中止：
1. pnpm -r typecheck
2. pnpm -r test（覆盖率阈值写在 vitest 配置里，低于阈值直接失败）
3. pnpm gen && git diff --exit-code
4. apps/android/gradlew.bat test（Windows；POSIX 用 ./gradlew）
```

- v1 不接远端 CI：`pnpm check` 本身就是门禁，本地能跑；将来接 GitHub Actions 直接复用这四步，不另写一套。

## 七、下载与存放位置

| 内容 | 装在哪 | 是否进仓库 |
|---|---|---|
| Node 依赖 | `pnpm` 全局 store（`pnpm store path`）+ 各包 `node_modules` | 否 |
| Electron 二进制 | `%LOCALAPPDATA%\electron\Cache` | 否 |
| electron-builder 缓存 | `%LOCALAPPDATA%\electron-builder\Cache` | 否 |
| Playwright 浏览器 | 可用 `PLAYWRIGHT_BROWSERS_PATH` 改位置；本机建议 `D:\devtools\ms-playwright`，默认 `%LOCALAPPDATA%\ms-playwright`（见 7.1） | 否 |
| `ffprobe.exe` | 开发：`tools/bin/win-x64/`；打包：`resources/bin/` | 否，用脚本下载并校验 |
| Gradle 缓存 | `%USERPROFILE%\.gradle` | 否 |
| Android SDK | 以 Android Studio SDK Manager 的实际路径为准（本机为 `D:\AndroidStudioSDK`） | 否 |
| 运行时数据库 | `%USERPROFILE%\.video-keeper\` 下的 `user.db` / `sync.db` / `library.db` / `crawler.db`；dev 用仓库内 `.keeper/` | 否 |
| 日志 | `%USERPROFILE%\.video-keeper\logs\`（见 [日志与诊断](logging.md)）；dev 用 `.keeper/logs/` | 否 |
| 库备份 | `%USERPROFILE%\.video-keeper\backup\`，迁移前自动备份（见 [数据与迁移](storage-migration.md)） | 否 |
| 资源库根目录 | 用户在首次运行选定，绝对路径存进配置；不入仓库 | 否 |
| 构建产物 | `apps/pc/dist`、`apps/crawler/dist`、`out/`（electron-builder）、`apps/android/build` | 否 |
| 签名 keystore | `%USERPROFILE%\.video-keeper\signing\` | 否 |
| 运行时密钥 | `%USERPROFILE%\.video-keeper\secrets.json` | 否 |
| 设计令牌生成物 | `packages/tokens/dist`、Android `generated/` | 生成物不入库 |

- `.gitignore` 至少覆盖：`node_modules`、`dist`、`out`、`*.db`、`tools/bin`、`.env*`、`*.keystore`、`local.properties`。
- `ffprobe` 不直接提交仓库：用 `tools/bin/fetch-ffprobe.ps1` 下载固定版本并校验 SHA-256，避免几十 MB 二进制进 Git。

### 7.1 Playwright 浏览器不放 C 盘

默认落在 `%LOCALAPPDATA%\ms-playwright`，但可以用环境变量 `PLAYWRIGHT_BROWSERS_PATH` 搬走。本机建议 `D:\devtools\ms-playwright`，与 `D:\devtools\nvm4w`、pnpm store、`D:\AndroidGradle` 放在同一块盘。

三处必须指向同一个目录，否则症状是「浏览器明明装了却起不来」（报 `Executable doesn't exist at ...`）：

| 场景 | 怎么给 |
|---|---|
| 开发机安装 | `[Environment]::SetEnvironmentVariable('PLAYWRIGHT_BROWSERS_PATH','D:\devtools\ms-playwright','User')`，新开终端生效 |
| `pnpm dev` 启动 crawler | 脚本里显式传 `env`，不赌 shell 是否重启过 |
| 打包后 | 由 crawler 子进程自己设成 `%USERPROFILE%\.video-keeper\browsers\`，**不依赖用户环境变量**——用户机器上不会有这个变量 |

- 不要用 `PLAYWRIGHT_BROWSERS_PATH=0`：那会把浏览器塞进 `node_modules`，pnpm 的符号链接布局下升级与清理都容易丢。
- 验证是否生效：`npx playwright install --dry-run chromium` 会打印 `Install location`，设变量前后应分别指向默认目录与目标目录。

### 7.2 打包产物

| 产物 | 目录 | 文件 |
|---|---|---|
| 安装版 | `out/` | `Keeper-Setup-<version>.exe`（NSIS，AUMID `com.keeper.desktop`） |
| 绿色版 | `out/` | `Keeper-<version>-portable.zip`，解压即用 |
| 爬虫 sidecar | `out/crawler/` | 先打 `crawler-<version>.zip`，由安装包内联到 `resources/crawler/` |
| Android | `apps/android/app/build/outputs/apk/release/` | `keeper-<version>-release.apk` |
| 诊断包 | 运行时生成，不进 `out/` | `Keeper-diagnostics-<yyyyMMdd>-<HHmm>.zip` |

- `out/` 整个不入库，清理走 `pnpm clean`，不手删目录。
- 打包前校验版本三处一致：根 `package.json`、`apps/pc/package.json`、`apps/crawler/package.json`；不一致直接失败——这是第一节「PC 与 sidecar 同步版本号」的落地方式。
- 安装版与绿色版共用同一份 `app.asar`，差异只有安装器注册与 Toast 能力（见 [安装与分发](distribution.md)）。

## 八、现在就要装的最小集合

1. **Node 当前 LTS** + `pnpm`（`corepack enable`）。
2. **Android Studio**（含 SDK、Platform Tools、Build Tools）；Gradle 用 Studio 自带 JBR 即可，只有 AGP / Gradle 报兼容问题才另装 JDK 21。
3. **Git**。
4. **不需要 VS Build Tools 与 node-gyp**：全仓没有原生模块，SQLite 走内置 `node:sqlite`。
5. `pnpm install` 后执行 `npx playwright install chromium`（装到哪、怎么搬到 D 盘见 7.1）；若爬虫改用系统 Chrome，可在 Crawlee 里配 `channel: "chrome"`，省掉这一步。
6. `ffprobe` 用脚本下载到 `tools/bin`，不要手动放桌面。

Electron、React、Media3 等都走包管理器，不需要手动下载安装包。

### 8.1 版本一律钉死

不吃 `^`、不吃 `latest`，否则每次安装的二进制都可能不同：

- `electron` 钉 `44.4.5`：本机缓存里已有这个 zip，参考项目跑的也是它。升级单独一次提交，升级后必须重跑托盘与打包验收。
- 根 `package.json` 写 `"packageManager": "pnpm@12.6.0"`，与开发机一致，避免锁文件格式漂移。
- `pnpm-workspace.yaml` 的 `allowBuilds` 只放行 `electron`，其余包一律 `false`——安装脚本是最容易被忽略的供应链入口。

## 九、构建顺序

1. `pnpm gen`：由 `protocol` 与 `tokens` 生成 TS / Kotlin 代码。
2. `pnpm --filter @keeper/protocol build`。
3. `pnpm --filter @keeper/crawler dev`，确认 sidecar 能起。
4. `pnpm --filter @keeper/pc dev`，Electron 起窗口。
5. Android Studio 打开 `apps/android`，Gradle sync 后跑真机。

开发期由 `tools/dev` 编排：主进程内服务先起 → 渲染层 dev server 挑空闲端口 → HTTP 就绪后写端口文件 → 拉起 Electron。端口不写死，避免被别的 dev server 占用后把别人的页面装进窗口（参考实现见第十二节）。

## 十、刻意不做

- 不把 Android 拉进 pnpm workspace：两套构建系统混在一起只会互相拖慢。
- 不共享 UI 组件：两端视觉同源（tokens），实现各写各的。
- 不做自动更新（v1）：安装包手动覆盖，数据不动。
- 不在仓库里存媒体、数据库、密钥与二进制。
- 不引 `better-sqlite3` / `electron-rebuild`：没有原生模块要编译。
- 不让 `user` / `config` / `library` / `sync` 各起子进程：它们在主进程内，只有爬虫独立。

## 十一、与其它文档

| 文档 | 关系 |
|---|---|
| [安装与分发](distribution.md) | 打包、AUMID、sidecar 分发 |
| [数据与迁移](storage-migration.md) | 本地库文件与 schema |
| [日志与诊断](logging.md) | 日志目录与诊断包 |
| [错误码](errors.md) | `protocol/errors.json` 的来源 |
| [PC 页面总览](ui/pc/index.md) | renderer 的页面清单 |
| [Android 页面总览](ui/android/index.md) | Compose 页面清单 |
| 第十二节 参考实现 | 本机两个项目的复用点，与明确不抄的部分 |

## 十二、参考实现（本机两个已验证项目）

路径写在这里只作查阅，不作为依赖引入，也不复制业务代码。

### 12.1 `D:\Seed\sound-control-tool`（Electron 44 + Fastify + node:sqlite）

它是真 Electron，不是网页壳：`desktop` 是主进程与预加载，`server` 是本地 Fastify，`web` 是渲染层。可直接对照实现的地方：

| 要抄的 | 在哪 | 对应本文档哪一块 |
|---|---|---|
| 生产形态在主进程内起服务，dev 才分进程 + 端口文件握手 | `desktop/src/main.ts`（`importServer` → `createServer`） | 第二节「只有爬虫独立」 |
| 关窗 = 收托盘，`isQuitting` 才真退；没有托盘就不许隐藏（否则窗口再也找不回来） | `desktop/src/main.ts` 的 `close` 分支 | [PC 外壳](ui/pc/shell/index.md) |
| 首次收托盘弹一次系统气泡，用 `userData` 标记文件防重复 | `desktop/src/main.ts` 的 `showFirstTrayHint` | 同上 |
| 托盘图标「文件优先 → 内嵌 base64 兜底」 | `desktop/src/tray-icon.ts` | [安装与分发](distribution.md) 的图标 |
| 轮询自调度（在途 1s / 空闲 5s）、连续 3 次失败才改 tooltip、任务栏 `setProgressBar` | `desktop/src/main.ts` 的 `trayTick` | [PC 外壳](ui/pc/shell/index.md) 托盘 |
| 本地 API token 守卫 + `<img>/<video>/EventSource` 白名单豁免 | `server/src/index.ts` 的 `onRequest` 钩子 | [PC 同步](servcies/pc/sync/index.md) 鉴权 |
| Range 206（否则拖进度条永远回 200 全量） | `server/src/http/file-range.ts` | Range 端点（播放器外置） |
| 幂等补列（`PRAGMA table_info` + `ALTER TABLE`），只有破坏性重建才备份 | `server/src/db/schema.ts` | [数据与迁移](storage-migration.md) |
| dev 编排器：挑空闲端口 → 写端口文件 → 拉起 Electron，`taskkill /T /F` 收尾 | `scripts/dev.js` | 第九节 |

**不抄的**：`web` 是 Umi Max + AntD，我们的渲染层是自有深色令牌（切角、零圆角、扫描线），套 AntD 只会互相打架；业务层（yt-dlp 下载、Live Photo、ffmpeg 剪辑）与我们无关。它也没有打包链（无 electron-builder），打包仍按 [安装与分发](distribution.md) 自己来。

### 12.2 `D:\Seed\bilibili_favorite_manager`

不是 Electron：`server` 是 Fastify + better-sqlite3，`web` 是 Umi Max + AntD。只在两处有参考价值——服务层「路由 + repo + DTO」的分层写法，以及 pnpm 的 `allowBuilds` 白名单（我们只有 `electron` 需要放行）。它的 DPAPI 库（`@primno/dpapi`）我们不用：第三方凭证走 Electron `safeStorage`，见 [安全](security.md)。
