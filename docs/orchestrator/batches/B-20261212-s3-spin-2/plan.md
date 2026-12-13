# 批次 `B-20261212-s3-spin-2` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261212-s3-spin-2-generic-pred-mask | P-30 切片 2：普通泛型 10 项闭合内建谓词 @spin if T is <Pred>、分支所有权精化与 JnTypeDict.pred_mask（jrt/C99 双端等价） | — | agy-code → claude-acceptance | 实施中 | 待验收 | 独立验收与对齐基准（进度 5/7） | orch/T-20261212-s3-spin-2-generic-pred-mask | [交接单](../../../handoff/T-20261212-s3-spin-2-generic-pred-mask.md) · [流水](runs/T-20261212-s3-spin-2-generic-pred-mask.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P01 | T-20261212-s3-spin-2-generic-pred-mask | 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单 §4.2 要求 E50 做 jrt↔C99 的 64 位加 32 位全矩阵差分， | 低 | 已处理 | [issues/T-20261212-s3-spin-2-generic-pred-mask.md](issues/T-20261212-s3-spin-2-generic-pred-mask.md) | — |
| P02 | T-20261212-s3-spin-2-generic-pred-mask | 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单 §2.3 第 3 条要求“发射 jn_type_dict_t 静态初始化器时填入 | 低 | 已处理 | [issues/T-20261212-s3-spin-2-generic-pred-mask.md](issues/T-20261212-s3-spin-2-generic-pred-mask.md) | — |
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

- **背景与目标**：本批次为 `P-30 v2` 元编程主线第 2 刀（`S3-Spin-2`），紧接已验收合入的 `S3-Spin-1` 与 `P39-1`，为 `std.collections` / `std.slice` 的 `TrivialCopy`/`SharedValue`/`NeedsDrop`/`GcTrace` 底层分流铺平基座，并紧接着解锁 `S3-Spin-3`（`const fn`）：
  1. **普通泛型 10 项闭合内建谓词 `@spin if T is <Pred>`（模式 I）**：覆盖 `TrivialCopy` / `UniqueMove` / `SharedValue` / `NeedsDrop` / `GcTrace`（`MayContainStrongGc`）/ `Send` / `Sync` / `ArenaStorable` / `TreeOnly` / `DomainBound`，支持与平台 `spin.*` 混写时的短路部分求值，拦截普通泛型中的 `T is Concrete / UserTrait`（`E0344`）；
  2. **定义处双分支全检与分支所有权精化**：值位置强制要求 `else` 且分支类型合一；在 `T is TrivialCopy` / `T is SharedValue` 成立分支内精化复制语义，汇合点按 $\sigma_{\text{then}} \sqcup \sigma_{\text{else}}$ 合并（严守 L0 Soundness）；
  3. **`JnTypeDict` 十一元组（槽 10 `pred_mask: u32`）零膨胀与双后端等价**：`runtime/c99/rt_core.h` 追加 `uint32_t pred_mask` 维持 64 位 `80B` / 32 位 `56B` 零膨胀（`offsetof == 76 / 52`），`jrt` 字典路径按位掩码分支、C99 单态化路径编译期折叠死分支，经 `E48`/`E49`/`E50` 双后端全量差分验真。
- **防撞与并发**：占车道 C（不改 `R14`/`R15`/`R16`/`*-sync`/`library/builtin/*.jni`/`frontend/`），与并发批次 `B-20261212-fvm-1`（车道 B）真值源与热区完全解耦，可并行派发。
- **开跑前置**：推送本地 `develop` 后运行 `node tools/orchestrator.ts run B-20261212-s3-spin-2`。

### 附 2：任务实施记录

<!-- ORCH:BEGIN:human_runs -->
*尚未开始执行。*
<!-- ORCH:END:human_runs -->

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 步骤 1：第 0 步：触点扫描与设计卡（2026-12-13 12:09:02 +09:00）

- **做了什么**：这一步只做开工前摸底和方案定稿，没有改一行业务代码。我们把普通泛型 10 项内建谓词的裁剪、类型检查、分支所有权放行，以及双后端 10 位掩码对齐的全部链路都盘清了，顺带提前揪出两处基线隐患：JS 字典生成漏了原生指针类型，以及 GC 安全点判断会跳过条件块内部。另外确认了两个老探针写的是静态常量条件、按现行规范本就会裁掉死分支，并锁死了与并行任务完全不撞车的修改边界，设计卡已落盘提交，可以进入核对。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 10m13s · 测试耗时 0s · Token 539.6k（in 477.6k / out 62.1k / think 32.4k / cache 13.55M） · 1 轮
- **相关产出**：提交 `46eec2d9` · [docs/log/tasks/T-20261212-s3-spin-2-generic-pred-mask.md](../../../log/tasks/T-20261212-s3-spin-2-generic-pred-mask.md)

#### 步骤 2：第 0 步独立核对（PASS_WITH_NOTES）（2026-12-13 12:17:17 +09:00）

- **做了什么**：这张单要开放普通泛型函数里的 `@spin if T is <内建谓词>`：在 TrivialCopy 或 SharedValue 分支里允许多次复制泛型值，同时给类型字典加一个 10 位谓词掩码，jrt 和 C99 两个后端要结果一致。实施方的方案路子是对的：掩码只在一处计算、两个后端共用；防线清单齐全；影响面预测和现有语料对得上；也没有需要您拍板的事项，所以放行进入编码。我补了几条要求，主要四点：一是“谓词 && false”这类右侧常量不能自作主张裁掉分支，要按规范写明的四条短路规则来；二是 C99 后端只输出选中分支时，汇合点该做的析构不能漏；三是几个降级遍历器不能把条件里的类型名 T 当成变量处理；四是 32 位原生差分在这台 aarch64 机器上跑不了，要如实写成“未覆盖”，不能当作已覆盖。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 8m7s · 测试耗时 0s · Token 5.37M（in 96 / out 49.7k / think 30.7k / cache 5.15M） · $3.44 · 49 轮
- **相关产出**：提交 `bdbfe9cf` · [docs/handoff/T-20261212-s3-spin-2-generic-pred-mask.md](../../../handoff/T-20261212-s3-spin-2-generic-pred-mask.md)

#### 步骤 3：编码与自检（2026-12-13 13:52:34 +09:00）

- **做了什么**：已落地普通泛型 10 项闭合内建谓词 @spin if 分支编译、按声音德摩根规则驱动的分支所有权精化，以及 32/64 位零膨胀的运行时字典位图槽，jrt 与 C99 单态化双后端行为对齐且 C99 死分支已完全消除。全套自检、50 项全量回归、语料交叉校验、新种子模糊测试和 6 项撤回变异全部通过，无预测外影响与健全性缺陷。扫描中发现的 3 个范围外既有边界（非 Copy 谓词分支约束下推、语句级 @safe 嵌套对齐与运行时 handle/borrow 名称回落）已按规范登记为台账 D468/D469/D470 留待后续跟进，现已提交并准备进入独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 44m4s · 测试耗时 51m7s · Token 1.30M（in 1.10M / out 195.4k / think 52.3k / cache 58.88M） · 2 轮
- **相关产出**：提交 `598ed818` · [docs/log/tasks/T-20261212-s3-spin-2-generic-pred-mask.md](../../../log/tasks/T-20261212-s3-spin-2-generic-pred-mask.md) · [docs/handoff/T-20261212-s3-spin-2-generic-pred-mask.md](../../../handoff/T-20261212-s3-spin-2-generic-pred-mask.md)

#### 步骤 4：主控预检（复用上一轮回归结果）（2026-12-13 13:53:53 +09:00）

- **做了什么**：主控预检通过；全量 regress 复用上一轮在 38278bfa 上的全绿结果（其后只改了回归不读的文档），已推送工作分支 orch/T-20261212-s3-spin-2-generic-pred-mask。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 1m12s
- **相关产出**：提交 `4ddfd401`
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261212-s3-spin-2-generic-pred-mask · P-30 切片 2：普通泛型 10 项闭合内建谓词 @spin if T is <Pred>、分支所有权精化与 JnTypeDict.pred_mask（jrt/C99 双端等价）

- **结论**：进行中（当前阶段：独立验收与对齐基准）。
- **总耗时拆解**：总 1h54m（Agent 1h2m + 测试 52m19s）
- **累计 Token 与费用**：agy 1.84M · claude 5.37M ($3.44)
- **详细文档**：[任务日志](../../../log/tasks/T-20261212-s3-spin-2-generic-pred-mask.md) · [交接单](../../../handoff/T-20261212-s3-spin-2-generic-pred-mask.md) · [详细流水](runs/T-20261212-s3-spin-2-generic-pred-mask.md)
- **需你留意的任务事项（共 5 项）**：
  - 新领号并登记 3 条后续台账到 docs/ledger/compiler.md：D468（decl_check 在 ArenaStorable/Send/Sync 分支内暂未下推约束精化）、D469（core/safe_scope.ts 对语句级 @safe @spin if 与普通 if 校验口径未对齐）、D470（jrt.ts nameStorage 暂缺 handle(own)/borrow 显式分支）。
  - 按第 0 步核对确认项 4 实施了 §4.3 同源连带修复：compiler/src/backend/js/gen.ts dictCode 补齐 raw 载体字典发射，runtime/jrt.ts nameStorage 显式处理 raw。
  - 因前端 rd_parser.ts 属车道 C 只读红线，Self is TrivialCopy 在解析期以 E0105 失败关闭，self is TrivialCopy 与具体结构体名 S is TrivialCopy 按预期报 E0344，已在 spin_if_tests.ts 中分别锁死。
  - 本执行宿主实测为 Linux x86_64 且具备完整 -m32 交叉工具链（bits32_native=NATIVE_OK），E48/E49/E50 的 64 位与 32 位原生双档均已实测通过（更正第 0 步沿用 MEMORY.md §5 对 aarch64 宿主的假设）。
  - 现行 C99 后端采用全单态化策略，不存在 jn_type_dict_t 静态初始化器发射点，槽 10（pred_mask，64 位偏移 76/总宽 80B、32 位偏移 52/总宽 56B）由 rt_core.h、test_rt_core.c 与 layout.ts 双档静态断言和单测锁死。
- **流程摩擦（供后续优化流程，共 2 项）**：
  - 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单 §4.2 要求 E50 做 jrt↔C99 的 64 位加 32 位全矩阵差分，但编排运行的 Linux aarch64 宿主没有 32 位工具链（MEMORY.md §5 有记录），c99_diff --bits32 在此宿主上会严格失败关闭。实施方只能在设计卡里自行改为间接验证。我在 step0_notes 里要求写成“未覆盖（环境限制）”，交 ACCEPTING 阶段决定补测还是豁免。
  - 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单 §2.3 第 3 条要求“发射 jn_type_dict_t 静态初始化器时填入 .pred_mask”，§4.2 又把 p03/p04 当作泛型双检探针，两处都和现行代码或探针内容对不上。说明交接单起草时没有对照基线核对，只能由第 0 步核对按铁律 1 逐条裁断后放行。
<!-- ORCH:END:human_summary -->
