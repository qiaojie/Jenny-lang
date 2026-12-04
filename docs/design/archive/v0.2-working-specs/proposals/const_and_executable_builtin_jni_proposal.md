# 编译期常量 `const`、受控常量泛型 `<T, const N: isize>`、顶层类型别名 `type`、泛型类型集约束 `<T: A | B>`、`isize` 长度自适应与内建蓝图直通提案（P-17）

> **状态（2026-11-10 核对）**：**已拍板并合入**（`v9`，P17-1～P17-5 落地，`da33873`～`f2da1de`）。下一行是此前的状态记录。
> **状态**：**已拍板（v9，2026-11-01，经四轮独立复审主体方案通过并完成 D.2–D.4 定向闭环：补齐 `ThreadLocal<T>` 的全局 `static` 键描述符规则、覆盖矩阵行及 `¬DomainBound(T)` (`E0713`) / `E0706` 正反例，补齐 `char.MIN = '\0'` 使 44 个定宽标量关联常量 100% 精确闭合，修正 `compiler/src/verify/effect_inferencer.ts` 实施触点）**
> **优先级**：**P0（语言基础声明正交化与内建蓝图单一真值源闭环）**
> **建议实施阶段**：**阶段 2 入口（紧随 `S1.5` 之后、与 `P-01`/`P-07`/`P-16` 同批更新 `next/00`、`next/01`、`next/08`、`next/09`、`next/10` 与 `core/04`）**
> **前置与协同提案**：直接建立在 **[`P-14`](./builtin_types_jni_blueprint_proposal.md)**（`next/10` 双路生成）与 **[`P-15`](./operators_and_overloading_proposal.md)**（`@operator` 与 `sizeof`/`alignof`/`typeid`）之上；32/64 位字长参数化与 `isize` 长度契约协同 **[`P-01`](../../../specs/proposal/target_abi_and_32_64_layout_proposal.md)**；Stage 2 CTFE 纯函数扩展协同 **[`P-07`](./compile_time_spin_and_syntax_tail_proposal.md)**。
> **关联规范卷**：[`../next/00_syntax_and_control_flow.md`](../specs/next/00_syntax_and_control_flow.md) §1.2/§2.1/§2.4/§6/§7/附录 A、[`../next/01_traits_and_generics.md`](../specs/next/01_traits_and_generics.md) §1.1/§1.2/§3.1–§3.3、[`../next/08_diagnostics_registry.md`](../specs/next/08_diagnostics_registry.md)、[`../next/09_attributes_registry.md`](../specs/next/09_attributes_registry.md)、[`../next/10_builtins_registry.md`](../specs/next/10_builtins_registry.md)、[`../core/01_types.md`](../specs/core/01_types.md) §1–§8、[`../core/02_ownership_and_borrowing.md`](../specs/core/02_ownership_and_borrowing.md) §4.4–§4.5、[`../core/04_errors_and_effects.md`](../specs/core/04_errors_and_effects.md) §1–§2/§5.1、[`../core/05_storage_classes.md`](../specs/core/05_storage_classes.md) §3/§11/§12.3、[`../surface/03_stdlib_surface.md`](../specs/surface/03_stdlib_surface.md) §2–§5、[`../next/02_concurrency_and_fiber.md`](../specs/next/02_concurrency_and_fiber.md) §1–§7.2、[`../next/03_gc_and_managed_heap.md`](../specs/next/03_gc_and_managed_heap.md) §5.1、[`../next/04_arena.md`](../specs/next/04_arena.md) M-S2

---

## 0. 版本演进摘要

* **v9（2026-11-01，响应第四轮独立复审 D.1–D.4 定向闭环，进入实施定稿）**：
  1. **补齐 `ThreadLocal<T>` 编译期键描述符的 `static` 准入与 §2.2 覆盖矩阵（响应 D.2 Major）**：
     * 严格对齐 [`next/02 §7.2`](../specs/next/02_concurrency_and_fiber.md)：在 §4.1 模块顶层全局 `static` 允许类型集合中纳入 `ThreadLocal<U>`（与 `FiberLocal<U>` 同为 `4B` `{ key: u32 }` 编译期键描述符，`TrivialCopy ∧ Send ∧ Sync`，区别于 `@tls static` 的 `JnGcHeapDomain` 堆域局部实例槽）；
     * 在 §2.2 Stage 3 补齐 `ThreadLocal<T>` 的完整语义与约束：要求 **`¬DomainBound(T)`**（若 `T` 含 `gc`、`gc(weak)`、`handle`、`arena` 等域绑定类型，静态报 **`E0713_DOMAIN_BOUND_IN_THREAD_LOCAL`**），且在可能迁移 OS 线程的上下文（`WorkStealing` / `StrandSerial`）中跨 `.await` 借用报 **`E0706_TLS_BORROW_ACROSS_AWAIT`**；在 §6 增加相应正反例；
  2. **补齐 `char.MIN` 关联常量与修正效果推导器文件名（响应 D.3 Minor 1–2）**：
     * 在 §4.3 `scalars.jni` 的 `char` 声明中补齐 **`pub const MIN: char = '\0'`**（使 8 个整数 $\times 3 + 2$ 个浮点 $\times 8 + \text{char} \times 4 = 44$ 个定宽标量关联常量与 `next/10` 表 3 100% 精确闭合）；
     * 在 §5 编译器触点表中将 `effect_check.ts` 修正为实际实现文件 **[`compiler/src/verify/effect_inferencer.ts`](../../../../../compiler/src/verify/effect_inferencer.ts)**。
* **v8（2026-11-01，响应第三轮独立复审 C.1–C.7 全量修订）**：
  1. **消除 `void` / `never` 保留字与 `StructDecl` 标识符的语法冲突（响应 C.2 Blocker 1）**：
     * `void` 与 `never` 在 `next/00 §1.2` 中是全局保留关键字，且无方法、无关联常量、无字段；明确规定二者仅在 `next/10` 与编译器内建语义表（`TypeCtor`: `Void` / `Never`）中登记，**不在 `scalars.jni` 中生成 `pub struct void {}` / `pub struct never {}`**，并从 `@builtin` Schema 中移除冗余的 `"scalar(0)"`；
  2. **移除无文法承载的 `@builtin_float_*`，复用 IEEE 754 标准浮点算术表达式（响应 C.3 Blocker 2）**：
     * 删除 §4.1 中未在 `next/00` / `next/09` 登记的 `@builtin_float_inf()`、`@builtin_float_neg_inf()`、`@builtin_float_nan()`；
     * 直接复用 `core/01 §1` IEEE 754 浮点除零不产生故障的现行规则：在 CTFE 与 `scalars.jni` 中使用 **`1.0 / 0.0`（`+Infinity`）、`-1.0 / 0.0`（`-Infinity`）、`0.0 / 0.0`（`NaN`）** 作为 `f64` 与 `f32` 特殊常量的机器可读初值，并在 §4.3 完整展开全部 12 个定宽标量的声明；
  3. **拆分 `gc T` 与 `gc(weak) T` 的所有权与析构描述（响应 C.4 Major 1）**：
     * 在 §2.2 覆盖矩阵中将强/弱 GC 引用拆为独立两行：`gc T`（`GcRef<T>`）为 **`SharedValue ∧ NeedsDrop`**（$1P$），而 `gc(weak) T`（`WeakGcRef<T>`）严格对齐 `next/03 §5.1` 标为 **`TrivialCopy ∧ NoDrop`**（固定 $8\text{B}$ `{ entry_idx: u32, gen: u32 }`，复制与销毁均无 RC 义务）；
  4. **补齐类型集约束 `<T: A | B>` 的参数化效果推导规则 `EffectSummary.setCalls`（响应 C.5 Major 2）**：
     * 在 §2.4 新增**规则 5**，并与 `core/04 §5.1` 的 `boundCalls` 同构扩展模块编译产物（`.jnsum`）中的 `EffectSummary`：增加类型集调用依赖 **`setCalls: [(T_j, op)]`**；当以具体候选 $\tau_k \in S_j$ 实例化时精确代入 $\varepsilon_{\text{infer}}(\tau_k :: \text{op})$ 并执行 `E0204_EFFECT_GRANT_VIOLATION` 检查；泛型到泛型转发时重绑定为外层形参依赖继续跨模块传播；
  5. **清理候选特性边界与计数口径（响应 C.6 Minor 1–2）**：
     * 将 `arena []T` 明确标注为 `next/04 附录 B 第 22 项` 待实测评估候选，移出本轮 Stage 2 既定承诺（Stage 2 仅承诺 `arena T` 与 `arena str`）；
     * 将 §2.5 与 §4.2 的 `ConstParamType` 计数口径修正为“**共 12 个允许的离散值类型/别名（8 个定宽整数原语 `i8`..`i64`、`u8`..`u64`，2 个平台字长整数别名 `isize`、`usize`，以及 `bool` 与 `char`）**”。
* **v7（2026-11-01，响应第二轮独立复审 B.1–B.8 全量修订）**：
  1. **用同一套封闭 `@builtin` Schema 机械校验并统一 §2.1、§2.2 与 §4.3 全部 5 份 `.jni` 声明（响应 B.2 Blocker 1）**：
     * 修正 §4.3 中 `AnyError` 为 `@builtin(error_root, ownership = "UniqueMove", drop = "NeedsDrop", layout = "fields")`（100% 对齐 `core/04 §2.3`）；
     * 修正 §4.3 中 `BoundsError { OutOfBounds }`、`CastError { OutOfRange }`、`StrError { InvalidUtf8Boundary, OutOfBounds, DynamicLiteralPoolDisabled }`（100% 对齐 `next/10` 表 2）；
     * 修正 §4.3 中 `Result<T, E>` 变体为小写 `ok(T), err(E)`（对齐 `next/00` 模式关键字）；
     * 清除 §4.3 中全部未登记属性键（`needs_drop = true` 统一为 `drop = "NeedsDrop"`，`@builtin(ret_view, source = ...)` 统一为 `@builtin(builtin_fn, ret_view = "selfIn")`，`protocol_trait` 统一为 `builtin_trait`，`ModeDependent` 统一为 `View`），在 `FnDecl` Schema 中显式登记 `query: "sizeof" | "alignof" | "typeid"`，并在 `marker.jni` 补齐 `UniqueMove`；
  2. **修正 4 处布局模型硬错误（响应 B.3 Blocker 2）**：
     * **`result(T, E)` 联合布局**：显式纳入成功载荷 `T` 与错误类型 `E`（`16B` `{ code: u64, payload: i64 }`，对齐 8B）的双侧尺寸与最大对齐：$\text{align} = \max(\text{alignof}(T), \text{alignof}(E)) = \max(\text{alignof}(T), 8)$，$\text{size} = \text{alignUp}(\text{alignUp}(8, \text{align}) + \max(\text{sizeof}(T), \text{sizeof}(E) - 8), \text{align})$；
     * **`enum` 最小判别式位宽（对齐 `core/01 §5` S1-PATCH-8）**：按变体数 $V$ 选择 `u8`（$V \le 256$）、`u16`（$V \le 65536$）或 `u32` 作为 tag 位宽；无载荷枚举直接取 tag 大小与对齐（使 `Ordering` 自然得出 `1B`，无需特判），并同步修复 `compiler/src/sema/type_id.ts` 中写死 4B tag 的历史偏差；
     * **`heap fn(A) -> B` 修正为 $3P$（64 位 `24B` / 32 位 `12B`）**：对齐 `next/00 §6.3` 的 `{ env, call, drop_fn }`，并同步修正 `type_id.ts`；
     * **`SlotBuf<T>` 消除未定义位域 `cap_and_len`**：头部字段明确定义为 `{ buf: ptr<T>, len: isize, cap: isize }`（$3P$：64 位 `24B` / 32 位 `12B`），其中 `buf` 指向单次分配的连续堆块（前部为 `T[cap]` 槽位数组，尾部对齐紧接 `usize[(cap + 8P - 1) / 8P]` 占用位图），`.len()` 与 `.cap()` 直接读取独立字段 `len` 与 `cap`；
  3. **修复 EBNF 回归与 CTFE 旧语法残留（响应 B.4 Blocker 3）**：
     * `TypeArg` 保留现行错误联合与品牌实参：`TypeArg = TypeExpr , [ "!" , ErrorSpec ] | Brand | ConstArgExpr`；
     * `BaseType` 定长数组长度位从 `"[" , IntLit , "]"` 升级为 `"[" , Expr , "]"`（与 `ArrayHead` 一致，由配对 `[` `]` 自然定界，支持 `[2 + 2]i32`、`[N]T`、`[sizeof<H>()]u8`）；`AttrArg` 扩充为 `[ Ident , "=" ] , ( Literal | Ident )` 以承载键值属性；
     * 从 §4.1 CTFE 规则中彻底删除已废止的 `[e; N]`，统一使用现行 `core/01 §2.1` 的 **`[N]T { fill: e }`**；
  4. **消除 `Vec<T>` Trait 冲突、统一 `SlotPut<T>` 元组变体、补齐类型集字典 witness 协议（响应 B.5 Blocker 4 & B.6 M1–M2 & B.7 Minor）**：
     * 从 §2.2 `Vec<T>` 行移除 `Eq`/`Ord`/`Hash`（严格遵守 `next/01 §1.2` 对 `Vec<T>` / `SlotBuf<T>` 禁止自动合成这三项的铁律）；
     * `SlotPut<T>` 保持现行规范 `surface/03 §3`、`next/10` 表 1 与 `hir/desugar.ts` 的**元组变体 `pub enum SlotPut<T> { Placed(isize), Full(T) }`**，修复 `decl_check.ts` 与 `backend/js/gen.ts` 中残留的记录变体偏差；
     * 明确 `<T: A | B>` 在字典传递模式（`Debug` 默认）下**不改动九元组 `JnTypeDict`、不依赖被调函数体**，而是按签名中的类型集约束 `S` 传递规范化排序候选序号 **`__ts_T: u32`**（$k \in [0, |S|)$），被调函数体内按 `switch (__ts_T)` 精确分派闭集算符与方法，完美兼容 `.jni` / `.jn` 独立编译。
* **v6（2026-11-01，响应首轮独立评审 B1–B4 & M1–M6 + 拍板 `isize`/`usize` 平台透明类型别名与长度自适应）**：引入受控常量泛型 `<T, const N: isize>`；将 `isize`/`usize` 定义为 `@builtin(target_alias)` 平台字长透明别名；确立语义 `TypeCtor` 模型与新诊断码 `E0342`–`E0344`。
* **v5 ~ v1（2026-11-01）**：引入内部指针类型 `ptr<T>`、顶层 `type` 别名与 `<T: A | B>`、`builtin` 全局名字空间独占与 `const` 声明。

---

## 1. 背景与痛点剖析

在 `S1.4c` 与 `S1.5` 落地后，检视现行语法规范（`next/00`）、内建蓝图（`library/builtin/*.jni`）与编译器 [`decl_check.ts`](../../../../../compiler/src/verify/decl_check.ts) 的实现，暴露出以下五项结构性脱节：

### 1.1 痛点一：编译期常量（`const`）与运行期静态存储槽（`static`）语义混同，且 `struct` / `impl` 体内无法声明常量

1. **`static` 混杂了两种截然不同的语义**：
   * 在 [`next/02 §2.1 & §5.2`](../specs/next/02_concurrency_and_fiber.md) 与 [`core/05 §11`](../specs/core/05_storage_classes.md) 中，`static` 的核心职责是**运行期静态存储槽（Static Storage Duration）**：
     * 全局共享同步容器：`static POOL: shared(mutex) ConnPool = new shared(mutex) ...`（运行期经 `OsOnce` 首次访问懒初始化，在进程数据段拥有固定内存地址，内部状态运行期可变）；
     * 域局部存储：`@tls static CACHE: gc Cache = ...`（每个 `JnGcHeapDomain` 持有一份运行期实例，域结束时按初始化逆序析构）；
     * 纤程局部槽描述符：`static KEY: FiberLocal<T> = ...`。
   * 但在 [`next/00 §2.1 & §2.4`](../specs/next/00_syntax_and_control_flow.md) 中，此前曾规定“废除 `const`”，把**纯编译期常量**（如 `MAX: i64 = 1024`，编译期求值折叠、无运行期存储槽）也塞进了 `static`。
2. **`struct` 与 `impl` 体内无常量产生式，规范正文与 EBNF 自相矛盾**：
   * [`next/00 §2.1`](../specs/next/00_syntax_and_control_flow.md) 正文明确提到了“`Limits.MAX` 这类关联常量”，且 [`next/10 §3`](../specs/next/10_builtins_registry.md) 登记了 50 个标量关联常量（`i64.MIN`、`i64.MAX`、`f64.INFINITY` 等）；
   * 然而在 `next/00` 附录 A EBNF 中，`StructDecl` 只允许实例字段 `FieldDecl`（如 `pub port: u16 = 443`），`ImplDecl` 只允许 `FnDecl | AssocTypeBinding | DelegateClause`，**语法上无法在 `struct` 或 `impl` 内声明关联常量**。

### 1.2 痛点二：泛型参数缺乏编译期常量形参（Const Generics），无法完整表达 `Array<T, const N: usize>`

* 在将定长栈数组 `[N]T` 的方法签名与契约纳入 `library/builtin/scalars.jni` 时，若泛型参数列表 `TypeParams` 只有类型形参 `<T>` 而无编译期常量形参 `<T, const N: usize>`，则：
  1. `struct Array<T>` 丢失了长度维度 `N`，无法区分 `[4]i32`（`Array<i32, 4>`）与 `[8]i32`（`Array<i32, 8>`）；
  2. `Array` 的布局算子 `N * sizeof(T)`、后置契约 `ensures result == N.as<i64>()` 以及标量字节序转换（如 `u64.to_le_bytes() -> [8]u8`）均无法在内部泛型类模型中建立形式化绑定。

### 1.3 痛点三：顶层 `type` 类型别名在规范正文被引用但 EBNF 缺失，且泛型缺乏 `<T: i32 | i64>` 类型并集约束

1. **顶层类型别名 `type` 有关键字、有正文引用，但无 EBNF 产生式**：
   * [`next/00 §1.2`](../specs/next/00_syntax_and_control_flow.md) 已将 `type` 列为保留关键字，`§1.7.1` 第 3 条明确写道：“源码写出的类型（**含带参类型别名展开后**）在定义处检查”；
   * 但在 `next/00` 附录 A EBNF 中，`type` 只出现在 `TraitDecl`（`AssocTypeDecl`）与 `ImplDecl`（`AssocTypeBinding`）内部，`TopLevelDecl` 漏掉了顶层类型别名 `TypeAliasDecl`。
2. **泛型参数无法约束到有限具体类型集（如 `<T: i32 | i64>`）**：
   * 现行 `TraitBounds = TypePath , { "+" , TypePath }` 仅支持 Trait 合取，不支持类型并集 `<T: i32 | i64>`；
   * 导致像 [`library/std/math/mod.jni`](../../../../../library/std/math/mod.jni) 这样的数值库无法编写统一的 `pub fn abs<T: i32 | i64 | f64>(x: T) -> T`，只能按具体类型重复手写 `abs_i64`、`min_i64`、`max_i64`。

### 1.4 痛点四：`library/builtin/*.jni` 的 `jenny_decl` 代码块遗漏了绝大多数内建类型、常量与方法

目前 [`compiler/src/sema/builtin_sync.ts`](../../../../../compiler/src/sema/builtin_sync.ts) 在生成 `library/builtin/*.jni` 时，把全量信息放在了顶部的 Markdown 表格里，但底部的 `jenny_decl` 形式化声明块只输出了一小部分名义类型：

| 蓝图文件 | 目前 `jenny_decl` 已声明的内容 | 目前 `jenny_decl` **遗漏**的内容 |
| :--- | :--- | :--- |
| **[`scalars.jni`](../../../../../library/builtin/scalars.jni)** | 仅 `Range<T>`、`RangeInclusive<T>`（2 个结构体 + 4 个方法） | • **`void` 与 `never`**（单元与底类型）及 **14 个标量原语**（`i8`..`i64`, `isize`, `u8`..`u64`, `usize`, `f32`, `f64`, `bool`, `char`）<br>• **50 个标量关联常量**（`MIN`, `MAX`, `BITS`, `EPSILON`, `INFINITY`, `NAN`, `REPLACEMENT_CHAR` 等）<br>• **约 250 个标量内建方法**（`wrapping_*`, `checked_*`, `saturating_*`, `to_le_bytes`, `total_cmp`, `as<U>`, `try_as<U>` 等）<br>• **切片视图 `[]T`**（6 个方法）、**定长数组 `[N]T`**（`Array<T, const N: usize>` 3 个方法）、**可空 `T?`**（`take`）<br>• **类型查询算符**：`sizeof<T>() -> usize`、`alignof<T>() -> usize` |
| **[`string.jni`](../../../../../library/builtin/string.jni)** | 仅 `StrError`、`String`（13 个方法） | • **`str`**（字符串切片视图及 `len`/`slice`/`hash`/`to_string` 等 9 个方法）<br>• **`literal`**（驻留字面量及 `enable_dynamic_pool`/`len`/`hash` 等 5 个关联函数与方法） |
| **[`marker.jni`](../../../../../library/builtin/marker.jni)** | `TrivialCopy`, `SharedValue`, `Send`, `Sync`, `Ordering`, `Eq`, `Ord`, `Hash`, `BoundsError`, `CastError`, `AnyError` | • **`UniqueMove`** 自动标记特征、**`Default`**（`fn default() -> Self`）与 **`Clone`**（`fn clone(self) -> Self`）：编译器 `decl_check.ts` 已使用，但 `next/01 §1.2` 与 `next/10` 缺正式语义规则与登记<br>• **具名 `error` 合成方法基类特征**（`error_code`、`variant_name`、`message` 等 7 个方法）<br>• **`typeid<T>() -> u64`** 与 **`dyn Trait` 的 `dyn_type_id(self) -> u64`** |
| **[`slots.jni`](../../../../../library/builtin/slots.jni)** | `SlotPut<T>`、`SlotBuf<T>` | • **`SlotPut<T>` 编译器伪 AST 与规范漂移**：现行规范 `surface/03 §3`、`next/10` 表 1、`slots.jni` 与 `hir/desugar.ts` 均定义为元组变体 `Placed(isize), Full(T)`，但 `decl_check.ts` 与 `backend/js/gen.ts` 残留了手写的记录变体 `Placed { index }, Full { index, evicted }` |

### 1.5 痛点五：`library/builtin/*.jni` 用非结构化注释记元数据，编译器存在手写伪 AST 与双轨消费入口

* 目前 `library/builtin/*.jni` 中的内建属性写在非结构化的文档注释 `/// [builtin] ...` 里，编译器在 `jenny check` / `jenny run` 时不读取 `library/builtin/*.jni`；
* 在 [`compiler/src/verify/decl_check.ts`](../../../../../compiler/src/verify/decl_check.ts) 的 `buildIndex` 中，编译器手写拼装内建类型的伪 AST 节点（`mkRangeStruct`、`mkBuiltinTrait`、`ordDecl`、`slotPutDecl`），而 `sema/types.ts` 又从 `builtins.gen.ts` 读取另一套签名表，存在两个语义消费入口。

---

## 2. 核心架构：`builtin` 信任边界、封闭 `@builtin` Schema、受控常量泛型与统一 `TypeCtor` 模型

### 2.1 `builtin` 全局名字空间、信任边界与封闭 `@builtin(...)` Schema（响应 M4 & B.2）

1. **`builtin` 独占全局名字空间与重名拦截（`E0317_DUPLICATE_NAME`）**：
   * 所有 `builtin` 声明——包括公开原语与容器（`void`、`never`、`i8`..`char`、`str`、`literal`、`String`、`Vec`、`SlotBuf`、`SlotPut`、`Range`、`RangeInclusive`、`Ordering`、`Eq`、`Ord`、`Hash`、`Default`、`Clone`、`TrivialCopy`、`SharedValue`、`UniqueMove`、`Send`、`Sync`、`AnyError`、`BoundsError`、`CastError`、`StrError`）、标量类型集别名（`SignedInt`、`UnsignedInt`、`Int`、`Float`、`Numeric`）以及内部非公开类型（`ptr`、`Slice`、`Array`、`Nullable`、`Result`、`DynObject`、`HeapBox`、`ErrorValue`、`ChainedError`）——一律驻留**第 0 层全局名字空间（Global Prelude Namespace）**；
   * 用户在任何包或单文件中定义 `struct`、`enum`、`error`、`trait`、`type` 时，严禁与任何 `builtin` 类型名冲突，违者报 **`E0317_DUPLICATE_NAME`**。
2. **编译器内部信任通道（`ownerPkg == "<builtin>"`）与 `@builtin` 禁令（`E0112_UNKNOWN_ATTRIBUTE`）**：
   * **不依赖文件路径字符串判断**：编译器仅在内部预装载内建蓝图（`loadBuiltinModules()`）时向解析器传入受控内部令牌 `allowBuiltinAttr: true` 并标记 `ownerPkg = "<builtin>"`；任何经 CLI、模块加载器或用户在磁盘自建 `library/builtin/*.jni` 传入的源码一律 `allowBuiltinAttr: false`，一旦出现 `@builtin(...)` 立即报 **`E0112_UNKNOWN_ATTRIBUTE`**。
3. **封闭的 `@builtin(...)` 参数 Schema（禁止宽松 `any`，§2.2 与 §4.3 全部示例 100% 机械对齐本表）**：
   在 [`next/09_attributes_registry.md`](../specs/next/09_attributes_registry.md) 中登记 `@builtin`，其参数必须严格匹配以下按声明类别封闭的键值 Schema（未知键或非法枚举值在 `builtin-check` 与解析期直接报错）：

   | 附着节点 | 必填首个位置参数 `kind` | 允许的命名键值参数（封闭枚举） | 示例 |
   | :--- | :--- | :--- | :--- |
   | **`StructDecl` / `EnumDecl`** | `scalar` \| `pointer_primitive` \| `view` \| `literal_str` \| `opaque_struct` \| `builtin_struct` \| `builtin_enum` \| `error_root` \| `type_ctor` \| `ref_ctor` | • `syntax`: `"[N]T"` \| `"[]T"` \| `"T?"` \| `"T ! E"` \| `"dyn Trait"` \| `"heap T"` \| `"gc T"` \| `"gc(weak) T"` \| `"handle T"` \| `"borrow T"` \| `"arena T"` \| `"shared T"` \| `"raw T"`<br>• `ownership`: `"TrivialCopy"` \| `"SharedValue"` \| `"UniqueMove"` \| `"Structural"` \| `"View"`<br>• `drop`: `"NeedsDrop"` \| `"NoDrop"`<br>• `layout`: `"fields"` \| `"scalar(1)"` \| `"scalar(2)"` \| `"scalar(4)"` \| `"scalar(8)"` \| `"array(T, N)"` \| `"nullable(T)"` \| `"result(T, E)"` \| `"enum"` | `@builtin(type_ctor, syntax = "[N]T", ownership = "Structural", layout = "array(T, N)")`<br>`struct Array<T, const N: isize> {}` |
   | **`TraitDecl`** | `marker_trait` \| `builtin_trait` \| `error_base` \| `error_parent_base` | • `auto_derive`: `"true"` \| `"false"` | `@builtin(marker_trait, auto_derive = "true")`<br>`pub trait TrivialCopy {}` |
   | **`ErrorDecl`** | `builtin_error` | • `type_key`: `"builtin.BoundsError"` \| `"builtin.CastError"` \| `"builtin.StrError"` \| `"builtin.ArenaError"` \| `"builtin.HandleError"` | `@builtin(builtin_error, type_key = "builtin.BoundsError")` |
   | **`FnDecl`** | `builtin_fn` \| `type_query` | • `ret_view`: `"selfIn"` \| `"selfPlace"`（仅当 `kind = builtin_fn` 时可选）<br>• `query`: `"sizeof"` \| `"alignof"` \| `"typeid"`（当 `kind = type_query` 时必填） | `@builtin(builtin_fn, ret_view = "selfIn")`<br>`@builtin(type_query, query = "sizeof")` |
   | **`TypeAliasDecl`** | `type_set` \| `target_alias` | • `target_32`: `"i32"` \| `"u32"`（当 `kind = target_alias` 时必填）<br>• `target_64`: `"i64"` \| `"u64"`（当 `kind = target_alias` 时必填） | `@builtin(target_alias, target_32 = "i32", target_64 = "i64")`<br>`pub type isize = i64` |

---

### 2.2 全语言核心 `TypeExpr` × 内建声明 × 方法 × 所有权 × 逻辑布局全覆盖矩阵（响应 B.2, B.3, B.5, C.2, C.4, C.6，并统一 `isize`/`usize` 平台类型别名与长度契约）

> **设计原则（回应评审 B3 & M3 & B.2–B.5 & C.2/C.4/C.6，并拍板 `isize`/`usize` 平台透明类型别名与长度契约）**：
> 1. **声明与签名统一由 `.jni` 承载，核心语义由 `TypeCtor` 分发**：`T?`、`T ! E`、`[N]T`、`[]T`、`heap T`、`dyn Trait` 等在 `.jni` 中声明为非 `pub` 内部泛型类，使方法查找、Trait 实现与契约校验走统一入口；但它们在语义层映射至带明确 `kind` 的 **`TypeCtor` 语义模型**，保留各自专属的空位优化、错误通道、借用 Origin、自动脱壳与构造门禁规则，不强行退化为普通结构体。`void` 与 `never` 作为无方法、无关联常量、无字段的全局保留字原语类型（`next/00 §1.2`），直接在 `next/10` 与语义表（`TypeCtor`: `Void` / `Never`）中登记，**不生成 `StructDecl`**。
> 2. **将 `isize` / `usize` 定义为平台字长条件透明类型别名（12 个定宽标量原语 + 2 个平台透明别名）**：
>    * 在 `library/builtin/scalars.jni` 中，将 `isize` 与 `usize` 正式定义为目标字长条件透明类型别名：
>      ```jenny
>      @builtin(target_alias, target_32 = "i32", target_64 = "i64")
>      pub type isize = i64
>      @builtin(target_alias, target_32 = "u32", target_64 = "u64")
>      pub type usize = u64
>      ```
>    * **五大收益**：① 基础标量原语从 14 个收敛为 **12 个定宽原语**（`i8..i64, u8..u64, f32, f64, bool, char`），无需在 `next/10` 与 `scalars.jni` 中为 `isize`/`usize` 重复声明 6 个常量和 44 个方法（透明继承 `i64`/`u64` 或 32 位下 `i32`/`u32` 的全部常量、方法与 Trait）；② `evalLayout` 的 `scalar(N)` 只剩定宽字节数 `1/2/4/8`，无需 `scalar(P)` 特判；③ 与 `core/01 §1` 同符号无损自动拓宽（`i8 → i16 → i32 → i64`）天然协同，`val n: i64 = xs.len()` 与 `xs[idx_i32]` 在 32 位和 64 位下均 100% 免 `.as<...>()` 合法通过；④ 现有 64 位代码库与测试语料 100% 零破坏兼容。
> 3. **公开 `.len()` / `.cap()` / 下标与容器内部长度字段全语言统一为有符号平台字长 `isize`（32/64 位自适应）**：
>    * 将 [`core/01` `S1-PATCH-1`](../specs/core/01_types.md) 的有符号长度契约统一写作 **`isize`**（64 位下展开为 `i64`，32 位下展开为 `i32`），既保持有符号防空容器下溢（`0 .. xs.len() - 1` 为合法空区间），又使容器物理字段与公开 API 在 32/64 位 ABI 上完全同构。

| 阶段 | 表面类型 / `TypeExpr` 种类 | `builtin/*.jni` 声明与逻辑布局（100% 符合 §2.1 封闭 Schema 与现行规范） | 所有权与视图 (`ownership` / `IsView`) | 布局计算算子 (`layout`) 与字节数 ($P \in \{4, 8\}$) | 挂载方法、Trait 与专属语义规则 |
| :---: | :--- | :--- | :--- | :--- | :--- |
| **Stage 1** | **`void` / `never`**<br>*(单元与底类型，保留字原语)* | *（全局保留关键字类型，无方法/无常量/无字段；仅在 `next/10` 与 `builtins.gen.ts` 语义 `TypeCtor`（`Void` / `Never`）中登记，不生成 `StructDecl`）* | `TrivialCopy`<br>`IsView = false` | 零尺寸原语：调 `sizeof`/`alignof`/`typeid` 静态报 `E0340` | • 无实例方法；`void` 为无返回值函数返回类型，`never` 为发散表达式底类型（可隐式窄化为任意类型） |
| **Stage 1** | **12 个定宽标量原语 + 2 个平台字长别名 (`isize`/`usize`)** | `@builtin(scalar, ownership = "TrivialCopy", layout = "scalar(1/2/4/8)")`<br>`pub struct i64 { pub const MIN: i64 = ... }` 等 12 个定宽原语 +<br>`@builtin(target_alias, target_32 = "i32", target_64 = "i64") pub type isize = i64`<br>`@builtin(target_alias, target_32 = "u32", target_64 = "u64") pub type usize = u64` | `TrivialCopy`<br>`IsView = false` | `scalar(1/2/4/8)`<br>（`isize`/`usize` 按目标平台展开为 `scalar(8)` 或 `scalar(4)`） | • 44 个定宽标量 `pub const` 关联常量 + ~206 个算术/位/字节序/转型方法（`isize`/`usize` 透明复用目标类型全部常量与方法）<br>• `Eq`/`Ord`/`Hash`（`f32`/`f64` 除外）+ `Default` + `Clone` |
| **Stage 1** | **内部指针类型 `ptr<T>`**<br>*(非 `pub`，仅限内建)* | `@builtin(pointer_primitive, ownership = "TrivialCopy", layout = "fields")`<br>`struct ptr<T> { val: usize }`<br>*(于 `scalars.jni`)* | `TrivialCopy`<br>`IsView = false` | `fields`：唯一字段 `val: usize`（$1P$：64位 $8\text{B}$ / 32位 $4\text{B}$，不递归求值 `T`） | • 仅供内建类型描述指针槽位尺寸与 C99 `T*` 降级映射；用户代码不可见，不可解引用 |
| **Stage 1** | **`[]T`**<br>*(切片视图，`TypeSlice`)* | `@builtin(type_ctor, syntax = "[]T", ownership = "View", layout = "fields")`<br>`struct Slice<T> { data: ptr<T>, len_and_tag: usize }`<br>*(于 `scalars.jni`，对齐 `core/01 §2`：`len:(8P-2)bit + tag:2bit`)* | `TrivialCopy` (描述符)<br>**`IsView = true`** | `fields`：$2P$（64位 $16\text{B}$ / 32位 $8\text{B}$），对齐 $1P$ | • 公开方法：`len(self) -> isize`、`is_empty`、`slice(self, start: isize, len: isize)`（`@builtin(builtin_fn, ret_view = "selfIn")`）、`get(self, i: isize)`、`get_opt(self, i: isize)`、`to_string` + `@operator("[]")`<br>• Trait（条件按 `T` 合成）：`Eq`, `Ord`, `Hash` |
| **Stage 1** | **`[N]T`**<br>*(定长数组，`TypeArray`)* | `@builtin(type_ctor, syntax = "[N]T", ownership = "Structural", layout = "array(T, N)")`<br>`struct Array<T, const N: isize> {}`<br>*(于 `scalars.jni`，带受控常量泛型形参 `const N: isize`)* | `Structural(T)`<br>`IsView = IsView(T)` | `array(T, N)`：<br>`size = N * sizeof(T)`<br>`align = alignof(T)` | • 公开方法：`len(self) -> isize`（`ensures result == N`）、`get(self, i: isize)`、`get_opt(self, i: isize)` + `@operator("[]")`<br>• Trait（条件按 `T` 合成）：`Eq`, `Ord`, `Hash`, `Default`（当 `T: Default`）, `Clone`（当 `T: Clone`）<br>• 允许 `[N]T { e1..eN }` 与 `[N]T { fill: v }` 构造 |
| **Stage 1** | **`T?`** / **`heap? T`**<br>*(可空类型，`TypeNullable`)* | `@builtin(type_ctor, syntax = "T?", ownership = "Structural", layout = "nullable(T)")`<br>`struct Nullable<T> {}`<br>*(于 `scalars.jni`)* | `Structural(T)`<br>`IsView = IsView(T)` | `nullable(T)`：按 `core/01 §6` 四档空位优化（引用/函数同宽 $1P/2P/3P$，值类型加判别位对齐） | • 公开方法：`take(mut self) -> T?`<br>• Trait：`Eq`, `Ord`, `Hash`, `Default`（默认为 `null`）, `Clone`<br>• 专属窄化、`null`/`some(v)` 匹配与 `heap? T` 原地置空特权 |
| **Stage 1** | **`T ! E`**<br>*(结果联合，`TypeResult`)* | `@builtin(type_ctor, syntax = "T ! E", ownership = "Structural", layout = "result(T, E)")`<br>`enum Result<T, E> { ok(T), err(E) }`<br>*(于 `marker.jni`)* | `Structural(T, E)`<br>`IsView = IsView(T)` | `result(T, E)`：含 `T` 与 `E`（`16B`，align `8B`）联合布局：`align = max(alignof(T), alignof(E))`，`size = alignUp(alignUp(8, align) + max(sizeof(T), sizeof(E) - 8), align)` | • 变体 `ok(T)` / `err(E)` 供模式匹配与 `?` / `catch` 解包<br>• 仅限函数返回位、类型实参位与局部绑定类型标注位 |
| **Stage 1** | **`a..b` / `a..=b`**<br>*(区间类型)* | `@builtin(builtin_struct, ownership = "Structural", layout = "fields")`<br>`pub struct Range<T> { pub start: T, pub end: T }`<br>`pub struct RangeInclusive<T> { pub start: T, pub end: T }` | `Structural(T)`<br>`IsView = IsView(T)` | `fields`：$2 \times \text{sizeof}(T)$，对齐 `alignof(T)` | • 方法（`T: Ord`）：`is_empty`, `contains`<br>• Trait：`Eq`, `Hash`, `Clone`（不实现 `Ord`，`next/01 §1.2`）<br>• 区间表达式与 `for` 迭代要求端点 `T: Ord`（`E0515`） |
| **Stage 1** | **`dyn Trait` / `mut dyn Trait`**<br>*(特征擦除对象，`TypeDyn`)* | `@builtin(type_ctor, syntax = "dyn Trait", ownership = "View", layout = "fields")`<br>`struct DynObject<Trait> { data: ptr<u8>, vtable: ptr<u8> }`<br>*(于 `marker.jni`)* | 栈借用态 `IsView = true`<br>（`heap dyn` 为 `UniqueMove`） | `fields`：受包裹时为 $2P$（64位 $16\text{B}$ / 32位 $8\text{B}$）；裸 `dyn Trait` 调 `sizeof` 报 `E0340` | • 方法：`dyn_type_id(self) -> u64`（读 `vtable` 槽 0）<br>• 擦除构造处检查具体类型已实现 `Trait`（`E0512`） |
| **Stage 1** | **`heap T`**<br>*(独占堆盒，`TypeRef`)* | `@builtin(ref_ctor, syntax = "heap T", ownership = "UniqueMove", drop = "NeedsDrop", layout = "fields")`<br>`struct HeapBox<T> { ptr: ptr<T> }`<br>*(于 `scalars.jni`)* | `UniqueMove ∧ NeedsDrop`<br>`IsView = false` | `fields`：包裹定长 `T` 时 $1P$（$8\text{B}/4\text{B}$）；`heap dyn` 为 $2P$（$16\text{B}/8\text{B}$）；**`heap fn` 为 $3P$（$24\text{B}/12\text{B}$，`{ env, call, drop_fn }`，对齐 `next/00 §6.3`）** | • 遵循 `core/02 §2.5` 一层自动脱壳转发字段与方法<br>• `new heap` 分配；`impl<T: Send> Send`、`impl<T: Sync> Sync`；不自动合成 `Eq`/`Ord`/`Hash` |
| **Stage 1** | **`String` / `str` / `literal`**<br>*(字符串三族)* | `pub struct String { data: ptr<u8>, len_and_tag: usize }`<br>`pub struct str { data: ptr<u8>, len_and_tag: usize }`<br>`pub struct literal { data: ptr<u8>, len_and_tag: usize }`<br>*(于 `string.jni`，对齐 `core/01 §3`：`len:(8P-2)bit + tag:2bit`)* | • `String`: `SharedValue ∧ NeedsDrop`<br>• `str`: `View` (`IsView = true`)<br>• `literal`: `TrivialCopy` | `fields`：三者均为 $2P$（64位 $16\text{B}$ / 32位 $8\text{B}$），对齐 $1P$ | • 公开长度 `len(self) -> isize` 及各自内建方法 + `@operator("+")`、`@operator("[]")`<br>• 子类型退化链 `literal <: String <: str`<br>• `Eq`, `Ord`, `Hash`, `Default`（空串 `""`）, `Clone` |
| **Stage 1** | **`Vec<T>`**<br>*(动态连续数组)* | `@builtin(opaque_struct, ownership = "UniqueMove", drop = "NeedsDrop", layout = "fields")`<br>`pub struct Vec<T> { data: ptr<T>, len: isize, cap: isize }`<br>*(于 `vec.jni`)* | `UniqueMove ∧ NeedsDrop`<br>`IsView = IsView(T)` | `fields`：$3P$（64位 $24\text{B}$ / 32位 $12\text{B}$），对齐 $1P$ | • 公开方法：`new`, `with_capacity(cap: isize)`, `push`, `pop`, `len(self) -> isize`, `cap(self) -> isize` 等 16 个方法 + `@operator("[]")`<br>• Trait：仅 **`Default`（`Vec.new()`）与 `Clone`（当 `T: Clone`）**；**遵循 `next/01 §1.2` 严禁自动合成 `Eq`/`Ord`/`Hash`（传入 `<T: Eq>` 报 `E0515`）** |
| **Stage 1** | **`SlotBuf<T>` & `SlotPut<T>`**<br>*(固定容量槽位缓冲)* | `pub struct SlotBuf<T> { buf: ptr<T>, len: isize, cap: isize }`<br>`pub enum SlotPut<T> { Placed(isize), Full(T) }`<br>*(于 `slots.jni`，100% 对齐 `surface/03 §3` 与 `next/10`)* | • `SlotBuf`: `UniqueMove ∧ NeedsDrop`<br>• `SlotPut`: `Structural(T)` | • `SlotBuf`: `fields` $3P$（64位 $24\text{B}$ / 32位 $12\text{B}$；`buf` 指向单块连续堆内存：`T[cap]` 槽位 + 尾置对齐占用位图，`len`/`cap` 为独立 `isize` 字段）<br>• `SlotPut`: `enum` 标签联合 | • `SlotBuf` 方法：`new(cap: isize)`, `put`, `take(mut self, i: isize)`, `is_occupied(self, i: isize)`, `len(self) -> isize`, `cap(self) -> isize`<br>• `SlotPut<T>` 保持规范元组变体 `Placed(isize)` / `Full(T)`（修复 `decl_check.ts` 历史偏差） |
| **Stage 1** | **`Ordering` & 内建错误**<br>(`BoundsError`, `CastError`, `StrError`) | `pub enum Ordering { Less, Equal, Greater }`<br>`pub error BoundsError { OutOfBounds }`、`pub error CastError { OutOfRange }`、`pub error StrError { ... }`<br>*(于 `marker.jni` / `string.jni`，对齐 `next/10` 表 2)* | `TrivialCopy`<br>`IsView = false` | • `Ordering`: `enum`（3 变体无载荷 $\implies$ `u8` tag = `1B`）<br>• 具名 `error`: `16B` 错误值 ABI | • `Ordering` 实现 `Eq`, `Ord`, `Hash`<br>• 全体具名 `error` 自动挂载 `ErrorValue`（含 `parent` 时挂载 `ChainedError`） |
| **Stage 1** | **`AnyError`**<br>*(万用错误擦除根，`core/04 §2`)* | `@builtin(error_root, ownership = "UniqueMove", drop = "NeedsDrop", layout = "fields")`<br>`pub struct AnyError { code: u64, payload: i64 }`<br>*(于 `marker.jni`，严格对齐 `core/04 §2.1–§2.3`)* | `UniqueMove ∧ NeedsDrop`<br>`IsView = false` | `fields`：`16B`（`code: u64` + `payload: i64`，可存 Tier-1 标量或 `heap ErrorNode` 句柄） | • 方法：`error_code(self) -> i64`, `message(self) -> String`, `format(self) -> String` |
| **Stage 1** | **五大自动标记特征与基础 Trait** | `TrivialCopy`, `SharedValue`, `UniqueMove`, `Send`, `Sync`<br>`Eq`, `Ord`, `Hash`, `Default`, `Clone`<br>*(于 `marker.jni`)* | `—` | `—` | • 前五者由编译器按结构自动派生，用户手写 `impl` 报 `E0513_ORPHAN_IMPL`<br>• `Default` 与 `Clone` 语义规则见 §2.6 |
| **Stage 1** | **`(T0, T1, ...)` & `fn(A) -> B`**<br>*(变长元数结构类型)* | *元组关联内建 `Tuple<...T>`（见 [`P-29`](../../../specs/proposal/variadic_type_params_and_tuple_declaration_proposal.md)）；`Fn` 保持语义 `TypeCtor`* | • `Tuple`: `Structural`<br>• `Fn`: 栈闭包 `IsView = true` | • `Tuple`: 元素对齐累加<br>• `Fn`: 栈轨 `fn` / 托管轨 `gc fn` 为 `{ env, call }` $2P$（$16\text{B}/8\text{B}$）；**独占堆轨 `heap fn` 为 `{ env, call, drop_fn }` $3P$（$24\text{B}/12\text{B}$，`next/00 §6.3`）** | • 元组：`.p0`/`.p1` 字段投影（见 `P-29`），按元素自动合成 `Eq`/`Ord`/`Hash`/`Default`/`Clone` |
| **Stage 2** | **`gc T`**<br>*(托管堆强引用，`next/03 §2.2`)* | `@builtin(ref_ctor, syntax = "gc T", ownership = "SharedValue", drop = "NeedsDrop", layout = "fields")`<br>`struct GcRef<T> { ptr: ptr<T> }` *($1P$)* | **`SharedValue ∧ NeedsDrop`**<br>`!Send ∧ !Sync` | `fields`：$1P$（64位 $8\text{B}$ / 32位 $4\text{B}$） | • 方法：`weak(self) -> gc(weak) T` + `Clone`（递增引用计数） |
| **Stage 2** | **`gc(weak) T`**<br>*(托管堆弱引用，`next/03 §5.1`)* | `@builtin(ref_ctor, syntax = "gc(weak) T", ownership = "TrivialCopy", drop = "NoDrop", layout = "fields")`<br>`struct WeakGcRef<T> { entry_idx: u32, gen: u32 }` *($8\text{B}$)* | **`TrivialCopy ∧ NoDrop`**<br>*(按 `next/03 §5.1` 复制与销毁均无 RC 义务)*<br>`!Send ∧ !Sync` | `fields`：固定 $8\text{B}$（对齐 $4\text{B}$，代际表槽索引） | • 方法：`upgrade(self) -> gc? T` |
| **Stage 2** | **`handle T` / `borrow T` / `borrow(mut) T`**<br>*(代际句柄表，`next/05`)* | `struct HandleRef<T> { index: u32, gen: u32 }` *($8\text{B}$)*<br>`struct BorrowGuard<T> { ptr: ptr<T>, slot_state: ptr<u32> }` *($2P$)* | • `HandleRef`: `TrivialCopy`<br>• `BorrowGuard`: `TreeOnly ∧ IsView` | `fields`：`HandleRef` 为 $8\text{B}$，`BorrowGuard` 为 $2P$ | • `HandleRef<T>`：`get`, `get_mut`, `invalidate`, `is_alive` |
| **Stage 2** | **`arena T` / `arena('a) T` / `arena str`**<br>*(区域内存引用，`next/04` M-S2)* | `struct ArenaRef<T> { idx: u32, gen: u32, obj: ptr<T> }` *($16\text{B}/12\text{B}$，对齐 `next/04` M-S2)*<br>*(注：`arena str` / `arena('a) str` 为 $24\text{B}/16\text{B}$ `{ idx, gen, data, len_and_tag }`；`arena []T` 仍属 `next/04 附录 B #22` 待实测评估候选，不列入本表既定范围)* | `TrivialCopy`<br>`!Send ∧ !Sync` | `fields`：品牌与非品牌全语境统一（64位 $16\text{B}$，`arena str` $24\text{B}$），**不折叠为单指针** | • 自动脱壳转发至只读 `T`；分配走 `BumpArena` 方法 |
| **Stage 3** | **`shared(mode) T` & `Fiber<R>` & `FiberLocal<T>` & `ThreadLocal<T>`**<br>*(并发、纤程、同步与局部存储键描述符，`next/02`)* | `struct SharedMutex<T> { ctrl: ptr<u8> }` 等 *($1P$)*<br>`pub struct Fiber<R> { frame: ptr<u8> }` *($1P$)*<br>`pub struct FiberLocal<T> { key: u32 }` *($4\text{B}$)*<br>`pub struct ThreadLocal<T> { key: u32 }` *($4\text{B}$)* | • `Shared*`: `SharedValue ∧ Send ∧ Sync`<br>• `Fiber`: `UniqueMove ∧ NeedsDrop`<br>• `FiberLocal` / `ThreadLocal`: `TrivialCopy ∧ Send ∧ Sync` *(编译期键描述符，非槽位本身)* | `fields`：$1P$（`FiberLocal` 与 `ThreadLocal` 键描述符均为固定 $4\text{B}$，对齐 $4\text{B}$） | • `SharedMutex.with_lock` 等：临界区闭包内禁止 `.await`（报 **`E0705_LOCK_ACROSS_AWAIT`**）<br>• 三类局部存储正交区分（`next/02 §5.2 & §7.2`）：`FiberLocal<T>` 为每纤程控制块槽位键描述符；`ThreadLocal<T>` 为每 OS 线程槽位键描述符（`define`/`read`/`write`，**要求 `¬DomainBound(T)`，含 `gc`/`gc(weak)`/`handle`/`arena` 等域绑定类型报 `E0713_DOMAIN_BOUND_IN_THREAD_LOCAL`**，且在 `WorkStealing`/`StrandSerial` 中借用跨 `.await` 报 **`E0706_TLS_BORROW_ACROSS_AWAIT`**）；`@tls static` 为每 `JnGcHeapDomain` 域局部实例槽（允许持有 `gc T`）<br>• Continuation：`CompletionSender<T, E>` & `CompletionFuture<T, E>` |
| **Stage 4** | **`raw T` / `raw(mut) T`**<br>*(外源 FFI 指针，`next/06`)* | `struct RawPtr<T> { addr: ptr<T> }` *($1P$)* | `TrivialCopy` | `fields`：$1P$ | • 仅限 `uncheck(ffi)` 块内解引用，受 `FfiSafe(T)`（`E0601`）门禁保护 |

---

### 2.3 控制流、迭代、协程 Continuation 与高阶语法糖分流表

| 语法机制 | 是否对应内建泛型类 / Trait？ | 底层真实形态与设计依据（严格对齐 `core/02`、`next/00`、`next/02`） |
| :--- | :---: | :--- |
| **1. `for x in c` 与 `for own x in own c`**<br>*(容器迭代)* | **对应内建 `iter fn` 协议（P-23），不生成运行期 `Iterator<'a, T>` 对象** | • **为何不生成 `Iterator<'a, T>` 结构体**：避免引入生命周期参数 `<'a>` 与视图结构体（`AGENTS.md §3.2`）；<br>• **迭代能力由 `next/10` 表 4 形态列 `iter` 条目唯一登记**（P-23 §2.2）：`[]T`/`[N]T`/`Vec<T>` 登记 `iterate` 与 `enumerate`；`Range<T>`/`RangeInclusive<T>`/`String`/`str`/`literal` 仅登记 `iterate`；裸 `SlotBuf<T>` 无 `iter` 条目、不支持 `for` 遍历（`gc` 槽位索引脱糖只属 `next/03 §8.4`）；由编译器在循环处原位展开并施加 `core/02 §4.4` 迭代期容器结构冻结。 |
| **2. `iter fn` / `yield`**<br>*(生成器，`next/00 §7`)* | **无内部类（纯编译期 AST 原位内联展开）** | • [`next/00 §7.2`](../specs/next/00_syntax_and_control_flow.md) 锁死：**“`iter fn` 调用是原位展开的语法构造，不是值、无类型”**，100% 保证跨 `yield` 存活的 `NeedsDrop` 局部变量严格遵循词法 LIFO 析构序。 |
| **3. `async fn` 与 `.await`**<br>*(异步协程帧，`next/02 §1` & `core/05 §3`)* | **有！对应一等内建泛型类 `Fiber<R>`** | • 调用 `async fn foo() -> T ! E` 返回一等内建泛型类 **`pub struct Fiber<R> {}`**（其中 `R` 为 `T ! E`，`UniqueMove ∧ NeedsDrop`，持有独立分配且地址恒定的 `<foo>_Frame` 指针）；`.await` 即驱动其状态机步进 `__step`。 |
| **4. Continuation（跨纤程/异步回调恢复契约，`next/02 §3`）** | **有！对应一等线性泛型类对 `CompletionSender<T, E>` & `CompletionFuture<T, E>`** | • [`next/02 §3`](../specs/next/02_concurrency_and_fiber.md) 将 Continuation 具象化为一对**线性（`UniqueMove ∧ NeedsDrop`）泛型类**：写端 Continuation **`CompletionSender<T, E>`**（`complete_ok(own self, ...)` / `complete_err(own self, ...)`，静态防二次恢复，未调用即 `drop` 自动投递 `BrokenPromise` 防死锁）与读端 **`CompletionFuture<T, E>`**。 |
| **5. 闭包字面量 `fn[...](A) -> B`**<br>*(三轨闭包，`next/00 §6`)* | **编译器合成匿名环境 `struct` + 擦除为函数接口类型 `fn(A) -> B`** | • 编译器在定义点合成匿名环境结构体 `<Closure_i>_Env` 并擦除为 16B `{ env, call }`（栈轨 `fn` / 托管轨 `gc fn`）或 24B `{ env, call, drop_fn }`（独占堆轨 `heap fn`）。 |
| **6. `?` / `??` / `catch` / `\|>`**<br>*(传播、合并与管道算符)* | **纯表达式级语法脱糖（复用 `Nullable<T>` 与 `Result<T, E>`）** | • 在 HIR `desugar.ts` 中直接脱糖为针对 `Nullable<T>`（`T?`）与 `Result<T, E>`（`T ! E`）的分支/解包指令；`a \|> f(b)` 直接脱糖为 `f(a, b)`。 |

---

### 2.4 顶层类型别名 `type` 与泛型类型并集约束 `<T: i32 | i64>` 的闭合语义（修复 B4, B.6 M2 & C.5 Major 2）

将 **顶层 `type` 类型别名** 与 **泛型类型并集约束 `<T: A | B>`** 结合，能以极简语法同时解决“长类型缩写”与“数值泛型约束”两大需求：

1. **用法一：普通类型别名与平台字长透明别名（`isize` / `usize`，可用于任何类型位置）**
   ```jenny
   // 在 library/builtin/scalars.jni 中将 isize / usize 定义为平台字长条件透明别名：
   @builtin(target_alias, target_32 = "i32", target_64 = "i64")
   pub type isize = i64

   @builtin(target_alias, target_32 = "u32", target_64 = "u64")
   pub type usize = u64

   // 用户代码中定义透明类型别名：
   pub type UserId = i64
   pub type ByteSlice = []u8
   pub type Pair<K, V> = (K, V)
   ```
2. **用法二：泛型形参上的直接类型并集约束（Inline Type-Set Union Bound）**
   ```jenny
   pub fn clamp<T: i32 | i64 | f64>(x: T, lo: T, hi: T) -> T {
       if x < lo { return lo }
       if x > hi { return hi }
       return x
   }
   ```
3. **用法三：在 `scalars.jni`（及用户包）中用 `type` 定义可复用的“类型集别名（Type-Set Alias）”**
   ```jenny
   // 在 library/builtin/scalars.jni 中预置内建标量类型集别名（全局免 import，isize/usize 展开后天然属于其中）：
   pub type SignedInt   = i8 | i16 | i32 | i64
   pub type UnsignedInt = u8 | u16 | u32 | u64
   pub type Int         = SignedInt | UnsignedInt
   pub type Float       = f32 | f64
   pub type Numeric     = Int | Float

   // 在 std.math 或用户泛型函数中直接引用：
   pub fn abs<T: SignedInt | Float>(x: T) -> T {
       return if x < 0 { -x } else { x }
   }
   ```
4. **闭合语义规则（彻底消除 B4、B.6 M2 与 C.5 Major 2 的全部二义性）**：
   * **规则 1（按展开后的语义类别递归分类，支持模块内任意前向引用）**：
     * `type` 别名究竟是 **`ValueTypeAlias`（普通透明类型别名）** 还是 **`TypeSetAlias`（类型集别名）**，**绝不只看当前行表面是否含 `|`**，而是由编译器在声明收集后按依赖有向图（DAG）递归展开右侧判定：
       * 若右侧包含 `|`，或右侧引用的单一名称展开后为 `TypeSetAlias`（例如 `type MyInt = SignedInt`），则该别名递归归类为 **`TypeSetAlias`**；
       * 仅当右侧为单一 `TypeExpr` 且递归展开后不含任何 `TypeSetAlias` 时，才归类为 **`ValueTypeAlias`**。
     * **前向引用与循环检测（专用诊断码 `E0342`）**：顶层 `type` 与 `const` 支持模块内任意顺序的前向引用；编译器在展开前执行 Tarjan/DFS 强连通分量环检测，一旦发现直接或间接自引用环（如 `type A = B; type B = A`、`type Loop<T> = Loop<[]T>`、`type S1 = S2 | i32; type S2 = S1` 或 `const C1: i64 = C2 + 1; const C2: i64 = C1`），立即报专用诊断码 **`E0342_CYCLIC_TYPE_OR_CONST`**（在 `next/08` 新增登记，严禁混用 `E0311` 或 `E0317`）。
   * **规则 2（出现位置门禁：禁止出现在值类型位置，专用诊断码 `E0343`）**：
     * 含 `|` 的内联类型并集或归类为 `TypeSetAlias` 的名字（如 `SignedInt`、`MyInt`）**只允许出现在泛型类型形参的约束位置 `<T: ...>` 以及另一个 `type` 声明的右侧**；
     * 若将其写在变量绑定、函数参数/返回值、结构体字段、枚举载荷或类型实参等值类型位置（如 `val x: i32 | i64 = 1` 或 `fn f(x: MyInt)`），静态报专用诊断码 **`E0343_TYPE_SET_IN_VALUE_POSITION`**（提示改用泛型 `<T: MyInt>(x: T)` 或具名代数枚举 `enum`）。
   * **规则 3（候选集规范化、定义处 100% 精确一致性检查与实例化规则）**：
     * **候选集展开、去重与规范化排序**：将 `<T: ...>` 中的所有类型集别名完全展开为扁平具体类型集合 $S$，按 `(PkgModKey, CanonicalTypeKey)` 字典序去重排序为确定性有限序列 $S = [\tau_0, \tau_1, \dots, \tau_{n-1}]$（如 `i32 | i32` 合并为 `[i32]`）；若通过 `+` 交集组合（如 `<T: SignedInt + UnsignedInt>`）导致候选集 $S = \varnothing$，在泛型声明处直接报 **`E0515_TRAIT_BOUND_UNSATISFIED`**。
     * **所有权交集判定**：若 $\forall \tau_i \in S$ 均满足 `TrivialCopy`，则 `T` 在函数体内视为 `TrivialCopy`；若均满足 `SharedValue` 则视为 `SharedValue`；否则按最严格的 `UniqueMove` 检查。
     * **算符、方法、关联类型与错误通道的精确一致性（不做隐式子类型退化）**：函数体内对 `T` 执行的算符（`+`, `-`, `<` 等）、字面量绑定（如 `0`）、方法调用或关联类型投影，必须对每个候选 $\tau_i \in S$ 均合法，且将结果类型中的 $\tau_i$ 逆向还原为形参 `T` 后，所有候选得出的**规范化返回类型与错误通道 `! E` 必须 100% 精确相等**（严禁对返回类型做 `literal <: String <: str` 隐式公共超类型退化）。
   * **规则 4（与 `next/01 §3.2–§3.3` 九元组 `JnTypeDict` + 约束见证 ABI 完全对接，兼容 `.jni`/`.jn` 独立编译，响应 B.6 M2）**：
     * **不修改 `JnTypeDict` 九元组布局，也不要求调用点读取被调函数的 `.jn` 函数体**：
       * **在单态化模式（`--release`）下**：按具体实参 $\tau_k \in S$ 特化生成机器码/C99 函数；
       * **在字典传递模式（`Debug` 默认 & `@dynamic`）下**：
         1. **签名唯一决定的候选序号见证参数（`__ts_<Param>: u32`）**：对于每个带有类型集约束 $S_j = [\tau_0, \dots, \tau_{n-1}]$ 的泛型类型形参 `T_j`，其排序后的候选序列 $S_j$ **100% 由 `.jni` 函数签名中的约束表达式唯一决定（与 `.jn` 函数体内部实际调用了哪些算符/方法完全无关）**。在字典传递 ABI 中，除为 `T_j` 传入标准九元组 `const JnTypeDict* __td_Tj`（及任何普通 Trait 约束的 `const JnWitnessDict*`）外，为该类型集约束传入一个编译期确定的候选序号见证参数 **`uint32_t __ts_Tj`（取值 $k \in [0, |S_j|)$，即实参 $\tau_k$ 在规范化排序序列 $S_j$ 中的唯一下标）**；
         2. **被调函数体内的闭集分派（Multi-Param & Overload Safe）**：在泛型函数 `.jn` 实现体内，任何针对 `T_j` 的闭集操作（算符 `+`/`<`、字面量 `0` 转换、固有方法 `x.m(...)`、关联常量 `T_j.MIN`）直接编译为以 `__ts_Tj` 为索引的 $O(1)$ 穷尽跳转表 `switch (__ts_Tj) { case 0: /* 按 τ₀ 分派 */; ... case n-1: /* 按 τ_{n-1} 分派 */; }`。由于每个类型形参 `T_1, T_2, ...` 拥有各自独立的 `__ts_T1`, `__ts_T2` 序号参数，多类型形参、同名方法或带参调用均按各自的 `__ts_Tj` 正交分派，零键名冲突，且对 `str` / `[]T` 等视图类型（`JnTypeDict.type_id == 0`）同样 100% 适用；
         3. **泛型到泛型的子集转发（Subset-to-Superset Forwarding）**：若泛型函数 `g<U: S_sub>` 调用 `f<T: S_super>(x)`（其中 $S_{\text{sub}} \subseteq S_{\text{super}}$），由于调用点编译期同时已知 $S_{\text{sub}}$ 与 $S_{\text{super}}$ 的规范化排序序列，编译器直接生成静态只读序号映射表 `static const uint32_t __map[|S_sub|]` 并传入 `__map[__ts_U]`。
   * **规则 5（类型集约束的参数化效果推导 `EffectSummary.setCalls` 与跨模块传播，对齐 `core/04 §5.1`，响应 C.5 Major 2）**：
     * **问题背景**：在 `fn use<T: A | B>(x: T) { x.log() }` 中，不同候选类型上的同名方法/算符可能具有不同的能力集（例如 `A.log()` 为纯函数 `{}`，而 `B.log()` 触及 `{IO}`）。仅靠运行期 `__ts_T` 分派不能替代编译期 `E0204_EFFECT_GRANT_VIOLATION` 能力边界门禁。
     * **与 `core/04 §5.1` `boundCalls` 同构的参数化效果摘要 `setCalls`**：
       1. **定义处记录参数化依赖 `setCalls: [(T_j, op)]`**：当泛型函数 `f<T_j: S_j>` 体内对类型为 `T_j` 的接收者调用闭集操作 `op`（实例方法 `m`、关联函数 `T_j.g` 或重载运算符 `@operator`）时，推导器不在 `f` 的固定效果集 `directEffects` 中粗粒度并入全部候选的效果，而是在 `f` 的 `EffectSummary`（随模块编译产物 `.jnsum` 跨模块持久化，不进 `.jni` 签名）中记录参数化依赖项 **`setCalls: [(T_j, op)]`**（`f` 自身的 `directEffects` 仍照常接受定义包 `[package] allow_effects` 校验）；
       2. **具体类型实例化时的精确效果代入（Call-Site Exact Substitution）**：当调用方以具体候选类型 $\tau_k \in S_j$ 调用 `f<\tau_k>(...)` 时，效果推导器遍历 `f.EffectSummary.setCalls` 中绑定于 `T_j` 的每个 `(T_j, op)`，**精确代入该具体候选实现 $\tau_k :: \text{op}$ 的真实推导效果集 $\varepsilon_{\text{infer}}(\tau_k :: \text{op})$** 并并入调用方函数的推导集，执行调用方包的 `[package] allow_effects` 与依赖边 `[dependencies].allow_effects` 双重门禁检查（`E0204_EFFECT_GRANT_VIOLATION`）。因此，在 `allow_effects = []` 的纯包中调用 `use<A>(a)` 推导集为 `{}` **合法放行**；调用 `use<B>(b)` 推导集为 `{IO}` **精确报错 `E0204_EFFECT_GRANT_VIOLATION`**；
       3. **泛型到泛型转发时的依赖链无损传播（Generic-to-Generic Forwarding）**：当外层泛型函数 `g<U: S_{\text{sub}}>(y: U)`（其中 $S_{\text{sub}} \subseteq S_j$）在函数体内调用 `f<U>(y)` 时，定义处尚无法确定具体候选，推导器将内层 `f.EffectSummary.setCalls` 中的 `(T_j, op)` 重绑定为外层形参依赖 **`(U, op)`** 并并入 `g.EffectSummary.setCalls`，随 `.jnsum` 编译产物继续向更上层调用方跨模块传播。
   * **规则 6（`iter fn` 二元负载的语法判别受控例外，P-23 §2.3 第 3 条）**：`iter fn` 返回位置的负载元数按**展开前语法形态**判别——声明返回写顶层元组 `-> (A, B)` 者为二元负载（`for i, x in c.enumerate()` 双绑定解构）；写 `-> Pair` 之类指向元组类型的顶层 `type` 别名者按**一元**处理（别名不在语法判别范围内展开）。此例外保证负载配对检查与别名透明化互不干扰。

---

### 2.5 受控常量泛型参数（Controlled Const Generics `<T, const N: IntType>`）与 `Array<T, const N: isize>`（修复 B2 & C.6 Minor 2）

评审 B2 指出：若要将 `[N]T` 在语义层统一表示为 `Array<T, N>`，且让 `Array` 的方法（`.len()` / `.get()` / `.get_opt()`）与固定长度类型别名（如 `pub type Mat4<T> = [4][4]T` 或 `pub struct RingBuf<T, const CAP: isize>`）获得正式声明模型，泛型参数列表就必须支持**受控编译期常量形参（Controlled Const Generics）**。

既然本提案已正式引入 `const` 关键字，并将长度/容量/下标统一为 `isize`，只需在泛型形参 `TypeParam` 与实参 `TypeArg` 上做最小正交扩展，即可用 `const N: isize` 一举闭环 `Array<T, const N: isize>`（且 `len(self) -> isize` 直接 `ensures result == N`，无需任何 `.as<...>()` 转型）：

1. **语法形式（复用 `const` 关键字，零新增关键字）**：
   * **泛型常量形参声明（`ConstGenericParam`）**：在 `<...>` 中书写 `const IDENT: ConstParamType`，例如：
     ```jenny
     @builtin(type_ctor, syntax = "[N]T", ownership = "Structural", layout = "array(T, N)")
     struct Array<T, const N: isize> {}

     impl<T, const N: isize> Array<T, N> {
       pub fn len(self) -> isize
         ensures result == N
       pub fn get(self, i: isize) -> T ! BoundsError
       pub fn get_opt(self, i: isize) -> T?
     }
     ```
   * **同时向标准库与用户代码开放受控定长泛型**：用户与标准库同样可以定义编译期定长泛型结构或别名：
     ```jenny
     pub type Bytes32 = [32]u8
     pub struct SmallVec<T, const INLINE_CAP: isize> {
         buf: [INLINE_CAP]T,
         len: isize,
     }
     ```
2. **受控边界与良构规则（为什么不会引发 C++ 模板图灵完备膨胀？）**：
   * **允许的常量形参类型（`ConstParamType`）**：严格限定为具有精确离散相等性的 **共 12 个允许的离散值类型/别名（8 个定宽整数原语 `i8`..`i64`、`u8`..`u64`，2 个平台字长整数别名 `isize`、`usize`，以及 `bool` 与 `char`）**；严禁使用浮点数 `f32` / `f64`（规避 `NaN != NaN` 与 `-0.0` 破坏类型相等性）或复合结构体作为常量泛型形参类型。
   * **常量实参求值与良构检查（专用诊断码 `E0344`）**：
     * 传给 `const N: T`（或 `[N]T`）的实参表达式 `ConstArgExpr` 必须在编译期通过 CTFE 求值为类型 `T` 的确定常量值 $v$；若实参不是合法的编译期常量表达式（如引用了运行期局部变量 `val n = 4`），静态报专用诊断码 **`E0344_NON_CONST_EXPR`**；
     * 对于内建定长数组 `[N]T`（即 `Array<T, N>`，`const N: isize`），额外要求求值结果 $N \ge 0$（负数如 `[-1]i32` 或整数溢出在编译期直接报 `E0344_NON_CONST_EXPR`）。
     * **泛型体内的依赖常量传递限制**：为避免未实例化泛型体内的任意算术表达式（如 `[N + 1]T`）引发不可判定的类型等价性问题，在泛型声明体内引用常量形参 `N` 作为下游类型实参时，MVP / Stage 1 仅允许传递**裸常量形参标识符 `N` 或具体常量字面量**（如 `buf: [N]T`）。
   * **类型相等性（`typeEq`）与 `typeid` 规范化**：
     * 两个带常量实参的实例类型 `C<T1, E1>` 与 `C<T2, E2>` 相等，当且仅当 `typeEq(T1, T2)` 且编译期求值后的常量值相等 $\text{evalConst}(E_1) = \text{evalConst}(E_2)$；
     * 因此 `[4]i32`、`[2 + 2]i32` 与（内部归一化后的）`Array<i32, 4>` 具有完全相同的规范化类型表示 `Array<i32, 4>` 与相同的 `typeid`。
   * **布局计算（`evalLayout`）**：
     * `Array<T, const N: isize>` 上的 `@builtin(..., layout = "array(T, N)")` 将求值后的非负常量 $N$ 与元素类型 `T` 传给受控布局算子 `array(T, N)`，精确算出 $\text{size} = N \times \text{sizeof}(T),\ \text{align} = \text{alignof}(T)$，彻底解决评审 B2 指出的“空结构体零尺寸”问题。
   * **三模式泛型（`next/01 §3`）下的常量形参传递（不改动九元组 `JnTypeDict`）**：
     * **单态化模式**：将具体整数值 $N$ 直接代换进生成的 C99 类型（`T data[N]`）与函数体；
     * **字典传递模式（`Debug` 默认）**：每个常量泛型形参 `const N: T_c` 直接作为独立的隐藏标量值形参 **`__const_N: T_c`** 传入（与类型形参的九元组 `const JnTypeDict* __td_T` 并列，不改动 `JnTypeDict` 结构），泛型函数体内读取 `N`（如 `Array.len` 直接返回 `__const_N`）直接读取该标量参数。

---

### 2.6 `Default` 与 `Clone` 内建 Trait 的完整语义定义（修复 M2 & B.7 Minor 1）

评审 M2 指出：不能只在 `next/10` 登记 `Default` 与 `Clone` 两个名字，必须在 [`next/01_traits_and_generics.md §1.2`](../specs/next/01_traits_and_generics.md) 明确写入它们的完整语义规则：

| 内建 Trait | 完整签名（`library/builtin/marker.jni`） | 内建自动满足集合（Builtin Auto-Impl） | 用户类型实现与所有权交互规则 |
| :--- | :--- | :--- | :--- |
| **`Default`** | `pub trait Default {`<br>`  pub fn default() -> Self`<br>`}` | • 12 个整数标量（`0`）、`f32`/`f64`（`0.0`）、`bool`（`false`）、`char`（`'\0'`）；<br>• `String` / `str` / `literal`（空串 `""`）；<br>• `T?`（`null`）；<br>• `[N]T`（当 `T: Default` 时，生成 $N$ 个 `T.default()`）；<br>• `(T1, ..., Tn)`（当各元素满足 `Default` 时）；<br>• `Vec<T>`（空容器 `Vec.new()`）。<br>• **注**：非空独占指针 `heap T`、`gc T`、`arena T`、`shared(mode) T` 与 `SlotBuf<T>` **不满足** `Default`（需要容量或显式构造参数）。 | • 用户 `struct` 若所有字段类型均满足 `Default` 且无破坏性的 `invariant` 冲突，可通过 `impl Default for MyStruct` 显式实现（或由结构体字面量默认字段语法调用）；<br>• 含有非空 `heap T` 等无默认值字段的 `struct`，除非用户手写 `impl Default` 提供合法构造，否则不满足 `Default`。 |
| **`Clone`** | `pub trait Clone {`<br>`  pub fn clone(self) -> Self`<br>`}` | • 所有满足 `TrivialCopy` 的类型（`clone(self)` 等价于按位浅拷贝 `self`）；<br>• 所有满足 `SharedValue` 的类型（`String`、`gc T`、`shared(mode) T` 等，`clone(self)` 递增引用计数或复制 GC 句柄，时间复杂度 $O(1)$）；<br>• `Vec<T>`（当 `T: Clone` 时，分配新缓冲区并逐元素调用 `.clone()` 深拷贝）；<br>• `T?`、`T ! E`、`[N]T`、`(T1, ..., Tn)`（当内部元素满足 `Clone` 时递归满足）。 | • **与所有权三分流的关系**：`TrivialCopy` 与 `SharedValue` 的隐式赋值就是复制，而 **`UniqueMove` 类型（如 `Vec<T>`、`heap T`、含独占资源的 `struct`）严禁隐式按位复制（未写 `own` 触发 `E0211_IMPLICIT_MOVE_FORBIDDEN`，`own` 移动后再次使用原绑定触发 `E0201_USE_AFTER_OWN`），必须显式调用 `x.clone()` 执行深拷贝**；<br>• `Clone.clone(self)` 接收只读借用 `self`（不消费原值），返回全新的独立所有权值 `Self`。 |

---

## 3. A/B/C 三角取舍评估（[`AGENTS.md`](../../../../../AGENTS.md) §3.3 第 1 条）

| 维度 | 取舍与影响分析 |
| :--- | :--- |
| **A（AI 与开发者心智负担）** | **显著降低**：<br>1. `const`（编译期常量与常量泛型形参 `<const N: usize>`）、`static`（运行期静态存储槽）、`val`/`var`（局部运行期绑定）、`type`（普通类型别名与类型集别名）四者职责正交；<br>2. `<T: i32 \| i64>` 与 `pub type Numeric = Int \| Float` 让数值泛型直观自然，`<T, const N: usize>` 让 `[N]T` 与定长容器拥有统一的泛型表达。 |
| **B（静态形式化安全与单一真值源）** | **严格增强**：<br>1. 修复 v5 中全部 6 处物理布局与现行规范的偏差（B1），建立受编译器预装载通道保护的 `ownerPkg = "<builtin>"` 与封闭 `@builtin` Schema（M4）；<br>2. 保留核心构造器语义 `TypeCtor` 分发模型（B3），不把视图/可空/结果/存储域强行退化为无语义的普通 `struct`；<br>3. 为类型/常量循环依赖（`E0342`）、类型集误用为值类型（`E0343`）、非常量表达式（`E0344`）登记专用诊断码（B4）。 |
| **C（运行期开销与编译性能）** | **全部量化主张标为“目标值（待实测）”（遵循 `AGENTS.md §3.2 第 3 条` & 评审 A.5）**：<br>1. `const` 编译期常量折叠、`type` 别名展开、`ptr<T>` / `HeapBox<T>` 的 C99 单指针展开优化，设计目标为运行期无额外包装开销（**目标值，待 C99 后端实测回填**）；<br>2. `library/builtin/*.jni` AST 在编译器进程内预解析缓存一次（编译耗时影响为**目标值，待实测**）。 |

---

## 4. 详细技术规范设计

### 4.1 法则一：引入 `const` 编译期常量声明，收敛 `static` 职责，并明确迁移协议（修复 M1, A.5, B.4）

| 声明形式 | 语义定位 | 允许出现位置 | 类型与初值要求 | 存储与求值特性 |
| :--- | :--- | :--- | :--- | :--- |
| **`[pub\|pkg] const NAME: T = Expr`** | **编译期常量** | 1. 模块顶层（`TopLevelDecl`）<br>2. `struct` 体内（`StructDecl`）<br>3. `impl` 块内（`ImplDecl`） | **类型标注 `: T` 与初值 `= Expr` 在所有位置（含 `library/builtin/*.jni`）一律必写**，且 `Expr` 须为**编译期常量表达式（CTFE 子集）** | 编译期求值并折叠；无运行期内存地址、不占 `struct` 实例布局（`sizeof` 不变）；可作定长数组长度 `[NAME]U` 或常量泛型实参；经 `Type.NAME` 或 `Self.NAME` 访问 |
| **`[@tls] [pub\|pkg] static NAME: T = Expr`** | **运行期静态存储槽 / 局部存储键描述符** | 仅模块顶层（`TopLevelDecl`） | 全局 `static` 仅限 **`shared(mode) U`、`FiberLocal<U>` 或 `ThreadLocal<U>`**（其中 `ThreadLocal<U>` 须满足 `¬DomainBound(U)`，违者报 **`E0713_DOMAIN_BOUND_IN_THREAD_LOCAL`**）；`@tls static` 为 `JnGcHeapDomain` 域局部实例槽（[`next/02 §5.2 & §7.2`](../specs/next/02_concurrency_and_fiber.md)） | 进程级驻留槽、编译期 4B 键描述符（`FiberLocal`/`ThreadLocal`）或 `JnGcHeapDomain` 域级驻留实例槽；全局 `shared` 经 `OsOnce` 懒初始化且永不析构，`@tls static` 在域退出时逆序析构 |
| **`val` / `var`** | **局部运行期绑定** | 函数、闭包、控制流块内（`Stmt`） | 遵循 `next/00 §2.1` 本行类型可见规则（`E0311`） | 栈帧或异步帧局部存储，服从 `core/02` $\sigma$ 状态机与 LIFO 析构 |

* **`const` 关键字词法地位（修复 A.5 第 3 条）**：
  * `const` 正式登记入 [`next/00 §1.2`](../specs/next/00_syntax_and_control_flow.md) 全局保留关键字表（取代 `next/00 §2.1` 原先“废除 `const`、由 `static` 兼任编译期常量”的旧规则）。
* **`const` 编译期常量表达式（CTFE）完整准入边界与求值规则（修复 M1, B.4 第 3 条 & C.3 Blocker 2）**：
  1. **允许的常量类型 `T`**：12 个定宽标量原语（`i8`..`u64`、`f32`、`f64`、`bool`、`char`）与 2 个平台透明别名（`isize`、`usize`）、静态字符串字面量 `literal` / `str`、元素为常量的定长数组 `[N]T` 与元组 `(T1, ..., Tn)`；
  2. **允许的初值表达式 `Expr`（递归定义，零私有语法特例）**：
     * 标量整数字面量、浮点字面量、布尔字面量（`true`/`false`）、字符字面量、字符串字面量；
     * 已声明的顶层 `const`、关联常量 `Type.CONST` / `Self.CONST` 或当前作用域内的常量泛型形参 `N`（按依赖 DAG 拓扑序求值；发现循环依赖报 **`E0342_CYCLIC_TYPE_OR_CONST`**）；
     * 编译期类型查询表达式：`sizeof<U>()`、`alignof<U>()`、`typeid<U>()`（其中 `U` 不含未绑定的泛型类型参数，或处于单态化/已知布局上下文中）；
     * 标量纯算术运算（`+`, `-`, `*`, `/`, `%`）：
       * **整数算术**：整数除零（`/ 0` 或 `% 0`）或有符号整数溢出（含 `-MIN`）在编译期直接报 **`E0344_NON_CONST_EXPR`**；无符号边界常量可使用字面量或一元按位取反 `~`；
       * **IEEE 754 浮点算术（响应 C.3 Blocker 2）**：严格遵循 [`core/01 §1`](../specs/core/01_types.md) 现行规则，浮点除零不产生故障，直接按 IEEE 754 求值为特殊浮点值——**`1.0 / 0.0` 求值为 `+Infinity`、`-1.0 / 0.0` 求值为 `-Infinity`、`0.0 / 0.0` 求值为静默 `NaN`**（`library/builtin/scalars.jni` 中 `f64` 与 `f32` 的 `INFINITY`、`NEG_INFINITY`、`NAN` 关联常量直接使用这三个标准算术表达式，无需引入任何 `@builtin_float_*` 伪属性语法）；
     * 位运算（`&`, `|`, `^`, `~`, `<<`, `>>`）、比较与逻辑运算（`==`, `!=`, `<`, `<=`, `>`, `>=`, `&&`, `||`, `!`）、标量显式转换 `.as<U>()`；
     * **复合常量构造（严格对齐 `core/01 §2.1`，严禁已废止的 `[e; N]` 语法）**：定长数组构造 **`[N]T { e1, e2, ..., en }`**、定长数组填充构造 **`[N]T { fill: e }`**、数组字面量 **`[e1, e2, ..., en]`** 以及元组构造 **`(e1, ..., en)`**，其中每个子表达式 $e_i$ 与 $e$ 递归满足 CTFE 规则；
     * 阶段 2 `P-07` 落地后的 `@spin fn` 纯函数调用。
  3. **从旧 `static` 编译期常量迁移的兼容与切换协议（修复 M1 第 3 条 & D.2 Major）**：
     * 现行代码库与测试语料（`benchmarks/seed_10/`、`docs/design/specs/` 示例、`compiler/tests/`）中凡是用于声明**标量/字符串编译期常量**的顶层 `static NAME: Scalar = ...`（非 `shared(mode)`、非 `@tls static`、非 `FiberLocal`、非 `ThreadLocal`），在同一切片内一次性迁移为 `const NAME: Scalar = ...`；
     * 迁移后，不带 `@tls` 的模块顶层 `static` 若其类型既不是 `shared(mode) T`、也不是 `FiberLocal<T>` 或 `ThreadLocal<T>`，编译器报错并给出明确修复建议：“编译期常量请改用 `const NAME: T = Expr`；域局部可变静态槽请加 `@tls static`”；若为 `ThreadLocal<U>` 但 `U` 含有域绑定类型（`gc`、`gc(weak)`、`handle`、`arena` 等），静态报 **`E0713_DOMAIN_BOUND_IN_THREAD_LOCAL`**。

---

### 4.2 法则二：EBNF 文法扩充（`next/00`）、诊断码登记（`next/08`）与 `@builtin` 封闭 Schema（`next/09`）（响应 B.4 & C.6）

1. **在 [`next/00_syntax_and_control_flow.md`](../specs/next/00_syntax_and_control_flow.md) 扩充 `ConstDecl`、`TypeAliasDecl`、`ConstGenericParam`、`TypeUnionBound`、`BaseType`、`TypeArg` 与 `AttrArg`（零回归保留现行产生式）**：
   ```ebnf
   TopLevelDecl    = ErrorDecl | EnumDecl | StructDecl | TraitDecl | ImplDecl
                   | FnDecl | ConstDecl | TypeAliasDecl | StaticDecl | SpinDecl ;
   ConstDecl       = [ AttributeList ] , [ Visibility ] , "const" , Ident , ":" , TypeExpr , "=" , Expr ;
                   (* 所有位置（含 library/builtin/*.jni）的 const 声明均强制要求 "= Expr" 机器可读初值 *)
   TypeAliasDecl   = [ AttributeList ] , [ Visibility ] , "type" , Ident , [ TypeParams ] , "=" , TypeExpr , { "|" , TypeExpr } ;
                   (* 递归展开后含 "|" 的别名为 TypeSetAlias，仅可出现在泛型 TypeParam 约束位或另一 TypeAliasDecl 右侧 *)

   AttributeList   = Attribute , { Attribute } ;
   Attribute       = "@" , Ident , [ "(" , [ AttrArg , { "," , AttrArg } ] , ")" ] ;
   AttrArg         = [ Ident , "=" ] , ( Literal | Ident ) ;
                   (* 扩充支持键值属性参数如 syntax = "[N]T"、ownership = "Structural" *)

   ErrorDecl       = [ AttributeList ] , [ Visibility ] , "error" , Ident , "{" , ErrorVariant , { ( "," | "\n" ) , ErrorVariant } , [ "," ] , "}" ;
   EnumDecl        = [ AttributeList ] , [ Visibility ] , "enum" , Ident , [ TypeParams ] , "{" , EnumVariant , { ( "," | "\n" ) , EnumVariant } , [ "," ] , "}" ;
   StructDecl      = [ AttributeList ] , [ Visibility ] , "struct" , Ident , [ TypeParams ] , "{" ,
                     { ( ConstDecl | FieldDecl | InvariantClause | InvariantBlock | DelegateClause ) , [ "," ] } , "}" ;
   TraitDecl       = [ AttributeList ] , [ Visibility ] , "trait" , Ident , [ TypeParams ] , "{" ,
                     { AssocTypeDecl | TraitMethodDecl } , "}" ;
   ImplDecl        = "impl" , [ TypeParams ] , TypePath , [ "for" , TypeExpr ] , "{" ,
                     { DelegateClause | FnDecl | AssocTypeBinding | ConstDecl } , "}" ;

   TypeParams      = "<" , GenericParam , { "," , GenericParam } , ">" ;
   GenericParam    = ConstGenericParam | TypeParam ;
   ConstGenericParam = "const" , Ident , ":" , TypePath ;
                   (* TypePath 仅限共 12 个允许的离散值类型/别名：8 个定宽整数原语 i8..u64、2 个平台字长别名 isize/usize、bool、char *)
   TypeParam       = Ident , [ ":" , TypeParamConstraint ] ;
   TypeParamConstraint = TypeUnionBound | TraitBounds ;
   TraitBounds     = TypePath , { "+" , TypePath } ;
   TypeUnionBound  = TypeExpr , "|" , TypeExpr , { "|" , TypeExpr } ;

   BaseType        = ScalarType
                   | RefCtor , [ "?" ] , TypeExpr
                   | "[" , Expr , "]" , TypeExpr                         (* 定长栈数组 [N]T：长度位与 ArrayHead 对齐支持编译期常量表达式 Expr，如 [4]i32、[N]T、[2 + 2]i32、[sizeof<H>()]u8 *)
                   | "[" , "]" , TypeExpr                                (* 切片视图 []T *)
                   | [ "mut" ] , "dyn" , TypePath
                   | "(" , [ TypeExpr , { "," , TypeExpr } ] , ")"
                   | "fn" , "(" , [ FnTypeParam , { "," , FnTypeParam } ] , ")" , "->" , ReturnSpec
                   | TypePath ;

   TypeArgList     = TypeArg , { "," , TypeArg } ;
   TypeArg         = TypeExpr , [ "!" , ErrorSpec ] | Brand | ConstArgExpr ;
                   (* 完整保留现行错误联合 Fiber<void ! AnyError> 与品牌实参 BumpArena<'a>，并追加 ConstArgExpr *)
   ConstArgExpr    = Literal | "(" , Expr , ")" ;
                   (* 单一标识符 N、点分常量 Limits.MAX 与类型查询 sizeof<U>() 在语法上由 TypeExpr 分支承载，在尖括号 <...> 内写算术表达式须加括号如 SmallBuf<i32, (2 + 2)> 以消除与 ">" 闭合符的词法歧义；名字解析按对应 GenericParam 是 ConstGenericParam 还是 TypeParam 归类 *)
   ```
2. **在 [`next/08_diagnostics_registry.md`](../specs/next/08_diagnostics_registry.md) 新增登记 3 个专用诊断码（修复 B4）**：
   * **`E0342_CYCLIC_TYPE_OR_CONST`**：`type` 类型别名或 `const` 常量声明存在直接或间接循环引用；
   * **`E0343_TYPE_SET_IN_VALUE_POSITION`**：将类型并集 `A | B` 或类型集别名（如 `SignedInt`、`Numeric`）用于变量、参数、返回值、字段等值类型位置（仅允许出现在泛型约束 `<T: ...>` 或 `type` 右侧）；
   * **`E0344_NON_CONST_EXPR`**：`const` 常量初值、定长数组长度 `[N]T` 或常量泛型实参不是合法的编译期常量表达式（或整数常量求值溢出/除零/数组长度小于 0）。
3. **在 [`next/09_attributes_registry.md`](../specs/next/09_attributes_registry.md) 登记 `@builtin` 属性及其封闭参数 Schema（修复 M4 & B.2）**：
   * **属性名**：`builtin`（状态：`现行`；附着位置：`StructDecl / EnumDecl / ErrorDecl / TraitDecl / FnDecl / TypeAliasDecl`）；
   * **参数形态**：严格执行 **§2.1 第 3 条定义的封闭键值 Schema**，任何未登记的子类别、未知键值或非法组合在 `builtin-check` 与编译器加载时直接报错；
   * **专属门禁**：仅允许出现在 `ownerPkg === "<builtin>"` 的内建预装载模块中；用户代码使用 `@builtin` 一律报 **`E0112_UNKNOWN_ATTRIBUTE`**。

---

### 4.3 法则三：`library/builtin/*.jni` 的 `jenny_decl` 全量声明规范（100% 机械对齐 §2.1 封闭 Schema 与现行规范，响应 B.2, B.3, B.5, C.2, C.3）

通过 `node src/jenny.ts builtin-sync`，从 [`next/10_builtins_registry.md`](../specs/next/10_builtins_registry.md) 生成的 5 个 `.jni` 文件将在 `jenny_decl` 块中完整包含以下声明（所有 `@builtin(...)` 均 100% 符合 §2.1 封闭 Schema，所有 `pub const` 均带合法机器可读初值 `= Expr`，`void`/`never` 保留字不生成 `StructDecl`）：

#### 1. `library/builtin/scalars.jni`
```jenny
// 注：void 与 never 为全局保留关键字原语类型（无方法、无常量、无字段），仅在 next/10 与编译器语义表登记，不在本文件生成 StructDecl。

// 1. 平台字长透明类型别名（64 位目标下展开为 i64/u64，32 位目标下展开为 i32/u32，自动继承全部常量、方法与 Trait）
@builtin(target_alias, target_32 = "i32", target_64 = "i64")
pub type isize = i64

@builtin(target_alias, target_32 = "u32", target_64 = "u64")
pub type usize = u64

// 2. 内建标量类型集别名（供 <T: SignedInt>、<T: Numeric> 等泛型约束使用）
@builtin(type_set)
pub type SignedInt = i8 | i16 | i32 | i64

@builtin(type_set)
pub type UnsignedInt = u8 | u16 | u32 | u64

@builtin(type_set)
pub type Int = SignedInt | UnsignedInt

@builtin(type_set)
pub type Float = f32 | f64

@builtin(type_set)
pub type Numeric = Int | Float

// 3. 12 个定宽标量原语及其关联常量（全部带合法机器可读初值，浮点特殊值复用 IEEE 754 算术表达式）
@builtin(scalar, ownership = "TrivialCopy", layout = "scalar(1)")
pub struct i8 {
  pub const MIN: i8 = -128
  pub const MAX: i8 = 127
  pub const BITS: u32 = 8
}

@builtin(scalar, ownership = "TrivialCopy", layout = "scalar(2)")
pub struct i16 {
  pub const MIN: i16 = -32768
  pub const MAX: i16 = 32767
  pub const BITS: u32 = 16
}

@builtin(scalar, ownership = "TrivialCopy", layout = "scalar(4)")
pub struct i32 {
  pub const MIN: i32 = -2147483648
  pub const MAX: i32 = 2147483647
  pub const BITS: u32 = 32
}

@builtin(scalar, ownership = "TrivialCopy", layout = "scalar(8)")
pub struct i64 {
  pub const MIN: i64 = -9223372036854775807 - 1
  pub const MAX: i64 = 9223372036854775807
  pub const BITS: u32 = 64
}

@builtin(scalar, ownership = "TrivialCopy", layout = "scalar(1)")
pub struct u8 {
  pub const MIN: u8 = 0
  pub const MAX: u8 = 255
  pub const BITS: u32 = 8
}

@builtin(scalar, ownership = "TrivialCopy", layout = "scalar(2)")
pub struct u16 {
  pub const MIN: u16 = 0
  pub const MAX: u16 = 65535
  pub const BITS: u32 = 16
}

@builtin(scalar, ownership = "TrivialCopy", layout = "scalar(4)")
pub struct u32 {
  pub const MIN: u32 = 0
  pub const MAX: u32 = 4294967295
  pub const BITS: u32 = 32
}

@builtin(scalar, ownership = "TrivialCopy", layout = "scalar(8)")
pub struct u64 {
  pub const MIN: u64 = 0
  pub const MAX: u64 = ~0
  pub const BITS: u32 = 64
}

@builtin(scalar, ownership = "TrivialCopy", layout = "scalar(4)")
pub struct f32 {
  pub const MIN: f32 = -3.40282347e+38
  pub const MAX: f32 = 3.40282347e+38
  pub const MIN_POSITIVE: f32 = 1.17549435e-38
  pub const EPSILON: f32 = 1.19209290e-7
  pub const INFINITY: f32 = (1.0 / 0.0).as<f32>()
  pub const NEG_INFINITY: f32 = (-1.0 / 0.0).as<f32>()
  pub const NAN: f32 = (0.0 / 0.0).as<f32>()
  pub const BITS: u32 = 32
}

@builtin(scalar, ownership = "TrivialCopy", layout = "scalar(8)")
pub struct f64 {
  pub const MIN: f64 = -1.7976931348623157e+308
  pub const MAX: f64 = 1.7976931348623157e+308
  pub const MIN_POSITIVE: f64 = 2.2250738585072014e-308
  pub const EPSILON: f64 = 2.2204460492503131e-16
  pub const INFINITY: f64 = 1.0 / 0.0
  pub const NEG_INFINITY: f64 = -1.0 / 0.0
  pub const NAN: f64 = 0.0 / 0.0
  pub const BITS: u32 = 64
}

@builtin(scalar, ownership = "TrivialCopy", layout = "scalar(1)")
pub struct bool {}

@builtin(scalar, ownership = "TrivialCopy", layout = "scalar(4)")
pub struct char {
  pub const MIN: char = '\0'
  pub const MAX: char = '\u{10FFFF}'
  pub const REPLACEMENT_CHAR: char = '\u{FFFD}'
  pub const BITS: u32 = 32
}

impl i64 {
  pub fn to_string(self) -> String
  pub fn as<U>(self) -> U
  pub fn try_as<U>(self) -> U ! CastError
  pub fn wrapping_add(self, rhs: i64) -> i64
  pub fn wrapping_sub(self, rhs: i64) -> i64
  pub fn wrapping_mul(self, rhs: i64) -> i64
  pub fn wrapping_neg(self) -> i64
  pub fn wrapping_shl(self, rhs: u32) -> i64
  pub fn wrapping_shr(self, rhs: u32) -> i64
  pub fn saturating_add(self, rhs: i64) -> i64
  pub fn saturating_sub(self, rhs: i64) -> i64
  pub fn saturating_mul(self, rhs: i64) -> i64
  pub fn checked_add(self, rhs: i64) -> i64?
  pub fn checked_sub(self, rhs: i64) -> i64?
  pub fn checked_mul(self, rhs: i64) -> i64?
  pub fn checked_div(self, rhs: i64) -> i64?
  pub fn checked_rem(self, rhs: i64) -> i64?
  pub fn checked_neg(self) -> i64?
  pub fn checked_shl(self, rhs: u32) -> i64?
  pub fn checked_shr(self, rhs: u32) -> i64?
  pub fn to_le_bytes(self) -> [8]u8
  pub fn to_be_bytes(self) -> [8]u8
  pub fn from_le_bytes(b: [8]u8) -> i64
  pub fn from_be_bytes(b: [8]u8) -> i64
  pub fn swap_bytes(self) -> i64
}

// （i8, i16, i32, u8, u16, u32, u64, f32, f64, bool, char 的 impl 方法块由 builtin-sync 按 next/10 表 4 同构全量生成）

// 4. 内部指针描述类与核心构造器关联的内部泛型类（非 pub，用户仅可写 []T, [N]T, T?, heap T）
@builtin(pointer_primitive, ownership = "TrivialCopy", layout = "fields")
struct ptr<T> {
  val: usize,
}

@builtin(type_ctor, syntax = "[]T", ownership = "View", layout = "fields")
struct Slice<T> {
  data: ptr<T>,
  len_and_tag: usize,
}

impl<T> Slice<T> {
  pub fn len(self) -> isize
    ensures result >= 0
  pub fn is_empty(self) -> bool
    ensures result == (self.len() == 0)
  @builtin(builtin_fn, ret_view = "selfIn")
  pub fn slice(self, start: isize, len: isize) -> []T
    requires 0 <= start && 0 <= len && start + len <= self.len()
    ensures result.len() == len
  pub fn get(self, i: isize) -> T ! BoundsError
  pub fn get_opt(self, i: isize) -> T?
  pub fn to_string(self) -> String
}

@builtin(type_ctor, syntax = "[N]T", ownership = "Structural", layout = "array(T, N)")
struct Array<T, const N: isize> {}

impl<T, const N: isize> Array<T, N> {
  pub fn len(self) -> isize
    ensures result == N
  pub fn get(self, i: isize) -> T ! BoundsError
  pub fn get_opt(self, i: isize) -> T?
}

@builtin(type_ctor, syntax = "T?", ownership = "Structural", layout = "nullable(T)")
struct Nullable<T> {}

impl<T> Nullable<T> {
  pub fn take(mut self) -> T?
    ensures self == null
}

@builtin(ref_ctor, syntax = "heap T", ownership = "UniqueMove", drop = "NeedsDrop", layout = "fields")
struct HeapBox<T> {
  ptr: ptr<T>,
}

// 5. 公开区间名义泛型类与内建类型查询算符
@builtin(builtin_struct, ownership = "Structural", layout = "fields")
pub struct Range<T> {
  pub start: T,
  pub end: T,
}

impl<T: Ord> Range<T> {
  pub fn is_empty(self) -> bool
  pub fn contains(self, item: T) -> bool
}

@builtin(builtin_struct, ownership = "Structural", layout = "fields")
pub struct RangeInclusive<T> {
  pub start: T,
  pub end: T,
}

impl<T: Ord> RangeInclusive<T> {
  pub fn is_empty(self) -> bool
  pub fn contains(self, item: T) -> bool
}

@builtin(type_query, query = "sizeof")
pub fn sizeof<T>() -> usize
  ensures result > 0

@builtin(type_query, query = "alignof")
pub fn alignof<T>() -> usize
  ensures result > 0
```

#### 2. `library/builtin/marker.jni`（100% 符合 §2.1 封闭 Schema，对齐 `core/04` 与 `next/10` 表 1/表 2，响应 B.2）
```jenny
// 1. 五大自动标记特征（含 UniqueMove）
@builtin(marker_trait, auto_derive = "true")
pub trait TrivialCopy {}

@builtin(marker_trait, auto_derive = "true")
pub trait SharedValue {}

@builtin(marker_trait, auto_derive = "true")
pub trait UniqueMove {}

@builtin(marker_trait, auto_derive = "true")
pub trait Send {}

@builtin(marker_trait, auto_derive = "true")
pub trait Sync {}

// 2. 比较结果枚举与基础协议特征
@builtin(builtin_enum, ownership = "TrivialCopy", layout = "enum")
pub enum Ordering {
  Less,
  Equal,
  Greater,
}

@builtin(builtin_trait, auto_derive = "true")
pub trait Eq {
  pub fn eq(self, other: Self) -> bool
}

@builtin(builtin_trait, auto_derive = "false")
pub trait Ord {
  pub fn cmp(self, other: Self) -> Ordering
}

@builtin(builtin_trait, auto_derive = "true")
pub trait Hash {
  pub fn hash(self) -> u64
}

@builtin(builtin_trait, auto_derive = "false")
pub trait Default {
  pub fn default() -> Self
}

@builtin(builtin_trait, auto_derive = "false")
pub trait Clone {
  pub fn clone(self) -> Self
}

// 3. 内建错误与万用错误擦除根（严格对齐 next/10 表 2 与 core/04 §2.1–§2.3）
@builtin(builtin_error, type_key = "builtin.BoundsError")
pub error BoundsError {
  OutOfBounds,
}

@builtin(builtin_error, type_key = "builtin.CastError")
pub error CastError {
  OutOfRange,
}

@builtin(error_root, ownership = "UniqueMove", drop = "NeedsDrop", layout = "fields")
pub struct AnyError {
  code: u64,
  payload: i64,
}

impl AnyError {
  pub fn error_code(self) -> i64
  pub fn message(self) -> String
  pub fn format(self) -> String
}

// 4. 具名错误隐式基类特征与内部构造器关联声明（非 pub）
@builtin(error_base, auto_derive = "true")
trait ErrorValue {
  pub fn error_code(self) -> i64
  pub fn variant_name(self) -> str
  pub fn message(self) -> String
  pub fn declared_message(self) -> String
  pub fn format(self) -> String
  pub fn to_any_error(own self) -> AnyError
}

@builtin(error_parent_base, auto_derive = "true")
trait ChainedError {
  pub fn into_parent(own self) -> AnyError
}

@builtin(type_ctor, syntax = "T ! E", ownership = "Structural", layout = "result(T, E)")
enum Result<T, E> {
  ok(T),
  err(E),
}

@builtin(type_ctor, syntax = "dyn Trait", ownership = "View", layout = "fields")
struct DynObject<Trait> {
  data: ptr<u8>,
  vtable: ptr<u8>,
}

impl<Trait> DynObject<Trait> {
  pub fn dyn_type_id(self) -> u64
}

@builtin(type_query, query = "typeid")
pub fn typeid<T>() -> u64
```

#### 3. `library/builtin/string.jni`、`slots.jni`、`vec.jni`（100% 符合 §2.1 封闭 Schema，对齐 `core/01 §3` 与 `surface/03 §2–§4`）
```jenny
// ==================== library/builtin/string.jni ====================
@builtin(builtin_error, type_key = "builtin.StrError")
pub error StrError {
  InvalidUtf8Boundary,
  OutOfBounds,
  DynamicLiteralPoolDisabled,
}

@builtin(opaque_struct, ownership = "SharedValue", drop = "NeedsDrop", layout = "fields")
pub struct String {
  data: ptr<u8>,
  len_and_tag: usize,
}

@builtin(view, ownership = "View", layout = "fields")
pub struct str {
  data: ptr<u8>,
  len_and_tag: usize,
}

@builtin(literal_str, ownership = "TrivialCopy", layout = "fields")
pub struct literal {
  data: ptr<u8>,
  len_and_tag: usize,
}
// （后接 String / str / literal 全量内建方法块）

// ==================== library/builtin/slots.jni ====================
@builtin(builtin_enum, ownership = "Structural", layout = "enum")
pub enum SlotPut<T> {
  Placed(isize),
  Full(T),
}

@builtin(opaque_struct, ownership = "UniqueMove", drop = "NeedsDrop", layout = "fields")
pub struct SlotBuf<T> {
  buf: ptr<T>,
  len: isize,
  cap: isize,
}
// （后接 impl<T> SlotBuf<T> 全量方法块：new, put, take, is_occupied, len, cap）

// ==================== library/builtin/vec.jni ====================
@builtin(opaque_struct, ownership = "UniqueMove", drop = "NeedsDrop", layout = "fields")
pub struct Vec<T> {
  data: ptr<T>,
  len: isize,
  cap: isize,
}
// （后接 impl<T> Vec<T> 全量 16 个方法块）
```

---

### 4.4 法则四：三阶段 AST/IR 流水线（Surface `TypeExpr` $\to$ 语义 `TypeCtor` 关联内建声明 $\to$ C99 展开）与受控布局算子（修复 B3, M3, M4, A.5, B.3, C.2, C.6）

采纳评审 B3、M3、B.3 与 C.2/C.6 的关键指正：**不把核心类型构造器的特殊语义（空位窄化、错误通道、视图源追踪、存储域生命周期）抹平为无差别的普通 `struct`**，而是建立**“统一构造器登记与语义 `TypeCtor` 分发 + `.jni` 统一承载方法/常量/逻辑布局元数据”**的三阶段架构：

1. **阶段一：表层语法树（Surface AST，`frontend/surface_ast.ts`）——保留源码语法糖与访问门禁**
   * 解析器产出的 Surface AST 保持 `TypeSlice`（`[]T`）、`TypeArray`（`[N]T`）、`TypeNullable`（`T?`）、`TypeResult`（`T ! E`）、`TypeDyn`（`dyn Trait`）、`TypeRef`（`heap T` / `gc T` / `arena('a) T` / `shared(mode) T`）等语法节点。
   * 名字解析器（`resolver.ts`）在表层拦截用户代码直接书写非 `pub` 的内部类名（`ptr<T>`、`Slice<T>`、`Array<T, N>`、`Nullable<T>`、`Result<T, E>`、`DynObject<Trait>`、`HeapBox<T>`）或访问内建类型的私有字段。

2. **阶段二：语义层（Sema `TypeCtor` 模型 & 受控布局解释器 `evalLayout`）——专用构造器语义与统一声明表协同**
   * **语义 `TypeCtor` 模型（回应 B3 & C.2）**：
     * 语义层类型表示为结构化的 `SemanticType = { ctor: TypeCtor, typeArgs: SemanticType[], constArgs: ConstValue[], decl?: BuiltinOrUserDecl }`，其中 `TypeCtor` 包含：
       * `Scalar(prim)`、`Void`（保留字单元类型，无 `.jni` `StructDecl`）、`Never`（保留字底类型，无 `.jni` `StructDecl`）
       * `Slice`（关联 `Slice<T>` 声明，保留 `View` 与 Origin 语义）
       * `Array`（关联 `Array<T, const N: isize>` 声明，携带求值后的常量实参 `N`）
       * `Nullable`（关联 `Nullable<T>` 声明，保留 `null`、`some` 模式窄化与空位优化语义）
       * `Result`（关联 `Result<T, E>` 声明，保留受限位置、`?`/`catch` 与双通道错误语义）
       * `Dyn`（关联 `DynObject<Trait>` 声明，保留 vtable 擦除与存储修饰语义）
       * `Ref(kind, mode, brand)`（关联 `HeapBox<T>` / `GcRef<T>` / `WeakGcRef<T>` / `ArenaRef<T>` / `SharedSync<T, Mode>` 声明，保留各存储域的所有权、借用锁与品牌逃逸规则）
       * `Tuple(arity)`、`Fn(track, paramModes)`、`Nominal(pkg, name)`
     * **统一的方法、常量与算符查找**：所有 `SemanticType` 通过其关联的 `decl`（来自预装载的 `library/builtin/*.jni` AST 或用户 AST）经统一的泛型实参代换 `subst(typeArgs, constArgs)` 查找方法签名、关联常量与 `@operator`，彻底消除 `decl_check.ts` 手写伪造 AST 与 `types.ts` 的双轨方法查表。
   * **受控布局算子解释器 `evalLayout`（响应 B2, M3, B.3, C.2, C.6）**：
     * [`compiler/src/sema/type_id.ts`](../../../../../compiler/src/sema/type_id.ts) 中的 `evalLayout` 升级为驱动 `@builtin(..., layout = "...")` 的**受控布局算子解释器**（对 `TypeCtor` 为 `Void`、`Never` 或裸 `Dyn` 的目标在 `sizeof`/`alignof` 入口直接报 `E0340`），包含 6 个精确完备的正交算子：
       1. `scalar(N)`：12 个定宽标量原语的基础字节数与对齐（`N` $\in \{1, 2, 4, 8\}$；`isize`/`usize` 先按目标平台透明别名展开为 `i64`/`u64` 或 `i32`/`u32`）；
       2. `fields`：按 `struct` 声明中的字段列表（含 `ptr<T> { val: usize }` 与 `len: isize`）执行标准 C ABI 顺序对齐累加：
          * 64 位下自动得出：`ptr<T>`=$8\text{B}$、`HeapBox`=$8\text{B}$、`GcRef`=$8\text{B}$、`WeakGcRef`=$8\text{B}$、`ArenaRef`=$16\text{B}$、`AnyError`=$16\text{B}$、`String`/`str`/`literal`/`Slice`/`DynObject`=$16\text{B}$、`Vec`/`SlotBuf`=$24\text{B}$；
          * 32 位下自动得出：`Slice`/`String`/`str`/`literal`=$8\text{B}$、`Vec`/`SlotBuf`=$12\text{B}$；
          * 注：当 `TypeRef` 为 `heap dyn Trait` / `gc dyn Trait` 时取 $2P$（$16\text{B}/8\text{B}$）；当为 **`heap fn(A) -> B` 时取 $3P$（64 位 $24\text{B}$ / 32 位 $12\text{B}$，`{ env, call, drop_fn }`，修复 `type_id.ts` 历史 16B 偏差）**；当为 `arena str` / `arena('a) str` 时取 $24\text{B}/16\text{B}$；
       3. `array(T, N)`：读取 `Array<T, const N: isize>` 的非负常量实参 $N$，计算 $\text{size} = N \times \text{sizeof}(T),\ \text{align} = \text{alignof}(T)$；
       4. `nullable(T)`：严格按 [`core/01 §6`](../specs/core/01_types.md) 四档空位优化计算：
          * 非空引用与函数接口（`heap U`、`gc U`、`shared(mode) U`、`fn(A)->B`、`heap fn(A)->B`、`gc fn(A)->B`、`heap dyn Trait`、`gc dyn Trait`、`arena('a) U`、`handle U`）：复用全零或 `idx == UINT32_MAX` 空位，尺寸与对齐同 `T`（零膨胀，如 `sizeof<heap? i64>() == 8`、`sizeof<heap? dyn Trait>() == 16`、`sizeof<(heap fn()->void)?>() == 24`）；
          * `bool` 与具有未使用判别式位模式的有限无载荷 `enum`：复用非法位模式（`0x02` 等），尺寸与对齐同 `T`；
          * 其余满位宽值类型（如 `i64`、`String`、`Vec<T>`、普通 `struct`）：按带标签联合 `{ tag: u8, pad, val: T }` 计算，$\text{align} = \max(1, \text{alignof}(T))$，$\text{size} = \text{alignUp}(\text{alignUp}(1, \text{align}) + \text{sizeof}(T), \text{align})$；
       5. `result(T, E)`（修复 B.3 第 1 条）：同时校验并纳入成功侧 `T`（当 `T = void` 时取 $\text{size} = 0, \text{align} = 1$）与错误侧 `E`（具名 `error`、错误并集 `E1 | E2` 或 `AnyError`，按 `core/04 §2.1` 恒为 $\text{sizeof}(E) = 16, \text{alignof}(E) = 8$，前 8B 为 `code: u64` 其中 `0` 表 `ok`、非零表 64 位错误码，后段为 `ok_val: T` 与 `err_payload: i64` 的联合体）：
          $$\text{align} = \max(\text{alignof}(T), \text{alignof}(E)) = \max(\text{alignof}(T), 8)$$
          $$\text{size} = \text{alignUp}\big(\text{alignUp}(8, \text{align}) + \max(\text{sizeof}(T), \text{sizeof}(E) - 8),\; \text{align}\big)$$
       6. `enum`（修复 B.3 第 2 条，严格对齐 [`core/01 §5`](../specs/core/01_types.md) S1-PATCH-8）：设枚举变体总数为 $V$：
          * 判别式 `tag` 取能容纳 $V$ 的最小无符号整数位宽：$V \le 256 \implies \texttt{u8}\ (1\text{B}, \text{align } 1)$；$256 < V \le 65536 \implies \texttt{u16}\ (2\text{B}, \text{align } 2)$；$V > 65536 \implies \texttt{u32}\ (4\text{B}, \text{align } 4)$；
          * 若所有变体均无载荷（如 `Ordering`，$V = 3$）：$\text{size} = \text{sizeof}(\text{tag}),\ \text{align} = \text{alignof}(\text{tag})$（故 `Ordering` 自然算得 $1\text{B}$，无需特判；同步修正 `type_id.ts` 此前将无载荷枚举固定为 4B 的偏差）；
          * 若存在带载荷变体：设各变体载荷的最大尺寸与最大对齐分别为 $S_{\max}$ 与 $A_{\max}$，则 $\text{align} = \max(\text{alignof}(\text{tag}), A_{\max})$，$\text{size} = \text{alignUp}(\text{alignUp}(\text{sizeof}(\text{tag}), A_{\max}) + S_{\max}, \text{align})$（例如 64 位下 `SlotPut<i64>` 有 $V=2$ 个变体，tag 为 $1\text{B}$，$S_{\max} = 8\text{B}, A_{\max} = 8\text{B}$，算得 $\text{size} = 16\text{B}, \text{align} = 8\text{B}$）。

3. **阶段三：后端代码生成层（C99 Codegen & `libjenny_rt`）——按 ABI 规范展开与内联优化（回应 B1, B.3, A.5）**
   * 在生成 C99 代码时，根据 `@builtin` 类别与目标 ABI 映射为 C99 表示（并通过 C99 `sizeof`/`offsetof` 静态断言测试验证与 Sema `evalLayout` 一致）：
     1. **单指针句柄展开为 C99 指针**：`ptr<T>`、`HeapBox<T>`（`heap T`）、`GcRef<T>`（`gc T`）展开为 `T*`（$1P$）；
     2. **双字段/多字段句柄与容器映射为与运行时头文件同构的 C99 `struct`**（`isize` 映射为 `ptrdiff_t`，`usize` 映射为 `size_t`，32/64 位天然自适应）：
        * `WeakGcRef<T>`（`gc(weak) T`）映射为 `struct { uint32_t entry_idx; uint32_t gen; }`（$8\text{B}$）；
        * `ArenaRef<T>`（`arena('a) T` / `arena T`）映射为 `struct { uint32_t idx; uint32_t gen; T* obj; }`（遵循 `next/04` M-S2，**绝不折叠为单指针 $1P$**）；
        * `AnyError` 映射为 `jn_any_error_t { uint64_t code; int64_t payload; }`（$16\text{B}$，遵循 `core/04 §2.1`）；
        * `Vec<T>` 映射为 `struct { T* data; ptrdiff_t len; ptrdiff_t cap; }`（$3P$：64位 24B / 32位 12B，`v.len()` 直接读取 `v.len`）；
        * `SlotBuf<T>` 映射为 `struct { T* buf; ptrdiff_t len; ptrdiff_t cap; }`（$3P$：64位 24B / 32位 12B，`buf` 指向单次分配的连续堆块：前段 `T[cap]`，尾段对齐偏移 `alignUp(cap * sizeof(T), sizeof(size_t))` 处紧接 `size_t[(cap + 8*sizeof(size_t) - 1) / (8*sizeof(size_t))]` 占用位图，`b.len()` 与 `b.cap()` 直接读取 `b.len` 与 `b.cap`）；
        * `Slice<T>`、`String`、`str`、`literal` 映射为对应的 2P 扁平 C99 `struct { T* data; size_t len_and_tag; }`；
     3. **定长数组 `Array<T, N>`**：映射为 C99 数组（按值传递时包裹于 `struct { T data[N]; }`）；
     4. **内建只读访问与算术的后端内联优化**：对 `.len()` / `.cap()` 及 `wrapping_*` 等内建方法，C99 后端生成直接字段读取或 C99 算术表达式（运行期零额外包装开销为**设计目标值，待 C99 后端实测验证**）。

---

## 5. 跨卷与编译器受影响触点清单

| 类别 | 文件路径 | 变更内容 |
| :--- | :--- | :--- |
| **规范卷** | [`docs/design/specs/next/00_syntax_and_control_flow.md`](../specs/next/00_syntax_and_control_flow.md) | §1.2/§2.1/§2.4/附录 A：将 `const` 正式收入全局保留关键字表；引入 `ConstDecl`（强制要求 `= Expr`）、`TypeAliasDecl`、`ConstGenericParam`（`<const N: isize>`）与 `TypeUnionBound`（`<T: A \| B>`）；保留 `TypeArg` 的错误联合与品牌并追加 `ConstArgExpr`；将 `BaseType` 定长数组长度扩充为 `"[" , Expr , "]"`；将 `AttrArg` 扩充为 `[ Ident , "=" ] , ( Literal \| Ident )`；为 `EnumDecl`/`ErrorDecl`/`TraitDecl` 补齐 `[ AttributeList ]` |
| **规范卷** | [`docs/design/specs/next/01_traits_and_generics.md`](../specs/next/01_traits_and_generics.md) | §1.1/§1.2/§3.1–§3.3/§4.1：补齐 `Default` 与 `Clone` 的完整语义规则（保持 `Vec<T>` 严禁合成 `Eq`/`Ord`/`Hash` 不变）；补充受控常量泛型 `<T, const N: isize>`（字典模式下传独立标量 `__const_N`）与类型并集约束 `<T: T1 \| T2>`（字典模式下传签名唯一决定的候选序号 `__ts_T: u32`，编译期效果推导记录 `EffectSummary.setCalls`）的完整规则 |
| **规范卷** | [`docs/design/specs/core/04_errors_and_effects.md`](../specs/core/04_errors_and_effects.md) | §5.1：与 `boundCalls: [(T, Trait, m)]` 同构扩展模块编译产物（`.jnsum`）中的 `EffectSummary`，增加类型集约束调用依赖 **`setCalls: [(T_j, op)]`**（具体类型实例化时精确代入 $\varepsilon_{\text{infer}}(\tau_k :: \text{op})$，泛型到泛型转发时重绑定外层形参依赖继续跨模块传播） |
| **规范卷** | [`docs/design/specs/next/08_diagnostics_registry.md`](../specs/next/08_diagnostics_registry.md) | 新增登记专用诊断码 **`E0342_CYCLIC_TYPE_OR_CONST`**（类型别名或常量循环依赖）、**`E0343_TYPE_SET_IN_VALUE_POSITION`**（类型集误用为值类型）、**`E0344_NON_CONST_EXPR`**（非常量表达式或常量求值越界） |
| **规范卷** | [`docs/design/specs/next/09_attributes_registry.md`](../specs/next/09_attributes_registry.md) | 登记 `@builtin` 属性及其封闭键值参数 Schema（限定仅 `ownerPkg === "<builtin>"` 可用，用户代码使用报 `E0112`） |
| **规范卷** | [`docs/design/specs/next/10_builtins_registry.md`](../specs/next/10_builtins_registry.md) | 表 1、表 3、表 4 补齐：将 `isize`/`usize` 定义为平台透明类型别名；`void`/`never` 仅在表 1 与 `builtins.gen.ts` 登记而不生成 `StructDecl`；将 `.len()` / `.cap()` / 下标与 `SlotPut` 索引统一升级为 `isize`；补齐 44 个定宽标量常量的机器可读 `= Expr` 初值（含 `1.0 / 0.0` 等 IEEE 754 浮点初值）、5 个标量类型集别名、`ptr<T>`、`Array<T, const N: isize>`、`Slice<T>`、`Nullable<T>`、`Result<T, E>`、`DynObject<Trait>`、`HeapBox<T>`、`UniqueMove`、`Default`/`Clone` |
| **规范卷** | [`docs/design/specs/surface/03_stdlib_surface.md`](../specs/surface/03_stdlib_surface.md) & [`core/01_types.md`](../specs/core/01_types.md) | 将 `S1-PATCH-1` 有符号长度/下标契约升级为 32/64 位自适应有符号 `isize`；保持 `SlotPut<T>` 元组变体 `Placed(isize)` / `Full(T)`；补充 `const`、`type` 别名、`<T, const N: isize>` 与 `@builtin` 说明 |
| **同步工具** | [`compiler/src/sema/builtin_sync.ts`](../../../../../compiler/src/sema/builtin_sync.ts) | 升级 `.jni` 生成器与 `builtin-check`：输出全量带 `@builtin` 封闭 Schema 与常量初值的 `.jni` 声明，并新增 **`.jni` AST $\leftrightarrow$ `builtins.gen.ts` 逐项语义一致性校验** |
| **前端与语义** | `rd_parser.ts`、`desugar.ts`、`resolver.ts`、`decl_check.ts`、`types.ts`、`type_id.ts`、`compiler/src/verify/effect_inferencer.ts`、`gen.ts` | 支持 `ConstDecl`、`TypeAliasDecl`、`ConstGenericParam`、`TypeUnionBound`、`AttrArg` 键值、`[Expr]T` 与 `EffectSummary.setCalls`；修复 `decl_check.ts` 与 `gen.ts` 中 `SlotPut` 的记录变体偏差；修复 `type_id.ts` 中 `enum` 最小判别式位宽、`result(T, E)` 对齐与 `heap fn` 24B 布局 |

---

## 6. 准出验收标准（Gate Criteria，对齐评审 M6、第二轮 B.8、第三轮 C.7 与第四轮 D.4 全量扩展）

1. **`builtin-check` 全量解析、封闭 Schema 机械校验与双路语义等价门禁（响应 B.2, B.8, C.2, C.3, D.3）**：
   * `node src/jenny.ts builtin-check` 对 `library/builtin/{marker,scalars,string,vec,slots}.jni` 执行**现行标准解析器（`rd_parser.ts`）零特例解析**（`void` 与 `never` 不生成 `StructDecl`，故无保留字标识符冲突）、**§2.1 `@builtin` 封闭参数 Schema 机械校验（拒绝任何未登记的 `kind`、键名、所有权枚举或变体）**，且逐项比对 `.jni` AST 与 `builtins.gen.ts` 的类型名、所有权谓词、`NeedsDrop`、布局算子、44 个定宽标量常量初值（含 `char.MIN = '\0'`、`f64.INFINITY = 1.0 / 0.0`、`f64.NEG_INFINITY = -1.0 / 0.0`、`f64.NAN = 0.0 / 0.0` CTFE 求值及 `isize`/`usize` 透明继承）、~206 个方法签名、返回视图源（`selfIn`/`selfPlace`）、内建错误变体（`OutOfBounds`/`OutOfRange` 等）与 Trait 满足性，**0 差异、0 诊断错误**；
2. **全量物理布局、强/弱 GC 引用所有权与 32/64 位 ABI 对照断言测试（响应 B.3, B.8, C.4, D.2）**：
   * 在 64 位基线与 `P-01` 32 位对照下，对 §2.2 覆盖矩阵的全部类型执行 `sizeof<T>()` / `alignof<T>()` 与所有权谓词断言：
     * 容器与视图：64 位下 `sizeof<String>() == 16`、`sizeof<Vec<i64>>() == 24`、`sizeof<SlotBuf<i64>>() == 24`、`sizeof<[]i64>() == 16`、`sizeof<[4]i64>() == 32`、`sizeof<[2 + 2]i64>() == 32`（32 位下 `String`/`[]T` 收敛为 `8B`、`Vec`/`SlotBuf` 收敛为 `12B`）；
     * `enum` 最小判别式位宽（修复 B.3）：无载荷枚举 `sizeof<Ordering>() == 1`、`alignof<Ordering>() == 1`；带载荷元组变体枚举 `sizeof<SlotPut<i64>>() == 16`、`alignof<SlotPut<i64>>() == 8`；
     * `result(T, E)` 联合布局（修复 B.3）：`sizeof<void ! BoundsError>() == 16`、`sizeof<i64 ! BoundsError>() == 16`、`sizeof<String ! StrError>() == 24`、`sizeof<[3]i64 ! AnyError>() == 32`；
     * 函数与闭包三轨布局（修复 B.3）：`sizeof<fn(i64) -> i64>() == 16`、**`sizeof<heap fn(i64) -> i64>() == 24`**、`sizeof<gc fn(i64) -> i64>() == 16`；
     * 引用、空位优化、强/弱 GC 所有权与局部存储键描述符（修复 C.4 & D.2）：`sizeof<heap i64>() == 8`、`sizeof<heap? i64>() == 8`、`sizeof<heap? dyn Eq>() == 16`、`sizeof<(heap fn() -> void)?>() == 24`、`sizeof<i64?>() == 16`、`sizeof<AnyError>() == 16`、`sizeof<gc(weak) Node>() == 8`（且验证 `gc Node` 满足 `SharedValue ∧ NeedsDrop`，而 **`gc(weak) Node` 满足 `TrivialCopy ∧ ¬NeedsDrop`**）、`sizeof<arena('a) Node>() == 16`、`sizeof<arena('a) str>() == 24`、`sizeof<FiberLocal<i64>>() == 4`、`sizeof<ThreadLocal<i64>>() == 4`（两者均满足 `TrivialCopy ∧ Send ∧ Sync`）；
3. **信任边界、`builtin` 名字空间防冲突、`Vec` Trait 禁令与 `SlotPut` 元组变体测试（响应 B.2, B.5, B.6 M1）**：
   * 用户代码定义与任何 `builtin` 声明同名的 `struct`/`enum`/`error`/`trait`/`type` 报 **`E0317_DUPLICATE_NAME`**；
   * 用户代码（即使放置在伪造的 `library/builtin/` 相对路径下）书写 `@builtin(...)` 报 **`E0112_UNKNOWN_ATTRIBUTE`**；
   * 用户代码直接书写非公开内部类名 `ptr<i64>`、`Slice<i64>`、`Array<i64, 4>`、`Nullable<i64>`、`Result<i64, MyErr>` 或直接访问内建类型私有字段 `v.data` / `b.buf` 静态报错拦截；
   * 将 `Vec<i64>` 或 `SlotBuf<i64>` 传入要求 `<T: Eq>` / `<T: Ord>` / `<T: Hash>` 的泛型函数静态报 **`E0515_TRAIT_BOUND_UNSATISFIED`**（验证 `Vec<T>` 未误加 `Eq`/`Ord`/`Hash`）；
   * `SlotBuf.put` 返回值支持规范元组模式匹配 `match buf.put(own x) { SlotPut.Placed(idx) -> ..., SlotPut.Full(own leftover) -> ... }`；
4. **`const`、`static`（含 `ThreadLocal<T>`）、受控常量泛型 `<T, const N: isize>`、`type` 别名与 `<T: A | B>`（含跨模块 `.jni`/`.jn` 字典模式与 `EffectSummary.setCalls` 效果推导）正反例测试（响应 B.4, B.6 M2, C.3, C.5, D.2, D.3）**：
   * **正例**：
     1. 顶层/`struct` 内/`impl` 内 `const` 声明、44 个定宽标量常量（含 `char.MIN == '\0'`、`f64.INFINITY == 1.0 / 0.0`、`f64.NEG_INFINITY == -1.0 / 0.0`、`f64.NAN != f64.NAN`）与 `isize.MAX`/`usize.MAX` CTFE 求值、复合常量 `[4]i32 { fill: 0 }` 与元组常量、作为数组长度 `[Limits.MAX]u8` 与 `[2 + 2]i32`；
     2. 模块顶层合法 `static` 声明：`static SHARED_CFG: shared(rwlock) Config = ...`、`static FIBER_KEY: FiberLocal<RequestContext> = FiberLocal.define(...)`、**`static THREAD_KEY: ThreadLocal<RequestContext> = ThreadLocal.define(...)`**（其中 `RequestContext` 满足 `¬DomainBound`）以及域局部 `@tls static DOMAIN_CACHE: gc CacheNode = ...`；
     3. 保留现行 `TypeArg` 形态：`Fiber<void ! AnyError>`、`BumpArena<'a>` 与新增常量实参 `SmallBuf<i32, 4>`、`SmallBuf<i32, (2 + 2)>` 同时正常解析与类型检查；
     4. 普通透明类型别名 `pub type Pair<K, V> = (K, V)` 展开，以及间接类型集别名 `type MyInt = SignedInt` 在多类型形参 `<T: MyInt, U: Float>`、子集转发 `g<U: SignedInt>(x: U) -> f<T: Numeric>(x)` 在 **Debug 字典传递模式（`__ts_T: u32` 序号分派）与 Release 单态化模式**下的行为 100% 一致；
     5. **类型集约束跨模块效果推导正例（响应 C.5）**：设 `PureLogger.log(self)` 推导效果为 `{}`，`IoLogger.log(self)` 推导效果为 `{IO}`，泛型函数 `pub fn run_log<T: PureLogger | IoLogger>(x: T) { x.log() }` 及其外层转发函数 `pub fn forward_log<U: PureLogger | IoLogger>(y: U) { run_log(y) }`；在 `allow_effects = []` 的纯包中调用 `forward_log(PureLogger {})` 精确代入 `{}` 并**合法通过**；在 `allow_effects = ["IO"]` 的包中调用 `forward_log(IoLogger {})` 精确代入 `{IO}` 并**合法通过**；
   * **反例**：
     1. `type A = B; type B = A` 或 `const C1: i64 = C2; const C2: i64 = C1` 报 **`E0342_CYCLIC_TYPE_OR_CONST`**；
     2. 将 `i32 | i64`、`SignedInt` 或间接类型集别名 `MyInt` 用于变量/参数/返回值/字段类型（如 `val x: MyInt = 1`）报 **`E0343_TYPE_SET_IN_VALUE_POSITION`**；
     3. 用运行期变量作 `const` 初值或数组长度（`val n = 4; val a: [n]i32`）、整数常量除零 `const BAD: i64 = 1 / 0` 或负数组长度 `[-1]i32` 报 **`E0344_NON_CONST_EXPR`**；写已删除的 `[0; 4]` 语法报语法错误；用浮点数声明常量泛型 `<const F: f64>` 静态报错；
     4. 以不在候选集内的类型（如 `String`）实例化 `<T: SignedInt>`，或组合出空交集 `<T: SignedInt + UnsignedInt>`，报 **`E0515_TRAIT_BOUND_UNSATISFIED`**；
     5. **类型集约束跨模块效果越界反例（响应 C.5）**：在 `allow_effects = []` 的无权限包中直接调用 `run_log(IoLogger {})` 或经泛型转发调用 `forward_log(IoLogger {})`，编译器沿 `EffectSummary.setCalls` 推导得出 `{IO}` 超出包上限，静态报 **`E0204_EFFECT_GRANT_VIOLATION`**；
     6. **`ThreadLocal<T>` 域绑定与跨 `.await` 反例（响应 D.2）**：声明 `static BAD_TLS: ThreadLocal<gc Node> = ThreadLocal.define(...)` 静态报 **`E0713_DOMAIN_BOUND_IN_THREAD_LOCAL`**；在 `WorkStealing`/`StrandSerial` 异步上下文中持有 `ThreadLocal.read` 借用跨 `.await` 静态报 **`E0706_TLS_BORROW_ACROSS_AWAIT`**；不带 `@tls` 声明普通标量 `static X: i64 = 1` 静态报错并提示改用 `const`；
5. **全量回归与健全性门禁**：
   * `node compiler/tools/regress.ts`、`spec_corpus --strict`、`ref_exec`、多种子 `fuzz` 与 `regress.ts --catalog` 100% 全绿，且 `35_soundness_matrix` 零新增 `accepted ∧ illtyped`。

---

## 附录 A：独立评审（2026-11-01，针对 v5）及 `v6` 逐项闭环记录

### A.1 评审结论：不通过，需结构性修订后再复审

本次评审针对 v5，重点回答“当前内建类型是否已经完备”与“能否在核心语法层统一描述所有类型”两个问题。

1. **若‘完备’指所有核心语法类型都能经 `next/10` 与生成的 `.jni` 获得正式声明、签名和契约，则当前并不完备。** 提案 §1.3 对展示蓝图缺口的定位基本准确：标量声明与关联常量、大量标量方法、`str` / `literal`、类型查询以及 `SlotPut` 变体形状确实存在缺口或不一致。
2. **但 v5 仍不能在核心语法与语义层统一描述所有类型。** 它可以统一部分内建类型的声明展示、方法签名元数据和简单记录布局，却不能把 `T?`、`T ! E`、`[N]T`、`[]T`、`heap T`、`dyn Trait` 及带模式/品牌的存储构造器全部退化为普通泛型 `struct` / `enum`。这些类型具有不同的所有权、视图、构造、模式匹配、空位和擦除语义，不能仅靠私有字段和 `@builtin` 属性消除专用语义规则。
3. **当前版本存在多处现行 ABI 回退和规则冲突，不能直接拍板实施。** 建议保留“全量生成 `.jni`、编译器消费同一份声明、`const` 与 `static` 分工、顶层类型别名”的主线，撤回“全部类型普通结构化、零特判、100% 零开销”的承诺，先修复下列 Blocker。

### A.2 值得保留的设计方向

- 将 `const` 编译期常量与 `static` 运行期存储槽分开，职责比当前混用更清晰；
- 补顶层 `type` 别名产生式，以及让生成的 `.jni` 从“展示文档”升级为可被编译器消费的正式声明；
- 用受信任的 `@builtin` 元数据取代非结构化 `/// [builtin]` 注释；
- 用 `ptr<T>` 表达简单指针字段的尺寸，减少部分布局硬编码。该机制只适合布局描述，不能替代指针的存储域、所有权和存活语义。

### A.3 Blocker

#### B1：物理布局表与现行规范直接冲突，不能作为生成真值源

| 提案位置 | 问题 | 现行依据与必须修正的方向 |
| :--- | :--- | :--- |
| §2.2 `WeakGcRef<T> { slot: ptr<u8>, gen: u64 }` | 把弱引用改成 16B 指针 + 64 位代际号 | `next/03 §5.1` 已定为 **8B `{ entry_idx: u32, gen: u32 }`**，没有对象指针字段 |
| §2.2 `ArenaBrandRef<T> { ptr: ptr<T> }`、§4.4 将其折叠为 `$1P$` | 回退到已废止的品牌瘦指针 | `next/04` M-S2 已规定品牌与无品牌 `arena('a) T` 全语境统一 **16B `{ idx, gen, obj }`**；`arena str` 为 **24B**，不能折叠为单指针 |
| §2.2 / §4.3 `AnyError { code: i64, node: ptr<u8> }` | 丢失普通 Tier-1 标量载荷，把 `payload` 窄化为节点指针 | `core/04 §2.1–§2.3` 为 **`{ code: u64, payload: i64 }`**；`payload` 既可打包平凡标量，也可在节点变体中保存 `heap ErrorNode` |
| §2.2 `SlotBuf { slots, occupied, cap }` | 丢失 `len`，并自行发明与现行白盒槽位模型不同的三字段布局 | `surface/03 §3` 要求 `len()`、`cap()`、占用位图与活槽计数；必须先从现行实现/运行时抽象出真实布局，而不是仅凑成 `3P` |
| §2.1–§4.4 `len` / `cap: isize` | 改变现行公开长度契约 | 现行 `.len()` / `.cap()` 统一返回 `i64`。若采用 P-01 的“32 位物理 `i32`、64 位物理 `i64`”，也只能在私有实现字段中参数化，不能把公开签名改成 `isize` |
| §2.2 `String` / `str` / `literal` | 把候选 `is_ascii` 写成 Stage 1 既定布局，且 `Slice` 丢失现行 `len:62bit + tag:2bit` 元数据 | `is_ascii` 属未合入的 P-05；当前字符串两态使用两位 `tag`。位域布局不能只靠普通字段名称臆造 |

这些不是措辞问题，而是会改变 ABI、类型大小、跨平台行为和错误载荷语义的冲突。修订前不得据此生成编译器布局表。

#### B2：`[N]T` 的常量实参没有声明模型，统一布局算法无法成立

§4.4 将 `TypeArray(T, N)` 归一为 `Name("Array", [T, Const(N)])`，但 §4.3 只声明 `struct Array<T> {}`，`TypeParams` 也只有类型形参，没有 `N` 的常量形参、常量实参 kind 或其良构规则。与此同时，`Array<T>` 是空结构体，通用字段累加只能得到零尺寸，无法推出 `N * sizeof(T)`。

这证明“无需用户级 Const Generics”不等于“内部无需常量参数”。必须二选一：

1. 保留 `[N]T` 为核心结构化类型构造器，显式携带 `lenExpr`；或
2. 定义仅供内建使用的受控常量泛参数模型（参数声明、实参、求值、类型相等、单态化与字典模式），再讨论归一为 `Array<T, N>`。

此外，§2.2 已自行承认元组和函数签名仍需 `Tuple` / `Closure` 结构节点，故“所有类型统一为 `Name(ctor, args)`”在 v5 自身范围内也未闭环。

#### B3：普通名义 `struct` / `enum` 不能替代核心类型构造语义

`Nullable<T>`、`Result<T, E>`、`Slice<T>`、`HeapBox<T>`、`DynObject<Trait>` 不是只多一个名字和一份字段布局的普通容器：

- `T?` 涉及空位优化、`null`、`some` 窄化、消费解包和所有权三分流；
- `T ! E` 涉及受限出现位置、错误通道、`?` / `catch`、双寄存器 ABI 与错误合成规则；
- `[]T` / `str` / 栈 `dyn` 是视图，涉及 Origin、冻结与逃逸；
- `heap T`、`gc T`、`arena T`、`shared(mode) T` 具有不同所有权、根、计数、域和线程约束；
- `[N]T`、元组、函数类型还涉及结构投影、参数模态和变长元数。

`@builtin` 可以承载这些构造器的元数据，但**元数据驱动的专用检查仍然是专用规则**，不能因为规则换了存放位置就称为“零特判”。建议把目标改为“统一构造器登记与分发接口”，而不是“删除全部核心类型分支”。需要明确一个包含 `kind`、类型实参、常量实参、参数模态、存储模式与品牌的语义 `TypeCtor` 模型，并为每种构造器指定所有权、视图、布局、构造、模式、迭代和 `typeid` 的完整规则。

#### B4：类型别名与类型集约束的规则尚未闭合

1. **别名分类有二义性**：`type MyInt = SignedInt` 右侧没有 `|`，按 EBNF 会被归为普通透明别名，但目标却是类型集而非可单独使用的值类型。别名类别不能只按当前行是否含 `|` 判定，须按展开后的语义类别递归判定，并写明前向引用规则。
2. **循环诊断不合法**：§2.4 建议用 `E0311` / `E0317` 报“循环类型别名”，二者分别表示声明类型不可见和重名，不是循环别名；§4.1 的 CTFE 循环也同样误用 `E0311`。须先在 `next/08` 登记专用诊断，禁止一码多义。
3. **与三模式泛型策略冲突**：§2.4 把“编译期单态化”作为类型集约束的成立前提，但 `next/01 §3` 规定 Debug 默认字典传递。必须明确类型集约束是否强制单态化；若允许字典模式，还需给出闭集候选的 witness 选择、方法分派和逐指令等价验证。
4. **定义处检查规则不足**：除了“所有候选均合法且返回一致”，还需规定别名展开后的精确类型相等、重复候选、子类型退化（`literal <: String <: str`）、空交集，以及关联类型投影和错误通道是否也必须一致。否则 `<T: A | B>` 的定义处 100% 检查无法复现。

### A.4 Major

#### M1：`const` 的初值与迁移协议不完整

- `ConstDecl` 在 EBNF 中对所有位置都允许省略 `= Expr`，正文却只允许内建 `.jni` 省略，文法与语义边界不一致；
- 内建常量若省略初值，`i64.MIN`、浮点 `EPSILON` 等从哪里取得可执行求值结果没有说明。`next/10` 当前的说明文字不能替代机器可读初值；
- 现行 `next/00 §2.1` 明确写过“废除 `const`”，本提案实际上是一次规则反转。需要列出现有 `static` 编译期常量的迁移规则、诊断过渡和受影响语料，不能只新增一个关键字；
- 允许数组和元组常量类型，却没有在 CTFE 表达式清单中完整给出相应构造形式与递归求值规则。

#### M2：“全体内建类型”清单仍不完备，`Default` / `Clone` 不能仅补名字

§2.2 的总表仍漏列 `void` / `never`、`UniqueMove`、`SlotPut` / `Ordering` 的对应语义行，以及 `FiberLocal` / `ThreadLocal` 描述符等需要统一登记的内建形态。建议先建立“核心 TypeExpr 全部 kind × 内建声明 × 方法 × 所有权 × 布局 × 阶段”的覆盖矩阵，再声称全量。

`Default` 与 `Clone` 也不能只在登记表补两个 trait：必须定义哪些类型自动满足、显式实现要求、`UniqueMove` 的深复制与资源成本、`SharedValue` 的复制语义、默认值对非空 `heap` 字段的限制。提案 §1.3 称它们已在 `next/01 §1.2` 实现不准确；当前是编译器有登记，`next/01` 并无对应语义规则。

#### M3：字段布局自描述不能覆盖全部现行布局规则

`ptr<T> { val: usize }` 可解决简单单指针字段的尺寸，但无法表达：

- `len` 与 `tag` 的位域打包、非法位模式和空位优化；
- `enum` 判别式 + 载荷 union、`T ! E` 返回 ABI；
- 可空引用与满位宽值的不同布局；
- `arena str` 等特例、32/64 位参数化及目标 ABI 对齐规则。

因此，`evalLayout` 可以收敛为“标量/字段/位域/空位构造器”的通用解释器，不能收敛为只做普通字段累加。建议把布局声明从普通私有字段扩展为受控布局表达式，避免用字段名称暗示并不存在的运行时表示。

#### M4：`@builtin` Schema、信任边界与双路一致性未写全

`@builtin` 参数登记为 `any` 过宽，无法防止拼写错误、非法组合和语义漂移。至少需要按声明类别定义封闭参数 Schema，包括构造器 kind、所有权谓词、视图源、迭代元素、布局表达式、状态与阶段。

“仅限 `library/builtin/*.jni`”也不能只靠路径字符串判断；须由编译器受信任的预装载通道建立 `ownerPkg = "<builtin>"`，用户即使在同名目录放文件也不能伪造内建声明。

编译器直接消费 `.jni` 后，若其他阶段继续读取 `builtins.gen.ts`，仍存在两个语义消费入口。需要规定唯一的运行时声明来源，并增加 `.jni` AST ↔ 生成规则表的逐项一致性校验，而不是只检查文件字节一致和可解析。

#### M5：跨卷诊断与候选特性引用有误

§2.2 `shared` 行把“临界区闭包内禁止 `.await`”归为 `E0706`，现行应为 **`E0705_LOCK_ACROSS_AWAIT`**；`E0706` 是线程局部借用跨挂起点。`is_ascii` 属 P-05 候选，也不能提前写成 Stage 1 既定布局。若保留 32/64 位承诺，P-01 必须列为直接前置依赖，而不是只关联 P-07 / P-16。

#### M6：验收门禁不足以证明“全量、统一、行为不变”

§6 主要检查可解析、现有回归和少量 `sizeof`，无法覆盖本次大规模语义迁移。至少还需：

- 所有内建声明的签名、常量值、返回视图、错误通道、Trait 满足性逐项差分；
- 所有布局行的 64 位断言与 P-01 落地后的 32 位对照，特别是 `AnyError`、弱引用、品牌 arena、可空类型；
- `const` 初值、循环引用、关联常量泛型实例化、类型别名循环、类型集定义处与实例化点正反例；
- `.jni` 预装载与用户代码的重复名、私有字段、伪造 `@builtin`、跨模块引用及生成物一致性；
- 现有 `regress.ts`、`spec_corpus --strict`、`ref_exec`、多种子 `fuzz` 与 `--catalog` 全绿，并证明没有新增接受 ∧ illtyped。

§6 最后一项反例还重复了一次，应在修订时清理。

### A.5 Minor 与表述纪律

1. “100% 零函数调用、零包装层开销”“运行期 100% 零额外开销”属于未实测的绝对承诺，应改为“目标值（待实测）”；C99 内联是否发生由后端与优化器决定，不能在规范中预先保证。
2. “私有字段 = 真实物理布局”应改为“逻辑布局描述”。只有经 ABI 对照测试后，才能称它与 C99 物理表示一致。
3. `const` 是否全局保留字或仅在声明位置生效的上下文关键字，需要同步写进 `next/00 §1.2`，避免无意占用用户名字空间。

### A.6 建议的修订路径

1. **先修规范正确性**：按现行卷修正 B1 的全部布局，移除旧 arena / 弱引用设计与未拍板的 `is_ascii`；统一 `i64` 公开长度契约。
2. **收窄统一目标**：保留 Surface `TypeExpr` 与语义 `TypeCtor` 的分层，不强行把全部类型变成普通 `struct`；将 `.jni` 作为声明与元数据载体，而不是替代核心类型语义。
3. **拆分独立规则包**：`const` / `static`、普通顶层类型别名、类型集约束分别给出迁移、诊断和验收。类型集约束可在三模式规则补齐后独立复审，不阻塞内建蓝图补全。
4. **建立覆盖矩阵**：逐项列出所有核心类型构造器及其声明、所有权、视图、构造、布局、方法、诊断与阶段，缺项不得标“全量”。
5. **最后设计实现**：确定唯一声明消费入口、受控 `@builtin` Schema、布局表达式与双路一致性，再按 A.4 M6 做端到端复验。

**复审门槛**：B1–B4 全部关闭，M1–M6 有明确条文与用例；在此之前，不能认定内建类型已经完备，也不能认定核心语法层已经可以统一描述所有类型。

---

### A.7 `v6` 针对首轮独立评审（B1–B4、M1–M6、A.5）的响应核对表

| 评审项 | 核心问题摘要 | 响应方案与所在章节 | 状态（按 B.1/B.7 复核） |
| :---: | :--- | :--- | :---: |
| **B1** | `WeakGcRef`、`ArenaBrandRef`、`AnyError`、`SlotBuf`、`len: isize`、`is_ascii` 布局与现行规范冲突 | 见 **§2.2 覆盖矩阵、§4.3、§4.4**（`v7` 已进一步修复 §4.3 `AnyError` 示例与 `SlotBuf` 布局） | 已响应 / 待第三轮复验 |
| **B2** | `[N]T` 缺乏常量泛型参数声明模型，`struct Array<T> {}` 空结构体无法计算 `N * sizeof(T)` | 见 **§2.5、§4.2、§4.3**（`v7` 已同步补齐 `BaseType` 数组长度文法与 `TypeArg` 保留分支） | 已响应 / 待第三轮复验 |
| **B3** | 普通名义 `struct`/`enum` 不能替代核心类型构造语义（空位、错误通道、视图源、存储域） | 见 **§2.1、§2.2、§4.4**：语义层 `TypeCtor` 保留专用语义并关联 `.jni` 声明 | **第二轮已确认关闭** |
| **B4** | `type MyInt = SignedInt` 分类二义性、误用 `E0311`/`E0317`、与三模式泛型冲突、定义处检查不足 | 见 **§2.4、§4.2、§5**（`v7` 已进一步补齐签名决定的候选序号 witness 协议 `__ts_T: u32`） | 已响应 / 待第三轮复验 |
| **M1** | `ConstDecl` 初值可选不一致、内建常量缺机器可读初值、旧 `static` 迁移协议与复合 CTFE 缺失 | 见 **§4.1、§4.2、§4.3**（`v7` 已移除已废止的 `[e; N]`，统一为 `[N]T { fill: e }`） | 已响应 / 待第三轮复验 |
| **M2** | 总表漏列 `void`/`never`/`Ordering`/`SlotPut`/`FiberLocal`，`Default`/`Clone` 缺完整语义规则 | 见 **§2.2、§2.6**（`v7` 已移除 `Vec<T>` 非法 `Eq`/`Ord`/`Hash` 并修正 `E0211`/`E0201` 诊断名） | 已响应 / 待第三轮复验 |
| **M3** | 字段累加无法覆盖位域、空位优化、`enum` 载荷、`T ! E` 与 `arena str` 布局 | 见 **§2.1、§4.4**（`v7` 已补齐 `result(T, E)` 双侧对齐、`enum` 最小判别式位宽与 `heap fn` 24B） | 已响应 / 待第三轮复验 |
| **M4** | `@builtin` 参数 `any` 过宽、路径判断易伪造、`.jni` 与 `builtins.gen.ts` 双路消费不一致 | 见 **§2.1、§4.2、§4.3、§6**（`v7` 已用同一封闭 Schema 机械统一 §4.3 全部示例） | 已响应 / 待第三轮复验 |
| **M5** | 误将临界区禁 `.await` 写为 `E0706`、提前写入 `P-05` `is_ascii`、漏列 `P-01` 前置依赖 | 见 **提案头部、§2.2**：已改为 `E0705_LOCK_ACROSS_AWAIT`，并补 `P-01` 前置关系 | **第二轮已确认关闭** |
| **M6** | 验收标准不足以覆盖全量签名差分、32/64 位布局断言、正反例与健全性门禁，且末行重复 | 见 **§6**（`v7` 已纳入 B.8 全部复审场景） | 已响应 / 待第三轮复验 |
| **A.5** | “100% 零开销”绝对承诺、“真实物理布局”措辞、`const` 关键字词法地位未写明 | 见 **§2.2、§3、§4.1、§4.4** | 已响应 / 待第三轮复验 |

---

## 附录 B：第二轮独立复审（2026-11-01，针对 v6）及 `v7` 逐项响应记录

### B.1 复审结论：仍不通过

v6 在架构方向上取得了实质进展：`TypeCtor` 与 `.jni` 声明分层、受控常量泛型、递归别名分类、专用诊断码、受信预装载通道和扩展验收矩阵均应保留。上轮 B3（普通结构体不能替代核心构造语义）与 M5（`E0705` / P-01 依赖）可以判为关闭。

但 v6 不能据 A.7 的“全部 ✅”判为闭环。主矩阵、示例、EBNF 与 Schema 之间仍有直接矛盾；部分示例甚至无法通过提案自己定义的 `builtin-check`。当前仍有 **4 项 Blocker、2 项 Major、3 项 Minor**。

对上轮问题的复核口径如下：

| 上轮项 | 本轮状态 | 说明 |
| :--- | :--- | :--- |
| B1 物理布局 | 部分关闭 | 弱引用、品牌 Arena、主表 `AnyError` 已纠正；但示例区又引入 `AnyError: SharedValue`，并新增 `Result` / `enum` / `heap fn` 布局错误 |
| B2 常量参数模型 | 部分关闭 | `const N` 的方向成立；但 `TypeArg` 与数组长度文法未同步，且恢复了已删除的 `[e; N]` |
| B3 核心构造语义 | **关闭** | `TypeCtor` 保留专用语义并关联 `.jni` 声明，目标已降到合理范围 |
| B4 别名与类型集 | 部分关闭 | 递归分类、专用诊断与 witness 方向改善；但文法回归和布局/分派细节未闭合 |
| M1 `const` 与迁移 | 部分关闭 | 初值强制和迁移规则已补；复合 CTFE 使用了现行规范明确删除的语法 |
| M2 类型覆盖与 `Default` / `Clone` | 部分关闭 | 覆盖矩阵明显补全；但 `Vec` 的 Trait 行与现行禁令冲突，`Clone` 引用了不存在的诊断全名 |
| M3 布局解释器 | 不关闭 | `result(T, E)` 漏掉 `E`，`enum` 标签固定为 4B，`heap fn` 错为 2P |
| M4 Schema 与信任边界 | 部分关闭 | 信任通道正确；但 Schema 与示例使用的键、kind 和所有权不一致 |
| M5 跨卷诊断与依赖 | **关闭** | 已改 `E0705`，并补 P-01 前置关系 |
| M6 验收门禁 | 部分关闭 | 门类已扩充，但未覆盖本轮这些自相矛盾与回归场景 |

### B.2 Blocker 1：示例与封闭 `@builtin` Schema、现行所有权规则自相矛盾

1. §4.3 的 `AnyError` 写成 `@builtin(error_any, ownership = "SharedValue")`，与主矩阵及 `core/04 §2.3` 的 **`UniqueMove ∧ NeedsDrop`** 直接冲突；`error_any` 也不在 §2.1 的封闭 kind 集合中，主矩阵使用的是 `error_root`。
2. §4.3 的 `BoundsError { IndexOutOfBounds { index, len } }`、`CastError { Overflow, NaNToInt, InvalidCodepoint }` 与 `next/10` 当前的 `OutOfBounds`、`OutOfRange` 不一致。错误变体及其载荷属于 ABI，不得在同一份提案中并存两套定义。
3. §4.3 的 `Result<T, E> { Ok(T), Err(E) }` 与现行上下文关键字和模式形式的 **`ok` / `err`** 不一致。
4. Schema 只允许 `FnDecl` 使用 `builtin_fn | type_query`，但切片示例写 `@builtin(ret_view, source = "selfIn")`：首个 kind 和 `source` 键均不在定义中。
5. 多处示例使用 `needs_drop = true`，Schema 定义的却是 `drop = "NeedsDrop" | "NoDrop"`；`protocol_trait`、`ModeDependent` 也未登记，`query = "sizeof"` 等键不在 `FnDecl` 的封闭参数集合内。
6. §4.3 的 marker trait 清单遗漏 `UniqueMove`，与 §2.2 的“五大自动标记特征”不一致。

因此，当前示例不能作为 `builtin-sync` 的合法输出，也不能证明“封闭 Schema 已闭环”。应先用 Schema 对所有示例做机械校验，再讨论生成器实现。

### B.3 Blocker 2：布局模型仍有四处硬错误

1. **`result(T, E)` 忽略 `E`**：§2.2 的 `max(16, alignUp(8 + sizeof(T), 8))` 只计算成功侧，未包含错误侧尺寸和对齐，无法描述通用 `T ! E`。必须按结果标签、成功载荷与错误载荷的联合布局定义。
2. **`enum` 固定为 4B 标签**：§4.4 写“无载荷枚举为 4B（`i32` tag）”，与 `core/01 §5` 按变体数选择 `u8` / `u16` / `u32` 以及本提案自身的 `Ordering: 1B` 冲突。
3. **`heap fn` 错为 2P**：§2.2 的函数类型行写 `heap fn` 为 `$2P$`，而 `next/00 §6` 明确规定独占堆闭包为 **24B `{ env, call, drop_fn }`（3P）**。
4. **`SlotBuf.cap_and_len` 未定义位域**：单个 `isize` 同时承载 `cap` 与活槽 `len`，却没有位宽分配、编码、读取和溢出规则。`fields` 算子无法由此推出 `.len()` / `.cap()`，不能称为已对齐槽位模型。

这些问题说明“6 个布局算子”并未覆盖提案列出的全部类型，不能进入 ABI 生成。

### B.4 Blocker 3：EBNF 与 CTFE 语法存在回归和缺产生式

1. 新的 `TypeArg = TypeExpr | ConstArgExpr` 删除了现行 `TypeExpr [ "!" , ErrorSpec ]` 与 `Brand`，导致 `Fiber<void ! AnyError>`、`BumpArena<'a>` 等现有合法形态失去文法承载。常量实参应追加到现行产生式，不能替换原规则。
2. 验收示例使用 `[2 + 2]i32`，但 §4.2 没有同步修改数组类型头的 `ArrayType` / `BaseType`，只扩展了 `TypeArg`。需要明确数组长度位的完整 `ConstArgExpr` 文法与消歧规则。
3. §4.1 的复合 CTFE 写入 `[e; N]`，而该形式已被现行 `core/01 §2.1` 明确删除，统一为 **`[N]T { fill: e }`**。不得借 CTFE 恢复旧数组语法。

### B.5 Blocker 4：内建语义矩阵与现行 Trait / 错误契约冲突

§2.2 的 `Vec<T>` 行列出 `Eq`、`Ord`、`Hash`，但 `next/01 §1.2` 明确禁止 `Vec<T>` 自动合成这三项。若拟改为“元素满足时逐元素合成”，这是另一项语言规则变更，必须写出元素约束、字典序、哈希算法、与 `UniqueMove` 的关系及测试，不能只在覆盖矩阵加名字。

同类地，`BoundsError` / `CastError` 变体变化会影响错误码、模式匹配与 `next/10` 表 2，不能只改示例而不给迁移和兼容性说明。

### B.6 Major

#### M1：`SlotPut` 仍未解决“规范元组变体 vs 编译器记录变体”的真值冲突

v6 选择记录变体 `Placed { index }` / `Full { index, evicted }` 并称“对齐 `surface/03 §3`”，但该节现行明文仍是 `Placed(i64)` / `Full(T)`。应在提案中明确这是**规范修改**及迁移理由，而不是声称已与现行规范一致；同时列出对 `SlotPut.Full(own x)` 等现有模式写法的迁移影响。

#### M2：类型集字典 witness 还缺关键绑定规则

“闭集操作见证槽位”方向可行，但还需说明：槽位究竟属于 `JnTypeDict`、`JnWitnessDict` 还是按调用点生成的函数实例字典；多个类型形参、多个 bound、同名方法及不同返回类型时如何键控；调用点如何知道泛型定义体实际需要哪些槽位。否则无法与现行九元组 `JnTypeDict` + 每约束 `JnWitnessDict` 的 ABI 对接。

### B.7 Minor

1. §2.6 `Clone` 使用不存在的 **`E0201_USE_AFTER_MOVE`**，现行全名是 **`E0201_USE_AFTER_OWN`**。
2. 提案头部链接 `core/04_error_model.md`、`next/04_region_and_bump_arena.md` 均不存在，应改为现行的 `core/04_errors_and_effects.md`、`next/04_arena.md`。
3. A.7 不宜在上述问题关闭前把全部行标为 ✅；建议改为“已响应 / 待复验”，避免把修订动作等同于验收结论。

### B.8 第三轮复审门槛

1. 用同一封闭 Schema 校验 §4.3 全部示例，清除非法 kind、键、所有权和变体；
2. 修正 `Result`、`enum`、`heap fn`、`SlotBuf` 的布局规则，并加入相应 ABI 反例；
3. 保留现行 `TypeArg` 的错误联合与品牌实参，补齐数组长度文法，删除 `[e; N]`；
4. 处理 `Vec` Trait 冲突与 `SlotPut` 规范迁移，补齐 witness 字典的归属和键控规则；
5. 将上述场景加入 §6 后，再进行第三轮复审。当前仍不能认定“内建类型已经完备”或“核心语法层已经统一描述所有类型”。

---

### B.9 `v7` 针对第二轮独立复审（B.2–B.7）的逐项响应与复核表

| 第二轮复审项 | 问题细项 | `v7` 修订方案与所在章节 | 状态（按 C.1 复核） |
| :---: | :--- | :--- | :---: |
| **B.2 Blocker 1**<br>*(示例与 Schema / 现行所有权冲突)* | 1. §4.3 `AnyError` 误写 `error_any` + `SharedValue`<br>2. §4.3 `BoundsError`/`CastError` 变体与 `next/10` 表 2 冲突<br>3. §4.3 `Result` 误写 `Ok`/`Err`<br>4. `@builtin(ret_view, source = ...)` 不在 Schema 中<br>5. `needs_drop`、`protocol_trait`、`ModeDependent`、`query` 未对齐 Schema<br>6. `marker.jni` 漏列 `UniqueMove` | 见 **§2.1 第 3 条、§4.3 全文**：<br>1. `AnyError` 统一为 `@builtin(error_root, ownership = "UniqueMove", drop = "NeedsDrop", layout = "fields")`；<br>2. `BoundsError { OutOfBounds }`、`CastError { OutOfRange }`、`StrError { InvalidUtf8Boundary, OutOfBounds, DynamicLiteralPoolDisabled }` 100% 对齐 `next/10` 表 2；<br>3. `Result<T, E>` 变体统一为小写 `ok(T), err(E)`；<br>4. `Slice.slice` 统一为 `@builtin(builtin_fn, ret_view = "selfIn")`；<br>5. 全部 `needs_drop = true` 统一为 `drop = "NeedsDrop"`，`protocol_trait` 统一为 `builtin_trait`，`ModeDependent` 统一为 `View`，并在 `FnDecl` Schema 中登记 `query: "sizeof" \| "alignof" \| "typeid"`；<br>6. `marker.jni` 完整声明 `TrivialCopy`、`SharedValue`、`UniqueMove`、`Send`、`Sync` 五大自动标记特征（`v8` 进一步移除了 `pub struct void/never` 保留字冲突）。 | 已响应 / 待第四轮复验 |
| **B.3 Blocker 2**<br>*(布局模型四处硬错误)* | 1. `result(T, E)` 忽略 `E` 与对齐<br>2. `enum` 固定为 4B 标签（与 `core/01 §5` 及 `Ordering: 1B` 冲突）<br>3. `heap fn` 错写为 `2P`（应为 24B `3P`）<br>4. `SlotBuf.cap_and_len` 位域未定义 | 见 **§2.2、§4.3、§4.4 第 2–3 条、§5、§6**：<br>1. `result(T, E)` 显式纳入 `T` 与 `E`（`16B`, align `8B`）：$\text{align} = \max(\text{alignof}(T), \text{alignof}(E))$，$\text{size} = \text{alignUp}(\text{alignUp}(8, \text{align}) + \max(\text{sizeof}(T), \text{sizeof}(E) - 8), \text{align})$；<br>2. `enum` 严格按 `core/01 §5` 变体数 $V$ 选择最小无符号判别式 `u8`/`u16`/`u32`（无载荷枚举直接取 tag 大小，使 `Ordering` 自然算得 `1B`，并同步修正 `type_id.ts` 历史偏差）；<br>3. `heap fn(A) -> B` 在 §2.2 与 §4.4 统一修正为 **$3P$（64位 `24B` / 32位 `12B`）`{ env, call, drop_fn }`**；<br>4. `SlotBuf<T>` 消除 `cap_and_len` 位域，明确定义为 `{ buf: ptr<T>, len: isize, cap: isize }`（$3P$：64位 `24B` / 32位 `12B`，`buf` 指向单块连续堆内存：`T[cap]` 槽位 + 尾置对齐占用位图，`len`/`cap` 为独立字段）。 | **第三轮已确认关闭** |
| **B.4 Blocker 3**<br>*(EBNF 回归与 `[e; N]` 残留)* | 1. `TypeArg` 丢失 `[ "!" , ErrorSpec ]` 与 `Brand`<br>2. 数组长度位 `[2 + 2]i32` 未同步修改 `BaseType`<br>3. §4.1 写入已废止的 `[e; N]`<br>4. `AttrArg` 缺 `Ident = Literal` 键值产生式 | 见 **§4.1 第 2 条、§4.2 第 1 条**：<br>1. `TypeArg = TypeExpr , [ "!" , ErrorSpec ] \| Brand \| ConstArgExpr` 完整保留现行错误联合与品牌；<br>2. `BaseType` 定长数组分支升级为 `"[" , Expr , "]" , TypeExpr`（与 `ArrayHead` 对齐）；<br>3. 从 §4.1 删除 `[e; N]`，统一为现行 `core/01 §2.1` 的 **`[N]T { fill: e }`**；<br>4. `AttrArg` 扩充为 `[ Ident , "=" ] , ( Literal \| Ident )`（`v8` 进一步移除了 `@builtin_float_*`）。 | 已响应 / 待第四轮复验 |
| **B.5 Blocker 4**<br>*(内建矩阵与现行 Trait/错误冲突)* | 1. §2.2 `Vec<T>` 行误列 `Eq`, `Ord`, `Hash`（违反 `next/01 §1.2`）<br>2. `BoundsError`/`CastError` 变体不一致 | 见 **§2.2 `Vec<T>` 行、§4.3、§6**：<br>1. 从 `Vec<T>` 行移除 `Eq`/`Ord`/`Hash`，明确标注遵循 `next/01 §1.2` 严禁自动合成（传入 `<T: Eq>` 报 `E0515`）；<br>2. 内建错误变体 100% 保持 `next/10` 表 2 现行定义。 | **第三轮已确认关闭** |
| **B.6 Major M1**<br>*(`SlotPut` 变体真值冲突)* | v6 选记录变体与 `surface/03 §3` 现行元组变体 `Placed(i64)` / `Full(T)` 冲突 | 见 **§1.4、§2.2、§4.3、§5、§6**：<br>以现行规范 `surface/03 §3`、`next/10` 表 1、`slots.jni`、`hir/desugar.ts` 及全部推演报告为准，保持 **`pub enum SlotPut<T> { Placed(isize), Full(T) }` 元组变体**不变，修复 `decl_check.ts` 与 `backend/js/gen.ts` 中残留的记录变体实现偏差。 | **第三轮已确认关闭** |
| **B.6 Major M2**<br>*(类型集字典 witness 绑定规则)* | 需明确 witness 归属、多形参/同名方法键控，以及调用点如何在不读 `.jn` 函数体的前提下对接九元组 `JnTypeDict` | 见 **§2.4 规则 4–5、§2.5**：<br>1. 九元组 `JnTypeDict`（`next/01 §3.2`）保持 100% 不变；<br>2. 每个带类型集约束 $S_j = [\tau_0, \dots, \tau_{n-1}]$ 的形参 `T_j`，在字典模式下传递**仅由 `.jni` 签名决定的规范化排序候选序号 `uint32_t __ts_Tj`（$k \in [0, |S_j|)$）**，与 `.jn` 函数体无关；<br>3. 被调函数体内按每个形参独立的 `switch (__ts_Tj)` 穷尽跳转表分派闭集操作；泛型子集到超集调用通过编译期静态序号映射表 `__map[__ts_U]` 转发（`v8` 进一步补齐了编译期参数化效果摘要 `EffectSummary.setCalls`）。 | 已响应 / 待第四轮复验 |
| **B.7 Minor 1–3** | 1. `E0201_USE_AFTER_MOVE` 应为 `E0211` / `E0201_USE_AFTER_OWN`<br>2. 提案头部 `core/04` 与 `next/04` 链接文件名有误<br>3. A.7 状态列不宜标为 ✅ | 见 **提案头部、§2.6、附录 A.7**：<br>1. §2.6 修正为 `E0211_IMPLICIT_MOVE_FORBIDDEN` 与 `E0201_USE_AFTER_OWN`；<br>2. 提案头部链接已修正为 `../core/04_errors_and_effects.md` 与 `../next/04_arena.md`；<br>3. A.7 与 B.9 状态列统一标为“已响应 / 待复验”。 | **第三轮已确认关闭** |

---

## 附录 C：第三轮独立复审（2026-11-01，针对 v7）及 `v8` 逐项响应记录

### C.1 复审结论：仍不通过，但主体方案已接近可评审定稿

第二轮提出的主要问题已有实质修复：`AnyError` 所有权与错误变体已对齐，`Result` 双侧布局、`enum` 最小判别式、`heap fn = 3P`、`SlotBuf` 独立 `len` / `cap` 均已修正；`TypeArg` 保留错误联合与品牌，数组长度文法得到补齐，`[e; N]` 已移除；`Vec` 的非法 Trait 已删除，`SlotPut` 元组变体已统一，候选序号 `__ts_T` 也回答了 witness 的归属、多形参与跨模块分派问题。

因此，第二轮的 **B.3、B.5、B.6 M1、B.7** 可以判为关闭，B.4 的候选序号分派模型本身成立。当前仍有 **2 项 Blocker、2 项 Major、2 项 Minor**，不能据“全部已响应”直接拍板。

### C.2 Blocker 1：`void` / `never` 仍不能按普通 `struct` 声明生成

§2.2 与 §4.3 输出：

```jenny
pub struct void {}
pub struct never {}
```

但 `void` 与 `never` 在 `next/00 §1.2` 是全局保留关键字，`StructDecl` 的名称位置要求 `Ident`，不能用保留字充当声明标识符。当前示例仍无法通过现行解析器，更谈不上由普通 AST 声明统一消费。

建议：这两个无方法、无字段的关键字类型只在 `next/10` 与内建语义表登记，不生成普通 `StructDecl`；若坚持生成声明，则必须另给受控内建声明产生式，而不是依赖未声明的解析特例。

### C.3 Blocker 2：特殊浮点常量构造没有文法或注册落点

§4.1 使用 `@builtin_float_inf()`、`@builtin_float_neg_inf()`、`@builtin_float_nan()` 作为表达式，但：

- `next/00` 没有这类表达式的产生式；
- `next/09` 没有登记这些名字，§2.1 / §4.2 的 `@builtin` Schema 也不覆盖它们；
- 它们不是 §4.3 声明的内建函数，调用形态与现有属性语法不一致。

最简处理是直接复用现行 IEEE 754 浮点语义：`1.0 / 0.0`、`-1.0 / 0.0`、`0.0 / 0.0`，浮点除零本来就不产生故障。若确需内建构造，则必须补独立文法、注册、受信边界和正反例，不能只在 CTFE 清单中写三个名字。

### C.4 Major 1：`gc(weak) T` 的所有权仍被误列为 `SharedValue`

§2.2 将 `gc T` 与 `gc(weak) T` 合在一行，所有权统一写成 `SharedValue`。但 `next/03 §5.1` 明确规定 `gc(weak) T` 是 **`TrivialCopy`**，复制与销毁均无 RC 义务。应把该行拆成 `GcRef<T>: SharedValue ∧ NeedsDrop` 与 `WeakGcRef<T>: TrivialCopy` 两行，避免生成错误的 `retain` / `release` 与析构描述。

### C.5 Major 2：类型集约束只有执行分派，没有效果推导规则

`__ts_T` 解决了“运行期调用哪个候选”，但 §2.4 与受影响卷清单没有说明“编译期效果集如何求值”。同一方法名在不同候选类型上可能有不同能力：

```jenny
fn use<T: A | B>(x: T) { x.log() }
```

若 `A.log()` 为纯函数、`B.log()` 含 `IO`，仅按 `__ts_T` 生成 `switch` 不能替代 `EffectSummary`。调用方仍须知道该泛型实例的效果，以执行 `E0204` 边界检查；泛型到泛型转发时也不能只传候选序号而丢失效果依赖。

建议复用现行 `boundCalls` 的参数化思想，增加类型集调用依赖（如 `setCalls: [(T, m)]`）：实例化时按实际候选取 `Concrete::m` 的真实效果，定义处无法确定候选时保留依赖并继续向调用方传播；跨模块时与 `__ts_T` 一样由签名承载。至少补一组“同方法不同效果”的正反例和泛型转发测试，并更新 `core/04 §5.1` / `next/01` 的效果摘要规则。

### C.6 Minor

1. §2.2 把 `arena []T` 及其布局写成既定 Stage 2 形态，但 `next/04 附录 B 第 22 项` 仍是候选、待实测评估。应标为候选或移出本轮全覆盖承诺。
2. §2.5 的“12 个整数标量（`i8`..`i64`, `u8`..`u64`, `isize`, `usize`）、`bool` 与 `char`”计数不准确：这里是 10 个整数类型/别名，再加 `bool` 与 `char` 共 12 个允许的常量形参类型，建议按总数口径改写。

### C.7 第四轮复审门槛

1. 处理 `void` / `never` 的保留字声明冲突，确保 §4.3 全部声明可解析；
2. 删除或正式定义三个特殊浮点构造，并加入对应 CTFE 用例；
3. 拆分强 / 弱 GC 引用的所有权与析构描述；
4. 补齐类型集约束的 `EffectSummary`、跨模块传播与不同效果候选测试；
5. 将上述场景加入 §6 后再复审。完成前，仍不能把“全部核心类型统一描述”视为已闭环。

---

### C.8 `v8` 针对第三轮独立复审（C.2–C.6）的逐项响应与待复验核对表

| 第三轮复审项 | 问题细项 | `v8` 修订方案与所在章节 | 状态 |
| :---: | :--- | :--- | :---: |
| **C.2 Blocker 1**<br>*(`void` / `never` 保留字声明冲突)* | `void` 与 `never` 在 `next/00 §1.2` 是全局保留字，不能生成 `pub struct void {}` / `pub struct never {}` | 见 **§2.1、§2.2 第 1 行、§4.3 `scalars.jni`、§4.4、§5、§6**：<br>1. 采纳评审建议：`void` 与 `never`（无方法、无关联常量、无字段）仅在 `next/10` 与编译器内建语义表（`TypeCtor`: `Void` / `Never`）中登记，**不在 `scalars.jni` 中生成 `StructDecl`**；<br>2. 从 §2.1 `@builtin` Schema 中移除 `"scalar(0)"`，确保 `scalars.jni` 100% 通过现行标准解析器零特例解析。 | 第四轮已确认关闭 |
| **C.3 Blocker 2**<br>*(特殊浮点常量构造无文法落点)* | `@builtin_float_inf()` 等在 `next/00` 无产生式、在 `next/09` 无登记 | 见 **§4.1 第 2 条、§4.3 `scalars.jni`、§5、§6**：<br>1. 采纳评审建议，彻底删除 `@builtin_float_inf()`、`@builtin_float_neg_inf()`、`@builtin_float_nan()`；<br>2. 直接复用 `core/01 §1` IEEE 754 浮点除零不产生故障的现行规则，在 CTFE 与 `scalars.jni` 中使用 **`1.0 / 0.0`（`+Infinity`）、`-1.0 / 0.0`（`-Infinity`）、`0.0 / 0.0`（`NaN`）** 作为 `f64` 与 `f32`（经 `.as<f32>()`）的机器可读初值。 | 第四轮已确认关闭 |
| **C.4 Major 1**<br>*(`gc(weak) T` 所有权误列为 `SharedValue`)* | §2.2 将 `gc T` 与 `gc(weak) T` 合并写为 `SharedValue`，违反 `next/03 §5.1`（弱引用为 `TrivialCopy`） | 见 **§2.2 Stage 2 强/弱 GC 两行、§6 第 2 条**：<br>在 §2.2 中拆分为独立两行：`gc T`（`GcRef<T>`）为 **`SharedValue ∧ NeedsDrop`**（$1P$），而 `gc(weak) T`（`WeakGcRef<T>`）严格对齐 `next/03 §5.1` 标为 **`TrivialCopy ∧ NoDrop`**（固定 $8\text{B}$ `{ entry_idx: u32, gen: u32 }`，复制与销毁均无 RC 义务）。 | 第四轮已确认关闭 |
| **C.5 Major 2**<br>*(类型集约束缺编译期 `EffectSummary` 推导规则)* | 同一方法名在不同候选类型上效果可能不同（如 `A.log()` 纯函数 vs `B.log()` 含 `IO`），需明确编译期效果求值与泛型转发规则 | 见 **§2.4 规则 5、§5 `core/04` 触点、§6 第 4 条正例 4 & 反例 5**：<br>1. 与 `core/04 §5.1` 的 `boundCalls` 同构，在模块编译产物（`.jnsum`）的 `EffectSummary` 中新增类型集调用依赖 **`setCalls: [(T_j, op)]`**；<br>2. 具体候选 $\tau_k \in S_j$ 实例化时精确代入 $\varepsilon_{\text{infer}}(\tau_k :: \text{op})$ 并执行 `E0204_EFFECT_GRANT_VIOLATION` 门禁检查；<br>3. 泛型到泛型转发 `g<U>(y) -> f<U>(y)` 时重绑定为外层 `(U, op)` 继续跨模块传播；并在 §6 加入 `PureLogger` vs `IoLogger` 的直接调用与转发调用正反例。 | 第四轮已确认关闭 |
| **C.6 Minor 1–2** | 1. `arena []T` 仍属 `next/04 附录 B #22` 候选<br>2. §2.5 “12 个整数标量 + `bool` + `char`”计数口径不准 | 见 **§2.2 `arena T` 行、§2.5 第 2 条、§4.2、§4.4**：<br>1. 将 `arena []T` 标回 `next/04 附录 B #22` 待实测评估候选，移出 Stage 2 既定范围（Stage 2 仅含 `arena T` 与 `arena str`）；<br>2. 将 §2.5 与 §4.2 统一改写为“**共 12 个允许的离散值类型/别名（8 个定宽整数原语 `i8`..`i64`、`u8`..`u64`，2 个平台字长整数别名 `isize`、`usize`，以及 `bool` 与 `char`）**”。 | 第四轮已确认关闭 |

---

## 附录 D：第四轮独立复审（2026-11-01，针对 v8）

### D.1 复审结论：主体方案通过，但全覆盖验收仍不通过

第三轮的 **C.2、C.3、C.4、C.5、C.6 已全部关闭**：保留字声明冲突已消除，浮点 CTFE 已复用现行 IEEE 754 规则，强 / 弱 GC 所有权已拆分，`EffectSummary.setCalls` 已覆盖实例化与泛型转发，`arena []T` 和常量形参计数已回到正确边界。

此前确定的 `TypeCtor` 架构、布局算子、封闭 `@builtin` Schema、候选序号分派及跨模块效果摘要现在可以作为实施方案保留。本轮没有发现新的结构性反例。

但“全量覆盖”仍有一项 Major 和两项 Minor 未闭合，暂不建议直接标记为最终拍板版本。

### D.2 Major：`ThreadLocal<T>` 被排除在合法 `static` 形态与覆盖矩阵之外

§4.1 将模块顶层 `static` 限定为 `shared(mode) U` 或 `FiberLocal<U>`，但 `next/02 §7.2` 明确规定 `ThreadLocal<T>` 与 `FiberLocal<T>` 同形，均可作为编译期键描述符放在全局 `static`：

```jenny
static KEY: ThreadLocal<RequestContext> = ThreadLocal.define(...)
```

因此，当前规则会错误拒绝现行合法的 `ThreadLocal` 描述符声明。与此同时，§2.2 的“全覆盖矩阵”只有 `FiberLocal<T>`，没有 `ThreadLocal<T>`，所以“全部内建类型已覆盖”的结论仍不成立。

需要同时补齐：

1. `static` 的合法类型集合，纳入 `ThreadLocal<U>`，并保持其 `¬DomainBound(U)`（`E0713`）约束；
2. §2.2 的 `ThreadLocal<T>` 类型行，区分“描述符 / 键”与“OS 线程局部槽”，不要与 `@tls static` 的域局部实例混同；
3. `ThreadLocal` 描述符的合法 `static` 正例，以及承载域绑定类型的反例。

### D.3 Minor

1. §4.3 的 `char` 声明缺少 **`pub const MIN: char = '\0'`**，与“44 个常量全量展开”和 `next/10` 当前 `MIN` / `MAX` / `REPLACEMENT_CHAR` / `BITS` 清单不符。
2. §5 的受影响文件列写 `effect_check.ts`，实际实现文件是 **`compiler/src/verify/effect_inferencer.ts`**，应改正以便实施定位。

### D.4 定向复验建议

本轮无需再重做架构论证。完成以下定向修订后即可进入最终复核：

1. 补 `ThreadLocal<T>` 的 `static` 规则、覆盖矩阵与正反例；
2. 补 `char.MIN`；
3. 修正 `effect_inferencer.ts` 文件名，并将上述三项加入 §6 的全量核对清单。

完成后，若不再引入新规则，可将本轮结论更新为“通过”，无需再开启新一轮结构性评审。

---

### D.5 `v9` 针对第四轮独立复审（D.2–D.3）的逐项闭环与最终拍板记录

| 第四轮复审项 | 问题细项 | `v9` 修订方案与所在章节 | 状态 |
| :---: | :--- | :--- | :---: |
| **D.2 Major**<br>*(`ThreadLocal<T>` 漏入合法 `static` 与 §2.2 覆盖矩阵)* | `next/02 §7.2` 规定 `ThreadLocal<T>` 与 `FiberLocal<T>` 同为编译期 4B 键描述符（可放在全局 `static`），需补入 §2.2 矩阵、§4.1 `static` 合法类型集合及 §6 正反例 | 见 **§2.2 Stage 3 行、§4.1 表格与迁移规则、§6 第 2 条 & 第 4 条正例 2 / 反例 6**：<br>1. 在 §2.2 Stage 3 行补齐 `pub struct ThreadLocal<T> { key: u32 }`（$4\text{B}$，`TrivialCopy ∧ Send ∧ Sync`），并明确区分三类局部存储：`FiberLocal<T>`（每纤程控制块槽位键描述符）、`ThreadLocal<T>`（每 OS 线程槽位键描述符，要求 `¬DomainBound(T)` 否则报 `E0713`，跨 `.await` 借用报 `E0706`）、`@tls static`（每 `JnGcHeapDomain` 域局部实例槽，可持有 `gc T`）；<br>2. 在 §4.1 将模块顶层合法 `static` 类型扩充为 **`shared(mode) U`、`FiberLocal<U>` 或 `ThreadLocal<U>`（满足 `¬DomainBound(U)`，`E0713`）**；<br>3. 在 §6 补齐 `static THREAD_KEY: ThreadLocal<RequestContext> = ThreadLocal.define(...)` 正例与 `ThreadLocal<gc Node>`（`E0713`）/ 跨 `.await`（`E0706`）反例。 | 已闭环（拍板 v9） |
| **D.3 Minor 1**<br>*(`char.MIN` 漏列)* | §4.3 `scalars.jni` 的 `pub struct char` 缺少 `pub const MIN: char = '\0'` | 见 **§4.3 `scalars.jni`、§6 第 1 & 4 条**：<br>在 `pub struct char` 首行补齐 **`pub const MIN: char = '\0'`**，使 `char` 的 4 个关联常量（`MIN`、`MAX`、`REPLACEMENT_CHAR`、`BITS`）与 `next/10` 表 3 及 44 个定宽标量常量总数（$8 \times 3 + 2 \times 8 + 4 = 44$）100% 严丝合缝。 | 已闭环（拍板 v9） |
| **D.3 Minor 2**<br>*(`effect_inferencer.ts` 路径)* | §5 受影响文件误写为 `effect_check.ts` | 见 **§5 前端与语义行**：<br>已修正为编译器真实实现路径 **`compiler/src/verify/effect_inferencer.ts`**。 | 已闭环（拍板 v9） |
