# 2026-10-19 Wave 2 (`v0.2-beta2`) 执行日志：Layer 0 `@spin` 反射与 Layer 1 数值/切片/哈希/内存演进

> **关联计划**：[`../plan/spec_compiler_std_coevolution_plan.md`](../plan/spec_compiler_std_coevolution_plan.md)  
> **目标里程碑**：`v0.2-beta2`（Wave 2 Step 2.1 ~ Step 2.3）

---

## 1. Step 2.1：`std::spin` Stage 1 全域实现（3 模块，24 APIs）

1. **编译器可空类型 (`T?`) 通用降级增强**：
   * 在 `compiler/src/flow/codegen_c99.ts` 与 `compiler/src/flow/codegen_harness.ts` 的 `emitCompositeTypedefIfNeeded` 中，自动为任意自定义可空类型 `T?`（如 `AstNode?`、`Token?`）生成 `typedef struct { bool has_val; <T> val; } JnOpt_<T>;`，并在返回不变式检查中对 `fspec.ret_ty.endsWith("?")` 执行条件校验 `if (result.has_val) <T>_check_invariant(&result.val, ...)`；
   * 在 `compiler/src/flow/codegen_expr.ts` 中，支持任意 `T?` 返回类型的 `some(v)` 与 `none` 复合字面量自动构造；
   * 在 `compiler/src/flow/blueprint.ts` 中将 `module std::domain::mod` 自动规范化为 `std_domain_mod` C 标识符。
2. **三模块实现**：
   * `library/std/spin/reflect.{jni,jn,rs}`（8 Stage 1 APIs）：实现 `AstKind`、`Span`、`AstNode` 的 `kind`、`name`、`span`、`child_count`、`child_at`、`is_pub`、`attr`、`parent`；
   * `library/std/spin/tokens.{jni,jn,rs}`（8 Stage 1 APIs）：实现 `TokenKind`、`Token`（`kind`, `text`, `span`, `is_kind`）与 `TokenStream`（`new`, `len`, `push`, `get`）；
   * `library/std/spin/emit.{jni,jn,rs}`（8 Stage 1 APIs）：实现 `EmitBuf`（`new`, `len`, `put_str`, `put_ident`, `put_i64`, `newline`, `indent`, `as_str`）。
