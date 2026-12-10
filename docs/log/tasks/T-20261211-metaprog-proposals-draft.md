# 任务日志：`T-20261211-metaprog-proposals-draft`

- **日期**：2026-12-11
- **执行 Agent**：`agy-design`
- **任务来源**：用户指令（`P-30` 现行基线校订、基于 `P-30 v2` 重写 `P-16 v2`、扩写 `P-29b v1` 并起草独立评审交接单）
- **关联评审交接单**：[`docs/handoff/T-20261211-metaprog-proposals-review.md`](../../handoff/T-20261211-metaprog-proposals-review.md)

## 1. 交付摘要

1. **[`P-30 v2` 现行基线校订](../../design/specs/proposal/spin_metaprogramming_proposal.md)**：不推翻 2026-11-18 已拍板 9 项结论，新增附录 F 完成净版规范映射（`R19`）、`spin.gc_policy` 对齐 `R13 §11` 三档、`rt_core.h` `jn_type_dict_t` 槽 10 `pred_mask`（64 位保持 `80B`）、C99 双后端 `E50` 与 `static` 内部链接、诊断码拆出 `SPIN_EVAL_ERROR` / `SPIN_TEMPLATE_PRIVATE_REF` 以及 `SpinIterable` 公共扩展口校订。
2. **[`P-16 v2` 全面重写](../../design/specs/proposal/compile_time_reflection_and_meta_attributes_proposal.md)**：逐条闭环 2026-11-02 退回评审（`B1` + `Major ①②③` + `Minor`），接入 `P-30 v2` `@spin fn<T>` + `$` 元变量 + `.spun/` 管线，按用户 2026-12-11 确认确立 **显式注册（`impl FromJson` + 可选 `JsonRegistry`）+ 编译期结构体字面量展开（`@spin var $slot($f)` + `T { @spin for ... }`，免 `Default` 且 100% 触发 `struct invariant`）**，补齐 `std.json` 端到端示例与 `P16-Q1`～`Q5`。
3. **[`P-29b v1` 扩写定稿](../../design/specs/proposal/user_variadic_type_params_proposal.md)**：从 23 行占位草案扩写为完整提案，定义 `@spin fn<...T: TraitBounds>`、`...args: T` / `(...T)`、`pack`/`pack_types`/`pack_len` 白盒展开、显式三态与 `own` 守恒、`MAX_PACK_ARITY = 32` 与 `E0117` 收窄口径，补齐 `P29b-Q1`～`Q4`。
4. **同步 [`proposal/README.md`](../../design/specs/proposal/README.md)** 并起草独立红队评审交接单 [`T-20261211-metaprog-proposals-review.md`](../../handoff/T-20261211-metaprog-proposals-review.md)（直指 `IsView` 与 `.rodata` 切片、`@spin var` 块作用域提升、嵌套可空 `(T?)?`、跨模块私有字段 `StructLit` 构造与 `...args` 转发产生式等高危红队攻击面）。

## 2. 实测验证

- `node compiler/tools/docs_audit.ts`：退出码 `0`（`AGENTS.md` 5.7 KB、`MEMORY.md` 19.8 KB、`MEMORY.md §1` 5.2 KB、278 份核心文档 0 失效链接、待归档计划无）；
- `node compiler/tools/spec_audit.ts`：退出码 `0`（`D1=0`、`D2=0`，现行规范与只读归档目录 0 改动）。
