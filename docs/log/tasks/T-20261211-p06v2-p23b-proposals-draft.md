# 任务日志：`T-20261211-p06v2-p23b-proposals-draft`

- **日期**：2026-12-11
- **执行 Agent**：`agy-design`
- **任务来源**：用户指令（推进 `P-06 v2` 与 `P-23b` 独立评审）
- **关联评审交接单**：[`docs/handoff/T-20261211-p06v2-p23b-proposals-review.md`](../../handoff/T-20261211-p06v2-p23b-proposals-review.md)

## 1. 交付摘要

1. **校准 [`P-06 v2`](../../design/specs/proposal/string_formatting_builder_and_literals_proposal.md)**：对齐新拍板的 `v0.3` 协同总计划、对齐 `P-02 v3.2` `FFI-1` 将 `StringBuf.data` 写作 `raw(mut) u8`、并在 `Debug` 自动合成公式中预留与 `P-16 v2` `@meta("debug_skip")` 的协同口。
2. **扩写 [`P-23b v1`](../../design/specs/proposal/iter_fn_yield_inlining_and_opening_proposal.md)**：从 44 行拆出框架补全为完整待评审提案（A/B/C 三角、声明/递归环规则、原位展开语义与 `P39-2` `yield own` 协同、6 类控制流提前退出 LIFO 析构矩阵、多 `yield` 站点防膨胀降级、`YieldOrigin` 视图溯源、跨模块 IR 展开与私有字段访问、8 组正反例、全仓触点及 `P23b-Q1`～`Q4`）。
3. **同步 [`proposal/README.md`](../../design/specs/proposal/README.md)** 并起草联合独立红队评审交接单 [`T-20261211-p06v2-p23b-proposals-review.md`](../../handoff/T-20261211-p06v2-p23b-proposals-review.md)（直指 `Display.to_string` 与标量固有 `to_string` 冲突、`write_char` 零堆宣称、多行插值跨行 `{expr}` 缩进、`iter fn` C99 `goto` 析构与跨 TU 私有辅助函数链接等高危红队点）。

## 2. 实测验证

- `node compiler/tools/docs_audit.ts`：exit `0`（`AGENTS.md` 5.7 KB / 8.0 KB，`MEMORY.md` 19.8 KB / 40.0 KB，`MEMORY.md §1` 5.2 KB / 8.0 KB，279 篇核心文档 0 处断链，待归档计划 0 项）；
- `node compiler/tools/spec_audit.ts`：exit `0`（`D1=0`、`D2=0`，未触碰 `reference/` 与只读归档目录）。
