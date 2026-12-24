// 自动生成，勿手改（源：packages/protocol/src/errors.json）
package com.keeper.core

enum class KeeperErrors(val code: Int, val message: String) {
    E_BAD_CREDENTIAL(1001, "用户名或密码不正确"),
    E_LOCKED(1002, "已锁定"),
    E_GRANT_EXPIRED(1003, "许可已过期"),
    E_GRANT_USED(1004, "许可已使用"),
    E_QR_EXPIRED(1005, "二维码已过期"),
    E_ACCOUNT_MISMATCH(1006, "账号不一致"),
    E_DEVICE_LIMIT(1007, "绑定设备已达上限"),
    E_TOKEN_EXPIRED(1008, "会话已过期"),
    E_SESSION_REPLACED(1009, "账号已在另一台手机登录"),
    E_NOT_BOUND(1010, "手机未绑定本机"),
    E_NOT_SAME_NETWORK(1011, "不在同一网络"),
    E_VERSION_MISMATCH(1012, "版本不匹配"),
    E_NOT_LOGGED_IN(1013, "尚未登录"),
    E_PATH_NOT_FOUND(1014, "路径不存在"),
    E_PATH_NOT_ALLOWED(1015, "这个位置不能作为资源目录"),
    E_REJECTED(2001, "文件被拒收"),
    E_OFFSET(2002, "断点位置不符"),
    E_HASH_MISMATCH(2003, "文件校验失败"),
    E_SOURCE_EXISTS(3001, "同名配方已存在"),
    E_SOURCE_STALE(3002, "配方已被改动，请刷新后重试"),
    E_RECIPE_INVALID(3003, "配方格式不正确"),
    E_SIDECAR_DOWN(3004, "抓取服务未启动"),
    E_PROVIDER_AUTH(3005, "字幕服务凭证无效"),
    E_QUOTA_EXCEEDED(3006, "字幕配额已用尽"),
    E_JOB_NOT_FOUND(3007, "抓取任务不存在"),
    E_UNSUPPORTED(3008, "当前引擎尚未支持"),
    E_INTERNAL(9000, "内部错误")
}
