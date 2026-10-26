# 复验 M 线 · W3：跨域持有与组合

> **线 / 阶段**：M / R1。**基线**：`538e391`。不盲推，说明见 [W0](./W0_open_markers.md) 页首。
> **范围**：core/00 §4.1 持有矩阵（主表 9 行 × 9 列 = 81 格，补充列表 9 行 × 5 列 = 45 格）；next/00 §1.7.1 组合矩阵（10 × 7 = 70 格）；25 个跨域场景。
> **统计**：196 格、25 个场景；**0 🔴 / 0 🟠 / 1 🟡**。另有 2 个场景依赖 W9（M-W9/D-3、D-4）。

## 1. 持有矩阵主表（81 格）

逐格对照专卷。“一致”表示格值与专卷条文相同，码与条件齐全。

| 引用者行 | 9 格结论 | 备注 |
| :--- | :--- | :--- |
| 栈绑定 | 9/9 一致 | — |
| `heap T` 字段 | 9/9 一致 | guard 格 ⚠️：`heap` 树本身是树形存储；宿主再进入非树存储时，由 `ContainsGuard` 递归拦截（next/05 §5.3） |
| `gc T` 字段 | 9/9 一致 | `heap U` / `String` / `Vec` 格 ✅；借用这些字段时受 next/03 §8.6 访问独占约束——矩阵管的是持有，不是借用 |
| Arena 对象字段 | 9/9 一致 | 与 next/04 §6.2 逐格相同 |
| `static` | 9/9 结论一致 | `heap U`、`gc U`、`handle T`、`arena T`、guard 五个 ❌ 格未写码（应为 `E0704`）→ **M-W3/D-1 🟡** |
| `@tls static` | 9/9 一致 | `arena T` ⚠️、guard `E0335` 与 next/04 §6.1、next/05 §5.3 一致 |
| 错误载荷 | 9/9 一致 | — |
| 句柄载荷 | 9/9 一致 | `gc U` ✅（整张句柄表为复合根）；guard `E0335` |
| `shared` 载荷 | 9/9 一致 | `Send` / `Sync` 否定按 next/02 §5.1 |

## 2. 持有矩阵补充列（45 格）

| 引用者行 | `gc(weak) U` | `BumpArena` | `shared(m, weak)` | `arena str` | `raw U` |
| :--- | :-: | :-: | :-: | :-: | :-: |
| 栈绑定 | ✅ 一致 | ✅ | ✅ | ✅ | 阶段 4 ✅ |
| `heap` 字段 | ✅ | ✅ | ✅ | ⚠️ ✅ | 阶段 4 ✅ |
| `gc` 字段 | ✅（不入 `trace_fn`） | ✅（不含 `gc`，无钩子问题；合成析构销毁域） | ✅ | ⚠️ ✅ | 阶段 4 ✅ |
| Arena 对象字段 | ✅（与 §6.2 基例一致） | `E0327` ✅ | `E0327` ✅ | ✅ | 阶段 4 ✅ |
| `static` | `E0704` ✅ | `E0704` ✅ | `E0704` ✅（next/02 §5.2 只列 `shared(mode) T`） | `E0704` ✅ | 阶段 4 ✅ |
| `@tls static` | ✅ | ✅ | ✅ | ⚠️ ✅ | 阶段 4 ✅ |
| 错误载荷 | `E0217` ✅ | `E0217` ✅ | `E0217` ✅ | `E0217` ✅ | `E0217` ✅ |
| 句柄载荷 | ✅ | ✅ | ✅ | ⚠️ ✅ | 阶段 4 ✅ |
| `shared` 载荷 | `E0704` ✅ | `E0704` ✅ | ✅ | `E0704` ✅ | `E0704` ✅ |

## 3. 组合矩阵（70 格）

| 外层行 | 7 格结论 | 备注 |
| :--- | :--- | :--- |
| `heap` / `heap?` | 7/7 一致 | — |
| `gc` / `gc?` | 7/7 一致 | 视图格为 `E0203`（取视图另有 `E0215`） |
| `gc(weak)` | 7/7 一致 | `T?` 为 `W0301`，与 next/08 一致 |
| `raw` | 7/7 一致 | 3 个阶段 4 指针；值类型、视图、`dyn`、另一构造器四格有结论 |
| `arena` / `arena('a)` | 7/7 一致 | 值类型须 `ArenaStorable`；`String` 为 `E0327` |
| `arena(mut)` | 7/7 一致 | 视图格为 `E0323`（第 1 条也会推出 `E0203`；`E0323` 是更具体的码，可以接受） |
| `handle` | 7/7 一致 | — |
| `borrow` / `borrow(mut)` | 7/7 一致 | `T?` 为 `W0301`，与 `handle` 行一致 |
| `shared(m)` | 7/7 一致 | 视图格为 `E0704` |
| `shared(m, weak)` | 7/7 一致 | — |

**两矩阵交叉**：arena × `String`、`@tls` × arena、guard 各宿主、`gc(weak)` 入 arena——两表结论一致；表内无 🔬 格。

## 4. 跨域场景（25）

| # | 场景 | 推演 | 结论 |
| :-: | :--- | :--- | :--- |
| 1 | `gc` 对象 O 持 `handle h`，`h` 的载荷持 `gc` 引用指回 O | O 经句柄表根可达；`invalidate` 或域结束第 2.1 步销毁载荷时释放，计数减一 | ✅ |
| 2 | arena 平凡对象持 `handle`，arena 先销毁 | 不触及句柄表 | ✅ |
| 3 | 句柄载荷持 `BumpArena`，`invalidate` 时调用方仍持派生视图 | 延迟释放 | ✅ |
| 4 | `@tls` 持 `BumpArena`；某 `gc` 环持该域的 `arena T` | 第 2.3 步域销毁；第 5 步清扫中的钩子 `get()` 得 `Invalid` | ✅ |
| 5 | `gc` 对象持不带品牌的 `arena T`，arena 先销毁 | `Invalid` | ✅ |
| 6 | `g.doc.find()`，`doc` 为内联品牌宿主 | 登记读访问；别名整体替换 `g.doc` 时冲突 | ✅ |
| 7 | `val r = g.doc.root` 后别名替换 `g.doc` | `r` 已展宽，`get()` 得 `Invalid` | ✅ |
| 8 | `h.get()?.find()`，句柄载荷为 `Document` | guard 读计数挡住 `get_mut` | ✅ |
| 9 | `shared` 载荷含 `Document` | `BumpArena` 为 `¬Send` | `E0704` ✅ |
| 10 | `gc` 对象持冷 `Fiber`，其实参含指回宿主的 `gc` 引用 | 冷帧是根；宿主的追踪与拆边不覆盖帧 | **依赖 M-W9/D-3（🔴）** |
| 11 | 句柄载荷持冷 `Fiber`，其 `own` 实参为 guard | `ContainsGuard(Fiber<…>)` 按类型实参计算为假 | **依赖 M-W9/D-4（🟠）** |
| 12 | `@tls` 持冷 `Fiber`（实参含 `gc`） | 第 2.3 步析构 `@tls`，帧随之释放并撤根 | ✅ |
| 13 | `heap` 对象持 `gc(weak)` 后跨线程发送 | | `E0704` ✅ |
| 14 | arena 对象持指向另一 arena 的 `arena(mut)` | 跨域互指，访问各自校验 | ✅ |
| 15 | `gc A → heap B → gc A` | `trace_fn` 经 MarkStack 穿透 | ✅ |
| 16 | `gc` 对象持 `heap dyn`，具体类型含 `gc` | VTable 带 `trace_fn` / `detach_fn` | ✅ |
| 17 | 句柄载荷持 `gc dyn` | 按表项 `type_id` 追踪到载荷，`gc dyn` 字段是强引用 | ✅ |
| 18 | `heap fn` 捕获 guard | 擦除点 | `E0335` ✅ |
| 19 | 帧内 `Vec<borrow T>` / `@tls Vec<borrow T>` | 前者合法，后者 `E0335` | ✅ |
| 20 | `gc Holder { r: SlotPut<borrow T> }` | 按类型实参归纳 | `E0335` ✅ |
| 21 | 丢弃的 `CompletionFuture<gc Node, E>`，结果已写入 | 结果槽有追踪器 | ✅ |
| 22 | `LocalChannel<gc Node>` 缓冲中的元素 | 覆盖活槽 | ✅ |
| 23 | 错误载荷 `handle T` | | `E0217` ✅ |
| 24 | `shared(mutex) Vec<String>` 跨 worker | `Send` | ✅ |
| 25 | `static NAME: str = "x"` | | `E0203` ✅，fix 指向 `literal` |

## 5. 缺陷

| 编号 | 级别 | 摘要 |
| :--- | :-: | :--- |
| M-W3/D-1 | 🟡 | core/00 §4.1 主表 `static` 行有 5 个 ❌ 格（`heap U`、`gc U`、`handle T`、`arena T`、guard）只写理由、未写码（应为 `E0704`）。C-51 的补码只覆盖了 next/00 组合矩阵 |
