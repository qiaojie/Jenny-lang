# 任务日志：T-20261201-s2-6-2a-lower-layer（`S2.6-2a` 共用降级层 `backend/lower/` 与单测 `E44`）

- **任务 ID：** `T-20261201-s2-6-2a-lower-layer`
- **批次：** `B-20261201-s2-6-2a-lower-layer`
- **交接单：** [`docs/handoff/T-20261201-s2-6-2a-lower-layer.md`](../../handoff/T-20261201-s2-6-2a-lower-layer.md)
- **结构设计卡：** [`docs/plan/archive/s2_6_lower_layer_design.md`](../../plan/archive/s2_6_lower_layer_design.md) v3（§0 第 1 条、§3.1～§3.3、§3.5 第 5 条、§4.5、§6 `FC-1`～`FC-8`、§7.1 `S2.6-2a` 行、§7.2 第 ①～⑳ 格计划层、§7.3 `M1`/`M2`/`M7`）
- **工作分支：** `orch/T-20261201-s2-6-2a-lower-layer`（起点 `59bf2d28`，对照基准 `develop` = `origin/develop` = `5a59e62f`）
- **执行方：** `agy-code`
- **状态：** 🔎 自检通过，待独立验收

---

## 1. G0 基线与计划

- **基准环境**：Node `v26.12.1`，`develop` = `origin/develop` = `5a59e62f`（已含 `S2.6-1` `f8d7c42c`），工作区干净。
- **G0 局部基线**：
  - `compiler` `npx tsc -p .`：0 错误；
  - `E43`：`lower_import_guard：扫描 18 个文件，0 处导入方向违规（白名单 2 项，命中 2 处）；规则自检通过（29/29）。`
  - `patch_census.py` 基线合计：`S=57, F=23, T=7, R=277, W=112, K=39, G=9`。
- **临时措施领号**：运行 `node tools/ledger_seq.ts alloc T --task T-20261201-s2-6-2a-lower-layer` 领得 **`T18`**。
- **影响面预测（纯新增共用降级层与单测，不改检查器/代码生成/运行时行为）**：

```json impact-predict
{
  "expected_new_reject": [],
  "expected_new_accept": [],
  "expected_other_change": []
}
```

---

## 2. G2 先红与 G3 实施记录

### 2.1 G2 先红

先新建 `compiler/tests/lower/gc_lower_tests.ts`（24 项，涵盖设计卡 §7.2 第 ①～⑲ 格计划层断言 + 第 ⑳ 格安全点断言、14 种 `GcTypeDesc` 描述符与确定性、`FC-2`～`FC-7` 失败关闭、8 种 `GcGuardSiteKind` 守卫审计报告与 `S2.5` 语料对照、以及 `heap?` 自递归 / `T?.take()` / `*g` 写检查点 / `Copy` 变体与标量 `for` 对照边界）。在 `compiler/src/backend/lower/` 实现前执行：

- `cd compiler && node tests/lower/gc_lower_tests.ts`：退出码 `1`（`ERR_MODULE_NOT_FOUND: compiler/src/backend/lower/index.ts`），确认先红。

### 2.2 G3 实施内容（提交 `f9150afb`）

1. **新建 `compiler/src/backend/lower/` 四文件**（零模块级可变状态，零 `verify/` / `sema/check.ts` / `backend/js/` / `runtime/` 导入）：
   - [`compiler/src/backend/lower/index.ts`](../../../compiler/src/backend/lower/index.ts)：
     - 统一入口 `lowerModuleGc(input: LowerGcInput): LoweredGcProgram` 与公共类型/函数再导出；
     - 提供后端中立组装函数 `buildLowerGcInput(files, opts)`（仅用 `core/` 与 `sema/` 允许导入），供 `gc_lower_tests.ts` 与后续 `S2.6-3` 的 `gen.ts` 共用，避免收集逻辑分叉；
     - **`LowerGcInput` 新增只读可选字段来由**（设计卡 §3.1 既有字段全保留且无删改）：
       - `constKeys?: ReadonlySet<string>`：结构体/顶层/impl 常量键集，供迁入的 `isStaticPathInCtx` 精确判定 `S.CONST` 静态路径（与 `gen.ts:4084` 一致）；未传时由 `lowerModuleGc` 从 `files`/`structs` 自动推导；
       - `implConstKeys?: ReadonlySet<string>`：`implId#NAME` 关联常量键集，供 `isStaticPathInCtx` 对齐 `gen.ts:4076`；未传时默认空集；
       - `variants?: ReadonlyMap<string, LowerVariantInfo>`：枚举/错误变体索引（含内建 `Ordering` / `FaultCode` / `SlotPut` / `BUILTIN_ERRORS_ALL`），供 `isStaticPathInCtx` 与 `extractPatternBindings` 对齐 `gen.ts:4096, 3059`；未传时由 `lowerModuleGc` 从 `enums` 自动推导；
     - **`LoweredGcProgram` 只读扩展字段**（设计卡 §3.1 既有 8 个字段全部原样保留）：
       - `handlePayloadTypeIdx`：`new handle` 载荷 `payloadGcTypeIdx`（矩阵 ⑯⑰ 与 `S2.6-3` 复用）；
       - `allocTypeIdx`：`new gc` / `new heap` 具体类型 `concreteGcTypeIdx`（矩阵 ⑮ `heap dyn` 的 `typeIdx = 0` 对照与 `S2.6-3` 复用）；
       - `unsupportedHosts`：第 4 类 `@tls static` 含强 `gc` 范围外宿主记录（`FC-4`）。
   - [`compiler/src/backend/lower/gc_typeinfo.ts`](../../../compiler/src/backend/lower/gc_typeinfo.ts)：
     - 唯一调用 `sema/predicates.ts` 的 `mayContainStrongGcType`（`FC-2`）；
     - 14 种 `GcTypeDesc` 与设计卡 §3.3 B 逐字一致，`typeTable[0]` 固定为 `{ idx: 0, key: "<none>", desc: { kind: "none" } }`；按结构化 `canonicalGcTypeKey` 去重与确定性排序；支持通过 `heap?` 自递归结构体的预占槽闭合防栈溢出；
     - `makeWhiteboxDesc` 穷尽 `switch (container)`，`default` 抛内部断言（`FC-5`）；
     - 范围外宿主 `FiberLocal` 抛 `LowerUnsupportedError`，`@tls static` 含强 `gc` 记 `unsupportedHosts`（`FC-4`）；未解析关联投影、未注册名义类型、非穷尽 `TypeRef.ctor` 抛 `LowerUnsupportedError`（`FC-3`）；非拥有视图类型（`[]T` / 栈 `dyn` / 借用 `fn`）在栈槽映射为 `0`、在堆内字段失败关闭；
     - 闭包环境 `registerClosureEnv` 覆盖栈闭包、`heap fn`、`gc fn`，`closureId` 用逻辑位置 `closure@file:line:col`（零地址）。
   - [`compiler/src/backend/lower/gc_roots.ts`](../../../compiler/src/backend/lower/gc_roots.ts)：
     - 覆盖全部 `FnDecl`（自由函数 + `impl` 方法）、`ClosureExpr`、`BlueprintTestBlock`、`BlueprintAssert`（`FC-7`）；
     - 8 类 `ShadowSlotKind`、`compositeRoots`（`stack_local`/`stack_param`/`stack_temp`/`stack_closure_env`）、`returnTransitRoot`、`tempRootByExpr`、`safepoints`、`nullifyPoints`；
     - `W2-4` 所有强 `gc` / `GcTrace` 复合形参（`own` / 默认只读借用 / `mut` / `self`）一律入本帧槽位，`mut` 形参带 `isMutParam: true` 标记；
     - 6 类跨安全点无名临时按 `core/02 §2.1` 从左到右求值序识别；带用户 `drop` 钩子的显式 `drop`/覆写/作用域退出均识别为 `user_drop_hook` 安全点；
     - `FnDecl.isAsync` 或 `AwaitExpr` 抛 `LowerUnsupportedError`（`FC-4`）。
   - [`compiler/src/backend/lower/gc_guards.ts`](../../../compiler/src/backend/lower/gc_guards.ts)：
     - 原样迁移 `gen.ts` 11 个纯分析方法为纯函数；
     - 产出 `guardSites: GcGuardSiteIndex` 与 `guardAuditReport: GcGuardAuditReport`（`schemaVersion: 1`，8 种 `GcGuardSiteKind`、5 种能力、`v0.2` 恒 `elided: false`，`elideReason` 为 `"e1_never_elided"` 或 `"v0.2_no_elision"`，`site` 为 `file:line:col` 无地址，确定性排序）。
2. **临时措施 `T18`（过渡窗口）**：
   - 在 `docs/ledger/compiler.md` 临时措施表追加 **`T18`**（退役条件：`S2.6-3` 让 `gen.ts` 改读 `guardSites` 并删除旧副本）；
   - 在 `lower/gc_guards.ts:1` 与 `gen.ts` 11 个旧方法上方各加 1 行 `// TEMP(T18)` 注释，`gen.ts` 未改任何代码行。
3. **接入回归 `E44` 与 44 项现行口径同步**：
   - `compiler/tools/regress.ts` 新增 `E44`（共用降级层单测），头注释与帮助文案同步 `E1–E44`；
   - `docs/design/specs/tests/regression_catalog.md` §1 新增 `E44` 行，刷新 `E43` 扫描文件数（18 → 22），同步 `E16x` 注释 `E1–E44`；
   - `docs/rules/acceptance_sop.md:24` 同步 `43 项` → `44 项`；
   - `MEMORY.md:122` 在后续 `docs(tasks)` 提交同步 `44 项`（含 `E44`）。
   - **明确未改动的历史/编排器文件**（按交接单 §2.3 第 6 条与 §3 列出）：
     - 历史日志/归档/批次计划：`docs/log/tasks/T-20261201-s2-6-1-neutral-layer.md`、`docs/log/tasks/T-20261201-formal-b3-gc-teardown-k7.md`、`docs/orchestrator/batches/B-20261201-*/plan.md`、`docs/handoff/T-20261201-s2-6-1-neutral-layer.md`；
     - 编排器目录 `tools/orchestrator/` 未触碰。

---

## 3. 11 个迁移函数对照表（`gen.ts` 旧位置 → `lower/gc_guards.ts` 新位置）

（`gen.ts` 行号为本单加 11 行 `// TEMP(T18)` 注释前的原行号 / 加注释后的现行号）

| # | 函数名 | `gen.ts` 旧位置（原 → 现） | `lower/gc_guards.ts` 新位置 | 改动点（仅取上下文方式，判定分支逐条一致） |
| :-: | :--- | :--- | :--- | :--- |
| 1 | `asStrongGcForProjection` | `:5218` → `:5219` | `:350-363` | `this.resolveType(ty)` → `resolveTypeInCtx(ctx, ty)` |
| 2 | `peelLastGcEdge` | `:5231` → `:5233` | `:366-450` | `this.staticPath(cur) !== null` → `isStaticPathInCtx(ctx, cur)`；`this.resolveExprGcTy`/`this.asStrongGcForProjection`/`this.uncheckSeqs`/`this.isRangeExpr` → `ctx` 纯函数；`default` 抛 `LowerUnsupportedError("UNKNOWN_EXPR_NODE", ...)`（同属失败关闭，不依赖 `gen.ts` 私有 `Unsupported`） |
| 3 | `peelGcForIter` | `:5331` → `:5334` | `:453-459` | `this.asStrongGcForProjection` / `this.resolveExprGcTy` / `this.peelLastGcEdge` → 传 `ctx` |
| 4 | `peelGcForPrefix` | `:5340` → `:5344` | `:462-489` | `this.staticPath` / `this.resolveExprArenaTy` / `this.resolveExprGcTy` / `this.uncheckSeqs` → 传 `ctx` |
| 5 | `resolveMethodSelfMode` | `:5440` → `:5445` | `:492-548` | `this.resolveType` / `this.resolveOwnerName` / `this.methods` / `this.visibleTypeParam` / `this.boundAliasCtx` / `this.findTraitNamesMethodSelfMode` → 传 `ctx` |
| 6 | `findTraitNamesMethodSelfMode` | `:5497` → `:5503` | `:551-573` | `this.traits` / `this.resolveOwnerName` / `this.userTraitSupertraits` → 传 `ctx` |
| 7 | `advanceLValueTy` | `:5585` → `:5592` | `:576-597` | `this.memberTy` / `this.resolveType` → `memberTyInCtx` / `resolveTypeInCtx` |
| 8 | `peelLastGcEdgeInLValue` | `:5608` → `:5616` | `:600-622` | `this.declTypes.get(baseCell)` → `ctx.lookupLocalType(baseCell)`；其余同上 |
| 9 | `isNarrowPlacePath` | `:5694` → `:5703` | `:625-636` | `this.staticPath(cur) !== null` → `isStaticPathInCtx(ctx, cur)` |
| 10 | `extractGcNarrowTarget` | `:5712` → `:5722` | `:639-654` | `this.isNullLitExpr` / `this.isNarrowPlacePath` / `this.resolveExprGcTy` / `this.peelLastGcEdge` → 传 `ctx` |
| 11 | `closureHasGcBorrowCaptures` | `:5763` → `:5774` | `:657-666` | `this.resolveExprArenaTy` / `this.peelLastGcEdge` → 传 `ctx` |

---

## 4. 失败关闭防线对照（设计卡 §6 `FC-1`～`FC-8`）

| 编号 | 落地位置（`文件:行号`） | 验证情况 |
| :-: | :--- | :--- |
| **`FC-1`** | `compiler/tools/lower_import_guard.ts`（`S2.6-1` 已落，本单新增 4 文件自动受管） | `E43` 扫描 22 文件（含 `backend/lower/` 4 文件）0 违规、自检 29/29；变异 `L5` 退出码 `1` 变红 |
| **`FC-2`** | `compiler/src/backend/lower/gc_typeinfo.ts:32, 335, 412-416`（唯一调 `mayContainStrongGcType`）、`:208-224`（`assertKnownTypeExpr` 拦截未知 `TypeExpr.kind`） | `E44` #17 断言未知 `TypeExpr.kind` 抛错且 5 类白盒容器经单一谓词合成；变异 `L6` 变红 |
| **`FC-3`** | `compiler/src/backend/lower/gc_typeinfo.ts:339-355`（非穷尽 `TypeRef.ctor`）、`:391-401`（未解析具体关联投影）、`:479-486`（未解析抽象投影）、`:614-620`（未注册名义类型） | `E44` #18 覆盖全部三形态抛 `LowerUnsupportedError`；变异 `L3` 变红 |
| **`FC-4`** | `compiler/src/backend/lower/gc_roots.ts:308-315`（`async fn`）、`:550-556`（`AwaitExpr`）；`compiler/src/backend/lower/gc_typeinfo.ts:388-390, 689-691`（`FiberLocal`）、`:678-704`（`@tls static` 含强 `gc` 记 `unsupportedHosts`） | `E44` #19 覆盖四形态；变异 `L4` 变红 |
| **`FC-5`** | `compiler/src/backend/lower/gc_typeinfo.ts:144-160`（`makeWhiteboxDesc` 穷尽 `switch (container)` + `default` 抛内部断言） | `E44` #20 覆盖 5 类已知白盒容器 + 未知容器抛错 |
| **`FC-6`** | `compiler/src/backend/lower/gc_typeinfo.ts:427-436`（`erased_heap_dyn` / `erased_heap_fn`）、`:489-496`（`type_param`）、`:630-675`（`registerClosureEnv` / `recordAllocType` / `recordHandlePayload`） | 计划层描述符生成与 `typeIdx = 0` 对照已由 `E44` #9、#10、#11、#15 锁定；运行期 `traceByDesc`/`detachByDesc` 断言归 `S2.6-2b` |
| **`FC-7`** | `compiler/src/backend/lower/gc_roots.ts:688-705`（`ClosureExpr`）、`:1112-1155`（顶层 `FnDecl`、`ImplDecl` 方法、`BlueprintTestBlock`、`BlueprintAssert` 全覆盖） | `E44` #21 覆盖全部 4 类单元 + 嵌套闭包均产出 `FnShadowPlan`；`gen.ts` 侧缺计划即断言归 `S2.6-3` |
| **`FC-8`** | 计划层：`compiler/src/backend/lower/gc_roots.ts:386-395`（`W2-4` 全部强 `gc`/复合形参入槽并标 `isBorrowedParam`/`isMutParam`）与 `:928-935`（覆写写穿/刷新点 `nullifyPoints`） | 计划层已由 `E44` #2、#13 与变异 `L1` 锁定；运行期 `boundCells[i]` 写穿同步校验与 `STALE_SLOT_MISMATCH` 归 `S2.6-2b` / `S2.6-3` |

---

## 5. G4 提交态实测与撤回变异

- **提交态对象**：`f9150afb`（`git archive HEAD` 干净导出副本，符号链接 `compiler/node_modules`）

### 5.1 全量回归与工具链类型检查

| 门禁 | 命令 | 实测结果 |
| :--- | :--- | :--- |
| 导出副本全量回归（44 项） | `cd "$D/compiler" && node tools/regress.ts` | ✅ **44 / 44 项通过**（总耗时 `333.2s`）：E1/E2/E3/E26 四 `*-check` 零漂移；E19 `tsc 0 错误`；E37 `15/15`；E40 `62 文件 0 绕过`；E42 `predicate 120/120, matrix 198/198 (compiler_lags=16, formal_lags=0)`；E43 `22 文件 0 违规 (29/29)`；E44 `24 通过，0 失败` |
| 回测清单覆盖校验 | `cd "$D/compiler" && node tools/regress.ts --catalog` | ✅ 出处 `309` 个 ID，清单 `309` 个 ID，一致 |
| 顶层工具链类型检查 | `npm --prefix tools run typecheck` | ✅ 0 错误 |
| 补丁指标（对 `origin/develop`） | `python3 docs/tests/patch_census.py compiler "$D/compiler"` | `S=57 (+0), F=23 (+0), T=7 (+0), R=277 (+0), W=112 (+0), K=39 (+0), G=9 (+0)`；临时措施新增登记 `T18`（见台账 `docs/ledger/compiler.md`） |

### 5.2 六刀撤回变异（导出副本上逐刀执行，均未提交）

| 变异 | 撤回内容 | 门禁 | 实测退出码与失败输出行 |
| :-: | :--- | :-: | :--- |
| **`L1`**（`M1`） | `gc_roots.ts` 撤回 `W2-4` 借用形参入槽（`isBorrowed ? null : ...`） | `E44` | 退出码 `1`：`gc_lower_tests：20 通过，4 失败`；`not ok - 矩阵 ②（W2-4）：... AssertionError: 只读借用形参须进 direct_param 且 isBorrowedParam=true` |
| **`L2`**（`M2`） | `gc_typeinfo.ts` 撤回 `heap_box` 穿透（返回 `0`） | `E44` | 退出码 `1`：`gc_lower_tests：20 通过，4 失败`；`not ok - 矩阵 ⑧⑨`、`not ok - 矩阵 ⑫：多层独占盒 heap heap Node ...` |
| **`L3`**（`FC-3`） | `gc_typeinfo.ts` 让未解析具体关联投影静默返回 `0` | `E44` | 退出码 `1`：`gc_lower_tests：23 通过，1 失败`；`not ok - FC-3：... AssertionError: Missing expected exception: FC-3：未解析具体关联投影必须抛 LowerUnsupportedError` |
| **`L4`**（`FC-4`） | `gc_roots.ts` 去掉 `async fn` 的 `LowerUnsupportedError` | `E44` | 退出码 `1`：`gc_lower_tests：23 通过，1 失败`；`not ok - FC-4：... AssertionError: Missing expected exception: FC-4：async fn 必须抛 LowerUnsupportedError` |
| **`L5`**（`M7`） | `gc_roots.ts` 插入 `import { checkOwnership } from "../../verify/ownership_checker.ts"` | `E43` | 退出码 `1`：`lower_import_guard：发现 1 处违反架构导入方向的导入：- src/backend/lower/gc_roots.ts:33 -> ../../verify/ownership_checker.ts（规则：backend/lower/ 禁止导入 verify/）` |
| **`L6`**（`FC-2`） | `gc_typeinfo.ts` 在谓词调用处特判漏掉 `SlotBuf` 返回 `"no"` | `E44` | 退出码 `1`：`gc_lower_tests：22 通过，2 失败`；`not ok - 矩阵 ⑧⑨`、`not ok - FC-2：未知 TypeExpr.kind 抛内部断言；全部 5 类白盒容器经单一谓词正确合成` |

---

## 6. 需留意事项（告知）

1. **新登记临时措施 `T18`**：因 `S2.6-2a` 不改 `gen.ts` 代码逻辑，11 个纯分析型 `O` 定位与 `self` 模态函数在 `gen.ts` 与 `lower/gc_guards.ts` 间短暂并存两份，已按交接单 §2.2 领号 **`T18`** 登记在 `docs/ledger/compiler.md` 临时措施表，并在 `gc_guards.ts:1` 与 `gen.ts` 11 处旧方法上方加 `// TEMP(T18)` 注释；`S2.6-3` 接入 `lower/` 后须一并删除旧副本并退役 `T18`。
2. **`heap? B` 描述符形状口径**：`gc_typeinfo.ts` 对 `gc? U` 输出 `{ kind: "gc_ref", nullable: true }`，对非 `gc` 复合体的 `T?`（包括 `(gc A, i64)?`、`heap? B`、`heap? dyn Trait`、`heap? fn`）统一输出 `{ kind: "nullable", innerIdx }`（外包 `heap_box` / `erased_heap_dyn` / `erased_heap_fn`），避免运行期 `heap_box` / 擦除分支在遇 `null` 时发生空值解包歧义，且与 `S2.6-2b` `RuntimeGcTypeDesc` 14 种 `kind` 契约完全兼容。
3. **空字面量哨兵 `TypeName("null")` 兼容**：`decl_check` 为 `NullExpr` 写入的 `e.ty` 是未注册的 `TypeName { path: ["null"] }`；`gc_typeinfo.ts` 在 `FC-3` 未注册名义类型检查之前将其显式映射为 `typeIdx = 0`，并在 `gc_roots.ts` 跳过 `NullExpr`/`LiteralExpr` 的临时根分配。
4. **`LowerGcInput` / `LoweredGcProgram` 可选只读扩展**：在不删改设计卡 §3.1 任何既有字段的前提下，为 `LowerGcInput` 补充 4 个可选只读索引字段（`constKeys`、`implConstKeys`、`implConstNames`、`variants`，缺省时自动推导），为 `LoweredGcProgram` 补充 `defaultMethodPlans`、`defaultMethodClosurePlans`、`defaultMethodClosureEnvTypeIdx`、`handlePayloadTypeIdx`、`allocTypeIdx`、`unsupportedHosts`，并在 `FnShadowPlan` 补充 `nullifyPoints`、在 `GcGuardSiteInfo` 补充 `ownerImpl`、在 `GcGuardSiteIndex` 补充 `byDefaultMethod`，供 `E44` 计划层断言与 `S2.6-3` 的 `gen.ts` 消费。

---

## 7. 流程摩擦

无。

---

## 8. 没做 / 交接

- **实现提交**：首轮 `f9150afb`；返工 1 `9a8d8466`；返工 2 `6d0ec524`。
- **修法性质汇总**：
  - 根本解决（新模块单一真值源与两轮返工结构修复）：`backend/lower/{index,gc_typeinfo,gc_roots,gc_guards}.ts` 与 `E44` 单测（含首轮 1 项 + 返工 1 F1～F4 4 项 + 返工 2 R1～R3 3 项）；
  - 临时措施：`T18`（`gen.ts` 11 个旧分析方法与 `lower/gc_guards.ts` 过渡并存，计划随 `S2.6-3` 退役）；
  - 补丁：0 项；`patch_census` 增减全项 `+0`。
- **台账说明**：首轮已登记 `T18`；返工轮未引入新临时措施、无需变更台账条目。
- **已知未做（按交接单 §3 归后续单）**：
  - `gen.ts` / `run.ts` / `jenny.ts` 消费 `lower/` 及删除 `gen.ts` 11 个旧副本（归 `S2.6-3`）；
  - `compiler/runtime/` 审计模式与 `B2` 24 向量回放（归并行单 `S2.6-2b`）；
  - 范围外宿主（`async` 帧、`@tls static`、`FiberLocal`）的实现（归 `v0.4` / `D274`，本单仅失败关闭）。
- **准出状态**：🔎 自检通过，待独立验收（`claude-acceptance`）。

---

## 9. 返工轮（决策 Q1 选 A：F1～F4 修复与提交态实测）

- **触发来源**：独立验收报告 [`2026-12-01_s2_6_2a_lower_layer_acceptance.md`](../../tests/2026-12-01_s2_6_2a_lower_layer_acceptance.md)（`94077717`）与人工决策 Q1 选 A（`e55310b8`）。
- **实现提交**：`9a8d8466`（`[agy-code] feat(compiler): S2.6-2a 返工——Trait 默认方法逐 impl 展开（F1/Q1=A）、drop 钩子类型实参传递（F2）与守卫精确能力锁定（F3/F4）`）。

### 9.1 G2 先红

在 `compiler/tests/lower/gc_lower_tests.ts` 先行新增 F1（#25 Trait 默认方法逐 `impl` 展开）、F2（#26 容器与泛型传递 `user_drop_hook` 安全点）与 F3（#22 全 8 类守卫点位含 `closure_capture` 只读/`mut` 对照的精确 `deepEqual` 能力断言）用例，在修改实现前执行：

- `cd compiler && node tests/lower/gc_lower_tests.ts`：退出码 `1`，**`24 通过，2 失败`**（#25 报 `Cannot read properties of undefined (reading 'get')` 缺 `defaultMethodPlans`，#26 报 `vec_res_exit 期望至少 1 处 user_drop_hook 安全点，实得 0`），确认先红。

### 9.2 返工修复明细（全部属根本解决，零临时补丁）

| 项 | 问题 | 修法性质 | 改动位置与摘要 |
| :-: | :--- | :-: | :--- |
| **F1（Q1=A）** | Trait 默认方法体未被 `lower/` 降级 | 根本解决 | `gc_typeinfo.ts` 新增 `defaultMethodClosureEnvTypeIdx` 与 `registerClosureEnv(..., ownerImpl, ownerPrefix)` 按 `impl` 隔离缓存；`gc_guards.ts` `GcGuardSiteInfo` 增可选 `ownerImpl`、`GcGuardSiteIndex` 增 `byDefaultMethod`、`ImplDecl` 循环对齐 `gen.ts:1523-1565` 展开未覆写的默认方法体（含 `Self` 与泛型 trait 类型实参替换、内层闭包透传 `ownerImpl`）；`gc_roots.ts` `lowerModuleRoots` 同序按 `impl` 展开并产出 `defaultMethodPlans` 与 `defaultMethodClosurePlans`（KA 守卫从 `byDefaultMethod.get(ownerImpl)` 按 `impl` 隔离读取）；`index.ts` `buildLowerGcInput` 二遍登记未覆写默认方法到 `methods`（`viaDefault: true`），`LoweredGcProgram` 追加 3 个只读展开表字段。 |
| **F2** | `hasTransitiveUserDrop` 不跟进 `TypeName` 类型实参 | 根本解决 | `gc_roots.ts:hasTransitiveUserDrop` 对齐 `ownership_checker.ts:2757` `containsUserDrop`：先递归检查非 const 类型实参（覆盖 `Vec<Res>`/`SlotBuf<Res>`/`HashMap` 等白盒容器、结构化内建及嵌套 `W<W<Res>>`），并在遍历结构体字段与枚举载荷时用 `substTypeParamsStatic` 代入泛型实参，同时补齐 `handle(own)` 分支。 |
| **F3** | 4 类守卫点位能力集合未逐项锁定（变异 A5/A15/A18/A19/A20 存活） | 根本解决 | `gc_lower_tests.ts` #22 补 `fn[mut r = g.x]` 对照并对全部 8 种 `GcGuardSiteKind`（含 `closure_capture` 只读与 `mut` 两类）逐一 `assert.deepEqual` 锁定完整 `capabilities` 数组。 |
| **F4** | 3 项非阻塞对齐建议 | 根本解决 | ① `gc_guards.ts` `call_arg_mut`/`call_arg_read` 的 `span` 改为 `arg.value.span`（对齐 `gen.ts:5016`，`E44` #23 新增列号锁定）；② `index.ts`/`gc_guards.ts`/`gc_roots.ts` 将 `impl` 关联常量从 `constKeys` 拆出至 `implConstNames`，仅在 `e.inst?.call?.implId !== undefined` 时命中（对齐 `gen.ts:4076`）；③ `index.ts:buildLowerGcInput` 补充 JSDoc 注明调用方须先完成 `installNameTable`。 |

### 9.3 返工提交态实测（提交 `9a8d8466`，干净 `git archive HEAD` 导出副本）

1. **全量回归与工具链类型检查**：
   - 导出副本 `cd "$D/compiler" && node tools/regress.ts`：✅ **44 / 44 项通过**（总耗时 `335.7s`）：E1/E2/E3/E26 四 `*-check` 零漂移；E19 `tsc 0 错误`；E37 `15/15`；E40 `62 文件 0 绕过`；E42 `predicate 120/120, matrix 198/198 (compiler_lags=16, formal_lags=0)`；E43 `22 文件 0 违规 (29/29)`；**E44 `26 通过，0 失败`**。
   - 导出副本 `cd "$D/compiler" && node tools/regress.ts --catalog`：✅ 出处 `309` 个 ID，清单 `309` 个 ID，一致。
   - `npm --prefix tools run typecheck`：✅ 0 错误。
   - `python3 docs/tests/patch_census.py compiler compiler`：合计 `S=57 (+0), F=23 (+0), T=7 (+0), R=277 (+0), W=112 (+0), K=39 (+0), G=9 (+0)`。
2. **验收留出探针复跑核对（只读运行，未修改探针文件）**：
   - `p_trait_default_method.ts`：`gen` 守卫 `[ 'gcAssignWrite@p.jn:7:5' ]` 与 `lower` 守卫 `[ 'write_checkpoint@p.jn:7:5/S.bump_via' ]` 完全一致；
   - `p_drop_hook_transitive.ts`：`vec_res` 与 `generic_wrap` 均正确识别 `user_drop_hook` 作用域退出安全点；
   - `guard_diff_spec_corpus.ts`：含 `gc` 接受单元 46 个，lower 抛错 0，45/46 点位完全一致，唯一 1 处（`E0215-P2.jn:11:3` `for x in d.items` 标量 `Vec<i64>`）为已说明的 lower 精确排除 `Copy` 元素遍历。
3. **8 刀返工撤回变异实测（导出副本逐刀执行，全部精准变红，已清理副本）**：

| 变异 | 撤回内容 | 门禁 | 实测结果 |
| :-: | :--- | :-: | :--- |
| **`A5`** | `gc_guards.ts` `closure_capture` `mut` 能力降为 `["KA", "KB_Read"]` | `E44` | 退出码 `1`（25 通过，1 失败：#22 8 类守卫点位） |
| **`A15`** | `gc_guards.ts` `for_unique_iter` 能力降为 `["KA"]` | `E44` | 退出码 `1`（25 通过，1 失败：#22 8 类守卫点位） |
| **`A18`** | `gc_guards.ts` `nullable_narrow` 能力降为 `["KA"]` | `E44` | 退出码 `1`（25 通过，1 失败：#22 8 类守卫点位） |
| **`A19`** | `gc_guards.ts` `match_pat_borrow` 能力降为 `["KA"]` | `E44` | 退出码 `1`（25 通过，1 失败：#22 8 类守卫点位） |
| **`A20`** | `gc_guards.ts` `closure_capture` 只读能力降为 `["KA"]` | `E44` | 退出码 `1`（25 通过，1 失败：#22 8 类守卫点位） |
| **`M-F1`** | `gc_roots.ts` 关闭 `ImplDecl` 内 Trait 默认方法展开 | `E44` | 退出码 `1`（25 通过，1 失败：#25 F1） |
| **`M-F2`** | `gc_roots.ts` 关闭 `hasTransitiveUserDrop` 的 `typeArgs.some` | `E44` | 退出码 `1`（25 通过，1 失败：#26 F2） |
| **`M-F4`** | `gc_guards.ts` 将 `call_arg_mut` 的 `span` 退回 `arg.span` | `E44` | 退出码 `1`（25 通过，1 失败：#23 `pos_all`） |

---

## 10. 返工第 2 轮（返工复核 R1～R3：FC-7 去占位与 B5/B6/B7/B9 测试锁）

- **触发来源**：返工复核报告 [`2026-12-01_s2_6_2a_lower_layer_acceptance_rework.md`](../../tests/2026-12-01_s2_6_2a_lower_layer_acceptance_rework.md)（`b7cfbce9`，`test_gap` 退回返工）。
- **实现提交**：`6d0ec524`（`[agy-code] fix(compiler): S2.6-2a 返工 2——移除默认方法内闭包顶层占位条目（FC-7）并补齐 B5/B6/B7/B9 测试锁`）。

### 10.1 G2 先红

先在 `compiler/tests/lower/gc_lower_tests.ts` 补全 R1①（`cap_self` `fn[own a]` 捕获 `a: Self` 随 `PlainS`/`GcS` 变化）、R1②（`ka_ops` 3 个 `temp_ka_guard` 槽与 `byDefaultMethod` 逐一对应）、R1③（`gp.look()` 与 `gp.touch_mut()` 双向 `viaDefault` 能力）、R2（断言默认方法内闭包不进入顶层 `fnPlans` / `closureEnvTypeIdx`）与 R3（`handle(own) Res` 作用域退出 `user_drop_hook`），在删除占位写入前执行：

- `cd compiler && node tests/lower/gc_lower_tests.ts`：退出码 `1`，**`25 通过，1 失败`**（`AssertionError: 默认方法内闭包不得写入顶层 fnPlans 占位条目`），确认先红。

### 10.2 返工 2 修复明细（全部属根本解决，零临时补丁）

| 项 | 问题 | 修法性质 | 改动位置与摘要 |
| :-: | :--- | :-: | :--- |
| **R2（FC-7）** | 默认方法内闭包首个 `impl` 被写入顶层 `fnPlans` / `closureEnvTypeIdx`，削弱 FC-7 失败关闭 | 根本解决 | 删除 `gc_roots.ts` 的 `if (!fnPlans.has(e)) fnPlans.set(e, clPlan)` 与 `gc_typeinfo.ts` 的 `if (!closureEnvTypeIdx.has(closure)) closureEnvTypeIdx.set(closure, idx)`；在 `index.ts` `LoweredGcProgram` 注释明确默认方法及其内层闭包仅入 `defaultMethod*` 索引；`E44` #25 断言 `program.fnPlans.has(cl) === false` 与 `program.closureEnvTypeIdx.has(cl) === false`。 |
| **R1①（B5 锁）** | 多 `impl` 闭包环境隔离缺“捕获随 `Self` 变化”的区分用例 | 根本解决 | `E44` #25 新增 `Bump.cap_self(self, own a: Self)` 内含 `fn[own a]`，按 `PlainS`（先，无 gc）→ `GcS`（后，含 gc）顺序断言 `PlainS` 的 `defaultMethodClosureEnvTypeIdx === 0` 且无 `stack_closure_env`，`GcS` 非 0 且描述为 `closure_env{a: struct GcS}`。 |
| **R1②（B9 锁）** | 默认方法计划的 `temp_ka_guard` 槽未锁定 | 根本解决 | `E44` #25 新增 `Bump.ka_ops(self, g: gc N)`（`g.wr()`、`bump_n(mut *g)`、`g.rd()`），断言 `PlainS`/`GcS` 各自 `defaultMethodPlans` 精确分配 3 个 `temp_ka_guard` 槽，且 `astNode` 顺序与 `byDefaultMethod` 3 处守卫点位逐一相等。 |
| **R1③（B7 锁）** | `viaDefault` 调用侧缺只读默认方法断言 | 根本解决 | `E44` #25 新增只读默认方法 `Bump.look(self)`，断言 `gp.look()` 得 `["KA", "KB_Read"]`、`gp.touch_mut()` 得 `["KA", "KB_Reserve", "KB_Write"]`。 |
| **R3（B6 锁）** | `handle(own)` 分支缺 `user_drop_hook` 测试锁 | 根本解决 | `E44` #26 新增 `handle_own_res_exit`（`val hh: handle(own) Res = new handle Res { id: 6 }`），断言作用域退出含 `scope_exit drop hh` `user_drop_hook` 安全点。 |

### 10.3 返工 2 提交态实测（提交 `6d0ec524`，干净 `git archive HEAD` 导出副本）

1. **全量回归与工具链类型检查**：
   - 导出副本 `cd "$D/compiler" && node tools/regress.ts`：✅ **44 / 44 项通过**（总耗时 `331.7s`）：E1/E2/E3/E26 四 `*-check` 零漂移；E19 `tsc 0 错误`；E37 `15/15`；E40 `62 文件 0 绕过`；E42 `predicate 120/120, matrix 198/198 (compiler_lags=16, formal_lags=0)`；E43 `22 文件 0 违规 (29/29)`；**E44 `26 通过，0 失败`**。
   - 导出副本 `cd "$D/compiler" && node tools/regress.ts --catalog`：✅ 出处 `309` 个 ID，清单 `309` 个 ID，一致。
   - `npm --prefix tools run typecheck`：✅ 0 错误。
   - `patch_census`：合计全项 `+0`（无需更新台账）。
2. **7 刀返工 2 撤回变异实测（导出副本逐刀执行，7 / 7 精准变红，已清理副本）**：

| 变异 | 撤回内容 | 门禁 | 实测结果 |
| :-: | :--- | :-: | :--- |
| **`B5`** | `gc_typeinfo.ts` `registerClosureEnv` 对 `ownerImpl !== null` 复用首个 `impl` 缓存 | `E44` | 退出码 `1`（25 通过，1 失败：#25 `GcS 含 gc，cap_self 闭包的 defaultMethodClosureEnvTypeIdx 须非 0`） |
| **`B6`** | `gc_roots.ts` 撤回 `handle(own)` 的 drop 传递分支 | `E44` | 退出码 `1`（25 通过，1 失败：#26 `handle_own_res_exit 期望至少 1 处 user_drop_hook 安全点，实得 0`） |
| **`B7`** | `index.ts` 撤回 `buildLowerGcInput` 的 `viaDefault` 方法表登记 | `E44` | 退出码 `1`（25 通过，1 失败：#25 `gp.look() 调用只读默认方法须得 KA+KB_Read`） |
| **`B9`** | `gc_roots.ts` 默认方法 KA 槽返回 `[]` | `E44` | 退出码 `1`（25 通过，1 失败：#25 `PlainS.ka_ops 计划须分配精确 3 个 temp_ka_guard 槽`） |
| **`B9b`** | `gc_roots.ts` 默认方法 KA 槽改读全局 `byFn`（跨 impl 合并） | `E44` | 退出码 `1`（25 通过，1 失败：#25 `PlainS.ka_ops 计划须分配精确 3 个 temp_ka_guard 槽`） |
| **`M-R2a`** | `gc_roots.ts` 恢复向顶层 `fnPlans` 写默认方法闭包首个 `impl` 占位 | `E44` | 退出码 `1`（25 通过，1 失败：#25 `默认方法内闭包不得写入顶层 fnPlans 占位条目`） |
| **`M-R2b`** | `gc_typeinfo.ts` 恢复向顶层 `closureEnvTypeIdx` 写默认方法闭包首个 `impl` 占位 | `E44` | 退出码 `1`（25 通过，1 失败：#25 `默认方法内闭包不得写入顶层 closureEnvTypeIdx 占位条目`） |
