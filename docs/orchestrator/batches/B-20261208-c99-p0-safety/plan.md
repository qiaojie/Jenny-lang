# 批次 `B-20261208-c99-p0-safety` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261208-c99-p0-safety | C99-P0：运行期内存安全与静默错码全清零（10 项 P0 根因 + 间接调用公共实参管线 + 32 位 rt_stack 清理） | — | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 7/7） | orch/T-20261208-c99-p0-safety | [交接单](../../../handoff/T-20261208-c99-p0-safety.md) · [流水](runs/T-20261208-c99-p0-safety.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P01 | T-20261208-c99-p0-safety | 【流程摩擦·agy-code·第 0 步：写设计卡】编排器预建批次登记表 docs/orchestrator/batches/B-20261208-c99-p0 | 低 | 已处理 | [issues/T-20261208-c99-p0-safety.md](issues/T-20261208-c99-p0-safety.md) | — |
| P02 | T-20261208-c99-p0-safety | 验收线退回（含健全性缺陷 1 个，自主返工）：修正 compiler/src/backend/c99/emit_stmt.ts 的 promoteEscapin | 高 | 已处理 | [issues/T-20261208-c99-p0-safety.md](issues/T-20261208-c99-p0-safety.md) | — |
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

- **背景与目标**：依据已定案清障计划 [`docs/plan/archive/2026-12-08_c99_3_remediation_plan.md`](../../../plan/archive/2026-12-08_c99_3_remediation_plan.md)，本批次为 `C99-3` 准出前置清障 **第 1 单（`C99-P0`）**，一次性 100% 清零全量差分与两轮独立评审暴露的全部 **10 个 P0 级高危运行期内存安全与静默错码根因**（含 2 处 Double-Free、2 处未入语料留出 Double-Free、1 处 Use-After-Free、1 处函数值 ABI 失配 `SIGSEGV`、1 处 32 位 `rt_stack` 泄漏及 5 项静默错码）。
- **本单核心交付（全程 `compiler/src/verify/` 0 修改，不改 `lowerFnSignature` `P-01` 约定）**：
  1. **`P0-1` + 公共实参管线**：统一直接/方法/`dyn`/间接闭包调用的实参管线，修 `own *p` 实参拆箱 Double-Free（`E0216-P6`），同步补齐间接闭包 `rcheck` 与 GC `KA`/`KB` 守卫；
  2. **`P0-2` + `P0-3`**：`emitPropagateExpr` 对左值改原地位置投影（保 `return o?` 零二次释放，同时覆盖 `E0211-P27` 与可空/结构体字段探针 `q7`/`q8`）；控制流壳递归透传 `discardResult` 进 `emitBlock` 根治 `E0211-P23` UAF；
  3. **`P0-4` + `P0-7`**：统一 `lowerFnTypeAbi` + thunk 桥接适配器（根治 `E0345-P69` `SIGSEGV`），并在 `mono.ts` + `emitIdentExpr` 精准匹配泛型函数值单态实例（删 `[0]` 盲取，修 `E0345-P17`）；
  4. **`P0-5`**：`ensureOrdFn` 按 `scalars.jni` 真值补齐 `[N]T`/`[]T`（严守 `D142` 不补 `T?`），删除全部 3 处静默兜底改为失败关闭（修 `E0312-P6/P8`、`E0339-P12`）；
  5. **`P0-6` / `P0-8` / `P0-9` / `P0-10`**：补齐枚举/错误记录变体默认值（`E0314-P2`）、链式 `arena` 调用期守卫及时释放且保 L0 视图不掉锁（`E0106-P17`）、内建 `ok`/`err`/`assert` 等用户函数防遮蔽（`E0317-P8/P9`）、32 位 `rt_stack` 域退出释放 `g_cstack.spare`（`live_allocs==0`）。
- **明确不做什么**：不改 `compiler/src/verify/`；不改 `P-01` `lowerFnSignature`；不碰 P1 簇（`C99-P1a`/`C99-P1b`）与 `c99_diff.ts`（复工 `C99-3`）。
- **开跑前置**：请审阅本节，将本地已提交的清障计划（`9b66f8b0`）与本批起草提交一并 `git push origin develop` 后，执行 `node tools/orchestrator.ts run B-20261208-c99-p0-safety`。

### 附 2：任务实施记录

<!-- ORCH:BEGIN:human_runs -->
*尚未开始执行。*
<!-- ORCH:END:human_runs -->

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 步骤 1：第 0 步：触点扫描与设计卡（2026-12-08 17:20:43 +09:00）

- **做了什么**：本轮完成了 C99-P0 清障单的开工前第 0 步设计卡，并在当前基线上逐项复现了全部 10 类高危运行期内存安全与静默错码问题。全链路摸排提前抓出了 3 处容易在编码期踩坑的隐蔽点：除了已知的一等函数值盲取外还有第二处同样盲取首个单态实例的入口；从分支块里返回借用视图时，当前基线会在分支块退出瞬间提前释放锁；丢弃式异常捕获语句如果混同空值返回，会把临时结果对象漏掉造成内存泄漏。所有方案均收口到单一定义处且不动静态检查器与既有 ABI 约定，设计卡已提交等待独立核对放行后进入编码。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 13m14s · 测试耗时 0s · Token 473.0k（in 402.5k / out 70.6k / think 40.9k / cache 14.16M） · 1 轮
- **相关产出**：提交 `a44c1e70` · [docs/log/tasks/T-20261208-c99-p0-safety.md](../../../log/tasks/T-20261208-c99-p0-safety.md)

#### 步骤 2：第 0 步独立核对（PASS_WITH_NOTES）（2026-12-08 17:25:12 +09:00）

- **做了什么**：这一步只核对实施方写的修复设计，还没开始改代码。设计覆盖了全部 10 个高危问题，做法都是从根上修，没有另起一张平行状态表打补丁，也守住了交接单的六条红线。我对照现有代码查出两处漏网的点：一是带模式匹配的 if 分支里，arena 守卫锁还是会被提前释放；二是写成“模块名.泛型函数”的函数值没有登记单态实例。这两处连同几条稳妥性要求已作为补充交给实施方，不用退回重写，可以直接开始编码。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 4m21s · 测试耗时 0s · Token 4.46M（in 88 / out 25.8k / think 13.8k / cache 4.30M） · $2.46 · 46 轮
- **相关产出**：提交 `5bc72fec` · [docs/handoff/T-20261208-c99-p0-safety.md](../../../handoff/T-20261208-c99-p0-safety.md)

#### 步骤 3：编码与自检（2026-12-08 18:15:03 +09:00）

- **做了什么**：C99-P0 全部 10 项运行期内存安全与静默错码根因（含间接调用公共实参管线与 32 位 rt_stack 域退出清理）及 12 项第 0 步核对补充已全部以根本解决方式落地并自检通过（核心实现提交 111360a7，中性文档收口提交 27c05022）。node tools/orchestrator.ts verify 49/49 全绿、--catalog 一致、impact_scan 0 预测外变化、patch_census 7 项指标全 +0；新增 p0_safety_tests（9/9，ASan+UBSan+LSan + 真 32 位 live_allocs=0）已挂载入 E49（11/11），E48 16/16，12 条 spec_corpus P0 用例与 q7/q8 全部双后端对拍 + 消毒器零报错零泄漏，fuzz 新种子 401483000 健全性缺陷 0/0，M1-M5 六刀撤回变异 6/6 变红。状态：自检通过，待独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 39m24s · 测试耗时 10m22s · Token 694.3k（in 511.1k / out 183.2k / think 35.2k / cache 25.21M） · 2 轮
- **相关产出**：提交 `27c05022` · [docs/log/tasks/T-20261208-c99-p0-safety.md](../../../log/tasks/T-20261208-c99-p0-safety.md) · [docs/handoff/T-20261208-c99-p0-safety.md](../../../handoff/T-20261208-c99-p0-safety.md)

#### 步骤 4：主控预检（复用上一轮回归结果）（2026-12-08 18:15:25 +09:00）

- **做了什么**：主控预检通过；全量 regress 复用上一轮在 111360a7 上的全绿结果（其后只改了回归不读的文档），已推送工作分支 orch/T-20261208-c99-p0-safety。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 15s
- **相关产出**：提交 `5e85b891`

#### 步骤 5：独立验收（REWORK）（2026-12-08 18:37:41 +09:00）

- **做了什么**：这一单修了 C99 后端 10 个高危运行期问题。我写了 8 组新探针去测，在旧代码上逐一复现了 double free、悬垂指针、调错函数、默认值丢失、32 位泄漏等问题，新代码全部修好。但为了“控制流里产出的数组视图不提前解锁”新加的一个函数，会把 arena 读锁延长到不该延长的地方：视图只在当前语句里临时用一下时，后面的写操作会被误判成“已被借用”；放在 while 条件里，每轮加锁不释放，整个 arena 都泄漏了。旧代码这几种写法都是对的，所以这是本单引入的回归，退回让实施线局部修正并补测试；另外发现一个旧代码就有的两后端分歧，已登记为 D410，留后续处理。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 20m20s · 测试耗时 1m48s · Token 13.75M（in 182 / out 66.8k / think 18.9k / cache 13.45M） · $5.87 · 94 轮
- **相关产出**：提交 `f773955a` · [docs/tests/2026-12-08_c99_p0_safety_acceptance.md](../../../tests/2026-12-08_c99_p0_safety_acceptance.md) · [docs/tests/2026-12-08_c99_p0_safety_acceptance_probes/README.md](../../../tests/2026-12-08_c99_p0_safety_acceptance_probes/README.md)（共 15 个探针文件） · [docs/handoff/T-20261208-c99-p0-safety.md](../../../handoff/T-20261208-c99-p0-safety.md)

#### 步骤 6：返工修改（第 1 轮）（2026-12-08 18:54:18 +09:00）

- **做了什么**：本次返工根治了控制流表达式产出视图时借用守卫被过度延长的问题：现在控制流出口先把守卫提升为外层临时守卫，只有真正赋给视图变量时才转成作用域级持有，仅作下标、实参或循环条件临时使用时会在语句或每轮循环结束立刻释放。已把验收退回的五组临时视图用例和嵌套/重绑扩展格全部补进回归套件，原有三组视图防悬垂保护仍牢牢锁死。主控 49 项全量回归、消毒器和全部留出探针均零报错零泄漏通过，提交后工作区干净，等待复验。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 9m25s · 测试耗时 7m7s · Token 147.9k（in 114.4k / out 33.5k / think 19.7k / cache 7.75M） · 3 轮
- **相关产出**：提交 `4246792e` · [docs/log/tasks/T-20261208-c99-p0-safety.md](../../../log/tasks/T-20261208-c99-p0-safety.md) · [docs/handoff/T-20261208-c99-p0-safety.md](../../../handoff/T-20261208-c99-p0-safety.md)

#### 步骤 7：主控预检（复用上一轮回归结果）（2026-12-08 18:54:38 +09:00）

- **做了什么**：主控预检通过；全量 regress 复用上一轮在 4a7a5d0a 上的全绿结果（其后只改了回归不读的文档），已推送工作分支 orch/T-20261208-c99-p0-safety。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 12s
- **相关产出**：提交 `c0ff217d`

#### 步骤 8：独立返工复核（PASS_WITH_NOTES）（2026-12-08 19:03:32 +09:00）

- **做了什么**：上一轮退回的问题是：数组视图的读锁被延长到不该延长的地方，导致误报“已被借用”，循环条件里还会泄漏整块内存。这次实施方改成“视图真正存进变量时才延长锁，只是临时用一下就在语句结束时放掉”。我复跑了上一轮的探针，又补了几种边界写法，结果和参考执行器完全一致，因此按已验收放行。另外发现一个旧代码就有、与本单无关的问题：在内层代码块里给外层的视图变量重新赋值时，C99 会过早解锁，已登记为 D411，建议在后续全量差分前处理。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 7m10s · 测试耗时 1m37s · Token 5.11M（in 38 / out 20.4k / think 4.4k / cache 5.04M） · $1.85 · 20 轮
- **相关产出**：提交 `6b9cdb6b` · [docs/tests/2026-12-08_c99_p0_safety_acceptance_probes/README.md](../../../tests/2026-12-08_c99_p0_safety_acceptance_probes/README.md) · [docs/tests/2026-12-08_c99_p0_safety_acceptance_probes/d411/x02_outer_view_rebind.jn](../../../tests/2026-12-08_c99_p0_safety_acceptance_probes/d411/x02_outer_view_rebind.jn) · [docs/tests/2026-12-08_c99_p0_safety_acceptance_probes/r02/r02_view_bind_adopt.jn](../../../tests/2026-12-08_c99_p0_safety_acceptance_probes/r02/r02_view_bind_adopt.jn) · [docs/tests/2026-12-08_c99_p0_safety_acceptance_rework.md](../../../tests/2026-12-08_c99_p0_safety_acceptance_rework.md) · [docs/handoff/T-20261208-c99-p0-safety.md](../../../handoff/T-20261208-c99-p0-safety.md)

#### 步骤 9：合入本地 develop 并关闭（2026-12-08 19:03:34 +09:00）

- **做了什么**：独立验收通过（PASS_WITH_NOTES），已自动合入本地 develop（b29d5450，未推送）并同步 plan.md。
- **执行信息**：claude-acceptance · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `b29d5450`
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261208-c99-p0-safety · C99-P0：运行期内存安全与静默错码全清零（10 项 P0 根因 + 间接调用公共实参管线 + 32 位 rt_stack 清理）

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 1h55m（Agent 1h33m + 测试 21m22s）
- **累计 Token 与费用**：agy 1.32M · claude 23.32M ($10.18)
- **详细文档**：[任务日志](../../../log/tasks/T-20261208-c99-p0-safety.md) · [交接单](../../../handoff/T-20261208-c99-p0-safety.md) · [详细流水](runs/T-20261208-c99-p0-safety.md)
- **需你留意的任务事项（共 13 项）**：
  - C99-3 rebase 单点接入提醒：emitSingleCallArg（emit_expr.ts:3355）与 marshalAndHandoffCallArgs（emit_expr.ts:3360）已预留注释接入点，后续复工 C99-3 rebase 须在此单点接入 emitGcGuardUpgrades。
  - P0-7 除交接单列出的 emitIdentExpr 外，同步消除了 emitFieldExpr 第二处 [0] 盲取并在 mono.ts FieldExpr 补齐 inferFnValueTypeArgs，且在 CallExpr 跳过对直接具名 callee 的独立函数值扫描以防入队未特化泛型实例。
  - 编码期同源连带修复 3 项（均符合四门槛）：(1) emit_stmt.ts:419-421 rcheckRoots 由 (void*) 改为 (uintptr_t)(const void*) 消除 Clang -Wint-conversion；(2) runtime/c99/rt_handle.c __jn_handle_table_release_meta 新增 rcheck_release_meta() 释放空 rcheck 侧表（同源 P0-10，清零 rcheck 活块泄漏）；(3) mono.ts ConstructExpr 补扫结构体/枚举/错误记录变体省略字段的默认表达式，确保默认函数调用进入单态化工作表。
  - P0-1 回归矩阵中 v.push(own *p) 与 Wrap.Boxed(own *p) 已在 ASan+LSan 与 live_allocs=0 下实测通过；ok(own *p) 已被前端以 E0347_UNDECLARED_NAME 拦截。
  - P0-5 删除 3 处静默兜底前在导出副本完成 E49 + 788 条正例 spec_corpus 埋点普查（:1387 0 命中、:1502 0 命中、:1514 4 命中且全为 TypeArray），并按 library/builtin/scalars.jni 额外补齐 Range/RangeInclusive 显式 Eq。
  - 无需更新 D/T/G 台账（10 项修复全部为根本解决，0 临时补丁）。
  - 返工同步覆盖了 var 视图重绑赋值（AssignStmt `=` 目标类型 isViewType !== "no" 时同口径调用 adoptViewBindingArenaGuards），并按 slot.scopeDepth === fromDepth 严格限定提升范围以防误触内层已关闭作用域的局部守卫。
  - 实测确认 if 条件位（r01_if_cond_temp）在 jrt 抽象机中以整条 if 语句末作为临时值生命周期终点，C99 保持与 jrt 1:1 一致，语句结束后立即释放守卫。
  - 无需更新 D/T/G 台账（本轮为根本解决，0 临时补丁）。
  - 新登记 D411（🔴 Major，开放）：C99 中在内层块里给外层声明的视图变量重绑 arena 视图时，读守卫在内层块出口就释放，jrt 则报 Borrowed；merge-base 基线 1:1 复现，不经控制流壳也复现，非本单引入，与本单不同根因。
  - D410（首轮登记，开放）复跑与基线一致：区间下标 / 视图返回调用派生视图的守卫寿命在 jrt 与 C99 之间不一致。
  - fuzz 种子 401483003 的 GC_AUDIT_MISSED_ROOT 是已登记的基线既有 D384（检查器已拒的变异体绕过检查器强跑），只引用，不重复登记、不计入健全性缺陷。
  - 首轮告知仍有效：(h.f)(4) 的 GC_EXPR_DUPLICATE_EMIT 属 P1-G，已排 C99-P1b；inferFnValueTypeArgs 由后端重推函数值类型实参，建议后续改由前端记录实例化。
- **流程摩擦（供后续优化流程，共 1 项）**：
  - 【流程摩擦·agy-code·第 0 步：写设计卡】编排器预建批次登记表 docs/orchestrator/batches/B-20261208-c99-p0-safety/fuzz_seeds.json 中的 seed_range 为 [503448000, 503449000]，与 tools/orchestrator/seed_range.ts 算出的 [401483000, 401484000) 及第 0 步提示词 §4b 冲突；设计卡已规划在编码阶段按 seed_range.ts 单一真值取号 401483000 并同步修正该批次表 seed_range。
<!-- ORCH:END:human_summary -->
