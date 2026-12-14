# T-20261209-ref-4a-d393-solver-linear：`Ref-4a` 消除 `solver.ts` 左深二元链 $O(N^3)$ 性能退化并补齐 `E38` 守卫（关闭 `D393`）

- **来自 / 交给：** agy-design → agy-code（实施，含第 0 步设计卡）→ claude-acceptance（第 0 步核对 & 独立验收）
- **分支和起点：** `origin/develop`（批次 `B-20261209-ref-wave0` 第 5 单，紧接 `T-20261209-ref-1d-d412-d419-const-eval` 合入后开跑）
- **工作位置：** 编排器独立 worktree（`orch/T-20261209-ref-4a-d393-solver-linear`）
- **必读：**
  - [`docs/plan/archive/2026-12-09_compiler_refactoring_and_v0_3_mine_clearing_plan.md`](../plan/archive/2026-12-09_compiler_refactoring_and_v0_3_mine_clearing_plan.md) §4.5（`Ref-4a` 规格）与附录 A.2-2（明确不含 `D420`）
  - [`docs/ledger/compiler.md`](../ledger/compiler.md) 条目 [`D393`](../ledger/compiler.md#d393)
  - 既有复现件与报告：[`docs/tests/2026-12-06_slice_c_4_explicit_stack_perf_acceptance.md`](../tests/2026-12-06_slice_c_4_explicit_stack_perf_acceptance.md) 与 `docs/design/archive/v0.2-acceptance-probes/2026-12-06_slice_c_4_explicit_stack_perf_acceptance_probes/`（`decl_only.ts`、`d02`/`d03`/`d17`）
  - 源码触点：[`compiler/src/verify/decl_check/solver.ts`](../../compiler/src/verify/decl_check/solver.ts)（`solveBinaryOperandsInfer` `:3034`、`collectExprInfer` `:2776`、`collectIter` `:2223`）、[`compiler/src/verify/decl_check/check.ts`](../../compiler/src/verify/decl_check/check.ts)（`checkBinaryExprRules` / `resolveBinaryOperands`）、[`compiler/src/verify/decl_check/synth.ts`](../../compiler/src/verify/decl_check/synth.ts)（`synthMemo` 对 `null`/`OPAQUE` 缓存策略）、[`compiler/tools/check_perf_guard.ts`](../../compiler/tools/check_perf_guard.ts)（`E38`）
  - [`docs/rules/implementation_sop.md`](../rules/implementation_sop.md)、[`docs/rules/acceptance_sop.md`](../rules/acceptance_sop.md)（含 §3 性能压测探针规范：禁止入库静态巨型 `.jn`）
- **结构设计卡：** **必需（`step0_required: true`）**——第 0 步先在 `docs/log/tasks/T-20261209-ref-4a-d393-solver-linear.md` 落盘设计卡，证明线性化重构后与现行 `solver.ts` 在所有合法/非法二元链（含溢出、浮点混整数、字段错型、控制流壳嵌套、隐式转换 `e.coerce`）上的诊断码、位置与 `e.ty` 100% 等价，明确复杂度上界（$O(N)$）、`E38` 新增探针形态与阈值、FC 防线与 `impact-predict`（全 0 诊断变化），经 `claude-acceptance` 核对通过后再编码。
- **落地的提案：** 无。

---

## 要做什么

**本单为纯算法复杂度优化，严禁改变任何诊断码、诊断位置或类型推导结论（`impact_scan` 四类差异必须全为 `0`）**：

1. **根治 [`D393`](../ledger/compiler.md#d393) 左深二元链 $O(N^3)$ 重复收集与重复探测**：
   - 解决 `checkBinaryExprRules` → `resolveBinaryOperands` → `solveBinaryOperandsInfer` 逐层新开求解会话、每层把整棵左子树重新收集一遍（$O(L)$）且 `synthLeaf` 对推不出（`null`/`OPAQUE`）或已报错节点不入 `synthMemo` 导致再次沿左脊重算（再乘 $O(L)$）的根因；
   - 按 `Slice C` 设计卡原意，改为整条二元表达树/语句复用单一求解会话或让逐层求解确定性复用下层已定型/已记忆化结论（含失败哨兵的显式记忆化，严格遵守 `probeGuard` 与 `E36` 单次提交不变量）；
   - 实测验证三类基准探针在优化前后的墙钟耗时对比（同机复测 `d02`、`d03`、`d17` 以及纯字面量正常链 `N = 50 / 100 / 200 / 300 / 900`），确认纯字面量深链与带错深链均恢复近线性 $O(N)$ 耗时且无爆栈。
2. **在 `E38`（`compiler/tools/check_perf_guard.ts`）新增两条常驻性能回归锁**：
   - 按 [`D393`](../ledger/compiler.md#d393) 关闭条件，在 `check_perf_guard.ts` 内**代码动态生成**（不静态入库大型 `.jn` 文件，严守验收 SOP §3）两条深链探针并纳入 `E38` 常驻守卫：
     1. 纯字面量深链（如 `N = 300` 带末位越界/溢出或合法 `u8`/`i64` 加法链）；
     2. 带错深链（如 `N = 300` 字段/类型错误加法链）；
   - 设定清晰保守阈值，同时验证阈值具备真正阻断力（撤回修复时 `E38` 必超时/超阈值变红）。
3. **台账同步**：在 [`docs/ledger/compiler.md`](../ledger/compiler.md) 为 `D393` 状态轨迹追加 `→ **已修，待独立验收**`。

---

## 不做什么

- **不触碰 [`D420`](../ledger/compiler.md#d420) / [`D302`](../ledger/compiler.md#d302)**（多态递归结构体/实例化上限属新增拒绝的语言规则变更，须另走提案，已按评审附录 A.2-2 明确排除出本单）；
- 不修改任何现有诊断码、诊断消息或语料期望值。

---

## 完成标准

1. 第 0 步设计卡落盘于 `docs/log/tasks/T-20261209-ref-4a-d393-solver-linear.md` 并通过 `STEP0_REVIEW`；
2. 实测对比 `d02` / `d03` / `d17`（`N = 300` 与 `N = 900`）与纯字面量合法链的耗时由超线性（数秒～数百秒）降至近线性亚秒/秒级，且输出诊断码、行号、`e.ty` 与基线 100% 一致；
3. `cd compiler && node tools/check_perf_guard.ts`（`E38`）全部探针（含新增 2 条深链锁）通过；
4. `node tools/orchestrator.ts verify` 全量 **`E1`–`E50`（50 / 50）** + `preflight` + `docs_audit` 通过，**`impact_scan` 四类差异全为 `0`**（本单纯性能优化，出现任何预测外诊断变化须停单排查）；
5. 新种子 `fuzz`：从 `docs/orchestrator/batches/B-20261209-ref-wave0/fuzz_seeds.json` 分配 1 个未用号实跑 `fuzz.ts --n 3000`，健全性缺陷 `0 / 0`、审计缺陷 `0`；
6. 撤回变异自证（`/tmp` 副本，至少 2 刀）：① 撤回左深链复用/记忆化优化 → `E38` 新增 2 条深链守卫超阈值变红；② 撤回 `E36` 重复提交保护或边界校验 → 对应单测/门禁变红；
7. 补全任务日志并在本文末尾补写 `## 完成情况汇总`（只写到“自检通过，待独立验收”）。

## 第 0 步核对补充（claude-acceptance，2026-12-09）

以下为第 0 步核对的工程/验证补充，实施时一并落实（不再折返重写第 0 步）；若其中任一条与现行规范明文或基线行为冲突（疑似新增未裁定语义规则），不得照改，须立即停下报 NEED_HUMAN 请用户裁定：

- 【答复请验收线确认项 1：E38 新探针规格】同意给 Probe 增加 expectCodes，并同步改 regression_catalog.md 的 E38 行（3 探针→5 探针、报错探针的判定口径、阈值标定数据）。交接单的“如 N = 300”只是举例，lit_u8_ovf450 取 N=450 可以接受，但要在任务日志写明理由，并实测“有缓存 / 无缓存冷启”两种口径下的 CPU 值。补充一点：报错探针按精确诊断多重集判定，不能只看期望码有没有出现——lit_u8_ovf450 只能有 E0313×1，err_field300 只能有 E0345×300（条数以基线 develop 实测为准），出现其他码或条数不符一律判红。原有 3 条探针仍要求零诊断，语义不变。
- 【答复请验收线确认项 2：allowSummary 边界】划分认可：只有 solveInferExpr / solveBinaryOperandsInfer / solveRangeEndpointsInfer 开启；solveArrayLitInfer、solveShellValueJoin、collectProbeInfers 和直接调用 collectIter 的单测保持 false。collectProbeInfers 返回的 ProbeInferPack 会把 SolveSession 带出 withProbe，必须保持 false。补一道失败关闭断言：allowSummary=true 时，会话必须是在同一个 withProbe 入口里创建、也在里面丢弃（会话或它的 InferTy 一旦外泄就抛内部错误）。以后新增的会话入口默认是 false。
- 【P2 证据补强】设计卡说“synthRaw 只在 NewExpr 读子节点 .ty”，依据只是对 synth.ts 一个文件 grep。要把检索扩到 synthRaw 的全部传递调用点：call_sig.ts 的 sigOf/instantiateSig、memberTyOf、opCallOf、unaryOp、derefOf、resolveExprType，以及 sigOf↔synth 互递归经过的 memCallKind 等。确认这些路径不会读子节点已落盘的 .ty/.inst/.coerce/.ext，把检索命令和逐条结论写进日志。另找到的读点要么把对应节点种类排除出 null/OPAQUE 记忆化，要么补同等的失效护栏（参照 FC-R4A-5）。
- 【e.ty 等价的实测口径】impact_scan 只比诊断，管不到交接单要求的 e.ty/e.coerce/e.inst 100% 一致。实施方需加跑现成的离线逐节点对拍工具：cd compiler && node tools/solver_diff.ts --base develop --sets spec_corpus,k0,library,benchmarks,matrix,grid --fuzz-seed 847416013，要求白名单外差异为 0；再对 docs/design/archive/v0.2-acceptance-probes/2026-12-06_slice_c_4_explicit_stack_perf_acceptance_probes/ 的 m01～m13、d02/d03/d17 和设计卡 §5 五维深链探针（放 /tmp，不入库）做同口径的前后对拍。数字按实测写进日志。
- 【DeclCheckCtx 叶字段计数更正】现行 in 13 + ledger 4 + state 7 + cache 2 = 26 个叶字段。设计卡新增 state.extentMemo，另在 dc.cache 加 errSpanIdx、diagSpanBuckets，合计 26→29（不是卡里写的 27），仍在上限 32 以内。请在日志里更正；也可以把两个诊断索引并进一个 cache 子字段，少占叶字段。patch_census 的 S/F/T/R/W/K/G 以实测为准。
- 【E47 单测口径】solver_tests.ts 里 N=900 的深链用例只断言诊断等价、没有 RangeError、没有重复提交，不要写死墙钟或 CPU 阈值，性能锁统一交给 E38，免得单测抖动。若 E47 的用例数或覆盖面描述有变，同步改 regression_catalog.md 的 E47 行。
- 【撤回变异补刀】在已规划的 M1、M2 之外，再给 FC-R4A-5 补一条有针对性的用例：NewExpr 操作数由未定转为具体后，清掉 synthMemo / extentMemo 的失效护栏，例如在二元链或调用实参里嵌 new heap X {…} 再访问其字段。在 /tmp 副本里撤回这道护栏时，该用例或 E16 / E36 必须变红，结果写进撤回变异表。

---

## 完成情况汇总

- **当前状态**：🔎 自检通过，待独立验收
- **提交**：实现与门禁提交 `96a5a6e3`（工作分支 `orch/T-20261209-ref-4a-d393-solver-linear`，对照基准 `develop`），详表见任务日志 [`docs/log/tasks/T-20261209-ref-4a-d393-solver-linear.md`](../log/tasks/T-20261209-ref-4a-d393-solver-linear.md) §7–§8。
- **核心改动（全部为根本解决，零临时补丁）**：
  1. **P1–P6 彻底消除 `D393` 左深二元链 $O(N^3)$ 退化**：`solver.ts` `VarIdList` $O(1)$ 拼接树与 `firstNullLeaf`、`synth.ts` 非壳无诊断 `null`/`OPAQUE` 记忆化 + `withProbe` 会话级 `probeSpineMemo` + `check.ts` `FC-R4A-5` `NewExpr` 失效护栏、`extentMemo.binInfer` 精确 `BinInferSummary` 自底向上压缩 + 4 处 `FC-R4A-1` 逃逸断言、`literals.ts` 9 位显式后序栈位掩码 `litFlagsOf`、`unprovable.ts` `probeRef` 二元链记忆化、`context.ts` 单字段 `diagIdx` $O(\log D)$/`O(1)` 诊断索引（`DeclCheckCtx` 叶字段 `28 <= 32`）。
  2. **同机 `decl_only.ts` 实测**：6 类深链（`lit_ok` / `d03_u8_ovf` / `d02_flt_i32` / `d17_fld_err` / `lit_shift` / `vec_err`）在 `N = 900` 下全部降至 **18–36ms**（基线 `N=300` 为 3.5–16.5s、C-4 `N=900` 为 191–951s），零爆栈且前后诊断 100% 一致。
  3. **`E38` 补齐 2 条常驻报错深链回归锁**：`check_perf_guard.ts` 动态生成 `lit_u8_ovf450`（`5.0s`，精确 `E0313_LITERAL_OUT_OF_RANGE×1`，优化前 `12.04s` FAIL → 优化后带缓存 `0.72s` / 无缓存冷启 `0.72s`）与 `err_field300`（`6.0s`，精确 `E0345_TYPE_MISMATCH×300`，优化前 `18.64s` FAIL → 优化后带缓存 `0.74s` / 无缓存冷启 `0.72s`），5 / 5 全通过；`E47` 扩至 51 / 51 通过。
  4. **配套同步**：已更新 [`docs/design/specs/tests/regression_catalog.md`](../design/specs/tests/regression_catalog.md)（`E38`、`E47`）、[`docs/ledger/compiler.md`](../ledger/compiler.md#d393)（`D393` 状态轨迹追加 `已修，待独立验收`）、[`docs/orchestrator/batches/B-20261209-ref-wave0/fuzz_seeds.json`](../orchestrator/batches/B-20261209-ref-wave0/fuzz_seeds.json)（登记 `847416013`，未改全局表）。
- **验证实测**：
  - `node tools/orchestrator.ts verify`（提交 `96a5a6e3`，330.9s）：**通过**——`regress` **50 / 50**、`regress --catalog` 一致、`impact_scan` 0 预测外差异、`patch_census` `S=98(+1) F=38 T=6 R=215 W=161 K=53 G=13`。
  - `solver_diff.ts`（基准 `develop`）：7 大集合（`spec_corpus`/`k0`/`library`/`benchmarks`/`matrix`/`grid`/`fuzz`，共 13113 单元、343373 Core 节点）白名单命中 0、预测外差异 **0**；自定义 26 探针（C-4 `m01`–`m13`、`d02`/`d03`/`d17` 与设计卡 §5 五维探针，4531 Core 节点）差异 **0**。
  - `fuzz.ts --n 3000 --seed 847416013 --show 0`：2030 变异体、168490 步，健全性缺陷 **`0 / 0`**、审计缺陷 **`0`**。
  - 撤回变异（`/tmp` 导出副本，3 刀）：M1（撤回 `BinInferSummary` + `probeSpineMemo` + `synthMemo` `null`/`OPAQUE`）→ `E38` 2/5 超阈值变红（`10.81s`/`19.13s`）；M2（撤回 `FC-R4A-1` 4 处断言）→ `E47` Test 48 变红；M3（撤回 `FC-R4A-5` 护栏）→ `E47` Test 50 变红。
- **未做 / 边界**：未碰 `D420` / `D302`，未改任何诊断码/文案/语料期望。


---

## 验收结论

- **结论：** 退回返工
- **验收方 / 日期**：claude-acceptance，2026-12-10；报告 [`docs/tests/2026-12-09_ref_4a_d393_solver_linear_acceptance.md`](../tests/2026-12-09_ref_4a_d393_solver_linear_acceptance.md)，留出探针 `docs/tests/2026-12-09_ref_4a_d393_solver_linear_acceptance_probes/`
- **已核实**：实现与 merge-base 基线逐节点等价（五维 + 对抗留出探针 9 个单元、连同 3222 条现有语料共 41223 个 Core 节点 0 差异）；`N = 900` 深链 34–152ms；修法 P1–P6 与 `E38` 守卫均判根本解决；主控事实块 `regress` 50 / 50、`impact_scan` 预测外 0、`fuzz` 847416014 健全性 0 / 0；组合撤回 M1 复现 `E38` 变红（10.77s / 19.05s），A5（`litFlagsOf` 合取改析取）、A8（撤回 `FC-R4A-5`）被 `E47` 抓到。
- **退回原因（漏测，验收 SOP §4 第 3 条）**：`probeRef` 记忆化（`FC-R4A-8`）两条分支撤回后 `regress` 全量 50 / 50 仍全绿——A7（左侧判定为空时不再下探右操作数）在验收探针 `H08` 上会多报 2 条 `E0348_TYPE_NOT_PROVABLE` 并改变 `e.ty`，A9（缓存命中时不还原 `lastGatedOwner`）影响跳过审计的归属切片。
- **返工清单**（只补测试，不改实现、不改语料期望）：
  1. 在 `E47`（`compiler/tests/sema/solver_tests.ts`）补一例锁 A7：取 `H08_probe_ref.jn` 的 `r6` / `r7`（`import nowhere`；`1 + 2 + nowhere.k`），断言无 `E0348_TYPE_NOT_PROVABLE` 且 `r6` 返回表达式 `e.ty` 为 `bool`；`/tmp` 副本把 `unprovable.ts` `bin_right` 帧的 `if (lastVerdict !== null)` 改恒真时必须变红。
  2. 在 `E47` 补一例锁 A9：同一语句对含延迟域宿主的二元链先后两次走 `probeRef`，中间夹另一归属切片的 `gated` 判定，断言第二次跳过审计记录的归属切片与基线一致；`/tmp` 副本删掉两处缓存命中还原 `lastGatedOwner` 时必须变红。若实测证明不可观测，在任务日志给出检索命令与证据，交验收线复核。
  3. 同步 `regression_catalog.md` `E47` 行，任务日志撤回变异表补 A7 / A9 实测，文末追加 `## 完成情况汇总（返工）`。
- **告知**：`E38` 只锁三层组合撤回，单支柱撤回（A1 / A2 / A3）`E38` 仍绿、`N = 900` 退化到约二次方（1.2s / 0.5s 级），满足 `D393` 关闭条件但属门禁覆盖面提醒；`binInfer` 的 `hintDep` 键区分（A6）撤回后无可观测差异，属防御性设计，不要求补锁。`D393` 台账本轮不追加“已验收”。

---

## 完成情况汇总（返工）

- **当前状态**：🔎 自检通过，待独立验收
- **提交**：返工测试与目录提交 `4b1f3fd8`（紧接实现提交 `96a5a6e3`，**未改动任何编译器实现或语料期望**），详表见任务日志 [`docs/log/tasks/T-20261209-ref-4a-d393-solver-linear.md`](../log/tasks/T-20261209-ref-4a-d393-solver-linear.md) §8.5 与 §9。
- **返工补锁内容**：
  1. **`E47` #52（锁 A7 / `FC-R4A-8` 右操作数分支）**：在 [`compiler/tests/sema/solver_tests.ts`](../../compiler/tests/sema/solver_tests.ts) 纳入 `import nowhere` + `H08_probe_ref.jn` 的 `r6` / `r7`，断言诊断不含 `E0348_TYPE_NOT_PROVABLE`，且 `r6` 返回表达式 `e.ty === bool`、`ext === "package"`。
  2. **`E47` #53（锁 A9 / `probeRef` 两处 `lastGatedOwner` 还原）**：两条端到端同语句用例（经 `develop` 基线双树比对 100% 一致）分别精确锁住 `unprovable.ts:64` 顶层 `hit` 命中（`((tl.v + tl.v) + tl.v) + (*rw + *rw)`）与 `unprovable.ts:80` 子树 `cached` 命中（`a[(tl.v + tl.v) + (*rw + *rw)]`）在被 `S4.1` 覆盖后均将跳过审计归属切片还原为 `[S3.4]`。
  3. **目录同步**：已更新 [`docs/design/specs/tests/regression_catalog.md`](../design/specs/tests/regression_catalog.md) `E47` 行（51 → 53 项）；[`docs/ledger/compiler.md`](../ledger/compiler.md#d393) `D393` 保持 `已修，待独立验收` 不变。
- **验证实测（提交 `4b1f3fd8`）**：
  - `npm run typecheck`：0 错误；`node tests/sema/solver_tests.ts`：**53 / 53 通过**。
  - `/tmp` 导出副本撤回变异：**A7**（`bin_right` `if (lastVerdict !== null)` → `if (true)`）→ Test 52 精准变红（多报 `E0348×2`）；**A9**（同时删 `unprovable.ts:64` 与 `:80`，以及分别单删 `:64`、单删 `:80`）→ Test 53 对应子例 3/3 精准变红（`[S3.4]` 污染为 `[S4.1]`）。
  - `node tools/orchestrator.ts verify`（270.9s）：**通过**——`regress` **50 / 50**、`regress --catalog` 一致、`impact_scan` 0 预测外差异、`patch_census` `S=98(+1) F=38 T=6 R=215 W=161 K=53 G=13`。


---

## 复核结论

- **结论：** 已验收
- **验收方 / 日期**：claude-acceptance，2026-12-10；报告 [`docs/tests/2026-12-09_ref_4a_d393_solver_linear_acceptance_rework.md`](../tests/2026-12-09_ref_4a_d393_solver_linear_acceptance_rework.md)
- **复核要点**：返工只补测试（编译器源码与 `library/` 零改动）；`E47` 53 / 53。验收线在 `/tmp` 副本逐刀撤回：`bin_right` 右操作数下探（A7）→ Test 52 红，多报 `E0348` ×2；单删 `unprovable.ts:64` 的还原 → Test 53 顶层命中子例红；单删 `:80` 的还原 → Test 53 子树命中子例红，共 3 / 3。新用例三段源码在 merge-base 基线与待验树上的诊断与跳过审计序列逐条相同。主控事实块：`regress` 50 / 50、`impact_scan` 预测外 0、`fuzz` 847416015 健全性 0 / 0。
- **修法性质**：P1–P6 与 `E38` 守卫均为根本解决（沿用首轮判定）。
- **台账**：`D393` 总览改“已验收”，状态轨迹追加“→ **已验收（根本，报告 2026-12-09_ref_4a_d393_solver_linear_acceptance_rework.md）**”。
- **告知**：`E38` 只锁三层组合撤回，单层撤回退化到约二次方不在门禁覆盖面内（满足 `D393` 关闭条件）。
