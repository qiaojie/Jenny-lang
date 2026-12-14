# 批次 `B-20261202-d342-shell-implicit-move` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261202-d342-shell-implicit-move | 根治 D342（🔴 Major）：控制流壳（if/match/catch）与可空短路（?? / coalesce）隐式移交 UniqueMove 绑定的所有权消费收口 | — | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 7/7） | orch/T-20261202-d342-shell-implicit-move | [交接单](../../../handoff/T-20261202-d342-shell-implicit-move.md) · [流水](runs/T-20261202-d342-shell-implicit-move.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P01 | T-20261202-d342-shell-implicit-move | 【流程摩擦·agy-code·第 0 步：写设计卡】交接单 T-20261202-d342-shell-implicit-move.md / §用户已定第 2  | 低 | 已处理 | [issues/T-20261202-d342-shell-implicit-move.md](issues/T-20261202-d342-shell-implicit-move.md) | — |
| P02 | T-20261202-d342-shell-implicit-move | 完成 D342 第 0 步全 BcExpr 触点审计、结构设计卡、导出副本原型 7,382 文件预扫（0 新增拒绝）及 ：交接单 T-20261202-d342 | 低 | 已处理 | [issues/T-20261202-d342-shell-implicit-move.md](issues/T-20261202-d342-shell-implicit-move.md) | — |
| P03 | T-20261202-d342-shell-implicit-move | 【流程摩擦·claude-acceptance·独立验收与对齐基准】验收 SOP §3 五维探针表第 2 维要求构造 use pkg.{Item as Alia | 低 | 已处理 | [issues/T-20261202-d342-shell-implicit-move.md](issues/T-20261202-d342-shell-implicit-move.md) | — |
<!-- ORCH:END:issues_index -->

### 3. 人工决策记录

<!-- ORCH:BEGIN:decisions_index -->
> 副本。用户裁定以交接单 / 提案附录为准；决策单全文见 decisions/。

| 编号 | 所属任务 | 决策主题 | 状态 | 结论摘要 | 详情 |
| :-- | :-- | :-- | :-- | :-- | :-- |
| Q01 | T-20261202-d342-shell-implicit-move | 范围变更：完成 D342 第 0 步全 BcExpr 触点审计、结构设计卡、导出副本原型 7,382 文件预扫（0 新增拒绝）及  | 已拍板 | 选 A：按推荐 | [decisions/T-20261202-d342-shell-implicit-move_Q1.md](decisions/T-20261202-d342-shell-implicit-move_Q1.md) |
<!-- ORCH:END:decisions_index -->

---

## 附录：给人看的任务说明与实施过程

### 附 1：批前审阅说明（给负责人）

- **这批解决什么问题**：关闭 Wave 3 `S2.8-Z` 出口前必须清零的基线 🔴 Major 内存健全性缺陷 **[`D342`](../../../ledger/compiler.md#d342)**——现行 `ownership_checker.ts` 在产值控制流壳（`if`/`match`/`catch`，含只读借用实参位如 `peek(if c { r1 } else { r2 })` 与 `return if c { r1 } else { r2 }`）及可空合并短路（`o1 ?? r2`、`o ?? return ...`）处未按消费/返回规则校验 `UniqueMove` 具名绑定，导致漏写 `own` 或返回只读形参时 `check` 零诊断放行、`jrt` 触发 `[READ_MOVED]` 或 `[DOUBLE_DROP]`。
- **用户已定口径（方案 A）**：非返回消费/产值位缺 `own` 统一报 `E0211`；`return` 壳臂尾对齐 `return r1` 免写 `own`（拥有绑定置 `Moved` 走 $\phi$-Join，非拥有绑定报 `E0211`）。
- **并发安全性**：仅触碰 `ownership_checker.ts` 消费/分支段落，与 `B-20261202-s2-8-prep` 100% 零冲突；建议现在与 `S2.8-prep` 及 `Builtin-Prep-1`/`2` 并行开跑（抢在 `Builtin-Prep-3` 之前合入）。

### 附 2：任务实施记录

<!-- ORCH:BEGIN:human_runs -->
*尚未开始执行。*
<!-- ORCH:END:human_runs -->

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 步骤 1：第 0 步：触点扫描与设计卡（待用户裁定）（2026-12-03 02:18:24 +09:00）

- **做了什么**：第 0 步已经把控制流壳和可空短路的所有消费点位盘查清楚，并在独立导出副本上验证了方案原型：全仓 7,382 个文件新增误拒为 0，原本的运行期违例全部挡住。不过实测暴露出一个无法绕开的口径冲突：交接单一边要求 return 里的 catch 成功边免写 own，另一边又禁止改代码生成器 gen.ts，而现行 gen.ts 对 catch 左侧只会复制不会移交，不改它就放行必然在运行期爆释放后使用（UAF）。请你在“推荐：不改 gen.ts、要求 catch 左侧写 own”和“扩单改 gen.ts”之间拍板；另外顺手扫出的 4 项基线独立高危内存漏洞（o?、嵌套丢弃块尾、val 解构临时、catch 转 dyn）已全部领号登记到台账 D359～D362 供单独排期。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 21m55s · 测试耗时 0s · Token 507.3k（in 402.0k / out 105.3k / think 55.7k / cache 13.55M） · 1 轮
- **相关产出**：[docs/log/tasks/T-20261202-d342-shell-implicit-move.md](../../../log/tasks/T-20261202-d342-shell-implicit-move.md)

#### 步骤 2：人工决策 Q1（选 A）（2026-12-03 02:19:37 +09:00）

- **做了什么**：用户拍板选择 A（resume）：按推荐。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261202-d342-shell-implicit-move/decisions/T-20261202-d342-shell-implicit-move_Q1.md](decisions/T-20261202-d342-shell-implicit-move_Q1.md)

#### 步骤 3：第 0 步：触点扫描与设计卡（2026-12-03 02:21:01 +09:00）

- **做了什么**：已按你拍板的选项 A 更新第 0 步设计卡：不动代码生成器 gen.ts，catch 左侧成功边即使在 return 里也要求显式写 own，catch 臂尾仍免写 own，待用户裁定项已清零。方案原型此前已在全仓 7,382 个文件上验证通过（0 新增误拒，仅 2 个既有负例探针补报漏检的 E0211），外围扫出的 4 项基线独立高危缺陷也已入账 D359～D362。现在交由验收线核对第 0 步，放行后即可直接编码。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 1m20s · 测试耗时 0s · Token 18.7k（in 14.5k / out 4.2k / think 1.1k / cache 1.50M） · 2 轮
- **相关产出**：提交 `191bd91f` · [docs/log/tasks/T-20261202-d342-shell-implicit-move.md](../../../log/tasks/T-20261202-d342-shell-implicit-move.md)

#### 步骤 4：第 0 步独立核对（PASS_WITH_NOTES）（2026-12-03 02:25:22 +09:00）

- **做了什么**：这一步只审 D342 的修复方案：if/match/catch 和 ?? 这类“分支取值”写法会悄悄把资源搬走，运行时出现读已移走或重复释放。方案只改所有权检查器，把这些位置统一接到一个判定入口，用户 Q1 选的 A 也已落实，结构上没有问题，可以开工。我在 /tmp 用临时探针抽查了一下，发现一个回归风险：分支某臂是 die() 这类永不返回的调用时，原来按“到此为止”处理，新方案容易丢掉这个判断，导致后面的代码被误报。另外还有几项口径要写清楚，比如语句位的 catch 和 return 里的 ?? 都要写 own。这些都写进补充要求带给实施方，编码时一并验证。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 4m12s · 测试耗时 0s · Token 3.36M（in 72 / out 23.2k / think 14.6k / cache 3.22M） · $1.97 · 39 轮
- **相关产出**：提交 `10d94ae3` · [docs/handoff/T-20261202-d342-shell-implicit-move.md](../../../handoff/T-20261202-d342-shell-implicit-move.md)

#### 步骤 5：编码与自检（2026-12-03 03:06:53 +09:00）

- **做了什么**：已按你拍板的方案 A 根治 D342：所有产值控制流壳（if / match / catch）和可空短路（?? / coalesce）都已收口到同一套所有权消费规则，漏写 own 或返回借用绑定会被静态拦住，return 里的拥有绑定仍免写 own，同时还把 ?? 改成真正的短路合流，顺带堵住了自定义 drop 效果推导的一处漏报和两处误报。提交态干净导出副本上全量回归 45/45 全绿、全仓 7,382 个文件影响面预扫 0 预测外变化、新种子 684224000 常规与压力模糊测试 0 缺陷，4 刀撤回变异全部变红，preflight 退出码 0，已移交独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 41m25s · 测试耗时 0s · Token 277.8k（in 215.2k / out 62.6k / think 19.1k / cache 30.97M） · 3 轮
- **相关产出**：提交 `d21a71c7` · [docs/log/tasks/T-20261202-d342-shell-implicit-move.md](../../../log/tasks/T-20261202-d342-shell-implicit-move.md) · [docs/handoff/T-20261202-d342-shell-implicit-move.md](../../../handoff/T-20261202-d342-shell-implicit-move.md)

#### 步骤 6：主控预检与全量回归（2026-12-03 03:11:49 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（45/45），已推送工作分支 orch/T-20261202-d342-shell-implicit-move。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 4m52s
- **相关产出**：提交 `dddfcf93`

#### 步骤 7：独立验收（PASS_WITH_NOTES）（2026-12-03 03:39:40 +09:00）

- **做了什么**：这一单让编译器在 if/match/catch 和 ?? 的结果里遇到独占资源却没写 own 时直接报错。改之前这类代码能编译过，运行时会出现重复释放、读到已搬走的值等内存错误。我在基线和新版本上各跑了 40 组自己写的对抗用例，又把关键检查逐个撤掉验证测试能抓住，全部符合预期，也没有误伤正常写法，所以给通过。另外顺手发现一个老问题：分支里取 heap 闭包视图时少报一条 E0205，基线本来就有，和本单无关，已登记为 D363 留待以后排期。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 14m39s · 测试耗时 8m · Token 9.00M（in 134 / out 53.1k / think 12.1k / cache 8.77M） · $4.24 · 70 轮
- **相关产出**：提交 `414c2b79` · [docs/tests/2026-12-02_d342_shell_implicit_move_acceptance.md](../../../tests/2026-12-02_d342_shell_implicit_move_acceptance.md) · [docs/design/archive/v0.2-acceptance-probes/2026-12-02_d342_shell_implicit_move_acceptance_probes/README.md](../../../design/archive/v0.2-acceptance-probes/2026-12-02_d342_shell_implicit_move_acceptance_probes/README.md)（共 64 个探针文件） · [docs/handoff/T-20261202-d342-shell-implicit-move.md](../../../handoff/T-20261202-d342-shell-implicit-move.md)

#### 步骤 8：合入本地 develop 并关闭（2026-12-03 03:39:43 +09:00）

- **做了什么**：独立验收通过（PASS_WITH_NOTES），已自动合入本地 develop（6f66985f，未推送）并同步 plan.md。
- **执行信息**：claude-acceptance · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `6f66985f`
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261202-d342-shell-implicit-move · 根治 D342（🔴 Major）：控制流壳（if/match/catch）与可空短路（?? / coalesce）隐式移交 UniqueMove 绑定的所有权消费收口

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 1h36m（Agent 1h23m + 测试 12m53s）
- **累计 Token 与费用**：agy 803.7k · claude 12.35M ($6.21)
- **详细文档**：[任务日志](../../../log/tasks/T-20261202-d342-shell-implicit-move.md) · [交接单](../../../handoff/T-20261202-d342-shell-implicit-move.md) · [详细流水](runs/T-20261202-d342-shell-implicit-move.md)
- **需你留意的任务事项（共 9 项）**：
  - 语句丢弃位 catch 对 UniqueMove 具名绑定缺 own 静态报 E0211（E0211-N105），补齐 (own r) catch _ { own r2 }; 后正常运行 0 违例（E0211-P21），void ! E 与 i64 ! NErr 不受影响。
  - 同步更新了 compiler/tests/sema/run_tests.ts:825-875 中 2 条早期 M1 ?? return/break/continue 夹具（原夹具直接把只读 heap? Node 无 own 传入 ??，属 D342 漏洞形态），改用 own x / i64? 后保持原测试意图并恢复 E9 全绿。
  - && / || 逻辑短路分支强制 effDest="discard" 后不再向 D133 tmps 登记布尔分支 fwd 项，不影响析构记账；?? 真短路分支同步修复 (own o) ?? (own r2) 的 D133 E0204 漏报与 return if 双边/臂内局部返还的 2 处 E0204 误报。
  - 第 0 步外围审计新登记的 4 项基线独立 🔴 Major 台账 D359～D362（PropagateExpr、gen.ts 无分号嵌套丢弃块尾、val 解构临时、catch 栈 dyn 临时）未混入本单，请单独高优排期。
  - 新登记台账 D363（🟡 Minor，基线既有，与本单根因独立）：控制流壳臂尾的 *p（p: heap fn）绕过附录 C R3，漏报 E0205；merge-base 基线同样漏报，参考执行未观测到违例。
  - 实施方第 0 步登记的 D359～D362（🔴 Major ×4，基线既有）仍为开放，需另单高优排期。
  - 门禁覆盖面提醒：&&/|| 强制丢弃（isLogicBin）只有 E9 的 multi_left_chain 一条单测锁住，R4 E0322 去重只由 ownership_tests 精确计数锁住；isLogicBin 用源节点 BinaryExpr 判别，以后 IR 给 branch 加判别字段时可以替换。
  - 口径补记（Q1=A）：catch 成功边在任何位置都要显式 own（含 return r catch … 与语句位 r catch _ { r2 };），return 位的 catch 臂尾免写 own；void ! E 与 i64 ! E 的 catch 不受影响。
  - 顺带收益：return 壳各路径都返回同一拥有绑定时，基线误报的 E0204 已消除（H33、E0204-P35），单边移出仍准确报 E0204。
- **流程摩擦（供后续优化流程，共 2 项）**：
  - 【流程摩擦·agy-code·第 0 步：写设计卡】交接单 T-20261202-d342-shell-implicit-move.md / §用户已定第 2 条要求 return 位 catch 成功边免写 own 且 §3 禁止修改 gen.ts / 实测 gen.ts:4212-4213 对 CatchExpr.inner 恒发 rt.use 复制导致两条要求互斥且放行必现 [UAF] / 已在第 0 步写明实测证据并挂 Q1 触发 NEED_HUMAN 请用户拍板。
  - 【流程摩擦·claude-acceptance·独立验收与对齐基准】验收 SOP §3 五维探针表第 2 维要求构造 use pkg.{Item as Alias}，但现行文法 ImportDecl 没有 as 重命名，导入写法也是 import 而不是 use；第 4 维的局部遮蔽在 Jenny 里本身会报 E0316。验收线改用 type 别名承担重命名，遮蔽探针在带 E0316 的前提下比较遮蔽版和改名版结论是否一致。
<!-- ORCH:END:human_summary -->
