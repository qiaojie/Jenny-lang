# 批次 `B-20261215-p06-2` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261215-p06-2-stringbuf-fmt-interp-literals | P06-2：StringBuf 收缩冻结（关 G-62）、FmtWrite/Display/pub-only Debug、@std_fmt_sink 与 f"..."/f`...` 插值双后端落地 | — | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 5/7） | orch/T-20261215-p06-2-stringbuf-fmt-interp-literals | [交接单](../../../handoff/T-20261215-p06-2-stringbuf-fmt-interp-literals.md) · [流水](runs/T-20261215-p06-2-stringbuf-fmt-interp-literals.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P01 | T-20261215-p06-2-stringbuf-fmt-interp-literals | 【流程摩擦·agy-code·第 0 步：写设计卡】交接单 §1 红线 / 要求物理 0 重叠严禁触碰 compiler/src/fv/** / 实测 comp | 低 | 已处理 | [issues/T-20261215-p06-2-stringbuf-fmt-interp-literals.md](issues/T-20261215-p06-2-stringbuf-fmt-interp-literals.md) | — |
| P02 | T-20261215-p06-2-stringbuf-fmt-interp-literals | 【流程摩擦·agy-code·第 0 步：写设计卡】交接单 §2–§4 编写口径 / 要求以 P-06 v2.2 为权威上位依据但正文摘要多处偏离 / 实核发现 | 低 | 已处理 | [issues/T-20261215-p06-2-stringbuf-fmt-interp-literals.md](issues/T-20261215-p06-2-stringbuf-fmt-interp-literals.md) | — |
| P03 | T-20261215-p06-2-stringbuf-fmt-interp-literals | 完成 P06-2 第 0 步全链路触点扫描与设计卡（提交 4de5ad0c4），检出 compiler/src/fv/*：P06-2 第 0 步全链路触点扫描已 | 低 | 已处理 | [issues/T-20261215-p06-2-stringbuf-fmt-interp-literals.md](issues/T-20261215-p06-2-stringbuf-fmt-interp-literals.md) | — |
| P04 | T-20261215-p06-2-stringbuf-fmt-interp-literals | 验收线退回（含健全性缺陷 1 个，自主返工）：R1（健全性，必修）：修正 verify/ownership/flow.ts case "interp" 与 fr | 高 | 已处理 | [issues/T-20261215-p06-2-stringbuf-fmt-interp-literals.md](issues/T-20261215-p06-2-stringbuf-fmt-interp-literals.md) | — |
| P05 | T-20261215-p06-2-stringbuf-fmt-interp-literals | 验收线退回（验收线判定可自动返工（test_gap，非同根因）：首轮的问题是 flow.ts 剥掉了外层调用预约，造成健全性缺陷，这个根因已根本修复。本轮只缺两 | 高 | 已处理 | [issues/T-20261215-p06-2-stringbuf-fmt-interp-literals.md](issues/T-20261215-p06-2-stringbuf-fmt-interp-literals.md) | — |
<!-- ORCH:END:issues_index -->

### 3. 人工决策记录

<!-- ORCH:BEGIN:decisions_index -->
> 副本。用户裁定以交接单 / 提案附录为准；决策单全文见 decisions/。

| 编号 | 所属任务 | 决策主题 | 状态 | 结论摘要 | 详情 |
| :-- | :-- | :-- | :-- | :-- | :-- |
| Q01 | T-20261215-p06-2-stringbuf-fmt-interp-literals | 规范裁定：完成 P06-2 第 0 步全链路触点扫描与设计卡（提交 4de5ad0c4），检出 compiler/src/fv/* | 已拍板 | 选 A：按推荐 | [decisions/T-20261215-p06-2-stringbuf-fmt-interp-literals_Q1.md](decisions/T-20261215-p06-2-stringbuf-fmt-interp-literals_Q1.md) |
<!-- ORCH:END:decisions_index -->

---

## 附录：给人看的任务说明与实施过程

### 附 1：批前审阅说明（给负责人）

- **背景与目标**：本批次为已整案拍板的 `P-06 v2.2` 核心切片 **`P06-2`**（承接已合入的 `P06-1` 反引号字面量 `261f7c3e6`）：
  1. **零拷贝 `StringBuf` 与关闭 `G-62`**：落地 `3P` 值类型 `StringBuf` 及 `RT-Vol.1 §2.3` `into_string(own self)` 收缩冻结契约（`cap > len` 时强制收缩至 `8 + byte_len`，确保 `JENNY_RT_AUDIT_ALLOC=1` 与 C23 `free_sized` 尺寸 100% 闭合）；
  2. **格式化协议族与余归纳 `pub`-only `Debug`**：落地 `FmtError`、`FmtWrite`（`@builtin(builtin_default)` `write_char`）、`Display`（`@builtin(builtin_default)` `to_string` + 可恢复故障 `FORMAT_ERROR_IN_MEMORY`）、`dyn FmtWrite` 视图适配器、余归纳 `pub`-only `Debug` 自动合成（隐藏字段追加 `, ..`、零地址确定性域摘要）及 `f32` binary32 / `f64` binary64 独立最短往返十进制；
  3. **双形态插值字面量 `f"..."` 与 `` f`...` ``**：按期望类型定型 `Temp_stmt` `str`（`E0207` 拦跨语句逃逸）或 `String`，支持左到右预求值（零隐式 move）与 `@std_fmt_sink("write"|"writeln")` 语义等价流式下沉（含降级前 `E0106` 别名拦截与 `void ! FmtError` 块值），`jrt` 与 C99（64/32 位）逐字节等价。
- **防撞与并发**：本单严格不触碰 `compiler/src/fv/**`、`compiler/tests/fv/**`、`compiler/tools/regress.ts`、`docs/design/specs/tests/regression_catalog.md`、`library/std/**` 与 `.agents/skills/jenny-coding/**`，与同拍并行批次 **`B-20261215-fvm-4`** 物理 **0 文件重叠**，可双批并行起跑。
- **开跑前置**：推送本地 `develop` 后运行 `node tools/orchestrator.ts run B-20261215-p06-2`。

### 附 2：任务实施记录

<!-- ORCH:BEGIN:human_runs -->
*尚未开始执行。*
<!-- ORCH:END:human_runs -->

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 步骤 1：第 0 步：触点扫描与设计卡（待用户裁定）（2026-12-15 14:10:01 +09:00）

- **做了什么**：这一步完成了 P06-2 的全链路触点扫描并写好第 0 步设计卡，没有动任何实现代码。扫描查出两处开工前必须你拍板的硬冲突：一是新增插值字符串表达式节点会让形式化验证模块里的穷尽分支编译不过，和“严禁触碰形式化验证目录”的并行红线直接打架；二是交接单里关于浮点输出格式、错误变体名、方法名、构建器布局和收缩回退等 8 处写法跟已经拍板的 P-06 提案正相反，其中两处还会直接撞坏现有基线和内存审计。建议拍板全部按已通过的 P-06 提案执行，并放行那 6 行极小的兜底改动后直接开跑实现，或者先暂停等形式化验证批合入再继续。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 10m27s · 测试耗时 0s · Token 607.4k（in 548.8k / out 58.6k / think 26.2k / cache 9.00M） · 1 轮
- **相关产出**：[docs/log/tasks/T-20261215-p06-2-stringbuf-fmt-interp-literals.md](../../../log/tasks/T-20261215-p06-2-stringbuf-fmt-interp-literals.md)

#### 步骤 2：人工决策 Q1（选 A）（2026-12-15 14:11:08 +09:00）

- **做了什么**：用户拍板选择 A（resume）：按推荐。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261215-p06-2/decisions/T-20261215-p06-2-stringbuf-fmt-interp-literals_Q1.md](decisions/T-20261215-p06-2-stringbuf-fmt-interp-literals_Q1.md)

#### 步骤 3：编码与自检（2026-12-15 16:17:40 +09:00）

- **做了什么**：本轮已按已拍板的 P-06 v2.2 与 Q1=A 裁定完成 P06-2 全栈落地，包括 StringBuf 收缩冻结（关闭 G-62）、FmtWrite/Display/仅公开字段的 Debug、@std_fmt_sink 流式下沉，以及 f"..." 与 f`...` 插值字面量在参考执行与 C99 双后端的实现。自检阶段共跑出并根治了泛型形参擦除漏报与控制流分支内视图临时提前释放等 6 处真问题，最终主控验证 50 项回归全绿、影响面扫描零意外、3000 轮新种子模糊测试零健全性缺陷且 5 刀撤回变异全部击杀。G-62 台账与 P-06 提案状态均已同步为待独立验收，工作区干净可进入独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 1h44m · 测试耗时 21m52s · Token 4.74M（in 4.29M / out 456.8k / think 156.5k / cache 132.41M） · 2 轮
- **相关产出**：提交 `4b8619c8` · [docs/log/tasks/T-20261215-p06-2-stringbuf-fmt-interp-literals.md](../../../log/tasks/T-20261215-p06-2-stringbuf-fmt-interp-literals.md) · [docs/handoff/T-20261215-p06-2-stringbuf-fmt-interp-literals.md](../../../handoff/T-20261215-p06-2-stringbuf-fmt-interp-literals.md)

#### 步骤 4：预检前自动对齐最新基准（零冲突）（2026-12-15 16:17:42 +09:00）

- **做了什么**：最新基准 develop（498ef641）已无冲突并入任务分支（cd4115c2），预检实测的就是将要验收的树。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `cd4115c2`

#### 步骤 5：主控预检与全量回归（2026-12-15 16:26:23 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（52/52），已推送工作分支 orch/T-20261215-p06-2-stringbuf-fmt-interp-literals。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 8m38s
- **相关产出**：提交 `cd4115c2`

#### 步骤 6：独立验收（REWORK）（2026-12-15 16:43:08 +09:00）

- **做了什么**：这一单给 Jenny 加了 f"..." 插值字符串、StringBuf 构建器和 Display/Debug 格式化，大部分功能实测都对：浮点打印、调试输出、内存审计都没问题，规范里登记的那个 StringBuf 尺寸问题（G-62）也确实修好了。但我构造的对抗用例发现一个漏洞：插值串里如果改动或移走了同一次调用里另一个参数正在借用的变量，比如 g(v.as_mut_slice(), f"{grow(mut v)}")，编译器会放行，运行时就踩到已释放的内存。同样的写法去掉插值时编译器本来会报错。现有 52 项门禁和 fuzz 都没覆盖到这种写法，根因是一处范围清楚的局部问题，可以直接退回实施方修。顺带要求两件小事：const 里写插值串时报的错误码要和规范对齐；两个后端识别 std 格式化下沉入口的逻辑要合并成一份。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 15m4s · 测试耗时 1m35s · Token 17.09M（in 186 / out 69.0k / think 16.8k / cache 16.76M） · $6.79 · 95 轮
- **相关产出**：提交 `25cc7039` · [docs/tests/2026-12-15_p06_2_stringbuf_fmt_interp_literals_acceptance.md](../../../tests/2026-12-15_p06_2_stringbuf_fmt_interp_literals_acceptance.md) · [docs/tests/2026-12-15_p06_2_stringbuf_fmt_interp_literals_acceptance_probes/README.md](../../../tests/2026-12-15_p06_2_stringbuf_fmt_interp_literals_acceptance_probes/README.md)（共 61 个探针文件） · [docs/handoff/T-20261215-p06-2-stringbuf-fmt-interp-literals.md](../../../handoff/T-20261215-p06-2-stringbuf-fmt-interp-literals.md)

#### 步骤 7：返工修改（第 1 轮）（2026-12-15 17:02:50 +09:00）

- **做了什么**：本轮返工已根治独立验收指出的全部三项问题：删掉了插值槽里整段剥离外层调用预约的逻辑，改用既有的两阶段只读预订仅放行流式汇聚里的瞬时只读调用，让槽内可变借用、移交和赋值都与普通写法严格同判，堵死了 UAF 健全性漏洞；同时将常量初值里写插值串统一改为解析期报 E0105 与规范对齐，并把流式汇聚属性判定收敛到唯一入口且补齐了参考执行与 C99 对配对蓝图文件属性和成员导入的读取。新增 6 条单分支反例语料与配对蓝图双后端单测后，主控自检 52 项回归全绿、影响面零意外，已补全返工汇总与台账轨迹待独立验收复验。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 11m36s · 测试耗时 8m3s · Token 441.8k（in 388.2k / out 53.5k / think 26.9k / cache 18.05M） · 3 轮
- **相关产出**：提交 `469146ac` · [docs/log/tasks/T-20261215-p06-2-stringbuf-fmt-interp-literals.md](../../../log/tasks/T-20261215-p06-2-stringbuf-fmt-interp-literals.md) · [docs/handoff/T-20261215-p06-2-stringbuf-fmt-interp-literals.md](../../../handoff/T-20261215-p06-2-stringbuf-fmt-interp-literals.md)

#### 步骤 8：主控预检与全量回归（2026-12-15 17:09:09 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（52/52），已推送工作分支 orch/T-20261215-p06-2-stringbuf-fmt-interp-literals。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 6m14s
- **相关产出**：提交 `dd674473`

#### 步骤 9：独立返工复核（REWORK）（2026-12-15 17:21:26 +09:00）

- **做了什么**：上一轮发现的内存安全漏洞已经真正修好，这一轮没有发现新的健全性问题。但有两处新逻辑删掉后所有测试照样通过，说明没有测试锁住它们，所以退回让实施方补测试，不用改代码。其中一处顺带修好了一个老版本就有的悬垂写入漏洞，我已登记为 D480。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 10m38s · 测试耗时 1m34s · Token 11.03M（in 102 / out 46.7k / think 13.6k / cache 10.82M） · $4.69 · 54 轮
- **相关产出**：提交 `f50d748b` · [docs/tests/2026-12-15_p06_2_stringbuf_fmt_interp_literals_acceptance_probes/README.md](../../../tests/2026-12-15_p06_2_stringbuf_fmt_interp_literals_acceptance_probes/README.md)（共 14 个探针文件） · [docs/tests/2026-12-15_p06_2_stringbuf_fmt_interp_literals_acceptance_rework.md](../../../tests/2026-12-15_p06_2_stringbuf_fmt_interp_literals_acceptance_rework.md) · [docs/handoff/T-20261215-p06-2-stringbuf-fmt-interp-literals.md](../../../handoff/T-20261215-p06-2-stringbuf-fmt-interp-literals.md)

#### 步骤 10：返工修改（第 2 轮）（2026-12-15 17:32:43 +09:00）

- **做了什么**：本轮返工已按清单补齐全部测试锁与台账文档：为流式汇聚的两阶段放行补上了双后端正例与普通函数对照反例，为顺手根治的基线缺陷 D480 补齐了五条按单分支拆分的块内赋值反例语料，并在导出副本上实测击杀了上轮存活的两刀撤回变异。主控自检 52 项回归全绿、影响面扫描零意外，D480 台账与任务日志、交接汇总均已同步为待独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 3m10s · 测试耗时 8m4s · Token 64.4k（in 49.1k / out 15.2k / think 4.5k / cache 5.39M） · 4 轮
- **相关产出**：提交 `391c3799` · [docs/log/tasks/T-20261215-p06-2-stringbuf-fmt-interp-literals.md](../../../log/tasks/T-20261215-p06-2-stringbuf-fmt-interp-literals.md) · [docs/handoff/T-20261215-p06-2-stringbuf-fmt-interp-literals.md](../../../handoff/T-20261215-p06-2-stringbuf-fmt-interp-literals.md)

#### 步骤 11：主控预检与全量回归（2026-12-15 17:39:04 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（52/52），已推送工作分支 orch/T-20261215-p06-2-stringbuf-fmt-interp-literals。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 6m16s
- **相关产出**：提交 `21a06862`

#### 步骤 12：独立返工复核（PASS_WITH_NOTES）（2026-12-15 17:43:31 +09:00）

- **做了什么**：这一轮实施方只补了测试，没改编译器代码。上次发现两处关键逻辑没有测试保护，现在都补上了：我把这两处逻辑故意删掉后，新加的测试都会立刻报错。没有发现新的安全问题。字符串构建器的内存尺寸缺口（G-62）和顺带修好的老漏洞（D480）都已正式关闭，本单可以合入。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 2m49s · 测试耗时 1m35s · Token 2.63M（in 44 / out 16.5k / think 2.9k / cache 2.56M） · $1.30 · 23 轮
- **相关产出**：提交 `7be9ac12` · [docs/tests/2026-12-15_p06_2_stringbuf_fmt_interp_literals_acceptance_probes/README.md](../../../tests/2026-12-15_p06_2_stringbuf_fmt_interp_literals_acceptance_probes/README.md) · [docs/tests/2026-12-15_p06_2_stringbuf_fmt_interp_literals_acceptance_probes/rework/r05_block_compound_index_assign.jn](../../../tests/2026-12-15_p06_2_stringbuf_fmt_interp_literals_acceptance_probes/rework/r05_block_compound_index_assign.jn) · [docs/tests/2026-12-15_p06_2_stringbuf_fmt_interp_literals_acceptance_rework2.md](../../../tests/2026-12-15_p06_2_stringbuf_fmt_interp_literals_acceptance_rework2.md) · [docs/handoff/T-20261215-p06-2-stringbuf-fmt-interp-literals.md](../../../handoff/T-20261215-p06-2-stringbuf-fmt-interp-literals.md)

#### 步骤 13：合入本地 develop 并关闭（2026-12-15 17:43:34 +09:00）

- **做了什么**：独立验收通过（PASS_WITH_NOTES），已自动合入本地 develop（5002f82f，未推送）并同步 plan.md。
- **执行信息**：claude-acceptance · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `5002f82f`
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261215-p06-2-stringbuf-fmt-interp-literals · P06-2：StringBuf 收缩冻结（关 G-62）、FmtWrite/Display/pub-only Debug、@std_fmt_sink 与 f"..."/f`...` 插值双后端落地

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 3h42m（Agent 2h38m + 测试 1h3m）
- **累计 Token 与费用**：agy 5.86M · claude 30.75M ($12.78)
- **详细文档**：[任务日志](../../../log/tasks/T-20261215-p06-2-stringbuf-fmt-interp-literals.md) · [交接单](../../../handoff/T-20261215-p06-2-stringbuf-fmt-interp-literals.md) · [详细流水](runs/T-20261215-p06-2-stringbuf-fmt-interp-literals.md)
- **需你留意的任务事项（共 13 项）**：
  - 已按用户决策 Q1=A 以 P-06 v2.2 为全部 8 处唯一口径并在 compiler/src/fv/{vir_lower,call_graph}.ts 补齐 6 行最小失败关闭；tests/c99/core_tests.ts C12 中既有 f32(1.1).to_string() 断言同步更新为 binary32 最短往返值 "1.1"。
  - docs/ledger/spec_gap_ledger.md 中 G-62 已更新为待验收并追加状态轨迹，P-06 提案卷首与 proposal/README.md 已同步标注 P06-2 自检通过待独立验收。
  - impact-predict 补登记了 3 份 P-06 落地前历史探针的预期变化（p29b_spun_write_all_equiv.jn 因内建 FmtError/FmtWrite/Display 落地报 E0317，b2.jn 与 n07_fstring_not_yet.jn 因插值语法落地转通过），impact_scan 预测外变化为 0。
  - 在 jrt.ts/js/gen.ts 与 c99/emit_expr.ts 统一修复了控制流壳（if/match/catch/??）臂产出视图时保留 Temp_stmt 至外层语句末释放，连带根治了 jrt 中 if 臂内 String.from_str().as_str() 的同源 UAF。
  - mut 实参 + 槽内 own 移交按既有调用预约规则（D102）报 E0201_USE_AFTER_OWN，故在 E0106/ 目录补 3 条 E0106 反例（E0106-N108/N109/N110）并按真实诊断码于 E0201/ 补 E0201-N89.jn，T6 同步覆盖 @std_fmt_sink 槽内 mut（E0106）与 own（E0201）。
  - impact-predict 已按返工要求补列入 sound/s01、sound/s02（expected_new_reject）与 sound/s03、neg/lex_n9.jn（expected_other_change），impact_scan 预测外变化为 0；G-62 详情卡已追加返工自检轨迹，保持待验收。
  - 按 RW-4 更新 docs/ledger/compiler.md 中 D480 总览状态为待验收并在状态轨迹追加“→ **已修，待独立验收**”（仅改 D480，未碰其他条目），并在任务日志写明上轮 checkAssign 改动顺手根本修复了基线既有健全性缺陷 D480。
  - 导出副本撤回变异实测 V2（关闭 call.ts#isStdFmtSinkInterp）与 V4（撤回 bind.ts#checkAssign 外层 callReserve 检查）均以退出码 1 立即击杀；impact-predict 补列 s04 及 rework/r01..r04 后 impact_scan 预测外变化为 0。
  - D480 是基线既有缺陷，不计入 soundness_defects：调用实参里的块对同一调用已借出的位置赋值时，检查器漏检。本单已根本修复，并由 E0106-N112～N116 锁住，随本单关闭；复合赋值和下标赋值两种变体已用留出探针 r05 实测修复，但没有单独的门禁语料。
  - 门禁盲区：fuzz 不生成插值串，也不生成实参块内赋值，这两条路径目前只靠 spec_corpus 和 T6 锁住。
  - 32 位 C99 未实测：本机缺 32 位 C 头文件，主控 E48 的 32 位档同样跳过。
  - 两处既有保守口径，不属于本单问题：字段不敏感（mut hd.sb 与读 hd.n 同调用报 E0106）；数组长度位写插值串报 E0344，不报 E0105。
  - 实施方在返工 2 中改写了 D480 总览行的末列处置文字，内容延续、状态轨迹完整；提醒后续只改短状态。
- **流程摩擦（供后续优化流程，共 2 项）**：
  - 【流程摩擦·agy-code·第 0 步：写设计卡】交接单 §1 红线 / 要求物理 0 重叠严禁触碰 compiler/src/fv/** / 实测 compiler/src/fv/vir_lower.ts:362 对 Core.Expr 有无 default 的穷尽 switch，新增 InterpStringExpr 节点必然导致 tsc(E19) 编译失败 / 已按协作规范在第 0 步停单报 NEED_HUMAN 请用户裁定放行 6 行补齐或暂停等待并行批合入
  - 【流程摩擦·agy-code·第 0 步：写设计卡】交接单 §2–§4 编写口径 / 要求以 P-06 v2.2 为权威上位依据但正文摘要多处偏离 / 实核发现在浮点格式、FmtError 变体、Display 方法名、StringBuf 布局与 API、truncate、into_string 回退、Debug 摘要及 error 输出共 8 处与已拍板 P-06 v2.2 矛盾 / 已按 AGENTS.md 铁律 1 逐项举证并在第 0 步停单报 NEED_HUMAN 请用户统一确认口径
<!-- ORCH:END:human_summary -->
