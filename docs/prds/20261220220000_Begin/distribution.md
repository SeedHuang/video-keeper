# 安装与分发

PC 端怎么装、怎么升级、卸载后留下什么。目标平台只有 Windows 10 / 11 x64（ARM64 暂不承诺）。

## 一、两种形态

| 形态 | 用途 | 通知 |
|---|---|---|
| 安装版（推荐） | 日常使用 | 写 AppUserModelID，支持 Windows Toast |
| 绿色版 zip | 试用、便携 | 无安装注册，Toast 可能退化为托盘气球 |

- 安装版用 electron-builder + NSIS，按用户安装到 `%LOCALAPPDATA%\Programs\Keeper`，**不需要管理员权限**。
- 绿色版解压即用，配置与数据仍在 `%USERPROFILE%\.video-keeper`，不写安装目录。
- 两种形态的差异只在「能否稳定发 Toast」；同步、抓取、托盘行为一致。

## 二、安装包要点

| 项 | 约定 |
|---|---|
| AppUserModelID | 固定为 `com.keeper.desktop`，安装版写进快捷方式与开始菜单 |
| 快捷方式 | 桌面与开始菜单各一个，指向安装目录的 exe |
| 单实例 | 再次启动只聚焦已有窗口，不新开进程 |
| 首次启动 | 引导选目录 → 建本机账号 → 配对手机（见 [首次运行](ui/pc/pages/onboarding/index.md)） |
| 防火墙 | 首次监听时引导放行「专用网络」，不默认开放公用网络 |
| 签名 | 建议代码签名；未签名时 SmartScreen 会提示，安装说明要提前写清 |

- 安装目录只放程序与 sidecar，不放 `resource`、不放用户数据。
- 开始菜单不建「卸载」之外的多余入口；卸载走系统「应用和功能」。

## 三、sidecar 打包

| 项 | 约定 |
|---|---|
| 形态 | crawler 作为独立 Node 进程，随安装包分发到 `resources/crawler/` |
| 启动 | Electron 主进程 spawn，端口 0 + 一次性 token，stdout 握手 |
| 版本 | 与主程序同版本号（打包前校验三处一致，见 [工程架构](architecture.md) 7.2）；协议版本另行握手，不兼容拒绝启动并提示更新 |
| 升级 | 随安装包一起替换；运行中的 sidecar 在退出时停掉，不热替换 |
| 缺失 | 目录或入口文件缺失时，抓取页只读并给「修复安装」提示，不假装可用 |

- sidecar 不注册系统服务、不开机自启。
- 崩溃由主进程退避重启，最多 3 次；超过后停在上次状态，由用户手动重启。

## 四、升级

- v1 不做自动更新：设置页给「检查更新」入口，打开下载页，用户手动安装覆盖。
- 覆盖安装保留 `%USERPROFILE%\.video-keeper` 与 `resource`；安装器不删用户数据。
- 升级失败分两层：安装器只回滚程序文件；数据库一律走 [数据与迁移](storage-migration.md) 的备份恢复与只读安全模式，不混用两种处置。
- 协议版本不兼容时：拒绝连接手机，提示「手机端版本过旧 / 电脑端需要更新」，不静默降级。

## 五、卸载

| 对象 | 卸载后 |
|---|---|
| 程序与 sidecar | 删除 |
| `%USERPROFILE%\.video-keeper` | **保留**（账号、配置、密钥、索引缓存） |
| `resource` 媒体与字幕 | **保留**，不删除、不移动 |
| 托盘与开机项 | 删除 |
| 防火墙规则 | 删除本应用创建的入站规则 |

- 卸载器提供「同时删除本地数据」复选框，默认不勾；勾选时二次确认。
- 重装后能直接恢复账号与配置；密钥能解密的前提是同一 Windows 用户（DPAPI 绑定用户）。
- 卸载不碰 `resource`，避免误删用户几个 T 的媒体。

## 六、验收清单

| 项 | 通过标准 |
|---|---|
| 全新安装 | 无需管理员权限；首次启动进入引导 |
| 通知 | 安装版能收到测试 Toast；绿色版退回气泡且不报错 |
| 托盘 | 点 X 收起；托盘右键退出；Explorer 重启后图标回来 |
| 升级 | 覆盖安装后配置、账号、resource 都在 |
| 升级 + 迁移失败 | 程序退回旧版；库由备份恢复；启动进入只读并给出日志路径（见 [数据与迁移](storage-migration.md)） |
| 卸载 | 程序删除、数据保留；勾选清除时才删 `.video-keeper` |
| 防火墙 | 只放行专用网络；公用网络不放行 |

## 七、与其它文档

| 文档 | 关系 |
|---|---|
| [壳层与托盘](ui/pc/shell/index.md) | AppUserModelID、通知与退出行为 |
| [配置服务](servcies/pc/config/index.md) | 用户目录与 `secrets.json` |
| [抓取服务](servcies/pc/crawler/index.md) | sidecar 生命周期与版本握手 |
| [resource-management.md](resource-management.md) | 配置目录与端口约定 |
| [security.md](security.md) | DPAPI / safeStorage 的边界 |
