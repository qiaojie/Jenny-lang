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
5. **内建结构体布局字段的可见性约定（`P-26`，[surface/02 §1.1](../surface/02_modules_and_blueprint.md)）**：`library/builtin/*.jni` 中内建结构体声明里**无修饰符的字段**（如 `Vec<T>` 的 `ptr`/`len`/`cap`、`String` 的布局字段等）表示模块/内建私有的布局描述字段，与用户结构体默认私有口径一致（用户侧访问这些内建不透明结构体的布局字段继续按 `E0339` 报告）；仅有明确标注 `pub` 的字段（如 `Range<T>` / `RangeInclusive<T>` 的 `pub start` / `pub end`）对用户公开。`@builtin` 内建蓝图项豁免 `.jni` 顶层无修饰符限制（`E0118`）。

---

## 1. 表 1：内建类型、契约与类型构造器登记表 (`BUILTIN_TYPES`)

<!-- BUILTIN_TYPES_START -->
| 名称 | 状态 | 实施阶段 / 依赖提案 | 蓝图文件 | 内建类别 (`kind`) | 所有权分类 (`ownership`) | 布局概要 (`layout`) | 编译器内建约束 | 定义处 |
| :--- | :---: | :---: | :--- | :--- | :--- | :--- | :--- | :--- |
| `void`, `never` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `keyword_primitive` | `TrivialCopy` | `0B (保留字原语)` | 全局保留字单元/底类型（不生成 `StructDecl`）；禁止 `sizeof`/`alignof`/`typeid`（`E0340`）与 `T { v }` 构造（`E0315`） | `core/01 §1` |
| `NonView` | `现行` | 阶段 1 (MVP / `P-33`) | `marker.jni` | `marker_trait` | `—` | `—` | 非视图（`¬IsView`）自动标记，容器元素（`Vec`/`SlotBuf`/`SlotPut`）要求它；编译器自动结构归纳，用户手写 `impl` 报 `E0513_ORPHAN_IMPL`，作 `dyn` 报 `E0343` | `core/01 §8`, `next/01 §1.1`, `next/01 §4.1` |
| `Boxable` | `现行` | 阶段 1 (MVP / `P-33`) | `marker.jni` | `marker_trait` | `—` | `—` | 可直接作引用构造器内层（`¬IsView ∧ ¬IsRefCtor ∧ ¬IsNullable`，超特征 `: NonView`）；编译器自动结构归纳，用户手写 `impl` 报 `E0513_ORPHAN_IMPL`，作 `dyn` 报 `E0343` | `core/01 §8`, `next/00 §1.7.1`, `next/01 §1.1` |
| `ArenaStorable` | `现行` | 阶段 2 (`S2.3-1a` / `P-33 §9`) | `marker.jni` | `marker_trait` | `—` | `—` | 可存入 Arena 的自动标记（超特征 `: TrivialCopy`，经闭包自动蕴含 `TrivialCopy` 与 `NonView`；`P-33 §9`，2026-11-23 拍板，`S2.3-1a` 落地）；编译器自动结构归纳，用户手写 `impl` 报 `E0513_ORPHAN_IMPL`，作 `dyn` 报 `E0343` | `next/04 §6.2`, `next/01 §1.1`, `next/01 §4.1` |
| `TrivialCopy` | `现行` | 阶段 1 (MVP / `P-17`) | `marker.jni` | `marker_trait` | `—` | `—` | 编译器自动结构归纳（超特征 `: NonView`，`G-32`）；用户手写 `impl` 报 `E0513_ORPHAN_IMPL` | `core/01 §8`, `next/01 §1.1`, `next/01 §4.1` |
| `SharedValue` | `现行` | 阶段 1 (MVP / `P-17`) | `marker.jni` | `marker_trait` | `—` | `—` | 编译器自动结构归纳（超特征 `: NonView`）；用户手写 `impl` 报 `E0513_ORPHAN_IMPL` | `core/01 §8`, `next/01 §1.1`, `next/01 §4.1` |
| `UniqueMove` | `现行` | 阶段 1 (MVP / `P-17`) | `marker.jni` | `marker_trait` | `—` | `—` | 编译器自动结构归纳；用户手写 `impl` 报 `E0513_ORPHAN_IMPL` | `core/01 §8`, `next/01 §1.1`, `next/01 §4.1` |
| `Send` | `现行` | 阶段 1 (MVP / `P-17`) | `marker.jni` | `marker_trait` | `—` | `—` | 编译器自动结构归纳（超特征 `: NonView`）；用户手写 `impl` 报 `E0513_ORPHAN_IMPL` | `core/01 §8`, `next/01 §1.1`, `next/01 §4.1` |
| `Sync` | `现行` | 阶段 1 (MVP / `P-17`) | `marker.jni` | `marker_trait` | `—` | `—` | 编译器自动结构归纳（超特征 `: NonView`）；用户手写 `impl` 报 `E0513_ORPHAN_IMPL` | `core/01 §8`, `next/01 §1.1`, `next/01 §4.1` |
| `Ordering` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`/`P-15`) | `marker.jni` | `builtin_enum` | `TrivialCopy` | `enum (1B)` | 内建比较结果枚举 `Less` / `Equal` / `Greater`（禁止用户固有 `impl` `E0513`） | `core/01 §8`, `next/01 §1.2` |
| `FaultCode` | `现行` | 阶段 1 末 (`P-17`) | `marker.jni` | `builtin_enum` | `TrivialCopy` | `enum (1B)` | 内建运行期故障码枚举（与 `next/08 §4` 17 个非退役故障名 1:1 对应；禁止用户固有 `impl` `E0513`；`P-35`，2026-11-24 拍板，`S2.3-1d` 恢复 `ArenaStaleAccess`；2026-11-26 `G-37` 并入 `BadLength`；2026-11-27 `S2.4-0` / `P-04 Q5` 增 `GcCycleLeakDetected`；2026-12-04 `P-38` Q16 / `P38-2` 增 `ExclusiveViolation`） | `core/04 §7.5`, `next/08 §4` |
| `Eq` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`/`P-15`/`P-17`) | `marker.jni` | `builtin_trait` | `—` | `—` | 基础相等/全序/哈希/默认值/显式克隆契约（合成与覆写规则见 `next/01 §1.2`） | `core/01 §8`, `next/01 §1.2` |
| `Ord` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`/`P-15`/`P-17`) | `marker.jni` | `builtin_trait` | `—` | `—` | 基础相等/全序/哈希/默认值/显式克隆契约（合成与覆写规则见 `next/01 §1.2`） | `core/01 §8`, `next/01 §1.2` |
| `Hash` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`/`P-15`/`P-17`) | `marker.jni` | `builtin_trait` | `—` | `—` | 基础相等/全序/哈希/默认值/显式克隆契约（合成与覆写规则见 `next/01 §1.2`） | `core/01 §8`, `next/01 §1.2` |
| `Default` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`/`P-15`/`P-17`) | `marker.jni` | `builtin_trait` | `—` | `—` | 基础相等/全序/哈希/默认值/显式克隆契约（合成与覆写规则见 `next/01 §1.2`） | `core/01 §8`, `next/01 §1.2` |
| `Clone` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`/`P-15`/`P-17`) | `marker.jni` | `builtin_trait` | `—` | `—` | 基础相等/全序/哈希/默认值/显式克隆契约（合成与覆写规则见 `next/01 §1.2`） | `core/01 §8`, `next/01 §1.2` |
| `BoundsError` | `现行` | 阶段 1 (MVP) | `marker.jni` | `builtin_error` | `TrivialCopy` | `Tier-1 无载荷错误 (16B)` | 内建具名错误（无 `parent` 与堆载荷，故为 `TrivialCopy`）；禁止用户固有 `impl`（`E0513`） | `core/01 §2` |
| `CastError` | `现行` | 阶段 1 (MVP) | `marker.jni` | `builtin_error` | `TrivialCopy` | `Tier-1 无载荷错误 (16B)` | 内建具名错误（无 `parent` 与堆载荷，故为 `TrivialCopy`）；禁止用户固有 `impl`（`E0513`） | `core/01 §1.3` |
| `AnyError` | `现行` | 阶段 1 (MVP) | `marker.jni` | `error_root` | `UniqueMove ∧ NeedsDrop` | `fields: { code: u64, payload: i64 } (16B)` | 万用错误擦除根类型（可能持有 `parent` 链或堆载荷，依 `core/04 §2.3` 严禁按位拷贝，移交须 `own`）；禁止具名构造（`E0315`）与用户固有 `impl`（`E0513`） | `core/04 §1`, `core/04 §2.3` |
| `ErrorValue` | `现行` | 阶段 1 末 (`P-17`) | `marker.jni` | `error_base` | `—` | `—` | 内部非公开具名错误合成方法基类特征（非 `pub`，自动挂载于全体 `error` 与含 `parent` 的 `error`） | `core/04 §1.1` |
| `ChainedError` | `现行` | 阶段 1 末 (`P-17`) | `marker.jni` | `error_base` | `—` | `—` | 内部非公开具名错误合成方法基类特征（非 `pub`，自动挂载于全体 `error` 与含 `parent` 的 `error`） | `core/04 §1.1` |
| `T ! E`, `Result<T, E>` | `现行` | 阶段 1 (MVP) | `marker.jni` | `type_ctor` | `Structural(T, E)` | `result(T, E)` | 错误结果构造器（内部关联非公开 `enum Result<T, E> { ok(T), err(E) }`；禁止写 `Result<T, E>`，报 `E0107`） | `core/04 §1`, `core/01 §8` |
| `dyn Trait`, `DynObject<Trait>` | `现行` | 阶段 1 末 (`P-15` / `P-17`) | `marker.jni` | `type_ctor` | `View` | `fields: { data: ptr<u8>, vtable: ptr<u8> } (2P)` | 特征擦除胖指针（内部关联非公开 `DynObject<Trait>`；裸 `dyn Trait` 调 `sizeof` 报 `E0340`，`heap dyn` / `gc dyn` 为 `2P`） | `next/01 §2.1` |
| `isize` | `现行` | 阶段 1 (MVP / `P-17`) | `scalars.jni` | `target_alias` | `TrivialCopy` | `target_32 = i32, target_64 = i64` | 平台字长条件透明类型别名（`@builtin(target_alias)`），自动继承目标定宽整数全部常量、方法与 Trait | `core/01 §1`, `next/00 §2.1` |
| `usize` | `现行` | 阶段 1 (MVP / `P-17`) | `scalars.jni` | `target_alias` | `TrivialCopy` | `target_32 = u32, target_64 = u64` | 平台字长条件透明类型别名（`@builtin(target_alias)`），自动继承目标定宽整数全部常量、方法与 Trait | `core/01 §1`, `next/00 §2.1` |
| `SignedInt` | `现行` | 阶段 1 末 (`P-17`) | `scalars.jni` | `type_set` | `—` | `—` | 内建标量类型集别名（`@builtin(type_set)`），仅限泛型约束 `<T: ...>` 或 `type` 右侧使用，用于值类型位置报 `E0343` | `next/00 附录 A`, `next/01 §1.1` |
| `UnsignedInt` | `现行` | 阶段 1 末 (`P-17`) | `scalars.jni` | `type_set` | `—` | `—` | 内建标量类型集别名（`@builtin(type_set)`），仅限泛型约束 `<T: ...>` 或 `type` 右侧使用，用于值类型位置报 `E0343` | `next/00 附录 A`, `next/01 §1.1` |
| `Int` | `现行` | 阶段 1 末 (`P-17`) | `scalars.jni` | `type_set` | `—` | `—` | 内建标量类型集别名（`@builtin(type_set)`），仅限泛型约束 `<T: ...>` 或 `type` 右侧使用，用于值类型位置报 `E0343` | `next/00 附录 A`, `next/01 §1.1` |
| `Float` | `现行` | 阶段 1 末 (`P-17`) | `scalars.jni` | `type_set` | `—` | `—` | 内建标量类型集别名（`@builtin(type_set)`），仅限泛型约束 `<T: ...>` 或 `type` 右侧使用，用于值类型位置报 `E0343` | `next/00 附录 A`, `next/01 §1.1` |
| `Numeric` | `现行` | 阶段 1 末 (`P-17`) | `scalars.jni` | `type_set` | `—` | `—` | 内建标量类型集别名（`@builtin(type_set)`），仅限泛型约束 `<T: ...>` 或 `type` 右侧使用，用于值类型位置报 `E0343` | `next/00 附录 A`, `next/01 §1.1` |
| `i8` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `scalar` | `TrivialCopy` | `scalar(1)` | 12 个定宽标量原语；允许 `T { v }` 无损拓宽构造；禁止用户固有 `impl`（解析期 `E0105`） | `core/01 §1` |
| `i16` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `scalar` | `TrivialCopy` | `scalar(2)` | 12 个定宽标量原语；允许 `T { v }` 无损拓宽构造；禁止用户固有 `impl`（解析期 `E0105`） | `core/01 §1` |
| `i32` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `scalar` | `TrivialCopy` | `scalar(4)` | 12 个定宽标量原语；允许 `T { v }` 无损拓宽构造；禁止用户固有 `impl`（解析期 `E0105`） | `core/01 §1` |
| `i64` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `scalar` | `TrivialCopy` | `scalar(8)` | 12 个定宽标量原语；允许 `T { v }` 无损拓宽构造；禁止用户固有 `impl`（解析期 `E0105`） | `core/01 §1` |
| `u8` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `scalar` | `TrivialCopy` | `scalar(1)` | 12 个定宽标量原语；允许 `T { v }` 无损拓宽构造；禁止用户固有 `impl`（解析期 `E0105`） | `core/01 §1` |
| `u16` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `scalar` | `TrivialCopy` | `scalar(2)` | 12 个定宽标量原语；允许 `T { v }` 无损拓宽构造；禁止用户固有 `impl`（解析期 `E0105`） | `core/01 §1` |
| `u32` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `scalar` | `TrivialCopy` | `scalar(4)` | 12 个定宽标量原语；允许 `T { v }` 无损拓宽构造；禁止用户固有 `impl`（解析期 `E0105`） | `core/01 §1` |
| `u64` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `scalar` | `TrivialCopy` | `scalar(8)` | 12 个定宽标量原语；允许 `T { v }` 无损拓宽构造；禁止用户固有 `impl`（解析期 `E0105`） | `core/01 §1` |
| `f32` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `scalar` | `TrivialCopy` | `scalar(4)` | 12 个定宽标量原语；允许 `T { v }` 无损拓宽构造；禁止用户固有 `impl`（解析期 `E0105`） | `core/01 §1` |
| `f64` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `scalar` | `TrivialCopy` | `scalar(8)` | 12 个定宽标量原语；允许 `T { v }` 无损拓宽构造；禁止用户固有 `impl`（解析期 `E0105`） | `core/01 §1` |
| `bool` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `scalar` | `TrivialCopy` | `scalar(1)` | 12 个定宽标量原语；允许 `T { v }` 无损拓宽构造；禁止用户固有 `impl`（解析期 `E0105`） | `core/01 §1` |
| `char` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `scalar` | `TrivialCopy` | `scalar(4)` | 12 个定宽标量原语；允许 `T { v }` 无损拓宽构造；禁止用户固有 `impl`（解析期 `E0105`） | `core/01 §1` |
| `ptr<T>` | `现行` | 阶段 1 末 (`P-17`) | `scalars.jni` | `pointer_primitive` | `TrivialCopy` | `fields: { addr: usize } (1P)` | 内部非公开指针描述类（非 `pub`），仅供内建类型描述指针槽位布局，用户代码直接引用报错 | `core/01 §2–§3` |
| `[]T`, `Slice<T>` | `现行` | 阶段 1 (MVP / `P-38`) | `scalars.jni` | `type_ctor` | `View` | `fields: { data: ptr<T>, len_and_tag: usize } (2P)` | 恒只读共享借用切片视图（`IsView = true`，写元素报 `E0106`，内部关联非公开 `Slice<T>`）；禁止 `T { v }` 构造（`E0315`）与固有 `impl`（`E0105`） | `core/01 §2`, `core/03` |
| `mut []T`, `MutSlice<T>` | `现行` | 阶段 1 (`P-38`) | `scalars.jni` | `type_ctor` | `View` | `fields: { data: ptr<T>, len_and_tag: usize } (2P)` | 独占可变借用切片视图（`IsView = true ∧ IsExclusiveView = true`，`mut []T ⪯ []T`，内部关联非公开 `MutSlice<T>`）；禁作泛型实参（`E0515`）及 `struct`/`enum`/`[N]T` 字段（`E0203`）；禁止 `T { v }` 构造（`E0315`）与固有 `impl`（`E0105`） | `core/01 §2`, `core/03` |
| `[N]T`, `Array<T, const N: isize>` | `现行` | 阶段 1 (MVP / `P-17`) | `scalars.jni` | `type_ctor` | `Structural(T)` | `array(T, N)` | 定长栈数组（内部关联非公开 `Array<T, const N: isize>`，要求编译期常量 `N >= 0` `E0344`）；允许 `[N]T { e1..eN }` 或 `[N]T { fill: v }` 构造 | `core/01 §2` |
| `T?`, `Nullable<T>` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `type_ctor` | `Structural(T)` | `nullable(T)` | 可空类型构造器（内部关联非公开 `Nullable<T>`；禁止写 `Option<T>`，报 `E0107`） | `core/01 §6`, `core/01 §8` |
| `(T0, T1, ...)`, `Tuple<...T>` | `现行` | 阶段 1 (MVP / `P-29`) | `scalars.jni` | `type_ctor` | `Structural(T0, T1, ...)` | `fields: { pub ...p: T } (栈内联积类型)` | 匿名积类型构造器（内部关联非公开 `Tuple<...T>`，分量名 `p0, p1, …`，个数 `>= 2`，无上限；直接引用 `Tuple` 报 `E0339`） | `core/01 §7`, `core/01 §8` |
| `heap T`, `HeapBox<T>` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `ref_ctor` | `UniqueMove ∧ NeedsDrop` | `fields: { ptr: ptr<T> } (1P; heap dyn 2P; heap fn 3P)` | 唯一拥有堆盒（内部关联非公开 `HeapBox<T>`），经 `new heap` 创建（`surface/03 §1`） | `core/01 §6`, `core/02 §2.2` |
| `Range<T>` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `builtin_struct` | `Structural(T)` | `fields: { pub start: T, pub end: T }` | 区间构造语法 `a..b` 与 `a..=b`；区间构造与 `.is_empty()` / `.contains()` 要求 `T: Ord`；`for` 迭代（`iterate`）要求 `T: Int`（非整数区间迭代报 `E0515_TRAIT_BOUND_UNSATISFIED`）；禁止用户固有 `impl`（`E0513`） | `core/01 §8`, `next/00 §1.5` |
| `RangeInclusive<T>` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `builtin_struct` | `Structural(T)` | `fields: { pub start: T, pub end: T }` | 区间构造语法 `a..b` 与 `a..=b`；区间构造与 `.is_empty()` / `.contains()` 要求 `T: Ord`；`for` 迭代（`iterate`）要求 `T: Int`（非整数区间迭代报 `E0515_TRAIT_BOUND_UNSATISFIED`）；禁止用户固有 `impl`（`E0513`） | `core/01 §8`, `next/00 §1.5` |
| `StrError` | `现行` | 阶段 1 (MVP) | `string.jni` | `builtin_error` | `TrivialCopy` | `Tier-1 无载荷错误 (16B)` | 内建具名错误（无 `parent` 与堆载荷，故为 `TrivialCopy`）；禁止用户固有 `impl`（`E0513`） | `core/01 §3.2`, `surface/03 §4` |
| `String` | `现行` | 阶段 1 (MVP) | `string.jni` | `opaque_struct` | `SharedValue ∧ NeedsDrop` | `fields: { data: ptr<u8>, len_and_tag: usize } (2P)` | 禁止 `String { ... }` 字面量构造（`E0315`）；禁止用户固有 `impl`（`E0513`） | `core/01 §3.2`, `surface/03 §4` |
| `str` | `现行` | 阶段 1 (MVP) | `string.jni` | `view` | `View` | `fields: { data: ptr<u8>, len_and_tag: usize } (2P)` | 借用字符串视图（`IsView = true`）；禁止 `T { v }` 构造（`E0315`）与固有 `impl`（`E0105`） | `core/01 §3.3`, `core/03` |
| `literal` | `现行` | 阶段 1 (MVP) | `string.jni` | `literal_str` | `TrivialCopy` | `fields: { data: ptr<u8>, len_and_tag: usize } (2P)` | 静态/驻留字面量（`literal <: String` 且 `literal <: str`）；禁止 `T { v }` 构造（`E0315`） | `core/01 §3.1` |
| `Vec<T>` | `现行` | 阶段 1 (MVP) | `vec.jni` | `opaque_struct` | `UniqueMove ∧ NeedsDrop` | `fields: { data: ptr<T>, len: isize, cap: isize } (3P)` | 禁止 `Vec { ... }` 构造（`E0315`）；禁止用户固有 `impl`（`E0513`）；严禁自动合成 `Eq`/`Ord`/`Hash`（`next/01 §1.2`） | `core/01 §2`, `surface/03 §2` |
| `SlotPut<T>` | `现行` | 阶段 1 (MVP) | `slots.jni` | `builtin_enum` | `Structural(T)` | `enum` | 内建枚举 `Placed(isize)` / `Full(T)`；禁止用户固有 `impl`（`E0513`） | `surface/03 §3` |
| `SlotBuf<T>` | `现行` | 阶段 1 (MVP) | `slots.jni` | `opaque_struct` | `UniqueMove ∧ NeedsDrop` | `fields: { buf: ptr<T>, len: isize, cap: isize } (3P)` | 禁止 `SlotBuf { ... }` 构造（`E0315`）；禁止用户固有 `impl`（`E0513`） | `surface/03 §3` |
| `handle(own) T`, `OwnedHandle<T>` | `现行` | 阶段 2 (`S2.2`, `P-20`) | `domains.jni` | `ref_ctor` | `UniqueMove ∧ NeedsDrop` | `8B { idx: u32, gen: u32 }` | 唯一所有权主柄，经 `new handle T { ... }` 创建（`new handle(own)` 报 `E0308`）；析构（出作用域、`drop`、覆写、容器移除）时 `gen++` 并销毁 `T`，有存活 guard 时 `Deferred` 延迟析构；可空形式 `handle(own)? T` 复用 `idx = u32::MAX` 空位；不自动脱壳（`E0339`）；`¬TreeOnly`、`¬ArenaStorable`（`E0327`）、`¬Send ∧ ¬Sync`、入 `DomainBound`；不实现 `Eq` / `Ord` / `Hash`；`handle(own) T?` 报 `E0304`；不得作 `impl` 目标（`E0516`） | `next/05 §1–§2`, `P-20` |
| `handle T`, `WeakHandle<T>` | `现行` | 阶段 2 (`S2.2`, `P-20`) | `domains.jni` | `ref_ctor` | `TrivialCopy` | `8B { idx: u32, gen: u32 }` | 默认弱柄，经 `owner.weak()` 派生（无隐式退化，`E0345`）；内建 `null`（`idx = u32::MAX`）与 C15 观测规范化；实现 C15 规范化 `Eq`（不实现 `Ord` / `Hash`）；`ArenaStorable`、`¬Send ∧ ¬Sync`、入 `DomainBound`；`handle? T` 报 `E0301`、`handle T?` 报 `E0304`、`drop w` 报 `E0221`；不得作 `impl` 目标（`E0516`） | `next/05 §1–§2`, `P-20` |
| `borrow T`, `BorrowGuard<T>` | `现行` | 阶段 2 (`S2.2`) | `domains.jni` | `ref_ctor` | `UniqueMove ∧ NeedsDrop` | `实现定义 (TreeOnly)` | 运行期读 / 写借用守卫（guard），析构时自动解锁表项或根对象借用计数；经 `get()` / `get_mut()` 或 `rcheck` 围栏产生；透明投射成员，`own self` 消费方法报 `E0211`；`borrow? T` / `borrow(mut)? T` 报 `E0304`；`mut g: borrow T` 形参报 `E0106`；`¬ArenaStorable`；不得作 `impl` 目标（`E0516`） | `next/05 §4`, `P-20` |
| `borrow(mut) T`, `BorrowMutGuard<T>` | `现行` | 阶段 2 (`S2.2`) | `domains.jni` | `ref_ctor` | `UniqueMove ∧ NeedsDrop` | `实现定义 (TreeOnly)` | 运行期读 / 写借用守卫（guard），析构时自动解锁表项或根对象借用计数；经 `get()` / `get_mut()` 或 `rcheck` 围栏产生；透明投射成员，`own self` 消费方法报 `E0211`；`borrow? T` / `borrow(mut)? T` 报 `E0304`；`mut g: borrow T` 形参报 `E0106`；`¬ArenaStorable`；不得作 `impl` 目标（`E0516`） | `next/05 §4`, `P-20` |
| `ArenaError` | `现行` | 阶段 2 (`S2.3-1a`) | `domains.jni` | `builtin_error` | `TrivialCopy` | `Tier-1 无载荷错误 (16B)` | — | `next/04 §4.1` |
| `HandleError` | `现行` | 阶段 2 (`S2.2`) | `domains.jni` | `builtin_error` | `TrivialCopy` | `Tier-1 无载荷错误 (16B)` | — | `next/05 §3` |
| `gc T`, `GcRef<T>` | `vnext` | 阶段 2 (`S2.4`) | `domains.jni` | `ref_ctor` | `SharedValue ∧ NeedsDrop` | `fields: { ptr: ptr<T> } (1P)` | 托管堆强引用（1P `ptr<T>`；`gc dyn` 2P、`gc fn` 3P；`SharedValue ∧ NeedsDrop`、`DomainBound`、`¬Send ∧ ¬Sync`、`¬ArenaStorable`、`MayContainStrongGc`）；无 `Boxable` 约束以兼容 `gc dyn` / `gc fn`（具体类型路径仍受 `E0304` 禁直接嵌套/可空内层）；可空写 `gc? T`（`0x0` 空位）；透明单层穿透读写并编织隐式 `KA`/`KB`（`own self` 报 `E0211`）；内建方法闭集 `{ weak, clone, eq, hash }` 遮蔽内层同名方法（冲突提示 `(*g).m(...)`）；`==`/`!=` 按指针身份比较，`Hash` 按指针地址散列（禁 `Ord`）；不得作 `impl` 目标（`E0516`） | `next/03 §1–§4`, `core/02 §2.3.1`, `core/02 §2.5`, `core/02 §3.5` |
| `gc(weak) T`, `GcWeak<T>` | `vnext` | 阶段 2 (`S2.4`) | `domains.jni` | `ref_ctor` | `TrivialCopy` | `8B { entry_idx: u32, gen: u32 }` | 托管堆弱引用（8B `{ entry_idx, gen }`；`TrivialCopy`、`ArenaStorable`、`DomainBound`、`¬Send ∧ ¬Sync`）；只经 `g.weak()` 派生（`new gc(weak)` 报 `E0307`），要求 `T: Boxable`（禁 `gc(weak) dyn` / `gc(weak) fn`，`E0304`）；内建 `null`（`entry_idx = u32::MAX`，`Default = null`）与 C15 观测规范化，`gc(weak)? T` 报 `E0353`、`gc(weak) T?` 报 `E0304`；实现 C15 规范化 `Eq`（禁 `Hash`/`Ord`）；`drop w` 报 `E0221`；不得作 `impl` 目标（`E0516`） | `next/03 §5`, `core/00 §8` |
| `BumpArena` | `vnext` | 阶段 2 (`S2.3`, `P-07`/`P-21 乙`/`P-35`) | `arena.jni` | `opaque_struct` | `UniqueMove ∧ NeedsDrop` | `fields: { head: ptr<u8>, idx: u32, gen: u32 }` | 单所有者批量分配域句柄（`UniqueMove ∧ NeedsDrop`、`¬Send ∧ ¬Sync`、`DomainBound`）；`alloc_str` / `alloc_slice` / `alloc_slice_fill` / `alloc_slice_mut` / `empty_slice` 返回对应的 `arena` 切片/字符串胖指针；块与首块头部地址终身稳定，表项位于全局 `ArenaTable`（S2 单线程下 `owner_domain == current_domain` 恒成立） | `next/04 §1`, `next/04 §3` |
| `arena T`, `ArenaRef<T>` | `vnext` | 阶段 2 (`S2.3`, `P-07`/`P-35`) | `arena.jni` | `ref_ctor` | `TrivialCopy` | `fields: { idx: u32, gen: u32, obj: ptr<T> }` | 只读 Arena 单对象胖指针（16B `{ idx, gen, obj }`，32 位 12B；`TrivialCopy`、`ArenaStorable`、`DomainBound`、`¬Send ∧ ¬Sync`）；元素 `T` 须满足 `ArenaStorable`（`next/04 §6.2`，`E0327`）；内建 `null`（`arena? T` 报 `E0331`），满足 C15 规范化指针级 `Eq`、禁 `Hash`/`Ord` | `next/04 §1.2`, `next/04 §4.1` |
| `arena(mut) T`, `ArenaMutRef<T>` | `vnext` | 阶段 2 (`S2.3`, `P-07`/`P-35`) | `arena.jni` | `ref_ctor` | `TrivialCopy` | `fields: { idx: u32, gen: u32, obj: ptr<T> }` | 可写 Arena 单对象胖指针（16B `{ idx, gen, obj }`；`TrivialCopy`、`ArenaStorable`、`DomainBound`）；`T` 须满足 `ArenaStorable`（`next/04 §6.2`）；内建 `null`（`arena(mut)? T` 报 `E0331`）；默认轨写经 `get_mut()`/`set()`（冲突返回 `ArenaError.Borrowed`），`@safe` 直访支持字段赋值、`*x = v` 与单对象 `mut self`/`mut` 实参（首块头部 `active_reads`/`active_muts` 侧表写独占，冲突报 `RUNTIME_BORROW_VIOLATION`，失效报 `ARENA_STALE_ACCESS`）；可隐式降级为 `arena T` | `next/04 §4.2`, `P-07 §3.3.1`, `P-35` |
| `arena str`, `ArenaStr` | `vnext` | 阶段 2 (`S2.3`, `P-07`/`P-35`) | `arena.jni` | `ref_ctor` | `TrivialCopy` | `fields: { idx: u32, gen: u32, data: ptr<u8>, len: usize }` | Arena 只读字符串胖指针（24B `{ idx, gen, ptr, len }`，32 位 16B；`TrivialCopy`、`ArenaStorable`、`¬IsView`、`DomainBound`）；`arena(mut) str` 报 `E0323`；`s[i..j]` 同域零拷贝子串；`==` 按 C15 规范化胖指针身份比较（与 `str`/字面量混写报 `E0345`，按内容比较写 `p.get()? == t.get()?` / `*p == *t`），禁 `Hash`/`Ord` | `next/04 §6.5`, `P-07 §3.3.2` |
| `arena []T`, `ArenaSlice<T>` | `vnext` | 阶段 2 (`S2.3`, `P-07`/`P-35`) | `arena.jni` | `ref_ctor` | `TrivialCopy` | `fields: { idx: u32, gen: u32, data: ptr<T>, len: usize }` | Arena 只读动态切片胖指针（24B `{ idx, gen, ptr, len }`，32 位 16B；`TrivialCopy`、`ArenaStorable`、`¬IsView`、`DomainBound`）；元素 `T` 须满足 `ArenaStorable`（`next/04 §6.2`，`E0327`）；经 `s.get()?` / `*s` 借出 `[]T` 视图持 `KR` 且零警告；`s[i..j]` 零拷贝子切片 | `next/04 §6.6`, `P-07 §3.3.2` |
| `arena(mut) []T`, `ArenaMutSlice<T>` | `vnext` | 阶段 2 (`S2.3`, `P-07`/`P-35`/`P-38`) | `arena.jni` | `ref_ctor` | `TrivialCopy` | `fields: { idx: u32, gen: u32, data: ptr<T>, len: usize }` | Arena 可写动态切片胖指针（24B `{ idx, gen, ptr, len }`，32 位 16B；`TrivialCopy`、`ArenaStorable`、`¬IsView`、`DomainBound`）；元素 `T` 须满足 `ArenaStorable`（`next/04 §6.2`，`E0327`）；`s.get_mut()?` 整段登记 `active_slice_muts` 并返回一等独占切片 `mut []T`（免逐元素检查点，全入口反向求交 `active_slice_muts`）；窄化为 `arena []T` 或借出只读 `[]T` 报 `W0306`（可用 `@safe` 消除） | `next/04 §6.6`, `P-07 §3.3.2`, `P-38` |
<!-- BUILTIN_TYPES_END -->

---

## 2. 表 2：内建具名错误与 64 位复合错误码登记表 (`BUILTIN_ERRORS`)

按 `core/04 §1.1` 第 2 条，每个内建错误变体的 64 位判别码为 `(fnv1a_32(typeKey) << 32) | fnv1a_32(variantKey)`（解释为有符号二补数 `i64`）：

<!-- BUILTIN_ERRORS_START -->
| 错误名 | 状态 | 实施阶段 / 依赖提案 | 蓝图文件 | 变体列表 (`variantKey`) | 高 32 位类型哈希键 (`typeKey`) | 低 32 位变体哈希键 (`variantKey`) | 定义处 |
| :--- | :---: | :---: | :--- | :--- | :--- | :--- | :--- |
| `BoundsError` | `现行` | 阶段 1 (MVP) | `marker.jni` | `OutOfBounds` | `"builtin.BoundsError"` | `"OutOfBounds"` | `core/01 §2` |
| `CastError` | `现行` | 阶段 1 (MVP) | `marker.jni` | `OutOfRange` | `"builtin.CastError"` | `"OutOfRange"` | `core/01 §1.3` |
| `StrError` | `现行` | 阶段 1 (MVP) | `string.jni` | `InvalidUtf8`, `InvalidUtf8Boundary`, `OutOfBounds`, `DynamicLiteralPoolDisabled` | `"builtin.StrError"` | 各变体名原串 | `core/01 §3.2`, `surface/03 §4` |
| `ArenaError` | `现行` | 阶段 2 (`S2.3-1a`) | `domains.jni` | `Invalid`, `Borrowed` | `"builtin.ArenaError"` | 各变体名原串 | `next/04 §4.1` |
| `HandleError` | `现行` | 阶段 2 (`S2.2`) | `domains.jni` | `Invalid`, `Borrowed` | `"builtin.HandleError"` | 各变体名原串 | `next/05 §3` |
<!-- BUILTIN_ERRORS_END -->

---

## 3. 表 3：内建定宽原语关联常量登记表 (`BUILTIN_CONSTS`)

12 个定宽标量原语（`i8`..`u64`、`f32`、`f64`、`bool`、`char`）与 2 个平台字长透明别名（`isize`、`usize`）在词法层均为普通标识符 `ident`（`next/00 §1.2`），`<Scalar>.<CONST>` 在表达式中解析为 `FieldExpr`（关联常量访问），与承载数学超越常数（`PI`/`TAU`/`E`）的 `std.math` 正交分离。`isize` 与 `usize` 经 `@builtin(target_alias)` 自动继承目标定宽整数（64 位下 `i64`/`u64`，32 位下 `i32`/`u32`）的 `MIN`、`MAX`、`BITS` 常量；以下 44 个定宽标量常量均携带合法的编译期常量表达式初值 `= Expr`：

<!-- BUILTIN_CONSTS_START -->
| 宿主原语类型 | 关联常量名 | 状态 | 实施阶段 / 依赖提案 | 蓝图文件 | 常量类型 | 初值表达式 (`= Expr`) | 定义处 |
| :--- | :--- | :---: | :---: | :--- | :---: | :--- | :--- |
| `i8` | `MIN` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `i8` | `= -128`（最小可表示有符号值 $-2^7$） | `core/01 §1` |
| `i8` | `MAX` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `i8` | `= 127`（最大可表示有符号值 $2^7-1$） | `core/01 §1` |
| `i8` | `BITS` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `u32` | `= 8`（类型位宽） | `core/01 §1` |
| `i16` | `MIN` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `i16` | `= -32768`（最小可表示有符号值 $-2^{15}$） | `core/01 §1` |
| `i16` | `MAX` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `i16` | `= 32767`（最大可表示有符号值 $2^{15}-1$） | `core/01 §1` |
| `i16` | `BITS` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `u32` | `= 16`（类型位宽） | `core/01 §1` |
| `i32` | `MIN` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `i32` | `= -2147483648`（最小可表示有符号值 $-2^{31}$） | `core/01 §1` |
| `i32` | `MAX` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `i32` | `= 2147483647`（最大可表示有符号值 $2^{31}-1$） | `core/01 §1` |
| `i32` | `BITS` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `u32` | `= 32`（类型位宽） | `core/01 §1` |
| `i64` | `MIN` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `i64` | `= -9223372036854775807 - 1`（最小可表示有符号值 $-2^{63}$） | `core/01 §1` |
| `i64` | `MAX` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `i64` | `= 9223372036854775807`（最大可表示有符号值 $2^{63}-1$） | `core/01 §1` |
| `i64` | `BITS` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `u32` | `= 64`（类型位宽） | `core/01 §1` |
| `u8` | `MIN` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `u8` | `= 0`（最小可表示无符号值） | `core/01 §1` |
| `u8` | `MAX` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `u8` | `= 255`（最大可表示无符号值 $2^8-1$） | `core/01 §1` |
| `u8` | `BITS` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `u32` | `= 8`（类型位宽） | `core/01 §1` |
| `u16` | `MIN` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `u16` | `= 0`（最小可表示无符号值） | `core/01 §1` |
| `u16` | `MAX` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `u16` | `= 65535`（最大可表示无符号值 $2^{16}-1$） | `core/01 §1` |
| `u16` | `BITS` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `u32` | `= 16`（类型位宽） | `core/01 §1` |
| `u32` | `MIN` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `u32` | `= 0`（最小可表示无符号值） | `core/01 §1` |
| `u32` | `MAX` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `u32` | `= 4294967295`（最大可表示无符号值 $2^{32}-1$） | `core/01 §1` |
| `u32` | `BITS` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `u32` | `= 32`（类型位宽） | `core/01 §1` |
| `u64` | `MIN` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `u64` | `= 0`（最小可表示无符号值） | `core/01 §1` |
| `u64` | `MAX` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `u64` | `= ~0`（最大可表示无符号值 $2^{64}-1$） | `core/01 §1` |
| `u64` | `BITS` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `u32` | `= 64`（类型位宽） | `core/01 §1` |
| `f32` | `MIN` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `f32` | `= -3.40282347e+38`（最小有限值） | `core/01 §1` |
| `f32` | `MAX` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `f32` | `= 3.40282347e+38`（最大有限值） | `core/01 §1` |
| `f32` | `MIN_POSITIVE` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `f32` | `= 1.17549435e-38`（最小正规格化数 $2^{-126}$） | `core/01 §1` |
| `f32` | `EPSILON` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `f32` | `= 1.19209290e-7`（机器精度 $2^{-23}$） | `core/01 §1` |
| `f32` | `INFINITY` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `f32` | `= (1.0 / 0.0).as<f32>()`（IEEE 754 正无穷 $+\infty$） | `core/01 §1` |
| `f32` | `NEG_INFINITY` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `f32` | `= (-1.0 / 0.0).as<f32>()`（IEEE 754 负无穷 $-\infty$） | `core/01 §1` |
| `f32` | `NAN` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `f32` | `= (0.0 / 0.0).as<f32>()`（IEEE 754 静默 `NaN`） | `core/01 §1` |
| `f32` | `BITS` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `u32` | `= 32`（类型位宽） | `core/01 §1` |
| `f64` | `MIN` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `f64` | `= -1.7976931348623157e+308`（最小有限值） | `core/01 §1` |
| `f64` | `MAX` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `f64` | `= 1.7976931348623157e+308`（最大有限值） | `core/01 §1` |
| `f64` | `MIN_POSITIVE` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `f64` | `= 2.2250738585072014e-308`（最小正规格化数 $2^{-1022}$） | `core/01 §1` |
| `f64` | `EPSILON` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `f64` | `= 2.2204460492503131e-16`（机器精度 $2^{-52}$） | `core/01 §1` |
| `f64` | `INFINITY` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `f64` | `= 1.0 / 0.0`（IEEE 754 正无穷 $+\infty$） | `core/01 §1` |
| `f64` | `NEG_INFINITY` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `f64` | `= -1.0 / 0.0`（IEEE 754 负无穷 $-\infty$） | `core/01 §1` |
| `f64` | `NAN` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `f64` | `= 0.0 / 0.0`（IEEE 754 静默 `NaN`） | `core/01 §1` |
| `f64` | `BITS` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `u32` | `= 64`（类型位宽） | `core/01 §1` |
| `char` | `MIN` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `char` | `= '\0'`（最小 Unicode 标量值 `U+0000`） | `core/01 §1` |
| `char` | `MAX` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `char` | `= '\u{10FFFF}'`（最大合法 Unicode 标量值 `U+10FFFF`） | `core/01 §1` |
| `char` | `REPLACEMENT_CHAR` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `char` | `= '\u{FFFD}'`（Unicode 替换字符 `U+FFFD`） | `core/01 §1` |
| `char` | `BITS` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `u32` | `= 32`（类型位宽） | `core/01 §1` |
<!-- BUILTIN_CONSTS_END -->

---

## 4. 表 4：内建关联函数与实例方法全量登记表 (`BUILTIN_METHODS` & `BUILTIN_FUNCS`)

<!-- BUILTIN_METHODS_START -->
| 宿主类型 | 方法/关联函数 | 状态 | 实施阶段 / 依赖提案 | 蓝图文件 | 类型参数 | 形参列表（含模态） | 返回类型与错误通道 | `retView` | `形态` | 契约子句（`requires` / `ensures` / `drops`） | 规范出处 |
| :--- | :--- | :---: | :---: | :--- | :---: | :--- | :--- | :---: | :---: | :--- | :--- |
| `FaultCode` | `name` | `现行` | 阶段 1 末 (`P-17`) | `marker.jni` | `—` | `(self)` | `str` | `—` | `—` | `—` *(返回 `next/08 §4` 登记的标准大写故障名静态切片，`Origin = ∅`)* | `core/04 §7.5`, `next/08 §4` |
| `Eq` *(trait)* | `eq` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`/`P-15`) | `marker.jni` | `—` | `(self, other: Self)` | `bool` | `—` | `—` | `—` | `core/01 §8`, `next/01 §1.2` |
| `Ord` *(trait)* | `cmp` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`/`P-15`) | `marker.jni` | `—` | `(self, other: Self)` | `Ordering` | `—` | `—` | `—` | `core/01 §8`, `next/01 §1.2` |
| `Hash` *(trait)* | `hash` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `marker.jni` | `—` | `(self)` | `u64` | `—` | `—` | `—` | `core/01 §8`, `next/01 §1.2` |
| `Default` *(trait)* | `default` | `现行` | 阶段 1 末 (`P-17`) | `marker.jni` | `—` | `()` | `Self` | `—` | `—` | `—` | `next/01 §1.2` |
| `Clone` *(trait)* | `clone` | `现行` | 阶段 1 末 (`P-17`) | `marker.jni` | `—` | `(self)` | `Self` | `—` | `—` | `—` | `next/01 §1.2` |
| `AnyError` | `error_code` | `现行` | 阶段 1 (MVP) | `marker.jni` | `—` | `(self)` | `i64` | `—` | `—` | `—` | `core/04 §1.1` |
| `AnyError` | `message` | `现行` | 阶段 1 (MVP) | `marker.jni` | `—` | `(self)` | `String` | `—` | `—` | `—` | `core/04 §1.1` |
| `AnyError` | `format` | `现行` | 阶段 1 (MVP) | `marker.jni` | `—` | `(self)` | `String` | `—` | `—` | `—` | `core/04 §1.1` |
| 全体具名 `error`（无条件合成） | `error_code` | `现行` | 阶段 1 (MVP) | `marker.jni` | `—` | `(self)` | `i64` | `—` | `—` | `—` *(手写覆写报 `E0218`)* | `core/04 §1.1` |
| 全体具名 `error`（无条件合成） | `variant_name` | `现行` | 阶段 1 (MVP) | `marker.jni` | `—` | `(self)` | `str` | `—` | `—` | `—` *(静态池字符串切片，`Origin = ∅`；手写覆写报 `E0218`)* | `core/04 §1.1` |
| 全体具名 `error`（无条件合成） | `message` | `现行` | 阶段 1 (MVP) | `marker.jni` | `—` | `(self)` | `String` | `—` | `—` | `—` *(允许用户 `impl` 覆写)* | `core/04 §1.1`, `core/04 §2.3` |
| 全体具名 `error`（无条件合成） | `declared_message` | `现行` | 阶段 1 (MVP) | `marker.jni` | `—` | `(self)` | `String` | `—` | `—` | `—` *(手写覆写报 `E0218`)* | `core/04 §1.1` |
| 全体具名 `error`（无条件合成） | `format` | `现行` | 阶段 1 (MVP) | `marker.jni` | `—` | `(self)` | `String` | `—` | `—` | `—` *(手写覆写报 `E0218`)* | `core/04 §1.1` |
| 全体具名 `error`（无条件合成） | `to_any_error` | `现行` | 阶段 1 (MVP) | `marker.jni` | `—` | `(own self)` | `AnyError` | `—` | `—` | `—` *(无节点 `TrivialCopy` 错误按值复制，含节点 `UniqueMove` 错误移交节点所有权防双析构；手写覆写报 `E0218`)* | `core/04 §1.1`, `core/04 §2.3` |
| 含 `parent` 字段的 `error`（条件合成） | `into_parent` | `现行` | 阶段 1 (MVP) | `marker.jni` | `—` | `(own self)` | `AnyError` | `—` | `—` | `—` *(仅当存在变体含 `parent` 字段时合成；手写报 `E0218`)* | `core/04 §1.1`, `core/04 §2.4` |
| `dyn Trait` / `heap dyn Trait` / `gc dyn Trait` | `dyn_type_id` | `现行` | 阶段 1 末 (`P-15`) | `marker.jni` | `—` | `(self)` | `u64` | `—` | `—` | `—` *(读取 VTable 第 0 槽 64 位类型指纹，与 `typeid<T>()` 匹配)* | `next/01 §3.2.1` |
| `i8` | `to_string` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `String` | `—` | `—` | `—` | `core/01 §3.1` |
| `i8` | `as<U>` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `U` | `(self)` | `U` | `—` | `—` | `—` | `core/01 §1.3` |
| `i8` | `try_as<U>` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `U` | `(self)` | `U ! CastError` | `—` | `—` | `—` | `core/01 §1.3` |
| `i8` | `wrapping_add` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i8)` | `i8` | `—` | `—` | `—` | `core/01 §1.3` |
| `i8` | `wrapping_sub` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i8)` | `i8` | `—` | `—` | `—` | `core/01 §1.3` |
| `i8` | `wrapping_mul` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i8)` | `i8` | `—` | `—` | `—` | `core/01 §1.3` |
| `i8` | `wrapping_neg` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `i8` | `—` | `—` | `—` | `core/01 §1.3` |
| `i8` | `wrapping_shl` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `i8` | `—` | `—` | `—` | `core/01 §1.3` |
| `i8` | `wrapping_shr` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `i8` | `—` | `—` | `—` | `core/01 §1.3` |
| `i8` | `saturating_add` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i8)` | `i8` | `—` | `—` | `—` | `core/01 §1.3` |
| `i8` | `saturating_sub` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i8)` | `i8` | `—` | `—` | `—` | `core/01 §1.3` |
| `i8` | `saturating_mul` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i8)` | `i8` | `—` | `—` | `—` | `core/01 §1.3` |
| `i8` | `checked_add` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i8)` | `i8?` | `—` | `—` | `—` | `core/01 §1.3` |
| `i8` | `checked_sub` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i8)` | `i8?` | `—` | `—` | `—` | `core/01 §1.3` |
| `i8` | `checked_mul` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i8)` | `i8?` | `—` | `—` | `—` | `core/01 §1.3` |
| `i8` | `checked_div` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i8)` | `i8?` | `—` | `—` | `—` | `core/01 §1.3` |
| `i8` | `checked_rem` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i8)` | `i8?` | `—` | `—` | `—` | `core/01 §1.3` |
| `i8` | `checked_neg` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `i8?` | `—` | `—` | `—` | `core/01 §1.3` |
| `i8` | `checked_shl` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `i8?` | `—` | `—` | `—` | `core/01 §1.3` |
| `i8` | `checked_shr` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `i8?` | `—` | `—` | `—` | `core/01 §1.3` |
| `i8` | `count_ones` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `—` | `ensures 0 <= result && result <= 8` | `core/01 §1.3` |
| `i8` | `count_zeros` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `—` | `ensures 0 <= result && result <= 8` | `core/01 §1.3` |
| `i8` | `leading_zeros` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `—` | `ensures 0 <= result && result <= 8` | `core/01 §1.3` |
| `i8` | `trailing_zeros` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `—` | `ensures 0 <= result && result <= 8` | `core/01 §1.3` |
| `i8` | `leading_ones` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `—` | `ensures 0 <= result && result <= 8` | `core/01 §1.3` |
| `i8` | `trailing_ones` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `—` | `ensures 0 <= result && result <= 8` | `core/01 §1.3` |
| `i8` | `rotate_left` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self, n: u32)` | `i8` | `—` | `—` | `—` | `core/01 §1.3` |
| `i8` | `rotate_right` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self, n: u32)` | `i8` | `—` | `—` | `—` | `core/01 §1.3` |
| `i8` | `checked_abs` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `i8?` | `—` | `—` | `—` | `core/01 §1.3` |
| `i8` | `wrapping_abs` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `i8` | `—` | `—` | `—` | `core/01 §1.3` |
| `i8` | `saturating_abs` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `i8` | `—` | `—` | `—` | `core/01 §1.3` |
| `i8` | `unsigned_abs` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `u8` | `—` | `—` | `—` | `core/01 §1.3` |
| `i16` | `to_string` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `String` | `—` | `—` | `—` | `core/01 §3.1` |
| `i16` | `as<U>` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `U` | `(self)` | `U` | `—` | `—` | `—` | `core/01 §1.3` |
| `i16` | `try_as<U>` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `U` | `(self)` | `U ! CastError` | `—` | `—` | `—` | `core/01 §1.3` |
| `i16` | `wrapping_add` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i16)` | `i16` | `—` | `—` | `—` | `core/01 §1.3` |
| `i16` | `wrapping_sub` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i16)` | `i16` | `—` | `—` | `—` | `core/01 §1.3` |
| `i16` | `wrapping_mul` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i16)` | `i16` | `—` | `—` | `—` | `core/01 §1.3` |
| `i16` | `wrapping_neg` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `i16` | `—` | `—` | `—` | `core/01 §1.3` |
| `i16` | `wrapping_shl` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `i16` | `—` | `—` | `—` | `core/01 §1.3` |
| `i16` | `wrapping_shr` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `i16` | `—` | `—` | `—` | `core/01 §1.3` |
| `i16` | `saturating_add` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i16)` | `i16` | `—` | `—` | `—` | `core/01 §1.3` |
| `i16` | `saturating_sub` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i16)` | `i16` | `—` | `—` | `—` | `core/01 §1.3` |
| `i16` | `saturating_mul` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i16)` | `i16` | `—` | `—` | `—` | `core/01 §1.3` |
| `i16` | `checked_add` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i16)` | `i16?` | `—` | `—` | `—` | `core/01 §1.3` |
| `i16` | `checked_sub` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i16)` | `i16?` | `—` | `—` | `—` | `core/01 §1.3` |
| `i16` | `checked_mul` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i16)` | `i16?` | `—` | `—` | `—` | `core/01 §1.3` |
| `i16` | `checked_div` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i16)` | `i16?` | `—` | `—` | `—` | `core/01 §1.3` |
| `i16` | `checked_rem` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i16)` | `i16?` | `—` | `—` | `—` | `core/01 §1.3` |
| `i16` | `checked_neg` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `i16?` | `—` | `—` | `—` | `core/01 §1.3` |
| `i16` | `checked_shl` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `i16?` | `—` | `—` | `—` | `core/01 §1.3` |
| `i16` | `checked_shr` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `i16?` | `—` | `—` | `—` | `core/01 §1.3` |
| `i16` | `to_le_bytes` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(self)` | `[2]u8` | `—` | `—` | `—` | `core/01 §1.3` |
| `i16` | `to_be_bytes` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(self)` | `[2]u8` | `—` | `—` | `—` | `core/01 §1.3` |
| `i16` | `from_le_bytes` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(b: [2]u8)` | `i16` | `—` | `—` | `—` | `core/01 §1.3` |
| `i16` | `from_be_bytes` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(b: [2]u8)` | `i16` | `—` | `—` | `—` | `core/01 §1.3` |
| `i16` | `swap_bytes` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(self)` | `i16` | `—` | `—` | `—` | `core/01 §1.3` |
| `i16` | `count_ones` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `—` | `ensures 0 <= result && result <= 16` | `core/01 §1.3` |
| `i16` | `count_zeros` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `—` | `ensures 0 <= result && result <= 16` | `core/01 §1.3` |
| `i16` | `leading_zeros` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `—` | `ensures 0 <= result && result <= 16` | `core/01 §1.3` |
| `i16` | `trailing_zeros` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `—` | `ensures 0 <= result && result <= 16` | `core/01 §1.3` |
| `i16` | `leading_ones` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `—` | `ensures 0 <= result && result <= 16` | `core/01 §1.3` |
| `i16` | `trailing_ones` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `—` | `ensures 0 <= result && result <= 16` | `core/01 §1.3` |
| `i16` | `rotate_left` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self, n: u32)` | `i16` | `—` | `—` | `—` | `core/01 §1.3` |
| `i16` | `rotate_right` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self, n: u32)` | `i16` | `—` | `—` | `—` | `core/01 §1.3` |
| `i16` | `checked_abs` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `i16?` | `—` | `—` | `—` | `core/01 §1.3` |
| `i16` | `wrapping_abs` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `i16` | `—` | `—` | `—` | `core/01 §1.3` |
| `i16` | `saturating_abs` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `i16` | `—` | `—` | `—` | `core/01 §1.3` |
| `i16` | `unsigned_abs` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `u16` | `—` | `—` | `—` | `core/01 §1.3` |
| `i32` | `to_string` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `String` | `—` | `—` | `—` | `core/01 §3.1` |
| `i32` | `as<U>` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `U` | `(self)` | `U` | `—` | `—` | `—` | `core/01 §1.3` |
| `i32` | `try_as<U>` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `U` | `(self)` | `U ! CastError` | `—` | `—` | `—` | `core/01 §1.3` |
| `i32` | `wrapping_add` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i32)` | `i32` | `—` | `—` | `—` | `core/01 §1.3` |
| `i32` | `wrapping_sub` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i32)` | `i32` | `—` | `—` | `—` | `core/01 §1.3` |
| `i32` | `wrapping_mul` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i32)` | `i32` | `—` | `—` | `—` | `core/01 §1.3` |
| `i32` | `wrapping_neg` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `i32` | `—` | `—` | `—` | `core/01 §1.3` |
| `i32` | `wrapping_shl` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `i32` | `—` | `—` | `—` | `core/01 §1.3` |
| `i32` | `wrapping_shr` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `i32` | `—` | `—` | `—` | `core/01 §1.3` |
| `i32` | `saturating_add` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i32)` | `i32` | `—` | `—` | `—` | `core/01 §1.3` |
| `i32` | `saturating_sub` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i32)` | `i32` | `—` | `—` | `—` | `core/01 §1.3` |
| `i32` | `saturating_mul` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i32)` | `i32` | `—` | `—` | `—` | `core/01 §1.3` |
| `i32` | `checked_add` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i32)` | `i32?` | `—` | `—` | `—` | `core/01 §1.3` |
| `i32` | `checked_sub` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i32)` | `i32?` | `—` | `—` | `—` | `core/01 §1.3` |
| `i32` | `checked_mul` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i32)` | `i32?` | `—` | `—` | `—` | `core/01 §1.3` |
| `i32` | `checked_div` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i32)` | `i32?` | `—` | `—` | `—` | `core/01 §1.3` |
| `i32` | `checked_rem` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i32)` | `i32?` | `—` | `—` | `—` | `core/01 §1.3` |
| `i32` | `checked_neg` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `i32?` | `—` | `—` | `—` | `core/01 §1.3` |
| `i32` | `checked_shl` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `i32?` | `—` | `—` | `—` | `core/01 §1.3` |
| `i32` | `checked_shr` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `i32?` | `—` | `—` | `—` | `core/01 §1.3` |
| `i32` | `to_le_bytes` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(self)` | `[4]u8` | `—` | `—` | `—` | `core/01 §1.3` |
| `i32` | `to_be_bytes` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(self)` | `[4]u8` | `—` | `—` | `—` | `core/01 §1.3` |
| `i32` | `from_le_bytes` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(b: [4]u8)` | `i32` | `—` | `—` | `—` | `core/01 §1.3` |
| `i32` | `from_be_bytes` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(b: [4]u8)` | `i32` | `—` | `—` | `—` | `core/01 §1.3` |
| `i32` | `swap_bytes` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(self)` | `i32` | `—` | `—` | `—` | `core/01 §1.3` |
| `i32` | `count_ones` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `—` | `ensures 0 <= result && result <= 32` | `core/01 §1.3` |
| `i32` | `count_zeros` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `—` | `ensures 0 <= result && result <= 32` | `core/01 §1.3` |
| `i32` | `leading_zeros` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `—` | `ensures 0 <= result && result <= 32` | `core/01 §1.3` |
| `i32` | `trailing_zeros` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `—` | `ensures 0 <= result && result <= 32` | `core/01 §1.3` |
| `i32` | `leading_ones` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `—` | `ensures 0 <= result && result <= 32` | `core/01 §1.3` |
| `i32` | `trailing_ones` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `—` | `ensures 0 <= result && result <= 32` | `core/01 §1.3` |
| `i32` | `rotate_left` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self, n: u32)` | `i32` | `—` | `—` | `—` | `core/01 §1.3` |
| `i32` | `rotate_right` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self, n: u32)` | `i32` | `—` | `—` | `—` | `core/01 §1.3` |
| `i32` | `checked_abs` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `i32?` | `—` | `—` | `—` | `core/01 §1.3` |
| `i32` | `wrapping_abs` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `i32` | `—` | `—` | `—` | `core/01 §1.3` |
| `i32` | `saturating_abs` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `i32` | `—` | `—` | `—` | `core/01 §1.3` |
| `i32` | `unsigned_abs` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `u32` | `—` | `—` | `—` | `core/01 §1.3` |
| `i64` | `to_string` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `String` | `—` | `—` | `—` | `core/01 §3.1` |
| `i64` | `as<U>` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `U` | `(self)` | `U` | `—` | `—` | `—` | `core/01 §1.3` |
| `i64` | `try_as<U>` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `U` | `(self)` | `U ! CastError` | `—` | `—` | `—` | `core/01 §1.3` |
| `i64` | `wrapping_add` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i64)` | `i64` | `—` | `—` | `—` | `core/01 §1.3` |
| `i64` | `wrapping_sub` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i64)` | `i64` | `—` | `—` | `—` | `core/01 §1.3` |
| `i64` | `wrapping_mul` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i64)` | `i64` | `—` | `—` | `—` | `core/01 §1.3` |
| `i64` | `wrapping_neg` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `i64` | `—` | `—` | `—` | `core/01 §1.3` |
| `i64` | `wrapping_shl` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `i64` | `—` | `—` | `—` | `core/01 §1.3` |
| `i64` | `wrapping_shr` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `i64` | `—` | `—` | `—` | `core/01 §1.3` |
| `i64` | `saturating_add` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i64)` | `i64` | `—` | `—` | `—` | `core/01 §1.3` |
| `i64` | `saturating_sub` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i64)` | `i64` | `—` | `—` | `—` | `core/01 §1.3` |
| `i64` | `saturating_mul` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i64)` | `i64` | `—` | `—` | `—` | `core/01 §1.3` |
| `i64` | `checked_add` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i64)` | `i64?` | `—` | `—` | `—` | `core/01 §1.3` |
| `i64` | `checked_sub` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i64)` | `i64?` | `—` | `—` | `—` | `core/01 §1.3` |
| `i64` | `checked_mul` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i64)` | `i64?` | `—` | `—` | `—` | `core/01 §1.3` |
| `i64` | `checked_div` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i64)` | `i64?` | `—` | `—` | `—` | `core/01 §1.3` |
| `i64` | `checked_rem` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: i64)` | `i64?` | `—` | `—` | `—` | `core/01 §1.3` |
| `i64` | `checked_neg` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `i64?` | `—` | `—` | `—` | `core/01 §1.3` |
| `i64` | `checked_shl` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `i64?` | `—` | `—` | `—` | `core/01 §1.3` |
| `i64` | `checked_shr` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `i64?` | `—` | `—` | `—` | `core/01 §1.3` |
| `i64` | `to_le_bytes` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(self)` | `[8]u8` | `—` | `—` | `—` | `core/01 §1.3` |
| `i64` | `to_be_bytes` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(self)` | `[8]u8` | `—` | `—` | `—` | `core/01 §1.3` |
| `i64` | `from_le_bytes` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(b: [8]u8)` | `i64` | `—` | `—` | `—` | `core/01 §1.3` |
| `i64` | `from_be_bytes` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(b: [8]u8)` | `i64` | `—` | `—` | `—` | `core/01 §1.3` |
| `i64` | `swap_bytes` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(self)` | `i64` | `—` | `—` | `—` | `core/01 §1.3` |
| `i64` | `count_ones` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `—` | `ensures 0 <= result && result <= 64` | `core/01 §1.3` |
| `i64` | `count_zeros` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `—` | `ensures 0 <= result && result <= 64` | `core/01 §1.3` |
| `i64` | `leading_zeros` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `—` | `ensures 0 <= result && result <= 64` | `core/01 §1.3` |
| `i64` | `trailing_zeros` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `—` | `ensures 0 <= result && result <= 64` | `core/01 §1.3` |
| `i64` | `leading_ones` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `—` | `ensures 0 <= result && result <= 64` | `core/01 §1.3` |
| `i64` | `trailing_ones` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `—` | `ensures 0 <= result && result <= 64` | `core/01 §1.3` |
| `i64` | `rotate_left` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self, n: u32)` | `i64` | `—` | `—` | `—` | `core/01 §1.3` |
| `i64` | `rotate_right` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self, n: u32)` | `i64` | `—` | `—` | `—` | `core/01 §1.3` |
| `i64` | `checked_abs` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `i64?` | `—` | `—` | `—` | `core/01 §1.3` |
| `i64` | `wrapping_abs` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `i64` | `—` | `—` | `—` | `core/01 §1.3` |
| `i64` | `saturating_abs` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `i64` | `—` | `—` | `—` | `core/01 §1.3` |
| `i64` | `unsigned_abs` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `u64` | `—` | `—` | `—` 经 `target_alias` 在 `isize` 上展开为返回 `usize` | `core/01 §1.3` |
| `u8` | `to_string` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `String` | `—` | `—` | `—` | `core/01 §3.1` |
| `u8` | `as<U>` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `U` | `(self)` | `U` | `—` | `—` | `—` | `core/01 §1.3` |
| `u8` | `try_as<U>` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `U` | `(self)` | `U ! CastError` | `—` | `—` | `—` | `core/01 §1.3` |
| `u8` | `wrapping_add` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u8)` | `u8` | `—` | `—` | `—` | `core/01 §1.3` |
| `u8` | `wrapping_sub` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u8)` | `u8` | `—` | `—` | `—` | `core/01 §1.3` |
| `u8` | `wrapping_mul` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u8)` | `u8` | `—` | `—` | `—` | `core/01 §1.3` |
| `u8` | `wrapping_neg` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `u8` | `—` | `—` | `—` | `core/01 §1.3` |
| `u8` | `wrapping_shl` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `u8` | `—` | `—` | `—` | `core/01 §1.3` |
| `u8` | `wrapping_shr` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `u8` | `—` | `—` | `—` | `core/01 §1.3` |
| `u8` | `saturating_add` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u8)` | `u8` | `—` | `—` | `—` | `core/01 §1.3` |
| `u8` | `saturating_sub` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u8)` | `u8` | `—` | `—` | `—` | `core/01 §1.3` |
| `u8` | `saturating_mul` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u8)` | `u8` | `—` | `—` | `—` | `core/01 §1.3` |
| `u8` | `checked_add` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u8)` | `u8?` | `—` | `—` | `—` | `core/01 §1.3` |
| `u8` | `checked_sub` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u8)` | `u8?` | `—` | `—` | `—` | `core/01 §1.3` |
| `u8` | `checked_mul` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u8)` | `u8?` | `—` | `—` | `—` | `core/01 §1.3` |
| `u8` | `checked_div` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u8)` | `u8?` | `—` | `—` | `—` | `core/01 §1.3` |
| `u8` | `checked_rem` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u8)` | `u8?` | `—` | `—` | `—` | `core/01 §1.3` |
| `u8` | `checked_neg` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `u8?` | `—` | `—` | `—` | `core/01 §1.3` |
| `u8` | `checked_shl` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `u8?` | `—` | `—` | `—` | `core/01 §1.3` |
| `u8` | `checked_shr` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `u8?` | `—` | `—` | `—` | `core/01 §1.3` |
| `u8` | `count_ones` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `—` | `ensures 0 <= result && result <= 8` | `core/01 §1.3` |
| `u8` | `count_zeros` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `—` | `ensures 0 <= result && result <= 8` | `core/01 §1.3` |
| `u8` | `leading_zeros` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `—` | `ensures 0 <= result && result <= 8` | `core/01 §1.3` |
| `u8` | `trailing_zeros` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `—` | `ensures 0 <= result && result <= 8` | `core/01 §1.3` |
| `u8` | `leading_ones` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `—` | `ensures 0 <= result && result <= 8` | `core/01 §1.3` |
| `u8` | `trailing_ones` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `—` | `ensures 0 <= result && result <= 8` | `core/01 §1.3` |
| `u8` | `rotate_left` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self, n: u32)` | `u8` | `—` | `—` | `—` | `core/01 §1.3` |
| `u8` | `rotate_right` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self, n: u32)` | `u8` | `—` | `—` | `—` | `core/01 §1.3` |
| `u16` | `to_string` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `String` | `—` | `—` | `—` | `core/01 §3.1` |
| `u16` | `as<U>` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `U` | `(self)` | `U` | `—` | `—` | `—` | `core/01 §1.3` |
| `u16` | `try_as<U>` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `U` | `(self)` | `U ! CastError` | `—` | `—` | `—` | `core/01 §1.3` |
| `u16` | `wrapping_add` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u16)` | `u16` | `—` | `—` | `—` | `core/01 §1.3` |
| `u16` | `wrapping_sub` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u16)` | `u16` | `—` | `—` | `—` | `core/01 §1.3` |
| `u16` | `wrapping_mul` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u16)` | `u16` | `—` | `—` | `—` | `core/01 §1.3` |
| `u16` | `wrapping_neg` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `u16` | `—` | `—` | `—` | `core/01 §1.3` |
| `u16` | `wrapping_shl` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `u16` | `—` | `—` | `—` | `core/01 §1.3` |
| `u16` | `wrapping_shr` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `u16` | `—` | `—` | `—` | `core/01 §1.3` |
| `u16` | `saturating_add` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u16)` | `u16` | `—` | `—` | `—` | `core/01 §1.3` |
| `u16` | `saturating_sub` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u16)` | `u16` | `—` | `—` | `—` | `core/01 §1.3` |
| `u16` | `saturating_mul` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u16)` | `u16` | `—` | `—` | `—` | `core/01 §1.3` |
| `u16` | `checked_add` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u16)` | `u16?` | `—` | `—` | `—` | `core/01 §1.3` |
| `u16` | `checked_sub` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u16)` | `u16?` | `—` | `—` | `—` | `core/01 §1.3` |
| `u16` | `checked_mul` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u16)` | `u16?` | `—` | `—` | `—` | `core/01 §1.3` |
| `u16` | `checked_div` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u16)` | `u16?` | `—` | `—` | `—` | `core/01 §1.3` |
| `u16` | `checked_rem` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u16)` | `u16?` | `—` | `—` | `—` | `core/01 §1.3` |
| `u16` | `checked_neg` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `u16?` | `—` | `—` | `—` | `core/01 §1.3` |
| `u16` | `checked_shl` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `u16?` | `—` | `—` | `—` | `core/01 §1.3` |
| `u16` | `checked_shr` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `u16?` | `—` | `—` | `—` | `core/01 §1.3` |
| `u16` | `to_le_bytes` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(self)` | `[2]u8` | `—` | `—` | `—` | `core/01 §1.3` |
| `u16` | `to_be_bytes` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(self)` | `[2]u8` | `—` | `—` | `—` | `core/01 §1.3` |
| `u16` | `from_le_bytes` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(b: [2]u8)` | `u16` | `—` | `—` | `—` | `core/01 §1.3` |
| `u16` | `from_be_bytes` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(b: [2]u8)` | `u16` | `—` | `—` | `—` | `core/01 §1.3` |
| `u16` | `swap_bytes` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(self)` | `u16` | `—` | `—` | `—` | `core/01 §1.3` |
| `u16` | `count_ones` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `—` | `ensures 0 <= result && result <= 16` | `core/01 §1.3` |
| `u16` | `count_zeros` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `—` | `ensures 0 <= result && result <= 16` | `core/01 §1.3` |
| `u16` | `leading_zeros` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `—` | `ensures 0 <= result && result <= 16` | `core/01 §1.3` |
| `u16` | `trailing_zeros` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `—` | `ensures 0 <= result && result <= 16` | `core/01 §1.3` |
| `u16` | `leading_ones` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `—` | `ensures 0 <= result && result <= 16` | `core/01 §1.3` |
| `u16` | `trailing_ones` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `—` | `ensures 0 <= result && result <= 16` | `core/01 §1.3` |
| `u16` | `rotate_left` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self, n: u32)` | `u16` | `—` | `—` | `—` | `core/01 §1.3` |
| `u16` | `rotate_right` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self, n: u32)` | `u16` | `—` | `—` | `—` | `core/01 §1.3` |
| `u32` | `to_string` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `String` | `—` | `—` | `—` | `core/01 §3.1` |
| `u32` | `as<U>` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `U` | `(self)` | `U` | `—` | `—` | `—` | `core/01 §1.3` |
| `u32` | `try_as<U>` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `U` | `(self)` | `U ! CastError` | `—` | `—` | `—` | `core/01 §1.3` |
| `u32` | `wrapping_add` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `u32` | `—` | `—` | `—` | `core/01 §1.3` |
| `u32` | `wrapping_sub` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `u32` | `—` | `—` | `—` | `core/01 §1.3` |
| `u32` | `wrapping_mul` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `u32` | `—` | `—` | `—` | `core/01 §1.3` |
| `u32` | `wrapping_neg` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `u32` | `—` | `—` | `—` | `core/01 §1.3` |
| `u32` | `wrapping_shl` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `u32` | `—` | `—` | `—` | `core/01 §1.3` |
| `u32` | `wrapping_shr` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `u32` | `—` | `—` | `—` | `core/01 §1.3` |
| `u32` | `saturating_add` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `u32` | `—` | `—` | `—` | `core/01 §1.3` |
| `u32` | `saturating_sub` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `u32` | `—` | `—` | `—` | `core/01 §1.3` |
| `u32` | `saturating_mul` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `u32` | `—` | `—` | `—` | `core/01 §1.3` |
| `u32` | `checked_add` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `u32?` | `—` | `—` | `—` | `core/01 §1.3` |
| `u32` | `checked_sub` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `u32?` | `—` | `—` | `—` | `core/01 §1.3` |
| `u32` | `checked_mul` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `u32?` | `—` | `—` | `—` | `core/01 §1.3` |
| `u32` | `checked_div` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `u32?` | `—` | `—` | `—` | `core/01 §1.3` |
| `u32` | `checked_rem` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `u32?` | `—` | `—` | `—` | `core/01 §1.3` |
| `u32` | `checked_neg` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `u32?` | `—` | `—` | `—` | `core/01 §1.3` |
| `u32` | `checked_shl` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `u32?` | `—` | `—` | `—` | `core/01 §1.3` |
| `u32` | `checked_shr` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `u32?` | `—` | `—` | `—` | `core/01 §1.3` |
| `u32` | `to_le_bytes` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(self)` | `[4]u8` | `—` | `—` | `—` | `core/01 §1.3` |
| `u32` | `to_be_bytes` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(self)` | `[4]u8` | `—` | `—` | `—` | `core/01 §1.3` |
| `u32` | `from_le_bytes` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(b: [4]u8)` | `u32` | `—` | `—` | `—` | `core/01 §1.3` |
| `u32` | `from_be_bytes` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(b: [4]u8)` | `u32` | `—` | `—` | `—` | `core/01 §1.3` |
| `u32` | `swap_bytes` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(self)` | `u32` | `—` | `—` | `—` | `core/01 §1.3` |
| `u32` | `count_ones` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `—` | `ensures 0 <= result && result <= 32` | `core/01 §1.3` |
| `u32` | `count_zeros` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `—` | `ensures 0 <= result && result <= 32` | `core/01 §1.3` |
| `u32` | `leading_zeros` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `—` | `ensures 0 <= result && result <= 32` | `core/01 §1.3` |
| `u32` | `trailing_zeros` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `—` | `ensures 0 <= result && result <= 32` | `core/01 §1.3` |
| `u32` | `leading_ones` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `—` | `ensures 0 <= result && result <= 32` | `core/01 §1.3` |
| `u32` | `trailing_ones` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `—` | `ensures 0 <= result && result <= 32` | `core/01 §1.3` |
| `u32` | `rotate_left` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self, n: u32)` | `u32` | `—` | `—` | `—` | `core/01 §1.3` |
| `u32` | `rotate_right` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self, n: u32)` | `u32` | `—` | `—` | `—` | `core/01 §1.3` |
| `u64` | `to_string` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `String` | `—` | `—` | `—` | `core/01 §3.1` |
| `u64` | `as<U>` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `U` | `(self)` | `U` | `—` | `—` | `—` | `core/01 §1.3` |
| `u64` | `try_as<U>` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `U` | `(self)` | `U ! CastError` | `—` | `—` | `—` | `core/01 §1.3` |
| `u64` | `wrapping_add` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u64)` | `u64` | `—` | `—` | `—` | `core/01 §1.3` |
| `u64` | `wrapping_sub` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u64)` | `u64` | `—` | `—` | `—` | `core/01 §1.3` |
| `u64` | `wrapping_mul` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u64)` | `u64` | `—` | `—` | `—` | `core/01 §1.3` |
| `u64` | `wrapping_neg` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `u64` | `—` | `—` | `—` | `core/01 §1.3` |
| `u64` | `wrapping_shl` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `u64` | `—` | `—` | `—` | `core/01 §1.3` |
| `u64` | `wrapping_shr` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `u64` | `—` | `—` | `—` | `core/01 §1.3` |
| `u64` | `saturating_add` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u64)` | `u64` | `—` | `—` | `—` | `core/01 §1.3` |
| `u64` | `saturating_sub` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u64)` | `u64` | `—` | `—` | `—` | `core/01 §1.3` |
| `u64` | `saturating_mul` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u64)` | `u64` | `—` | `—` | `—` | `core/01 §1.3` |
| `u64` | `checked_add` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u64)` | `u64?` | `—` | `—` | `—` | `core/01 §1.3` |
| `u64` | `checked_sub` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u64)` | `u64?` | `—` | `—` | `—` | `core/01 §1.3` |
| `u64` | `checked_mul` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u64)` | `u64?` | `—` | `—` | `—` | `core/01 §1.3` |
| `u64` | `checked_div` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u64)` | `u64?` | `—` | `—` | `—` | `core/01 §1.3` |
| `u64` | `checked_rem` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u64)` | `u64?` | `—` | `—` | `—` | `core/01 §1.3` |
| `u64` | `checked_neg` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `u64?` | `—` | `—` | `—` | `core/01 §1.3` |
| `u64` | `checked_shl` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `u64?` | `—` | `—` | `—` | `core/01 §1.3` |
| `u64` | `checked_shr` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `u64?` | `—` | `—` | `—` | `core/01 §1.3` |
| `u64` | `to_le_bytes` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(self)` | `[8]u8` | `—` | `—` | `—` | `core/01 §1.3` |
| `u64` | `to_be_bytes` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(self)` | `[8]u8` | `—` | `—` | `—` | `core/01 §1.3` |
| `u64` | `from_le_bytes` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(b: [8]u8)` | `u64` | `—` | `—` | `—` | `core/01 §1.3` |
| `u64` | `from_be_bytes` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(b: [8]u8)` | `u64` | `—` | `—` | `—` | `core/01 §1.3` |
| `u64` | `swap_bytes` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(self)` | `u64` | `—` | `—` | `—` | `core/01 §1.3` |
| `u64` | `count_ones` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `—` | `ensures 0 <= result && result <= 64` | `core/01 §1.3` |
| `u64` | `count_zeros` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `—` | `ensures 0 <= result && result <= 64` | `core/01 §1.3` |
| `u64` | `leading_zeros` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `—` | `ensures 0 <= result && result <= 64` | `core/01 §1.3` |
| `u64` | `trailing_zeros` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `—` | `ensures 0 <= result && result <= 64` | `core/01 §1.3` |
| `u64` | `leading_ones` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `—` | `ensures 0 <= result && result <= 64` | `core/01 §1.3` |
| `u64` | `trailing_ones` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `—` | `ensures 0 <= result && result <= 64` | `core/01 §1.3` |
| `u64` | `rotate_left` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self, n: u32)` | `u64` | `—` | `—` | `—` | `core/01 §1.3` |
| `u64` | `rotate_right` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self, n: u32)` | `u64` | `—` | `—` | `—` | `core/01 §1.3` |
| `f32` | `to_string` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `String` | `—` | `—` | `—` | `core/01 §3.1` |
| `f32` | `as<U>` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `U` | `(self)` | `U` | `—` | `—` | `—` | `core/01 §1.3` |
| `f32` | `try_as<U>` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `U` | `(self)` | `U ! CastError` | `—` | `—` | `—` | `core/01 §1.3` |
| `f32` | `is_nan` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `bool` | `—` | `—` | `—` | `core/01 §1.3` |
| `f32` | `is_infinite` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `bool` | `—` | `—` | `—` | `core/01 §1.3` |
| `f32` | `is_finite` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `bool` | `—` | `—` | `—` | `core/01 §1.3` |
| `f32` | `total_cmp` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(self, other: f32)` | `Ordering` | `—` | `—` | `—` | `core/01 §1.3`, `next/01 §1.2` |
| `f32` | `to_bits` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(self)` | `u32` | `—` | `—` | `—` | `core/01 §1.3` |
| `f32` | `from_bits` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(bits: u32)` | `f32` | `—` | `—` | `—` | `core/01 §1.3` |
| `f32` | `to_le_bytes` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(self)` | `[4]u8` | `—` | `—` | `—` | `core/01 §1.3` |
| `f32` | `to_be_bytes` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(self)` | `[4]u8` | `—` | `—` | `—` | `core/01 §1.3` |
| `f32` | `from_le_bytes` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(b: [4]u8)` | `f32` | `—` | `—` | `—` | `core/01 §1.3` |
| `f32` | `from_be_bytes` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(b: [4]u8)` | `f32` | `—` | `—` | `—` | `core/01 §1.3` |
| `f32` | `is_sign_positive` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `bool` | `—` | `—` | `—` | `core/01 §1.3` |
| `f32` | `is_sign_negative` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `bool` | `—` | `—` | `—` | `core/01 §1.3` |
| `f32` | `abs` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `f32` | `—` | `—` | `—` | `core/01 §1.3` |
| `f32` | `copysign` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self, sign: f32)` | `f32` | `—` | `—` | `—` | `core/01 §1.3` |
| `f32` | `min` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self, other: f32)` | `f32` | `—` | `—` | `—` IEEE 754 `minNum` | `core/01 §1.3` |
| `f32` | `max` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self, other: f32)` | `f32` | `—` | `—` | `—` IEEE 754 `maxNum` | `core/01 §1.3` |
| `f32` | `clamp` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self, min_val: f32, max_val: f32)` | `f32` | `—` | `—` | `requires min_val <= max_val` 违约触发 `CONTRACT_VIOLATION` | `core/01 §1.3` |
| `f32` | `floor` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `f32` | `—` | `—` | `—` | `core/01 §1.3` |
| `f32` | `ceil` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `f32` | `—` | `—` | `—` | `core/01 §1.3` |
| `f32` | `trunc` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `f32` | `—` | `—` | `—` | `core/01 §1.3` |
| `f32` | `round` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `f32` | `—` | `—` | `—` IEEE 754 `roundTiesToAway` | `core/01 §1.3` |
| `f32` | `fract` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `f32` | `—` | `—` | `—` | `core/01 §1.3` |
| `f32` | `sqrt` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `f32` | `—` | `—` | `—` | `core/01 §1.3` |
| `f32` | `cbrt` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `f32` | `—` | `—` | `—` | `core/01 §1.3` |
| `f32` | `hypot` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self, other: f32)` | `f32` | `—` | `—` | `—` | `core/01 §1.3` |
| `f32` | `exp` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `f32` | `—` | `—` | `—` | `core/01 §1.3` |
| `f32` | `exp2` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `f32` | `—` | `—` | `—` | `core/01 §1.3` |
| `f32` | `ln` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `f32` | `—` | `—` | `—` | `core/01 §1.3` |
| `f32` | `log2` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `f32` | `—` | `—` | `—` | `core/01 §1.3` |
| `f32` | `log10` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `f32` | `—` | `—` | `—` | `core/01 §1.3` |
| `f32` | `powf` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self, n: f32)` | `f32` | `—` | `—` | `—` | `core/01 §1.3` |
| `f32` | `powi` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self, n: i32)` | `f32` | `—` | `—` | `—` | `core/01 §1.3` |
| `f32` | `sin` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `f32` | `—` | `—` | `—` | `core/01 §1.3` |
| `f32` | `cos` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `f32` | `—` | `—` | `—` | `core/01 §1.3` |
| `f32` | `tan` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `f32` | `—` | `—` | `—` | `core/01 §1.3` |
| `f32` | `asin` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `f32` | `—` | `—` | `—` | `core/01 §1.3` |
| `f32` | `acos` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `f32` | `—` | `—` | `—` | `core/01 §1.3` |
| `f32` | `atan` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `f32` | `—` | `—` | `—` | `core/01 §1.3` |
| `f32` | `atan2` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self, other: f32)` | `f32` | `—` | `—` | `—` | `core/01 §1.3` |
| `f64` | `to_string` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `String` | `—` | `—` | `—` | `core/01 §3.1` |
| `f64` | `as<U>` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `U` | `(self)` | `U` | `—` | `—` | `—` | `core/01 §1.3` |
| `f64` | `try_as<U>` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `U` | `(self)` | `U ! CastError` | `—` | `—` | `—` | `core/01 §1.3` |
| `f64` | `is_nan` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `bool` | `—` | `—` | `—` | `core/01 §1.3` |
| `f64` | `is_infinite` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `bool` | `—` | `—` | `—` | `core/01 §1.3` |
| `f64` | `is_finite` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `bool` | `—` | `—` | `—` | `core/01 §1.3` |
| `f64` | `total_cmp` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(self, other: f64)` | `Ordering` | `—` | `—` | `—` | `core/01 §1.3`, `next/01 §1.2` |
| `f64` | `to_bits` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(self)` | `u64` | `—` | `—` | `—` | `core/01 §1.3` |
| `f64` | `from_bits` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(bits: u64)` | `f64` | `—` | `—` | `—` | `core/01 §1.3` |
| `f64` | `to_le_bytes` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(self)` | `[8]u8` | `—` | `—` | `—` | `core/01 §1.3` |
| `f64` | `to_be_bytes` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(self)` | `[8]u8` | `—` | `—` | `—` | `core/01 §1.3` |
| `f64` | `from_le_bytes` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(b: [8]u8)` | `f64` | `—` | `—` | `—` | `core/01 §1.3` |
| `f64` | `from_be_bytes` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `—` | `(b: [8]u8)` | `f64` | `—` | `—` | `—` | `core/01 §1.3` |
| `f64` | `is_sign_positive` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `bool` | `—` | `—` | `—` | `core/01 §1.3` |
| `f64` | `is_sign_negative` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `bool` | `—` | `—` | `—` | `core/01 §1.3` |
| `f64` | `abs` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `f64` | `—` | `—` | `—` | `core/01 §1.3` |
| `f64` | `copysign` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self, sign: f64)` | `f64` | `—` | `—` | `—` | `core/01 §1.3` |
| `f64` | `min` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self, other: f64)` | `f64` | `—` | `—` | `—` IEEE 754 `minNum` | `core/01 §1.3` |
| `f64` | `max` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self, other: f64)` | `f64` | `—` | `—` | `—` IEEE 754 `maxNum` | `core/01 §1.3` |
| `f64` | `clamp` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self, min_val: f64, max_val: f64)` | `f64` | `—` | `—` | `requires min_val <= max_val` 违约触发 `CONTRACT_VIOLATION` | `core/01 §1.3` |
| `f64` | `floor` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `f64` | `—` | `—` | `—` | `core/01 §1.3` |
| `f64` | `ceil` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `f64` | `—` | `—` | `—` | `core/01 §1.3` |
| `f64` | `trunc` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `f64` | `—` | `—` | `—` | `core/01 §1.3` |
| `f64` | `round` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `f64` | `—` | `—` | `—` IEEE 754 `roundTiesToAway` | `core/01 §1.3` |
| `f64` | `fract` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `f64` | `—` | `—` | `—` | `core/01 §1.3` |
| `f64` | `sqrt` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `f64` | `—` | `—` | `—` | `core/01 §1.3` |
| `f64` | `cbrt` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `f64` | `—` | `—` | `—` | `core/01 §1.3` |
| `f64` | `hypot` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self, other: f64)` | `f64` | `—` | `—` | `—` | `core/01 §1.3` |
| `f64` | `exp` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `f64` | `—` | `—` | `—` | `core/01 §1.3` |
| `f64` | `exp2` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `f64` | `—` | `—` | `—` | `core/01 §1.3` |
| `f64` | `ln` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `f64` | `—` | `—` | `—` | `core/01 §1.3` |
| `f64` | `log2` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `f64` | `—` | `—` | `—` | `core/01 §1.3` |
| `f64` | `log10` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `f64` | `—` | `—` | `—` | `core/01 §1.3` |
| `f64` | `powf` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self, n: f64)` | `f64` | `—` | `—` | `—` | `core/01 §1.3` |
| `f64` | `powi` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self, n: i32)` | `f64` | `—` | `—` | `—` | `core/01 §1.3` |
| `f64` | `sin` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `f64` | `—` | `—` | `—` | `core/01 §1.3` |
| `f64` | `cos` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `f64` | `—` | `—` | `—` | `core/01 §1.3` |
| `f64` | `tan` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `f64` | `—` | `—` | `—` | `core/01 §1.3` |
| `f64` | `asin` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `f64` | `—` | `—` | `—` | `core/01 §1.3` |
| `f64` | `acos` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `f64` | `—` | `—` | `—` | `core/01 §1.3` |
| `f64` | `atan` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `f64` | `—` | `—` | `—` | `core/01 §1.3` |
| `f64` | `atan2` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self, other: f64)` | `f64` | `—` | `—` | `—` | `core/01 §1.3` |
| `bool` | `to_string` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `String` | `—` | `—` | `—` | `core/01 §3.1` |
| `char` | `to_string` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `String` | `—` | `—` | `—` | `core/01 §3.1` |
| `char` | `as<U>` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `U` | `(self)` | `U` | `—` | `—` | `—` | `core/01 §1.3` |
| `char` | `try_as<U>` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `U` | `(self)` | `U ! CastError` | `—` | `—` | `—` | `core/01 §1.3` |
| `char` | `from_u32` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(v: u32)` | `char?` | `—` | `—` | `—` | `core/01 §1.3` |
| `char` | `len_utf8` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `—` | `(self)` | `isize` | `—` | `—` | `ensures 1 <= result && result <= 4` | `core/01 §1.3` |
| `char` | `encode_utf8` | `现行` | 阶段 1 (`P-37`/`P-38`) | `scalars.jni` | `—` | `(self, dst: mut []u8)` | `isize` | `—` | `—` | `requires dst.len() >= self.len_utf8()`<br>`ensures result == self.len_utf8()` 写入目标为独占可变字节切片 `dst: mut []u8` | `core/01 §1.3` |
| `char` | `is_ascii` | `现行` | 阶段 1 (`P-36`) | `scalars.jni` | `—` | `(self)` | `bool` | `—` | `—` | `—` | `core/01 §1.3` |
| `char` | `is_ascii_digit` | `现行` | 阶段 1 (`P-36`) | `scalars.jni` | `—` | `(self)` | `bool` | `—` | `—` | `—` | `core/01 §1.3` |
| `char` | `is_ascii_alphabetic` | `现行` | 阶段 1 (`P-36`) | `scalars.jni` | `—` | `(self)` | `bool` | `—` | `—` | `—` | `core/01 §1.3` |
| `char` | `is_ascii_whitespace` | `现行` | 阶段 1 (`P-36`) | `scalars.jni` | `—` | `(self)` | `bool` | `—` | `—` | `—` | `core/01 §1.3` |
| `[]T` | `len` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `T` | `(self)` | `isize` | `—` | `—` | `ensures result >= 0` | `surface/03 §2` |
| `[]T` | `is_empty` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `T` | `(self)` | `bool` | `—` | `—` | `ensures result == (self.len() == 0)` | `surface/03 §2` |
| `[]T` | `slice` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `T` | `(self, start: isize, len: isize)` | `[]T` | `selfIn` | `—` | `requires 0 <= start && 0 <= len && start + len <= self.len()`<br>`ensures result.len() == len` | `surface/03 §2` |
| `[]T` | `get` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `T` | `(self, i: isize)` | `T ! BoundsError` | `—` | `—` | `—` | `core/01 §2` |
| `[]T` | `get_opt` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `T` | `(self, i: isize)` | `T?` | `—` | `—` | `—` | `core/01 §2` |
| `[]T` | `to_string` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `T` | `(self)` | `String` | `—` | `—` | `—` | `core/01 §3.1` |
| `[]T` | `iterate` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `T` | `(self)` | `T` | `—` | `iter` | `内建 `iter fn`（`next/00 §7.2`）：按索引 `0..self.len()` 顺序产出元素 | `next/00 §7.2` |
| `[]T` | `enumerate` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `T` | `(self)` | `(isize, T)` | `—` | `iter` | `内建 `iter fn`（`next/00 §7.2`）：非用户 `iter fn`，供 `for i, x in s.enumerate()` 双绑定解构 (isize, T) 负载 | `next/00 §7.2` |
| `mut []T` | `len` | `现行` | 阶段 1 (`P-38`) | `scalars.jni` | `T` | `(self)` | `isize` | `—` | `—` | `ensures result >= 0` | `surface/03 §2` |
| `mut []T` | `is_empty` | `现行` | 阶段 1 (`P-38`) | `scalars.jni` | `T` | `(self)` | `bool` | `—` | `—` | `ensures result == (self.len() == 0)` | `surface/03 §2` |
| `mut []T` | `as_slice` | `现行` | 阶段 1 (`P-38`) | `scalars.jni` | `T` | `(self)` | `[]T` | `selfIn` | `—` | `ensures result.len() == self.len()` 显式降级为只读共享切片 `[]T`（与隐式 `mut []T ⪯ []T` 等价） | `surface/03 §2`, `core/01 §2` |
| `mut []T` | `slice` | `现行` | 阶段 1 (`P-38`) | `scalars.jni` | `T` | `(self, start: isize, len: isize)` | `[]T` | `selfIn` | `—` | `requires 0 <= start && 0 <= len && start + len <= self.len()`<br>`ensures result.len() == len` 取只读子切片 `[]T`（`len < 0` 报 `BAD_LENGTH`，越界报 `INDEX_OUT_OF_BOUNDS`） | `surface/03 §2` |
| `mut []T` | `slice_mut` | `现行` | 阶段 1 (`P-38`) | `scalars.jni` | `T` | `(self, start: isize, len: isize)` | `mut []T` | `selfIn` | `—` | `requires 0 <= start && 0 <= len && start + len <= self.len()`<br>`ensures result.len() == len` 取独占可变子切片 `mut []T`（`len < 0` 报 `BAD_LENGTH`，越界报 `INDEX_OUT_OF_BOUNDS`） | `surface/03 §2`, `core/01 §2` |
| `mut []T` | `split_at_mut` | `现行` | 阶段 1 (`P-38`) | `scalars.jni` | `T` | `(self, mid: isize)` | `(mut []T, mut []T)` | `selfIn` | `—` | `requires 0 <= mid && mid <= self.len()`<br>`ensures result.p0.len() == mid && result.p1.len() == self.len() - mid` 按 `mid` 拆分为两个不相交独占可变子切片 `(mut []T, mut []T)`（`I-Disjoint`，越界报 `INDEX_OUT_OF_BOUNDS`） | `surface/03 §2`, `core/03 §3.1` |
| `mut []T` | `get` | `现行` | 阶段 1 (`P-38`) | `scalars.jni` | `T` | `(self, i: isize)` | `T ! BoundsError` | `—` | `—` | `—` | `core/01 §2` |
| `mut []T` | `get_opt` | `现行` | 阶段 1 (`P-38`) | `scalars.jni` | `T` | `(self, i: isize)` | `T?` | `—` | `—` | `—` | `core/01 §2` |
| `mut []T` | `swap` | `现行` | 阶段 1 (`P-38`) | `scalars.jni` | `T` | `(self, i: isize, j: isize)` | `void` | `—` | `—` | `requires 0 <= i && i < self.len() && 0 <= j && j < self.len()`<br>`ensures self.len() == old(self.len())`<br>`drops(—)` 原地交换两下标元素（`i == j` 为合法无操作），支持非 `Copy` / `UniqueMove` 元素；同步回写宿主（含 `[N]T` 与 `arena(mut)` 切片） | `surface/03 §2`, `core/01 §2` |
| `mut []T` | `to_string` | `现行` | 阶段 1 (`P-38`) | `scalars.jni` | `T` | `(self)` | `String` | `—` | `—` | `—` | `core/01 §3.1` |
| `mut []T` | `iterate` | `现行` | 阶段 1 (`P-38`) | `scalars.jni` | `T` | `(self)` | `T` | `—` | `iter` | `内建 `iter fn`（`next/00 §7.2`）：按索引 `0..self.len()` 顺序产出元素 | `next/00 §7.2` |
| `mut []T` | `enumerate` | `现行` | 阶段 1 (`P-38`) | `scalars.jni` | `T` | `(self)` | `(isize, T)` | `—` | `iter` | `内建 `iter fn`（`next/00 §7.2`）：非用户 `iter fn`，供 `for i, x in m.enumerate()` 双绑定解构 (isize, T) 负载 | `next/00 §7.2` |
| `[N]T` | `len` | `现行` | 阶段 1 (MVP / `P-17`) | `scalars.jni` | `T, const N: isize` | `(self)` | `isize` | `—` | `—` | `ensures result == N` | `core/01 §2` |
| `[N]T` | `get` | `现行` | 阶段 1 (MVP / `P-17`) | `scalars.jni` | `T, const N: isize` | `(self, i: isize)` | `T ! BoundsError` | `—` | `—` | `—` | `core/01 §2` |
| `[N]T` | `get_opt` | `现行` | 阶段 1 (MVP / `P-17`) | `scalars.jni` | `T, const N: isize` | `(self, i: isize)` | `T?` | `—` | `—` | `—` | `core/01 §2` |
| `[N]T` | `swap` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `T, const N: isize` | `(mut self, i: isize, j: isize)` | `void` | `—` | `—` | `requires 0 <= i && i < self.len() && 0 <= j && j < self.len()`<br>`ensures self.len() == old(self.len())`<br>`drops(—)` 原地交换两下标元素（`i == j` 为合法无操作），支持非 `Copy` / `UniqueMove` 元素；越界触发 `INDEX_OUT_OF_BOUNDS` | `core/01 §2` |
| `[N]T` | `iterate` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `T, const N: isize` | `(self)` | `T` | `—` | `iter` | `内建 `iter fn`（`next/00 §7.2`）：按索引 `0..N` 顺序产出定长数组元素 | `next/00 §7.2` |
| `[N]T` | `enumerate` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `T, const N: isize` | `(self)` | `(isize, T)` | `—` | `iter` | `内建 `iter fn`（`next/00 §7.2`）：非用户 `iter fn`，供 `for i, x in a.enumerate()` 双绑定解构 (isize, T) 负载 | `next/00 §7.2` |
| `[N]T` | `as_slice` | `现行` | 阶段 1 末 (`S2.1b-3` / `P-25`) | `scalars.jni` | `T, const N: isize` | `(self)` | `[]T` | `selfPlace` | `—` | `ensures result.len() == N` | `core/01 §2`, `P-25` |
| `[N]T` | `as_mut_slice` | `现行` | 阶段 1 (`P-37`/`P-38`) | `scalars.jni` | `T, const N: isize` | `(mut self)` | `mut []T` | `selfPlace` | `—` | `ensures result.len() == N`<br>`drops(—)` 取独占可变切片视图 `mut []T`（`mut self`）；写经切片同步回写原数组，存活期独占锁定宿主 `a` | `core/01 §2`, `core/03 §3.1` |
| `[N]T` | `swap` | `现行` | 阶段 1 (`P-37`) | `scalars.jni` | `T, const N: isize` | `(mut self, i: isize, j: isize)` | `void` | `—` | `—` | `requires 0 <= i && i < N && 0 <= j && j < N`<br>`drops(—)` 原地交换两下标元素（`i == j` 为合法无操作），支持非 `Copy` / `UniqueMove` 元素；越界触发 `INDEX_OUT_OF_BOUNDS` | `core/01 §2` |
| `T?` | `take` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `T` | `(mut self)` | `T?` | `—` | `—` | `ensures self == null`<br>`drops(—)` | `core/01 §6`, `surface/03 §1` |
| `Range<T>` | `is_empty` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `T: Ord` | `(self)` | `bool` | `—` | `—` | `—` *(端点不满足 `Ord` 报 `E0515_TRAIT_BOUND_UNSATISFIED`)* | `core/01 §8` |
| `Range<T>` | `contains` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `T: Ord` | `(self, item: T)` | `bool` | `—` | `—` | `—` *(端点不满足 `Ord` 报 `E0515_TRAIT_BOUND_UNSATISFIED`)* | `core/01 §8` |
| `Range<T>` | `iterate` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `T: Int` | `(self)` | `T` | `—` | `iter` | `内建 `iter fn`（`next/00 §7.2`）：半开整数区间 `[start, end)` 递增产出 `T`（不提供 `enumerate`）；`T` 不满足 `Int` 报 `E0515_TRAIT_BOUND_UNSATISFIED` | `next/00 §7.2` |
| `RangeInclusive<T>` | `is_empty` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `T: Ord` | `(self)` | `bool` | `—` | `—` | `—` *(端点不满足 `Ord` 报 `E0515_TRAIT_BOUND_UNSATISFIED`)* | `core/01 §8` |
| `RangeInclusive<T>` | `contains` | `现行` | 阶段 1 末 (`S1.4c`, `P-03`) | `scalars.jni` | `T: Ord` | `(self, item: T)` | `bool` | `—` | `—` | `—` *(端点不满足 `Ord` 报 `E0515_TRAIT_BOUND_UNSATISFIED`)* | `core/01 §8` |
| `RangeInclusive<T>` | `iterate` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `T: Int` | `(self)` | `T` | `—` | `iter` | `内建 `iter fn`（`next/00 §7.2`）：闭整数区间 `[start, end]` 递增产出 `T`（不提供 `enumerate`）；`T` 不满足 `Int` 报 `E0515_TRAIT_BOUND_UNSATISFIED` | `next/00 §7.2` |
| `String` | `from_str` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(s: str)` | `String` | `—` | `—` | `ensures result.len() == s.len()` | `surface/03 §4` |
| `String` | `from_utf8` | `现行` | 阶段 1 (`P-37`) | `string.jni` | `—` | `(bytes: []u8)` | `String ! StrError` | `—` | `—` | `ensures result.len() == bytes.len()` | `core/01 §3.2`, `surface/03 §4` |
| `String` | `from_utf8_lossy` | `现行` | 阶段 1 (`P-37`) | `string.jni` | `—` | `(bytes: []u8)` | `String` | `—` | `—` | `ensures result.len() >= 0` | `core/01 §3.2`, `surface/03 §4` |
| `String` | `as_str` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `str` | `selfPlace` | `—` | `ensures result.len() == self.len()` | `surface/03 §4` |
| `String` | `as_bytes` | `现行` | 阶段 1 (`P-37`/`P-38`) | `string.jni` | `—` | `(self)` | `[]u8` | `selfPlace` | `—` | `ensures result.len() == self.len()` 恒只读字节切片视图 `[]u8`（写元素报 `E0106`，传给 `mut []u8` 报 `E0345`） | `core/01 §3`, `surface/03 §4` |
| `String` | `byte_at` | `现行` | 阶段 1 (`P-37`) | `string.jni` | `—` | `(self, i: isize)` | `u8` | `—` | `—` | `requires 0 <= i && i < self.len()` | `core/01 §3`, `surface/03 §4` |
| `String` | `is_char_boundary` | `现行` | 阶段 1 (`P-37`) | `string.jni` | `—` | `(self, i: isize)` | `bool` | `—` | `—` | `—` | `core/01 §3`, `surface/03 §4` |
| `String` | `trim` | `现行` | 阶段 1 (`P-36`) | `string.jni` | `—` | `(self)` | `str` | `selfPlace` | `—` | `ensures result.len() <= self.len()` | `core/01 §3`, `surface/03 §4` |
| `String` | `starts_with` | `现行` | 阶段 1 (`P-36`) | `string.jni` | `—` | `(self, prefix: str)` | `bool` | `—` | `—` | `—` | `core/01 §3`, `surface/03 §4` |
| `String` | `ends_with` | `现行` | 阶段 1 (`P-36`) | `string.jni` | `—` | `(self, suffix: str)` | `bool` | `—` | `—` | `—` | `core/01 §3`, `surface/03 §4` |
| `String` | `contains` | `现行` | 阶段 1 (`P-36`) | `string.jni` | `—` | `(self, pat: str)` | `bool` | `—` | `—` | `—` | `core/01 §3`, `surface/03 §4` |
| `String` | `find` | `现行` | 阶段 1 (`P-36`) | `string.jni` | `—` | `(self, pat: str)` | `isize?` | `—` | `—` | `—` | `core/01 §3`, `surface/03 §4` |
| `String` | `slice` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self, start: isize, len: isize)` | `str ! StrError` | `selfPlace` | `—` | `—` | `surface/03 §4` |
| `String` | `sub_string` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self, start: isize, len: isize)` | `String ! StrError` | `—` | `—` | `—` | `surface/03 §4` |
| `String` | `push_str` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(mut self, s: str)` | `void` | `—` | `—` | `ensures self.len() == old(self.len()) + s.len()` | `surface/03 §4` |
| `String` | `clear` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(mut self)` | `void` | `—` | `—` | `ensures self.len() == 0` | `surface/03 §4` |
| `String` | `len` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `isize` | `—` | `—` | `ensures result >= 0` | `surface/03 §4` |
| `String` | `is_empty` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `bool` | `—` | `—` | `ensures result == (self.len() == 0)` | `surface/03 §4` |
| `String` | `hash` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `u64` | `—` | `—` | `—` | `surface/03 §4` |
| `String` | `get_literal` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `literal?` | `—` | `—` | `—` | `surface/03 §4` |
| `String` | `create_literal` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `literal ! StrError` | `—` | `—` | `—` | `surface/03 §4` |
| `String` | `to_string` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `String` | `—` | `—` | `ensures result.len() == self.len()` | `core/01 §3.1` |
| `String` | `eq` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self, other: String)` | `bool` | `—` | `—` | `—` | `surface/03 §4` |
| `String` | `iterate` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `char` | `—` | `iter` | `内建 `iter fn`（`next/00 §7.2`）：按 UTF-8 Unicode 标量值顺序解码产出 `char`（不提供 `enumerate`） | `next/00 §7.2` |
| `str` | `len` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `isize` | `—` | `—` | `ensures result >= 0` | `surface/03 §4` |
| `str` | `is_empty` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `bool` | `—` | `—` | `ensures result == (self.len() == 0)` | `surface/03 §4` |
| `str` | `hash` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `u64` | `—` | `—` | `—` | `surface/03 §4` |
| `str` | `slice` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self, start: isize, len: isize)` | `str ! StrError` | `selfIn` | `—` | `—` | `surface/03 §4` |
| `str` | `get_literal` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `literal?` | `—` | `—` | `—` | `surface/03 §4` |
| `str` | `create_literal` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `literal ! StrError` | `—` | `—` | `—` | `surface/03 §4` |
| `str` | `to_string` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `String` | `—` | `—` | `ensures result.len() == self.len()` | `surface/03 §4` |
| `str` | `eq` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self, other: str)` | `bool` | `—` | `—` | `—` | `surface/03 §4` |
| `str` | `as_str` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `str` | `selfIn` | `—` | `ensures result.len() == self.len()` | `surface/03 §4` |
| `str` | `as_bytes` | `现行` | 阶段 1 (`P-37`/`P-38`) | `string.jni` | `—` | `(self)` | `[]u8` | `selfIn` | `—` | `ensures result.len() == self.len()` 恒只读字节切片视图 `[]u8`（写元素报 `E0106`，传给 `mut []u8` 报 `E0345`） | `core/01 §3`, `surface/03 §4` |
| `str` | `byte_at` | `现行` | 阶段 1 (`P-37`) | `string.jni` | `—` | `(self, i: isize)` | `u8` | `—` | `—` | `requires 0 <= i && i < self.len()` | `core/01 §3`, `surface/03 §4` |
| `str` | `is_char_boundary` | `现行` | 阶段 1 (`P-37`) | `string.jni` | `—` | `(self, i: isize)` | `bool` | `—` | `—` | `—` | `core/01 §3`, `surface/03 §4` |
| `str` | `trim` | `现行` | 阶段 1 (`P-36`) | `string.jni` | `—` | `(self)` | `str` | `selfIn` | `—` | `ensures result.len() <= self.len()` | `core/01 §3`, `surface/03 §4` |
| `str` | `starts_with` | `现行` | 阶段 1 (`P-36`) | `string.jni` | `—` | `(self, prefix: str)` | `bool` | `—` | `—` | `—` | `core/01 §3`, `surface/03 §4` |
| `str` | `ends_with` | `现行` | 阶段 1 (`P-36`) | `string.jni` | `—` | `(self, suffix: str)` | `bool` | `—` | `—` | `—` | `core/01 §3`, `surface/03 §4` |
| `str` | `contains` | `现行` | 阶段 1 (`P-36`) | `string.jni` | `—` | `(self, pat: str)` | `bool` | `—` | `—` | `—` | `core/01 §3`, `surface/03 §4` |
| `str` | `find` | `现行` | 阶段 1 (`P-36`) | `string.jni` | `—` | `(self, pat: str)` | `isize?` | `—` | `—` | `—` | `core/01 §3`, `surface/03 §4` |
| `str` | `iterate` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `char` | `—` | `iter` | `内建 `iter fn`（`next/00 §7.2`）：按 UTF-8 Unicode 标量值顺序解码产出 `char`（不提供 `enumerate`） | `next/00 §7.2` |
| `literal` | `iterate` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `char` | `—` | `iter` | `内建 `iter fn`（`next/00 §7.2`）：按 UTF-8 Unicode 标量值顺序解码产出 `char`（不提供 `enumerate`） | `next/00 §7.2` |
| `literal` | `enable_dynamic_pool` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `()` | `void` | `—` | `—` | `—` | `core/01 §3.1` |
| `literal` | `len` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `isize` | `—` | `—` | `ensures result >= 0` | `core/01 §3.1` |
| `literal` | `is_empty` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `bool` | `—` | `—` | `ensures result == (self.len() == 0)` | `core/01 §3.1` |
| `literal` | `hash` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `u64` | `—` | `—` | `—` | `core/01 §3.1` |
| `literal` | `to_string` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `String` | `—` | `—` | `ensures result.len() == self.len()` | `core/01 §3.1` |
| `literal` | `as_bytes` | `现行` | 阶段 1 (`P-37`/`P-38`) | `string.jni` | `—` | `(self)` | `[]u8` | `static` | `—` | `ensures result.len() == self.len()` 静态恒只读字节切片视图 `[]u8`（`Static`，写元素报 `E0106`，传给 `mut []u8` 报 `E0345`） | `core/01 §3.1`, `surface/03 §4` |
| `literal` | `byte_at` | `现行` | 阶段 1 (`P-37`) | `string.jni` | `—` | `(self, i: isize)` | `u8` | `—` | `—` | `requires 0 <= i && i < self.len()` | `core/01 §3.1`, `surface/03 §4` |
| `literal` | `is_char_boundary` | `现行` | 阶段 1 (`P-37`) | `string.jni` | `—` | `(self, i: isize)` | `bool` | `—` | `—` | `—` | `core/01 §3.1`, `surface/03 §4` |
| `literal` | `trim` | `现行` | 阶段 1 (`P-36`) | `string.jni` | `—` | `(self)` | `str` | `static` | `—` | `ensures result.len() <= self.len()` | `core/01 §3.1`, `surface/03 §4` |
| `literal` | `starts_with` | `现行` | 阶段 1 (`P-36`) | `string.jni` | `—` | `(self, prefix: str)` | `bool` | `—` | `—` | `—` | `core/01 §3.1`, `surface/03 §4` |
| `literal` | `ends_with` | `现行` | 阶段 1 (`P-36`) | `string.jni` | `—` | `(self, suffix: str)` | `bool` | `—` | `—` | `—` | `core/01 §3.1`, `surface/03 §4` |
| `literal` | `contains` | `现行` | 阶段 1 (`P-36`) | `string.jni` | `—` | `(self, pat: str)` | `bool` | `—` | `—` | `—` | `core/01 §3.1`, `surface/03 §4` |
| `literal` | `find` | `现行` | 阶段 1 (`P-36`) | `string.jni` | `—` | `(self, pat: str)` | `isize?` | `—` | `—` | `—` | `core/01 §3.1`, `surface/03 §4` |
| `Vec<T>` | `new` | `现行` | 阶段 1 (MVP) | `vec.jni` | `T: NonView` | `()` | `Vec<T>` | `—` | `—` | `ensures result.len() == 0 && result.cap() == 0` | `surface/03 §2` |
| `Vec<T>` | `with_capacity` | `现行` | 阶段 1 (MVP) | `vec.jni` | `T: NonView` | `(cap: isize)` | `Vec<T>` | `—` | `—` | `requires cap >= 0`<br>`ensures result.len() == 0 && result.cap() >= cap` | `surface/03 §2` |
| `Vec<T>` | `push` | `现行` | 阶段 1 (MVP) | `vec.jni` | `T: NonView` | `(mut self, own item: T)` | `void` | `—` | `—` | `ensures self.len() == old(self.len()) + 1`<br>`drops(—)` | `surface/03 §2` |
| `Vec<T>` | `pop` | `现行` | 阶段 1 (MVP) | `vec.jni` | `T: NonView` | `(mut self)` | `T?` | `—` | `—` | `ensures self.len() <= old(self.len())`<br>`drops(—)` | `surface/03 §2` |
| `Vec<T>` | `len` | `现行` | 阶段 1 (MVP) | `vec.jni` | `T: NonView` | `(self)` | `isize` | `—` | `—` | `ensures result >= 0` | `surface/03 §2` |
| `Vec<T>` | `cap` | `现行` | 阶段 1 (MVP) | `vec.jni` | `T: NonView` | `(self)` | `isize` | `—` | `—` | `ensures result >= self.len()` | `surface/03 §2` |
| `Vec<T>` | `is_empty` | `现行` | 阶段 1 (MVP) | `vec.jni` | `T: NonView` | `(self)` | `bool` | `—` | `—` | `ensures result == (self.len() == 0)` | `surface/03 §2` |
| `Vec<T>` | `clear` | `现行` | 阶段 1 (MVP) | `vec.jni` | `T: NonView` | `(mut self)` | `void` | `—` | `—` | `ensures self.len() == 0`<br>`drops(T)` | `surface/03 §2` |
| `Vec<T>` | `reserve` | `现行` | 阶段 1 (MVP) | `vec.jni` | `T: NonView` | `(mut self, additional: isize)` | `void` | `—` | `—` | `requires additional >= 0`<br>`ensures self.cap() >= self.len() + additional`<br>`drops(—)` | `surface/03 §2` |
| `Vec<T>` | `truncate` | `现行` | 阶段 1 (MVP) | `vec.jni` | `T: NonView` | `(mut self, len: isize)` | `void` | `—` | `—` | `requires len >= 0`<br>`ensures self.len() <= len`<br>`drops(T)` | `surface/03 §2` |
| `Vec<T>` | `insert` | `现行` | 阶段 1 (MVP) | `vec.jni` | `T: NonView` | `(mut self, index: isize, own item: T)` | `void` | `—` | `—` | `requires 0 <= index && index <= self.len()`<br>`ensures self.len() == old(self.len()) + 1`<br>`drops(—)` | `surface/03 §2` |
| `Vec<T>` | `remove` | `现行` | 阶段 1 (MVP) | `vec.jni` | `T: NonView` | `(mut self, index: isize)` | `T` | `—` | `—` | `requires 0 <= index && index < self.len()`<br>`ensures self.len() == old(self.len()) - 1`<br>`drops(—)` | `surface/03 §2` |
| `Vec<T>` | `get` | `现行` | 阶段 1 (MVP) | `vec.jni` | `T: NonView` | `(self, i: isize)` | `T ! BoundsError` | `—` | `—` | `—` | `core/01 §2` |
| `Vec<T>` | `get_opt` | `现行` | 阶段 1 (MVP) | `vec.jni` | `T: NonView` | `(self, i: isize)` | `T?` | `—` | `—` | `—` | `core/01 §2` |
| `Vec<T>` | `as_slice` | `现行` | 阶段 1 (MVP) | `vec.jni` | `T: NonView` | `(self)` | `[]T` | `selfPlace` | `—` | `ensures result.len() == self.len()` | `surface/03 §2` |
| `Vec<T>` | `as_mut_slice` | `现行` | 阶段 1 (`P-37`/`P-38`) | `vec.jni` | `T: NonView` | `(mut self)` | `mut []T` | `selfPlace` | `—` | `ensures result.len() == self.len()`<br>`drops(—)` 取独占可变切片视图 `mut []T`（`mut self`）；存活期独占锁定宿主 `v` | `surface/03 §2`, `core/03 §3.1` |
| `Vec<T>` | `swap` | `现行` | 阶段 1 (`P-37`) | `vec.jni` | `T: NonView` | `(mut self, i: isize, j: isize)` | `void` | `—` | `—` | `requires 0 <= i && i < self.len() && 0 <= j && j < self.len()`<br>`ensures self.len() == old(self.len())`<br>`drops(—)` 原地交换两下标元素（`i == j` 为合法无操作），支持非 `Copy` / `UniqueMove` 元素；越界触发 `INDEX_OUT_OF_BOUNDS` | `surface/03 §2` |
| `Vec<T>` | `to_string` | `现行` | 阶段 1 (MVP) | `vec.jni` | `T: NonView` | `(self)` | `String` | `—` | `—` | `—` | `core/01 §3.1` |
| `Vec<T>` | `iterate` | `现行` | 阶段 1 (MVP) | `vec.jni` | `T: NonView` | `(self)` | `T` | `—` | `iter` | `内建 `iter fn`（`next/00 §7.2`）：按索引 `0..self.len()` 顺序产出元素（支撑 `for x in v` 与 `for x in v.iterate()`） | `next/00 §7.2` |
| `Vec<T>` | `enumerate` | `现行` | 阶段 1 (MVP) | `vec.jni` | `T: NonView` | `(self)` | `(isize, T)` | `—` | `iter` | `内建 `iter fn`（`next/00 §7.2`）：非用户 `iter fn`，供 `for i, x in v.enumerate()` 双绑定解构 (isize, T) 负载 | `next/00 §7.2` |
| `Vec<T>` | `extend_from_slice` | `现行` | 阶段 1 (`P-37`) | `vec.jni` | `T: NonView + Clone` | `(mut self, src: []T)` | `void` | `—` | `—` | `ensures self.len() == old(self.len()) + src.len()`<br>`drops(—)` 要求 `T: NonView + Clone`（`E0515`）；克隆中途可恢复故障时逆序析构本次已克隆临时元素，原 `Vec` 完好无损 | `surface/03 §2` |
| `SlotBuf<T>` | `new` | `现行` | 阶段 1 (MVP) | `slots.jni` | `T: NonView` | `(cap: isize)` | `SlotBuf<T>` | `—` | `—` | `requires cap >= 0`<br>`ensures result.len() == 0 && result.cap() == cap` | `surface/03 §3` |
| `SlotBuf<T>` | `put` | `现行` | 阶段 1 (MVP) | `slots.jni` | `T: NonView` | `(mut self, own x: T)` | `SlotPut<T>` | `—` | `—` | `ensures self.len() <= self.cap()`<br>`drops(—)` | `surface/03 §3` |
| `SlotBuf<T>` | `take` | `现行` | 阶段 1 (MVP) | `slots.jni` | `T: NonView` | `(mut self, idx: isize)` | `T?` | `—` | `—` | `ensures self.len() <= old(self.len())`<br>`drops(—)` | `surface/03 §3` |
| `SlotBuf<T>` | `set` | `现行` | 阶段 1 (`P-37`) | `slots.jni` | `T: NonView` | `(mut self, idx: isize, own item: T)` | `T?` | `—` | `—` | `requires 0 <= idx && idx < self.cap()`<br>`ensures self.len() <= self.cap()`<br>`drops(—)` 按槽下标直接写入 `own item` 并返回该槽原值 `T?`（原空则 `len + 1` 返回 `null`，原满则 `len` 不变返回旧值）；`idx` 越出 `[0, self.cap())` 触发 `INDEX_OUT_OF_BOUNDS` | `surface/03 §3` |
| `SlotBuf<T>` | `swap_slots` | `现行` | 阶段 1 (`P-37`) | `slots.jni` | `T: NonView` | `(mut self, i: isize, j: isize)` | `void` | `—` | `—` | `requires 0 <= i && i < self.cap() && 0 <= j && j < self.cap()`<br>`ensures self.len() == old(self.len())`<br>`drops(—)` 交换两槽位（占/空组合均合法，`i == j` 无操作，`len` 不变，占位位图随值同步交换）；越出 `[0, self.cap())` 触发 `INDEX_OUT_OF_BOUNDS` | `surface/03 §3` |
| `SlotBuf<T>` | `clear` | `现行` | 阶段 1 (`P-37`) | `slots.jni` | `T: NonView` | `(mut self)` | `void` | `—` | `—` | `ensures self.len() == 0 && self.cap() == old(self.cap())`<br>`drops(T)` 释放所有已占用槽并清零位图与 `len`，保留原 `cap` | `surface/03 §3` |
| `SlotBuf<T>` | `is_occupied` | `现行` | 阶段 1 (MVP) | `slots.jni` | `T: NonView` | `(self, idx: isize)` | `bool` | `—` | `—` | `—` | `surface/03 §3` |
| `SlotBuf<T>` | `len` | `现行` | 阶段 1 (MVP) | `slots.jni` | `T: NonView` | `(self)` | `isize` | `—` | `—` | `ensures 0 <= result && result <= self.cap()` | `surface/03 §3` |
| `SlotBuf<T>` | `cap` | `现行` | 阶段 1 (MVP) | `slots.jni` | `T: NonView` | `(self)` | `isize` | `—` | `—` | `ensures result >= 0` | `surface/03 §3` |
| `handle(own) T` | `weak` | `现行` | 阶段 2 (`S2.2`, `P-20`) | `domains.jni` | `T: Boxable` | `(self)` | `handle T` | `—` | `—` | `—` *(只复制 `8B { idx, gen }`，不访问句柄表，不移动 `self`)* | `next/05 §1.1` |
| `handle(own) T` | `get` | `现行` | 阶段 2 (`S2.2`, `P-20`) | `domains.jni` | `T: Boxable` | `(self)` | `borrow T ! HandleError` | `—` | `—` | `—` *(`retView` 为 `—`：不冻结持有主柄的容器，可同时借用不同实体)* | `next/05 §2.3` |
| `handle(own) T` | `get_mut` | `现行` | 阶段 2 (`S2.2`, `P-20`) | `domains.jni` | `T: Boxable` | `(self)` | `borrow(mut) T ! HandleError` | `—` | `—` | `—` | `next/05 §2.3` |
| `handle(own) T` | `is_borrowed` | `现行` | 阶段 2 (`S2.2`, `P-20`) | `domains.jni` | `T: Boxable` | `(self)` | `bool` | `—` | `—` | `—` | `next/05 §2.2` |
| `handle T` | `get` | `现行` | 阶段 2 (`S2.2`, `P-20`) | `domains.jni` | `T: Boxable` | `(self)` | `borrow T ! HandleError` | `—` | `—` | `—` | `next/05 §2.3` |
| `handle T` | `get_mut` | `现行` | 阶段 2 (`S2.2`, `P-20`) | `domains.jni` | `T: Boxable` | `(self)` | `borrow(mut) T ! HandleError` | `—` | `—` | `—` | `next/05 §2.3` |
| `handle T` | `is_borrowed` | `现行` | 阶段 2 (`S2.2`, `P-20`) | `domains.jni` | `T: Boxable` | `(self)` | `bool` | `—` | `—` | `—` | `next/05 §2.2` |
| `handle T` | `eq` | `现行` | 阶段 2 (`S2.2`, `P-20`) | `domains.jni` | `T: Boxable` | `(self, other: handle T)` | `bool` | `—` | `—` | `—` *(先按 C15 规范化两个操作数再比较 `{ idx, gen }`；空与失效恒相等)* | `next/05 §1.2`, `next/01 §1.2` |
| `gc T` | `weak` | `vnext` | 阶段 2 (`S2.4`) | `domains.jni` | `T: Boxable` | `(self)` | `gc(weak) T` | `—` | `—` | `—` *(派生 `gc(weak) T`，首次派生时懒分配弱表项并置 `HAS_WEAK`；仅支持满足 `Boxable` 的具体 `T`，`gc dyn`/`gc fn` 不可派生弱引用)* | `next/03 §5.1`, `next/03 §5.2` |
| `gc T` | `clone` | `vnext` | 阶段 2 (`S2.4`) | `domains.jni` | `T` | `(self)` | `gc T` | `—` | `—` | `—` *(递增对象头强引用计数 `rc++` 返回同对象 `gc T`；溢出报可恢复级 `REFCOUNT_OVERFLOW`)* | `next/03 §2.2`, `next/01 §1.2` |
| `gc T` | `eq` | `vnext` | 阶段 2 (`S2.4`) | `domains.jni` | `T` | `(self, other: gc T)` | `bool` | `—` | `—` | `—` *(按 8B 托管对象指针身份比较，不解引用内容；按值比较写 `*a == *b`)* | `next/03 §1`, `next/01 §1.2` |
| `gc T` | `hash` | `vnext` | 阶段 2 (`S2.4`) | `domains.jni` | `T` | `(self)` | `u64` | `—` | `—` | `—` *(按托管对象地址身份散列，与 `gc T.eq` 一致；地址终身恒定)* | `next/03 §1`, `next/01 §1.2` |
| `gc(weak) T` | `upgrade` | `vnext` | 阶段 2 (`S2.4`) | `domains.jni` | `T: Boxable` | `(self)` | `gc? T` | `—` | `—` | `—` *(先判 `entry_idx == u32::MAX`，再查弱表项 `gen` 与 `DEAD` 标志；存活则 `rc++` 返回 `gc T`，失效按 C15 规范化槽位并返回 `null`；计数溢出报 `REFCOUNT_OVERFLOW`)* | `next/03 §5.2` |
| `gc(weak) T` | `is_alive` | `vnext` | 阶段 2 (`S2.4`) | `domains.jni` | `T: Boxable` | `(self)` | `bool` | `—` | `—` | `—` *(只读探测目标对象是否仍存活且未标 `DEAD`；空或失效按 C15 规范化为 `null` 并返回 `false`)* | `next/03 §5.2` |
| `gc(weak) T` | `eq` | `vnext` | 阶段 2 (`S2.4`) | `domains.jni` | `T: Boxable` | `(self, other: gc(weak) T)` | `bool` | `—` | `—` | `—` *(按 C15 规范化后比较 `{ entry_idx, gen }`；空与失效恒相等)* | `next/03 §5.1`, `next/01 §1.2` |
| `BumpArena` | `new` | `vnext` | 阶段 2 (`S2.3`, `P-21 乙`/`P-35`) | `arena.jni` | `—` | `(cap: isize)` | `BumpArena` | `—` | `—` | `requires cap >= 0` *(首块容量 `cap`，`cap < 0` 或超单次分配上限报可恢复级故障 `BAD_LENGTH`，内存不足报致命级 `OUT_OF_MEMORY`)* | `next/04 §1.3`, `next/04 §3.4` |
| `BumpArena` | `alloc_str` | `vnext` | 阶段 2 (`S2.3`, `P-07`/`P-35`) | `arena.jni` | `—` | `(self, s: str)` | `arena str` | `—` | `—` | `—` *(只读借用 `self`，按字节复制到域内，返回 `arena str`)* | `next/04 §6.5` |
| `BumpArena` | `alloc_slice<T>` | `vnext` | 阶段 2 (`S2.3`, `P-07`/`P-35`) | `arena.jni` | `T: ArenaStorable` | `(self, src: []T)` | `arena []T` | `—` | `—` | `—` *(只读借用 `self`，元素 `T` 须满足 `ArenaStorable`（`next/04 §6.2`）；空切片保留所属域 `{ idx, gen }`，返回 `arena []T`)* | `next/04 §6.6`, `P-07 §3.3.2` |
| `BumpArena` | `alloc_slice_fill<T>` | `vnext` | 阶段 2 (`S2.3`, `P-07`/`P-35`) | `arena.jni` | `T: ArenaStorable` | `(self, n: isize, fill: T)` | `arena(mut) []T` | `—` | `—` | `requires n >= 0` *(只读借用 `self`，元素 `T` 须满足 `ArenaStorable`（`next/04 §6.2`）；`n < 0` 或超单次上限/溢出触发可恢复故障 `BAD_LENGTH`，返回 `arena(mut) []T`)* | `next/04 §6.6`, `P-07 §3.3.2` |
| `BumpArena` | `alloc_slice_mut<T>` | `vnext` | 阶段 2 (`S2.3`, `P-07`/`P-35`) | `arena.jni` | `T: ArenaStorable` | `(self, src: []T)` | `arena(mut) []T` | `—` | `—` | `—` *(只读借用 `self`，元素 `T` 须满足 `ArenaStorable`（`next/04 §6.2`），返回 `arena(mut) []T`)* | `next/04 §6.6`, `P-07 §3.3.2` |
| `BumpArena` | `empty_slice<T>` | `vnext` | 阶段 2 (`S2.3`, `P-07`/`P-35`) | `arena.jni` | `T: ArenaStorable` | `(self)` | `arena(mut) []T` | `—` | `—` | `—` *(只读借用 `self`，元素 `T` 须满足 `ArenaStorable`（`next/04 §6.2`）；返回保留 `{ idx, gen }` 的零长非空切片 `arena(mut) []T`，调用点写 `a.empty_slice()`)* | `next/04 §6.6`, `P-07 §3.3.2` |
| `arena T` | `get` | `vnext` | 阶段 2 (`S2.3`, `P-07`/`P-21 乙`/`P-35`) | `arena.jni` | `T` | `(self)` | `T ! ArenaError` | `—` | `—` | `—` *(校验空值、`owner_domain == current_domain` 与 `gen` 并查 `active_muts` 冲突；失配返回 `ArenaError.Invalid`，冲突返回 `ArenaError.Borrowed`；直接局部绑定 `val r = p.get()?`、只读实参 `foo(p.get()?)` 与方法接收者 `p.get()?.m(...)` 为原地只读借用并登记 `active_reads` + `KR`，其余值槽位按位复制 `T`)* | `next/04 §4.1`, `next/04 §4.2`, `P-35` |
| `arena T` | `get_opt` | `vnext` | 阶段 2 (`S2.3`, `P-07`/`P-21 乙`/`P-35`) | `arena.jni` | `T` | `(self)` | `T?` | `—` | `—` | `—` *(同 `get`，失配或借用冲突均返回 `null`)* | `next/04 §4.1`, `P-35` |
| `arena T` | `eq` | `vnext` | 阶段 2 (`S2.3`, `P-07`) | `arena.jni` | `T` | `(self, other: arena T)` | `bool` | `—` | `—` | `—` *(按 C15 规范化后比较胖指针身份 `{ idx, gen, obj }`，不读块内存；按内容比较写 `p.get()? == t.get()?` / `*p == *t`)* | `next/04 §4.2`, `next/01 §1.2` |
| `arena(mut) T` | `get` | `vnext` | 阶段 2 (`S2.3`, `P-07`/`P-21 乙`/`P-35`) | `arena.jni` | `T` | `(self)` | `T ! ArenaError` | `—` | `—` | `—` *(同 `arena T.get`：借用位置原地只读借用并登记 `active_reads` + `KR`，复制位置按位复制 `T`；冲突返回 `ArenaError.Borrowed`)* | `next/04 §4.1`, `next/04 §4.2`, `P-35` |
| `arena(mut) T` | `get_opt` | `vnext` | 阶段 2 (`S2.3`, `P-07`/`P-21 乙`/`P-35`) | `arena.jni` | `T` | `(self)` | `T?` | `—` | `—` | `—` *(同 `get`，失配或借用冲突均返回 `null`)* | `next/04 §4.1`, `P-35` |
| `arena(mut) T` | `get_mut` | `vnext` | 阶段 2 (`S2.3`, `P-07`/`P-21 乙`/`P-35`) | `arena.jni` | `T` | `(self)` | `T ! ArenaError` | `—` | `—` | `—` *(校验后产出局部可写借用绑定，单对象绑定登记入首块头部 `active_muts` 并持 `KR`；失配返回 `ArenaError.Invalid`，与活跃读/写冲突返回 `ArenaError.Borrowed`)* | `next/04 §4.1`, `next/04 §4.2`, `P-35` |
| `arena(mut) T` | `set` | `vnext` | 阶段 2 (`S2.3`, `P-07`/`P-35`) | `arena.jni` | `T` | `(self, value: T)` | `void ! ArenaError` | `—` | `—` | `—` *(校验并过 `active_reads`/`active_muts` 写检查点后整值覆写，失配返回 `ArenaError.Invalid`，冲突返回 `ArenaError.Borrowed`)* | `next/04 §4.2`, `P-07 §3.3.1`, `P-35` |
| `arena(mut) T` | `eq` | `vnext` | 阶段 2 (`S2.3`, `P-07`) | `arena.jni` | `T` | `(self, other: arena(mut) T)` | `bool` | `—` | `—` | `—` *(按 C15 规范化后比较胖指针身份 `{ idx, gen, obj }`)* | `next/04 §4.2`, `next/01 §1.2` |
| `arena str` | `get` | `vnext` | 阶段 2 (`S2.3`, `P-07`/`P-21 乙`) | `arena.jni` | `—` | `(self)` | `str ! ArenaError` | `—` | `—` | `—` *(校验后借出 `str` 视图并持域读者计数 `KR`，派生视图逃出函数报 `E0328`)* | `next/04 §6.5` |
| `arena str` | `get_opt` | `vnext` | 阶段 2 (`S2.3`, `P-07`/`P-21 乙`) | `arena.jni` | `—` | `(self)` | `str?` | `—` | `—` | `—` *(同 `get`，失配返回 `null`)* | `next/04 §6.5` |
| `arena str` | `len` | `vnext` | 阶段 2 (`S2.3`, `P-07`) | `arena.jni` | `—` | `(self)` | `isize` | `—` | `—` | `—` *(只读胖指针 `len` 字段，不查表项；空值得 `0`)* | `next/04 §6.5` |
| `arena str` | `eq` | `vnext` | 阶段 2 (`S2.3`, `P-07`) | `arena.jni` | `—` | `(self, other: arena str)` | `bool` | `—` | `—` | `—` *(按 C15 规范化后比较胖指针身份 `{ idx, gen, ptr, len }`，不读字节；按内容比较写 `p.get()? == t.get()?` / `*p == *t`)* | `next/04 §6.5`, `next/01 §1.2` |
| `arena []T` | `get` | `vnext` | 阶段 2 (`S2.3`, `P-07`/`P-21 乙`) | `arena.jni` | `T` | `(self)` | `[]T ! ArenaError` | `—` | `—` | `—` *(校验后借出只读 `[]T` 视图并持域读者计数 `KR`，零警告；派生视图逃出函数报 `E0328`)* | `next/04 §6.6` |
| `arena []T` | `get_opt` | `vnext` | 阶段 2 (`S2.3`, `P-07`/`P-21 乙`) | `arena.jni` | `T` | `(self)` | `[]? T` | `—` | `—` | `—` *(同 `get`，失配返回 `null`)* | `next/04 §6.6` |
| `arena []T` | `len` | `vnext` | 阶段 2 (`S2.3`, `P-07`) | `arena.jni` | `T` | `(self)` | `isize` | `—` | `—` | `—` *(只读胖指针 `len` 字段，不查表项；空值得 `0`)* | `next/04 §6.6` |
| `arena []T` | `at` | `vnext` | 阶段 2 (`S2.3`, `P-07`/`P-35`) | `arena.jni` | `T` | `(self, i: isize)` | `arena T` | `—` | `—` | `requires 0 <= i && i < self.len()` *(校验 `0 <= i < self.len()`，越界触发 `INDEX_OUT_OF_BOUNDS`，零拷贝返回第 `i` 个元素的单对象胖指针 `arena T`)* | `next/04 §6.6`, `P-07 §3.3.2` |
| `arena []T` | `eq` | `vnext` | 阶段 2 (`S2.3`, `P-07`) | `arena.jni` | `T` | `(self, other: arena []T)` | `bool` | `—` | `—` | `—` *(按 C15 规范化后比较胖指针身份 `{ idx, gen, ptr, len }`)* | `next/04 §6.6`, `next/01 §1.2` |
| `arena(mut) []T` | `get` | `vnext` | 阶段 2 (`S2.3`, `P-07`/`P-21 乙`) | `arena.jni` | `T` | `(self)` | `[]T ! ArenaError` | `—` | `—` | `—` *(校验后借出只读 `[]T` 视图并持 `KR`，触发窄化默认警告 `W0306`、可用 `@safe` 消除)* | `next/04 §6.6`, `P-07 §3.3.2` |
| `arena(mut) []T` | `get_opt` | `vnext` | 阶段 2 (`S2.3`, `P-07`/`P-21 乙`) | `arena.jni` | `T` | `(self)` | `[]? T` | `—` | `—` | `—` *(同 `get`，失配返回 `null`)* | `next/04 §6.6` |
| `arena(mut) []T` | `get_mut` | `vnext` | 阶段 2 (`S2.3`, `P-07`/`P-21 乙`/`P-38`) | `arena.jni` | `T` | `(self)` | `mut []T ! ArenaError` | `—` | `—` | `—` *(校验四表无字节区间重叠后整段登记 `active_slice_muts` 并持 `KR`，返回一等独占可变切片 `mut []T`、`Origin = {arena_local:m@seq}`，原整段 `E0325` 禁令退役，自身写免逐元素检查点)* | `next/04 §6.6`, `P-07 §3.3.2`, `P-38` |
| `arena(mut) []T` | `len` | `vnext` | 阶段 2 (`S2.3`, `P-07`) | `arena.jni` | `T` | `(self)` | `isize` | `—` | `—` | `—` *(只读胖指针 `len` 字段，不查表项；空值得 `0`)* | `next/04 §6.6` |
| `arena(mut) []T` | `at` | `vnext` | 阶段 2 (`S2.3`, `P-07`/`P-35`) | `arena.jni` | `T` | `(self, i: isize)` | `arena(mut) T` | `—` | `—` | `requires 0 <= i && i < self.len()` *(校验 `0 <= i < self.len()`，越界触发 `INDEX_OUT_OF_BOUNDS`，零拷贝返回第 `i` 个元素的可写单对象胖指针 `arena(mut) T`)* | `next/04 §6.6`, `P-07 §3.3.2` |
| `arena(mut) []T` | `eq` | `vnext` | 阶段 2 (`S2.3`, `P-07`) | `arena.jni` | `T` | `(self, other: arena(mut) []T)` | `bool` | `—` | `—` | `—` *(按 C15 规范化后比较胖指针身份 `{ idx, gen, ptr, len }`)* | `next/04 §6.6`, `next/01 §1.2` |
| *(内建类型查询算符)* | `typeid<T>()` | `现行` | 阶段 1 末 (`P-15`) | `marker.jni` | `T` *(`¬IsView(T)` 且非 `void`/`never`，否则报 `E0340`)* | `()` | `u64` | `—` | `—` | `—` | `next/00 §1.5`, `next/01 §3.2.1` |
| *(内建类型查询算符)* | `sizeof<T>()` | `现行` | 阶段 1 末 (`P-15`) | `scalars.jni` | `T` *(完整定长类型，否则报 `E0340`)* | `()` | `usize` | `—` | `—` | `ensures result > 0` | `next/00 §1.5`, `next/01 §3.2.1` |
| *(内建类型查询算符)* | `alignof<T>()` | `现行` | 阶段 1 末 (`P-15`) | `scalars.jni` | `T` *(完整定长类型，否则报 `E0340`)* | `()` | `usize` | `—` | `—` | `ensures result > 0` | `next/00 §1.5`, `next/01 §3.2.1` |
<!-- BUILTIN_METHODS_END -->
