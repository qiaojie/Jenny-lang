# T-20261209-std-found-4-frozen-jni-orch：`Std-Found-4` 编排器 `frozen_jni` 仅盲写 `.jn` 模式改造与落盘卫生加固

- **来自 / 交给：** agy-design → agy-code（实施，含第 0 步设计卡）→ claude-acceptance（第 0 步核对 & 独立验收）
- **分支和起点：** `origin/develop`（批次 `B-20261209-std-found-4`，纯 `tools/orchestrator/` + `tools/tests/` 改动，与并行批 `B-20261209-ref-wave0` 零文件冲突）
- **工作位置：** 编排器独立 worktree（`orch/T-20261209-std-found-4-frozen-jni-orch`）
- **必读：**
  - [`docs/plan/2026-12-08_std_foundation_remediation_plan.md`](../plan/2026-12-08_std_foundation_remediation_plan.md) §1.2（裁定二：人工交互冻结 `.jni` + `frozen_jni` 仅盲写 `.jn`）、§3.5（`Std-Found-4` 详细规格）
  - [`docs/tests/2026-12-08_std_pilot_problem_and_production_gap_analysis.md`](../tests/2026-12-08_std_pilot_problem_and_production_gap_analysis.md)（`Orch-Std-4` 试水复盘：自动 `DESIGNING` 弊端与 `.jn` 尾随 LF 卫生问题）
  - 编排器源码触点：[`tools/orchestrator/types.ts`](../../tools/orchestrator/types.ts)、[`tools/orchestrator/store.ts`](../../tools/orchestrator/store.ts)、[`tools/orchestrator/state_machine.ts`](../../tools/orchestrator/state_machine.ts)、[`tools/orchestrator/daemon.ts`](../../tools/orchestrator/daemon.ts)、[`tools/orchestrator/accept_rules.ts`](../../tools/orchestrator/accept_rules.ts)、[`tools/orchestrator/compiler_loop.ts`](../../tools/orchestrator/compiler_loop.ts)、[`tools/orchestrator/gates.ts`](../../tools/orchestrator/gates.ts)、[`tools/orchestrator/prompts.ts`](../../tools/orchestrator/prompts.ts)
  - 既有编排器单测：[`tools/tests/orch_std_1_schema_test.ts`](../../tools/tests/orch_std_1_schema_test.ts)、[`tools/tests/orch_std_2b_loop_test.ts`](../../tools/tests/orch_std_2b_loop_test.ts)、[`tools/tests/orchestrator_std_factory_test.ts`](../../tools/tests/orchestrator_std_factory_test.ts)
  - [`docs/rules/agent_collaboration.md`](../rules/agent_collaboration.md) §4（起草自查第 5 条：CLI 与 git 钩子须经真实入口实测）、[`docs/rules/implementation_sop.md`](../rules/implementation_sop.md)、[`docs/rules/acceptance_sop.md`](../rules/acceptance_sop.md) §3
- **结构设计卡：** **必需（`step0_required: true`）**——第 0 步先在 `docs/log/tasks/T-20261209-std-found-4-frozen-jni-orch.md` 落盘设计卡，写明 `blueprint_mode: "frozen" | "design"` 的 Schema 兼容策略（不破坏既有 `B-20261208-orch-std-4-pilot` 与历史测试）、`PREPARE → IMPLEMENTING` 状态流转与无 `design_cli` 校验放行、`FC-3`/`FC-5` 零字节防改 `.jni` 与 `Tapestry.toml`/`mod.jni` 的精确守卫、`ACCEPTING` 禁 `rework_target: "DESIGNING"` 的拦截与 `SPEC_RULING` 挂起路径、`compiler_loop.ts` 尾随 LF 归一化点位、以及真实 CLI + `git commit` 测试方案，经 `claude-acceptance` 核对通过后再编码。
- **落地的提案：** 无。

---

## 要做什么

严格按 [`2026-12-08_std_foundation_remediation_plan.md`](../plan/2026-12-08_std_foundation_remediation_plan.md) §3.5，在代码层封死 `std_factory` 生产批次自动生成或篡改已冻结 `.jni` 的路径，把编排器收敛为“冻结蓝图 → `.jn` 盲写与严苛核验机”：

1. **新增 `blueprint_mode: "frozen" | "design"` 配置与静态校验（`types.ts` + `store.ts`）**：
   - 在 `BatchDefaults` 与 `TaskSpec` 扩展可选字段 `blueprint_mode?: "frozen" | "design"`（任务级可覆写批次默认；未写时兼容既有默认 `"design"`，确保既有历史批次 `B-20261208-orch-std-4-pilot` 与旧测试 100% 兼容）；
   - 当 `workflow === "std_factory"` 且有效 `blueprint_mode === "frozen"` 时：
     - `design_cli` / `design_agent_id` / `design_model` / `design_timeout_sec` 不再作为必填字段；
     - `validateBatchDir` 强制静态校验：`<target_module>.jni` 已存在于仓库中，且通过 `validateBlueprintFile`（`FC-1` 非空 `jenny_decl` + 非空 `jenny_test`）；缺失或空壳直接报错拦截；
   - 保留 `"design"` 模式供二期第三方非标包探索（`Orch-Pkg-5`）与既有单测兼容，并在 `validateBatchDir` / 提示信息中清晰区分两种模式。
2. **状态机 `PREPARE` 直通 `IMPLEMENTING`（`state_machine.ts` + `daemon.ts`）**：
   - 当 `workflow === "std_factory"` 且有效 `blueprint_mode === "frozen"` 时，`PREPARE` 先核验基准分支（`base_branch` / worktree `HEAD`）上 `<target_module>.jni` 存在且通过 `validateBlueprintFile`，校验通过后直接流转至 **`IMPLEMENTING`**（完全跳过 `DESIGNING` 与 `BLUEPRINT_REVIEW`）；校验失败则失败关闭（`BLOCKED_HUMAN` / `RUNTIME_ERROR`）。
3. **强化 `FC-3` / `FC-5` 蓝图只读铁锁与 `ACCEPTING` 返工收紧（`accept_rules.ts` + `gates.ts` + `daemon.ts` + `prompts.ts`）**：
   - 在 `"frozen"` 模式下，相对基准分支（merge-base），任务工作树与提交中的 `<target_module>.jni`、`library/std/Tapestry.toml`、`library/std/mod.jni` 以及仓内任意其他 `.jni` 文件**必须保持 0 字节改动**（`PREFLIGHT`、`checkStdFactoryTaskScope`、`pre-commit` 与 `ACCEPTING` 均严格拦截任何 `.jni`/`Tapestry.toml` 篡改，只允许新建或替换 `<target_module>.jn` 及任务日志/交接单/验收产物）；
   - 在 `"frozen"` 模式下，`ACCEPTING` 阶段明确禁止 `rework_target: "DESIGNING"`（并在验收提示词 `prompts.ts` 中告知验收线）：若验收线认定已冻结 `.jni` 存在契约缺陷，必须返回 `verdict: "NEED_HUMAN"`（`gate_type: "SPEC_RULING"`）停单交人工修订冻结蓝图；若验收回执误填 `rework_target: "DESIGNING"`，主控须失败关闭拦截（转 `BLOCKED_HUMAN` 或退回修正回执，绝不偷偷进入 `DESIGNING`）。
4. **落盘代码卫生归一化（`compiler_loop.ts`）**：
   - `compiler_loop.ts` 在将模型生成的 `.jn` 写入 `<target_module>.jn` 及留档快照时，统一去除 UTF-8 BOM、将 CRLF/CR 归一化为 LF（`\n`）并保证末尾恰好保留 1 个 `\n`（消除 `Orch-Std-4` 试水暴露的尾随换行缺失卫生问题）。
5. **全套自动化单测 + 真实 CLI 与真实 `git commit` 钩子测试（`tools/tests/`）**：
   - 扩展既有 `tools/tests/`（或新建 `tools/tests/orch_std_frozen_jni_test.ts`）覆盖：① `blueprint_mode: "frozen"` 正常流转（`PREPARE → IMPLEMENTING`，跳过 `DESIGNING`/`BLUEPRINT_REVIEW`）；② 缺 `.jni` 或空壳 `.jni` 被 `validateBatchDir` 与 `PREPARE` 拦截；③ `"frozen"` 模式下篡改 `.jni` 或 `Tapestry.toml` 被 `FC-3`/`FC-5` 拦截；④ `"frozen"` 模式下 `rework_target: "DESIGNING"` 被拦截且 `NEED_HUMAN(SPEC_RULING)` 正确挂起；⑤ `compiler_loop.ts` 写盘 CRLF / BOM / 缺尾换行统一归一化为 LF + 单 `\n`；⑥ `"design"` 历史模式 100% 向后兼容；
   - **真实入口必测（协作规范 §4 第 5 条）**：在临时目录经真实命令行执行 `node tools/orchestrator.ts validate <tmp-batch>`（正反例各一），并在临时 `git clone --shared` 克隆中触发真实 `git commit` 核验预检/钩子行为（测完删除临时目录）。

---

## 不做什么

- **不修改 `compiler/`、`library/`、`runtime/` 或 `docs/design/specs/` 任何文件**；
- 不修改 `tools/std_test.ts`（`C6` 双后端 32/64 位与 `C5` 复杂度/零 CJK 门禁归后续 `Std-Found-3`）；
- 不删除既有 `"design"` 模式或破坏历史批次 `B-20261208-orch-std-4-pilot` 的只读解析。

---

## 完成标准

1. 第 0 步设计卡落盘于 `docs/log/tasks/T-20261209-std-found-4-frozen-jni-orch.md` 并通过 `STEP0_REVIEW`；
2. 全部 `tools/tests/*test.ts`（含新增 `frozen_jni` 套件与既有 `orch_std_*`、`orchestrator_*`）100% 通过；
3. 真实 CLI `node tools/orchestrator.ts validate`（正例 + 缺 `.jni`/空壳 `.jni` 反例）与临时 `git clone --shared` 真实 `git commit` 验证通过并贴入任务日志；
4. `node tools/orchestrator.ts verify` 全绿（`preflight` + 回归 + `docs_audit` 0 失效链接）；
5. 撤回变异自证（`/tmp` 副本，至少 3 刀）：① 撤回 `frozen` 模式下跳过 `DESIGNING` 的分支 → 状态机单测变红；② 撤回 `frozen` 模式下 `FC-3`/`FC-5` 禁改 `.jni` 检查 → 篡改 `.jni` 反例测试变红；③ 撤回 `ACCEPTING` 拦截 `rework_target: "DESIGNING"` → 返工路由拦截测试变红；
6. 补全任务日志并在本文末尾补写 `## 完成情况汇总`（只写到“自检通过，待独立验收”）。
