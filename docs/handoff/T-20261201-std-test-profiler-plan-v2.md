# T-20261201-std-test-profiler-plan-v2：吸收评审 A/B/C 全量意见与用户 Q1-Q4 拍板结论修订轻量测试与 jrt 分析器方案至 v2 定稿

- **来自 / 交给：** human → agy-code
- **分支和起点：** `std-test-profiler-plan-v2`（基于 `develop` @ `3ef3604e`），手动规划文档线（不进编排器）
- **工作位置：** worktree `F:/projects/.worktrees/jenny/std-test-profiler-plan-v2`
- **必读：** [`docs/plan/archive/2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md`](../plan/archive/2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md)（含 §8 `claude-code` 评审 `A1`～`A4`、`B1`～`B8`、`C1`～`C9` 与 §8.6 三层定位）、[`docs/plan/archive/2026-11-28_orchestrator_std_extension_plan.md`](../plan/archive/2026-11-28_orchestrator_std_extension_plan.md)、[`docs/roadmap/roadmap_v0.3.md`](../roadmap/roadmap_v0.3.md)
- **结构设计卡：** 不适用（专项方案 `v2` 定稿修订）
- **落地的提案：** 无

## 用户已定（2026-12-01 Q1～Q4 拍板结论）

1. **Q1（对应 `A1` + `C8` + `§8.6`：`Vec` 旁路抽象代价模型与三层定位）**：完全不改 `jrt` 现有的“每次 `push` 重分配 + `tick(oldLen)`”最坏情况安全模型与死循环预算；在 `JrtProfiler` 内建立长期独立的**旁路抽象代价模型（`cost_model_version: 1`）**（`WeakMap` 维护 `Vec` 模拟几何容量 `simCap`；`T1` 只计语义新建容器数、剔除每次 `push` 伪造的内部缓冲区 `Res`；`T2` 仅在超 `simCap` 时按 $2\times$ 计模拟扩容与搬移、未超容 `push` 抽象步数计 $O(1)$），并按 §8.6 将指标严格分存为 **`T1`（语义操作计数上界） / `T2`（代价模型渐近与同提交相对量） / `T3`（原生硬件指标，留 C99 校准）** 三层，全篇降级夸大措辞为“`jrt` 抽象机操作计数（参考指标）”。
2. **Q2（对应 `A3`：计步预算 `StepLimit` 与 P2“零拦截”边界）**：蓝图 `jenny_test`、验收留出功能探针、下游联调维持默认 `1,000,000` 步预算，超限 `timeout` 仍作硬门禁失败；专用规模探针（`benchmarks/std_probes/` `@N=`）单独放宽预算（如 `20,000,000` 步，目标值待实测），若大尺寸点撞上 `StepLimit` **不拦截门禁（退出码仍为 `0`）**，仅将该点标 `aborted_timeout: true` 并记 `PERF_STEP_BUDGET_EXCEEDED` 入轨迹。
3. **Q3（对应 `A4`：防泄题隔离与留出探针运行时机）**：编码线自愈与揭盲续聊期间**不跑验收留出对抗探针**（只跑静态 `check` + 蓝图 `jenny_test`，回灌严守编排计划 FC-3 黑盒摘要）；验收留出探针仅在 `ACCEPTING` 运行且只进验收/遥测报告；旁路规模探针结果对编码模型不可见。
4. **Q4（对应 `C7` + `B1` + `B7`：切片拆分为 `A1 / A2 / B` 避开主线 `S2.6` 冲突）**：原切片 A 拆为 **`A1`**（仅改 `compiler/runtime/` + `run.ts` + `jenny.ts` + 将 `compiler/runtime/` 纳入 `state_guard.ts` `E37` 扫描，不碰 `gen.ts`）与 **`A2`**（`gen.ts` 函数帧与显式 `profLoopExit` 循环钩子 + `targetInclusive` 按帧归属过滤，与 `S2.6-3` 错峰）；切片 **`B`** 包含 `tools/std_test.ts` 与在 `check_file.ts` 增补只读推导效果/`@safe` 摘要导出。

## 要做什么

1. 修订 [`2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md`](../plan/archive/2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md) 至 `v2` 定稿：
   - 逐项闭环落实 `A1`～`A4`、`B1`～`B8`、`C1`～`C9`、`§8.6` 与用户 `Q1`～`Q4`；
   - **原样保留** §8 `claude-code` 评审全文（第 381～478 行零删改），在文末追加 `## 9. v2 修订与用户拍板处置对照表`。
2. 按评审 §8.6 第 5 条，在 [`docs/roadmap/roadmap_v0.3.md`](../roadmap/roadmap_v0.3.md) §4 第 3 项同步登记“C99 原生基准与 `jrt` 参考指标秩相关校准及低相关指标退役”后续项；同步微调 [`2026-11-28_orchestrator_std_extension_plan.md`](../plan/archive/2026-11-28_orchestrator_std_extension_plan.md) §2.4 措辞（对齐“参考指标”）、[`docs/plan/todo.md`](../plan/todo.md) 与 [`MEMORY.md`](../../MEMORY.md) §1 版本号至 `v2`。

## 不做什么

- 本单只完成文档 `v2` 定稿与路线图登记，不编写 `compiler/` 或 `tools/` 实现代码。

## 完成标准

1. `A1`～`A4`、`B1`～`B8`、`C1`～`C9`、`§8.6` 与 `Q1`～`Q4` 全部闭环写入正文并附对照表，§8 评审原文一字未改；
2. 仓库内 `.md` 零断链、零本机 `file:` 链接，所有未实测目标数字标“目标值（待实测）”；
3. `node tools/preflight.ts --task T-20261201-std-test-profiler-plan-v2 --base develop --skip-impact --skip-census` 退出码 `0`。

## 完成后

1. 补全任务日志 [`docs/log/tasks/T-20261201-std-test-profiler-plan-v2.md`](../log/tasks/T-20261201-std-test-profiler-plan-v2.md)，在文末写“完成情况汇总”，提交并快进合入本地 `develop`。
2. 向用户汇报 `v2` 定稿结果与后续可启动的切片。

---

## 完成情况汇总

- **状态：** 🔎 自检通过，待独立验收
- **Agent 和时间：** agy-code，2026-12-01
- **结果：** 已完成 [`2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md`](../plan/archive/2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md) `v2` 定稿修订，逐条闭环吸收 `claude-code` 评审 `A1`～`A4`、`B1`～`B8`、`C1`～`C9` 与 `§8.6` 三层定位意见并落盘用户 `Q1`～`Q4` 拍板结论（第 8 节评审全文逐字节原样保留，文末附第 9 节处置对照表）；同步在 [`roadmap_v0.3.md`](../roadmap/roadmap_v0.3.md) 登记 C99 原生秩相关校准与低相关指标退役项，并更新 `todo.md`、`MEMORY.md` 与编排器扩展计划交叉引用。
- **提交：** `4be749e3`（交接单）、`760f7dfa`（方案 `v2` 与关联路线图更新）及本汇总提交。
- **验证：** 第 8 节评审原文逐字节无损校验通过；全文相对链接扫描 `0` 断链、`0` 本机 `file:` 链接；`node tools/preflight.ts --task T-20261201-std-test-profiler-plan-v2 --base develop --skip-impact --skip-census` 退出码 `0`。
- **没做 / 遗留：** 实现代码按定稿拆分的 `A1` $\rightarrow$ `A2` $\rightarrow$ `B` 三片独立派单执行。
- **下一步：** 可并行起草编排器 `Orch-Std-1` 与分析器切片 `A1`（注意与主线 `S2.6-2b` 错峰合入）。
- **任务日志：** [`docs/log/tasks/T-20261201-std-test-profiler-plan-v2.md`](../log/tasks/T-20261201-std-test-profiler-plan-v2.md)
