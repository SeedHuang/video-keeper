// 自动生成，勿手改（源：packages/protocol/src/errors.json）
export const KeeperErrorCode = {
  E_BAD_CREDENTIAL: { code: 1001, message: '用户名或密码不正确' },
  E_LOCKED: { code: 1002, message: '已锁定' },
  E_GRANT_EXPIRED: { code: 1003, message: '许可已过期' },
  E_GRANT_USED: { code: 1004, message: '许可已使用' },
  E_QR_EXPIRED: { code: 1005, message: '二维码已过期' },
  E_ACCOUNT_MISMATCH: { code: 1006, message: '账号不一致' },
  E_DEVICE_LIMIT: { code: 1007, message: '绑定设备已达上限' },
  E_TOKEN_EXPIRED: { code: 1008, message: '会话已过期' },
  E_SESSION_REPLACED: { code: 1009, message: '账号已在另一台手机登录' },
  E_NOT_BOUND: { code: 1010, message: '手机未绑定本机' },
  E_NOT_SAME_NETWORK: { code: 1011, message: '不在同一网络' },
  E_VERSION_MISMATCH: { code: 1012, message: '版本不匹配' },
  E_NOT_LOGGED_IN: { code: 1013, message: '尚未登录' },
  E_PATH_NOT_FOUND: { code: 1014, message: '路径不存在' },
  E_PATH_NOT_ALLOWED: { code: 1015, message: '这个位置不能作为资源目录' },
  E_REJECTED: { code: 2001, message: '文件被拒收' },
  E_OFFSET: { code: 2002, message: '断点位置不符' },
  E_HASH_MISMATCH: { code: 2003, message: '文件校验失败' },
  E_INTERNAL: { code: 9000, message: '内部错误' },
} as const
export type KeeperErrorCode = typeof KeeperErrorCode[keyof typeof KeeperErrorCode]
