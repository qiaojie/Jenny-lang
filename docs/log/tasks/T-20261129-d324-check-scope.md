# 任务日志：T-20261129-d324-check-scope（D324：`.jni` 入口检查配对 `.jn`、`run` 执行前检查全部装载文件）

- **任务 ID**：`T-20261129-d324-check-scope`（批次 `B-20261129-d324-check-scope`）
- **交接单**：[`docs/handoff/T-20261129-d324-check-scope.md`](../../handoff/T-20261129-d324-check-scope.md)
- **分支 / 基准**：`orch/T-20261129-d324-check-scope` / `HEAD` = `a01b794e`（`origin/develop` = `74676978`）
- **当前阶段**：实施与提交态自检完成（🔎 自检通过，待独立验收）
- **实现提交**：`1987d235`（`[agy-code] feat(compiler): D324 .jni 入口对称检查配对 .jn 与 run 装载闭包全量前置检查`）；第 0 步设计卡：`f514bf75`
- **关联台账**：关闭目标 [`D324`](../../ledger/compiler.md#d324)；参考 [`D271`](../../ledger/compiler.md#d271)、`D59`、`D212`、`D226`、`T4-M4`；本步新登记范围外 Minor：[`D325`](../../ledger/compiler.md#d325)、[`D326`](../../ledger/compiler.md#d326)、[`D327`](../../ledger/compiler.md#d327)
- **范围裁定**：用户 2026-11-29 已定范围 B——`check x.jni` 同步检查配对 `x.jn`；`run` 执行前检查装进 VM 的全部文件（入口、配对、导入闭包全部可达模块及其配对）；`check` 维持“单文件 + 配对”口径，不递归检查被导入模块的函数体。

---

## 1. 设计卡：改什么 / 不改什么

### 1.1 改什么

1. **`compiler/src/check_file.ts`（`frontendRun` 与 `frontendRunAll`）**：
   - **合并 `D271` 与 `D324` 为单一对称配对检查函数 `checkPairedSide`**：
     - 抽取 `recordSemaDiag(s, preferredSeg)` 统一处理 `seen` 去重（键 `${s.code}@${resolve(s.span.file)}:${s.span.startLine}:${s.span.startCol}`）、`needFix` 校验与落点归属（落点在入口文件 `resolve(file)` 时经 `findOwnerSegment` 转段内坐标归入 `current.segs`，否则读 `linesByFile` 归入 `paired`）；
     - 抽取 `checkPairedSide(side, sideAsts, fileStem)` 替代原 `D271` 分支（`:274–308`），在 `sibling !== null && fileClean(current) && sibling.fenceDiags.length === 0 && sibling.segs.every((s) => s.parseDiagnostics.length === 0)` 成立时双向复用：
       - 入口为 `.jn`：`side = jniSide`，`segBlueprints(jniSide.file, sideSegInputs, segAst, jniBlueprintFileAsts)` 保持原 `D271` 口径（`jenny_test` 仅看同文件 `jenny_decl`，绝不暴露 `.jn` 私有项）；
       - 入口为 `.jni`：`side = jnSide`，`segBlueprints(jnSide.file, sideSegInputs, segAst, jniBlueprintFileAsts)` 返回 `[...jniBlueprintFileAsts]`，与 `check x.jn` 传给 `checkModule` 的 `localBlueprints` 完全一致。
   - **同触点去重闭环（含 §4.3 连带修复项）**：
     - 将 `checkMissingImpls`（`:333–345`）、`checkMissingEnsures`（`:346–361`）与 `T4-M4` 配对门禁（`:388–397`）移入 `if (runSema)` 共享同一 `seen` 集合去重：
       - 防止 `.jni` 入口执行 `checkPairedSide(jnSide)` 后，与 `:346–361` 重复报 `E0104`、与 `T4-M4` 重复报延迟类型名 `E0109`（否则 `type_identity_tests.ts:181` 方向二 `Channel<i64>` 会双报 `E0109` 导致 `e109 == 3 !== 2`）；
       - **连带修复项（满足实施 SOP §4.3 全部 4 项门槛）**：`T4-M4` 共享 `seen` 同时消除基线既有 `.jn` 入口对配对 `.jni` 延迟类型名（如 `ThreadLocal`）的同位置重复双报 `E0109`（全仓唯一受影响 `.jn` 文件：`docs/design/archive/v0.2-acceptance-probes/2026-11-28_d301_tree_only_type_position_acceptance_probes/p01_xmod/src/m_tl_paired.jn`，错误 `4 → 3`，接受/拒绝结论不变，详见 §5 与确认项）。
   - **支持可选 `pkgAnchor?: string` 锚点包视图切换**（`frontendRun` / `frontendRunAll` 末尾可选参数，默认 `undefined` 不改变任何既有调用方）：
     - 当 `cmdRun` 批量检查导入闭包文件时传入 `pkgAnchor = entryFile`；每次 `frontendRun` 仍全新调用 `loadPackage(pkgAnchor)`（零 WeakMap/WeakSet 跨调用串扰，守住 `E37`），并在 `anchored.modules` 中匹配当前 `file` 对应的 `LoadedModule`，以浅视图 `{ ...anchored, entry: matched }` 传入 `checkModule`；
     - 根治了无 `Tapestry.toml` 仅含 `pkg.jni` 的依赖子目录（如 `exec_tests.ts:4334` `dir/a/pkg.jn`）作为闭包文件被检查时 `findPkgRoot` 向上逃逸到父包报假 `E0514` 的问题，同时保证全闭包共享根包的 `gc_policy` 与 `allow_effects` 包图视角。
   - **`frontendRunAll` 去重键归一化**（`:428–429`）：
     - 在原有解析行号后缀归一化基础上，增加 `E0109` 包装前缀归一化（去掉 `配对文件 \`...\` 用了尚未放开的特性：` 与 `导入的模块 \`...\` 用了尚未放开的特性：`），解决同一配对单元双侧同在 `files` 清单时 `loadFile` 与 `T4-M4`/`depGateDiags` 对同位置 `E0109` 文案前缀不同导致的去重失效。
2. **`compiler/src/jenny.ts`（`cmdRun`）**：
   - 新增唯一装载清单函数 `collectRunFiles(entryFile)`（替代原 `:261–272` 的内联拼装）：按 `resolve()` 物理路径去重，收集 `entryFile`、其配对文件 `siblingPath(entryFile)`、`reachableModules(pkg)` 每个模块的 `m.path` / `m.bpPath` / `m.implPath` / `siblingPath(m.path)`，同时返回 `pkg`；
   - `cmdRun` 先算一次 `{ files, pkg } = collectRunFiles(file)`；非 `--unchecked` 时直接调用 `frontendRunAll(files, true, false, gcCli.opts, file)`，汇总 `totalErrors`；任一文件有错即拒绝执行，文本模式对每个 `r.totalDiags > 0` 的结果调 `printDiagnostics(r.file, r, false)`，`--json` 输出完整 `files` 与全量 `checkCodes`（补齐原代码漏掉的 `current.fenceDiags` 对应 `parseErrorCode(r.file)`），`check` 仍保持 `"failed" | "passed" | "skipped"` 三值；`--unchecked` 仍完全跳过检查。
3. **受影响既有测试夹具更新（2 处，按交接单 §3 第 2 条）**：
   - `compiler/tests/sema/gc_policy_tests.ts`（`GC-P9` `:330–333`、`GC-P10` `:382–385`）：原测试因修复前 `.jni` 入口不检查配对 `.jn`，断言 `.jni` 入口仅报 `.jni` 落点（`wantJni`）；修复后双侧对称均报 `[.jn, .jni]`（`wantJn`），更新为 `wantJn`；
   - `compiler/tests/sema/pkg_identity_tests.ts`（`FC-8` `:535`）：夹具文件 `"a_b2.jn"` 声明 `module app.a.b` 与文件茎不符，原因 `run` 不检查依赖模块而隐藏了 `E0501`；改为 `"a/b.jn"`（保留 `app.a`、`app.a_b`、`app.a.b` 三模块 JS 标识符防撞意图）。
4. **新增 CLI 回归测试与撤回变异验证**（实施阶段落地）：
   - 在 `compiler/tests/runtime/exec_tests.ts`（或 `compiler/tests/diagnostics/run_tests.ts`）新增真实 CLI（`node src/jenny.ts check|run`）正反例套件：覆盖矩阵全部 9 格、`--json`（`check` / `checkErrors` / `checkCodes` / `files`）、`--unchecked`、`--gc-policy` 透传到依赖模块、无 `Tapestry.toml` 含 `pkg.jni` 子包依赖、以及 `T4-M4` 双侧 `E0109` 去重。

### 1.2 不改什么

- 不让 `jenny check x.jn` / `jenny check x.jni` 递归检查被导入模块的函数体（严格遵循用户已定范围 B）；
- 不修改任何语言规则、检查规则、诊断码、规范卷或生成物；不修改 `D271` 确立的测试区可见域（`jenny_test` 仅看 `jenny_decl`，不暴露 `.jn` 私有项）；
- 不修改 `compiler/src/module/package.ts`、`compiler/src/sema/check.ts`、`compiler/src/verify/`、`compiler/src/backend/`；
- 不修以下 3 项已另登台账的范围外基线既有 Minor：
  - [`D325`](../../ledger/compiler.md#d325)：`jenny check <目录>` 抛未捕获 `EISDIR` 崩溃（交接单明示不修，已领号登记）；
  - [`D326`](../../ledger/compiler.md#d326)：无 `Tapestry.toml` 仅含 `pkg.jni` 的依赖子目录独立运行 `jenny check` 时 `findPkgRoot` 逃逸报假 `E0514`（`run` 经 `pkgAnchor` 已隔离，独立直检留待 `package.ts` 另修）；
  - [`D327`](../../ledger/compiler.md#d327)：`decl_check` 对 `*<非引用标量>`（如 `1 +* 2`）触发 `TyCoverageError`（与 `D324` 根因独立）。

---

## 2. 触点清单与架构核对

### 2.1 核心改动触点（文件 : 符号 : 行号，基准 `a01b794e`）

| 文件 | 符号 | 行号 | 现状职责 | 改造方案 |
| :--- | :--- | :--- | :--- | :--- |
| `compiler/src/check_file.ts` | `frontendRun` | `:181–409` | `check` 与 `run` 共用唯一前端检查内核；`:274–308` 仅在 `file.endsWith(".jn")` 时检查配对 `.jni` | 抽 `recordSemaDiag` + `checkPairedSide` 合并 `.jn → .jni` 与 `.jni → .jn` 双方向；`:333–397` 统一共享 `seen` 去重；增加末尾可选 `pkgAnchor?: string` |
| `compiler/src/check_file.ts` | `frontendRunAll` | `:420–467` | 批量前端检查 + `D212` 去重 | 透传可选 `pkgAnchor?: string`；`keyOf`（`:428–429`）增加 `E0109` 配对/导入包装前缀归一化 |
| `compiler/src/jenny.ts` | `cmdRun` | `:230–318` | `:247` 仅调 `frontendRun(file)` 查入口，`:261–272` 另算装载清单 `files`（用原始字符串 `includes` 去重） | 抽取 `collectRunFiles(entryFile)`（`resolve()` 去重，覆盖 `m.path`/`m.bpPath`/`m.implPath`/`siblingPath`）；前置检查与 VM 装载共用同一 `files`，调 `frontendRunAll(files, true, false, gcCli.opts, file)` |
| `compiler/tests/sema/gc_policy_tests.ts` | `GC-P9`、`GC-P10` | `:330–333`、`:382–385` | 锁死 `.jni` 入口仅报 `.jni` 落点（未查 `.jn`） | 更新 `.jni` 入口期望与 `wantJn` 一致 |
| `compiler/tests/sema/pkg_identity_tests.ts` | `FC-8` | `:530–543` | 夹具 `"a_b2.jn"` 声明 `module app.a.b` 隐含 `E0501` | 改为 `"a/b.jn"` 使模块头与文件茎合法匹配 |

### 2.2 `frontendRunAll` 对“入口与配对同在 `files` 清单”的去重与重复检查评估

- **去重是否足够？**
  - **基线不足**：`frontendRunAll` `:428–429` 的 `keyOf` 包含完整 `message`。当 `p.jni` 和 `p.jn` 同时进入 `frontendRunAll` 且 `p.jn` 含 `featureGate` 产生的 `E0109`（如 `shared i64`）时，`frontendRun(p.jni)` 通过 `T4-M4` 报 `[E0109_...] 配对文件 \`p.jn\` 用了尚未放开的特性：...`，而 `frontendRun(p.jn)` 通过 `loadFile` 报 `[E0109_...] ...`——两者同位置同码但前缀不同，基线 `frontendRunAll` 会双报。依赖模块 `depGateDiags` 同理。
  - **修复后足够**：在 `keyOf` 中归一化上述两类 `E0109` 包装前缀后，原型实测 `jenny run p.jni --json`（`p.jn` 同时含 `Channel<i64>` 与 `shared i64`）输出 `checkErrors: 3`、`checkCodes: [E0109, E0345, E0109]`，**彻底零重复**；同时解析期同一行多条不同消息的 `E0105` 仍保留 `message` 区分不被误去重。
- **性能是否需要按同茎跳过一侧？**
  - 不建议跳过：保持 `frontendRunAll(files, ...)` 对 `collectRunFiles` 返回的每一个物理文件执行检查，实现“检查清单 ≡ 装载清单”的严格 Fail-Closed 不变式（即使一侧解析失败、另一侧解析干净的边界也不会遗漏任何诊断）；原型实测 `exec_tests.ts`（`E20`）耗时仅从 `21.2s` 增至 `21.3s`（+0.09s），几乎无额外开销。

### 2.3 流水线逐阶段与模块级状态核对（`compiler_architecture_guide.md` §1 & `state_reset.ts`）

- 前端解析（`fence_extractor` / `lexer` / `rd_parser` / `feature_gate`）：只读调用，无改动；
- Core 去糖与名字解析（`core/lower` / `resolve/resolver` / `resolve/stamp_package`）：只读调用，每次 `frontendRun` 仍由全新 `loadFile` + `loadPackage` 生成独立 AST 与 `LoadedPackage` 对象，弱引用表 `memo` / `typedCore` / `stamped` 无跨调用命中；
- 语义验证（`sema/check` / `verify/*`）：无改动，不新增任何平行状态表或按裸名索引表；
- 参考后端（`backend/js/*`）：无改动，`cmdRun` 仅在前置门禁通过后将同一 `files` 与 `pkg` 送入既有 `parseSource` / `load`；
- 模块级可变状态（`src/state_reset.ts`）：本单零新增模块级可变状态，原型实测 `E37` 15/15（复位 12、豁免 3）一致通过。

### 2.4 逐文件清理清单：以 `.jni` 为入口调用 `checkFile` / `frontendRun` / `jenny check` / `jenny run` 的测试与工具

- **检索目录**：`compiler/`、`tools/`
- **检索命令与正则**：
  1. `grep -rn -E "checkFile|frontendRun|checkFiles|jenny\.ts[\"']?\s*,?\s*[\"']?(check|run)" compiler/ tools/`
  2. `grep -rn "\.jni" compiler/tools/ compiler/tests/ --include="*.ts" | grep -v "spec_corpus/"`

| 文件 | 调用形式 | `.jni` 入口覆盖情况 | 原型实测影响 |
| :--- | :--- | :--- | :--- |
| `compiler/tests/sema/gc_policy_tests.ts` | `checkFile(modJni / mJni / pJni)`、`checkFiles([jn, jni])` | `GC-P8`（`:287`）、`GC-P9`（`:332`）、`GC-P10`（`:384`） | **`GC-P9` / `GC-P10` 变红**（原 `wantJni` 未含配对 `.jn` 落点）→ 本单同步改为 `wantJn` |
| `compiler/tests/sema/pkg_identity_tests.ts` | `jenny check` / `jenny run` | `T6 D90`（`:672,675` `tb.jni`）；`FC-8`（`:540` `run mod.jn`） | `T6 D90` 照常通过；**`FC-8` 变红**（暴露未检依赖 `a_b2.jn` 的 `E0501`）→ 修夹具路径为 `a/b.jn` |
| `compiler/tests/sema/type_identity_tests.ts` | `jenny check` | `D65`（`:168,174` `case.jni`/`va.jni`）、`T4-M4`（`:198,205` `p.jni`/`c.jni`） | 全部通过（依赖 `T4-M4` 接入 `seen` 去重保 `e109 == 2`） |
| `compiler/tests/sema/flow_summary_tests.ts` | `checkFile` / `frontendRunAll` | `T55 D247-C`（`:1459` `jniPath`） | 通过（双侧对称各报 2 条不翻倍） |
| `compiler/tests/diagnostics/run_tests.ts` | `frontendRun` / `checkFiles` / CLI | `D212`（`:295,307`）、`P-26/D77`（`:394–422`）、`D271`（`:447–500`） | `E11` 23/23 全部通过 |
| `compiler/tests/runtime/exec_tests.ts` | `checkFile` / `jenny run` | `D268`（`:3556,3567,3586,3607`）、`D290+D320`（`:6416–6460` `case.jni`）、`D323`（`:6836,6917`）、`D291`（`:4345` `run main.jn`） | `pkgAnchor` 落地后 `E20` 127/127 全部通过 |
| `compiler/tools/regress.ts`（`E13`） | `jenny check` 扫 `benchmarks/seed_10/*.{jn,jni}` | 10 个 `.jni` | `E13` 20/20 全部通过 |
| `compiler/tools/spec_corpus.ts`（`E16`） | `checkFile` | `caseFiles`（`:248–260`）只以 `.jn` / `case.jn` 为入口，**无 `.jni` 入口** | `E16` run 2773/2773 零变化 |
| `compiler/tools/impact_scan.ts` | `checkFile` 扫全仓 `.jn`/`.jni` | 全部 534 对配对单元的 `.jni` | 精确命中 37 新增拒绝 + 37 其他变化（见 §5） |
| `compiler/tools/zero_diff.ts` | `checkFile` 扫 `spec_corpus`/`benchmarks`/`library` | 全部 `.jni` | 按预期体现 `.jni` 补齐配对 `.jn` 诊断 |
| `compiler/tools/arena_elide_diff.ts`（`E41`） | `checkFile` | 仅对内联与跨模块入口文件调用 | `E41` 75/75 全部通过 |
| `compiler/tools/probe_conform.ts`（`E33`） | `checkerVerdict`（`corpus.ts`） | 仅 `.cases` 单文件探针，不走 `check_file.ts` | `E33` 1145/1145 全部通过 |
| `tools/vscode-jenny/server/jenny_lsp.py` | 桥接 `jenny check <file> --ai-json --allow-vnext` | 编辑器打开 `.jni` 时自动获得配对 `.jn` 诊断（`pairedDiagnostics`） | 预期收益，无需改动 |

---

## 3. 现状矩阵实测与原型验证（基线 `a01b794e`）

> 全部 9 格均经真实 CLI（`node compiler/src/jenny.ts check|run`）实测；完整探针源文件已提交至 [`docs/design/archive/v0.2-acceptance-probes/2026-11-30_d324_check_scope_step0/`](../../design/archive/v0.2-acceptance-probes/2026-11-30_d324_check_scope_step0/README.md)（含子包锚点探针 `c10_subpkg_pkg_jni/`）供核对线复核。

| # | 场景 | `check` 入口 `.jn`（基线 → 原型） | `check` 入口 `.jni`（基线 → 原型） | `run` 入口 `.jni`（基线 → 原型） | `run` 入口 `.jn`（适用时，基线 → 原型） |
| :-: | :-- | :-- | :-- | :-- | :-- |
| 1 | `H07`：配对 `.jn` 连续两次 `own s` | 退 1 `E0201` → 退 1 `E0201` | **退 0 零诊断** → 退 1 `E0201` | **放行→`violation [READ_MOVED]`** → 退 1 拒执行 `E0201`（`--unchecked` 仍执行报 `READ_MOVED`） | — |
| 2 | 同包跨模块：`main` 调 `sub.g()`，`sub.jn` 两次 `own s` | 退 0 零诊断 → 退 0 零诊断（范围 B） | 退 0 零诊断 → 退 0 零诊断（范围 B） | **放行→`violation [READ_MOVED] @sub.jn`** → 退 1 拒执行 `E0201`（`--json` 含 `check:"failed"`, `checkCodes:["E0201_USE_AFTER_OWN"]`） | **放行→`violation [READ_MOVED] @sub.jn`** → 退 1 拒执行 `E0201` |
| 3 | 配对 `.jn` 引用未声明名 `HashMap` | 退 1 `E0347`×2 → 退 1 `E0347`×2 | **退 0 零诊断** → 退 1 `E0347`×2 | **放行→`unrunnable`** → 退 1 拒执行 `E0347`×2 | — |
| 4 | 配对 `.jn` 语法解析错误（`pub fn f( -> i64`） | 退 1 `E0105`×2 → 退 1 `E0105`×2 | 退 1 `E0105`×2（D212 已透传）→ 退 1 `E0105`×2 | 退 1 拒执行 `E0105`×2 → 退 1 拒执行 `E0105`×2 | — |
| 5 | 配对 `.jn` 类型错误（`return true` 配 `-> i64`） | 退 1 `E0345` → 退 1 `E0345` | **退 0 零诊断** → 退 1 `E0345` | **放行→`illtyped`** → 退 1 拒执行 `E0345` | — |
| 6 | 跨包依赖：`app` 依赖 `./dep`，`dep/mod.jn` 两次 `own s` | 退 0 零诊断 → 退 0 零诊断（范围 B） | 退 0 零诊断 → 退 0 零诊断（范围 B） | **放行→`violation [READ_MOVED] @dep/mod.jn`** → 退 1 拒执行 `E0201` | **放行→`violation [READ_MOVED] @dep/mod.jn`** → 退 1 拒执行 `E0201` |
| 7 | 依赖模块配对 `.jni` 测试区错型（`sub.jni` 写 `g(true)`） | 退 0 零诊断 → 退 0 零诊断（范围 B） | 退 0 零诊断 → 退 0 零诊断（范围 B） | **放行→`sub.jni` `bad` 报 `illtyped`** → 退 1 拒执行 `E0345` | **放行→`f` 照常 `pass`** → 退 1 拒执行 `E0345` |
| 8 | 正例配对单元（`ok.jni` + `ok.jn`） | 退 0 零诊断 → 退 0 零诊断 | 退 0 零诊断 → 退 0 零诊断 | 退 0 `pass` → 退 0 `pass` | — |
| 9 | 正例跨模块（`main` 调 `sub.g(41)`） | 退 0 零诊断 → 退 0 零诊断 | 退 0 零诊断 → 退 0 零诊断 | 退 0 `pass` → 退 0 `pass` | 退 0 `pass` → 退 0 `pass` |

---

## 4. 两个入口诊断集合的差异清单（交接单 §1 第 3 条）

按 `(code, 文件, 行, 列)` 多重集对全仓全部 **534 对**配对单元（排除 `docs/design/archive/`）逐一实测 `checkFile(x.jn, false)` 与 `checkFile(x.jni, false)`：

| 口径 | 总配对单元 | 诊断完全一致 | 存在差异 | 其中：双侧均无围栏/解析期错误但有差异 |
| :--- | --: | --: | --: | --: |
| **基线（`a01b794e`）** | 534 | 421 | 113（37 仅 `.jn` 报错 + 70 双错不等 + 6 仅 `.jn` 警告） | 73（全部因 `.jni` 漏查 `.jn` + 1 处 `m_tl_paired.jn` `T4-M4` 双报） |
| **原型实测** | 534 | **494** | **40** | **0（494 / 494 完全一致，零差异）** |

**残余 40 对全部属于至少一侧存在围栏 / 词法 / 解析期错误的边界**（其中 30 对在只读旧归档 `library/archive/v2.0_std/`，5 对在旧语法基准 `benchmarks/stage3_spin|stage4_native`），归为 4 类，均不涉及改写语言检查规则：

1. **单侧有解析期错误、另一侧解析干净（34 对，含 `B20`/`B21`/`B24` 与 30 对 `library/archive/v2.0_std/` 及 `q05`）**：
   - 检查“干净侧”时会执行干净侧自身语义检查 + 透传“破损侧”解析错误；检查“破损侧”时因入口自身 `!fileClean(current)`（或配对侧存在 `parseDiagnostics`）跳过语义检查以避免残缺配对上下文产生级联假报错。两侧均退出 1 并完整报告解析错误。
2. **配对侧含非阻断解析错误 `E0110`（2 对：`E0110-N2`、`h11_path_colon_jni`）**：
   - `blocksSema("E0110") === false`，直检含 `E0110` 的 `.jni` 时仍进入 `checkModule` 触发后续 `E0347`；而从干净 `.jn` 入口进入时 `D271` 刻意按 `parseDiagnostics.length === 0` 阻断了对 `.jni` 的 `checkModule`，且 `spec_corpus` `E0110-N2` 明确锁定 `expect: E0110`（不得多报 `E0347`）。因此必须维持 `parseDiagnostics.length === 0` 对称条件，不动 `E0110-N2`。
3. **围栏未闭合诊断在 `current.fenceDiags` 与 `paired` 的结构编码不同（2 对：`E0105-N9`、`q07_jni_fence_err`）**：
   - 实际报的是同一文件、同一行、同一 `[围栏]` 错误；仅因 `current.fenceDiags` 无 `code` 字段（`impact_scan` 记 `[围栏]`，`spec_corpus` 归 `E0105`），而透传进 `paired` 时赋予了 `parseErrorCode(sibling.file)`（`E0105_JNI_PARSE_ERROR`）。两侧渲染、退出码与 `spec_corpus` 判定均一致。
4. **含解析错误且同时含 `E0109` 产生式（`B18`/`B22`/`B24` 等旧语法文件）**：
   - `loadFile` 对 `current` 无条件跑 `featureGate` 报 `E0109`，而 `T4-M4` 仅在 `fileClean(sibling)` 时对 `sibling` 跑 `moduleGateDiags`。均在解析错误已阻断的旧语法文件上出现，不影响任何解析合法单元。

---

## 5. 失败关闭（FC）防线清单与探针维度

### 5.1 失败关闭防线清单（按消费点系统清点）

| 编号 | 消费点 / 入口 | 风险场景 | 必做防线 |
| :-: | :-- | :-- | :-- |
| **FC-1** | `check_file.ts:frontendRun`（`.jni` 入口） | `.jni` 干净而配对 `.jn` 含语义/所有权/类型/名字/效果/GC 策略错误 | `checkPairedSide` 与 `D271` 共用同一函数体，将 `jnSide` 全部段按 `segBlueprints(jnSide.file, ...)` 传入 `checkModule`；任一错误经 `recordSemaDiag` 计入 `errors` 并拒绝通过 |
| **FC-2** | `check_file.ts:frontendRun`（配对侧解析错误） | 配对 `.jn` 或 `.jni` 含围栏/词法/解析错误 | `checkPairedSide` 仅在 `fileClean(current) && sibling.fenceDiags.length === 0 && sibling.segs.every(s => s.parseDiagnostics.length === 0)` 时执行；配对侧解析错误继续经 `D212` 透传到 `paired` 且阻断 `run` |
| **FC-3** | `check_file.ts:frontendRun`（诊断路由与去重） | 配对双侧同位置报 `E0104` / `E0118` / `E0109` / `E0501` / `E0520` / `W0308` 时重复计数或坐标错位 | 所有语义段、`E0118`、`E0501`、`E0104`、`T4-M4` 全部共享同一 `seen`（文件坐标键）；落点在入口文件时经 `findOwnerSegment` 转段内坐标归入 `current.segs`，跨文件落点归入 `paired` |
| **FC-4** | `check_file.ts:frontendRun`（测试区可见域隔离） | 合并 `D271` / `D324` 后误将 `.jn` 私有声明暴露给 `.jni` `jenny_test` | `checkPairedSide` 严格经 `segBlueprints(side.file, sideSegInputs, segAst, jniBlueprintFileAsts)` 取可见蓝图域：`.jni` 侧永不传 `.jn` AST，`.jn` 侧仅传 `jniBlueprintFileAsts` |
| **FC-5** | `check_file.ts:frontendRun`（`pkgAnchor` 包视角） | `run` 检查无 `Tapestry.toml` 仅含 `pkg.jni` 的依赖子包时 `findPkgRoot` 逃逸报假 `E0514`，或跨 `frontendRun` 复用 `LoadedPackage` 污染 `WeakMap` | 每次 `frontendRun` 全新调用 `loadPackage(pkgAnchor ?? file)`；传入 `pkgAnchor` 时在 `anchored.modules` 按 `resolve()` 精确匹配目标 `LoadedModule` 构造 `{ ...anchored, entry: matched }`；未命中时回退 `loadPackage(file)` 不静默跳过 |
| **FC-6** | `jenny.ts:collectRunFiles` & `cmdRun`（清单唯一性） | 检查清单与 VM 装载清单分成两份导致漏检依赖模块或重复装载同一物理文件 | `collectRunFiles(file)` 为唯一清单计算点，用 `resolve()` 去重并收集 `entry`、配对、`reachableModules(pkg)` 的 `path`/`bpPath`/`implPath`/`siblingPath`；前置 `frontendRunAll(files, ...)` 与后续 `parseSource`/`load` 消费同一份 `files` |
| **FC-7** | `check_file.ts:frontendRunAll` & `jenny.ts:cmdRun --json` | 入口与配对同在 `files` 时 `E0109` 包装前缀不同导致重复报码；围栏错误漏出 `checkCodes` | `frontendRunAll` `keyOf` 归一化 `E0109` 包装前缀；`cmdRun --json` 汇总全部 `checks` 的 `fenceDiags`（`parseErrorCode`）、`segs[].diagnostics` 与 `paired` 码，`totalErrors > 0` 一律 `check: "failed"` 退 1 不进 VM |
| **FC-8** | `jenny.ts:cmdRun`（`--unchecked` & `--gc-policy`） | 改动破坏内部 `--unchecked` 通道或漏传 `--gc-policy` / `--allow-gc-self-cycles` 到依赖模块 | `--unchecked` 仍跳过 `frontendRunAll` 并输出 `check: "skipped"`；非 `--unchecked` 时 `gcCli.opts` 透传给 `frontendRunAll` 的每一次检查 |

### 5.2 探针与测试维度（实施阶段落地）

1. **单模块配对 6 维**：`.jn` 所有权错（`E0201`）、`.jn` 未声明名（`E0347`）、`.jn` 类型错（`E0345`）、`.jn` 解析错（`E0105`）、`.jn` 延迟特性门禁（`E0109` `Channel`+`shared` 双重去重）、配对正例（`check .jn`/`.jni` + `run .jni`）。
2. **包内与跨包闭包 5 维**：同包依赖 `.jn` 错、跨包路径依赖 `.jn` 错、依赖模块配对 `.jni` `jenny_test` 错、无 `Tapestry.toml` 仅含 `pkg.jni` 的依赖子包正/反例（锁 `pkgAnchor`）、跨模块正例。
3. **CLI 协议 4 维**：`--json`（`check: "failed"|"passed"|"skipped"`、`files`、`checkErrors`、`checkCodes` 含围栏与依赖模块码且零重复）、`--unchecked` 仍执行、`--gc-policy=forbid` 透传到依赖闭包、文本模式输出落点在真实 `.jn`/`.jni` 行列。
4. **撤回变异 3 刀**（导出副本实测必红）：① 撤回 `.jni` 入口 `checkPairedSide`（矩阵 #1/#3/#5 变绿）；② `cmdRun` 预检查回退为仅查 `frontendRun(file)`（矩阵 #2/#6/#7 放行进 VM）；③ 装载清单与检查清单分裂且检查清单漏掉 `reachableModules`（矩阵 #2/#6/#7 变红）。

---

## 6. 影响面预测（`impact-predict`）与耗时评估

### 6.1 原型改动摘要（仅在导出副本实测，工作区源码零改动，临时目录已销毁）

- `compiler/src/check_file.ts`：`frontendRun` 抽取 `recordSemaDiag` 与 `checkPairedSide` 合并 `D271`/`D324` 双向检查；`E0501`/`E0104`/`T4-M4` 共享 `seen` 去重；`frontendRun` / `frontendRunAll` 增可选 `pkgAnchor?: string`；`frontendRunAll` `keyOf` 归一化 `E0109` 包装前缀。
- `compiler/src/jenny.ts`：新增 `collectRunFiles(entryFile)`，`cmdRun` 复用同一 `files` 调 `frontendRunAll(files, true, false, gcCli.opts, file)` 并补全 `--json` `files` / `checkCodes`。
- **原型实测结果**：
  - `npm run typecheck`：0 错误；
  - `impact_scan`（基准导出副本 vs 原型导出副本，全仓 6716 个可比文件）：相同 6642，新增拒绝 37，新增接受 0，其他诊断变化 37；
  - 关键 `regress` 项：`E11`（23/23 ✅）、`E13`（20/20 ✅）、`E16`（2773/2773 ✅，`spec_corpus` 零变化）、`E20`（`pkgAnchor` 后 127/127 ✅）、`E33`（1145/1145 ✅）、`E34`（✅）、`E36`（✅）、`E37`（15/15 ✅）、`E38`（4.3s ✅）、`E41`（75/75 ✅）；仅 `E9` 中 `gc_policy_tests.ts`（`GC-P9`/`GC-P10`）与 `pkg_identity_tests.ts`（`FC-8`）两处陈旧夹具需按 §1.1 第 3 条同步更新；
  - `benchmarks/seed_10/`（20/20 零错误零警告）、`library/std/`（16/16 零错误；`library/std/env/mod.jni` 新增 1 条与 `mod.jn` 对称的 `W0203` 警告，仍 0 错误）、`library/builtin/`（7 个纯 `.jni` 零变化）。

### 6.2 `impact-predict` 清单

```json impact-predict
{
  "expected_new_reject": [
    "compiler/tests/spec_corpus/E0207/E0207-N79/case.jni",
    "compiler/tests/spec_corpus/E0208/E0208-N9/case.jni",
    "compiler/tests/spec_corpus/E0215/E0215-N16/case.jni",
    "compiler/tests/spec_corpus/E0305/E0305-N37/case.jni",
    "compiler/tests/spec_corpus/E0317/E0317-N19/case.jni",
    "compiler/tests/spec_corpus/E0317/E0317-N20/case.jni",
    "compiler/tests/spec_corpus/E0317/E0317-N21/case.jni",
    "compiler/tests/spec_corpus/E0317/E0317-N22/case.jni",
    "compiler/tests/spec_corpus/E0317/E0317-N28/case.jni",
    "compiler/tests/spec_corpus/E0345/E0345-N345/case.jni",
    "compiler/tests/spec_corpus/E0345/E0345-N425/case.jni",
    "compiler/tests/spec_corpus/E0511/E0511-N7/case.jni",
    "compiler/tests/spec_corpus/E0515/E0515-N63/case.jni",
    "compiler/tests/spec_corpus/E0520/E0520-N8/lib/mod.jni",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-19_checker_paired_minors_acceptance_probes/q01_kind_clash/case.jni",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-19_checker_paired_minors_acceptance_probes/q02_jn_double_local/case.jni",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-19_checker_paired_minors_acceptance_probes/q03_fn_local_plus_import/case.jni",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-19_paired_acceptance_probes/b05_local_shadow_jn/case.jni",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-22_d233_acceptance_probes/h20_pkg/lib/mod.jni",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-22_p33_nonview_boxable_acceptance_probes/cases/h72/a.jni",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-25_assoc_proj_category_probes/h17_paired_double_own/case.jni",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-25_assoc_proj_category_probes/r12_paired_string/case.jni",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-25_d242_d245_rework_probes/a11_paired_neg/case.jni",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-25_s2_3_2a_arena_jrt_runtime_probes/d5_paired/case.jni",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-27_s2_4_prep_cleanup_acceptance_probes/p1_paired_struct_dyn/case.jni",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-27_s2_4_prep_cleanup_acceptance_probes/p2_paired_impl_method/case.jni",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-27_s2_4_prep_cleanup_acceptance_probes/p3_paired_assoc_fn/case.jni",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-27_wave1_tail_mines_acceptance_probes/F_fnval/f5_paired_neg/case.jni",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-28_d298_typeset_sig_spec_acceptance_probes/h05_paired_neg/case.jni",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-28_s2_4_1_gc_gate_static_probes/pkg/J01/case.jni",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-28_std_prep_assoc_fn_acceptance_probes/h07_jni_only_trait_impl/case.jni",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-28_std_prep_assoc_fn_acceptance_probes/h09_noexp_stmt/case.jni",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-28_std_prep_jrt_fixes_probes/h02_pkg/src/main.jni",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-28_std_prep_jrt_fixes_probes/h03_dict_consumers/h03.jni",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-28_std_prep_jrt_fixes_probes/h07_jni_entry/mv.jni",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-29_std_prep_assoc_fn_step0/dup_same_file/d.jni",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-29_std_prep_assoc_fn_step0/paired_noexp/p1.jni"
  ],
  "expected_new_accept": [],
  "expected_other_change": [
    "compiler/tests/spec_corpus/E0114/E0114-N14/case.jni",
    "compiler/tests/spec_corpus/E0114/E0114-N35/case.jni",
    "compiler/tests/spec_corpus/E0114/E0114-N45/case.jni",
    "compiler/tests/spec_corpus/E0213/E0213-N7/case.jni",
    "compiler/tests/spec_corpus/E0301/E0301-N4/case.jni",
    "compiler/tests/spec_corpus/E0305/E0305-N35/case.jni",
    "compiler/tests/spec_corpus/E0345/E0345-N353/case.jni",
    "compiler/tests/spec_corpus/E0353/E0353-N5/case.jni",
    "compiler/tests/spec_corpus/E0515/E0515-N66/case.jni",
    "compiler/tests/spec_corpus/E0520/E0520-N10/case.jni",
    "compiler/tests/spec_corpus/W0308/W0308-N11/pa/mod.jni",
    "compiler/tests/spec_corpus/W0308/W0308-N12/case.jni",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-11_d61_field_visibility_probes/probes/pair/pr.jni",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-11_d61_field_visibility_probes/v2/fx/app/lib/ps.jni",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-19_paired_acceptance_probes/c01_safe_only_jn/case.jni",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-19_paired_acceptance_probes/e07_trait_impl_method_sig/case.jni",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-19_paired_attrs_acceptance_probes/h02_safe_method_nosafe/case.jni",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-19_paired_attrs_acceptance_probes/h04_op_plus_safe/case.jni",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-22_p33_nonview_boxable_acceptance_probes/cases/h74/a.jni",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-23_s2_3_0_arena_spec_probes/h06_stmt_safe_contexts/case.jni",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-23_s2_3_0_arena_spec_probes/h07_jni_safe_empty/case.jni",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-23_s2_3_1a_arena_gate_typing_probes/h21_five_dims/case.jni",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-26_d242_d245_rework3_probes/s8_paired_jni/case.jni",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-26_paired_sig_closeout_acceptance_probes/cases/h10_d264_generic_impl_renamed_tp_const/case.jni",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-26_paired_sig_closeout_acceptance_probes/cases/h12_d264_pkg_static_restate/case.jni",
    "docs/tests/2026-11-27_g41_literal_natural_type_acceptance_probes/H05n_paired_neg/case.jni",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-28_d301_tree_only_type_position_acceptance_probes/p01_xmod/src/m_tl_paired.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-28_d301_tree_only_type_position_acceptance_probes/p01_xmod/src/m_tl_paired.jni",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-28_next00_matrix_sync_acceptance_probes/p2_paired_fn_sig/case.jni",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-28_s2_4_1_gc_gate_static_probes/pkg/J02/case.jni",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-28_s2_4_1_gc_gate_static_probes/pkg/J03/case.jni",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-28_s2_4_2_gc_policy_acceptance_probes/h06_forbid_paired_jni/m.jni",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-28_s2_4_2_gc_policy_acceptance_probes/r01_multiseg_forbid/m.jni",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-28_std_prep_assoc_fn_acceptance_probes/h05_trait_default/case.jni",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-28_std_prep_assoc_fn_acceptance_probes/h06_overlap_generic_spec/case.jni",
    "library/archive/v2.0_std/prim/limits.jni",
    "library/std/env/mod.jni"
  ]
}
```

### 6.3 耗时评估（实测）

| 指标 | 基线实测 | 原型实测 | 差值 / 结论 |
| :--- | --: | --: | :-- |
| `E38` 检查耗时守卫（`opt16`/`add500`/`meth400`） | `1.46s` / `1.93s` / `4.88s`（3/3 过） | `regress --only E38` 总 `4.3s`（3/3 过） | `E38` 仅测无配对单文件 `.jn` 的 `check`，不经 `run`，不受影响 |
| `E20` 参考执行（`exec_tests.ts`，含 `run` 闭包检查） | `21.2s`（21,197 ms） | `21.3s`（21,289 ms） | `+0.09s`（+0.4%），几乎零增长 |
| 全仓 `impact_scan`（6716 个 `.jn`/`.jni`） | `133.7s` | `136.1s` | `+2.4s`（+1.8%） |
| `regress` 全量预估 | — | 目标值（待实施提交态实测） | 预计较基线增幅 `< 3s` |

### 6.4 实施阶段新种子 Fuzz 规划

- 批次号段：`[576531000, 576532000)`；登记表路径：`docs/orchestrator/batches/B-20261129-d324-check-scope/fuzz_seeds.json`（当前尚不存在，实施阶段新建并追加 `phase: "IMPLEMENTING"`）；
- 拟用种子：`576531000`（已核对全局 `docs/tests/fuzz_seeds.json` 的 `historical_used_seeds` 与 `allocations`，无冲突）。

---

## 待用户裁定项

无

## 请验收线确认项

1. **`T4-M4` 配对门禁接入 `seen` 去重与 `m_tl_paired.jn` 唯一 `.jn` `otherChange`（实施 SOP §4.3 连带修复）**：
   - **依据**：`check_file.ts:388–397` 原先未查 `seen`，在 `.jni` 入口补上 `checkPairedSide(jnSide)` 后，若不接入 `seen`，`type_identity_tests.ts:181` 方向二（`p.jn` 含 `Channel<i64>`）会同时由 `checkModule` 的 `checkTypeWellformed` 和 `T4-M4` 各报 1 条同位置 `E0109` 导致 `e109 == 3` 失败。统一接入 `seen` 去重后，`.jni` 与 `.jn` 两侧对称且消除了基线既有双报 bug——全仓仅影响 1 个历史探针 `.jn` 文件（`docs/design/archive/v0.2-acceptance-probes/2026-11-28_d301_tree_only_type_position_acceptance_probes/p01_xmod/src/m_tl_paired.jn`，错误 `4 → 3`，消去重复 `E0109`，不改接受/拒绝结论，`spec_corpus` 零变化）。满足实施 SOP §4.3 连带修复 4 项门槛，请确认放行并纳入 `impact-predict`。
2. **`cmdRun` 经 `pkgAnchor` 在根包锚点图下对 `collectRunFiles` 全量文件运行 `frontendRunAll`（含 `E0109` 包装前缀去重归一化）**：
   - **依据**：交接单 §2 要求 `run` 装载清单与检查清单唯一且复用 `frontendRunAll`。原型实测发现直接对依赖子包 `dir/a/pkg.jn`（无 `Tapestry.toml`、仅含 `pkg.jni` 门面，见 `exec_tests.ts:4334`）单独 `loadPackage(file)` 会触发 `D326` 向上逃逸报假 `E0514`。通过 `pkgAnchor = entryFile` 每次全新 `loadPackage(pkgAnchor)` 并按 `resolve()` 切 `entry` 视图，既避免假 `E0514` 又保住 `WeakMap` 零串扰与根包构建策略统一；同时不跳过同茎另一侧，保住“检查清单 ≡ 装载清单”的 Fail-Closed 不变式（`E20` 耗时仅 `+0.09s`）。请确认该工程口径。
3. **双入口诊断对称边界（494/494 双侧解析干净单元 0 差异；40 对含解析期错误单元维持既有 `D271` / `E0110-N2` 阻断口径）**：
   - **依据**：全仓 534 对配对单元中，全部 494 对双侧解析干净单元 `check x.jn` 与 `check x.jni` 诊断集合 100% 相等；残余 40 对均至少一侧含围栏/解析期错误，其中 `E0110-N2` 由 `spec_corpus` 明确锁定 `expect: E0110`（不得多报 `E0347`）。维持 `parseDiagnostics.length === 0` 对称条件、不改 `current.fenceDiags` 数据结构，请确认符合交接单 §1 第 3 条。

---

---

## 7. 实施与提交态自检（提交 `1987d235`）

### 7.1 做了什么与修法性质

| 项 | 根因类 | 同类路径全集 | 修法 | 修法性质 | 依据与用例 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`D324` `.jni` 入口检查配对 `.jn`** | `frontendRun` 原 `D271` 仅单向覆盖 `.jn → .jni` | `.jn → .jni` 与 `.jni → .jn` 两个配对方向 | 抽取唯一函数 `checkPairedSide` + `recordSemaDiag`（`compiler/src/check_file.ts:232–290, 318–329`），双方向复用同一 `segBlueprints` 与 `checkModule` 路径，零复制 | **根本**（唯一入口合并，特判净减，零临时措施） | `exec_tests.ts` #128、`gc_policy_tests.ts` `GC-P9`/`GC-P10` |
| **`T4-M4` / `E0501` / `E0104` 共享 `seen` 去重** | 配对门禁未接入 `seen` 导致双侧同位置 `E0109` 重复 | `.jn` 与 `.jni` 配对门禁、`E0104`、`E0501` | 移入 `if (runSema)` 共享同一文件坐标 `seen`（`check_file.ts:348–428`）；连带根治基线 `m_tl_paired.jn` 重复双报 `E0109`（4→3 错） | **根本**（同触点去重闭环，零特判） | `type_identity_tests.ts:181`、`exec_tests.ts` #128 第 6 组 |
| **`D324` `run` 全闭包前置检查与 `pkgAnchor`** | `cmdRun` 仅查入口单文件且与 VM 装载清单分裂；依赖子包独立 `loadPackage` 触发 `D326` 逃逸 | `cmdRun` 入口、配对及 `reachableModules(pkg)` 全部可达模块及其配对 | 抽取唯一清单函数 `collectRunFiles(entryFile)`（`compiler/src/jenny.ts:233–257`），前置 `frontendRunAll(files, true, false, gcCli.opts, file)` 与 VM 装载共用同一 `files`；`frontendRun` 增加 `pkgAnchor` 全新装载根包并按 `m.path`/`bpPath`/`implPath` 切 `entry` 视图（`check_file.ts:217–230`）；`frontendRunAll` `keyOf` 归一化 `E0109` 包装前缀（`check_file.ts:461–466`） | **根本**（唯一清单 + 根包锚点图，零平行状态表，零临时措施） | `exec_tests.ts` #129、#101（`D291`）、`pkg_identity_tests.ts` `FC-8` |

- **修法性质汇总**：根本 **3** 项 / 补丁 **0** 项 / 临时措施 **0** 项（无新增或退役 `TEMP` 标记）。

### 7.2 必做失败关闭防线逐号落地对照（`1987d235`）

| 编号 | 落点（`文件:行号`） | 核对结论 |
| :-: | :-- | :-- |
| **FC-1** | `compiler/src/check_file.ts:271–286`（`checkPairedSide`）、`:318–329` | `.jni` 入口经与 `D271` 同一函数检查配对 `.jn` 全部段，错误经 `recordSemaDiag` 计入 `errors` |
| **FC-2** | `compiler/src/check_file.ts:320–325`、`:394–411` | `fileClean(current) && sibling.fenceDiags.length === 0 && sibling.segs.every(s => s.parseDiagnostics.length === 0)` 守门；配对侧解析错经 `D212` 透传 |
| **FC-3** | `compiler/src/check_file.ts:232–270`（`recordSemaDiag`）、`:331–428` | 所有语义段、`E0118`、`E0501`、`E0104`、`T4-M4` 共享同一文件坐标 `seen`；入口文件落点经 `findOwnerSegment` 转段内坐标 |
| **FC-4** | `compiler/src/check_file.ts:281` | 严格经 `segBlueprints(side.file, sideSegInputs, segAst, jniBlueprintFileAsts)` 取域，`.jni` 测试区绝不暴露 `.jn` 私有项 |
| **FC-5** | `compiler/src/check_file.ts:217–230` | 每次 `frontendRun` 全新 `loadPackage(pkgAnchor ?? file)`；按 `m.path`/`bpPath`/`implPath` `resolve()` 匹配切 `entry` 视图，未命中回退 `loadPackage(file)`（`exec_tests.ts` #129 第 7 组覆盖命中与未命中双分支） |
| **FC-6** | `compiler/src/jenny.ts:233–257`（`collectRunFiles`）、`:277–299` | 前置 `frontendRunAll` 与后续 `parseSource`/`load` 共用唯一 `files` |
| **FC-7** | `compiler/src/check_file.ts:461–466`、`compiler/src/jenny.ts:281–297` | `frontendRunAll` `keyOf` 归一化 `E0109` 包装前缀；`cmdRun --json` 汇总全量 `fenceDiags`/`segs`/`paired` 码，`checkErrors` 为去重后错误总数且等于 `checkCodes` 非 `W*` 错误码个数 |
| **FC-8** | `compiler/src/jenny.ts:280–298` | `--unchecked` 跳过检查并输出 `check: "skipped"`；非 `--unchecked` 时 `gcCli.opts` 透传每次检查 |

### 7.3 VM 装载集合核对（回应第 0 步核对补充 #4）

- **结构证明**：`compiler/src/module/package.ts:741–745, 763` 中 `parsePairedModule` 对同一茎恒定生成 `bpPath = ${stemPath}.jni`、`implPath = ${stemPath}.jn`、`path = implPath ?? bpPath!`；因此对任意 `LoadedModule`，`{m.path, siblingPath(m.path)}` 与 `{m.path, m.bpPath, m.implPath}` 对应的物理文件集合恒等。
- **实测对照**：在 10 个多模块/配对夹具（`E0345-P109/P112/P113`、`d56_spec_impl`、`d66_dep_assoc`、`d66_pkg_assoc` 及第 0 步探针 `c2`/`c6`/`c9`/`c10`）上逐一比对基线内联收集与 `collectRunFiles` 的 `resolve()` 物理路径集合：**差异数 0 / 10，重复装载 0**；`resolve()` 去重仅在相对路径入口存在环状自引时消除重复条目，不改变既有声明集合，无重复声明冲突。

### 7.4 真实 CLI 实跑输出（交接单完成标准 #2）

以下均在提交实现后经真实命令行 `node compiler/src/jenny.ts check|run …` 实跑采集：

```text
=== Row 1: H07 (mv.jni / mv.jn) ===
$ node compiler/src/jenny.ts check docs/design/archive/v0.2-acceptance-probes/2026-11-30_d324_check_scope_step0/c1_own/mv.jni
 --> docs/design/archive/v0.2-acceptance-probes/2026-11-30_d324_check_scope_step0/c1_own/mv.jn:5:23
5 |   val u: String = own s
  |                       ^ [E0201_USE_AFTER_OWN] 绑定 s 已移交，不能再 own
check：共 1 条诊断（1 错误，0 警告）。  (EXIT=1)

$ node compiler/src/jenny.ts run docs/design/archive/v0.2-acceptance-probes/2026-11-30_d324_check_scope_step0/c1_own/mv.jni
 --> docs/design/archive/v0.2-acceptance-probes/2026-11-30_d324_check_scope_step0/c1_own/mv.jn:5:23
5 |   val u: String = own s
  |                       ^ [E0201_USE_AFTER_OWN] 绑定 s 已移交，不能再 own
run：check 未通过（1 错误），拒绝执行。  (EXIT=1)

$ node compiler/src/jenny.ts run docs/design/archive/v0.2-acceptance-probes/2026-11-30_d324_check_scope_step0/c1_own/mv.jni --unchecked
✗ docs/design/archive/v0.2-acceptance-probes/2026-11-30_d324_check_scope_step0/c1_own/mv.jni:7：violation  [READ_MOVED] 槽 s 已移交 @docs/design/archive/v0.2-acceptance-probes/2026-11-30_d324_check_scope_step0/c1_own/mv.jn:5:23
run：1 项，通过 0，未通过 1（violation 1）；未经 check（--unchecked）。  (EXIT=1)

=== Row 2: 同包跨模块 sub.jn 两次 own s ===
$ node compiler/src/jenny.ts check docs/design/archive/v0.2-acceptance-probes/2026-11-30_d324_check_scope_step0/c2_pkg_sub/src/main.jni
check：零诊断通过。  (EXIT=0，符合范围 B)

$ node compiler/src/jenny.ts run docs/design/archive/v0.2-acceptance-probes/2026-11-30_d324_check_scope_step0/c2_pkg_sub/src/main.jn --fn f
 --> .../c2_pkg_sub/src/sub.jn:5:23
5 |   val u: String = own s
  |                       ^ [E0201_USE_AFTER_OWN] 绑定 s 已移交，不能再 own
run：check 未通过（1 错误），拒绝执行。  (EXIT=1)

$ node compiler/src/jenny.ts run docs/design/archive/v0.2-acceptance-probes/2026-11-30_d324_check_scope_step0/c2_pkg_sub/src/main.jni
 --> .../c2_pkg_sub/src/sub.jn:5:23
5 |   val u: String = own s
  |                       ^ [E0201_USE_AFTER_OWN] 绑定 s 已移交，不能再 own
run：check 未通过（1 错误），拒绝执行。  (EXIT=1)

=== Row 3: 未声明名字 HashMap ===
$ node compiler/src/jenny.ts check docs/design/archive/v0.2-acceptance-probes/2026-11-30_d324_check_scope_step0/c3_undecl/u.jni
 --> docs/design/archive/v0.2-acceptance-probes/2026-11-30_d324_check_scope_step0/c3_undecl/u.jn:3:10  [E0347_UNDECLARED_NAME]
 --> docs/design/archive/v0.2-acceptance-probes/2026-11-30_d324_check_scope_step0/c3_undecl/u.jn:3:30  [E0347_UNDECLARED_NAME]
check：共 2 条诊断（2 错误，0 警告）。  (EXIT=1)

$ node compiler/src/jenny.ts run docs/design/archive/v0.2-acceptance-probes/2026-11-30_d324_check_scope_step0/c3_undecl/u.jni
run：check 未通过（2 错误），拒绝执行。  (EXIT=1)

=== 正例配对与正例跨模块 ===
$ node compiler/src/jenny.ts run docs/design/archive/v0.2-acceptance-probes/2026-11-30_d324_check_scope_step0/c8_pos_pair/ok.jni
✓ docs/design/archive/v0.2-acceptance-probes/2026-11-30_d324_check_scope_step0/c8_pos_pair/ok.jni:7：pass
run：1 项，通过 1，未通过 0。  (EXIT=0)

$ node compiler/src/jenny.ts run docs/design/archive/v0.2-acceptance-probes/2026-11-30_d324_check_scope_step0/c9_pos_xmod/src/main.jni
✓ docs/design/archive/v0.2-acceptance-probes/2026-11-30_d324_check_scope_step0/c9_pos_xmod/src/main.jni:8：pass
run：1 项，通过 1，未通过 0。  (EXIT=0)

$ node compiler/src/jenny.ts run docs/design/archive/v0.2-acceptance-probes/2026-11-30_d324_check_scope_step0/c9_pos_xmod/src/main.jn --fn f
✓ f：pass
run：1 项，通过 1，未通过 0。  (EXIT=0)
```

### 7.5 G2 先红、撤回变异与提交态验证实测（`1987d235` 导出副本）

1. **G2 先红**：在未改实现代码前向 `compiler/tests/runtime/exec_tests.ts` 加入 #128～#129，运行 `node tests/runtime/exec_tests.ts` 在 #128 第 1 条断言即刻变红（`check mv.jni 应退出 1`，实际 `0` 零诊断通过）。
2. **3 刀撤回变异**（基于 `git archive 1987d235` 导出副本，每刀只动一处，均跑 `exec_tests.ts`）：
   - **变异 #1**（撤回 `.jni → .jn` 配对检查：`check_file.ts:320` 加回 `file.endsWith(".jn") &&`）：**变红**——#128 `check mv.jni 应退出 1` 失败（实际退 0）；
   - **变异 #2**（`cmdRun` 预检查回退为只查入口：`jenny.ts:281` `frontendRunAll([file], ...)`）：**变红**——#129 `run main.jn --fn f` 放行进 VM 报 `violation [READ_MOVED] @.../src/sub.jn:5:23`；
   - **变异 #3**（分裂装载清单与检查清单，检查清单只含入口+配对、漏掉依赖模块）：**变红**——#129 `run main.jn --fn f` 放行进 VM 报 `violation [READ_MOVED] @.../src/sub.jn:5:23`。
3. **提交态全量 `regress` 与 `--catalog`（`git archive 1987d235` 导出副本实测）**：
   - **`regress`**：**42 / 42 项通过**（总耗时 357.7 秒），关键项：`E9` ✅、`E11` 23/23 ✅、`E13` 20/20 ✅、`E16` 2795 条（run 2773/2773、gap 18、known 4）✅、`E19` `tsc 0 错误` ✅、`E20` **129 passed** ✅、`E33` 1145/1145 ✅、`E34` capability 跳过 0 ✅、`E36` 冲突 0 ✅、`E37` 15/15 ✅、`E38` 3.6s（3/3 阈值内）✅、`E41` 75/75 ✅、`E42` 120/120 + 198/198 ✅；
   - **`regress --catalog`**：出处 309 个 ID，清单 309 个 ID，**一致**（退出码 `0`）。
4. **新种子 Fuzz（`seed 576531000`，`n=3000`）**：
   - 已新建并登记于 `docs/orchestrator/batches/B-20261129-d324-check-scope/fuzz_seeds.json`（`phase: "IMPLEMENTING"`）；
   - 实测：语料种子 2488，变异体 2043（跳过 957），参考执行 187,366 步；接受 322（干净 234、未验证 88、**健全性缺陷 0（内存）/ 0（类型）**）；不可达语句变多 0；拒绝 1721。
5. **`patch_census`（`1987d235` vs `origin/develop`）**：
   - 合计 `S=57 (+0), F=23 (+0), T=7 (+0), R=280 (+0), W=114 (+0), K=39 (+0), G=9 (+0)`，全部 7 项指标**零增减**。
6. **`impact_scan` 与 `preflight`**：
   - 随最终 `docs(tasks)` 提交后执行 `node tools/preflight.ts --task T-20261129-d324-check-scope --base origin/develop` 与 `node compiler/tools/docs_audit.ts` 校验，预计 `impact_scan` 精确命中 §6.2 预测清单（37 新增拒绝、0 新增接受、37 其他诊断变化，预测外变化 0），全 9 项退出码 `0`（详见本步提交后核验）。

### 7.6 没做 / 交接（G5）

- **提交**：第 0 步设计卡 `f514bf75` → 实现 `1987d235`（`feat(compiler)`）→ 文档/台账/清单/交接汇总/批次 fuzz 种子登记见本分支末条 `docs(tasks)` 提交。
- **声称关闭与达成**：关闭 [`D324`](../../ledger/compiler.md#d324)（已标“已修复，待独立验收”），达成用户定范围 B 与第 0 步核对补充全部 5 项要求；新登记范围外 Minor `D325`～`D327`。
- **G2 / G4 摘要**：G2 跑红（#128 `check mv.jni` 退 0 ≠ 1）；G4 导出副本 `regress` 42/42、`--catalog` 309/309、3 刀撤回变异 3/3 变红、fuzz `576531000` 0/0、`patch_census` 全项 +0。
- **修法性质**：根本 3 项，补丁 0 项，临时措施 0 项。
- **已知未做**：按用户范围 B 与交接单“不做什么”，`check` 不递归检查被导入模块函数体；`D325`（`check <目录>` `EISDIR`）、`D326`（`pkg.jni` 子包独立 `check` 逃逸）、`D327`（`*<非引用标量>` `TyCoverageError`）已另登台账留待后续排期。

---

## 需留意事项（告知）

- 本步扫描发现并经 `ledger_seq.ts alloc` 领号新登记 3 项范围外基线既有 Minor（均与 `D324` 根因独立，本单不修）：[`D325`](../../ledger/compiler.md#d325)（`jenny check <目录>` 抛未捕获 `EISDIR`）、[`D326`](../../ledger/compiler.md#d326)（无 `Tapestry.toml` 仅含 `pkg.jni` 的依赖子目录独立跑 `jenny check` 时 `findPkgRoot` 向上逃逸报假 `E0514`）、[`D327`](../../ledger/compiler.md#d327)（`decl_check` 对 `*<非引用标量>` 如 `1 +* 2` 未报错且触发 `TyCoverageError`）。
- 实施阶段同步修复 2 处既有测试夹具：`compiler/tests/sema/gc_policy_tests.ts`（`GC-P9`/`GC-P10` `.jni` 入口期望更新为与 `.jn` 对称）与 `compiler/tests/sema/pkg_identity_tests.ts`（`FC-8` 依赖夹具 `a_b2.jn` 隐含 `E0501` 改为 `a/b.jn`）。
- `T4-M4` 配对门禁接入 `seen` 去重顺手根治了 `.jn` 入口对配对 `.jni` 延迟类型名同位置双报 `E0109` 的既有重复诊断，使 `docs/design/archive/v0.2-acceptance-probes/2026-11-28_d301_tree_only_type_position_acceptance_probes/p01_xmod/src/m_tl_paired.jn` 计入 `expected_other_change`（错误 `4 → 3`，接受/拒绝零变化）。
- `library/std/env/mod.jni` 修复后将同步报出配对 `library/std/env/mod.jn:12:10` 既有的 1 条 `W0203_REDUNDANT_OWN` 警告（`0` 错误），列入 `expected_other_change`。

## 流程摩擦

无
