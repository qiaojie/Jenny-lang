# T-20261205-slice-c-2-literals-shells：切片 C-2 —— 字面量、容器与控制流四壳统一迁移，退役 `FlexMask`（关 `D327`/`D348`/`D349`）

- **来自 / 交给：** 用户拍板（2026-12-02 确认 `C-1`～`C-4` 拆单与 `Q1`/`Q2`/`Q3` 全选 A）→ `agy-code`（实施）→ `claude-acceptance`（独立验收）
- **所属批次：** [`B-20261205-slice-c-solver`](../orchestrator/batches/B-20261205-slice-c-solver/plan.md)（第 2 / 4 单，串行，依赖 `C-1`，`step0_required: true`）
- **分支和起点：** `orch/T-20261205-slice-c-2-literals-shells`，起点为 `C-1` 合入后的 `develop`
- **权威结构设计卡：** [`docs/plan/archive/slice_c_inference_engine_design.md`](../plan/archive/slice_c_inference_engine_design.md) `v3`（已验收定案 `0c416d2d` + 2026-12-05 按 `Q3=A` 补齐 `D349`）
- **第 0 步核对目的（轻量）：** 本设计卡基线为 `b0381a12`，此后 `develop` 合入了 `Builtin-Prep-1`～`3` 与 `P-38`（`mut []T`）。开工第 0 步仅核对 `decl_check/` 相对 `b0381a12` 的增量触点（含 `FlexMask` 当前精确命中位置、数组/切片字面量与四壳新分支），确认无未预见冲突后立即放行，不重写设计卡。
- **落地的提案：** 无（仅落地用户 `Q1` 选 A `S-3` 与 `Q3` 选 A `D349` 两项已拍板按规范改正）。
- **关联台账（本单关闭 3 条）：** [`docs/ledger/compiler.md`](../ledger/compiler.md) 中的 **`D327`**、**`D348`**、**`D349`**。

---

## 1. 要做什么

1. **将字面量、容器与控制流四壳全面迁入 `solver.ts`（设计卡 §3.1–§3.3）**：
   - 标量/负号字面量（含 `-N` 与 `-(128)` 括号透明规则）、二元/算术/移位/比较/区间（含 `.iterate()` 透传）、元组/数组字面量；
   - 四种控制流壳（`if` / `match` / `catch` / `??`）统一收口到单一入口 `collectShell(session, e, sh, ctx, env)` 与三态 `ShellContext`（`expected` / `value` / `discard`），严守 **`FC-6`**（丢弃位严格复位）、**`FC-7`**（`coerce` 只挂叶子，绝不挂壳节点）、**`FC-8`**（`MatchExpr` 穷尽与 `never` 分离）；
   - **`UnaryExpr("*")`（`FC-9`，关闭 `D327`）**：移除 `literalOnly` 早退静默 `return`，非引用标量（含 `*2`）统一经 `derefOf` 稳定报 `E0345` 并落哨兵，零 `TyCoverageError`；
   - **`CastExpr`（`.as<T>()`，`FC-11` 前半，关闭 `D348`）**：经求解器以 `ShellContext = value` 收集任意接收者（含四壳 `if`/`match`/`catch`/`??`）并提交自身与接收者 `e.ty`，零 `TyCoverageError`。
2. **落实已拍板的两项按规范改正**：
   - **`S-3`（`Q1` 选 A）**：壳内含字面量元组与浮点字面量合流（如 `s03_tuple_lit_float_join.jn`）统一报 **`E0313`**；
   - **`D349`（`Q3` 选 A）**：`null` 与浮点字面量同壳合流进入可空整数去向（`d349_null_float_into_nullable_int.jn` `f1`～`f3`）按规则 N.1 对浮点叶子报 **`E0313`**；
   - 其余非白名单程序（含 `s04` 保持 2 条 `E0345`、`a3` 等级联条数）须与 `HEAD` 保持 **100% 零差异**（由 `solver_diff.ts` 全量逐节点兜底）。
3. **彻底退役 `FlexMask` 及相关补丁（设计卡 §1.2 A.2.1）**：
   - 彻底删除 `FlexMask`、`FlexType`、`fixedFlex`、`joinFlexFallbackTy`、`unifyFlexForParam`、`resolveExprTypeFlex`、`resolveExprTypeFlexInner`（`git grep` 命中清零为 **0**）。
4. **补齐测试与语料锁（先红后绿，一分支一文件）**：
   - 在 `compiler/tests/spec_corpus/` 补齐 `D327`（`*2` 报 `E0345`）、`s03`（`E0313`）、`D349`（`f1`～`f3` 报 `E0313`，含 `if`/`match`/`??`）反例语料及 `D348`（四壳 `.as<T>()`）正例语料；
   - 核对 `SH/` 矩阵全 **88 格**与 `E27`/`E28`/`E29`/`E32` 全绿。
5. **更新台账**：在 `docs/ledger/compiler.md` 为 `D327`、`D348`、`D349` 末尾追加“已修，待独立验收”。

---

## 2. 不做什么

1. 本单**不删除** `D41` 四张归并表（`callInst`/`ctorInst`/`assocAmbig`/`assocOverlap`）——留给 `C-3`；
2. 不提前关闭 `D41`/`D308`/`D282`/`D331`/`D347`/`D139`，严禁顺手混修不同根台账（如 `D381`/`D318`/`D313`/`D293`/`D249`）；
3. 不修改 `core/ast.ts`、`backend/lower/`、`runtime/jrt.ts`、`docs/design/specs/`、`library/`、`formal/`；
4. 严禁新增 `TEMP(Txx)` 或生产期双跑开关。

---

## 3. 完成标准（提交态全绿）

1. `git grep -nE 'FlexMask|FlexType|fixedFlex|joinFlexFallbackTy|unifyFlexForParam|resolveExprTypeFlex' compiler/src/` 命中 **0** 处；
2. 离线双树对拍 `cd compiler && node tools/solver_diff.ts --base <merge-base>`（含白名单：仅 `S-3`、`D349`、`D327`、`D348` 四项）**白名单外差异 0**；
3. `tools/impact_scan.ts` 全仓可比文件预测外变化 **0**；
4. `cd compiler && node tools/regress.ts`（含 `E16`、`E27`–`E38`、`SH/` 88/88、`E47`）全项通过；`ty_audit --gate` 覆盖率 **100.0%**、写入冲突 **0**；另跑一个本批次新种子 `fuzz --n 3000` 健全性缺陷 **0 / 0**；
5. 导出副本上执行设计卡 §5.4 `C-2` 全部撤回变异 **`M2-1`～`M2-5`**（外加 `D349` 撤回刀），全部精准变红并记入日志；
6. 日志逐号回填 `FC-1`～`FC-4`、`FC-6`～`FC-9`、`FC-11`（`CastExpr`）、`FC-12` 的 `文件:行号` 及 `patch_census.py` 实测；
7. `node tools/preflight.ts --task T-20261205-slice-c-2-literals-shells --base develop` 退出码 `0`。

## 第 0 步核对补充（claude-acceptance，2026-12-06）

以下为第 0 步核对的工程/验证补充，实施时一并落实（不再折返重写第 0 步）；若其中任一条与现行规范明文或基线行为冲突（疑似新增未裁定语义规则），不得照改，须立即停下报 NEED_HUMAN 请用户裁定：

- 【确认项 1 答复：放行】同意把 E0345-N376～N379 迁到 E0313-N31～N34，并把 H11_tuple_i64_to_f64/{s2a,s2b,s2c}.jn 纳入 S-3 白名单与 impact-predict。裁断依据：铁律 1 对应的现行规范 R02 §1.1 第 4 条（浮点字面量出现在整数上下文报 E0313）；设计卡 §4 FC-3 明文“稳定报 E0313，守住 SH/*/mix_cont_bad 与 S2 反例”，而 S2 指 G-41 Q3 的 S2，包含数组形式 s2a/s2c，比 §5.1 白名单里“壳内（如 s03）”的概括写法更具体；Q1 决策单的理由本身就是“报错码统一”，只是错误码变化，接受集合不变。执行要求：① solver_diff 的 S-3 白名单逐文件列出 s03、s2a、s2b、s2c 和 4 条迁移语料，不用通配；② 迁移后的文件头 spec 行改引 R02 §1.1 第 4 条与 S-3（Q1=A），expect 改为 E0313，旧的 E0345-N376～N379 文件删除，不留重复；③ 编号先给迁移语料（N31～N34），新增的 s03 与 D349 f1～f3 语料从 E0313-N35 起顺延，避免撞号；④ 在任务日志“需留意事项”中注明，这些用例在 G-41 时期写成 E0345 是 FlexMask 的实现产物，不是用户裁定的结果。
- 【确认项 2 答复：放行，附条件】同意 callArgTys、instantiateSig 步骤 3b、inferCtorFieldArg 和变体 ConstructExpr 改用 solver.ts 的只读探阶段 SolveSession + InferTy + unifyJoin 衔接，作为过渡，待 C-3 整体切入单趟实例化。条件：① 探阶段不写 e.ty/e.inst，所有写入走 effect()，并受 probing() 屏蔽；不新增 Map 旁注表或模块级可变状态，patch_census 的 T 维持 4、K 维持 0；② E0312-P11 与 G-41 H06 gen_l/gen_r（`id2(1, 2.5)` 推为 f64、`P { a: 1, b: 2.5 }` 顺序无关、E0339-N191）必须在 solver_diff 中零差异，任何 callInst/ctorInst 结果漂移都算白名单外差异，直接阻断。
- 【确认项 3 答复：放行】commitSession 把 slot.coerce 与 pendingCoerces 合并成每个节点只写一次。请在 solver_tests（E47）补 1 条单元用例：同一叶子同时有 ToDyn 与 InferNullable/NullLift，断言只写入一次、无覆写，且 FC-2 不误报；任务日志单列 H13/H20 在 solver_diff 下的逐节点对拍结论。
- 【撤回变异补充】M2-6（D349 撤回刀）须同时令 if（f1）、if+??（f2）、match+??（f3）三条单分支语料全部变红。M2-4 的两种撤回方式（宽化为 f64、退回 E0345）各实施一次并分别记录，宽化那种还须令迁移后的 E0313-N31/N32（数组孪生）变红。
- 【交接单条款裁断】交接单 §2 第 3 条“不修改 docs/design/specs/”指规范卷正文。如果 regress --catalog 一致性检查要求同步，允许在 docs/design/specs/tests/regression_catalog.md 只更新 E16 一行的语料计数与说明（属 docs(regress) 范畴），不改该目录下任何规范正文与历史记录。

---

## 完成情况汇总

- **状态：** 🔎 自检通过，待独立验收
- **实施者 / 日期：** `agy-code`，2026-12-06
- **提交记录：** 第 0 步 `c0b7f72f`；实施主体 `31a822b4`；`impact_scan` 算术可空修复与 `impact-predict` 补齐 `9faf207f`；收尾文档提交见本分支最新提交。
- **核心交付：**
  1. 字面量、容器、二元/移位/比较/区间与控制流四壳（`if`/`match`/`catch`/`??`）全面迁入 `solver.ts` 与统一三态 `collectShell(ShellContext)`，守住 `FC-1`～`FC-4`、`FC-6`～`FC-9`、`FC-11`（`CastExpr`）、`FC-12`（逐号 `文件:行号` 见[任务日志](../log/tasks/T-20261205-slice-c-2-literals-shells.md) §6.4）；
  2. 彻底退役 `FlexMask`/`FlexType`/`fixedFlex`/`joinFlexFallbackTy`/`unifyFlexForParam`/`resolveExprTypeFlex`（`compiler/src/` 命中 **132 → 0**）；
  3. 落实 `Q1=A`（`S-3` 统一报 `E0313`，迁移 `E0345-N376`～`N379` → `E0313-N31`～`N34`，新增 `E0313-N35`）与 `Q3=A`（`D349` `unwrapLitTarget` + 规则 N.1 报 `E0313`，新增单分支语料 `E0313-N36`～`N38`）；关闭 `D327`（`E0345-N431`）与 `D348`（`E0345-P117`）；`commitSession` 合并同节点 `coerce` 单次写入（`E47` #40）；
  4. 更新 [`docs/ledger/compiler.md`](../ledger/compiler.md) `D327`/`D348`/`D349` 状态轨迹为“已修，待独立验收”；登记本批次 fuzz 种子 `464971002`（未修改 `docs/design/specs/` 与全局 `fuzz_seeds.json`）。
- **提交态实测（`9faf207f`）：**
  - `node tools/orchestrator.ts verify`：**✅ 通过**（`regress` **47/47**、`regress --catalog` 一致、`preflight` 通过、`impact_scan` 预测外 **0**、`patch_census` `S=78 F=29(+1) T=9 R=262(-2) W=127(-1) K=47 G=12`，`decl_check/` `T=4 K=0`）；
  - `node tools/solver_diff.ts --base 54ba2fed`：**10,967 单元、306,486 Core 节点，白名单命中 0，预测外差异 0**（含 `E0312-P11`、`E0339-N191`；另实测 `G-41 H06 gen_l/gen_r` 与 `H13`/`H20` 逐节点 0 差异）；
  - `node tools/ty_audit.ts --gate`（含于 `E36`）：覆盖率 **100.0%**，7,711 单元 / 772,144 次求值，写入冲突 **0**；
  - `node tools/fuzz.ts --n 3000 --seed 464971002 --show 0`：2,044 变异体，接受 301，拒绝 1,743，健全性缺陷 **0 / 0**，审计缺陷 **0**；
  - 导出副本 7 刀撤回变异（`M2-1`～`M2-5` 含 `M2-4` 双变体 + `M2-6` `D349` 三条单分支同红）：**7 / 7 精准变红**。
- **未做 / 交接：** `D41` 四张归并表与 `callArgTys`/`instantiateSig` 3b/`inferCtorFieldArg`/变体 `ConstructExpr` 探阶段衔接、以及 `D41`/`D308`/`D282`/`D331`/`D347`/`D139` 留待 `C-3`/`C-4`。

---

## 验收结论

- **结论：** 退回返工
- **验收线 / 日期：** `claude-acceptance`，2026-12-06（`ACCEPTING` 首轮，验收对象 `d7848fb8`）
- **报告：** [`docs/tests/2026-12-06_slice_c_2_literals_shells_acceptance.md`](../tests/2026-12-06_slice_c_2_literals_shells_acceptance.md)；留出探针 [`2026-12-06_slice_c_2_literals_shells_acceptance_probes/`](../design/archive/v0.2-acceptance-probes/2026-12-06_slice_c_2_literals_shells_acceptance_probes/)（`bash run.sh <仓库根>`）
- **退回原因：** 本单引入 1 处回归（同一根因）——字面量移位（如 `1 << 3`）在 `.as<T>()` 接收者、元组分量、两元素均为移位的数组字面量、泛型实参元组中时，`solver.ts` 只读求解不对挂起 `Shift` 左侧的 `?int` 做自然型兜底：`.as` 位抛 `TyCoverageError`，其余位置误报 `E0348`（探针 `R01`–`R09`、`H34`、`M07`、`M10`；基线全部零诊断通过且实跑正确）。属合法程序被拒，不计健全性缺陷。
- **返工条目：**
  1. 在 `solver.ts` 根本修复：`solveInferExpr` Phase 2b、`solveArrayLitInfer`、泛型兜底（`collectProbeInfers`/`solveParamFallbackInfer`）遇挂起 `Shift` 结果变量时把左操作数 `?int` 默认化为 `i64`；不得在 `CastExpr`/元组分支按语法形状特判。留出探针 `run.sh` 须全绿（`R09` 恢复 `E0345`）。
  2. `spec_corpus` 补正例语料锁（先红后绿、一分支一文件，含 `test` 实跑）：`.as` 接收者、元组分量、双移位数组、泛型元组实参四个位置。
  3. 给 `9faf207f` 算术不提升可空守卫补反例语料锁（如 `val c: i64? = 1 + a` 报 `E0345`）；当前撤回该守卫后 `spec_corpus` 仍全绿。
  4. 重跑 `solver_diff`（白名单外差异 0）、`regress`、探针 `run.sh`，日志记录条目 1 的撤回变异。
- **核对通过项：** `FlexMask` 系列命中 0；`D327`/`D348`/`D349`/`S-3` 主路径五维探针全部符合（基线对应 28 项不符已修复）；`coerce` 合并单写；撤回变异 MX-1～MX-3 精准变红；台账只追加；范围未越界。台账本轮不追加“已验收”。

---

## 完成情况汇总（返工）

- **状态：** 🔎 自检通过，待独立验收
- **实施者 / 日期：** `agy-code`，2026-12-06
- **返工提交：** `39f7ee6b`（`solver.ts` 挂起 `Shift` 自然型兜底根本修复 + `E47 #41` + 5 条单分支语料锁）、`45ae3d1c`（`E0345-P121` `exec: driver` 标注）；收尾文档提交见本分支最新提交。
- **返工 4 项落实：**
  1. **字面量移位只读求解自然型兜底（根本修复）**：`solver.ts` 新增 `pendingShiftsForRoot`，令 `hasNaturalType` 与 `defaultNaturalVarsIn` 统一看穿挂起 `Shift` 左操作数 `?int`（含嵌套移位、拒 `?float`/`?opt_int`），`runPhase2a` 支持 `Shift.res` 反向传播，`cloneInferInto` 同步克隆挂起 `Shift` 约束；零语法形状特判。
  2. **正例语料锁（先红后绿、一分支一文件、含 `test` 实跑）**：新增 `E0345-P118.jn`（`.as<T>()` 接收者）、`E0345-P119.jn`（元组分量）、`E0345-P120.jn`（双移位数组字面量）、`E0345-P121.jn`（泛型实参元组）及 `E47` 单测 #41。
  3. **算术不提升可空守卫反例锁**：新增 `E0345-N432.jn`（`val c: i64? = 1 + a` 期望 `E0345`），撤回守卫可让 `spec_corpus` 精准变红。
  4. **台账**：`docs/ledger/compiler.md` 中 `D327`/`D348`/`D349` 已在首轮保持“已修，待独立验收”，本轮无需新增或改写台账。
- **返工提交态实测（`45ae3d1c`，merge-base `2fac4229`）：**
  - `node tools/orchestrator.ts verify`：**✅ 通过**（`regress` **47/47**，`E16` 3,104/3,104，`E47` 41/41，`regress --catalog` 一致，`impact_scan` 预测外 **0**，`patch_census` `S=78 F=29(+1) T=9 R=262(-2) W=127(-1) K=47 G=12`）；
  - `node tools/solver_diff.ts --base 2fac4229`：**10,967 单元、306,486 Core 节点，白名单命中 0，预测外差异 0**；
  - 验收留出探针 `run.sh`：**退出码 0，79 / 79 全部 OK**（`H34`/`M07`/`M10`/`R01`～`R09` 全绿，`R09` 恢复报 `E0345`）；
  - 导出副本撤回变异：**`M2-R1`**（`E0345-P118`～`P121` 全红 + `E47` exit=1）与 **`M2-R2`**（`E0345-N432` 改报 `E0339`、`spec_corpus` exit=1）均精准变红。

---

## 复核结论

- **结论：** 退回返工
- **验收线 / 日期：** `claude-acceptance`，2026-12-06（`ACCEPTING` 复核轮，验收对象 `f50fa1a1`）
- **报告：** [`docs/tests/2026-12-06_slice_c_2_literals_shells_acceptance_rework.md`](../tests/2026-12-06_slice_c_2_literals_shells_acceptance_rework.md)；留出探针同目录 `2026-12-06_slice_c_2_literals_shells_acceptance_probes/`（本轮新增 `rework/S01`–`S15`）
- **首轮返工条目：** 4 条全部做到（首轮 79 个留出探针全部符合；`E0345-P118`～`P121`、`N432` 的撤回变异精准变红）。
- **退回原因（本单健全性缺陷 1 个）：** 整数字面量移位进浮点去向（`val a: f64 = 1 << 1`、`f64` 形参实参、`(1 << 1) + 0.5`、浮点元组分量 / 数组元素、与 `2.5` 在数组 / 壳内合流）零诊断放行，`jrt` 报 illtyped；基线报 `E0339`/`E0345`。首轮待验树 `d7848fb8` 已存在（首轮验收漏测）。根因与首轮回归相同：`solver.ts` 的 `Shift` 约束结果变量没有和左操作数绑成同一类型，浮点期望被跳过、左侧默认成 `i64`。同类问题连续两轮出现，按铁律 5 先写结构修法。
- **返工条目：**
  1. 结构修法：`Shift` 结果类型直接等于左操作数类型（同一类型变量），退掉首轮的看穿 / 反传补强；浮点去向必须拒绝，报 `E0339` 还是 `E0345` 由实施方对照 `R02 §1.1` 移位条款与 `R03 §1.2` 写明依据，两种读法都成立时停下报 `NEED_HUMAN`。留出探针 `run.sh` 须全部符合。
  2. 补反例语料锁（一分支一文件）：`val` 标注 `f64`、`return` 浮点、`f32`、浮点算术混用、浮点形参实参、元组浮点分量、浮点数组元素、与 `2.5` 在数组 / 壳内合流。
  3. `1 << 2.5` 浮点移位量恢复按 `R02 §1.1` 第 4 条报 `E0313`（基线口径），补语料锁。
  4. 重跑 `solver_diff`（白名单外差异 0）、`regress`、`run.sh`，记录条目 1 的撤回变异，并对每处修复标明根本 / 临时。
- 台账本轮不追加“已验收”。

---

## 人工决策记录（Q1：第 2 轮验收仍有健全性缺陷（1 个））

- **选择：** A（A（推荐）：按建议处理后续跑）；动作：resume（→ IMPLEMENTING）
- **说明：** 按建议
- **拍板人与时间：** human，2026-12-06 20:59:53 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261205-slice-c-solver/decisions/T-20261205-slice-c-2-literals-shells_Q1.md`

---

## 完成情况汇总（返工）

- **状态：** 🔎 自检通过，待独立验收
- **实施者 / 日期：** `agy-code`，2026-12-06（二轮结构返工，落实决策单 `Q1=A` 与铁律 5 结构修法）
- **本轮提交：** `965441b3`（`solver.ts` 结构重构净删 47 行 + `E47 #41` + 10 条单分支反例语料 `E0339-N206`～`N214`、`E0313-N39`）；收尾文档提交见本分支最新提交。
- **返工 4 项落实（均为根本解决 / 测试锁，无临时补丁）：**
  1. **结构修法（根本解决）**：彻底退掉首轮 `pendingShiftsForRoot` 看穿与克隆补强；`collectExprInfer` 对 `<<`/`>>` 直接复用并返回左操作数 `InferTy`（直接表达 `R02 §1.1` 移位结果类型 = 左操作数类型）；`runPhase2a` `Shift` 按权威设计卡 §3.1.4 将数值期望（含 `f64`/`f32`）下推至 `lhs` 并同步结算浮点 `res`，使浮点去向（含与 `2.5` 在数组/壳内合流）统一由 `R03 §1.2` 第三类报 `E0339`（与位运算 `val a: f64 = 1 & 2` 及基线 `23dbe008` 100% 一致；详见[任务日志](../log/tasks/T-20261205-slice-c-2-literals-shells.md) §8.1）。
  2. **浮点移位反例语料锁（先红后绿、一分支一文件）**：新增 `E0339-N206`～`N214`（9 条全覆盖 `val f64`、`return f64`、`val f32`、浮点算术混用、浮点形参实参、元组浮点分量、浮点数组元素、与 `2.5` 数组合流与壳合流），及 `E47` 单测 #41。
  3. **浮点移位量恢复 `E0313`（根本解决 + 语料锁）**：`solveBinaryOperandsInfer` 移位分支在左操作数整型、右操作数为浮点字面量时保持 `rt1 = null`，恢复按 `R02 §1.1` 第 4 条报 `E0313`，新增单分支语料 `E0313-N39.jn`。
  4. **台账**：`docs/ledger/compiler.md` 中 `D327`/`D348`/`D349` 保持“已修，待独立验收”，本轮无新登记或改写台账。
- **提交态实测（`965441b3`，merge-base `23dbe008`）：**
  - `node tools/orchestrator.ts verify`：**✅ 通过**（`regress` **47/47**，`E16` 3,114/3,114，`E47` 41/41，`regress --catalog` 一致，`impact_scan` 预测外 **0**，`patch_census` `S=78 F=29(+1) T=9 R=262(-2) W=127(-1) K=47 G=12`）；
  - `node tools/solver_diff.ts --base 23dbe008`：**10,968 单元、306,486 Core 节点，白名单命中 0，预测外差异 0**；
  - 验收留出探针 `run.sh`：**退出码 0，94 / 94 全部 OK**（`rework/S01`～`S15` + 首轮 79 项全绿）；
  - 导出副本撤回变异：**`M2-R3a`**（`E0339-N206`～`N214` 9/9 全红 + `E47` exit=1）、**`M2-R3b`**（`E0345-P118`～`P121` 4/4 全红）、**`M2-R3c`**（`E0313-N39` 改报 `E0345` 变红）均精准变红。

---

## 复核结论

- **结论：** 待用户裁定
- **验收线 / 日期：** `claude-acceptance`，2026-12-06（`ACCEPTING` 第 3 轮，验收对象 `d01a29f7`；用户决策 Q1 选 A 后续跑）
- **报告：** [`docs/tests/2026-12-06_slice_c_2_literals_shells_acceptance_rework2.md`](../tests/2026-12-06_slice_c_2_literals_shells_acceptance_rework2.md)；留出探针新增 `rework2/`（`run.sh` 共 107 项：待验树 100 OK / 7 MISMATCH）
- **本单健全性缺陷：0。** 移位结果直接复用左操作数类型的结构修法根治了上一轮的浮点放行缺陷；首轮和一轮复核的 95 项探针全部符合；撤回变异 MZ-1～MZ-3 精准变红。
- **待裁定事项：** 移位量是含浮点字面量的 `if`/`match` 壳（`1 << (if c { 2.5 } else { 1.5 })` 等，探针 `rework2/T01`–`T04`）时，待验树报 `E0345`，基线报 `E0313`（`R02 §1.1` 第 4 条）。程序同样被拒，非健全性，首轮起就存在。上一轮返工条目 3 只按语法形状恢复了直接写法 `1 << 2.5` 的 `E0313`，和本项同根，已是第 3 轮。请用户在“收尾并登记台账”与“再返工一轮”之间选择。
- **新登记台账（基线既有，不计入本单）：** `D388`（`(1 + 1) ?? 2.5` 进 `f64` 放行、`jrt` illtyped）、`D389`（`(1 << x, 2).p0` 误报 `E0348`）。
- 台账 `D327`/`D348`/`D349` 本轮暂不追加“已验收”，待用户裁定后收尾。

---

## 人工决策记录（Q2：切片 C-2 二轮复核：结构修法（移位结果直接复用左操作数类型）根治了浮点放行缺陷，本单健全性缺陷清零，前两轮 95 项）

- **选择：** A（本单按已验收收尾，码漂移登记新台账留给切片 C 后续单（推荐））；动作：resume（→ ACCEPTING）
- **说明：** 按推荐收尾
- **拍板人与时间：** human，2026-12-06 21:38:07 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261205-slice-c-solver/decisions/T-20261205-slice-c-2-literals-shells_Q2.md`

---

## 复核结论

- **结论：** 已验收
- **验收线 / 日期：** `claude-acceptance`，2026-12-06（收尾轮；代码对象 `d01a29f7`，待验起点 `f36098d3`；用户决策 Q1=A、Q2=A）
- **报告：** [`docs/tests/2026-12-06_slice_c_2_literals_shells_acceptance_rework3.md`](../tests/2026-12-06_slice_c_2_literals_shells_acceptance_rework3.md)
- **核对：** 留出探针 107 项复跑结果为 100 OK / 7 MISMATCH，与二轮复核相同（7 项均已登记台账）；本单健全性缺陷 0；门禁采用主控事实块（regress 47/47、`impact_scan` 预测外 0、fuzz 种子 `464971005` 健全性缺陷 0/0）。
- **台账：** `D327`/`D348`/`D349` 已追加“已验收（根本）”，总览状态改为“已验收”；按 Q2=A 新登记 `D390`（移位量为含浮点字面量的壳时报 `E0345` 而非 `E0313`，非健全性，留切片 C 后续单）；`D388`/`D389`（基线既有）仍开放。
