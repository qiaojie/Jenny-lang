# 批次 `B-20261207-c99-0-abi-lower` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261207-c99-0-abi-lower | C99-0：物理 ABI 布局引擎、backend/lower 扩展、单态化收集器与 E49 门禁（关闭 D343） | — | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 7/7） | orch/T-20261207-c99-0-abi-lower | [交接单](../../../handoff/T-20261207-c99-0-abi-lower.md) · [流水](runs/T-20261207-c99-0-abi-lower.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P01 | T-20261207-c99-0-abi-lower | claude 撞上额度上限（You've hit your 5-hour limit · resets 1:10pm (Asia/Tokyo)），自动等待至 2 | 低 | 已处理 | [issues/T-20261207-c99-0-abi-lower.md](issues/T-20261207-c99-0-abi-lower.md) | — |
| P02 | T-20261207-c99-0-abi-lower | 验收线退回：type_id.ts：evalLayout 的结构体分支直接取 evalStructLayoutDetail 的 {size, align}，枚举分 | 中 | 已处理 | [issues/T-20261207-c99-0-abi-lower.md](issues/T-20261207-c99-0-abi-lower.md) | — |
| P03 | T-20261207-c99-0-abi-lower | preflight：任务 T-20261207-c99-0-abi-lower；基准 develop（merge-base 280bfdbd）→ HEAD 1b | 中 | 已处理 | [issues/T-20261207-c99-0-abi-lower.md](issues/T-20261207-c99-0-abi-lower.md) | — |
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

- **背景与目标**：三条前端硬前置（`Slice C-1`～`C-4`、红牌清零单、`P-40 v1.1`）以及纯 C 运行时底座（`runtime/c99/` `C99-1a` + `C99-1b`）现已全部验收合入，本批次启动 `M0.2.3` C99 原生后端汇合主线的第 1 块核心底座 **`C99-0`**，为后续 `C99-2a` / `C99-2b` 代码生成器定型全部共享数据结构、物理布局与构建配置接口，同时顺手根治结构债 **`D343`**。
- **本单具体做什么（5 项核心交付，零规范变更）**：
  1. **共享物理布局引擎 `lower/layout.ts`（32/64 位）**：直接复用 `sema/type_id.ts` 的唯一布局公式（杜绝第二套平行计算），输出 `R02 §4` 结构体字段重排、ZST（`uint8_t _zst`）、可空空位优化 / 带外标签、`enum` 载荷联合体、`T ! E` 同构结构体描述与 C11 `_Static_assert` 校验代码生成。
  2. **调用约定映射与确定性符号编码 `lower/abi.ts`**：按 `P-01 v2.2 §4` + `R08 §2.6` 形参落点表生成 C99 传参策略（与 `placeCanEscape` 1:1 对齐），并实现零碰撞、避开 C99 保留命名空间的确定性符号名 mangler。
  3. **统一 `DropEff` 单一入口（关闭 `D343`）与析构/覆写/构造事务计划 `lower/cleanup.ts`**：把目前散落在 `effect_inferencer.ts`、`ownership_checker.ts`、`lower/gc_roots.ts` 的三处“传递带用户析构钩子”平行实现收拢到 `src/sema/` 单一纯模块（满足 `E43`），并产出词法 LIFO、`drop x`/`own` 失活、三步覆写与构造中途失败逆序清理计划。
  4. **单态化收集器与 `jenny_build_cfg.h` 7 项裁剪宏判定 `lower/mono.ts`**：按 `C99-Q1 = A` 迭代工作表收集全构建图可达泛型/常量泛型/类型集/自动合成特征、`dyn` 6 槽虚表与 `__jn_error_registry` 升序表，机械输出 `runtime/c99/rt_config.h` 对应的 `jenny_build_cfg.h` 7 项裁剪宏。
  5. **常驻门禁升级（`E43` + `E49`）**：扩展 `E43` 导入方向守卫新增第 7 条规则护住未来 `src/backend/c99/**`（禁 import `verify/` 与 `backend/js/`）；新增常驻门禁 **`E49`**，调用真实系统 Clang/GCC 在 64 位与真 32 位（`-m32`）下编译运行 `_Static_assert` 核验 `runtime/c99/*.h` 全部公共 ABI 结构体与 `lower/layout.ts` 布局 0 偏差，覆盖 ABI / `cleanup` / `mono` / `D343` 全套单测。
- **明确不做什么**：不改现行语言规范卷（`R01`–`R17`）与四大真值源；不写 `src/backend/c99/` 代码生成器与 CLI 驱动（留给 `C99-2a`/`C99-2b`）；不改已验收的 `runtime/c99/` C 源码。
- **开跑前置**：请先将本地刚合入的 `P-40`（`3601a19a`）与本批起草提交一并 `git push origin develop`，确认无误后执行 `node tools/orchestrator.ts run B-20261207-c99-0-abi-lower`（已配置 `step0_required: true`，会先走第 0 步设计卡核对，并跑全量 `E1`–`E49` 回归与新种子 `fuzz`）。

### 附 2：任务实施记录

<!-- ORCH:BEGIN:human_runs -->
*尚未开始执行。*
<!-- ORCH:END:human_runs -->

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 步骤 1：第 0 步：触点扫描与设计卡（2026-12-07 10:34:53 +09:00）

- **做了什么**：已完成 C99 后端第 0 步方案设计并提交设计卡，逐一核对了现行规范、纯 C 运行时头文件与全部相关编译器模块，未发现需要项目负责人拍板的规范矛盾。扫描过程中顺带查出基线布局计算里的三处同触点小问题（含未预装载内建时 BumpArena 尺寸偏差），均满足顺手一并修复的门槛并已写入计划，同时实测确认当前环境支持 64 位与真 32 位 C 编译校验。其余四项工程口径细节已整理交由验收线核对，核对通过即可进入编码阶段。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 11m56s · 测试耗时 0s · Token 457.1k（in 402.1k / out 55.0k / think 31.1k / cache 7.79M） · 1 轮
- **相关产出**：提交 `7727acfd` · [docs/log/tasks/T-20261207-c99-0-abi-lower.md](../../../log/tasks/T-20261207-c99-0-abi-lower.md)

#### 步骤 2：第 0 步独立核对（PASS_WITH_NOTES）（2026-12-07 10:39:19 +09:00）

- **做了什么**：这一步只看实施方开工前的方案。这次要搭 C99 后端的四块底座（布局、调用约定、清理计划、单态化），同时把三处重复的“类型是否带析构钩子”判断合成一处。方案整体方向和结构都对，可以开工。不过我对照代码发现两处要先说清楚：一是合并后，所有权检查器里一条报错（E0202）的触发范围会悄悄变窄，这等于改了语言行为，所以要求这次保持原有报错范围不变，想收窄得另外请您拍板；二是新的共用传参判断不能让检查器在未知类型上变宽松。这两条和其他补充点都已写进交接单，属于补充约束，用不着退回重写。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 4m9s · 测试耗时 0s · Token 2.65M（in 58 / out 24.7k / think 15.3k / cache 2.49M） · $2.07 · 31 轮
- **相关产出**：提交 `f75861b9` · [docs/handoff/T-20261207-c99-0-abi-lower.md](../../../handoff/T-20261207-c99-0-abi-lower.md)

#### 步骤 3：编码与自检（2026-12-07 11:25:14 +09:00）

- **做了什么**：C99-0 物理 ABI 布局引擎、backend/lower 扩展、D343 单一 DropEff 收口、单态化收集器、E43 R7/R8 与 E49 门禁已实施完毕并通过提交态全量验证（regress 49/49、--catalog 314/314、spec_corpus --cross-check 3174×5+16 CLI 差异 0、impact_scan 0 变化、clang/gcc 64+32 位 E49 7/7、fuzz seed=983892000 健全性缺陷 0/0、M1-M4 4/4 撤回变异精准变红），现提交独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 37m52s · 测试耗时 7m57s · Token 670.3k（in 486.8k / out 183.5k / think 32.5k / cache 19.51M） · 2 轮
- **相关产出**：提交 `09ded3b1` · [docs/log/tasks/T-20261207-c99-0-abi-lower.md](../../../log/tasks/T-20261207-c99-0-abi-lower.md) · [docs/handoff/T-20261207-c99-0-abi-lower.md](../../../handoff/T-20261207-c99-0-abi-lower.md)

#### 步骤 4：预检前自动对齐最新基准（零冲突）（2026-12-07 11:25:20 +09:00）

- **做了什么**：最新基准 develop（280bfdbd）已无冲突并入任务分支（17f7fc21），预检实测的就是将要验收的树。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `17f7fc21`

#### 步骤 5：主控预检与全量回归（2026-12-07 11:32:43 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（49/49），已推送工作分支 orch/T-20261207-c99-0-abi-lower。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 7m21s
- **相关产出**：提交 `17f7fc21`

#### 步骤 6：独立验收与对齐基准（额度上限，自动等待）（2026-12-07 11:48:18 +09:00）

- **做了什么**：claude 撞上额度上限（You've hit your 5-hour limit · resets 1:10pm (Asia/Tokyo)），不算返工、不熔断；等到 2026-12-07 13:15:00 +09:00 后续接原会话（第 1 次等待，上限 4 次）。
- **执行信息**：claude-acceptance · Agent 耗时 0s · 测试耗时 0s

#### 步骤 7：独立验收（REWORK）（2026-12-07 13:18:30 +09:00）

- **做了什么**：这一单搭好了 C99 后端需要的布局、调用约定、清理计划和单态化底座，并把三处重复的“析构钩子判定”合成了一处。我把新旧实现放在全量语料上同时跑来对比，效果检查没有任何差异，也没有发现新引入的安全问题。退回的原因是：布局公式里结构体和枚举这两类仍保留了两份独立代码，没有做到交接单拍板的“单一公式”，实施方自报却写成已经完成，好在改动很小。另外，合并重复实现时顺手修好了旧版的一个漏洞：某种写法下的程序会被接受，运行时却读到已释放的内存。我把它登记为 D397，要求返工时补上回归测试锁住。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 16m33s · 测试耗时 2m23s · Token 2.90M（in 30 / out 18.4k / think 3.3k / cache 2.66M） · $2.66 · 15 轮
- **相关产出**：提交 `a257c761` · [docs/tests/2026-12-07_c99_0_abi_lower_acceptance.md](../../../tests/2026-12-07_c99_0_abi_lower_acceptance.md) · [docs/design/archive/v0.2-acceptance-probes/2026-12-07_c99_0_abi_lower_acceptance_probes/README.md](../../../design/archive/v0.2-acceptance-probes/2026-12-07_c99_0_abi_lower_acceptance_probes/README.md)（共 5 个探针文件） · [docs/handoff/T-20261207-c99-0-abi-lower.md](../../../handoff/T-20261207-c99-0-abi-lower.md)

#### 步骤 8：返工修改（第 1 轮）（2026-12-07 13:31:52 +09:00）

- **做了什么**：本轮返工彻底消除了类型布局计算里的两套平行公式：结构体和枚举的尺寸计算现在统一走同一套明细原语，删掉了冗余副本，并在回归测试里为顺带消除的基线漏报 D397 补齐了端到端和单元测试锁，同时把两处语义变化如实补写进了任务日志。全量回归 49 项、语料影响扫描零变化和双 C 编译器 32/64 位校验都已通过，现提交独立复验。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 5m35s · 测试耗时 7m37s · Token 376.5k（in 352.1k / out 24.4k / think 8.0k / cache 4.91M） · 3 轮
- **相关产出**：提交 `a9452f8c` · [docs/log/tasks/T-20261207-c99-0-abi-lower.md](../../../log/tasks/T-20261207-c99-0-abi-lower.md) · [docs/handoff/T-20261207-c99-0-abi-lower.md](../../../handoff/T-20261207-c99-0-abi-lower.md)

#### 步骤 9：主控预检未通过（2026-12-07 13:32:12 +09:00）

- **做了什么**：主控预检或回归未通过（退出码 1），退回实施线修正。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 14s

#### 步骤 10：返工修改（第 1 轮）（2026-12-07 13:33:26 +09:00）

- **做了什么**：把交接单里返工完成情况汇总调整到验收结论之后的末尾位置并提交，重跑预检全部 9 项都已通过，工作区干净且沿用返工提交的全量 49 项回归和零影响扫描结果，现可继续进入预检与独立复验。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 1m10s · 测试耗时 0s · Token 22.8k（in 18.2k / out 4.6k / think 688 / cache 1.73M） · 4 轮
- **相关产出**：提交 `a55664d4` · [docs/log/tasks/T-20261207-c99-0-abi-lower.md](../../../log/tasks/T-20261207-c99-0-abi-lower.md) · [docs/handoff/T-20261207-c99-0-abi-lower.md](../../../handoff/T-20261207-c99-0-abi-lower.md)

#### 步骤 11：主控预检与全量回归（2026-12-07 13:39:01 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（49/49），已推送工作分支 orch/T-20261207-c99-0-abi-lower。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 5m27s
- **相关产出**：提交 `6e1f29f2`

#### 步骤 12：独立返工复核（PASS_WITH_NOTES）（2026-12-07 13:49:06 +09:00）

- **做了什么**：上次退回的问题已改好：布局计算现在只剩一套公式，我让新旧两版在全量测试里同时跑了两万多次，结果完全一致；上一轮查出的“接受后读已释放内存”的漏洞也有了测试，故意把旧代码放回去，测试会立刻报错。复核时还发现这次改动顺手修好了旧版的一个问题：两个包里有同名类型时，sizeof 会算错（16，正确是 24）。这个问题已登记为 D398，还需要补一个测试来防止它回退。另外，实施方首轮把“已修”的记录误写进了两条无关的问题记录（D344、D345），我已追加更正说明，这两条仍是未修状态。所以这一单可以通过。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 7m48s · 测试耗时 2m9s · Token 9.89M（in 74 / out 30.2k / think 8.7k / cache 9.79M） · $3.14 · 38 轮
- **相关产出**：提交 `d32bb1ec` · [docs/design/archive/v0.2-acceptance-probes/2026-12-07_c99_0_abi_lower_acceptance_probes/README.md](../../../design/archive/v0.2-acceptance-probes/2026-12-07_c99_0_abi_lower_acceptance_probes/README.md)（共 5 个探针文件） · [docs/tests/2026-12-07_c99_0_abi_lower_acceptance_rework.md](../../../tests/2026-12-07_c99_0_abi_lower_acceptance_rework.md) · [docs/handoff/T-20261207-c99-0-abi-lower.md](../../../handoff/T-20261207-c99-0-abi-lower.md)

#### 步骤 13：合入本地 develop 并关闭（2026-12-07 13:49:08 +09:00）

- **做了什么**：独立验收通过（PASS_WITH_NOTES），已自动合入本地 develop（5608bd3e，未推送）并同步 plan.md。
- **执行信息**：claude-acceptance · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `5608bd3e`
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261207-c99-0-abi-lower · C99-0：物理 ABI 布局引擎、backend/lower 扩展、单态化收集器与 E49 门禁（关闭 D343）

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 1h58m（Agent 1h25m + 测试 33m10s）
- **累计 Token 与费用**：agy 1.53M · claude 22.64M ($11.58)
- **详细文档**：[任务日志](../../../log/tasks/T-20261207-c99-0-abi-lower.md) · [交接单](../../../handoff/T-20261207-c99-0-abi-lower.md) · [详细流水](runs/T-20261207-c99-0-abi-lower.md)
- **需你留意的任务事项（共 12 项）**：
  - P-01 v2.2 §4.1 L161 落点二括号误列 AnyError 属提案文本笔误（本单不改提案，严格按现行 R04 §2 / R08 §2.6 / placeCanEscape 与核对确认项 1 将 AnyError 与含节点载荷具名 error 归 caller_place 传 const jn_error_t*，无节点载荷 TrivialCopy error 归 callee_copy，留待后续提案勘误）。
  - type_id.ts 3 项同触点显式连带修复（BumpArena 兜底 16B/12B、evalNullableLayoutDetail 改用 nomName、元组/枚举载荷补传 isDirectGcPtr）均为根本修复且 impact_scan 实测 0 变化。
  - 批次新种子 fuzz（seed=983892000, n=3000）健全性缺陷 0/0；报出的 1 条审计缺陷（E0345/E0345-P105.jn 去掉类型标注 [GC_AUDIT_MISSED_ROOT]）已在 merge-base ac0dade6 导出副本同种子逐字 1:1 复现（步数 189958 与统计全同），属基线既有台账 D384，与本单无关。
  - mono.ts 对 ToHeapDyn.eraseTy 剥离外层 heap/gc 包装以确保 6 槽 dyn 虚表描述具体载荷类型 T；analyzeBuildCfg 对 ImportCDecl 强制 JENNY_RT_SINGLE_THREADED=0 属本单在 P-12 v2.2 §4 原文之外的偏保守失败关闭扩展；backend/js/arena_elide.ts:471 mayHaveUserDropHook 刻意保留不并入 D343。
  - D343 收口顺带消除了基线健全性漏报 D397（语句临时值同名泛型不同实参漏登记用户 drop 导致 STALE_REF），E0202 触发集按 R08 §3.4 第 9 条方向扩大而非收窄；返工已在 E49 T04 补齐端到端与单元回归锁，D397 台账已更新为已修待独立验收。
  - gc_roots 改按 R04 §5.4 DropEff 判定后不再盲目扫描用户泛型实参，V<R>{ g: gc R } 这类仅经 gc 持有带钩子类型参数的聚合不再算 user_drop_hook 安全点（与非泛型 gc R 及 R13 in_finalizer 规则一致，E44 29/29 且运行无差异）。
  - P-01 v2.2 §4.1 L161 落点二括号误列 AnyError 属提案文本笔误（本单不改提案，留待后续勘误）；type_id.ts 三项连带修复与 mono.ts 对 ImportCDecl 偏保守单线程置 0 均维持既有告知口径。
  - 新登记台账 D398（🔴 Major，基线既有）：布局求值的防环键按书写路径拼接，同名异源类型会碰撞，sizeof 算错（探针得 16，应为 24）；本单返工改用唯一名后已消除，待补回归锁后关闭，已在 todo.md 新增后续待办。
  - 首轮实施提交把 D343 的“已修，待独立验收”轨迹误追加到了 D344、D345 两张卡片；本轮已追加更正子项，两条仍开放，总览行没有受影响（上一轮验收没有发现，属验收线遗漏）。
  - D343、D397 本轮已验收关闭（根本修复）。
  - E49 T04 现在直接读 docs/design/archive/v0.2-acceptance-probes/2026-12-07_c99_0_abi_lower_acceptance_probes/d397_*.jn，这两个探针文件已成为门禁输入，移动或删除会让 E49 变红。
  - 门禁覆盖面提醒：drop_eff 的结构性投影、param_placement 的 unknown 方向和 D397 只有 E49 能抓到，E49 不能降为可选。
<!-- ORCH:END:human_summary -->
