# `enumerate` 与 `iterate` 的内建声明及统一迭代协议提案（P-23）

> **提案编号**：P-23
> **状态（2026-11-10 核对）**：**已拍板（`v2.3`，实施拆分 §8.0）**。第 1 步（内建部分）已随 S2.1b-3 落地，规范同批（`98e9262`）；第 2 步（`arena` 条目）随 S2.3；第 3 步 `yield` 的开放范围**待 S2.7a 开工前裁定**；第 4 步随 S2.7b；第 5 步（开放用户 `iter fn`）另行裁定。下一行是此前的状态记录。
> **状态**：**定点复核通过，可以合入**（`v2.3`，2026-11-03，[结论见附录 C.7](#c7-v23-定点复核结论2026-11-03)；修订对账见[附录 A.7](#a7-v21-逐项修订闭环对账表)、[B.6](#b6-v22-逐项修订闭环对账表)与 [C.6](#c6-v23-定点修订闭环对账表)）；同日拍板实施拆分，内建部分不依赖 `yield`，先行落地，见 [§8.0](#80-实施拆分2026-11-03-拍板)。
> **来源**：用户 2026-11-03 要求 `enumerate`、`iterate` 在 `builtin` 中显式声明并统一规范；S2.1b-3 验收报告（`docs/tests/2026-11-03_s2_1b_3_acceptance.md`，在 `S2.1` 分支）§10 的 R5-B9、R5-B11、R5-M4、J8。
> **影响的规范卷**：
> - [`next/00 §4.1、§7、§8.3、附录 A`](../../specs/reference/01_declarations_expressions_and_control_flow.md)
> - [`next/10 表 1、表 4`](../../specs/reference/17_builtins_registry.md)
> - [`next/08`](../../specs/reference/15_diagnostics_registry.md)
> - [`core/01 §1.1 第 ⑬ 项、§1.4`](../../specs/reference/02_type_system.md)（改写 `:74` 中“`String` 不直接可迭代”与“类型形参与未知名按能力域不拦”；补 `.iterate()` 区间字面量定型传递）
> - [`core/02 §4.5`](../../specs/reference/08_ownership_and_borrowing.md)（D9 收紧，L0 增量推演见 §3.4）
> - [`core/03 §3.4`](../../specs/reference/09_views_and_origin.md)（补 `for` 头部迭代源临时值保活至循环结束）
> - [`core/05 §12.3`](../../specs/reference/07_storage_classes.md)（槽位脱糖只服务 `next/03 §8.4` 的 `gc` 路径，不使裸 `SlotBuf<T>` 可遍历）
> - [`next/03 §8.4`](../../specs/reference/13_gc_and_managed_heap.md)（`gc` 路径独立脱糖边界与 `for k, v in` 语法修正）
> - [`next/04 附录 D`](../../specs/reference/11_arena_domain.md)（将 `c.iter()` 改为 `c`）
> - [`surface/01 §3.1`](../../specs/reference/01_declarations_expressions_and_control_flow.md)（补充 `for ... in c` 脱糖为 `c.iterate()` 说明）
> - [`P-17 §2.1、§2.2、§2.3、§2.4、§2.5、§4`](../v0.2-working-specs/proposals/const_and_executable_builtin_jni_proposal.md)（全文 `grep "iter_elem"` 清零；删除 `:176` 的 `Iterable<T>` / `SlotBuf` 遍历表述；§2.4 注明 `-> Pair` 二元判别受控例外）
> - [`P-03 §3.1、§3.2`](../v0.2-working-specs/proposals/stdlib_collections_cmp_and_mem_proposal.md)（`HashMap`、`HashSet`、`VecDeque`，随 §8.0 第 4 步落地）
> **影响的编译器消费者**：`compiler/src/frontend/rd_parser.ts`、`compiler/src/sema/builtin_sync.ts`、`compiler/src/sema/builtins.ts`、`compiler/src/verify/predicates.ts`、`compiler/src/verify/decl_check.ts`、`compiler/src/verify/ownership_checker.ts`、`compiler/src/hir/desugar.ts`、`compiler/src/backend/js/gen.ts`、`compiler/runtime/jrt.ts`、`compiler/tools/soundness_matrix.ts`（另核查 `feature_gate.ts`、`resolver.ts`、`bounds_prover.ts`、`effect_inferencer.ts` 见 §8.2）。
> **实测基线**：`99c4b90`（`S2.1` 分支），探针结果与本提案落地后期望行为对照见 §6。

---

## 1. 问题与背景

现行规范与编译器中关于“迭代”存在六处口径分裂，互相对不上：

| # | 出处 | 现行说法 | 核心问题 |
| :-: | :--- | :--- | :--- |
| 1 | [`next/00 §7.2`](../../specs/reference/01_declarations_expressions_and_control_flow.md) | `enumerate()` 是 `iter fn`，调用**不是值、无类型** | `next/10` 曾将其登记为返回 `Vec` 的普通方法 |
| 2 | `next/10` 表 4（`S2.1` `39daae9`） | `pub fn enumerate(self) -> Vec<(isize, T)>` | `val e = v.enumerate()` 骗过静态检查，到 `jrt` 触发 illtyped |
| 3 | [`P-17 §2.3`](../v0.2-working-specs/proposals/const_and_executable_builtin_jni_proposal.md) | `for x in c` 对应 `marker.jni` 里的内部协议 Trait `Iterable<T>` | 未落地，且在无 `&'a T` 的 Jenny 中普通 Trait 方法无法返回 `UniqueMove` 元素的借用绑定 |
| 4 | `builtin_sync.ts` 与 `P-17 §2.1/§2.2/§4` | 蓝图属性 `@builtin(..., iter_elem = "T")` | 不来自 `next/10` 真值源，检查器和 `jrt` 均不读取，且 `P-17 §2.3` 误将不可顺序遍历的 `SlotBuf<T>` 列为可迭代 |
| 5 | `decl_check.ts` 的 `elemOf` 与 `core/01 §1.4` | 手写的可迭代类型白名单；类型形参 `T` 按能力域不拦 | 与第 4 项不一致；泛型类型形参 `fn g<T>(c: T) { for x in c {} }`（含 `T: Vec<i64> \| i64`）与非整数区间 `for x in 'a'..'c'` 静态放行，到 `jrt` 触发 illtyped |
| 6 | [`core/02 §4.5`](../../specs/reference/08_ownership_and_borrowing.md)、`next/00` `ForBinding` 注释 | 称双绑定末位可带 `own`（如 `for i, own x in own c.enumerate()`） | 与 `next/00 §7.3`（禁止 `yield own`，消费式移交唯一合法形态为 `for own x in own c`）自相矛盾，且 `own c.enumerate()` 在语法上解析为对无类型调用结果取 `own` |

此外，`next/04` 附录 D 与 `00 号推演` Q5 写了 `c.iter()`，但 `iter` 是全局保留关键字（报 `E0105`）；`next/00 §7.1` 示例又写成 `items`；`next/03 §8.4` 写了不合文法的 `for (k, v) in`。全仓库此前没有一个迭代方法名在 `builtin` 真值源中真正完成规范声明。

---

## 2. 核心设计：以 `iter fn`（`iterate` / `enumerate`）统一全语言迭代协议

### 2.1 架构总则与三条 `for` 迭代路径边界

1. **在无 `&'a T` 的 Jenny 中，`iter fn`（原位展开）是容器产出借用绑定的唯一自洽底座**：
   - Jenny 不设带生命周期的引用类型 `&'a T`；借用绑定（`Borrowed(host)`，[`core/02 §4.6`](../../specs/reference/08_ownership_and_borrowing.md)）仅存在于局部语法绑定点（`for`、`match`、`if is`），不能作为普通函数 `fn next(mut self) -> T?` 的返回值（否则当 `T` 为 `UniqueMove` 时变成移出消费）；
   - 只有通过 `iter fn` 的**编译期原位展开**（[`next/00 §7.2`](../../specs/reference/01_declarations_expressions_and_control_flow.md)），才能让内建容器、标准库容器（`HashMap`、`HashSet`、`VecDeque`）以及未来的用户自定义容器（如 `RingBuf<heap Node>`、`BinaryTree`）在不引入任何 `'a` 生命周期和手写迭代器状态机的前提下，安全产出 `UniqueMove` 元素的只读借用绑定并自动冻结宿主结构。
2. **明确划分 `for` 循环的三条语义路径（消除 B1“恒定义”与消费式遍历、`gc` 路径的边界混淆）**：
   - **路径一：借用遍历（`for x in c` / `for a, b in c`，绑定与迭代源均不带 `own`）**：
     - **约定 `iterate` 为全语言默认借用迭代协议方法名**：当借用遍历 `for ... in c` 的迭代源 `c` 不是一个显式 `iter fn` 调用，且不是 `a..b` / `a..=b` 区间字面量时，**在类型与绑定元数检查层恒定义为 `for ... in c.iterate()` 的语法糖**；
     - **判断任意已知具体类型 `C` 能否直接用于借用遍历 `for ... in c`，充要条件是 `C` 拥有 `iter fn iterate(self)` 方法**；
     - **降级分流**：
       1. **非 `gc` 路径（栈值、独占 `heap`、带品牌 `arena` 视图、切片/字符串视图）**：按 §3.1 展开为对宿主容器的只读冻结遍历（[`core/02 §4.4`](../../specs/reference/08_ownership_and_borrowing.md)）；
       2. **穿过 `gc` 边的路径（[`next/03 §8.4`](../../specs/reference/13_gc_and_managed_heap.md)）**：元素类型与单/双绑定元数仍由容器的 `iterate(self)` 签名决定，但 `SurfaceAST -> CoreAST` 降级执行 `next/03 §8.4` 规定的**免视图、每轮重读 `len()` / `__slot_cap()` 的槽位索引脱糖**（不依赖名义绑定冻结）。
   - **路径二：消费式移交遍历（`for own x in own c`，单绑定与源同时带 `own`）**：
     - 独立的所有权移交构造（[`core/02 §4.5`](../../specs/reference/08_ownership_and_borrowing.md)），**不经过 `c.iterate()`**；
     - **适用类型（Q3）**：经 [`core/02 §2.5`](../../specs/reference/08_ownership_and_borrowing.md) 至多一层 `heap` 透明解壳后为拥有型连续序列容器 **`Vec<T>` 或 `[N]T`**（即支持 `Vec<T>`、`[N]T`、`heap Vec<T>`、`heap [N]T`）。
   - **路径三：区间字面量直遍历（`for x in a..b` / `for x in a..=b`）**：
     - 与对同类型 `Range<T>` / `RangeInclusive<T>` 调用 `.iterate()` 共享完全相同的 `T: Int` 约束与 §3.1 整数步进展开。
3. **`iterate` 与 `enumerate` 的职责分工**：
   - **`iterate(self) -> T`（或 `-> (K, V)`）**：只拿元素的**默认生成器**，支撑 `for x in c`（及 `for k, v in map`）与显式 `for x in c.iterate()`；
   - **`enumerate(self) -> (isize, T)`**：建立在 `iterate` 之上、顺带维护从 `0` 递增的 `isize` 序号的**带下标生成器**，支撑 `for i, x in c.enumerate()`（元组类型声明见 [`P-29`](./variadic_type_params_and_tuple_declaration_proposal.md)）。
4. **`现行` 与 `deferred` 的严格边界（回应 M2、Q5 & R-M1）**：
   - **内建 `iter fn`（`<builtin>`）**：状态为 **`现行`**，在 `library/builtin/*.jni` 中仅声明签名、无 `yield` 函数体，由编译器按 §3.1–§3.2 固定规则直接降级（`featureGate(root)` 仅在用户源码编译链调用，`builtin-check` 不经过 `featureGate`，故内建蓝图天然不受 `E0109_DEFERRED_FEATURE_NOT_IN_MVP` 门禁拦截）；
   - **用户自定义 `iter fn` 与 `yield` 语句体**：状态维持 **`deferred`（报 `E0109_DEFERRED_FEATURE_NOT_IN_MVP`）**，[`next/00 §7`](../../specs/reference/01_declarations_expressions_and_control_flow.md) 头部注记的 vNext 纸面推演前置条件仅约束此类含 `yield` 体的生成器；
   - **标准库容器（`P-03` 的 `HashMap<K, V>`、`HashSet<T>`、`VecDeque<T>`）**：**不使用 `@builtin`，也不由编译器固定降级**，是在 `.jn` 中实现的普通库代码。其迭代方法待 `yield` 落地（§8.0 第 3 步，`S2.7a`）后以带 `yield` 体的 `pub iter fn iterate(self)`（及 `keys(self)`、`values(self)`）实现（§8.0 第 4 步，`S2.7b`）；在此之前这些容器不进入本提案的落地范围。

### 2.2 内建声明与 [`next/10`](../../specs/reference/17_builtins_registry.md) 登记表规则

1. **`next/10` 表 4 新增一列“形态（`kind`）”**：
   - 普通方法/关联函数填 `—`，内建生成器填 **`iter`**（写法与现有 `retView` 列一致）；
   - `builtin-sync` 读取该列生成 `pub iter fn ...` 蓝图签名并在 `builtins.gen.ts` 中导出 `isIter: true`；
   - `builtin-check` 双向校验 `library/builtin/*.jni` AST 的 `FnDecl.isIter` 与表 4 完全一致；
   - **表 1 不加“迭代元素”列**，同时从 `builtin_sync.ts`、`rd_parser.ts:1542` 与 `P-17` 全文中全面删除 `iter_elem` 属性（以 `grep "iter_elem"` 清零为准）。
2. **`next/10` 表 1 中 `Range<T>` / `RangeInclusive<T>` 的约束拆分（回应 B2 & Q1）**：
   - 将 `next/10` 表 1 中 `Range<T>`、`RangeInclusive<T>` 的备注拆分为：**“区间构造与 `.is_empty()` / `.contains()` 要求 `T: Ord`；`for` 迭代（`iterate`）要求 `T: Int`（非整数区间迭代报 `E0515_TRAIT_BOUND_UNSATISFIED`）”**；
   - 如此既保留 `Range<String>`、`Range<str>`、`Range<char>` 作为有序区间值的合法性与既有谓词测试（`tests/builtins/run_tests.ts:220-222`），又从根源上阻断 `for x in 'a'..'c'`、`for x in "a".."b"`、`for x in false..true` 溜入 `jrt` 触发 `char + int` 等 illtyped 崩溃。
3. **内建类型在 `next/10` 表 4 登记的 `iter fn` 全集（严格遵循“一行一签名”）**：

| 宿主类型 | 方法名 | 状态 | 阶段 | 蓝图文件 | 形态 | 类型参数与约束 | 形参列表 | 返回负载类型 | 语义说明 |
| :--- | :--- | :---: | :---: | :--- | :---: | :--- | :--- | :--- | :--- |
| **`Vec<T>`** | `iterate` | `现行` | 阶段 1/2 | `vec.jni` | `iter` | `T` | `(self)` | `T` | 按索引 `0..self.len()` 顺序产出元素（支撑 `for x in v` 与 `for x in v.iterate()`） |
| **`Vec<T>`** | `enumerate` | `现行` | 阶段 1/2 | `vec.jni` | `iter` | `T` | `(self)` | `(isize, T)` | 按序产出 `(下标, 元素)` 二元负载（支撑 `for i, x in v.enumerate()`） |
| **`[]T`** | `iterate` | `现行` | 阶段 1/2 | `scalars.jni` | `iter` | `T` | `(self)` | `T` | 按索引 `0..self.len()` 顺序产出切片元素 |
| **`[]T`** | `enumerate` | `现行` | 阶段 1/2 | `scalars.jni` | `iter` | `T` | `(self)` | `(isize, T)` | 按序产出 `(下标, 元素)` 二元负载 |
| **`[N]T`** | `iterate` | `现行` | 阶段 1/2 | `scalars.jni` | `iter` | `T, const N: isize` | `(self)` | `T` | 按索引 `0..N` 顺序产出定长数组元素 |
| **`[N]T`** | `enumerate` | `现行` | 阶段 1/2 | `scalars.jni` | `iter` | `T, const N: isize` | `(self)` | `(isize, T)` | 按序产出 `(下标, 元素)` 二元负载 |
| **`Range<T>`** | `iterate` | `现行` | 阶段 1/2 | `scalars.jni` | `iter` | `T: Int` | `(self)` | `T` | 半开整数区间 `[start, end)` 递增产出 `T`（不提供 `enumerate`） |
| **`RangeInclusive<T>`** | `iterate` | `现行` | 阶段 1/2 | `scalars.jni` | `iter` | `T: Int` | `(self)` | `T` | 闭整数区间 `[start, end]` 递增产出 `T`，至 `end`（含 `T.MAX`）正常结束（不提供 `enumerate`） |
| **`String`** | `iterate` | `现行` | 阶段 1/2 | `string.jni` | `iter` | `—` | `(self)` | `char` | 按 UTF-8 Unicode 标量值顺序解码产出 `char`（不提供 `enumerate`） |
| **`str`** | `iterate` | `现行` | 阶段 1/2 | `string.jni` | `iter` | `—` | `(self)` | `char` | 按 UTF-8 Unicode 标量值顺序解码产出 `char`（不提供 `enumerate`） |
| **`literal`** | `iterate` | `现行` | 阶段 1/2 | `string.jni` | `iter` | `—` | `(self)` | `char` | 按 UTF-8 Unicode 标量值顺序解码产出 `char`（不提供 `enumerate`） |
| **`arena('a) []T`** | `iterate` | `vnext` | 阶段 2 (`S2.3`) | *(阶段 2 `domains.jni`)* | `iter` | `T` | `(self)` | `T` | 随 `P-07 §3.3.2` 合入，按索引顺序产出 `T` |
| **`arena('a) []T`** | `enumerate` | `vnext` | 阶段 2 (`S2.3`) | *(阶段 2 `domains.jni`)* | `iter` | `T` | `(self)` | `(isize, T)` | 随 `P-07 §3.3.2` 合入，按序产出 `(下标, 元素)` 二元负载 |
| **`arena(mut, 'a) []T`** | `iterate` | `vnext` | 阶段 2 (`S2.3`) | *(阶段 2 `domains.jni`)* | `iter` | `T` | `(self)` | `T` | 随 `P-07 §3.3.2` 合入，按索引顺序产出 `T` |
| **`arena(mut, 'a) []T`** | `enumerate` | `vnext` | 阶段 2 (`S2.3`) | *(阶段 2 `domains.jni`)* | `iter` | `T` | `(self)` | `(isize, T)` | 随 `P-07 §3.3.2` 合入，按序产出 `(下标, 元素)` 二元负载 |
| **`arena('a) str`** | `iterate` | `vnext` | 阶段 2 (`S2.3`) | *(阶段 2 `domains.jni`)* | `iter` | `—` | `(self)` | `char` | 随 `P-07 §3.3.2` 合入，按 UTF-8 标量值顺序产出 `char` |

> **显式不登记 `iterate` 的类型**：
> - **`SlotBuf<T>`**：带空槽的固定容量底层槽位池（[`surface/03 §3`](../../specs/reference/05_modules_blueprints_and_stdlib_surface.md)），仅支持按槽位号 `is_occupied(idx)` / `take(idx)` 访问，**不登记 `iterate` 也不登记 `enumerate`**，直接写 `for x in slot_buf` 静态报 `E0345_TYPE_MISMATCH`（[`core/05 §12.3`](../../specs/reference/07_storage_classes.md) 的 `__slot_cap` / `__is_slot_occupied` 槽位脱糖只服务 [`next/03 §8.4`](../../specs/reference/13_gc_and_managed_heap.md) 的 `gc` 路径）；
> - **无品牌 `arena []T`、`arena(mut) []T`、`arena str`**：不登记 `iterate`，必须先调用 `.get()?` 取得局部切片/字符串视图再遍历；若直接写在 `for x in a_slice` 中，优先按 `P-07 §3.3.2` 报 **`E0329`**（不落入普通“无 `iterate`”的 `E0345`）；
> - **标量（`i64` 等）、无 `iterate` 的结构体、以及任意泛型类型形参 `T`（含带类型集约束的 `T`，Q6）**：因无 `iter fn iterate(self)`，写 `for x in c` 一律静态报 **`E0345_TYPE_MISMATCH`**。

### 2.3 静态检查与语法位置规则（7 条铁律）

1. **门禁规则（回应 R-M1 & R-m1）**：
   - 用户代码手写 `iter fn` 声明或 `yield` 语句由 `feature_gate.ts` 报 **`E0109_DEFERRED_FEATURE_NOT_IN_MVP`**（待 §8.0 第 3/5 步放开）；
   - `library/builtin/*.jni` 在 `builtin-check` 与预加载时不经过 `featureGate(root)`，故内建 `iter fn` 声明无需修改 `feature_gate.ts`。
2. **调用位置唯一性与 `|>` 惰性流源（D7-A、D8-A、Q2 & R-M1）**：
   - 按 [`next/00 §7.2`](../../specs/reference/01_declarations_expressions_and_control_flow.md) 与 [`§8.3`](../../specs/reference/01_declarations_expressions_and_control_flow.md)，`iter fn` 调用表达式**不是值、无类型**，仅有两个合法语法位置：
     1. **直接**作为借用 `for ... in <iter-call>` 的迭代源（不得带 `own`，不得加括号 `(v.enumerate())`，不得包裹在 `if` / `match` 分支内）；
     2. 作为 `|>` 惰性管道的左端流源（`<iter-call> |> ...`）：在 `decl_check.ts` 中按接收者静态类型解析方法条目，若解析到 `FnDecl.isIter === true`，则在 `|>` 惰性流管道尚未解禁前静态报 **`E0109_DEFERRED_FEATURE_NOT_IN_MVP`**（Q2 & R-M1；若解析为普通非 `iter` 方法如 `q.enumerate() |> g()`，则按普通值管道正常放行）；
   - 出现在任何其他位置——包括赋给局部变量（`val e = v.enumerate()`）、裸表达式语句（`v.enumerate();`）、函数调用实参（`g(v.enumerate())`）、继续链式调用（`v.enumerate().len()`）、括号表达式包裹（`for i, x in (v.enumerate())`）或条件分支包裹（`for i, x in if c { v.enumerate() } else { w.enumerate() }`）——由 `decl_check.ts` 静态报新增专用诊断码（合入时由 `next/08` 分配，下称 **`E_ITER_CALL_NOT_VALUE`**）；
   - 将 `iter fn` 方法名当作字段/函数值不带括号引用（如 `val g = v.enumerate`），按既有未知字段/方法引用规则报错（`E0311` + `E0339`）。
3. **一元负载与二元负载的判定时点及绑定配对规则（D6-A、M6 & R-m7）**：
   - **按声明处泛型代入前的语法返回形态判定（不穿透泛型形参，不展开 `type` 别名）**：
     - 仅当 `iter fn` 声明签名的返回类型在**泛型实参代入前、类型别名展开前**语法上直接写成顶层二元组 `-> (A, B)` 时，才表示每次迭代产出**二元位置投影**（不构造运行期元组值），**必须且只能**用双绑定 `for a, b in ...` 接收；
     - 声明返回类型为非顶层二元组 `-> T`（即使 `T` 在调用点被实例化为 `(isize, i64)`，或返回类型写为类型别名 `-> Pair`，此为 [`P-17 §2.4`](../v0.2-working-specs/proposals/const_and_executable_builtin_jni_proposal.md) 透明类型别名的一处受控语法判别例外）的 `iter fn`，一律表示每次迭代产出**一元负载**，**必须且只能**用单绑定 `for x in ...` 接收；
     - 绑定个数与 `iter fn` 负载元数不符（如 `for p in v.enumerate()`，或对 `a: [](isize, i64)` / `v: Vec<(isize, i64)>` 写 `for i, x in a`）静态报 **`E0345_TYPE_MISMATCH`**。
   - **二元 `iter fn` 体内 `yield` 与禁递归展开规则（补全 `next/00 §7.2` 语义，回应 M6；随 `yield` 在 §8.0 第 3 步生效，第 1 步不涉及）**：
     - 在声明返回 `-> (A, B)` 的二元 `iter fn` 体内，`yield` 的操作数在语法上**必须是二元组字面量 `yield (e1, e2)`**（禁止写 `yield pair` 变量）；原位展开时直接将 `e1`、`e2` 分别绑定到调用方 `for x1, x2` 的两个局部绑定，不构造运行期元组值，因此 `e1` 或 `e2` 可以是借用绑定而不违反“元组禁含借用绑定”规则；
     - **禁止递归展开**：`iter fn` 严禁直接或间接递归调用自身（包括在 `iter fn iterate(self)` 体内对 `self` 写 `for x in self`，因后者脱糖为 `self.iterate()` 构成隐式自递归），以保证编译期原位展开恒终止。
4. **消费式遍历唯一形态与全情况诊断码（D9-A、B1、M5、Q3 & R-m8）**：
   - **唯一合法形态**：单绑定直遍历 `for own x in own c`，要求：
     1. `own` 在绑定与迭代源两处同时出现（仅一处出现报 **`E0211_IMPLICIT_MOVE_FORBIDDEN`**）；
     2. 迭代源 `c` 不是 `iter fn` 调用；
     3. `c` 的静态类型经至多一层 `heap` 透明解壳（[`core/02 §2.5`](../../specs/reference/08_ownership_and_borrowing.md)）后为 **`Vec<T>` 或 `[N]T`**（即支持 `Vec<T>`、`[N]T`、`heap Vec<T>`、`heap [N]T`，Q3）。
   - **非法消费式遍历的确定性诊断码与分类修复提示（回应 R-m8 & R2-m5）**：
     - 双绑定带 `own`（`for own i, x in ...`、`for i, own x in own v.enumerate()`、`for i, own x in v.enumerate()`、`for i, own x in own v`、`for own k, v in own map`）或对单绑定 `iter fn` 调用带 `own`（`for own x in own v.iterate()`）：统一报 **`E0211_IMPLICIT_MOVE_FORBIDDEN`**。其中对序列容器带下标消费，修复提示引导改写为防 `continue` 漏加的显式计数器循环（`var n: isize = 0; for own x in own c { val i: isize = n; n = n + 1; ... }`）；对 `HashMap<K, V>` 等关联容器，不提供 `for own` 消费式迭代（按 `P-03 §3.1` 已知键时使用 `.remove(k)` 或 `.clear()`；对未知全部键时排空移出 `HashMap<K, V>` 全部 `(K, V)` 项的需求，记入 `P-03 v4` 随 §8.0 第 4 步 `S2.7b` 评估）；
     - 单绑定 `for own x in own s`，当 `s` 为借用视图（`[]T`、`str`、`literal`、`arena('a) []T`、`arena(mut, 'a) []T`、`arena('a) str`）时：报 **`E0211_IMPLICIT_MOVE_FORBIDDEN`**（禁止从借用视图移出元素）；
     - 单绑定 `for own x in own c`，当 `c` 为其他非消费式序列类型（`String`、`Range<T>`、`RangeInclusive<T>`、`SlotBuf<T>`、结构体、标量、以及任意泛型类型形参 `T` 等）时：报 **`E0345_TYPE_MISMATCH`**。
5. **借用遍历 `for ... in c` 不可迭代时的确定性诊断码（回应 M4/Q4、R-M4/Q6、R2-M1、R2-m2、Minor 2、Minor 7）**：
   - 当 `c` 的类型因未声明类型名等原因未解析（如 `fn f(c: Mystery) { for x in c {} }`）：报 **`E0348`**（Q4，迭代源类型无法确定，遵循 `P-22` fail-closed）；
   - 当 `c` 为无品牌 `arena []T`、`arena(mut) []T` 或 `arena str`：优先按 `P-07 §3.3.2` 报 **`E0329`**（提示先调用 `.get()?`）；
   - 当迭代源为 `Range<T>` 或 `RangeInclusive<T>`（含隐式遍历 `for x in a..b` / `a..=b` / `r` 与显式调用 `for x in (a..b).iterate()` / `(a..=b).iterate()` / `r.iterate()`），但 `T` 不满足 `Int`（如 `char`、`str`、`bool`）：报 **`E0515_TRAIT_BOUND_UNSATISFIED`**（Q1 & R2-M1）；
   - 当 `c` 为其余不具备 `iter fn iterate(self)` 的已知类型——包括标量（`i64` 等）、`SlotBuf<T>`、无 `iterate` 的结构体、仅定义了普通方法 `fn iterate(self)`（非 `iter fn`）的结构体、以及**任意泛型类型形参 `T`（不论是否带 Trait 约束或类型集约束，如 `T`、`T: Ord`、`T: Vec<i64> | []i64`、`T: Vec<i64> | i64`，Q6）**——统一报 **`E0345_TYPE_MISMATCH`**（保持与 `core/01 §1.4` 及现有语料 `E0345-N27`～`N29` 完全一致；本条改写 `core/01 §1.4` 第 74 行中“类型形参与未知名按能力域不拦”的旧表述）。
6. **按方法条目判定，禁止按方法名硬编码（回应 Minor 3）**：
   - 编译器在 `decl_check.ts`、`ownership_checker.ts`、`desugar.ts`、`gen.ts` 中一律根据接收者静态类型解析到的 **`FnDecl.isIter` 声明条目**判断是否为生成器调用，不再按字符串 `"enumerate"` 硬编码特判；
   - 用户在自定义结构体 `MyType` 上定义普通方法 `pub fn enumerate(self) -> [2]i64` 或 `pub fn iterate(self) -> [2]i64` 时：
     - 显式调用 `for x in q.enumerate()` 或 `for x in q.iterate()`：内层调用按普通方法求值返回 `[2]i64`，外层 `for` 再按 `[2]i64` 的内建 `iterate()` 正常遍历两个 `i64` 元素；
     - 隐式写 `for x in q`：因 `MyType` 上的 `iterate` 不是 `iter fn`，按规则 5 静态报 **`E0345_TYPE_MISMATCH`**。
7. **自动脱壳一层的接收者适配、类型集 `TrivialCopy` 推导与区间字面量类型提示穿透（[`core/02 §2.5`](../../specs/reference/08_ownership_and_borrowing.md)、[`core/01 §1.1` 第 ⑬ 项](../../specs/reference/02_type_system.md)、[`P-17 §2.4` 规则 3](../v0.2-working-specs/proposals/const_and_executable_builtin_jni_proposal.md)，回应 R-m6、R2-M2、R2-m1）**：
   - 借用遍历 `for x in c` 调用 `c.iterate()`（只读 `self` 方法），当 `c` 为 `heap Vec<T>` 或 `heap [N]T` 时，沿用方法调用接收者自动脱壳一层的既定规则，直接支持 `for x in boxed_vec` 与 `for i, x in boxed_vec.enumerate()`；
   - 按 [`P-17 §2.4` 规则 3](../v0.2-working-specs/proposals/const_and_executable_builtin_jni_proposal.md)，当泛型类型形参 `T` 的类型集约束全部候选类型均满足 `TrivialCopy`（及 `¬IsView`，如 `T: Int`、`T: Numeric`，或显式 `T: TrivialCopy`）时，函数体内 `T` 按 `TrivialCopy`（且非视图）推导：不仅构造区间 `a..b` / `a..=b` 端点按值复制不报 `E0211`，循环体内或函数体内对 `T` 绑定按值复制（如 `val y: T = x`）及有非视图约束的 `Vec<T>` 形参（`R5-M4`）均合法通过；
   - 在 `for x: IntType in (a..b).iterate()`（及 `(a..=b).iterate()`）中，循环绑定标注 `IntType` 穿透一层 `.iterate()` 调用向接收者区间字面量传递期望类型提示（补入 [`core/01 §1.1` 第 ⑬ 项](../../specs/reference/02_type_system.md)），使 `for x: i64 in (0..3).iterate()` 与 `for x: i64 in 0..3` 完全等价。

---

## 3. 语义定义、L0 增量推演与典型代码示例

### 3.1 `iterate` 的等价展开（非 `gc` 借用遍历与整数区间遍历）

当借用 `for` 语句（无 `own`）的迭代源 `c` 不是显式 `iter fn` 调用、非 `gc` 路径（[`next/03 §8.4`](../../specs/reference/13_gc_and_managed_heap.md)）且非区间字面量时：

```jenny fragment
for x in c { body }
// 恒等于
for x in c.iterate() { body }
```

各内建类型的 `for x in c.iterate() { body }` 展开语义如下：

1. **内建连续序列（`Vec<T>`、`[]T`、`[N]T`、`arena('a) []T`、`arena(mut, 'a) []T`）**：
   展开为对宿主 `c` 的只读冻结遍历（[`core/02 §4.4`](../../specs/reference/08_ownership_and_borrowing.md)），每轮将 `x` 按 [`core/02 §4.1` 四分流](../../specs/reference/08_ownership_and_borrowing.md)绑定到第 `$idx` 个元素位置（`0 <= $idx < c.len()`）。
2. **字符串三族与 Arena 字符串（`String`、`str`、`literal`、`arena('a) str`）**：
   冻结宿主 `c`，按 UTF-8 字节流顺序解码产出 Unicode 标量值 `x: char`。
3. **半开整数区间 `Range<T>`（`a..b`，其中 `T: Int`）**：
   ```jenny fragment
   val $start: T = r.start
   val $end: T = r.end
   var $cur: T = $start
   while $cur < $end {
       val x: T = $cur
       $cur = $cur + 1
       body
   }
   ```
4. **闭整数区间 `RangeInclusive<T>`（`a..=b`，其中 `T: Int`，防上界 `T.MAX` 溢出展开，回应 B2 & Q1）**：
   ```jenny fragment
   val $start: T = r.start
   val $end: T = r.end
   if $start <= $end {
       var $cur: T = $start
       var $done: bool = false
       while !$done {
           val x: T = $cur
           if $cur == $end {
               $done = true
           } else {
               $cur = $cur + 1
           }
           body
       }
   }
   ```
   > **上界安全不变量**：当 `$cur == $end`（例如 `$end == i64.MAX`）时，在进入 `body` 前直接将 `$done` 置为 `true`，**不执行 `$cur + 1`**，因此既支持 `body` 内部 `continue` 正常结束循环，又确保 `for x: i64 in (i64.MAX - 1)..=i64.MAX` 正常产出最后两个值而绝不触发 `INTEGER_OVERFLOW` 故障。

### 3.2 内建序列 `enumerate` 的等价展开（回应 Minor 4、R-m5 & R2-m5）

对内建序列（`Vec<T>`、`[]T`、`[N]T`、`arena('a) []T`、`arena(mut, 'a) []T`），`for i, x in c.enumerate() { body }` 恒等于（注：用户未来在自定义类型上实现的 `iter fn enumerate` 按其自身函数体展开）：

```jenny fragment
for i, x in c.enumerate() { body }
// 恒等于（$n 是不可见的循环内部计数器；64 位目标下透明别名 isize 即 i64）
var $n: isize = 0
for x in c.iterate() {
    val i: isize = $n
    $n = $n + 1
    body
}
```

`$n` 先于 `body` 递增，因此 `body` 内的 `continue` 不会漏加下标。由该展开式直接推出以下全部性质（无需另立特判规则）：

| 性质 | 推导依据 | 实测验证 |
| :--- | :--- | :--- |
| 循环期容器结构冻结 | 外层即 `for x in c.iterate()`，[`core/02 §4.4`](../../specs/reference/08_ownership_and_borrowing.md) 直接适用 | 循环内 `v.clear()` 报 `E0202` ✅ |
| `x` 为借用绑定，三禁忌适用 | 同上，`core/02 §4.2–§4.3` 直接适用 | 循环内 `w.push(own x)` 报 `E0211` ✅ |
| `i` 为只读 `isize`（64 位下为 `i64`） | 展开式内 `val i: isize = $n` | 循环内 `i = 3` 报 `E0106` ✅ |
| `UniqueMove` 元素零移动、零拷贝 | 直接解构为两个独立绑定 `i` 与 `x`，不构造 `(isize, T)` 元组值 | `Vec<Vec<i64>>`、`Vec<heap Node>` 可直接 `enumerate()` ✅ |
| `break`、`continue`、带标签跳转与嵌套 | 标准 `for` 循环 | `jrt` 实测通过 ✅ |
| 临时接收者（如 `mk().enumerate()`）保活 | 与 `for x in mk()` 一致，临时值作用域覆盖整个循环 | `mk().enumerate()` `jrt` 实测无 UAF / 泄漏 ✅ |

### 3.3 典型代码示例与用户类型扩展范式

#### 示例 1：内建序列容器（`Vec<T>`、`[]T`、`[N]T`，含 `UniqueMove` 元素）

```jenny
pub struct Node {
    pub id: i64
}

pub fn sum_nodes(nodes: Vec<heap Node>) -> i64 {
    var total: i64 = 0

    // 1. 默认遍历：for n in nodes 等价于 for n in nodes.iterate()
    //    n 为 heap Node 的只读借用绑定（不移动所有权，循环期冻结 nodes）
    for n in nodes {
        total = total + n.id
    }

    // 2. 带序号遍历：显式调用 .enumerate()，配对双绑定 for i, n
    for i, n in nodes.enumerate() {
        if i == 0 {
            total = total + n.id * 10
        }
    }

    return total
}
```

#### 示例 2：只登记 `iterate`、不登记 `enumerate` 的内建类型（`String`/`str`/`literal` 与 `Range`）

```jenny
pub fn count_chars_and_range(s: String, limit: isize) -> isize {
    var count: isize = 0

    // 1. String / str / literal 均登记 iterate(self) -> char，按 Unicode 码点遍历
    for ch in s {
        if ch == 'a' {
            count = count + 1
        }
    }

    // 2. Range<isize> 登记 iterate(self) -> isize（约束 T: Int）
    for k in 0..limit {
        count = count + k
    }

    return count
}
```

#### 示例 3：标准库键值容器（`P-03` `HashMap<K, V>`，§8.0 第 4 步）与用户自定义容器（§8.0 第 5 步，开放用户 `iter fn` 后）

```jenny fragment
// A. 标准库 HashMap<K, V>：默认 iterate 产出 (K, V) 二元负载
//    此处只示签名；实现在 .jn 中以 yield 体写出，不经 @builtin
impl<K: Eq + Hash, V> HashMap<K, V> {
    pub iter fn iterate(self) -> (K, V)
    pub iter fn keys(self) -> K
    pub iter fn values(self) -> V
}
// 调用方直接写 `for k, v in map`（自动脱糖为 `for k, v in map.iterate()`）
// 或写 `for k in map.keys()`（单绑定）

// B. 用户自定义环形缓冲区（vNext 放开用户 iter fn 后）：
//    实现 iterate 即可直接用于 `for x in ring`！
pub struct RingBuf<T> {
    buf: Vec<T>
    head: isize
    len: isize
}

impl<T> RingBuf<T> {
    pub iter fn iterate(self) -> T {
        for offset in 0..self.len {
            val idx: isize = (self.head + offset) % self.buf.len()
            yield self.buf[idx]
        }
    }

    pub iter fn enumerate(self) -> (isize, T) {
        var n: isize = 0
        for x in self {
            val i: isize = n
            n = n + 1
            yield (i, x)
        }
    }
}
```

### 3.4 L0 安全公理增量纸面推演（涵盖收紧方向与放宽方向，回应 Minor 5、Minor 7 & R-m4）

1. **收紧方向（D9-A 禁止 `enumerate` / 双绑定消费式遍历、Q1 收窄 `Range.iterate` 为 `T: Int`、D4-C & Q6 禁止类型形参 `T` 与 `SlotBuf` 遍历）**：
   - **规范修订点**：
     1. [`core/02 §4.5`](../../specs/reference/08_ownership_and_borrowing.md) 第 332 行：删去“双绑定（`for i, x in c.enumerate()`）只有最后一个绑定可以带 `own`，下标恒为按值绑定”，改为“消费式遍历仅限单绑定容器直遍历 `for own x in own c`（`c` 经至多一层 `heap` 解壳后为 `Vec<T>` 或 `[N]T`）；双绑定与 `iter fn` 调用严禁携带 `own`（报 `E0211`）”；
     2. [`next/00` 附录 A `ForBinding`](../../specs/reference/14_grammar_reference.md) 注释、[`core/01 §1.4`](../../specs/reference/02_type_system.md) 第 74 行及 `next/10` 表 1 同步更新。
   - **安全性推导**：上述改动全部将原本静态放行但运行期未实现或报 illtyped 的写法改为**编译期静态拒绝**（`E0211` / `E0345` / `E0515`），被接受程序集收缩，不引入任何违反 $\Omega_1\text{–}\Omega_4$ 或 `A1`–`A16` 的路径。
   - **序列容器消费遍历的表达力等价性（防 `continue` 漏加写法，回应 Minor 5）**：需要消费序列元素并同时获取序号的用户代码，可写为步进在前的显式计数器循环：
     ```jenny fragment
     var n: isize = 0
     for own x in own vec_of_boxes {
         val i: isize = n
         n = n + 1
         if should_skip(x) {
             continue
         }
         consume_with_index(i, own x)
     }
     ```
     该写法完全落在已验证的 `core/02 §4.5` 单绑定消费式遍历（含 `break`/`return` 剩余元素自动析构 `A1`/`A13`）之内。
2. **放宽方向一（D5-A 允许 `String` 直接借用遍历 `for ch in s`）**：
   - **涉及公理**：`A3`（借用状态）、`A5`（冻结）、`A6`（寿命）。
   - **推导链**：
     1. `String` 的所有权类别为 `SharedValue ∧ NeedsDrop`，其底层 UTF-8 字节缓冲区为只读不可变（[`surface/03 §4`](../../specs/reference/05_modules_blueprints_and_stdlib_surface.md) 规定 `String` 底层块不可原地修改，`push_str`、`clear` 只让接收者改指新块）；
     2. 当 `for ch in s` 展开为 `for ch in s.iterate()` 时，若 `s` 为具名位置，按 [`core/02 §4.4`](../../specs/reference/08_ownership_and_borrowing.md) 在整个循环体内冻结 `s`（禁止 `s = other` 覆写或 `own s` 移出，守恒 `A3`/`A5`）；若 `s` 为临时表达式（如 `for ch in get_string()`），按 [`core/03 §3.4`](../../specs/reference/09_views_and_origin.md)（本提案同步补入“`for` 头部迭代源临时值保活至整个循环结束”条款，见 §8.1 第 5 项）保活至循环结束再 `drop`（守恒 `A6`）；
     3. 每轮迭代解码产出的 `ch: char` 是 `TrivialCopy` 标量值（`¬IsView`），不持有指向 `s` 缓冲区的指针或视图令牌，即使 `s` 存在其他 `SharedValue` 别名副本，由于 `String` 底层块不可变，别名副本亦无法篡改或释放正在遍历的字节缓冲。故 $\Omega_1\text{–}\Omega_3$ 恒成立。
3. **放宽方向二（第 19/20 行：普通方法 `fn enumerate(self) -> [2]i64` / `fn iterate(self) -> [2]i64` 显式调用后的遍历）**：
   - **涉及公理**：`A4`（来源）、`A6`（寿命）。
   - **推导链**：当 `MyType` 上的 `enumerate` 是普通方法 `pub fn enumerate(self) -> [2]i64` 时，`for x in q.enumerate()` 的迭代源 `q.enumerate()` 不是 `iter fn` 调用，因此按 §2.1 脱糖为 `for x in (q.enumerate()).iterate()`。内层 `q.enumerate()` 求值产生类型为 `[2]i64` 的临时右值，按补齐后的 [`core/03 §3.4`](../../specs/reference/09_views_and_origin.md) `for` 头部临时值寿命延伸规则保活覆盖整个 `for` 语句，外层对其执行 `[2]i64.iterate()` 只读遍历，循环退出时逆序析构临时值，满足 `A4` 与 `A6`。

---

## 4. D1–D9 与 Q1–Q6 决策拍板汇总（2026-11-03）

| 编号 | 决策议题 | 拍板选项与结论 | 核心理由 |
| :-: | :--- | :--- | :--- |
| **D1** | `enumerate` 是什么 | **A. 内建 `iter fn`**（`pub iter fn enumerate(self) -> (isize, T)`） | 与 `next/00 §7.2` 原位展开一致；零堆分配；支持 `UniqueMove` 元素借用遍历 |
| **D2** | `iterate` 的名字与存废 | **A. 保留 `iterate` 作为全语言默认借用迭代协议方法**（借用遍历 `for x in c` $\equiv$ `for x in c.iterate()`） | 统一内建容器、标准库 `HashMap`/`VecDeque` 与未来用户自定义类型的默认借用迭代入口；废除 `.iter()`（`iter` 为保留字） |
| **D3** | 怎么在 `next/10` 声明 `iter fn` | **A. `next/10` 表 4 增加“形态”列（`—` / `iter`）** | 机器可读，`builtin-sync` 与 `builtin-check` 双路校验 |
| **D4** | 怎么声明类型可借用迭代 | **C. 以拥有 `iter fn iterate(self)` 方法作为可借用迭代的唯一定义**（不设表 1 额外列，移除全部 `iter_elem`） | 消除“表 1 一套属性 + 表 4 一套方法”的重复概念；无 `iterate` 的类型（含 `SlotBuf`、标量、类型形参 `T`）统一报 `E0345` |
| **D5** | 字符串迭代 | **A. `str`、`String`、`literal` 均登记 `pub iter fn iterate(self) -> char`**（不登记 `enumerate`） | 消除 `literal <: String <: str` 中间一环不可遍历的断层；`jrt` 补齐 UTF-8 码点遍历 |
| **D6** | 二元负载怎么写 | **A. 声明处泛型代入前的顶层 `-> (A, B)` 专表二元产出**，强制配对双绑定 `for a, b in ...` | 零新文法，同时打通 `v.enumerate()`、`for k, v in map`（`HashMap.iterate(self) -> (K, V)`）与用户二元生成器 |
| **D7** | 非法位置调用诊断码 | **A. 新增专用诊断码 `E_ITER_CALL_NOT_VALUE`**（合入时由 `next/08` 分配） | `iter fn` 调用无类型，位置错误与类型不匹配（`E0345`）修复方式不同 |
| **D8** | 括号与条件包裹的 `iter fn` 调用 | **A. 迭代源必须直接是 `iter fn` 调用表达式**，括号 `(v.enumerate())` 与 `if`/`match` 包裹均报新码 | 严格契合“`iter fn` 调用是原位展开的语法构造、不是值表达式” |
| **D9** | `enumerate` 能否消费式遍历 | **A. 不允许**（`iter fn` 只产出借用；消费式遍历唯一形态为 `for own x in own c`） | 消除 `next/00 §7.3` 与 `core/02 §4.5` 的矛盾及 `own (c.enumerate())` 的语法错位 |
| **Q1** | `Range` / `RangeInclusive` 的 `iterate` 约束 | **收窄为 `T: Int`**（构造与 `.contains()` 保持 `T: Ord`）；闭区间写明防上界溢出展开 | 防止 `char`/`str`/`bool` 区间与 `(i64.MAX - 1)..=i64.MAX` 在运行期触发 illtyped 或整数溢出故障 |
| **Q2** | `iter fn` 调用作 `\|>` 流源 | **保留为 `next/00 §7.2 / §8.3` 合法语法位置，在 `decl_check.ts` 中报 `E0109_DEFERRED_FEATURE_NOT_IN_MVP`** | 不破坏 `next/00 §7.2 / §8.3` 既定设计，也不误伤用户普通方法 `q.enumerate() \|> g()` |
| **Q3** | `for own x in own h`（`heap Vec<T>` / `heap [N]T`） | **允许**（消费式遍历覆盖经一层 `heap` 解壳后的 `Vec<T>` 与 `[N]T`） | 对齐 `core/02 §2.5` 独占包装解壳规则与现有 `heap Vec<T>` 正向能力 |
| **Q4** | 未知名类型（`c: Mystery`）作迭代源 | **报 `E0348`** | 与“迭代源类型无法确定”的现行规则及 `P-22` fail-closed 口径一致 |
| **Q5** | 实施顺序与标准库容器的接入方式 | **按 §8.0 拆分**：内建部分先落地，`yield` 另立切片，`HashMap` 等在其后以 `.jn` 的 `iter fn` 实现，不经 `@builtin` | `yield` 依赖内建部分的位置与配对规则，反向不成立；`HashMap` 是普通库代码，没有进入内建层的理由 |
| **Q6** | 类型形参（含类型集约束）作迭代源 | **一律报 `E0345`**（删去“约束不含可迭代候选”的说法） | 与类型集形参 `c.len()` 报 `E0339` 一致，封堵 `g<T>(1)`（及 `T: Vec<i64> \| i64` 传 `1`）的 illtyped 漏洞；无约束泛型序列遍历形参统一写 `c: []T`（调用方传 `v.as_slice()`，或遍历结构体字段 `self.d: Vec<T>`；有非视图约束 `T` 如 `T: Int` / `T: TrivialCopy` 的 `Vec<T>` 形参误报 `E0203` 并入 `S2.1b` `R5-M4` 一并修复，见 C.5） |

---

## 5. 六项重点问题收口说明

1. **`iterate` 与 `|>` 惰性管道的关系**：
   - `iterate` 的首要定位是**统一借用遍历 `for ... in c` 的默认迭代协议**（使内建类型、标准库容器与未来用户类型共用同一套方法签名模型），不再依赖 `|>` 惰性管道才能证明自身存在价值；
   - `iter fn` 调用作为 `|>` 左端流源（`v.enumerate() |> g()`）在语法位置上合法，但在 `|>` 惰性流管道（`00 号推演` 🟠-2）尚未解禁前，由 `decl_check.ts` 按解析到的 `FnDecl.isIter === true` 统一报 **`E0109_DEFERRED_FEATURE_NOT_IN_MVP`**（Q2 & R-M1）。
2. **二元负载 `-> (A, B)` 与真元组的边界（回应 M6 & R-m7）**：
   - 严格按 `iter fn` **声明处泛型代入前、别名展开前**是否写作顶层 `-> (A, B)` 判定元数：因此 `Vec<(isize, i64)>.iterate() -> T` 仍为一元负载 `(isize, i64)`，配单绑定 `for p in v`（写 `for i, x in v` 报 `E0345`）；
   - 未来用户 `iter fn` 若需向单绑定 `for item` 产出一个复合值，按 Jenny 惯例使用具名 `struct Pair`（或通过类型别名 `type Pair = (isize, i64)` 返回一元元组，见 `P-17 §2.4` 受控例外注记）。
3. **泛型函数 `fn g<T>(c: T) { for x in c {} }` 的漏洞闭合与泛型序列形参写法（回应 M4、R-M4/Q6、R2-M2、R2-m2 & C.5）**：
   - 按 D4-C、Q6 与 §2.3 第 5 条，任何泛型类型形参 `T`（不论无约束、带 Trait 约束 `T: Ord` 还是带类型集约束 `T: Vec<i64> | []i64`、`T: Vec<i64> | i64`）直接作为借用或消费式 `for` 迭代源时，在泛型函数定义处一律静态报 **`E0345_TYPE_MISMATCH`**，关闭 `g(1)` 溜到 `jrt` 才报 illtyped 的漏洞；
   - **泛型序列遍历的合法形参写法（回应 R2-M2 & C.5）**：
     - 当 `T` 无约束时，因 `T` 可能被实例化为视图类型（涉及 `core/03 §1.3` 的 deferred 规则），`c: Vec<T>` 形参保持静态拒绝（`E0203`），无约束泛型序列遍历形参统一写为切片视图 **`c: []T`**（调用方传 `v.as_slice()`，或在泛型结构体方法内遍历字段 `self.d: Vec<T>`）；
     - 当 `T` 带有非视图约束（如 `T: Int`、`T: Numeric`、`T: TrivialCopy`）时，此前检查器 `checkViewContainer` 误将 `T` 当作潜在视图对 `c: Vec<T>` 误报 `E0203`（`R5-M4`），按 [C.5 裁定](#c5-裁定2026-11-03)并入 `S2.1b`（§8.0 第 1 步）修复，修复后 `fn g<T: Int>(c: Vec<T>) { for x in c {} }` 直接合法可用；
   - 本提案同步改写 [`core/01 §1.4`](../../specs/reference/02_type_system.md) 第 74 行及 `compiler/tools/soundness_matrix.ts:591`；
   - 对 `P-17 §2.3` 中提及的 `Iterable<T>` 与 `SlotBuf<T>`：删除 `Iterable<T>` 与 `SlotBuf<T>` 可迭代的表述，统一为由 `next/10` 表 4 的 `iter fn iterate(self)` 承载。
4. **`iter fn` 进内建蓝图零冲突说明（回应 R-M1）**：
   - `library/builtin/*.jni` 在 `builtin-check` 与编译器内建表加载中不经过 `featureGate(root)`，故无需在 `feature_gate.ts` 中增加特判。
5. **接收者范围**：
   - `iterate` 登记于 `[]T`、`[N]T`、`Vec<T>`、`Range<T>`（`T: Int`）、`RangeInclusive<T>`（`T: Int`）、`String`、`str`、`literal`（及阶段 2 `S2.3` 的 `arena('a) []T`、`arena(mut, 'a) []T`、`arena('a) str`）；
   - `enumerate` 登记于 `[]T`、`[N]T`、`Vec<T>`（及 `arena('a) []T`、`arena(mut, 'a) []T`）；
   - `SlotBuf<T>` 两个都不登记。
6. **元素的可变遍历**：
   - 维持 `core/02 §4.4` 现行规则，原地修改元素使用下标循环 `for i in 0..c.len() { c[i] = ... }`。

---

## 6. 实测现状与本提案落地后行为对照表（共 32 项正反例，回应 B2、M1、M4、M5、R-M3、R-M4、R-m6、R2-M1、R2-M2、R2-m1、R2-m3、R2-m4）

| # | 用例写法 | `S2.1`（`99c4b90`）实测现状（检查器 / `jrt`） | 本提案落地后（检查器 / `jrt`） |
| :-: | :--- | :--- | :--- |
| 1 | `for i, x in v.enumerate()`（`Vec`、`[]T`、`[N]T`、`heap Vec`） | 接受 / 干净 | **接受 / 干净** |
| 2 | `for x in v.iterate()`（`Vec`、`[]T`、`[N]T`、`Range<i64>`、`RangeInclusive<i64>`、`String`、`str`、`literal`） | `E0339` / — | **接受 / 干净**（与 `for x in v` 等价） |
| 3 | `for i, x in mk().enumerate()` | 接受 / 干净 | **接受 / 干净** |
| 4 | `val e: Vec<(isize, i64)> = v.enumerate()` | 接受 / illtyped | **静态拒绝（`E_ITER_CALL_NOT_VALUE`）** |
| 5 | `v.enumerate().len()` | 接受 / illtyped | **静态拒绝（`E_ITER_CALL_NOT_VALUE`）** |
| 6 | `for p in v.enumerate()`（单绑定配二元 `iter fn`） | 接受 / 跑不了 | **静态拒绝（`E0345`：二元负载须用双绑定 `for i, x`）** |
| 7 | `for i, x in a`（`a: [](isize, i64)` 或 `Vec<(isize, i64)>`，双绑定配一元 `iterate`） | 接受 / 跑不了（`未定义的名字 x`） | **静态拒绝（`E0345`：一元负载须用单绑定 `for p`）** |
| 8 | `for own i, x in own v.enumerate()` | 接受 / 跑不了 | **静态拒绝（`E0211`）** |
| 9 | `for i, own x in own v.enumerate()` | 接受 / 跑不了 | **静态拒绝（`E0211`：D9-A 禁止 `iter fn` 消费式遍历）** |
| 10 | `for i, own x in v.enumerate()`（仅绑定带 `own`） | 接受 / 干净 | **静态拒绝（`E0211`）** |
| 11 | `for i, own x in own v`（双绑定不经 `enumerate`） | `E0345` / — | **静态拒绝（`E0211`）** |
| 12 | `fn g<T>(c: T) { for x in c {} }`（及 `T: Ord`、`T: Vec<i64> \| []i64`、`T: Vec<i64> \| i64`，Q6 & R2-m4） | 接受 / 传 `1` 时 `jrt` illtyped（无约束 `T`、`T: Ord`、`T: Vec<i64> \| i64` 均如此） | **静态拒绝（`E0345`：类型形参 `T` 不可直接作迭代源）** |
| 13 | `for i, x in (v.enumerate())` | 接受 / illtyped（`未定义的方法 vec.enumerate`） | **静态拒绝（`E_ITER_CALL_NOT_VALUE`：D8-A 禁括号包裹）** |
| 14 | `for i, x in if c { v.enumerate() } else { w.enumerate() }` | 接受 / illtyped（`未定义的方法 vec.enumerate`） | **静态拒绝（`E_ITER_CALL_NOT_VALUE`）** |
| 15 | `val g = v.enumerate` | `E0311` + `E0339` / — | **静态拒绝（`E0311` + `E0339`）** |
| 16 | `for x in c.iter()` | `E0105` / — | **`E0105`（修复提示引导写 `for x in c`）** |
| 17 | `for c in s`（`str`、`literal`、`String`） | `str`/`literal` 接受但 `jrt` illtyped；`String` 报 `E0345` | **三者均接受 / `jrt` 按 UTF-8 码点遍历干净** |
| 18 | `for x in slot_buf`（`SlotBuf<i64>`） | 接受（元素类型丢成 `OPAQUE`）/ illtyped | **静态拒绝（`E0345`：`SlotBuf` 无 `iterate` 方法）** |
| 19 | 用户定义普通方法 `fn enumerate(self) -> [2]i64`，`for x in q.enumerate()` | 接受 / 跑不了（被按名字误判为内建） | **接受 / 干净（按普通方法返回 `[2]i64` 再经 `[2]i64.iterate()` 遍历）** |
| 20 | 用户定义普通方法 `fn iterate(self) -> [2]i64`：① `for x in q`；② `for x in q.iterate()`（R-M3） | ① `E0345`；② 接受 / 干净 | **① 静态拒绝（`E0345`：非 `iter fn`）；② 接受 / 干净** |
| 21 | 裸语句 `v.enumerate();` 与实参 `g(v.enumerate())` | 接受 / illtyped | **静态拒绝（`E_ITER_CALL_NOT_VALUE`）** |
| 22 | `v.enumerate() \|> g()`（`iter fn` 作 `\|>` 流源，Q2 & R-M1） | 接受 / illtyped | **静态拒绝（`E0109_DEFERRED_FEATURE_NOT_IN_MVP`）** |
| 23 | ① `for x in 'a'..'c'`（及 `"a".."b"`、`false..true`）；② `for x in ('a'..'c').iterate()`（Q1 & R2-M1） | ① 接受 / illtyped（`char/str/boolean + int`）；② `E0339` / — | **①② 均静态拒绝（`E0515`：`Range.iterate` 要求 `T: Int`）** |
| 24 | `val r: Range<i64> = 0..3; for x in r` 与 `RangeInclusive<i64>` 变量遍历 | 接受 / illtyped（期望 Vec，得到 rec） | **接受 / 干净（`jrt` 支持存储的区间值遍历）** |
| 25 | `for x: i64 in (i64.MAX - 1)..=i64.MAX`（闭区间上界 `T.MAX`） | 接受 / `INTEGER_OVERFLOW` fault | **接受 / 干净（`gen.ts` 与 `jrt.ts` 上界先判相等再结束，无溢出）** |
| 26 | `for own x in own c`（`Vec<T>`、`heap Vec<T>`、`[N]T`、`heap [N]T`，Q3） | `Vec` / `heap Vec` 接受 / 干净；`[N]T` 接受 / illtyped | **四者均接受 / 干净（补齐 `[N]T` 的 `jrt` 消费遍历）** |
| 27 | `for own x in own c`（① `[]T` / `str`；② `String` / `SlotBuf<i64>`） | ① `E0211`；② `String` 报 `E0345`、`SlotBuf` 接受 / illtyped | **① 静态拒绝（`E0211`）；② 静态拒绝（`E0345`）** |
| 28 | `fn f(c: Mystery) { for x in c {} }`（未知名类型作迭代源，Q4 & R-M3） | 接受（`jenny check` 0 诊断） | **静态拒绝（`E0348`）** |
| 29 | `fn f<T: Int>(a: T, b: T) { for x in a..b { val y: T = x } }`（泛型整数区间与绑定复制，R-m6 & R2-m1） | `E0211` / — | **接受 / 干净（按 `P-17 §2.4` 规则 3，`T: Int` 候选全为 `TrivialCopy`，故 `a..b` 与 `val y: T = x` 均合法）** |
| 30 | `for x: i64 in (0..3).iterate()`（显式 `.iterate()` 区间字面量定型，R-m6 & R2-m4） | `E0312` + `E0339` / — | **接受 / 干净（绑定类型提示 `i64` 穿透 `.iterate()` 定型区间端点）** |
| 31 | `fn g<T>(own c: T) { for own x in own c {} }`（泛型类型形参消费遍历，Q6 & R2-m3） | 接受（`g(own 1)` 时 `jrt` illtyped） | **静态拒绝（`E0345`：`c` 非 `Vec<T>` / `[N]T`）** |
| 32 | ① `fn g<T>(c: []T) { for x in c {} }`；② `fn g<T: Int>(c: Vec<T>) { for x in c {} }`（Q6、R2-M2 & C.5） | ① 接受 / 干净；② `E0203`（`R5-M4` 误把 `T: Int` 当潜在视图） | **① 接受 / 干净；② 接受 / 干净（随 `S2.1b` `R5-M4` 修复）** |

---

## 7. 取舍分析（AGENTS §4 第 1 条 & 第 5 条，回应 R-m9）

- **A（编码心智负担）**：显著改善。全语言迭代规则收敛为一句话——“借用遍历 `for ... in c` 即调用 `c.iterate()`，带序号用 `for i, x in c.enumerate()`，搬空用 `for own x in own c`”；查阅 `library/builtin/*.jni` 即可看到完整签名。
- **B（编译期形式化安全）**：显著改善。逐项关闭了 §6 所列的静态放行但运行期 illtyped/fault 缺口——包括 `iter fn` 非法值位置调用（`val e = v.enumerate()`、`v.enumerate().len()`、括号与分支包裹、`v.enumerate() |> g()`）、单双绑定元数错配（`for p in v.enumerate()`、`for i, x in vec_of_pairs`）、`enumerate` 消费式遍历（`for i, own x in own v.enumerate()`）、泛型类型形参 `T` 直作迭代源（`fn g<T>(c: T) { for x in c {} }`）、非整数区间迭代（`for x in 'a'..'c'`）、闭区间 `T.MAX` 上界溢出、`SlotBuf` 误遍历与未知名类型 `Mystery` 迭代源，且内建迭代方法真值源唯一（`next/10` 表 4）。
- **C（全路径零成本）**：不受影响。原位展开定义不分配任何堆上迭代器对象或元组临时值。

---

## 8. 落地触点清单与回测索引

### 8.0 实施拆分（2026-11-03 拍板）

内建 `iter fn` 只有签名、由编译器固定降级，不依赖 `yield`；`yield` 反而要用到内建部分建立的位置规则、`FnDecl.isIter` 条目判定与负载配对规则。因此按以下顺序实施：

| 步 | 内容 | 切片 | 依赖 `yield` |
| :-: | :--- | :--- | :-: |
| 1 | 内建部分：表 4 形态列与 §2.2 的 11 行现行条目、§2.3 的位置规则、负载配对、消费式遍历与诊断规则、`Range` 的 `T: Int`（含独立 `impl<T: Int>` 生成与 `impl` 层约束校验 `R5-B11`）、类型集 `TrivialCopy` / `¬IsView` 推导（含有约束 `Vec<T>` 形参误报修复 `R5-M4`）、字符串与区间的 `jrt` 补齐。关闭 `R5-B9`、`R5-B11`、`R5-M4`、`J8` | `S2.1b` | 否 |
| 2 | §2.2 的 `arena` 条目 | `S2.3` | 否 |
| 3 | `yield` 实现：补 `next/00 §7` 的纸面推演，实现原位展开与绑定检查，§2.3 第 3 条的 `yield` 与禁递归规则生效。开放范围在开工前裁定，建议先限 `library/std` | `S2.7a`（新增） | — |
| 4 | `HashMap`、`HashSet`、`VecDeque`：在 `.jn` 中以 `iter fn` 实现 | `S2.7b` | 是 |
| 5 | 开放用户 `iter fn` | 视第 3 步结果另行裁定 | 是 |

§8.1、§8.2 与 §8.3 未注明步骤的触点均属第 1 步。第 3–5 步可随 `S2.7b` 整批后移，不影响阶段 2 升格。

### 8.1 规范卷与提案文档触点

1. **[`next/10_builtins_registry.md`](../../specs/reference/17_builtins_registry.md)**：
   - 表 1：将 `Range<T>`、`RangeInclusive<T>` 的说明拆分为“构造与 `.is_empty()`/`.contains()` 要求 `T: Ord`；`for` 迭代（`iterate`）要求 `T: Int`”；
   - 表 4：增加“形态”列（`—` / `iter`），按 §2.2 的 11 行现行条目（`Vec<T>`、`[]T`、`[N]T` 的 `iterate` 与 `enumerate`；`Range<T>`、`RangeInclusive<T>`、`String`、`str`、`literal` 的 `iterate`）逐行展开登记。
2. **[`next/00_syntax_and_control_flow.md`](../../specs/reference/14_grammar_reference.md)**：
   - §4.1、§7.2–§7.3、§8.3 与附录 A `ForBinding` 注释：写入三条 `for` 路径边界、声明处泛型代入前的二元负载 `-> (A, B)` 配对与 `yield (e1, e2)` 规则、禁递归展开、直接调用位置限制（含 `|>` 流源报 `E0109_DEFERRED_FEATURE_NOT_IN_MVP`）与禁止 `iter fn` 消费式遍历；注明内建 `iter fn` 为 `现行`，用户 `iter fn` 与 `yield` 体仍为 `deferred`。
3. **[`core/01_types.md`](../../specs/reference/02_type_system.md)**（回应 R-m6 & R2-m2）：
   - §1.1 第 ⑬ 项：补充当 `for` 迭代源为 `(a..b).iterate()` 或 `(a..=b).iterate()` 时，循环变量类型标注同样向内层区间端点字面量传递期望类型；
   - §1.4 第 74 行：改写“`String` 不直接可迭代，先经 `.as_str()`”与“类型形参与未知名按能力域不拦”，改为“`String`、`str`、`literal` 均通过 `iterate(self) -> char` 直接支持 `for ch in s`；类型形参 `T`（含类型集约束）直接作迭代源一律报 `E0345`，未知名类型报 `E0348`”。
4. **[`core/02_ownership_and_borrowing.md`](../../specs/reference/08_ownership_and_borrowing.md)**：
   - §4.5 第 332 行：删去双绑定末位可带 `own` 的表述，明确消费式遍历仅限单绑定 `for own x in own c`（`c` 经至多一层 `heap` 解壳后为 `Vec<T>` 或 `[N]T`）。
5. **[`core/03_views_and_origin.md`](../../specs/reference/09_views_and_origin.md)**（回应 R-m4）：
   - §3.4：补充明确“`for` 语句头部迭代源表达式求值产生的临时值，其生命周期延伸覆盖整个 `for` 循环，在循环退出时按逆序销毁”。
6. **[`core/05_storage_classes.md`](../../specs/reference/07_storage_classes.md)**：
   - §12.3 第 329 行：明确 `__slot_cap` / `__is_slot_occupied` 等 `for` 脱糖内建只服务 `next/03 §8.4` 的 `gc` 路径，裸 `SlotBuf<T>` 不直接支持 `for` 遍历。
7. **[`next/03_gc_and_managed_heap.md`](../../specs/reference/13_gc_and_managed_heap.md)**：
   - §8.4 第 531 行：将不合文法的 `for (k, v) in gc_obj.table` 修正为 `for k, v in gc_obj.table`，并说明 `gc` 路径的 `for` 循环在类型层同样解析 `iterate(self)` 签名，在降级层执行本节免视图槽位索引脱糖。
8. **[`next/04_arena.md`](../../specs/reference/11_arena_domain.md) 附录 D 与 [`surface/01_syntax_control_flow.md`](../../specs/reference/01_declarations_expressions_and_control_flow.md) §3.1**（回应 R-m3）：
   - `next/04` 附录 D：将历史误写的 `c.iter()` 修正为 `c`；
   - `surface/01 §3.1`：补充借用遍历 `for ... in c` 脱糖为 `for ... in c.iterate()` 及带序号遍历 `for i, x in c.enumerate()` 的说明。
9. **[`P-17`](../v0.2-working-specs/proposals/const_and_executable_builtin_jni_proposal.md) 与 [`P-03`](../v0.2-working-specs/proposals/stdlib_collections_cmp_and_mem_proposal.md)**（回应 R-m2、R-m7 & R2-m5）：
   - `P-17`：删除全文所有 `iter_elem` 属性（覆盖 §2.1、§2.2、§2.5 与 §4 正文，以 `grep "iter_elem"` 清零为准），修订 §2.3（`:176`）删除 `Iterable<T>` 与 `SlotBuf<T>` 槽位遍历表述，并在 §2.4 补充 `iter fn` 返回位置顶层 `-> (A, B)` 按展开前语法判别二元负载（`-> Pair` 别名按一元处理）的受控例外说明；
   - `P-03`（§8.0 第 4 步）：§3.1（`HashMap`）、§3.2（`HashSet`、`VecDeque`）对齐在 `.jn` 中实现的 `pub iter fn iterate(self)` 与无括号双绑定 `for k, v in map`、单绑定 `for x in set`，注明依赖 `S2.7a`，并将“未知全部键时消费/排空移出 `HashMap<K, V>` 全部 `(K, V)` 项”的需求记入 `P-03 v4` 一并设计。
10. **[`next/08_diagnostics_registry.md`](../../specs/reference/15_diagnostics_registry.md)**：
    - 分配并登记 `iter fn` 非法位置调用诊断码（`E_ITER_CALL_NOT_VALUE`）。

### 8.2 生成物与编译器触点（回应 R-M1、R-M2、R-m5、R2-M1、R2-M2、R2-m1）

1. `compiler/src/frontend/rd_parser.ts`：删除 `:1542` 对 `@builtin(..., iter_elem = ...)` 的属性键许可；
2. `compiler/src/sema/builtin_sync.ts`（回应 R2-M1）：
   - 解析表 4“形态”列生成 `pub iter fn` 与 `isIter: true`，移除手写 `iter_elem`；
   - 对 `Range<T>` 与 `RangeInclusive<T>` 按表 4“类型参数与约束”列分组生成独立 `impl` 块（`is_empty`/`contains` 生成在 `impl<T: Ord> Range<T>` 下，`iterate` 生成在独立的 **`impl<T: Int> Range<T>`** 与 **`impl<T: Int> RangeInclusive<T>`** 下，不再硬编码把全部方法归入 `impl<T: Ord>`），并在 `builtins.gen.ts` 中导出方法所属 `impl` 的类型参数约束；
   - 运行 `node src/jenny.ts builtin-sync` 与 `diag-sync`；
3. `compiler/src/verify/predicates.ts`、`compiler/src/verify/decl_check.ts`、`compiler/src/verify/ownership_checker.ts`、`compiler/src/hir/desugar.ts`、`compiler/src/backend/js/gen.ts`：
   - 统一按接收者静态类型解析到的 `FnDecl.isIter` 条目判定（取消按 `"enumerate"` 名字硬编码），实现 §2.3 的 7 条检查规则（含在 `decl_check.ts` 中对 `<iter-call> |> ...` 报 `E0109_DEFERRED_FEATURE_NOT_IN_MVP`，对其他非 `for` 位置报 `E_ITER_CALL_NOT_VALUE`，以及穿透 `(a..b).iterate()` 传递绑定类型提示）；
   - **`impl` 层与内建方法类型约束校验（回应 R2-M1，关闭 `R5-B11`）**：在 `decl_check.ts` 的方法调用检查与 `for` 借用遍历检查中，校验接收者类型实参是否满足目标方法所属 `impl<T: Bound>`（及内建表导出的约束），不满足时报 **`E0515_TRAIT_BOUND_UNSATISFIED`**（确保隐式 `for x in 'a'..'c'` 与显式 `for x in ('a'..'c').iterate()` 均报 `E0515`）；
   - **类型集约束 `TrivialCopy` / `¬IsView` 完整推导（回应 R2-M2、R2-m1 & C.5，关闭 `R5-M4`）**：在 `predicates.ts` 与 `ownership_checker.ts` 中完整实现 [`P-17 §2.4` 规则 3](../v0.2-working-specs/proposals/const_and_executable_builtin_jni_proposal.md)——当泛型类型形参 `T` 的约束（如 `T: Int`、`T: Numeric` 或显式 `T: TrivialCopy`）保证其全部候选均为 `TrivialCopy` 且非视图（`¬IsView`）时，在函数体内将 `T` 判为 `TrivialCopy`（使 `for x in a..b { val y: T = x }` 不报 `E0211`），并在 `checkViewContainer` 中将有非视图约束的 `T` 排除在潜在视图之外（修复 `fn g<T: Int>(c: Vec<T>)` 误报 `E0203`，无约束 `T` 仍保持拒绝）；
   - `compiler/src/hir/desugar.ts:852` 与 `compiler/src/backend/js/gen.ts`：对齐 `enumerate` 下标类型 `isize`（64 位目标下展开为 `i64`）；
   - `compiler/src/backend/js/gen.ts:1588`：将闭区间 `a..=b` 循环步进改为“先判 `cur == end` 结束、再做 `cur + 1`”（消除 `T.MAX` 上界溢出）；
   - 核查确认 `feature_gate.ts`（第 1–2 步无需改动）、`resolver.ts`（仅绑定局部名字）、`bounds_prover.ts`（递归遍历子表达式）、`effect_inferencer.ts`（内建 `iterate`/`enumerate` 均为纯操作 `{}`）与本提案完全兼容；
4. `compiler/runtime/jrt.ts`：
   - 补齐 `String`、`str`、`literal` 的 UTF-8 码点借用遍历支持；
   - 补齐存储的 `Range<T>` 与 `RangeInclusive<T>` 变量的借用遍历支持（闭区间同样采用防 `T.MAX` 溢出步进）；
   - 补齐定长数组 `[N]T`（及 `heap [N]T`）的 `for own x in own arr` 消费式遍历执行支持；
5. 历史测试与健全性矩阵更新（回应 R-M2）：
   - `compiler/tools/soundness_matrix.ts:591`：将 `for/generic`（`fn fg<T>(v: T) { for x in v { ... } }`）的期望从接受更新为拒绝（`E0345`）；
   - 将 `compiler/tests/parser/coverage_table.ts:87-88` 与 `compiler/tests/parser/corpus/full_constructs.jn:58` 中遗留的 `for own k, v in own map` 迁移为单绑定 `for own x in own xs`（双绑定 `own` 转入 `spec_corpus` 的 `E0211` 反例）。

### 8.3 回测清单（[`regression_catalog.md`](../../specs/tests/regression_catalog.md)）反查与必跑套件（回应 Minor 7 & R-M2）

按 `S2.1` 分支 [`regression_catalog.md`](../../specs/tests/regression_catalog.md) §2 从本提案触及的规范位置反查，落地时须逐条回测以下公理与全部可执行套件（`E1`–`E29`）：

| 触及规范位置 | 反查公理（`regression_catalog.md` §2） | 关联可执行套件（`S2.1` `E1`–`E29`） |
| :--- | :--- | :--- |
| `core/01 §1.1 / §1.4`、`next/10` 表 1/表 4 | `A1`（所有权树）、`A4`（来源）、`A12`（承载与谓词） | `E9`、`E16`、`E25`、`E26`、**`E28`** |
| `core/02 §4.5`、`core/03 §3.4`（`for own`、借用绑定与临时值保活） | `A1`（所有权树）、`A3`（借用状态）、`A5`（冻结）、`A6`（寿命）、`A13`（拆除完备） | `E9`、`E10`、`E13`、`E14`、`E21`、`E22`、`E27`–`E29` |
| `core/05 §12.3`、`next/03 §8.4` | `A9`（共享边见证）、`A10`（见证词法闭合） | `E14`、`E15` |
| `next/00`、`surface/01`、`next/08` | 按改动的 `ForStmt` 构造与诊断归属 | `E1`、`E2`、`E4`、`E5`、`E8`、`E11`、`E12`、`E15`、`E16`、`E18`–`E24`、`E27`–`E29` |

同时将 §6 全部 32 项正反例纳入 `spec_corpus` 与 `exec_tests.ts`，确保 `node compiler/tools/regress.ts` 与 `node compiler/tools/regress.ts --catalog` 100% 通过。

---

## 附录 A：v2 独立评审（2026-11-03）

> **评审对象**：本提案 v2（`859c74e`）。下文的 §1–§8 指本提案正文，A.1–A.6 指本附录。
> **实测基线**：`99c4b90`（`S2.1`，已同步生成物的快照）。P-23 尚未落地，“现状”指该提交的行为。
> **方法**：逐条核对提案引用的规范条款与编译器位置；重跑 §6 全部 19 行与 §3.2 性质表；另测提案未覆盖的边界（共 84 个探针）。`jrt` 只有全部 pass 才算 clean。
> **结论**：**不通过，修订后复审**。2 个 Blocker、6 个 Major、7 个 Minor。D1–D9 的方向不需要推翻，问题集中在规则的边界和落地清单。

### A.1 Blocker

#### B1. “恒定义”把唯一合法的消费式遍历判成非法

- §2.1 和 §3.1 规定：迭代源不是显式 `iter fn` 调用、也不是区间字面量时，`for ... in c` 恒等于 `for ... in c.iterate()`。
- 文法里源位置的 `own` 属于 `ForStmt`，不属于 `Expr`（`next/00` 附录 A）。所以 `for own x in own c` 的迭代源就是 `c`，按上述定义等于 `for own x in own c.iterate()`。
- §2.3 第 4 条又规定后者报 `E0211`，同时规定前者是唯一合法形态。两条直接矛盾。
- 同样，§2.1“能否用于 `for ... in c` 的充要条件是拥有 `iterate`”也不适用于消费式遍历：`String` 有 `iterate`，却不能 `for own`。

**修改建议**：§2.1、§3.1 明确只定义借用遍历；消费式遍历单列一条，写明适用类型（见 M5），不经 `iterate`。

#### B2. `Range<T>` 的 `T: Ord` 保留了本提案要关闭的同类漏洞

§2.2 把 `Range<T>`、`RangeInclusive<T>` 的 `iterate` 登记为 `现行`，约束 `T: Ord`，语义是“从 `start` 递增至 `end`”。但 `Ord` 不提供后继运算：

| 写法 | 现状（检查器 / `jrt`） |
| :--- | :--- |
| `for x in 'a'..'c'` | 接受 / illtyped（`char + int`） |
| `for x in "a".."b"` | 接受 / illtyped（`str + int`） |
| `for x in false..true` | 接受 / illtyped（`boolean + int`） |
| `val r: Range<i64> = 0..3; for x in r` | 接受 / illtyped（期望 Vec，得到 rec） |
| `val r: RangeInclusive<i64> = 0..=3; for x in r` | 接受 / illtyped |
| `for x: i64 in (i64.MAX - 1)..=i64.MAX` | 接受 / `INTEGER_OVERFLOW` fault（合法程序被判故障） |

连带问题：

- §7“关闭全部静态放行但运行期崩溃的缺口”不成立。
- §3 只给了序列和字符串的展开，没有区间的展开，闭区间到类型上界的终止语义没有写。
- §6 第 2 行承诺 `Range` 接受且干净，但 §8 的 `jrt.ts` 只列了字符串，存储的区间值没有落地项。

**需要裁定**：`iterate` 的约束收窄到什么范围（见 A.5 Q1）。无论选哪项，`next/10` 表 1 的“构造与迭代要求 `T: Ord`”都要拆开写。

### A.2 Major

#### M1. “仅限 `for`”与 `|>` 流源冲突

- §2.3 第 2 条：`iter fn` 调用仅允许作 `for` 迭代源，其他位置报新码。
- `next/00 §7.2` 第 1 条明确允许第二个位置“`|>` 惰性管道的流源”；§8.3 也写“惰性流由 `iter fn` 管道承担”。
- §5 第 1 条说 `|>` “维持 deferred”，但 deferred 位置应报 `E0109` 还是新码没有写。§8 的触点也不含 `next/00 §8.3`。
- 现状：`v.enumerate() |> g()` 接受 / illtyped，§6 没有这一行。

#### M2. `现行` 与 `deferred` 的边界没有划清

- §2.2 把内建 `iter fn` 标为 `现行`，而 `next/00 §7` 标题仍是 deferred，`next/00` 附录 A 也注明 `iter` 为 deferred，且 §7 的回归前置条件要求先做 vNext 纸面推演。提案只有 D9 的推演，没有说这些前置条件如何处理。
- §2.3 第 1 条只豁免 `<builtin>`，§2.1、§3.4 示例 3A 却把 `HashMap`、`VecDeque` 列为统一对象。`library/std` 不属于 `<builtin>`，写 `iter fn` 会报 `E0109`，`yield` 体也没有实现路径。P-03 落地时无路可走。
- §8 只改 P-03 §3.1，但 §3.2 的 `HashSet`（`for x in set`）和 `VecDeque` 同样受影响。

**修改建议**：写明“内建 `iter fn` 由编译器固定降级，现行；用户和标准库的 `iter fn`、`yield` 仍 deferred，§7 前置条件只约束后者”，并说明 P-03 走哪条路。

#### M3. “恒定义”未覆盖 `gc` 路径和槽位脱糖，影响卷有遗漏

- `next/03 §8.4` 为 `gc` 路径规定了独立脱糖：免视图、每轮重读 `len()`，容器可经别名修改。这与 §3.1“只读冻结遍历”的恒等式不同。其中 `for (k, v) in` 也是不合文法的旧写法。
- `core/05 §12.3` 把 `__slot_cap`、`__is_slot_occupied` 等登记为“`for` 脱糖”的编译器内建。
- 已拍板的 P-17 §2.3 明确写 `SlotBuf<T>`、`HashMap` 走槽位遍历，与“`SlotBuf` 不可遍历”相反；§5 第 3 条只更新了 `Iterable<T>`。
- 卷首影响列表和 §8 都没有 `next/03`、`core/05`。
- 删除 `iter_elem` 只列了 `builtin_sync.ts`，漏了属性校验 `rd_parser.ts:1542` 和 P-17 的 `:120`、`:149–157`。

#### M4. `core/01 §1.4` 现行条文与提案相反，P-22 第 7 项被覆盖却未声明

`S2.1` 的 `core/01:74` 写的是“`String` 不直接可迭代，先经 `.as_str()`”和“类型形参与未知名按能力域不拦”（P-22 §4 第 7 项）。

- §8 写“§1.4 确认 `String`、`str`、`literal` 统一支持”，但这里要改写，不是确认。
- 第 12 行（`T` 静态拒绝）推翻了上述裁定的一部分，提案没有列 P-22，也没有说明这是对先前裁定的修改。
- **未知名没有裁定**：`fn f(c: Mystery) { for x in c {} }` 现状接受。§5 第 3 条只处理类型形参（见 A.5 Q4）。

#### M5. 消费式遍历的适用范围不完整

§2.3 第 4 条只写 `Vec<T>` 或 `[N]T`，且 §6 没有任何一行测正向消费遍历。

| 写法 | 现状 | 按现稿落地 |
| :--- | :--- | :--- |
| `for own x in own h`（`h: heap Vec<i64>`） | 接受 / clean | 被拒，提案未提及 |
| `for own x in own a`（`[2]i64`、`[1]heap N`） | 接受 / illtyped | 规定合法，§8 无 `jrt` 落地项 |
| `for own x in own b`（`SlotBuf<i64>`） | 接受 / 未验证 | 应拒，无行、无码 |
| `for own c in own s`（`String`） | `E0345` | 代码未定 |
| `for own c in own s`（`str`）、`for own x in own a`（`[]i64`） | `E0211` | 代码未定 |

另外，`HashMap` 没有消费形态：§3.3 的“表达力等价性”只讨论 `enumerate`；`for own k, v in own map` 还留在 `compiler/tests/parser/coverage_table.ts:87-88` 和 `corpus/full_constructs.jn:58`。

#### M6. 二元负载规则没有写全

- **判定时点**：`Vec<T>.iterate() -> T` 在 `T = (isize, i64)` 时代入后也是二元组。第 7 行要求报错，说明必须按代入前的声明形态判定，§2.3 第 3 条没有写。类型别名 `-> Pair` 也未定义。
- **`yield` 操作数**：“不构造元组值”要求 `yield` 的操作数在语法上就是二元组字面量。`yield pair` 怎么处理没有写，而示例 3B 的 `yield (i, x)` 中 `x` 是借用绑定，按普通元组构造会违反三禁忌。D6“零新文法”成立，但语义规则不能省。
- **隐式递归**：`for x in c` 变成隐式调用后，`pub iter fn iterate(self) -> T { for x in self { yield x } }` 成了看不出来的无限展开。`next/00 §7` 没有禁止递归展开，开放用户 `iter fn` 前必须补上。

### A.3 Minor

1. **§6“现状”列有错**：第 13、14 行写“跑不了”，实测 illtyped（`未定义的方法 vec.enumerate`）；第 18 行写“未验证”，用 `SlotBuf.new(2)` 实测 illtyped。这三行沿用自 v1（由本评审者起草），当时测试不足。第 15 行实测同时报 `E0311` 和 `E0339`，不是只有 `E0311`。
2. **诊断码没有定死**：第 11 行 `E0211 / E0345`、第 15 行 `E0311 / E0339` 都是二选一；第 12、18 行没写码。建议不可迭代统一 `E0345`（`core/01 §1.4` 和语料 `E0345-N27`～`N29` 已是如此）。若实现成方法查找报 `E0339`，这些语料会失败。
3. **§6 缺行**：裸语句 `v.enumerate();`、实参 `g(v.enumerate())`（现状都是接受 / illtyped）；用户普通方法 `fn iterate`（`for x in q` 应拒，`for x in q.iterate()` 应接受）。
4. **§3.2 的“恒等于”没限定范围**：只对内建序列成立，用户 `enumerate` 可以是别的语义。另外展开式写 `isize`，实现是 `i64`（`desugar.ts` 的默认类型、`gen.ts` 的 `rt.int(i, "i64")`）。
5. **修复提示会漏加下标**：§2.3 第 4 条和 §3.3 的 `i = i + 1` 写在循环体末尾，遇到 `continue` 会漏加，而 §3.2 专门避开了这个问题。
6. **落地细节**：
   - `featureGate(root)` 没有 `ownerPkg` 概念，这个词只出现在 `rd_parser.ts:1184` 的诊断文案里，实际开关是 `allowBuiltinAttr`；
   - `runtime/jrt.ts` 实际是 `compiler/runtime/jrt.ts`，与其他 `compiler/src` 相对路径不一致；
   - 消费者列表漏了 `rd_parser.ts`；`bounds_prover.ts`、`effect_inferencer.ts`、`resolver.ts` 也有 `ForStmt` 分支，提案未说明是否受影响，本次评审也未逐一评估；
   - 表 4 要求“一行一签名”，§2.2 的合并行（多宿主、`iterate, enumerate`）落地时要展开。
7. **推演和回测范围偏窄**：
   - §3.3 只覆盖收紧方向的 D9，放宽方向的 D5-A（`String` 可遍历）和第 19 行没有短推导；
   - §8 第 3 项没有按回测清单 §2 反查公理（AGENTS §3.3 第 4 条）；
   - 无品牌 `arena []T` 按 P-07 §3.3.2 报 `E0329`，§2.2 只说“先调 `.get()?`”，须防止它落入“无 `iterate`”的通用报错。

### A.4 已核实无问题

- **§3.2 性质表**：6 项在 `99c4b90` 实测全部相符（`E0202`、`E0211`、`E0106`、`UniqueMove` 元素、带标签跳转、临时接收者）。
- **§6 其余行**：第 1–12、16、17、19 行的现状与实测一致。
- **D8 可实施**：解析器保留 `GroupExpr`，括号包裹能判；`(v).enumerate()` 接收者带括号不受影响。
- **没有绕过路径**：`Vec.enumerate(v)` 报 `E0339`，关联调用形式走不通。
- **示例**：示例 1 原文通过；示例 2 现状报 `E0345`，符合第 17 行预期；§3.3 的计数器写法接受且 clean。
- **其他**：`t_single`（元组元素单绑定，第 7 行的修复写法）clean；D9 的方向与 `core/02 §4.5`、`next/00 §7.3` 的修订目标一致；§ 引用与链接核对无误；`diag-check`、`attr-check` 在 `develop` 通过。

### A.5 需要裁定

| # | 问题 | 建议 | 理由 |
| :-: | :--- | :--- | :--- |
| Q1 | `Range.iterate` 的约束 | **收窄为 `T: Int`**，其他类型报 `E0515`；`char` 以后单独提案。闭区间须写明到上界正常结束 | 语料里没有遍历非整数区间的用例；`char` 后继要跳过代理区间，不值得现在定。`Range<String>`、`Range<str>` 有类型谓词测试（`tests/builtins/run_tests.ts:220-222`），所以只收窄 `iterate`，构造约束保持 `T: Ord` |
| Q2 | `iter fn` 调用作 `\|>` 流源 | **保留为 deferred 位置，报 `E0109`**；其他位置报新码 | 不改 `next/00 §7.2`、§8.3 的既定设计，也不让它溜到运行期 |
| Q3 | `for own x in own h`（`heap Vec<T>`） | **允许** | `core/02 §2.5` 的消费式解壳已有定义，现状可用；禁止它是无依据的回退 |
| Q4 | 未知名类型作迭代源 | **报 `E0348`** | 与“迭代源类型推不出”的现行规则一致，符合 P-22 fail-closed |

### A.6 主要探针（`99c4b90`）

第 7 行：`for i, x in v`（`v: Vec<(isize, i64)>`）接受 / 跑不了（`未定义的名字 x`）。

第 1 行 `heap`：`h: heap Vec<i64>` 形参接受 / clean。

带约束形参：`fn g<T: Ord>(c: T) { for x in c {} }`，`g(1)` 接受 / illtyped，同第 12 行。

用户 `Ord` 结构体的区间：`E0515`，不受 B2 影响。

下标注解：`for i: i64, x in v.enumerate()` 在 64 位目标接受 / clean（别名展开）；`for i: bool, ...` 已有语料 `E0345-N33`。

### A.7 `v2.1` 逐项修订闭环对账表

| 评审项 | 级别 | `v2.1` 拍板与修订落点 | 状态 |
| :---: | :---: | :--- | :---: |
| **B1** | Blocker | 在 §2.1 与 §3.1 将 `for` 严格拆分为三条路径：借用遍历（脱糖为 `c.iterate()`）、消费式遍历 `for own x in own c`（独立所有权移交构造，不经 `iterate`）、区间字面量直遍历，消除恒定义自相矛盾 | ✅ 已闭环 |
| **B2 / Q1** | Blocker | `Range<T>` / `RangeInclusive<T>` 的 `iterate` 约束收窄为 **`T: Int`**（构造与 `.contains()` 保持 `T: Ord`），非整数区间迭代报 `E0515`（§2.2、§6 #23）；§3.1 补齐半开区间与闭区间防 `T.MAX` 溢出的精确展开（§6 #24–#25）；§8.2 增加 `compiler/runtime/jrt.ts` 存储区间变量迭代落地项 | ✅ 已闭环 |
| **M1 / Q2** | Major | §2.3 第 2 条与 §5 第 1 条明确 `iter fn` 调用作 `\|>` 左端流源为 `next/00 §7.2 / §8.3` 第二合法语法位置，在 `\|>` 解禁前报 **`E0109`**，其余值位置报 `E_ITER_CALL_NOT_VALUE`；§6 新增第 22 行，§8.1 补 `next/00 §8.3` | ✅ 已闭环 |
| **M2** | Major | §2.1 第 4 条明确内建 `iter fn`（`allowBuiltinAttr`）为 `现行`、编译器固定降级；用户 `iter fn` 与 `yield` 体仍为 `deferred`（`E0109`）；`P-03` 标准库容器（`HashMap`/`HashSet`/`VecDeque`）不经 `@builtin`，待 `yield` 落地后以 `.jn` 的 `iter fn` 实现（Q5、§8.0）；§8.1 补齐 `P-03 §3.1、§3.2` | ✅ 已闭环 |
| **M3** | Major | §2.1 第 2 条纳入 `next/03 §8.4` `gc` 路径独立脱糖边界；卷首与 §8.1/§8.2 补齐 `next/03 §8.4`、`core/05 §12.3`、`P-17 §2.1/§2.2/§2.3/§2.5`（`:120`、`:149–157`、`:176`、`:263`）与 `rd_parser.ts:1542` | ✅ 已闭环 |
| **M4 / Q4** | Major | §2.3 第 5 条、§5 第 3 条与 §8.1 明确改写 `core/01 §1.4`（`:74`）并修订 `P-22 §4` 第 7 项：无约束 `T` 报 `E0345`，未知名类型 `Mystery` 报 **`E0348`**（§6 #28） | ✅ 已闭环 |
| **M5 / Q3** | Major | §2.1、§2.3 第 4 条明确消费式遍历支持经至多一层 `heap` 解壳后的 `Vec<T>` 与 `[N]T`（含 `heap Vec<T>`、`heap [N]T`）；补齐视图报 `E0211`、其他类型报 `E0345` 的完整诊断规则（§6 #26–#27）、`jrt.ts` 对 `[N]T` 的 `for own` 落地项，以及 `coverage_table.ts:87-88` 与 `full_constructs.jn:58` 遗留双绑定 `own` 清理 | ✅ 已闭环 |
| **M6** | Major | §2.3 第 3 条明确二元负载 `-> (A, B)` 严格按**声明处泛型代入前、类型别名展开前**的语法返回形态判定；补齐二元 `iter fn` 体内 `yield (e1, e2)` 字面量配对规则与禁止直接/间接递归展开规则 | ✅ 已闭环 |
| **Minor 1–7** | Minor | 修正 §6 第 13/14/15/18 行现状并固定唯一诊断码、扩充至 28 行探针；§3.2 限定内建序列范围并注明 64 位 `isize` $\to$ `i64`；§2.3/§3.3/§3.4 计数器步进移至 `continue` 之前；§2.2 表 4 展开为严格一行一签名；修正 `allowBuiltinAttr` 与 `compiler/runtime/jrt.ts` 路径并核查 `resolver.ts` 等三处 `ForStmt` 分支；§3.4 补放宽方向 L0 推演，§8.3 补 `regression_catalog.md` §2 公理反查表 | ✅ 已闭环 |

---

## 附录 B：v2.1 复审（2026-11-03）

> **评审对象**：本提案 v2.1（`5f59eb5`）及 Q5 实施拆分。下文 R-M、R-m 为本轮编号，B1、M1 等指附录 A 的上轮编号。
> **实测基线**：`99c4b90`（`S2.1`），本轮新增 48 个探针。行号除注明外以 `S2.1` 为准。
> **结论**：**不通过，须修订后复审**。上轮 2 个 Blocker 已清零；本轮余 4 个 Major、9 个 Minor，均为局部修订，不需要改设计。

### B.1 上轮评审项核对

A.7 将全部评审项标为“已闭环”，核对结果如下：

| 上轮项 | 核对结果 |
| :--- | :--- |
| B1、B2 | 已闭环 |
| M1 | 正文已闭环；门禁落点不可实施，见 R-M1 |
| M2 | v2.1 的 `@builtin` 路线不成立：`next/09:29` 与 `rd_parser.ts:1183` 限定 `<builtin>`，标准库写 `@builtin` 报 `E0112`。已由 Q5 解决 |
| M3 | 已闭环；P-17 行号未列全，见 R-m2 |
| M4 | 已闭环；第 28 行的期望码有误，见 R-M3 |
| M5 | 已闭环；`HashMap` 消费形态未处理，见 R-m8 |
| M6 | 已闭环 |
| Minor 1、3 | 部分闭环；§6 第 20 行是新错误，见 R-M3 |
| Minor 2、5 | 已闭环；Minor 2 的 `E0109` 名称见 R-m1 |
| Minor 4 | 部分闭环；`isize` 的编译器落点未列，见 R-m5 |
| Minor 6 | 部分闭环；开关位置见 R-M1，`jrt` 落点见 R-m5 |
| Minor 7 | 部分闭环；回测范围见 R-M2，临时值引用见 R-m4 |

### B.2 Major

#### R-M1. `|>` 门禁放错了位置

- §8.2 第 3 项要在 `feature_gate.ts` 对 `<iter-call> |> ...` 报 `E0109`。`featureGate` 只遍历语法树，判断不出接收者类型。
- `q.enumerate() |> g()`（用户普通方法）现状接受且 clean，必须继续放行。若按方法名拦截，违反 §2.3 第 6 条。
- `featureGate(root)` 没有 `allowBuiltinAttr` 参数，这个开关属于解析器；调用方只有 `jenny.ts`、`corpus.ts`、`decl_check.ts`、`k0_axiom_examples.ts`，`builtin-check` 不经过它。§2.1 第 4 条和 §2.3 第 1 条的豁免需要重新核实是否必要。

**修改建议**：`|>` 流源检查放在 `decl_check`，按解析到的 `FnDecl.isIter` 判定，同样报 `E0109`。

#### R-M2. 回测范围漏了 E27–E29，健全性矩阵有相反断言

- §8.3 写“全部可执行套件（`E1`–`E26`）”，这是 `develop` 的清单。落地基线 `S2.1` 到 E29，健全性矩阵正是针对这类规则的。
- `compiler/tools/soundness_matrix.ts:591` 的 `for/generic` 断言 `fn fg<T>(v: T) { for x in v { ... } }` 应接受，与 §6 第 12 行相反。§8.2 没有列这个文件。
- 回测清单 §2 把 `core/01 §1.4` 映射到 `E16`、`E28`，§8.3 该行没有 `E28`。

#### R-M3. §6 有两行事实错误

| 行 | 提案所写 | 实测 | 应改为 |
| :-: | :--- | :--- | :--- |
| 20② | 现状 `E0339` | 接受 / clean | 现状“接受 / clean”，落地后不变 |
| 28 | 现状 `E0305`；落地后 `E0305` + `E0348` | 接受；`jenny check` 零诊断 | 现状“接受”；落地后只报 `E0348` |

`E0305` 是 `E0305_NESTED_REF_CTOR_IN_INSTANTIATION`，与未知类型名无关。§8.3 要把 §6 纳入语料，第 28 行照写会得到无法满足的期望。

#### R-M4. 类型集边界没有定义（待裁定）

§2.3 第 5 条写“未受约束或约束不含具体可迭代候选的泛型类型形参”报 `E0345`，§5 第 3 条写“不含可迭代类型集约束”。约束含可迭代候选时如何判定没有写：

| 写法 | 现状 |
| :--- | :--- |
| `fn g<T: Vec<i64> \| []i64>(c: T) { for x in c {} }` | 接受 / clean |
| `fn g<T: Vec<i64> \| i64>(c: T) { for x in c {} }`，`g(1)` | 接受 / illtyped |
| `fn g<T: Vec<i64> \| []i64>(c: T) { c.len() }` | `E0339` |

见 B.5 Q6。

### B.3 Minor

- **R-m1**：`E0109_DEFERRED_FEATURE` 不是登记名，登记名是 `E0109_DEFERRED_FEATURE_NOT_IN_MVP`（4 处）。
- **R-m2**：P-17 的 `iter_elem` 除已列行外，还有 `:568`、`:588`、`:612`、`:623`、`:763` 等（§4 规范正文）。建议以 grep 清零为验收标准，不列行号。
- **R-m3**：§8.1 第 7 项写 `surface/01` 要把 `c.iter()` 改为 `c`，但该卷没有 `.iter()`；实际要补的是 `iterate` 说明。
- **R-m4**：§3.4 引用 `core/03 §3.4` 说明 `for` 头部临时值保活到循环结束，该节只写“语句分号处销毁”。行为实测成立，需要补一句规范。
- **R-m5**：落点有偏差。闭区间步进在 `gen.ts:1588`，§8.2 第 5 项写在 `jrt.ts` 下；下标类型 `isize` 的改动（`desugar.ts:852`、`gen.ts` 的 `rt.int(i, "i64")`）未列。
- **R-m6**：§6 缺两行：泛型 `T: Int` 的 `a..b` 现状报 `E0211`，这已是泛型区间唯一能遍历的写法；`for x: i64 in (0..3).iterate()` 现状报 `E0312`，`core/01 §1.1` 第 ⑬ 项未覆盖这种定型。
- **R-m7**：`-> Pair` 不按二元处理，是透明别名的一个例外，P-17 §2.4 需要注明。
- **R-m8**：§2.3 第 4 条对 `for own k, v in own map` 给出的“计数器”修复提示不适用，`HashMap` 的消费形态未说明。
- **R-m9**：§7 的“全部缺口已关闭”仍过度承诺，R-M4 第二行是反例。建议只列已关闭的具体项（AGENTS §4 第 5 条）。

### B.4 已核实无问题

- **`String` 遍历推导（§3.4）**：`surface/03 §4` 写明 `String` 底层块不可变，`push_str`、`clear` 只让 `self` 改指新块。别名写入探针 clean，`s` 的长度不变，活跃视图仍可读。
- **Q3**：`heap Vec` 消费遍历用合法构造跑 7 个变体（含 `UniqueMove` 元素、`break`、移交元素、经函数返回），全部 clean。
- **区间**：端点快照语义符合 §3.1；`is_empty`、`contains` 已登记；`Range<char>`、`Range<str>` 可构造。
- **§6 其余行**：第 13、14、15、18、22–27 行的现状与实测一致。
- **卷号与行号**：`core/05:329`、`next/03:531`、P-17 `:120`、`:149`、`:157`、`:176`、`:263` 均核对无误。

### B.5 待裁定

| # | 问题 | 建议 | 理由 |
| :-: | :--- | :--- | :--- |
| Q6 | 类型形参（含类型集）作迭代源 | **一律报 `E0345`**，删去“约束不含可迭代候选”的说法 | 与类型集形参上 `c.len()` 报 `E0339` 的现状一致。代价是泛型遍历只能写成 `[]T`、`Vec<T>` 等具体形态 |

### B.6 `v2.2` 逐项修订闭环对账表

| 复审项 | 级别 | `v2.2` 拍板与修订落点 | 状态 |
| :---: | :---: | :--- | :---: |
| **R-M1** | Major | 将 `<iter-call> \|> ...` 的检查移入 `compiler/src/verify/decl_check.ts`（按解析到的 `FnDecl.isIter === true` 报 `E0109_DEFERRED_FEATURE_NOT_IN_MVP`，保证普通方法 `q.enumerate() \|> g()` 正常放行）；核实 `featureGate(root)` 不作用于 `library/builtin/*.jni`，从卷首与 §8.2 移除 `feature_gate.ts` 改动项（§2.1 #4、§2.3 #1–#2、§5 #1/#4、§8.2） | ✅ 已闭环 |
| **R-M2** | Major | 卷首与 §8.2 新增 `compiler/tools/soundness_matrix.ts:591`（将 `for/generic` 更新为期望拒绝 `E0345`）；§8.3 将可执行套件更新为 `S2.1` 基线 `E1`–`E29`，并在 `core/01` 行补入 `E28` | ✅ 已闭环 |
| **R-M3** | Major | §6 第 20② 行现状由 `E0339` 修正为 `接受 / 干净`；第 28 行现状修正为 `接受（jenny check 0 诊断）`、落地后修正为 `静态拒绝（E0348）` | ✅ 已闭环 |
| **R-M4 / Q6** | Major | 采纳 Q6 裁定：任意泛型类型形参 `T`（不论无约束、带 Trait 约束还是带类型集约束 `T: Vec<i64> \| []i64`、`T: Vec<i64> \| i64`）直接作 `for` 迭代源一律报 `E0345`（§2.2、§2.3 #5、§4 Q6、§5 #3、§6 #12） | ✅ 已闭环 |
| **R-m1** | Minor | 全文 4 处 `E0109_DEFERRED_FEATURE` 统一替换为正式登记名 `E0109_DEFERRED_FEATURE_NOT_IN_MVP` | ✅ 已闭环 |
| **R-m2** | Minor | 卷首、§2.2 #1 与 §8.1 #9 将 `P-17` 中 `iter_elem` 的删除标准更新为全文 `grep "iter_elem"` 清零（覆盖 §2.1、§2.2、§2.5 与 §4 正文） | ✅ 已闭环 |
| **R-m3** | Minor | 卷首与 §8.1 #8 将 `next/04` 附录 D（改 `c.iter()` 为 `c`）与 `surface/01 §3.1`（补充 `for ... in c` 脱糖为 `c.iterate()` 说明）拆开记述 | ✅ 已闭环 |
| **R-m4** | Minor | 卷首、§3.4 与 §8.1 #5 新增 `core/03_views_and_origin.md §3.4` 触点，补入“`for` 头部迭代源表达式产生的临时值保活至整个 `for` 循环结束”条款 | ✅ 已闭环 |
| **R-m5** | Minor | §3.2 与 §8.2 #3 补齐 `desugar.ts:852`、`gen.ts` 的 `isize` 下标类型落点，并将闭区间 `a..=b` 步进代码生成落点明确到 `compiler/src/backend/js/gen.ts:1588`（`jrt.ts` 对应存储的区间变量） | ✅ 已闭环 |
| **R-m6** | Minor | §2.3 #7、§6 #29–#30、§8.1 #3 与 §8.2 #3 补齐泛型 `T: Int` 区间 `for x in a..b`（`TrivialCopy` 放行）与 `for x: i64 in (0..3).iterate()`（`core/01 §1.1` 第 ⑬ 项绑定类型提示穿透 `.iterate()`） | ✅ 已闭环 |
| **R-m7** | Minor | §2.3 #3、§5 #2 与 §8.1 #9 注明 `iter fn` 返回位置顶层 `-> (A, B)` 语法判别是 `P-17 §2.4` 透明类型别名的一处受控例外 | ✅ 已闭环 |
| **R-m8** | Minor | §2.3 #4 与 §3.4 #1 区分序列容器与 `HashMap` 的提示：序列容器用显式计数器 + `for own x in own c`，`HashMap` 不设 `for own` 消费遍历（用 `.remove(k)` / `.clear()`） | ✅ 已闭环 |
| **R-m9** | Minor | §7“B（编译期形式化安全）”删去“全部缺口”全称断言，改为逐项列举本提案关闭的具体缺口（遵循 `AGENTS.md §4 第 5 条`） | ✅ 已闭环 |

---

## 附录 C：v2.2 复审（2026-11-03）

> **评审对象**：本提案 v2.2（`ec46620`）。下文 R2-M、R2-m 为本轮编号，R-M、R-m 指附录 B 的上轮编号。
> **实测基线**：`99c4b90`（`S2.1`），本轮 41 个探针，其中 4 个用于和 `S2.1b-3` 基线对比。
> **结论**：**不能合入，须定点修订。** 没有 Blocker，余 2 个 Major、5 个 Minor。修订后只需复核本附录各项，不再全文复审。

### C.1 上轮评审项核对

| 上轮项 | 核对结果 |
| :--- | :--- |
| R-M1 | 已闭环。带 `pub iter fn` 的蓝图可解析且 `isIter` 正确；`featureGate` 的调用方是 `jenny.ts`、`corpus.ts`、`decl_check.ts`、`k0_axiom_examples.ts`，不含 `builtin-check` |
| R-M2 | 已闭环。全量扫描 `compiler/tests`、`compiler/tools` 后，Q6 翻转的现有用例只有 `soundness_matrix.ts:591` |
| R-M3 | 已闭环 |
| R-M4 / Q6 | 规则已闭环；推荐写法不可用，见 R2-M2 |
| R-m1～R-m5、R-m7～R-m9 | 已闭环 |
| R-m6 | 部分闭环，见 R2-m1 |

### C.2 Major

#### R2-M1. `Range.iterate` 的 `T: Int` 在编译器里没有落点（Q1）

§2.2 表中写了 `T: Int`，§8.2 没有说明如何生效：

- **约束会被丢掉**：`builtin_sync.ts` 写死 `impl<T: Ord> Range<T>` 与 `impl<T: Ord> RangeInclusive<T>`，`renderMethodDeclLines` 只保留名为 `U` 的方法级类型形参。按现状生成，`iterate` 落在 `T: Ord` 下。
- **`impl` 层约束不校验**：`impl<T: Ord> W<T>` 的方法，用不满足 `Ord` 的 `W<U>` 调用也能通过（方法体用到 `<` 时到 `jrt` illtyped）；函数层约束正常报 `E0515`。只改蓝图不够。该缺陷已登记为 `S2.1b` 验收报告 `R5-B11`。
- **显式调用未覆盖**：`('a'..'c').iterate()` 现状报 `E0339`（方法未登记），登记后可能直接放行。§2.3 第 5 条与 §6 第 23 行只覆盖隐式遍历。

**修改建议**：§8.2 补上生成独立 `impl<T: Int>` 块、方法调用处校验 `impl` 约束；§2.3 第 5 条与 §6 补上显式调用，期望 `E0515`。

#### R2-M2. Q6 推荐的 `Vec<T>` 写法现在不可用

§4 Q6 写“泛型序列遍历统一写 `[]T` 或 `Vec<T>`”。这个说法出自附录 B 的 Q6 建议，当时未实测。

| 写法 | 现状 |
| :--- | :--- |
| `fn g<T>(c: Vec<T>)`，含 `T: Int`、`T: TrivialCopy` | 只有签名就报 `E0203` |
| `impl<T> S<T> { fn n(self, c: Vec<T>) }` | `E0203` |
| `fn g<T>(c: []T)`，调用方传 `v.as_slice()` | 接受 / clean |
| 结构体字段 `d: Vec<T>`，方法内 `for x in self.d` | 接受 / clean |

检查器把未知 `T` 一律当作视图（`ownership_checker.ts` 的 `checkViewContainer`）。基线就有，已登记为 `S2.1b` 验收报告 `R5-M4`。

**修改建议**：Q6 的理由改为“形参目前只能写 `[]T`，有约束 `T` 的 `Vec<T>` 形参待 `R5-M4` 修复后可用”，并在 §6 补一行。

### C.3 Minor

- **R2-m1**：§2.3 第 7 条只放行 `T: Int` 的 `a..b`，但 `val y: T = a` 同样报 `E0211`，`for x in a..b { val y: T = x }` 仍写不了。应按 P-17 §2.4 规则 3 实现“候选全为 `TrivialCopy` 则 `T` 也是”。
- **R2-m2**：§2.3 第 5 条、卷首与 §8.1 称修订 “`P-22 §4` 第 7 项中类型形参按能力域不拦”。该项原文没有这句，这句出自 `core/01:74`，第 7 项本身不用改。此说法源于附录 A 的 M4。
- **R2-m3**：§6 缺一行：`fn g<T>(own c: T) { for own x in own c {} }` 现状接受，按 Q6 应报 `E0345`。
- **R2-m4**：§6 现状不够准确：第 12 行只提类型集，但 `g<T>` 传 `1` 同样 illtyped；第 30 行实测是 `E0312` + `E0339`。
- **R2-m5**：§3.2 的规范注释写了 `desugar.ts:852` 等行号，会很快过期；B.6 有繁体字“記述”；`HashMap` 不知道键就无法取出全部值，建议记入 P-03 v4。

### C.4 已核实无问题

- **`for` 头部临时值（`core/03 §3.4` 新条款）**：切片视图、`enumerate`、`UniqueMove` 容器配 `break` 与 `return` 均 clean；`for x in mk() { keep = x.as_str() }` 视图逃逸到循环外仍被拒；`val s = mk().as_slice()` 仍报 `E0207`。
- **`T: Int` 的展开依赖**：`a + 1`、`a < b` 在 `T: Int` 下接受且 clean。

### C.5 裁定（2026-11-03）

- 有约束 `T` 的 `Vec<T>` 形参误报并入 `S2.1b`（`R5-M4`）。
- 无约束 `T` 可能是视图，涉及 `core/03 §1.3` 的 deferred 规则，先保持拒绝，另行裁定。

### C.6 `v2.3` 定点修订闭环对账表

| 复审项 | 级别 | `v2.3` 拍板与修订落点 | 状态 |
| :---: | :---: | :--- | :---: |
| **R2-M1** | Major | §8.2 #2 明确 `builtin_sync.ts` 按表 4 约束分组为 `Range<T>` 与 `RangeInclusive<T>` 生成独立的 **`impl<T: Int>`** 块并导出方法级约束；§8.2 #3 明确 `decl_check.ts` 在方法调用与 `for` 循环处校验 `impl` 层类型约束（关闭 `R5-B11`）；§2.3 #5 与 §6 #23 同时覆盖隐式 `for x in 'a'..'c'` 与显式 `for x in ('a'..'c').iterate()` 均报 `E0515` | ✅ 已闭环 |
| **R2-M2 & C.5** | Major | §4 Q6、§5 #3、§8.0 第 1 步与 §8.2 #3 写明：无约束 `T` 因可能为视图（`core/03 §1.3` deferred 规则），无约束泛型序列形参写 `c: []T`（调用方传 `v.as_slice()`，或遍历字段 `self.d: Vec<T>`）；有非视图约束 `T`（如 `T: Int`、`T: TrivialCopy`）的 `c: Vec<T>` 形参误报 `E0203`（`R5-M4`）并入 `S2.1b` 修复；§6 新增第 32 行 | ✅ 已闭环 |
| **R2-m1** | Minor | §2.3 #7、§6 #29 与 §8.2 #3 完整落地 `P-17 §2.4` 规则 3：当类型集约束全部候选均满足 `TrivialCopy`（及 `¬IsView`）时，函数体内 `T` 按 `TrivialCopy` 推导，使 `fn f<T: Int>(a: T, b: T) { for x in a..b { val y: T = x } }` 合法通过 | ✅ 已闭环 |
| **R2-m2** | Minor | 卷首第 10 行、§2.3 #5、§5 #3 与 §8.1 #3 删去对“`P-22 §4` 第 7 项”的误引，统一表述为改写 `core/01 §1.4`（`:74`） | ✅ 已闭环 |
| **R2-m3** | Minor | §2.3 #4 与 §6 新增第 31 行：泛型消费式遍历 `fn g<T>(own c: T) { for own x in own c {} }` 静态报 `E0345` | ✅ 已闭环 |
| **R2-m4** | Minor | §6 第 12 行现状补全为“接受 / 传 `1` 时 `jrt` illtyped（无约束 `T`、`T: Ord`、`T: Vec<i64> \| i64` 均如此）”；第 30 行现状修正为 `E0312` + `E0339` | ✅ 已闭环 |
| **R2-m5** | Minor | §3.2 规范代码注释移除编译器行号 `desugar.ts:852`；附录 B.6 `R-m3` 繁体字“記述”修正为“记述”；§2.3 #4 与 §8.1 #9 将“未知全部键时消费/排空移出 `HashMap<K, V>` 全部 `(K, V)` 项”记入 `P-03 v4` | ✅ 已闭环 |

### C.7 `v2.3` 定点复核结论（2026-11-03）

**通过，可以合入，§8.0 第 1 步具备开工条件。** 复核范围是附录 C 各项与 `v2.3` 改动，未做全文复审。结论只针对提案文本，相关编译器改动尚未实现，落地后另行独立验收。

- **C.2、C.3 各项**：均已解决。同一类型上不同约束的 `impl` 块可以共存；`T: TrivialCopy` 传 `str`、切片均报 `E0515`，确实排除视图；`T: Numeric` 约束可用。
- **本次顺手改正**：§6 第 31 行由 `g(1)` 改为 `g(own 1)`（`g(1)` 实测先报 `E0211`）。
- **落地时注意**：`fn g<T: Ord>(a: T, b: T) { for x in a..b {} }` 现状报 `E0211`，按 §2.3 第 5 条应报 `E0515`，§6 没有这一行，实施时补进语料。无约束 `T` 的 `Vec<T>` 形参按 C.5 另行裁定，不影响第 1 步。
