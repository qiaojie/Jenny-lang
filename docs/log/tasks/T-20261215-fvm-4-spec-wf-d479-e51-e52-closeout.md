# 任务日志：T-20261215-fvm-4-spec-wf-d479-e51-e52-closeout（FVM-4）

- **任务 ID**：`T-20261215-fvm-4-spec-wf-d479-e51-e52-closeout`（`FVM-4`）
- **当前状态**：🔎 自检通过，待独立验收
- **所属批次**：`B-20261215-fvm-4`（形式化验证 Phase 1 MVP 第 5 刀收官单；与 `B-20261215-p06-2` 物理 0 文件重叠并行）
- **工作分支**：`orch/T-20261215-fvm-4-spec-wf-d479-e51-e52-closeout`
- **基准 `HEAD`**：`1ee7577ce`（对照基准：`develop` @ `37f12f193`，已确认 `develop` 为 `HEAD` 祖先，前置 `FVM-3b` `fcb5c18d3` 与加固细化方案 `v2.1` `1a70ef875` 均已合入）
- **代码实现提交**：`52cd6b0bc`（首轮实现）/ `541ee6a85`（返工轮补锁与文档对齐，`orchestrator.ts verify` 入账锚点）
- **执行方**：`agy-code`（实施线，第 0 步 + 编码实施 + 返工轮）
- **交接单**：[`docs/handoff/T-20261215-fvm-4-spec-wf-d479-e51-e52-closeout.md`](../../handoff/T-20261215-fvm-4-spec-wf-d479-e51-e52-closeout.md)
- **权威上位依据**：
  - [`fv_hardening_and_contract_audit_design.md v2.1`](../../design/tools/fv_hardening_and_contract_audit_design.md)（已整案拍板 `FVH-Q1`～`FVH-Q8` 含 `FVH-Q7 = b`：重点 §1.2、§1.4、§2.1 组件 1B / `Fm2` / `Fm6`、§3 `FVM-4` 范围、§4 裁定表、附录 C/D `RC2` / `RC3`）
  - [`formal_verifier_mvp_design.md v2.1`](../../design/tools/formal_verifier_mvp_design.md)（已整案拍板 `MVP-Q1`～`MVP-Q10`：重点 §2.1 #3、§3.2、§4.1、§5.1–§5.3、§6.3 `FVM-4`、§7 `S1`–`S10`、§8 `MVP-Q5`）
  - [`P-41 v2.1`](../../design/specs/proposal/user_formal_verification_proposal.md)（整案拍板，含 `FVH-Q7 = b` 校准注记）
  - [`R05 §2.2`](../../design/specs/reference/05_modules_blueprints_and_stdlib_surface.md#22-契约语法jenny_decl-内与两阶段验证)（L77–89：运行期求值契约 `requires`/`ensures`/`struct invariant` 与透明擦除规约循环 `invariant`/`decreases`、函数 `decreases` 的物理分野）、[`R15 §1`](../../design/specs/reference/15_diagnostics_registry.md)（L22：`E08xx` 专收前端静态诊断，`jenny verify` 结论归报告层）
  - 缺陷台账：[`D479`](../../ledger/compiler.md#d479)（🔴 Major Soundness 缺陷，本单根治并标 `待验收`）
  - 只读参考探针与前序验收报告：[`2026-12-14_fv_hardening_review_probes/README.md`](../../tests/2026-12-14_fv_hardening_review_probes/README.md)（`p01`–`p14`）、[`2026-12-13_fvm_2_scalar_loop_smt_z3_acceptance_rework.md`](../../tests/2026-12-13_fvm_2_scalar_loop_smt_z3_acceptance_rework.md)（遗留 `RB3` / `rw08`）、[`2026-12-14_fvm_3b_views_generics_std_slice_ops_acceptance_rework.md`](../../tests/2026-12-14_fvm_3b_views_generics_std_slice_ops_acceptance_rework.md)

---

## 1. 第 0 步触点扫描与基线实测盘点

### 1.1 基线环境与实测数字（`1ee7577ce`）

- **Z3 环境实测**：`which z3` → `/home/ubuntu/.local/bin/z3`（软链至 `/home/ubuntu/.local/share/z3/z3-5.4.1-arm64-glibc-2.38/bin/z3`）；`z3 --version` → `Z3 version 5.4.1 - 64 bit - build hashcode 145c0c51570a357cc558ce898ce77573ba9d4fbf`（满足 `>= 4.12.0`）。
- **既有 `fv` 双层套件实测**：`cd compiler && node tests/fv/run_tests.ts` 退出码 `0`（总耗时 64s）：
  - 纯 Node 单元套件：**19 / 19 通过**，失败 0；
  - 真实 Z3 健全性套件：**59 / 59 通过**，失败 0；非线性乘除：目标 5（证毕 4、证伪 1、unknown 0，耗时 1069ms）。
- **基线定向守卫与目录校验实测**：`cd compiler && node tools/regress.ts --only E8,E19,E37,E38,E43 && node tools/regress.ts --catalog` 退出码 `0`（总耗时 22.3s）：
  - `E8` 解析：38/38 通过（1.8s）；
  - `E19` 类型检查：`tsc` **0 错误**（21.2s）；
  - `E37` 模块级状态登记守卫：`src` 扫描 9 项（登记 9 项：复位 6、豁免 3），`runtime` 0/0，一致（13.0s）；
  - `E38` 检查耗时守卫：5 探针全在 CPU 阈值内（1.1s）；
  - `E43` 导入方向守卫：扫描 **158 个文件**，**0 处违规**（白名单 2 项命中 2 处），规则自检 **47/47**（1.9s）；
  - `--catalog`：出处 314 个 ID，清单 314 个 ID，一致。
- **现行 `compiler/src/fv/` 规模实测**：`wc -l compiler/src/fv/*.ts` 共 **17 个文件、13,284 行**。

### 1.2 全仓触点检索清单（逐文件结论，可供验收线同口径复核）

实际检索命令与目录（均不含 `.git` 依赖，验收线可在只读导出副本同口径复跑）：
1. `wc -l compiler/src/fv/*.ts`
2. `rg -n "^import " compiler/src/fv/`（核验 17 模块 DAG 与 `E43` 第 9 条白名单）
3. `rg -n "inSpecExpr|spec_wf|mathOnly|lowerSpecExpr|emitStructInvariants|collectTrustedWrites|checkTrustedExpr|emitReturnEnsures|lowerWhileStmt|lowerForStmt" compiler/src/fv/`
4. `rg -n "switch \(.*\.kind\)|case \"unit\"|case \"array_storage\"|case \"opaque_param\"|case \"int_wrap\"|case \"callee_requires\"|case \"fn_ensures\"" compiler/src/fv/`（系统清点 `VirType` / `VirExpr` / `VirStmt` / `GoalKind` 全部消费点）
5. `rg -n "\.kind" compiler/src/fv/counterexample.ts`
6. `rg -n "(requires|ensures|invariant).*(\+|\-|\*|/|%|<<|>>|\[)" compiler/tests/fv/` 与 `rg -n "panic_free|goals\.length|loop_inv_base|loop_inv_inductive|decreases_nonneg" compiler/tests/fv/`（核查既有 19 + 59 测试用例与 `spec_wf` / `Fm6` 的兼容性）
7. `rg -n "项通过|SKIPPED" tools/orchestrator/gates.ts compiler/tools/regress.ts compiler/tests/fv/`
8. `rg -n "E1[–-]E(48|50)" compiler/tools/regress.ts docs/design/specs/tests/regression_catalog.md`

| 命中文件 / 目录 | 现状规模 / 关键行号 | 处置 | 理由 |
| :--- | :--- | :---: | :--- |
| `compiler/src/fv/types.ts` | 197 行（`GoalKind` L47–62） | **改** | `GoalKind` 新增 `"spec_wf"`（严守 `FVH-Q7 = b`，零 `R15` / `registry.gen.ts` 改动） |
| `compiler/src/fv/vir.ts` | 479 行（`VirType` L111–123、`VirExpr` L189–208、`VirStmt` L366–406） | **改** | ① `VirType` 新增 `VirMathIntType`（`{ kind: "math_int"; bvBits: number }`）承载 `d0_i`/`$fn_dec0_i` 数学快照；② `VirExpr` `"unary"` 新增 `mathOnly?: boolean`；③ `while`/`for_range` 的 `invariants`/`decreases` 条目增 `wf?: VirExpr \| null` 与 `wfLabel?: string`；④ 导出单一真值源 `MATH_BV_MAX_WIDTH = 512`、`isMathExpr()`、`inferMathBitWidth()` |
| `compiler/src/fv/adt.ts` | 1,472 行（`VirType` 穷尽 `switch` L527/614/634/654/676/720/831/1214/1252/1330/1358） | **改** | 各 `VirType` 穷尽分支补齐 `"math_int"` 处理，保证 `strict` 类型检查零报错 |
| `compiler/src/fv/call_graph.ts` | 792 行 | **不改** | 不涉及 `VirType`/`GoalKind`/规约降级，调用图与拓扑序已完备 |
| `compiler/src/fv/tcb.ts` | 84 行 | **不改** | `TcbEntry`/`TcbSummary` 聚合与渲染已完备 |
| `compiler/src/fv/vir_ctx.ts` | 507 行（`LowerOps` L71–97、`FnLowerCtx` L99–175） | **改** | ① `inSpecExpr: boolean` 替换为 `specMode: "none" \| "runtime_contract" \| "math_erased"` 及辅助 `isInSpec()`/`isMathSpec()`；② 新增 `specWfStack`、`pushSpecWfCond()`、`withSpecWfScope()`、`conjoinVirExprs()`；③ `LowerOps.lowerSpecExprWithSubst` 接收 `specMode` 并返回 `LoweredSpecExpr { expr, wf, wfHints }`；④ `LowerOps.emitStructInvariantsForValue` 支持 `specWfOnly`（供 `panic_free` 档仅发射 `spec_wf`）；⑤ `fnDecEntryVars` 升为 `{ name: string; ty: VirType }[]` |
| `compiler/src/fv/views.ts` | 900 行（`inSpecExpr` L408/540/564/675/762/851） | **改** | 规约内 `v[i]`、`v[lo..hi]`、`slice`/`slice_mut`、`split_at_mut` 均通过 `pushSpecWfCond` 汇入短路守卫 `wf`；在 `math_erased` 模式下若索引/起止参数 `isMathExpr`，在 `spec_wf`（或 `get_opt` 的 `inBounds`）之后经 `int_wrap` 转为 `isizeTy` 避免 `BitVec` sort 失配 |
| `compiler/src/fv/vir_pat.ts` | 952 行（`inSpecExpr` L452/658/883） | **改** | 规约内 `??`（L883）与 `match`（L658）接入 `withSpecWfScope`：右侧/各臂守卫与体仅在其精确前件条件（`isNone` / `priorFailed ∧ plan.cond` / `priorFailed ∧ armCond`）下并入外层 `wf`，零泄漏；`match` 臂体/守卫在 `math_erased` 下保持 `mathOnly` 传播 |
| `compiler/src/fv/builtins_model.ts` | 651 行（L226–651） | **改** | 当 `P-42` / `char` 固定位宽内建收到 `isMathExpr` 实参或接收者时失败关闭报 `FV_UNSUPPORTED_CONSTRUCT`（防静默截断或 sort 失配） |
| `compiler/src/fv/vir_call.ts` | 1,129 行（L309/694/751/786/935/980/999/1015/1094） | **改** | ① 模块内 `pub` 调用点三档均发射 `struct_invariant` 的 `spec_wf`（`contracts`/`full` 续发 `struct_invariant`）；② 调用点 `callee_requires`（`RC3`）无论被调方是否 `@verify`，按序发射 `spec_wf(R_k')` + `callee_requires(R_k')`（`assumeAfter: true`）；③ 自递归 `decreases` 走 `math_erased` + `spec_wf` + `math_int` 快照比较；④ 被调方 `ensures`（含自递归、已证与未证被调方）统一按 `assume(wf(E') ∧ E')` 注入（根治 `D479` / `FB1` #3） |
| `compiler/src/fv/vir_lower.ts` | 2,703 行（L246/327/717/813/855/1048/1086/1159/1266/1992/2028/2103/2487–2568） | **改** | ① `BinaryExpr`（`&&`/`||` 短路隔离 `wf`；`+`/`-`/`*`/`/`/`%` 按 `runtime_contract` vs `math_erased` 分流；`<<`/`>>`/`&`/`\|`/`^` 在 `math_erased` 接收 `isMathExpr` 时失败关闭）；② `UnaryExpr`（`-` 按两类分流；`~` 拒 `isMathExpr`）；③ `IfExpr` 规约态按 `C` / `!C` 隔离 `wf`；④ `CastExpr` 处理 `isMathExpr` `.as<U>()` 为 `int_wrap`（`char` 失败关闭）；⑤ `ConstructExpr` / `ArrayLitExpr` 等固定位宽消费点拒 `isMathExpr`，且规约内构造带 `invariant` 的 `struct` 汇入 `wf`；⑥ 入口 `requires` 三档按序 `spec_wf(R_k)` → `assume(wf(R_k) ∧ R_k)`；⑦ 出口 `emitFnExitChecks` 与构造点三档均检 `spec_wf`，`contracts`/`full` 续检 `fn_ensures`/`struct_invariant`；⑧ 循环 `invariant`/`decreases` 与函数 `decreases` 走 `math_erased` 并在降级期即调用 `inferMathBitWidth` 校验（>512 位或子树含位运算即报 `FV_UNSUPPORTED_CONSTRUCT`）；⑨ **完整保留 `D474` 返回点形参遮蔽失败关闭防线** |
| `compiler/src/fv/loop_cut.ts` | 811 行（`cutLoop` L254–417、`cutForRange` L423–561） | **改** | ① Base：发射 `Fm6` 隐式不变式与视图区间自检断言，再按序 `spec_wf(I_k)` → `loop_inv_base(I_k)`；② Havoc：重注入隐式不变式后，按序 `spec_wf(I_k)` → `assume(I_k)`；③ Loop Head（`condStmts` 前）：快照 `wf0_i`（bool）与 `d0_i`（`math_int(bvBits)`）；④ `bodyBlock` 入口：门控发射 `spec_wf(wf0_i)` + `decreases_nonneg(0 <= d0_i)`；⑤ `latchBlock`：`Fm6` 隐式自检断言、按序 `spec_wf(I_k)` → `loop_inv_inductive(I_k)`、**删除冗余 `0 <= D_next`（`Fm2`）**、发射 `spec_wf(D_next)` + `decreases_strict` |
| `compiler/src/fv/vcgen.ts` | 482 行（`substExpr` L68–179、`assign` L369） | **改** | ① `substExpr` `"unary"` 透传 `mathOnly`；② 适配 `ty.kind === "math_int"`（无需 `enforceRange`） |
| `compiler/src/fv/smt_emit.ts` | 617 行（L30、L58–86、L178–200、L270–303、L360–458） | **改** | 删除固定 `MATH_BV_WIDTH = 130`；`sortOfType` 支持 `math_int`（`Int` / `(_ BitVec bvBits)`）；`Int` 档一元 `-` 与 `/`、`%`（`mathOnly` 时一律向零截断 `jn_tdiv`/`jn_trem`）；`BitVec` 档按 `vir.ts#inferMathBitWidth` 发射精确动态位宽 `emitMathBv`（支持 `+`/`-`/`*`/一元 `-`/`bvsdiv`/`bvsrem`/`ite`/比较/`int_wrap`），超 512 位或含位运算防御性失败关闭 |
| `compiler/src/fv/counterexample.ts` | 315 行（L179/205） | **改** | `math_int` 按有符号补码格式化，消除类型遗漏 |
| `compiler/src/fv/solver_proc.ts` | 423 行（`probeZ3` L86–104） | **改** | 在 `<repo>/.jenny-cache/tools/z3(.exe)` 与 `PATH` `z3` 之间增补 `join(homedir(), ".local", "bin", exeName)` |
| `compiler/src/fv/index.ts` | 770 行 | **不改**（或仅确认 `GoalKind="spec_wf"` 文本/JSON 自动透传） | `formatVerificationReportText` 与 `VerificationReport` 通用消费 `g.kind`，无需特判 |
| `compiler/tests/fv/unit_tests.ts` | 1,002 行 | **改** | 新增 `spec_wf` 短路守卫快照、动态位宽 `mathOnly`（192 位三因子乘积 / 65 位一元 `-` / `bvsdiv` / `bvsrem` / 超 512 位与位运算失败关闭）、`loop_cut` 五步切面（`Fm2` + `Fm6` + Havoc `spec_wf` + `wf0_i` 门控）、`probeZ3` `~/.local/bin/z3` 探测及 `regress.ts --only E52` 无 Z3 跳过行为单测 |
| `compiler/tests/fv/z3_soundness_tests.ts` | 3,232 行 | **改** | ① 删重复 `detectZ3ForTests()` 改复用 `solver_proc.ts#probeZ3`；② 全量固化 `p01`–`p12`、`cs01`–`cs04`、`RB3`（`rw08`）、`RC2`（192 位三因子乘积正反例、`-i64.MIN`、`/` 与 `%` 含除零 `spec_wf`、超 512 位与位运算拒）、`RC3`（未证被调方溢出 `requires` 报 `spec_wf`）、未证被调方 `assume(wf(E) ∧ E)` 跨档一致锁、Havoc `spec_wf` 隔离锁、`panic_free` `spec_wf` 锁与短路 `spec_wf` 零误报正例 |
| `compiler/tests/fv/run_tests.ts` | 27 行 | **不改** | `--unit-only` 与 `--z3-only` 入口已就绪，直接对接 `E51` / `E52` |
| `compiler/tools/regress.ts` | 537 行（`items` L168–219、CLI L301–375、汇总 L513–535） | **改** | 末尾新增 `E51` / `E52`（不改 `E1`–`E50` 行）；支持 `SKIPPED(no z3)` → `⏭️` 不计通过分子、`51 / 52 项通过（1 项 SKIPPED(no z3)）` 退出 `0` 与 `--require-z3` 退出 `1`；同步用法注释 `E1–E52` |
| `compiler/tools/regress_schedule.ts` | 35 行（`HEAVY_RANK` L9–12） | **改** | 在 `HEAVY_RANK` 前部登记 `E52`（紧随 `BUNDLE`、与 `E50` 同级），避免 2 核尾部拖尾 |
| `docs/design/specs/tests/regression_catalog.md` | §1 L72–76 | **改** | 在 `E50` 后、`Z1` 前新增 `E51` 与 `E52` 登记行，同步 L76 `E1–E52` 注释，不改 `E1`–`E50` 行 |
| `.agents/skills/jenny-coding/SKILL.md` | 234 行（§3.6 L179–182、§6 L232–233） | **改** | 刷新形式化验证 `@verify` 实战节（三档语义、`@trusted` 写入集纪律、循环 `invariant`/`decreases` `mathOnly` 语义、递归 `decreases`、`@verify struct` 全私有字段边界、跨边界契约短路良定义 `spec_wf` 铁律、`jenny verify` CLI 常用命令） |
| `docs/ledger/compiler.md` | L145、L1931–1950（`D479`） | **改** | 实施完成后将 `D479` 标为 `待验收` 并补记组件 1B + `RC2`/`RC3` 根治落点 |
| `docs/design/specs/proposal/user_formal_verification_proposal.md`、`docs/design/specs/proposal/README.md`、`docs/design/tools/formal_verifier_mvp_design.md` | 状态行 | **改** | 同步 `P-41` 与 `formal_verifier_mvp_design.md` 状态行（标注 Phase 1 MVP `FVM-1`～`FVM-4` 实施完成、`FVM-4` 待独立验收） |
| `compiler/src/{frontend,syntax,grammar,diagnostics,attributes,verify,sema,backend,core,module,resolve}/**`、`compiler/src/{jenny,jenny_cli,check_file,state_reset}.ts`、`library/**`、`runtime/**`、`compiler/runtime/**`、`formal/**`、`docs/design/specs/{reference,runtime}/**`、`docs/ledger/spec_gap_ledger.md`、`docs/design/archive/**` | — | **严禁触碰** | 严格遵守交接单 §1 红线（与并行批 `B-20261215-p06-2` 物理 0 重叠） |

**无平行状态表核查结论**：
- 不新增任何平行类型表、平行诊断表或平行位宽表：
  - `inferMathBitWidth` 与 `isMathExpr` 唯一定义在 `vir.ts`，供 `vir_lower.ts`、`loop_cut.ts`、`smt_emit.ts` 共用；
  - `specWfStack` 为 `FnLowerCtx` 单函数降级实例内短期栈（函数结束即释放，0 模块级可变状态，`E37` 合规）；
  - `probeZ3` 唯一定义在 `solver_proc.ts`，`z3_soundness_tests.ts` 删除本地重复探测函数直接复用；
  - `GoalKind = "spec_wf"` 归 `fv/types.ts` 报告层，严守 `FVH-Q7 = b` 不碰 `R15` / `registry.gen.ts`。

---

## 2. 核心设计方案（逐项回答交接单 §3 #1～#4）

### 2.1 组件 1B 在现行 17 模块无环 DAG 中的职责落点与短路 `wf(P)` 收集（回答 §3 #1）

#### 2.1.1 17 模块 DAG 与 `E43` 第 9 条无环导入图核验

本单**不新增模块、不新增跨层反向边**，所有改动严格留在既有 17 模块无环分层内（0 值循环、0 类型循环、0 模块级可变状态）：

| 层 | 模块 | 本单出向导入增量（均在 `E43` 9a 白名单） | 新增核心职责 |
| :-: | :--- | :--- | :--- |
| L0 | `fv/types.ts` | 无 | `GoalKind` 增 `"spec_wf"` |
| L1 | `fv/vir.ts` | 无 | `VirMathIntType`、`unary.mathOnly`、循环条目的 `wf`/`wfLabel`、单一真值源 `MATH_BV_MAX_WIDTH = 512` / `isMathExpr` / `inferMathBitWidth` |
| L2 | `fv/adt.ts` | 无 | `VirType` 穷尽分支补 `"math_int"` |
| L5 | `fv/vir_ctx.ts` | 无 | `specMode` 三态、`specWfStack`、`pushSpecWfCond` / `withSpecWfScope` / `conjoinVirExprs`、`LoweredSpecExpr`、`fnDecEntryVars` 升型 |
| L5b | `fv/views.ts` | 无 | 规约内 `v[i]` / `v[lo..hi]` / `slice` / `slice_mut` / `split_at_mut` 汇入 `pushSpecWfCond`；`mathOnly` 下标经 `int_wrap` 降固定宽 |
| L6a | `fv/builtins_model.ts` | 无 | 固定位宽 `char` / `P-42` 内建拦截 `isMathExpr` 操作数失败关闭 |
| L6b | `fv/vir_pat.ts` | 无 | 规约内 `??` / `match` 用 `withSpecWfScope` 按分支可达前件守卫回并 `wf` |
| L6c | `fv/vir_call.ts` | 无 | 调用点 `pub` 不变式三档 `spec_wf`；`callee_requires` 全量对称 `spec_wf`（`RC3`）；自递归 `decreases` `math_erased` + `spec_wf`；已证/未证被调方 `ensures` 均 `assume(wf(E') ∧ E')` |
| L7 | `fv/vir_lower.ts` | 无 | `&&`/`||`/`if` 短路隔离 `wf`；Class I/II 算术与偏函数分流；入口 `requires`、出口 `ensures`/不变式、构造点三档 `spec_wf`；`mathOnly` 静态位宽与位运算失败关闭校验；保留 `D474` 防线 |
| L8 | `fv/loop_cut.ts` | 无 | 五步循环剪切融合 `F1` + `spec_wf` + `Fm2` + `Fm6` |
| L9 | `fv/vcgen.ts` | 无 | `substExpr` 透传 `unary.mathOnly`；支持 `math_int` 声明 |
| L10 | `fv/smt_emit.ts` | 无 | 废除固定 130 位，按 `vir.ts#inferMathBitWidth` 发射动态位宽 `emitMathBv` 与 `math_int` 排序 |
| L11 | `fv/solver_proc.ts` | 增 `node:os` (`homedir`) | `probeZ3` 增补 `~/.local/bin/z3` 候选（`node:*` 合规 `E43` 9a） |
| L12 | `fv/counterexample.ts` | 无 | `math_int` 有符号模型解码 |

#### 2.1.2 短路守卫良定义谓词 `wf(P)` 收集机制（零顶层泄漏）

为避免在规约表达式中发射独立 CFG 控制流语句（保持 `lowerSpecExprWithSubst` 产出纯无副作用 `VirExpr` 供 `loop_cut` 多点复用与 `assume(wf ∧ P)` 组合），采用**作用域隔离收集栈 `specWfStack` + `withSpecWfScope`** 单一机制：

1. **基本收集**：在 `specMode !== "none"` 期间，任何偏函数或（Class I 下的）有界算术节点调用 `pushSpecWfCond(ctx, cond, hint)`，将良定义条件压入 `specWfStack` 栈顶当前帧。
2. **短路与条件分支精确隔离（绝不泄漏至顶层）**：
   - `A && B`：先在当前帧降级 `A`（收集 `wf(A)`）；再用 `withSpecWfScope` 在隔离新帧降级 `B` 得 `(B_expr, wf_B)`；若 `wf_B != null`，向当前帧压入 `A => wf_B`（即 `!A || wf_B`）。结果 `wf(A && B) = wf(A) ∧ (A => wf(B))`。
   - `A || B`：先降级 `A`；隔离帧降级 `B` 得 `wf_B`；若 `wf_B != null`，压入 `!A => wf_B`。结果 `wf(A || B) = wf(A) ∧ (!A => wf(B))`。
   - `if C { T } else { E }`：先降级 `C`；分别在隔离帧降级 `T` 与 `E` 得 `wf_T`、`wf_E`；分别压入 `C => wf_T` 与 `!C => wf_E`。结果 `wf(if) = wf(C) ∧ (C => wf(T)) ∧ (!C => wf(E))`。
   - `opt ?? rhs`（`vir_pat.ts`）：先降级 `opt`；隔离帧降级 `rhs` 得 `wf_rhs`；若 `wf_rhs != null`，压入 `is_none(opt) => wf_rhs`。
   - `match scrut { p_i if g_i -> b_i }`（`vir_pat.ts`）：维护 `priorFailed`（初始 `true`）；第 $i$ 臂在隔离帧降级守卫 `g_i`（以 `priorFailed ∧ plan.cond` 守卫回并）与体 `b_i`（以 `priorFailed ∧ plan.cond ∧ g_i` 守卫回并），随后更新 `priorFailed := priorFailed ∧ !(plan.cond ∧ g_i)`。
3. **两类子句的规则对照**：
   - **Class I（`specMode = "runtime_contract"`：`requires` / `ensures` / `struct invariant`）**：
     - 收集项：有界整型 `+`/`-`/`*` 范围（`makeRangeGoalExpr`）、有符号一元 `-` 非 `MIN`、`/`/`%` 除数非零与有符号 `!(l == MIN && r == -1)`、移位 `0 <= rhs < BITS`、单点下标 `0 <= i < len`、区间切片 `0 <= lo <= hi <= len`、`slice`/`slice_mut` 负长度与越界、`split_at_mut` `0 <= mid <= len`、规约内构造带 `invariant` 的结构体其自身 `wf(inv) ∧ inv`。
     - 返回表达式保持固定位宽机器算术节点（不标 `mathOnly`）。
     - **全三档（`panic_free` / `contracts` / `full`）检查位点**：
       - 函数入口 `requires`：按声明序 $R_1 \dots R_m$，对每条发射 `assert(spec_wf, wf(R_k), assumeAfter: true)` 后 `assume(R_k)`（即前序 $R_1 \dots R_{k-1}$ 保护后续 `wf(R_k)`，且 `assume(wf(R_k) ∧ R_k)`）；
       - `pub fn` 入口 `struct invariant` 假设：注入 `assume(wf(Inv) ∧ Inv)`；
       - 构造点 `S { ... }`、模块内 `pub` 调用点、函数出口 `emitFnExitChecks`（`pub` 输出 `struct invariant` 与 `ensures`）：**三档均发射 `assert(spec_wf, wf, assumeAfter: true)`**，在 `contracts`/`full` 档紧接发射 `struct_invariant` / `fn_ensures` 目标；
       - 调用点 `callee_requires`（`RC3`，无论被调方是否 `@verify`）：按声明序发射 `assert(spec_wf, wf(R_k'), assumeAfter: true)` 与 `assert(callee_requires, R_k', assumeAfter: true)`；
       - 调用点 `callee.ensures`（含自递归、已证与未证被调方，闭环 `FB1` #3）：统一发射 `assume(wf(E') ∧ E')`，绝不裸假设未守卫的 `E'`！
   - **Class II（`specMode = "math_erased"`：循环 `invariant`、循环 `decreases`、函数 `decreases`）**：
     - 抑制 `+`/`-`/`*`/一元 `-` 及 `/`、`%` 的机器溢出检查；保留全部非溢出偏函数良定义检查（`/` 与 `%` 除数非零 `r != 0` [mathOnly 比较]、移位 `0 <= rhs < BITS`、单点下标 `0 <= i < len`、区间切片、`slice`/`slice_mut`/`split_at_mut`、结构体构造 `invariant`）汇入 `specWfStack`；
     - `+`/`-`/`*`/`/`/`%` 与一元 `-` 均标 `mathOnly: true`（在 `Int` 档与 `BitVec` 档具有 100% 同一的 $\mathbb{Z}$ 数学整数语义，有符号/无符号 `/` `%` 均按向零截断 `jn_tdiv`/`jn_trem` 与 `bvsdiv`/`bvsrem` 对齐）。

---

### 2.2 `BitVec` 档 `mathOnly` 动态位宽推导规则表（回答 §3 #2，闭环 `RC2`）

**核心表示**：`BitVec` 档 `mathOnly` 通道中的所有数学整数值统一用**有符号补码位向量** `(_ BitVec w)`（$w \ge 2$，表示 $[-2^{w-1}, 2^{w-1}-1]$）编码。安全上限常量 `MATH_BV_MAX_WIDTH = 512`（定义于 `vir.ts`）。

| 表达式形态 | 精确有符号补码位宽 `mathWidth(e)` | 发射至目标位宽 $W \ge \text{mathWidth}(e)$ 的 SMT-LIB2 规则 | 失败关闭边界 |
| :--- | :--- | :--- | :--- |
| 有符号整型叶子（`i8`/`i16`/`i32`/`i64`/`isize`，位宽 $b \in \{8,16,32,64\}$，含变量、`adt_field`、`array_select`、`cast`、`int_wrap`、`uf_call`） | $w = b$ | $W = b$ 直接发射；否则 `((_ sign_extend (W - b)) <bv>)` | — |
| 无符号整型叶子（`u8`/`u16`/`u32`/`u64`/`usize`，位宽 $b$） | $w = b + 1$ | `((_ zero_extend (W - b)) <bv>)`（高位补 `0` 保非负符号位） | — |
| `char` 叶子（`(_ BitVec 32)`） | $w = 33$ | `((_ zero_extend (W - 32)) <bv>)` | — |
| 常量字面量 `int_lit` / `math_int`（值 $v \in \mathbb{Z}$） | `signedBitsForBigInt(v)`（$v \in \{0,-1\} \Rightarrow 2$；$v > 0 \Rightarrow \lfloor\log_2 v\rfloor + 2$；$v < -1 \Rightarrow \lfloor\log_2(-v-1)\rfloor + 2$） | `bvConstSmt(v, W)`（精确补码常数 `(_ bv<u mod 2^W> W)`） | 常量本身位宽 $> 512$ 报 `FV_UNSUPPORTED_CONSTRUCT` |
| `math_int` 快照变量（`d0_i` / `$fn_dec0_i`，`ty = { kind: "math_int", bvBits }`) | $w = \text{bvBits}$ | $W = w$ 直接用变量名；否则 `((_ sign_extend (W - w)) name)` | — |
| 一元取负 `-X`（`mathOnly: true`） | $w = w_X + 1$（覆盖 `-i64.MIN = +2^63` 需 65 位） | `(bvneg <emitMathBv(X, W)>)`（因 $W \ge w_X + 1$，绝不回绕） | $w > 512$ 报 `FV_UNSUPPORTED_CONSTRUCT` |
| 二元加法 `L + R` / 减法 `L - R`（`mathOnly: true`） | $w = \max(w_L, w_R) + 1$ | `(bvadd <L@W> <R@W>)` / `(bvsub <L@W> <R@W>)` | $w > 512$ 报 `FV_UNSUPPORTED_CONSTRUCT` |
| 二元乘法 `L * R`（`mathOnly: true`） | $w = w_L + w_R$（证明：对 $w_L, w_R \ge 2$，最大积 $2^{w_L+w_R-2} \le 2^{w_L+w_R-1}-1$；三因子 `i64` 乘积自动扩至 $64+64+64 = 192$ 位零回绕） | `(bvmul <L@W> <R@W>)` | $w > 512$ 报 `FV_UNSUPPORTED_CONSTRUCT` |
| 二元向零截断除法 `L / R`（`mathOnly: true`，除数非零由 `spec_wf` 守卫） | $w = w_L + 1$（覆盖 `MIN / -1 = +2^{w_L-1}`）；运算位宽 $W_{\text{op}} = \max(W, w_R)$ | 在 $W_{\text{op}}$ 位发射 `(bvsdiv <L@W_op> <R@W_op>)`；若 $W_{\text{op}} > W$，因商恒落 $[-2^{w_L-1}, 2^{w_L-1}]$，无损截取 `((_ extract (W-1) 0) ...)` | $\max(w, w_R) > 512$ 报 `FV_UNSUPPORTED_CONSTRUCT` |
| 二元向零截断取余 `L % R`（`mathOnly: true`，除数非零由 `spec_wf` 守卫） | $w = \max(w_L, w_R)$；运算位宽 $W_{\text{op}} = \max(W, w_L + 1, w_R)$（确保左操作数绝非 $W_{\text{op}}$ 最小负数） | 在 $W_{\text{op}}$ 位发射 `(bvsrem <L@W_op> <R@W_op>)`；若 $W_{\text{op}} > W$ 无损截取 `((_ extract (W-1) 0) ...)` | $W_{\text{op}} > 512$ 报 `FV_UNSUPPORTED_CONSTRUCT` |
| 条件表达式 `ite(C, T, E)`（含 `isMathExpr(T) \|\| isMathExpr(E)`） | $w = \max(w_T, w_E)$ | `(ite <emitBvExpr(C)> <T@W> <E@W>)` | $w > 512$ 报 `FV_UNSUPPORTED_CONSTRUCT` |
| 比较 `==` / `!=` / `<` / `<=` / `>` / `>=`（任一侧 `isMathExpr` 或 `mathOnly`） | 公共比较位宽 $W = \max(w_L, w_R)$ | `=` / `(not (= ...))` / `bvslt` / `bvsle` / `bvsgt` / `bvsge` 作用于 `<L@W>` 与 `<R@W>` | $W > 512$ 报 `FV_UNSUPPORTED_CONSTRUCT` |
| `int_wrap(X, ty)`（含 `mathOnly` 表达式的 `.as<U>()` 显式窄化与已检索引收敛） | 结果恢复固定位宽 `ty.bits` | $W_{\text{op}} = \max(\text{ty.bits}, w_X)$；若 $W_{\text{op}} = \text{ty.bits}$ 直接取 `<X@W_op>`，否则 `((_ extract (ty.bits-1) 0) <X@W_op>)` | $W_{\text{op}} > 512$ 报 `FV_UNSUPPORTED_CONSTRUCT` |
| 位运算（`&` / `\|` / `^` / `~` / `<<` / `>>` / `bit_op`）出现在 `mathOnly` 子树内，或消费 `isMathExpr` 操作数 | 禁止 | — | **严格失败关闭报 `FV_UNSUPPORTED_CONSTRUCT`** |

**Int 档一致性补齐**：`Int` 档中当 `e.kind === "binary" && e.mathOnly && (e.op === "/" || e.op === "%")` 时，无论 `e.ty.signed` 均走 `jn_tdiv` / `jn_trem`（对非负无符号数向零截断与欧几里得除法一致，而对可能为负的数学中间差如 `(a - b) / 2`（即使 `a, b: u64`）必须用有符号向零截断 `jn_tdiv`/`jn_trem`，与 `BitVec` 档 `bvsdiv`/`bvsrem` 100% 逐点等价！）。

---

### 2.3 `loop_cut.ts` 五步切面精确时序图（回答 §3 #3，融合 `F1` + `spec_wf` + `Fm2` + `Fm6`）

```mermaid
flowchart TD
    S0["进入循环前状态<br/>（for 先求值 lo_v/hi_v，设 i := lo_v；lo..=hi 设 done := lo_v > hi_v）"]
    --> S1["Step 1 · Base（入环前）<br/>1. Fm6 内部自检：assert(loop_inv_base, implicitInvariants) + 视图变量 assert(viewBounds)<br/>2. 按序 k=1..m：若 wf(I_k)!=null 则 assert(spec_wf, wf(I_k), assumeAfter=true) → assert(loop_inv_base, I_k, assumeAfter=true)"]
    --> S2["Step 2 · Havoc & 按序 assume<br/>1. 对 W = Modifies(condStmts ∪ body ∪ stepStmts) ∪ extraModifies 全部变量执行 havoc<br/>2. 重注入视图变量 assume(viewBounds) 与 assume(implicitInvariants)<br/>3. 按序 k=1..m：在前序 I_1..I_{k-1} 下先 assert(spec_wf, wf(I_k), assumeAfter=true)，再 assume(I_k)"]
    --> S2b["Step 2b · Loop Head 度量快照（F1 + FB1 #2，严格在 condStmts 之前！）<br/>若 checkDecreases：<br/>对 i=0..d-1：若 wf(D_i)!=null 则快照 wf0_i := wf(D_i)（bool，此处不 assert！）<br/>快照 d0_i := D_i（类型 VirMathIntType(inferMathBitWidth(D_i))）"]
    --> S3a["Step 3a · Cond 求值与分叉（MM3 只检一次）<br/>cutStmts(condStmts) → branch(cond, then: loop_body, else: loop_exit_cond)"]

    S3a -->|"cond == true"| S3b["Step 3b · loop_body 入口（门控 wf0_i 与非负）<br/>若 checkDecreases：对 i=0..d-1：<br/>1. 若 wf0_i 存在：assert(spec_wf, wf0_i, assumeAfter=true)<br/>2. assert(decreases_nonneg, 0 <= d0_i, assumeAfter=true)<br/>随后 cutStmts(body)：<br/>• break → goto loop_exit<br/>• continue → goto (stepStmts 非空 ? loop_step : loop_latch)"]

    S3b -->|"正常落尾 / continue"| S3c["Step 3c · loop_step（仅 for 循环存在，封堵 S10）<br/>cutStmts(stepStmts) → goto loop_latch"]
    S3c --> S3d["Step 3d · loop_latch（收尾检验，融合 Fm2 + spec_wf + Fm6）<br/>1. Fm6 内部自检：assert(loop_inv_inductive, implicitInvariants) + 视图变量 assert(viewBounds)<br/>2. 按序 k=1..m：若 wf(I_k)!=null 则 assert(spec_wf, wf(I_k), assumeAfter=true) → assert(loop_inv_inductive, I_k, assumeAfter=true)<br/>3. 若 checkDecreases：<br/>   • 【Fm2】不再发射冗余 0 <= D_next 非负检查（修复 p12 过冲误报）<br/>   • 对 i=0..d-1：若 wf(D_i)!=null 则 assert(spec_wf, wf(D_i), assumeAfter=true)<br/>   • assert(decreases_strict, lex_lt(D_next, d0), assumeAfter=false)<br/>4. halt（终止归纳路径）"]

    S3a -->|"cond == false"| S4a["Step 4 · loop_exit_cond<br/>goto loop_exit"]
    S3b -.->|"break（绕过 !cond，封堵 S5）"| S4b["loop_exit 合并块<br/>继续后续语句"]
    S4a --> S4b
```

**对 `while` 与 `for`（含 `continue` / `break`）零回归验证**：
- `while`：`stepStmts = []`，`continue` 直入 `loop_latch`，`break` 直入 `loop_exit`（绕过 `!cond`，守 `S5`）；`condStmts` 晚于 `d0_i` / `wf0_i` 快照（守 `F1`）；`wf0_i` 仅在进入 `loop_body` 断言，退出态零误报；
- 半开 `for i in lo..hi` 与闭区间 `for i in lo..=hi`：`continue` 先经 `loop_step` 步进（`i += 1` 或 `if i == hi { done = true } else { i += 1 }`）再入 `loop_latch`（守 `S10`）；`Fm6` 在 Base 与 `loop_latch` 验证 `implicitInvariants` 均按构造成立（`i == lo_v` 与 `i < hi_v ⇒ i + 1 <= hi_v`），且若后续发生 `Modifies` 漏算或步进破坏会立即报错；
- 视图重绑 `while`：被修改视图变量在 Base/Latch 经 `buildViewBoundsExpr` 验证 `0 <= off && 0 <= len && off + len <= rootLen`（含 `option` 的 `!is_some(v) || innerBounds`）。

---

### 2.4 `regress.ts` `E51` / `E52`、`SKIPPED(no z3)` 与 `gates.ts` 兼容核查（回答 §3 #4）

1. **`probeZ3` 单一真值源（`solver_proc.ts` + `z3_soundness_tests.ts`）**：
   - `solver_proc.ts#probeZ3` 默认探测链：`--z3-bin`（显式）→ `JENNY_SMT_BIN` → `<repo>/.jenny-cache/tools/z3(.exe)` → **`join(homedir(), ".local", "bin", exeName)`**（对齐 `tools/setup_z3.sh`）→ `PATH` `z3(.exe)`；
   - `z3_soundness_tests.ts` 删除本地 `detectZ3ForTests()`，直接调用 `probeZ3()`；无 Z3 时末行仍固定输出 `SKIPPED(no z3): 宿主机未安装 z3，跳过真实 Z3 健全性套件。` 并退出 `0`。
2. **`regress.ts` `E51` + `E52` 接入与状态透传**：
   - 在 `items` 末尾追加 `E51`（`tests/fv/run_tests.ts --unit-only`）与 `E52`（`runFvZ3()`，执行 `tests/fv/run_tests.ts --z3-only`），**不改动 `E1`–`E50` 既有行**；
   - `Run` 接口增 `readonly skipped?: boolean;`；`runFvZ3()` 识别 `r.code === 0 && summary.startsWith("SKIPPED(no z3)")` 返回 `{ ok: false, skipped: true, summary }`；
   - 新增 `--require-z3` CLI 选项（无 Z3 时将 `E52` 升级为 `❌` 并令进程退出 `1`）；
   - 未传 `--require-z3` 且无 Z3 时：表格 `E52` 行结果列显式打印 **`⏭️`**、摘要列保留 `SKIPPED(no z3): ...`；汇总行打印 **`51 / 52 项通过（1 项 SKIPPED(no z3)）`**（`--only E51,E52` 打印 `部分运行：1 / 2 项通过（1 项 SKIPPED(no z3)），非门禁结论。`），若无其他失败项本地手工退出码仍为 `0`；
   - 有 Z3 时：`E51` 与 `E52` 均打印 `✅`，汇总行打印 **`52 / 52 项通过`**，退出码 `0`。
3. **`tools/orchestrator/gates.ts` 兼容核实（源码实查 L152、L252–253）**：
   - `gates.ts:152` 正则 `/^\|\s*(?:#|:-+|E\d+[a-z]*)\s*\|/` 与 `/\d+\s*\/\s*\d+\s*项通过/` 原样匹配 `E51`/`E52` 表格行与汇总行；
   - `gates.ts:252–253` 解析 `/(\d+)\s*\/\s*(\d+)\s*项通过/` 并判定 `ok: m[1] === m[2] && Number(m[2]) > 0`：
     - 有 Z3：`52 / 52 项通过` → `ok: true`（`52/52`）；
     - 无 Z3：`51 / 52 项通过（1 项 SKIPPED(no z3)）` → `m[1] !== m[2]` → **`ok: false`（`51/52`）**，在编排与验收门禁机制上自动阻断无 Z3 蒙混过关！
4. **`regress_schedule.ts` 与 `regression_catalog.md`**：
   - `regress_schedule.ts` 的 `HEAVY_RANK` 将 `E52` 排至前位（`BUNDLE: 0, E52: 1, E50: 2, ...`），2 核并发下尽早拉起约 1 分钟的 Z3 套件，消除尾部拖尾；
   - `regression_catalog.md` §1 在 `E50` 后、`Z1` 前新增 `E51`、`E52` 登记行（不改 `E1`–`E50` 与 §3/§4），`regress.ts --catalog` 314/314 零变化。

---

## 3. 必做失败关闭防线清单（Fail-Closed Checklist，按 AST/IR 消费点系统清点）

| 编号 | 消费点 / 入口 | 失败关闭条件与精确处置 | 预期错误码 / 行为 |
| :-: | :--- | :--- | :--- |
| **FC-1** | `vir_lower.ts` 入口 `requires`（三档） | 任一 `requires` 子句含除零/移位/下标/切片/有界算术溢出且未受前序 `requires` 或短路条件保护 | 发射 `Goal("spec_wf")`，Z3 证伪（退出码 `1`）；仅在发射 `spec_wf` 后才 `assume(wf ∧ R_k)` |
| **FC-2** | `vir_lower.ts` `emitFnExitChecks` + `ConstructExpr` + `vir_call.ts` 模块内 `pub` 调用点（**三档全覆盖**） | 即使在 `panic_free` 档，出口 `ensures` 与构造/调用/出口 `struct invariant` 仍强制发射 `Goal("spec_wf")` | 绝不因 `panic_free` 跳过 `spec_wf`；病态 `ensures x / 0 == x / 0` 三档必证伪 |
| **FC-3** | `vir_call.ts` 调用点 `callee_requires`（`RC3`） | 无论被调方是否标 `@verify` 或是否已证，均按序发射 `Goal("spec_wf", wf(R_k'))` 与 `Goal("callee_requires", R_k')` | 未证被调方溢出 `requires` 在调用点必报 `spec_wf` 证伪 |
| **FC-4** | `vir_call.ts` 调用点 `callee.ensures`（`FB1` #3） | 无论自递归/非自递归、已证/未证（`@trusted`/未验/`panic_free`），均发射 `assume(wf(E') ∧ E')`，严禁裸 `assume(E')` | 彻底堵死 `Int`/`BitVec` 跨档重译假通过与 `ensures false` 证毕 |
| **FC-5** | `vir_lower.ts`（`&&`/`||`/`if`）+ `vir_pat.ts`（`??`/`match`） | 短路右分支、`if` 分支、`??` 回退臂、`match` 守卫与体全部经 `withSpecWfScope` 隔离并加精确可达前件守卫回并 | 绝不泄漏分支局部 `wf` 到顶层（防假误报），亦绝不丢弃任何分支内的 `wf`（防漏报） |
| **FC-6** | `loop_cut.ts` 循环 `invariant`（Base / Havoc / Latch） | Base、Havoc（先于 `assume(I_k)`）、Latch 三处按序检验 `Goal("spec_wf", wf(I_k))` | `invariant 1 / x > 0` / `invariant 1 / x == 1 / x` 在 Havoc 即被 `spec_wf` 拦截 |
| **FC-7** | `loop_cut.ts` 循环 `decreases` & `vir_lower.ts`/`vir_call.ts` 函数 `decreases` | 循环头（`condStmts` 前）快照 `wf0_i` 与 `d0_i: VirMathIntType`；仅进 `bodyBlock` 断言 `wf0_i` 与 `0 <= d0_i`；`latchBlock` 删冗余 `0 <= D_next`（`Fm2`）并断言 `wf(D_next)` 与 `lex_lt`；函数自递归入口与调用点对称检 `spec_wf` + 非负 + 严格递减 | 退出态不误报，死循环必证伪，过冲退出（`p12`）证毕 |
| **FC-8** | `vir.ts#inferMathBitWidth` + `vir_lower.ts` + `smt_emit.ts`（`RC2`） | `mathOnly` 动态推导位宽（含 `/`、`%` 运算位宽 $W_{\text{op}}$）超过 `MATH_BV_MAX_WIDTH = 512` 时立即抛 `FvLowerError("FV_UNSUPPORTED_CONSTRUCT")` | 绝不静默截断回绕 |
| **FC-9** | `vir.ts#inferMathBitWidth` + `vir_lower.ts` + `builtins_model.ts`（`RC2` 固定位宽消费点穷尽拦截） | 位运算（`&`/`\|`/`^`/`~`/`<<`/`>>`/`bit_op`）出现在 `mathOnly` 子树内或消费 `isMathExpr` 操作数；以及 `adt_ctor`、`array_store`、`array_const`、`uf_call`、`char`/`P-42` 内建、`CastExpr(-> char)` 消费 `isMathExpr` 操作数 | 一律失败关闭报 `FV_UNSUPPORTED_CONSTRUCT`（受控索引经 `spec_wf`/`inBounds` 后由 `int_wrap` 转 `isizeTy`；`.as<Int>()` 走 `int_wrap`） |
| **FC-10** | `vir_lower.ts` `D474` 返回点形参遮蔽防线 | `collectShadowedParamsAtReturn` 与 `buildSignatureParamSubst` 保持原样 | 遮蔽形参仍报 `FV_UNSUPPORTED_CONSTRUCT`，不提前放宽 |
| **FC-11** | `loop_cut.ts` `Fm6` 隐式不变式纵深自检 | `for` 区间 `implicitInvariants` 与循环修改视图变量 `buildViewBoundsExpr` 在 Base 与 `latchBlock` 发射内部断言 | 任何 `Modifies` 漏算或步进缺陷立即在 Base/Latch 暴露 |
| **FC-12** | `solver_proc.ts` + `regress.ts` `E52` | 无 Z3 时 `regress.ts` `E52` 打 `⏭️` 且不计入通过分子（`51 / 52 项通过（1 项 SKIPPED(no z3)）`）；`--require-z3` 返回退出码 `1`；`gates.ts` 要求 `52 / 52` 才过闸 | 绝不将跳过冒充 `✅` 通过 |

---

## 4. 探针维度、回归锁矩阵与 6 刀撤回变异验证计划

### 4.1 强制入库回归锁清单（全部自包含于 `compiler/tests/fv/`，严禁引用 `docs/tests/`）

1. **纯 Node 单元与 SMT-LIB2 快照（`E51`，`unit_tests.ts`）**：
   - `spec_wf` 短路守卫快照（`&&` / `||` / `if` / `??` / `match` 的前件蕴含结构，零顶层泄漏）；
   - `RC2` 动态位宽推导单测与 SMT 快照（三因子 `i64` 乘积 192 位、一元 `-x` 65 位、`bvsdiv`/`bvsrem`、无符号 `u64` 零扩展 65 位、`d0_i` `(_ BitVec 65)` sort 一致、超 512 位与位运算入 `mathOnly` 报 `FV_UNSUPPORTED_CONSTRUCT`）；
   - `loop_cut` 五步切面结构锁（Base `Fm6` + Havoc 先 `spec_wf` 再 `assume` + Loop Head `wf0_i`/`d0_i` 在 `condStmts` 前 + `bodyBlock` 门控 `wf0_i` + `latchBlock` 无 `decreases_nonneg` 含 `Fm6`）；
   - `probeZ3` 探测 `~/.local/bin/z3` 候选与 `regress.ts --only E52` 无 Z3 子进程（临时空 `HOME` + 去 z3 `PATH`）显式打印 `⏭️` / `SKIPPED(no z3)` / `0 / 1 项通过` 与 `--require-z3` 退出 `1`。
2. **真实 Z3 健全性套件（`E52`，`z3_soundness_tests.ts`，含 64/32 双字长）**：
   - `p01`、`p08`、`p09`、`p10`、`p11`、`p12`（`F1` + `Fm2` 全族，含短路/字典序死循环与步长 2 过冲正例）；
   - `p02`、`p03`、`p04`、`p05`、`p07`（`D479` 全族，含 `panic_free` 档 `ensures x / 0 == x / 0` 证伪 `spec_wf`）；
   - `cs01`–`cs04` 全集：含入口 `requires a + b > 0` 溢出 `spec_wf` 证伪、未证/`@trusted` `BitVec` 被调方跨档 `assume(wf(E) ∧ E)` 成对一致锁（消除跨档分裂）；
   - Havoc `spec_wf` 隔离锁：`x = 1` 入环、循环体置 `x = 1`、`invariant 1 / x == 1 / x`（Base 与 Latch 均真，专杀撤回 Havoc `spec_wf`！）；
   - 循环 `decreases` 退出态门控 `wf0_i` 正例与进入态除零负例；
   - `RC2` 专项锁：① `BitVec` 档循环 `invariant` 三因子 `i64` 乘积（`2^44 * 2^44 * 2^44 == 0` 模 $2^{130}$ 假等式必证伪 + 真恒等式证毕）；② `BitVec` 档循环 `invariant` 一元 `-x`（`x = i64.MIN` 时 `-x > 0` 证毕、`-x < 0` 证伪）；③ `BitVec` 档循环 `invariant` 向零截断 `/`、`%`（`mid == lo + (hi - lo) / 2` 证毕 + 除零 `spec_wf` 证伪）；④ 9 因子超 512 位与 `(a + b) & 1` / `(a & 1) + b` 失败关闭；
   - `RC3` 专项锁：调用未标 `@verify` 被调方且实参令其 `requires a + b > 0` 溢出时，`Int`/`BitVec` 两档调用点均必报 `spec_wf` 证伪；
   - `RB3`（`rw08`）反例锁：语句级 `@trusted` 内 `z = if c { g(mut x) } else { 0 }` 必报 `FV_UNSUPPORTED_CONSTRUCT`（并补 `match` 臂块尾变体）；
   - 短路 `spec_wf` 零误报正例锁（`i >= 0 && i < s.len() && s[i] > 0`、`b == 0 || a / b >= 0`、`if b != 0 { a / b } else { 0 }`、`opt ?? (10 / b)`）。

### 4.2 导出副本 6 刀撤回变异验证计划（G4 必做实测）

| 刀 | 撤回内容 | 预期击杀门禁与用例 |
| :-: | :--- | :--- |
| ① | 撤回入口 `requires` 的 `spec_wf` 目标 | `E52` `p03`/`cs01` 溢出 `requires` 锁变红 |
| ② | 撤回未证被调方 `assume(wf(E) ∧ E)` 的 `wf(E)` 守卫（退回裸 `assume(E)`） | `E51` VIR 锁 + `E52` `cs02` 跨档一致锁变红 |
| ③ | 撤回 Havoc 切面 `assume(I_k)` 前的 `spec_wf` 检验 | `E52` Havoc `spec_wf` 隔离锁（`invariant 1 / x == 1 / x`）变红 |
| ④ | 撤回 `BitVec` `mathOnly` 动态乘法位宽（退回固定 64/130 位） | `E51` 192 位快照 + `E52` 三因子 `2^44` 乘积模 $2^{130}$ 锁变红 |
| ⑤ | 撤回 `Fm2`（恢复 `latchBlock` `0 <= D_next`） | `E51` `loop_cut` 锁 + `E52` `p12` 过冲步进锁变红 |
| ⑥ | 撤回 `vir_lower.ts#checkTrustedBlock` 对 `block.tail` 的副作用检查 | `E52` `RB3`（`rw08`）锁变红 |

### 4.3 批次 Fuzz 种子号段规划

- 本批号段为 `[278148000, 278149000)`，独立登记于 `docs/orchestrator/batches/B-20261215-fvm-4/fuzz_seeds.json`（现状 `allocations: []`，已核对全局 `docs/tests/fuzz_seeds.json` `next_seed = 20280042` 与历史池零交集）。本单不触碰检查器与 `jrt`，若后续验收/主控需分配新种子则从 `278148000` 起顺序分配，严禁改动全局 `docs/tests/fuzz_seeds.json`。

---

## 5. `impact-predict`（常规语料零影响预判）

本单物理红线严格不触碰 `compiler/src/{frontend,syntax,grammar,diagnostics,attributes,verify,sema,backend,core,module,resolve}/**` 及 `jenny.ts`/`jenny_cli.ts`/`check_file.ts`/`state_reset.ts`，对常规 `jenny check` 与 `spec_corpus` 语料预期零变化：

```json impact-predict
{
  "expected_new_reject": [],
  "expected_new_accept": [],
  "expected_other_change": []
}
```

---

## 6. 待确认事项

## 待用户裁定项

无。

（注：`FVH-Q1`～`FVH-Q8` 含 `FVH-Q7 = b`、`MVP-Q1`～`MVP-Q10`、`P41-Q1`～`P41-Q13` 及 `RC2`/`RC3`/`Fm2`/`Fm6` 均已在 `fv_hardening_and_contract_audit_design.md v2.1` `1a70ef875` 与交接单中整案拍板明确，无剩余规范空白或范围取舍。）

## 请验收线确认项

1. **`GoalKind` 命名沿用 `"callee_requires"`**：交接单 §2.1 #1 文本口语写成 `"call_requires"`，但现行 `compiler/src/fv/types.ts:56`、`vir_call.ts:767`、`formal_verifier_mvp_design.md §3.2` 及既有测试均使用 `"callee_requires"`。本单仅在 `GoalKind` 新增 `"spec_wf"`，维持 `"callee_requires"` 不变以保 100% JSON Schema 与既有锁向后兼容（依据：`formal_verifier_mvp_design.md §3.2`、`fv_hardening_and_contract_audit_design.md v2.1` §2.1 组件 1B）。
2. **`Fm6` 隐式不变式纵深断言沿用现有 `GoalKind`**：`cutLoop` 对 `for` 区间 `implicitInvariants` 与循环修改视图 `buildViewBoundsExpr` 在 Base 与 `latchBlock` 发射的内部自检目标，沿用 `"loop_inv_base"` / `"loop_inv_inductive"`（标签带 `隐式循环不变式基例/归纳步 (Fm6)` 前缀），不再另增新 `GoalKind`（依据：`fv_hardening_and_contract_audit_design.md v2.1` §2.1 组件 1C #2 & `Fm6`，以及 `FVH-Q7 = b` 仅增 `"spec_wf"`）。
3. **`VirMathIntType` 承载 `d0_i`/`$fn_dec0_i` 与 `mathOnly` 受控索引/窄化衔接**：
   - 在 `vir.ts` 新增内部类型 `{ kind: "math_int"; bvBits: number }` 承载循环 `d0_i` 与函数 `$fn_dec0_i` 快照（避免 `BitVec` 档 `(_ BitVec 64)` 与 65/192 位 `mathOnly` 表达式在 `vcgen` `assign` 等式发生 Z3 sort 失配）；
   - `math_erased` 规约内 `s[i + 1]` 等受控索引在 `spec_wf`（或 `get_opt` 的 `inBounds`）之后经 `int_wrap(..., isizeTy)` 转回 `(_ BitVec targetBits)` 送入 `array_select`；`(a + b).as<Int>()` 走 `int_wrap`；其余固定位宽消费点（位运算、P-42/`char` 内建、`adt_ctor`、`uf_call`、`array_store` 等）收到 `isMathExpr` 或 `mathOnly` 子树内出现位运算一律报 `FV_UNSUPPORTED_CONSTRUCT`（依据：`RC2` + 铁律 1 失败关闭）。
4. **`panic_free` 档强制检查出口 `ensures` 与构造/调用/出口 `struct invariant` 的 `spec_wf`**：按交接单 §2.1 #1“`spec_wf` 在全部三档强制检验”，`emitFnExitChecks`、`ConstructExpr` 与模块内 `pub` 调用点在 `panic_free` 档不再整段早退，而是三档均发射 `spec_wf`、仅 `contracts`/`full` 档续发 `fn_ensures`/`struct_invariant`（依据：交接单 §2.1 #1 明确要求；已复核现有全部 59 项 Z3 测试中的 `panic_free` 用例均零退化）。
5. **敏感入口 `regress.ts` 触发全量 `--full` 交叉校验**：本单修改 `compiler/tools/regress.ts`（命中 `gates.ts` `E16X_FULL_TRIGGERS`），实施期 G4 将按交接单 §4 #1 实跑全量 `regress.ts`（目标 `52 / 52`）+ `--catalog` + `spec_corpus.ts --cross-check` + `docs_audit.ts`，并补跑无 Z3 子进程 `E52` `SKIPPED(no z3)` 单测。

---

## 7. 编码实施记录（`plan → log → tests`，遵循全部 15 条第 0 步核对补充）

### 7.1 G2 先写用例跑红实测（实现代码修改前）

- **纯 Node 单元套件（`E51`）**：在 `compiler/tests/fv/unit_tests.ts` 新增 #20～#24 五组测试后实跑 `cd compiler && node tests/fv/run_tests.ts --unit-only`：**19 通过，5 失败**（5 组新测试全部精准跑红：#20 `spec_wf` 目标数为 0、#21 缺 192 位 BitVec、#22 缺 `Fm6` 隐式基例断言、#23 缺 `assume(wf(E) ∧ E)` 合取、#24 `probeZ3` 未探测 `~/.local/bin/z3`）。
- **真实 Z3 健全性套件（`E52`）**：在 `compiler/tests/fv/z3_soundness_tests.ts` 新增 8 组测试后实跑 `cd compiler && node tests/fv/run_tests.ts --z3-only`：**62 通过，5 失败**（`cs03 + Fm2` `p12_step2_overshoot` 误报收尾非负、`D479/cs04` `p02` 放行除零、`d479_unverified_callee_wf & RC3` 跨档分裂、`Havoc spec_wf` 放行 `1 / x == 1 / x`、`RC2` `(2^44)^3 == 0` 在 130 位回绕假通过；其余 3 组为既有/回归正反例锁）。

### 7.2 改动项与修法性质判定（0 临时补丁、0 `TEMP(`）

| 交付项 | 核心改动文件 | 修法性质 | 说明 |
| :--- | :--- | :---: | :--- |
| 组件 1B Class I `spec_wf` 短路守卫 + 全三档强制 + 对称 `assume(wf ∧ P)` + `RC3` | `compiler/src/fv/{types,vir_ctx,views,vir_pat,vir_call,vir_lower}.ts` | **根本解决** | 新增 `GoalKind = "spec_wf"`（沿用 `callee_requires`/`loop_inv_base`/`loop_inv_inductive`）；`specWfStack` + `withSpecWfScope` 严守短路路径隔离且与 `specElemAssumes` 分离、`try/finally` 嵌套恢复；全三档（含 `panic_free`）检入口 `requires`、出口 `ensures`、构造/调用/出口 `struct invariant` 与调用点 `callee_requires`（含未证被调方 `RC3`）；调用方 `callee.ensures`（自递归/非自递归、已证/未证）与 `pub fn` 入口不变式统一 `assume(wf ∧ P)`；严格落实第 0 步补充，Class II 不并入结构体构造不变式 |
| 组件 1B Class II `mathOnly` 动态位宽 `RC2` + `VirMathIntType` | `compiler/src/fv/{vir,adt,vir_ctx,views,builtins_model,vir_lower,loop_cut,vcgen,smt_emit,counterexample}.ts` | **根本解决** | `vir.ts` 单源导出 `MATH_BV_MAX_WIDTH = 512`、`isMathExpr`（`int_wrap` 返回 `false`）、`inferMathBitWidth`、`validateMathExprTree`；废除 `smt_emit.ts` 固定 `MATH_BV_WIDTH = 130`，落地动态有符号补码位宽（`+`/`-`/`*`/一元 `-`/`bvsdiv`/`bvsrem`/`ite`/比较/`int_wrap`），超 512 位或 `mathOnly` 含位运算/固定位宽消费点接 `isMathExpr` 全部报 `FV_UNSUPPORTED_CONSTRUCT`；新增内部 `VirMathIntType` 承载 `d0_i` 与 `$fn_dec0_i`，根治 `BitVec` 档 64/32 位 `assign` sort 失配 |
| `loop_cut.ts` 五步切面融合 `F1` + `spec_wf` + `Fm2` + `Fm6` | `compiler/src/fv/loop_cut.ts` | **根本解决** | Base/Latch 发射 `Fm6` 隐式不变式与视图边界断言（标签前缀 `隐式循环不变式基例/归纳步 (Fm6)`）；Havoc 切面在 `assume(I_k)` 前按序检 `spec_wf`；Loop Head（`condStmts` 前）快照 `wf0_i` 与 `d0_i` 并仅在 `bodyBlock` 门控断言；`latchBlock` 删除冗余 `0 <= D_next`（`Fm2`），修复 `p12` 过冲步进假反例 |
| `RB3`（`rw08`）+ `p01`–`p12` / `cs01`–`cs04` / `RC2` / `RC3` 回归锁 | `compiler/tests/fv/{unit_tests,z3_soundness_tests}.ts` | **根本解决** | 全量自包含入库（零引用 `docs/tests/`），含 64/32 位双字长与 10 刀撤回变异全杀手 |
| `E51` + `E52` 常驻门禁 + `~/.local/bin/z3` 探测 | `compiler/src/fv/solver_proc.ts`、`compiler/tests/fv/z3_soundness_tests.ts`、`compiler/tools/{regress,regress_schedule}.ts`、`docs/design/specs/tests/regression_catalog.md` | **根本解决** | `probeZ3` 增 `~/.local/bin/z3` 且 `z3_soundness_tests.ts` 删重复用；`regress.ts` 末尾追加 `E51`/`E52`（不改 `E1`–`E50`）、`SKIPPED(no z3)` 显式标 `⏭️` 且不计通过分子、`--require-z3` 退出 1；`regress_schedule.ts` 登记 `E52: 1` |
| Skill 刷新 + 台账/提案/设计状态同步 | `.agents/skills/jenny-coding/SKILL.md`、`docs/ledger/compiler.md`、`docs/design/specs/proposal/{user_formal_verification_proposal,README}.md`、`docs/design/tools/formal_verifier_mvp_design.md` | **根本解决** | Skill 仅写 Phase 1 已支持语法（无 `Int`/`ghost`/`forall`/`==>`/`spec fn`）；`D479` 标 `待验收`；`P-41` 与 `formal_verifier_mvp_design.md` 同步状态行（注明 §3.2 由组件 1B 扩充 `spec_wf` / 内部 `math_int`） |

### 7.3 失败关闭防线逐条落点核验（`FC-1`～`FC-12`，`文件:行号`）

| 编号 | 代码落点（提交 `52cd6b0bc`） | 核验结论 |
| :-: | :--- | :--- |
| **FC-1** | `compiler/src/fv/vir_lower.ts:2721-2740` | 入口 `requires` 三档按序先发 `assert(spec_wf, lowered.wf, true)` 再 `assume(lowered.expr)` |
| **FC-2** | `compiler/src/fv/vir_lower.ts:752-795`（构造点）、`vir_lower.ts:2285-2361`（`emitFnExitChecks`）、`vir_call.ts:690-709`（模块内 `pub` 调用点） | 全三档（含 `panic_free`）均发射 `spec_wf`，仅 `contracts`/`full` 续发 `struct_invariant`/`fn_ensures` |
| **FC-3** | `compiler/src/fv/vir_call.ts:753-794` | 调用点 `callee_requires`（`RC3`）对全部被调方（已证/未证/`@trusted`）均按序发 `spec_wf` + `callee_requires` |
| **FC-4** | `compiler/src/fv/vir_call.ts:960-978`（自递归）、`vir_call.ts:1010-1031`（非自递归）与 `vir_lower.ts:346-352`（`pub` 入口不变式 `assume`） | 统一注入 `assume(wf ∧ E)`，绝不裸假设未守卫契约 |
| **FC-5** | `compiler/src/fv/vir_ctx.ts:208-233`、`vir_lower.ts:920-929`（`&&`/`||`）、`vir_lower.ts:1300-1325`（`if`）、`vir_pat.ts:688-722`（`match`）、`vir_pat.ts:899-907`（`??`） | 全量 `withSpecWfScope` 隔离并按精确可达前件蕴含回并，零泄漏 |
| **FC-6** | `compiler/src/fv/loop_cut.ts:299-309`（Base）、`loop_cut.ts:333-342`（Havoc，先于 `assume`）、`loop_cut.ts:454-465`（Latch） | Base / Havoc / Latch 三处按序发射 `spec_wf` |
| **FC-7** | `compiler/src/fv/loop_cut.ts:344-380`（Loop Head 快照 `wf0_i`/`d0_i`）、`loop_cut.ts:398-424`（`bodyBlock` 门控）、`loop_cut.ts:466-487`（`latchBlock` 删 `0 <= D_next` 保 `wf(D_next)` + `decreases_strict`）、`vir_lower.ts:2743-2796` 与 `vir_call.ts:797-847`（函数自递归） | 退出态零误报、过冲（`p12`）证毕、死循环必证伪、自递归对称闭环 |
| **FC-8** | `compiler/src/fv/vir.ts:251,285-386,388-476`、`vir_lower.ts:1443-1452`、`smt_emit.ts:271-330` | 超 `MATH_BV_MAX_WIDTH = 512` 在降级期即报 `FV_UNSUPPORTED_CONSTRUCT`（`smt_emit` 另设防御断言） |
| **FC-9** | `compiler/src/fv/vir_ctx.ts:236-243,435-445`、`vir_lower.ts:642,670,685,719,738,820,862,1116-1117,1157-1158,1274-1284,1381`、`builtins_model.ts:235,347,352,358,501`、`vir_call.ts:210`、`views.ts:523-525,563-582,732-734,768-770,842`、`vir.ts:409-421,455-457` | 位运算入 `mathOnly`、固定位宽消费点接 `isMathExpr`、非整型 `.as<T>()` 全报 `FV_UNSUPPORTED_CONSTRUCT`；受控索引与整型 `.as<U>()` 走 `int_wrap` |
| **FC-10** | `compiler/src/fv/vir_ctx.ts:566-575`、`vir_lower.ts:464-472,2338` | `D474` 返回点形参遮蔽失败关闭防线 100% 原样保留 |
| **FC-11** | `compiler/src/fv/loop_cut.ts:256-285,298,453` | `Fm6` 隐式区间与视图边界在 Base 与 Latch 发射内部自检断言 |
| **FC-12** | `compiler/src/fv/solver_proc.ts:86-107`、`compiler/tests/fv/z3_soundness_tests.ts:121-132`、`compiler/tools/regress.ts:96-106,445-455,546-561`、`compiler/tools/regress_schedule.ts:11` | `probeZ3` 单源含 `~/.local/bin/z3`；无 Z3 时 `E52` 打 `⏭️` 且不计分子、`--require-z3` 退出 1 |

### 7.4 `fv/` 内部无环导入图复核（`rg '^import' compiler/src/fv/` 实测）

- **模块规模实测**：`wc -l compiler/src/fv/*.ts` 共 **17 个文件、14,117 行**（较基线 13,284 行净增 +833 行，0 新增文件）。
- **无环分层核验**（`rg -n 'from "\./' compiler/src/fv/` 实测）：
  - `types.ts` (L0)：无内部导入；
  - `vir.ts` (L1)：仅 `import type` 自 `types.ts`（`isMathExpr` / `inferMathBitWidth` / `validateMathExprTree` 迁入后保持零向上边）；
  - `adt.ts` (L2) → `{types, vir}`；`call_graph.ts` (L3) → `{types, adt}`；`tcb.ts` (L4) → `{types}`；
  - `vir_ctx.ts` (L5) → `{types, vir, adt, call_graph(type)}`；`views.ts` (L5b) → `{vir, adt, vir_ctx}`；
  - `builtins_model.ts` (L6a) → `{vir, adt, vir_ctx, views}`；`vir_pat.ts` (L6b) → `{vir, adt, vir_ctx, views}`；`vir_call.ts` (L6c) → `{vir, adt, call_graph, vir_ctx, views, builtins_model}`；
  - `vir_lower.ts` (L7) → `{types, vir, adt, call_graph, vir_ctx, views, vir_pat, vir_call}`；
  - `loop_cut.ts` (L8) → `{types, vir}`；`vcgen.ts` (L9) → `{types, vir}`；`smt_emit.ts` (L10) → `{types, vir, vcgen}`；`solver_proc.ts` (L11) → `{types, smt_emit}`；`counterexample.ts` (L12) → `{types, vir, vcgen}`；`index.ts` (L13) → 顶层编排。
  - **结论**：严格有向无环图，0 值循环、0 类型循环、0 向上边。

### 7.5 导出副本撤回变异实测（首轮 10 刀 `52cd6b0bc` + 返工 4 刀 `541ee6a85`，零触碰工作区）

| 刀 | 撤回内容 | 实跑套件 | 实测结果 |
| :-: | :--- | :---: | :--- |
| ① | 撤回 `vir_lower.ts` 入口 `requires` 的 `spec_wf` 断言 | `E52` | **KILLED**（退出码 1，`D479/cs04` 锁变红） |
| ② | 撤回 `vir_call.ts` 未证被调方 `assume(wf(E) ∧ E)` 的 `wf(E)` 守卫 | `E51` | **KILLED**（退出码 1，`VIR 锁 #23` 变红） |
| ③ | 撤回 `loop_cut.ts` Havoc 切面 `assume(I_k)` 前的 `spec_wf` 断言 | `E52` | **KILLED**（退出码 1，`Havoc spec_wf` 锁变红） |
| ④ | 撤回 `vir.ts#inferMathBitWidth` 乘法动态位宽（截顶 130 位） | `E51` | **KILLED**（退出码 1，`RC2` 192 位快照锁 #21 变红） |
| ⑤ | 撤回 `loop_cut.ts` `Fm2`（恢复 `latchBlock` `0 <= D_next`） | `E51` | **KILLED**（退出码 1，`loop_cut` 结构锁 #22 变红） |
| ⑥ | 撤回 `vir_lower.ts#collectTrustedBlockWrites` 对 `block.tail` 检查 | `E52` | **KILLED**（退出码 1，`RB3 (rw08)` 锁变红） |
| ⑦ | 撤回 `vir_call.ts` `RC3` `callee_requires` 的 `spec_wf` 断言 | `E52` | **KILLED**（退出码 1，`RC3` 锁变红） |
| ⑧ | 撤回 `vir_lower.ts` `&&`/`||` 短路前件守卫（`wf(B)` 直接并入） | `E52` | **KILLED**（退出码 1，`短路 spec_wf 零误报正例锁` 变红：66/67） |
| ⑨ | 撤回 `loop_cut.ts` `Fm6` 隐式不变式 Base 断言 | `E51` | **KILLED**（退出码 1，`loop_cut` 结构锁 #22 变红） |
| ⑩ | 将 `loop_cut.ts` `wf0_i` 断言从 `bodyBlock` 移至循环头（`cond` 前） | `E52` | **KILLED**（退出码 1，`decreases 退出态门控 wf0_i` 锁变红） |
| ⑪ | 返工补测（`541ee6a85`）：撤回 `vir_lower.ts` 规约 `if` else 分支 `wf` 汇入 | `E52` | **KILLED**（退出码 1，`分支 spec_wf 负例` 锁变红：68/69） |
| ⑫ | 返工补测（`541ee6a85`）：撤回 `vir_pat.ts` 规约 `??` 回退臂 `wf` 汇入 | `E52` | **KILLED**（退出码 1，`分支 spec_wf 负例` 锁变红：68/69） |
| ⑬ | 返工补测（`541ee6a85`）：撤回 `vir_pat.ts` 规约 `match` 臂体 `wf` 汇入 | `E52` | **KILLED**（退出码 1，`分支 spec_wf 负例` 锁变红：68/69） |
| ⑭ | 返工补测（`541ee6a85`）：撤回 `vir.ts#inferMathBitWidth` `/` 结果位宽 `l.bits + 1 → l.bits` | `E52` | **KILLED**（退出码 1，`RC2 除法位宽` 锁变红：68/69） |

**汇总**：**14 / 14 全部击杀（0 幸存）**。

### 7.6 提交态全量门禁实测（锚点提交 `52cd6b0bc`）

1. **`node tools/orchestrator.ts verify`**（已入账，耗时 **478.2s**，退出码 `0`）：
   - `preflight`：通过（`impact_scan` 预测外变化 **0**；`patch_census` `S=108 F=45 T=7 R=214 W=171 K=39 G=13` 零增量；`formal/` 未触及跳过）；
   - **`regress`**：**`52 / 52 项通过`**（含 `E19` `tsc 0 错误`、`E37` 9/9 一致、`E43` 158 文件 0 违规 / 自检 47/47、`E51` **24 / 24 通过**、`E52` **67 / 67 通过** [Z3 5.4.1，非线性乘除 5 目标：证毕 4、证伪 1、unknown 0；`std.slice.ops` 64/32 位全 6 公开函数证毕]）；
   - **`regress --catalog`**：一致（出处 314 个 ID，清单 314 个 ID）。
2. **`cd compiler && node tools/spec_corpus.ts --cross-check`**（因修改 `regress.ts` 命中 `E16X_FULL_TRIGGERS` 补跑，退出码 `0`）：
   - **`3518 条 × 5 遍（顺序 / 倒序 / 随机#20261114 / 随机#20260901 / 随机#7）+ CLI 壳抽检 16 条差异 0`**，耗时 **127.9 秒**（并发 2）。
3. **`node compiler/tools/docs_audit.ts`**（退出码 `0`）：
   - `AGENTS.md` 5.7 KB、`MEMORY.md` 19.1 KB、`MEMORY.md §1` 4.5 KB；核心文档失效链接 **0 个**（300 个文件）。
4. **无 Z3 屏蔽子进程验证**（固化于 `E51` #24）：
   - 在临时空 `HOME` + 剥离 z3 `PATH` + 清除 `JENNY_SMT_BIN`（且确认 `<repo>/.jenny-cache/tools/z3` 不存在）下实跑 `regress.ts --only E52`：显式打印 `⏭️` / `SKIPPED(no z3)` / `0 / 1 项通过`、退出码 `0`；传 `--require-z3` 时打印 `❌`、退出码 `1`。

### 7.7 没做 / 交接给独立验收与后续版本

- **不属本单范围（已严守边界红线）**：未触碰前端/检查器/运行时/`formal/`/`library/std/` 及 `R15` 诊断表；`D474` 返回点形参遮蔽失败关闭防线原样保留；Phase 2/3 语法（`Int`/`ghost`/`forall`/`exists`/`==>`/`spec fn`/`@refines`）推迟至后续版本。
- **台账与提案同步**：`docs/ledger/compiler.md` `D479` 已标 `待验收`；`P-41` 提案卷首、总表 `README.md` 与 `formal_verifier_mvp_design.md` 状态行均已同步为“自检通过，待独立验收”。
- **独立验收提醒**：本单触及 `compiler/tools/regress.ts`（`E16X_FULL_TRIGGERS`），独立验收将自动升档运行 `regress --full` 5 遍交叉校验，并复核 `D479` 留出探针与无 Z3 跳过路径。

### 7.8 返工轮补锁与提交态实测（锚点提交 `541ee6a85`，全部 5 项返工清单闭环）

1. **改动清单（均属测试补强与文档口径修正，未改动编译器实现）**：
   - `compiler/tests/fv/z3_soundness_tests.ts`：新增 2 组锁（#68 分支 `spec_wf` 负例锁，取自 `b04_branch_wf_negative.jn` 覆盖 `if` else 分支、`??` 回退臂与 `match` 臂体未守卫除零；#69 `RC2` 除法位宽锁，取自 `c13_min_div_neg1.jn` 覆盖 `x = i64.MIN` 下 `invariant x / -1 > 0` 双档证毕与 `< 0` 双档证伪）；
   - `docs/design/specs/tests/regression_catalog.md`：更新 `E52` 目标与基线实测为 **69 / 69 通过**；
   - `docs/design/specs/proposal/README.md`：`P-41` 行恢复既有的 4 段“→ 本单部分已验收（报告 …）”轨迹，并在单元格末尾追加 `FVM-4` 待独立验收状态；
   - `.agents/skills/jenny-coding/SKILL.md`：将 `` `for` ranges auto-derive `decreases` `` 改为 `` `for` ranges need no explicit `decreases` ``。
2. **返工轮提交态门禁实测（`541ee6a85`）**：
   - **`node tools/orchestrator.ts verify`**（已入账，耗时 **530.5s**，退出码 `0`）：`preflight` 通过（`impact_scan` 0 预测外变化、`patch_census` `S=108 F=45 T=7 R=214 W=171 K=39 G=13` 零增量、`formal/` 跳过）、`regress` **`52 / 52 项通过`**（`E51` **24 / 24**，`E52` **69 / 69** [Z3 5.4.1，非线性 5 目标 4/1/0]）、`regress --catalog` 一致（314/314）。
   - **导出副本 4 刀新增撤回变异实测**（`git archive 541ee6a85`，详见 §7.5 ⑪～⑭）：**4 / 4 全部击杀**（累计 14 / 14 全部击杀）。

---

## 需留意事项（告知）

1. **基线隐藏 sort 风险顺手根治（同源）**：在 `vir.ts` 引入内部 `VirMathIntType` 承载循环 `d0_i` 与函数 `$fn_dec0_i`，同步根治了基线 `loop_cut.ts` / `vir_lower.ts` 在 `BitVec` 档将数学度量赋给固定位宽 `(_ BitVec 64)` 的潜在 Z3 sort 失配（已含 `--target-bits=32` `isize`/`usize` 实跑锁）。
2. **`std.slice.ops` 目标数微调（纯增量良构性检查）**：接入 `spec_wf` + `Fm2` + `Fm6` 后，`std.slice.ops` 副本实证 6 个公开函数 64/32 位目标数由 `(6, 12, 6, 7, 6, 3)` 变为 `(7, 11, 6, 7, 7, 5)`（`reverse` 因 `Fm2` 删收尾冗余非负减 1，`chunks_mut`/`split_at`/`split_first_mut` 因 `spec_wf` 增 1–2），全部在 7–22ms 内 100% 证毕。
3. **本批次 Fuzz 种子说明**：独立验收轮已分配 `278148000`（`docs/orchestrator/batches/B-20261215-fvm-4/fuzz_seeds.json`）；实施线未额外分配新种子，未改动全局 `docs/tests/fuzz_seeds.json`。
4. **返工轮 `E12` 并发期瞬时抖动记录**：返工轮首次运行 `orchestrator.ts verify` 时 `E12`（`tests/surface/run_tests.ts`）并发期曾瞬时异常退出（未打印测试失败项，仅输出 `Node.js v26.12.1`）；单跑 `E12` 32/32 通过且未改任何代码重跑 `orchestrator.ts verify` 即 52/52 全绿入账。

## 流程摩擦

无。
