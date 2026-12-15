# 任务交接单：`T-20261215-fvm-4-spec-wf-d479-e51-e52-closeout`（`FVM-4`）

- **任务 ID**：`T-20261215-fvm-4-spec-wf-d479-e51-e52-closeout`
- **所属批次**：`B-20261215-fvm-4`（形式化验证 Phase 1 MVP 第 5 刀收官单；与 `B-20261215-p06-2` 物理 0 文件重叠并行）
- **优先级**：P1（根治 🔴 Major Soundness 缺陷 [`D479`](../ledger/compiler.md#d479)，完成 `E51` + `E52` 常驻门禁硬化与 `jenny-coding` Skill `@verify` 节刷新，正式收官 Phase 1 MVP `FVM-1`～`FVM-4`）
- **基线分支**：`develop`（须以 `--base develop` 对照；前置 `FVM-3b` `fcb5c18d3` 与加固细化方案 `v2.1` `1a70ef875` 均已合入）
- **权威上位依据**：
  - [`docs/design/tools/fv_hardening_and_contract_audit_design.md`](../design/tools/fv_hardening_and_contract_audit_design.md)（`v2.1` 已整案拍板 `FVH-Q1`～`FVH-Q8`，重点见 §1.2、§1.4、§2.1 组件 1B/`Fm2`/`Fm6`、§3 `FVM-4` 范围、§4 裁定表与附录 D `RC2`/`RC3`）
  - [`docs/design/tools/formal_verifier_mvp_design.md`](../design/tools/formal_verifier_mvp_design.md)（`v2.1` 已整案拍板，重点见 §2.1 #3、§6.3 `FVM-4`、§7 `S1`～`S10`、§8 `MVP-Q5`）
  - [`docs/design/specs/proposal/user_formal_verification_proposal.md`](../design/specs/proposal/user_formal_verification_proposal.md)（`P-41 v2.1` 已整案拍板，含 `FVH-Q7 = b` 校准注记）
  - 前序验收报告与评审探针（只读参考）：
    - [`docs/tests/2026-12-14_fvm_3b_views_generics_std_slice_ops_acceptance_rework.md`](../tests/2026-12-14_fvm_3b_views_generics_std_slice_ops_acceptance_rework.md)
    - [`docs/tests/2026-12-13_fvm_2_scalar_loop_smt_z3_acceptance_rework.md`](../tests/2026-12-13_fvm_2_scalar_loop_smt_z3_acceptance_rework.md)（遗留 `RB3` / `rw08`）
    - [`docs/tests/2026-12-14_fv_hardening_review_probes/`](../tests/2026-12-14_fv_hardening_review_probes/README.md)（`p01`～`p12`、`cs01`～`cs04`）
  - 工程规范：[`docs/rules/implementation_sop.md`](../rules/implementation_sop.md)、[`docs/rules/compiler_architecture_guide.md`](../rules/compiler_architecture_guide.md)

---

## 1. 任务目标与物理边界红线

在 `FVM-3b` 已交付的 17 模块验证核与 `std.slice.ops` 副本实证基础上，按已整案拍板的 `fv_hardening_and_contract_audit_design.md v2.1` §2.1 / §3 与 `formal_verifier_mvp_design.md v2.1` §6.3 完成 **Phase 1 MVP 收官切片 `FVM-4`**：
1. **彻底根治 [`D479`](../ledger/compiler.md#d479)（组件 1B + `RC2` + `RC3`）**：建立规约表达式两类分层良定义性（Class I 运行期跨边界契约短路守卫 `GoalKind = "spec_wf"` + 已证/未证被调方对称 `wf ∧ P`；Class II 局部擦除循环 `invariant`/`decreases` 动态位宽 `mathOnly` 数学整数通道 + Havoc 点按序 `spec_wf` + `bodyBlock` 门控 `wf0_i`），消除跨档重译与病态规约证出 `ensures false` 的全部假通过路径；
2. **落地 `Fm2` 与 `Fm6` 并补齐 `RB3` / `p01`–`p12` / `cs01`–`cs04` 全部健全性回归锁**；
3. **接入常驻回归双门禁 `E51` + `E52`**（`compiler/tools/regress.ts`、`compiler/tools/regress_schedule.ts`、`docs/design/specs/tests/regression_catalog.md`），并加固隔离工作树下 Z3 `~/.local/bin/z3` 探测；
4. **刷新 `.agents/skills/jenny-coding/`**，增补 `@verify` / `@trusted` / 循环 `invariant` & `decreases` / `jenny verify` CLI 实战指南。

### 严格文件边界红线（与并行批 `B-20261215-p06-2` 物理 0 重叠）
- **仅允许新增/修改**：
  - `compiler/src/fv/**`（严守 `E43` 第 9 条无环 DAG、`E37` 零模块级可变状态与 `FVH-Q7 = b`：报告层新增 `GoalKind = "spec_wf"` 在 `fv/types.ts`，**零 `R15` / `diagnostics/registry.gen.ts` 改动**）；
  - `compiler/tests/fv/**`；
  - `compiler/tools/regress.ts`、`compiler/tools/regress_schedule.ts` 与 `docs/design/specs/tests/regression_catalog.md`（仅新增 `E51`、`E52` 常驻门禁登记与调度，不改 `E1`～`E50` 既有行）；
  - `.agents/skills/jenny-coding/**`（增补形式化验证 `@verify` 使用规范）；
  - `docs/ledger/compiler.md`（将 `D479` 标为 `待验收`）与 `docs/design/specs/proposal/user_formal_verification_proposal.md` + `docs/design/specs/proposal/README.md` `P-41` 行 + `docs/design/tools/formal_verifier_mvp_design.md` 状态行。
- **严禁触碰（专归同拍并行批 `B-20261215-p06-2`）**：
  - `compiler/src/{frontend,syntax,grammar,diagnostics,attributes,verify,sema,backend,core,module,resolve}/**`、`compiler/src/{jenny.ts,jenny_cli.ts,check_file.ts,state_reset.ts}`；
  - `library/builtin/**`、`library/std/**`、`runtime/**`、`compiler/runtime/**`、`formal/**`；
  - `docs/design/specs/reference/**`、`docs/design/specs/runtime/**`、`docs/ledger/spec_gap_ledger.md`；
  - `docs/design/archive/`（只读铁律）。
- **继续保留 `D474` 防线**：`jrt`/C99 返回点形参遮蔽修复不在本单范围，`vir_lower.ts` 中返回点形参被遮蔽时的 `FV_UNSUPPORTED_CONSTRUCT` 失败关闭防线必须保持原样。

---

## 2. 本单必须交付的核心内容

### 2.1 组件 1B：规约两类分层良定义性（`spec_wf`）与跨编码统一（根治 `D479` + `RC2` + `RC3`）

严格按 `fv_hardening_and_contract_audit_design.md v2.1` §2.1 组件 1B 与附录 D `RC2`/`RC3` 实施：

1. **第一类（Class I）：运行期可求值的跨边界契约（`requires` / `ensures` / `struct invariant`）**：
   - 在 `compiler/src/fv/types.ts` 的 `GoalKind` 联合类型中新增 **`"spec_wf"`**（在 **`"panic_free"` / `"contracts"` / `"full"` 全部三档**均强制检验，因为 Debug 运行期契约求值越界/除零/溢出本身即触发故障）；
   - **短路守卫良定义谓词 `wf(P)`**：对逻辑与/或及条件分支严格按短路路径守卫收集子表达式良定义条件（有符号加减乘除溢出、`MIN / -1`、除零/模零、移位界、下标越界、切片越界/负长度、内建 `requires` 前置）：
     - `wf(A && B) = wf(A) ∧ (A ⇒ wf(B))`（保证 `i >= 0 && i < s.len() && s[i] == x` 的 `s[i]` 越界检查受左侧条件保护，零误报！）；
     - `wf(A || B) = wf(A) ∧ (¬A ⇒ wf(B))`；
     - `wf(if C { A } else { B }) = wf(C) ∧ (C ⇒ wf(A)) ∧ (¬C ⇒ wf(B))`；
   - **被验证函数自身入口 `requires`**：对 $R_1, \dots, R_m$ 按声明顺序依次：① 在前序已假设 $R_1 \dots R_{k-1}$ 下发射 **`Goal(kind: "spec_wf", wf(R_k))`**；② 随后才注入 **`assume(wf(R_k) ∧ R_k)`**！由此彻底封死 `requires a + b > 0`（`Int` 档不回绕而 `BitVec` 档回绕，或单函数矛盾溢出前提）注入不可满足前提证出 `ensures false`（击杀 `p03`、`p04`、`cs01`）；
   - **被验证函数出口 `ensures` 与 `struct invariant` 检验点**：三档均发射 `Goal(kind: "spec_wf", wf(E_k))`（在 `contracts`/`full` 档紧接发射 `Goal(kind: "fn_ensures" | "struct_invariant", E_k)`）；`pub fn` 入口假设 `struct invariant` 时对称假设 `wf(Inv) ∧ Inv`；
   - **模块化调用点（`vir_call.ts`）——已证与未证被调方对称守卫（闭环 `FB1` #3 + `RC3`）**：
     - **调用点检查被调方 `requires`**：**无论被调方是否标 `@verify`（`RC3`）**，对 $R_1, \dots, R_m$ 按序替换实参后均发射 `Goal(kind: "spec_wf", wf(R_k'))` 与 `Goal(kind: "call_requires", R_k')`，随后 `assume(wf(R_k') ∧ R_k')`；
     - **调用点假设被调方 `ensures`**：当被调方本次按 $\ge \text{contracts}$ 证毕时假设 `wf(E') ∧ E'`；当被调方**未证**（记入 TCB `unverified_ensures`）时，**同样必须假设合取良定义守卫 `assume(wf(E') ∧ E')`**（绝不裸假设未守卫的 `E'`！彻底封死 `Int` 调用方跨档重译未证 `BitVec` 被调方回绕 `ensures a + b == 0` 导出 `false` 的 `TCB > 0` 漏洞，`cs02` 闭环！）。

2. **第二类（Class II）：运行期擦除的局部幽灵规约（循环 `invariant` 与循环/函数 `decreases`）**：
   - **两档统一的数学整数求值通道（`mathOnly`）+ `BitVec` 档动态位宽推导（闭环 `RC2`）**：
     - 循环 `invariant` 与循环 `decreases` 在运行期 100% 擦除（`FVM-1` 已锁死纯度与擦除），设计本意即为无界数学整数 $\mathbb{Z}$（例如 `invariant acc == i * (i + 1) / 2` 或 `n * (n + 1)` 不应因 `i64` 中间乘法上溢被拒）；
     - **`Int` 档 `mathOnly`**：抑制中间整数加减乘取负的位宽溢出目标，但**保留全部非溢出偏函数良定义条件**（除零/模零、下标 `index_bounds`、切片 `slice_index_bounds`/`slice_bad_length`、负移位量、内建前置）汇入短路守卫 `wf(expr)`；
     - **`BitVec` 档 `mathOnly`（`RC2` 动态位宽取代固定 130 位）**：
       1. 对 `mathOnly` 子树递归推导保证零截断的**有符号补码精确安全位宽** `mathWidth(e)`：有符号整型叶子取其位宽 $w \in \{8,16,32,64\}$，无符号整型叶子零扩展至有符号 $(w + 1)$ 位；二元 `+` / `-` 取 $\max(w_L, w_R) + 1$；一元取负 `-x` 取 $w_X + 1$（保证 `-i64.MIN` 不回绕！）；二元乘法 `*` 取 $w_L + w_R$（使三因子 `a * b * c` 自动扩至 192 位零回绕！）；有符号向零截断除法 `/`（`bvsdiv`，除数非零由 `wf` 守卫）取 $w_L + 1$，取余 `%`（`bvsrem`，除数非零由 `wf` 守卫）取 $\max(w_L, w_R)$；比较两侧符号扩展至 $\max(w_L, w_R)$ 位后用 `bvsle`/`bvslt`/`=` 比较；
       2. 凡在 `mathOnly` 子树内出现位运算或推导位宽超过安全上限（如 `512` 位），**严格失败关闭**报 `FV_UNSUPPORTED_CONSTRUCT`（绝不静默截断回绕！）；
   - **循环 `invariant` 按序 `spec_wf`（闭环 `FB1` #2）**：
     - Base（入环前）：对 $I_1 \dots I_m$ 依次校验 `Goal(kind: "spec_wf", wf(I_k))` $\to$ `Goal(kind: "loop_invariant_base", I_k)` $\to$ `assume(wf(I_k) ∧ I_k)`；
     - Havoc 切面（Step 2）：对 $I_1 \dots I_m$ **必须按序先在前序 $I_1 \dots I_{k-1}$ 下发射 `Goal(kind: "spec_wf", wf(I_k))`，再执行 `assume(wf(I_k) ∧ I_k)`**（防止病态 `invariant 1 / x > 0` 在 Havoc 后免费假设 `x != 0` 掩盖循环体 `10 / x` 除零，或无界 `invariant s[i] > 0` 越界读未定义数组元素）；
     - Latch（归纳步收尾）：按序校验 `Goal(kind: "spec_wf", wf(I_k))` 与 `Goal(kind: "loop_invariant_step", I_k)`；
   - **循环 `decreases` 的 `bodyBlock` 门控 `wf0_i`（闭环 `FB1` #2）**：
     - 在 Step 2 `Havoc + assume(I)` 之后、`condStmts` 之前（保持 `F1` 修复切面不变！），同步快照 `wf0_i := wf(D_i)` 与 `d0_i := D_i`；
     - **仅在进入 `bodyBlock`（即循环条件为真）时**发射 `Goal(kind: "spec_wf", wf0_i)` 与 `Goal(kind: "decreases_nonneg", 0 <= d0_i)`（避免循环退出态如 `i == s.len()` 时误判 `decreases` 越界或为负）；
     - 在 `latchBlock` 发射 `Goal(kind: "spec_wf", wf(D_i_next))` 与 `Goal(kind: "decreases_strict", D_i_next < d0_i)`；
   - *(同时核查函数自递归 `fn ... decreases D`：按同样 `mathOnly` + `wf(D)` 校验入口/递归调用点良定义性与严格递减 + 调用前 `0 <= d0`，确保递归停机健全性无死角。)*

### 2.2 `Fm2`、`Fm6` 与强制健全性探针入库（`RB3` / `p01`–`p12` / `cs01`–`cs04`）

1. **`Fm2`（删去 `loop_cut.ts` `latchBlock` 冗余非负检验，修复 `p12` 过冲循环假反例）**：
   - 在 `compiler/src/fv/loop_cut.ts` 的 `latchBlock` 中移除对更新后度量 `0 <= D_i_next` 的冗余断言（保留 `bodyBlock` 入口 `0 <= d0_i` 与 `latchBlock` 严格递减 `D_i_next < d0_i`：若某步 `D_next < 0` 但下一拍继续进 `bodyBlock`，下一拍入口 `0 <= d0` 必捕获；若下一拍 `cond == false` 正常退出，则最后一步过冲至 `-1` 原本就完全停机合法！），使 `while i < n decreases n - i { i += 2 }`（`p12`）直接零样板证毕！
2. **`Fm6`（`cutLoop` 隐式结构不变式 Base / Latch 内部健全性断言）**：
   - 对 `cutLoop` 中非静态类型值域类的 `implicitInvariants`（如 `for` 区间游标上下界、视图描述符 `0 <= off && 0 <= len && off + len <= rootLen`），除 Havoc 后 `assume` 外，同时在入环 Base 与 `latchBlock` 发射内部自检目标（纵深防御，确保任何 `Modifies` 收集遗漏在归纳步立即暴露，不静默变无证假设）。
3. **强制回归锁全量固化至 `compiler/tests/fv/`**：
   - **`RB3`（`FVM-2` 验收遗留 `rw08`）**：补齐语句级 `@trusted("...")` 内嵌 `if` 值表达式分支块尾含 `mut` 实参调用的反例锁，验证撤回 `collectWritesInExpr` 对 `if`/`match` 值分支块尾递归时测试必红；
   - **评审探针全集 `p01`–`p12` 与 `cs01`–`cs04`**：逐条合入 `unit_tests.ts` / `z3_soundness_tests.ts`（含 `p03`/`p04`/`cs01` 溢出 `requires` 必报 `spec_wf` 证伪、`cs02` 未证 BitVec 被调方跨档不产假通过、`p05` `invariant 1 / x > 0` 必报 `spec_wf` 证伪、`p06`/`p07` `Int` 与 `BitVec` 档循环 `mathOnly` 数学乘积不变式证毕、`p12` 过冲步进 `i += 2` `decreases n - i` 证毕）；
   - **`RC2` / `RC3` 专项锁**：① `BitVec` 档循环 `invariant` 含三因子 `i64` 乘积 `a * b * c`（192 位动态位宽，证伪假等式且证毕真恒等式）、一元 `-x`（`x = i64.MIN`）与向零截断 `/`、`%`（含除数为 0 时 `spec_wf` 证伪）；② 调用未证被调方且其 `requires a + b > 0` 在实参处溢出时必报调用点 `spec_wf` 证伪（`RC3`）。

### 2.3 常驻回归双门禁 `E51` + `E52`、隔离工作树 Z3 探测与 Skill 刷新

1. **隔离工作树 / 非登录 Shell Z3 探测加固（`solver_proc.ts` + `z3_soundness_tests.ts`）**：
   - `z3_soundness_tests.ts` 复用 `solver_proc.ts#probeZ3` 单一真值源（消除重复探测逻辑），并在 `probeZ3` 默认候选链 `<repo>/.jenny-cache/tools/z3(.exe)` 与 `PATH` `z3` 之间增补 **`join(homedir(), ".local", "bin", exeName)`**（对齐 `tools/setup_z3.sh` 默认安装落点），确保编排器在 `.orchestrator/worktrees/<batch>` 隔离工作树或非交互守护进程下 100% 稳定命中本机 Z3。
2. **`compiler/tools/regress.ts`、`regress_schedule.ts` 与 `regression_catalog.md` 接入 `E51` + `E52`（闭环 `MVP-Q5 = A` / `MM9`）**：
   - **`E51`（形式化验证核纯 Node 单元与 SMT-LIB2 快照单测）**：运行 `tests/fv/run_tests.ts --unit-only`，在一切宿主上恒跑；
   - **`E52`（形式化验证核 Z3 实跑健全性与变异套件）**：运行 `tests/fv/run_tests.ts --z3-only`：
     - 当宿主装有 Z3（远端开发机与独立验收环境必装）时：完整实跑 Z3 套件，表格行打 `✅`，计入 `52 / 52 项通过`；
     - 当宿主无 Z3 时：**严禁打 `✅` 或计入通过分子**！`regress.ts` 识别 `SKIPPED(no z3)` 后在表格结果列显式打印 `⏭️`（摘要列保留 `SKIPPED(no z3): ...`），汇总行打印 `51 / 52 项通过（1 项 SKIPPED(no z3)）`（无失败项时本地手工运行退出码仍为 `0`，同时可支持 `--require-z3` 在无 Z3 时退出 `1`；编排器门禁 `gates.ts` 解析 `N / M 项通过` 要求 `N === M`，从而在机制上自动强制编排/验收环境必须实跑 `E52` 真 Z3 才能判 `52 / 52` 过闸！）；
   - 在 `compiler/tools/regress_schedule.ts` 的 `HEAVY_RANK` 中登记 `E52`（使 2 核并发调度器尽早启动 Z3 套件，避免尾部拖尾）；
   - 在 `docs/design/specs/tests/regression_catalog.md` §1 末尾（`E50` 之后、`Z1` 之前）正式登记 `E51` 与 `E52` 的命令、覆盖说明与实测基线，并同步文件头/用法注释中的 `E1–E52`。
3. **刷新 `.agents/skills/jenny-coding/`（`SKILL.md` 及对应参考文件）**：
   - 在 `.agents/skills/jenny-coding/SKILL.md` 中增补精炼、准确的**形式化验证（`@verify`）编码规范节**：涵盖三档 `@verify("panic_free" | "contracts" | "full")` 适用场景、`@trusted("reason")` 函数级/语句级局部豁免与写入集纪律、循环 `invariant`（可多条按序书写、幽灵数学整数 `mathOnly` 语义）与 `decreases`、递归函数 `decreases`、`@verify struct` 全私有字段 `invariant` 边界、跨边界契约 `requires`/`ensures` 须自身短路良定义（`spec_wf`）的铁律，以及 `node compiler/src/jenny.ts verify` CLI 常用命令。

---

## 3. 第 0 步触点扫描与设计卡要求（强制）

本单启用 `step0_required: true`，第 0 步须写入 `docs/log/tasks/T-20261215-fvm-4-spec-wf-d479-e51-e52-closeout.md` 并回答以下具体问题：
1. **组件 1B 在现有 17 模块无环 DAG 中的职责落点**：核查 `types.ts`、`vir.ts`、`vir_ctx.ts`、`vir_lower.ts`、`vir_call.ts`、`loop_cut.ts`、`vcgen.ts`、`smt_emit.ts`，给出短路守卫 `wf(P)` 收集机制（复用还是分流现有 `Goal` 发射路径，如何确保 `&&`/`||`/`if` 右分支/子分支的偏函数条件精确带上前件守卫而不泄漏到顶层）、以及 `E43` 第 9 条无环导入图核验；
2. **`BitVec` 档 `mathOnly` 动态位宽推导规则表（`RC2`）**：逐算符列出叶子（`i8`..`i64`、`u8`..`u64`、`isize`/`usize`、`bool`、字面量、聚合体字段/数组元素读取）、一元 `-`、二元 `+`/`-`/`*`/`/`/`%`、条件表达式 `if` 与比较算符的精确有符号补码位宽推导公式、SMT-LIB2 `((_ sign_extend k) ...)` / `((_ zero_extend k) ...)` 发射规则、以及超 `512` 位或含位运算时的 `FV_UNSUPPORTED_CONSTRUCT` 失败关闭点；
3. **`loop_cut.ts` 五步切面精确时序图（融合 `F1` + `spec_wf` + `Fm2` + `Fm6`）**：画出 Base、Havoc 切面（按序 `wf(I_k)` $\to$ `assume(wf(I_k) ∧ I_k)`）、`wf0_i`/`d0_i` 快照、`condStmts`、`bodyBlock`（门控 `wf0_i` + `0 <= d0_i`）、`stepBlock`、`latchBlock`（删 `0 <= D_next`，保留 `wf(D_next)` + `D_next < d0_i` + 按序 `wf(I_k)` + `I_k` + `Fm6` 隐式不变式断言）的精确顺序，确认对 `while` 与 `for`（含 `continue` / `break`）零回归；
4. **`regress.ts` `E51`/`E52` `SKIPPED(no z3)` 状态透传与 `gates.ts` 兼容核查**：确认 `regress.ts` 在有 Z3 时输出 `52 / 52 项通过`、无 Z3 时输出 `51 / 52 项通过（1 项 SKIPPED(no z3)）` 且 `--only E51,E52` 与 `--catalog` 行为完全自洽。

---

## 4. 验收标准与门禁要求

1. **全量回归与跨序复核（注意：本单修改敏感入口 `compiler/tools/regress.ts`，命中实施 SOP §5 / `gates.ts` `E16X_FULL_TRIGGERS` 例外！）**：
   - 实施方自检须实跑全量 `node compiler/tools/regress.ts`（在装有 Z3 的执行机上必须看到 **`52 / 52 项通过`**，`E51` 与 `E52` 均为 `✅`！）+ `node compiler/tools/regress.ts --catalog` + `node compiler/tools/spec_corpus.ts --cross-check`（因触及 `E16X_FULL_TRIGGERS`，独立验收线将自动升档运行 `regress.ts --full` 5 遍交叉校验）；
   - 额外用临时屏蔽 Z3（如子进程注入不存在路径或测试函数）单测验证 `E52` 无 Z3 时显式报告 `SKIPPED(no z3)` 且不计入通过分子；
   - `node compiler/tools/docs_audit.ts` 退出码 `0`。
2. **`D479` 根治与健全性锁 100% 闭环（`soundness_defects = 0`）**：
   - `E51`（纯 Node 单元与 SMT-LIB2 快照）与 `E52`（真实 Z3 健全性套件，含 64 位与 `--target-bits=32`）全绿：
     - 既有 `FVM-2` / `FVM-3a` / `FVM-3b` 全部正反例（含 `std.slice.ops` 副本与 `P-42` 原语）零退化；
     - `p01`～`p12`、`cs01`～`cs04`、`RB3`（`rw08`）、`RC2`（三因子 `i64` 乘积 192 位动态位宽、一元 `-i64.MIN`、`BitVec` 循环不变式 `/` 与 `%` 含除零 `spec_wf` 反例）、`RC3`（未证被调方溢出 `requires` 报 `spec_wf` 证伪）全部实跑通过；
   - **撤回变异自证**：至少执行 6 刀撤回变异（① 撤回入口 `requires` 的 `spec_wf` 目标使 `p03`/`cs01` 假通过复现并被击杀、② 撤回未证被调方 `assume(wf(E) ∧ E)` 的 `wf(E)` 守卫使 `cs02` 被击杀、③ 撤回 Havoc 切面 `assume(I_k)` 前的 `spec_wf` 检验使 `p05` `invariant 1 / x > 0` 被击杀、④ 撤回 `BitVec` `mathOnly` 动态乘法位宽退回 64/130 位使三因子 `i64` 乘积锁变红、⑤ 撤回 `Fm2` 恢复 `latchBlock` `0 <= D_next` 使 `p12` 变红、⑥ 撤回语句级 `@trusted` 内 `if` 值分支块尾写集收集使 `RB3` 变红），均须被 `E51`/`E52` 立刻击杀；
   - 本批独立 fuzz 种子区间见 `docs/orchestrator/batches/B-20261215-fvm-4/fuzz_seeds.json`：`[278148000, 278149000]`。
3. **文档与台账闭环**：
   - 任务日志 `docs/log/tasks/T-20261215-fvm-4-spec-wf-d479-e51-e52-closeout.md` 逐项标明“根本解决 / 临时补丁”，如实记录提交态 `E51`/`E52` 与 `52 / 52` 实测数字；
   - 将 [`docs/ledger/compiler.md`](../ledger/compiler.md) 中 **`D479`** 状态标为 `待验收`（写明组件 1B + `RC2`/`RC3` 根治落点）；
   - 同步 `docs/design/specs/proposal/user_formal_verification_proposal.md`、`docs/design/specs/proposal/README.md` `P-41` 行与 `docs/design/tools/formal_verifier_mvp_design.md` 状态行（标注 Phase 1 MVP `FVM-1`～`FVM-4` 全部实施完成、`FVM-4` 待独立验收）；
   - 完成后在本文末追加“## 完成情况汇总”（实施方只写到“🔎 自检通过，待独立验收”）。

## 第 0 步核对补充（claude-acceptance，2026-12-15）

以下为第 0 步核对的工程/验证补充，实施时一并落实（不再折返重写第 0 步）；若其中任一条与现行规范明文或基线行为冲突（疑似新增未裁定语义规则），不得照改，须立即停下报 NEED_HUMAN 请用户裁定：

- 答复请验收线确认项 1：同意。GoalKind 保持现行 "callee_requires"（types.ts:56、formal_verifier_mvp_design.md §3.2），只新增 "spec_wf"。交接单里的 call_requires、loop_invariant_base/step 只是口语写法，一律按现行 loop_inv_base / loop_inv_inductive 落地，不改名。
- 答复请验收线确认项 2：同意 Fm6 沿用 loop_inv_base / loop_inv_inductive，标签前缀区分为“隐式循环不变式 (Fm6)”，不新增 GoalKind（符合 FVH-Q7 = b）。for 区间的隐式不变式是蕴含式（loLeHi ⇒ …、loGtHi ⇒ i == lo、!done ⇒ …），空区间时 Base 也成立，不会误报。
- 答复请验收线确认项 3：同意引入内部 VirType math_int 承载 d0_i 和 $fn_dec0_i，并用 int_wrap 把已检查过的索引转回 isize。附带口径：现行规范没有 Int 类型（P-41 的幽灵 int 还在 Phase 2 待裁定），设计卡里的“.as<Int>()”一律理解为转到固定位宽整型的 .as<U>()，按 R02 §1.3 第 7 条低位截断，与 int_wrap 一致。目标为非整型（char、f32、f64）且操作数是 isMathExpr 时一律报 FV_UNSUPPORTED_CONSTRUCT。isMathExpr(int_wrap) 必须为假，保证 builtins_model 里 makeSomeNone、wrapMathExpr 等现有内部 mathOnly 节点零退化。
- 答复请验收线确认项 4：同意。交接单 §2.1 #1 明文要求三档都检查 spec_wf，所以 panic_free 档也要对出口 ensures、构造、调用、出口 struct invariant 发 spec_wf，只在 contracts / full 档继续发 fn_ensures / struct_invariant。G4 须实测：既有 panic_free 正例零退化。
- 答复请验收线确认项 5：同意。改了 regress.ts，命中 E16X_FULL_TRIGGERS，自检须跑全量 regress（有 Z3 时应为 52 / 52）+ --catalog + spec_corpus --cross-check + docs_audit。独立验收会按 gates.ts 升档跑 --full。
- 探针编号对齐（交接单与上位设计不一致的裁断：按已拍板的 fv_hardening v2.1 §2.1 组件 1C #3 为准，交接单另写的场景也保留）。E52 须同时锁住：设计原义的 cs01（val y: i64 = if x / 0 == 1 { 5 } else { 5 }，必报 div_by_zero 证伪）；cs02（if p <= 7u64 { val t: u64 = (7u64 - p) % 4u64 } 后 ensures p <= 7u64，必报 fn_ensures 证伪，锁路径约束不泄漏）；cs03（负例 p01/p10/p11，正例 p08/p09/p12）；cs04（p02/p03/p04/p05/p07，加三因子乘积与含除法不变式的双档一致锁）。设计卡 §4.1 按交接单写的“requires a + b > 0 溢出”“未证 BitVec 被调方跨档”等场景另起不冲突的名字（如 d479_req_overflow、rc3_unverified_req），不要再复用 cs01/cs02 这类编号，以免和 FVM-3b 已入库的 cs01_missing_inv / cs02_trusted_cb_havocs_elems 混淆。
- p05 和 p06 的口径：p05 是 p05_f2_cross_mode_int_to_bv（跨档负例）。交接单所说的“p05 invariant 1 / x > 0”对应设计卡的 Havoc spec_wf 隔离锁，撤回变异 ③ 以它为击杀目标，设计卡写法正确。p06 是 jrt 运行期擦除探针（run/p06_loop_inv_erased_run.jn），不是 fv 锁。交接单所说的“p06/p07 双档 mathOnly 乘积不变式”由 RC2 ① 三因子乘积锁覆盖，p07 按原义是 requires 跨档一致锁。
- 第二类（擦除的循环 invariant / decreases、函数 decreases）的 wf 收集项，以设计 §2.1 组件 1B 第二类列出的偏函数操作为限（/ 和 % 除零、移位界、下标与切片）。设计卡把“规约内构造带 invariant 的 struct”也并入第二类 wf，超出了设计列表，第二类里不要并入，只在第一类（运行期求值的契约，依据 R05 §2.2 Debug 运行期断言）保留。实施方若认为第二类必须并入，转待用户裁定，不得自行扩大。
- 无 Z3 子进程测试（E51 里调 regress.ts --only E52）必须同时屏蔽 probeZ3 的全部候选：清除 JENNY_SMT_BIN、指向临时空 HOME、从 PATH 去掉 z3 所在目录（node 用 process.execPath 绝对路径调用，防止 node 与 z3 同在 ~/.local/bin 时一起被剥掉），并检查仓库根 .jenny-cache/tools/z3 不存在。该文件存在时，测试要显式失败或换隔离 repoRoot，不得静默假通过。
- 撤回变异在交接单 6 刀之外再加 4 刀（只算工程验证维度）：⑦ 撤回 RC3（未证被调方的 callee_requires 不发 spec_wf），RC3 锁应变红；⑧ 撤回短路前件守卫（wf(B) 不加 A ⇒ 直接并入），短路零误报正例锁（i >= 0 && i < s.len() && s[i] > 0）应变红；⑨ 撤回 Fm6 的 Base/Latch 断言，E51 loop_cut 结构锁应变红；⑩ 把 wf0_i 断言从 bodyBlock 移到循环头，decreases 退出态正例锁应变红。
- RC2 要补 --target-bits=32 维度：isize/usize 叶子位宽随目标字长（32 位目标下 usize 为 33 位），math_int 的 d0_i 在 32 位下 sort 一致，至少 1 条 E52 实跑锁。
- specWfStack 和 specMode 要并入 lowerSpecExprWithSubst 现有的 try/finally 保存与恢复（与 inSpecExpr、specElemAssumes 同处），保证嵌套和抛 FvLowerError 时不残留。specElemAssumes 是要假设的类型事实，specWfStack 是要检验的义务，两者职责分开，不得合并或互相替代。
- fv 内部的无环导入不受 E43 第 9 条机器检查（9a 只管出向白名单），G4 须在日志附 rg '^import' compiler/src/fv 的实测结论，确认 isMathExpr 和 inferMathBitWidth 迁到 vir.ts 后只有向下的边。
- regression_catalog.md 里 E51/E52 的基线只写提交态实测数字，E52 须在有 Z3 的宿主上实测。formal_verifier_mvp_design.md 本单只允许改状态行，请在状态行注明“§3.2 的 GoalKind / VirType 枚举由 fv_hardening v2.1 组件 1B 扩充（spec_wf，内部 math_int）”，避免文档漂移。G4 日志按 FC-1～FC-12 逐条填 文件:行号。
- Skill 刷新只写现行规范和编译器已支持的写法：不出现 Int 类型、ghost、forall/exists、==>、spec fn 等 Phase 2 未落地语法。三档语义按 formal_verifier_mvp_design.md §… 的 panic_free / contracts / full 表述，不自造。

---

## 完成情况汇总

- **当前状态**：🔎 自检通过，待独立验收
- **实施方 / 日期**：`agy-code`（2026-12-15）
- **核心提交**：`52cd6b0bc`（代码、测试、门禁接入、Skill 刷新、台账与提案状态同步，已由 `node tools/orchestrator.ts verify` 入账）
- **任务日志**：[`docs/log/tasks/T-20261215-fvm-4-spec-wf-d479-e51-e52-closeout.md`](../log/tasks/T-20261215-fvm-4-spec-wf-d479-e51-e52-closeout.md)

### 已交付核心内容（全部根本解决，0 临时补丁）
1. **彻底根治 [`D479`](../ledger/compiler.md#d479)（组件 1B + `RC2` + `RC3`）**：
   - Class I（运行期跨边界契约 `requires`/`ensures`/`struct invariant`）：`fv/types.ts` 新增 `GoalKind = "spec_wf"`（沿用 `callee_requires`/`loop_inv_base`/`loop_inv_inductive`），建立 `specWfStack` + `withSpecWfScope` 短路路径守卫（`&&`/`||`/`if`/`??`/`match` 与顺序 `requires`），全三档（含 `panic_free`）强制检验入口 `requires`、出口 `ensures`、构造/调用/出口 `struct invariant` 与调用点 `callee_requires`（含未证被调方 `RC3`）；调用方 `callee.ensures`（自递归/非自递归、已证/未证）与 `pub fn` 入口不变式对称注入 `assume(wf ∧ P)`。
   - Class II（运行期擦除循环 `invariant`/`decreases` 与函数 `decreases`）：统一 `mathOnly` 数学整数通道，`vir.ts#inferMathBitWidth` + `smt_emit.ts#emitMathBv` 取代固定 130 位，落地精确有符号补码动态位宽（`+`/`-`/`*`/一元 `-`/`bvsdiv`/`bvsrem`，上限 `512` 位；超限、位运算入 `mathOnly` 或固定位宽消费点接 `isMathExpr` 一律 `FV_UNSUPPORTED_CONSTRUCT`）；引入内部 `VirMathIntType` 承载 `d0_i`/`$fn_dec0_i` 同步根治 64/32 位 `BitVec` sort 失配；Class II 不并入结构体构造不变式。
2. **`Fm2`、`Fm6` 与全量回归锁入库**：
   - `loop_cut.ts` 删去 `latchBlock` 冗余 `0 <= D_next`（`Fm2`，修复 `p12` 过冲误报），补齐 Base/Latch `Fm6` 隐式不变式与视图边界自检断言、Havoc 切面 `assume(I_k)` 前按序 `spec_wf` 以及 `bodyBlock` 门控 `wf0_i`。
   - `compiler/tests/fv/` 全量自包含固化 `p01`–`p12`、`cs01`–`cs04`（设计原义）、`RB3`（`rw08`）、`RC2`（64/32 位）、`RC3`、`d479_req_overflow`、`d479_unverified_callee_wf`、`havoc_spec_wf_kill`、`dec_exit_gated`、`panic_free` `spec_wf` 与短路 `spec_wf` 零误报正例锁。
3. **常驻门禁 `E51` + `E52`、Z3 探测加固与 Skill/台账/提案同步**：
   - `solver_proc.ts#probeZ3` 增补 `~/.local/bin/z3` 探测且 `z3_soundness_tests.ts` 复用单源；`regress.ts` 末尾接入 `E51`（`--unit-only`）与 `E52`（`--z3-only`，无 Z3 显式标 `⏭️` 且不计通过分子、`--require-z3` 退出 1）；`regress_schedule.ts` 登记 `E52: 1`；`regression_catalog.md` 登记 `E51`/`E52` 实测基线。
   - 刷新 `.agents/skills/jenny-coding/SKILL.md` `@verify` 实战节（仅写 Phase 1 已支持语法）；更新 `D479` 台账为 `待验收`；同步 `P-41` 提案卷首/总表与 `formal_verifier_mvp_design.md` 状态行（注明 §3.2 由组件 1B 扩充 `spec_wf` / 内部 `math_int`）。

### 提交态实测摘要（锚点 `52cd6b0bc`）
- **`node tools/orchestrator.ts verify`**：✅ 通过（478.2s，已入账）——`regress` **`52 / 52 项通过`**（`E51` 24/24，`E52` 67/67 [Z3 5.4.1，非线性 5 目标 4/1/0]，`E19` `tsc 0 错误`，`E37` 9/9，`E43` 158 文件 0 违规/47/47）、`--catalog` 一致（314/314）、`impact_scan` 0 预测外变化、`patch_census` 零增量。
- **`cd compiler && node tools/spec_corpus.ts --cross-check`**：**3518 条 × 5 遍 + CLI 壳抽检 16 条差异 0**（127.9s）。
- **`node compiler/tools/docs_audit.ts`**：通过（核心文档 300 文件 0 失效链接）。
- **导出副本撤回变异自证**：**10 / 10 刀全部击杀**（① 入口 `requires` `spec_wf`、② 未证被调方 `assume(wf ∧ E)`、③ Havoc `spec_wf`、④ `RC2` 动态乘法位宽、⑤ `Fm2` 收尾非负、⑥ `RB3` `block.tail`、⑦ `RC3` `callee_requires` `spec_wf`、⑧ 短路前件守卫、⑨ `Fm6` Base/Latch、⑩ `wf0_i` 移至循环头）。
- **严格红线核查**：物理 0 触碰前端/检查器/运行时/`formal/`/`library/std/`/`R15`，`D474` 返回点形参遮蔽失败关闭防线原样保留。

## 验收结论

- **结论：** 退回返工
- **验收方 / 日期**：`claude-acceptance`（2026-12-15），验收对象 `9877d88b`（merge-base `37f12f19`）
- **报告**：[`2026-12-15_fvm_4_spec_wf_d479_e51_e52_closeout_acceptance.md`](../tests/2026-12-15_fvm_4_spec_wf_d479_e51_e52_closeout_acceptance.md)；留出探针 [`2026-12-15_fvm_4_acceptance_probes/`](../tests/2026-12-15_fvm_4_acceptance_probes/README.md)
- **摘要**：实现核对正确（本单健全性缺陷 0，修法根本），20 个五维留出探针文件结论全部正确；主控 `regress --full` 52/52、`impact_scan` 预测外 0。但 10 刀撤回变异中 4 刀在 `E51`+`E52` 下存活：规约 `if` else 分支 `wf`、`??` 回退臂 `wf`、`match` 臂体 `wf` 整段丢弃，以及 `mathOnly` `/` 位宽 `w_L + 1 → w_L`（`BitVec` 档把 `i64.MIN / -1 < 0` 证毕）。按验收 SOP §4 第 3 条判漏测。
- **返工清单**：
  1. `E52` 补三条分支 `wf` 负例锁（取探针 `b04_branch_wf_negative.jn`：`if` else 分支、`??` 回退臂、`match` 臂体中未守卫的 `100 / d`，本体恒真，必须报 `spec_wf` 证伪），并用对应撤回变异实测变红；
  2. `E52` 补 `RC2` 除法位宽锁（取探针 `c13_min_div_neg1.jn`：`x = i64.MIN` 时 `invariant x / -1 > 0` 两档证毕、`< 0` 两档证伪），并用“`/` 位宽去掉 `+1`”变异实测变红；
  3. 任务日志 §7.5 追加以上 4 刀实测；
  4. `docs/design/specs/proposal/README.md` `P-41` 行恢复被整段改写删掉的既有“→ 本单部分已验收（报告 …）”轨迹，本单状态改为末尾追加；
  5. （可选）`SKILL.md` 把 “`for` ranges auto-derive `decreases`” 改为 “`for` ranges need no explicit `decreases`”。
- **台账**：`D479` 本轮不追加已验收轨迹；fuzz 种子 `278148000` 的类型缺陷为既有 `D364` 同根实例，已追加到 `D364` 状态轨迹，不计入本单。

---

## 完成情况汇总（返工）

- **当前状态**：🔎 自检通过，待独立验收
- **实施方 / 日期**：`agy-code`（2026-12-15，返工轮）
- **核心提交**：`541ee6a85`（测试补锁 + 目录/提案/Skill 同步，已由 `node tools/orchestrator.ts verify` 入账）
- **任务日志**：[`docs/log/tasks/T-20261215-fvm-4-spec-wf-d479-e51-e52-closeout.md`](../log/tasks/T-20261215-fvm-4-spec-wf-d479-e51-e52-closeout.md)

### 返工清单逐项闭环（5 / 5 全部完成）
1. **`E52` 分支 `spec_wf` 负例锁**：在 `compiler/tests/fv/z3_soundness_tests.ts` 补齐取自 `b04_branch_wf_negative.jn` 的三条分支未守卫除零负例（`if` else 分支、`??` 回退臂、`match` 臂体，本体恒真，均断言报 `spec_wf` 证伪）。
2. **`E52` `RC2` 除法位宽锁**：在 `compiler/tests/fv/z3_soundness_tests.ts` 补齐取自 `c13_min_div_neg1.jn` 的四函数双档锁（`x = i64.MIN` 下 `invariant x / -1 > 0` 在 Int/BitVec 双档证毕、`< 0` 双档证伪）；同步更新 `regression_catalog.md` `E52` 基线为 **69 / 69 通过**。
3. **4 刀新增撤回变异实测（`git archive 541ee6a85` 导出副本，记录于日志 §7.5 ⑪～⑭）**：
   - ⑪ 撤回 `vir_lower.ts` `if` else 分支 `wf` 汇入 → `E52` **KILLED**（68/69）；
   - ⑫ 撤回 `vir_pat.ts` `??` 回退臂 `wf` 汇入 → `E52` **KILLED**（68/69）；
   - ⑬ 撤回 `vir_pat.ts` `match` 臂体 `wf` 汇入 → `E52` **KILLED**（68/69）；
   - ⑭ 撤回 `vir.ts#inferMathBitWidth` `/` 结果位宽 `l.bits + 1 → l.bits` → `E52` **KILLED**（68/69）；
   - 累计 **14 / 14 刀撤回变异全部击杀**。
4. **`docs/design/specs/proposal/README.md` `P-41` 行**：恢复既有 4 段“→ 本单部分已验收（报告 …）”轨迹，并在单元格末尾追加 `FVM-4` 待独立验收状态。
5. **`.agents/skills/jenny-coding/SKILL.md`**：将 `` `for` ranges auto-derive `decreases` `` 改为 `` `for` ranges need no explicit `decreases` ``。

### 返工提交态实测摘要（锚点 `541ee6a85`）
- **`node tools/orchestrator.ts verify`**：✅ 通过（530.5s，已入账）——`regress` **`52 / 52 项通过`**（`E51` 24/24，`E52` 69/69 [Z3 5.4.1，非线性 5 目标 4/1/0]）、`--catalog` 一致（314/314）、`impact_scan` 0 预测外变化、`patch_census` `S=108 F=45 T=7 R=214 W=171 K=39 G=13` 零增量。
- **物理边界核查**：本轮仅修改测试与文档文件，零改动编译器实现与红线外路径。

## 复核结论

- **结论：** 已验收
- **复核方 / 日期**：`claude-acceptance`（2026-12-15），复核对象 `b9dacb5a`（返工代码锚点 `541ee6a8`，merge-base `37f12f19`）
- **报告**：[`2026-12-15_fvm_4_spec_wf_d479_e51_e52_closeout_acceptance_rework.md`](../tests/2026-12-15_fvm_4_spec_wf_d479_e51_e52_closeout_acceptance_rework.md)
- **摘要**：返工只补测试与文档（`compiler/src`、`library` 零改动）；新增分支 `spec_wf` 负例锁与 `RC2` `i64.MIN / -1` 除法位宽锁后，首轮存活的 4 刀撤回变异全部被 `E52` 击杀（68/69 变红）。主控 `regress --full` 52/52（`E52` 69/69）、`impact_scan` 预测外 0、新种子 fuzz `278148001` 健全性缺陷 0。修法根本，本单健全性缺陷 0。
- **收尾**：`D479` 已验收（根本）；`P-41` 卷首与总表追加“本单部分已验收”；`docs/plan/todo.md` Phase 1 MVP 待办勾选。
