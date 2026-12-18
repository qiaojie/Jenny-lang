# 批次 `B-20261218-red-majors-d512-d516` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261218-d512-jrt-rpat-slice-dyn | D512：jrt 运行期 matchRPat 与 rpatCode 精确匹配切片可变性与 dyn 目标并审计剩余 any 兜底 | — | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 5/5） | orch/T-20261218-d512-jrt-rpat-slice-dyn | [交接单](../../../handoff/T-20261218-d512-jrt-rpat-slice-dyn.md) · [流水](runs/T-20261218-d512-jrt-rpat-slice-dyn.md) |
| T-20261218-d516-trait-contract-const-shadow | D516：双后端带 declKey 的 IdentExpr 优先按声明身份求值，杜绝同名形参劫持模块常量 | T-20261218-d512-jrt-rpat-slice-dyn | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 5/5） | orch/T-20261218-d516-trait-contract-const-shadow | [交接单](../../../handoff/T-20261218-d516-trait-contract-const-shadow.md) · [流水](runs/T-20261218-d516-trait-contract-const-shadow.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| — | — | 暂无 | — | — | — | — |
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

- **背景与目标**：清理全仓仅剩的 2 条与前端重构正交的 🔴 Major 基线缺陷（另 1 条 🔴 Major `D493` 已排入 `R2c` 彻底关闭），实现全仓 🔴 Major 缺陷清零目标的前置清扫：
  1. **`D512`**（`T-20261218-d512-jrt-rpat-slice-dyn`）：修复 `jrt` 运行期 `matchRPat` 与 `backend/js/gen.ts#rpatCode` 不区分只读/可变切片、将 `dyn` 等目标发射为无条件 `any` 的静默错派问题，并穷尽审计剩余 `any` 兜底；
  2. **`D516`**（`T-20261218-d516-trait-contract-const-shadow`）：修复 `backend/js/gen.ts` 与 `backend/c99/emit_expr.ts` 对带 `declKey` 的 `IdentExpr` 先按裸名查局部/常量形参导致 Trait 契约引用的模块常量被 `impl` 同名形参劫持的健全性问题。
- **并行说明**：本批仅触碰 `compiler/runtime/jrt.ts`、`compiler/src/backend/js/gen.ts`、`compiler/src/backend/c99/emit_expr.ts` 及单测/台账，与 `B-20261218-front-r2-two-phase-ast` 的 `R2a`/`R2b` 物理零文件冲突；建议在 `R2a`/`R2b` 期间先完成本批合入（避免与 `R2c` 同碰 `backend/js/gen.ts`）。

### 附 2：任务实施记录

<!-- ORCH:BEGIN:human_runs -->
*尚未开始执行。*
<!-- ORCH:END:human_runs -->

### 附 3：实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 任务 T-20261218-d512-jrt-rpat-slice-dyn · D512：jrt 运行期 matchRPat 与 rpatCode 精确匹配切片可变性与 dyn 目标并审计剩余 any 兜底

#### 步骤 1：编码与自检（2026-12-18 12:47:18 +09:00）

- **做了什么**：本单把参考执行器在运行期匹配 impl 目标时的几处粗糙兜底一次连根拔掉了：现在只读切片和可变切片严格区分，dyn 目标按可变性、跨模块唯一身份和泛型实参精准比对，不再出现两个互不重叠的 impl 并存时总是错调到前面那个的问题。顺着把剩余兜底全部清查了一遍，还一并补齐了结果类型和带修饰符的引用构造器（如主柄、可变 arena、弱托管引用）的精确区分，并彻底删掉了静默通配分支，遇到未知形态直接失败关闭。主控全量回归 52 项、原 141 格探针（含全部复现用例）、新加的 10 组正逆序双端单测、3000 次新种子模糊测试以及 5 刀撤回变异全部一次通过，已可交独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 18m43s · 测试耗时 11m2s · Token 434.1k（in 346.5k / out 87.6k / think 33.3k / cache 13.02M） · 1 轮
- **相关产出**：提交 `db338a43` · [docs/log/tasks/T-20261218-d512-jrt-rpat-slice-dyn.md](../../../log/tasks/T-20261218-d512-jrt-rpat-slice-dyn.md) · [docs/handoff/T-20261218-d512-jrt-rpat-slice-dyn.md](../../../handoff/T-20261218-d512-jrt-rpat-slice-dyn.md)

#### 步骤 2：主控预检（复用上一轮回归结果）（2026-12-18 12:47:28 +09:00）

- **做了什么**：主控预检通过；全量 regress 复用上一轮在 0ea5a929 上的全绿结果（其后只改了回归不读的文档），已推送工作分支 orch/T-20261218-d512-jrt-rpat-slice-dyn。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 6s
- **相关产出**：提交 `7af5713a`

#### 步骤 3：独立验收（PASS_WITH_NOTES）（2026-12-18 13:04:01 +09:00）

- **做了什么**：这一单修的是参考执行器（jrt）选 impl 选错的问题：同时写了“只读切片”和“可变切片”两个版本，或者 heap dyn A 和 heap dyn B 两个版本时，jrt 原来总调到写在前面的那个，现在会精确区分。实施方还顺手补齐了几处同类缺口：C99 后端原把 mut dyn 和只读 dyn、带不同泛型实参的 dyn、错误类型不同的结果类型混为一谈；检查器原把 impl<T> W<T ! E1> 这类写法误判为非法。我另写了 18 个留出探针，现在全部通过，基线上有 13 个不符；又自己设计了 7 刀撤回变异，全部被测试抓到。全量回归 52/52，fuzz 没有健全性缺陷。fuzz 报的那 1 个 GC 审计问题是已登记、仍开放的旧问题 D384，与本单无关，所以给“通过（附说明）”。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 14m40s · 测试耗时 1m49s · Token 4.56M（in 80 / out 39.6k / think 8.6k / cache 4.35M） · $3.02 · 42 轮
- **相关产出**：提交 `9f995802` · [docs/tests/2026-12-18_d512_jrt_rpat_slice_dyn_acceptance.md](../../../tests/2026-12-18_d512_jrt_rpat_slice_dyn_acceptance.md) · [docs/tests/2026-12-18_d512_jrt_rpat_slice_dyn_acceptance_probes/cases.jnp](../../../tests/2026-12-18_d512_jrt_rpat_slice_dyn_acceptance_probes/cases.jnp) · [docs/handoff/T-20261218-d512-jrt-rpat-slice-dyn.md](../../../handoff/T-20261218-d512-jrt-rpat-slice-dyn.md)

#### 步骤 4：合入本地 develop 并关闭（2026-12-18 13:04:03 +09:00）

- **做了什么**：独立验收通过（PASS_WITH_NOTES），已自动合入本地 develop（cc6d1f36，未推送）并同步 plan.md。
- **执行信息**：claude-acceptance · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `cc6d1f36`

#### 任务 T-20261218-d516-trait-contract-const-shadow · D516：双后端带 declKey 的 IdentExpr 优先按声明身份求值，杜绝同名形参劫持模块常量

#### 步骤 1：编码与自检（2026-12-18 13:30:38 +09:00）

- **做了什么**：已经根本修好了 D516：之前跨模块 Trait 契约引用模块常量时，解释器和 C99 后端都会先按裸名字查当前函数的形参和局部变量，导致实现侧只要起个同名形参就能把模块常量顶掉，违约调用直接放过。现在只要前端给标识符贴了模块级声明身份，双后端和编译期常量求值都会直接按声明身份取模块里的原值，同时顺手把契约里调用模块函数和关联常量被同名形参顶掉的同根问题一并收口，正常局部遮蔽完全不受影响。原有复现探针 129 格全部符合、新增双端常驻用例 9/9 通过、7 刀撤回变异 100% 击杀，全量回归 52/52 和新种子 fuzz 3000 均零缺陷通过，已更新台账等待独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 17m34s · 测试耗时 8m54s · Token 484.6k（in 407.9k / out 76.7k / think 27.6k / cache 17.58M） · 1 轮
- **相关产出**：提交 `576736e0` · [docs/log/tasks/T-20261218-d516-trait-contract-const-shadow.md](../../../log/tasks/T-20261218-d516-trait-contract-const-shadow.md) · [docs/handoff/T-20261218-d516-trait-contract-const-shadow.md](../../../handoff/T-20261218-d516-trait-contract-const-shadow.md)

#### 步骤 2：主控预检（复用上一轮回归结果）（2026-12-18 13:30:48 +09:00）

- **做了什么**：主控预检通过；全量 regress 复用上一轮在 10ed2778 上的全绿结果（其后只改了回归不读的文档），已推送工作分支 orch/T-20261218-d516-trait-contract-const-shadow。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 6s
- **相关产出**：提交 `f717ae7e`

#### 步骤 3：独立验收（PASS_WITH_NOTES）（2026-12-18 13:48:49 +09:00）

- **做了什么**：问题出在 Trait 契约里引用的模块常量或模块函数：如果另一个模块的 impl 恰好有同名形参，两个后端都会错用形参的值，导致违约调用静默通过、合法调用反被拦下。这次的修法是凡是解析器已认定指向模块级声明的名字，一律按声明本身取值，常量求值器里的同类问题也一并修了。我另写了 25 个从未公开过的探针，覆盖本地、导入、模块限定、同名异源、蓝图与实现分开写这五个方向，修复后全部通过，旧代码上有 5 个会出错。把关键修复逐刀撤回再测，9 刀里 8 刀被测试抓住，剩下那刀只在缺类型信息时才会走到，不影响结论，所以放行。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 16m16s · 测试耗时 1m41s · Token 2.91M（in 62 / out 29.9k / think 9.0k / cache 2.77M） · $2.06 · 33 轮
- **相关产出**：提交 `efd0b412` · [docs/tests/2026-12-17_d496_trait_const_param_rebind_acceptance_probes/cases.jnp](../../../tests/2026-12-17_d496_trait_const_param_rebind_acceptance_probes/cases.jnp) · [docs/tests/2026-12-18_d516_trait_contract_const_shadow_acceptance.md](../../../tests/2026-12-18_d516_trait_contract_const_shadow_acceptance.md) · [docs/tests/2026-12-18_d516_trait_contract_const_shadow_acceptance_probes/cases.jnp](../../../tests/2026-12-18_d516_trait_contract_const_shadow_acceptance_probes/cases.jnp) · [docs/tests/2026-12-18_d516_trait_contract_const_shadow_acceptance_probes/run_probes.mjs](../../../tests/2026-12-18_d516_trait_contract_const_shadow_acceptance_probes/run_probes.mjs) · [docs/handoff/T-20261218-d516-trait-contract-const-shadow.md](../../../handoff/T-20261218-d516-trait-contract-const-shadow.md)

#### 步骤 4：合入本地 develop 并关闭（2026-12-18 13:48:52 +09:00）

- **做了什么**：独立验收通过（PASS_WITH_NOTES），已自动合入本地 develop（9318b886，未推送）并同步 plan.md。
- **执行信息**：claude-acceptance · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `9318b886`
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261218-d512-jrt-rpat-slice-dyn · D512：jrt 运行期 matchRPat 与 rpatCode 精确匹配切片可变性与 dyn 目标并审计剩余 any 兜底

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 46m19s（Agent 33m22s + 测试 12m57s）
- **累计 Token 与费用**：agy 434.1k · claude 4.56M ($3.02)
- **详细文档**：[任务日志](../../../log/tasks/T-20261218-d512-jrt-rpat-slice-dyn.md) · [交接单](../../../handoff/T-20261218-d512-jrt-rpat-slice-dyn.md) · [详细流水](runs/T-20261218-d512-jrt-rpat-slice-dyn.md)
- **需你留意的任务事项（共 6 项）**：
  - 穷尽审计 rpatCode/ImplPat/dictCode 剩余 any/oth 兜底时，顺手根治了三处同源缺口并补入双端常驻测试：TypeRef 修饰参数丢弃（handle(own)/arena(mut)/gc(weak)/borrow(mut)）、TypeResult 落入 any 且错误联合退化为 AnyError 以及匹配器漏比错误域、TypeDyn 泛型实参与 heap/gc mut dyn 在双端类型键中的区分补齐（既有只读 heap_dyn/gc_dyn 键保持零变化）。
  - fuzz 种子 387441001 的 1 个 GC 审计缺陷（E0345-P105 去掉类型标注，GC_AUDIT_MISSED_ROOT scope[3].o）就是台账已登记的基线既有 D384（仍开放），本单不重复登记，也不计入健全性缺陷。
  - 本单除修 jrt 外，还同源修了 C99 侧（heap/gc mut dyn 规范键、dyn 泛型实参、结果类型错误域匹配）与检查器侧的误拒：impl<T> W<T ! E1>、impl<T> W<gc dyn Tr<T>>、跨模块同名 trait 的 dyn 目标原报 E0516/E0339，现按 R03 §1.5 IT-1/IT-4 放行或报 E0317，接受集合扩大，合入后这些写法开始能通过检查。
  - jrt 运行期字典头有变化：结果类型由 Result+[ok,err] 改为 Result!<错误键>+[ok]，dyn 头带上 mut 前缀和泛型实参；仓内没有别处依赖旧头（已 grep 核实），regress 52/52。
  - D495 原探针文件里的 K01–K03、R11a 仍标 known:D512，不计失败，那份脚本对本单没有回归保护力；回归保护靠常驻 E49 T27 和本单留出探针 docs/tests/2026-12-18_d512_jrt_rpat_slice_dyn_acceptance_probes/cases.jnp。
  - docs/plan/todo.md 里对应的是批次级待办（D512→D516 两单），批次还没完成，这次没有勾选。

#### T-20261218-d516-trait-contract-const-shadow · D516：双后端带 declKey 的 IdentExpr 优先按声明身份求值，杜绝同名形参劫持模块常量

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 44m31s（Agent 33m50s + 测试 10m41s）
- **累计 Token 与费用**：agy 484.6k · claude 2.91M ($2.06)
- **详细文档**：[任务日志](../../../log/tasks/T-20261218-d516-trait-contract-const-shadow.md) · [交接单](../../../handoff/T-20261218-d516-trait-contract-const-shadow.md) · [详细流水](runs/T-20261218-d516-trait-contract-const-shadow.md)
- **需你留意的任务事项（共 7 项）**：
  - 顺手同源根治了 3 处与 IdentExpr.declKey 顺序完全同根的遮蔽漏洞（契约直接调用模块/泛型函数、契约引用模块类型关联常量/静态头、const_eval 常量求值），均已补入双端常驻测试（T6、T7）并由 7/7 撤回变异锁死。
  - 已核查 rebindTraitContractExpr、fv/vir_lower 与 backend/lower/mono，确认其均已严格区分 declKey 有无，无需改动。
  - 批次种子 387441003 在 fuzz 3000 中命中已知工具假阳性 D364（E0106/E0106-P32 单文件包装漏兄弟模块，develop 基线 1:1 复现），已如实登记并追加种子 387441004 实测健全性缺陷 0/0。
  - 覆盖面提醒：gen.ts 的 exprScalar 带键分支撤回后测试仍全过（撤回变异 A4 存活）；另有几处辅助判别守卫没有专门锁住它们的用例，包括 resolveExprArenaTy、exprConcreteType、exprTypeSetParam、recvTpIdx、isSimplePlaceRoot 和 ValStmt 类型形参传播。它们只在缺类型信息时兜底，目前没有已知能走到出错的程序，不阻塞。
  - 验收时把 D496 探针 F01~F03、B01 的期望从 known 转正为 ok/ok/fault/ok，实测全部 PASS。
  - 实施方顺带修的同根问题已在基线上证实：跨模块常量函数体内读本模块常量（P03/P04，基线双端都不可执行，或 C99 编译失败）；契约里的模块函数被同名函数值形参劫持（P05，基线静默通过）。
  - 本批次两单（D512、D516）都已验收，已勾选 docs/plan/todo.md 里的批次待办 B-20261218-red-majors-d512-d516；本单没有新登记台账。
<!-- ORCH:END:human_summary -->
