# T-20261201-std-test-profiler-plan-v2：吸收评审 A/B/C 全量意见与用户 Q1-Q4 拍板结论修订轻量测试与 jrt 分析器方案至 v2 定稿

- **Agent：** agy-code
- **状态：** 🔎 自检通过，待独立验收
- **来源：** [`docs/handoff/T-20261201-std-test-profiler-plan-v2.md`](../../handoff/T-20261201-std-test-profiler-plan-v2.md)
- **分支和起点：** `std-test-profiler-plan-v2`（基于 `develop` @ `3ef3604e`）

## 做了什么

逐条对照 `claude-code` 评审意见（`A1`～`A4`、`B1`～`B8`、`C1`～`C9` 及 `§8.6` `jrt` 性能数据定位三层分级）与用户 `Q1`～`Q4` 拍板结论，将专项方案升级至 `v2` 定稿，原样保留第 8 节评审全文并同步关联文档：

1. **专项方案升级至 `v2` 定稿**：[`docs/plan/archive/2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md`](../../plan/archive/2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md)
   - **重塑三层可信度定位（`§8.6` + `Q1`）**：全篇去除“确定性性能审计/性能画像”夸大措辞，统一定位为“`jrt` 抽象机操作计数（参考指标）”；Schema 拆分为 `T1`（语义操作计数上界）、`T2`（旁路代价模型渐近与同提交相对量，禁比常数）、`T3`（原生硬件指标，明确不在本方案范围）；收紧阶段二 DPO 判据（只认 `T1` 或 $\ge 3$ 规模点一致的渐近阶跃迁，禁止跨数据结构迎合配对），阶段三 RLVR 塑形奖励改为暂缓；
   - **修复四项 A 级阻断问题（`A1`～`A4` + `Q1`～`Q3`）**：① 不改 `jrt` 自身每次 `Vec.push` 重分配抓 `STALE_REF` 的安全语义，在 `JrtProfiler` 内用 `WeakMap` 设长期旁路几何容量代价模型（`cost_model_version: 1`）；② 循环在 JS 标签块后显式发射 `rt.profLoopExit(loopId)`，`run.ts` `runOneInner` 入口与全出口（含 `catch`）调 `profBeginTest`/`profEndTest` 清栈并标 `aborted: true`；③ 普通功能测试维持 `1,000,000` 步硬门禁，专用规模探针放宽预算且撞上 `StepLimit` 仍返退出码 `0`（仅标 `aborted_timeout: true` 与 `PERF_STEP_BUDGET_EXCEEDED`）；④ `std_test.ts` 新增 `--stage` 门控，非 `accepting` 禁挂 `--holdout`，物理封死自愈环泄题；
   - **闭环 `B1`～`B8` 与 `C1`～`C9`（含 `Q4` 三切片拆分）**：启用 `targetInclusive` 剥离 `test` 体构造开销，规模回归要求 $\ge 3$ 点 OLS 并补齐 `"unclassified"` 区间；`std_test.ts` 只写单次独立 `step_report.json`，由 `std_telemetry.ts` 单线程校验同 `(compiler_commit, cost_model_version)` 后算 `delta` 追加 JSONL；核正 `jrt.ts` 全部真实方法名；将实施拆为 `A1`（纯运行时 + `compiler/runtime/` 纳入 `E37`）$\rightarrow$ `A2`（`gen.ts` 钩子 + 被消除 Arena 位点动态计数）$\rightarrow$ `B`（`std_test.ts` + `check_file.ts` 只读效果/`@safe` 摘要导出）避开主线 `S2.6` 冲突；原样保留第 8 节评审全文并追加第 9 节处置对照表。
2. **同步路线图与总索引**：
   - [`docs/roadmap/roadmap_v0.3.md`](../../roadmap/roadmap_v0.3.md) §4 第 3 项：登记 C99 原生基准与 `JrtProfiler` `T1`/`T2` 参考计数的 Spearman 秩相关校准及低相关指标退役条款；
   - [`docs/plan/archive/2026-11-28_orchestrator_std_extension_plan.md`](../../plan/archive/2026-11-28_orchestrator_std_extension_plan.md)、[`docs/plan/todo.md`](../../plan/todo.md)、[`MEMORY.md`](../../../MEMORY.md) §1：同步状态至 `v2` 定稿及 `A1/A2/B` 三切片标记。

## 提交

- `4be749e3`：`[agy-code] docs(handoff): 起草T-20261201-std-test-profiler-plan-v2评审吸收与Q1-Q4拍板修订交接单`
- `760f7dfa`：`[agy-code] docs(plan): 轻量测试与jrt抽象机计数方案定稿v2——吸收评审A/B/C与§8.6三层定位并落盘Q1-Q4拍板`

## 验证

- 评审原文逐字节无损核对：程序化比对第 8 节原文子串 100% 一致；
- 仓库相对链接与无本机路径扫描：本单全部新增/修改文档悬空相对链接 `0` 处、`file:` 协议链接 `0` 处；
- 门禁预检：`node tools/preflight.ts --task T-20261201-std-test-profiler-plan-v2 --base develop --skip-impact --skip-census` 退出码 `0`（提交态实测）。

## 没做 / 交接

- 无需更新台账（文档提及的 `D324` 已于主线合入关闭，且旁路代价模型按 §6.3 定性为长期职责分离而非临时补丁，不涉 `docs/ledger/` 变更）。
- 本单完成方案 `v2` 定稿；下一步可起草切片 `A1`（与主线 `S2.6-2b` 错峰）与编排器 `Orch-Std-1` 任务单。

## 需留意事项（告知）

- 主线当前已起草 `S2.6-1`（中立层下沉），后续 `S2.6-2b` 将修改 `jrt.ts`、`S2.6-3` 将修改 `gen.ts`；派发 `A1` 与 `A2` 时按方案 §6.1 错峰排期即可零冲突推进。

## 流程摩擦

- 无。
