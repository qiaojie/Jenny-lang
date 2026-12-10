# T-20261127-orch-fuzz-baseline-replay：主控 fuzz 缺陷先在基线上自动重放，基线既有缺陷不再触发返工（A-gate）

- **来自 / 交给：** claude-code（起草，用户 2026-11-27 拍板 `A-split`）→ 实施方待用户指派（建议 `claude-code`）→ `claude-acceptance`（独立验收）
- **执行模式：** 手动单，**不走编排**。本单改的就是编排器的验收阶段，用编排器跑自己风险太大。
- **所属计划：** [Wave 1 尾部复盘与系统性加固方案](../plan/archive/2026-11-27_wave1_tail_hardening_plan.md) §2 切片 A 的子切片 **A-gate**（取代原“回退 `reworkCount`”方案，见计划附录 A.2.1、附录 B）。
- **前置：** [`T-20261127-orch-prompt-friction`](./T-20261127-orch-prompt-friction.md)（A-fast）已合入 `develop`（两单都动 `prompts.ts`）。
- **分支和起点：** A-fast 合入后，从最新 `develop` 建 `T-20261127-orch-fuzz-baseline-replay`。
- **工作位置：** 独立 worktree `/home/ubuntu/workspace/.worktrees/jenny/T-20261127-orch-fuzz-baseline-replay`，不碰主工作区。
- **合入时机：** 合入 `develop` 时不能有批次停在 `ACCEPTING`。合入后用 `watch` 或重新 `run` 让后台进程加载新代码，并在任务日志写明合入时各批次所处阶段。**B2a 批次 `B-20261127-jrt-strict` 必须在本单合入、编排器重启之后才能开跑。**
- **结构设计卡：** 需要，写在任务日志开头，先交用户过目再编码。不是编译器改动，但改了验收阶段的分流逻辑。
- **落地的提案：** 无。

## 背景

现行 `doAccepting()`（[`tools/orchestrator/state_machine.ts`](../../tools/orchestrator/state_machine.ts)）在主控新种子 fuzz 报健全性缺陷、且返工未达自动额度时，直接 `handleRework()` 退回 `IMPLEMENTING`；第 2 轮起改走 `SOUNDNESS_REDLINE` 熔断。整个过程**不对照基线**。

`B-20261126-wave1-tail` 两次因此白跑整轮实施：

- `P-29` 撞出基线既有 `D296`；
- `G-41` 撞出基线既有 `D304` / `D305`（[决策单 Q2](../orchestrator/batches/B-20261126-wave1-tail/decisions/T-20261126-g41-literal-natural-type_Q2.md)）。实施方零代码改动，仍占了一轮返工额度，后续提前触顶。

其实 `computeAcceptanceFacts()`（[`tools/orchestrator/gates.ts`](../../tools/orchestrator/gates.ts)）已经导出 merge-base 基线副本 `baseDir`，验收提示词也已有“基线既有缺陷不计入 `soundness_defects`”的口径，缺口只在主控 fuzz 这条自动路径上。

**注意：不能“用同一种子在基线上重跑 fuzz”。** 种子池随本单新增语料变化，同一种子在两边抽到的变异体不同（Q2 决策单第 2 节已实测说明）。必须重放**缺陷程序本身**。

## 要做什么

1. **产出可重放的缺陷程序**：主控 fuzz 调用加 `--out <临时目录>`。[`compiler/tools/fuzz.ts`](../../compiler/tools/fuzz.ts) 已支持，会写出 `defect_<n>.jn` / `type_defect_<n>.jn`，为全部缺陷的最小化程序，不受 `--show 3` 限制。
2. **在基线与待验两侧重放判定**：对每个缺陷程序，分别在 `baseDir` 与待验导出副本上，用**该树自己的**检查器与参考执行判定。判定口径与 fuzz 一致：检查器接受，且参考执行出现违例 / 泄漏（内存）或 `illtyped`（类型），算“复现”。
   - 实现方式在设计卡里选定，建议：写一个小重放脚本，按目标树路径动态加载其 `compiler/src/backend/js/corpus.ts`（`checkerVerdict` / `unitOutcome` 等）与 `run.ts`，对两棵树各跑一次；
   - 两棵树的接口可能不同，加载失败、判定抛异常或超时，一律按“无法确认是基线既有”处理（失败关闭）；
   - 待验侧必须先确认复现，待验侧不复现的标“不稳定”，同样按失败关闭处理。
3. **分流**（在决定 `handleRework()` / `SOUNDNESS_REDLINE` 之前做，第 1 轮与后续轮都适用）：
   - **全部缺陷两侧都复现（基线既有）**：不调用 `handleRework()`、不进 `IMPLEMENTING`、不自增 `reworkCount`；把逐条重放证据（缺陷程序、两侧结论）写进 facts 与给验收线的事实块，继续进入验收线正式验收。验收线按现行口径处理：
     - 先查台账是否已登记同一缺陷（如 `D304` 仍开放时再撞到），已登记的只在报告引用，不重复登记；
     - 未登记的用 `ledger_seq.ts alloc` 领号登记；
     - 无法判断是否与本单同根因的，发轻量 `NEED_HUMAN`。
   - **至少一个缺陷只在待验侧复现（本单新引入）**：保持现行行为（第 1 轮 `handleRework()`，之后 `SOUNDNESS_REDLINE`），正常计入 `reworkCount`。返工说明里标出哪些是基线既有、无需本单处理。
   - **重放失败或不稳定**：按“本单新引入”处理，事实块写明原因。
4. **计数严格保真（铁律 7）**：`reworkCount` 永不事后减回。需要观测基线分流次数的，单设只增字段（如 `baselineTriageRounds`），在 `plan.md` 流水 / 状态里如实显示，与 `reworkCount` 解耦；不参与 `decideAutoRework()` 额度计算。
5. **同步文档**：[`docs/design/tools/agent_orchestrator_design.md`](../design/tools/agent_orchestrator_design.md) §4.2 状态机与流转规则（及修改日志）；[`docs/rules/acceptance_sop.md`](../rules/acceptance_sop.md) 中主控实测事实一节，如有对应描述则同步；验收提示词里关于基线既有缺陷的说明，与新的事实块字段对齐。

## 不做什么

- 不回退、不重算 `reworkCount`；不改 `max_auto_rework` / `max_rework_rounds` 的含义。
- 编排器不自动写台账，台账仍由验收线按 `ledger_seq.ts` 领号登记。
- 不改 fuzz 的判定口径与变异算子，不改 `compiler/` 的语义代码。如确需给 `compiler/tools/fuzz.ts` 加只读辅助选项，在设计卡里说明，并按 `compiler/` 改动跑 `regress`。
- 不改 `impact_scan`、`patch_census`、`regress` 的门禁口径。

## 需要停下来问

- 两侧判定口径无法与 fuzz 的 `unitOutcome` 对齐（例如需要改 fuzz 判定本身）；
- 分流后需要新增编排状态或改状态迁移表（本单预期只在 `ACCEPTING` 内部分支，不新增状态）；
- 发现现有单测依赖“基线缺陷也返工”的旧行为，改动面超出本单。

## 完成标准

1. `node compiler/node_modules/typescript/bin/tsc -p tools/tsconfig.json --noEmit` 0 错误。
2. 先红后绿单测（`tools/tests/orchestrator_v1_test.ts` / `orchestrator_v1_1_test.ts`），用桩 runner 覆盖：
   - 全部缺陷基线复现：不返工、`reworkCount` 不变、进入验收线、事实块含重放证据；
   - 全部缺陷为新引入：第 1 轮返工、`reworkCount` +1；
   - 混合：返工，说明中区分两类；
   - 基线侧重放失败 / 超时：按新引入处理并写明原因；
   - 待验侧不复现（不稳定）：按新引入处理；
   - 第 2 轮起的 `SOUNDNESS_REDLINE` 路径同样先分流；
   - `reworkCount` 在任何分支都不减少。
   
   两个测试文件全绿。
3. **真实重放演示**：用仍开放的 `D304` / `D305` 探针（[`H08_d304_arena_guard_rebind.jn`](../tests/2026-11-27_g41_literal_natural_type_acceptance_probes/H08_d304_arena_guard_rebind.jn)、[`H09_d305_fnvalue_call_arity.jn`](../tests/2026-11-27_g41_literal_natural_type_acceptance_probes/H09_d305_fnvalue_call_arity.jn)）作缺陷程序，对两棵真实导出树跑重放脚本，应判为“基线既有”。若 B1 已先合入修掉它们，改用 B1 合入前的提交作两侧基准，结论写进日志。
4. **真实入口**：`node tools/orchestrator.ts status`、`node tools/orchestrator.ts validate B-20261127-jrt-strict` 正常退出、不挂起；提交时钩子真实触发并通过。
5. `node compiler/tools/docs_audit.ts` 失效链接 0。
6. 任务日志 `docs/log/tasks/T-20261127-orch-fuzz-baseline-replay.md`（开头为设计卡），含“## 需留意事项（告知）”与“## 流程摩擦”；本文末追加“## 完成情况汇总”（`🔎 自检通过，待独立验收`）。

## 完成后

1. 提交到 `T-20261127-orch-fuzz-baseline-replay` 分支（带 `Agent:`、`Task:`、`Co-Authored-By`），不推送。
2. 告诉用户结果；交 `claude-acceptance` 独立验收。通过后由用户在无批次处于 `ACCEPTING` 时合入 `develop` 并重启编排器，之后才能开 B2a 批次 `B-20261127-jrt-strict`。

## 完成情况汇总

- **状态：** 🔎 自检通过，待独立验收（`claude-code`，2026-11-27；用户要求按编排流程做完：设计卡经只读子代理第 0 步核对 PASS_WITH_NOTES，10 条补充全部采纳）
- **分支：** `T-20261127-orch-fuzz-baseline-replay`（基于 `develop` @ `ea969db0`），未推送
- **做了什么：** 主控 fuzz 带 `--out` 写出缺陷清单 `defects.json`（`fuzz.ts` 只读辅助输出）；新增随编排器走的重放脚本 `tools/orchestrator/fuzz_replay.ts`，在待验与 merge-base 基线两棵树上各用该树自己的检查器与参考执行逐条重放（口径同 fuzz `evaluate()`）；`doAccepting` 在返工 / `SOUNDNESS_REDLINE` 判定之前分流——全部基线既有则不返工、不动 `reworkCount`、只增 `baselineTriageRounds` 并把逐条证据交验收线，其余（含重放失败、不稳定、类不一致、清单缺失）失败关闭照旧。不新增状态、不改迁移表。
- **实测：** tools tsc 0 错误；v1 单测 212/212（新增 25 条，旧代码加垫片 21 FAIL）；v1.1 单测 163/163；`regress` 41/41；`docs_audit` 失效链接 0；`status` / `validate B-20261127-jrt-strict` 退出码 0。真实演示：D304 / D305 探针两侧都复现 → 基线既有；人为放行 E0201 的待验副本真跑 fuzz 报 9 条 → 全部本单新引入。
- **详情：** [任务日志](../log/tasks/T-20261127-orch-fuzz-baseline-replay.md)（设计卡、第 0 步核对落实表、需留意事项、流程摩擦）
- **合入提醒：** 合入时不能有批次停在 `ACCEPTING`（自检时无批次在跑）；合入后重启编排器，B2a `B-20261127-jrt-strict` 之后才能开跑。

## 验收结论

- **结论：** 已验收
- **验收线：** `claude-acceptance`，2026-11-27，验收对象 `aabc4deb`；报告 [`2026-11-27_orch_fuzz_baseline_replay_acceptance.md`](../tests/2026-11-27_orch_fuzz_baseline_replay_acceptance.md)
- **实测（验收线自跑）：** tools tsc 0 错误；v1 单测 212/212、v1.1 单测 163/163；`git archive aabc4deb` 副本 `regress` 41/41；`patch_census` 增减 0；`docs_audit` 失效链接 0；`status` / `validate B-20261127-jrt-strict` 退出码 0；钩子经 `-c core.hooksPath=tools/githooks` 真实触发通过。
- **撤回变异：** 8 刀，交办的四刀（去分流分支 / 不比 `cls` / 去条数核对 / 去 R5b 项）及 `every→some`、`rejected` 判定、`baseDir` 守卫共 7 刀精准变红；“去掉不稳定判定”1 刀仍全绿，经分析结局等价（仍失败关闭、仍返工），只丢标签。
- **判定口径：** `fuzz_replay.ts` 与 `fuzz.ts evaluate()` 逐项一致（skip 类情形偏保守地失败关闭）；同树重放真实 fuzz 清单 18/18 复现。失败关闭完整；`reworkCount` 无任何减回路径；未新增状态、未改迁移表。
- **真实演示：** H08（D304）/ H09（D305）在 `ea969db0` 与 `aabc4deb` 导出上判 `all_baseline`；另做 4 个反例（干净程序 → 不稳定；旧树缺 `isBad` → 重放失败；放行 E0201 → 新引入；放行一切后 fuzz 18 条 → 全部新引入），均失败关闭。
- **修法性质：** C1～C6 均为根本，C7 文档同步；无补丁、无临时措施。
- **遗留（不阻塞）：** F1——用例 (e) 的 `includes("不稳定")` 被计数行“不稳定 0”恒满足，未锁住“不稳定”标签；建议后续编排器单改为断言“不稳定（待验侧不复现） 1 个”或分流条目 `cls === "unstable"`。
- **合入提醒：** 合入时不能有批次停在 `ACCEPTING`；合入后重启编排器，B2a `B-20261127-jrt-strict` 之后才能开跑。
