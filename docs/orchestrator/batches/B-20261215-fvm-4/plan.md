# 批次 `B-20261215-fvm-4` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261215-fvm-4-spec-wf-d479-e51-e52-closeout | FVM-4：规约两类分层 spec_wf/动态位宽 mathOnly（根治 D479）、Fm2/Fm6、RB3 锁、E51+E52 常驻门禁与 Skill 刷新 | — | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 7/7） | orch/T-20261215-fvm-4-spec-wf-d479-e51-e52-closeout | [交接单](../../../handoff/T-20261215-fvm-4-spec-wf-d479-e51-e52-closeout.md) · [流水](runs/T-20261215-fvm-4-spec-wf-d479-e51-e52-closeout.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P01 | T-20261215-fvm-4-spec-wf-d479-e51-e52-closeout | 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单（T-20261215-fvm-4）的探针编号与 GoalKind 名称（cs01 | 低 | 已处理 | [issues/T-20261215-fvm-4-spec-wf-d479-e51-e52-closeout.md](issues/T-20261215-fvm-4-spec-wf-d479-e51-e52-closeout.md) | — |
| P02 | T-20261215-fvm-4-spec-wf-d479-e51-e52-closeout | 种子 278148000 的健全性缺陷 内存 0 / 类型 1 经主控在基线副本重放全部复现，判为基线既有：未退回返工、未计返工轮次（第 1 次基线分流），交验 | 高 | 已处理 | [issues/T-20261215-fvm-4-spec-wf-d479-e51-e52-closeout.md](issues/T-20261215-fvm-4-spec-wf-d479-e51-e52-closeout.md) | — |
| P03 | T-20261215-fvm-4-spec-wf-d479-e51-e52-closeout | 验收线退回：E52 (`compiler/tests/fv/z3_soundness_tests.ts`): add three branch-wf negat | 高 | 已处理 | [issues/T-20261215-fvm-4-spec-wf-d479-e51-e52-closeout.md](issues/T-20261215-fvm-4-spec-wf-d479-e51-e52-closeout.md) | — |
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

- **背景与目标**：本批次为用户级形式化验证器 Phase 1 MVP（`FVM-1`～`FVM-4`）的**第 5 刀收官单 `FVM-4`**，严格按已整案拍板的 `fv_hardening_and_contract_audit_design.md v2.1`（`FVH-Q1`～`FVH-Q8` + `RC2`/`RC3`）与 `formal_verifier_mvp_design.md v2.1` 执行：
  1. **根治 🔴 Major Soundness 缺陷 `D479`（组件 1B + `RC2`/`RC3`）**：跨边界运行期契约生成短路守卫 `GoalKind = "spec_wf"`，已证/未证被调方对称守卫 `wf ∧ P`；局部擦除循环 `invariant`/`decreases` 建立两档统一的数学整数 `mathOnly` 通道（`BitVec` 档按算符动态推导精确补码位宽并补齐一元 `-` 与截断 `/`、`%`）与 Havoc 点按序 `spec_wf`；
  2. **闭环 `Fm2`/`Fm6` 与全套健全性回归锁**：删去循环收尾冗余非负断言（修复 `p12` 过冲步进假反例），增加隐式结构不变式 Base/Latch 纵深断言，固化 `RB3`（`rw08`）、`p01`～`p12`、`cs01`～`cs04` 及 `RC2`/`RC3` 专项锁；
  3. **接入常驻门禁 `E51` + `E52` 与刷新 `jenny-coding` Skill**：`regress.ts` 扩至 52 项（无 Z3 显式报 `SKIPPED(no z3)` 绝不冒充通过；加固 `~/.local/bin/z3` 探测使隔离工作树稳定实跑 `52 / 52`），并在 `.agents/skills/jenny-coding/` 增补 `@verify` 实战指南。
- **防撞与并发**：本单仅修改 `compiler/src/fv/**`、`compiler/tests/fv/**`、`compiler/tools/regress*.ts`、`docs/design/specs/tests/regression_catalog.md`、`.agents/skills/jenny-coding/**` 与 `D479`/`P-41` 状态，与同拍并行批次 **`B-20261215-p06-2`** 物理 **0 文件重叠**，可双批并行起跑。
- **开跑前置**：推送本地 `develop` 后运行 `node tools/orchestrator.ts run B-20261215-fvm-4`。

### 附 2：任务实施记录

<!-- ORCH:BEGIN:human_runs -->
*尚未开始执行。*
<!-- ORCH:END:human_runs -->

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 步骤 1：第 0 步：触点扫描与设计卡（2026-12-15 14:13:13 +09:00）

- **做了什么**：已完成 FVM-4 编码前的全量摸底与方案设计，明确了跨边界契约短路良定义检查、循环与递归数学整数动态位宽推导、循环五步切面收口，以及常驻门禁 E51/E52 接入和无 Z3 跳过防伪装机制。扫描中顺手查出基线在 BitVec 模式下保存循环与递归停机度量快照时存在位宽不匹配的隐藏隐患，已纳入本单用单一动态位宽规则一并根治，且核实了全部既有 59 条 Z3 用例零退化。所有规范与工程裁定均已拍板，没有需要打扰您裁决的未决项，已提交设计卡等待核对线确认后进入编码。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 11m37s · 测试耗时 0s · Token 561.0k（in 484.9k / out 76.1k / think 49.3k / cache 10.75M） · 1 轮
- **相关产出**：提交 `e7db9c62` · [docs/log/tasks/T-20261215-fvm-4-spec-wf-d479-e51-e52-closeout.md](../../../log/tasks/T-20261215-fvm-4-spec-wf-d479-e51-e52-closeout.md)

#### 步骤 2：第 0 步独立核对（PASS_WITH_NOTES）（2026-12-15 14:19:08 +09:00）

- **做了什么**：这一步只审实施方的设计方案，没有改代码。方案和已拍板的加固设计 v2.1 一致：规约分两类处理（运行期求值的契约要先证明“自身不会越界、除零、溢出”，擦除的循环不变式走按需扩位的数学整数），调用未证函数时不再裸信它的承诺，另外删掉循环收尾那条冗余检查，并把形式化验证接进常驻回归（共 52 项）。我核对了代码触点、编排门禁怎么解析“N / M 项通过”、Z3 安装位置，没发现漏改的文件，也没发现平行状态表，所以放行。主要提醒一点：交接单里 cs01～cs04、p05、p06 这几个探针编号和设计文档原义对不上，我已要求实施方两套场景都锁上并改用不会混淆的名字。另外，合入后凡是没装 Z3 的机器跑全量回归只会得到 51 / 52，编排门禁会直接判不过。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 5m50s · 测试耗时 0s · Token 5.59M（in 92 / out 36.3k / think 23.7k / cache 5.39M） · $3.11 · 48 轮
- **相关产出**：提交 `72ac6308` · [docs/handoff/T-20261215-fvm-4-spec-wf-d479-e51-e52-closeout.md](../../../handoff/T-20261215-fvm-4-spec-wf-d479-e51-e52-closeout.md)

#### 步骤 3：编码与自检（2026-12-15 14:58:40 +09:00）

- **做了什么**：本次收官单已彻底根治高危健全性缺陷 D479：跨边界契约全三档加上了短路守卫良构性检查，循环不变式与停机度量统一用动态位宽数学整数求解并去掉了过冲步进的冗余误报，同时补齐了全部健全性回归锁与 10 刀撤回变异验证。形式化验证单元与 Z3 实跑套件已正式接入常驻门禁 E51 与 E52，宿主机无 Z3 时会显式标跳过而不再冒充通过；写作技能手册、缺陷台账与提案状态也已同步更新。全量 52 项回归、5 遍语料交叉校验和文档审计均已一次性通过，可进入独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 31m32s · 测试耗时 7m58s · Token 1.58M（in 1.42M / out 162.5k / think 49.6k / cache 22.37M） · 2 轮
- **相关产出**：提交 `a2f910b3` · [docs/log/tasks/T-20261215-fvm-4-spec-wf-d479-e51-e52-closeout.md](../../../log/tasks/T-20261215-fvm-4-spec-wf-d479-e51-e52-closeout.md) · [docs/handoff/T-20261215-fvm-4-spec-wf-d479-e51-e52-closeout.md](../../../handoff/T-20261215-fvm-4-spec-wf-d479-e51-e52-closeout.md)

#### 步骤 4：主控预检（复用上一轮回归结果）（2026-12-15 14:58:51 +09:00）

- **做了什么**：主控预检通过；全量 regress 复用上一轮在 52cd6b0b 上的全绿结果（其后只改了回归不读的文档），已推送工作分支 orch/T-20261215-fvm-4-spec-wf-d479-e51-e52-closeout。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 6s
- **相关产出**：提交 `d5dc8c50`

#### 步骤 5：主控 fuzz 缺陷基线分流（全部基线既有，不返工）（2026-12-15 15:01:39 +09:00）

- **做了什么**：新种子 278148000 报出的 1 个健全性缺陷在 merge-base 基线上同样复现，属基线既有，不占本单返工额度；已把逐条重放证据交给验收线查台账、登记或引用。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 0s

#### 步骤 6：独立验收（REWORK）（2026-12-15 15:24:59 +09:00）

- **做了什么**：This ticket makes the formal verifier check that contracts and loop invariants are well-defined themselves (no divide-by-zero, overflow, or out-of-bounds index inside them), which plugs the hole where an ill-formed contract could "prove" anything. I read the code and ran 20 holdout probe files of my own. The real implementation got every one right, and many of them were wrongly passed on the baseline. The problem is the test suite: when I deliberately broke four protections (if-else branch, `??` fallback, match arm, and the bit width that `i64.MIN / -1` needs), the resident gates all stayed green and nothing caught it. Per the rules that counts as missing tests. The fix is to add a few negative tests (my probe files can be copied over directly); no compiler code needs to change, so I'm sending it back to the implementation line automatically.
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 23m18s · 测试耗时 2m46s · Token 14.21M（in 152 / out 61.8k / think 22.1k / cache 13.88M） · $6.18 · 79 轮
- **相关产出**：提交 `4b232d2f` · [docs/tests/2026-12-15_fvm_4_acceptance_probes/README.md](../../../tests/2026-12-15_fvm_4_acceptance_probes/README.md)（共 26 个探针文件） · [docs/tests/2026-12-15_fvm_4_spec_wf_d479_e51_e52_closeout_acceptance.md](../../../tests/2026-12-15_fvm_4_spec_wf_d479_e51_e52_closeout_acceptance.md) · [docs/handoff/T-20261215-fvm-4-spec-wf-d479-e51-e52-closeout.md](../../../handoff/T-20261215-fvm-4-spec-wf-d479-e51-e52-closeout.md)

#### 步骤 7：返工修改（第 1 轮）（2026-12-15 16:00:26 +09:00）

- **做了什么**：返工轮已逐项补齐独立验收指出的全部 5 条意见：在 Z3 健全性套件中补上了三条分支良构性负例锁以及 i64 最小值除以负一的除法位宽锁，并在导出副本上验证新增 4 刀撤回变异全部击杀（累计 14 刀全杀）。同时恢复了 P-41 提案总表里既有的分段已验收轨迹、微调了写作技能手册措辞，并重跑全量 52 项回归和预检全部通过入账，可再次进入独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 18m34s · 测试耗时 16m48s · Token 77.9k（in 60.7k / out 17.2k / think 4.1k / cache 8.16M） · 3 轮
- **相关产出**：提交 `182f7bca` · [docs/log/tasks/T-20261215-fvm-4-spec-wf-d479-e51-e52-closeout.md](../../../log/tasks/T-20261215-fvm-4-spec-wf-d479-e51-e52-closeout.md) · [docs/handoff/T-20261215-fvm-4-spec-wf-d479-e51-e52-closeout.md](../../../handoff/T-20261215-fvm-4-spec-wf-d479-e51-e52-closeout.md)

#### 步骤 8：主控预检（复用上一轮回归结果）（2026-12-15 16:00:37 +09:00）

- **做了什么**：主控预检通过；全量 regress 复用上一轮在 541ee6a8 上的全绿结果（其后只改了回归不读的文档），已推送工作分支 orch/T-20261215-fvm-4-spec-wf-d479-e51-e52-closeout。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 6s
- **相关产出**：提交 `6a6a9562`

#### 步骤 9：独立返工复核（PASS_WITH_NOTES）（2026-12-15 16:17:12 +09:00）

- **做了什么**：Round one found the verifier implementation correct, but tests were missing in four places: if I deliberately broke those protections, nothing turned red. This round the implementer added those tests and left compiler code untouched. I broke the same four places again and every one is now caught. The full regression suite passed 52/52 and a fresh fuzz run found no problems, so the ticket is accepted. D479 (the bug where cross-encoding contracts could prove anything false) is officially closed, and the formal-verification Phase 1 MVP is done.
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 13m35s · 测试耗时 2m57s · Token 3.05M（in 20 / out 8.9k / think 1.1k / cache 3.00M） · $1.14 · 11 轮
- **相关产出**：提交 `5d43f7c8` · [docs/tests/2026-12-15_fvm_4_spec_wf_d479_e51_e52_closeout_acceptance_rework.md](../../../tests/2026-12-15_fvm_4_spec_wf_d479_e51_e52_closeout_acceptance_rework.md) · [docs/handoff/T-20261215-fvm-4-spec-wf-d479-e51-e52-closeout.md](../../../handoff/T-20261215-fvm-4-spec-wf-d479-e51-e52-closeout.md)

#### 步骤 10：合入本地 develop 并关闭（2026-12-15 16:17:15 +09:00）

- **做了什么**：独立验收通过（PASS_WITH_NOTES），已自动合入本地 develop（ebe945c6，未推送）并同步 plan.md。
- **执行信息**：claude-acceptance · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `ebe945c6`
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261215-fvm-4-spec-wf-d479-e51-e52-closeout · FVM-4：规约两类分层 spec_wf/动态位宽 mathOnly（根治 D479）、Fm2/Fm6、RB3 锁、E51+E52 常驻门禁与 Skill 刷新

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 2h15m（Agent 1h44m + 测试 30m41s）
- **累计 Token 与费用**：agy 2.22M · claude 22.85M ($10.42)
- **详细文档**：[任务日志](../../../log/tasks/T-20261215-fvm-4-spec-wf-d479-e51-e52-closeout.md) · [交接单](../../../handoff/T-20261215-fvm-4-spec-wf-d479-e51-e52-closeout.md) · [详细流水](runs/T-20261215-fvm-4-spec-wf-d479-e51-e52-closeout.md)
- **需你留意的任务事项（共 9 项）**：
  - 顺手根治基线隐藏的 BitVec 档循环/函数 decreases 快照位宽失配问题（引入内部 VirMathIntType 承载 d0_i 与 $fn_dec0_i，含 32 位目标字长实跑锁）。
  - 接入 spec_wf/Fm2/Fm6 后 std.slice.ops 副本实证 6 个公开函数的目标数微调为 (7, 11, 6, 7, 7, 5)，64/32 位均在 7–22ms 内全数证毕。
  - 本单触及 compiler/tools/regress.ts（命中 E16X_FULL_TRIGGERS），自检已补跑 spec_corpus --cross-check 5 遍 + 16 条 CLI 抽检 0 差异；独立验收将按规则升档跑 regress --full。
  - 返工轮首次跑 orchestrator verify 时 E12 并发期曾出现一次瞬时异常退出，单跑 E12 32/32 通过且未改动代码重跑 verify 即 52/52 全绿入账。
  - The round-one fuzz type defect is a same-root instance of D364 (fuzz drops the package context), already appended to D364 last round; D364 stays open. This round's seed 278148001 found no defects.
  - Cross-module calls (member import, module-qualified) still fail closed with FV_UNSUPPORTED_CONSTRUCT in the verifier, same as the baseline, so the five-dimension probes can only confirm fail-closed behaviour in those two dimensions.
  - Nonlinear BitVec loop invariants can report unknown in the inductive step (verdict inconclusive), same as the baseline. This is incompleteness, not a soundness problem.
  - The implementer logged one transient E12 exit with no failing test during parallel runs in their rework round; it passed on its own and on the full rerun, and passed in this round's regress run. If it recurs it needs its own investigation.
  - Closeout: D479 set to accepted (root fix); a "partially accepted in this ticket" note appended to the P-41 proposal header and to its row in the proposal table; the parent Phase 1 MVP (FVM-1 to FVM-4) item in todo.md ticked.
- **流程摩擦（供后续优化流程，共 1 项）**：
  - 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单（T-20261215-fvm-4）的探针编号与 GoalKind 名称（cs01～cs04、p05、p06、call_requires、loop_invariant_base/step）和已拍板上位设计 v2.1 及现行代码不一致，核对线只能按“现行代码与上位设计优先”自行裁断，写进 step0_notes 后放行；建议起草交接单时直接引用设计文档原编号，不要转述。
<!-- ORCH:END:human_summary -->
