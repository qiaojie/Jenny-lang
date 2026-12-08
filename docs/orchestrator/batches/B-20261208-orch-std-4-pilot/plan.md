# 批次 `B-20261208-orch-std-4-pilot` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261208-std-pilot-cmp | Orch-Std-4 试水第 1 单：std.cmp（Reverse<T> 与比较组合原语）全链路生产与 2×2 消融评测 | — | claude-code → agy-acceptance | 实施中 | 实施中 | 编码与自检（进度 1/5） | orch/T-20261208-std-pilot-cmp | [交接单](../../../handoff/T-20261208-std-pilot-cmp.md) · [流水](runs/T-20261208-std-pilot-cmp.md) |
| T-20261208-std-pilot-math-int | Orch-Std-4 试水第 2 单：std.math.int（整数算术、欧几里得除余、数论与 2 的幂次）全链路生产与 2×2 消融评测 | T-20261208-std-pilot-cmp | claude-code → agy-acceptance | 待开工 | 待指派 | 排队，等依赖进入基准（进度 0/5） | orch/T-20261208-std-pilot-math-int | [交接单](../../../handoff/T-20261208-std-pilot-math-int.md) · [流水](runs/T-20261208-std-pilot-math-int.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| — | — | 暂无 | — | — | — | — |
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

- **背景与目标**：依据 [`docs/plan/2026-11-28_phase1_std_construction_plan.md`](../../../plan/2026-11-28_phase1_std_construction_plan.md) §4.1、`std_factory` 扩展计划 [`docs/plan/2026-11-28_orchestrator_std_extension_plan.md`](../../../plan/2026-11-28_orchestrator_std_extension_plan.md) §4.3 与接口清单 [`docs/plan/2026-12-01_std_modules_and_interfaces_plan.md`](../../../plan/2026-12-01_std_modules_and_interfaces_plan.md) §3.2–§3.3，本批次为 **`Orch-Std-4` 标准库工厂首轮端到端试水批（Pilot）**。所有硬前置（`Orch-Std-1..3`、`std_test` 毫秒级轻量验收器、`P-37`/`P-38`/`P-40`、`D335`～`D341`）均已在 `develop` 验收就绪，且本批走纯 `jrt` 轻量 `std_test` 管线，与正在推进的 `C99-3` 清障线完全正交、互不抢重型回归锁。
- **商业廉价模型 `2×2` 替代矩阵（负责人 2026-12-08 拍板）**：
  - 因本机 Ollama 推理环境尚未就绪，第一版试水批统一复用已登录的 `claude` 与 `agy` CLI（零新增 API Key、零外部域名放行）：
    1. **蓝图与隐藏测试设计线（`DESIGNING`）**：`agy-design`（`gemini-4-neon-high`）；
    2. **受限打包盲写主编码器（`IMPLEMENTING` Primary，产出入分支预检与验收）**：`claude` / `haiku-low` / `full_skill`；
    3. **3 路影子消融矩阵（`impl_matrix`，同步落盘 `attempts.jsonl` 与语料快照、不污染主分支）**：`claude` / `haiku-low` / `syntax_card`、`agy` / `gemini-4-carbon-low` / `full_skill`、`agy` / `gemini-4-carbon-low` / `syntax_card`；
    4. **异构独立验收线（`ACCEPTING`）**：`claude-acceptance`（`opus-high`），跨模型族审查蓝图+实现、编写 `docs/tests/` 外部留出探针，并做五向摩擦归因写入 [`docs/ledger/ai_friction.md`](../../../ledger/ai_friction.md)。
- **两张试水单做什么**：
  1. **`T-20261208-std-pilot-cmp`（`library/std/cmp/mod`）**：落地 `Reverse<T>`（条件实现 `Eq`/`Ord`/`Hash`/`Default`/`Clone`）与 `min`/`max`/`clamp`/`min_by`/`max_by`/`min_by_key`/`max_by_key`/`then_ordering`/`then_with` 共 9 个比较原语，重点检验泛型所有权移交（`own` 平局决胜与 `W0203` 零警告）、`P-40` `u32` 哈希以及 `syntax_card` 档对内建 `Ordering` 缺先验时的 `REPORT_ISSUE` 诚实中止（`Q1`/`Q4`）；
  2. **`T-20261208-std-pilot-math-int`（`library/std/math/int`）**：独立新建整数算术子模块（19 个函数：含安全 `abs`、欧几里得 `div_euclid`/`rem_euclid`、`gcd`/`lcm`、无溢出向下取整 `midpoint`、`checked_pow`、`ilog2`、32/64 位兼容 `is_power_of_two`/`next_power_of_two`），重点检验廉价模型在 `i64.MIN` 二补数不对称边界与快速幂末轮溢出陷阱上的黑盒揭盲自愈（`Q3`）与 DPO 偏好对生成。
- **明确不做什么**：不修改存量 `library/std/math/mod.{jni,jn}`、`library/std/mod.jni` 与 `library/std/CHECKLIST.md`（门面切换与 `math/float` 留待 `Wave 1A` Batch `1A-1`）；批前不修改 31 行 `jenny_syntax_card.md` 以保留消融对照组纯净度；不触碰任何编译器或规范文件。
- **合入策略（`auto_merge_develop: false`，负责人 2026-12-08 拍板）**：试水批**暂不自动合入本地 `develop`**。每单独立验收通过后推送 `orch/<TaskID>` 终态工作分支并停在 `READY_TO_MERGE`，先执行 `node tools/orchestrator.ts export-corpus B-20261208-orch-std-4-pilot` 审阅 `benchmarks/corpus/B-20261208-orch-std-4-pilot/batch_ai_metrics.md`、验收报告与代码质量，评估确认后再手动合入 `develop`（合入成为 `MERGED` 后再导出正式 SFT / DPO 正样本语料）。
- **开跑前置**：请审阅本节，将 [`library/std/Tapestry.toml`](../../../../library/std/Tapestry.toml) 预注册、两张交接单与本批次配置一并提交并推送到 `origin/develop` 后，在运行机执行：`node tools/orchestrator.ts run B-20261208-orch-std-4-pilot`。

### 附 2：任务实施记录

<!-- ORCH:BEGIN:human_runs -->
*尚未开始执行。*
<!-- ORCH:END:human_runs -->

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 任务 T-20261208-std-pilot-cmp · Orch-Std-4 试水第 1 单：std.cmp（Reverse<T> 与比较组合原语）全链路生产与 2×2 消融评测

#### 步骤 1：蓝图设计完成（library/std/cmp/mod.jni）（2026-12-08 20:12:45 +09:00）

- **做了什么**：已为标准库比较模块写好完整蓝图契约和隐藏验收测试，覆盖反转排序包装类型以及九个极值、截断和字典序组合函数，并明确锁定了平局决胜、堆载荷零泄漏与惰性短路规则。提交前用禁用垃圾回收的静态检查实测达到零错误、零警告，同时确认文档无断链且没有创建任何实现文件。接下来可由编排器剥离测试段并交给主编码器与三路影子编码器开始盲写实现。
- **执行信息**：agy-design（gemini-4-neon-high） · Agent 耗时 7m40s · 测试耗时 1s · Token 236.6k（in 200.6k / out 35.9k / think 21.5k / cache 4.27M） · 1 轮
- **相关产出**：提交 `03c83a27` · [library/std/cmp/mod.jni](../../../../library/std/cmp/mod.jni)
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261208-std-pilot-cmp · Orch-Std-4 试水第 1 单：std.cmp（Reverse<T> 与比较组合原语）全链路生产与 2×2 消融评测

- **结论**：进行中（当前阶段：编码与自检）。
- **总耗时拆解**：总 7m41s（Agent 7m40s + 测试 1s）
- **累计 Token 与费用**：agy 236.6k
- **详细文档**：[任务日志](../../../log/tasks/T-20261208-std-pilot-cmp.md) · [交接单](../../../handoff/T-20261208-std-pilot-cmp.md) · [详细流水](runs/T-20261208-std-pilot-cmp.md)
- **需你留意的任务事项**：无。

#### T-20261208-std-pilot-math-int · Orch-Std-4 试水第 2 单：std.math.int（整数算术、欧几里得除余、数论与 2 的幂次）全链路生产与 2×2 消融评测

- **结论**：进行中（当前阶段：排队，等依赖进入基准）。
- **总耗时拆解**：0s
- **累计 Token 与费用**：暂无遥测记录
- **详细文档**：[任务日志](../../../log/tasks/T-20261208-std-pilot-math-int.md) · [交接单](../../../handoff/T-20261208-std-pilot-math-int.md) · [详细流水](runs/T-20261208-std-pilot-math-int.md)
- **需你留意的任务事项**：无。
<!-- ORCH:END:human_summary -->
