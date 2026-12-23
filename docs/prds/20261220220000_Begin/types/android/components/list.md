# 类型定义 · 列表组件

列表的**容器状态**：首屏形态、底部加载状态、选中态。数据分页、栅格与卡片字段不在这里重复：

- 分页数据用 [ui.md](../ui.md) 的 `ListBlock<T>`
- 栅格、列数与卡片生命周期信号见 [card.md](card.md) 的「列表栅格」与「列表转发给卡片的生命周期信号」
- 节点（卡片 / 紧凑行 / 图标按钮）见 [card.md](card.md)

```typescript
/**
 * 列表首屏形态
 *
 * - `skeleton`：首次加载，按卡片实际尺寸画灰块，不显示 spinner
 * - `ready`：有数据
 * - `empty`：请求成功但没有数据，展示 EmptyVM
 * - `error`：首屏失败，保留空列表 + 重试
 */
type ListPhase = "skeleton" | "ready" | "empty" | "error";

/**
 * 列表底部状态
 *
 * - `none`：不显示底部（短列表、一屏读完）
 * - `loading`：加载下一页，spinner + 「加载中」
 * - `end`：到底，「没有更多了」，不再请求
 * - `error`：「加载失败 · 重试」，只重试当前页
 */
type ListFooterState = "none" | "loading" | "end" | "error";

/**
 * 列表底部
 */
interface ListFooterVM {
  state: ListFooterState;
  /** 覆盖默认文案；缺省用「加载中」「没有更多了」「加载失败 · 重试」 */
  text?: string;
}

/**
 * 列表选中态
 *
 * 存储管理的多选、紧凑行的单选共用；`selectedIds` 是稳定 id，不用下标。
 */
interface ListSelectionVM {
  mode: "none" | "single" | "multiple";
  selectedIds: string[];
  /** 批量上限；存储管理不限制，缺省不限制 */
  maxSelected?: number;
}

/**
 * 列表容器状态
 *
 * 与 `ListBlock<T>`（数据）组合使用，不替代它：
 * `ListBlock` 管查询与分页结果，本类型管骨架、空态、底部与选中。
 */
interface ListChromeVM {
  phase: ListPhase;
  footer: ListFooterVM;
  selection?: ListSelectionVM;
  /** `phase = empty` 时展示 */
  empty?: EmptyVM;
  /** `phase = error` 时展示 */
  error?: ErrorVM;
}
```

## 使用约定

- **首屏不闪空态**：第一页返回前保持 `skeleton`，不先渲染「没有内容」。
- **加载更多不阻塞**：`footer.state = loading` 时已有内容照常滚动，不盖整页 loading。
- **到底与空态不同**：`end` 是「有数据且到底」，`empty` 是「一条都没有」，两者文案不同。
- **去重按稳定 id**：追加下一页时按节点 id 去重，保持服务端顺序，不在客户端重排。
- **选中不写进节点**：节点只接收 `selected` 布尔值，选中集合由列表持有。

## 与其它文档

| 文档 | 关系 |
|---|---|
| [card.md](card.md) | 栅格 `ListGridConfig`、生命周期信号、节点类型 |
| [ui.md](../ui.md) | `ListBlock<T>`、`EmptyVM`、`ErrorVM` |
| [list/index.md](../../../ui/android/components/list/index.md) | 列表的视觉与加载规则 |
