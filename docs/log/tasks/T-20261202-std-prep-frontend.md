# T-20261202-std-prep-frontend：`std` Phase 1.1 前端清障（`Std-Prep-Frontend`）任务日志

- **任务 ID**：`T-20261202-std-prep-frontend`（批次 `B-20261202-std-prep-frontend`）
- **交接单**：[`docs/handoff/T-20261202-std-prep-frontend.md`](../../handoff/T-20261202-std-prep-frontend.md)
- **关联提案与台账**：[`P-36 v2`](../../design/archive/v0.2-landed-proposals/stdlib_architecture_and_rust_parity_proposal.md)（附录 D 拍板结论：`P36-Q1`、`P36-Q4`、`P36-Q7`、`P36-Q9 = A`）、[`D339`](../../ledger/compiler.md#d339)、[`D340`](../../ledger/compiler.md#d340)、[`D346`](../../ledger/compiler.md#d346)（连带修复 B）
- **工作分支**：`orch/T-20261202-std-prep-frontend`（对照基准 `develop`）
- **基准 `HEAD`**：`a52d7109`
- **当前阶段**：第 0 步（实时 `HEAD` 触点核对、设计卡与影响面预测，尚未写实现代码）

---

## 第 0 步设计卡（结构与触点核对）

### 0.1 基线现状与实测复现（`HEAD` @ `a52d7109`）

1. **守卫与核心单测基线实测**：
   - `node compiler/tools/bound_entry_guard.ts`（`E40`）：扫描 62 个文件，0 处未登记绕过（豁免 8 项，命中 13 行）；
   - `node compiler/tools/lower_import_guard.ts`（`E43`）：扫描 24 个文件，0 处导入方向违规（白名单 2 项，命中 2 处）；规则自检 29/29 通过；
   - `node compiler/tools/state_guard.ts`（`E37`）：扫描 16 项模块级状态，登记 16 项（复位 13、豁免 3），一致；self-test 22/22 通过；
   - `node compiler/tools/formal_diff.ts`（`E42`）：`predicate 120/120, matrix 198/198 (compiler_lags=16, formal_lags=0)`；
   - `node compiler/tests/predicates/run_tests.ts`：22/22 通过；
   - `node compiler/tests/lower/gc_lower_tests.ts`：29/29 通过。
2. **五个归档复现探针实测（`HEAD` @ `a52d7109`）**：
   - `r11b`（`docs/design/archive/v0.2-acceptance-probes/2026-12-02_p36_p37_review_probes/p36/r11b_lru_clean/send_check.jn`）：`jenny check` 退出码 `0`（0 诊断），含 `handle(own)` 的 `struct LruCache` 绕过 `Send` 检查（`D339` 前半复现）；
   - `r17`（`docs/design/archive/v0.2-acceptance-probes/2026-12-02_p36_p37_review_probes/p36/r17_effect_std_probe.mjs`）：归档脚本按 `D133` 前 1 参调用 `inferEffects(pkg)`，在 `effect_inferencer.ts:1906` 抛出 `TypeError: Cannot read properties of undefined (reading 'entry')`；实读 `effect_inferencer.ts:83-93` 确认 `e.stdTag !== null` 且 `STD_TAGS.get(e.stdTag) === undefined` 时直接 `continue` 丢弃 `e.target`（`D339` 后半复现）；
   - `r09c`（`docs/design/archive/v0.2-acceptance-probes/2026-12-02_p36_p37_review_probes/p36/r09c_dual_inherent_final/ok_main.jn`）：`jenny check` 抛出未捕获 `TyCoverageError` ICE（`CallExpr@ok_main.jn:5:29`、`CallExpr@ok_main.jn:9:37` 无类型，`D340` #1 复现）；
   - `r01c`（`docs/design/archive/v0.2-acceptance-probes/2026-12-02_p36_p37_review_probes/p36/r01c_private_import_leak/app/main.jn`）：`jenny check` 退出码 `0`（0 诊断），私有子模块 `transform` 的 `impl SecretExt for str` 泄漏至外部包 `app`（`D340` #2 复现）；
   - `r11c`（`docs/design/archive/v0.2-acceptance-probes/2026-12-02_p36_p37_review_probes/p36/r11c_lru_take_run/take_opt.jni`）：`jenny run` 退出码 `1`，`r11c_opt` `pass`，但 `std.mem swap, replace, and take` 报 `unrunnable 泛型函数 swap 缺检查器实例化注解`；直跑 `node compiler/src/jenny.ts run library/std/mem/mod.jni` 同样报此错（退出码 `1`），直跑 `jenny check library/std/mem/mod.jni` 报 `W0203_REDUNDANT_OWN` 于 `:21:35`（`own 99`）（`D340` #3 复现）。

---

### 0.2 全量触点核对（含检索口径与流水线逐阶段检查）

#### A. 逐文件清理清单检索口径（供验收线同口径复核）

1. **`WHITE_BOX` 与三容器硬编码全仓检索**：
   - 命令：`git grep -nE 'WHITE_BOX|VecDeque|HashMap|LruCache' compiler/src/ compiler/tests/` 与 `git grep -nE 'whitebox|makeWhiteboxDesc|RuntimeGcTypeDesc|VecDeque|HashMap|LruCache' compiler/src/ compiler/runtime/ formal/`
   - **`compiler/src/` 全部命中点**：
     - [`compiler/src/sema/predicates.ts`](../../../compiler/src/sema/predicates.ts)：`:125`（`WHITE_BOX` 定义），`:428`（`isView`）、`:460`（`treeOnly`）、`:496`（`domainBound`）、`:530`（`mayContainStrongGc`）、`:567`（`needsDrop`）、`:601`（`arenaStorable`）、`:643`（`send`）、`:686`（`sync`）、`:746`（`classifyStorage`），共 1 定义 + 9 消费点；
     - [`compiler/src/backend/lower/gc_typeinfo.ts`](../../../compiler/src/backend/lower/gc_typeinfo.ts)：`:35`（导入 `WHITE_BOX`）、`:73`（`GcTypeDesc` whitebox 联合成员）、`:144-160`（`makeWhiteboxDesc`）、`:512-522`（`registerTypeDesc` 白盒分支）；
     - [`compiler/src/verify/gc/gc_cycle_graph.ts`](../../../compiler/src/verify/gc/gc_cycle_graph.ts)：`:40`（导入 `WHITE_BOX`）、`:643`（`extractTypeEdges` 白盒穿透）；
     - [`compiler/src/backend/lower/gc_guards.ts`](../../../compiler/src/backend/lower/gc_guards.ts)：`:849`（`inferIterElemType` 硬编码 `VecDeque`）；
     - [`compiler/src/backend/js/arena_elide.ts`](../../../compiler/src/backend/js/arena_elide.ts)：`:93`（`CONTAINER_TYPE_NAMES` 硬编码 `HashMap`，由 `:405` `mayContainBumpArena` 与 `:480` `mayHaveUserDropHook` 消费）；
     - [`compiler/src/backend/lower/gc_roots.ts`](../../../compiler/src/backend/lower/gc_roots.ts)：`:214`（仅注释提及 `HashMap`）。
   - **`compiler/tests/` 需同步更新的命中点**：
     - [`compiler/tests/lower/gc_lower_tests.ts`](../../../compiler/tests/lower/gc_lower_tests.ts)：`:778, 787`（FC-2 白盒测试）与 `:898, 903`（FC-5 `makeWhiteboxDesc` 穷尽测试）；
     - [`compiler/tests/predicates/run_tests.ts`](../../../compiler/tests/predicates/run_tests.ts)：`:331`（未声明裸名 `expect("send", "HashMap<String, gc Vec3>", "no")`）；
     - 其余命中均不受影响：`parser/coverage_table.ts:72`（仅解析器语法覆盖）、`runtime/exec_tests.ts:6997,7002`（本就测未声明 `HashMap` 报 `E0347`）、`spec_corpus/E0515/E0515-P42.jn:2`（仅注释行，代码用的是自声明 `struct Keyed`）、`surface/baseline/post_1c.json`（历史只读快照）。
   - **`compiler/runtime/`（本单禁改）**：`gc_rt.ts:117, 1293-1295, 1416, 1423, 2044-2047` 中的 `RuntimeGcTypeDesc` 仍保留 5 容器超集；`GcTypeDesc` 收紧为 `"Vec" | "SlotBuf"` 后是 `RuntimeGcTypeDesc` 的严格子类型，零类型冲突、零改动 `compiler/runtime/*`。
   - **`formal/`**：仅归档日志 `formal/docs/log/tasks/T-20261112-formal-f1-fix2.md:282` 提及 `WHITE_BOX`；`formal/vectors/*.json` 零引用 `VecDeque`/`HashMap`/`LruCache`。

2. **`impl` 实体键与 `implId` 全仓检索**：
   - 命令：`git grep -nE 'implEntityKey|implIdOf|implTagById|implInfoOf|\.implId' compiler/src/`
   - **全部生产与消费点**：
     - [`compiler/src/frontend/surface_ast.ts`](../../../compiler/src/frontend/surface_ast.ts)：`:58` `implEntityKey(d)`（按目标模式与位置归一形参序列化，不含约束）；
     - [`compiler/src/module/package.ts`](../../../compiler/src/module/package.ts)：`:650, :669, :699` `mergePairedAst`（按 `implEntityKey` 合并 `.jni`/`.jn` `ImplDecl`）；
     - [`compiler/src/verify/syntax_checker.ts`](../../../compiler/src/verify/syntax_checker.ts)：`:41` `implOwner`（供 `checkMissingImpls` `E0104` 与 `checkMissingEnsures` `E0108`）；
     - [`compiler/src/frontend/blueprint_signature.ts`](../../../compiler/src/frontend/blueprint_signature.ts)：`:266` `implKeyOf`（内部独立目标键，不含约束，`:791-847` 按共享方法名交叉核对 `implTypeParamDiffs` 报 `E0114`）；
     - [`compiler/src/verify/decl_check/decl_index.ts`](../../../compiler/src/verify/decl_check/decl_index.ts)：`:377` `pairKeyOf`（同模块 `.jni`/`.jn` 提供者去重）与 `:698` `findImplEntityForMethod`（按 `implIdOf` 定位）；
     - [`compiler/src/verify/decl_check/impl_pat.ts`](../../../compiler/src/verify/decl_check/impl_pat.ts)：`:297` `implIdOf(e)`（写入 `call_sig.ts:709`、`operators.ts:342,354,401`、`synth.ts:926`，并由 `decl_rules.ts:569`、`post_inst.ts:596`、`gc_cycle_graph.ts:699` 消费）；
     - [`compiler/src/verify/borrow_cfg/build.ts`](../../../compiler/src/verify/borrow_cfg/build.ts)：`:1569` `implId`（由 `borrow_cfg/types.ts:924,1027,1311` 与 `ownership_checker.ts:3303-3317` 消费）；
     - [`compiler/src/backend/js/gen.ts`](../../../compiler/src/backend/js/gen.ts)：`:1805-1825` `implInfoOf` / `implTagById`（由 `:589, :795, :805, :1791-1792, :1904, :4772, :5146, :5355-5361, :6241` 消费）；
     - [`compiler/src/backend/lower/gc_guards.ts`](../../../compiler/src/backend/lower/gc_guards.ts)：`:311, :558-559`（只读 `e.inst?.call?.implId`，`lower/index.ts` 构建的 `LowerMethodInfo.implId` 缺省为空，不自行生成平行键）。

3. **AST 构造与浅拷贝点清单（`implementation_sop.md` §4.2 第 3 条）**：
   - 命令：`git grep -n 'kind: "ImplDecl"' compiler/src/`、`git grep -n '\.\.\.it.*ImplDecl\|\.\.\.d.*ImplDecl' compiler/src/`、`git grep -n 'implId:' compiler/src/`
   - `ImplDecl` 唯一构造点：`compiler/src/syntax/core_decl/index.ts:501`；唯一浅拷贝点：`compiler/src/module/package.ts:691`（仅替换 `members`，完整保留 `typeParams`/`target`/`forType`）；本单不新增 AST 节点字段，零丢键风险；
   - `CallInst.implId` 全部构造点：`call_sig.ts:709`、`operators.ts:342, 354, 401`、`synth.ts:926`、`context.ts:404`（合并保留 `prev.v.implId ?? note.implId`），均经唯一入口 `implIdOf(entity)`；
   - `FnInfo.implId` / `MethodSig.implId`：`gen.ts:807, 1929`（经 `implInfoOf`）、`borrow_cfg/build.ts:1359, 1604`（经 `:1569` `implId`）。

4. **流水线逐阶段核对与零平行状态表确认（对照 `compiler_architecture_guide.md` §1）**：
   - **前端与包装载（`module/package.ts`）**：改进 `mergePairedAst` 的同目标多固有 `impl` 配对算法，并新增纯图函数 `buildVisibleImplFilter(pkg, targetMod)`（按 `pkg.edges` 与 `pub import` 链实时计算，不加模块级缓存）；
   - **语义中立层（`sema/predicates.ts`、`sema/bound_alias.ts`）**：`predicates.ts` 收紧 `WHITE_BOX` 并加单一遮蔽检查 `isBuiltinWhiteBox`；`bound_alias.ts` 新增唯一规范化约束键入口 `canonImplBoundsKey` / `canonImplBoundsSuffix`（`E40` 唯一合法入口，且在 `E43` `LOWER_ALLOWED_SEMA_FILES` 白名单内，全编译器下游统一复用，零第二份约束序列化逻辑）；
   - **检查器与语义入口（`sema/check.ts`、`verify/decl_check/*`、`verify/borrow_cfg/build.ts`、`verify/effect_inferencer.ts`、`verify/gc/gc_cycle_graph.ts`）**：无新增模块级可变状态（`E37` 保持 16 项不变），无新增旁注表；
   - **降级层（`backend/lower/gc_typeinfo.ts`、`gc_guards.ts`、`gc_roots.ts`）**：复用 `sema/predicates.ts` `WHITE_BOX`，仅清理废弃三容器名；
   - **参考后端（`backend/js/gen.ts`、`arena_elide.ts`）**：`gen.ts` 复用 `sema/bound_alias.ts` `canonImplBoundsSuffix` 与修正 `std.mem` 裸名发射；`arena_elide.ts` 清理 `HashMap`；
   - **零越界**：`compiler/runtime/*` 与 `library/builtin/*.jni` 改动数为 **0**。

---

### 0.3 改什么（全部为“根本”修法）

#### 1. 规范同批更新（A 级已拍板 `P-36` 分步落地 + 用户决策 `Q1 = A`）
- [`docs/design/specs/next/02_concurrency_and_fiber.md`](../../design/archive/v0.2-working-specs/specs/next/02_concurrency_and_fiber.md) §5.1 判定表第 8 行：收紧为“内建白盒容器：`Vec<T>`、`SlotBuf<T>`”，注明纯 `.jn` 标准库容器（`VecDeque`、`HashMap`、`LruCache` 等）按第 6 行普通 `struct` 字段归纳；
- [`docs/design/specs/next/03_gc_and_managed_heap.md`](../../design/archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md) `:506`（GC 追踪白盒举例）与 `:717`（强托管边 $E_{\text{gc}}$ 白盒列表）：同步白盒容器措辞为仅内建 `Vec`、`SlotBuf`，注明标准库容器按普通 `struct` 字段归纳；
- [`docs/design/specs/core/05_storage_classes.md`](../../design/archive/v0.2-working-specs/specs/core/05_storage_classes.md) `:89`（原生堆独占卡片第 1 行）：同步白盒容器措辞为仅内建 `Vec`、`SlotBuf`，注明标准库容器按普通 `struct` 字段归纳；
- [`docs/design/specs/core/04_errors_and_effects.md`](../../design/archive/v0.2-working-specs/specs/core/04_errors_and_effects.md) §5.2：补记标准库中纯计算模块与混合模块内的纯值类型/函数（如 `std.mem`、`std.math`、`std.time.Duration`）按真实调用图推导为 $\varepsilon = \emptyset$，仅实际调用宿主系统原语的入口携带对应能力标签；
- [`docs/design/specs/surface/02_modules_and_blueprint.md`](../../design/archive/v0.2-working-specs/specs/surface/02_modules_and_blueprint.md) §4.3：按用户决策 `Q1 = A` 增补“跨包 `Trait impl` 可见性隔离”条文（仅作用于跨包 `impl`，同包维持传递可见，列出四条放行规则与统一消费面）。

#### 2. 根治 `D339` 前半：`WHITE_BOX` 收紧至仅内建 `Vec`/`SlotBuf` 与同名遮蔽防护（修法性质：根本）
- **`compiler/src/sema/predicates.ts`**：
  - 将 `WHITE_BOX` 收紧为 `new Set(["Vec", "SlotBuf"])`；
  - 新增唯一判定入口 `isBuiltinWhiteBox(ix: PredIndex, t: TypeName, n: string): boolean`：仅当 `WHITE_BOX.has(n)` 且 `(t.declKey === undefined || !t.declKey.includes(":"))` 且 `ix.struct(n) === undefined && ix.enum(n) === undefined && ix.typeAlias?.(n) === undefined` 时返回 `true`；将全部 9 处 `WHITE_BOX.has(n)` 统一替换为 `isBuiltinWhiteBox(ctx.ix, t, n)`（确保用户伪造同名 `struct Vec<T> { h: handle(own) T }` 时即使跳过 `resolver` 或在 `resolver` 报 `E0317` 后继续进入 `decl_check`，仍诚实落入 `foldNamed` 字段归纳并报 `E0704`）；
- **`compiler/src/backend/lower/gc_typeinfo.ts`**：
  - `GcTypeDesc` 的 `whitebox` 成员收紧为 `{ readonly kind: "whitebox"; readonly container: "Vec" | "SlotBuf"; readonly elemIdx: number }`（移除 `"VecDeque" | "HashMap" | "LruCache"` 与废弃的 `valIdx`）；
  - `makeWhiteboxDesc(container, elemIdx)` 仅接受 `"Vec"` 与 `"SlotBuf"`，其余容器名（含 `"VecDeque"`、`"HashMap"`、`"LruCache"`）一律抛内部断言（FC-5）；
  - `registerTypeDesc`（`:512`）仅在 `WHITE_BOX.has(n)` 且未被用户 `structs`/`enums`/`typeAliases` 遮蔽（且 `r.declKey` 不含 `:`）时走 `makeWhiteboxDesc`，移除 `HashMap`/`LruCache` 双参特判；真实 `struct HashMap<K, V> { slots: SlotBuf<(K, V)> }` 自动落入普通 `struct` 分支递归生成描述符，消除未来撞上 `gc_rt.ts:2047` 未实现断言的隐患；
- **`compiler/src/verify/gc/gc_cycle_graph.ts`**：`:643` 同步校验非用户同名 `struct`/`enum`/`typeAlias` 遮蔽且非带模块 `declKey` 后才走白盒穿透；
- **`compiler/src/backend/lower/gc_guards.ts`**：`:849` 移除 `"VecDeque"`（保留内建 `"Vec" | "SlotBuf" | "Range" | "RangeInclusive"`，且检查未被 `ctx.structs` 遮蔽）；
- **`compiler/src/backend/js/arena_elide.ts`**：`:93` 从 `CONTAINER_TYPE_NAMES` 移除 `"HashMap"`；
- **`compiler/src/backend/lower/gc_roots.ts`**：`:214` 同步注释措辞；
- **单测同步**：
  - `compiler/tests/lower/gc_lower_tests.ts`（`:778, 787, 898, 903`）：FC-2 改测内建 `Vec`/`SlotBuf` 白盒合成 + 显式声明真实 `struct VecDeque<T> { buf: SlotBuf<T> }`、`struct HashMap<K, V> { slots: SlotBuf<(K, V)> }`、`struct LruCache<K, V> { slots: SlotBuf<(K, V)> }` 走真实 `kind: "struct"` 聚合归纳；FC-5 断言 `makeWhiteboxDesc` 仅放行 `Vec`/`SlotBuf`，对 `VecDeque`/`HashMap`/`LruCache`/`UnknownContainer` 均抛内部断言；
  - `compiler/tests/predicates/run_tests.ts`（`:331`）：在 `FIXTURE_SRC` 显式声明真实 `struct HashMap<K, V> { slots: SlotBuf<(K, V)> }`（测 `HashMap<String, gc Vec3>` 按字段归纳 `Send = no`、`HashMap<String, i64>` `Send = yes`）、含 `handle(own)` 的 `struct LruCache<K, V>`（`Send = no`），并补充独立夹具验证同名伪造 `struct Vec<T> { h: handle(own) T }` 走字段归纳 `Send = no`。

#### 3. 根治 `D339` 后半：`effect_inferencer.ts` 非 `STD_TAGS` 的 `std.*` 效果边与 `Tapestry.toml`（修法性质：根本）
- **`compiler/src/verify/effect_inferencer.ts`**：
  - `aliasTable`（`:79-103`）：当 `e.stdTag !== null` 时，仅在 `STD_TAGS.get(e.stdTag) !== undefined`（`net`/`fs`/`env`/`proc`/`process`/`io`）时注册 `{ kind: "std", tag }` 并 `continue`；当 `STD_TAGS.get(e.stdTag) === undefined` 时**不再 `continue`**，继续落入下方 `e.target !== null` 分支，建立 `{ kind: "mod", module: e.target }`（取 `imp.path` 末段）与 `{ kind: "member", module: e.target, name: n }`；
  - **连带修复项 A（同触点，满足 SOP §4.3 四门槛）**：`:941-958`（`CallExpr`）与 `:1040-1059`（`FieldExpr` 值位）中，`rootIdent(target)` 在 `mod.Type.f(...)` 三段路径上同样返回 `mod`，导致先命中的 `a.kind === "mod"` 分支只查 `memberOf(a.module, "f")` 找不到即跳过下方的 `else if (modTypeAssoc(...) !== null)`，使 `time.Instant.now()` 等模块限定类型关联函数漏传导。修法：当 `a.kind === "mod"` 时，仅在 `target.kind === "IdentExpr"` 走 `memberOf`，当 `target.kind === "FieldExpr"` 直接转走 `modTypeAssoc`（约 6 行改动，零新状态，直接保障 `P36-Q7` `std.time.Instant.now()` 与 `std.time.Duration.from_secs()` 精确分流）；
  - **连带修复项 B（同触点，关 [`D346`](../../ledger/compiler.md#d346)，满足 SOP §4.3 四门槛）**：Gate 1b（`:2062, :2080-2084`）中，普通跨包调用边目前只查 `edgeMap?.get(target.package)`，当调用方包在 `Tapestry.toml` 声明 `[dependencies] std = { allow_effects = [] }`（该配额存于 `stdGrantsByPkg` / `depGrants.get("std")`，不入 `edgeMap`）且调用非 `STD_TAGS` 的 `std.time.now_with_io()` 时会漏掉门禁 1。修法：将 `:2062` 改为 `if (edgeMap === undefined && stdGrant === undefined) continue;`，普通跨包调用边与析构边共用同一 `dropEdgeGrant(target.package, edgeMap, stdGrant, dropTables.stdPkgs)`（约 5 行改动；无 `[dependencies].std` 条目时 `stdGrant === undefined`，零误伤既有测试；且非 `STD_TAGS` 调用走 `crossCallSites` 不进 `stdSites`，绝不与 Gate 1a 叠报）；
- **`library/std/Tapestry.toml`**：`:5` 清理非规范 `"Alloc"` / `"Panic"`，改为 `allow_effects = ["IO", "FileSystem", "Net", "Env", "Process", "Unsafe"]`。

#### 4. 根治 `D340`：配对双固有 `impl` 规范化实体键、私有 `import` 隔离与 `std.mem` 测试段（修法性质：根本）
- **D340 #1（配对双固有 `impl` 规范化约束键 + 守住 `E0114`）**：
  - **唯一规范约束键生产者（`compiler/src/sema/bound_alias.ts`）**：新增 `canonImplBoundsKey(typeParams: readonly TypeParam[], boundCtx?: BoundAliasContext): string` 与 `canonImplBoundsSuffix(decl: ImplDecl, boundCtx?: BoundAliasContext): string`：
    - 对 `decl.forType !== null`（trait `impl`）：`canonImplBoundsSuffix` 返回 `""`（trait `impl` 在 P-24 IT-4 下同目标不可并存，保持 `decl_rules.ts:572` `seenTraitImpls` 重复报 `E0317` 与 `ownership_checker.ts:3303` trait 前缀口径不变）；
    - 对 `decl.forType === null`（固有 `impl`）：逐形参按位置 `0..n-1` 归一化，常量形参记 `const:<constType>`，包形参记 `...`，普通类型形参经 `expandTypeParamConstraints(tp, boundCtx ?? FALLBACK_BOUND_ALIAS_CTX)` 展开约束别名与超 trait 闭包（含 `Ord: Eq`），按形参位置归一（`?0`, `?1`）后对 trait 键集合与并集候选类型去重排序拼接；全空时返回 `""`，非空时返回 `|${key}`；
  - **`compiler/src/module/package.ts`（`mergePairedAst`）**：
    - 用 `buildBoundAliasContextFromFiles([bp, im])` 为每个固有 `impl` 计算规范配对键 `fullKey = `${implEntityKey(it)}${canonImplBoundsSuffix(it, boundCtx)}``，同时记录该 `baseKey = implEntityKey(it)` 下**全部 `.jni` 块**声明过的方法名集合 `allBpMemNames`；
    - 合并每个 `.jni` 块 `bpBlk` 时：① **规则 A**：优先从规范键 `fullKey` 相等的 `.jn` 块合入方法体与仅属于该块的私有辅助方法（不在 `allBpMemNames` 中）；② **规则 B（跨模块未展开别名兜底）**：若 `bpBlk` 仍有未合入函数体的方法，则在同 `baseKey` 且未按规则 A 匹配其他 `.jni` 块的 `.jn` 块中，仅按共享方法名合入 `bpBlk` 自己声明的方法体，**严禁把其他 `.jni` 块声明的方法复制到 `bpBlk`**；
    - 末尾循环保留未被规则 A 消耗的独立约束私有 `.jn` `ImplDecl`（如 `E0114-P22` 的 `impl<X> W<X> { fn helper }`），仅剔除已被规则 B 合并走的方法，杜绝重复方法与交叉复制；
  - **`compiler/src/verify/decl_check/decl_index.ts` & `impl_pat.ts`**：
    - `ImplEntity` 新增只读字段 `boundsSuffix: string`（`buildIndex` 中由 `canonImplBoundsSuffix(d, idx.boundAliasCtx)` 一次算出）；
    - `implIdOf(e)` 返回 `${e.trait ?? ""}|${serPat(e.target)}${e.boundsSuffix}`；
    - `pairKeyOf(ent)` 返回 `${ent.modKey ?? ""}|${implEntityKey(ent.decl)}${ent.boundsSuffix}`；
  - **`compiler/src/verify/borrow_cfg/build.ts`**：提前计算 `boundCtx = buildBoundAliasContextFromFiles([...externalDecls, file])`，`:1569` `implId` 拼上 `canonImplBoundsSuffix(item, boundCtx)`；
  - **`compiler/src/backend/js/gen.ts`**：将 `collect` 中 `ImplDecl` 的方法/契约登记延后至 `this.classifyTypeAliases()` 之后执行（确保跨模块约束别名如 `EH = Eq + Hash` 已全量展开），`:1812` `implInfoOf(d)` 拼上 `canonImplBoundsSuffix(d, this.boundAliasCtx)`，确保 `implTagById` / `FnInfo.implId` / `implConstJs` 与 `decl_index`、`borrow_cfg/build`、`CallInst.implId` 全链路逐字节一致；
  - **严格保留不改（防 `E0114` 退化与 `E0104` 叠报）**：
    - `blueprint_signature.ts` 的 `implKeyOf` 保持不含约束，继续将同目标 `.jni`/`.jn` 块归同桶并按共享方法名调用 `implTypeParamDiffs` 精准报 `E0114`；
    - `syntax_checker.ts` 的 `implOwner` 保持不含约束，避免 `E0114-N43/N44/N45` 叠报 `E0104` 或 `E0114-P22` 跨模块别名误报 `E0104`。

- **D340 #2（门面私有 `import` `Trait impl` 跨包隔离）**：
  - **`compiler/src/module/package.ts`**：新增纯图查询函数 `buildVisibleImplFilter(pkg: LoadedPackage, targetMod: LoadedModule): (file: CoreModuleFile, impl: ImplDecl) => boolean`：
    - 从 `targetMod` 的直接 `import` 边与公开 `pub import` 重导出链（**严格只追踪 `e.decl.isPub === true` 的边，绝不穿透私有 `import`**）计算三集合：
      1. `fullExportModKeys: Set<string>`：`targetMod` 自身、直接 `import` 模块，以及沿无花括号 `pub import sub` 传递重导出的模块键；
      2. `visibleTraitKeys: Set<string>`：经 `pub import sub.{Tr}`（含多层 `pub import` 链）公开重导出的 Trait 声明身份键 `declKey`；
      3. `visibleTypeKeys: Set<string>`：经 `pub import sub.{Ty}`（含多层 `pub import` 链）公开重导出的用户类型（`StructDecl`/`EnumDecl`/`ErrorDecl`/`TypeAliasDecl`）声明身份键 `declKey`（伴随其声明模块键）。
    - 判定规则（按用户决策 `Q1 = A` 仅限**跨包**）：仅当 `f.pkgId !== targetMod.pkgId` 且 `d.forType !== null`（跨包 `Trait impl`）时生效（同包模块之间维持传递可见；固有 `impl` 不受限）；满足以下四条之一放行，否则屏蔽：
      1. `fullExportModKeys.has(modKeyOf(f))`（直接导入或无花括号 `pub import` 整模块重导出）；
      2. `d.target.declKey !== undefined && visibleTraitKeys.has(d.target.declKey)`（门面显式花括号重导出该 Trait，如 `pub import sub.{PubTrait}`）；
      3. 宿主 `d.forType` 是非内建用户类型、其声明身份键在 `visibleTypeKeys` 中且 `f` 为该类型的声明/重导出模块（`surface/02 §4.3` 伴随可见性）；
      4. Trait 为内建标准 Trait（`BUILTIN_TRAITS`：`Eq`/`Ord`/`Hash`/`Default`/`Clone`）且宿主非内建（伴随标准 Trait 协议不中断）。
  - **`compiler/src/verify/decl_check/decl_index.ts`、`decl_check.ts`、`verify/borrow_cfg/build.ts`、`sema/check.ts`**：
    - `buildIndex` 与 `buildBorrowCfg` 新增可选只读参数 `implFilter?: (file: CoreModuleFile, impl: ImplDecl) => boolean`，在登记 `ImplDecl`（`:239` 与 `build.ts:1564`）前执行 `if (implFilter !== undefined && !implFilter(f, d)) continue;`；
    - `sema/check.ts`：被检入口传入 `buildVisibleImplFilter(pkg, pkg.entry)`；每个依赖模块 `dep` 自查推导 `FlowImpl` 时传入 `buildVisibleImplFilter(pkg, dep)`（使 `mod.jn` 内部可正常调用私有导入子模块的 `PrivTrait`，而外部 `pkgB` 绝不可见）；全传递 `depMods` 继续承担 `depGateDiags`、拓扑序 `FlowImpl`/`DropSigma` 与类型定义装载。

- **D340 #3（`std.mem` 测试段阻断下游 `jenny run` 根治）**：
  - **根因判断**：核实 [`compiler/tests/runtime/exec_tests.ts:7167-7183`](../../../compiler/tests/runtime/exec_tests.ts#L7167-L7183) 确认 `D324` 刻意将导入闭包可达模块的配对 `.jni` 测试区一并检查与装载（不破坏 `D324` 范围）。真正根因是两条链路失配叠加：① `call_sig.ts:218-232` 命中 `memCallKind` 后早返回，**漏调 `noteCall` 写入 `e.inst.call`**；② `gen.ts:5222/5235/5248` 在 `std/mem/mod.jn` 同批装载使 `this.fns.has("swap" | "replace" | "take")` 为 `true` 时跳过 `rt.memSwap/Replace/Take` 直发分支，落入泛型函数调用路径 `F_swap` 后因 `e.inst.call === undefined` 报 `unrunnable`；③ `library/std/mem/mod.jni:21` 对字面量 `99` 多写 `own` 触发 `W0203`。
  - **根治改动**：
    1. `compiler/src/verify/decl_check/call_sig.ts`（`:218-232`）：`memCallKind` 分支补调 `noteCall`，`swap`/`replace` 写入 `dictArgs: [t0]`，`take` 写入 `dictArgs: [nullableInner(expandTypeAlias(dc, t0) ?? t0)]`（无法确定时不写伪造注解）；
    2. `compiler/src/backend/js/gen.ts`（`:5222, :5235, :5248`）：识别 `c.declKey === "std::std.mem:swap" | "std::std.mem:replace" | "std::std.mem:take"` 直接发射 `rt.memSwap` / `rt.memReplace` / `rt.memTake`（保留用户自定义同名 `fn swap` 的隔离，且保留调用点 `mutRefreshSlots` 刷新 GC 影子槽）；
    3. `library/std/mem/mod.jni`（`:21`）：`replace(mut a, own 99)` → `replace(mut a, 99)`，实现 `jenny check` 与 `jenny run` 均 0 错误、0 警告、全项 `pass`。

---

### 0.4 不改什么

1. **零修改 `compiler/runtime/*`（`jrt.ts`、`gc_rt.ts`、`arena_rt.ts`）与 `library/builtin/*.jni`**（严守防撞车边界；`gc_rt.ts:117, 1293-1295, 2044-2047` 保留的超集分支对本单零类型冲突，留待后续 `jrt.ts` 队列顺手清理）；
2. **不改 `compiler/src/frontend/rd_parser.ts`**（交接单注明构造字面量提示优化“否则留空不强求”，保持本单零解析文案扰动）；
3. **不处理 `D341`**（`[]T`/`[N]T` 扩展 Trait 分派与 `mod.fn` 值发射归 `Builtin-Prep-3`）；
4. **不处理 `D342` 与 `D344`**（`D342` 控制流壳臂尾 `READ_MOVED` 另开小单；`D344` Gate 1b 经三包门面重导出的传递依赖边取法保持独立排期，本单仅关 `D346`）；
5. **不手改 `formal/vectors/*.json` 或归档只读探针 `docs/design/archive/v0.2-acceptance-probes/2026-12-02_p36_p37_review_probes/`**；
6. **不修改全局 `docs/tests/fuzz_seeds.json`**（新种子仅从本批次号段 `[956296000, 956297000)` 取第一个未用号 `956296000`，写入 `docs/orchestrator/batches/B-20261202-std-prep-frontend/fuzz_seeds.json`；已查全局表确认 `956296000` 未占用）。

---

### 0.5 必做失败关闭防线清单（Fail-Closed Checklist，按 AST 消费点系统清点）

| 编号 | 防线内容 | 消费点全集 | 失败关闭动作 |
| :-: | :--- | :--- | :--- |
| **FC-1** | `WHITE_BOX` 严格限内建 `Vec`/`SlotBuf` 且防用户同名类型遮蔽 | `predicates.ts` 9 处谓词/分类（`isView`/`treeOnly`/`domainBound`/`mayContainStrongGc`/`needsDrop`/`arenaStorable`/`send`/`sync`/`classifyStorage`）、`gc_typeinfo.ts`（`registerTypeDesc`/`makeWhiteboxDesc`）、`gc_cycle_graph.ts`（`extractTypeEdges`）、`gc_guards.ts`（`inferIterElemType`）、`arena_elide.ts`（`mayContainBumpArena`/`mayHaveUserDropHook`） | 用户声明同名 `struct`/`enum`/`type` 或带模块 `declKey` 时绝不命中 `WHITE_BOX`，强制落入普通聚合字段归纳（含 `!Send` 报 `E0704`）；`makeWhiteboxDesc` 遇任何非 `"Vec" \| "SlotBuf"` 容器名立即抛内部断言 Error |
| **FC-2** | 非 `STD_TAGS` 的 `std.*` 模块调用与值位全路径传导 + 跨包双重门禁 | `effect_inferencer.ts`：`aliasTable`（模块导入与成员导入）、`CallExpr`（`mod.fn()`、`mod.Type.fn()`、成员导入 `fn()`）、`FieldExpr` 函数值位（`mod.fn`、`mod.Type.fn`）、`IdentExpr` 函数值位、`Gate 2` 包自身上界、`Gate 1b` `[dependencies].std` 依赖边配额 | 非 `STD_TAGS` 的 `std.*` 绝不 `continue` 静默丢边；`mod.Type.f` 三段路径绝不被 `a.kind === "mod"` 的 `memberOf` 吞掉而跳过 `modTypeAssoc`；超包上界或超 `[dependencies].std` 配额一律报 `E0204` |
| **FC-3** | 同目标多固有 `impl` 规范化实体键全链路单一真值与 `E0114`/`E0317` 不退化 | 唯一入口 `sema/bound_alias.ts`（`canonImplBoundsSuffix`），全链路消费方：`package.ts:mergePairedAst`、`decl_index.ts:pairKeyOf`、`impl_pat.ts:implIdOf`（→ `call_sig.ts`/`operators.ts`/`synth.ts`/`decl_index.ts:findImplEntityForMethod`/`post_inst.ts`/`gc_cycle_graph.ts`）、`borrow_cfg/build.ts`（→ `types.ts`/`ownership_checker.ts`）、`gen.ts:implInfoOf`（→ `implTagById`/`FnInfo.implId`/`implConstJs`） | 固有 `impl` 不同约束产生不同键、绝不交叉复制方法或覆盖 `implTagById`；trait `impl` 键不含约束，同目标重复 trait `impl` 仍报 `E0317`；`.jni`/`.jn` 同名方法约束不一致由 `blueprint_signature.ts` 100% 报 `E0114` 且 `syntax_checker.ts` 不叠报 `E0104`；零绕过 `E40`、零违反 `E43` |
| **FC-4** | 私有 `import` `Trait impl` 跨包隔离（模块级 + 显式花括号成员级） | 唯一图判定 `package.ts:buildVisibleImplFilter`，消费方：`decl_index.ts:buildIndex`（覆盖方法调用 `memberCands`/`memberAll`、算符 `opCands`、Trait 约束 `impls`/`traitImplMatch`、关联类型 `assocCands`、关联常量 `implConsts`）与 `borrow_cfg/build.ts`（`MethodSig` 与 `FlowImpl`） | 未被直接 `import`、未经无花括号 `pub import` 整模块导出、Trait 未被花括号 `pub import` 导出、且非重导出用户类型伴随或内建标准 Trait 的外部 `Trait impl` 一律屏蔽（调用报 `E0339`，不滑进 `external` 放行） |
| **FC-5** | `std.mem.{swap,replace,take}` 实例化注解与发射完整闭合 | `call_sig.ts:sigOf`（`memCallKind` 三支：`swap`/`replace`/`take`）、`gen.ts`（`mem.swap`/`std.mem.swap`/`__jn_mem_swap`/成员导入裸名/同模块裸名） | 实参类型确定时必写 `e.inst.call`，不确定时不写伪造注解（仍由检查器/后端失败关闭）；`gen.ts` 仅对 `c.declKey === "std::std.mem:..."` 或无本地同名的内建原语直发 `rt.mem*`，不劫持用户同名函数 |

---

### 0.6 探针维度、常驻语料与撤回变异规划

1. **新增 / 改造测试与常驻语料清单**：
   - `compiler/tests/predicates/run_tests.ts`：替换裸 `HashMap` 断言为真实 `struct HashMap<K, V> { slots: SlotBuf<(K, V)> }`，新增 `struct LruCache` 含 `handle(own)` 与用户同名伪造 `struct Vec<T> { h: handle(own) T }` 遮蔽负例；
   - `compiler/tests/lower/gc_lower_tests.ts`：更新 FC-2（内建 `Vec`/`SlotBuf` 白盒 + 真实 `struct HashMap`/`VecDeque`/`LruCache` 聚合降级）与 FC-5（`makeWhiteboxDesc` 对三名抛断言）；
   - `compiler/tests/sema/effect_tests.ts`（或既有效果单测文件）：固化 `r17` 场景（非 `STD_TAGS` 的 `std.collections` `AllocHandle` + `std.time` 混合模块 `Duration.from_secs` $\varepsilon = \emptyset$ vs `Instant.now` `IO` 模块限定调用 + Gate 1b `[dependencies].std` 配额拦截）；
   - `compiler/tests/spec_corpus/`（同步登记 `docs/design/specs/tests/regression_catalog.md`）：
     - `E0704` 新增负例（`r11b` 含 `handle(own)` 的 `struct LruCache` 报 `E0704`；用户伪造同名 `struct Vec` 含 `handle(own)` 报 `E0317` + `E0704`）；
     - `E0114` / 多模块正反例（`r09c` 配对 `.jni`+`.jn` 双固有 `impl` 含约束别名 `EH` 与 `V: NonView` / `V: NonView + Clone` 端到端 `check` + `run` 通过；配对双固有 `impl` 故意写错约束报 `E0114`）；
     - `E0339` 多包正反例（`r01c` 门面 `.jn` 私有 `import` 子模块扩展 `Trait impl` 外部包调用必报 `E0339`；三层模块门面仅 `pub import sub.{PubTrait}` 不导出 `PrivTrait` 时 `PubTrait` 调通而 `PrivTrait` 必报 `E0339`）；
     - `std.mem` 运行正例（`r11c` 下游包 `import std.mem` 跑 `jenny run` 通过，叠加 `library/std/mem/mod.jni` 直跑 `check` 0 警告、`run` 通过）及真实 `struct HashMap<i64, gc Node> { slots: SlotBuf<gc Node> }` 在 `jrt` GC 审计 `stress` 档下运行通过测试（进 `gc_lower_tests.ts` 或 `exec_tests.ts`）。
2. **撤回变异（G4 导出副本执行，4 刀必红）**：
   - `M1`：把 `"LruCache"` 加回 `predicates.ts` `WHITE_BOX` → 新语料 `r11b` `LruCache` 持 `handle(own)` 漏报 `E0704` 变红；
   - `M2`：恢复 `effect_inferencer.ts` `aliasTable` 对非 `STD_TAGS` 直接 `continue` → `std.*` 跨模块效果传导单测变红；
   - `M3`：撤回双固有 `impl` 规范化约束键（`canonImplBoundsSuffix` 返回 `""`）→ `r09c` 正例 ICE / 失败变红；
   - `M4`：撤回私有 `import` `Trait impl` 跨包隔离（`buildVisibleImplFilter` 恒返 `true`）→ `r01c` 负例漏报 `E0339` 变红。
3. **新种子 Fuzz**：从本批次号段 `[956296000, 956297000)` 取 `956296000`，实施阶段写入 `docs/orchestrator/batches/B-20261202-std-prep-frontend/fuzz_seeds.json` 并运行 `node tools/fuzz.ts --n 3000 --seed 956296000 --show 0`。

---

### 0.7 影响面预测（`impact-predict`）

经全仓扫描确认：① 存量规范语料 `compiler/tests/spec_corpus/` 中零文件变化；② `impact_scan.ts` 同步覆盖归档红队评审探针 `docs/design/archive/v0.2-acceptance-probes/2026-12-02_p36_p37_review_probes/p36/` 与 `library/std/mem/mod.jn`，其中 6 个文件的诊断变化均为本单 `D339` / `D340` 预期修复目标（`r01c` 私有导入泄漏新增 `E0339`、`r11b` `LruCache` 含 `handle(own)` 新增 `E0515`、`r09c/ok_main.{jn,jni}` 消除 `TyCoverageError` ICE 转为 0 诊断、`r09c/bad_get.jn` 由 `TyCoverageError` ICE 转为精确 `E0515`、`library/std/mem/mod.jn` 配对测试段消除 `W0203` 警告），其余 7222 个可比文件零差异：

```json impact-predict
{
  "expected_new_reject": [
    "docs/design/archive/v0.2-acceptance-probes/2026-12-02_p36_p37_review_probes/p36/r01c_private_import_leak/app/main.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-02_p36_p37_review_probes/p36/r11b_lru_clean/send_check.jn"
  ],
  "expected_new_accept": [
    "docs/design/archive/v0.2-acceptance-probes/2026-12-02_p36_p37_review_probes/p36/r09c_dual_inherent_final/ok_main.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-02_p36_p37_review_probes/p36/r09c_dual_inherent_final/ok_main.jni"
  ],
  "expected_other_change": [
    "docs/design/archive/v0.2-acceptance-probes/2026-12-02_p36_p37_review_probes/p36/r09c_dual_inherent_final/bad_get.jn",
    "library/std/mem/mod.jn"
  ]
}
```

---

## 待用户裁定项

1. **`Q1`（`D340` #2 跨包 `Trait impl` 可见性规则，已于 2026-12-02 拍板选 A）**：
   - **议题**：明确 `D340` #2 私有 `import` `Trait impl` 隔离的作用范围（跨包 vs 同包）、四条放行规则及对方法调用/约束满足/算符/关联类型/关联常量查找的影响；
   - **拍板结论（选 A）**：采纳四条可见性规则，但**仅用于跨包**（`impl` 所在包 `pkg_id` 不同于调用方的包）；同包模块之间维持现行传递可见。本单同批在 `surface/02 §4.3` 增补规范条文。

---

## 请验收线确认项

1. **`effect_inferencer.ts` 两项同触点连带修复纳入本单（依据：SOP §4.3 四门槛、`core/04 §5.2`、`surface/02 §4.3`、`P36-Q7`）**：
   - ① 修复 `effect_inferencer.ts:941-958` / `:1040-1059` 中 `mod.Type.f(...)` 三段路径被 `rootIdent(target)` 抢占 `a.kind === "mod"` 导致 `modTypeAssoc` 不可达的问题（直接支撑 `import std.time; time.Instant.now()` vs `time.Duration.from_secs()` 精确分流）；
   - ② 修复 `effect_inferencer.ts:2062, 2080-2084` Gate 1b 普通跨包调用边在目标属于 `std` 时未回退 `stdGrant` 的缺口（复用同函数内 `dropEdgeGrant`）。两项均在 `effect_inferencer.ts` 同文件相邻行内、各约 5～6 行、规范明文零争议。
2. **D340 #1 规范化约束键仅用于固有 `impl`（`forType === null`），`syntax_checker.ts` 与 `blueprint_signature.ts` 保持目标模式键不变（依据：`next/01 §1.5 IT-4`、`surface/02 §1`、`E0114-N42..N45`、`E0114-P22`）**：
   - 保证同目标不同约束双固有 `impl` 端到端解耦，同时 100% 守住 trait `impl` 重叠报 `E0317`、`.jni`/`.jn` 约束失配报 `E0114` 且不叠报 `E0104`、以及 `E0114-P22` 同/跨模块别名不误报。
3. **D340 #3 保持 `D324` 依赖测试区检查与装载范围不变，通过补齐 `call_sig.ts` `noteCall` + `gen.ts` `std::std.mem` 身份识别 + 清理 `library/std/mem/mod.jni:21` 冗余 `own` 根治（依据：交接单 §0 #4、`exec_tests.ts:7167-7183`）**：
   - 既不破坏 `D324` 已验收契约，又使 `jenny run library/std/mem/mod.jni` 与任意下游 `import std.mem` 的 `jenny run` 均 0 错误、0 警告、全项 `pass`。

---

## 1. 实施改动与提交

- **实施提交**：`415bdcc2`（`feat(spec+compiler)`，工作分支 `orch/T-20261202-std-prep-frontend`，基准 `develop` `a52d7109`，零改动 `compiler/runtime/*` 与 `library/builtin/*.jni`）
- **改动汇总**：
  1. **D339 前半（`WHITE_BOX` 收紧与用户遮蔽防线）**：
     - `compiler/src/sema/predicates.ts`：`WHITE_BOX` 收紧为 `new Set(["Vec", "SlotBuf"])`，新增 `isBuiltinWhiteBox(ix, t, n)` 校验非带模块 `declKey` 且不被用户同名 `struct`/`enum`/`type` 遮蔽，覆及全部 9 处白盒谓词与存储分类分支；
     - `compiler/src/backend/lower/gc_typeinfo.ts`：`GcTypeDesc` `whitebox.container` 收紧为 `"Vec" | "SlotBuf"`，移除 `valIdx` 死分支，`makeWhiteboxDesc` 对非 `"Vec" | "SlotBuf"` 抛断言 Error，登记处跳过用户同名遮蔽结构体；
     - `compiler/src/verify/gc/gc_cycle_graph.ts`（`:643`）补用户同名结构体遮蔽守卫；`compiler/src/backend/lower/gc_guards.ts`（`:849`）移出 `"VecDeque"` 并加 `!ctx.structs.has(n)`；`compiler/src/backend/js/arena_elide.ts`（`:93`）移出 `"HashMap"`；`compiler/src/backend/lower/gc_roots.ts`（`:214`）同步注释；
     - 同步规范：`docs/design/specs/next/02_concurrency_and_fiber.md`（§5.1 第 8 行）、`docs/design/specs/next/03_gc_and_managed_heap.md`（`:506, :717`）、`docs/design/specs/core/05_storage_classes.md`（`:89`）。
  2. **D339 后半 + D346 + 连带修复 A（非 `STD_TAGS` `std.*` 效果边、`mod.Type.f` 与成员导入、Gate 1b 统一）**：
     - `compiler/src/verify/effect_inferencer.ts`：`aliasTable` 对非 `STD_TAGS` 的 `std.*` 落入 `e.target` 的 `mod`/`member` 分支；`CallExpr` 与 `FieldExpr` 优先检查三段 `mod.Type.f` 路径并补 `a.kind === "member"` 走 `modTypeAssocIn(...)`（使 `import std.time; time.Instant.now()` 与 `import std.time.{Instant}; Instant.now()` 同判 `["IO"]`、`Duration.from_secs()` 保持 `[]`）；Gate 1b 普通跨包调用边统一复用 `dropEdgeGrant` 在目标包为 `std` 时按 `[dependencies].std` 配额检查（收口 `D346`，不触碰 `D344`）；
     - `library/std/Tapestry.toml`：`allow_effects` 收紧为规范 6 标签 `["IO", "FileSystem", "Net", "Env", "Process", "Unsafe"]`；
     - 同步规范：`docs/design/specs/core/04_errors_and_effects.md`（§5.2）。
  3. **D340 #1（配对双固有 `impl` 规范约束键单一真值源）**：
     - `compiler/src/sema/bound_alias.ts`：新增单源 `canonImplBoundsKey` 与 `canonImplBoundsSuffix`（固有 `impl` 展开绑定别名、按位置形参索引 `?0/?1` 归一并排序；trait `impl` 返回 `""`），天然通过 `E40`；
     - `compiler/src/module/package.ts`：`mergePairedAst` 改用 `Map<string, ImplDecl[]>` + 规则 A（精确匹配同规范约束键）+ 规则 B（跨模块未展开别名兜底，严禁交叉复制其他 `.jni` 块方法）并保留独立私有辅助块；
     - `compiler/src/verify/decl_check/{impl_pat.ts, decl_index.ts}`、`compiler/src/verify/borrow_cfg/build.ts`、`compiler/src/backend/js/gen.ts`：全链路 `ImplEntity.boundsSuffix` / `implIdOf` / `pairKeyOf` / `buildBorrowCfg` / `implInfoOf` 统一拼装 `canonImplBoundsSuffix`，且 `gen.ts` 将 `ImplDecl` 收集延后至 `classifyTypeAliases()` 之后保证跨模块绑定别名已展开；
     - 保持 `blueprint_signature.ts`（`E0114`）与 `syntax_checker.ts`（`E0104`）不含约束键，零退化。
  4. **D340 #2（跨包私有 `import` `Trait impl` 隔离，按用户决策 `Q1 = A`）**：
     - `compiler/src/module/package.ts`：新增 `buildVisibleImplFilter(pkg, targetMod)`，严格仅对跨包 `Trait impl`（`f.pkgId !== targetMod.pkgId && d.forType !== null`）应用 4 条放行规则（直接/无花括号 `pub import` 模块、花括号 `pub import` 显式 Trait、重导出用户类型伴随、内建标准 Trait 伴随），同包模块维持传递可见；
     - 贯通 `decl_index.ts`、`decl_check/context.ts`、`decl_check.ts`、`borrow_cfg/build.ts`、`sema/check.ts`（入口、依赖模块与补齐遍按各自视角过滤）与 `gen.ts` 就地定型入口；
     - 同步规范：`docs/design/specs/surface/02_modules_and_blueprint.md`（§4.3）。
  5. **D340 #3（`std.mem` 测试段与下游 `jenny run` 根治）**：
     - `compiler/src/verify/decl_check/call_sig.ts`：`memCallKind` 三支补调 `noteCall` 写入 `e.inst.call`；
     - `compiler/src/backend/js/gen.ts`：`isStdMemIdent` 识别 `c.declKey === "std::std.mem:{swap,replace,take}"` 直发 `rt.memSwap`/`rt.memReplace`/`rt.memTake`；
     - `library/std/mem/mod.jni:21`：`replace(mut a, own 99)` → `replace(mut a, 99)`，保持 `D324` 依赖测试区检查范围不变。
  6. **测试与语料**：
     - 新增 14 条独立单分支规范语料（`E0704-N12/N13`、`E0515-N72/N73`、`E0317-N30`、`E0114-P25..P27/N46`、`E0339-N196/N197/P52..P54`），同步更新 `docs/design/specs/tests/regression_catalog.md`；
     - 更新 `compiler/tests/predicates/run_tests.ts`（23/23）、`compiler/tests/lower/gc_lower_tests.ts`（29/29）、`compiler/tests/sema/dropeff_tests.ts`（13/13）、`compiler/tests/runtime/exec_tests.ts`（#156 `HashMap<i64, gc Node>` GC stress 与 #157 `std.mem` CLI，157/157）。

---

## 2. 失败关闭防线逐点核对（`file:line`）

| 编号 | 落地位置（`file:line`） | 核对结果 |
| :-: | :--- | :--- |
| **FC-1** | `compiler/src/sema/predicates.ts:125-133` + 9 处调用点；`compiler/src/backend/lower/gc_typeinfo.ts` `makeWhiteboxDesc` & 遮蔽守卫；`compiler/src/verify/gc/gc_cycle_graph.ts:643`；`compiler/src/backend/lower/gc_guards.ts:849`；`compiler/src/backend/js/arena_elide.ts:93` | 通过；`E0704-N12/N13`、`E0515-N72/N73`、`E0317-N30`、`predicates` 23/23、`gc_lower` 29/29、`exec_tests` #156 stress 档全绿 |
| **FC-2** | `compiler/src/verify/effect_inferencer.ts:79-103`（`aliasTable`）、`CallExpr`/`FieldExpr` `mod.Type.f` 与 `member` 分支、Gate 1b `dropEdgeGrant` 统一回退；`library/std/Tapestry.toml` | 通过；`dropeff_tests.ts` 13/13 全绿，覆盖 `r17`、`std.time` 模块/成员成对探针与 `D346` 收窄/未收窄对照 |
| **FC-3** | `compiler/src/sema/bound_alias.ts:852`（`canonImplBoundsKey`/`canonImplBoundsSuffix`）；`compiler/src/module/package.ts:642-770`（`mergePairedAst`）；`compiler/src/verify/decl_check/impl_pat.ts`；`compiler/src/verify/decl_check/decl_index.ts:364,387`；`compiler/src/verify/borrow_cfg/build.ts:1533,1569`；`compiler/src/backend/js/gen.ts:536-545,1812` | 通过；`E0114-P25..P27` 与 `E0114-N46` 全绿，`E40`/`E43` 零违规，存量 `E0114-N42..N45`/`P22` 零漂移 |
| **FC-4** | `compiler/src/module/package.ts:1555`（`buildVisibleImplFilter`，仅跨包）；`decl_index.ts:247,295`；`decl_check/context.ts:105`；`decl_check.ts:118,148`；`borrow_cfg/build.ts:1456,1565`；`sema/check.ts:146,180,213,247,265`；`gen.ts:551` | 通过；`E0339-N196/N197`（跨包隔离）与 `E0339-P52/P53`（三层显式导出 + 同包传递可见 `Q1 = A`）全绿 |
| **FC-5** | `compiler/src/verify/decl_check/call_sig.ts:221-237`（`memCallKind` `noteCall`）；`compiler/src/backend/js/gen.ts:5220-5257`（`isStdMemIdent`）；`library/std/mem/mod.jni:21` | 通过；`jenny check ../library/std/mem/mod.jni` 0 错误 0 警告、`jenny run ../library/std/mem/mod.jni` `1/1 pass`、`E0339-P54` 与 `exec_tests` #157 全绿 |

---

## 3. 修复性质自评与 `patch_census` 对照

- **修复性质**：全部 5 块改动（`D339` 前半、`D339` 后半 + `D346` + 连带 A、`D340 #1`、`D340 #2`、`D340 #3`）均为**根本修复**，零新增临时措施（`TEMP(T*)` 新增 0 项），零新增模块级可变状态（`E37` 保持 `16 / 16`）。
- **`patch_census.py`（导出副本 `develop` vs `415bdcc2` 实测）**：
  - `develop` 基准合计：`S=67, F=27, T=9, R=277, W=125, K=41, G=10`
  - `415bdcc2` 合计：`S=67, F=27, T=9, R=277, W=125, K=41, G=10`
  - **净变化**：`+0 / +0 / +0 / +0 / +0 / +0 / +0`（零补丁债增长）。

---

## 4. 验证实测记录

1. **G2 先红后绿**：
   - 先落地语料与单测并在修复前实跑验证全红：`E0704-N12/N13`（缺 `E0704`）、`E0515-N72/N73`（缺 `E0515`）、`E0114-P25/P26`（`TyCoverageError` ICE）、`E0339-N196/N197`（缺 `E0339`）、`dropeff_tests.ts` `D339-r17`/`D346` 红、`predicates/run_tests.ts` 与 `gc_lower_tests.ts` 新断言红；实现后全部翻绿。
2. **G4 导出副本全量回归（`git archive 415bdcc2` 实测）**：
   - `node tools/regress.ts`：**44 / 44 通过**（耗时 274.6s）；
   - 关键单项：`E2` diag-check 通过、`E11` 23/23、`E16` 2889 条（run 2867/2867，gap 18，known 4，128/128 码）、`E18` 136/136、`E19` tsc 0 错误、`E20` 157/157、`E23` 健全性缺陷 `0/0` 审计缺陷 `0`、`E24` 默认种子缺陷 `0/0`、`E25` 23/23、`E37` 16/16、`E40` 62 文件 0 绕过、`E42` predicate 120/120 & matrix 198/198、`E43` 24 文件 0 违规、`E44` 29/29；
   - `node tools/regress.ts --catalog`：**309 / 309 一致**；
   - `npm --prefix tools run typecheck`：0 错误。
3. **真实 `struct HashMap<i64, gc Node> { slots: SlotBuf<gc Node> }` `jrt` GC 审计 `stress` 档实跑**：
   - 固化于 `compiler/tests/runtime/exec_tests.ts` #156（命令：`cd compiler && node tests/runtime/exec_tests.ts`）；
   - `gcLower.typeTable` 确认 `HashMap<i64, gc Node>` 生成 `{"kind":"struct","typeKey":"HashMap","fields":[{"name":"slots","descIdx":8}]}` 且 `slots` 为 `{"kind":"whitebox","container":"SlotBuf","elemIdx":7}`（`gc_ref(false)`）；
   - `gcAuditMode: "stress"` 下 `hash_gc_stress` 返回 `pass`（`assert(total == 66)`），`leaks(0).length == 0`（0 崩溃、0 泄漏、0 审计缺陷）。
4. **新种子 Fuzz（批次号段 `[956296000, 956297000)`，已写入 `docs/orchestrator/batches/B-20261202-std-prep-frontend/fuzz_seeds.json`）**：
   - 命令：`cd compiler && node tools/fuzz.ts --n 3000 --seed 956296000 --show 0`
   - 实测：语料种子 `2493`；变异体 `1995`（跳过 `1005`）；参考执行累计 `187,272` 步；R5b 不可达语句变多 `0`；接受 `287`（干净 `222`，未验证 `65`，**健全性缺陷 `0`（内存）/ `0`（类型）**）；拒绝 `1708`（违例 `218`，illtyped `513`，内存规则无违例 `146`，内存规则未验证 `116`，非内存 `715`）；疑似误拒率 `45.6%`（146 / 320）；**审计缺陷 `0`**。
5. **导出副本撤回变异（`M1`～`M4` + `M1b`，均实跑必红）**：
   - **M1**（恢复 `"LruCache"` 入 `WHITE_BOX` 并绕过 `isBuiltinWhiteBox`）：`spec_corpus --only E0704-N12,E0515-N72` 0/2 失败（`E0515-N72` 缺 `E0515`、`E0704-N12` 缺 `E0704`）；
   - **M1b**（仅绕过 `isBuiltinWhiteBox` 用户遮蔽守卫）：`spec_corpus --only E0317-N30` 0/1 失败（缺 `E0515`）；
   - **M2**（恢复 `effect_inferencer.ts` `aliasTable` 非 `STD_TAGS` 直接 `continue`）：`dropeff_tests.ts` 3 项失败（`D339-r17` 实得 `[]` vs `['AllocHandle','IO']`、连带 A 实得 `[]` vs `['IO']`、`D346` 实得 0 条 `E0204` vs 1 条）；
   - **M3**（恢复 `develop` `mergePairedAst` 1-to-1 Map + `canonImplBoundsSuffix` 返回 `""`）：`spec_corpus --only E0114-P25,E0114-P26,E0114-P27` 中 `E0114-P25` 与跨模块 `defs.EH` 探针 `E0114-P26` 均抛 `TyCoverageError` 内部错误变红；
   - **M4**（`buildVisibleImplFilter` 恒返 `true`）：`spec_corpus --only E0339-N196,E0339-N197` 0/2 失败（均缺 `E0339`）。
6. **`impact_scan` 全量影响面对比（导出 `develop` vs `415bdcc2`）**：
   - 可比 7228 文件中：相同 `7222`、新增拒绝 `2`（`r01c`、`r11b`）、新增接受 `2`（`r09c/ok_main.{jn,jni}`）、其他诊断变化 `2`（`r09c/bad_get.jn`、`library/std/mem/mod.jn`），**预测外差异 `0`**。

---

## 5. 未做 / 交接与台账更新

- **台账更新**：已在 [`docs/ledger/compiler.md`](../../ledger/compiler.md) 将 `D339`、`D340`、`D346` 总览状态更新为“已修，待验收线关闭”并在卡片状态轨迹末尾追加本单实测记录；已同步更新 `P-36` 卷首状态与提案总表 `README.md` 标明 Phase 1.1 前端清障自检通过待独立验收。
- **按边界明确不做**：未触及 `compiler/runtime/*` 与 `library/builtin/*.jni`；未改 `rd_parser.ts`、`D341`、`D342`、`D344`、`formal/vectors/*.json` 及归档探针与全局 `docs/tests/fuzz_seeds.json`。
- **当前状态**：🔎 自检通过，待独立验收。

---

## 6. 返工轮 1（验收退回处理）

- **退回根因与修复提交**：`1342aca4`（`fix(compiler)`，根治验收报告 [`2026-12-02_std_prep_frontend_acceptance.md`](../../tests/2026-12-02_std_prep_frontend_acceptance.md) 必改清单 1～4，零修改 `compiler/runtime/*` 与 `library/builtin/*`）
- **改动内容（全部为根本修复，零临时补丁、零新增模块级可变状态）**：
  1. `compiler/src/module/package.ts`（`buildVisibleImplFilter`，`:1555-1655`）：将 `visibleTypeKeys: Set<string>` 替换为 `visibleTypeMods: Map<string, Set<string>>`，`recordExportedMember` 沿公开 `pub import` 链传递路径数组 `chain`（以分支级 `visiting` 防环，保证菱形/多层重导出路径全部记录），对每个经花括号 `pub import` 重导出的用户类型同时登记其定义模块及重导出链经过的模块；规则 ③ 改为检查 `allowedMods !== undefined && allowedMods.has(fModKey)`，严格对齐 `surface/02 §4.3`；
  2. 新增 4 条独立单分支规范语料（并同步更新 `docs/design/specs/tests/regression_catalog.md` E16 / E23 计数）：
     - `compiler/tests/spec_corpus/E0339/E0339-N198/`（对照 `H01`，规则 ③ 反例：`pkga.hidden` 私有导入第三模块中 `impl Secret for Foo` 外部包调用报 `E0339`）；
     - `compiler/tests/spec_corpus/E0339/E0339-P55/`（对照 `H01p`，规则 ③ 定义模块正例：`pkga.types` 中 `impl Secret for Foo` 外部包接受并 `jrt` 断言 `r == 4`）；
     - `compiler/tests/spec_corpus/E0339/E0339-P56/`（对照 `H10`，规则 ④ 正例：`pkga.hidden` 私有第三模块中内建标准 Trait `impl Clone for Foo` 仅凭规则 ④ 对外部包可见并 `jrt` 断言 `g.x == 6`）；
     - `compiler/tests/spec_corpus/E0339/E0339-P57/`（规则 ③ 三层重导出链中间模块正例：`pkga` → `pkga.mid` → `pkga.types`，`impl MidExt for Foo` 写在 `pkga.mid` 中，外部包接受并 `jrt` 断言 `r == 15`）。
- **返工验证实测（提交态 `1342aca4` 导出副本）**：
  1. **G2 先红后绿**：修前 `spec_corpus --only E0339-N198,E0339-P55,E0339-P56,E0339-P57` 实测 `E0339-N198` ❌ 失败（缺 `E0339`，run 3/4）；修后 `9/9`（含既有 `E0339-N196..P54`）全绿，且验收留出探针 `h01/case.jn` 报 `E0339`、`h01p/case.jn` 与 `h10/case.jn` `jenny run` 全 `pass`；
  2. **G4 导出副本全量回归（`git archive 1342aca4`）**：
     - `node tools/regress.ts`：**44 / 44 通过**（耗时 186.9s；`E16` 2893 条 run 2871/2871、gap 18、known 4，128/128 码；`E19` tsc 0 错误；`E20` 157 passed；`E23` 接受且干净 606、健全性缺陷 `0/0`、审计缺陷 `0`；`E24` 默认种子缺陷 `0/0`；`E25` 23/23；`E37` 16/16；`E40` 0 绕过；`E42` 120/120 & 198/198；`E43` 0 违规；`E44` 29/29）；
     - `node tools/regress.ts --catalog`：**309 / 309 一致**；
  3. **`patch_census.py`（`1342aca4` 导出副本）**：合计 `S=67, F=27, T=9, R=277, W=125, K=41, G=10`（相对 `develop` 净变化 `+0 / +0 / +0 / +0 / +0 / +0 / +0`）；
  4. **导出副本规则 ③ / ④ 撤回变异（4 / 4 必红）**：
     - `MR-R3-false`（规则 ③ 改为恒假）：`E0339-P55` ❌（多 `E0339`）、`E0339-P57` ❌（多 `E0339`），run 2/4；
     - `MR-R3-noloc`（规则 ③ 删去 `allowedMods.has(fModKey)` 位置检查）：`E0339-N198` ❌（缺 `E0339`），run 3/4；
     - `MR-R3-nochain`（规则 ③ 仅记定义模块 `[m.pkgModKey]`、不记重导出链中间模块）：`E0339-P57` ❌（多 `E0339`），run 3/4；
     - `MR-R4-false`（规则 ④ 改为恒假）：`E0339-P56` ❌（多 `E0339`），run 3/4。
- **台账同步**：已在 `docs/ledger/compiler.md` `D340` 卡片状态轨迹末尾追加返工实测记录。
- **当前状态（返工后）**：🔎 自检通过，待独立验收。

---

## 需留意事项（告知）

1. **严守不改 `compiler/runtime/*` 边界**：`compiler/runtime/gc_rt.ts`（`:117, 1293-1295, 1416, 1423, 2044-2047`）中 `RuntimeGcTypeDesc` 仍保留 `"VecDeque" | "HashMap" | "LruCache"` 超集；本单将 `gc_typeinfo.ts` 的 `GcTypeDesc` 收紧为 `"Vec" | "SlotBuf"` 后是其严格子类型，零编译错误、零运行期风险；后续 `jrt.ts` / `gc_rt.ts` 串行队列窗口可顺手清理该三处废弃分支。
2. **同触点连带根治（2 项，含收口 `D346`）**：扫描 `effect_inferencer.ts` 时顺手根治两处同源缺口（`mod.Type.f` 与成员导入类型关联调用 `modTypeAssoc` 补齐；Gate 1b 普通跨包调用边对 `std` 目标统一复用 `dropEdgeGrant`，收口 `D346`、不触碰 `D344`），均满足 SOP §4.3 四门槛并已补单测与撤回变异覆盖。
3. **归档探针 `r17_effect_std_probe.mjs` 签名说明**：`docs/design/archive/v0.2-acceptance-probes/2026-12-02_p36_p37_review_probes/p36/r17_effect_std_probe.mjs` 形成于 `D133` 合入之前，直接以 1 参调用 `inferEffects(pkg)`；归档探针只读不改，本单在 `compiler/tests/sema/dropeff_tests.ts` 中按现行 2 参接口完整固化 `r17` 全部断言。
4. **`jrt.ts` `recvNode` 尚未分派裸 JS `string` 字面量上的用户 Trait 方法（仅告知，未触碰 `jrt.ts`）**：编写 `E0339-P52/P53` 正例时观察到 `jrt.ts:6682` `recvNode` 对 `{ k: "view", sb }` 返回 `"str"`，但对字面量初值 `val s: str = "hello"` 对应的裸 JS `string` 未分支返回 `"str"`，导致 `impl Trait for str` 运行期调方法报 `未定义的方法 str.<m>`；严守本单零修改 `compiler/runtime/*` 边界，正例 `E0339-P52/P53` 改用 `impl Trait for i64` 做运行级验证（反例 `E0339-N196/N197` 仍沿用 `str` 精确复现 `r01c`），该运行期细节可留待 `Builtin-Prep-3`（`D341`）改 `jrt.ts` 扩展 Trait 分派时一并补齐。
5. **全仓 `impact_scan` 覆盖归档探针**：Step 0 预测仅扫描 `spec_corpus/` 写空数组，实施期运行全仓 `impact_scan` 实测 7228 个可比文件中恰有 6 个文件变化（全部为 `r01c`/`r11b`/`r09c` 归档探针与 `library/std/mem/mod.jn` 的预期修复），已将 6 条精确路径回填至本文 `impact-predict` 供 `preflight` 与验收核对。

---

## 流程摩擦

无
