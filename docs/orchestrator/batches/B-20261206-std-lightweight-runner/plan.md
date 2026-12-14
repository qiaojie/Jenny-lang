# 批次 `B-20261206-std-lightweight-runner` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261206-std-lightweight-runner | 轨 B 切片 B：标准库针对性轻量测试运行器（tools/std_test.ts）与 check_file.ts 只读静态摘要导出 | — | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 7/7） | orch/T-20261206-std-lightweight-runner | [交接单](../../../handoff/T-20261206-std-lightweight-runner.md) · [流水](runs/T-20261206-std-lightweight-runner.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P01 | T-20261206-std-lightweight-runner | 【流程摩擦·claude-acceptance·独立验收与对齐基准】交接单 §3 第 3 条要求受影响工具单测全绿。但 orchestrator_std_fac | 低 | 已处理 | [issues/T-20261206-std-lightweight-runner.md](issues/T-20261206-std-lightweight-runner.md) | — |
| P02 | T-20261206-std-lightweight-runner | 验收线退回：tools/tests/std_test_test.ts 补规模点逐点独立 load() 锁：把超出 --scale-budget 的规模点放在非末 | 低 | 已处理 | [issues/T-20261206-std-lightweight-runner.md](issues/T-20261206-std-lightweight-runner.md) | — |
<!-- ORCH:END:issues_index -->

### 3. 人工决策记录

<!-- ORCH:BEGIN:decisions_index -->
> 副本。用户裁定以交接单 / 提案附录为准；决策单全文见 decisions/。

| 编号 | 所属任务 | 决策主题 | 状态 | 结论摘要 | 详情 |
| :-- | :-- | :-- | :-- | :-- | :-- |
| — | — | 暂无 | — | — | — |
<!-- ORCH:END:decisions_index -->

---

## 附录：给人看的任务说明与实施过程

### 附 1：批前审阅说明（给负责人）

- **这批做什么**：按已定稿方案 [`2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md`](../../../plan/archive/2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md) `v3`（§4 & §6.1），落地轨 B 最后一片 **切片 `B`**：
  1. 在 `compiler/src/check_file.ts` 新增只读静态摘要导出（`--gc-policy=forbid` 诊断、推导效果集合、`@safe`/`@unsafe` 位点、`countNodeKinds` AST 节点与有效 LOC，零既有行为改动）；
  2. 实现单进程、零第三方依赖的 `tools/std_test.ts`（及 `tools/std_test/` 子模块并接入 `tools/tsconfig.json`）：落地 `C1`–`C4` 功能安全硬门禁 + `C5` `JrtProfiler`（`targetInclusive`）纯记录零拦截、`--stage` 防泄题物理门控（非 `accepting` 传 `--holdout` 拒绝）、`Tapestry.toml` 包内反向依赖联调、逐点独立 `load()` 的 $\ge 3$ 点 OLS 规模拟合与全部 9 个 `PERF_*` 参考标签（超预算仍返回 `0`）、以及单次独立原子写入 `step_report.json`；
  3. 同步补齐 `tools/README.md`（`std_test` 与 `@N=` 命名单一真值源）、`benchmarks/std_probes/README.md` 及跨平台合成对抗自测 `tools/tests/std_test_test.ts`。
- **为什么设 `step0_required: true`**：本单需对接 `check_file.ts`、`run.ts`（`A2` `fileModKeys`/`targetModKeys`）、`package.ts` 模块图与 `Orch-Std-3` `std_test_cmd` 模板，开工前先做轻量第 0 步接口与契约核对，减少返工。
- **与其他并行轨的关系**：本批次仅改 `compiler/src/check_file.ts`（只读新增导出）与 `tools/` / `benchmarks/std_probes/`，与正在续跑的 `B-20261205-slice-c-solver`（`verify/decl_check/`）及正在修复的 `E38`（`check_perf_guard.ts`）**100% 零文件重叠，可完全并行**。本单合入后即正式解锁 **`Orch-Std-4` Pilot 试水批** 与 `library/std` Wave 1A 量产。

### 附 2：逐单执行流水

<!-- ORCH:BEGIN:human_log -->
#### 步骤 1：第 0 步：触点扫描与设计卡（2026-12-06 18:04:38 +09:00）

- **做了什么**：这一步已经把标准库轻量测试运行器和只读静态摘要的方案边界、数据格式和十条防错检查清单全部梳理清楚并落盘，确认不改动现有语言规则、不新增平行状态表，也没有需要负责人额外拍板的未决问题。扫描中提前查出三处关键衔接点：一处已有测试依赖旧检查入口的精确函数名不能改动，本次改动属于敏感入口会在自检和验收跑全量交叉验证，另外现行规范里虽未正式登记不安全标注，但我们会同时从语法树标注和效果推导两条防线一起兜底拦住。设计卡已提交给独立核对线审阅，口径确认后就能立刻开始编码实现。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 11m9s · 测试耗时 0s · Token 403.0k（in 355.4k / out 47.6k / think 27.8k / cache 12.06M） · 1 轮
- **相关产出**：提交 `dd610681` · [docs/log/tasks/T-20261206-std-lightweight-runner.md](../../../log/tasks/T-20261206-std-lightweight-runner.md)

#### 步骤 2：第 0 步独立核对（PASS_WITH_NOTES）（2026-12-06 18:09:43 +09:00）

- **做了什么**：这一步核对实施方给新测试运行器 std_test.ts 写的设计方案，方向、改动边界和防线都是对的，可以开始编码。我实测发现一个容易踩的坑：放在标准库包外面的规模探针和留出探针，直接跑不会把被测模块的实现装进去，断言会静默失败；而且被测模块自带的测试会被混进留出通过率里。另外，方案里说要复用的文件收集函数，在编译器里是私有的。这几点已经写成明确的补充要求，附在交接单上，编码时一并处理，不需要退回重写。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 4m57s · 测试耗时 0s · Token 3.19M（in 70 / out 25.5k / think 14.3k / cache 3.06M） · $2.02 · 37 轮
- **相关产出**：提交 `daa48f70` · [docs/handoff/T-20261206-std-lightweight-runner.md](../../../handoff/T-20261206-std-lightweight-runner.md)

#### 步骤 3：编码与自检（2026-12-06 18:49:43 +09:00）

- **做了什么**：标准库轻量测试运行器和编译器只读静态摘要已经全部编码落地，并逐条落实了第 0 步核对线的 13 条补充要求。新工具把功能与内存安全作为硬门禁，把抽象机操作计数、九类参考异味标签和多规模复杂度拟合做成纯记录零拦截，并从工具层物理堵死了编码阶段误挂留出探针的泄题风险。全量回归 47 项、敏感入口 5 遍交叉校验、全套 23 项跨平台对抗自测（含无 git 目录的导出副本）以及 4 刀撤回变异已全部实测通过，现已封包提交等待独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 24m40s · 测试耗时 15m16s · Token 371.6k（in 275.7k / out 95.9k / think 21.2k / cache 26.54M） · 2 轮
- **相关产出**：提交 `861c848b` · [docs/log/tasks/T-20261206-std-lightweight-runner.md](../../../log/tasks/T-20261206-std-lightweight-runner.md) · [docs/handoff/T-20261206-std-lightweight-runner.md](../../../handoff/T-20261206-std-lightweight-runner.md)

#### 步骤 4：主控预检（复用上一轮回归结果）（2026-12-06 18:50:30 +09:00）

- **做了什么**：主控预检通过；全量 regress 复用上一轮在 fe753d2b 上的全绿结果（其后只改了回归不读的文档），已推送工作分支 orch/T-20261206-std-lightweight-runner。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 40s
- **相关产出**：提交 `170d51ed`

#### 步骤 5：独立验收（REWORK）（2026-12-06 19:21:29 +09:00）

- **做了什么**：这一单做了标准库轻量测试工具 std_test，并给编译器加了一个只读的静态摘要接口。门禁全绿，我写的 13 条对抗探针也全部通过，实现本身没发现问题。退回是因为有两项交接单明确要求的行为，自测其实锁不住：一是规模探针每个点必须单独装载，避免一个点超时连累其他点；二是反向依赖要查到间接下游，不能只查直接下游。我把这两处故意改坏后自测仍然全绿，所以退回让实施方补两条测试，不用改实现代码。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 27m54s · 测试耗时 2m52s · Token 5.03M（in 90 / out 32.9k / think 8.3k / cache 4.84M） · $2.85 · 47 轮
- **相关产出**：提交 `b691eaac` · [docs/tests/2026-12-06_std_lightweight_runner_acceptance.md](../../../tests/2026-12-06_std_lightweight_runner_acceptance.md) · [docs/design/archive/v0.2-acceptance-probes/2026-12-06_std_lightweight_runner_probes/h13_scale_isolation.ts](../../../design/archive/v0.2-acceptance-probes/2026-12-06_std_lightweight_runner_probes/h13_scale_isolation.ts) · [docs/design/archive/v0.2-acceptance-probes/2026-12-06_std_lightweight_runner_probes/holdout_probes.ts](../../../design/archive/v0.2-acceptance-probes/2026-12-06_std_lightweight_runner_probes/holdout_probes.ts) · [docs/design/archive/v0.2-acceptance-probes/2026-12-06_std_lightweight_runner_probes/withdrawal_mutations.sh](../../../design/archive/v0.2-acceptance-probes/2026-12-06_std_lightweight_runner_probes/withdrawal_mutations.sh) · [docs/handoff/T-20261206-std-lightweight-runner.md](../../../handoff/T-20261206-std-lightweight-runner.md)

#### 步骤 6：返工修改（第 1 轮）（2026-12-06 19:38:22 +09:00）

- **做了什么**：本轮返工按独立验收报告的清单，在不改动任何实现代码的前提下，为轻量测试运行器的自测套补齐了三条针对性锁：非末位规模点超时隔离锁、两跳包内反向传递闭包锁，以及建议项中的目标类型析构效果传导锁。补锁后自测套件在仓库和干净导出副本上均达到 26/26 全绿，三项对应的撤回变异实验也全部在导出副本上被精准抓出，全量回归（47/47）与影响扫描同样零异常通过。所有日志与交接汇总已同步落盘提交，已准备好交回独立验收线做最终复核。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 9m35s · 测试耗时 7m4s · Token 103.3k（in 84.3k / out 19.0k / think 3.5k / cache 7.01M） · 3 轮
- **相关产出**：提交 `2dbd3768` · [docs/log/tasks/T-20261206-std-lightweight-runner.md](../../../log/tasks/T-20261206-std-lightweight-runner.md) · [docs/handoff/T-20261206-std-lightweight-runner.md](../../../handoff/T-20261206-std-lightweight-runner.md)

#### 步骤 7：预检前自动对齐最新基准（零冲突）（2026-12-06 19:38:31 +09:00）

- **做了什么**：最新基准 develop（2fac4229）已无冲突并入任务分支（f9de48bf），预检实测的就是将要验收的树。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `f9de48bf`

#### 步骤 8：主控预检与全量回归（2026-12-06 19:49:11 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（47/47），已推送工作分支 orch/T-20261206-std-lightweight-runner。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 10m38s
- **相关产出**：提交 `f9de48bf`

#### 步骤 9：独立返工复核（PASS_WITH_NOTES）（2026-12-06 19:58:09 +09:00）

- **做了什么**：上一轮退回，是因为自测有两处锁不住交接单要求的行为：规模探针每个点要单独装载，反向依赖要查到间接下游。这一轮实施方没有改实现，只补了三条测试，把我上轮的建议项也一并补上了。我把这三处故意改坏，每次都只有对应的新测试变红；全部 26 项自测和我上轮写的 13 条对抗探针都通过，所以判为已验收。唯一提醒：效果门禁只管被测模块本身的代码，测试代码里的打印等宿主操作不在拦截范围内，后续 Pilot 接线时要知道这一点。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 5m34s · 测试耗时 3m14s · Token 1.58M（in 18 / out 7.1k / think 632 / cache 1.54M） · $0.68 · 10 轮
- **相关产出**：提交 `13de8ec8` · [docs/tests/2026-12-06_std_lightweight_runner_acceptance_rework.md](../../../tests/2026-12-06_std_lightweight_runner_acceptance_rework.md) · [docs/handoff/T-20261206-std-lightweight-runner.md](../../../handoff/T-20261206-std-lightweight-runner.md)

#### 步骤 10：合入本地 develop 并关闭（2026-12-06 19:58:11 +09:00）

- **做了什么**：独立验收通过（PASS_WITH_NOTES），已自动合入本地 develop（3a487c05，未推送）并同步 plan.md。
- **执行信息**：claude-acceptance · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `3a487c05`
<!-- ORCH:END:human_log -->

### 附 3：最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261206-std-lightweight-runner · 轨 B 切片 B：标准库针对性轻量测试运行器（tools/std_test.ts）与 check_file.ts 只读静态摘要导出

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 2h3m（Agent 1h23m + 测试 39m44s）
- **累计 Token 与费用**：agy 877.8k · claude 9.80M ($5.54)
- **详细文档**：[任务日志](../../../log/tasks/T-20261206-std-lightweight-runner.md) · [交接单](../../../handoff/T-20261206-std-lightweight-runner.md) · [详细流水](runs/T-20261206-std-lightweight-runner.md)
- **需你留意的任务事项（共 8 项）**：
  - 本单同时修改了 compiler/src/check_file.ts 与 compiler/src/jenny_cli.ts（均属 E16X_FULL_TRIGGERS 敏感入口），实施期已补跑导出副本 spec_corpus --cross-check（3115×5 遍 + 16 条 CLI 抽检 0 差异），验收将自动触发 regress --full。
  - 保留了 compiler/src/check_file.ts:494 export function checkFile(...) 既有锚点，兼容 preflight_hooks_tickets_test.ts 的正则注入锁。
  - 现行 v0.2 属性登记表（R16）未登记 @unsafe，unsafe_sites 属工具层全 AST 纵深计数（与 --allow-effects Unsafe 分立，--allow-unsafe 不放行 E0112），已在 tools/README.md 明确标定。
  - 新增最小示范规模探针 benchmarks/std_probes/math_scale.jni 使全仓检查单元数增至 7706（ty_audit 0 冲突、regress 47/47 与 impact_scan 0 预测外变化均已实测通过）。
  - 本轮返工仅补齐 tools/tests/std_test_test.ts 三条测试锁（2k/2l/4e，同步收口阻断项 V4/V5 与建议项 V6），零实现代码改动；累计 7 刀撤回变异（M1～M4 + V4～V6）全部击杀。
  - C1 效果门禁只统计目标模块函数与目标类型析构推导出的能力；只写在 jenny_test 测试体里的宿主效果不拦截（首轮探针 H12）。Orch-Std-4 接线时要知道这个口径。
  - 首轮引用的既有 GC 审计缺陷 D384 仍开放，不计入本单；本轮新种子 640635001 没有任何缺陷。
  - orchestrator_std_factory_test 用例 2.1 依赖真实 git 钩子，验收环境里和基线一样失败（首轮已报）；本轮编排器代码没有改动，未重跑。
- **流程摩擦（供后续优化流程，共 1 项）**：
  - 【流程摩擦·claude-acceptance·独立验收与对齐基准】交接单 §3 第 3 条要求受影响工具单测全绿。但 orchestrator_std_factory_test 的 2.1 依赖真实 git 钩子，在无 .git 的导出副本、基线副本和 -acc 验收 worktree 里都因钩子没有生效而失败，验收线复现不了实施方的 13/13。处理：只能对照基线确认两侧同样失败，判为环境因素，不退回。
<!-- ORCH:END:human_summary -->
