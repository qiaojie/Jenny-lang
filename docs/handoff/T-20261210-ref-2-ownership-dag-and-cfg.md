# T-20261210-ref-2-ownership-dag-and-cfg：`Ref-2` 拆解 `verify/ownership_checker.ts` 为无环 DAG 并消除 `borrow_cfg/build.ts` 7 个全局变量

- **来自 / 交给：** agy-design → agy-code（实施，含第 0 步设计卡）→ claude-acceptance（第 0 步核对 & 独立验收）
- **分支和起点：** `origin/develop`（批次 `B-20261210-ref-ownership` 唯一单，与并行批 `B-20261210-std-found-2` 零文件冲突并行开跑）
- **工作位置：** 编排器独立 worktree（`orch/T-20261210-ref-2-ownership-dag-and-cfg`）
- **必读：**
  - [`docs/plan/archive/2026-12-09_compiler_refactoring_and_v0_3_mine_clearing_plan.md`](../plan/archive/2026-12-09_compiler_refactoring_and_v0_3_mine_clearing_plan.md) §4.6（`Ref-2` 规格）与附录 A.3-5（防 `K` 指标数字游戏化，以字段读写矩阵收窄为硬验收标准）
  - 同类成功拆层模板参考：[`docs/plan/archive/decl_check_split_design.md`](../plan/archive/decl_check_split_design.md)
  - 全部代码触点：[`compiler/src/verify/ownership_checker.ts`](../../compiler/src/verify/ownership_checker.ts)（5,761 行）、[`compiler/src/verify/borrow_cfg/build.ts`](../../compiler/src/verify/borrow_cfg/build.ts)（7 个模块级可变全局变量）、[`compiler/src/state_reset.ts`](../../compiler/src/state_reset.ts)（L48–L54 `resetBorrowCfgState` 登记）、[`docs/tests/patch_census.py`](../../docs/tests/patch_census.py)（`DYNAMIC_DIRS`）
  - 既有上游消费方（保持导出签名兼容，不改语义）：[`compiler/src/sema/check.ts`](../../compiler/src/sema/check.ts)、[`compiler/src/verify/effect_inferencer.ts`](../../compiler/src/verify/effect_inferencer.ts)、[`compiler/src/verify/flow_summary.ts`](../../compiler/src/verify/flow_summary.ts)
  - [`docs/rules/compiler_architecture_guide.md`](../rules/compiler_architecture_guide.md)、[`docs/rules/implementation_sop.md`](../rules/implementation_sop.md)、[`docs/rules/acceptance_sop.md`](../rules/acceptance_sop.md)
- **结构设计卡：** **必需（`step0_required: true`）**——第 0 步先在 `docs/log/tasks/T-20261210-ref-2-ownership-dag-and-cfg.md` 落盘设计卡，须包含：① 用脚本对 `ownership_checker.ts` 现有 `class Checker` 全部 22 个可变字段做的**实测读写矩阵**（拆前 vs 拆后各目标子模块对每个字段的读/写权限，明确哪些单模块临时状态下沉为局部/子模块私有、跨模块 `OwnershipCtx` 显式拆分只读输入 / 账本 / 栈状态，杜绝把 22 个字段原样塞进一个大 `ctx` 凑 `K = 0`）；② 拟新建 `verify/ownership/` 下 6～7 个子模块的**严格无环 DAG 拓扑图**与导出边界（明确为 `FFI-2` `FfiLoan` 与 `P39-2` `yield own` 预留的扩展 Seam）；③ `verify/borrow_cfg/build.ts` 7 个全局变量（`opaquePaths`、`chainRefs`、`enumNames`、`selfAlias`、`typeAliases`、`declIdx`、`narrowSeq`）收敛为显式 `BorrowCfgBuildCtx` 的改造清单（含 `expandSurfaceTypeAlias` / `toCoreType` 调用方核对）；④ 并行零冲突守界确认（**绝不修改 `sema/`、`verify/decl_check/`、`backend/`、`library/`、`runtime/`、`docs/ledger/`**）；⑤ `impact-predict` 代码块（严格四类差异全 **0**），经 `claude-acceptance` 核对通过后再编码。
- **落地的提案：** 无（**纯结构重构，严格 0 行为变化**）。

---

## 要做什么

为 `M0.3.1` 的 `FFI-2`（`FfiLoan` / `ffiLoanRet`）与 `P39-2`（`yield own`）把 5.8K 行的单石所有权检查器拆清层次，并彻底清零 `borrow_cfg/build.ts` 的 7 个模块级全局变量（**严格 0 行为变化**）：

1. **按职责将 `compiler/src/verify/ownership_checker.ts` 拆分为拟新建 `verify/ownership/` 下的无环 DAG**：
   - 目标模块边界（以第 0 步实测读写矩阵与 DAG 证明为准，推荐 6～7 个子模块 + 薄入口 `ownership_checker.ts`）：
     - `context.ts`（显式 `OwnershipCtx`、存储分类 `classify`、`Binding` 帧栈操作与公共数据结构）；
     - `origin.ts`（`Origin` 溯源、`erasedOrigin`、`E0207` 视图逃逸与 `checkRetView` —— **预留 `FFI-2` `FfiLoan` / `ffiLoanRet` Seam**）；
     - `freeze.ts`（视图冻结锁 `frozenPlace`/`E0202`、同根写入冲突、预约冲突 `reserveConflict`）；
     - `move.ts`（`ownPlace`、`E0201`/`E0211`/`E0214`、绑定/赋值状态迁移 —— **预留 `P39-2` `yield own` Seam**）；
     - `call.ts`（`callApply`、`applyCallAbsorb`、`checkArg`、`checkCall`、`checkCallModes`）；
     - `flow.ts`（`checkFn`、`checkBranch`、`checkLoop`、`checkExpr` 控制流主干）；
     - `ownership_checker.ts` 瘦身为薄编排入口与稳定对外重导出（保持 `checkOwnership`、`OwnershipReport`、`SemaCode`、`DropStep`、`DropFact`、`FnDropFacts`、`FlowImpl` 既有导出签名不变，使 `sema/check.ts`、`effect_inferencer.ts`、`flow_summary.ts` 零破坏）。
   - **反数字游戏铁律**：严禁仅仅把 22 个 `private` 字段机械搬进单一可变大对象；按第 0 步读写矩阵将仅单模块使用的字段下沉、对跨模块字段明确区分只读输入 / 账本 / 栈状态，不留死转发壳，**`verify/ownership/` 与 `ownership_checker.ts` 之间 0 值循环**。
2. **消除 `compiler/src/verify/borrow_cfg/build.ts` 全部 7 个模块级全局变量**：
   - 将 `opaquePaths`、`chainRefs`、`enumNames`、`selfAlias`、`typeAliases`、`declIdx`、`narrowSeq` 收敛为显式传参的 `BorrowCfgBuildCtx`；
   - 删除 `resetBorrowCfgState` 并从 [`compiler/src/state_reset.ts`](../../compiler/src/state_reset.ts) `STATE_REGISTRY` 移除对应项（使 `E37` 状态守卫自动核验 `borrow_cfg/build.ts` 0 模块级可变状态、复位表净减 7 个全局变量）。
3. **监控脚本与架构图纸同步**：
   - 在 [`docs/tests/patch_census.py`](../../docs/tests/patch_census.py) `DYNAMIC_DIRS` 新增 `"verify/ownership"`，使补丁普查自动覆盖拆出的全部子文件；
   - 同步刷新 [`docs/rules/compiler_architecture_guide.md`](../rules/compiler_architecture_guide.md) 中 `verify/ownership/` 目录布局与 `borrow_cfg/build.ts` 全局状态描述（可顺带补齐 §3 速查表 `W0302_NONCANONICAL_SHARED` 漏写的一行说明）。

---

## 不做什么

- **纯结构重构硬红线**：严禁顺手修复任何借用/移动/诊断缺陷、严禁改动任何诊断文案或错误码、严禁新增 `FFI-2` 或 `P39-2` 的业务功能；
- **并行零冲突红线**：**绝不触碰 `compiler/src/sema/`、`compiler/src/verify/decl_check/`、`compiler/src/backend/`、`compiler/runtime/`、`library/`、`runtime/`、`docs/ledger/`**（由并行批 `B-20261210-std-found-2` 独占）；
- 不修改 `verify/borrow_cfg/ir.ts` 或 `verify/borrow_cfg/types.ts` 的语义结构（仅在 `build.ts` 内部消除全局状态）。

---

## 完成标准

1. 第 0 步设计卡落盘于 `docs/log/tasks/T-20261210-ref-2-ownership-dag-and-cfg.md` 并通过 `STEP0_REVIEW`（含拆前/拆后字段读写矩阵对比与 DAG 拓扑证明）；
2. **零行为变化硬证**：`impact_scan` 四类差异全 **`0`**；`spec_corpus --cross-check`（`E16x`，5 遍同进程连续跑）差异 **`0`**；
3. **无环与清零硬证**：TS AST 导入图检测确认 `verify/ownership/` + `ownership_checker.ts` **0 值循环**（全仓 TS 值循环维持 2 处不增）；`E37`（`state_scan` / `state_guard`）通过且 `state_reset.ts` 净减 `borrow_cfg/build.ts` 全部 7 个全局变量；`patch_census.py` 已扫描全部 `verify/ownership/*.ts` 且不出现异常指标膨胀；
4. `node tools/orchestrator.ts verify` 全量 **`E1`–`E50`（50 / 50）** + `preflight` + `docs_audit` 通过；
5. 新种子 `fuzz`：从 `docs/orchestrator/batches/B-20261210-ref-ownership/fuzz_seeds.json` 分配 1 个未用号实跑 `fuzz.ts --n 3000`，健全性缺陷 `0 / 0`、审计缺陷 `0`；
6. 撤回变异自证（`/tmp` 副本，至少 3 刀）：① 在 `verify/ownership/origin.ts` 破坏一项 `E0207` 检查 → `E16` 精准变红；② 在 `verify/ownership/move.ts` 破坏一项 `E0201`/`E0211` 检查 → `E16` 精准变红；③ 在 `verify/borrow_cfg/build.ts` 临时重新引入一个未登记模块级 `let` → `E37` 守卫立刻变红；
7. 补全任务日志并在本文末尾补写 `## 完成情况汇总`（只写到“自检通过，待独立验收”）。

## 第 0 步核对补充（claude-acceptance，2026-12-10）

以下为第 0 步核对的工程/验证补充，实施时一并落实（不再折返重写第 0 步）；若其中任一条与现行规范明文或基线行为冲突（疑似新增未裁定语义规则），不得照改，须立即停下报 NEED_HUMAN 请用户裁定：

- 确认项 #1 放行：BcModule 新增可选字段 readonly typeEnv?: BcTypeEnv，延续现有 statics / pkgId / targetPtrBytes 可选元数据的做法，不算改 IR 语义结构。已核实 sema/check.ts 7 处调用和测试里的调用，都是 buildBorrowCfg 产出后立即交给同一模块的 checkOwnership，所以按模块挂 typeEnv 与原来读全局残留等价。约束：不得改 BcStmt / BcExpr / BcFn / BcParam 和 borrow_cfg/types.ts；任务日志须注明 ir.ts 这一处改动是交接单口径冲突下的裁断结果。
- 确认项 #2 放行：7 个子模块加薄入口的拓扑成立。验收线用 TS AST 独立复核：178 个方法按 §4.3 全部有归属；比本层更高的调用只有指向 flow.ts:checkExpr 的 13 个函数、36 处（move 8、call 3、bind 2），与设计卡一致。callApply / calleeKey 放 origin.ts 偏离了计划 §4.6 的列举（原列在 call.ts），须在任务日志和 compiler_architecture_guide.md 里写明理由：callApply 与 originOfCore 互相递归，SCC 须留在同一模块内。
- 确认项 #3 放行：run_tests.ts FC-10、lower_import_guard.ts:93/356、jrt_tests.ts:1984、type_tests.ts:97 都纳入本单。另补一个漏列触点：tools/tests/ref0_guards_test.ts 第 [2] 段（:136–:152）只读 ownership_checker.ts。须把“不定义、不转出 SemaDiagnostic，也不从所有权模块导入 SemaDiagnostic”两项检查扩到 verify/ownership/*.ts，路径正则匹配 ownership(?:_checker)?，并在 G4 实跑该脚本、回填结果。docs/tests/** 下历史探针脚本（mutate.mjs、mx.py 等）也引用 ownership_checker.ts 路径，它们是存证不改，但要在触点矩阵里列一行写明“不改，理由：历史存证”。设计卡 §2.1 的检索范围也须补上仓库根 tools/ 与 docs/tests/。
- 确认项 #4 放行：compiler_architecture_guide.md:206 已有 W0302 说明，不必重复补行，只刷新 verify/ownership/ 与 borrow_cfg/build.ts 的描述。
- evalExpr 显式形参：除直接调用 checkExpr 的 13 个函数外，move / call / bind 内凡间接走到这些函数的调用方（如 consumeInit、checkCall、checkReceiver、evalSiblings 等）也要透传 evalExpr。G4 时按提交态实测这个透传集合并回填，不得为图省事把它存进 OwnershipCtx。
- erasing 改成形参时要保留原字段“在整段调用期间都生效”的语义：原字段从 erasedOrigin 设置起，到 originOf 下层整条递归链（含经 callApply / loanOf / placeRoots 等再回到 originOfCore 的路径）都可见。只在 originOf → originOfCore 的直接调用上传参不等价，必须沿 originSet 可达集合（验收线已实测：只含 context + origin 的方法）全程透传。contractAccum 改成局部 via 集合同理：从 originSet 到 callApply 的所有路径都要透传，originSet 之外调 callApply 时传 null。原 loopRollbackPoint 的 contract 回滚可以删：已实测 originSet 走不到 checkLoop / checkExpr / loopRollbackPoint，回滚时它恒为 null。
- withCallReserve：原代码共 9 处成对保存与恢复（:2008、:2050、:2083、:4685、:5106、:5157、:5224、:5232、:5650），中间都没有提前 return / throw，封装后等价。:5217 的 this.stack.pop()（pushedTempRecvLock）必须仍在恢复 callReserve 之前、在回调内执行，顺序不变。
- jrt_tests.ts:2115–2173、:2315 的 1 参 expandSurfaceTypeAlias 回调：设计卡说“调用前本身未运行 buildBorrowCfg”，这不准确，同进程前序用例 :2078 跑过 buildBorrowCfg(dCore)，原来会读到全局残留。须更正这条说法，并在 G4 实测 jrt_tests 中 Arena 一致性用例的 checkedFiles / totalMatchedBorrowGets 与基线一致，写进日志。
- FC-3 读写矩阵复核脚本和 FC-1 / FC-2 的顶层名唯一性、导入图脚本，都要落盘到本单 docs/tests 探针目录，保证可复现；提交态逐字段对照 §3.2 的结果表回填进日志。可选加固（不强制）：给非 flow 模块的 ctx.fn 用只读视图类型，在类型层面锁住“flow.ts 单写”。
- FC-10 守卫迁移：新正则要能识别接口里的字段声明（readonly x: T; / x: T;）。covered 清单须显式加入 dropLog、tmps（拆后会被扫描识别），并删掉已消除的 contractAccum / erasing；exempt 清单同步删去已消除的项。“fields.size >= 25”的下限按 fn 8 + ledger 7 + state 10 + FlowState 2 = 27 实测后回填。

---

## 完成情况汇总

- **当前状态**：🔎 自检通过，待独立验收
- **提交记录**：
  - 第 0 步结构设计卡：`4d8245a6`
  - 实施提交：`23cb7b69`（`verify/ownership/` 7 层无环 DAG + 薄入口 `ownership_checker.ts` + `borrow_cfg/build.ts` 去 7 全局变量 + `state_reset.ts` 净减 7 项 + `patch_census.py` / `lower_import_guard.ts` / `run_tests.ts` `FC-10` / `type_tests.ts` / `jrt_tests.ts` / `ref0_guards_test.ts` / `compiler_architecture_guide.md` / `audit.ts` / 批次 `fuzz_seeds.json`）
- **核心交付与核对补充落实**：
  1. **`verify/ownership/` 7 层严格无环 DAG（0 值循环 / 0 类型循环）**：拆出 `context.ts`（1,245L）→ `origin.ts`（1,434L，含 `callApply`/`calleeKey` 8 方法 SCC 内聚与 `FFI-2` 扩展 Seam）→ `freeze.ts`（575L，唯一经 `withCallReserve` 读写 `callReserve`）→ `move.ts`（738L，预留 `P39-2` Seam）→ `call.ts`（526L）→ `bind.ts`（453L）→ `flow.ts`（1,054L，私有 `FlowState` + 唯一写 `ctx.fn`）+ 薄入口 `ownership_checker.ts`（40L，0 运行期转发壳，保留既有公开签名）。`OwnershipCtx` 收窄至 28 叶字段（`erasing` / `contractAccum` 转为 `OriginWalk` 纯参数，`resolveCoreExprTy` 转纯函数，`flow`/`stmtHookMarks` 下沉为 `flow.ts` 私有），`ctx.fn` 8 字段由类型系统 `Readonly<OwnershipFnCtx>` 锁死仅 `flow.ts` 可写，17 个跨层调用函数全部经显式形参 `evalExpr` 透传。
  2. **`verify/borrow_cfg/build.ts` 清零 7 个模块级全局变量**：收敛为单次调用显式 `BorrowCfgBuildCtx`，仅在 `BcModule` 挂只读元数据 `typeEnv?: BcTypeEnv`（零修改 `BcStmt`/`BcExpr`/`BcFn`/`BcParam` 与 `borrow_cfg/types.ts`），删除 `resetBorrowCfgState` 并从 `state_reset.ts` 移除登记（`E37` `src` 扫描由 16 → 9 项，复位 13 → 6 项）。
  3. **监控、守卫与图纸同步**：`patch_census.py` `DYNAMIC_DIRS` 新增 `"verify/ownership"`；`lower_import_guard.ts`（40/40）、`jrt_tests.ts:1984`、`tools/tests/ref0_guards_test.ts`（27/27）同步覆盖新目录；`tests/sema/run_tests.ts` `FC-10` 迁至扫描 27 字段（含下限与过期项断言）；同步刷新 `docs/rules/compiler_architecture_guide.md`；可复现审计脚本落盘于 `docs/tests/2026-12-10_ref2_ownership_audit/audit.ts`。并行禁区（`sema/`、`decl_check/`、`backend/`、`compiler/runtime/`、`library/`、`runtime/`、`docs/ledger/`）改动数为 **0**。
- **提交态实测（`23cb7b69`）**：
  - `node tools/orchestrator.ts verify`：✅ 通过（耗时 311.0s，已入账），`regress` **50 / 50**、`regress --catalog` 一致、`impact_scan` 四类差异全 **0**、`patch_census` `S=98 F=41(+3) T=5(-1) R=214(-1) W=161 K=31(-22) G=13`；
  - `spec_corpus --cross-check`（`E16x`，5 遍 + CLI 16 条）：差异 **0**（50.7s）；
  - `E37` 9/9（0 处不一致）、`E43` 44 文件 0 违规（40/40）、`E38` 5/5、`skip_gate --census` 与基线一致、`jrt_tests` Arena R3 一致性 `checkedFiles=265 / totalMatchedBorrowGets=18` 与基线一致、`audit.ts` 9/9 通过、`ref0_guards_test.ts` 27/27 通过、`docs_audit` 0 失效链接；
  - 新种子 `fuzz`（批次表种子 `843416000`）：2,058 变异体 / 389,295 步，健全性缺陷 **0 / 0**、审计缺陷 **0**；
  - 撤回变异（`/tmp` 副本 4 刀全红）：M1 `origin.ts` `E0207`（93/125，`EXIT=1`）、M2 `move.ts` `E0201`（77/94，`EXIT=1`）、M3 `borrow_cfg/build.ts` 未登记 `let`（`E37` `EXIT=1`）、M4 `context.ts` `OwnershipState` 未归类字段（`FC-10` `EXIT=1`）。
- **详细记录**：见任务日志 [`docs/log/tasks/T-20261210-ref-2-ownership-dag-and-cfg.md`](../log/tasks/T-20261210-ref-2-ownership-dag-and-cfg.md)。

---

## 验收结论

- **结论：** 已验收
- **验收线 / 日期：** claude-acceptance · 2026-12-10
- **验收对象：** `e9dc4a4f`（实现 `23cb7b69`，相对 merge-base `52203896` 改动 25 个文件）
- **报告：** [`docs/tests/2026-12-10_ref_2_ownership_dag_and_cfg_acceptance.md`](../tests/2026-12-10_ref_2_ownership_dag_and_cfg_acceptance.md)；留出探针 [`docs/tests/2026-12-10_ref_2_ownership_dag_and_cfg_acceptance_probes/`](../tests/2026-12-10_ref_2_ownership_dag_and_cfg_acceptance_probes/README.md)
- **主控事实：** `regress --full` 50/50（`E16x` 5 遍 + CLI 16 条差异 0）、`--catalog` 一致、`impact_scan` 预测外变化 0、新种子 fuzz `843416001` 健全性缺陷 0/0、审计缺陷 0。
- **验收线独立核查：** 基线 178 个方法与拆后函数逐函数归一化比对，141 个逐字等价、37 个差异全部是等价改写（`readonly` 标注、`arenaEmit` 访问器转函数、`evalExpr` 显式形参、9 处 `withCallReserve` 封装、`erasing` / `contractAccum` 转 `OriginWalk` 形参等）；`originSet` / `erasedOrigin` 可达集合内 `walk` 全程透传；`build.ts` 7 个全局变量收敛等价；导入图严格 DAG；并行禁区改动 0；`jrt_tests` Arena 一致性两侧均 265 / 18。
- **留出探针：** 5 组（本作用域 / 成员导入 + 模块限定 / 同名异源 / `.jni`+`.jn` 配对 / 擦除 × 签名契约对抗）`jenny check --ai-json` 输出与基线逐字节一致。
- **撤回变异：** W4（`withCallReserve` 不压帧）E16 3174/3200 变红；W7（`callApply` 不累积契约令牌）E9 与探针变红；M3′（`build.ts` 未登记 `let`）E37 变红；M4′（`FlowState` 未归类字段）FC-10 变红。W1/W2/W3/W5/W6/W8 存活，基线等价变异 BW1/BW2/BW3/BW8 同样存活，属基线既有门禁覆盖面缺口（详见报告“需留意事项”第 1 条）。
- **修法性质：** 两项均为根本（纯结构重构），无补丁、无临时措施。
- **台账 / 提案：** 交接单未点名台账条目、无落地提案，均不改；验收中未发现需登记的缺陷。`docs/plan/todo.md` 批 B′ 一行已勾选。
