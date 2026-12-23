// 自动生成，勿手改（源：packages/protocol/src/errors.json）
package com.keeper.core

enum class KeeperErrors(val code: Int, val message: String) {
    E_AUTH_REQUIRED(1001, "需要登录"),
    E_AUTH_LOCKED(1002, "账号已锁定"),
    E_SYNC_BUSY(2001, "同步忙"),
    E_SYNC_REJECTED(2002, "文件被拒收"),
    E_INTERNAL(9000, "内部错误")
}
