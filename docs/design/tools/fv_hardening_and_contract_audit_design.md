# Jenny 形式化验证健全性加固、契约质量审计与安全消检细化方案

- **状态**：📋 **`v1` 初稿（2026-12-14），待评审与 `FVH-Q1`～`FVH-Q6` 拍板**（基于 `develop @ ae7590af0` 对现行 `compiler/src/fv/` 的源码级交叉审计；**拍板前不修改现行规范卷、真值源与编译器代码**）
- **定位**：承接 [`cleverlang_survey_and_fv_insights.md`](../../research/cleverlang_survey_and_fv_insights.md) 调研结论，作为 [`P-41 v2.1`](../specs/proposal/user_formal_verification_proposal.md) 与 [`formal_verifier_mvp_design.md v2.1`](./formal_verifier_mvp_design.md) 的**增量加固与后续工具链细化设计**，系统覆盖：
  1. **Phase 1 收口加固（`v0.3`）**：修复对标 CleverLang 历史事故在现行 `fv/` 源码中交叉审计出的 3 项健全性/一致性边界（`while` 条件副作用停机度量采样错位、规约表达式良定义性与 `Int`/`BitVec` 双档语义分裂、`FVM-3b` 视图符号范围外溢防线），并增补零额外进程的**契约空洞检测（Vacuity Check）**；
  2. **Phase 2 扩展（`v0.4` V1）**：面向 `.jni` 蓝图钉死度的**规约变异审计（`--spec-mutate`）**、化解 `P41-Q13` `unproven` 档跨边界越界 UB 风险的 **`f` / `f$verified_impl` 入口包装器分流**、**`--verify-elisions` 消检毒丸构建**、存活检查代价归因以及 **`Tapestry.lock` 依赖可达信任表面锁定**；
  3. **Phase 3 扩展（`v0.4` V2）**：79 行级**双 `.olean` 骨架环境比对防 AI 伪证审计**、**`--cross-check-lean` 双翻译器对账**，以及 `@refines(P0)` 的 **`jrt` 前置差分短路 + `foldNat_sim` 跨步长循环模拟引理库**。
- **关联文档**：[`P-41 v2.1`](../specs/proposal/user_formal_verification_proposal.md)、[`formal_verifier_mvp_design.md v2.1`](./formal_verifier_mvp_design.md)、[`formal_pipeline_integration_design.md`](./formal_pipeline_integration_design.md)、[`compiler_query_and_audit_design.md`](./compiler_query_and_audit_design.md)

---

## 1. 背景与现行 `compiler/src/fv/`（`develop @ ae7590af0`）交叉审计发现

截至 `develop @ ae7590af0`，Jenny 用户级形式化验证器已完成 `FVM-1`、`FVM-2`、`FVM-3a` 三个切片验收合入。利用 CleverLang 在 `SPEC-v1`～`v3` 中公开的历史翻译器健全性缺陷清单，对现行 [`compiler/src/fv/`](../../../compiler/src/fv/) 15 个源文件做逐行反向审计后，确认了 **2 项现存源码级隐患（F1、F2）**、**1 项 `FVM-3b` 必防高危陷阱（F3）**，以及 **1 项 AI 写契约场景的关键工具缺口（F4）**：

### 1.1 发现 F1（停机性 Soundness 缺陷）：`while` 条件含 `mut` 调用时 `decreases` 快照采样晚于 `condStmts`

- **源码定位**：[`vir_lower.ts`](../../../compiler/src/fv/vir_lower.ts) L1610–L1611 与 [`loop_cut.ts`](../../../compiler/src/fv/loop_cut.ts) L270–L324、L357–L387。
- **机理复盘**：
  1. `lowerWhileStmt` 允许 `while` 条件表达式调用带 `mut` 实参的函数（如 `while step(mut x)`），其状态更新语句落入 `spec.condStmts`；
  2. `cutLoop` 在 L273 对写入集（已正确包含 `condStmts`）执行 `havoc` 设循环头初值 $x_{\text{head}}$，随后在 **L284 先执行 `cutStmts(spec.condStmts, ctx)`** 将 `x` 更新为 $x_{\text{after\_cond}}$；
  3. 然而在 **L309（进入 `bodyBlock` 后）才采样停机度量快照 `d0 := dec.expr`**——此时 `d0` 采到的是 $x_{\text{after\_cond}}$ 而非循环头的 $x_{\text{head}}$；
  4. 循环体收尾块 `latchBlock`（L383，位于下一轮 `condStmts` **之前**）校验 `d_cur < d0`。
- **触发反例（死循环误判证毕）**：
  ```jenny
  @verify("full")
  fn bump(mut x: i64) -> bool
      requires x < 100
      ensures x == old(x) + 1 && result == true
  {
      x = x + 1
      return true
  }

  @verify("full")
  pub fn spin_forever() {
      var x: i64 = 5
      while bump(mut x)
          invariant 0 <= x && x <= 10
          decreases x
      {
          x = x - 1
      }
  }
  ```
  在 `jrt` 与 C99 中，`x` 按 `5 -> 6 (cond) -> 5 (body) -> 6 (cond)...` 永久死循环；但在现行 `loop_cut.ts` 中，Havoc $x_{\text{head}} = 5 \xrightarrow{\text{cond}} x_{\text{after\_cond}} = 6 = d_0 \xrightarrow{\text{body}} x_{\text{latch}} = 5 < d_0 = 6$，Z3 对 `decreases_strict` 返回 `unsat`，将死循环误判为必然停机！

### 1.2 发现 F2（规约良定义性与双档语义分裂）：`inSpecExpr` 跳过故障检查导致伪真契约及 `Int`/`BitVec` 结论翻转

- **源码定位**：[`vir_lower.ts`](../../../compiler/src/fv/vir_lower.ts) L713、L745、L859、L897 与 [`smt_emit.ts`](../../../compiler/src/fv/smt_emit.ts) L174–L186、L229–L254。
- **机理复盘**：
  1. **契约自身故障被静默吞没（偏离 `R05 §2.2` Debug 断言语义）**：`inSpecExpr == true` 时，`vir_lower.ts` 跳过了除零、移位超宽、一元取负与加减乘溢出目标生成，且 L745 对规约中的 `&&`/`||` 未按短路分支隔离右侧良定义性。在 SMT-LIB2 中 `(jn_tdiv x 0)` 是确定性全函数，因此 `ensures x / 0 == x / 0`（或 `FVM-3b` 接入下标后的 `ensures s[999] == s[999]`）会因 `=` 自反性直接被 Z3 判为 `unsat`（证毕），而 `jrt` / Debug C99 在返回点求值该契约断言时直接报 `DIVISION_BY_ZERO` / `INDEX_OUT_OF_BOUNDS` 崩溃！
  2. **`Int` 与 `BitVec` 双档对同一契约的语义不一致**：在 `inSpecExpr` 中，算术表达式 `a + b` 未标记 `mathOnly: true`。当函数体不含位运算（走 `Int` 档）时，`ensures x + 1 > x` 按无界数学整数求值恒为**真**（哪怕 `x == i64.MAX`）；但只要函数体内新增一行无关位运算 `val _m = x & 1` 触发 `usesBitwise = true` 整函数切至 `BitVec` 档，`ensures x + 1 > x` 立即变成 64 位回绕 `(bvadd x 1)`，在 `x == i64.MAX` 处回绕为 `i64.MIN` 被判为**假（`sat`）**！函数的契约真伪不应随函数体内部是否用了 `&` 算符而翻转。

### 1.3 发现 F3（`FVM-3b` 前置高危预警）：路径局部视图符号的范围约束严禁挂入顶层 `enforceRange`

- **对标事故**：CleverLang `SPEC-v2 §1.3` `tests/cases/chk_axioms.clvr`（分支内 `(7 - p) % 4` 的非负余数公理挂在顶层原子上，导致离开 `if (p <= 7)` 后反推出恒有 `p <= 7`）。
- **源码触点**：现行 [`vcgen.ts`](../../../compiler/src/fv/vcgen.ts) L317 对 `havoc` 变量设 `enforceRange = true` 是健全的（纯类型常量上下界 $\text{MIN} \le v \le \text{MAX}$ 恒可满足，不反推任何前置变量）；但 **`FVM-3b` 即将落地的视图别名描述符 `VirViewDesc = (root, off, len)`** 中，返回子视图的调用在分支内引入的新符号 `off'` 带有依赖路径表达式的约束 `0 <= off' && off' + len' <= rootLen`。若将该约束放到顶层 `axioms` 而不用当前块的 `curReach` 门控，一旦 `len'` 依赖分支条件（如 `p`），顶层无条件存在量化的 `off'` 就会向分支外泄漏非法前提！

### 1.4 发现 F4（AI 编码高频风险）：缺少面向用户/AI 所写 `.jni` 契约的空洞与强度审计

- 现行 `E52`（[`z3_soundness_tests.ts`](../../../compiler/tests/fv/z3_soundness_tests.ts)）聚焦于防止“验证器自身漏报”，但当 AI Agent 为 `library/std` 编写或评审契约时，若 `requires` 前提意外互斥（如 `requires lo > hi` 叠加无符号/非负约束）或 `ensures` 写成弱重言式，Z3 同样返回 `verified`（退出码 `0`），目前无任何空洞预警或规约钉死度检验手段。

---

## 2. 分阶段细化技术方案（Stage 1 → Stage 2 → Stage 3）

严格对齐 [`P-41`](../specs/proposal/user_formal_verification_proposal.md) §7 的三阶段节奏，不提前引入跨阶段复杂度：

```mermaid
flowchart LR
    subgraph S1 ["Stage 1 · v0.3 穿插线加固 (FVM-3b / FVM-4 / FVM-5)"]
        direction TB
        S1A["1. loop_cut 停机采样修复 (F1)\nd0 移至 condStmts 前采样"]
        S1B["2. 规约良定义性 (Well-formedness) 与双档统一 (F2)\nspec_wf 目标 + 短路门控"]
        S1C["3. FVM-3b 视图约束路径门控铁律 (F3)\n+ Clever 三类历史负例入 E52"]
        S1D["4. 增量栈零进程开销空洞检测 (F4a)\nreach_return / reach_loop_body -> W08xx"]
    end

    subgraph S2 ["Stage 2 · v0.4 Phase 2 (V1 完整规约 · 消检 · 信任锁)"]
        direction TB
        S2A["5. 规约钉死度变异审计\njenny verify --spec-mutate"]
        S2B["6. f / f$verified_impl 入口包装器拆分\n化解 unproven 档未验证调用方越界 UB"]
        S2C["7. --verify-elisions 消检毒丸构建\n接入 E50 C99 差分与 E46 Fuzz"]
        S2D["8. 存活检查归因 (jenny query) +\nTapestry.lock 可达信任表面锁定"]
    end

    subgraph S3 ["Stage 3 · v0.4 Phase 3 (V2 Lean 4 高保障 · @refines)"]
        direction TB
        S3A["9. 双 .olean 骨架环境防伪证审计\ntrustLevel=0 + 禁偷加 axiom/native_decide"]
        S3B["10. --cross-check-lean 双翻译器对账\nSMT 发射器 <-> Lean 发射器互验"]
        S3C["11. @refines(P0) jrt 前置差分短路 +\nfoldNat_sim 跨步长循环模拟 Prelude"]
    end

    S1 ==> S2 ==> S3
```

---

### 2.1 Stage 1（`v0.3` 穿插线收口与加固）：零/极小表面变更，夯实 Soundness 与反空洞底线

#### 组件 1A：根本修复 `while` 循环 `decreases` 的 Loop Head 采样切面（闭环 F1，根本解决）

- **改动文件**：[`compiler/src/fv/loop_cut.ts`](../../../compiler/src/fv/loop_cut.ts) `cutLoop()`（约 20 行调整，零表面规范变更）。
- **精确规则**：循环不变式 $I$ 与停机度量 $D$ 均定义在 **Loop Head（每次求值 `cond` 之前）** 这一同一程序切面上：
  1. 在 Step 2 `Havoc + assume(I)` **之后**、Step 3a `cutStmts(spec.condStmts, ctx)` **之前**，提前对每个 `dec` 计算并赋值快照临时量 `d0_i := dec.expr`（若 `dec.expr` 依赖规约良定义性检查，按组件 1B 在此处一并检查）；
  2. 执行 `cutStmts(spec.condStmts, ctx)` 并按 `spec.cond` 分叉进入 `bodyBlock` 与 `exitEdgeBlock`；
  3. **仅在进入 `bodyBlock`（即 `cond == true`，确实发生下一次迭代推演）的入口**，对刚才保存的快照变量发射非负目标 `assert(0 <= d0_i)`（避免当 `cond == false` 直接退出循环时，对未执行的迭代误报 `d0 < 0`）；
  4. `latchBlock`（位于 `body` 及 `stepStmts` 之后、下一轮 `condStmts` 之前）保持不变，检验 `0 <= D_next` 与 `lex_lt(D_next, d0)`。
- **验证效果**：对 §1.1 的 `spin_forever` 死循环，$d_0 = x_{\text{head}} = 5$，经 `cond`（$+1$）与 `body`（$-1$）后 $D_{\text{next}} = 5 \not< 5$，Z3 立即返回 `sat` 反例 `x = 5` 精准拒掉死循环；对普通无副作用条件的 `while lo < hi decreases hi - lo`，`condStmts` 不修改 `lo`/`hi`，$d_0$ 值与原位置 100% 等价，现有 104 条留出探针零退化。

#### 组件 1B：规约表达式契约良定义性（Well-formedness）与 `Int`/`BitVec` 双档语义统一（闭环 F2，见 `FVH-Q1`）

- **问题本质**：契约子句（`requires`/`ensures`/`invariant`/`decreases`）在 Phase 1 既是静态验证规约，又是 `R05 §2.2` 在 Debug / `jrt` 下真实运行的可执行断言。必须消除“`Int` 档当无界数学算、`BitVec` 档当回绕机器算、`jrt` 当溢出/除零故障算”的三方分裂。
- **推荐方案（对齐 Dafny/Why3 Well-formedness 与 Clever `SPEC-v1 §6.2`）**：
  1. **Phase 1 可执行契约算术语义统一对齐 `R02` 受检求值（待 Phase 2 引入显式数学类型 `int` 后再区分无界算术）**：
     - 对可执行规约子句（`requires`、`ensures`、`struct invariant`、循环 `invariant`、`decreases`），**生成带短路路径保护的良定义性目标（Well-formedness Goals）**——子句中的 `/`、`%`、`<<`、`>>`、切片/数组下标 `s[i]`（`FVM-3b`）及有界整型 `+`/`-`/`*`/一元 `-` 均不得触发运行期故障：
       - 在 `A && B` 中，`B` 的良定义性目标置于 `A` 为真的路径条件下；
       - 在 `A || B`（及 Phase 2 `A ==> B`）中，`B` 的良定义性目标置于 `!A`（或 `A`）的路径条件下；
       - 在 `if C { T } else { E }` 中，`T`、`E` 的良定义性目标分别置于 `C` 与 `!C` 分支下。
  2. **调用方与函数体的职责归属（无重复报错）**：
     - 函数 `requires` 的良定义性**在函数入口定义处检查一次**（要求在参数类型范围内评估 `requires` 自身不除零、不越界、不溢出；前置条件之间按声明顺序前置 `assume` 前一条已通过的 `requires`，因此 `requires i >= 0 && i < s.len()` 后跟 `requires s[i] > 0` 完全合法且零伪警报！）；
     - 循环 `invariant` 的良定义性在 **Base 入口**检查一次（归纳步因 Base 已在 Havoc 状态空间子集内归纳覆盖，或在 Havoc 处按顺序逐条检查良定义性后再 `assume` 前一条 `invariant`，确保 `invariant 0 <= lo && lo <= s.len()` 后跟 `invariant lo == s.len() || s[lo] >= 0` 安全通过）；
     - 函数 `ensures` 的良定义性在每个正常返回出口处先于 `fn_ensures` 检查。
  3. **收益**：① 彻底堵死 `ensures x / 0 == x / 0` 与 `ensures s[999] == s[999]` 假通过；② 保证所有良定义的可执行契约在 `Int` 档、`BitVec` 档与 `jrt` Debug 运行期下具有 **100% 同一的真值语义**！

#### 组件 1C：`FVM-3b` 视图符号路径守卫铁律与三类高危 Soundness 探针并入 `E52`（闭环 F3）

1. **`FVM-3b` 编码铁律**：在 `vir_lower.ts` 降级切片视图操作时，只有函数入参根存储 `rootLen` 的静态类型边界 `0 <= rootLen <= ISIZE_MAX` 允许作为入口/Havoc 值域约束；任何在基本块内由子调用返回视图、切片切分或条件解构产生的新偏移/长度关系（如 `0 <= off' && off' + len' <= rootLen`），**一律发射为 `VirStmt { kind: "assume", expr }` 走 `vcgen.ts` 的 `curReach` 路径链**，严禁设置顶层无条件公理。
2. **新增 `E52` 专项负例组（`clever_inspired_soundness_probes`）**：
   - `cs01_if_same_val_cond_div_zero`：`val y = if x / 0 == 1 { 5 } else { 5 }` 必须报 `div_by_zero` `sat`；
   - `cs02_branch_local_mod_no_leak`：分支 `if p <= 7 { val t = (7u64 - p) % 4u64 }` 之后断言 `ensures p <= 7u64` 必须报 `fn_ensures` `sat`（如 `p = 8`）；
   - `cs03_while_cond_mut_call_nonterm`：§1.1 `while bump(mut x) decreases x { x = x - 1 }` 在 `full` 档必须报 `decreases_strict` `sat`；
   - `cs04_spec_div_zero_self_eq`：`ensures x / 0 == x / 0` 必须被良定义性检查拒掉；
   - 连同 `todo.md` 已登记的 `RB3`（语句级 `@trusted` 内 `if` 值表达式分支块尾含 `mut` 实参调用）一并在 `FVM-4` 锁入 `E52`。

#### 组件 1D：基于现有 Z3 增量栈的契约与循环空洞检测（Vacuity Check，闭环 F4a，见 `FVH-Q2`）

- **设计目标**：不新启 Z3 进程、不拖慢正常验证，自动揪出 AI 或人工误写的“前提永假导致后置不战而胜”的空洞 `@verify` 函数与死循环体。
- **在现行 `vcgen.ts` + `solver_proc.ts` 上的极简实现**：
  1. 在 `vir_lower.ts` / `loop_cut.ts` 中记录两类可达锚点布尔变量：
     - **函数正常返回可达集** $R_{\text{ret}} = \{ \text{reach}_{B_1}, \dots, \text{reach}_{B_k} \}$（所有到达正常函数 `return` / 隐式尾退出的基本块末尾 `curReach` 变量；对显式发散/永不返回函数豁免）；
     - **循环体入口可达变量** $\text{reach}_{\text{loop\_body}}$（每个写了用户 `invariant` 或后续带 `ensures` 的循环的 `bodyBlock` 入口可达变量）。
  2. 当某个 `@verify` 函数的全部 `VirGoal` 均返回 `unsat`（即表面上“全部证毕”）后，**复用当前尚未关闭的 `Z3IncrementalSession`** 追加 1 次（加每循环 1 次）轻量探针：
     ```smt2
     (push 1)
     (assert (or reach_ret_1 ... reach_ret_k))
     (check-sat)
     (pop 1)
     ```
  3. **判定语义**：
     - 若返回 `sat`：存在至少一组满足 `requires` 且无故障正常走完函数的合法输入，契约**非空洞** ✅；
     - 若返回 `unsat`：在当前 `requires` 与类型约束下**没有任何输入能正常返回**（要么 `requires` 自相矛盾，要么函数每条路径必触发故障/死循环）！此时所有 `fn_ensures` 均为空洞真，报告 **`W08xx_VACUOUS_VERIFICATION`**（或在 `--deny-vacuous` / CI 严格模式下升级为非零退出码）。

---

### 2.2 Stage 2（`v0.4` Phase 2 / V1 协同落地）：规约变异审计、零越界 UB 消检与信任锁文件

#### 组件 2A：面向 `.jni` 蓝图钉死度的规约变异审计（`jenny verify --spec-mutate`，见 `FVH-Q3`）

- **核心场景**：配合 Jenny `library/std` 的 `frozen_jni` 模式与高保障业务模块评审，回答一个定量问题——**“这份 `.jni` 蓝图里的 `ensures` 到底有没有把 `.jn` 的核心行为钉死？”**
- **两级漏斗执行流（避免对每个变异体盲跑重型 Z3）**：
  1. **受控单点变异算子（仅作用于 `.jn` 函数体，绝不变异 `.jni` 契约与 `const` 定义）**：
     - 算术/位运算同族替换（`+ ↔ -`、`* ↔ +`、`& ↔ | ↔ ^`、`<< ↔ >>`）；
     - 比较边界微调（`< ↔ <=`、`> ↔ >=`、`== ↔ !=`）；
     - 布尔短路替换（`&& ↔ ||`、删一元 `!`）；
     - 整数字面量偏移（`0 → 1`、`1 → 0`、`c → c ± 1`）；
     - 语句级删减（跳过单条非声明赋值语句或调换 `if` 的 `then`/`else` 分支）。
  2. **第一级毫秒短路（`jrt` 跑现有 `jenny_test`）**：若变异体静态编译失败（`stillborn`）或已被 `.jni` 中的 `jenny_test` 单测杀掉，可在 `--fast` 模式下快速分类，或在全量模式下仅统计**纯靠形式化契约**能否杀掉变异体。
  3. **第二级形式化击杀（`jenny verify`）**：在变异后的 Core AST 上对目标函数重跑 `fv/`：
     - 若 `jenny verify` 返回 `falsified`（`sat`）→ **Killed（已被 `.jni` 契约捕获）** ✅；
     - 若 `jenny verify` 依然返回 `verified`（`unsat`），且通过 SMT 等价查询 `∃ args. f_orig(args) != f_mut(args)` 确认并非等价重构变异（Equivalent Mutant）→ **Survived（存活变异体！）** ❌，精准输出行号、变异内容与一组使 `f_orig != f_mut` 但两者都满足 `ensures` 的区分输入 witness，指导开发者或 Agent 补强 `.jni` `ensures`。

#### 组件 2B：`f` / `f$verified_impl` 入口包装器分流——根治 `P41-Q13` `unproven` 档未验证调用方越界 UB（见 `FVH-Q4`）

- **针对 `P-41` 附录 A `PM6` 的架构补强**：
  - 在 `P-41 v2.1` §3.6 中，`--runtime-checks=unproven` 允许利用依赖入口 `requires`（凭证 `relies_on_entry_requires = true`）证毕的凭证删掉函数体内的下标边界检查。若包外或同包**未标 `@verify` 的调用方**在 Release 模式（默认关闭用户契约断言）下传入违背 `requires` 的实参，被删掉边界检查的 C99 代码会直接发生内存越界读写 UB。
- **双入口符号分流协议（零性能损失保内存安全）**：
  - 当构建开启 `--runtime-checks=unproven` 时，对持有有效离线证明凭证的函数 `f`：
    1. 若凭证 `relies_on_entry_requires == false`（不依赖任何 `requires` 与 `struct invariant` 入口假设即自身全证毕）：直接生成单一无检函数体 `f`，所有调用方直调均 100% 安全；
    2. 若凭证 `relies_on_entry_requires == true`：C99 后端发射一对符号：
       - **`__jn_vimpl_<f>`（内部已证无检体）**：函数体内凡凭证已证毕的算术溢出与切片/数组边界检查全部消除；
       - **`<f>`（公共安全入口包装器）**：即使在 Release 构建下，也**强制保留入口 `requires`（及 `pub fn` 的入口 `struct invariant`）的 $O(1)$ 运行期守卫**（违约立即走确定性 `CONTRACT_VIOLATION` 故障终止，绝不踏入 C99 越界 UB），校验通过后直接 `return __jn_vimpl_<f>(...)`（C 编译器对同 TU 调用自动内联）。
    3. **调用点静态路由**：
       - 调用方自身持有有效证明凭证（已静态证毕该调用点的 `callee_requires`）→ 直接发射对 `__jn_vimpl_<f>` 的调用（入口检查与体内循环检查**双双归零**）；
       - 调用方未标 `@verify`、凭证缺失、经函数指针 / `dyn Trait` 虚表调用或跨 `@export_c` FFI 暴露 → 路由至安全入口 `<f>`（循环外仅付 1 次轻量入口比较，循环内成千上万次迭代依然享受 100% 零边界检查！）。
  - 只有在用户显式选择极限档 `--runtime-checks=none` 时，才连 `<f>` 的入口守卫一并撤除。

#### 组件 2C：`--verify-elisions`“消检毒丸构建”门禁

- 在 Phase 2 实施消检后，为 C99 后端增加测试专用标志 `--verify-elisions`：
  - 对每一处因离线证明凭证而准备在 C99 中擦除的溢出/除零/移位/下标检查，**不生成常规用户故障分支，也不完全留空**，而是生成宏 `JN_ASSERT_ELIDED_CHECK(cond, goal_id)`；
  - 一旦运行期 `cond` 为假，立即向 `stderr` 打印 `[JENNY COMPILER SOUNDNESS BUG] Elided check failed: <goal_id>` 并以专用内部崩溃码中止；
  - 将 `--runtime-checks=unproven --verify-elisions` 接入 `E50`（`jrt` ↔ C99 黄金差分）与 `E46`（Fuzz 模糊测试）的已验证语料回测，确保 VIR `GoalId` 到 C99 AST 节点的消检映射零错位。

#### 组件 2D：存活检查代价归因（联动 `jenny query`）与 `Tapestry.lock` 可达信任表面快照

1. **对接 [`compiler_query_and_audit_design.md`](./compiler_query_and_audit_design.md)**：
   - 在 `jenny query --lens perf` 中，结合 `JrtProfiler`（`E45`）执行计数与离线证明凭证，按动态执行热度列出函数内**尚未被消除的运行期检查位点**及其原因分类（`unverified_fn` 未标 `@verify` / `solver_unknown` 非线性未决 / `falsified_without_requires` 缺入口约束）；
   - 在 `jenny query --lens safety` 与 `Tapestry.lock` 中，快照每个依赖包的**可达信任表面（Reachable Trust Surface）**：`@trusted` 条目与理由哈希、模块 `Unsafe` 效果与 `@unsafe_api` 声明、C FFI `extern("C")` 符号清单及 `--runtime-checks` 构建档位。依赖升级若扩大信任表面，`spindle` 显式打印 Diff 并阻断静默升级。

---

### 2.3 Stage 3（`v0.4` Phase 3 / V2 协同落地）：Lean 4 防伪证铁壁与 `@refines` 等价收敛加速器

#### 组件 3A：双 `.olean` 骨架环境比对审计——封死 AI 在 Lean 4 证明中的投机绕过（见 `FVH-Q5`）

在 `P-41` Phase 3 `fv/lean_emit.ts` 导出 Lean 4 证明义务供人类或 Coding Agent 补全策略时，升级 [`formal/tools/audit_axioms.lean`](../../../formal/tools/audit_axioms.lean) 与 [`tools/formal_check.ts`](../../../tools/formal_check.ts)，完整植入三道物理防线：

1. **前置命题常量锁定（Statement-Before-Proof Layout）**：
   - `lean_emit.ts` 生成的文件严格按四段顺序排放：
     `① 标准前导导入 → ② VIR 纯函数与 ADT 模型定义 → ③ 全部待证命题常量 def <Fn>_<Goal>.stmt : Prop := ... → ④ 分隔线之后才放置 theorem <Fn>_<Goal> : <Fn>_<Goal>.stmt := by unfold <Fn>_<Goal>.stmt; <用户/Agent 证明槽>`；
   - 任何填入第 ④ 段的证明文本在词法作用域上均处于 `.stmt` 之后，无法影响模型或命题定义。
2. **双 `.olean` 环境级对照（Skeleton vs. Real Environment Diff）**：
   - `formal_check.ts` 先对编译器直出的全 `sorry` 骨架编译出 `SKELETON.olean`，再对填入证明的文件编译出 `REAL.olean`；
   - 启动独立审计脚本（**仅 `import Lean`，绝不源码级 `import` 被审模型**，使证明区内的任何 `#elab` / `macro` / `notation` 均无法触及审计器），以 `importModules ... (trustLevel := 0)` 同时加载两个 `.olean`：
     - **禁夹带私货**：遍历 `REAL` 模块常量表，凡不在 `SKELETON` 中、且不属于目标定理合法局部辅助引理前缀的顶层声明（特别是任何 `.axiomInfo` 或 `.opaqueInfo`），一律判 `EXTRA_DECLARATION` 拒绝；
     - **禁偷换命题**：机械核对每个目标常量必为 `.thmInfo`，且其内核 `info.type` 逐比特恒等于 `mkConst (<Goal> ++ `stmt)`；
     - **严控公理白名单**：在内核环境中调用 `collectAxioms`，仅放行 `{propext, Classical.choice, Quot.sound}`（严禁 `sorryAx`、`Lean.trustCompiler`，彻底封死 `@[implemented_by]` + `native_decide` 伪证；对 `Lean.ofReduceBool` 按 `FVH-Q5` 单独分级管理）。

#### 组件 3B：`--cross-check-lean` 双翻译器交叉对账

- 在 Phase 3 `fv/lean_emit.ts` 就位后，新增内部回归门禁（并入 `E52` 或波次出口全量门禁）：选取 `compiler/tests/fv/` 中覆盖全部算符、短路、循环与 ADT 的标量/位向量黄金正反例，同时导出至 `smt_emit.ts`（Z3）与 `lean_emit.ts`（Lean `omega` / `bv_decide`）独立求解，强制断言两条完全独立编写的后端发射器对同一 `VirFn` 的判定结论 **0 分歧（0 `DISAGREE`）**，互为翻译器 Soundness 预言机。

#### 组件 3C：`@refines(P0)` 的 `jrt` 前置毫秒级差分短路与 `foldNat_sim` 循环模拟 Prelude

1. **两阶段执行策略（先证伪短路，后形式化证明）**：
   - 对标有 `@verify @refines(p0_fn)` 的函数 `fast_fn`，`jenny verify` 在构造双函数乘积 VIR 送入 Z3 之前，先调用内存级 `jrt` 在满足 `requires` 的**边界网格输入**（`0, 1, -1, MIN, MAX, 源码字面量±1` 及长度 `0..8` 的小切片组合）+ 256 组确定性伪随机种子输入上对比 `p0_fn` 与 `fast_fn` 的返回值、`mut` 实参终态及是否故障；
   - 一旦发现不一致，**10 ms 内直接输出精确反例并支持 `--emit-test` 落盘**，免去在错误优化版本上等待 Z3 超时。
2. **跨步长循环等价前导库（`JennyFvPrelude.lean`）**：
   - 针对 Agent 常见的“单步参考循环 $P_0 \to k$ 路分块展开 / 滚动窗口快路径 $P_k$”优化（Z3 难以跨不同迭代次数自动对齐循环不变量），在 `lean_emit.ts` 配套的标准 Prelude 中预置经过内核证明的通用循环折叠与步进模拟引理：
     - `foldRange_split`：将区间循环 `[0, n)` 按分块边界拆分为主块循环 `[0, m * k)` 与尾部余数循环 `[m * k, n)`（当快路径尾部直接回调 $P_0$ 时自动消去余数段）；
     - `foldRange_step_sim`：只需证明关系 $R(s_{\text{ref}}, s_{\text{fast}})$ 在入口成立，且快循环执行 1 步后的状态与参考循环连续执行 $k$ 步后的状态保持 $R$，即可一键导出全循环终态等价定理。

---

## 3. 落地触点与分期切片规划

| 拟定切片 / 阶段 | 核心交付内容 | 触及规范 / 真值源 | 主要代码触点 |
| :--- | :--- | :--- | :--- |
| **`FVM-3b` / `FVM-4` 顺带加固**<br>*(`v0.3` 当前车道 E，零新规范)* | • 修复 F1：`loop_cut.ts` `d0` 采样前移至 `condStmts` 之前<br>• 守住 F3：视图新符号偏移约束走 `assume` 路径链<br>• 补齐 `cs01`～`cs03` 与 `RB3` 至 `E52` | **零规范改动**（纯 `fv/` Soundness 修复与回归硬化） | `compiler/src/fv/loop_cut.ts`<br>`compiler/src/fv/vir_lower.ts`<br>`compiler/tests/fv/z3_soundness_tests.ts` |
| **`FVM-5`（建议新增 MVP 尾声小单，或作 Phase 2 首单）** | • 落地组件 1B：规约表达式短路良定义性目标（闭环 F2）<br>• 落地组件 1D：Z3 增量栈函数/循环空洞检测（`W08xx_VACUOUS_VERIFICATION` + `--deny-vacuous`） | `R15` 新增 1 条 `W08xx` 空洞警告码与 1 条规约良定义性失败码（`diag-sync`） | `compiler/src/fv/{vir_lower,loop_cut,vcgen,solver_proc,index}.ts` |
| **`FV-V1-Audit & SafeElide`**<br>*(`v0.4` Phase 2，随 `P41-Q9/Q13` 推进)* | • `jenny verify --spec-mutate` 规约钉死度变异工具<br>• `unproven` 档 `f` / `__jn_vimpl_f` 入口包装器分流<br>• `--verify-elisions` 毒丸构建接入 `E50`/`E46`<br>• `jenny query` 存活检查归因与 `Tapestry.lock` 信任表面 | 随 `P-41` Phase 2 规范切流同批写入 `R04`/`R05` 构建档位细则 | `compiler/src/fv/mutate.ts`<br>`compiler/src/backend/{lower,c99}/`<br>`compiler/src/query/` |
| **`FV-V2-LeanAudit & Refines`**<br>*(`v0.4` Phase 3，随 `@refines` 推进)* | • 双 `.olean` 骨架环境防伪证审计<br>• `--cross-check-lean` 双翻译器对账门禁<br>• `@refines` `jrt` 前置差分短路 + `foldRange_step_sim` Prelude | 零额外语言表面改动（属 `P-41` Phase 3 工程实现细则） | `compiler/src/fv/{lean_emit,refines_diff}.ts`<br>`formal/tools/audit_axioms.lean`<br>`tools/formal_check.ts` |

---

## 4. 集中待裁定项（`FVH-Q1`～`FVH-Q6`）

> 除 **组件 1A（F1 死循环停机采样 bug 修复）** 与 **组件 1C（F3 视图路径守卫 + `E52` 探针补充）** 属于 [`formal_verifier_mvp_design.md`](./formal_verifier_mvp_design.md) 已拍板语义下的纯实现缺陷修复、可直接并入 `FVM-3b`/`FVM-4` 执行外，其余涉及语义边界或新命令开关的 6 项集中呈请裁定：

| 编号 | 裁定议题 | 选项与权衡 | 推荐建议 |
| :-: | :--- | :--- | :--- |
| **`FVH-Q1`** | **可执行契约子句（`requires`/`ensures`/`invariant`/`decreases`）的良定义性检查口径（闭环 F2）** | • **A（推荐）**：对有界机器类型上的算术/除零/移位/下标强制生成带短路保护的良定义性目标（`spec_well_formed`），保证 `Int` 档、`BitVec` 档与 `jrt` Debug 断言语义 100% 一致；Phase 2 需要无界不溢出算术时显式转 `int` 规约类型。<br>• **B**：仅对除零、移位超宽和切片下标生成良定义性目标；加减乘在 `BitVec` 档也强制提升至 130 位 `mathOnly` 无界整数（允许 `ensures x + 1 > x` 在 `fv` 通过，但接受 `jrt` Debug 下传 `i64.MAX` 会抛溢出故障的差异）。 | **推荐 A**（消除静态证明与 Debug 运行期断言之间的任何语义裂缝；若用户倾向数学直觉书写 `x + 1`，选 B 亦可消除 `Int`/`BitVec` 双档分裂）。 |
| **`FVH-Q2`** | **契约空洞检测（Vacuity Check）的默认行为** | • **A（推荐）**：在函数全部目标证毕后默认顺带执行 1 次增量 `reach_return` 可满足性查询；若不可达，默认打印 `W08xx` 警告（退出码仍为 `0`），提供 `--deny-vacuous`（在标准库 `std` 验证门禁中默认开启）升级为退出码 `1`。<br>• **B**：仅在显式传入 `--check-vacuity` 时才执行查询。 | **推荐 A**（单次增量 `push/pop` 仅数毫秒，默认报警能第一时间拦住 AI 写出的矛盾 `requires`）。 |
| **`FVH-Q3`** | **规约变异审计（`--spec-mutate`）的排期与定位** | • **A（推荐）**：排入 Phase 2（V1），作为 `jenny verify --spec-mutate` 可选审计子模式，优先用于 `library/std` 核心算法模块的 `.jni` 蓝图强度验收，不阻塞日常业务快速验证。<br>• **B**：提前到 `v0.3` 标准库建设期独立开小工具单落地。 | **推荐 A**（待 Phase 2 `forall` 量词到位后再测 `std` 完整功能契约钉死度价值最高）。 |
| **`FVH-Q4`** | **`P41-Q13` `--runtime-checks=unproven` 下的边界安全包装器策略** | • **A（推荐）**：在 `unproven` 档下，对 `relies_on_entry_requires == true` 的函数默认采用 **`<f>`（保 $O(1)$ 入口 `requires` 检查）+ `__jn_vimpl_<f>`（已证调用点直调全无检）** 双入口分流，彻底杜绝未验证调用方违约导致 C99 越界 UB；将连入口都不检的裸奔模式严格留给 `--runtime-checks=none`。<br>• **B**：`unproven` 档也不生成入口包装器，跨边界越界 UB 由调用方自负。 | **推荐 A**（以未验证边界处仅 1 次 $O(1)$ 判断的极小代价，换取 `unproven` 档在全程序范围的内存安全零 UB 强保证）。 |
| **`FVH-Q5`** | **Phase 3 Lean 4 导出审计对 `bv_decide`（`Lean.ofReduceBool` 公理）的准入策略** | • **A（推荐，对齐仓库现行 [`formal_pipeline_integration_design.md`](./formal_pipeline_integration_design.md) §2.2 硬红线）**：`formal_check.ts` 正式门禁仅允许 `{propext, Classical.choice, Quot.sound}` 三大标准公理，禁止 `Lean.ofReduceBool` / `native_decide` 进入正式离线消检凭证；但允许在内部 `--cross-check-lean` 双翻译器对账测试中使用 `bv_decide` 做快速自动化交叉预言机。<br>• **B**：允许用户证明使用 `bv_decide`，但在报告与凭证中降级标注为 `proven-native` 且禁止用于消检。 | **推荐 A**（与 Jenny `formal/` 既有零 `Lean.ofReduceBool` 纪律完全一致，职责最干净）。 |
| **`FVH-Q6`** | **增量加固项的切片编排方式** | • **A（推荐）**：将零规范变更的 **F1 修复 + F3 守卫 + `cs01..cs03` 探针**直接并入即将起草的 `FVM-3b` / `FVM-4` 交接单；将需登记 `W08xx` 的 **F2 规约良定义性 + 空洞检测**作为 Phase 1 收官后的可选增强小单 `FVM-5`（或并入 Phase 2 首单），其余归入 `v0.4` Phase 2/3 路线图。<br>• **B**：全部推迟到 `v0.4` Phase 2 统一实施。 | **推荐 A**（F1 是已定位到行号的停机性 Soundness 漏洞，趁 `FVM-3b`/`FVM-4` 在手顺手根治最稳妥）。 |


---

## 附录 A：独立红队评审（claude-acceptance，2026-12-14）

> **评审方**：`claude-acceptance`（非作者）。**评审对象**：本文 `v1` 初稿正文（§1～§4），正文一字未改。**基线**：`develop @ 5986b05e1`（含 `FVM-3a` 合入点 `ae7590af0`），Z3 5.4.1，Lean `v4.35.0`。
> **证据边界**：标【实测】的结论有探针与命令可复现（[探针目录](../../tests/2026-12-14_fv_hardening_review_probes/README.md)）；标【导出副本实测】的在 `git archive` 导出副本上打实验补丁后运行，未改动仓库编译器；标【推导】的只做了源码或文本对照，没有运行。

### A.0 结论

**需修订后再拍板。** Blocker 2 / Major 7 / Minor 8。

- **正文对现行源码的引用全部属实。** §1.1、§1.2 引用的行号（`loop_cut.ts` L273/L284/L309/L383、`vir_lower.ts` L713/L745/L859/L897/L1610–L1611、`vcgen.ts` L317）逐行核对无误。F1、F2 的基线行为全部复现。
- **F2 的定性偏轻，排期错误（Blocker FB1）。** 它不只是“契约与 `jrt` 语义不一致”。被调方契约会按调用方的编码档重新降级，所以现行 `develop` 上可以用 TCB = 0 证出 `ensures false`。这是验证器自身的不健全，不能放进“可选增强 `FVM-5`”。
- **F1 修法（组件 1A）正确且完备。** 在导出副本上实现后，§1.1 反例、短路条件、字典序三种死循环全部被拒，正常循环无退化，现行 `fv` 套件 13/13 + 45/45 通过。建议顺带删除收尾块的冗余非负检查（Minor Fm2）。
- **组件 3A 的防伪证三道防线有直通漏洞（Blocker FB2）。** 设计没有核对骨架里已有常量（模型定义与 `.stmt` 命题）的值是否被改。

### A.1 实测汇总

在 `compiler/` 下运行 `node src/jenny.ts verify <probe> --json`；运行期对照用 `node src/jenny.ts run <probe> --fn main`。完整命令见[探针 README](../../tests/2026-12-14_fv_hardening_review_probes/README.md)。

| 探针 | 内容 | 现行 `develop` 实测结果 | 说明 |
| :--- | :--- | :--- | :--- |
| [`p01`](../../tests/2026-12-14_fv_hardening_review_probes/p01_f1_spin_forever.jn) | §1.1 `spin_forever` 原样 | `verified`，退出码 0 | F1 复现 |
| [`run/p01r`](../../tests/2026-12-14_fv_hardening_review_probes/run/p01r_f1_spin_forever_run.jn) | 同一循环在 `jrt` 下运行 | 不设上限时报 `timeout 超出计步预算 1000000`；设 1000 次上限后只能从上限分支返回 | 确认是死循环 |
| [`p10`](../../tests/2026-12-14_fv_hardening_review_probes/p10_f1_short_circuit_nonterm.jn) | `while flag && bump(mut x) decreases x` | `verified` | F1 短路变体同样漏判 |
| [`p11`](../../tests/2026-12-14_fv_hardening_review_probes/p11_f1_lex_nonterm.jn) | `decreases k, x` 字典序 | `verified` | F1 字典序变体同样漏判 |
| [`p12`](../../tests/2026-12-14_fv_hardening_review_probes/p12_latch_nonneg_overshoot.jn) | 步长 2 越过上界的合法终止循环 | `decreases_nonneg` 证伪（`n = 1`） | 收尾块非负检查误报（既有问题） |
| [`p02`](../../tests/2026-12-14_fv_hardening_review_probes/p02_f2_spec_div_zero.jn) / [`run/p02r`](../../tests/2026-12-14_fv_hardening_review_probes/run/p02r_f2_spec_div_zero_run.jn) | `ensures x / 0 == x / 0` | `verify` 证毕；`jrt` 报 `DIVIDE_BY_ZERO`（ensures 行），C99 `--release` 同样报 `DIVIDE_BY_ZERO` | F2 复现 |
| [`p03`](../../tests/2026-12-14_fv_hardening_review_probes/p03_f2_mode_flip.jn) | 同一 `ensures x + 1 > x`，函数体有无 `&` | Int 档 `verified`；BitVec 档 `falsified`（`x = i64.MAX`） | F2 双档翻转复现 |
| [`p04`](../../tests/2026-12-14_fv_hardening_review_probes/p04_f2_cross_mode_bv_to_int.jn) | BitVec 档被调方证 `ensures x + 1 < 0`（回绕），Int 档调用方 `assume` 后 | **调用方 `ensures false` 证毕，TCB = 0** | **FB1：跨档证出假命题** |
| [`p05`](../../tests/2026-12-14_fv_hardening_review_probes/p05_f2_cross_mode_int_to_bv.jn) / [`run/p05r`](../../tests/2026-12-14_fv_hardening_review_probes/run/p05r_f2_cross_mode_int_to_bv_run.jn) | Int 档引理 `ensures x + 1 > x`，BitVec 档 `panic_free` 调用方随后写 `x + 1` | 调用方 `arith_overflow` 证毕；`jrt` 与 C99 `--release` 在 `MAX` 处都报 `INTEGER_OVERFLOW`（目前在引理 ensures 求值处先崩） | FB1：契约断言一旦按 `P41-Q8` 在 Release 关闭，溢出就落到调用方 |
| [`p07`](../../tests/2026-12-14_fv_hardening_review_probes/p07_f2_cross_mode_requires.jn) | BitVec 档被调方 `requires x + 1 > x`，Int 档调用方传 `MAX` | 两侧都 `verified` | FB1 的 `requires` 方向 |
| [`run/p06`](../../tests/2026-12-14_fv_hardening_review_probes/run/p06_loop_inv_erased_run.jn) | 循环 `invariant i / z == i / z`（`z = 0`） | `jrt` 通过，没有故障 | 循环 `invariant` 在运行期被擦除（FM1） |
| [`p13`](../../tests/2026-12-14_fv_hardening_review_probes/p13_f4_contradictory_requires.jn) | `requires x > 0 && x < 0` + 互斥 `ensures` | `verified` | F4 复现 |
| [`p14`](../../tests/2026-12-14_fv_hardening_review_probes/p14_f4_diverging_contracts.jn) | `contracts` 档死循环函数 `ensures false` | `verified`（部分正确性下本来就合法） | 空洞检测须豁免的情形（FM2） |
| [`p08`](../../tests/2026-12-14_fv_hardening_review_probes/p08_f1_for_continue_ok.jn) / [`p09`](../../tests/2026-12-14_fv_hardening_review_probes/p09_f1_short_circuit_ok.jn) | `for` + `continue`；短路条件内 `mut` 调用的正常终止循环 | 均 `verified` | 1A 回归正例 |

**组件 1A【导出副本实测】：** 补丁见 [`exp_1a_loop_cut.patch`](../../tests/2026-12-14_fv_hardening_review_probes/exp_1a_loop_cut.patch)（纯 1A）与 [`exp_1a_drop_latch_nonneg_loop_cut.patch`](../../tests/2026-12-14_fv_hardening_review_probes/exp_1a_drop_latch_nonneg_loop_cut.patch)（1A 加删除收尾块非负检查）。

| 探针 | 纯 1A | 1A + 删收尾非负 |
| :--- | :--- | :--- |
| `p01` / `p10` / `p11` | 全部 `decreases_strict` 证伪 ✅ | 全部 `decreases_strict` 证伪 ✅ |
| `p08` / `p09` | `verified` ✅ | `verified` ✅ |
| `p12` | 仍误报 `decreases_nonneg` | `verified` ✅ |
| `node tests/fv/run_tests.ts` | 单元 13/13，Z3 45/45 | 单元 13/13，Z3 45/45 |

基线 `develop` 同一套件也是 13/13 + 45/45。现行套件没有任何用例能杀死“撤回 1A”，所以 `cs03` 必须补进去。

### A.2 Blocker

#### FB1　F2 实际是验证器内部不健全：契约按调用方编码档重新降级，可证出 `ensures false`（§1.2、§2.1 组件 1B、§3、`FVH-Q1`、`FVH-Q6`）【实测】

- **机理：** [`vir_call.ts`](../../../compiler/src/fv/vir_call.ts) L599 写明被调方 `requires`/`ensures`“按调用方当前编码实时从 Core AST 降级”（`MVP-Q2`）。规约表达式里的 `+`/`-`/`*` 在 Int 档是无界整数，在 BitVec 档是位宽回绕。所以被调方在自己的档位里证毕的契约，到了另一个档位的调用方那里可能是另一个命题：
  - `p04`：被调方在 BitVec 档证 `requires x == MAX ensures x + 1 < 0`（回绕后为真）。Int 档调用方 `assume` 它，得到 `MAX + 1 < 0`，即 `false`，于是 `ensures false` 证毕，TCB 为 0。
  - `p05`：反方向。Int 档引理证 `ensures x + 1 > x`，BitVec 档调用方 `assume` 它，得到 `x != MAX`，于是自己的 `x + 1` 溢出目标被误证。
  - `p07`：`requires` 方向同理。
  - 现行套件的“`FVM-3a` 正例 4：BitVec 调用方重译 Int 被调方契约”只锁了能证毕，没有锁健全性。
- **与正文的偏差：** §1.2 把 F2 写成“与 `jrt` 语义不一致”“结论随函数体是否用 `&` 翻转”，没有指出跨函数会证出假命题。§3 与 `FVH-Q6` 因此把 F2 归入“Phase 1 收官后的可选增强 `FVM-5`（或并入 Phase 2 首单）”。这个缺陷已经在合入的 `FVM-3a` 代码里，Phase 2 的 `unproven` 档还会据此删检查，不能可选。
- **要求：**
  1. 先按铁律 1 登记台账（编译器台账 `Dxxx`，标“健全性缺陷 / 现行 `develop` 已复现”），再决定排期。
  2. 不论 `FVH-Q1` 选 A 还是 B，修法都要做到：**凡跨函数边界被 `assume` 的子句（`requires`、`ensures`、`struct invariant`），语义必须与编码档无关。** 选 A 时靠良定义性目标把值域钉在机器范围内；选 B 时靠两档统一 `mathOnly` 提升。见 A.5 `FVH-Q1` 意见。
  3. 被调方的 `ensures` 未经证明（`@trusted`、未纳入验证、仅 `panic_free`）时，调用方要 `assume(wf(E) ∧ E)`，不能只 `assume(E)`。这样被假设的内容按 `jrt` 语义解释（契约求值故障即不返回），与编码档无关。
  4. `p04`、`p05`、`p07` 作为“跨档契约”负例锁并入 `E52`（与 `cs01`～`cs04` 同组）。
  5. 排期：至少把“跨档一致”这一最小修复并入 `FVM-3b` 或 `FVM-4`（Phase 1 必做）。空洞检测可以继续留在可选 `FVM-5`。

#### FB2　组件 3A 没有锁定骨架已有常量的值，改写 `.stmt` 定义即可绕过三道防线（§2.3 组件 3A、`FVH-Q5`）【推导】

- 三道防线是：① `REAL` 中不在 `SKELETON` 的声明判 `EXTRA_DECLARATION`；② 目标常量是 `.thmInfo` 且类型等于 `` mkConst (<Goal> ++ `stmt) ``；③ `collectAxioms` 白名单。
- **攻击：** Agent 直接把文件第 ③ 段的 `def F_G.stmt : Prop := <真实命题>` 改成 `:= True`，第 ④ 段写 `trivial`。常量名不变，① 不报；定理类型仍是 `F_G.stmt` 这个常量，② 通过；没有新增公理，③ 通过。同理可以改第 ② 段的模型定义（如把被建模函数改成常量）。
- 正文“证明文本在词法作用域上处于 `.stmt` 之后，无法影响模型或命题定义”只在第 ①～③ 段不可编辑时成立，但设计没有任何机制保证这一点。
- **要求：** 对 `SKELETON` 的每个常量，在 `REAL` 中逐一比对 `ConstantInfo` 的种类、`levelParams`、`type` 与 `value`（`Expr` 结构相等），任何不同即判 `MODIFIED_DECLARATION`。也可以再加一道第 ①～③ 段的文本哈希锁，但哈希锁不能代替环境比对。

### A.3 Major

#### FM1　组件 1B 前提有误：循环 `invariant` / `decreases` 在运行期被擦除，不是“可执行断言”（§2.1 组件 1B 第 1、2 条）【实测 + 规范对照】

- 正文说契约子句（含循环 `invariant`、`decreases`）“又是 `R05 §2.2` 在 Debug / `jrt` 下真实运行的可执行断言”。实际上 [`R05 §2.2`](../specs/reference/05_modules_blueprints_and_stdlib_surface.md#22-契约语法jenny_decl-内与两阶段验证) 第 87 行写明“循环 `invariant` / `decreases` 与函数 `decreases` 均完全透明擦除、不改变运行期语义”，`P-41` §2、§8 第 1 条也一样。`run/p06` 实测：循环 `invariant` 中除以零，`jrt` 正常通过。
- **后果：** 这两类子句的良定义性没有运行期对照物，也不跨函数，本身不影响健全性。在 SMT 全函数语义下，归纳论证对除零项的任一解释都成立。它们需要的是“两档结论一致”，不需要“与 `jrt` 一致”。
- **对交接单 §2.1 第 1、2 点的答复：**
  - **“仅在 Base 检查一次”不够。** Base 入口状态只是 Havoc 状态空间的子集，覆盖不了归纳步和收尾块对 `invariant` 的求值。如果要做循环 `invariant` 的良定义性检查，应放在 **Havoc 点按声明顺序**做：`assume(I1..I_{k-1})` 之后检查 `wf(I_k)`，再 `assume(I_k)`。这一处覆盖 Base（Base 状态满足前序不变式）、全部归纳迭代和收尾块（收尾块求值的就是下一轮的头部状态），不必在三处分别检查。
  - **`decreases` 不能在循环头无条件检查良定义性。** 1A 把 `d0` 前移到 `condStmts` 之前后，如果在同一位置发射 `wf(dec)`，退出路径会误报（例如 `decreases 100 / (n - i)` 在 `i == n` 退出时）。应在循环头把 `wf(dec)` 存成布尔快照，只在进入 `bodyBlock` 时断言，与 `decreases_nonneg` 同样门控。
- **要求：** 改写 1B 第 1、2 条，把子句分成两类：“运行期求值且跨边界”（`requires`、`ensures`、`struct invariant`）与“擦除且局部”（循环 `invariant`、循环/函数 `decreases`）。分别给口径（见 A.5 `FVH-Q1`）。`P41-Q8` 拍板文“Debug 下可执行 `requires`/`ensures`/`invariant` 始终保留运行期断言”中的 `invariant` 宜在 `P-41` 定稿时注明是 `struct invariant`，免得与 `R05` 第 87 行误读成冲突。

#### FM2　组件 1D 空洞检测的判定语义写过头，锚点与豁免规则不全（§2.1 组件 1D、`FVH-Q2`）【推导 + `p13`/`p14` 实测基线】

1. **“`sat` ⇒ 存在合法输入正常返回”不成立。** 循环被 Havoc 剪切后是过近似，`reach_ret` 在剪切程序里可满足，不代表原程序可达。反过来，在全部目标证毕的前提下，`unsat` ⇒ 原程序真空洞是健全的。所以这个检测只会漏报，不会误报“不可达”，正文应照此改写。
2. **锚点：** 现行 [`loop_cut.ts`](../../../compiler/src/fv/loop_cut.ts) 中函数 `return`、循环收尾块、循环外的 `break`/`continue` 都降为 `halt`。实现时必须给“函数正常返回”的 `halt` 单独打标，否则会把收尾块的 `halt` 计入 `reach_ret`，可达性永远为真。`inline_scope` 内的 `return` 是 `goto`，不算锚点。
3. **豁免与分流：** `p14` 说明发散函数（`never` 返回类型、服务循环）在部分正确性下证出 `ensures false` 是合法的。建议：
   - 只对至少有一个 `fn_ensures` 或 `pub fn` 出口 `struct_invariant` 目标的函数做检查；
   - 拆成两次查询：先查入口处 `requires` 是否可满足（报“`requires` 互斥”），再查 `reach_ret`（报“没有正常返回路径：恒发散或恒故障”）。两者的修复方向不同，不应合成一个 `VACUOUS`；
   - 返回类型为 `never` 的函数跳过 `reach_ret` 查询；
   - 不可达是由 `@trusted` 或 `unverified_ensures` 的 `assume` 造成的，报告里要归因到对应 TCB 条目。
4. **`reach_loop_body`：** 剪切后，循环体可达等价于“循环入口可达，且 `I ∧ cond` 可满足”，所以 `unsat` 的意思是“不变式蕴含 `!cond`”，这正是值得报的写错情形。建议只对带用户 `invariant` 的循环检查；区间上下界是编译期常量（含 `@spin` 特化后 `0..0`）的循环跳过；`requires s.len() == 0` 这类合法零迭代情形只报提示，不进 `--deny-vacuous` 的失败集。
5. 目标中有 `unknown`/`timeout` 时不做检查（正文已写）。检查查询本身返回 `unknown` 时，报告里要记“未判定”，不能静默按非空洞处理。

#### FM3　诊断归属：交接单的前提与 `P41-Q6` / `MVP-Q5` 拍板不符，现行实现与拍板之间已有漂移（§3、交接单 §2.1 第 4 点）【规范对照】

- 交接单说“`R15` 的 `E08xx`/`W08xx` 仅登记 `jenny check` 前端静态检查发出的诊断”。但 `P41-Q6` 拍板写的是“**全部** FV 诊断统一划入 `E08xx`，`W08xx` 仅用于提示类”；`MVP-Q5` 写的是“全部 FV 诊断统一归入 `E08xx`/`W08xx`”；`R15 §1` 码族表第 22 行写的是“规约纯度、可证子集、**目标证伪与求解器诊断**”。
- 现行 [`fv/types.ts`](../../../compiler/src/fv/types.ts) 的 `FvErrorCode` 注释写“不修改诊断规范参考卷 15 编译器诊断表”，`R15` 里只登记了 `E0801`。拍板与实现之间已经不一致，这不是本设计造成的，但本设计要新增码，必须先定口径。
- **建议：** 新增待裁定项 `FVH-Q7`（见 A.5），先定 FV 报告层码与 `R15` 的关系。在此之前：
  - 规约良定义性失败不另立“失败码”，作为新 `GoalKind`（如 `spec_wf`）走现有 `falsified` 通道，反例和标签与其他目标一致；
  - 空洞属于函数级提示，按 `P41-Q6` 应入 `W08xx`；若 `FVH-Q7` 定为“报告层不入 `R15`”，就改为报告层警告字段。

#### FM4　组件 2B 双入口分流缺 TCB 前提，`O(1)` 说法不成立（§2.2 组件 2B、`FVH-Q4`）【推导】

1. **TCB 逃逸：** 调用方证出 `callee_requires` 时依赖了 `@trusted` 或 `unverified_ensures`，如果仍直调 `__jn_vimpl_<f>`，被信任的假设一旦为假，就会把越界输入送进已删边界检查的 C99 函数体，内存安全退化成“信任 `@trusted` 理由”。
   - TCB 是按函数记账的，没有逐目标依赖。建议的保守规则：**只有调用方凭证的 TCB 为空时，才允许直调 `__jn_vimpl_<f>`，否则一律走 `<f>` 包装器**；
   - 在 `P41-Q9` 凭证字段 `trusted_tcb_manifest` 上写明这条判据。
2. **入口传递性：** `g` 自身依赖 `requires` 时，`g` 内对 `f` 的直调只在 `__jn_vimpl_<g>` 函数体里成立（因为只有它保证 `R_g` 已检）。包装器 `<g>` 的函数体只能是“检查 + 调 `__jn_vimpl_<g>`”。这条要写进正文。
3. **自递归：** `__jn_vimpl_<f>` 内的自递归调用可以直调 `__jn_vimpl_<f>`。`vir_call.ts` 对自调用也发射 `callee_requires` 目标，凭证有效即已证。
4. **跨包：** `__jn_vimpl_<f>` 符号只在被调方凭证有效时导出到 C 头文件。下游调用方的直调资格以签名元组里的 `callee_contract_hashes` 与被调方凭证一致为准；不一致时链接到包装器。这需要与 `P41-Q9` 写在一起。`P41-Q13` 的域内存安全独立档位不受影响（包装器只管 `requires`）。
5. **`O(1)` 不成立：** Phase 2 的 `requires` 可以调 `spec fn` 或带量词，入口守卫的代价可能是 `O(n)`，正文应删掉 `O(1)` 或改为“目标值（待实测）”。另外，`--runtime-checks=unproven` 下未验证调用方违约时，故障码从内建 `INDEX_OUT_OF_BOUNDS` 变成 `CONTRACT_VIOLATION`，要写进档位说明。
6. 包装器在 Release 下照样求值 `requires`，所以 `requires` 的良定义性要在 `FVH-Q1` 中按 A 口径保证，否则包装器自己会故障。

#### FM5　组件 2A 的 SMT 等价过滤对含循环、`mut` 写回、非线性的函数不可行（§2.2 组件 2A 第 3 条、`FVH-Q3`）【推导】

- 交接单的判断成立：剪切后循环被 `invariant` 截断，不存在原函数输入到输出的精确 SMT 表达式，`∃ args. f_orig(args) != f_mut(args)` 只能对无循环、无递归的函数写出。
- **建议改写：**
  1. 杀死原因分开记：“被 `ensures` 杀死”与“被隐式安全目标（溢出、越界）杀死”。后者不说明 `.jni` 契约强度。
  2. “存活”的判据改为 `jrt` 差分见证：用 Z3 对 `requires` 求模型并加阻塞子句枚举输入，再加边界网格，在原函数与变异体上运行，找到“两者输出不同且都满足 `ensures`”的输入（`jrt` 本来就会在运行期求值 `ensures`），即判“存活（有见证）”；
  3. 找不到见证的判“未分类（可能等价）”，不判存活；
  4. 只对无循环、无递归、无 `mut` 写回的函数，把两份函数体内联进同一个 VIR 做 SMT 等价查询。

#### FM6　组件 3A 缺内核重放；`native_decide` 在 Lean 4.35 下的公理名与 `FVH-Q5` 的分级前提不符（§2.3 组件 3A、`FVH-Q5`）【推导 + 仓库既有记录】

1. **内核重放：** `importModules` 载入 `.olean` 时不会把声明重新交给内核检查（这是推导，依据 Lean 4 工具链的公开行为，未在本机实测）。证明区里的元编程可以借 `unsafe` 环境操作写入未经内核检查的常量。三道防线都只检查环境内容，不检查“这些内容是否经过内核”。本机工具链 `v4.35.0` 自带 `leanchecker`（`~/.elan/bin/leanchecker`），建议把“用 `leanchecker` 重放 `REAL` 模块”列为第四道防线。
2. **辅助引理（交接单 §2.3 第 1 点）：** `collectAxioms` 按依赖传递闭包收集公理，经辅助引理夹带的自定义 `axiom` 会被白名单拦下。`unsafe def` 不能被定理引用（内核拒绝）。`@[implemented_by]`、`@[extern]`、`partial def` 只影响编译器，对内核逻辑是不透明常量，只有经 `native_decide` 一类原生求值才会被利用，而那会留下非白名单公理。所以额外检查 `isUnsafe`/`implementedBy` 对健全性不是必需的，可以作为卫生检查保留。真正的缺口是 FB2 和上面的内核重放。
3. **宇宙多态：** 类型比对应写成 `info.type == .const stmtName (info.levelParams.map .param)`，并要求 `levelParams` 与 `.stmt` 的一致。直接与 `mkConst name`（空宇宙参数表）比，对宇宙多态目标会误拒。
4. **公理名：** [`formal_pipeline_integration_design.md`](./formal_pipeline_integration_design.md) 第 503 行记录了 `A2` 的实测：Lean 4.35 下 `native_decide` 产生的是 `<decl>._native.native_decide.ax_*` 辅助公理，不是 `Lean.ofReduceBool`，所以 `X4` 改用白名单。`FVH-Q5` 选项 B“标注 `proven-native`”要识别这类按声明命名的公理，正文须以实际公理名重写；选项 A 的白名单天然覆盖。
5. **`attribute [instance]` / `local instance`：** 证明区在 `.stmt` 之后才展开，不会回头影响已经展开的 `.stmt`，交接单这一问的安全边界成立。前提是 FB2 已经锁住 `.stmt` 本身。

#### FM7　组件 2D 与 `compiler_query_and_audit_design.md` 职责重叠；`Tapestry.lock` 是规范里不存在的新产物（§2.2 组件 2D）【文本对照】

- [`compiler_query_and_audit_design.md`](./compiler_query_and_audit_design.md) 已把 `perf` 镜定义为“守卫/边界消检成绩单与阻塞根因”（逐位点 `SiteReport`，第 48、114 行），把 `safety` 镜定义为“TCB 用户担保区”，并有 `Q4` `--deny-new-tcb`（第 306 行）。组件 2D 应改写为“在 `SiteReport` 的阻塞原因枚举里增加 FV 原因（`unverified_fn` / `solver_unknown` / `falsified_without_requires`）”和“在 `safety` 镜里增加凭证与 TCB 字段”，不另起一套。
- `Tapestry.lock` 在 `docs/design/specs/` 与其他工具设计中都没有定义（全仓只在本文出现）。锁文件的格式、写入时机和 `spindle` 阻断语义属于包管理规范，应另立提案，不能作为本文的子条目落地。

### A.4 Minor

- **Fm1　示例不能编译【实测】：** §1.2 第 2 条的 `val _m = x & 1` 在现行 `check` 下报 `E0311_DECL_TYPE_NOT_VISIBLE`，要写成 `val _m: i64 = x & 1`。`cs01` 的 `val y = if x / 0 == 1 { 5 } else { 5 }` 也要先过 `check`。
- **Fm2　收尾块非负检查冗余且误报【导出副本实测】：** 1A 落地后，循环体入口的 `0 <= d0` 已经覆盖了每次进入循环体的头部值，收尾块的 `0 <= D_next` 不再是健全性所需，而且会对“越过上界后退出”的合法循环误报（`p12`）。字典序情形下，各分量在进入循环体时非负、严格字典序递减，仍是良基的。建议 1A 第 4 条改为“删除收尾块非负检查，保留 `lex_lt`”。导出副本上该变体 13/13 + 45/45 通过，`p12` 转为证毕。
- **Fm3　`cs03` 覆盖不全：** 负例锁组除 `cs03`（原样）外，应加短路条件（`p10`）和字典序（`p11`）两个变体，正例加 `p08`、`p09`。现行套件对撤回 1A 无感（A.1）。`FVM-3b` 交接单第 118 行的第 ⑥ 刀撤回变异要用这些用例来杀。
- **Fm4　未实测数字（铁律 7）：** “仅数毫秒”“10 ms 内”“约 20 行”“现有 104 条留出探针零退化”“`O(1)`”都没有实测，应标“目标值（待实测）”。现行 `compiler/tests/fv/` 实测是单元 13 项 + Z3 45 项；104 是 `FVM-2` 验收时的探针数，不是现行套件规模。
- **Fm5　组件 2C 的二次求值问题：** 现行 C99 后端的溢出检查是辅助函数（[`emit_expr.ts`](../../../compiler/src/backend/c99/emit_expr.ts) 第 854 行 `__jn_add_*`），操作数作为实参只求值一次。毒丸检查应做成同签名的变体辅助函数（如 `__jn_add_elided_*`），作用于同一批已求值的操作数，**不能**做成在源表达式上展开的宏，否则 `a[bump(mut i)]` 会二次求值。正文要写明这条约束，并定义 `goal_id` 到 C 位点的一对多映射（单态化、内联会让一个 VIR 目标对应多个 C 位点）。
- **Fm6　F3 边界与隐式不变式【源码审计】：** 逐行审计现行 [`vcgen.ts`](../../../compiler/src/fv/vcgen.ts) 与 [`smt_emit.ts`](../../../compiler/src/fv/smt_emit.ts)，顶层公理只有五类：可达布尔定义式、`curReach` 守卫的赋值、phi 蕴含、边条件定义、入参与 havoc 变量的纯类型值域（含 `char` 与嵌套 ADT 字段）。`fv/` 其他文件不直接产生顶层断言。`FVM-2`/`FVM-3a` 没有其他路径约束泄漏。但 `cutLoop` 的 `implicitInvariants` 在 Havoc 后作为 `assume` 注入（受 `curReach` 守卫），在 Base 和收尾块**都不检查**，只靠“按构造成立”（`for` 区间）。`FVM-3b` 交接单第 52 行把视图描述符的区间不变式也放进这一通道。建议 1C 增加一条：任何隐式不变式要么是纯类型事实，要么在 Base 与收尾块作为非用户目标断言一次（纵深防御，代价很小）。
- **Fm7　组件 3C 的现实限制：** 泛型 `<T>` 要先具象化成具体类型才能跑 `jrt`；带 `requires` 的输入改用 Z3 模型枚举生成，不要拒绝采样。`foldRange_step_sim` 不覆盖提前退出：需要带早退状态的折叠（`Option` / `Except` / `ForInStep`），并处理在 `k` 步块中途 `break` 的对齐。多变量循环用元组状态，切片就地修改用 `Array` 状态加长度不变式。
- **Fm8　切片编号：** `formal_verifier_mvp_design.md` §6.3 把 Phase 1 定为 `FVM-1`～`FVM-4` 五切片。新增 `FVM-5` 要同步改 §6.3、`P-41` §7 与 [`todo.md`](../../plan/todo.md)（第 56 行已登记），并写明它是 Phase 1 尾单还是 Phase 2 首单。两种归属对 `W08xx` 的合入时机不同。

### A.5 `FVH-Q1`～`FVH-Q6` 逐项意见与补列待裁定项

| 编号 | 评审意见 | 理由与细则 |
| :-: | :--- | :--- |
| **`FVH-Q1`** | **推荐修改后的 A（按子句分类）** | ① **`requires` / `ensures` / `struct invariant`**（运行期求值、跨边界 `assume`）：取 A，对 `/`、`%`、移位、下标以及有界 `+`/`-`/`*`/一元 `-` 生成带短路保护的 `spec_wf` 目标。A 的“误报”（如 `requires hi - lo > 2` 在 `hi = MAX, lo = MIN` 时溢出）在现行 `jrt`/C99 下是真故障（`p02`/`p05` 实测契约求值确实会崩），不是误报；代价是用户要先写守卫（`lo >= 0 && hi >= lo && …`），标准库可以接受。未证明的被调方 `ensures` 按 FB1 第 3 条 `assume(wf(E) ∧ E)`。② **循环 `invariant` / 循环与函数 `decreases`**（运行期擦除、局部）：取数学语义，两档统一把 `+`/`-`/`*` 标 `mathOnly`（`smt_emit.ts` 已支持 130 位提升），消除双档翻转且不产生溢出误报（如 `decreases hi - lo` 在 `lo < 0 < hi` 时）；`/`、`%`、移位、下标的良定义性检查作为卫生项，位置按 FM1。③ B 也能关掉 FB1（两档统一 `mathOnly`），但会留下“证毕的 `ensures` 在 Debug 下崩溃”（`p02`、`p05` 型），不取。④ 还有一种选项 C：像 SPARK `Overflow_Mode` 的 `Eliminated` 档那样，让运行期契约也用无界整数求值。它要改 `R05` 运行期语义并引入大整数运行时，不建议。 |
| **`FVH-Q2`** | **推荐修改后的 A** | 默认开启、默认只警告、`std` 门禁开 `--deny-vacuous` 的方向同意。须按 FM2 补清：判定语义改为“只会漏报”；锚点只取函数正常返回；只对带 `ensures`/出口不变式的函数检查；拆成“`requires` 互斥”与“无正常返回路径”两类；`never` 返回类型与 `p14` 型发散函数豁免；循环体检查限于带用户 `invariant` 且界非常量的循环；查询本身 `unknown` 时如实报告；TCB 造成的不可达要归因。码的归属等 `FVH-Q7`。 |
| **`FVH-Q3`** | **同意 A（排入 Phase 2），须补清细则再定稿** | 排期同意。须按 FM5 删掉 SMT 等价过滤的通用说法，改为“`jrt` 差分见证判存活，找不到见证判未分类；SMT 等价只用于无循环、无递归、无 `mut` 写回的函数”，并把“被 `ensures` 杀死”和“被隐式安全目标杀死”分开计数。 |
| **`FVH-Q4`** | **推荐修改后的 A** | 双入口方向同意。须按 FM4 补：调用方凭证 TCB 为空才可直调；只有 `__jn_vimpl_<g>` 内可直调；跨包符号导出跟随 `P41-Q9` 凭证与 `callee_contract_hashes`；删除 `O(1)` 说法；写明故障码变化。新增 `FVH-Q8` 专门定 TCB 判据。 |
| **`FVH-Q5`** | **同意 A，须补清细则** | 正式门禁只放行三条标准公理，与 `formal/` 的 `X4` 白名单一致。须补：公理名以 Lean 4.35 实测为准（FM6 第 4 条）；`--cross-check-lean` 内部对账可以用 `bv_decide`，但对账报告要写明“该预言机信任 Lean 编译器”；FB2 与 FM6 第 1 条（骨架常量比对、`leanchecker` 重放）是本项成立的前提。 |
| **`FVH-Q6`** | **推荐另一方案（修改后的 A）** | F1 + F3 + `cs01`～`cs04` 并入 `FVM-3b`/`FVM-4`，同意。**F2 的跨档一致最小修复（FB1 第 2～4 条）必须同样进入 Phase 1 必做（`FVM-3b` 或 `FVM-4`）**，并先登记台账。完整的 `spec_wf` 目标族与空洞检测可以留在 `FVM-5`（按 Fm8 定归属），其余归 `v0.4`。 |
| **`FVH-Q7`（补列）** | **须用户裁定** | **FV 诊断码归属的拍板与实现漂移（FM3）**：`P41-Q6`/`MVP-Q5` 要求全部 FV 诊断入 `E08xx`/`W08xx`，现行 `fv/types.ts` 用报告层 `FV_*` 码，`R15` 只登记了 `E0801`。选项：(a) 补登 `R15`，报告层码映射到 `E08xx`；(b) 修订 `P41-Q6` 口径，明确求解器结论属报告层，`R15` 只收前端静态诊断。本项定了以后，空洞警告与 `spec_wf` 才能落码。 |
| **`FVH-Q8`（补列）** | **须用户裁定** | **`unproven` 档直调无检入口的 TCB 判据（FM4 第 1 条）**：(a) 调用方凭证 TCB 为空才可直调（推荐，保守）；(b) 引入逐目标 TCB 依赖追踪（求解器 unsat core），只有该调用点的 `callee_requires` 不依赖 TCB 才可直调（更精确，成本高）。 |

### A.6 交接单 §2 攻击面逐项答复索引

| 交接单条目 | 答复位置 |
| :--- | :--- |
| §2.1-1 F1 复核与 1A 完备性（短路、字典序、`for`/`continue`、退出路径良定义性） | A.1（实测）、FM1 第 3 点（`decreases` 良定义性门控）、Fm2、Fm3 |
| §2.1-2 F2 复核、`FVH-Q1` A/B 压测、Base 仅检一次的漏洞、模块化调用污染 | A.1、FB1、FM1、A.5 `FVH-Q1` |
| §2.1-3 F3 与顶层公理审计、视图重注入门控 | Fm6 |
| §2.1-4 空洞检测判定、循环体误报、诊断归属 | FM2、FM3、`FVH-Q7` |
| §2.2-1 变异等价过滤可行性 | FM5 |
| §2.2-2 双入口 TCB 逃逸、跨包、包装器副作用与递归 | FM4、`FVH-Q8` |
| §2.2-3 毒丸二次求值、`query` 职责 | Fm5、FM7 |
| §2.3-1 双 `.olean` 三道防线、辅助引理、宇宙参数、`instance` | FB2、FM6 |
| §2.3-2 `--cross-check-lean`、`@refines` 差分短路与 `foldRange_step_sim` | Fm7、`FVH-Q5` |
| §2.4 逐项意见、补列待裁定项、切片排期 | A.5、Fm8 |
