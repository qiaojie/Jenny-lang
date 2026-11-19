# 扩展卷 10：内建类型、错误与方法登记表 (Builtins Registry)

> **所属层级**：全卷共用汇总表（真值源已按 `P-31` 裁定 `1A` 倒转为 [`library/builtin/*.jni`](../../../../library/builtin/)；与 `next/00` 文法、`next/08` 诊断码、`next/09` 属性并列为四大单一真值源）
> **成熟度**：**现行**（表中标 `现行` 的条目为已放开条目；标 `vnext` 的条目随对应切片升现行）
> **生成与门禁**：`node src/jenny.ts builtin-sync`（从手改真值源 `library/builtin/{marker,scalars,string,vec,slots,domains}.jni` 解析，生成编译器内建表 `compiler/src/sema/builtins.gen.ts` 并自动回填本卷 `<!-- BUILTIN_*_START/END -->` 标记内的汇总表）/ `node src/jenny.ts builtin-check`（对 `library/builtin/*.jni` 执行 `rd_parser.ts` 零特例解析、`@builtin` 封闭 Schema / `drops` / `FaultCode` 校验，并校验 `builtins.gen.ts` 与本卷表格 100% 一致）

---

## 0. 定位与登记纪律

1. **第四单一真值源（`P-31` 裁定 `1A`）**：[`library/builtin/{marker,scalars,string,vec,slots,domains}.jni`](../../../../library/builtin/) 是 Jenny **第 0 层语言内建层（`builtin`）** 全部类型、构造器、平台字长透明别名（`isize`/`usize`）、标量类型集别名（`SignedInt`..`Numeric`）、标记特征、具名错误、原语关联常量与内建方法的**唯一手改真值源**（`void`、`never` 与匿名元组 `(T1, T2, ...)` 无 `StructDecl`，由同步器固定登记）。本卷各节 `<!-- BUILTIN_*_START/END -->` 起止标记内的表格由 `builtin-sync` 自动回填，**严禁手改表格行**；标记之外的散文段落（卷首引言、§0 管线规则、§2 复合错误码公式、§3 标量常量与 `std.math` 分工等）由规范作者直接在卷中手写维护。
2. **单源双出，零重复维护（`P-31` 倒转 `P-14`/`P-17` 方向）**：
   * **唯一手改源**：`library/builtin/{marker,scalars,string,vec,slots,domains}.jni`，携带受控封闭 `@builtin(...)` 元数据属性与合法 `pub const` 初值 `= Expr`；
   * **产物 1（编译器检验规则表）**：`compiler/src/sema/builtins.gen.ts`，供 `resolver`、`predicates`、`verify/borrow_cfg/types`、`decl_check`、`ownership_checker`、`handle_builtins` 与 `backend/js/gen` 直接读取；
   * **产物 2（本卷自动回填汇总表）**：`docs/design/specs/next/10_builtins_registry.md` 起止标记内的四张汇总表；
   * **门禁校验**：`node src/jenny.ts builtin-check` 对 `library/builtin/*.jni` 中所有代码块执行 `rd_parser.ts`（`allowBuiltinAttr: true`）零语法错误验证与 `@builtin` 封闭 Schema 校验、`FaultCode` 与 `next/08` §4 `PANIC_LEVELS` 的 1:1 对账、可变容器 `drops` 完备性校验，并校验 `builtins.gen.ts` 与本卷表格字节级一致。严禁手改任一生成物。
3. **两层边界铁律（`builtin` vs `std`）**：
   * `builtin` 层符号在所有 `.jn` / `.jni` 编译单元（含无 `Tapestry.toml` 的单文件模式与多模块包模式）中**无条件全局可见**，无需 `import`，内部属主标识为保留串 `"<builtin>"`；用户代码严禁使用 `@builtin(...)` 属性（违者报 **`E0112_UNKNOWN_ATTRIBUTE`**）；
   * 用户顶层声明与全局预置的 `builtin` 类型、类型别名、特征或内建错误重名时，报 **`E0317_DUPLICATE_NAME`**；
   * 用户包对名义内建类型（`Vec`、`String`、`SlotBuf`、`SlotPut`、`Range`、`RangeInclusive`、`Ordering`、`FaultCode`、`AnyError`、`BoundsError`、`CastError`、`StrError`）编写固有 `impl`、或手动 `impl` 五大自动标记特征（`TrivialCopy`、`SharedValue`、`UniqueMove`、`Send`、`Sync`）时，报 **`E0513_ORPHAN_IMPL`**；对关键字原语或切片（`i64`、`str`、`[]T`）编写固有 `impl` 在语法层报 **`E0105_PARSE_ERROR`**；
   * 用户包**允许**为任何内建类型（含名义类型、标量、切片）实现本包自定义的 `trait`（如 `impl MyTrait for Vec<i64>`、`impl MyTrait for i64`；构造目标 `[2]i32`、`[]i32`、`(i32, i32)` 等按 [next/01 §1.5](../next/01_traits_and_generics.md) IT-1/IT-2 判定良构与实例适用性）。
4. **机器生成 Schema 与阶段过滤规则**：
   * 阶段与文档溯源信息由 `.jni` 声明上的 `@builtin(..., stage = "mvp" | "vnext", since = "...", spec = "...")` 给出（`stage` 缺省 `"mvp"`）：`domains.jni` 中 S2.2 已放开条目（`OwnedHandle` / `WeakHandle` / `BorrowGuard` / `BorrowMutGuard` / `HandleError` 及 8 个句柄方法）标 `stage = "mvp"`、`since = "阶段 2 (...)"`（其句柄方法导出为 `STAGE2_HANDLE_METHODS`），尚未放开条目（如 `ArenaError`）标 `stage = "vnext"`；
   * **`drops` 析构责任标注**（P-20 §3.4、P-31 §3.1，核心规则见 [core/04 §5.2](../core/04_errors_and_effects.md) 的 `DropEff`）：元素可能 `NeedsDrop` 的内建容器（`Vec<T>`、`SlotBuf<T>`、`Nullable<T>`）的每个 `mut self` 方法必须在 `.jni` 上标注 `@builtin(method_meta, drops = "T" | "none")`，`builtin-sync` 回填表 4 时自动渲染为 `` `drops(T)` `` / `` `drops(—)` ``，漏写由 `builtin-check` 拒绝；标记不进入生成物的 `requires` / `ensures` 契约；
   * `isize` 与 `usize` 作为 `@builtin(target_alias)` 平台字长透明类型别名，由 `builtin-sync` 自动从 `i64`/`u64` 继承全部常量与非定宽字节序方法。

---

## 1. 表 1：内建类型、契约与类型构造器登记表 (`BUILTIN_TYPES`)

<!-- BUILTIN_TYPES_START -->
| 名称 | 状态 | 实施阶段 / 依赖提案 | 蓝图文件 | 内建类别 (`kind`) | 所有权分类 (`ownership`) | 布局概要 (`layout`) | 编译器内建约束 | 定义处 |
| :--- | :---: | :---: | :--- | :--- | :--- | :--- | :--- | :--- |
| `void`, `never` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `keyword_primitive` | `TrivialCopy` | `0B (保留字原语)` | 全局保留字单元/底类型（不生成 `StructDecl`） | `core/01 §1` |
| `(T1, T2, ...)` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `type_ctor` | `Structural(T1, T2, ...)` | `栈内联积类型` | 匿名元组构造器（至少两项，`.0`/`.1` 访问） | `core/01 §7`, `core/01 §8` |
| `TrivialCopy` | `现行` | 阶段 1 (MVP) | `marker.jni` | `marker_trait` | `—` | `—` | — | `core/01 §8` |
| `SharedValue` | `现行` | 阶段 1 (MVP) | `marker.jni` | `marker_trait` | `—` | `—` | — | `core/01 §8` |
| `UniqueMove` | `现行` | 阶段 1 (MVP) | `marker.jni` | `marker_trait` | `—` | `—` | — | `core/01 §8` |
| `Send` | `现行` | 阶段 1 (MVP) | `marker.jni` | `marker_trait` | `—` | `—` | — | `core/01 §8` |
| `Sync` | `现行` | 阶段 1 (MVP) | `marker.jni` | `marker_trait` | `—` | `—` | — | `core/01 §8` |
| `Ordering` | `现行` | 阶段 1 (MVP) | `marker.jni` | `builtin_enum` | `TrivialCopy` | `enum` | — | `core/01 §8` |
| `FaultCode` | `现行` | 阶段 1 (MVP) | `marker.jni` | `builtin_enum` | `TrivialCopy` | `enum` | — | `core/01 §8` |
| `Eq` | `现行` | 阶段 1 (MVP) | `marker.jni` | `builtin_trait` | `—` | `—` | — | `core/01 §8` |
| `Ord` | `现行` | 阶段 1 (MVP) | `marker.jni` | `builtin_trait` | `—` | `—` | — | `core/01 §8` |
| `Hash` | `现行` | 阶段 1 (MVP) | `marker.jni` | `builtin_trait` | `—` | `—` | — | `core/01 §8` |
| `Default` | `现行` | 阶段 1 (MVP) | `marker.jni` | `builtin_trait` | `—` | `—` | — | `core/01 §8` |
| `Clone` | `现行` | 阶段 1 (MVP) | `marker.jni` | `builtin_trait` | `—` | `—` | — | `core/01 §8` |
| `BoundsError` | `现行` | 阶段 1 (MVP) | `marker.jni` | `builtin_error` | `TrivialCopy` | `Tier-1 无载荷错误 (16B)` | — | `core/01 §8` |
| `CastError` | `现行` | 阶段 1 (MVP) | `marker.jni` | `builtin_error` | `TrivialCopy` | `Tier-1 无载荷错误 (16B)` | — | `core/01 §8` |
| `AnyError` | `现行` | 阶段 1 (MVP) | `marker.jni` | `error_root` | `UniqueMove ∧ NeedsDrop` | `fields` | — | `core/01 §8` |
| `ErrorValue` | `现行` | 阶段 1 (MVP) | `marker.jni` | `error_base` | `—` | `—` | — | `core/01 §8` |
| `ChainedError` | `现行` | 阶段 1 (MVP) | `marker.jni` | `error_base` | `—` | `—` | — | `core/01 §8` |
| `T ! E`, `Result<T, E>` | `现行` | 阶段 1 (MVP) | `marker.jni` | `type_ctor` | `Structural` | `result(T, E)` | — | `core/01 §8` |
| `dyn Trait`, `DynObject<Trait>` | `现行` | 阶段 1 (MVP) | `marker.jni` | `type_ctor` | `View` | `fields` | — | `core/01 §8` |
| `isize` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `target_alias` | `TrivialCopy` | `target_32 = i32, target_64 = i64` | — | `core/01 §1` |
| `usize` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `target_alias` | `TrivialCopy` | `target_32 = u32, target_64 = u64` | — | `core/01 §1` |
| `SignedInt` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `type_set` | `—` | `—` | — | `core/01 §1` |
| `UnsignedInt` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `type_set` | `—` | `—` | — | `core/01 §1` |
| `Int` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `type_set` | `—` | `—` | — | `core/01 §1` |
| `Float` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `type_set` | `—` | `—` | — | `core/01 §1` |
| `Numeric` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `type_set` | `—` | `—` | — | `core/01 §1` |
| `i8` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `scalar` | `TrivialCopy` | `scalar(1)` | — | `core/01 §1` |
| `i16` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `scalar` | `TrivialCopy` | `scalar(2)` | — | `core/01 §1` |
| `i32` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `scalar` | `TrivialCopy` | `scalar(4)` | — | `core/01 §1` |
| `i64` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `scalar` | `TrivialCopy` | `scalar(8)` | — | `core/01 §1` |
| `u8` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `scalar` | `TrivialCopy` | `scalar(1)` | — | `core/01 §1` |
| `u16` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `scalar` | `TrivialCopy` | `scalar(2)` | — | `core/01 §1` |
| `u32` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `scalar` | `TrivialCopy` | `scalar(4)` | — | `core/01 §1` |
| `u64` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `scalar` | `TrivialCopy` | `scalar(8)` | — | `core/01 §1` |
| `f32` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `scalar` | `TrivialCopy` | `scalar(4)` | — | `core/01 §1` |
| `f64` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `scalar` | `TrivialCopy` | `scalar(8)` | — | `core/01 §1` |
| `bool` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `scalar` | `TrivialCopy` | `scalar(1)` | — | `core/01 §1` |
| `char` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `scalar` | `TrivialCopy` | `scalar(4)` | — | `core/01 §1` |
| `ptr<T>` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `pointer_primitive` | `TrivialCopy` | `fields` | — | `core/01 §1` |
| `[]T`, `Slice<T>` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `type_ctor` | `View` | `fields` | — | `core/01 §1` |
| `[N]T`, `Array<T, const N: isize>` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `type_ctor` | `Structural` | `array(T, N)` | — | `core/01 §1` |
| `T?`, `Nullable<T>` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `type_ctor` | `Structural` | `nullable(T)` | — | `core/01 §1` |
| `heap T`, `HeapBox<T>` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `ref_ctor` | `UniqueMove ∧ NeedsDrop` | `fields` | — | `core/01 §1` |
| `Range<T>` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `builtin_struct` | `Structural` | `fields` | — | `core/01 §1` |
| `RangeInclusive<T>` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `builtin_struct` | `Structural` | `fields` | — | `core/01 §1` |
| `StrError` | `现行` | 阶段 1 (MVP) | `string.jni` | `builtin_error` | `TrivialCopy` | `Tier-1 无载荷错误 (16B)` | — | `surface/03 §4` |
| `String` | `现行` | 阶段 1 (MVP) | `string.jni` | `opaque_struct` | `SharedValue ∧ NeedsDrop` | `fields` | — | `surface/03 §4` |
| `str` | `现行` | 阶段 1 (MVP) | `string.jni` | `view` | `View` | `fields` | — | `surface/03 §4` |
| `literal` | `现行` | 阶段 1 (MVP) | `string.jni` | `literal_str` | `TrivialCopy` | `fields` | — | `surface/03 §4` |
| `Vec<T>` | `现行` | 阶段 1 (MVP) | `vec.jni` | `opaque_struct` | `UniqueMove ∧ NeedsDrop` | `fields` | — | `surface/03 §2` |
| `SlotPut<T>` | `现行` | 阶段 1 (MVP) | `slots.jni` | `builtin_enum` | `Structural` | `enum` | — | `surface/03 §3` |
| `SlotBuf<T>` | `现行` | 阶段 1 (MVP) | `slots.jni` | `opaque_struct` | `UniqueMove ∧ NeedsDrop` | `fields` | — | `surface/03 §3` |
| `handle(own) T`, `OwnedHandle<T>` | `现行` | 阶段 2 (`S2.2`, `P-20`) | `domains.jni` | `ref_ctor` | `UniqueMove ∧ NeedsDrop` | `fields` | — | `next/05 §1–§2`, `P-20` |
| `handle T`, `WeakHandle<T>` | `现行` | 阶段 2 (`S2.2`, `P-20`) | `domains.jni` | `ref_ctor` | `TrivialCopy` | `fields` | — | `next/05 §1–§2`, `P-20` |
| `borrow T`, `BorrowGuard<T>` | `现行` | 阶段 2 (`S2.2`) | `domains.jni` | `ref_ctor` | `UniqueMove ∧ NeedsDrop` | `fields` | — | `next/05 §4`, `P-20` |
| `borrow(mut) T`, `BorrowMutGuard<T>` | `现行` | 阶段 2 (`S2.2`) | `domains.jni` | `ref_ctor` | `UniqueMove ∧ NeedsDrop` | `fields` | — | `next/05 §4`, `P-20` |
| `ArenaError` | `vnext` | 阶段 2 (`S2.3`) | `domains.jni` | `builtin_error` | `TrivialCopy` | `Tier-1 无载荷错误 (16B)` | — | `next/04 §4.1` |
| `HandleError` | `现行` | 阶段 2 (`S2.2`) | `domains.jni` | `builtin_error` | `TrivialCopy` | `Tier-1 无载荷错误 (16B)` | — | `next/05 §3` |
<!-- BUILTIN_TYPES_END -->

---

## 2. 表 2：内建具名错误与 64 位复合错误码登记表 (`BUILTIN_ERRORS`)

按 `core/04 §1.1` 第 2 条，每个内建错误变体的 64 位判别码为 `(fnv1a_32(typeKey) << 32) | fnv1a_32(variantKey)`（解释为有符号二补数 `i64`）：

<!-- BUILTIN_ERRORS_START -->
| 错误名 | 状态 | 实施阶段 / 依赖提案 | 蓝图文件 | 变体列表 (`variantKey`) | 高 32 位类型哈希键 (`typeKey`) | 低 32 位变体哈希键 (`variantKey`) | 定义处 |
| :--- | :---: | :---: | :--- | :--- | :--- | :--- | :--- |
| `BoundsError` | `现行` | 阶段 1 (MVP) | `marker.jni` | `OutOfBounds` | `"builtin.BoundsError"` | `"OutOfBounds"` | `core/01 §8` |
| `CastError` | `现行` | 阶段 1 (MVP) | `marker.jni` | `OutOfRange` | `"builtin.CastError"` | `"OutOfRange"` | `core/01 §8` |
| `StrError` | `现行` | 阶段 1 (MVP) | `string.jni` | `InvalidUtf8Boundary`, `OutOfBounds`, `DynamicLiteralPoolDisabled` | `"builtin.StrError"` | 各变体名原串 | `surface/03 §4` |
| `ArenaError` | `vnext` | 阶段 2 (`S2.3`) | `domains.jni` | `Invalid`, `BrandMismatch` | `"builtin.ArenaError"` | 各变体名原串 | `next/04 §4.1` |
| `HandleError` | `现行` | 阶段 2 (`S2.2`) | `domains.jni` | `Invalid`, `Borrowed` | `"builtin.HandleError"` | 各变体名原串 | `next/05 §3` |
<!-- BUILTIN_ERRORS_END -->

---

## 3. 表 3：内建定宽原语关联常量登记表 (`BUILTIN_CONSTS`)

12 个定宽标量原语（`i8`..`u64`、`f32`、`f64`、`bool`、`char`）与 2 个平台字长透明别名（`isize`、`usize`）在词法层均为普通标识符 `ident`（`next/00 §1.2`），`<Scalar>.<CONST>` 在表达式中解析为 `FieldExpr`（关联常量访问），与承载数学超越常数（`PI`/`TAU`/`E`）的 `std.math` 正交分离。`isize` 与 `usize` 经 `@builtin(target_alias)` 自动继承目标定宽整数（64 位下 `i64`/`u64`，32 位下 `i32`/`u32`）的 `MIN`、`MAX`、`BITS` 常量；以下 44 个定宽标量常量均携带合法的编译期常量表达式初值 `= Expr`：

<!-- BUILTIN_CONSTS_START -->
| 宿主原语类型 | 关联常量名 | 状态 | 实施阶段 / 依赖提案 | 蓝图文件 | 常量类型 | 初值表达式 (`= Expr`) | 定义处 |
| :--- | :--- | :---: | :---: | :--- | :---: | :--- | :--- |
| `i8` | `MIN` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `i8` | `= -128` | `core/01 §1` |
| `i8` | `MAX` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `i8` | `= 127` | `core/01 §1` |
| `i8` | `BITS` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `u32` | `= 8` | `core/01 §1` |
| `i16` | `MIN` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `i16` | `= -32768` | `core/01 §1` |
| `i16` | `MAX` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `i16` | `= 32767` | `core/01 §1` |
| `i16` | `BITS` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `u32` | `= 16` | `core/01 §1` |
| `i32` | `MIN` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `i32` | `= -2147483648` | `core/01 §1` |
| `i32` | `MAX` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `i32` | `= 2147483647` | `core/01 §1` |
| `i32` | `BITS` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `u32` | `= 32` | `core/01 §1` |
| `i64` | `MIN` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `i64` | `= -9223372036854775807 - 1` | `core/01 §1` |
| `i64` | `MAX` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `i64` | `= 9223372036854775807` | `core/01 §1` |
| `i64` | `BITS` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `u32` | `= 64` | `core/01 §1` |
| `u8` | `MIN` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `u8` | `= 0` | `core/01 §1` |
| `u8` | `MAX` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `u8` | `= 255` | `core/01 §1` |
| `u8` | `BITS` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `u32` | `= 8` | `core/01 §1` |
| `u16` | `MIN` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `u16` | `= 0` | `core/01 §1` |
| `u16` | `MAX` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `u16` | `= 65535` | `core/01 §1` |
| `u16` | `BITS` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `u32` | `= 16` | `core/01 §1` |
| `u32` | `MIN` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `u32` | `= 0` | `core/01 §1` |
| `u32` | `MAX` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `u32` | `= 4294967295` | `core/01 §1` |
| `u32` | `BITS` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `u32` | `= 32` | `core/01 §1` |
| `u64` | `MIN` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `u64` | `= 0` | `core/01 §1` |
| `u64` | `MAX` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `u64` | `= ~0` | `core/01 §1` |
| `u64` | `BITS` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `u32` | `= 64` | `core/01 §1` |
| `f32` | `MIN` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `f32` | `= -3.40282347e+38` | `core/01 §1` |
| `f32` | `MAX` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `f32` | `= 3.40282347e+38` | `core/01 §1` |
| `f32` | `MIN_POSITIVE` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `f32` | `= 1.17549435e-38` | `core/01 §1` |
| `f32` | `EPSILON` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `f32` | `= 1.19209290e-7` | `core/01 §1` |
| `f32` | `INFINITY` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `f32` | `= (1.0 / 0.0).as<f32>()` | `core/01 §1` |
| `f32` | `NEG_INFINITY` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `f32` | `= (-1.0 / 0.0).as<f32>()` | `core/01 §1` |
| `f32` | `NAN` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `f32` | `= (0.0 / 0.0).as<f32>()` | `core/01 §1` |
| `f32` | `BITS` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `u32` | `= 32` | `core/01 §1` |
| `f64` | `MIN` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `f64` | `= -1.7976931348623157e+308` | `core/01 §1` |
| `f64` | `MAX` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `f64` | `= 1.7976931348623157e+308` | `core/01 §1` |
| `f64` | `MIN_POSITIVE` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `f64` | `= 2.2250738585072014e-308` | `core/01 §1` |
| `f64` | `EPSILON` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `f64` | `= 2.2204460492503131e-16` | `core/01 §1` |
| `f64` | `INFINITY` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `f64` | `= 1.0 / 0.0` | `core/01 §1` |
| `f64` | `NEG_INFINITY` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `f64` | `= -1.0 / 0.0` | `core/01 §1` |
| `f64` | `NAN` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `f64` | `= 0.0 / 0.0` | `core/01 §1` |
| `f64` | `BITS` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `u32` | `= 64` | `core/01 §1` |
| `char` | `MIN` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `char` | `= '\0'` | `core/01 §1` |
| `char` | `MAX` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `char` | `= '\u{10FFFF}'` | `core/01 §1` |
| `char` | `REPLACEMENT_CHAR` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `char` | `= '\u{FFFD}'` | `core/01 §1` |
| `char` | `BITS` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `u32` | `= 32` | `core/01 §1` |
<!-- BUILTIN_CONSTS_END -->

---

## 4. 表 4：内建关联函数与实例方法全量登记表 (`BUILTIN_METHODS` & `BUILTIN_FUNCS`)

<!-- BUILTIN_METHODS_START -->
| 宿主类型 | 方法/关联函数 | 状态 | 实施阶段 / 依赖提案 | 蓝图文件 | 类型参数 | 形参列表（含模态） | 返回类型与错误通道 | `retView` | `形态` | 契约子句（`requires` / `ensures` / `drops`） | 规范出处 |
| :--- | :--- | :---: | :---: | :--- | :---: | :--- | :--- | :---: | :---: | :--- | :--- |
| `FaultCode` | `name` | `现行` | 阶段 1 (MVP) | `marker.jni` | `—` | `(self)` | `str` | `—` | `—` | `—` | `core/01 §8` |
| `Eq` *(trait)* | `eq` | `现行` | 阶段 1 (MVP) | `marker.jni` | `—` | `(self, other: Self)` | `bool` | `—` | `—` | `—` | `core/01 §8` |
| `Ord` *(trait)* | `cmp` | `现行` | 阶段 1 (MVP) | `marker.jni` | `—` | `(self, other: Self)` | `Ordering` | `—` | `—` | `—` | `core/01 §8` |
| `Hash` *(trait)* | `hash` | `现行` | 阶段 1 (MVP) | `marker.jni` | `—` | `(self)` | `u64` | `—` | `—` | `—` | `core/01 §8` |
| `Default` *(trait)* | `default` | `现行` | 阶段 1 (MVP) | `marker.jni` | `—` | `()` | `Self` | `—` | `—` | `—` | `core/01 §8` |
| `Clone` *(trait)* | `clone` | `现行` | 阶段 1 (MVP) | `marker.jni` | `—` | `(self)` | `Self` | `—` | `—` | `—` | `core/01 §8` |
| `AnyError` | `error_code` | `现行` | 阶段 1 (MVP) | `marker.jni` | `—` | `(self)` | `i64` | `—` | `—` | `—` | `core/01 §8` |
| `AnyError` | `message` | `现行` | 阶段 1 (MVP) | `marker.jni` | `—` | `(self)` | `String` | `—` | `—` | `—` | `core/01 §8` |
| `AnyError` | `format` | `现行` | 阶段 1 (MVP) | `marker.jni` | `—` | `(self)` | `String` | `—` | `—` | `—` | `core/01 §8` |
| 全体具名 `error`（无条件合成） | `error_code` | `现行` | 阶段 1 (MVP) | `marker.jni` | `—` | `(self)` | `i64` | `—` | `—` | `—` | `core/01 §8` |
| 全体具名 `error`（无条件合成） | `variant_name` | `现行` | 阶段 1 (MVP) | `marker.jni` | `—` | `(self)` | `str` | `—` | `—` | `—` | `core/01 §8` |
| 全体具名 `error`（无条件合成） | `message` | `现行` | 阶段 1 (MVP) | `marker.jni` | `—` | `(self)` | `String` | `—` | `—` | `—` | `core/01 §8` |
| 全体具名 `error`（无条件合成） | `declared_message` | `现行` | 阶段 1 (MVP) | `marker.jni` | `—` | `(self)` | `String` | `—` | `—` | `—` | `core/01 §8` |
| 全体具名 `error`（无条件合成） | `format` | `现行` | 阶段 1 (MVP) | `marker.jni` | `—` | `(self)` | `String` | `—` | `—` | `—` | `core/01 §8` |
| 全体具名 `error`（无条件合成） | `to_any_error` | `现行` | 阶段 1 (MVP) | `marker.jni` | `—` | `(own self)` | `AnyError` | `—` | `—` | `—` | `core/01 §8` |
| 含 `parent` 字段的 `error`（条件合成） | `into_parent` | `现行` | 阶段 1 (MVP) | `marker.jni` | `—` | `(own self)` | `AnyError` | `—` | `—` | `—` | `core/01 §8` |
| `dyn Trait` / `heap dyn Trait` / `gc dyn Trait` | `dyn_type_id` | `现行` | 阶段 1 (MVP) | `marker.jni` | `—` | `(self)` | `u64` | `—` | `—` | `—` | `core/01 §8` |
| `i8` | `to_string` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `String` | `—` | `—` | `—` | `core/01 §1` |
| `i8` | `as<U>` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `U` | `(self)` | `U` | `—` | `—` | `—` | `core/01 §1` |
| `i8` | `try_as<U>` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `U` | `(self)` | `U ! CastError` | `—` | `—` | `—` | `core/01 §1` |
| `i8` | `wrapping_add` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i8)` | `i8` | `—` | `—` | `—` | `core/01 §1` |
| `i8` | `wrapping_sub` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i8)` | `i8` | `—` | `—` | `—` | `core/01 §1` |
| `i8` | `wrapping_mul` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i8)` | `i8` | `—` | `—` | `—` | `core/01 §1` |
| `i8` | `wrapping_neg` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `i8` | `—` | `—` | `—` | `core/01 §1` |
| `i8` | `wrapping_shl` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `i8` | `—` | `—` | `—` | `core/01 §1` |
| `i8` | `wrapping_shr` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `i8` | `—` | `—` | `—` | `core/01 §1` |
| `i8` | `saturating_add` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i8)` | `i8` | `—` | `—` | `—` | `core/01 §1` |
| `i8` | `saturating_sub` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i8)` | `i8` | `—` | `—` | `—` | `core/01 §1` |
| `i8` | `saturating_mul` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i8)` | `i8` | `—` | `—` | `—` | `core/01 §1` |
| `i8` | `checked_add` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i8)` | `i8?` | `—` | `—` | `—` | `core/01 §1` |
| `i8` | `checked_sub` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i8)` | `i8?` | `—` | `—` | `—` | `core/01 §1` |
| `i8` | `checked_mul` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i8)` | `i8?` | `—` | `—` | `—` | `core/01 §1` |
| `i8` | `checked_div` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i8)` | `i8?` | `—` | `—` | `—` | `core/01 §1` |
| `i8` | `checked_rem` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i8)` | `i8?` | `—` | `—` | `—` | `core/01 §1` |
| `i8` | `checked_neg` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `i8?` | `—` | `—` | `—` | `core/01 §1` |
| `i8` | `checked_shl` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `i8?` | `—` | `—` | `—` | `core/01 §1` |
| `i8` | `checked_shr` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `i8?` | `—` | `—` | `—` | `core/01 §1` |
| `i16` | `to_string` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `String` | `—` | `—` | `—` | `core/01 §1` |
| `i16` | `as<U>` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `U` | `(self)` | `U` | `—` | `—` | `—` | `core/01 §1` |
| `i16` | `try_as<U>` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `U` | `(self)` | `U ! CastError` | `—` | `—` | `—` | `core/01 §1` |
| `i16` | `wrapping_add` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i16)` | `i16` | `—` | `—` | `—` | `core/01 §1` |
| `i16` | `wrapping_sub` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i16)` | `i16` | `—` | `—` | `—` | `core/01 §1` |
| `i16` | `wrapping_mul` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i16)` | `i16` | `—` | `—` | `—` | `core/01 §1` |
| `i16` | `wrapping_neg` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `i16` | `—` | `—` | `—` | `core/01 §1` |
| `i16` | `wrapping_shl` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `i16` | `—` | `—` | `—` | `core/01 §1` |
| `i16` | `wrapping_shr` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `i16` | `—` | `—` | `—` | `core/01 §1` |
| `i16` | `saturating_add` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i16)` | `i16` | `—` | `—` | `—` | `core/01 §1` |
| `i16` | `saturating_sub` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i16)` | `i16` | `—` | `—` | `—` | `core/01 §1` |
| `i16` | `saturating_mul` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i16)` | `i16` | `—` | `—` | `—` | `core/01 §1` |
| `i16` | `checked_add` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i16)` | `i16?` | `—` | `—` | `—` | `core/01 §1` |
| `i16` | `checked_sub` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i16)` | `i16?` | `—` | `—` | `—` | `core/01 §1` |
| `i16` | `checked_mul` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i16)` | `i16?` | `—` | `—` | `—` | `core/01 §1` |
| `i16` | `checked_div` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i16)` | `i16?` | `—` | `—` | `—` | `core/01 §1` |
| `i16` | `checked_rem` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i16)` | `i16?` | `—` | `—` | `—` | `core/01 §1` |
| `i16` | `checked_neg` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `i16?` | `—` | `—` | `—` | `core/01 §1` |
| `i16` | `checked_shl` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `i16?` | `—` | `—` | `—` | `core/01 §1` |
| `i16` | `checked_shr` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `i16?` | `—` | `—` | `—` | `core/01 §1` |
| `i16` | `to_le_bytes` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `[2]u8` | `—` | `—` | `—` | `core/01 §1` |
| `i16` | `to_be_bytes` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `[2]u8` | `—` | `—` | `—` | `core/01 §1` |
| `i16` | `from_le_bytes` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(b: [2]u8)` | `i16` | `—` | `—` | `—` | `core/01 §1` |
| `i16` | `from_be_bytes` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(b: [2]u8)` | `i16` | `—` | `—` | `—` | `core/01 §1` |
| `i16` | `swap_bytes` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `i16` | `—` | `—` | `—` | `core/01 §1` |
| `i32` | `to_string` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `String` | `—` | `—` | `—` | `core/01 §1` |
| `i32` | `as<U>` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `U` | `(self)` | `U` | `—` | `—` | `—` | `core/01 §1` |
| `i32` | `try_as<U>` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `U` | `(self)` | `U ! CastError` | `—` | `—` | `—` | `core/01 §1` |
| `i32` | `wrapping_add` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i32)` | `i32` | `—` | `—` | `—` | `core/01 §1` |
| `i32` | `wrapping_sub` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i32)` | `i32` | `—` | `—` | `—` | `core/01 §1` |
| `i32` | `wrapping_mul` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i32)` | `i32` | `—` | `—` | `—` | `core/01 §1` |
| `i32` | `wrapping_neg` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `i32` | `—` | `—` | `—` | `core/01 §1` |
| `i32` | `wrapping_shl` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `i32` | `—` | `—` | `—` | `core/01 §1` |
| `i32` | `wrapping_shr` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `i32` | `—` | `—` | `—` | `core/01 §1` |
| `i32` | `saturating_add` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i32)` | `i32` | `—` | `—` | `—` | `core/01 §1` |
| `i32` | `saturating_sub` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i32)` | `i32` | `—` | `—` | `—` | `core/01 §1` |
| `i32` | `saturating_mul` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i32)` | `i32` | `—` | `—` | `—` | `core/01 §1` |
| `i32` | `checked_add` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i32)` | `i32?` | `—` | `—` | `—` | `core/01 §1` |
| `i32` | `checked_sub` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i32)` | `i32?` | `—` | `—` | `—` | `core/01 §1` |
| `i32` | `checked_mul` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i32)` | `i32?` | `—` | `—` | `—` | `core/01 §1` |
| `i32` | `checked_div` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i32)` | `i32?` | `—` | `—` | `—` | `core/01 §1` |
| `i32` | `checked_rem` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i32)` | `i32?` | `—` | `—` | `—` | `core/01 §1` |
| `i32` | `checked_neg` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `i32?` | `—` | `—` | `—` | `core/01 §1` |
| `i32` | `checked_shl` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `i32?` | `—` | `—` | `—` | `core/01 §1` |
| `i32` | `checked_shr` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `i32?` | `—` | `—` | `—` | `core/01 §1` |
| `i32` | `to_le_bytes` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `[4]u8` | `—` | `—` | `—` | `core/01 §1` |
| `i32` | `to_be_bytes` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `[4]u8` | `—` | `—` | `—` | `core/01 §1` |
| `i32` | `from_le_bytes` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(b: [4]u8)` | `i32` | `—` | `—` | `—` | `core/01 §1` |
| `i32` | `from_be_bytes` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(b: [4]u8)` | `i32` | `—` | `—` | `—` | `core/01 §1` |
| `i32` | `swap_bytes` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `i32` | `—` | `—` | `—` | `core/01 §1` |
| `i64` | `to_string` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `String` | `—` | `—` | `—` | `core/01 §1` |
| `i64` | `as<U>` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `U` | `(self)` | `U` | `—` | `—` | `—` | `core/01 §1` |
| `i64` | `try_as<U>` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `U` | `(self)` | `U ! CastError` | `—` | `—` | `—` | `core/01 §1` |
| `i64` | `wrapping_add` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i64)` | `i64` | `—` | `—` | `—` | `core/01 §1` |
| `i64` | `wrapping_sub` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i64)` | `i64` | `—` | `—` | `—` | `core/01 §1` |
| `i64` | `wrapping_mul` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i64)` | `i64` | `—` | `—` | `—` | `core/01 §1` |
| `i64` | `wrapping_neg` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `i64` | `—` | `—` | `—` | `core/01 §1` |
| `i64` | `wrapping_shl` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `i64` | `—` | `—` | `—` | `core/01 §1` |
| `i64` | `wrapping_shr` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `i64` | `—` | `—` | `—` | `core/01 §1` |
| `i64` | `saturating_add` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i64)` | `i64` | `—` | `—` | `—` | `core/01 §1` |
| `i64` | `saturating_sub` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i64)` | `i64` | `—` | `—` | `—` | `core/01 §1` |
| `i64` | `saturating_mul` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i64)` | `i64` | `—` | `—` | `—` | `core/01 §1` |
| `i64` | `checked_add` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i64)` | `i64?` | `—` | `—` | `—` | `core/01 §1` |
| `i64` | `checked_sub` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i64)` | `i64?` | `—` | `—` | `—` | `core/01 §1` |
| `i64` | `checked_mul` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i64)` | `i64?` | `—` | `—` | `—` | `core/01 §1` |
| `i64` | `checked_div` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i64)` | `i64?` | `—` | `—` | `—` | `core/01 §1` |
| `i64` | `checked_rem` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i64)` | `i64?` | `—` | `—` | `—` | `core/01 §1` |
| `i64` | `checked_neg` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `i64?` | `—` | `—` | `—` | `core/01 §1` |
| `i64` | `checked_shl` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `i64?` | `—` | `—` | `—` | `core/01 §1` |
| `i64` | `checked_shr` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `i64?` | `—` | `—` | `—` | `core/01 §1` |
| `i64` | `to_le_bytes` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `[8]u8` | `—` | `—` | `—` | `core/01 §1` |
| `i64` | `to_be_bytes` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `[8]u8` | `—` | `—` | `—` | `core/01 §1` |
| `i64` | `from_le_bytes` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(b: [8]u8)` | `i64` | `—` | `—` | `—` | `core/01 §1` |
| `i64` | `from_be_bytes` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(b: [8]u8)` | `i64` | `—` | `—` | `—` | `core/01 §1` |
| `i64` | `swap_bytes` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `i64` | `—` | `—` | `—` | `core/01 §1` |
| `u8` | `to_string` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `String` | `—` | `—` | `—` | `core/01 §1` |
| `u8` | `as<U>` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `U` | `(self)` | `U` | `—` | `—` | `—` | `core/01 §1` |
| `u8` | `try_as<U>` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `U` | `(self)` | `U ! CastError` | `—` | `—` | `—` | `core/01 §1` |
| `u8` | `wrapping_add` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u8)` | `u8` | `—` | `—` | `—` | `core/01 §1` |
| `u8` | `wrapping_sub` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u8)` | `u8` | `—` | `—` | `—` | `core/01 §1` |
| `u8` | `wrapping_mul` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u8)` | `u8` | `—` | `—` | `—` | `core/01 §1` |
| `u8` | `wrapping_neg` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `u8` | `—` | `—` | `—` | `core/01 §1` |
| `u8` | `wrapping_shl` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `u8` | `—` | `—` | `—` | `core/01 §1` |
| `u8` | `wrapping_shr` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `u8` | `—` | `—` | `—` | `core/01 §1` |
| `u8` | `saturating_add` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u8)` | `u8` | `—` | `—` | `—` | `core/01 §1` |
| `u8` | `saturating_sub` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u8)` | `u8` | `—` | `—` | `—` | `core/01 §1` |
| `u8` | `saturating_mul` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u8)` | `u8` | `—` | `—` | `—` | `core/01 §1` |
| `u8` | `checked_add` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u8)` | `u8?` | `—` | `—` | `—` | `core/01 §1` |
| `u8` | `checked_sub` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u8)` | `u8?` | `—` | `—` | `—` | `core/01 §1` |
| `u8` | `checked_mul` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u8)` | `u8?` | `—` | `—` | `—` | `core/01 §1` |
| `u8` | `checked_div` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u8)` | `u8?` | `—` | `—` | `—` | `core/01 §1` |
| `u8` | `checked_rem` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u8)` | `u8?` | `—` | `—` | `—` | `core/01 §1` |
| `u8` | `checked_neg` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `u8?` | `—` | `—` | `—` | `core/01 §1` |
| `u8` | `checked_shl` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `u8?` | `—` | `—` | `—` | `core/01 §1` |
| `u8` | `checked_shr` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `u8?` | `—` | `—` | `—` | `core/01 §1` |
| `u16` | `to_string` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `String` | `—` | `—` | `—` | `core/01 §1` |
| `u16` | `as<U>` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `U` | `(self)` | `U` | `—` | `—` | `—` | `core/01 §1` |
| `u16` | `try_as<U>` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `U` | `(self)` | `U ! CastError` | `—` | `—` | `—` | `core/01 §1` |
| `u16` | `wrapping_add` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u16)` | `u16` | `—` | `—` | `—` | `core/01 §1` |
| `u16` | `wrapping_sub` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u16)` | `u16` | `—` | `—` | `—` | `core/01 §1` |
| `u16` | `wrapping_mul` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u16)` | `u16` | `—` | `—` | `—` | `core/01 §1` |
| `u16` | `wrapping_neg` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `u16` | `—` | `—` | `—` | `core/01 §1` |
| `u16` | `wrapping_shl` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `u16` | `—` | `—` | `—` | `core/01 §1` |
| `u16` | `wrapping_shr` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `u16` | `—` | `—` | `—` | `core/01 §1` |
| `u16` | `saturating_add` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u16)` | `u16` | `—` | `—` | `—` | `core/01 §1` |
| `u16` | `saturating_sub` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u16)` | `u16` | `—` | `—` | `—` | `core/01 §1` |
| `u16` | `saturating_mul` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u16)` | `u16` | `—` | `—` | `—` | `core/01 §1` |
| `u16` | `checked_add` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u16)` | `u16?` | `—` | `—` | `—` | `core/01 §1` |
| `u16` | `checked_sub` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u16)` | `u16?` | `—` | `—` | `—` | `core/01 §1` |
| `u16` | `checked_mul` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u16)` | `u16?` | `—` | `—` | `—` | `core/01 §1` |
| `u16` | `checked_div` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u16)` | `u16?` | `—` | `—` | `—` | `core/01 §1` |
| `u16` | `checked_rem` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u16)` | `u16?` | `—` | `—` | `—` | `core/01 §1` |
| `u16` | `checked_neg` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `u16?` | `—` | `—` | `—` | `core/01 §1` |
| `u16` | `checked_shl` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `u16?` | `—` | `—` | `—` | `core/01 §1` |
| `u16` | `checked_shr` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `u16?` | `—` | `—` | `—` | `core/01 §1` |
| `u16` | `to_le_bytes` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `[2]u8` | `—` | `—` | `—` | `core/01 §1` |
| `u16` | `to_be_bytes` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `[2]u8` | `—` | `—` | `—` | `core/01 §1` |
| `u16` | `from_le_bytes` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(b: [2]u8)` | `u16` | `—` | `—` | `—` | `core/01 §1` |
| `u16` | `from_be_bytes` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(b: [2]u8)` | `u16` | `—` | `—` | `—` | `core/01 §1` |
| `u16` | `swap_bytes` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `u16` | `—` | `—` | `—` | `core/01 §1` |
| `u32` | `to_string` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `String` | `—` | `—` | `—` | `core/01 §1` |
| `u32` | `as<U>` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `U` | `(self)` | `U` | `—` | `—` | `—` | `core/01 §1` |
| `u32` | `try_as<U>` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `U` | `(self)` | `U ! CastError` | `—` | `—` | `—` | `core/01 §1` |
| `u32` | `wrapping_add` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `u32` | `—` | `—` | `—` | `core/01 §1` |
| `u32` | `wrapping_sub` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `u32` | `—` | `—` | `—` | `core/01 §1` |
| `u32` | `wrapping_mul` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `u32` | `—` | `—` | `—` | `core/01 §1` |
| `u32` | `wrapping_neg` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `u32` | `—` | `—` | `—` | `core/01 §1` |
| `u32` | `wrapping_shl` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `u32` | `—` | `—` | `—` | `core/01 §1` |
| `u32` | `wrapping_shr` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `u32` | `—` | `—` | `—` | `core/01 §1` |
| `u32` | `saturating_add` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `u32` | `—` | `—` | `—` | `core/01 §1` |
| `u32` | `saturating_sub` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `u32` | `—` | `—` | `—` | `core/01 §1` |
| `u32` | `saturating_mul` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `u32` | `—` | `—` | `—` | `core/01 §1` |
| `u32` | `checked_add` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `u32?` | `—` | `—` | `—` | `core/01 §1` |
| `u32` | `checked_sub` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `u32?` | `—` | `—` | `—` | `core/01 §1` |
| `u32` | `checked_mul` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `u32?` | `—` | `—` | `—` | `core/01 §1` |
| `u32` | `checked_div` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `u32?` | `—` | `—` | `—` | `core/01 §1` |
| `u32` | `checked_rem` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `u32?` | `—` | `—` | `—` | `core/01 §1` |
| `u32` | `checked_neg` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `u32?` | `—` | `—` | `—` | `core/01 §1` |
| `u32` | `checked_shl` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `u32?` | `—` | `—` | `—` | `core/01 §1` |
| `u32` | `checked_shr` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `u32?` | `—` | `—` | `—` | `core/01 §1` |
| `u32` | `to_le_bytes` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `[4]u8` | `—` | `—` | `—` | `core/01 §1` |
| `u32` | `to_be_bytes` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `[4]u8` | `—` | `—` | `—` | `core/01 §1` |
| `u32` | `from_le_bytes` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(b: [4]u8)` | `u32` | `—` | `—` | `—` | `core/01 §1` |
| `u32` | `from_be_bytes` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(b: [4]u8)` | `u32` | `—` | `—` | `—` | `core/01 §1` |
| `u32` | `swap_bytes` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `u32` | `—` | `—` | `—` | `core/01 §1` |
| `u64` | `to_string` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `String` | `—` | `—` | `—` | `core/01 §1` |
| `u64` | `as<U>` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `U` | `(self)` | `U` | `—` | `—` | `—` | `core/01 §1` |
| `u64` | `try_as<U>` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `U` | `(self)` | `U ! CastError` | `—` | `—` | `—` | `core/01 §1` |
| `u64` | `wrapping_add` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u64)` | `u64` | `—` | `—` | `—` | `core/01 §1` |
| `u64` | `wrapping_sub` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u64)` | `u64` | `—` | `—` | `—` | `core/01 §1` |
| `u64` | `wrapping_mul` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u64)` | `u64` | `—` | `—` | `—` | `core/01 §1` |
| `u64` | `wrapping_neg` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `u64` | `—` | `—` | `—` | `core/01 §1` |
| `u64` | `wrapping_shl` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `u64` | `—` | `—` | `—` | `core/01 §1` |
| `u64` | `wrapping_shr` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `u64` | `—` | `—` | `—` | `core/01 §1` |
| `u64` | `saturating_add` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u64)` | `u64` | `—` | `—` | `—` | `core/01 §1` |
| `u64` | `saturating_sub` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u64)` | `u64` | `—` | `—` | `—` | `core/01 §1` |
| `u64` | `saturating_mul` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u64)` | `u64` | `—` | `—` | `—` | `core/01 §1` |
| `u64` | `checked_add` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u64)` | `u64?` | `—` | `—` | `—` | `core/01 §1` |
| `u64` | `checked_sub` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u64)` | `u64?` | `—` | `—` | `—` | `core/01 §1` |
| `u64` | `checked_mul` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u64)` | `u64?` | `—` | `—` | `—` | `core/01 §1` |
| `u64` | `checked_div` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u64)` | `u64?` | `—` | `—` | `—` | `core/01 §1` |
| `u64` | `checked_rem` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u64)` | `u64?` | `—` | `—` | `—` | `core/01 §1` |
| `u64` | `checked_neg` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `u64?` | `—` | `—` | `—` | `core/01 §1` |
| `u64` | `checked_shl` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `u64?` | `—` | `—` | `—` | `core/01 §1` |
| `u64` | `checked_shr` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `u64?` | `—` | `—` | `—` | `core/01 §1` |
| `u64` | `to_le_bytes` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `[8]u8` | `—` | `—` | `—` | `core/01 §1` |
| `u64` | `to_be_bytes` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `[8]u8` | `—` | `—` | `—` | `core/01 §1` |
| `u64` | `from_le_bytes` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(b: [8]u8)` | `u64` | `—` | `—` | `—` | `core/01 §1` |
| `u64` | `from_be_bytes` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(b: [8]u8)` | `u64` | `—` | `—` | `—` | `core/01 §1` |
| `u64` | `swap_bytes` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `u64` | `—` | `—` | `—` | `core/01 §1` |
| `f32` | `to_string` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `String` | `—` | `—` | `—` | `core/01 §1` |
| `f32` | `as<U>` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `U` | `(self)` | `U` | `—` | `—` | `—` | `core/01 §1` |
| `f32` | `try_as<U>` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `U` | `(self)` | `U ! CastError` | `—` | `—` | `—` | `core/01 §1` |
| `f32` | `is_nan` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `bool` | `—` | `—` | `—` | `core/01 §1` |
| `f32` | `is_infinite` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `bool` | `—` | `—` | `—` | `core/01 §1` |
| `f32` | `is_finite` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `bool` | `—` | `—` | `—` | `core/01 §1` |
| `f32` | `total_cmp` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, other: f32)` | `Ordering` | `—` | `—` | `—` | `core/01 §1` |
| `f32` | `to_bits` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `u32` | `—` | `—` | `—` | `core/01 §1` |
| `f32` | `from_bits` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(bits: u32)` | `f32` | `—` | `—` | `—` | `core/01 §1` |
| `f32` | `to_le_bytes` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `[4]u8` | `—` | `—` | `—` | `core/01 §1` |
| `f32` | `to_be_bytes` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `[4]u8` | `—` | `—` | `—` | `core/01 §1` |
| `f32` | `from_le_bytes` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(b: [4]u8)` | `f32` | `—` | `—` | `—` | `core/01 §1` |
| `f32` | `from_be_bytes` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(b: [4]u8)` | `f32` | `—` | `—` | `—` | `core/01 §1` |
| `f64` | `to_string` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `String` | `—` | `—` | `—` | `core/01 §1` |
| `f64` | `as<U>` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `U` | `(self)` | `U` | `—` | `—` | `—` | `core/01 §1` |
| `f64` | `try_as<U>` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `U` | `(self)` | `U ! CastError` | `—` | `—` | `—` | `core/01 §1` |
| `f64` | `is_nan` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `bool` | `—` | `—` | `—` | `core/01 §1` |
| `f64` | `is_infinite` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `bool` | `—` | `—` | `—` | `core/01 §1` |
| `f64` | `is_finite` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `bool` | `—` | `—` | `—` | `core/01 §1` |
| `f64` | `total_cmp` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, other: f64)` | `Ordering` | `—` | `—` | `—` | `core/01 §1` |
| `f64` | `to_bits` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `u64` | `—` | `—` | `—` | `core/01 §1` |
| `f64` | `from_bits` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(bits: u64)` | `f64` | `—` | `—` | `—` | `core/01 §1` |
| `f64` | `to_le_bytes` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `[8]u8` | `—` | `—` | `—` | `core/01 §1` |
| `f64` | `to_be_bytes` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `[8]u8` | `—` | `—` | `—` | `core/01 §1` |
| `f64` | `from_le_bytes` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(b: [8]u8)` | `f64` | `—` | `—` | `—` | `core/01 §1` |
| `f64` | `from_be_bytes` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(b: [8]u8)` | `f64` | `—` | `—` | `—` | `core/01 §1` |
| `bool` | `to_string` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `String` | `—` | `—` | `—` | `core/01 §1` |
| `char` | `to_string` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `String` | `—` | `—` | `—` | `core/01 §1` |
| `char` | `as<U>` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `U` | `(self)` | `U` | `—` | `—` | `—` | `core/01 §1` |
| `char` | `try_as<U>` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `U` | `(self)` | `U ! CastError` | `—` | `—` | `—` | `core/01 §1` |
| `[]T` | `len` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `T` | `(self)` | `isize` | `—` | `—` | `ensures result >= 0` | `core/01 §1` |
| `[]T` | `is_empty` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `T` | `(self)` | `bool` | `—` | `—` | `ensures result == (self.len() == 0)` | `core/01 §1` |
| `[]T` | `slice` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `T` | `(self, start: isize, len: isize)` | `[]T` | `selfIn` | `—` | `requires 0 <= start && 0 <= len && start + len <= self.len()`<br>`ensures result.len() == len` | `core/01 §1` |
| `[]T` | `get` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `T` | `(self, i: isize)` | `T ! BoundsError` | `—` | `—` | `—` | `core/01 §1` |
| `[]T` | `get_opt` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `T` | `(self, i: isize)` | `T?` | `—` | `—` | `—` | `core/01 §1` |
| `[]T` | `to_string` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `T` | `(self)` | `String` | `—` | `—` | `—` | `core/01 §1` |
| `[]T` | `iterate` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `T` | `(self)` | `T` | `—` | `iter` | `—` | `core/01 §1` |
| `[]T` | `enumerate` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `T` | `(self)` | `(isize, T)` | `—` | `iter` | `—` | `core/01 §1` |
| `[N]T` | `len` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `T, const N: isize` | `(self)` | `isize` | `—` | `—` | `ensures result == N` | `core/01 §1` |
| `[N]T` | `get` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `T, const N: isize` | `(self, i: isize)` | `T ! BoundsError` | `—` | `—` | `—` | `core/01 §1` |
| `[N]T` | `get_opt` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `T, const N: isize` | `(self, i: isize)` | `T?` | `—` | `—` | `—` | `core/01 §1` |
| `[N]T` | `iterate` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `T, const N: isize` | `(self)` | `T` | `—` | `iter` | `—` | `core/01 §1` |
| `[N]T` | `enumerate` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `T, const N: isize` | `(self)` | `(isize, T)` | `—` | `iter` | `—` | `core/01 §1` |
| `[N]T` | `as_slice` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `T, const N: isize` | `(self)` | `[]T` | `selfPlace` | `—` | `ensures result.len() == N` | `core/01 §1` |
| `T?` | `take` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `T` | `(mut self)` | `T?` | `—` | `—` | `ensures self == null`<br>`drops(—)` | `core/01 §1` |
| `Range<T>` | `is_empty` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `T: Ord` | `(self)` | `bool` | `—` | `—` | `—` | `core/01 §1` |
| `Range<T>` | `contains` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `T: Ord` | `(self, item: T)` | `bool` | `—` | `—` | `—` | `core/01 §1` |
| `Range<T>` | `iterate` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `T: Int` | `(self)` | `T` | `—` | `iter` | `—` | `core/01 §1` |
| `RangeInclusive<T>` | `is_empty` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `T: Ord` | `(self)` | `bool` | `—` | `—` | `—` | `core/01 §1` |
| `RangeInclusive<T>` | `contains` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `T: Ord` | `(self, item: T)` | `bool` | `—` | `—` | `—` | `core/01 §1` |
| `RangeInclusive<T>` | `iterate` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `T: Int` | `(self)` | `T` | `—` | `iter` | `—` | `core/01 §1` |
| `String` | `from_str` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(s: str)` | `String` | `—` | `—` | `ensures result.len() == s.len()` | `surface/03 §4` |
| `String` | `as_str` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `str` | `selfPlace` | `—` | `ensures result.len() == self.len()` | `surface/03 §4` |
| `String` | `slice` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self, start: isize, len: isize)` | `str ! StrError` | `selfPlace` | `—` | `—` | `surface/03 §4` |
| `String` | `sub_string` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self, start: isize, len: isize)` | `String ! StrError` | `—` | `—` | `—` | `surface/03 §4` |
| `String` | `push_str` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(mut self, s: str)` | `void` | `—` | `—` | `ensures self.len() == old(self.len()) + s.len()` | `surface/03 §4` |
| `String` | `clear` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(mut self)` | `void` | `—` | `—` | `ensures self.len() == 0` | `surface/03 §4` |
| `String` | `len` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `isize` | `—` | `—` | `ensures result >= 0` | `surface/03 §4` |
| `String` | `is_empty` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `bool` | `—` | `—` | `ensures result == (self.len() == 0)` | `surface/03 §4` |
| `String` | `hash` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `u64` | `—` | `—` | `—` | `surface/03 §4` |
| `String` | `get_literal` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `literal?` | `—` | `—` | `—` | `surface/03 §4` |
| `String` | `create_literal` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `literal ! StrError` | `—` | `—` | `—` | `surface/03 §4` |
| `String` | `to_string` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `String` | `—` | `—` | `ensures result.len() == self.len()` | `surface/03 §4` |
| `String` | `eq` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self, other: String)` | `bool` | `—` | `—` | `—` | `surface/03 §4` |
| `String` | `iterate` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `char` | `—` | `iter` | `—` | `surface/03 §4` |
| `str` | `len` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `isize` | `—` | `—` | `ensures result >= 0` | `surface/03 §4` |
| `str` | `is_empty` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `bool` | `—` | `—` | `ensures result == (self.len() == 0)` | `surface/03 §4` |
| `str` | `hash` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `u64` | `—` | `—` | `—` | `surface/03 §4` |
| `str` | `slice` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self, start: isize, len: isize)` | `str ! StrError` | `selfIn` | `—` | `—` | `surface/03 §4` |
| `str` | `get_literal` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `literal?` | `—` | `—` | `—` | `surface/03 §4` |
| `str` | `create_literal` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `literal ! StrError` | `—` | `—` | `—` | `surface/03 §4` |
| `str` | `to_string` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `String` | `—` | `—` | `ensures result.len() == self.len()` | `surface/03 §4` |
| `str` | `eq` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self, other: str)` | `bool` | `—` | `—` | `—` | `surface/03 §4` |
| `str` | `as_str` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `str` | `selfIn` | `—` | `ensures result.len() == self.len()` | `surface/03 §4` |
| `str` | `iterate` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `char` | `—` | `iter` | `—` | `surface/03 §4` |
| `literal` | `iterate` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `char` | `—` | `iter` | `—` | `surface/03 §4` |
| `literal` | `enable_dynamic_pool` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `()` | `void` | `—` | `—` | `—` | `surface/03 §4` |
| `literal` | `len` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `isize` | `—` | `—` | `ensures result >= 0` | `surface/03 §4` |
| `literal` | `is_empty` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `bool` | `—` | `—` | `ensures result == (self.len() == 0)` | `surface/03 §4` |
| `literal` | `hash` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `u64` | `—` | `—` | `—` | `surface/03 §4` |
| `literal` | `to_string` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `String` | `—` | `—` | `ensures result.len() == self.len()` | `surface/03 §4` |
| `Vec<T>` | `new` | `现行` | 阶段 1 (MVP) | `vec.jni` | `T` | `()` | `Vec<T>` | `—` | `—` | `ensures result.len() == 0 && result.cap() == 0` | `surface/03 §2` |
| `Vec<T>` | `with_capacity` | `现行` | 阶段 1 (MVP) | `vec.jni` | `T` | `(cap: isize)` | `Vec<T>` | `—` | `—` | `requires cap >= 0`<br>`ensures result.len() == 0 && result.cap() >= cap` | `surface/03 §2` |
| `Vec<T>` | `push` | `现行` | 阶段 1 (MVP) | `vec.jni` | `T` | `(mut self, own item: T)` | `void` | `—` | `—` | `ensures self.len() == old(self.len()) + 1`<br>`drops(—)` | `surface/03 §2` |
| `Vec<T>` | `pop` | `现行` | 阶段 1 (MVP) | `vec.jni` | `T` | `(mut self)` | `T?` | `—` | `—` | `ensures self.len() <= old(self.len())`<br>`drops(—)` | `surface/03 §2` |
| `Vec<T>` | `len` | `现行` | 阶段 1 (MVP) | `vec.jni` | `T` | `(self)` | `isize` | `—` | `—` | `ensures result >= 0` | `surface/03 §2` |
| `Vec<T>` | `cap` | `现行` | 阶段 1 (MVP) | `vec.jni` | `T` | `(self)` | `isize` | `—` | `—` | `ensures result >= self.len()` | `surface/03 §2` |
| `Vec<T>` | `is_empty` | `现行` | 阶段 1 (MVP) | `vec.jni` | `T` | `(self)` | `bool` | `—` | `—` | `ensures result == (self.len() == 0)` | `surface/03 §2` |
| `Vec<T>` | `clear` | `现行` | 阶段 1 (MVP) | `vec.jni` | `T` | `(mut self)` | `void` | `—` | `—` | `ensures self.len() == 0`<br>`drops(T)` | `surface/03 §2` |
| `Vec<T>` | `reserve` | `现行` | 阶段 1 (MVP) | `vec.jni` | `T` | `(mut self, additional: isize)` | `void` | `—` | `—` | `requires additional >= 0`<br>`ensures self.cap() >= self.len() + additional`<br>`drops(—)` | `surface/03 §2` |
| `Vec<T>` | `truncate` | `现行` | 阶段 1 (MVP) | `vec.jni` | `T` | `(mut self, len: isize)` | `void` | `—` | `—` | `requires len >= 0`<br>`ensures self.len() <= len`<br>`drops(T)` | `surface/03 §2` |
| `Vec<T>` | `insert` | `现行` | 阶段 1 (MVP) | `vec.jni` | `T` | `(mut self, index: isize, own item: T)` | `void` | `—` | `—` | `requires 0 <= index && index <= self.len()`<br>`ensures self.len() == old(self.len()) + 1`<br>`drops(—)` | `surface/03 §2` |
| `Vec<T>` | `remove` | `现行` | 阶段 1 (MVP) | `vec.jni` | `T` | `(mut self, index: isize)` | `T` | `—` | `—` | `requires 0 <= index && index < self.len()`<br>`ensures self.len() == old(self.len()) - 1`<br>`drops(—)` | `surface/03 §2` |
| `Vec<T>` | `get` | `现行` | 阶段 1 (MVP) | `vec.jni` | `T` | `(self, i: isize)` | `T ! BoundsError` | `—` | `—` | `—` | `surface/03 §2` |
| `Vec<T>` | `get_opt` | `现行` | 阶段 1 (MVP) | `vec.jni` | `T` | `(self, i: isize)` | `T?` | `—` | `—` | `—` | `surface/03 §2` |
| `Vec<T>` | `as_slice` | `现行` | 阶段 1 (MVP) | `vec.jni` | `T` | `(self)` | `[]T` | `selfPlace` | `—` | `ensures result.len() == self.len()` | `surface/03 §2` |
| `Vec<T>` | `to_string` | `现行` | 阶段 1 (MVP) | `vec.jni` | `T` | `(self)` | `String` | `—` | `—` | `—` | `surface/03 §2` |
| `Vec<T>` | `iterate` | `现行` | 阶段 1 (MVP) | `vec.jni` | `T` | `(self)` | `T` | `—` | `iter` | `—` | `surface/03 §2` |
| `Vec<T>` | `enumerate` | `现行` | 阶段 1 (MVP) | `vec.jni` | `T` | `(self)` | `(isize, T)` | `—` | `iter` | `—` | `surface/03 §2` |
| `SlotBuf<T>` | `new` | `现行` | 阶段 1 (MVP) | `slots.jni` | `T` | `(cap: isize)` | `SlotBuf<T>` | `—` | `—` | `requires cap >= 0`<br>`ensures result.len() == 0 && result.cap() == cap` | `surface/03 §3` |
| `SlotBuf<T>` | `put` | `现行` | 阶段 1 (MVP) | `slots.jni` | `T` | `(mut self, own x: T)` | `SlotPut<T>` | `—` | `—` | `ensures self.len() <= self.cap()`<br>`drops(—)` | `surface/03 §3` |
| `SlotBuf<T>` | `take` | `现行` | 阶段 1 (MVP) | `slots.jni` | `T` | `(mut self, idx: isize)` | `T?` | `—` | `—` | `ensures self.len() <= old(self.len())`<br>`drops(—)` | `surface/03 §3` |
| `SlotBuf<T>` | `is_occupied` | `现行` | 阶段 1 (MVP) | `slots.jni` | `T` | `(self, idx: isize)` | `bool` | `—` | `—` | `—` | `surface/03 §3` |
| `SlotBuf<T>` | `len` | `现行` | 阶段 1 (MVP) | `slots.jni` | `T` | `(self)` | `isize` | `—` | `—` | `ensures 0 <= result && result <= self.cap()` | `surface/03 §3` |
| `SlotBuf<T>` | `cap` | `现行` | 阶段 1 (MVP) | `slots.jni` | `T` | `(self)` | `isize` | `—` | `—` | `ensures result >= 0` | `surface/03 §3` |
| `handle(own) T` | `weak` | `现行` | 阶段 2 (`S2.2`, `P-20`) | `domains.jni` | `T` | `(self)` | `handle T` | `—` | `—` | `—` | `next/05 §1.1` |
| `handle(own) T` | `get` | `现行` | 阶段 2 (`S2.2`, `P-20`) | `domains.jni` | `T` | `(self)` | `borrow T ! HandleError` | `—` | `—` | `—` | `next/05 §2.3` |
| `handle(own) T` | `get_mut` | `现行` | 阶段 2 (`S2.2`, `P-20`) | `domains.jni` | `T` | `(self)` | `borrow(mut) T ! HandleError` | `—` | `—` | `—` | `next/05 §2.3` |
| `handle(own) T` | `is_borrowed` | `现行` | 阶段 2 (`S2.2`, `P-20`) | `domains.jni` | `T` | `(self)` | `bool` | `—` | `—` | `—` | `next/05 §2.2` |
| `handle T` | `get` | `现行` | 阶段 2 (`S2.2`, `P-20`) | `domains.jni` | `T` | `(self)` | `borrow T ! HandleError` | `—` | `—` | `—` | `next/05 §2.3` |
| `handle T` | `get_mut` | `现行` | 阶段 2 (`S2.2`, `P-20`) | `domains.jni` | `T` | `(self)` | `borrow(mut) T ! HandleError` | `—` | `—` | `—` | `next/05 §2.3` |
| `handle T` | `is_borrowed` | `现行` | 阶段 2 (`S2.2`, `P-20`) | `domains.jni` | `T` | `(self)` | `bool` | `—` | `—` | `—` | `next/05 §2.2` |
| `handle T` | `eq` | `现行` | 阶段 2 (`S2.2`, `P-20`) | `domains.jni` | `T` | `(self, other: handle T)` | `bool` | `—` | `—` | `—` | `next/05 §1.2`, `next/01 §1.2` |
| *(内建类型查询算符)* | `typeid<T>()` | `现行` | 阶段 1 (MVP) | `marker.jni` | `T` | `()` | `u64` | `—` | `—` | — | `core/01 §8` |
| *(内建类型查询算符)* | `sizeof<T>()` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `T` | `()` | `usize` | `—` | `—` | `ensures result > 0` | `core/01 §1` |
| *(内建类型查询算符)* | `alignof<T>()` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `T` | `()` | `usize` | `—` | `—` | `ensures result > 0` | `core/01 §1` |
<!-- BUILTIN_METHODS_END -->
