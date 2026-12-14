# P-23b：`iter fn` / `yield` 借用与消费迭代原位展开、控制流析构推演与开放范围提案（`v1.2`）

- **提案编号**：`P-23b`
- **版本**：`v1.2`（2026-12-11 在 `v1.1` 全项闭环独立红队评审的基础上，进一步清零[附录 C（定点复核）](#附录-cv11-定点复核claude-acceptance2026-12-11)新增的 4 个 Minor 与 3 个另记小问题，对账见[附录 D](#附录-dv11--v12-定点复核修订对账表2026-12-11)；承接已归档原案 [`P-23` (`P-23a`)](../../archive/v0.2-landed-proposals/builtin_iteration_declaration_proposal.md) §8.0 第 3～5 步）
- **提案级别**：A 级（放开 `.jn` 源码中的 `iter fn` 函数体与 `yield` 语句 `E0109` 门禁，同步收窄 `R14` 产生式，确立假设-保证模块化检查契约、`gc` 路径 `KB` 读保护与 `E0215` 分工、单 `yield` 直联 / 多 `yield` 局部函数外提降级、跨模块内部符号按需提升与 3 个专属诊断码）
- **状态（2026-12-14 实施完成）**：`P-23b v1.2` 全栈落地（`R01`/`R04`/`R05`/`R08`/`R09`/`R13`/`R14`/`R15`、`grammar-sync`/`diag-sync`、前端/静态检查/所有权与 `YieldOrigin`/`gc` `KB` 守卫、`lower/iter_inline.ts`、`jrt` 与 C99 单/多 `yield` 展开及跨模块 `<mod>.iter.internal.h` 防火墙），实施单 `T-20261214-p23b-p39-2-iter-fn-into-iterate` 🔎 **自检通过，待独立验收**。 → **已验收（报告 2026-12-14_p23b_p39_2_iter_fn_into_iterate_acceptance_rework.md）**
- **状态**：✅ **已整案拍板（`v1.2`，2026-12-11；Wave 2B 与 `P39-2` 协同落地）**——用户确认 `P23b-Q1`～`Q8` 全部按 §5 推荐方案定案，拍板记录见[附录 F](#附录-f整案拍板结论2026-12-11)。
- **拍板前状态**：📋 `v1.2` 定点复核清零终稿，无阻断项
- **优先级**：**P0（`v0.3` 标准库 `std.collections` / `std.str` / `std.path` 正式版核心阻塞项）**
- **建议实施阶段**：**`v0.3` Wave 2B（与已拍板的 [`P-39 v1.2`](./container_extensibility_and_inline_buf_proposal.md) `P39-2` `into_iterate(own self)` 协同落地，见 [`2026-12-11_v0_3_stdlib_and_lang_foundation_master_plan.md`](../../../plan/2026-12-11_v0_3_stdlib_and_lang_foundation_master_plan.md)）**
- **关联规范与提案**：
  - 前序已落地（只读归档）：[`P-23` (`P-23a`)](../../archive/v0.2-landed-proposals/builtin_iteration_declaration_proposal.md) 第 1～2 步（内建 `iter fn` `iterate`/`enumerate` 登记、`for` 三路径边界、`for own x in own c`、`E0349` 与 `E0109` 门禁均已合入 `R01`/`R08`/`R09`/`R14`/`R15`/`R17`）
  - 现行参考：[`R01` §6.2](../reference/01_declarations_expressions_and_control_flow.md)、[`R04` §5](../reference/04_errors_and_effects.md)、[`R08` §4.4–§4.5](../reference/08_ownership_and_borrowing.md)、[`R09` §3–§4](../reference/09_views_and_origin.md)、[`R14`](../reference/14_grammar_reference.md)、[`R15`](../reference/15_diagnostics_registry.md)
  - 协同提案：[`P-39 v1.2`](./container_extensibility_and_inline_buf_proposal.md)（`P39-2` 消费式迭代协议 `into_iterate(own self)` 与 `yield own`）、[`P-30 v2`](./spin_metaprogramming_proposal.md)（第三平面 AST 复用对比）
- **拍板前**：不修改任何现行规范卷、生成物、编译器源码或语料（[`AGENTS.md`](../../../../AGENTS.md) 铁律 3）。

---

## 1. 动机与现行基线

`v0.2` 已落地内建类型（`Vec`、`[]T`、`mut []T`、`[N]T`、`Range`、`RangeInclusive`、`String`/`str`/`literal`）的 `iter fn` 遍历协议，但用纯 `.jn` 编写的 `iter fn` 函数体与 `yield` 语句仍在 `feature_gate.ts` 中受 `E0109_DEFERRED_FEATURE_NOT_IN_MVP` 拦截：
- [`R14` 附录 A](../reference/14_grammar_reference.md) 第 191 行 `FnHeader`（`"iter" , "fn"`）与第 269 行 `YieldStmt = "yield" , Expr` 产生式均已现行在位；
- [`R15`](../reference/15_diagnostics_registry.md) 已落地 `E0349`（禁止将 `iter fn` 调用置于非 `for` 值位置）；
- 缺失 `.jn` 侧 `iter fn` / `yield` 实现，直接阻塞了标准库批次 S2 的全部容器（`std.collections` 的 `HashMap`/`HashSet`/`VecDeque`/`BinaryHeap`/`FlatMap`/`BitSet`/`LruCache`/`ArrayVec`/`SmallVec`）与零分配惰性切分迭代器（`std.str` 的 `split`/`lines`/`split_whitespace`/`chars` 与 `std.path.components`）。

本提案补齐原 `P-23` §8.0 剩余第 3～5 步的完整 L0 语义推演、控制流析构闭环与跨模块展开设计，与 `P-39 v1.2` `P39-2` 一次打穿检查器、`jrt` 与 C99 原生后端。

---

## 2. A / B / C 三角取舍与“原位展开 vs 外部状态机”对比

| 维度 | 取舍决策与代价透明化 |
| :--- | :--- |
| **A（低心智负担与零 `'a` 生命周期）** | 1. **彻底消除手写 `struct Iter<'a, T>` 状态机样板**：写容器迭代器只需在 `impl` 里写一个常规循环函数 `pub iter fn iterate(self) -> T { var i: isize = 0; while i < self.len { yield self.buf[i]; i = i + 1 } }`，不需要暴露额外的迭代器结构体、生命周期参数或 `Option<&'a T>` 借用引用；<br>2. **语义直觉统一**：`yield` 就是把当前元素交给调用方 `for` 循环体执行一次，调用方 `break`/`return`/`?` 与普通嵌套循环完全同构。 |
| **B（L0 形式化安全公理 100% 守恒）** | 1. **假设-保证模块化证明 + 共享域兜底**：定义处将 `yield` 抽象为不透明调用独立验证 `iter fn` 体内借用与所有权；调用侧对本地/独占路径静态施加 `R08 §4.4` 迭代冻结锁，对经 `gc` 共享边到达的路径自动登记整段 `for` 寿命的 `R13 §8.5` 读访问 `KB` 守卫（防别名写入悬垂），`handle` guard 与 `arena` 指针复用既有运行期借用守卫；<br>2. **禁止效果洗白与严格 LIFO 析构**：严禁 `yield` 位于 `mask` / `uncheck` / `rcheck` 块内；无论正常结束、调用方 `break`/`continue`/`return`/`?`/带标签跳出还是触发可恢复故障，`iter fn` 体内活跃局部变量与 `P39-2` 消费迭代剩余槽位均按严格 LIFO 顺序精确析构一次；<br>3. **展开必终止**：静态构造 `iter fn` 调用图禁止直接或间接递归环（`E0354`）并限制最大非递归嵌套深度 `MAX_ITER_INLINE_DEPTH = 16`。 |
| **C（零堆分配与 C99 零开销抽象）** | 单 `yield` 站点（常见于常规单循环容器遍历）直接原位内联，零迭代器堆分配、零虚表分发与零闭包开销（与手写循环等价为 **L2 目标值（待实测）**）；多 `yield` 站点（$m \ge 2$）将调用方 `body` 外提为唯一一份不可逃逸局部函数 + 无冲突控制流返回码分派，既彻底消除代码体积膨胀，又严格遵守 C99 自动对象生存期规则且 JS/`jrt` 天然同构。 |

---

## 3. 完整语义规范与 L0 形式化安全推演

### 3.1 `iter fn` 声明规则、签名边界与禁止递归环

沿用已拍板的 `P-23a` §2.3 / §4 硬不变量，补全完整静态合法性规则：

1. **允许与禁止的声明位置及首版参数模态边界（闭环 A-M4 / A-M5 / `P23b-Q6`）**：
   - **允许**：顶层自由函数（如 `pub iter fn split_bytes(s: []u8, sep: u8) -> []u8`）与名义类型固有 `impl` 方法（含默认借用迭代 `pub iter fn iterate(self) -> T`、默认消费迭代 `pub iter fn into_iterate(own self) -> T` 及具名迭代方法如 `pub iter fn keys(self) -> K`、`pub iter fn entries(self) -> (K, V)`、`pub iter fn drain_entries(own self) -> (K, V)`）；
   - **首版参数模态边界（`P23b-Q6` 推荐方案 A）**：首版 `iter fn` 的接收者**仅开放只读 `self`（借用迭代）与 `own self`（消费迭代）**，其余普通形参**仅开放默认只读借用**；声明 `iter fn (mut self, ...)` 或带 `mut` / `own` 非接收者形参在首版静态报 **`E0109_DEFERRED_FEATURE_NOT_IN_MVP`**（缩小首版 L0 证明面，留待后续可变元素迭代专项）；
   - **禁止（同步收窄 `R14` 产生式并运行 `grammar-sync`，使解析阶段确定性报 `E0105`，闭环复核 R-1）**：
     - **`trait` 声明与 `impl Trait` 方法**（虚表 `VTable` 无法在动态分发点做编译期原位展开；收窄 `R14` `TraitMethodDecl` / `ImplTraitMethod` 仅允许 `[ "async" ] "fn"`，违者解析阶段确定性报 **`E0105_PARSE_ERROR`**，提示“trait 与 trait impl 中不允许声明 `iter fn`”，绝不误用 `E0112`）；
     - **与 `async fn` 组合**（`async iter fn` 在现行 `R14` `FnHeader` 中已为互斥 `[ "async" | "iter" ]`，异步流留待 `v0.4` `C01` 独立讨论）；
     - **与 `@spin fn` 组合**（模板函数内允许包含 `for` 消费迭代器，但在 `R14` 文法层规定 `@spin` 函数头与 `iter` 互斥，不允许写 `@spin iter fn`，违者报 `E0105`）；
     - **带 `! E` 错误通道的 `iter fn`**：在 `R14` 拆出独立 `IterReturnSpec`（不含 `! ErrorSpec`），使 `iter fn ... -> T ! E` 在解析阶段确定性报 **`E0105_PARSE_ERROR`**（需在迭代过程中报告错误时，令产出元素类型为 `T ! E` 并由循环体用 `?` 或 `match` 处理，清晰区分“迭代结构本身”与“每项解析错误”）。
2. **一元 vs 二元负载判别（按借用 / 消费分流，闭环 A-M3 / `P23b-Q8`）**：
   - **借用生成器（`iter fn` 自由函数或只读 `self` 方法）**：若声明返回类型在泛型代入与别名展开前语法写成顶层二元组 `-> (A, B)`，体内全部 `yield` 必须写成二元形态 `yield (e1, e2)`（不构造运行期元组对象，允许两个分量独立按 `R08 §4.1` 借用绑定四分流），调用点须双绑定 `for k, v in ...`（单绑定报 `E0345`）；其余返回类型（含三元组或类型别名指向的二元组）均为一元 `yield e`，对应单绑定 `for x in ...`（或元组模式解构 `for (a, b) in ...`）；
   - **消费生成器（`iter fn (own self, ...)`）**：**统一按一元载荷处理**——即使返回类型语法写成顶层二元组 `-> (K, V)`（如 `HashMap.into_iterate(own self) -> (K, V)`），体内产出常规拥有型元组值（如 `yield (own entry.key, own entry.val)`，见 §3.2 第 2 条 `W0203` 规则），调用点使用**消费型元组模式 `for own (k, v) in own c`**（或单绑定 `for own pair in own c`），彻底解决与 `R08 §4.5`（双绑定 `for k, v` 禁带 `own`）和 `P-39` §3.2 的三方矛盾！
3. **非 `for` 位禁令、`yield` 语境门禁与受限块禁令（闭环 A-M2 / A-M4 / `P23b-Q7`）**：
   - `iter fn` 仅允许作为 `for ... in <iter-call>`（借用）、`for own ... in own <iter-call>`（消费）以及协议隐式 `for ... in c` / `for own ... in own c` 的迭代源；出现在任何普通表达式位、赋给变量或作为函数值传递一律报现行 **`E0349_ITER_CALL_NOT_VALUE`**；
   - **`yield` 语境门禁（`E0120`）**：`yield` 语句仅允许出现在 `iter fn` 函数体顶层或其常规控制流（`if`/`match`/`while`/`for`）中；出现在普通 `fn`、嵌套闭包体 `fn(...) { ... }` 或契约表达式内一律报新设专码 **`E0120_YIELD_OUTSIDE_ITER_FN`**（严禁跨闭包帧 `yield`）；
   - **受限块内禁 `yield`（`E0229`，闭环 A-M2 / `P23b-Q7`）**：**严禁 `yield` 语句词法出现在 `mask [...] { ... }`、`uncheck(...) { ... }` 或 `rcheck(...) { ... }` 语句块内部**（无论直接或间接嵌套于 `if`/`while`/`for` 内），违者报新设专码 **`E0229_YIELD_IN_RESTRICTED_BLOCK`**——彻底防止原位展开将调用方 `body` 包入库方 `mask [Unsafe]` 造成 `E0204` 效果洗白，或令 `uncheck` 证明域与 `rcheck` 守卫越权覆盖任意调用方代码（库方应在受限块内先提取值/切片到局部变量，离开块后再 `yield`）。
4. **禁止递归展开与嵌套展开硬上限（闭环 A-M4 / a-5 / 复核另记）**：
   - 编译器对所有 `iter fn` 建有向调用依赖图 $G_{\text{iter}}$（边 $u \to v$ 表示 `iter fn u` 体内通过 `for` 直接或经协议隐式调用了 `iter fn v`）；
   - 若 $G_{\text{iter}}$ 存在任何有向环（含直接自递归 `for x in self.iterate()` 与互递归 `a -> b -> a`），或非递归静态嵌套展开深度超过语言可观测硬上限 **`MAX_ITER_INLINE_DEPTH = 16`**（写入 `R01 §6.2`），检查期报新设专属诊断码 **`E0354_ITER_FN_RECURSION_OR_DEPTH`**（不复用语义限定于 `type`/`const` 的 `E0342`），保证原位展开 100% 终止；
   - 因 §3.3 采纳多 `yield` 站点外提 `body` 为唯一局部函数的降级方案（A-B2），不再存在代码指数膨胀，**正式取消 `MAX_YIELD_SITES` 人为上限**。

---

### 3.2 精确原位展开语义、模块化双边 `yield` 契约与共享域冻结（闭环 A-B1 / A-M5 / a-2 / a-3）

#### 3.2.1 假设-保证（Assume-Guarantee）模块化检查双边契约

`iter fn` 无需在类型/所有权检查阶段展开调用方 `body` 即可 100% 独立证明健全性，其 L0 完备性由以下**双边契约**封闭保证：

1. **定义侧契约（检查 `iter fn` 定义体时）**：
   - 检查器将每条 `yield e` 抽象为一次**对外部不透明过程 `body` 的同步调用**，在 CFG 上显式分叉出两条控制流后继边：① **正常恢复边**（继续执行 `yield` 下一句）；② **提前退出边**（经当前嵌套作用域链逆序 LIFO 析构全部活跃局部及 `__iter_self` 残余槽位后跳出函数）；
   - `ownership_checker` 假设 `body` 可执行任意无关计算、分配或提前退出，但**绝不修改或消费当前已冻结的只读 `self` 与只读实参，亦不可触及 `iter fn` 自身任何局部绑定**；由此 `iter fn` 体内跨 `yield` 持有的来自只读 `self`/实参的借用与视图保持有效，同时消费迭代 `into_iterate(own self)` 内对 `self` 的任何二次移动或回边漏移均由定义处常规 CFG 状态机 100% 独立捕获。
2. **调用侧契约（检查 `for ... in <iter-call> { body }` 时）**：
   - 调用点强制履行上述冻结义务：对本地/独占路径静态加 `R08 §4.4` 迭代冻结锁，对经 `gc` 共享边到达的路径自动加运行期 `KB` 读守卫（见下方阶段 1）；对 `body` 接收的元素绑定按 §3.4 `YieldOrigin` 检查视图逃逸；
   - **卫生展开铁律（闭环 a-3）**：后端原位展开严格在**已完成名字解析与唯一符号 ID（`SymbolId`）绑定的 Core IR** 上进行，绝不按源码标识符文本拼接；`iter fn` 局部量 `i` 与调用方 `body` 的局部量 `i` 具有互异 `SymbolId`，天然零名字捕获、互不遮蔽。

#### 3.2.2 三阶段精确展开语义与 `yield` / `yield own` 分流

以 `for pat in recv.iter_m(arg_1, ..., arg_k) { body }`（及消费形态 `for own pat in own c` / `for own pat in own c.drain(...)`）为例，语义展开如下：

1. **阶段 1（进入迭代作用域、宿主冻结与 `gc` / `handle` / `arena` 共享域保护，闭环 A-B1 / `P23b-Q5`）**：
   - 按从左到右求值 `recv` 与 `arg_1..arg_k`：
     - **借用迭代**（`self` 只读接收者）：
       - **本地/独占路径**：按 `R08 §4.4` 对 `PlaceRoot(recv)`（视图取 `Origin(recv)`）及只读借用实参建立**迭代冻结锁**，覆盖整个 `for` 块寿命（`body` 内尝试修改、覆写或 `own` 移交宿主立即报 `E0202` / `E0106`）；
       - **经 `gc` 路径到达的接收者或借用实参（闭环 A-B1 / 复核 R-3 / `P23b-Q5`）**：
         - **与 `E0215` 的静态/运行期分工**：若该 `iter fn` 返回视图类型且 `YieldOrigin(iter_fn)` 含 `In(self)` 或 `Place(self)`（如逐行产出 `str` 或 `[]T` 切片），经 `gc` 路径调用仍由现行 `R13 §8.1` 调用点变体静态拒绝报 **`E0215_VIEW_FROM_MANAGED_OBJECT_FORBIDDEN`**，不降级为运行期 `KB`；
         - **非视图产出走整段 `for` `KB` 读守卫**：对产出非视图元素（标量、`SharedValue` 或 `UniqueMove` 借用绑定）的用户 `iter fn`，按 `R13 §8.2` 按名冻结无法阻断 `gc` 别名写入（如 `for x in g.ring { g2.ring.push(1) }`），因此一旦 `recv` 或任一只读借用实参的路径穿过至少一条 `gc` 共享边（含 `gc T` 自动脱壳），编译器在 $\text{Scope}_{\text{iter\_root}}$ 入口为路径上最后一条共享边进入的 `gc` 对象 $O$ 自动创建 `R08 §3.2` 隐式守卫，**在整个 `for` 循环寿命内登记 `R13 §8.5` 读访问 `KB`**（于正常结束、`break`/`return`/`?` 或故障退出时按 LIFO 释放）；
         - **与内建容器的可观测差异（规范级边界）**：因 `KB` 锚定在整个托管对象 $O$ 上并在整段 `for` 内持有，循环体内修改 $O$ 的**任意其他字段**（如 `for x in g.ring { g.total += x }` 或别名 `g2.total += x`）同样受阻——其中词法可判的同绑定 `g` 写入按 `R06 A15` 与 `R08 §4.4` 迭代冻结锁在编译期直接报 `E0202`/`E0106`，经别名 `g2` 的写入在运行期触发可恢复故障 **`RUNTIME_BORROW_VIOLATION`**；而内建容器遍历 `TrivialCopy` 元素按 `R13 §8.3` 走槽位索引脱糖、不登记 `KB`，修改 `g.total` 合法，二者差异源于用户 `iter fn` 体可任意持有跨 `yield` 借用；
       - **`handle` guard（`borrow T`）与 `arena` 指针核对**：`borrow T`（`handle` / `rcheck` guard）自身在整个活跃期已持有运行期表项/对象借用锁，且 `for` 期间静态冻结 guard 绑定本身（禁 `drop g`/`own g`，报 `E0202`）；`arena` 指针不自动脱壳（`E0216`），须经 `get()?` 产出值副本或带 `active_slice_reads` 守卫的切片视图，或经 `@safe` 直访在 `for` 期间持有 `R11 §4.2` 活跃读守卫（冲突报 `RUNTIME_BORROW_VIOLATION`），二者均天然闭环。
     - **消费迭代**（`P39-2` `own self`，经 `for own pat in own c` 或显式 `for own pat in own <iter-call>` 统一触发，对齐 `P-39` 第 256 行）：在进入迭代块前按 `own` 消费源位置（经 `gc` 路径消费由 `R08 §2.3` / `R13 §12` 报 `E0208`［`R15` 状态 `vnext`，已实现］、经 `borrow T` guard 消费由 `R12 §4` 报 `E0211`），置原绑定为 `Moved` 并移入 $\text{Scope}_{\text{iter\_root}}$ 的卫生拥有绑定 `__iter_self`。
2. **阶段 2（在 `iter fn` 体内执行至每条 `yield` 站点，`W0203` 统一规则闭环 A-M5 / a-2）**：
   - **借用迭代 `yield expr`**：
     - 严禁写 `yield own`（报 **`E0211_IMPLICIT_MOVE_FORBIDDEN`**）；
     - 若 `expr` 为 `iter fn` 内的位置路径（如 `self.buf[i]`），产出元素按 **`R08 §4.1` 四分流**绑定至调用方 `pat`（`TrivialCopy` 按位复制、`SharedValue` retain、`UniqueMove` 为只读借用绑定禁止 `own`/`mut`、视图按视图传播 `Origin`）；若 `expr` 为临时右值（如计算出的新 `String` / 切片 `s[lo..hi]`），移入本次迭代作用域的临时绑定；
     - 执行调用方 `body`；本次 `body` 正常结束时按 LIFO 析构本次迭代局部绑定（释放借用锁），随后恢复执行 `iter fn` 体内紧接 `yield` 的下一条语句。
   - **消费迭代 `yield` / `yield own`（仅限 `own self` 的 `iter fn`）**：
     - **具名位置必写 `own`**：当产出操作数为拥有型**具名位置**（局部绑定、形参路径等）且类型为 `UniqueMove` / `SharedValue` / 未定泛型 `T` 时，**必须**写 **`yield own item`**（漏写 `own` 报 **`E0211_IMPLICIT_MOVE_FORBIDDEN`**），将所有权移交给调用方 `for own pat` 的新独立所有权根；具体 `TrivialCopy` 具名位置直接写 `yield x`（多写 `own` 报 `W0203`）；
     - **右值临时量一律不写外层 `own`（对齐现行 `R15 W0203`，闭环 A-M5 / a-2）**：当产出操作数为右值临时量（函数调用返回值 `make()`、结构体构造 `Pair { a: own x, b: own y }`、元组构造 `(own a, own b)`、字面量）时，**直接写 `yield expr`**（如二元消费迭代统一规范写为 **`yield (own entry.key, own entry.val)`**；若在外层多写 `yield own make()` 或 `yield own (own a, own b)`，按全语言统一规则报结构化警告 `W0203_REDUNDANT_OWN`；协同落地 `P39-2` 时同步校订 `P-39 v1.2` 第 267 行示例）。
3. **阶段 3（`iter fn` 内 `return` 与正常出口）**：
   - `iter fn` 体内无值 `return`（禁止写 `return expr`，违者报 **`E0345_TYPE_MISMATCH`**）表示“提前结束序列、不再产出更多元素”：按 LIFO 析构 `iter fn` 体内当前全部活跃局部（含消费迭代的 `__iter_self` 残余槽位与 `gc` `KB` 隐式守卫），正常结束外层 `for` 循环，**绝不触发外层调用方函数返回**！

---

### 3.3 L0 控制流与提前退出析构矩阵（闭环 `P23b-Q2`）

设当前 `for` 循环展开后的嵌套作用域链由内向外依次为：
$$\text{Scope}_{\text{body}} \subset \text{Scope}_{\text{yield\_bind}} \subset \text{Scope}_{\text{iter\_inner}} \subset \dots \subset \text{Scope}_{\text{iter\_root}} \subset \text{Scope}_{\text{caller}}$$

下表严格规定调用方 `body` 与 `iter fn` 体内全部 **6 类控制流转移** 的析构与跳转语义（`jrt` 与 `C99` 100% 等价）：

| # | 控制流语句与发生位置 | 必须按 LIFO 逆序析构的作用域链 | 控制流目标位置 | 宿主冻结锁与 `P39-2` 残余元素保证 |
| :-: | :--- | :--- | :--- | :--- |
| **1** | `body` 内 **`continue`**（无标签或 `:this_for`） | $\text{Scope}_{\text{body}} \to \text{Scope}_{\text{yield\_bind}}$ | **回到当前 `yield` 站点之后的 `iter fn` 下一条语句** | 保持宿主冻结锁与 `iter fn` 局部变量完好，继续下一轮产出 |
| **2** | `body` 内 **`break`**（无标签或 `:this_for`） | $\text{Scope}_{\text{body}} \to \text{Scope}_{\text{yield\_bind}} \to \text{Scope}_{\text{iter\_inner}} \to \dots \to \text{Scope}_{\text{iter\_root}}$ | 外层 `for` 语句之后的下一条语句 | 释放宿主冻结锁；消费迭代 `__iter_self` 析构全部未产出残余元素（单次析构，零泄漏） |
| **3** | `body` 内 **`break :outer`** / **`continue :outer`** | 先拆除上述全部 `body` + `iter` 作用域链，再拆至 `:outer` 边界 | `:outer` 循环出口 / 下一轮 | 完整释放内层宿主冻结锁并析构内层 `__iter_self` |
| **4** | `body` 内 **`return expr`** / **`raise e`** / **`x?`** | 先拆除上述全部 `body` + `iter` 作用域链，再拆调用方函数栈帧 | 退出外层调用方函数 | 若 `return` 值源自借用绑定，按 §3.4 `Origin` 规则静检 `E0207`；消费迭代 `__iter_self` 残余元素完整析构 |
| **5** | `iter fn` 体内 **`break`** / **`continue`** | 仅拆除 `iter fn` 内部循环作用域 | `iter fn` 自身内部循环出口/下一轮 | 不影响外层调用方循环 |
| **6** | `body` 或 `iter fn` 内触发**可恢复故障**（如 `INDEX_OUT_OF_BOUNDS`） | 按既有栈帧异常拆除链逆序拆除 $\text{Scope}_{\text{body}} \to \dots \to \text{Scope}_{\text{iter\_root}}$（含 `gc` `KB` 隐式守卫与外提 `body` 帧） | 传播至最近隔离单元或终止进程 | C99 所有 `iter fn` 活跃局部槽位均纳入 `frameCleanupFn`（`emit_stmt.ts`），经 `E46` 故障注入（含多 `yield` 站点用例）与 ASan/LSan 验真零双释、零泄漏 |

#### 多 `yield` 站点的双后端严格降级方案（闭环 A-B2 / 复核 R-2 / `P23b-Q2` A′，废弃 C99 `goto` 回跳）

原 `v1` 草案拟用“单一 `body` + `switch`/`goto` 回跳到 `yield` 后继点”在 C11 §6.2.4p6 下属未定义行为（跳出内层块终止自动对象生存期），且在 JS/`jrt` 中无法直接表达。本修订版统一改为**两档严格结构化降级**：

1. **单 `yield` 站点（$m = 1$，常见于常规单循环容器遍历）**：
   - 直接在 `backend/lower/` 将调用方 `body` 原位内联至唯一 `yield` 站点；`continue`/`break`/`break :outer`/`return`/`?` 直接降级为标准嵌套词法块控制流与 LIFO 析构，0 函数调用开销、0 捕获环境开销；
2. **多 `yield` 站点（$m \ge 2$，如树遍历或分段拼接迭代）**：
   - 将调用方 `body` 外提为**唯一一份不可逃逸的局部函数**（C99 发射为带当前函数前缀的 `static` 辅助函数，接收指向调用方栈上局部变量的 `env*` 环境结构体指针与当次产出元素；JS/`jrt` 发射为常规词法嵌套闭包函数）；
   - **无冲突控制码编码（闭环复核 R-2）**：该局部函数返回小整数控制码 `jn_yield_ctrl_t`（`return`/`?`/`raise` 载荷写入 `env->ret_slot`）：
     - `0`（`CTRL_NEXT`）：正常结束或本层 `continue` $\to$ 继续执行 `iter fn` 紧接该 `yield` 后的下一条语句；
     - `1`（`CTRL_BREAK`）：本层 `break` $\to$ 在当前 `yield` 站点触发结构化提前退出，按精确当前嵌套深度 LIFO 析构该站点活跃的 `iter fn` 局部与 `__iter_self` 残余槽位，然后落出外层 `for`；
     - `2`（`CTRL_RETURN`）：调用方 `return expr` / `raise e` / `?` $\to$ 同上拆除全部 `iter fn` 局部后，由调用方依据控制码从 `env->ret_slot` 取值并退出外层函数；
     - `3 + 2 * k`（`CTRL_OUTER_BREAK(k)`，$k \ge 0$）：带标签 `break` 跳出第 $k$ 层外循环 $\to$ 同上拆除全部 `iter fn` 局部后，由调用方执行对应外层 `break :outer`；
     - `4 + 2 * k`（`CTRL_OUTER_CONT(k)`，$k \ge 0$）：带标签 `continue` 跳至第 $k$ 层外循环下一轮 $\to$ 同上拆除全部 `iter fn` 局部后，由调用方执行对应外层 `continue :outer`；
   - **嵌套多 `yield` 展开时的控制码逐层转译（闭环复核 R-2）**：当外层 `for` 的循环体本身已被外提为局部函数，且其内部又嵌套调用另一个多 `yield` `iter fn` 时：
     - 内层 `for` 结束后若收到 `CTRL_OUTER_BREAK(0)` / `CTRL_OUTER_CONT(0)`（目标指向**紧邻的外层 `for` 自身**），外层外提函数直接将其就地转译为 `CTRL_BREAK`（`1`）/ `CTRL_NEXT`（`0`）并返回给外层 `iter fn`；
     - 若收到 `CTRL_OUTER_BREAK(k)` / `CTRL_OUTER_CONT(k)`（$k \ge 1$，目标指向**更外层循环**），外层外提函数按当前作用域正常 LIFO 清理自身局部后，将深度减 1 映射为 `CTRL_OUTER_BREAK(k - 1)` / `CTRL_OUTER_CONT(k - 1)` 继续向外回传；
     - 若收到 `CTRL_RETURN`（`2`），内外层共享顶层调用函数的 `ret_slot` 指针，清理当前外提函数局部后直接回传 `CTRL_RETURN`（`2`）逐层冒泡至最外层调用函数返回；
   - **四大核心收益**：① `iter fn` 的全部局部变量与嵌套块原样留在各自词法作用域内，严格遵守 C99 生存期规则（以 `-Wall -Wextra -Werror` 与 ASan/UBSan/LSan 0 报警作为落地验收门禁）；② 每个 `yield` 站点按自身精确嵌套深度自动生成标准 LIFO 析构与 `frameCleanupFn` 清理点，无需手工维护按站点区分的 drop 标志机；③ JS/`jrt` 天然同构支持，无需平坦状态机变换；④ `body` 唯一无膨胀，彻底取消 `MAX_YIELD_SITES` 人为限制。

---

### 3.4 视图 `Origin` 溯源、效果推导与跨模块展开边界（闭环 A-M1 / a-1 / a-4 / `P23b-Q3`）

1. **视图 `Origin` 精准溯源（解锁 `std.str.split_byte` 零拷贝返回子串）**：
   - 检查器在分析 `iter fn` 定义体时，复用现行 `FlowImpl` 视图流引擎汇总所有 `yield` 站点的来源并集，记为 `YieldOrigin(iter_fn)`；
   - **例（闭环 a-4，合规顶层自由函数写法）**：`pub iter fn split_byte(s: str, sep: u8) -> str` 体内 `yield s[start..i]`，推导 `YieldOrigin = In(s)`。于是在 `fn first_seg(line: str) -> str? { for seg in split_byte(line, 44u8) { return seg } return null }` 中，`seg` 自动继承 `Origin = Origin(line) = In(line)`，`return seg` 经 `R09 §3.3` 合法通过！而若 `line` 来自局部 `String`，`return seg` 精确报 **`E0207_LOCAL_VIEW_RETURN_ESCAPE`**；
   - **禁止逃逸 `iter fn` 局部视图（精确对账 `R09` 诊断码，闭环 a-1）**：若 `YieldOrigin` 包含 `iter fn` 自身局部根（`LocalFrame(iter_fn)`），该 `yield` 视图仅限当次 `body` 内部读取，严禁逃出 `for` 块：
     - 赋给块外更长寿变量 / 存入结构体字段或容器：按 `R09 §3.1` 报 **`E0203_VIEW_STRUCT_ESCAPE`**；
     - 经块尾表达式含块内局部令牌流入外层绑定：按 `R09 §3.2` 报 **`E0202_VIEW_INVALIDATION`**；
     - 经 `return` 或函数尾返回：按 `R09 §3.3` 报 **`E0207_LOCAL_VIEW_RETURN_ESCAPE`**。
2. **效果推导**：`iter fn` 函数体（含 `DropEff`）的效果摘要按既有 `inferEffects` 规则在调用点并入外层调用方函数的效果集（跨模块经 `.jnsum` 传递）。
3. **跨模块原位展开与 C99 私有符号按需提升（闭环 A-M1 / `P23b-Q3`）**：
   - `.jni` 蓝图只写签名 `pub iter fn iterate(self) -> T`，绝不泄露实现体到头文件契约；
   - 与 `P-30 v2` 裁定 5A（`pub @spin fn` 须在调用方按源码展开到 `.spun/` 并接受调用方可见性检查，因此必须禁止引用私有项）**有意不同**：**`iter fn` 在定义模块已完成 100% 静态类型、借用与可见性检查（支持普通受约束泛型 `impl<T> VecDeque<T> { pub iter fn iterate(self) -> T }`），下游仅在 `backend/lower/` 复用其已验证的 Core IR**，因此**允许 `pub iter fn` 读取本结构体私有字段并调用本模块私有辅助函数**（否则 `HashMap.iterate` 等容器无法封装私有字段）；
   - **C99 多 TU 私有符号按需提升规则（解决 `emit_decl.ts` `static` 链接失败，闭环 A-M1）**：
     - 现行 `C99-2b` 多模块分离编译将私有自由函数、私有闭包体与清理回调默认发为 TU 内部 `static`，公开 `.h` 防火墙头不含私有原型（结构体私有字段已随类型定义可见，不受此限）；
     - 编译器后端须在构建图内静态收集被任意 `pub iter fn` 体直接或间接引用的本模块私有项（私有自由函数、私有辅助闭包体、帧清理回调、私有 `static` 绑定及必要私有辅助 `typedef`）；
     - 仅将这些被跨模块展开体可达的私有项，在定义模块 `.c` 中**按需提升为带包/模块唯一前缀的外部链接内部符号**（如 `__jn_int_<pkg>_<mod>_<sym>`，去掉 `static`），其原型写入独立的编译器内部展开头（`<mod>.iter.internal.h`，**绝不写入对外公开 `.h` 防火墙头或 `.jni` 蓝图**），保证下游 TU 展开后 100% 链接通过且零破坏源码级模块封装；
     - 跨包分发时，随包第三平面产物（`.jnast` / 编译期模块核心 IR，与 `P-30 v2` 拍板 5A 共享载体）携带 `pub iter fn` 的已检查 Core IR 及上述可达私有符号表；JS 后端一次接收全模块生成预计不受影响，实施阶段仍须以跨模块调用私有自由函数的探针在 `E50` 双后端验真。

---

## 4. 正反例矩阵、触点清单与双后端验证方案

### 4.1 核心正反例对照表

| 编号 | 场景 | 期望结果（`check` / `jrt` / `C99`） |
| :-: | :--- | :--- |
| **`P1`** | `struct RingBuf<T: NonView>` 私有字段实现 `pub iter fn iterate(self) -> T` 并调用本模块私有自由函数 `probe_next`，下游模块调用 `for x in ring` | `check` 0 诊断；外部模块调用可正常遍历而不暴露 `RingBuf` 私有字段，C99 多 TU 下 `probe_next` 自动按需提升为内部符号链接通过；`jrt` 与 C99 结果一致、0 堆分配 |
| **`P2`** | 顶层自由函数 `pub iter fn split_byte(s: str, b: u8) -> str` 惰性产出子切片，在 `fn first(line: str) -> str?` 内 `for seg in split_byte(line, 44u8) { return seg }` | `FlowImpl` 推导 `YieldOrigin = In(s)`，`return seg` 0 诊断通过；双后端零分配运行通过 |
| **`P3`** | 含多 `yield` 站点与局部 `heap Node` 的 `iter fn`，调用方分别执行 `continue`、`break`、`break :outer`、`return`、`?` 与中途可恢复故障 | 多 `yield` 外提局部函数 + 控制码分派，严格 C99（`-Wall -Wextra -Werror` + UBSan/ASan/LSan）与 `jrt`（`--strict-handles` / `--rt-audit=alloc`）均精确析构、0 泄漏、0 双释 |
| **`P4`** | 协同 `P39-2`：`HashMap<K, heap V>` 实现 `pub iter fn into_iterate(own self) -> (K, heap V)`，体内写 `yield (own entry.key, own entry.val)`，调用方 `for own (k, v) in own map` 中途 `break` | 0 诊断（零 `W0203`）；已产出元素由循环体析构，未产出残余元素随 `__iter_self` LIFO 析构，`E46` 故障注入 0 泄漏 |
| **`N1`** | `for x in ring { ring.push(1) }`（迭代体修改冻结宿主） | 静态报 **`E0202_VIEW_INVALIDATION`** / **`E0106`** |
| **`N2`** | 递归 `iter fn rec(n: isize) -> isize { for x in rec(n - 1) { yield x } }`、互递归 `a <-> b` 或嵌套深度超 `MAX_ITER_INLINE_DEPTH = 16` | 静态环/深度检测拦截报新设专码 **`E0354_ITER_FN_RECURSION_OR_DEPTH`** |
| **`N3`** | `val g = ring.iterate()`（非 `for` 位作值）或在普通 `fn` / 嵌套闭包体内写 `yield 1` | 前者报现行 **`E0349_ITER_CALL_NOT_VALUE`**；后者报新设专码 **`E0120_YIELD_OUTSIDE_ITER_FN`** |
| **`N4`** | 借用 `iter fn (self)` 内写 `yield own self.buf[0]`；或在 `iter fn` 内写带值 `return 42`；或在 `trait` 中写 `iter fn` | 分别报 **`E0211`**、**`E0345`**、**`E0105`**（收窄 `R14` 后解析期确定性报错，不误用 `E0112`） |
| **`N5`** | 经 `gc` 路径迭代 `for x in g.ring { g2.ring.push(1) }`（`g2` 为 `g` 别名） | `check` 通过，运行期因整段 `for` 持有 `KB` 读守卫，别名写入立即触发可恢复故障 **`RUNTIME_BORROW_VIOLATION`**（零 UAF） |
| **`N6`** | 在 `iter fn` 的 `mask [Unsafe] { yield x }`、`uncheck(a) { yield a[i] }` 或 `rcheck(h) { yield v }` 内写 `yield` | 静态拦截报新设专码 **`E0229_YIELD_IN_RESTRICTED_BLOCK`**（防效果洗白与守卫外溢） |
| **`N7`** | 经 `gc` 路径迭代用户容器时修改同一 `gc` 对象的其他字段：`for x in g.ring { g.total += x }`（及别名 `g2.total += x`）；或经 `gc` 路径调用产出视图的 `iter fn`（`for s in g.lines()`） | 同绑定 `g.total += x` 静态报 `E0202`/`E0106`、别名 `g2.total += x` 运行期由 `KB` 报 `RUNTIME_BORROW_VIOLATION`（与内建 `R13 §8.3` 复制脱糖区分）；视图产出 `g.lines()` 静态报 **`E0215_VIEW_FROM_MANAGED_OBJECT_FORBIDDEN`** |

### 4.2 新增诊断码登记与全仓触点清单

已核查 [`R15`](../reference/15_diagnostics_registry.md) 与全仓 16 份活跃提案，`E0120`、`E0229`、`E0354` 均 100% 空闲且严格归属各自码族（拍板登记 `R15` 时锁定）：

| 码 | 全名 | 级别 | 状态 | 定义处 | 判定 |
| :--- | :--- | :-: | :--- | :--- | :--- |
| `E0120` | `E0120_YIELD_OUTSIDE_ITER_FN` | E | 已分配 *(拍板后登记)* | `R01 §6.2` | `yield` 语句出现在非 `iter fn` 函数体（普通 `fn`、嵌套闭包体 `fn(...) { ... }` 或契约表达式）内 |
| `E0229` | `E0229_YIELD_IN_RESTRICTED_BLOCK` | E | 已分配 *(拍板后登记)* | `R01 §6.2`、`R04 §5` | `yield` 语句词法嵌套于 `mask [...]`、`uncheck(...)` 或 `rcheck(...)` 受限块内（防止原位展开将调用方循环体包入效果消解区或守卫区） |
| `E0354` | `E0354_ITER_FN_RECURSION_OR_DEPTH` | E | 已分配 *(拍板后登记)* | `R01 §6.2` | `iter fn` 存在直接或间接递归调用环（$G_{\text{iter}}$ 有环），或非递归静态嵌套展开深度超过 `MAX_ITER_INLINE_DEPTH = 16` |

- **规范与真值源（逐条点名，闭环 A-M3 / 复核 R-1 / R-4）**：
  - `R01 §6.2`：解除 `.jn` 用户 `iter fn` / `yield` 门禁，登记 `MAX_ITER_INLINE_DEPTH = 16` 与双边契约；**明确改写 `R01 §6.2.2` 第 1 条**（放行 `own self` 消费 `iter fn` 作消费遍历源，仅禁借用 `iter fn` 作消费源）与 **`R01 §6.2.3`**（精细化 `yield own` 仅禁于借用 `iter fn`，在消费 `iter fn` 具名位置必写、右值临时量不写外层 `own`）；
  - **`R08 §4.4–§4.5`**：`§4.4` 补齐 `iter fn` 迭代冻结与 `gc` 路径 `KB` 读守卫衔接；**明确改写 `R08 §4.5`**（将消费式遍历扩展至任意 `into_iterate(own self)` 与具名 `own self` `iter fn`，允许不可反驳消费模式如 `for own (k, v) in own c`，保留双绑定 `for k, v` 专用于借用二元迭代）；
  - `R09 §4`（`YieldOrigin` 并集与 `LocalFrame(iter_fn)` 逃逸分别对齐 `E0203`/`E0202`/`E0207`）、`R13 §8.5`（补用户 `iter fn` 经 `gc` 路径整段 `for` 登记 `KB`、与内建 `§8.3` 差异及与 `§8.1` `E0215` 分工）；
  - **`R14`（同步收窄三处产生式并 `grammar-sync`，闭环复核 R-1）**：移除 `.jn` `iter`/`yield` 的 `E0109` 门禁；收窄 `TraitMethodDecl` / `ImplTraitMethod` 禁 `iter`、拆出不含 `! ErrorSpec` 的 `IterReturnSpec`、规定 `@spin` 与 `iter` 互斥，使三类非法写法在解析期确定性报 `E0105`；
  - **`R15`（闭环复核 R-4）**：登记 `E0120`/`E0229`/`E0354` 并**同步改写现行 `E0349_ITER_CALL_NOT_VALUE` 判定文案**（由“仅允许直接作借用 `for ... in <iter-call>`”扩展为“借用 `for ... in <iter-call>`、消费 `for own ... in own <iter-call>` 或惰性管道左端流源”），运行 `diag-sync`；
- **编译器前端与检查器**：`syntax/` 放开 `iter`/`yield` 门禁（保留 `mut self` 及非接收者 `mut`/`own` 形参报 `E0109`）、`verify/decl_check/`（`iter fn` 合法性、`trait` 禁 `iter fn` 报 `E0105`、`E0120`/`E0229`/`E0354` 检查、一元/二元 `yield` 分流）、`verify/ownership/`（双边 `yield` 契约 CFG、`YieldOrigin` 溯源、`for` 冻结与 `gc` `KB` 隐式守卫、`P39-2` `yield own` 与 `W0203` 右值临时量分流）；
- **共用降级与双后端**：`backend/lower/`（基于已解析 `SymbolId` 的卫生展开：单 `yield` 直联 + 多 `yield` 外提唯一不可逃逸局部函数与控制码分派，统一服务 `C99` 与 `JS`/`jrt`）；`backend/c99/`（`pub iter fn` 可达私有符号按需提升至 `__jn_int_<pkg>_<mod>_<sym>` + 内部头，全部 `iter fn` 局部槽位纳入 `frameCleanupFn`）；`E50` 双后端黄金差分（含跨模块私有辅助函数探针）与 `E46` 故障注入（含多 `yield` 站点中途故障用例）验真；
- **实施建议**：在 `v0.3` Wave 2B 与 **`P-39 v1.2` `P39-2`（`into_iterate`）合批或背靠背紧邻落地**（同步校订 `P-39 v1.2` 第 267 行 `yield (own entry.key, own entry.val)` 示例），一次打通借用迭代与消费迭代，立即解锁 `std.collections` / `std.str` / `std.path`。

---

## 5. 待裁定项（`P23b-Q1`～`Q8`，`v1.2` 正文已按推荐方案统一撰写，复核全数同意，供用户拍板）

| 编号 | 裁定议题 | 候选方案对比与红队意见 | 推荐方案 |
| :---: | :--- | :--- | :---: |
| **`P23b-Q1`** | **开放范围（原 `P-23` 第 3 步 vs 第 5 步）** | **A（推荐，复核同意）**：直接向官方 `std` 与全部用户包同步放开 `.jn` 中的 `iter fn` / `yield`（A-B1/A-B2/A-M1 `std` 自身必踩，选 B 无法规避，故无必要制造二等公民断层）；<br>**B（保守分步）**：先仅对 `STD_PKG_ID === "std"` 放开。 | **选 A** |
| **`P23b-Q2`** | **多 `yield` 站点降级策略与递归环诊断码（闭环 A-B2 / A-M4 / 复核 R-2）** | **A′（推荐，复核同意）**：$m = 1$ 直接原位内联；$m \ge 2$ 将 `body` 外提为唯一不可逃逸局部函数（C99 `static` + 栈 `env*` / JS 嵌套函数）+ 无冲突控制码（`0`/`1`/`2`/`3+2k`/`4+2k` 与嵌套逐层转译）分派，规避 C11 生存期 UB 并取消 `MAX_YIELD_SITES`；递归环与超 `MAX_ITER_INLINE_DEPTH = 16` 设专码 **`E0354_ITER_FN_RECURSION_OR_DEPTH`**（不复用 `E0342`）；<br>**B**：$m$ 较小时多份复制 `body`。 | **选 A′** |
| **`P23b-Q3`** | **跨模块 `pub iter fn` 展开位置与 C99 私有符号链接（闭环 A-M1）** | **A（推荐，红队同意并补按需提升）**：`iter fn` 在定义模块完成 100% 静态检查（允许访问私有字段与私有辅助函数，与 `P-30` 5A 因展开层级不同而有意区分），随第三平面 `.jnast` 携带 Core IR 供下游 `backend/lower/` 原位展开；**补 C99 按需提升规则**：仅将被 `pub iter fn` 可达的本模块私有项提升为带模块前缀的内部外部链接符号并写入内部展开头（不进公开 `.h`/`.jni`）；<br>**B**：仿 `.spun` 禁引私有项（`HashMap.iterate` 等标准库容器无法封装，不可行）。 | **选 A** |
| **`P23b-Q4`** | **`|>` 惰性流管道（`<iter-call> |> ...`）处置** | **A（推荐，红队同意）**：本轮维持 `<iter-call> |> ...` 继续报 `E0109` 留待后续专项，先集中把 `for ... in c` / `for own ... in own c` 借用与消费双轨迭代打透并解锁 `std` 批次 S2；<br>**B**：同批设计并放开惰性流组合子管道。 | **选 A** |
| **`P23b-Q5`** | **经 `gc` 路径到达的接收者 / 借用实参冻结保护（新增，A-B1）** | **A（推荐，红队推荐）**：接收者或任一只读借用实参经 `gc` 共享边到达时，在整段 `for` 寿命内自动登记 `R13 §8.5` 读访问 `KB` 隐式守卫，循环体内别名写入触发可恢复故障 `RUNTIME_BORROW_VIOLATION`；<br>**B**：静态拒绝经 `gc` 路径调用用户 `iter fn`（作为 `E0215` 新变体）。 | **选 A** |
| **`P23b-Q6`** | **首版 `iter fn` 参数与接收者模态边界（新增，A-M5）** | **A（推荐，红队推荐）**：首版接收者仅开放只读 `self` 与消费 `own self`，非接收者形参仅开放默认只读借用；`iter fn (mut self, ...)` 与非接收者 `mut`/`own` 形参首版报 `E0109`，缩小首版 L0 证明面；<br>**B**：首版即放开 `mut self` 与任意 `mut`/`own` 形参。 | **选 A** |
| **`P23b-Q7`** | **`yield` 词法位于 `mask` / `uncheck` / `rcheck` 块内（新增，A-M2）** | **A（推荐，红队推荐）**：静态禁止 `yield` 词法嵌套于 `mask`/`uncheck`/`rcheck` 块内，报新设专码 **`E0229_YIELD_IN_RESTRICTED_BLOCK`**，彻底杜绝效果洗白与守卫外溢；<br>**B**：允许写法但规定语义上调用方 `body` 位于受限区之外（实现与直觉割裂）。 | **选 A** |
| **`P23b-Q8`** | **消费式二元迭代的绑定形态与消费源语法（新增，A-M3）** | **A（推荐，红队推荐）**：消费 `iter fn (own self)` 统一按一元载荷产出，二元消费使用元组模式 **`for own (k, v) in own c`**（体内写 `yield (own a, own b)`），同步允许 `for own pat in own <iter-call>` 并同批改写 `R01 §6.2.2`/`§6.2.3` 与 `R08 §4.5`；<br>**B**：放开双绑定写 `for own k, own v in own c`。 | **选 A** |

---

## 附录 A：独立红队评审报告（claude-acceptance，2026-12-11）

> **评审单**：[`T-20261211-p06v2-p23b-proposals-review`](../../../handoff/T-20261211-p06v2-p23b-proposals-review.md)；**评审基线**：`develop @ df7d0c6eb`（本附录之外正文未改动）；**评审方**：`claude-acceptance`（非提案作者）。
> **口径**：按 [`spec_change_sop.md`](../../../rules/spec_change_sop.md) §3 第 2 步分 Blocker / Major / Minor；“实测”指本评审在基线上跑出的结果；源码位置均按基线提交引用。

### A.1 总体结论

**需修订后再拍板。** 共 **Blocker 2 / Major 5 / Minor 6**，另新增待裁定项 `P23b-Q5`～`Q8`。

- 方向正确：原位展开是 `R01 §6.2.2` 第 2 条的现行定义；`R14` 第 191 行 `FnHeader`、第 269 行 `YieldStmt` 与 `E0349` 的引用均属实；探针 q5 实测 `iter fn` / `yield` 现报 2 × `E0109`，与 §1 一致。
- 但“检查在定义处完成、展开在 `backend/lower/` 完成”这一分工，在两处缺少规则：
  1. **经 `gc` 路径到达的接收者**：`R13 §8.2` 已证明按名冻结在这种情形下不完备，内建 `for` 为此专门做槽位索引脱糖，用户 `iter fn` 体无法照做（A-B1）；
  2. **多 `yield` 的 `goto` 回跳方案**：在 C 中属于未定义行为，在 JS 中没有对应构造（A-B2）。
- 跨模块私有符号问题已由 C99 后端源码坐实（A-M1）。此外，`yield` 位于 `mask` / `uncheck` / `rcheck` 块内时，调用方循环体会被“包进”库方的消解区，造成效果洗白（A-M2）。

### A.2 Blocker

#### A-B1　接收者经 `gc` 路径到达时，`PlaceRoot` 冻结可被别名绕过，`iter fn` 跨 `yield` 持有的借用会悬垂

- **证据**：
  - [`R13` §8.2](../reference/13_gc_and_managed_heap.md) 原文：“`for` 容器冻结同样按名冻结……对经 `gc T` 路径到达的容器 `gc_obj.items` 可被任意别名绕过，故须由 §8.3 槽位索引脱糖承接”；
  - §8.3 把内建 `iterate(self)` 在 `gc` 成员路径上的 `for` 降级为“每轮重新读 `len()`、按复制提取”；
  - §8.5 规定元素为 `UniqueMove` 时，要在 `gc` 对象上登记读访问 `KB`。
- **攻击**：`struct RingBuf<T> { buf: Vec<T>, … }` 的 `pub iter fn iterate(self) -> T { … yield self.buf[i] … }`，在调用方写成 `for x in g.ring { g2.ring.push(…) }`，其中 `g2` 是 `g` 的 `gc` 别名。
  - 提案 §3.2 阶段 1 只冻结 `PlaceRoot(recv)`，即名字 `g`；
  - `iter fn` 体在定义处按“`self` 是冻结的只读位置”完成检查，跨 `yield` 持有 `self.buf` 的位置借用（或局部 `[]T` 视图）；
  - `g2.ring.push` 触发 `realloc` 后，恢复执行的 `iter fn` 读到悬垂缓冲。
  用户 `iter fn` 体是任意代码，无法套用 §8.3 的槽位索引脱糖。
- **修订要求**（`P23b-Q5`）：
  - **推荐**：接收者或任一借用实参经 `gc` 路径到达（含 `gc T` 自动脱壳）时，对路径上的每个 `gc` 对象，在整个 `for` 寿命内登记 `R13 §8.5` 读访问 `KB`，别名写入在运行期报 `RUNTIME_BORROW_VIOLATION`；
  - **备选**：静态拒绝，作为 `E0215` 的新变体，提示先把元素复制出来；
  - 同理核对 `handle` guard 与 `arena` 指针作接收者的情形；
  - 在 §4.1 补一条对应反例。

#### A-B2　多 `yield` 的“单份 `body` + 恢复标签 `goto`”在 C 中是未定义行为，在 JS 中不可直接实现，`P23b-Q2` 方案 A 按原文不可实施

- **证据**：§3.3 末段与 `P23b-Q2` A 写的是“为当前 `for` 生成唯一一份 `body` 代码块，配合 `__yield_resume_id` + `switch`/`goto` 回到对应 `yield` 后继点”。
- **问题**：
  1. **C 的生存期规则**：C11 §6.2.4p6 规定，块内自动对象的生存期在“该块执行以任何方式结束”时终止。`body` 在 `yield` 所在嵌套块之外，从 `yield` 跳到 `body` 就结束了 `iter fn` 内层 `if`/`while` 块的执行；再 `goto` 回来时，块内局部量的值**不确定**。这不是 `-Wall -Wextra` 能拦下的错误，`-O2` 下可能被错误编译，UBSan 也不保证报出。
  2. **JS 没有 `goto`**：要回到嵌套 `while` 中间继续执行，需要把整个 `iter fn` 体变换为平坦状态机（类似 regenerator），§4.2 的“`backend/js/gen.ts` + `jrt.ts` 同构支持”没有给出任何方案。
  3. **LIFO 依赖恢复点**：提前 `break` 时需要析构哪些 `iter fn` 局部量，取决于当前停在哪个 `yield`，必须有按站点区分的析构表或 drop 标志。§3.3 表第 2、3、6 行没有交代，C99 可恢复故障的 `frameCleanupFn`（`emit_stmt.ts:1676`）同样需要覆盖这些槽位。
- **修订要求**（`P23b-Q2`）：
  - **推荐**：$m = 1$ 时直接内联，即现方案；$m \ge 2$ 时把 **`body` 外提为局部函数**（C99 为 `static` 函数 + 指向调用方局部量的环境结构体；JS 为内部函数），在每个 `yield` 站点调用，`break` / `continue :outer` / `return` / `?` 通过返回控制码回传，由站点分派。`iter fn` 局部量留在原位，既没有 C 生存期问题，JS 也天然可行，`MAX_YIELD_SITES` 随之可以取消；
  - **备选**：$m$ 较小时复制 `body`；
  - 如坚持状态标签方案，必须写明“全部 `iter fn` 局部量（含临时量）提升到展开块顶层 + 每站点 drop 标志 + JS 状态机变换”的完整规则。

### A.3 Major

#### A-M1　跨模块原位展开引用定义模块的 `static` 私有函数，C99 多 TU 下无法编译或链接（已由源码坐实）

- **证据**：
  - `compiler/src/backend/c99/emit_decl.ts:2047-2062` 的 `emitMonoFnFwdDecls` 把非外部函数一律发为 `static`，放进定义模块的 `privateFwdDecls`；
  - `context.ts:1135-1144` 的 `isExternalFn` 规定：`pub` 自由函数、全部方法（`ownerTypeKey !== null`，含私有方法）是外部的，**私有自由函数不是**；
  - `emit_modules.ts:105-127` 生成的模块 `.h` “只含对外公开 / 跨模块原型，绝不含私有 static 函数”，各模块 `.c` 独立成 TU（第 158-185 行）。
- **后果**：
  - `HashMap.iterate` 若调用本模块私有自由函数 `probe_next(...)`，在下游 TU 展开后就引用了一个不可见的 `static` 符号；
  - 模块级私有 `helpers`（闭包体、清理回调）、帧 `typedefs` 与模块私有 `static` 绑定也有同样问题；
  - 私有方法因为一律 `extern`，碰巧不受影响，但这是实现巧合，不是规范保证。
- **修订要求**（`P23b-Q3`）：
  - **推荐**在 A 的基础上补“**按需提升**”规则：被跨模块展开体引用的私有项，以带模块前缀的内部符号（如 `__jn_int_<mod>_<fn>`）发为外部链接，原型写入单独的内部头（不进 `.jni` 防火墙公开头）；
  - 写明这一点与 `P-30 v2` 裁定 5A（“`pub @spin fn` 定义处禁止引用私有项”）**有意不同**的理由：`iter fn` 已在定义处完成检查，只是后端复用其 IR；
  - JS 后端 `generateJs` 一次接收全部模块（`gen.ts:7473`），预计不受影响，但需实施方用探针确认。

#### A-M2　`yield` 位于 `mask [Unsafe]` / `uncheck(...)` / `rcheck(...)` 块内时，调用方 `body` 被包进库方的消解 / 守卫区

- **证据**：
  - `R01 §6.2.2` 第 2 条规定，展开后的代码**就是语义**；
  - [`R04` §5.2/§5.3](../reference/04_errors_and_effects.md) 规定 `mask [Unsafe]` 是消除 `Unsafe` 的唯一途径，并且要“阻断向上推导”。
- **攻击**：库的 `iter fn` 写成 `mask [Unsafe] { … yield x … }`。调用方模块没有 `Unsafe` 授予，却在 `for` 体里解引用裸指针：展开后这段代码位于库的 `mask` 块内，`Unsafe` 被吸收，`E0204` 漏报。`uncheck` 的免检证明（`BoundsProver`）与 `rcheck` 的守卫，也会在跨越任意调用方代码时继续生效。
- **修订要求**（`P23b-Q7`）：
  - **推荐**：`yield` **禁止**出现在 `mask` / `uncheck` / `rcheck` 块内（新诊断码）；
  - **备选**：规定 `body` 在语义上位于这些区域之外，效果推导与免检范围都不覆盖 `body`。

#### A-M3　消费式二元迭代的绑定形态三方矛盾：`HashMap.into_iterate` 写得出、用不了

- **证据**：
  - 本提案 §3.1 第 2 条：返回类型写成顶层二元组 `-> (A, B)` 时，调用点**必须双绑定** `for k, v in …`；
  - [`R08 §4.5`](../reference/08_ownership_and_borrowing.md) 现行规定：“消费式遍历仅限单绑定……双绑定任何绑定均不得带 `own`”；
  - [`P-39 v1.2`](./container_extensibility_and_inline_buf_proposal.md) §3.2 第 253 行与第 262-267 行：`pub iter fn into_iterate(own self) -> (K, V)` 以 `yield own (own entry.key, own entry.val)` 产出，调用写 `for own (k, v) in own c`（元组模式）。
- **后果**：按本提案规则，二元消费迭代只能双绑定，而双绑定又不许带 `own`。结论是 `std.collections` 映射类容器的消费式遍历**无合法写法**。
- 另有两处同类问题：
  - `R01 §6.2.2` 第 1 条现行写明“禁止 `iter fn` 调用作消费式遍历迭代源（报 `E0211`）”，§6.2.3 写明“严禁 `yield own`”。本提案 §4.2 只笼统写了“`R01 §6.2`”，没有点名要改写这两条；
  - §3.2 阶段 1 写“仅经 `for own pat in own c` 触发”，与 `P-39` 第 256 行允许 `for own … in own <iter-call>` 不一致。
- **修订要求**（`P23b-Q8`）：
  - **推荐**：消费式二元 `iter fn` 用 `for own (k, v) in own c` 元组模式，并修改 §3.1 第 2 条的判别规则（`own self` 二元生成器按元组产出），同步改写 `R08 §4.5`；
  - 与 `P-39` 统一“消费源”的语法范围；
  - 在 §4.2 触点中逐条点名 `R01 §6.2.2` 第 1 条、§6.2.3 与 `R08 §4.5`。

#### A-M4　诊断码误配与缺码（R15 单一真值源）

- `trait` 中写 `iter fn`，§3.1 写“报 `E0105` 或 `E0112`”。但 `E0112` 是 `UNKNOWN_ATTRIBUTE`（R15 第 50 行），与此无关。应只用 `E0105`，或新设专码。
- 递归环拟复用 `E0342_CYCLIC_TYPE_OR_CONST`。R15 第 123 行把它限定为“`type` 别名或 `const` 循环依赖”，语义不符。建议设专码，或正式扩写 `E0342` 的判定（须走 `diag-sync`）。
- 普通 `fn` / 闭包体内写 `yield`、超出 `MAX_ITER_INLINE_DEPTH` 或 `MAX_YIELD_SITES`，正文只写“静态语法/语义错误”，**没有码**。
- `iter fn` 内写带值 `return` 报 `E0345_TYPE_MISMATCH`，可以接受。

#### A-M5　定义处模块化检查的“`yield` 契约”没有成文；`mut self` 与其他 `own` 形参的 `iter fn` 未覆盖

- **问题**：§3.4 说“检查在定义处 100% 完成”，却没有写明检查器在 `yield` 处对外部世界作何假设。健全性依赖一条双边契约：
  1. **定义侧**：把 `yield e` 视为调用一个不透明过程，它可以执行任意代码，但**不能**触及已冻结的接收者 / 借用实参，也不能触及 `iter fn` 局部量；因此跨 `yield` 的借用和视图保持有效；
  2. **调用侧**：保证 `body` 遵守上述冻结。冻结完备性的边界正是 A-B1 的 `gc` 情形。
- **未覆盖**：
  - `iter fn (mut self)` 是否允许（冻结应升级为独占）；
  - `self` 以外的 `own` / `mut` 形参在展开中的所有权去向；
  - `yield` 产出右值临时量时 `own` 的写法：`P-39` 要求 `UniqueMove` 必须写 `yield own`（漏写报 `E0211`），而 `W0203` 判定 `own` 作用于“调用返回值、构造表达式”属多写。二者在 `yield own make()` 上冲突。
- **修订要求**：把双边契约写成 §3.2 的规范条款；`mut self` / 其他形参的范围列入 `P23b-Q6`；写明 `own` 的必写要求只针对具名位置，临时量一律不写。

### A.4 Minor

1. **a-1** §3.4 第 1 条“赋给块外变量报 `E0202`”：视图驻留到更长寿位置的基本判定是 `E0203`（R09 §3.1 基本形）。`E0202` 的“块尾视图……流入外层绑定”只覆盖块尾值。请按 R09 写明各情形用哪个码。
2. **a-2** `yield own (own a, own b)`（`P-39` 第 267 行）中，外层 `own` 作用于元组构造，按 `W0203` 属多写。二元消费产出的规范写法应统一为 `yield (own a, own b)`，或另定专门规则。
3. **a-3** 展开须在**已解析的 IR** 上进行，以排除名字捕获：`iter fn` 局部量 `i` 与调用方 `body` 中的 `i` 互不遮蔽。正文只给 `__iter_self` 一个卫生名，建议写成一条通用规则。
4. **a-4** 示例 `pub iter fn split(self: str, sep: u8)` 不是合法接收者写法，而且对内建 `str` 写固有 `impl` 会触发 `E0513`。`std.str.split` 应写成自由函数 `split(s: str, sep: u8)`，P2 用例同步修改。
5. **a-5** `MAX_ITER_INLINE_DEPTH = 16` / `MAX_YIELD_SITES = 16` 是语言可观测上限，应写进 `R01 §6.2` 并配码。若采纳 A-B2 的推荐方案，`MAX_YIELD_SITES` 可以删除。
6. **a-6** §3.3 表第 6 行“可恢复故障按既有栈帧异常拆除链”：C99 侧要确认提升后的 `iter fn` 槽位与 drop 标志已纳入帧清理回调，并在 `E46` 故障注入中给出多 `yield` 用例。

### A.5 实测与核对记录（基线 `df7d0c6eb`）

探针 q5 见 [`docs/tests/2026-12-11_p06_p23b_review_probes/`](../../../tests/2026-12-11_p06_p23b_review_probes/run_probes.sh)。

| 项 | 方法 | 结果 |
| :-- | :-- | :-- |
| q5 | 在 `impl R` 中写 `pub iter fn it(self) -> i64 { yield 1 }` 并 `check` | 2 × `E0109_DEFERRED_FEATURE_NOT_IN_MVP`，与 §1 一致 |
| R14 行号 | `sed -n 191p;269p` | `FnHeader`（`[ "async" \| "iter" ]`）、`YieldStmt = "yield" , Expr` 属实 |
| R15 码义 | 逐条比对 R15 第 50/58/59/64/123/126/130/165 行 | `E0349`、`E0211`、`E0345` 引用正确；`E0112`、`E0342` 误配（A-M4） |
| C99 链接 | 阅读 `emit_decl.ts:2047-2062`、`context.ts:1135-1144`、`emit_modules.ts:105-185` | 私有自由函数 `static`、公开头不含私有原型（A-M1） |
| gc 冻结 | 阅读 `R13 §8.2–§8.5` | 按名冻结对 `gc` 路径不完备，已由规范明文承认（A-B1） |
| P-39 协同 | 阅读 `P-39` 第 252-275 行 | 二元消费迭代写法与本提案 §3.1、`R08 §4.5` 冲突（A-M3） |

### A.6 待裁定项独立建议与新增项

| 编号 | 评审建议 | 理由 / 附加条件 |
| :-: | :-- | :-- |
| `P23b-Q1` | **有条件同意 A**（一步平权） | 前提：A-B1、A-B2、A-M1 先闭环。这三项与开放范围无关（`std` 自己就会踩到），选 B 也不能规避，所以没有理由为它们而保守分步 |
| `P23b-Q2` | **不同意 A 原文；推荐 A′** | $m=1$ 直接内联；$m \ge 2$ 把 `body` 外提为局部函数，配控制码返回（A-B2）。递归环**设专码**，不复用 `E0342` |
| `P23b-Q3` | **同意 A，补“私有项按需提升为内部符号”** | 见 A-M1；写明与 `P-30` 5A 的差异理由 |
| `P23b-Q4` | **同意 A** | `\|>` 惰性流继续保持 `E0109` |
| **`P23b-Q5`（新）** | `gc` 路径接收者 / 实参（A-B1）：**推荐整段 `for` 登记 `KB` 运行期读访问** | 备选：静态拒绝 |
| **`P23b-Q6`（新）** | `iter fn (mut self)` 及 `self` 以外的 `own`/`mut` 形参（A-M5）：**推荐首版只开放 `self` / `own self` 接收者与只读形参**，其余报 `E0109` | 缩小首版证明面 |
| **`P23b-Q7`（新）** | `yield` 位于 `mask` / `uncheck` / `rcheck` 块内（A-M2）：**推荐禁止并设码** | 防效果洗白与守卫外溢 |
| **`P23b-Q8`（新）** | 消费式二元迭代的绑定形态（A-M3）：**推荐 `for own (k, v) in own c`** | 与 `P-39` 合批改写 `R08 §4.5` |

---

## 附录 B：`v1 → v1.1` 独立红队评审修订对账表（2026-12-11）

> **依据**：[附录 A（`claude-acceptance` 独立红队评审报告）](#附录-a独立红队评审报告claude-acceptance2026-12-11)（共 Blocker 2 / Major 5 / Minor 6；附录 A 原文保留不动）。

| 评审编号 | 级别 | 原问题摘要 | `v1.1` 修订处置与对应章节 | 性质 |
| :-: | :-: | :--- | :--- | :-: |
| **A-B1** | Blocker | 经 `gc` 路径到达的接收者绕过按名冻结（`R13 §8.2`），导致跨 `yield` 借用悬垂 | **已闭环（§2、§3.2.2 #1、§4.1 `N5`、`P23b-Q5`）**：经 `gc` 共享边到达的接收者或只读实参在整个 `for` 寿命内登记 `R13 §8.5` 读访问 `KB` 隐式守卫，别名写入运行期报 `RUNTIME_BORROW_VIOLATION`；同步核对并写明 `handle` guard 与 `arena` 指针闭环。 | 待裁定（已按推荐入稿） |
| **A-B2** | Blocker | 多 `yield` 的 `goto` 回跳在 C11 §6.2.4p6 属 UB，在 JS 中不可直接实现 | **已闭环（§2、§3.1 #4、§3.3、`P23b-Q2` A′）**：彻底废弃 `goto` 回跳；$m=1$ 原位直联，$m \ge 2$ 将 `body` 外提为唯一不可逃逸局部函数（C99 `static` + 栈 `env*` / JS 嵌套函数）+ 小整数控制码分派，自动保持严格 C99 生存期、LIFO 析构与 JS 同构，并取消 `MAX_YIELD_SITES`。 | 待裁定（已按推荐入稿） |
| **A-M1** | Major | 跨模块原位展开引用定义模块的 `static` 私有自由函数，C99 多 TU 下链接失败 | **已闭环（§3.4 #3、§4.1 `P1`、§4.2、`P23b-Q3`）**：补“按需内部符号提升”规则——仅将被 `pub iter fn` 可达的本模块私有项提升为带模块前缀的外部链接内部符号并写入独立内部展开头（不进公开 `.h`/`.jni`）；写明与 `P-30` 5A 有意差异及 JS 探针验真要求。 | 待裁定（已按推荐入稿） |
| **A-M2** | Major | `yield` 位于 `mask` / `uncheck` / `rcheck` 块内导致调用方 `body` 效果洗白与守卫外溢 | **已闭环（§3.1 #3、§4.1 `N6`、§4.2、`P23b-Q7`）**：静态禁止 `yield` 词法嵌套于 `mask`/`uncheck`/`rcheck` 块内，新设专码 `E0229_YIELD_IN_RESTRICTED_BLOCK`。 | 待裁定（已按推荐入稿） |
| **A-M3** | Major | 消费式二元迭代绑定形态三方矛盾；未逐条点名 `R01 §6.2.2`/`§6.2.3` 与 `R08 §4.5`；消费源语法未对齐 `P-39` | **已闭环（§3.1 #2、§3.2.2 #1、§4.1 `P4`、§4.2、`P23b-Q8`）**：消费 `iter fn (own self)` 统一按一元载荷产出，二元消费采用 `for own (k, v) in own c`；统一允许 `for own pat in own <iter-call>`；§4.2 逐条点名需改写的 `R01 §6.2.2` #1、`R01 §6.2.3`、`R08 §4.5`。 | 待裁定（已按推荐入稿） |
| **A-M4** | Major | `trait` 写 `iter fn` 误配 `E0112`；递归环误复用 `E0342`；非 `iter fn` 写 `yield` 与超限缺码 | **已闭环（§3.1 #1/#3/#4、§4.1 `N2`–`N4`、§4.2）**：`trait` 禁 `iter fn` 仅报 `E0105`；新增 `E0120_YIELD_OUTSIDE_ITER_FN`、`E0229_YIELD_IN_RESTRICTED_BLOCK`、`E0354_CYCLIC_ITER_FN` 三码（全仓空闲，严格对齐 `R15 §1` 码族）。 | 直接修订 |
| **A-M5** | Major | 定义处模块化检查的双边 `yield` 契约未成文；`mut self` / 其他 `own`/`mut` 形参未覆盖；`yield own` 与 `W0203` 在临时量上冲突 | **已闭环（§3.1 #1、§3.2.1、§3.2.2 #2、`P23b-Q6`）**：成文化假设-保证双边 `yield` 契约；首版仅开放只读 `self` / 消费 `own self` 与只读普通形参（其余报 `E0109`）；明确 `yield own` 必写仅针对具名位置，右值临时量一律不写外层 `own`（多写报 `W0203`）。 | 待裁定（已按推荐入稿） |
| **a-1** | Minor | 局部视图逃逸笼统写 `E0202` 未按 `R09` 区分 `E0203`/`E0202`/`E0207` | **已闭环（§3.4 #1）**：按 `R09 §3.1`–`§3.3` 逐项写明：驻留块外变量/字段报 `E0203`，块尾流入外层报 `E0202`，`return` 逃逸报 `E0207`。 | 直接修订 |
| **a-2** | Minor | `yield own (own a, own b)` 外层 `own` 触发 `W0203` | **已闭环（§3.2.2 #2、§4.1 `P4`、§4.2）**：统一规范为 `yield (own a, own b)`，注明协同落地 `P39-2` 时同步校订 `P-39 v1.2` 第 267 行示例。 | 直接修订 |
| **a-3** | Minor | 展开卫生性只提了 `__iter_self` 单个卫生名 | **已闭环（§3.2.1 #2、§4.2）**：确立通用卫生铁律——展开严格在已解析绑定唯一 `SymbolId` 的 Core IR 上执行，彻底杜绝名字捕获。 | 直接修订 |
| **a-4** | Minor | 示例 `pub iter fn split(self: str, sep: u8)` 非法接收者且对 `str` 写固有 `impl` 触 `E0513` | **已闭环（§3.4 #1、§4.1 `P2`）**：改为合法顶层自由函数 `pub iter fn split_byte(s: str, sep: u8) -> str` 及对应调用。 | 直接修订 |
| **a-5** | Minor | `MAX_ITER_INLINE_DEPTH` / `MAX_YIELD_SITES` 需进 `R01 §6.2` 并配码 | **已闭环（§3.1 #4、§4.2）**：将 `MAX_ITER_INLINE_DEPTH = 16` 纳入 `R01 §6.2` 并配码 `E0354`；采纳 A-B2 方案 A′ 后取消 `MAX_YIELD_SITES`。 | 直接修订 |
| **a-6** | Minor | C99 `frameCleanupFn` 需覆盖 `iter fn` 局部槽位并在 `E46` 补多 `yield` 故障注入用例 | **已闭环（§3.3 表 #6、§4.1 `P3`、§4.2）**：明确纳入 `frameCleanupFn` 与 `E46` 多 `yield` 故障注入用例要求。 | 直接修订 |

---

## 附录 C：`v1.1` 定点复核（claude-acceptance，2026-12-11）

> **复核对象**：`a2a474623`（`agy-design` 修订）。**方法**：对照附录 A 与附录 B 逐条回读正文，核对新引用的 `R13` / `R14` / `R15` 条文，补跑 `check` 探针（[`docs/tests/2026-12-11_p06_p23b_rereview_probes/`](../../../tests/2026-12-11_p06_p23b_rereview_probes/run_probes.sh)，实测 8/8）。附录 A 原文核对未被改动。

### C.1 结论

**2 个 Blocker、5 个 Major、6 个 Minor 全部闭环；新增 Minor 4 个，另记 3 个小问题。无阻断项，可交用户拍板 `P23b-Q1`～`Q8`。** 新增 Minor 可在拍板时一并修订，或带入实施单第 0 步。

### C.2 逐项复核

| 编号 | 复核结论 | 依据 |
| :-: | :-: | :--- |
| A-B1 | 闭环 | 整段 `for` 登记 `KB` 读访问，与 `R13 §8.5` 一致：锚定最后一条共享边进入的对象，读访问可叠加，别名写入或进入 `mut` 借用即触发 `RUNTIME_BORROW_VIOLATION`。边界见 R-3 |
| A-B2 | 闭环 | `m >= 2` 时 `body` 外提为局部函数，`iter fn` 局部留在原作用域；`break` 等只需向前跳出块，在 C 中合法，JS 同构。编码见 R-2 |
| A-M1 | 闭环 | 可达私有项按需提升，写入内部展开头，不进公开 `.h` |
| A-M2 | 闭环 | 新设 `E0229` 静态禁止 |
| A-M3 | 闭环 | `for own (a, b) in own v` 在现行编译器已是 0 诊断（探针 t4，`R14` `ForStmt` 的 `[ "own" ] , TuplePattern` 分支），`P23b-Q8` 不需要新文法；`R01 §6.2.2` / `§6.2.3`、`R08 §4.5` 已逐条点名 |
| A-M4 | 闭环 | `E0120` / `E0229` / `E0354` 在 `R15` 与全部提案中检索均为 0 处，码族归属合理。文法衔接见 R-1 |
| A-M5 | 闭环 | 双边契约成文；首版 `mut self` 等报 `E0109`；临时量不写外层 `own`，与 `R15` `W0203` 判定一致 |
| a-1～a-6 | 闭环 | — |

### C.3 新增问题

#### R-1（Minor）　拟报 `E0105` 的三种写法在现行文法下都能解析通过

- `R14` 第 183 行 `TraitMethodDecl = FnHeader , [ Block ]`，第 191 行 `FnHeader` 含 `[ "async" | "iter" ]`，第 201 行 `ReturnSpec` 允许 `! ErrorSpec`。
- 探针 t2（`trait` 内写 `iter fn`）与 t3（`iter fn … -> i64 ! E`）现行都在 `FnHeader` 处报 `E0109`，说明解析已经通过，是被特性门禁拦下的。`E0109` 解除后若文法不变，这些写法不会产生 `E0105`。`@spin iter fn` 同理。
- **建议**：§4.2 的 `R14` 触点补上文法收窄并运行 `grammar-sync`：`TraitMethodDecl` 禁 `iter`；`iter fn` 的 `ReturnSpec` 禁 `!`；`@spin` 与 `iter` 互斥。另一条路是改用语义层诊断码。
- 原评审 A-M4 只写了“应只用 `E0105`”，没有指出必须同时改文法，此处补正。

#### R-2（Minor）　多 `yield` 控制码编码冲突

- `3 + k` 同时分配给 `CTRL_OUTER_BREAK_k` 与 `CTRL_OUTER_CONT_k`。建议改为 `3 + 2k`（break）/ `4 + 2k`（continue），或拆成“动作 + 层号”两个字段。
- 另需写明嵌套展开时控制码如何逐层转译：外层 `body` 本身也是外提函数时，内层返回的带标签控制码要继续向外传。

#### R-3（Minor）　`gc` 路径 `KB` 守卫有两处边界未写明

1. **用户容器与内建容器行为不同**：`KB` 锚定在对象 `O` 上，并在整段 `for` 内持有。因此循环体写 `O` 的任何其他字段都会触发 `RUNTIME_BORROW_VIOLATION`，例如 `for x in g.ring { g.total += x }`。而内建容器经 `gc` 路径遍历复制型元素时不登记 `KB`（`R13 §8.3`），同样写法不报错。
   - 这是一个可观测的差异，需要写入正文并补一条反例。
   - 可考虑按 `R06` `A15` 对词法可判的同对象写入在编译期直接拒绝。
2. **与 `E0215` 的分工未交代**：若 `iter fn` 产出视图（`YieldOrigin` 含 `In(self)` 或 `Place(self)`，如逐行产出 `str`），经 `gc` 路径调用时，`R13 §8.1` 的调用点变体 `E0215` 仍然适用。正文应写明：视图产出走 `E0215` 静态拒绝，借用绑定产出走 `KB`。

#### R-4（Minor）　`E0349` 判定文案未列入同步

- `R15` 中 `E0349` 现写“仅允许直接作借用 `for ... in <iter-call>`”。
- §4.2 点名了 `R01 §6.2.2` 的改写，但 `R15` 一行只写登记三个新码，漏了 `E0349` 文案的改写和 `diag-sync`。

#### 另记（小问题）

- `E0354` 同时覆盖递归环和超出展开深度，但名称只写 `CYCLIC`；可改名，或在判定列写明。
- “单 `yield` 站点覆盖 95%+ 容器迭代”“100% 合法严格 C99（… UBSan 0 报警）”是估计或目标，按铁律 7 应标为“目标值（待实测）”。
- §3.2.2 称 `E0208` 为“现行”，`R15` 中该码状态为 `vnext`（判定列注“已实现”）；引用时应按 `R15` 状态写。

### C.4 待裁定项意见

`P23b-Q1`～`Q8`：均同意推荐方案。本轮无新增待裁定项。

---

## 附录 D：`v1.1 → v1.2` 定点复核修订对账表（2026-12-11）

> **依据**：[附录 C（`claude-acceptance` `v1.1` 定点复核报告）](#附录-cv11-定点复核claude-acceptance2026-12-11)（共 4 个新增 Minor + 3 个另记小问题；附录 A、B、C 原文均保留不动）。

| 复核编号 | 级别 | 原问题摘要 | `v1.2` 修订处置与对应章节 |
| :-: | :-: | :--- | :--- |
| **R-1** | Minor | `trait` 写 `iter fn`、`iter fn ... -> T ! E`、`@spin iter fn` 现行文法可解析，拟报 `E0105` 需同步收窄 `R14` | **已闭环（§3.1 #1、§4.1 `N4`、§4.2 `R14`）**：在 `R14` 触点显式补写三处文法收窄（`TraitMethodDecl`/`ImplTraitMethod` 禁 `iter`、独立无 `!` 的 `IterReturnSpec`、`@spin` 与 `iter` 互斥）并运行 `grammar-sync`。 |
| **R-2** | Minor | 多 `yield` 控制码 `3 + k` 冲突；未写明嵌套多 `yield` 控制码逐层转译 | **已闭环（§3.3、`P23b-Q2` A′）**：改用无冲突编码 `3 + 2 * k`（外层 `break`）/ `4 + 2 * k`（外层 `continue`），并补齐嵌套外提函数的控制码就地转译、深度递减回传与顶层 `ret_slot` 冒泡规则。 |
| **R-3** | Minor | `gc` 路径 `KB` 与内建容器可观测差异（改同对象其他字段）及与 `E0215` 分工未写明 | **已闭环（§3.2.2 #1、§4.1 `N7`、§4.2 `R13`）**：明确视图产出仍由 `R13 §8.1` `E0215` 静态拒绝，非视图产出走整段 `for` `KB` 读守卫；写明同对象其他字段写入被拦截（同绑定静态 `E0202`/`E0106`、别名运行期 `RUNTIME_BORROW_VIOLATION`）与内建 `R13 §8.3` 差异，并补反例 `N7`。 |
| **R-4** | Minor | `R15` `E0349` 现行判定文案未列入同步改写 | **已闭环（§4.2 `R15`）**：在 `R15` 触点显式纳入 `E0349_ITER_CALL_NOT_VALUE` 文案改写（覆盖消费 `for own ... in own <iter-call>`）并运行 `diag-sync`。 |
| **另记 #1** | 细节 | `E0354` 名称只写 `CYCLIC` 未体现超深 | **已闭环（§3.1 #4、§4.1 `N2`、§4.2、`P23b-Q2`）**：更名为 `E0354_ITER_FN_RECURSION_OR_DEPTH`。 |
| **另记 #2** | 细节 | “95%+”“100% 合法严格 C99（… UBSan 0 报警）”未实测措辞触铁律 7 | **已闭环（§2、§3.3）**：去除未实测百分比估计，将 `-Wall -Wextra -Werror` 与 ASan/UBSan/LSan 0 报警改写为明确的落地验收门禁要求。 |
| **另记 #3** | 细节 | §3.2.2 称 `E0208` 为“现行”而 `R15` 状态为 `vnext`（已实现） | **已闭环（§3.2.2 #1）**：按 `R15` 精确标注为 `E0208`（`R15` 状态 `vnext`，已实现）。 |

---

## 附录 E：`v1.2` 二轮定点复核（claude-acceptance，2026-12-11）

> **复核对象**：`5a1415b08`（`agy-design` 修订）。附录 A～C 原文核对未被改动。

### E.1 结论

**附录 C 的 R-1～R-4 与 3 项另记全部闭环；另有 2 处文法措辞需在实施第 0 步顺手校正（E.3），不影响拍板。可交用户拍板 `P23b-Q1`～`Q8`。**

### E.2 逐项复核

| 编号 | 复核结论 | 依据 |
| :-: | :-: | :--- |
| R-1 | 闭环（措辞见 E.3） | `R14` 触点补了文法收窄与 `grammar-sync`；`iter fn` 拆出不含 `!` 的 `IterReturnSpec` |
| R-2 | 闭环 | 控制码改为 `3 + 2k` / `4 + 2k`，补嵌套外提函数的就地转译、层号递减回传与 `ret_slot` 冒泡 |
| R-3 | 闭环 | 视图产出走 `E0215` 静态拒绝，非视图产出走 `KB`；写明与内建 `R13 §8.3` 的差异，补反例 `N7` |
| R-4 | 闭环 | `R15` 触点纳入 `E0349` 文案改写与 `diag-sync` |
| 另记 3 项 | 闭环 | `E0354` 更名为 `ITER_FN_RECURSION_OR_DEPTH`；未实测的百分比已删除，C99 零报警改写为验收门禁；`E0208` 按 `R15` 状态标注 |

### E.3 实施第 0 步需校正的措辞（不阻断拍板）

1. **`ImplTraitMethod` 不是现行产生式**：`R14` 第 184～185 行的 `ImplDecl` 对固有 `impl` 与 `impl Trait for T` 共用 `FnDecl`，用一个可选的 `[ "for" , TypeExpr ]` 区分。要在文法层禁止 trait impl 中写 `iter`，需要把 `ImplDecl` 拆成固有 / trait 两个产生式；否则这一项改在语义层拒绝。
2. **`@spin iter fn` 现行已报 `E0105`**：`R14` 第 371 行 `SpinDecl = "@spin" , "fn" , …`，探针 t9 实测报 `E0105`（“`@spin` 后期望 `fn`”），因此“`@spin` 与 `iter` 互斥”不需要再改文法。附录 C R-1 写“`@spin iter fn` 同理”可以解析，这句有误，在此更正。

### E.4 待裁定项意见

`P23b-Q1`～`Q8`：均同意推荐方案。无新增待裁定项。

---

## 附录 F：整案拍板结论（2026-12-11）

用户于 2026-12-11 确认 `P23b-Q1`～`Q8` 全部按 §5 推荐方案拍板（复核依据：[附录 E](#附录-ev12-二轮定点复核claude-acceptance2026-12-11)）：

| 编号 | 拍板结论 |
| :-: | :--- |
| `P23b-Q1` | A：向 `std` 与全部用户包同步放开 `.jn` 中的 `iter fn` / `yield` |
| `P23b-Q2` | A′：单 `yield` 原位内联；多 `yield` 外提为局部函数并用无冲突控制码分派；递归环与超深度报 `E0354_ITER_FN_RECURSION_OR_DEPTH` |
| `P23b-Q3` | A：定义模块完成检查后随 Core IR 跨模块原位展开；C99 对可达私有项按需提升为内部符号 |
| `P23b-Q4` | A：`\|>` 惰性管道继续报 `E0109`，留后续专项 |
| `P23b-Q5` | A：经 `gc` 路径的非视图产出在整段 `for` 登记 `KB` 读守卫；视图产出仍由 `E0215` 拒绝 |
| `P23b-Q6` | A：首版只开放只读 `self` / `own self` 接收者与只读形参 |
| `P23b-Q7` | A：`yield` 不得位于 `mask` / `uncheck` / `rcheck` 块内，报 `E0229` |
| `P23b-Q8` | A：消费 `iter fn` 按一元载荷产出，二元消费写 `for own (k, v) in own c` |

**带入实施单第 0 步的两处措辞校正**（附录 E.3，不改变拍板结论）：
- `R14` 没有 `ImplTraitMethod` 产生式。要在文法层禁止 trait impl 中写 `iter`，需拆分 `ImplDecl`；否则改在语义层拒绝。
- `@spin iter fn` 在现行 `SpinDecl` 下已报 `E0105`，无需再改文法。
