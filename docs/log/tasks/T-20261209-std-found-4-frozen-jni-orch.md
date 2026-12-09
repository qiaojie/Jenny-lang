# T-20261209-std-found-4-frozen-jni-orch：`Std-Found-4` 编排器 `frozen_jni` 仅盲写 `.jn` 模式与落盘卫生归一化

- **Agent：** agy-code
- **状态：** 🚧 进行中（第 0 步设计卡已落盘，待 `claude-acceptance` 第 0 步核对）
- **来源：** [交接单](../../handoff/T-20261209-std-found-4-frozen-jni-orch.md)、[标准库前置地基清障与正式版建设执行计划](../../plan/2026-12-08_std_foundation_remediation_plan.md) §1.2 / §3.5、[Orch-Std-4 试水复盘报告](../../tests/2026-12-08_std_pilot_problem_and_production_gap_analysis.md)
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

- 完成第 0 步全量触点扫描（`tools/orchestrator/`、`tools/preflight.ts`、`tools/orchestrator.ts`、`tools/githooks/`、`tools/tests/`），实测基线 `validate B-20261208-orch-std-4-pilot` 与 `tsc -p tools/tsconfig.json --noEmit` 均退出码 `0`。
- 落盘结构设计卡、触点矩阵、12 条必做失败关闭防线（`FC-F1`～`FC-F12`）、测试与真实入口方案、3 刀撤回变异计划及 `impact-predict`。

## 提交

- 待第 0 步设计卡提交后见 `git log --grep='^Task: T-20261209-std-found-4-frozen-jni-orch'`。

## 验证

- 基线实测（`HEAD` = `d49f9235`）：
  - `node tools/orchestrator.ts validate B-20261208-orch-std-4-pilot` → 退出码 `0`（通过，2 条既有同族非阻断预警）；
  - `node compiler/node_modules/typescript/bin/tsc -p tools/tsconfig.json --noEmit` → 退出码 `0`。

## 没做 / 交接

- 第 0 步未写实现代码，等待 `claude-acceptance` 完成第 0 步核对并确认上述 3 项工程口径后进入编码实施。

## 需留意事项（告知）

- **触点纠偏**：交接单第 2、3 条与必读清单提及 `tools/orchestrator/daemon.ts` 承担状态流转与拦截，实查该文件仅负责后台心跳与看门狗，真实状态机触点在 `tools/orchestrator/state_machine.ts`；同时落实交接单要求的 `pre-commit` 拦截与 `validate` 模式展示需轻改 `tools/preflight.ts`（约 10 行）与 `tools/orchestrator.ts`（约 6 行），均位于 `tools/` 内且与并行批 `B-20261209-ref-wave0` 零文件冲突。
- **同源防线收口**：扫描发现 `tools/orchestrator/gates.ts` 的 `runStdPreflightGate` 与 `computeStdAcceptanceFacts` 在 `merge-base` 返回空串时将改动集静默置空（潜在跳过 `FC-5`），本单将同触点改为失败关闭报错（见 `FC-F9`）。

## 流程摩擦

- 交接单模板/起草口径摩擦：`docs/handoff/T-20261209-std-found-4-frozen-jni-orch.md` 第 2、3 条与必读清单引用 `tools/orchestrator/daemon.ts` 承担状态流转与拦截，但该文件实际仅管后台心跳与看门狗，真实触点为 `tools/orchestrator/state_machine.ts` 与 `tools/preflight.ts`（未按 `docs/rules/agent_collaboration.md` §4 自查第 10 条核对文件职责）；已在设计卡触点矩阵与请验收线确认项中纠偏处理。
