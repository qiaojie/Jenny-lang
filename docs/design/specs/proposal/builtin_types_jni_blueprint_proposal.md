# 语言内建基础类型（`builtin`）单一真值源、双路生成（`.jni` 展示蓝图 + 编译器规则表）与 `builtin` / `std` 分层设计提案（P-14）

> **状态**：**待复审（v2，2026-10-31，已按第一轮独立评审与用户裁定全面修订）**
> **优先级**：**P0（语言内建底座与单一真值源闭环）**
> **建议实施阶段**：**阶段 1 末（`S1.4b` 收尾 / `S1.5` 前置）落地阶段 1 现行内建类型真值表与双路生成器；阶段 2（M5）随 `next/04` 扩展存储域内建项**
> **关联规范卷**：[`../next/10_builtins_registry.md`](../next/10_builtins_registry.md)（新增单一真值源卷）、[`../surface/03_stdlib_surface.md`](../surface/03_stdlib_surface.md)、[`../core/01_types.md`](../core/01_types.md) §1–§8、[`../core/02_ownership_and_borrowing.md`](../core/02_ownership_and_borrowing.md) §3.3、[`../core/04_errors_and_effects.md`](../core/04_errors_and_effects.md) §1、[`../surface/02_modules_and_blueprint.md`](../surface/02_modules_and_blueprint.md) §4.1、[`../next/01_traits_and_generics.md`](../next/01_traits_and_generics.md) §1.1/§1.4、[`../next/08_diagnostics_registry.md`](../next/08_diagnostics_registry.md)、[`../next/09_attributes_registry.md`](../next/09_attributes_registry.md)

---

## 0. v2 修订摘要（响应第一轮评审与用户架构拍板）

1. **核心架构升级（用户拍板）**：
   * **`library/builtin/*.jni` 定位为面向用户与编码 LLM 的只读展示蓝图**：编译器在编译用户代码时**不通过解析 `library/builtin/*.jni` 来获取内建类型语义**，内建类型仍由编译器内部语法与语义规则表直接检验（既无编译期额外解析开销，也不必为了迁就内建原语去修改用户侧 `ImplDecl` 文法）；
   * **建立单一真值源（`docs/design/specs/next/10_builtins_registry.md`）+ 双路生成（`jenny builtin-sync`）**：与 `next/00`（`grammar-sync`）、`next/08`（`diag-sync`）、`next/09`（`attr-sync`）完全同构，由 `next/10_builtins_registry.md` 唯一真值表同时自动生成：
     1. **`library/builtin/*.jni`**（向用户与 LLM 完整展示内建类型的所有权分类、不透明布局、契约、错误变体与方法签名）；
     2. **`compiler/src/sema/builtins.gen.ts`**（向编译器提供内建类型元数据、谓词属性、稳定错误码与带完整错误通道的签名检验表）；
     并由 `jenny builtin-check` 强校验两份生成物与真值表零漂移（彻底解决评审 **B2、M2、Minor-1**）。
2. **补齐错误通道与修正全部签名偏差（解决评审 B1）**：
   * 扩充编译器 `FnSig` / `BuiltinSig` 模型，显式携带 `err: CoreErrorSpec | null`；
   * 修正 `Vec.get` / `[]T.get`（`-> T ! BoundsError`）、`String.slice` / `str.slice`（`-> str ! StrError`）、`String.sub_string`（`-> String ! StrError`）、`create_literal`（`-> literal ! StrError`）、标量 `.try_as<U>()`（`-> U ! CastError`），以及错误合成方法（`error_code(self) -> i64`、`declared_message(self) -> String`）。
3. **闭合无包归属下的编译器保留身份 `"<builtin>"` 与稳定错误码（解决评审 B3、M3）**：
   * 用户视角：`builtin` 不属于任何包、无 `Tapestry.toml`、全局免 `import`；
   * 编译器内部：赋予保留属主标识 `ownerPkg = "<builtin>"`，内建错误码按 `fnv1a_32("builtin.<ErrorName>.<Tag>")` 确定性计算；用户顶层同名定义报 `E0317_DUPLICATE_DEFINITION`；用户对内建类型编写固有 `impl` 报 `E0513_ORPHAN_IMPL`（同步将 `next/08` 中 `E0513` 升级为 `现行`）。
4. **补齐阶段 1 全量内建能力清单并剥离阶段 2 `domains.jni`（解决评审 M1、M4、M5）**：
   * 补齐标量 `.as<U>()` / `.try_as<U>()`、`wrapping_*` / `saturating_*` / `checked_*`、定长数组 `[N]T`、可空类型 `T?`（`.take()`）与错误合成方法；
   * 将 `domains.jni`（`BumpArena`）移出本提案，留待阶段 2（M5 `next/04`）专项落地；
   * 补齐 `resolver.ts`、`predicates.ts`、`decl_check.ts`、`core_ast.ts`、`jrt.ts` 全部触点与 8 项验收矩阵。

---

## 1. 背景与痛点剖析

在完成 `S1.4b-3`（重建阶段 1 最小标准库 `library/std/` 与落地 `E0339_UNKNOWN_MEMBER_OR_METHOD`）后，检视语言内建基础类型（标量、切片 `[]T`、`String` / `str` / `literal`、`Vec<T>`、`SlotBuf<T>`、四大标记 `trait`、基础 `error` 等）的定义方式，暴露出三项结构性问题：

1. **内建类型散落在规范叙述与手写 `builtins.ts` 中，缺乏统一真值表与 `.jni` 蓝图展示（违背单一真值源铁律 `R-E`）**：
   * 编译器 [`compiler/src/sema/builtins.ts`](../../../../compiler/src/sema/builtins.ts) 手写维护了一套方法表（且丢失了 `! BoundsError` / `! StrError` 错误通道），而规范散落在 `core/01`、`core/04`、`surface/03` 多处表格中；
   * 仓库中没有任何供开发者与编码 LLM 直接查阅内建类型完整特性的 `.jni` 蓝图文件。
2. **`builtin`（语言内建底座）与 `std`（标准库包）概念混淆、跨卷路径自相矛盾**：
   * 现行 [`core/01 §6–§8`](../core/01_types.md) 与 [`surface/03 §3/§5`](../surface/03_stdlib_surface.md) 将内建类型写为 `std.core.option`、`std.core.result`、`std.core.slots`，而 [`surface/02 §4.1`](../surface/02_modules_and_blueprint.md) 又写为 `std.option`、`std.result`、`std.vec`、`std.string`；
   * **核心矛盾**：`String`、`Vec<T>`、`SlotBuf<T>`、`TrivialCopy`、`Send`、`Sync`、`BoundsError` 等语言内建类型**对用户而言不属于任何包**——它们在任何 `.jn` / `.jni` 源文件（包括无 `Tapestry.toml` 的单文件模式）中天然处于全局作用域，**无需 `import`、不绑定 `Tapestry.toml` 的 `[dependencies]`、也不经过跨包效应门禁**。
3. **普通 `.jni` 语法不能直接充当编译器对内建类型的解析输入**：
   * 内建类型具有诸多编译器公理赋予的底层属性（例如：`Vec<T>` 是 3 字长不透明 `UniqueMove` 容器且禁止字面量构造；`String` 是 2 字长 `SharedValue`；四大标记 `trait` 由编译器结构归纳且禁止用户手写 `impl`；`AnyError` 是万用错误擦除根类型；`i64` / `str` / `[]T` / `T?` 是原语或类型构造器而非 `struct`）；
   * 若强行让编译器按普通用户 `.jni` 解析内建类型，要么无法表达上述公理特性，要么需要污染用户侧文法。因此**必须以结构化真值表作为唯一输入，分别向用户侧生成展示型 `library/builtin/*.jni`、向编译器侧生成语义检验表 `builtins.gen.ts`**。

---

## 2. A/B/C 三角取舍评估（[`AGENTS.md`](../../../../AGENTS.md) §3.3 第 1 条）

| 维度 | 取舍与影响分析 |
| :--- | :--- |
| **A（AI 与开发者心智负担）** | **显著降低**：确立“`builtin` 全局免导入、`std` 显式 `import std.<submod>`”的清晰边界，消除 `std.core.*` 幽灵路径；开发者与 LLM 可直接查阅自动生成的 `library/builtin/*.jni` 了解每个内建类型的所有权分类、契约与完整签名。 |
| **B（静态形式化安全与单一真值源）** | **严格增强**：新增第四个单一真值源 [`docs/design/specs/next/10_builtins_registry.md`](../next/10_builtins_registry.md)，通过 `jenny builtin-sync` 同时生成 `library/builtin/*.jni` 与 `compiler/src/sema/builtins.gen.ts`，并补齐内建方法错误通道（`! BoundsError` / `! StrError` / `! CastError`）的静态检验。 |
| **C（运行期零成本与编译性能）** | **运行期与编译期双零额外开销**：运行期内存布局与代码生成完全不变；编译期直接使用预生成的静态表 `builtins.gen.ts`，**无需在编译用户代码时动态读取或解析 `library/builtin/*.jni`**。 |

---

## 3. 核心架构设计

### 3.1 法则一：`builtin`（语言内建底座）与 `std`（标准库包）正交二元分层

将 Jenny 的基础能力严格划分为职责正交的两层：

| 维度 | 第 0 层：语言内建层（`builtin`） | 第 1 层：标准库包（`std`） |
| :--- | :--- | :--- |
| **真值源与物理落盘** | • **唯一真值表**：[`docs/design/specs/next/10_builtins_registry.md`](../next/10_builtins_registry.md)<br>• **用户展示蓝图生成物**：**`library/builtin/*.jni`**<br>• **编译器规则表生成物**：**`compiler/src/sema/builtins.gen.ts`** | • **包清单与源码目录**：**`library/std/`**（含 `library/std/Tapestry.toml` 及各子模块 `mod.jni` + `mod.jn`） |
| **包与模块归属** | **对用户不属于任何包**（无 `Tapestry.toml`，严禁 `import builtin.*`）；<br>**编译器内部保留属主标识**：`ownerPkg = "<builtin>"` | 独立标准包 `std`，子模块为 `std.io`、`std.fs`、`std.net`、`std.env`、`std.process`、`std.math` 等 |
| **可见性与重名拦截** | **全局预置（Built-in Prelude）**：在所有 `.jn` / `.jni` 文件（含无清单单文件模式）中天然全局可见，无需 `import`；用户代码在顶层定义与内建类型/契约/错误同名的声明时，报 **`E0317_DUPLICATE_DEFINITION`** | **必须显式导入**：使用前必须写 `import std.<submod>`，未导入不可见 |
| **稳定错误码规则** | 内建具名错误（`BoundsError`、`CastError`、`StrError`）采用保留前缀 **`"builtin.<ErrorName>.<Tag>"`** 计算 `fnv1a_32` 稳定错误码（[`core/04 §1`](../core/04_errors_and_effects.md)） | 标准库具名错误按普通包规则以 `"std.<submod>.<ErrorName>.<Tag>"` 计算 `fnv1a_32` 错误码 |
| **孤儿规则与实现约束** | 1. 用户包**禁止**为任何内建类型编写固有 `impl`（`impl Vec<i64> { ... }` 或 `impl i64 { ... }` 报 **`E0513_ORPHAN_IMPL`**）；<br>2. 用户包**禁止**手动 `impl` 四大自动标记契约（报 **`E0511_MANUAL_MARKER_TRAIT_IMPL`**）；<br>3. 用户包**允许**为内建类型实现本包自定义的 `trait`（如 `impl MyTrait for Vec<i64>`、`impl MyTrait for i64`） | 遵循 [`next/01 §1.4`](../next/01_traits_and_generics.md) 标准包级孤儿规则（`Trait` 或目标类型至少一方属于当前包） |
| **效果门禁（`E0204`）** | 纯内存/数值计算或由存储域专属规则（`AllocGC` / `AllocHandle`）管控，不经 `[dependencies]` 跨包边门禁 | 宿主能力子模块（`io`/`fs`/`net`/`env`/`process`）受 `[package] allow_effects` 与 `[dependencies].std.allow_effects` 双重门禁约束 |

> **规范清理**：废止 [`core/01 §6–§8`](../core/01_types.md)、[`core/02 §3.3`](../core/02_ownership_and_borrowing.md)、[`surface/02 §4.1`](../surface/02_modules_and_blueprint.md)、[`surface/03 §3/§5`](../surface/03_stdlib_surface.md) 中把内建类型或解糖说明挂在 `std.core.option` / `std.core.result` / `std.core.slots` / `std.vec` / `std.string` 下的历史残留写法，统一修正为**语言内建层（`builtin`）**。

---

### 3.2 法则二：内建类型单一真值表（`next/10_builtins_registry.md`）与双路生成架构

```
          ┌──────────────────────────────────────────────────────────┐
          │   单一真值源：docs/design/specs/next/10_builtins_registry.md │
          │  • 表 1：内建类型、原语、构造器与标记契约元数据表            │
          │  • 表 2：内建具名错误变体与稳定错误码（builtin.*）登记表     │
          │  • 表 3：内建关联函数与实例方法全量签名表（含 !E 与 retView）│
          └────────────────────────────┬─────────────────────────────┘
                                       │
                        node src/jenny.ts builtin-sync
                        (由 jenny builtin-check 门禁校验)
                                       │
            ┌──────────────────────────┴──────────────────────────┐
            ▼                                                     ▼
┌───────────────────────────────────────────┐   ┌───────────────────────────────────────────┐
│ 产物 1：library/builtin/*.jni（只读生成物） │   │ 产物 2：compiler/src/sema/builtins.gen.ts │
│ • 定位：仅向用户与编码 LLM 展示内建类型特性  │   │ • 定位：编译器内部语法与语义检验规则表     │
│ • 内容：@builtin(...) 特性说明 + 方法签名    │   │ • 内容：BUILTIN_TYPES / BUILTIN_ERRORS /   │
│   + requires/ensures 契约与文档注释         │   │   BUILTIN_METHODS / BUILTIN_FUNCS         │
│ • 编译器在编译用户代码时不解析这些 .jni 文件 │   │ • 供 resolver / predicates / sema 直接使用 │
└───────────────────────────────────────────┘   └───────────────────────────────────────────┘
```

#### 1. 为什么采用“真值表双路生成”而非“编译器直接解析 `.jni`”？
* **保持用户侧语法纯粹**：`library/builtin/*.jni` 只用于向人类开发者和 LLM 清晰呈现语言内建类型的特性（通过 `@builtin(...)` 标注展示所有权分类、字长、不透明性、借用来源等），不需要为了让解析器读懂 `impl i64`、`impl<T> []T`、`impl<T> T?` 而去修改或放宽 `rd_parser.ts` 的用户语法规则；
* **消除双真值源手写漂移**：`library/builtin/*.jni` 与 `compiler/src/sema/builtins.gen.ts` 全部由 `next/10_builtins_registry.md` 自动生成，手改任一生成物均会被 `jenny builtin-check`（集成在 `regress.ts` 中）拦截；
* **编译期零 I/O 与零解析成本**：编译器启动和类型检查直接读取内存中的静态生成表 `builtins.gen.ts`。

#### 2. `next/10_builtins_registry.md` 三张核心真值表的结构设计

1. **表 1：内建类型、契约与类型构造器登记表（`BUILTIN_TYPES`）**
   记录每个内建实体的编译器内建语义分类，字段包括：
   * `名称`：如 `i8`..`u64`、`f32`、`f64`、`bool`、`char`、`String`、`str`、`literal`、`Vec<T>`、`SlotBuf<T>`、`SlotPut<T>`、`[]T`、`[N]T`、`T?`、`T ! E`、`heap T`、`TrivialCopy`、`SharedValue`、`Send`、`Sync`、`AnyError`、`BoundsError`、`CastError`、`StrError`；
   * `状态`：`现行`（阶段 1 生效）或 `vnext`（如阶段 2 的 `BumpArena`、`ArenaError`、`HandleError`）；
   * `展示蓝图文件`：`marker.jni` / `scalars.jni` / `string.jni` / `vec.jni` / `slots.jni`（语法构造器如 `[N]T`、`T ! E`、`heap T` 归入对应蓝图的语法构造说明区）；
   * `内建类别 (kind)`：
     * `scalar`（14 个标量原语）
     * `view`（`str`、`[]T` 借用视图，受 `core/03` 悬垂检查约束）
     * `literal_str`（`literal` 静态/驻留字符串）
     * `opaque_struct`（`String`、`Vec<T>`、`SlotBuf<T>`，禁止用户写结构体字面量构造 `E0312`/`E0314`）
     * `builtin_enum`（`SlotPut<T>`，允许模式匹配 `SlotPut.Placed(i)` / `SlotPut.Full(own x)`）
     * `type_ctor`（`[N]T`、`T?`、`T ! E`、`heap T` 语言级类型构造器）
     * `marker_trait`（`TrivialCopy`、`SharedValue`、`Send`、`Sync`，由编译器结构归纳，禁止用户手写 `impl` `E0511`）
     * `error_root`（`AnyError`，万用错误擦除根类型，禁止具名构造）
     * `builtin_error`（`BoundsError`、`CastError`、`StrError`）
   * `所有权分类 (ownership)`：`TrivialCopy` / `SharedValue` / `UniqueMove` / `Structural`（随类型参数归纳）/ `View` / `—`；
   * `布局概要 (layout)`：如 `2P (16B @ 64-bit)`、`3P (24B @ 64-bit)` 等。

2. **表 2：内建具名错误与稳定错误码登记表（`BUILTIN_ERRORS`）**
   | 错误名 | 状态 | 展示蓝图 | 变体列表 | 稳定错误码计算键（`fnv1a_32`） | 定义处 |
   | :--- | :---: | :--- | :--- | :--- | :--- |
   | `BoundsError` | `现行` | `marker.jni` | `OutOfBounds` | `"builtin.BoundsError.OutOfBounds"` | `core/01 §2` |
   | `CastError` | `现行` | `marker.jni` | `OutOfRange` | `"builtin.CastError.OutOfRange"` | `core/01 §1.3` |
   | `StrError` | `现行` | `string.jni` | `InvalidUtf8Boundary`, `OutOfBounds`, `DynamicLiteralPoolDisabled` | `"builtin.StrError.<Tag>"` | `core/01 §3.2`, `surface/03 §4` |
   | `ArenaError` | `vnext` | *(阶段 2)* | `Invalid`, `BrandMismatch` | `"builtin.ArenaError.<Tag>"` | `next/04 §4.1` |
   | `HandleError` | `vnext` | *(阶段 2)* | `Invalid`, `Borrowed` | `"builtin.HandleError.<Tag>"` | `next/05 §3` |

3. **表 3：内建关联函数与实例方法全量登记表（`BUILTIN_METHODS` & `BUILTIN_FUNCS`）**
   完整收录所有内建方法，且**显式包含错误通道（`! E`）与返回视图借用来源（`retView`）**：

   | 宿主类型 | 方法/关联函数 | 蓝图文件 | 类型参数 | 形参列表（含模态） | 返回类型与错误通道 | `retView` | 规范出处 |
   | :--- | :--- | :--- | :---: | :--- | :--- | :---: | :--- |
   | `Vec<T>` | `new` | `vec.jni` | `T` | `()` | `Vec<T>` | `—` | `surface/03 §2` |
   | `Vec<T>` | `with_capacity` | `vec.jni` | `T` | `(cap: i64)` | `Vec<T>` | `—` | `surface/03 §2` |
   | `Vec<T>` | `push` | `vec.jni` | `T` | `(mut self, own item: T)` | `void` | `—` | `surface/03 §2` |
   | `Vec<T>` | `pop` | `vec.jni` | `T` | `(mut self)` | `T?` | `—` | `surface/03 §2` |
   | `Vec<T>` | `len` | `vec.jni` | `T` | `(self)` | `i64` | `—` | `surface/03 §2` |
   | `Vec<T>` | `cap` | `vec.jni` | `T` | `(self)` | `i64` | `—` | `surface/03 §2` |
   | `Vec<T>` | `is_empty` | `vec.jni` | `T` | `(self)` | `bool` | `—` | `surface/03 §2` |
   | `Vec<T>` | `clear` | `vec.jni` | `T` | `(mut self)` | `void` | `—` | `surface/03 §2` |
   | `Vec<T>` | `reserve` | `vec.jni` | `T` | `(mut self, additional: i64)` | `void` | `—` | `surface/03 §2` |
   | `Vec<T>` | `truncate` | `vec.jni` | `T` | `(mut self, len: i64)` | `void` | `—` | `surface/03 §2` |
   | `Vec<T>` | `insert` | `vec.jni` | `T` | `(mut self, index: i64, own item: T)` | `void` | `—` | `surface/03 §2` |
   | `Vec<T>` | `remove` | `vec.jni` | `T` | `(mut self, index: i64)` | `T` | `—` | `surface/03 §2` |
   | `Vec<T>` | `get` | `vec.jni` | `T` | `(self, i: i64)` | **`T ! BoundsError`** | `—` | `core/01 §2` |
   | `Vec<T>` | `get_opt` | `vec.jni` | `T` | `(self, i: i64)` | `T?` | `—` | `core/01 §2` |
   | `Vec<T>` | `as_slice` | `vec.jni` | `T` | `(self)` | `[]T` | `selfPlace` | `surface/03 §2` |
   | `Vec<T>` | `to_string` | `vec.jni` | `T` | `(self)` | `String` | `—` | `core/01 §3.1` |
   | `SlotBuf<T>` | `new` | `slots.jni` | `T` | `(cap: i64)` | `SlotBuf<T>` | `—` | `surface/03 §3` |
   | `SlotBuf<T>` | `put` | `slots.jni` | `T` | `(mut self, own x: T)` | `SlotPut<T>` | `—` | `surface/03 §3` |
   | `SlotBuf<T>` | `take` | `slots.jni` | `T` | `(mut self, idx: i64)` | `T?` | `—` | `surface/03 §3` |
   | `SlotBuf<T>` | `is_occupied` | `slots.jni` | `T` | `(self, idx: i64)` | `bool` | `—` | `surface/03 §3` |
   | `SlotBuf<T>` | `len` | `slots.jni` | `T` | `(self)` | `i64` | `—` | `surface/03 §3` |
   | `SlotBuf<T>` | `cap` | `slots.jni` | `T` | `(self)` | `i64` | `—` | `surface/03 §3` |
   | `String` | `from_str` | `string.jni` | `—` | `(s: str)` | `String` | `—` | `surface/03 §4` |
   | `String` | `as_str` | `string.jni` | `—` | `(self)` | `str` | `selfPlace` | `surface/03 §4` |
   | `String` | `slice` | `string.jni` | `—` | `(self, start: i64, len: i64)` | **`str ! StrError`** | `selfPlace` | `surface/03 §4` |
   | `String` | `sub_string` | `string.jni` | `—` | `(self, start: i64, len: i64)` | **`String ! StrError`** | `—` | `surface/03 §4` |
   | `String` | `push_str` | `string.jni` | `—` | `(mut self, s: str)` | `void` | `—` | `surface/03 §4` |
   | `String` | `clear` | `string.jni` | `—` | `(mut self)` | `void` | `—` | `surface/03 §4` |
   | `String` | `len` | `string.jni` | `—` | `(self)` | `i64` | `—` | `surface/03 §4` |
   | `String` | `is_empty` | `string.jni` | `—` | `(self)` | `bool` | `—` | `surface/03 §4` |
   | `String` | `hash` | `string.jni` | `—` | `(self)` | `u64` | `—` | `surface/03 §4` |
   | `String` | `get_literal` | `string.jni` | `—` | `(self)` | `literal?` | `—` | `surface/03 §4` |
   | `String` | `create_literal` | `string.jni` | `—` | `(self)` | **`literal ! StrError`** | `—` | `surface/03 §4` |
   | `String` | `to_string` | `string.jni` | `—` | `(self)` | `String` | `—` | `core/01 §3.1` |
   | `String` | `eq` | `string.jni` | `—` | `(self, other: String)` | `bool` | `—` | `surface/03 §4` |
   | `str` | `len` | `string.jni` | `—` | `(self)` | `i64` | `—` | `surface/03 §4` |
   | `str` | `is_empty` | `string.jni` | `—` | `(self)` | `bool` | `—` | `surface/03 §4` |
   | `str` | `hash` | `string.jni` | `—` | `(self)` | `u64` | `—` | `surface/03 §4` |
   | `str` | `slice` | `string.jni` | `—` | `(self, start: i64, len: i64)` | **`str ! StrError`** | `selfIn` | `surface/03 §4` |
   | `str` | `get_literal` | `string.jni` | `—` | `(self)` | `literal?` | `—` | `surface/03 §4` |
   | `str` | `create_literal` | `string.jni` | `—` | `(self)` | **`literal ! StrError`** | `—` | `surface/03 §4` |
   | `str` | `to_string` | `string.jni` | `—` | `(self)` | `String` | `—` | `surface/03 §4` |
   | `str` | `eq` | `string.jni` | `—` | `(self, other: str)` | `bool` | `—` | `surface/03 §4` |
   | `str` | `as_str` | `string.jni` | `—` | `(self)` | `str` | `selfIn` | `surface/03 §4` |
   | `literal` | `len` | `string.jni` | `—` | `(self)` | `i64` | `—` | `core/01 §3.1` |
   | `literal` | `is_empty` | `string.jni` | `—` | `(self)` | `bool` | `—` | `core/01 §3.1` |
   | `literal` | `hash` | `string.jni` | `—` | `(self)` | `u64` | `—` | `core/01 §3.1` |
   | `literal` | `to_string` | `string.jni` | `—` | `(self)` | `String` | `—` | `core/01 §3.1` |
   | `[]T` | `len` | `scalars.jni` | `T` | `(self)` | `i64` | `—` | `surface/03 §2` |
   | `[]T` | `is_empty` | `scalars.jni` | `T` | `(self)` | `bool` | `—` | `surface/03 §2` |
   | `[]T` | `slice` | `scalars.jni` | `T` | `(self, start: i64, len: i64)` | `[]T` | `selfIn` | `surface/03 §2` |
   | `[]T` | `get` | `scalars.jni` | `T` | `(self, i: i64)` | **`T ! BoundsError`** | `—` | `core/01 §2` |
   | `[]T` | `get_opt` | `scalars.jni` | `T` | `(self, i: i64)` | `T?` | `—` | `core/01 §2` |
   | `[]T` | `to_string` | `scalars.jni` | `T` | `(self)` | `String` | `—` | `core/01 §3.1` |
   | `[N]T` | `len` | `scalars.jni` | `T` | `(self)` | `i64` | `—` | `core/01 §2` |
   | `[N]T` | `get` | `scalars.jni` | `T` | `(self, i: i64)` | **`T ! BoundsError`** | `—` | `core/01 §2` |
   | `[N]T` | `get_opt` | `scalars.jni` | `T` | `(self, i: i64)` | `T?` | `—` | `core/01 §2` |
   | `T?` | `take` | `scalars.jni` | `T` | `(mut self)` | `T?` | `—` | `core/01 §6`, `surface/03 §1.3` |
   | 全体 14 标量 `S` | `to_string` | `scalars.jni` | `—` | `(self)` | `String` | `—` | `core/01 §3.1` |
   | 数值/字符标量 `S` | `as<U>` | `scalars.jni` | `U` | `(self)` | `U` *(编译器专项检查目标标量 `U`)* | `—` | `core/01 §1.3` |
   | 数值/字符标量 `S` | `try_as<U>` | `scalars.jni` | `U` | `(self)` | **`U ! CastError`** | `—` | `core/01 §1.3` |
   | 10 个整数标量 `I` | `wrapping_add` / `sub` / `mul` | `scalars.jni` | `—` | `(self, rhs: I)` | `I` | `—` | `core/01 §1.3` |
   | 10 个整数标量 `I` | `saturating_add` / `sub` / `mul` | `scalars.jni` | `—` | `(self, rhs: I)` | `I` | `—` | `core/01 §1.3` |
   | 10 个整数标量 `I` | `checked_add` / `sub` / `mul` / `div` / `rem` | `scalars.jni` | `—` | `(self, rhs: I)` | `I?` | `—` | `core/01 §1.3` |
   | 全体 `error` 合成 | `message` / `declared_message` / `format` / `error_code` | `marker.jni` | `—` | `(self)` | `String` / `String` / `String` / `i64` | `—` | `core/04 §1.1` *(编译器对每个 `error` 自动合成)* |

> **注（关于现行语料对无错误通道 `get` / `slice` 的兼容性核查）**：
> 在实施阶段运行 `builtin-sync` 生成带 `! BoundsError` / `! StrError` 的 `builtins.gen.ts` 时，将同步核查 `compiler/tests/` 与 `35` 号语料中是否有直接把 `v.get(i)` / `s.slice(a, b)` 当无错误返回值使用的测试：按照 [`core/01 §2`](../core/01_types.md)（`a[i]` 越界 Fault、`a.get(i) -> T ! BoundsError`、`a.get_opt(i) -> T?`）与 [`surface/03 §4`](../surface/03_stdlib_surface.md)（`s.slice(...) -> str ! StrError`），规范自始至终规定了 `! BoundsError` 与 `! StrError`，补齐 `FnSig.err` 正是修复此前编译器 `builtins.ts` 漏检错误通道的缺口。

---

### 3.3 法则三：展示型蓝图 `library/builtin/*.jni` 的生成格式与 `@builtin` 属性登记

1. **在 [`next/09_attributes_registry.md`](../next/09_attributes_registry.md) 中登记保留说明属性 `@builtin`**：
   * 状态：`保留名`（仅出现在 `builtin-sync` 生成的 `library/builtin/*.jni` 展示蓝图中，用于向读者和 LLM 结构化呈现编译器内建公理；用户代码若书写 `@builtin` 报 `E0112_UNKNOWN_ATTRIBUTE`）。
2. **`library/builtin/*.jni` 生成物示例（以 `library/builtin/vec.jni` 为例）**：
   ````markdown
   <!-- AUTO-GENERATED by `node src/jenny.ts builtin-sync` from `docs/design/specs/next/10_builtins_registry.md`. DO NOT EDIT. -->
   # Built-in Blueprint: `Vec<T>` (Dynamic Contiguous Array)

   > **Layer**: `builtin` (Language Built-in Prelude — belongs to no package, no `import` required)
   > **Spec Reference**: `core/01 §2`, `surface/03 §2`, `next/10_builtins_registry.md`

   ```jenny
   @builtin(
     kind = "opaque_struct",
     ownership = "UniqueMove",
     layout = "3P (24B @ 64-bit: ptr, len, cap)",
     forbid_literal_construct = true,
     forbid_user_inherent_impl = true
   )
   pub struct Vec<T> {}

   impl<T> Vec<T> {
     pub fn new() -> Vec<T>
     pub fn with_capacity(cap: i64) -> Vec<T>
     pub fn push(mut self, own item: T)
     pub fn pop(mut self) -> T?
     pub fn len(self) -> i64
     pub fn cap(self) -> i64
     pub fn is_empty(self) -> bool
     pub fn clear(mut self)
     pub fn reserve(mut self, additional: i64)
     pub fn truncate(mut self, len: i64)
     pub fn insert(mut self, index: i64, own item: T)
     pub fn remove(mut self, index: i64) -> T
     pub fn get(self, i: i64) -> T ! BoundsError
     pub fn get_opt(self, i: i64) -> T?
     @builtin(ret_view = "selfPlace")
     pub fn as_slice(self) -> []T
     pub fn to_string(self) -> String
   }
   ```
   ````

---

## 4. 受影响的规范卷与编译器触点全量清单

| 触点类别 | 文件路径 | 修改内容 |
| :--- | :--- | :--- |
| **单一真值源（新增）** | [`docs/design/specs/next/10_builtins_registry.md`](../next/10_builtins_registry.md)<br>[`docs/design/specs/README.md`](../README.md)<br>[`AGENTS.md`](../../../../AGENTS.md) | 新增内建类型、内建错误与内建方法单一真值源卷 `next/10`；在规范总索引与 `AGENTS.md` §1.4 中登记第四个真值源（`builtin-sync` / `builtin-check`）。 |
| **L1 规范** | [`docs/design/specs/surface/03_stdlib_surface.md`](../surface/03_stdlib_surface.md)<br>[`docs/design/specs/surface/02_modules_and_blueprint.md`](../surface/02_modules_and_blueprint.md) §4.1 | 1. 明确区分第 0 层语言内建层（`builtin`，展示蓝图位于 `library/builtin/*.jni`）与第 1 层标准库包（`library/std/`）；<br>2. 清理 `std.core.option` / `std.core.result` / `std.core.slots` / `std.vec` / `std.string` 旧路径表述。 |
| **L0 规范** | [`docs/design/specs/core/01_types.md`](../core/01_types.md) §6–§8<br>[`docs/design/specs/core/02_ownership_and_borrowing.md`](../core/02_ownership_and_borrowing.md) §3.3<br>[`docs/design/specs/core/04_errors_and_effects.md`](../core/04_errors_and_effects.md) §1 | 1. `core/01` & `core/02`：将 `std.core.*` 统一修正为语言内建层（`builtin`）；<br>2. `core/04 §1`：明确内建具名错误的稳定错误码按 `"builtin.<ErrorName>.<Tag>"` 计算 `fnv1a_32`。 |
| **Trait、诊断与属性真值源** | [`docs/design/specs/next/01_traits_and_generics.md`](../next/01_traits_and_generics.md) §1.4<br>[`docs/design/specs/next/08_diagnostics_registry.md`](../next/08_diagnostics_registry.md)<br>[`docs/design/specs/next/09_attributes_registry.md`](../next/09_attributes_registry.md) | 1. `next/01 §1.4`：明确内建类型属主为保留标识 `"<builtin>"`，禁止用户编写固有 `impl`（报 `E0513`），允许用户为内建类型实现本包自定义 `Trait`；<br>2. `next/08`：将 `E0513_ORPHAN_IMPL` 状态升级为 `现行`，涵盖非本包类型固有 `impl` 与 Trait 孤儿规则，运行 `diag-sync`；<br>3. `next/09`：登记 `@builtin` 为内建展示蓝图专用 `保留名`，运行 `attr-sync`。 |
| **双路生成物** | `library/builtin/{marker,scalars,string,vec,slots}.jni`<br>`compiler/src/sema/builtins.gen.ts` | 由 `node src/jenny.ts builtin-sync` 从 `next/10_builtins_registry.md` 一键生成。 |
| **编译器各阶段触点** | `compiler/src/sema/builtin_sync.ts`（新增）<br>`compiler/src/hir/core_ast.ts`<br>`compiler/src/sema/builtins.ts`<br>`compiler/src/sema/effect_summary.ts`<br>`compiler/src/resolve/resolver.ts`<br>`compiler/src/verify/predicates.ts`<br>`compiler/src/verify/decl_check.ts`<br>`compiler/src/module/package.ts`<br>`compiler/src/runtime/jrt.ts`<br>`compiler/src/jenny.ts`<br>`compiler/tools/regress.ts` | 1. `builtin_sync.ts`：解析 `next/10` 生成 `library/builtin/*.jni` 与 `builtins.gen.ts`，提供 `builtin-sync` / `builtin-check`；<br>2. `core_ast.ts` & `effect_summary.ts`：`FnSig` 增加可选错误通道 `err`，使内建方法调用（如 `Vec.get`、`String.slice`）接入未处理错误检查（`E0403`）；<br>3. `resolver.ts` & `decl_check.ts`：从 `builtins.gen.ts` 读取全局内建名表，拦截用户顶层同名重定义（`E0317`）与内建不透明结构体字面量构造；<br>4. `predicates.ts`：从 `builtins.gen.ts` 读取内建所有权分类与内建错误表；<br>5. `package.ts`：`checkOrphanImpls` 拦截用户对内建类型或外包类型的固有 `impl`（`E0513`）；<br>6. `jrt.ts`：对齐内建错误 `"builtin.<Error>.<Tag>"` 错误码计算。 |

---

## 5. 量化验收矩阵（Gate Criteria）

1. **单一真值源门禁**：`node src/jenny.ts builtin-check` 通过（`library/builtin/{marker,scalars,string,vec,slots}.jni` 与 `compiler/src/sema/builtins.gen.ts` 均与 `next/10_builtins_registry.md` 100% 一致，手改任一处即报错）。
2. **内建错误通道与借用溯源测试**：
   * 调用 `v.get(0)`、`s.slice(0, 1)`、`x.try_as<u8>()` 未处理错误通道时报 `E0403`（在 `try` / `?` / `catch` 或带对应 `! E` 签名的函数内合法通过）；
   * `v.as_slice()` / `s.as_str()` 的 `selfPlace` 借用冻结与 `str.slice()` / `[]T.slice()` 的 `selfIn` 视图传播测试全绿。
3. **内建名称冲突拦截测试**：用户顶层声明 `struct Vec {}`、`struct String {}`、`trait TrivialCopy {}`、`error BoundsError {}` 时报 `E0317_DUPLICATE_DEFINITION`。
4. **内建类型孤儿规则正反例测试**：
   * 反例：用户包编写固有实现 `impl Vec<i64> { fn foo(self) {} }` 或 `impl i64 { fn foo(self) {} }` 报 `E0513_ORPHAN_IMPL`；
   * 反例：用户包手动实现标记特征 `impl TrivialCopy for MyPod {}` 报 `E0511_MANUAL_MARKER_TRAIT_IMPL`；
   * 正例：用户包为内建类型实现本包自定义特征 `impl MyTrait for Vec<i64>` 与 `impl MyTrait for i64` 编译通过。
5. **不透明内建类型防伪造构造测试**：用户代码写 `val v = Vec { len: 0, cap: 0 }` 或 `val s = String {}` 时被编译器拒绝。
6. **无清单单文件模式与多模块模式一致性**：无 `Tapestry.toml` 单文件模式与多包模式下均可免 `import` 使用全部 `builtin` 类型与方法。
7. **内建稳定错误码测试**：`BoundsError.OutOfBounds.error_code()`、`CastError.OutOfRange.error_code()`、`StrError.OutOfBounds.error_code()` 返回 `fnv1a_32("builtin.<Error>.<Tag>")` 稳定非零值。
8. **全量回归门禁**：`node compiler/tools/regress.ts` 与 `node compiler/tools/regress.ts --catalog` 100% 通过。

---

## 6. 独立评审记录（第一轮历史存档）

> **性质**：以下为 v1 第一轮评审意见存档（已在 v2 中逐条闭环解决）。
>
> **第一轮评审结论**：**不通过，建议修订后复审。**
>
> `builtin` 与 `std` 分层、内建名称全局预导入、用 `.jni` 承载内建 API 并增加机器校验，这三个方向合理，能够消除当前 `std.core.*` 路径漂移。但现稿把“**API 签名蓝图**”扩大成了“**全部内建类型与语义的单一真值源**”，而普通 `.jni` 声明目前无法完整表达这些内建语义；同时已有若干签名与现行规范直接冲突。

### 6.1 Blocker（v2 已全部闭环）

* **B1. 多份方法签名丢失错误通道，现有校验 IR 也无法检查它** → *v2 已在 §3.2 表 3 全部修正（`! BoundsError` / `! StrError` / `! CastError` 及 `error_code() -> i64`、`declared_message() -> String`），并在 §4 将 `FnSig.err` 纳入 `core_ast.ts` 与 `builtins.gen.ts`。*
* **B2. 普通 Jenny 声明不能忠实表达这些内建类型** → *v2 已按用户裁定改为“以 `next/10_builtins_registry.md` 为唯一真值源表，双路生成展示用 `library/builtin/*.jni` 与编译器检验用 `builtins.gen.ts`”，编译器不通过解析 `.jni` 来推导内建类型语义。*
* **B3. “不属于任何包”与稳定错误码、模块属主规则尚未闭合** → *v2 已在 §3.1/§3.2 明确保留内部属主 `"<builtin>"`、错误码前缀 `"builtin.<Error>.<Tag>"`、顶层重名报 `E0317`、固有 `impl` 报 `E0513`。*

### 6.2 Major（v2 已全部闭环）

* **M1. “全量覆盖”与实际蓝图清单不符** → *v2 已在 §3.2 表 1–表 3 补齐标量 `.as<U>()` / `.try_as<U>()`、整数 `wrapping_*` / `saturating_*` / `checked_*`、`[N]T`、`T?`（`.take()`）与错误合成方法。*
* **M2. `builtin-sync` 没有定义，当前仍是双真值源** → *v2 已明确 `next/10_builtins_registry.md` 为唯一输入，`builtin-sync` 同时生成 `library/builtin/*.jni` 与 `builtins.gen.ts`。*
* **M3. `E0513` 被扩展到固有 `impl`，但未同步诊断真值源** → *v2 已将 `next/08` 加入 §4 触点，将 `E0513` 升为 `现行` 并覆盖外包/内建类型的固有 `impl`。*
* **M4. `domains.jni` 与现行 Arena 规则直接冲突** → *v2 已将 `domains.jni` 移出阶段 1 范围，延后至阶段 2（M5）随 `next/04` 专项落地。*
* **M5. 落地触点与验收范围不足** → *v2 已在 §4 补齐 `resolver.ts`、`predicates.ts`、`decl_check.ts`、`core_ast.ts`、`jrt.ts` 等全部触点，并在 §5 列出 8 项验收矩阵。*
