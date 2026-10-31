# 开发日志：2026-10-31 `S1.4c` 第一批特性同批落地实施

> **关联计划**：[`docs/plan/s1_4c_batch1_implementation_plan.md`](../plan/s1_4c_batch1_implementation_plan.md)
> **排期提案**：[`docs/plan/stage1_remaining_proposals_schedule.md`](../plan/stage1_remaining_proposals_schedule.md)
> **实施分支**：`S1.4c`

---

## 1. 子切片 `S1.4c-1`：`P-14 v5` 内建注册表与展示蓝图双路生成

### 1.1 规范与单一真值源落地

1. **第四单一真值源 [`docs/design/specs/next/10_builtins_registry.md`](../design/specs/next/10_builtins_registry.md)**：
   - 建立内建特征（§1.1 编译器自动推导特征 8 项 + §1.2 值比较与散列特征 3 项 + §1.3 错误接口特征 `Error`）、内建错误类型（§2 `BoundsError` / `StrError` / `CastError` / `ArenaError` / `HandleError` 及 `AnyError`）、标量关联常量（§3.1 整数 `MIN`/`MAX`/`BITS`、浮点 `MIN`/`MAX`/`INFINITY`/`NEG_INFINITY`/`NAN`/`EPSILON`/`MIN_POSITIVE`、`char.REPLACEMENT_CHAR`）与内建类型/方法签名总表（§3.2 标量、§4 字符串与字节切片、§5 `Vec<T>`、§6 `T?`/`T ! E`/`Range<T>`/`RangeInclusive<T>`、§7 存储域与句柄槽位）的唯一登记表。
2. **跨卷规范同步**：
   - 更新 [`docs/design/specs/README.md`](../design/specs/README.md)、[`AGENTS.md`](../../AGENTS.md)、[`docs/design/specs/surface/02_modules_and_blueprint.md`](../design/specs/surface/02_modules_and_blueprint.md)（§3.2/§4.1 明确 `library/builtin/*.jni` 为只读展示蓝图，不进 `Tapestry.toml`）、[`docs/design/specs/surface/03_stdlib_surface.md`](../design/specs/surface/03_stdlib_surface.md)（§1–§3 指向 `next/10`）、[`docs/design/specs/core/01_types.md`](../design/specs/core/01_types.md)（§1.1 标量关联常量、§4.3 `Range<T>`/`RangeInclusive<T>` `Structural(T)` 与 `for` 迭代 `T: Ord` 约束 `E0515`）、[`docs/design/specs/core/02_ownership_and_borrowing.md`](../design/specs/core/02_ownership_and_borrowing.md)（§1.1 `AnyError` `UniqueMove ∧ NeedsDrop` 唯一例外）、[`docs/design/specs/core/04_errors_and_effects.md`](../design/specs/core/04_errors_and_effects.md)（§1.2/§2.2/§2.4 `to_any_error(own self) -> AnyError` 与 `AnyError` 独立方法表）、[`docs/design/specs/next/01_traits_and_generics.md`](../design/specs/next/01_traits_and_generics.md)（§1.4 孤儿规则涵盖 `library/builtin/`）、[`docs/design/specs/next/08_diagnostics_registry.md`](../design/specs/next/08_diagnostics_registry.md)（登记 `E0515_TRAIT_BOUND_UNSATISFIED`、`E0340_INVALID_TYPE_QUERY_TARGET`、`E0341_TYPE_ID_COLLISION`，将 `E0513_ORPHAN_IMPL` 升为 `现行`）。
   - 修复 `next/00_syntax_and_control_flow.md:415` 示例块 `impl<T> Vec<T>` 为局部类型 `impl<T> Seq<T>`，避免触发 `E0513_ORPHAN_IMPL`。

### 1.2 编译器与运行时实现

1. **双路生成器 [`compiler/src/sema/builtin_sync.ts`](../../compiler/src/sema/builtin_sync.ts)**：
   - 解析 `docs/design/specs/next/10_builtins_registry.md` Markdown 表格，生成 `compiler/src/sema/builtins.gen.ts` 与 `library/builtin/{marker,scalars,string,vec,slots}.jni`（排除 Stage 2 `domains.jni`）。
   - 在 `compiler/src/jenny.ts` 接入 `builtin-sync` 与 `builtin-check` 子命令，并在 `compiler/tools/spec_audit.ts` 中豁免自动生成的 `library/builtin/*.jni`。
2. **名字解析、类型推导与所有权/谓词对齐**：
   - `compiler/src/sema/builtins.ts` & `compiler/src/resolve/resolver.ts`：预置内建 Trait（`TrivialCopy`/`UniqueMove`/`SharedValue`/`Send`/`Sync`/`Eq`/`Ord`/`Hash`/`Error`）、内建 Error（`BoundsError`/`StrError`/`CastError`）、`AnyError`、`Range`/`RangeInclusive`。
   - `compiler/src/hir/desugar.ts`：不再将 `RangeExpr` 降级为二元运算符，保留 `RangeExpr` 节点供 `decl_check.ts` 与 `gen.ts` 处理。
   - `compiler/src/verify/predicates.ts`：`AnyError` 判定为 `NeedsDrop = yes`、`TrivialCopy = no`。
   - `compiler/src/verify/decl_check.ts`：
     - 注入 `BUILTIN_ERRORS` 的变体与合成方法族（含 `to_any_error(own self) -> AnyError`）及 `AnyError` 方法表；
     - 接入 `SCALAR_CONSTS_BY_TYPE` 标量关联常量类型推导（`i64.MAX`、`f64.INFINITY`、`char.REPLACEMENT_CHAR` 等）；
     - 接入 `BUILTIN_METHODS_BY_OWNER` 内建方法查表，支持 `! BoundsError` / `! StrError` / `! CastError` 错误通道返回 `TypeResult`；
     - 实现 `Range<T>` / `RangeInclusive<T>` 构造点 `Structural(T)` 检查与 `for x in r` 迭代点 `T: Ord` 约束检查（违例报 `E0515_TRAIT_BOUND_UNSATISFIED`）；
     - 在单文件与多模块包路径中全面启用 `E0513_ORPHAN_IMPL` 孤儿规则检查（禁止外部包为内建类型实现内建特征，禁止为内建类型添加固有 `impl`）。
3. **JS 参考执行后端与 `jrt` 运行时**：
   - `compiler/src/backend/js/gen.ts` & `compiler/runtime/jrt.ts`：支持标量关联常量求值、`Range`/`RangeInclusive` 区间构造与 `for` 循环迭代、`e.to_any_error()` 装箱、`String.from_utf8`（非法 UTF-8 返回 `err(StrError.InvalidUtf8 { byte_offset })`）、`str.parse_i64`/`parse_u64`/`parse_f64`/`parse_bool`（返回 `err(CastError.InvalidFormat)` / `err(CastError.Overflow)`）、`Vec.pop_Checked`/`remove_checked`/`insert_checked`（越界返回 `err(BoundsError.IndexOutOfBounds { index, len })`），并修复 `jrt.cast` 中 `char` 与整数标量的双向转换。

### 1.3 验证与量化指标（`S1.4c-1`）

- `node compiler/src/jenny.ts builtin-check`：通过（SHA-256 一致，5 份 `.jni` 蓝图与 `builtins.gen.ts` 零漂移）。
- 新增回归套件 `E26 builtins (P-14 v5)`（[`compiler/tests/builtins/run_tests.ts`](../../compiler/tests/builtins/run_tests.ts) T1–T10 共 10 组测试）与 `spec_corpus/E0515/`（`E0515-N1.jn`、`E0515-N2.jn`、`E0515-P1.jn`）。
- `node compiler/tools/regress.ts`：**26/26 全部通过**（`E16` 300 条语料 `run` 225/225 覆盖 104/104，`E23` 385 单元健全性缺陷 0/0，`E24` 差分模糊健全性缺陷 0/0）。
- `node compiler/tools/regress.ts --catalog`：**309/309 用例 ID 完全匹配**。
