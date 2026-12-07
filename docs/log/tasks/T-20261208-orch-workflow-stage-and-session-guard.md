# 任务日志：`T-20261208-orch-workflow-stage-and-session-guard`

- **背景**：`B-20261207-c99-2b-domains-modules` 第 2 轮复核挂 Q1 时，`claude-acceptance` 将“先出结构方案”选项的 `next_stage` 误填为 `std_factory` 专属的 `DESIGNING`，编排器未做工作流校验直接进入 `doStdDesigning`（`agy-design`），并把 `claude` 的 `reviewSessionId` 传给 `agy` CLI 导致立即报 `conversation not found` 熔断（Q2）。
- **修法性质**：根本解决（零临时补丁）。
- **改动清单**：
  1. `tools/orchestrator/state_machine.ts`：新增 `normalizeOptionNextStage`（非 `std_factory` 批次将 `DESIGNING` / `BLUEPRINT_REVIEW` 自动重映射为 `STEP0_IMPL`）并在 `blockFromReceipt`、`stepTask` 生效；`applyDecision` 将 `STEP0_IMPL` 纳入自 `ACCEPTING` 退回时的返工计数推进；新增 `resolveSafeSessionId` 在 `callAgent` 阻止跨 CLI 复用会话 ID。
  2. `tools/orchestrator/prompts.ts`：在回执说明明确写明 `DESIGNING` / `BLUEPRINT_REVIEW` 仅限 `std_factory`，普通编译器单写结构方案须填 `STEP0_IMPL`。
  3. `tools/tests/orch_verify_and_cache_test.ts`：新增 `[10]` 组 2 项单测验证工作流路由重映射与跨 CLI 会话隔离。
- **提交态实测**：
  - `npx --prefix compiler tsc -p tools/tsconfig.json --noEmit`：0 错误
  - `node tools/tests/orch_verify_and_cache_test.ts`：38 / 38 通过
  - `node tools/tests/orchestrator_v1_1_test.ts`：242 / 242 通过
