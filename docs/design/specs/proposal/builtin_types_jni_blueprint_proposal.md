# 语言内建基础类型（`builtin`）单一真值源、双路生成（`.jni` 展示蓝图 + 编译器规则表）与 `builtin` / `std` 分层设计提案（P-14）

> **状态**：**待复审（v3，2026-10-31，已按第二轮独立评审定点修订）**
> **优先级**：**P0（语言内建底座与单一真值源闭环）**
> **建议实施阶段**：**阶段 1 末（`S1.4b` 收尾 / `S1.5` 前置）落地阶段 1 现行内建类型真值表与双路生成器；阶段 2（M5）随 `next/04` 扩展存储域内建项**
> **关联规范卷**：[`../next/10_builtins_registry.md`](../next/10_builtins_registry.md)（新增单一真值源卷）、[`../surface/03_stdlib_surface.md`](../surface/03_stdlib_surface.md)、[`../core/01_types.md`](../core/01_types.md) §1–§8、[`../core/02_ownership_and_borrowing.md`](../core/02_ownership_and_borrowing.md) §3.3、[`../core/04_errors_and_effects.md`](../core/04_errors_and_effects.md) §1、[`../surface/02_modules_and_blueprint.md`](../surface/02_modules_and_blueprint.md) §4.1、[`../next/01_traits_and_generics.md`](../next/01_traits_and_generics.md) §1.1/§1.4、[`../next/08_diagnostics_registry.md`](../next/08_diagnostics_registry.md)

---

## 0. 版本修订摘要

### 0.1 v3 定点修订摘要（响应第二轮独立评审 R2-B1、R2-M1～M4、R2-m1～m3）

1. **修正内建与标准库错误码为现行 64 位复合编码（响应 `R2-B1`）**：
   * 严格遵循 [`core/04_errors_and_effects.md` §1.1 第 2 条](../core/04_errors_and_effects.md) 的 64 位复合判别码公式：
     $$\text{ErrorCode}_{64} = \big(\text{fnv1a}_{32}(\text{typeKey}) \ll 32\big) \;\mid\mid\; \text{fnv1a}_{32}(\text{variantKey})$$
   * 内建具名错误仅替换高 32 位的类型键：`typeKey = "builtin.<ErrorName>"`（如 `"builtin.BoundsError"`），低 32 位仍为 `variantKey = "<VariantName>"`（如 `"OutOfBounds"`）；标准库包错误遵循普通包规则 `typeKey = "std.<submod>.<ErrorName>"`、`variantKey = "<VariantName>"`；保持 `AnyError` 按高 32 位类型还原与错误并集编码空间正交性。
2. **消除规范间重复签名表并在 `next/10` 中纳入结构化契约列（响应 `R2-M1`）**：
   * `next/10_builtins_registry.md` 落地后，`surface/03`（§2–§4）与 `core/01`（§1.3/§2/§3）不再重复维护方法签名表，仅保留语义规则、物理布局说明并引用 `next/10` 与 `library/builtin/*.jni`；
   * `next/10` 表 3 显式新增 **`契约（requires / ensures）`** 列，由 `builtin-sync` 直接生成至 `library/builtin/*.jni` 的方法契约子句中。
3. **补齐阶段 1 全量内建方法表与原语关联常量表（响应 `R2-M2` 与用户补充裁定）**：
   * 新增 **内建原语关联常量表（`BUILTIN_CONSTS`）**：覆盖 10 个整数标量的 `MIN` / `MAX` / `BITS`、浮点 `f32`/`f64` 的 `MIN` / `MAX` / `MIN_POSITIVE` / `EPSILON` / `INFINITY` / `NEG_INFINITY` / `NAN` / `BITS`、以及 `char` 的 `MIN` / `MAX` / `REPLACEMENT_CHAR` / `BITS`（与承载 `PI`/`TAU`/`E` 超越常数的 `std.math` 正交分离）；
   * 补齐浮点判别方法：`f32`/`f64` 的 `is_nan(self) -> bool`、`is_infinite(self) -> bool`、`is_finite(self) -> bool`；
   * 补齐 [`core/01 §1.3`](../core/01_types.md) 整数显式变体：`wrapping_neg`、`wrapping_shl`、`wrapping_shr`、`checked_neg`、`checked_shl`、`checked_shr`；
   * 补齐 [`core/01 §3.1`](../core/01_types.md) 动态字面量池开关：`literal.enable_dynamic_pool() -> void`；
   * 补齐 [`core/04 §1.1`](../core/04_errors_and_effects.md) 错误自动合成方法全集：无条件合成的 `error_code(self) -> i64`、`variant_name(self) -> str`、`message(self) -> String`、`declared_message(self) -> String`、`format(self) -> String`、`to_any_error(self) -> AnyError`，含 `parent` 字段变体的条件合成方法 `into_parent(own self) -> AnyError`，以及 `AnyError` 自身的 `error_code` / `message` / `format`。
4. **对齐 `next/08` 已登记诊断码全名并消除 `impl i64` 解析/诊断矛盾（响应 `R2-M3`、`R2-M4`）**：
   * 统一使用 `next/08` 现行全名：顶层同名冲突使用 **`E0317_DUPLICATE_NAME`**；禁止用 `T { ... }` 构造不可构造内建类型使用 **`E0315_CONSTRUCT_HEAD_NOT_CONSTRUCTIBLE`**；
   * 将 `E0513_ORPHAN_IMPL` 在 `next/08` 升为 `现行` 并明确覆盖三类违例：(a) `impl Trait for Type` 既不在 `Trait` 所属包也不在 `Type` 所属包；(b) 对非本包名义类型（含 `ownerPkg = "<builtin>"` 的 `Vec`/`String`/`SlotBuf`）编写固有 `impl`；(c) 用户手动 `impl` 编译器自动推导的四大标记特征（`TrivialCopy`/`SharedValue`/`Send`/`Sync`）；
   * 保持 `next/00` `ImplDecl` 文法不变：对关键字原语或切片写固有实现（如 `impl i64 { ... }`、`impl str { ... }`）在解析阶段直接报 **`E0105_PARSE_ERROR`**，对名义内建类型写固有实现（如 `impl Vec<i64> { ... }`、`impl String { ... }`）在语义阶段报 **`E0513_ORPHAN_IMPL`**；
   * 内建方法错误通道（`! BoundsError` / `! StrError` / `! CastError`）在 `decl_check.ts` 中映射为 `TypeResult`（经 `?` 或 `catch` 处理；直接 `match` 未覆盖 `err` 分支报 `E0337_NON_EXHAUSTIVE_MATCH`，删除不存在的 `E0403` 与 `try` 表述）。
5. **修正展示蓝图注释格式、真实模块路径与评审状态措辞（响应 `R2-m1`～`R2-m3`）**：
   * `library/builtin/*.jni` 中使用标准文档注释 `/// [builtin] ...` 展示内建元数据，不引入非文法 `@builtin(k = v)` 属性；
   * 修正 §4 触点路径为 `compiler/src/verify/effect_inferencer.ts` 与 `compiler/runtime/jrt.ts`。

### 0.2 v2 修订摘要（响应第一轮评审与用户架构拍板）

* 确立以 `docs/design/specs/next/10_builtins_registry.md` 为唯一真值源，通过 `node src/jenny.ts builtin-sync` **双路生成**面向用户/LLM 的展示蓝图 `library/builtin/*.jni` 与面向编译器内部检验的静态表 `compiler/src/sema/builtins.gen.ts`；编译器在编译用户代码时不解析 `library/builtin/*.jni`。

---

## 1. 背景与痛点剖析

在完成 `S1.4b-3`（重建阶段 1 最小标准库 `library/std/` 与落地 `E0339_UNKNOWN_MEMBER_OR_METHOD`）后，检视语言内建基础类型（标量、切片 `[]T`、`String` / `str` / `literal`、`Vec<T>`、`SlotBuf<T>`、四大标记 `trait`、基础 `error` 等）的定义方式，暴露出三项结构性问题：

1. **内建类型散落在多卷规范表格与手写 `builtins.ts` 中，缺乏统一真值表与 `.jni` 蓝图展示（违背单一真值源铁律 `R-E`）**：
   * 编译器 [`compiler/src/sema/builtins.ts`](../../../../compiler/src/sema/builtins.ts) 手写维护了一套方法表（且漏掉了 `! BoundsError` / `! StrError` 错误通道与部分整数算术变体），而规范散落在 `core/01`、`core/04`、`surface/03` 多处表格中；
   * `library/` 下没有任何供开发者与编码 LLM 直接查阅语言内建类型完整特性的 `.jni` 蓝图文件。
2. **`builtin`（语言内建底座）与 `std`（标准库包）概念混淆、跨卷路径自相矛盾**：
   * 现行 [`core/01 §6–§8`](../core/01_types.md) 与 [`surface/03 §3/§5`](../surface/03_stdlib_surface.md) 将内建类型写为 `std.core.option`、`std.core.result`、`std.core.slots`，而 [`surface/02 §4.1`](../surface/02_modules_and_blueprint.md) 又写为 `std.option`、`std.result`、`std.vec`、`std.string`；
   * **核心矛盾**：`String`、`Vec<T>`、`SlotBuf<T>`、`TrivialCopy`、`Send`、`Sync`、`BoundsError` 等语言内建类型**对用户而言不属于任何包**——它们在任何 `.jn` / `.jni` 源文件（包括无 `Tapestry.toml` 的单文件模式）中天然处于全局作用域，**无需 `import`、不绑定 `Tapestry.toml` 的 `[dependencies]`、也不经过跨包效应门禁**。
3. **普通 `.jni` 语法不能直接充当编译器对内建类型的解析输入**：
   * 内建类型具有诸多编译器公理赋予的底层属性（例如：`Vec<T>` 是 3 字长不透明 `UniqueMove` 容器且禁止字面量构造；`String` 是 2 字长 `SharedValue`；四大标记 `trait` 由编译器结构归纳且禁止用户手写 `impl`；`AnyError` 是万用错误擦除根类型；`i64` / `str` / `[]T` / `T?` 是原语或类型构造器而非 `struct`）；
   * 因此**必须以结构化真值表作为唯一输入，分别向用户侧生成展示型 `library/builtin/*.jni`、向编译器侧生成语义检验表 `builtins.gen.ts`**。

---

## 2. A/B/C 三角取舍评估（[`AGENTS.md`](../../../../AGENTS.md) §3.3 第 1 条）

| 维度 | 取舍与影响分析 |
| :--- | :--- |
| **A（AI 与开发者心智负担）** | **显著降低**：确立“`builtin` 全局免导入（展示蓝图位于 `library/builtin/`）、`std` 显式 `import std.<submod>`（位于 `library/std/`）”的清晰边界，消除 `std.core.*` 幽灵路径；开发者与 LLM 可直接查阅 `library/builtin/*.jni` 了解每个内建类型的所有权分类、契约与完整签名。 |
| **B（静态形式化安全与单一真值源）** | **严格增强**：新增第四个单一真值源 [`docs/design/specs/next/10_builtins_registry.md`](../next/10_builtins_registry.md)（取代 `surface/03` 等处的重复签名表），通过 `jenny builtin-sync` 同时生成 `library/builtin/*.jni` 与 `compiler/src/sema/builtins.gen.ts`，并补齐内建方法错误通道（`! BoundsError` / `! StrError` / `! CastError`）的 `TypeResult` 静态定型。 |
| **C（运行期零成本与编译性能）** | **运行期与编译期双零额外开销**：运行期内存布局与代码生成完全不变；编译期直接使用预生成的静态表 `builtins.gen.ts`，**无需在编译用户代码时动态读取或解析 `library/builtin/*.jni`**。 |

---

## 3. 核心架构设计

### 3.1 法则一：`builtin`（语言内建底座）与 `std`（标准库包）正交二元分层

将 Jenny 的基础能力严格划分为职责正交的两层：

| 维度 | 第 0 层：语言内建层（`builtin`） | 第 1 层：标准库包（`std`） |
| :--- | :--- | :--- |
| **真值源与物理落盘** | • **唯一真值表**：[`docs/design/specs/next/10_builtins_registry.md`](../next/10_builtins_registry.md)<br>• **用户展示蓝图生成物**：**`library/builtin/*.jni`**<br>• **编译器规则表生成物**：**`compiler/src/sema/builtins.gen.ts`** | • **包清单与源码目录**：**`library/std/`**（含 `library/std/Tapestry.toml` 及各子模块 `mod.jni` + `mod.jn`） |
| **包与模块归属** | **对用户不属于任何包**（无 `Tapestry.toml`，严禁 `import builtin.*`）；<br>**编译器内部保留属主标识**：`ownerPkg = "<builtin>"` | 独立标准包 `std`，子模块为 `std.io`、`std.fs`、`std.net`、`std.env`、`std.process`、`std.math` 等 |
| **可见性与重名拦截** | **全局预置（Built-in Prelude）**：在所有 `.jn` / `.jni` 文件（含无清单单文件模式）中天然全局可见，无需 `import`；用户代码在顶层定义与内建名义类型/契约/错误同名的声明时，报 **`E0317_DUPLICATE_NAME`** | **必须显式导入**：使用前必须写 `import std.<submod>`，未导入不可见 |
| **64 位复合错误码规则（[`core/04 §1.1`](../core/04_errors_and_effects.md)）** | 高 32 位类型键取 **`typeKey = "builtin.<ErrorName>"`**，低 32 位变体键取 **`variantKey = "<VariantName>"`**：<br>`code = (fnv1a_32("builtin.<ErrorName>") << 32) \| fnv1a_32("<VariantName>")` | 遵循普通包规则：高 32 位取 `typeKey = "std.<submod>.<ErrorName>"`，低 32 位取 `variantKey = "<VariantName>"` |
| **孤儿规则与实现约束** | 1. 用户包对名义内建类型（`Vec`、`String`、`SlotBuf` 等）编写固有 `impl`、或手动 `impl` 四大自动标记特征（`TrivialCopy`/`SharedValue`/`Send`/`Sync`）时，报 **`E0513_ORPHAN_IMPL`**；对关键字原语或切片（`i64`、`str`、`[]T`）写固有 `impl` 在语法层直接报 **`E0105_PARSE_ERROR`**；<br>2. 用户包**允许**为任何内建类型（含名义类型、标量、切片）实现本包自定义的 `trait`（如 `impl MyTrait for Vec<i64>`、`impl MyTrait for i64`） | 遵循 [`next/01 §1.4`](../next/01_traits_and_generics.md) 标准包级孤儿规则（`Trait` 或目标类型至少一方属于当前包，否则报 `E0513_ORPHAN_IMPL`） |
| **效果门禁（`E0204`）** | 纯内存/数值计算或由存储域专属规则（`AllocGC` / `AllocHandle`）管控，不经 `[dependencies]` 跨包边门禁 | 宿主能力子模块（`io`/`fs`/`net`/`env`/`process`）受 `[package] allow_effects` 与 `[dependencies].std.allow_effects` 双重门禁约束 |

> **规范清理与去重（响应 `R2-M1`）**：
> 1. 废止 [`core/01 §6–§8`](../core/01_types.md)、[`core/02 §3.3`](../core/02_ownership_and_borrowing.md)、[`surface/02 §4.1`](../surface/02_modules_and_blueprint.md)、[`surface/03 §3/§5`](../surface/03_stdlib_surface.md) 中把内建类型或解糖说明挂在 `std.core.option` / `std.core.result` / `std.core.slots` / `std.vec` / `std.string` 下的历史残留写法，统一修正为**语言内建层（`builtin`）**；
> 2. [`surface/03` §2–§4](../surface/03_stdlib_surface.md) 中原有的 `Vec<T>`、`SlotBuf<T>`、`String`/`str`/`literal` 方法签名表格改为引用 [`next/10_builtins_registry.md`](../next/10_builtins_registry.md) 与 `library/builtin/*.jni`，在 `surface/03` 中仅保留语义说明与使用示例，彻底消除多处维护签名表的漂移隐患。

---

### 3.2 法则二：内建类型单一真值表（`next/10_builtins_registry.md`）与双路生成架构

```
          ┌──────────────────────────────────────────────────────────┐
          │   单一真值源：docs/design/specs/next/10_builtins_registry.md │
          │  • 表 1：内建类型、原语、构造器与标记契约元数据表            │
          │  • 表 2：内建具名错误变体与 64 位复合错误码键登记表          │
          │  • 表 3：内建原语关联常量登记表（MIN/MAX/BITS/NAN/INF 等）   │
          │  • 表 4：内建关联函数与实例方法全量表（含 !E、retView、契约）│
          └────────────────────────────┬─────────────────────────────┘
                                       │
                        node src/jenny.ts builtin-sync
                        (由 jenny builtin-check 门禁校验)
                                       │
            ┌──────────────────────────┴──────────────────────────┐
            ▼                                                     ▼
┌───────────────────────────────────────────┐   ┌───────────────────────────────────────────┐
│ 产物 1：library/builtin/*.jni（只读生成物）  │   │ 产物 2：compiler/src/sema/builtins.gen.ts │
│ • 定位：仅向用户与编码 LLM 展示内建类型特性  │   │ • 定位：编译器内部语法与语义检验规则表     │
│ • 内容：文档注释特性说明 + 关联常量 +        │   │ • 内容：BUILTIN_TYPES / BUILTIN_ERRORS /   │
│   方法签名 + requires/ensures 契约子句     │   │   BUILTIN_CONSTS / BUILTIN_METHODS / FUNCS │
│ • 编译器在编译用户代码时不解析这些 .jni 文件 │   │ • 供 resolver / predicates / sema 直接使用 │
└───────────────────────────────────────────┘   └───────────────────────────────────────────┘
```

#### 1. `next/10_builtins_registry.md` 四张核心真值表的结构设计

1. **表 1：内建类型、契约与类型构造器登记表（`BUILTIN_TYPES`）**
   | 名称 | 状态 | 展示蓝图文件 | 内建类别 (`kind`) | 所有权分类 (`ownership`) | 布局概要 (`layout`) | 编译器内建约束 | 定义处 |
   | :--- | :---: | :--- | :--- | :--- | :--- | :--- | :--- |
   | `i8`, `i16`, `i32`, `i64`, `isize`, `u8`, `u16`, `u32`, `u64`, `usize`, `f32`, `f64`, `bool`, `char` | `现行` | `scalars.jni` | `scalar` | `TrivialCopy` | `1B..8B` 标量值 | 允许 `T { v }` 无损拓宽构造；禁止固有 `impl`（解析期 `E0105`） | `core/01 §1` |
   | `[]T` | `现行` | `scalars.jni` | `view` | `View` | `2P (16B @ 64-bit)` | 借用视图（`IsView = true`）；禁止 `T { v }` 构造（`E0315`）與固有 `impl`（`E0105`） | `core/01 §2`, `core/03` |
   | `[N]T` | `现行` | `scalars.jni` | `type_ctor` | `Structural(T)` | `N * sizeof(T)` | 允许 `[N]T { e1..eN }` 或 `[N]T { fill: v }` 构造（`core/01 §2.1`） | `core/01 §2` |
   | `T?` | `现行` | `scalars.jni` | `type_ctor` | `Structural(T)` | 空位优化或标签联合 | 可空类型构造器（禁止写 `Option<T>`，报 `E0107`；原 `core/01 §8` `std.core.option` 归入此处） | `core/01 §6, §8` |
   | `T ! E` | `现行` | `marker.jni` | `type_ctor` | `Structural(T, E)` | 结果通道（双寄存器 ABI） | 错误结果构造器（禁止写 `Result<T, E>`，报 `E0107`；原 `core/01 §8` `std.core.result` 归入此处） | `core/04 §1`, `core/01 §8` |
   | `(T1, T2, ...)` | `现行` | `scalars.jni` | `type_ctor` | `Structural(T1, T2, ...)` | 栈内联积类型 | 匿名元组构造器（至少两项，`.0`/`.1` 访问；原 `core/01 §8` `std.core.tuple` 归入此处） | `core/01 §7, §8` |
   | `Range<T>`, `RangeInclusive<T>` | `现行` | `scalars.jni` | `builtin_struct` | `TrivialCopy` | `{ start: T, end: T }` | 区间构造语法 `a..b`（左闭右开）与 `a..=b`（闭区间）（原 `core/01 §8` `std.core.range` 归入此处） | `core/01 §8`, `next/00 §1.5` |
   | `heap T` | `现行` | `scalars.jni` | `type_ctor` | `UniqueMove` | `1P (8B @ 64-bit)` | 唯一拥有堆盒，经 `new heap` 创建（`surface/03 §1`） | `core/01 §6`, `core/02 §2.2` |
   | `String` | `现行` | `string.jni` | `opaque_struct` | `SharedValue` | `2P (16B @ 64-bit)` | 禁止 `String { ... }` 字面量构造（`E0315`）；禁止用户固有 `impl`（`E0513`） | `core/01 §3.2`, `surface/03 §4` |
   | `str` | `现行` | `string.jni` | `view` | `View` | `2P (16B @ 64-bit)` | 借用字符串视图（`IsView = true`）；禁止 `T { v }` 构造（`E0315`）与固有 `impl`（`E0105`） | `core/01 §3.3`, `core/03` |
   | `literal` | `现行` | `string.jni` | `literal_str` | `TrivialCopy` | `2P (16B @ 64-bit)` | 静态/驻留字面量（`literal <: String <: str`）；禁止 `T { v }` 构造（`E0315`） | `core/01 §3.1` |
   | `Vec<T>` | `现行` | `vec.jni` | `opaque_struct` | `UniqueMove` | `3P (24B @ 64-bit)` | 禁止 `Vec { ... }` 构造（`E0315`）；禁止用户固有 `impl`（`E0513`） | `core/01 §2`, `surface/03 §2` |
   | `SlotBuf<T>` | `现行` | `slots.jni` | `opaque_struct` | `UniqueMove` | `3P (24B @ 64-bit)` | 禁止 `SlotBuf { ... }` 构造（`E0315`）；禁止用户固有 `impl`（`E0513`） | `surface/03 §3` |
   | `SlotPut<T>` | `现行` | `slots.jni` | `builtin_enum` | `Structural(T)` | 标签联合 | 内建枚举 `Placed(i64)` / `Full(T)`；禁止用户固有 `impl`（`E0513`） | `surface/03 §3` |
   | `TrivialCopy`, `SharedValue`, `Send`, `Sync` | `现行` | `marker.jni` | `marker_trait` | `—` | `—` | 编译器自动结构归纳；用户手写 `impl` 报 `E0513_ORPHAN_IMPL` | `core/01 §8`, `next/01 §1.1` |
   | `Eq`, `Ord`, `Hash` | `现行` | `marker.jni` | `builtin_trait` | `—` | `—` | 基础相等/全序/哈希契约（值类型按 `next/01 §1.2` 自动合成，允许用户自定义类型覆写；原 `core/01 §8` `std.core.cmp` 归入此处） | `core/01 §8`, `next/01 §1.2` |
   | `Ordering` | `现行` | `marker.jni` | `builtin_enum` | `TrivialCopy` | `1B` 枚举 | 内建比较结果枚举 `Less` / `Equal` / `Greater`（禁止用户固有 `impl` `E0513`） | `core/01 §8`, `next/01 §1.2` |
   | `AnyError` | `现行` | `marker.jni` | `error_root` | `TrivialCopy` | `2P (16B @ 64-bit)` | 万用错误擦除根类型；禁止具名构造（`E0315`）与用户固有 `impl`（`E0513`） | `core/04 §1` |
   | `BoundsError`, `CastError` | `现行` | `marker.jni` | `builtin_error` | `TrivialCopy` | Tier-1 无载荷错误 | 内建具名错误；禁止用户固有 `impl`（`E0513`） | `core/01 §1.3/§2` |
   | `StrError` | `现行` | `string.jni` | `builtin_error` | `TrivialCopy` | Tier-1 无载荷错误 | 内建具名错误；禁止用户固有 `impl`（`E0513`） | `core/01 §3.2`, `surface/03 §4` |

2. **表 2：内建具名错误与 64 位复合错误码登记表（`BUILTIN_ERRORS`）**
   按 [`core/04 §1.1 第 2 条`](../core/04_errors_and_effects.md)，每个变体的 64 位判别码为 `(fnv1a_32(typeKey) << 32) | fnv1a_32(variantKey)`：

   | 错误名 | 状态 | 展示蓝图 | 变体列表 (`variantKey`) | 高 32 位类型哈希键 (`typeKey`) | 低 32 位变体哈希键 (`variantKey`) | 定义处 |
   | :--- | :---: | :--- | :--- | :--- | :--- | :--- |
   | `BoundsError` | `现行` | `marker.jni` | `OutOfBounds` | `"builtin.BoundsError"` | `"OutOfBounds"` | `core/01 §2` |
   | `CastError` | `现行` | `marker.jni` | `OutOfRange` | `"builtin.CastError"` | `"OutOfRange"` | `core/01 §1.3` |
   | `StrError` | `现行` | `string.jni` | `InvalidUtf8Boundary`, `OutOfBounds`, `DynamicLiteralPoolDisabled` | `"builtin.StrError"` | 各变体名原串 | `core/01 §3.2`, `surface/03 §4` |
   | `ArenaError` | `vnext` | *(阶段 2)* | `Invalid`, `BrandMismatch` | `"builtin.ArenaError"` | 各变体名原串 | `next/04 §4.1` |
   | `HandleError` | `vnext` | *(阶段 2)* | `Invalid`, `Borrowed` | `"builtin.HandleError"` | 各变体名原串 | `next/05 §3` |

3. **表 3：内建原语关联常量登记表（`BUILTIN_CONSTS`）**
   由于 `i8`..`u64`、`isize`、`usize`、`f32`、`f64`、`char` 在词法层均为普通标识符 `ident`（[`next/00 §1.2`](../next/00_syntax_and_control_flow.md)），`<Scalar>.<CONST>` 在表达式中天然解析为 `FieldExpr`（无需修改文法），并与承载数学超越常数（`PI`/`TAU`/`E`）的 `std.math` 正交分离：

   | 宿主原语类型 | 关联常量名 | 状态 | 展示蓝图 | 常量类型 | 值与语义说明 | 定义处 |
   | :--- | :--- | :---: | :--- | :---: | :--- | :--- |
   | 有符号整数 `I` (`i8`, `i16`, `i32`, `i64`, `isize`) | `MIN` | `现行` | `scalars.jni` | `I` | 最小可表示有符号值（$-2^{W-1}$，如 `i8.MIN = -128`，`i64.MIN = -9223372036854775808`） | `core/01 §1` |
   | 有符号整数 `I` (`i8`, `i16`, `i32`, `i64`, `isize`) | `MAX` | `现行` | `scalars.jni` | `I` | 最大可表示有符号值（$2^{W-1}-1$，如 `i8.MAX = 127`，`i64.MAX = 9223372036854775807`） | `core/01 §1` |
   | 有符号整数 `I` (`i8`, `i16`, `i32`, `i64`, `isize`) | `BITS` | `现行` | `scalars.jni` | `u32` | 类型位宽（`8`, `16`, `32`, `64`；`isize.BITS` 随目标字长 $8P$） | `core/01 §1` |
   | 无符号整数 `U` (`u8`, `u16`, `u32`, `u64`, `usize`) | `MIN` | `现行` | `scalars.jni` | `U` | 最小可表示无符号值（恒为 `0`） | `core/01 §1` |
   | 无符号整数 `U` (`u8`, `u16`, `u32`, `u64`, `usize`) | `MAX` | `现行` | `scalars.jni` | `U` | 最大可表示无符号值（$2^W-1$，如 `u8.MAX = 255`，`u32.MAX = 4294967295`） | `core/01 §1` |
   | 无符号整数 `U` (`u8`, `u16`, `u32`, `u64`, `usize`) | `BITS` | `现行` | `scalars.jni` | `u32` | 类型位宽（`8`, `16`, `32`, `64`；`usize.BITS` 随目标字长 $8P$） | `core/01 §1` |
   | 浮点数 `F` (`f32`, `f64`) | `MIN` | `现行` | `scalars.jni` | `F` | 最小有限值（$-3.40282347\times 10^{38}$ / $-1.7976931348623157\times 10^{308}$） | `core/01 §1` |
   | 浮点数 `F` (`f32`, `f64`) | `MAX` | `现行` | `scalars.jni` | `F` | 最大有限值（$+3.40282347\times 10^{38}$ / $+1.7976931348623157\times 10^{308}$） | `core/01 §1` |
   | 浮点数 `F` (`f32`, `f64`) | `MIN_POSITIVE` | `现行` | `scalars.jni` | `F` | 最小正规格化数（$2^{-126}$ / $2^{-1022}$） | `core/01 §1` |
   | 浮点数 `F` (`f32`, `f64`) | `EPSILON` | `现行` | `scalars.jni` | `F` | 机器精度 $1.0$ 与大于 $1.0$ 的最小可表示数之差（$2^{-23}$ / $2^{-52}$） | `core/01 §1` |
   | 浮点数 `F` (`f32`, `f64`) | `INFINITY` | `现行` | `scalars.jni` | `F` | IEEE 754 正无穷（$+\infty$） | `core/01 §1` |
   | 浮点数 `F` (`f32`, `f64`) | `NEG_INFINITY` | `现行` | `scalars.jni` | `F` | IEEE 754 负无穷（$-\infty$） | `core/01 §1` |
   | 浮点数 `F` (`f32`, `f64`) | `NAN` | `现行` | `scalars.jni` | `F` | IEEE 754 静默非数（Quiet `NaN`） | `core/01 §1` |
   | 浮点数 `F` (`f32`, `f64`) | `BITS` | `现行` | `scalars.jni` | `u32` | 类型位宽（`32` / `64`） | `core/01 §1` |
   | `char` | `MIN` | `现行` | `scalars.jni` | `char` | `'\0'`（`U+0000`） | `core/01 §1` |
   | `char` | `MAX` | `现行` | `scalars.jni` | `char` | 最大合法 Unicode 标量值（`U+10FFFF`） | `core/01 §1` |
   | `char` | `REPLACEMENT_CHAR` | `现行` | `scalars.jni` | `char` | Unicode 替换字符（`U+FFFD`） | `core/01 §1` |
   | `char` | `BITS` | `现行` | `scalars.jni` | `u32` | `32` | `core/01 §1` |

4. **表 4：内建关联函数与实例方法全量登记表（`BUILTIN_METHODS` & `BUILTIN_FUNCS`）**
   完整收录阶段 1 全部内建关联函数与实例方法，包含**错误通道（`! E`）**、**返回视图借用源（`retView`）**与**结构化契约（`requires` / `ensures`）**：

   | 宿主类型 | 方法/关联函数 | 蓝图文件 | 类型参数 | 形参列表（含模态） | 返回类型与错误通道 | `retView` | 契约子句（`requires` / `ensures`） | 规范出处 |
   | :--- | :--- | :--- | :---: | :--- | :--- | :---: | :--- | :--- |
   | `Vec<T>` | `new` | `vec.jni` | `T` | `()` | `Vec<T>` | `—` | `ensures result.len() == 0 && result.cap() == 0` | `surface/03 §2` |
   | `Vec<T>` | `with_capacity` | `vec.jni` | `T` | `(cap: i64)` | `Vec<T>` | `—` | `requires cap >= 0`<br>`ensures result.len() == 0 && result.cap() >= cap` | `surface/03 §2` |
   | `Vec<T>` | `push` | `vec.jni` | `T` | `(mut self, own item: T)` | `void` | `—` | `ensures self.len() == old(self.len()) + 1` | `surface/03 §2` |
   | `Vec<T>` | `pop` | `vec.jni` | `T` | `(mut self)` | `T?` | `—` | `ensures self.len() <= old(self.len())` | `surface/03 §2` |
   | `Vec<T>` | `len` | `vec.jni` | `T` | `(self)` | `i64` | `—` | `ensures result >= 0` | `surface/03 §2` |
   | `Vec<T>` | `cap` | `vec.jni` | `T` | `(self)` | `i64` | `—` | `ensures result >= self.len()` | `surface/03 §2` |
   | `Vec<T>` | `is_empty` | `vec.jni` | `T` | `(self)` | `bool` | `—` | `ensures result == (self.len() == 0)` | `surface/03 §2` |
   | `Vec<T>` | `clear` | `vec.jni` | `T` | `(mut self)` | `void` | `—` | `ensures self.len() == 0` | `surface/03 §2` |
   | `Vec<T>` | `reserve` | `vec.jni` | `T` | `(mut self, additional: i64)` | `void` | `—` | `requires additional >= 0`<br>`ensures self.cap() >= self.len() + additional` | `surface/03 §2` |
   | `Vec<T>` | `truncate` | `vec.jni` | `T` | `(mut self, len: i64)` | `void` | `—` | `requires len >= 0`<br>`ensures self.len() <= len` | `surface/03 §2` |
   | `Vec<T>` | `insert` | `vec.jni` | `T` | `(mut self, index: i64, own item: T)` | `void` | `—` | `requires 0 <= index && index <= self.len()`<br>`ensures self.len() == old(self.len()) + 1` | `surface/03 §2` |
   | `Vec<T>` | `remove` | `vec.jni` | `T` | `(mut self, index: i64)` | `T` | `—` | `requires 0 <= index && index < self.len()`<br>`ensures self.len() == old(self.len()) - 1` | `surface/03 §2` |
   | `Vec<T>` | `get` | `vec.jni` | `T` | `(self, i: i64)` | **`T ! BoundsError`** | `—` | `—` | `core/01 §2` |
   | `Vec<T>` | `get_opt` | `vec.jni` | `T` | `(self, i: i64)` | `T?` | `—` | `—` | `core/01 §2` |
   | `Vec<T>` | `as_slice` | `vec.jni` | `T` | `(self)` | `[]T` | `selfPlace` | `ensures result.len() == self.len()` | `surface/03 §2` |
   | `Vec<T>` | `to_string` | `vec.jni` | `T` | `(self)` | `String` | `—` | `—` | `core/01 §3.1` |
   | `SlotBuf<T>` | `new` | `slots.jni` | `T` | `(cap: i64)` | `SlotBuf<T>` | `—` | `requires cap >= 0`<br>`ensures result.len() == 0 && result.cap() == cap` | `surface/03 §3` |
   | `SlotBuf<T>` | `put` | `slots.jni` | `T` | `(mut self, own x: T)` | `SlotPut<T>` | `—` | `ensures self.len() <= self.cap()` | `surface/03 §3` |
   | `SlotBuf<T>` | `take` | `slots.jni` | `T` | `(mut self, idx: i64)` | `T?` | `—` | `ensures self.len() <= old(self.len())` | `surface/03 §3` |
   | `SlotBuf<T>` | `is_occupied` | `slots.jni` | `T` | `(self, idx: i64)` | `bool` | `—` | `—` | `surface/03 §3` |
   | `SlotBuf<T>` | `len` | `slots.jni` | `T` | `(self)` | `i64` | `—` | `ensures 0 <= result && result <= self.cap()` | `surface/03 §3` |
   | `SlotBuf<T>` | `cap` | `slots.jni` | `T` | `(self)` | `i64` | `—` | `ensures result >= 0` | `surface/03 §3` |
   | `String` | `from_str` | `string.jni` | `—` | `(s: str)` | `String` | `—` | `ensures result.len() == s.len()` | `surface/03 §4` |
   | `String` | `as_str` | `string.jni` | `—` | `(self)` | `str` | `selfPlace` | `ensures result.len() == self.len()` | `surface/03 §4` |
   | `String` | `slice` | `string.jni` | `—` | `(self, start: i64, len: i64)` | **`str ! StrError`** | `selfPlace` | `—` | `surface/03 §4` |
   | `String` | `sub_string` | `string.jni` | `—` | `(self, start: i64, len: i64)` | **`String ! StrError`** | `—` | `—` | `surface/03 §4` |
   | `String` | `push_str` | `string.jni` | `—` | `(mut self, s: str)` | `void` | `—` | `ensures self.len() == old(self.len()) + s.len()` | `surface/03 §4` |
   | `String` | `clear` | `string.jni` | `—` | `(mut self)` | `void` | `—` | `ensures self.len() == 0` | `surface/03 §4` |
   | `String` | `len` | `string.jni` | `—` | `(self)` | `i64` | `—` | `ensures result >= 0` | `surface/03 §4` |
   | `String` | `is_empty` | `string.jni` | `—` | `(self)` | `bool` | `—` | `ensures result == (self.len() == 0)` | `surface/03 §4` |
   | `String` | `hash` | `string.jni` | `—` | `(self)` | `u64` | `—` | `—` | `surface/03 §4` |
   | `String` | `get_literal` | `string.jni` | `—` | `(self)` | `literal?` | `—` | `—` | `surface/03 §4` |
   | `String` | `create_literal` | `string.jni` | `—` | `(self)` | **`literal ! StrError`** | `—` | `—` | `surface/03 §4` |
   | `String` | `to_string` | `string.jni` | `—` | `(self)` | `String` | `—` | `ensures result.len() == self.len()` | `core/01 §3.1` |
   | `String` | `eq` | `string.jni` | `—` | `(self, other: String)` | `bool` | `—` | `—` | `surface/03 §4` |
   | `str` | `len` | `string.jni` | `—` | `(self)` | `i64` | `—` | `ensures result >= 0` | `surface/03 §4` |
   | `str` | `is_empty` | `string.jni` | `—` | `(self)` | `bool` | `—` | `ensures result == (self.len() == 0)` | `surface/03 §4` |
   | `str` | `hash` | `string.jni` | `—` | `(self)` | `u64` | `—` | `—` | `surface/03 §4` |
   | `str` | `slice` | `string.jni` | `—` | `(self, start: i64, len: i64)` | **`str ! StrError`** | `selfIn` | `—` | `surface/03 §4` |
   | `str` | `get_literal` | `string.jni` | `—` | `(self)` | `literal?` | `—` | `—` | `surface/03 §4` |
   | `str` | `create_literal` | `string.jni` | `—` | `(self)` | **`literal ! StrError`** | `—` | `—` | `surface/03 §4` |
   | `str` | `to_string` | `string.jni` | `—` | `(self)` | `String` | `—` | `ensures result.len() == self.len()` | `surface/03 §4` |
   | `str` | `eq` | `string.jni` | `—` | `(self, other: str)` | `bool` | `—` | `—` | `surface/03 §4` |
   | `str` | `as_str` | `string.jni` | `—` | `(self)` | `str` | `selfIn` | `ensures result.len() == self.len()` | `surface/03 §4` |
   | `literal` | `enable_dynamic_pool` | `string.jni` | `—` | `()` | `void` | `—` | `—` | `core/01 §3.1` |
   | `literal` | `len` | `string.jni` | `—` | `(self)` | `i64` | `—` | `ensures result >= 0` | `core/01 §3.1` |
   | `literal` | `is_empty` | `string.jni` | `—` | `(self)` | `bool` | `—` | `ensures result == (self.len() == 0)` | `core/01 §3.1` |
   | `literal` | `hash` | `string.jni` | `—` | `(self)` | `u64` | `—` | `—` | `core/01 §3.1` |
   | `literal` | `to_string` | `string.jni` | `—` | `(self)` | `String` | `—` | `ensures result.len() == self.len()` | `core/01 §3.1` |
   | `[]T` | `len` | `scalars.jni` | `T` | `(self)` | `i64` | `—` | `ensures result >= 0` | `surface/03 §2` |
   | `[]T` | `is_empty` | `scalars.jni` | `T` | `(self)` | `bool` | `—` | `ensures result == (self.len() == 0)` | `surface/03 §2` |
   | `[]T` | `slice` | `scalars.jni` | `T` | `(self, start: i64, len: i64)` | `[]T` | `selfIn` | `requires 0 <= start && 0 <= len && start + len <= self.len()`<br>`ensures result.len() == len` | `surface/03 §2` |
   | `[]T` | `get` | `scalars.jni` | `T` | `(self, i: i64)` | **`T ! BoundsError`** | `—` | `—` | `core/01 §2` |
   | `[]T` | `get_opt` | `scalars.jni` | `T` | `(self, i: i64)` | `T?` | `—` | `—` | `core/01 §2` |
   | `[]T` | `to_string` | `scalars.jni` | `T` | `(self)` | `String` | `—` | `—` | `core/01 §3.1` |
   | `[N]T` | `len` | `scalars.jni` | `T` | `(self)` | `i64` | `—` | `ensures result >= 0` | `core/01 §2` |
   | `[N]T` | `get` | `scalars.jni` | `T` | `(self, i: i64)` | **`T ! BoundsError`** | `—` | `—` | `core/01 §2` |
   | `[N]T` | `get_opt` | `scalars.jni` | `T` | `(self, i: i64)` | `T?` | `—` | `—` | `core/01 §2` |
   | `T?` | `take` | `scalars.jni` | `T` | `(mut self)` | `T?` | `—` | `ensures self == null` | `core/01 §6`, `surface/03 §1.3` |
   | `Range<T>`, `RangeInclusive<T>` | `is_empty` / `contains` | `scalars.jni` | `T: Ord` | `(self)` / `(self, item: T)` | `bool` | `—` | `—` | `core/01 §8` |
   | `Eq` *(trait)* | `eq` | `marker.jni` | `—` | `(self, other: Self)` | `bool` | `—` | `—` *(值类型默认合成 `==`/`!=`)* | `core/01 §8`, `next/01 §1.2` |
   | `Ord` *(trait)* | `cmp` | `marker.jni` | `—` | `(self, other: Self)` | `Ordering` | `—` | `—` *(值类型默认合成 `<`/`<=`/`>`/`>=`)* | `core/01 §8`, `next/01 §1.2` |
   | `Hash` *(trait)* | `hash` | `marker.jni` | `—` | `(self)` | `u64` | `—` | `—` *(值类型默认合成 `.hash()`)* | `core/01 §8`, `next/01 §1.2` |
   | 全体 14 标量 `S` | `to_string` | `scalars.jni` | `—` | `(self)` | `String` | `—` | `—` | `core/01 §3.1` |
   | 数值/字符标量 `S` | `as<U>` | `scalars.jni` | `U` | `(self)` | `U` | `—` | `—` | `core/01 §1.3` |
   | 数值/字符标量 `S` | `try_as<U>` | `scalars.jni` | `U` | `(self)` | **`U ! CastError`** | `—` | `—` | `core/01 §1.3` |
   | 10 个整数标量 `I` | `wrapping_add` / `sub` / `mul` | `scalars.jni` | `—` | `(self, rhs: I)` | `I` | `—` | `—` | `core/01 §1.3` |
   | 10 个整数标量 `I` | `wrapping_neg` | `scalars.jni` | `—` | `(self)` | `I` | `—` | `—` | `core/01 §1.3` |
   | 10 个整数标量 `I` | `wrapping_shl` / `shr` | `scalars.jni` | `—` | `(self, rhs: u32)` | `I` | `—` | `—` | `core/01 §1.3` |
   | 10 个整数标量 `I` | `saturating_add` / `sub` / `mul` | `scalars.jni` | `—` | `(self, rhs: I)` | `I` | `—` | `—` | `core/01 §1.3` |
   | 10 个整数标量 `I` | `checked_add` / `sub` / `mul` / `div` / `rem` | `scalars.jni` | `—` | `(self, rhs: I)` | `I?` | `—` | `—` | `core/01 §1.3` |
   | 10 个整数标量 `I` | `checked_neg` | `scalars.jni` | `—` | `(self)` | `I?` | `—` | `—` | `core/01 §1.3` |
   | 10 个整数标量 `I` | `checked_shl` / `shr` | `scalars.jni` | `—` | `(self, rhs: u32)` | `I?` | `—` | `—` | `core/01 §1.3` |
   | 2 个浮点标量 `F` (`f32`, `f64`) | `is_nan` / `is_infinite` / `is_finite` | `scalars.jni` | `—` | `(self)` | `bool` | `—` | `—` | `core/01 §1.3` |
   | 全体具名 `error`（无条件合成） | `error_code` / `variant_name` / `message` / `declared_message` / `format` / `to_any_error` | `marker.jni` | `—` | `(self)` | `i64` / `str` / `String` / `String` / `String` / `AnyError` | `—` | `—` *(编译器合成；手写除 `message` 外报 `E0218`)* | `core/04 §1.1` |
   | 含 `parent` 字段的 `error`（条件合成） | `into_parent` | `marker.jni` | `—` | `(own self)` | `AnyError` | `—` | `—` *(仅当存在变体含 `parent` 字段时合成；手写报 `E0218`)* | `core/04 §1.1`, `§2.4` |
   | `AnyError` | `error_code` / `message` / `format` | `marker.jni` | `—` | `(self)` | `i64` / `String` / `String` | `—` | `—` | `core/04 §1.1` |
   | `dyn Trait` / `heap dyn Trait` / `gc dyn Trait` | `dyn_type_id` | `marker.jni` | `—` | `(self)` | `u64` | `—` | `—` *(读取 VTable 第 0 槽 64 位类型指纹，与 `typeid<T>()` 匹配)* | `next/01 §2.2`, `P-15` |
   | *(编译期类型查询内建算符)* | `sizeof<T>()` / `alignof<T>()` / `typeid<T>()` / `typename<T>()` / `typeinfo<T>()` | `scalars.jni` / `marker.jni` | `T` | `()` | `usize` / `usize` / `u64` / `literal` / `TypeInfo` | `—` | `ensures result > 0` *(编译期类型查询算符，见 `P-15 §3.5` 与 `P-16 §3`)* | `next/00`, `next/01 §2.2`, `P-15`, `P-16` |
   | `TypeInfo` / `FieldInfo` / `VariantInfo` *(反射描述结构，随 `P-16`)* | `has_meta` / `get_meta` / `get_meta_i64` / `get_meta_bool` | `marker.jni` | `—` | `(self, key: str)` | `bool` / `literal?` / `i64?` / `bool?` | `—` | `—` *(查询 `@meta(key[, value])` 编译期/静态只读元数据表，见 `P-16 §3.2`)* | `next/09`, `next/10`, `P-16` |

---

### 3.3 法则三：展示型蓝图 `library/builtin/*.jni` 的生成格式（零非标语法）

为响应 `R2-m1`（不引入非现行文法的 `@builtin(k = v)` 属性），`builtin-sync` 生成的 `library/builtin/{marker,scalars,string,vec,slots}.jni` 采用**标准 Markdown 元数据表 + 标准 `///` 结构化文档注释 + 含 `requires`/`ensures` 契约的 Jenny 签名块**：

````markdown
<!-- AUTO-GENERATED by `node src/jenny.ts builtin-sync` from `docs/design/specs/next/10_builtins_registry.md`. DO NOT EDIT. -->
# Built-in Blueprint: `Vec<T>` (Dynamic Contiguous Array)

> **Layer**: `builtin` (Language Built-in Prelude — belongs to no package, no `import` required)
> **Spec Reference**: `core/01 §2`, `surface/03 §2`, `next/10_builtins_registry.md`

```jenny
/// [builtin] kind: opaque_struct | ownership: UniqueMove | layout: 3P (24B @ 64-bit)
/// [builtin] constraints: forbid_literal_construct (E0315), forbid_user_inherent_impl (E0513)
pub struct Vec<T> {}

impl<T> Vec<T> {
  pub fn new() -> Vec<T>
    ensures result.len() == 0 && result.cap() == 0

  pub fn with_capacity(cap: i64) -> Vec<T>
    requires cap >= 0
    ensures result.len() == 0 && result.cap() >= cap

  pub fn push(mut self, own item: T)
    ensures self.len() == old(self.len()) + 1

  pub fn pop(mut self) -> T?
    ensures self.len() <= old(self.len())

  pub fn len(self) -> i64
    ensures result >= 0

  pub fn cap(self) -> i64
    ensures result >= self.len()

  pub fn is_empty(self) -> bool
    ensures result == (self.len() == 0)

  pub fn clear(mut self)
    ensures self.len() == 0

  pub fn reserve(mut self, additional: i64)
    requires additional >= 0
    ensures self.cap() >= self.len() + additional

  pub fn truncate(mut self, len: i64)
    requires len >= 0
    ensures self.len() <= len

  pub fn insert(mut self, index: i64, own item: T)
    requires 0 <= index && index <= self.len()
    ensures self.len() == old(self.len()) + 1

  pub fn remove(mut self, index: i64) -> T
    requires 0 <= index && index < self.len()
    ensures self.len() == old(self.len()) - 1

  pub fn get(self, i: i64) -> T ! BoundsError
  pub fn get_opt(self, i: i64) -> T?

  /// [builtin] ret_view: selfPlace
  pub fn as_slice(self) -> []T
    ensures result.len() == self.len()

  pub fn to_string(self) -> String
}
```
````

---

## 4. 受影响的规范卷与编译器触点全量清单

| 触点类别 | 文件路径 | 修改内容 |
| :--- | :--- | :--- |
| **单一真值源（新增）** | [`docs/design/specs/next/10_builtins_registry.md`](../next/10_builtins_registry.md)<br>[`docs/design/specs/README.md`](../README.md)<br>[`AGENTS.md`](../../../../AGENTS.md) | 新增内建类型、内建错误与内建方法单一真值源卷 `next/10`；在规范总索引与 `AGENTS.md` §1.4 中登记第四个真值源（`builtin-sync` / `builtin-check`）。 |
| **L1 规范** | [`docs/design/specs/surface/03_stdlib_surface.md`](../surface/03_stdlib_surface.md)<br>[`docs/design/specs/surface/02_modules_and_blueprint.md`](../surface/02_modules_and_blueprint.md) §4.1 | 1. 明确区分第 0 层语言内建层（`builtin`，展示蓝图位于 `library/builtin/*.jni`）与第 1 层标准库包（`library/std/`）；<br>2. 删除 `surface/03` §2–§4 中的重复方法签名表格，改为引用 `next/10` 与 `library/builtin/*.jni`；<br>3. 清理 `std.core.option` / `std.core.result` / `std.core.slots` / `std.vec` / `std.string` 旧路径表述。 |
| **L0 规范** | [`docs/design/specs/core/01_types.md`](../core/01_types.md) §1.3/§2/§3/§6–§8<br>[`docs/design/specs/core/02_ownership_and_borrowing.md`](../core/02_ownership_and_borrowing.md) §3.3<br>[`docs/design/specs/core/04_errors_and_effects.md`](../core/04_errors_and_effects.md) §1.1 | 1. `core/01` & `core/02`：将 `std.core.*` 统一修正为语言内建层（`builtin`），内建方法签名统一指向 `next/10`；<br>2. `core/04 §1.1`：明确内建具名错误的高 32 位类型哈希键取 `"builtin.<ErrorName>"`，低 32 位取 `"<VariantName>"`，合成 64 位复合错误码。 |
| **Trait 与诊断真值源** | [`docs/design/specs/next/01_traits_and_generics.md`](../next/01_traits_and_generics.md) §1.1/§1.4<br>[`docs/design/specs/next/08_diagnostics_registry.md`](../next/08_diagnostics_registry.md) | 1. `next/01 §1.1/§1.4`：明确内建类型与自动标记特征属主为保留标识 `"<builtin>"`；用户包对名义内建类型编写固有 `impl` 或手动 `impl` 四大自动标记特征均报 `E0513_ORPHAN_IMPL`；允许用户包为任何内建类型实现本包自定义 `Trait`；<br>2. `next/08`：将 `E0513_ORPHAN_IMPL` 状态升级为 `现行` 并更新判定说明，运行 `diag-sync`。 |
| **双路生成物** | `library/builtin/{marker,scalars,string,vec,slots}.jni`<br>`compiler/src/sema/builtins.gen.ts` | 由 `node src/jenny.ts builtin-sync` 从 `next/10_builtins_registry.md` 一键生成。 |
| **编译器各阶段触点** | `compiler/src/sema/builtin_sync.ts`（新增）<br>`compiler/src/hir/core_ast.ts`<br>`compiler/src/sema/builtins.ts`<br>`compiler/src/verify/effect_inferencer.ts`<br>`compiler/src/resolve/resolver.ts`<br>`compiler/src/verify/predicates.ts`<br>`compiler/src/verify/decl_check.ts`<br>`compiler/src/module/package.ts`<br>`compiler/runtime/jrt.ts`<br>`compiler/src/jenny.ts`<br>`compiler/tools/regress.ts` | 1. `builtin_sync.ts`：解析 `next/10` 生成 `library/builtin/*.jni` 与 `builtins.gen.ts`，提供 `builtin-sync` / `builtin-check`；<br>2. `core_ast.ts` & `decl_check.ts`：`FnSig` / `BuiltinSig` 增加可选错误通道 `err: readonly string[] | null`，使 `sigOf` 对带 `! E` 的内建方法返回 `TypeResult`；<br>3. `resolver.ts` & `decl_check.ts`：从 `builtins.gen.ts` 读取全局内建名表，拦截用户顶层同名声明（`E0317_DUPLICATE_NAME`）与不可构造内建头 `T { ... }` 构造（`E0315_CONSTRUCT_HEAD_NOT_CONSTRUCTIBLE`）；<br>4. `predicates.ts`：从 `builtins.gen.ts` 读取内建所有权分类与内建错误表；<br>5. `package.ts` & `decl_check.ts`：拦截用户对名义内建类型或外包类型的固有 `impl`、以及手动 `impl` 四大标记特征（`E0513_ORPHAN_IMPL`）；<br>6. `compiler/runtime/jrt.ts`：对齐内建错误 `(fnv1a_32("builtin.<Error>") << 32) \| fnv1a_32("<Tag>")` 64 位复合错误码计算。 |

---

## 5. 量化验收矩阵（Gate Criteria）

1. **单一真值源门禁**：`node src/jenny.ts builtin-check` 通过（`library/builtin/{marker,scalars,string,vec,slots}.jni` 与 `compiler/src/sema/builtins.gen.ts` 均与 `next/10_builtins_registry.md` 100% 一致，手改任一处即报错）。
2. **内建错误通道与借用溯源测试**：
   * `v.get(0)`、`s.slice(0, 1)`、`x.try_as<u8>()` 在 `decl_check` 中定型为 `TypeResult`（`T ! BoundsError`、`str ! StrError`、`u8 ! CastError`），可通过 `?` 或 `catch` 解包；若直接对其 `match` 而漏写 `err(...)` 分支则报 `E0337_NON_EXHAUSTIVE_MATCH`；
   * `v.as_slice()` / `s.as_str()` / `String.slice()` 的 `selfPlace` 借用冻结与 `str.slice()` / `[]T.slice()` 的 `selfIn` 视图传播测试全绿。
3. **内建名称冲突拦截测试**：用户顶层声明 `struct Vec {}`、`struct String {}`、`trait TrivialCopy {}`、`error BoundsError {}` 时报 `E0317_DUPLICATE_NAME`。
4. **内建类型孤儿规则与语法边界正反例测试**：
   * 反例（名义内建固有 `impl`）：用户包编写 `impl Vec<i64> { fn foo(self) {} }` 或 `impl String { fn foo(self) {} }` 报 `E0513_ORPHAN_IMPL`；
   * 反例（原语固有 `impl`）：用户包编写 `impl i64 { fn foo(self) {} }` 或 `impl str { fn foo(self) {} }` 在解析阶段报 `E0105_PARSE_ERROR`；
   * 反例（手动实现自动标记特征）：用户包编写 `impl TrivialCopy for MyPod {}` 或 `impl Send for MyPod {}` 报 `E0513_ORPHAN_IMPL`；
   * 正例（用户特征实现）：用户包为内建类型实现本包自定义特征 `impl MyTrait for Vec<i64>` 与 `impl MyTrait for i64` 编译通过。
5. **不透明内建类型防伪造构造测试**：用户代码写 `val v = Vec { len: 0, cap: 0 }` 或 `val s = String { x: 1 }` 时报 `E0315_CONSTRUCT_HEAD_NOT_CONSTRUCTIBLE`。
6. **原语关联常量、无清单单文件模式与多模块模式一致性**：
   * 无 `Tapestry.toml` 单文件模式与多包模式下均可免 `import` 使用全部 `builtin` 类型、原语关联常量（`i64.MIN`、`i64.MAX`、`u32.MAX`、`usize.BITS`、`f64.INFINITY`、`f64.NAN`、`f64.EPSILON`、`char.MAX` 等）与方法（含 `is_nan`/`is_infinite`/`is_finite`、`wrapping_neg`/`shl`/`shr`、`checked_neg`/`shl`/`shr`、`literal.enable_dynamic_pool` 与错误合成方法）；
   * 访问原语上未登记的关联常量（如 `i64.FOO`）报 `E0339_UNKNOWN_MEMBER_OR_METHOD`。
7. **内建 64 位复合稳定错误码测试**：验证 `BoundsError.OutOfBounds.error_code()`、`CastError.OutOfRange.error_code()`、`StrError.OutOfBounds.error_code()` 的高 32 位等于 `fnv1a_32("builtin.<ErrorName>")`、低 32 位等于 `fnv1a_32("<VariantName>")`。
8. **全量回归门禁**：`node compiler/tools/regress.ts` 与 `node compiler/tools/regress.ts --catalog` 100% 通过。

---

## 6. 独立评审记录（第一轮历史存档）

> **性质**：以下为 v1 第一轮评审意见存档（已在 v2/v3 中响应并待复审确认）。
>
> **第一轮评审结论**：**不通过，建议修订后复审。**
>
> `builtin` 与 `std` 分层、内建名称全局预导入、用 `.jni` 承载内建 API 并增加机器校验，这三个方向合理，能够消除当前 `std.core.*` 路径漂移。但现稿把“**API 签名蓝图**”扩大成了“**全部内建类型与语义的单一真值源**”，而普通 `.jni` 声明目前无法完整表达这些内建语义；同时已有若干签名与现行规范直接冲突。

### 6.1 Blocker（已响应 / 待复审确认）

* **B1. 多份方法签名丢失错误通道，现有校验 IR 也无法检查它** → *已在 §3.2 表 3 全部修正，并在 §4 将 `FnSig.err` 纳入 `core_ast.ts` 与 `builtins.gen.ts`。*
* **B2. 普通 Jenny 声明不能忠实表达这些内建类型** → *已按用户裁定改为“以 `next/10_builtins_registry.md` 为唯一真值源表，双路生成展示用 `library/builtin/*.jni` 与编译器检验用 `builtins.gen.ts`”，编译器不通过解析 `.jni` 来推导内建类型语义。*
* **B3. “不属于任何包”与稳定错误码、模块属主规则尚未闭合** → *已在 §3.1/§3.2 明确保留内部属主 `"<builtin>"`、64 位复合错误码高 32 位键 `"builtin.<ErrorName>"`、顶层重名报 `E0317_DUPLICATE_NAME`、名义内建固有 `impl` 报 `E0513_ORPHAN_IMPL`。*

### 6.2 Major（已响应 / 待复审确认）

* **M1. “全量覆盖”与实际蓝图清单不符** → *已在 §3.2 表 1–表 3 补齐全部标量方法、序列与错误合成方法。*
* **M2. `builtin-sync` 没有定义，当前仍是双真值源** → *已明确 `next/10_builtins_registry.md` 为唯一输入，`builtin-sync` 同时生成 `library/builtin/*.jni` 与 `builtins.gen.ts`。*
* **M3. `E0513` 被扩展到固有 `impl`，但未同步诊断真值源** → *已将 `next/08` 加入 §4 触点，将 `E0513_ORPHAN_IMPL` 升为 `现行`。*
* **M4. `domains.jni` 与现行 Arena 规则直接冲突** → *已将 `domains.jni` 移出阶段 1 范围，延后至阶段 2（M5）随 `next/04` 专项落地。*
* **M5. 落地触点与验收范围不足** → *已在 §4 补齐全部真实模块路径并在 §5 列出 8 项验收矩阵。*

---

## 7. 独立评审记录（第二轮历史存档）

> **性质**：以下为 v2 第二轮评审意见存档（已在 v3 中逐条响应并待复审确认）。
>
> **第二轮评审结论**：**不通过，建议再做一轮定点修订。**
>
> 双路生成架构已经解决了第一轮最主要的结构问题：`next/10` 作为输入，分别生成展示蓝图和编译器规则表，这个方向成立。错误通道、`retView`、内部 `"<builtin>"` 属主、阶段 2 拆分也已明显改善。目前剩余 **1 个 Blocker、4 个 Major、3 个 Minor**。

### 7.1 Blocker（v3 已响应 / 待复审确认）

* **R2-B1. 内建错误码算法违背现行 64 位复合编码** → *v3 已在 §0.1、§3.1、§3.2 表 2 与 §5 第 7 项恢复 `(fnv1a_32("builtin.<ErrorName>") << 32) | fnv1a_32("<VariantName>")` 64 位复合编码，标准库错误同步恢复 `typeKey = "std.<submod>.<ErrorName>"`。*

### 7.2 Major（v3 已响应 / 待复审确认）

* **R2-M1. `next/10` 尚未真正取代规范中的重复签名，契约也没有进入真值表** → *v3 已在 §3.1/§4 明确删除 `surface/03` §2–§4 的重复签名表改为引用 `next/10`，并在 §3.2 表 3 新增结构化 `契约子句（requires / ensures）` 列。*
* **R2-M2. “全量方法表”仍有遗漏** → *v3 已在 §3.2 表 3 补齐 `wrapping_neg`/`shl`/`shr`、`checked_neg`/`shl`/`shr`、`literal.enable_dynamic_pool`、错误无条件合成的 `variant_name`/`to_any_error`、条件合成的 `into_parent` 以及 `AnyError` 方法。*
* **R2-M3. 多个诊断码名称或未处理错误规则未登记** → *v3 已全部对齐 `next/08` 现行注册名（`E0317_DUPLICATE_NAME`、`E0315_CONSTRUCT_HEAD_NOT_CONSTRUCTIBLE`、`E0513_ORPHAN_IMPL`、`E0337_NON_EXHAUSTIVE_MATCH`），移除不存在的 `E0403` 与 `try` 语法。*
* **R2-M4. 不修改 `ImplDecl` 文法，就无法保证 `impl i64` 报 `E0513`** → *v3 已在 §3.1 与 §5 第 4 项明确区分：名义内建类型固有实现（`impl Vec<i64>`、`impl String`）报语义错误 `E0513_ORPHAN_IMPL`，原语/切片关键字固有实现（`impl i64`、`impl str`）报语法解析错误 `E0105_PARSE_ERROR`。*

### 7.3 Minor（v3 已响应 / 待复审确认）

* **R2-m1. `@builtin` 示例不是现行合法属性格式** → *v3 已在 §3.3 改为使用标准 `/// [builtin] ...` 文档注释展示内建元数据，不引入非文法 `@builtin(k = v)` 属性。*
* **R2-m2. 两个实现路径写错** → *v3 已在 §4 修正为 `compiler/src/verify/effect_inferencer.ts` 与 `compiler/runtime/jrt.ts`。*
* **R2-m3. 历史记录中的“全部闭环”措辞过早** → *v3 已将 §6 与 §7 的子标题统一改为“已响应 / 待复审确认”。*
