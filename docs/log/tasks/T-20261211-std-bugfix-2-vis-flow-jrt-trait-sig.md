# 任务日志：T-20261211-std-bugfix-2-vis-flow-jrt-trait-sig（标准库清障包 2：根治 `D458` / `D460`+`AF6` / `D453` / `D463` / `D464` + `h05_inv_pub` 回归锁）

- **任务 ID**：`T-20261211-std-bugfix-2-vis-flow-jrt-trait-sig`
- **所属批次**：`B-20261211-std-bugfix-2`
- **工作分支**：`orch/T-20261211-std-bugfix-2-vis-flow-jrt-trait-sig`
- **基准 `HEAD`**：`cf99c7a7b`（对照基准 `develop`）
- **交接单**：[`docs/handoff/T-20261211-std-bugfix-2-vis-flow-jrt-trait-sig.md`](../../handoff/T-20261211-std-bugfix-2-vis-flow-jrt-trait-sig.md)
- **处理台账**：`D458`、`D460`（连带 `AF6`）、`D453`、`D463`、`D464`；顺手补 `h05_inv_pub` 回归锁并勾选 `docs/plan/todo.md`
- **当前阶段**：实施自检通过，待独立验收（第 0 步已于 `47e1fe7f` 通过；实施提交 `f957055c` / `8ba890e6`）

---

## 1. 基线实测复现（`cf99c7a7b`）

在当前工作区（未改任何源码）逐项复跑交接单指定的 5 项复现探针，实测全部 1:1 复现：

| 编号 | 复现命令与对象 | 基线实测输出 | 期望行为 |
| :--- | :--- | :--- | :--- |
| **`D458`** | `node compiler/src/jenny.ts check docs/tests/2026-12-11_s0_slice_ops_acceptance_probes/x_d458_std_pkg_vis/probe.jn` | `check：零诊断通过。` | 报 `E0504_UNEXPORTED_MODULE` |
| **`D460` / `AF6`** | `node compiler/src/jenny.ts check docs/tests/2026-12-11_s0_slice_sort_acceptance_probes/x_d460_forward_ref_e0203/probe.jn` | `check：共 2 条诊断（2 错误，0 警告）`：第 8 行 `perm_fwd` 与第 17 行 `perm_fwd_generic` 报 `E0203_VIEW_STRUCT_ESCAPE`（`此处使用签名契约`），第 31 行后向调用 `perm_back` 零诊断 | 零诊断通过 |
| **`D453`** | `node compiler/src/jenny.ts check docs/tests/2026-12-10_std_bugfix_1_slice_str_contract_cli_probes/h08_d453_sig_bare_name/{solo.jn,pkg/mod.jn}` | 两文件均报 `1 错误`：`E0106_READONLY_PARAM_MUTATION`“调用 mut 形参 dest 必须写 mut” | 两文件均零诊断通过 |
| **`D463`** | `node compiler/src/jenny.ts run [--backend=c99] docs/tests/2026-12-11_s0_slice_mod_acceptance_probes/x_d463_jrt_fn_value_name_collision/probe.jn --fn main` | `jrt`：`unrunnable`（`main：未定义的名字 heapsort_range` @ line 17）；`C99`：输出 `1` | 双后端均通过并返回 `1` |
| **`D464`** | `node compiler/src/jenny.ts run [--backend=c99] docs/tests/2026-12-11_s0_slice_mod_acceptance_probes/x_d464_trait_contract_not_woven/probe.jn --fn {req_case,ens_case,gen_req_case}` | `jrt`：三者均 `pass`；`C99`：三者分别输出 `2` / `-9` / `2` | 双后端三者均触发 `CONTRACT_VIOLATION` |

---

## 2. 第 0 步设计卡：改什么、不改什么与 6 项必答清单

### 2.1 改什么（5 项根本修复 + 1 项连带小修 + 1 项回归锁）

全部修复均落在各自规则的**单一真值定义处**，**不新增任何平行状态表**，**不新增任何模块级可变全局变量**（`E37` 零增量），严格维持 `verify/ownership/`、`backend/lower/`、`backend/c99/` 0 值循环 DAG 与 `E43` 导入方向守卫：

1. **任务 1（根本）· `D458`（`compiler/src/module/package.ts`）**：
   - 在 `parsePairedModule`（`:834–839`）修补 `visMap` 查表键：`[modules]` 短键（如 `library/std/Tapestry.toml` 的 `slice = { vis = "pub" }`、`io = { vis = "pub" }`）同时匹配剥离 `${pkgName}.` 前缀后的 `modDeclPath`（如 `"std.slice"` → `"slice"`）与目录模块 `relDir`（`slice/mod.jni` → `"slice"`），符合 `R05 §3.2`（`module` 头可等于 `<键>` 或 `<pkg>.<键>`）。**若不修此点，开启 `std` 边 `E0504` 后，`import std.slice`（尚未在 `library/std/mod.jni` `pub import`）会因 `configuredVis === undefined` 被误判 `vis = "pkg"` 而报假 `E0504`**；
   - 在 `effectiveMemberVis`（`:1422–1442`）对整模块 `pub import`（`e.decl.names === null`）同步登记被重导出子模块末段名（`lastSeg(e.decl.path) → "pub"`），使 `import std.{io}`（`E0347-P9`/`P10`/`N15`/`N16`）在跨包成员可见性判定中命中 `"pub"`；
   - 在 `checkModuleGraph` 提取单一辅助函数 `checkImportEdgeVisibility(pkg, src, e, diags)`：
     - **同包判定**按 `R05 §3.3` 严格比较非空 `pkg_id`（`src.pkgId !== "" && target.pkgId === src.pkgId`），与 `resolve/module_paths.ts:44` `canSeeInModule` 同口径（`std` 内部模块互见、`std.slice` `pub import std.slice.ops.{...}` 均放行）；
     - **跨包判定**移除 `:1811` 对 `e.stdTag !== null` 的跳过，并在无清单单文件模式（`:1692–1716`）对 `e.stdTag !== null && e.target !== null` 调用同一 `checkImportEdgeVisibility`（保留 `:1723` 对 `e.unresolved !== undefined && e.stdTag !== null` 未落地 vNext `std` 模块的豁免）；
     - **成员可见性防假叠报**（`:1855`）：将 `if (v !== "pub")` 收紧为 `if (v !== undefined && v !== "pub")`——成员不存在（`v === undefined`，如 `import std.io.{nope}`、`import std.mem.{__jn_mem_swap}`）由 `resolver` 报 `E0347`，绝不叠报虚假 `E0504`；成员存在且为 `pkg` 或模块私有（`v === "pkg" || v === null`）报 `E0504`。

2. **任务 2（根本）· `D460` + `AF6`（`compiler/src/verify/ownership/flow.ts`、`origin.ts`、`context.ts`）**：
   - 将 `runOwnership`（`flow.ts:35–38`）升级为 `R09 §4.1` 规定的**模块内调用图 Tarjan SCC 逆拓扑序 + SCC 内单调最小不动点推导**：
     - 收集 `ctx.in.model.fns` 的模块内调用边（含自由函数、方法、关联函数、闭包体内调用以及 `@operator("[]")` 视图下标调用 `indexOpCall`），复用 `origin.ts` 导出的唯一 `calleeKey`；
     - Tarjan 算法在 $O(V + E)$ 内按逆拓扑序（被调 SCC 严格先于调用方 SCC）产出全部 SCC；
     - 非递归单节点 SCC 直接跑一次 `checkFn`（零额外开销）；自递归或互递归 SCC 先以格底 $\bot$ 预置全部成员的 `FlowImpl`，循环做静默干跑（回滚 `diagnostics` / `unknownSites` / `dropFacts` / `gcViewReported` / `skip` / `armOrg`）并对 `FlowImpl` 四项字段（`ret`、`dests`、`reborrowRet`、`reborrowDests`）取显式单调并集直至不动点收敛，再用收敛后的 `FlowImpl` 跑一次最终校验产出真实诊断与 `dropFacts`；
     - 将每函数的诊断与 `dropFacts` 按原始 `ctx.in.model.fns` 声明顺序汇总，保证诊断输出顺序稳定确定；
   - 更新 `origin.ts:1235` 注释（去除“前向引用”回退口径）并优化 `origin.ts:419` `E0203` 在 `FlowContract` 真正回退路径（`dyn` / 函数值 / 泛型约束）的 `fixRecipe` 文案，明确告知抽象调用按签名契约保守合流并提供对路修法；同步推进 `docs/ledger/ai_friction.md` 中 `AF6` 状态轨迹。

3. **任务 3（根本）· `D453`（`compiler/src/verify/borrow_cfg/{ir,build,types}.ts`、`compiler/src/verify/ownership/{call,origin}.ts`）**：
   - 彻底消除所有权检查器对自由函数签名的裸名查找与裸名回退：
     - `BcModule` 新增只读字段 `readonly headKey?: string`（由 `buildBorrowCfg` 填入当前模块 `headKey`，供无 `resolver` 的极少数直调单测只查本模块签名、绝不跨模块泄漏）；
     - 在 `borrow_cfg/types.ts` 提供唯一 `identSigKey` / `resolveIdentSig` 入口：
       1. 若 `c.src?.kind === "IdentExpr" && c.src.declKey !== undefined`：严格查 `model.sigs.get(unameOfKey(c.src.declKey))`，零裸名回退；
       2. 否则先查局部词法绑定 `env.bindingType(c.name)`（若是 `closure` 返回闭包签名；若是其他局部绑定返回 `null`，绝不穿透到导入模块的 `model.sigs`）；
       3. 仅当无局部绑定且未经过 `resolver`（如单文件单测）时，查本模块 `headKey` 对应的唯一键 `unameOfKey(declKeyOfDecl(model.headKey, c.name))`；
     - 修正 `memIntrinsicKind`（`borrow_cfg/types.ts:835–853`）：
       - 保留 `stdMemIntrinsicOf(c.name, model.pkgId)`（仅 `STD_PKG_ID` 内部 `__jn_mem_*`）；
       - `c.kind === "ident"` 仅当 `c.src.declKey` 精确等于 `std::std.mem:{swap,replace,take}` 时命中（绝不凭裸名 `"swap"|"replace"|"take"` 劫持本地同名函数！）；
       - `c.kind === "opaque"` 仅当 `c.path[0]` 精确命中 `unameOfKey("std::std.mem:{swap,replace,take}")`（或无 `c.src` 的合成单测匹配 `"mem.*"/"std.mem.*"`）时命中；
     - 删除全部 4 处裸名/末段回退：`ownership/call.ts:511`、`borrow_cfg/types.ts:1063–1067`、`borrow_cfg/types.ts:1395–1399`、`ownership/origin.ts:1071–1072`；
     - `ownership/origin.ts:1038–1042` `calleeKey` 的 `ident` 分支统一改用 `identSigKey`，保证跨模块同名自由函数的 `FlowImpl` 键与 `model.sigs` 键 1:1 对齐。

4. **任务 4（根本）· `D463`（`compiler/src/backend/js/gen.ts`）**：
   - 在 `FnInfo` 上记录登记时已知的唯一键 `readonly key: string`（即 `this.fns.set(un, ...)` 的 `un`，零新增表）；
   - `gpPlain` `case "IdentExpr"`（`:4607`）改按 `const fnKey = e.declKey !== undefined ? unameOfKey(e.declKey) : e.name; const f = this.fns.get(fnKey);`（与紧邻 `:4605` `this.consts` 同口径），彻底消除本地顶层函数作函数值时被已加载 `std`（私有函数或 `.jni` 测试助手）或普通跨模块同名函数遮蔽报“未定义的名字”的根因；
   - 同步修正 `:4610`、`:5558`、`:6031` 三处 `this.contracts.get(f.owner === null ? f.decl.name : ...)` 为 `f.owner === null ? f.key : ...`，防止同名泛型函数作值或调用时漏取蓝图泛型形参；
   - 收紧 `:6372` 与 `:6586` 的调用查找：`c.declKey !== undefined ? this.fns.get(unameOfKey(c.declKey)) : this.fns.get(c.name)`，删除 `declKey` 非空时的裸名回退，防止体为空的外部声明误落到其他模块同名函数。

5. **任务 5（根本）· `D464`（`compiler/src/sema/type_subst.ts`、`backend/js/gen.ts`、`backend/lower/mono.ts`、`backend/c99/{context,emit_stmt}.ts`）**：
   - 在中立层 `compiler/src/sema/type_subst.ts`（`E43` 白名单内，零 `verify/` 依赖）新增 3 个纯函数作为双后端与单态化层的**唯一真值定义处**：
     - `mergeTraitDeclContracts(prev: TraitDecl | undefined, next: TraitDecl): TraitDecl`：配对 `.jni`/`.jn` 两侧同名 `TraitDecl` 合并时保留 `.jni` 侧成员契约与有体默认方法，防止 `.jn` 重述 `trait` 覆写丢失契约（与 `D418` `StructDecl` `invariant` 合并同构）；
     - `rebindTraitContractExpr(expr, opts)`：将 Trait 方法契约表达式安全重绑定到具体 `impl` 方法上下文——按位置重命名值形参（严格遵守块/闭包/`for`/`match`/`if is`/`catch` 内部词法遮蔽，且绝不改写带 `declKey` 的模块级常量/函数与字段/构造键名），并同步把 `Self`、`Self.Assoc`、Trait 级 `typeParams`（代换为 `implDecl.target` 的类型实参）及方法级 `typeParams`（按位置改名为 `impl` 方法形参名）代换进全部 29 类 `Expr` 节点及其 `ty` / `inst` 元数据；
     - `resolveEffectiveFnContracts(spec)`：实现 `R03 §1.4` 规范口径——先收集 `impl` 自有 + `.jni` 配对蓝图 `impl` 桩契约 `implContracts`；当 `implDecl.forType !== null` 且命中 `traitMember`（且 `traitMember !== fnDecl`，避免默认方法体重复织入）时：① 若 `implContracts` 无任何 `RequiresClause`，继承经 `rebindTraitContractExpr` 重绑定后的全部 Trait `RequiresClause`（含 `elseExpr`）；若 `implContracts` 已有自有 `RequiresClause`，保留 `impl` 较弱前置条件、不叠加更强 Trait `requires`；② 始终将重绑定后的全部 Trait `EnsuresClause`（含 `old(...)` 与 `result`）与 `impl` 自有 `EnsuresClause` 合取返回；
   - **三端统一接入**：
     - `backend/c99/context.ts`：扫描 `input.blueprintFiles` 与 `allFiles` 的 `TraitDecl` 时统一经 `mergeTraitDeclContracts` 合并进 `this.traits`（从而同步通过 `input.query.traits` 喂给 `mono.ts`）；
     - `backend/lower/mono.ts`：`buildMonoDeclIndex` 先以 `input.query.traits` 预置并用 `mergeTraitDeclContracts` 合并 `input.files`；`expandWorklist`（`:2207–2227`）改调 `resolveEffectiveFnContracts` 扫描全部有效契约表达式（确保 Trait 契约内调用的助手函数/方法与 `old(...)` 克隆方法均被单态化）；
     - `backend/c99/emit_stmt.ts`：`ActiveFnState` 新增 `readonly contracts: readonly ContractClause[]`，在函数入口一次调用 `collectFnContracts`（底层委托 `resolveEffectiveFnContracts`）并缓存于 `fnState.contracts`，`requires`、`oldSnapshots` 与 `emitEnsuresChecks` 共享同一批重绑定后的 AST 节点对象引用（**彻底保证 `fnState.oldSnapshots.get(oldE)` 对象身份 100% 命中**）；
     - `backend/js/gen.ts`：`TraitDecl` 登记改用 `mergeTraitDeclContracts`；`emitFn`（`:2180`）改调 `resolveEffectiveFnContracts` 统一产出 `requires` 与 `ensures`（自动进入入口检查、`collectOlds` 与 `ret` 出口检查）。
   - **连带小修（满足 SOP §4.3 四项门槛）· `compiler/src/verify/decl_check/decl_rules.ts`（`:368–402`）**：
     - `checkTraitImpl` 在做 `E0507`/`E0508` 静态契约蕴含比较前，复用同一中立函数 `rebindTraitContractExpr` 将 `mem.contracts` 的形参名重绑定为 `cand.params`（约 6 行代码）。解决“当 `impl` 方法将形参 `i` 改名为 `idx` 并书写更弱 `requires idx >= -5` 时，因左值名 `i !== idx` 误报 `E0507`”的同源小问题；零规范争议、边界完全可控、对存量同名语料零影响。

6. **顺手补回归锁 · `h05_inv_pub`（`compiler/tests/c99/std_bugfix_2_tests.ts` + `compiler/tests/lower/c99_abi_lower_tests.ts` + `docs/plan/todo.md`）**：
   - 将 `h05_inv_pub`（`.jni` 标 `pub` 且无契约、`.jn` 省略 `pub` 的方法在 C99 织入 `struct invariant`）写成正式双后端端到端回归用例纳入 `E49`（`c99_abi_lower_tests.ts`），确保撤回 `backend/c99/context.ts:704` 的 `|| m.vis === "pub"` 时 `regress` 必红，并勾选 `docs/plan/todo.md:73`。

### 2.2 不改什么（防撞红线与范围边界）

- ❌ 不改 `library/builtin/*.jni`、`compiler/src/sema/builtins*.gen.ts`、`R14`–`R17` 真值源与生成物；
- ❌ 不改 `formal/`；
- ❌ 不改 `compiler/src/syntax/spin_meta/` 及 `R01`/`R03`/`R14` 的 `@spin` 节（与 `B-20261211-s3-spin-1` 车道零重叠）；
- ❌ 不改 `library/std/slice/*.jn`、`library/std/slice/*.jni` 或 `library/std/mod.jni`（`std.slice` 正式挂载与升格 `Production` 单独收口）；
- ❌ 不改 `D269`（生产 `.jn` 裸 `assert` 收紧）；
- ❌ 不改全局 `docs/tests/fuzz_seeds.json`（编排模式 fuzz 种子仅追加本批次 `docs/orchestrator/batches/B-20261211-std-bugfix-2/fuzz_seeds.json` 号段 `[998320000, 998321000)`，首号 `998320000`）；
- ❌ 不修改 `docs/tests/2026-12-11_s0_slice_*_acceptance_probes/` 下已归档的历史验收探针文件（其 `D458` 预期变化全部精确登记在 `impact-predict`）；
- ❌ 不在 `D464` 中扩单改造空块盖章 `impl Trait for Type {}` 的 Trait 契约织入及 C99 `buildVTable` 对空块 `impl` 查找固有方法的既有缺失（当前 `mono.ts:1326` 未将空块 `impl` 映射到 `inherentMethods`，且空块盖章直接调用固有方法是否触发 Trait 契约待规范裁定；已按第 0 步核对补充 #1 领号登记新台账 [`D465`](../../ledger/compiler.md#d465)，本单严格交付 `impl Trait for Type { fn ... }` 与默认方法体的双后端契约织入）。

---

## 3. 交接单 §3 六项必答清单实测详情

### 必答 1：`D458` 存量影响全仓扫描

- **检索目录**：`compiler/tests/`、`library/std/`、`benchmarks/seed_10/`、`docs/design/specs/`、`tools/`、`docs/tests/`（排除 `docs/design/archive/` 与 `**/perf_probes/**`，与 `impact_scan.ts:22` 同口径）。
- **检索正则与命令**：
  - `rg -o --no-filename "import\s+std(\.[A-Za-z0-9_]+)+(\.\{[^}]*\})?" --glob "*.jn" --glob "*.jni" --glob "!docs/design/archive/**" --glob "!**/perf_probes/**" .`
  - `rg -l "import\s+std\.slice\.(ops|search|sort)" docs/tests/ compiler/tests/ library/std/ benchmarks/`
- **`library/std/Tapestry.toml` 现行 `vis` 清单**：
  - `vis = "pub"`：`io`、`fs`、`net`、`env`、`process`、`math`、`mem`、`slice`、`"std.cmp"`、`"std.math.int"`（共 10 个，外加根模块 `std` 默认 `pub`）；
  - `vis = "pkg"`：`"std.slice.ops"`、`"std.slice.search"`、`"std.slice.sort"`（共 3 个）。
- **全仓命中清单与处置方案**：
  1. **`compiler/tests/`**：**0 处**导入 `std` `pkg` 子模块或非 `pub` 成员。
     - 注：`compiler/tests/spec_corpus/E0347/E0347-N11` (`import std.io.{nope}`)、`E0347-N12` (`import std.io.{Nope}`) 导入不存在成员（`v === undefined`），因 `checkImportEdgeVisibility` 仅对 `v !== undefined && v !== "pub"` 报 `E0504`，故保持仅报 `E0347`；
     - `compiler/tests/spec_corpus/E0347/E0347-P9`/`P10`/`N15`/`N16` 写 `import std.{io}`，因 `effectiveMemberVis` 补登记整模块 `pub import` 末段名 `"io" → "pub"`，保持零假 `E0504`；
  2. **`library/std/`**：仅 `library/std/slice/mod.jni:26,28,30` 导入 `std.slice.{ops,search,sort}`，属于 `std` 同包（`src.pkgId === "std" && target.pkgId === "std"`），合法放行；
  3. **`benchmarks/seed_10/`、`docs/design/specs/`、`tools/`**：**0 处**导入 `std` `pkg` 子模块；
  4. **`docs/tests/`（历史验收探针目录，30 个 `.jn`/`.jni` 文件）**：
     - 其中 7 个为专测 `D458` 的反例探针（`s0_slice_mod_acceptance_probes/neg/N11`–`N13`、`pkg_e0504_{ops,search,sort}/probe.jn`、`s0_slice_ops_acceptance_probes/x_d458_std_pkg_vis/probe.jn`），基线实测均为零诊断，修后如期报 `E0504`；
     - 其余 23 个为 `std.slice` 门面落地前对内部子模块所写的历史留出/故障/规模探针（`s0_slice_ops_acceptance_probes/faults/F01`–`F10` 与 `holdout_slice_ops.jni`、`s0_slice_search_acceptance_probes/{holdout,scale}_slice_search.jni`、`s0_slice_sort_acceptance_probes/{holdout_slice_sort_{a,a2,a3,b,b2,b3,c,d},scale_slice_sort,scale_slice_sort_zero_alloc}.jni`），基线实测均为零诊断，修后按 `R05 §3.2` 正确报 `E0504`。不修改历史探针文件，全部 30 个文件精确写入本日志 `impact-predict.expected_new_reject`。

### 必答 2：`D460` SCC 不动点收敛论证与 `E37` 核查

1. **模块内调用图构建（`verify/ownership/flow.ts`）**：
   - 顶点集 $V = \{0, \dots, N-1\}$ 对应 `ctx.in.model.fns`（覆盖自由函数、固有/Trait `impl` 方法、Trait 默认方法、`BlueprintTestBlock`）；
   - 函数身份键 $K(f) = \text{fn.implKey} \ ?? \ (\text{fn.owner} \neq \text{null} \ ? \ \text{"owner.name"} : \text{fn.name})$；建立局部索引 `keyToIndices: Map<string, number[]>`（处理错误程序重复定义 `E0317` 时不静默丢节点）；
   - 对每个 $f_i$ 递归遍历其 `BcStmt` / `BcExpr`（含嵌套 `closure.body`），在所有 `call` 节点以及返回视图的 `index` 节点（经 `indexOpCall(ctx, e)`）上构造轻量只读帧（仅加载 `curFn`/`curTypeParams`/`params` 以便 `calleeKey` 读取 `src.ty` 与 `typeParamBounds`）调用 `origin.ts:calleeKey(ctx, call)`；若命中 `keyToIndices.get(k)`，对每个 $j \in \text{keyToIndices.get}(k)$ 添加有向边 $i \to j$（若 $i = j$ 则标记 `selfLoop[i] = true`）；
   - 经 trait 约束调用（如 `E0203-N32`/`N35` 中 trait 默认体调用 `self.mid()`）时，`calleeKey` 返回 `"Self.mid"`，不在 `keyToIndices` 中，自然不连边并维持 `FlowContract`（完全遵循 `R09 §4.1`）。
2. **Tarjan SCC 拓扑序**：
   - 标准 Tarjan 算法在 $O(|V| + |E|)$ 内计算全部强连通分量，其出栈次序天然满足**逆拓扑序**：若存在跨分量边 $C_1 \to C_2$，则被调分量 $C_2$ 必先于调用方分量 $C_1$ 完成收敛与落账；
   - **非递归单节点 SCC**（$|C| = 1 \land \neg\text{selfLoop}[u]$）：所有模块内被调方均已收敛，直接单次执行 `checkFn`，零重复计算。
3. **单调不动点迭代与终止性证明**：
   - 对**含环 SCC**（$|C| > 1 \lor \text{selfLoop}[u]$）：
     - **有限格**：对每个函数 $f \in C$，设其形参集合为 $P_f$（$|P_f| = p_f$）。`FlowImpl(f)` 的四元组状态落在有限幂集格：
       $$\mathcal{L}_f = \mathcal{P}(\text{Tok}_f) \times \prod_{d \in P_f} \mathcal{P}(\text{Tok}_f) \times \mathcal{P}(P_f) \times \prod_{d \in P_f} \mathcal{P}(P_f)$$
       其中 $\text{Tok}_f = \{\texttt{static}, \texttt{env}\} \cup \{\texttt{in:}p, \texttt{place:}p \mid p \in P_f\}$，$|\text{Tok}_f| \le 2p_f + 2$。单函数格高 $H_f \le (1 + p_f)(2p_f + 2) + (1 + p_f)p_f = (1 + p_f)(3p_f + 2)$；分量总格高 $H_C = \sum_{f \in C} H_f < \infty$；
     - **初值与单调转移**：迭代前将 $\forall f \in C$ 初始化为 $\bot_f = (\varnothing, \varnothing, \varnothing, \varnothing)$。每轮对分量内全部 $f \in C$ 静默干跑 `checkFn`（每轮结束后回滚 `diagnostics` / `unknownSites` / `dropFacts` / `gcViewReported` / `skip`），并以显式并集更新 $I_f^{(k+1)} = I_f^{(k)} \sqcup F_f(I^{(k)})$；
     - **必然终止**：$I^{(0)} \sqsubseteq I^{(1)} \sqsubseteq \cdots$ 是有限格 $\prod_{f \in C} \mathcal{L}_f$ 上的单调递增链，至多 $H_C + 1$ 轮必达 $I^{(k+1)} = I^{(k)}$（不动点）；
     - **兜底上限与失败关闭**：设置防御性上界 `cap = Math.min(256, Math.max(32, H_C + 2))`；若因异常损坏 AST 触顶仍未收敛，按定理 `K1-T1` 清除该 SCC 的 `impls` 键使其回退保守安全的 `FlowContract`（绝不死循环、绝不漏报）；
     - 收敛后，按原声明顺序对分量内每个 $f \in C$ 执行一次正式 `checkFn` 产出诊断与 `dropFacts`。
4. **泛型函数与方法**：泛型体按 `R09 §4.1` 只推导一次，其 `implKey`（自由泛型函数 `U(file, name)` / 泛型方法 `${implId}#${name}`）与非泛型函数完全统一入图；
5. **`E37` 零全局状态核查**：所有邻接表、Tarjan 栈、`lowlink`、SCC 列表与临时结果均为 `runOwnership` 局部常量，**0 模块级可变变量**，`E37` 零新增登记。

### 必答 3：`D453` 签名表键格式全仓核查

全仓检索命令：`rg -n "\.sigs\b|callSig|memIntrinsic" compiler/src/verify/`，共命中 **5 个文件、14 处位点**，逐一核查如下：

| 文件与行号 | 现状读写 | 处置方案 |
| :--- | :--- | :--- |
| `borrow_cfg/build.ts:1399, 1593–1599` | 写 `tab.sigs`：自由函数按 `U(mod, item.name)` 写，trait 成员按 `${U(mod, trait)}.${m}` 写；外部模块另写 `modShort.fn` / `modPath.fn` 兼容无 `declRefs` 路径 | 保留 `U(mod, item.name)` 主键（`unameOfKey` 保证同名异源互异）；`BcModule` 增加只读 `headKey` 供无 `resolver` 单测限本模块查找 |
| `borrow_cfg/types.ts:835–853` (`memIntrinsicKind`) | **缺陷**：`c.kind === "ident"` 凭裸名 `swap/replace/take` 查 `model.sigs.get(c.name)`，冲突时因唯一名非裸名返回 `undefined` 而劫持本地函数 | 改：除 `stdMemIntrinsicOf` 外，`ident` 仅当 `c.src.declKey === "std::std.mem:{swap,replace,take}"` 命中；`opaque` 仅当 `c.path[0] === unameOfKey("std::std.mem:*")`（或无 `src` 合成节点）命中 |
| `borrow_cfg/types.ts:969` (`dynMethodSig`) | 读 `model.sigs.get(`${trait.name}.${method}`)` | 不改（`trait.name` 已是 `unameOfKey` 唯一名） |
| `borrow_cfg/types.ts:977, 1033, 1314` (`boundMethodSig` / `callSig` / `resolveBoundMethodSig`) | 读 `model.sigs.get(`${b}.${member}`)` | 不改（`b` 为 `expandTypeParamConstraints` 产出的 trait 唯一键） |
| `borrow_cfg/types.ts:993` (`callSig` `ident`) | **缺陷**：直接读 `model.sigs.get(c.name)` | 改调统一 `resolveIdentSig(model, c, env)` |
| `borrow_cfg/types.ts:1046, 1383` (`opaque` `joined`) | 读 `model.sigs.get(joined)` | 不改（`opaquePath` 已将已解析模块函数压成 `[unameOfKey(declKey)]`） |
| `borrow_cfg/types.ts:1065, 1397` (`opaque` `userLast`) | **缺陷**：`model.sigs.get(last)` 裸末段回退 | **彻底删除** |
| `borrow_cfg/types.ts:1245` (`fnTypeOfExpr` `ident`) | **缺陷**：直接读 `model.sigs.get(e.name)` | 改调统一 `resolveIdentSig(model, e, env)` |
| `borrow_cfg/types.ts:1402` (`builtinSig` `ident`) | **缺陷**：先读 `model.sigs.get(c.name)` 再查 `env.bindingType` | 改调统一 `resolveIdentSig(model, c, env)` |
| `ownership/call.ts:365, 385` (`callSig` / `pipeMut`) | 经 `builtinSig` 取签名 | 自动受惠，无裸名回退 |
| `ownership/call.ts:511` (`checkCallModes`) | **缺陷**：`?? (call.callee.kind === "ident" ? ctx.in.model.sigs.get(call.callee.name) : undefined)` | **彻底删除裸名回退** |
| `ownership/origin.ts:1038–1042` (`calleeKey` `ident`) | **缺陷**：返回裸 `c.name`（跨模块同名时与 `pushFn` 的 `U(file, name)` 失配） | 改用 `identSigKey`（优先 `unameOfKey(c.src.declKey)`，局部绑定返回 `null`） |
| `ownership/origin.ts:1064, 1071–1072` (`calleeKey` `opaque`) | `:1064` 查 `joined` 正常；`:1071–1072` 裸 `last` 回退为**缺陷** | 保留 `:1064`，**彻底删除 `:1071–1072` 裸 `last` 回退** |

与内置方法（`lookupBuiltinMethod`、`BUILTIN_METHODS`、`BUILTIN_FUNCS`）、关联函数（`assocFnCandidate`）、`impl` 方法（`selectMethodSig`）全部正交兼容。

### 必答 4：`D463` `jrt` 函数值发射路径扫描

全仓检索命令：`rg -n "this\.fns\b|this\.contracts\.|未定义的名字" compiler/src/backend/js/gen.ts`：

- **根因精确定位**：
  - `gen.ts:958` 登记自由函数时已按唯一名 `un = unameOfKey(declKeyOfDecl(mk, it.name))` 写入 `this.fns.set(un, ...)`，并按同一 `un` 写 `this.contracts.set(un, it)`（`:957`）。当入口模块函数（如 `heapsort_range`、`cmp_desc`）与任何已加载 `std` 模块（含 `vis = "pkg"` 私有实现或 `.jni` 测试块助手）或普通用户包跨模块函数同名时，`installNameTable` 将双方均去歧义为 `name~<mod>`，裸名 `name` **不再存在**于 `this.fns`；
  - `gen.ts:4607`（`gpPlain` `case "IdentExpr"`）：`const f = this.fns.get(e.name);` 未使用 `e.declKey`，直接查裸名得 `undefined`，在 `:4618` 抛 `Unsupported("未定义的名字 ...")`（而紧邻上方 `:4605` 的 `this.consts` 已正确使用 `e.declKey !== undefined ? unameOfKey(e.declKey) : e.name`）；
  - 同源隐患 3 处：`:4610`（`IdentExpr` 泛型函数值）、`:5558`（`staticPath` 限定泛型函数值 `mod.fn`）、`:6031`（`emitGenericFnCall`）均按裸名 `f.decl.name` 查 `this.contracts`；`:6372` 与 `:6586` 在 `c.declKey !== undefined` 时保留了 `?? this.fns.get(c.name)` 裸名回退。
- **修复后影响核查**：
  - **局部闭包 / 函数值形参**：`:4603` `this.lookup(e.name)` 始终优先于 `this.fns`，不受影响；
  - **高阶函数 / 泛型函数作值**：按 `fnKey = e.declKey !== undefined ? unameOfKey(e.declKey) : e.name` 精确命中 `this.fns.get(fnKey)`，再按 `f.key` 精确命中 `this.contracts.get(f.key)` 生成泛型前导包装；
  - **`std` 私有函数 / `.jni` 测试助手 / 普通用户包跨模块私有函数**：`resolver` 仅将当前模块可见声明的 `declKey` 写入 `IdentExpr`，外部私有函数与 `.jni` 测试助手拥有不同 `modKey` → 不同 `un`，绝不泄漏或遮蔽调用方；即使调用方定义了同名自由函数，也各自精准映射到独立 JS 函数标识符 `F_<ident(un)>`。

### 必答 5：`D464` Trait 契约合并、参数名重绑定与双后端织入设计

1. **Trait 声明契约保真（`.jni` + `.jn` 配对）**：
   - `sema/type_subst.ts:mergeTraitDeclContracts(prev, next)` 合并配对两侧同名 `TraitDecl`，保证 `.jni` 中声明的 Trait 方法 `requires` / `ensures` 不会被 `.jn` 重述覆写丢失；`c99/context.ts` 与 `lower/mono.ts` 均先载入 `blueprintFiles` 的 `TraitDecl` 再合并 `allFiles`；`js/gen.ts` 登记 `this.traits` 时同样走 `mergeTraitDeclContracts`。
2. **参数名映射与泛型 / `Self` 代换（`sema/type_subst.ts:rebindTraitContractExpr`）**：
   - **值形参位置映射**：对 `traitMember.params` 与 `implFn.params` 按下标对齐（跳过 `isSelf`，`self` 恒为 `SelfExpr`），构建 `paramRename: Map<string, string>`（如 `i → idx`）。递归改写 `Expr` 时维护活跃重命名表 `activeRename`：
     - 进入 `ClosureExpr`（减去闭包形参名）、`Block` 内 `ValStmt`/`VarStmt`（在后续语句减去绑定名）、`ForStmt`（减去迭代变量名）、`MatchArm` / `IfExpr` `is` 条件 / `GuardStmt`（减去模式绑定名）、`CatchExpr`（减去 `errName`）时自动剔除被遮蔽形参名，确保词法遮蔽语义绝对正确；
     - 遇 `IdentExpr`：仅当 `e.declKey === undefined && activeRename.has(e.name)` 时改写 `name`（保留所有带 `declKey` 的模块级常量/函数与未遮蔽的外部符号，跨模块 Trait 契约引用 Trait 所在模块助手或常量不受影响）；
     - 遇 `FieldExpr` / `OptChainExpr` 仅改写 `target` 不改 `name`；`ConstructExpr` 仅改写字段值与类型不改字段名；`CallExpr` 仅改写 `callee`、`args[].value` 与类型不改命名实参标签；`OldExpr` 改写 `inner` 并保留 `OldExpr` 壳；`ResultExpr` / `SelfExpr` 保持节点种类不变。
   - **类型形参与 `Self` 代换**：
     - 收集 Trait 级代换：`traitDecl.typeParams` → `implDecl.target.segArgs[last]`（支持具体实参 `Boxed<i64>` 与 `impl` 泛型转发 `impl<U> Boxed<U>`）；
     - 收集方法级形参改名：`traitMember.typeParams[k]` → `implFn.typeParams[k]`（支持 `fn map<B>` 与 `impl fn map<R>` 不同名）；
     - 复用既有 `substSelfType`（`Self` / `Self.Assoc` → `implSelf`）与 `substTypeParamsStatic`（`substConstArgs: true`），作用在全部携带 `TypeExpr` 的节点字段（`TypeQueryExpr.targetType`、`CastExpr.targetType`、`ConstructExpr.type`、`NewExpr.type`、`ArrayLitExpr.elemType`、`ClosureExpr` 签名、`ValStmt`/`VarStmt` 注解、`Pattern` 类型）以及 `e.ty` 和 `e.inst`（`recvTy`、`implArgs`、`methodArgs`、`dictArgs`、`fnValue`、`ctor`）。
3. **合并口径（`sema/type_subst.ts:resolveEffectiveFnContracts`）**：
   - `implContracts = [...(bpDecl && bpDecl !== fnDecl ? bpDecl.contracts : []), ...fnDecl.contracts]`；
   - `requires`：`implContracts.some(c => c.kind === "RequiresClause")` 为假时继承全部重绑定 Trait `RequiresClause`（含 `elseExpr`）；为真时仅用 `implContracts` 自有 `requires`（遵循 `R03 §1.4` 前置逆变 / `E0507`）；
   - `ensures`：无论 `impl` 是否自带 `ensures`，始终将重绑定 Trait `EnsuresClause` 与 `implContracts` 的 `EnsuresClause` 合取；
   - 默认方法体（`traitMember === fnDecl`）跳过重复合并。
4. **双后端与 `mono.ts` / `dyn` 统一织入**：
   - **`jrt`（`backend/js/gen.ts:2180`）**：`emitFn` 调用 `resolveEffectiveFnContracts` 取代手工拼接，`requires` 进入入口检查、`ensures` 进入 `this.fn.ensures` → `collectOlds` + `ret`（含 `fallOffEnd`）；因直接点调用、泛型 `<T: Trait>` 字典调用与 `dyn Trait` 虚表调用全部进入该具体 `impl` 方法函数体 `M_*`，三类路径自动一致生效；
   - **`lower/mono.ts:2207–2227`**：`expandWorklist` 改调 `resolveEffectiveFnContracts` 扫描全部有效契约表达式，确保 Trait 契约内引用到的助手函数、方法调用（含 `self.len()` / 另一 Trait 方法）与 `old(...)` 克隆类型全部进入单态化工作队列；
   - **`C99`（`backend/c99/emit_stmt.ts`）**：`emitAllMonoFnDefs` 入口一次调用 `collectFnContracts`（底层调 `resolveEffectiveFnContracts`）并存入 `fnState.contracts`，入口 `requires`、`oldSnapshots` 采集与每个 `return` / `void` 落尾的 `emitEnsuresChecks` 复用同一 `fnState.contracts` 数组（保证 `OldExpr` 节点身份一致）。因直接点调用、泛型 `<T: Trait>` 单态化调用与 `dyn Trait` 虚表 thunk（`emit_decl.ts:2010` `__jn_vtthunk_*` 转发 `targetMono.mangledName`）全部调用该单态函数体，三类路径自动一致生效。

### 必答 6：防撞核查

本单所有拟修改文件严格限定于：
- `compiler/src/module/package.ts`
- `compiler/src/sema/type_subst.ts`
- `compiler/src/verify/borrow_cfg/{ir,build,types}.ts`
- `compiler/src/verify/ownership/{call,origin,flow}.ts`
- `compiler/src/verify/decl_check/decl_rules.ts`（6 行连带小修）
- `compiler/src/backend/js/gen.ts`
- `compiler/src/backend/lower/mono.ts`
- `compiler/src/backend/c99/{context,emit_stmt}.ts`
- `compiler/tests/**`（新增回归测试与语料）
- `docs/orchestrator/batches/B-20261211-std-bugfix-2/fuzz_seeds.json`、`docs/ledger/{compiler,ai_friction}.md`、`docs/plan/todo.md`、`docs/log/tasks/...`、`docs/handoff/...`

**零触碰**：`library/builtin/*.jni`、`formal/`、`compiler/src/syntax/spin_meta/`、`docs/design/specs/reference/{01,03,14}_*.md`、`library/std/**`、`docs/tests/fuzz_seeds.json`。

---

## 4. 流水线逐阶段下游核对与 AST 触点矩阵（SOP §4.2）

### 4.1 流水线逐阶段核对

| 阶段 | 核对结论 |
| :--- | :--- |
| 1. 前端解析与门禁（`frontend/`） | 不改文法、不改词法、不改 AST 结构，零影响 |
| 2. 包装载与名字解析（`module/package.ts`、`resolve/`） | `D458` 在唯一入口 `package.ts` 修复 `visMap` 短键、`effectiveMemberVis` 与 `checkModuleGraph`；`resolve/module_paths.ts` 的 `canSeeInModule` 已按 `pkg_id` 严格判定，二者口径完全统一，无平行表 |
| 3. 中立纯语义层（`sema/type_subst.ts`） | 承接 `D443`/`D418` 单一入口，新增 3 个纯函数（零 `verify/` 依赖，满足 `E43`） |
| 4. 静态验证层（`verify/decl_check/`、`verify/borrow_cfg/`、`verify/ownership/`） | `D453` 统一按 `declKey`/`unameOfKey` 查 `model.sigs`，清除全部 4 处裸名回退；`D460` 在 `flow.ts` 实现 SCC 拓扑序不动点（零全局状态、`E37` 洁净）；`decl_rules.ts` `E0507`/`E0508` 复用 `rebindTraitContractExpr` |
| 5. 共用降级层（`backend/lower/mono.ts`） | `expandWorklist` 复用 `resolveEffectiveFnContracts`，`traits` 经 `mergeTraitDeclContracts` 保留 `.jni` 契约 |
| 6. 双后端（`backend/js/gen.ts`、`backend/c99/`） | `D463` 在 `gen.ts` 消除 `IdentExpr` 函数值裸名查找；`D464` 双端均调用 `sema/type_subst.ts:resolveEffectiveFnContracts`，无平行实现 |

### 4.2 触点全仓 grep 矩阵（所有命中文件均逐一标明“改 / 不改，因为…”）

#### 检索 A：`BcModule` 构造与消费者（`rg -n ":\s*BcModule\b|buildBorrowCfg\(" compiler/`）

| 命中文件 | 处置 | 理由 |
| :--- | :--- | :--- |
| `compiler/src/verify/borrow_cfg/ir.ts` | **改** | 为 `BcModule` 新增可选只读字段 `headKey?: string` |
| `compiler/src/verify/borrow_cfg/build.ts` | **改** | 唯一 `BcModule` 构造点，填入 `headKey` |
| `compiler/src/verify/borrow_cfg/types.ts` | **改** | 消费 `model.headKey` 与 `c.src.declKey`，重构 `resolveIdentSig`/`memIntrinsicKind`，删除 `userLast` 回退 |
| `compiler/src/verify/ownership/context.ts` | 不改 | 仅透传 `model: BcModule`，不直接读 `model.sigs` |
| `compiler/src/verify/ownership_checker.ts` | 不改 | 薄编排入口，仅透传 `model` |
| `compiler/src/verify/arena/arena_ownership.ts` | 不改 | 仅读 `model.structs`/`model.enums` 布局，不碰 `sigs` |
| `compiler/src/verify/flow_summary.ts` | 不改 | 仅基于 `FnSig` 计算 `FlowContract` 边与序列化摘要，不查 `model.sigs` |
| `compiler/src/sema/check.ts` | 不改 | 正常调用 `buildBorrowCfg`（自动获得 `headKey`） |
| `compiler/tests/{runtime/jrt_tests,sema/type_tests,sema/flow_summary_tests,sema/m2_gate,lower/c99_abi_lower_tests}.ts` | 不改（仅向相应测试新增用例） | 全部经 `buildBorrowCfg` 构造，自动获得 `headKey` |

#### 检索 B：`.contracts` 全部消费者（`rg -n "\.contracts\b" compiler/src/`）

| 命中文件 | 处置 | 理由 |
| :--- | :--- | :--- |
| `compiler/src/backend/lower/mono.ts` | **改** | 改调 `resolveEffectiveFnContracts` 扫描有效（含继承 Trait）契约 |
| `compiler/src/backend/js/gen.ts` | **改** | `emitFn` 改调 `resolveEffectiveFnContracts`；三处 `this.contracts.get` 改按 `f.key` |
| `compiler/src/backend/c99/emit_stmt.ts` | **改** | `collectFnContracts` 委托 `resolveEffectiveFnContracts` 并在 `ActiveFnState.contracts` 缓存 |
| `compiler/src/backend/c99/context.ts` | **改** | 收集 `blueprintFiles` 的 `TraitDecl` 并用 `mergeTraitDeclContracts` 合并进 `this.traits` |
| `compiler/src/verify/decl_check/decl_rules.ts` | **改** | `checkTraitImpl`（`:368–402`）复用 `rebindTraitContractExpr` 对齐形参改名后的 `E0507`/`E0508` 比较 |
| `compiler/src/sema/builtin_sync.ts` | 不改 | 仅处理内建蓝图真值生成，不涉及用户 Trait `impl` 织入 |
| `compiler/src/frontend/ast_printer.ts` | 不改 | 仅做 Surface AST 原样打印 |
| `compiler/src/resolve/resolver.ts` | 不改 | 已在各自声明处解析契约并写入 `declKey`（Trait 契约在 `TraitDecl` 处解析） |
| `compiler/src/verify/syntax_checker.ts` | 不改 | 仅检查 `.jni` 顶层声明 `E0104` 语法形态 |
| `compiler/src/verify/decl_check/post_inst.ts` | 不改 | 仅做实例化后静态类型树检查，不涉及运行期契约织入 |

#### 检索 C：`model.sigs` / `callSig` 全部消费者（`rg -n "\.sigs\b|callSig" compiler/src/verify/`）

| 命中文件 | 处置 | 理由 |
| :--- | :--- | :--- |
| `compiler/src/verify/borrow_cfg/build.ts` | **改** | 保持唯一键建表并透传 `headKey` |
| `compiler/src/verify/borrow_cfg/types.ts` | **改** | 统一 `resolveIdentSig`、`memIntrinsicKind`，删除 `userLast` |
| `compiler/src/verify/ownership/call.ts` | **改** | 删除 `:511` 裸名回退 |
| `compiler/src/verify/ownership/origin.ts` | **改** | `calleeKey` 改用 `identSigKey`，删除 `:1071–1072` 裸 `last` 回退 |

---

## 5. 必做失败关闭防线清单（Fail-Closed Checklist）

按 AST 消费点与下游阶段系统清点，G4 提交态逐条回填 `文件:行号`：

| 编号 | 所属任务 | 防线内容与失败关闭行为 |
| :--- | :---: | :--- |
| **FC-1** | `D458` | `package.ts:parsePairedModule`：`visMap` 按 `[stemPath, modDeclPath, strippedModDeclPath, stem, relStemDotted, relDirDotted]` 查找，未配置子模块一律默认 `"pkg"`（绝不默认 `"pub"`）；仅根门面默认 `"pub"` |
| **FC-2** | `D458` | `package.ts:checkModuleGraph`（无清单单文件模式）：`e.stdTag !== null && e.target !== null` 必走同一跨包可见性判定；`e.stdTag === null` 本地导入继续报 `E0504` |
| **FC-3** | `D458` | `package.ts:checkModuleGraph`（有清单模式）：删除 `e.stdTag !== null` 跳过；同包判定严格要求 `src.pkgId !== "" && target.pkgId === src.pkgId`；跨包成员导入仅当 `v !== undefined && v !== "pub"` 报 `E0504`（`v === undefined` 交由 `resolver` 报 `E0347`，绝不假叠报 `E0504`） |
| **FC-4** | `D458` | `package.ts:effectiveMemberVis`：整模块 `pub import` 同步登记子模块末段为 `"pub"`，非 `pub` 导入或局部导入不提升可见性 |
| **FC-5** | `D460` | `ownership/flow.ts` 调用图采集：完整覆盖全部 `BcStmt` / `BcExpr` 消费点（含 `closure.body`、`branch` 臂、`loop`、`coalesce`、`index` 经 `indexOpCall`），且 trait 约束抽象调用经 `calleeKey` 返回 `"Self.m"` 不误连到具体 `impl` 或默认体 |
| **FC-6** | `D460` | `ownership/flow.ts` SCC 不动点迭代：含环 SCC 必从 $\bot$ 起步并显式取单调并集（`ret` / `dests` / `reborrowRet` / `reborrowDests` 四字段齐全）；干跑必须完整回滚 `diagnostics`、`unknownSites`、`dropFacts`、`gcViewReported`、`skip` 与 `armOrg`；触及防御上限仍未收敛时清除 SCC 的 `impls` 键回退保守 `FlowContract`（绝不死循环、绝不静默漏报） |
| **FC-7** | `D460` | `ownership/flow.ts` 诊断顺序稳定：按原始 `model.fns` 序汇总最终诊断与 `dropFacts`；零新增模块级可变状态（`E37` 必绿） |
| **FC-8** | `D453` | `borrow_cfg/types.ts:memIntrinsicKind`：带 `declKey` 的 `IdentExpr` 仅当 `declKey === "std::std.mem:{swap,replace,take}"` 才判为 `std.mem` 原语，任何本地或第三方同名 `swap`/`replace`/`take` 绝不被劫持 |
| **FC-9** | `D453` | `borrow_cfg/types.ts:resolveIdentSig` & `ownership/call.ts:511`：有 `declKey` 严格按 `unameOfKey(declKey)` 查 `model.sigs`；无 `declKey` 先判 `env.bindingType`（局部绑定绝不穿透到外部 `model.sigs`），再仅查本模块 `headKey`；彻底删除 `call.ts:511`、`types.ts:1065/1397`、`origin.ts:1071` 四处裸名/末段回退 |
| **FC-10** | `D453` | `ownership/origin.ts:calleeKey`：`ident` 分支与 `resolveIdentSig` 共享同一身份键策略，确保跨模块同名自由函数的 `FlowImpl` 查找与 `pushFn` 键 1:1 匹配 |
| **FC-11** | `D463` | `backend/js/gen.ts:gpPlain`（`:4607`）：`IdentExpr` 函数值按 `e.declKey !== undefined ? unameOfKey(e.declKey) : e.name` 查 `this.fns`，找不到仍抛 `Unsupported`（失败关闭，不静默回退裸名）；`FnInfo.key` 统一用于 `:4610`/`:5558`/`:6031` 的 `this.contracts` 查询；`:6372`/`:6586` 删除 `declKey` 非空时的裸名回退 |
| **FC-12** | `D464` | `sema/type_subst.ts:mergeTraitDeclContracts`：配对 `.jni`/`.jn` 同名 `TraitDecl` 合并绝不丢 `.jni` 契约与默认方法体；未知 `Expr` / `Stmt` / `Pattern` 种类在 `rebindTraitContractExpr` 中显式枚举全部 29 类 `Expr`（含 `NON_CHILD_KEYS` 中的 `ty` / `inst` 代换与 `declKey` 保留），不遗漏任何子树 |
| **FC-13** | `D464` | `sema/type_subst.ts:rebindTraitContractExpr` 词法遮蔽守卫：进入 `ClosureExpr`、`ValStmt`/`VarStmt`、`ForStmt`、`MatchArm`、`IfExpr(is)`、`GuardStmt(is)`、`CatchExpr` 必须从活跃重命名集合剔除内部绑定名，且带 `declKey` 的 `IdentExpr` 永不重命名 |
| **FC-14** | `D464` | `sema/type_subst.ts:resolveEffectiveFnContracts`：`impl` 有自有 `requires` 时绝不叠加更强 Trait `requires`；`impl` 无自有 `requires` 时必继承 Trait `requires`（含 `elseExpr`）；Trait `ensures` 始终与 `impl` `ensures` 合取；默认方法体（`traitMember === fnDecl`）不重复织入 |
| **FC-15** | `D464` | `backend/c99/emit_stmt.ts` `OldExpr` 身份不变式：`fnState.contracts` 在函数入口只计算一次并贯穿入口 `requires`、`oldSnapshots` 采集与全部退出点 `emitEnsuresChecks`，确保 Trait `ensures` 含 `old(...)` 时键 100% 命中，绝不因二次克隆失配 |
| **FC-16** | `D464` | `backend/lower/mono.ts` 与 `backend/c99/context.ts`：`blueprintFiles` 的 `TraitDecl` 必入 `traits`；`expandWorklist` 必扫描 `resolveEffectiveFnContracts` 产出的全部契约表达式，防止 Trait 契约内调用助手函数或克隆类型在 C99 链接期缺失符号 |

---

## 6. 探针维度、回归锁与验证计划（IMPLEMENTING 执行）

1. **新增常驻回归套件与语料**（全部置入 `compiler/tests/`，不引用 `docs/tests/`，所有正例内置 `jenny check` 零诊断前置校验）：
   - **`D458`**：无清单单文件 & 有清单外部包直接导入 `std.slice.{ops,search,sort}` 报 `E0504`（3 × 2 反例，独立单文件语料）；经 `import std.slice` 门面导入与 `std` 内部跨模块互见零诊断正例；`import std.io.{nope}` 保持仅报 `E0347` 不叠报 `E0504`；`import std.{io}` 保持零诊断；
   - **`D460` / `AF6`**：前向调用 + 局部 `mut` 视图实参（非泛型 & 泛型各一）、后向调用对照、直接递归、互递归不逃逸正例；以及前向调用真正发生视图逃逸（直接写入 `mut` 去向 / 互递归写入 `mut` 去向 / 返回局部视图）必报 `E0203`/`E0207` 反例；
   - **`D453`**：成对同构语料（无清单 `import std.mem` + 本模块 `fn take/swap/replace` vs 改名版；有清单跨模块 `import pk.util` + 同名自由函数，覆盖只读 / `mut` / `own` 三模态正反例，且验证 `own` 报错形参名显示真实名而非 `p0`；局部 `fn` 形参遮蔽导入模块同名函数不误报 `E0106`）；
   - **`D463`**：双后端（`jrt` + `C99`）正例：本地顶层函数作函数值与 `import std.slice` 私有函数（`heapsort_range`）、`.jni` 测试助手（`cmp_desc`）、普通用户包跨模块私有函数同名，及泛型函数作值同名，双端返回一致结果；
   - **`D464`**：双后端（`jrt` + `C99`）正反回归锁：同文件 `trait`+`impl`、`.jni`（`trait` + 无体 `impl` 桩）配对 `.jn` 实现、形参改名（`i` → `idx`）、泛型 Trait `<T>` 与方法级泛型 `<B>` → `<R>`、含 `old(...)` 与 `result` 与 `self` 方法调用、直接点调用 + 泛型约束 `<T: Pick>` + `dyn Pick` 动态分发、以及 `impl` 自带更弱 `requires` 时不叠加 Trait 更强 `requires` 但仍合取 Trait `ensures`；
   - **`h05_inv_pub`**：`.jni` 标 `pub` 无契约 + `.jn` 省略 `pub` 的方法在 `jrt` 与 `C99` 均织入 `struct invariant`（正常返回 `6`，越界报 `CONTRACT_VIOLATION`）。
2. **撤回变异计划**（导出副本执行，≥ 6 刀）：
   - 撤回 `package.ts` `std` 边 E0504 放开 → `D458` 回归必红；
   - 撤回 `flow.ts` SCC 排序（恢复声明序） → `D460` 回归必红；
   - 撤回 `borrow_cfg/types.ts` `identSigKey` / `memIntrinsicKind` → `D453` 回归必红；
   - 撤回 `backend/js/gen.ts:4607` `e.declKey` → `D463` 回归必红；
   - 撤回 `resolveEffectiveFnContracts` Trait 契约合并 → `D464` 双端回归必红；
   - 撤回 `backend/c99/context.ts:704` `|| m.vis === "pub"` → `h05_inv_pub` C99 回归必红。
3. **本批次 Fuzz 种子规划**：
   - 从 `docs/orchestrator/batches/B-20261211-std-bugfix-2/fuzz_seeds.json` 号段 `[998320000, 998321000)` 顺序取首号 **`998320000`**（已核对未在全局 `docs/tests/fuzz_seeds.json` 使用），在 `IMPLEMENTING` 阶段追加进本批次表（`phase: "IMPLEMENTING"`）并实跑 `node compiler/tools/fuzz.ts --n 3000 --seed 998320000 --show 0`。

---

## 7. 影响面预测（`impact-predict`）

```json impact-predict
{
  "expected_new_reject": [
    "docs/tests/2026-12-11_s0_slice_mod_acceptance_probes/neg/N11_pkg_submodule_ops.jni",
    "docs/tests/2026-12-11_s0_slice_mod_acceptance_probes/neg/N12_pkg_submodule_search.jni",
    "docs/tests/2026-12-11_s0_slice_mod_acceptance_probes/neg/N13_pkg_submodule_sort.jni",
    "docs/tests/2026-12-11_s0_slice_mod_acceptance_probes/pkg_e0504_ops/probe.jn",
    "docs/tests/2026-12-11_s0_slice_mod_acceptance_probes/pkg_e0504_search/probe.jn",
    "docs/tests/2026-12-11_s0_slice_mod_acceptance_probes/pkg_e0504_sort/probe.jn",
    "docs/tests/2026-12-11_s0_slice_ops_acceptance_probes/faults/F01_split_at_neg.jni",
    "docs/tests/2026-12-11_s0_slice_ops_acceptance_probes/faults/F02_split_at_over.jni",
    "docs/tests/2026-12-11_s0_slice_ops_acceptance_probes/faults/F03_rotate_left_neg.jni",
    "docs/tests/2026-12-11_s0_slice_ops_acceptance_probes/faults/F04_rotate_left_over.jni",
    "docs/tests/2026-12-11_s0_slice_ops_acceptance_probes/faults/F05_rotate_right_neg.jni",
    "docs/tests/2026-12-11_s0_slice_ops_acceptance_probes/faults/F06_rotate_right_over.jni",
    "docs/tests/2026-12-11_s0_slice_ops_acceptance_probes/faults/F07_chunks_zero.jni",
    "docs/tests/2026-12-11_s0_slice_ops_acceptance_probes/faults/F08_chunks_neg.jni",
    "docs/tests/2026-12-11_s0_slice_ops_acceptance_probes/faults/F09_copy_short_src.jni",
    "docs/tests/2026-12-11_s0_slice_ops_acceptance_probes/faults/F10_copy_long_src.jni",
    "docs/tests/2026-12-11_s0_slice_ops_acceptance_probes/holdout_slice_ops.jni",
    "docs/tests/2026-12-11_s0_slice_ops_acceptance_probes/x_d458_std_pkg_vis/probe.jn",
    "docs/tests/2026-12-11_s0_slice_search_acceptance_probes/holdout_slice_search.jni",
    "docs/tests/2026-12-11_s0_slice_search_acceptance_probes/scale_slice_search.jni",
    "docs/tests/2026-12-11_s0_slice_sort_acceptance_probes/holdout_slice_sort_a.jni",
    "docs/tests/2026-12-11_s0_slice_sort_acceptance_probes/holdout_slice_sort_a2.jni",
    "docs/tests/2026-12-11_s0_slice_sort_acceptance_probes/holdout_slice_sort_a3.jni",
    "docs/tests/2026-12-11_s0_slice_sort_acceptance_probes/holdout_slice_sort_b.jni",
    "docs/tests/2026-12-11_s0_slice_sort_acceptance_probes/holdout_slice_sort_b2.jni",
    "docs/tests/2026-12-11_s0_slice_sort_acceptance_probes/holdout_slice_sort_b3.jni",
    "docs/tests/2026-12-11_s0_slice_sort_acceptance_probes/holdout_slice_sort_c.jni",
    "docs/tests/2026-12-11_s0_slice_sort_acceptance_probes/holdout_slice_sort_d.jni",
    "docs/tests/2026-12-11_s0_slice_sort_acceptance_probes/scale_slice_sort.jni",
    "docs/tests/2026-12-11_s0_slice_sort_acceptance_probes/scale_slice_sort_zero_alloc.jni"
  ],
  "expected_new_accept": [
    "docs/tests/2026-12-10_std_bugfix_1_slice_str_contract_cli_probes/h08_d453_sig_bare_name/pkg/mod.jn",
    "docs/tests/2026-12-10_std_bugfix_1_slice_str_contract_cli_probes/h08_d453_sig_bare_name/solo.jn",
    "docs/tests/2026-12-11_s0_slice_sort_acceptance_probes/x_d460_forward_ref_e0203/probe.jn"
  ],
  "expected_other_change": []
}
```

---

## 待用户裁定项

无

---

## 请验收线确认项

1. **`D464` 空块盖章（`impl Trait for Type {}`）边界确认**：依据交接单 §2 任务 5（覆盖同文件 `trait`+`impl`、`.jni` 无体 `impl` 桩配对 `.jn`、直接点调用 / `<T: Trait>` / `dyn Trait`）以及现状 `backend/lower/mono.ts:1326` 尚未在虚表槽查找中支持空块 `impl` 映射固有方法，本单将 `D464` 聚焦于 `impl Trait for Type { fn ... }` 与 Trait 默认方法体的双后端契约织入，不顺手改造 `buildVTable` 空块固有方法解析。请核对线确认此边界符合本单范围。
2. **`D464` 顺手连带小修 `decl_rules.ts` `E0507`/`E0508` 形参改名比较**：依据 `R03 §1.4` 与 SOP §4.3 四项门槛，当 `impl` 方法将形参改名（如 `i` → `idx`）并写更弱 `requires idx >= -5` 时，现行 `decl_rules.ts:368–402` 因直接按字面名比较 `lhs` 会误报 `E0507`；拟在 `checkTraitImpl` 复用 `sema/type_subst.ts:rebindTraitContractExpr` 做约 6 行连带小修。请核对线确认纳入本单。
3. **实施阶段回归门禁档位口径确认**：本单触及 `module/package.ts`、`verify/ownership/`、`backend/js/gen.ts`、`backend/c99/`，均不在 `tools/orchestrator/gates.ts` 的 `E16X_FULL_TRIGGERS` 清单内。按 `implementation_sop.md §5` 实施阶段 G4 经 `node tools/orchestrator.ts verify`（标准 `regress` + `--catalog` + `preflight`）即可，而交接单 §4 第 1 条要求 `regress.ts --full` 与 `spec_corpus --cross-check`。请核对线明确 `IMPLEMENTING` 阶段应以 SOP §5（`orchestrator.ts verify`，`--full` 归验收线）为准，还是要求实施方额外执行 `spec_corpus --cross-check`。

---

## 需留意事项（告知）

- **`D458` 关联修复 `visMap` 短键与成员可见性边界**：扫描 `compiler/src/module/package.ts` 发现 `library/std/Tapestry.toml` 使用短键 `slice = { vis = "pub" }`，而现行 `parsePairedModule:834–839` 未剥离 `std.` 前缀或目录 `mod` 尾段，此前因 `e.stdTag !== null` 整体跳过 `E0504` 而被掩盖；若只删 `e.stdTag !== null` 会导致 `import std.slice` 被误拒。同时 `effectiveMemberVis` 缺整模块 `pub import` 子模块名登记（影响 `import std.{io}`）且 `:1855` `v !== "pub"` 会对不存在成员（如 `import std.io.{nope}`）叠报假 `E0504`。上述三处同属 `D458` 根因闭环，已一并纳入设计卡。
- **`D458` 对历史 `std.slice` 验收探针的预期影响**：`docs/tests/2026-12-11_s0_slice_{ops,search,sort}_acceptance_probes/` 中 23 个在 `std.slice` 门面落地前编写的历史留出/故障/规模探针直接 `import std.slice.{ops,search,sort}`，连同 7 个专测 `D458` 的反例探针，共 30 个文件将在 `impact_scan` 中表现为 `expected_new_reject`（已全部精确列于 `impact-predict`）；`compiler/tests/`、`library/std/`、`benchmarks/seed_10/` 与 `docs/design/specs/` 零受影响。
- **`D464` 连带小修 `decl_rules.ts:368–402`**：复用同一中立层 `rebindTraitContractExpr` 解决形参改名触发 `E0507` 假报错，满足 SOP §4.3 四项门槛。
- **`D464` 顺带开启 `library/std/slice/mod.jni` 扩展 Trait 契约运行期检查**：修复后 `std.slice` 的 `SliceExt`/`MutSliceExt` 等扩展 Trait `requires`/`ensures`（含 `split_at` 的 `result.p0.len()`、`rotate_left` 的 `0 <= mid && mid <= self.len()` 等）将首次在 `jrt` 与 `C99` 运行期真实执行，违例将在 `mod.jni` 处触发 `CONTRACT_VIOLATION` 而非延后至内部子模块。
- **新登记台账 [`D465`](../../ledger/compiler.md#d465)**：按第 0 步核对补充 #1 经 `node tools/ledger_seq.ts alloc D 1` 原子领号并登记进 `docs/ledger/compiler.md`——空块盖章 `impl Trait for Type {}` 的 Trait 契约织入口径待裁定（直接调用固有方法是否触发 Trait 契约），同时记录 C99 `backend/lower/mono.ts:1326` 虚表构建在空块 `impl` 下未查固有方法的既有缺口；本单不处理空块盖章。
- **`D464` 实施中两项同源 C99 根治**：① `library/std/slice/mod.jni` 扩展 Trait 契约中 `self.len()` 在抽象 `TraitDecl` 阶段被 `decl_check` 记为 `ext: "package"`，在 `sema/type_subst.ts:rebindTraitContractExpr` 中对经 `Self`/类型形参代换后的抽象接收者精准剥离过期 `ext: "package"` 与 `<ext_opaque>`，保留真实 `import_c`/外部包节点的 FC-5 守卫；② 跨模块 Trait 契约调用 Trait 定义模块私有助手函数（如 `xm.iface` 私有 `is_valid_input` 织入 `xm` 的 `impl`）时，在 `backend/lower/mono.ts` 记录 `crossModCalledFnKeys` 并于 `backend/c99/context.ts:isExternalFn` 放行跨 TU 外部链接，模块内纯私有助手仍保持 `static` 防火墙隔离。
- **`delegate` 合成方法契约口径保持现状**：按第 0 步核对补充，本单不对 `delegate` 合成的 `impl` 方法新增或改写契约织入口径（C99 侧 `delegate` 仍按 `v0.3` 门禁 `C99_UNSUPPORTED_DECL` 拦截，见 `backend/c99/context.ts:764`）。
- **`run.ts` 切片驱动观察项（非本单范围）**：`E23` 实测暴露 `compiler/src/backend/js/run.ts:983` `sampleValue` 为 `TypeSlice` 构造合成 `rt.vec("?", DS)` 时未附带元素 `dicts`，导致 `ref_exec` 驱动带 `[]i64` 形参且调用扩展 Trait 方法（如 `s.contains(1)`）的函数时报伪 `illtyped`；本单已将新增 `E0504-P4`/`P5` 改为零参自建 `Vec<i64>.as_slice().contains(1)`，不越界改动 `run.ts`。

---

## 8. 实施记录（IMPLEMENTING，提交态实测）

### 8.1 改动摘要与根本解法认定（零临时补丁）

全部 5 项任务、1 项连带小修与 1 项回归锁均为**根本解决**，零 `// TEMP(...)` 临时补丁、零新增模块级可变状态（`E37` 洁净）：

| 编号 / 项 | 性质 | 触及代码文件 | 根治说明 |
| :--- | :---: | :--- | :--- |
| **`D458`** | **根本解决** | `compiler/src/module/package.ts` | `parsePairedModule` 补齐 `strippedModDecl` 与仅限 `mod`/`pkg` 门面的 `relDirDotted` 短键查找；`effectiveMemberVis` 为整模块 `pub import` 登记子模块末段为 `"pub"`；提炼 `checkImportEdgeVisibility` 统一驱动无清单 `std` 边与有清单全量边（删除 `e.stdTag !== null` 跳过），成员判定收窄为 `v !== undefined && v !== "pub"` |
| **`D460` / `AF6`** | **根本解决** | `compiler/src/verify/ownership/flow.ts`、`origin.ts`、`ownership_checker.ts` | 新增 `buildIntraModuleCallGraph` + `tarjanSccs` 逆拓扑序；含环 SCC 从 $\bot$ 按 `ret`/`dests`/`reborrowRet`/`reborrowDests` 四字段做单调最小不动点迭代（支持可注入 `maxSccIters` 上限回退 `FlowContract`）；`dryCheckFnForFlowImpl` 完整回滚副作用；按原始 `model.fns` 序归集最终诊断与 `dropFacts`；细化 `E0203` 签名契约回退 `fixRecipe` |
| **`D453`** | **根本解决** | `compiler/src/verify/borrow_cfg/{ir,build,types}.ts`、`verify/ownership/{call,origin}.ts` | `BcModule` 新增 `headKey`；`memIntrinsicKind` 对带 `declKey` 节点严格按 `STD_MEM_{SWAP,REPLACE,TAKE}_KEY` 精确匹配（无 `declKey` 内存单检路径保留 `mem.*`/`std.mem.*` 识别）；`resolveIdentSig` 与 `calleeKey` 共享 `declKey` 唯一键（局部绑定不穿透，无 `resolver` 单测仅查本模块 `headKey`）；彻底删除 `call.ts:511`、`types.ts`、`origin.ts` 四处裸名/末段回退 |
| **`D463`** | **根本解决** | `compiler/src/backend/js/gen.ts` | `FnInfo` 增持 `key`；`gpPlain` `IdentExpr` 按 `e.declKey !== undefined ? unameOfKey(e.declKey) : e.name` 查 `this.fns`（找不到仍抛 `Unsupported`）；三处 `this.contracts.get` 改按 `f.key`；删除 `declKey` 非空时的两处裸名回退 |
| **`D464`** | **根本解决** | `compiler/src/sema/type_subst.ts`、`backend/js/gen.ts`、`backend/lower/mono.ts`、`backend/c99/{context,emit_stmt}.ts` | 中立层新增 `mergeTraitDeclContracts`、`rebindTraitContractExpr`（穷尽 29 类 `Expr` + 词法遮蔽 + `Self`/泛型代换 + 剥离抽象 `Self` 过期 `ext: "package"`）与 `resolveEffectiveFnContracts`（`requires` 无自有则继承、有自有保留较弱前置；`ensures` 恒合取）；`js/gen.ts` 由 `emitMethodAndOp` 直接透传 `traitDecl`/`traitMember` 至 `emitFn`；`c99/emit_stmt.ts` 入口一次求得 `fnState.contracts` 贯穿 `requires`/`oldSnapshots`/`emitEnsuresChecks`；`mono.ts` 扫描有效契约并追踪 `crossModCalledFnKeys` 保障跨 TU 契约私有助手链接 |
| **`D464` 连带小修** | **根本解决** | `compiler/src/verify/decl_check/decl_rules.ts` | `checkTraitImpl` 中 `E0507`（`:376`）与 `E0508`（`:401`）双边比较均经 `rebindTraitContractExpr` 按位置重绑定形参名（满足 SOP §4.3 四项门槛） |
| **`h05_inv_pub` 回归锁** | **回归锁** | `compiler/tests/c99/std_bugfix_2_tests.ts`、`compiler/tests/lower/c99_abi_lower_tests.ts`、`docs/plan/todo.md` | 用例 9 锁定 `.jni` 标 `pub` 无契约 + `.jn` 省略 `pub` 方法在 `jrt` 与 `C99` 均织入 `struct invariant`，撤回 `backend/c99/context.ts:714` `|| m.vis === "pub"` 必红 |

### 8.2 失败关闭防线（FC-1～FC-16）与 `D460` 干跑回滚核对（提交态 `8ba890e6f` 行号）

| 编号 | 落地位置（`文件:行号`） | 核对结论 |
| :--- | :--- | :--- |
| **FC-1** | `compiler/src/module/package.ts:834–850` | `strippedModDecl` 仅剥 `${pkgName}.`；`relDirDotted` 严格限 `stem === "mod" \|\| stem === "pkg"`；未配置子模块默认 `"pkg"`（`E0504-N10`/`P6` 锁死） |
| **FC-2** | `compiler/src/module/package.ts:1770–1788` | 无清单模式 `e.stdTag !== null && e.target !== null` 必进 `checkImportEdgeVisibility`；非 `std` 本地导入继续报 `E0504` |
| **FC-3** | `compiler/src/module/package.ts:1698–1760, 1884` | 删除 `e.stdTag !== null` 跳过；同包严格要求 `src.pkgId !== "" && target.pkgId === src.pkgId`；跨包成员仅 `v !== undefined && v !== "pub"` 报 `E0504`（`T64` 锁死 `std.slice.{ops,search,sort}` / `std.{io}` / `std.io.{nope}`） |
| **FC-4** | `compiler/src/module/package.ts:1430–1458` | 整模块 `pub import` 同步登记子模块末段为 `"pub"`，非 `pub` 导入不提升可见性 |
| **FC-5** | `compiler/src/verify/ownership/flow.ts:127–270` | 覆盖全部 `BcStmt`/`BcExpr`（含 `closure.body`/`branch`/`loop`/`coalesce`/`index` 经 `indexOpCall`）；trait 约束抽象调用经 `calleeKey` 返回 `"Self.m"` 不误连具体 `impl` |
| **FC-6** | `compiler/src/verify/ownership/flow.ts:273–402, 412–437` | 含环 SCC 从 $\bot$ 对四字段取单调并集；干跑回滚完整覆盖 `diagnostics`/`unknownSites`/`dropFacts`/`gcViewReported`/`skip_audit`（`:316–332`），且 `checkFn` 入口重置 `inDrop`/`selfType`/`flow`/`stmtHookMarks`/`loops`/`armOrg`/`stmtHooks`/`fences`/`closureBoundary`/`callReserve`/`curImpl`/`dropLog`/`tmps`/`seqCounter`/`frameScopeSeqs`（`:412–437`）与 `stack`（`:476`）；触顶清除 `impls` 回退 `FlowContract`（`T66` 用 `maxSccIters: 0` 锁死） |
| **FC-7** | `compiler/src/verify/ownership/flow.ts:343–353, 405–408` | 按原始 `model.fns` 序归集 `perFnDiags` 与 `perFnDropFacts`；零模块级可变状态（`E37` 9/9 一致） |
| **FC-8** | `compiler/src/verify/borrow_cfg/types.ts:836–876` | 带 `declKey` 的 `IdentExpr`/`FieldExpr` 仅命中 `STD_MEM_{SWAP,REPLACE,TAKE}_KEY` 判原语；无 `declKey` 内存单检路径保留精确 `mem.*`/`std.mem.*` |
| **FC-9** | `compiler/src/verify/borrow_cfg/types.ts:879–903`、`ownership/call.ts:510–513` | 有 `declKey` 严格按 `unameOfKey(declKey)`；无 `declKey` 先判 `env.bindingType` 再仅查本模块 `headKey`（无 `headKey` 才退 `model.sigs.get(c.name)`）；`opaque` 路径查不到签名时 `callSig` 返回 `null`，`checkCallModes` 如实记入 `unknownSites` 并跳过模态误猜（维持原失败关闭口径） |
| **FC-10** | `compiler/src/verify/ownership/origin.ts:1041–1076` | `calleeKey` 与 `resolveIdentSig` 共享 `declKey` 唯一键（`T65` 跨模块 `FlowImpl` 注入与 `T67` 锁死） |
| **FC-11** | `compiler/src/backend/js/gen.ts:4633–4641, 5580, 6053, 6394, 6608` | `gpPlain` `IdentExpr` 按 `unameOfKey(e.declKey)` 查 `this.fns`（未命中抛 `Unsupported`）；`FnInfo.key` 统一查 `this.contracts`；移除 `declKey` 非空时裸名回退 |
| **FC-12** | `compiler/src/sema/type_subst.ts:1339–1418, 1444–1827` | `mergeTraitDeclContracts` 保留 `.jni` 契约与默认体；`rebindTraitContractExpr` 穷尽全部 29 类 `Expr`（含 `ty`/`coerce`/`inst` 代换与未知种类抛错） |
| **FC-13** | `compiler/src/sema/type_subst.ts:1419–1443, 1574–1774` | `subtractRename` 在 `ValStmt`/`VarStmt`/`GuardStmt`/`ForStmt`/`WhileStmt`/`BinaryExpr(&&)`/`CatchExpr`/`IfExpr`/`MatchExpr`/`ClosureExpr` 均剔除遮蔽名；带 `declKey` 的 `IdentExpr` 永不重命名 |
| **FC-14** | `compiler/src/sema/type_subst.ts:1910–1960` | `impl` 有自有 `requires` 不叠加 Trait `requires`；无自有 `requires` 继承 Trait `requires`（含 `elseExpr`）；`ensures` 恒合取；默认方法体 `traitMember === fnDecl` 不重复织入 |
| **FC-15** | `compiler/src/backend/c99/emit_stmt.ts:1579–1605, 1630, 1798–1803, 1903–1908`、`context.ts:462` | `fnState.contracts` 函数入口一次求得并贯穿 `requires`、`oldSnapshots` 与 `emitEnsuresChecks` |
| **FC-16** | `compiler/src/backend/c99/context.ts:706–712, 801–808, 1039–1040, 1181–1182`、`backend/lower/mono.ts:575–612, 2230–2255` | `blueprintFiles` `TraitDecl` 经 `mergeTraitDeclContracts` 预置进 `this.traits` 并传入 `mono.ts`；`expandWorklist` 扫描全部有效契约；`crossModCalledFnKeys` 保障跨 TU 契约私有助手外部链接 |

### 8.3 验证与实测记录

1. **G2 先红后绿**：
   - 先新增 18 条 `spec_corpus` 正反例、`flow_summary_tests.ts` `T64`–`T67` 与 `std_bugfix_2_tests.ts` 9 条双后端用例，在未改 `compiler/src/` 前实测：新增语料 12/12 预期红、`flow_summary_tests` 4/4 红、`std_bugfix_2_tests` 8/9 红（仅 `h05_inv_pub` 因基线已带 `|| m.vis === "pub"` 为绿）。
2. **G4 提交态主控自检（`node tools/orchestrator.ts verify`，提交 `8ba890e6f`）**：
   - **总结果**：`✅ verify 通过（提交 8ba890e6，耗时 920.4s，已由主控入账）`
   - **回归门禁 `regress`**：**50 / 50 通过**（含 `E16` 3307 条 `run 3285/3285`、`E19` `tsc` 0 错误、`E23` 0 内存 / 0 类型健全性缺陷、`E37` 9/9 一致、`E43` 49 文件 0 违规、`E49` `c99_abi_lower_tests` 18/18 含本单 T18 `std_bugfix_2_tests` 9/9、`E50` clang 76 runtime + 4 compile_only + GCC 常驻档全绿）
   - **`regress --catalog`**：**一致**
   - **`impact_scan`（第 6 项）**：**PASS**（0 预测外变化，与 `impact-predict` 30 `expected_new_reject` / 3 `expected_new_accept` 100% 吻合；另实测 `E0207-N55`、`E0207-N56`、`E0207-P19` 改走 `FlowImpl` 后预期码不变）
   - **`patch_census`（第 8 项，当前树 vs 基准树）**：`S=100(+2) F=42(+1) T=5 R=214 W=163(+2) K=32 G=13`（`R`/`T`/`K`/`G` 均净增 0）
   - **`formal/`（第 9 项）**：SKIP（未触及 `formal/`）
3. **专项实测（`library/std/slice/mod.jni` 双后端 `jenny_test`）**：
   - `jrt`：`node compiler/src/jenny.ts test library/std/slice/mod.jni` → `run：1 项，通过 1，未通过 0`
   - `C99`：`std_bugfix_2_tests.ts` 用例 8（`runC99BlueprintTests(..., { auditAlloc: true })`）→ 全通过、`auditLiveAllocs = 0`，且 `bad_rotate`（`m.rotate_left(6)`）双后端均在 `slice/mod.jni` 报 `CONTRACT_VIOLATION`
4. **本批次新种子 Fuzz（`docs/orchestrator/batches/B-20261211-std-bugfix-2/fuzz_seeds.json` 登记首号 `998320000`，`phase: "IMPLEMENTING"`）**：
   - `cd compiler && node tools/fuzz.ts --n 3000 --seed 998320000 --show 0`：变异体 2072（跳过 928）、参考执行 339080 步、不可达语句变多 0、接受 288（干净 198 / 未验证 90）、**健全性缺陷 0（内存）/ 0（类型）、审计缺陷 0**。
5. **隔离导出副本 7 刀撤回变异（`git archive HEAD` → `mktemp -d`，未污染工作区）**：
   - `M1_D458_std_vis_skip`（恢复 `e.stdTag !== null` 跳过）→ **KILLED**（`spec_corpus --only E0504`：`run 10/16`，`E0504-N4..N9` 失败）
   - `M2_D460_decl_order`（撤回 Tarjan SCC 逆拓扑序）→ **KILLED**（`spec_corpus --only E0203`：`run 93/94`，`E0203-P18` 失败）
   - `M3a_D453_mem_intrinsic_bare`（恢复 `memIntrinsicKind` 裸名劫持）→ **KILLED**（`spec_corpus --only E0106`：`run 135/137`，`E0106-P31`/`P32` 失败）
   - `M3b_D453_ident_sig_no_declKey`（撤回 `resolveIdentSig` `declKey` 查询）→ **KILLED**（`flow_summary_tests.ts`：`T67` 失败）
   - `M4_D463_jrt_fn_value_bare`（撤回 `gen.ts:4633` `e.declKey`）→ **KILLED**（`std_bugfix_2_tests.ts`：`7/9`，两条 D463 失败）
   - `M5_D464_trait_contract_bypass`（撤回 `resolveEffectiveFnContracts` Trait 契约合并）→ **KILLED**（`std_bugfix_2_tests.ts`：`3/9`，六条 D464 失败）
   - `M6_h05_inv_pub_remove_vis_pub`（撤回 `c99/context.ts:714` `|| m.vis === "pub"`）→ **KILLED**（`std_bugfix_2_tests.ts`：`8/9`，`h05_inv_pub` 失败）

### 8.4 提交与收尾

- `0c733c44`：第 0 步设计卡与 `impact-predict`
- `f957055c`：5 项根本修复 + `decl_rules.ts` 连带小修 + `h05_inv_pub` 回归锁与全部新增语料/测试
- `8ba890e6`：补齐无 `declKey` 内存单检 `std.mem.*` 路径（过 E9）并将 `E0504-P4/P5` 改为零参可执行正例（过 E23）
- 文档/台账/批次 fuzz 种子收口提交（纯文档与台账改动，供 `PREFLIGHT` 复用 `8ba890e6` 实测结果）
- **未做 / 交接**：`D465`（空块盖章 `impl Trait for Type {}` 契约口径与 C99 虚表查固有方法）已登记台账，待用户裁定后单独立项；`regress --full --fast`（含 `E16x`）按 SOP §5 与第 0 步核对补充 #3 留由独立验收线执行。

---

## 流程摩擦

- **SOP §5 与交接单 §4 第 1 条对实施阶段 `regress --full` / 敏感模块口径冲突**：`docs/rules/implementation_sop.md §5` 明确规定 `--full` 归验收线，实施方仅在触及 `tools/orchestrator/gates.ts` 的 `E16X_FULL_TRIGGERS`（10 个固定文件）或新增模块级可变状态时跑 `regress --full`，且“交接单不得把普通单的实施方门禁提升到 `--full`”；而本单交接单 §4 第 1 条把 `module/package.ts`、`verify/ownership/`、`backend/js/gen.ts`、`backend/c99/` 归为敏感模块并要求实施阶段执行 `regress.ts --full` 与 `spec_corpus --cross-check`。处理方式：已在 `## 请验收线确认项` 第 3 条提出口径确认，第 0 步先按计划交付设计卡不阻塞流程。
