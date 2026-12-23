// 自动生成，勿手改（源：packages/protocol/src/errors.json）
export const KeeperErrorCode = {
  E_AUTH_REQUIRED: { code: 1001, message: '需要登录' },
  E_AUTH_LOCKED: { code: 1002, message: '账号已锁定' },
  E_SYNC_BUSY: { code: 2001, message: '同步忙' },
  E_SYNC_REJECTED: { code: 2002, message: '文件被拒收' },
  E_INTERNAL: { code: 9000, message: '内部错误' },
} as const
export type KeeperErrorCode = typeof KeeperErrorCode[keyof typeof KeeperErrorCode]
