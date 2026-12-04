# 语言内建基础类型（`builtin`）单一真值源、双路生成（`.jni` 展示蓝图 + 编译器规则表）与 `builtin` / `std` 分层设计提案（P-14）

> **状态（2026-11-10 核对）**：**已拍板并合入**（`v5`，S1.4c-1 落地）。下一行是此前的状态记录。
> **状态**：**待复审（v5，2026-10-31，已按第四轮独立评审 R4-M1～M2、R4-m1～m2 定点修订）**
> **优先级**：**P0（语言内建底座与单一真值源闭环）**
> **建议实施阶段**：**阶段 1 末（`S1.4c` / `S1.5` 前置）落地阶段 1 内建类型真值表与双路生成器；阶段 2（M5）随 `next/04` 与 `P-16` 扩展存储域及反射内建项**
> **关联规范卷**：[`../next/10_builtins_registry.md`](../specs/next/10_builtins_registry.md)（新增单一真值源卷）、[`../surface/03_stdlib_surface.md`](../specs/surface/03_stdlib_surface.md)、[`../core/01_types.md`](../specs/core/01_types.md) §1–§8、[`../core/02_ownership_and_borrowing.md`](../specs/core/02_ownership_and_borrowing.md) §3.3、[`../core/04_errors_and_effects.md`](../specs/core/04_errors_and_effects.md) §1、[`../surface/02_modules_and_blueprint.md`](../specs/surface/02_modules_and_blueprint.md) §4.1、[`../next/01_traits_and_generics.md`](../specs/next/01_traits_and_generics.md) §1.1/§1.4、[`../next/08_diagnostics_registry.md`](../specs/next/08_diagnostics_registry.md)

---

## 0. 版本修订摘要

### 0.1 v5 定点修订摘要（响应第四轮独立评审 R4-M1～M2、R4-m1～m2）

1. **拆分 `Range<T>` / `RangeInclusive<T>` 的成熟度标记，消除与候选 `Ord` 的阶段自相矛盾（响应 `R4-M1`）**：
   * 在 §3.2 表 1 与表 4 中，将 `Range<T>` / `RangeInclusive<T>` 的**结构所有权修复（`Structural(T)`）与 MVP 整数/有序标量区间**标为 `现行 | 阶段 1 (MVP)`；而将其**泛化 `T: Ord` 构造入口约束及 `is_empty`/`contains` 的 `T: Ord` 泛型边界**显式标为 `vnext (随 S1.5 升现行) | 阶段 1 末 (S1.4c/S1.5, P-03/P-15)`，不在依赖仍为候选时将 `T: Ord` 混标为 MVP 现行。
2. **与 `P-03` 同批在 `next/08` 新登记通用 Trait 约束不满足诊断 `E0515_TRAIT_BOUND_UNSATISFIED`（响应 `R4-M2`）**：
   * 停止误用专指动态擦除缺实现的 `E0512_DYN_ERASURE_WITHOUT_IMPL`；与 `P-03` 同批在 `next/08` 新增 **`E0515_TRAIT_BOUND_UNSATISFIED`**（泛型实例化点或受约束内建构造如 `Range<T>` 的类型实参未满足所需的 Trait 约束），同步更新 §0.2、§3.2 表 1/表 4、§4 触点表与 §5 第 9 项。
3. **修正 §5 第 8 项验收中的诊断码全名、具名错误合成方法 `to_any_error`/`variant_name` 细节与 §0 版本摘要编号（响应 `R4-m1`、`R4-m2` 及自查）**：
   * 将 §0.2 与 §5 第 8 项中未登记的 `E0211_MOVE_REQUIRED`、`E0201_USE_AFTER_MOVE` 修正为 `next/08` 现行注册全名 **`E0211_IMPLICIT_MOVE_FORBIDDEN`** 与 **`E0201_USE_AFTER_OWN`**；
   * 对齐 `core/04 §2.3`：含 `parent` 或 `String` 变体的具名错误与 `AnyError` 同为 `UniqueMove ∧ NeedsDrop`（持有 `heap ErrorNode` 指针），将表 4 中 `to_any_error` 的接收者形参明确为 **`(own self) -> AnyError`**（无节点 `TrivialCopy` 错误按值复制，含节点 `UniqueMove` 错误消费移交节点所有权以防双析构），并注记 `variant_name(self) -> str` 返回静态只读池切片（`Origin = ∅`，故 `retView` 为 `—`）；
   * 将 §0 各轮修订摘要依次重编号为 `§0.1`（v5）、`§0.2`（v4）、`§0.3`（v3）、`§0.4`（v2）。

### 0.2 v4 定点修订摘要（响应第三轮独立评审 R3-B1、R3-M1～M5、R3-m1～m2）

1. **修正 `AnyError` 所有权分类为 `UniqueMove ∧ NeedsDrop`（响应 `R3-B1`）**：
   * 严格对齐 [`core/04_errors_and_effects.md` §2.3](../specs/core/04_errors_and_effects.md) 与 `compiler/src/verify/predicates.ts` 的 `needsDrop` 判定：由于 `AnyError` 可能擦除包裹含 `parent: AnyError` 节点链或 `String` 载荷的错误值，表 1 将 `AnyError` 的所有权分类修正为 **`UniqueMove ∧ NeedsDrop`**（禁止隐式按位拷贝，移交必须显式写 `own`）；并在 §5 验收矩阵补入“`AnyError` 拷贝报 `E0211_IMPLICIT_MOVE_FORBIDDEN`、`own` 移交后节点链恰好析构一次”的正反例。
2. **修正 `Range<T>` / `RangeInclusive<T>` 所有权分类为 `Structural(T)` 并明确 `T: Ord` 构造约束（响应 `R3-M1`、`R4-M1`、`R4-M2`）**：
   * 表 1 将 `Range<T>` 与 `RangeInclusive<T>` 的所有权分类由固定的 `TrivialCopy` 修正为 **`Structural(T)`**（`现行`，递归推导 `TrivialCopy` / `SharedValue` / `UniqueMove` / `NeedsDrop`，例如 `Range<String>` 为 `SharedValue` 并对称执行 `retain`/`release`），同时规定区间语法 `a..b` 与 `a..=b` 随 `S1.5`（`P-03`/`P-15`）在构造入口强制检查端点类型满足 **`T: Ord`**（对 `f64` 或未实现 `Ord` 的类型构造区间报 **`E0515_TRAIT_BOUND_UNSATISFIED`**）。
3. **四张真值表统一增加 `状态 | 实施阶段 | 依赖提案` 列，剥离未评审的阶段 2 `P-16` 条目（响应 `R3-M2`）**：
   * 表 1、表 2、表 3、表 4 统一设置 `状态`（`现行` | `vnext`）与 `实施阶段 / 依赖提案` 列：MVP 既有条目为 `现行 | 阶段 1 (MVP)`；依赖本批次 `next/01`、`P-03 前半`、`P-15` 的条目显式标注 `vnext | 阶段 1 末 (S1.4c/S1.5, P-03/P-15)`（随本批次拍板与 `S1.5` 升格转为 `现行`）；
   * 将属于阶段 2 `P-16` 的 `typename<T>()`、`typeinfo<T>()` 与 `TypeInfo`/`FieldInfo`/`VariantInfo` 从阶段 1 表 4 中移出，单列于 §3.2 末“阶段 2 扩展预告（不进入阶段 1 生成物）”，确保阶段 1 生成器绝不混入未评审的阶段 2 接口。
4. **将表 4 改造为确定性的机器生成 Schema（消除异构合并行，响应 `R3-M3`）**：
   * 将原先异构压缩的 `Range.is_empty / contains`、具名 `error` 7 个合成方法、`AnyError` 3 个合成方法、`sizeof<T>()` / `alignof<T>()` / `typeid<T>()` 拆分为**独立单方法行**，每行具备唯一确定的参数列表、返回类型与契约子句（其中仅 `sizeof<T>()` 与 `alignof<T>()` 携带 `ensures result > 0`，`typeid<T>()` 为无前置/后置算术契约的 64 位哈希）；
   * 明确齐次标量族展开规则：仅当同一标量族（如 `I10`、`Int16_64`、`F2`）的多个方法具有**完全相同的参数签名、返回类型、`retView` 与契约**时才允许在同一单元格以逗号并列，由 `builtin-sync` 按笛卡尔积确定性展开。
5. **与 `P-03 前半` / `P-15` 接口完全归一（响应 `R3-M4`）**：
   * 明确各新增 API 的唯一定义提案：`P-03 前半` 定义 `Eq`/`Ord`/`Hash` 自动合成规则、浮点 `total_cmp`/`to_bits`/`from_bits` 及定宽标量字节序转换（`to_le_bytes`/`to_be_bytes`/`from_le_bytes`/`from_be_bytes`/`swap_bytes`）；`P-15` 定义 `@operator`、`sizeof<T>()`、`alignof<T>()`、`typeid<T>()` 与 `dyn_type_id()`；本提案（`P-14`）机械收录并标注 `依赖提案 = P-03 / P-15`；
   * 同步对齐 `P-03` 的 `Ord` 规则：移除表 4 `Ord.cmp` 中“值类型默认合成 `<`/`<=`/`>`/`>=`”的错误注记（名义 `struct`/`enum` 不自动合成 `Ord`）。
6. **补齐所有权、成熟度过滤与多模块一致性验收矩阵，修正表号与 L2 措辞（响应 `R3-M5`、`R3-m1`、`R3-m2`）**：
   * 在 §5 新增第 8、9、10 项门禁测试（覆盖 `AnyError` 单次析构、`Range<String>` 引用计数平衡与非 `Ord` 端点拒绝、`vnext` 阶段过滤、单文件与多模块谓词一致性）；
   * 统一修正 §0.3、§6、§7 中对方法表的引用为“表 4”；将 §2 C 维度的性能表述修正为“运行期不新增语义开销；编译期开销待实测”。

### 0.3 v3 定点修订摘要（响应第二轮独立评审 R2-B1、R2-M1～M4、R2-m1～m3）

1. **修正内建与标准库错误码为现行 64 位复合编码（响应 `R2-B1`）**：
   * 严格遵循 [`core/04_errors_and_effects.md` §1.1 第 2 条](../specs/core/04_errors_and_effects.md) 的 64 位复合判别码公式：
     $$\text{ErrorCode}_{64} = \big(\text{fnv1a}_{32}(\text{typeKey}) \ll 32\big) \;\mid\mid\; \text{fnv1a}_{32}(\text{variantKey})$$
   * 内建具名错误仅替换高 32 位的类型键：`typeKey = "builtin.<ErrorName>"`（如 `"builtin.BoundsError"`），低 32 位仍为 `variantKey = "<VariantName>"`（如 `"OutOfBounds"`）；标准库包错误遵循普通包规则 `typeKey = "std.<submod>.<ErrorName>"`、`variantKey = "<VariantName>"`；保持 `AnyError` 按高 32 位类型还原与错误并集编码空间正交性。
2. **消除规范间重复签名表并在 `next/10` 中纳入结构化契约列（响应 `R2-M1`）**：
   * `next/10_builtins_registry.md` 落地后，`surface/03`（§2–§4）与 `core/01`（§1.3/§2/§3）不再重复维护方法签名表，仅保留语义规则、物理布局说明并引用 `next/10` 与 `library/builtin/*.jni`；
   * `next/10` 表 4 显式新增 **`契约子句（requires / ensures）`** 列，由 `builtin-sync` 直接生成至 `library/builtin/*.jni` 的方法契约子句中。
3. **补齐阶段 1 全量内建方法表与原语关联常量表（响应 `R2-M2` 与用户补充裁定）**：
   * 新增 **内建原语关联常量表（`BUILTIN_CONSTS`）**：覆盖 10 个整数标量的 `MIN` / `MAX` / `BITS`、浮点 `f32`/`f64` 的 `MIN` / `MAX` / `MIN_POSITIVE` / `EPSILON` / `INFINITY` / `NEG_INFINITY` / `NAN` / `BITS`、以及 `char` 的 `MIN` / `MAX` / `REPLACEMENT_CHAR` / `BITS`（与承载 `PI`/`TAU`/`E` 超越常数的 `std.math` 正交分离）；
   * 补齐浮点判别方法：`f32`/`f64` 的 `is_nan(self) -> bool`、`is_infinite(self) -> bool`、`is_finite(self) -> bool`；
   * 补齐 [`core/01 §1.3`](../specs/core/01_types.md) 整数显式变体：`wrapping_neg`、`wrapping_shl`、`wrapping_shr`、`checked_neg`、`checked_shl`、`checked_shr`；
   * 补齐 [`core/01 §3.1`](../specs/core/01_types.md) 动态字面量池开关：`literal.enable_dynamic_pool() -> void`；
   * 补齐 [`core/04 §1.1`](../specs/core/04_errors_and_effects.md) 错误自动合成方法全集：无条件合成的 `error_code(self) -> i64`、`variant_name(self) -> str`、`message(self) -> String`、`declared_message(self) -> String`、`format(self) -> String`、`to_any_error(own self) -> AnyError`，含 `parent` 字段变体的条件合成方法 `into_parent(own self) -> AnyError`，以及 `AnyError` 自身的 `error_code` / `message` / `format`。
4. **对齐 `next/08` 已登记诊断码全名并消除 `impl i64` 解析/诊断矛盾（响应 `R2-M3`、`R2-M4`）**：
   * 统一使用 `next/08` 现行全名：顶层同名冲突使用 **`E0317_DUPLICATE_NAME`**；禁止用 `T { ... }` 构造不可构造内建类型使用 **`E0315_CONSTRUCT_HEAD_NOT_CONSTRUCTIBLE`**；
   * 将 `E0513_ORPHAN_IMPL` 在 `next/08` 升为 `现行` 并明确覆盖三类违例：(a) `impl Trait for Type` 既不在 `Trait` 所属包也不在 `Type` 所属包；(b) 对非本包名义类型（含 `ownerPkg = "<builtin>"` 的 `Vec`/`String`/`SlotBuf`）编写固有 `impl`；(c) 用户手动 `impl` 编译器自动推导的四大标记特征（`TrivialCopy`/`SharedValue`/`Send`/`Sync`）；
   * 保持 `next/00` `ImplDecl` 文法不变：对关键字原语或切片写固有实现（如 `impl i64 { ... }`、`impl str { ... }`）在解析阶段直接报 **`E0105_PARSE_ERROR`**，对名义内建类型写固有实现（如 `impl Vec<i64> { ... }`、`impl String { ... }`）在语义阶段报 **`E0513_ORPHAN_IMPL`**；
   * 内建方法错误通道（`! BoundsError` / `! StrError` / `! CastError`）在 `decl_check.ts` 中映射为 `TypeResult`（经 `?` 或 `catch` 处理；直接 `match` 未覆盖 `err` 分支报 `E0337_NON_EXHAUSTIVE_MATCH`，删除不存在的 `E0403` 与 `try` 表述）。
5. **修正展示蓝图注释格式、真实模块路径与评审状态措辞（响应 `R2-m1`～`R2-m3`）**：
   * `library/builtin/*.jni` 中使用标准文档注释 `/// [builtin] ...` 展示内建元数据，不引入非文法 `@builtin(k = v)` 属性；
   * 修正 §4 触点路径为 `compiler/src/verify/effect_inferencer.ts` 与 `compiler/runtime/jrt.ts`。

### 0.4 v2 修订摘要（响应第一轮评审与用户架构拍板）

* 确立以 `docs/design/specs/next/10_builtins_registry.md` 为唯一真值源，通过 `node src/jenny.ts builtin-sync` **双路生成**面向用户/LLM 的展示蓝图 `library/builtin/*.jni` 与面向编译器内部检验的静态表 `compiler/src/sema/builtins.gen.ts`；编译器在编译用户代码时不解析 `library/builtin/*.jni`。

---

## 1. 背景与痛点剖析

在完成 `S1.4b-3`（重建阶段 1 最小标准库 `library/std/` 与落地 `E0339_UNKNOWN_MEMBER_OR_METHOD`）后，检视语言内建基础类型（标量、切片 `[]T`、`String` / `str` / `literal`、`Vec<T>`、`SlotBuf<T>`、四大标记 `trait`、基础 `error` 等）的定义方式，暴露出三项结构性问题：

1. **内建类型散落在多卷规范表格与手写 `builtins.ts` 中，缺乏统一真值表与 `.jni` 蓝图展示（违背单一真值源铁律 `R-E`）**：
   * 编译器 [`compiler/src/sema/builtins.ts`](../../../../../compiler/src/sema/builtins.ts) 手写维护了一套方法表（且漏掉了 `! BoundsError` / `! StrError` 错误通道与部分整数算术变体），而规范散落在 `core/01`、`core/04`、`surface/03` 多处表格中；
   * `library/` 下没有任何供开发者与编码 LLM 直接查阅语言内建类型完整特性的 `.jni` 蓝图文件。
2. **`builtin`（语言内建底座）与 `std`（标准库包）概念混淆、跨卷路径自相矛盾**：
   * 现行 [`core/01 §6–§8`](../specs/core/01_types.md) 与 [`surface/03 §3/§5`](../specs/surface/03_stdlib_surface.md) 将内建类型写为 `std.core.option`、`std.core.result`、`std.core.slots`，而 [`surface/02 §4.1`](../specs/surface/02_modules_and_blueprint.md) 又写为 `std.option`、`std.result`、`std.vec`、`std.string`；
   * **核心矛盾**：`String`、`Vec<T>`、`SlotBuf<T>`、`TrivialCopy`、`Send`、`Sync`、`BoundsError` 等语言内建类型**对用户而言不属于任何包**——它们在任何 `.jn` / `.jni` 源文件（包括无 `Tapestry.toml` 的单文件模式）中天然处于全局作用域，**无需 `import`、不绑定 `Tapestry.toml` 的 `[dependencies]`、也不经过跨包效应门禁**。
3. **普通 `.jni` 语法不能直接充当编译器对内建类型的解析输入**：
   * 内建类型具有诸多编译器公理赋予的底层属性（例如：`Vec<T>` 是 3 字长不透明 `UniqueMove` 容器且禁止字面量构造；`String` 是 2 字长 `SharedValue`；四大标记 `trait` 由编译器结构归纳且禁止用户手写 `impl`；`AnyError` 是万用错误擦除根类型；`i64` / `str` / `[]T` / `T?` 是原语或类型构造器而非 `struct`）；
   * 因此**必须以结构化真值表作为唯一输入，分别向用户侧生成展示型 `library/builtin/*.jni`、向编译器侧生成语义检验表 `builtins.gen.ts`**。

---

## 2. A/B/C 三角取舍评估（[`AGENTS.md`](../../../../../AGENTS.md) §3.3 第 1 条）

| 维度 | 取舍与影响分析 |
| :--- | :--- |
| **A（AI 与开发者心智负担）** | **显著降低**：确立“`builtin` 全局免导入（展示蓝图位于 `library/builtin/`）、`std` 显式 `import std.<submod>`（位于 `library/std/`）”的清晰边界，消除 `std.core.*` 幽灵路径；开发者与 LLM 可直接查阅 `library/builtin/*.jni` 了解每个内建类型的所有权分类、契约与完整签名。 |
| **B（静态形式化安全与单一真值源）** | **严格增强**：新增第四个单一真值源 [`docs/design/specs/next/10_builtins_registry.md`](../specs/next/10_builtins_registry.md)（取代 `surface/03` 等处的重复签名表），通过 `jenny builtin-sync` 同时生成 `library/builtin/*.jni` 与 `compiler/src/sema/builtins.gen.ts`，并补齐内建方法错误通道（`! BoundsError` / `! StrError` / `! CastError`）的 `TypeResult` 静态定型。 |
| **C（运行期零成本与编译性能）** | **运行期不新增语义开销；编译期开销待实测**：运行期内存布局与代码生成完全不变；编译期直接使用预生成的静态表 `builtins.gen.ts`（无需在编译用户代码时动态读取或解析 `library/builtin/*.jni`），工具链生成与表查找开销随实测回填。 |

---

## 3. 核心架构设计

### 3.1 法则一：`builtin`（语言内建底座）与 `std`（标准库包）正交二元分层

将 Jenny 的基础能力严格划分为职责正交的两层：

| 维度 | 第 0 层：语言内建层（`builtin`） | 第 1 层：标准库包（`std`） |
| :--- | :--- | :--- |
| **真值源与物理落盘** | • **唯一真值表**：[`docs/design/specs/next/10_builtins_registry.md`](../specs/next/10_builtins_registry.md)<br>• **用户展示蓝图生成物**：**`library/builtin/*.jni`**<br>• **编译器规则表生成物**：**`compiler/src/sema/builtins.gen.ts`** | • **包清单与源码目录**：**`library/std/`**（含 `library/std/Tapestry.toml` 及各子模块 `mod.jni` + `mod.jn`） |
| **包与模块归属** | **对用户不属于任何包**（无 `Tapestry.toml`，严禁 `import builtin.*`）；<br>**编译器内部保留属主标识**：`ownerPkg = "<builtin>"` | 独立标准包 `std`，子模块为 `std.io`、`std.fs`、`std.net`、`std.env`、`std.process`、`std.math` 等 |
| **可见性与重名拦截** | **全局预置（Built-in Prelude）**：在所有 `.jn` / `.jni` 文件（含无清单单文件模式）中天然全局可见，无需 `import`；用户代码在顶层定义与内建名义类型/契约/错误同名的声明时，报 **`E0317_DUPLICATE_NAME`** | **必须显式导入**：使用前必须写 `import std.<submod>`，未导入不可见 |
| **64 位复合错误码规则（[`core/04 §1.1`](../specs/core/04_errors_and_effects.md)）** | 高 32 位类型键取 **`typeKey = "builtin.<ErrorName>"`**，低 32 位变体键取 **`variantKey = "<VariantName>"`**：<br>`code = (fnv1a_32("builtin.<ErrorName>") << 32) \| fnv1a_32("<VariantName>")` | 遵循普通包规则：高 32 位取 `typeKey = "std.<submod>.<ErrorName>"`，低 32 位取 `variantKey = "<VariantName>"` |
| **孤儿规则与实现约束** | 1. 用户包对名义内建类型（`Vec`、`String`、`SlotBuf` 等）编写固有 `impl`、或手动 `impl` 四大自动标记特征（`TrivialCopy`/`SharedValue`/`Send`/`Sync`）时，报 **`E0513_ORPHAN_IMPL`**；对关键字原语或切片（`i64`、`str`、`[]T`）写固有 `impl` 在语法层直接报 **`E0105_PARSE_ERROR`**；<br>2. 用户包**允许**为任何内建类型（含名义类型、标量、切片）实现本包自定义的 `trait`（如 `impl MyTrait for Vec<i64>`、`impl MyTrait for i64`） | 遵循 [`next/01 §1.4`](../specs/next/01_traits_and_generics.md) 标准包级孤儿规则（`Trait` 或目标类型至少一方属于当前包，否则报 `E0513_ORPHAN_IMPL`） |
| **效果门禁（`E0204`）** | 纯内存/数值计算或由存储域专属规则（`AllocGC` / `AllocHandle`）管控，不经 `[dependencies]` 跨包边门禁 | 宿主能力子模块（`io`/`fs`/`net`/`env`/`process`）受 `[package] allow_effects` 与 `[dependencies].std.allow_effects` 双重门禁约束 |

> **规范清理与去重（响应 `R2-M1`）**：
> 1. 废止 [`core/01 §6–§8`](../specs/core/01_types.md)、[`core/02 §3.3`](../specs/core/02_ownership_and_borrowing.md)、[`surface/02 §4.1`](../specs/surface/02_modules_and_blueprint.md)、[`surface/03 §3/§5`](../specs/surface/03_stdlib_surface.md) 中把内建类型或解糖说明挂在 `std.core.option` / `std.core.result` / `std.core.slots` / `std.vec` / `std.string` 下的历史残留写法，统一修正为**语言内建层（`builtin`）**；
> 2. [`surface/03` §2–§4](../specs/surface/03_stdlib_surface.md) 中原有的 `Vec<T>`、`SlotBuf<T>`、`String`/`str`/`literal` 方法签名表格改为引用 [`next/10_builtins_registry.md`](../specs/next/10_builtins_registry.md) 与 `library/builtin/*.jni`，在 `surface/03` 中仅保留语义说明与使用示例，彻底消除多处维护签名表的漂移隐患。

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

#### 1. `next/10_builtins_registry.md` 四张核心真值表的结构设计（确定性机器生成 Schema）

> **生成器解析与阶段过滤铁律（响应 `R3-M2`、`R3-M3`、`R3-M4`）**：
> 1. **统一成熟度与阶段列**：四张表均包含 **`状态`（`现行` | `vnext`）** 与 **`实施阶段 / 依赖提案`** 列。`builtin-sync` 仅将当前已激活阶段的条目导出为阶段 1 默认可见符号；处于 `vnext` 且归属阶段 2+ 的条目（如 `ArenaError`、`HandleError` 及阶段 2 反射接口）受 `feature_gate` 门禁管控，绝不提前混入阶段 1 生成物；
> 2. **一行一签名或齐次标量族笛卡尔积展开**：除同一标量族（如 `I10` = 10 个整数标量、`Int16_64` = 6 个定宽整数 `u16/i16/u32/i32/u64/i64`、`F2` = `f32/f64`、`S14` = 14 个全体标量）在同一行内共享**100% 相同的形参列表、返回类型、`retView` 与契约**外，严禁将不同参数、不同返回类型或不同契约的方法合并为一行。

1. **表 1：内建类型、契约与类型构造器登记表（`BUILTIN_TYPES`）**
   | 名称 | 状态 | 实施阶段 / 依赖提案 | 展示蓝图文件 | 内建类别 (`kind`) | 所有权分类 (`ownership`) | 布局概要 (`layout`) | 编译器内建约束 | 定义处 |
   | :--- | :---: | :---: | :--- | :--- | :--- | :--- | :--- | :--- |
   | `i8`, `i16`, `i32`, `i64`, `isize`, `u8`, `u16`, `u32`, `u64`, `usize`, `f32`, `f64`, `bool`, `char` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `scalar` | `TrivialCopy` | `1B..8B` 标量值 | 允许 `T { v }` 无损拓宽构造；禁止固有 `impl`（解析期 `E0105`） | `core/01 §1` |
   | `[]T` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `view` | `View` | `2P (16B @ 64-bit)` | 借用视图（`IsView = true`）；禁止 `T { v }` 构造（`E0315`）与固有 `impl`（`E0105`） | `core/01 §2`, `core/03` |
   | `[N]T` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `type_ctor` | `Structural(T)` | `N * sizeof(T)` | 允许 `[N]T { e1..eN }` 或 `[N]T { fill: v }` 构造（`core/01 §2.1`） | `core/01 §2` |
   | `T?` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `type_ctor` | `Structural(T)` | 空位优化或标签联合 | 可空类型构造器（禁止写 `Option<T>`，报 `E0107`；原 `core/01 §8` `std.core.option` 归入此处） | `core/01 §6, §8` |
   | `T ! E` | `现行` | 阶段 1 (MVP) | `marker.jni` | `type_ctor` | `Structural(T, E)` | 结果通道（双寄存器 ABI） | 错误结果构造器（禁止写 `Result<T, E>`，报 `E0107`；原 `core/01 §8` `std.core.result` 归入此处） | `core/04 §1`, `core/01 §8` |
   | `(T1, T2, ...)` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `type_ctor` | `Structural(T1, T2, ...)` | 栈内联积类型 | 匿名元组构造器（至少两项，`.0`/`.1` 访问；原 `core/01 §8` `std.core.tuple` 归入此处） | `core/01 §7, §8` |
   | `Range<T>`, `RangeInclusive<T>` | `现行` *(标量区间与 `Structural(T)`)* / `vnext` *(泛型 `T: Ord` 随 `S1.5` 升现行)* | 阶段 1 (MVP) / 阶段 1 末 (`S1.5`, `P-03`) | `scalars.jni` | `builtin_struct` | **`Structural(T)`** | `{ start: T, end: T }` | 区间构造语法 `a..b`（左闭右开）与 `a..=b`（闭区间），所有权与 `NeedsDrop` 按字段 `T` 递归归纳（`现行`）；泛型构造入口要求端点 **`T: Ord`**（随 `S1.5` / `P-03` 升现行，不满足报 **`E0515_TRAIT_BOUND_UNSATISFIED`**） | `core/01 §8`, `next/00 §1.5`, `P-03` |
   | `heap T` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `type_ctor` | `UniqueMove ∧ NeedsDrop` | `1P (8B @ 64-bit)` | 唯一拥有堆盒，经 `new heap` 创建（`surface/03 §1`） | `core/01 §6`, `core/02 §2.2` |
   | `String` | `现行` | 阶段 1 (MVP) | `string.jni` | `opaque_struct` | `SharedValue ∧ NeedsDrop` | `2P (16B @ 64-bit)` | 禁止 `String { ... }` 字面量构造（`E0315`）；禁止用户固有 `impl`（`E0513`） | `core/01 §3.2`, `surface/03 §4` |
   | `str` | `现行` | 阶段 1 (MVP) | `string.jni` | `view` | `View` | `2P (16B @ 64-bit)` | 借用字符串视图（`IsView = true`）；禁止 `T { v }` 构造（`E0315`）与固有 `impl`（`E0105`） | `core/01 §3.3`, `core/03` |
   | `literal` | `现行` | 阶段 1 (MVP) | `string.jni` | `literal_str` | `TrivialCopy` | `2P (16B @ 64-bit)` | 静态/驻留字面量（`literal <: String <: str`）；禁止 `T { v }` 构造（`E0315`） | `core/01 §3.1` |
   | `Vec<T>` | `现行` | 阶段 1 (MVP) | `vec.jni` | `opaque_struct` | `UniqueMove ∧ NeedsDrop` | `3P (24B @ 64-bit)` | 禁止 `Vec { ... }` 构造（`E0315`）；禁止用户固有 `impl`（`E0513`） | `core/01 §2`, `surface/03 §2` |
   | `SlotBuf<T>` | `现行` | 阶段 1 (MVP) | `slots.jni` | `opaque_struct` | `UniqueMove ∧ NeedsDrop` | `3P (24B @ 64-bit)` | 禁止 `SlotBuf { ... }` 构造（`E0315`）；禁止用户固有 `impl`（`E0513`） | `surface/03 §3` |
   | `SlotPut<T>` | `现行` | 阶段 1 (MVP) | `slots.jni` | `builtin_enum` | `Structural(T)` | 标签联合 | 内建枚举 `Placed(i64)` / `Full(T)`；禁止用户固有 `impl`（`E0513`） | `surface/03 §3` |
   | `TrivialCopy`, `SharedValue`, `Send`, `Sync` | `现行` | 阶段 1 (MVP) | `marker.jni` | `marker_trait` | `—` | `—` | 编译器自动结构归纳；用户手写 `impl` 报 `E0513_ORPHAN_IMPL` | `core/01 §8`, `next/01 §1.1` |
   | `Eq`, `Ord`, `Hash` | `vnext` *(随 `S1.5` 升现行)* | 阶段 1 末 (`S1.4c`/`S1.5`, `P-03`/`P-15`) | `marker.jni` | `builtin_trait` | `—` | `—` | 基础相等/全序/哈希契约（合成与覆写规则由 `P-03 §2` 与 `P-15 §3.3` 唯一定义；原 `core/01 §8` `std.core.cmp` 归入此处） | `core/01 §8`, `next/01 §1.2` |
   | `Ordering` | `vnext` *(随 `S1.5` 升现行)* | 阶段 1 末 (`S1.4c`/`S1.5`, `P-03`/`P-15`) | `marker.jni` | `builtin_enum` | `TrivialCopy` | `1B` 枚举 | 内建比较结果枚举 `Less` / `Equal` / `Greater`（禁止用户固有 `impl` `E0513`） | `core/01 §8`, `next/01 §1.2` |
   | `AnyError` | `现行` | 阶段 1 (MVP) | `marker.jni` | `error_root` | **`UniqueMove ∧ NeedsDrop`** | `2P (16B @ 64-bit)` | 万用错误擦除根类型（可能持有 `parent` 链或堆载荷，依 `core/04 §2.3` 严禁按位拷贝，移交须 `own`）；禁止具名构造（`E0315`）与用户固有 `impl`（`E0513`） | `core/04 §1, §2.3` |
   | `BoundsError`, `CastError` | `现行` | 阶段 1 (MVP) | `marker.jni` | `builtin_error` | `TrivialCopy` | Tier-1 无载荷错误 | 内建具名错误（无 `parent` 与堆载荷，故为 `TrivialCopy`）；禁止用户固有 `impl`（`E0513`） | `core/01 §1.3/§2` |
   | `StrError` | `现行` | 阶段 1 (MVP) | `string.jni` | `builtin_error` | `TrivialCopy` | Tier-1 无载荷错误 | 内建具名错误（无 `parent` 与堆载荷，故为 `TrivialCopy`）；禁止用户固有 `impl`（`E0513`） | `core/01 §3.2`, `surface/03 §4` |

2. **表 2：内建具名错误与 64 位复合错误码登记表（`BUILTIN_ERRORS`）**
   按 [`core/04 §1.1 第 2 条`](../specs/core/04_errors_and_effects.md)，每个变体的 64 位判别码为 `(fnv1a_32(typeKey) << 32) | fnv1a_32(variantKey)`：

   | 错误名 | 状态 | 实施阶段 / 依赖提案 | 展示蓝图 | 变体列表 (`variantKey`) | 高 32 位类型哈希键 (`typeKey`) | 低 32 位变体哈希键 (`variantKey`) | 定义处 |
   | :--- | :---: | :---: | :--- | :--- | :--- | :--- | :--- |
   | `BoundsError` | `现行` | 阶段 1 (MVP) | `marker.jni` | `OutOfBounds` | `"builtin.BoundsError"` | `"OutOfBounds"` | `core/01 §2` |
   | `CastError` | `现行` | 阶段 1 (MVP) | `marker.jni` | `OutOfRange` | `"builtin.CastError"` | `"OutOfRange"` | `core/01 §1.3` |
   | `StrError` | `现行` | 阶段 1 (MVP) | `string.jni` | `InvalidUtf8Boundary`, `OutOfBounds`, `DynamicLiteralPoolDisabled` | `"builtin.StrError"` | 各变体名原串 | `core/01 §3.2`, `surface/03 §4` |
   | `ArenaError` | `vnext` | 阶段 2 (`S2.3`) | *(阶段 2 `domains.jni`)* | `Invalid`, `BrandMismatch` | `"builtin.ArenaError"` | 各变体名原串 | `next/04 §4.1` |
   | `HandleError` | `vnext` | 阶段 2 (`S2.2`) | *(阶段 2 `domains.jni`)* | `Invalid`, `Borrowed` | `"builtin.HandleError"` | 各变体名原串 | `next/05 §3` |

3. **表 3：内建原语关联常量登记表（`BUILTIN_CONSTS`）**
   由于 `i8`..`u64`、`isize`、`usize`、`f32`、`f64`、`char` 在词法层均为普通标识符 `ident`（[`next/00 §1.2`](../specs/next/00_syntax_and_control_flow.md)），`<Scalar>.<CONST>` 在表达式中天然解析为 `FieldExpr`（无需修改文法），并与承载数学超越常数（`PI`/`TAU`/`E`）的 `std.math` 正交分离：

   | 宿主原语类型 | 关联常量名 | 状态 | 实施阶段 / 依赖提案 | 展示蓝图 | 常量类型 | 值与语义说明 | 定义处 |
   | :--- | :--- | :---: | :---: | :--- | :---: | :--- | :--- |
   | 有符号整数 `I` (`i8`, `i16`, `i32`, `i64`, `isize`) | `MIN` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `I` | 最小可表示有符号值（$-2^{W-1}$，如 `i8.MIN = -128`，`i64.MIN = -9223372036854775808`） | `core/01 §1` |
   | 有符号整数 `I` (`i8`, `i16`, `i32`, `i64`, `isize`) | `MAX` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `I` | 最大可表示有符号值（$2^{W-1}-1$，如 `i8.MAX = 127`，`i64.MAX = 9223372036854775807`） | `core/01 §1` |
   | 有符号整数 `I` (`i8`, `i16`, `i32`, `i64`, `isize`) | `BITS` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `u32` | 类型位宽（`8`, `16`, `32`, `64`；`isize.BITS` 随目标字长 $8P$） | `core/01 §1` |
   | 无符号整数 `U` (`u8`, `u16`, `u32`, `u64`, `usize`) | `MIN` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `U` | 最小可表示无符号值（恒为 `0`） | `core/01 §1` |
   | 无符号整数 `U` (`u8`, `u16`, `u32`, `u64`, `usize`) | `MAX` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `U` | 最大可表示无符号值（$2^W-1$，如 `u8.MAX = 255`，`u32.MAX = 4294967295`） | `core/01 §1` |
   | 无符号整数 `U` (`u8`, `u16`, `u32`, `u64`, `usize`) | `BITS` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `u32` | 类型位宽（`8`, `16`, `32`, `64`；`usize.BITS` 随目标字长 $8P$） | `core/01 §1` |
   | 浮点数 `F` (`f32`, `f64`) | `MIN` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `F` | 最小有限值（$-3.40282347\times 10^{38}$ / $-1.7976931348623157\times 10^{308}$） | `core/01 §1` |
   | 浮点数 `F` (`f32`, `f64`) | `MAX` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `F` | 最大有限值（$+3.40282347\times 10^{38}$ / $+1.7976931348623157\times 10^{308}$） | `core/01 §1` |
   | 浮点数 `F` (`f32`, `f64`) | `MIN_POSITIVE` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `F` | 最小正规格化数（$2^{-126}$ / $2^{-1022}$） | `core/01 §1` |
   | 浮点数 `F` (`f32`, `f64`) | `EPSILON` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `F` | 机器精度 $1.0$ 与大于 $1.0$ 的最小可表示数之差（$2^{-23}$ / $2^{-52}$） | `core/01 §1` |
   | 浮点数 `F` (`f32`, `f64`) | `INFINITY` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `F` | IEEE 754 正无穷（$+\infty$） | `core/01 §1` |
   | 浮点数 `F` (`f32`, `f64`) | `NEG_INFINITY` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `F` | IEEE 754 负无穷（$-\infty$） | `core/01 §1` |
   | 浮点数 `F` (`f32`, `f64`) | `NAN` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `F` | IEEE 754 静默非数（Quiet `NaN`） | `core/01 §1` |
   | 浮点数 `F` (`f32`, `f64`) | `BITS` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `u32` | 类型位宽（`32` / `64`） | `core/01 §1` |
   | `char` | `MIN` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `char` | `'\0'`（`U+0000`） | `core/01 §1` |
   | `char` | `MAX` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `char` | 最大合法 Unicode 标量值（`U+10FFFF`） | `core/01 §1` |
   | `char` | `REPLACEMENT_CHAR` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `char` | Unicode 替换字符（`U+FFFD`） | `core/01 §1` |
   | `char` | `BITS` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `u32` | `32` | `core/01 §1` |

4. **表 4：内建关联函数与实例方法全量登记表（`BUILTIN_METHODS` & `BUILTIN_FUNCS`）**
   完整收录阶段 1 全部内建关联函数与实例方法，包含**状态**、**实施阶段 / 依赖提案**、**错误通道（`! E`）**、**返回视图借用源（`retView`）**与**结构化契约（`requires` / `ensures`）**。凡参数或返回类型不同的方法均严格拆分为独立单方法行：

   | 宿主类型 | 方法/关联函数 | 状态 | 实施阶段 / 依赖提案 | 蓝图文件 | 类型参数 | 形参列表（含模态） | 返回类型与错误通道 | `retView` | 契约子句（`requires` / `ensures`） | 规范出处 |
   | :--- | :--- | :---: | :---: | :--- | :---: | :--- | :--- | :---: | :--- | :--- |
   | `Vec<T>` | `new` | `现行` | 阶段 1 (MVP) | `vec.jni` | `T` | `()` | `Vec<T>` | `—` | `ensures result.len() == 0 && result.cap() == 0` | `surface/03 §2` |
   | `Vec<T>` | `with_capacity` | `现行` | 阶段 1 (MVP) | `vec.jni` | `T` | `(cap: i64)` | `Vec<T>` | `—` | `requires cap >= 0`<br>`ensures result.len() == 0 && result.cap() >= cap` | `surface/03 §2` |
   | `Vec<T>` | `push` | `现行` | 阶段 1 (MVP) | `vec.jni` | `T` | `(mut self, own item: T)` | `void` | `—` | `ensures self.len() == old(self.len()) + 1` | `surface/03 §2` |
   | `Vec<T>` | `pop` | `现行` | 阶段 1 (MVP) | `vec.jni` | `T` | `(mut self)` | `T?` | `—` | `ensures self.len() <= old(self.len())` | `surface/03 §2` |
   | `Vec<T>` | `len` | `现行` | 阶段 1 (MVP) | `vec.jni` | `T` | `(self)` | `i64` | `—` | `ensures result >= 0` | `surface/03 §2` |
   | `Vec<T>` | `cap` | `现行` | 阶段 1 (MVP) | `vec.jni` | `T` | `(self)` | `i64` | `—` | `ensures result >= self.len()` | `surface/03 §2` |
   | `Vec<T>` | `is_empty` | `现行` | 阶段 1 (MVP) | `vec.jni` | `T` | `(self)` | `bool` | `—` | `ensures result == (self.len() == 0)` | `surface/03 §2` |
   | `Vec<T>` | `clear` | `现行` | 阶段 1 (MVP) | `vec.jni` | `T` | `(mut self)` | `void` | `—` | `ensures self.len() == 0` | `surface/03 §2` |
   | `Vec<T>` | `reserve` | `现行` | 阶段 1 (MVP) | `vec.jni` | `T` | `(mut self, additional: i64)` | `void` | `—` | `requires additional >= 0`<br>`ensures self.cap() >= self.len() + additional` | `surface/03 §2` |
   | `Vec<T>` | `truncate` | `现行` | 阶段 1 (MVP) | `vec.jni` | `T` | `(mut self, len: i64)` | `void` | `—` | `requires len >= 0`<br>`ensures self.len() <= len` | `surface/03 §2` |
   | `Vec<T>` | `insert` | `现行` | 阶段 1 (MVP) | `vec.jni` | `T` | `(mut self, index: i64, own item: T)` | `void` | `—` | `requires 0 <= index && index <= self.len()`<br>`ensures self.len() == old(self.len()) + 1` | `surface/03 §2` |
   | `Vec<T>` | `remove` | `现行` | 阶段 1 (MVP) | `vec.jni` | `T` | `(mut self, index: i64)` | `T` | `—` | `requires 0 <= index && index < self.len()`<br>`ensures self.len() == old(self.len()) - 1` | `surface/03 §2` |
   | `Vec<T>` | `get` | `现行` | 阶段 1 (MVP) | `vec.jni` | `T` | `(self, i: i64)` | **`T ! BoundsError`** | `—` | `—` | `core/01 §2` |
   | `Vec<T>` | `get_opt` | `现行` | 阶段 1 (MVP) | `vec.jni` | `T` | `(self, i: i64)` | `T?` | `—` | `—` | `core/01 §2` |
   | `Vec<T>` | `as_slice` | `现行` | 阶段 1 (MVP) | `vec.jni` | `T` | `(self)` | `[]T` | `selfPlace` | `ensures result.len() == self.len()` | `surface/03 §2` |
   | `Vec<T>` | `to_string` | `现行` | 阶段 1 (MVP) | `vec.jni` | `T` | `(self)` | `String` | `—` | `—` | `core/01 §3.1` |
   | `SlotBuf<T>` | `new` | `现行` | 阶段 1 (MVP) | `slots.jni` | `T` | `(cap: i64)` | `SlotBuf<T>` | `—` | `requires cap >= 0`<br>`ensures result.len() == 0 && result.cap() == cap` | `surface/03 §3` |
   | `SlotBuf<T>` | `put` | `现行` | 阶段 1 (MVP) | `slots.jni` | `T` | `(mut self, own x: T)` | `SlotPut<T>` | `—` | `ensures self.len() <= self.cap()` | `surface/03 §3` |
   | `SlotBuf<T>` | `take` | `现行` | 阶段 1 (MVP) | `slots.jni` | `T` | `(mut self, idx: i64)` | `T?` | `—` | `ensures self.len() <= old(self.len())` | `surface/03 §3` |
   | `SlotBuf<T>` | `is_occupied` | `现行` | 阶段 1 (MVP) | `slots.jni` | `T` | `(self, idx: i64)` | `bool` | `—` | `—` | `surface/03 §3` |
   | `SlotBuf<T>` | `len` | `现行` | 阶段 1 (MVP) | `slots.jni` | `T` | `(self)` | `i64` | `—` | `ensures 0 <= result && result <= self.cap()` | `surface/03 §3` |
   | `SlotBuf<T>` | `cap` | `现行` | 阶段 1 (MVP) | `slots.jni` | `T` | `(self)` | `i64` | `—` | `ensures result >= 0` | `surface/03 §3` |
   | `String` | `from_str` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(s: str)` | `String` | `—` | `ensures result.len() == s.len()` | `surface/03 §4` |
   | `String` | `as_str` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `str` | `selfPlace` | `ensures result.len() == self.len()` | `surface/03 §4` |
   | `String` | `slice` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self, start: i64, len: i64)` | **`str ! StrError`** | `selfPlace` | `—` | `surface/03 §4` |
   | `String` | `sub_string` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self, start: i64, len: i64)` | **`String ! StrError`** | `—` | `—` | `surface/03 §4` |
   | `String` | `push_str` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(mut self, s: str)` | `void` | `—` | `ensures self.len() == old(self.len()) + s.len()` | `surface/03 §4` |
   | `String` | `clear` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(mut self)` | `void` | `—` | `ensures self.len() == 0` | `surface/03 §4` |
   | `String` | `len` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `i64` | `—` | `ensures result >= 0` | `surface/03 §4` |
   | `String` | `is_empty` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `bool` | `—` | `ensures result == (self.len() == 0)` | `surface/03 §4` |
   | `String` | `hash` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `u64` | `—` | `—` | `surface/03 §4` |
   | `String` | `get_literal` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `literal?` | `—` | `—` | `surface/03 §4` |
   | `String` | `create_literal` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | **`literal ! StrError`** | `—` | `—` | `surface/03 §4` |
   | `String` | `to_string` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `String` | `—` | `ensures result.len() == self.len()` | `core/01 §3.1` |
   | `String` | `eq` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self, other: String)` | `bool` | `—` | `—` | `surface/03 §4` |
   | `str` | `len` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `i64` | `—` | `ensures result >= 0` | `surface/03 §4` |
   | `str` | `is_empty` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `bool` | `—` | `ensures result == (self.len() == 0)` | `surface/03 §4` |
   | `str` | `hash` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `u64` | `—` | `—` | `surface/03 §4` |
   | `str` | `slice` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self, start: i64, len: i64)` | **`str ! StrError`** | `selfIn` | `—` | `surface/03 §4` |
   | `str` | `get_literal` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `literal?` | `—` | `—` | `surface/03 §4` |
   | `str` | `create_literal` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | **`literal ! StrError`** | `—` | `—` | `surface/03 §4` |
   | `str` | `to_string` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `String` | `—` | `ensures result.len() == self.len()` | `surface/03 §4` |
   | `str` | `eq` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self, other: str)` | `bool` | `—` | `—` | `surface/03 §4` |
   | `str` | `as_str` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `str` | `selfIn` | `ensures result.len() == self.len()` | `surface/03 §4` |
   | `literal` | `enable_dynamic_pool` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `()` | `void` | `—` | `—` | `core/01 §3.1` |
   | `literal` | `len` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `i64` | `—` | `ensures result >= 0` | `core/01 §3.1` |
   | `literal` | `is_empty` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `bool` | `—` | `ensures result == (self.len() == 0)` | `core/01 §3.1` |
   | `literal` | `hash` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `u64` | `—` | `—` | `core/01 §3.1` |
   | `literal` | `to_string` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `String` | `—` | `ensures result.len() == self.len()` | `core/01 §3.1` |
   | `[]T` | `len` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `T` | `(self)` | `i64` | `—` | `ensures result >= 0` | `surface/03 §2` |
   | `[]T` | `is_empty` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `T` | `(self)` | `bool` | `—` | `ensures result == (self.len() == 0)` | `surface/03 §2` |
   | `[]T` | `slice` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `T` | `(self, start: i64, len: i64)` | `[]T` | `selfIn` | `requires 0 <= start && 0 <= len && start + len <= self.len()`<br>`ensures result.len() == len` | `surface/03 §2` |
   | `[]T` | `get` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `T` | `(self, i: i64)` | **`T ! BoundsError`** | `—` | `—` | `core/01 §2` |
   | `[]T` | `get_opt` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `T` | `(self, i: i64)` | `T?` | `—` | `—` | `core/01 §2` |
   | `[]T` | `to_string` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `T` | `(self)` | `String` | `—` | `—` | `core/01 §3.1` |
   | `[N]T` | `len` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `T` | `(self)` | `i64` | `—` | `ensures result >= 0` | `core/01 §2` |
   | `[N]T` | `get` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `T` | `(self, i: i64)` | **`T ! BoundsError`** | `—` | `—` | `core/01 §2` |
   | `[N]T` | `get_opt` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `T` | `(self, i: i64)` | `T?` | `—` | `—` | `core/01 §2` |
   | `T?` | `take` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `T` | `(mut self)` | `T?` | `—` | `ensures self == null` | `core/01 §6`, `surface/03 §1.3` |
   | `Range<T>`, `RangeInclusive<T>` | `is_empty` | `现行` *(标量)* / `vnext` *(`T: Ord` 随 `S1.5` 升现行)* | 阶段 1 (MVP) / 阶段 1 末 (`S1.5`, `P-03`) | `scalars.jni` | `T: Ord` | `(self)` | `bool` | `—` | `—` *(端点不满足 `Ord` 报 `E0515_TRAIT_BOUND_UNSATISFIED`)* | `core/01 §8`, `P-03` |
   | `Range<T>`, `RangeInclusive<T>` | `contains` | `现行` *(标量)* / `vnext` *(`T: Ord` 随 `S1.5` 升现行)* | 阶段 1 (MVP) / 阶段 1 末 (`S1.5`, `P-03`) | `scalars.jni` | `T: Ord` | `(self, item: T)` | `bool` | `—` | `—` *(端点不满足 `Ord` 报 `E0515_TRAIT_BOUND_UNSATISFIED`)* | `core/01 §8`, `P-03` |
   | `Eq` *(trait)* | `eq` | `vnext` *(随 `S1.5` 升现行)* | 阶段 1 末 (`P-03`/`P-15`) | `marker.jni` | `—` | `(self, other: Self)` | `bool` | `—` | `—` *(纯值类型按 `P-03 §2.2` 自动合成 `==`/`!=`)* | `core/01 §8`, `next/01 §1.2` |
   | `Ord` *(trait)* | `cmp` | `vnext` *(随 `S1.5` 升现行)* | 阶段 1 末 (`P-03`/`P-15`) | `marker.jni` | `—` | `(self, other: Self)` | `Ordering` | `—` | `—` *(内建有序标量/字符串/序列/元组自动实现；名义 `struct`/`enum` 须显式 `impl Ord`)* | `core/01 §8`, `next/01 §1.2` |
   | `Hash` *(trait)* | `hash` | `vnext` *(随 `S1.5` 升现行)* | 阶段 1 末 (`P-03`) | `marker.jni` | `—` | `(self)` | `u64` | `—` | `—` *(纯值类型按 `P-03 §2.2` 自动合成 `.hash()`)* | `core/01 §8`, `next/01 §1.2` |
   | 全体 14 标量 `S` | `to_string` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `String` | `—` | `—` | `core/01 §3.1` |
   | 数值/字符标量 `S` | `as<U>` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `U` | `(self)` | `U` | `—` | `—` | `core/01 §1.3` |
   | 数值/字符标量 `S` | `try_as<U>` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `U` | `(self)` | **`U ! CastError`** | `—` | `—` | `core/01 §1.3` |
   | 10 个整数标量 `I` | `wrapping_add`, `wrapping_sub`, `wrapping_mul` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: I)` | `I` | `—` | `—` | `core/01 §1.3` |
   | 10 个整数标量 `I` | `wrapping_neg` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `I` | `—` | `—` | `core/01 §1.3` |
   | 10 个整数标量 `I` | `wrapping_shl`, `wrapping_shr` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `I` | `—` | `—` | `core/01 §1.3` |
   | 10 个整数标量 `I` | `saturating_add`, `saturating_sub`, `saturating_mul` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: I)` | `I` | `—` | `—` | `core/01 §1.3` |
   | 10 个整数标量 `I` | `checked_add`, `checked_sub`, `checked_mul`, `checked_div`, `checked_rem` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: I)` | `I?` | `—` | `—` | `core/01 §1.3` |
   | 10 个整数标量 `I` | `checked_neg` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `I?` | `—` | `—` | `core/01 §1.3` |
   | 10 个整数标量 `I` | `checked_shl`, `checked_shr` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `I?` | `—` | `—` | `core/01 §1.3` |
   | 定宽整数 `u16`, `i16` | `to_le_bytes`, `to_be_bytes` | `vnext` *(随 `S1.5` 升现行)* | 阶段 1 末 (`P-03`) | `scalars.jni` | `—` | `(self)` | `[2]u8` | `—` | `—` | `P-03 §4.2` |
   | 定宽整数 `u16`, `i16` | `from_le_bytes`, `from_be_bytes` | `vnext` *(随 `S1.5` 升现行)* | 阶段 1 末 (`P-03`) | `scalars.jni` | `—` | `(b: [2]u8)` | `Self` | `—` | `—` | `P-03 §4.2` |
   | 定宽整数 `u32`, `i32` | `to_le_bytes`, `to_be_bytes` | `vnext` *(随 `S1.5` 升现行)* | 阶段 1 末 (`P-03`) | `scalars.jni` | `—` | `(self)` | `[4]u8` | `—` | `—` | `P-03 §4.2` |
   | 定宽整数 `u32`, `i32` | `from_le_bytes`, `from_be_bytes` | `vnext` *(随 `S1.5` 升现行)* | 阶段 1 末 (`P-03`) | `scalars.jni` | `—` | `(b: [4]u8)` | `Self` | `—` | `—` | `P-03 §4.2` |
   | 定宽整数 `u64`, `i64` | `to_le_bytes`, `to_be_bytes` | `vnext` *(随 `S1.5` 升现行)* | 阶段 1 末 (`P-03`) | `scalars.jni` | `—` | `(self)` | `[8]u8` | `—` | `—` | `P-03 §4.2` |
   | 定宽整数 `u64`, `i64` | `from_le_bytes`, `from_be_bytes` | `vnext` *(随 `S1.5` 升现行)* | 阶段 1 末 (`P-03`) | `scalars.jni` | `—` | `(b: [8]u8)` | `Self` | `—` | `—` | `P-03 §4.2` |
   | 定宽整数 `u16`, `i16`, `u32`, `i32`, `u64`, `i64` | `swap_bytes` | `vnext` *(随 `S1.5` 升现行)* | 阶段 1 末 (`P-03`) | `scalars.jni` | `—` | `(self)` | `Self` | `—` | `—` | `P-03 §4.2` |
   | 2 个浮点标量 `F` (`f32`, `f64`) | `is_nan`, `is_infinite`, `is_finite` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `bool` | `—` | `—` | `core/01 §1.3` |
   | 2 个浮点标量 `F` (`f32`, `f64`) | `total_cmp` | `vnext` *(随 `S1.5` 升现行)* | 阶段 1 末 (`P-03`) | `scalars.jni` | `—` | `(self, other: F)` | `Ordering` | `—` | `—` *(IEEE 754 `totalOrder`)* | `P-03 §2.2` |
   | `f32` | `to_bits` | `vnext` *(随 `S1.5` 升现行)* | 阶段 1 末 (`P-03`) | `scalars.jni` | `—` | `(self)` | `u32` | `—` | `—` | `P-03 §2.2` |
   | `f32` | `from_bits` | `vnext` *(随 `S1.5` 升现行)* | 阶段 1 末 (`P-03`) | `scalars.jni` | `—` | `(bits: u32)` | `f32` | `—` | `—` | `P-03 §2.2` |
   | `f32` | `to_le_bytes`, `to_be_bytes` | `vnext` *(随 `S1.5` 升现行)* | 阶段 1 末 (`P-03`) | `scalars.jni` | `—` | `(self)` | `[4]u8` | `—` | `—` | `P-03 §4.2` |
   | `f32` | `from_le_bytes`, `from_be_bytes` | `vnext` *(随 `S1.5` 升现行)* | 阶段 1 末 (`P-03`) | `scalars.jni` | `—` | `(b: [4]u8)` | `f32` | `—` | `—` | `P-03 §4.2` |
   | `f64` | `to_bits` | `vnext` *(随 `S1.5` 升现行)* | 阶段 1 末 (`P-03`) | `scalars.jni` | `—` | `(self)` | `u64` | `—` | `—` | `P-03 §2.2` |
   | `f64` | `from_bits` | `vnext` *(随 `S1.5` 升现行)* | 阶段 1 末 (`P-03`) | `scalars.jni` | `—` | `(bits: u64)` | `f64` | `—` | `—` | `P-03 §2.2` |
   | `f64` | `to_le_bytes`, `to_be_bytes` | `vnext` *(随 `S1.5` 升现行)* | 阶段 1 末 (`P-03`) | `scalars.jni` | `—` | `(self)` | `[8]u8` | `—` | `—` | `P-03 §4.2` |
   | `f64` | `from_le_bytes`, `from_be_bytes` | `vnext` *(随 `S1.5` 升现行)* | 阶段 1 末 (`P-03`) | `scalars.jni` | `—` | `(b: [8]u8)` | `f64` | `—` | `—` | `P-03 §4.2` |
   | 全体具名 `error`（无条件合成） | `error_code` | `现行` | 阶段 1 (MVP) | `marker.jni` | `—` | `(self)` | `i64` | `—` | `—` *(手写覆写报 `E0218`)* | `core/04 §1.1` |
   | 全体具名 `error`（无条件合成） | `variant_name` | `现行` | 阶段 1 (MVP) | `marker.jni` | `—` | `(self)` | `str` | `—` | `—` *(静态池字符串切片，`Origin = ∅`，故 `retView` 为 `—`；手写覆写报 `E0218`)* | `core/04 §1.1` |
   | 全体具名 `error`（无条件合成） | `message` | `现行` | 阶段 1 (MVP) | `marker.jni` | `—` | `(self)` | `String` | `—` | `—` *(允许用户 `impl` 覆写)* | `core/04 §1.1, §2.3` |
   | 全体具名 `error`（无条件合成） | `declared_message` | `现行` | 阶段 1 (MVP) | `marker.jni` | `—` | `(self)` | `String` | `—` | `—` *(手写覆写报 `E0218`)* | `core/04 §1.1` |
   | 全体具名 `error`（无条件合成） | `format` | `现行` | 阶段 1 (MVP) | `marker.jni` | `—` | `(self)` | `String` | `—` | `—` *(手写覆写报 `E0218`)* | `core/04 §1.1` |
   | 全体具名 `error`（无条件合成） | `to_any_error` | `现行` | 阶段 1 (MVP) | `marker.jni` | `—` | `(own self)` | `AnyError` | `—` | `—` *(无节点 `TrivialCopy` 错误按值复制，含节点 `UniqueMove` 错误移交节点所有权防双析构；手写覆写报 `E0218`)* | `core/04 §1.1, §2.3` |
   | 含 `parent` 字段的 `error`（条件合成） | `into_parent` | `现行` | 阶段 1 (MVP) | `marker.jni` | `—` | `(own self)` | `AnyError` | `—` | `—` *(仅当存在变体含 `parent` 字段时合成；手写报 `E0218`)* | `core/04 §1.1, §2.4` |
   | `AnyError` | `error_code` | `现行` | 阶段 1 (MVP) | `marker.jni` | `—` | `(self)` | `i64` | `—` | `—` | `core/04 §1.1` |
   | `AnyError` | `message` | `现行` | 阶段 1 (MVP) | `marker.jni` | `—` | `(self)` | `String` | `—` | `—` | `core/04 §1.1` |
   | `AnyError` | `format` | `现行` | 阶段 1 (MVP) | `marker.jni` | `—` | `(self)` | `String` | `—` | `—` | `core/04 §1.1` |
   | `dyn Trait` / `heap dyn Trait` / `gc dyn Trait` | `dyn_type_id` | `vnext` *(随 `S1.5` 升现行)* | 阶段 1 末 (`P-15`) | `marker.jni` | `—` | `(self)` | `u64` | `—` | `—` *(读取 VTable 第 0 槽 64 位类型指纹，与 `typeid<T>()` 匹配)* | `next/01 §2.2`, `P-15` |
   | *(内建类型查询算符)* | `sizeof<T>()` | `vnext` *(随 `S1.5` 升现行)* | 阶段 1 末 (`P-15`) | `scalars.jni` | `T` *(完整定长类型，否则报 `E0340`)* | `()` | `usize` | `—` | `ensures result > 0` | `next/00`, `P-15 §3.5` |
   | *(内建类型查询算符)* | `alignof<T>()` | `vnext` *(随 `S1.5` 升现行)* | 阶段 1 末 (`P-15`) | `scalars.jni` | `T` *(完整定长类型，否则报 `E0340`)* | `()` | `usize` | `—` | `ensures result > 0` | `next/00`, `P-15 §3.5` |
   | *(内建类型查询算符)* | `typeid<T>()` | `vnext` *(随 `S1.5` 升现行)* | 阶段 1 末 (`P-15`) | `marker.jni` | `T` *(`¬IsView(T) ∧ ¬ContainsBrand(T)` 且非 `void`/`never`，否则报 `E0340`)* | `()` | `u64` | `—` | `—` | `next/01 §2.2`, `P-15 §3.5` |

> **阶段 2 扩展预告（不进入阶段 1 生成物，响应 `R3-M2`、`R3-M4`）**：
> 1. 阶段 2 存储域内建类型（`BumpArena<'a>`、`ArenaError`、`HandleError`）将在阶段 2 `S2.2`/`S2.3` 随 `next/04`、`next/05` 升格登记入 `next/10` 并生成 `library/builtin/domains.jni`；
> 2. 阶段 2 编译期结构反射内建项（`typename<T>() -> literal`、`typeinfo<T>() -> TypeInfo` 以及 `TypeInfo` / `FieldInfo` / `VariantInfo` / `MetaAttr` / `TypeKind`，由 [`P-16`](../../../specs/proposal/compile_time_reflection_and_meta_attributes_proposal.md) 唯一定义）将在阶段 2 `P-16` 评审通过后登记入 `next/10`，阶段 1 不预置、不生成。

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
| **单一真值源（新增）** | [`docs/design/specs/next/10_builtins_registry.md`](../specs/next/10_builtins_registry.md)<br>[`docs/design/specs/README.md`](../specs/README.md)<br>[`AGENTS.md`](../../../../../AGENTS.md) | 新增内建类型、内建错误与内建方法单一真值源卷 `next/10`；在规范总索引与 `AGENTS.md` §1.4 中登记第四个真值源（`builtin-sync` / `builtin-check`）。 |
| **L1 规范** | [`docs/design/specs/surface/03_stdlib_surface.md`](../specs/surface/03_stdlib_surface.md)<br>[`docs/design/specs/surface/02_modules_and_blueprint.md`](../specs/surface/02_modules_and_blueprint.md) §4.1 | 1. 明确区分第 0 层语言内建层（`builtin`，展示蓝图位于 `library/builtin/*.jni`）与第 1 层标准库包（`library/std/`）；<br>2. 删除 `surface/03` §2–§4 中的重复方法签名表格，改为引用 `next/10` 与 `library/builtin/*.jni`；<br>3. 清理 `std.core.option` / `std.core.result` / `std.core.slots` / `std.vec` / `std.string` 旧路径表述。 |
| **L0 规范** | [`docs/design/specs/core/01_types.md`](../specs/core/01_types.md) §1.3/§2/§3/§6–§8<br>[`docs/design/specs/core/02_ownership_and_borrowing.md`](../specs/core/02_ownership_and_borrowing.md) §3.3<br>[`docs/design/specs/core/04_errors_and_effects.md`](../specs/core/04_errors_and_effects.md) §1.1 | 1. `core/01` & `core/02`：将 `std.core.*` 统一修正为语言内建层（`builtin`），内建方法签名统一指向 `next/10`；<br>2. `core/04 §1.1`：明确内建具名错误的高 32 位类型哈希键取 `"builtin.<ErrorName>"`，低 32 位取 `"<VariantName>"`，合成 64 位复合错误码。 |
| **Trait 与诊断真值源** | [`docs/design/specs/next/01_traits_and_generics.md`](../specs/next/01_traits_and_generics.md) §1.1/§1.4<br>[`docs/design/specs/next/08_diagnostics_registry.md`](../specs/next/08_diagnostics_registry.md) | 1. `next/01 §1.1/§1.4`：明确内建类型与自动标记特征属主为保留标识 `"<builtin>"`；用户包对名义内建类型编写固有 `impl` 或手动 `impl` 四大自动标记特征均报 `E0513_ORPHAN_IMPL`；允许用户包为任何内建类型实现本包自定义 `Trait`；<br>2. `next/08`：将 `E0513_ORPHAN_IMPL` 状态升级为 `现行` 并更新判定说明；与 `P-03` 同批新增通用 Trait 约束不满足诊断码 **`E0515_TRAIT_BOUND_UNSATISFIED`**（覆盖泛型类型实参与 `Range<T>` 的 `T: Ord` 端点检查），运行 `diag-sync`。 |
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
8. **`AnyError` 独占所有权与单次析构测试（响应 `R3-B1`、`R3-M5`、`R4-m1`）**：
   * 反例：将 `e: AnyError` 不加 `own` 直接赋值给另一变量或传入函数，静态报 `E0211_IMPLICIT_MOVE_FORBIDDEN`（或移动后再次读取报 `E0201_USE_AFTER_OWN`）；
   * 正例：将携带 `parent: AnyError` 节点链与 `String` 载荷的 `AnyError` 经 `own e` 移交并在作用域退出时析构，`jrt` 审计确认底层错误节点链与字符串资源恰好析构一次（`DOUBLE_DROP = 0`、`LEAK = 0`）。
9. **`Range<T>` / `RangeInclusive<T>` 结构所有权与端点 `Ord` 约束测试（响应 `R3-M1`、`R3-M5`、`R4-M1`、`R4-M2`）**：
   * 正例：`Range<String>`（`SharedValue`）在复制与离开作用域时对称执行 `retain` / `release`（`LEAK = 0`）；
   * 反例：对不满足 `Ord` 的类型（如 `0.0..1.0` 浮点数或未实现 `Ord` 的自定义 `struct Point`）构造区间，静态报 **`E0515_TRAIT_BOUND_UNSATISFIED`**。
10. **阶段成熟度过滤与单文件/多模块谓词一致性门禁（响应 `R3-M2`、`R3-M5`）**：
    * 验证阶段 2 / 未激活 `vnext` 条目（`ArenaError`、`HandleError`、阶段 2 反射接口）不进入阶段 1 默认可见集；
    * 验证同一份 `builtins.gen.ts` 在无清单单文件模式与 `Tapestry.toml` 多模块模式下对所有内建类型的六大谓词（`TrivialCopy`、`SharedValue`、`UniqueMove`、`IsView`、`NeedsDrop`、`Send`/`Sync`）给出 100% 相同的答案。
11. **全量回归门禁**：`node compiler/tools/regress.ts` 与 `node compiler/tools/regress.ts --catalog` 100% 通过。

---

## 6. 独立评审记录（第一轮历史存档）

> **性质**：以下为 v1 第一轮评审意见存档（已在 v2/v3/v4 中响应并经第二、三轮复核关闭）。
>
> **第一轮评审结论**：**不通过，建议修订后复审。**
>
> `builtin` 与 `std` 分层、内建名称全局预导入、用 `.jni` 承载内建 API 并增加机器校验，这三个方向合理，能够消除当前 `std.core.*` 路径漂移。但现稿把“**API 签名蓝图**”扩大成了“**全部内建类型与语义的单一真值源**”，而普通 `.jni` 声明目前无法完整表达这些内建语义；同时已有若干签名与现行规范直接冲突。

### 6.1 Blocker（已关闭）

* **B1. 多份方法签名丢失错误通道，现有校验 IR 也无法检查它** → *已在 §3.2 表 4 全部修正，并在 §4 将 `FnSig.err` 纳入 `core_ast.ts` 与 `builtins.gen.ts`。*
* **B2. 普通 Jenny 声明不能忠实表达这些内建类型** → *已按用户裁定改为“以 `next/10_builtins_registry.md` 为唯一真值源表，双路生成展示用 `library/builtin/*.jni` 与编译器检验用 `builtins.gen.ts`”，编译器不通过解析 `.jni` 来推导内建类型语义。*
* **B3. “不属于任何包”与稳定错误码、模块属主规则尚未闭合** → *已在 §3.1/§3.2 明确保留内部属主 `"<builtin>"`、64 位复合错误码高 32 位键 `"builtin.<ErrorName>"`、顶层重名报 `E0317_DUPLICATE_NAME`、名义内建固有 `impl` 报 `E0513_ORPHAN_IMPL`。*

### 6.2 Major（已关闭）

* **M1. “全量覆盖”与实际蓝图清单不符** → *已在 §3.2 表 1–表 4 补齐全部标量常量、方法、序列与错误合成方法。*
* **M2. `builtin-sync` 没有定义，当前仍是双真值源** → *已明确 `next/10_builtins_registry.md` 为唯一输入，`builtin-sync` 同时生成 `library/builtin/*.jni` 与 `builtins.gen.ts`。*
* **M3. `E0513` 被扩展到固有 `impl`，但未同步诊断真值源** → *已将 `next/08` 加入 §4 触点，将 `E0513_ORPHAN_IMPL` 升为 `现行`。*
* **M4. `domains.jni` 与现行 Arena 规则直接冲突** → *已将 `domains.jni` 移出阶段 1 范围，延后至阶段 2（M5）随 `next/04` 专项落地。*
* **M5. 落地触点与验收范围不足** → *已在 §4 补齐全部真实模块路径并在 §5 列出 11 项验收矩阵。*

---

## 7. 独立评审记录（第二轮历史存档）

> **性质**：以下为 v2 第二轮评审意见存档（已在 v3/v4 中响应并经第三轮 §8.1 复核确认关闭）。
>
> **第二轮评审结论**：**不通过，建议再做一轮定点修订。**
>
> 双路生成架构已经解决了第一轮最主要的结构问题：`next/10` 作为输入，分别生成展示蓝图和编译器规则表，这个方向成立。错误通道、`retView`、内部 `"<builtin>"` 属主、阶段 2 拆分也已明显改善。目前剩余 **1 个 Blocker、4 个 Major、3 个 Minor**。

### 7.1 Blocker（已关闭）

* **R2-B1. 内建错误码算法违背现行 64 位复合编码** → *已在 §0.3、§3.1、§3.2 表 2 与 §5 第 7 项恢复 `(fnv1a_32("builtin.<ErrorName>") << 32) | fnv1a_32("<VariantName>")` 64 位复合编码，标准库错误同步恢复 `typeKey = "std.<submod>.<ErrorName>"`。*

### 7.2 Major（已关闭）

* **R2-M1. `next/10` 尚未真正取代规范中的重复签名，契约也没有进入真值表** → *已在 §3.1/§4 明确删除 `surface/03` §2–§4 的重复签名表改为引用 `next/10`，并在 §3.2 表 4 新增结构化 `契约子句（requires / ensures）` 列。*
* **R2-M2. “全量方法表”仍有遗漏** → *已在 §3.2 表 4 补齐 `wrapping_neg`/`shl`/`shr`、`checked_neg`/`shl`/`shr`、`literal.enable_dynamic_pool`、错误无条件合成的 `variant_name`/`to_any_error`、条件合成的 `into_parent` 以及 `AnyError` 方法。*
* **R2-M3. 多个诊断码名称或未处理错误规则未登记** → *已全部对齐 `next/08` 现行注册名（`E0317_DUPLICATE_NAME`、`E0315_CONSTRUCT_HEAD_NOT_CONSTRUCTIBLE`、`E0513_ORPHAN_IMPL`、`E0337_NON_EXHAUSTIVE_MATCH`），移除不存在的 `E0403` 与 `try` 语法。*
* **R2-M4. 不修改 `ImplDecl` 文法，就无法保证 `impl i64` 报 `E0513`** → *已在 §3.1 与 §5 第 4 项明确区分：名义内建类型固有实现（`impl Vec<i64>`、`impl String`）报语义错误 `E0513_ORPHAN_IMPL`，原语/切片关键字固有实现（`impl i64`、`impl str`）报语法解析错误 `E0105_PARSE_ERROR`。*

### 7.3 Minor（已关闭）

* **R2-m1. `@builtin` 示例不是现行合法属性格式** → *已在 §3.3 改为使用标准 `/// [builtin] ...` 文档注释展示内建元数据，不引入非文法 `@builtin(k = v)` 属性。*
* **R2-m2. 两个实现路径写错** → *已在 §4 修正为 `compiler/src/verify/effect_inferencer.ts` 与 `compiler/runtime/jrt.ts`。*
* **R2-m3. 历史记录中的“全部闭环”措辞过早** → *已将历史记录子标题改为实际复核状态。*

---

## 8. 独立评审记录（第三轮）与 v4 逐项响应

> **评审对象**：P-14 v3 全文，并联核对 P-15 v1、P-03 前半与 P-16 已登记接口。
>
> **评审结论**：**不通过，建议再做一轮定点修订。**（**v4 已逐项完成修订并标注响应位置，待复审确认**）
>
> 第二轮的 `R2-B1`、`R2-M1`～`M4` 与三个 Minor 均已得到实质性响应：64 位错误码公式正确，契约进入真值表，原语与名义内建的固有 `impl` 诊断路径已区分，展示蓝图也不再使用非标属性。双路生成方向仍可保留。但 v3 新增了一个会直接破坏所有权语义的登记错误，同时真值表的成熟度、结构所有权与跨提案接口尚未闭合。本节为新评审意见，不代表拍板结论。

### 8.1 第二轮问题复核

- **R2-B1：已关闭。** 高 32 位哈希 `builtin.<ErrorName>`、低 32 位哈希变体名，与 `core/04 §1.1` 一致。
- **R2-M1：主体已关闭。** 已明确移除 `surface/03` 重复签名表，并将 `requires` / `ensures` 纳入真值表；仅剩表号与机器生成 schema 问题，见 R3-M3、R3-m1。
- **R2-M2：就第二轮列出的遗漏已关闭。** `wrapping_*`、`checked_*`、动态字面量池与错误合成方法已补齐；本批次新增 API 的归表义务见 R3-M4。
- **R2-M3、R2-M4：已关闭。** 诊断全名和 `impl i64` / `impl String` 的分阶段处理已与现行文法一致。
- **R2-m1～m3：已关闭。** 注释格式、实现路径与历史记录措辞均已修正。

### 8.2 Blocker（已关闭）

- **R3-B1. `AnyError` 被错误登记为 `TrivialCopy`，会导致节点错误被按位复制并双重析构。** §3.2 表 1 将 `AnyError` 的所有权分类写成 `TrivialCopy`，但 `core/04 §2.3` 明确规定：可能承载 `parent` / 字符串节点的具名错误与 `AnyError` 均为 `UniqueMove`；`compiler/src/verify/predicates.ts` 的 `needsDrop` 也将 `AnyError` 判为真。若生成器把该行送入 `predicates.ts` 或复制/析构逻辑，就会直接违反 L0。应改为 `UniqueMove ∧ NeedsDrop`，并补“含 `parent` 的 `AnyError` 拷贝被拒绝、`own` 移交后只析构一次”的正反例，不能只改展示蓝图。
  * **v4 响应**：已在 §0.2 第 1 条、§3.2 表 1 `AnyError` 行将所有权分类修正为 **`UniqueMove ∧ NeedsDrop`**（同时明确 `heap T`、`Vec<T>`、`SlotBuf<T>` 为 `UniqueMove ∧ NeedsDrop`，`String` 为 `SharedValue ∧ NeedsDrop`），并在 §5 第 8 项新增 `AnyError` 拷贝拒绝（`E0211_IMPLICIT_MOVE_FORBIDDEN`）与 `own` 移交单次析构验收项。

### 8.3 Major（已关闭，其中 R3-M1 的 `Ord` 成熟度与诊断码见 §9 R4-M1/M2）

- **R3-M1. `Range<T>` / `RangeInclusive<T>` 的所有权不能恒为 `TrivialCopy`。** 表 1 同时给出布局 `{ start: T, end: T }` 和固定的 `TrivialCopy`，因此 `Range<String>`、`Range<heap Node>` 会得到错误的复制与析构语义。应与其他复合类型一致改为 `Structural(T)`，递归推导 `TrivialCopy` / `SharedValue` / `UniqueMove` / `NeedsDrop`；若首版只支持平凡有序端点，则必须显式写 `T: TrivialCopy + Ord` 并在构造入口检查，而不能依赖表中的错误默认分类。
  * **v4/v5 响应**：已在 §0.2 第 2 条、§3.2 表 1 将 `Range<T>` 与 `RangeInclusive<T>` 的所有权分类修正为 **`Structural(T)`**（递归推导四类所有权与 `NeedsDrop`），将泛化 `T: Ord` 构造入口约束标注为 `vnext (随 S1.5 升现行)`、违例诊断修正为 `E0515_TRAIT_BOUND_UNSATISFIED`，并在 §5 第 9 项补入 `Range<String>` 引用计数平衡与非 `Ord` 端点拒绝测试。
- **R3-M2. “阶段 1 全量表”混入未拍板和阶段 2 条目，且方法行没有成熟度字段。** 表 1 将依赖候选 `next/01`、仍在评审的 P-03/P-15 的 `Eq` / `Ord` / `Hash` 标为 `现行`；表 4 又纳入 P-16 的 `typename` / `typeinfo` / `TypeInfo` 方法，而 P-16 的建议阶段是阶段 2。当前结构无法让 `builtin-sync` 判断哪些条目应在阶段 1 生成。应为类型、常量、关联函数和方法统一增加 `状态 / 实施阶段 / 依赖提案`，生成器按阶段过滤；未拍板条目标为候选，不得借真值表登记提前升现行。
  * **v4 响应**：已在 §3.2 表 1、表 2、表 3、表 4 全部增加 `状态` 与 `实施阶段 / 依赖提案` 列，将依赖 `P-03`/`P-15` 的条目标为 `vnext (随 S1.5 升现行)`，并将属于阶段 2 `P-16` 的 `typename` / `typeinfo` / `TypeInfo` 从阶段 1 表 4 中移出至文末“阶段 2 扩展预告”。
- **R3-M3. 真值表尚不是确定性的机器生成 schema。** 多行把不同方法压缩成 `a / b / c`，但参数、返回类型和契约并不总能一一展开，例如 `Range.is_empty / contains`、错误合成方法组、五个类型查询共用一个 `ensures result > 0`。后者对 `typename`（返回 `literal`）和 `typeinfo`（返回 `TypeInfo`）甚至不是良构布尔表达式，对 `typeid` 也没有规范依据。建议采用“一行一方法”或正式定义展开 DSL、分组字段映射与契约继承规则；每个查询单独写良构约束，避免解析器靠自然语言猜测。
  * **v4 响应**：已在 §3.2 表 4 顶部定义齐次标量族展开规则，并将 `Range.is_empty` 与 `Range.contains`、具名 `error` 的 7 个合成方法、`AnyError` 的 3 个方法、`sizeof<T>()`、`alignof<T>()`、`typeid<T>()` 全部拆分为独立单方法行（仅 `sizeof`/`alignof` 携带 `ensures result > 0`，`typeid` 契约为 `—` 且良构约束写明 `¬IsView(T)` 报 `E0340`）。
- **R3-M4. 与本批次及后续提案的接口仍未归一。** P-03 新增的 `total_cmp`、`to_bits`、定宽字节序转换未进入所谓“全量”方法表；P-14 的反射查询写 `key: str`，P-16 §3.2 写 `key: literal`，P-14 还额外列出 P-16 未定义的 `get_meta_i64` / `get_meta_bool`。应在合入批次中指定各 API 的唯一提出提案，再由 P-14 机械引用/收录，删除超前或重复定义；阶段 1 不应被未评审的 P-16 接口反向锁定。
  * **v4 响应**：已在 §3.2 表 4 完整收录 `P-03` 定义的 `total_cmp`、`to_bits`、`from_bits`、`to_le_bytes`、`to_be_bytes`、`from_le_bytes`、`from_be_bytes`、`swap_bytes`（标注 `依赖提案 = P-03`），修正 `Ord.cmp` 说明与 `P-03 §2.2` 一致，并移除了阶段 2 `P-16` 的超前反射方法行。
- **R3-M5. 验收矩阵没有覆盖本次新增的所有权与成熟度风险。** §5 应至少增加：`AnyError` 节点链不得复制、`Range<String>` retain / release 对称、非法 Range 元素在定义或实例化点被拒、阶段 2/未拍板条目不进入阶段 1 两份生成物，以及同一份真值表在单文件与多模块模式下产生相同谓词答案。现有检查主要验证名称、签名和错误码，无法发现 R3-B1/R3-M1 这类语义回归。
  * **v4 响应**：已在 §5 新增第 8、9、10 项门禁测试，覆盖上述全部 5 类语义回归场景。

### 8.4 Minor（已关闭）

- **R3-m1. 修订摘要和历史复核中的表号已过期。** §0.1、§6、§7 多处仍称“表 3 方法表 / 契约列”，v3 正文实际为表 4；应统一修正，避免后续生成器和评审继续引用错表。
  * **v4 响应**：已统一修正 §0.3、§6、§7 中的方法表编号为“表 4”。
- **R3-m2. §2 的“编译期双零额外开销”属于未实测的性能断言。** 不解析展示蓝图确实避免一类开销，但 Markdown 真值表解析、双产物一致性校验和更大的内建表仍有构建成本。建议改为“运行期不新增语义开销；编译期开销待实测”，符合 L2 纪律。
  * **v4 响应**：已在 §2 C 维度修正为“运行期不新增语义开销；编译期开销待实测”。

---

## 9. 独立评审记录（第四轮）与 v5 逐项响应

> **评审对象**：P-14 v4。
>
> **评审结论**：**不通过，剩余 2 个 Major、2 个 Minor，建议定点修订后复审。**（**v5 已逐项完成修订并标注响应位置，待复审确认**）
>
> v4 已修复 `AnyError` 所有权这一 L0 阻断项；真值表阶段列、机器生成 Schema、P-16 阶段拆分和跨提案 API 收录也已基本闭合。以下为复审意见，不代表拍板结论。

### 9.1 第三轮问题复核

- **R3-B1：已关闭。** `AnyError` 已改为 `UniqueMove ∧ NeedsDrop`，并补充单次析构验收。
- **R3-M1：所有权部分已关闭。** `Range<T>` / `RangeInclusive<T>` 已改为 `Structural(T)`；新增 `Ord` 约束带来的成熟度与诊断问题见 R4-M1、R4-M2。
- **R3-M2～M5、R3-m1～m2：主体已关闭。** 阶段过滤、独立方法行、P-03/P-15 API 归表、验收扩充、表号与 L2 措辞均已落实。

### 9.2 Major（v5 已响应 / 待复审确认）

- **R4-M1. Range 条目的成熟度仍自相矛盾。** §3.2 表 1 将 `Range<T>` / `RangeInclusive<T>` 标为“现行 / 阶段 1 MVP”，但其构造入口新增 `T: Ord`，依赖尚未升现行的 P-03 与 `Ord` 契约。应把“结构所有权修复”与“新增 Ord 构造约束”分开标阶段，或让该条目随本批次统一标为 vnext；不能在依赖仍为候选时保留 MVP 现行标记。
  * **v5 响应**：已在 §0.1 第 1 条、§3.2 表 1 与表 4 中将 `Range<T>` / `RangeInclusive<T>` 的“标量区间与 `Structural(T)` 结构所有权修复”（`现行 / 阶段 1 MVP`）与“泛型 `T: Ord` 构造入口约束及泛型方法边界”（`vnext (随 S1.5 升现行) / 阶段 1 末 (S1.5, P-03)`）分开标明成熟度。
- **R4-M2. 区间端点约束失败误用 `E0512`。** 该码现行全名为 `E0512_DYN_ERASURE_WITHOUT_IMPL`，专指具体类型擦除为 `dyn Trait` / `heap dyn Trait` 时缺少实现，不能表示 `T: Ord` 或其他泛型约束不满足。应与 P-03 同批登记通用 trait 约束不满足诊断，并同步 `next/08` 与语料。
  * **v5 响应**：已在 §0.1 第 2 条、§3.2 表 1/表 4、§4 触点表及 §5 第 9 项停止使用 `E0512`，与 `P-03` 同批在 `next/08` 新增通用 Trait 约束不满足诊断码 **`E0515_TRAIT_BOUND_UNSATISFIED`**。

### 9.3 Minor（v5 已响应 / 待复审确认）

- **R4-m1. 新增验收使用未登记的诊断全名。** §5 第 8 项的 `E0211_MOVE_REQUIRED`、`E0201_USE_AFTER_MOVE` 应分别改为现行 `E0211_IMPLICIT_MOVE_FORBIDDEN`、`E0201_USE_AFTER_OWN`。
  * **v5 响应**：已在 §0.2、§5 第 8 项与 §8.2 将两处诊断全名修正为 `E0211_IMPLICIT_MOVE_FORBIDDEN` 与 `E0201_USE_AFTER_OWN`。
- **R4-m2. 版本摘要编号重复。** v3 摘要与 v2 摘要均编号为 `§0.2`，应调整后续编号，保持修订链可引用。
  * **v5 响应**：已在 §0 将各轮修订摘要重新编号为 `§0.1`（v5）、`§0.2`（v4）、`§0.3`（v3）、`§0.4`（v2）。
