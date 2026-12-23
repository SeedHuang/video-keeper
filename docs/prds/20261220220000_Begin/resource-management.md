# 资源管理（Electron应用）

> **状态：早期需求备忘。** 落地规则已拆到服务与页面文档，本文保留最初的需求描述。

| 早期说法 | 现在的位置 |
|---|---|
| 选择 / 新建 resource 目录 | [配置服务](servcies/pc/config/index.md)：根目录校验与切换 |
| 双向全量 / 增量、通信通道 | [PC 同步服务](servcies/pc/sync/index.md) 与 [Android 同步服务](servcies/android/sync/index.md) |
| `%USERPROFILE%\.video-keeper` 配置 | 配置服务、用户服务、[数据与迁移](storage-migration.md) |
| 端口不固定、防火墙引导 | [PC 同步服务 3.6 发现与防火墙](servcies/pc/sync/index.md) |
| 拒收记录 | PC 同步：拒收清单；页面见 [同步与设备](ui/pc/pages/sync/index.md) |
| `user.json` / `security.json` | 已由 `user.db` 取代，见 [安全](security.md) |

1. 所有视频和音乐存储在resource文件夹下，不设置默认resource文件夹，如果没有设置过resource文件夹，则打开应用就会跳出弹窗，让用户选择文件夹，或者新建文件夹作为resource文件夹
2. 支持windows本地和app端的双向全量/增量管理，只要同时处于统一wifi下，两者如果同时在线，就可以建立通信通道，方便双向传输，是否使用socket技术是一个选项
3. 

#### 用户配置文件

4. 用户设置类文件保存在全局用户目录 `%USERPROFILE%\.video-keeper` 下，卸载重装不删除：
   - `config.json`：PC 端设置（resource 目录路径、同步端口、登录失败阈值），对应 `PCSettings`
   - `security.json`：验证状态（失败计数、锁定截止时间），对应 `SecurityState`
   - `user.json`：用户资料与密码哈希，对应 `User`
   - `index/`：媒体索引缓存，可随时重建

#### 端口与防火墙

5. 同步服务端口不固定：启动时由系统分配空闲端口（listen 0），成功监听后把实际端口回写 `config.json`；手机端首次配对通过二维码或配对码获取 `IP:端口` 与一次性令牌，之后优先使用缓存地址，连接失败再重新发现
6. 首次监听需引导用户允许 Windows 防火墙的局域网访问；用户拒绝时要明确提示原因，不能只报连接超时
7. 删除手机上传到 resource 的文件会在本机写一条「拒绝接收」记录（路径、时间、大小），之后同一路径的上传一律拒绝；记录保存在本地库，可在本应用查看与逐条解除，解除后手机下次同步会重新上传；手机在「待确认」里选「重新上传」时也会请求解除
