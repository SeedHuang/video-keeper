# 类型定义 · PC 数据表格

资源、任务、结果、拒收记录都用表格呈现。本文件定义**列、排序、勾选**三块；分页与加载态复用 [跨端视图基元](../../ui.md) 的 `ListBlock` / `PageQuery`，不另造一套。

```typescript
/**
 * 单元格渲染方式
 *
 * 列只声明「怎么渲染」，不做格式化逻辑：字节、时长、路径由渲染层统一处理。
 */
type TableCellKind =
  | "text"
  | "size"
  | "duration"
  | "badge"
  | "path"
  | "actions";

/**
 * 列
 *
 * `key` 对应行对象字段；`actions` 列的 key 固定为 `__actions`。
 */
interface TableColumnVM {
  /** 字段名，或 `__actions` */
  key: string;
  /** 表头文案 */
  label: string;
  /** 列宽（像素）；缺省按内容自适应 */
  width?: number;
  /** 对齐；数值列一律右对齐 */
  align?: "left" | "right" | "center";
  /** 是否可排序 */
  sortable?: boolean;
  /** 单元格渲染方式；缺省 `text` */
  cell?: TableCellKind;
  /** 窗口宽度小于该值时隐藏此列 */
  hideBelow?: number;
}

/**
 * 排序
 *
 * 只改查询参数后重新拉取，不在本地排；多列排序不支持。
 */
interface TableSortVM {
  key: string;
  direction: "asc" | "desc";
}

/**
 * 勾选
 *
 * 只对当前页生效：翻页或改筛选即清空，不维护跨页选择集。
 */
interface TableSelectionVM {
  selectedCount: number;
  /** 当前页是否全选 */
  allSelected: boolean;
  /** 当前页是否部分选中（表头显示半选） */
  someSelected: boolean;
}

/**
 * 表格块
 *
 * 行必须自带稳定 `id`；分页、空态、错误态全部来自 `ListBlock`。
 */
interface TableBlockVM<T extends { id: string }> extends ListBlock<T> {
  columns: TableColumnVM[];
  sort?: TableSortVM;
  selection?: TableSelectionVM;
  /** 行密度；资源列表用 `compact`，结果确认用 `default` */
  density?: "compact" | "default";
  /** 行展开：按作品视图展开子物料 */
  expandable?: boolean;
}
```

## 使用约定

- **列不超过 7 个**：更多信息进右侧抽屉，不靠横向滚动堆列。
- **排序不本地做**：点表头只改 `TableSortVM` 并重新查询，保证与服务端分页一致。
- **勾选不跨页**：翻页、改筛选、改视图即清空；危险操作的工具条必须显示选中数量。
- **展开行按需拉取**：`expandable` 为真时，首次展开才请求子项，不预加载全表。
- **表头吸顶、行高固定**：`compact` 行高一致，避免名称长短导致跳动。
- **空态与错误态**：一律走 `ListBlock.empty` / `ListBlock.error`，表格自身不渲染空文案。
- **数值对齐**：`size` / `duration` 右对齐并用等宽数字，便于纵向比对。

## 与其它文档

| 文档 | 关系 |
|---|---|
| [../../ui.md](../../ui.md) | `ListBlock`、`PageQuery`、`PageResult`、`EmptyVM`、`ErrorVM` |
| [panel.md](panel.md) | 表格外的容器、工具条与抽屉 |
| [../pages.md](../pages.md) | 资源管理、抓取、同步页面的表格块 |
| [../index.md](../index.md) | `StorageRowVM` 等行结构 |
