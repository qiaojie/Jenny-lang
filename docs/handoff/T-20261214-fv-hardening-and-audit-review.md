# T-20261214-fv-hardening-and-audit-review：`fv_hardening_and_contract_audit_design.md v1` 独立红队评审

- **来自 / 交给：** `agy-design`（设计初稿起草）→ `claude-acceptance`（`opus-high`，独立红队评审，非作者）
- **处理的台账：** 无
- **执行模式：** 手动独立评审单（严守 `AGENTS.md` §3 铁律 3：不改现行规范卷、四大真值源生成物、编译器源码或语料；在评审对象文末追加独立红队评审附录，不改写正文，并补齐本单末尾“完成情况汇总”）。
- **分支和起点：** 从当前 `develop` 创建独立 worktree 分支 `T-20261214-fv-hardening-and-audit-review`（须以 `--base develop` 对照），评审完成后本地提交待用户审阅拍板。
- **评审对象：**
  - **[`docs/design/tools/fv_hardening_and_contract_audit_design.md`](../design/tools/fv_hardening_and_contract_audit_design.md)**（`v1` 初稿，2026-12-14）：承接 [`cleverlang_survey_and_fv_insights.md`](../research/cleverlang_survey_and_fv_insights.md) 调研，包含基于 `compiler/src/fv/` 源码交叉审计出的 4 项发现（`F1`–`F4`）、三阶段 11 项加固/审计组件（Stage 1～3）、分期切片规划与 6 项集中待裁定议题（`FVH-Q1`～`FVH-Q6`）。
- **与并行实施单的衔接说明：** 纯内部健全性修复 `F1`（`loop_cut.ts` `d0` 采样切面）与 `F3`（`FVM-3b` 路径局部视图约束门控铁律）不涉及语言表面或规范变更，已随本拍并入 [`T-20261214-fvm-3b-views-generics-std-slice-ops`](./T-20261214-fvm-3b-views-generics-std-slice-ops.md) 起草。**仍请红队严审 `F1` 修法本身与 `F3` 边界是否存在遗漏或副作用**——若发现修法有瑕，我们将立即在 `FVM-3b` 第 0 步核对或返工中纠偏。
- **规范变更 SOP 依据：** [`docs/rules/spec_change_sop.md`](../rules/spec_change_sop.md) §3 第 2 步（按 **Blocker / Major / Minor** 分级，给出 `FVH-Q1`～`FVH-Q6` 逐项独立建议并补列任何遗漏的待裁定项）。

---

## 1. 必读

- **评审对象**：
  - [`docs/design/tools/fv_hardening_and_contract_audit_design.md`](../design/tools/fv_hardening_and_contract_audit_design.md)
- **上位与关联设计文档**：
  - [`docs/design/specs/proposal/user_formal_verification_proposal.md`](../design/specs/proposal/user_formal_verification_proposal.md)（`P-41 v2.1`，含 `P41-Q1`～`Q13` 拍板记录）
  - [`docs/design/tools/formal_verifier_mvp_design.md`](../design/tools/formal_verifier_mvp_design.md)（`v2.1`，含 `MVP-Q1`～`Q10` 拍板记录）
  - [`docs/design/tools/formal_pipeline_integration_design.md`](../design/tools/formal_pipeline_integration_design.md)
  - [`docs/design/tools/compiler_query_and_audit_design.md`](../design/tools/compiler_query_and_audit_design.md)
  - [`docs/research/cleverlang_survey_and_fv_insights.md`](../research/cleverlang_survey_and_fv_insights.md)
- **现行编译器与形式化工具只读对照**：
  - `compiler/src/fv/loop_cut.ts`、`compiler/src/fv/vir_lower.ts`、`compiler/src/fv/smt_emit.ts`、`compiler/src/fv/vcgen.ts`、`compiler/src/fv/solver_proc.ts`、`compiler/src/fv/types.ts`、`compiler/src/fv/index.ts`
  - `compiler/tests/fv/z3_soundness_tests.ts`
  - `formal/tools/audit_axioms.lean`、`formal/lean-toolchain`、`tools/formal_check.ts`
  - [`R04`](../design/specs/reference/04_errors_and_effects.md)、[`R05 §2.2`](../design/specs/reference/05_modules_blueprints_and_stdlib_surface.md#22-契约语法jenny_decl-内与两阶段验证)、[`R15`](../design/specs/reference/15_diagnostics_registry.md)

---

## 2. 重点红队攻击面（请逐项挑刺、绝不放水）

### 2.1 Stage 1 健全性、规约良定义性与空洞检测攻击面（最优先！）

1. **发现 F1 实测复核与组件 1A 修法完备性**：
   - 在当前 `develop` 上用只读探针实测（若环境有 Z3 则实跑 `jenny verify`，否则逐行对照源码推导并标明“推导”），复核 §1.1 `spin_forever` 死循环是否确实在现行 `compiler/src/fv/loop_cut.ts` 下被误判证毕；
   - 审视组件 1A“将 `d0_i := dec.expr` 前移至 `Havoc + assume(I)` 之后、`cutStmts(spec.condStmts, ctx)` 之前，并仅在进入 `bodyBlock` 时发射 `assert(0 <= d0_i)`”是否存在盲区：
     - 若 `dec.expr` 自身含短路/除法/下标（结合组件 1B 良定义性）且 `cond == false` 直接退出循环，此时在 `condStmts` 前求值 `dec.expr` 是否会在退出路径产生伪良定义性报警？
     - 多维字典序 `decreases e1, e2`、`for` 循环（含 `continue` 先步进）以及 `while` 条件本身无副作用 vs 含短路 `a && bump(mut x)` 情形下，该采样切面是否全部健全且无误报？
2. **发现 F2 实测复核与组件 1B 规约良定义性（`FVH-Q1` 关键权衡！）**：
   - 实测复核 `vir_lower.ts` 与 `smt_emit.ts`，确认 `ensures x / 0 == x / 0` 假通过，以及在函数体加一行无关位运算 `val _m = x & 1` 触发 `BitVec` 档后 `ensures x + 1 > x` 结论翻转是否 100% 复现；
   - **重点压测 `FVH-Q1` 方案 A vs 方案 B 的可用性与健全性**：
     - Phase 1 尚无无界数学整数类型 `int`。在方案 A（对 `+`/`-`/`*`/一元 `-` 也生成 `spec_wf` 溢出目标）下，常见标准库/算法契约（如 `decreases hi - lo` 当 `lo < 0 && hi > 0`、`ensures result == a + b`、`invariant 0 <= lo && lo <= hi` 下的中点或长度差运算）是否会产生大面积不直观的溢出误报？反之，方案 B 允许 `ensures x + 1 > x` 静态通过但 `jrt`/Debug 运行期崩掉，风险有多大？请给出明确判断与折中边界（如有）；
   - **严查组件 1B 第 2 条的潜在 Soundness 漏洞**：设计稿写“循环 `invariant` 的良定义性在 Base 入口检查一次（归纳步因 Base 已在 Havoc 状态空间子集内归纳覆盖，或在 Havoc 处按顺序逐条检查良定义性后再 `assume` 前一条）”。请核查：**Base 入口状态是 Havoc 状态的子集，不是超集**——仅在 Base 检查一次能否覆盖 Havoc 后归纳步中对 `invariant` 的求值（以及 `continue`/回边处的 `invariant` 校验）？若不能，这里是不是必须改为在 Base 与 Havoc/归纳步（或每次检查 `invariant` 处）分别受前序子句保护地检查？
   - 核查模块化调用场景：若被调方 `g` 的 `ensures` 含潜在故障（如 `s[i] > 0`）且 `g` 未验证或仅验 `panic_free`，调用方 `assume(g.ensures)` 时会否受到未证良定义性污染？
3. **发现 F3 与 `vcgen.ts` 顶层公理边界审计**：
   - 逐行检查 `compiler/src/fv/vcgen.ts` 现行 `enforceRange` / `axioms` 实现，确认除 `FVM-3b` 新引入的视图符号外，现行 `FVM-2`/`FVM-3a` 中是否存在其他把路径局部约束写进顶层无条件公理的隐患；
   - 确认组件 1C 所定“仅函数入参 `rootLen` 进类型范围、一切块内产生的新视图偏移/长度关系走 `VirStmt(assume)` 受 `curReach` 门控”是否完整封堵 `chk_axioms.clvr` 一类前提泄漏（包括循环 Havoc 后对视图描述符的重注入是否受循环块 `curReach` 保护）。
4. **组件 1D 空洞检测（Vacuity Check，`FVH-Q2`）**：
   - 核查 `reach_return` 聚合在**显式永不返回函数（`-> never` / 死循环）、带 `requires false` 的契约桩、或某目标为 `unknown`/超时、或函数含 `@trusted` 语句**时的精确判定策略；
   - **重点压测循环体空洞检测 `reach_loop_body`**：对于合法的常见函数（例如 `requires s.len() == 0` 或特殊常量分支下 0 次迭代合法的循环），循环体不可达是否可能引发误报？应限定检测哪些循环、何时豁免？
   - **核查诊断归属**：设计稿 §3 建议在 `R15` 新增 `W08xx` 空洞警告码与规约良定义性失败码。对照 `P-41` 与 `FVM-1`/`FVM-2` 已拍板口径（`compiler/src/fv/types.ts` 的 `FvErrorCode` 与 `GoalKind` 属验证器报告层，不污染编译器 `R15` 诊断表；`R15` 的 `E08xx`/`W08xx` 仅登记 `jenny check` 前端静态检查发出的诊断），请审查空洞警告与规约良定义性失败究竟应落在 `fv/types.ts` 报告层还是 `R15`！

### 2.2 Stage 2 规约变异、`unproven` 入口包装器与消检毒丸攻击面

1. **组件 2A 规约变异审计 `--spec-mutate`（`FVH-Q3`）**：
   - **高危可行性核查**：设计稿 §2.2 组件 2A 第 3 条提出“若变异体仍 `verified`，通过 SMT 等价查询 `∃ args. f_orig(args) != f_mut(args)` 排除等价变异体”。但对于**含循环的函数**，VIR 经 `loop_cut.ts` 剪切后循环体已被 Havoc 截断为 `invariant`，根本不存在原函数完整输入→输出的精确 SMT 表达式！请红队评估该等价过滤器在含循环函数、有 `mut` 切片写回函数与非线性算术函数上是否成立，以及应如何修正表述或改用 `jrt` 差分反例辅助判别。
2. **组件 2B `f` / `__jn_vimpl_f` 双入口分流（`FVH-Q4`）**：
   - **高危 TCB 逃逸核查**：若调用方 `caller` 自身在验证时依赖了 `@trusted` 或未验证被调方的 `unverified_ensures`（TCB 非空）才证出 `callee_requires`，在 `--runtime-checks=unproven` 档下，允许 `caller` 直调无检体 `__jn_vimpl_f` 是否会破坏内存安全（通过 `@trusted` 间接把越界输入送进已删边界检查的 C99 函数）？是否必须要求直调无检体前校验 TCB 或给出明确边界？
   - **跨包/跨 TU 与 `P41-Q9` 凭证衔接**：当 `f` 位于官方预编译/签名凭证包（`P41-Q9`）而 `caller` 在下游用户包时，`__jn_vimpl_f` 的符号导出、C99 头文件声明与 `P41-Q13` 域内存安全独立档位如何配合？
   - **入口包装器重跑 `requires` 的副作用与递归风险**：若 `requires` 调用了 `@verify` 契约纯函数，或 `pub fn` 入口需检查 `struct invariant`，在 Release 下保留入口守卫是否可能与 `D474` 签名层参数绑定、泛型单态化或递归调用（自递归时内部递归调用应走 `__jn_vimpl_f` 还是 `<f>`？）产生冲突？
3. **组件 2C `--verify-elisions` 毒丸构建与组件 2D 信任表面**：
   - 核查 `JN_ASSERT_ELIDED_CHECK(cond, goal_id)` 的代码生成位置：若下标表达式或算术操作数带副作用（如 `a[bump(mut i)]`），宏展开会不会造成操作数**二次求值**？必须在降级后针对已物化临时变量插桩，请核验设计稿是否写清该约束；
   - 核查组件 2D 中 `jenny query --lens perf/safety` 与 [`compiler_query_and_audit_design.md`](../design/tools/compiler_query_and_audit_design.md) 的职责划分是否有冲突或重复。

### 2.3 Stage 3 Lean 4 防伪证审计与 `@refines` 攻击面

1. **组件 3A 双 `.olean` 骨架环境比对（`FVH-Q5`）**：
   - 对照现行 [`formal/tools/audit_axioms.lean`](../../formal/tools/audit_axioms.lean) 与 [`formal/lean-toolchain`](../../formal/lean-toolchain) 版本，核查组件 3A 三道防线是否真正封死所有 Lean 4 投机绕过：
     - **辅助引理白名单漏洞**：设计稿允许“属于目标定理合法局部辅助引理前缀的顶层声明”——如果 Agent 在该前缀下夹带 `unsafe def`、`@[implemented_by ...]`、`@[extern ...]`、`partial def` 或额外 `axiom` 并在目标定理中引用它，仅检查顶层 `.axiomInfo` 是否会漏网？是否必须同时校验 `ConstantInfo.isUnsafe` / `implementedBy` / 传递闭包的全部 `collectAxioms`？
     - **`trustLevel := 0` 与 `mkConst` 类型比对**：核查在目标定理含 `universe` 多态参数或 `.stmt` 经 `def` 定义时，“`info.type` 逐比特恒等于 `mkConst (<Goal> ++ \`stmt)`”是否过严或与 Lean 4 内核 `Expr.beq` 精确匹配；以及证明区内的 `attribute [instance]` / `local instance` 能否影响前置 `.stmt`（已先于证明区 elaborator 完成，确认安全边界）。
2. **组件 3B `--cross-check-lean` 与 3C `@refines(P0)`**：
   - 评估组件 3C `jrt` 前置差分短路在泛型函数 `<T>`（如何具象化元素类型）、含 `requires` 约束（网格/随机输入命中率极低时如何避免空转）上的现实限制；
   - 评估 `foldRange_step_sim` 对含早退 `break`/`return` 或多变量/切片就地修改循环的表达边界。

### 2.4 `FVH-Q1`～`FVH-Q6` 逐项审定与切片排期核查

- 对 `FVH-Q1`～`FVH-Q6` 全部 6 个待裁定项逐一给出独立评审意见（同意推荐 / 推荐另一选项 / 须补清细则再拍板），并补列任何遗漏的待裁定项（如 TCB 传递到无检入口规则、空洞检测诊断归属等）；
- 核查 §3 分期切片规划的合理性（特别是 `FVM-5` 的必要性与归属，以及 Stage 2/3 与 `P-41 v2.1` Phase 2/3 路线图的一致性）。

---

## 3. 交付要求

1. 在 [`docs/design/tools/fv_hardening_and_contract_audit_design.md`](../design/tools/fv_hardening_and_contract_audit_design.md) 文末追加 `## 附录 A：独立红队评审（claude-acceptance，2026-12-14）`（**严禁修改正文**，仅在文末追加附录 A，按 Blocker / Major / Minor 分级并附 `FVH-Q1`～`FVH-Q6` 逐项意见）；
2. 若复测 F1 / F2 基线行为产生只读探针脚本，新建放于 `docs/tests/2026-12-14_fv_hardening_review_probes/` 并在附录 A 中给出可复现命令与链接；
3. 写任务日志 `docs/log/tasks/T-20261214-fv-hardening-and-audit-review.md`（注明实测与推导边界）；
4. 运行 `node compiler/tools/docs_audit.ts` 确认 0 失效链接；
5. 在本文末追加 `## 完成情况汇总`，并在独立评审分支 `T-20261214-fv-hardening-and-audit-review` 本地提交（不推送，等用户审阅与拍板）。

---

## 完成情况汇总

- **执行方**：`claude-acceptance`，2026-12-14。分支 `T-20261214-fv-hardening-and-audit-review`（基于 `develop @ 5986b05e1`），本地提交，未推送。
- **结论**：**需修订后再拍板**，Blocker 2 / Major 7 / Minor 8；`FVH-Q1`～`Q6` 逐项意见及补列的 `FVH-Q7`（FV 诊断码归属漂移）、`FVH-Q8`（`unproven` 直调 TCB 判据）见评审对象文末[附录 A](../design/tools/fv_hardening_and_contract_audit_design.md#附录-a独立红队评审claude-acceptance2026-12-14)。正文未改。
- **最重要的两条：**
  1. **FB1（实测）**：被调方契约按调用方编码档重新降级。现行 `develop` 上，BitVec 档被调方证毕的回绕契约，到 Int 档调用方那里使 `ensures false` 证毕，TCB 为 0（探针 `p04`；反方向 `p05`、`requires` 方向 `p07`）。F2 不能作为可选 `FVM-5`，跨档一致的最小修复须进入 Phase 1（`FVM-3b` 或 `FVM-4`），并先登记台账。
  2. **FB2（推导）**：组件 3A 没有比对骨架已有常量的值，改写 `.stmt` 定义为 `True` 即可通过三道防线。
- **F1 / F3（给 `FVM-3b` 的反馈）**：
  - 组件 1A 修法正确。导出副本实测中，§1.1 原例、短路条件、字典序三种死循环全部被拒，正常循环不退化，`fv` 套件 13/13 + 45/45；
  - 建议同时删除收尾块冗余非负检查（`p12` 误报消失，套件同样全过）；
  - `cs03` 组补 `p10`/`p11` 负例与 `p08`/`p09` 正例，现行套件对撤回 1A 无感；
  - F3 审计：现行 `fv/` 顶层公理只有纯类型值域与守卫等式，无其他泄漏。但 `cutLoop` 的隐式不变式只 `assume` 不检查，`FVM-3b` 视图区间重注入沿用此通道，建议加 Base/收尾断言作纵深防御（附录 A Fm6）。
- **交付物**：
  - 附录 A（评审对象文末）；
  - 探针 [`docs/tests/2026-12-14_fv_hardening_review_probes/`](../tests/2026-12-14_fv_hardening_review_probes/README.md)（14 个 `verify` 探针、4 个运行期探针、2 个 1A 实验补丁）；
  - 任务日志 [`docs/log/tasks/T-20261214-fv-hardening-and-audit-review.md`](../log/tasks/T-20261214-fv-hardening-and-audit-review.md)（注明实测与推导边界）。
- **校验**：`node compiler/tools/docs_audit.ts` 失效链接 0 个（298 个文件）。
- **未做**：没有改规范卷、真值源、编译器或语料；FB1 的台账条目没有写（编号与排期留给设计方或用户）；没有跑全量 `regress`（本单只增文档与探针）。

---

## `v2` 整案拍板与修订闭环汇总（`agy-design`，2026-12-14）

- **用户拍板结论（2026-12-14）**：`FVH-Q1`～`FVH-Q8` 共 8 项全部按推荐方案整案拍板（含补列项 `FVH-Q7 = b` 明确 `R15 §2` 专收 `jenny check` 前端静态诊断、`spec_wf` 与空洞警告归 `fv/types.ts` 报告层；`FVH-Q8 = a` 保守限定调用方凭证 `TCB == 0` 方可直调无检体 `__jn_vimpl_<f>`）。
- **台账登记**：经 `node tools/ledger_seq.ts alloc D 1 --remote github --task T-20261214-fv-hardening-and-audit-review` 正式领号，在 [`docs/ledger/compiler.md`](../ledger/compiler.md#d479) 登记 **`D479`**（🔴 Major 健全性缺陷：`fv` 跨编码档重译被调方契约在 `TCB = 0` 下证出 `ensures false`），并排入 **Phase 1 收官单 `FVM-4` 必做**。
- **`v2` 全量修订闭环**：
  1. [`docs/design/tools/fv_hardening_and_contract_audit_design.md`](../design/tools/fv_hardening_and_contract_audit_design.md) 升版至 **`v2`（已整案拍板）**，逐项闭环附录 A 全部 **2 Blocker / 7 Major / 8 Minor**（共 17 项），文末追加 **附录 B：`v1 → v2` 独立评审修订对账表与整案拍板记录**；
  2. **附录 A 原文 18,386 字节保持逐字节零改动**（SHA-256 `cb973819d45b9aca20baac999eb395c77ae18f3f602e692b0c62cdc081201373` 前后一致）；
  3. 同步刷新 [`docs/plan/todo.md`](../plan/todo.md) 对应条目与 `FVM-4`/`FVM-5` 边界。

---

## `v2` 定点复核（`claude-acceptance`，2026-12-15）

- **结论**：17 项评审发现全部有实质处置，**文本可以合入**。详见设计文末[附录 C](../design/tools/fv_hardening_and_contract_audit_design.md#附录-cv2-定点复核claude-acceptance2026-12-15)。
- **须用户确认（RC1）**：`FVH-Q7 = b` 在附录 A 中没有推荐项，不属于“按推荐拍板”。选 b 时，须同批给 `P41-Q6`、`MVP-Q5` 加校准注记，并修改 `R15 §1` 第 22 行（`E08xx` 码族描述）后跑 `diag-check`。目前这三处与 `v2` 矛盾。
- **留给实施单的 4 条 Minor**：
  - RC2：130 位数学通道只支持 `+`/`-`/`*`，`/`/`%`/移位会内部错误，一元 `-` 无 `mathOnly`，三元乘积超 130 位；须写进 `FVM-4` 交接单。
  - RC3：未证被调方的 `requires` 在调用点改查 `wf(R) ∧ R`。
  - RC4：Lean 自动生成的保留名白名单。
  - RC5：空洞检测的发散判据。
- **实测**：在 `origin/develop @ 2cbd564ff` 上，F1 三个负例全部证伪、两个正例证毕（`FVM-3b` 已修）；`D479` 的 `p02`/`p04`/`p05`/`p07` 仍复现，`p12` 仍误报，与 `v2` 排给 `FVM-4` 的计划一致。附录 A 原文逐字节未变。

---

## 最终拍板（`FVH-Q7 = b`）与定稿收口汇总（`agy-design`，2026-12-15）

- **用户最终拍板（2026-12-15）**：针对复核 `RC1` 单独确认 **`FVH-Q7` 选 `(b)`**。
- **同批对齐与 `v2.1` 定稿闭环**：
  1. 按 `RC1` 要求同批更新 [`P-41`](../design/specs/proposal/user_formal_verification_proposal.md)（§6 & §9 `P41-Q6`/`P41-Q8` 追加校准注记）、[`formal_verifier_mvp_design.md`](../design/tools/formal_verifier_mvp_design.md)（§2.1 #3 & §8 `MVP-Q5` 追加校准注记）及 [`R15 §1`](../design/specs/reference/15_diagnostics_registry.md) 第 22 行 `E08xx` 码族说明；
  2. [`fv_hardening_and_contract_audit_design.md`](../design/tools/fv_hardening_and_contract_audit_design.md) 升版至 **`v2.1` 定稿**，一并吸纳 `RC2`～`RC5` 实施细则并追加附录 D，**附录 A、B、C 原文 27,817 字节逐字节零改动**；
  3. 审计验证：`diag-check`、`spec_audit`、`handoff_check`、`docs_audit` 全部退出码 `0`。本评审单全流程闭环完成，可直接合入 `develop`。
