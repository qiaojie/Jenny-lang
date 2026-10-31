# 扩展卷 10：内建类型、错误与方法登记表 (Builtins Registry)

> **所属层级**：全卷共用真值源（第四真值源，与 `next/00` 文法、`next/08` 诊断码、`next/09` 属性并列）
> **成熟度**：**现行**（表中标 `现行` 的条目为阶段 1 MVP 生效条目；标 `vnext` 的条目随对应切片升现行）
> **生成与门禁**：`node src/jenny.ts builtin-sync`（双路生成展示蓝图 `library/builtin/*.jni` 与编译器内建表 `compiler/src/sema/builtins.gen.ts`）/ `node src/jenny.ts builtin-check`（校验两份生成物与本卷 100% 一致）

---

## 0. 定位与登记纪律

1. **第四单一真值源**：本卷是 Jenny **第 0 层语言内建层（`builtin`）** 全部类型、构造器、标记特征、具名错误、原语关联常量与内建方法的**唯一登记处**。任何内建类型、常量、方法签名、错误通道（`! E`）、返回视图借用源（`retView`）或前置/后置契约（`requires` / `ensures`），必须在且仅在本卷四张核心表中维护。
2. **双路生成，零重复维护**：
   * **产物 1（展示型蓝图）**：`library/builtin/{marker,scalars,string,vec,slots}.jni`，仅向人类开发者与编码 LLM 展示内建类型特性、签名与契约；编译器在编译用户代码时**不解析**这些 `.jni` 文件；
   * **产物 2（编译器检验规则表）**：`compiler/src/sema/builtins.gen.ts`，供 `resolver`、`predicates`、`sema/types`、`decl_check`、`ownership_checker` 与 `package` 直接读取；
   * **门禁校验**：`node src/jenny.ts builtin-check` 校验两份生成物与本卷完全一致，且对 `library/builtin/*.jni` 中所有代码块执行 `jenny parse` 零语法错误验证。严禁手改任一生成物。
3. **两层边界铁律（`builtin` vs `std`）**：
   * `builtin` 层符号在所有 `.jn` / `.jni` 编译单元（含无 `Tapestry.toml` 的单文件模式与多模块包模式）中**无条件全局可见**，无需 `import`，内部属主标识为保留串 `"<builtin>"`；
   * 用户顶层声明与全局预导入的 `builtin` 类型、特征或内建错误重名时，报 **`E0317_DUPLICATE_NAME`**；
   * 用户包对名义内建类型（`Vec`、`String`、`SlotBuf`、`SlotPut`、`Range`、`RangeInclusive`、`Ordering`、`AnyError`、`BoundsError`、`CastError`、`StrError`）编写固有 `impl`、或手动 `impl` 四大自动标记特征（`TrivialCopy`、`SharedValue`、`Send`、`Sync`）时，报 **`E0513_ORPHAN_IMPL`**；对关键字原语或切片（`i64`、`str`、`[]T`）编写固有 `impl` 在语法层报 **`E0105_PARSE_ERROR`**；
   * 用户包**允许**为任何内建类型（含名义类型、标量、切片）实现本包自定义的 `trait`（如 `impl MyTrait for Vec<i64>`、`impl MyTrait for i64`）。
4. **机器生成 Schema 与阶段过滤规则**：
   * 四张表均包含 **`状态`（`现行` | `vnext`）** 与 **`实施阶段 / 依赖提案`** 列。`builtin-sync` 仅将阶段 1 条目导出为阶段 1 生成物；归属阶段 2+ 的条目（如表 2 中的 `ArenaError`、`HandleError`）在阶段 1 仅保留登记而不进入阶段 1 默认可见集；
   * 表 4 采用**一行一签名**或**齐次标量族笛卡尔积展开**（仅当同一标量族在同一行内共享 100% 相同的形参列表、返回类型、`retView` 与契约时方可合并）。

---

## 1. 表 1：内建类型、契约与类型构造器登记表 (`BUILTIN_TYPES`)

<!-- BUILTIN_TYPES_START -->
| 名称 | 状态 | 实施阶段 / 依赖提案 | 展示蓝图文件 | 内建类别 (`kind`) | 所有权分类 (`ownership`) | 布局概要 (`layout`) | 编译器内建约束 | 定义处 |
| :--- | :---: | :---: | :--- | :--- | :--- | :--- | :--- | :--- |
| `i8`, `i16`, `i32`, `i64`, `isize`, `u8`, `u16`, `u32`, `u64`, `usize`, `f32`, `f64`, `bool`, `char` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `scalar` | `TrivialCopy` | `1B..8B` 标量值 | 允许 `T { v }` 无损拓宽构造；禁止固有 `impl`（解析期 `E0105`） | `core/01 §1` |
| `[]T` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `view` | `View` | `2P (16B @ 64-bit)` | 借用视图（`IsView = true`）；禁止 `T { v }` 构造（`E0315`）与固有 `impl`（`E0105`） | `core/01 §2`, `core/03` |
| `[N]T` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `type_ctor` | `Structural(T)` | `N * sizeof(T)` | 允许 `[N]T { e1..eN }` 或 `[N]T { fill: v }` 构造（`core/01 §2.1`） | `core/01 §2` |
| `T?` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `type_ctor` | `Structural(T)` | 空位优化或标签联合 | 可空类型构造器（禁止写 `Option<T>`，报 `E0107`） | `core/01 §6`, `core/01 §8` |
| `T ! E` | `现行` | 阶段 1 (MVP) | `marker.jni` | `type_ctor` | `Structural(T, E)` | 结果通道（双寄存器 ABI） | 错误结果构造器（禁止写 `Result<T, E>`，报 `E0107`） | `core/04 §1`, `core/01 §8` |
| `(T1, T2, ...)` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `type_ctor` | `Structural(T1, T2, ...)` | 栈内联积类型 | 匿名元组构造器（至少两项，`.0`/`.1` 访问） | `core/01 §7`, `core/01 §8` |
| `Range<T>`, `RangeInclusive<T>` | `现行` *(标量区间与 `Structural(T)`)* / `vnext` *(泛型 `T: Ord` 随 `S1.5` 升现行)* | 阶段 1 (MVP) / 阶段 1 末 (`S1.5`, `P-03`) | `scalars.jni` | `builtin_struct` | `Structural(T)` | `{ start: T, end: T }` | 区间构造语法 `a..b`（左闭右开）与 `a..=b`（闭区间），所有权与 `NeedsDrop` 按字段 `T` 递归归纳（`现行`）；泛型构造入口要求端点 `T: Ord`（随 `S1.5` 升现行，不满足报 `E0515_TRAIT_BOUND_UNSATISFIED`）；禁止用户固有 `impl`（`E0513`） | `core/01 §8`, `next/00 §1.5` |
| `heap T` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `type_ctor` | `UniqueMove ∧ NeedsDrop` | `1P (8B @ 64-bit)` | 唯一拥有堆盒，经 `new heap` 创建（`surface/03 §1`） | `core/01 §6`, `core/02 §2.2` |
| `String` | `现行` | 阶段 1 (MVP) | `string.jni` | `opaque_struct` | `SharedValue ∧ NeedsDrop` | `2P (16B @ 64-bit)` | 禁止 `String { ... }` 字面量构造（`E0315`）；禁止用户固有 `impl`（`E0513`） | `core/01 §3.2`, `surface/03 §4` |
| `str` | `现行` | 阶段 1 (MVP) | `string.jni` | `view` | `View` | `2P (16B @ 64-bit)` | 借用字符串视图（`IsView = true`）；禁止 `T { v }` 构造（`E0315`）与固有 `impl`（`E0105`） | `core/01 §3.3`, `core/03` |
| `literal` | `现行` | 阶段 1 (MVP) | `string.jni` | `literal_str` | `TrivialCopy` | `2P (16B @ 64-bit)` | 静态/驻留字面量（`literal <: String <: str`）；禁止 `T { v }` 构造（`E0315`） | `core/01 §3.1` |
| `Vec<T>` | `现行` | 阶段 1 (MVP) | `vec.jni` | `opaque_struct` | `UniqueMove ∧ NeedsDrop` | `3P (24B @ 64-bit)` | 禁止 `Vec { ... }` 构造（`E0315`）；禁止用户固有 `impl`（`E0513`） | `core/01 §2`, `surface/03 §2` |
| `SlotBuf<T>` | `现行` | 阶段 1 (MVP) | `slots.jni` | `opaque_struct` | `UniqueMove ∧ NeedsDrop` | `3P (24B @ 64-bit)` | 禁止 `SlotBuf { ... }` 构造（`E0315`）；禁止用户固有 `impl`（`E0513`） | `surface/03 §3` |
| `SlotPut<T>` | `现行` | 阶段 1 (MVP) | `slots.jni` | `builtin_enum` | `Structural(T)` | 标签联合 | 内建枚举 `Placed(i64)` / `Full(T)`；禁止用户固有 `impl`（`E0513`） | `surface/03 §3` |
| `TrivialCopy`, `SharedValue`, `Send`, `Sync` | `现行` | 阶段 1 (MVP) | `marker.jni` | `marker_trait` | `—` | `—` | 编译器自动结构归纳；用户手写 `impl` 报 `E0513_ORPHAN_IMPL` | `core/01 §8`, `next/01 §1.1` |
| `Eq`, `Ord`, `Hash` | `vnext` *(随 `S1.5` 升现行)* | 阶段 1 末 (`S1.4c`/`S1.5`, `P-03`/`P-15`) | `marker.jni` | `builtin_trait` | `—` | `—` | 基础相等/全序/哈希契约（合成与覆写规则见 `next/01 §1.2`） | `core/01 §8`, `next/01 §1.2` |
| `Ordering` | `vnext` *(随 `S1.5` 升现行)* | 阶段 1 末 (`S1.4c`/`S1.5`, `P-03`/`P-15`) | `marker.jni` | `builtin_enum` | `TrivialCopy` | `1B` 枚举 | 内建比较结果枚举 `Less` / `Equal` / `Greater`（禁止用户固有 `impl` `E0513`） | `core/01 §8`, `next/01 §1.2` |
| `AnyError` | `现行` | 阶段 1 (MVP) | `marker.jni` | `error_root` | `UniqueMove ∧ NeedsDrop` | `2P (16B @ 64-bit)` | 万用错误擦除根类型（可能持有 `parent` 链或堆载荷，依 `core/04 §2.3` 严禁按位拷贝，移交须 `own`）；禁止具名构造（`E0315`）与用户固有 `impl`（`E0513`） | `core/04 §1`, `core/04 §2.3` |
| `BoundsError`, `CastError` | `现行` | 阶段 1 (MVP) | `marker.jni` | `builtin_error` | `TrivialCopy` | Tier-1 无载荷错误 | 内建具名错误（无 `parent` 与堆载荷，故为 `TrivialCopy`）；禁止用户固有 `impl`（`E0513`） | `core/01 §1.3`, `core/01 §2` |
| `StrError` | `现行` | 阶段 1 (MVP) | `string.jni` | `builtin_error` | `TrivialCopy` | Tier-1 无载荷错误 | 内建具名错误（无 `parent` 与堆载荷，故为 `TrivialCopy`）；禁止用户固有 `impl`（`E0513`） | `core/01 §3.2`, `surface/03 §4` |
<!-- BUILTIN_TYPES_END -->

---

## 2. 表 2：内建具名错误与 64 位复合错误码登记表 (`BUILTIN_ERRORS`)

按 `core/04 §1.1` 第 2 条，每个内建错误变体的 64 位判别码为 `(fnv1a_32(typeKey) << 32) | fnv1a_32(variantKey)`（解释为有符号二补数 `i64`）：

<!-- BUILTIN_ERRORS_START -->
| 错误名 | 状态 | 实施阶段 / 依赖提案 | 展示蓝图 | 变体列表 (`variantKey`) | 高 32 位类型哈希键 (`typeKey`) | 低 32 位变体哈希键 (`variantKey`) | 定义处 |
| :--- | :---: | :---: | :--- | :--- | :--- | :--- | :--- |
| `BoundsError` | `现行` | 阶段 1 (MVP) | `marker.jni` | `OutOfBounds` | `"builtin.BoundsError"` | `"OutOfBounds"` | `core/01 §2` |
| `CastError` | `现行` | 阶段 1 (MVP) | `marker.jni` | `OutOfRange` | `"builtin.CastError"` | `"OutOfRange"` | `core/01 §1.3` |
| `StrError` | `现行` | 阶段 1 (MVP) | `string.jni` | `InvalidUtf8Boundary`, `OutOfBounds`, `DynamicLiteralPoolDisabled` | `"builtin.StrError"` | 各变体名原串 | `core/01 §3.2`, `surface/03 §4` |
| `ArenaError` | `vnext` | 阶段 2 (`S2.3`) | *(阶段 2 `domains.jni`)* | `Invalid`, `BrandMismatch` | `"builtin.ArenaError"` | 各变体名原串 | `next/04 §4.1` |
| `HandleError` | `vnext` | 阶段 2 (`S2.2`) | *(阶段 2 `domains.jni`)* | `Invalid`, `Borrowed` | `"builtin.HandleError"` | 各变体名原串 | `next/05 §3` |
<!-- BUILTIN_ERRORS_END -->

---

## 3. 表 3：内建原语关联常量登记表 (`BUILTIN_CONSTS`)

`i8`..`u64`、`isize`、`usize`、`f32`、`f64`、`char` 在词法层均为普通标识符 `ident`（`next/00 §1.2`），`<Scalar>.<CONST>` 在表达式中解析为 `FieldExpr`，与承载数学超越常数（`PI`/`TAU`/`E`）的 `std.math` 正交分离：

<!-- BUILTIN_CONSTS_START -->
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
<!-- BUILTIN_CONSTS_END -->

---

## 4. 表 4：内建关联函数与实例方法全量登记表 (`BUILTIN_METHODS` & `BUILTIN_FUNCS`)

<!-- BUILTIN_METHODS_START -->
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
| `Vec<T>` | `get` | `现行` | 阶段 1 (MVP) | `vec.jni` | `T` | `(self, i: i64)` | `T ! BoundsError` | `—` | `—` | `core/01 §2` |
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
| `String` | `slice` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self, start: i64, len: i64)` | `str ! StrError` | `selfPlace` | `—` | `surface/03 §4` |
| `String` | `sub_string` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self, start: i64, len: i64)` | `String ! StrError` | `—` | `—` | `surface/03 §4` |
| `String` | `push_str` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(mut self, s: str)` | `void` | `—` | `ensures self.len() == old(self.len()) + s.len()` | `surface/03 §4` |
| `String` | `clear` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(mut self)` | `void` | `—` | `ensures self.len() == 0` | `surface/03 §4` |
| `String` | `len` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `i64` | `—` | `ensures result >= 0` | `surface/03 §4` |
| `String` | `is_empty` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `bool` | `—` | `ensures result == (self.len() == 0)` | `surface/03 §4` |
| `String` | `hash` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `u64` | `—` | `—` | `surface/03 §4` |
| `String` | `get_literal` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `literal?` | `—` | `—` | `surface/03 §4` |
| `String` | `create_literal` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `literal ! StrError` | `—` | `—` | `surface/03 §4` |
| `String` | `to_string` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `String` | `—` | `ensures result.len() == self.len()` | `core/01 §3.1` |
| `String` | `eq` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self, other: String)` | `bool` | `—` | `—` | `surface/03 §4` |
| `str` | `len` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `i64` | `—` | `ensures result >= 0` | `surface/03 §4` |
| `str` | `is_empty` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `bool` | `—` | `ensures result == (self.len() == 0)` | `surface/03 §4` |
| `str` | `hash` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `u64` | `—` | `—` | `surface/03 §4` |
| `str` | `slice` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self, start: i64, len: i64)` | `str ! StrError` | `selfIn` | `—` | `surface/03 §4` |
| `str` | `get_literal` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `literal?` | `—` | `—` | `surface/03 §4` |
| `str` | `create_literal` | `现行` | 阶段 1 (MVP) | `string.jni` | `—` | `(self)` | `literal ! StrError` | `—` | `—` | `surface/03 §4` |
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
| `[]T` | `get` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `T` | `(self, i: i64)` | `T ! BoundsError` | `—` | `—` | `core/01 §2` |
| `[]T` | `get_opt` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `T` | `(self, i: i64)` | `T?` | `—` | `—` | `core/01 §2` |
| `[]T` | `to_string` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `T` | `(self)` | `String` | `—` | `—` | `core/01 §3.1` |
| `[N]T` | `len` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `T` | `(self)` | `i64` | `—` | `ensures result >= 0` | `core/01 §2` |
| `[N]T` | `get` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `T` | `(self, i: i64)` | `T ! BoundsError` | `—` | `—` | `core/01 §2` |
| `[N]T` | `get_opt` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `T` | `(self, i: i64)` | `T?` | `—` | `—` | `core/01 §2` |
| `T?` | `take` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `T` | `(mut self)` | `T?` | `—` | `ensures self == null` | `core/01 §6`, `surface/03 §1` |
| `Range<T>`, `RangeInclusive<T>` | `is_empty` | `现行` *(标量)* / `vnext` *(`T: Ord` 随 `S1.5` 升现行)* | 阶段 1 (MVP) / 阶段 1 末 (`S1.5`, `P-03`) | `scalars.jni` | `T: Ord` | `(self)` | `bool` | `—` | `—` *(端点不满足 `Ord` 报 `E0515_TRAIT_BOUND_UNSATISFIED`)* | `core/01 §8` |
| `Range<T>`, `RangeInclusive<T>` | `contains` | `现行` *(标量)* / `vnext` *(`T: Ord` 随 `S1.5` 升现行)* | 阶段 1 (MVP) / 阶段 1 末 (`S1.5`, `P-03`) | `scalars.jni` | `T: Ord` | `(self, item: T)` | `bool` | `—` | `—` *(端点不满足 `Ord` 报 `E0515_TRAIT_BOUND_UNSATISFIED`)* | `core/01 §8` |
| `Eq` *(trait)* | `eq` | `vnext` *(随 `S1.5` 升现行)* | 阶段 1 末 (`P-03`/`P-15`) | `marker.jni` | `—` | `(self, other: Self)` | `bool` | `—` | `—` | `core/01 §8`, `next/01 §1.2` |
| `Ord` *(trait)* | `cmp` | `vnext` *(随 `S1.5` 升现行)* | 阶段 1 末 (`P-03`/`P-15`) | `marker.jni` | `—` | `(self, other: Self)` | `Ordering` | `—` | `—` | `core/01 §8`, `next/01 §1.2` |
| `Hash` *(trait)* | `hash` | `vnext` *(随 `S1.5` 升现行)* | 阶段 1 末 (`P-03`) | `marker.jni` | `—` | `(self)` | `u64` | `—` | `—` | `core/01 §8`, `next/01 §1.2` |
| 全体 14 标量 `S` | `to_string` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `String` | `—` | `—` | `core/01 §3.1` |
| 数值/字符标量 `S` | `as<U>` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `U` | `(self)` | `U` | `—` | `—` | `core/01 §1.3` |
| 数值/字符标量 `S` | `try_as<U>` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `U` | `(self)` | `U ! CastError` | `—` | `—` | `core/01 §1.3` |
| 10 个整数标量 `I` | `wrapping_add`, `wrapping_sub`, `wrapping_mul` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: I)` | `I` | `—` | `—` | `core/01 §1.3` |
| 10 个整数标量 `I` | `wrapping_neg` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `I` | `—` | `—` | `core/01 §1.3` |
| 10 个整数标量 `I` | `wrapping_shl`, `wrapping_shr` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `I` | `—` | `—` | `core/01 §1.3` |
| 10 个整数标量 `I` | `saturating_add`, `saturating_sub`, `saturating_mul` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: I)` | `I` | `—` | `—` | `core/01 §1.3` |
| 10 个整数标量 `I` | `checked_add`, `checked_sub`, `checked_mul`, `checked_div`, `checked_rem` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: I)` | `I?` | `—` | `—` | `core/01 §1.3` |
| 10 个整数标量 `I` | `checked_neg` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `I?` | `—` | `—` | `core/01 §1.3` |
| 10 个整数标量 `I` | `checked_shl`, `checked_shr` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self, rhs: u32)` | `I?` | `—` | `—` | `core/01 §1.3` |
| 定宽整数 `u16`, `i16` | `to_le_bytes`, `to_be_bytes` | `vnext` *(随 `S1.5` 升现行)* | 阶段 1 末 (`P-03`) | `scalars.jni` | `—` | `(self)` | `[2]u8` | `—` | `—` | `core/01 §1.3` |
| 定宽整数 `u16`, `i16` | `from_le_bytes`, `from_be_bytes` | `vnext` *(随 `S1.5` 升现行)* | 阶段 1 末 (`P-03`) | `scalars.jni` | `—` | `(b: [2]u8)` | `Self` | `—` | `—` | `core/01 §1.3` |
| 定宽整数 `u32`, `i32` | `to_le_bytes`, `to_be_bytes` | `vnext` *(随 `S1.5` 升现行)* | 阶段 1 末 (`P-03`) | `scalars.jni` | `—` | `(self)` | `[4]u8` | `—` | `—` | `core/01 §1.3` |
| 定宽整数 `u32`, `i32` | `from_le_bytes`, `from_be_bytes` | `vnext` *(随 `S1.5` 升现行)* | 阶段 1 末 (`P-03`) | `scalars.jni` | `—` | `(b: [4]u8)` | `Self` | `—` | `—` | `core/01 §1.3` |
| 定宽整数 `u64`, `i64` | `to_le_bytes`, `to_be_bytes` | `vnext` *(随 `S1.5` 升现行)* | 阶段 1 末 (`P-03`) | `scalars.jni` | `—` | `(self)` | `[8]u8` | `—` | `—` | `core/01 §1.3` |
| 定宽整数 `u64`, `i64` | `from_le_bytes`, `from_be_bytes` | `vnext` *(随 `S1.5` 升现行)* | 阶段 1 末 (`P-03`) | `scalars.jni` | `—` | `(b: [8]u8)` | `Self` | `—` | `—` | `core/01 §1.3` |
| 定宽整数 `u16`, `i16`, `u32`, `i32`, `u64`, `i64` | `swap_bytes` | `vnext` *(随 `S1.5` 升现行)* | 阶段 1 末 (`P-03`) | `scalars.jni` | `—` | `(self)` | `Self` | `—` | `—` | `core/01 §1.3` |
| 2 个浮点标量 `F` (`f32`, `f64`) | `is_nan`, `is_infinite`, `is_finite` | `现行` | 阶段 1 (MVP) | `scalars.jni` | `—` | `(self)` | `bool` | `—` | `—` | `core/01 §1.3` |
| 2 个浮点标量 `F` (`f32`, `f64`) | `total_cmp` | `vnext` *(随 `S1.5` 升现行)* | 阶段 1 末 (`P-03`) | `scalars.jni` | `—` | `(self, other: F)` | `Ordering` | `—` | `—` | `core/01 §1.3`, `next/01 §1.2` |
| `f32` | `to_bits` | `vnext` *(随 `S1.5` 升现行)* | 阶段 1 末 (`P-03`) | `scalars.jni` | `—` | `(self)` | `u32` | `—` | `—` | `core/01 §1.3` |
| `f32` | `from_bits` | `vnext` *(随 `S1.5` 升现行)* | 阶段 1 末 (`P-03`) | `scalars.jni` | `—` | `(bits: u32)` | `f32` | `—` | `—` | `core/01 §1.3` |
| `f32` | `to_le_bytes`, `to_be_bytes` | `vnext` *(随 `S1.5` 升现行)* | 阶段 1 末 (`P-03`) | `scalars.jni` | `—` | `(self)` | `[4]u8` | `—` | `—` | `core/01 §1.3` |
| `f32` | `from_le_bytes`, `from_be_bytes` | `vnext` *(随 `S1.5` 升现行)* | 阶段 1 末 (`P-03`) | `scalars.jni` | `—` | `(b: [4]u8)` | `f32` | `—` | `—` | `core/01 §1.3` |
| `f64` | `to_bits` | `vnext` *(随 `S1.5` 升现行)* | 阶段 1 末 (`P-03`) | `scalars.jni` | `—` | `(self)` | `u64` | `—` | `—` | `core/01 §1.3` |
| `f64` | `from_bits` | `vnext` *(随 `S1.5` 升现行)* | 阶段 1 末 (`P-03`) | `scalars.jni` | `—` | `(bits: u64)` | `f64` | `—` | `—` | `core/01 §1.3` |
| `f64` | `to_le_bytes`, `to_be_bytes` | `vnext` *(随 `S1.5` 升现行)* | 阶段 1 末 (`P-03`) | `scalars.jni` | `—` | `(self)` | `[8]u8` | `—` | `—` | `core/01 §1.3` |
| `f64` | `from_le_bytes`, `from_be_bytes` | `vnext` *(随 `S1.5` 升现行)* | 阶段 1 末 (`P-03`) | `scalars.jni` | `—` | `(b: [8]u8)` | `f64` | `—` | `—` | `core/01 §1.3` |
| 全体具名 `error`（无条件合成） | `error_code` | `现行` | 阶段 1 (MVP) | `marker.jni` | `—` | `(self)` | `i64` | `—` | `—` *(手写覆写报 `E0218`)* | `core/04 §1.1` |
| 全体具名 `error`（无条件合成） | `variant_name` | `现行` | 阶段 1 (MVP) | `marker.jni` | `—` | `(self)` | `str` | `—` | `—` *(静态池字符串切片，`Origin = ∅`；手写覆写报 `E0218`)* | `core/04 §1.1` |
| 全体具名 `error`（无条件合成） | `message` | `现行` | 阶段 1 (MVP) | `marker.jni` | `—` | `(self)` | `String` | `—` | `—` *(允许用户 `impl` 覆写)* | `core/04 §1.1`, `core/04 §2.3` |
| 全体具名 `error`（无条件合成） | `declared_message` | `现行` | 阶段 1 (MVP) | `marker.jni` | `—` | `(self)` | `String` | `—` | `—` *(手写覆写报 `E0218`)* | `core/04 §1.1` |
| 全体具名 `error`（无条件合成） | `format` | `现行` | 阶段 1 (MVP) | `marker.jni` | `—` | `(self)` | `String` | `—` | `—` *(手写覆写报 `E0218`)* | `core/04 §1.1` |
| 全体具名 `error`（无条件合成） | `to_any_error` | `现行` | 阶段 1 (MVP) | `marker.jni` | `—` | `(own self)` | `AnyError` | `—` | `—` *(无节点 `TrivialCopy` 错误按值复制，含节点 `UniqueMove` 错误移交节点所有权防双析构；手写覆写报 `E0218`)* | `core/04 §1.1`, `core/04 §2.3` |
| 含 `parent` 字段的 `error`（条件合成） | `into_parent` | `现行` | 阶段 1 (MVP) | `marker.jni` | `—` | `(own self)` | `AnyError` | `—` | `—` *(仅当存在变体含 `parent` 字段时合成；手写报 `E0218`)* | `core/04 §1.1`, `core/04 §2.4` |
| `AnyError` | `error_code` | `现行` | 阶段 1 (MVP) | `marker.jni` | `—` | `(self)` | `i64` | `—` | `—` | `core/04 §1.1` |
| `AnyError` | `message` | `现行` | 阶段 1 (MVP) | `marker.jni` | `—` | `(self)` | `String` | `—` | `—` | `core/04 §1.1` |
| `AnyError` | `format` | `现行` | 阶段 1 (MVP) | `marker.jni` | `—` | `(self)` | `String` | `—` | `—` | `core/04 §1.1` |
| `dyn Trait` / `heap dyn Trait` / `gc dyn Trait` | `dyn_type_id` | `vnext` *(随 `S1.5` 升现行)* | 阶段 1 末 (`P-15`) | `marker.jni` | `—` | `(self)` | `u64` | `—` | `—` *(读取 VTable 第 0 槽 64 位类型指纹，与 `typeid<T>()` 匹配)* | `next/01 §2.2` |
| *(内建类型查询算符)* | `sizeof<T>()` | `vnext` *(随 `S1.5` 升现行)* | 阶段 1 末 (`P-15`) | `scalars.jni` | `T` *(完整定长类型，否则报 `E0340`)* | `()` | `usize` | `—` | `ensures result > 0` | `next/00 §1.5`, `next/01 §2.2` |
| *(内建类型查询算符)* | `alignof<T>()` | `vnext` *(随 `S1.5` 升现行)* | 阶段 1 末 (`P-15`) | `scalars.jni` | `T` *(完整定长类型，否则报 `E0340`)* | `()` | `usize` | `—` | `ensures result > 0` | `next/00 §1.5`, `next/01 §2.2` |
| *(内建类型查询算符)* | `typeid<T>()` | `vnext` *(随 `S1.5` 升现行)* | 阶段 1 末 (`P-15`) | `marker.jni` | `T` *(`¬IsView(T) ∧ ¬ContainsBrand(T)` 且非 `void`/`never`，否则报 `E0340`)* | `()` | `u64` | `—` | `—` | `next/00 §1.5`, `next/01 §2.2` |
<!-- BUILTIN_METHODS_END -->
