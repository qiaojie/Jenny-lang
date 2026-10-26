# vNext 纸面推演 · 10：arena 对象不需要析构增量推演（2026-10-25）

> **推演对象**：next/04 第九轮（§0.1 第 39–42 条）：`ArenaStorable(T) = ¬NeedsDrop(T) ∧ ¬GcTrace(T)`、域销毁不执行析构、arena 与 gc 解耦；next/03 §3.2 第 3 类宿主移除。裁定记录见 [arena 与 `new stack` 批量裁定单](../../../plan/archive/arena_stack_batch_decisions.md) §6。
> **方法**：只推演改动部分；重点核对删除清理链与复合根后，是否有原先依赖它们的路径失去承接，以及 `ArenaStorable` 的结构归纳是否覆盖全部类型构造。
> **结论**：12 个场景全部有确定结论；发现 1 项（D-1 🟡，已修入 §6.2 判定）。0 🔴。

---

## 1. 场景

| # | 场景 | 适用条文 | 结论 |
| :-: | :--- | :--- | :--- |
| S1 | `new arena(mut a) Token { text: String.from("x") }` | `String` 需要析构 → `E0327` | 编译期拒绝 |
| S2 | `struct Ident { name: str }`，`name` 指向源缓冲区，源比域长寿 | 视图字段满足 `ArenaStorable`；寿命比较通过 | 合法；域销毁无需任何处理 |
| S3 | 同上但源是函数内局部 `String`，域由外层持有 | 视图源比域短寿 → `E0203` | 编译期拒绝 |
| S4 | `new arena(mut a) own v`，`v: Vec<arena('a) Node>` | 元素 `ArenaStorable` → 冻结，缓冲区在 arena 内 | 合法 |
| S5 | 冻结 `Vec<String>` | 元素不满足 → `E0327` | 编译期拒绝 |
| S6 | arena 对象字段 `g: gc Node` | `E0327`；arena 不登记复合根 | 编译期拒绝 |
| S7 | `gc` 对象字段持 `arena T`，域先销毁 | 不进 `trace_fn`；解引用 gen 不等 → abort（§6.1 不变） | 符合 |
| S8 | arena 对象字段 `h: handle Session` | `handle` 无析构 → 合法；域销毁不触及句柄表 | 合法 |
| S9 | arena 对象字段 `g: borrow Session` | guard 需要析构（解锁）→ `E0327` | 编译期拒绝（原“存入 arena 的 guard 析构即解锁”路径不再需要） |
| S10 | 泛型 `new arena(mut a) Box<T> { v: x }`，`T` 在单态化后为 `String` | `ArenaStorable` 在单态化后检查 → `E0327`（与 `E0305` 实例化后检查同一时机） | 编译期拒绝 |
| S11 | 域销毁 | 检查读者计数 → `gen++` → 释放块；不运行用户代码、不触发 GC | 成本只与块数有关 |
| S12 | 带 `drop` 的平凡外形 struct（只含标量但自定义 `drop`） | 自定义 `drop` 即 `NeedsDrop` → `E0327` | 编译期拒绝 |

## 2. 发现

### D-1 🟡 泛型参数下的检查时机（已修）

`ArenaStorable` 依赖成员类型；`arena Box<T>` 中 `T` 为泛型形参时，定义处无法判定（S10）。**修订**：与 next/00 §1.7.1 引用构造器嵌套规则的“两次检查”同理——源码写出的具体类型在定义处检查，泛型实例化后再检查一次，违者报 `E0327`；next/04 §6.2 判定段补写检查时机。

## 3. 结论

删除清理链、`gc` 追踪链与复合根后，原依赖路径（`String` / `heap` / guard / `gc` 字段）全部在编译期被 `E0327` 拒绝，无运行期路径失去承接；域销毁不运行用户代码，`in_finalizer` 与 `E0213` 的 arena 投影不再需要；arena 与 gc 的回收路线裁定完全解耦，next/04 附录第 1 条关闭。

## 4. 第十轮补充：`arena str`（2026-10-25）

| # | 场景 | 适用条文 | 结论 |
| :-: | :--- | :--- | :--- |
| S13 | `new arena(mut a) str { raw }`，`raw` 来自局部 `String`，随后 `String` 被释放 | 字节已复制进 arena，与源无关 | 合法 |
| S14 | `s[2..5]` 取子串，域销毁后访问子串 | 子串携带同一 `(idx, gen)`，代际号不等 → abort | 无悬垂 |
| S15 | `val v: str = ident.name` 后同一函数内重绑定域所有者 | 读取得到的 `str` 视图持读者计数；词法可判 → `E0202` | 编译期拒绝 |
| S16 | `arena str` 存进 `heap` 对象并 `return`（不带品牌） | 逃逸 → 须 `@safe`（§4.7） | 符合协议 |
| S17 | `val c: String = String.from(ident.name)` | 复制出 arena：普通 `String` 构造，按内容复制 | 合法，与 arena 无关联 |
| S18 | `arena(mut) str` | `str` 为视图、非平凡 → `E0323` | 编译期拒绝 |

`String` `0b11` 方案的否决理由见 next/04 §0.1 第 44 条：被复制出 arena 的 `String` 无法在不触及 arena 表或不改变复制语义的前提下保持有效。

