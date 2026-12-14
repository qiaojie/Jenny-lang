# 批次 `B-20261203-wave3-red-major-cleanup` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261203-jrt-fault-teardown-fixes | 根治 D352～D358（jrt 故障拆除与 GC 审计 7 条 🔴 Major）并退役 T19 | — | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 5/7） | orch/T-20261203-jrt-fault-teardown-fixes | [交接单](../../../handoff/T-20261203-jrt-fault-teardown-fixes.md) · [流水](runs/T-20261203-jrt-fault-teardown-fixes.md) |
| T-20261203-controlflow-consume-fixes | 根治 D359～D362（控制流消费与 gen.ts 4 条 🔴 Major）及全 BcExpr 消费核对 | T-20261203-jrt-fault-teardown-fixes | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 6/7） | orch/T-20261203-controlflow-consume-fixes | [交接单](../../../handoff/T-20261203-controlflow-consume-fixes.md) · [流水](runs/T-20261203-controlflow-consume-fixes.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P01 | T-20261203-jrt-fault-teardown-fixes | 已完成 D352～D358 全部 7 条 🔴 Major 的四簇单一入口根本修复（并全部落实第 0 步核对补充 9 条：本单（T-20261203-jrt-f | 高 | 已处理 | [issues/T-20261203-jrt-fault-teardown-fixes.md](issues/T-20261203-jrt-fault-teardown-fixes.md) | — |
| P02 | T-20261203-controlflow-consume-fixes | 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】设计卡“检索方法”一节给出的复核命令都是 git grep，但只读核对用的导出副本没有  | 低 | 已处理 | [issues/T-20261203-controlflow-consume-fixes.md](issues/T-20261203-controlflow-consume-fixes.md) | — |
| P03 | T-20261203-controlflow-consume-fixes | 第 0 步设计卡触点核对：D359 的解包消费检查、D360、D361 报 E0207、D363 连带修复在结构和规范依：D362：`val d: dyn Sh | 低 | 已处理 | [issues/T-20261203-controlflow-consume-fixes.md](issues/T-20261203-controlflow-consume-fixes.md) | — |
| P04 | T-20261203-controlflow-consume-fixes | 验收线退回：R1（D359 泛型漏路径）：泛型函数里拥有绑定的 return o?（own o: T? 形参、T? 或 T ! E 拥有局部），以及返回臂尾 r | 低 | 已处理 | [issues/T-20261203-controlflow-consume-fixes.md](issues/T-20261203-controlflow-consume-fixes.md) | — |
<!-- ORCH:END:issues_index -->

### 3. 人工决策记录

<!-- ORCH:BEGIN:decisions_index -->
> 副本。用户裁定以交接单 / 提案附录为准；决策单全文见 decisions/。

| 编号 | 所属任务 | 决策主题 | 状态 | 结论摘要 | 详情 |
| :-- | :-- | :-- | :-- | :-- | :-- |
| Q01 | T-20261203-jrt-fault-teardown-fixes | 健全性红线：已完成 D352～D358 全部 7 条 🔴 Major 的四簇单一入口根本修复（并全部落实第 0 步核对补充 9 条 | 已拍板 | 选 A：按推荐 | [decisions/T-20261203-jrt-fault-teardown-fixes_Q1.md](decisions/T-20261203-jrt-fault-teardown-fixes_Q1.md) |
| Q02 | T-20261203-controlflow-consume-fixes | 规范裁定：第 0 步设计卡触点核对：D359 的解包消费检查、D360、D361 报 E0207、D363 连带修复在结构和规范依 | 已拍板 | 选 A：按推荐 | [decisions/T-20261203-controlflow-consume-fixes_Q1.md](decisions/T-20261203-controlflow-consume-fixes_Q1.md) |
<!-- ORCH:END:decisions_index -->

---

## 附录：给人看的任务说明与实施过程

### 附 1：批前审阅说明（给负责人）

- **这批解决什么问题**：一次性清零 Wave 3 `S2.8-Z` 出口前与切片模型无关的全部 **11 条开放 🔴 Major** 与在用临时措施 **`T19`**（剩余第 12 条 `D367` 由同期推进的 [`P-38`](../../../design/archive/v0.2-landed-proposals/explicit_mut_slice_proposal.md) 显式 `mut []T` 提案从结构上消灭）：
  1. **第 1 单 [`T-20261203-jrt-fault-teardown-fixes`](../../../handoff/T-20261203-jrt-fault-teardown-fixes.md)**：根治 `fuzz --gc-fault` 挖出的 7 条运行时/故障拆除红牌（`D352` 影子帧提前弹栈、`D353` `inFlightOwners` 漏记 `rc`、`D354` `stackbuf` 泄漏、`D355` `Vec`/`SlotBuf` `buf` 泄漏、`D356` 钩子抛故障跳第 2 阶段合成析构、`D357` `gc? fn.take()` `illtyped`、`D358` 围栏覆写冲突泄漏右值），并退役 `T19` 让 `checkFaultLeaks` 故障后置泄漏守卫全量默认生效；
  2. **第 2 单 [`T-20261203-controlflow-consume-fixes`](../../../handoff/T-20261203-controlflow-consume-fixes.md)**：在第 1 单全量默认开启故障后置泄漏守卫的更强基线上，根治 `D342` 第 0 步扫出的 4 条前端/降级红牌（`D359` `PropagateExpr` `o?`/`r?.n`、`D360` 嵌套无分号丢弃块尾、`D361` `val` 解构临时宿主与壳宿主绕检、`D362` `CatchExpr` 栈 `dyn` 临时），并做完剩余 `BcExpr` 消费核对表（第 0 步如遇 `D361`/`D362` 规范解读二选一，将停下报 `NEED_HUMAN` 请您拍板）。
- **并发安全性**：两单串行避免在 `gen.ts`、`compiler.md`、`regression_catalog.md` 上并发冲突；与手动单 [`T-20261203-p38-mut-slice-redteam-review`](../../../handoff/T-20261203-p38-mut-slice-redteam-review.md)（`P-38` 独立红队评审）100% 零文件重叠，推送 `develop` 后可立刻并行开跑。

### 附 2：任务实施记录

<!-- ORCH:BEGIN:human_runs -->
*尚未开始执行。*
<!-- ORCH:END:human_runs -->

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 任务 T-20261203-jrt-fault-teardown-fixes · 根治 D352～D358（jrt 故障拆除与 GC 审计 7 条 🔴 Major）并退役 T19

#### 步骤 1：第 0 步：触点扫描与设计卡（2026-12-04 00:04:04 +09:00）

- **做了什么**：第 0 步已在干净基线副本上全部复现了 7 条运行时与 GC 审计红牌，也实测确认全量默认开启故障后置泄漏检查不会误伤任何既有合法用例。扫描还顺手抓出两处同根漏洞：用户析构钩子抛故障时没先把钩子自己的栈帧收干净，以及函数返回中途出错时漏析构已算好的返回值，已一并收进四套统一入口方案里根治。本单没有需要您拍板的规范分歧，设计卡已提交，交由验收线核对放行后即可开始编码。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 18m39s · 测试耗时 0s · Token 443.1k（in 350.8k / out 92.3k / think 62.7k / cache 10.95M） · 1 轮
- **相关产出**：提交 `92b6235b` · [docs/log/tasks/T-20261203-jrt-fault-teardown-fixes.md](../../../log/tasks/T-20261203-jrt-fault-teardown-fixes.md)

#### 步骤 2：第 0 步独立核对（PASS_WITH_NOTES）（2026-12-04 00:08:28 +09:00）

- **做了什么**：实施方要修 7 个运行时在“出故障后收拾现场”时的漏洞，这一步只交了设计方案。我对照规范和现有代码逐条核查：方案把影子帧弹出、栈缓冲回收、钩子出错后继续析构剩余字段这几件事都收归到同一个入口，没有另起炉灶，也符合规范里“钩子出错后剩余字段照常析构、第二次出错立即升级为致命故障”的口径。查出一处小遗漏：`Vec.insert` 也会接管调用方交来的值，写检查失败时同样会泄漏，方案清单里没列。另有几处需要补测试的边角，都写进了补充要求，可以直接开工编码。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 4m18s · 测试耗时 0s · Token 3.65M（in 78 / out 24.7k / think 15.6k / cache 3.50M） · $2.20 · 41 轮
- **相关产出**：提交 `3eaf4ee1` · [docs/handoff/T-20261203-jrt-fault-teardown-fixes.md](../../../handoff/T-20261203-jrt-fault-teardown-fixes.md)

#### 步骤 3：编码与自检（待用户裁定）（2026-12-04 00:52:59 +09:00）

- **做了什么**：本单目标的 7 条运行时故障拆除与 GC 审计红牌问题已经全部根本修复，临时开关也已彻底退役，全套回归与 3 轮 3000 次故障压力测试均取得零缺陷并通过全部自检。只是在补跑常规模糊测试时，意外撞出一条原基线就存在、属于所有权检查器范围的新红牌问题（已登记为 D371 并确认与本单改动无关）。按交接要求先停下向您汇报，建议将 D371 另开高优单处理、放行本单进入独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 44m30s · 测试耗时 0s · Token 1.01M（in 880.5k / out 129.9k / think 38.6k / cache 22.87M） · 2 轮
- **相关产出**：[docs/log/tasks/T-20261203-jrt-fault-teardown-fixes.md](../../../log/tasks/T-20261203-jrt-fault-teardown-fixes.md) · [docs/handoff/T-20261203-jrt-fault-teardown-fixes.md](../../../handoff/T-20261203-jrt-fault-teardown-fixes.md)

#### 步骤 4：人工决策 Q1（选 A）（2026-12-04 00:54:02 +09:00）

- **做了什么**：用户拍板选择 A（resume）：按推荐。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261203-wave3-red-major-cleanup/decisions/T-20261203-jrt-fault-teardown-fixes_Q1.md](decisions/T-20261203-jrt-fault-teardown-fixes_Q1.md)

#### 步骤 5：验收前合并基准并解冲突（1 个文件）（2026-12-04 00:54:47 +09:00）

- **做了什么**：这一步只是把最新的 develop 合进本单分支，只有缺陷台账一处冲突：develop 新登记了两条 P-38 红队评审查出的缺陷（D369、D370），本单登记了一条实施期查出的基线缺陷（D371）。三条编号都由统一领号工具分配，没有撞号，所以合并时三条都保留，按编号排好。合进来的其余内容都是文档、提案、日志和探针文件，不涉及编译器代码。四项一致性检查都通过；正式验收要等主控在这笔合并提交上跑完全量回归、fuzz 等门禁后再继续做。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 41s · 测试耗时 0s · Token 317.2k（in 16 / out 2.7k / think 315 / cache 270.7k） · $0.46 · 9 轮
- **相关产出**：提交 `386adafd`

#### 步骤 6：独立验收（PASS_WITH_NOTES）（2026-12-04 01:26:00 +09:00）

- **做了什么**：这一单修的是参考执行器在“程序中途出错、需要清理现场”时的 7 个漏洞（漏释放内存、垃圾回收漏根、清理顺序错乱等），同时去掉了之前为绕开这些漏洞加的临时开关。我在基线和新代码上对照跑了自己写的六组探针，又逐个撤掉修复点看测试能否抓住：12 刀都被测试抓到；另 2 刀没被抓到，查明是多余的防线，或只能经另一个老问题的路径才走得到，不影响结论，所以判定通过。验收中还查出一个早就存在、与本单无关的老问题：局部变量或普通结构体字段上的可空托管引用调用 .take() 会在运行时报类型错误。已登记为 D372，留待后续排期。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 21m53s · 测试耗时 9m18s · Token 12.78M（in 142 / out 59.5k / think 19.8k / cache 12.50M） · $5.39 · 76 轮
- **相关产出**：提交 `14197b8e` · [docs/tests/2026-12-03_jrt_fault_teardown_fixes_acceptance.md](../../../tests/2026-12-03_jrt_fault_teardown_fixes_acceptance.md) · [docs/design/archive/v0.2-acceptance-probes/2026-12-03_jrt_fault_teardown_fixes_probes/H01_d358_variants.jn](../../../design/archive/v0.2-acceptance-probes/2026-12-03_jrt_fault_teardown_fixes_probes/H01_d358_variants.jn)（共 14 个探针文件） · [docs/handoff/T-20261203-jrt-fault-teardown-fixes.md](../../../handoff/T-20261203-jrt-fault-teardown-fixes.md)

#### 步骤 7：合入本地 develop 并关闭（2026-12-04 01:26:03 +09:00）

- **做了什么**：独立验收通过（PASS_WITH_NOTES），已自动合入本地 develop（a7f64f97，未推送）并同步 plan.md。
- **执行信息**：claude-acceptance · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `a7f64f97`

#### 任务 T-20261203-controlflow-consume-fixes · 根治 D359～D362（控制流消费与 gen.ts 4 条 🔴 Major）及全 BcExpr 消费核对

#### 步骤 1：第 0 步：触点扫描与设计卡（2026-12-04 02:14:42 +09:00）

- **做了什么**：第 0 步设计方案已完成并通过了临时副本上的全仓预扫验证，核心思路是给后端补上“就地解包位置”原语并把丢弃块尾统一收口，既能一次根治四条控制流与解包相关的内存安全隐患，又把临近的堆闭包壳漏报顺手纳入，全仓近八千个文件除缺陷复现样本外没有任何意外误伤。另外按要求做全表达式盘点时，又多挖出了三条之前就埋在基线里的严重内存隐患（循环模式条件提前释放临时、可空链浅复制或漏释放、带初值堆闭包捕获错走复制），已全部领号入账并存好复现用例，留待后续单独立项修复，不扩大本单范围。现在提交设计卡请验收线核对放行，通过后即可正式动手实现。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 48m33s · 测试耗时 0s · Token 3.48M（in 3.37M / out 113.6k / think 61.8k / cache 13.82M） · 1 轮
- **相关产出**：提交 `a2760f6e` · [docs/log/tasks/T-20261203-controlflow-consume-fixes.md](../../../log/tasks/T-20261203-controlflow-consume-fixes.md)

#### 步骤 2：第 0 步独立核对（NEED_HUMAN）（2026-12-04 02:18:47 +09:00）

- **做了什么**：这一步只看实施方的修复方案，没有改代码。4 个缺陷里，3 个的修法有规范明文支撑：`peek(o?)` 补报错、嵌套丢弃块改走统一入口、`val (a, b) = mk_pair()` 报 E0207。顺带修 D363 也符合连带修复的门槛。剩下 D362 是个口径问题：写 `val d: dyn Show = r catch _ { r2 }` 时，是让胖指针直接借用 `r`（实施方的方案，编译器检查器目前就是这么认的），还是按规范字面判成借用了临时值、报 E0207。规范列出的擦除壳只有括号、if、match、??，没有 catch，`o?` 也不在规范列出的位置形态里。交接单要求这种情况由您二选一，所以先停下请您裁定；其他部分已经可以放行。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 4m · 测试耗时 0s · Token 2.61M（in 60 / out 25.3k / think 12.0k / cache 2.46M） · $1.98 · 32 轮
- **相关产出**：[docs/handoff/T-20261203-controlflow-consume-fixes.md](../../../handoff/T-20261203-controlflow-consume-fixes.md)

#### 步骤 3：人工决策 Q1（选 A）（2026-12-04 02:28:09 +09:00）

- **做了什么**：用户拍板选择 A（resume）：按推荐。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261203-wave3-red-major-cleanup/decisions/T-20261203-controlflow-consume-fixes_Q1.md](decisions/T-20261203-controlflow-consume-fixes_Q1.md)

#### 步骤 4：编码与自检（2026-12-04 02:59:26 +09:00）

- **做了什么**：已完成 D359～D362（4 条 🔴 Major）及连带项 D363（🟡 Minor）与同源 guard is 临时宿主逃逸的根本修复，并按人工裁定 Q1=A 同步了 core/03 §3.1 第 2 条壳清单。提交态导出副本实测全量回归 46/46 通过、catalog 310/310 一致、7800 文件全仓 impact_scan 0 预测外变化、批次种子 675988006 三档 fuzz（含 --gc-audit=stress 与 --gc-fault）均 0 健全性缺陷 / 0 审计缺陷 / 0 R5b、8 刀独立撤回变异全部翻红且 preflight 全部通过。台账 D359～D363 已推进至“已修，待验收线关闭”，现移交独立验收线核验。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 31m14s · 测试耗时 0s · Token 1.88M（in 1.80M / out 77.3k / think 19.5k / cache 14.18M） · 2 轮
- **相关产出**：提交 `0db934ec` · [docs/log/tasks/T-20261203-controlflow-consume-fixes.md](../../../log/tasks/T-20261203-controlflow-consume-fixes.md) · [docs/handoff/T-20261203-controlflow-consume-fixes.md](../../../handoff/T-20261203-controlflow-consume-fixes.md)

#### 步骤 5：预检前自动对齐最新基准（零冲突）（2026-12-04 02:59:28 +09:00）

- **做了什么**：最新基准 develop（7509b578）已无冲突并入任务分支（2d132838），预检实测的就是将要验收的树。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `2d132838`

#### 步骤 6：主控预检与全量回归（2026-12-04 03:04:11 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（46/46），已推送工作分支 orch/T-20261203-controlflow-consume-fixes。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 4m40s
- **相关产出**：提交 `2d132838`

#### 步骤 7：独立验收（REWORK）（2026-12-04 03:22:03 +09:00）

- **做了什么**：这一单修的是“?”解包、丢弃位置的嵌套 if、临时值解构和 catch 擦成 dyn 这几处检查器放行但运行时内存出错的问题。实测基线上这些写法都会出现释放后使用或重复释放，新代码下全部消失，撤回任何一处修复都会被测试抓到。退回的原因只有一个：在泛型函数里，把自己拥有的可空值用 `return o?` 返回，现在会被误报“不能隐式复制”，可同一函数里的 `return o` 和具体类型下的 `return o?` 都能通过，这不符合交接单“与 return r 对齐”的要求。这个问题不涉及内存安全，修复范围小，可以由实施线直接改。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 12m16s · 测试耗时 5m32s · Token 9.54M（in 120 / out 71.1k / think 29.6k / cache 9.24M） · $5.11 · 62 轮
- **相关产出**：提交 `4f33207e` · [docs/tests/2026-12-03_controlflow_consume_fixes_acceptance.md](../../../tests/2026-12-03_controlflow_consume_fixes_acceptance.md) · [docs/design/archive/v0.2-acceptance-probes/2026-12-03_controlflow_consume_fixes_acceptance_probes/README.md](../../../design/archive/v0.2-acceptance-probes/2026-12-03_controlflow_consume_fixes_acceptance_probes/README.md)（共 23 个探针文件） · [docs/handoff/T-20261203-controlflow-consume-fixes.md](../../../handoff/T-20261203-controlflow-consume-fixes.md)

#### 步骤 8：返工修改（第 1 轮）（2026-12-04 03:35:42 +09:00）

- **做了什么**：已完成首轮验收退回项 R1（泛型拥有绑定 return o? 与返回臂尾误报 E0211）的根本修复，并补齐泛型正反例语料与运行时实跑。修复后验收锁定探针 h02b_ret_prop_generic.jn 零诊断且运行通过，提交态导出副本全量回归 46/46 通过、catalog 310/310 一致、7800 文件全仓 impact_scan 零预测外变化、patch_census 零新增标记、撤回变异 M1c 翻红且 preflight 全部通过，现重新移交独立验收线复核。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 13m37s · 测试耗时 0s · Token 162.7k（in 124.5k / out 38.3k / think 23.5k / cache 5.97M） · 3 轮
- **相关产出**：提交 `e8368f33` · [docs/log/tasks/T-20261203-controlflow-consume-fixes.md](../../../log/tasks/T-20261203-controlflow-consume-fixes.md) · [docs/handoff/T-20261203-controlflow-consume-fixes.md](../../../handoff/T-20261203-controlflow-consume-fixes.md)

#### 步骤 9：主控预检与全量回归（2026-12-04 03:39:59 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（46/46），已推送工作分支 orch/T-20261203-controlflow-consume-fixes。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 4m12s
- **相关产出**：提交 `529c37c0`

#### 步骤 10：独立返工复核（PASS）（2026-12-04 03:47:51 +09:00）

- **做了什么**：上一轮退回的问题是：在泛型函数里，用 `return o?` 返回自己拥有的值会被误报错误。这次实施方让它和 `return o` 走同一套判断，误报已经消失；借来的值照样会被拒绝，返回局部视图之类的老规则也没有被放松。我把修复撤回后试了两次，测试都能马上报错，说明新加的用例确实锁住了这处改动。全量回归、新种子模糊测试都没有发现内存安全问题，D359～D363 这 5 条台账已标为“已验收”。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 2m19s · 测试耗时 5m30s · Token 3.18M（in 24 / out 12.5k / think 2.2k / cache 3.12M） · $1.25 · 13 轮
- **相关产出**：提交 `5b76f1b4` · [docs/design/archive/v0.2-acceptance-probes/2026-12-03_controlflow_consume_fixes_acceptance_probes/README.md](../../../design/archive/v0.2-acceptance-probes/2026-12-03_controlflow_consume_fixes_acceptance_probes/README.md) · [docs/design/archive/v0.2-acceptance-probes/2026-12-03_controlflow_consume_fixes_acceptance_probes/local/h12_rework_generic_ret.jn](../../../design/archive/v0.2-acceptance-probes/2026-12-03_controlflow_consume_fixes_acceptance_probes/local/h12_rework_generic_ret.jn) · [docs/tests/2026-12-03_controlflow_consume_fixes_acceptance_rework.md](../../../tests/2026-12-03_controlflow_consume_fixes_acceptance_rework.md) · [docs/handoff/T-20261203-controlflow-consume-fixes.md](../../../handoff/T-20261203-controlflow-consume-fixes.md)

#### 步骤 11：合入本地 develop 并关闭（2026-12-04 03:47:54 +09:00）

- **做了什么**：独立验收通过（PASS），已自动合入本地 develop（59e3e267，未推送）并同步 plan.md。
- **执行信息**：claude-acceptance · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `59e3e267`
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261203-jrt-fault-teardown-fixes · 根治 D352～D358（jrt 故障拆除与 GC 审计 7 条 🔴 Major）并退役 T19

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 1h39m（Agent 1h30m + 测试 9m18s）
- **累计 Token 与费用**：agy 1.45M · claude 16.75M ($8.05)
- **详细文档**：[任务日志](../../../log/tasks/T-20261203-jrt-fault-teardown-fixes.md) · [交接单](../../../handoff/T-20261203-jrt-fault-teardown-fixes.md) · [详细流水](runs/T-20261203-jrt-fault-teardown-fixes.md)
- **需你留意的任务事项（共 8 项）**：
  - 合并后台账同时带有基准的 D369/D370（mut dyn 独占性漏洞，计划随 P-38 一起根治）和本单的 D371（arena 守卫视图被 own 移交后仍可复读，用户已在 Q1 裁定为基线既有缺陷，另案高优排期），三条都还是开放的 🔴 Major。
  - develop 这次合进来的内容只有文档、提案和探针（P-38 评审材料、交接单、日志、todo），没有改编译器或标准库代码，所以对本单的回归结果预计没有影响，以主控实测为准。
  - 新登记 🔴 Major D372（基线既有，范围外，merge-base 50757e0e 1:1 复现）：局部变量或普通结构体字段上的 gc? T / gc? fn 调用 .take() 时，检查器零诊断接受，jrt 报 illtyped；根因是 gen.ts 先对接收者做载荷自动解引用再按方法分派，与本单 D357 根因独立，不计入 soundness_defects。
  - D357 新增的 gcEnterMethodGuard take→Reserve 分支目前只在 D372 的失败路径上可达，撤回它 E20 仍全绿；已写进 D372 关闭条件，修复时一并锁定。
  - D371（🔴 Major）与 D334（🟡 Minor）仍开放，用户已在决策 Q1 选 A 裁定为范围外，D371 另案高优排期。
  - T19 退役后，固定种子 --gc-fault 回归项还没接入主控门禁，由本单合入后单开的 gates.ts 手动小单承接。
  - 行为口径变化（与 core/04 §7.6、D332 一致）：可恢复故障拆除后的泄漏现在一律报 leak；容器内多个元素的钩子先后故障时，从原来只报首个故障变为升格 FAULT_DURING_TEARDOWN。下游测试或语料如出现差异，属于预期变化。
  - 撤回变异证据修正：实施方称撤回钩子帧展开时 p03_ret_ensures 同构用例会报 GC_AUDIT_MISSED_ROOT，实测该用例仍是绿的，这一刀是由 double_hook_frame 用例抓到的，结论不受影响。

#### T-20261203-controlflow-consume-fixes · 根治 D359～D362（控制流消费与 gen.ts 4 条 🔴 Major）及全 BcExpr 消费核对

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 2h11m（Agent 1h52m + 测试 19m55s）
- **累计 Token 与费用**：agy 5.53M · claude 15.33M ($8.34)
- **详细文档**：[任务日志](../../../log/tasks/T-20261203-controlflow-consume-fixes.md) · [交接单](../../../handoff/T-20261203-controlflow-consume-fixes.md) · [详细流水](runs/T-20261203-controlflow-consume-fixes.md)
- **需你留意的任务事项（共 8 项）**：
  - 按用户裁定 Q1=A 同批更新 docs/design/specs/core/03_views_and_origin.md §3.1 第 2 条，在栈 dyn 擦除壳清单中补入 catch 与后缀 ?。
  - 实施发现 jrt.place(只读形参) 透传调用方 owned Loc，propagate 统一对位置实参走 this.copy 并在 copy enum 保留 anyError: true，已由 ownership_tests.ts #19 实测覆盖 String 与 AnyError+parent 错误路径，且完全未触碰第 1 单故障拆除链。
  - 第 0 步全 BcExpr 审计新登记的 3 条基线既有独立 🔴 Major（D373 while...is 临时宿主提前释放、D374 T? 可选链浅复制/泄漏、D375 带初值 heap fn own 捕获浅复制）属本单界外，保持开放待后续排期；E0207-P38.jn 中 while mk_opt() is some(c) 因运行时命中 D373 暂包于 if false 仅做静态核验。
  - 按 SOP §4.3 连带修复近邻 🟡 Minor D363，并在 D361 同一 outlivesStmt 机制下同步闭合 guard is 临时宿主逃逸；批次 Fuzz 去重种子 675988006 已登记至 B-20261203-wave3-red-major-cleanup/fuzz_seeds.json（未改全局 fuzz_seeds.json）。
  - 返工轮 1 未新增范围外变更、未触碰规范或 jrt.ts；前序告知项（Q1=A 同步 core/03 §3.1、D373～D375 界外基线 🔴 Major 保持开放、连带修复 D363 与批次种子 675988006）不变。
  - 具名 UniqueMove 宿主的 match o?、for x in rv?、val (a, b) = o?、o?;，以及泛型只读 self 的 return self.v?，现在按 core/01 §6 第 4 条的消费口径报 E0211，须改写成 (own o)?。基线对这些写法 0 诊断，但运行时会重复释放。用户写法因此变严，建议刷新 jenny-coding Skill 时补一句说明。
  - 第 0 步登记的 D373～D375 仍开放，属本单范围外。E0207-P38 里的 while mk_opt() is some(c) 因 D373 包在 if false 内，只做了静态验证。
  - 复核轮没有发现范围外的新缺陷，也没有新增台账。
- **流程摩擦（供后续优化流程，共 1 项）**：
  - 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】设计卡“检索方法”一节给出的复核命令都是 git grep，但只读核对用的导出副本没有 .git，没法照原命令复核，改用 grep/rg 做等价检索；这次核对没有受影响。
<!-- ORCH:END:human_summary -->
