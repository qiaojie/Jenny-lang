# 任务日志：T-20261206-std-lightweight-runner

- **任务**：轨 B 切片 B —— 标准库针对性轻量测试运行器（`tools/std_test.ts`）与 `check_file.ts` 只读静态摘要导出
- **交接单**：[`docs/handoff/T-20261206-std-lightweight-runner.md`](../../handoff/T-20261206-std-lightweight-runner.md)
- **所属方案**：
  - [`docs/plan/2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md`](../../plan/2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md)（`v3` 定稿）§1.2–§1.3、§2.1、§3.4–§3.5、§4、§5.1、§6.1 切片 `B`
  - [`docs/plan/2026-11-28_orchestrator_std_extension_plan.md`](../../plan/2026-11-28_orchestrator_std_extension_plan.md)（`v3` 定稿）§2.4 `std_test_cmd` 占位符契约与 FC-3 防泄题红线
  - [`docs/plan/2026-11-28_phase1_std_construction_plan.md`](../../plan/2026-11-28_phase1_std_construction_plan.md)（`v4`）§2.2、§7 第 5 条
- **前序衔接**：`A1`（[`2026-12-02_jrt_profiler_a1_acceptance_rework.md`](../../tests/2026-12-02_jrt_profiler_a1_acceptance_rework.md) 告知 #2）、`A2`（[`2026-12-05_jrt_profiler_a2_acceptance_rework.md`](../../tests/2026-12-05_jrt_profiler_a2_acceptance_rework.md) 告知 #1/#3/#4）
- **工作分支**：`orch/T-20261206-std-lightweight-runner`
- **对照基准**：`develop`（`54ba2fed`）；第 0 步开工 `HEAD`：`023acc0b`
- **当前阶段**：第 0 步设计卡与触点扫描（待核对）
- **台账**：无需更新台账（本单不关闭既有 `D`/`T`/`G` 台账，不引入 `TEMP(Txx)`）

---

## 1. 第 0 步实测基线与触点扫描

### 1.1 开工实测基线（`HEAD` @ `023acc0b`）

| 检查项 | 命令 | 实测结果 |
| :--- | :--- | :--- |
| 编译器类型检查 | `npm --prefix compiler run typecheck` | 退出码 `0`（0 errors） |
| 顶层工具类型检查 | `npm --prefix tools run typecheck` | 退出码 `0`（0 errors） |
| `E37` 模块级状态守卫 | `cd compiler && node tools/state_guard.ts` | 退出码 `0`（`src` 扫描 `16` 项、登记 `16` 项：复位 `13`、豁免 `3`；`runtime` 扫描 `0` 项；`self-test` `27/27` 通过） |
| `E43` 导入方向守卫 | `cd compiler && node tools/lower_import_guard.ts` | 退出码 `0`（扫描 `25` 个文件，0 处违规，白名单 `2` 项命中 `2` 处；规则自检 `30/30` 通过） |
| `E45` `JrtProfiler` 单测 | `cd compiler && node tests/runtime/profiler_tests.ts` | 退出码 `0`（`25 / 25` 通过） |
| `std_factory` Schema 单测 | `node tools/tests/orch_std_1_schema_test.ts` | 退出码 `0`（`49 / 49` 通过） |

### 1.2 逐阶段流水线触点与平行状态表核查（对照 `compiler_architecture_guide.md` §1）

| 编译器阶段 / 模块 | 本单是否触及 | 核查结论与平行状态表确认 |
| :--- | :-: | :--- |
| 规范与四大真值源生成物（`E1`/`E2`/`E3`/`E26`） | 否 | 零改动 |
| `frontend/`（`fence_extractor` / `lexer` / `rd_parser` / `feature_gate` / `surface_ast`） | 只读复用 | 复用 `surface_ast.ts:860` `countNodeKinds` 与 `fence_extractor.ts` `isBlueprintFence`，不改源码 |
| `core/`、`resolve/`、`sema/`、`verify/`、`module/` | 只读复用 | 复用 `core/lower.ts` `coreOf`、`core/safe_scope.ts:151` `collectSafeScopes`、`sema/check.ts:78` `checkModuleReport`（内含 `D133` `DropSigma` + `inferEffects`）、`verify/effect_inferencer.ts:58` `CAP_TAGS`、`module/package.ts:970` `loadPackage` / `:1508` `reachableModules`；零改动，与切片 `C`（`verify/decl_check/`）100% 零重叠 |
| `backend/lower/`、`backend/js/`、`runtime/` | 只读复用 | 复用 `backend/js/run.ts:193` `parseSource` / `:252` `load` / `:289` `runOne`、`Loaded.fileModKeys`（`:243`）、`Loaded.arenaStats`（`:239`）、`runtime/profiler.ts` `TestProfileReport` / `ProfileCounterSet`；零改动 |
| `compiler/src/check_file.ts` | **是（只读新增导出）** | 抽私有辅助 `runFrontendCore`，`frontendRun`（`:181`）、`checkFile`（`:444`，保留 `preflight_hooks_tickets_test.ts:553` 正则注入锚点）、`frontendRunAll`（`:452`）、`checkFiles`（`:506`）签名与行为 100% 零变化；新增导出 `inspectModuleStaticSummary` 与对应只读类型。**零新增模块级可变状态**（入口继续调 `resetCompilerState()`，过 `E37`），**零平行状态表**，**不在 `E43` 受管禁导目录内**（且不改任何受管文件）。因 `check_file.ts` 在 `gates.ts:225` `E16X_FULL_TRIGGERS` 中，实施期 G4 与验收期均跑 `regress.ts --full` |
| `tools/std_test.ts` + `tools/std_test/` | **是（新建）** | 单进程、零第三方依赖的 `std` 轻量测试与观测运行器，不修改 `tools/orchestrator/state_machine.ts` 或 `std_telemetry.ts` |
| `tools/tsconfig.json` | **是（增量）** | `include`（`:10`）新增 `"./std_test/**/*.ts"`，使 `npm --prefix tools run typecheck` 覆盖全部子模块 |
| `tools/README.md` | **是（增量）** | 目录总览与正文新增 `std_test.ts` 节，作为 CLI 参数、`StdStepReport` Schema 与 `@N=` 规模探针命名约定的单一真值源 |
| `benchmarks/std_probes/` | **是（新建）** | 新建 `benchmarks/std_probes/README.md` 与最小真实可运行示范探针 `benchmarks/std_probes/math_scale.jni`（3 个递增 `@N=` 点，经 `jenny check` 与 `std_test.ts` 100% 通过） |
| `tools/tests/std_test_test.ts` | **是（新建）** | 跨平台纯 Node 自动化正反例对抗自测（自动被 `tools/package.json:7` `npm --prefix tools test` 覆盖） |
| `library/std/`、`formal/`、`docs/design/specs/` | 否 | 零改动 |

### 1.3 `HEAD`（`023acc0b`）精确触点与检索口径清单

检索目录与关键词/正则（供验收线同口径复核）：
- 检索目录：`compiler/src/`、`compiler/tools/`、`compiler/tests/`、`tools/`、`library/std/`、`benchmarks/`、`docs/design/specs/reference/16_attributes_registry.md`
- 检索正则与实测命中摘要：
  1. `check_file` 全仓调用点：`grep -rn "check_file" compiler/src/ compiler/tools/ compiler/tests/ tools/`
     - 特别留意：`tools/tests/preflight_hooks_tickets_test.ts:553-556` 对 `compiler/src/check_file.ts` 的 `export function checkFile(` 存在正则注入锚点断言，因此 `checkFile` 函数签名与行首写法**严禁改动**；
     - `tools/orchestrator/gates.ts:225` `E16X_FULL_TRIGGERS` 包含 `compiler/src/check_file.ts`。
  2. `std_test_cmd` 编排器契约：`grep -n "std_test_cmd" tools/orchestrator/*.ts`
     - `tools/orchestrator/gates.ts:1146-1155` `expandStdTestCmd` 替换 4 个占位符：`{target_module}`、`{target_jni}`、`{task_id}`、`{stage}`；
     - `gates.ts:1541-1564`（`runStdPreflightGate`，`cwd = worktreePath`）与 `:1689-1706`（`computeStdAcceptanceFacts`，`cwd = opts.exportDir` 无 `.git` 目录）均通过环境变量注入 `JENNY_STD_TARGET_MODULE` 与 `JENNY_STD_STAGE`（`"preflight"` / `"accepting"`）。
  3. 效果推导入口：`grep -n "export.*EffectReport\|export function inferEffects\|function collectNodes" compiler/src/verify/effect_inferencer.ts`
     - `sema/check.ts:311-312, 380`：`checkModuleReport` 在 `pkg !== null` 时直接运行 `inferEffects(pkg, sigma)`（已包含 `D133` `DropSigma` 自定义 `drop` 钩子效果）并返回 `CheckReport.effects`；
     - `effect_inferencer.ts:58`：`CAP_TAGS = new Set(["Net", "FileSystem", "Env", "Process", "IO", "Unsafe", "Lock"])`；
     - `effect_inferencer.ts:298-360`：`EffectReport.sets` 键为 `coreOf(m.file)` 中的 `FnDecl` 节点对象（涵盖自由函数、`ImplDecl` 方法与 `TraitDecl` 默认方法），且 `std.{net,fs,env,process,io}` 由 `:318-320` 自动赋予固有能力标签；
     - **关键隔离点**：`pkg.modules` 包含整个 `std` 包（含 `std.io` 等宿主模块），提取目标模块推导效果时**必须严格限定为 `pkg.entry` 的 `FnDecl` 集合**（对象身份匹配 `coreOf(pkg.entry.file)` 内的所有 `FnDecl`，再并入目标模块声明类型的 `typeDropEff`），绝不混入同包其他模块效果。
  4. `@safe` 与 `@unsafe` 属性 AST 落点：`grep -n "attrs\|attr:" compiler/src/core/ast.ts` 与 `grep -rn "E0112" compiler/src/`
     - 经查 `docs/design/specs/reference/16_attributes_registry.md` 与 `compiler/src/attributes/registry.gen.ts:20-31`：现行 `v0.2` 仅登记 `@safe`（`现行`、`实现`、`FnDecl|Stmt`、`string`），**未登记 `@unsafe`**；源码写出 `@unsafe` 时 `rd_parser.ts:1358` 会报 `E0112_UNKNOWN_ATTRIBUTE`，但解析器仍将 `{ kind: "Attribute", name: "unsafe", ... }` 保留在 AST 节点的 `attrs` / `AnnotatedStmt.attr` 中；
     - `core/ast.ts` 全部属性挂接点共 9 处（`:737` `AnnotatedStmt.attr`、`:868/:875/:906/:915/:927/:973/:989/:1013` 各声明 `attrs`），涵盖 `FnDecl`、`StructDecl`、`EnumDecl`、`ErrorDecl`、`TraitDecl`、`TypeAliasDecl`、`ConstDecl`、`StaticDecl`、`ImplDecl`/`TraitDecl` 成员及任意块/闭包/测试体内的 `AnnotatedStmt`。
  5. `fileModKeys` 与 `topFunctions.fnKey` 映射：`grep -n "fileModKeys\|profEnter(" compiler/src/backend/js/gen.ts`
     - `gen.ts:585-591`：`fileModKeys` 以 `GenInput.file` 原串为键映射到 `modKeyIn(inp.ast, modHead)`；统一先 `resolve(p)` 再传给 `parseSource` 与查询 `ld.fileModKeys`，确保无论蓝图测试还是外部 `--scale-probe` / `--holdout`，都能精确命中目标模块 `.jni`/`.jn` 的 `modKey`；
     - `gen.ts:2081` 与 `A2` 复核报告告知 #3：同包同名自由函数/类型在 `topFunctions[].fnKey` 中可能带 `~<mod>` 唯一名后缀（如 `work~case`），做 `PERF_ALLOC_IN_PURE_VIEW` 签名匹配时须先去 `~[^.]+` 后缀归一化。
  6. `package.ts` 反向依赖图：`compiler/src/module/package.ts:617, 970, 1140-1240, 1508`
     - `loadPackage(targetJni)` 经 `treeIndex` + `[modules]` 装载**同包全部模块**并填充完整 `pkg.edges`（注：`parseRawModuleFile:617` 跳过 `jenny_test`，对外依赖边来自 `jenny_decl` 与 `.jn`）；
     - 实测仓库 `library/std/mod.jni` 有 `pub import std.math` / `std.mem` 等，因此 `std.math` 的包内反向依赖包含纯门面 `library/std/mod.jni`（含 `0` 条 `jenny_test`，检查通过且 `0` 失败用例须判 `pass`）。

---

## 2. 设计卡（改什么 / 不改什么 / 失败关闭防线 / 探针维度）

### 2.1 改什么

#### (1) `compiler/src/check_file.ts`（只读静态摘要导出，零既有行为改动）

1. **内部抽取零重复内核**：将 `frontendRun` 主体抽为私有函数 `runFrontendCore(file, runSema, allowVnext, gcOpts, pkgAnchor, collectExtra)`，内部把 `checkModule(...)` 改为 `checkModuleReport(...)`（原 `checkModule` 本身就是 1 行转发 `checkModuleReport(...).diagnostics`，零额外计算量）。
   - `frontendRun`、`checkFile`（签名与文本锚点完全不动）、`frontendRunAll`、`checkFiles` 行为与返回值 **100% 保持原样**。
2. **新增导出类型与函数 `inspectModuleStaticSummary(filePath: string, opts?: StaticSummaryOptions): ModuleStaticSummary`**：
   ```ts
   export interface StaticSummaryOptions {
     readonly allowVnext?: boolean;
     readonly gcOpts?: GcPolicyOptions; // 默认 { gcPolicy: "forbid" }
     readonly allowedEffects?: readonly string[]; // 默认 []（Wave 1A 纯计算零宿主效果）
     readonly pkgAnchor?: string;
   }

   export interface SafeSiteSummary {
     readonly kind: "fn" | "stmt";
     readonly file: string;
     readonly line: number;
     readonly col: number;
     readonly reason: string;
   }

   export interface UnsafeSiteSummary {
     readonly position: string; // 如 "FnDecl" | "StructDecl" | "Stmt" 等
     readonly file: string;
     readonly line: number;
     readonly col: number;
   }

   export interface FnSignatureSummary {
     readonly name: string;       // 自由函数名或 "Type.method"
     readonly pureView: boolean;  // 全部形参只读且形参/返回类型仅含标量/只读视图
   }

   export interface ModuleStaticSummary {
     readonly file: string;
     readonly jniPath: string | null;
     readonly jnPath: string | null;
     readonly frontend: FrontendResult;
     readonly errors: number;
     readonly warnings: number;
     readonly diagCodes: readonly string[]; // 全部非空诊断码（含围栏错误码，按出现顺序保留；同时供去重查询）
     readonly gcForbidOk: boolean;          // 无任何 E0520_* 诊断
     readonly inferredEffects: readonly string[];    // 目标模块（pkg.entry）推导出的 CAP_TAGS 排序去重集合
     readonly disallowedEffects: readonly string[];  // inferredEffects \ allowedEffects（排序）
     readonly safeSites: readonly SafeSiteSummary[]; // 经 core/safe_scope.ts collectSafeScopes 提取（.jni + .jn，按 file:line:col 排序去重）
     readonly unsafeSites: readonly UnsafeSiteSummary[]; // 全 AST 扫描所有 Attribute(name === "unsafe")（.jni + .jn，按 file:line:col 排序去重）
     readonly jniDeclLoc: number;           // .jni 中 jenny_decl 围栏有效 LOC（去空行与纯注释行）
     readonly jnLoc: number;                // .jn 有效 LOC（去空行与纯注释行）
     readonly jniDeclAstNodes: number;      // 复用 surface_ast.ts countNodeKinds 汇总
     readonly jnAstNodes: number;           // 复用 surface_ast.ts countNodeKinds 汇总
     readonly implBloatRatio: number | null; // jniDeclLoc > 0 ? jnLoc / jniDeclLoc : null
     readonly fnSignatures: readonly FnSignatureSummary[]; // 供 PERF_ALLOC_IN_PURE_VIEW 判定
   }
   ```
3. **关键提取规则**：
   - **目标模块效果**：在 `runFrontendCore` 每次对目标文件及其配对侧调用 `checkModuleReport` 时，若返回的 `rep.effects` 存在且 `pkg.entry !== null`，收集 `coreOf(pkg.entry.file)` 下所有顶层 `FnDecl`、`ImplDecl.members` `FnDecl`、`TraitDecl.members` `FnDecl` 的精确对象集，将其在 `rep.effects.sets` 中命中的 `CAP_TAGS` 能力标签并入 `inferredEffects`（并并入 `pkg.entry` 声明类型的 `typeDropEff` 能力标签）。这样既涵盖 `.jn` 函数体 + `D133` 自定义 `drop` 效果 + `std.*` 固有效果，又严格隔离同包其他模块（如 `std.io` 不污染 `std.math`）。
   - **`@safe` 位点**：对 `.jni` 与配对 `.jn` 的全部文件坐标 Core AST 调用 `collectSafeScopes(core, true)`（跳过已被 `E0112` 拒绝的非法 `@safe`），按 `(resolve(file), line, col)` 去重排序。
   - **`@unsafe` 位点**：通用 AST 遍历器（跳过 `NON_CHILD_KEYS`）扫描 `.jni`（全部段）与 `.jn`（全部段）文件坐标 AST 中的每一个 `Attribute` 节点，凡 `attr.name === "unsafe"` 一律收录，按 `(resolve(file), line, col)` 去重排序。
   - **有效 LOC**：按 Jenny 词法注释规则（处理行注释 `//`、可嵌套块注释 `/* ... */` 与字符串/字符字面量防误吞）剥除注释后，统计仍含非空白字符的行数。
   - **纯视图签名判定（`pureView`）**：`FnDecl` 无 `mut`/`own` 形参（`p.mode === null`；方法跳过 `self` 且非 `mut self`/`own self`），所有显式形参类型与返回类型（`T ! E` 取其正常值类型 `T`）递归仅由标量（`i8..i64/isize/u8..u64/usize/f32/f64/bool/char/void`）、只读视图（`str`、`[]T` 且 `mutable !== true`）、以及上述类型的 `T?` / 元组 `(A, B)` 组成（且不含 `String`/`Vec`/`SlotBuf`/`heap`/`handle`/`arena`/`gc`/`mut []` 或未知结构体）。

#### (2) `tools/std_test.ts` 与 `tools/std_test/`（单进程轻量测试与观测运行器）

拆分为职责单一、零第三方依赖、全走 `tools/tsconfig.json` 严格类型检查的子模块：

| 文件 | 职责 |
| :--- | :--- |
| `tools/std_test.ts` | 薄 CLI 入口：解析参数、调用流水线、按 `--stage` 渲染终端摘要（`coding` 阶段严守防泄题黑盒精简摘要）、原子写入 `--report-out`、按退出码纪律退出 `0` / `1` |
| `tools/std_test/types.ts` | `StdStage`、`StdTestCliOptions`、`StdStepReport`、`ScalingGroupReport`、`ScalingPointReport`、`PerfTagCode`（全部 9 个标签）、`RevDepReport` 等完整只读契约 |
| `tools/std_test/cli.ts` | 严格 CLI 参数解析与路径定位：支持位置参数 `<target_module>`（`library/std/math/mod` 或 `.jni`/`.jn` 自动定位配对文件）、`--stage <coding\|preflight\|accepting>`（缺省回退 `JENNY_STD_STAGE`）、`--holdout <probe.jni>`（非 `accepting` 当场报错退出 `1`）、`--scale-probe <probe.jni>`、`--scale-budget <n>`（默认 `20_000_000`）、`--report-out <path>`、`--allow-effects <csv>`（默认空集）、`--allow-unsafe`（默认 `false`）、`--no-revdeps`（`coding` 默认跳过 `C4`，`preflight`/`accepting` 默认必跑 `C4`）。拒绝所有未知 `--` 开关与非法数值 |
| `tools/std_test/runner.ts` | 四步单进程流水线：Step 1 `C1`（调 `inspectModuleStaticSummary`）；Step 2 `C2`+`C3`+`C5`（复用 `collectRunFiles` 同口径 + `parseSource` + `load` + `runOne`，`budget=1_000_000`、`strict: true`、`gcPolicy: "forbid"`、`profile: true`、`emitProfileHooks: true`、`elideArenaChecks: true`，经 `ld.fileModKeys` 精确构造目标模块 `targetModKeys`；超时自动重载新 `Loaded` 防连带污染后续蓝图用例）；Step 3 留出探针（仅 `accepting` 硬门禁，算 `holdout_pass_rate` 与 `overfit_gap`）+ 专用 `@N=` 规模探针（**逐规模点独立 `load()`** 使用 `scaleBudget`，超时仅标 `aborted_timeout: true` + `PERF_STEP_BUDGET_EXCEEDED` 不阻断退出码）；Step 4 `C4` 反向依赖联调 |
| `tools/std_test/ols.ts` | `@N=` 命名解析（`/^(.+)@N=([1-9][0-9]*)$/`）、按组排序与重复 $N$ 检测、基于 `targetInclusive` 的双对数 OLS 回归（$\hat{\alpha}_{\text{step}}$、$R^2_{\text{step}}$、$\hat{\beta}_{\text{alloc}}$）及完整无空洞 6 档分类 |
| `tools/std_test/perf_tags.ts` | 全部 9 个 `PERF_*` 参考标签计算（严格读取 `targetInclusive`，对 `topFunctions[].fnKey` 做 `~[^.]+` 归一化以匹配 `pureViewFns`，按单测级 + 规模组聚合防止好用例稀释坏用例；永不阻断退出码） |
| `tools/std_test/revdeps.ts` | 复用 `loadPackage` 解析目标包 `Tapestry.toml` 与 `pkg.edges`，计算同包内反向传递闭包 $\text{RevDeps}(m)$（按相对路径码点序确定性排序），对每个受影响下游模块执行进程内 `check (--gc-policy=forbid)` + `run (--strict-handles)` |
| `tools/std_test/report.ts` | 汇总 `StdStepReport`（含 `jn_sha256`、`jni_sha256`、`compiler_commit`［`git rev-parse --short HEAD`，无 `.git` 导出副本回退 `"unknown"`］、`cost_model_version: 1`、`metric_source: "jrt_reference"`、`c1_static`、`c2_correctness`、`c3_safety`、`c4_revdeps`、`c5_profile`、`m3_static`）、临时文件 + `renameSync` 原子写盘，以及分阶段防泄题终端渲染 |

#### (3) 配置、文档与基准探针目录

1. **`tools/tsconfig.json`**：`include` 增补 `"./std_test/**/*.ts"`；
2. **`tools/README.md`**：在目录总览与正文新增 `std_test.ts` 专节，锁定命令行参数、`StdStepReport` Schema 与 `test "<group>@N=<规模整数>"` 单一真值源；
3. **`benchmarks/std_probes/README.md`**（新建）：遵循 `docs/rules/project_discipline.md`，定义标准库专用规模探针定位、`<mod>_scale.jni` 命名约定（含多级路径 `<domain>_<submod>_scale.jni` 规则）、防泄题隔离边界及与 `benchmarks/seed_10/` 的分工；
4. **`benchmarks/std_probes/math_scale.jni`**（新建最小示范探针）：导入 `std.math`，提供 3 个递增 `@N=` 点（`N=64`/`256`/`1024`），确保 `jenny check` 与 `std_test.ts` 100% 通过。

#### (4) `tools/tests/std_test_test.ts`（跨平台合成对抗自测）

纯 Node + `mkdtempSync` 临时目录（零 Bash / POSIX `tar` 依赖），覆盖交接单 §1.4 全部 6 组正反例锁（详列于 §2.4）。

---

### 2.2 不改什么

1. **不修改** `compiler/src/verify/`、`compiler/src/backend/`、`compiler/runtime/`、`compiler/src/core/`、`compiler/src/sema/`、`compiler/src/resolve/`、`compiler/src/frontend/`、`compiler/src/module/`、`library/std/`、`docs/design/specs/`、`formal/`；
2. **不修改** `compiler/src/check_file.ts` 既有 `frontendRun`、`checkFile`、`frontendRunAll`、`checkFiles` 的外部签名与行为（确保 `impact_scan` 0 预测外变化、`preflight_hooks_tickets_test.ts:553` 锚点不受影响）；
3. **不修改** `tools/orchestrator/state_machine.ts`、`tools/orchestrator/gates.ts` 或 `tools/orchestrator/std_telemetry.ts`（`Orch-Std-3` 已通过 `std_test_cmd` 预留好集成口）；
4. **不启动** `Orch-Std-4` Pilot 或编写 Wave 1A 业务标准库模块；
5. **不引入**任何第三方 npm 依赖，**不新增** `TEMP(Txx)` 或模块级可变状态，**不修改**全局 `docs/tests/fuzz_seeds.json`（本单不改检查器语义或 `jrt` 运行时，交接单不要求自跑新种子 fuzz）。

---

### 2.3 必做失败关闭防线清单（Fail-Closed Checklist）

| 编号 | 防线名称 | 覆盖消费点全集 | 失败关闭判定与验证方式 |
| :-: | :--- | :--- | :--- |
| **`FC-B-1`** | `check_file.ts` 零行为漂移与零状态污染 | `frontendRun`、`checkFile`（含 `preflight_hooks_tickets_test.ts:553` 锚点）、`frontendRunAll`、`checkFiles`、`inspectModuleStaticSummary` | `inspectModuleStaticSummary` 入口经 `runFrontendCore` 调用 `resetCompilerState()`，不引入任何模块级可变状态；`E37`、`E43`、`regress --full` 与 `impact_scan` 预测外差异均为 `0` |
| **`FC-B-2`** | 目标模块效果严格归属（防同包污染） | `inspectModuleStaticSummary` 的 `inferredEffects` / `disallowedEffects`（自由函数、`ImplDecl` 方法、`TraitDecl` 默认方法、`D133` `typeDropEff`、`std.*` 固有能力） | 仅按对象身份收集 `coreOf(pkg.entry.file)` 内的 `FnDecl` 集合 + `pkg.entry` 声明类型 `typeDropEff`，绝不把同包 `std.io` 等其他模块效果计入目标模块；未在 `--allow-effects` 白名单内的任一 `CAP_TAGS` 能力立即进入 `disallowedEffects` 并拦下 `C1`（退出码 `1`） |
| **`FC-B-3`** | `@safe` / `@unsafe` 全 AST 位点覆盖 | `FnDecl`、`StructDecl`、`EnumDecl`、`ErrorDecl`、`TraitDecl`、`TypeAliasDecl`、`ConstDecl`、`StaticDecl`、`ImplDecl`/`TraitDecl` 成员、`AnnotatedStmt`（含块/控制流/闭包/测试体嵌套） | `@safe` 经单一真值源 `core/safe_scope.ts:collectSafeScopes` 提取；`@unsafe` 递归遍历全 AST（跳 `NON_CHILD_KEYS`）匹配全部 `Attribute(name === "unsafe")`；默认 `allowUnsafe === false` 下 `unsafeSites.length > 0` 必拦 `C1`（退出码 `1`） |
| **`FC-B-4`** | 防泄题硬隔离（`Q3` / 编排 FC-3） | CLI 参数校验（`--stage` × `--holdout`）、`coding` 阶段终端输出、自动规模探针触发条件 | ① `--stage` 缺失（且 `JENNY_STD_STAGE` 缺失）或非法值直接报错退出 `1`；② `stage !== "accepting"` 时传入 `--holdout` **当场报错拒绝（退出码 `1`）**，不执行任何编译或测试；③ `stage === "coding"` 时默认不跑 `C4` 且终端摘要绝不输出留出或规模探针内容（仅含精简黑盒/静态状态） |
| **`FC-B-5`** | 未知参数与非法路径失败关闭 | 所有 `--*` CLI 选项、`--scale-budget`、目标模块路径、显式 `--holdout` / `--scale-probe` 路径 | 未知 `--*` 标志、缺失选项值、非正整数 `--scale-budget`、目标 `.jni`/`.jn` 均不存在、或显式指定的 `--holdout`/`--scale-probe` 文件不存在，一律报清晰用法错误并退出 `1`（仅自动默认探查 `benchmarks/std_probes/<mod>_scale.jni` 不存在时静默跳过） |
| **`FC-B-6`** | 功能/安全门禁与观测严格解耦（`Q2` / `P2`） | `C1`（错/警告/gc/效果/`@unsafe`）、`C2`（蓝图/留出/`unsupported`/功能测试 `timeout`）、`C3`（`leaks`/`violations`/`faults`/`minor`）、`C4`（下游 `check`+`run`）、`C5`（全部 9 个 `PERF_*` + 规模探针） | 仅 `C1`～`C4` 硬门禁失败、非法参数或违规 `--holdout` 返回退出码 `1`；**任何 `PERF_*` 标签命中或规模探针撞 `scaleBudget` 超时均绝不使退出码非 `0`**；`accepting` 阶段 `warnings > 0` 必返 `1`，`coding`/`preflight` 阶段 `warnings > 0` 记账不阻断 |
| **`FC-B-7`** | 规模探针逐点独立 `load()` 与 `targetModKeys` 精确归属（`A1` 告知 #2 + `A2` 告知 #4） | 蓝图测试、留出探针、规模探针全部 `load()` / `runOne()` 消费点 | ① 每个 `@N=` 规模点**独立 `load(inputs, scaleBudget, ...)`**，单点撞 `StepLimit` 仅标该点与所属组 `aborted_timeout: true` + `PERF_STEP_BUDGET_EXCEEDED`，绝不连带污染后续规模点；② 蓝图/留出测试遇 `timeout` 自动重建 `Loaded` 保障后续用例准确统计 `overfit_gap`；③ `targetModKeys` 统一从 `ld.fileModKeys` 按**目标模块** `resolve(targetJni)`/`resolve(targetJn)` 精确查询（绝不用探针文件自身的 `modKey`） |
| **`FC-B-8`** | OLS 回归无空洞分类与数值安全 | `ols.ts`（`< 3` 点、重复 $N$、全常数/零步数、`R^2 < 0.90`、过渡区间 `(0.35, 0.80)` 与 `(1.35, 1.75)`、全零/混合分配计数） | 严格覆盖方案 §3.4 全部 6 档无未定义空洞；对 $S_{xx} = 0$ / $S_{yy} = 0$ / 浮点舍入越界做安全钳位（`R^2 ∈ [0, 1]`），绝不产出 `NaN` 或 `Infinity` 进 JSON |
| **`FC-B-9`** | `C4` 包内反向依赖完整性与纯门面兼容 | `revdeps.ts`（`pkg.edges` 反转图 BFS、传递闭包、去重排序、单模块 `check`+`run`） | 遍历同 `pkgId` 全量模块求反向传递闭包（跳过目标自身），对每个下游模块跑 `check (--gc-policy=forbid)` + `run (--strict-handles)`；纯门面模块（如 `library/std/mod.jni`，`0` 条测试）在 `check` 通过且 `unsupported === 0` 时记 `pass`，下游任一 `check` 失败或测试非 `pass` 立即判 `C4` 失败退出 `1` |
| **`FC-B-10`** | 报告原子落盘与无 `.git` 导出副本兼容 | `--report-out` 写盘、`compiler_commit` 获取 | 先自动建父目录、写入同目录临时文件（`.tmp.<pid>.<rand>`）再 `renameSync` 覆盖目标，杜绝多进程并发残缺文件；读取 `compiler_commit` 在导出副本无 `.git` 或 `git` 失败时安全回退 `"unknown"` |

---

### 2.4 探针维度、门禁与撤回变异计划

#### 1. `tools/tests/std_test_test.ts` 自动化对抗测试维度（纯 Node 跨平台）

| 组号 | 维度 | 核心正反例断言 |
| :-: | :--- | :--- |
| **1** | 正向完整闭环 | 临时迷你包（`Tapestry.toml` + 纯模块 `a` + 依赖 `a` 的下游模块 `b` + 规模探针 `a_scale.jni` + 留出探针 `a_holdout.jni`）跑真实 CLI `--stage accepting --holdout ... --scale-probe ... --report-out ...` 退出码 `0`；校验 `StdStepReport` 含 `c1_static`、`c2_correctness`（`overfit_gap === 0`）、`c3_safety`、`c4_revdeps`（`checked >= 1, passed >= 1, failed === 0, all_passed === true`）、`c5_profile`（`targetInclusive` 非空、`cost_model_version: 1`、`metric_source: "jrt_reference"`、`jn_sha256` 非空）、`m3_static`（`jn_loc > 0`、`jn_ast_nodes > 0`） |
| **2** | 硬门禁拦截锁（必返退出码 `1`） | ① `C1`：静态编译错、用 `gc` 违 `--gc-policy=forbid`（`gc_forbid_ok === false`）、调用 `std.io` 越界宿主效果（`disallowed_effects` 含 `"IO"`，传 `--allow-effects IO` 后放行）、含 `@unsafe` 属性（`unsafe_sites > 0`）、`accepting` 阶段存在警告（如未使用 `@safe` 触发 `W0307`）而 `preflight` 阶段放行并记账；② `C2`：蓝图测试失败、留出探针失败（`overfit_gap > 0`）、蓝图测试死循环撞 `1_000_000` 步 `StepLimit`；③ `C3`：`--strict-handles` 泄漏或违例/轻微级事件；④ `C4`：破坏模块 `a` 返回值或签名导致下游 `b` 失败（`c4_revdeps.failed >= 1`） |
| **3** | 防泄题硬隔离锁（`Q3`） | `--stage coding --holdout ...` 与 `--stage preflight --holdout ...` 均当场报错退出 `1`；缺失/非法 `--stage` 退出 `1`；`coding` 阶段终端输出不含留出与规模探针字样且默认跳过 `C4` |
| **4** | 纯记录零拦截锁（`Q2` / `P2`） | ① 合法模块精准命中 `PERF_VEC_REALLOC_CHURN`、`PERF_CLONE_IN_LOOP`、`PERF_AGG_COPY_IN_LOOP`、`PERF_GUARD_IN_HOT_LOOP`、`PERF_ALLOC_IN_PURE_VIEW`、`PERF_SUPERLINEAR_STEPS`（$O(N^2)$ 3 点 OLS $\hat{\alpha} \ge 1.75, R^2 \ge 0.90$）、`PERF_LOW_LOCALITY_POINTER_CHASE`（`handle`/链式指针追逐 vs 连续 `Vec`）、`PERF_HIGH_DOMAIN_SPACE_OVERHEAD`，且**退出码恒为 `0`**；② 规模探针最大点撞小 `--scale-budget 500` 超时，验证仅该点标 `aborted_timeout: true`、命中 `PERF_STEP_BUDGET_EXCEEDED`、同文件较小规模点正常通过、且**退出码恒为 `0`** |
| **5** | OLS 回归边界锁 | 单元测试覆盖：$< 3$ 点、$R^2 < 0.90$、全常数步数（`<= 16`）、过渡区间 `(0.35, 0.80)` 与 `(1.35, 1.75)`、线性 `linear_or_nlogn`、超线性 `superlinear`、重复 $N$、全零/正向分配斜率 `beta_alloc`，断言零 `NaN`/无空洞 |
| **6** | 真实仓库端到端实测 | 直接调用真实 CLI `node tools/std_test.ts library/std/math/mod --stage accepting --report-out ...` 与 `library/std/mem/mod --stage accepting`（含默认探测 `benchmarks/std_probes/math_scale.jni`），验证退出码 `0`、`c4_revdeps` 测通 `library/std/mod.jni`、`c5_profile.targetInclusive` 非空且报告原子落盘；并验证在无 `.git` 导出临时副本目录下运行 `compiler_commit === "unknown"` |

#### 2. 提交态门禁与 3 刀撤回变异（实施阶段 G4）

1. `node tools/tests/std_test_test.ts` 全绿；
2. `npm --prefix compiler run typecheck` 与 `npm --prefix tools run typecheck` 退出码 `0`；
3. 受影响工具单测：`orch_std_1_schema_test.ts`、`orchestrator_std_factory_test.ts`、`orch_std_2b_loop_test.ts` 及 `preflight_hooks_tickets_test.ts` 相关锚点全绿；
4. 导出副本执行 `cd compiler && node tools/regress.ts --full`（因修改 `E16X_FULL_TRIGGERS` 敏感入口 `compiler/src/check_file.ts`）与 `node tools/regress.ts --catalog` 全项通过；
5. `tools/impact_scan.ts` 预测外变化 **0**；
6. 导出副本上执行 **3 刀撤回变异**：
   - ① 撤回非 `accepting` 禁挂 `--holdout` 门控 → `std_test_test.ts` 变红；
   - ② 撤回规模探针 `StepLimit` 不阻断退出码（改为返 `1`）→ `std_test_test.ts` 变红；
   - ③ 撤回 `C4` 反向依赖联调（下游破损仍返 `0`）→ `std_test_test.ts` 变红；
7. `node compiler/tools/docs_audit.ts --all` 与 `node tools/preflight.ts --task T-20261206-std-lightweight-runner --base develop` 均退出码 `0`。

---

## 3. 影响面预测（`impact-predict`）

```json impact-predict
{
  "expected_new_reject": [],
  "expected_new_accept": [],
  "expected_other_change": []
}
```

> 说明：`compiler/src/check_file.ts` 仅新增只读导出函数 `inspectModuleStaticSummary`，不改变 `frontendRun` / `checkFile` / CLI 任何既有诊断判定；新建的 `benchmarks/std_probes/math_scale.jni` 仅存在于当前树中（不在基准树），不产生 `impact_scan` 可比差异且自身零诊断通过。

---

## 待用户裁定项

无

---

## 请验收线确认项

1. **`@unsafe` 位点扫描与现行 `R16` 属性登记表的衔接口径**（依据：`docs/design/specs/reference/16_attributes_registry.md`、`compiler/src/attributes/registry.gen.ts:20-31`、`rd_parser.ts:1358`、交接单 §1.1 第 3 条）：现行 `v0.2` `R16` 未登记 `@unsafe` 属性，源码写出 `@unsafe` 时解析期会报 `E0112_UNKNOWN_ATTRIBUTE` 但 AST 仍保留 `Attribute(name === "unsafe")` 节点。拟在 `inspectModuleStaticSummary` 中同时做到：① 全 AST 扫描收集所有 `Attribute(name === "unsafe")` 记入 `unsafeSites`（为未来登记前瞻兼容并满足 `unsafeSites === 0` 独立计数断言）；② 经 `inferEffects` 提取的 `inferredEffects` 独立捕获 `"Unsafe"` 能力（如 `import c` / FFI）并计入 `disallowedEffects`。请确认。
2. **`StdStepReport` 顶层与 `c5_profile` 字段命名口径**（依据：交接单 §1.4 第 1 条与方案 `v3` §5.1）：`StdStepReport` 顶层包含 `schema_version: 1`、`timestamp`、`compiler_commit`、`cost_model_version: 1`、`metric_source: "jrt_reference"`、`target_module`、`stage`、`jn_sha256`、`jni_sha256`、`gate_passed`、`duration_ms`、`c1_static`、`c2_correctness`、`c3_safety`、`c4_revdeps`、`c5_profile`（内含 `cost_model_version: 1`、`metric_source: "jrt_reference"`、`scope: "targetInclusive"`、`has_extern_stubs`、`extern_calls`、`arena_static_stats`、`targetInclusive`、`wholeTest`、`scaling_groups`、`perf_notes`、`top_functions`、`top_loops`、`per_test`）与 `m3_static`（`jn_loc`、`jni_decl_loc`、`jn_ast_nodes`、`jni_decl_ast_nodes`、`impl_bloat_ratio`）。多条蓝图测试聚合时，`memoryDomain` 取峰值 `simPeakFootprintBytes` 快照以守住五分量加和恒等式，`localityScore` 按累加后的 `L1`–`L4` 重算，而 `PERF_*` 标签逐测判定（防止干净用例稀释问题用例）。请确认。
3. **`C4` 反向依赖联调对纯门面模块（0 用例）与效果边界的口径**（依据：交接单 §1.2 第 2 条 Step 4、仓库 `library/std/mod.jni` 实况）：① `library/std/mod.jni` 经 `pub import std.math` 属于 `std.math` 的反向依赖，但其本身为纯声明门面（`0` 条 `jenny_test`），`check (--gc-policy=forbid)` 通过且 `unsupported === 0` 即记 `passed`；② 下游模块联调仅执行 `check (--gc-policy=forbid)` + `run (--strict-handles)`，不把被测纯模块的 `--allow-effects` 限制强加给下游宿主效果模块（例如 `std.fs` 消费纯模块 `std.path` 时允许保留 `FileSystem` 效果）。请确认。
4. **`PERF_ALLOC_IN_PURE_VIEW` 签名判定与 `A2` `topFunctions.fnKey` 后缀归一化**（依据：方案 `v3` §3.5、`A2` 复核报告告知 #3）：因同包同名函数在 `topFunctions[].fnKey` 中带 `~<mod>` 后缀，拟先执行 `fnKey.replace(/~[^.]+/g, "")` 再与 `inspectModuleStaticSummary` 提取的 `fnSignatures`（`pureView === true`）匹配；当某测试 `targetInclusive.t1.totalSemanticAllocs > 0` 且该测试中调用到的全部目标模块函数均满足 `pureView === true`（非空）时触发 `PERF_ALLOC_IN_PURE_VIEW`。请确认。
5. **外部探针（`--scale-probe` / `--holdout`）的 `targetModKeys` 归属与最小示范探针落位**（依据：交接单 §1.3 第 2 条、`A2` 告知 #4、`gen.ts:585-591`）：运行外部探针文件时，经 `ld.fileModKeys` 按**目标模块**规范化路径（`resolve(targetJni)` / `resolve(targetJn)`）而非探针自身路径构造 `targetModKeys`，保证 `targetInclusive` 精确只计目标模块执行；并在 `benchmarks/std_probes/` 落地 `README.md` 与最小真实可运行示范探针 `math_scale.jni`（3 个 `@N=` 规模点，`jenny check` 与 `std_test.ts` 均 100% 通过）。请确认。
6. **功能测试超时隔离策略**（依据：`A1` 复核报告告知 #2）：专用 `@N=` 规模探针**严格逐规模点独立 `load(inputs, scaleBudget, ...)`**；蓝图测试与留出探针在正常路径下共享单次 `load()` 以保持 `< 2s` 轻量速度，仅当某条测试撞上 `timeout`（或已耗步数超预算一半）时为后续测试重建新 `Loaded`，兼顾速度与 `blueprint_pass_rate` / `overfit_gap` 统计准确性。请确认。

---

## 需留意事项（告知）

1. **敏感入口触发 `--full`**：本单触及 `compiler/src/check_file.ts`（位于 `tools/orchestrator/gates.ts:225` `E16X_FULL_TRIGGERS`），按实施 SOP §5 与交接单 §3 第 4 条，实施期 G4 与独立验收均须跑 `regress.ts --full`。
2. **`checkFile` 既有正则注入锚点保护**：触点扫描确认 `tools/tests/preflight_hooks_tickets_test.ts:553-556` 对 `compiler/src/check_file.ts` 的 `export function checkFile(` 行存在正则注入测试，实施期严禁改动 `checkFile` 函数头与既有实现。
3. **现行 `R16` 尚未登记 `@unsafe` 属性**：当前 `v0.2` 规范下写出 `@unsafe` 同时触发 `E0112_UNKNOWN_ATTRIBUTE`（解析期错误）；`inspectModuleStaticSummary` 仍独立扫描 AST `Attribute(name === "unsafe")` 产出 `unsafeSites`，并经 `inferredEffects` 捕获 `"Unsafe"` 能力，两条防线并存。

## 流程摩擦

无
