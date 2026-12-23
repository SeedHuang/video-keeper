# 类型定义 · PC 导航与标题条

Electron 的**外壳契约**：左侧导航、顶部标题条、全局提示条。页面骨架 `PcLayoutPageData` 由 [页面契约](../pages.md) 组合这三块，本文件只定义组件本身。

```typescript
/**
 * 侧栏导航项
 *
 * 固定五项，不随权限或状态增减；`badge` 合并待确认与失败计数。
 */
interface PcNavItemVM {
  /** 同时是路由 id */
  id: "overview" | "library" | "crawler" | "sync" | "settings";
  label: string;
  /** 图标名，取图标清单的稳定键 */
  icon: string;
  /** ≥ 1 才显示；`> 99` 显示 `99+` */
  badge?: number;
  /** 后台是否有任务在跑（抓取 / 重建分片） */
  running?: boolean;
}

/**
 * 侧栏
 *
 * 可折叠为图标轨；折叠状态是本地界面态，不写配置、不同步。
 */
interface SideNavVM {
  items: PcNavItemVM[];
  /** 当前选中项 */
  activeId: string;
  /** 是否折叠为图标轨 */
  collapsed: boolean;
  /** 底部固定动作：设置入口之外的帮助 / 退出 */
  footer?: ActionVM[];
}

/**
 * 顶部标题条
 *
 * 标题跟页面走；右侧动作按页面给，不预置全站按钮。
 */
interface PcTopBarVM {
  title: string;
  /** 一行副标题：当前目录、设备名、同步状态 */
  subtitle?: string;
  /** 右侧动作，按顺序渲染 */
  actions: ActionVM[];
}

/**
 * 全局提示条
 *
 * 只用于「整页受影响」的事：目录缺失、防火墙拦截、会话失效。
 * 局部的成败用 Toast，不要抢这条。
 */
interface NoticeVM {
  id: string;
  tone: "info" | "warn" | "danger";
  text: string;
  /** 可执行去处，如「去设置」「重新检测」 */
  action?: ActionVM;
  /** 是否允许关闭；`danger` 必须允许 */
  dismissible?: boolean;
}
```

## 使用约定

- **五项固定**：概览 / 资源 / 抓取 / 同步 / 设置；新增功能先并入已有页，不轻易加第六项。
- **不嵌套导航**：详情走右侧抽屉，不进二级路由，侧栏选中项不变。
- **徽标只表达「有事等你」**：待确认结果、失败任务、未处理拒收；纯数量统计不上徽标。
- **运行态**：`running` 只驱动呼吸点，不改颜色、不弹提示。
- **标题条不放搜索**：全局搜索在资源页内，避免标题条承载业务。
- **提示条可关闭**：`danger` 必须允许关闭，但关闭后下次启动仍会出现直到问题解决。

## 与其它文档

| 文档 | 关系 |
|---|---|
| [../pages.md](../pages.md) | `PcLayoutPageData` 组合本文件三块 |
| [table.md](table.md) | 内容区的表格 |
| [panel.md](panel.md) | 内容区的面板与抽屉 |
| [../../ui.md](../../ui.md) | `ActionVM` |
