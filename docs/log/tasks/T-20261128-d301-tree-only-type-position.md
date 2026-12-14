# 任务日志：T-20261128-d301-tree-only-type-position

- **任务**：`D301` 收口——句柄载荷与 `gc` 对象的 `TreeOnly` 按类型位置统一报 `E0335`，`ThreadLocal<T>` 具体类型位置补报 `E0713`
- **批次 / 分支**：`B-20261128-d301-tree-only-type-position` / `orch/T-20261128-d301-tree-only-type-position`
- **基线 `HEAD`**：`abf6deaf`（对照基准 `origin/develop`）
- **执行方**：`agy-code`（实施线；当前状态：🔎 自检通过，待独立验收）
- **实施提交**：`971c8f19`（`feat(spec+compiler)`）
- **交接单**：[`T-20261128-d301-tree-only-type-position.md`](../../handoff/T-20261128-d301-tree-only-type-position.md)
- **依据裁定**：[`D301` 裁定单](../../plan/archive/2026-11-28_d301_tree_only_host_ruling.md)（用户 2026-11-28 裁定 ① 选 A、② 按编译器缺口修；开跑前确认 `gc(weak) T` 同判选 A）；台账 [`D301`](../../ledger/compiler.md#d301)

---

## 1. 第 0 步设计卡

### 1.1 现状核查与触点清单

检索目录与关键词：
- 编译器：`compiler/src/` 检索 `E0335|E0713|TreeOnly|isTreeOnly|post_inst|ThreadLocal|DomainBound|isDomainBound`；`compiler/src/core/ast.ts` 检索 `TypeExpr|TypeName|TypeRef|NON_CHILD_KEYS`；
- 全仓语料/库/基准/探针：`library/`、`benchmarks/`、`compiler/tests/`、`docs/tests/` 检索 `ThreadLocal` 与 `E0106-N63|E0227-N35|E0227-N36|E0227-N37`，并在导出副本原型上对全仓 6,538 个 `.jn`/`.jni` 实跑 `impact_scan`（默认与 `--allow-vnext` 两遍）。

#### 1) 规范触点

| 文件与条款 | 现状 | 本单改动 |
| :--- | :--- | :--- |
| [`docs/design/specs/next/05_handle_and_runtime_borrow.md`](../../design/archive/v0.2-working-specs/specs/next/05_handle_and_runtime_borrow.md) §5.3（L447–L455） | L449 写“句柄载荷（`new handle T` 的 `T`）”；L450 写“`gc` 对象类型（`new gc T` 的 `T`）”；L455“实现归属”仍把 `gc` 标为 gap | L449 改为“句柄载荷（`handle T` / `handle(own) T` 的 `T`，含 `new handle T`）”；L450 改为“`gc` 对象类型（`gc T` / `gc(weak) T` 的 `T`，含 `new gc T`）”；补写按类型位置统一判（字段、形参、返回、局部、类型实参、别名展开与构造点同一口径，具体类型与泛型实例化一致，`D301`，用户 2026-11-28）；刷新 L455 实现归属段 |
| [`docs/design/specs/next/08_diagnostics_registry.md`](../../design/archive/v0.2-working-specs/specs/next/08_diagnostics_registry.md) `E0335`（L116） | 未注明句柄载荷与 `gc` 对象按类型位置判 | `E0335` 判定列补“句柄载荷与 `gc` 对象按类型位置判（`D301`）”；跑 `diag-sync` 与四个 `*-check` 确认零漂移 |
| [`docs/design/specs/next/02_concurrency_and_fiber.md`](../../design/archive/v0.2-working-specs/specs/next/02_concurrency_and_fiber.md) §7.2（L518、L543） / [`core/00`](../../design/archive/v0.2-working-specs/specs/core/00_memory_model.md) A12（L481） / [`next/01`](../../design/archive/v0.2-working-specs/specs/next/01_traits_and_generics.md) §4.1 K1 第 4 条（L570） | 原文已明确按类型良构谓词 / `ThreadLocal<T>` 类型约束表述 | 只对照不改正文 |

#### 2) 编译器流水线逐阶段核查与触点

按 [`compiler_architecture_guide.md`](../../rules/compiler_architecture_guide.md) §1 逐阶段核对，**不新增任何模块级状态表或平行索引表**（满足 `E37` 零新增模块级可变状态、`E40` 约束展开经 `expandTypeParamConstraints`、单一真值谓词出口 `predicates.ts`）：

| 流水线阶段 / 文件 | 现状与定位（`abf6deaf`） | 本单改动 |
| :--- | :--- | :--- |
| 前端解析与门禁（`rd_parser.ts` / `feature_gate.ts` / `type_wellformed.ts`） | `handle`/`gc` 已放开，`ThreadLocal` 仍在 `DEFERRED_HOSTS`（`type_wellformed.ts:87`）按 `E0109` 门禁（`--allow-vnext` 放开） | 不改 |
| Core 降级与名字解析（`core/lower.ts` / `resolve/resolver.ts`） | 类型名身份键由 `resolver` 唯一写入 `TypeName.declKey`，本地遮蔽 `struct ThreadLocal<T>` 记入 `dc.in.idx.structs` | 不改 |
| [`compiler/src/verify/decl_check/post_inst.ts`](../../../compiler/src/verify/decl_check/post_inst.ts) | `POST_INST_TYPE_RULES` 的 `handle_tree_only`（L219–234）、`gc_tree_only`（L236–251）、`thread_local_domain_bound`（L253–267）各自内联调用 `treeOnlyType` / `domainBoundType`，仅在 `subst.inner !== orig.inner` 时触发 | **改（单一判定入口）**：提炼并导出 3 个纯辅助函数：① `checkRefCtorTreeOnlyHost(dc, t, instLabel?)`（统一判 `handle` / `handle(own)` / `gc` / `gc(weak)` 载荷的 `TreeOnly`，排除 `TypeDyn`/`TypeFn` 合法或已报错擦除形态及已由 `E0304`/`E0305` 拦下的嵌套构造器/`T?`）；② `checkThreadLocalDomainBound(dc, t, instLabel?)`（统一判内建 `ThreadLocal<T>` 的 `DomainBound`，排除用户同名遮蔽 `structs`/`onlyEnums`/`typeAliases`）；③ `hasDiagAt(dc, code, span, sameLineOnly?)`。`POST_INST_TYPE_RULES` 三条规则直接复用前两个函数，且先检查 `orig` 本身未触发（防止 `struct Bad<T> { c: gc Wrap<T> }` 定义处与实例化点双报） |
| [`compiler/src/verify/decl_check/bounds.ts`](../../../compiler/src/verify/decl_check/bounds.ts) | `checkErrorDeclsAndTypeTree` → `walkTypes`（L1003–1362）遍历全文件 `TypeExpr`，此前 `TypeRef` 分支（L1084–1113）只查 `E0304`/`E0323`/`Boxable`/`ArenaStorable`，不查 `E0335`；`TypeName` 分支（L1155–1312）不查 `ThreadLocal<T>` 的 `E0713`；`TypeArray.lenExpr` 在 L1322 被整体跳过 | **改（具体类型位置唯一落点）**：① `TypeRef` 分支调用 `checkRefCtorTreeOnlyHost(dc, resolveSelfIn(nextSelfType, t))`，经 `!hasDiagAt(dc, E0335, tSpan)` 去重后报 `E0335`；② `TypeName` 分支调用 `checkThreadLocalDomainBound(dc, resolveSelfIn(nextSelfType, t))`，经 `!hasDiagAt(dc, E0713, tSpan)` 去重后报 `E0713`；③ 跨模块导入的非泛型值类型别名（`decl.kind === "TypeAliasDecl" && decl.typeParams.length === 0 && decl.targets.length === 1 && decl.span.file !== t.span.file`）展开后递归复查 `checkRefCtorTreeOnlyHost` / `checkThreadLocalDomainBound` 并报在 `tSpan`；④ `TypeArray` 的 `lenExpr.kind === "TypeQueryExpr"` 分支（L1132）补走 `walkTypes(t.lenExpr.targetType, ...)` 防止 `[sizeof<gc G>()]u8` 漏检 |
| [`compiler/src/verify/decl_check/check.ts`](../../../compiler/src/verify/decl_check/check.ts) | L761–767 检查 `new handle` 载荷 `TreeOnly` 报 `E0335` | **改（同行去重）**：加 `!hasDiagAt(dc, E0335, e.span, true)`（与 `arena_typing.ts:167` `dedupSameLine` 同口径），保证 `val x: handle(own) G = new handle G { ... }` 同行不双报，无标注 `val x = new handle G { ... }` 照报 |
| [`compiler/src/verify/gc/gc_typing.ts`](../../../compiler/src/verify/gc/gc_typing.ts) | L395–402 `checkGcNewExpr` 检查非闭包 `new gc` 载荷 `TreeOnly` 报 `E0335` | **改（同行去重）**：加 `!hasDiagAt(dc, E0335, e.span, true)`，保证 `val x: gc G = new gc G { ... }` 同行不双报，无标注 `new gc` 与 `new gc fn[own ...]` 闭包捕获照报 |
| [`compiler/src/verify/decl_check/decl_rules.ts`](../../../compiler/src/verify/decl_check/decl_rules.ts) | L763–773 在 `StaticDecl` 分支单独写了一套 `isThreadLocal` + `domainBoundType` 报 `E0713` | **改（消除平行实现）**：删去 L763–773 重复检查，改由 `walkTypes` 唯一入口覆盖 `StaticDecl.type` 与全部类型位置（`StaticDecl` 的 `E0704` 与 `Send` 检查不动） |
| `predicates.ts` / `ownership_checker.ts` / `backend/js/` / `formal/` | 谓词定义、`E42` 形式化向量、运行时均不受类型位置检查入口迁移影响 | 不改（注：`ownership_checker.ts:3572/3587` 的 `isReadGuardTy` 在裁定 A 后转为防御分支，保留不动） |

- **修法性质**：**根本解决**（在类型树唯一遍历 `walkTypes` 上复用 `post_inst.ts` 同源函数，同时删除 `decl_rules.ts` 里的 `ThreadLocal` 平行判断，不新增侧信道或临时措施）。

### 1.2 改什么 / 不改什么

**改什么：**
1. 编译器：`post_inst.ts` 抽共享检查函数并接入 `bounds.ts:walkTypes`（含 `resolveSelfIn`、`TypeArray.lenExpr` `TypeQueryExpr`、跨模块非泛型别名展开），`check.ts` 与 `gc_typing.ts` 补同行去重，`decl_rules.ts` 删除重复的 `StaticDecl` `E0713` 分支。
2. 规范：仅按裁定改措辞（`next/05` §5.3 非树宿主与实现归属、`next/08` `E0335` 行），并同步跑 `diag-sync` 与四个 `*-check`。
3. 语料与回测清单：新增 `handle` / `handle(own)` / `gc` / `gc?` / `gc(weak)` 与 `ThreadLocal` 各具体类型位置反例、去重/边界反例、对照正例（一分支一文件）；改写 `E0106-N63`、`E0227-N35`～`N37` 4 条既有夹具并保住原检验目标；更新 `regression_catalog.md` 与台账 `D301`、本批次 `fuzz_seeds.json`。

**不改什么：**
- 不改其他非树宿主（`shared`、`@tls static` 本身、`LocalChannel`、`CompletionFuture`/`CompletionSender`）的类型位置口径；
- 不改擦除点（`heap dyn` / `gc dyn` / `heap fn` / `gc fn`）的 `E0335` 逻辑；
- 不改 `TreeOnly` / `DomainBound` 谓词本身的定义（`predicates.ts` 与 `formal/` 零改动）；
- 不碰运行时（`compiler/runtime/`、`backend/js/`）；
- 不改全局 `docs/tests/fuzz_seeds.json`（只新建/追加本批次 `docs/orchestrator/batches/B-20261128-d301-tree-only-type-position/fuzz_seeds.json`，号段 `[1094274000, 1094275000)`，首号 `1094274000`，已核对全局表未使用）。

### 1.3 报告位置与去重口径（交接单 §1 第 2 条、§4 第 2 项）

| 写法 | 报几条 | 报告位置 | 机制与说明 |
| :--- | :---: | :--- | :--- |
| 普通类型位置：`struct H { h: handle(own) G }`、`fn f(x: gc(weak) G)`、`val x: gc? G = null` | 1 | `TypeRef` 自身位置（`handle(own) G` / `gc(weak) G` / `gc? G` 的 `TypeRef` 起点） | `walkTypes` 访问每个 `TypeRef` 报 1 条 |
| 嵌套类型实参：`fn f(xs: Vec<gc G>)`、`fn f(t: (i64, handle G))`、`[4]gc? G` | 1 | 内层 `gc G` / `handle G` 位置 | `walkTypes` 递归进 `segArgs` / `items` / `elem`，只在实际违例的内层 `TypeRef` 报 1 条 |
| 本文件非泛型别名：`type AG = gc G` 后 `fn f(x: AG)` | 1 | 别名定义处 `gc G`（使用处 `AG` 不叠报） | 与既有 `E0327`（`type AS = arena String`）、`E0304` 相同；`walkTypes` 遍历 `TypeAliasDecl.targets` |
| 跨模块非泛型别名：`a.jni` 写 `pub type AG = gc G`，`main.jn` 写 `import a.{AG}; fn f(x: AG)` | 1 | 使用处 `AG`（`tSpan`） | 单文件检查不走外部 `.jni` 的 `walkTypes`；`decl.span.file !== t.span.file` 时展开补查 1 条 |
| 非泛型载荷别名：`type G2 = G` 后 `fn f(x: gc G2)` | 1 | 使用处 `gc G2` | `type G2 = G` 本身合法；`checkRefCtorTreeOnlyHost` 经 `expandTypeAlias` 展开内层 `G2 → G` |
| 泛型别名实例化：`type GenGc<T> = gc T` 后 `fn f(x: GenGc<G>)` | 1 | 实例化点 `GenGc<G>`（`tSpan`） | `post_inst` 在 `tSpan` 报 1 条；随后 `bounds.ts:1296` 的 `walkTypes(expanded, ..., tSpan)` 经 `hasDiagAt(dc, E0335, tSpan)` 去重，不双报 |
| 泛型结构体实例化：`struct H<T: Boxable> { h: gc T }` 配 `H<G>` | 1 | 实例化点 `H<G>` | 与现行 `post_inst` 完全一致；若定义本身已满足（如 `struct Bad<T> { c: gc Wrap<T> }`），定义处报 1 条、实例化点不再叠报 |
| 同行标注 + `new`：`val x: gc G = new gc G { g: own r }` | 1 | 类型标注 `gc G` 处 | `walkTypes` 先在 `gc G` 报 1 条；`checkGcNewExpr` / `check.ts` 查 `hasDiagAt(dc, E0335, e.span, true)`（同文件同行已有 `E0335` 则跳过，与 `E0327` `dedupSameLine` 同口径） |
| 跨行标注 + `new` / 返回签名 + `return new`：`fn bad() -> gc G { return new gc G { ... } }` | 2（每行 1 条） | 签名 `gc G` 行 1 条 + `new gc G` 行 1 条 | 两处独立语法位置、各自 1 条，任何单处均不超过 1 条 |
| 无标注 `new`：`val x = new gc G { g: own r }` | 1 | `new gc G { ... }` 表达式处 | `walkTypes` 无 `TypeRef` 节点，由 `checkGcNewExpr` / `check.ts` 兜底报 1 条 |
| `static` 上的 `ThreadLocal<T>`：`static X: ThreadLocal<handle S> = ...` | 1 | `ThreadLocal<handle S>` 类型位（不再是第 1 列 `static`） | 删去 `decl_rules.ts:764-773` 后由 `walkTypes` 唯一报告，与其他 `ThreadLocal<T>` 类型位完全一致 |

### 1.4 位置矩阵实测（基线 `abf6deaf` vs 原型）

全部探针文件已提交至 [`docs/design/archive/v0.2-acceptance-probes/2026-11-28_d301_tree_only_step0/`](../../design/archive/v0.2-acceptance-probes/2026-11-28_d301_tree_only_step0/README.md)，并在导出副本上对照实测（`G` 为 `struct G { g: borrow S }`）：

| 类型形态 | 字段 | 形参 | 返回 | 局部 | 类型实参 (`Vec<…>`) | 别名 (`type A = …`) | `static` / `@tls static` (`--allow-vnext`) |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `handle G` | 0 → `E0335` | 0 → `E0335` | 0 → `E0335` | 0 → `E0335` | 0 → `E0335` | 0 → `E0335`（定义处） | 0 → `E0335`（`@tls`） |
| `handle(own) G` / `handle(own)? G` | 0 → `E0335` | 0 → `E0335` | 0 → `E0335` | 0 → `E0335` | 0 → `E0335` | 0 → `E0335`（定义处） | 0 → `E0335`（`@tls`） |
| `gc G` | 0 → `E0335` | 0 → `E0335` | 0 → `E0335` | 0 → `E0335` | 0 → `E0335` | 0 → `E0335`（定义处） | 0 → `E0335`（`@tls`） |
| `gc? G` | 0 → `E0335` | 0 → `E0335` | 0 → `E0335` | 0 → `E0335` | 0 → `E0335` | 0 → `E0335`（定义处） | 0 → `E0335`（`@tls`） |
| `gc(weak) G` | 0 → `E0335` | 0 → `E0335` | 0 → `E0335` | 0 → `E0335` | 0 → `E0335` | 0 → `E0335`（定义处） | 0 → `E0335`（`@tls`） |
| `ThreadLocal<handle S>` (`--allow-vnext`) | 0 → `E0713` | 0 → `E0713` | 0 → `E0713` | 0 → `E0713` | 0 → `E0713` | 0 → `E0713`（定义处） | `E0713`（col 1）→ `E0713`（类型位 col 14） |
| `ThreadLocal<gc S>` / `gc? S` (`--allow-vnext`) | 0 → `E0713` | 0 → `E0713` | 0 → `E0713` | 0 → `E0713` | 0 → `E0713` | 0 → `E0713`（定义处） | `E0713`（col 1）→ `E0713`（类型位 col 14） |
| 对照正例（`handle S` / `gc S` / `gc(weak) S` / `gc dyn` / `gc fn` / 遮蔽 `struct ThreadLocal<T>`） | 0 → 0 | 0 → 0 | 0 → 0 | 0 → 0 | 0 → 0 | 0 → 0 | 0 → 0 |

### 1.5 原型改动摘要（仅在导出副本验证，原型代码不提交）

在 `git archive HEAD` 导出的临时副本上完成 5 处最小改动并实测 `npm run typecheck`（0 错误）、全仓 `impact_scan`（默认与 `--allow-vnext` 两遍，6,538 文件）与 10 份第 0 步探针：
1. `compiler/src/verify/decl_check/post_inst.ts`：新增并导出 `checkRefCtorTreeOnlyHost`、`checkThreadLocalDomainBound`、`hasDiagAt`；`POST_INST_TYPE_RULES` 的 `handle_tree_only`、`gc_tree_only`、`thread_local_domain_bound` 改为调用上述单源函数并跳过定义处已违例的 `orig`。
2. `compiler/src/verify/decl_check/bounds.ts`：`walkTypes` 在 `TypeRef` 接入 `checkRefCtorTreeOnlyHost(dc, resolveSelfIn(nextSelfType, t))`、在 `TypeName` 接入 `checkThreadLocalDomainBound(dc, resolveSelfIn(nextSelfType, t))` 与跨模块非泛型别名展开复查、在 `TypeArray.lenExpr`（`TypeQueryExpr`）补走 `walkTypes(t.lenExpr.targetType, ...)`。
3. `compiler/src/verify/decl_check/check.ts`：`new handle` 检查加 `!hasDiagAt(dc, E0335, e.span, true)`。
4. `compiler/src/verify/gc/gc_typing.ts`：`checkGcNewExpr` 非闭包分支加 `!hasDiagAt(dc, E0335, e.span, true)`。
5. `compiler/src/verify/decl_check/decl_rules.ts`：删除 `StaticDecl` 内重复的 `if (isThreadLocal) { ... E0713 ... }` 分支。

### 1.6 必做失败关闭防线清单（按 `core/ast.ts` 全量 `TypeExpr` 消费点系统清点）

对照 `compiler/src/core/ast.ts` 全部含 `TypeExpr` / `TypeName` / `TypeRef` 的 AST 节点（跳过 `NON_CHILD_KEYS` 后），清点所有位置与防线：

| 编号 | 覆盖的 AST 消费点 / 边界 | 失败关闭动作 | 预期落点 |
| :--- | :--- | :--- | :--- |
| **FC-1** | 顶层与成员声明类型位：`FieldDecl.type`、`EnumVariant.tuplePayload/recordPayload`、`Param.type`、`VariadicParam.type`、`ReturnSpec.type`、`ConstDecl.type`、`StaticDecl.type`、`TypeAliasDecl.targets`、`ImplDecl.target/forType`、`AssocTypeBinding.bound`、`SpinFnDecl.ret` | 全部由 `walkTypes` 反射遍历覆盖，`TypeRef(handle/gc)` 走 `checkRefCtorTreeOnlyHost` 报 `E0335`，`TypeName(ThreadLocal)` 走 `checkThreadLocalDomainBound` 报 `E0713`；不得遗漏任一声明槽位 | `bounds.ts:walkTypes`、`post_inst.ts` |
| **FC-2** | 表达式、语句与模式中的类型位：`ValStmt.typeAnn`、`VarStmt.typeAnn`、`ForStmt.itemType/secondType`、`ClosureParam.type`、`ClosureExpr.ret`、`CallExpr.typeArgs`、`CastExpr.toType`、`TypeQueryExpr.targetType`、`ConstructExpr.head`（`RecordHead.type` / `ArrayHead.elem`）、`PatternVariant.type`、`TypeParam.unionBounds` | 全部由 `walkTypes` 递归覆盖；此外 `TypeArray.lenExpr` 若为 `TypeQueryExpr`（如 `[sizeof<gc G>()]u8`），因 `walkTypes` 默认跳过 `lenExpr`，须显式对 `t.lenExpr.targetType` 调 `walkTypes`，不许静默漏检 | `bounds.ts:walkTypes`（含 `TypeArray` 分支） |
| **FC-3** | 复合类型与可空递归：`TypeNullable.inner`（`handle(own)? G`、`gc? G`）、`TypeArray.elem`、`TypeSlice.elem`、`TypeTuple.items`、`TypeFn.params/ret.type`、`TypeResult.ok`、`TypeName.segArgs` | `walkTypes` 深入全部子节点，`handle(own)? G` / `gc? G` / `gc(weak) G` 均命中内层 `TypeRef` 报 `E0335` | `bounds.ts:walkTypes`、`post_inst.ts` |
| **FC-4** | `impl` 内 `Self` 代换与别名穿透：`impl G { fn f() -> gc Self }`、`type G2 = G; fn f(x: gc G2)`、跨模块 `import a.{AG}`（`pub type AG = gc G`） | `walkTypes` 先经 `resolveSelfIn(nextSelfType, t)` 还原 `Self`，`checkRefCtorTreeOnlyHost` / `checkThreadLocalDomainBound` 经 `expandTypeAlias` 展开载荷别名；跨模块非泛型别名（`decl.span.file !== t.span.file`）在 `TypeName` 使用点展开并递归复查，不许因未检查外部 `.jni` 而放行 | `bounds.ts:walkTypes`、`post_inst.ts` |
| **FC-5** | 具体类型与泛型实例化单源同一口径 | `bounds.ts:walkTypes` 与 `post_inst.ts:POST_INST_TYPE_RULES` 必须调用同一个 `checkRefCtorTreeOnlyHost` / `checkThreadLocalDomainBound`，禁止复制第二套 `TreeOnly` / `DomainBound` 判定 | `post_inst.ts`、`bounds.ts` |
| **FC-6** | 防误报与防级联双报：`gc dyn Tr` / `gc fn(...)`、`handle (borrow S)` / `gc G?`、`gc(weak) dyn Tr`、用户自定义 `struct ThreadLocal<T>` | `checkRefCtorTreeOnlyHost` 跳过 `TypeDyn`/`TypeFn` 与 `isRefCtor(inner) || nullableInner(t.ctor, inner)`（分别属合法擦除载体或已由 `E0304`/`E0305`/`E0203` 拦下）；`checkThreadLocalDomainBound` 跳过已在 `dc.in.idx.structs`/`onlyEnums`/`typeAliases` 登记的用户同名类型，且无类型实参（如 `ThreadLocal`）返回 `null` 不崩溃 | `post_inst.ts` |
| **FC-7** | 同处去重不双报且无标注 `new` 不漏报 | 泛型别名展开复走 `walkTypes` 经 `hasDiagAt(dc, code, tSpan)` 去重；同行 `val x: gc G = new gc G { ... }` 经 `hasDiagAt(dc, E0335, e.span, true)` 在 `check.ts` / `gc_typing.ts` 去重，而无标注 `val x = new gc G { ... }` 照常在 `new` 处报 `E0335`；`decl_rules.ts` 删去 `StaticDecl` 重复 `E0713` 分支 | `bounds.ts`、`check.ts`、`gc_typing.ts`、`decl_rules.ts` |
| **FC-8** | 下游防御与无平行状态：`ownership_checker`、`predicates`、`E37`、`E40` | 不新增模块级可变状态（`E37` 全绿）；不新增绕过 `expandTypeParamConstraints` 的约束读取（`E40` 零绕过）；保留 `ownership_checker.ts:3572/3587` 防御分支与 `post_inst.ts` `POST_INST_MAX_DEPTH = 16` 保护 | `post_inst.ts`、`bounds.ts` |

### 1.7 探针维度、语料与验证计划

1. **新增语料（一分支一文件，放 `compiler/tests/spec_corpus/E0335/` 与 `E0713/`）**：
   - `handle` / `handle(own)` / `handle(own)?` 具体类型位置（字段、形参、返回、局部、类型实参、别名）各独立反例；
   - `gc` / `gc?` / `gc(weak)` 具体类型位置（字段、形参、返回、局部、类型实参、别名）各独立反例；
   - 边界反例：同行 `val x: gc G = new gc G { ... }`（验证仅报 `E0335` 且不重复）、`impl G` 内 `gc Self`、`[sizeof<gc G>()]u8`、跨模块非泛型别名 `import a.{AG}`；
   - `E0713` 反例（`vnext: true`）：`ThreadLocal<handle S>` / `ThreadLocal<gc S>` 具体字段、形参、返回、局部、类型实参、别名；
   - 对照正例（`expect: -`）：非 `TreeOnly` 载荷的 `handle(own) S` / `gc S` / `gc(weak) S` / `Vec<gc S>` 与合法 `gc dyn` / `gc fn`、`ThreadLocal<i64>`。
2. **4 条既有夹具改写方案**（已在 `docs/design/archive/v0.2-acceptance-probes/2026-11-28_d301_tree_only_step0/r01..r04` 实测通过）：
   - `compiler/tests/spec_corpus/E0106/E0106-N63.jn`：原为 `fn bad(h: handle Holder) -> i64 ! HandleError { return h.get_mut()?.rd.bump() }`。裁定 A 下 `handle Holder` 报 `E0335` 且 `arena(mut)` 亦不许含 `borrow`，`h.get_mut()?.rd.bump()` 场景已无法合法构造；改写为 `fn bad(mut r: borrow(mut) Holder) -> i64 { return r.rd.bump() }`，保住“经写 guard 投影路径穿过只读 guard `borrow Node` 禁调 `mut self` 报 `E0106`”原检验目标（实测单报 `E0106`）。
   - `compiler/tests/spec_corpus/E0227/E0227-N35.jn`：原为 `mut hh: handle(own) Hold` + `var r: borrow(mut) Hold = hh.get_mut()?`。改写为 `own g: borrow(mut) Hold` + `var r: borrow(mut) Hold = own g` + `r.slot = v[i]`，精准命中同一 `fenceLocalOwner` 条件 ③ 分支（`M-ESC-02k`，实测单报 `E0227`）。
   - `compiler/tests/spec_corpus/E0227/E0227-N36.jn`：同 `N35` 改写并保留 `@safe("probe")`，实测报 `E0227, W0307`（与原 `expect` 一致）。
   - `compiler/tests/spec_corpus/E0227/E0227-N37.jn`：改写为 `own g: borrow(mut) Hold` + `var w: W = W { r: own g }` + `w.r.slot = v[i]`，精准命中同一多跳 `ownedPrefix` 路径循环（`M-ESC-02n`，实测单报 `E0227`）。
3. **撤回变异（实施期在导出副本执行，3 刀必须全部变红）**：
   - 刀 1：撤回 `bounds.ts:walkTypes` 的 `checkRefCtorTreeOnlyHost` 调用 → 新增 `handle`/`gc` 具体类型位置反例变红；
   - 刀 2：撤回 `bounds.ts:walkTypes` 的 `checkThreadLocalDomainBound` 调用 → 新增 `ThreadLocal<handle/gc S>` 非 `static` 反例变红；
   - 刀 3：将 `checkRefCtorTreeOnlyHost` 改成仅认 `t.ctor === "handle"` 不认 `"gc"` → `gc` / `gc?` / `gc(weak)` 具体类型位置反例变红。
4. **批次 fuzz 种子规划**：从本批次号段 `[1094274000, 1094275000)` 取首号 **`1094274000`**（已核对全局 `docs/tests/fuzz_seeds.json` 零命中），实施期新建 `docs/orchestrator/batches/B-20261128-d301-tree-only-type-position/fuzz_seeds.json` 并追加 `phase: "IMPLEMENTING"` 登记项，不修改全局 `docs/tests/fuzz_seeds.json`。

---

## 2. 影响面预测（`impact-predict`）

在导出副本原型上实跑全仓 `impact_scan`（默认与 `--allow-vnext` 两遍，可比 6,538 个文件，两遍结果完全一致）：
- `library/`：**0** 变化；
- `benchmarks/`：**0** 变化；
- 新增拒绝：**1**（`S2.4-1` 阶段锁定旧行为的历史探针 `H49_e0335_typepos_align.jn`，由 0 变为 2 条 `E0335`，正体现本单裁定 A 落地）；
- 新增接受：**0**；
- 其他诊断变化：**14** 个不改内容的既有文件（下表列明；另 4 条被本单改写的夹具 `E0106-N63`、`E0227-N35`～`N37` 在实施提交态属“内容不同，不比较”，不列入下方的 `expected_other_change`）。

```json impact-predict
{
  "expected_new_reject": [
    "docs/design/archive/v0.2-acceptance-probes/2026-11-28_s2_4_1_gc_gate_static_probes/check/H49_e0335_typepos_align.jn"
  ],
  "expected_new_accept": [],
  "expected_other_change": [
    "compiler/tests/spec_corpus/E0335/E0335-N1.jn",
    "compiler/tests/spec_corpus/E0335/E0335-N6.jn",
    "compiler/tests/spec_corpus/E0335/E0335-N16.jn",
    "compiler/tests/spec_corpus/E0335/E0335-N17/case.jn",
    "compiler/tests/spec_corpus/E0335/E0335-N19.jn",
    "compiler/tests/spec_corpus/E0713/E0713-N1.jn",
    "compiler/tests/spec_corpus/E0713/E0713-N2.jn",
    "compiler/tests/spec_corpus/E0713/E0713-N3.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_fence_provenance_design_review2_probes/n1_struct_wguard_field.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_fence_provenance_design_review2_probes/n3_struct_wguard_outside_ctrl.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_fence_provenance_design_review_probes/k1_alias_getmut_inside.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_fence_provenance_design_review_probes/k2_alias_getmut_outside.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_fence_provenance_design_review_probes/k3_placecall.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_fence_provenance_design_review_probes/k4_safe_inside.jn"
  ]
}
```

逐类说明：
1. **新增拒绝（1）**：`docs/design/archive/v0.2-acceptance-probes/2026-11-28_s2_4_1_gc_gate_static_probes/check/H49_e0335_typepos_align.jn`（`0 → 2 E0335`）——该文件是 `S2.4-1` 验收时记录“D301 收口前 `gc Cache` 与 `handle Cache` 类型位均不报”的历史探针，归档不动。
2. **其他变化——既有 `E0335` 语料（5）**：`E0335-N1`、`N6`、`N16`、`N17/case.jn`、`N19`（均为 `1 → 2 E0335`）——函数返回类型行写了 `-> handle(own) Cache` 或 `-> gc Cache`，现返回类型行与函数体内 `new` / 泛型调用行各自报 1 条 `E0335`，期望诊断码集仍为 `{E0335}`，全部通过。
3. **其他变化——既有 `E0713` 语料（3）**：`E0713-N1`、`N2`、`N3`（同码 `E0713`，报错列号由第 1 列 `static` 移至 `ThreadLocal<...>` 起始列 `14`/`16`）——因统一收口至 `walkTypes` 类型位，期望码不变，全部通过。
4. **其他变化——历史 `docs/tests/2026-11-14_*` 探针（6）**：`n1`、`n3`、`k1`～`k4`（原已有 `E0227`，现形参 `mut hh: handle(own) Hold` 增报 1 条 `E0335`）——历史评审探针归档不动。
5. **本单将改写的 4 条既有语料（实施态属内容不同）**：`E0106-N63.jn`、`E0227-N35.jn`、`E0227-N36.jn`、`E0227-N37.jn`（改写方案见 §1.7 第 2 项）。

---

## 待用户裁定项

无

---

## 请验收线确认项

1. **别名与跨模块别名报告位置口径**（依据：交接单 §1 第 2 条、`bounds.ts` 既有 `E0327`/`E0304` 与泛型别名展开逻辑）：本文件非泛型别名 `type AG = gc G` 仅在定义处报 1 条 `E0335`（使用处不叠报）；跨模块导入的非泛型别名 `import a.{AG}` 因单文件检查不遍历外部 `.jni`，在使用点展开补报 1 条；泛型别名 `type GenGc<T> = gc T` 的 `GenGc<G>` 仅在实例化点报 1 条（经 `hasDiagAt` 防 `walkTypes(expanded)` 双报）。请确认该口径符合预期。
2. **同行标注 + `new` 去重与 `static` `E0713` 列号迁移**（依据：交接单 §1 第 2–3 条、`arena_typing.ts:167` `dedupSameLine` 先例）：`val x: gc G = new gc G { ... }` 同行去重后仅在标注处报 1 条 `E0335`；`static` 上的 `ThreadLocal<T>` 删去 `decl_rules.ts:764-773` 重复分支，统一由 `walkTypes` 报在 `ThreadLocal<...>` 类型位（使 `E0713-N1..N3` 列号由第 1 列移至第 14/16 列，已入 `impact-predict`）。请确认。
3. **`E0106-N63` 改写保目标方式**（依据：交接单 §3 第 2 条）：裁定 A 后 `handle Holder` 报 `E0335` 且 `arena(mut)` 亦不许含 `borrow`，原 `h.get_mut()?.rd.bump()` 场景已无法合法构造；将其改写为 `fn bad(mut r: borrow(mut) Holder) -> i64 { return r.rd.bump() }` 以保住“经写 guard 投影穿过只读 guard 禁调 `mut self` 报 `E0106`”目标，并保留 `ownership_checker.ts:3572/3587` 为防御分支。请确认是否需另补一条期望 `E0335` 的用例（注：本单已有独立 `fn f(x: handle G)` 反例覆盖该写法）。

---

## 3. 实施与提交态自检（G2–G4）

### 3.1 做了什么（含第 0 步核对补充 #1–#5 与用户决策 Q1 选 A 落实）

- **主体实现提交**：`971c8f19`（`[agy-code] feat(spec+compiler): D301 收口——handle/gc 载荷 TreeOnly 按类型位置统一报 E0335，ThreadLocal<T> 具体位置补报 E0713；同步 next/05 与 next/08`）。
- **编译器改动（全部为根本解决，零临时措施、零新增模块级状态）**：
  1. [`compiler/src/verify/decl_check/post_inst.ts`](../../../compiler/src/verify/decl_check/post_inst.ts)：提炼单源函数 `checkRefCtorTreeOnlyHost`（L165）、`checkThreadLocalDomainBound`（L186）、`hasDiagAt`（L201）、`checkExpandedHostTree`（L217）。`isBuiltinThreadLocalTypeName`（L157）按核对补充 #5 直接凭 resolver 写入的 `TypeName.declKey === undefined` 区分内建 `ThreadLocal` 与用户同名遮蔽声明（零裸名查表）；`checkRefCtorTreeOnlyHost` 跳过直接内层 `TypeDyn`/`TypeFn`/`isRefCtor`/`TypeNullable`（含 `(dyn P)?`，过 `E42` 198/198）；按用户决策 Q1 选 A 保持基线口径，不按 `dc.in.allowVnext` 抑制 `E0713`。`POST_INST_TYPE_RULES` 的 `handle_tree_only`、`gc_tree_only`、`thread_local_domain_bound`（L289–L319）全部复用上述单源函数并跳过定义处已违例的 `orig`。
  2. [`compiler/src/verify/decl_check/bounds.ts`](../../../compiler/src/verify/decl_check/bounds.ts)：`walkTypes` 在 `TypeRef`（L1114）、`TypeName`（L1250）分别接入 `checkRefCtorTreeOnlyHost` 与 `checkThreadLocalDomainBound`（先经 `resolveSelfIn(nextSelfType, t)` 还原 `Self`，经 `hasDiagAt` 去重）；`TypeArray.lenExpr`（`TypeQueryExpr`，L1137–L1150）补走 `walkTypes(t.lenExpr.targetType, ...)`；跨模块非泛型值别名（L1320–L1328）调 `checkExpandedHostTree` 展开补查。
  3. [`compiler/src/verify/decl_check/check.ts`](../../../compiler/src/verify/decl_check/check.ts)（L765）与 [`compiler/src/verify/gc/gc_typing.ts`](../../../compiler/src/verify/gc/gc_typing.ts)（L396）：构造点 `new handle` 与非闭包 `new gc` 补 `!hasDiagAt(dc, E0335, e.span, true)` 同行去重。
  4. [`compiler/src/verify/decl_check/decl_rules.ts`](../../../compiler/src/verify/decl_check/decl_rules.ts)（L762）：删除 `StaticDecl` 内重复的 `isThreadLocal` `E0713` 平行分支，并清理未用的 `domainBoundType` 与 `E0713` 导入。
- **规范与生成物**：按裁定更新 [`docs/design/specs/next/05_handle_and_runtime_borrow.md`](../../design/archive/v0.2-working-specs/specs/next/05_handle_and_runtime_borrow.md) §5.3（L447–L457）与 [`docs/design/specs/next/08_diagnostics_registry.md`](../../design/archive/v0.2-working-specs/specs/next/08_diagnostics_registry.md) `E0335`（L116）；运行 `diag-sync` 幂等无写入，四个 `*-check` 全部零漂移。
- **语料与既有夹具**：
  - 新增 30 条独立单分支语料：`E0335-N21`～`N33`（`handle`/`handle(own)`/`handle(own)?`/`gc`/`gc?`/`gc(weak)` 全具体类型位置）、`E0335-N34`（无标注 `new handle`）、`E0335-N35`（无标注 `new gc`）、`E0335-N36`（泛型无标注 `new gc own x`）、`E0335-N37`（`impl G` `gc? Self`）、`E0335-N38`（`[sizeof<gc G>()]u8`）、`E0335-N39/`（跨模块非泛型别名）、`E0335-P3`（对照正例）；`E0713-N5`～`N12`（全部带 `// vnext: true`，含 `N11` 本文件别名 + `static`、`N12` 无 `static` 别名）、`E0713-P3`（用户同名遮蔽 `struct ThreadLocal<T>` 对照正例）；`E0109-N17`（Q1 选 A 对照：非 `DomainBound` `ThreadLocal<i64>` 不加 `--allow-vnext` 仅报 `E0109`）。
  - 改写 4 条既有夹具：`E0106-N63`（改为 `mut r: borrow(mut) Holder`，守住规范规则，原 `ownership_checker.ts:3572/3587` 转为防御分支）、`E0227-N35`～`N37`（改为 `own g: borrow(mut) Hold` 传入，精准保住 `fenceLocalOwner` / `ownedPrefix` 原路径）。
- **台账、回测清单与批次种子**：更新 [`docs/ledger/compiler.md`](../../ledger/compiler.md) `D301` 为“已修复，待独立验收”；更新 [`docs/design/specs/tests/regression_catalog.md`](../../design/specs/tests/regression_catalog.md) `E2` 与 `E16`；新建本批次 [`docs/orchestrator/batches/B-20261128-d301-tree-only-type-position/fuzz_seeds.json`](../../orchestrator/batches/B-20261128-d301-tree-only-type-position/fuzz_seeds.json) 登记种子 `1094274000`（`phase: "IMPLEMENTING"`，未碰全局 `docs/tests/fuzz_seeds.json`）。

### 3.2 必做失败关闭防线逐号落点（提交态 `971c8f19`）

| 防线 | 实际落点（`文件:行号`） | 核实 |
| :--- | :--- | :---: |
| **FC-1** | `bounds.ts:1114-1117`、`bounds.ts:1250-1253`、`post_inst.ts:165-199` | ✅ |
| **FC-2** | `bounds.ts:1137-1150`（`TypeArray.lenExpr` `TypeQueryExpr` 递归 `walkTypes`）及 `bounds.ts:1003-1384` | ✅ |
| **FC-3** | `bounds.ts:1114-1117`、`bounds.ts:1340-1384`（递归全部子 `TypeExpr` 含 `TypeNullable`/`TypeRef`） | ✅ |
| **FC-4** | `bounds.ts:1114` / `bounds.ts:1250`（`resolveSelfIn`）、`bounds.ts:1320-1328` + `post_inst.ts:217-223`（跨模块非泛型别名 `checkExpandedHostTree`） | ✅ |
| **FC-5** | `post_inst.ts:165-199` 与 `post_inst.ts:289-319`（`walkTypes` 与 `POST_INST_TYPE_RULES` 共用单源函数） | ✅ |
| **FC-6** | `post_inst.ts:157-159`（`TypeName.declKey === undefined` 区分内建 `ThreadLocal`）、`post_inst.ts:173-174`（跳过 `TypeDyn`/`TypeFn`/`isRefCtor`/`TypeNullable`） | ✅ |
| **FC-7** | `post_inst.ts:201-214`（`hasDiagAt`）、`check.ts:765`、`gc_typing.ts:396`、`decl_rules.ts:762`（删除平行 `E0713` 分支） | ✅ |
| **FC-8** | `E37` 15/15 零新增状态、`E40` 0 绕过、`E42` 198/198、`ownership_checker.ts:3572/3587` 保留防御 | ✅ |

### 3.3 验证实测（G2 先红 + G4 提交态 `971c8f19` 导出副本）

1. **G2 先红实测**（改编译器前跑 `spec_corpus --strict --only E0335,E0713,E0109`）：命中 `76` 条，**23 条新增类型位置反例全部跑红**（`E0335-N21`～`N33`/`N37`～`N39` 16 条、`E0713-N5`～`N10`/`N12` 7 条）；实现后 `76/76` 全绿，加上改写后的 `E0106`/`E0227` 共 `220/220` 全绿。
2. **起草实测表 16 项核对**（`971c8f19`）：**16 / 16 全部达成**（含 `gc(weak) G` 报 `E0335`、`ThreadLocal<handle/gc S>` 报 `E0713`、对照正例零诊断）。
3. **核对补充 #1 / #2 定点实测**：
   - 多文件包检查 `m06_xmod_alias`（`jenny check a.jni a.jn main.jn`）：`a.jni:6:15`（别名定义处）报 **1** 条 `E0335`，`a.jn` 报 **0** 条，`main.jn:3:9`（导入使用处）报 **1** 条 `E0335`；单查 `a.jni` 报 1 条、单查 `main.jn` 报 1 条。`E0335-N39` 同构（`lib/a.jn:5:15` 1 条、`case.jn:10:11` 1 条）。
   - `E0713-N11.jn`（`type TL = ThreadLocal<handle S>; static X: TL = ...`）：在 `9:11`（别名定义处 `ThreadLocal<handle S>`）精确报 **1** 条 `E0713`，`static X: TL` 行不叠报。
4. **G4 提交态全量回归（导出副本 `git archive 971c8f19`）**：
   - `node tools/regress.ts`：**42 / 42 全部通过**（`E1`–`E3`/`E26` 四大真值源零漂移；`E16` `2780` 条 `run 2758/2758`、`gap 18`、`known 4`；`E19` `tsc 0 错误`；`E23`/`E24` 健全性缺陷 `0（内存）/ 0（类型）`；`E34` `2864` 单元接受 `758`、`capability 0`；`E36` 冲突 `0`；`E37` `15/15`；`E40` `0` 绕过；`E42` `predicate 120/120, matrix 198/198 (compiler_lags=16, formal_lags=0)`）；
   - `node tools/regress.ts --catalog`：**309 / 309 一致**。
5. **G4 撤回变异（导出副本 `971c8f19`，6 刀每刀只动一处，6 / 6 全红）**：
   - 刀 1（撤回 `bounds.ts` `checkRefCtorTreeOnlyHost`）：红 `15` 条（`E0335-N21`～`N33`、`N37`、`N38`）；
   - 刀 2（撤回 `bounds.ts` `checkThreadLocalDomainBound`）：红 `11` 条（`E0713-N1`～`N3`、`N5`～`N12`）；
   - 刀 3（`checkRefCtorTreeOnlyHost` 改成仅认 `handle` 不认 `gc`）：红 `11` 条（`E0335-N18`、`N27`～`N33`、`N37`～`N39`）；
   - 刀 4（撤回 `check.ts` `new handle` `E0335`）：红 `1` 条（`E0335-N34`）；
   - 刀 5（撤回 `gc_typing.ts` 非闭包 `new gc` `E0335`）：红 `1` 条（`E0335-N35`）；
   - 刀 6（撤回 `post_inst.ts` `new_expr_gc_tree_only`）：红 `1` 条（`E0335-N36`；注：原有 `E0335-N13` 测 `new_expr_handle_tree_only`、`E0335-N20` 测 `new_gc_fn_capture_tree_only`，故补 `E0335-N36` 独立锁定 `new_expr_gc_tree_only`）。
6. **G4 新种子 fuzz（导出副本 `971c8f19`，`--n 3000 --seed 1094274000 --show 0`）**：语料种子 `2476`，变异体 `2004`（跳过 `996`），参考执行 `206533` 步，不可达变多 `0`，接受 `286`（干净 `192`、未验证 `94`），健全性缺陷 **`0（内存）/ 0（类型）`**。
7. **G4 `impact_scan`（`origin/develop` vs `971c8f19`，默认与 `--allow-vnext` 一致）**：可比 `6534` 个（只在当前有 `44`、内容不同 `4`），相同 `6519`，新增拒绝 `1`（`H49_e0335_typepos_align.jn`）、新增接受 `0`、其他变化 `14`——**100% 命中第 0 步 `impact-predict`，预测外变化 `0`**；`library/` 与 `benchmarks/` 均 `0` 变化。
8. **G4 `patch_census.py`（`971c8f19` vs `origin/develop`）**：`S=54 (+0)`、`F=22 (+0)`、`T=7 (+0)`、`R=282 (+0)`、`W=113 (+0)`、`K=39 (+0)`、`G=9 (+0)`——**全部 7 项指标零增长**。

### 3.4 没做 / 交接

- **状态**：🔎 自检通过，待独立验收。
- **提交号**：实施主体 `971c8f19`，文档/台账/清单/批次种子/交接汇总见本批次最新 `docs(tasks)` 提交。
- **修法性质汇总**：根本解决 `2` 项（`E0335` 句柄与 `gc` 类型位置单源收口、`E0713` `ThreadLocal<T>` 类型位置单源收口并删去 `decl_rules.ts` 平行分支）；补丁 `0` 项；临时措施 `0` 项（无新增或退役临时措施）。
- **声称关闭条目**：台账 `D301`（含用户 2026-11-28 裁定 A、`gc(weak) T` 同判确认与决策 Q1 选 A）。
- **已知未做**：其他非树宿主（`shared`、`@tls static`、通道）与擦除点规则不在本单范围，按交接单不动。

---

## 需留意事项（告知）

1. **用户决策 Q1 选 A 落盘**：不按 `allowVnext` 抑制 `E0713`（保持与既有 `decl_rules.ts`、`post_inst.ts` 及 `run_tests.ts:407–414` 一致的基线口径）；新增 `E0713` 反例均带 `// vnext: true`，并新增 `E0109-N17` 验证非 `DomainBound` 的 `ThreadLocal<i64>` 在门禁下仅报 `E0109`。
2. **`ownership_checker.ts:3572/3587` 转为防御分支**：`D301` 裁定 A 落地后，`handle` / `handle(own)` 与 `arena(mut)` 均不可承载含 `borrow` 的类型，因此 `h.get_mut()?.rd.bump()` 在良型程序中不可达；`E0106-N63` 已改写为 `borrow(mut) Holder` 继续守住规范规则，原 `ownership_checker.ts:3572/3587` 作为纵深防御保留。
3. **`E0335-N19.jn` 隔离度与新增 `E0335-N36.jn`**：既有 `E0335-N19.jn` 因返回类型 `-> gc Cache` 也会触发 `E0335`，不再单独隔离 `post_inst` `new_expr_gc_tree_only`；本单已新增泛型无标注 `E0335-N36.jn` 独立锁死该分支（刀 6 撤回变异实测红 1 条）。
4. **跨模块非泛型别名仅对 `D301` 涉及的 `E0335`/`E0713` 补查**：单文件检查导入外部 `.jni` 的非泛型非法别名时，基线对 `arena` 等其他谓词亦不跨文件补报，属不同根因的基线特性，本单仅在 `D301` 范围内通过 `checkExpandedHostTree` 补查 `E0335`/`E0713`，不扩单修改其他谓词。

---

## 流程摩擦

无
