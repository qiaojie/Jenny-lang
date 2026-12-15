# 任务日志：T-20261215-fvm-5-vacuity-check-deny-vacuous（FVM-5）

- **任务 ID**：`T-20261215-fvm-5-vacuity-check-deny-vacuous`（`FVM-5`）
- **当前状态**：🔎 自检通过，待独立验收
- **所属批次**：`B-20261215-fvm-5`（形式化验证 Phase 2 首单前置小单；与 `B-20261215-s3-spin-4` 并行，物理 0 文件重叠）
- **工作分支**：`orch/T-20261215-fvm-5-vacuity-check-deny-vacuous`
- **基准 `HEAD`**：`e15e600b5`（含用户 Q1 拍板提交，基于 `0faec0573`；对照基准：`develop` @ `2b829d49a`；前置 `FVM-4` `ebe945c67` 与加固细化方案 `v2.1` `1a70ef875` 均已合入）
- **实施代码提交**：`1c7edde12`（代码与 `E51`/`E52` 测试已由 `node tools/orchestrator.ts verify` 绑定实测通过）
- **用户决策记录**：[`Q1`（范围变更，选 A）](../../orchestrator/batches/B-20261215-fvm-5/decisions/T-20261215-fvm-5-vacuity-check-deny-vacuous_Q1.md)——2026-12-15 用户拍板批准本单增量改动 `compiler/src/fv/adt.ts`（约 25 行），端到端支持顶层 `-> never` 返回类型并在 `E52` 跑真实 `.jn` 用例（仍严禁触碰 `vir_lower.ts` 与 `call_graph.ts`，与 `B-20261215-s3-spin-4` 保持物理 0 文件重叠）。
- **执行方**：`agy-code`（实施线，第 0 步与编码实施）
- **交接单**：[`docs/handoff/T-20261215-fvm-5-vacuity-check-deny-vacuous.md`](../../handoff/T-20261215-fvm-5-vacuity-check-deny-vacuous.md)
- **权威上位依据**：
  - [`fv_hardening_and_contract_audit_design.md v2.1`](../../design/tools/fv_hardening_and_contract_audit_design.md)（已整案拍板 `FVH-Q1`～`FVH-Q8` 含 `FVH-Q7 = b`：重点 §2.1 组件 1D、§3 `FVM-5`、§4 `FVH-Q2`/`FVH-Q7`、附录 A `FM2`/`Fm4`、附录 C `RC5`、附录 D）
  - [`formal_verifier_mvp_design.md v2.1`](../../design/tools/formal_verifier_mvp_design.md)（重点 §1.2 `Tier V-Core-MVP`、§1.3 `E43` 第 9 条与 `E37`、§5.3 增量 Z3 会话与看门狗）
  - 只读参考探针：[`2026-12-14_fv_hardening_review_probes/README.md`](../../tests/2026-12-14_fv_hardening_review_probes/README.md)（重点 `p13_f4_contradictory_requires.jn` 与 `p14_f4_diverging_contracts.jn`）

---

## 1. 第 0 步触点扫描与基线实测盘点

### 1.1 基线环境与实测数字（`0faec0573`）

- **Z3 环境实测**：`which z3` → `/home/ubuntu/.local/bin/z3`；`z3 --version` → `Z3 version 5.4.1 - 64 bit - build hashcode 145c0c51570a357cc558ce898ce77573ba9d4fbf`（满足 `>= 4.12.0`）。
- **基线定向回归实测**：`cd compiler && node tools/regress.ts --only E8,E19,E37,E38,E43,E51,E52` 退出码 `0`（总耗时 37.4s，部分运行非门禁结论）：
  - `E8` 解析：39/39 通过（0.8s）；
  - `E19` 类型检查：`tsc` **0 错误**（20.7s）；
  - `E37` 模块级状态登记守卫：`src` 扫描 9 项（登记 9 项：复位 6、豁免 3），`runtime` 0/0，一致（11.9s）；
  - `E38` 检查耗时守卫：5 探针全在 CPU 阈值内（1.1s）；
  - `E43` 导入方向守卫：扫描 **158 个文件**，**0 处违规**（白名单 2 项命中 2 处），规则自检 **47/47**（1.8s）；
  - `E51` 纯 Node 单元与 SMT 快照：**24 / 24 通过**，失败 0（1.1s）；
  - `E52` 真实 Z3 健全性套件：**69 / 69 通过**，失败 0（35.7s；非线性乘除：目标 5，证毕 4、证伪 1、unknown 0，耗时 389ms）。
- **目录与文档审计基线实测**：
  - `cd compiler && node tools/regress.ts --catalog`：出处 314 个 ID，清单 314 个 ID，一致；
  - `node compiler/tools/docs_audit.ts`：退出码 `0`（302 个文件失效链接 0 个）；
  - `wc -l compiler/src/fv/*.ts`：17 个文件共 **14,122 行**；`wc -l compiler/tests/fv/*.ts`：3 个文件共 **5,282 行**。
- **`p13` / `p14` / `-> never` 现行行为实测**（只读临时探针 `jenny check` + `jenny verify --json`）：
  - `p13_f4_contradictory_requires.jn`：`status = "verified"`, `exitCode = 0`, 1 个 `fn_ensures` 目标证毕（无空洞告警）；
  - `p14_f4_diverging_contracts.jn`：`status = "verified"`, `exitCode = 0`, 3 个目标（`fn_ensures`、`loop_inv_base`、`loop_inv_inductive`）全证毕（无空洞告警）；
  - `fn diverge_no_ensures() -> never { while true invariant true {} }` 与 `fn diverge_with_ensures(x: i64) -> never ensures false { while true invariant true {} }`：`jenny check` 均为 **0 诊断通过**，但现行 `jenny verify` 均在 `compiler/src/fv/adt.ts:1080-1084`（由 `vir_lower.ts:2475` 调用 `lowerTypeToVir`）失败关闭返回 `status = "unsupported"`, `exitCode = 1`, `code = "FV_UNSUPPORTED_CONSTRUCT"`, `message = "FVM-3a 暂不支持类型 \`never\`..."`——已由用户决策 `Q1` 选 A 拍板批准在本单增量改动 `adt.ts` 支持顶层 `-> never` 返回类型。

### 1.2 全仓触点检索清单（逐文件结论，可供验收线同口径复核）

实际检索目录与命令（无 `.git` 依赖，导出副本可同口径复跑）：
1. `wc -l compiler/src/fv/*.ts compiler/tests/fv/*.ts`
2. `rg -n "^import " compiler/src/fv/`（核验 17 模块 DAG 与 `E43` 第 9 条白名单）
3. `rg -n '\.term\b|kind === "halt"|case "halt"' compiler/src/fv/ compiler/tests/fv/`（清点 `VirCfgTerm` 全部构造与消费点）
4. `rg -n 'VirCfgTerm|VirCfgBlock|VirCfg|PassiveVcProgram|EmittedSmtScript|FunctionVerifyReport|VerificationReport|VerifyOptions' compiler/src/fv/ compiler/tests/fv/`
5. `rg -n 'kind: "assume"|tcbEntries\.push|"struct_invariant"' compiler/src/fv/`（清点 `assume`、TCB 写入与出口不变式标签全集）
6. `rg -n 'switch \(.*\.kind\)|case "opaque_param"|case "unit"|lowerTypeToVir|never' compiler/src/fv/`（清点 `VirType` 全部穷尽消费点与 `never` 现状）
7. `rg -n 'deepStrictEqual|deepEqual|Object\.keys|while true|ensures false|requires false|warnings|vacuity' compiler/tests/fv/` 与 `rg -n 'requires |invariant ' compiler/tests/fv/z3_soundness_tests.ts`（核查既有 24 + 69 存量用例零误报与向后兼容）

| 命中文件 / 目录 | 现状规模 / 关键行号 | 处置 | 理由 |
| :--- | :--- | :---: | :--- |
| `compiler/src/fv/types.ts` | 198 行（`VerifyOptions` L32–44、`FunctionVerifyReport` L155–167、`VerificationStatus` L170–176、`VerificationReport` L179–198） | **改** | 新增 `FvWarningCode`、`FvVacuityExemptReason`、`FvWarning`、`VacuityStatus`；`VerifyOptions` 增 `denyVacuous?: boolean`；`FunctionVerifyReport` 向后兼容扩展 `warnings`/`vacuityStatus`/`vacuityElapsedMs`；`VerificationReport` 扩展 `warningCount`/`vacuousCount`/`warnings`/`denyVacuous`/`vacuousDeniedCount`（严守 `FVH-Q7 = b`，零 `R15` 改动） |
| `compiler/src/fv/vir.ts` | 739 行（`VirType` L118–131、`VirCfgTerm` L723–726、`VirCfg` L734–739） | **改** | ① `VirType` 新增 `{ readonly kind: "never" }`（按 Q1=A 拍板支持顶层 `-> never` 返回类型）；② `VirCfgTerm` `"halt"` 增 `readonly isFnNormalReturn?: boolean`；③ 新增 `VirLoopMeta` 并在 `VirCfg` 增 `entryAfterRequiresOpCount: number` 与 `loops: readonly VirLoopMeta[]` |
| `compiler/src/fv/adt.ts` | 1,478 行（`mangleVirTypeKey` L526、`lowerTypeToVir` L824/L840、复合类型门禁 L920/L1024/L1044/L1089/L1101/L1110/L1131、`virTypeEquals` L1215、`defaultDummyExpr` L1255） | **改（Q1=A 拍板批准）** | ① `lowerTypeToVir` 识别 `never -> { kind: "never" }`；② 在 struct 字段、enum 变体元组/记录载荷、`TypeNullable`、`TypeTuple`、`TypeSlice`、`TypeArray` 显式拒绝 `never` 报 `FV_UNSUPPORTED_CONSTRUCT`；③ 在 `mangleVirTypeKey`、`virTypeEquals`、`defaultDummyExpr` 补齐 `"never"` 分支（与 `B-20261215-s3-spin-4` 物理 0 文件重叠，不触发全量回归） |
| `compiler/src/fv/loop_cut.ts` | 892 行（6 处 `halt`：L491/L745/L754/L767/L785/L883；`cutLoop` L286–498；`cutForRange` L504–642；`cutLoopsToCfg` L850–892） | **改** | ① 仅在 L767（非内联 `return`）与 L883（`fn.retTy.kind !== "never"` 的隐式尾退出）置 `isFnNormalReturn: true`，L491/L745/L754/L785 严禁置位；② 计算 `entryAfterRequiresOpCount`（基于 Phase 0–3 精确入口前缀，0 改动 `vir_lower.ts`）；③ 在 `cutLoop` 收集每个循环的 `VirLoopMeta`（`bodyBlockId`、`exitMergeBlockId`、`hasUserInvariant`、`isConstBound`、`span`） |
| `compiler/src/fv/vcgen.ts` | 483 行（`PassiveVcProgram` L51–61、`generatePassiveVc` L227–483） | **改** | `PassiveVcProgram` 增 `entryPostRequiresReachVar: string`、`normalReturnReachVars: readonly string[]`、`blockStartReachVars: ReadonlyMap<string, string>`、`cfg: VirCfg`（供 `vacuity.ts` 做 `RC5` CFG 图判定）；顶层 `axioms` 与 `goals` 发射逻辑零变化，保现有 SMT 快照 100% 稳定 |
| `compiler/src/fv/smt_emit.ts` | 668 行（`sortOfType` L58–88、`emitSmtScript` L582–653） | **改（最小）** | 在 `sortOfType` 补 `case "never"` 防御性内部断言（`never` 仅允作顶层函数返回类型，经 `index.ts#validateNeverReturnOnly` 拦截后绝不进入 SMT 声明）；其余无需改（全部空洞查询均作用于既有 `Bool` SSA 可达变量，天然双档兼容） |
| `compiler/src/fv/solver_proc.ts` | 428 行（`Z3IncrementalSession` L180–409、`solveEmittedScript` L412–428） | **改** | 导出 `Z3IncrementalSession`（或会话回调包装器）并新增 `querySat(assertionLine)`（复用同一 Z3 增量栈、`(push 1)`/`(pop 1)`、返回 `sat`/`unsat`/`unknown`/`timeout`，`sat` 不调 `(get-model)`，看门狗超时 `kill()` 自动重启重发前导）；保留 `solveEmittedScript` 100% 向后兼容 |
| `compiler/src/fv/vacuity.ts` | 新增独立叶子模块 | **新增** | 单一真值源实现组件 1D：`runVacuityCheckOnSession()`（查询 ①/②、`RC5` 检查、TCB 归因、循环体查询）、纯函数 `checkRc5DivergenceExemption(cfg, divergingLoopExitBlockIds)` 与 `isBlockingVacuityWarning(w)`；仅依赖 `./{types,vir,vcgen,solver_proc}.ts`，0 模块级可变状态（`E37`/`E43` 合规） |
| `compiler/src/fv/index.ts` | 770 行（`parseVerifyArgs` L57–191、`verifyProgram` L299–685、`formatVerificationReportText` L691–753） | **改** | ① `parseVerifyArgs` 与用法提示新增 `--deny-vacuous`；② `lowerPlannedTarget` 产出 `vir` 后先执行 `validateNeverReturnOnly(vir)`（形参/局部变量/`havoc`/`inline_scope.retTy`/表达式含 `never` 一律失败关闭报 `FV_UNSUPPORTED_CONSTRUCT`）；③ 在同一 `Z3IncrementalSession` 上对全目标证毕函数衔接调用 `runVacuityCheckOnSession`；④ 汇总函数/顶层 `warnings`、`vacuityStatus` 与 `--deny-vacuous` 退出码 `1` 门控；⑤ 文本报告渲染空洞告警、`RC5` 豁免原因、TCB 归因与 `inconclusive` 提示 |
| `compiler/src/fv/vir_lower.ts`、`compiler/src/fv/call_graph.ts` | 2,963 行 / 795 行 | **严禁触碰** | 严格遵守交接单 §1 红线（与并行批 `B-20261215-s3-spin-4` 物理 0 文件重叠） |
| `compiler/src/fv/{builtins_model,counterexample,tcb,views,vir_call,vir_ctx,vir_pat}.ts` | 7 个文件共 4,689 行 | **不改** | 不消费 `VirCfgTerm` / `VirCfg` / 空洞字段，也无 `VirType` 无 `default` 穷尽 `switch` |
| `compiler/tests/fv/{unit_tests,z3_soundness_tests}.ts` | 1,267 行 / 3,988 行 | **改** | 补齐交接单 §4 #2 要求的 `E51` 单元矩阵与 `E52` 真 Z3 正反例矩阵（含 `Int`/`BitVec` 及 64/32 位对照） |
| `compiler/tests/fv/run_tests.ts` | 27 行 | **不改** | 既有入口已自动调度 `unit_tests` 与 `z3_soundness_tests` |
| `docs/design/tools/fv_hardening_and_contract_audit_design.md` | 572 行（§3 表 L246 `FVM-5` 行） | **改（仅收口注记）** | 实施收口时仅更新 §3 `FVM-5` 行自检状态，严禁改写附录 A～D 历史正文 |
| `compiler/src/{frontend,syntax,grammar,diagnostics,attributes,core,resolve,verify,sema,module,backend}/**`、`compiler/src/{jenny,jenny_cli,check_file,state_reset}.ts`、`compiler/tools/**`、`docs/design/specs/**`、`docs/ledger/**`、`library/**`、`runtime/**`、`formal/**`、`docs/design/archive/**` | — | **严禁触碰** | 严格遵守交接单 §1 文件边界红线与 `batch.json` `regress_affecting_paths` |

**无平行状态表与模块分层核查结论**：
- 全部空洞检测逻辑收口在单一新叶子模块 `compiler/src/fv/vacuity.ts`，无模块级可变全局状态（`E37` 合规）；
- 新增有向依赖链：`types.ts` ← `vir.ts` ← `loop_cut.ts` ← `vcgen.ts` ← `smt_emit.ts` ← `solver_proc.ts` ← `vacuity.ts` ← `index.ts`，严格单向无环且不触碰 `verify/`/`backend/`/`runtime/`/`jenny.ts`/`jenny_cli.ts`（`E43` 第 9 条合规）；
- 不新增任何平行诊断注册表或 `R15` 码（严守 `FVH-Q7 = b`）。

---

## 2. 核心设计方案（逐项回答交接单 §3 #1～#4）

### 2.1 `loop_cut.ts` 全部 6 处 `halt` 盘点、正常返回锚点与入口前缀边界（回答 §3 #1）

#### 2.1.1 全部 6 处 `halt` 产生点与 `inline_scope` 返回转换盘点

经逐行核查 `compiler/src/fv/loop_cut.ts`，全文件仅有 6 处构造 `{ kind: "halt" }`，及 1 处内联返回转 `goto`：

| 位置 | 所在函数与语句分支 | 语义角色 | `isFnNormalReturn` 标定 | 依据 |
| :--- | :--- | :--- | :---: | :--- |
| `loop_cut.ts:491` | `cutLoop` `latchBlock` 末尾 | 循环归纳步收尾结束（非函数返回） | **严禁置位（省略/`false`）** | 若混入会导致任意循环体可达函数 `reach_ret` 恒为 `sat`（闭环 `FM2` #2） |
| `loop_cut.ts:745` | `cutStmts` `case "break"`（`loopStack` 为空防御兜底） | 非法循环外 `break` 防御兜底 | **严禁置位** | 非正常返回路径 |
| `loop_cut.ts:754` | `cutStmts` `case "continue"`（`loopStack` 为空防御兜底） | 非法循环外 `continue` 防御兜底 | **严禁置位** | 非正常返回路径 |
| `loop_cut.ts:765` | `cutStmts` `case "return"`（`inlineRetStack` 非空） | 有界内联私有助手内部返回 | **不产出 `halt`**（赋值 `retVar` + `goto exitBlock`） | 内联体返回回到外层函数，非顶层正常返回 |
| `loop_cut.ts:767` | `cutStmts` `case "return"`（`inlineRetStack` 为空） | 顶层显式 `return`（含 `vir_lower.ts:2835` 尾表达式与 L2838 `void` 隐式尾 `return`） | **`true`** | 原函数顶层正常返回锚点 |
| `loop_cut.ts:785` | `topoSortBlocks` `b.term ?? { kind: "halt" }` | 拓扑排序空终结符防御兜底 | **严禁置位** | 全部可达块在 `cutStmts`/`cutLoopsToCfg` 已显式终结，此处仅防空兜底 |
| `loop_cut.ts:883` | `cutLoopsToCfg` 顶层 `cutStmts(fn.body)` 后 `!isTerminated(ctx.curBlock)` | 原函数隐式尾退出（如合成无显式 `return` 的 `VirFn` 或非 `unit` 函数尾接 `while true {}`） | **`fn.retTy.kind !== "never"` 时置 `true`** | 对 `if c { return 1 } else { return 2 }` 不可达 `if_merge` 块会被 `topoSortBlocks` 自动剔除；对 `while true {}`（无尾 `return`）时 `loop_exit` 自身标为正常返回锚点且命中 `RC5` 集合 $D$ |

上述全部逻辑仅改 `vir.ts` 与 `loop_cut.ts`，**完全无需触碰 `vir_lower.ts` 与 `call_graph.ts`**。

#### 2.1.2 入口 `requires` / `struct_invariant` 假设边界精准切分（不改 `vir_lower.ts`）

经审计 `vir_lower.ts:2656–2743` 与全仓 `kind: "assume"` 全部 7 处发射点，函数体 `vir.body` 开头固定由 4 段纯直线语句组成（均在 `entry_0` 内，绝不含分支或循环）：
- **Phase 0**：切片形参描述符初始化 `decl`（`st.name` 属于切片形参名或 `$old_elems_<sliceParam>`）；
- **Phase 1**：`mut` 形参入口快照 `decl`（`st.name` 属于某形参的 `p.oldName`）；
- **Phase 2**：`pub fn` 入口 `struct_invariant` 假设 `assume`（由 `vir_lower.ts:2704 → 353` 发射，特征为 `st.kind === "assume"` 且 `st.span` 与 `fn.params` 中某参数 `p.span` 为同一引用 `===`，与函数体内 `@trusted` / `unverified_ensures` 调用的 `assume` 严格隔离，绝不误把函数体首句 `@trusted` 调用的 `assume(false)` 误判为 `FV_VACUOUS_REQUIRES`！）；
- **Phase 3**：入口 `requires #1..#m`（`vir_lower.ts:2719–2742` 按序发射可选 `localAssumes`、`spec_wf` `assert` 及 `st.kind === "assume" && st.expr === fn.requires[i].expr`）。

`cutLoopsToCfg` 先扫描计算精确前缀长度 `entryPrefixLen`：推进过 Phase 0/1 `decl`、Phase 2 `paramSpanSet` `assume`，若 `fn.requires.length > 0` 则顺序匹配全部 `fn.requires[i].expr`（仅允许跨过 `assume` 与 `spec_wf` `assert`，遇其他语句则失败关闭停在 Phase 2 末尾）。在 `cutLoopsToCfg` 中先 `cutStmts(fn.body.slice(0, entryPrefixLen), ctx)`，记录 `entryAfterRequiresOpCount = entry.ops.length`，再继续 `cutStmts(fn.body.slice(entryPrefixLen), ctx)`。

### 2.2 `vcgen.ts` / `smt_emit.ts` / `solver_proc.ts` / `vacuity.ts` 增量查询接线（回答 §3 #2）

1. **`vcgen.ts`（零顶层公式变动）**：
   - 在遍历 `entry_0` 时，于 `entryAfterRequiresOpCount` 处记录 `entryPostRequiresReachVar = curReach`（当 `entryAfterRequiresOpCount === 0` 时即 `reach_entry_0`）；
   - 记录 `blockStartReachVars: Map<blockId, string>`（每个基本块进入时、执行 `block.ops` **之前**的 `curReach`，确保循环体与循环退出合并块的可达谓词不受循环体内部或循环后语句的 `@trusted` `assume` 污染！）；
   - 对每个 `block.term.kind === "halt" && block.term.isFnNormalReturn === true` 的块，在执行完 `block.ops` 后记录其终态 `curReach` 至 `normalReturnReachVars`（全目标已证毕前提下，块尾 `fn_ensures` 的 `assumeAfter` 已被前驱蕴含，与出口前可达等价）。
2. **`solver_proc.ts`（同一 `Z3IncrementalSession` 复用）**：
   - 导出 `Z3IncrementalSession`，新增 `querySat(assertionLine: string): Promise<RawSatQueryResult>`；
   - 在 `index.ts` 验证单个函数时：创建单个 `session = new Z3IncrementalSession(opts, smt.preambleLines)`，先依次 `session.queryGoal(...)` 求解全部 `smt.goals`；当且仅当全部 `VirGoal` 为 `"verified"` 且满足空洞触发条件时，**直接在同一尚未关闭的 `session` 上**调用 `runVacuityCheckOnSession(...)`，最后 `finally { session.close(); }`；
   - `querySat` 每次执行 `(push 1)` → `assertionLine` → `(check-sat)` → `(get-info :rlimit)` → `(pop 1)`（`sat` 分支不调用 `(get-model)`）；若遇到 `unknown` / Z3 软超时 / Node 墙钟看门狗超时（`__WATCHDOG_TIMEOUT__` 触发 `kill()`，下次调用自动 `ensureStarted()` 重启并重发 `preambleLines`），返回 `"unknown" | "timeout"`，由 `vacuity.ts` 如实上浮为 `vacuityStatus: "inconclusive"`；
   - **双档与耗时**：全部空洞查询断言均为纯 `Bool` SSA 变量析取/单变量（`(assert v_reach_...)` 或 `(assert (or v_ret_1 ...))`），在 `Int` 与 `BitVec` 双档完全同构、零 sort 风险；额外耗时为目标值（每函数毫秒级，待实施期 G4 实测回填）。
3. **两步查询 + 循环体查询调度协议（`vacuity.ts`）**：
   - 触发判定：
     - `hasPostOrExitInvariant`：`fn.level !== "panic_free"` 且（`vc.goals` 含 `fn_ensures` 或 `label.startsWith("pub fn 出口")` 的 `struct_invariant`，或 `fn.ensures.length > 0`）；
     - `checkableLoops`：`cfg.loops` 中满足 `hasUserInvariant && !isConstBound` 且 `bodyBlockId` 存在于 `vc.blockStartReachVars`（未被拓扑排序消为不可达死块）的循环；
     - 若函数非 `"verified"`，或 `!hasPostOrExitInvariant && checkableLoops.length === 0` → 返回 `vacuityStatus: "skipped"`，0 次额外查询；
     - *(注意：若 `smt.goals.length === 0` 但 `hasPostOrExitInvariant` 为真，如 `-> never` 带 `ensures` 且无循环目标，仍需按需打开 Z3 会话执行查询 ①。)*
   - **Step 1（查询 ①，`hasPostOrExitInvariant` 为真时执行）**：
     - 查询 `(assert ${vc.entryPostRequiresReachVar})`；
     - `unsat` → 发射 `FV_VACUOUS_REQUIRES`（`span` 取首条 `requires.span`，无 `requires` 时取 `fn.span`），**直接跳过查询 ② 与循环体查询**，`vacuityStatus = "vacuous"`；
     - `unknown` / `timeout` → `hadInconclusive = true`，跳过查询 ②（无法确认入口可达，不误发 `FV_VACUOUS_NO_RETURN`），最终 `vacuityStatus = "inconclusive"`；
     - `sat` → 进入 Step 2。
   - **Step 2（查询 ②，`hasPostOrExitInvariant` 为真、Step 1 返回 `sat` 且函数返回类型非 `never` 时执行）**：
     - 若 `vc.normalReturnReachVars.length === 0` → 直接视为 `unsat`（0 个正常返回锚点）；否则查询 `(assert (or ...normalReturnReachVars))`；
     - `sat` → 正常有返回路径，进入 Step 3；
     - `unknown` / `timeout` → `hadInconclusive = true`，进入 Step 3；
     - `unsat` → 判定 `RC5` 发散豁免（仅当 `fn.level === "contracts"`）与 TCB 归因（从 `fn.tcbEntries` 筛选注入过 `assume` 或可影响路径的 `unverified_ensures` / `trusted_stmt` 条目，排除不注入 `assume` 的 `assumes_termination`），发射 `FV_VACUOUS_NO_RETURN`（含可选 `exemptReason: "explicit_divergence_contracts"` 与 `tcbAttribution`）。
   - **Step 3（受控循环体空洞查询，`checkableLoops.length > 0` 且 Step 1 未判 `unsat`/`inconclusive` 时执行）**：
     - 若 Step 1 未运行（即函数无后置目标但有带用户 `invariant` 的非常量界循环），先查 `(assert ${vc.entryPostRequiresReachVar})`：若非 `sat`（入口永假或未决），不发 `FV_VACUOUS_LOOP_BODY`（未决时记 `hadInconclusive = true`）；
     - 对每个 `loop` 依次查询 `(assert ${blockStartReachVars.get(loop.bodyBlockId)})`：`unsat` 发射提示性 `FV_VACUOUS_LOOP_BODY`（`span = loop.span`，绝不进 `--deny-vacuous` 失败集）；`unknown`/`timeout` 记 `hadInconclusive = true`。
   - **最终 `vacuityStatus` 归集**：`hadInconclusive ? "inconclusive" : warnings.length > 0 ? "vacuous" : "checked"`。

### 2.3 `RC5` 发散豁免精确 CFG 图算法与循环界“非常量”判定规则（回答 §3 #3）

#### 2.3.1 `RC5` 发散豁免机械判据（精确 CFG 割集算法 + Z3 活跃发散检验）

**核心观察**：在 `loop_cut.ts` 产出的无环 CFG 中，每个剪切循环 $L$ 的 `exitMergeBlock`（`loop_exit_<n>`）的入边**精确且排他地**由两部分组成：① 正常条件退出边 `loop_exit_cond_<n>`（`reach_head ∧ ¬cond`）；② 该循环体内全部 `break` 边（内层循环 `break` 受 `loopStack` 隔离不会连到外层 `exitMergeBlock`）。因此：
- **`blockStartReachVars.get(L.exitMergeBlockId)` 为 `unsat`** $\iff$ 循环 $L$ 的 `loop_exit_cond` 与全部 `break` 边均不可达；
- **防误豁免关键守卫（排除循环前 `@trusted` `assume(false)` 导致循环自身不可达的假象）**：额外校验 **`blockStartReachVars.get(L.bodyBlockId)` 为 `sat`**（因 `reach_body ∨ reach_exit_cond ≡ reach_branch`，当 `reach_exit_cond` 为 `unsat` 时，`reach_body` 为 `sat` 充要于循环分叉点确实可达且循环体可进入，从而剔除“循环前或 `condStmts` 内已被 `assume(false)` 杀死”的伪发散循环）；同时因取 `exitMergeBlock` 块**起始**可达变量，循环**之后**的 `@trusted` `assume(false)` 不会把正常退出循环误判为发散循环！

**精确算法**：
1. 仅当 `fn.level === "contracts"` 且查询 ② 返回 `unsat` 时执行；
2. 收集活跃发散循环集合 $D \subseteq V(\text{CFG})$：遍历 `cfg.loops` 中存在于 `blockStartReachVars` 的每个循环 $L$：
   - 查询 `rExit = session.querySat("(assert " + exitStartReach + ")")`；若 `rExit.status` 为 `unknown`/`timeout` 则记 `hadInconclusive = true` 且不入 $D$；
   - 仅当 `rExit.status === "unsat"` 时，再查 `rBody = session.querySat("(assert " + bodyStartReach + ")")`；若 `rBody.status === "sat"`，将 `L.exitMergeBlockId` 加入 $D$（若 `unknown`/`timeout` 则记 `hadInconclusive = true` 且不入 $D$）；
3. **失败关闭前置**：收集 `cfg.blocks` 中全部 `isFnNormalReturn === true` 的块集合 $R$；若 $|R| = 0$ 或 $|D| = 0$，直接返回 `false`（绝不空真豁免）；
4. **CFG 割集可达性判定 `checkRc5DivergenceExemption(cfg, D)`**：
   - 从 `cfg.entry` 出发在 `cfg` 有向边（`goto` / `branch`）上做 DFS/BFS；
   - **遇到任何节点 $u \in D$ 时立即截断（不把 $u$ 当作存活返回锚点、不展开其后继）**；
   - 若遍历过程中触达任一 $r \in R$，则存在一条从 `entry` 到正常返回锚点 $r$ 且**未经过任何发散循环出口**的 CFG 路径 → 返回 `false`（不豁免）；
   - 若整个遍历结束后未触达任何 $r \in R$ → 返回 `true`（满足“每个正常返回锚点的全部前驱路径必经某活跃发散循环”，标 `exemptReason: "explicit_divergence_contracts"`）。

**关键边界逐项验证**：
- `p14`（`while true invariant true { k = 0 }; return k`）：`reach_body = sat`、`reach_exit_start = unsat` → `loop_exit ∈ D`，DFS 在 `loop_exit` 截断，无法到达 `return k` → **豁免** ✅；
- 嵌套发散循环（`while true { while true {} }; return 0`）：外层 `loop_exit_out ∈ D`，截断 `return 0` → **豁免** ✅；
- 双分支发散（`if c { while true {} } else { while true {} }; return 0`）：`loop_exit_1, loop_exit_2 ∈ D`，两条路径均被截断 → **豁免** ✅；
- 带不可达早退正常返回分支（`if x < 0 { return 1 }; while true {}; return 0`，或 `while true { if x < 0 { return 1 } }; return 0`）：DFS 沿 `entry -> ... -> return 1` 未经 $D$ 即触达锚点 `return 1` → **不豁免（保守失败关闭）** ✅；
- 循环前 `@trusted` `assume(false)` + 正常循环：`reach_body = unsat` → $D = \emptyset$ → **不豁免** + 附 TCB 归因 ✅；
- 正常循环 + 循环后 `@trusted` `assume(false)`：`reach_exit_start = sat` → $D = \emptyset$ → **不豁免** + 附 TCB 归因 ✅；
- 无尾 `return` 的 `while true {}`：`loop_exit` 自身在 L883 标 `isFnNormalReturn: true` 且 `loop_exit ∈ D`，DFS 在 `loop_exit` 截断前不计入存活锚点 → **豁免** ✅。

#### 2.3.2 循环界“编译期常量”精确判定规则（`loop_cut.ts`）

定义两个无状态纯函数：
- `isSideEffectFreeStmts(stmts: readonly VirStmt[]): boolean`：当且仅当 `stmts` 中每条语句仅允许为 `assert`（纯检查无状态/控制流变动）时返回 `true`；
- `isPureConstVirExpr(e: VirExpr): boolean`：递归判定 `e` 仅由编译期字面量（`int_lit`、`math_int`、`bool_lit`、`char_lit`）与纯算子（`unary`、`binary`、`cast`、`ite`、`int_wrap`、`bit_op`、`adt_ctor`、`adt_field`、`adt_is`）构成，**不含任何 `var`、`array_select`、`array_store`、`array_const`、`uf_call`、`opaque_dummy`**（注意：顶层 `const` 与定长数组 `[N]T.len()` 已由 `vir_lower.ts` 折叠为 `int_lit`，天然判为常量；运行时 `val`/`var`/参数/`s.len()` 含 `var`，天然判为非常量）。
- **`for_range` 循环**：`isConstBound = isSideEffectFreeStmts(st.loStmts) && isSideEffectFreeStmts(st.hiStmts) && isPureConstVirExpr(st.lo) && isPureConstVirExpr(st.hi)`（跳过 `0..0`、`const N..const M`、`0..arr.len()`；检查 `0..n`、`0..s.len()`）；
- **`while` 循环**：`isConstBound = isSideEffectFreeStmts(st.condStmts) && isPureConstVirExpr(st.cond)`（跳过 `while false`、`while true`、`while 0 < 0`；检查 `while i < n`、`while i < 10` 等含循环变量的循环）。

### 2.4 对现有 `E51`（24/24）与 `E52`（69/69）存量用例的零误报与兼容性核查（回答 §3 #4）

经全量检索 `compiler/tests/fv/unit_tests.ts`（24 项）与 `compiler/tests/fv/z3_soundness_tests.ts`（69 项）：
1. **JSON Schema 向后兼容**：全套件无对 `VerificationReport`/`FunctionVerifyReport` 整对象做 `deepEqual`/`Object.keys` 断言；新增字段均为向后兼容增量扩展，不改动任何既有字段名、类型或默认值；
2. **存量 69 组 Z3 用例零误报核查**：
   - 全套件所有 `ensures false`（仅 `p04`）及假不变式负例（`bv_mul192_false_eq`、`bv_neg_min_false`、`bv_inv_div_zero`、`min_div_neg_false` 等）本身均为 `falsified`，空洞检测按规则跳过（`vacuityStatus = "skipped"`）；
   - 全部已证毕正例（含 `binary_search`、`std.slice.ops` 全 6 函数、`RC2` 双档正例、`x6` 闭区间、`FVM-3a` `struct invariant` 正例等）的 `requires` 均可满足、均有可达正常返回路径，且所有带用户 `invariant` 的非常量界循环均存在可满足的循环体进入状态（如 `n >= 0 && n <= 10` 配 `i < n` 在 `i = 0, n = 1` 可满足）；
   - 不传 `--deny-vacuous` 时默认退出码保持 `0` 不变。

---

## 3. 改什么 / 不改什么

- **改什么**：
  1. `compiler/src/fv/types.ts`：新增报告层空洞警告类型、状态枚举、`VerifyOptions.denyVacuous` 与报告汇总字段；
  2. `compiler/src/fv/vir.ts`：`VirType` 增 `{ readonly kind: "never" }`（Q1=A），`VirCfgTerm` `"halt"` 增 `isFnNormalReturn?: boolean`，`VirCfg` 增 `entryAfterRequiresOpCount` 与 `loops: readonly VirLoopMeta[]`；
  3. `compiler/src/fv/adt.ts`（Q1=A 拍板批准，约 25 行）：`lowerTypeToVir` 识别 `never`、拒绝任何复合类型（struct/enum/option/tuple/slice/array）内嵌 `never`，并在 `mangleVirTypeKey`/`virTypeEquals`/`defaultDummyExpr` 补 `"never"` 分支；
  4. `compiler/src/fv/loop_cut.ts`：6 处 `halt` 精确打标、入口前缀边界切分、循环元数据与编译期常量界判定；
  5. `compiler/src/fv/vcgen.ts`：产出 `entryPostRequiresReachVar`、`normalReturnReachVars`、`blockStartReachVars` 与 `cfg` 引用；
  6. `compiler/src/fv/smt_emit.ts`：`sortOfType` 补 `case "never"` 防御性内部断言；
  7. `compiler/src/fv/solver_proc.ts`：导出 `Z3IncrementalSession` 并增 `querySat` 增量可达查询（保留看门狗与重启恢复）；
  8. `compiler/src/fv/vacuity.ts`（新叶子模块）：两步空洞查询、`RC5` 发散豁免图判定、TCB 归因、循环体查询与 `--deny-vacuous` 阻断判定；
  9. `compiler/src/fv/index.ts`：`--deny-vacuous` 参数解析、`validateNeverReturnOnly(vir)` 入口失败关闭校验、同一会话衔接空洞检测、退出码 `1` 门控与文本/JSON 输出；
  10. `compiler/tests/fv/{unit_tests,z3_soundness_tests}.ts`：补齐 `E51`/`E52` 全矩阵（含真实 `.jn` `-> never` 端到端 Z3 正反例）与 5 刀撤回变异锁；
  11. `docs/design/tools/fv_hardening_and_contract_audit_design.md`：仅更新 §3 `FVM-5` 行进度注记。
- **不改什么**：
  - 严禁触碰 `compiler/src/fv/vir_lower.ts`、`compiler/src/fv/call_graph.ts`、`compiler/src/{frontend,syntax,grammar,diagnostics,attributes,core,resolve,verify,sema,module,backend}/**`、`compiler/src/{jenny,jenny_cli,check_file,state_reset}.ts`、`compiler/tools/**`、`docs/design/specs/**`、`docs/ledger/**`、`library/**`、`runtime/**`、`formal/**`、`docs/design/archive/**`、全局 `docs/tests/fuzz_seeds.json` 及 `fv_hardening_and_contract_audit_design.md` 附录 A～D。

---

## 4. 必做失败关闭防线清单（Fail-Closed Checklist）

| 编号 | 防线描述 | 消费点 / 位置 | 失败关闭动作 |
| :---: | :--- | :--- | :--- |
| **`FC-1`** | 严禁将 `latchBlock`、循环外 `break`/`continue` 兜底、`topoSortBlocks` 兜底及 `inline_scope` 内返回混入正常返回锚点 | `loop_cut.ts` L491/L745/L754/L765/L785 | 仅 L767（非内联 `return`）与 L883（非 `never` 隐式尾退出）置 `isFnNormalReturn: true` |
| **`FC-2`** | 入口前缀切分不得吞入函数体首条 `@trusted` / `unverified_ensures` 调用的 `assume` | `loop_cut.ts#computeEntryPrefixLen` | Phase 2 仅认 `paramSpanSet` 精确引用匹配，Phase 3 仅按序匹配 `fn.requires[i].expr`，遇非 `assume`/`spec_wf assert` 立即截断 |
| **`FC-3`** | 任一空洞 Z3 查询返回 `unknown` / 超时 / 看门狗异常绝不静默标为 `"checked"` | `solver_proc.ts#querySat` + `vacuity.ts` | 如实记录 `vacuityStatus: "inconclusive"`；查询 ① 未决时跳过查询 ② 不误报 |
| **`FC-4`** | 存在任意非 `"verified"` 目标（`falsified`/`unknown`/`timeout`）或函数为 `trusted`/`unsupported` 时跳过空洞检测 | `index.ts` + `vacuity.ts` | 直接记 `vacuityStatus: "skipped"`，不发误导性空洞警告 |
| **`FC-5`** | `RC5` 豁免必须排除 0 正常返回锚点与“循环前/后 `@trusted` `assume(false)`”伪发散 | `vacuity.ts` + `vcgen.ts` | 强制 `normalReturnBlocks.length > 0 && D.size > 0`；使用 `blockStartReachVars` 校验 `reach(bodyBlock) = sat` 且 `reach(exitMergeBlock_start) = unsat` |
| **`FC-6`** | `RC5` 仅限 `"contracts"` 档，`"full"` / `"panic_free"` 档与含不可达早退返回分支绝不豁免 | `vacuity.ts#checkRc5DivergenceExemption` | 非 `"contracts"` 档直接不豁免；CFG DFS 避开 $D$ 若能触达任一正常返回锚点直接返回 `false` |
| **`FC-7`** | `FV_VACUOUS_LOOP_BODY` 绝不误报无用户 `invariant` 循环或常量界循环，且绝不纳入 `--deny-vacuous` 阻断集 | `loop_cut.ts` + `vacuity.ts#isBlockingVacuityWarning` | 仅 `hasUserInvariant && !isConstBound` 且在可达块内才查；`isBlockingVacuityWarning` 仅认 `FV_VACUOUS_REQUIRES` 与非豁免 `FV_VACUOUS_NO_RETURN` |
| **`FC-8`** | TCB 归因仅关联注入假设或状态扰动的 `unverified_ensures`/`trusted_stmt`，不混淆 `assumes_termination` | `vacuity.ts` | 过滤 `fn.tcbEntries` 仅保留 `unverified_ensures` / `trusted_stmt`（非空时挂入 `warning.tcbAttribution`） |
| **`FC-9`** | 无效 CLI 选项或 `--deny-vacuous` 误写附值（如 `--deny-vacuous=foo`）失败关闭 | `index.ts#parseVerifyArgs` | 仅接受精确标志 `--deny-vacuous`，未知形式走 `parseError` 返回退出码 `1` |
| **`FC-10`** | （Q1=A 必做）`never` 仅允许作为函数顶层返回类型，其余位置一律失败关闭 | `adt.ts` + `index.ts#validateNeverReturnOnly` + `smt_emit.ts` | 复合类型（struct/enum/option/tuple/slice/array）在 `adt.ts` 报 `FV_UNSUPPORTED_CONSTRUCT`；形参/局部变量/`havoc`/`inline_scope.retTy`/表达式/契约含 `never` 在 `index.ts#validateNeverReturnOnly` 报 `FV_UNSUPPORTED_CONSTRUCT`（并把 `calleeOutcomes` 标为 `unsupported`）；`smt_emit.ts#sortOfType` 遇 `never` 抛内部断言 |

---

## 5. 探针维度与撤回变异计划

- **`E51`（纯 Node 单元与 SMT 快照，`compiler/tests/fv/unit_tests.ts`）**：
  1. `parseVerifyArgs` 解析 `--deny-vacuous` 正反例（含 `--deny-vacuous=1` 非法失败关闭）；
  2. `cutLoopsToCfg` 正常返回锚点精准区分（显式 `return`、`void` 隐式尾退出 vs `latchBlock` vs 循环外 `break`/`continue` vs `inline_scope` 内返回转 `goto`）；
  3. `checkRc5DivergenceExemption` 纯图算法正反例矩阵（单发散循环、嵌套发散循环、双分支发散、带不可达早退返回分支拒绝豁免、空锚点拒绝豁免、空割集拒绝豁免）；
  4. `isConstBound` 判定（`0..0` / `const N..const M` / `while false` 跳过 vs `0..n` / `0..s.len()` / `while i < n` 纳入）；
  5. `VerificationReport` JSON Schema 向后兼容与 `formatVerificationReportText` 渲染（警告、豁免原因、TCB 归因、`inconclusive`）。
- **`E52`（真实 Z3 健全性套件，`compiler/tests/fv/z3_soundness_tests.ts`，含 `Int` 与 `BitVec` 双档及 64/32 位对照）**：
  1. `FV_VACUOUS_REQUIRES`：`p13`（`Int` 档）及 `BitVec` 档永假 `requires`（默认退出码 `0` + 报 `FV_VACUOUS_REQUIRES`，`--deny-vacuous` 退出码 `1`）；`pub fn` 入口矛盾 `struct invariant` 触发 `FV_VACUOUS_REQUIRES`；
  2. `FV_VACUOUS_NO_RETURN`（非豁免）：调用 `@trusted` 永假 `ensures` 被调方（首句调用与循环前后调用三变体，附 TCB 归因）、无 TCB 必然不可达分支无返回、带不可达早退返回分支的 `while true`（默认退出码 `0`，`--deny-vacuous` 退出码 `1`）；
  3. `RC5` 发散豁免：`p14`（`"contracts"` 显式无退出服务循环，标 `exemptReason: "explicit_divergence_contracts"`，`--deny-vacuous` 退出码 `0`）；按 Q1=A 拍板，端到端 `.jn` `-> never` 返回类型函数验证（正常 `requires` 豁免查询 ②、`--deny-vacuous` 退出码 `0`；永假 `requires` 仍报 `FV_VACUOUS_REQUIRES`、`--deny-vacuous` 退出码 `1`；非顶层返回位如 `never` 形参/调用 `-> never` 被调方/复合类型内嵌 `never` 严格报 `FV_UNSUPPORTED_CONSTRUCT` 闭环 `FC-10`）；
  4. `FV_VACUOUS_LOOP_BODY`：用户 `invariant` 意外蕴含 `!cond` 的非常量界 `while` / `for` 循环报 `FV_VACUOUS_LOOP_BODY` 且 `--deny-vacuous` 退出码仍为 `0`；无用户 `invariant` 循环与 `for i in 0..0` 常量界循环零警告；
  5. 合法正常函数零误报：`binary_search`、`std.slice.ops` 6 函数（64/32 位）、`BitVec` 函数与有界内联函数均 `warnings === []`、`vacuityStatus === "checked"`、`--deny-vacuous` 退出码 `0`；
  6. 未证毕跳过与 `inconclusive` 态：含 `falsified` 目标的函数 `vacuityStatus === "skipped"`；极低 `--rlimit` 或模拟超时触发 `vacuityStatus === "inconclusive"`。
- **5 刀撤回变异计划（实施期 G4 在导出副本实测）**：
  1. 撤回 `isFnNormalReturn` 过滤（把 `latchBlock` `halt` 混入正常返回锚点）→ `E51`/`E52` 必击杀；
  2. 撤回查询 ① `FV_VACUOUS_REQUIRES` 发射 → `E52` 必击杀；
  3. 撤回查询 ② `FV_VACUOUS_NO_RETURN` 或 `RC5` 豁免判定 → `E51`/`E52` 必击杀；
  4. 撤回 `FV_VACUOUS_LOOP_BODY` 发射 → `E52` 必击杀；
  5. 撤回 `--deny-vacuous` 退出码 `1` 门控 → `E52` 必击杀。

---

## 6. 影响面预测（`impact-predict`）

本单仅改动 `compiler/src/fv/**`、`compiler/tests/fv/**` 与设计文档注记，不触碰 `jenny check` 前端/语义检查器，预期 `impact_scan` 零语料诊断变化：

```json impact-predict
{
  "expected_new_reject": [],
  "expected_new_accept": [],
  "expected_other_change": []
}
```

---

## 7. 待用户裁定项

无。

> **已拍板裁定记录（Q1，2026-12-15）**：针对 `-> never` 返回类型与 `compiler/src/fv/adt.ts` 文件边界冲突，用户已在[决策单 Q1](../../orchestrator/batches/B-20261215-fvm-5/decisions/T-20261215-fvm-5-vacuity-check-deny-vacuous_Q1.md) 明确拍板选 **A**（允许本单增量改动 `compiler/src/fv/adt.ts` 约 25 行，端到端支持顶层 `-> never` 返回类型并在 `E52` 跑真实 `.jn` 用例，仍严禁触碰 `vir_lower.ts` 与 `call_graph.ts`，与 `B-20261215-s3-spin-4` 保持物理 0 文件重叠）。上述结论已全部落入本设计卡 §1.2、§3、§4（`FC-10`）与 §5。

---

## 8. 请验收线确认项

以下两项已有现行设计依据，仅请验收线在 `step0_notes` 确认工程口径（不触发停单）：

1. **`--deny-vacuous` 触发退出码 `1` 时的顶层 `VerificationReport.status` 取值**：依据 `fv_hardening_and_contract_audit_design.md v2.1` §2.1 组件 1D #5 与交接单 §2.3 #2，不传 `--deny-vacuous` 时全目标证毕仍为 `status: "verified", exitCode: 0`；传入 `--deny-vacuous` 且存在 `FV_VACUOUS_REQUIRES` 或非豁免 `FV_VACUOUS_NO_RETURN`（且无更高优先级的 `falsified`/`unsupported`/`inconclusive`）时，建议在 `VerificationStatus` 增量加入 `"vacuous"` 并输出 `status: "vacuous", exitCode: 1`（避免 `status: "verified"` 与 `exitCode: 1` 语义冲突，且不传开关时 100% 向后兼容）。请确认是否采纳 `"vacuous"`。
2. **无后置目标函数（如 `"panic_free"` 档）执行 `FV_VACUOUS_LOOP_BODY` 时的入口可达守卫**：依据交接单 §2.1 #3 与 §2.2 #3，当函数无 `fn_ensures`/`pub fn` 出口 `struct_invariant`（故不跑查询 ① 也不发 `FV_VACUOUS_REQUIRES`）但含带用户 `invariant` 的非常量界循环时，建议先查 `entryPostRequiresReachVar` 确认为 `sat` 后再对循环体报 `FV_VACUOUS_LOOP_BODY`（避免入口本身永假在 `"panic_free"` 下误报成循环体空洞）。请确认该口径。

---

## 9. 需留意事项（告知）

- **用户决策 Q1（范围变更，选 A）**：已批准并完成 `compiler/src/fv/adt.ts` 增量改动，端到端支持顶层 `-> never` 返回类型并在 `E52` 跑通真实 `.jn` 正反例（其余位置含形参/局部/复合类型/被调返回值由 `adt.ts`、`index.ts#validateNeverReturnOnly` 与 `smt_emit.ts#sortOfType` 三层失败关闭）；全程未触碰 `vir_lower.ts` 与 `call_graph.ts`，与 `B-20261215-s3-spin-4` 保持物理 0 文件重叠。
- **`RC5` 解释性收紧与非豁免边界（核对补充 #4）**：
  1. `RC5` 判定在 `reach(exitMergeBlock_start) = unsat` 基础上附加 `reach(bodyBlock) = sat`（确保循环确实活跃进入而非循环前 `assume(false)` 伪发散），作为 `fv_hardening_and_contract_audit_design.md v2.1` 附录 C `RC5` 的解释性收紧；
  2. 无循环调用者直接调用 `contracts` 档已证毕 `ensures false` 发散被调方时，因调用者自身无活跃发散循环（$D = \emptyset$），在 `RC5` 下**不豁免**、报 `FV_VACUOUS_NO_RETURN` 且在 `--deny-vacuous` 下返回退出码 `1`（已在 `E52` `fvm5_rc5_divergence_and_never` 中锁定）。
- **TCB 归因采用方案（a）机械判定（核对补充 #5）**：`vcgen.ts` 记录每条 `unverified_ensures` `assume` 前后的可达变量对 `tcbAssumeTransitions`，`vacuity.ts` 按“同会话 `beforeReach = sat` 且 `afterReach = unsat`”机械归因阻断该路径的 `unverified_ensures` TCB 条目（若遇 `@trusted` 语句导致的 `trusted_stmt` 条目仍按 `fn.tcbEntries` 保守归因）；当 `unverified_ensures` 并未阻断路径时绝不误挂归因。
- **0 目标函数的无 Z3 降级口径（核对补充 #3）**：函数若 `smt.goals.length === 0` 但带 `ensures` 需要空洞检测，会在按需启动增量 Z3 会话时探测 Z3；若环境缺少 Z3，仅将该函数标记 `vacuityStatus = "inconclusive"`，不将无目标报告升级为 `solver_error` 或退出码 `2`。
- **台账与 fuzz 种子**：本单无需更新台账（`docs/ledger/**` 零改动），亦未触碰静态检查器/`jrt` 及全局 `docs/tests/fuzz_seeds.json`。

---

## 10. 流程摩擦

无。

---

## 11. 编码实施、提交态自检（G2 / G4）与交接

### 11.1 实施交付与根治/临时补丁性质登记

- **提交列表**：
  - `1c7edde12`：`[agy-code] feat(compiler): FVM-5 组件 1D 两步契约与循环空洞检测、RC5 豁免与 --deny-vacuous（E51 30/30，E52 75/75，E19 0 错，E43 159/159）`
  - 紧随本任务日志、交接单完成情况汇总与 `fv_hardening_and_contract_audit_design.md` §3 `FVM-5` 行进度注记的纯文档收口提交。
- **改动文件清单（严格零越界，物理 0 重叠 `vir_lower.ts` / `call_graph.ts`）**：
  - `compiler/src/fv/types.ts`（230 行）：新增 `VacuityWarningKind`、`VacuityStatus`、`VacuityExemptReason`、`VacuityWarning`、`VerifyOptions.denyVacuous`、`VerificationStatus` 增 `"vacuous"`、`FunctionVerifyReport` 与 `VerificationReport` 增空洞字段。
  - `compiler/src/fv/vir.ts`（755 行）：`VirType` 增 `{ readonly kind: "never" }`；`VirCfgTerm` `"halt"` 增 `isFnNormalReturn?: boolean`；`VirCfg` 增 `entryAfterRequiresOpCount`、`entryPrefixValid`、`loops: readonly VirLoopMeta[]`；`VirStmt` `assume` 增 `tcbCallee?: string`。
  - `compiler/src/fv/adt.ts`（1512 行，Q1=A 批准）：`lowerTypeToVir` 识别 `never`；复合类型（struct/enum/option/tuple/slice/array）内嵌 `never` 报 `FV_UNSUPPORTED_CONSTRUCT`；`mangleVirTypeKey`/`virTypeEquals`/`defaultDummyExpr` 补 `"never"` 分支。
  - `compiler/src/fv/loop_cut.ts`（1044 行）：6 处 `halt` 精确区分正常返回锚点；`computeEntryPrefixLen` 结合单入口块前置断言切分 `requires` 前缀；收集 `VirLoopMeta` 并实现 `isSideEffectFreeStmts`/`isPureConstVirExpr` 常量界判定；支持 `isNeverReturn` 函数尾退出不打正常返回标。
  - `compiler/src/fv/vcgen.ts`（537 行）：产出 `entryPostRequiresReachVar`、`normalReturnReachVars`、`blockStartReachVars`、`tcbAssumeTransitions` 与 `cfg` 引用。
  - `compiler/src/fv/smt_emit.ts`（670 行）：`sortOfType` 补 `case "never"` 内部失败关闭断言；`emitAssume` 保持无侵入。
  - `compiler/src/fv/solver_proc.ts`（495 行）：导出 `Z3IncrementalSession` 并新增 `querySat(extraAssertions, opts)` 增量可达查询（保留看门狗、超时/异常重启恢复与统计）。
  - `compiler/src/fv/vacuity.ts`（**新叶子模块**，318 行）：实现两步空洞查询（Query ①/②）、`RC5` 发散豁免图判定（`checkRc5DivergenceExemption`）、机械 TCB 归因（方案 a）、循环体空洞查询（`FV_VACUOUS_LOOP_BODY`）、`isBlockingVacuityWarning` 与 `--deny-vacuous` 门控。
  - `compiler/src/fv/index.ts`（1126 行）：解析 `--deny-vacuous`（非法附值失败关闭）；实现 `validateNeverReturnOnly` 详尽 AST/VIR 校验；同 Z3 会话衔接空洞检测（含 0 目标按需探测与无 Z3 降级）；按优先级 `falsified(1) > unsupported(1) > inconclusive(2) > vacuous(1) > verified(0)` 汇总报告并渲染文本/JSON 输出。
  - `compiler/tests/fv/unit_tests.ts`（1729 行，30 组）：新增 6 组 `E51` 纯 Node 单测（含 `vir_lower.ts` 跨文件出口 `struct_invariant` 标签前缀锁）。
  - `compiler/tests/fv/z3_soundness_tests.ts`（4585 行，75 组）：新增 6 组 `E52` 真实 Z3 健全性测试（覆盖 `Int`/`BitVec`、64/32 位、`-> never` 真实 `.jn`、TCB 归因、循环体空洞、`inconclusive` 与 `--deny-vacuous`）。
  - `docs/design/tools/fv_hardening_and_contract_audit_design.md`：仅更新 §3 `FVM-5` 行进度注记（附录 A～D 原样未动）。
- **根本解决 vs 临时补丁与补丁普查**：
  - 全部改动均为组件 1D 的**根本结构实现**，**无任何临时补丁（0 项）**，无需退役计划。
  - `patch_census` 提交态对比 `develop`：当前 `S=108 F=45 T=7 R=214 W=173 K=39 G=13`，7 项增量全部为 **`+0`**。
  - `compiler/src/fv/*.ts` 共 18 个文件、15,153 行；`compiler/tests/fv/*.ts` 共 3 个文件、6,341 行。

### 11.2 验收线 9 条第 0 步核对补充落实对照

| 核对补充 | 要点 | 落实位置（`1c7edde12`） |
| :---: | :--- | :--- |
| #1 | 采纳 `VerificationStatus = "vacuous"`，优先级 `falsified(1) > unsupported(1) > inconclusive(2) > vacuous(1) > verified(0)`；`vacuityStatus = "inconclusive"` 不阻断 | `types.ts:152-158`、`vacuity.ts:55-59`、`index.ts:942-990`、`unit_tests.ts`（`fvm5_report_schema_and_priority`） |
| #2 | 仅在 `allGoalsVerified && level !== "panic_free" && hasPostTarget` 时运行空洞检测（含 Query ①/②/循环体）；`panic_free` 直接 `skipped` | `index.ts:740-772,802`、`vacuity.ts:44-52,140-145`、`z3_soundness_tests.ts` |
| #3 | `smt.goals.length === 0` 且带 `ensures` 时按需探测 Z3；无 Z3 仅记 `vacuityStatus = "inconclusive"`，不升 `solver_error`/退出码 2 | `index.ts:819-838,875-895` |
| #4 | 登记 `RC5` `reach(bodyBlock) = sat` 解释性收紧 + 无循环调用 `contracts` `ensures false` 被调方不豁免并锁定于 `E52` | 本日志 §9 + `z3_soundness_tests.ts`（`fvm5_rc5_divergence_and_never`） |
| #5 | 采纳方案（a）机械 TCB 归因（`beforeReach = sat && afterReach = unsat`） | `vcgen.ts:257-263,443-448`、`vacuity.ts:242-264`、`z3_soundness_tests.ts`（`fvm5_vacuous_no_return_and_tcb`） |
| #6 | `validateNeverReturnOnly` 穷尽检查形参、`roots`、`ufDecls`、`adtDefs`、`requires`/`ensures`/`decreases`、全部语句与全部 `VirExpr` 节点及非内联 `return` 带值 | `index.ts:211-445,776-794`、`z3_soundness_tests.ts`（`fvm5_rc5_divergence_and_never`） |
| #7 | 入口前缀切分加 `ctx.curBlock.id === entry.id && ctx.blocks.length === 1 && !isTerminated(entry)` 断言；失配时 `entryPrefixValid = false` → `entryPostRequiresReachVar = null` → `inconclusive` | `loop_cut.ts:1013-1025`、`vcgen.ts:471-475`、`vacuity.ts:147-154` |
| #8 | `E51` 加跨文件锁验证 `vir_lower.ts` 出口 `struct_invariant` 标签前缀与 `PUB_EXIT_INVARIANT_LABEL_PREFIX` 一致 | `vacuity.ts:16`、`unit_tests.ts`（`fvm5_pub_exit_invariant_label_lock`） |
| #9 | 补记实测空洞开销（`Int`/`BitVec`）与 `E43` 新文件数（159） | 见下方 §11.5 |

### 11.3 失败关闭防线 `FC-1`～`FC-10` 提交态行号对位表（`1c7edde12`）

| 编号 | 实际实现位置（`1c7edde12`） | 失败关闭动作实测核对 |
| :---: | :--- | :--- |
| **`FC-1`** | `loop_cut.ts:522`（`latchBlock`）、`810`（循环外 `break`）、`819`（循环外 `continue`）、`830`（内联 `goto`）、`832`（顶层 `return` `isFnNormalReturn: true`）、`850`（`topoSortBlocks` 兜底）、`1031`（非 `never` 尾退出 `isFnNormalReturn: true`） | 仅 L832 与 L1031 置 `isFnNormalReturn: true`，其余 5 处均为 `false`/不设；已由 `E51` 单测与 M1 撤回变异锁定 |
| **`FC-2`** | `loop_cut.ts:919-976`（`computeEntryPrefixLen`）、`1013-1025`（单入口块断言）、`vacuity.ts:147-154` | 仅认参数域与 `fn.requires` 顺序前置；入口结构失配转 `entryPostRequiresReachVar = null` → `vacuityStatus = "inconclusive"` |
| **`FC-3`** | `solver_proc.ts:393-449`（`querySat`）、`vacuity.ts:182-190,209-210,223-236,249-263,301-303,306-310` | 任一查询返回 `unknown`/`timeout`/`error` 均记 `inconclusive`，Query ① 未决跳过 Query ②；已由 `E52` `--rlimit=500` 用例实测 |
| **`FC-4`** | `index.ts:740-772,802,869-873`、`vacuity.ts:44-52` | 非全证毕、`panic_free` 档、`trusted`/`unsupported` 或无后置目标函数均记 `vacuityStatus = "skipped"` |
| **`FC-5`** | `vcgen.ts:396`（`blockStartReachVars`）、`vacuity.ts:97-106,221-238` | 强制 `normalReturnBlocks.length > 0 && D.size > 0` 且 `reach(bodyBlock) = sat && reach(exitMergeBlock_start) = unsat` |
| **`FC-6`** | `vacuity.ts:214`（`fn.level === "contracts"`）、`93-129`（`checkRc5DivergenceExemption`） | 非 `contracts` 档直接不豁免；CFG DFS 绕开 $D$ 触达任意正常返回锚点返回 `false` |
| **`FC-7`** | `loop_cut.ts:242-286`（`isSideEffectFreeStmts`/`isPureConstVirExpr`）、`vacuity.ts:55-59,288-291` | 无用户 `invariant` 与编译期常量界循环跳过；`FV_VACUOUS_LOOP_BODY` 不进 `--deny-vacuous` 阻断集 |
| **`FC-8`** | `vcgen.ts:257-263,443-448`、`vacuity.ts:242-264` | 机械归因 `beforeReach = sat && afterReach = unsat` 的 `unverified_ensures` 及 `trusted_stmt`，不混淆 `assumes_termination` |
| **`FC-9`** | `index.ts:90-91,182-184` | 仅接受精确标志 `--deny-vacuous`，附值或未知参数走 `parseError` 返回退出码 `1` |
| **`FC-10`** | `adt.ts:538,843,923,1027,1054,1106,1122,1134,1159,1256,1292`、`index.ts:211-445,776-794`、`smt_emit.ts:63-64` | `never` 仅限顶层返回类型；非顶层全部 `FV_UNSUPPORTED_CONSTRUCT`，`sortOfType` 遇 `never` 抛内部断言 |

### 11.4 G2 先红后绿实测记录

1. **先写用例跑红（实现代码改动前）**：在 `compiler/tests/fv/z3_soundness_tests.ts` 写入 6 组 `FVM-5` Z3 用例并执行 `cd compiler && node tests/fv/z3_soundness_tests.ts`，实测 **69 通过、6 失败**（既有 69 组全绿，新增 6 组全部因缺少 `denyVacuous`/空洞检测/`-> never` 支持而跑红）。
2. **实现后跑绿**：完成上述 9 个源模块与 6 组 `E51` 单测并提交 `1c7edde12`，`E51` 30/30、`E52` 75/75 全绿。

### 11.5 G4 提交态实测验证（绑定提交 `1c7edde12`）

- **主控自检命令**：`node tools/orchestrator.ts verify`（退出码 `0`，总耗时 **237.6s**，已绑定并入账到 `1c7edde12`）：
  - **Preflight**：全项通过——`impact_scan` 预期外差异 **0**（与 `impact-predict` 空数组一致）；`patch_census` 7 项指标对比 `develop` 全为 **`+0`**；`formal` 跳过（未触及 `formal/`）。
  - **实施期回归**（`regress --only E8,E19,E37,E38,E43,E51,E52`，**7 / 7 PASS**）：
    - `E8` 解析：**39 / 39**（0.7s）
    - `E19` 类型检查：`tsc` **0 错误**（20.9s）
    - `E37` 模块级状态守卫：`src` **9 / 9**，`runtime` **0 / 0**（11.8s）
    - `E38` 检查耗时守卫：**5 / 5**（1.1s）
    - `E43` 导入方向守卫：扫描 **159 个文件**（新增 `vacuity.ts`），**0 处违规**，规则自检 **47 / 47**（1.8s）
    - `E51` 纯 Node 单元与 SMT 快照：**30 / 30**，失败 0（1.6s）
    - `E52` 真实 Z3 健全性套件（Z3 5.4.1）：**75 / 75**，失败 0（39.3s；非线性乘除：目标 5，证毕 4、证伪 1、unknown 0，耗时 436ms）
  - **规则目录校验**：`regress --catalog` **314 / 314** 一致。
- **空洞检测实际耗时实测（同 Z3 5.4.1 增量会话，64 位，单位 ms）**：

| 探测场景 | 主目标验证耗时 (`goalMs`) | 空洞检测总耗时 (`vacTotalMs`) | 分项明细 (`q1` / `q2` / `rc5` / `tcb` / `loopBody`) |
| :--- | :---: | :---: | :--- |
| `int_clean`（`Int` 档正常带循环函数） | 9ms | **1ms** | `0 / 0 / 0 / 0 / 1` |
| `bv_clean`（`BitVec` 档正常带循环函数） | 27ms | **3ms** | `2 / 0 / 0 / 0 / 1` |
| `int_p14`（`Int` 档 `RC5` 发散循环） | 8ms | **1ms** | `0 / 0 / 1 / 0 / 0` |
| `bv_p14`（`BitVec` 档 `RC5` 发散循环） | 6ms | **1ms** | `0 / 0 / 1 / 0 / 0` |
| `int_tcb`（`Int` 档 TCB 归因） | 8ms | **0ms** | `0 / 0 / 0 / 0 / 0` |
| `bv_tcb`（`BitVec` 档 TCB 归因） | 7ms | **1ms** | `0 / 0 / 0 / 1 / 0` |

### 11.6 5 刀撤回变异实测（基于 `git archive 1c7edde12` 导出副本）

在独立临时导出副本中逐一施加 5 刀单点撤回变异（主工作区零污染），实测 **5 / 5 全部击杀**：

| 变异编号 | 撤回目标 | 实测结果 | 击杀证据 |
| :---: | :--- | :---: | :--- |
| **`M1`** | `loop_cut.ts`：把 `latchBlock` `halt` 误标 `isFnNormalReturn: true` | **击杀** ✅ | `E51` 29/30（`fvm5_loop_cut_normal_return_and_const_bound` 失败） |
| **`M2`** | `vacuity.ts`：屏蔽 `FV_VACUOUS_REQUIRES` 发射 | **击杀** ✅ | `E52` 73/75（2 组 `requires` 空洞测试失败） |
| **`M3`** | `vacuity.ts`：强制 `isRc5Exempt = false` | **击杀** ✅ | `E52` 73/75（2 组 `RC5` 发散豁免测试失败） |
| **`M4`** | `vacuity.ts`：屏蔽 `FV_VACUOUS_LOOP_BODY` 发射 | **击杀** ✅ | `E52` 74/75（循环体空洞测试失败） |
| **`M5`** | `vacuity.ts`：屏蔽 `--deny-vacuous` 阻断门控 | **击杀** ✅ | `E51` 29/30（`fvm5_report_schema_and_priority` 失败） |

### 11.7 台账更新与未做 / 交接

- **台账更新**：**无需更新台账**（交接单未点名任何台账编号，且实现与测试中未新发现跨任务缺陷或临时措施）。
- **未做 / 交接事项**：无遗留缺口；后续 `FVM-6+`（组件 1A～1C/1E/1F）可直接复用 `compiler/src/fv/vacuity.ts` 叶子模块、`Z3IncrementalSession#querySat` 与 `VerificationStatus = "vacuous"` 口径。当前状态仅标记为 **🔎 自检通过，待独立验收**。
