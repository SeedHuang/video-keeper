# 类型定义 · PC 反馈组件

提示、告知、确认的结构**全部复用** [跨端视图基元](../../ui.md)：`FeedbackTone`、`ToastVM`、`DialogBaseVM`、`AlertVM`、`ConfirmVM`、`DialogVM`、`FeedbackRequest`，本文件不重复声明。

本文件只补 PC 特有的两件事：**长任务进度**与**出现位置 / 停留时长**。

```typescript
/**
 * 长任务进度
 *
 * 用于超过一瞬的操作：重建分片、批量导入、抓取任务、字幕补全。
 * 小操作（删除一条、改一个开关）不要用它，用 Toast + 按钮忙碌态即可。
 */
interface ProgressVM {
  id: string;
  /** 一行文案，如「正在重建 ipinfo 分片」 */
  label: string;
  /** 已完成量；总量未知时缺省 */
  done?: number;
  total?: number;
  /** 计量单位：文件条数 / 字节 */
  unit: "items" | "bytes";
  state: "running" | "paused" | "failed" | "done";
  /** 暂停 / 继续 / 取消；`done` 时为空 */
  actions?: ActionVM[];
  /** 失败原因，仅 `failed` 有值 */
  error?: string;
}

/**
 * 提示停留时长（毫秒）
 *
 * 桌面端可稍长：用户视线不一定在提示出现的位置。
 */
const PC_TOAST_DURATION_MS: Record<FeedbackTone, number> = {
  success: 2400,
  warning: 3600,
  error: 5000,
  info: 2800,
};
```

## 使用约定

| 项 | 约定 |
|---|---|
| 位置 | Toast 固定在窗口右下，最多 3 条纵向堆叠；Dialog 居中模态 |
| 打断 | Toast 不抢焦点；Dialog 打开时禁止操作背后内容 |
| 模态 | 同一时刻只允许一个 Dialog；后到替换先到，被替换按取消处理 |
| 危险确认 | 删除、解除拒收、切换资源目录必须 `ConfirmVM` + `tone="danger"` |
| 长任务 | 超过一瞬才显示 `ProgressVM`；可暂停的必须有暂停键，可取消的必须有取消键 |
| 失败 | `failed` 必须给原因与下一步（重试 / 去设置），不只写「失败」 |
| 不叠加 | 同一操作不在 Toast 与 Dialog 里重复告知结果 |

- Dialog 的按钮顺序与跨端结构一致：取消在左、确认在右；危险操作的确认键写动词，不写「确定」。
- `ProgressVM` 只描述进度，不承载业务结果；完成后的结果仍用 Toast 或页面状态表达。
- 关闭窗口或退出应用时若仍有 `running` 任务，按 [PC 抓取服务](../../../servcies/pc/crawler/index.md) 的三选一弹窗处理，不静默丢弃。

## 与其它文档

| 文档 | 关系 |
|---|---|
| [../../ui.md](../../ui.md) | `ToastVM` / `DialogVM` / `FeedbackRequest` 的唯一定义 |
| [../../android/components/feedback.md](../../android/components/feedback.md) | 对端：相同的结构，不同的停留时长与位置 |
| [panel.md](panel.md) | 抽屉内的确认弹窗 |
| [../pages.md](../pages.md) | 各页面的反馈场景 |
| [../../../servcies/pc/crawler/index.md](../../../servcies/pc/crawler/index.md) | 退出时的三选一弹窗 |
