# antd 覆写与差异例外表

> 用法：每条覆写一行；B2/B3 出口逐行签收。列口径：目标类 / antd 组件 / 旧样式来源 / 覆写位置 / 差异原因。

| 目标类 | antd 组件 | 旧样式来源 | 覆写位置 | 差异原因 |
|---|---|---|---|---|
| `.btn` | Button | `apps/pc/src/renderer/ui/components.css` | `apps/pc/web/src/styles/components.css` | 保留切角，antd 默认圆角关成 0 |
