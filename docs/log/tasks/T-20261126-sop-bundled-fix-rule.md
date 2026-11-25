# T-20261126-sop-bundled-fix-rule：SOP 补充第 0 步连带修复分流规则

- **Agent：** `agy-code`
- **状态：** 🔎 自检通过，待独立验收
- **来源：** 用户 2026-11-26 指示：在 SOP 中补充“适合连带修复的小问题可在第 0 步扩大范围连带修复”的规则，提升清债效率
- **分支和起点：** `develop`（起点 `1cad14d9`），主工作区
- **性质：** 根本解决；无临时补丁，无需更新台账

## 做了什么

1. [`docs/rules/implementation_sop.md`](../../rules/implementation_sop.md)：新增 §4.3“扫描新发现既有问题的连带修复分流”——明确第 0 步同时满足同触点、规范明文、小改动（约 ≤ 30 行 + 2～3 条正反例）、边界可控 4 项门槛的小问题可显式纳入设计卡连带修复；编码中途与验收阶段不临时加塞；不满足门槛的既有 Minor 登记后按模块簇打包清债；🔴 Major 健全性问题单独高优排期。
2. [`docs/rules/acceptance_sop.md`](../../rules/acceptance_sop.md)：§6.1 授权第 0 步核对对满足 §4.3 4 项门槛的连带修复项直接 `PASS` / `PASS_WITH_NOTES` 放行；§5 第 4 条明确验收阶段不做临时连带扩单。
3. [`tools/orchestrator/prompts.ts`](../../../tools/orchestrator/prompts.ts)、[`tools/tests/orchestrator_v1_1_test.ts`](../../../tools/tests/orchestrator_v1_1_test.ts) 与 [`docs/design/tools/agent_orchestrator_design.md`](../../design/tools/agent_orchestrator_design.md)：同步 `promptStep0Impl` / `promptStep0Review`、提示词断言与修改日志。

## 验证（实测）

- `npm --prefix tools run typecheck`：0 错误；
- `node tools/tests/orchestrator_v1_1_test.ts`：**134 / 134** 通过（0 失败）；
- `node compiler/tools/docs_audit.ts`：核心文档失效链接 0 个（145 个文件）。
