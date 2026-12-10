# T-20261209-std-found-4-frozen-jni-orch：`Std-Found-4` 编排器 `frozen_jni` 仅盲写 `.jn` 模式改造与落盘卫生加固

- **来自 / 交给：** agy-design → agy-code（实施，含第 0 步设计卡）→ claude-acceptance（第 0 步核对 & 独立验收）
- **分支和起点：** `origin/develop`（批次 `B-20261209-std-found-4`，纯 `tools/orchestrator/` + `tools/tests/` 改动，与并行批 `B-20261209-ref-wave0` 零文件冲突）
- **工作位置：** 编排器独立 worktree（`orch/T-20261209-std-found-4-frozen-jni-orch`）
- **必读：**
  - [`docs/plan/archive/2026-12-08_std_foundation_remediation_plan.md`](../plan/archive/2026-12-08_std_foundation_remediation_plan.md) §1.2（裁定二：人工交互冻结 `.jni` + `frozen_jni` 仅盲写 `.jn`）、§3.5（`Std-Found-4` 详细规格）
  - [`docs/tests/2026-12-08_std_pilot_problem_and_production_gap_analysis.md`](../tests/2026-12-08_std_pilot_problem_and_production_gap_analysis.md)（`Orch-Std-4` 试水复盘：自动 `DESIGNING` 弊端与 `.jn` 尾随 LF 卫生问题）
  - 编排器源码触点：[`tools/orchestrator/types.ts`](../../tools/orchestrator/types.ts)、[`tools/orchestrator/store.ts`](../../tools/orchestrator/store.ts)、[`tools/orchestrator/state_machine.ts`](../../tools/orchestrator/state_machine.ts)、[`tools/orchestrator/daemon.ts`](../../tools/orchestrator/daemon.ts)、[`tools/orchestrator/accept_rules.ts`](../../tools/orchestrator/accept_rules.ts)、[`tools/orchestrator/compiler_loop.ts`](../../tools/orchestrator/compiler_loop.ts)、[`tools/orchestrator/gates.ts`](../../tools/orchestrator/gates.ts)、[`tools/orchestrator/prompts.ts`](../../tools/orchestrator/prompts.ts)
  - 既有编排器单测：[`tools/tests/orch_std_1_schema_test.ts`](../../tools/tests/orch_std_1_schema_test.ts)、[`tools/tests/orch_std_2b_loop_test.ts`](../../tools/tests/orch_std_2b_loop_test.ts)、[`tools/tests/orchestrator_std_factory_test.ts`](../../tools/tests/orchestrator_std_factory_test.ts)
  - [`docs/rules/agent_collaboration.md`](../rules/agent_collaboration.md) §4（起草自查第 5 条：CLI 与 git 钩子须经真实入口实测）、[`docs/rules/implementation_sop.md`](../rules/implementation_sop.md)、[`docs/rules/acceptance_sop.md`](../rules/acceptance_sop.md) §3
- **结构设计卡：** **必需（`step0_required: true`）**——第 0 步先在 `docs/log/tasks/T-20261209-std-found-4-frozen-jni-orch.md` 落盘设计卡，写明 `blueprint_mode: "frozen" | "design"` 的 Schema 兼容策略（不破坏既有 `B-20261208-orch-std-4-pilot` 与历史测试）、`PREPARE → IMPLEMENTING` 状态流转与无 `design_cli` 校验放行、`FC-3`/`FC-5` 零字节防改 `.jni` 与 `Tapestry.toml`/`mod.jni` 的精确守卫、`ACCEPTING` 禁 `rework_target: "DESIGNING"` 的拦截与 `SPEC_RULING` 挂起路径、`compiler_loop.ts` 尾随 LF 归一化点位、以及真实 CLI + `git commit` 测试方案，经 `claude-acceptance` 核对通过后再编码。
- **落地的提案：** 无。

---

## 要做什么

严格按 [`2026-12-08_std_foundation_remediation_plan.md`](../plan/archive/2026-12-08_std_foundation_remediation_plan.md) §3.5，在代码层封死 `std_factory` 生产批次自动生成或篡改已冻结 `.jni` 的路径，把编排器收敛为“冻结蓝图 → `.jn` 盲写与严苛核验机”：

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

## 第 0 步核对补充（claude-acceptance，2026-12-09）

以下为第 0 步核对的工程/验证补充，实施时一并落实（不再折返重写第 0 步）；若其中任一条与现行规范明文或基线行为冲突（疑似新增未裁定语义规则），不得照改，须立即停下报 NEED_HUMAN 请用户裁定：

- 答复确认项 1（放行）：daemon.ts 不改；tools/preflight.ts:hookPreCommit、tools/orchestrator.ts 的 validate 输出、context_packer.ts:extractReplyFenceBlocks 切行这三处小改，是交接单第 3 条（pre-commit 拦截）和第 1 条（提示信息区分模式）的必经入口，同意纳入。请在设计卡“改什么”下单列“连带修复项”，写明 gates.ts merge-base 为空时改为失败关闭、context_packer 认孤立 \r 两项，各配正反例（implementation_sop §4.3 落盘要求）。
- 答复确认项 2（放行）：冻结模式下禁改 library/std/**/CHECKLIST.md，与计划 §3.5“只允许新建或替换 <target_module>.jn 与任务日志/交接单/验收产物”一致；design 模式保持现状。冻结白名单其余放行项（本单交接单、任务日志、docs/tests/**、docs/ledger/*.md 含 ai_friction.md、docs/plan/todo.md、本批次编排目录）原样保留，免得误拦验收产物和摩擦台账写入。
- 答复确认项 3（放行，补一处细化）：validateBatchDir 查仓库工作树，这样可以。doPrepare 要核的是基准提交上的 blob（即 <effectiveBaseRef>:<target_module>.jni 存在且通过 validateBlueprintFile），再与 worktree 磁盘字节比对，不能只看 worktree HEAD：复用的 worktree（prep.reused）的 HEAD 可能已带本单提交。blueprint_commit 记成基准提交的 SHA。
- FC-F7 / FC-F9 的比较基点：全仓 .jni、library/std/Tapestry.toml、library/std/mod.jni 的零字节校验，统一按计划 §3.5 相对 merge-base(effBase, HEAD) 做。设计卡写的“或 blueprint_commit”请收窄：PREFLIGHT/ACCEPTING 前会做基准对齐合并（state_machine.ts 约 L1584、L1857），之后再拿 blueprint_commit..HEAD 比，会把 develop 自身合法的 .jni 变化误判成篡改。需补一条探针：基准分支前进并改了别的模块的 .jni，对齐合并后再进入 REWORK→IMPLEMENTING，不能误报；同时目标 .jni 被真实篡改时仍要拦下。
- FC-F7 必须同时覆盖工作树（未暂存和未追踪）：compiler_loop.ts:withStrippedJniInPlace 会把去掉 jenny_test 的 .jni 原位写到磁盘，进程被 SIGKILL 时这份残留会留下来，下一轮读到的 originalJniBuf 就成了脱敏版。建议在 doStdImplementing 入口、读 originalJniBuf 之前，先断言磁盘上的目标 .jni 与基准 blob 字节一致，不一致就失败关闭；补一条“磁盘残留脱敏 .jni”反例探针。
- 单一真值源：checkStdFrozenChange / stdFrozenStagedViolations 判定越界时请直接调用 checkStdFactoryTaskScope(..., blueprintMode: "frozen")，STD_FROZEN_WRITE_RULES 只负责生成给人看的规则文本，并从同一份放行规则派生，不要另维护第二份白名单。
- jenny-std-frozen.json 的生命周期请写进设计卡：doPrepare 写入（复用 worktree 时也补写）；与 jenny-std-design.json 互斥，冻结模式下不应出现后者；任务到 MERGED、ABORTED 或 worktree 清理时删除。真实 git commit 测试请注明测的是手动提交路径（编排器 commitPaths 带 --no-verify）；按 acceptance_sop 用非 -acc 分支 clone --shared，测完删除。
- normalizeOptionNextStage 现在只接收 workflow，冻结判定要按任务取有效模式：请改签名，传入 spec 与 task，或传 effectiveBlueprintMode 的结果，并同步改 blockFromReceipt 等全部调用点；compiler 工作流把 DESIGNING/BLUEPRINT_REVIEW 映射成 STEP0_IMPL 的现有行为与单测保持不变。decideTask 的守卫要在 applyDecision 落状态之前拦截；orchestrator.ts 约 L256 后台拉起前的 applyDecision 预检也要同口径拒绝，或者明确由 stepTask 兜底并写进设计卡。
- 撤回变异建议在 3 刀之外再加两刀（可选，不卡准出）：④ 撤回 normalizeJnForDisk 调用 → D5 变红；⑤ 撤回 validateBatchDir 的冻结模式 .jni 存在性和 FC-1 检查 → 真实 CLI validate 反例变红。

---

## 完成情况汇总

- **状态：** 🔎 自检通过，待独立验收
- **Agent 和时间：** agy-code，2026-12-09
- **结果：** 在 `std_factory` 新增 `blueprint_mode: "frozen" | "design"` 模式（缺省兼容 `"design"` 与历史 Pilot 批次），实现 `frozen` 下免 `design_*` 校验、`validateBatchDir` / `PREPARE` 基准冻结 `.jni` 强检并直通 `IMPLEMENTING`、`FC-3`/`FC-5`/`pre-commit` 单一真值源零字节蓝图只读铁锁、`ACCEPTING` 拦截 `rework_target: "DESIGNING"` 转 `BLOCKED_HUMAN(SPEC_RULING)` 以及 `compiler_loop.ts` `.jn` 与快照落盘 UTF-8 无 BOM / LF / 单尾换行归一化；同时落实第 0 步核对全部 9 条补充（含 SIGKILL 脱敏残留入口拦阻、对齐合并基准推进不误报、`gates.ts` 空 `merge-base` 失败关闭、`context_packer.ts` 孤立 CR 切行）。
- **提交：** `96c0c963`（实现与单测）、`264391c2`（第 0 步设计卡），另附本笔 `docs(tasks)` 闭环提交。
- **验证：** 提交态 `96c0c963` 实测 `node tools/orchestrator.ts verify` 全绿（`preflight` 通过、`impact_scan` 0 预测外变化、`regress` **50/50**、`--catalog` 一致）；`tsc -p tools/tsconfig.json --noEmit` 0 错误；全量 `tools/tests/*test.ts` **18/18** 通过（含新建 `orch_std_frozen_jni_test.ts` **22/22**、既有 `orch_std_1_schema_test.ts` 49/49、`orch_std_2b_loop_test.ts` 79/79、`orchestrator_std_factory_test.ts` 14/14、`preflight_hooks_tickets_test.ts` 209/209 等）；真实 CLI `validate`（正例 + 缺 `.jni` / 空壳 `.jni` 反例 + 历史 Pilot 批次）与临时 `git clone --shared` 真实 `git commit` 钩子拦截/放行全过；`/tmp` 导出副本 **5/5** 刀撤回变异全杀；`docs_audit.ts` 0 失效链接。
- **没做 / 遗留：** 无（零触碰 `compiler/`、`library/`、`runtime/`、`docs/design/specs/` 与 `tools/std_test.ts`；无需更新台账）。
- **下一步：** 交 `claude-acceptance` 进行独立验收。
- **任务日志：** [`docs/log/tasks/T-20261209-std-found-4-frozen-jni-orch.md`](../log/tasks/T-20261209-std-found-4-frozen-jni-orch.md)

## 验收结论

- **结论：** 退回返工
- **验收线和时间：** claude-acceptance，2026-12-10；验收对象 `b4330f65`；报告 [`2026-12-09_std_found_4_frozen_jni_orch_acceptance.md`](../tests/2026-12-09_std_found_4_frozen_jni_orch_acceptance.md)；留出探针 `docs/tests/2026-12-09_std_found_4_frozen_jni_orch_acceptance_probes/frozen_holdout_probes.ts`
- **实测：** 主控事实块 `regress --full --fast` 50/50、`--catalog` 一致、`impact_scan` 预测外 0 处；验收线复跑 `tsc` 0 错误、`tools/tests` 19 个套件全绿；真实 CLI `validate`（正例 / 缺 `.jni` / 空壳）与 `git clone --shared` 真实 `git commit` 钩子行为符合预期；撤回变异 5 刀里 M1、M2、M5 变红，M3 漏测（H03 能补杀），M4 是双重防线
- **退回原因（F1，本单引入）：** frozen 模式的 `.jni` 禁令（`accept_rules.ts:checkStdFactoryTaskScope` 与 `state_machine.ts:findFrozenBlueprintViolations`）连验收产物 `docs/tests/**/*.jni` 也一起拦了，和本单第 0 步核对补充第 2 条“`docs/tests/**` 原样保留”冲突。验收线按惯例提交配对探针 `.jni` 并给 `REWORK(IMPLEMENTING)` 后，返工轮会在 `doStdImplementing` 入口卡成 `BLOCKED_HUMAN`（探针 H02 实测复现）
- **返工清单：**
  1. frozen 下的 `.jni` 禁令对 `docs/tests/**` 豁免；`library/**` 等其他 `.jni`、`Tapestry.toml`、`CHECKLIST.md` 的 0 字节铁锁不变；scope / pre-commit / FC-3 入口与出口 / PREFLIGHT / ACCEPTING 事实口径保持一致
  2. 把“frozen 禁改路径”提成 `accept_rules.ts` 的导出谓词作为唯一定义处，`findFrozenBlueprintViolations` 复用它，删掉重复的 `FROZEN_NESTED_CHECKLIST_RE`（F2）
  3. 补测试：端到端“验收探针 `.jni` + REWORK → MERGED”；单元“frozen 下 `docs/tests/**/*.jni` 放行、`library/std/**/*.jni` 仍拦”；`runStdPreflightGate(frozen)` 工作树未追踪 / 已暂存未提交拦截（锁住 M3）
  4. 复跑验收探针脚本，H01–H06 全部通过；在本文末尾追加 `## 完成情况汇总（返工）`

---

## 完成情况汇总（返工）

- **状态：** 🔎 自检通过，待独立验收
- **Agent 和时间：** agy-code，2026-12-10
- **结果：** 根本解决首轮验收发现 F1/F2/F3：在 `tools/orchestrator/accept_rules.ts` 导出单一真值谓词 `frozenBlueprintForbiddenReason(path)`（先拦 `..`/绝对路径，再对 `docs/tests/**` 验收产物豁免，其余任意位置 `.jni`、`library/std/Tapestry.toml`、`library/std/**/CHECKLIST.md` 维持 0 字节铁锁），由 `checkStdFactoryTaskScope`、`checkStdFrozenChange`/`pre-commit`、`findFrozenBlueprintViolations`（FC-3 入口与出口，删除重复的 `FROZEN_NESTED_CHECKLIST_RE`）、`runStdPreflightGate` 与 `computeStdAcceptanceFacts` 统一复用；同步在 `tools/tests/orch_std_frozen_jni_test.ts` 补齐 F1 返工端到端（`3.6`）、`docs/tests/**/*.jni` 单元/钩子放行（`3.1`/`6.2`）以及 M3/M4 测试锁（`3.7`/`3.2`）。
- **提交：** `0de51098`（返工修复与测试，首轮实现 `96c0c963`），另附本笔 `docs(tasks)` 返工收口提交。
- **验证：** 提交态 `0de51098` 实测 `node tools/orchestrator.ts verify` 全绿（`preflight` 通过、`impact_scan` 0 预测外变化、`regress` **50/50**、`--catalog` 一致）；验收留出探针 `frozen_holdout_probes.ts` **H01–H06 6/6 通过**（`H02` `state=MERGED acceptRound=2`）；`orch_std_frozen_jni_test.ts` **24/24**、`tsc -p tools/tsconfig.json --noEmit` 0 错误、相关编排套件（`orch_std_1_schema_test` 49/49、`orch_std_2b_loop_test` 79/79、`orchestrator_std_factory_test` 14/14、`orchestrator_v1_1_test` 242/242、`v0_2_friction_test` 27/27）全绿；`/tmp` 导出副本撤回变异 `M3`/`M4`/`F1` **3/3 全杀**；临时 `git clone --shared` 真实 `git commit` 钩子放行 `docs/tests/**/*.jni` 且拦截 `library/std/cmp/mod.jni`；`docs_audit.ts` 0 失效链接。
- **没做 / 遗留：** 无（无需更新台账）。
- **下一步：** 交 `claude-acceptance` 独立返工复核。
- **任务日志：** [`docs/log/tasks/T-20261209-std-found-4-frozen-jni-orch.md`](../log/tasks/T-20261209-std-found-4-frozen-jni-orch.md)

## 复核结论

- **结论：** 已验收
- **验收线和时间：** claude-acceptance，2026-12-10；复核对象 `1e4b9f69`（返工提交 `0de51098`）；报告 [`2026-12-09_std_found_4_frozen_jni_orch_acceptance_rework.md`](../tests/2026-12-09_std_found_4_frozen_jni_orch_acceptance_rework.md)
- **复核结果：** F1（frozen 误拦 `docs/tests/**/*.jni`）、F2（FC-3 平行规则表）、F3（M3/M4 测试锁）都已根本修复，唯一定义处是 `tools/orchestrator/accept_rules.ts:frozenBlueprintForbiddenReason`。留出探针 H01–H09 9/9 通过（H02 端到端走到 `MERGED`）；`orch_std_frozen_jni_test` 24/24，相关编排套件全绿；复核轮撤回变异 R1–R4b 4/4 精确变红；真实 `git commit` 钩子放行 `docs/tests/**` 探针 `.jni`，仍拦 `library/std/cmp/mod.jni`
- **小提醒（不阻塞）：** 谓词用子串判断 `..`，会把 `notes..md` 这类合法文件名当路径穿越拦下（失败关闭，H09）；首轮报告里 M4“仍全绿”的结论因变异写法失效而作废，以复核报告为准
- **台账 / 提案 / 待办：** 交接单没有点名台账条目和提案，todo 里也没有本单的单独待办行，均无追加
