# 39 号推演：`arena(mut)` 别名写的重新推演

> **日期**：2026-11-02
> **起因**：补充评审 S3 把“枚举载荷类型混淆”定为 Blocker，37 号、P-07 §3.3.1、Arena 跨线程提案 §4.2 都引用了它。用户追问“`arena(mut) []T` 为什么不能取 `[]T` 视图”时，发现这个反例的前提与 core/02 §4.1 矛盾。
> **方式**：`arena` 被门禁拦着，用 `m(mut n, mut n)` 绕过检查器，让两个 `mut` 形参指向同一位置，在 `jrt` 上模拟别名写；检查器结论单独用 `jenny.ts check` 取得。基线 `949d7e8`。
> **局限**：`jrt` 判的是抽象机。真实后端的后果（如读到未定义载荷）是推导，未运行。
> **结论**：**枚举载荷类型混淆不成立，已撤回。** 取消 `mut self` 的规则仍然需要，但依据换成可空窄化。`arena(mut) []T` 取只读视图**不是内存安全问题**，是策略选择。
> **2026-11-22 按附录 F 修订（`T-20261122-p07-f-revision`，修订完成，待定点复核）**：按 [`P-07` 附录 F](../../archive/v0.2-working-specs/proposals/compile_time_spin_and_syntax_tail_proposal.md#附录-fd2d3-修订定点复核claude-acceptance2026-11-22) 增补 §7.1.3 **W6**（只读视图转存与视图字段写由 `core/02` 第 276、285 行静态排除，标明 `D233` 现行未实现与 `S2.3` 前置依赖）与 W3 多 Arena 合流 `{m_a, m_b}`（`S5` 待确认），补全 §7.5 第 2 条前提说明，并更正 §7.6 第 15 行对 `p15`～`p17`（只读形参暴露 `D233`）与补充可写源探针 `p15b`～`p17b`（`mut m: []Node`，基线 `35a59c9d`）的实测解读。
> **2026-11-22 增补（`T-20261118-p07-d2-revision`，历史记录）**：按 [`P-07` 附录 D](../../archive/v0.2-working-specs/proposals/compile_time_spin_and_syntax_tail_proposal.md#附录-d33-修订定点复核claude-acceptance2026-11-17) 补齐 `s.get_mut()?` 可写切片按 `Origin = {m}` 传播的完备性（§7.1.3 W3、§7.6 第 11/15 行），同步 S1～S3 已确认（2026-11-18），并将 §7.6 第 11～15 行全部模拟与实测探针归档于 [`docs/design/archive/v0.2-acceptance-probes/2026-11-22_p07_d2_arena_probes/`](../../archive/v0.2-acceptance-probes/2026-11-22_p07_d2_arena_probes/results.txt)（基线 `f530a110`）。
> **2026-11-17 增量推演（`T-20261117-p07-33-revision`，历史记录）**：用户 2026-11-17 确认 [`P-07` 附录 B.6](../../archive/v0.2-working-specs/proposals/compile_time_spin_and_syntax_tail_proposal.md#b6-用户确认2026-11-17) 改用运行期写独占（保留 `mut self` / `mut` 实参）、整段可写切片不以 `mut` 交出（方案 (a)）及 `arena X` 指针身份判等总原则；完整 L0 增量推演见文末 [§7](#7-2026-11-17-增量推演运行期活跃-mut-借用集合与-arena-x-指针身份判等)。

---

## 1. 更正

**错误**：S3 反例认为 `if self.p is P.Ptr(leaf)` 的 `leaf` 借用载荷，别名写后会读到另一个变体的比特。

**事实**：core/02 §4.1 规定 `TrivialCopy` 载荷是“按位复制的独立值”，宿主不锁。`ArenaStorable ⟹ TrivialCopy`，所以 arena 对象里的载荷都是副本。

**影响**：P-07 §3.3.1 的“任意读”判断、37 号 §1.1 的根因说明、🟠-1 的“载荷借用”措辞、Arena 提案 §4.2 的“标签撕裂”都不成立。独立复审也没有查出这一点。

## 2. 实测

| # | 场景（`a`、`b` 指向同一位置） | 检查器（`a`、`b` 分开时） | `jrt` | 判定 |
| :-: | :--- | :--- | :--- | :--- |
| 1 | `if a.p is P.A(v) { b.p = P.B(true, 9); return v }` | 接受 | 通过，返回旧值 1 | **安全** |
| 2 | `match a.p { P.A(v) -> { b.p = …; v } … }` | 接受 | 通过，返回旧值 1 | **安全** |
| 3 | `if a.o is some(x) { b.o = null; return x + 1 }` | 接受 | 通过，返回 8 | **安全** |
| 4 | `if a.o != null { b.o = null; return a.o + 1 }`，`o: i64?` | **接受**（`mut` 形参、`mut self` 都接受） | **illtyped：`null + int`** | **不安全** |
| 5 | `if a.i < 2 { b.i = 9; return a.arr[a.i] }` | 接受 | `INDEX_OUT_OF_BOUNDS` | 运行期检查拦住 |
| 6 | `for x in a.arr { b.arr[1] = 100; … }` | 接受 | 通过，读到新值 | 只影响值 |
| 7 | 切片：`fn m(v: []i64, mut w: []i64) { w[0] = 9; return v[0] }`，同一切片 | 接受 | 通过，读到新值 9 | 只影响值 |
| 8 | 切片窄化：`if v[0] != null { … v[0] + 1 }`，`v: [](i64?)` | **拒绝**（`E0345`，下标路径不窄化） | 只在绕过检查器时 illtyped | **检查器已挡住** |
| 9 | 切片字段窄化：`if v[0].o != null { … v[0].o + 1 }` | **拒绝**（`E0345`） | — | **检查器已挡住** |
| 10 | 切片 `if v[0] is some(x) { w[0] = null; return x + 1 }` | 接受 | 通过，返回 8 | **安全** |

## 3. 推导

### 3.1 别名写的唯一危险路径：字段窄化

第 4 行是真实的。`mut self` 里的字段窄化是合法写法，被调方不知道 `self` 在 arena 里，窄化锁按名字，拦不住别名写。窄化之后，抽象机上是 illtyped。真实后端上是读到空值的载荷（推导）；如果载荷是带品牌的 arena 指针，免检访问会解引用空值，违反 Ω₃ 第 3 款。

这比原来说的“任意读”弱，但依然是缺陷。

### 3.2 取消 `mut self` 仍然成立

有两种修法：

| 方案 | 代价 |
| :--- | :--- |
| 取消 arena 位置的 `mut self`、`mut` 实参、`mut` 捕获（现行裁定） | arena 对象不能调 `mut` 方法，改写复制、修改、`set` |
| 保留 `mut self`，全语言取消 `mut` 形参的字段窄化 | 被调方分不清来源，所以所有普通代码都要受限，还要放弃 `mut` 独占能带来的优化 |

第一种代价局部，并且保住了 A3“可写即独占”在全语言成立。**建议维持裁定，依据改为本节。**

> **2026-11-17 方向变更注记（详见文末 [§7](#7-2026-11-17-增量推演运行期活跃-mut-借用集合与-arena-x-指针身份判等) 与 [`P-07 §3.3.1` / 附录 B.6](../../archive/v0.2-working-specs/proposals/compile_time_spin_and_syntax_tail_proposal.md)；状态：修订完成，待定点复核）**：用户 2026-11-17 确认不采用静态取消 `arena(mut)` 上 `mut self` / `mut` 实参的方案（表达力损失过大），改为在每个 Arena 分配器首块头部维护按条目删除的**活跃 `mut` 根对象首地址小多重集**（只存 8B `void* obj`；以方案 (a)“整段可写切片不以 `mut` 借用交出”与封闭登记清单为完备性前提），冲突先于写入报可恢复级故障 `RUNTIME_BORROW_VIOLATION`。本节 2026-11-02 原文保留不动，新的 L0 完备性推演见 §7。

BoundsProver 不受影响：它的事实只针对局部整型变量和序列长度（core/04 §5.3），不涉及字段内容。

### 3.3 `arena(mut) []T` 取只读 `[]T` 视图

逐项核对，假设允许：

| 风险 | 结论 | 依据 |
| :--- | :--- | :--- |
| 悬垂 | 无 | 读者计数保活，块不搬迁 |
| 越界 | 无 | 视图长度是自己的，不随写入变化 |
| 载荷混淆 | 无 | 模式绑定是副本（第 1、2、10 行） |
| 窄化失效 | 无 | 下标路径不窄化（第 8、9 行） |
| 半值 | 无 | 单载体串行，一次写入期间不运行用户代码 |
| UTF-8 不变式 | 无 | P-05 的 `String.from_utf8` 拷入 RC 块，不共享字节 |
| A5 冻结 | 不违反 | A5 只约束全所有权路径，arena 不是（core/03 §3.2） |

所以**这不是内存安全问题**。我在附录 A 的 A3 和之前的回答里把它和类型混淆放在一起，是错的。

**但它有真实代价**：

1. **破例**：现在每种存储的视图内容都有保证：全所有权路径靠冻结，`String` 不可变，`gc` 不派生视图（`E0215`）。允许后，`arena(mut)` 是第一个“只读视图内容会变”的例外。
2. **约束以后的实现**：只读 `[]T` 形参不能标 `restrict` / `noalias`，因为被调方分不清来源（规范和编译器现在都没用，属未来约束）；下标路径也永远不能开放窄化。
3. **逻辑错误更难查**：二分查找、校验后再用这类代码，可能在只读视图上看到内容变化。

### 3.4 三种切片模型

| | 甲：两个独立类型 | 乙：一个类型，允许只读视图 | 丙：提案现文，禁止所有视图 |
| :--- | :--- | :--- | :--- |
| 只读切片取 `[]T` | 可以 | 可以 | **不可以** |
| 可写切片取 `[]T` | 不可以 | 可以，内容可能变 | 不可以 |
| 可写隐式转只读 | 不可以 | 可以 | 可以 |
| “视图内容不变”全语言成立 | **是** | 否 | 是 |
| 算法复用 `[]T` | 只读可以 | **都可以** | **都不可以** |
| 内存安全 | 安全 | 安全 | 安全 |

**建议：甲。** 丙的互操作代价最大，没有理由选。甲和乙都安全，差别是规则的简单程度和互操作的取舍。按 AGENTS §4 第 2、7 条的教训，优先选没有例外的规则；可写切片要交给 `[]T` 算法时复制一次，这个代价明确可见。如果更看重互操作，乙也成立，但要把 §3.3 的三项代价写进规范。

> **2026-11-02 用户拍板裁定（乙 + 窄化默认警告 `@safe` 消警协议）**：
> - 为保持与单对象指针 `arena(mut) T <: arena T`（`next/04 §4.2`）的子类型对称性并避免初始化填充后转只读的额外整块拷贝，采纳**模型乙**（`alloc_slice(src)` 产出只读 `arena []T`，`alloc_slice_fill(n, fill)` / `empty_slice<T>()` / `alloc_slice_mut(src)` 产出可写 `arena(mut) []T`，允许 `arena(mut) []T` 窄化为 `arena []T` 或借用为 `[]T` 视图，并提供 `s.at(i)` 取元素胖指针）；
> - 在 `arena(mut) []T` 发生窄化（转为 `arena []T`）或直接借用为 `[]T` 视图的位置，编译器发出默认警告（具体警告码在合入规范时由 `next/08` 分配，不预占），提醒此处只读借用不保证底层无别名写入，需由代码逻辑自行保证不变性，用户可通过语句级或函数级标注 **`@safe("...")`** 显式申明消除警告（已并入 [`P-07 §3.3.2–§3.4`](../../archive/v0.2-working-specs/proposals/compile_time_spin_and_syntax_tail_proposal.md)）。

## 4. 附带发现（待查，不在本次范围）

`var a: [2]i64 = …; val v: []i64 = a; a[0] = 9; return v[0]`：检查器对隐式数组转切片 `val v: []i64 = a` 零诊断（对显式子切片 `val v: []i64 = a[0..2]` 则已报 `E0202_VIEW_INVALIDATION`），`jrt` 在两种写法下均返回 5。

- core/03 §3.2 禁止“覆盖视图所指向存储的位置写入”，按此 `val v: []i64 = a; a[0] = 9` 同样应报 `E0202`，说明检查器在定长数组隐式转切片时漏记了 `a` 的 `Origin`；
- `jrt` 返回旧值，说明它没有把定长数组切片建模成共享底层存储的别名。这意味着涉及定长数组切片的别名结论不能只看 `jrt`。本报告的切片结论来自第 7 行（`Vec.as_slice()` 切片别名，读到新值 9）。

已建议纳入 S2.1b 的矩阵核对。

## 5. 需要更正的文档

| 文档 | 更正 |
| :--- | :--- |
| P-07 §3.3.1 | 缺陷说明和反例换成字段窄化；模式匹配一行注明这是现行语义 |
| 37 号 | 附录 D 记录更正；不变式 I、引理 L 保留，🟠-1 依据改为窄化 |
| 补充评审 §7.4 S3 | 标注反例已撤回 |
| Arena 提案附录 A | A3 更正 |

## 6. 复核要求

推演者同时是原反例的提出者，需要独立复审，重点是第 2 节表格和 §3.3。

---

## 附录 A：独立复审（2026-11-02）

> **复审对象**：§1–§5 全文，重点核验 §2 的 10 个场景（`checkModule` + `jrt` 独立复跑）与 §3.3–§3.4 的切片模型推导。
> **结论**：**通过（0 Blocker / 0 Major / 2 Minor，两项 Minor 已同批修正）**。确认“枚举载荷类型混淆”反例撤回依据成立、取消 `arena` 位置 `mut self` / `mut` 实参的字段窄化依据成立、`arena(mut) []T` 取只读视图的模型乙在写入两项实现约束后内存安全成立。

### A.1 §2 实测表（#1–#10）独立复跑结果

用现行编译器 `checkModule` 与 `jrt`（`backend/js/run.ts`）独立构造并复跑 #1–#10：

| # | 独立 `checkModule` 结果 | 独立 `jrt` 运行结果 | 复核结论 |
| :-: | :--- | :--- | :--- |
| 1 | `[]`（接受） | 返回 `{ k: 'int', w: 'i64', v: 1n }`（旧值） | **一致**（`if a.p is P.A(v)` 按位复制载荷副本） |
| 2 | `[]`（接受） | 返回 `{ k: 'int', w: 'i64', v: 1n }`（旧值） | **一致**（`match` 变体绑定同样为副本） |
| 3 | `[]`（接受） | 返回 `{ k: 'int', w: 'i64', v: 8n }` | **一致**（`if a.o is some(x)` 复制载荷副本） |
| 4 | `[]`（接受） | **`TypeConfusion: jrt：不支持的运算 null + int`** | **一致**（字段窄化按变量名记录，被别名写 `b.o = null` 击穿） |
| 5 | `[]`（接受） | `Fault: INDEX_OUT_OF_BOUNDS: 下标 9 不在 [0, 2)` | **一致**（运行期边界检查兜底） |
| 6 | `[]`（接受） | 返回 `110n`（第 2 个元素读到新值 `100`） | **一致**（只影响读到的值） |
| 7 | `[]`（接受） | 共享同一 `Vec.as_slice()` 时返回 `9n`（新值） | **一致**（只影响读到的值） |
| 8 | **`[E0345_TYPE_MISMATCH]`**（拒绝） | 绕过检查器强行执行时报 `TypeConfusion: null + int` | **一致**（检查器拒绝下标路径可空窄化，挡住该路径） |
| 9 | **`[E0345_TYPE_MISMATCH]`**（拒绝） | — | **一致**（检查器拒绝下标字段路径可空窄化） |
| 10 | `[]`（接受） | 共享同一 `Vec.as_slice()` 时返回 `8n` | **一致**（`if v[0] is some(x)` 复制元素载荷副本） |

### A.2 §3.1–§3.4 推导复核

1. **§3.1–§3.2（取消 `arena` 位置 `mut self` / `mut` 实参 / `mut` 捕获）**：第 4 行证实，一旦允许将 `arena` 对象位置作为 `mut` 引用传给普通代码，被调方内的可空字段窄化（`if self.o != null`）会被另一 `arena(mut)` 副本写入击穿；在带品牌指针字段上会直接导致解引用 `null` 破坏 $\Omega_3$。禁止 `arena` 位置外发（只允许固定布局路径读写与 `set`）是代价最小且保住全语言 A3 的闭合方案。
2. **§3.3–§3.4（`arena(mut) []T` 窄化与取只读 `[]T` 视图）**：7 项内存安全风险逐条核对无误；模型乙的三项代价（只读视图内容可变例外、只读 `[]T` 形参禁标 `restrict`/`noalias`、切片下标路径永不开放窄化）及默认警告 + `@safe` 消警协议已完整写入 `P-07 §3.3.2–§3.4`。

### A.3 两项 Minor（已修正）

1. **§3.4 拍板注记码号**：原第 92 行写了已被占用的 `W0302_ARENA_MUT_SLICE_NARROWING`，已同步改为“合入规范时由 `next/08` 分配”。
2. **§4 附带发现的触发条件**：实测显式子切片 `val v: []i64 = a[0..2]; a[0] = 9` 在现行检查器下已报 `E0202_VIEW_INVALIDATION`；真正零诊断漏报的是**定长数组隐式转切片** `val v: []i64 = a; a[0] = 9`（漏记 `a` 的 `Origin`），已更新 §4 表述供 `S2.1b` 核对。

---

## 7. 2026-11-17 增量推演：运行期活跃 `mut` 借用集合与 `arena X` 指针身份判等

> **日期**：2026-11-17（任务 [`T-20261117-p07-33-revision`](../../../handoff/T-20261117-p07-33-revision.md)，起草者 `antigravity`）
> **状态**：**修订完成，待定点复核**（回应 [`P-07` 附录 B](../../archive/v0.2-working-specs/proposals/compile_time_spin_and_syntax_tail_proposal.md#附录-b33-2026-11-17-修订复审claude-acceptance2026-11-17) 的 B.1～B.4 与 B.6 用户确认）
> **实测基线与边界**：`S2.2` 提交 `7353a32a`。`arena` 语法仍在 `E0109` 门禁内，故 Arena 专用语法与运行期活跃 `mut` 集合行为属**纸面推导**；凡可用现行类型系统模拟的底层机制（`mut xs: []Node` 整段切片借出击穿窄化、局部可写借用 `mut g: Node` 窄化击穿、同底层序列异下标 vs 同下标），均已用现行 `checkModule` 与 `jrt`（`backend/js/run.ts`）双 `mut` 形参同底手法**实测**并在 §7.6 逐行标注。

### 7.1 `A3`、`A9` 与 $\Omega_1 \sim \Omega_3$ 在新机制下的成立论证及完备性

#### 7.1.1 公理分工与两层独占不变式（回应附录 B.3）

在 [`core/00_memory_model.md`](../../archive/v0.2-working-specs/specs/core/00_memory_model.md) §10.2–§11.2 与 [`core/05_storage_classes.md`](../../archive/v0.2-working-specs/specs/core/05_storage_classes.md) §6（Arena 卡片第 2、7 行）中：

- `A3`（借用状态，`core/00` 第 363–373 行）直接约束 **$E = \text{唯一}$**（栈词法根与全所有权路径），并明确写明：“*共享路径上的别名改写由 A9 承担，不在本公理范围*”（第 369 行）；
- `arena T` / `arena(mut) T` / `arena(mut) []T` → 目标对象的进入边是**共享边**（$E = \text{共享}$，`core/05` 第 138 行），多个胖指针副本可指向同一对象，按变量名的编译期锁无法阻止另一副本写入。

原 2026-11-02 方案（§3.2、37 号 §1.1 不变式 I）通过静态禁止从 `arena(mut)` 产生任何 `mut` 引用来绕开共享边上的排他借用；2026-11-17 用户确认改用运行期写独占后，排他可写借用的成立方式变为**“跨共享边入口处由 `A9` 运行期独占见证把关 + 跨入后全所有权子树内由 `A3` 编译期 σ 状态机把关”**的两层接力：

- **不变式 M（可写借用唯一入口不变式）**：
  在任意执行时刻，对任一 Arena 内单对象地址或单切片元素地址 `obj`（8B `void*`），至多存在**一条**从 `arena(mut)` 胖指针跨入普通可写引用形态的活跃根借用，且该 `obj` 必登记在所属 Arena 首块头部 `JnArenaHeader` 的活跃 `mut` 多重集中（同时持有一份域级读者计数 `KR`）。

#### 7.1.2 只存单首地址 `void* obj` 的两个前提（回应附录 B.1、B.2）

使“只按 8B 首地址 `obj_1 == obj_2` 精确判冲突、不存 `size`”完备成立，依赖且仅依赖以下两条封闭规则：

1. **粒度前提（附录 B.1 方案 (a)，用户已确认）**：
   - Arena 内存中的可写单元只有两类分配源：`new arena(a) T` 分配的单对象（首地址 `p.obj`）与 `a.alloc_slice_fill` / `alloc_slice_mut` 分配的切片中的第 `i` 个元素（首地址 `&s.ptr[i]`，与 `s.at(i).obj` 及任意子切片对应元素的首地址恒等）；
   - 语言无取子字段裸地址 `&p.field` 语法，内联数组禁取切片（`E0325`，`next/04` 第 333、338 行），且**禁止整段可写切片 `arena(mut) []T`（含带品牌 `*s` 与无品牌 `val m = s.get_mut()?` 绑定）以 `mut` 借用交出**（不能作 `mut xs: []T` 实参、不能调整段 `[]T` 的 `mut self` 方法、不能被 `fn[mut m]` 捕获）；
   - 因此，任何合法进入的活跃 `mut` 借用都只能落在**单个顶层对象 `T`** 或**单个切片元素 `T`** 上，绝不存在覆盖多个元素的区间型 `mut []T` 借用（反例见 §7.6 第 11 行 `jrt` 实测）。
2. **入口封闭前提（附录 B.2 封闭登记清单，对齐 `next/04` §4.2 第 339 行）**：
   从 `arena(mut)` 胖指针产生可写访问的语法入口在全语言中只有 6 类（见 [`P-07` §3.3.1 表](../../archive/v0.2-working-specs/proposals/compile_time_spin_and_syntax_tail_proposal.md)）：
   - **第 1～4 类（跨越任意表达式/语句边界，一律登记 `obj` 入集并持 `KR`）**：① 单对象或单切片元素上的 `mut self` 方法接收者；② 单对象或单切片元素上的 `mut` 实参（含 `async fn` 原地借用形参）；③ 单对象或单切片元素上的闭包 `mut` 捕获；④ 单对象局部可写借用绑定 `val g = p.get_mut()?`（含 `s.at(i).get_mut()?`）；
   - **第 5 类（整段切片局部绑定 `val m = s.get_mut()?`）**：仅持 `KR` 保活底层块，自身不入活跃 `mut` 集合；`m` 被方案 (a) 禁止整段 `mut` 外发，切片下标路径 `m[i]` / `m[i].o` 被全语言规则禁止可空窄化（`E0345`），而经 `m[i]` 发起的单元素写入或单元素 `mut` 借用各自按 `&m.ptr[i]` 走写检查点或第 1～3 类登记；
   - **第 6 类（单次写入的临时左值，如 `p.get_mut()?.x = v`、`n.f = v`、`s[i].f = v`、`p.set(v)`）**：不入活跃 `mut` 集合，但**在按位写入前必过写检查点**（见下）。
   - **已跨入借用的内部子操作不重复登记**：在 `mut self` 方法体、`mut` 形参函数体、闭包体或局部单对象绑定 `val g = p.get_mut()?` 的存活期内，经 `self` / `param` / `g` 自身读写字段（`g.o = 1`）或继续向下转借（`inner(mut g)`、`g.sub_mut()`）走普通全所有权路径——由编译期 `A3`（同根双 `mut` 报 `E0106`、窄化期内转借或重赋值报 `E0202`，`core/02` §4.3 第 325 行）静态保证独占，不经过 `arena(mut)` 入口，故既不自冲突也不漏锁。

#### 7.1.3 完备性穷举：能改写 Arena 内对象或切片元素的全部途径

设时刻 $t$ 存在针对根首地址 `obj*` 的活跃 `mut` 借用 $\beta$（故 `obj*` 已在所属 Arena 的活跃 `mut` 集合中，`mut_count >= 1`）。考察在 $\beta$ 结束前，任何其他路径试图改写 `obj*` 所在对象字节的全部可能途径：

| 途径 | 具体写法全集 | 为何不可能绕过检查或破坏 $\beta$ |
| :--- | :--- | :--- |
| **W1：带品牌胖指针直接写** | `n.f.g = v`、`n.arr[k] = v`、`s[i] = v`、`s[i].f = v`、`*n = v`、`n.set(v)`、`lv op= v` | 右值与左值下标求值完毕后、按位写入前，定位出目标根首地址 `obj`（`n.obj` 或 `&s.ptr[i]`）；因 `mut_count >= 1` 走慢路径，命中 `obj == obj*`，在写入前触发 `RUNTIME_BORROW_VIOLATION` |
| **W2：无品牌临时左值单次写** | `p.get_mut()?.f = v`、`*p.get_mut()? = v`、`p.set(v)`、`s.at(i).get_mut()?.f = v` | `get_mut()` / `set()` 通过代际校验后、按位写入前必过同一写检查点，命中 `obj == obj*` 即报 `RUNTIME_BORROW_VIOLATION` |
| **W3：无品牌整段切片绑定及一切 `Origin = {m}` 派生切片的下标写** | `val m = s.get_mut()?; m[i] = v` / `m[i].f = v`；以及按 `Origin = {m}` 传播的全部派生位置：复制/别名（`val/var m2 = m; m2[i] = v`）、`var` 重绑定与分支合流（`m2 = m`、`{m, v}` 及多 Arena 合流 `{m_a, m_b}`）、子切片（`m[a..b][k] = v`、`m.slice(...)[k] = v`）、经函数返回派生（`val m3 = id_slice(m); m3[i] = v`） | 方案 ①（按来源传播，`P-07` §3.3.2）使一切来源含 `m` 的 `[]T` 位置均继承“Arena 可写切片”身份：① 任意下标元素写入定位出目标元素实际首地址（`&m.ptr[i]` / `&m2.ptr[i]` / `&m.ptr[a + k]`）后必过所属 Arena 的写检查点，命中 `obj*` 即先于写入报 `RUNTIME_BORROW_VIOLATION`；当多 Arena 合流产出 `{m_a, m_b}` 时（`[]T` 运行期不带 Arena 标识），按 `P-07` §3.3.6 **`S5`（待确认）**二选一收口——推荐选项 (i) 运行期依次检查静态 `Origin` 中全部候选 Arena 的活跃 `mut` 集合（不同 Arena 块地址互不相交，零误报、零假阴性），备选选项 (ii) 静态拒绝跨多 Arena 合流切片的下标写与单元素 `mut` 借用（报 `E0325`）；② 整段 `m` 及一切派生位置（`var m2 = m; g(mut m2)`、`g(mut m[1..3])`、`g(mut m3)` 等）均被方案 (a) + D.2 静态拒绝以 `mut` 交出（按已确认 S1 统一报 `E0325`），无法逃逸为不走检查点的普通 `mut []T` |
| **W4：发起新的可写借用入口** | 经另一胖指针副本（或原胖指针 `p` 自身）再次调 `mut self`、传 `mut` 实参、`mut` 捕获、或绑定 `val g2 = alias.get_mut()?` | 入口激活前先查所属 Arena 活跃 `mut` 集合，命中 `obj == obj*` 立即报 `RUNTIME_BORROW_VIOLATION`，无法产生第二个指向 `obj*` 的可写引用（含白盒原语 `std.mem.swap` / `replace` / `take`：它们的 `mut` 形参入口即属本类） |
| **W5：Arena 内部追加分配与弱柄 C15 写回** | `new arena(a) ...`、`a.alloc_slice_*(...)`、`a.alloc_str(...)`；弱柄 `handle U` 字段判空/判等时的 C15 槽位规范化 | 追加分配只写从未分配过的 bump 区间与首块游标，已分配对象不移动、字节不相交（`core/05` §6 第 3 行）；弱柄 C15 写回只在观察弱柄自身时发生——若经其他胖指针副本读字段，读出的是按位副本（不写回 Arena 原槽位），若经 $\beta$ 自身观察，则本身就是 $\beta$ 自己的单线程操作 |
| **W6：经只读视图转存为可写绑定，或经视图字段写入** *(附录 F M1、M2 补齐)* | 将 `*s`、`s.get()?` 或 `m` 以只读实参传给 `h(xs: []T)` 后，在 `h` 内转存写入（`var w: []T = xs; w[0] = v` 或 `g(mut w)`）；或把视图装入复合载体后经视图字段写入（`var w = W { s: xs }; g(mut w)` / `var w = W { s: m }; g(mut w)` 中 `w.s[0] = v`） | 由 [`core/02` §3.5 第 276 行](../../archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md#L276)（“`p` 可写；视图路径默认只读”）与[第 285 行](../../archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md#L285)（“**不允许**：……经只读视图、`borrow T`、只读 `arena T` 或只读绑定形成可写位置”）静态排除，报 `E0106_READONLY_PARAM_MUTATION`；对来源含 `m` 的复合载体视图字段见 `P-07` §3.3.6 **`S4`（待确认）**（推荐选项 (a) 明确不设可写视图字段例外，备选选项 (b) 直接在 `g(mut w)` 报 `E0325`）。**当前编译器未实现该规则（台账 `D233`，见复核探针 `q2`～`q4`），属于 `S2.3` 落地前的硬性前置修复依赖（修复单 [`T-20261122-d233-readonly-view-write`](../../../handoff/T-20261122-d233-readonly-view-write.md)）** |

**守恒结论（推导）**：W1～W6 穷尽了语言与运行时对 Arena 内存的一切写入（其中 W6 在规范层已由 `core/02` 第 276、285 行排除，实现层以 `D233` 在 `S2.3` 前修复为前置条件）。因此在 $\beta$ 的整个活跃区间内，任何外部别名都无法改写 `obj*` 的任何字节，也无法释放底层块（$\beta$ 持 `KR`）：
- **$\Omega_1$**：对象满足 `ArenaStorable`（无析构），单次写入同步按位完成无半值，块回收不早于 `KR` 归零；
- **$\Omega_2$**：排他可写借用区间 $\beta$ 内无任何外部别名写交叠（外部只读复制 `alias.get()?` 只拷走当前字节快照，不改写 `obj*`、不破坏任何存活引用或窄化；若无活跃 `mut` 借用时的多副本交错单次写，仍属 `core/00` §10.4 已接受逻辑边界）；
- **$\Omega_3$**：$\beta$ 内部对 `self.o != null` / `param.o != null` / `g.o != null`（含 `o: arena('a)? Node` 可空品牌指针字段）的窄化在区间内恒成立，绝不会被别名改写为 `null` 而解引用空值。∎

### 7.2 冲突检出先于写入与 `core/04` §7 可恢复级回滚保证

对照 [`core/04_errors_and_effects.md`](../../archive/v0.2-working-specs/specs/core/04_errors_and_effects.md) §7.2（第 452 行：“*检查先于破坏；受影响的状态全部在某个隔离单元内，丢弃该单元即可恢复*”）与 [`core/02_ownership_and_borrowing.md`](../../archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md) §3.1 第 7 条（第 182–185 行）：

1. **新 `mut` 借用入口冲突（W4）的原子次序**：
   - 步骤：(1) 求值接收者/左值定位出 `(idx, gen, obj)`；(2) 无品牌时校验 `idx != u32::MAX && table[idx].gen == gen`（失配直接走普通错误通道返回 `Err(ArenaError.Invalid)`，不报故障）；(3) 检查 `table[idx].borrow < u32::MAX`（否则报 `BORROW_COUNT_OVERFLOW`）；(4) 扫描 `JnArenaHeader` 的活跃 `mut` 集合——**若 `obj` 已在集中，不修改 `table[idx].borrow`、不插入新条目、不进入被调函数体，直接抛出 `RUNTIME_BORROW_VIOLATION`**；(5) 未命中时才执行 `table[idx].borrow++` 并将 `obj` 插入集合。
   - 结果：冲突抛出瞬间，本次操作对表项计数、活跃 `mut` 集合与目标对象内存均是 **0 字节修改**。
2. **单次写入检查点冲突（W1 / W2 / W3）的原子次序**：
   - 步骤：(1) 先求值右值 `val __tmp = rhs` 及左值中的全部下标子表达式（若其中运行的用户代码已触发冲突或异常，在此前已退出；因 `ArenaStorable(T) ⟹ TrivialCopy(T)`，`__tmp` 无析构钩子）；(2) 无品牌时校验 `gen`；(3) 从检查点开始不再运行任何用户代码：查询 `JnArenaHeader` 活跃 `mut` 集合，**若命中 `obj`，在执行按位写入之前立即抛出 `RUNTIME_BORROW_VIOLATION`**；(4) 未命中时才按位写入 `__tmp`。
   - 结果：冲突检出严格先于内存写入，外层借用者持有的对象内容与窄化事实完好未损。
3. **隔离拆除与无二次故障升格**：
   - 在生产配置 `panic = contain` 下展开隔离单元纤程时，外层原本合法持有的隐式守卫按 `core/02` §3.2 LIFO 运行清理动作：从 `JnArenaHeader` 删除其 `obj` 并执行 `table[idx].borrow--`（若 `borrow == 0 && pending` 则释放块）。这两步均为纯运行时常数步元数据操作，不调用任何用户钩子，不会在拆除路径上引发二次故障（`core/04` §7.6 `FAULT_DURING_TEARDOWN`）。

### 7.3 非后进先出（非 LIFO）释放、纤程交错与跨挂起点（`.await`）

活跃 `mut` 登记结构定义为**按条目删除的小多重集**（因同地址第二次登记即在 §7.2 第 (4) 步报错退出，集合内任意时刻在场的 `obj` 地址两两互异，故实际上是无重复地址的小集合；注销时按 `obj` 值匹配清除对应槽位并递减 `mut_count`，绝不只弹栈顶）：

1. **闭包提前 `drop` 导致的非 LIFO 释放（推导）**：
   - 设 `val c1 = fn[mut a = s[0]]() { ... }`（集合：`{&s[0]}`），随后 `val c2 = fn[mut b = s[1]]() { ... }`（集合：`{&s[0], &s[1]}`），接着执行 `drop c1`；
   - 按 `obj` 匹配删除 `&s[0]` 后集合变为 `{&s[1]}`（`mut_count == 1`）：此后写 `s[0].x = 1` 查集合未命中、合法放行；写 `s[1].x = 2` 仍命中 `&s[1]`、报 `RUNTIME_BORROW_VIOLATION`；函数出口 `c2` 析构删除 `&s[1]`，`mut_count` 归 `0`。若误用只弹栈顶的 LIFO 栈，`drop c1` 会误删 `&s[1]` 使 `s[1]` 漏检、`s[0]` 误报。
2. **跨挂起点（`.await`）持有 `mut` 借用与同串行载体纤程交错（推导）**：
   - 发生场景：`async fn` 中局部绑定 `val g = p.get_mut()?` 跨越 `.await`，或调用异步可变方法 `p.async_edit().await` / 向 `async fn` 传 `mut` 实参（`core/02` §4.7 第 376 行：区间从打包入帧起至 `Fiber` 消费或析构止）。
   - **规则**：隐式守卫作为异步帧字段驻留（`core/02` §3.2 第 197 行），**挂起期间 `obj` 持续保留在活跃 `mut` 集合内且持续持有 `KR` 计数，不在 `.await` 处临时摘除**：
     - 若挂起期间同串行载体（`ThreadPinned` / `StrandSerial`）上的另一纤程 $F_2$ 借用并修改同一 Arena 的**其他对象 `q`**（`q.obj != p.obj`），因地址不同互不干扰，且 $F_2$ 即使先结束也按 `q.obj` 独立删除；
     - 若 $F_2$ 在挂起期间试图经别名写 `p`（如 `p.get_mut()?.o = null`），写检查点命中仍在集合中的 `p.obj`，先于写入报 `RUNTIME_BORROW_VIOLATION`，从而保住挂起帧恢复后 `g.o + 1` 或 `self.o + 1` 的窄化有效性；
     - 若挂起纤程被取消或冷 `Fiber` 被丢弃，帧析构按 `core/05` §3 第 14 行同步执行隐式守卫清理，准确移除 `p.obj` 并递减 `KR`；
     - 在 `WorkStealing` 池中，因 `arena(mut)` 与其隐式守卫均为 `DomainBound`（`¬Send`），跨越 `.await` 会使异步帧成为 `¬Send`，在 `spawn_parallel` 投递入口被 `E0704` 静态拦截（`next/04` §7 第 598 行）。

### 7.4 与域销毁及读者计数 `KR` 的交互（借用期间销毁域）

考察“活跃 `mut` 借用 $\beta$ 存活期间，被调函数或同载体代码销毁了所属的无品牌 `BumpArena`（如 `drop a` 或重绑定 `a = BumpArena.new(...)`）”的元数据安全性（[`core/00` `A11` / `RV-3`](../../archive/v0.2-working-specs/specs/core/00_memory_model.md#L439-L450)、[`next/04` §2 第 207–209 行](../../archive/v0.2-working-specs/specs/next/04_arena.md#L207-L209)）：

1. **同一函数词法可判情形**：若 `a` 与派生借用在同一函数词法内可判重叠，编译期直接报 `E0202`（`next/04` §2 第 209 行、§4.2 第 364 行，承接 `A15`）；
2. **跨函数/跨别名动态情形（推导）**：
   - $\beta$ 进入时已递增 `table[idx].borrow`（故 `borrow >= mut_count >= 1`）；
   - `BumpArena` 析构执行 `next/04` §2 第 1、3 步：`table[idx].gen++`，见 `borrow > 0`，将表项置 `pending`（待释放）并记录首块指针，**首块（含 `JnArenaHeader` 与其中的活跃 `mut` 集合）及全部数据块暂不物理释放**；
   - 延迟期间：任何经无品牌胖指针的新访问（`alias.get()` / `alias.get_mut()` / `alias.set()`）在第一步代际检查见 `table[idx].gen != alias.gen`，立即返回 `Err(ArenaError.Invalid)`，不触及首块与对象内存；而仍在运行中的 $\beta$ 所指对象内存与 `JnArenaHeader` 均保持物理有效；
   - $\beta$ 退出时，隐式守卫严格按**“先从 `JnArenaHeader` 活跃 `mut` 集合移除 `obj`，再执行 `table[idx].borrow--`（归零且 `pending` 时才物理释放首块与块链表）”**的逆序执行。因此对 `JnArenaHeader` 的最后一次写严格早于首块的物理释放，100% 满足 `RV-3` 与 $\Omega_1$，无释放后写（UAF）。
   - *(优化边界说明：即使某借用在 `next/04` §4.5 下满足品牌存活证明，只要它进入了活跃 `mut` 集合且函数体内可能把无品牌 `BumpArena` 交给外部销毁，就必须保留 `KR`；带品牌 `BumpArena<'a>` 因禁止 `mut` 传参且受写一次 `E0333` 保护，品牌作用域内不可能被提前销毁，首块天然存活。)*

### 7.5 与 `next/03` §8.6（`gc` 域 KB 访问独占）的异同对照

| 维度 | `gc` 域访问独占（[`next/03` §8.6](../../archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md#L562-L605) KA + KB） | Arena 活跃 `mut` 借用集合（[`P-07` §3.3.1](../../archive/v0.2-working-specs/proposals/compile_time_spin_and_syntax_tail_proposal.md)） |
| :--- | :--- | :--- |
| **解决的共性根因** | `gc T` 为共享边，别名写入会析构字段旧值（UAF）或击穿窄化/品牌证明 | `arena(mut)` 为共享边，别名写入会击穿活跃 `mut` 引用内的可空字段窄化与 `A3` 独占假设 |
| **锁粒度与故障级** | 直接包含被借位置的最后一个 `gc` 对象 $O$（引理 W）；冲突先于破坏报可恢复级 `RUNTIME_BORROW_VIOLATION` | 单顶层对象 `p.obj` 或单切片元素 `&s.ptr[i]`；冲突先于写入报可恢复级 `RUNTIME_BORROW_VIOLATION` |
| **元数据载体** | 对象头 `JN_GC_FLAG_ACCESSED` 标志位 + 域级地址侧表（读计数 + 写标志） | 域内对象**零对象头**；集合存于 Arena 首块头部 `JnArenaHeader`（`mut_count == 0` 快路径零侧表查找），保活复用表项 `KR` |
| **是否登记只读访问** | **登记读访问**（方法接收者、只读传参、模式借用绑定、可空窄化、`for` 遍历 `UniqueMove` 元素等均登记 KB 读计数，写与读互斥） | **不登记读访问**（只登记 B.2 封闭清单的 4 类单对象/单元素 `mut` 借用；写与活跃 `mut` 互斥，写与普通读不互斥） |

**为什么 Arena 不需要登记只读访问（推导）**：
1. **无析构 + 单对象读一律按位复制**：`gc` 对象可内嵌 `heap U`、`Vec<T>`、`String` 等 `NeedsDrop` 字段，只读借用持有指向对象内部活结构的地址，一旦别名覆写就会析构旧值造成 UAF；而 Arena 对象强制满足 `ArenaStorable(T) ⟹ TrivialCopy(T) ∧ ¬IsView(T)`（无任何析构），单对象的只读调用、只读传参、`p.get()?` 与模式匹配载荷提取（§2 第 1～3、10 行）得到的都是**栈上独立的按位副本**，且 `arena` 字段路径 `if n.next != null` 静态禁止窄化（`E0329`），别名写入不可能破坏已拷出的副本；
2. **切片只读视图受模型乙两条全语言约束及 `core/02` 只读视图不可写前提闭合**：唯一不复制元素、直接借出底层地址的只读通道是从 `arena(mut) []T` 借出 `[]T` 视图（`s.get()?` / `*s`，或将 `m` 作为只读实参传出），底层块存活由 `KR` 读者计数保住，其本身不可经 `var` 转存或视图字段变为可写由 `core/02` §3.5 第 276、285 行静态保证（见 §7.1.3 W6，**`S2.3` 落地前须先修复台账 `D233`**）；在此前提下，§3.3 已证明在**① 只读 `[]T` 形参禁标 C `restrict`/`noalias`** 与 **② 切片下标路径 `v[i]` / `v[i].field` 永不开放可空窄化（`E0345`）**两条约束下，外部别名改写元素只会改变后续读取的平凡数值（已有窄化默认警告 + `@safe` 消警协议提示），绝不产生内存不安全；
3. **只读调用复制消除受 §3.3.1 前置证明约束**：编译器只有在静态证明调用期内无其他副本写入（并持 `KR`）时才允许省去按位复制，证明不了必须保留复制，因此优化后同样无需运行期读访问登记。

### 7.6 原 §2 用例表（#1～#10）与本轮新增场景（#11～#15）逐行对照

下表将本文 §2 原表全部 10 行（`#1`～`#10`）及针对附录 B.1 / B.2 / D.2 / F 补充的 5 个模拟与实测场景（`#11`～`#15`，全部探针与运行脚本归档于 [`docs/design/archive/v0.2-acceptance-probes/2026-11-22_p07_d2_arena_probes/`](../../archive/v0.2-acceptance-probes/2026-11-22_p07_d2_arena_probes/results.txt)，最新复跑基线 `35a59c9d`）与本次修订逐行对照（同步列出 37 号 §1.2 受影响行的变化）：

| # | 场景概要 | 2026-11-02 原结论（静态禁外发方案） | 2026-11-17 / 2026-11-22 修订后结论（活跃 `mut` 集合 + 方案 (a) + D.2 来源传播 + B.2 清单） | 是否改变与验证方式 |
| :-: | :--- | :--- | :--- | :--- |
| 1 | `if a.p is P.A(v) { b.p = P.B(true, 9); return v }` | 安全（`v` 为按位复制副本，返回旧值 `1`） | **不变**：经 `arena` 路径模式匹配仍按位复制载荷；若 `a` 是已登记的局部 `get_mut()` 绑定，则 `b` 别名写在写入前即报 `RUNTIME_BORROW_VIOLATION` | 结论安全不变（§2 `jrt` 已实测 + Arena 侧推导） |
| 2 | `match a.p { P.A(v) -> { b.p = …; v } … }` | 安全（`v` 为副本，返回旧值 `1`） | **不变**（同 #1） | 结论安全不变（§2 `jrt` 已实测 + 推导） |
| 3 | `if a.o is some(x) { b.o = null; return x + 1 }` | 安全（`x` 为副本，返回 `8`） | **不变**（同 #1） | 结论安全不变（§2 `jrt` 已实测 + 推导） |
| 4 | `mut self` / `mut` 形参内 `if self.o != null { alias.get_mut()?.o = null; return self.o + 1 }` | 编译期在调用点以 `E0325` 拒绝传入 `mut self` / `mut` 实参 | **改变**：**编译期允许** `mut self` 与 `mut` 实参；调用期 `self` 根地址 `obj` 在活跃 `mut` 集合中，内部 `alias` 同对象写入前确定性触发可恢复故障 **`RUNTIME_BORROW_VIOLATION`**，窄化不被击穿 | **改变**（无拦截时 §2 `jrt` 已实测 `illtyped`；拦截行为属 Arena 侧推导） |
| 5 | `if a.i < 2 { b.i = 9; return a.arr[a.i] }` | 运行期 `INDEX_OUT_OF_BOUNDS` 兜底 | **细化**：若 `a`、`b` 均为未入栈的胖指针直接路径访问，仍由 `INDEX_OUT_OF_BOUNDS` 兜底；若 `a` 为已登记的 `mut` 借用，则 `b.i = 9` 先报 `RUNTIME_BORROW_VIOLATION` | 安全结论不变（§2 `jrt` 已实测 + 推导） |
| 6 | `for x in a.arr { b.arr[1] = 100; … }` | 只影响读到的值（若 `a` 为普通按位副本则互不影响） | **不变**（经胖指针直接 `for` 内联数组按 `E0325` 禁借用，先复制或用 `arena []T`） | 不变（§2 `jrt` 已实测 + 推导） |
| 7 | 切片：`fn m(v: []i64, mut w: []i64) { w[0] = 9; return v[0] }` | 只影响值（模型乙下只读视图配窄化警告） | **改变入口**：`arena(mut) []i64` **不能**作为 `mut w: []i64` 整段交出（方案 (a) 静态拒绝，S1 已确认报 `E0325`）；若 `w` 改为传胖指针 `arena(mut) []i64` 按 `w[0] = 9` 写入，则与只读视图 `v` 并存仍只影响读到的值（配窄化警告 + `@safe`） | 入口收紧，只读视图安全性不变（推导） |
| 8 | 切片窄化：`if v[0] != null { … v[0] + 1 }`（`v: [](i64?)`） | 检查器拒绝 `E0345`（下标路径不窄化） | **不变**：全语言维持切片下标路径永不窄化（包括 `val m = s.get_mut()?` 的 `m[0]`） | 不变（§2 检查器已实测 `E0345`） |
| 9 | 切片字段窄化：`if v[0].o != null { … v[0].o + 1 }` | 检查器拒绝 `E0345` | **不变**（同 #8，含 `m[0].o`） | 不变（§2 检查器已实测 `E0345`） |
| 10 | 切片 `if v[0] is some(x) { w[0] = null; return x + 1 }` | 安全（`x` 为副本，返回 `8`） | **不变**（`x` 为按位复制副本） | 不变（§2 `jrt` 已实测） |
| **11** *(B.1 + D.2，探针 [`p11`](../../archive/v0.2-acceptance-probes/2026-11-22_p07_d2_arena_probes/p11_whole_slice_mut.jn))* | 整段切片作 `mut` 形参：`fn whole(mut xs: []Node, mut alias2: Node)` 内调 `xs[2].m(mut alias2)` | *(原稿未覆盖整段 `s.get_mut()?` 外发)* | **实测（`f530a110`，[`results.txt`](../../archive/v0.2-acceptance-probes/2026-11-22_p07_d2_arena_probes/results.txt) `p11-jrt`）**：绕检送 `jrt` 传入同底 `v.as_slice()` 与 `v[2]`，报 **`illtyped: jrt：不支持的运算 null + int`**。<br>**修订后（推导）**：方案 (a) + D.2 按来源传播在调用点静态拒绝将 `arena(mut) []T` / `*s` / `s.get_mut()?` 及一切 `Origin` 含 `m` 的派生位置作为 `mut []T` 传出（**S1 已确认报 `E0325`**），传播路径明细见 #15 | **实测证伪 + 方案 (a) 与 D.2 静态封死** |
| **12** *(B.2，探针 [`p12`](../../archive/v0.2-acceptance-probes/2026-11-22_p07_d2_arena_probes/p12_local_get_mut_narrow.jn))* | 局部单对象绑定窄化：`val g = p.get_mut()?; if g.o != null { alias.get_mut()?.o = null; return g.o + 1 }` | *(原 `00b60957` 漏登记 `g`)* | **实测（`f530a110`，[`results.txt`](../../archive/v0.2-acceptance-probes/2026-11-22_p07_d2_arena_probes/results.txt) `p12-jrt`）**：绕检同对象送 `jrt` 报 **`illtyped: jrt：不支持的运算 null + int`**。<br>**修订后（推导）**：B.2 清单将局部单对象 `val g = p.get_mut()?` 纳入活跃 `mut` 集合（**S2 已确认允许 `g.o` 窄化**），`alias.get_mut()` 入口即命中 `p.obj` 报 **`RUNTIME_BORROW_VIOLATION`** | **实测证伪 + B.2 入集修复** |
| **13** *(B.1/B.4，探针 [`p13`](../../archive/v0.2-acceptance-probes/2026-11-22_p07_d2_arena_probes/p13_diff_index_ok.jn))* | 同一切片异下标并发可变借用：对 `s[2]` 调 `mut self`（内含 `self.o != null` 窄化）期间改写 `s[1].o = null` | 原静态方案误杀（`E0325` 禁一切元素 `mut self`） | **实测（`f530a110`，[`results.txt`](../../archive/v0.2-acceptance-probes/2026-11-22_p07_d2_arena_probes/results.txt) `p13-jrt`）**：`elem_narrow(mut v[2], mut v[1])` 在 `jrt` 中退出码 `0`、`pass`。<br>**修订后（推导）**：活跃 `mut` 集合登记 `&s.ptr[2]`，写 `s[1]` 比对 `&s.ptr[1] != &s.ptr[2]` 零冲突放行 | **实测 + 精确放行** |
| **14** *(B.1/B.4，探针 [`p14`](../../archive/v0.2-acceptance-probes/2026-11-22_p07_d2_arena_probes/p14_same_index_conflict.jn))* | 同一切片同下标冲突：对 `s[2]` 调 `mut self`（内含 `self.o != null` 窄化）期间经另一副本改写 `s[2].o = null` 或 `s2.at(2)` | 原静态方案在入口报 `E0325` | **实测（`f530a110`，[`results.txt`](../../archive/v0.2-acceptance-probes/2026-11-22_p07_d2_arena_probes/results.txt) `p14-jrt`）**：绕检运行 `elem_narrow(mut v[2], mut v[2])` 报 **`illtyped: jrt：不支持的运算 null + int`**。<br>**修订后（推导）**：集合已含 `&s.ptr[2]`，别名写 `s2[2]` 或 `s2.at(2)` 命中 `&s.ptr[2]`，先于写入报 **`RUNTIME_BORROW_VIOLATION`** | **实测 + 运行期精确拦截** |
| **15** *(D.2 + 附录 F M1，探针 [`p15`](../../archive/v0.2-acceptance-probes/2026-11-22_p07_d2_arena_probes/p15_copy_mut_arg.jn)～[`p17`](../../archive/v0.2-acceptance-probes/2026-11-22_p07_d2_arena_probes/p17_fn_return_mut_arg.jn) 与可写源补充 [`p15b`](../../archive/v0.2-acceptance-probes/2026-11-22_p07_d2_arena_probes/p15b_copy_mut_writable.jn)～[`p17b`](../../archive/v0.2-acceptance-probes/2026-11-22_p07_d2_arena_probes/p17b_fn_return_writable.jn))* | `s.get_mut()?` 绑定 `m` 的复制、子切片与函数返回派生：<br>① `var m2: []Node = m; m2[0] = ...; g(mut m2)`<br>② `g(mut m[1..3])` 与 `var sub: []Node = m[1..3]; g(mut sub)`<br>③ `var m3: []Node = id_slice(m); g(mut m3)` | *(2026-11-17 稿仅按绑定名 `m` 挂规则，未规定随来源传播)* | **现行检查器实测（`35a59c9d`，[`results.txt`](../../archive/v0.2-acceptance-probes/2026-11-22_p07_d2_arena_probes/results.txt)）**：<br>• 原 `p15`、`p16` 的 `subslice_var_mut`、`p17` 中的 `m` 均为**只读形参** `m: []Node`，它们零诊断放行的原因是通用漏洞 **`D233`**（只读视图转存进 `var` 后变成可写，见复核探针 `q1`～`q5`）；按 `core/02` 第 276、285 行这些写法本就该报 `E0106` 被拒绝。<br>• 方案 ① 真正针对的是 **`m` 本身可写时的派生**（以 `mut m: []Node` 模拟）：`p16` 的 `subslice_mut` 以及本轮补充的 **`p15b`、`p16b`、`p17b`** 在 `35a59c9d` 上均**退出码 `0`（零诊断放行）**，证实当 `m` 本身可写时转存、子切片与函数返回派生在普通 `[]T` 上均合法，若只认绑定名 `m` 会绕过方案 (a) 并漏过写检查点。<br>**修订后（推导）**：① 只读形参通道由 `D233` 修复（`core/02` 第 276、285 行）在定义处报 `E0106` 关闭（W6）；② 可写源 `m` 的派生由 `P-07` §3.3.2 方案 ① 复用 `Origin = {m}`（及 `FlowImpl`/`FlowContract`）传播——三条的 `g(mut ...)` 调用点均静态报 **`E0325`**（S1 已确认），`m2[0] = ...` / `sub[k] = ...` / `m3[i] = ...` 均过所属 Arena 写检查点（复合载体 `W { s: m }` 与多 Arena 合流 `{m_a, m_b}` 分别见 `S4`、`S5` 待确认） | **区分 `D233` 只读形参实测与 `mut m` 可写源实测 + 方案 ① 推导** |

> **附：与 [37 号推演](./37_p20_v3_arena_slice_delta_dry_run.md) §1.2（`R1`～`R17`）及 §6（🟠-2）的对照说明**：
> - `R1`～`R4`（从 `arena(mut)` 发起 `mut self`、`mut` 实参、`mut` 捕获）：由“编译期报 `E0325`”改为“编译期合法（整段切片除外），运行期登记根首地址 `obj`，同对象冲突报 `RUNTIME_BORROW_VIOLATION`”；
> - `R5`～`R17`：结论全部保持不变（其中 `R14` 🟠-1 只读复制消除的两个前提不变，`R15` `get_mut()` 绑定跨 `.await` 增补持续持有活跃 `mut` 条目见 §7.3）；
> - 37 号 §6 🟠-2（无品牌 `arena str` / `arena []T` 相等与哈希）：按用户 2026-11-17 确认的指针 `==` 总原则（`P-07` 附录 B.6），`arena` 全族 `p == t` 统一比较胖指针身份（`arena str` 不开特例；带品牌满足 `Eq + Hash`，无品牌按 C15 规范化满足 `Eq`、禁 `Hash`），既消除了失效时读已释放块的未定义行为，也保住了外层结构体的自动 `Eq` 合成。

