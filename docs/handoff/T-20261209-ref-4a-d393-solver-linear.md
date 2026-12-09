# T-20261209-ref-4a-d393-solver-linear：`Ref-4a` 消除 `solver.ts` 左深二元链 $O(N^3)$ 性能退化并补齐 `E38` 守卫（关闭 `D393`）

- **来自 / 交给：** agy-design → agy-code（实施，含第 0 步设计卡）→ claude-acceptance（第 0 步核对 & 独立验收）
- **分支和起点：** `origin/develop`（批次 `B-20261209-ref-wave0` 第 5 单，紧接 `T-20261209-ref-1d-d412-d419-const-eval` 合入后开跑）
- **工作位置：** 编排器独立 worktree（`orch/T-20261209-ref-4a-d393-solver-linear`）
- **必读：**
  - [`docs/plan/2026-12-09_compiler_refactoring_and_v0_3_mine_clearing_plan.md`](../plan/2026-12-09_compiler_refactoring_and_v0_3_mine_clearing_plan.md) §4.5（`Ref-4a` 规格）与附录 A.2-2（明确不含 `D420`）
  - [`docs/ledger/compiler.md`](../ledger/compiler.md) 条目 [`D393`](../ledger/compiler.md#d393)
  - 既有复现件与报告：[`docs/tests/2026-12-06_slice_c_4_explicit_stack_perf_acceptance.md`](../tests/2026-12-06_slice_c_4_explicit_stack_perf_acceptance.md) 与 `docs/tests/2026-12-06_slice_c_4_explicit_stack_perf_acceptance_probes/`（`decl_only.ts`、`d02`/`d03`/`d17`）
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
