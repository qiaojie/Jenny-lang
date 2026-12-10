# T-20261210-ref-4b-lower-mega-fns 任务日志与第 0 步结构设计卡

- **任务 ID：** `T-20261210-ref-4b-lower-mega-fns`（`Ref-4b`：拆解 `backend/lower/` 4 个巨型闭包函数，单函数 ≤ 500 行，不动 `arena_elide.ts`）
- **批次与分支：** 批次 [`B-20261210-ref-c99-lower`](../../orchestrator/batches/B-20261210-ref-c99-lower/plan.md) · 分支 `orch/T-20261210-ref-4b-lower-mega-fns`（对照基准 `develop`）
- **交接单：** [`docs/handoff/T-20261210-ref-4b-lower-mega-fns.md`](../../handoff/T-20261210-ref-4b-lower-mega-fns.md)
- **上位计划：** [`docs/plan/archive/2026-12-09_compiler_refactoring_and_v0_3_mine_clearing_plan.md`](../../plan/archive/2026-12-09_compiler_refactoring_and_v0_3_mine_clearing_plan.md) §1.2（铁律 1～2）、§4.8、附录 A.2-1 / A.3-8
- **同类范式与合规依据：** [`T-20261210-ref-3-c99-emit-expr-split.md`](./T-20261210-ref-3-c99-emit-expr-split.md)、[`implementation_sop.md`](../../rules/implementation_sop.md) §4.1、§4.2、§4.3、§5 G4、[`compiler_architecture_guide.md`](../../rules/compiler_architecture_guide.md) §1、§2.5、§5 坑 9
- **状态：** 🔎 自检通过，待独立验收（实现提交 `0dba3697`）

---

## 1. 基准实测与现状断言（SOP §4.2 第 1 项）

### 1.1 运行环境、基线哈希与门禁基线

运行环境实测：`Linux 7.0.0-44-generic aarch64` · `node v26.12.1` · `tsc Version 5.9.2`。

在仓库根与 `compiler/` 执行以下命令取得基线实测（`HEAD = 83ebc430`，工作区干净）：

```bash
git rev-parse --short HEAD && git status --short \
  && wc -l -c compiler/src/backend/lower/*.ts \
  && python3 docs/tests/patch_census.py compiler | grep -E '文件|:--|backend/lower|合计' \
  && (cd compiler && node tools/state_guard.ts && node tools/lower_import_guard.ts)
```

实测结果：

| 指标 | 基线（`83ebc430`）实测 |
| :--- | :--- |
| `backend/lower/` 规模 | 8 文件合计 **9,933 行（`wc -l`）/ 393,176 字节**：`mono.ts` **2,297L**、`gc_guards.ts` **1,985L**、`gc_roots.ts` **1,518L**、`layout.ts` **1,276L**、`cleanup.ts` 1,197L、`gc_typeinfo.ts` 712L、`index.ts` 599L、`abi.ts` 349L |
| `patch_census.py` 基线 | `backend/lower/mono.ts`: `S=3, F=2, T=0, R=0, W=6, K=0, G=0`<br>`backend/lower/gc_roots.ts`: `S=6, F=2, T=2, R=0, W=5, K=0, G=0`<br>`backend/lower/gc_guards.ts`: `S=7, F=3, T=0, R=0, W=5, K=0, G=1`<br>`backend/lower/layout.ts`: `S=0, F=0, T=0, R=0, W=2, K=0, G=0`<br>其余 4 文件：`abi.ts` 全 `0`、`cleanup.ts` `S=6 F=2 W=4 K=3`、`gc_typeinfo.ts` `W=3`、`index.ts` `W=1`<br>全表合计：`S=98, F=41, T=5, R=214, W=161, K=32, G=13` |
| 全仓 `compiler/src/` TS AST 真实值循环 | **1 处**（Tarjan SCC 实测）：仅 `["verify/decl_check/call_sig.ts", "verify/decl_check/synth.ts"]`；`backend/lower/` **0 值循环、0 类型循环** |
| `E37`（`tools/state_guard.ts`） | `src` 扫描 **9 项**（登记 9 项：复位 6、豁免 3），`runtime` 0 项，自检 27/27 通过；`backend/lower/` 模块级可变状态为 **0 项** |
| `E43`（`tools/lower_import_guard.ts`） | 扫描 **48 个文件**，**0 违规**（白名单 2/2），规则自检 40/40 通过；`collectManagedFiles` (`:446`) 递归扫 `src/backend/lower/` |

### 1.2 TS AST 实测：8 文件函数长度分布与 4 目标巨型函数内嵌闭包/捕获状态清单

在 `83ebc430` 上使用项目自带 `typescript` 解析 `compiler/src/backend/lower/*.ts` 全部 8 个文件，实测每个文件的最大函数及所有超过或贴近 500 行的顶层/内嵌函数如下：

| 文件 | 总行数（`wc -l`） | 函数总数 | 超过 500 行函数数 | 关键函数实测（含精确行号） | 是否本单拆解 |
| :--- | --: | --: | --: | :--- | :---: |
| [`mono.ts`](../../../compiler/src/backend/lower/mono.ts) | 2,297 | 86 | **2** | **`collectMonoProgram` 1,701L**（`:463-2163`，depth=0）<br>**`scanExpr` 626L**（`:1380-2005`，depth=1，内嵌于 `collectMonoProgram`） | **是** |
| [`gc_roots.ts`](../../../compiler/src/backend/lower/gc_roots.ts) | 1,518 | 52 | **2** | **`lowerModuleRoots` 1,258L**（`:261-1518`，depth=0）<br>**`lowerUnit` 1,109L**（`:315-1423`，depth=1）<br>⚠️ `walkExpr` **497L**（`:607-1103`，depth=2，贴近 500L 红线，一并拆细）<br>`walkStmt` 277L（`:1118-1394`，depth=2） | **是** |
| [`gc_guards.ts`](../../../compiler/src/backend/lower/gc_guards.ts) | 1,985 | 85 | **2** | **`analyzeGcGuards` 890L**（`:1096-1985`，depth=0）<br>**`analyzeBody` 660L**（`:1245-1904`，depth=1）<br>`walkExpr` 368L（`:1339-1706`，depth=2）、`walkStmt` 188L（`:1708-1895`，depth=2） | **是** |
| [`layout.ts`](../../../compiler/src/backend/lower/layout.ts) | 1,276 | 26 | **1** | **`LayoutRegistry.lowerInternal` 759L**（`:370-1128`，depth=0，含 726L `switch (t.kind)`） | **是** |
| `gc_typeinfo.ts` | 712 | 35 | 0 | `createGcTypeInfoRegistry` 450L（`:263-712`） | 不改 |
| `cleanup.ts` | 1,197 | 41 | 0 | `walkExpr` 227L（`:816-1042`） | 不改 |
| `index.ts` | 599 | 15 | 0 | `buildLowerGcInput` 177L（`:296-472`） | 不改 |
| `abi.ts` | 349 | 12 | 0 | `lowerParamAbi` 83L（`:96-178`） | 不改 |

#### 4 个巨型函数内嵌闭包与捕获外层状态实测清单

1. **`mono.ts#collectMonoProgram`（`:463-2163`, 1,701L）**：
   - **直接局部变量（41 个）**：
     - 只读配置（5）：`maxDepth` (`:464`)、`maxPerDecl` (`:465`)、`maxTotal` (`:466`)、`headKey` (`:468`)、`implMatchOpts` (`:843`)；
     - 声明索引（9）：`fnDecls` (`:469`)、`fnModKeys` (`:470`)、`traits` (`:471`)、`impls` (`:472`)、`inherentMethods` (`:473`)、`traitImpls` (`:474`)、`errorDecls` (`:475`)、`operatorIndex` (`:561`)、`traitSuperMap` (`:622`)；
     - 单态输出与迭代工作表（14）：`layoutRegistry` (`:609`)、`mangler` (`:613`)、`fnMap` (`:615`)、`operatorFns` (`:616`)、`structMap` (`:617`)、`enumMap` (`:618`)、`derivedMap` (`:619`)、`vtableMap` (`:620`)、`reachableDynTraits` (`:621`)、`reachableErrors` (`:628`)、`declCounts` (`:629`)、`totalInstCount` (`:630`)、`queue` (`:632`)、`queuedKeys` (`:633`)；
     - 裁剪使用标志（9）：`usesFrameStack` (`:477`)、`usesArena` (`:478`)、`usesHandle` (`:479`)、`usesGc` (`:480`)、`hasExportC` (`:481`)、`hasImportC` (`:482`)、`hasThreadEnter` (`:483`)、`hasAsyncOrConcurrency` (`:484`)、`hasTlsOrShared` (`:485`)；
     - 仅单阶段使用的纯局部变量（4，拆后下沉至对应阶段函数内部、**不进 `MonoCtx`**）：`bpOpStubs` (`:560`)、`includePub` (`:1296`)、`head` (`:2084`)、`errorRegistry` (`:2138`)。
   - **内嵌闭包（17 个）**：`pushOpCand` (7L, `:562-568`)、`recordDynTraitKey` (5L, `:623-627`)、`bumpLimit` (26L, `:635-660`)、`scanTypeForUsage` (56L, `:662-717`)、`recordTypeInstance` (123L, `:719-841`)、`bindImplTypeParams` (28L, `:851-878`)、`pickMatchingImpl` (7L, `:880-886`)、`enqueueUserDropIfAny` (15L, `:888-902`)、`enqueueFn` (83L, `:904-986`)、`resolveAndEnqueueOperator` (71L, `:988-1058`)、`recordDerivedTrait` (129L, `:1060-1188`)、`recordVTable` (104L, `:1190-1293`)、`peelExpectedForValue` (19L, `:1346-1364`)、`refineExpectedNominal` (13L, `:1366-1378`)、**`scanExpr` (626L, `:1380-2005`；含 `CallExpr` 215L 与 `ConstructExpr` 127L)**、`scanStmt` (70L, `:2007-2076`)、`scanBlock` (4L, `:2078-2081`)。

2. **`gc_roots.ts#lowerModuleRoots`（`:261-1518`, 1,258L）**：
   - **外层共享状态（4 + `input`）**：`fnPlans` (`:262`)、`defaultMethodPlans` (`:263`)、`defaultMethodClosurePlans` (`:264`)、`manualEqOrd` (`:265`)。
   - **外层内嵌闭包（2 个）**：`makeGuardCtx` (43L, `:271-313`)、**`lowerUnit` (1,109L, `:315-1423`)**。
   - **`lowerUnit` 内层状态（14 个）**：`allTps` (`:348`)、`directSlots` (`:349`)、`compositeRoots` (`:350`)、`tempRootByExpr` (`:351`)、`ownConsumedArgExprs` (`:352`)、`safepoints` (`:353`)、`nullifyPoints` (`:354`)、`typeScopes` (`:356`)、`slotScopes` (`:357`)、`dropScopes` (`:358`)、`returnTransitRoot` (`:432`)、`ctx` (`:438`)、`tempSeq` (`:564`)，加外层入参（`planKey`, `fnName`, `curFnDecl`, `implTps`, `implSelf`, `ownerImpl`, `traitTps`, `traitArgs`）。
   - **`lowerUnit` 内嵌闭包（14 个）**：`substUnitType` (7L, `:340-346`)、`lookupSlot` (7L, `:360-366`)、`allocDirect` (12L, `:368-379`)、`allocComposite` (11L, `:381-391`)、`allocForType` (21L, `:394-414`)、`mayHitSafepoint` (77L, `:456-532`)、`stmtMayHitSafepoint` (26L, `:534-559`)、`blockMayHitSafepoint` (2L, `:561-562`)、`ensureTempRoot` (10L, `:565-574`)、`recordPatternHostOwnMove` (19L, `:577-595`)、`checkMemberListCtorFields` (9L, `:597-605`)、**`walkExpr` (497L, `:607-1103`；含 `ClosureExpr` 93L、`IfExpr` 53L、`CallExpr` 49L、`NewExpr` 46L、`MatchExpr` 41L、`ConstructExpr` 40L)**、`emitScopeDropSafepoints` (12L, `:1105-1116`)、`walkStmt` (277L, `:1118-1394`)、`walkBlock` (4L, `:1396-1399`)。

3. **`gc_guards.ts#analyzeGcGuards`（`:1096-1985`, 890L）**：
   - **外层共享状态（7 + `input`）**：`allSites` (`:1100`)、`manualEqOrd` (`:1101`)、`byNode` (`:1103`)、`byFn` (`:1104`)、`byDefaultMethod` (`:1105`)、`forGcIterByStmt` (`:1106`)、`matchGcAnchorByExpr` (`:1107`)；收口局部：`sortedEntries` (`:1959`)、`guardAuditReport` (`:1971`)。
   - **外层内嵌闭包（7 个）**：`recordForIter` (5L, `:1109-1113`)、`recordMatchAnchor` (5L, `:1115-1119`)、`recordSite` (19L, `:1121-1139`)、`makeCtx` (52L, `:1143-1194`)、`isPossiblyUnique` (6L, `:1196-1201`)、`emitGuard` (41L, `:1203-1243`)、**`analyzeBody` (660L, `:1245-1904`)**。
   - **`analyzeBody` 内嵌闭包（7 个）**：`emitBodyGuard` (14L, `:1260-1273`)、`checkNarrowCond` (19L, `:1280-1298`)、`checkPatBorrow` (27L, `:1300-1326`)、`isFieldFnValueCall` (10L, `:1328-1337`)、`walkExpr` (368L, `:1339-1706`；含 `CallExpr` 128L)、`walkStmt` (188L, `:1708-1895`)、`walkBlock` (4L, `:1897-1900`)。

4. **`layout.ts#LayoutRegistry.lowerInternal`（`:370-1128`, 759L）**：
   - **无内嵌闭包**；访问 `this.ctx`、`this.ptrBytes`、`this.cache`、`this.order`、`this.resolve`、`this.register`、`this.lowerInternal`；
   - 主体为 726L `switch (t.kind)`（`:402-1127`，8 个分支）：`TypeSlice` (22L)、`TypeFn` (18L)、`TypeRef` (154L)、`TypeArray` (55L)、`TypeTuple` (26L)、`TypeNullable` (59L)、`TypeResult` (57L)、`TypeName` (326L，含内建标量/容器 191L + 用户 `struct` 33L + 用户 `enum` 91L)。

---

## 2. 触点全量扫描、流水线核对与并行零冲突守界（SOP §4.2 第 2～3 项）

### 2.1 全仓检索命令与逐文件触点矩阵

使用无 `.git` 导出副本可复现的 `grep -rn` 命令在 `compiler/src`、`compiler/tests`、`compiler/tools`、`tools/` 与 `docs/tests/patch_census.py` 全量检索：

```bash
grep -rn "backend/lower" compiler/src compiler/tests compiler/tools tools/ docs/tests/patch_census.py
grep -rn -E "(\.\./lower/|lower/(mono|gc_roots|gc_guards|layout|index|abi|cleanup|gc_typeinfo))" compiler/src compiler/tests compiler/tools
grep -rn "lowerInternal\|LayoutRegistry" compiler/src compiler/tests compiler/tools
grep -rn "export.*from" compiler/src/backend/lower/
```

全部命中文件逐一核定如下（未遗漏任何命中文件）：

| 命中文件 | 命中内容与行号 | 改 / 不改 | 理由 |
| :--- | :--- | :---: | :--- |
| `compiler/src/backend/lower/mono.ts` | 2,297L 主文件，`collectMonoProgram` 1,701L / `scanExpr` 626L | **改** | 拆解 `collectMonoProgram` 为显式 `MonoCtx` 驱动的顶层阶段函数（目标最大单函数 ~265L ≤ 500L）；公开导出签名 100% 不变 |
| `compiler/src/backend/lower/gc_roots.ts` | 1,518L 主文件，`lowerModuleRoots` 1,258L / `lowerUnit` 1,109L / `walkExpr` 497L | **改** | 拆解 `lowerModuleRoots` / `lowerUnit` / `walkExpr` 为显式 `RootsModuleCtx` + `UnitRootCtx` 驱动的顶层阶段函数（目标最大单函数 ~285L ≤ 500L），预留 `P39-1` `InlineBuf` 插槽；公开导出签名 100% 不变 |
| `compiler/src/backend/lower/gc_guards.ts` | 1,985L 主文件，`analyzeGcGuards` 890L / `analyzeBody` 660L | **改** | 拆解 `analyzeGcGuards` / `analyzeBody` 为显式 `GuardAnalysisCtx` + `GuardBodyCtx` 驱动的顶层阶段函数（目标最大单函数 ~250L ≤ 500L），预留 `M0.3.3` `runGuardElisionPass` 边界；公开导出签名 100% 不变 |
| `compiler/src/backend/lower/layout.ts` | 1,276L 主文件，`LayoutRegistry.lowerInternal` 759L；`cConstPtr` (`:43`) | **改** | 将 `lowerInternal` 按类型家族拆出顶层纯布局器函数（目标最大单函数 ~195L ≤ 500L），预留 `FFI-3` `@repr(C)` `union`/位域扩展位；**原地保留 `cConstPtr` (`:43`) 与 `LayoutRegistry` 全部公开签名** |
| `docs/rules/compiler_architecture_guide.md` | §2.5 (`:142,:144,:146,:147`)、§5 坑 9 (`:256`) | **改** | 按提交态实测刷新 `backend/lower/` 4 文件行数与新地标函数清单，移除 4 处“排在 `Ref-4b` 拆解”警示及 §5 坑 9 过期备注；保留 §2.6 `:157` `arena_elide.ts` 不平移说明 |
| `docs/tests/2026-12-10_ref4b_lower_audit/audit.ts` | 拟新建（实施期） | **新建（只读审计脚本）** | 复刻 `Ref-2` / `Ref-3` 范式，提供可复现 TS AST 审计脚本，硬断言单函数 ≤ 500L、0 值循环 / 0 类型循环、AST 分支完备、无新增 `export ... from` |
| `docs/orchestrator/batches/B-20261210-ref-c99-lower/fuzz_seeds.json` | 批次种子表（现已用 `246930000`, `246930001`） | **改（实施期）** | 追加登记本单未用号 **`246930002`**（`phase: "IMPLEMENTING"`）；绝不触碰全局 `docs/tests/fuzz_seeds.json` |
| `compiler/src/backend/lower/{index,abi,cleanup,gc_typeinfo}.ts` | 其余 4 个 `backend/lower/` 模块（最大单函数 83L～450L，已全部 ≤ 500L） | **不改** | 已满足 ≤ 500L，`index.ts` 对外 re-export 签名 100% 保持不变 |
| `compiler/src/backend/js/{gen,run,arena_elide}.ts` | `gen.ts` (`:118`)、`run.ts` (`:33-34`) 仅导入 `../lower/index.ts`；`arena_elide.ts` (`:12`) 仅注释提及 | **不改** | **严守重构计划铁律 2 与并行禁区：绝不平移、绝不触碰 `backend/js/arena_elide.ts` 与 `backend/js/`** |
| `compiler/src/backend/c99/*.ts` | `context.ts` (`:68,:98,:200` `cConstPtr`)、`types.ts`、`emit_*.ts` | **不改** | 并行/范围禁区；4 目标文件及 `index.ts` 对外签名与 `cConstPtr` 路径 100% 兼容 |
| `compiler/src/jenny_cli.ts` (`:29`)、`compiler/src/sema/{type_id,type_subst,drop_eff,param_placement}.ts` | `jenny_cli.ts` 仅引 `index.ts`；`sema/*` 仅注释提及 | **不改** | 范围外 / 并行禁区，零接口变化 |
| `compiler/tests/lower/{gc_lower_tests,c99_abi_lower_tests}.ts`、`compiler/tests/c99/{p1a_lower_tests,p1b_codegen_tests}.ts` | 导入 `index.ts`/`mono.ts`/`layout.ts`；`c99_abi_lower_tests.ts:1574-1586` `T14` 扫 `backend/lower/*.ts` 并特判 `backend/lower/layout.ts` `cConstPtr` | **不改** | 同文件拆解保留全部公开导出与 `cConstPtr` 原地位置，全部测试与 `T14` 自动全绿 |
| `compiler/tools/{lower_import_guard,fuzz}.ts`、`tools/tests/{ref0_guards_test,orch_gc_fault_fuzz_test}.ts`、`tools/orchestrator/{gates,types}.ts`、`docs/tests/patch_census.py` | 守卫/工具均动态覆盖 `backend/lower/*.ts` | **不改** | 并行禁区，且同文件拆解 100% 自动处于 `E43`/`E37`/`E49 T14`/`patch_census.py` 覆盖下 |

### 2.2 全流水线平行状态表与裸名表核对（对照架构图纸 §1）

| 流水线阶段 | 与 `backend/lower/` 的数据契约 | 本单是否改契约 | 平行状态表 / 裸名表核查 |
| :--- | :--- | :---: | :--- |
| 1–4. 前端、Core 去糖、名字解析、中立 `sema/*`、`verify/*` | `backend/lower/` 仅经 `E43` 规则 1 消费 `core/`、`frontend/{span,ast_printer}.ts` 与 `LOWER_ALLOWED_SEMA_FILES` 白名单中立模块，零 `verify/` 依赖 | 否（禁触） | 无新增平行表或推导逻辑 |
| 5. 共用降级层（`backend/lower/*`） | 仅将 4 文件内部巨型闭包捕获的隐式局部状态显式化为文件内私有上下文接口（`MonoCtx` / `RootsModuleCtx`+`UnitRootCtx` / `GuardAnalysisCtx`+`GuardBodyCtx` / `LayoutFamilyEnv`），并将单阶段临时变量保留在对应函数局部 | 仅内部结构重组，对外 API 与输出严格 0 变化 | 零新平行表、零新裸名索引表（全量继续沿用 `DeclKey`/`unameOfKey`/`nomName`）、零模块级可变状态（`E37` 保持 9/9） |
| 6a–6c. `backend/js/*`、`compiler/runtime/*`、`backend/c99/*`、`runtime/c99/*` | `jrt` 与 C99 消费 `backend/lower/` 产物；`arena_elide.ts` 继续独立留在 `backend/js/` 守住 `E50` 预言机独立性 | 否（禁触） | 无变更 |

### 2.3 并行零冲突硬边界确认

与并行批次 `B-20261210-std-found-3-5`（`tools/` + `.agents/skills/`）严格隔离，并严守铁律 2，本单**绝不触碰**：
- `compiler/src/backend/js/arena_elide.ts` 及整个 `compiler/src/backend/js/**`
- `compiler/src/backend/c99/**`
- `compiler/src/verify/**`、`compiler/src/sema/**`
- `runtime/**`、`compiler/runtime/**`
- `tools/**`、`.agents/**`、`library/**`、`docs/ledger/**`

---

## 3. 四文件语义阶段拆解设计、显式共享上下文与未来扩展插槽

> **总体策略**：4 个目标文件体量均在 1.2K～2.3K 行健康区间，痛点在于单函数内深度嵌套闭包（626L～1,701L）隐式捕获大量状态。本单采用**同文件顶层具名阶段函数 + 显式共享上下文接口**（不新建文件、不新建子目录）：
> 1. 严格维持 `backend/lower/` 8 文件现有无环 DAG 边集不变（**0 值循环、0 类型循环**）；
> 2. 天然全量处于 `patch_census.py` 与 `E49 T14` 顶层目录扫描覆盖下，`cConstPtr` 原地留守 `layout.ts`，`index.ts` 对外导出签名 100% 不变；
> 3. 所有行数为基于 `83ebc430` 实测体量的**目标值（待实测）**，实施提交后以 TS AST 提交态实测回填。

### 3.1 `mono.ts`（`collectMonoProgram` 1,701L → 薄主控 ~40L + 显式 `MonoCtx` + 4 阶段顶层函数，最大单函数目标 ~265L ≤ 500L）

**显式共享上下文 `MonoCtx`（文件内私有接口）：**
- **只读配置组**：`input`, `maxDepth`, `maxPerDecl`, `maxTotal`, `headKey`, `implMatchOpts`；
- **声明索引组**（阶段 1 构建完成后只读）：`fnDecls`, `fnModKeys`, `traits`, `traitSuperMap`, `impls`, `inherentMethods`, `traitImpls`, `errorDecls`, `operatorIndex`；
- **单态输出与迭代工作表组**：`layoutRegistry`, `mangler`, `fnMap`, `operatorFns`, `structMap`, `enumMap`, `derivedMap`, `vtableMap`, `reachableDynTraits`, `reachableErrors`, `declCounts`, `totalInstCount`, `queue`, `queuedKeys`；
- **裁剪使用标志组**：`usage: MonoUsageState`（9 个布尔标志）；
- **保持阶段局部化（不进 `MonoCtx`）**：`bpOpStubs`（`buildMonoDeclIndex` 局部）、`includePub`（`seedMonoRoots` 局部）、`head`（`expandWorklist` 局部）、`errorRegistry`（`materializeMonoItems` 局部）。

| 语义阶段 | 顶层函数名 | 源自现行区间 | 目标行数（待实测） | 核心职责 |
| :--- | :--- | :--- | --: | :--- |
| **主控入口** | `collectMonoProgram` | `:463-2163` (1,701L) | ~40L | 串联 4 阶段：`buildMonoDeclIndex` → `seedMonoRoots` → `expandWorklist` → `materializeMonoItems` |
| **阶段 1：声明与算符索引构建** | `buildMonoDeclIndex` | `:464-633` (170L) | ~175L | 构造 `MonoCtx`、扫描顶层声明建立 `fnDecls`/`traits`/`impls`/`inherentMethods`/`traitImpls`/`errorDecls`/`operatorIndex`（含配对 `.jni` 蓝图桩 `bpOpStubs`）与 `traitSuperMap` |
| **阶段 2：根入口种子收集** | `seedMonoRoots` | `:1295-1344` (50L) | ~60L | 收集 `main`/`pub` 非泛型函数与类型、`BlueprintTestBlock`、`BlueprintAssert`、`input.explicitSeeds` 推入工作表 |
| **阶段 3a：单态项登记与类型实例** | `bumpMonoLimit` / `recordDynTraitKey` / `scanTypeForUsage` | `:623-717` (95L) | ~30 / 8 / 60L | 深度与实例上限失败关闭（`MONO_RECURSION_LIMIT`/`MONO_INSTANCE_LIMIT`）、Trait 超类闭包、类型域使用标志扫描（10 类 `TypeExpr`） |
| | `recordTypeInstance` | `:719-841` (123L) | ~130L | 10 类 `TypeExpr` 实例记录、`structMap`/`enumMap` 落表、`LayoutRegistry` 联动与结构体不变式/默认字段入队 |
| | `bindImplTypeParams` / `pickMatchingImpl` / `enqueueUserDropIfAny` | `:851-902` (52L) | ~30 / 10 / 20L | `impl` 模式匹配、泛型实参绑定、用户 `drop` 钩子自动入队 |
| | `enqueueFn` | `:904-986` (83L) | ~90L | 函数/方法/Trait 默认方法去重入队与 `fnMap` 落表 |
| | `recordDerivedTrait` | `:1060-1188` (129L) | ~135L | 自动合成 `Eq`/`Ord`/`Hash`/`Clone`/`Default` 递归物化 |
| | `recordVTable` | `:1190-1293` (104L) | ~110L | `dyn Trait` 虚表与全部 Trait 方法槽入队 |
| **阶段 3b：调用/算符/构造解析** | `resolveAndEnqueueOperator` | `:988-1058` (71L) | ~75L | `@operator` 一元/二元/下标/赋值算符解析与入队 |
| | `resolveCallAndOp` | `:1576-1790` (215L) | ~230L | 自由函数/模块限定函数/实例方法/关联函数解析、引用自动脱壳、Trait 默认方法、`mut []T → []T` 单向回退、派生 `hash`/`eq`/`cmp`/`clone`/`default` 触发与实参期望类型透传 |
| | `scanConstructExpr` | `:1792-1918` (127L) | ~135L | 结构体/枚举记录变体/错误记录变体与数组构造扫描（含省略字段默认表达式期望类型下推） |
| **阶段 3c：工作表展开** | `peelExpectedForValue` / `refineExpectedNominal` | `:1346-1378` (33L) | ~22 / 18L | 期望类型剥壳与泛型标称类型精细化 |
| | `scanExpr` | `:1380-2005` (原 626L) | **~265L** | 29 类 `Expr` `switch (e.kind)` 主分派（`CallExpr` 委派 `resolveCallAndOp`、`ConstructExpr` 委派 `scanConstructExpr`；`IfExpr`/`MatchExpr`/`CatchExpr` 原地保留零增 `F`）、`ToDyn`/`ToHeapDyn` 虚表收集与一元/二元/下标算符触发 |
| | `scanStmt` / `scanBlock` | `:2007-2081` (75L) | ~75 / 6L | 17 类 `Stmt` `switch (s.kind)` 与块扫描 |
| | `expandWorklist` | `:2083-2135` (53L) | ~60L | 迭代 BFS 工作循环（严禁递归）：展开 `FnDecl`（含外部 `.jni` 蓝图契约）、`StructDecl`、`BlueprintTestBlock`、`BlueprintAssert` |
| **阶段 4：单态项物化收口** | `materializeMonoItems` | `:2137-2162` (26L) | ~35L | 调用 `buildErrorRegistry`（`FC-13` 碰撞失败关闭）并组装只读 `MonoProgram` |

### 3.2 `gc_roots.ts`（`lowerModuleRoots` 1,258L / `lowerUnit` 1,109L / `walkExpr` 497L → 显式双上下文 + 5 阶段顶层函数，最大单函数目标 ~285L ≤ 500L）

**显式共享上下文（2 个文件内私有接口）：**
- **`RootsModuleCtx`**：`input`, `manualEqOrd`, `fnPlans`, `defaultMethodPlans`, `defaultMethodClosurePlans`；
- **`UnitRootCtx`**：`mod: RootsModuleCtx`, `planKey`, `fnName`, `curFnDecl`, `implTps`, `implSelf`, `ownerImpl`, `traitTps`, `traitArgs`, `allTps`, `guardCtx: GcGuardCtx`, `directSlots`, `compositeRoots`, `tempRootByExpr`, `ownConsumedArgExprs`, `safepoints`, `nullifyPoints`, `typeScopes`, `slotScopes`, `dropScopes`, `tempSeq`。

| 语义阶段 | 顶层函数名 | 源自现行区间 | 目标行数（待实测） | 核心职责与 **`P39-1` 扩展插槽** |
| :--- | :--- | :--- | --: | :--- |
| **主控与单元编排** | `lowerModuleRoots` | `:261-1518` (1,258L) | ~95L | 构造 `RootsModuleCtx`，遍历模块顶层可执行单元（`FnDecl`/`ImplDecl` 含 trait 默认方法/`BlueprintTestBlock`/`BlueprintAssert`）并汇总 `LoweredRootsResult` |
| | `lowerUnitRoots` | `:315-1423` (1,109L) | ~70L | FC-4 `async fn` 失败关闭 → 构造 `UnitRootCtx` → `initUnitShadowFrame` → 遍历体/额外表达式 → 顶层 `emitScopeDropSafepoints` → 判定 `needsShadowFrame` 并产出 `FnShadowPlan` |
| **阶段 1：上下文与复合根宿主分派** | `makeRootGuardCtx` / `substUnitType` / `lookupRootSlot` | `:271-366` (57L) | ~45 / 8 / 8L | 构造 `GcGuardCtx`、单元类型代换、作用域槽位查找 |
| | `allocDirectSlot` / `allocCompositeSlot` / **`dispatchCompositeRootHost`** / `allocRootForType` | `:368-414` (47L) | ~12 / 12 / 15 / 22L | 唯一槽位与复合根宿主分派入口；**★ `P39-1` 第 6 类 `InlineBuf<T, const N>` 活前缀 `[0, len)` 复合根预留插槽**：`allocRootForType` 查 `typeInfo.lookupTypeIdx(...) > 0` 后统一经 `dispatchCompositeRootHost` 落入 `compositeRoots`，未来 `P39-1` 只需在 `dispatchCompositeRootHost` 识别 `InlineBuf`（直接或嵌套白盒宿主）并附带活前缀元数据，无需侵入表达式/语句遍历 |
| **阶段 2：影子帧初始布局** | `initUnitShadowFrame` | `:416-453` (38L) | ~45L | 规则 2 形参入槽 + 规则 3 ④ 返回中值槽 `temp_ret` + 规则 3 ⑥ `KA` 隐式守卫根槽 `temp_ka_guard` |
| **阶段 3：安全点活跃性预测** | `exprMayHitSafepoint` / `stmtMayHitSafepoint` / `blockMayHitSafepoint` | `:456-562` (107L) | ~80 / 28 / 4L | 29 类 `Expr` + 17 类 `Stmt` 分配/调用/用户算符/析构钩子安全点可达性保守预测 |
| **阶段 4：安全点表收集、临时保根与死槽清零** | `ensureTempRoot` / `recordPatternHostOwnMove` / `checkMemberListCtorFields` / `emitScopeDropSafepoints` | `:565-605,:1105-1116` (50L) | ~12 / 22 / 10 / 13L | 6 类无名临时保根、`own` 模式死槽清零、构造列表临时保护、作用域 LIFO 析构钩子安全点 |
| | `walkNewExprRoots` / `walkCallExprRoots` / `walkConstructExprRoots` / `walkClosureExprRoots` | `:621-880` (228L) | ~52 / 56 / 46 / 98L | 从 `walkExpr` 拆出 4 类重型表达式根分析（`new gc`/`heap`/`handle` 载荷登记、调用 `temp_recv`/`temp_arg`/`own` 死槽清零、构造字段临时根、闭包 `stack_closure_env` 第 1 类复合根与递归 `lowerUnitRoots`） |
| | `walkExprRoots` | `:607-1103` (原 497L) | **~265L** | 29 类 `Expr` `switch (e.kind)` 主分派（保留 FC-4 `AwaitExpr` 失败关闭与 `IfExpr`/`MatchExpr`/`CatchExpr` 原地不增 `F`） |
| | `walkStmtRoots` / `walkBlockRoots` | `:1118-1399` (282L) | **~285L** / 6L | 17 类 `Stmt` `switch (s.kind)` 作用域入槽、覆写/显式 `drop` 死槽清零与 `for` 迭代安全点 |

### 3.3 `gc_guards.ts`（`analyzeGcGuards` 890L / `analyzeBody` 660L → 显式双上下文 + 3 阶段 Pass 边界，最大单函数目标 ~250L ≤ 500L）

**显式共享上下文（2 个文件内私有接口）：**
- **`GuardAnalysisCtx`**：`input`, `manualEqOrd`, `allSites`, `byNode`, `byFn`, `byDefaultMethod`, `forGcIterByStmt`, `matchGcAnchorByExpr`；
- **`GuardBodyCtx`**：`analysis: GuardAnalysisCtx`, `ownerFn`, `fnName`, `scopes`, `uncheckSeqs`, `curFnDecl`, `implTps`, `implSelf`, `ownerImpl`, `traitTps`, `traitArgs`, `allTps`, `guardCtx: GcGuardCtx`。

| 语义阶段 | 顶层函数名 | 源自现行区间 | 目标行数（待实测） | 核心职责与 **`M0.3.3` 扩展插槽** |
| :--- | :--- | :--- | --: | :--- |
| **主控入口** | `analyzeGcGuards` | `:1096-1985` (890L) | ~22L | 显式串联 3 阶段：`createGuardAnalysisCtx` → `collectModuleGuardSites` → **`runGuardElisionPass`** → `synthesizeGuardAuditReport` |
| **阶段 1：共享路径借用识别与保守点位收集** | `createGuardAnalysisCtx` / `makeGuardCtx` / `isPossiblyUnique` / `recordForIter` / `recordMatchAnchor` / `recordGuardSite` / `emitGuardSite` | `:1100-1243` (144L) | ~18 / 54 / 7 / 6 / 6 / 20 / 42L | 上下文初始化、守卫落表与保守点位发射（保留 `E-1` `write_checkpoint` 标记） |
| | `emitBodyGuard` / `checkNarrowCond` / `checkPatBorrow` / `isFieldFnValueCall` | `:1260-1337` (78L) | ~14 / 22 / 30 / 12L | 可空窄化、模式借用锚点与字段函数值调用消歧 |
| | `walkCallExprGuards` | `:1341-1468` (128L) | ~135L | `CallExpr` 专项守卫识别（保留 `D372` `Nullable.take` 拦截、`method_recv` `Read`/`Reserve`/`Dynamic`、`call_arg_read`/`call_arg_mut`） |
| | `walkExprGuards` | `:1339-1706` (原 368L) | **~250L** | 29 类 `Expr` `switch (e.kind)` 主分派（`CallExpr` 委派 `walkCallExprGuards`；`IfExpr`/`MatchExpr`/`CatchExpr` 原地保留零增 `F`） |
| | `walkStmtGuards` / `walkBlockGuards` | `:1708-1900` (193L) | ~195 / 6L | 17 类 `Stmt` `switch (s.kind)` 借用与写检查点收集 |
| | `analyzeGuardBody` / `collectModuleGuardSites` | `:1245-1259,:1902-1956` (70L) | ~35 / 60L | 构造 `GuardBodyCtx` 扫描单个体；遍历全模块可执行单元（含 trait 默认方法按 impl 展开） |
| **阶段 2：守卫区间合成与静态消检 Pass 边界** | **`runGuardElisionPass`** | 新增显式阶段边界 | ~12L | **★ `M0.3.3` `E-2`/`E-3` 静态消检预留 Pass 边界**：本单（v0.2）严格为空操作直通（所有位点维持 `elided: false`，`E-1` `write_checkpoint` 恒不可消除）；`M0.3.3` 接入静态消检时只在本 Pass 边界内消费 `GuardAnalysisCtx` 产出消除决策，阶段 1 收集与阶段 3 报告合成零侵入 |
| **阶段 3：守卫索引与审计报告合成** | `synthesizeGuardAuditReport` | `:1958-1979` (22L) | ~28L | 按确定性源码位置排序 `allSites`，汇总 `total`/`elided`/`active` 产出 `GcGuardAuditReport` |

### 3.4 `layout.ts`（`LayoutRegistry.lowerInternal` 759L → 薄主分派 ~70L + 按类型家族独立布局器，最大单函数目标 ~195L ≤ 500L）

**显式内部接口 `LayoutFamilyEnv`（文件内私有接口）：**
- `LayoutRegistry` 保持现有公开签名（`ctx`, `ptrBytes`, `lower`, `allInTopoOrder`, `lowerInternal`）与 2 个 `private readonly` 字段（`cache`, `order`，`K = 0`）不变；
- 构造时一次性绑定 `private readonly env: LayoutFamilyEnv`（含 `registry`, `ctx`, `ptrBytes`, `resolve`, `register`），同样为 `private readonly`（`K` 增量 = `0`、`E37` 增量 = `0`），传递给顶层类型家族布局器纯函数。

| 顶层函数 / 方法 | 负责类型家族 | 源自现行区间 | 目标行数（待实测） | 核心职责与 **`FFI-3` / `P39-1` 扩展插槽** |
| :--- | :--- | :--- | --: | :--- |
| `LayoutRegistry.lowerInternal` | 主分派入口 | `:370-1128` (759L) | ~70L | 解析别名/关联投影（`AssocProjUnresolvedError` → `ASSOC_PROJ_UNRESOLVED`）、`TypeConstArg`/`TypeDyn` 顶层失败关闭与聚合内 2P 栈 `dyn`、缓存查表、`switch (t.kind)` 8 分支单行委派 |
| `lowerSliceOrFnLayout` | `TypeSlice` / `TypeFn` | `:403-443` (41L) | ~50L | 胖指针切片 `jn_slice_t` 与栈闭包 `jn_fn_stack_t` |
| `lowerRefCtorLayout` | `TypeRef` (`ref_ctor`) | `:445-598` (154L) | ~160L | `heap`/`gc` 闭包与 `dyn`、`arena`/`arena_slice`、`gc(weak)`、`handle`、`borrow`、普通指针 `void*`（预留 `FFI-1`/`FFI-3` `raw T` 与 `extern("C") fn` 布局位） |
| `lowerArrayLayout` / `lowerTupleLayout` | `TypeArray` / `TypeTuple` (`array_tuple`) | `:600-681` (82L) | ~60 / 32L | 定长数组（含 ZST `_zst` 垫片）与元组布局 |
| `lowerNullableLayout` / `lowerResultLayout` | `TypeNullable` / `TypeResult` (`nullable_result`) | `:683-799` (117L) | ~65 / 60L | 空位优化（含 `bool?` `uint8_t` 规避 UBSan）、外标签可空与 `Result` 联合体布局 |
| `lowerBuiltinNominalLayout` | `TypeName` 内建族 | `:802-992` (191L) | **~195L** | `void`/`never`/未单态化类型形参失败关闭、`isize`/`usize`/标量/`ptr`/错误/`String`/`str`/`literal`/`BumpArena`/`Vec`/`SlotBuf`/`Range`/`RangeInclusive`/`SlotPut`（**预留 `P39-1` `InlineBuf<T, const N>` 内联定容布局位**）；未命中返回 `null` |
| `lowerStructLayout` | 用户 `struct` | `:999-1031` (33L) | ~40L | `try/finally` 维护 `activeValueStack` 防直接值递归环（`LAYOUT_CYCLIC_VALUE`），调用 `evalStructLayoutDetail` + `buildCFieldLayouts` + `renderCStructDef`（**★ 预留 `FFI-3` `@repr(C)` `union`/位域/`packed`/`pack(K)`/`align(N)` 与不透明 `extern struct` 独立布局扩展位**） |
| `lowerEnumLayout` | 用户 `enum` | `:1033-1123` (91L) | ~98L | `try/finally` 维护 `activeValueStack`，调用 `evalEnumLayoutDetail`、生成变体载荷结构体与 `tag + union` 联合体 |

- **`cConstPtr` 兼容保证**：`export function cConstPtr`（`layout.ts:43`）原地不动，`abi.ts:24` 与 `c99/context.ts:200` 零改动，`E49 T14` 守卫 100% 兼容。

---

## 4. 零循环依赖与 `E43` 零违规证明

### 4.1 `backend/lower/` 8 文件严格无环 DAG（拆前 = 拆后，边集零变化）

```mermaid
flowchart TD
  L4["Layer 4 · index.ts (599L)<br/>公开汇总入口，签名 100% 不变"]
  L3["Layer 3 · mono.ts (≤265L/fn)<br/>4 阶段单态化收集"]
  L2["Layer 2 · gc_roots.ts (≤285L/fn) · abi.ts (349L)"]
  L1["Layer 1 · gc_guards.ts (≤250L/fn) · layout.ts (≤195L/fn) · cleanup.ts (1,197L)"]
  L0["Layer 0 · gc_typeinfo.ts (712L)"]

  L4 --> L3
  L4 --> L2
  L4 --> L1
  L4 --> L0
  L3 --> L2
  L3 --> L1
  L3 --> L0
  L2 --> L1
  L2 --> L0
  L1 --> L0
```

**形式化无环证明：**
1. 8 个文件按既有导入边赋严格层序 `rank`：`gc_typeinfo(0) < gc_guards,layout,cleanup(1) < gc_roots,abi(2) < mono(3) < index(4)`；
2. 4 个目标文件全部在文件内部将嵌套闭包提升为顶层阶段函数，**不新增任何跨文件 `import` 或 `export ... from` 边**，因此全部跨文件边（值导入与类型导入）仍严格满足 `rank(target) < rank(source)`；
3. **结论**：`backend/lower/` **0 值循环、0 类型循环**；全仓 `compiler/src/` 真实运行期值循环维持 **1 处**（仅 `verify/decl_check/{call_sig,synth}.ts`）；`E43`（`lower_import_guard.ts`）扫描文件数维持 **48 个、0 违规、自检 40/40**。

---

## 5. `--dump-lower` 与 `E44`/`E49`/`E50` 零输出差异验证方案

实施期 G4 在 `/tmp` 导出副本（`BASE = git archive develop` vs `CUR = git archive HEAD`，均链接 `compiler/node_modules`）上执行 **4 维逐字节 0 diff 核验**：

1. **维度 1：`--dump-lower` 逐字节比对（覆盖 `layout.ts` + `mono.ts` + `abi.ts` + `cleanup.ts`）**：
   - 对 `benchmarks/seed_10` 全部 `B01`～`B10`（共 10 组）+ 覆盖泛型/算符/虚表/`struct`/`enum`/四存储域的代表性全特性程序，分别在 64 位与 32 位（`targetPtrBytes: 8` 与 `4`）两档下调用 `dumpLowerSummary`，逐字节比对 `BASE` vs `CUR` 输出；
   - 同时抽检 CLI `node src/jenny.ts test ../benchmarks/seed_10/<Bxx>/*.jni --backend=c99 --dump-lower`，断言 `diff -u` 为空。
2. **维度 2：`--emit-c` 逐字节比对（覆盖 C99 全链路降级消费）**：
   - 对同批 `B01`～`B10` 与代表性全特性程序，在 64 位与 32 位两档下调用 `generateC99Program`（`lineDirectives: false`），逐字节比对 `cSource`、`buildCfgHeader`、全部 `headers[*].content` 与 `units[*].content`；
   - 另抽检 CLI `--emit-c=<dir> -o <tmpbin> --no-line-directives`，用 `diff -ru` 核对落盘 `.c`/`.h` 目录逐字节一致。
3. **维度 3：`lowerModuleGc` 确定性快照逐字节比对（补齐 `gc_roots.ts` + `gc_guards.ts` 全覆盖）**：
   - 因 `dumpLowerSummary` 不打印 `gc_roots.ts` / `gc_guards.ts` 的细粒度计划，额外对 `benchmarks/seed_10` 与含强 `gc` 影子帧/复合根/闭包环境/借用守卫的代表性程序，在 `BASE` vs `CUR` 上调用 `buildLowerGcInput` + `lowerModuleGc`，将 `typeTable`、`guardAuditReport` 及全部 `fnPlans`/`defaultMethodPlans`/`defaultMethodClosurePlans`（按确定性键排序导出 `directSlots`、`compositeRoots`、`safepoints`、`nullifyPoints`、`returnTransitRoot`、`needsShadowFrame`）序列化为规范 JSON 并断言逐字节 0 diff。
4. **维度 4：常驻门禁全量验证**：
   - `node tools/orchestrator.ts verify` 全量 `E1`–`E50`（**50 / 50**，含 `E43`、`E44` `gc_lower_tests`、`E49` `16/16`、`E50` Clang + GCC）+ `preflight` + `impact_scan`（四类差异全 **`0`**）+ `docs_audit`（0 断链）。

---

## 6. 必做失败关闭防线清单（FC-1 ～ FC-10，SOP §4.2 第 4 项）

按 `core/ast.ts` 全部 AST 消费点与重构铁律系统清点；实施期 G4 逐号回填 `文件:行号` 与实测结果：

1. **FC-1 函数长度硬门槛（全部顶层与嵌套函数 ≤ 500 行）：**
   - TS AST 扫描 `compiler/src/backend/lower/*.ts` 全部 8 文件（含 `mono.ts`、`gc_roots.ts`、`gc_guards.ts`、`layout.ts` 及若新建的任何辅助文件）的所有 `FunctionDeclaration` / `FunctionExpression` / `ArrowFunction` / `MethodDeclaration` / `Constructor` / 访问器，硬断言最大单函数行数 **≤ 500 行**（零超限，且原 4 个目标文件全部嵌套闭包拆净）。
2. **FC-2 零新增转发壳 & 公开 API 100% 守恒：**
   - `mono.ts`、`gc_roots.ts`、`gc_guards.ts`、`layout.ts` 均**不含**任何 `export ... from` 转发壳；
   - `index.ts` 对外导出清单、`cConstPtr`（`layout.ts:43`）与 `LayoutRegistry` 公开成员签名 100% 不变。
3. **FC-3 严格无环 DAG 与 `E43` 零违规：**
   - TS AST Tarjan SCC 硬断言：`backend/lower/*.ts` 值导入与全导入（含 `import type`）均为 **0 SCC**；全仓 `compiler/src/` 运行期值循环维持 **1 处**（仅 `verify/decl_check/{call_sig,synth}.ts`）；
   - `node tools/lower_import_guard.ts` 扫描 48 文件 **0 违规**，自检 40/40 通过。
4. **FC-4 `mono.ts` AST 消费点与失败关闭防线完备：**
   - `scanTypeForUsage` 与 `recordTypeInstance` 均完整保留 `TypeExpr` 全部 **10 类**（`TypeRef`, `TypeNullable`, `TypeArray`, `TypeSlice`, `TypeTuple`, `TypeResult`, `TypeFn`, `TypeName`, `TypeDyn`, `TypeConstArg`）；
   - `scanExpr` 完整保留 `Expr` 全部 **29 类**（`CallExpr` 委派 `resolveCallAndOp`、`ConstructExpr` 委派 `scanConstructExpr`），`scanStmt` 完整保留 `Stmt` 全部 **17 类**；
   - 全部既有失败关闭异常原样保留：`MONO_RECURSION_LIMIT`（深度超 `maxDepth`）、`MONO_INSTANCE_LIMIT`（单声明超 `maxPerDecl` 或总数超 `maxTotal`）、`MONO_UNRESOLVED_TYPE_PARAM`（泛型调用缺类型实参）、`buildErrorRegistry` 哈希碰撞失败关闭（`FC-13`）；`expandWorklist` 保持迭代 BFS（严禁递归展开）。
5. **FC-5 `gc_roots.ts` AST 消费点、扩展插槽与失败关闭防线完备：**
   - `exprMayHitSafepoint` 与 `walkExprRoots` 均完整保留 `Expr` 全部 **29 类**，`stmtMayHitSafepoint` 与 `walkStmtRoots` 均完整保留 `Stmt` 全部 **17 类**；
   - 失败关闭异常原样保留：`lowerUnitRoots` 遇 `async fn` 立即抛 `LowerUnsupportedError("ASYNC_FN_UNSUPPORTED", ...)`、`walkExprRoots` 遇 `AwaitExpr` 立即抛 `LowerUnsupportedError("AWAIT_UNSUPPORTED", ...)`；
   - 全部复合根分配经唯一入口 `allocRootForType` → `dispatchCompositeRootHost`（为 `P39-1` 第 6 类 `InlineBuf` 活前缀根留出插槽，本单 0 行为变化）。
6. **FC-6 `gc_guards.ts` AST 消费点、Pass 边界与失败关闭防线完备：**
   - `walkExprGuards` 完整保留 `Expr` 全部 **29 类**（`CallExpr` 委派 `walkCallExprGuards`），`walkStmtGuards` 完整保留 `Stmt` 全部 **17 类**；
   - 保留 `D372` `Nullable.take` 拦截（绝不滑入直接强 `gc` 解引用）与 `E-1` `write_checkpoint` 永不消除标记（`elideReason: "e1_never_elided"`）；
   - 显式建立 `runGuardElisionPass` Pass 边界（本单严格无操作直通，保证 `elided === 0` 且排序/输出零变化）。
7. **FC-7 `layout.ts` 类型家族消费点、循环检测与 `E49 T14` 守卫完备：**
   - `LayoutRegistry.lowerInternal` 完整保留 `TypeExpr` 全部 **10 类**处理（`TypeConstArg` 与顶层裸 `TypeDyn` 立即抛 `LAYOUT_UNRESOLVED`，聚合内 `TypeDyn` 走 `makeStackDynLayoutDesc`，`switch (t.kind)` 完整覆盖其余 **8 类**：`TypeSlice`, `TypeFn`, `TypeRef`, `TypeArray`, `TypeTuple`, `TypeNullable`, `TypeResult`, `TypeName`）；
   - `lowerInternal` 保留 `AssocProjUnresolvedError → LowerUnsupportedError("ASSOC_PROJ_UNRESOLVED", ...)` 转换；`lowerStructLayout` 与 `lowerEnumLayout` 严格以 `try { ... } finally { activeValueStack.delete(key); }` 守护 `LAYOUT_CYCLIC_VALUE` 直接值递归检测，防异常泄漏污染栈；
   - `cConstPtr` 原地留守 `layout.ts`，`E49 T14` 全目录扫描 `offenders = []`、`reparse = []`。
8. **FC-8 零模块级可变状态与补丁指标守恒（`E37` + `patch_census.py`）：**
   - `backend/lower/*.ts` 模块级可变状态维持 **0**；`state_guard.ts` 维持 `src 9/9`、`runtime 0/0`；
   - `patch_census.py` 拆后全表 7 项指标（`S/F/T/R/W/K/G`）预计全部 **`+0`** 严格守恒（`LayoutRegistry` 新增 `private readonly env` 不计入 `K`，4 文件拆出分支均不切割 `IfExpr`/`MatchExpr`/`CatchExpr` 组不增 `F`）。
9. **FC-9 零输出差异与全量门禁通过：**
   - §5 的 4 维零差异比对（`--dump-lower`、`--emit-c`、`lowerModuleGc` 快照、CLI `--dump-lower`）逐字节 **0 diff**；
   - `impact_scan` 四类差异全 **`0`**；`node tools/orchestrator.ts verify` 全量 `E1`–`E50`（**50 / 50**）+ `preflight` + `docs_audit` 通过。
10. **FC-10 并行零冲突红线与架构图纸同步：**
    - `git diff --name-only develop...HEAD` 硬断言 **0 个文件**命中 `compiler/src/backend/js/`（尤其 `arena_elide.ts`）、`compiler/src/backend/c99/`、`compiler/src/verify/`、`compiler/src/sema/`、`runtime/`、`compiler/runtime/`、`tools/`、`.agents/`、`library/`、`docs/ledger/`；
    - `docs/rules/compiler_architecture_guide.md` §2.5、§5 坑 9 按提交态实测刷新，`docs_audit.ts` 0 断链。

---

## 7. 探针维度、撤回变异与新种子 Fuzz 规划

1. **TS AST 结构审计脚本（实施期落盘 `docs/tests/2026-12-10_ref4b_lower_audit/audit.ts`）**：
   - G2 先跑红（断言 4 目标文件全部函数 ≤ 500L，基线应精准报红 7 个超限函数：`mono.ts` 2 个、`gc_roots.ts` 2 个、`gc_guards.ts` 2 个、`layout.ts` 1 个）；
   - 实现后全绿，同时校验 FC-1～FC-7（函数长度、0 转发壳、0 值/类型循环、`Expr 29`/`Stmt 17`/`TypeExpr 10` 消费点完备）。
2. **撤回变异自证（`/tmp` 导出副本，4 刀，每目标文件 1 刀）**：
   - **刀 1（`mono.ts`）**：临时破坏拆出的 `resolveCallAndOp`（跳过方法调用单态化入队）→ `E49` / `E50` 精准变红；
   - **刀 2（`gc_roots.ts`）**：临时破坏拆出的 `dispatchCompositeRootHost` 或 `walkClosureExprRoots`（跳过栈闭包复合根/复合根登记）→ `E44`（`gc_lower_tests`）精准变红；
   - **刀 3（`gc_guards.ts`）**：临时破坏拆出的 `walkCallExprGuards`（跳过 `method_recv` 守卫发射）→ `E44`（`gc_lower_tests`）精准变红；
   - **刀 4（`layout.ts`）**：临时破坏拆出的 `lowerStructLayout` 或 `lowerEnumLayout`（错算字段/判别式布局）→ `E49`（`c99_abi_lower_tests`）精准变红。
3. **新种子 `fuzz` 规划（编排批次专属号段）**：
   - 本批次 `docs/orchestrator/batches/B-20261210-ref-c99-lower/fuzz_seeds.json` 号段 `[246930000, 246931000)`，已有 `allocations` 为 `246930000`（`Ref-3` `IMPLEMENTING`）与 `246930001`（`Ref-3` `ACCEPTING`）；经与全局 `docs/tests/fuzz_seeds.json`（`historical_used_seeds` 与 `allocations`）去重确认 **`246930002`** 未使用；
   - 实施阶段拟顺序分配 **`246930002`**（`phase: "IMPLEMENTING"`）追加至本批次 `fuzz_seeds.json`（严禁改全局表），实跑 `node tools/fuzz.ts --n 3000 --seed 246930002 --show 0`（并留意因触及 `compiler/src/backend/lower/`，编排器 `GC_FAULT_FUZZ_PATHS` 将自动触发 `--gc-fault` 校验），目标健全性缺陷 `0 / 0`、审计缺陷 `0`（目标值，待实测）。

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

1. **采用“同文件顶层具名阶段函数 + 显式共享上下文接口”拆解 4 个目标文件（不新建子文件/子目录）**：
   - **依据**：交接单明确本单目标是拆解 `mono.ts` / `gc_roots.ts` / `gc_guards.ts` / `layout.ts` 4 个巨型闭包函数至单函数 **≤ 500 行**（重构计划 §4.8 与附录 A.3-8）。实测 4 文件总行数在 1,276L～2,297L 健康区间，而 `patch_census.py:54` 与 `E49 T14`（`c99_abi_lower_tests.ts:1575`）仅扫描 `backend/lower/` 顶层 `.ts` 且 `T14` 按路径 `backend/lower/layout.ts` 豁免 `cConstPtr`。同文件拆解既可把最大单函数压至 ≤ 285 行（远低于 500 行）、完全消除巨型内嵌闭包，又保持 8 文件 DAG 边集零新增、0 值循环/0 类型循环、`cConstPtr` 原地留守、以及对外导出签名 100% 不变。请确认此拆解形态。
2. **三大面向 `v0.3` 预留扩展插槽落点（本单严格 0 行为变化）**：
   - **依据**：交接单要求为 `P39-1`、`M0.3.3`、`FFI-3` 预留清晰插槽并严禁提前实现任何新特性。具体落点为：① `gc_roots.ts#dispatchCompositeRootHost`（`allocRootForType` 下唯一复合根宿主分派函数，预留 `P39-1` 第 6 类 `InlineBuf<T, const N>` 活前缀 `[0, len)` 复合根）；② `gc_guards.ts#runGuardElisionPass`（阶段 1 收集与阶段 3 审计报告合成之间的独立空直通 Pass，预留 `M0.3.3` `E-2`/`E-3` 静态消检边界）；③ `layout.ts#lowerStructLayout`（预留 `FFI-3` `@repr(C)` `union`/位域/`packed`/`align`）及 `lowerBuiltinNominalLayout`/`lowerRefCtorLayout`（分别预留 `P39-1` `InlineBuf` 与 `FFI-1/3` `raw T`/`extern("C") fn`）。请确认。
3. **实施期在 `docs/tests/2026-12-10_ref4b_lower_audit/audit.ts` 落盘可复现 TS AST 审计脚本**：
   - **依据**：复刻刚验收范式 `Ref-2`（`docs/tests/2026-12-10_ref2_ownership_audit/audit.ts`）与 `Ref-3`（`docs/tests/2026-12-10_ref3_c99_audit/audit.ts`），既便于 G2 先红与 G4/验收线复核 FC-1～FC-7，又严守不触碰并行禁区 `tools/` 的红线。请确认。

---

## 需留意事项（告知）

1. **现有守卫的目录扫描口径确认**：实测 `docs/tests/patch_census.py:54` 与 `E49 T14`（`compiler/tests/lower/c99_abi_lower_tests.ts:1575`）对 `backend/lower/` 仅扫描顶层 `.ts` 文件（不递归子目录），且 `T14` 显式豁免 `backend/lower/layout.ts` 中的 `cConstPtr`；采用同文件拆解（不建子目录、原地保留 `cConstPtr`）可天然 100% 处于全部守卫覆盖下，无需触碰 `tools/` 或测试文件。
2. **深层内嵌巨型闭包已全部纳入拆解范围**：除交接单点名的 4 个外层函数外，TS AST 实测还有 3 个深层内嵌闭包超限或贴近 500L 红线（`mono.ts#scanExpr` 626L、`gc_roots.ts#lowerUnit` 1,109L 与 `walkExpr` 497L、`gc_guards.ts#analyzeBody` 660L），本设计卡已全部拆解至 ≤ 285L（目标值），确保单函数 ≤ 500L 覆盖全文件全部顶层与嵌套函数。
3. **零差异核验额外补齐 `lowerModuleGc` 确定性快照对比**：基线核查发现 `--dump-lower`（`dumpLowerSummary`）仅输出 `Layouts`/`MonoFns`/`VTables`/`CleanupPlans`/`BuildCfg`（覆盖 `layout.ts` 与 `mono.ts`），不含 `gc_roots.ts`/`gc_guards.ts` 的详细影子帧与守卫计划；实施期将在 `--dump-lower` + `--emit-c` 逐字节对比之外追加 `lowerModuleGc` 确定性快照双树逐字节对比，实现 4 个目标文件全维度覆盖。
4. **编排器自动触发 `--gc-fault` 模糊校验**：`tools/orchestrator/gates.ts:34` 将 `compiler/src/backend/lower/` 纳入 `GC_FAULT_FUZZ_PATHS`，实施及验收期编排器将自动加跑 `--gc-fault` 校验；本单纯重构 0 行为变化，预期全绿。

---

## 流程摩擦

无。

---

## 9. 实施记录与提交态自检实测（G4，实现提交 `0dba3697`）

### 9.1 交付文件与实测规模（`0dba3697`）

严格落实第 0 步设计卡与 `claude-acceptance` 全部 9 条核对补充（`returnTransitRoot` 由 `initUnitShadowFrame` 返回值带出、`u.tempSeq++` 原位自增、`MonoCtx` 全部 9 项 `usage.*` 与 `totalInstCount` 原位读写零局部副本、`LayoutFamilyEnv` 经箭头函数绑定 `resolve`/`register`、`dispatchCompositeRootHost` 恒等转发、`runGuardElisionPass` 恒等直通、三大插槽仅留注释不添新行为或 TODO 桩、`cConstPtr` 原地留守），全部 8 个 `backend/lower/*.ts` 合计 10,432 行（本次改动/新建 7 文件如下）：

| 文件 | 实测行数（`wc -l`） | 最大单函数实测（拆前 → 拆后） | 角色说明 |
| :--- | --: | :--- | :--- |
| `compiler/src/backend/lower/mono.ts` | 2,412 | `collectMonoProgram` 1,701L / `scanExpr` 626L → **`scanExpr` 291L**（`:1815-2105`） | 拆为显式 `MonoCtx` 驱动 4 阶段：`buildMonoDeclIndex` (`:517`) → `seedMonoRoots` (`:1369`) → `expandWorklist` (`:2186`，含 `resolveCallAndOp` `:1457`、`scanConstructExpr` `:1680`、`scanExpr` `:1815`) → `materializeMonoItems` (`:2243`)；主控 `collectMonoProgram` (`:2273`) 瘦身为 10 行 |
| `compiler/src/backend/lower/gc_roots.ts` | 1,657 | `lowerModuleRoots` 1,258L / `lowerUnit` 1,109L / `walkExpr` 497L → **`walkExprRoots` 284L**（`:902-1185`） | 拆为 `RootsModuleCtx` + `UnitRootCtx` 驱动：`dispatchCompositeRootHost` (`:392`，**`P39-1` 插槽**)、`allocRootForType` (`:405`)、`initUnitShadowFrame` (`:430`，返回 `returnTransitRoot`)、`exprMayHitSafepoint` (`:478`)、4 组重型表达式根函数 + `walkExprRoots` (`:902`) + `walkStmtRoots` (`:1188`)、`lowerUnitRoots` (`:1474`)、`lowerModuleRoots` (`:1552`) |
| `compiler/src/backend/lower/gc_guards.ts` | 2,111 | `analyzeGcGuards` 890L / `analyzeBody` 660L → **`walkExprGuards` 261L**（`:1503-1763`） | 拆为 `GuardAnalysisCtx`（`ManualEqOrdIndex`）+ `GuardBodyCtx` 3 阶段：`collectModuleGuardSites` (`:2000`，含 `walkCallExprGuards` `:1366`、`walkExprGuards` `:1503`、`walkStmtGuards` `:1766`) → `runGuardElisionPass` (`:2061`，**`M0.3.3` 恒等直通 Pass 边界**) → `synthesizeGuardAuditReport` (`:2066`)；主控 `analyzeGcGuards` (`:2091`) 瘦身为 21 行 |
| `compiler/src/backend/lower/layout.ts` | 1,395 | `LayoutRegistry.lowerInternal` 759L → **`lowerBuiltinNominalLayout` 201L**（`:783-983`） | 拆为 `LayoutFamilyEnv`（构造时绑定 `resolve`/`register`，`private readonly env` 不增 `K`）+ 9 个类型家族顶层布局器（`lowerSliceOrFnLayout` `:335`、`lowerRefCtorLayout` `:386`、`lowerArrayLayout` `:548`、`lowerTupleLayout` `:612`、`lowerNullableLayout` `:647`、`lowerResultLayout` `:714`、`lowerBuiltinNominalLayout` `:783`、`lowerStructLayout` `:990`、`lowerEnumLayout` `:1032`）；`cConstPtr` (`:43`) 原地留守兼容 `E49 T14` |
| `docs/rules/compiler_architecture_guide.md` | 256 | — | 刷新 §2.5（8 模块 10,432L、新地标函数清单与三大扩展插槽，移除 4 处“排在 `Ref-4b` 拆解”警示）及 §5 坑 9；保留 §2.6 `:157` `arena_elide.ts` 不平移说明 |
| `docs/tests/2026-12-10_ref4b_lower_audit/audit.ts` | 360 | — | 可复现 TS AST 结构审计脚本（硬断言 FC-1～FC-7；G2 先红 **15 FAIL / 12 PASS**，精确报出 7 个超限函数 → 实现后 **27 / 27 PASS**） |
| `docs/orchestrator/batches/B-20261210-ref-c99-lower/fuzz_seeds.json` | 28 | — | 追加登记本单未用号 **`246930002`**（`phase: "IMPLEMENTING"`），未触碰全局 `docs/tests/fuzz_seeds.json` |

### 9.2 提交态全量门禁与专检实测（`0dba3697`）

| 门禁 / 专检 | 实测结果 |
| :--- | :--- |
| **`node tools/orchestrator.ts verify`** | ✅ **通过**（提交 `0dba3697`，耗时 **399.5s**，已由主控入账）：`preflight` 通过、`impact_scan` 四类差异全 **`0`**、`regress` **`50 / 50`**（含 `E43`/`E44`/`E48`/`E49`/`E50` Clang + GCC）、`regress --catalog` 一致、`patch_census` 全表 **`S=98 F=41 T=5 R=214 W=161 K=32 G=13`（7 项全部 `+0` 严格守恒）** |
| **`tsc --noEmit`（`npm run typecheck`）** | ✅ 0 错误 |
| **`audit.ts`（FC-1 ～ FC-7）** | ✅ **27 / 27 全部通过**（G2 先红 15 FAIL / 12 PASS，精确报出 7 个超限函数 → 拆后全目录超 500L 为 **0**，最大单函数 291L / 284L / 261L / 201L；0 `export ... from`；`cConstPtr` 原地留守；全仓值循环 SCC 恰为 1 仅 `call_sig <-> synth`；`backend/lower/` 0 值循环 / 0 类型循环 / `upward=0`；AST 消费点 100% 完备） |
| **`E37` 全局状态守卫（`state_guard.ts`）** | ✅ `src` 扫描 **9 项**（登记 9 项：复位 6、豁免 3），`runtime` 0 项，自检 **27 / 27** 通过（`backend/lower/` 保持 0 模块级可变状态） |
| **`E43` 导入方向守卫（`lower_import_guard.ts`）** | ✅ 扫描 **48 个文件**，**0 违规**（白名单 2/2），规则自检 **40 / 40** 通过 |
| **`E44`（`gc_lower_tests.ts`）** | ✅ **32 / 32 全部通过** |
| **`E49`（`c99_abi_lower_tests.ts`）** | ✅ **16 / 16 全部通过**（含 `T01`～`T16` 及 `T14` `cConstPtr` 守卫零违规；Linux arm64 宿主自动跳过 32 位原生编译） |
| **4 维零输出差异硬证（`BASE=develop` vs `CUR=0dba3697` 独立进程双树导出副本）** | ✅ **22 组（`benchmarks/seed_10` 全 10 例 `B01`～`B10` + 涵盖泛型/算符/虚表/强 `gc` 影子帧/复合根/守卫的 `full_feature_lower.jn` × 64/32 位）+ 3 组 CLI 抽检（`B01`/`B05`/`B10`）全部 `diff -ru` 退出码 `0`（逐字节 0 diff）**：覆盖 22 份 `--dump-lower`、154 个 `--emit-c` `.c`/`.h` 文件、22 份 `lowerModuleGc` 确定性 JSON 快照（`full_feature_lower` 实测含 `typeTable=10`、`guardSites=3`、`fnPlans=8`、`defaultPlans=1`、`compositeRoots=20`、`safepoints=15`、`nullifyPoints=3`；含 `guardAuditReport.entries`、`guardSites.sites` 与各 `FnShadowPlan` 全部槽位/安全点/清零点有序比对）及 3 组 CLI `--dump-lower` / `--emit-c` |
| **新种子 `fuzz`（批次表种子 `246930002`，导出副本）** | ✅ `node tools/fuzz.ts --n 3000 --seed 246930002 --show 0`：2,055 变异体（跳过 945），参考执行 362,024 步，接受 323 / 拒绝 1,732，**健全性缺陷 `0`（内存）/ `0`（类型）**、**审计缺陷 `0`**、不可达变多 `0` |
| **`docs_audit.ts`** | ✅ 失效链接 0 个（272 个文件） |

### 9.3 撤回变异自证（`/tmp` 导出副本，4 刀，每目标文件 1 刀）

| 刀号 | 变异位置与手法 | 门禁实测响应 | 结论 |
| :---: | :--- | :--- | :---: |
| **M1** | `backend/lower/mono.ts#resolveCallAndOp` 函数首行短路 `return;`（跳过调用/方法单态化入队） | `tests/c99/core_tests.ts`：**`3 / 13`**（10 失败，`C99CodegenError: [MONO_FN_NOT_FOUND]`），`exit=1` | ✅ 精准变红 |
| **M2** | `backend/lower/gc_roots.ts#dispatchCompositeRootHost` 短路跳过 `allocCompositeSlot` 登记 | `tests/lower/gc_lower_tests.ts`（`E44`）：**`23 / 32`**（9 失败，含矩阵 ⑮ / 描述符 / F1），`exit=1` | ✅ 精准变红 |
| **M3** | `backend/lower/gc_guards.ts#walkCallExprGuards` 函数首行短路 `return;`（跳过 `CallExpr` 守卫发射） | `tests/lower/gc_lower_tests.ts`（`E44`）：**`25 / 32`**（7 失败，含守卫边界 / F1 / U3 site 锁），`exit=1` | ✅ 精准变红 |
| **M4** | `backend/lower/layout.ts#lowerStructLayout` 篡改结构体 `logicalSize: detail.size + 8` | `tests/lower/c99_abi_lower_tests.ts`（`E49`）：**`11 / 16`**（5 失败，含 T08/T09/T13），`exit=1` | ✅ 精准变红 |

### 9.4 必做防线清单（FC-1 ～ FC-10）逐号回填

| 防线 | 核验位置与实测结论 | 状态 |
| :---: | :--- | :---: |
| **FC-1** | `audit.ts` FC-1a～1e 实测全目录超 500L 函数数为 **`0`**（`mono.ts` max 291L、`gc_roots.ts` max 284L、`gc_guards.ts` max 261L、`layout.ts` max 201L） | ✅ |
| **FC-2** | `audit.ts` FC-2a/2b 实测 4 目标文件 0 条 `export ... from`、`layout.ts:43` `cConstPtr` 原地留守；`index.ts` 与 `LayoutRegistry` 公开签名 100% 不变 | ✅ |
| **FC-3** | `audit.ts` FC-3a～3d 实测全仓值循环 SCC 恰为 1（仅 `call_sig <-> synth`）、`backend/lower/` 值导入与全导入均 0 SCC、`upward=0`；`lower_import_guard.ts` 48 文件 0 违规（40/40 自检） | ✅ |
| **FC-4** | `audit.ts` FC-4a～4e 实测 `mono.ts` 8 阶段顶层函数齐全（`:517`/`:1369`/`:1457`/`:1680`/`:1815`/`:2186`/`:2243`）、`TypeExpr` 10×2 / `Expr` 29 / `Stmt` 17 全完备、`bumpMonoLimit` 与迭代 BFS 保留；M1 变异精准变红 | ✅ |
| **FC-5** | `audit.ts` FC-5a～5e 实测 `gc_roots.ts` 8 阶段顶层函数与 `P39-1` 插槽 `dispatchCompositeRootHost` (`:392`) 齐全、`Expr` 29×2 / `Stmt` 17×2 全完备、`ASYNC_FN_UNSUPPORTED` / `AWAIT_UNSUPPORTED` 保留、`u.tempSeq++` 原位自增；M2 变异精准变红 | ✅ |
| **FC-6** | `audit.ts` FC-6a～6c 实测 `gc_guards.ts` 7 阶段顶层函数与 `M0.3.3` 恒等直通边界 `runGuardElisionPass` (`:2061`) 齐全、`Expr` 29 / `Stmt` 17 全完备、`D372` 与 `E-1` 保留；M3 变异精准变红 | ✅ |
| **FC-7** | `audit.ts` FC-7a/7b 实测 `layout.ts` 9 个类型家族布局器（`:335`～`:1032`）与 `lowerInternal` 8 类 `switch` + 2 前置完备、`try/finally` 守护 `activeValueStack`、`E49 T14` 全绿；M4 变异精准变红 | ✅ |
| **FC-8** | `state_guard.ts` 9/9（`backend/lower/` 0 模块级可变状态）；`patch_census.py` 全表 `S=98 F=41 T=5 R=214 W=161 K=32 G=13`（7 项全部 `+0`） | ✅ |
| **FC-9** | `BASE=develop` vs `CUR=0dba3697` 22 组 4 维输出（`--dump-lower` / 154 份 `--emit-c` / 22 份 `lowerModuleGc` 快照）+ 3 组 CLI 抽检逐字节 **0 diff**；`impact_scan` 四类全 **0**；`orchestrator.ts verify` **50/50** | ✅ |
| **FC-10** | `git diff --name-only develop...0dba3697` 实测 **0 个文件**命中 `backend/js/`（尤其 `arena_elide.ts`）、`backend/c99/`、`verify/`、`sema/`、`runtime/`、`tools/`、`.agents/`、`library/`、`docs/ledger/`；`compiler_architecture_guide.md` §2.5 & §5 坑 9 已刷新，`docs_audit.ts` 0 断链 | ✅ |

### 9.5 修法性质、台账与交接

- **修法性质汇总**：纯结构重构 **根本解决 4 项**（`mono.ts`、`gc_roots.ts`、`gc_guards.ts`、`layout.ts` 4 个巨型闭包函数按清晰语义阶段拆解为显式上下文驱动的顶层函数，并预留 `P39-1`/`M0.3.3`/`FFI-3` 扩展插槽）；补丁 0 项；临时措施 0 项（无新登记、无待退役）。
- **台账与提案**：无需更新台账（本单为纯结构重构，交接单未点名任何 `D/T/G` 台账编号，且 `docs/ledger/` 属并行禁区）；无落地提案。
- **没做 / 交接**：交接单全部 7 项完成标准与第 0 步核对补充全部 9 条要求均已 100% 落实，无遗留项；提交态自检全部通过，交 `claude-acceptance` 独立验收。
