# 编译期常量 `const`、受控常量泛型 `<T, const N: isize>`、顶层类型别名 `type`、泛型类型集约束 `<T: A | B>`、`isize` 长度自适应与内建蓝图直通提案（P-17）

> **状态**：**待复审（v6，2026-11-01，已按独立评审 A.1–A.6 全面闭环 B1–B4 与 M1–M6，并拍板将 `.len()` / `.cap()` / 下标与容器内部长度字段统一为 32/64 位自适应有符号 `isize`：引入受控常量泛型参数 `<T, const N: isize>` 完整表达 `Array<T, const N: isize>`，对齐现行规范全部物理/逻辑布局，收敛为统一语义 `TypeCtor` 分发模型与封闭 `@builtin` Schema，补齐新诊断码 `E0342`–`E0344` 与三模式泛型 witness 规则）**
> **优先级**：**P0（语言基础声明正交化与内建蓝图单一真值源闭环）**
> **建议实施阶段**：**阶段 2 入口（紧随 `S1.5` 之后、与 `P-01`/`P-07`/`P-16` 同批更新 `next/00`、`next/01`、`next/08`、`next/09` 与 `next/10`）**
> **前置与协同提案**：直接建立在 **[`P-14`](./builtin_types_jni_blueprint_proposal.md)**（`next/10` 双路生成）与 **[`P-15`](./operators_and_overloading_proposal.md)**（`@operator` 与 `sizeof`/`alignof`/`typeid`）之上；32/64 位字长参数化与 `isize` 长度契约协同 **[`P-01`](./target_abi_and_32_64_layout_proposal.md)**；Stage 2 CTFE 纯函数扩展协同 **[`P-07`](./compile_time_spin_and_syntax_tail_proposal.md)**。
> **关联规范卷**：[`../next/00_syntax_and_control_flow.md`](../next/00_syntax_and_control_flow.md) §1.2/§2.1/§2.4/§6/§7/附录 A、[`../next/01_traits_and_generics.md`](../next/01_traits_and_generics.md) §1.1/§1.2/§3.1、[`../next/08_diagnostics_registry.md`](../next/08_diagnostics_registry.md)、[`../next/09_attributes_registry.md`](../next/09_attributes_registry.md)、[`../next/10_builtins_registry.md`](../next/10_builtins_registry.md)、[`../core/01_types.md`](../core/01_types.md) §1–§8、[`../core/02_ownership_and_borrowing.md`](../core/02_ownership_and_borrowing.md) §4.4–§4.5、[`../core/04_error_model.md`](../core/04_error_model.md) §1–§2、[`../core/05_storage_classes.md`](../core/05_storage_classes.md) §3/§11/§12.3、[`../surface/03_stdlib_surface.md`](../surface/03_stdlib_surface.md) §2–§5、[`../next/02_concurrency_and_fiber.md`](../next/02_concurrency_and_fiber.md) §1–§6、[`../next/03_gc_and_managed_heap.md`](../next/03_gc_and_managed_heap.md) §5.1、[`../next/04_region_and_bump_arena.md`](../next/04_region_and_bump_arena.md) M-S2

---

## 0. 版本演进摘要

* **v6（2026-11-01，响应独立评审 B1–B4 & M1–M6 结构性修订 + 拍板 `isize` 32/64 位长度自适应）**：
  1. **引入受控常量泛型形参 `<T, const N: IntType>`（关闭 B2）**：在 `TypeParam` 中支持 `const N: isize`（限定整数/`bool`/`char` 离散标量），使定长数组内部泛型类得以完整声明为 **`struct Array<T, const N: isize>`** 与 **`impl<T, const N: isize> Array<T, N>`**（`len(self) -> isize` 直接 `ensures result == N`，零转型）；明确常量实参求值、类型相等、字典传递模式下的值 witness 槽位及受控布局表达式 `layout = "array(T, N)"`；
  2. **100% 对齐现行规范布局，并将 `.len()` / `.cap()` / 下标契约与内部字段统一为 32/64 位自适应有符号 `isize`（关闭 B1 & M5，协同 `P-01`）**：
     * **为什么统一用 `isize`**：既保留 [`core/01` `S1-PATCH-1`](../core/01_types.md) 的**有符号长度安全性**（彻底消除 `0 .. xs.len() - 1` 在空容器上的无符号下溢灾难），又让物理字段与公开 API 在 64 位（`isize = 8B`）与 32 位（`isize = 4B`）平台上 **100% 同构自适应**（`Vec<T>` 在 64 位下为 $3P = 24\text{B}$，在 32 位下自动收敛为 $3P = 12\text{B}$，`.len()` 直接读取 `isize` 字段无需跨位宽扩展或截断）；
     * **对齐其余物理布局**：`WeakGcRef<T>` 修正为 `8B { entry_idx: u32, gen: u32 }`（`next/03 §5.1`）；`ArenaRef<T>` / `ArenaBrandRef<T, 'a>` 修正为 `16B { idx: u32, gen: u32, obj: ptr<T> }` 且 `arena str` 为 `24B`（`next/04` M-S2）；`AnyError` 修正为 `16B { code: u64, payload: i64 }`（`core/04 §2.1–§2.3`）；`SlotBuf<T>` 对齐 `surface/03 §3`（`{ slots: ptr<T>, meta: ptr<usize>, cap_and_len: isize }`）；移除未合入 `P-05` 的 `is_ascii` 假定，改为现行 2-bit `tag` 描述；修正 `shared` 跨 `.await` 诊断码为 **`E0705_LOCK_ACROSS_AWAIT`**；
  3. **确立“语义 `TypeCtor` 统一登记与分发模型 + 受控布局描述算子”（关闭 B3 & M3）**：撤回“把全部核心类型退化为普通 `struct`、仅靠字段累加计算一切布局”的过度简化表述；明确核心类型构造器（`T?`、`T ! E`、`[N]T`、`[]T`、`heap T`、`dyn Trait` 等）在 `.jni` 中以内部泛型类承载签名、契约与封闭 `@builtin(...)` 元数据，在语义层统一映射至 `TypeCtor` 分发接口，由受控布局算子（`fields` / `array(T, N)` / `nullable(T)` / `result(T, E)` / `enum`）精确处理空位优化、位域打包与双寄存器 ABI；
  4. **闭合类型别名、类型集约束与三模式泛型规则（关闭 B4）**：按递归展开后的语义类别区分 `ValueTypeAlias` 与 `TypeSetAlias`（解决 `type MyInt = SignedInt` 二义性）；在 `next/08` 新增专用诊断码 **`E0342_CYCLIC_TYPE_OR_CONST`**（循环类型别名或循环常量）、**`E0343_TYPE_SET_IN_VALUE_POSITION`**（类型集用于值类型位置）、**`E0344_NON_CONST_EXPR`**（非常量初值或非法常量泛型实参）；补齐 `<T: A | B>` 在字典传递模式（`JnTypeDict` 闭集算符/方法函数指针槽）与单态化模式下的完整规则及定义处精确类型相等检查；
  5. **补齐 `const` 迁移协议、全量内建覆盖矩阵、`Default`/`Clone` 语义、封闭 `@builtin` Schema 与验收门禁（关闭 M1, M2, M4, M6, A.5）**。
* **v5（2026-11-01）**：引入内部非公开指针类型 `struct ptr<T> { val: usize }`。
* **v4（2026-11-01）**：补齐模块顶层类型别名 `TypeAliasDecl` 与泛型类型并集约束 `<T: T1 | T2>`。
* **v3（2026-11-01）**：确立 `builtin` 全局名字空间独占（`E0317`）与 `@builtin` 专属属性（用户禁用 `E0112`）。
* **v2（2026-11-01）**：提出“内部非公开泛型类 + 公开语法糖导出”架构与控制流分流表。
* **v1（2026-11-01）**：初版草案，提出 `const` 语法与 `library/builtin/*.jni` 全量声明。

---

## 1. 背景与痛点剖析

在 `S1.4c` 与 `S1.5` 落地后，检视现行语法规范（`next/00`）、内建蓝图（`library/builtin/*.jni`）与编译器 [`decl_check.ts`](../../../../compiler/src/verify/decl_check.ts) 的实现，暴露出以下五项结构性脱节：

### 1.1 痛点一：编译期常量（`const`）与运行期静态存储槽（`static`）语义混同，且 `struct` / `impl` 体内无法声明常量

1. **`static` 混杂了两种截然不同的语义**：
   * 在 [`next/02 §2.1 & §5.2`](../next/02_concurrency_and_fiber.md) 与 [`core/05 §11`](../core/05_storage_classes.md) 中，`static` 的核心职责是**运行期静态存储槽（Static Storage Duration）**：
     * 全局共享同步容器：`static POOL: shared(mutex) ConnPool = new shared(mutex) ...`（运行期经 `OsOnce` 首次访问懒初始化，在进程数据段拥有固定内存地址，内部状态运行期可变）；
     * 域局部存储：`@tls static CACHE: gc Cache = ...`（每个 `JnGcHeapDomain` 持有一份运行期实例，域结束时按初始化逆序析构）；
     * 纤程局部槽描述符：`static KEY: FiberLocal<T> = ...`。
   * 但在 [`next/00 §2.1 & §2.4`](../next/00_syntax_and_control_flow.md) 中，此前曾规定“废除 `const`”，把**纯编译期常量**（如 `MAX: i64 = 1024`，编译期求值折叠、无运行期存储槽）也塞进了 `static`。
2. **`struct` 与 `impl` 体内无常量产生式，规范正文与 EBNF 自相矛盾**：
   * [`next/00 §2.1`](../next/00_syntax_and_control_flow.md) 正文明确提到了“`Limits.MAX` 这类关联常量”，且 [`next/10 §3`](../next/10_builtins_registry.md) 登记了 50 个标量关联常量（`i64.MIN`、`i64.MAX`、`f64.INFINITY` 等）；
   * 然而在 `next/00` 附录 A EBNF 中，`StructDecl` 只允许实例字段 `FieldDecl`（如 `pub port: u16 = 443`），`ImplDecl` 只允许 `FnDecl | AssocTypeBinding | DelegateClause`，**语法上无法在 `struct` 或 `impl` 内声明关联常量**。

### 1.2 痛点二：泛型参数缺乏编译期常量形参（Const Generics），无法完整表达 `Array<T, const N: usize>`

* 在将定长栈数组 `[N]T` 的方法签名与契约纳入 `library/builtin/scalars.jni` 时，若泛型参数列表 `TypeParams` 只有类型形参 `<T>` 而无编译期常量形参 `<T, const N: usize>`，则：
  1. `struct Array<T>` 丢失了长度维度 `N`，无法区分 `[4]i32`（`Array<i32, 4>`）与 `[8]i32`（`Array<i32, 8>`）；
  2. `Array` 的布局算子 `N * sizeof(T)`、后置契约 `ensures result == N.as<i64>()` 以及标量字节序转换（如 `u64.to_le_bytes() -> [8]u8`）均无法在内部泛型类模型中建立形式化绑定。

### 1.3 痛点三：顶层 `type` 类型别名在规范正文被引用但 EBNF 缺失，且泛型缺乏 `<T: i32 | i64>` 类型并集约束

1. **顶层类型别名 `type` 有关键字、有正文引用，但无 EBNF 产生式**：
   * [`next/00 §1.2`](../next/00_syntax_and_control_flow.md) 已将 `type` 列为保留关键字，`§1.7.1` 第 3 条明确写道：“源码写出的类型（**含带参类型别名展开后**）在定义处检查”；
   * 但在 `next/00` 附录 A EBNF 中，`type` 只出现在 `TraitDecl`（`AssocTypeDecl`）与 `ImplDecl`（`AssocTypeBinding`）内部，`TopLevelDecl` 漏掉了顶层类型别名 `TypeAliasDecl`。
2. **泛型参数无法约束到有限具体类型集（如 `<T: i32 | i64>`）**：
   * 现行 `TraitBounds = TypePath , { "+" , TypePath }` 仅支持 Trait 合取，不支持类型并集 `<T: i32 | i64>`；
   * 导致像 [`library/std/math/mod.jni`](../../../../library/std/math/mod.jni) 这样的数值库无法编写统一的 `pub fn abs<T: i32 | i64 | f64>(x: T) -> T`，只能按具体类型重复手写 `abs_i64`、`min_i64`、`max_i64`。

### 1.4 痛点四：`library/builtin/*.jni` 的 `jenny_decl` 代码块遗漏了绝大多数内建类型、常量与方法

目前 [`compiler/src/sema/builtin_sync.ts`](../../../../compiler/src/sema/builtin_sync.ts) 在生成 `library/builtin/*.jni` 时，把全量信息放在了顶部的 Markdown 表格里，但底部的 `jenny_decl` 形式化声明块只输出了一小部分名义类型：

| 蓝图文件 | 目前 `jenny_decl` 已声明的内容 | 目前 `jenny_decl` **遗漏**的内容 |
| :--- | :--- | :--- |
| **[`scalars.jni`](../../../../library/builtin/scalars.jni)** | 仅 `Range<T>`、`RangeInclusive<T>`（2 个结构体 + 4 个方法） | • **`void` 与 `never`**（单元与底类型）及 **14 个标量原语**（`i8`..`i64`, `isize`, `u8`..`u64`, `usize`, `f32`, `f64`, `bool`, `char`）<br>• **50 个标量关联常量**（`MIN`, `MAX`, `BITS`, `EPSILON`, `INFINITY`, `NAN`, `REPLACEMENT_CHAR` 等）<br>• **约 250 个标量内建方法**（`wrapping_*`, `checked_*`, `saturating_*`, `to_le_bytes`, `total_cmp`, `as<U>`, `try_as<U>` 等）<br>• **切片视图 `[]T`**（6 个方法）、**定长数组 `[N]T`**（`Array<T, const N: usize>` 3 个方法）、**可空 `T?`**（`take`）<br>• **类型查询算符**：`sizeof<T>() -> usize`、`alignof<T>() -> usize` |
| **[`string.jni`](../../../../library/builtin/string.jni)** | 仅 `StrError`、`String`（13 个方法） | • **`str`**（字符串切片视图及 `len`/`slice`/`hash`/`to_string` 等 9 个方法）<br>• **`literal`**（驻留字面量及 `enable_dynamic_pool`/`len`/`hash` 等 5 个关联函数与方法） |
| **[`marker.jni`](../../../../library/builtin/marker.jni)** | `TrivialCopy`, `SharedValue`, `Send`, `Sync`, `Ordering`, `Eq`, `Ord`, `Hash`, `BoundsError`, `CastError`, `AnyError` | • **`UniqueMove`** 自动标记特征、**`Default`**（`fn default() -> Self`）与 **`Clone`**（`fn clone(self) -> Self`）：编译器 `decl_check.ts` 已使用，但 `next/01 §1.2` 与 `next/10` 缺正式语义规则与登记<br>• **具名 `error` 合成方法基类特征**（`error_code`、`variant_name`、`message` 等 7 个方法）<br>• **`typeid<T>() -> u64`** 与 **`dyn Trait` 的 `dyn_type_id(self) -> u64`** |
| **[`slots.jni`](../../../../library/builtin/slots.jni)** | `SlotPut<T>`、`SlotBuf<T>` | • **`SlotPut<T>` 变体形态不一致**：`slots.jni` 生成的是元组变体 `Placed(i64), Full(T)`，而编译器 `decl_check.ts` 实际使用的是具名记录变体 `Placed { index: i64 }, Full { index: i64, evicted: T }` |

### 1.5 痛点五：`library/builtin/*.jni` 用非结构化注释记元数据，编译器存在手写伪 AST 与双轨消费入口

* 目前 `library/builtin/*.jni` 中的内建属性写在非结构化的文档注释 `/// [builtin] ...` 里，编译器在 `jenny check` / `jenny run` 时不读取 `library/builtin/*.jni`；
* 在 [`compiler/src/verify/decl_check.ts`](../../../../compiler/src/verify/decl_check.ts) 的 `buildIndex` 中，编译器手写拼装内建类型的伪 AST 节点（`mkRangeStruct`、`mkBuiltinTrait`、`ordDecl`、`slotPutDecl`），而 `sema/types.ts` 又从 `builtins.gen.ts` 读取另一套签名表，存在两个语义消费入口。

---

## 2. 核心架构：`builtin` 信任边界、封闭 `@builtin` Schema、受控常量泛型与统一 `TypeCtor` 模型

### 2.1 `builtin` 全局名字空间、信任边界与封闭 `@builtin(...)` Schema（响应 M4）

1. **`builtin` 独占全局名字空间与重名拦截（`E0317_DUPLICATE_NAME`）**：
   * 所有 `builtin` 声明——包括公开原语与容器（`void`、`never`、`i8`..`char`、`str`、`literal`、`String`、`Vec`、`SlotBuf`、`SlotPut`、`Range`、`RangeInclusive`、`Ordering`、`Eq`、`Ord`、`Hash`、`Default`、`Clone`、`TrivialCopy`、`SharedValue`、`UniqueMove`、`Send`、`Sync`、`AnyError`、`BoundsError`、`CastError`、`StrError`）、标量类型集别名（`SignedInt`、`UnsignedInt`、`Int`、`Float`、`Numeric`）以及内部非公开类型（`ptr`、`Slice`、`Array`、`Nullable`、`Result`、`DynObject`、`HeapBox`、`ErrorValue`、`ChainedError`）——一律驻留**第 0 层全局名字空间（Global Prelude Namespace）**；
   * 用户在任何包或单文件中定义 `struct`、`enum`、`error`、`trait`、`type` 时，严禁与任何 `builtin` 类型名冲突，违者报 **`E0317_DUPLICATE_NAME`**。
2. **编译器内部信任通道（`ownerPkg == "<builtin>"`）与 `@builtin` 禁令（`E0112_UNKNOWN_ATTRIBUTE`）**：
   * **不依赖文件路径字符串判断**：编译器仅在内部预装载内建蓝图（`loadBuiltinModules()`）时向解析器传入受控内部令牌 `allowBuiltinAttr: true` 并标记 `ownerPkg = "<builtin>"`；任何经 CLI、模块加载器或用户在磁盘自建 `library/builtin/*.jni` 传入的源码一律 `allowBuiltinAttr: false`，一旦出现 `@builtin(...)` 立即报 **`E0112_UNKNOWN_ATTRIBUTE`**。
3. **封闭的 `@builtin(...)` 参数 Schema（禁止宽松 `any`）**：
   在 [`next/09_attributes_registry.md`](../next/09_attributes_registry.md) 中登记 `@builtin`，其参数必须严格匹配以下按声明类别封闭的键值 Schema（未知键或非法枚举值在 `builtin-check` 与解析期直接报错）：

   | 附着节点 | 必填首个位置参数 `kind` | 允许的命名键值参数（封闭枚举） | 示例 |
   | :--- | :--- | :--- | :--- |
   | **`StructDecl` / `EnumDecl`** | `scalar` \| `pointer_primitive` \| `view` \| `literal_str` \| `opaque_struct` \| `builtin_struct` \| `builtin_enum` \| `error_root` \| `type_ctor` \| `ref_ctor` | • `syntax`: `"[N]T"` \| `"[]T"` \| `"T?"` \| `"T ! E"` \| `"dyn Trait"` \| `"heap T"` \| `"gc T"` \| `"gc(weak) T"` \| `"handle T"` \| `"borrow T"` \| `"arena T"` \| `"shared T"` \| `"raw T"`<br>• `ownership`: `"TrivialCopy"` \| `"SharedValue"` \| `"UniqueMove"` \| `"Structural"` \| `"View"`<br>• `drop`: `"NeedsDrop"` \| `"NoDrop"`<br>• `layout`: `"fields"` \| `"scalar(0)"` \| `"scalar(1)"` \| `"scalar(2)"` \| `"scalar(4)"` \| `"scalar(8)"` \| `"array(T, N)"` \| `"nullable(T)"` \| `"result(T, E)"` \| `"enum"`<br>• `iter_elem`: 类型表达式字符串（如 `"T"` 或 `"char"`） | `@builtin(type_ctor, syntax = "[N]T", ownership = "Structural", layout = "array(T, N)", iter_elem = "T")`<br>`struct Array<T, const N: isize> {}` |
   | **`TraitDecl`** | `marker_trait` \| `builtin_trait` \| `error_base` \| `error_parent_base` | • `auto_derive`: `"true"` \| `"false"` | `@builtin(marker_trait, auto_derive = "true")`<br>`pub trait TrivialCopy {}` |
   | **`ErrorDecl`** | `builtin_error` | • `type_key`: `"builtin.<ErrorName>"` | `@builtin(builtin_error, type_key = "builtin.BoundsError")` |
   | **`FnDecl`** | `builtin_fn` \| `type_query` | • `ret_view`: `"selfIn"` \| `"selfPlace"` | `@builtin(builtin_fn, ret_view = "selfPlace")` |
   | **`TypeAliasDecl`** | `type_set` \| `target_alias` | • `target_32`: `"i32"` \| `"u32"`（当 `kind = target_alias` 时必填）<br>• `target_64`: `"i64"` \| `"u64"`（当 `kind = target_alias` 时必填） | `@builtin(target_alias, target_32 = "i32", target_64 = "i64")`<br>`pub type isize = i64` |

---

### 2.2 全语言核心 `TypeExpr` × 内建声明 × 方法 × 所有权 × 逻辑布局全覆盖矩阵（响应 B1, B3, M2, M3, M5，并统一 `isize`/`usize` 平台类型别名与长度契约）

> **设计原则（回应评审 B3 & M3，并拍板 `isize`/`usize` 平台透明类型别名与长度契约）**：
> 1. **声明与签名统一由 `.jni` 承载，核心语义由 `TypeCtor` 分发**：`T?`、`T ! E`、`[N]T`、`[]T`、`heap T`、`dyn Trait` 等在 `.jni` 中声明为非 `pub` 内部泛型类，使方法查找、Trait 实现与契约校验走统一入口；但它们在语义层映射至带明确 `kind` 的 **`TypeCtor` 语义模型**，保留各自专属的空位优化、错误通道、借用 Origin、自动脱壳与构造门禁规则，不强行退化为普通结构体。
> 2. **将 `isize` / `usize` 定义为平台字长条件透明类型别名（12 个定宽标量原语 + 2 个平台透明别名）**：
>    * 在 `library/builtin/scalars.jni` 中，将 `isize` 与 `usize` 正式定义为目标字长条件透明类型别名：
>      ```jenny
>      @builtin(target_alias, target_32 = "i32", target_64 = "i64")
>      pub type isize = i64
>      @builtin(target_alias, target_32 = "u32", target_64 = "u64")
>      pub type usize = u64
>      ```
>    * **五大收益**：① 基础标量原语从 14 个收敛为 **12 个定宽原语**（`i8..i64, u8..u64, f32, f64, bool, char`），无需在 `next/10` 与 `scalars.jni` 中为 `isize`/`usize` 重复声明 6 个常量和 44 个方法（透明继承 `i64`/`u64` 或 32 位下 `i32`/`u32` 的全部常量、方法与 Trait）；② `evalLayout` 的 `scalar(N)` 只剩定宽字节数 `0/1/2/4/8`，无需 `scalar(P)` 特判；③ 与 `core/01 §1` 同符号无损自动拓宽（`i8 → i16 → i32 → i64`）天然协同，`val n: i64 = xs.len()` 与 `xs[idx_i32]` 在 32 位和 64 位下均 100% 免 `.as<...>()` 合法通过；④ 现有 64 位代码库与测试语料 100% 零破坏兼容。
> 3. **公开 `.len()` / `.cap()` / 下标与容器内部长度字段全语言统一为有符号平台字长 `isize`（32/64 位自适应）**：
>    * 将 [`core/01` `S1-PATCH-1`](../core/01_types.md) 的有符号长度契约统一写作 **`isize`**（64 位下展开为 `i64`，32 位下展开为 `i32`），既保持有符号防空容器下溢（`0 .. xs.len() - 1` 为合法空区间），又使容器物理字段与公开 API 在 32/64 位 ABI 上完全同构。

| 阶段 | 表面类型 / `TypeExpr` 种类 | `builtin/*.jni` 声明与逻辑布局（严格对齐现行规范与 `isize`/`usize` 别名） | 所有权与视图 (`ownership` / `IsView`) | 布局计算算子 (`layout`) 与字节数 ($P \in \{4, 8\}$) | 挂载方法、Trait 与专属语义规则 |
| :---: | :--- | :--- | :--- | :--- | :--- |
| **Stage 1** | **`void` / `never`**<br>*(单元与底类型)* | `@builtin(scalar, ownership = "TrivialCopy", layout = "scalar(0)")`<br>`pub struct void {}` / `pub struct never {}`<br>*(于 `scalars.jni`)* | `TrivialCopy`<br>`IsView = false` | `scalar(0)`：`sizeof`/`alignof`/`typeid` 静态报 `E0340` | • 无实例方法；`void` 为无返回值函数返回类型，`never` 为发散表达式底类型（可隐式窄化为任意类型） |
| **Stage 1** | **12 个定宽标量原语 + 2 个平台字长别名 (`isize`/`usize`)** | `@builtin(scalar, ownership = "TrivialCopy", layout = "scalar(1/2/4/8)")`<br>`pub struct i64 { pub const MIN: i64 = ... }` 等 12 个定宽原语 +<br>`@builtin(target_alias, target_32 = "i32", target_64 = "i64") pub type isize = i64`<br>`@builtin(target_alias, target_32 = "u32", target_64 = "u64") pub type usize = u64` | `TrivialCopy`<br>`IsView = false` | `scalar(1/2/4/8)`<br>（`isize`/`usize` 按目标平台展开为 `scalar(8)` 或 `scalar(4)`） | • 44 个定宽标量 `pub const` 关联常量 + ~206 个算术/位/字节序/转型方法（`isize`/`usize` 透明复用目标类型全部常量与方法）<br>• `Eq`/`Ord`/`Hash` + `Default` + `Clone` |
| **Stage 1** | **内部指针类型 `ptr<T>`**<br>*(非 `pub`，仅限内建)* | `@builtin(pointer_primitive, ownership = "TrivialCopy", layout = "fields")`<br>`struct ptr<T> { val: usize }`<br>*(于 `scalars.jni`)* | `TrivialCopy`<br>`IsView = false` | `fields`：唯一字段 `val: usize`（$1P$：64位 $8\text{B}$ / 32位 $4\text{B}$，不递归求值 `T`） | • 仅供内建类型描述指针槽位尺寸与 C99 `T*` 降级映射；用户代码不可见，不可解引用 |
| **Stage 1** | **`[]T`**<br>*(切片视图，`TypeSlice`)* | `@builtin(type_ctor, syntax = "[]T", ownership = "View", layout = "fields", iter_elem = "T")`<br>`struct Slice<T> { data: ptr<T>, len_and_tag: usize }`<br>*(于 `scalars.jni`，对齐 `core/01 §2`：`len:(8P-2)bit + tag:2bit`)* | `TrivialCopy` (描述符)<br>**`IsView = true`** | `fields`：$2P$（64位 $16\text{B}$ / 32位 $8\text{B}$），对齐 $1P$ | • 公开方法：`len(self) -> isize`、`is_empty`、`slice(self, start: isize, len: isize)`（`ret_view = "selfIn"`）、`get(self, i: isize)`、`get_opt(self, i: isize)`、`to_string` + `@operator("[]")`<br>• Trait：`Eq`, `Ord`, `Hash` |
| **Stage 1** | **`[N]T`**<br>*(定长数组，`TypeArray`)* | `@builtin(type_ctor, syntax = "[N]T", ownership = "Structural", layout = "array(T, N)", iter_elem = "T")`<br>`struct Array<T, const N: isize> {}`<br>*(于 `scalars.jni`，带受控常量泛型形参 `const N: isize`)* | `Structural(T)`<br>`IsView = IsView(T)` | `array(T, N)`：<br>`size = N * sizeof(T)`<br>`align = alignof(T)` | • 公开方法：`len(self) -> isize`（`ensures result == N`）、`get(self, i: isize)`、`get_opt(self, i: isize)` + `@operator("[]")`<br>• Trait：`Eq`, `Ord`, `Hash`, `Default`（当 `T: Default`）, `Clone`（当 `T: Clone`）<br>• 允许 `[N]T { e1..eN }` 与 `[N]T { fill: v }` 构造 |
| **Stage 1** | **`T?`** / **`heap? T`**<br>*(可空类型，`TypeNullable`)* | `@builtin(type_ctor, syntax = "T?", ownership = "Structural", layout = "nullable(T)")`<br>`struct Nullable<T> {}`<br>*(于 `scalars.jni`)* | `Structural(T)`<br>`IsView = IsView(T)` | `nullable(T)`：按 `core/01 §6` 四档空位优化（引用/函数同宽 $1P/2P$，值类型加判别位对齐） | • 公开方法：`take(mut self) -> T?`<br>• Trait：`Eq`, `Ord`, `Hash`, `Default`（默认为 `null`）, `Clone`<br>• 专属窄化、`null`/`some(v)` 匹配与 `heap? T` 原地置空特权 |
| **Stage 1** | **`T ! E`**<br>*(结果联合，`TypeResult`)* | `@builtin(type_ctor, syntax = "T ! E", ownership = "Structural", layout = "result(T, E)")`<br>`enum Result<T, E> { ok(T), err(E) }`<br>*(于 `marker.jni`)* | `Structural(T, E)`<br>`IsView = IsView(T)` | `result(T, E)`：双寄存器返回 ABI（`max(16, alignUp(8 + sizeof(T), 8))`） | • 变体 `ok(T)` / `err(E)` 供模式匹配与 `?` / `catch` 解包<br>• 仅限函数返回位、类型实参位与局部绑定类型标注位 |
| **Stage 1** | **`a..b` / `a..=b`**<br>*(区间类型)* | `@builtin(builtin_struct, ownership = "Structural", layout = "fields", iter_elem = "T")`<br>`pub struct Range<T> { pub start: T, pub end: T }`<br>`pub struct RangeInclusive<T> { pub start: T, pub end: T }` | `Structural(T)`<br>`IsView = IsView(T)` | `fields`：$2 \times \text{sizeof}(T)$，对齐 `alignof(T)` | • 方法（`T: Ord`）：`is_empty`, `contains`<br>• Trait：`Eq`, `Hash`, `Clone`<br>• 区间表达式与 `for` 迭代要求端点 `T: Ord`（`E0515`） |
| **Stage 1** | **`dyn Trait` / `mut dyn Trait`**<br>*(特征擦除对象，`TypeDyn`)* | `@builtin(type_ctor, syntax = "dyn Trait", ownership = "View", layout = "fields")`<br>`struct DynObject<Trait> { data: ptr<u8>, vtable: ptr<u8> }`<br>*(于 `marker.jni`)* | 栈借用态 `IsView = true`<br>（`heap dyn` 为 `UniqueMove`） | `fields`：受包裹时为 $2P$（64位 $16\text{B}$ / 32位 $8\text{B}$）；裸 `dyn Trait` 调 `sizeof` 报 `E0340` | • 方法：`dyn_type_id(self) -> u64`（读 `vtable` 槽 0）<br>• 擦除构造处检查具体类型已实现 `Trait`（`E0512`） |
| **Stage 1** | **`heap T`**<br>*(独占堆盒，`TypeRef`)* | `@builtin(ref_ctor, syntax = "heap T", ownership = "UniqueMove", drop = "NeedsDrop", layout = "fields")`<br>`struct HeapBox<T> { ptr: ptr<T> }`<br>*(于 `scalars.jni`)* | `UniqueMove ∧ NeedsDrop`<br>`IsView = false` | `fields`：包裹定长 `T` 时 $1P$（$8\text{B}/4\text{B}$）；`heap dyn` / `heap fn` 为 $2P$ | • 遵循 `core/02 §2.5` 一层自动脱壳转发字段与方法<br>• `new heap` 分配；`impl<T: Send> Send`、`impl<T: Sync> Sync` |
| **Stage 1** | **`String` / `str` / `literal`**<br>*(字符串三族)* | `pub struct String { data: ptr<u8>, len_and_tag: usize }`<br>`pub struct str { data: ptr<u8>, len_and_tag: usize }`<br>`pub struct literal { data: ptr<u8>, len_and_tag: usize }`<br>*(于 `string.jni`，对齐 `core/01 §3`：`len:(8P-2)bit + tag:2bit`)* | • `String`: `SharedValue ∧ NeedsDrop`<br>• `str`: `View` (`IsView = true`)<br>• `literal`: `TrivialCopy` | `fields`：三者均为 $2P$（64位 $16\text{B}$ / 32位 $8\text{B}$），对齐 $1P$ | • 公开长度 `len(self) -> isize` 及各自内建方法 + `@operator("+")`、`@operator("[]")`<br>• 子类型退化链 `literal <: String <: str`<br>• `Eq`, `Ord`, `Hash`, `Default`（空串 `""`）, `Clone` |
| **Stage 1** | **`Vec<T>`**<br>*(动态连续数组)* | `@builtin(opaque_struct, ownership = "UniqueMove", drop = "NeedsDrop", layout = "fields", iter_elem = "T")`<br>`pub struct Vec<T> { data: ptr<T>, len: isize, cap: isize }`<br>*(于 `vec.jni`)* | `UniqueMove ∧ NeedsDrop`<br>`IsView = IsView(T)` | `fields`：$3P$（64位 $24\text{B}$ / 32位 $12\text{B}$），对齐 $1P$ | • 公开方法：`new`, `with_capacity(cap: isize)`, `push`, `pop`, `len(self) -> isize`, `cap(self) -> isize` 等 16 个方法 + `@operator("[]")`<br>• Trait：`Eq`, `Ord`, `Hash`, `Default`（`Vec.new()`）, `Clone`（当 `T: Clone`） |
| **Stage 1** | **`SlotBuf<T>` & `SlotPut<T>`**<br>*(固定容量槽位缓冲)* | `pub struct SlotBuf<T> { slots: ptr<T>, meta: ptr<usize>, cap_and_len: isize }`<br>`pub enum SlotPut<T> { Placed { index: isize }, Full { index: isize, evicted: T } }`<br>*(于 `slots.jni`，对齐 `surface/03 §3`)* | • `SlotBuf`: `UniqueMove ∧ NeedsDrop`<br>• `SlotPut`: `Structural(T)` | • `SlotBuf`: `fields` $3P$（64位 $24\text{B}$ / 32位 $12\text{B}$）<br>• `SlotPut`: `enum` 标签联合 | • `SlotBuf` 方法：`new(cap: isize)`, `put`, `take(mut self, i: isize)`, `is_occupied(self, i: isize)`, `len(self) -> isize`, `cap(self) -> isize`<br>• `SlotPut<T>` 统一为具名记录变体 `Placed { index: isize }` / `Full { index: isize, evicted: T }` |
| **Stage 1** | **`Ordering` & 内建错误**<br>(`BoundsError`, `CastError`, `StrError`) | `pub enum Ordering { Less, Equal, Greater }`<br>`pub error BoundsError { OutOfBounds }` 等<br>*(于 `marker.jni` / `string.jni`)* | `TrivialCopy`<br>`IsView = false` | • `Ordering`: `1B` 枚举<br>• 具名 `error`: `16B` 错误值 ABI | • `Ordering` 实现 `Eq`, `Ord`, `Hash`<br>• 全体具名 `error` 自动挂载 `ErrorValue`（含 `parent` 时挂载 `ChainedError`） |
| **Stage 1** | **`AnyError`**<br>*(万用错误擦除根，`core/04 §2`)* | `@builtin(error_root, ownership = "UniqueMove", drop = "NeedsDrop", layout = "fields")`<br>`pub struct AnyError { code: u64, payload: i64 }`<br>*(于 `marker.jni`，严格对齐 `core/04 §2.1–§2.3`)* | `UniqueMove ∧ NeedsDrop`<br>`IsView = false` | `fields`：`16B`（`code: u64` + `payload: i64`，可存 Tier-1 标量或 `heap ErrorNode` 句柄） | • 方法：`error_code(self) -> i64`, `message(self) -> String`, `format(self) -> String` |
| **Stage 1** | **五大自动标记特征与基础 Trait** | `TrivialCopy`, `SharedValue`, `UniqueMove`, `Send`, `Sync`<br>`Eq`, `Ord`, `Hash`, `Default`, `Clone`<br>*(于 `marker.jni`)* | `—` | `—` | • 前五者由编译器按结构自动派生，用户手写 `impl` 报 `E0513_ORPHAN_IMPL`<br>• `Default` 与 `Clone` 语义规则见 §2.6 |
| **Stage 1** | **`(T1, T2, ...)` & `fn(A) -> B`**<br>*(变长元数结构类型)* | *保持语义 `TypeCtor` 中的 `Tuple` / `Fn` 结构构造器* | • `Tuple`: `Structural`<br>• `Fn`: 栈闭包 `IsView = true` | • `Tuple`: 元素对齐累加<br>• `Fn`: `{ env, call }` $2P$（`heap fn` 为 $2P$） | • 元组：`.0`/`.1` 投影，按元素自动合成 `Eq`/`Ord`/`Hash`/`Default`/`Clone` |
| **Stage 2** | **`gc T` / `gc(weak) T`**<br>*(托管堆引用，`next/03 §5.1`)* | `struct GcRef<T> { ptr: ptr<T> }` *($1P$)*<br>`struct WeakGcRef<T> { entry_idx: u32, gen: u32 }` *($8\text{B}$，对齐 `next/03 §5.1`)* | `SharedValue`<br>`!Send ∧ !Sync` | `fields`：`GcRef` 为 $1P$，`WeakGcRef` 为 $8\text{B}$ 代际槽索引 | • `GcRef<T>.weak(self) -> gc(weak) T`<br>• `WeakGcRef<T>.upgrade(self) -> gc? T` |
| **Stage 2** | **`handle T` / `borrow T` / `borrow(mut) T`**<br>*(代际句柄表，`next/05`)* | `struct HandleRef<T> { index: u32, gen: u32 }` *($8\text{B}$)*<br>`struct BorrowGuard<T> { ptr: ptr<T>, slot_state: ptr<u32> }` *($2P$)* | • `HandleRef`: `TrivialCopy`<br>• `BorrowGuard`: `TreeOnly ∧ IsView` | `fields`：`HandleRef` 为 $8\text{B}$，`BorrowGuard` 为 $2P$ | • `HandleRef<T>`：`get`, `get_mut`, `invalidate`, `is_alive` |
| **Stage 2** | **`arena T` / `arena('a) T`**<br>*(区域内存引用，`next/04` M-S2)* | `struct ArenaRef<T> { idx: u32, gen: u32, obj: ptr<T> }` *($16\text{B}/12\text{B}$，对齐 `next/04` M-S2)*<br>*(注：`arena str` / `arena []T` 为 $24\text{B}/16\text{B}$ `{ idx, gen, data, len_and_tag }`)* | `TrivialCopy`<br>`!Send ∧ !Sync` | `fields`：品牌与非品牌全语境统一（64位 $16\text{B}$，切片/字符串 $24\text{B}$），**不折叠为单指针** | • 自动脱壳转发至只读 `T`；分配走 `BumpArena` 方法 |
| **Stage 3** | **`shared(mode) T` & `Fiber<R>` & `FiberLocal<T>`**<br>*(并发、纤程与同步，`next/02`)* | `struct SharedMutex<T> { ctrl: ptr<u8> }` 等 *($1P$)*<br>`pub struct Fiber<R> { frame: ptr<u8> }` *($1P$)*<br>`pub struct FiberLocal<T> { key: u32 }` *($4\text{B}$)* | • `Shared*`: `SharedValue ∧ Send ∧ Sync`<br>• `Fiber`: `UniqueMove ∧ NeedsDrop` | `fields`：$1P$（`FiberLocal` 为 $4\text{B}$） | • `SharedMutex.with_lock` 等：临界区闭包内禁止 `.await`（报 **`E0705_LOCK_ACROSS_AWAIT`**）<br>• Continuation：`CompletionSender<T, E>` & `CompletionFuture<T, E>` |
| **Stage 4** | **`raw T` / `raw(mut) T`**<br>*(外源 FFI 指针，`next/06`)* | `struct RawPtr<T> { addr: ptr<T> }` *($1P$)* | `TrivialCopy` | `fields`：$1P$ | • 仅限 `uncheck(ffi)` 块内解引用，受 `FfiSafe(T)`（`E0601`）门禁保护 |

---

### 2.3 控制流、迭代、协程 Continuation 与高阶语法糖分流表

| 语法机制 | 是否对应内建泛型类 / Trait？ | 底层真实形态与设计依据（严格对齐 `core/02`、`next/00`、`next/02`） |
| :--- | :---: | :--- |
| **1. `for x in c` 与 `for own x in own c`**<br>*(容器迭代)* | **对应内部协议 Trait，但不生成运行期 `Iterator<'a, T>` 对象** | • **为何不生成 `Iterator<'a, T>` 结构体**：避免引入生命周期参数 `<'a>` 与视图结构体（`AGENTS.md §3.2`）；<br>• **在 `marker.jni` 中声明内部协议 Trait `Iterable<T>`**：密集序列 `[]T`/`[N]T`/`Vec<T>`/`Range<T>` 走 `len() + 下标`；稀疏槽位容器 `SlotBuf<T>`/`HashMap<K, V>` 走 [`core/05 §12.3`](../core/05_storage_classes.md) 的 `__slot_cap` / `__is_slot_occupied`，由编译器在循环处原位展开并施加 `core/02 §4.4` 迭代期容器结构冻结。 |
| **2. `iter fn` / `yield`**<br>*(生成器，`next/00 §7`)* | **无内部类（纯编译期 AST 原位内联展开）** | • [`next/00 §7.2`](../next/00_syntax_and_control_flow.md) 锁死：**“`iter fn` 调用是原位展开的语法构造，不是值、无类型”**，100% 保证跨 `yield` 存活的 `NeedsDrop` 局部变量严格遵循词法 LIFO 析构序。 |
| **3. `async fn` 与 `.await`**<br>*(异步协程帧，`next/02 §1` & `core/05 §3`)* | **有！对应一等内建泛型类 `Fiber<R>`** | • 调用 `async fn foo() -> T ! E` 返回一等内建泛型类 **`pub struct Fiber<R> {}`**（其中 `R` 为 `T ! E`，`UniqueMove ∧ NeedsDrop`，持有独立分配且地址恒定的 `<foo>_Frame` 指针）；`.await` 即驱动其状态机步进 `__step`。 |
| **4. Continuation（跨纤程/异步回调恢复契约，`next/02 §3`）** | **有！对应一等线性泛型类对 `CompletionSender<T, E>` & `CompletionFuture<T, E>`** | • [`next/02 §3`](../next/02_concurrency_and_fiber.md) 将 Continuation 具象化为一对**线性（`UniqueMove ∧ NeedsDrop`）泛型类**：写端 Continuation **`CompletionSender<T, E>`**（`complete_ok(own self, ...)` / `complete_err(own self, ...)`，静态防二次恢复，未调用即 `drop` 自动投递 `BrokenPromise` 防死锁）与读端 **`CompletionFuture<T, E>`**。 |
| **5. 闭包字面量 `fn[...](A) -> B`**<br>*(三轨闭包，`next/00 §6`)* | **编译器合成匿名环境 `struct` + 擦除为函数接口类型 `fn(A) -> B`** | • 编译器在定义点合成匿名环境结构体 `<Closure_i>_Env` 并擦除为 16B `{ env, call }`（栈轨 `fn` / 托管轨 `gc fn`）或 24B `{ env, call, drop_fn }`（独占堆轨 `heap fn`）。 |
| **6. `?` / `??` / `catch` / `\|>`**<br>*(传播、合并与管道算符)* | **纯表达式级语法脱糖（复用 `Nullable<T>` 与 `Result<T, E>`）** | • 在 HIR `desugar.ts` 中直接脱糖为针对 `Nullable<T>`（`T?`）与 `Result<T, E>`（`T ! E`）的分支/解包指令；`a \|> f(b)` 直接脱糖为 `f(a, b)`。 |

---

### 2.4 顶层类型别名 `type` 与泛型类型并集约束 `<T: i32 | i64>` 的闭合语义（修复 B4）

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
4. **闭合语义规则（彻底消除 B4 的 4 项二义性与缺口）**：
   * **规则 1（按展开后的语义类别递归分类，支持模块内任意前向引用）**：
     * `type` 别名究竟是 **`ValueTypeAlias`（普通透明类型别名）** 还是 **`TypeSetAlias`（类型集别名）**，**绝不只看当前行表面是否含 `|`**，而是由编译器在声明收集后按依赖有向图（DAG）递归展开右侧判定：
       * 若右侧包含 `|`，或右侧引用的单一名称展开后为 `TypeSetAlias`（例如 `type MyInt = SignedInt`），则该别名递归归类为 **`TypeSetAlias`**；
       * 仅当右侧为单一 `TypeExpr` 且递归展开后不含任何 `TypeSetAlias` 时，才归类为 **`ValueTypeAlias`**。
     * **前向引用与循环检测（专用诊断码 `E0342`）**：顶层 `type` 与 `const` 支持模块内任意顺序的前向引用；编译器在展开前执行 Tarjan/DFS 强连通分量环检测，一旦发现直接或间接自引用环（如 `type A = B; type B = A`、`type Loop<T> = Loop<[]T>`、`type S1 = S2 | i32; type S2 = S1` 或 `const C1: i64 = C2 + 1; const C2: i64 = C1`），立即报专用诊断码 **`E0342_CYCLIC_TYPE_OR_CONST`**（在 `next/08` 新增登记，严禁混用 `E0311` 或 `E0317`）。
   * **规则 2（出现位置门禁：禁止出现在值类型位置，专用诊断码 `E0343`）**：
     * 含 `|` 的内联类型并集或归类为 `TypeSetAlias` 的名字（如 `SignedInt`、`MyInt`）**只允许出现在泛型类型形参的约束位置 `<T: ...>` 以及另一个 `type` 声明的右侧**；
     * 若将其写在变量绑定、函数参数/返回值、结构体字段、枚举载荷或类型实参等值类型位置（如 `val x: i32 | i64 = 1` 或 `fn f(x: MyInt)`），静态报专用诊断码 **`E0343_TYPE_SET_IN_VALUE_POSITION`**（提示改用泛型 `<T: MyInt>(x: T)` 或具名代数枚举 `enum`）。
   * **规则 3（候选集规范化、定义处 100% 精确一致性检查与实例化规则）**：
     * **候选集展开与去重**：将 `<T: ...>` 中的所有类型集别名完全展开为扁平具体类型集合 $S = \{\tau_1, \dots, \tau_n\}$，按规范化类型键（`CanonicalTypeKey`）自动合并重复候选（如 `i32 | i32` 合并为 `{i32}`）；若通过 `+` 交集组合（如 `<T: SignedInt + UnsignedInt>`）导致候选集 $S = \varnothing$，在泛型声明处直接报 **`E0515_TRAIT_BOUND_UNSATISFIED`**。
     * **所有权交集判定**：若 $\forall \tau_i \in S$ 均满足 `TrivialCopy`，则 `T` 在函数体内视为 `TrivialCopy`；若均满足 `SharedValue` 则视为 `SharedValue`；否则按最严格的 `UniqueMove` 检查。
     * **算符、方法、关联类型与错误通道的精确一致性（不做隐式子类型退化）**：函数体内对 `T` 执行的算符（`+`, `-`, `<` 等）、字面量绑定（如 `0`）、方法调用或关联类型投影，必须对每个候选 $\tau_i \in S$ 均合法，且将结果类型中的 $\tau_i$ 逆向还原为形参 `T` 后，所有候选得出的**规范化返回类型与错误通道 `! E` 必须 100% 精确相等**（严禁对返回类型做 `literal <: String <: str` 隐式公共超类型退化）。
   * **规则 4（与 `next/01 §3` 三模式泛型策略完全兼容：支持字典传递模式与单态化模式）**：
     * `<T: τ₁ | ... | τₙ>` **不强制退化为全量单态化**，完整支持 [`next/01 §3`](../next/01_traits_and_generics.md) 的三模式（字典传递 `Debug` 默认、混合、单态化）：
       * **在单态化模式（Monomorphization）下**：按具体实参 $\tau_k \in S$ 特化生成机器码/C99 函数；
       * **在字典传递模式（Dictionary Passing，`Debug` 默认）下**：因为候选集 $S$ 是有限闭集，泛型体内对 `T` 使用的算符、字面量构造与方法集在定义处已静态确定为有限集合，直接编码为 `JnTypeDict` 中的 **闭集操作见证槽位（Closed-Set Witness Slots，如 `add_fn`、`lt_fn`、`from_int_lit_fn`）**，与普通 Trait 字典同构传递，完美满足 `next/01 §3.3` 的字典模式与单态化模式可观测行为等价性（`EQ-1 ~ EQ-5`）。

---

### 2.5 受控常量泛型参数（Controlled Const Generics `<T, const N: IntType>`）与 `Array<T, const N: isize>`（修复 B2）

评审 B2 指出：若要将 `[N]T` 在语义层统一表示为 `Array<T, N>`，且让 `Array` 的方法（`.len()` / `.get()` / `.get_opt()`）与固定长度类型别名（如 `pub type Mat4<T> = [4][4]T` 或 `pub struct RingBuf<T, const CAP: isize>`）获得正式声明模型，泛型参数列表就必须支持**受控编译期常量形参（Controlled Const Generics）**。

既然本提案已正式引入 `const` 关键字，并将长度/容量/下标统一为 `isize`，只需在泛型形参 `TypeParam` 与实参 `TypeArg` 上做最小正交扩展，即可用 `const N: isize` 一举闭环 `Array<T, const N: isize>`（且 `len(self) -> isize` 直接 `ensures result == N`，无需任何 `.as<...>()` 转型）：

1. **语法形式（复用 `const` 关键字，零新增关键字）**：
   * **泛型常量形参声明（`ConstGenericParam`）**：在 `<...>` 中书写 `const IDENT: ConstParamType`，例如：
     ```jenny
     @builtin(type_ctor, syntax = "[N]T", ownership = "Structural", layout = "array(T, N)", iter_elem = "T")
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
   * **允许的常量形参类型（`ConstParamType`）**：严格限定为具有精确离散相等性的 **12 个整数标量（`i8`..`i64`, `u8`..`u64`, `isize`, `usize`）、`bool` 与 `char`**；严禁使用浮点数 `f32` / `f64`（规避 `NaN != NaN` 与 `-0.0` 破坏类型相等性）或复合结构体作为常量泛型形参类型。
   * **常量实参求值与良构检查（专用诊断码 `E0344`）**：
     * 传给 `const N: T`（或 `[N]T`）的实参表达式 `ConstArgExpr` 必须在编译期通过 CTFE 求值为类型 `T` 的确定常量值 $v$；若实参不是合法的编译期常量表达式（如引用了运行期局部变量 `val n = 4`），静态报专用诊断码 **`E0344_NON_CONST_EXPR`**；
     * 对于内建定长数组 `[N]T`（即 `Array<T, N>`，`const N: isize`），额外要求求值结果 $N \ge 0$（负数如 `[-1]i32` 或整数溢出在编译期直接报 `E0344_NON_CONST_EXPR`）。
     * **泛型体内的依赖常量传递限制**：为避免未实例化泛型体内的任意算术表达式（如 `[N + 1]T`）引发不可判定的类型等价性问题，在泛型声明体内引用常量形参 `N` 作为下游类型实参时，MVP / Stage 1 仅允许传递**裸常量形参标识符 `N` 或具体常量字面量**（如 `buf: [N]T`）。
   * **类型相等性（`typeEq`）与 `typeid` 规范化**：
     * 两个带常量实参的实例类型 `C<T1, E1>` 与 `C<T2, E2>` 相等，当且仅当 `typeEq(T1, T2)` 且编译期求值后的常量值相等 $\text{evalConst}(E_1) = \text{evalConst}(E_2)$；
     * 因此 `[4]i32`、`[2 + 2]i32` 与（内部归一化后的）`Array<i32, 4>` 具有完全相同的规范化类型表示 `Array<i32, 4>` 与相同的 `typeid`。
   * **布局计算（`evalLayout`）**：
     * `Array<T, const N: isize>` 上的 `@builtin(..., layout = "array(T, N)")` 将求值后的非负常量 $N$ 与元素类型 `T` 传给受控布局算子 `array(T, N)`，精确算出 $\text{size} = N \times \text{sizeof}(T),\ \text{align} = \text{alignof}(T)$，彻底解决评审 B2 指出的“空结构体零尺寸”问题。
   * **三模式泛型（`next/01 §3`）下的常量形参传递**：
     * **单态化模式**：将具体整数值 $N$ 直接代换进生成的 C99 类型（`T data[N]`）与函数体；
     * **字典传递模式（`Debug` 默认）**：`const N: isize` 在 `JnTypeDict` 中占据一个标量值槽位（`const_val: isize`），泛型函数体内读取 `N`（如 `Array.len` 直接返回 `N`）从字典读取该常数，静态已知尺寸的局部数组则在实例化边界按字典中的 `sizeof` 分配。

---

### 2.6 `Default` 与 `Clone` 内建 Trait 的完整语义定义（修复 M2）

评审 M2 指出：不能只在 `next/10` 登记 `Default` 与 `Clone` 两个名字，必须在 [`next/01_traits_and_generics.md §1.2`](../next/01_traits_and_generics.md) 明确写入它们的完整语义规则：

| 内建 Trait | 完整签名（`library/builtin/marker.jni`） | 内建自动满足集合（Builtin Auto-Impl） | 用户类型实现与所有权交互规则 |
| :--- | :--- | :--- | :--- |
| **`Default`** | `pub trait Default {`<br>`  pub fn default() -> Self`<br>`}` | • 12 个整数标量（`0`）、`f32`/`f64`（`0.0`）、`bool`（`false`）、`char`（`'\0'`）；<br>• `String` / `str` / `literal`（空串 `""`）；<br>• `T?`（`null`）；<br>• `[N]T`（当 `T: Default` 时，生成 $N$ 个 `T.default()`）；<br>• `(T1, ..., Tn)`（当各元素满足 `Default` 时）；<br>• `Vec<T>`（空容器 `Vec.new()`）。<br>• **注**：非空独占指针 `heap T`、`gc T`、`arena T`、`shared(mode) T` 与 `SlotBuf<T>` **不满足** `Default`（需要容量或显式构造参数）。 | • 用户 `struct` 若所有字段类型均满足 `Default` 且无破坏性的 `invariant` 冲突，可通过 `impl Default for MyStruct` 显式实现（或由结构体字面量默认字段语法调用）；<br>• 含有非空 `heap T` 等无默认值字段的 `struct`，除非用户手写 `impl Default` 提供合法构造，否则不满足 `Default`。 |
| **`Clone`** | `pub trait Clone {`<br>`  pub fn clone(self) -> Self`<br>`}` | • 所有满足 `TrivialCopy` 的类型（`clone(self)` 等价于按位浅拷贝 `self`）；<br>• 所有满足 `SharedValue` 的类型（`String`、`gc T`、`shared(mode) T` 等，`clone(self)` 递增引用计数或复制 GC 句柄，时间复杂度 $O(1)$）；<br>• `Vec<T>`（当 `T: Clone` 时，分配新缓冲区并逐元素调用 `.clone()` 深拷贝）；<br>• `T?`、`T ! E`、`[N]T`、`(T1, ..., Tn)`（当内部元素满足 `Clone` 时递归满足）。 | • **与所有权三分流的关系**：`TrivialCopy` 与 `SharedValue` 的隐式赋值就是复制，而 **`UniqueMove` 类型（如 `Vec<T>`、`heap T`、含独占资源的 `struct`）严禁隐式复制（触发 `E0201_USE_AFTER_MOVE`），必须显式调用 `x.clone()` 执行深拷贝**；<br>• `Clone.clone(self)` 接收只读借用 `self`（不消费原值），返回全新的独立所有权值 `Self`。 |

---

## 3. A/B/C 三角取舍评估（[`AGENTS.md`](../../../../AGENTS.md) §3.3 第 1 条）

| 维度 | 取舍与影响分析 |
| :--- | :--- |
| **A（AI 与开发者心智负担）** | **显著降低**：<br>1. `const`（编译期常量与常量泛型形参 `<const N: usize>`）、`static`（运行期静态存储槽）、`val`/`var`（局部运行期绑定）、`type`（普通类型别名与类型集别名）四者职责正交；<br>2. `<T: i32 \| i64>` 与 `pub type Numeric = Int \| Float` 让数值泛型直观自然，`<T, const N: usize>` 让 `[N]T` 与定长容器拥有统一的泛型表达。 |
| **B（静态形式化安全与单一真值源）** | **严格增强**：<br>1. 修复 v5 中全部 6 处物理布局与现行规范的偏差（B1），建立受编译器预装载通道保护的 `ownerPkg = "<builtin>"` 与封闭 `@builtin` Schema（M4）；<br>2. 保留核心构造器语义 `TypeCtor` 分发模型（B3），不把视图/可空/结果/存储域强行退化为无语义的普通 `struct`；<br>3. 为类型/常量循环依赖（`E0342`）、类型集误用为值类型（`E0343`）、非常量表达式（`E0344`）登记专用诊断码（B4）。 |
| **C（运行期开销与编译性能）** | **全部量化主张标为“目标值（待实测）”（遵循 `AGENTS.md §3.2 第 3 条` & 评审 A.5）**：<br>1. `const` 编译期常量折叠、`type` 别名展开、`ptr<T>` / `HeapBox<T>` 的 C99 单指针展开优化，设计目标为运行期无额外包装开销（**目标值，待 C99 后端实测回填**）；<br>2. `library/builtin/*.jni` AST 在编译器进程内预解析缓存一次（编译耗时影响为**目标值，待实测**）。 |

---

## 4. 详细技术规范设计

### 4.1 法则一：引入 `const` 编译期常量声明，收敛 `static` 职责，并明确迁移协议（修复 M1, A.5）

| 声明形式 | 语义定位 | 允许出现位置 | 类型与初值要求 | 存储与求值特性 |
| :--- | :--- | :--- | :--- | :--- |
| **`[pub\|pkg] const NAME: T = Expr`** | **编译期常量** | 1. 模块顶层（`TopLevelDecl`）<br>2. `struct` 体内（`StructDecl`）<br>3. `impl` 块内（`ImplDecl`） | **类型标注 `: T` 与初值 `= Expr` 在所有位置（含 `library/builtin/*.jni`）一律必写**，且 `Expr` 须为**编译期常量表达式（CTFE 子集）** | 编译期求值并折叠；无运行期内存地址、不占 `struct` 实例布局（`sizeof` 不变）；可作定长数组长度 `[NAME]U` 或常量泛型实参；经 `Type.NAME` 或 `Self.NAME` 访问 |
| **`[@tls] [pub\|pkg] static NAME: T = Expr`** | **运行期静态存储槽** | 仅模块顶层（`TopLevelDecl`） | 全局 `static` 仅限 `shared(mode) U` 或 `FiberLocal<U>`；`@tls static` 为域局部存储（[`next/02 §5.2`](../next/02_concurrency_and_fiber.md)） | 进程级或 `JnGcHeapDomain` 域级驻留存储槽；全局 `shared` 经 `OsOnce` 懒初始化且永不析构，`@tls static` 在域退出时逆序析构 |
| **`val` / `var`** | **局部运行期绑定** | 函数、闭包、控制流块内（`Stmt`） | 遵循 `next/00 §2.1` 本行类型可见规则（`E0311`） | 栈帧或异步帧局部存储，服从 `core/02` $\sigma$ 状态机与 LIFO 析构 |

* **`const` 关键字词法地位（修复 A.5 第 3 条）**：
  * `const` 正式登记入 [`next/00 §1.2`](../next/00_syntax_and_control_flow.md) 全局保留关键字表（取代 `next/00 §2.1` 原先“废除 `const`、由 `static` 兼任编译期常量”的旧规则）。
* **`const` 编译期常量表达式（CTFE）完整准入边界与求值规则（修复 M1）**：
  1. **允许的常量类型 `T`**：14 个标量原语（`i8`..`u64`、`isize`、`usize`、`f32`、`f64`、`bool`、`char`）、静态字符串字面量 `literal` / `str`、元素为常量的定长数组 `[N]T` 与元组 `(T1, ..., Tn)`；
  2. **允许的初值表达式 `Expr`（递归定义）**：
     * 标量整数字面量、浮点字面量、布尔字面量（`true`/`false`）、字符字面量、字符串字面量；
     * 特殊浮点常量内建构造：`@builtin_float_inf()`、`@builtin_float_neg_inf()`、`@builtin_float_nan()`（仅供 `library/builtin/scalars.jni` 中 `f32`/`f64` 的 `INFINITY`/`NEG_INFINITY`/`NAN` 初值使用）；
     * 已声明的顶层 `const`、关联常量 `Type.CONST` / `Self.CONST` 或当前作用域内的常量泛型形参 `N`（按依赖 DAG 拓扑序求值；发现循环依赖报 **`E0342_CYCLIC_TYPE_OR_CONST`**）；
     * 编译期类型查询表达式：`sizeof<U>()`、`alignof<U>()`、`typeid<U>()`（其中 `U` 不含未绑定的泛型类型参数，或处于单态化/已知布局上下文中）；
     * 标量纯算术运算（`+`, `-`, `*`, `/`, `%`，整数除零或有符号溢出在编译期直接报错，包括 `-MIN` 溢出；无符号边界常量可使用一元按位取反 `~` 或字面量）、位运算（`&`, `|`, `^`, `~`, `<<`, `>>`）、比较与逻辑运算（`==`, `!=`, `<`, `<=`, `>`, `>=`, `&&`, `||`, `!`）、标量显式转换 `.as<U>()`；
     * 复合常量构造：定长数组字面量 `[e1, e2, ..., en]`（或重复语法 `[e; N]`）与元组构造 `(e1, ..., en)`，其中每个子表达式 $e_i$ 递归满足 CTFE 规则；
     * 阶段 2 `P-07` 落地后的 `@spin fn` 纯函数调用。
  3. **从旧 `static` 编译期常量迁移的兼容与切换协议（修复 M1 第 3 条）**：
     * 现行代码库与测试语料（`benchmarks/seed_10/`、`docs/design/specs/` 示例、`compiler/tests/`）中凡是用于声明**标量/字符串编译期常量**的顶层 `static NAME: Scalar = ...`（非 `shared(mode)`、非 `@tls static`、非 `FiberLocal`），在同一切片内一次性迁移为 `const NAME: Scalar = ...`；
     * 迁移后，不带 `@tls` 的模块顶层 `static` 若其类型既不是 `shared(mode) T` 也不是 `FiberLocal<T>`，编译器报错并给出明确修复建议：“编译期常量请改用 `const NAME: T = Expr`；域局部可变静态槽请加 `@tls static`”。

---

### 4.2 法则二：EBNF 文法扩充（`next/00`）、诊断码登记（`next/08`）与 `@builtin` 封闭 Schema（`next/09`）

1. **在 [`next/00_syntax_and_control_flow.md`](../next/00_syntax_and_control_flow.md) 扩充 `ConstDecl`、`TypeAliasDecl`、`ConstGenericParam` 与 `TypeUnionBound`**：
   ```ebnf
   TopLevelDecl    = ErrorDecl | EnumDecl | StructDecl | TraitDecl | ImplDecl
                   | FnDecl | ConstDecl | TypeAliasDecl | StaticDecl | SpinDecl ;
   ConstDecl       = [ AttributeList ] , [ Visibility ] , "const" , Ident , ":" , TypeExpr , "=" , Expr ;
                   (* 所有位置（含 library/builtin/*.jni）的 const 声明均强制要求 "= Expr" 机器可读初值 *)
   TypeAliasDecl   = [ AttributeList ] , [ Visibility ] , "type" , Ident , [ TypeParams ] , "=" , TypeExpr , { "|" , TypeExpr } ;
                   (* 递归展开后含 "|" 的别名为 TypeSetAlias，仅可出现在泛型 TypeParam 约束位或另一 TypeAliasDecl 右侧 *)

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
                   (* TypePath 仅限 12 个整数标量 i8..u64/isize/usize、bool、char *)
   TypeParam       = Ident , [ ":" , TypeParamConstraint ] ;
   TypeParamConstraint = TypeUnionBound | TraitBounds ;
   TraitBounds     = TypePath , { "+" , TypePath } ;
   TypeUnionBound  = TypeExpr , "|" , TypeExpr , { "|" , TypeExpr } ;

   TypeArgs        = "<" , TypeArg , { "," , TypeArg } , ">" ;
   TypeArg         = TypeExpr | ConstArgExpr ;
   ConstArgExpr    = Literal | Ident | "(" , Expr , ")" ;
                   (* 单一标识符如 Array<T, N> 在语法上归入 TypePath，由名字解析按绑定目标区分是类型实参还是常量实参 N *)
   ```
2. **在 [`next/08_diagnostics_registry.md`](../next/08_diagnostics_registry.md) 新增登记 3 个专用诊断码（修复 B4）**：
   * **`E0342_CYCLIC_TYPE_OR_CONST`**：`type` 类型别名或 `const` 常量声明存在直接或间接循环引用；
   * **`E0343_TYPE_SET_IN_VALUE_POSITION`**：将类型并集 `A | B` 或类型集别名（如 `SignedInt`、`Numeric`）用于变量、参数、返回值、字段等值类型位置（仅允许出现在泛型约束 `<T: ...>` 或 `type` 右侧）；
   * **`E0344_NON_CONST_EXPR`**：`const` 常量初值、定长数组长度 `[N]T` 或常量泛型实参不是合法的编译期常量表达式（或整数常量求值溢出/除零/数组长度小于 0）。
3. **在 [`next/09_attributes_registry.md`](../next/09_attributes_registry.md) 登记 `@builtin` 属性及其封闭参数 Schema（修复 M4）**：
   * **属性名**：`builtin`（状态：`现行`；附着位置：`StructDecl / EnumDecl / ErrorDecl / TraitDecl / FnDecl / TypeAliasDecl`）；
   * **参数形态**：严格执行 **§2.1 第 2 条定义的 12 类封闭子 Schema**，任何未登记的子类别、未知键值或非法组合在 `builtin-check` 与编译器加载时直接报错；
   * **专属门禁**：仅允许出现在 `ownerPkg === "<builtin>"` 的内建预装载模块中；用户代码使用 `@builtin` 一律报 **`E0112_UNKNOWN_ATTRIBUTE`**。

---

### 4.3 法则三：`library/builtin/*.jni` 的 `jenny_decl` 全量声明规范（100% 对齐 B1、B2、M1）

通过 `node src/jenny.ts builtin-sync`，从 [`next/10_builtins_registry.md`](../next/10_builtins_registry.md) 生成的 5 个 `.jni` 文件将在 `jenny_decl` 块中完整包含以下声明（所有 `pub const` 均带机器可读初值 `= Expr`，所有布局均严格对齐现行规范）：

#### 1. `library/builtin/scalars.jni`（含 `isize`/`usize` 平台字长透明别名、标量类型集别名、12 个定宽标量、44 个带初值的 `pub const`、~206 个方法、`ptr<T>`、`Slice<T>`、`Array<T, const N: isize>`、`Nullable<T>`、`HeapBox<T>`、`Range<T>`/`RangeInclusive<T>`、`sizeof`/`alignof`）
```jenny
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

// 3. 12 个定宽标量原语及其关联常量（全部带机器可读初值）与方法
@builtin(scalar, ownership = "TrivialCopy", layout = "scalar(8)")
pub struct i64 {
  pub const MIN: i64 = -9223372036854775807 - 1
  pub const MAX: i64 = 9223372036854775807
  pub const BITS: u32 = 64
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

// （其余 11 个定宽标量 i8, i16, i32, u8, u16, u32, u64, f32, f64, bool, char 同理全量展开；isize/usize 经透明别名直接复用 i64/u64 或 i32/u32）

// 3. 内部指针描述类与核心构造器关联的内部泛型类（非 pub，用户仅可写 []T, [N]T, T?, heap T）
@builtin(pointer_primitive, ownership = "TrivialCopy", layout = "fields")
struct ptr<T> {
  val: usize,
}

@builtin(type_ctor, syntax = "[]T", ownership = "View", layout = "fields", iter_elem = "T")
struct Slice<T> {
  data: ptr<T>,
  len_and_tag: usize,
}

impl<T> Slice<T> {
  pub fn len(self) -> isize
    ensures result >= 0
  pub fn is_empty(self) -> bool
    ensures result == (self.len() == 0)
  @builtin(ret_view, source = "selfIn")
  pub fn slice(self, start: isize, len: isize) -> []T
    requires 0 <= start && 0 <= len && start + len <= self.len()
    ensures result.len() == len
  pub fn get(self, i: isize) -> T ! BoundsError
  pub fn get_opt(self, i: isize) -> T?
  pub fn to_string(self) -> String
}

// 使用受控常量泛型参数 <T, const N: isize> 完整表达定长数组 [N]T（修复 B2）
@builtin(type_ctor, syntax = "[N]T", ownership = "Structural", layout = "array(T, N)", iter_elem = "T")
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

@builtin(ref_ctor, syntax = "heap T", ownership = "UniqueMove", needs_drop = true, layout = "fields")
struct HeapBox<T> {
  ptr: ptr<T>,
}

// 4. 公开区间名义泛型类与内建类型查询算符
@builtin(builtin_struct, ownership = "Structural", layout = "fields", iter_elem = "T")
pub struct Range<T> {
  pub start: T,
  pub end: T,
}

impl<T: Ord> Range<T> {
  pub fn is_empty(self) -> bool
  pub fn contains(self, item: T) -> bool
}

@builtin(builtin_struct, ownership = "Structural", layout = "fields", iter_elem = "T")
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

#### 2. `library/builtin/marker.jni`、`string.jni`、`slots.jni`、`vec.jni`（严格对齐现行规范布局与 `isize` 自适应，修复 B1）
* **`marker.jni`**：
  * `@builtin(marker_trait)` 标注的 `TrivialCopy` / `SharedValue` / `Send` / `Sync`；
  * `@builtin(builtin_enum)` 标注的 `Ordering { Less, Equal, Greater }`；
  * `@builtin(protocol_trait)` 标注的 `Eq` / `Ord` / `Hash` / `Default` / `Clone`；
  * `@builtin(builtin_error)` 标注的 `BoundsError { IndexOutOfBounds { index: isize, len: isize } }`、`CastError { Overflow, NaNToInt, InvalidCodepoint }`；
  * **对齐 `core/04 §2.1–§2.3` 的 `AnyError`**：
    ```jenny
    @builtin(error_any, ownership = "SharedValue", layout = "fields")
    pub struct AnyError {
      code: u64,
      payload: i64,
    }
    ```
  * 具名错误隐式基类特征 `@builtin(error_base) trait ErrorValue` 与 `@builtin(error_parent_base) trait ChainedError`；
  * 内部枚举 `@builtin(type_ctor, syntax = "T ! E", ownership = "Structural", layout = "result(T, E)") enum Result<T, E> { Ok(T), Err(E) }`；
  * 内部动态特征对象 `@builtin(type_ctor, syntax = "dyn Trait", ownership = "ModeDependent", layout = "fields") struct DynObject<Trait> { data: ptr<u8>, vtable: ptr<u8> }`；
  * `@builtin(type_query, query = "typeid") pub fn typeid<T>() -> u64`。
* **`string.jni`**：
  * `StrError`；
  * **对齐 `core/01 §1.1` 现行两态位域编码的 `String` / `str` / `literal`**（$2P$：64位 $16\text{B}$ / 32位 $8\text{B}$，公开 `.len()` 返回 `isize`）：
    ```jenny
    @builtin(builtin_struct, ownership = "SharedValue", layout = "fields", iter_elem = "char")
    pub struct String {
      data: ptr<u8>,
      len_and_tag: usize,
    }
    @builtin(builtin_struct, ownership = "View", layout = "fields", iter_elem = "char")
    pub struct str {
      data: ptr<u8>,
      len_and_tag: usize,
    }
    @builtin(builtin_struct, ownership = "TrivialCopy", layout = "fields", iter_elem = "char")
    pub struct literal {
      data: ptr<u8>,
      len_and_tag: usize,
    }
    ```
    及全量内建方法、`@operator("+")`、`@operator("[]")`。
* **`slots.jni` & `vec.jni`**：
  * `pub enum SlotPut<T> { Placed { index: isize }, Full { index: isize, evicted: T } }`；
  * **对齐 `surface/03 §3` 的 `SlotBuf<T>`**（$3P$：64位 $24\text{B}$ / 32位 $12\text{B}$，含槽位指针、占用位图指针与容量/活槽计数，公开 `.len()` / `.cap()` 返回 `isize`）：
    ```jenny
    @builtin(builtin_struct, ownership = "UniqueMove", needs_drop = true, layout = "fields", iter_elem = "T")
    pub struct SlotBuf<T> {
      slots: ptr<T>,
      meta: ptr<usize>,
      cap_and_len: isize,
    }
    ```
  * **对齐 `surface/03 §4` 的 `Vec<T>`**（$3P$：64位 $24\text{B}$ / 32位 $12\text{B}$，公开 `.len()` / `.cap()` 返回 `isize`）：
    ```jenny
    @builtin(builtin_struct, ownership = "UniqueMove", needs_drop = true, layout = "fields", iter_elem = "T")
    pub struct Vec<T> {
      data: ptr<T>,
      len: isize,
      cap: isize,
    }
    ```

---

### 4.4 法则四：三阶段 AST/IR 流水线（Surface `TypeExpr` $\to$ 语义 `TypeCtor` 关联内建声明 $\to$ C99 展开）与受控布局算子（修复 B3, M3, M4, A.5）

采纳评审 B3 与 M3 的关键指正：**不把核心类型构造器的特殊语义（空位窄化、错误通道、视图源追踪、存储域生命周期）抹平为无差别的普通 `struct`**，而是建立**“统一构造器登记与语义 `TypeCtor` 分发 + `.jni` 统一承载方法/常量/逻辑布局元数据”**的三阶段架构：

1. **阶段一：表层语法树（Surface AST，`frontend/surface_ast.ts`）——保留源码语法糖与访问门禁**
   * 解析器产出的 Surface AST 保持 `TypeSlice`（`[]T`）、`TypeArray`（`[N]T`）、`TypeNullable`（`T?`）、`TypeResult`（`T ! E`）、`TypeDyn`（`dyn Trait`）、`TypeRef`（`heap T` / `gc T` / `arena('a) T` / `shared(mode) T`）等语法节点。
   * 名字解析器（`resolver.ts`）在表层拦截用户代码直接书写非 `pub` 的内部类名（`ptr<T>`、`Slice<T>`、`Array<T, N>`、`Nullable<T>`、`Result<T, E>`、`DynObject<Trait>`、`HeapBox<T>`）或访问内建类型的私有字段。

2. **阶段二：语义层（Sema `TypeCtor` 模型 & 受控布局解释器 `evalLayout`）——专用构造器语义与统一声明表协同**
   * **语义 `TypeCtor` 模型（回应 B3）**：
     * 语义层类型表示为结构化的 `SemanticType = { ctor: TypeCtor, typeArgs: SemanticType[], constArgs: ConstValue[], decl?: BuiltinOrUserDecl }`，其中 `TypeCtor` 包含：
       * `Scalar(prim)`、`Void`、`Never`
       * `Slice`（关联 `Slice<T>` 声明，保留 `View` 与 Origin 语义）
       * `Array`（关联 `Array<T, const N: isize>` 声明，携带求值后的常量实参 `N`）
       * `Nullable`（关联 `Nullable<T>` 声明，保留 `null`、`some` 模式窄化与空位优化语义）
       * `Result`（关联 `Result<T, E>` 声明，保留受限位置、`?`/`catch` 与双通道错误语义）
       * `Dyn`（关联 `DynObject<Trait>` 声明，保留 vtable 擦除与存储修饰语义）
       * `Ref(kind, mode, brand)`（关联 `HeapBox<T>` / `GcRef<T>` / `WeakGcRef<T>` / `ArenaBrandRef<T, 'a>` / `SharedSync<T, Mode>` 声明，保留各存储域的所有权、借用锁与品牌逃逸规则）
       * `Tuple(arity)`、`Fn(track, paramModes)`、`Nominal(pkg, name)`
     * **统一的方法、常量、算符与迭代元素查找**：所有 `SemanticType` 通过其关联的 `decl`（来自预装载的 `library/builtin/*.jni` AST 或用户 AST）经统一的泛型实参代换 `subst(typeArgs, constArgs)` 查找方法签名、关联常量、`@operator` 与 `iter_elem`，彻底消除 `decl_check.ts` 手写伪造 AST 与 `types.ts` 的双轨方法查表。
   * **受控布局算子解释器 `evalLayout`（回应 B2, M3）**：
     * [`compiler/src/sema/type_id.ts`](../../../../compiler/src/sema/type_id.ts) 中的 `evalLayout` 升级为驱动 `@builtin(..., layout = "...")` 的**受控布局算子解释器**，仅包含 6 个正交算子，无需针对具体容器名写死字节数：
       1. `scalar(N)`：14 个标量原语的基础字节数与对齐（`isize`/`usize` 按目标平台指针位宽参数化，$64\text{位}=8\text{B}$，$32\text{位}=4\text{B}$）；
       2. `fields`：按 `struct` 声明中的字段列表（含 `ptr<T> { val: usize }` 与 `len: isize`）执行标准 C ABI 顺序对齐累加（64位下自动算出 `ptr<T>`=$8\text{B}$、`HeapBox`=$8\text{B}$、`GcRef`=$8\text{B}$、`WeakGcRef`=$8\text{B}$、`ArenaBrandRef`=$16\text{B}$、`AnyError`=$16\text{B}$、`String`/`str`/`literal`/`Slice`/`DynObject`=$16\text{B}$、`Vec`/`SlotBuf`=$24\text{B}$；32位下自动算出 `Slice`/`String`=$8\text{B}$、`Vec`/`SlotBuf`=$12\text{B}$）；
       3. `array(T, N)`：读取 `Array<T, const N: isize>` 的常量实参 $N$，计算 $\text{size} = N \times \text{sizeof}(T),\ \text{align} = \text{alignof}(T)$；
       4. `nullable(T)`：当 `T` 为非空指针/句柄（`heap T`、`gc T`、`shared(mode) T`）时复用空指针位模式（$\text{size} = \text{sizeof}(T)$）；当 `T` 为 `arena('a) T` 时复用 `idx == UINT32_MAX` 空位（仍为 $16\text{B}$）；其余满位宽类型按 `{ has_val: bool, pad, val: T }` 计算；
       5. `result(T, E)`：按 `core/04` 计算 `T ! E` 布局；
       6. `enum`：无载荷枚举为 $4\text{B}$（`i32` tag），带载荷枚举按 `tag + max_align_pad + max(variant_payload)` 计算。

3. **阶段三：后端代码生成层（C99 Codegen & `libjenny_rt`）——按 ABI 规范展开与内联优化（回应 B1, A.5）**
   * 在生成 C99 代码时，根据 `@builtin` 类别与目标 ABI 映射为 C99 表示（并通过 C99 `sizeof`/`offsetof` 静态断言测试验证与 Sema `evalLayout` 一致）：
     1. **单指针句柄展开为 C99 指针**：`ptr<T>`、`HeapBox<T>`（`heap T`）、`GcRef<T>`（`gc T`）展开为 `T*`（$1P$）；
     2. **双字段/多字段句柄与容器映射为与运行时头文件同构的 C99 `struct`**（`isize` 映射为 `ptrdiff_t`，`usize` 映射为 `size_t`，32/64 位天然自适应）：
        * `WeakGcRef<T>`（`weak gc T`）映射为 `struct { uint32_t entry_idx; uint32_t gen; }`（$8\text{B}$）；
        * `ArenaBrandRef<T, 'a>`（`arena('a) T` / `arena T`）映射为 `struct { uint32_t idx; uint32_t gen; T* obj; }`（遵循 `next/04` M-S2，**绝不折叠为单指针 $1P$**）；
        * `AnyError` 映射为 `jn_any_error_t { uint64_t code; int64_t payload; }`（$16\text{B}$，遵循 `core/04 §2.1`）；
        * `Vec<T>` 映射为 `struct { T* data; ptrdiff_t len; ptrdiff_t cap; }`（$3P$：64位 24B / 32位 12B，`v.len()` 直接读取 `v.len`，零跨位宽扩展开销）；
        * `Slice<T>`、`String`、`str`、`literal`、`SlotBuf<T>` 映射为对应的扁平 C99 `struct`；
     3. **定长数组 `Array<T, N>`**：映射为 C99 数组（按值传递时包裹于 `struct { T data[N]; }`）；
     4. **内建只读访问与算术的后端内联优化**：对 `.len()` / `.cap()` 及 `wrapping_*` 等内建方法，C99 后端生成直接字段读取或 C99 算术表达式（运行期零额外包装开销为**设计目标值，待 C99 后端实测验证**）。

---

## 5. 跨卷与编译器受影响触点清单

| 类别 | 文件路径 | 变更内容 |
| :--- | :--- | :--- |
| **规范卷** | [`docs/design/specs/next/00_syntax_and_control_flow.md`](../next/00_syntax_and_control_flow.md) | §1.2/§2.1/§2.4/附录 A：将 `const` 正式收入全局保留关键字表；引入 `ConstDecl`（强制要求 `= Expr`）、`TypeAliasDecl`、`ConstGenericParam`（`<const N: isize>`）与 `TypeUnionBound`（`<T: A \| B>`）；明确从旧 `static` 编译期常量迁移至 `const` 的规则；为 `EnumDecl`/`ErrorDecl`/`TraitDecl` 补齐 `[ AttributeList ]` |
| **规范卷** | [`docs/design/specs/next/01_traits_and_generics.md`](../next/01_traits_and_generics.md) | §1.1/§1.2/§3.1/§4.1：补齐 `Default` 与 `Clone` 的完整语义规则（自动满足集、深浅拷贝与所有权交互）；补充受控常量泛型 `<T, const N: isize>` 与类型并集约束 `<T: T1 \| T2>` 在三模式泛型（含 `Debug` 字典传递模式与单态化模式）下的完整规则 |
| **规范卷** | [`docs/design/specs/next/08_diagnostics_registry.md`](../next/08_diagnostics_registry.md) | 新增登记专用诊断码 **`E0342_CYCLIC_TYPE_OR_CONST`**（类型别名或常量循环依赖）、**`E0343_TYPE_SET_IN_VALUE_POSITION`**（类型集误用为值类型）、**`E0344_NON_CONST_EXPR`**（非常量表达式或常量求值越界） |
| **规范卷** | [`docs/design/specs/next/09_attributes_registry.md`](../next/09_attributes_registry.md) | 登记 `@builtin` 属性及其 12 类封闭参数 Schema（限定仅 `ownerPkg === "<builtin>"` 可用，用户代码使用报 `E0112`） |
| **规范卷** | [`docs/design/specs/next/10_builtins_registry.md`](../next/10_builtins_registry.md) | 表 1、表 3、表 4 补齐：将 `.len()` / `.cap()` / 下标与 `SlotPut` 索引统一升级为 `isize`；补齐 50 个标量常量的机器可读 `= Expr` 初值、5 个标量类型集别名、`ptr<T>`、`Array<T, const N: isize>`、`Slice<T>`、`Nullable<T>`、`Result<T, E>`、`DynObject<Trait>`、`HeapBox<T>`、`Default`/`Clone` |
| **规范卷** | [`docs/design/specs/surface/03_stdlib_surface.md`](../surface/03_stdlib_surface.md) & [`core/01_types.md`](../core/01_types.md) | 将 `S1-PATCH-1` 有符号长度/下标契约从固定 `i64` 升级为 32/64 位自适应有符号 `isize`；对齐 `SlotPut<T>` 记录变体；补充 `const`、`type` 别名、`<T, const N: isize>` 与 `@builtin` 说明 |
| **同步工具** | [`compiler/src/sema/builtin_sync.ts`](../../../../compiler/src/sema/builtin_sync.ts) | 升级 `.jni` 生成器与 `builtin-check`：输出全量带 `@builtin` 封闭 Schema 与常量初值的 `.jni` 声明，并新增 **`.jni` AST $\leftrightarrow$ `builtins.gen.ts` 逐项语义一致性校验** |
| **前端与语义** | `rd_parser.ts`、`desugar.ts`、`resolver.ts`、`decl_check.ts`、`types.ts`、`type_id.ts` | 支持 `ConstDecl`、`TypeAliasDecl`、`ConstGenericParam`（`<const N: isize>`）、`TypeUnionBound`；由编译器内置预装载通道注入 `ownerPkg = "<builtin>"` 的 `.jni` AST；实现语义 `TypeCtor` 分发与 6 算子受控 `evalLayout` |

---

## 6. 准出验收标准（Gate Criteria，对齐评审 M6 全量扩展）

1. **`builtin-check` 全量解析、封闭 Schema 与双路语义等价门禁**：
   * `node src/jenny.ts builtin-check` 对 `library/builtin/{marker,scalars,string,vec,slots}.jni` 执行词法、语法、`@builtin` 封闭参数 Schema 校验，且逐项比对 `.jni` AST 与 `builtins.gen.ts` 的类型名、所有权谓词、布局描述、50 个常量初值、~250 个方法签名、返回视图源（`selfIn`）、错误通道与 Trait 满足性，**0 差异、0 诊断错误**；
2. **全量物理布局与 32/64 位 ABI 对照断言测试（修复 B1, M6）**：
   * 在 64 位基线与 `P-01` 32 位对照下，对 §2.2 覆盖矩阵的全部内建类型执行 `sizeof<T>()` / `alignof<T>()` 断言：64 位下 `sizeof<String>() == 16`、`sizeof<Vec<i64>>() == 24`、`sizeof<SlotBuf<i64>>() == 24`、`sizeof<[]i64>() == 16`、`sizeof<[4]i64>() == 32`、`sizeof<heap i64>() == 8`、`sizeof<AnyError>() == 16`（32 位下 `String`/`[]T` 自动收敛为 `8B`、`Vec`/`SlotBuf` 自动收敛为 `12B`），以及 Stage 3 的 `WeakGcRef`（8B）、`ArenaBrandRef`（16B/12B）与可空空位优化（`sizeof<(heap i64)?>() == 8`、`sizeof<i64?>() == 16`）；
3. **信任边界、`builtin` 名字空间防冲突与私有封装正反例测试（修复 M4, M6）**：
   * 用户代码定义与任何 `builtin` 声明同名的 `struct`/`enum`/`error`/`trait`/`type` 报 **`E0317_DUPLICATE_NAME`**；
   * 用户代码（即使放置在伪造的 `library/builtin/` 相对路径下）书写 `@builtin(...)` 报 **`E0112_UNKNOWN_ATTRIBUTE`**；
   * 用户代码直接书写非公开内部类名 `ptr<i64>`、`Slice<i64>`、`Array<i64, 4>`、`Nullable<i64>`、`Result<i64, MyErr>` 或直接访问内建类型私有字段 `v.data` / `s.len_and_tag` 静态报错拦截；
4. **`const`、受控常量泛型 `<T, const N: isize>`、`type` 别名与 `<T: A | B>` 正反例测试（修复 B2, B4, M1, M6）**：
   * **正例**：
     1. 顶层/`struct` 内/`impl` 内 `const` 声明、50 个内建标量常量（`i64.MIN`、`u64.MAX`、`f64.INFINITY` 等）CTFE 求值、作为数组长度 `[Limits.MAX]u8`；
     2. 受控常量泛型 `Array<T, const N: isize>`（`[4]i32` 与 `[2 + 2]i32` 类型相等且 `.len() == 4`）及用户自定义 `struct SmallBuf<T, const N: isize> { data: [N]T }` 在字典传递模式与单态化模式下的实例化与方法调用；
     3. 普通透明类型别名 `pub type Pair<K, V> = (K, V)` 展开，以及间接类型集别名 `type MyInt = SignedInt` 在 `<T: MyInt>` 与 `<T: SignedInt + Default>`（字典模式与单态化模式）下的定义与调用；
   * **反例**：
     1. `type A = B; type B = A` 或 `const C1: i64 = C2; const C2: i64 = C1` 报 **`E0342_CYCLIC_TYPE_OR_CONST`**；
     2. 将 `i32 | i64`、`SignedInt` 或间接类型集别名 `MyInt` 用于变量/参数/返回值/字段类型（如 `val x: MyInt = 1`）报 **`E0343_TYPE_SET_IN_VALUE_POSITION`**；
     3. 用运行期变量作 `const` 初值或数组长度（`val n = 4; val a: [n]i32`）或负数组长度 `[-1]i32` 报 **`E0344_NON_CONST_EXPR`**；用浮点数声明常量泛型 `<const F: f64>` 静态报错；
     4. 以不在候选集内的类型（如 `String`）实例化 `<T: SignedInt>`，或组合出空交集 `<T: SignedInt + UnsignedInt>`，报 **`E0515_TRAIT_BOUND_UNSATISFIED`**；
5. **全量回归与健全性门禁（修复 M6）**：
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

### A.7 `v6` 针对独立评审（B1–B4、M1–M6、A.5）的逐项闭环核对表

| 评审项 | 核心问题摘要 | `v6` 闭环方案与所在章节 | 状态 |
| :---: | :--- | :--- | :---: |
| **B1** | `WeakGcRef`、`ArenaBrandRef`、`AnyError`、`SlotBuf`、`len: isize`、`is_ascii` 布局与现行规范冲突 | 见 **§2.2 覆盖矩阵、§4.3、§4.4**：<br>1. `WeakGcRef<T>` 修正为 `8B { entry_idx: u32, gen: u32 }`（对齐 `next/03 §5.1`）；<br>2. `ArenaBrandRef<T, 'a>` 修正为 `16B { idx: u32, gen: u32, obj: ptr<T> }`（`arena str` 为 `24B`，绝不折叠为 `1P`，对齐 `next/04` M-S2）；<br>3. `AnyError` 修正为 `16B { code: u64, payload: i64 }`（对齐 `core/04 §2.1–§2.3`）；<br>4. `SlotBuf<T>` 修正为 `3P { slots: ptr<T>, meta: ptr<usize>, cap_and_len: isize }`；<br>5. **用户拍板裁定（2026-11-01）**：将公开 `.len()` / `.cap()` / 下标与容器内部字段统一升级为 32/64 位自适应有符号 **`isize`**（协同更新 `P-01`、`core/01`、`surface/03`、`next/10`）；<br>6. `String`/`str`/`literal`/`Slice` 统一使用现行 `len_and_tag: usize`（`len:(8P-2)bit + tag:2bit`），移除未合入的 `P-05` `is_ascii`。 | ✅ 已关闭 |
| **B2** | `[N]T` 缺乏常量泛型参数声明模型，`struct Array<T> {}` 空结构体无法计算 `N * sizeof(T)` | 见 **§2.5、§4.2、§4.3**：<br>1. 引入受控常量泛型参数 **`ConstGenericParam = "const" , Ident , ":" , TypePath`**（限 12 个整数标量、`bool`、`char`，禁浮点）；<br>2. 将定长数组正式声明为 `@builtin(type_ctor, syntax = "[N]T", ownership = "Structural", layout = "array(T, N)", iter_elem = "T") struct Array<T, const N: isize> {}` 及 `impl<T, const N: isize> Array<T, N>`（`len(self) -> isize` 直接 `ensures result == N`）；<br>3. 完整定义常量实参 CTFE 求值（`E0344`）、类型相等性（`[4]i32 == [2+2]i32`）、`array(T, N)` 布局计算（`N * sizeof(T)`）与三模式泛型传递规则。 | ✅ 已关闭 |
| **B3** | 普通名义 `struct`/`enum` 不能替代核心类型构造语义（空位、错误通道、视图源、存储域） | 见 **§2.1、§2.2、§4.4**：<br>1. 收敛目标：不把核心类型构造器退化为无特殊语义的普通 `struct`；<br>2. 明确语义层 `TypeCtor` 模型（保留 `Nullable` 空位/窄化、`Result` 错误通道、`Slice` 视图 Origin、`Ref` 存储域/品牌、`Tuple`/`Fn` 变长元数与参数模态），同时关联 `.jni` 声明以统一方法、常量、算符与逻辑布局查询。 | ✅ 已关闭 |
| **B4** | `type MyInt = SignedInt` 分类二义性、误用 `E0311`/`E0317`、与三模式泛型冲突、定义处检查不足 | 见 **§2.4、§4.2、§5**：<br>1. 按展开后的语义 DAG 递归判定 `ValueTypeAlias` 与 `TypeSetAlias`（支持模块内前向引用）；<br>2. 在 `next/08` 新增登记专用诊断码 **`E0342_CYCLIC_TYPE_OR_CONST`** 与 **`E0343_TYPE_SET_IN_VALUE_POSITION`**；<br>3. 补齐字典传递模式（`Debug` 默认）下闭集候选的 `JnTypeDict` 操作见证槽位（Closed-Set Witness Slots）；<br>4. 明确候选去重、空交集报错、返回类型与错误通道 100% 精确相等（不做 `literal <: String <: str` 隐式退化）。 | ✅ 已关闭 |
| **M1** | `ConstDecl` 初值可选不一致、内建常量缺机器可读初值、旧 `static` 迁移协议与复合 CTFE 缺失 | 见 **§4.1、§4.2、§4.3**：<br>1. `ConstDecl` 在 EBNF 与所有位置（含 `scalars.jni` 50 个常量）一律强制要求 `= Expr` 机器可读初值；<br>2. 补齐数组 `[e1, ...]` / `[e; N]` 与元组 `(e1, ...)` 的递归 CTFE 规则；<br>3. 明确现有标量 `static` 常量一次性迁移至 `const` 的切换与诊断规则。 | ✅ 已关闭 |
| **M2** | 总表漏列 `void`/`never`/`Ordering`/`SlotPut`/`FiberLocal`，`Default`/`Clone` 缺完整语义规则 | 见 **§2.2、§2.6**：<br>1. §2.2 升级为覆盖全部 22 类核心 `TypeExpr` 与内建声明的完整矩阵（补齐 `void`、`never`、`Ordering`、`SlotPut<T>`、`FiberLocal<T>` 等）；<br>2. 新增 **§2.6**，完整定义 `Default` 与 `Clone` 的自动满足集合、用户实现要求以及与 `TrivialCopy`/`SharedValue`/`UniqueMove` 的交互规则。 | ✅ 已关闭 |
| **M3** | 字段累加无法覆盖位域、空位优化、`enum` 载荷、`T ! E` 与 `arena str` 布局 | 见 **§2.1、§4.4**：<br>将 `evalLayout` 定义为包含 6 个受控算子（`scalar(N)`、`fields`、`array(T, N)`、`nullable(T)`、`result(T, E)`、`enum`）的布局解释器，并将 `.jni` 私有字段明确定位为“逻辑布局描述”。 | ✅ 已关闭 |
| **M4** | `@builtin` 参数 `any` 过宽、路径判断易伪造、`.jni` 与 `builtins.gen.ts` 双路消费不一致 | 见 **§2.1、§4.2、§6**：<br>1. 定义 `@builtin` 的 12 类封闭参数 Schema；<br>2. 由编译器内置预装载通道注入不可伪造的 `ownerPkg = "<builtin>"`；<br>3. 规定 `.jni` AST 为声明/签名/常量的唯一消费源，并在 `builtin-check` 中强制执行 `.jni` AST $\leftrightarrow$ `builtins.gen.ts` 逐项语义等价校验。 | ✅ 已关闭 |
| **M5** | 误将临界区禁 `.await` 写为 `E0706`、提前写入 `P-05` `is_ascii`、漏列 `P-01` 前置依赖 | 见 **提案头部、§2.2**：<br>1. 修正为 **`E0705_LOCK_ACROSS_AWAIT`**；<br>2. 移除未合入的 `P-05` `is_ascii`；<br>3. 在提案头部将 **`P-01`（整数与 `usize`/`isize`）** 列为直接前置关联提案。 | ✅ 已关闭 |
| **M6** | 验收标准不足以覆盖全量签名差分、32/64 位布局断言、正反例与健全性门禁，且末行重复 | 见 **§6**：<br>扩充为 5 大类端到端准出验收门禁（含双路逐项差分、全量布局断言、信任边界与 `E0342`–`E0344` 正反例、`regress.ts` + `spec_corpus --strict` + `ref_exec` + `fuzz` + `--catalog` 全绿），并清理重复行。 | ✅ 已关闭 |
| **A.5** | “100% 零开销”绝对承诺、“真实物理布局”措辞、`const` 关键字词法地位未写明 | 见 **§2.2、§3、§4.1、§4.4**：<br>1. 所有性能与零开销表述统一改为“目标值（待实测）”；<br>2. 统一改称“逻辑布局描述（经 ABI 对照测试验证与 C99 表示一致）”；<br>3. 明确 `const` 收入 `next/00 §1.2` 全局保留关键字表。 | ✅ 已关闭 |
