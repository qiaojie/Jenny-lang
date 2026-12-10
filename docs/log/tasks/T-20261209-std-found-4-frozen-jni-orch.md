# T-20261209-std-found-4-frozen-jni-orch：`Std-Found-4` 编排器 `frozen_jni` 仅盲写 `.jn` 模式与落盘卫生归一化

- **Agent：** agy-code
- **状态：** 🔎 自检通过，待独立验收
- **来源：** [交接单](../../handoff/T-20261209-std-found-4-frozen-jni-orch.md)、[标准库前置地基清障与正式版建设执行计划](../../plan/archive/2026-12-08_std_foundation_remediation_plan.md) §1.2 / §3.5、[Orch-Std-4 试水复盘报告](../../tests/2026-12-08_std_pilot_problem_and_production_gap_analysis.md)
- **分支和起点：** `orch/T-20261209-std-found-4-frozen-jni-orch`，基准 `HEAD` = `d49f9235`（对照基准 `develop`）

---

## 第 0 步：触点扫描与结构设计卡

### 1. 现状实测与基线核查（`HEAD` = `d49f9235`）

1. **基线命令实测**：
   - `node tools/orchestrator.ts validate B-20261208-orch-std-4-pilot`：退出码 `0`（通过，2 条既有同模型族非阻断 `[WARN]`）。
   - `node compiler/node_modules/typescript/bin/tsc -p tools/tsconfig.json --noEmit`：退出码 `0`（0 错误）。
2. **关键现状定位（精确 `文件:行号`）**：
   - [`tools/orchestrator/types.ts`](../../../tools/orchestrator/types.ts) L140–181、L520–527、L599–621、L705–745、L778–816、L862–879：`BatchDefaults` / `TaskSpec` 尚无 `blueprint_mode` 字段；`validateBatchSpec` 在 `workflow === "std_factory"` 时无条件预填 `defaults.design_cli = "agy"`、`defaults.design_agent_id = "agy-design"`、`defaults.design_timeout_sec = 1800`。
   - [`tools/orchestrator/store.ts`](../../../tools/orchestrator/store.ts) L477–500、L557–569：`validateBatchDir` 未检查 `<target_module>.jni` 是否存在及是否通过 `validateBlueprintFile`；`validateBatchWarnings` 在 `workflow === "std_factory"` 下总是拿 `eff.design_cli ?? "agy"` 与 `eff.accept_cli` 做同模型族对比（在省略 `design_*` 的 `frozen` 模式下会对 `accept_cli: "agy"` 产生假告警）。
   - [`tools/orchestrator/state_machine.ts`](../../../tools/orchestrator/state_machine.ts)：
     - `doPrepare`（L1241–1250）：`workflow === "std_factory"` 硬编码流转到 `"DESIGNING"`；
     - `stepTask`（L3095–3101）：`case "DESIGNING"` 在 `std_factory` 下直接执行 `doStdDesigning`，未按 `blueprint_mode` 拦阻；
     - `normalizeOptionNextStage`（L444–453）与 `blockFromReceipt`（L489–495）：`std_factory` 下对回执选项里的 `next_stage: "DESIGNING" | "BLUEPRINT_REVIEW"` 原样放行；
     - `doStdImplementing`（L2882–2940）：`REPORTED_ISSUE` 分支默认 `resume: "DESIGNING"` 且选项 A 为退回 `DESIGNING`；`PASSED` 分支 `FC-3` 仅用 `git diff --quiet designCommit -- <targetModule>.jni` 检查单个目标 `.jni`，未覆盖 `Tapestry.toml`、`mod.jni`、其他 `.jni` 与工作树未追踪文件；
     - `doAccepting`（L2046–2056、L2159–2170、L2346–2368）：`REWORK`/`MINOR_FIX` 直接将 `r.rework_target ?? "IMPLEMENTING"` 传给 `handleRework`，允许 `rework_target: "DESIGNING"` 退回设计线。
   - [`tools/orchestrator/accept_rules.ts`](../../../tools/orchestrator/accept_rules.ts) L365–421：`checkStdFactoryTaskScope`（`FC-5` 唯一定义处）无条件放行 `<targetModule>.jni`、`library/std/Tapestry.toml`、`library/std/**/CHECKLIST.md`；仅有 `DESIGNING` 阶段的 `STD_DESIGN_CONTEXT_FILE`（`jenny-std-design.json`），尚无 `frozen` 模式工作树提交前上下文守卫。
   - [`tools/preflight.ts`](../../../tools/preflight.ts) L1104–1124：`hookPreCommit` 在验收分支跑 `acceptanceStagedViolations`，在非验收分支仅跑 `stdDesignStagedViolations`，尚未在 `frozen` 模式下实时阻断暂存 `.jni` / `Tapestry.toml`。
   - [`tools/orchestrator/gates.ts`](../../../tools/orchestrator/gates.ts) L1644–1681、L1802–1826：`runStdPreflightGate` 与 `computeStdAcceptanceFacts` 调用 `checkStdFactoryTaskScope` 未区分 `blueprint_mode`，且 `mb === ""` 时将 `changed` 静默置 `[]`；`runStdPreflightGate` 仅查 `mb..HEAD` 提交态，未把工作树未提交/未追踪 `.jni` 并入 `FC-3`/`FC-5`。
   - [`tools/orchestrator/compiler_loop.ts`](../../../tools/orchestrator/compiler_loop.ts) L615–636、L1050–1056 与 [`tools/orchestrator/context_packer.ts`](../../../tools/orchestrator/context_packer.ts) L675–714、L815：`extractReplyFenceBlocks` 用 `lines.slice(i + 1, close).join("\n")` 抽取代码块，且仅按 `/\r?\n/` 切分；`compiler_loop.ts` 直接把 `parsed.jnCode` 写入 `writeAttemptSnapshot` 与 `targetJnAbs`，导致生成的 `.jn` 缺少末尾 `\n` 且未剥离前导 UTF-8 BOM / 孤立 `\r`。
   - [`tools/orchestrator/prompts.ts`](../../../tools/orchestrator/prompts.ts) L38、L291–347：`promptStdAccepting` 尚无 `blueprintMode` 参数，仍在引导验收线对 `.jni` 缺陷填 `rework_target: "DESIGNING"`。

### 2. 全量触点检索与消费矩阵（含“无平行状态表”确认）

**实际检索目录与命令**（本机无 `rg`，使用导出副本同样可执行的 `grep -rnE`）：

```bash
grep -rnlE "std_factory|DESIGNING|BLUEPRINT_REVIEW|design_cli|design_agent_id|design_model|design_timeout_sec|validateBlueprintFile|checkStdFactoryTaskScope|rework_target|blueprint_mode|jenny-std-design" tools/ --exclude-dir=tests --exclude-dir=vscode-jenny
grep -rnlE "workflow|design_cli|design_agent|blueprint|DESIGNING|BLUEPRINT_REVIEW" tools/orchestrator/ tools/preflight.ts tools/orchestrator.ts
grep -rnlE "std_factory|DESIGNING|BLUEPRINT_REVIEW|design_cli|validateBlueprintFile|checkStdFactoryTaskScope|rework_target" tools/tests/
```

**命中文件逐项处理矩阵（覆盖全部非测试命中文件及交接单点名文件）**：

| 文件 | 改 / 不改 | 依据与处理说明 |
| :--- | :-: | :--- |
| [`tools/orchestrator/types.ts`](../../../tools/orchestrator/types.ts) | **改** | 新增 `BLUEPRINT_MODES` / `BlueprintMode` / `DEFAULT_STD_BLUEPRINT_MODE`；在 `BatchDefaults`、`TaskSpec` 扩展 `blueprint_mode`；`validateBatchSpec` 校验并在 `frozen` 下免预填 `design_*`；`effectiveDefaults` 合并并导出唯一真值判定 `effectiveBlueprintMode(spec, task)` |
| [`tools/orchestrator/store.ts`](../../../tools/orchestrator/store.ts) | **改** | `validateBatchDir` 对 `frozen` 任务强制校验 `<target_module>.jni` 存在、为常规文件且通过 `validateBlueprintFile`（零循环依赖引入 `context_packer.ts`）；`validateBatchWarnings` 在 `frozen` 下改查 `impl` vs `accept` 同族并提示无意义的 `confirm_blueprint: true`，`"design"` 模式零变化；核查 `rebuildBatchState`（L784–876）已安全不回流 `DESIGNING`，不需改 |
| [`tools/orchestrator/accept_rules.ts`](../../../tools/orchestrator/accept_rules.ts) | **改** | `StdFactoryScopeCtx` 增 `blueprintMode`；`checkStdFactoryTaskScope` 在 `frozen` 下严禁任何 `.jni`、`library/std/Tapestry.toml`、`library/std/**/CHECKLIST.md`；新增 `STD_FROZEN_CONTEXT_FILE`（`jenny-std-frozen.json`）、`STD_FROZEN_WRITE_RULES`、`checkStdFrozenChange`、`write/read/removeStdFrozenContext`、`stdFrozenStagedViolations`（单一真值源） |
| [`tools/preflight.ts`](../../../tools/preflight.ts) | **改** | `hookPreCommit`（L1116–1123）接入 `stdFrozenStagedViolations` 与 `renderStdFrozenWriteRules`，使真实 `git commit` 在 `frozen` 工作树内当场拒绝暂存 `.jni`/`Tapestry.toml`/`CHECKLIST.md` 与越界路径 |
| [`tools/orchestrator/gates.ts`](../../../tools/orchestrator/gates.ts) | **改** | `runStdPreflightGate` 与 `computeStdAcceptanceFacts` 透传 `blueprintMode` 给 `checkStdFactoryTaskScope`，`mb === ""` 改失败关闭，`runStdPreflightGate` 在 `frozen` 下合并校验工作树未提交/未追踪 `.jni`/`Tapestry.toml`；`StdAcceptanceFacts` 与 `renderStdAcceptanceFacts` 展示 `blueprintMode` |
| [`tools/orchestrator/state_machine.ts`](../../../tools/orchestrator/state_machine.ts) | **改** | `doPrepare` 校验基准分支 `HEAD:<target_module>.jni` + 磁盘一致 + `validateBlueprintFile` → 写 `blueprint_commit` 与 `jenny-std-frozen.json` → 直通 `IMPLEMENTING`；`stepTask` / `doStdDesigning` / `decideTask` 三重禁入 `DESIGNING`；`normalizeOptionNextStage` 与 `REPORTED_ISSUE` 在 `frozen` 下禁发 `DESIGNING` 路由；`doStdImplementing` 强化 `FC-3` 零字节防篡改；`doAccepting` 拦截 `rework_target: "DESIGNING"` 转 `BLOCKED_HUMAN(SPEC_RULING)` |
| [`tools/orchestrator/compiler_loop.ts`](../../../tools/orchestrator/compiler_loop.ts) | **改** | 新增并导出唯一落盘卫生函数 `normalizeJnForDisk`（去前导 UTF-8 BOM、CRLF/CR → LF、非空内容末尾恰好 1 个 `\n`），在 `runCompileSubLoopInPlace` L616 统一归一后再写入 `writeAttemptSnapshot`、`<target_module>.jn` 与影子终评 |
| [`tools/orchestrator/context_packer.ts`](../../../tools/orchestrator/context_packer.ts) | **改** | `extractReplyFenceBlocks`（L676）切行正则从 `/\r?\n/` 扩为 `/\r\n|\r|\n/`（1 行），防止整段回复使用孤立 `\r` 换行时在围栏抽取阶段误判 `malformed` 而绕过 `normalizeJnForDisk` |
| [`tools/orchestrator/prompts.ts`](../../../tools/orchestrator/prompts.ts) | **改** | `RECEIPT` L38 补注 `frozen` 模式禁填 `DESIGNING`；`promptStdAccepting` 增 `blueprintMode` 参数，在 `frozen` 模式下明示零字节蓝图核查与禁填 `rework_target: "DESIGNING"`、蓝图缺陷改报 `NEED_HUMAN(SPEC_RULING)` |
| [`tools/orchestrator.ts`](../../../tools/orchestrator.ts) | **改** | `validate` 子命令（L147）在 `std_factory` 通过输出中附带 `blueprint_mode` 摘要（如 `workflow=std_factory, blueprint_mode=frozen`），保留 `"validate 通过"` 前缀兼容既有测试 |
| [`tools/orchestrator/daemon.ts`](../../../tools/orchestrator/daemon.ts) | **不改** | 交接单虽提及该文件，但实查仅负责后台拉起、心跳与看门狗巡检（L1–340），不涉及状态流转、蓝图校验或返工拦截（真实职责在 `state_machine.ts`） |
| [`tools/orchestrator/plan_sync.ts`](../../../tools/orchestrator/plan_sync.ts) | **不改** | `STAGE_LABEL` 与渲染函数已涵盖全部 `TaskState`；`frozen` 不进入 `DESIGNING`/`BLUEPRINT_REVIEW`，历史 `design` 批次仍需既有文案 |
| [`tools/orchestrator/std_telemetry.ts`](../../../tools/orchestrator/std_telemetry.ts) | **不改** | `writeAttemptSnapshot` 直接落盘 `compiler_loop.ts` 归一化后的 `jnCode`；`exportBatchCorpus` 读取合并后的 `.jni`/`.jn` 与 `attempts.jsonl`，与 `blueprint_mode` 天然兼容 |
| [`tools/orchestrator/runner_chat.ts`](../../../tools/orchestrator/runner_chat.ts) | **不改** | 纯模型传输与外发白名单层，不消费 `blueprint_mode` |
| [`tools/README.md`](../../../tools/README.md) | **不改** | 文档总览未展开 `blueprint_mode` 细则，且不在本单必需改动范围内 |
| `tools/tests/*`（命中 5 文件） | **新增+回归** | 新建 `tools/tests/orch_std_frozen_jni_test.ts` 覆盖全量 `frozen` 场景与真实 CLI / `git commit` 测试；既有 5 个命中测试文件（`orch_std_1_schema_test.ts`、`orch_std_2b_loop_test.ts`、`orchestrator_std_factory_test.ts`、`orch_verify_and_cache_test.ts`、`context_packer_test.ts`）保持兼容全绿 |

**无平行状态表确认**：
- 蓝图模式不写入 `TaskRunState` 另立副本，全局唯一从 `effectiveBlueprintMode(spec, task)`（`types.ts`）读取；
- 写范围规则不散落硬编码，统一收敛于 `accept_rules.ts`（`checkStdFactoryTaskScope`、`STD_FROZEN_WRITE_RULES`、`checkStdFrozenChange`、`stdFrozenStagedViolations`）；
- 蓝图结构校验统一复用 `context_packer.ts:validateBlueprintFile`；
- `.jn` 落盘归一化统一收敛于 `compiler_loop.ts:normalizeJnForDisk`；
- 依赖方向无环：`context_packer.ts` 仅依赖 `node:*` 与 `compiler/src/frontend/*`；`accept_rules.ts` 仅依赖 `node:*` 与叶子模块 `lib/git_exec.ts` / `lib/ledger_rules.ts` / `ledger_seq.ts`。

---

### 3. 改什么 / 不改什么

#### 改什么
1. **`blueprint_mode` 配置与校验（`types.ts` + `store.ts` + `orchestrator.ts`）**：
   - `BatchDefaults` 与 `TaskSpec`（含 `override`）新增可选 `blueprint_mode?: "frozen" | "design"`，缺省保持 `"design"`，100% 兼容 `B-20261208-orch-std-4-pilot` 与全部旧测试；
   - `defaults.blueprint_mode === "frozen"` 时不预填 `design_cli` / `design_agent_id` / `design_timeout_sec`，允许省略全部 `design_*` 字段；
   - `validateBatchDir` 对 `frozen` 任务强检 `<target_module>.jni` 在仓库中存在、为普通文件且通过 `validateBlueprintFile`（`FC-1`）；
   - `validateBatchWarnings` 按模式区分同模型族预警（`frozen` 查 `impl` vs `accept`，并提示冗余 `confirm_blueprint: true`；`design` 保持原 `S6` 逻辑）；`orchestrator.ts validate` 输出显式标出模式。
2. **状态机直通 `IMPLEMENTING` 与禁入 `DESIGNING`（`state_machine.ts`）**：
   - `doPrepare`：在 `frozen` 模式下核验新 worktree `HEAD:<target_module>.jni` 与磁盘一致且通过 `validateBlueprintFile` → 写入 `blueprint_commit` 与 `jenny-std-frozen.json` → 直接迁移到 `IMPLEMENTING`（跳过 `DESIGNING` 与 `BLUEPRINT_REVIEW`）；校验失败则 `BLOCKED_HUMAN(RUNTIME_ERROR, resume: "PREPARE")`；
   - `stepTask` / `doStdDesigning` / `decideTask` / `normalizeOptionNextStage` / `REPORTED_ISSUE`：全入口封死进入 `DESIGNING` 或 `BLUEPRINT_REVIEW` 的路径。
3. **`FC-3` / `FC-5` 蓝图只读铁锁、`pre-commit` 与 `ACCEPTING` 返工收紧（`accept_rules.ts` + `preflight.ts` + `gates.ts` + `state_machine.ts` + `prompts.ts`）**：
   - `checkStdFactoryTaskScope`（`blueprintMode: "frozen"`）与 `checkStdFrozenChange` / `stdFrozenStagedViolations`（`jenny-std-frozen.json` → `preflight.ts:hookPreCommit`）严格禁止任何 `.jni`（含 `<target_module>.jni`、`library/std/mod.jni` 与仓内任意其他 `.jni`）、`library/std/Tapestry.toml`、`library/std/**/CHECKLIST.md` 的改动；
   - `doStdImplementing` 出口 `FC-3`、`runStdPreflightGate` 与 `computeStdAcceptanceFacts` 对提交态与工作树执行全量 `.jni`/`Tapestry.toml` 0 字节改动校验，并将 `merge-base` 失败改为失败关闭；
   - `promptStdAccepting` 在 `frozen` 模式下告知验收线蓝图只读且禁填 `rework_target: "DESIGNING"`，蓝图缺陷须改报 `NEED_HUMAN(SPEC_RULING)`；`doAccepting` 拦截误填的 `rework_target: "DESIGNING"`，挂起为 `BLOCKED_HUMAN(SPEC_RULING)` 绝不滑入 `DESIGNING`。
4. **`.jn` 落盘与快照卫生归一化（`compiler_loop.ts` + `context_packer.ts` 1 行 CR 切行兼容）**：
   - 导出 `normalizeJnForDisk`：去前导 UTF-8 BOM、CRLF/CR → LF、非空内容末尾恰好保留 1 个 `\n`，在写入 `<target_module>.jn` 与 `writeAttemptSnapshot` 前统一调用。
5. **自动化单测、真实 CLI 与真实 `git commit` 钩子测试（`tools/tests/`）**：
   - 新建 `tools/tests/orch_std_frozen_jni_test.ts`，覆盖全部 6 类场景、真实 `node tools/orchestrator.ts validate`（正反例 + 历史批次回归）与临时 `git clone --shared` 真实 `git commit` 钩子拦截/放行验证。

#### 连带修复项（实施 SOP §4.3，第 0 步核对确认纳入）
1. **`tools/orchestrator/gates.ts`（`runStdPreflightGate` L1678、`computeStdAcceptanceFacts` L1845）**：原实现在 `merge-base` 返回空串时将 `changed` 静默置 `[]`（潜在绕过 `FC-5`）；本单同触点改为失败关闭报错，配套正反例见 `orch_std_frozen_jni_test.ts` 用例 `3.5`。
2. **`tools/orchestrator/context_packer.ts`（`extractReplyFenceBlocks` L676）**：原切行正则 `/\r?\n/` 未处理孤立 `\r` 换行，导致全 CR 回复提前判 `malformed` 无法到达 `normalizeJnForDisk`；本单扩为 `/\r\n|\r|\n/`，配套正反例见 `orch_std_frozen_jni_test.ts` 用例 `5.2`。

#### `jenny-std-frozen.json` 生命周期（第 0 步核对补充落实）
- **写入与续写**：`doPrepare`（含 `prep.reused === true`）核验 `<effectiveBaseRef>:<target_module>.jni` 存在、通过 `FC-1` 且与工作树磁盘字节一致后写入 `jenny-std-frozen.json`；`doStdImplementing` 入口核验后再次刷新/补写（兜底断点续跑）。
- **与 `jenny-std-design.json` 互斥**：`writeStdFrozenContext` 自动调用 `removeStdDesignContext`，`writeStdDesignContext` 自动调用 `removeStdFrozenContext`，确保二者绝不同时存在。
- **清理**：任务合入关闭（`completeAcceptedTask`、`finishMerged`、`doReadyToMerge`）或终止（`abortTask`）清理 worktree 前调用 `removeStdFrozenContext` 清除。

#### 不改什么
- 严禁修改 `compiler/`、`library/`、`runtime/`、`docs/design/specs/` 任何文件；
- 不修改 `tools/std_test.ts` 与 `tools/std_test/*`（归 `Std-Found-3`）；
- 不修改 `tools/orchestrator/daemon.ts`、`plan_sync.ts`、`std_telemetry.ts`、`runner_chat.ts`、`runner_local.ts`、`notifier_lark.ts`；
- 不删除既有 `"design"` 模式，不破坏 `B-20261208-orch-std-4-pilot` 只读解析与既有 `orch_std_*` / `orchestrator_*` 单测。

---

### 4. 必做失败关闭防线清单（Fail-Closed Checklist）

按所有消费 `blueprint_mode`、`DESIGNING`/`BLUEPRINT_REVIEW`、`.jni`/`Tapestry.toml` 写权限、`rework_target`/`next_stage` 与 `.jn` 写盘的入口系统清点：

| 编号 | 触点（`文件:函数`） | 失败关闭防线 | 违例 / 未识别分支的精确处理 |
| :-: | :--- | :--- | :--- |
| **FC-F1** | `types.ts:validateBatchSpec` | `blueprint_mode` 枚举校验（`defaults` / `task` / `task.override`）与 `frozen` 下 `design_*` 选填但合法性仍校验 | 非 `"frozen" \| "design"` 直接追加校验错误拒绝加载；`frozen` 下显式传入非法 `design_cli`/`design_timeout_sec` 等同样报错 |
| **FC-F2** | `store.ts:validateBatchDir` | `frozen` 任务目标蓝图存在性 + 常规文件校验 + `FC-1`（`validateBlueprintFile`）静态阻断 | `<target_module>.jni` 缺失、非文件、含围栏诊断、缺非空 `jenny_decl` 或缺非空 `jenny_test` → 追加错误阻止 `validate` 通过（退出码 1） |
| **FC-F3** | `state_machine.ts:doPrepare` | `frozen` 模式核验基准分支 `HEAD:<target_module>.jni` 存在、与工作树磁盘字节一致且通过 `validateBlueprintFile` | 任一不满足 → `blockSafe(RUNTIME_ERROR, resume: "PREPARE")` 停单，绝不放行进入 `IMPLEMENTING` 或滑入 `DESIGNING` |
| **FC-F4** | `state_machine.ts:stepTask` / `doStdDesigning` / `decideTask` | `frozen` 模式三重禁入 `DESIGNING` / `BLUEPRINT_REVIEW` 铁锁 | 任何路径试图在 `frozen` 下执行 `DESIGNING` → `blockSafe(SPEC_RULING, resume: "IMPLEMENTING", options: HOLD/IMPLEMENTING/ABORT)`；`decideTask` 拒绝 `opt.resume` 为 `DESIGNING`/`BLUEPRINT_REVIEW` |
| **FC-F5** | `state_machine.ts:normalizeOptionNextStage` & `doStdImplementing` (`REPORTED_ISSUE`) | 禁止从回执 `human_gate.options[].next_stage` 或 `REPORTED_ISSUE` 生成指向 `DESIGNING`/`BLUEPRINT_REVIEW` 的续跑选项 | `normalizeOptionNextStage` 在 `frozen` 下将 `DESIGNING`/`BLUEPRINT_REVIEW` 强制映射为 `"HOLD"`；`REPORTED_ISSUE` 在 `frozen` 下改发 `HOLD / IMPLEMENTING / ABORT` 三选一 |
| **FC-F6** | `state_machine.ts:doAccepting`（`REWORK`/`MINOR_FIX`） | `frozen` 模式严格拦截 `rework_target: "DESIGNING"` | 收到 `r.rework_target === "DESIGNING"` 时绝不调用 `handleRework(..., { reworkTarget: "DESIGNING" })`，记 issue 并 `blockSafe(SPEC_RULING)` 挂起交人工修订冻结蓝图 |
| **FC-F7** | `state_machine.ts:doStdImplementing`（`PASSED`） | `FC-3` 编码环出口零字节防篡改（全仓 `.jni` + `library/std/Tapestry.toml`，含提交态 + 暂存/未暂存 + 未追踪） | 相对 `merge-base(effBase, HEAD)` 或 `blueprint_commit` 检测到任意 `.jni` / `Tapestry.toml` ≥ 1 字节变化 → `blockSafe(RUNTIME_ERROR)` 熔断，不提交 `.jn`、不进入 `PREFLIGHT` |
| **FC-F8** | `accept_rules.ts:checkStdFactoryTaskScope` | `FC-5` 冻结模式收紧白名单 | `blueprintMode === "frozen"` 时显式拦截任意 `.jni`、`library/std/Tapestry.toml`、`library/std/**/CHECKLIST.md` 及范围外文件，返回明确 `FC-3/FC-5` 违规条目 |
| **FC-F9** | `gates.ts:runStdPreflightGate` & `computeStdAcceptanceFacts` | `merge-base` 失败关闭 + `frozen` 模式 `PREFLIGHT` 合并校验工作树未提交/未追踪改动 | `mb === ""` 时直接记入 `scopeViolations` 阻断；`runStdPreflightGate` 在 `frozen` 下把 `mb..HEAD` 与工作树脏/未追踪文件合并送 `checkStdFactoryTaskScope` |
| **FC-F10** | `accept_rules.ts:stdFrozenStagedViolations` + `preflight.ts:hookPreCommit` | `pre-commit` 钩子基于 `jenny-std-frozen.json` 实时阻断暂存区篡改 `.jni`/`Tapestry.toml`/`CHECKLIST.md` 与越界文件 | 真实 `git commit` 暂存任何禁止文件时钩子输出越界明细与允许范围并以退出码 1 拒绝提交 |
| **FC-F11** | `compiler_loop.ts:normalizeJnForDisk` + `context_packer.ts:extractReplyFenceBlocks` | `.jn` 落盘与快照编码/行尾/尾换行卫生硬归一 | 剥离前导 `\uFEFF`、统一 `\r\n`/`\r` → `\n`、非空文件末尾恰好保留 1 个 `\n`；孤立 `\r` 换行回复可正确抽块后归一 |
| **FC-F12** | `store.ts:validateBatchWarnings` | `frozen` 模式告警语义隔离 | 不再以默认 `agy` 设计线做假告警；改查 `impl` vs `accept` 同模型族并提示无意义 `confirm_blueprint: true`；`"design"` 模式告警行为零变化 |

---

### 5. 测试探针维度、真实入口必测与撤回变异计划

1. **自动化单测矩阵（`tools/tests/orch_std_frozen_jni_test.ts`）**：
   - **D1 Schema 与静态校验**：`frozen` 省略全部 `design_*` 通过；任务级覆写批次默认（`batch=frozen, task=design` 与 `batch=design, task=frozen`）；非法 `blueprint_mode` 拒绝；`validateBatchDir` 拦截缺 `.jni`、空壳 `.jni`（无 `jenny_test` / 无 `jenny_decl`）、未闭合围栏 `.jni`；`validateBatchWarnings` 在 `frozen` 下无假 `design` 同族告警且对 `confirm_blueprint: true` 给预警。
   - **D2 状态机流转**：`frozen` 正常流转 `PENDING → PREPARE → IMPLEMENTING → PREFLIGHT → ACCEPTING → MERGED`（断言全程 0 次调用设计线、无 `DESIGNING`/`BLUEPRINT_REVIEW` 历史记录、`blueprint_commit` 已记录）；`PREPARE` 缺 `.jni` / 空壳 `.jni` 挂起 `BLOCKED_HUMAN(RUNTIME_ERROR)`；强行将状态置为 `DESIGNING` 时 `stepTask` 失败关闭拦截；`REPORTED_ISSUE` 不产出 `DESIGNING` 选项。
   - **D3 `FC-3` / `FC-5` 零字节防篡改**：`frozen` 模式下篡改 `<target_module>.jni`（含仅增删 1 字节换行）、`library/std/Tapestry.toml`、`library/std/mod.jni`、其他模块 `.jni`、或 `library/std/CHECKLIST.md`，分别被 `checkStdFactoryTaskScope`、`doStdImplementing`（`FC-3`）、`runStdPreflightGate`（`FC-5`）与 `computeStdAcceptanceFacts`（`FC-5`）精准拦截；合法新建/替换 `<target_module>.jn` + 日志/交接单放行。
   - **D4 `ACCEPTING` 返工收紧**：`frozen` 模式下 `promptStdAccepting` 含禁填 `DESIGNING` 与 `NEED_HUMAN(SPEC_RULING)` 要求；验收回执误填 `verdict: "REWORK", rework_target: "DESIGNING"` 被拦截并转 `BLOCKED_HUMAN(SPEC_RULING)`（不进入 `DESIGNING`）；验收回执正确返 `NEED_HUMAN(SPEC_RULING)` 干净挂起且误填 `next_stage: "DESIGNING"` 被 `normalizeOptionNextStage` 映射为 `HOLD`；验收回执返 `REWORK` + `rework_target: "IMPLEMENTING"` 正常进入编码返工。
   - **D5 落盘代码卫生归一化**：`normalizeJnForDisk` 单元测试 + `runPackedModuleCodingLoop` 端到端验证：输入含 UTF-8 BOM（`\uFEFF`）、混合 `\r\n` / 孤立 `\r`、缺尾换行、多尾换行（`\n\n\n`），断言磁盘 `<target_module>.jn` 与 `snapshots/*/seq_001.jn` 均无 BOM、无 `\r`、以单个 `\n` 结尾。
   - **D6 向后兼容锁**：不设 `blueprint_mode` 或显式 `"design"` 的全链路与 `B-20261208-orch-std-4-pilot` 100% 兼容，全部既有 `tools/tests/*test.ts` 全绿。
2. **真实入口必测（协作规范 §4 第 5 条，测完删除临时目录）**：
   - 临时目录执行 `node tools/orchestrator.ts validate <tmp-batch>`：正例（`frozen` + 合法 `.jni`）退出码 `0` 且输出标注 `frozen`；反例 1（缺 `.jni`）退出码 `1`；反例 2（空壳 `.jni`）退出码 `1`；历史批次 `node tools/orchestrator.ts validate B-20261208-orch-std-4-pilot` 退出码 `0`。
   - 临时 `git clone --shared` 克隆 + 配置 `core.hooksPath=tools/githooks` + 写入 `jenny-std-frozen.json`，执行真实 `git commit`：暂存篡改 `.jni` / `Tapestry.toml` / `mod.jni` 时被 `pre-commit` 当场拒绝（退出码 `1`）；仅暂存合法 `<target_module>.jn` 时提交成功（退出码 `0`）。
3. **撤回变异自证（`/tmp` 导出副本，3 刀）**：
   - **刀 1**：撤回 `state_machine.ts:doPrepare` 中 `frozen` 直通 `IMPLEMENTING` 分支 → 状态机流转测试变红；
   - **刀 2**：撤回 `accept_rules.ts:checkStdFactoryTaskScope` 中 `frozen` 禁改 `.jni` 检查 → 篡改 `.jni` 反例测试变红；
   - **刀 3**：撤回 `state_machine.ts:doAccepting` 中 `frozen` 拦截 `rework_target: "DESIGNING"` 分支 → 返工路由拦截测试变红。

---

### 6. 影响面预测（`impact-predict`）

本单仅改动 `tools/` 下编排器、预检钩子与工具单测，**零触碰** `compiler/`、`library/`、`runtime/` 与 `docs/design/specs/`，预期全部语料零变化：

```json impact-predict
{
  "expected_new_reject": [],
  "expected_new_accept": [],
  "expected_other_change": []
}
```

---

## 待用户裁定项

无。

---

## 请验收线确认项

以下 3 项在现行计划（`2026-12-08_std_foundation_remediation_plan.md` §1.2 / §3.5 / §4.1）与本单交接单中均有明确依据，仅请第 0 步核对线确认工程口径：

1. **真实代码落点纠偏（`daemon.ts` 不改，补含 `tools/preflight.ts`、`tools/orchestrator.ts`、`tools/orchestrator/context_packer.ts` 局部小改）**：交接单第 2、3 条与必读清单提及 `tools/orchestrator/daemon.ts`，但实查该文件仅管后台心跳与看门狗，状态机逻辑在 `tools/orchestrator/state_machine.ts`；交接单要求 `pre-commit` 拦截 `.jni`/`Tapestry.toml` 篡改与 `validate` 区分模式，对应入口分别位于 `tools/preflight.ts:hookPreCommit`（约 10 行）与 `tools/orchestrator.ts`（约 6 行）；`context_packer.ts:extractReplyFenceBlocks`（1 行）补齐孤立 `\r` 切行以免提前误判 `malformed`。全部文件均在 `tools/` 内，与并行批 `B-20261209-ref-wave0` 零冲突。
2. **`frozen` 模式下 `library/std/**/CHECKLIST.md` 纳入禁改**：依据计划 §3.5“只允许新建或替换本单 `<target_module>.jn` 与任务日志/交接单/验收产物”及 §4.1 第 4 步（`CHECKLIST.md` 在人工冻结或合入升格时更新），拟在 `frozen` 模式的 `checkStdFactoryTaskScope` 与 `checkStdFrozenChange` 中禁止修改 `CHECKLIST.md`（`"design"` 模式保留放行）。
3. **`validateBatchDir` 与 `doPrepare` 的蓝图检查基点分工**：`validateBatchDir` 检查仓库工作树 `join(root, <target_module>.jni)`（与 `plan.md`/`handoff_path` 一致，兼容批前未提交预检与无 git 单测目录）；`doPrepare` 在由 `effectiveBaseRef` 检出的新 worktree 上核验 `HEAD:<target_module>.jni` 存在、与磁盘字节一致且通过 `validateBlueprintFile`，保证基准分支已冻结提交。

---

## 做了什么

1. **第 0 步设计卡与核对补充全量落地（根本解决，零临时补丁）**：
   - **Schema 与静态校验（`types.ts`、`store.ts`、`orchestrator.ts`）**：新增 `BLUEPRINT_MODES`、`BlueprintMode`、`effectiveBlueprintMode(spec, task)`（单一真值源，零平行状态表）；`frozen` 模式下免填 `design_*` 且不预填 `design_cli`/`design_agent_id`/`design_timeout_sec`；`validateBatchDir` 对 `frozen` 任务强检 `<target_module>.jni` 存在、为常规文件且通过 `validateBlueprintFile`；`validateBatchWarnings` 隔离 `frozen` 与 `design` 告警口径；`orchestrator.ts validate` 输出显式标注 `workflow=std_factory，blueprint_mode=...`。
   - **状态机直通 `IMPLEMENTING` 与禁入 `DESIGNING`（`state_machine.ts`、`orchestrator.ts`）**：`doPrepare` 以原始字节读取 `<effectiveBaseRef>:<target_module>.jni`、过 `FC-1` 并与工作树磁盘字节比对一致后记录 `blueprint_commit = <baseSha>`、写 `jenny-std-frozen.json` 并直通 `IMPLEMENTING`；`stepTask` / `doStdDesigning` / `applyDecision` / `decideTask` / `orchestrator.ts` 后台预检全入口拦截进入 `DESIGNING`/`BLUEPRINT_REVIEW`；`normalizeOptionNextStage` 在 `frozen` 下将 `DESIGNING`/`BLUEPRINT_REVIEW` 收口为 `HOLD`；`REPORTED_ISSUE` 去除 `DESIGNING` 选项。
   - **`FC-3` / `FC-5` 零字节铁锁、`pre-commit` 与 `ACCEPTING` 收紧（`accept_rules.ts`、`preflight.ts`、`gates.ts`、`prompts.ts`、`state_machine.ts`）**：`checkStdFactoryTaskScope`（`blueprintMode: "frozen"`）作为唯一白名单真值源，严禁任何 `.jni`、`library/std/Tapestry.toml`、`library/std/**/CHECKLIST.md`；`checkStdFrozenChange` / `stdFrozenStagedViolations` 直接委托 `checkStdFactoryTaskScope` 并接入 `preflight.ts:hookPreCommit`；`doStdImplementing` 入口（防 SIGKILL 残留脱敏 `.jni`）与出口统一相对 `merge-base(effBase, HEAD)` 校验提交态 + 工作树脏改动 + 未追踪文件（兼容基准前进对齐合并其他模块 `.jni`）；`doAccepting` 拦截误填 `rework_target: "DESIGNING"` 转 `BLOCKED_HUMAN(SPEC_RULING)`；`promptStdAccepting` 告知验收线 `frozen` 规则。
   - **落盘代码卫生归一化（`compiler_loop.ts`、`context_packer.ts`）**：导出 `normalizeJnForDisk`（剥前导 UTF-8 BOM、CRLF/CR → LF、非空末尾单 `\n`）并在写 `<target_module>.jn` 与 `writeAttemptSnapshot` 前统一执行；`extractReplyFenceBlocks` 扩为 `/\r\n|\r|\n/` 兼容孤立 CR 回复。
   - **测试与台账**：新建 [`tools/tests/orch_std_frozen_jni_test.ts`](../../../tools/tests/orch_std_frozen_jni_test.ts)（22 条全场景单测，含 SIGKILL 脱敏残留、基准前进对齐合并后返工、空 `merge-base`、孤立 CR、真实 CLI 与真实钩子）。本单未点名任何台账编号或提案，**无需更新台账**。

2. **必做失败关闭防线逐号对照（提交态 `96c0c963`）**：

| 编号 | 落地 `文件:行号` | 验证用例 |
| :-: | :--- | :--- |
| **FC-F1** | `tools/orchestrator/types.ts:523-534, 610-615, 718-722, 795-797, 907-910` | `orch_std_frozen_jni_test.ts` 1.1–1.3 |
| **FC-F2** | `tools/orchestrator/store.ts:503-520` | `orch_std_frozen_jni_test.ts` 1.4, 6.1 |
| **FC-F3** | `tools/orchestrator/state_machine.ts:1248-1305` | `orch_std_frozen_jni_test.ts` 2.1, 2.2 |
| **FC-F4** | `tools/orchestrator/state_machine.ts:2696-2710, 2785-2788, 3329-3332, 3408-3434` + `tools/orchestrator.ts:261` | `orch_std_frozen_jni_test.ts` 2.3 |
| **FC-F5** | `tools/orchestrator/state_machine.ts:446-459, 493-498, 3076-3095` | `orch_std_frozen_jni_test.ts` 2.3, 2.4, 4.3 |
| **FC-F6** | `tools/orchestrator/state_machine.ts:2417-2435` + `tools/orchestrator/prompts.ts:38, 339-344` | `orch_std_frozen_jni_test.ts` 4.1, 4.2, 4.3 |
| **FC-F7** | `tools/orchestrator/state_machine.ts:2656-2694, 2962-3011, 3100-3114` | `orch_std_frozen_jni_test.ts` 3.2, 3.3, 3.4 |
| **FC-F8** | `tools/orchestrator/accept_rules.ts:387-446` | `orch_std_frozen_jni_test.ts` 3.1 |
| **FC-F9** | `tools/orchestrator/gates.ts:1674-1701, 1842-1853` | `orch_std_frozen_jni_test.ts` 3.4, 3.5 |
| **FC-F10** | `tools/orchestrator/accept_rules.ts:452-593` + `tools/preflight.ts:1126-1135` | `orch_std_frozen_jni_test.ts` 3.1, 6.2 + 真实 `git clone --shared` 实测 |
| **FC-F11** | `tools/orchestrator/compiler_loop.ts:181-186, 629` + `tools/orchestrator/context_packer.ts:675-676` | `orch_std_frozen_jni_test.ts` 5.1–5.3 |
| **FC-F12** | `tools/orchestrator/store.ts:582-600` | `orch_std_frozen_jni_test.ts` 1.5 |

## 提交

- `264391c2`：`[agy-code] docs(tasks): Std-Found-4 第 0 步设计卡——frozen_jni 模式触点扫描、12 条失败关闭防线与 impact-predict`
- `96c0c963`：`[agy-code] feat(orchestrator): Std-Found-4 新增 frozen_jni 仅盲写 .jn 模式、FC-3/FC-5 零字节铁锁与落盘卫生归一化——tools tsc 0 错误 / 18 套件全绿（frozen_jni 22/22）`
- 补全任务日志与交接汇总的 `docs(tasks)` 提交见 `git log --grep='^Task: T-20261209-std-found-4-frozen-jni-orch'`。

## 验证

以下全部为提交态 `96c0c963`（或同代码态）实测结果：

1. **主控统一自检（`node tools/orchestrator.ts verify` @ `96c0c963`，耗时 232.6s，已入账）**：
   - `preflight`：通过（跳过第 2 项三件套闭环留待 `PREFLIGHT` 核对）
   - `[PASS] 6 impact_scan`：0 预测外变化
   - `[SKIP] 8 patch_census`（改动未触及 `compiler/`）
   - `[SKIP] 9 formal_check`（未触及 `formal/`）
   - `regress`：**50/50**
   - `regress --catalog`：**一致**
2. **类型检查与全量 `tools/tests/*test.ts`（18/18 套件全绿）**：
   - `node compiler/node_modules/typescript/bin/tsc -p tools/tsconfig.json --noEmit`：退出码 `0`（0 错误）
   - `orch_std_frozen_jni_test.ts`：**22/22**（新增）
   - `orch_std_1_schema_test.ts`：**49/49**；`orch_std_2b_loop_test.ts`：**79/79**；`orchestrator_std_factory_test.ts`：**14/14**
   - `orchestrator_v1_test.ts`：**305/305**；`orchestrator_v1_1_test.ts`：**242/242**
   - `orch_verify_and_cache_test.ts`：**38/38**（`env -u JENNY_ORCH_VERIFY_URL -u JENNY_ORCH_VERIFY_TOKEN` 模拟编排会话外环境）
   - `preflight_hooks_tickets_test.ts`：**209/209**；`context_packer_test.ts`：**64/64**；`formal_check_test.ts`：**126/126**；`std_test_test.ts`：**26/26**；`regress_efficiency_test.ts`：**33/33**；`v0_2_friction_test.ts`：**27/27**；`orch_gc_fault_fuzz_test.ts`：**17/17**；`orch_regress_only_test.ts`：**16/16**；`tickets_parse_test.ts`：**17/17**；`ledger_seq_test.ts`：**14/14**；`corpus_bundle_test.ts`：**4/4**
3. **真实 CLI 与临时 `git clone --shared` 真实 `git commit` 钩子实测（提交态 `96c0c963`，测完已删临时目录）**：
   - 历史批次兼容：`node tools/orchestrator.ts validate B-20261208-orch-std-4-pilot` → 退出码 `0`，输出 `validate 通过：docs/orchestrator/batches/B-20261208-orch-std-4-pilot（workflow=std_factory，blueprint_mode=design）`；
   - `frozen` 正例：`node tools/orchestrator.ts validate B-20261209-tmp-ok` → 退出码 `0`，输出 `validate 通过：docs/orchestrator/batches/B-20261209-tmp-ok（workflow=std_factory，blueprint_mode=frozen）`；
   - `frozen` 缺 `.jni` 反例：`node tools/orchestrator.ts validate B-20261209-tmp-miss` → 退出码 `1`（报错 `frozen 模式下目标蓝图 library/std/no_such_mod/mod.jni 不存在`）；
   - `frozen` 空壳 `.jni` 反例：`node tools/orchestrator.ts validate B-20261209-tmp-shell` → 退出码 `1`（报错 `未通过 FC-1 校验（蓝图缺少非空 jenny_test 验收测试段（FC-1））`）；
   - 临时 `git clone --shared` 非 `-acc` 分支（`orch/T-20261209-real-hook`）启用 `core.hooksPath=tools/githooks` + 写入 `jenny-std-frozen.json`（测试手动提交路径；编排器内部 `commitPaths` 使用 `--no-verify`）：
     - 暂存篡改 `library/std/cmp/mod.jni` → 真实 `git commit` 退出码 `1`（`[pre-commit] 拒绝提交：frozen 蓝图只读模式写入越界`）；
     - 暂存篡改 `library/std/Tapestry.toml` → 真实 `git commit` 退出码 `1`（`[pre-commit] 拒绝提交：frozen 蓝图只读模式写入越界`）；
     - 仅暂存修改 `library/std/cmp/mod.jn` → 真实 `git commit` 退出码 `0`（提交成功）。
4. **撤回变异自证（`/tmp` `git archive 96c0c963` 导出副本，5/5 刀全部击杀，测完已删）**：
   - 刀 1（撤回 `state_machine.ts:doPrepare` 中 `frozen` 直通 `IMPLEMENTING` 分支）→ `orch_std_frozen_jni_test.ts` 退出码 `1`（17 通过，5 失败：2.1/3.2/3.3/3.4/4.2 变红）；
   - 刀 2（撤回 `accept_rules.ts:checkStdFactoryTaskScope` 中 `frozen` 禁改 `.jni` 检查）→ 退出码 `1`（19 通过，3 失败：3.1/3.4/6.2 变红）；
   - 刀 3（撤回 `state_machine.ts:doAccepting` 中 `frozen` 拦截 `rework_target: "DESIGNING"`）→ 退出码 `1`（21 通过，1 失败：4.2 变红）；
   - 刀 4（可选加强：撤回 `compiler_loop.ts:normalizeJnForDisk` 调用）→ 退出码 `1`（21 通过，1 失败：5.3 变红）；
   - 刀 5（可选加强：撤回 `store.ts:validateBatchDir` 的 `frozen` `.jni` 存在性与 `FC-1` 检查）→ 退出码 `1`（20 通过，2 失败：1.4/6.1 变红）。
5. **文档链接审计**：`node compiler/tools/docs_audit.ts` → 失效链接 `0` 个（提交后复跑确认）。

## 返工第 1 轮修复记录（2026-12-10，针对首轮验收发现 F1/F2/F3）

### 返工修复表（实施 SOP §4 / §4.1）

| 发现 | 根因类 | 同类路径全集 | 修法 | 修法性质 | 新增用例与关闭结论 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **F1**（`frozen` 误拦 `docs/tests/**/*.jni` 验收探针致返工轮卡死）+ **F2**（`findFrozenBlueprintViolations` 另立平行规则表 `FROZEN_NESTED_CHECKLIST_RE`） | 禁改路径判定散落两处且 `.jni` 禁令未豁免 `docs/tests/**` 验收产物 | 全部 6 处消费入口：① `accept_rules.ts:checkStdFactoryTaskScope`；② `accept_rules.ts:checkStdFrozenChange` / `stdFrozenStagedViolations` / `preflight.ts:hookPreCommit`；③ `state_machine.ts:doStdImplementing` 入口 `FC-3`；④ `state_machine.ts:doStdImplementing` 出口 `FC-3`；⑤ `gates.ts:runStdPreflightGate`；⑥ `gates.ts:computeStdAcceptanceFacts` | 在 `tools/orchestrator/accept_rules.ts:387` 导出唯一真值谓词 `frozenBlueprintForbiddenReason(path)`：先拦 `..` / 绝对路径，再对 `docs/tests/**` 豁免，其余任意位置 `.jni`（`/\.jni$/i`）、`library/std/Tapestry.toml`、`library/std/CHECKLIST.md` 与 `STD_NESTED_CHECKLIST_RE` 一律拦截；`checkStdFactoryTaskScope` 与 `state_machine.ts:findFrozenBlueprintViolations` 共用该谓词并删除重复 `FROZEN_NESTED_CHECKLIST_RE` | **根本**（唯一真值谓词 `accept_rules.ts:387`，6 处消费路径一次收口，平行规则表净减 1） | `orch_std_frozen_jni_test.ts` 用例 `3.1`、`3.6`、`6.2` + 验收探针 `H01`、`H02`；**关闭** |
| **F3**（M3 撤回 `runStdPreflightGate` 脏/未追踪合并后实施方单测未变红；M4 入口字节比对未区分标题） | 门禁测试锁缺口 | `gates.ts:runStdPreflightGate`（frozen 工作树脏改动/未追踪合并）、`state_machine.ts:doStdImplementing`（入口目标 `.jni` 字节比对） | 在 `orch_std_frozen_jni_test.ts` 新增用例 `3.7`（嵌套未追踪 `.jni` + 已暂存未提交 `Tapestry.toml` 锁 M3），收紧用例 `3.2` 断言精确标题 `FC-3 入口硬拦截：目标蓝图与基准字节不一致`（锁 M4） | **根本**（补齐直接针对门禁分支的自动化回归锁） | `orch_std_frozen_jni_test.ts` 用例 `3.7`、`3.2` + 撤回变异 `M3`/`M4` 全杀；**关闭** |

### 返工提交

- `0de51098`：`[agy-code] feat(orchestrator): Std-Found-4 返工修复 F1/F2/F3——导出 frozenBlueprintForbiddenReason 单一真值谓词豁免 docs/tests 探针 .jni 并补齐 M3/M4 测试锁（H01-H06 6/6 · frozen_jni 24/24）`
- 本轮 `docs(tasks)` 闭环提交见 `git log --grep='^Task: T-20261209-std-found-4-frozen-jni-orch'`。

### 返工验证（提交态 `0de51098` 实测）

1. **主控统一自检（`node tools/orchestrator.ts verify` @ `0de51098`，耗时 336.4s，已入账）**：
   - `preflight`：通过（跳过第 2 项三件套闭环留待 `PREFLIGHT` 核对）
   - `[PASS] 6 impact_scan`：0 预测外变化；`[SKIP] 8 patch_census`；`[SKIP] 9 formal_check`
   - `regress`：**50/50**；`regress --catalog`：**一致**
2. **留出探针、工具单测与类型检查**：
   - `node docs/tests/2026-12-09_std_found_4_frozen_jni_orch_acceptance_probes/frozen_holdout_probes.ts`：**H01–H06 6/6 通过**（`H02` 实测 `state=MERGED acceptRound=2`）；
   - `node tools/tests/orch_std_frozen_jni_test.ts`：**24/24 通过**（新增 `3.6` 返工探针端到端、`3.7` 锁 M3、`3.1`/`6.2` 豁免 `docs/tests/**/*.jni`、`3.2` 锁 M4）；
   - `node compiler/node_modules/typescript/bin/tsc -p tools/tsconfig.json --noEmit`：**0 错误**；
   - 相关编排器回归套件全绿：`orch_std_1_schema_test.ts` **49/49**、`orch_std_2b_loop_test.ts` **79/79**、`orchestrator_std_factory_test.ts` **14/14**、`orchestrator_v1_1_test.ts` **242/242**、`v0_2_friction_test.ts` **27/27**。
3. **撤回变异自证与真实克隆钩子复测（`/tmp` `git archive 0de51098` 副本与 `git clone --shared`，测完已删）**：
   - 刀 `M3_pf_dirty`（撤回 `gates.ts:runStdPreflightGate` frozen 脏/未追踪合并）→ `orch_std_frozen_jni_test.ts` 退出码 `1`（23 通过，1 失败：`3.7` 变红）；
   - 刀 `M4_entry_bytes`（撤回 `state_machine.ts:doStdImplementing` 入口目标 `.jni` 字节比对）→ 退出码 `1`（23 通过，1 失败：`3.2` 变红）；
   - 刀 `F1_docs_tests_exempt`（撤回 `accept_rules.ts:frozenBlueprintForbiddenReason` 对 `docs/tests/` 的豁免）→ 退出码 `1`（21 通过，3 失败：`3.1`/`3.6`/`6.2` 变红）；
   - 临时 `git clone --shared` 启用 `core.hooksPath=tools/githooks` + `jenny-std-frozen.json`：暂存 `docs/tests/2026-12-10_tmp_probes/holdout.jni` → 真实 `git commit` 退出码 `0`（放行）；暂存 `library/std/cmp/mod.jni` → 真实 `git commit` 退出码 `1`（`[pre-commit] 拒绝提交：frozen 蓝图只读模式写入越界`）。
4. **文档链接审计**：`node compiler/tools/docs_audit.ts` → 失效链接 `0` 个；无需更新台账。

## 没做 / 交接

- **提交号**：首轮实现 `96c0c963`，返工实现 `0de51098`（设计卡 `264391c2`，返工文档收口见后续 `docs(tasks)` 提交）。
- **声称关闭的发现项**：F1（关闭）、F2（关闭）、F3（关闭，含 M3 与 M4 测试锁）。
- **G2 / G4 实测**：返工前 G2 跑红（`frozen_holdout_probes.ts` 4/6、`H01`/`H02` 失败，`orch_std_frozen_jni_test.ts` 缺 `frozenBlueprintForbiddenReason`）；G4 提交态 `0de51098` 实测 `verify` 全绿（`regress 50/50`、`--catalog` 一致）、`H01–H06` **6/6**、`orch_std_frozen_jni_test.ts` **24/24**、`M3`/`M4`/`F1` 撤回变异 **3/3** 全杀、真实克隆钩子放行 `docs/tests/**/*.jni` 且仍拦截 `library/std/cmp/mod.jni`。
- **修法性质汇总**：全部为**根本解决**（单一真值谓词 `frozenBlueprintForbiddenReason`，消除 `FROZEN_NESTED_CHECKLIST_RE` 平行表），补丁 0 项、临时措施 0 项。
- **已知未做**：无。状态：**🔎 自检通过，待独立验收**（下一步交 `claude-acceptance` 返工复核）。

## 需留意事项（告知）

- **触点纠偏**：交接单第 2、3 条与必读清单提及 `tools/orchestrator/daemon.ts` 承担状态流转与拦截，实查该文件仅负责后台心跳与看门狗，真实状态机触点在 `tools/orchestrator/state_machine.ts`；同时落实交接单要求的 `pre-commit` 拦截与 `validate` 模式展示轻改了 `tools/preflight.ts`（`hookPreCommit`）与 `tools/orchestrator.ts`（`validate` 输出与 `decide` 后台预检），均位于 `tools/` 内且与并行批 `B-20261209-ref-wave0` 零文件冲突。
- **连带修复项**：① `tools/orchestrator/gates.ts` 的 `runStdPreflightGate` 与 `computeStdAcceptanceFacts` 在 `merge-base` 返回空串时改为失败关闭报 `FC-5` 违规（不再静默置空改动集）；② `tools/orchestrator/context_packer.ts` 的 `extractReplyFenceBlocks` 扩充切行正则支持孤立 `\r` 换行，与 `normalizeJnForDisk` 闭环。
- **`orch_verify_and_cache_test.ts` 环境提示**：该套件第 5 组校验“编排会话外调用 `orchestrator.ts verify`”，在编排器 `IMPLEMENTING` 子会话内因已注入 `JENNY_ORCH_VERIFY_URL` 须以 `env -u JENNY_ORCH_VERIFY_URL -u JENNY_ORCH_VERIFY_TOKEN` 运行（验证 38/38 通过）。

## 流程摩擦

- （第 0 步已上报，编码阶段无新增流程摩擦）交接单模板/起草口径摩擦：`docs/handoff/T-20261209-std-found-4-frozen-jni-orch.md` 第 2、3 条与必读清单引用 `tools/orchestrator/daemon.ts` 承担状态流转与拦截，实际该文件仅管后台心跳与看门狗，真实触点为 `tools/orchestrator/state_machine.ts` 与 `tools/preflight.ts`（已在第 0 步核对确认放行）。
