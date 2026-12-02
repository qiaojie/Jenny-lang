# T-20261202-std-prep-frontend：`std` Phase 1.1 前端清障（`Std-Prep-Frontend`）任务日志

- **任务 ID**：`T-20261202-std-prep-frontend`（批次 `B-20261202-std-prep-frontend`）
- **交接单**：[`docs/handoff/T-20261202-std-prep-frontend.md`](../../handoff/T-20261202-std-prep-frontend.md)
- **关联提案与台账**：[`P-36 v2`](../../design/specs/proposal/stdlib_architecture_and_rust_parity_proposal.md)（附录 D 拍板结论：`P36-Q1`、`P36-Q4`、`P36-Q7`、`P36-Q9 = A`）、[`D339`](../../ledger/compiler.md#d339)、[`D340`](../../ledger/compiler.md#d340)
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
   - `r11b`（`docs/tests/2026-12-02_p36_p37_review_probes/p36/r11b_lru_clean/send_check.jn`）：`jenny check` 退出码 `0`（0 诊断），含 `handle(own)` 的 `struct LruCache` 绕过 `Send` 检查（`D339` 前半复现）；
   - `r17`（`docs/tests/2026-12-02_p36_p37_review_probes/p36/r17_effect_std_probe.mjs`）：归档脚本按 `D133` 前 1 参调用 `inferEffects(pkg)`，在 `effect_inferencer.ts:1906` 抛出 `TypeError: Cannot read properties of undefined (reading 'entry')`；实读 `effect_inferencer.ts:83-93` 确认 `e.stdTag !== null` 且 `STD_TAGS.get(e.stdTag) === undefined` 时直接 `continue` 丢弃 `e.target`（`D339` 后半复现）；
   - `r09c`（`docs/tests/2026-12-02_p36_p37_review_probes/p36/r09c_dual_inherent_final/ok_main.jn`）：`jenny check` 抛出未捕获 `TyCoverageError` ICE（`CallExpr@ok_main.jn:5:29`、`CallExpr@ok_main.jn:9:37` 无类型，`D340` #1 复现）；
   - `r01c`（`docs/tests/2026-12-02_p36_p37_review_probes/p36/r01c_private_import_leak/app/main.jn`）：`jenny check` 退出码 `0`（0 诊断），私有子模块 `transform` 的 `impl SecretExt for str` 泄漏至外部包 `app`（`D340` #2 复现）；
   - `r11c`（`docs/tests/2026-12-02_p36_p37_review_probes/p36/r11c_lru_take_run/take_opt.jni`）：`jenny run` 退出码 `1`，`r11c_opt` `pass`，但 `std.mem swap, replace, and take` 报 `unrunnable 泛型函数 swap 缺检查器实例化注解`；直跑 `node compiler/src/jenny.ts run library/std/mem/mod.jni` 同样报此错（退出码 `1`），直跑 `jenny check library/std/mem/mod.jni` 报 `W0203_REDUNDANT_OWN` 于 `:21:35`（`own 99`）（`D340` #3 复现）。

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

#### 1. 规范同批更新（A 级已拍板 `P-36` 分步落地）
- [`docs/design/specs/next/02_concurrency_and_fiber.md`](../../design/specs/next/02_concurrency_and_fiber.md) §5.1 判定表第 8 行：收紧为“内建白盒容器：`Vec<T>`、`SlotBuf<T>`”，注明纯 `.jn` 标准库容器（`VecDeque`、`HashMap`、`LruCache` 等）按第 6 行普通 `struct` 字段归纳；
- [`docs/design/specs/core/04_errors_and_effects.md`](../../design/specs/core/04_errors_and_effects.md) §5.2：补记标准库中纯计算模块与混合模块内的纯值类型/函数（如 `std.mem`、`std.math`、`std.time.Duration`）按真实调用图推导为 $\varepsilon = \emptyset$，仅实际调用宿主系统原语的入口携带对应能力标签。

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
  - **连带修复项 B（同触点，满足 SOP §4.3 四门槛）**：Gate 1b（`:2062, :2080-2084`）中，普通跨包调用边目前只查 `edgeMap?.get(target.package)`，当调用方包在 `Tapestry.toml` 声明 `[dependencies] std = { allow_effects = [] }`（该配额存于 `stdGrantsByPkg` / `depGrants.get("std")`，不入 `edgeMap`）且调用非 `STD_TAGS` 的 `std.time.now_with_io()` 时会漏掉门禁 1。修法：将 `:2062` 改为 `if (edgeMap === undefined && stdGrant === undefined) continue;`，普通跨包调用边与析构边共用同一 `dropEdgeGrant(target.package, edgeMap, stdGrant, dropTables.stdPkgs)`（约 5 行改动；无 `[dependencies].std` 条目时 `stdGrant === undefined`，零误伤既有测试）；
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
  - **`compiler/src/backend/js/gen.ts`**：`:1812` `implInfoOf(d)` 拼上 `canonImplBoundsSuffix(d, this.boundAliasCtx)`，确保 `implTagById` / `FnInfo.implId` / `implConstJs` 与 `CallInst.implId` 全链路逐字节一致；
  - **严格保留不改（防 `E0114` 退化与 `E0104` 叠报）**：
    - `blueprint_signature.ts` 的 `implKeyOf` 保持不含约束，继续将同目标 `.jni`/`.jn` 块归同桶并按共享方法名调用 `implTypeParamDiffs` 精准报 `E0114`；
    - `syntax_checker.ts` 的 `implOwner` 保持不含约束，避免 `E0114-N43/N44/N45` 叠报 `E0104` 或 `E0114-P22` 跨模块别名误报 `E0104`。

- **D340 #2（门面私有 `import` `Trait impl` 跨包隔离）**：
  - **`compiler/src/module/package.ts`**：新增纯图查询函数 `buildVisibleImplFilter(pkg: LoadedPackage, targetMod: LoadedModule): (file: CoreModuleFile, impl: ImplDecl) => boolean`：
    - 从 `targetMod` 的直接 `import` 边与公开 `pub import` 重导出链（**严格只追踪 `e.decl.isPub === true` 的边，绝不穿透私有 `import`**）计算三集合：
      1. `fullExportModKeys: Set<string>`：`targetMod` 自身、直接 `import` 模块，以及沿无花括号 `pub import sub` 传递重导出的模块键；
      2. `visibleTraitKeys: Set<string>`：经 `pub import sub.{Tr}`（含多层 `pub import` 链）公开重导出的 Trait 声明身份键 `declKey`；
      3. `visibleTypeKeys: Set<string>`：经 `pub import sub.{Ty}`（含多层 `pub import` 链）公开重导出的用户类型（`StructDecl`/`EnumDecl`/`ErrorDecl`/`TypeAliasDecl`）声明身份键 `declKey`（伴随其声明模块键）。
    - 判定规则：对于外部模块 `f`（`modKeyOf(f) !== targetMod.pkgModKey`）中的 `Trait impl`（`d.forType !== null`），仅当满足以下任一条件时可见，否则屏蔽（固有 `impl` 保持由宿主类型可见性决定，不在此误杀）：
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
4. **不处理 `D342`**（控制流壳臂尾 `READ_MOVED` 另开小单）；
5. **不手改 `formal/vectors/*.json` 或归档只读探针 `docs/tests/2026-12-02_p36_p37_review_probes/`**；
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

经全仓扫描 `compiler/tests/spec_corpus/` 确认：① 存量语料中零文件引用未声明裸 `VecDeque`/`HashMap`/`LruCache`（`E0515-P42.jn` 仅注释提及）；② `E0114-N42..N45` 与 `E0114-P22` 已逐一核对签名检查与 `syntax_checker.ts` 边界，保持零漂移；③ 存量多包 `pub import` 语料均显式重导出所需模块或类型/Trait，且保留直接导入与伴随可见性，零意外拒绝；④ `library/std/mem/mod.jni:21` 删除多余 `own` 消除 1 条既有 `W0203` 警告（属本单直接修改文件，`impact_scan` 按两边内容不同另列）。因此存量未改语料预期 0 差异：

```json impact-predict
{
  "expected_new_reject": [],
  "expected_new_accept": [],
  "expected_other_change": []
}
```

---

## 待用户裁定项

无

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

## 需留意事项（告知）

1. **严守不改 `compiler/runtime/*` 边界**：`compiler/runtime/gc_rt.ts`（`:117, 1293-1295, 1416, 1423, 2044-2047`）中 `RuntimeGcTypeDesc` 仍保留 `"VecDeque" | "HashMap" | "LruCache"` 超集；本单将 `gc_typeinfo.ts` 的 `GcTypeDesc` 收紧为 `"Vec" | "SlotBuf"` 后是其严格子类型，零编译错误、零运行期风险；后续 `jrt.ts` / `gc_rt.ts` 串行队列窗口可顺手清理该三处废弃分支。
2. **同触点连带根治（2 项）**：扫描 `effect_inferencer.ts` 时发现相邻同触点两处同源缺口（`mod.Type.f` 被 `rootIdent` 截胡跳过 `modTypeAssoc`；Gate 1b 普通跨包调用边对 `std` 目标未回退 `stdGrant`），均满足 SOP §4.3 四门槛，已显式纳入本单第 0 步设计卡一并根治。
3. **归档探针 `r17_effect_std_probe.mjs` 签名说明**：`docs/tests/2026-12-02_p36_p37_review_probes/p36/r17_effect_std_probe.mjs` 形成于 `D133` 合入之前，直接以 1 参调用 `inferEffects(pkg)`，在现行 `HEAD` 触发 `sigma` 为 `undefined`；归档探针按纪律只读不改，实施阶段在常驻单测中按现行 2 参接口（`NO_SIGMA` / `checkModuleReport`）固化 `r17` 全部断言。

---

## 流程摩擦

无
