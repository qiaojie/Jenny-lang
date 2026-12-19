# 第 17 章：内建类型、错误与方法汇总登记表（Builtins Registry）

> **短代号**：`R17` ｜ **所属篇**：第四篇 · 机读真值源与注册表 ｜ **成熟度**：现行（适用版本：`v0.2`，单一真值源汇总）
> **定位**：语言第 0 层内建（`builtin`）全部类型、构造器、标记特征、具名错误、原语关联常量与内建方法的汇总登记表；手改真值源位于 [`library/builtin/*.jni`](../../../../library/builtin/)。
> **引用纪律**：本章起止标记内的四张汇总表由同步工具自动回填，严禁手改表格行；各内建类型的语义表面阐释见 `R05 §7`，标量与构造规则见 `R02`，语法真值见 [`R14`](./14_grammar_reference.md)，诊断码见 [`R15`](./15_diagnostics_registry.md)，属性见 [`R16`](./16_attributes_registry.md)。
> **机器校验**：`cd compiler && node src/jenny.ts builtin-sync / builtin-check`（从 `library/builtin/{marker,scalars,string,vec,slots,domains,arena}.jni` 生成 `compiler/src/sema/builtins.gen.ts`、`builtins_ast.gen.ts` 并回填本章四组起止标记内的表格）

---

## 0. 定位与登记纪律

1. **第四单一真值源**：[`library/builtin/{marker,scalars,string,vec,slots,domains,arena}.jni`](../../../../library/builtin/) 是 Jenny **第 0 层语言内建层（`builtin`）** 全部类型、构造器、平台字长透明别名（`isize` / `usize`）、标量类型集别名（`SignedInt`..`Numeric`）、标记特征、具名错误、原语关联常量与内建方法的**唯一手改真值源**（`void`、`never` 与匿名元组 `(T1, T2, ...)` 无独立用户 `StructDecl`，由同步器固定登记）。本章各节起止标记内的表格由 `builtin-sync` 自动回填，**严禁手改表格行**；标记之外的散文段落（卷首引言、§0 管线规则、§2 复合错误码公式、§3 标量常量与 `std.math` 分工等）由规范作者直接维护。
2. **单源双出，零重复维护**：
   * **唯一手改源**：`library/builtin/{marker,scalars,string,vec,slots,domains,arena}.jni`，携带受控封闭 `@builtin(...)` 元数据属性与合法 `pub const` 初值 `= Expr`；
   * **产物 1（编译器检验规则表与冻结 AST）**：`compiler/src/sema/builtins.gen.ts` 与 `compiler/src/sema/builtins_ast.gen.ts`，供 `resolver`、`predicates`、`verify/borrow_cfg/types`、`decl_check`、`ownership_checker`、`handle_builtins` 与后端直接读取；
   * **产物 2（本章自动回填汇总表）**：本章四组起止标记内的四张汇总表；
   * **门禁校验**：`node src/jenny.ts builtin-check` 对 `library/builtin/*.jni` 中所有代码块执行 `rd_parser.ts`（`allowBuiltinAttr: true`）零语法错误验证与 `@builtin` 封闭 Schema 校验、`FaultCode` 与 [`R15 §4`](./15_diagnostics_registry.md) `PANIC_LEVELS` 的 1:1 对账、可变容器 `drops` 完备性校验，并校验生成物与本章表格字节级一致。严禁手改任一生成物。
3. **两层边界铁律（`builtin` vs `std`）**：
   * `builtin` 层符号在所有 `.jn` / `.jni` 编译单元（含无 `Tapestry.toml` 的单文件模式与多模块包模式）中**无条件全局可见**，无需 `import`，内部属主标识为保留串 `"<builtin>"`；用户代码严禁使用 `@builtin(...)` 属性（违者报 **`E0112_UNKNOWN_ATTRIBUTE`**）；
   * 用户顶层声明与全局预置的 `builtin` 类型、类型别名、特征或内建错误重名时，报 **`E0317_DUPLICATE_NAME`**；
   * 用户包对名义内建类型（`Vec`、`String`、`SlotBuf`、`SlotPut`、`Range`、`RangeInclusive`、`Ordering`、`FaultCode`、`AnyError`、`BoundsError`、`CastError`、`StrError`、`ArenaError`、`HandleError`、`BumpArena`）编写固有 `impl`、或手动 `impl` 自动标记特征（`NonView`、`Boxable`、`ArenaStorable`、`TrivialCopy`、`SharedValue`、`UniqueMove`、`Send`、`Sync`）时，报 **`E0513_ORPHAN_IMPL`**；对关键字原语或切片（`i64`、`str`、`[]T`）编写固有 `impl` 在语法层报 **`E0105_PARSE_ERROR`**；
   * 用户包**允许**为任何内建类型（含名义类型、标量、切片）实现本包自定义的 `trait`（2 参 `@operator("==")` 除外，报 `E0513`，见 [`R03 §1.2`](./03_traits_and_generics.md)；如 `impl MyTrait for Vec<i64>`、`impl MyTrait for i64`；构造目标 `[2]i32`、`[]i32`、`(i32, i32)` 等按 `R03 §1.5` 判定良构与实例适用性）。
4. **机器生成 Schema 与阶段过滤规则**：
   * 阶段与文档溯源信息由 `.jni` 声明上的 `@builtin(..., stage = "mvp" | "vnext", since = "...", spec = "...")` 给出（`stage` 缺省 `"mvp"`）；
   * **`drops` 析构责任标注**（核心规则见 `R04 §5` 的 `DropEff`）：元素可能 `NeedsDrop` 的内建容器（`Vec<T>`、`SlotBuf<T>`、`Nullable<T>`）的每个 `mut self` 方法必须在 `.jni` 上标注 `@builtin(method_meta, drops = "T" | "none")`，`builtin-sync` 回填表 4 时自动渲染为 `drops(T)` / `drops(—)`，漏写由 `builtin-check` 拒绝；该标记不进入生成物的 `requires` / `ensures` 契约；
   * `isize` 与 `usize` 作为 `@builtin(target_alias)` 平台字长透明类型别名，由 `builtin-sync` 自动从 `i64` / `u64` 继承全部常量与非定宽字节序方法；
   * **`const` 编译期求值资格标注（`R19 §3`）**：`library/builtin/scalars.jni` 中标注为 `pub const fn` 的纯确定性标量/数组/切片/区间原语，由 `builtin-sync` 在表 4 `形态` 列自动渲染为 `` `const` `` 并在 `builtins.gen.ts` 写出 `isConst: true`（`ConstEval` 与纯度检查共用此单一真值源）；`Eq`/`Ord`/`Hash`/`Default`/`Clone` 位于 `impl Trait` 中不标 `const`（`const fn` 内比较大小请直接使用运算符）。
5. **内建结构体布局字段的可见性约定（`R05 §1.1`）**：`library/builtin/*.jni` 中内建结构体声明里**无修饰符的字段**（如 `Vec<T>` 的 `ptr` / `len` / `cap`、`String` 的布局字段等）表示模块/内建私有的布局描述字段，与用户结构体默认私有口径一致（用户侧访问这些内建不透明结构体的布局字段按 `E0339_UNKNOWN_MEMBER_OR_METHOD` 报告）；仅有明确标注 `pub` 的字段（如 `Range<T>` / `RangeInclusive<T>` 的 `pub start` / `pub end`）对用户公开。`@builtin` 内建蓝图项豁免 `.jni` 顶层无修饰符限制（`E0118_PRIVATE_ITEM_IN_BLUEPRINT`）。

---

## 1. 表 1：内建类型、契约与类型构造器登记表 (`BUILTIN_TYPES`)

<!-- BUILTIN_TYPES_START -->
| 名称 | 状态 | 实施阶段 / 依赖提案 | 蓝图文件 | 内建类别 (`kind`) | 所有权分类 (`ownership`) | 布局概要 (`layout`) | 编译器内建约束 | 定义处 |
| :--- | :---: | :---: | :--- | :--- | :--- | :--- | :--- | :--- |
| `void`, `never` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `keyword_primitive` | `TrivialCopy` | `0B (保留字原语)` | 全局保留字单元/底类型（不生成 `StructDecl`）；禁止 `sizeof`/`alignof`/`typeid`（`E0340`）与 `T { v }` 构造（`E0315`） | `R02 §1` |
| `NonView` | `现行` | 阶段 1 (MVP / `P-33`) | `marker.jni` | `marker_trait` | `—` | `—` | 非视图（`¬IsView`）自动标记，容器元素（`Vec`/`SlotBuf`/`SlotPut`）要求它；编译器自动结构归纳，用户手写 `impl` 报 `E0513_ORPHAN_IMPL`，作 `dyn` 报 `E0343` | `R02 §9`, `R03 §1.1`, `R03 §4.1` |
| `Boxable` | `现行` | 阶段 1 (MVP / `P-33`) | `marker.jni` | `marker_trait` | `—` | `—` | 可直接作引用构造器内层（`¬IsView ∧ ¬IsRefCtor ∧ ¬IsNullable`，超特征 `: NonView`）；编译器自动结构归纳，用户手写 `impl` 报 `E0513_ORPHAN_IMPL`，作 `dyn` 报 `E0343` | `R02 §9`, `R02 §8.2`, `R03 §1.1` |
| `ArenaStorable` | `现行` | 阶段 2 (`S2.3-1a` / `P-33 §9`) | `marker.jni` | `marker_trait` | `—` | `—` | 可存入 Arena 的自动标记（超特征 `: TrivialCopy`，经闭包自动蕴含 `TrivialCopy` 与 `NonView`；`P-33 §9`，2026-11-23 拍板，`S2.3-1a` 落地）；编译器自动结构归纳，用户手写 `impl` 报 `E0513_ORPHAN_IMPL`，作 `dyn` 报 `E0343` | `R11 §6.2`, `R03 §1.1`, `R03 §4.1` |
| `TrivialCopy` | `现行` | 阶段 1 (MVP / `P-17`) | `marker.jni` | `marker_trait` | `—` | `—` | 编译器自动结构归纳（超特征 `: NonView`，`G-32`）；用户手写 `impl` 报 `E0513_ORPHAN_IMPL` | `R02 §9`, `R03 §1.1`, `R03 §4.1` |
| `SharedValue` | `现行` | 阶段 1 (MVP / `P-17`) | `marker.jni` | `marker_trait` | `—` | `—` | 编译器自动结构归纳（超特征 `: NonView`）；用户手写 `impl` 报 `E0513_ORPHAN_IMPL` | `R02 §9`, `R03 §1.1`, `R03 §4.1` |
| `UniqueMove` | `现行` | 阶段 1 (MVP / `P-17`) | `marker.jni` | `marker_trait` | `—` | `—` | 编译器自动结构归纳；用户手写 `impl` 报 `E0513_ORPHAN_IMPL` | `R02 §9`, `R03 §1.1`, `R03 §4.1` |
| `Send` | `现行` | 阶段 1 (MVP / `P-17`) | `marker.jni` | `marker_trait` | `—` | `—` | 编译器自动结构归纳（超特征 `: NonView`）；用户手写 `impl` 报 `E0513_ORPHAN_IMPL` | `R02 §9`, `R03 §1.1`, `R03 §4.1` |
| `Sync` | `现行` | 阶段 1 (MVP / `P-17`) | `marker.jni` | `marker_trait` | `—` | `—` | 编译器自动结构归纳（超特征 `: NonView`）；用户手写 `impl` 报 `E0513_ORPHAN_IMPL` | `R02 §9`, `R03 §1.1`, `R03 §4.1` |
| `FfiSafe` | `现行` | 阶段 1 (`FFI-1` / `P-02`) | `marker.jni` | `marker_trait` | `—` | `—` | 全位模式合法的 C ABI 互操作自动标记（超特征 `: TrivialCopy`，排除 `bool`/`char`/`enum`/`Phantom<T>`，覆盖 12 数值标量+`isize`/`usize`、`raw`/`raw(mut)`/`raw?`/`raw(mut)?`（内层 `FfiSafe ∨ void`）、`[N]U`）；编译器自动结构归纳，用户手写 `impl` 报 `E0513_ORPHAN_IMPL`，作 `dyn` 报 `E0343` | `R03 §1.1`, `R03 §4.1`, `C02 Part B` |
| `Phantom<T>` | `现行` | 阶段 1 (`FFI-1` / `P-39`) | `marker.jni` | `builtin_struct` | `Structural(T)` | `fields` | 零尺寸静态类型标记（`sizeof == 0`、`alignof == 1`，`T: NonView`）；全谓词透明穿透 `T`（`IsView = false`、`FfiSafe = false`，`TreeOnly`/`DomainBound`/`MayContainStrongGc`/`NeedsDrop`/`ArenaStorable`/`Send`/`Sync`/`DropEff` 均按 `T` 判定）；提供 `Eq`/`Hash`（空结构体自动合成）与条件 `Clone`（`T: Clone`），不提供 `Default`；禁止用户固有 `impl`（`E0513`） | `R02 §9`, `R03 §4.1`, `R06 §3` |
| `Ordering` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`/`P-15`) | `marker.jni` | `builtin_enum` | `TrivialCopy` | `enum (1B)` | 内建比较结果枚举 `Less` / `Equal` / `Greater`（禁止用户固有 `impl` `E0513`） | `R02 §9`, `R03 §1.2` |
| `FaultCode` | `现行` | 阶段 1 末 (`P-17`) | `marker.jni` | `builtin_enum` | `TrivialCopy` | `enum (1B)` | 内建运行期故障码枚举（与 `R15 §4` 19 个非退役故障名 1:1 对应；禁止用户固有 `impl` `E0513`；`P-35`，2026-11-24 拍板，`S2.3-1d` 恢复 `ArenaStaleAccess`；2026-11-26 `G-37` 并入 `BadLength`；2026-11-27 `S2.4-0` / `P-04 Q5` 增 `GcCycleLeakDetected`；2026-12-04 `P-38` Q16 / `P38-2` 增 `ExclusiveViolation`；2026-12-11 `FFI-1` / `P-02` 增 `FfiBoundaryFault`；2026-12-15 `P-06 v2.2` `P06-2` 增 `FormatErrorInMemory`） | `R04 §6.5`, `R15 §4` |
| `Eq` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`/`P-15`/`P-17`) | `marker.jni` | `builtin_trait` | `—` | `—` | 基础相等/全序/哈希/默认值/显式克隆契约（合成与覆写规则见 `R03 §1.2`） | `R02 §9`, `R03 §1.2` |
| `Ord` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`/`P-15`/`P-17`) | `marker.jni` | `builtin_trait` | `—` | `—` | 基础相等/全序/哈希/默认值/显式克隆契约（合成与覆写规则见 `R03 §1.2`） | `R02 §9`, `R03 §1.2` |
| `Hash` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`/`P-15`/`P-17`) | `marker.jni` | `builtin_trait` | `—` | `—` | 基础相等/全序/哈希/默认值/显式克隆契约（合成与覆写规则见 `R03 §1.2`） | `R02 §9`, `R03 §1.2` |
| `Default` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`/`P-15`/`P-17`) | `marker.jni` | `builtin_trait` | `—` | `—` | 基础相等/全序/哈希/默认值/显式克隆契约（合成与覆写规则见 `R03 §1.2`） | `R02 §9`, `R03 §1.2` |
| `Clone` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`/`P-15`/`P-17`) | `marker.jni` | `builtin_trait` | `—` | `—` | 基础相等/全序/哈希/默认值/显式克隆契约（合成与覆写规则见 `R03 §1.2`） | `R02 §9`, `R03 §1.2` |
| `FmtError` | `现行` | 阶段 1 (`P-06` `P06-2`) | `marker.jni` | `builtin_error` | `TrivialCopy` | `Tier-1 无载荷错误 (16B)` | 内建格式化汇聚错误（`CapacityExceeded` / `SinkFailed`，无 `parent` 与堆载荷，故为 `TrivialCopy`）；禁止用户固有 `impl`（`E0513`） | `R03 §1.2`, `R04 §2.3` |
| `FmtWrite` | `现行` | 阶段 1 (`P-06` `P06-2`) | `marker.jni` | `builtin_trait` | `—` | `—` | 流式 UTF-8 格式化输出汇聚特征（`write_str` + `@builtin(builtin_default)` `write_char`） | `R03 §1.2` |
| `Display` | `现行` | 阶段 1 (`P-06` `P06-2`) | `marker.jni` | `builtin_trait` | `—` | `—` | 面向业务/协议文本的显式格式化特征（`fmt_display` + `@builtin(builtin_default)` `to_string`；不对用户名义类型自动合成） | `R03 §1.2` |
| `Debug` | `现行` | 阶段 1 (`P-06` `P06-2`) | `marker.jni` | `builtin_trait` | `—` | `—` | 结构化自省调试特征（`fmt_debug`；对用户 `struct` 余归纳 `pub`-only 自动合成、隐藏非 `pub` 字段追加 `, ..`，非公开 `enum` 隐藏载荷） | `R03 §1.2` |
| `BoundsError` | `现行` | 阶段 1 (MVP) | `marker.jni` | `builtin_error` | `TrivialCopy` | `Tier-1 无载荷错误 (16B)` | 内建具名错误（无 `parent` 与堆载荷，故为 `TrivialCopy`）；禁止用户固有 `impl`（`E0513`） | `R02 §2` |
| `CastError` | `现行` | 阶段 1 (MVP) | `marker.jni` | `builtin_error` | `TrivialCopy` | `Tier-1 无载荷错误 (16B)` | 内建具名错误（无 `parent` 与堆载荷，故为 `TrivialCopy`）；禁止用户固有 `impl`（`E0513`） | `R02 §1.3` |
| `AnyError` | `现行` | 阶段 1 (MVP) | `marker.jni` | `error_root` | `UniqueMove ∧ NeedsDrop` | `fields: { code: u64, payload: i64 } (16B)` | 万用错误擦除根类型（可能持有 `parent` 链或堆载荷，依 `R04 §2.3` 严禁按位拷贝，移交须 `own`）；禁止具名构造（`E0315`）与用户固有 `impl`（`E0513`） | `R04 §1`, `R04 §2.3` |
| `ErrorValue` | `现行` | 阶段 1 末 (`P-17`) | `marker.jni` | `error_base` | `—` | `—` | 内部非公开具名错误合成方法基类特征（非 `pub`，自动挂载于全体 `error` 与含 `parent` 的 `error`） | `R04 §1.1` |
| `ChainedError` | `现行` | 阶段 1 末 (`P-17`) | `marker.jni` | `error_base` | `—` | `—` | 内部非公开具名错误合成方法基类特征（非 `pub`，自动挂载于全体 `error` 与含 `parent` 的 `error`） | `R04 §1.1` |
| `T ! E`, `Result<T, E>` | `现行` | 阶段 1 (MVP) | `marker.jni` | `type_ctor` | `Structural(T, E)` | `result(T, E)` | 错误结果构造器（内部关联非公开 `enum Result<T, E> { ok(T), err(E) }`；禁止写 `Result<T, E>`，报 `E0107`） | `R04 §1`, `R02 §9` |
| `dyn Trait`, `DynObject<Trait>` | `现行` | 阶段 1 末 (`P-15` / `P-17`) | `marker.jni` | `type_ctor` | `View` | `fields: { data: raw u8, vtable: raw u8 } (2P)` | 特征擦除胖指针（内部关联非公开 `DynObject<Trait>`；裸 `dyn Trait` 调 `sizeof` 报 `E0340`，`heap dyn` / `gc dyn` 为 `2P`） | `R03 §2.1` |
| `isize` | `现行` | 阶段 1 (MVP / `P-17`) | `scalars.jni` | `target_alias` | `TrivialCopy` | `target_32 = i32, target_64 = i64` | 平台字长条件透明类型别名（`@builtin(target_alias)`），自动继承目标定宽整数全部常量、方法与 Trait | `R02 §1`, `R01 §1.1` |
| `usize` | `现行` | 阶段 1 (MVP / `P-17`) | `scalars.jni` | `target_alias` | `TrivialCopy` | `target_32 = u32, target_64 = u64` | 平台字长条件透明类型别名（`@builtin(target_alias)`），自动继承目标定宽整数全部常量、方法与 Trait | `R02 §1`, `R01 §1.1` |
| `SignedInt` | `现行` | 阶段 1 末 (`P-17`) | `scalars.jni` | `type_set` | `—` | `—` | 内建标量类型集别名（`@builtin(type_set)`），仅限泛型约束 `<T: ...>` 或 `type` 右侧使用，用于值类型位置报 `E0343` | `R14 附录 A`, `R03 §1.1` |
| `UnsignedInt` | `现行` | 阶段 1 末 (`P-17`) | `scalars.jni` | `type_set` | `—` | `—` | 内建标量类型集别名（`@builtin(type_set)`），仅限泛型约束 `<T: ...>` 或 `type` 右侧使用，用于值类型位置报 `E0343` | `R14 附录 A`, `R03 §1.1` |
| `Int` | `现行` | 阶段 1 末 (`P-17`) | `scalars.jni` | `type_set` | `—` | `—` | 内建标量类型集别名（`@builtin(type_set)`），仅限泛型约束 `<T: ...>` 或 `type` 右侧使用，用于值类型位置报 `E0343` | `R14 附录 A`, `R03 §1.1` |
| `Float` | `现行` | 阶段 1 末 (`P-17`) | `scalars.jni` | `type_set` | `—` | `—` | 内建标量类型集别名（`@builtin(type_set)`），仅限泛型约束 `<T: ...>` 或 `type` 右侧使用，用于值类型位置报 `E0343` | `R14 附录 A`, `R03 §1.1` |
| `Numeric` | `现行` | 阶段 1 末 (`P-17`) | `scalars.jni` | `type_set` | `—` | `—` | 内建标量类型集别名（`@builtin(type_set)`），仅限泛型约束 `<T: ...>` 或 `type` 右侧使用，用于值类型位置报 `E0343` | `R14 附录 A`, `R03 §1.1` |
| `i8` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `scalar` | `TrivialCopy` | `scalar(1)` | 12 个定宽标量原语；允许 `T { v }` 无损拓宽构造；禁止用户固有 `impl`（解析期 `E0105`） | `R02 §1` |
| `i16` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `scalar` | `TrivialCopy` | `scalar(2)` | 12 个定宽标量原语；允许 `T { v }` 无损拓宽构造；禁止用户固有 `impl`（解析期 `E0105`） | `R02 §1` |
| `i32` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `scalar` | `TrivialCopy` | `scalar(4)` | 12 个定宽标量原语；允许 `T { v }` 无损拓宽构造；禁止用户固有 `impl`（解析期 `E0105`） | `R02 §1` |
| `i64` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `scalar` | `TrivialCopy` | `scalar(8)` | 12 个定宽标量原语；允许 `T { v }` 无损拓宽构造；禁止用户固有 `impl`（解析期 `E0105`） | `R02 §1` |
| `u8` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `scalar` | `TrivialCopy` | `scalar(1)` | 12 个定宽标量原语；允许 `T { v }` 无损拓宽构造；禁止用户固有 `impl`（解析期 `E0105`） | `R02 §1` |
| `u16` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `scalar` | `TrivialCopy` | `scalar(2)` | 12 个定宽标量原语；允许 `T { v }` 无损拓宽构造；禁止用户固有 `impl`（解析期 `E0105`） | `R02 §1` |
| `u32` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `scalar` | `TrivialCopy` | `scalar(4)` | 12 个定宽标量原语；允许 `T { v }` 无损拓宽构造；禁止用户固有 `impl`（解析期 `E0105`） | `R02 §1` |
| `u64` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `scalar` | `TrivialCopy` | `scalar(8)` | 12 个定宽标量原语；允许 `T { v }` 无损拓宽构造；禁止用户固有 `impl`（解析期 `E0105`） | `R02 §1` |
| `f32` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `scalar` | `TrivialCopy` | `scalar(4)` | 12 个定宽标量原语；允许 `T { v }` 无损拓宽构造；禁止用户固有 `impl`（解析期 `E0105`） | `R02 §1` |
| `f64` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `scalar` | `TrivialCopy` | `scalar(8)` | 12 个定宽标量原语；允许 `T { v }` 无损拓宽构造；禁止用户固有 `impl`（解析期 `E0105`） | `R02 §1` |
| `bool` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `scalar` | `TrivialCopy` | `scalar(1)` | 12 个定宽标量原语；允许 `T { v }` 无损拓宽构造；禁止用户固有 `impl`（解析期 `E0105`） | `R02 §1` |
| `char` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `scalar` | `TrivialCopy` | `scalar(4)` | 12 个定宽标量原语；允许 `T { v }` 无损拓宽构造；禁止用户固有 `impl`（解析期 `E0105`） | `R02 §1` |
| `[]T`, `Slice<T>` | `现行` | 阶段 1 (MVP / `P-38`) | `scalars.jni` | `type_ctor` | `View` | `fields: { data: raw T, len_and_tag: usize } (2P)` | 恒只读共享借用切片视图（`IsView = true`，写元素报 `E0106`，内部关联非公开 `Slice<T>`）；禁止 `T { v }` 构造（`E0315`）与固有 `impl`（`E0105`） | `R02 §2`, `R09` |
| `mut []T`, `MutSlice<T>` | `现行` | 阶段 1 (`P-38`) | `scalars.jni` | `type_ctor` | `View` | `fields: { data: raw(mut) T, len_and_tag: usize } (2P)` | 独占可变借用切片视图（`IsView = true ∧ IsExclusiveView = true`，`mut []T ⪯ []T`，内部关联非公开 `MutSlice<T>`）；禁作泛型实参（`E0515`）及 `struct`/`enum`/`[N]T` 字段（`E0203`）；禁止 `T { v }` 构造（`E0315`）与固有 `impl`（`E0105`） | `R02 §2`, `R09` |
| `[N]T`, `Array<T, const N: isize>` | `现行` | 阶段 1 (MVP / `P-17`) | `scalars.jni` | `type_ctor` | `Structural(T)` | `array(T, N)` | 定长栈数组（内部关联非公开 `Array<T, const N: isize>`，要求编译期常量 `N >= 0` `E0344`）；允许 `[N]T { e1..eN }` 或 `[N]T { fill: v }` 构造 | `R02 §2` |
| `T?`, `Nullable<T>` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `type_ctor` | `Structural(T)` | `nullable(T)` | 可空类型构造器（内部关联非公开 `Nullable<T>`；禁止写 `Option<T>`，报 `E0107`） | `R02 §6`, `R02 §9` |
| `(T0, T1, ...)`, `Tuple<...T>` | `现行` | 阶段 1 (MVP / `P-29`) | `scalars.jni` | `type_ctor` | `Structural(T0, T1, ...)` | `fields: { pub ...p: T } (栈内联积类型)` | 匿名积类型构造器（内部关联非公开 `Tuple<...T>`，分量名 `p0, p1, …`，个数 `>= 2`，无上限；直接引用 `Tuple` 报 `E0339`） | `R02 §7`, `R02 §9` |
| `heap T`, `HeapBox<T>` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `ref_ctor` | `UniqueMove ∧ NeedsDrop` | `fields: { addr: usize } (1P; heap dyn 2P; heap fn 3P)` | 唯一拥有堆盒（内部关联非公开 `HeapBox<T>`），经 `new heap` 创建（`R05 §6`） | `R02 §6`, `R08 §2.2` |
| `Range<T>` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `builtin_struct` | `Structural(T)` | `fields: { pub start: T, pub end: T }` | 区间构造语法 `a..b` 与 `a..=b`；区间构造与 `.is_empty()` / `.contains()` 要求 `T: Ord`；`for` 迭代（`iterate`）要求 `T: Int`（非整数区间迭代报 `E0515_TRAIT_BOUND_UNSATISFIED`）；禁止用户固有 `impl`（`E0513`） | `R02 §9`, `R14 §1.5` |
| `RangeInclusive<T>` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `builtin_struct` | `Structural(T)` | `fields: { pub start: T, pub end: T }` | 区间构造语法 `a..b` 与 `a..=b`；区间构造与 `.is_empty()` / `.contains()` 要求 `T: Ord`；`for` 迭代（`iterate`）要求 `T: Int`（非整数区间迭代报 `E0515_TRAIT_BOUND_UNSATISFIED`）；禁止用户固有 `impl`（`E0513`） | `R02 §9`, `R14 §1.5` |
| `StrError` | `现行` | 阶段 1 (MVP) | `string.jni` | `builtin_error` | `TrivialCopy` | `Tier-1 无载荷错误 (16B)` | 内建具名错误（无 `parent` 与堆载荷，故为 `TrivialCopy`）；禁止用户固有 `impl`（`E0513`） | `R02 §3.2`, `R05 §7.3` |
| `String` | `现行` | 阶段 1 (MVP) | `string.jni` | `opaque_struct` | `SharedValue ∧ NeedsDrop` | `fields: { data: raw u8, len_and_tag: usize } (2P)` | 禁止 `String { ... }` 字面量构造（`E0315`）；禁止用户固有 `impl`（`E0513`） | `R02 §3.2`, `R05 §7.3` |
| `str` | `现行` | 阶段 1 (MVP) | `string.jni` | `view` | `View` | `fields: { data: raw u8, len_and_tag: usize } (2P)` | 借用字符串视图（`IsView = true`）；禁止 `T { v }` 构造（`E0315`）与固有 `impl`（`E0105`） | `R02 §3.3`, `R09` |
| `literal` | `现行` | 阶段 1 (MVP) | `string.jni` | `literal_str` | `TrivialCopy` | `fields: { data: raw u8, len_and_tag: usize } (2P)` | 静态/驻留字面量（`literal <: String` 且 `literal <: str`）；禁止 `T { v }` 构造（`E0315`） | `R02 §3.1` |
| `StringBuf` | `现行` | 阶段 1 (`P-06` `P06-2`) | `string.jni` | `opaque_struct` | `UniqueMove ∧ NeedsDrop` | `fields: { data: raw(mut) u8, len_and_flags: usize, cap: isize } (3P)` | 预置 8B RC 头的可变 UTF-8 字符串构建器（`3P`：`UniqueMove ∧ NeedsDrop ∧ Send ∧ Sync ∧ ¬ArenaStorable`）；禁止 `StringBuf { ... }` 构造（`E0315`）与用户固有 `impl`（`E0513`）；`into_string` 在 `cap > len > 0` 时强制收缩至精确 `8 + byte_len` 字节 | `R02 §3.4`, `R05 §7.3` |
| `Vec<T>` | `现行` | 阶段 1 (MVP) | `vec.jni` | `opaque_struct` | `UniqueMove ∧ NeedsDrop` | `fields: { data: raw(mut) T, len: isize, cap: isize } (3P)` | 禁止 `Vec { ... }` 构造（`E0315`）；禁止用户固有 `impl`（`E0513`）；严禁自动合成 `Eq`/`Ord`/`Hash`（`R03 §1.2`） | `R02 §2`, `R05 §7.1` |
| `SlotPut<T>` | `现行` | 阶段 1 (MVP) | `slots.jni` | `builtin_enum` | `Structural(T)` | `enum` | 内建枚举 `Placed(isize)` / `Full(T)`；禁止用户固有 `impl`（`E0513`） | `R05 §7.2` |
| `SlotBuf<T>` | `现行` | 阶段 1 (MVP) | `slots.jni` | `opaque_struct` | `UniqueMove ∧ NeedsDrop` | `fields: { buf: raw(mut) T, len: isize, cap: isize } (3P)` | 禁止 `SlotBuf { ... }` 构造（`E0315`）；禁止用户固有 `impl`（`E0513`） | `R05 §7.2` |
| `InlineBuf<T, const N: isize>` | `现行` | 阶段 1 (`P-39`) | `slots.jni` | `opaque_struct` | `UniqueMove ∧ NeedsDrop` | `inline_buf` | 内联定容连续缓冲（恒 `UniqueMove ∧ NeedsDrop`、`¬ArenaStorable` `E0327`、`N >= 0` `E0344`、`T: NonView` `E0515`）；禁止 `InlineBuf { ... }` 构造（`E0315`）；禁止用户固有 `impl`（`E0513`）；严禁自动合成 `Eq`/`Ord`/`Hash`（`R03 §1.2`） | `R02 §2`, `R05 §7.5` |
| `handle(own) T`, `OwnedHandle<T>` | `现行` | 阶段 2 (`S2.2`, `P-20`) | `domains.jni` | `ref_ctor` | `UniqueMove ∧ NeedsDrop` | `8B { idx: u32, gen: u32 }` | 唯一所有权主柄，经 `new handle T { ... }` 创建（`new handle(own)` 报 `E0308`）；析构（出作用域、`drop`、覆写、容器移除）时 `gen++` 并销毁 `T`，有存活 guard 时 `Deferred` 延迟析构；可空形式 `handle(own)? T` 复用 `idx = u32::MAX` 空位；不自动脱壳（`E0339`）；`¬TreeOnly`、`¬ArenaStorable`（`E0327`）、`¬Send ∧ ¬Sync`、入 `DomainBound`；不实现 `Eq` / `Ord` / `Hash`；`handle(own) T?` 报 `E0304`；不得作 `impl` 目标（`E0516`） | `R12 §1–§2`, `P-20` |
| `handle T`, `WeakHandle<T>` | `现行` | 阶段 2 (`S2.2`, `P-20`) | `domains.jni` | `ref_ctor` | `TrivialCopy` | `8B { idx: u32, gen: u32 }` | 默认弱柄，经 `owner.weak()` 派生（无隐式退化，`E0345`）；内建 `null`（`idx = u32::MAX`）与 C15 观测规范化；实现 C15 规范化 `Eq`（不实现 `Ord` / `Hash`）；`ArenaStorable`、`¬Send ∧ ¬Sync`、入 `DomainBound`；`handle? T` 报 `E0301`、`handle T?` 报 `E0304`、`drop w` 报 `E0221`；不得作 `impl` 目标（`E0516`） | `R12 §1–§2`, `P-20` |
| `borrow T`, `BorrowGuard<T>` | `现行` | 阶段 2 (`S2.2`) | `domains.jni` | `ref_ctor` | `UniqueMove ∧ NeedsDrop` | `实现定义 (TreeOnly)` | 运行期读 / 写借用守卫（guard），析构时自动解锁表项或根对象借用计数；经 `get()` / `get_mut()` 或 `rcheck` 围栏产生；透明投射成员，`own self` 消费方法报 `E0211`；`borrow? T` / `borrow(mut)? T` 报 `E0304`；`mut g: borrow T` 形参报 `E0106`；`¬ArenaStorable`；不得作 `impl` 目标（`E0516`） | `R12 §4`, `P-20` |
| `borrow(mut) T`, `BorrowMutGuard<T>` | `现行` | 阶段 2 (`S2.2`) | `domains.jni` | `ref_ctor` | `UniqueMove ∧ NeedsDrop` | `实现定义 (TreeOnly)` | 运行期读 / 写借用守卫（guard），析构时自动解锁表项或根对象借用计数；经 `get()` / `get_mut()` 或 `rcheck` 围栏产生；透明投射成员，`own self` 消费方法报 `E0211`；`borrow? T` / `borrow(mut)? T` 报 `E0304`；`mut g: borrow T` 形参报 `E0106`；`¬ArenaStorable`；不得作 `impl` 目标（`E0516`） | `R12 §4`, `P-20` |
| `ArenaError` | `现行` | 阶段 2 (`S2.3-1a`) | `domains.jni` | `builtin_error` | `TrivialCopy` | `Tier-1 无载荷错误 (16B)` | — | `R11 §4.1` |
| `HandleError` | `现行` | 阶段 2 (`S2.2`) | `domains.jni` | `builtin_error` | `TrivialCopy` | `Tier-1 无载荷错误 (16B)` | — | `R12 §3` |
| `gc T`, `GcRef<T>` | `vnext` | 阶段 2 (`S2.4`) | `domains.jni` | `ref_ctor` | `SharedValue ∧ NeedsDrop` | `fields: { addr: usize } (1P)` | 托管堆强引用（1P `addr: usize`；`gc dyn` 2P、`gc fn` 3P；`SharedValue ∧ NeedsDrop`、`DomainBound`、`¬Send ∧ ¬Sync`、`¬ArenaStorable`、`MayContainStrongGc`）；无 `Boxable` 约束以兼容 `gc dyn` / `gc fn`（具体类型路径仍受 `E0304` 禁直接嵌套/可空内层）；可空写 `gc? T`（`0x0` 空位）；透明单层穿透读写并编织隐式 `KA`/`KB`（`own self` 报 `E0211`）；内建方法闭集 `{ weak, clone, eq, hash }` 遮蔽内层同名方法（冲突提示 `(*g).m(...)`）；`==`/`!=` 按指针身份比较，`Hash` 按指针地址散列（禁 `Ord`）；不得作 `impl` 目标（`E0516`） | `R13 §1–§4`, `R08 §2.3.1`, `R08 §2.5`, `R08 §3.5` |
| `gc(weak) T`, `GcWeak<T>` | `vnext` | 阶段 2 (`S2.4`) | `domains.jni` | `ref_ctor` | `TrivialCopy` | `8B { entry_idx: u32, gen: u32 }` | 托管堆弱引用（8B `{ entry_idx, gen }`；`TrivialCopy`、`ArenaStorable`、`DomainBound`、`¬Send ∧ ¬Sync`）；只经 `g.weak()` 派生（`new gc(weak)` 报 `E0307`），要求 `T: Boxable`（禁 `gc(weak) dyn` / `gc(weak) fn`，`E0304`）；内建 `null`（`entry_idx = u32::MAX`，`Default = null`）与 C15 观测规范化，`gc(weak)? T` 报 `E0353`、`gc(weak) T?` 报 `E0304`；实现 C15 规范化 `Eq`（禁 `Hash`/`Ord`）；`drop w` 报 `E0221`；不得作 `impl` 目标（`E0516`） | `R13 §5`, `R06 §7` |
| `raw T`, `RawPtr<T>` | `现行` | 阶段 2 (`FFI-1`, `P-02`) | `domains.jni` | `ref_ctor` | `TrivialCopy` | `fields: { addr: usize } (1P)` | 非空只读原生指针（1P `addr: usize`；`TrivialCopy`、`ArenaStorable`、`¬TreeOnly`、`¬DomainBound`、`¬Send ∧ ¬Sync`）；内层要求 `NonView ∨ void`（视图报 `E0203`、`dyn`/`fn` 报 `E0304`、开放泛型缺 `NonView` 报 `E0515`）；可空写 `raw? T`（`0x0` 空位，`Default = null`）；裸写 `raw U?` 告警 `W0304`（规范形 `raw (U?)`）；严禁自动脱壳（访问内层字段或非闭集方法报 `E0339`、`*p` 报 `E0345`）；实现按地址 `Eq` / `Hash` / `Clone`（禁 `Ord`）；`new raw` 报 `E0307`、`drop p` 报 `E0221`；不得作 `impl` 目标（`E0516`） | `R02 §8`, `R08 §2.5`, `R04 §5.2` |
| `raw(mut) T`, `RawMutPtr<T>` | `现行` | 阶段 2 (`FFI-1`, `P-02`) | `domains.jni` | `ref_ctor` | `TrivialCopy` | `fields: { addr: usize } (1P)` | 非空可变原生指针（1P `addr: usize`；`raw(mut) T ⪯ raw T`、`raw(mut)? T ⪯ raw? T`；同 `RawPtr<T>` 谓词与内层约束）；提供 `as_const()` 与 `write(val)`（`read`/`write`/`offset`/`byte_offset` 须在词法 `mask [Unsafe] { ... }` 块内调用，否则报 `E0611`）；实现按地址 `Eq` / `Hash` / `Clone`（禁 `Ord`）；不得作 `impl` 目标（`E0516`） | `R02 §8`, `R08 §2.5`, `R04 §5.2` |
| `BumpArena` | `vnext` | 阶段 2 (`S2.3`, `P-07`/`P-21 乙`/`P-35`) | `arena.jni` | `opaque_struct` | `UniqueMove ∧ NeedsDrop` | `fields: { head: raw(mut) u8, idx: u32, gen: u32 }` | 单所有者批量分配域句柄（`UniqueMove ∧ NeedsDrop`、`¬Send ∧ ¬Sync`、`DomainBound`）；`alloc_str` / `alloc_slice` / `alloc_slice_fill` / `alloc_slice_mut` / `empty_slice` 返回对应的 `arena` 切片/字符串胖指针；块与首块头部地址终身稳定，表项位于全局 `ArenaTable`（S2 单线程下 `owner_domain == current_domain` 恒成立） | `R11 §1`, `R11 §3` |
| `arena T`, `ArenaRef<T>` | `vnext` | 阶段 2 (`S2.3`, `P-07`/`P-35`) | `arena.jni` | `ref_ctor` | `TrivialCopy` | `fields: { idx: u32, gen: u32, obj: raw T }` | 只读 Arena 单对象胖指针（16B `{ idx, gen, obj }`，32 位 12B；`TrivialCopy`、`ArenaStorable`、`DomainBound`、`¬Send ∧ ¬Sync`）；元素 `T` 须满足 `ArenaStorable`（`R11 §6.2`，`E0327`）；内建 `null`（`arena? T` 报 `E0331`），满足 C15 规范化指针级 `Eq`、禁 `Hash`/`Ord` | `R11 §1.2`, `R11 §4.1` |
| `arena(mut) T`, `ArenaMutRef<T>` | `vnext` | 阶段 2 (`S2.3`, `P-07`/`P-35`) | `arena.jni` | `ref_ctor` | `TrivialCopy` | `fields: { idx: u32, gen: u32, obj: raw(mut) T }` | 可写 Arena 单对象胖指针（16B `{ idx, gen, obj }`；`TrivialCopy`、`ArenaStorable`、`DomainBound`）；`T` 须满足 `ArenaStorable`（`R11 §6.2`）；内建 `null`（`arena(mut)? T` 报 `E0331`）；默认轨写经 `get_mut()`/`set()`（冲突返回 `ArenaError.Borrowed`），`@safe` 直访支持字段赋值、`*x = v` 与单对象 `mut self`/`mut` 实参（首块头部 `active_reads`/`active_muts` 侧表写独占，冲突报 `RUNTIME_BORROW_VIOLATION`，失效报 `ARENA_STALE_ACCESS`）；可隐式降级为 `arena T` | `R11 §4.2`, `P-07 §3.3.1`, `P-35` |
| `arena str`, `ArenaStr` | `vnext` | 阶段 2 (`S2.3`, `P-07`/`P-35`) | `arena.jni` | `ref_ctor` | `TrivialCopy` | `fields: { idx: u32, gen: u32, data: raw u8, len: usize }` | Arena 只读字符串胖指针（24B `{ idx, gen, ptr, len }`，32 位 16B；`TrivialCopy`、`ArenaStorable`、`¬IsView`、`DomainBound`）；`arena(mut) str` 报 `E0323`；`s[i..j]` 同域零拷贝子串；`==` 按 C15 规范化胖指针身份比较（与 `str`/字面量混写报 `E0345`，按内容比较写 `p.get()? == t.get()?` / `*p == *t`），禁 `Hash`/`Ord` | `R11 §6.5`, `P-07 §3.3.2` |
| `arena []T`, `ArenaSlice<T>` | `vnext` | 阶段 2 (`S2.3`, `P-07`/`P-35`) | `arena.jni` | `ref_ctor` | `TrivialCopy` | `fields: { idx: u32, gen: u32, data: raw T, len: usize }` | Arena 只读动态切片胖指针（24B `{ idx, gen, ptr, len }`，32 位 16B；`TrivialCopy`、`ArenaStorable`、`¬IsView`、`DomainBound`）；元素 `T` 须满足 `ArenaStorable`（`R11 §6.2`，`E0327`）；经 `s.get()?` / `*s` 借出 `[]T` 视图持 `KR` 且零警告；`s[i..j]` 零拷贝子切片 | `R11 §6.6`, `P-07 §3.3.2` |
| `arena(mut) []T`, `ArenaMutSlice<T>` | `vnext` | 阶段 2 (`S2.3`, `P-07`/`P-35`/`P-38`) | `arena.jni` | `ref_ctor` | `TrivialCopy` | `fields: { idx: u32, gen: u32, data: raw(mut) T, len: usize }` | Arena 可写动态切片胖指针（24B `{ idx, gen, ptr, len }`，32 位 16B；`TrivialCopy`、`ArenaStorable`、`¬IsView`、`DomainBound`）；元素 `T` 须满足 `ArenaStorable`（`R11 §6.2`，`E0327`）；`s.get_mut()?` 整段登记 `active_slice_muts` 并返回一等独占切片 `mut []T`（免逐元素检查点，全入口反向求交 `active_slice_muts`）；窄化为 `arena []T` 或借出只读 `[]T` 报 `W0306`（可用 `@safe` 消除） | `R11 §6.6`, `P-07 §3.3.2`, `P-38` |
<!-- BUILTIN_TYPES_END -->

---

## 2. 表 2：内建具名错误与 64 位复合错误码登记表 (`BUILTIN_ERRORS`)

按 `R04 §1`，每个内建错误变体的 64 位判别码为 `(fnv1a_32(typeKey) << 32) | fnv1a_32(variantKey)`（解释为有符号二补数 `i64`）：

<!-- BUILTIN_ERRORS_START -->
| 错误名 | 状态 | 实施阶段 / 依赖提案 | 蓝图文件 | 变体列表 (`variantKey`) | 高 32 位类型哈希键 (`typeKey`) | 低 32 位变体哈希键 (`variantKey`) | 定义处 |
| :--- | :---: | :---: | :--- | :--- | :--- | :--- | :--- |
| `FmtError` | `现行` | 阶段 1 (`P-06` `P06-2`) | `marker.jni` | `CapacityExceeded`, `SinkFailed` | `"builtin.FmtError"` | 各变体名原串 | `R03 §1.2`, `R04 §2.3` |
| `BoundsError` | `现行` | 阶段 1 (MVP) | `marker.jni` | `OutOfBounds` | `"builtin.BoundsError"` | `"OutOfBounds"` | `R02 §2` |
| `CastError` | `现行` | 阶段 1 (MVP) | `marker.jni` | `OutOfRange` | `"builtin.CastError"` | `"OutOfRange"` | `R02 §1.3` |
| `StrError` | `现行` | 阶段 1 (MVP) | `string.jni` | `InvalidUtf8`, `InvalidUtf8Boundary`, `OutOfBounds`, `DynamicLiteralPoolDisabled` | `"builtin.StrError"` | 各变体名原串 | `R02 §3.2`, `R05 §7.3` |
| `ArenaError` | `现行` | 阶段 2 (`S2.3-1a`) | `domains.jni` | `Invalid`, `Borrowed` | `"builtin.ArenaError"` | 各变体名原串 | `R11 §4.1` |
| `HandleError` | `现行` | 阶段 2 (`S2.2`) | `domains.jni` | `Invalid`, `Borrowed` | `"builtin.HandleError"` | 各变体名原串 | `R12 §3` |
<!-- BUILTIN_ERRORS_END -->

---

## 3. 表 3：内建定宽原语关联常量登记表 (`BUILTIN_CONSTS`)

12 个定宽标量原语（`i8`..`u64`、`f32`、`f64`、`bool`、`char`）与 2 个平台字长透明别名（`isize`、`usize`）在词法层均为普通标识符 `ident`（[`R14 §1.2`](./14_grammar_reference.md)），`<Scalar>.<CONST>` 在表达式中解析为 `FieldExpr`（关联常量访问），与承载数学超越常数（`PI` / `TAU` / `E`）的 `std.math` 正交分离。`isize` 与 `usize` 经 `@builtin(target_alias)` 自动继承目标定宽整数（64 位下 `i64` / `u64`，32 位下 `i32` / `u32`）的 `MIN`、`MAX`、`BITS` 常量；以下 44 个定宽标量常量均携带合法的编译期常量表达式初值 `= Expr`：

<!-- BUILTIN_CONSTS_START -->
| 宿主原语类型 | 关联常量名 | 状态 | 实施阶段 / 依赖提案 | 蓝图文件 | 常量类型 | 初值表达式 (`= Expr`) | 定义处 |
| :--- | :--- | :---: | :---: | :--- | :---: | :--- | :--- |
| `i8` | `MIN` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `i8` | `= -128`（最小可表示有符号值 $-2^7$） | `R02 §1` |
| `i8` | `MAX` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `i8` | `= 127`（最大可表示有符号值 $2^7-1$） | `R02 §1` |
| `i8` | `BITS` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `u32` | `= 8`（类型位宽） | `R02 §1` |
| `i16` | `MIN` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `i16` | `= -32768`（最小可表示有符号值 $-2^{15}$） | `R02 §1` |
| `i16` | `MAX` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `i16` | `= 32767`（最大可表示有符号值 $2^{15}-1$） | `R02 §1` |
| `i16` | `BITS` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `u32` | `= 16`（类型位宽） | `R02 §1` |
| `i32` | `MIN` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `i32` | `= -2147483648`（最小可表示有符号值 $-2^{31}$） | `R02 §1` |
| `i32` | `MAX` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `i32` | `= 2147483647`（最大可表示有符号值 $2^{31}-1$） | `R02 §1` |
| `i32` | `BITS` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `u32` | `= 32`（类型位宽） | `R02 §1` |
| `i64` | `MIN` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `i64` | `= -9223372036854775807 - 1`（最小可表示有符号值 $-2^{63}$） | `R02 §1` |
| `i64` | `MAX` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `i64` | `= 9223372036854775807`（最大可表示有符号值 $2^{63}-1$） | `R02 §1` |
| `i64` | `BITS` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `u32` | `= 64`（类型位宽） | `R02 §1` |
| `u8` | `MIN` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `u8` | `= 0`（最小可表示无符号值） | `R02 §1` |
| `u8` | `MAX` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `u8` | `= 255`（最大可表示无符号值 $2^8-1$） | `R02 §1` |
| `u8` | `BITS` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `u32` | `= 8`（类型位宽） | `R02 §1` |
| `u16` | `MIN` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `u16` | `= 0`（最小可表示无符号值） | `R02 §1` |
| `u16` | `MAX` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `u16` | `= 65535`（最大可表示无符号值 $2^{16}-1$） | `R02 §1` |
| `u16` | `BITS` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `u32` | `= 16`（类型位宽） | `R02 §1` |
| `u32` | `MIN` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `u32` | `= 0`（最小可表示无符号值） | `R02 §1` |
| `u32` | `MAX` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `u32` | `= 4294967295`（最大可表示无符号值 $2^{32}-1$） | `R02 §1` |
| `u32` | `BITS` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `u32` | `= 32`（类型位宽） | `R02 §1` |
| `u64` | `MIN` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `u64` | `= 0`（最小可表示无符号值） | `R02 §1` |
| `u64` | `MAX` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `u64` | `= ~0`（最大可表示无符号值 $2^{64}-1$） | `R02 §1` |
| `u64` | `BITS` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `u32` | `= 64`（类型位宽） | `R02 §1` |
| `f32` | `MIN` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `f32` | `= -3.40282347e+38`（最小有限值） | `R02 §1` |
| `f32` | `MAX` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `f32` | `= 3.40282347e+38`（最大有限值） | `R02 §1` |
| `f32` | `MIN_POSITIVE` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `f32` | `= 1.17549435e-38`（最小正规格化数 $2^{-126}$） | `R02 §1` |
| `f32` | `EPSILON` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `f32` | `= 1.19209290e-7`（机器精度 $2^{-23}$） | `R02 §1` |
| `f32` | `INFINITY` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `f32` | `= (1.0 / 0.0).as<f32>()`（IEEE 754 正无穷 $+\infty$） | `R02 §1` |
| `f32` | `NEG_INFINITY` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `f32` | `= (-1.0 / 0.0).as<f32>()`（IEEE 754 负无穷 $-\infty$） | `R02 §1` |
| `f32` | `NAN` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `f32` | `= (0.0 / 0.0).as<f32>()`（IEEE 754 静默 `NaN`） | `R02 §1` |
| `f32` | `BITS` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `u32` | `= 32`（类型位宽） | `R02 §1` |
| `f64` | `MIN` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `f64` | `= -1.7976931348623157e+308`（最小有限值） | `R02 §1` |
| `f64` | `MAX` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `f64` | `= 1.7976931348623157e+308`（最大有限值） | `R02 §1` |
| `f64` | `MIN_POSITIVE` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `f64` | `= 2.2250738585072014e-308`（最小正规格化数 $2^{-1022}$） | `R02 §1` |
| `f64` | `EPSILON` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `f64` | `= 2.2204460492503131e-16`（机器精度 $2^{-52}$） | `R02 §1` |
| `f64` | `INFINITY` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `f64` | `= 1.0 / 0.0`（IEEE 754 正无穷 $+\infty$） | `R02 §1` |
| `f64` | `NEG_INFINITY` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `f64` | `= -1.0 / 0.0`（IEEE 754 负无穷 $-\infty$） | `R02 §1` |
| `f64` | `NAN` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `f64` | `= 0.0 / 0.0`（IEEE 754 静默 `NaN`） | `R02 §1` |
| `f64` | `BITS` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `u32` | `= 64`（类型位宽） | `R02 §1` |
| `char` | `MIN` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `char` | `= '\0'`（最小 Unicode 标量值 `U+0000`） | `R02 §1` |
| `char` | `MAX` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `char` | `= '\u{10FFFF}'`（最大合法 Unicode 标量值 `U+10FFFF`） | `R02 §1` |
| `char` | `REPLACEMENT_CHAR` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `char` | `= '\u{FFFD}'`（Unicode 替换字符 `U+FFFD`） | `R02 §1` |
| `char` | `BITS` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `u32` | `= 32`（类型位宽） | `R02 §1` |
<!-- BUILTIN_CONSTS_END -->

---

## 4. 表 4：内建关联函数与实例方法全量登记表 (`BUILTIN_METHODS` & `BUILTIN_FUNCS`)

<!-- BUILTIN_METHODS_START -->
| 宿主类型 | 方法/关联函数 | 状态 | 实施阶段 / 依赖提案 | 蓝图文件 | 类型参数 | 形参列表（含模态） | 返回类型与错误通道 | `retView` | `形态` | 契约子句（`requires` / `ensures` / `drops`） | 规范出处 |
| :--- | :--- | :---: | :---: | :--- | :---: | :--- | :--- | :---: | :---: | :--- | :--- |
| `FaultCode` | `name` | `现行` | 阶段 1 末 (`P-17`) | `marker.jni` | `—` | `(self)` | `str` | `—` | `—` | `—` *(返回 `R15 §4` 登记的标准大写故障名静态切片，`Origin = ∅`)* | `R04 §6.5`, `R15 §4` |
| `Eq` *(trait)* | `eq` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`/`P-15`) | `marker.jni` | `—` | `(self, other: Self)` | `bool` | `—` | `—` | `—` | `R02 §9`, `R03 §1.2` |
| `Ord` *(trait)* | `cmp` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`/`P-15`) | `marker.jni` | `—` | `(self, other: Self)` | `Ordering` | `—` | `—` | `—` | `R02 §9`, `R03 §1.2` |
| `Hash` *(trait)* | `hash` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `marker.jni` | `—` | `(self)` | `u32` | `—` | `—` | `—` | `R02 §9`, `R03 §1.2` |
| `Default` *(trait)* | `default` | `现行` | 阶段 1 末 (`P-17`) | `marker.jni` | `—` | `()` | `Self` | `—` | `—` | `—` | `R03 §1.2` |
| `Clone` *(trait)* | `clone` | `现行` | 阶段 1 末 (`P-17`) | `marker.jni` | `—` | `(self)` | `Self` | `—` | `—` | `—` | `R03 §1.2` |
| `FmtWrite` *(trait)* | `write_str` | `现行` | 阶段 1 (`P-06` `P06-2`) | `marker.jni` | `—` | `(mut self, s: str)` | `void ! FmtError` | `—` | `—` | `—` | `R03 §1.2` |
| `FmtWrite` *(trait)* | `write_char` | `现行` | 阶段 1 (`P-06` `P06-2`) | `marker.jni` | `—` | `(mut self, c: char)` | `void ! FmtError` | `—` | `—` | `—` *(`@builtin(builtin_default)`：4B 栈槽编码 UTF-8 并委托 `self.write_str` 原样透传 `FmtError`)* | `R03 §1.2` |
| `Display` *(trait)* | `fmt_display` | `现行` | 阶段 1 (`P-06` `P06-2`) | `marker.jni` | `—` | `(self, out: mut dyn FmtWrite)` | `void ! FmtError` | `—` | `—` | `—` | `R03 §1.2` |
| `Display` *(trait)* | `to_string` | `现行` | 阶段 1 (`P-06` `P06-2`) | `marker.jni` | `—` | `(self)` | `String` | `—` | `—` | `—` *(`@builtin(builtin_default)`：写入 `StringBuf` 并冻结返回 `String`；遇 `err(FmtError)` 触发可恢复故障 `FORMAT_ERROR_IN_MEMORY`)* | `R03 §1.2` |
| `Debug` *(trait)* | `fmt_debug` | `现行` | 阶段 1 (`P-06` `P06-2`) | `marker.jni` | `—` | `(self, out: mut dyn FmtWrite)` | `void ! FmtError` | `—` | `—` | `—` | `R03 §1.2` |
| `AnyError` | `error_code` | `现行` | 阶段 1 (MVP) | `marker.jni` | `—` | `(self)` | `i64` | `—` | `—` | `—` | `R04 §1.1` |
| `AnyError` | `message` | `现行` | 阶段 1 (MVP) | `marker.jni` | `—` | `(self)` | `String` | `—` | `—` | `—` | `R04 §1.1` |
| `AnyError` | `format` | `现行` | 阶段 1 (MVP) | `marker.jni` | `—` | `(self)` | `String` | `—` | `—` | `—` | `R04 §1.1` |
| 全体具名 `error`（无条件合成） | `error_code` | `现行` | 阶段 1 (MVP) | `marker.jni` | `—` | `(self)` | `i64` | `—` | `—` | `—` *(手写覆写报 `E0218`)* | `R04 §1.1` |
| 全体具名 `error`（无条件合成） | `variant_name` | `现行` | 阶段 1 (MVP) | `marker.jni` | `—` | `(self)` | `str` | `—` | `—` | `—` *(静态池字符串切片，`Origin = ∅`；手写覆写报 `E0218`)* | `R04 §1.1` |
| 全体具名 `error`（无条件合成） | `message` | `现行` | 阶段 1 (MVP) | `marker.jni` | `—` | `(self)` | `String` | `—` | `—` | `—` *(允许用户 `impl` 覆写)* | `R04 §1.1`, `R04 §2.3` |
| 全体具名 `error`（无条件合成） | `declared_message` | `现行` | 阶段 1 (MVP) | `marker.jni` | `—` | `(self)` | `String` | `—` | `—` | `—` *(手写覆写报 `E0218`)* | `R04 §1.1` |
| 全体具名 `error`（无条件合成） | `format` | `现行` | 阶段 1 (MVP) | `marker.jni` | `—` | `(self)` | `String` | `—` | `—` | `—` *(手写覆写报 `E0218`)* | `R04 §1.1` |
| 全体具名 `error`（无条件合成） | `to_any_error` | `现行` | 阶段 1 (MVP) | `marker.jni` | `—` | `(own self)` | `AnyError` | `—` | `—` | `—` *(无节点 `TrivialCopy` 错误按值复制，含节点 `UniqueMove` 错误移交节点所有权防双析构；手写覆写报 `E0218`)* | `R04 §1.1`, `R04 §2.3` |
| 含 `parent` 字段的 `error`（条件合成） | `into_parent` | `现行` | 阶段 1 (MVP) | `marker.jni` | `—` | `(own self)` | `AnyError` | `—` | `—` | `—` *(仅当存在变体含 `parent` 字段时合成；手写报 `E0218`)* | `R04 §1.1`, `R04 §2.4` |
| `dyn Trait` / `heap dyn Trait` / `gc dyn Trait` | `dyn_type_id` | `现行` | 阶段 1 末 (`P-15`) | `marker.jni` | `—` | `(self)` | `u64` | `—` | `—` | `—` *(读取 VTable 第 0 槽 64 位类型指纹，与 `typeid<T>()` 匹配)* | `R03 §2.2` |
| `i8` | `to_string` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `String` | `—` | `—` | `—` | `R02 §3.1` |
| `i8` | `as<U>` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `U` | `(self)` | `U` | `—` | `—` | `—` | `R02 §1.3` |
| `i8` | `try_as<U>` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `U` | `(self)` | `U ! CastError` | `—` | `—` | `—` | `R02 §1.3` |
| `i8` | `wrapping_add` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i8)` | `i8` | `—` | `const` | `—` | `R02 §1.3` |
| `i8` | `wrapping_sub` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i8)` | `i8` | `—` | `const` | `—` | `R02 §1.3` |
| `i8` | `wrapping_mul` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i8)` | `i8` | `—` | `const` | `—` | `R02 §1.3` |
| `i8` | `wrapping_neg` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `i8` | `—` | `const` | `—` | `R02 §1.3` |
| `i8` | `wrapping_shl` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `i8` | `—` | `const` | `—` | `R02 §1.3` |
| `i8` | `wrapping_shr` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `i8` | `—` | `const` | `—` | `R02 §1.3` |
| `i8` | `saturating_add` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i8)` | `i8` | `—` | `const` | `—` | `R02 §1.3` |
| `i8` | `saturating_sub` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i8)` | `i8` | `—` | `const` | `—` | `R02 §1.3` |
| `i8` | `saturating_mul` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i8)` | `i8` | `—` | `const` | `—` | `R02 §1.3` |
| `i8` | `checked_add` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i8)` | `i8?` | `—` | `const` | `—` | `R02 §1.3` |
| `i8` | `checked_sub` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i8)` | `i8?` | `—` | `const` | `—` | `R02 §1.3` |
| `i8` | `checked_mul` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i8)` | `i8?` | `—` | `const` | `—` | `R02 §1.3` |
| `i8` | `checked_div` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i8)` | `i8?` | `—` | `const` | `—` | `R02 §1.3` |
| `i8` | `checked_rem` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i8)` | `i8?` | `—` | `const` | `—` | `R02 §1.3` |
| `i8` | `checked_neg` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `i8?` | `—` | `const` | `—` | `R02 §1.3` |
| `i8` | `checked_shl` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `i8?` | `—` | `const` | `—` | `R02 §1.3` |
| `i8` | `checked_shr` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `i8?` | `—` | `const` | `—` | `R02 §1.3` |
| `i8` | `count_ones` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `const` | `ensures 0 <= result && result <= 8` | `R02 §1.3` |
| `i8` | `count_zeros` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `const` | `ensures 0 <= result && result <= 8` | `R02 §1.3` |
| `i8` | `leading_zeros` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `const` | `ensures 0 <= result && result <= 8` | `R02 §1.3` |
| `i8` | `trailing_zeros` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `const` | `ensures 0 <= result && result <= 8` | `R02 §1.3` |
| `i8` | `leading_ones` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `const` | `ensures 0 <= result && result <= 8` | `R02 §1.3` |
| `i8` | `trailing_ones` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `const` | `ensures 0 <= result && result <= 8` | `R02 §1.3` |
| `i8` | `rotate_left` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self, n: u32)` | `i8` | `—` | `const` | `—` | `R02 §1.3` |
| `i8` | `rotate_right` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self, n: u32)` | `i8` | `—` | `const` | `—` | `R02 §1.3` |
| `i8` | `checked_abs` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `i8?` | `—` | `const` | `—` | `R02 §1.3` |
| `i8` | `wrapping_abs` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `i8` | `—` | `const` | `—` | `R02 §1.3` |
| `i8` | `saturating_abs` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `i8` | `—` | `const` | `—` | `R02 §1.3` |
| `i8` | `unsigned_abs` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `u8` | `—` | `const` | `—` | `R02 §1.3` |
| `i8` | `reverse_bits` | `现行` | 阶段 1 (`P-42`) | `scalars.jni` | `—` | `(self)` | `i8` | `—` | `const` | `—` | `R02 §1.3` |
| `i8` | `overflowing_add` | `现行` | 阶段 1 (`P-42`) | `scalars.jni` | `—` | `(self, rhs: i8)` | `(i8, bool)` | `—` | `const` | `—` | `R02 §1.3` |
| `i8` | `overflowing_sub` | `现行` | 阶段 1 (`P-42`) | `scalars.jni` | `—` | `(self, rhs: i8)` | `(i8, bool)` | `—` | `const` | `—` | `R02 §1.3` |
| `i8` | `overflowing_mul` | `现行` | 阶段 1 (`P-42`) | `scalars.jni` | `—` | `(self, rhs: i8)` | `(i8, bool)` | `—` | `const` | `—` | `R02 §1.3` |
| `i8` | `overflowing_neg` | `现行` | 阶段 1 (`P-42`) | `scalars.jni` | `—` | `(self)` | `(i8, bool)` | `—` | `const` | `—` | `R02 §1.3` |
| `i8` | `overflowing_shl` | `现行` | 阶段 1 (`P-42`) | `scalars.jni` | `—` | `(self, rhs: u32)` | `(i8, bool)` | `—` | `const` | `—` | `R02 §1.3` |
| `i8` | `overflowing_shr` | `现行` | 阶段 1 (`P-42`) | `scalars.jni` | `—` | `(self, rhs: u32)` | `(i8, bool)` | `—` | `const` | `—` | `R02 §1.3` |
| `i8` | `overflowing_abs` | `现行` | 阶段 1 (`P-42`) | `scalars.jni` | `—` | `(self)` | `(i8, bool)` | `—` | `const` | `—` | `R02 §1.3` |
| `i16` | `to_string` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `String` | `—` | `—` | `—` | `R02 §3.1` |
| `i16` | `as<U>` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `U` | `(self)` | `U` | `—` | `—` | `—` | `R02 §1.3` |
| `i16` | `try_as<U>` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `U` | `(self)` | `U ! CastError` | `—` | `—` | `—` | `R02 §1.3` |
| `i16` | `wrapping_add` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i16)` | `i16` | `—` | `const` | `—` | `R02 §1.3` |
| `i16` | `wrapping_sub` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i16)` | `i16` | `—` | `const` | `—` | `R02 §1.3` |
| `i16` | `wrapping_mul` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i16)` | `i16` | `—` | `const` | `—` | `R02 §1.3` |
| `i16` | `wrapping_neg` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `i16` | `—` | `const` | `—` | `R02 §1.3` |
| `i16` | `wrapping_shl` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `i16` | `—` | `const` | `—` | `R02 §1.3` |
| `i16` | `wrapping_shr` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `i16` | `—` | `const` | `—` | `R02 §1.3` |
| `i16` | `saturating_add` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i16)` | `i16` | `—` | `const` | `—` | `R02 §1.3` |
| `i16` | `saturating_sub` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i16)` | `i16` | `—` | `const` | `—` | `R02 §1.3` |
| `i16` | `saturating_mul` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i16)` | `i16` | `—` | `const` | `—` | `R02 §1.3` |
| `i16` | `checked_add` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i16)` | `i16?` | `—` | `const` | `—` | `R02 §1.3` |
| `i16` | `checked_sub` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i16)` | `i16?` | `—` | `const` | `—` | `R02 §1.3` |
| `i16` | `checked_mul` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i16)` | `i16?` | `—` | `const` | `—` | `R02 §1.3` |
| `i16` | `checked_div` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i16)` | `i16?` | `—` | `const` | `—` | `R02 §1.3` |
| `i16` | `checked_rem` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i16)` | `i16?` | `—` | `const` | `—` | `R02 §1.3` |
| `i16` | `checked_neg` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `i16?` | `—` | `const` | `—` | `R02 §1.3` |
| `i16` | `checked_shl` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `i16?` | `—` | `const` | `—` | `R02 §1.3` |
| `i16` | `checked_shr` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `i16?` | `—` | `const` | `—` | `R02 §1.3` |
| `i16` | `to_le_bytes` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(self)` | `[2]u8` | `—` | `const` | `—` | `R02 §1.3` |
| `i16` | `to_be_bytes` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(self)` | `[2]u8` | `—` | `const` | `—` | `R02 §1.3` |
| `i16` | `from_le_bytes` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(b: [2]u8)` | `i16` | `—` | `const` | `—` | `R02 §1.3` |
| `i16` | `from_be_bytes` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(b: [2]u8)` | `i16` | `—` | `const` | `—` | `R02 §1.3` |
| `i16` | `swap_bytes` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(self)` | `i16` | `—` | `const` | `—` | `R02 §1.3` |
| `i16` | `count_ones` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `const` | `ensures 0 <= result && result <= 16` | `R02 §1.3` |
| `i16` | `count_zeros` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `const` | `ensures 0 <= result && result <= 16` | `R02 §1.3` |
| `i16` | `leading_zeros` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `const` | `ensures 0 <= result && result <= 16` | `R02 §1.3` |
| `i16` | `trailing_zeros` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `const` | `ensures 0 <= result && result <= 16` | `R02 §1.3` |
| `i16` | `leading_ones` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `const` | `ensures 0 <= result && result <= 16` | `R02 §1.3` |
| `i16` | `trailing_ones` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `const` | `ensures 0 <= result && result <= 16` | `R02 §1.3` |
| `i16` | `rotate_left` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self, n: u32)` | `i16` | `—` | `const` | `—` | `R02 §1.3` |
| `i16` | `rotate_right` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self, n: u32)` | `i16` | `—` | `const` | `—` | `R02 §1.3` |
| `i16` | `checked_abs` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `i16?` | `—` | `const` | `—` | `R02 §1.3` |
| `i16` | `wrapping_abs` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `i16` | `—` | `const` | `—` | `R02 §1.3` |
| `i16` | `saturating_abs` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `i16` | `—` | `const` | `—` | `R02 §1.3` |
| `i16` | `unsigned_abs` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `u16` | `—` | `const` | `—` | `R02 §1.3` |
| `i16` | `reverse_bits` | `现行` | 阶段 1 (`P-42`) | `scalars.jni` | `—` | `(self)` | `i16` | `—` | `const` | `—` | `R02 §1.3` |
| `i16` | `overflowing_add` | `现行` | 阶段 1 (`P-42`) | `scalars.jni` | `—` | `(self, rhs: i16)` | `(i16, bool)` | `—` | `const` | `—` | `R02 §1.3` |
| `i16` | `overflowing_sub` | `现行` | 阶段 1 (`P-42`) | `scalars.jni` | `—` | `(self, rhs: i16)` | `(i16, bool)` | `—` | `const` | `—` | `R02 §1.3` |
| `i16` | `overflowing_mul` | `现行` | 阶段 1 (`P-42`) | `scalars.jni` | `—` | `(self, rhs: i16)` | `(i16, bool)` | `—` | `const` | `—` | `R02 §1.3` |
| `i16` | `overflowing_neg` | `现行` | 阶段 1 (`P-42`) | `scalars.jni` | `—` | `(self)` | `(i16, bool)` | `—` | `const` | `—` | `R02 §1.3` |
| `i16` | `overflowing_shl` | `现行` | 阶段 1 (`P-42`) | `scalars.jni` | `—` | `(self, rhs: u32)` | `(i16, bool)` | `—` | `const` | `—` | `R02 §1.3` |
| `i16` | `overflowing_shr` | `现行` | 阶段 1 (`P-42`) | `scalars.jni` | `—` | `(self, rhs: u32)` | `(i16, bool)` | `—` | `const` | `—` | `R02 §1.3` |
| `i16` | `overflowing_abs` | `现行` | 阶段 1 (`P-42`) | `scalars.jni` | `—` | `(self)` | `(i16, bool)` | `—` | `const` | `—` | `R02 §1.3` |
| `i32` | `to_string` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `String` | `—` | `—` | `—` | `R02 §3.1` |
| `i32` | `as<U>` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `U` | `(self)` | `U` | `—` | `—` | `—` | `R02 §1.3` |
| `i32` | `try_as<U>` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `U` | `(self)` | `U ! CastError` | `—` | `—` | `—` | `R02 §1.3` |
| `i32` | `wrapping_add` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i32)` | `i32` | `—` | `const` | `—` | `R02 §1.3` |
| `i32` | `wrapping_sub` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i32)` | `i32` | `—` | `const` | `—` | `R02 §1.3` |
| `i32` | `wrapping_mul` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i32)` | `i32` | `—` | `const` | `—` | `R02 §1.3` |
| `i32` | `wrapping_neg` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `i32` | `—` | `const` | `—` | `R02 §1.3` |
| `i32` | `wrapping_shl` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `i32` | `—` | `const` | `—` | `R02 §1.3` |
| `i32` | `wrapping_shr` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `i32` | `—` | `const` | `—` | `R02 §1.3` |
| `i32` | `saturating_add` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i32)` | `i32` | `—` | `const` | `—` | `R02 §1.3` |
| `i32` | `saturating_sub` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i32)` | `i32` | `—` | `const` | `—` | `R02 §1.3` |
| `i32` | `saturating_mul` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i32)` | `i32` | `—` | `const` | `—` | `R02 §1.3` |
| `i32` | `checked_add` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i32)` | `i32?` | `—` | `const` | `—` | `R02 §1.3` |
| `i32` | `checked_sub` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i32)` | `i32?` | `—` | `const` | `—` | `R02 §1.3` |
| `i32` | `checked_mul` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i32)` | `i32?` | `—` | `const` | `—` | `R02 §1.3` |
| `i32` | `checked_div` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i32)` | `i32?` | `—` | `const` | `—` | `R02 §1.3` |
| `i32` | `checked_rem` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i32)` | `i32?` | `—` | `const` | `—` | `R02 §1.3` |
| `i32` | `checked_neg` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `i32?` | `—` | `const` | `—` | `R02 §1.3` |
| `i32` | `checked_shl` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `i32?` | `—` | `const` | `—` | `R02 §1.3` |
| `i32` | `checked_shr` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `i32?` | `—` | `const` | `—` | `R02 §1.3` |
| `i32` | `to_le_bytes` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(self)` | `[4]u8` | `—` | `const` | `—` | `R02 §1.3` |
| `i32` | `to_be_bytes` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(self)` | `[4]u8` | `—` | `const` | `—` | `R02 §1.3` |
| `i32` | `from_le_bytes` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(b: [4]u8)` | `i32` | `—` | `const` | `—` | `R02 §1.3` |
| `i32` | `from_be_bytes` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(b: [4]u8)` | `i32` | `—` | `const` | `—` | `R02 §1.3` |
| `i32` | `swap_bytes` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(self)` | `i32` | `—` | `const` | `—` | `R02 §1.3` |
| `i32` | `count_ones` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `const` | `ensures 0 <= result && result <= 32` | `R02 §1.3` |
| `i32` | `count_zeros` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `const` | `ensures 0 <= result && result <= 32` | `R02 §1.3` |
| `i32` | `leading_zeros` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `const` | `ensures 0 <= result && result <= 32` | `R02 §1.3` |
| `i32` | `trailing_zeros` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `const` | `ensures 0 <= result && result <= 32` | `R02 §1.3` |
| `i32` | `leading_ones` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `const` | `ensures 0 <= result && result <= 32` | `R02 §1.3` |
| `i32` | `trailing_ones` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `const` | `ensures 0 <= result && result <= 32` | `R02 §1.3` |
| `i32` | `rotate_left` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self, n: u32)` | `i32` | `—` | `const` | `—` | `R02 §1.3` |
| `i32` | `rotate_right` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self, n: u32)` | `i32` | `—` | `const` | `—` | `R02 §1.3` |
| `i32` | `checked_abs` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `i32?` | `—` | `const` | `—` | `R02 §1.3` |
| `i32` | `wrapping_abs` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `i32` | `—` | `const` | `—` | `R02 §1.3` |
| `i32` | `saturating_abs` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `i32` | `—` | `const` | `—` | `R02 §1.3` |
| `i32` | `unsigned_abs` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `u32` | `—` | `const` | `—` | `R02 §1.3` |
| `i32` | `reverse_bits` | `现行` | 阶段 1 (`P-42`) | `scalars.jni` | `—` | `(self)` | `i32` | `—` | `const` | `—` | `R02 §1.3` |
| `i32` | `overflowing_add` | `现行` | 阶段 1 (`P-42`) | `scalars.jni` | `—` | `(self, rhs: i32)` | `(i32, bool)` | `—` | `const` | `—` | `R02 §1.3` |
| `i32` | `overflowing_sub` | `现行` | 阶段 1 (`P-42`) | `scalars.jni` | `—` | `(self, rhs: i32)` | `(i32, bool)` | `—` | `const` | `—` | `R02 §1.3` |
| `i32` | `overflowing_mul` | `现行` | 阶段 1 (`P-42`) | `scalars.jni` | `—` | `(self, rhs: i32)` | `(i32, bool)` | `—` | `const` | `—` | `R02 §1.3` |
| `i32` | `overflowing_neg` | `现行` | 阶段 1 (`P-42`) | `scalars.jni` | `—` | `(self)` | `(i32, bool)` | `—` | `const` | `—` | `R02 §1.3` |
| `i32` | `overflowing_shl` | `现行` | 阶段 1 (`P-42`) | `scalars.jni` | `—` | `(self, rhs: u32)` | `(i32, bool)` | `—` | `const` | `—` | `R02 §1.3` |
| `i32` | `overflowing_shr` | `现行` | 阶段 1 (`P-42`) | `scalars.jni` | `—` | `(self, rhs: u32)` | `(i32, bool)` | `—` | `const` | `—` | `R02 §1.3` |
| `i32` | `overflowing_abs` | `现行` | 阶段 1 (`P-42`) | `scalars.jni` | `—` | `(self)` | `(i32, bool)` | `—` | `const` | `—` | `R02 §1.3` |
| `i64` | `to_string` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `String` | `—` | `—` | `—` | `R02 §3.1` |
| `i64` | `as<U>` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `U` | `(self)` | `U` | `—` | `—` | `—` | `R02 §1.3` |
| `i64` | `try_as<U>` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `U` | `(self)` | `U ! CastError` | `—` | `—` | `—` | `R02 §1.3` |
| `i64` | `wrapping_add` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i64)` | `i64` | `—` | `const` | `—` | `R02 §1.3` |
| `i64` | `wrapping_sub` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i64)` | `i64` | `—` | `const` | `—` | `R02 §1.3` |
| `i64` | `wrapping_mul` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i64)` | `i64` | `—` | `const` | `—` | `R02 §1.3` |
| `i64` | `wrapping_neg` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `i64` | `—` | `const` | `—` | `R02 §1.3` |
| `i64` | `wrapping_shl` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `i64` | `—` | `const` | `—` | `R02 §1.3` |
| `i64` | `wrapping_shr` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `i64` | `—` | `const` | `—` | `R02 §1.3` |
| `i64` | `saturating_add` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i64)` | `i64` | `—` | `const` | `—` | `R02 §1.3` |
| `i64` | `saturating_sub` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i64)` | `i64` | `—` | `const` | `—` | `R02 §1.3` |
| `i64` | `saturating_mul` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i64)` | `i64` | `—` | `const` | `—` | `R02 §1.3` |
| `i64` | `checked_add` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i64)` | `i64?` | `—` | `const` | `—` | `R02 §1.3` |
| `i64` | `checked_sub` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i64)` | `i64?` | `—` | `const` | `—` | `R02 §1.3` |
| `i64` | `checked_mul` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i64)` | `i64?` | `—` | `const` | `—` | `R02 §1.3` |
| `i64` | `checked_div` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i64)` | `i64?` | `—` | `const` | `—` | `R02 §1.3` |
| `i64` | `checked_rem` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i64)` | `i64?` | `—` | `const` | `—` | `R02 §1.3` |
| `i64` | `checked_neg` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `i64?` | `—` | `const` | `—` | `R02 §1.3` |
| `i64` | `checked_shl` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `i64?` | `—` | `const` | `—` | `R02 §1.3` |
| `i64` | `checked_shr` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `i64?` | `—` | `const` | `—` | `R02 §1.3` |
| `i64` | `to_le_bytes` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(self)` | `[8]u8` | `—` | `const` | `—` | `R02 §1.3` |
| `i64` | `to_be_bytes` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(self)` | `[8]u8` | `—` | `const` | `—` | `R02 §1.3` |
| `i64` | `from_le_bytes` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(b: [8]u8)` | `i64` | `—` | `const` | `—` | `R02 §1.3` |
| `i64` | `from_be_bytes` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(b: [8]u8)` | `i64` | `—` | `const` | `—` | `R02 §1.3` |
| `i64` | `swap_bytes` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(self)` | `i64` | `—` | `const` | `—` | `R02 §1.3` |
| `i64` | `count_ones` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `const` | `ensures 0 <= result && result <= 64` | `R02 §1.3` |
| `i64` | `count_zeros` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `const` | `ensures 0 <= result && result <= 64` | `R02 §1.3` |
| `i64` | `leading_zeros` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `const` | `ensures 0 <= result && result <= 64` | `R02 §1.3` |
| `i64` | `trailing_zeros` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `const` | `ensures 0 <= result && result <= 64` | `R02 §1.3` |
| `i64` | `leading_ones` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `const` | `ensures 0 <= result && result <= 64` | `R02 §1.3` |
| `i64` | `trailing_ones` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `const` | `ensures 0 <= result && result <= 64` | `R02 §1.3` |
| `i64` | `rotate_left` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self, n: u32)` | `i64` | `—` | `const` | `—` | `R02 §1.3` |
| `i64` | `rotate_right` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self, n: u32)` | `i64` | `—` | `const` | `—` | `R02 §1.3` |
| `i64` | `checked_abs` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `i64?` | `—` | `const` | `—` | `R02 §1.3` |
| `i64` | `wrapping_abs` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `i64` | `—` | `const` | `—` | `R02 §1.3` |
| `i64` | `saturating_abs` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `i64` | `—` | `const` | `—` | `R02 §1.3` |
| `i64` | `unsigned_abs` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `u64` | `—` | `const` | `—` 经 `target_alias` 在 `isize` 上展开为返回 `usize` | `R02 §1.3` |
| `i64` | `reverse_bits` | `现行` | 阶段 1 (`P-42`) | `scalars.jni` | `—` | `(self)` | `i64` | `—` | `const` | `—` 经 `target_alias` 覆盖 `isize` | `R02 §1.3` |
| `i64` | `overflowing_add` | `现行` | 阶段 1 (`P-42`) | `scalars.jni` | `—` | `(self, rhs: i64)` | `(i64, bool)` | `—` | `const` | `—` 经 `target_alias` 在 `isize` 上展开为返回 `(isize, bool)` | `R02 §1.3` |
| `i64` | `overflowing_sub` | `现行` | 阶段 1 (`P-42`) | `scalars.jni` | `—` | `(self, rhs: i64)` | `(i64, bool)` | `—` | `const` | `—` 经 `target_alias` 在 `isize` 上展开为返回 `(isize, bool)` | `R02 §1.3` |
| `i64` | `overflowing_mul` | `现行` | 阶段 1 (`P-42`) | `scalars.jni` | `—` | `(self, rhs: i64)` | `(i64, bool)` | `—` | `const` | `—` 经 `target_alias` 在 `isize` 上展开为返回 `(isize, bool)` | `R02 §1.3` |
| `i64` | `overflowing_neg` | `现行` | 阶段 1 (`P-42`) | `scalars.jni` | `—` | `(self)` | `(i64, bool)` | `—` | `const` | `—` 经 `target_alias` 在 `isize` 上展开为返回 `(isize, bool)` | `R02 §1.3` |
| `i64` | `overflowing_shl` | `现行` | 阶段 1 (`P-42`) | `scalars.jni` | `—` | `(self, rhs: u32)` | `(i64, bool)` | `—` | `const` | `—` 经 `target_alias` 在 `isize` 上展开为返回 `(isize, bool)`，移位量保持 `u32` | `R02 §1.3` |
| `i64` | `overflowing_shr` | `现行` | 阶段 1 (`P-42`) | `scalars.jni` | `—` | `(self, rhs: u32)` | `(i64, bool)` | `—` | `const` | `—` 经 `target_alias` 在 `isize` 上展开为返回 `(isize, bool)`，移位量保持 `u32` | `R02 §1.3` |
| `i64` | `overflowing_abs` | `现行` | 阶段 1 (`P-42`) | `scalars.jni` | `—` | `(self)` | `(i64, bool)` | `—` | `const` | `—` 经 `target_alias` 在 `isize` 上展开为返回 `(isize, bool)` | `R02 §1.3` |
| `u8` | `to_string` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `String` | `—` | `—` | `—` | `R02 §3.1` |
| `u8` | `as<U>` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `U` | `(self)` | `U` | `—` | `—` | `—` | `R02 §1.3` |
| `u8` | `try_as<U>` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `U` | `(self)` | `U ! CastError` | `—` | `—` | `—` | `R02 §1.3` |
| `u8` | `wrapping_add` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u8)` | `u8` | `—` | `const` | `—` | `R02 §1.3` |
| `u8` | `wrapping_sub` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u8)` | `u8` | `—` | `const` | `—` | `R02 §1.3` |
| `u8` | `wrapping_mul` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u8)` | `u8` | `—` | `const` | `—` | `R02 §1.3` |
| `u8` | `wrapping_neg` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `u8` | `—` | `const` | `—` | `R02 §1.3` |
| `u8` | `wrapping_shl` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `u8` | `—` | `const` | `—` | `R02 §1.3` |
| `u8` | `wrapping_shr` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `u8` | `—` | `const` | `—` | `R02 §1.3` |
| `u8` | `saturating_add` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u8)` | `u8` | `—` | `const` | `—` | `R02 §1.3` |
| `u8` | `saturating_sub` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u8)` | `u8` | `—` | `const` | `—` | `R02 §1.3` |
| `u8` | `saturating_mul` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u8)` | `u8` | `—` | `const` | `—` | `R02 §1.3` |
| `u8` | `checked_add` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u8)` | `u8?` | `—` | `const` | `—` | `R02 §1.3` |
| `u8` | `checked_sub` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u8)` | `u8?` | `—` | `const` | `—` | `R02 §1.3` |
| `u8` | `checked_mul` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u8)` | `u8?` | `—` | `const` | `—` | `R02 §1.3` |
| `u8` | `checked_div` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u8)` | `u8?` | `—` | `const` | `—` | `R02 §1.3` |
| `u8` | `checked_rem` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u8)` | `u8?` | `—` | `const` | `—` | `R02 §1.3` |
| `u8` | `checked_neg` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `u8?` | `—` | `const` | `—` | `R02 §1.3` |
| `u8` | `checked_shl` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `u8?` | `—` | `const` | `—` | `R02 §1.3` |
| `u8` | `checked_shr` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `u8?` | `—` | `const` | `—` | `R02 §1.3` |
| `u8` | `count_ones` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `const` | `ensures 0 <= result && result <= 8` | `R02 §1.3` |
| `u8` | `count_zeros` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `const` | `ensures 0 <= result && result <= 8` | `R02 §1.3` |
| `u8` | `leading_zeros` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `const` | `ensures 0 <= result && result <= 8` | `R02 §1.3` |
| `u8` | `trailing_zeros` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `const` | `ensures 0 <= result && result <= 8` | `R02 §1.3` |
| `u8` | `leading_ones` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `const` | `ensures 0 <= result && result <= 8` | `R02 §1.3` |
| `u8` | `trailing_ones` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `const` | `ensures 0 <= result && result <= 8` | `R02 §1.3` |
| `u8` | `rotate_left` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self, n: u32)` | `u8` | `—` | `const` | `—` | `R02 §1.3` |
| `u8` | `rotate_right` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self, n: u32)` | `u8` | `—` | `const` | `—` | `R02 §1.3` |
| `u8` | `widening_mul` | `现行` | 阶段 1 (`P-42`) | `scalars.jni` | `—` | `(self, rhs: u8)` | `(u8, u8)` | `—` | `const` | `—` 返回 `(low, high)` | `R02 §1.3` |
| `u8` | `carrying_add` | `现行` | 阶段 1 (`P-42`) | `scalars.jni` | `—` | `(self, rhs: u8, carry: bool)` | `(u8, bool)` | `—` | `const` | `—` | `R02 §1.3` |
| `u8` | `borrowing_sub` | `现行` | 阶段 1 (`P-42`) | `scalars.jni` | `—` | `(self, rhs: u8, borrow: bool)` | `(u8, bool)` | `—` | `const` | `—` | `R02 §1.3` |
| `u8` | `reverse_bits` | `现行` | 阶段 1 (`P-42`) | `scalars.jni` | `—` | `(self)` | `u8` | `—` | `const` | `—` | `R02 §1.3` |
| `u8` | `overflowing_add` | `现行` | 阶段 1 (`P-42`) | `scalars.jni` | `—` | `(self, rhs: u8)` | `(u8, bool)` | `—` | `const` | `—` | `R02 §1.3` |
| `u8` | `overflowing_sub` | `现行` | 阶段 1 (`P-42`) | `scalars.jni` | `—` | `(self, rhs: u8)` | `(u8, bool)` | `—` | `const` | `—` | `R02 §1.3` |
| `u8` | `overflowing_mul` | `现行` | 阶段 1 (`P-42`) | `scalars.jni` | `—` | `(self, rhs: u8)` | `(u8, bool)` | `—` | `const` | `—` | `R02 §1.3` |
| `u8` | `overflowing_neg` | `现行` | 阶段 1 (`P-42`) | `scalars.jni` | `—` | `(self)` | `(u8, bool)` | `—` | `const` | `—` | `R02 §1.3` |
| `u8` | `overflowing_shl` | `现行` | 阶段 1 (`P-42`) | `scalars.jni` | `—` | `(self, rhs: u32)` | `(u8, bool)` | `—` | `const` | `—` | `R02 §1.3` |
| `u8` | `overflowing_shr` | `现行` | 阶段 1 (`P-42`) | `scalars.jni` | `—` | `(self, rhs: u32)` | `(u8, bool)` | `—` | `const` | `—` | `R02 §1.3` |
| `u16` | `to_string` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `String` | `—` | `—` | `—` | `R02 §3.1` |
| `u16` | `as<U>` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `U` | `(self)` | `U` | `—` | `—` | `—` | `R02 §1.3` |
| `u16` | `try_as<U>` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `U` | `(self)` | `U ! CastError` | `—` | `—` | `—` | `R02 §1.3` |
| `u16` | `wrapping_add` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u16)` | `u16` | `—` | `const` | `—` | `R02 §1.3` |
| `u16` | `wrapping_sub` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u16)` | `u16` | `—` | `const` | `—` | `R02 §1.3` |
| `u16` | `wrapping_mul` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u16)` | `u16` | `—` | `const` | `—` | `R02 §1.3` |
| `u16` | `wrapping_neg` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `u16` | `—` | `const` | `—` | `R02 §1.3` |
| `u16` | `wrapping_shl` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `u16` | `—` | `const` | `—` | `R02 §1.3` |
| `u16` | `wrapping_shr` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `u16` | `—` | `const` | `—` | `R02 §1.3` |
| `u16` | `saturating_add` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u16)` | `u16` | `—` | `const` | `—` | `R02 §1.3` |
| `u16` | `saturating_sub` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u16)` | `u16` | `—` | `const` | `—` | `R02 §1.3` |
| `u16` | `saturating_mul` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u16)` | `u16` | `—` | `const` | `—` | `R02 §1.3` |
| `u16` | `checked_add` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u16)` | `u16?` | `—` | `const` | `—` | `R02 §1.3` |
| `u16` | `checked_sub` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u16)` | `u16?` | `—` | `const` | `—` | `R02 §1.3` |
| `u16` | `checked_mul` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u16)` | `u16?` | `—` | `const` | `—` | `R02 §1.3` |
| `u16` | `checked_div` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u16)` | `u16?` | `—` | `const` | `—` | `R02 §1.3` |
| `u16` | `checked_rem` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u16)` | `u16?` | `—` | `const` | `—` | `R02 §1.3` |
| `u16` | `checked_neg` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `u16?` | `—` | `const` | `—` | `R02 §1.3` |
| `u16` | `checked_shl` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `u16?` | `—` | `const` | `—` | `R02 §1.3` |
| `u16` | `checked_shr` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `u16?` | `—` | `const` | `—` | `R02 §1.3` |
| `u16` | `to_le_bytes` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(self)` | `[2]u8` | `—` | `const` | `—` | `R02 §1.3` |
| `u16` | `to_be_bytes` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(self)` | `[2]u8` | `—` | `const` | `—` | `R02 §1.3` |
| `u16` | `from_le_bytes` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(b: [2]u8)` | `u16` | `—` | `const` | `—` | `R02 §1.3` |
| `u16` | `from_be_bytes` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(b: [2]u8)` | `u16` | `—` | `const` | `—` | `R02 §1.3` |
| `u16` | `swap_bytes` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(self)` | `u16` | `—` | `const` | `—` | `R02 §1.3` |
| `u16` | `count_ones` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `const` | `ensures 0 <= result && result <= 16` | `R02 §1.3` |
| `u16` | `count_zeros` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `const` | `ensures 0 <= result && result <= 16` | `R02 §1.3` |
| `u16` | `leading_zeros` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `const` | `ensures 0 <= result && result <= 16` | `R02 §1.3` |
| `u16` | `trailing_zeros` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `const` | `ensures 0 <= result && result <= 16` | `R02 §1.3` |
| `u16` | `leading_ones` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `const` | `ensures 0 <= result && result <= 16` | `R02 §1.3` |
| `u16` | `trailing_ones` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `const` | `ensures 0 <= result && result <= 16` | `R02 §1.3` |
| `u16` | `rotate_left` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self, n: u32)` | `u16` | `—` | `const` | `—` | `R02 §1.3` |
| `u16` | `rotate_right` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self, n: u32)` | `u16` | `—` | `const` | `—` | `R02 §1.3` |
| `u16` | `widening_mul` | `现行` | 阶段 1 (`P-42`) | `scalars.jni` | `—` | `(self, rhs: u16)` | `(u16, u16)` | `—` | `const` | `—` 返回 `(low, high)` | `R02 §1.3` |
| `u16` | `carrying_add` | `现行` | 阶段 1 (`P-42`) | `scalars.jni` | `—` | `(self, rhs: u16, carry: bool)` | `(u16, bool)` | `—` | `const` | `—` | `R02 §1.3` |
| `u16` | `borrowing_sub` | `现行` | 阶段 1 (`P-42`) | `scalars.jni` | `—` | `(self, rhs: u16, borrow: bool)` | `(u16, bool)` | `—` | `const` | `—` | `R02 §1.3` |
| `u16` | `reverse_bits` | `现行` | 阶段 1 (`P-42`) | `scalars.jni` | `—` | `(self)` | `u16` | `—` | `const` | `—` | `R02 §1.3` |
| `u16` | `overflowing_add` | `现行` | 阶段 1 (`P-42`) | `scalars.jni` | `—` | `(self, rhs: u16)` | `(u16, bool)` | `—` | `const` | `—` | `R02 §1.3` |
| `u16` | `overflowing_sub` | `现行` | 阶段 1 (`P-42`) | `scalars.jni` | `—` | `(self, rhs: u16)` | `(u16, bool)` | `—` | `const` | `—` | `R02 §1.3` |
| `u16` | `overflowing_mul` | `现行` | 阶段 1 (`P-42`) | `scalars.jni` | `—` | `(self, rhs: u16)` | `(u16, bool)` | `—` | `const` | `—` | `R02 §1.3` |
| `u16` | `overflowing_neg` | `现行` | 阶段 1 (`P-42`) | `scalars.jni` | `—` | `(self)` | `(u16, bool)` | `—` | `const` | `—` | `R02 §1.3` |
| `u16` | `overflowing_shl` | `现行` | 阶段 1 (`P-42`) | `scalars.jni` | `—` | `(self, rhs: u32)` | `(u16, bool)` | `—` | `const` | `—` | `R02 §1.3` |
| `u16` | `overflowing_shr` | `现行` | 阶段 1 (`P-42`) | `scalars.jni` | `—` | `(self, rhs: u32)` | `(u16, bool)` | `—` | `const` | `—` | `R02 §1.3` |
| `u32` | `to_string` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `String` | `—` | `—` | `—` | `R02 §3.1` |
| `u32` | `as<U>` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `U` | `(self)` | `U` | `—` | `—` | `—` | `R02 §1.3` |
| `u32` | `try_as<U>` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `U` | `(self)` | `U ! CastError` | `—` | `—` | `—` | `R02 §1.3` |
| `u32` | `wrapping_add` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `u32` | `—` | `const` | `—` | `R02 §1.3` |
| `u32` | `wrapping_sub` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `u32` | `—` | `const` | `—` | `R02 §1.3` |
| `u32` | `wrapping_mul` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `u32` | `—` | `const` | `—` | `R02 §1.3` |
| `u32` | `wrapping_neg` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `u32` | `—` | `const` | `—` | `R02 §1.3` |
| `u32` | `wrapping_shl` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `u32` | `—` | `const` | `—` | `R02 §1.3` |
| `u32` | `wrapping_shr` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `u32` | `—` | `const` | `—` | `R02 §1.3` |
| `u32` | `saturating_add` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `u32` | `—` | `const` | `—` | `R02 §1.3` |
| `u32` | `saturating_sub` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `u32` | `—` | `const` | `—` | `R02 §1.3` |
| `u32` | `saturating_mul` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `u32` | `—` | `const` | `—` | `R02 §1.3` |
| `u32` | `checked_add` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `u32?` | `—` | `const` | `—` | `R02 §1.3` |
| `u32` | `checked_sub` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `u32?` | `—` | `const` | `—` | `R02 §1.3` |
| `u32` | `checked_mul` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `u32?` | `—` | `const` | `—` | `R02 §1.3` |
| `u32` | `checked_div` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `u32?` | `—` | `const` | `—` | `R02 §1.3` |
| `u32` | `checked_rem` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `u32?` | `—` | `const` | `—` | `R02 §1.3` |
| `u32` | `checked_neg` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `u32?` | `—` | `const` | `—` | `R02 §1.3` |
| `u32` | `checked_shl` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `u32?` | `—` | `const` | `—` | `R02 §1.3` |
| `u32` | `checked_shr` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `u32?` | `—` | `const` | `—` | `R02 §1.3` |
| `u32` | `to_le_bytes` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(self)` | `[4]u8` | `—` | `const` | `—` | `R02 §1.3` |
| `u32` | `to_be_bytes` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(self)` | `[4]u8` | `—` | `const` | `—` | `R02 §1.3` |
| `u32` | `from_le_bytes` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(b: [4]u8)` | `u32` | `—` | `const` | `—` | `R02 §1.3` |
| `u32` | `from_be_bytes` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(b: [4]u8)` | `u32` | `—` | `const` | `—` | `R02 §1.3` |
| `u32` | `swap_bytes` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(self)` | `u32` | `—` | `const` | `—` | `R02 §1.3` |
| `u32` | `count_ones` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `const` | `ensures 0 <= result && result <= 32` | `R02 §1.3` |
| `u32` | `count_zeros` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `const` | `ensures 0 <= result && result <= 32` | `R02 §1.3` |
| `u32` | `leading_zeros` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `const` | `ensures 0 <= result && result <= 32` | `R02 §1.3` |
| `u32` | `trailing_zeros` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `const` | `ensures 0 <= result && result <= 32` | `R02 §1.3` |
| `u32` | `leading_ones` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `const` | `ensures 0 <= result && result <= 32` | `R02 §1.3` |
| `u32` | `trailing_ones` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `const` | `ensures 0 <= result && result <= 32` | `R02 §1.3` |
| `u32` | `rotate_left` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self, n: u32)` | `u32` | `—` | `const` | `—` | `R02 §1.3` |
| `u32` | `rotate_right` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self, n: u32)` | `u32` | `—` | `const` | `—` | `R02 §1.3` |
| `u32` | `widening_mul` | `现行` | 阶段 1 (`P-42`) | `scalars.jni` | `—` | `(self, rhs: u32)` | `(u32, u32)` | `—` | `const` | `—` 返回 `(low, high)` | `R02 §1.3` |
| `u32` | `carrying_add` | `现行` | 阶段 1 (`P-42`) | `scalars.jni` | `—` | `(self, rhs: u32, carry: bool)` | `(u32, bool)` | `—` | `const` | `—` | `R02 §1.3` |
| `u32` | `borrowing_sub` | `现行` | 阶段 1 (`P-42`) | `scalars.jni` | `—` | `(self, rhs: u32, borrow: bool)` | `(u32, bool)` | `—` | `const` | `—` | `R02 §1.3` |
| `u32` | `reverse_bits` | `现行` | 阶段 1 (`P-42`) | `scalars.jni` | `—` | `(self)` | `u32` | `—` | `const` | `—` | `R02 §1.3` |
| `u32` | `overflowing_add` | `现行` | 阶段 1 (`P-42`) | `scalars.jni` | `—` | `(self, rhs: u32)` | `(u32, bool)` | `—` | `const` | `—` | `R02 §1.3` |
| `u32` | `overflowing_sub` | `现行` | 阶段 1 (`P-42`) | `scalars.jni` | `—` | `(self, rhs: u32)` | `(u32, bool)` | `—` | `const` | `—` | `R02 §1.3` |
| `u32` | `overflowing_mul` | `现行` | 阶段 1 (`P-42`) | `scalars.jni` | `—` | `(self, rhs: u32)` | `(u32, bool)` | `—` | `const` | `—` | `R02 §1.3` |
| `u32` | `overflowing_neg` | `现行` | 阶段 1 (`P-42`) | `scalars.jni` | `—` | `(self)` | `(u32, bool)` | `—` | `const` | `—` | `R02 §1.3` |
| `u32` | `overflowing_shl` | `现行` | 阶段 1 (`P-42`) | `scalars.jni` | `—` | `(self, rhs: u32)` | `(u32, bool)` | `—` | `const` | `—` | `R02 §1.3` |
| `u32` | `overflowing_shr` | `现行` | 阶段 1 (`P-42`) | `scalars.jni` | `—` | `(self, rhs: u32)` | `(u32, bool)` | `—` | `const` | `—` | `R02 §1.3` |
| `u64` | `to_string` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `String` | `—` | `—` | `—` | `R02 §3.1` |
| `u64` | `as<U>` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `U` | `(self)` | `U` | `—` | `—` | `—` | `R02 §1.3` |
| `u64` | `try_as<U>` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `U` | `(self)` | `U ! CastError` | `—` | `—` | `—` | `R02 §1.3` |
| `u64` | `wrapping_add` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u64)` | `u64` | `—` | `const` | `—` | `R02 §1.3` |
| `u64` | `wrapping_sub` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u64)` | `u64` | `—` | `const` | `—` | `R02 §1.3` |
| `u64` | `wrapping_mul` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u64)` | `u64` | `—` | `const` | `—` | `R02 §1.3` |
| `u64` | `wrapping_neg` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `u64` | `—` | `const` | `—` | `R02 §1.3` |
| `u64` | `wrapping_shl` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `u64` | `—` | `const` | `—` | `R02 §1.3` |
| `u64` | `wrapping_shr` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `u64` | `—` | `const` | `—` | `R02 §1.3` |
| `u64` | `saturating_add` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u64)` | `u64` | `—` | `const` | `—` | `R02 §1.3` |
| `u64` | `saturating_sub` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u64)` | `u64` | `—` | `const` | `—` | `R02 §1.3` |
| `u64` | `saturating_mul` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u64)` | `u64` | `—` | `const` | `—` | `R02 §1.3` |
| `u64` | `checked_add` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u64)` | `u64?` | `—` | `const` | `—` | `R02 §1.3` |
| `u64` | `checked_sub` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u64)` | `u64?` | `—` | `const` | `—` | `R02 §1.3` |
| `u64` | `checked_mul` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u64)` | `u64?` | `—` | `const` | `—` | `R02 §1.3` |
| `u64` | `checked_div` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u64)` | `u64?` | `—` | `const` | `—` | `R02 §1.3` |
| `u64` | `checked_rem` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u64)` | `u64?` | `—` | `const` | `—` | `R02 §1.3` |
| `u64` | `checked_neg` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `u64?` | `—` | `const` | `—` | `R02 §1.3` |
| `u64` | `checked_shl` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `u64?` | `—` | `const` | `—` | `R02 §1.3` |
| `u64` | `checked_shr` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `u64?` | `—` | `const` | `—` | `R02 §1.3` |
| `u64` | `to_le_bytes` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(self)` | `[8]u8` | `—` | `const` | `—` | `R02 §1.3` |
| `u64` | `to_be_bytes` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(self)` | `[8]u8` | `—` | `const` | `—` | `R02 §1.3` |
| `u64` | `from_le_bytes` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(b: [8]u8)` | `u64` | `—` | `const` | `—` | `R02 §1.3` |
| `u64` | `from_be_bytes` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(b: [8]u8)` | `u64` | `—` | `const` | `—` | `R02 §1.3` |
| `u64` | `swap_bytes` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(self)` | `u64` | `—` | `const` | `—` | `R02 §1.3` |
| `u64` | `count_ones` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `const` | `ensures 0 <= result && result <= 64` | `R02 §1.3` |
| `u64` | `count_zeros` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `const` | `ensures 0 <= result && result <= 64` | `R02 §1.3` |
| `u64` | `leading_zeros` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `const` | `ensures 0 <= result && result <= 64` | `R02 §1.3` |
| `u64` | `trailing_zeros` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `const` | `ensures 0 <= result && result <= 64` | `R02 §1.3` |
| `u64` | `leading_ones` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `const` | `ensures 0 <= result && result <= 64` | `R02 §1.3` |
| `u64` | `trailing_ones` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `const` | `ensures 0 <= result && result <= 64` | `R02 §1.3` |
| `u64` | `rotate_left` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self, n: u32)` | `u64` | `—` | `const` | `—` | `R02 §1.3` |
| `u64` | `rotate_right` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self, n: u32)` | `u64` | `—` | `const` | `—` | `R02 §1.3` |
| `u64` | `widening_mul` | `现行` | 阶段 1 (`P-42`) | `scalars.jni` | `—` | `(self, rhs: u64)` | `(u64, u64)` | `—` | `const` | `—` 返回 `(low, high)`；经 `target_alias` 在 `usize` 上展开为返回 `(usize, usize)` | `R02 §1.3` |
| `u64` | `carrying_add` | `现行` | 阶段 1 (`P-42`) | `scalars.jni` | `—` | `(self, rhs: u64, carry: bool)` | `(u64, bool)` | `—` | `const` | `—` 经 `target_alias` 在 `usize` 上展开为返回 `(usize, bool)` | `R02 §1.3` |
| `u64` | `borrowing_sub` | `现行` | 阶段 1 (`P-42`) | `scalars.jni` | `—` | `(self, rhs: u64, borrow: bool)` | `(u64, bool)` | `—` | `const` | `—` 经 `target_alias` 在 `usize` 上展开为返回 `(usize, bool)` | `R02 §1.3` |
| `u64` | `reverse_bits` | `现行` | 阶段 1 (`P-42`) | `scalars.jni` | `—` | `(self)` | `u64` | `—` | `const` | `—` 经 `target_alias` 覆盖 `usize` | `R02 §1.3` |
| `u64` | `overflowing_add` | `现行` | 阶段 1 (`P-42`) | `scalars.jni` | `—` | `(self, rhs: u64)` | `(u64, bool)` | `—` | `const` | `—` 经 `target_alias` 在 `usize` 上展开为返回 `(usize, bool)` | `R02 §1.3` |
| `u64` | `overflowing_sub` | `现行` | 阶段 1 (`P-42`) | `scalars.jni` | `—` | `(self, rhs: u64)` | `(u64, bool)` | `—` | `const` | `—` 经 `target_alias` 在 `usize` 上展开为返回 `(usize, bool)` | `R02 §1.3` |
| `u64` | `overflowing_mul` | `现行` | 阶段 1 (`P-42`) | `scalars.jni` | `—` | `(self, rhs: u64)` | `(u64, bool)` | `—` | `const` | `—` 经 `target_alias` 在 `usize` 上展开为返回 `(usize, bool)` | `R02 §1.3` |
| `u64` | `overflowing_neg` | `现行` | 阶段 1 (`P-42`) | `scalars.jni` | `—` | `(self)` | `(u64, bool)` | `—` | `const` | `—` 经 `target_alias` 在 `usize` 上展开为返回 `(usize, bool)` | `R02 §1.3` |
| `u64` | `overflowing_shl` | `现行` | 阶段 1 (`P-42`) | `scalars.jni` | `—` | `(self, rhs: u32)` | `(u64, bool)` | `—` | `const` | `—` 经 `target_alias` 在 `usize` 上展开为返回 `(usize, bool)`，移位量保持 `u32` | `R02 §1.3` |
| `u64` | `overflowing_shr` | `现行` | 阶段 1 (`P-42`) | `scalars.jni` | `—` | `(self, rhs: u32)` | `(u64, bool)` | `—` | `const` | `—` 经 `target_alias` 在 `usize` 上展开为返回 `(usize, bool)`，移位量保持 `u32` | `R02 §1.3` |
| `f32` | `to_string` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `String` | `—` | `—` | `—` | `R02 §3.1` |
| `f32` | `as<U>` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `U` | `(self)` | `U` | `—` | `—` | `—` | `R02 §1.3` |
| `f32` | `try_as<U>` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `U` | `(self)` | `U ! CastError` | `—` | `—` | `—` | `R02 §1.3` |
| `f32` | `is_nan` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `bool` | `—` | `const` | `—` | `R02 §1.3` |
| `f32` | `is_infinite` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `bool` | `—` | `const` | `—` | `R02 §1.3` |
| `f32` | `is_finite` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `bool` | `—` | `const` | `—` | `R02 §1.3` |
| `f32` | `total_cmp` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(self, other: f32)` | `Ordering` | `—` | `const` | `—` | `R02 §1.3`, `R03 §1.2` |
| `f32` | `to_bits` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(self)` | `u32` | `—` | `const` | `—` | `R02 §1.3` |
| `f32` | `from_bits` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(bits: u32)` | `f32` | `—` | `const` | `—` | `R02 §1.3` |
| `f32` | `to_le_bytes` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(self)` | `[4]u8` | `—` | `const` | `—` | `R02 §1.3` |
| `f32` | `to_be_bytes` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(self)` | `[4]u8` | `—` | `const` | `—` | `R02 §1.3` |
| `f32` | `from_le_bytes` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(b: [4]u8)` | `f32` | `—` | `const` | `—` | `R02 §1.3` |
| `f32` | `from_be_bytes` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(b: [4]u8)` | `f32` | `—` | `const` | `—` | `R02 §1.3` |
| `f32` | `is_sign_positive` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `bool` | `—` | `const` | `—` | `R02 §1.3` |
| `f32` | `is_sign_negative` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `bool` | `—` | `const` | `—` | `R02 §1.3` |
| `f32` | `abs` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `f32` | `—` | `const` | `—` | `R02 §1.3` |
| `f32` | `copysign` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self, sign: f32)` | `f32` | `—` | `const` | `—` | `R02 §1.3` |
| `f32` | `min` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self, other: f32)` | `f32` | `—` | `const` | `—` IEEE 754 `minNum` | `R02 §1.3` |
| `f32` | `max` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self, other: f32)` | `f32` | `—` | `const` | `—` IEEE 754 `maxNum` | `R02 §1.3` |
| `f32` | `clamp` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self, min_val: f32, max_val: f32)` | `f32` | `—` | `const` | `requires min_val <= max_val` 违约触发 `CONTRACT_VIOLATION` | `R02 §1.3` |
| `f32` | `floor` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `f32` | `—` | `const` | `—` | `R02 §1.3` |
| `f32` | `ceil` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `f32` | `—` | `const` | `—` | `R02 §1.3` |
| `f32` | `trunc` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `f32` | `—` | `const` | `—` | `R02 §1.3` |
| `f32` | `round` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `f32` | `—` | `const` | `—` IEEE 754 `roundTiesToAway` | `R02 §1.3` |
| `f32` | `round_ties_even` | `现行` | 阶段 1 (`P-42`) | `scalars.jni` | `—` | `(self)` | `f32` | `—` | `const` | `—` IEEE 754 `roundTiesToEven`，保留 `-0.0` | `R02 §1.3` |
| `f32` | `mul_add` | `现行` | 阶段 1 (`P-42`) | `scalars.jni` | `—` | `(self, a: f32, b: f32)` | `f32` | `—` | `const` | `—` IEEE 754 单次舍入 `fusedMultiplyAdd` | `R02 §1.3` |
| `f32` | `fract` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `f32` | `—` | `const` | `—` | `R02 §1.3` |
| `f32` | `sqrt` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `f32` | `—` | `const` | `—` | `R02 §1.3` |
| `f32` | `cbrt` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `f32` | `—` | `—` | `—` | `R02 §1.3` |
| `f32` | `hypot` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self, other: f32)` | `f32` | `—` | `—` | `—` | `R02 §1.3` |
| `f32` | `exp` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `f32` | `—` | `—` | `—` | `R02 §1.3` |
| `f32` | `exp2` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `f32` | `—` | `—` | `—` | `R02 §1.3` |
| `f32` | `ln` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `f32` | `—` | `—` | `—` | `R02 §1.3` |
| `f32` | `log2` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `f32` | `—` | `—` | `—` | `R02 §1.3` |
| `f32` | `log10` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `f32` | `—` | `—` | `—` | `R02 §1.3` |
| `f32` | `powf` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self, n: f32)` | `f32` | `—` | `—` | `—` | `R02 §1.3` |
| `f32` | `powi` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self, n: i32)` | `f32` | `—` | `—` | `—` | `R02 §1.3` |
| `f32` | `sin` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `f32` | `—` | `—` | `—` | `R02 §1.3` |
| `f32` | `cos` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `f32` | `—` | `—` | `—` | `R02 §1.3` |
| `f32` | `tan` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `f32` | `—` | `—` | `—` | `R02 §1.3` |
| `f32` | `asin` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `f32` | `—` | `—` | `—` | `R02 §1.3` |
| `f32` | `acos` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `f32` | `—` | `—` | `—` | `R02 §1.3` |
| `f32` | `atan` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `f32` | `—` | `—` | `—` | `R02 §1.3` |
| `f32` | `atan2` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self, other: f32)` | `f32` | `—` | `—` | `—` | `R02 §1.3` |
| `f64` | `to_string` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `String` | `—` | `—` | `—` | `R02 §3.1` |
| `f64` | `as<U>` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `U` | `(self)` | `U` | `—` | `—` | `—` | `R02 §1.3` |
| `f64` | `try_as<U>` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `U` | `(self)` | `U ! CastError` | `—` | `—` | `—` | `R02 §1.3` |
| `f64` | `is_nan` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `bool` | `—` | `const` | `—` | `R02 §1.3` |
| `f64` | `is_infinite` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `bool` | `—` | `const` | `—` | `R02 §1.3` |
| `f64` | `is_finite` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `bool` | `—` | `const` | `—` | `R02 §1.3` |
| `f64` | `total_cmp` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(self, other: f64)` | `Ordering` | `—` | `const` | `—` | `R02 §1.3`, `R03 §1.2` |
| `f64` | `to_bits` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(self)` | `u64` | `—` | `const` | `—` | `R02 §1.3` |
| `f64` | `from_bits` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(bits: u64)` | `f64` | `—` | `const` | `—` | `R02 §1.3` |
| `f64` | `to_le_bytes` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(self)` | `[8]u8` | `—` | `const` | `—` | `R02 §1.3` |
| `f64` | `to_be_bytes` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(self)` | `[8]u8` | `—` | `const` | `—` | `R02 §1.3` |
| `f64` | `from_le_bytes` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(b: [8]u8)` | `f64` | `—` | `const` | `—` | `R02 §1.3` |
| `f64` | `from_be_bytes` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(b: [8]u8)` | `f64` | `—` | `const` | `—` | `R02 §1.3` |
| `f64` | `is_sign_positive` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `bool` | `—` | `const` | `—` | `R02 §1.3` |
| `f64` | `is_sign_negative` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `bool` | `—` | `const` | `—` | `R02 §1.3` |
| `f64` | `abs` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `f64` | `—` | `const` | `—` | `R02 §1.3` |
| `f64` | `copysign` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self, sign: f64)` | `f64` | `—` | `const` | `—` | `R02 §1.3` |
| `f64` | `min` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self, other: f64)` | `f64` | `—` | `const` | `—` IEEE 754 `minNum` | `R02 §1.3` |
| `f64` | `max` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self, other: f64)` | `f64` | `—` | `const` | `—` IEEE 754 `maxNum` | `R02 §1.3` |
| `f64` | `clamp` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self, min_val: f64, max_val: f64)` | `f64` | `—` | `const` | `requires min_val <= max_val` 违约触发 `CONTRACT_VIOLATION` | `R02 §1.3` |
| `f64` | `floor` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `f64` | `—` | `const` | `—` | `R02 §1.3` |
| `f64` | `ceil` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `f64` | `—` | `const` | `—` | `R02 §1.3` |
| `f64` | `trunc` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `f64` | `—` | `const` | `—` | `R02 §1.3` |
| `f64` | `round` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `f64` | `—` | `const` | `—` IEEE 754 `roundTiesToAway` | `R02 §1.3` |
| `f64` | `round_ties_even` | `现行` | 阶段 1 (`P-42`) | `scalars.jni` | `—` | `(self)` | `f64` | `—` | `const` | `—` IEEE 754 `roundTiesToEven`，保留 `-0.0` | `R02 §1.3` |
| `f64` | `mul_add` | `现行` | 阶段 1 (`P-42`) | `scalars.jni` | `—` | `(self, a: f64, b: f64)` | `f64` | `—` | `const` | `—` IEEE 754 单次舍入 `fusedMultiplyAdd` | `R02 §1.3` |
| `f64` | `fract` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `f64` | `—` | `const` | `—` | `R02 §1.3` |
| `f64` | `sqrt` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `f64` | `—` | `const` | `—` | `R02 §1.3` |
| `f64` | `cbrt` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `f64` | `—` | `—` | `—` | `R02 §1.3` |
| `f64` | `hypot` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self, other: f64)` | `f64` | `—` | `—` | `—` | `R02 §1.3` |
| `f64` | `exp` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `f64` | `—` | `—` | `—` | `R02 §1.3` |
| `f64` | `exp2` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `f64` | `—` | `—` | `—` | `R02 §1.3` |
| `f64` | `ln` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `f64` | `—` | `—` | `—` | `R02 §1.3` |
| `f64` | `log2` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `f64` | `—` | `—` | `—` | `R02 §1.3` |
| `f64` | `log10` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `f64` | `—` | `—` | `—` | `R02 §1.3` |
| `f64` | `powf` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self, n: f64)` | `f64` | `—` | `—` | `—` | `R02 §1.3` |
| `f64` | `powi` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self, n: i32)` | `f64` | `—` | `—` | `—` | `R02 §1.3` |
| `f64` | `sin` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `f64` | `—` | `—` | `—` | `R02 §1.3` |
| `f64` | `cos` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `f64` | `—` | `—` | `—` | `R02 §1.3` |
| `f64` | `tan` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `f64` | `—` | `—` | `—` | `R02 §1.3` |
| `f64` | `asin` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `f64` | `—` | `—` | `—` | `R02 §1.3` |
| `f64` | `acos` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `f64` | `—` | `—` | `—` | `R02 §1.3` |
| `f64` | `atan` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `f64` | `—` | `—` | `—` | `R02 §1.3` |
| `f64` | `atan2` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self, other: f64)` | `f64` | `—` | `—` | `—` | `R02 §1.3` |
| `bool` | `to_string` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `String` | `—` | `—` | `—` | `R02 §3.1` |
| `char` | `to_string` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `String` | `—` | `—` | `—` | `R02 §3.1` |
| `char` | `as<U>` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `U` | `(self)` | `U` | `—` | `—` | `—` | `R02 §1.3` |
| `char` | `try_as<U>` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `U` | `(self)` | `U ! CastError` | `—` | `—` | `—` | `R02 §1.3` |
| `char` | `from_u32` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(v: u32)` | `char?` | `—` | `const` | `—` | `R02 §1.3` |
| `char` | `len_utf8` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `const` | `ensures 1 <= result && result <= 4` | `R02 §1.3` |
| `char` | `encode_utf8` | `现行` | 阶段 1 (`P-37`/`P-38`) | `scalars.jni` | `—` | `(self, dst: mut []u8)` | `isize` | `—` | `—` | `requires dst.len() >= self.len_utf8()`<br>`ensures result == self.len_utf8()` 写入目标为独占可变字节切片 `dst: mut []u8` | `R02 §1.3` |
| `char` | `is_ascii` | `现行` | 阶段 1 (`P-36`) | `scalars.jni` | `—` | `(self)` | `bool` | `—` | `const` | `—` | `R02 §1.3` |
| `char` | `is_ascii_digit` | `现行` | 阶段 1 (`P-36`) | `scalars.jni` | `—` | `(self)` | `bool` | `—` | `const` | `—` | `R02 §1.3` |
| `char` | `is_ascii_alphabetic` | `现行` | 阶段 1 (`P-36`) | `scalars.jni` | `—` | `(self)` | `bool` | `—` | `const` | `—` | `R02 §1.3` |
| `char` | `is_ascii_whitespace` | `现行` | 阶段 1 (`P-36`) | `scalars.jni` | `—` | `(self)` | `bool` | `—` | `const` | `—` | `R02 §1.3` |
| `[]T` | `len` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `T` | `(self)` | `isize` | `—` | `const` | `ensures result >= 0` | `R05 §7.1` |
| `[]T` | `is_empty` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `T` | `(self)` | `bool` | `—` | `const` | `ensures result == (self.len() == 0)` | `R05 §7.1` |
| `[]T` | `slice` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `T` | `(self, start: isize, len: isize)` | `[]T` | `selfIn` | `const` | `requires 0 <= start && 0 <= len && start + len <= self.len()`<br>`ensures result.len() == len` | `R05 §7.1` |
| `[]T` | `get` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `T` | `(self, i: isize)` | `T ! BoundsError` | `—` | `—` | `—` | `R02 §2` |
| `[]T` | `get_opt` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `T` | `(self, i: isize)` | `T?` | `—` | `const` | `—` | `R02 §2` |
| `[]T` | `to_string` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `T` | `(self)` | `String` | `—` | `—` | `—` | `R02 §3.1` |
| `[]T` | `iterate` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `T` | `(self)` | `T` | `—` | `iter` | `内建 `iter fn`（`R01 §6.2.2`）：按索引 `0..self.len()` 顺序产出元素 | `R01 §6.2.2` |
| `[]T` | `enumerate` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `T` | `(self)` | `(isize, T)` | `—` | `iter` | `内建 `iter fn`（`R01 §6.2.2`）：非用户 `iter fn`，供 `for i, x in s.enumerate()` 双绑定解构 (isize, T) 负载 | `R01 §6.2.2` |
| `[]T` | `as_ptr` | `现行` | 阶段 1 (`FFI-1` / `P-02`) | `scalars.jni` | `T` | `(self)` | `raw T` | `—` | `—` | `—` 取只读首元素原生指针 `raw T`（须在词法 `mask [Unsafe] { ... }` 块内调用，块外报 `E0611`） | `R04 §5.2`, `R08 §2.5` |
| `mut []T` | `len` | `现行` | 阶段 1 (`P-38`) | `scalars.jni` | `T` | `(self)` | `isize` | `—` | `const` | `ensures result >= 0` | `R05 §7.1` |
| `mut []T` | `is_empty` | `现行` | 阶段 1 (`P-38`) | `scalars.jni` | `T` | `(self)` | `bool` | `—` | `const` | `ensures result == (self.len() == 0)` | `R05 §7.1` |
| `mut []T` | `as_slice` | `现行` | 阶段 1 (`P-38`) | `scalars.jni` | `T` | `(self)` | `[]T` | `selfIn` | `const` | `ensures result.len() == self.len()` 显式降级为只读共享切片 `[]T`（与隐式 `mut []T ⪯ []T` 等价） | `R05 §7.1`, `R02 §2` |
| `mut []T` | `slice` | `现行` | 阶段 1 (`P-38`) | `scalars.jni` | `T` | `(self, start: isize, len: isize)` | `[]T` | `selfIn` | `const` | `requires 0 <= start && 0 <= len && start + len <= self.len()`<br>`ensures result.len() == len` 取只读子切片 `[]T`（`len < 0` 报 `BAD_LENGTH`，越界报 `INDEX_OUT_OF_BOUNDS`） | `R05 §7.1` |
| `mut []T` | `slice_mut` | `现行` | 阶段 1 (`P-38`) | `scalars.jni` | `T` | `(self, start: isize, len: isize)` | `mut []T` | `selfIn` | `const` | `requires 0 <= start && 0 <= len && start + len <= self.len()`<br>`ensures result.len() == len` 取独占可变子切片 `mut []T`（`len < 0` 报 `BAD_LENGTH`，越界报 `INDEX_OUT_OF_BOUNDS`） | `R05 §7.1`, `R02 §2` |
| `mut []T` | `split_at_mut` | `现行` | 阶段 1 (`P-38`) | `scalars.jni` | `T` | `(self, mid: isize)` | `(mut []T, mut []T)` | `selfIn` | `const` | `requires 0 <= mid && mid <= self.len()`<br>`ensures result.p0.len() == mid && result.p1.len() == self.len() - mid` 按 `mid` 拆分为两个不相交独占可变子切片 `(mut []T, mut []T)`（`I-Disjoint`，越界报 `INDEX_OUT_OF_BOUNDS`） | `R05 §7.1`, `R09 §3.1` |
| `mut []T` | `get` | `现行` | 阶段 1 (`P-38`) | `scalars.jni` | `T` | `(self, i: isize)` | `T ! BoundsError` | `—` | `—` | `—` | `R02 §2` |
| `mut []T` | `get_opt` | `现行` | 阶段 1 (`P-38`) | `scalars.jni` | `T` | `(self, i: isize)` | `T?` | `—` | `const` | `—` | `R02 §2` |
| `mut []T` | `swap` | `现行` | 阶段 1 (`P-38`) | `scalars.jni` | `T` | `(self, i: isize, j: isize)` | `void` | `—` | `const` | `requires 0 <= i && i < self.len() && 0 <= j && j < self.len()`<br>`ensures self.len() == old(self.len())`<br>`drops(—)` 原地交换两下标元素（`i == j` 为合法无操作），支持非 `Copy` / `UniqueMove` 元素；同步回写宿主（含 `[N]T` 与 `arena(mut)` 切片） | `R05 §7.1`, `R02 §2` |
| `mut []T` | `to_string` | `现行` | 阶段 1 (`P-38`) | `scalars.jni` | `T` | `(self)` | `String` | `—` | `—` | `—` | `R02 §3.1` |
| `mut []T` | `iterate` | `现行` | 阶段 1 (`P-38`) | `scalars.jni` | `T` | `(self)` | `T` | `—` | `iter` | `内建 `iter fn`（`R01 §6.2.2`）：按索引 `0..self.len()` 顺序产出元素 | `R01 §6.2.2` |
| `mut []T` | `enumerate` | `现行` | 阶段 1 (`P-38`) | `scalars.jni` | `T` | `(self)` | `(isize, T)` | `—` | `iter` | `内建 `iter fn`（`R01 §6.2.2`）：非用户 `iter fn`，供 `for i, x in m.enumerate()` 双绑定解构 (isize, T) 负载 | `R01 §6.2.2` |
| `mut []T` | `as_ptr` | `现行` | 阶段 1 (`FFI-1` / `P-02`) | `scalars.jni` | `T` | `(self)` | `raw T` | `—` | `—` | `—` 取只读首元素原生指针 `raw T`（须在词法 `mask [Unsafe] { ... }` 块内调用，块外报 `E0611`） | `R04 §5.2`, `R08 §2.5` |
| `mut []T` | `as_mut_ptr` | `现行` | 阶段 1 (`FFI-1` / `P-02`) | `scalars.jni` | `T` | `(self)` | `raw(mut) T` | `—` | `—` | `—` 取可写首元素原生指针 `raw(mut) T`（须在词法 `mask [Unsafe] { ... }` 块内调用，块外报 `E0611`） | `R04 §5.2`, `R08 §2.5` |
| `[N]T` | `len` | `现行` | 阶段 1 (MVP / `P-17`) | `scalars.jni` | `T, const N: isize` | `(self)` | `isize` | `—` | `const` | `ensures result == N` | `R02 §2` |
| `[N]T` | `get` | `现行` | 阶段 1 (MVP / `P-17`) | `scalars.jni` | `T, const N: isize` | `(self, i: isize)` | `T ! BoundsError` | `—` | `—` | `—` | `R02 §2` |
| `[N]T` | `get_opt` | `现行` | 阶段 1 (MVP / `P-17`) | `scalars.jni` | `T, const N: isize` | `(self, i: isize)` | `T?` | `—` | `const` | `—` | `R02 §2` |
| `[N]T` | `swap` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `T, const N: isize` | `(mut self, i: isize, j: isize)` | `void` | `—` | `const` | `requires 0 <= i && i < self.len() && 0 <= j && j < self.len()`<br>`ensures self.len() == old(self.len())`<br>`drops(—)` 原地交换两下标元素（`i == j` 为合法无操作），支持非 `Copy` / `UniqueMove` 元素；越界触发 `INDEX_OUT_OF_BOUNDS` | `R02 §2` |
| `[N]T` | `iterate` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `T, const N: isize` | `(self)` | `T` | `—` | `iter` | `内建 `iter fn`（`R01 §6.2.2`）：按索引 `0..N` 顺序产出定长数组元素 | `R01 §6.2.2` |
| `[N]T` | `into_iterate` | `现行` | 阶段 1 (`P-39` `P39-2`) | `scalars.jni` | `T, const N: isize` | `(own self)` | `T` | `—` | `iter` | `drops(T)` `内建消费式 `iter fn`（`R01 §6.2.2`、`R08 §4.5`）：逐元素移出定长数组 `[N]T`（支撑 `for own x in own a` 与 `for own x in own a.into_iterate()`） | `R01 §6.2.2`, `R08 §4.5` |
| `[N]T` | `enumerate` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `T, const N: isize` | `(self)` | `(isize, T)` | `—` | `iter` | `内建 `iter fn`（`R01 §6.2.2`）：非用户 `iter fn`，供 `for i, x in a.enumerate()` 双绑定解构 (isize, T) 负载 | `R01 §6.2.2` |
| `[N]T` | `as_slice` | `现行` | 阶段 1 末 (`S2.1b-3` / `P-25`) | `scalars.jni` | `T, const N: isize` | `(self)` | `[]T` | `selfPlace` | `const` | `ensures result.len() == N` | `R02 §2`, `P-25` |
| `[N]T` | `as_mut_slice` | `现行` | 阶段 1 (`P-37`/`P-38`) | `scalars.jni` | `T, const N: isize` | `(mut self)` | `mut []T` | `selfPlace` | `const` | `ensures result.len() == N`<br>`drops(—)` 取独占可变切片视图 `mut []T`（`mut self`）；写经切片同步回写原数组，存活期独占锁定宿主 `a` | `R02 §2`, `R09 §3.1` |
| `[N]T` | `as_ptr` | `现行` | 阶段 1 (`FFI-1` / `P-02`) | `scalars.jni` | `T, const N: isize` | `(self)` | `raw T` | `—` | `—` | `—` 取只读首元素原生指针 `raw T`（须在词法 `mask [Unsafe] { ... }` 块内调用，块外报 `E0611`） | `R04 §5.2`, `R08 §2.5` |
| `[N]T` | `as_mut_ptr` | `现行` | 阶段 1 (`FFI-1` / `P-02`) | `scalars.jni` | `T, const N: isize` | `(mut self)` | `raw(mut) T` | `—` | `—` | `drops(—)` 取可写首元素原生指针 `raw(mut) T`（`mut self`；须在词法 `mask [Unsafe] { ... }` 块内调用，块外报 `E0611`） | `R04 §5.2`, `R08 §2.5` |
| `[N]T` | `swap` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `T, const N: isize` | `(mut self, i: isize, j: isize)` | `void` | `—` | `const` | `requires 0 <= i && i < N && 0 <= j && j < N`<br>`drops(—)` 原地交换两下标元素（`i == j` 为合法无操作），支持非 `Copy` / `UniqueMove` 元素；越界触发 `INDEX_OUT_OF_BOUNDS` | `R02 §2` |
| `T?` | `take` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `T` | `(mut self)` | `T?` | `—` | `—` | `ensures self == null`<br>`drops(—)` | `R02 §6`, `R05 §6` |
| `Range<T>` | `is_empty` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `T: Ord` | `(self)` | `bool` | `—` | `const` | `—` *(端点不满足 `Ord` 报 `E0515_TRAIT_BOUND_UNSATISFIED`)* | `R02 §9` |
| `Range<T>` | `contains` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `T: Ord` | `(self, item: T)` | `bool` | `—` | `const` | `—` *(端点不满足 `Ord` 报 `E0515_TRAIT_BOUND_UNSATISFIED`)* | `R02 §9` |
| `Range<T>` | `iterate` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `T: Int` | `(self)` | `T` | `—` | `iter` | `内建 `iter fn`（`R01 §6.2.2`）：半开整数区间 `[start, end)` 递增产出 `T`（不提供 `enumerate`）；`T` 不满足 `Int` 报 `E0515_TRAIT_BOUND_UNSATISFIED` | `R01 §6.2.2` |
| `RangeInclusive<T>` | `is_empty` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `T: Ord` | `(self)` | `bool` | `—` | `const` | `—` *(端点不满足 `Ord` 报 `E0515_TRAIT_BOUND_UNSATISFIED`)* | `R02 §9` |
| `RangeInclusive<T>` | `contains` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `T: Ord` | `(self, item: T)` | `bool` | `—` | `const` | `—` *(端点不满足 `Ord` 报 `E0515_TRAIT_BOUND_UNSATISFIED`)* | `R02 §9` |
| `RangeInclusive<T>` | `iterate` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `T: Int` | `(self)` | `T` | `—` | `iter` | `内建 `iter fn`（`R01 §6.2.2`）：闭整数区间 `[start, end]` 递增产出 `T`（不提供 `enumerate`）；`T` 不满足 `Int` 报 `E0515_TRAIT_BOUND_UNSATISFIED` | `R01 §6.2.2` |
| `String` | `from_str` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(s: str)` | `String` | `—` | `—` | `ensures result.len() == s.len()` | `R05 §7.3` |
| `String` | `from_utf8` | `现行` | 阶段 1 (`P-37`) | `string.jni` | `—` | `(bytes: []u8)` | `String ! StrError` | `—` | `—` | `ensures result.len() == bytes.len()` | `R02 §3.2`, `R05 §7.3` |
| `String` | `from_utf8_lossy` | `现行` | 阶段 1 (`P-37`) | `string.jni` | `—` | `(bytes: []u8)` | `String` | `—` | `—` | `ensures result.len() >= 0` | `R02 §3.2`, `R05 §7.3` |
| `String` | `as_str` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `str` | `selfPlace` | `—` | `ensures result.len() == self.len()` | `R05 §7.3` |
| `String` | `as_bytes` | `现行` | 阶段 1 (`P-37`/`P-38`) | `string.jni` | `—` | `(self)` | `[]u8` | `selfPlace` | `—` | `ensures result.len() == self.len()` 恒只读字节切片视图 `[]u8`（写元素报 `E0106`，传给 `mut []u8` 报 `E0345`） | `R02 §3`, `R05 §7.3` |
| `String` | `byte_at` | `现行` | 阶段 1 (`P-37`) | `string.jni` | `—` | `(self, i: isize)` | `u8` | `—` | `—` | `requires 0 <= i && i < self.len()` | `R02 §3`, `R05 §7.3` |
| `String` | `is_char_boundary` | `现行` | 阶段 1 (`P-37`) | `string.jni` | `—` | `(self, i: isize)` | `bool` | `—` | `—` | `—` | `R02 §3`, `R05 §7.3` |
| `String` | `trim` | `现行` | 阶段 1 (`P-36`) | `string.jni` | `—` | `(self)` | `str` | `selfPlace` | `—` | `ensures result.len() <= self.len()` | `R02 §3`, `R05 §7.3` |
| `String` | `starts_with` | `现行` | 阶段 1 (`P-36`) | `string.jni` | `—` | `(self, prefix: str)` | `bool` | `—` | `—` | `—` | `R02 §3`, `R05 §7.3` |
| `String` | `ends_with` | `现行` | 阶段 1 (`P-36`) | `string.jni` | `—` | `(self, suffix: str)` | `bool` | `—` | `—` | `—` | `R02 §3`, `R05 §7.3` |
| `String` | `contains` | `现行` | 阶段 1 (`P-36`) | `string.jni` | `—` | `(self, pat: str)` | `bool` | `—` | `—` | `—` | `R02 §3`, `R05 §7.3` |
| `String` | `find` | `现行` | 阶段 1 (`P-36`) | `string.jni` | `—` | `(self, pat: str)` | `isize?` | `—` | `—` | `—` | `R02 §3`, `R05 §7.3` |
| `String` | `slice` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self, start: isize, len: isize)` | `str ! StrError` | `selfPlace` | `—` | `—` | `R05 §7.3` |
| `String` | `sub_string` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self, start: isize, len: isize)` | `String ! StrError` | `—` | `—` | `—` | `R05 §7.3` |
| `String` | `push_str` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(mut self, s: str)` | `void` | `—` | `—` | `ensures self.len() == old(self.len()) + s.len()` | `R05 §7.3` |
| `String` | `clear` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(mut self)` | `void` | `—` | `—` | `ensures self.len() == 0` | `R05 §7.3` |
| `String` | `len` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `isize` | `—` | `—` | `ensures result >= 0` | `R05 §7.3` |
| `String` | `is_empty` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `bool` | `—` | `—` | `ensures result == (self.len() == 0)` | `R05 §7.3` |
| `String` | `hash` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `u32` | `—` | `—` | `—` | `R05 §7.3` |
| `String` | `get_literal` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `literal?` | `—` | `—` | `—` | `R05 §7.3` |
| `String` | `create_literal` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `literal ! StrError` | `—` | `—` | `—` | `R05 §7.3` |
| `String` | `to_string` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `String` | `—` | `—` | `ensures result.len() == self.len()` | `R02 §3.1` |
| `String` | `eq` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self, other: String)` | `bool` | `—` | `—` | `—` | `R05 §7.3` |
| `String` | `iterate` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `char` | `—` | `iter` | `内建 `iter fn`（`R01 §6.2.2`）：按 UTF-8 Unicode 标量值顺序解码产出 `char`（不提供 `enumerate`） | `R01 §6.2.2` |
| `String` | `as_ptr` | `现行` | 阶段 1 (`FFI-1` / `P-02`) | `string.jni` | `—` | `(self)` | `raw u8` | `—` | `—` | `—` 取只读字节首地址 `raw u8`（须在词法 `mask [Unsafe] { ... }` 块内调用，块外报 `E0611`；不提供 `as_mut_ptr` 以保护 UTF-8 不变量） | `R04 §5.2`, `R08 §2.5` |
| `str` | `len` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `isize` | `—` | `—` | `ensures result >= 0` | `R05 §7.3` |
| `str` | `is_empty` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `bool` | `—` | `—` | `ensures result == (self.len() == 0)` | `R05 §7.3` |
| `str` | `hash` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `u32` | `—` | `—` | `—` | `R05 §7.3` |
| `str` | `slice` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self, start: isize, len: isize)` | `str ! StrError` | `selfIn` | `—` | `—` | `R05 §7.3` |
| `str` | `get_literal` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `literal?` | `—` | `—` | `—` | `R05 §7.3` |
| `str` | `create_literal` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `literal ! StrError` | `—` | `—` | `—` | `R05 §7.3` |
| `str` | `to_string` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `String` | `—` | `—` | `ensures result.len() == self.len()` | `R05 §7.3` |
| `str` | `eq` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self, other: str)` | `bool` | `—` | `—` | `—` | `R05 §7.3` |
| `str` | `as_str` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `str` | `selfIn` | `—` | `ensures result.len() == self.len()` | `R05 §7.3` |
| `str` | `as_bytes` | `现行` | 阶段 1 (`P-37`/`P-38`) | `string.jni` | `—` | `(self)` | `[]u8` | `selfIn` | `—` | `ensures result.len() == self.len()` 恒只读字节切片视图 `[]u8`（写元素报 `E0106`，传给 `mut []u8` 报 `E0345`） | `R02 §3`, `R05 §7.3` |
| `str` | `byte_at` | `现行` | 阶段 1 (`P-37`) | `string.jni` | `—` | `(self, i: isize)` | `u8` | `—` | `—` | `requires 0 <= i && i < self.len()` | `R02 §3`, `R05 §7.3` |
| `str` | `is_char_boundary` | `现行` | 阶段 1 (`P-37`) | `string.jni` | `—` | `(self, i: isize)` | `bool` | `—` | `—` | `—` | `R02 §3`, `R05 §7.3` |
| `str` | `trim` | `现行` | 阶段 1 (`P-36`) | `string.jni` | `—` | `(self)` | `str` | `selfIn` | `—` | `ensures result.len() <= self.len()` | `R02 §3`, `R05 §7.3` |
| `str` | `starts_with` | `现行` | 阶段 1 (`P-36`) | `string.jni` | `—` | `(self, prefix: str)` | `bool` | `—` | `—` | `—` | `R02 §3`, `R05 §7.3` |
| `str` | `ends_with` | `现行` | 阶段 1 (`P-36`) | `string.jni` | `—` | `(self, suffix: str)` | `bool` | `—` | `—` | `—` | `R02 §3`, `R05 §7.3` |
| `str` | `contains` | `现行` | 阶段 1 (`P-36`) | `string.jni` | `—` | `(self, pat: str)` | `bool` | `—` | `—` | `—` | `R02 §3`, `R05 §7.3` |
| `str` | `find` | `现行` | 阶段 1 (`P-36`) | `string.jni` | `—` | `(self, pat: str)` | `isize?` | `—` | `—` | `—` | `R02 §3`, `R05 §7.3` |
| `str` | `iterate` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `char` | `—` | `iter` | `内建 `iter fn`（`R01 §6.2.2`）：按 UTF-8 Unicode 标量值顺序解码产出 `char`（不提供 `enumerate`） | `R01 §6.2.2` |
| `str` | `as_ptr` | `现行` | 阶段 1 (`FFI-1` / `P-02`) | `string.jni` | `—` | `(self)` | `raw u8` | `—` | `—` | `—` 取只读字节首地址 `raw u8`（须在词法 `mask [Unsafe] { ... }` 块内调用，块外报 `E0611`） | `R04 §5.2`, `R08 §2.5` |
| `literal` | `iterate` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `char` | `—` | `iter` | `内建 `iter fn`（`R01 §6.2.2`）：按 UTF-8 Unicode 标量值顺序解码产出 `char`（不提供 `enumerate`） | `R01 §6.2.2` |
| `literal` | `enable_dynamic_pool` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `()` | `void` | `—` | `—` | `—` | `R02 §3.1` |
| `literal` | `len` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `isize` | `—` | `—` | `ensures result >= 0` | `R02 §3.1` |
| `literal` | `is_empty` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `bool` | `—` | `—` | `ensures result == (self.len() == 0)` | `R02 §3.1` |
| `literal` | `hash` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `u32` | `—` | `—` | `—` | `R02 §3.1` |
| `literal` | `to_string` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `String` | `—` | `—` | `ensures result.len() == self.len()` | `R02 §3.1` |
| `literal` | `as_bytes` | `现行` | 阶段 1 (`P-37`/`P-38`) | `string.jni` | `—` | `(self)` | `[]u8` | `static` | `—` | `ensures result.len() == self.len()` 静态恒只读字节切片视图 `[]u8`（`Static`，写元素报 `E0106`，传给 `mut []u8` 报 `E0345`） | `R02 §3.1`, `R05 §7.3` |
| `literal` | `byte_at` | `现行` | 阶段 1 (`P-37`) | `string.jni` | `—` | `(self, i: isize)` | `u8` | `—` | `—` | `requires 0 <= i && i < self.len()` | `R02 §3.1`, `R05 §7.3` |
| `literal` | `is_char_boundary` | `现行` | 阶段 1 (`P-37`) | `string.jni` | `—` | `(self, i: isize)` | `bool` | `—` | `—` | `—` | `R02 §3.1`, `R05 §7.3` |
| `literal` | `trim` | `现行` | 阶段 1 (`P-36`) | `string.jni` | `—` | `(self)` | `str` | `static` | `—` | `ensures result.len() <= self.len()` | `R02 §3.1`, `R05 §7.3` |
| `literal` | `starts_with` | `现行` | 阶段 1 (`P-36`) | `string.jni` | `—` | `(self, prefix: str)` | `bool` | `—` | `—` | `—` | `R02 §3.1`, `R05 §7.3` |
| `literal` | `ends_with` | `现行` | 阶段 1 (`P-36`) | `string.jni` | `—` | `(self, suffix: str)` | `bool` | `—` | `—` | `—` | `R02 §3.1`, `R05 §7.3` |
| `literal` | `contains` | `现行` | 阶段 1 (`P-36`) | `string.jni` | `—` | `(self, pat: str)` | `bool` | `—` | `—` | `—` | `R02 §3.1`, `R05 §7.3` |
| `literal` | `find` | `现行` | 阶段 1 (`P-36`) | `string.jni` | `—` | `(self, pat: str)` | `isize?` | `—` | `—` | `—` | `R02 §3.1`, `R05 §7.3` |
| `literal` | `as_ptr` | `现行` | 阶段 1 (`FFI-1` / `P-02`) | `string.jni` | `—` | `(self)` | `raw u8` | `—` | `—` | `—` 取静态只读字节首地址 `raw u8`（须在词法 `mask [Unsafe] { ... }` 块内调用，块外报 `E0611`） | `R04 §5.2`, `R08 §2.5` |
| `StringBuf` | `new` | `现行` | 阶段 1 (`P-06` `P06-2`) | `string.jni` | `—` | `()` | `StringBuf` | `—` | `—` | `ensures result.len() == 0 && result.cap() == 0` | `R02 §3.4`, `R05 §7.3` |
| `StringBuf` | `with_capacity` | `现行` | 阶段 1 (`P-06` `P06-2`) | `string.jni` | `—` | `(cap: isize)` | `StringBuf` | `—` | `—` | `ensures result.len() == 0 && result.cap() >= cap` *(负容量或超上限恒触发可恢复故障 `BAD_LENGTH`，不写 `requires`)* | `R02 §3.4`, `R05 §7.3` |
| `StringBuf` | `from_str` | `现行` | 阶段 1 (`P-06` `P06-2`) | `string.jni` | `—` | `(s: str)` | `StringBuf` | `—` | `—` | `ensures result.len() == s.len()` | `R02 §3.4`, `R05 §7.3` |
| `StringBuf` | `len` | `现行` | 阶段 1 (`P-06` `P06-2`) | `string.jni` | `—` | `(self)` | `isize` | `—` | `—` | `ensures result >= 0` | `R02 §3.4`, `R05 §7.3` |
| `StringBuf` | `cap` | `现行` | 阶段 1 (`P-06` `P06-2`) | `string.jni` | `—` | `(self)` | `isize` | `—` | `—` | `ensures result >= self.len()` | `R02 §3.4`, `R05 §7.3` |
| `StringBuf` | `is_empty` | `现行` | 阶段 1 (`P-06` `P06-2`) | `string.jni` | `—` | `(self)` | `bool` | `—` | `—` | `ensures result == (self.len() == 0)` | `R02 §3.4`, `R05 §7.3` |
| `StringBuf` | `as_str` | `现行` | 阶段 1 (`P-06` `P06-2`) | `string.jni` | `—` | `(self)` | `str` | `selfPlace` | `—` | `ensures result.len() == self.len()` `O(1)` 借出只读 UTF-8 视图 `str`（`selfPlace` 冻结宿主） | `R02 §3.4`, `R09 §3.1` |
| `StringBuf` | `as_bytes` | `现行` | 阶段 1 (`P-06` `P06-2`) | `string.jni` | `—` | `(self)` | `[]u8` | `selfPlace` | `—` | `ensures result.len() == self.len()` `O(1)` 借出只读字节切片视图 `[]u8`（`selfPlace` 冻结宿主） | `R02 §3.4`, `R09 §3.1` |
| `StringBuf` | `byte_at` | `现行` | 阶段 1 (`P-06` `P06-2`) | `string.jni` | `—` | `(self, i: isize)` | `u8` | `—` | `—` | `requires 0 <= i && i < self.len()` 越界恒触发 `INDEX_OUT_OF_BOUNDS` | `R02 §3.4`, `R05 §7.3` |
| `StringBuf` | `is_char_boundary` | `现行` | 阶段 1 (`P-06` `P06-2`) | `string.jni` | `—` | `(self, i: isize)` | `bool` | `—` | `—` | `—` | `R02 §3.4`, `R05 §7.3` |
| `StringBuf` | `reserve` | `现行` | 阶段 1 (`P-06` `P06-2`) | `string.jni` | `—` | `(mut self, additional: isize)` | `void` | `—` | `—` | `ensures self.cap() >= old(self.len()) + additional` *(负增量或溢出恒触发可恢复故障 `BAD_LENGTH`，不写 `requires`)* | `R02 §3.4`, `R05 §7.3` |
| `StringBuf` | `shrink_to_fit` | `现行` | 阶段 1 (`P-06` `P06-2`) | `string.jni` | `—` | `(mut self)` | `void` | `—` | `—` | `ensures self.cap() >= self.len() && self.len() == old(self.len())` | `R02 §3.4`, `R05 §7.3` |
| `StringBuf` | `clear` | `现行` | 阶段 1 (`P-06` `P06-2`) | `string.jni` | `—` | `(mut self)` | `void` | `—` | `—` | `ensures self.len() == 0` | `R02 §3.4`, `R05 §7.3` |
| `StringBuf` | `truncate` | `现行` | 阶段 1 (`P-06` `P06-2`) | `string.jni` | `—` | `(mut self, new_len: isize)` | `void ! StrError` | `—` | `—` | `—` 负长度报 `BAD_LENGTH`；非 UTF-8 码点边界返 `err(StrError.InvalidUtf8Boundary)` 且原缓冲不变 | `R02 §3.4`, `R05 §7.3` |
| `StringBuf` | `push_str` | `现行` | 阶段 1 (`P-06` `P06-2`) | `string.jni` | `—` | `(mut self, s: str)` | `void` | `—` | `—` | `ensures self.len() == old(self.len()) + s.len()` | `R02 §3.4`, `R05 §7.3` |
| `StringBuf` | `push_char` | `现行` | 阶段 1 (`P-06` `P06-2`) | `string.jni` | `—` | `(mut self, c: char)` | `void` | `—` | `—` | `ensures self.len() == old(self.len()) + c.len_utf8()` | `R02 §3.4`, `R05 §7.3` |
| `StringBuf` | `to_string` | `现行` | 阶段 1 (`P-06` `P06-2`) | `string.jni` | `—` | `(self)` | `String` | `—` | `—` | `ensures result.len() == self.len()` | `R02 §3.4`, `R05 §7.3` |
| `StringBuf` | `into_string` | `现行` | 阶段 1 (`P-06` `P06-2`) | `string.jni` | `—` | `(own self)` | `String` | `—` | `—` | `ensures result.len() == self.len()` `len == 0` 释放旧块返静态空串；`cap == len` 原地冻结；`cap > len` 强制收缩至精确 `8 + byte_len` | `R02 §3.4`, `RT-Vol.1 §2.3` |
| `Vec<T>` | `new` | `现行` | 阶段 1 (MVP) | `vec.jni` | `T: NonView` | `()` | `Vec<T>` | `—` | `—` | `ensures result.len() == 0 && result.cap() == 0` | `R05 §7.1` |
| `Vec<T>` | `with_capacity` | `现行` | 阶段 1 (MVP) | `vec.jni` | `T: NonView` | `(cap: isize)` | `Vec<T>` | `—` | `—` | `requires cap >= 0`<br>`ensures result.len() == 0 && result.cap() >= cap` | `R05 §7.1` |
| `Vec<T>` | `push` | `现行` | 阶段 1 (MVP) | `vec.jni` | `T: NonView` | `(mut self, own item: T)` | `void` | `—` | `—` | `ensures self.len() == old(self.len()) + 1`<br>`drops(—)` | `R05 §7.1` |
| `Vec<T>` | `pop` | `现行` | 阶段 1 (MVP) | `vec.jni` | `T: NonView` | `(mut self)` | `T?` | `—` | `—` | `ensures self.len() <= old(self.len())`<br>`drops(—)` | `R05 §7.1` |
| `Vec<T>` | `len` | `现行` | 阶段 1 (MVP) | `vec.jni` | `T: NonView` | `(self)` | `isize` | `—` | `—` | `ensures result >= 0` | `R05 §7.1` |
| `Vec<T>` | `cap` | `现行` | 阶段 1 (MVP) | `vec.jni` | `T: NonView` | `(self)` | `isize` | `—` | `—` | `ensures result >= self.len()` | `R05 §7.1` |
| `Vec<T>` | `is_empty` | `现行` | 阶段 1 (MVP) | `vec.jni` | `T: NonView` | `(self)` | `bool` | `—` | `—` | `ensures result == (self.len() == 0)` | `R05 §7.1` |
| `Vec<T>` | `clear` | `现行` | 阶段 1 (MVP) | `vec.jni` | `T: NonView` | `(mut self)` | `void` | `—` | `—` | `ensures self.len() == 0`<br>`drops(T)` | `R05 §7.1` |
| `Vec<T>` | `reserve` | `现行` | 阶段 1 (MVP) | `vec.jni` | `T: NonView` | `(mut self, additional: isize)` | `void` | `—` | `—` | `requires additional >= 0`<br>`ensures self.cap() >= self.len() + additional`<br>`drops(—)` | `R05 §7.1` |
| `Vec<T>` | `truncate` | `现行` | 阶段 1 (MVP) | `vec.jni` | `T: NonView` | `(mut self, len: isize)` | `void` | `—` | `—` | `requires len >= 0`<br>`ensures self.len() <= len`<br>`drops(T)` | `R05 §7.1` |
| `Vec<T>` | `insert` | `现行` | 阶段 1 (MVP) | `vec.jni` | `T: NonView` | `(mut self, index: isize, own item: T)` | `void` | `—` | `—` | `requires 0 <= index && index <= self.len()`<br>`ensures self.len() == old(self.len()) + 1`<br>`drops(—)` | `R05 §7.1` |
| `Vec<T>` | `remove` | `现行` | 阶段 1 (MVP) | `vec.jni` | `T: NonView` | `(mut self, index: isize)` | `T` | `—` | `—` | `requires 0 <= index && index < self.len()`<br>`ensures self.len() == old(self.len()) - 1`<br>`drops(—)` | `R05 §7.1` |
| `Vec<T>` | `get` | `现行` | 阶段 1 (MVP) | `vec.jni` | `T: NonView` | `(self, i: isize)` | `T ! BoundsError` | `—` | `—` | `—` | `R02 §2` |
| `Vec<T>` | `get_opt` | `现行` | 阶段 1 (MVP) | `vec.jni` | `T: NonView` | `(self, i: isize)` | `T?` | `—` | `—` | `—` | `R02 §2` |
| `Vec<T>` | `as_slice` | `现行` | 阶段 1 (MVP) | `vec.jni` | `T: NonView` | `(self)` | `[]T` | `selfPlace` | `—` | `ensures result.len() == self.len()` | `R05 §7.1` |
| `Vec<T>` | `as_mut_slice` | `现行` | 阶段 1 (`P-37`/`P-38`) | `vec.jni` | `T: NonView` | `(mut self)` | `mut []T` | `selfPlace` | `—` | `ensures result.len() == self.len()`<br>`drops(—)` 取独占可变切片视图 `mut []T`（`mut self`）；存活期独占锁定宿主 `v` | `R05 §7.1`, `R09 §3.1` |
| `Vec<T>` | `swap` | `现行` | 阶段 1 (`P-37`) | `vec.jni` | `T: NonView` | `(mut self, i: isize, j: isize)` | `void` | `—` | `—` | `requires 0 <= i && i < self.len() && 0 <= j && j < self.len()`<br>`ensures self.len() == old(self.len())`<br>`drops(—)` 原地交换两下标元素（`i == j` 为合法无操作），支持非 `Copy` / `UniqueMove` 元素；越界触发 `INDEX_OUT_OF_BOUNDS` | `R05 §7.1` |
| `Vec<T>` | `to_string` | `现行` | 阶段 1 (MVP) | `vec.jni` | `T: NonView` | `(self)` | `String` | `—` | `—` | `—` | `R02 §3.1` |
| `Vec<T>` | `iterate` | `现行` | 阶段 1 (MVP) | `vec.jni` | `T: NonView` | `(self)` | `T` | `—` | `iter` | `内建 `iter fn`（`R01 §6.2.2`）：按索引 `0..self.len()` 顺序产出元素（支撑 `for x in v` 与 `for x in v.iterate()`） | `R01 §6.2.2` |
| `Vec<T>` | `into_iterate` | `现行` | 阶段 1 (`P-39` `P39-2`) | `vec.jni` | `T: NonView` | `(own self)` | `T` | `—` | `iter` | `drops(T)` `内建消费式 `iter fn`（`R01 §6.2.2`、`R08 §4.5`）：逐元素移出并最终释放缓冲（支撑 `for own x in own v` 与 `for own x in own v.into_iterate()`） | `R01 §6.2.2`, `R08 §4.5` |
| `Vec<T>` | `enumerate` | `现行` | 阶段 1 (MVP) | `vec.jni` | `T: NonView` | `(self)` | `(isize, T)` | `—` | `iter` | `内建 `iter fn`（`R01 §6.2.2`）：非用户 `iter fn`，供 `for i, x in v.enumerate()` 双绑定解构 (isize, T) 负载 | `R01 §6.2.2` |
| `Vec<T>` | `as_ptr` | `现行` | 阶段 1 (`FFI-1` / `P-02`) | `vec.jni` | `T: NonView` | `(self)` | `raw T` | `—` | `—` | `—` 取只读首元素原生指针 `raw T`（须在词法 `mask [Unsafe] { ... }` 块内调用，块外报 `E0611`） | `R04 §5.2`, `R08 §2.5` |
| `Vec<T>` | `as_mut_ptr` | `现行` | 阶段 1 (`FFI-1` / `P-02`) | `vec.jni` | `T: NonView` | `(mut self)` | `raw(mut) T` | `—` | `—` | `drops(—)` 取可写首元素原生指针 `raw(mut) T`（`mut self`；须在词法 `mask [Unsafe] { ... }` 块内调用，块外报 `E0611`） | `R04 §5.2`, `R08 §2.5` |
| `Vec<T>` | `extend_from_slice` | `现行` | 阶段 1 (`P-37`) | `vec.jni` | `T: NonView + Clone` | `(mut self, src: []T)` | `void` | `—` | `—` | `ensures self.len() == old(self.len()) + src.len()`<br>`drops(—)` 要求 `T: NonView + Clone`（`E0515`）；克隆中途可恢复故障时逆序析构本次已克隆临时元素，原 `Vec` 完好无损 | `R05 §7.1` |
| `SlotBuf<T>` | `new` | `现行` | 阶段 1 (MVP) | `slots.jni` | `T: NonView` | `(cap: isize)` | `SlotBuf<T>` | `—` | `—` | `requires cap >= 0`<br>`ensures result.len() == 0 && result.cap() == cap` | `R05 §7.2` |
| `SlotBuf<T>` | `put` | `现行` | 阶段 1 (MVP) | `slots.jni` | `T: NonView` | `(mut self, own x: T)` | `SlotPut<T>` | `—` | `—` | `ensures self.len() <= self.cap()`<br>`drops(—)` | `R05 §7.2` |
| `SlotBuf<T>` | `take` | `现行` | 阶段 1 (MVP) | `slots.jni` | `T: NonView` | `(mut self, idx: isize)` | `T?` | `—` | `—` | `ensures self.len() <= old(self.len())`<br>`drops(—)` | `R05 §7.2` |
| `SlotBuf<T>` | `set` | `现行` | 阶段 1 (`P-37`) | `slots.jni` | `T: NonView` | `(mut self, idx: isize, own item: T)` | `T?` | `—` | `—` | `requires 0 <= idx && idx < self.cap()`<br>`ensures self.len() <= self.cap()`<br>`drops(—)` 按槽下标直接写入 `own item` 并返回该槽原值 `T?`（原空则 `len + 1` 返回 `null`，原满则 `len` 不变返回旧值）；`idx` 越出 `[0, self.cap())` 触发 `INDEX_OUT_OF_BOUNDS` | `R05 §7.2` |
| `SlotBuf<T>` | `swap_slots` | `现行` | 阶段 1 (`P-37`) | `slots.jni` | `T: NonView` | `(mut self, i: isize, j: isize)` | `void` | `—` | `—` | `requires 0 <= i && i < self.cap() && 0 <= j && j < self.cap()`<br>`ensures self.len() == old(self.len())`<br>`drops(—)` 交换两槽位（占/空组合均合法，`i == j` 无操作，`len` 不变，占位位图随值同步交换）；越出 `[0, self.cap())` 触发 `INDEX_OUT_OF_BOUNDS` | `R05 §7.2` |
| `SlotBuf<T>` | `clear` | `现行` | 阶段 1 (`P-37`) | `slots.jni` | `T: NonView` | `(mut self)` | `void` | `—` | `—` | `ensures self.len() == 0 && self.cap() == old(self.cap())`<br>`drops(T)` 释放所有已占用槽并清零位图与 `len`，保留原 `cap` | `R05 §7.2` |
| `SlotBuf<T>` | `is_occupied` | `现行` | 阶段 1 (MVP) | `slots.jni` | `T: NonView` | `(self, idx: isize)` | `bool` | `—` | `—` | `—` | `R05 §7.2` |
| `SlotBuf<T>` | `len` | `现行` | 阶段 1 (MVP) | `slots.jni` | `T: NonView` | `(self)` | `isize` | `—` | `—` | `ensures 0 <= result && result <= self.cap()` | `R05 §7.2` |
| `SlotBuf<T>` | `cap` | `现行` | 阶段 1 (MVP) | `slots.jni` | `T: NonView` | `(self)` | `isize` | `—` | `—` | `ensures result >= 0` | `R05 §7.2` |
| `InlineBuf<T, N>` | `new` | `现行` | 阶段 1 (`P-39`) | `slots.jni` | `T: NonView, const N: isize` | `()` | `InlineBuf<T, N>` | `—` | `—` | `ensures result.len() == 0 && result.cap() == N` 构造空内联定容缓冲（`len == 0`、`cap == N`，零堆分配） | `R05 §7.5` |
| `InlineBuf<T, N>` | `len` | `现行` | 阶段 1 (`P-39`) | `slots.jni` | `T: NonView, const N: isize` | `(self)` | `isize` | `—` | `—` | `ensures 0 <= result && result <= N` | `R05 §7.5` |
| `InlineBuf<T, N>` | `cap` | `现行` | 阶段 1 (`P-39`) | `slots.jni` | `T: NonView, const N: isize` | `(self)` | `isize` | `—` | `—` | `ensures result == N` 恒返回编译期常量容量 `N` | `R05 §7.5` |
| `InlineBuf<T, N>` | `is_empty` | `现行` | 阶段 1 (`P-39`) | `slots.jni` | `T: NonView, const N: isize` | `(self)` | `bool` | `—` | `—` | `ensures result == (self.len() == 0)` | `R05 §7.5` |
| `InlineBuf<T, N>` | `is_full` | `现行` | 阶段 1 (`P-39`) | `slots.jni` | `T: NonView, const N: isize` | `(self)` | `bool` | `—` | `—` | `ensures result == (self.len() == N)` | `R05 §7.5` |
| `InlineBuf<T, N>` | `push` | `现行` | 阶段 1 (`P-39`) | `slots.jni` | `T: NonView, const N: isize` | `(mut self, own item: T)` | `void` | `—` | `—` | `ensures self.len() == old(self.len()) + 1`<br>`drops(—)` 未满追加至末尾；已满（`len == N`）触发可恢复级故障 `BAD_LENGTH` | `R05 §7.5` |
| `InlineBuf<T, N>` | `try_push` | `现行` | 阶段 1 (`P-39`) | `slots.jni` | `T: NonView, const N: isize` | `(mut self, own item: T)` | `SlotPut<T>` | `—` | `—` | `ensures self.len() <= self.cap()`<br>`drops(—)` 非故障无损压入：未满追加返回 `SlotPut.Placed(old_len)`；已满返回 `SlotPut.Full(item)` | `R05 §7.5` |
| `InlineBuf<T, N>` | `pop` | `现行` | 阶段 1 (`P-39`) | `slots.jni` | `T: NonView, const N: isize` | `(mut self)` | `T?` | `—` | `—` | `ensures self.len() <= old(self.len())`<br>`drops(—)` 弹出并返回末尾活元素，空时返回 `null` | `R05 §7.5` |
| `InlineBuf<T, N>` | `clear` | `现行` | 阶段 1 (`P-39`) | `slots.jni` | `T: NonView, const N: isize` | `(mut self)` | `void` | `—` | `—` | `ensures self.len() == 0`<br>`drops(T)` 逆序析构 `[0, len)` 活元素并置 `len = 0` | `R05 §7.5` |
| `InlineBuf<T, N>` | `truncate` | `现行` | 阶段 1 (`P-39`) | `slots.jni` | `T: NonView, const N: isize` | `(mut self, len: isize)` | `void` | `—` | `—` | `requires len >= 0`<br>`ensures self.len() <= len`<br>`drops(T)` 若 `len < self.len()` 逆序析构 `[len, old_len)` 尾部活元素；`len < 0` 报 `BAD_LENGTH` | `R05 §7.5` |
| `InlineBuf<T, N>` | `insert` | `现行` | 阶段 1 (`P-39`) | `slots.jni` | `T: NonView, const N: isize` | `(mut self, index: isize, own item: T)` | `void` | `—` | `—` | `requires 0 <= index && index <= self.len()`<br>`ensures self.len() == old(self.len()) + 1`<br>`drops(—)` 先校验 `0 <= index <= self.len()`（越界报 `INDEX_OUT_OF_BOUNDS`），再判满容（满报 `BAD_LENGTH`） | `R05 §7.5` |
| `InlineBuf<T, N>` | `try_insert` | `现行` | 阶段 1 (`P-39`) | `slots.jni` | `T: NonView, const N: isize` | `(mut self, index: isize, own item: T)` | `SlotPut<T>` | `—` | `—` | `requires 0 <= index && index <= self.len()`<br>`ensures self.len() <= self.cap()`<br>`drops(—)` 先校验 `0 <= index <= self.len()`（越界报 `INDEX_OUT_OF_BOUNDS`），合法且已满无损返回 `SlotPut.Full(item)` | `R05 §7.5` |
| `InlineBuf<T, N>` | `remove` | `现行` | 阶段 1 (`P-39`) | `slots.jni` | `T: NonView, const N: isize` | `(mut self, index: isize)` | `T` | `—` | `—` | `requires 0 <= index && index < self.len()`<br>`ensures self.len() == old(self.len()) - 1`<br>`drops(—)` 移除并返回活元素，后续元素左移一位；越界报 `INDEX_OUT_OF_BOUNDS` | `R05 §7.5` |
| `InlineBuf<T, N>` | `swap` | `现行` | 阶段 1 (`P-39`) | `slots.jni` | `T: NonView, const N: isize` | `(mut self, i: isize, j: isize)` | `void` | `—` | `—` | `requires 0 <= i && i < self.len() && 0 <= j && j < self.len()`<br>`ensures self.len() == old(self.len())`<br>`drops(—)` 原地交换 `[0, len)` 内两下标元素（`i == j` 无操作）；越界报 `INDEX_OUT_OF_BOUNDS` | `R05 §7.5` |
| `InlineBuf<T, N>` | `get` | `现行` | 阶段 1 (`P-39`) | `slots.jni` | `T: NonView, const N: isize` | `(self, index: isize)` | `T ! BoundsError` | `—` | `—` | `—` 受检读取活前缀 `[0, len)` 元素，越界返 `BoundsError.OutOfBounds` | `R02 §2`, `R05 §7.5` |
| `InlineBuf<T, N>` | `get_opt` | `现行` | 阶段 1 (`P-39`) | `slots.jni` | `T: NonView, const N: isize` | `(self, index: isize)` | `T?` | `—` | `—` | `—` 受检读取活前缀 `[0, len)` 元素，越界返 `null` | `R02 §2`, `R05 §7.5` |
| `InlineBuf<T, N>` | `as_slice` | `现行` | 阶段 1 (`P-39`) | `slots.jni` | `T: NonView, const N: isize` | `(self)` | `[]T` | `selfPlace` | `—` | `ensures result.len() == self.len()` 借出活前缀 `[0, len)` 只读连续切片视图 `[]T`（`selfPlace` 冻结宿主） | `R05 §7.5`, `R09 §3.1` |
| `InlineBuf<T, N>` | `as_mut_slice` | `现行` | 阶段 1 (`P-39`) | `slots.jni` | `T: NonView, const N: isize` | `(mut self)` | `mut []T` | `selfPlace` | `—` | `ensures result.len() == self.len()`<br>`drops(—)` 借出活前缀 `[0, len)` 独占可变切片视图 `mut []T`（`selfPlace` 独占锁定宿主） | `R05 §7.5`, `R09 §3.1` |
| `InlineBuf<T, N>` | `iterate` | `现行` | 阶段 1 (`P-39`) | `slots.jni` | `T: NonView, const N: isize` | `(self)` | `T` | `—` | `iter` | `内建 `iter fn`（`R01 §6.2.2`）：按活前缀 `0..self.len()` 顺序产出元素（支撑 `for x in b` 与 `for x in b.iterate()`） | `R01 §6.2.2`, `R05 §7.5` |
| `InlineBuf<T, N>` | `into_iterate` | `现行` | 阶段 1 (`P-39` `P39-2`) | `slots.jni` | `T: NonView, const N: isize` | `(own self)` | `T` | `—` | `iter` | `drops(T)` `内建消费式 `iter fn`（`R01 §6.2.2`、`R08 §4.5`）：按活前缀 `0..self.len()` 逐元素移出并提前退出时析构剩余未移出槽（支撑 `for own x in own b` 与 `for own x in own b.into_iterate()`） | `R01 §6.2.2`, `R08 §4.5` |
| `InlineBuf<T, N>` | `enumerate` | `现行` | 阶段 1 (`P-39`) | `slots.jni` | `T: NonView, const N: isize` | `(self)` | `(isize, T)` | `—` | `iter` | `内建 `iter fn`（`R01 §6.2.2`）：按活前缀 `0..self.len()` 产出 `(isize, T)`（支撑 `for i, x in b.enumerate()`） | `R01 §6.2.2`, `R05 §7.5` |
| `handle(own) T` | `weak` | `现行` | 阶段 2 (`S2.2`, `P-20`) | `domains.jni` | `T: Boxable` | `(self)` | `handle T` | `—` | `—` | `—` *(只复制 `8B { idx, gen }`，不访问句柄表，不移动 `self`)* | `R12 §1.1` |
| `handle(own) T` | `get` | `现行` | 阶段 2 (`S2.2`, `P-20`) | `domains.jni` | `T: Boxable` | `(self)` | `borrow T ! HandleError` | `—` | `—` | `—` *(`retView` 为 `—`：不冻结持有主柄的容器，可同时借用不同实体)* | `R12 §2.3` |
| `handle(own) T` | `get_mut` | `现行` | 阶段 2 (`S2.2`, `P-20`) | `domains.jni` | `T: Boxable` | `(self)` | `borrow(mut) T ! HandleError` | `—` | `—` | `—` | `R12 §2.3` |
| `handle(own) T` | `is_borrowed` | `现行` | 阶段 2 (`S2.2`, `P-20`) | `domains.jni` | `T: Boxable` | `(self)` | `bool` | `—` | `—` | `—` | `R12 §2.2` |
| `handle T` | `get` | `现行` | 阶段 2 (`S2.2`, `P-20`) | `domains.jni` | `T: Boxable` | `(self)` | `borrow T ! HandleError` | `—` | `—` | `—` | `R12 §2.3` |
| `handle T` | `get_mut` | `现行` | 阶段 2 (`S2.2`, `P-20`) | `domains.jni` | `T: Boxable` | `(self)` | `borrow(mut) T ! HandleError` | `—` | `—` | `—` | `R12 §2.3` |
| `handle T` | `is_borrowed` | `现行` | 阶段 2 (`S2.2`, `P-20`) | `domains.jni` | `T: Boxable` | `(self)` | `bool` | `—` | `—` | `—` | `R12 §2.2` |
| `handle T` | `eq` | `现行` | 阶段 2 (`S2.2`, `P-20`) | `domains.jni` | `T: Boxable` | `(self, other: handle T)` | `bool` | `—` | `—` | `—` *(先按 C15 规范化两个操作数再比较 `{ idx, gen }`；空与失效恒相等)* | `R12 §1.2`, `R03 §1.2` |
| `gc T` | `weak` | `vnext` | 阶段 2 (`S2.4`) | `domains.jni` | `T: Boxable` | `(self)` | `gc(weak) T` | `—` | `—` | `—` *(派生 `gc(weak) T`，首次派生时懒分配弱表项并置 `HAS_WEAK`；仅支持满足 `Boxable` 的具体 `T`，`gc dyn`/`gc fn` 不可派生弱引用)* | `R13 §5.1`, `R13 §5.2` |
| `gc T` | `clone` | `vnext` | 阶段 2 (`S2.4`) | `domains.jni` | `T` | `(self)` | `gc T` | `—` | `—` | `—` *(递增对象头强引用计数 `rc++` 返回同对象 `gc T`；溢出报可恢复级 `REFCOUNT_OVERFLOW`)* | `R13 §2.2`, `R03 §1.2` |
| `gc T` | `eq` | `vnext` | 阶段 2 (`S2.4`) | `domains.jni` | `T` | `(self, other: gc T)` | `bool` | `—` | `—` | `—` *(按 8B 托管对象指针身份比较，不解引用内容；按值比较写 `*a == *b`)* | `R13 §1`, `R03 §1.2` |
| `gc T` | `hash` | `vnext` | 阶段 2 (`S2.4`) | `domains.jni` | `T` | `(self)` | `u32` | `—` | `—` | `—` *(按托管对象地址身份散列，与 `gc T.eq` 一致；地址终身恒定)* | `R13 §1`, `R03 §1.2` |
| `gc(weak) T` | `upgrade` | `vnext` | 阶段 2 (`S2.4`) | `domains.jni` | `T: Boxable` | `(self)` | `gc? T` | `—` | `—` | `—` *(先判 `entry_idx == u32::MAX`，再查弱表项 `gen` 与 `DEAD` 标志；存活则 `rc++` 返回 `gc T`，失效按 C15 规范化槽位并返回 `null`；计数溢出报 `REFCOUNT_OVERFLOW`)* | `R13 §5.2` |
| `gc(weak) T` | `is_alive` | `vnext` | 阶段 2 (`S2.4`) | `domains.jni` | `T: Boxable` | `(self)` | `bool` | `—` | `—` | `—` *(只读探测目标对象是否仍存活且未标 `DEAD`；空或失效按 C15 规范化为 `null` 并返回 `false`)* | `R13 §5.2` |
| `gc(weak) T` | `eq` | `vnext` | 阶段 2 (`S2.4`) | `domains.jni` | `T: Boxable` | `(self, other: gc(weak) T)` | `bool` | `—` | `—` | `—` *(按 C15 规范化后比较 `{ entry_idx, gen }`；空与失效恒相等)* | `R13 §5.1`, `R03 §1.2` |
| `raw T` | `addr` | `现行` | 阶段 2 (`FFI-1`, `P-02`) | `domains.jni` | `T` | `(self)` | `usize` | `—` | `—` | `—` *(读取指针无符号整数地址；纯操作，无需 `mask [Unsafe]`)* | `R08 §2.5` |
| `raw T` | `cast<U>` | `现行` | 阶段 2 (`FFI-1`, `P-02`) | `domains.jni` | `T, U` | `(self)` | `raw U` | `—` | `—` | `—` *(类型重解释为 `raw U`；要求 `U` 满足 `NonView ∨ void`；纯操作，无需 `mask [Unsafe]`)* | `R08 §2.5` |
| `raw T` | `offset` | `现行` | 阶段 2 (`FFI-1`, `P-02`) | `domains.jni` | `T` | `(self, count: isize)` | `raw T` | `—` | `—` | `—` *(按 `count * sizeof<T>()` 字节偏移；`T == void` 报 `E0340`；须在词法 `mask [Unsafe]` 块内调用，否则报 `E0611`)* | `R04 §5.2`, `R08 §2.5` |
| `raw T` | `byte_offset` | `现行` | 阶段 2 (`FFI-1`, `P-02`) | `domains.jni` | `T` | `(self, bytes: isize)` | `raw T` | `—` | `—` | `—` *(按字节偏移，支持 `raw void`；须在词法 `mask [Unsafe]` 块内调用，否则报 `E0611`)* | `R04 §5.2`, `R08 §2.5` |
| `raw T` | `read` | `现行` | 阶段 2 (`FFI-1`, `P-02`) | `domains.jni` | `T` | `(self)` | `T` | `—` | `—` | `—` *(按值复制 `*p`；要求 `T: TrivialCopy` 且定长，否则报 `E0515` / `E0340`；须在词法 `mask [Unsafe]` 块内调用，否则报 `E0611`)* | `R04 §5.2`, `R08 §2.5` |
| `raw T` | `eq` | `现行` | 阶段 2 (`FFI-1`, `P-02`) | `domains.jni` | `T` | `(self, other: raw T)` | `bool` | `—` | `—` | `—` *(按指针地址相等比较，不解引用)* | `R03 §1.2`, `R08 §2.5` |
| `raw T` | `hash` | `现行` | 阶段 2 (`FFI-1`, `P-02`) | `domains.jni` | `T` | `(self)` | `u32` | `—` | `—` | `—` *(按指针地址散列)* | `R03 §1.2`, `R08 §2.5` |
| `raw(mut) T` | `addr` | `现行` | 阶段 2 (`FFI-1`, `P-02`) | `domains.jni` | `T` | `(self)` | `usize` | `—` | `—` | `—` *(读取指针无符号整数地址；纯操作，无需 `mask [Unsafe]`)* | `R08 §2.5` |
| `raw(mut) T` | `cast<U>` | `现行` | 阶段 2 (`FFI-1`, `P-02`) | `domains.jni` | `T, U` | `(self)` | `raw(mut) U` | `—` | `—` | `—` *(类型重解释为 `raw(mut) U`；要求 `U` 满足 `NonView ∨ void`；纯操作，无需 `mask [Unsafe]`)* | `R08 §2.5` |
| `raw(mut) T` | `as_const` | `现行` | 阶段 2 (`FFI-1`, `P-02`) | `domains.jni` | `T` | `(self)` | `raw T` | `—` | `—` | `—` *(显式降级为只读 `raw T`；纯操作，无需 `mask [Unsafe]`)* | `R08 §2.5` |
| `raw(mut) T` | `offset` | `现行` | 阶段 2 (`FFI-1`, `P-02`) | `domains.jni` | `T` | `(self, count: isize)` | `raw(mut) T` | `—` | `—` | `—` *(按 `count * sizeof<T>()` 字节偏移；`T == void` 报 `E0340`；须在词法 `mask [Unsafe]` 块内调用，否则报 `E0611`)* | `R04 §5.2`, `R08 §2.5` |
| `raw(mut) T` | `byte_offset` | `现行` | 阶段 2 (`FFI-1`, `P-02`) | `domains.jni` | `T` | `(self, bytes: isize)` | `raw(mut) T` | `—` | `—` | `—` *(按字节偏移，支持 `raw(mut) void`；须在词法 `mask [Unsafe]` 块内调用，否则报 `E0611`)* | `R04 §5.2`, `R08 §2.5` |
| `raw(mut) T` | `read` | `现行` | 阶段 2 (`FFI-1`, `P-02`) | `domains.jni` | `T` | `(self)` | `T` | `—` | `—` | `—` *(按值复制 `*mp`；要求 `T: TrivialCopy` 且定长，否则报 `E0515` / `E0340`；须在词法 `mask [Unsafe]` 块内调用，否则报 `E0611`)* | `R04 §5.2`, `R08 §2.5` |
| `raw(mut) T` | `write` | `现行` | 阶段 2 (`FFI-1`, `P-02`) | `domains.jni` | `T` | `(self, value: T)` | `void` | `—` | `—` | `—` *(将 `value` 按位写入 `*mp`；要求 `T: TrivialCopy` 且定长，否则报 `E0515` / `E0340`；须在词法 `mask [Unsafe]` 块内调用，否则报 `E0611`)* | `R04 §5.2`, `R08 §2.5` |
| `raw(mut) T` | `eq` | `现行` | 阶段 2 (`FFI-1`, `P-02`) | `domains.jni` | `T` | `(self, other: raw(mut) T)` | `bool` | `—` | `—` | `—` *(按指针地址相等比较，不解引用)* | `R03 §1.2`, `R08 §2.5` |
| `raw(mut) T` | `hash` | `现行` | 阶段 2 (`FFI-1`, `P-02`) | `domains.jni` | `T` | `(self)` | `u32` | `—` | `—` | `—` *(按指针地址散列)* | `R03 §1.2`, `R08 §2.5` |
| `BumpArena` | `new` | `vnext` | 阶段 2 (`S2.3`, `P-21 乙`/`P-35`) | `arena.jni` | `—` | `(cap: isize)` | `BumpArena` | `—` | `—` | `requires cap >= 0` *(首块容量 `cap`，`cap < 0` 或超单次分配上限报可恢复级故障 `BAD_LENGTH`，内存不足报致命级 `OUT_OF_MEMORY`)* | `R11 §1.3`, `R11 §3.4` |
| `BumpArena` | `alloc_str` | `vnext` | 阶段 2 (`S2.3`, `P-07`/`P-35`) | `arena.jni` | `—` | `(self, s: str)` | `arena str` | `—` | `—` | `—` *(只读借用 `self`，按字节复制到域内，返回 `arena str`)* | `R11 §6.5` |
| `BumpArena` | `alloc_slice<T>` | `vnext` | 阶段 2 (`S2.3`, `P-07`/`P-35`) | `arena.jni` | `T: ArenaStorable` | `(self, src: []T)` | `arena []T` | `—` | `—` | `—` *(只读借用 `self`，元素 `T` 须满足 `ArenaStorable`（`R11 §6.2`）；空切片保留所属域 `{ idx, gen }`，返回 `arena []T`)* | `R11 §6.6`, `P-07 §3.3.2` |
| `BumpArena` | `alloc_slice_fill<T>` | `vnext` | 阶段 2 (`S2.3`, `P-07`/`P-35`) | `arena.jni` | `T: ArenaStorable` | `(self, n: isize, fill: T)` | `arena(mut) []T` | `—` | `—` | `requires n >= 0` *(只读借用 `self`，元素 `T` 须满足 `ArenaStorable`（`R11 §6.2`）；`n < 0` 或超单次上限/溢出触发可恢复故障 `BAD_LENGTH`，返回 `arena(mut) []T`)* | `R11 §6.6`, `P-07 §3.3.2` |
| `BumpArena` | `alloc_slice_mut<T>` | `vnext` | 阶段 2 (`S2.3`, `P-07`/`P-35`) | `arena.jni` | `T: ArenaStorable` | `(self, src: []T)` | `arena(mut) []T` | `—` | `—` | `—` *(只读借用 `self`，元素 `T` 须满足 `ArenaStorable`（`R11 §6.2`），返回 `arena(mut) []T`)* | `R11 §6.6`, `P-07 §3.3.2` |
| `BumpArena` | `empty_slice<T>` | `vnext` | 阶段 2 (`S2.3`, `P-07`/`P-35`) | `arena.jni` | `T: ArenaStorable` | `(self)` | `arena(mut) []T` | `—` | `—` | `—` *(只读借用 `self`，元素 `T` 须满足 `ArenaStorable`（`R11 §6.2`）；返回保留 `{ idx, gen }` 的零长非空切片 `arena(mut) []T`，调用点写 `a.empty_slice()`)* | `R11 §6.6`, `P-07 §3.3.2` |
| `arena T` | `get` | `vnext` | 阶段 2 (`S2.3`, `P-07`/`P-21 乙`/`P-35`) | `arena.jni` | `T` | `(self)` | `T ! ArenaError` | `—` | `—` | `—` *(校验空值、`owner_domain == current_domain` 与 `gen` 并查 `active_muts` 冲突；失配返回 `ArenaError.Invalid`，冲突返回 `ArenaError.Borrowed`；直接局部绑定 `val r = p.get()?`、只读实参 `foo(p.get()?)` 与方法接收者 `p.get()?.m(...)` 为原地只读借用并登记 `active_reads` + `KR`，其余值槽位按位复制 `T`)* | `R11 §4.1`, `R11 §4.2`, `P-35` |
| `arena T` | `get_opt` | `vnext` | 阶段 2 (`S2.3`, `P-07`/`P-21 乙`/`P-35`) | `arena.jni` | `T` | `(self)` | `T?` | `—` | `—` | `—` *(同 `get`，失配或借用冲突均返回 `null`)* | `R11 §4.1`, `P-35` |
| `arena T` | `eq` | `vnext` | 阶段 2 (`S2.3`, `P-07`) | `arena.jni` | `T` | `(self, other: arena T)` | `bool` | `—` | `—` | `—` *(按 C15 规范化后比较胖指针身份 `{ idx, gen, obj }`，不读块内存；按内容比较写 `p.get()? == t.get()?` / `*p == *t`)* | `R11 §4.2`, `R03 §1.2` |
| `arena(mut) T` | `get` | `vnext` | 阶段 2 (`S2.3`, `P-07`/`P-21 乙`/`P-35`) | `arena.jni` | `T` | `(self)` | `T ! ArenaError` | `—` | `—` | `—` *(同 `arena T.get`：借用位置原地只读借用并登记 `active_reads` + `KR`，复制位置按位复制 `T`；冲突返回 `ArenaError.Borrowed`)* | `R11 §4.1`, `R11 §4.2`, `P-35` |
| `arena(mut) T` | `get_opt` | `vnext` | 阶段 2 (`S2.3`, `P-07`/`P-21 乙`/`P-35`) | `arena.jni` | `T` | `(self)` | `T?` | `—` | `—` | `—` *(同 `get`，失配或借用冲突均返回 `null`)* | `R11 §4.1`, `P-35` |
| `arena(mut) T` | `get_mut` | `vnext` | 阶段 2 (`S2.3`, `P-07`/`P-21 乙`/`P-35`) | `arena.jni` | `T` | `(self)` | `T ! ArenaError` | `—` | `—` | `—` *(校验后产出局部可写借用绑定，单对象绑定登记入首块头部 `active_muts` 并持 `KR`；失配返回 `ArenaError.Invalid`，与活跃读/写冲突返回 `ArenaError.Borrowed`)* | `R11 §4.1`, `R11 §4.2`, `P-35` |
| `arena(mut) T` | `set` | `vnext` | 阶段 2 (`S2.3`, `P-07`/`P-35`) | `arena.jni` | `T` | `(self, value: T)` | `void ! ArenaError` | `—` | `—` | `—` *(校验并过 `active_reads`/`active_muts` 写检查点后整值覆写，失配返回 `ArenaError.Invalid`，冲突返回 `ArenaError.Borrowed`)* | `R11 §4.2`, `P-07 §3.3.1`, `P-35` |
| `arena(mut) T` | `eq` | `vnext` | 阶段 2 (`S2.3`, `P-07`) | `arena.jni` | `T` | `(self, other: arena(mut) T)` | `bool` | `—` | `—` | `—` *(按 C15 规范化后比较胖指针身份 `{ idx, gen, obj }`)* | `R11 §4.2`, `R03 §1.2` |
| `arena str` | `get` | `vnext` | 阶段 2 (`S2.3`, `P-07`/`P-21 乙`) | `arena.jni` | `—` | `(self)` | `str ! ArenaError` | `—` | `—` | `—` *(校验后借出 `str` 视图并持域读者计数 `KR`，派生视图逃出函数报 `E0328`)* | `R11 §6.5` |
| `arena str` | `get_opt` | `vnext` | 阶段 2 (`S2.3`, `P-07`/`P-21 乙`) | `arena.jni` | `—` | `(self)` | `str?` | `—` | `—` | `—` *(同 `get`，失配返回 `null`)* | `R11 §6.5` |
| `arena str` | `len` | `vnext` | 阶段 2 (`S2.3`, `P-07`) | `arena.jni` | `—` | `(self)` | `isize` | `—` | `—` | `—` *(只读胖指针 `len` 字段，不查表项；空值得 `0`)* | `R11 §6.5` |
| `arena str` | `eq` | `vnext` | 阶段 2 (`S2.3`, `P-07`) | `arena.jni` | `—` | `(self, other: arena str)` | `bool` | `—` | `—` | `—` *(按 C15 规范化后比较胖指针身份 `{ idx, gen, ptr, len }`，不读字节；按内容比较写 `p.get()? == t.get()?` / `*p == *t`)* | `R11 §6.5`, `R03 §1.2` |
| `arena []T` | `get` | `vnext` | 阶段 2 (`S2.3`, `P-07`/`P-21 乙`) | `arena.jni` | `T` | `(self)` | `[]T ! ArenaError` | `—` | `—` | `—` *(校验后借出只读 `[]T` 视图并持域读者计数 `KR`，零警告；派生视图逃出函数报 `E0328`)* | `R11 §6.6` |
| `arena []T` | `get_opt` | `vnext` | 阶段 2 (`S2.3`, `P-07`/`P-21 乙`) | `arena.jni` | `T` | `(self)` | `[]? T` | `—` | `—` | `—` *(同 `get`，失配返回 `null`)* | `R11 §6.6` |
| `arena []T` | `len` | `vnext` | 阶段 2 (`S2.3`, `P-07`) | `arena.jni` | `T` | `(self)` | `isize` | `—` | `—` | `—` *(只读胖指针 `len` 字段，不查表项；空值得 `0`)* | `R11 §6.6` |
| `arena []T` | `at` | `vnext` | 阶段 2 (`S2.3`, `P-07`/`P-35`) | `arena.jni` | `T` | `(self, i: isize)` | `arena T` | `—` | `—` | `requires 0 <= i && i < self.len()` *(校验 `0 <= i < self.len()`，越界触发 `INDEX_OUT_OF_BOUNDS`，零拷贝返回第 `i` 个元素的单对象胖指针 `arena T`)* | `R11 §6.6`, `P-07 §3.3.2` |
| `arena []T` | `eq` | `vnext` | 阶段 2 (`S2.3`, `P-07`) | `arena.jni` | `T` | `(self, other: arena []T)` | `bool` | `—` | `—` | `—` *(按 C15 规范化后比较胖指针身份 `{ idx, gen, ptr, len }`)* | `R11 §6.6`, `R03 §1.2` |
| `arena(mut) []T` | `get` | `vnext` | 阶段 2 (`S2.3`, `P-07`/`P-21 乙`) | `arena.jni` | `T` | `(self)` | `[]T ! ArenaError` | `—` | `—` | `—` *(校验后借出只读 `[]T` 视图并持 `KR`，触发窄化默认警告 `W0306`、可用 `@safe` 消除)* | `R11 §6.6`, `P-07 §3.3.2` |
| `arena(mut) []T` | `get_opt` | `vnext` | 阶段 2 (`S2.3`, `P-07`/`P-21 乙`) | `arena.jni` | `T` | `(self)` | `[]? T` | `—` | `—` | `—` *(同 `get`，失配返回 `null`)* | `R11 §6.6` |
| `arena(mut) []T` | `get_mut` | `vnext` | 阶段 2 (`S2.3`, `P-07`/`P-21 乙`/`P-38`) | `arena.jni` | `T` | `(self)` | `mut []T ! ArenaError` | `—` | `—` | `—` *(校验四表无字节区间重叠后整段登记 `active_slice_muts` 并持 `KR`，返回一等独占可变切片 `mut []T`、`Origin = {arena_local:m@seq}`，原整段 `E0325` 禁令退役，自身写免逐元素检查点)* | `R11 §6.6`, `P-07 §3.3.2`, `P-38` |
| `arena(mut) []T` | `len` | `vnext` | 阶段 2 (`S2.3`, `P-07`) | `arena.jni` | `T` | `(self)` | `isize` | `—` | `—` | `—` *(只读胖指针 `len` 字段，不查表项；空值得 `0`)* | `R11 §6.6` |
| `arena(mut) []T` | `at` | `vnext` | 阶段 2 (`S2.3`, `P-07`/`P-35`) | `arena.jni` | `T` | `(self, i: isize)` | `arena(mut) T` | `—` | `—` | `requires 0 <= i && i < self.len()` *(校验 `0 <= i < self.len()`，越界触发 `INDEX_OUT_OF_BOUNDS`，零拷贝返回第 `i` 个元素的可写单对象胖指针 `arena(mut) T`)* | `R11 §6.6`, `P-07 §3.3.2` |
| `arena(mut) []T` | `eq` | `vnext` | 阶段 2 (`S2.3`, `P-07`) | `arena.jni` | `T` | `(self, other: arena(mut) []T)` | `bool` | `—` | `—` | `—` *(按 C15 规范化后比较胖指针身份 `{ idx, gen, ptr, len }`)* | `R11 §6.6`, `R03 §1.2` |
| *(内建类型查询算符)* | `typeid<T>()` | `现行` | 阶段 1 末 (`P-15`) | `marker.jni` | `T` *(`¬IsView(T)` 且非 `void`/`never`，否则报 `E0340`)* | `()` | `u64` | `—` | `—` | `—` | `R14 §1.5`, `R03 §2.2` |
| *(内建类型查询算符)* | `sizeof<T>()` | `现行` | 阶段 1 末 (`P-15`) | `scalars.jni` | `T` *(完整定长类型，否则报 `E0340`)* | `()` | `usize` | `—` | `—` | `ensures result > 0` | `R14 §1.5`, `R03 §2.2` |
| *(内建类型查询算符)* | `alignof<T>()` | `现行` | 阶段 1 末 (`P-15`) | `scalars.jni` | `T` *(完整定长类型，否则报 `E0340`)* | `()` | `usize` | `—` | `—` | `ensures result > 0` | `R14 §1.5`, `R03 §2.2` |
<!-- BUILTIN_METHODS_END -->
