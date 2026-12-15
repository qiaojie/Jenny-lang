# 批次 `B-20261215-fvm-5` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261215-fvm-5-vacuity-check-deny-vacuous | FVM-5：组件 1D 两步契约与循环空洞检测（FV_VACUOUS_*、RC5 豁免与 --deny-vacuous） | — | agy-code → claude-acceptance | 实施中 | 待验收 | 独立验收与对齐基准（进度 5/7） | orch/T-20261215-fvm-5-vacuity-check-deny-vacuous | [交接单](../../../handoff/T-20261215-fvm-5-vacuity-check-deny-vacuous.md) · [流水](runs/T-20261215-fvm-5-vacuity-check-deny-vacuous.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P01 | T-20261215-fvm-5-vacuity-check-deny-vacuous | 完成 FVM-5 第 0 步全仓触点扫描与设计卡落盘（0aa24b96c），但实测发现现行 fv/adt.ts 尚不支持：FVM-5 交接单 §2.2 第 2  | 高 | 已处理 | [issues/T-20261215-fvm-5-vacuity-check-deny-vacuous.md](issues/T-20261215-fvm-5-vacuity-check-deny-vacuous.md) | — |
| P02 | T-20261215-fvm-5-vacuity-check-deny-vacuous | 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单 §2.1#3 第 2 点把循环体空洞查询的触发条件写得和上位 v2.1 组件 1 | 低 | 已处理 | [issues/T-20261215-fvm-5-vacuity-check-deny-vacuous.md](issues/T-20261215-fvm-5-vacuity-check-deny-vacuous.md) | — |
<!-- ORCH:END:issues_index -->

### 3. 人工决策记录

<!-- ORCH:BEGIN:decisions_index -->
> 副本。用户裁定以交接单 / 提案附录为准；决策单全文见 decisions/。

| 编号 | 所属任务 | 决策主题 | 状态 | 结论摘要 | 详情 |
| :-- | :-- | :-- | :-- | :-- | :-- |
| Q01 | T-20261215-fvm-5-vacuity-check-deny-vacuous | 范围变更：完成 FVM-5 第 0 步全仓触点扫描与设计卡落盘（0aa24b96c），但实测发现现行 fv/adt.ts 尚不支持 | 已拍板 | 选 A：按推荐 | [decisions/T-20261215-fvm-5-vacuity-check-deny-vacuous_Q1.md](decisions/T-20261215-fvm-5-vacuity-check-deny-vacuous_Q1.md) |
<!-- ORCH:END:decisions_index -->

---

## 附录：给人看的任务说明与实施过程

### 附 1：批前审阅说明（给负责人）

- **背景与目标**：本批次为形式化验证线 Phase 2 首单前置小单 **`FVM-5`**，按已整案拍板的 `fv_hardening_and_contract_audit_design.md v2.1` §2.1 **组件 1D**、§4 `FVH-Q2`/`FVH-Q7 = b` 与附录 C `RC5` 落地空洞契约与循环检测：
  1. **专用正常返回锚点 + 两步 Z3 增量空洞查询**：仅在函数全部 `VirGoal` 证毕且含后置/出口不变式时，于同一 Z3 会话增量执行查询 ①（`FV_VACUOUS_REQUIRES`，拦截永假前置）与查询 ②（`FV_VACUOUS_NO_RETURN`，含 `-> never` 豁免、`RC5` `"contracts"` 显式发散循环豁免与 TCB 归因），并对带用户 `invariant` 的非常量界循环执行受控 `FV_VACUOUS_LOOP_BODY` 提示；
  2. **报告层归属与 `--deny-vacuous`**：按 `FVH-Q7 = b` 全部告警归 `compiler/src/fv/types.ts` 报告层（零 `R15 §2` 改动）；默认告警不改退出码 `0`，传 `--deny-vacuous` 时仅对 `FV_VACUOUS_REQUIRES` 与非豁免 `FV_VACUOUS_NO_RETURN` 返回退出码 `1`，为后续 `std` 规模扩写提供契约质量防呆。
- **防撞与并发**：本单严格只改 `compiler/src/fv/{types,vir,loop_cut,vcgen,smt_emit,solver_proc,index}.ts`、`compiler/tests/fv/**` 与设计文档进度行（**不碰 `vir_lower.ts` / `call_graph.ts`**），与同拍并行批次 **`B-20261215-s3-spin-4`** 物理 **0 文件重叠**；并配置 `regress_only`（`E8,E19,E37,E38,E43,E51,E52`）+ 非 `fv/` 影响路径失败关闭白名单以大幅压缩单轮回归耗时。
- **开跑前置**：推送本地 `develop` 后运行 `node tools/orchestrator.ts run B-20261215-fvm-5`。

### 附 2：任务实施记录

<!-- ORCH:BEGIN:human_runs -->
*尚未开始执行。*
<!-- ORCH:END:human_runs -->

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 步骤 1：第 0 步：触点扫描与设计卡（待用户裁定）（2026-12-15 18:18:53 +09:00）

- **做了什么**：我已经完成了 FVM-5 空洞检测的摸底和第 0 步设计卡（6 处退出点区分、复用同一个 Z3 会话增量查询、死循环发散豁免的图判定、存量 93 条用例兼容性全部核清并提交了设计卡）。但实测发现，现在验证器底层压根还不认识 never 返回类型，写一个返回 never 的函数会被直接拒掉，而交接单既要求实测返回 never 函数的豁免逻辑，又没把负责类型转换的那个文件放进允许修改名单。因为扩大改动文件名单和改用内部构造用例测豁免都会改变任务边界，我先按规矩停下来请你拍板选哪种方案（推荐允许顺手补 25 行左右支持顶层 never 返回，且与并行批仍然零冲突）。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 12m22s · 测试耗时 0s · Token 738.4k（in 661.2k / out 77.3k / think 55.2k / cache 8.16M） · 1 轮
- **相关产出**：[docs/log/tasks/T-20261215-fvm-5-vacuity-check-deny-vacuous.md](../../../log/tasks/T-20261215-fvm-5-vacuity-check-deny-vacuous.md)

#### 步骤 2：人工决策 Q1（选 A）（2026-12-15 18:20:55 +09:00）

- **做了什么**：用户拍板选择 A（resume）：按推荐。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261215-fvm-5/decisions/T-20261215-fvm-5-vacuity-check-deny-vacuous_Q1.md](decisions/T-20261215-fvm-5-vacuity-check-deny-vacuous_Q1.md)

#### 步骤 3：第 0 步：触点扫描与设计卡（2026-12-15 18:24:02 +09:00）

- **做了什么**：已按你的 Q1 拍板（选 A）更新并提交了 FVM-5 第 0 步设计卡，把支持顶层 never 返回的最小改动、防扩散拦截防线和端到端 Z3 用例完整落进了设计方案，同时保持不碰并行批会动到的核心降级文件、做到物理零冲突。设计卡里的待裁定项现已清零，仅留两项常规工程口径请独立核对线顺带确认，现交由第 0 步核对。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 3m4s · 测试耗时 0s · Token 70.7k（in 45.1k / out 25.6k / think 2.2k / cache 2.74M） · 2 轮
- **相关产出**：提交 `4f74abe5` · [docs/log/tasks/T-20261215-fvm-5-vacuity-check-deny-vacuous.md](../../../log/tasks/T-20261215-fvm-5-vacuity-check-deny-vacuous.md)

#### 步骤 4：第 0 步独立核对（PASS_WITH_NOTES）（2026-12-15 18:29:31 +09:00）

- **做了什么**：这一步只审实施方写的“怎么做”方案，没有改代码。方案找准了所有要动的地方（循环剪切后 6 个停机点里哪 2 个算真正返回、复用同一个 Z3 会话做额外查询、发散循环豁免的判定算法），结构干净，没有另起一套状态表，预计也不影响 jenny check 的任何诊断，所以放行进入编码。附了几条补充要求：一是按已拍板设计，循环体空洞检查只对带 ensures 或出口不变式的函数做，交接单这里写宽了，以设计文档为准；二是没有验证目标的函数不能因为新增的空洞检查而在没装 Z3 的机器上变成报错；三是 TCB 归因只能写成“可能相关”，不能说成已经证明有依赖。另外，方案在发散豁免上多加了一条“循环体确实能进入”的守卫，这是对设计文字的合理细化，已列为告知项，请您知悉。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 5m25s · 测试耗时 0s · Token 2.08M（in 44 / out 33.6k / think 25.5k / cache 1.91M） · $2.09 · 25 轮
- **相关产出**：提交 `7f1817cb` · [docs/handoff/T-20261215-fvm-5-vacuity-check-deny-vacuous.md](../../../handoff/T-20261215-fvm-5-vacuity-check-deny-vacuous.md)

#### 步骤 5：编码与自检（2026-12-15 18:51:14 +09:00）

- **做了什么**：本次按设计方案和用户 Q1 拍板完成了形式化验证的空洞检测闭环：在复用的同一个 Z3 会话里，先查前置条件是否永假，再查正常返回路径是否可达并区分显式发散循环与永不返回函数的豁免，最后补充检查非常量界循环体是否被不变式意外卡死，同时接通了 --deny-vacuous 阻断开关和顶层状态汇总。提交态主控自检全绿，包括 30 组纯单测和 75 组真实 Z3 健全性用例，新增空洞查询在整数与位向量两档下实测只增加 0 到 3 毫秒，5 刀撤回变异在导出副本上全部被测试击杀。全过程零临时补丁，也完全没有碰并行批次会改的文件，现已整理好任务日志和交接汇总等待独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 17m43s · 测试耗时 3m58s · Token 604.2k（in 506.7k / out 97.5k / think 24.5k / cache 28.44M） · 3 轮
- **相关产出**：提交 `5ddb7d6a` · [docs/log/tasks/T-20261215-fvm-5-vacuity-check-deny-vacuous.md](../../../log/tasks/T-20261215-fvm-5-vacuity-check-deny-vacuous.md) · [docs/handoff/T-20261215-fvm-5-vacuity-check-deny-vacuous.md](../../../handoff/T-20261215-fvm-5-vacuity-check-deny-vacuous.md)

#### 步骤 6：主控预检与定向回归（--only E8,E19,E37,E38,E43,E51,E52）（2026-12-15 18:52:04 +09:00）

- **做了什么**：主控预检与定向回归（7/7（--only E8,E19,E37,E38,E43,E51,E52））全部通过，已推送工作分支 orch/T-20261215-fvm-5-vacuity-check-deny-vacuous。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 45s
- **相关产出**：提交 `ccc7f431`
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261215-fvm-5-vacuity-check-deny-vacuous · FVM-5：组件 1D 两步契约与循环空洞检测（FV_VACUOUS_*、RC5 豁免与 --deny-vacuous）

- **结论**：进行中（当前阶段：独立验收与对齐基准）。
- **总耗时拆解**：总 43m17s（Agent 38m34s + 测试 4m43s）
- **累计 Token 与费用**：agy 1.41M · claude 2.08M ($2.09)
- **详细文档**：[任务日志](../../../log/tasks/T-20261215-fvm-5-vacuity-check-deny-vacuous.md) · [交接单](../../../handoff/T-20261215-fvm-5-vacuity-check-deny-vacuous.md) · [详细流水](runs/T-20261215-fvm-5-vacuity-check-deny-vacuous.md)
- **需你留意的任务事项（共 5 项）**：
  - 已按用户决策 Q1（选 A）增量支持顶层 -> never 返回类型并在真实 Z3 套件跑通正反例，非顶层返回位三层失败关闭，全程未触碰 vir_lower.ts 与 call_graph.ts。
  - RC5 发散豁免在循环出口不可达基础上叠加循环体起始可达（reach(bodyBlock)=sat）作为解释性收紧；无循环调用方直接调用 contracts 档已证毕 ensures false 被调方按 RC5 字面不豁免（已在 E52 锁定）。
  - TCB 归因采用方案（a）机械依赖判定（检查 unverified_ensures assume 前后可达变量由 sat 变为 unsat），避免未阻断路径的 TCB 条目误挂归因。
  - 零目标但带 ensures 的函数按需探测 Z3，缺少 Z3 时仅将该函数记为 vacuityStatus=inconclusive，不把报告升级为 solver_error 或退出码 2。
  - 本单无需更新台账（docs/ledger 零改动），同会话空洞检测在 Int 与 BitVec 双档实测额外开销为 0–3 ms/函数。
- **流程摩擦（供后续优化流程，共 1 项）**：
  - 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单 §2.1#3 第 2 点把循环体空洞查询的触发条件写得和上位 v2.1 组件 1D#2 / FVH-Q2 拍板行不一致（漏了“含后置/出口不变式”前提），实施方据此设计了无后置目标函数的入口可达守卫并列为确认项；验收线按交接单自带的“以上位已拍板正文为准”条款裁定后放行，没有停单。
<!-- ORCH:END:human_summary -->
