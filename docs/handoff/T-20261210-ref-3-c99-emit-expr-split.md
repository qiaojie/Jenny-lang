# T-20261210-ref-3-c99-emit-expr-split：`Ref-3` 拆薄 `backend/c99/emit_expr.ts` 为 4 模块并打破 C99 三角值循环

- **来自 / 交给：** agy-design → agy-code（实施，含第 0 步设计卡）→ claude-acceptance（第 0 步核对 & 独立验收）
- **分支和起点：** `origin/develop`（批次 `B-20261210-ref-c99-lower` 第 1 单，与并行批 `B-20261210-std-found-3-5` 零文件冲突并行开跑）
- **工作位置：** 编排器独立 worktree（`orch/T-20261210-ref-3-c99-emit-expr-split`）
- **必读：**
  - [`docs/plan/archive/2026-12-09_compiler_refactoring_and_v0_3_mine_clearing_plan.md`](../plan/archive/2026-12-09_compiler_refactoring_and_v0_3_mine_clearing_plan.md) §4.7（`Ref-3` 规格）与 §1.2（纯结构拆分 4 条铁律）
  - 同类刚验收范式参考：[`docs/log/tasks/T-20261210-ref-2-ownership-dag-and-cfg.md`](../log/tasks/T-20261210-ref-2-ownership-dag-and-cfg.md)
  - 全部代码触点：[`compiler/src/backend/c99/emit_expr.ts`](../../compiler/src/backend/c99/emit_expr.ts)（5,052 行）、[`compiler/src/backend/c99/emit_stmt.ts`](../../compiler/src/backend/c99/emit_stmt.ts)（3,083 行）、[`compiler/src/backend/c99/emit_domains.ts`](../../compiler/src/backend/c99/emit_domains.ts)（967 行）、[`compiler/src/backend/c99/context.ts`](../../compiler/src/backend/c99/context.ts)、[`compiler/src/backend/c99/index.ts`](../../compiler/src/backend/c99/index.ts)（保持对外公开导出签名不变）
  - 相关守卫：[`compiler/tools/lower_import_guard.ts`](../../compiler/tools/lower_import_guard.ts)（`E43`）、[`compiler/tests/lower/c99_abi_lower_tests.ts`](../../compiler/tests/lower/c99_abi_lower_tests.ts)（`E49` `T14` 静态扫描 `backend/c99/*.ts`）
  - [`docs/rules/compiler_architecture_guide.md`](../rules/compiler_architecture_guide.md)、[`docs/rules/implementation_sop.md`](../rules/implementation_sop.md)、[`docs/rules/acceptance_sop.md`](../rules/acceptance_sop.md)
- **结构设计卡：** **必需（`step0_required: true`）**——第 0 步先在 `docs/log/tasks/T-20261210-ref-3-c99-emit-expr-split.md` 落盘设计卡，须包含：① 用脚本扫描 `emit_expr.ts`、`emit_stmt.ts`、`emit_domains.ts` 全部函数清单与现有三文件值循环边表（当前实测：`emit_expr -> emit_stmt/emit_domains`、`emit_stmt -> emit_expr/emit_domains`、`emit_domains -> emit_stmt#emitScopeExitDrops`）；② 拆分为 4 个目标文件（`emit_coerce.ts`、`emit_call.ts`、`emit_agg.ts`、`emit_expr.ts`，每文件 **≤ 1,600 行**）的函数归属表，明确 `FFI-4`（`emit_call.ts`）与 `P39-1` / `FFI-3`（`emit_agg.ts`）预留扩展位；③ **打破 `backend/c99/` 全部值循环**的无环 DAG 拓扑证明（抽公共底层辅助模块 `emit_common.ts` 或经 `C99CodegenCtx` 显式注入只读发射回调表，使全仓 `compiler/src/` TS AST 真实值循环从 2 处降至 **1 处**，且不留死转发壳）；④ 零 `--emit-c` 语义差异核验方案（覆盖 `benchmarks/seed_10` 全部 `B01`～`B10` 与核心 C99 套件）；⑤ 并行零冲突守界确认（绝不触碰 `tools/`、`.agents/`、`library/`、`runtime/c99/`、`backend/lower/`、`backend/js/`、`verify/`、`sema/`、`docs/ledger/`）与 `impact-predict` 代码块（严格四类差异全 **0**），经 `claude-acceptance` 核对通过后再编码。
- **落地的提案：** 无（**纯结构重构，严格 0 行为变化**）。

---

## 要做什么

为 `M0.3.1`（`FFI-3`、`FFI-4`、`P39-1`）与 `P-06 v2` 提前把 5,052 行的 `emit_expr.ts` 拆清层次，并彻底打破 C99 后端的 3 文件值循环（**严格 0 行为变化**）：

1. **按职责将 `compiler/src/backend/c99/emit_expr.ts` 拆薄为 4 个模块（单文件均 ≤ 1,600 行）**：
   - 拟新建于 `compiler/src/backend/c99/` 目录下的 3 个子模块 + 瘦身后的 `emit_expr.ts`：
     - `emit_coerce.ts`（`coerceValToExpected`、可空 / `Result` / `dyn` 擦除与向下转型、转换链应用）；
     - `emit_call.ts`（调用分派、方法 / 关联函数 / 闭包 / 算符调用与实参落点编排 —— **为 `FFI-4` 与 `P-06 v2` `fmt.write` 预留独立文件**）；
     - `emit_agg.ts`（`ConstructExpr`、元组 / 数组 / 切片 / 结构体 / 枚举构造与字段 / 下标发射 —— **为 `P39-1` `InlineBuf` 与 `FFI-3` `union`/位域预留独立文件**）；
     - `emit_expr.ts`（瘦身为轻量主分派 + 标量 / 短路 / 控制流表达式）。
   - 不留 `export ... from` 死转发壳（`backend/c99/index.ts` 对外稳定 API 如 `generateC99Program`、`runC99BlueprintTests`、`dumpLowerSummary` 保持签名不变）。
2. **彻底打破 `backend/c99/` 3 文件值循环（`emit_expr <-> emit_stmt <-> emit_domains`）**：
   - 将 `emit_domains.ts` 依赖的底层辅助（如 `emitScopeExitDrops`）下沉至公共低层模块（如拟新建的 `emit_common.ts`）或经 `C99CodegenCtx` 显式注入只读发射回调表，使 TS AST 静态导入图校验确认 **`backend/c99/` 真实运行期值循环数为 `0`**，全仓 `compiler/src/` 真实值循环数由 2 处降至 **1 处（仅语言级 `call_sig <-> synth`）**；
   - 确保所有新增与重构后的 `backend/c99/*.ts` 均继续受 `E43` 导入方向守卫、`E49 T14` `cConstPtr` 守卫与 `patch_census.py`（`DYNAMIC_DIRS` 已动态覆盖 `backend/c99`）全量覆盖。
3. **架构图纸同步**：
   - 同步刷新 [`docs/rules/compiler_architecture_guide.md`](../rules/compiler_architecture_guide.md) §2.7 中 `backend/c99/` 文件清单、行数与“0 值循环”现状描述（以及 §5 坑 9 移除已消除的 C99 三角值循环备注）。

---

## 不做什么

- **纯结构重构硬红线**：严禁顺手修复任何 C99 语义或能力缺陷（包括 [`D447`](../ledger/compiler.md#d447) 或 `D443` 等，均另单处理，严禁混入本单！）、严禁改动任何 C99 代码生成语义或错误码；
- **并行零冲突红线**：**绝不触碰 `tools/`、`.agents/`、`library/`、`runtime/c99/`、`compiler/src/backend/lower/`、`compiler/src/backend/js/`、`compiler/src/verify/`、`compiler/src/sema/`、`docs/ledger/`**（`backend/lower/` 留给紧接的 `Ref-4b`；`tools/` 与 `.agents/` 由并行批 `B-20261210-std-found-3-5` 独占）。

---

## 完成标准

1. 第 0 步设计卡落盘于 `docs/log/tasks/T-20261210-ref-3-c99-emit-expr-split.md` 并通过 `STEP0_REVIEW`；
2. **文件体量与无环硬证**：`emit_coerce.ts`、`emit_call.ts`、`emit_agg.ts`、`emit_expr.ts` 每文件均 **≤ 1,600 行**；TS AST 导入图检测确认 `backend/c99/` **0 真实值循环**（全仓 `compiler/src/` 值循环 **1 处**）；
3. **零语义变化硬证**：`benchmarks/seed_10` 全部 `B01`～`B10` 与核心 C99 用例在拆分前/后 `--emit-c` 产物逐文件比对 **0 语义 diff**（若有局部仅行号/辅助顺序变动须逐项实证说明，理想为逐字节 0 diff）；`impact_scan` 四类差异全 **`0`**；
4. `node tools/orchestrator.ts verify` 全量 **`E1`–`E50`（50 / 50）** + `preflight` + `docs_audit` 通过（含 `E43`、`E48`、`E49` `14/14`、`E50` Clang + GCC）；
5. 新种子 `fuzz`：从 `docs/orchestrator/batches/B-20261210-ref-c99-lower/fuzz_seeds.json` 分配 1 个未用号实跑 `fuzz.ts --n 3000`，健全性缺陷 `0 / 0`、审计缺陷 `0`；
6. 撤回变异自证（`/tmp` 副本，至少 3 刀）：① 在 `emit_coerce.ts` 破坏一处转换路径 → `E49`/`E50` 精准变红；② 在 `emit_call.ts` 或 `emit_agg.ts` 破坏一处发射路径 → `E49`/`E50` 精准变红；③ 在 `backend/c99/` 临时新增一条反向循环或 `verify/` 导入 → AST 环检测 / `E43` 守卫精准变红；
7. 补全任务日志并在本文末尾补写 `## 完成情况汇总`（只写到“自检通过，待独立验收”）。

## 第 0 步核对补充（claude-acceptance，2026-12-10）

以下为第 0 步核对的工程/验证补充，实施时一并落实（不再折返重写第 0 步）；若其中任一条与现行规范明文或基线行为冲突（疑似新增未裁定语义规则），不得照改，须立即停下报 NEED_HUMAN 请用户裁定：

- 【签名纠正·必改】context.ts 里的 C99EmitOps 回调签名必须和现行函数逐字一致，不能按设计卡 §4.2 写：① emitExpr 应为 (ctx, e, expectedTy?, allowReemitExternal?, discardResult?, arenaChainForceTemp?, suppressToDyn?) => EmittedVal，共 7 个参数（现有调用点用到第 6、7 个参数，例如 emitFieldExpr 原 :2188、emitIndexExpr 原 :2551、emitBinaryExpr 原 :1618、emitPropagateExpr 原 :3025）；② emitExprWithArenaParent 应为 (ctx, e, parent: ArenaGetParent, expectedTy?, arenaForceTempGuard?) => { readonly val: EmittedVal; readonly arenaRole: ArenaGetRole | null; readonly arenaInPlace: boolean }。ArenaGetParent、ArenaGetRole 用 import type 从 core/arena_access.ts 引入（不引入任何其他 c99/*.ts，保持 context.ts 位于 L1）。emitIdentExpr、emitBlock、emitDivergeJump、emitClosureBodyDef 四个签名与现行代码一致。实现侧保留原有默认参数值。
- 【确认项 1 答复·放行】同意采用“emit_common.ts 下沉 + C99EmitOps 只读回调表”组合破环方案。验收线用 TS AST 逐函数调用图独立复核：按 §4.3 归属，emit_expr、emit_stmt、emit_domains 三个文件的 145 个顶层声明全覆盖、无重复、无遗漏；所有上行边恰为 6 个回调（common→emitExpr 1 处、coerce→emitExpr 3 处、call→emitExpr/emitExprWithArenaParent/emitIdentExpr 6 处与 emitClosureBodyDef 1 处、agg→emitExpr 7 处、expr→emitBlock/emitDivergeJump 4 处），没有其他上行边，emit_domains 只剩到 emit_common 的下行边。回调表只存一次性绑定的不可变函数引用，不属于平行状态表。
- 【确认项 2 答复·放行】同意 emit_call（L8）在 emit_agg（L9）之下，emitEnumTupleConstruct、emitErrorTupleConstruct 留在 emit_call；emitPropagateExpr、emitCatchExpr、makeDomainExprBridge 留在 emit_expr（复核确认 makeDomainExprBridge 的 6 个调用点都在 emit_expr 自身的函数里）。
- 【确认项 3 答复·放行】同意删除 emit_expr.ts:165 的 export type { EmittedVal } 转发壳（全仓唯一消费方是 emit_stmt.ts:89，改为直接从 context.ts 导入）；context.ts:197 的 cConstPtr 导出和 index.ts 的对外导出原样保留。
- 【确认项 4 答复·放行】同意在 docs/tests/2026-12-10_ref3_c99_audit/audit.ts 落盘只读审计脚本（不在并行禁区内）。脚本须同时硬断言两件事：全仓 compiler/src 值循环 SCC 恰为 1（只剩 verify/decl_check/{call_sig,synth}.ts）；backend/c99 的值导入图与含 import type 的全导入图均为 0 SCC。
- 【告知项 3 答复】findMonoMethod 虽无调用方，本单按纯结构重构原样迁入 emit_call.ts，不删除。
- 【体量兜底】emit_call.ts 函数体实测约 1,400 行（含注释），emit_expr.ts 约 1,353 行，加导入头后余量有限。若提交态任一目标文件超过 1,600 行，只允许在现有层序里做“下沉”调整（把被多层使用的纯辅助函数移到更低层），不得新增 C99EmitOps 回调，也不得引入上行静态导入；调整须回填 §4.3 归属表。
- 【撤回变异补充】刀 4（EMIT_OPS_UNBOUND）只在 /tmp 副本中用临时脚本验证即可，不新增入库单测文件，以免扩大范围。若要入库，只能放 compiler/tests/c99/ 下的现有测试文件，并在日志里登记。

---

## 完成情况汇总

- **当前状态：** 🔎 自检通过，待独立验收
- **实现提交：** `3b0c6fe2`（工作分支 `orch/T-20261210-ref-3-c99-emit-expr-split`，基线 `develop`；第 0 步设计卡提交 `c98625d6`）
- **结构拆薄与破环实测：**
  - `compiler/src/backend/c99/emit_expr.ts`（5,052 行）拆薄为 4 个目标模块 + 公共底层 `emit_common.ts`（757 行）：`emit_coerce.ts`（**566 行**）、`emit_call.ts`（**1,500 行**，预留 `FFI-4` / `P-06 v2` Seam）、`emit_agg.ts`（**1,113 行**，预留 `P39-1` / `FFI-3` Seam）、`emit_expr.ts`（**1,483 行**），**每文件均 ≤ 1,600 行**；
  - 4 个帧槽清理/守卫辅助由 `emit_stmt.ts` 下沉至 `emit_common.ts`（切断 `emit_domains -> emit_stmt`），并在 `context.ts` 定义 6 回调只读接口 `C99EmitOps`（按第 0 步核对补充逐字对齐 `emitExpr` 7 参与 `emitExprWithArenaParent` 5 参签名，未绑定抛 `EMIT_OPS_UNBOUND`，由 `index.ts:80` 经 `emit_stmt.ts:createC99EmitOps()` 一次性注入）；删除原 `emit_expr.ts:165` `export type { EmittedVal }` 转发壳，保持 `index.ts` 对外 API 100% 不变；
  - `node docs/tests/2026-12-10_ref3_c99_audit/audit.ts` **14 / 14 全部通过**：`backend/c99/` 16 文件 **0 值循环、0 类型循环、`upward = 0`**，全仓 `compiler/src/` 运行期值循环由 2 处降至 **1 处**（仅 `verify/decl_check/{call_sig,synth}.ts`）；
  - 已同步刷新 `docs/rules/compiler_architecture_guide.md` §1、§2.7 与 §5 坑 9。
- **提交态验证实测（`3b0c6fe2`）：**
  - `node tools/orchestrator.ts verify`：**通过**（437.2s，主控已入账）——`preflight` 通过、`impact_scan` 四类差异全 **`0`**、`regress` **`50 / 50`**（含 `E43` 48 文件 0 违规 40/40 自检、`E48`、`E49` 16/16 含 `T14`、`E50` Clang + GCC）、`regress --catalog` 一致、`patch_census` 全表 `S=98 F=41 T=5 R=214 W=161 K=32 G=13`（7 项全 `+0`）；
  - 零 `--emit-c` 差异（`BASE=develop` vs `CUR=3b0c6fe2` 导出副本）：`benchmarks/seed_10` 全 10 例（`B01`～`B10`）× 64/32 位 + 覆盖全部 4 模块与存储域的综合程序 `synth_all4` × 64/32 位共 **22 组（154 文件）+ 3 组 CLI `--emit-c` 目录（`B01`/`B05`/`B10`）全部逐字节 `0` diff**；
  - 新种子 `fuzz`（批次表 `docs/orchestrator/batches/B-20261210-ref-c99-lower/fuzz_seeds.json` 顺序分配 `246930000`，导出副本）：`fuzz.ts --n 3000 --seed 246930000 --show 0` 2,002 变异体、172,027 步，**健全性缺陷 `0 / 0`、审计缺陷 `0`**；
  - 撤回变异与失败关闭自证（`/tmp` 导出副本，6 项全验）：`M1`（`emit_coerce.ts` `ToDyn` → `core_tests` 12/13）、`M2a`（`emit_call.ts` `emitMonoFnCall` → 3/13）、`M2b`（`emit_agg.ts` `emitConstructExpr` → 6/13）、`M3a`（`emit_domains -> emit_stmt` 环 → `audit.ts` FC-2 全红）、`M3b`（`emit_call -> verify/` → `E43` 变红）、`M4`（未注入 `emitOps` → 抛 `EMIT_OPS_UNBOUND`）；
  - `docs_audit.ts` 失效链接 0 个（272 文件）；`git diff --name-only develop...3b0c6fe2` 严格满足并行零冲突红线。
- **详细记录与交接：** 见任务日志 [`docs/log/tasks/T-20261210-ref-3-c99-emit-expr-split.md`](../log/tasks/T-20261210-ref-3-c99-emit-expr-split.md) §9；无需更新台账、无遗留项，交 `claude-acceptance` 独立验收。

---

## 验收结论

- **结论：** 已验收
- **验收线：** claude-acceptance（2026-12-10），验收对象 `506b72a2`（实现提交 `3b0c6fe2`）；报告 [`docs/tests/2026-12-10_ref_3_c99_emit_expr_split_acceptance.md`](../tests/2026-12-10_ref_3_c99_emit_expr_split_acceptance.md)，留出探针 [`docs/tests/2026-12-10_ref_3_c99_emit_expr_split_acceptance_probes/`](../tests/2026-12-10_ref_3_c99_emit_expr_split_acceptance_probes/README.md)。
- **主控事实：** `regress --full --fast` 50/50、`--catalog` 一致、`patch_census` 7 项全 `+0`、`impact_scan` 预测外变化 0、新种子 fuzz `246930001` 健全性缺陷 0/0。
- **独立核查：** 基线 145 个顶层声明逐个比对，函数体 0 改动（104 个逐字节相同，41 个只差 `export` 或改走 `ctx.emitOps` 回调）；全仓 7,945 个 `.jn` × 5 种生成配置共 39,725 次 C99 生成与基线全部一致；`audit.ts` 14/14；7 组五维留出探针在基线和待验上逐字节一致，C99 与 jrt 结果相同；5 刀撤回变异（V1～V5）全部变红或失败关闭。
- **修法性质：** 根本解决（纯结构），无补丁、无临时措施；`soundness_defects = 0`。
- **台账 / 提案 / 待办：** 交接单没有点名台账与提案，验收线不做台账与提案收尾；`todo.md` 只有批 C 整批一行（含未做的 `Ref-4b`），不勾选。
- **需留意（不阻塞）：** ① “`backend/c99/` 0 值循环”目前只有 `docs/tests/2026-12-10_ref3_c99_audit/audit.ts` 守着，`regress` 抓不到（V1 实测），建议后续可改 `tools/` 的单把它并入常驻门禁；② `compiler/tests/c99/` 7 个套件（176 例，本单实跑全过）不在 `regress` 里，基线就是这样；③ 任务日志 §9.1 把 `audit.ts` 行数写成 288，实测 347。
