# Jenny 形式化验证健全性加固、契约质量审计与安全消检细化方案

- **状态**：✅ **`v2.1` 已整案拍板定稿（2026-12-15）**——经两轮独立评审与定点复核（[附录 A](#附录-a独立红队评审claude-acceptance2026-12-14) 2/7/8、[附录 C](#附录-cv2-定点复核claude-acceptance2026-12-15) `RC1`～`RC5`），用户确认 `FVH-Q1`～`FVH-Q6`、`FVH-Q8` 按推荐方案拍板并单独明确确认 **`FVH-Q7 = b`**（已同批校准 [`P-41` `P41-Q6`](../specs/proposal/user_formal_verification_proposal.md)、[`formal_verifier_mvp_design.md` `MVP-Q5`](./formal_verifier_mvp_design.md) 与 [`R15 §1`](../specs/reference/15_diagnostics_registry.md)，顺手吸纳 `RC2`～`RC5`）；跨档重译契约证出 `ensures false` 健全性缺陷已登记为 [`D479`](../../ledger/compiler.md#d479) 并纳入 **Phase 1 必做（`FVM-4`）**，详见[附录 B](#附录-bv1--v2-独立评审修订对账表与整案拍板记录2026-12-14) 与[附录 D](#附录-d最终拍板fvh-q7--b与定稿收口记录2026-12-15)。
- **历史状态**：`v1` 初稿（2026-12-14；同日 `claude-acceptance` 红队评审 2/7/8，见附录 A）→ `v2`（2026-12-14 首轮全量修订，见附录 B；2026-12-15 `claude-acceptance` 定点复核确认 17 项全闭环，提 `RC1` 用户确认与 `RC2`～`RC5` 实施细项，见附录 C）
- **定位**：承接 [`cleverlang_survey_and_fv_insights.md`](../../research/cleverlang_survey_and_fv_insights.md) 调研结论，作为 [`P-41 v2.1`](../specs/proposal/user_formal_verification_proposal.md) 与 [`formal_verifier_mvp_design.md v2.1`](./formal_verifier_mvp_design.md) 的**增量加固与后续工具链细化设计**，系统覆盖：
  1. **Phase 1 收口必做加固（`v0.3` `FVM-3b` / `FVM-4`）**：根治对标 CleverLang 历史事故与红队评审在现行 `fv/` 源码中实测复现的 3 项健全性问题——① `while` 条件副作用停机度量采样错位与收尾块冗余非负检查（F1 + `Fm2`）；② **规约子句分层良定义性与跨编码档语义统一（F2 / `FB1` / [`D479`](../../ledger/compiler.md#d479)，堵死 `TCB = 0` 证出 `ensures false`）**；③ `FVM-3b` 视图符号路径门控与隐式不变式纵深断言（F3 + `Fm6`）；并在 Phase 2 起点小单 `FVM-5` 增补零额外进程的**契约空洞检测（Vacuity Check，F4a）**；
  2. **Phase 2 扩展（`v0.4` V1）**：面向 `.jni` 蓝图钉死度的**`jrt` 差分见证驱动规约变异审计（`--spec-mutate`）**、化解 `P41-Q13` `unproven` 档跨边界越界 UB 风险的**零 TCB 前提 `<f>` / `__jn_vimpl_<f>` 双入口包装器分流**、单次求值辅助函数形态的 **`--verify-elisions` 消检毒丸构建**，以及对接 `jenny query` 既有 `SiteReport` / `safety` 镜的存活检查与 TCB 归因（包级锁文件另立包管理提案）；
  3. **Phase 3 扩展（`v0.4` V2）**：**双 `.olean` 全骨架常量等价校验 + `leanchecker` 内核重放四道防伪证审计**、**`--cross-check-lean` 双翻译器对账**，以及 `@refines(P0)` 的 **Z3 模型枚举 + `jrt` 前置差分短路与带早退状态的循环模拟引理库**。
- **关联文档**：[`P-41 v2.1`](../specs/proposal/user_formal_verification_proposal.md)、[`formal_verifier_mvp_design.md v2.1`](./formal_verifier_mvp_design.md)、[`formal_pipeline_integration_design.md`](./formal_pipeline_integration_design.md)、[`compiler_query_and_audit_design.md`](./compiler_query_and_audit_design.md)

---

## 1. 背景与现行 `compiler/src/fv/`（`develop @ 5986b05e1`）交叉审计与实测发现

截至 `develop @ 5986b05e1`，Jenny 用户级形式化验证器已完成 `FVM-1`、`FVM-2`、`FVM-3a` 三个切片验收合入（现行套件规模：纯 Node 单元 `13/13` + Z3 健全性 `45/45`）。结合 CleverLang `SPEC-v1`～`v3` 历史翻译器缺陷清单与独立红队实测（[探针目录](../../tests/2026-12-14_fv_hardening_review_probes/README.md)），在现行 [`compiler/src/fv/`](../../../compiler/src/fv/) 15 个源文件中锁定了 **2 项已实测复现的 Soundness 缺陷（F1、F2/`FB1`/`D479`）**、**1 项 `FVM-3b` 必防路径泄漏边界（F3）**，以及 **1 项 AI 写契约场景的工具缺口（F4）**：

### 1.1 发现 F1（停机性 Soundness 缺陷，探针 `p01`/`p10`/`p11` 实测复现）：`while` 条件含 `mut` 调用时 `decreases` 快照采样晚于 `condStmts`

- **源码定位**：[`vir_lower.ts`](../../../compiler/src/fv/vir_lower.ts) L1610–L1611 与 [`loop_cut.ts`](../../../compiler/src/fv/loop_cut.ts) L270–L324、L357–L387。
- **机理与实测复盘**：
  1. `lowerWhileStmt` 允许 `while` 条件表达式调用带 `mut` 实参的函数（如 `while step(mut x)`、短路条件 `while flag && bump(mut x)` `p10`），其状态更新语句落入 `spec.condStmts`；
  2. `cutLoop` 在 L273 对写入集（已包含 `condStmts`）执行 `havoc` 设循环头初值 $x_{\text{head}}$，随后在 **L284 先执行 `cutStmts(spec.condStmts, ctx)`** 将 `x` 更新为 $x_{\text{after\_cond}}$；
  3. 在 **L309（进入 `bodyBlock` 后）才采样停机度量快照 `d0 := dec.expr`**——采到的是 $x_{\text{after\_cond}}$ 而非循环头的 $x_{\text{head}}$，随后在 `latchBlock`（L383，下一轮 `condStmts` 之前）校验 `d_cur < d0`；
  4. 此外，收尾块 `latchBlock` 重复发射了 `0 <= D_next` 非负检查，导致步长 2 合法越过上界后退出的终止循环被误报 `decreases_nonneg` 失败（探针 `p12` 实测复现，闭环 `Fm2`）。
- **触发反例（死循环误判证毕，`p01` / `run/p01r` 实测确认）**：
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
  在 `jrt` 中该循环因永久死循环耗尽计步预算（`run/p01r`），但在现行 `loop_cut.ts` 下 $x_{\text{head}} = 5 \xrightarrow{\text{cond}} d_0 = 6 \xrightarrow{\text{body}} x_{\text{latch}} = 5 < 6$，`jenny verify` 对 `p01`、`p10`（短路）、`p11`（多维字典序 `decreases k, x`）均误判 `verified`（退出码 `0`）。

### 1.2 发现 F2（验证器内部跨档重译 Soundness 缺陷 [`D479`](../../ledger/compiler.md#d479)，探针 `p02`–`p05`/`p07` 实测复现）：`inSpecExpr` 吞没故障且跨编码档重译契约可在 `TCB = 0` 下证出 `ensures false`

- **源码定位**：[`vir_lower.ts`](../../../compiler/src/fv/vir_lower.ts) L713、L745、L859、L897、[`vir_call.ts`](../../../compiler/src/fv/vir_call.ts) L599 与 [`smt_emit.ts`](../../../compiler/src/fv/smt_emit.ts) L174–L186、L229–L254。
- **机理与实测复盘（闭环 `FB1` & `Fm1`）**：
  1. **跨函数编码档位重译直接破坏验证器自身健全性（`p04` / `p05` / `p07` 实测）**：`inSpecExpr == true` 时，`+`/`-`/`*` 未标 `mathOnly`——在 `Int` 档按无界数学整数求值，在 `BitVec` 档按位宽回绕求值；而 `vir_call.ts` L599 按**调用方**当前编码档从 Core AST 重新降级被调方契约：
     - **`p04`（`BitVec` 被调方 → `Int` 调用方）**：被调方在 `BitVec` 档证毕 `requires x == i64.MAX; ensures x + 1 < 0`（64 位回绕为 `i64.MIN < 0`）；`Int` 档调用方调用它后 `assume(i64.MAX + 1 < 0)`（无界整数恒假），在 **`TCB = 0` 下直接将 `ensures false` 证毕**！
     - **`p05`（`Int` 被调方 → `BitVec` 调用方）**：`Int` 档引理证毕 `ensures x + 1 > x`，`BitVec` 档 `panic_free` 调用方 `assume` 后反推 `x != i64.MAX`，误证自身 `x + 1` 不溢出（`jrt` 与 C99 `--release` 传 `MAX` 均报 `INTEGER_OVERFLOW`，`run/p05r`）；`requires` 方向 `p07` 同理。
  2. **单函数内运行期契约故障被吞没与双档翻转（`p02` / `p03` 实测）**：
     - 对运行期真实求值的函数 `requires`/`ensures` 与 `struct invariant`（`R05 §2.2`），`inSpecExpr` 跳过了除零、移位超宽、下标与有界溢出检查：`ensures x / 0 == x / 0` 因 SMT 全函数自反性直接证毕，而 `jrt` 与 C99 `--release` 均报 `DIVIDE_BY_ZERO`（`p02` / `run/p02r`）；
     - 同一 `ensures x + 1 > x`，函数体无位运算时 `Int` 档判 `verified`，函数体仅加一行无关绑定 `val _m: i64 = x & 1` 切入 `BitVec` 档即翻转为 `falsified`（`p03`）。
  3. **运行期契约与纯擦除规约的物理分野（闭环 `FM1`）**：[`R05 §2.2`](../specs/reference/05_modules_blueprints_and_stdlib_surface.md#22-契约语法jenny_decl-内与两阶段验证) 第 87 行明定**循环 `invariant` / `decreases` 与函数 `decreases` 在运行期完全透明擦除**（`run/p06` 实测循环 `invariant i / z == i / z` 在 `z = 0` 下 `jrt` 正常通过），二者不跨函数边界 `assume`，必须与跨边界且运行期求值的 `requires` / `ensures` / `struct invariant` 区分建模。

### 1.3 发现 F3（`FVM-3b` 前置路径门控铁律与隐式不变式纵深防御，闭环 `Fm6`）

- **对标事故**：CleverLang `SPEC-v2 §1.3` `tests/cases/chk_axioms.clvr`（分支内 `(7 - p) % 4` 的非负余数公理挂在顶层原子上，导致离开 `if (p <= 7)` 后反推出恒有 `p <= 7`）。
- **源码逐行审计结论**：经对现行 [`vcgen.ts`](../../../compiler/src/fv/vcgen.ts) 与 [`smt_emit.ts`](../../../compiler/src/fv/smt_emit.ts) 全量审计，现行顶层公理仅有五类（可达布尔定义、`curReach` 守卫赋值、phi 蕴含、边条件定义、入参与 havoc 变量的纯静态类型值域），`FVM-2`/`FVM-3a` 无路径约束泄漏；但 **`FVM-3b` 的视图别名描述符 `VirViewDesc = (root, off, len)`** 在块内引入依赖路径的新偏移/长度约束 `0 <= off' && off' + len' <= rootLen` 严禁挂入顶层无条件公理，且 `cutLoop` 的 `implicitInvariants`（现仅 `assume` 不校验）在承载视图区间不变式时应补上 Base/收尾纵深断言。

### 1.4 发现 F4（AI 编码高频风险）：缺少面向用户/AI 所写 `.jni` 契约的空洞与强度审计

- 现行 `E52`（[`z3_soundness_tests.ts`](../../../compiler/tests/fv/z3_soundness_tests.ts)）聚焦于防止“验证器自身漏报”，但当 AI Agent 为 `library/std` 编写或评审契约时，若 `requires` 前提意外互斥（如 `requires lo > hi` 叠加无符号/非负约束）或 `ensures` 写成弱重言式，Z3 同样返回 `verified`（退出码 `0`），目前无任何空洞预警或规约钉死度检验手段。

---

## 2. 分阶段细化技术方案（Stage 1 → Stage 2 → Stage 3）

严格对齐 [`P-41`](../specs/proposal/user_formal_verification_proposal.md) §7 的三阶段节奏，不提前引入跨阶段复杂度：

```mermaid
flowchart LR
    subgraph S1 ["Stage 1 · v0.3 Phase 1 必做收口 + FVM-5 空洞检测"]
        direction TB
        S1A["1. loop_cut 停机采样修复 (F1 + Fm2)\nd0 移至 condStmts 前 + 删收尾冗余非负"]
        S1B["2. 规约两类分层良定义性与跨档统一 (FB1 / D479)\n跨边界 spec_wf + 局部擦除 mathOnly"]
        S1C["3. FVM-3b 视图路径门控与隐式不变式断言 (F3 + Fm6)\n+ p01~p12 / cs01~cs04 入 E52"]
        S1D["4. 增量栈两步空洞检测 (F4a, FVM-5)\nrequires 互斥 / 无正常返回 -> 报告层警告"]
    end

    subgraph S2 ["Stage 2 · v0.4 Phase 2 (V1 完整规约 · 消检 · 查询)"]
        direction TB
        S2A["5. jrt 差分见证规约变异审计\njenny verify --spec-mutate"]
        S2B["6. 零 TCB 前提 <f> / __jn_vimpl_<f> 双入口\n化解 unproven 档未验证调用方越界 UB"]
        S2C["7. 单次求值辅助函数毒丸构建\n--verify-elisions 接入 E50/E46"]
        S2D["8. jenny query SiteReport & safety 镜\n增量接入 FV 阻塞根因与凭证归因"]
    end

    subgraph S3 ["Stage 3 · v0.4 Phase 3 (V2 Lean 4 四道防线 · @refines)"]
        direction TB
        S3A["9. 双 .olean 全骨架常量等价 +\nleanchecker 内核重放四道防伪证审计"]
        S3B["10. --cross-check-lean 双翻译器对账\nSMT 发射器 <-> Lean 发射器互验"]
        S3C["11. @refines(P0) Z3 枚举 + jrt 差分短路 +\n带早退状态的循环模拟 Prelude"]
    end

    S1 ==> S2 ==> S3
```

---

### 2.1 Stage 1（`v0.3` Phase 1 必做收口 + `FVM-5` 空洞检测）：根治 Soundness 漏洞与反空洞底线

#### 组件 1A：根本修复 `while` 循环 `decreases` 的 Loop Head 采样切面并删收尾冗余非负检查（闭环 F1 & `Fm2`，根本解决）

- **改动文件**：[`compiler/src/fv/loop_cut.ts`](../../../compiler/src/fv/loop_cut.ts) `cutLoop()`（零表面规范变更）。
- **精确规则**：循环不变式 $I$ 与停机度量 $D$ 均定义在 **Loop Head（每次求值 `cond` 之前）** 这一同一程序切面上：
  1. 在 Step 2 `Havoc + assume(I)` **之后**、Step 3a `cutStmts(spec.condStmts, ctx)` **之前**，提前对每个 `dec` 计算并保存快照临时量 `d0_i := dec.expr`（若 `dec.expr` 含除零/移位/下标良定义性条件 `wf(dec_i)`，按组件 1B 在此保存布尔快照变量 `wf0_i`，**不在循环头无条件发射目标**）；
  2. 执行 `cutStmts(spec.condStmts, ctx)` 并按 `spec.cond` 分叉进入 `bodyBlock` 与 `exitEdgeBlock`；
  3. **仅在进入 `bodyBlock`（即 `cond == true`，确实发生下一次迭代推演）的入口**，发射 `assert(wf0_i)` 与非负目标 `assert(0 <= d0_i)`（避免当 `cond == false` 直接退出循环时，对 `decreases 100 / (n - i)` 在 `i == n` 处或负退出值误报）；
  4. **删除 `latchBlock` 收尾块的冗余非负检查 `0 <= D_next`，仅保留严格字典序递减目标 `lex_lt(D_next, d0)`（闭环 `Fm2`）**：因每次实际进入下一轮循环体时均由第 3 步检查 `0 <= d0_i`，字典序关系下在进入体时非负且每轮严格递减即保持良基，同时彻底消除 `p12`（步长 2 合法越过上界后退出循环）的假阳性误报。
- **导出副本实测结果**：在导出副本上应用上述修改后，`p01`（原例）、`p10`（短路条件）、`p11`（字典序）三种死循环全部被 `decreases_strict` 证伪拦截，`p08`（`for`+`continue`）、`p09`（短路正常终止）与 `p12`（越界退出）全部 `verified`，现行 `compiler/tests/fv/` 套件实测 **单元 `13/13`、Z3 `45/45` 全绿**。

#### 组件 1B：规约子句两类分层良定义性与跨编码档语义统一（闭环 F2 / `FB1` / `FM1` / `FM3` / [`D479`](../../ledger/compiler.md#d479)，纳入 `FVM-4` 必做）

- **分层设计依据（闭环 `FM1` & `FVH-Q1`）**：严格按 [`R05 §2.2`](../specs/reference/05_modules_blueprints_and_stdlib_surface.md#22-契约语法jenny_decl-内与两阶段验证) 将全部规约子句划分为**“运行期求值且跨函数边界”**与**“运行期擦除且函数局部”**两类，分别施以精确语义，确保**任何跨函数边界被 `assume` 的命题语义与编码档位（`Int` vs `BitVec`）100% 无关**：
  1. **第一类：运行期求值且跨边界子句（函数 `requires` / `ensures`、`struct invariant`）**：
     - 统一对齐 `R02` 受检机器求值语义，在验证器报告层新增目标类别 **`GoalKind = "spec_wf"`**（走现有 `GoalReport` `falsified` 反例通道，不另立 `R15` 编译期诊断码，闭环 `FM3` / `FVH-Q7`）；
     - 对子句内的 `/`、`%`、`<<`、`>>`、切片/数组下标 `s[i]` **以及有界整型 `+`、`-`、`*`、一元 `-`** 生成**带短路路径保护**的 `spec_wf` 目标：
       - `A && B` 中，`B` 的 `spec_wf` 置于 `A` 为真的路径条件下；
       - `A || B`（及 Phase 2 `A ==> B`）中，`B` 的 `spec_wf` 置于 `!A`（或 `A`）的路径条件下；
       - `if C { T } else { E }` 中，`T`、`E` 的 `spec_wf` 分别置于 `C` 与 `!C` 分支下；
     - **检查位点与顺序前导假设**：
       - 函数 `requires` 在**被调函数入口定义处**按声明顺序逐条检查：先检 `spec_wf(R_k)`，再注入 `assume(R_k)`（故 `requires 0 <= i && i < s.len()` 后跟 `requires s[i] > 0` 零伪警报）；
       - 函数 `ensures` 在每个正常返回出口处先检 `spec_wf(E_k)` 再检 `fn_ensures(E_k)`；`struct invariant` 在其构造/出口/模块内 `pub` 调用检验位点前先检 `spec_wf`；
     - **未证被调方 `requires` / `ensures` 对称防污染铁律（闭环 `FB1` #3 & `RC3`）**：
       - **后置 `ensures` 侧**：当调用方调用未经 `>= "contracts"` 档证毕的被调方（如 `@trusted`、未纳入验证、外部声明或仅验 `"panic_free"`）并拟注入其后置假设 `E` 时，调用方**必须注入 `assume(wf(E) ∧ E)` 而非裸 `assume(E)`**（契约自身发生除零/溢出故障时在 `jrt` 下不会正常返回，加 `wf(E)` 后被假设内容在 `Int` 与 `BitVec` 两档具有严格同一含义，彻底堵死跨档证出 `false`！）；
       - **前置 `requires` 侧（闭环 `RC3`）**：对称地，当被调方未纳入本次验证（其入口 `requires` 的 `spec_wf` 未被静态证毕）时，调用点发射的 `callee_requires` 目标按声明顺序改为检验 **`wf(R_k) ∧ R_k`**（防止 `Int` 档调用方对未验被调方的 `requires x + 1 > x` 传入 `MAX` 静默通过而在 `jrt`/Debug 入口求值时触发 `INTEGER_OVERFLOW`）。
  2. **第二类：运行期擦除且函数局部子句（循环 `invariant`、循环与函数 `decreases`）**：
     - 此类子句在运行期被完全擦除（`R05 §2.2` L87，`run/p06`），且绝不跨函数导出：在 `Int` 档与 `BitVec` 档中统一走**动态扩展位宽 `mathOnly` 数学算术通道（闭环 `RC2`）**——不仅覆盖 `+`、`-`、`*`，**在 `FVM-4` 同步为 `mathOnly` 通道补齐一元 `-`（避免 `x = MIN` 先按 64 位 `bvneg` 回绕）以及向零截断 `/`、`%`（`bvsdiv`/`bvsrem` 与 `jn_tdiv`/`jn_trem` 对齐，支持如 `mid == lo + (hi - lo) / 2` 的循环不变式）**；`BitVec` 档不再写死固定 130 位，而是按表达式语法树**静态推算所需无溢出位宽**（`*` 位宽相加，`+`/`-`/一元 `-` 位宽加 1；超过预设位宽上限如 512 位时显式失败关闭报 `FV_UNSUPPORTED_CONSTRUCT`），从而在支持范围内真正消除双档翻转且不对 `decreases hi - lo`（`lo < 0 < hi`）产生机器溢出误报；
     - 对子句中真正偏函数操作（`/`、`%` 除零、移位超宽、切片/数组下标 `s[i]`）保留卫生级 `spec_wf` 检查，并修正检查位点（闭环 `FM1`）：
       - **循环 `invariant`**：绝不仅在 Base 检查一次（Base 仅为 Havoc 状态空间的子集，覆盖不了归纳步！），统一放在 **`cutLoop` Havoc 点按声明顺序逐条执行**：`assume(I_1 .. I_{k-1})` → 发射 `spec_wf(I_k)` → `assume(I_k)`（一处同时覆盖 Base、全部归纳迭代与收尾块求值）；
       - **循环 `decreases`**：按组件 1A 第 1、3 条在循环头存布尔快照 `wf0_i`，仅在进入 `bodyBlock` 时断言；函数 `decreases` 在函数入口 `assume(requires)` 之后检查。
  *(注：`P-41` `P41-Q8` 拍板文中的可执行 `invariant` 注记已同步明确为 `struct invariant`。) *

#### 组件 1C：`FVM-3b` 视图符号路径守卫、隐式不变式纵深防御与 `E52` 高危负例锁集（闭环 F3 / `Fm1` / `Fm3` / `Fm6` / `FB1` #4）

1. **路径局部视图符号门控铁律**：在降级切片视图操作时，仅函数入参根存储 `rootLen` 的静态边界 `0 <= rootLen <= ISIZE_MAX` 允许作为入口/Havoc 值域约束；任何基本块内由子调用返回视图、切片切分或条件解构产生的新偏移/长度关系（如 `0 <= off' && off' + len' <= rootLen`），**一律发射为 `VirStmt { kind: "assume", expr }` 走 `vcgen.ts` 的 `curReach` 路径链**，严禁挂入顶层无条件公理。
2. **循环隐式不变式纵深防御（闭环 `Fm6`）**：对 `cutLoop` 中的 `implicitInvariants`（含 `for` 区间边界及 `FVM-3b` 循环 Havoc 后重注入的视图区间不变式 `0 <= v.off && 0 <= v.len && v.off + v.len <= rootLen`），凡非纯静态类型值域事实者，除在 Havoc 后 `assume` 外，同时在 **Base 入口与 `latchBlock` 收尾块作为内部健全性目标断言一次**，杜绝隐式假设失配。
3. **常驻 `E52` 强制负例与回归锁全集（在 `FVM-3b` 与 `FVM-4` 悉数锁死）**：
   - `cs01_if_same_val_cond_div_zero`：`val y: i64 = if x / 0 == 1 { 5 } else { 5 }`（显式类型标注过 `check`，`Fm1`）必报 `div_by_zero` `sat`；
   - `cs02_branch_local_mod_no_leak`：分支 `if p <= 7u64 { val t: u64 = (7u64 - p) % 4u64 }` 后断言 `ensures p <= 7u64` 必报 `fn_ensures` `sat`；
   - `cs03` 死循环停机家族（闭环 `Fm3`）：包含原例 `p01`、短路条件变体 `p10`、字典序变体 `p11` 三条负例（必报 `decreases_strict` `sat`），以及 `p08`（`for`+`continue`）、`p09`（短路正常终止）、`p12`（越界退出）三条正例锁；
   - `cs04` 与 `D479` 跨编码档家族（闭环 `FB1` #4 & `RC2`）：包含 `p02`（`ensures x / 0 == x / 0` 必被 `spec_wf` 拒绝）、`p03`（有无无关 `&` 两档结论一致）、`p04`（`BitVec`→`Int` 跨档不得证出 `ensures false`）、`p05`（`Int`→`BitVec` 跨档不得误证不溢出）、`p07`（`requires` 跨档一致），以及局部 `mathOnly` 通道的**三元 `i64` 乘积**与**含除法循环不变式**两个双档一致锁；
   - `RB3`（`FVM-2` 验收遗留：语句级 `@trusted` 内 `if` 值表达式分支块尾含 `mut` 实参调用的反例锁）。

#### 组件 1D：基于现有 Z3 增量栈的两步契约与循环空洞检测（Vacuity Check，闭环 F4a / `FM2` / `FM3` / `FVH-Q2` / `FVH-Q7`，排入 `FVM-5`）

- **单向健全判定语义（闭环 `FM2` #1）**：循环经 Havoc 剪切后是原程序的**过近似（Over-approximation）**——因此增量查询返回 `sat` 仅表明剪切后模型有解，**不保证**原程序一定存在具体执行路径正常返回；反之，在全部验证目标已证毕（`unsat`）的前提下，查询返回 **`unsat` 则 100% 健全地证明原程序在该点必然不可达（真空洞）**。故本检测的数学性质是**“只会漏报空洞，绝不误报不可达”**。
- **精确锚点、适用前提与两步分流协议（闭环 `FM2` #2–#5 & `Fm4`）**：
  1. **专用正常返回锚点**：在 `loop_cut.ts` 中为**“原函数顶层正常返回（`return` 或隐式函数尾退出）”**的 `halt` 节点单独打标 `isFnNormalReturn = true`，严格排除循环 `latchBlock` 的 `halt`、循环外 `break`/`continue` 的 `halt` 以及有界内联 `inline_scope` 内部转 `goto` 的返回点；
  2. **触发范围过滤**：仅当某个被验函数的**全部 `VirGoal` 均已证毕（无 `falsified` / `unknown` / `timeout`）**，且该函数**至少含 1 条 `fn_ensures` 或 `pub fn` 出口 `struct_invariant` 目标**时执行（额外增量 `push`/`pop` 开销以毫秒级为**目标值（待实测）**）；
  3. **拆分为两步诊断原因清晰的增量查询**（在尚未关闭的 `Z3IncrementalSession` 上执行）：
     - **查询 ①（入口 `requires` 互斥检测）**：断言函数入口处全部 `requires` 与入参类型/不变式假设的合取可满足；若 `unsat`，报报告层警告 **`FV_VACUOUS_REQUIRES`**（前置条件自相矛盾，如 `p13`）；
     - **查询 ②（无正常返回路径检测，仅在查询 ① 返回 `sat` 且函数返回类型非 `never` 时执行）**：断言 `(or reach_ret_1 ... reach_ret_k)`；若 `unsat`，报报告层警告 **`FV_VACUOUS_NO_RETURN`**。**发散豁免的机械判据（闭环 `RC5`）**：当查询 ② 返回 `unsat` 且函数以 `"contracts"` 部分正确性档验证时，检查“每个函数正常返回锚点在 CFG 上的全部前驱路径是否均必经某个剪切后 `loop_exit_cond` 与全部 `break` 边均不可达的循环”（如 `p14` 显式无退出服务循环）——若满足则标注为显式发散归因且不计入 `--deny-vacuous` 失败集；否则归为异常无正常返回；若不可达依赖了 `@trusted` 或 `unverified_ensures` 注入的 `assume`，在警告中显式归因到对应 TCB 条目；
  4. **受控循环体空洞检测（`FV_VACUOUS_LOOP_BODY`）**：仅对**显式书写了用户 `invariant` 且循环界非编译期常量**的循环断言 `reach_loop_body`（等价于“循环入口可达 ∧ `I ∧ cond` 可满足”，`unsat` 精准捕获“`invariant` 意外蕴含 `!cond`”的写错情形）；对 `requires s.len() == 0` 等合法零迭代规约仅作提示信息输出，不纳入 `--deny-vacuous` 阻断集；
  5. **未决与报告层归属（闭环 `FM2` #5 & `FVH-Q7`）**：若空洞查询自身返回 `unknown` 或超时，在报告中如实记录 `vacuityStatus: "inconclusive"`（绝不静默标为非空洞）；全部空洞警告归属 `compiler/src/fv/types.ts` `VerificationReport.warnings` 报告层（默认警告不改退出码 `0`，传 `--deny-vacuous` 并在 `std` 验证门禁开启时对 `FV_VACUOUS_REQUIRES` / 非豁免 `FV_VACUOUS_NO_RETURN` 返回退出码 `1`）。

---

### 2.2 Stage 2（`v0.4` Phase 2 / V1 协同落地）：`jrt` 见证变异审计、零 TCB 双入口消检与查询对接

#### 组件 2A：面向 `.jni` 蓝图钉死度的 `jrt` 差分见证规约变异审计（`jenny verify --spec-mutate`，闭环 `FM5` / `FVH-Q3`）

- **核心场景**：配合 `library/std` 的 `frozen_jni` 模式定量评估 `.jni` `ensures` 对 `.jn` 实现的约束强度。
- **三步可执行流水线（彻底修正含循环函数无法做通用 SMT 等价过滤的局限，`FM5`）**：
  1. **受控单点变异算子**（仅作用于 `.jn` 函数体，不变异 `.jni` 契约与 `const`）：同族算术/位运算替换、比较边界微调（`< ↔ <=` 等）、布尔短路替换、字面量 `±1` 偏移、单条非声明赋值删减或分支调换；静态编译失败记为 `stillborn`。
  2. **形式化验证与击杀原因双桶统计**：对变异体 `f_mut` 运行 `fv/`，若返回 `falsified`（`sat`）判为 **Killed**，但**严格分开统计两类击杀桶**——
     - **`KilledByContract`（被 `fn_ensures` / `struct_invariant` / `callee_requires` 杀死）**：真正计入 `.jni` 契约钉死度得分；
     - **`KilledBySafety`（仅被隐式算术溢出 / 除零 / 下标越界目标杀死）**：单独统计，不虚增 `.jni` 后置契约得分。
  3. **基于 Z3 输入枚举 + `jrt` 差分见证的存活判定（替代通用 SMT 等价查询）**：当 `f_mut` 仍返回 `verified` 时：
     - **通用路径（支持含循环、`mut` 切片写回与非线性算术的任意函数）**：利用 Z3 对入口 `requires` 求解并追加阻塞子句枚举多组满足前置条件的合法输入，叠加边界网格输入，在 `jrt` 上分别运行原函数 `f_orig` 与变异体 `f_mut`（`jrt` 天然在运行期求值 `ensures`）；一旦找到一组使**两者均正常返回且满足 `ensures`，但返回值或 `mut` 实参终态不同**的具体输入，即确证为 **`Survived`（附具体区分见证 witness）** ❌；若枚举预算内未找到区分见证，则归为 **`Unclassified`（未分类 / 可能等价重构）**，绝不臆断存活；
     - **纯无环精确补强路径（仅限无循环、无递归且无 `mut` 写回的纯函数）**：额外将 `f_orig` 与 `f_mut` 内联入同一乘积 VIR 执行精确 SMT 查询 `∃ args. requires(args) ∧ f_orig(args) != f_mut(args)`，可对纯无环函数做 100% 精确等价剔除。

#### 组件 2B：零 TCB 前提 `<f>` / `__jn_vimpl_<f>` 双入口分流——根治 `P41-Q13` `unproven` 档跨边界越界 UB（闭环 `FM4` / `FVH-Q4` / `FVH-Q8`）

- **双入口符号生成与严格路由铁律**：当构建开启 `--runtime-checks=unproven`（域内存安全检查按 `P41-Q13` 独立档位保持开启，不受本机制影响）且函数 `f` 持有有效 `P41-Q9` 离线证明凭证时：
  1. 若凭证 `relies_on_entry_requires == false`（不依赖任何入口 `requires` 与 `pub fn` 入口 `struct invariant` 假设）：仅生成单一已消检函数体 `f`，任意调用方直调均内存安全。
  2. 若凭证 `relies_on_entry_requires == true`：C99 后端生成双符号（且仅在 `f` 自身凭证有效时向包内/跨包 C 头文件导出 `__jn_vimpl_<f>` 声明）：
     - **`__jn_vimpl_<f>`（内部已证消检体）**：函数体内凡凭证已证毕的算术溢出与切片/数组边界检查予以消除；其内部的**已证自递归调用**可直接调用 `__jn_vimpl_<f>`（`vir_call.ts` 对自递归已检查 `callee_requires`）；
     - **`<f>`（公共安全入口包装器）**：函数体**严格仅包含“求值入口 `requires`（及 `pub fn` 入口 `struct invariant`）运行期守卫 + `return __jn_vimpl_<f>(...)`”**（`requires` 自身的无故障良定义性已由组件 1B 第一类 `spec_wf` 静态保证；在 Phase 2 含 `spec fn` 或有界量词时守卫开销取决于契约表达式复杂度，不作常数时间硬承诺）。
  3. **调用点直调 `__jn_vimpl_<f>` 的四项充要条件（闭环 `FM4` #1–#4 & `FVH-Q8`）**：
     - ① **调用方自身持有有效证明凭证**，已静态证毕该调用点的 `callee_requires`；
     - ② **调用方凭证的 `trusted_tcb_manifest` 必须为空（`TCB == 0`，`FVH-Q8 = a`）**——凡依赖 `@trusted` 或 `unverified_ensures` 才证出 `callee_requires` 的调用方一律走安全包装器 `<f>`，彻底阻断经 TCB 信任假设将越界输入送入已删边界检查的 C99 函数体；
     - ③ **直调仅允许发生在调用方自身的已证体 `__jn_vimpl_<g>` 内部**（或 `relies_on_entry_requires == false` 的已证函数体内），`<g>` 包装器内部绝不跨级直调其他无检体；
     - ④ **跨包契约哈希锁**：跨包调用时，调用方凭证签名元组中的 `callee_contract_hashes` 必须与被调包 `P41-Q9` 签名凭证中的契约哈希一致，失配时自动回退链接至 `<f>`。
  4. **可观测故障码说明（闭环 `FM4` #5）**：在 `--runtime-checks=unproven` 档下，未验证调用方传入违背 `requires` 的实参时，将在 `<f>` 入口确定性触发 **`CONTRACT_VIOLATION`** 故障终止（而非深入函数体触发内建 `INDEX_OUT_OF_BOUNDS`），绝不落入 C99 内存越界 UB；唯有显式指定 `--runtime-checks=none` 时才撤除 `<f>` 的入口守卫。

#### 组件 2C：单次求值辅助函数形态的 `--verify-elisions`“消检毒丸构建”门禁（闭环 `Fm5`）

- **严禁源码表达式级宏展开（防二次求值，`Fm5`）**：现行 C99 后端的受检算术/下标检查系通过辅助函数实现（如 [`emit_expr.ts`](../../../compiler/src/backend/c99/emit_expr.ts) L854 `__jn_add_*`，实参在调用前仅求值一次）。开启测试标志 `--verify-elisions` 时，对拟消除的检查位点**严禁生成对源表达式展开的 C 宏**（否则 `a[bump(mut i)]` 会导致副作用操作数二次求值），而是替换为**同签名的毒丸辅助函数**（如 `__jn_add_elided_i64(lhs, rhs, site_info)`、`__jn_idx_elided(idx, len, site_info)`），作用于已物化的单次求值临时量；
- **一对多发射位点追踪**：因泛型单态化与 `iter fn`/内联会让单个 VIR `GoalId` 对应多个 C99 发射位点，`site_info` 同时编码 `(goal_id, mono_instance_site)`；一旦运行期条件违背立即打印 `[JENNY COMPILER SOUNDNESS BUG] Elided check failed: <site_info>` 并以专用内部崩溃码中止，接入 `E50` 与 `E46` 回测。

#### 组件 2D：增量对接 `jenny query` 既有四镜体系（闭环 `FM7`）

- **零重复建设，直接扩展 [`compiler_query_and_audit_design.md`](./compiler_query_and_audit_design.md)**：
  - 在既有 `jenny query --lens perf` 的逐位点 `SiteReport` 阻塞根因枚举中，增量补充 FV 消检未命中分类（`unverified_fn` / `solver_unknown` / `falsified_without_requires` / `caller_tcb_nonempty`）；
  - 在既有 `jenny query --lens safety`（及 `Q4` `--deny-new-tcb`）中，增量纳入 `P41-Q9` 证明凭证状态与 FV `TcbSummary` 字段；
  - *（注：`v1` 提及的包级锁文件 `Tapestry.lock` 属尚未立项的 `spindle` 包管理规范范畴，按 `FM7` 从本文剥离，待包管理专项提案单独定义。）*

---

### 2.3 Stage 3（`v0.4` Phase 3 / V2 协同落地）：Lean 4 四道防伪证铁壁与 `@refines` 收敛加速器

#### 组件 3A：双 `.olean` 全骨架常量等价校验 + `leanchecker` 内核重放四道防线（闭环 `FB2` / `FM6` / `FVH-Q5`）

在 `P-41` Phase 3 `fv/lean_emit.ts` 导出 Lean 4 证明义务时，升级 [`formal/tools/audit_axioms.lean`](../../../formal/tools/audit_axioms.lean) 与 [`tools/formal_check.ts`](../../../tools/formal_check.ts)，部署**四道闭环物理防线**：

1. **第一道：前置命题常量锁定布局（Statement-Before-Proof Layout）**：
   - 导出文件严格按四段排放：`① 标准前导导入 → ② VIR 纯函数与 ADT 模型定义 → ③ 待证命题常量 def <Fn>_<Goal>.stmt : Prop := ... → ④ 分隔线后 theorem <Fn>_<Goal> : <Fn>_<Goal>.stmt := by unfold <Fn>_<Goal>.stmt; <证明槽>`（证明区处于 `.stmt` 之后，其 `local instance` / `attribute` 不会回溯改变已展开的前置 `.stmt`；可附加第 ①～③ 段文本哈希快检，但以第二道环境校验为权威）。
2. **第二道：双 `.olean` 全骨架常量等价校验与增量白名单（根本闭环 `FB2` & `FM6` #2–#3）**：
   - `formal_check.ts` 先编译全 `sorry` 骨架得 `SKELETON.olean`，再编译填入证明的文件得 `REAL.olean`，由独立审计进程（仅 `import Lean`，不源码导入被审文件）以 `importModules ... (trustLevel := 0)` 同时加载二者：
     - **全骨架已有常量逐项锁定（堵死 `FB2` 篡改 `.stmt := True` 或改模型定义）**：遍历 `SKELETON` 中的**每一个常量**（全部模型定义与全部 `<Fn>_<Goal>.stmt` 命题定义，目标 `theorem` 槽本身除外），强制核对其在 `REAL` 中存在，且 `ConstantInfo` 种类、`levelParams`、`type` 与 **`value`（内核 `Expr` 结构相等）** 100% 一致；任何一处被改写立即判 **`MODIFIED_DECLARATION`** 拒绝！
     - **禁夹带私货、Lean 自动保留后缀放行与卫生检查（闭环 `RC4`）**：遍历 `REAL` 新增常量，仅放行属于 `<Fn>_<Goal>` 合法用户辅助引理前缀**以及 Lean 4 内核/策略为 `<Fn>_<Goal>` 与 `<Fn>_<Goal>.stmt` 自动派生的保留后缀常量**（如 `unfold` 生成的 `.eq_1` / `.eq_def`、`match` / `have` 生成的 `.match_N` / `.proof_N` / `_cstage*` 等），且强制此类新增常量只能是 `.thmInfo` 或 `.defnInfo`（严禁 `.axiomInfo` / `.opaqueInfo`，卫生检查禁命中 `isUnsafe` / `implementedBy`，且须全部通过第三道传递公理白名单与第四道 `leanchecker` 重放）；其余新增顶层常量一律判 **`EXTRA_DECLARATION`** 拒绝；
     - **宇宙多态兼容的目标定理签名核对（闭环 `FM6` #3）**：每个目标常量必为 `.thmInfo`，其 `levelParams` 须与对应 `.stmt` 一致，且内核 `info.type` 精确等于 `.const stmtName (info.levelParams.map .param)`。
3. **第三道：传递闭包公理白名单（闭环 `FM6` #4 & `FVH-Q5`）**：
   - 对每个目标定理调用内核 `collectAxioms`（自动沿依赖传递闭包搜集全部辅助引理引用的公理），**正式门禁仅放行 `{propext, Classical.choice, Quot.sound}` 三条标准公理**（在 Lean `v4.35.0` 下，`native_decide` 实际生成按声明命名的 `<decl>._native.native_decide.ax_*` 辅助公理而非 `Lean.ofReduceBool`，加上 `sorryAx` 与 `Lean.trustCompiler`，均被该三公理白名单一网打尽）。
4. **第四道：独立 `leanchecker` 内核全新重放（闭环 `FM6` #1）**：
   - 因 `importModules` 载入 `.olean` 时不重新运行内核类型检查，攻击者理论上可在证明区借助 `unsafe` 元编程向环境注入未经内核核验的常量；`formal_check.ts` 强制调用工具链自带的 **`leanchecker` 对 `REAL` 模块执行独立内核重放**，重放零错误方可签发高保障证明。

#### 组件 3B：`--cross-check-lean` 双翻译器交叉对账（闭环 `FM6` / `FVH-Q5`）

- 选取 `compiler/tests/fv/` 黄金正反例同时经 `smt_emit.ts`（Z3）与 `lean_emit.ts`（Lean `omega` / `bv_decide`）独立求解，断言双发射器 `0 DISAGREE`；在对账报告中显式注明“内部对账使用 `bv_decide` 时信任 Lean 编译器归约器，仅作翻译器交叉预言机，不签发正式消检凭证”。

#### 组件 3C：`@refines(P0)` 的 Z3 输入枚举 + `jrt` 差分短路与带早退循环模拟 Prelude（闭环 `Fm4` & `Fm7`）

1. **Z3 模型枚举 + `jrt` 前置差分短路**：
   - 对泛型函数 `<T>` 先实例化为代表性具体类型（如 `i64` / 小枚举）；当存在 `requires` 约束时，用 Z3 模型枚举（加阻塞子句）结合边界网格生成合法输入，在 `jrt` 上快速对比 `p0_fn` 与 `fast_fn`（毫秒级短路证伪为**目标值（待实测）**，彻底避免窄 `requires` 下随机拒绝采样空转）。
2. **覆盖早退与可变状态的 `JennyFvPrelude.lean` 循环模拟引理（闭环 `Fm7`）**：
   - 除纯区间 `foldRange_split` / `foldRange_step_sim` 外，提供带早退控制流状态（`Option` / `Except` / `ForInStep`）的步进模拟变体以处理 `k` 步分块中途 `break`/`return` 对齐；多局部变量循环统一编码为元组状态，就地修改切片循环编码为 `Array` 状态配长度守恒不变式。

---

## 3. 落地触点与分期切片规划（闭环 `FB1` & `Fm8`）

为保持 [`formal_verifier_mvp_design.md v2.1`](./formal_verifier_mvp_design.md) §6.3 已拍板的 Phase 1 五切片（`FVM-1`～`FVM-4`）边界清晰稳定：**所有 Soundness 缺陷修复（含 `F1`、`F3` 与 `FB1`/`D479` 组件 1B 全量）全部在 `FVM-3b` 与 `FVM-4` 内完成闭环**；纯提示类的组件 1D 空洞检测定名为 **`FVM-5`（Phase 2 首单前置小单，亦可在 `v0.3` 标准库编写期按需随时插队）**，且因归属报告层不触碰 `R15 §2`：

| 切片 / 阶段 | 核心交付内容 | 触及规范 / 真值源 | 主要代码触点 |
| :--- | :--- | :--- | :--- |
| **`FVM-3b`**<br>*(`v0.3` 已合入 `origin/develop @ 2cbd564ff`，零规范改动)* | • 已修复 F1：`loop_cut.ts` `d0` 移至 `condStmts` 前采样（`p01`/`p10`/`p11` 已实测证伪关闭）<br>• 已守住 F3：视图新符号偏移约束走 `assume` 路径链 | **零规范改动** | `compiler/src/fv/{loop_cut,vir_lower}.ts`<br>`compiler/tests/fv/` |
| **`FVM-4`（Phase 1 收官必做）**<br>*(`v0.3` 车道 E 收官，关闭 [`D479`](../../ledger/compiler.md#d479))* | • **完整落地组件 1B（闭环 `FB1`/`D479`、`RC2`、`RC3`）**：运行期跨边界契约短路 `GoalKind = "spec_wf"` + 未证被调方对称 `wf(R) ∧ R` / `assume(wf(E) ∧ E)` + 局部擦除子句动态推算位宽 `mathOnly`（补 `/`、`%`、一元 `-`、超上限失败关闭）与受控 `wf`<br>• 补 `Fm2`（删收尾非负消 `p12`）、`Fm6`（隐式不变式 Base/收尾断言）<br>• 接入常驻 `E51`+`E52` 并锁死 `p01`–`p12` / `cs01`–`cs04` / 三元乘积 / 含除不变式 / `RB3`；刷新 Skill `@verify` 节 | **零 `R15 §2` 新增码**（`R15 §1` 已随本设计定稿校准；`spec_wf` 入 `fv/types.ts` `GoalKind`；`regress.ts` 新增 `E51`/`E52`） | `compiler/src/fv/{types,vir,vir_lower,vir_call,loop_cut,smt_emit}.ts`<br>`compiler/tools/regress.ts`<br>`compiler/tests/fv/` |
| **`FVM-5`（Phase 2 首单前置小单）**<br>*(实施单 `T-20261215-fvm-5-vacuity-check-deny-vacuous` 🔎 自检通过，待独立验收)* | • 落地组件 1D（含 `RC5` 发散机械判据）：专用正常返回锚点、两步增量空洞查询（`FV_VACUOUS_REQUIRES` / `FV_VACUOUS_NO_RETURN` / `FV_VACUOUS_LOOP_BODY`）与 `--deny-vacuous` | **零 `R15 §2` 新增码**（按 `FVH-Q7 = b` 归 `VerificationReport.warnings`） | `compiler/src/fv/{types,vir,adt,loop_cut,vcgen,smt_emit,solver_proc,vacuity,index}.ts`<br>`compiler/tests/fv/` |
| **`FV-V1-Audit & SafeElide`**<br>*(`v0.4` Phase 2，随 `P41-Q9/Q13` 推进)* | • 组件 2A：`jenny verify --spec-mutate`（`jrt` 差分见证 + 双桶击杀计数）<br>• 组件 2B：零 TCB 前提 `<f>` / `__jn_vimpl_<f>` 双入口分流<br>• 组件 2C：单次求值辅助函数形态 `--verify-elisions` 接入 `E50`/`E46`<br>• 组件 2D：增量扩展 `jenny query` `SiteReport` 与 `safety` 镜 | 随 `P-41` Phase 2 规范切流同批写入 `R04`/`R05` 构建档位细则 | `compiler/src/fv/mutate.ts`<br>`compiler/src/backend/{lower,c99}/`<br>`compiler/src/query/` |
| **`FV-V2-LeanAudit & Refines`**<br>*(`v0.4` Phase 3，随 `@refines` 推进)* | • 组件 3A：双 `.olean` 全骨架常量等价校验 + 三公理白名单 + `leanchecker` 内核重放<br>• 组件 3B：`--cross-check-lean` 双翻译器对账门禁<br>• 组件 3C：`@refines` Z3 输入枚举 + `jrt` 差分短路 + 带早退状态 Prelude | 零额外语言表面改动（属 `P-41` Phase 3 工程实现细则） | `compiler/src/fv/{lean_emit,refines_diff}.ts`<br>`formal/tools/audit_axioms.lean`<br>`tools/formal_check.ts` |

---

## 4. 已拍板工程裁定清单（`FVH-Q1`～`FVH-Q8`，2026-12-14/15 整案拍板）

2026-12-14 用户结合独立红队评审（[附录 A](#附录-a独立红队评审claude-acceptance2026-12-14)）拍板 `FVH-Q1`～`FVH-Q6` 与 `FVH-Q8`，2026-12-15 结合定点复核（[附录 C](#附录-cv2-定点复核claude-acceptance2026-12-15) `RC1`）**单独明确拍板确认 `FVH-Q7 = b`** 并同批校准上游文本：

| 编号 | 裁定议题 | 关联章节 | 拍板决议 |
| :-: | :--- | :---: | :--- |
| **`FVH-Q1`** | **规约子句分层良定义性与跨档语义统一（闭环 `FB1` / `FM1` / `RC2` / `RC3` / [`D479`](../../ledger/compiler.md#d479)）** | §1.2、§2.1 组件 1B | ✅ **已拍板（按子句分类的修改后方案 A）**：① **跨边界且运行期求值子句**（`requires` / `ensures` / `struct invariant`）生成带短路保护的 `GoalKind = "spec_wf"`（覆盖 `/`、`%`、移位、下标及有界 `+`/`-`/`*`/一元 `-`），未证被调方对称按 `wf(R_k) ∧ R_k` 检验前置、按 `assume(wf(E) ∧ E)` 注入后置；② **运行期擦除且局部子句**（循环 `invariant`、循环/函数 `decreases`）两档统一走动态推算位宽的 `mathOnly` 数学算术通道（补齐一元 `-` 与 `/`、`%`，超位宽上限失败关闭），偏函数 `spec_wf` 在循环 Havoc 点按序检查（`invariant`）或随 `bodyBlock` 门控断言（`decreases`）。 |
| **`FVH-Q2`** | **契约空洞检测（Vacuity Check）的默认行为与豁免边界（闭环 `FM2`）** | §2.1 组件 1D | ✅ **已拍板（修改后方案 A）**：默认开启（仅对全目标证毕且含后置/出口不变式的函数）、单向健全（“只会漏报、不误报”）、专用函数正常返回锚点、拆为 `FV_VACUOUS_REQUIRES` 与 `FV_VACUOUS_NO_RETURN`（豁免 `-> never` 与部分正确性服务死循环，归因 TCB）、循环体空洞仅检带用户 `invariant` 的非常量界循环；默认报告警告、`--deny-vacuous` 在 `std` 验证门禁开启。 |
| **`FVH-Q3`** | **规约变异审计（`--spec-mutate`）排期与存活判据（闭环 `FM5`）** | §2.2 组件 2A | ✅ **已拍板（修改后方案 A）**：排入 Phase 2（V1）；击杀分 `KilledByContract` 与 `KilledBySafety` 双桶统计；存活判据改用 Z3 `requires` 模型枚举 + `jrt` 差分具体见证（无见证记 `Unclassified`），精确 SMT 等价查询仅限无循环、无递归、无 `mut` 写回的纯函数。 |
| **`FVH-Q4`** | **`--runtime-checks=unproven` 边界安全双入口包装器（闭环 `FM4`）** | §2.2 组件 2B | ✅ **已拍板（修改后方案 A）**：对 `relies_on_entry_requires == true` 的函数生成 `<f>`（保留入口守卫，违约报 `CONTRACT_VIOLATION`）与 `__jn_vimpl_<f>`（消检体）；仅在满足四项充要条件（调用方有凭证、调用方 `TCB == 0`、位于 `__jn_vimpl_<g>` 内、跨包 `callee_contract_hashes` 匹配）时直调无检体。 |
| **`FVH-Q5`** | **Phase 3 Lean 4 审计防线与 `bv_decide` 准入策略（闭环 `FB2` / `FM6`）** | §2.3 组件 3A/3B | ✅ **已拍板（修改后方案 A）**：正式门禁部署四道防线（前置布局 + **全 `SKELETON` 常量 `ConstantInfo` 键值结构相等比对** + 传递闭包 `{propext, Classical.choice, Quot.sound}` 三公理白名单 + **`leanchecker` 内核重放**），禁止 `native_decide`（Lean 4.35 `<decl>._native.native_decide.ax_*`）入正式凭证；仅内部 `--cross-check-lean` 可用 `bv_decide` 作交叉预言机并声明编译器信任边界。 |
| **`FVH-Q6`** | **增量加固项的分期切片编排（闭环 `FB1` / `Fm8`）** | §3 | ✅ **已拍板（修改后方案 A）**：F1 + F3 已入 `FVM-3b`；**`FB1`/`D479`（组件 1B 全量）升格为 Phase 1 收官单 `FVM-4` 必做**（同单补 `Fm2`、`Fm6` 与 `p01`–`p12`/`cs01`–`cs04`/`RB3` 入 `E52`）；组件 1D 空洞检测单独作为 Phase 2 首单前置小单 `FVM-5`。 |
| **`FVH-Q7`** | **FV 求解器/报告层诊断与 `R15` 编译期注册表的职责边界（闭环 `FM3` / `RC1`）** | §2.1 组件 1B/1D | ✅ **已拍板（2026-12-15 用户单独确认选方案 b，并同批校准 `P41-Q6` / `MVP-Q5` / `R15 §1`）**：`R15 §2` 的 `E08xx`/`W08xx` 专收 `jenny check` 前端静态规约诊断（如 `E0801_IMPURE_SPEC_EXPR`，保证 `E16 spec_corpus --strict` 零外部 Z3 依赖、`EXEMPT.md` 维持 0 豁免）；`jenny verify` 独立求解器通道的目标结果（含 `GoalKind = "spec_wf"`）、空洞警告（`FV_VACUOUS_*`）与环境/不支持项（`FvErrorCode`）统一归属 `fv/types.ts` `VerificationReport` 报告层。 |
| **`FVH-Q8`** | **`unproven` 档直调无检入口 `__jn_vimpl_<f>` 的调用方 TCB 判据（闭环 `FM4` #1）** | §2.2 组件 2B | ✅ **已拍板（方案 a：保守零 TCB 铁律）**：仅当调用方凭证 `trusted_tcb_manifest` 为空（`TCB == 0`）时允许直调 `__jn_vimpl_<f>`；凡含 `@trusted` 或 `unverified_ensures` 的调用方一律走安全包装器 `<f>`（不引入高复杂度求解器 unsat core 逐目标 TCB 追踪）。 |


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

---

## 附录 B：`v1 → v2` 独立评审修订对账表与整案拍板记录（2026-12-14）

- **修订与定稿方**：`agy-design`（依据 2026-12-14 用户“按推荐拍板，然后修订 `v2`”指示，完整保留[附录 A](#附录-a独立红队评审claude-acceptance2026-12-14) 原文 18,386 字节零改动）。
- **整案拍板范围**：原 `FVH-Q1`～`FVH-Q6` 与红队补列 `FVH-Q7`、`FVH-Q8` 共 **8 项** 全部按推荐方案拍板生效（详见正文 §4）。

### B.1 评审发现逐项闭环对账表（2 Blocker / 7 Major / 8 Minor 全量清零）

| 评审编号 | 严重度 | 核心问题摘要 | `v2` 处置结论与对应章节 |
| :-: | :-: | :--- | :--- |
| **`FB1`** | 🔴 Blocker | `vir_call.ts` 按调用方编码档重译被调方契约，`p04` 实测 `BitVec`→`Int` 在 `TCB = 0` 下证出 `ensures false`（`p05`/`p07` 同理）；F2 属现行 `develop` 健全性缺陷，不可放入可选 `FVM-5` | **已彻底闭环（§1.2、§2.1 组件 1B、§3、§4 `FVH-Q1`/`FVH-Q6`）**：① 经 `ledger_seq.ts` 正式领号登记为编译器台账 [`D479`](../../ledger/compiler.md#d479)；② 将组件 1B 全量升格纳入 **Phase 1 必做收官单 `FVM-4`**；③ 跨边界运行期子句生成短路 `spec_wf` 目标，未证被调方后置按 `assume(wf(E) ∧ E)` 注入，局部擦除子句统一 `mathOnly` 130 位，确保跨档语义 100% 不变；④ 将 `p02`–`p05`、`p07` 纳入 `E52` 必锁清单。 |
| **`FB2`** | 🔴 Blocker | 组件 3A 双 `.olean` 审计未比对 `SKELETON` 已有常量值，篡改 `def F_G.stmt := True` 或改模型即可绕过三道防线 | **已彻底闭环（§2.3 组件 3A 第二道防线、§4 `FVH-Q5`）**：强制遍历 `SKELETON` 全部常量（模型定义与 `.stmt` 命题），逐项核对 `REAL` 中对应常量的种类、`levelParams`、`type` 与 `value`（内核 `Expr` 结构相等），任一差异立即判 `MODIFIED_DECLARATION` 拒绝。 |
| **`FM1`** | 🟠 Major | 循环 `invariant` / `decreases` 在运行期透明擦除（`R05 §2.2` L87，`run/p06`），并非运行期断言；且“只在 Base 查一次 `invariant` 良定义性”漏掉归纳步，循环头无条件查 `decreases` 良定义性会在退出分支误报 | **已彻底闭环（§1.2 #3、§2.1 组件 1A #1/#3 & 组件 1B #2）**：将规约明确拆为“运行期求值且跨边界”与“运行期擦除且函数局部”两类；局部类算术统一 `mathOnly` 130 位，偏函数 `spec_wf` 对循环 `invariant` 改在 **Havoc 点按声明顺序检查**（一次覆盖 Base/归纳/收尾），对循环 `decreases` 在循环头存布尔快照 `wf0_i`、**仅在进入 `bodyBlock` 时断言**。 |
| **`FM2`** | 🟠 Major | 组件 1D 空洞检测过近似下“`sat` ⇒ 真实可达”不成立；正常返回 `halt` 锚点未与收尾块区分；缺两步拆分、`never`/发散豁免、循环体检测范围与 `unknown` 处置 | **已彻底闭环（§2.1 组件 1D、§4 `FVH-Q2`）**：重写为单向健全语义（“只会漏报、不误报”）；单独打标 `isFnNormalReturn`；限含后置/出口不变式且全目标证毕函数；拆为 `FV_VACUOUS_REQUIRES` 与 `FV_VACUOUS_NO_RETURN` 两步查询，豁免 `-> never` 与部分正确性显式服务死循环并归因 TCB；循环体空洞仅检带用户 `invariant` 的非常量界循环；未决记 `inconclusive`。 |
| **`FM3`** | 🟠 Major | `P41-Q6`/`MVP-Q5` 与现行 `fv/types.ts` 报告层码存在口径漂移，新增空洞与 `spec_wf` 码前须定归属 | **已彻底闭环（§2.1 组件 1B/1D、§4 `FVH-Q7 = b`）**：明确 `R15 §2` 的 `E08xx`/`W08xx` 专收 `jenny check` 零 Z3 前端静态诊断（保 `E16 spec_corpus --strict` 纯净）；`spec_wf` 作为 `GoalKind` 走既有 `falsified` 通道，空洞警告（`FV_VACUOUS_*`）归 `VerificationReport.warnings` 报告层。 |
| **`FM4`** | 🟠 Major | 组件 2B 双入口缺“调用方 TCB 为空”前提（可经 `@trusted` 逃逸至无检体）、缺 `__jn_vimpl_<g>` 体内限定与跨包契约哈希规则，`O(1)` 说法不成立且未说明故障码变化 | **已彻底闭环（§2.2 组件 2B、§4 `FVH-Q4`/`FVH-Q8 = a`）**：确立直调 `__jn_vimpl_<f>` 的四项充要条件（有凭证、`TCB == 0`、位于 `__jn_vimpl_<g>` 内含已证自递归、跨包 `callee_contract_hashes` 匹配）；删去 `O(1)` 硬承诺；写明 `unproven` 下未验证调用方违约确定性报 `CONTRACT_VIOLATION`。 |
| **`FM5`** | 🟠 Major | 组件 2A 对含循环/`mut` 写回/非线性函数无法做通用 SMT 等价过滤，且未区分契约击杀与安全目标击杀 | **已彻底闭环（§2.2 组件 2A、§4 `FVH-Q3`）**：击杀拆为 `KilledByContract` 与 `KilledBySafety` 双桶；通用存活判定改为 Z3 `requires` 模型枚举 + `jrt` 差分见证（无见证记 `Unclassified`）；精确双体 VIR SMT 等价查询严格限定于无循环、无递归、无 `mut` 写回纯函数。 |
| **`FM6`** | 🟠 Major | 组件 3A 缺 `leanchecker` 内核重放（防 `unsafe` 元编程注入）、宇宙多态类型比对写死空参数、Lean 4.35 `native_decide` 实际公理名为 `<decl>._native.native_decide.ax_*` | **已彻底闭环（§2.3 组件 3A 第二～四道防线 & 3B）**：增设第四道防线 **`leanchecker` 内核重放**；定理类型比对改为 `.const stmtName (info.levelParams.map .param)` 并核对 `levelParams`；按 Lean `v4.35.0` 实测公理名更新说明，并在 3B 声明 `bv_decide` 内部预言机的编译器信任边界。 |
| **`FM7`** | 🟠 Major | 组件 2D 与 `compiler_query_and_audit_design.md` 重叠，且 `Tapestry.lock` 属未立项包管理新产物 | **已彻底闭环（卷首定位、§2.2 组件 2D）**：改为直接增量扩展 `compiler_query_and_audit_design.md` 既有 `SiteReport` 阻塞原因枚举与 `safety` 镜；剥离 `Tapestry.lock` 留待包管理专项提案。 |
| **`Fm1`** | 🟡 Minor | §1.2 `val _m = x & 1` 与 `cs01` `val y = if ...` 缺类型标注触发 `E0311` | **已修正（§1.2 #2、§2.1 组件 1C #3）**：补齐显式类型标注 `val _m: i64 = x & 1`、`val y: i64 = ...`、`val t: u64 = ...`。 |
| **`Fm2`** | 🟡 Minor | `latchBlock` 收尾块非负检查冗余且对 `p12` 合法越界退出误报 | **已采纳（§1.1 #4、§2.1 组件 1A #4、§3）**：删除收尾块冗余 `0 <= D_next`，仅保留 `lex_lt`（导出副本实测 `13/13 + 45/45` 且 `p12` 转绿），在 `FVM-4` 统一收口。 |
| **`Fm3`** | 🟡 Minor | `cs03` 仅原例不足以锁死短路与字典序变体 | **已补齐（§2.1 组件 1C #3）**：将负例 `p01`/`p10`/`p11` 与正例 `p08`/`p09`/`p12` 全组纳入 `E52`。 |
| **`Fm4`** | 🟡 Minor | 未实测耗时/行数与过时“104 条探针”表述违反铁律 7 | **已修正（全文）**：删去未实测行数与 `O(1)`，所有未测延迟统一标“目标值（待实测）”，现行套件规模按实测写明 `单元 13/13 + Z3 45/45`。 |
| **`Fm5`** | 🟡 Minor | 组件 2C 源码级宏展开会导致带副作用下标操作数二次求值，且缺一对多发射位点映射 | **已修正（§2.2 组件 2C）**：禁用源码表达式宏，改为作用于已物化单次求值临时量的同签名毒丸辅助函数 `__jn_*_elided_*`，并编码 `(goal_id, mono_instance_site)` 一对多映射。 |
| **`Fm6`** | 🟡 Minor | `cutLoop` `implicitInvariants` 仅 `assume` 未校验 | **已采纳（§1.3、§2.1 组件 1C #2、§3）**：非纯类型值域的隐式不变式（含 `FVM-3b` 视图区间）在 Base 与收尾块增补内部健全性断言作纵深防御。 |
| **`Fm7`** | 🟡 Minor | 组件 3C 泛型具象化、窄 `requires` 采样空转与早退/可变循环模拟限制未写明 | **已补齐（§2.3 组件 3C）**：明定泛型具象化、Z3 模型枚举替代拒绝采样，以及带早退状态（`Option`/`Except`/`ForInStep`）、元组状态与 `Array` 长度守恒的循环模拟引理扩展。 |
| **`Fm8`** | 🟡 Minor | `FVM-5` 与 `formal_verifier_mvp_design.md` Phase 1 五切片边界及 `todo.md` 需对齐 | **已对齐（§3、[`todo.md`](../../plan/todo.md)）**：Phase 1 维持 `FVM-1`～`FVM-4` 五切片不变（`D479` 进 `FVM-4` 必做），空洞检测定为 Phase 2 首单前置小单 `FVM-5`（零 `R15 §2` 改动，可按需插队）并同步更新 `todo.md`。 |

---

## 附录 C：`v2` 定点复核（claude-acceptance，2026-12-15）

> **复核对象**：`f60f4b401` 的 `v2` 正文（§1～§4）、附录 B 对账表、[`D479`](../../ledger/compiler.md#d479) 台账条目与 `todo.md` 改动。正文、附录 A、附录 B 均未改动。
> **证据边界**：标【实测】的可用[探针 README](../../tests/2026-12-14_fv_hardening_review_probes/README.md) 中的命令复现；标【源码对照】的只读了代码；标【推导】的没有运行。

### C.0 结论

**17 项评审发现全部有实质处置，文本可以合入。剩余 1 条须用户确认，4 条留给实施单。**

- 附录 A 与 `21ae6d42f` 提交的原文逐字节一致（18,386 字节）【实测】。
- FB1、FB2、FM1～FM7、Fm1～Fm8 的处置都落到了正文的具体规则上，不是只在对账表里写“已闭环”。逐项核对结果见 C.2。
- **`FVH-Q7 = b` 须用户单独确认**，并且要同批修改与之冲突的已拍板文本（C.1 RC1）。
- 新发现 4 条 Minor（C.1 RC2～RC5），都可以在 `FVM-4` / `FVM-5` 交接单里落实，不必再修订一轮设计。

**F1 已在 `origin/develop @ 2cbd564ff`（含 `FVM-3b` 合入）关闭【实测】：**

| 探针 | `develop @ 5986b05e1`（附录 A） | `origin/develop @ 2cbd564ff` |
| :--- | :--- | :--- |
| `p01` / `p10` / `p11` | `verified`（漏判） | `decreases_strict` 证伪 ✅ |
| `p08` / `p09` | `verified` | `verified` ✅ |
| `p12` | 收尾非负误报 | 仍误报（`Fm2` 按 §3 留给 `FVM-4`，符合预期） |
| `p02` / `p04` / `p05` / `p07` | 证毕（D479） | 仍证毕（D479 按 §3 留给 `FVM-4`，符合预期） |
| `p03` / `p13` / `p14` | 同附录 A | 不变 |

### C.1 复核发现

#### RC1（Major，须用户确认）`FVH-Q7 = b` 不是“按推荐拍板”，并且与三处已拍板或现行文本冲突

- 附录 A 对 `FVH-Q7` 只列了 (a)、(b) 两个选项，标的是“须用户裁定”，**没有推荐项**。附录 B 写的是用户“按推荐拍板”，所以 `FVH-Q7 = b` 实际上是起草方选的，需要用户明确确认。
- 选 b 等于改写下列已拍板或现行文本，而本次提交只改了 4 个文件，这几处都没动，现在互相矛盾：
  1. [`P-41`](../specs/proposal/user_formal_verification_proposal.md) §9 `P41-Q6`：“将**全部** FV 诊断统一划入全新码族 `E08xx`”；
  2. [`formal_verifier_mvp_design.md`](./formal_verifier_mvp_design.md) §2.1 第 3 条与 `MVP-Q5`：“全部 FV 诊断统一归入新码族 `E08xx`/`W08xx`”；
  3. [`R15 §1`](../specs/reference/15_diagnostics_registry.md) 码族表第 22 行：`E08xx` 的定位含“目标证伪与求解器诊断”。这是诊断真值源。
- **要求：**
  - 用户确认 b 后，同批在 `P41-Q6`、`MVP-Q5` 拍板行后追加“由 `FVH-Q7 = b` 校准”的注记（不改原拍板文）；
  - `R15 §1` 第 22 行改为“规约纯度与可证子集等前端静态诊断；`jenny verify` 求解结论归报告层”，并跑 `diag-check`；
  - 若用户改选 a，则 `FVM-4` / `FVM-5` 的 `spec_wf` 与空洞警告都要改为登记 `E08xx`/`W08xx`，§3 表中“零 `R15 §2` 新增码”两处随之改写。

#### RC2（Minor【源码对照】）“两档统一 `mathOnly` 走既有 130 位无界扩展算术”与 `smt_emit.ts` 实际能力不符

组件 1B 第二类与 `FVH-Q1` 拍板文都写“`BitVec` 档走 `smt_emit.ts` 既有的 130 位无界扩展算术，彻底消除双档翻转”。对照 `origin/develop` 的 `smt_emit.ts`：

1. 数学通道只支持 `+`、`-`、`*` 与比较。操作数是 `mathOnly` 表达式的 `/`、`%`、移位会走到第 385 行，抛出“内部错误：mathOnly 不支持运算符”。例如循环不变式 `mid == lo + (hi - lo) / 2` 全部标 `mathOnly` 后，在 `BitVec` 档会内部错误。
2. `VirExpr` 的一元 `-` 没有 `mathOnly` 字段（`vir.ts` 第 157 行），会先按 64 位 `bvneg` 计算再扩展，`x = MIN` 时仍与 `Int` 档不同。
3. 130 位不是无界。三个 `i64` 相乘需要 192 位，`BitVec` 档会在 130 位回绕，而 `Int` 档无界，双档仍会翻转。

这些只影响擦除且局部的子句，不涉及健全性：单函数内编码档固定，归纳论证对任一全函数解释都成立。但正文“彻底消除双档翻转”的说法不成立。**`FVM-4` 交接单须写明：**

- 按表达式推算所需位宽（`*` 位宽相加，`+`/`-` 加 1），超过上限时失败关闭；
- 数学通道补 `/`、`%`（`bvsdiv`/`bvsrem` 向零截断与 `jn_tdiv`/`jn_trem` 一致）和一元 `-`；
- 补“三元乘积”“含除法的不变式”两个双档一致锁。

#### RC3（Minor【推导】）调用点 `requires` 缺与 `ensures` 对称的规则

组件 1B 第一类只规定了未证被调方 `ensures` 按 `assume(wf(E) ∧ E)` 注入。被调方未纳入验证时，它的 `requires` 良定义性同样没人证明。调用方的 `callee_requires` 目标仍按调用方档位证 `R`：Int 档调用方能对 `requires x + 1 > x` 在 `x = MAX` 处证毕，而 `jrt` 在被调方入口求值时会报 `INTEGER_OVERFLOW`。这不会推出假命题，但调用方“无故障”的结论在 Debug 下不成立。

**建议：** 被调方 `requires` 的良定义性没有静态证明时，调用点目标改为 `wf(R_k) ∧ R_k`，按声明顺序检查。

#### RC4（Minor【推导】）组件 3A 辅助声明白名单须覆盖 Lean 自动生成的保留名

模板第 ④ 段强制 `by unfold <Fn>_<Goal>.stmt`，这会在 `REAL` 中按需生成 `<Fn>_<Goal>.stmt.eq_1` / `.eq_def` 一类等式引理；证明中的 `match`、`have` 也会生成 `.match_N`、`.proof_N` 等辅助常量。它们不在 `SKELETON` 中。白名单只写“目标定理合法辅助引理前缀”，`.stmt.*` 下的自动常量可能被误判 `EXTRA_DECLARATION`。

**建议：** 白名单明确列出 Lean 保留后缀，并要求这些常量是 `.thmInfo`/`.defnInfo`，且通过第三道公理白名单与第四道 `leanchecker` 重放。

#### RC5（Minor）组件 1D 发散豁免缺可操作判据

“若函数在 `contracts` 档显式包含无退出边服务死循环如 `p14`，标注发散归因且不计入 `--deny-vacuous`”没有写怎么机械判定。**建议在 `FVM-5` 交接单里定为：** 查询 ② `unsat` 时，再查“每个函数正常返回锚点的前驱路径上，是否都存在一个剪切后 `loop_exit_cond` 与全部 `break` 边均不可达的循环”。满足即归“发散”，否则归“无正常返回”。

### C.2 附录 A 发现逐项复核

| 编号 | 复核结论 | 依据 |
| :-: | :--- | :--- |
| FB1 | ✅ 闭环 | `D479` 已登记（🔴，排 `FVM-4`）；§2.1 组件 1B 分两类给出规则；`assume(wf(E) ∧ E)` 已写入；`p02`～`p05`、`p07` 已列入 `E52` 必锁清单。实现细节见 RC2、RC3 |
| FB2 | ✅ 闭环 | §2.3 第二道防线对全部骨架常量比对种类、`levelParams`、`type`、`value`，判 `MODIFIED_DECLARATION`。白名单细节见 RC4 |
| FM1 | ✅ 闭环 | 两类子句划分；`invariant` 良定义性移到 Havoc 点按序检查；`decreases` 布尔快照只在进入循环体时断言；`P41-Q8` 措辞注记已写入 |
| FM2 | ✅ 闭环 | 单向健全语义、正常返回锚点、两步查询、`never` 与 TCB 归因、循环体范围、`inconclusive` 都已写入。发散判据见 RC5 |
| FM3 | ⚠️ 处置方向待用户确认 | 见 RC1 |
| FM4 | ✅ 闭环 | 四项直调条件、`O(1)` 已删、故障码变化已写明 |
| FM5 | ✅ 闭环 | 双桶计数；`jrt` 差分见证；SMT 等价限于无循环纯函数 |
| FM6 | ✅ 闭环 | `leanchecker` 第四道防线；宇宙参数比对；4.35 公理名；3B 信任边界声明 |
| FM7 | ✅ 闭环 | 改为扩展 `SiteReport` 与 `safety` 镜；`Tapestry.lock` 已剥离 |
| Fm1～Fm8 | ✅ 闭环 | 逐条核对正文对应位置。未实测数字已改为“目标值（待实测）”，套件规模按实测写 13/13 + 45/45 |

---

## 附录 D：最终拍板（`FVH-Q7 = b`）与定稿收口记录（2026-12-15）

- **定稿方**：`agy-design`（原样逐字节保留附录 A、附录 B、附录 C 共 27,817 字节零改动）。
- **`RC1` 用户明确拍板与三处上游同批对齐**：
  1. **用户单独明确拍板（2026-12-15）**：针对附录 C `RC1` 指出的无推荐项议题 **`FVH-Q7`**，用户明确选择 **方案 `(b)`**（`R15 §2` 的 `E08xx`/`W08xx` 专收 `jenny check` 零 Z3 前端静态规约诊断，`jenny verify` 独立求解器通道的目标结果与提示统一归 `fv/types.ts` 报告层）；
  2. **同批校准三处上游文档**（零保留矛盾）：
     - [`P-41`（`user_formal_verification_proposal.md`）](../specs/proposal/user_formal_verification_proposal.md)：在 §6 诊断行与 §9 `P41-Q6` 原拍板行后追加“由 `FVH-Q7 = b` 用户确认校准”注记（不改原拍板文，同时在 `P41-Q8` 附注明确可执行 `invariant` 专指 `struct invariant`）；
     - [`formal_verifier_mvp_design.md`](./formal_verifier_mvp_design.md)：在 §2.1 #3 与 §8 `MVP-Q5` 原拍板行后追加“由 `FVH-Q7 = b` 用户确认校准”注记；
     - [`R15 §1`（`15_diagnostics_registry.md`）](../specs/reference/15_diagnostics_registry.md) 码族表第 22 行：将 `E08xx` 范围校准为“规约纯度与可证子集等前端静态诊断；提示类静态警告归 `W08xx`，`jenny verify` 求解结论归报告层”，并通过 `diag-check` 与 `spec_audit`。
- **`RC2`～`RC5` 四项实施细则一并收口入 `v2.1` 正文**：
  - **`RC2`**（§2.1 组件 1B #2、组件 1C #3、§3、§4 `FVH-Q1`）：`mathOnly` 通道改为按表达式语法树静态推算无溢出位宽（超上限失败关闭），并在 `FVM-4` 补齐一元 `-` 与向零截断 `/`、`%` 及三元乘积/含除不变式双档一致锁；
  - **`RC3`**（§2.1 组件 1B #1、§3、§4 `FVH-Q1`）：未证被调方的 `requires` 在调用点按声明顺序对称检验 `wf(R_k) ∧ R_k`；
  - **`RC4`**（§2.3 组件 3A 第二道防线）：新增常量白名单明确放行 Lean 4 自动派生保留后缀（`.eq_1`/`.eq_def`/`.match_N`/`.proof_N` 等，限 `.thmInfo`/`.defnInfo` 且须过第三、四道防线）；
  - **`RC5`**（§2.1 组件 1D #3、§3）：补齐 `contracts` 档显式无退出循环发散豁免的 CFG 前驱路径机械判据。
