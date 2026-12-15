# 任务交接单：`T-20261215-fvm-5-vacuity-check-deny-vacuous`（`FVM-5`）

- **任务 ID**：`T-20261215-fvm-5-vacuity-check-deny-vacuous`
- **所属批次**：`B-20261215-fvm-5`（形式化验证 Phase 2 首单前置小单；与 `B-20261215-s3-spin-4` 物理 0 文件重叠并行）
- **优先级**：P1（在 `std` 规模扩写前落地契约与循环空洞检测及 `--deny-vacuous`，防止无意写出永假 `requires` 或死路径 `ensures` 被静默判 `verified`）
- **基线分支**：`develop`（须以 `--base develop` 对照；前置 `FVM-4` `ebe945c67` 与加固细化方案 `v2.1` `1a70ef875` 均已验收合入）
- **权威上位依据（唯一口径，如本单摘要与上位已拍板正文存在细微措辞差异，一律以上位已拍板正文为准）**：
  - [`docs/design/tools/fv_hardening_and_contract_audit_design.md`](../design/tools/fv_hardening_and_contract_audit_design.md)（`v2.1` 已整案拍板 `FVH-Q1`～`FVH-Q8`：**重点见 §2.1 组件 1D、§3 切片表 `FVM-5`、§4 `FVH-Q2` / `FVH-Q7 = b`、附录 A `FM2` / `Fm4`、附录 C `RC5` 与附录 D**）
  - [`docs/design/tools/formal_verifier_mvp_design.md`](../design/tools/formal_verifier_mvp_design.md)（`v2.1` 架构约束：§1.3 `E43` 第 9 条无环 DAG 与 `E37` 零模块状态、§5.3 增量 Z3 会话与看门狗）
  - 前序评审探针参考（只读，严禁修改）：[`docs/tests/2026-12-14_fv_hardening_review_probes/`](../tests/2026-12-14_fv_hardening_review_probes/README.md)（重点：`p13_f4_contradictory_requires.jn` 与 `p14_f4_diverging_contracts.jn`）
  - 工程规范：[`docs/rules/implementation_sop.md`](../rules/implementation_sop.md)、[`docs/rules/compiler_architecture_guide.md`](../rules/compiler_architecture_guide.md)

---

## 1. 任务目标与物理边界红线

按已整案拍板的 `fv_hardening_and_contract_audit_design.md v2.1` §2.1 **组件 1D** 与 §3 **`FVM-5`**，在既有 Z3 增量 `push`/`pop` 会话上落地**单向健全的两步契约与循环空洞检测（Vacuity Check）**及 `--deny-vacuous` CLI 选项，全部空洞告警严格归属 `compiler/src/fv/types.ts` 报告层（遵守 `FVH-Q7 = b`，**零 `R15` / 规范卷 / `jenny_cli.ts` 改动**）。

### 严格文件边界红线（与并行批 `B-20261215-s3-spin-4` 物理 0 重叠）
- **仅允许新增/修改**：
  - `compiler/src/fv/{types,vir,loop_cut,vcgen,smt_emit,solver_proc,index}.ts`（及按需在 `compiler/src/fv/` 下新增独立叶子模块；严守 `E43` 第 9 条无环 DAG 与 `E37` 零模块级可变状态）；
  - `compiler/tests/fv/**`（纯 Node 单元/SMT 快照 `E51` 与真实 Z3 套件 `E52`）；
  - `docs/design/tools/fv_hardening_and_contract_audit_design.md`（仅在收口时更新 `FVM-5` 进度注记，**严禁改写附录 A/B/C/D 历史评审正文**）。
- **严禁触碰（专归同拍并行批 `B-20261215-s3-spin-4` 或非本单范围）**：
  - **`compiler/src/fv/vir_lower.ts` 与 `compiler/src/fv/call_graph.ts`**（`halt` 均在 `loop_cut.ts` 构造，空洞检测无需改动这两个文件，确保与 `S3-Spin-4` 物理 **0 文件重叠**！）；
  - `compiler/src/{frontend,syntax,grammar,diagnostics,attributes,core,resolve,verify,sema,module,backend}/**` 与 `compiler/src/{jenny.ts,jenny_cli.ts,check_file.ts,state_reset.ts}`（`jenny verify` 参数全部由 `compiler/src/fv/index.ts#parseVerifyArgs` 解析）；
  - `compiler/tools/**`、`docs/design/specs/**`、`docs/ledger/**`、`library/**`、`runtime/**`、`formal/**`、`docs/design/archive/**`。

---

## 2. 本单必须交付的核心内容

严格对齐 `fv_hardening_and_contract_audit_design.md v2.1` §2.1 **组件 1D**、§4 **`FVH-Q2`** & **`FVH-Q7 = b`** 与附录 C **`RC5`**：

### 2.1 专用正常返回锚点与触发前提（闭环 `FM2` #1–#3）

1. **单向健全数学语义**：
   - 循环经 Havoc 剪切后为原程序的过近似：当全部 `VirGoal` 均已证毕（`unsat`）后，增量可达性查询返回 `unsat` 100% 健全地证明原程序在该点必然不可达（真空洞）；返回 `sat` 仅表示剪切模型有解。严守“只会漏报空洞，绝不误报不可达”。
2. **专用函数正常返回锚点（`vir.ts` + `loop_cut.ts`）**：
   - 在 `VirCfgTerm` 的 `halt` 节点上增加显式标记（如 `isFnNormalReturn?: boolean`），**仅对“原函数顶层正常返回（`return` 或隐式函数尾退出）”对应的 `halt` 置 `true`**；
   - 严格排除循环 `latchBlock` 的 `halt`、循环外 `break`/`continue` 的 `halt` 以及有界内联 `inline_scope` 内部转 `goto` 的返回点（避免将内联体返回或循环收尾误当正常返回路径，或漏标正常返回导致误报）。
3. **触发范围过滤**：
   - **函数级两步空洞查询**：仅当被验函数的**全部 `VirGoal` 均已证毕**（无 `falsified` / `unknown` / `timeout`）且该函数**至少包含 1 条 `fn_ensures` 或 `pub fn` 出口 `struct_invariant` 目标**时执行；
   - **循环体空洞查询**：仅当被验函数全部 `VirGoal` 均已证毕，且存在**显式书写了用户 `invariant` 且循环界非编译期常量**的循环时执行（不含用户 `invariant` 或常量界循环不发 `FV_VACUOUS_LOOP_BODY` 噪音）。

### 2.2 Z3 增量栈两步查询协议、`RC5` 发散豁免与 TCB 归因（闭环 `FM2` #3–#5 & `RC5`）

在同一个尚未关闭的 `Z3IncrementalSession` 上复用前导声明与路径编码，以 `(push 1)` / `(pop 1)` 执行增量查询（带超时/rlimit 看门狗保护）：

1. **查询 ①（入口 `requires` 互斥检测 → `FV_VACUOUS_REQUIRES`）**：
   - 断言函数入口处全部 `requires` 与入参类型/入口 `struct invariant` 假设的合取可满足；
   - 若 Z3 返回 `unsat`，发射报告层警告 **`FV_VACUOUS_REQUIRES`**（例如 `p13_f4_contradictory_requires.jn`），此时跳过查询 ② 与循环体查询（根因已是入口永假）。
2. **查询 ②（无正常返回路径检测 → `FV_VACUOUS_NO_RETURN`）**：
   - 仅当查询 ① 返回 `sat` 且**函数返回类型非 `never`** 时执行；
   - 断言全部 `isFnNormalReturn === true` 锚点的可达谓词析取 `(or reach_ret_1 ... reach_ret_k)` 可满足（若 CFG 上 0 个正常返回锚点则直接视为 `unsat`）；
   - 若返回 `unsat`，发射报告层警告 **`FV_VACUOUS_NO_RETURN`**，并执行两项精确归因：
     - **`RC5` 发散豁免机械判据**：当函数以 **`"contracts"` 部分正确性档** 验证时，在剪切后 CFG 上机械检查“每个 `isFnNormalReturn` 锚点的全部前驱路径是否均必经某个剪切后 `loop_exit_cond` 与全部 `break` 边均不可达的循环”（如 `p14_f4_diverging_contracts.jn` 显式无退出服务循环）——若满足则标注为显式发散豁免（如 `exemptReason: "explicit_divergence_contracts"`），**不计入 `--deny-vacuous` 失败集**；否则归为非豁免异常无正常返回；
     - **TCB 依赖归因**：若该函数的 `tcb` 列表非空且不可达依赖了 `@trusted` 或 `unverified_ensures` 注入的 `assume`，在警告条目中显式附带关联的 TCB 归因信息。
3. **受控循环体空洞检测（`FV_VACUOUS_LOOP_BODY`）**：
   - 对每个满足“显式书写用户 `invariant` 且循环界非编译期常量”的循环，在入口可达的前提下断言 `reach_loop_body`（即循环入口可达 ∧ `I ∧ cond`）可满足；
   - 若返回 `unsat`，发射提示性报告层警告 **`FV_VACUOUS_LOOP_BODY`**（精准捕获 `invariant` 意外蕴含 `!cond` 的写错情形）；对 `requires s.len() == 0` 等合法零迭代规约仅作提示，**绝不纳入 `--deny-vacuous` 阻断集**。
4. **未决态如实上浮（闭环 `FM2` #5）**：
   - 任一空洞查询返回 `unknown` 或超时时，在函数报告中如实记录 **`vacuityStatus: "inconclusive"`**（绝不静默标为非空洞或通过）。

### 2.3 报告层数据结构与 `--deny-vacuous` CLI 语义（闭环 `FVH-Q7 = b`）

1. **报告层 Schema（`compiler/src/fv/types.ts`）**：
   - 新增报告层警告码类型 `FvWarningCode = "FV_VACUOUS_REQUIRES" | "FV_VACUOUS_NO_RETURN" | "FV_VACUOUS_LOOP_BODY"` 与结构化警告项（含 `code`、`span`、`message`、可选 `exemptReason` 与 `tcbAttribution`）；
   - 在 `FunctionVerifyReport`（及汇总 `VerificationReport`）中向后兼容地扩展 `warnings` 与 `vacuityStatus`（`"checked" | "vacuous" | "inconclusive" | "skipped"`）及统计汇总（确保既有 `--json` 消费字段 100% 向后兼容）。
2. **CLI 标志 `--deny-vacuous`（`compiler/src/fv/index.ts`）**：
   - 在 `VerifyOptions` 与 `parseVerifyArgs` 中新增 `--deny-vacuous` 布尔开关，并在文本/JSON 输出中清晰打印空洞警告、豁免原因与 TCB 归因；
   - **退出码契约**：
     - 未传 `--deny-vacuous`（默认）：产生空洞警告仍保持原退出码 **`0`**（全目标证毕时）；
     - 传入 `--deny-vacuous`：当且仅当任一函数存在 **`FV_VACUOUS_REQUIRES`** 或 **非豁免 `FV_VACUOUS_NO_RETURN`** 时退出码返回 **`1`**；仅存在 `FV_VACUOUS_LOOP_BODY` 或 `RC5` 豁免的 `"contracts"` 显式发散循环时退出码仍为 **`0`**；
     - *(注：与 `FVH-Q2` 对齐，为未来 `std` 验证门禁默认开启 `--deny-vacuous` 提供即插即用开关，本单不触碰 `tools/std_test/`。)*

---

## 3. 第 0 步触点扫描与设计卡要求（强制）

本单启用 `step0_required: true`，第 0 步须写入 `docs/log/tasks/T-20261215-fvm-5-vacuity-check-deny-vacuous.md` 并回答以下具体问题：
1. **`loop_cut.ts` 全部 `halt` 产生点盘点与正常返回标记方案**：逐行核查 `loop_cut.ts` 现有 6 处 `halt`（L491/L745/L754/L767/L785/L883）及有界内联 `inline_scope` 返回转换路径，精确界定哪些 `halt` 标 `isFnNormalReturn: true`、哪些严禁标记，并确认完全不需触碰 `vir_lower.ts` 与 `call_graph.ts`；
2. **`vcgen.ts` / `smt_emit.ts` / `solver_proc.ts` 增量查询接线方案**：说明如何复用当前函数的 `Z3IncrementalSession` 在最后一个 `VirGoal` 证毕后继续 `(push 1)` / `(pop 1)` 执行查询 ①、查询 ② 与循环体可达性查询（含 `Int` 与 `BitVec` 双档及看门狗超时恢复 `vacuityStatus = "inconclusive"`），并核实额外耗时；
3. **`RC5` 发散豁免机械判据与循环界“非常量”判定精确算法**：给出 CFG 前驱图判定“全部正常返回前驱必经 `loop_exit_cond` 与全部 `break` 边均不可达的循环”的精确图算法（包括嵌套循环、带正常返回早退分支但不可达等边界），以及判定循环界是否编译期常量的精确规则（避免对 `for i in 0..0` 常量空区间或无用户 `invariant` 循环误报）；
4. **对现有 `E51`（24/24）与 `E52`（69/69）存量用例的零误报核查**：检查现有 `compiler/tests/fv/z3_soundness_tests.ts` 69 组用例在默认开启空洞检测后是否出现意外空洞警告或超时，确认默认退出码与 JSON Schema 100% 向后兼容。

---

## 4. 验收标准与门禁要求

1. **定向回归与守卫（本单仅改 `compiler/src/fv/**`、`compiler/tests/fv/**` 与设计文档注记，按批次 `regress_only` 定向验证；若误改其外影响路径自动失败关闭回退全量）**：
   - `node compiler/tools/regress.ts --only E8,E19,E37,E38,E43,E51,E52` 全绿（其中 `E51` 与 `E52` 在装有 Z3 的执行机上必须全部实跑通过、无 `SKIPPED`）；
   - `node compiler/tools/regress.ts --catalog` 一致；
   - `node compiler/tools/docs_audit.ts` 退出码 `0`。
2. **`E51` / `E52` 完整正反例矩阵与撤回变异自证**：
   - **纯 Node 单元与 SMT 快照（`E51`）**：覆盖 `--deny-vacuous` 参数解析、`isFnNormalReturn` 锚点精确区分（正常返回 vs `latchBlock` vs `break`/`continue` vs 有界内联 `goto`）、`RC5` 发散 CFG 图判定正反例、报告层 JSON Schema 向后兼容；
   - **真实 Z3 健全性套件（`E52`，含 `Int` 与 `BitVec` 双档及 64/32 位关键对照）**：
     1. **`FV_VACUOUS_REQUIRES`**：`p13_f4_contradictory_requires`（永假 `requires x > 0 && x < 0`）默认退出码 `0` 且报 `FV_VACUOUS_REQUIRES`、`--deny-vacuous` 退出码 `1`；
     2. **`FV_VACUOUS_NO_RETURN`（非豁免）**：依赖矛盾前提/`@trusted` 永假假设/或必然不可达分支导致无法正常返回的函数，默认报 `FV_VACUOUS_NO_RETURN`（含 TCB 归因）、`--deny-vacuous` 退出码 `1`；
     3. **`RC5` 发散豁免**：`p14_f4_diverging_contracts`（`"contracts"` 档显式无退出服务循环）识别为显式发散豁免，`--deny-vacuous` 退出码仍为 **`0`**；返回类型 `-> never` 函数豁免查询 ②；
     4. **`FV_VACUOUS_LOOP_BODY`**：显式用户 `invariant` 意外蕴含 `!cond` 的非常量界循环报 `FV_VACUOUS_LOOP_BODY`，且 `--deny-vacuous` 退出码仍为 **`0`**；无用户 `invariant` 的循环不报；
     5. **合法正常函数与 `std.slice.ops` 副本零误报**：合法有返回路径函数（含 `binary_search`、`std.slice.ops` 6 函数、`BitVec` 函数与有界内联函数）`warnings` 为空且 `vacuityStatus === "checked"`，在 `--deny-vacuous` 下全部退出码 `0`；
     6. **未证毕跳过与 `inconclusive` 态**：含失败目标的函数跳过空洞查询（`vacuityStatus === "skipped"`）；模拟/低预算触发 `unknown`/`timeout` 时精确产出 `vacuityStatus === "inconclusive"`；
   - **撤回变异自证**：至少执行 5 刀撤回变异（① 撤回 `isFnNormalReturn` 过滤将 `latchBlock` `halt` 混入正常返回锚点、② 撤回查询 ① `FV_VACUOUS_REQUIRES` 发射、③ 撤回查询 ② `FV_VACUOUS_NO_RETURN` 或 `RC5` 豁免判定、④ 撤回 `FV_VACUOUS_LOOP_BODY` 发射、⑤ 撤回 `--deny-vacuous` 退出码 `1` 门控），均须被 `E51`/`E52` 立刻击杀；
   - 本批独立 fuzz 种子区间见 `docs/orchestrator/batches/B-20261215-fvm-5/fuzz_seeds.json`：`[1055767000, 1055768000]`。
3. **文档闭环**：
   - 任务日志 `docs/log/tasks/T-20261215-fvm-5-vacuity-check-deny-vacuous.md` 逐项标明“根本解决 / 临时补丁”，如实记录 `E51`/`E52` 实测数字与空洞检测额外耗时实测；
   - 在 `docs/design/tools/fv_hardening_and_contract_audit_design.md` §3 `FVM-5` 行标注自检通过、待独立验收（严禁改写附录 A～D）；
   - 完成后在本文末追加“## 完成情况汇总”（实施方只写到“🔎 自检通过，待独立验收”）。

---

## 人工决策记录（Q1：完成 FVM-5 第 0 步全仓触点扫描与设计卡落盘（0aa24b96c），但实测发现现行 fv/adt.ts 尚不支持）

- **选择：** A（(推荐) 允许本单增量改动 compiler/src/fv/adt.ts（约 25 行），端到端支持顶层 -> never 返回类型并在 E52 跑真实 .jn 用例）；动作：resume（→ STEP0_IMPL）
- **说明：** 按推荐
- **拍板人与时间：** human，2026-12-15 18:20:55 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261215-fvm-5/decisions/T-20261215-fvm-5-vacuity-check-deny-vacuous_Q1.md`

## 第 0 步核对补充（claude-acceptance，2026-12-15）

以下为第 0 步核对的工程/验证补充，实施时一并落实（不再折返重写第 0 步）；若其中任一条与现行规范明文或基线行为冲突（疑似新增未裁定语义规则），不得照改，须立即停下报 NEED_HUMAN 请用户裁定：

- 【确认项 1 答复：采纳 "vacuous"】同意在 VerificationStatus 里增加 "vacuous"，只在传了 --deny-vacuous、存在阻断项（FV_VACUOUS_REQUIRES 或非豁免 FV_VACUOUS_NO_RETURN）且没有 falsified / unsupported / inconclusive 时输出 status="vacuous"、exitCode=1。优先级固定为 falsified(1) > unsupported(1) > inconclusive(2) > vacuous(1) > verified(0)。不传开关时绝不出现该值。不论顶层 status 取什么，函数级与顶层 warnings 都要照常输出；vacuityStatus="inconclusive" 不进阻断集。E51 要锁住这张优先级表。
- 【确认项 2 答复与触发口径裁定】按 v2.1 组件 1D#2 与 FVH-Q2 拍板行（交接单自带“以上位正文为准”条款），整个空洞检测（查询①、查询②、循环体查询）只在函数满足两点时运行：全部 VirGoal 证毕；函数含后置或出口不变式（取设计卡的并集：fn.ensures 非空、含 fn_ensures 目标、含 pub fn 出口 struct_invariant 目标三者任一，排除 panic_free）。因此“无后置目标、只跑循环体查询”的路径不存在，循环体查询前一定已经跑过查询①：查询① 为 unsat 或未决时跳过循环体查询（设计卡已有此逻辑），所以不需要另加入口守卫。E52 的 FV_VACUOUS_LOOP_BODY 正例改用带 ensures 的函数，另补一条“无 ensures 的 contracts 函数含 invariant⇒!cond 循环 → 不报、vacuityStatus=skipped”的反例。
- 【零目标路径不得新增 Z3 硬依赖】现行 index.ts 的 smt.goals.length===0 分支不调用 ensureZ3。触发条件含 fn.ensures 后，零目标函数（如不带 invariant 的 -> never 函数）也要开会话。规定：只在需要跑空洞查询时才探测 Z3；Z3 不可用时该函数记 vacuityStatus="inconclusive"，不能把整份报告改成 solver_error/exit 2，也不能改变既有零目标函数的默认 status 与退出码。E51 在无 Z3 环境下必须保持全绿；补一条单元用例锁住这一点。
- 【RC5 守卫需留痕】“循环体起始可达为 sat”是对 1D#3 机械判据的细化（排除循环本身不可达被当成发散）。在任务日志“需留意事项（告知）”写明这是解释性细化、依据是 1D#3 的“显式发散归因”、它影响 --deny-vacuous 的哪类情形；对应 E52 用例（循环前 @trusted assume(false) 加正常循环 → 非豁免并带 TCB 归因）要在用例注释里标明依据。同时把“调用 contracts 档已证毕的 ensures false 被调方、调用方自身没有循环 → 非豁免”作为符合 RC5 字面的已知行为写进日志，并加 1 条 E52 用例锁定当前行为。
- 【TCB 归因措辞】设计卡把函数内全部 unverified_ensures / trusted_stmt 条目都挂到 tcbAttribution，没有做依赖判定。规范要求的是“不可达依赖了 TCB assume 时归因”。二选一：(a) 实现机械依赖判据，例如对每个 TCB 注入的 assume，检查其前一个可达变量为 sat、后一个为 unsat，只挂这类条目；(b) 保留现方案，但把字段和文本输出明确标成“候选 TCB 条目（未做依赖判定）”，不能写成“由 TCB 导致”。所选方案写进任务日志。
- 【validateNeverReturnOnly 覆盖面】lowerTypeToVir 接受 never 后，vir_call.ts:406/419、vir_ctx.ts:512/518/585、vir_pat.ts:403、vir_lower.ts:1896/2227/2599 等所有调用点都可能产出 never 类型，必须靠事后扫描兜底。扫描至少覆盖：fn.params 与 roots 元素类型；decl / assign / havoc 的 ty；cast 目标类型；uf_call 的 ty 与 argTys（smt_emit.ts:612 会对 UF 返回类型调 sortOfType）；inline_scope.retTy；for_range.itemTy；-> never 函数里带值的 return（vir_lower.ts:2832–2835 在尾表达式非空时会发射 return typedTail）。E52 补探针：-> never 函数体以表达式结尾；局部 val/var 标注 never（若 jenny check 接受）。所有情形都要报干净的 FV_UNSUPPORTED_CONSTRUCT，不能出现内部断言崩溃。
- 【入口前缀切分防线】cutLoopsToCfg 切完前缀后，要断言当前块仍是 cfg.entry、切分过程没有新建块；不满足时失败关闭，该函数记 vacuityStatus="inconclusive"，不能退化成 entryAfterRequiresOpCount=0 后去跑查询①（否则会把矛盾 requires 漏报或错归为 NO_RETURN）。E51 锁定以下前缀组合：切片形参描述符、mut 快照、pub fn 入口不变式 assume、带 spec_wf 与 localAssumes 的 requires；另加反例“函数体首句 @trusted 调用的 assume 不被吞入前缀”。
- 【跨文件耦合加锁】vacuity.ts 用标签前缀“pub fn 出口”识别出口 struct_invariant 目标，对应 vir_lower.ts:2314/2327 的文本，本单不能改该文件。在 E51 加一条锁：真实降级产物里出口不变式目标的标签以该前缀开头，避免以后改标签时静默漏触发。
- 【实测回填】查询①、查询②、RC5 附加查询、循环体查询的额外耗时，按 Int 与 BitVec 两档在 G4 实测后写进任务日志；没测到的继续写“目标值（待实测）”。E43 扫描文件数会因新增 vacuity.ts 变化（基线 158），按实测写，不要沿用基线数字。

---

## 完成情况汇总

- **当前状态**：🔎 自检通过，待独立验收
- **实施方**：`agy-code`（2026-12-15）
- **实现提交**：`1c7edde12`（另附后续 `docs(tasks)` 文档闭环提交）；严格不触碰 `compiler/src/fv/vir_lower.ts`、`compiler/src/fv/call_graph.ts` 及任何 `fv/` 外编译器源码/规范卷，与并行批 `B-20261215-s3-spin-4` 物理 0 文件重叠。
- **核心交付**：
  1. 在 `compiler/src/fv/{vir,loop_cut,vcgen,solver_proc}.ts` 落地专用顶层正常返回锚点 `isFnNormalReturn`（严排 `latchBlock` / 循环外 `break`/`continue` / `topoSortBlocks` 兜底与 `inline_scope` 内部 `goto`）、4 段入口前缀切分防线、`VirLoopMeta` 编译期常量界判定、基本块起始可达表、`unverified_ensures` 转移表与同会话 `Z3IncrementalSession#querySat`；
  2. 新增独立无状态叶子模块 `compiler/src/fv/vacuity.ts`（318 行），实现组件 1D 两步增量空洞检测（`FV_VACUOUS_REQUIRES` / `FV_VACUOUS_NO_RETURN` / `FV_VACUOUS_LOOP_BODY`）、`RC5` CFG 割集发散豁免判据（含活跃发散守卫 `reach(bodyBlock)=sat`）、选项 (a) TCB 机械依赖归因（`before=sat && after=unsat`）、顶层状态优先级表与未决态 `inconclusive` 如实上浮；
  3. 按用户决策 `Q1`（选 A）增量更新 `compiler/src/fv/adt.ts`、`smt_emit.ts` 与 `index.ts#validateNeverReturnOnly`（`FC-10`），端到端支持顶层 `-> never` 返回类型豁免查询 ② 并对非顶层返回位严格失败关闭；
  4. 在 `compiler/src/fv/{types,index}.ts` 向后兼容扩展报告层 Schema（零 `R15` 改动，`FVH-Q7 = b`）、`--deny-vacuous` CLI 开关与退出码契约（含零目标无 Z3 仅记 `inconclusive` 防线）。
- **提交态实测结果（`node tools/orchestrator.ts verify` 锚定 `1c7edde12`，耗时 237.6s）**：
  - `preflight`：通过（`impact_scan` 0 差异、`patch_census` 7 项指标全 `+0`）；
  - `regress --only E8,E19,E37,E38,E43,E51,E52`：**7 / 7 全绿**（`E8` 39/39、`E19` `tsc` 0 错、`E37` 9/9、`E38` 5/5、`E43` 159 文件 0 违规 47/47、`E51` **30/30**、`E52` **75/75** 无 `SKIPPED`）；
  - `regress --catalog`：314/314 一致；`docs_audit.ts`：退出码 `0`；
  - 同会话空洞检测额外耗时实测：`Int` / `BitVec` 双档均为 **0–3 ms/函数**；
  - 导出副本 5 刀撤回变异（`M1`–`M5`）：**5 / 5 全部击杀**。
- **详细记录与交接说明**：见任务日志 [`docs/log/tasks/T-20261215-fvm-5-vacuity-check-deny-vacuous.md`](../log/tasks/T-20261215-fvm-5-vacuity-check-deny-vacuous.md)（含全部 10 项 `FC` 代码落点、`RC5` 细化留痕、TCB 选项 (a) 说明与逐项耗时实测表）。

---

## 验收结论

- **结论：** 已验收
- **验收方**：`claude-acceptance`（2026-12-15）
- **验收对象**：`210b73f0`（实现 `1c7edde12`）
- **报告**：[`2026-12-15_fvm_5_vacuity_check_deny_vacuous_acceptance.md`](../tests/2026-12-15_fvm_5_vacuity_check_deny_vacuous_acceptance.md)
- **留出探针**：[`2026-12-15_fvm_5_vacuity_check_deny_vacuous_probes/`](../tests/2026-12-15_fvm_5_vacuity_check_deny_vacuous_probes/README.md)
- **门禁（主控实测）**：`regress --only E8,E19,E37,E38,E43,E51,E52` 7/7（`E51` 30/30，`E52` 75/75）；`--catalog` 一致；`patch_census` 全 `+0`；`impact_scan` 没有预测外变化；fuzz 种子 `1055767000` 健全性缺陷 0/0。
- **撤回变异**：验收线另做 5 刀（前缀吞首句 `assume`、RC5 活跃发散守卫、TCB 归因不查 `after=unsat`、常量界把 `var` 当常量、`never` 函数体扫描），全部被 `E52` 击杀。
- **修法性质**：全部是根本修法，没有临时措施。
- **新登记台账**：[`D481`](../ledger/compiler.md#d481)（`jenny verify` 跨模块调用失败关闭为 `unsupported`；能力缺口，基线既有，与本单无关）。
- **需留意事项**：RC5 按字面判定，死早退分支不豁免；`FV_VACUOUS_LOOP_BODY` 对死分支里的循环也会提示；RC5 子查询未决时按非豁免报警。详见报告“需留意事项（告知）”。
