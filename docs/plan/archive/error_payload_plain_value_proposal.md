# 提案：错误载荷限定为平凡值

> **状态**：**已拍板并落地**（2026-10-25；拍板结论：Q1 限定条件为 `TrivialCopy ∧ Send`；Q2 `parent` 链保留为唯一例外；Q3 沿用 `E0217` 扩义并改名 `E0217_PAYLOAD_NOT_PLAIN`，旧名登记为退役名。起草时方向由用户提出：“规定 Error 里的载荷只能是 TrivialCopy 的，Error 的生命期管理也简单了，没有必要在 Error 里塞入复杂的对象”）。拍板前不改规范；裁定项见 §6。
> **后续修订**（2026-10-25）：[错误类型补充提案](./error_type_refinements_proposal.md) E2 放开 `String` / `literal` 字段——进节点（与 `parent` 同布局），寄存器载荷仍限平凡值。
> **计划**：[vNext 存储域成熟化计划](../vnext_domain_maturation_plan.md) 阶段 1；消解 [Send / Sync 补全提案](./send_sync_completion_proposal.md) Q2。
> **层级**：L0（MVP core/04 §2.2–§2.4 载荷所有权条款）。

---

## 1. 现状

core/04 §2.2–§2.3 允许 Tier-1（≤ 8B）载荷为标量位域或 `heap T`，next/03 §7 / core/04 §2.4 第 6 条还允许 `gc T` 载荷（vNext）。为此规范维护了一整套载荷生命期机制：

- `raise` 以 `own` 装入载荷；`catch` 结束后按 `__jn_error_registry[code].drop_payload_fn` 释放未移出的 `heap T`；
- 解包分两态：无标记是借用绑定（三禁忌），`own` 标记是消费型绑定；
- F4 载荷槽清零：`own` 解包后物理置 0，`drop_payload_fn` / `format()` / re-raise 都要识别空槽；
- vNext：`gc T` 载荷的冒泡词法根、catch 复合根登记、`trace_fn` 穿透（next/03 §7；03 推演 F-4 / F-5；附录 B 第 12、14 条）；
- 跨域：next/02 §1.5 第 3 条 Tier-2 载荷搬迁、第 4 条跨域载荷拦截；1A 提案 Q2 不得不为 `AnyError` 设计“按推导载荷集判定”。

编译器尚未实现任何载荷检查（`compiler/src` 无 `E0217` / `drop_payload` 逻辑），本提案只改规范。

## 2. 规则草案

1. **载荷限定**：具名 `error` 变体的载荷字段（`parent` 除外，见第 3 条）必须满足 **`TrivialCopy ∧ Send`**——即标量、`bool`、`char` 及只由它们组成的 struct / 元组 / 定长数组 / enum。违者报 `E0217`（扩义，见第 4 条）。
   - 为什么不只写 `TrivialCopy`：`handle T`、`gc(weak) T`、`raw T` 都是 8B 的 `TrivialCopy`，但前两者绑定所属堆域，后者指向外来内存；放进错误里冒泡、跨线程汇聚后，接收方会访问别的域的池或对象头。加上 `Send` 恰好排除这三类（1A 判定表第 3、4 行）。
2. **尺寸**：Tier-1 ≤ 8B 不变。
3. **`parent` 链保留为唯一例外**：`parent: AnyError` / 具名 `error` 由编译器管理（`heap ErrorNode` 节点，独占树，core/04 §2.4），不属于用户载荷。链中每一层的载荷都是平凡值，所以整条链的生命期只剩“释放节点”一件事；带 `parent` 的错误值仍是 `UniqueMove`（现行如此）。
4. **诊断**：`E0217_PAYLOAD_TIER_UNSUPPORTED` 的判定从“> 8B”扩为“> 8B 或不满足 `TrivialCopy ∧ Send`”，fix_recipe 补一条“把对象留在调用方，错误里放标识或状态码”。是否改名（如 `E0217_PAYLOAD_NOT_PLAIN`）见 Q3。
5. **推论**：
   - 解包绑定只剩按值拷贝一种，`own` 标记的消费型绑定只对 `parent` 有意义；
   - 载荷槽清零（F4）与 `drop_payload_fn` 的载荷分支删除，`drop_payload_fn` 只负责释放 `parent` 节点；
   - `AnyError` 恒满足 `Send ∧ Sync`：载荷都是平凡值，`parent` 节点是 `heap ErrorNode`，按 1A 判定表第 5 行随载荷可发送。1A Q2 消解，next/02 §1.5 第 4 条“跨域载荷拦截”由类型规则自动满足；
   - 错误类型不再 `GcTrace`（core/04 §2.4 第 6 条 I2 删除），next/03 §7 错误载荷段、03 推演 F-4 / F-5、附录 B 第 12 条随之作废，第 14 条只剩 `SlotBuf<gc U>` 部分。

## 3. 取舍

- **A（心智负担）**：降低。错误就是一个带标量的值，用户不用再考虑载荷的借用 / 移交 / 释放。
- **B（静态安全）**：提高。载荷生命期类缺陷（F4 双释放、Tier-2 槽位串台、gc 载荷保活）从结构上不再可能。
- **C**：不涉及。
- **代价**：错误不能把对象交回调用方。典型场景是“发送失败时把消息还给调用方”（Rust `SendError<T>` 式）、“解析失败时把缓冲区还回去”。替代写法：可能失败的函数**在成功之前不消费所有权**，参数用借用，或者在失败路径以返回值交回（如 `-> heap? Msg ! SendError`）。这一条写进 fix_recipe 与最佳实践指南。文本上下文本来就已被 `E0217` 排除（`String` 16B）。

## 4. 影响范围

| 卷 | 修改 |
| :--- | :--- |
| core/04 | §2.2 载荷限定；§2.3 重写（删 `own` 装入 / 双态解包 / F4 清零的载荷部分，保留禁视图公理作为推论）；§2.4 第 6 条删除；§6 语料：`IoError.Failed(pkt)` / `Failed(own pkt)` 两个示例改为 `parent` 或标量形态 |
| core/02 | §4.6 `own` 消费型模式绑定的错误示例改用 `parent` |
| core/00 | §4.1 持有矩阵“错误载荷”行：只剩平凡值（`gc U`、`handle T`、`heap U` 列改为 ❌） |
| next/00 | §5 `own` 消费型绑定示例 |
| next/02 | §1.5 第 3 条（载荷搬迁）与第 4 条（跨域载荷拦截）改为引用本规则 |
| next/03 | §7 错误载荷段与 parent 衔接段删改；附录 B 第 12 条作废、第 14 条收窄 |
| next/08 注册表 | `E0217` 判定扩义（或改名，Q3） |
| 1A 提案 | 判定表第 11 行改为“恒 `Send ∧ Sync`”；Q2 撤销 |
| 台账 | 03/F-4、F-5、附录 B 第 12 条作废；SI-9 关闭；SI-15 中“`AnyError` 跨线程判定”部分关闭（子任务错误通道本身仍属阶段 3） |

## 5. 纸面推演

| # | 场景 | 结论 |
| :-: | :--- | :--- |
| 1 | `raise NetError.TimedOut(t)`，`t: i64` | 合法，按值装入、按值解包 |
| 2 | `raise IoError.Failed(own pkt)`，`pkt: heap Packet` | 拒（`E0217`）；fix_recipe 引导把 `pkt` 留在调用方 |
| 3 | `raise PoolError.Stale(h)`，`h: handle Session` | 拒：`TrivialCopy` 但 `¬Send`（域绑定） |
| 4 | `raise OrderError.Rejected { reason: 1, parent: own err }` | 合法；`parent` 节点照旧，链上各层载荷均为平凡值 |
| 5 | 并行子任务以 `AnyError` 失败，`join_all` 交回父任务（另一线程） | 合法：`AnyError` 恒可发送，无需推导载荷集 |
| 6 | `catch` 后 `raise err` 再抛 | 合法：无载荷所有权，无空槽状态 |
| 7 | `if err is Rejected(code, own parent)` 消耗外层 | 不变（core/04 §2.4 第 2 条） |
| 8 | 载荷为 `struct Pos { line: i32, col: i32 }` | 合法：8B 平凡 struct |

## 6. 待裁定

| # | 问题 | 建议 |
| :-: | :--- | :--- |
| Q1 | 限定条件写 `TrivialCopy` 还是 `TrivialCopy ∧ Send` | **`TrivialCopy ∧ Send`**：只写 `TrivialCopy` 会放进 `handle T` / `gc(weak) T` / `raw T` |
| Q2 | `parent` 链去留 | **保留为唯一例外**：没有富载荷之后，“包一层原因”是给错误加上下文的主要手段；链本身是独占树，生命期只有释放节点 |
| Q3 | 诊断码 | **沿用 `E0217` 并扩义**，码名改为 `E0217_PAYLOAD_NOT_PLAIN`（旧名登记为别名），避免一码两名之外再开新码 |
