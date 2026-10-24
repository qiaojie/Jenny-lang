# 开发日志：Wave 1 (`v0.2-beta1`) — Layer 0 编译器规范闭环与 `std::prim` / `std::core` / `std::rt` / `std::ffi` 建设

> **日期**：2026-10-19  
> **对应计划**：[`../plan/archive/spec_compiler_std_coevolution_plan.md`](../plan/archive/spec_compiler_std_coevolution_plan.md) Wave 1 (`Step 1.1` ~ `Step 1.3`)
> **对应规范**：[`../design/specs/JENNY_FORMAL_SPEC_v2.0.md`](../design/specs/JENNY_FORMAL_SPEC_v2.0.md)

---

## 1. Step 1.1：编译器形式化规范对齐升级 (`compiler/src/flow/`)

围绕 [`JENNY_FORMAL_SPEC_v2.0.md`](../design/specs/JENNY_FORMAL_SPEC_v2.0.md) §2、§4 与 §10，完成了以下五项核心编译器升级（已提交于 `Commit 59a852f`）：

1. **19 种基础标量类型全量映射 (`codegen_expr.ts` & `codegen_harness.ts`)**：
   * 在 `mapCType` 中补齐 `i8`/`u8`/`i16`/`u16`/`i32`/`u32`/`i64`/`u64`/`i128`/`u128`/`isize`/`usize`/`f16`/`f32`/`f64`/`bool`/`char` 到 C99 固定宽度类型（`int8_t` .. `__int128`、`float`/`double`、`uint32_t`）的精确映射；
   * 在 `codegen_harness.ts` 的契约模糊测试器（Contract Fuzzer）中为所有新增标量类型注册边界候选集。
2. **值返回元组 `(T1, T2)` 与定长值数组 `[N]T` 代码生成 (`codegen_c99.ts` & `codegen_expr.ts`)**：
   * 自动扫描模块函数签名，按需合成 `JnTuple_<T1>_<T2>`（含 `.f0`、`.f1` 字段）与 `JnArr_<N>_<T>`（含 `.data[N]` 字段）C99 值结构体；
   * 支持 `(a, b)` 元组字面量返回、`.0` / `.1` 元组分量访问、`[a, b, c, d]` 定长数组字面量返回及下标访问。
3. **显式名义 Trait 印章与里氏契约子类型静态检查 (`checker.ts` & `mutations.ts`)**：
   * 支持 `impl Trait for Type {}` 显式空块印章语法；
   * 在 `validateStage3SpinAndTraits` 中静态执行 **Liskov 契约子类型化三定律**（副作用子集 `E0506_SEMVER_EFFECT_EXPANSION`、前置条件逆变放宽 `E0507_SEMVER_STRENGTHENED_REQUIRES`、后置条件协变加强 `E0508_SEMVER_WEAKENED_ENSURES`），并新增变异测试 `MUT-S3-E0507`（Stage 3 变异拦截达到 `5 / 5`）。
4. **`dyn Trait` 64 位 `type_id` 与 $O(1)$ 安全向下转型 (`codegen_c99.ts` & `codegen_expr.ts`)**：
   * 为每个结构体生成确定性 64 位 FNV-1a 哈希常量 `JN_TYPE_ID_<Struct>`，注入 `JnVTable_<Trait>.type_id`；
   * 支持 `if elem is ConcreteType(v) { ... }` 与布尔判别表达式 `elem is ConcreteType`，编译为 `vtable->type_id == JN_TYPE_ID_<Struct>` 的 $O(1)$ 零开销比较与强类型指针解包。
5. **枚举方法块与单行可失败断言自动解包 (`blueprint.ts` & `parser.ts`)**：
   * 支持 `impl EnumName { ... }` 按值 `self` 方法解析与 C99 生成；
   * 支持括号表达式后接 `.as<T>()`（如 `(x & 255).as<u8>()`）；
   * 在 `jenny_test` 单行断言 `<expr> => <expected>` 中，若左侧为 `T ! E` 可失败函数调用，自动解包 `val _ok_val = <expr>!` 再做值断言。

---

## 2. Step 1.2：`std::prim` Stage 1 全量落地 + `std::rt` & `std::ffi` Stage 2 完备化

完成了已提交于 `Commit 8cd1484` 的 4 个新模块与 2 个底座模块扩充：
* **`std::prim::limits`** (`8 / 8` Stage 1 APIs)：`i8_min` ~ `i32_max`；
* **`std::prim::cast`** (`10 / 10` Stage 1 APIs)：`try_i64_to_{i8,u8,i16,u16,i32,u32,usize}`、`sat_i64_to_{u8,i32}`、`trunc_i64_to_u8`；
* **`std::prim::endian`** (`8 / 8` Stage 1 APIs)：`bswap_{u16,u32,u64}`、`u16_{to,from}_{le,be}_bytes`、`u32_to_le_bytes`；
* **`std::prim::scalar`** (`8 / 8` Stage 1 APIs)：`bool_{to,from}_i64`、`bool_xor`、`u8_is_ascii`、`u8_is_ascii_hexdigit`、`u8_hex_nibble_value`、`u8_to_hex_{lower,upper}`；
* **`std::rt::intrinsics`** (`+5` Stage 2 APIs $\rightarrow$ `27 / 32`)：`rt_raw_fill`、`rt_raw_cmp`、`rt_str_byte_at`、`rt_raw_put_ascii_byte`、`rt_raw_put_fixed_dec`；
* **`std::ffi::c_abi`** (`+5` Stage 2 APIs $\rightarrow$ `18 / 21`)：`c_bswap16`、`c_htons`、`c_ntohs`、`c_htonl`、`c_ntohl`。

---

## 3. Step 1.3：`std::core` Stage 1 全量落地（7 个模块，56 个 API）

新建并验证了 `library/std/core/` 下的全部 7 个模块（`.jni` + `.jn` + `.rs`）：
1. **`std::core::option`** (`7 / 7` Stage 1 APIs)：`Option.{some, none, is_some, is_none, unwrap, unwrap_or, ok_or}`；
2. **`std::core::result`** (`7 / 7` Stage 1 APIs)：`Result.{ok, err, is_ok, is_err, unwrap, unwrap_err, unwrap_or}`；
3. **`std::core::error`** (`13 / 13` Stage 1 APIs)：`compose_error_code`、`extract_{type,variant}_hash`、`pack_payload_u32x2`、`unpack_payload_{high32,low32}`、`AnyError.{from_parts, error_code, type_hash, variant_hash, payload, matches_type, matches_exact}`；
   * **工程摩擦修复**：在设计 `extract_type_hash(err_code64: i64)` 的后置条件时，注意到契约模糊测试器（Contract Fuzzer）会独立传入小正整数（如 `err_code64 = 1`，此时高 32 位 `1 >> 32 == 0`），因此将 `extract_type_hash` 与 `extract_variant_hash` 的后置契约精确定义为 `ensures result >= 0 && result <= 4294967295`，并将 `type_hash32` 输入上限限定在正符号范围 `1..=2147483647` 以保证 64 位有符号複合码恒大于 `0`。
4. **`std::core::tuple`** (`7 / 7` Stage 1 APIs)：`Pair.{new, swap, equals, lex_cmp, hash_combine}`、`Triple.{new, equals}`；
5. **`std::core::range`** (`6 / 6` Stage 1 APIs)：`Range.{half_open, inclusive, len, is_empty, contains, clamp_val}`；
6. **`std::core::cmp`** (`7 / 7` Stage 1 APIs)：`cmp_i64`、`min_i64`、`max_i64`、`clamp_i64`、`abs_diff_i64`、`Ordering.{is_eq, reverse}`（直接验证了 `impl Ordering` 枚举方法块）；
7. **`std::core::any`** (`9 / 9` Stage 1 APIs)：`Any.{null_val, from_bool, from_i64, from_extern, kind, is_null, as_bool, as_i64, as_extern_handle}`。
