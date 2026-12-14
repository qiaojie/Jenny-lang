# 批次 `B-20261125-s2-3-2-arena-jrt` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261125-s2-3-2a-arena-jrt-runtime | S2.3-2 第 1 单：Arena jrt 运行期语义（BumpArena、全局 ArenaTable、默认轨与 @safe 直访校验、KR 与延迟释放、活跃读写侧表与冲突分流；含两单共用设计卡） | — | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 8/8） | orch/T-20261125-s2-3-2a-arena-jrt-runtime | [交接单](../../../handoff/T-20261125-s2-3-2a-arena-jrt-runtime.md) · [流水](runs/T-20261125-s2-3-2a-arena-jrt-runtime.md) |
| T-20261125-s2-3-2b-arena-elide-diff | S2.3-2 第 2 单：Arena 后端检查消除开关与“开消除 vs 关消除”差分对抗测试（cx01、cx03、T12b、D244 replace、闭包重绑） | T-20261125-s2-3-2a-arena-jrt-runtime | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（`5cef8fef`，2026-11-30 对齐） | orch/T-20261125-s2-3-2b-arena-elide-diff | [交接单](../../../handoff/T-20261125-s2-3-2b-arena-elide-diff.md) · [流水](runs/T-20261125-s2-3-2b-arena-elide-diff.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P01 | T-20261125-s2-3-2a-arena-jrt-runtime | 【流程摩擦·agy-code·第 0 步：写设计卡】编排第 0 步通用提示词要求在任务日志里写设计卡，但本单交接单要求写进两单共用的 docs/plan/s2_ | 低 | 已处理 | [issues/T-20261125-s2-3-2a-arena-jrt-runtime.md](issues/T-20261125-s2-3-2a-arena-jrt-runtime.md) | — |
| P02 | T-20261125-s2-3-2a-arena-jrt-runtime | 【流程摩擦·agy-code·第 0 步：写设计卡】docs/ledger/spec_gap_ledger.md 的既有 §4 统计要求与表格行数一致，但 G- | 低 | 已处理 | [issues/T-20261125-s2-3-2a-arena-jrt-runtime.md](issues/T-20261125-s2-3-2a-arena-jrt-runtime.md) | — |
| P03 | T-20261125-s2-3-2a-arena-jrt-runtime | 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】实施 SOP 规定待裁定项“未决不动相关代码”，G1 也要求“有待裁定项时已得到回复”； | 低 | 已处理 | [issues/T-20261125-s2-3-2a-arena-jrt-runtime.md](issues/T-20261125-s2-3-2a-arena-jrt-runtime.md) | — |
| P04 | T-20261125-s2-3-2a-arena-jrt-runtime | 第 0 步设计卡覆盖面较全：7 条必备失败关闭防线、两张矩阵、反例运行级验证格、26 条 skip 的去向和 12 刀撤：S2.3-2 第 1 单（Arena  | 低 | 已处理 | [issues/T-20261125-s2-3-2a-arena-jrt-runtime.md](issues/T-20261125-s2-3-2a-arena-jrt-runtime.md) | — |
| P05 | T-20261125-s2-3-2a-arena-jrt-runtime | 【流程摩擦·agy-code·编码与自检】清理 26 条 S2.3-2 exec: skip 时发现 E0329-P5/pa/pkg.jni 仅声明 pub f | 低 | 已处理 | [issues/T-20261125-s2-3-2a-arena-jrt-runtime.md](issues/T-20261125-s2-3-2a-arena-jrt-runtime.md) | — |
| P06 | T-20261125-s2-3-2a-arena-jrt-runtime | 【流程摩擦·agy-code·编码与自检】patch_census.py 的 R 列正则 \bR[0-9]+\b 将注释中引用设计卡条款号（R1/R2/R3/R | 低 | 已处理 | [issues/T-20261125-s2-3-2a-arena-jrt-runtime.md](issues/T-20261125-s2-3-2a-arena-jrt-runtime.md) | — |
| P07 | T-20261125-s2-3-2a-arena-jrt-runtime | 主控 fuzz 实测出现健全性缺陷（首轮交实施线自主判断）：主控新种子 20280023 的差分模糊在导出副本上发现健全性缺陷：内存 0 / 类型 1。请先定位 | 高 | 已处理 | [issues/T-20261125-s2-3-2a-arena-jrt-runtime.md](issues/T-20261125-s2-3-2a-arena-jrt-runtime.md) | — |
| P08 | T-20261125-s2-3-2a-arena-jrt-runtime | 已定位主控 fuzz 种子 20280023 的 1 例类型健全性缺陷为 origin/develop 基线既有的静态检：主控新种子 20280023 在本单待 | 高 | 已处理 | [issues/T-20261125-s2-3-2a-arena-jrt-runtime.md](issues/T-20261125-s2-3-2a-arena-jrt-runtime.md) | — |
| P09 | T-20261125-s2-3-2a-arena-jrt-runtime | 【流程摩擦·claude-acceptance·独立复核】The orchestration prompt says to use the facts bloc | 低 | 已处理 | [issues/T-20261125-s2-3-2a-arena-jrt-runtime.md](issues/T-20261125-s2-3-2a-arena-jrt-runtime.md) | — |
| P10 | T-20261125-s2-3-2a-arena-jrt-runtime | 【流程摩擦·claude-acceptance·独立复核】The prompt says to skip the node_modules symlink wh | 低 | 已处理 | [issues/T-20261125-s2-3-2a-arena-jrt-runtime.md](issues/T-20261125-s2-3-2a-arena-jrt-runtime.md) | — |
| P11 | T-20261125-s2-3-2a-arena-jrt-runtime | 【流程摩擦·claude-acceptance·独立复核】Acceptance SOP §4 says to return for rework when a  | 低 | 已处理 | [issues/T-20261125-s2-3-2a-arena-jrt-runtime.md](issues/T-20261125-s2-3-2a-arena-jrt-runtime.md) | — |
| P12 | T-20261125-s2-3-2a-arena-jrt-runtime | 验收第 3 轮仍不通过，自动返工上限 1 轮：已自动返工 2 轮，本轮验收仍要求返工：验收线退回。按设计第 2 轮不通过强制红色熔断，不再自动重试。 | 中 | 已处理 | [issues/T-20261125-s2-3-2a-arena-jrt-runtime.md](issues/T-20261125-s2-3-2a-arena-jrt-runtime.md) | — |
| P13 | T-20261125-s2-3-2a-arena-jrt-runtime | 预演合并冲突：orch/T-20261125-s2-3-2a-arena-jrt-runtime 与最新 origin/develop 预演 --no-ff 合 | 低 | 已处理 | [issues/T-20261125-s2-3-2a-arena-jrt-runtime.md](issues/T-20261125-s2-3-2a-arena-jrt-runtime.md) | — |
| P14 | T-20261125-s2-3-2a-arena-jrt-runtime | 【流程摩擦·claude-acceptance·独立复核】The controller facts block reports '197 files touch | 低 | 已处理 | [issues/T-20261125-s2-3-2a-arena-jrt-runtime.md](issues/T-20261125-s2-3-2a-arena-jrt-runtime.md) | — |
| P15 | T-20261125-s2-3-2a-arena-jrt-runtime | 【流程摩擦·claude-acceptance·独立复核】The orchestrator allocates new fuzz seeds from fuzz | 低 | 已处理 | [issues/T-20261125-s2-3-2a-arena-jrt-runtime.md](issues/T-20261125-s2-3-2a-arena-jrt-runtime.md) | — |
| P16 | T-20261125-s2-3-2b-arena-elide-diff | 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单“要做什么 #4”要求把“默认不消除”列为待裁定，但交接单起草早于第 1 单决策单 | 低 | 已处理 | [issues/T-20261125-s2-3-2b-arena-elide-diff.md](issues/T-20261125-s2-3-2b-arena-elide-diff.md) | — |
| P17 | T-20261125-s2-3-2b-arena-elide-diff | 第 0 步设计卡（共用设计卡 §11 加任务日志）结构合格：单一出口、3 处差距、两类前提判定器、12 条失败关闭防线、：本单是 S2.3-2 第 2 单，任务 | 低 | 已处理 | [issues/T-20261125-s2-3-2b-arena-elide-diff.md](issues/T-20261125-s2-3-2b-arena-elide-diff.md) | — |
| P18 | T-20261125-s2-3-2b-arena-elide-diff | 【流程摩擦·claude-acceptance·独立复核】Neither the handoff nor the implementation SOP requ | 低 | 已处理 | [issues/T-20261125-s2-3-2b-arena-elide-diff.md](issues/T-20261125-s2-3-2b-arena-elide-diff.md) | — |
| P19 | T-20261125-s2-3-2b-arena-elide-diff | 验收线退回：Add FC2-8 control-flow adversarial cases to E41: a kill at the end of a wh | 低 | 已处理 | [issues/T-20261125-s2-3-2b-arena-elide-diff.md](issues/T-20261125-s2-3-2b-arena-elide-diff.md) | — |
<!-- ORCH:END:issues_index -->

### 3. 人工决策记录

<!-- ORCH:BEGIN:decisions_index -->
> 副本。用户裁定以交接单 / 提案附录为准；决策单全文见 decisions/。

| 编号 | 所属任务 | 决策主题 | 状态 | 结论摘要 | 详情 |
| :-- | :-- | :-- | :-- | :-- | :-- |
| Q01 | T-20261125-s2-3-2a-arena-jrt-runtime | 规范裁定：第 0 步设计卡覆盖面较全：7 条必备失败关闭防线、两张矩阵、反例运行级验证格、26 条 skip 的去向和 12 刀撤 | 已拍板 | 选 A：按推荐 | [decisions/T-20261125-s2-3-2a-arena-jrt-runtime_Q1.md](decisions/T-20261125-s2-3-2a-arena-jrt-runtime_Q1.md) |
| Q02 | T-20261125-s2-3-2a-arena-jrt-runtime | 健全性红线：已定位主控 fuzz 种子 20280023 的 1 例类型健全性缺陷为 origin/develop 基线既有的静态检 | 已拍板 | 选 A：继续 | [decisions/T-20261125-s2-3-2a-arena-jrt-runtime_Q2.md](decisions/T-20261125-s2-3-2a-arena-jrt-runtime_Q2.md) |
| Q03 | T-20261125-s2-3-2a-arena-jrt-runtime | 返工上限：验收第 3 轮仍不通过，自动返工上限 1 轮 | 已拍板 | 选 A：按验收三项补锁 | [decisions/T-20261125-s2-3-2a-arena-jrt-runtime_Q3.md](decisions/T-20261125-s2-3-2a-arena-jrt-runtime_Q3.md) |
| Q04 | T-20261125-s2-3-2a-arena-jrt-runtime | 运行异常：预演合并冲突 | 已拍板 | 选 retry：人工 retry | [decisions/T-20261125-s2-3-2a-arena-jrt-runtime_Q4.md](decisions/T-20261125-s2-3-2a-arena-jrt-runtime_Q4.md) |
| Q05 | T-20261125-s2-3-2b-arena-elide-diff | 范围变更：第 0 步设计卡（共用设计卡 §11 加任务日志）结构合格：单一出口、3 处差距、两类前提判定器、12 条失败关闭防线、 | 已拍板 | 选 A：继续 | [decisions/T-20261125-s2-3-2b-arena-elide-diff_Q1.md](decisions/T-20261125-s2-3-2b-arena-elide-diff_Q1.md) |
<!-- ORCH:END:decisions_index -->

---

## 附录：给人看的任务说明与实施过程

> 本附录专门给项目负责人阅读。**附 1** 用人话讲清本批次的目标与方案；**附 2** 由编排器在每完成一步后自动追加人话过程、本地时间与耗时/Token 账单；**附 3** 汇总最终结果与需你留意的事。

### 附 1. 任务目标、背景与实施方案

本批次是 [`S2` 收官总计划](../../../plan/archive/s2_closure_execution_plan.md) Wave 1 的 **`S2.3-2` Arena 运行时**。检查器已经按 P-35 接受 Arena 程序（`S2.3-0`～`S2.3-1d` 已合入），但参考执行 `jrt` 里还完全没有 Arena，这些程序目前一律“不可执行”。本批让它们按规范真正跑起来。

量比较大，拆成两单串行，两单都含**第 0 步先审方案再写**，共用一张结构设计卡 `docs/plan/archive/s2_3_2_arena_jrt_design.md`（参照 `S2.2-3` 句柄运行时的先例）。实施模型 **`gemini-4-neon-high`**，独立验收模型 **`opus-high`**。第 1 单实施时限放宽到 120 分钟，第 2 单 90 分钟，验收都是 60 分钟。基线探针在 [`docs/design/archive/v0.2-acceptance-probes/2026-11-25_s2_3_2_baseline/`](../../../design/archive/v0.2-acceptance-probes/2026-11-25_s2_3_2_baseline/README.md)：4 个探针检查器全部放行，`jrt` 全部拒绝执行。

#### 任务 1：`T-20261125-s2-3-2a-arena-jrt-runtime` —— 让 Arena 程序按规范跑起来

- **要做什么？** 在 `jrt` 里实现 P-35 和 next/04 规定的全部运行期行为：
  - **域与表项：** `BumpArena` 的创建、分配、销毁；全局 `ArenaTable` 表项与代际号，代际号用满就永久退役；
  - **访问校验：** 默认写法 `get()?` 等遇到失效返回 `ArenaError.Invalid`；`@safe` 直接访问遇到失效报 `ARENA_STALE_ACCESS`，并带上 `@safe` 写在哪、理由是什么；
  - **读者计数：** 从 Arena 借出视图期间，域被销毁时块延迟释放；
  - **读写冲突：** 读着一个对象时去写它，默认写法返回 `ArenaError.Borrowed`，`@safe` 直接访问报 `RUNTIME_BORROW_VIOLATION`。读 A 改 B 照常放行。
- **第 0 步重点：**
  - 检查器和 `jrt` 对“哪里是借用、哪里是复制”“`@safe` 管到哪里”的判断只能有一份，不能各写一份；
  - 每个借用在函数的每个出口恰好释放一次，沿用句柄运行时已有的机制；
  - 块释放后，任何绕过校验的访问都要被 `jrt` 当场抓住，这是第 2 单差分测试的前提。
- **做完是什么样？** 语料里 26 条“运行期留 `S2.3-2`”的跳过，除了确实做不了的（依赖 `gc` 运行时、`@tls static` 或 `async`），全部改成真跑并断言精确结果。
- **已知规范出入：** 运行期设计专卷 runtime/03 §1 还是草案，有三处落后于 next/04：表项结构、销毁时有读者改为延迟释放、溢出故障名。本单按 next/04 做；runtime/03 要不要在本单顺手同步，第 0 步列进待裁定。

#### 任务 2：`T-20261125-s2-3-2b-arena-elide-diff` —— 检查消除开关和差分测试

- **要做什么？** 规范允许后端在能证明安全时省掉重复的检查，这是纯优化，不能改变结果。本单给 `jrt` 加一个“省检查”开关，同一批程序开、关各跑一遍，结果必须完全一致。重点盯 P-35 评审时找出的几个容易让优化出错的写法（`cx01`、`cx03`、`T12b`、泛型 `replace`、闭包重绑 `BumpArena`）。
- **怎么证明测试有效？** 故意写三个错误的“省检查”判断，每个都必须被差分测试抓到。
- **消除率** 只报实测，不设门槛。

#### 已确认（2026-11-25）

1. **拆法（已确认按此拆）：** 第 1 单做全部运行期语义，第 2 单做消除开关和差分测试。这样第 1 单结束时 `jrt` 不会出现“能跑但结果不对”的中间状态。也可以合成一单，但第 1 单本身已经偏大。
2. **启动时机（已定并行）：** 与 `B-20261125-s2-wave1b` 并行执行。两批改的代码基本不重叠（那一批改检查器，这一批改 `jrt` 和生成器），台账和回归目录可能要手工合并冲突。

#### 本批次之后

`S2.3-3` Arena 矩阵 / Fuzz / 语料收口（`E0322`～`E0329` 全转运行、绕检反例运行级验证），然后是 `P-26`、`P-29` 和 Wave 1 出口核对。

#### 详细文档链接
- 交接单：[T-20261125-s2-3-2a-arena-jrt-runtime.md](../../../handoff/T-20261125-s2-3-2a-arena-jrt-runtime.md) · [T-20261125-s2-3-2b-arena-elide-diff.md](../../../handoff/T-20261125-s2-3-2b-arena-elide-diff.md)
- 基线探针：[docs/design/archive/v0.2-acceptance-probes/2026-11-25_s2_3_2_baseline/](../../../design/archive/v0.2-acceptance-probes/2026-11-25_s2_3_2_baseline/README.md)
- 依据：[P-35](../../../design/archive/v0.2-working-specs/proposals/brandless_arena_and_safe_direct_access_proposal.md) §7 第 2 步、附录 B；[next/04](../../../design/archive/v0.2-working-specs/specs/next/04_arena.md) §2～§4、§9

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 任务 T-20261125-s2-3-2a-arena-jrt-runtime · S2.3-2 第 1 单：Arena jrt 运行期语义（BumpArena、全局 ArenaTable、默认轨与 @safe 直访校验、KR 与延迟释放、活跃读写侧表与冲突分流；含两单共用设计卡）

#### 步骤 1：第 0 步：触点扫描与设计卡（2026-11-25 18:32:28 +09:00）

- **做了什么**：这一步把 Arena 运行期的整套机制和下一单的消除检查接口一次设计清楚了：把共享分类规则下沉到中立层、运行期和代码发射各自独立成块，避免继续往大文件硬塞，也确保不会引入平行状态表或破坏检查器与运行时的隔离。起点实测确认 4 个基线探针都稳稳失败关闭，26 条暂跳语料里有 1 条其实已经跑通，两处已知规范出入也已核实并登记台账——其中切片下标复制那条只是措辞残留而非语义冲突，无需为它暂停。另外整理了 6 个待确认的小口径并给出默认推荐，现提交给独立核对把关。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 19m22s · 测试耗时 0s · Token 704.1k（in 596.4k / out 107.7k / think 47.7k / cache 6.22M） · 1 轮
- **相关产出**：提交 `4531335c` · [docs/log/tasks/T-20261125-s2-3-2a-arena-jrt-runtime.md](../../../log/tasks/T-20261125-s2-3-2a-arena-jrt-runtime.md)

#### 步骤 2：第 0 步独立核对（NEED_HUMAN）（2026-11-25 18:37:03 +09:00）

- **做了什么**：实施方交来的 Arena 运行期设计卡整体方向对，该覆盖的防线、测试矩阵和撤回变异基本都有，预计也不会改变检查器的任何结论。不过我对着规范和现有代码查出 6 处要改：最要紧的是表项代际号到上限后，规范要求立刻永久退役，设计卡却会再复用一次；另外“借用还是复制”的判定，检查器和生成器实际上各写了一份，没有真正共用。设计卡还留了 6 个待您拍板的小问题，规则要求您答复后才能写代码，所以停下来请您定。我的建议是按推荐意见拍板，再让实施方按 6 条返工清单把设计卡重写一次。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 4m31s · 测试耗时 0s · Token 2.99M（in 50 / out 26.7k / think 17.5k / cache 2.80M） · $2.34 · 28 轮
- **相关产出**：[docs/handoff/T-20261125-s2-3-2a-arena-jrt-runtime.md](../../../handoff/T-20261125-s2-3-2a-arena-jrt-runtime.md)

#### 步骤 3：人工决策 Q1（选 A）（2026-11-25 18:39:08 +09:00）

- **做了什么**：用户拍板选择 A（resume）：按推荐。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261125-s2-3-2-arena-jrt/decisions/T-20261125-s2-3-2a-arena-jrt-runtime_Q1.md](decisions/T-20261125-s2-3-2a-arena-jrt-runtime_Q1.md)

#### 步骤 4：第 0 步：触点扫描与设计卡（2026-11-25 18:51:34 +09:00）

- **做了什么**：本轮把独立核对指出的六项设计缺陷和用户拍板意见全部改到位了：代际号改成先加一再判饱和退役，访问校验严格缩回规范三条并把表项复用与异域注入拆成独立变异格；get() 的借用与复制位分类彻底收拢到中立层同一函数，检查器和生成器强制共用，同时把五种边界写法定死并明确了动态切片元素检查作为唯一不经发射出口且下一单不可消除的例外。另外消除了失败关闭清单的未决项，不改动语料框架以免波及无关测试，把负容量缺口和失败关闭临时措施都登记进台账，也给第一批设了四十分钟超时熔断，现交验收线复核。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 12m23s · 测试耗时 0s · Token 316.5k（in 239.6k / out 76.9k / think 22.2k / cache 3.43M） · 2 轮
- **相关产出**：提交 `97f51ab5` · [docs/log/tasks/T-20261125-s2-3-2a-arena-jrt-runtime.md](../../../log/tasks/T-20261125-s2-3-2a-arena-jrt-runtime.md)

#### 步骤 5：第 0 步独立核对（PASS_WITH_NOTES）（2026-11-25 18:53:05 +09:00）

- **做了什么**：实施方按上轮 6 条意见和您的拍板重写了设计卡：代际号到上限立即永久退役、校验条件和规范逐字一致、借用/复制判定改成检查器和生成器共用同一个函数，切片元素这个特殊情况也写清楚了，所以放行进入编码。复核时发现一处说法与代码不符：设计卡说检查器对“var r = p.get()?”这种写法不加锁、改了也零影响，实际上现在的检查器会加锁。运行期把它当成复制是对的，有规范依据；但交接单规定本单不改检查器的结论，所以补充要求是检查器保持原样、把这处偏严登记台账另行处理，不在本单里顺手改掉。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 1m27s · 测试耗时 0s · Token 1.61M（in 16 / out 8.6k / think 5.4k / cache 1.54M） · $0.96 · 11 轮
- **相关产出**：提交 `eea74741` · [docs/handoff/T-20261125-s2-3-2a-arena-jrt-runtime.md](../../../handoff/T-20261125-s2-3-2a-arena-jrt-runtime.md)

#### 步骤 6：编码与自检（2026-11-25 19:49:31 +09:00）

- **做了什么**：已完成 S2.3-2 第 1 单（Arena jrt 运行期语义）全部编码、测试与文档闭环，自检全部通过，可移交独立验收。主要成果：1) 下沉 @safe 作用域与 Arena 访问分类器到中立层 core/，检查器强制接入且 impact_scan 4605 个可比文件零漂移（按第 0 步核对补充保留 var r = p.get()? 既有偏严 E0202 域锁并登记 D259）；2) 落地完整 Arena 运行期（BumpArena、全局 ArenaTable、LIFO 复用、R1 饱和退役、R2 规范三条件校验、首块侧表与 arena str 负命名空间隔离、KR 延迟释放、零钩子可观测释放、ARENA_STALE_ACCESS 事件、冲突分流、ArenaError 合成方法族与 // TEMP(T14) 负 cap 失败关闭）；3) 落地 ArenaEmitter 单一发射出口（预留 2b 的 ArenaElidePolicy 接口但不实现开关）并清零全部 26 条指向 S2.3-2 的 exec: skip（20 真跑含 W0307-P2 补自由函数 + 5 泛型改标 driver + 1 纯 .jni 外部蓝图无实现体改标非 Arena 跳过）；4) 全量门禁通过：typecheck 0 错、builtins 31/31、jrt_tests 91/91、exec_tests 89/89、spec_corpus run 2013/2013、regress 40/40、--catalog 309/309、docs_audit 0 断链、fuzz(n=3000, seed=2026112503) 健全性缺陷 0/0、12 刀撤回变异 M1–M12 全红、preflight 8/8 PASS。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 56m25s · 测试耗时 0s · Token 1.02M（in 775.0k / out 248.9k / think 62.4k / cache 37.97M） · 3 轮
- **相关产出**：提交 `98ba1268` · [docs/log/tasks/T-20261125-s2-3-2a-arena-jrt-runtime.md](../../../log/tasks/T-20261125-s2-3-2a-arena-jrt-runtime.md) · [docs/handoff/T-20261125-s2-3-2a-arena-jrt-runtime.md](../../../handoff/T-20261125-s2-3-2a-arena-jrt-runtime.md)

#### 步骤 7：主控预检与全量回归（2026-11-25 19:52:12 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（40/40），已推送工作分支 orch/T-20261125-s2-3-2a-arena-jrt-runtime。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 2m38s
- **相关产出**：提交 `6faa8f48`

#### 步骤 8：返工修改（第 1 轮）（待用户裁定）（2026-11-25 19:58:04 +09:00）

- **做了什么**：主控种子 20280023 查出的唯一类型健全性缺陷不是本单引入的：它在基准 origin/develop 上本来就存在，与 Arena 运行期毫无关系。根因是静态类型检查器在处理 null 放进类型集约束泛型形参（如 T: A | B）时漏掉了 D86 已定过的逐候选检查，导致把 null 放进了不可空结构体类型集。我已在临时副本验证补上 6 行逐候选校验就能让 20280023 归零且不破任何既有语料，但修改静态检查器超出本单范围，特停下请您拍板是顺手在本单修掉（推荐），还是单开小单放行本单继续验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 2m52s · 测试耗时 0s · Token 50.1k（in 41.7k / out 8.4k / think 4.3k / cache 3.99M） · 4 轮
- **相关产出**：[docs/log/tasks/T-20261125-s2-3-2a-arena-jrt-runtime.md](../../../log/tasks/T-20261125-s2-3-2a-arena-jrt-runtime.md) · [docs/handoff/T-20261125-s2-3-2a-arena-jrt-runtime.md](../../../handoff/T-20261125-s2-3-2a-arena-jrt-runtime.md)

#### 步骤 9：人工决策 Q2（选 A）（2026-11-25 20:24:28 +09:00）

- **做了什么**：用户拍板选择 A（resume）：继续。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261125-s2-3-2-arena-jrt/decisions/T-20261125-s2-3-2a-arena-jrt-runtime_Q2.md](decisions/T-20261125-s2-3-2a-arena-jrt-runtime_Q2.md)

#### 步骤 10：返工修改（第 2 轮）（2026-11-25 20:32:08 +09:00）

- **做了什么**：按您 Q2 选 A 的拍板，已在本单登记并根本修复了主控种子 20280023 暴露的基线类型健全性缺陷 D260：把类型集约束泛型形参的逐候选检查统一提到了 null 分支之前，让 null 和所有标量字面量走同一套检查，补齐了三条先红后绿的正反例语料（含种子精确复现与混合候选反例，撤回变异 M13 实测变红）。重验全部通过：种子 20280023 健全性缺陷已归零（0 内存 / 0 类型），全量回归 40/40、回测清单与文档审计零问题、preflight 8/8 全通过且对既有 4605 个可比文件零诊断漂移，现已提交可进入独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 7m38s · 测试耗时 0s · Token 74.0k（in 52.3k / out 21.7k / think 5.8k / cache 7.27M） · 5 轮
- **相关产出**：提交 `4c4f60a8` · [docs/log/tasks/T-20261125-s2-3-2a-arena-jrt-runtime.md](../../../log/tasks/T-20261125-s2-3-2a-arena-jrt-runtime.md) · [docs/handoff/T-20261125-s2-3-2a-arena-jrt-runtime.md](../../../handoff/T-20261125-s2-3-2a-arena-jrt-runtime.md)

#### 步骤 11：主控预检与全量回归（2026-11-25 20:34:50 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（40/40），已推送工作分支 orch/T-20261125-s2-3-2a-arena-jrt-runtime。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 2m39s
- **相关产出**：提交 `77e1d5fe`

#### 步骤 12：独立返工复核（REWORK）（2026-11-25 20:51:57 +09:00）

- **做了什么**：This round checked the whole of the first Arena runtime unit (the jrt part) together with the authorized fix for D260 (null slipping into generic type parameters). We ran 76 test programs the implementer had not seen beforehand: local, cross-package, module-qualified, shadowed names, and paired .jni/.jn files. They covered deferred release, conflict handling, invalidation faults and the limit hooks, and every one matched the spec. The fuzz run found no soundness problems. It goes back only because two rules are correct in the code but have no test locking them: "after copying a value out, the temporary borrow ends right away" and "a function call's borrow is released as soon as the call returns". We deliberately broke each rule and every existing test still passed, so a later change could break them unnoticed; unit 2b will edit exactly this code path. Separately, the P-35 status cell in the proposal summary table was overwritten, dropping its earlier "accepted" record, and must be restored. The fix is to add a few tests and restore one line; no runtime code changes.
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 14m4s · 测试耗时 3m1s · Token 15.36M（in 158 / out 76.8k / think 22.8k / cache 15.01M） · $6.74 · 82 轮
- **相关产出**：提交 `6babdb7b` · [docs/tests/2026-11-25_s2_3_2a_arena_jrt_runtime_acceptance_rework.md](../../../tests/2026-11-25_s2_3_2a_arena_jrt_runtime_acceptance_rework.md) · [docs/design/archive/v0.2-acceptance-probes/2026-11-25_s2_3_2a_arena_jrt_runtime_probes/README.md](../../../design/archive/v0.2-acceptance-probes/2026-11-25_s2_3_2a_arena_jrt_runtime_probes/README.md)（共 33 个探针文件） · [docs/handoff/T-20261125-s2-3-2a-arena-jrt-runtime.md](../../../handoff/T-20261125-s2-3-2a-arena-jrt-runtime.md)

#### 步骤 13：人工决策 Q3（选 A）（2026-11-25 20:55:49 +09:00）

- **做了什么**：用户拍板选择 A（resume）：按验收三项补锁。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261125-s2-3-2-arena-jrt/decisions/T-20261125-s2-3-2a-arena-jrt-runtime_Q3.md](decisions/T-20261125-s2-3-2a-arena-jrt-runtime_Q3.md)

#### 步骤 14：返工修改（第 3 轮）（2026-11-25 21:04:28 +09:00）

- **做了什么**：按决策 Q3（选 A）完成全部三项补锁，未改动任何编译器或运行期实现代码、未改动台账、未提前标“已验收”： 1. 在 exec_tests.ts 补锁 V6（@safe 下 val v = *p、return *p、val elem = s[0] 及默认轨 Wrap { n: p.get()? }、o ?? p.get()? 五种复制位之后同对象写成功并断言精确返回值）与 V7（同一语句先后只读/可写调用 p.score() + p.bump()、rd(*p) + inc(mut p.kind)、(*p).score() + (*p).bump()、p.get()?.score() + p.bump() 无假冲突），同时修正 P3 处与两行代码不符的旧注释；导出副本上单独撤回 V6（gen.ts:2914）与 V7（jrt.ts:1054）均实测令 exec_tests.ts 变红。 2. 逐字恢复 docs/design/specs/proposal/README.md 中 P-35 原文（保留 S2.3-1d 已验收报告轨迹），仅在末尾追加本单 S2.3-2a 自检通过待验收状态，并同步回测清单 E20（90 通过）与任务日志/交接单。 3. 全量门禁复跑全部通过（typecheck 0 错误、regress 40/40、--catalog 309/309、docs_audit 0 失效链接、preflight 8/8 PASS、impact_scan 4605 文件零漂移），请安排独立复核。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 8m37s · 测试耗时 0s · Token 165.5k（in 142.7k / out 22.9k / think 5.5k / cache 3.23M） · 6 轮
- **相关产出**：提交 `8e67433a` · [docs/log/tasks/T-20261125-s2-3-2a-arena-jrt-runtime.md](../../../log/tasks/T-20261125-s2-3-2a-arena-jrt-runtime.md) · [docs/handoff/T-20261125-s2-3-2a-arena-jrt-runtime.md](../../../handoff/T-20261125-s2-3-2a-arena-jrt-runtime.md)

#### 步骤 15：主控预检与全量回归（2026-11-25 21:08:14 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（40/40），已推送工作分支 orch/T-20261125-s2-3-2a-arena-jrt-runtime。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 3m43s
- **相关产出**：提交 `19039737`

#### 步骤 16：独立返工复核（PASS_WITH_NOTES）（2026-11-25 21:15:54 +09:00）

- **做了什么**：This round the implementer changed only tests and docs, no compiler code. They added tests for the two rules that had nothing guarding them last time: a value copied out of an arena releases its temporary borrow immediately, and a borrow taken for a function call is released as soon as the call returns. They also restored the P-35 row in the proposal summary table to its original wording. I broke each of those two rules on purpose and the new tests failed right away. Last round's 76 extra test programs still give exactly the same results, and fuzzing found no safety problems. This unit is accepted. A few known follow-ups remain open: D259, G-35 to G-37, and two checker strictness questions.
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 2m33s · 测试耗时 5m5s · Token 3.61M（in 24 / out 10.6k / think 949 / cache 3.57M） · $1.20 · 13 轮
- **相关产出**：提交 `2778e778` · [docs/tests/2026-11-25_s2_3_2a_arena_jrt_runtime_acceptance_rework2.md](../../../tests/2026-11-25_s2_3_2a_arena_jrt_runtime_acceptance_rework2.md) · [docs/handoff/T-20261125-s2-3-2a-arena-jrt-runtime.md](../../../handoff/T-20261125-s2-3-2a-arena-jrt-runtime.md)

#### 步骤 17：合入前门禁（预演合并冲突）（2026-11-25 21:15:56 +09:00）

- **做了什么**：预演合并冲突（2 个文件）
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 1s

#### 步骤 18：人工重试（回到 ACCEPTING）（2026-11-25 21:35:59 +09:00）

- **做了什么**：用户触发 retry，保留现场与 sessionId 回到 ACCEPTING 重试。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261125-s2-3-2-arena-jrt/decisions/T-20261125-s2-3-2a-arena-jrt-runtime_Q4.md](decisions/T-20261125-s2-3-2a-arena-jrt-runtime_Q4.md)

#### 步骤 19：独立返工复核（PASS_WITH_NOTES）（2026-11-25 21:41:51 +09:00）

- **做了什么**：After merging the latest develop, this branch fixed one more pre-existing memory-safety bug: the compiler never checked ownership inside test blocks, so code like moving a value and then reading it again inside a test was accepted silently. Test blocks now get the same checks as normal functions. I wrote test blocks across local code, cross-package calls, module-qualified calls, name shadowing and paired .jni files; all are now caught, while the old code caught none. The Arena runtime work was rechecked after the merge and has not regressed, and the ledger was only appended to (the duplicate number D259 became D261). This unit is accepted.
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 2m45s · 测试耗时 3m4s · Token 4.78M（in 30 / out 14.7k / think 2.2k / cache 4.44M） · $3.83 · 17 轮
- **相关产出**：提交 `268638df` · [docs/tests/2026-11-25_s2_3_2a_arena_jrt_runtime_acceptance_rework3.md](../../../tests/2026-11-25_s2_3_2a_arena_jrt_runtime_acceptance_rework3.md) · [docs/design/archive/v0.2-acceptance-probes/2026-11-25_s2_3_2a_arena_jrt_runtime_probes/README.md](../../../design/archive/v0.2-acceptance-probes/2026-11-25_s2_3_2a_arena_jrt_runtime_probes/README.md)（共 11 个探针文件） · [docs/handoff/T-20261125-s2-3-2a-arena-jrt-runtime.md](../../../handoff/T-20261125-s2-3-2a-arena-jrt-runtime.md)

#### 步骤 20：合入前预演合并门禁（2026-11-25 21:46:33 +09:00）

- **做了什么**：在 orch/T-20261125-s2-3-2a-arena-jrt-runtime 与最新 origin/develop 预演合并副本上跑通 regress --full --with-cli（40/40），已推送终态分支。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 4m38s
- **相关产出**：提交 `9dff4e18`

#### 任务 T-20261125-s2-3-2b-arena-elide-diff · S2.3-2 第 2 单：Arena 后端检查消除开关与“开消除 vs 关消除”差分对抗测试（cx01、cx03、T12b、D244 replace、闭包重绑）

#### 步骤 1：第 0 步：触点扫描与设计卡（2026-11-25 22:17:47 +09:00）

- **做了什么**：这一步把 Arena 检查消除开关和差分对抗测试的完整方案补进了共用设计卡和任务日志，并复跑确认上一单留下的全部 Arena 测试起点全绿。核查上一单预留接口时发现了三处细节要衔接，最关键的一处是“跳过侧表登记”那个此前没启用过的预留分支同时跳过了入口冲突检查和写检查点，如果原样启用会让形参函数在调用方已借用时出现结果分叉，因此把微调该预留分支以及确认默认关闭开关这两项放进了待裁定清单。其余两类消除前提、十二条兜底防线、五组对抗场景的同构变体以及三个故意写错的变异测试都已经定死，现提交给独立核对把关。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 13m42s · 测试耗时 0s · Token 529.4k（in 453.4k / out 76.1k / think 49.8k / cache 5.93M） · 1 轮
- **相关产出**：提交 `fe71dc7d` · [docs/log/tasks/T-20261125-s2-3-2b-arena-elide-diff.md](../../../log/tasks/T-20261125-s2-3-2b-arena-elide-diff.md)

#### 步骤 2：第 0 步独立核对（NEED_HUMAN）（2026-11-25 22:20:52 +09:00）

- **做了什么**：这一步只出了设计方案，还没写代码。方案打算给 jrt 加一个“检查消除”开关，再做开、关两种模式的结果比对测试。我对照代码核过：第 1 单留下的发射出口确实都收在一处，实施方指出的问题也属实。第 1 单预留的“跳过借用登记”分支连入口冲突检查和写检查也一起跳过了，规范只允许省掉登记。所以要修这个分支，就得改第 1 单的运行期文件（约 12 行，默认模式不受影响），交接单规定这种改动要先问您。另外我补了 3 条进入编码前要加上的注意事项，最重要的一条是：用户写的析构钩子要当成函数调用处理。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 3m1s · 测试耗时 0s · Token 956.4k（in 28 / out 17.8k / think 7.5k / cache 839.9k） · $1.31 · 14 轮
- **相关产出**：[docs/handoff/T-20261125-s2-3-2b-arena-elide-diff.md](../../../handoff/T-20261125-s2-3-2b-arena-elide-diff.md)

#### 步骤 3：人工决策 Q1（选 A）（2026-11-25 22:31:13 +09:00）

- **做了什么**：用户拍板选择 A（resume）：继续。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261125-s2-3-2-arena-jrt/decisions/T-20261125-s2-3-2b-arena-elide-diff_Q1.md](decisions/T-20261125-s2-3-2b-arena-elide-diff_Q1.md)

#### 步骤 4：编码与自检（2026-11-25 23:09:03 +09:00）

- **做了什么**：本单已经实现了 Arena 后端的两类冗余检查消除判定器、默认关闭的四层开关，以及覆盖五类对抗写法、析构钩子与全部既有正例的开/关差分对抗测试并纳入回归门禁。按您拍板的方案微调了消除分支，保证入口冲突检查与写检查点始终兜底，同时默认关消除路径零改动。实测全量回归 41 项全绿、新种子三千次模糊测试零缺陷、三组故障变异和两刀撤回变异全部必红，已就绪待独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 37m48s · 测试耗时 0s · Token 667.2k（in 492.4k / out 174.8k / think 45.9k / cache 17.29M） · 2 轮
- **相关产出**：提交 `c07aaa4c` · [docs/log/tasks/T-20261125-s2-3-2b-arena-elide-diff.md](../../../log/tasks/T-20261125-s2-3-2b-arena-elide-diff.md) · [docs/handoff/T-20261125-s2-3-2b-arena-elide-diff.md](../../../handoff/T-20261125-s2-3-2b-arena-elide-diff.md)

#### 步骤 5：主控预检与全量回归（2026-11-25 23:11:51 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（41/41），已推送工作分支 orch/T-20261125-s2-3-2b-arena-elide-diff。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 2m45s
- **相关产出**：提交 `6a29a473`

#### 步骤 6：独立验收（REWORK）（2026-11-25 23:25:49 +09:00）

- **做了什么**：This task adds an optional switch that lets the reference executor skip arena safety checks it can prove redundant, plus a test that runs every case with skipping on and off and compares the results. The implementation is sound: about 40 attack programs of my own, covering evaluation order, loops, branches, aliasing, cross-module and paired-file shapes, all behave the same in both modes, and no safety defects turned up. It goes back for one test gap. If someone later breaks how the checker treats loops and if-branches, no existing gate catches it, even though that break would let the program read freed arena memory. The test cases also need tidying, because almost all of them fail the type checker for missing type annotations. I logged two pre-existing, unrelated bugs, D267 and D268.
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 10m53s · 测试耗时 3m4s · Token 9.00M（in 126 / out 61.9k / think 20.4k / cache 8.73M） · $4.62 · 66 轮
- **相关产出**：提交 `09eda007` · [docs/tests/2026-11-25_s2_3_2b_arena_elide_diff_acceptance.md](../../../tests/2026-11-25_s2_3_2b_arena_elide_diff_acceptance.md) · [docs/design/archive/v0.2-acceptance-probes/2026-11-25_s2_3_2b_arena_elide_diff_acceptance_probes/README.md](../../../design/archive/v0.2-acceptance-probes/2026-11-25_s2_3_2b_arena_elide_diff_acceptance_probes/README.md)（共 53 个探针文件） · [docs/handoff/T-20261125-s2-3-2b-arena-elide-diff.md](../../../handoff/T-20261125-s2-3-2b-arena-elide-diff.md)

#### 步骤 7：返工修改（第 1 轮）（2026-11-25 23:40:26 +09:00）

- **做了什么**：返工两项必改已全部补齐：一是在差分对抗门禁里补上了循环头与分支汇合、内层块析构四类控制流对抗用例及对应显式变异，实测验收报告点名的三刀撤回变异均立刻转红；二是给全部对抗用例补齐了类型标注并去掉了无效释放，加上了自动过检守卫，除唯一受既有基线缺陷阻挡的闭包传播用例列入显式例外名单外，其余五十条对抗用例均零错误过检。全量回归 41 项、目录校验与预检全部通过，待独立复验。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 14m35s · 测试耗时 0s · Token 197.9k（in 142.8k / out 55.1k / think 10.5k / cache 9.58M） · 3 轮
- **相关产出**：提交 `48ee0a23` · [docs/log/tasks/T-20261125-s2-3-2b-arena-elide-diff.md](../../../log/tasks/T-20261125-s2-3-2b-arena-elide-diff.md) · [docs/handoff/T-20261125-s2-3-2b-arena-elide-diff.md](../../../handoff/T-20261125-s2-3-2b-arena-elide-diff.md)

#### 步骤 8：主控预检与全量回归（2026-11-25 23:43:12 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（41/41），已推送工作分支 orch/T-20261125-s2-3-2b-arena-elide-diff。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 2m43s
- **相关产出**：提交 `d0794c5b`

#### 步骤 9：独立返工复核（PASS_WITH_NOTES）（2026-11-25 23:48:25 +09:00）

- **做了什么**：Last round sent this back for two things: no test covered how the checker-skipping logic handles loops and if-branches, and the test programs mostly failed the type checker. Both are fixed. If someone now breaks the loop or branch handling, the gate catches it immediately; I confirmed this by breaking each of the three spots myself. Apart from one known checker crash (D267), every test program now passes the type checker, and a guard keeps it that way. The actual skipping logic is unchanged, no safety defects turned up, and this is accepted; the two unrelated bugs logged last round are still open.
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 2m7s · 测试耗时 3m4s · Token 3.02M（in 26 / out 11.8k / think 1.4k / cache 2.97M） · $1.13 · 14 轮
- **相关产出**：提交 `23a612df` · [docs/design/archive/v0.2-acceptance-probes/2026-11-25_s2_3_2b_arena_elide_diff_acceptance_probes/README.md](../../../design/archive/v0.2-acceptance-probes/2026-11-25_s2_3_2b_arena_elide_diff_acceptance_probes/README.md) · [docs/tests/2026-11-25_s2_3_2b_arena_elide_diff_acceptance_rework.md](../../../tests/2026-11-25_s2_3_2b_arena_elide_diff_acceptance_rework.md) · [docs/handoff/T-20261125-s2-3-2b-arena-elide-diff.md](../../../handoff/T-20261125-s2-3-2b-arena-elide-diff.md)

#### 步骤 10：合入前预演合并门禁（2026-11-25 23:52:41 +09:00）

- **做了什么**：在 orch/T-20261125-s2-3-2b-arena-elide-diff 与最新 origin/develop 预演合并副本上跑通 regress --full --with-cli（41/41），已推送终态分支。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 4m12s
- **相关产出**：提交 `298cdd03`
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261125-s2-3-2a-arena-jrt-runtime · S2.3-2 第 1 单：Arena jrt 运行期语义（BumpArena、全局 ArenaTable、默认轨与 @safe 直访校验、KR 与延迟释放、活跃读写侧表与冲突分流；含两单共用设计卡）

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 2h40m（Agent 2h12m + 测试 27m47s）
- **累计 Token 与费用**：agy 2.33M · claude 28.36M ($15.08)
- **详细文档**：[任务日志](../../../log/tasks/T-20261125-s2-3-2a-arena-jrt-runtime.md) · [交接单](../../../handoff/T-20261125-s2-3-2a-arena-jrt-runtime.md) · [详细流水](runs/T-20261125-s2-3-2a-arena-jrt-runtime.md)
- **需你留意的任务事项（共 14 项）**：
  - 按第 0 步核对补充在 docs/ledger/compiler.md 登记 D259（ownership_checker.ts 对 var r = p.get()? 保留既有偏严 E0202 域锁以锁死本单零漂移，运行期按复制位处理，R3 一致性守卫中逐条声明为唯一合法非对称）
  - T14（BumpArena.new 负 cap 抛 OUT_OF_MEMORY，对应 G-37）已按 Q1 A5(ii) 落地于 compiler/runtime/arena_rt.ts:324，仅 jrt_tests.ts 内部自检覆盖，未写规范锁定语料
  - E0329-P5 因依赖 pa/pkg.jni 无 .jn 实现体改标非 Arena 跳过，gen.ts 同步为纯 .jni 无实现体 impl 方法登记 Unrunnable 桩消除 E23 误报 illtyped；测试实施中由 p1_p2_p5_p8 暴露 arena str 字符区间与同块 chunk.cells 槽号碰撞，已用负命名空间从根源修复
  - 返工按决策 Q2 选 A 登记并根本修复基线既有类型健全性缺陷 D260（literals.ts null 类型集逐候选校验，补 E0345-N321/N322/P84，patch_census 在 literals.ts 上 7 列全 +0），种子 20280023 健全性缺陷由 0/1 降至 0/0
  - 新登记台账（首轮/返工轮 #1 登记，本轮未改台账，供合并与后续排期知情）：D259（ownership_checker.ts 对 var r = p.get()? 偏严 E0202 锁，保持零漂移待后续放宽）、D260（返工轮 #1 经 Q2 授权顺修的基线既有类型健全性缺陷，待验收线关闭）、G-35（runtime/03 §1 留阶段 4）、G-36（next/04 §6.6 措辞残留）、G-37 + T14（BumpArena.new 负 cap 临时措施 OUT_OF_MEMORY 待裁定退役）。
  - 交接给第 2 单 T-20261125-s2-3-2b-arena-elide-diff：next/04 §4.5/§9.2 检查消除与开关差分（ArenaElidePolicy 接口已就位）；T6（gc 属 S2.4）、T7（@tls static）、跨 .await 语法格（v0.4）保持 skip。
  - D259 is still open: the checker over-strictly reports E0202 for `var r = p.get()?`. This unit does not fix it; it needs scheduling.
  - G-35 and G-36 (spec text wording to sync) are pending; G-37 (what a negative cap means for BumpArena.new) awaits a user ruling. The temporary measure T14 has been accepted as a temporary measure and will be retired once G-37 is ruled on.
  - Two checker strictness observations are still unclassified and not in the ledger: `p.get_mut()?.bump()` reports E0106, and `is null` on an arena pointer reports E0345. The baseline behaves the same and the spec doesn't say either way; suggest confirming them in 2b or during S2.3-3's matrix expansion.
  - E0329-P5 (cross-package + alias + @safe) is still exec: skip. That dimension's runtime coverage exists only in the acceptance holdout probes H2/H3, which are not part of the regression gate.
  - During the pre-merge rehearsal this unit also fixed the pre-existing memory-safety bug D262 (ownership checking skipped test-block bodies entirely), authorized when Q4 was handled. After the fix, the test block in library/std/mem/mod.jni gets one new, correct W0203 warning, and that change was predicted.
  - This unit's original ledger number D259 collided with an already-merged entry and was renamed D261 at merge time; earlier acceptance reports and probes that say D259 mean D261. D261 is still open and needs scheduling.
  - G-35 and G-36 are still pending; G-37 awaits a user ruling, and temporary measure T14 retires once it is ruled on.
  - Two checker strictness observations remain unclassified (p.get_mut()?.bump() reports E0106; `is null` on an arena pointer reports E0345), and E0329-P5 is still exec: skip.
- **流程摩擦（供后续优化流程，共 10 项）**：
  - 【流程摩擦·agy-code·第 0 步：写设计卡】编排第 0 步通用提示词要求在任务日志里写设计卡，但本单交接单要求写进两单共用的 docs/plan/archive/s2_3_2_arena_jrt_design.md；我把完整设计卡落盘在交接单指定文件，同时在任务日志里保留核心摘要与 impact-predict 并做双向链接，兼顾两边要求。
  - 【流程摩擦·agy-code·第 0 步：写设计卡】docs/ledger/spec_gap_ledger.md 的既有 §4 统计要求与表格行数一致，但 G-34 落地后统计仍滞留在合计 33；本次登记 G-35/G-36 时一并按表内实际 36 条做了校准并在标题注明。
  - 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】实施 SOP 规定待裁定项“未决不动相关代码”，G1 也要求“有待裁定项时已得到回复”；但编排器第 0 步核对的 PASS / PASS_WITH_NOTES 路径会直接进入编码，没有收用户对设计卡 §10 A1～A6 答复的环节。我改用 NEED_HUMAN，把裁定项和返工清单一并交给用户。
  - 【流程摩擦·agy-code·编码与自检】清理 26 条 S2.3-2 exec: skip 时发现 E0329-P5/pa/pkg.jni 仅声明 pub fn get 无 .jn 实现体（此前被 S2.3-2 skip 掩盖），gen.ts 对无实现体的纯 .jni impl 方法未登记不可执行桩导致 E23 ref_exec 误报类型健全性缺陷（illtyped）；已在 gen.ts 补纯蓝图方法 Unrunnable 桩并将 E0329-P5 按 E0207-P24 惯例标为非 Arena 纯 .jni 蓝图跳过
  - 【流程摩擦·agy-code·编码与自检】patch_census.py 的 R 列正则 \bR[0-9]+\b 将注释中引用设计卡条款号（R1/R2/R3/R4/R5）计入 +13，实际非轮次补丁标记，已在任务日志逐项说明
  - 【流程摩擦·claude-acceptance·独立复核】The orchestration prompt says to use the facts block without re-running anything, but the block has no per-suite counts for jrt_tests, exec_tests or builtins. To check the implementer's numbers I ran those three read-only suites myself; regress, fuzz and impact_scan were not re-run.
  - 【流程摩擦·claude-acceptance·独立复核】The prompt says to skip the node_modules symlink when building a mutation copy, but does not mention that library/ must be copied too. A copy of compiler/ alone made spec_corpus --only falsely report 2 failures; copying the whole export (minus docs/ and node_modules) fixed it.
  - 【流程摩擦·claude-acceptance·独立复核】Acceptance SOP §4 says to return for rework when a mutation survives (missing test), but does not say how that interacts with being in a rework-review round. The previous round was a fuzz auto-reject with no full review, so this is the first full review yet already a rework round. I returned it per SOP with soundness_defects=0 and left any rework-limit decision to the orchestrator.
  - 【流程摩擦·claude-acceptance·独立复核】The controller facts block reports '197 files touched relative to the previous commit', which mixes in changes merged from develop without separating this unit's own changes. To establish this unit's actual change set, I diffed against a copy of the new merge-base myself.
  - 【流程摩擦·claude-acceptance·独立复核】The orchestrator allocates new fuzz seeds from fuzz_seeds.json using only the current branch. Two parallel batches each allocated the same seeds (20280023/20280024), and this only surfaced as a fuzz_seeds.json conflict during the pre-merge rehearsal. This round I used the controller results from seed 20280026 (the next_seed after merging) and did nothing further.

#### T-20261125-s2-3-2b-arena-elide-diff · S2.3-2 第 2 单：Arena 后端检查消除开关与“开消除 vs 关消除”差分对抗测试（cx01、cx03、T12b、D244 replace、闭包重绑）

- **结论**：独立验收与合入前门禁全部通过（自动返工 1 次），分支 `orch/T-20261125-s2-3-2b-arena-elide-diff` 已推送，待你合入 develop。
- **总耗时拆解**：总 1h37m（Agent 1h22m + 测试 15m48s）
- **累计 Token 与费用**：agy 1.39M · claude 12.98M ($7.07)
- **详细文档**：[任务日志](../../../log/tasks/T-20261125-s2-3-2b-arena-elide-diff.md) · [交接单](../../../handoff/T-20261125-s2-3-2b-arena-elide-diff.md) · [详细流水](runs/T-20261125-s2-3-2b-arena-elide-diff.md)
- **需你留意的任务事项（共 11 项）**：
  - 按决策 Q1 B1-A 微调了 arena_rt.ts 中此前零覆盖的 elideBorrow: true 预留分支以保留入口冲突检查与写检查点（默认 elideBorrow: false 语义零改动），并用 6 原语单测锁死。
  - 按第 0 步补充 #1～#4 补齐了用户 fn drop 钩子阻断（含同块 LIFO 声明与子表达式临时值析构）、双点站点键碰撞防线、局部借用绑定逃逸白名单，E41 全程在默认 borrowCap 下运行。
  - 因改动 compiler/tools/regress.ts 新增 E41，按实施 SOP §5 在导出副本跑完了全量 regress --full --with-cli（41/41 + E16x 2088x6 差异 0）。
  - 范围外既有台账（D261、G-35～G-37/T14）及两项检查器偏严观察未触碰，无需更新 R15 台账。
  - E41 新增 verifyCheckGate 过检守卫，51 条对抗用例中 50 条（含 t3_base_closure_rebind_default 与除 D267 外全部 t12b_*、跨模块与 FC2-8 用例）均已通过 jenny check 零错误；仅 t12b_base_default_same 因基线台账 D267（闭包内 expr? 语句触发 TyCoverageError）列入显式 CHECK_EXEMPTIONS，并防陈旧例外。
  - 验收报告三刀撤回变异 MB（WhileStmt）、ME（walkForStmt）、MD（IfExpr 汇合）在导出副本上逐刀复测均使 E41 立即转红（分别检出 1、1、2 处 ARENA_STALE_ACCESS vs UAF 分歧），且新增显式变异 E-M4 纳入常驻自验必抓 4 例。
  - 无需更新 R15 台账（D267 / D268 已由首轮验收线登记，本轮未发现新缺陷）。
  - Ledger entries D267 (using `expr?` as a statement in a closure body crashes the checker) and D268 (jrt silently replaces a user-defined `fn assert` with the builtin; the spec doesn't say whether `assert` is reserved) are still open. E41's t12b_base_default_same is on CHECK_EXEMPTIONS because of D267, so when D267 is fixed the guard will flag that entry as stale and it must be removed.
  - Elision skips checkBorrowCap, so with a lowered arenaBorrowCap the borrow-count-overflow fault will differ between modes. This is the borrow-count elision that next/04 §4.5 allows; E41 only runs at the default cap.
  - After the annotations were added, the measured E41 elision rate moved from ① 31 / ② 11 (131 access points) to ① 30 / ② 12 (139 access points); these are reported as measured, with no threshold.
  - The P-35 front-matter S2.3-2b status line and its row in the proposal summary table now end with "accepted (report 2026-11-25_s2_3_2b_arena_elide_diff_acceptance_rework.md)". The handoff named no ledger entries to close.
- **流程摩擦（供后续优化流程，共 2 项）**：
  - 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单“要做什么 #4”要求把“默认不消除”列为待裁定，但交接单起草早于第 1 单决策单 Q1，A6 已在 2026-11-25 拍板却没回填到本单“用户已定”。实施方只好把已决事项当作 B2 再列一次，验收线按“待裁定非空即 NEED_HUMAN”的规则一并上报，处理办法是在 human_gate 里建议直接确认沿用。
  - 【流程摩擦·claude-acceptance·独立复核】Neither the handoff nor the implementation SOP requires differential or execution adversarial cases to pass `jenny check` first, and `load()` does not run the checker, so 41 of 42 inline cases with E0311 and similar errors got into the gate unnoticed. I had to extract the sources and check them one by one to find this. Suggest the SOP or handoff template require these cases to pass check, with an explicit exception list.
<!-- ORCH:END:human_summary -->
