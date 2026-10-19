# 2026-10-19 Wave 3 (`v0.2-beta3`) 执行日志：Layer 2 字符串扩展、随机数与容器/文本 Stage 2 演进

> **关联计划**：[`../plan/spec_compiler_std_coevolution_plan.md`](../plan/spec_compiler_std_coevolution_plan.md)  
> **目标里程碑**：`v0.2-beta3`（Wave 3 Step 3.1 ~ Step 3.3）

---

## 1. Step 3.1：`std::str` 新增 4 模块（`chars`, `search`, `parse`, `cstr`）Stage 1 + `std::rand`（`seeded`, `entropy`）Stage 1（6 模块，49 APIs）

1. **编译器与包管理器增强**：
   * 在 `compiler/src/flow/codegen_expr.ts` 中支持标量指针 `*u8`（映射为 `jn_raw_ptr`）、`resolveRecvTy("result")` 自动解析函数返回类型 `currentFn.ret_ty`，并支持字段链调用 `.byte_at()` / `.sub_str()` / `.eq_str()` / `.as_raw_ptr()`；
   * 在 `compiler/src/flow/codegen_c99.ts` 与 `compiler/src/flow/codegen_harness.ts` 中支持值语义结构体上的 `own self` 终结方法（如 `CString.drop_cstring(own self)`、`EntropyRng.close(own self)`）；
   * 在 `compiler/src/spindle/manifest.ts` 中支持 `Tapestry.toml` 模块级 `allow_effects` 细粒度能力授权（为 `std::rand::entropy` 显式授予 `IO` 能力，同时保持其余模块零权限沙箱）。
2. **六模块实现与契约验证**：
   * `library/std/str/chars.{jni,jn,rs}`（8 Stage 1 APIs）：Unicode 码点 ASCII 分类、大小写转换与 UTF-8 编码长度计算（`char_len_utf8`）；
   * `library/std/str/search.{jni,jn,rs}`（10 Stage 1 APIs）：零拷贝子串搜索（`str_contains`, `str_find`, `str_rfind`, `str_find_char`, `str_count_matches`）、空白修剪（`trim_start`, `trim_end`, `trim_both`）与前后缀剥离（`str_strip_prefix`, `str_strip_suffix`）；
   * `library/std/str/parse.{jni,jn,rs}`（8 Stage 1 APIs）：多进制整数与布尔解析（`parse_i64`, `parse_u64`, `parse_i64_dec`, `parse_bool`, `digit_value`）及格式化输出（`i64_to_str`, `u64_to_str`, `bool_to_str`）；
   * `library/std/str/cstr.{jni,jn,rs}`（8 Stage 1 APIs）：FFI 零终止字符串 `CString` 与 `CStr` 内部 NUL 守卫检查；
   * `library/std/rand/seeded.{jni,jn,rs}`（8 Stage 1 APIs）：`SplitMix64` 与 `SeededRng`（xoshiro256\*\*）跨平台确定性伪随机数生成器；
   * `library/std/rand/entropy.{jni,jn,rs}`（7 Stage 1 APIs）：`EntropyRng` 操作系统熵源句柄与 `effects [IO]` 契约封装。
3. **Step 3.1 量化验收结果**：
   * 6 个新模块全部通过 `node compiler/src/jenny.ts --run` 原生 C99 编译与正反双向 `jenny_test` 契约验证；
   * `spindle std-check`：`463 / 1,176` APIs（`39.37%`），Stage 1 达 `409 / 576`（`71.01%`），`std::str` Stage 1 `80 / 80`（`100%`）、`std::rand` Stage 1 `15 / 15`（`100%`）；
   * `spindle audit`：43 个已建模块 `sandbox_verified: true`、617 条形式化契约、`overall_tcr_jn_vs_rust = 0.6198`。

---

## 2. Step 3.2：补齐 11 个已建容器/文本/IO/编解码模块的 Stage 2 生产核心 API（+81 APIs $\rightarrow$ `544 / 1,176`）

1. **`std::collections` Stage 2（32 APIs，4 个模块达成 `G1_stage2_api_complete`）**：
   * `std::collections::vec`（+12 APIs $\rightarrow$ `26 / 31`）：`first`, `last`, `swap_remove`, `swap`, `truncate`, `resize`, `fill`, `contains`, `index_of`, `reverse`, `sort_asc`, `binary_search`；
   * `std::collections::vec_deque`（+7 APIs $\rightarrow$ `20 / 24`）：`front`, `back`, `set`, `swap`, `truncate`, `contains`, `make_contiguous`；
   * `std::collections::hash_map`（+7 APIs $\rightarrow$ `18 / 23`）：`clear`, `reserve`, `get_or_default`, `try_insert`, `upsert_add`, `shrink_to_fit`, `equals`；
   * `std::collections::lru_cache`（+6 APIs $\rightarrow$ `13 / 17`）：`is_full`, `contains_key`, `peek_mru_key`, `peek_lru_key`, `clear`, `remove`（支持删除后空闲槽位复用）。
2. **`std::str::{str_view, string_buf, fmt}` Stage 2（23 APIs，3 个模块达成 `G1_stage2_api_complete`）**：
   * `std::str::str_view`（+8 APIs $\rightarrow$ `16 / 22`）：`from_str`, `reset_full`, `equals_slice`, `starts_with`, `ends_with`, `take_prefix`, `take_suffix`, `to_sso_string`；
   * `std::str::string_buf`（+9 APIs $\rightarrow$ `22 / 24`）：`is_empty`, `clear`, `reserve`, `pop_byte`, `push_i64`, `push_hex_u32`, `replace_byte`, `to_ascii_lowercase`, `to_ascii_uppercase`；
   * `std::str::fmt`（+6 APIs $\rightarrow$ `31 / 37`）：`FmtBuffer.{is_empty, remaining_capacity, put_ascii_byte, put_repeat_byte, put_pad_left_str, put_pad_right_str}`。
3. **`std::io` 与 `std::codec` Stage 2（26 APIs，4 个模块达成 `G1_stage2_api_complete`）**：
   * `std::io::cursor`（+6 APIs $\rightarrow$ `14 / 18`）：`is_eof`, `seek_relative`, `seek_to_end`, `peek_word`, `truncate_filled`, `clear`；
   * `std::io::buf_io`（+6 APIs $\rightarrow$ `13 / 16`）：`new`, `is_empty`, `available_write_cap`, `peek_frame`, `skip_frames`, `clear_reset`；
   * `std::io::path_buf`（+6 APIs $\rightarrow$ `13 / 17`）：`is_absolute`, `is_empty`, `root_segment`, `segment_at`, `parent_segment`, `clear`；
   * `std::codec::varint`（+8 APIs $\rightarrow$ `15 / 16`）：`encoded_size_u64`, `encoded_size_sint64`, `VarintStream.{new, is_empty, encode_sint64, decode_sint64, rewind_read, clear}`。
4. **Step 3.2 量化验收结果**：
   * 11 个升级模块全部通过 `--run` 原生 C99 编译与正反双向 `@example` 契约验证；
   * `spindle std-check`：`544 / 1,176` APIs（`46.26%`），Stage 2 达 `135 / 354`（`38.14%`）；
   * `spindle audit`：43 个已建模块 `sandbox_verified: true`、726 条形式化契约、`overall_tcr_jn_vs_rust = 0.6116`。


