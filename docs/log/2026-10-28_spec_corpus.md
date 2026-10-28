# 规范语料补齐日志（2026-10-28）

依据：[规范语料补齐计划](../plan/spec_corpus_plan.md)。

## T1 基础设施 + M1 码

- **执行脚本** `compiler/tools/spec_corpus.ts`：调用 `jenny check --ai-json`，判定与 CLI 完全一致；`run` / `gap` 两种模式；覆盖校验读取 next/08；`--self-test` 锁定判定逻辑（9 项）。
- **M1 码**：23 个码、49 条用例，全部 `run` 通过。用例写法取自 `m1_gate.ts`、`syntax_tests.ts`、`surface/run_tests.ts` 中已验证的片段，改成独立 `.jn` 文件。
- **摩擦点**：
  - next/09 登记的属性全部是 vnext，没有 MVP 属性。`E0112` 的近邻正例只能用写法合法的 vnext 属性（`@safe("…")`），期望为门禁 `E0109`，而非零诊断。
  - `E0105` 的 `.jni` 变体无法用单个用例表达：检查 `case.jn` 时，配对 `.jni` 的解析诊断不会报出（`jenny check` 只报当前文件）。两个变体短码相同，覆盖以 `.jn` 变体计。
- **耗时**：49 条约 14 秒（每条起一个 `node` 进程）。全量约 200 条时约 1 分钟，可接受；若进 `regress` 后过慢，再改为进程内调用。
