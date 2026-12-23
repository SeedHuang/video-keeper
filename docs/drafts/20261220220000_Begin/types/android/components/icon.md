# 类型定义 · 图标

图标的**使用契约**：引用哪个资源、多大、什么颜色态。资源清单（51 个、来源与 `viewBox`）在 [icons/index.md](../../../ui/android/components/icons/index.md)，本文件不重复登记图标。

```typescript
/**
 * 图标尺寸档
 *
 * - `16`：行内图标、标签框内
 * - `20`：按钮、播放设置、状态指示
 * - `24`：底部导航、播放器主控、标题栏
 */
type IconSize = 16 | 20 | 24;

/**
 * 图标颜色态
 *
 * - `default`：60% 白
 * - `active`：激活青
 * - `danger`：危险红
 * - `disabled`：40% 透明
 */
type IconTone = "default" | "active" | "danger" | "disabled";

/**
 * 一次图标使用
 *
 * `name` 必须来自图标清单（`ic_<用途>`），不在页面里临时拼路径。
 */
interface IconVM {
  /** 资源名，如 `ic_movie`、`ic_toast_success` */
  name: string;
  /** 尺寸档 */
  size: IconSize;
  /** 颜色态；缺省 `default` */
  tone?: IconTone;
}
```

## 使用约定

- **一图一义**：同一含义只用一个资源名；新增图标先补清单再引用。
- **不改品牌标志**：HDR / 杜比按清单的裁剪 `viewBox` 与固定色使用，不另行加粗或改比例。
- **按钮内图标**：统一 12dp、文字左侧、间距 5dp，不因按钮高度放大。
- **图标不承载状态文字**：状态靠颜色与勾选表达，不叠加文案。
- 尺寸与颜色令牌来自 [designtoken/index.md](../../../ui/android/designtoken/index.md)。

## 与其它文档

| 文档 | 关系 |
|---|---|
| [icons/index.md](../../../ui/android/components/icons/index.md) | 资源清单、来源、`viewBox`、尺寸 |
| [card.md](card.md) | 类型图标、品牌标签、同步卡按钮图标 |
| [designtoken/index.md](../../../ui/android/designtoken/index.md) | 颜色与尺寸令牌 |
