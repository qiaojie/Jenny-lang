# `R1-2` 留出探针

来源：[`2026-12-16_front_r1_2_r05_checks_d497_acceptance.md`](../2026-12-16_front_r1_2_r05_checks_d497_acceptance.md)。

- `H01`～`H11`、`K01`～`K12`：各是一个小包，入口为 `case.jn`（`K01`、`K02` 为 `app.jn`）。期望值见报告 §3。
- `sig.mjs`：复合类型签名比对探针的生成器，会在当前目录写 `SIG_*/`，请在临时目录运行：`node <本目录>/sig.mjs <待验>/compiler/src/jenny.ts <基线>/compiler/src/jenny.ts`。
- `R01`～`R09`：返工复核新增的 `pub import` 比对格，入口 `case.jn`，期望见[复核报告](../2026-12-16_front_r1_2_r05_checks_d497_acceptance_rework.md) §2。
