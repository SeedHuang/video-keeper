# 类型定义 · PC 面板与容器

页面内容区的三种容器：**面板**（分组外壳）、**统计卡**（概览计数）、**抽屉**（详情与编辑）。三者都只描述结构与动作，不承载业务字段。

```typescript
/**
 * 面板
 *
 * 概览的每块、设置的分组、资源页的列表区都用它做外壳；
 * 面板内放什么由页面决定，面板不感知列表或表单。
 */
interface PanelVM {
  id: string;
  /** 面板标题；不传则不渲染标题行 */
  title?: string;
  /** 一行副标题：口径、更新时间、来源 */
  subtitle?: string;
  /** 右侧动作，按顺序渲染 */
  actions?: ActionVM[];
  /** 是否可折叠；折叠态是本地界面态，不写配置 */
  collapsible?: boolean;
}

/**
 * 统计卡
 *
 * 概览专用：数值由服务格式化好（含单位），页面不再算百分比或换算。
 */
interface StatCardVM {
  id: string;
  label: string;
  /** 已格式化的主值，如「1,284」「2.4 TB」 */
  value: string;
  /** 副文案：口径说明或变化量 */
  hint?: string;
  /** 语义色调：默认 / 提醒 / 危险 */
  tone?: "default" | "warn" | "danger";
  /** 点击去处，如「查看全部」 */
  action?: ActionVM;
}

/**
 * 内容工具条
 *
 * 列表区顶部：搜索框 + 筛选 chip + 分段切换 + 右侧动作。
 * 资源管理与抓取页共用，不各写一套。
 */
interface ContentToolbarVM {
  search?: {
    value: string;
    placeholder: string;
  };
  /** 类型 / 状态筛选 */
  filters?: FilterChipVM[];
  /** 分段切换：按作品 / 按文件 */
  segments?: TabVM[];
  /** 右侧动作：添加文件、开始抓取、重建索引 */
  actions: ActionVM[];
}

/**
 * 右侧抽屉
 *
 * 详情、编辑、批量操作都在抽屉里完成，不跳二级路由。
 * 同一时刻只允许一个抽屉。
 */
interface DrawerVM {
  id: string;
  title: string;
  subtitle?: string;
  /** 宽度（像素）；缺省 420 */
  width?: number;
  /** 底部动作：保存、删除、解除 */
  actions?: ActionVM[];
  /** 有未保存修改时为 true，关闭先确认 */
  dirty?: boolean;
}
```

## 使用约定

- **一页一个抽屉**：打开新的先关旧的；抽屉不遮侧栏，保证还能切页。
- **面板不嵌套超过两层**：概览里「面板 → 列表」，不再套第三层卡片。
- **统计卡只读**：数值与口径都由服务给，点击只做跳转，不在卡上编辑。
- **工具条唯一**：同一页只出现一条 `ContentToolbarVM`；筛选 chip 与搜索共用一套查询。
- **折叠不持久化**：面板与侧栏的折叠态都只在本次会话有效。
- **抽屉里的危险操作**：删除、解除拒收必须用 `ConfirmVM`，且文案写明后果。

## 与其它文档

| 文档 | 关系 |
|---|---|
| [../../ui.md](../../ui.md) | `ActionVM`、`FilterChipVM`、`TabVM` |
| [table.md](table.md) | 面板与工具条下方的内容表格 |
| [feedback.md](feedback.md) | 抽屉内危险操作的确认弹窗 |
| [../pages.md](../pages.md) | 概览、资源管理、抓取、设置页的容器组合 |
