# 类型定义 · 反馈组件

提示（Toast）、告知（Alert）、确认取消（Confirm）的数据契约。**结构已上移到** [跨端视图基元](../../ui.md)：`FeedbackTone`、`ToastVM`、`DialogBaseVM`、`AlertVM`、`ConfirmVM`、`DialogVM`、`FeedbackRequest` 只有一份，本文件不重复声明。

本文件只保留 Android 侧的**停留时长**与使用约定；样式与文案规则见 [FeedBack/index.md](../../../ui/android/components/FeedBack/index.md)。

```typescript
/**
 * 提示默认停留时长（毫秒）
 *
 * 平台常量，不放进跨端结构：错误停留最久且带关闭键；
 * 不支持背景模糊时提升不透明度，时长不变。
 */
const TOAST_DURATION_MS: Record<FeedbackTone, number> = {
  success: 2000,
  warning: 3000,
  error: 4000,
  info: 2400,
};
```

## 使用约定

- **选择顺序**：不需要用户回应 → Toast；需要知道 → Alert；需要决定 → Confirm。
- **不叠加**：同一时刻最多 1 个 Dialog；Toast 最多 3 条，第 4 条挤掉最旧。
- **Dialog 优先**：Dialog 打开时新 Toast 延后到 Dialog 关闭后再显示。
- **合并同类**：同一文案的 Toast 只更新时间与 `count`，不追加新条。
- **危险操作**：`tone = "danger"` 且确认按钮写动词；取消不做二次确认。
- **按钮文案**：Alert 写去处（「去同步」），Confirm 写动作（「删除」），都不写「确定」。
- **位置由平台定**：Android 从底部出现；PC 从窗口右下出现，结构不变。

## 与其它文档

| 文档 | 关系 |
|---|---|
| [跨端视图基元](../../ui.md) | `ToastVM` / `DialogVM` / `FeedbackRequest` 的唯一定义 |
| [FeedBack/index.md](../../../ui/android/components/FeedBack/index.md) | 形态、动效、对比度与全站场景清单 |
| [card.md](card.md) | 按钮与切角的视觉基准 |
| [layout/index.md](../../../ui/android/pages/layout/index.md) | 按住 / 松开与动效曲线 |
