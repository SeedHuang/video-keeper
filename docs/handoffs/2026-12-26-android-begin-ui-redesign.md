# Session 交接：video-keeper → 按 Begin Android UI 设计稿重建 Compose 界面（2026-12-26）

## 元信息

| 键 | 值 |
|---|---|
| 交接时间 | 2026-12-26 19:56（Asia/Shanghai） |
| 项目根 | d:\Seed\video-keeper |
| HEAD | 7ff85b11553ee586c5dfccb351d9811d7b4a7eca；工作树：未提交（12 个已修改文件 + 9 个未跟踪路径，见「现状/工作树异常」），由用户自行 commit |
| 验证基线 | typecheck 0 错误（pnpm typecheck）+ build 成功（Android assembleDebug）+ unit 99/99（Android）+ 392/392（PC，node --test）+ e2e 0/0（无自动化，真机手测状态见「现状」）（19:55–19:56 实跑） |
| 继任自 | 无 |
| 状态 | 有 1 个开放问题（见「开放问题」节，不阻塞先做设计系统与同步中心重写） |

## 项目定位

d:\Seed\video-keeper —— 本地优先的影视/音频媒体库与双端（PC Electron + Android）同步/播放应用，PC 为真源，Android 按 P2 账号会话配对、P4 双端同步、P6 浏览播放三阶段落地。

## 现状

- 已完成（PC，未提交）：Fastify 监听 host 可配置（apps/pc/src/main/server/index.ts）；Electron 主进程以 host=0.0.0.0 启动 7311（apps/pc/src/main/index.ts）；非 loopback 请求走白名单 LAN_ALLOWED_PATHS（apps/pc/src/main/server/routes/index.ts:57–74）；新增 GET /sync/library/meta 与 GET /sync/library/shard（apps/pc/src/main/server/routes/sync.ts:87、106），已通过 sync-routes/routes 测试。
- 已完成（Android P2 功能区，未提交）：主题修复 res/values/themes.xml（Theme.Keeper，AppCompat.NoActionBar，背景 #0E0E17）；AndroidManifest 加 CAMERA 与 .auth.QrScanActivity；build.gradle.kts 加 zxing core（第 60 行）；EncryptedSharedPreferences 会话存储与 ConnectionPrefs（apps/android/app/src/main/java/com/keeper/auth/SessionStore.kt:12、39、77）；RemoteClient 登录/锁定/扫码授权/绑定/checkSession（同目录 net/RemoteClient.kt）；QrPayload + Robolectric 单测；LoginActivity 功能壳（LoginActivity.kt:68 起，含账号密码登录、扫码授权 PC、输 6 位配对码绑定、BiometricPrompt、切换账号/退出）。
- 已完成（Android P4 功能区，未提交）：RemoteSyncApi（Range 下载、manifest/library/deletions/rejected/exclude/progress）；SyncEngine（PRECHECK→DELETIONS→DOWN_CONFIG→DOWN_IPINFO→DOWN_MEDIA→LOCAL_CHECK→UP→FINISH，断点 .part、暂停/继续、pending 入表、loadInitialState 把被杀后的 running/connecting 映射为 paused）；ImportService 兼容 PC 真分片 material + material_binding；SyncCenterController 组合 Room/Engine/StateFlow；SyncCenterActivity 功能性 Compose 页面（含待确认三按钮）。
- 已完成（P6 底层历史资产，未提交/既有）：PlaybackService/PlayerController/PlayerScreen/SubtitleSelector、PlaybackRecordService、LibraryService/SearchService、ui/pages 下各页 ViewModel 已存在；PageHostActivity 仍只渲染标题 + 空态文案（PageHostActivity.kt:17–28），九页未接 UI。
- 真机手测状态（前序时段完成，本次交接未重跑）：设备 e2bee7c4（Xiaomi 25128PNA1C，Android 17）；P2 已验证登录失败提示、SeedHuang 登录成功、session XML 加密无明文密码、6 位配对码绑定成功、扫码授权 PC 提示出现；P4 用临时测试服务 7312 首次同步完成（5.0 MB/5.0 MB、6/6 文件），拉取 phone DB 验证 ip_node=9、material=6 全 synced、material_binding=6、fragmentVersion:ip='11:library.json'；插入 sync_deletion 后再次同步，真机显示「待确认（1）：电脑上已删除，本地还有副本」及三按钮；点「删除本地副本」后的非同步列表/恢复同步验证被用户打断，未完成。
- UI 现状与目标差距（用户最新纠正：「还有，你现在UI的设计和我在prd Begin里面ui设计很不一样」）：当前登录页与同步中心在 Compose 上直接用 Material3 默认样式（圆角 Card、Button/TextButton、无系列设计令牌）；目标规范见 docs/prds/20261220220000_Begin/ui/android/designtoken/index.md（颜色令牌、零圆角切角 6px/12px、间距 4/8/10/12/16、动效 90/160/200/240/300ms、底部导航同步图标 1.4s/圈 linear）及 pages/login/preview.html（7 屏）、pages/syncCenter/preview.html（屏幕 01–06 已看、10 待确认已看；07–09 存储管理等未读）。当前 LoginActivity 无三方式卡、无页内扫码取景/15 分钟许可、无重置身份危险 confirm、错误用 Material 样式；SyncCenterActivity 自带「← 返回」（SyncCenterActivity.kt:101）、无底部导航、卡片圆角、文案结构不合 preview。
- 验证证据：见元信息表「验证基线」（单源，勿重复填写）。
- 提交状态：全部改动未提交，由用户自行 commit。
- 工作树异常：已修改 12 个文件（apps/android/app/build.gradle.kts、AndroidManifest.xml、auth/LoginActivity.kt、auth/SessionStore.kt、library/ImportService.kt、library/db/ImportDao.kt、ui/sync/SyncCenterActivity.kt、ui/sync/SyncUiState.kt、apps/pc/src/main/index.ts、server/index.ts、server/routes/index.ts、server/routes/sync.ts）；未跟踪 9 个路径（auth/QrPayload.kt、auth/QrScanActivity.kt、net/、sync/RemoteSyncApi.kt、sync/SyncEngine.kt、ui/sync/SyncCenterController.kt、app/src/main/res/、app/src/test/java/com/keeper/auth/QrPayloadTest.kt，以及本交接文件 docs/handoffs/2026-12-26-android-begin-ui-redesign.md）。无空白/冲突标记等其它异常。
- 运行态（19:55 netstat 实测）：0.0.0.0:7311 LISTENING PID 7916（真实 PC Electron，账号 SeedHuang，密码用户知）；0.0.0.0:7312 LISTENING PID 12900（临时 seed-and-serve.mjs 测试服务）。临时目录 %TEMP%\keeper-android-e2e 含 seed-and-serve.mjs、uihelper.ps1、data、media-root、p-lib.db、p-sync.db、p-sync.db-wal；重启测试服务会清空 data 使旧 token 失效，需重新登录 admin / Keeper2026pw。

## 过程记录

- 无过程账本/进度文件（本 session 未创建）；测试与真机证据见临时目录 %TEMP%\keeper-android-e2e 与上节运行态。
- 历史交接词：无（首份）。

## 本次任务

按 Begin Android UI 设计稿在 Jetpack Compose 上重建共享设计系统并重写登录页与同步中心，随后补齐 P4 缺口、P6 九页/播放器并真机验收；流程：① 读设计与 PRD → ② 创建 ui/theme 设计令牌与组件 → ③ 重写登录页（三方式卡/页内扫码/锁定倒计时/重置身份） → ④ 重写同步中心（底部导航一级页/连接卡/进度卡/失败/非同步/待确认/存储管理） → ⑤ 构建安装真机对照 preview 截图 → ⑥ 补 P4 上传/进度/速度/取消/pending 处置并验收 → ⑦ P6 九页与播放器接线 → ⑧ 全量测试与清理临时服务；起点：①。

## 范围依据

- 要读（视觉规范）：docs/prds/20261220220000_Begin/ui/android/designtoken/index.md 全文（颜色/间距/切角/动效/文字与 preview 300px≈400dp ×1.33 换算）；components/card/index.md、components/FeedBack/index.md、components/iconButton/index.md、components/icons/index.md、components/list/index.md 及各自 preview.html。
- 要读（页面规范）：docs/prds/20261220220000_Begin/ui/android/pages/login/index.md 全文 + pages/login/preview.html 1–355 行（7 屏）；pages/syncCenter/index.md §1–3 与 258–348 行 + pages/syncCenter/preview.html 1–172 行 CSS、174–414 行屏幕 01–06、582–615 行屏幕 10 待确认，并补读 preview 07–09 与剩余屏幕；pages/layout/index.md + preview.html；pages/{home,videoHome,videoDetail,soundHome,soundDetail,album,search,searchResult,records,configManagment}/index.md + preview.html（页面目录名含 configManagment 拼写）。
- 要读（PRD/用例）：docs/prds/20261223202306-p2-account-session-pairing/{index.md,spec.md,testcase.md}；docs/prds/20261223213814-p4-dual-sync/{index.md,spec.md,testcase.md}；docs/prds/20261224070147-p6-android-playback-browse/{index.md,spec.md,testcase.md}。
- 要读（现有实现）：apps/android/app/src/main/java/com/keeper/auth/{LoginActivity.kt,QrScanActivity.kt,SessionStore.kt,BiometricGate.kt,QrPayload.kt}、net/RemoteClient.kt、sync/{RemoteSyncApi.kt,SyncEngine.kt,SyncCore.kt}、ui/sync/{SyncCenterActivity.kt,SyncCenterController.kt,SyncUiState.kt,SyncCenterScreen.kt}、ui/pages/{PageHostActivity.kt,PageScaffold.kt,PageState.kt} 及 ui/pages/*/ViewModel、library/{LibraryService.kt,SearchService.kt}、player/{PlaybackService.kt,PlayerController.kt,PlayerScreen.kt,SubtitleSelector.kt}、playback/PlaybackRecordService.kt。
- 勿重做（已实现的先行项）：PC 的 LAN 监听与白名单（apps/pc/src/main/server/routes/index.ts:57–74）及 library meta/shard 路由（sync.ts:87、106）；Android 的加密会话与网络客户端（SessionStore.kt、net/RemoteClient.kt）；同步引擎下载/Range 续传/分片导入/删除与拒收入表（sync/SyncEngine.kt、sync/RemoteSyncApi.kt、library/ImportService.kt、sync/SyncCore.kt）；PC 已验收功能不要无故改动。
- 勿重做（需先读懂再接 UI）：P6 的 ViewModel、LibraryService/SearchService、PlayerController/PlaybackService/PlayerScreen/SubtitleSelector/PlaybackRecordService 已存在，只缺页面视觉与路由接线。

## 开放问题

1. （开工第一问）「扫码首次登录」的语义与后端支撑：设计稿 pages/login/index.md 要求扫电脑「添加手机」二维码换取 15 分钟许可后输入账号密码完成登录；但 apps/pc/src/main/server/routes/pairing.ts:12 只有 POST /api/pairing/qr（返回 grantId/qrPayload/checkCode/expiresAt），pc-login.ts:11、33 只有 POST /api/pc-login/authorize 与 GET /api/pc-login/poll，本交接实跑 curl POST /api/pc-login/qr 返回 404「Route POST:/api/pc-login/qr not found」；现有 LoginActivity.kt:175–232 的扫码实际是跳 QrScanActivity 扫 PC 登录二维码后调 authorizePcLogin（授权电脑登录），与设计稿首次登录不一致。推断：先按设计稿做视觉与页内扫码/许可/账号密码表单，现有「手机授权电脑登录」下沉到登录后的设置/配置页入口；扫码许可要真正闭环需在 PC 补 grant 兑换/校验端点（或明确许可仅作 UI 状态、绑定仍走 6 位配对码）。请用户：确认是否允许下一轮改 PC 后端补扫码许可端点，或选择保持现有语义只改视觉。可先做设计系统与同步中心，不阻塞。

## 既定约束（不要重新讨论、不要重新选型）

- Android UI 唯一视觉来源是 docs/prds/20261220220000_Begin/ui/android/，不得交付 Material3 默认圆角/配色样式 —— 用户最新纠正原话「你现在UI的设计和我在prd Begin里面ui设计很不一样」。
- 继续使用 Jetpack Compose，不换底层框架、不写 XML 布局/Fragment —— 用户在 2026-12-26 问「Jetpack Compose 这底层框架你有用吗」，确认现有 build.gradle.kts:55–60 为 Compose BOM 2024.12.01 + material3 + activity-compose，所有页面 setContent。
- 颜色语义固定：red 仅错误/危险/删除、yellow 仅警告/待确认/暂停、green 仅成功、cyan 主操作/激活/进度，仅排行榜名次例外；令牌值见 designtoken/index.md —— 设计规范。
- 形状零圆角、一律切角：小 6dp（左上+右下）、弹层 12dp、1dp 描边；间距 4/8/10/12/16dp、页面左右 12dp；触碰最小 44dp；preview 300px 宽约 ×1.33 换算 —— designtoken/index.md。
- 同步中心是底部导航第 4 项一级页，标题栏无返回键；同步中导航图标 1.4s/圈 linear 旋转、结束即停；UI 只渲染 SyncUiState 快照并发送命令，不写 DB、不算差异、不插值进度、不估剩余时间 —— pages/syncCenter/index.md + preview.html 说明区。
- 中文回复、中文注释、中文 UI 文案 —— 本 session 用户偏好。
- 真机验收必须有真实证据，不得只凭构建成功声称通过 —— 用户要求逐阶段真机验证。
- adb daemon 每条命令结束被回收：同一条命令内先 adb reverse tcp:7312 tcp:7312 再操作；USB 验证走 http://127.0.0.1:7312，真机 Wi-Fi 经 LAN 很慢且原因未定位 —— 本 session 实测。
- 工具链固定：adb 在 C:\Users\HuangChunhua\.keeper-toolchain\android-sdk\platform-tools\adb.exe；JAVA_HOME=%USERPROFILE%\.keeper-toolchain\jdk-17；ANDROID_HOME=%USERPROFILE%\.keeper-toolchain\android-sdk；Gradle 需 -I "%USERPROFILE%\.keeper-toolchain\mirror-init.gradle"。
- PC 已验收的既有功能与同步核心逻辑不因 UI 重写改动；PC 新增仅限手机访问必需的白名单内接口 —— 本 session 范围约定。
- 分片协议事实：meta.json 携带 schemaVersion，分片根为 {ip_node, ip_edge, cast_pair, tag, material, material_binding}；PC buildShards 只输出 state='usable' AND probe_state='ok' 的物料 —— apps/pc 同步路由与 seed 实测。
- 鉴权头是 x-keeper-token（非 Bearer），登录失败 401 E_BAD_CREDENTIAL、锁定 423 E_LOCKED+remainSeconds。

## 遗留裁决与留观项

- SyncEngine.resolvePending 的 SEND_BACK/REUPLOAD 目前只 clearPending/removeBaseline，未真正上传 —— 来源：apps/android/app/src/main/java/com/keeper/sync/SyncEngine.kt:427–453；收敛时机：P4 补齐时改用已存在的 PC PUT /sync/file（apps/pc/src/main/server/routes/sync.ts:164）与 POST /sync/commit（sync.ts:188）实现。
- SyncEngine 的 UP 阶段只是占位（postProgress(emptyList())）、无 speedBps/remainingMs、无下载速度/剩余时间计算 —— 来源：SyncEngine.kt:72–422；收敛时机：重写同步中心 UI 时一并补快照字段与计算。
- SyncCenterActivity 当前是 Material3 功能页、带「← 返回」、无底部导航 —— 来源：SyncCenterActivity.kt:83–101；收敛时机：下一任务第 ④ 步立即重写。
- QrScanActivity 内临时定义 KeeperDarkTheme（Material3 darkColorScheme，圆角未定制），且扫码是独立 Activity 而非登录页内取景 —— 来源：apps/android/app/src/main/java/com/keeper/auth/QrScanActivity.kt；收敛时机：下一任务建 ui/theme 后重写登录页并替换。
- PageHostActivity 仅显示标题和空态文案，九页未接 UI —— 来源：PageHostActivity.kt:17–28；收敛时机：P6 阶段。
- 真机待确认处置流程验证未完成（已显示待确认 1 项与三按钮，点「删除本地副本」→ 非同步列表 →「恢复同步」被用户打断）—— 来源：本交接待办；收敛时机：同步中心重写后在 e2bee7c4 重跑并拉 DB 核对。
- 真实 PC Electron 7311 的账号 SeedHuang 密码仅用户知道，不要猜测/重置 —— 来源：本 session；收敛时机：需真实 PC 联调时请用户在真机输入。

## 开工前先做

1. 运行 git status --short 确认未提交清单，并复核基线：根目录跑 pnpm typecheck 与 pnpm --filter @keeper/pc test；apps/android 下设 $env:JAVA_HOME="$env:USERPROFILE\.keeper-toolchain\jdk-17"、$env:ANDROID_HOME="$env:USERPROFILE\.keeper-toolchain\android-sdk"，跑 .\gradlew.bat -I "$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle" testDebugUnitTest assembleDebug，期望 0 错 / 392/392 / 99/99。
2. 读 docs/prds/20261220220000_Begin/ui/android/designtoken/index.md 全文、components/{card,FeedBack,iconButton,icons,list}/index.md 与 preview，再读 pages/login/{index.md,preview.html} 全文与 pages/syncCenter/{index.md,preview.html}（补读 07–09 与 11+ 屏幕），并读 pages/layout/index.md。
3. 处理开放问题 1 前先读 apps/pc/src/main/server/routes/{pairing.ts,pc-login.ts,devices.ts,auth.ts} 与 docs/prds/20261223202306-p2-account-session-pairing/spec.md 的扫码首次登录/授权电脑登录条款；无论结论如何，先建设计系统与同步中心不阻塞。
4. 读现有 P6 底层：ui/pages/{PageHostActivity.kt,PageScaffold.kt,PageState.kt} 与 ui/pages/*/ViewModel、library/{LibraryService.kt,SearchService.kt}、player/{PlaybackService.kt,PlayerController.kt,PlayerScreen.kt,SubtitleSelector.kt}、playback/PlaybackRecordService.kt，列出可复用能力后再落九页。
5. 准备真机：adb devices 确认 e2bee7c4 在线；确认 7312 临时服务仍在（否则启动 %TEMP%\keeper-android-e2e\seed-and-serve.mjs，注意重启清空 data 需重新登录 admin / Keeper2026pw）；每条 adb 命令内先 adb reverse tcp:7312 tcp:7312；截图/点按脚本 %TEMP%\keeper-android-e2e\uihelper.ps1 为 UTF-8 带 BOM，Edit 后需重加 BOM。

## 开场话术

读 docs/handoffs/2026-12-26-android-begin-ui-redesign.md，按交接词继续：按 Begin Android UI 设计稿重建 Compose 设计系统与登录/同步中心，并按 P2→P4→P6 补齐功能后真机验收。注意：开放问题第 1 条是扫码首次登录的后端语义，需先确认或先做不阻塞的视觉部分。
