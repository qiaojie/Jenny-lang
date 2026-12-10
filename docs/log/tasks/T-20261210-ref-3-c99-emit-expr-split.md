# T-20261210-ref-3-c99-emit-expr-split 任务日志与第 0 步结构设计卡

- **任务 ID：** `T-20261210-ref-3-c99-emit-expr-split`（`Ref-3`：拆薄 `backend/c99/emit_expr.ts` 为 4 模块并打破 C99 三角值循环）
- **批次与分支：** 批次 [`B-20261210-ref-c99-lower`](../../orchestrator/batches/B-20261210-ref-c99-lower/plan.md) · 分支 `orch/T-20261210-ref-3-c99-emit-expr-split`（对照基准 `develop`）
- **交接单：** [`docs/handoff/T-20261210-ref-3-c99-emit-expr-split.md`](../../handoff/T-20261210-ref-3-c99-emit-expr-split.md)
- **上位计划：** [`docs/plan/archive/2026-12-09_compiler_refactoring_and_v0_3_mine_clearing_plan.md`](../../plan/archive/2026-12-09_compiler_refactoring_and_v0_3_mine_clearing_plan.md) §1.2、§4.7
- **同类范式与合规依据：** [`T-20261210-ref-2-ownership-dag-and-cfg.md`](./T-20261210-ref-2-ownership-dag-and-cfg.md)、[`implementation_sop.md`](../../rules/implementation_sop.md) §4.1、§4.2、§4.3、§5 G4、[`compiler_architecture_guide.md`](../../rules/compiler_architecture_guide.md) §1、§2.7、§5 坑 9、[`decl_check_split_design.md`](../../plan/archive/decl_check_split_design.md)
- **状态：** 🔎 自检通过，待独立验收（实现提交 `3b0c6fe2`）

---

## 1. 基准实测与现状断言（SOP §4.2 第 1 项）

### 1.1 运行环境、基线哈希与门禁基线

运行环境实测：`Linux 7.0.0-44-generic aarch64` · `node v26.12.1` · `tsc Version 5.9.2`。

在仓库根与 `compiler/` 执行以下命令取得基线实测（`HEAD = 4860e3a2`，工作区干净）：

```bash
git rev-parse --short HEAD && git status --short \
  && wc -l -c compiler/src/backend/c99/*.ts \
  && python3 docs/tests/patch_census.py compiler | grep -E '文件|:--|backend/c99|合计' \
  && (cd compiler && node tools/state_guard.ts && node tools/lower_import_guard.ts)
```

实测结果：

| 指标 | 基线（`4860e3a2`）实测 |
| :--- | :--- |
| `backend/c99/` 规模 | 12 文件合计 **17,936 行 / 795,068 字节**：`emit_expr.ts` **5,052L**（234,715B，83 顶层声明）、`emit_stmt.ts` **3,083L**（137,540B，43 顶层声明）、`emit_decl.ts` 2,113L、`emit_builtin.ts` 1,747L、`context.ts` 1,604L、`emit_gc.ts` 1,299L、`emit_pat.ts` 980L、`emit_domains.ts` **967L**（41,242B，20 顶层声明）、`driver.ts` 503L、`emit_modules.ts` 255L、`index.ts` 174L、`types.ts` 159L |
| `patch_census.py` 基线 | `backend/c99/emit_expr.ts`: `S=6, F=2, T=0, R=0, W=2, K=0, G=1`<br>`backend/c99/emit_stmt.ts`: `S=0, F=0, T=0, R=0, W=2, K=0, G=0`<br>`backend/c99/emit_domains.ts`: `S=0, F=0, T=0, R=0, W=1, K=0, G=0`<br>`backend/c99/context.ts`: `S=0, F=0, T=0, R=0, W=2, K=3, G=0`（`K=3` 来自 `private tmpSeq/labelSeq/closureSeq`）<br>全表合计：`S=98, F=41, T=5, R=214, W=161, K=32, G=13` |
| 全仓 `compiler/src/` TS AST 真实值循环 | **2 处**（Tarjan SCC 实测）：<br>① `["backend/c99/emit_domains.ts", "backend/c99/emit_expr.ts", "backend/c99/emit_stmt.ts"]`；<br>② `["verify/decl_check/call_sig.ts", "verify/decl_check/synth.ts"]`（语言级互递归） |
| `E37`（`tools/state_guard.ts`） | `src` 扫描 **9 项**（登记 9 项：复位 6、豁免 3），`runtime` 0 项，自检 27/27 通过；`backend/c99/` 现有模块级可变状态为 **0 项** |
| `E43`（`tools/lower_import_guard.ts`） | 扫描 **44 个文件**，**0 违规**（白名单 2/2），规则自检 40/40 通过；`collectManagedFiles` (`:447`) 按目录动态递归扫 `src/backend/c99/` |
| `benchmarks/seed_10` 基线 `test --backend=c99` | 全 10 例（`B01`～`B10`）`jenny test --backend=c99` 全部退出码 `0`（均含 `jenny_test` 围栏，无 `fn main()`；`--emit-c=<dir>` 须配 `-o <bin>` 防止 `jenny_cli.ts:1087` 清理临时二进制目录时连带删除默认位于 `emitCDir` 内的目录） |

---

## 2. 触点全量扫描、流水线核对与并行零冲突守界（SOP §4.2 第 2～3 项）

### 2.1 全仓检索命令与逐文件触点矩阵

使用可在无 `.git` 导出副本复现的 `grep -rn` 命令在 `compiler/src`、`compiler/tests`、`compiler/tools`、仓库根 `tools/` 与 `docs/tests/patch_census.py` 全量检索：

```bash
grep -rn "backend/c99" compiler/src compiler/tests compiler/tools tools/ docs/tests/patch_census.py
grep -rn -E "emit_(expr|stmt|domains)" compiler/src compiler/tests compiler/tools tools/
grep -rn "new C99CodegenCtx" compiler/
grep -rn "export.*from" compiler/src/backend/c99/
```

全部命中文件逐一核定如下（未遗漏任何命中文件）：

| 命中文件 | 命中内容与行号 | 改 / 不改 | 理由 |
| :--- | :--- | :---: | :--- |
| `compiler/src/backend/c99/emit_expr.ts` | 5,052L 主文件；`emit_domains.ts` (`:129`)、`emit_stmt.ts` (`:162`)、`export type { EmittedVal } from "./context.ts"` (`:165`) | **改** | 瘦身为 Layer 10 轻量主分派 + 标量/一元/二元/短路/控制流表达式（目标 ~1,490L ≤ 1,600L）；移除 `:165` 类型转发壳与全部 `emit_stmt.ts` 值导入 |
| `compiler/src/backend/c99/emit_common.ts` | 拟新建 | **新建** | Layer 5 底层共享模块（目标 ~830L）：承接从 `emit_stmt.ts` 下沉的 4 个帧槽析构/守卫辅助函数与从 `emit_expr.ts` 下沉的 31 个低层值/类型/模式/不变式辅助函数，打破 `emit_domains -> emit_stmt` 及表达式侧对清理函数的反向边 |
| `compiler/src/backend/c99/emit_coerce.ts` | 拟新建 | **新建** | Layer 7 转换与隐式转换链模块（目标 ~610L ≤ 1,600L）：`emitResultConvertExpr`、`coerceValToExpected`、`applyCoercions`、`emitCastExpr`、`emitOwnUnboxHeap`、`emitOwnExpr` |
| `compiler/src/backend/c99/emit_call.ts` | 拟新建 | **新建** | Layer 8 调用/闭包/算符分派模块（目标 ~1,520L ≤ 1,600L）：方法/关联函数/自由函数/闭包/算符调用与实参落点编排（**预留 `FFI-4` 与 `P-06 v2` `fmt.write` 扩展 Seam**） |
| `compiler/src/backend/c99/emit_agg.ts` | 拟新建 | **新建** | Layer 9 聚合构造与成员访问模块（目标 ~1,130L ≤ 1,600L）：`ConstructExpr`、错误记录、数组、元组、字段、`?.`、下标发射（**预留 `P39-1` `InlineBuf` 与 `FFI-3` `union`/位域扩展 Seam**） |
| `compiler/src/backend/c99/emit_stmt.ts` | 3,083L；导入 `emit_expr.ts` 16 值 + 1 类型 (`:72-90`)；定义 4 个清理/守卫函数 (`:130-251`) | **改** | Layer 11：移出 4 个通用帧槽清理/守卫函数至 `emit_common.ts`；将导入改指直接定义模块（`emit_common`/`emit_coerce`/`emit_call`/`emit_expr`，`type EmittedVal` 直引 `context.ts`）；导出纯工厂 `createC99EmitOps()` |
| `compiler/src/backend/c99/emit_domains.ts` | 967L；唯一反向导入 `emit_stmt.ts#emitScopeExitDrops` (`:43`, 调用点 `:602`) | **改（1 行）** | Layer 6：`:43` 改为 `import { emitScopeExitDrops } from "./emit_common.ts";`，彻底切断 `emit_domains -> emit_stmt` 循环边 |
| `compiler/src/backend/c99/context.ts` | 1,604L；`class C99CodegenCtx` (`:494`)；`export { cConstPtr }` (`:197`) | **改（增量 ~35 行）** | Layer 1：定义只读接口 `C99EmitOps`（6 回调，仅引用 `core/ast.ts`、`frontend/span.ts` 与本文件类型，0 其他 `c99/*.ts` 导入）；构造函数新增可选第 3 参数 `emitOps?: C99EmitOps` 存入 `private readonly boundEmitOps`（不增 `K`、不增 `E37`），暴露失败关闭 `get emitOps(): C99EmitOps`（未绑定抛 `C99CodegenError("EMIT_OPS_UNBOUND", ...)`）；保留 `:197` `cConstPtr` 既有唯一导出 |
| `compiler/src/backend/c99/index.ts` | 174L；`generateC99Program` (`:79-80`)、`dumpLowerSummary` (`:65-66`) | **改（2 行）** | Layer 12：从 `emit_stmt.ts` 多导入 `createC99EmitOps`，`:80` 改为 `new C99CodegenCtx(input, opts, createC99EmitOps())`；对外公开导出签名（`generateC99Program`、`runC99BlueprintTests`、`dumpLowerSummary`、`types.ts`/`driver.ts` 导出）**100% 不变** |
| `docs/rules/compiler_architecture_guide.md` | §1 图 (`:47`)、§2.7 表 (`:162-177`)、§5 坑 9 (`:252`) | **改** | 刷新 `backend/c99/` 16 模块清单、实测行数、“0 值循环”现状及扩展 Seam，移除 §5 坑 9 中已消除的 C99 三角值循环备注 |
| `docs/tests/2026-12-10_ref3_c99_audit/audit.ts` | 拟新建（实施期） | **新建（只读审计脚本）** | 复刻 `Ref-2` 范式，提供可复现 TS AST 审计脚本，硬断言 FC-1（无转发壳 & 顶层名唯一）、FC-2（16 文件 0 值循环 / 0 类型循环、全仓值循环 = 1）、FC-3（4 目标文件均 ≤ 1,600 行）、FC-4（AST 全分支守恒） |
| `docs/orchestrator/batches/B-20261210-ref-c99-lower/fuzz_seeds.json` | 批次种子表 | **改（实施期）** | 实施期追加登记本批次首号 `246930000`（`phase: "IMPLEMENTING"`）；绝不触碰全局 `docs/tests/fuzz_seeds.json` |
| `compiler/src/backend/c99/{types,driver,emit_decl,emit_gc,emit_builtin,emit_modules,emit_pat}.ts` | 其余 7 个 C99 模块 | **不改** | 位于 Layer 0～4，无循环边，与本次拆分正交 |
| `compiler/src/jenny_cli.ts` (`:28`)、`compiler/tests/c99/*.ts`、`compiler/tools/c99_diff.ts` | 仅导入 `backend/c99/{index,context,emit_decl,emit_gc}.ts` | **不改** | 对外公开 API 及 `new C99CodegenCtx(input, opts)` 2 参构造保持 100% 兼容 |
| `compiler/tools/lower_import_guard.ts` (`:238,:364,:447,:681`)、`compiler/tests/lower/c99_abi_lower_tests.ts` (`:1573-1599`)、`docs/tests/patch_census.py` (`:28`)、`tools/tests/ref0_guards_test.ts` (`:76-78`) | 均按 `backend/c99` 目录动态扫描全部 `.ts` 文件（且 `emit_expr.ts`/`emit_stmt.ts`/`driver.ts` 均保留） | **不改** | 全部 4 个新建子模块自动纳入 `E43`、`E49 T14`、`patch_census.py` 与 `ref0_guards_test.ts` 覆盖，零守卫漏网且不触碰并行禁区 `tools/` |
| `compiler/src/sema/type_subst.ts`、`compiler/src/check_file.ts`、`compiler/src/backend/lower/{layout,mono}.ts` | 仅注释提及 `backend/c99/` | **不改** | 并行零冲突禁区，零代码依赖 |

### 2.2 全流水线平行状态表与裸名表核对（对照架构图纸 §1）

| 流水线阶段 | 与 `backend/c99/` 的数据契约 | 本单是否改契约 | 平行状态表 / 裸名表核查 |
| :--- | :--- | :---: | :--- |
| 1–4. 前端、Core 去糖、名字解析、中立 `sema/*`、`verify/*` | `backend/c99/` 仅通过 `E43` 规则 7 读取 `core/` 与白名单中立 `sema/`，零 `verify/` 依赖 | 否（禁触） | 无新增平行表或推导逻辑 |
| 5. 共用降级层（`backend/lower/*`） | `C99CodegenCtx` 消费 `mono`、`layoutRegistry`、`abiCtx`、`cleanup`、`loweredGc`、`buildCfgMacros` | 否（禁触，留给 `Ref-4b`） | 无新增平行布局/单态/清理表 |
| 6a. 参考后端与运行时（`backend/js/*`, `compiler/runtime/*`） | `E43` 硬隔离，仅在 `E50` 黄金流差分对拍 | 否（禁触） | 保持独立预言机 |
| 6b. C99 原生后端（`backend/c99/*`） | 仅做文件级职责拆层与无环 DAG 梳理；`C99CodegenCtx` 新增只读不可变回调表 `boundEmitOps`（无新可变状态、无新缓存/索引表） | 仅内部拆层，对外 API 与 C 源码产物语义严格不变 | 零新平行表、零新裸名表、零模块级可变状态（`E37` 保持 9/9） |
| 6c. 纯 C 运行时（`runtime/c99/*`） | 生成 C 代码调用 `libjenny_rt v1` ABI | 否（禁触） | 无变更 |

### 2.3 并行零冲突硬边界确认

与并行批次 `B-20261210-std-found-3-5`（`tools/` + `.agents/skills/`）及紧接单 `Ref-4b`（`backend/lower/`）严格隔离，本单**绝不触碰**：
- `tools/**`
- `.agents/**`
- `library/**`
- `runtime/c99/**`
- `compiler/src/backend/lower/**`
- `compiler/src/backend/js/**`
- `compiler/src/verify/**`
- `compiler/src/sema/**`
- `docs/ledger/**`

---

## 3. 现有三文件全量函数清单与三角值循环实测边表

### 3.1 `4860e3a2` 基线 TS AST 实测三角值循环边表

使用项目自带 `typescript` 解析 `compiler/src/` 全部 `.ts` 文件并运行 Tarjan SCC，实测 `backend/c99/` 唯一值循环 SCC 为 `{emit_domains.ts, emit_expr.ts, emit_stmt.ts}`，全部跨边精确如下：

| 源模块 → 目标模块 | 导入行号 | 导入符号（值 / 类型） | 实际调用点数量与位置 |
| :--- | --: | :--- | :--- |
| **`emit_domains.ts → emit_stmt.ts`** | `:43` | **值 (1)**：`emitScopeExitDrops` | 1 处（`emit_domains.ts:602` `emitArenaPropagatedBorrow`） |
| **`emit_expr.ts → emit_stmt.ts`** | `:154-162` | **值 (7)**：`emitScopeExitDrops`、`emitTempDropsSince`、`emitArenaTempGuardDropsSince`、`promoteEscapingArenaViewGuards`、`emitDivergeJump`、`emitBlock`、`emitClosureBodyDef` | 24 处：<br>• `emitScopeExitDrops` (8)：`:1593,:2375,:2893,:2958,:3125,:3268,:3386,:3390`<br>• `emitTempDropsSince` (6)：`:1579,:1604,:1676,:3242,:3365,:3652`<br>• `emitArenaTempGuardDropsSince` (1)：`:4164`<br>• `promoteEscapingArenaViewGuards` (3)：`:3119,:3257,:3380`<br>• `emitDivergeJump` (1)：`:1016`<br>• `emitBlock` (6)：`:3116,:3254,:3275,:3293,:3305,:3377`<br>• `emitClosureBodyDef` (1)：`:3955` |
| **`emit_expr.ts → emit_domains.ts`** | `:115-129` | **值 (12)** + **类型 (1)**：`emitArenaPropagatedBorrow`, `emitArenaSafeDirectCheck`, `emitNewArenaExpr`, `emitNewGcExpr`, `emitNewHandleExpr`, `emitNewStackExpr`, `emitRcheckAssertUnborrowedIfRoot`, `tryEmitArenaRefInstanceCall`, `tryEmitBumpArenaInstanceCall`, `tryEmitBumpArenaStaticCall`, `tryEmitGcInstanceCall`, `tryEmitHandleInstanceCall`, `type DomainExprBridge` | 正向低层依赖（拆分后仍全部严格向下指向 Layer 6 `emit_domains.ts`） |
| **`emit_stmt.ts → emit_expr.ts`** | `:72-90` | **值 (16)** + **类型 (1)**：`coerceValToExpected`, `condContainsIsTest`, `consumeMatchedScrutineeIfOwned`, `consumeValOwnership`, `emitActiveFnStructInvariantCheck`, `emitCheckedBinaryOp`, `emitExpr`, `emitExprWithArenaParent`, `emitUserOperatorCall`, `exprFinalTypeOf`, `exprTypeOf`, `flattenAndConjuncts`, `makeVoidVal`, `materializePtr`, `ownTempVal`, `stripOuterParen`, `type EmittedVal` | 正向依赖（拆分后按直接归属分别向下指向 `context.ts` / `emit_common.ts` / `emit_coerce.ts` / `emit_call.ts` / `emit_expr.ts`） |
| **`emit_stmt.ts → emit_domains.ts`** | `:91-98` | **值 (6)**：`emitArenaByteRangeExprs`, `emitArenaErrToJnErrorExpr`, `emitArenaSafeDirectCheck`, `emitHandleErrToJnErrorExpr`, `emitRcheckAssertUnborrowedIfRoot`, `subtreeContainsNewStack` | 正向低层依赖（拆分后仍严格向下指向 Layer 6 `emit_domains.ts`） |

**循环根因诊断：**
1. `emit_domains.ts → emit_stmt.ts` 的唯一边 `emitScopeExitDrops`，以及 `emit_expr.ts → emit_stmt.ts` 24 处调用中的 **18 处**（`emitScopeExitDrops` / `emitTempDropsSince` / `emitArenaTempGuardDropsSince` / `promoteEscapingArenaViewGuards`），本质上都是**纯帧槽/守卫底层发射辅助**，它们**完全不依赖** `emit_expr` 或 `emit_stmt` 的任何语句逻辑（仅依赖 `context.ts`、`emit_decl.ts`、`emit_gc.ts` 与 `sema/predicates.ts`）。将这 4 个函数下沉到 `emit_common.ts` 后，**`emit_domains.ts → emit_stmt.ts` 彻底归零**，且 `emit_expr → emit_stmt` 的 24 处调用直接砍掉 18 处。
2. 剩余仅 **3 个真正的语法互递归入口**（共 8 处调用点）：表达式内嵌块（`emitBlock` 6 处）、表达式位发散跳转（`emitDivergeJump` 1 处）、闭包表达式体发射（`emitClosureBodyDef` 1 处）；外加拆出 `emit_coerce`/`emit_call`/`emit_agg` 后对主表达式入口的递归回调（`emitExpr`、`emitExprWithArenaParent`、`emitIdentExpr`）。这 **6 个回调** 通过 `context.ts` 定义的只读不可变接口 `C99EmitOps` 一次性注入 `C99CodegenCtx`，即可让全 `backend/c99/` 16 个文件形成**零值循环、零类型循环**的严格分层 DAG。

### 3.2 三文件全量顶层声明清单（`4860e3a2` TS AST 实测）

- **`emit_expr.ts`（83 项：1 转发壳 + 1 常量 + 81 函数，5,052 行）**：全部 82 项实质声明（删去 `:165` `export type { EmittedVal }` 转发壳）100% 映射见 §4.2 归属表。
- **`emit_stmt.ts`（43 函数，3,083 行）**：
  - **下沉至 `emit_common.ts`（4 项，~125 行）**：`emitScopeExitDrops` (`:130-172`)、`emitTempDropsSince` (`:175-203`)、`emitArenaTempGuardDropsSince` (`:206-213`)、`promoteEscapingArenaViewGuards` (`:223-251`)。
  - **留在 `emit_stmt.ts`（39 项 + 新增纯工厂 `createC99EmitOps`，拆后目标 ~2,970 行）**：`collectViewArenaGuardCandidates` (`:254`)、`adoptViewBindingArenaGuards` (`:286`)、`emitBlock` (`:303`)、`emitStmt` (`:372`)、`emitRcheckStmt` (`:483`)、`collectPatternBindingNames` (`:508`)、`registerLocalGcRoots` (`:531`)、`emitValStmt` (`:542`)、`emitVarStmt` (`:580`)、`emitAssignStmt` (`:631`)、`resolveLValue` (`:820`)、`resolveLValueFrom` (`:841`)、`emitGuardStmt` (`:1080`)、`emitWhileStmt` (`:1135`)、`classifyBuiltinForIter` (`:1230`)、`emitForStmt` (`:1255`)、`emitReturnStmt` (`:1578`)、`emitRaiseStmt` (`:1674`)、`emitDivergeJump` (`:1686`)、`collectFnContracts` (`:1710`)、`collectOldExprs` (`:1721`)、`emitEnsuresChecks` (`:1739`)、`finalizeFunctionDef` (`:1770`)、`emitAllMonoFnDefs` (`:1863`)、`emitMonoFnDef` (`:1870`)、`emitClosureBodyDef` (`:2081`)、`emitEntryPoint` (`:2212`)、`emitGoldenSinkHelperLines` (`:2234`)、`emitDomainBootstrapLines` (`:2246`)、`emitDomainTeardownMainLines` (`:2270`)、`emitTestCaseDomainTeardownLines` (`:2309`)、`emitTestCaseDomainReopenLines` (`:2328`)、`emitAuditCheckSnippet` (`:2342`)、`emitMainEntry` (`:2357`)、`emitPrintValueLines` (`:2405`)、`emitStructuredValueInline` (`:2423`)、`emitSingleFnEntry` (`:2682`)、`emitAllFnsEntry` (`:2744`)、`emitBlueprintTestsEntry` (`:2847`)。
- **`emit_domains.ts`（2 接口 + 18 函数，967 行，保持全部不动、仅 `:43` 改引 `emit_common.ts`）**：`DomainEmittedVal` (`:51`)、`DomainExprBridge` (`:59`)、`subtreeContainsNewStack` (`:80`)、`typeReachesArena` (`:102`)、`lookupSafeSiteAndReason` (`:147`)、`emitNewStackExpr` (`:167`)、`emitNewHandleExpr` (`:281`)、`emitNewArenaExpr` (`:345`)、`emitNewGcExpr` (`:378`)、`emitArenaByteRangeExprs` (`:417`)、`emitArenaErrToJnErrorExpr` (`:457`)、`emitHandleErrToJnErrorExpr` (`:466`)、`tryEmitBumpArenaStaticCall` (`:475`)、`tryEmitBumpArenaInstanceCall` (`:490`)、`emitArenaPropagatedBorrow` (`:579`)、`tryEmitArenaRefInstanceCall` (`:672`)、`emitArenaSafeDirectCheck` (`:809`)、`tryEmitHandleInstanceCall` (`:834`)、`emitRcheckAssertUnborrowedIfRoot` (`:886`)、`tryEmitGcInstanceCall` (`:902`)。

---

## 4. `backend/c99/` 严格无环 16 模块 DAG 拓扑与函数归属表

### 4.1 严格无环 DAG 拓扑图（16 文件，0 值循环 / 0 类型循环）

```mermaid
flowchart TD
  L12["Layer 12 · index.ts (~176L)<br/>generateC99Program 注入 createC99EmitOps() · 公开 API 不变"]
  L11["Layer 11 · emit_stmt.ts (~2,970L)<br/>emitBlock / emitStmt / emitDivergeJump / emitAllMonoFnDefs / emitClosureBodyDef / emitEntryPoint / createC99EmitOps"]
  L10["Layer 10 · emit_expr.ts (~1,490L ≤ 1,600L)<br/>emitExpr / emitExprRaw / emitExprWithArenaParent / makeDomainExprBridge<br/>标量 / 一元 / 二元 / 短路 / if / match / catch / ? / new"]
  L9["Layer 9 · emit_agg.ts (~1,130L ≤ 1,600L)<br/>ConstructExpr / ErrorRecord / Array / Tuple / Field / ?. / Index<br/>★ 预留 P39-1 InlineBuf & FFI-3 union/位域 扩展 Seam"]
  L8["Layer 8 · emit_call.ts (~1,520L ≤ 1,600L)<br/>CallExpr / 方法 / 关联函数 / 闭包 / 算符 / 实参落点编排<br/>★ 预留 FFI-4 import c & P-06 v2 fmt.write 扩展 Seam"]
  L7["Layer 7 · emit_coerce.ts (~610L ≤ 1,600L)<br/>coerceValToExpected / applyCoercions / emitResultConvertExpr / Cast / OwnUnbox"]
  L6["Layer 6 · emit_domains.ts (967L)<br/>new stack / arena / handle / gc 域发射（经 emit_common 用 emitScopeExitDrops）"]
  L5["Layer 5 · emit_common.ts (~830L)<br/>4 帧槽清理与守卫辅助（原 emit_stmt）+ 31 低层值/类型/不变式辅助（原 emit_expr）"]
  L4["Layer 4 · emit_pat.ts (980L)"]
  L3["Layer 3 · emit_gc.ts (1,299L) · emit_builtin.ts (1,747L) · emit_modules.ts (255L)"]
  L2["Layer 2 · emit_decl.ts (2,113L)"]
  L1["Layer 1 · context.ts (~1,640L, 含 readonly C99EmitOps 6 回调接口) · driver.ts (503L)"]
  L0["Layer 0 · types.ts (159L)"]

  L12 --> L11
  L12 --> L3
  L12 --> L2
  L12 --> L1
  L11 --> L10
  L11 --> L8
  L11 --> L7
  L11 --> L6
  L11 --> L5
  L11 --> L4
  L10 --> L9
  L10 --> L8
  L10 --> L7
  L10 --> L6
  L10 --> L5
  L10 --> L4
  L9 --> L8
  L9 --> L7
  L9 --> L6
  L9 --> L5
  L8 --> L7
  L8 --> L6
  L8 --> L5
  L7 --> L6
  L7 --> L5
  L6 --> L5
  L5 --> L4
  L5 --> L3
  L5 --> L2
  L4 --> L3
  L3 --> L2
  L2 --> L1
  L1 --> L0
```

**无环拓扑严格证明（已通过 TS AST 边模拟脚本在 `4860e3a2` 上逐调用点验证，`violations = 0`）：**
1. 为 16 个文件赋严格层级 `rank`：`types(0) < context,driver(1) < emit_decl(2) < emit_gc,emit_builtin,emit_modules(3) < emit_pat(4) < emit_common(5) < emit_domains(6) < emit_coerce(7) < emit_call(8) < emit_agg(9) < emit_expr(10) < emit_stmt(11) < index(12)`。
2. 全部跨模块静态 `import`（含值导入与 `import type`）均满足 `rank(target) < rank(source)`：
   - `emit_domains` (6) 仅向下依赖 `emit_common` (5)、`emit_gc` (3)、`emit_decl` (2)、`context` (1)、`types` (0)；
   - `emit_coerce` (7) 经 `ctx.emitOps.emitExpr` 回调（仅依赖 `context` L1），静态导入仅指向 L6 及以下；
   - `emit_call` (8) 经 `ctx.emitOps.{emitExpr, emitExprWithArenaParent, emitIdentExpr, emitClosureBodyDef}` 回调，静态导入仅指向 L7 及以下（0 边指向 `emit_agg`）；
   - `emit_agg` (9) 向下静态导入 `emit_call` (8) 的 `emitNamedFnValue` / `emitUserOperatorCall`，并经 `ctx.emitOps.emitExpr` 回调，静态导入仅指向 L8 及以下；
   - `emit_expr` (10) 向下静态导入 `emit_agg` (9) / `emit_call` (8) / `emit_coerce` (7) / `emit_domains` (6) / `emit_common` (5) / `emit_pat` (4)，并经 `ctx.emitOps.{emitBlock, emitDivergeJump}` 回调；
   - `emit_stmt` (11) 向下静态导入 `emit_expr` (10) / `emit_call` (8) / `emit_coerce` (7) / `emit_domains` (6) / `emit_common` (5) / `emit_pat` (4)，并装配 `createC99EmitOps()`；
   - `context.ts` (1) 的 `C99EmitOps` 签名仅使用 `C99CodegenCtx`、`EmittedVal`、`ClosureRecord`（本文件）、`Expr`/`IdentExpr`/`Block`/`TypeExpr`（`core/ast.ts`）、`SourceSpan`（`frontend/span.ts`），**0 导入任何其他 `c99/*.ts`（除 `types.ts`）**。
3. **结论**：`backend/c99/` 值循环 = **`0`**、类型循环 = **`0`**；全仓 `compiler/src/` 真实运行期值循环由 **2 处降至 1 处**（仅 `verify/decl_check/{call_sig,synth}.ts`）。

### 4.2 `C99EmitOps` 只读回调表精确定义（`context.ts`，仅 6 项）

```ts
export interface C99EmitOps {
  readonly emitExpr: (
    ctx: C99CodegenCtx,
    e: Expr,
    expectedTy?: TypeExpr,
    isExternalDeclExpr?: boolean,
    discardResult?: boolean,
  ) => EmittedVal;
  readonly emitExprWithArenaParent: (
    ctx: C99CodegenCtx,
    e: Expr,
    expectedTy?: TypeExpr,
    arenaParentScoped?: boolean,
  ) => EmittedVal;
  readonly emitIdentExpr: (
    ctx: C99CodegenCtx,
    e: IdentExpr,
    expectedTy?: TypeExpr,
  ) => EmittedVal;
  readonly emitBlock: (
    ctx: C99CodegenCtx,
    blk: Block,
    expectedTy?: TypeExpr,
    discardResult?: boolean,
  ) => EmittedVal;
  readonly emitDivergeJump: (
    ctx: C99CodegenCtx,
    form: "return" | "break" | "continue",
    value: Expr | null,
    label: string | null,
    span: SourceSpan,
  ) => void;
  readonly emitClosureBodyDef: (
    ctx: C99CodegenCtx,
    record: ClosureRecord,
  ) => void;
}
```

- `C99CodegenCtx` 新增 `private readonly boundEmitOps: C99EmitOps | null`（构造时一次绑定，不可变，**`patch_census` `K` 增量 = `0`**、**`E37` 增量 = `0`**）与失败关闭访问器 `get emitOps(): C99EmitOps`（若为 `null` 则抛 `C99CodegenError("EMIT_OPS_UNBOUND", ...)`）。
- 既有 2 参调用 `new C99CodegenCtx(input, opts)`（`dumpLowerSummary` 及 `p1a_lower_tests.ts` / `p0_safety_tests.ts` 共 8 处单测）保持 100% 兼容；`index.ts:80` `generateC99Program` 传入 `createC99EmitOps()`。

### 4.3 `emit_expr.ts`（82 实质声明）+ `emit_stmt.ts`（4 下沉函数）逐符号归属表与扩展 Seam

> 所有行数为基于 `4860e3a2` 精确主体行数 + 估算导入头行数的**目标值（待实测）**，实施提交后以提交态实测回填。

| 目标文件与层级 | 目标行数（待实测） | 归属声明清单（100% 全覆盖，含原文件行号） | 职责要点与预留扩展 Seam |
| :--- | --: | :--- | :--- |
| **Layer 5**<br>`emit_common.ts` | ~830L<br>*(体 743L + 头 ~87L)* | **从 `emit_stmt.ts` 下沉（4 项）**：`emitScopeExitDrops` (`:130`)、`emitTempDropsSince` (`:175`)、`emitArenaTempGuardDropsSince` (`:206`)、`promoteEscapingArenaViewGuards` (`:223`)<br>**从 `emit_expr.ts` 下沉（31 项）**：`VOID_TY` (`:167`)、`makeVoidVal` (`:174`)、`ownTempVal` (`:179`)、`stripOuterParen` (`:220`)、`consumeValOwnership` (`:242`)、`materializePtr` (`:295`)、`exprTypeOf` (`:306`)、`exprFinalTypeOf` (`:315`)、`resolveShellResultType` (`:504`)、`anchorTempRootIfPlanned` (`:537`)、`recordBodyExprEmitted` (`:607`)、`isRangeIndexExpr` (`:623`)、`findArenaPlaceChainRoot` (`:629`)、`findVTable` (`:922`)、`peelExpectedForValue` (`:930`)、`refineExpectedNominal` (`:940`)、`lowerFnTypeAbi` (`:1177`)、`intHelperTag` (`:1392`)、`unsignedCTypeForWidth` (`:1503`)、`signedMinMacro` (`:1510`)、`signedMaxMacro` (`:1517`)、`unsignedMaxMacro` (`:1524`)、`emitArgGcGuards` (`:1900`)、`lookupDeclaredFieldType` (`:2280`)、`exprDeclKeyOf` (`:2309`)、`tryExtractStaticTypePath` (`:2314`)、`flattenAndConjuncts` (`:3135`)、`condContainsIsTest` (`:3142`)、`consumeMatchedScrutineeIfOwned` (`:3150`)、`emitActiveFnStructInvariantCheck` (`:3631`, 经 `ctx.emitOps.emitExpr`)、`extractRootIdentName` (`:4934`) | 低层值封装、帧槽 LIFO 析构与守卫生命周期、类型/布局辅助与结构不变式检查；彻底打破 `emit_domains -> emit_stmt` 及表达式侧对清理辅助的反向边 |
| **Layer 7**<br>`emit_coerce.ts` | ~610L<br>*(体 522L + 头 ~88L)*<br>**≤ 1,600L** | **6 项**：`emitResultConvertExpr` (`:338`)、`coerceValToExpected` (`:401`)、`applyCoercions` (`:736`, 含全部 8 种 `Coercion` 分派)、`emitOwnUnboxHeap` (`:1307`)、`emitOwnExpr` (`:1368`)、`emitCastExpr` (`:2757`) | 隐式转换链 `applyCoercions`、可空 / `Result` / `dyn` 擦除与向下转型、`as` 显式转换、`own` 消费与 `heap` 解壳（`emitCastExpr`/`emitOwnUnboxHeap`/`emitOwnExpr` 经 `ctx.emitOps.emitExpr` 回调） |
| **Layer 8**<br>`emit_call.ts` | ~1,520L<br>*(体 1,419L + 头 ~101L)*<br>**≤ 1,600L** | **19 项**：`emitNamedFnValue` (`:1209`)、`ensureFreeFnClosureThunk` (`:1246`)、`findMonoOperator` (`:1937`)、`emitUserOperatorCall` (`:1954`)、`emitClosureExpr` (`:3829`)、`emitSingleCallArg` (`:4030`)、`marshalAndHandoffCallArgs` (`:4061`)、`monoReturnTypeOf` (`:4141`)、`emitCallExpr` (`:4158`)、`emitCallExprInner` (`:4169`)、`findTraitMethodDecl` (`:4708`)、`emitIndirectFnCall` (`:4728`)、`emitEnumTupleConstruct` (`:4779`)、`emitErrorTupleConstruct` (`:4813`)、`findMonoFreeFn` (`:4855`)、`tryFindMonoMethod` (`:4872`)、`findMonoMethod` (`:4918`)、`emitCallWithNamedReorder` (`:4947`)、`emitMonoFnCall` (`:5017`) | **★ `FFI-4` & `P-06 v2` 预留扩展 Seam**：`import c` / `extern("C")` 外部符号调用分派、回调防火墙、以及 `P-06 v2` `fmt.write` 流式插值下沉直接落于 `emitCallExprInner` 与实参落点编排；`emitEnumTupleConstruct`/`emitErrorTupleConstruct` 依赖 `emitSingleCallArg` 且仅被 `emitCallExprInner` 调用，留于本层保持 `emit_call -> emit_agg` 0 边 |
| **Layer 9**<br>`emit_agg.ts` | ~1,130L<br>*(体 1,042L + 头 ~88L)*<br>**≤ 1,600L** | **8 项**：`tryEmitScalarAssocConst` (`:2026`)、`emitFieldExpr` (`:2072`)、`emitOptChainExpr` (`:2327`)、`emitIndexExpr` (`:2538`)、`emitConstructExpr` (`:3402`)、`emitErrorRecordConstruct` (`:3658`)、`emitArrayLitExpr` (`:3743`)、`emitTupleExpr` (`:3760`) | **★ `P39-1` & `FFI-3` 预留扩展 Seam**：`P39-1` `InlineBuf<T, const N>` 构造/下标与 `FFI-3` `@repr(C)` `union`/位域字段读写与构造直接落于 `emitConstructExpr`/`emitFieldExpr`/`emitIndexExpr` |
| **Layer 10**<br>`emit_expr.ts` | ~1,490L<br>*(体 1,371L + 头 ~119L)*<br>**≤ 1,600L** | **18 项**：`makeDomainExprBridge` (`:323`)、`emitExprWithArenaParent` (`:652`)、`emitExpr` (`:702`)、`emitExprRaw` (`:955`, 含全部 29 种 `Expr` 主分派)、`emitLiteralExpr` (`:1058`)、`emitIdentExpr` (`:1088`)、`emitSelfExpr` (`:1149`)、`emitUnaryExpr` (`:1398`)、`emitBinaryExpr` (`:1532`)、`emitCheckedBinaryOp` (`:1778`)、`emitComparisonOp` (`:1826`)、`ordPredicateExpr` (`:1892`)、`emitTypeQueryExpr` (`:2834`)、`emitPropagateExpr` (`:2846`)、`emitCatchExpr` (`:3019`)、`emitIfExpr` (`:3189`)、`emitMatchExpr` (`:3321`)、`emitNewExpr` (`:3782`) | 轻量表达式主分派 + 标量/算术/比较/短路/控制流表达式（`if`/`match`/`catch`/`?`/`new`）；`makeDomainExprBridge` 仅在本文件内部使用，无需暴露进 `C99EmitOps`；移除 `:165` `export type { EmittedVal }` 转发壳 |

**`patch_census.py` 拆后分布模拟（`4860e3a2` 实测匹配）：**
- `emit_expr.ts` 原 `S=6, F=2, T=0, R=0, W=2, K=0, G=1` → 拆后：`emit_expr.ts` `S=6, F=2, W=1, G=1`、`emit_coerce.ts` `W=1`，`emit_common`/`emit_call`/`emit_agg` 均为全 `0`；
- `context.ts` `K=3` 不变（`boundEmitOps` 为 `private readonly`）；
- **全表 7 项指标（`S/F/T/R/W/K/G`）预计全部 `+0` 严格守恒（目标值，待实测）**。

---

## 5. 零 `--emit-c` 语义差异核验方案

交接单要求验证拆分前/后 `--emit-c` 产物 **0 语义 diff（理想为逐字节 0 diff）**。具体可执行核验步骤如下（实施期 G4 在 `/tmp` 导出副本上执行）：

1. **双树导出**：
   - `BASE` = `git archive develop` 导出副本；
   - `CUR` = `git archive HEAD` 导出副本；
   - 均链接 `compiler/node_modules`，排除任何工作区脏文件干扰。
2. **全量 `benchmarks/seed_10`（`B01`～`B10`）逐字节比对**：
   - 编写临时对比脚本（`/tmp`，不入库），对 `B01_ring_buffer`～`B10_concurrent_aggregator` 全部 10 个 `.jni` 在 `BASE` 与 `CUR` 下分别调用 `prepareCheckedCoreProgram` + `generateC99Program`（`buildTarget: "test"`, `entryMode: { kind: "tests" }`, `lineDirectives: false`），并分别在 64 位与 32 位（`targetPtrBytes: 8` 与 `4`）两档下逐文件比对 `cSource`、`buildCfgHeader`、全部 `headers[*].content` 与全部 `units[*].content`（共 20 组产出）；
   - 同时抽检 CLI 命令 `node src/jenny.ts test ../benchmarks/seed_10/<Bxx>/*.jni --backend=c99 --emit-c=<dir> -o <tmpbin> --no-line-directives`，用 `diff -ru` 核对落盘 `.c`/`.h` 目录逐字节一致（过滤 `.o` 二进制文件）。
3. **核心 C99 套件代表性程序比对**：
   - 对覆盖全部 4 拆出模块的代表性程序——包括：① 隐式转换链/Result/可空/`dyn` 擦除（`emit_coerce`）；② 泛型方法/闭包/算符/多参命名重排调用（`emit_call`）；③ 结构体/枚举/数组/元组/字段/`?.`/下标构造与访问（`emit_agg`）；④ 控制流 `if`/`match`/`catch`/`?` 与 4 存储域 `new stack`/`BumpArena`/`handle`/`gc`（`emit_expr` + `emit_domains`）——以及 `c99_diff.ts` 黄金差分语料抽样，执行同口径 `BASE` vs `CUR` `generateC99Program` 逐字节比对。
4. **判据**：理想与目标均为 **逐字节 `0` diff**；若出现任何非空 diff，先排查是否改变了 `nextTmp`/`nextLabel`/`emittedClosures` 或 `ensure*Fn` 注册顺序；任何语义 diff 一律阻断，不得放行。

---

## 6. 必做失败关闭防线清单（FC-1 ～ FC-10，SOP §4.2 第 4 项）

按 `core/ast.ts` 全部 AST 消费点与重构约束系统清点；实施期 G4 逐号回填 `文件:行号` 与实测结果：

1. **FC-1 零新增运行期/类型转发壳 & 顶层符号全局唯一：**
   - 核验 `emit_common.ts`、`emit_coerce.ts`、`emit_call.ts`、`emit_agg.ts`、`emit_expr.ts`、`emit_stmt.ts`、`emit_domains.ts` 均**不含**任何 `export ... from`（删除原 `emit_expr.ts:165` `export type { EmittedVal } from "./context.ts"`）；
   - 仅保留既有稳定对外边界：`context.ts:197`（D436 `cConstPtr`）与 `index.ts:38-62`（对外公共 API 签名 100% 不变）；
   - 上述拆分后 5 文件 + `emit_stmt.ts` 的全部顶层函数/常量/接口名全局唯一（`DUPLICATES = 0`）。
2. **FC-2 严格无环 DAG（`backend/c99/` 0 值循环、0 类型循环；全仓值循环 2 → 1）：**
   - TS AST 导入图脚本同时检查值导入与全部导入（含 `import type`），硬断言 `backend/c99/*.ts` 16 文件强连通分量数 = **`0`**、全部跨文件边满足 `rank(target) < rank(source)`；
   - 全仓 `compiler/src/` 运行期值循环 SCC 数 = **`1`**（仅 `["verify/decl_check/call_sig.ts", "verify/decl_check/synth.ts"]`）。
3. **FC-3 单文件体量硬门槛（4 目标文件均 ≤ 1,600 行）：**
   - 提交态 `wc -l` 实测 `emit_coerce.ts`、`emit_call.ts`、`emit_agg.ts`、`emit_expr.ts` 每文件均 **≤ 1,600 行**（且 `emit_common.ts` ≤ 1,600 行）。
4. **FC-4 `C99EmitOps` 失败关闭防线（未注入禁止静默空指针崩溃）：**
   - `C99CodegenCtx.emitOps` getter 在未注入 `boundEmitOps` 时必须显式抛结构化 `C99CodegenError("EMIT_OPS_UNBOUND", ...)`；
   - 构造时经 `private readonly boundEmitOps` 一次性写入，运行期不可覆写；
   - `generateC99Program`（`index.ts`）注入 `createC99EmitOps()`，且 6 个回调均为具名顶层函数（不引入隐式闭包状态）。
5. **FC-5 AST 消费点 100% 完备搬迁（系统清点 `core/ast.ts` 全部 `Expr` / `Coercion` / `Stmt`）：**
   - **`Expr` 29 种**（`core/ast.ts:401-430`）在 `emit_expr.ts#emitExprRaw` 的 `switch (e.kind)` 全量保留，零遗漏、零默认静默放行（`AwaitExpr`/`SpinExpr`/`ErrorExpr` 继续抛 `C99UnsupportedError` / `C99CodegenError`）：`LiteralExpr`, `IdentExpr`, `SelfExpr`, `ResultExpr`, `NullExpr`, `OldExpr`, `OwnExpr`, `UnaryExpr`, `BinaryExpr`, `IsTestExpr`, `DivergeExpr`, `FieldExpr`, `OptChainExpr`, `IndexExpr`, `CastExpr`, `TypeQueryExpr`, `PropagateExpr`, `CatchExpr`, `IfExpr`, `MatchExpr`, `ConstructExpr`, `ArrayLitExpr`, `TupleExpr`, `NewExpr`, `ClosureExpr`, `CallExpr`, `AwaitExpr`, `SpinExpr`, `ErrorExpr`；
   - **`Coercion` 8 种**（`core/ast.ts:47-63`）在 `emit_coerce.ts#applyCoercions` 的 `switch (c.kind)` 全量保留：`NumWiden`, `LitWiden`, `NullLift`, `ResultLift`, `ToDyn`, `ToHeapDyn`, `HeapUnbox`, `RcheckGuard`；
   - **`Stmt` 17 种**（`core/ast.ts:734-751`）在 `emit_stmt.ts#emitStmt` 的 `switch (s.kind)` 全量保留：`AnnotatedStmt`, `ValStmt`, `VarStmt`, `AssignStmt`, `GuardStmt`, `WhileStmt`, `ForStmt`, `ReturnStmt`, `RaiseStmt`, `BreakStmt`, `ContinueStmt`, `DropStmt`, `UncheckStmt`, `MaskStmt`, `ExprStmt`, `RcheckStmt`, `YieldStmt`；
   - `emitCallExprInner`（`emit_call.ts`）全部调用路径（局部闭包变量、`ok`/`err`、`__jn_mem_*`、`Type.assoc()`、实例方法、内建自由/静态/实例、枚举/错误变体构造、间接调用、命名参数重排）与 `emitExprWithArenaParent`（`emit_expr.ts`）Arena 借用父链求值顺序完全不变。
6. **FC-6 零模块级可变状态与补丁指标守恒（`E37` + `patch_census.py`）：**
   - `backend/c99/*.ts` 全部 16 文件模块级可变状态 = **0**；`node tools/state_guard.ts` 维持 `src 扫描 9 项（登记 9 项：复位 6、豁免 3）`；
   - `python3 docs/tests/patch_census.py compiler <BASE>/compiler` 自动覆盖全部 16 个 `backend/c99/*.ts` 文件，且合计 7 项指标（`S/F/T/R/W/K/G`）增量全为 `0`。
7. **FC-7 `E43` 导入方向守卫与 `E49 T14` `cConstPtr` 守卫全量覆盖：**
   - `node tools/lower_import_guard.ts` 扫描文件数由 44 增至 **48**（覆盖 4 个新建 `backend/c99/*.ts`），**0 违规**，自检 40/40 通过；
   - `E49`（`c99_abi_lower_tests.ts` `T14`）自动扫描全部 16 个 `backend/c99/*.ts`，`offenders = []`、`reparse = []`，全项通过。
8. **FC-8 零 `--emit-c` 语义差异与零诊断漂移：**
   - `benchmarks/seed_10` 全部 `B01`～`B10`（64 位 + 32 位）与核心 C99 用例 `BASE` vs `CUR` `--emit-c` 产物逐字节 **0 diff**；
   - `impact_scan` 四类差异全 **`0`**；
   - `node tools/orchestrator.ts verify` 全量 `E1`–`E50`（**50 / 50**）+ `preflight` + `docs_audit` 通过（含 `E48`、`E49` 全项、`E50` Clang + GCC）。
9. **FC-9 架构图纸同步：**
   - `docs/rules/compiler_architecture_guide.md` §1、§2.7、§5 坑 9 按提交态实测刷新（16 模块清单、实测行数、“0 值循环”、`FFI-4`/`P-06 v2`/`P39-1`/`FFI-3` 预留 Seam），`docs_audit.ts` 0 断链。
10. **FC-10 并行零冲突硬边界：**
    - `git diff --name-only develop...HEAD` 硬断言 **0 个文件**落在 `tools/`、`.agents/`、`library/`、`runtime/c99/`、`compiler/src/backend/lower/`、`compiler/src/backend/js/`、`compiler/src/verify/`、`compiler/src/sema/`、`docs/ledger/`。

---

## 7. 探针维度、撤回变异与新种子 Fuzz 规划

1. **导出副本全量门禁与 `--emit-c` 零差异验证**：
   - 实施期 G4 经 `node tools/orchestrator.ts verify` 运行 `preflight` + `impact_scan` + `regress`（`E1`–`E50` 50/50）+ `--catalog` + `docs_audit`；
   - 另在 `/tmp` `BASE` vs `CUR` 导出副本上执行 §5 的 `B01`～`B10`（64/32 位）与核心 C99 套件 `--emit-c` 逐字节零 diff 核验及 `docs/tests/2026-12-10_ref3_c99_audit/audit.ts` 审计。
2. **撤回变异自证（`/tmp` 导出副本，4 刀）**：
   - **刀 1（`emit_coerce.ts`）**：临时破坏 `applyCoercions` 中 `NullLift` 或 `ToDyn` 分支 → `E49` / `E50` 精准变红；
   - **刀 2（`emit_call.ts` / `emit_agg.ts`）**：临时破坏 `emit_call.ts` 中 `emitMonoFnCall` 或 `emit_agg.ts` 中 `emitConstructExpr` 的发射路径 → `E49` / `E50` 精准变红；
   - **刀 3（`backend/c99/` 环检测与 `E43` 守卫）**：① 在 `emit_domains.ts` 临时重新引入 `import { emitBlock } from "./emit_stmt.ts"` → `audit.ts` TS AST 环检测精准变红；② 在 `emit_call.ts` 临时加入 `import { checkOwnership } from "../../verify/ownership_checker.ts"` → `E43`（`lower_import_guard.ts`）精准变红；
   - **刀 4（`context.ts` `C99EmitOps` 失败关闭）**：临时构造不传 `emitOps` 的 `C99CodegenCtx` 并访问 `ctx.emitOps` → 断言精准抛出 `C99CodegenError`（`code === "EMIT_OPS_UNBOUND"`）。
3. **新种子 `fuzz` 规划（编排批次专属号段）**：
   - 本批次 `docs/orchestrator/batches/B-20261210-ref-c99-lower/fuzz_seeds.json` 号段为 `[246930000, 246931000)`，当前 `allocations: []`；经核对全局 `docs/tests/fuzz_seeds.json`（`historical_used_seeds` 与 `allocations`）无碰撞。
   - 实施阶段拟顺序分配 **`246930000`**（`phase: "IMPLEMENTING"`）追加至本批次 `fuzz_seeds.json`，实跑 `node tools/fuzz.ts --n 3000 --seed 246930000 --show 0`，目标健全性缺陷 `0 / 0`、审计缺陷 `0`（目标值，待实测）；**严禁修改全局 `docs/tests/fuzz_seeds.json`**。

---

## 8. 影响面预测（`impact-predict`）

本单为纯结构重构，严格要求 0 行为变化、0 诊断变化，全仓语料预期变化全为空：

```json impact-predict
{
  "expected_new_reject": [],
  "expected_new_accept": [],
  "expected_other_change": []
}
```

---

## 待用户裁定项

无。

---

## 请验收线确认项

1. **采用“`emit_common.ts`（底层共享清理与值辅助）+ `C99EmitOps`（`context.ts` 6 回调只读注入表）”组合破环方案**：
   - **依据**：交接单明确给出“将 `emit_domains.ts` 依赖的底层辅助（如 `emitScopeExitDrops`）下沉至公共低层模块（如拟新建的 `emit_common.ts`）或经 `C99CodegenCtx` 显式注入只读发射回调表”两条可选/可组合路径。经 `4860e3a2` TS AST 实测，仅靠 `emit_common.ts` 可切断 `emit_domains -> emit_stmt` 及 18/24 处 `emit_expr -> emit_stmt` 边，但表达式与语句间仍存在 3 处语法互递归（`emitBlock`/`emitDivergeJump`/`emitClosureBodyDef`）以及拆出 `emit_coerce`/`emit_call`/`emit_agg` 后对 `emitExpr`/`emitExprWithArenaParent`/`emitIdentExpr` 的递归回调。二者结合后，`C99EmitOps` 仅含 6 个只读函数指针、存为 `private readonly boundEmitOps`（`K` 增量 = 0、`E37` 增量 = 0、未注入抛 `EMIT_OPS_UNBOUND`），可令 `backend/c99/` 全部 16 文件达成 **0 值循环且 0 类型循环** 的严格分层 DAG。请确认此组合方案。
2. **层序安排：`emit_call.ts`（L8）位于 `emit_agg.ts`（L9）之下，且 `emitPropagateExpr` / `emitCatchExpr` 留于 `emit_expr.ts`（L10）**：
   - **依据**：① `emitFieldExpr` 调用 `emitNamedFnValue`、`emitIndexExpr` 调用 `emitUserOperatorCall`，而 `emitEnumTupleConstruct`/`emitErrorTupleConstruct` 仅被 `emitCallExprInner` 调用且依赖 `emitSingleCallArg`；将 `emitEnumTupleConstruct`/`emitErrorTupleConstruct` 留于 `emit_call.ts` 并令 `emit_agg.ts` 位于 `emit_call.ts` 之上，可消除全部 `emit_call -> emit_agg` 反向边，无需向 `C99EmitOps` 多增回调，且拆后 4 目标文件体量均在 ≤ 1,600 行内（`emit_coerce` ~610L、`emit_agg` ~1,130L、`emit_expr` ~1,490L、`emit_call` ~1,520L）。② `emitPropagateExpr`/`emitCatchExpr` 属控制流/早退表达式，留于 `emit_expr.ts` 后 `makeDomainExprBridge` 保持 `emit_expr.ts` 内部私有，避免 `context.ts` 引入 `DomainExprBridge` 产生类型循环。请确认此边界划分。
3. **移除既有 `emit_expr.ts:165` `export type { EmittedVal } from "./context.ts"`，保留 `context.ts:197` 与 `index.ts:38-62` 既有对外导出**：
   - **依据**：交接单要求“不留 `export ... from` 死转发壳（`backend/c99/index.ts` 对外稳定 API 保持签名不变）”。`emit_expr.ts:165` 唯一消费方为 `emit_stmt.ts:89`，改为直接从 `./context.ts` 导入后即可清理该转发壳；`context.ts:197` 的 `export { cConstPtr } from "../lower/layout.ts"` 被 `tests/lower/c99_abi_lower_tests.ts:17` 直接导入（D436 契约），原样保留。请确认。
4. **实施期在 `docs/tests/2026-12-10_ref3_c99_audit/audit.ts` 落盘可复现 TS AST 审计脚本**：
   - **依据**：复刻刚验收范式 `Ref-2`（`docs/tests/2026-12-10_ref2_ownership_audit/audit.ts`），既便于 G4 与验收线复核 FC-1～FC-4，又严格遵守不触碰并行禁区 `tools/` 的红线。请确认。

---

## 需留意事项（告知）

1. **现有 4 项守卫已全部按目录动态覆盖 `backend/c99/`**：实测 `lower_import_guard.ts:447`（`E43`）、`c99_abi_lower_tests.ts:1575`（`E49 T14`）、`patch_census.py:28` 与 `state_guard.ts`（`E37`）均动态扫描 `backend/c99/*.ts`，新建 4 个子模块无需改动 `tools/` 或 `docs/tests/patch_census.py` 即自动全量受守，天然满足与并行批 `B-20261210-std-found-3-5` 的零冲突隔离。
2. **CLI `jenny test --backend=c99 --emit-c=<dir>` 行为备忘**：基线探针实测 `jenny_cli.ts:1086-1088` 在未传 `-o` 时会将二进制输出到 `emitCDir` 并于运行结束 `rmSync(dirname(binaryPath))` 一并删除 `--emit-c` 目录；本单严禁修改 `jenny_cli.ts`，因此 §5 的 CLI 落盘比对固定显式传 `-o <tmpbin>`，主力零 diff 核验则直接调用 `generateC99Program` 在内存中比对全部 `.c`/`.h` 产物（覆盖 64/32 位）。
3. **既有无调用方内部函数 `findMonoMethod`（`emit_expr.ts:4918`, 14L）**：全仓 grep 实测无调用点；按纯结构重构“零行为改动”原则，拟随 `tryFindMonoMethod` 一并迁入 `emit_call.ts` 保留原样（如验收线在 `step0_notes` 指示删除再删）。
4. **`compiler_architecture_guide.md` §5 坑 9 顺带清理已过期备注**：`compiler_architecture_guide.md:252` 括号里除 `c99/emit_{expr,stmt,domains}` 三角值循环外，还残留已在 `Std-Found-2a` 退役的 `在用 TEMP(T21)` 字样，实施期刷新 §5 坑 9 时将按基线实情一并修正（仅保留 `lower/` 4 个超长单函数待 `Ref-4b`）。

---

## 流程摩擦

无。

---

## 9. 实施记录与提交态自检实测（G4，实现提交 `3b0c6fe2`）

### 9.1 交付文件与实测规模（`3b0c6fe2`）

按第 0 步核对补充落实 `C99EmitOps` 签名纠正（`emitExpr` 7 参、`emitExprWithArenaParent` 5 参及 `{ val, arenaRole, arenaInPlace }` 返回结构，`context.ts` 仅 `import type { ArenaGetParent, ArenaGetRole }` 自 `core/arena_access.ts`，零兄弟导入），全部 16 个 `backend/c99/*.ts` 合计 18,244 行（本次改动/新建 12 文件如下）：

| 文件 | 实测行数 | 角色说明 |
| :--- | --: | :--- |
| `compiler/src/backend/c99/context.ts` | 1,665 | L1：新增 `C99EmitOps`（`:502`，6 只读回调逐字对齐现行签名）、`private readonly boundEmitOps`（`:654`，不增 `K`）、失败关闭 `get emitOps()`（`:659`，未绑定抛 `EMIT_OPS_UNBOUND`）与可选 3 参构造；保留 `:197` `cConstPtr` |
| `compiler/src/backend/c99/emit_common.ts` | 757 | L5（新建）：承接原 `emit_stmt.ts` 4 个帧槽清理/守卫函数（`emitScopeExitDrops` `:52`、`emitTempDropsSince` `:97`、`emitArenaTempGuardDropsSince` `:128`、`promoteEscapingArenaViewGuards` `:145`）+ 原 `emit_expr.ts` 31 项低层值/类型/不变式辅助 |
| `compiler/src/backend/c99/emit_domains.ts` | 967 | L6：`:43` `emitScopeExitDrops` 导入由 `./emit_stmt.ts` 改指 `./emit_common.ts`（+1/-1 行），彻底切断 `emit_domains -> emit_stmt` |
| `compiler/src/backend/c99/emit_coerce.ts` | **566** | L7（新建，**≤ 1,600L**）：6 项转换/转型函数（`emitResultConvertExpr` `:53`、`coerceValToExpected` `:116`、`applyCoercions` `:219` 全部 8 类 `Coercion`、`emitOwnUnboxHeap`、`emitOwnExpr`、`emitCastExpr`） |
| `compiler/src/backend/c99/emit_call.ts` | **1,500** | L8（新建，**≤ 1,600L**）：19 项调用/闭包/算符函数（`emitUserOperatorCall` `:218`、`emitClosureExpr` `:290`、`emitCallExpr` `:619`、原样保留 `findMonoMethod`；**预留 `FFI-4` 与 `P-06 v2` Seam**） |
| `compiler/src/backend/c99/emit_agg.ts` | **1,113** | L9（新建，**≤ 1,600L**）：8 项聚合构造与成员访问函数（`emitFieldExpr` `:128`、`emitOptChainExpr`、`emitIndexExpr` `:547`、`emitConstructExpr` `:766`、数组/元组/错误记录；**预留 `P39-1` 与 `FFI-3` Seam**） |
| `compiler/src/backend/c99/emit_expr.ts` | **1,483** | L10（瘦身，5,052L → 1,483L，**≤ 1,600L**）：18 项轻量主分派与标量/短路/控制流函数（`emitExprWithArenaParent` `:147`、`emitExpr` `:197`、`emitExprRaw` 全部 29 类 `Expr`、`emitCheckedBinaryOp` `:804`、`if`/`match`/`catch`/`?`/`new`）；删除原 `:165` `export type { EmittedVal }` 转发壳 |
| `compiler/src/backend/c99/emit_stmt.ts` | 2,963 | L11（3,083L → 2,963L）：移出 4 清理函数至 `emit_common.ts`，导入直指直接定义模块（`type EmittedVal` 直引 `context.ts`），新增纯工厂 `createC99EmitOps()`（`:2954`） |
| `compiler/src/backend/c99/index.ts` | 174 | L12：`:80` `generateC99Program` 注入 `createC99EmitOps()`；对外公开导出签名 100% 不变 |
| `docs/rules/compiler_architecture_guide.md` | 256 | 刷新 §1 图、§2.7（16 模块清单与实测行数、0 值循环与扩展 Seam）、§5 坑 9（移除已消除的 C99 三角值循环与已退役 `TEMP(T21)` 备注） |
| `docs/tests/2026-12-10_ref3_c99_audit/audit.ts` | 288 | 可复现 TS AST 结构审计脚本（硬断言 FC-1～FC-5；G2 先跑红 10 FAIL / 4 PASS → 实现后 14/14 PASS） |
| `docs/orchestrator/batches/B-20261210-ref-c99-lower/fuzz_seeds.json` | 16 | 追加登记本批次首号 `246930000`（`phase: "IMPLEMENTING"`），未触碰全局 `docs/tests/fuzz_seeds.json` |

### 9.2 提交态全量门禁与专检实测（`3b0c6fe2`）

| 门禁 / 专检 | 实测结果 |
| :--- | :--- |
| **`node tools/orchestrator.ts verify`** | ✅ **通过**（提交 `3b0c6fe2`，耗时 **437.2s**，已由主控入账）：`preflight` 通过、`impact_scan` 四类差异全 **`0`**、`regress` **`50 / 50`**（含 `E43`/`E48`/`E49`/`E50` Clang + GCC）、`regress --catalog` 一致、`patch_census` 全表 **`S=98 F=41 T=5 R=214 W=161 K=32 G=13`（7 项全 `+0`）** |
| **`tsc -p .`（`npm run typecheck`）** | ✅ 0 错误 |
| **`audit.ts`（FC-1 ～ FC-5）** | ✅ **14 / 14 全部通过**（4 目标文件 566/1,500/1,113/1,483L 均 ≤ 1,600L、7 发射文件 0 `export ... from`、`DUPLICATES=0`、全仓值循环 SCC 恰为 1 仅 `call_sig <-> synth`、`backend/c99/` 值导入与全导入均 0 SCC、`upward=0`、`C99EmitOps` 6 项只读、`Expr 29 / Coercion 8 / Stmt 17` 完备） |
| **`E37` 全局状态守卫（`state_guard.ts`）** | ✅ `src` 扫描 **9 项**（登记 9 项：复位 6、豁免 3），`runtime` 0 项，自检 27/27 通过（`backend/c99/` 保持 0 模块级可变状态） |
| **`E43` 导入方向守卫（`lower_import_guard.ts`）** | ✅ 扫描 **48 个文件**（原 44 → 48，自动纳入 4 个新建 `backend/c99/*.ts`），**0 违规**（白名单 2/2），规则自检 **40 / 40** 通过 |
| **`E49`（`c99_abi_lower_tests.ts`）** | ✅ **16 / 16 全部通过**（含 `T09`～`T16` 及 `T14` `cConstPtr` 全目录扫描 16 文件零违规） |
| **零 `--emit-c` 语义差异（`BASE=develop` vs `CUR=3b0c6fe2` 导出副本）** | ✅ **22 组（154 个生成 `.c`/`.h` 文本）+ 3 组 CLI `--emit-c` 目录（`B01`/`B05`/`B10` 配 `-o`）全部逐字节 `0` diff**：覆盖 `benchmarks/seed_10` 全 10 例（`B01`～`B10`）× 64/32 位（20 组）+ 覆盖全部 4 拆出模块与域的综合程序 `synth_all4` × 64/32 位（2 组） |
| **新种子 `fuzz`（批次表种子 `246930000`，导出副本）** | ✅ `node tools/fuzz.ts --n 3000 --seed 246930000 --show 0`：2,002 变异体（跳过 998），参考执行 172,027 步，接受 300 / 拒绝 1,702，**健全性缺陷 `0`（内存）/ `0`（类型）**、**审计缺陷 `0`**、不可达变多 `0` |
| **`docs_audit.ts`** | ✅ 失效链接 0 个（272 个文件） |

### 9.3 撤回变异与失败关闭自证（`/tmp` 导出副本，6 项全验）

| 刀号 | 变异位置与手法 | 门禁实测响应 | 结论 |
| :---: | :--- | :--- | :---: |
| **M1** | `backend/c99/emit_coerce.ts` `applyCoercions` 短路 `case "ToDyn"`（直接 `break`） | `tests/c99/core_tests.ts`：`12 / 13`（`FAIL C06_traits_dyn_vtable_and_closures`：`MISSING_TODYN_COERCION`），`exit=1` | ✅ 精准变红 |
| **M2a** | `backend/c99/emit_call.ts` `emitMonoFnCall` 将调用串替换为 `/*MUT*/0` | `tests/c99/core_tests.ts`：`3 / 13`（10 项失败），`exit=1` | ✅ 精准变红 |
| **M2b** | `backend/c99/emit_agg.ts` `emitConstructExpr` 跳过结构体字段赋值发射 | `tests/c99/core_tests.ts`：`6 / 13`（7 项失败，`C02`/`C03`/`C04` 等），`exit=1` | ✅ 精准变红 |
| **M3a** | `backend/c99/emit_domains.ts` 顶部临时新增反向导入 `import { emitBlock } from "./emit_stmt.ts"` | `audit.ts`：`FAIL FC-2a/2b/2c/2d`（检出 6 文件循环 SCC 与 `upward=emit_domains.ts(L6) -> emit_stmt.ts(L11)`），`exit=1` | ✅ 精准变红 |
| **M3b** | `backend/c99/emit_call.ts` 顶部临时新增 `import { checkOwnership } from "../../verify/ownership_checker.ts"` | `lower_import_guard.ts`（`E43`）：`src/backend/c99/emit_call.ts:1 -> ../../verify/ownership_checker.ts（规则：backend/c99/ 禁止导入 verify/（零白名单））`，`exit=1` | ✅ 精准变红 |
| **M4** | `/tmp` 副本临时脚本构造不传 `emitOps` 的 `C99CodegenCtx` 并访问 `ctx.emitOps` | 精准抛出 `C99CodegenError`（`code === "EMIT_OPS_UNBOUND"`） | ✅ 失败关闭 |

### 9.4 必做防线清单（FC-1 ～ FC-10）逐号回填

| 防线 | 核验位置与实测结论 | 状态 |
| :---: | :--- | :---: |
| **FC-1** | `audit.ts` FC-1a/1b 实测 7 发射文件 0 条 `export ... from`、`DUPLICATES=0`（146 项声明）；`context.ts:197` 与 `index.ts:38-62` 既有对外导出原样保留 | ✅ |
| **FC-2** | `audit.ts` FC-2a/2b/2c/2d 实测全仓值循环 SCC 恰为 1（仅 `verify/decl_check/{call_sig,synth}.ts`）、`backend/c99/` 值导入与全导入均 0 SCC、16 文件 `upward=0`；M3a 撤回变异精准变红 | ✅ |
| **FC-3** | `wc -l` 实测：`emit_coerce.ts` 566L、`emit_call.ts` 1,500L、`emit_agg.ts` 1,113L、`emit_expr.ts` 1,483L（及 `emit_common.ts` 757L），全部 ≤ 1,600 行 | ✅ |
| **FC-4** | `context.ts:502-540` 定义 6 项只读 `C99EmitOps`、`:654` `private readonly boundEmitOps`、`:659-666` 未绑定抛 `EMIT_OPS_UNBOUND`；`index.ts:80` 注入 `emit_stmt.ts:2954` `createC99EmitOps()`；M4 实测失败关闭 | ✅ |
| **FC-5** | `audit.ts` FC-5a/5b/5c 实测 `emit_expr.ts#emitExprRaw` 29 种 `Expr`、`emit_coerce.ts#applyCoercions` 8 种 `Coercion`、`emit_stmt.ts#emitStmt` 17 种 `Stmt` 全量完备 | ✅ |
| **FC-6** | `state_guard.ts` 9/9（`backend/c99/` 0 模块级可变状态）；`patch_census.py` 全表 `S=98 F=41 T=5 R=214 W=161 K=32 G=13`（7 项全 `+0`） | ✅ |
| **FC-7** | `lower_import_guard.ts` 扫描 48 文件 0 违规（40/40 自检，M3b 精准变红）；`E49 T14` 扫描全部 16 文件 0 违规（`c99_abi_lower_tests` 16/16） | ✅ |
| **FC-8** | `BASE=develop` vs `CUR=3b0c6fe2` `B01`～`B10`（64/32 位）+ `synth_all4`（64/32 位）+ 3 组 CLI `--emit-c` 目录逐字节 **0 diff**；`impact_scan` 四类全 **0**；`orchestrator.ts verify` **50/50** | ✅ |
| **FC-9** | `docs/rules/compiler_architecture_guide.md` §1、§2.7、§5 坑 9 按提交态实测刷新；`docs_audit.ts` 0 断链（272 文件） | ✅ |
| **FC-10** | `git diff --name-only develop...3b0c6fe2` 实测 **0 个文件**命中 `tools/`、`.agents/`、`library/`、`runtime/c99/`、`compiler/src/backend/lower/`、`compiler/src/backend/js/`、`compiler/src/verify/`、`compiler/src/sema/`、`docs/ledger/` | ✅ |

### 9.5 修法性质、台账与交接

- **修法性质汇总**：纯结构重构 **根本解决 2 项**（`backend/c99/emit_expr.ts` 拆薄为 4 目标模块 + `emit_common.ts`/`C99EmitOps` 彻底打破 `emit_{domains,expr,stmt}` 三角值循环）；补丁 0 项；临时措施 0 项（无新登记、无待退役）。
- **台账与提案**：无需更新台账（本单为纯结构重构，交接单未点名任何 `D/T/G` 台账编号，且 `docs/ledger/` 属并行禁区）；无落地提案。
- **没做 / 交接**：交接单全部 7 项完成标准与第 0 步核对补充全部条目均已落实，无遗留项；提交态自检全部通过，交 `claude-acceptance` 独立验收。
