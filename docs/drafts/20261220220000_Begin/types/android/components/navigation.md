# 类型定义 · 导航与标题栏

底部导航与二级页面标题栏的数据契约。布局与转场规则见 [layout/index.md](../../../ui/android/pages/layout/index.md)。

```typescript
/**
 * 底部导航项 id
 *
 * 五项固定、顺序固定：首页 / 视频 / 音频 / 同步 / 设置。
 */
type NavId = "home" | "video" | "sound" | "sync" | "settings";

/**
 * 底部导航项
 */
interface BottomNavItemVM {
  id: NavId;
  /** 文案 */
  label: string;
  /** 图标资源名，如 `ic_settings` */
  icon: string;
  /** 是否当前 Tab */
  selected: boolean;
  /**
   * 是否处于运行态
   *
   * 只有「同步」项会为 true：任务在跑（含连接中）时图标匀速旋转；
   * 暂停 / 完成 / 失败 / 取消时回 false。
   */
  running?: boolean;
  /** 角标数量；≥ 1 才显示，缺省不显示 */
  badge?: number;
}

/**
 * 底部导航
 */
interface BottomNavVM {
  /** 固定 5 项，顺序不随状态变化 */
  items: BottomNavItemVM[];
}

/**
 * 标题栏
 *
 * 一级页面无返回键；二级页面有返回键 + 标题，可选右侧动作。
 */
interface TopBarVM {
  /** 标题；一级页面通常为页面名 */
  title?: string;
  /** 是否显示返回键 */
  showBack: boolean;
  /** 右侧动作，按顺序渲染；空则不占位 */
  actions?: ActionVM[];
  /** 标题下方的副标题或状态文案，如倒计时 */
  subtitle?: string;
}
```

## 使用约定

- **运行态与页面无关**：`running` 只看同步任务在不在跑，不看当前是否在同步 Tab。
- **只改旋转**：`running` 不改变图标颜色、不加发光；选中底与旋转可同时存在。
- **减少动态效果**：`running` 时改为图标右上角 6dp 青点常亮，数据不变，只换表现。
- **标题栏动作**：用 `ActionVM`（`ui.md`），不新增按钮类型；二级页面 `showBack` 必为 true。
- **角标只表达数量**：不表达状态；状态由 `running` 与选中态表达。

## 与其它文档

| 文档 | 关系 |
|---|---|
| [ui.md](../ui.md) | `ActionVM` |
| [layout/index.md](../../../ui/android/pages/layout/index.md) | 底部导航五项、同步项运行态、Tab 切换与二级页面布局 |
| [icon.md](icon.md) | 图标资源与尺寸 |
