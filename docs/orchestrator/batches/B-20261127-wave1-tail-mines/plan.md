# 批次 `B-20261127-wave1-tail-mines` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261127-wave1-tail-mines | Wave 1 尾部基线地雷清障：D304 Arena 守卫复制二次析构、D305 + D299 函数值调用检查收成一个入口、D306 丢弃位标志下传 | — | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 7/7） | orch/T-20261127-wave1-tail-mines | [交接单](../../../handoff/T-20261127-wave1-tail-mines.md) · [流水](runs/T-20261127-wave1-tail-mines.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P01 | T-20261127-wave1-tail-mines | 完成第 0 步结构设计卡、三张基线扫描矩阵（75+50+80 格）与 impact-predict（提交 d639605：本单 T-20261127-wave1 | 中 | 已处理 | [issues/T-20261127-wave1-tail-mines.md](issues/T-20261127-wave1-tail-mines.md) | — |
| P02 | T-20261127-wave1-tail-mines | 验收线退回（含健全性缺陷 1 个，自主返工）：In ownership_checker, make `bind:<name>@<seq>` tokens par | 高 | 已处理 | [issues/T-20261127-wave1-tail-mines.md](issues/T-20261127-wave1-tail-mines.md) | — |
<!-- ORCH:END:issues_index -->

### 3. 人工决策记录

<!-- ORCH:BEGIN:decisions_index -->
> 副本。用户裁定以交接单 / 提案附录为准；决策单全文见 decisions/。

| 编号 | 所属任务 | 决策主题 | 状态 | 结论摘要 | 详情 |
| :-- | :-- | :-- | :-- | :-- | :-- |
| Q01 | T-20261127-wave1-tail-mines | 范围变更：完成第 0 步结构设计卡、三张基线扫描矩阵（75+50+80 格）与 impact-predict（提交 d639605 | 已拍板 | 选 A：好的 | [decisions/T-20261127-wave1-tail-mines_Q1.md](decisions/T-20261127-wave1-tail-mines_Q1.md) |
<!-- ORCH:END:decisions_index -->

---

## 附录：给人看的任务说明与实施过程

> 本附录专门给项目负责人阅读。**附 1** 用人话讲清本批次的目标与方案；**附 2** 由编排器在每完成一步后自动追加人话过程、本地时间与耗时/Token 账单；**附 3** 汇总最终结果与需你留意的事。

### 附 1. 任务目标、背景与实施方案

本批次是 [Wave 1 尾部复盘与系统性加固方案](../../../plan/archive/2026-11-27_wave1_tail_hardening_plan.md) 切片 B 的第一张 **B1**（你 2026-11-27 拍板 `B-3step` + `顺序 1`，并定 `D299` 并入）。一单，实施 **`gemini-4-neon-high`**，独立验收 **`opus-high`**；带第 0 步，实施 90 分钟、验收 60 分钟。与编排器单 A-gate 零文件重叠，**现在即可开跑**。

#### 任务：`T-20261127-wave1-tail-mines` —— 清掉三颗会在随机 fuzz 里反复引爆的基线地雷，顺带修一处误拒

- **要解决什么问题？**
  1. **`D304`（🔴 Major，参考执行）：** Arena 可写切片取出来后，在内层块里再绑定一次视图（`val v: []i64 = m`），运行时把同一个守卫对象“复制”成两份，内层块结束先释放一次，函数结束再释放一次，报 `DOUBLE_DROP`。G-41 的主控 fuzz 就撞上了它。
  2. **`D305` + `D299`（两条 🔴 Major，检查器）：** 调用“函数值”时检查不全。`a[0]()`、`mk()()` 这种被调者不是名字或字段的写法，少传实参也不报错，运行时读到未初始化的形参；可空的函数值 `f: heap? fn(...)` 没判空就能直接调用，传 `null` 时运行出错。两条在同一个文件、同一个检查入口，一起修。
  3. **`D306`（🟡 Minor，检查器误拒）：** `if` / `match` 整句单独写、各分支块尾类型不同时（值本来就被丢弃），编译器误报“分支类型不兼容”。嵌套在外层分支里时同样误报，所以不能只补一行判断。
- **打算怎么改？**
  - `D304`：第 0 步先定方案。要么复制出的视图只借用、不负责释放；要么给守卫加引用计数，最后一个持有者释放。两种都要说清 Arena 的读写借用登记何时释放。
  - `D305` + `D299`：把“被调者是什么类型、要查什么”收成一个入口：可空函数没判空就报错，任何函数类型的被调者都校验实参个数与类型，不再按写法形状逐个补分支。
  - `D306`：把“这个值被丢弃了”做成一个从语句入口一路往下传的标志，四种控制流壳统一读它；值位置的检查保持不变。
- **会有什么影响？** 新增拒绝只该来自 `D305` / `D299` 的漏报收口；新增接受只该来自 `D306` 的误拒收口。`library/`、`benchmarks/` 若有变化逐条说明。
- **不做什么？** 不碰 `D300`（元组分量上的闭包调用误报）、`D298`；不改 `jrt` 的比较 / 算术（那是 B2a）；不改规范。

#### 开跑前需要你确认

1. **`D299` 的报码依据：** 台账写的是 `E0345`。第 0 步会逐字核对“可空值须先窄化才能调用”的现行条款，规范没写明调用位置时，会以决策单交你定。
2. 其余口径已在加固方案拍板时确认，无新问题。

#### 开跑

推送派单提交后运行 `node tools/orchestrator.ts run B-20261127-wave1-tail-mines`。

#### 详细文档链接
- 交接单：[T-20261127-wave1-tail-mines.md](../../../handoff/T-20261127-wave1-tail-mines.md)
- 台账：[`D299`](../../../ledger/compiler.md#d299)、[`D304`](../../../ledger/compiler.md#d304)、[`D305`](../../../ledger/compiler.md#d305)、[`D306`](../../../ledger/compiler.md#d306)
- 计划：[加固方案 §2 B1](../../../plan/archive/2026-11-27_wave1_tail_hardening_plan.md)

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 步骤 1：第 0 步：触点扫描与设计卡（待用户裁定）（2026-11-27 20:55:17 +09:00）

- **做了什么**：第 0 步已经把三组问题的设计方案、完整基线摸底和影响面预测都做好并落盘了，但查出两个必须先由你拍板才能开工的卡点。第一个最关键：交接单要求先确认检查器能挡住 Arena 切片视图活得比守卫长，我们实测发现检查器目前挡不住——在内层块取出的切片视图赋给外层变量、作为块尾传出或取子切片传出，再销毁 Arena 后都会零报错通过并触发释放后使用（UAF），光改运行时复制要么留下 UAF、要么偏离 P-35 的词法释放模型。第二个是 D299 调未判空函数值的报错码：现行规范说了可空值要先窄化、编译器和既有语料对不可调用值都报 E0345，但规范清单没明写调用位置，按交接单要求一起请你确认沿用 E0345。两个问题已合并进决策项，推荐选 A（扩单同修检查器来源根 + 运行时非拥有复制 + 沿用 E0345），拍板后第 0 步即可收口送审。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 15m25s · 测试耗时 0s · Token 454.2k（in 378.5k / out 75.6k / think 36.1k / cache 5.97M） · 1 轮
- **相关产出**：[docs/log/tasks/T-20261127-wave1-tail-mines.md](../../../log/tasks/T-20261127-wave1-tail-mines.md)

#### 步骤 2：人工决策 Q1（选 A）（2026-11-27 20:58:39 +09:00）

- **做了什么**：用户拍板选择 A（resume）：好的。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261127-wave1-tail-mines/decisions/T-20261127-wave1-tail-mines_Q1.md](decisions/T-20261127-wave1-tail-mines_Q1.md)

#### 步骤 3：第 0 步：触点扫描与设计卡（2026-11-27 21:02:42 +09:00）

- **做了什么**：已经按你拍板的 Q1 方案 A 定稿并提交了第 0 步完整设计卡。第一组 D304 方案已写死为“所有权检查器给局部 Arena 借用绑定盖上自身来源根（拦住跨块赋值、块尾传出、子切片逃逸和同根覆写）+ 运行时复制统一返回非拥有视图/值”，既彻底堵住 3 类 UAF 又完全忠实 P-35 的词法释放时机。第二组 D305+D299 收成唯一函数值调用入口并按确认沿用 E0345（顺带修掉语句位调用非函数字段/下标导致的内部崩溃），第三组 D306 用显式布尔参数下传丢弃位且不动 check 对外签名。待裁定项已清零，文档断链 0 个，现已准备好交独立核对线评审。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 4m · 测试耗时 0s · Token 68.6k（in 48.1k / out 20.5k / think 10.3k / cache 3.25M） · 2 轮
- **相关产出**：提交 `4a25416d` · [docs/log/tasks/T-20261127-wave1-tail-mines.md](../../../log/tasks/T-20261127-wave1-tail-mines.md)

#### 步骤 4：第 0 步独立核对（PASS_WITH_NOTES）（2026-11-27 21:05:31 +09:00）

- **做了什么**：这一步只看实施方的修复方案，没有动代码。三组问题的修法各自只落在一处，没有另建一套状态：Arena 守卫复制后被析构两次；函数值调用漏查实参个数、可空函数值没判空就能调用；丢弃位置误报类型错误。上一轮停单你拍板的两件事，即顺带补上所有权检查漏掉的守卫逃逸、未判空调用统一报 E0345，都已写进方案，已经没有要你再定的事项，可以直接开始编码。我抽查时补测到一个漏洞：把守卫直接放进结构体字面量后再释放 Arena，现在检查器一条诊断都不报，和方案里“释放 Arena 仍会报错”的说法对不上。这一条连同补语料、补撤回变异、别新增误报这几点，都写成补充要求交给实施方。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 2m46s · 测试耗时 0s · Token 1.41M（in 36 / out 13.9k / think 7.6k / cache 1.30M） · $1.29 · 20 轮
- **相关产出**：提交 `d955a523` · [docs/handoff/T-20261127-wave1-tail-mines.md](../../../handoff/T-20261127-wave1-tail-mines.md)

#### 步骤 5：编码与自检（2026-11-27 21:33:23 +09:00）

- **做了什么**：三组 Wave 1 尾部基线地雷（D304 Arena 守卫复制与局部来源根逃逸、D305+D299 函数值调用检查收口与语句位崩溃、D306 控制流四壳丢弃位下传）已全部根治并完成自检。导出副本上全量回归 41/41 通过、--catalog 309/309 一致、本批次 fuzz 种子 719674000（3000 轮）零健全性缺陷、impact_scan 默认与 --allow-vnext 预测外变化均为 0、6 刀撤回变异全部转红，preflight 与 docs_audit 均零错误通过，现可进入独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 27m50s · 测试耗时 0s · Token 419.6k（in 303.4k / out 116.2k / think 29.3k / cache 16.61M） · 3 轮
- **相关产出**：提交 `d7ba7e24` · [docs/log/tasks/T-20261127-wave1-tail-mines.md](../../../log/tasks/T-20261127-wave1-tail-mines.md) · [docs/handoff/T-20261127-wave1-tail-mines.md](../../../handoff/T-20261127-wave1-tail-mines.md)

#### 步骤 6：主控预检与全量回归（2026-11-27 21:36:32 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（41/41），已推送工作分支 orch/T-20261127-wave1-tail-mines。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 3m7s
- **相关产出**：提交 `3d151e64`

#### 步骤 7：验收前自动对齐最新基准（零冲突）（2026-11-27 21:36:34 +09:00）

- **做了什么**：最新基准 origin/develop（90396617）已无冲突并入任务分支（c3989f57）。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `c3989f57`

#### 步骤 8：独立验收（REWORK）（2026-11-27 21:53:10 +09:00）

- **做了什么**：Two of the three groups are fine: the check on calls through function values (D305+D299) and the discarded-position flag (D306) both passed the five-dimension holdout probes and every withdrawal mutation. The arena guard group (D304) fixes the original double free, but the checker change has a new hole. If a variable holding a guard is reassigned while a copy made through a function call is still alive, the arena can still be dropped, and the reference executor then reports a use-after-free. The pre-change code rejected this. Since this is a memory-safety defect the task introduced, I sent it back. The rework is clear: reassigning the guard's root variable must be rejected while views derived from it are alive, the same way ordinary local variables are already handled.
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 10m26s · 测试耗时 6m8s · Token 6.20M（in 86 / out 57.1k / think 24.2k / cache 5.94M） · $3.94 · 46 轮
- **相关产出**：提交 `6369ba69` · [docs/tests/2026-11-27_wave1_tail_mines_acceptance.md](../../../tests/2026-11-27_wave1_tail_mines_acceptance.md) · [docs/design/archive/v0.2-acceptance-probes/2026-11-27_wave1_tail_mines_acceptance_probes/A_arena/a01_ret_local_guard.jn](../../../design/archive/v0.2-acceptance-probes/2026-11-27_wave1_tail_mines_acceptance_probes/A_arena/a01_ret_local_guard.jn)（共 36 个探针文件） · [docs/handoff/T-20261127-wave1-tail-mines.md](../../../handoff/T-20261127-wave1-tail-mines.md)

#### 步骤 9：返工修改（第 1 轮）（2026-11-27 22:13:54 +09:00）

- **做了什么**：已按首轮验收退回清单把 D304 守卫根覆写漏洞和两条失效的域锁递归全部根治：现在把局部 Arena 守卫宿主接进了既有的根冻结检查，只要还有派生视图存活就禁止覆写、整变量可变借出或销毁该守卫变量（彻底堵住 b01/b05/b09/b11 的 UAF 与提前释锁，同时不影响无派生时的 a06 和单元素写入 a10），并修通了分支与空值合并下的切片域锁且不误伤单对象复制位。返工后 25 条验收留出探针全部符合预期、全量回归 41/41 通过、新种子 fuzz（719674002）零健全性缺陷、新增撤回变异全部转红，preflight 8/8 通过，可进入复核验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 20m43s · 测试耗时 0s · Token 242.7k（in 188.3k / out 54.3k / think 28.2k / cache 10.77M） · 4 轮
- **相关产出**：提交 `3f63932e` · [docs/log/tasks/T-20261127-wave1-tail-mines.md](../../../log/tasks/T-20261127-wave1-tail-mines.md) · [docs/handoff/T-20261127-wave1-tail-mines.md](../../../handoff/T-20261127-wave1-tail-mines.md)

#### 步骤 10：主控预检与全量回归（2026-11-27 22:17:05 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（41/41），已推送工作分支 orch/T-20261127-wave1-tail-mines。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 3m7s
- **相关产出**：提交 `915eee66`

#### 步骤 11：验收前自动对齐最新基准（零冲突）（2026-11-27 22:17:06 +09:00）

- **做了什么**：最新基准 origin/develop（cfb2780c）已无冲突并入任务分支（866f96fc）。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `866f96fc`

#### 步骤 12：独立返工复核（PASS）（2026-11-27 22:27:45 +09:00）

- **做了什么**：The first round found that reassigning a variable that holds an arena guard could free arena memory while a copy was still in use. In the rework the checker now rejects any overwrite of the guard holder while a copy of it is alive, the same rule ordinary local variables already follow. That closes the use-after-free and the early release of the read lock, and two lock paths that previously did nothing (if-branches and the `??` operator) now work. I re-ran all the earlier probes plus 9 new ones, and each of the 4 code withdrawals made the tests fail the way it should, so the fix is properly locked in by tests. All four ledger items are now accepted as root fixes.
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 4m29s · 测试耗时 6m9s · Token 4.27M（in 36 / out 17.4k / think 3.6k / cache 4.20M） · $1.61 · 19 轮
- **相关产出**：提交 `7e8d7b22` · [docs/design/archive/v0.2-acceptance-probes/2026-11-27_wave1_tail_mines_acceptance_probes/C_rework/c01_mut_arg_overwrite.jn](../../../design/archive/v0.2-acceptance-probes/2026-11-27_wave1_tail_mines_acceptance_probes/C_rework/c01_mut_arg_overwrite.jn)（共 10 个探针文件） · [docs/tests/2026-11-27_wave1_tail_mines_acceptance_rework.md](../../../tests/2026-11-27_wave1_tail_mines_acceptance_rework.md) · [docs/handoff/T-20261127-wave1-tail-mines.md](../../../handoff/T-20261127-wave1-tail-mines.md)
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261127-wave1-tail-mines · Wave 1 尾部基线地雷清障：D304 Arena 守卫复制二次析构、D305 + D299 函数值调用检查收成一个入口、D306 丢弃位标志下传

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 1h44m（Agent 1h25m + 测试 18m31s）
- **累计 Token 与费用**：agy 1.18M · claude 11.88M ($6.84)
- **详细文档**：[任务日志](../../../log/tasks/T-20261127-wave1-tail-mines.md) · [交接单](../../../handoff/T-20261127-wave1-tail-mines.md) · [详细流水](runs/T-20261127-wave1-tail-mines.md)
- **需你留意的任务事项（共 12 项）**：
  - Q1 选 A 扩单同修 ownership_checker Arena 局部守卫跨块逃逸 UAF（p1/p2/p3 及 if is 模式绑定）与第 0 步核对补充 #2 的直入构造式/元组域锁（W { f: s.get()? }; drop a / (s.get()?, 1); drop a），patch_census 因此在 ownership_checker.ts 净增 S +2（全仓 R 净减 -2）。
  - D299 按 Q1 选 A 确认对未窄化可空函数值与非函数值调用统一报 E0345，本单不改规范；core/01 §1.4 第 1 条与 next/08 E0345 卡片正文留待后续常规规范维护补写“调用位置”字样。
  - 按实施 SOP §4.3 连带修复语句位非函数调用（h.x(4) / a[0](4)）在基线抛 TyCoverageError 崩溃的问题（p4），收口后统一报 E0345；另通过 sig === null 守卫避免误伤 @builtin 蓝图同时含字段与同名方法（如 ArenaSlice.len / SlotBuf.cap）。
  - 既有 D300（元组分量闭包调用 t.p0(...) 报 E0339）按交接单范围未碰，矩阵 2 参照行 5/5 格保持既有结论。
  - D306 显式丢弃位标志下传同时关闭了基线 void 函数体/多行闭包体/循环体尾部的无分号异型 if/match/catch 误报（p5），且保持导出 check 5 参数签名不变。
  - 首轮验收提到的 a06（无派生存活时守卫宿主重赋值后放行 drop a）已由新增正例语料 E0202-P29（mode: run）锁死，b09/b05/a08/a12 均已由独立反例语料 E0202-N105..N108 锁死。
  - a12（s.get_opt() ?? base.as_slice()）依据 next/04 §4.2（L367/L393：get_opt() 成功时入 active_slice_reads 并持 KR，同函数派生借用存活期间禁 drop 所属 BumpArena 报 E0202）直接生效，同时通过嵌套传 allowSingleObjGet=false 保护了单对象复制位 opt ?? p.get()?（E18/E29 AL/copy/coalesce_get_drop 零误锁），无需另登规范缺口台账。
  - Overwriting a guard holder while a derived copy is alive (whole variable, field, whole struct, own/drop) is now uniformly E0202. Single-element index writes are not frozen and are left to the next/04 §4.2 runtime checkpoint.
  - New acceptance: reassigning a guard holder and then dropping its Arena is allowed when no derived binding is alive (E0202-P29, probes a06/c08); the baseline rejected this conservatively.
  - New rejection: dropping the Arena while a guard carried through an if-arm constructor or `get_opt() ?? …` is alive is now E0202 (E0202-N107/N108). The latter matches the baseline, which already reports E0202 when `get_opt()` is bound directly.
  - Gate coverage: impact_scan only scans in-repo corpus files, and none of the new acceptances or rejections above had corpus coverage before the rework, so 0 out-of-prediction changes only shows that existing corpus results did not change.
  - D300 (tuple-component closure call `t.p0()` wrongly reports E0339) is outside this task's scope and remains open.
<!-- ORCH:END:human_summary -->
