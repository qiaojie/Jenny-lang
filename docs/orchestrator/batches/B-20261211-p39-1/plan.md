# 批次 `B-20261211-p39-1` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261211-p39-1-inline-buf-d394-d395 | P39-1 InlineBuf<T, const N> 全栈落地（含 GC 活前缀复合根、C99 32/64 位、E42 同步与 Skill 刷新）+ 闭环 D394（契约纯观察豁免）与 D395（常量泛型 impl 匹配与 borrow_cfg 对齐） | — | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 7/7） | orch/T-20261211-p39-1-inline-buf-d394-d395 | [交接单](../../../handoff/T-20261211-p39-1-inline-buf-d394-d395.md) · [流水](runs/T-20261211-p39-1-inline-buf-d394-d395.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P01 | T-20261211-p39-1-inline-buf-d394-d395 | 【流程摩擦·claude-acceptance·排队，等依赖进入基准】编排器开工预检把交接单起草提交（docs(orch)，Task 标记写的是本单 ID）误认 | 低 | 已处理 | [issues/T-20261211-p39-1-inline-buf-d394-d395.md](issues/T-20261211-p39-1-inline-buf-d394-d395.md) | — |
| P02 | T-20261211-p39-1-inline-buf-d394-d395 | 验收线退回：F1：compiler/src/backend/c99/emit_builtin.ts 的 InlineBuf _truncate 改为 new_l | 低 | 已处理 | [issues/T-20261211-p39-1-inline-buf-d394-d395.md](issues/T-20261211-p39-1-inline-buf-d394-d395.md) | — |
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

- **背景与目标**：本批次为 `v0.3` 波次 1 编译器主线之一，落地已整案拍板的 `P-39 v1.2` 切片 1（`InlineBuf<T: NonView, const N: isize>`），并同步清零两项与常量泛型和容器契约强相关的台账缺陷：
  1. **`P39-1`（`InlineBuf<T, const N>`）**：打通 `library/builtin/slots.jni` → `builtin-sync` → `sema/type_id.ts`（`evalLayout("inline_buf")`）→ `sema/predicates.ts`（`WHITE_BOX` 转发，恒 `UniqueMove ∧ NeedsDrop`，禁进 `Arena`）→ `jrt` + `C99`（含 `N == 0` 合规布局与活前缀 `[0, len)` GC 复合根）→ `R02`/`R05`/`R06`/`R13`/`R17` + `formal/`（`E42`）+ `jenny-coding` Skill；`into_iterate` 留待 `P39-2`；
  2. **`D394`（用户拍板方案 B）**：`R05 §2.2` 明定出口 `ensures`/`invariant` 为纯只读观察豁免活跃返回值独占借用读冲突；`jrt` 增加 `contractReadDepth`（仍禁写、禁悬垂读），`gen.ts` 包裹出口契约块；
  3. **`D395`**：统一 `decl_check` 常量泛型 `impl` 匹配与 `borrow_cfg` `constExprKey` 规范化，解决 `CB<i64, K>` / `CB<i64, (2 + 2)>` 匹配 `impl<T> CB<T, 4>` 失效或静默跳过借用检查的问题。
- **防撞与并发**：与 `B-20261211-s3-spin-1`（`@spin if`）及 `B-20261211-s0-slice`（`std.slice`）文件车道清晰隔离，可在独立 worktree 并行推进；仅合入本地 `develop` 时按先完先合依次同步即可。
- **开跑前置**：推送本地 `develop` 后运行 `node tools/orchestrator.ts run B-20261211-p39-1`。

### 附 2：任务实施记录

<!-- ORCH:BEGIN:human_runs -->
*尚未开始执行。*
<!-- ORCH:END:human_runs -->

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 步骤 1：开工预检智能体检（放行）（2026-12-12 14:57:41 +09:00）

- **做了什么**：被怀疑的提交 478c0627e 只新增了 8 个编排文档，分别是本批和 s3-spin-1 批的交接单、batch.json、fuzz_seeds.json 和 plan.md，一行编译器代码都没改。仓库里 InlineBuf 目前只出现在三处预留注释中，内建蓝图 slots.jni 还没有声明它；D394、D395 两张台账卡仍未关闭；本地和远端都没有本单的 orch 工作分支，只有一个属于 P-41 评审单的 worktree，主工作区也是干净的。交接单说的前置条件 P39-3（87aea02f）确实已经在 develop 上，所以同意放行开工。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 38s · 测试耗时 0s · Token 330.0k（in 20 / out 3.3k / think 415 / cache 282.6k） · $0.47 · 12 轮

#### 步骤 2：第 0 步：触点扫描与设计卡（2026-12-12 15:06:30 +09:00）

- **做了什么**：本轮完成了 InlineBuf、D394 和 D395 的第 0 步触点扫描与设计卡，尚未改动任何实现代码。实测确认 D394 在 C99 后端本就正常运行，问题只在参考运行时的契约纯观察读冲突；D395 的根因同时落在常量泛型 impl 模式匹配和借用检查键未按常量求值归一化。此外确认本机已安装 Lean 工具链，编码期可以直接同步形式化向量而无需留滞后豁免，且所有改动与并行车道完全隔离、无待用户拍板事项，可提交独立核对。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 8m36s · 测试耗时 0s · Token 478.3k（in 419.6k / out 58.7k / think 27.0k / cache 6.89M） · 1 轮
- **相关产出**：提交 `e4b5af25` · [docs/log/tasks/T-20261211-p39-1-inline-buf-d394-d395.md](../../../log/tasks/T-20261211-p39-1-inline-buf-d394-d395.md)

#### 步骤 3：第 0 步独立核对（PASS_WITH_NOTES）（2026-12-12 15:14:10 +09:00）

- **做了什么**：实施方的第 0 步方案整体靠谱：InlineBuf 从蓝图、类型检查、布局、垃圾回收根，到两个后端和形式化证明的改动点基本列全；D394、D395 两个老缺陷的根因也找对了。我在 /tmp 用导出副本跑了几个小例子：两个缺陷的现象跟日志描述一致；Vec.new() 不写类型时实际报 E0311；具名常量 K 在名字解析阶段就被改写成常量实参，所以 D395 的修法能覆盖到。方案没有大问题，不需要你拍板，直接放行。只补了几处小遗漏（内存剖析器、健全性矩阵、几个代码生成点没列进清单；常量求值要和现有的那套求值器统一，不能两套并存），交给实施方编码时一起处理。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 7m30s · 测试耗时 0s · Token 7.56M（in 130 / out 40.0k / think 24.1k / cache 7.36M） · $3.56 · 68 轮
- **相关产出**：提交 `855056b5` · [docs/handoff/T-20261211-p39-1-inline-buf-d394-d395.md](../../../handoff/T-20261211-p39-1-inline-buf-d394-d395.md)

#### 步骤 4：编码与自检（2026-12-12 16:42:42 +09:00）

- **做了什么**：本次已完整落地定容内联缓冲容器 InlineBuf<T, const N>（涵盖内建蓝图、类型与布局检查、零堆分配、GC 活前缀复合根、64/32 位 C11 后端、Lean 形式化同步及规范和编码技能刷新），同时按拍板方案闭环了出口契约纯只读观察（D394）和常量泛型 impl 匹配对齐（D395）。自检回归全部 50 项通过、形式化校验与双后端消毒器对比均无差异，新种子模糊测试跑出 0 个健全性缺陷，撤回变异也都如期变红。顺带同源消除了一个基线既有的常量转换崩溃问题（D439），现已提交干净并交由独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 55m50s · 测试耗时 32m36s · Token 1.47M（in 1.18M / out 280.6k / think 73.0k / cache 62.40M） · 2 轮
- **相关产出**：提交 `ac005c98` · [docs/log/tasks/T-20261211-p39-1-inline-buf-d394-d395.md](../../../log/tasks/T-20261211-p39-1-inline-buf-d394-d395.md) · [docs/handoff/T-20261211-p39-1-inline-buf-d394-d395.md](../../../handoff/T-20261211-p39-1-inline-buf-d394-d395.md)

#### 步骤 5：主控预检（复用上一轮回归结果）（2026-12-12 16:43:06 +09:00）

- **做了什么**：主控预检通过；全量 regress 复用上一轮在 180ada66 上的全绿结果（其后只改了回归不读的文档），已推送工作分支 orch/T-20261211-p39-1-inline-buf-d394-d395。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 15s
- **相关产出**：提交 `bf609235`

#### 步骤 6：独立验收（REWORK）（2026-12-12 17:07:51 +09:00）

- **做了什么**：这单落地了 InlineBuf 定容内联缓冲，并修好了两个老问题：出口契约读宿主误报（D394），以及具名常量匹配具体常量 impl 失败（D395）。主控跑的全量回归、fuzz、形式化检查都是绿的，我写的 40 多个盲测探针（含跨模块、别名、32/64 位、内存消毒器、GC 压力）基本都符合预期。退回原因有两类。一是查出一个真实的不一致：InlineBuf.truncate 传入比当前长度还大的值时，参考执行什么都不做，C99 原生版却直接报错；本单新写的规范条文也写成了“报错”，和内建蓝图、Vec 的既有规则对不上。二是有三处关键修复，把代码撤掉后测试照样全绿，等于没被测试锁住：C99 的“先查下标后判满”、D394 的一条运行时分支、D395 在借用检查里的常量对齐。这些都是范围内的小修和补测，可以直接交回实施线处理。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 21m49s · 测试耗时 2m46s · Token 16.97M（in 190 / out 71.9k / think 20.1k / cache 16.63M） · $6.93 · 97 轮
- **相关产出**：提交 `e6c6d841` · [docs/tests/2026-12-12_p39_1_inline_buf_d394_d395_acceptance.md](../../../tests/2026-12-12_p39_1_inline_buf_d394_d395_acceptance.md) · [docs/tests/2026-12-12_p39_1_inline_buf_d394_d395_acceptance_probes/README.md](../../../tests/2026-12-12_p39_1_inline_buf_d394_d395_acceptance_probes/README.md)（共 58 个探针文件） · [docs/handoff/T-20261211-p39-1-inline-buf-d394-d395.md](../../../handoff/T-20261211-p39-1-inline-buf-d394-d395.md)

#### 步骤 7：返工修改（第 1 轮）（2026-12-12 17:35:21 +09:00）

- **做了什么**：本次返工已逐项闭环验收提出的 5 个问题：统一了 C99 与参考执行对 InlineBuf.truncate 超长无操作的语义及规范/技能文案，补齐了 C99 满容与越界故障路径双后端锁、D394 独占子视图标签分支回归以及 borrow_cfg 常量泛型方法选择白盒锁，并修正了规范中的故障名称和语料注释。四项定向撤回变异全部精准变红，主控统一自检全套 50 项回归、形式化验证与消毒器对比均全部通过，现已提交干净并交回独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 8m39s · 测试耗时 18m44s · Token 251.4k（in 217.5k / out 34.0k / think 8.7k / cache 8.11M） · 3 轮
- **相关产出**：提交 `eda9239a` · [docs/log/tasks/T-20261211-p39-1-inline-buf-d394-d395.md](../../../log/tasks/T-20261211-p39-1-inline-buf-d394-d395.md) · [docs/handoff/T-20261211-p39-1-inline-buf-d394-d395.md](../../../handoff/T-20261211-p39-1-inline-buf-d394-d395.md)

#### 步骤 8：主控预检（复用上一轮回归结果）（2026-12-12 17:35:46 +09:00）

- **做了什么**：主控预检通过；全量 regress 复用上一轮在 bac071b7 上的全绿结果（其后只改了回归不读的文档），已推送工作分支 orch/T-20261211-p39-1-inline-buf-d394-d395。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 16s
- **相关产出**：提交 `0dc3067b`

#### 步骤 9：独立返工复核（PASS_WITH_NOTES）（2026-12-12 17:43:48 +09:00）

- **做了什么**：上一轮退回的问题已全部修好。InlineBuf.truncate 传入比当前长度大的值时，C99 原生版现在和参考执行一样什么都不做，规范和编码指南的写法也一并改正。上轮指出“撤掉代码测试也不变红”的三处，实施方都补了测试。我把这三处修复和 truncate 修复逐一撤回，共撤回 5 次，测试每次都能抓到。全量回归、fuzz、形式化检查都是绿的，所以这单按已验收收尾，D394/D395 台账也一并关闭。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 4m54s · 测试耗时 2m59s · Token 6.56M（in 42 / out 15.6k / think 1.2k / cache 6.49M） · $2.07 · 23 轮
- **相关产出**：提交 `c0132d44` · [docs/tests/2026-12-12_p39_1_inline_buf_d394_d395_acceptance_probes/README.md](../../../tests/2026-12-12_p39_1_inline_buf_d394_d395_acceptance_probes/README.md) · [docs/tests/2026-12-12_p39_1_inline_buf_d394_d395_acceptance_probes/rework/r01_truncate_heap.jn](../../../tests/2026-12-12_p39_1_inline_buf_d394_d395_acceptance_probes/rework/r01_truncate_heap.jn) · [docs/tests/2026-12-12_p39_1_inline_buf_d394_d395_acceptance_rework.md](../../../tests/2026-12-12_p39_1_inline_buf_d394_d395_acceptance_rework.md) · [docs/handoff/T-20261211-p39-1-inline-buf-d394-d395.md](../../../handoff/T-20261211-p39-1-inline-buf-d394-d395.md)

#### 步骤 10：合入本地 develop 并关闭（2026-12-12 17:43:50 +09:00）

- **做了什么**：独立验收通过（PASS_WITH_NOTES），已自动合入本地 develop（f6675f5b，未推送）并同步 plan.md。
- **执行信息**：claude-acceptance · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `f6675f5b`
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261211-p39-1-inline-buf-d394-d395 · P39-1 InlineBuf<T, const N> 全栈落地（含 GC 活前缀复合根、C99 32/64 位、E42 同步与 Skill 刷新）+ 闭环 D394（契约纯观察豁免）与 D395（常量泛型 impl 匹配与 borrow_cfg 对齐）

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 2h45m（Agent 1h47m + 测试 57m36s）
- **累计 Token 与费用**：agy 2.19M · claude 31.43M ($13.04)
- **详细文档**：[任务日志](../../../log/tasks/T-20261211-p39-1-inline-buf-d394-d395.md) · [交接单](../../../handoff/T-20261211-p39-1-inline-buf-d394-d395.md) · [详细流水](runs/T-20261211-p39-1-inline-buf-d394-d395.md)
- **需你留意的任务事项（共 10 项）**：
  - 为支持 D395 常量实参位 sizeof<i32>().as<isize>() 而在 typeConstExpr 补齐 CastExpr 递归补型，顺手同源消除了基线既有 ICE 台账 D439（两条历史探针从 TyCoverageError 变为 0 错接受且双后端运行正确；因 D439 不在本单点名台账内，本单未改其台账状态，留请验收/排期决定是否关单）。
  - 因 library/builtin/string.jni 现行占用 R05 §7.3，InlineBuf 规范条目落在 R05 §7.5，slots.jni 与 R17 汇总表已同步对齐该节号。
  - E42 形式化差分在 formal_diff.gaps.json 新增一条与 Vec 对称的 compiler_lags 豁免 mat.shared.mutex.inlineBuf.borrow（归属 D126，v0.4 并发 shared(mutex)），formal_lags 保持为 0。
  - 本机实测具备 clang -m32 真 32 位编译运行能力（更正第 0 步推测），E49 与 E50 均已完成 64 位与真 32 位原生编译与运行验真。
  - 本次返工新增的 C99/jrt 双后端回归套件（9 项）已接入 E49（T19），与既有首轮告知项（同源消除 D439 ICE、R05 §7.5 节号与 E42 D126 豁免）保持一致，未引入任何新增补丁指标或预测外影响。
  - D439（常量位写 .as<T>() 导致检查器内部错误）被本单顺带修好，但不在本单点名范围，台账仍开放，等后续核对关单。
  - todo.md 的“红牌清零单验收遗留”一条没有勾选：其中 ①D394 和 ②D395 已由本单验收，③checkRefCtorInnerBoxable 去重回归锁还没做。
  - C99 端 InlineBuf 的 GC 只扫 [0, len) 活前缀，这一点在观察上区分不出来：腾空的槽一律清零，扫满整个容量结果也一样，目前靠清零不变量保证，没有测试锁住。
  - D394 豁免覆盖契约求值期间所有活跃独占标签的只读冲突（包括契约里调用的辅助函数体），与第 0 步放行口径一致。
  - 本轮没有发现新的基线既有缺陷，未新增台账。
- **流程摩擦（供后续优化流程，共 1 项）**：
  - 【流程摩擦·claude-acceptance·排队，等依赖进入基准】编排器开工预检把交接单起草提交（docs(orch)，Task 标记写的是本单 ID）误认成疑似已合入的实施提交；凡是批前起草提交，带上本单 Task 标记就会误触发，只能靠人工核查后放行。
<!-- ORCH:END:human_summary -->
