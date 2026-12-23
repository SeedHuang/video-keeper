# 类型定义 · 用户与设置层

门锁延迟枚举、用户、验证状态，以及 Android 端与 PC 端设置。

```typescript
/**
 * 后台回前台的重新验证延迟（秒）
 *
 * `0` 为立即验证，`-1` 为永不验证（仅指从后台返回，冷启动仍需验证）。
 *
 * @default 120
 */
type lockDelaySeconds = 0 | 30 | 60 | 120 | 180 | 300 | 600 | 900 | 1200 | -1;

/**
 * 本机用户
 *
 * 单用户应用：本机只存在一条记录，不做多账号，也没有角色区分。
 */
interface User {
  /** 用户 id（UUID） */
  id: string;
  /** 用户名，用于登录与界面显示 */
  username: string;
  /** 密码哈希（含算法、盐与参数的编码串），禁止存明文 */
  passwordHash: string;
  /** 头像，相对 App 私有目录的路径，如 public/user/avatar/avatar.png */
  avatar: string;
  /** 创建时间 */
  createTime: Date;
  /** 最后登录时间 */
  lastLoginTime: Date;
  /** 密码最后修改时间 */
  passwordUpdatedTime: Date;
}

/**
 * 验证状态
 *
 * 用于登录失败限流；密码哈希记录在 User 中。
 */
interface SecurityState {
  /**
   * 连续验证失败次数
   *
   * @default 0
   */
  failedAttempts: number;
  /** 锁定截止时间，未锁定时缺省 */
  lockedUntil?: Date;
}

/**
 * Android 端设置
 *
 * 保存在 App 私有目录，卸载即清空。
 */
interface AndroidSettings {
  /**
   * 后台回前台的重新验证延迟
   *
   * @default 120
   */
  lockDelaySeconds: lockDelaySeconds;
  /**
   * 是否启用指纹/人脸门锁
   *
   * 以配置管理的 `security.biometric` 为准；本字段只表示本机缓存值。
   *
   * @default false
   */
  biometricLockEnabled: boolean;
}

/**
 * PC 端设置
 *
 * 保存在全局用户目录 .video-keeper/config.json，卸载重装不丢失。
 */
interface PCSettings {
  /** resource 目录绝对路径，未设置时缺省 */
  resourcePath?: string;
  /**
   * 实际监听端口
   *
   * 启动时由系统分配空闲端口（listen 0），监听成功后回写；未监听时缺省，不是固定配置。
   */
  syncPort?: number;
  /**
   * 连续登录失败达到该次数后锁定
   *
   * @default 5
   */
  maxLoginAttempts: number;
  /**
   * 锁定时长（分钟）
   *
   * @default 5
   */
  lockoutMinutes: number;
  /**
   * 同步完成 / 失败时发 Windows 通知
   *
   * @default true
   */
  notifySync: boolean;
  /**
   * 抓取完成 / 失败时发 Windows 通知
   *
   * @default true
   */
  notifyCrawl: boolean;
}
```
