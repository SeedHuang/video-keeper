# 类型定义 · PC 端

PC（Electron）端专属类型的落点。跨端实体不在本目录重复定义。

## 当前状态

PC 端目前没有独立的组件与页面类型文档：Electron 界面尚未按页面拆分设计，已有契约只有配置与会话。

| 类型 | 位置 | 说明 |
|---|---|---|
| `PCSettings` | [../user.md](../user.md) | resource 路径、监听端口、登录锁定阈值 |
| `User` / `SecurityState` | [../user.md](../user.md) | 账号与失败限流，PC 是账号权威 |

共享实体：

- [IP 层](../ip.md)
- [文件层](../file.md)
- [用户与设置层](../user.md)

## 目录约定

平台专属类型放各自目录，跨端实体留根：

```
types/
├─ ip.md / file.md / user.md     跨端共享
├─ android/                      Android 专属（已建）
│  ├─ components/card.md
│  ├─ ui.md
│  └─ pages.md
└─ pc/                           PC 专属（本目录）
   ├─ index.md                   本文件
   ├─ components/                待建：Electron 端组件类型
   └─ pages/                     待建：资源管理、同步、账号等页面契约
```

- 新增 PC 页面或组件时，在本目录建文件，**不往 `types/android` 里塞**，也不在两端复制同一结构。
- 若某结构两端确实一致，先上移到根目录成为跨端实体，再各自引用。

## 待建清单

| 待建 | 触发条件 |
|---|---|
| `pc/components/*.md` | Electron 端组件（列表、对话框、状态卡）开始实现 |
| `pc/pages/*.md` | 资源管理、同步状态、账号与绑定页面进入设计 |
| `pc/sync.md` | PC 同步状态需要给界面提供只读快照时（当前在 [../servcies/pc/sync/index.md](../../servcies/pc/sync/index.md) 内描述） |
