# 类型定义 · 反馈组件

提示（Toast）、确认（Alert）、确认取消（Confirm）三类反馈的数据契约。样式与文案规则见 [FeedBack/index.md](../../../ui/android/components/FeedBack/index.md)，本文件只定义「一次反馈请求长什么样」。

```typescript
/**
 * 反馈色调
 *
 * 与视觉四态一一对应：成功（绿）、警告（黄）、错误（红）、消息（青）。
 */
type FeedbackTone = "success" | "warning" | "error" | "info";

/**
 * 提示默认停留时长（毫秒）
 *
 * 错误停留最久且带关闭键；平台不支持背景模糊时视觉提升不透明度，时长不变。
 */
const TOAST_DURATION_MS: Record<FeedbackTone, number> = {
  success: 2000,
  warning: 3000,
  error: 4000,
  info: 2400,
};

/**
 * 提示（消息浮层）
 *
 * 不打断、不拦截触摸（除关闭键），最多同时 3 条，同类合并计数。
 */
interface ToastVM {
  /** 稳定 id；同类合并时沿用最早一条的 id */
  id: string;
  tone: FeedbackTone;
  /** 单行优先，最多两行 */
  message: string;
  /** 停留时长；`0` 表示常驻，等用户关闭 */
  durationMs: number;
  /** 是否显示关闭键；错误态为 true */
  dismissible: boolean;
  /** 同类合并计数，如「已删除 3 个文件」；缺省不显示数量 */
  count?: number;
}

/**
 * Dialog 基类
 *
 * Alert 与 Confirm 共用外壳：id、标题、正文、确认按钮文案与色调。
 * 只有「是否有取消」与「标题 / 色调是否必填」不同，子类型各自收窄。
 */
interface DialogBaseVM {
  /** 稳定 id，用于替换与关闭 */
  id: string;
  /** 标题；Alert 可缺省，Confirm 必填 */
  title?: string;
  /** 正文：原因与下一步，或后果与不可逆性 */
  message: string;
  /** 确认按钮文案，写具体动作或去处 */
  confirmLabel: string;
  /** 按钮色调：主色青 / 危险红 */
  tone?: "primary" | "danger";
}

/**
 * 确认弹窗（单按钮）
 *
 * 用于「告知 + 点头」；按钮文案写具体去处（知道了 / 去同步 / 去设置）。
 */
interface AlertVM extends DialogBaseVM {
  kind: "alert";
  /** 缺省主色青 */
  tone?: "primary" | "danger";
}

/**
 * 确认取消弹窗（双按钮）
 *
 * 用于「做不做」：取消永远在左、永远不变红。
 */
interface ConfirmVM extends DialogBaseVM {
  kind: "confirm";
  /** 要做的动作，如「删除 3 个文件」 */
  title: string;
  /** 取消按钮文案；缺省「取消」 */
  cancelLabel?: string;
  /** 危险操作为 `danger`（红色填充），普通操作为 `primary` */
  tone: "primary" | "danger";
}

/**
 * 任一 Dialog
 *
 * 同一时刻只允许一个；后到替换先到，被替换的按取消处理。
 */
type DialogVM = AlertVM | ConfirmVM;

/**
 * 一次反馈请求
 *
 * 页面只产出这个结构，由反馈容器决定渲染与排队。
 */
type FeedbackRequest =
  | { kind: "toast"; toast: ToastVM }
  | { kind: "alert"; alert: AlertVM }
  | { kind: "confirm"; confirm: ConfirmVM };
```

## 使用约定

- **选择顺序**：不需要用户回应 → Toast；需要知道 → Alert；需要决定 → Confirm。
- **不叠加**：同一时刻最多 1 个 Dialog；Toast 最多 3 条，第 4 条挤掉最旧。
- **Dialog 优先**：Dialog 打开时新 Toast 延后到 Dialog 关闭后再显示。
- **合并同类**：同一文案的 Toast 只更新时间与 `count`，不追加新条。
- **危险操作**：`tone = "danger"` 且确认按钮写动词；取消不做二次确认。
- **按钮文案**：Alert 写去处（「去同步」），Confirm 写动作（「删除」），都不写「确定」。

## 与其它文档

| 文档 | 关系 |
|---|---|
| [FeedBack/index.md](../../../ui/android/components/FeedBack/index.md) | 形态、动效、对比度与全站场景清单 |
| [card.md](card.md) | 按钮与切角的视觉基准 |
| [layout/index.md](../../../ui/android/pages/layout/index.md) | 按住 / 松开与动效曲线 |
