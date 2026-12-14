# 任务日志：T-20261211-s3-spin-1-platform-if-d166-d241（P-30 切片 1：静态/平台 `@spin if` + `R19` 落卷 + 闭环 `D166` / `D241`）

- **任务 ID**：`T-20261211-s3-spin-1-platform-if-d166-d241`
- **所属批次**：`B-20261211-s3-spin-1`
- **工作分支**：`orch/T-20261211-s3-spin-1-platform-if-d166-d241`
- **对照基准**：`develop`（分支起点 `HEAD` 短哈希：`417602349`；`develop` 短哈希：`0ff1f5d3c`）
- **交接单**：[`docs/handoff/T-20261211-s3-spin-1-platform-if-d166-d241.md`](../../handoff/T-20261211-s3-spin-1-platform-if-d166-d241.md)
- **当前阶段**：第 0 步（触点扫描与设计卡，不写实现代码）
- **执行方**：`agy-code`

---

## 0. 现状基线复现（`HEAD` @ `417602349` 实测）

在 `compiler/` 下实跑 `docs/design/archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/` 与 `docs/design/archive/v0.2-acceptance-probes/2026-11-23_s2_3_0_arena_spec_probes/h09_spin_not_hijacked.jn`，并校验基线审计工具：

1. **`D241`（非块尾语句位 `@spin if` / `@spin expr` 触发 `TyCoverageError` ICE）**：
   - 命令：`cd compiler && node src/jenny.ts check ../docs/design/archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/p02b_spin_if_stmt_ice.jn`
   - 实测抛出内部异常（退出码非 0）：
     - `TyCoverageError` 位于 `compiler/src/verify/ty_coverage.ts:59` ← `checkModuleReport` (`compiler/src/sema/check.ts:269`) ← `runFrontendCore` (`compiler/src/check_file.ts:341`)：
     - `内部错误：覆盖不变式不成立——decl_check 未报错，但 3 个值位置的表达式没有类型（SpinExpr@p02b:5:5、LiteralExpr@p02b:6:13、LiteralExpr@p02b:8:13）`
   - 同根因复现：
     - `p15_spin_if_ownership_sigma_neg.jn`：`TyCoverageError`（4 个值位置无类型：`SpinExpr@p15:13:5`、`CallExpr@p15:14:22`、`IdentExpr@p15:14:34`、`LiteralExpr@p15:16:22`）；
     - `h09_spin_not_hijacked.jn`：`TyCoverageError`（6 个值位置无类型：`SpinExpr@h09:4:3`、`SpinExpr@h09:9:3` 等）。
   - **根因定位**：`compiler/src/syntax/spin_meta/index.ts:91` 设 `tier: "mvp"` 且无 `gate` 规则，`SpinExpr` 未被拦截；`compiler/src/verify/decl_check/synth.ts:959` 对 `SpinExpr` 返回 `null`；非块尾丢弃语句位无期望类型触发 `E0348`（仅值位 `p01` 报 `E0348`、非 `void` 块尾位 `p02` 报 `E0336`），于是 `decl_check` 0 错误通过，随后 `sema/check.ts:269` 的 `assertTyCoverage` 对未定型的 `SpinExpr` 及其子树抛出 `TyCoverageError`。
2. **`D166`（无 `E0109` 门禁、`parseAtDecl` 丢弃 `vis`、顶层 `@spin if` 与 `const fn`/`const {}` 无法解析）**：
   - `compiler/src/syntax/spin_meta/index.ts:22,94`：`declParser["@"] = (p) => parseAtDecl(p)` 未接收 `rd_parser.ts:357` `dispatchDecl(vis)` 传入的第二参数 `vis`，导致 `p14a_pub_spin_fn_syntax.jn`（`pub @spin fn exported_add`）静默丢弃 `pub`，且无 `E0109` 门禁，穿透到 `resolver.ts` 对形参 `a`/`b` 误报 `E0347_UNDECLARED_NAME`；
   - `p01_spin_if_expr_pos.jn` 报 `E0348_TYPE_NOT_PROVABLE`；`p02_spin_if_stmt_pos.jn` 报 `E0336_MISSING_EXPLICIT_RETURN`；`p07_spin_if_platform_cfg_pos.jn` 报 `E0347`（`名字 spin 未声明`）；`p07c_spin_if_top_level_decl_pos.jn` 报 4 条 `E0105`（`@spin 后期望 fn`）；`p08_spin_expr_basic_pos.jn` 报 `E0348`（未报退役提示）；`p08b_const_fn_and_const_block_pos.jn` 报 7 条 `E0105`（非 `E0109`）；`p07d_spin_if_platform_syntax_err_neg.jn` 在 `val = ;` 处报 1 条 `E0105`。
3. **基线真值源与文档审计（全绿）**：
   - `node compiler/tools/docs_audit.ts` → 退出码 `0`（0 失效链接）；
   - `cd compiler && node tools/spec_audit.ts --json` → 退出码 `0`；
   - `grammar-check`（零漂移）、`attr-check`（16 属性）、`diag-check`（157 码 / 29 别名 / 28 panic 名）均退出码 `0`。

---

## 1. 设计卡：改什么、不改什么

### 1.1 改什么（本单交付清单）

#### A. 文法真值源（`R14`）、前端解析、AST 与门禁（闭环 `D166` / `D241`）

1. **正式退役 `@spin expr`（拍板 4A + 附录 F.1 #2）**：
   - 从 `R14 §1.2`（L34）删除上下文关键字 `expr`，从 `R14 附录 A.7`（L373）删除 `"@spin" , "expr" , Block` 产生式，同步从 `compiler/src/grammar/ebnf_sync.ts:96` `CONTEXTUAL_LITERAL_WHITELIST` 删除 `"expr"`；
   - `compiler/src/syntax/spin_meta/index.ts` 在 `parseSpinExpr` 命中 `@spin expr` 时调用 `p.noteParseError` 发射清晰 `E0105`（提示 `@spin expr` 已退役、改用 `const { ... }`，消费后续 `{ ... }` 防级联并返回 `ErrorExpr`）；
   - 从 `surface_ast.ts` / `core/ast.ts` 的 `SpinExpr.form` 中移除 `"expr"`（改为 `"if" | "for"`）；
   - 同步清理 `R01 §2.6`（L120–122）、`R01 §7`（L425）、`R03 §2.2`（L416）、`R16`（L40，`@spin` 保留名行，同步跑 `attr-sync`）。
2. **新增顶层 `TopSpinIf` 与语句/表达式 `SpinIfExpr`（含 `else @spin if` 链），以及延迟门禁形态解析**：
   - `R14 附录 A` 更新：
     - `FnHeader`（L191）：`[ Visibility ] , [ "async" | "iter" | "const" ] , "fn" , ...`（`PARTIAL_DEFERRED_PRODUCTIONS` 补充 `"const"` deferred 至 `S3-Spin-3`）；
     - `PrimaryExpr`（L328）新增 `| ConstBlockExpr`，新增产生式 `ConstBlockExpr = "const" , Block ;`（入 `WHOLE_DEFERRED_PRODUCTIONS`）；
     - A.7 更新为：
       - `SpinDecl = TopSpinIf | [ AttributeList ] , [ Visibility ] , "@spin" , "fn" , Ident , [ TypeParams ] , "(" , [ ParamList ] , ")" , [ "->" , ReturnSpec ] , { ContractClause } , Block ;`（`PARTIAL_DEFERRED_PRODUCTIONS`：`@spin fn` deferred 至 `S3-Spin-4`）；
       - `TopSpinIf = "@spin" , "if" , Expr , TopDeclBlock , [ "else" , ( TopSpinIf | TopDeclBlock ) ] ;`
       - `TopDeclBlock = "{" , { ImportDecl | TopLevelDecl } , "}" ;`
       - `SpinExpr = SpinIfExpr | "@spin" , "for" , Ident , "in" , Expr , Block ;`（`PARTIAL_DEFERRED_PRODUCTIONS`：`@spin for` deferred 至 `S3-Spin-4`）；
       - `SpinIfExpr = "@spin" , "if" , Expr , Block , [ "else" , ( SpinIfExpr | Block ) ] ;`（`PARTIAL_DEFERRED_PRODUCTIONS`：`T is <Pred>` deferred 至 `S3-Spin-2`）。
   - **解析消歧方案**：
     - 顶层 `parseAtDecl(p, vis)` 修复签名接收 `vis: Visibility | null`（修 `p14a` 丢 `pub`/`pkg`）：
       - `p.peek(1).value === "spin"` 时调用 `parseSpinDecl(p, vis)`：
         - 后接 `if`：若 `vis !== null` 报 `E0105`（可见性应写在分支内声明上），按 `parseCondExpr()` 解析条件（抑制 `StructInit`）并解析 `TopDeclBlock`（循环调用顶层 `declParser` 直至 `}`，拒绝块内 `module` 声明）；`else` 后按前看 `p.at("@") && p.peek(1).value === "spin"` 递归解析 `TopSpinIf`，遇 `else if`（漏写 `@spin`）报针对性 `E0105`，否则解析 `TopDeclBlock`。
         - 后接 `fn`：解析 `SpinFnDecl`（保留 `vis`、`attrs`、可选 `typeParams`、`params`、可选 `ReturnSpec`、`contracts`、`body`）。
         - 后接 `dsl` 或其他词：报明确 `E0105`（`@spin dsl` 不在本版范围）。
       - 非 `spin` 时先 `parseAttributeList()` 再 `dispatchDecl(null)`，若结果为 `SpinFnDecl` 一并挂载 `attrs` 并 `checkAttributes`。
     - 表达式/语句位 `parseSpinExpr(p, at)`：
       - 后接 `if`：按 `parseCondExpr()` 解析条件并解析 `Block`；`else` 后若 `p.at("@") && p.peek(1).value === "spin"` 递归解析 `SpinIfExpr`（`elseBranch: Block | SpinExpr | null`），遇 `else if` 报针对性 `E0105`，否则解析 `Block`。
       - 后接 `for`：解析 `SpinExpr(form: "for")`（`S3-Spin-1` 不改 `lexer.ts`，`$` 词法留 `S3-Spin-4`）。
       - 后接 `expr`：报退役 `E0105` 并恢复块返回 `ErrorExpr`。
       - 后接 `dsl` / 其他：报 `E0105`。
     - `const fn`（顶层与 `impl` 成员）与 `const { ... }`（`PrimaryExpr`）：
       - `core_decl/index.ts` 在 `const` 处做 LL(2) 前看 `p.peek(1).value === "fn"` → 解析为 `FnDecl`（带可选 `isConst?: true`，零新 `TopDecl` 种类、不触碰 `builtins_ast.gen.ts`）；
       - `expr_core/index.ts` 在 `prattHooks.nud["const"]` 解析 `const Block` → `ConstBlockExpr`（`const` 是保留字且原本不在 `PrimaryExpr` 起始位，LL(1) 零歧义）。
     - `core_stmt/index.ts:55`：`AnnotatedStmt` 禁止附着 `SpinExpr`（与 `IfExpr` / `MatchExpr` 同口径报 `E0112`）。
   - **门禁规则（`E0109_DEFERRED_FEATURE_NOT_IN_MVP`）**：
     - `feature_gate`（通过 `spin_meta/index.ts` / `core_decl/index.ts` / `expr_core/index.ts` 的 `gate` 数组声明）：
       - `SpinFnDecl` → `E0109`（留待 `S3-Spin-4`）；
       - `SpinExpr` 且 `form === "for"` → `E0109`（留待 `S3-Spin-4`）；
       - `FnDecl` 且 `isConst === true` → `E0109`（留待 `S3-Spin-3`）；
       - `ConstBlockExpr` → `E0109`（留待 `S3-Spin-3`）；
     - 静态裁剪器（`sema/spin_prune.ts`）在被求值到的 `@spin if` 条件中命中：
       - `IsTestExpr`（第二类泛型谓词 `T is <Pred>`）→ `E0109`（留待 `S3-Spin-2`；被短路侧跳过不报）；
       - `spin.feature(...)` 调用 → `E0109`（按附录 E / F.1 #3 保持后置；被短路侧跳过不报）。
   - 运行 `grammar-sync`（同步三件套 `jenny_grammar.spec.ts` / `GRAMMAR_CHECKLIST.md` / `syntax/index.gen.ts`）与 `attr-sync`（同步 `attributes/registry.gen.ts`），同步更新 `production_probes.ts`、`coverage_table.ts` 与 `ast_printer.ts`。

#### B. 单源目标配置（`compiler/src/sema/target_config.ts`，中立 `sema/` 层）

- 新建纯数据模块 `compiler/src/sema/target_config.ts`（零 `verify/` 依赖、零模块级可变状态，登记进 `tools/lower_import_guard.ts` 的 `LOWER_ALLOWED_SEMA_FILES` + `NEUTRAL_SEMA_GUARDED_FILES`，过 `E37` + `E43`）：
  ```ts
  export type SpinTargetOs = "linux" | "macos" | "windows" | "wasi" | "freestanding";
  export type SpinTargetArch = "x86_64" | "aarch64" | "riscv64" | "wasm32";
  export type SpinTargetEndian = "little" | "big";
  export type SpinProfile = "debug" | "release" | "test";
  export type SpinGcPolicy = "cyclic" | "rc_only" | "forbid"; // 严格复用 R13 §11 三档

  export interface TargetConfig {
    readonly targetOs: SpinTargetOs;
    readonly targetArch: SpinTargetArch;
    readonly targetPtrBytes: 4 | 8; // target_pointer_width === targetPtrBytes * 8，与 --target-bits 单源共用
    readonly targetEndian: SpinTargetEndian;
    readonly profile: SpinProfile;
    readonly gcPolicy: SpinGcPolicy; // 与 resolveEffectiveGcPolicy(pkg, gcOpts) 单源共用
  }

  export interface TargetConfigOverrides {
    readonly targetOs?: SpinTargetOs;
    readonly targetArch?: SpinTargetArch;
    readonly targetPtrBytes?: 4 | 8;
    readonly targetEndian?: SpinTargetEndian;
    readonly profile?: SpinProfile;
    readonly targetTriple?: string;
    readonly gcOpts?: GcPolicyOptions;
  }
  ```
- **唯一推导函数 `resolveTargetConfig(overrides, rootBuildGcPolicy?)`**：
  - `targetTriple`（若给出）先解析默认 `(targetOs, targetArch, targetPtrBytes, targetEndian)`；显式 `--target-bits` 若与三元组位宽冲突（如 `--target=wasm32-wasi --target-bits=64`）在 CLI 入口直接报错退出码 1；
  - 未显式覆盖时按宿主推导：`process.platform` → `linux`/`macos`/`windows`、`process.arch` → `x86_64`/`aarch64`/`riscv64`、`os.endianness()` → `little`/`big`、`targetPtrBytes = 8`、`profile = "debug"`（`--release` 置 `"release"`、`jenny test` 默认 `"test"`）；
  - `gcPolicy` 严格按唯一优先级 `overrides.gcOpts?.gcPolicy ?? rootBuildGcPolicy ?? "cyclic"`（与 `verify/gc/gc_policy.ts:resolveEffectiveGcPolicy` 共享同一判据）。
- **CLI 与编程 API 透传（零全局状态）**：
  - `jenny_cli.ts` 新增统一解析器 `parseTargetCliArgs`（复用于 `check` / `run` / `build` / `test`）：保留现有 `--target-bits=<32|64>`、`--gc-policy=<cyclic|rc_only|forbid>`、`--target=<triple>`、`--release`，新增细粒度覆盖参数 `--target-os=<...>`、`--target-arch=<...>`、`--target-endian=<little|big>`、`--profile=<debug|release|test>`（非法取值即刻参数报错，不静默回退）；同步更新 CLI `usage` 帮助文案；
  - `check_file.ts`（`runFrontendCore` / `frontendRun` / `checkFile` / `frontendRunAll` / `prepareCheckedCoreProgram`）、`module/package.ts`（`loadPackage`）、`sema/check.ts`（`checkModule` / `checkModuleReport`）、`backend/js/run.ts`（`parseSource` / `dependencyInputs`）均以可选参数 `targetConfig` / `targetOverrides` 向下透传（兼容所有既有调用方默认缺省值）。

#### C. 第一类静态/平台 `@spin if` 预解析裁剪器（`compiler/src/sema/spin_prune.ts`，中立 `sema/` 层）

- **精确落点与多文件模块图交互（必答 #3）**：
  1. **`.jni` 蓝图禁令**：在任何 `.jni` 文件（含 `jenny_decl` 与 `jenny_test`）中，凡出现顶层 `SpinIfDecl` 或表达式/语句位 `SpinExpr(form === "if")`，一律发射 `E0105_JNI_PARSE_ERROR`（不裁剪、阻断后续语义防级联）；在 `check_file.ts`、`module/package.ts:parseRawModuleFile` 与 `sema/check.ts` 共用同一函数 `checkSpinIfInBlueprint(file)`。
  2. **`module/package.ts:loadPackage(entryPath, targetOverrides?)`**：
     - 在 `loadOne(rootDir, true)` 读完根包 `Tapestry.toml` 后、解析任何 `.jn` 源码之前，立即计算出本包唯一的 `effectiveTarget = resolveTargetConfig(targetOverrides, rootBuild?.gcPolicy)`；
     - 在 `parseRawModuleFile(path, effectiveTarget, pairedBpItems?)` 中：所有分支先完整过 `lex` + `parseTokens`（未选中分支语法错误照常报 `E0105`，守 `p07d`）；解析干净的 `.jn` 在返回前立即运行 `pruneSpinModule(file, effectiveTarget, pairedBpItems)`；
     - 由此，**裁剪严格发生在 `mergePairedAst`、`scanEdges`、`checkModuleGraph`、`collectImportedModules` 与 `resolveModule` 之前**：
       - 顶层 `@spin if` 被选中分支内的 `import`、`import c`、`pub fn`、`struct`、`enum`、`trait`、`impl`、`const`、`type`、`static`（含嵌套 `@spin if`）透明展平并入 `file.items`；
       - 未选中顶层分支里的 `import nonexistent_win_mod` 或 `import c "windows.h" as win` 在 `scanEdges` 运行前已被完全移除——**模块图/依赖加载器绝不会尝试解析该未选中分支的 `import`，不触发 `mountStd()`，也不产生 `E0347` / `E0502` / `E0504` / `E0505`**；
       - 选中分支内的 `pub fn` / `impl` 也能正常进入 `mergePairedAst` 与 `.jni` 签名/契约合并。
  3. **`check_file.ts:runFrontendCore`**：
     - 在 `runSema === true` 时：先 `loadPackage(file, targetOverrides)` 得到 `effectiveTarget`，对 `currentFileAsts` 与 `siblingFileAsts` 的 `.jn` 段（解析干净后）先运行 `pruneSpinModule(ast, effectiveTarget, jniBlueprintFileAsts)`，**再**对裁剪后的 AST 运行 `featureGate`（确保死分支内的 deferred 构造不误报 `E0109`，而活跃分支及顶层 `@spin fn`/`@spin for`/`const fn`/`const {}` 照常报 `E0109`）、`checkMissingImpls`（`E0104`）、`checkMissingEnsures`（`E0108`）与 `checkModuleReport`；
     - 在 `runSema === false`（`jenny parse`）时：不做目标依赖裁剪，仅跑词法、解析与 `featureGate`（保持 `c1_gate` 纯语法测试口径）。
  4. **`sema/check.ts:checkModuleReport`**：
     - 为直调 `checkModule(file)` 的工具（`spec_audit` / `formal_diff` / `k0_axiom_examples` / `corpus.ts`）提供幂等兜底：若 `file` 仍含 `SpinIfDecl` 或 `SpinExpr(form === "if")`，在 `coreOf(file)` 与 `resolveModule` 之前执行同一 `pruneSpinModule`；将其诊断并入 `rawDiags`，若含 `E0109` 置 `moduleGated = true`（确保 `ty_coverage` 绝不触发 `TyCoverageError`）。
  5. **`jenny run --backend=js`（`jenny_cli.ts` + `backend/js/run.ts`）与 C99（`prepareCheckedCoreProgram`）**：
     - `collectRunFiles(file, targetOverrides)`、`parseSource(text, file, effectiveTarget)`、`dependencyInputs(file, effectiveTarget)` 共享同一 `effectiveTarget` 与 `pruneSpinModule`；`prepareCheckedCoreProgram` 将已裁剪的 `extra.jnFileAsts` 传给 `generateC99Program`；两后端看到 100% 相同的已裁剪 AST，零新运行期节点。
- **条件求值与短路部分求值规则（`sema/spin_prune.ts`）**：
  - 支持原子：布尔字面量 `true`/`false`、整型字面量（委托 `sema/const_eval.ts:intLitValue`）、字符串字面量、`spin.*` 6 个只读属性、内建标量常量（委托 `sema/const_eval.ts:evalBuiltinIntConst`）、同模块无条件顶层 `const`（含配对 `.jni` 顶层 `const` 及前序顶层 `@spin if` 展出的 `const`，带 `visiting` 环检测报 `E0342`）；
  - 函数体内跟踪词法局部变量名集合（形参、`val`/`var`/模式绑定）：若 `@spin if` 条件引用局部运行期变量名，直接报 `E0344`（禁止穿透同名模块 `const`）；
  - 运算符：一元 `!`（bool）、`-`/`~`（int，委托 `evalConstIntUnary`）；二元 `&&`/`||`（**严格短路部分求值**：`false && X => false`、`true || X => true`，未求值侧 `X` 不报错、不触发 `E0109`）、`==`/`!=`、`</<=/>/>=`、整型 `+ - * / % & | ^ << >>`（委托 `evalConstIntBinary`）与括号分组 `GroupExpr`；
  - 封闭值集校验：任一侧为 `spin.{target_os,target_arch,target_endian,profile,gc_policy}` 且另一侧求值为字符串字面量时，若不在对应封闭集合内（如 `spin.gc_policy == "tracing"`、`spin.target_os == "solaris"`），立即报 **`E0344_NON_CONST_EXPR`**；未知 `spin.<unknown>` 报 **`E0344_NON_CONST_EXPR`**；条件非 `bool` 或运算数类型不匹配报 **`E0345_TYPE_MISMATCH`**；
  - 遇到错误或 `E0109` 时，将对应节点替换为 `ErrorExpr`（表达式位）或空列表（顶层位 / 语句位），绝不让未求值的 `SpinIfDecl` / `SpinExpr(form === "if")` 流入下游。
- **裁剪结果 AST 规约（零新运行期节点）**：
  - 顶层 `SpinIfDecl`：选中分支的 `TopDecl[]` 递归裁剪后透明展平进 `file.items`（条件为 `false` 且无 `else` 展为 `[]`）；
  - **上下文跟踪 `inValuePos: boolean`**：
    - `FnDecl.body`、`BlueprintTestBlock.body`、`WhileStmt.body`、`ForStmt.body`、`GuardStmt.elseBlock`、`MaskStmt.body`、`UncheckStmt.body`、`RcheckStmt.body`、多行 `ClosureExpr.body`（`Block`）为**语句上下文**（`inValuePos = false`）；
    - `IfExpr` / `MatchArm` / `CatchExpr` / `SpinExpr` 的块体继承外层 `inValuePos`；其余表达式子位置（`ValStmt.value`、`VarStmt.value`、`AssignStmt.value`、`ReturnStmt.value`、`CallArg.value`、`BinaryExpr` 等）为**值上下文**（`inValuePos = true`）；
  - **值位置强制 `else`**：`inValuePos === true` 时，先检查整条 `SpinIfExpr` 链末尾是否带 `else { ... }`——即使首条条件恒 `true`，缺 `else` 一律报 **`E0345_TYPE_MISMATCH`**（与 `if` 值位缺 `else` 同码）；
  - **AST 替换**：
    - 值位置选中块若 `stmts.length === 0 && tail !== null`：直接替换为 `tail`（保证 `const` / `[N]T` 与字面量期望下推完全透明）；
    - 值位置选中块含语句或无尾值（`stmts.length > 0 || tail === null`）：包装为 `MatchExpr(LiteralExpr(true), [MatchArm(PatternWildcard, null, prunedBlock)])`（守恒块级词法作用域、LIFO 析构、发散 `never` / 空块 `void` 与期望下推）；
    - 语句位置选中块若为空（`false` 无 `else` 或选中 `{}`）：删除该语句（若在 `block.tail` 则置 `tail = null`）；否则规范化为 `ExprStmt(MatchExpr(LiteralExpr(true), [MatchArm(PatternWildcard, null, prunedBlock)]))` 放入 `stmts`（完整守恒块级作用域、`p02` `E0336` 显式 return、`p15` 所有权 `E0201` 与双后端等价）。

#### D. 规范专章 `R19` 落卷与现行规范同步

1. 新建 `docs/design/specs/reference/19_comptime_and_spin.md`（`R19`），内容完整覆盖：
   - §1 定位与分层路线（四类能力职责切分表、与 `const` / 普通泛型 / `.spun/` 边界，同步修正附录 E 文末 3 条 Minor）；
   - §2 第一类静态与平台 `@spin if`（顶层声明位透明分组、语句/表达式位规则、值位强制 `else`、`.jni` 禁令、全分支语法检查、`resolver` 前裁剪与短路部分求值）；
   - §3 `spin.*` 封闭目标与策略属性表（6 项属性、封闭值集、与 `--target-bits` / `R13 §11` `gc_policy` 同源、非法值 `E0344`、`spin.feature` 门禁状态 `E0109`）；
   - §4 后续切片演进与当前 `E0109` 门禁边界（`T is <10 谓词>`、`const fn` / `const {}`、`@spin fn<T>` / `@spin for` / `@spin error` / `.spun/`，零 `TODO`/未决标记，仅引用 `R15` 已登记码，确保 `spec_audit` D1–D5 全 0）；
2. 登记 `R19` 至 [`docs/design/specs/README.md`](../../design/specs/README.md) §2 与 `compiler/tools/spec_audit_lib.ts:20` `ZERO_DEBT_VOLUMES`；
3. 同批更新现行规范卷：
   - `R01 §2.6`（L120–122）与 `R01 §7`（L425）：改指 `R19` 并删除 `@spin expr`；
   - `R03 §2.2`（L416）：改指 `R19` 并删除 `@spin expr`；
   - `R05 §2.1`：补充 `.jni` 蓝图（含 `jenny_decl` / `jenny_test`）禁止编写 `@spin if` 并指 `R19`；
   - `R14`（§1.2 + 附录 A）：按 §1.1 A 同步并运行 `grammar-sync`；
   - `R16`（L40 `@spin` 保留名行）：改指 `R19` / `R14 附录 A` 并删 `@spin expr`，运行 `attr-sync`；
   - `docs/design/specs/tests/regression_catalog.md`：补齐本切片新增正反例映射（保持 `regress --catalog` 一致）；
   - **不改 `R15`**（严格遵照交接单 §2.3 #2 不预占新诊断码）。

#### E. 测试与台账闭环

- 新增正式双后端（`jrt` ↔ `C99` 64 位 & `--target-bits=32`）差分与前端回归测试（覆盖 `p01`、`p02`、`p02b`、`p07`、`p07b`、`p07c`、`p07d`、`p13`、`p14a`、`p15`、顶层条件 `import` 裁剪、`.jni`/`.jn` 配对顶层 `@spin if` 实现、值位置缺 `else` 拒绝、嵌套 `else @spin if`、`spin.gc_policy` 合法与非法值、`spin.target_pointer_width == 32/64` 双字长 `E50` 差分、短路部分求值、未选中分支语法错误 `E0105`、同模块/配对 `.jni` `const` 与局部遮蔽拒绝、以及 `T is`/`@spin fn`/`@spin fn<T>`/`@spin for`/`const fn`/`const {}`/`spin.feature` 全部报 `E0109`、退役 `@spin expr` 报 `E0105`）；
- 本批次新种子 fuzz：按 `docs/orchestrator/batches/B-20261211-s3-spin-1/fuzz_seeds.json` 号段 `[1008089000, 1008090000)` 规划取 **`1008089000`**（已核对全局 `docs/tests/fuzz_seeds.json` 历史与分配列表及本批次 `allocations: []` 均未占用），在 `IMPLEMENTING` 阶段运行 `node tools/fuzz.ts --n 3000 --seed 1008089000 --show 0` 并追加登记到本批次 `fuzz_seeds.json`（不改全局 `docs/tests/fuzz_seeds.json`）；
- 关闭 `docs/ledger/compiler.md` 中 `D166` 与 `D241`（按状态轨迹规则标“待独立验收”）。

### 1.2 不改什么（严格边界与防撞核查，必答 #6）

- ❌ **不实现**第二类普通泛型 `@spin if T is <10 谓词>` 与 `JnTypeDict.pred_mask`（留 `S3-Spin-2`，本单报 `E0109`）；
- ❌ **不实现** `const fn` / `const { ... }` 求值与 `ConstEval` 升级（留 `S3-Spin-3`，本单报 `E0109`）；
- ❌ **不实现** `@spin fn<T>`、`@spin for $k`、`@spin error`、`$` 词法与 `.spun/` 两阶段管线（留 `S3-Spin-4`，本单 `@spin fn`/`@spin for` 报 `E0109`，`$` 保持词法 `E0105`）；
- ❌ **不实现** `spin.feature(...)` 与 `Tapestry.toml [features]`（本单报 `E0109`）；
- ❌ **不修改 `R15`**（不预占新诊断码）；
- ❌ **不修改 `Tapestry.toml [ffi]` 悬空诊断 `E0514`** 逻辑；
- ❌ **并发防撞禁区（零触碰）**：严禁修改 `library/builtin/*.jni`、`formal/`、`compiler/runtime/jrt.ts`、`runtime/c99/`、`library/std/slice/*.jn`（同时因 `FnDecl.isConst?: boolean` 为可选属性，也不触碰 `builtins_ast.gen.ts` / `builtins.gen.ts`）。

---

## 2. 流水线逐阶段核对与平行状态表确认

对照 `docs/rules/compiler_architecture_guide.md` §1 六阶段流水线逐阶段核查，确认**零新增平行状态表、零新增模块级可变全局状态（`E37` 安全）、零 `verify/` 反向依赖（`E43` 安全）**：

| 流水线阶段 | 消费点 / 交互 | 是否新增平行表或全局状态 |
| :--- | :--- | :--- |
| 1. 前端解析与门禁（`frontend/`、`syntax/`、`check_file.ts`） | 解析 `SpinIfDecl` / `SpinIfExpr`（含 `else @spin if`）/ `SpinFnDecl`（保 `vis`/`typeParams`）/ `FnDecl(isConst)` / `ConstBlockExpr`；退役 `@spin expr`；`check` 路径先裁剪再跑 `featureGate` | 否；`TargetConfig` 纯参数传递 |
| 2. 预解析静态裁剪与包装载（`sema/target_config.ts`、`sema/spin_prune.ts`、`module/package.ts`、`core/lower.ts`） | 唯一 `TargetConfig` 单源；在 `mergePairedAst` / `scanEdges` / `coreOf` / `resolveModule` 前裁剪全部第一类 `@spin if`；整型常量折叠复用 `sema/const_eval.ts` 单一原语 | 否；`spin_prune.ts` 与 `target_config.ts` 零模块级可变状态，纯不可变变换 |
| 3. 名字解析（`resolve/resolver.ts`） | 接收已裁剪 Core AST；`walkTop` / `collectTop` 对残余 `SpinIfDecl` 失败关闭，不引入平行作用域表 | 否 |
| 4. 静态验证层（`verify/decl_check/`、`verify/borrow_cfg/`、`verify/ownership/`、`verify/ffi/`、`verify/gc/`、`verify/ty_coverage.ts`） | 接收已裁剪 AST；`SpinExpr.elseBranch`（`Block \| SpinExpr \| null`）与 `ConstBlockExpr` 补齐所有穷举分派；`moduleGated` 并入裁剪期 `E0109` 诊断彻底根治 `D241` | 否；`gcPolicy` 与 `verify/gc/gc_policy.ts` 同源 |
| 5. 共用降级层（`backend/lower/`） | 接收已裁剪 AST；`mono` / `cleanup` / `gc_roots` / `gc_guards` 补齐 `SpinExpr.elseBranch` 递归与 `ConstBlockExpr` 失败关闭 | 否；`targetPtrBytes` 与 `TargetConfig` 同源 |
| 6. 双后端（`backend/js/`、`backend/c99/`） | `jrt` 入口（`parseSource`/`dependencyInputs`）与 C99 入口（`prepareCheckedCoreProgram`）共享同一已裁剪 AST；`c99/context.ts` 与 `c99/emit_expr.ts` 对未裁剪 `SpinIfDecl`/`SpinExpr`/`ConstBlockExpr` 显式抛 `C99UnsupportedError`；零新运行期节点 | 否 |

---

## 3. 全仓 AST 消费点与触点矩阵（附 `rg` 检索口径）

### 3.1 检索命令与范围（便于验收线在导出副本同口径复核）

1. `@spin` AST 与语法：`rg -n "SpinDecl|SpinExpr|SpinFnDecl|@spin" compiler/src compiler/tools compiler/tests`
2. 穷举 `Expr` 分派：`rg -n 'case "AwaitExpr"|case "TypeQueryExpr"' compiler/src`
3. 穷举 `TopDecl` 分派：`rg -n 'case "SpinFnDecl"|case "StaticDecl"' compiler/src`
4. `FnDecl` 构造点（校验可选字段 `isConst?: boolean`）：`rg -n 'kind:\s*"FnDecl"' compiler/src compiler/tests`
5. 目标配置与策略链路：`rg -n "targetBits|target_bits|target-bits|gcPolicy|gc_policy|gc-policy|TargetConfig" compiler/src compiler/tools`
6. 规范与语料中 `@spin` / `const fn` / `const {`：`rg -l "@spin|\bconst\s+fn\b|\bconst\s*\{" --glob '*.jn' --glob '*.jni' --glob '!docs/design/archive/**' --glob '!**/perf_probes/**' --glob '!**/node_modules/**' .`

### 3.2 命中文件逐项触点矩阵（全部命中文件，含“不改”项与理由）

| 文件 | 处置 | 理由 / 具体改动 |
| :--- | :---: | :--- |
| `compiler/src/frontend/surface_ast.ts` | **改** | 新增 `SpinIfDecl`、`ConstBlockExpr`；`SpinExpr` 改为 `form: "if" \| "for"`、`elseBranch: Block \| SpinExpr \| null`、`forVar?: string`；`SpinFnDecl` 补 `attrs`/`vis`/`typeParams`/`ret: ReturnSpec \| null`/`contracts`；`FnDecl` 补可选 `isConst?: boolean` |
| `compiler/src/core/ast.ts` | **改** | 与 `surface_ast.ts` 同步核心 AST 定义（零拷贝映射）；`NON_CHILD_KEYS` 核对无需新增 |
| `compiler/src/syntax/spin_meta/index.ts` | **改** | 修复 `parseAtDecl(p, vis)` 丢 `vis`；解析 `SpinIfDecl`、`SpinIfExpr`（含 `else @spin if`）、`SpinFnDecl`（含 `<T>`/契约）、`SpinExpr(form: "for")`；退役 `@spin expr` 报清晰 `E0105`；补 `gate` 规则拦 `SpinFnDecl` 与 `SpinExpr(form: "for")` |
| `compiler/src/syntax/core_decl/index.ts` | **改** | `const` 声明与 `impl` 成员位 LL(2) 识别 `const fn`（置 `isConst: true`）并加 `gate` 规则报 `E0109` |
| `compiler/src/syntax/expr_core/index.ts` | **改** | `prattHooks.nud["const"]` 解析 `ConstBlockExpr`（`const Block`），加 `covers` 与 `gate` 规则报 `E0109` |
| `compiler/src/syntax/core_stmt/index.ts` | **改** | L55 `AnnotatedStmt` 禁止附着 `SpinExpr`（同 `IfExpr`/`MatchExpr` 报 `E0112`） |
| `compiler/src/frontend/rd_parser.ts` | **改** | `parseFnDecl` 支持可选 `isConst` 参数；`parseTopDeclItem` 供 `TopDeclBlock` 复用（拒绝块内 `module`） |
| `compiler/src/frontend/ast_printer.ts` | **改** | 打印 `SpinIfDecl`、`SpinIfExpr`（含 `else @spin if`）、`SpinExpr(form: "for")`、`SpinFnDecl`（含 `vis`/`typeParams`）、`FnDecl(isConst)`、`ConstBlockExpr`；删除 `@spin expr` 分支 |
| `compiler/src/grammar/ebnf_sync.ts` | **改** | `CONTEXTUAL_LITERAL_WHITELIST` 删 `"expr"`；`WHOLE_DEFERRED_PRODUCTIONS` 增 `ConstBlockExpr`；`PARTIAL_DEFERRED_PRODUCTIONS` 更新 `FnHeader` 并增 `SpinDecl`/`SpinExpr`/`SpinIfExpr` |
| `compiler/src/grammar/production_probes.ts` | **改** | 增 `TopSpinIf`、`TopDeclBlock`、`SpinIfExpr`、`ConstBlockExpr` 探针，更新 `SpinDecl` |
| `compiler/src/grammar/jenny_grammar.spec.ts`、`compiler/GRAMMAR_CHECKLIST.md`、`compiler/src/syntax/index.gen.ts` | **生成** | 由 `node src/jenny.ts grammar-sync` 自动生成，严禁手改 |
| `compiler/src/attributes/registry.gen.ts` | **生成** | 同步 `R16` `@spin` 行后由 `node src/jenny.ts attr-sync` 自动生成 |
| `compiler/src/sema/target_config.ts` | **新建** | 单源 `TargetConfig`、`TargetConfigOverrides`、封闭值集常量、三元组解析与 `resolveTargetConfig` |
| `compiler/src/sema/spin_prune.ts` | **新建** | `.jni` `@spin if` 禁令校验、`resolver` 前静态/平台 `@spin if` 求值（短路部分求值 + 封闭值集校验 + 局部名防穿透 + 委托 `const_eval.ts`）与 AST 裁剪 |
| `compiler/src/module/package.ts` | **改** | `loadPackage(entryPath, targetOverrides?)` 在读根 `Tapestry.toml` 后算唯一 `effectiveTarget`，`parseRawModuleFile` 先校验 `.jni` 禁令 / 裁剪 `.jn` 再进 `mergePairedAst` 与 `scanEdges`；透传依赖模块 `spinDiags` |
| `compiler/src/check_file.ts` | **改** | `runFrontendCore` / `frontendRun` / `checkFile` / `frontendRunAll` / `prepareCheckedCoreProgram` 透传 `targetOverrides`；`check` 路径先裁剪 `.jn` 再跑 `featureGate` / `checkMissingImpls` / `checkMissingEnsures` / `checkModuleReport` |
| `compiler/src/sema/check.ts` | **改** | `checkModule` / `checkModuleReport` 透传 `targetOverrides`，幂等调用 `checkSpinIfInBlueprint` / `pruneSpinModule`，将 `E0109` 裁剪诊断并入 `moduleGated` |
| `compiler/src/jenny_cli.ts` | **改** | 统一解析 `--target` / `--target-bits` / `--target-os` / `--target-arch` / `--target-endian` / `--profile` / `--gc-policy`；接入 `check`/`run`/`build`/`test` 与 `collectRunFiles`；同步更新帮助文案 |
| `compiler/src/backend/js/run.ts` | **改** | `parseSource` / `dependencyInputs` 接受可选 `targetConfig` 并在生成 JS 前执行同一 `pruneSpinModule` |
| `compiler/src/resolve/resolver.ts` | **改** | `walkTop` / `collectTop` 处理 `SpinIfDecl`（防御性跳过/不产生假未声明）；`walkExpr` 补 `ConstBlockExpr` 与 `SpinExpr.elseBranch` |
| `compiler/src/sema/type_subst.ts` | **改** | L1816 `SpinExpr.elseBranch` 兼容 `Block \| SpinExpr`；补 `ConstBlockExpr` |
| `compiler/src/verify/decl_check/type_utils.ts` | **改** | L80 `EXPR_KINDS` 补 `"ConstBlockExpr"` |
| `compiler/src/verify/decl_check/synth.ts` | **改** | L196 `bindsOwnScope`、L959 `synthRaw` 补 `"ConstBlockExpr"`（返回 `null`） |
| `compiler/src/verify/decl_check/check.ts` | **改** | `checkRulesAt` 补 `ConstBlockExpr`（门禁态跳过不报假错） |
| `compiler/src/verify/decl_check/decl_rules.ts` | **不改** | L825 `SpinFnDecl` 已存在且由 `feature_gate` 拦截；`SpinIfDecl` 在 `resolveModule` 前已裁剪 |
| `compiler/src/verify/borrow_cfg/build.ts` | **改** | L1016 `SpinExpr.elseBranch` 兼容 `Block \| SpinExpr`；补 `ConstBlockExpr` → `opaque` |
| `compiler/src/verify/ffi/unsafe_boundary.ts` | **改** | L533 `SpinExpr.elseBranch` 兼容 `Block \| SpinExpr`；补 `ConstBlockExpr` |
| `compiler/src/backend/lower/mono.ts` | **改** | L2130 `SpinExpr.elseBranch` 兼容 `Block \| SpinExpr`；补 `ConstBlockExpr` |
| `compiler/src/backend/lower/cleanup.ts` | **改** | L238 / L1038 补 `ConstBlockExpr` 显式抛 `CLEANUP_UNSUPPORTED_EXPR`（失败关闭） |
| `compiler/src/backend/lower/gc_roots.ts` | **改** | L550 / L1153 `SpinExpr.elseBranch` 兼容 `Block \| SpinExpr`；补 `ConstBlockExpr` |
| `compiler/src/backend/lower/gc_guards.ts` | **改** | L483 / L1744 `SpinExpr.elseBranch` 兼容 `Block \| SpinExpr`；补 `ConstBlockExpr` |
| `compiler/src/backend/js/arena_elide.ts` | **改** | L1336 / L2128 若为穷举 `Expr` switch 则补 `ConstBlockExpr`（按保守不消检） |
| `compiler/src/backend/js/gen.ts` | **不改** | L2909 构造 `FnDecl` 无需写可选 `isConst`；`expr()` 的 `default` 已对未支持节点抛 `Unsupported`；所有合法第一类 `@spin if` 在到达 `gen.ts` 前已裁剪 |
| `compiler/src/backend/c99/context.ts` | **改** | L742 旁增 `case "SpinIfDecl"` 显式抛 `C99UnsupportedError`（未裁剪防御性失败关闭）；L1007 构造 `FnDecl` 无需写可选 `isConst` |
| `compiler/src/backend/c99/emit_expr.ts` | **改** | L327 旁增 `case "ConstBlockExpr"` 显式抛 `C99UnsupportedError`（失败关闭） |
| `compiler/src/core/safe_scope.ts` | **不改** | L164 仅在 `SpinFnDecl` 上收集 `@safe`；`SpinIfDecl` 在语义前已裁剪 |
| `compiler/src/sema/const_eval.ts` | **不改** | L433 已有 `default` 失败关闭；`spin_prune.ts` 直接复用其导出的整型原语 |
| `compiler/src/sema/builtins_ast.gen.ts` | **不改** | `FnDecl.isConst?: boolean` 为可选属性，内建蓝图零变更（守防撞禁区） |
| `compiler/src/sema/predicates.ts`、`resolve/module_paths.ts`、`verify/gc/gc_cycle_graph.ts`、`verify/decl_check/ctfe.ts`、`verify/decl_check/patterns.ts` | **不改** | 已有 `default` 或仅消费普通声明/常量表达式，不因新增可选 `isConst` 或已裁剪 `SpinIfDecl` 受影响 |
| `compiler/tools/lower_import_guard.ts` | **改** | `LOWER_ALLOWED_SEMA_FILES` 与 `NEUTRAL_SEMA_GUARDED_FILES` 登记 `src/sema/target_config.ts` 与 `src/sema/spin_prune.ts` |
| `compiler/tools/spec_audit_lib.ts` | **改** | `ZERO_DEBT_VOLUMES` 加入 `docs/design/specs/reference/19_comptime_and_spin.md` |
| `compiler/tests/parser/coverage_table.ts` | **改** | L155–156 删除 `@spin expr`，更新 `SpinDecl`/`SpinExpr` 并新增 `TopSpinIf`/`TopDeclBlock`/`SpinIfExpr`/`ConstBlockExpr` 样例 |
| `compiler/tests/lower/c99_abi_lower_tests.ts` | **改** | L1033 将已退役 `form: "expr"` 改为 `form: "if"`（保留 FC-10 `CLEANUP_UNSUPPORTED_EXPR` 失败关闭测试） |
| `compiler/tests/c1_gate/run_tests.ts` | **改** | 在 ③ 门禁反例中补充 `@spin fn` / `@spin for` / `const fn` / `const {}` 报 `E0109`，补充退役 `@spin expr` 报 `E0105` 迁移断言 |
| `compiler/tests/c99/` & `compiler/tools/c99_diff.ts` | **改** | 新增 `S3-Spin-1` 全维度双后端（`jrt` ↔ `C99` 64 位 & 32 位）差分与前后端回归测试 |
| `compiler/tests/sema/solver_tests.ts`、`compiler/tests/c99/p1a_lower_tests.ts` | **不改** | 仅构造普通 `FnDecl`，`isConst?: boolean` 可选无破坏 |
| `compiler/tools/fuzz.ts`、`compiler/src/backend/lower/index.ts`、`compiler/src/backend/c99/emit_stmt.ts` | **不改** | 继续消费解析后的 `gcPolicy` / `targetPtrBytes`，与 `TargetConfig` 保持单源一致 |

---

## 4. 必做失败关闭防线清单（Fail-Closed Checklist，按 AST 消费点系统清点）

| 编号 | 消费点 / 场景 | 失败关闭动作（诊断码或内部断言） |
| :--- | :--- | :--- |
| **FC-1** | 解析期遇到退役写法 `@spin expr { ... }` | `spin_meta/index.ts` 报 `E0105_JN_PARSE_ERROR` / `E0105_JNI_PARSE_ERROR`（文案明确引导改用 `const { ... }`），吞掉块体返回 `ErrorExpr` 防级联 |
| **FC-2** | 解析期遇到 `@spin` 后未知词（含 `@spin dsl`）、`else if` 漏写 `@spin`、顶层 `pub @spin if`、`TopDeclBlock` 内写 `module` | `spin_meta/index.ts` 全部报 `E0105`，不静默丢弃或穿透 |
| **FC-3** | 解析期 `pub`/`pkg` + `@spin fn`（含泛型 `<T>` / 契约） | `parseAtDecl(p, vis)` 完整保留 `vis`，不静默丢弃；随后由 `feature_gate` 报 `E0109` |
| **FC-4** | 未选中分支含词法/语法错误（`p07d`） | 裁剪发生在解析之后，所有分支 100% 经过 `lex` + `parseTokens`，死分支语法错误必报 `E0105` |
| **FC-5** | `.jni` 蓝图任何位置（`jenny_decl` 或 `jenny_test`）出现顶层 `SpinIfDecl` 或语句/表达式位 `SpinExpr(form: "if")`（`p13`） | `checkSpinIfInBlueprint` 报 `E0105_JNI_PARSE_ERROR`（`check_file` / `package.ts` / `sema/check.ts` 三入口统一调用），阻断语义 |
| **FC-6** | 未开放元编程形态：`@spin fn` / `@spin fn<T>`、`@spin for`、`const fn`、`const { ... }`、被求值侧 `@spin if T is <Pred>`、被求值侧 `spin.feature(...)` | 一律报 `E0109_DEFERRED_FEATURE_NOT_IN_MVP`；`sema/check.ts` 将裁剪期 `E0109` 并入 `moduleGated`，杜绝触发 `TyCoverageError` ICE 或 `E0347` 假错 |
| **FC-7** | 布尔短路部分求值：`false && <rhs>` / `true || <rhs>` | 严格先求值左侧，若已短路则直接返回结果、**不求值**右侧（右侧含 `T is ...` / `spin.feature(...)` / 非本平台项不报错，仍须语法合法）；若左侧未短路则必求值右侧并要求其为 `bool`（非 `bool` 报 `E0345`） |
| **FC-8** | `spin.<unknown>` 未知属性名，或 `spin.{target_os,target_arch,target_endian,profile,gc_policy}` 与封闭集合外字符串字面量比较（如 `spin.gc_policy == "tracing"`） | `spin_prune.ts` 报 `E0344_NON_CONST_EXPR`，绝不静默返回 `false` 或放行 |
| **FC-9** | `@spin if` 条件含运行期局部变量/形参（含遮蔽同名模块 `const`）、未声明/跨模块名、非常量调用、整数除零/溢出、或常量求值环 | 运行期/未声明/溢出报 `E0344_NON_CONST_EXPR`；常量环报 `E0342_CYCLIC_TYPE_OR_CONST`；条件非 `bool` 或运算数类型不符报 `E0345_TYPE_MISMATCH` |
| **FC-10** | 值位置 `@spin if` 缺少 `else`（含 `else @spin if` 链末端缺 `else`），即使首条件恒为 `true` | `spin_prune.ts` 在求值条件前先按 `inValuePos === true` 校验链末端是否存在 `else` 块，缺失一律报 `E0345_TYPE_MISMATCH` |
| **FC-11** | 语句位置 `@spin if`（非块尾 `p02b`、`p15` 与块尾 `p02`）与多语句值位置 `@spin if` | 裁剪后 `SpinExpr(form: "if")` 100% 消除（单尾值展开为 `tail`，含语句/语句位包装为 `MatchExpr(true, [_ -> Block])`，空语句位删除），彻底消灭 `TyCoverageError` ICE（`D241`）；`p15` 准确流经 `ownership_checker` 报 `E0201` |
| **FC-12** | 顶层 `@spin if` 包裹 `import` / `import c` / `pub fn` 等声明 | 裁剪早于 `mergePairedAst` / `scanEdges` / `checkMissingImpls` / `resolveModule`：未选中分支的 `import nonexistent_win_mod` 绝不进入模块图；选中分支声明与 `.jni` 正常配对合并 |
| **FC-13** | CLI 目标参数非法或冲突（如 `--target-os=solaris`、`--target=wasm32-wasi --target-bits=64`、`--profile=prod`） | `jenny_cli.ts` 参数校验立即返回非 0 退出码并打印合法值集，绝不静默回退 |
| **FC-14** | 下游防御性失败关闭（`cleanup.ts`、`c99/context.ts`、`c99/emit_expr.ts`、`E37`、`E43`） | 若未裁剪 `SpinIfDecl` / `SpinExpr` / `ConstBlockExpr` 意外进入降级或 C99 后端，显式抛 `LowerUnsupportedError` / `C99UnsupportedError`；`target_config.ts` 与 `spin_prune.ts` 零模块级可变状态（`E37`）且入 `NEUTRAL_SEMA_GUARDED_FILES`（`E43`） |

---

## 5. 探针与双后端验证维度

1. **原 `P-30` 探针全转正式回归**：`p01`、`p02`、`p02b`、`p07`、`p07b`（跨平台死分支引用不存在模块）、`p07c`（顶层声明位）、`p07d`（死分支语法错 `E0105`）、`p13`（`.jni` 禁写）、`p14a`（`pub @spin fn` 保留 `vis` 且报 `E0109`）、`p15`（所有权 `E0201` 零 ICE）；
2. **多文件包与 `.jni`/`.jn` 配对**：
   - 未选中顶层分支含 `import nonexistent_win_mod`（有清单包 + 无清单单文件）均零错误；
   - 选中顶层分支含 `import real_dep` 正常解析调用；
   - `.jni` 声明 `pub fn sep() -> i32`，`.jn` 在顶层 `@spin if` 两分支分别实现，`check` + `jrt` + `C99` 全通（零 `E0104` / `E0114`）；
   - `.jni` 声明 `pub const USE_ALT: bool = true`，`.jn` 中 `@spin if USE_ALT` 正确折叠；
3. **表达式位 / 语句位 / 嵌套与边界**：
   - `else @spin if ... else { ... }` 三分支链（顶层 + 语句位 + 表达式位）；
   - 值位置缺 `else`（含 `true` 恒真、`else @spin if` 末端缺 `else`、嵌套在 `val` / `return` / 调用实参 / `if` 值臂尾）均报 `E0345`；
   - 语句位置省略 `else`（`false` 时为空、`true` 时执行，含非 `void` 块尾与 `void` 函数尾）；
   - 多语句值位置 `@spin if true { val t = 3; t * 4 } else { 0 }` 与 `const N: usize = @spin if spin.target_pointer_width == 64 { 8 } else { 4 }`；
   - 同作用域连续两个 `@spin if true { val tmp = ... }` 块级作用域隔离（无 `E0317`）；
   - 局部参数/变量遮蔽同名模块 `const` 时在 `@spin if` 条件中报 `E0344`；
4. **`spin.*` 属性与短路部分求值**：
   - 全部 6 项 `spin.*`（`target_os`/`target_arch`/`target_pointer_width`/`target_endian`/`profile`/`gc_policy`）经 `--target-os` / `--target-arch` / `--target-bits=32|64` / `--target-endian` / `--profile` / `--gc-policy` / `Tapestry.toml [build].gc_policy` 切换验证；
   - 非法枚举值（`spin.gc_policy == "tracing"`、`spin.target_os == "solaris"`、`spin.profile == "prod"`）与未知属性 `spin.unknown` 均报 `E0344`；类型不匹配（`spin.target_pointer_width == "64"`、`@spin if 1 {}`）报 `E0345`；
   - 短路部分求值：`false && T is TrivialCopy`、`false && spin.feature("x")`、`false && spin.unknown == "a"`、`true || T is TrivialCopy` 均干净通过；非短路侧 `true && T is TrivialCopy`、`false || spin.feature("x")` 准确报 `E0109`；
5. **延迟特性门禁与退役诊断**：
   - `T is TrivialCopy`、`@spin fn`、`@spin fn<T>`、`@spin for i in 0..4`、`const fn`、`const { ... }`、`spin.feature("x")` 全部报 `E0109`（零 ICE、零 `E0347`）；
   - `@spin expr { 1 }` 报 `E0105`（含迁移提示）；`@spin dsl` 报 `E0105`；
6. **`E50` 双后端差分**：
   - `jrt` ↔ `C99`（64 位 + `--target-bits=32`）差分覆盖顶层切换、语句位、表达式位、多语句值位、`else @spin if` 链、`spin.target_pointer_width == 32/64`、`spin.gc_policy == "forbid"/"rc_only"/"cyclic"`、`spin.profile`；
7. **敏感入口全量交叉校验与新种子 Fuzz**：
   - 因触及 `check_file.ts` 与 `jenny_cli.ts`（`E16X_FULL_TRIGGERS`），实施阶段执行 `cd compiler && node tools/spec_corpus.ts --cross-check`；
   - 执行本批次新种子 `1008089000`（区间 `[1008089000, 1008090000)`）的 `fuzz.ts --n 3000 --seed 1008089000 --show 0`，并在导出副本上做 3 刀撤回变异验证关键防线非空转。

---

## 6. `impact-predict`（全仓 `.jn` / `.jni` 诊断变化预测）

说明：通过 `rg -l "@spin|\bconst\s+fn\b|\bconst\s*\{" --glob '*.jn' --glob '*.jni' --glob '!docs/design/archive/**' --glob '!**/perf_probes/**' --glob '!**/node_modules/**' .` 扫描全仓，确认 `compiler/tests/spec_corpus/` 与 `benchmarks/seed_10/` **0 文件命中**；变化全部集中在 `docs/design/archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/`、`docs/design/archive/v0.2-acceptance-probes/2026-11-23_s2_3_0_arena_spec_probes/`、`benchmarks/stage3_spin/B20_spin_binary_codec/` 与 `library/archive/v2.0_std/str/fmt.jn`：

```json impact-predict
{
  "expected_new_reject": [],
  "expected_new_accept": [
    "docs/design/archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/p01_spin_if_expr_pos.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/p02_spin_if_stmt_pos.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/p02b_spin_if_stmt_ice.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/p03_spin_if_branch_type_mismatch_neg.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/p04_spin_if_unselected_branch_err_neg.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/p07_spin_if_platform_cfg_pos.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/p07c_spin_if_top_level_decl_pos.jn"
  ],
  "expected_other_change": [
    "benchmarks/stage3_spin/B20_spin_binary_codec/spin_binary_codec.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/p05_spin_if_generic_intrinsic_pos.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/p06_spin_if_generic_user_trait_neg.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/p08_spin_expr_basic_pos.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/p08b_const_fn_and_const_block_pos.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/p09_spin_fn_pure_pos.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/p10_spin_fn_recursion_limit_neg.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/p11_spin_fn_side_effect_neg.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/p12_spin_const_and_array_len_pos.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/p13_spin_in_jni_blueprint_neg.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/p14a_pub_spin_fn_syntax.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/p14b_spin_fn_cross_module.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/p15_spin_if_ownership_sigma_neg.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/p16_spin_fn_non_const_arg_neg.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/p17_spin_dsl_two_phase.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/p18_spin_template_two_phase_pos.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/p18b_spin_template_spun_err_neg.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/p19_spin_for_break_neg.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-23_s2_3_0_arena_spec_probes/h09_spin_not_hijacked.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-23_s2_3_0_arena_spec_probes/h09b_spin_val_position.jn",
    "library/archive/v2.0_std/str/fmt.jn",
    "library/archive/v2.0_std/str/fmt.jni"
  ]
}
```

---

## 待用户裁定项

无。

---

## 请验收线确认项

以下工程口径均有现行规范或交接单明确依据，请核对线确认（不构成规范空白或范围变更）：

1. **`.jni` 禁止 `@spin if` 的诊断码采用 `E0105_JNI_PARSE_ERROR`**：依据 `R05 §2.1`、`R15` `E0105_JNI_PARSE_ERROR`、交接单 §2.3 #2“不预占新诊断码”以及 `P-30 §4 P13`“蓝图语法检查拒绝”，覆盖 `.jni` 内 `jenny_decl` 与 `jenny_test` 全部位置且自动阻断后续语义防级联。
2. **值位置 `@spin if` 缺 `else`（含 `else @spin if` 链末端缺 `else`）采用 `E0345_TYPE_MISMATCH`**：依据现行值位置 `if` 缺 `else` 的唯一诊断码（`decl_check/unprovable.ts:329`、`check.ts:2342`），即使条件静态恒为 `true` 亦拒绝。
3. **`@spin for` 门禁与 `$` 词法边界**：依据交接单 §2.4“`$` 词法留待 `S3-Spin-4`”，本单不改 `lexer.ts`；`@spin for i in 0..4 { ... }` 经语法解析命中 `feature_gate` 报 `E0109`，含 `$` 字符保持词法 `E0105`。
4. **语句位 / 多语句值位 `@spin if` 裁剪为 `MatchExpr(true, [_ -> prunedBlock])`**：单尾表达式值位直接展开为 `tail`（支持 `const` 与 `[N]T`）；语句位与含语句的值位包装为单臂通配 `MatchExpr`，零新增运行期节点，完整守恒词法块作用域、LIFO 析构、`E0336` 发散检查、`ownership_checker` σ 转移与 `jrt`/`C99` 双后端等价。
5. **CLI 细粒度目标覆盖开关**：在复用 `--target=<triple>`、`--target-bits=<32|64>`、`--gc-policy`、`--release` 之外，新增 `--target-os` / `--target-arch` / `--target-endian` / `--profile` 仅覆盖单源 `TargetConfig`（不强迫宿主 C 编译器交叉链接），便于单机回归与 `E50` 确定性测试各平台分支。
6. **预解析期 `const` 折叠边界**：支持同模块（含配对 `.jni`）无条件顶层 `const` 及顺序前序顶层 `@spin if` 展出的 `const`（整型委托 `sema/const_eval.ts`）；局部运行期绑定防穿透同名模块 `const`（报 `E0344`）；跨模块导入常量与 `sizeof<T>()` 在 `S3-Spin-1` 失败关闭报 `E0344`（后者随 `S3-Spin-3` `ConstEval` 开放）。
7. **跨平台 `Tapestry.toml [ffi]` 悬空诊断 `E0514` 保持不变**：未选中分支中的 `import c` 被裁剪（无清单模式不再报 `E0505`）；有清单模式下 `module/package.ts:1842-1854` 的 `[ffi]` 悬空检查按 `P-12 §3.2` 维持现状，不在本单悄悄放宽。

---

## 需留意事项（告知）

1. **新登记台账 `G-65`**：按第 0 步核对意见，已在 `docs/ledger/spec_gap_ledger.md` 经 `node tools/ledger_seq.ts alloc G 1` 登记 **`G-65`**（`R19 §3.1` 封闭值集暂未覆盖 `i686`/`armv7`/`ia32`/`freebsd` 等 32 位 x86/ARM 与 BSD 目标）；当前对非 `@spin` 构建保持原行为不受影响，仅在 `@spin if` 实际求值该属性时失败关闭报 `E0344`，留待用户裁定后续扩展范围。
2. **顺手同源修复 `backend/js/gen.ts` 32 位指针宽度硬编码**：在 `E50` 32-bit `jrt ↔ C99` 双后端差分中发现 `backend/js/gen.ts` 的 `assocReduceCtx`/`constEvalEnv`/`queryCtx`/`checkDeclRules` 此前硬编码 `targetPtrBytes: 8`，导致 `--target-bits=32` 下 `jrt` 的 `sizeof<usize>()` 仍返回 `8` 而与 C99（`4`）分叉；已同源补齐 `GenOptions.targetPtrBytes` 透传并在 `c99_diff.ts` / `jenny_cli.ts` 接入单源 `TargetConfig.targetPtrBytes`，现 64-bit 与 32-bit 双端结构化对拍完全一致。
3. **CLI 档位覆盖开关定名为 `--build-profile=<debug|release|test>`**：为避开 `jenny run --profile`（`JrtProfiler` 计数开关）撞名，构建档位覆盖使用 `--build-profile`，优先级严格为 `--build-profile` > `--release` (`"release"`) > `jenny test` 默认 (`"test"`) > `"debug"`；原有 `run --profile` 行为保持不变。
4. **跨平台 `Tapestry.toml [ffi]` 悬空检查提醒**：未选中分支中的 `import c` 已被提前裁剪，无清单模式不再误报 `E0505`；有清单模式下 `module/package.ts` 的 `[ffi]` 悬空诊断 `E0514` 维持 `P-12 §3.2` 现状，留待后续 `FFI` 切片按需演进。
5. **本批次新种子 fuzz 登记与 `E16X_FULL_TRIGGERS` 复验**：已在 `docs/orchestrator/batches/B-20261211-s3-spin-1/fuzz_seeds.json` 顺序领用并登记种子 `1008089000`（未修改全局 `docs/tests/fuzz_seeds.json`）；因改动触及 `check_file.ts` 与 `jenny_cli.ts`，已补跑全量 `spec_corpus --cross-check`（3355 条 × 5 遍 + CLI 壳抽检 16 条差异 0）。

---

## 流程摩擦

无。

---

## 实施阶段记录（IMPLEMENTING，2026-12-12）

### 1. 做了什么

- **规范落卷与真值源同步**：
  - 新建 [`docs/design/specs/reference/19_comptime_and_spin.md`](../../design/specs/reference/19_comptime_and_spin.md)（`R19`），登记于 [`docs/design/specs/README.md`](../../design/specs/README.md) 与 `compiler/tools/spec_audit_lib.ts` `ZERO_DEBT_VOLUMES`；
  - 同步更新 `R01`（§2.6、§7）、`R03`（§2.2）、`R05`（§2.1 `.jni` 禁用 `@spin if`）、`R14`（§1.2 移除 `expr`，附录 A 按 `P-30 §3.8.1` 新增 `ConstFnDecl`、`ConstBlockExpr`、`TopSpinIf`、`TopDeclBlock`、`SpinIfExpr`、`MetaIdent`，产生式 144 → 150）、`R15`（扩充 `E0344` 一行，零新增诊断码）、`R16`（更新 `@spin` 保留名行）；
  - 运行 `grammar-sync`、`diag-sync`、`attr-sync`，生成 `jenny_grammar.spec.ts`、`syntax/index.gen.ts`、`GRAMMAR_CHECKLIST.md`，全部四方一致零漂移；
  - 经 `node tools/ledger_seq.ts alloc G 1` 领取并在 `docs/ledger/spec_gap_ledger.md` 登记 `G-65`。
- **AST、解析器、门禁与打印往返**：
  - `surface_ast.ts` / `core/ast.ts`：新增 `SpinIfDecl`、`ConstBlockExpr`、`FnDecl.isConst?: boolean`（可选字段，零触碰 `builtins_ast.gen.ts`），扩展 `SpinExpr`（`form: "if" | "for"`、`elseBranch: Block | SpinExpr | null`）与 `SpinFnDecl`（保留 `attrs`/`vis`/`typeParams`/`variadic`/`ret`/`contracts`）；
  - `rd_parser.ts` / `syntax/spin_meta/index.ts` / `syntax/core_decl/index.ts` / `syntax/expr_core/index.ts` / `syntax/core_stmt/index.ts`：支持顶层 `TopSpinIf` 与语句/表达式位 `SpinIfExpr`（含 `else @spin if` 链，拒绝漏写 `@spin` 的裸 `else if` 报针对性 `E0105`），修复 `parseAtDecl` 透传 `vis`（`p14a`），正式退役 `@spin expr`（报 `E0105` 提示 `const { ... }`），全量门禁 `@spin fn` / `@spin for` / `const fn` / `const {}` 报 `E0109`，禁用 `@attr @spin if` 语句级属性附着（`E0112`）；
  - `ast_printer.ts` / `production_probes.ts` / `coverage_table.ts`：补全全部新节点打印往返恒等与 150 条产生式覆盖探针。
- **单源目标配置与静态裁剪遍**：
  - 新建 [`compiler/src/sema/target_config.ts`](../../../compiler/src/sema/target_config.ts)：定义 `R19 §3.1` 封闭值集、宿主/三元组显式映射（集合外取值保留 `{ kind: "unsupported", raw }`，不静默映射）、单源 `resolveEffectiveGcPolicyCore`（由 `verify/gc/gc_policy.ts` 委托复用）与 `resolveTargetConfig`；
  - 新建 [`compiler/src/sema/spin_prune.ts`](../../../compiler/src/sema/spin_prune.ts)：实现 `.jni` 禁令（`checkSpinIfInBlueprint` → `E0105_JNI_PARSE_ERROR`）、顶层+语句+表达式位裁剪（`pruneSpinModule`，泛型 `NON_CHILD_KEYS` 全 AST 承载位遍历、严格 `inValuePos` 块尾传播、短路部分求值、`const_eval.ts` 整型运算委托、9 类局部绑定防遮蔽模块 `const`、精确诊断分流 `E0109`/`E0344`/`E0345`/`E0347`/`E0342`、空分支丢弃与单尾解包/`MatchExpr` 作用域隔离）、以及进入 `resolveModule` 前的零残留断言 `assertNoUnprunedSpinIf`。
- **管线、CLI、后端与测试**：
  - 接入 `module/package.ts`（`mergePairedAst` 与 `scanEdges` 之前裁剪）、`check_file.ts`（`featureGate`/`checkMissingImpls`/`checkMissingEnsures`/`checkModuleReport` 之前裁剪，透传 `TargetConfig` 至 `prepareCheckedCoreProgram`）、`sema/check.ts`（幂等裁剪 + `assertNoUnprunedSpinIf` + `moduleGated` 收口防 `TyCoverageError` ICE）、`jenny_cli.ts`（统一解析 `--target` / `--target-bits` / `--target-os` / `--target-arch` / `--target-endian` / `--build-profile` / `--release` 并校验 `--target` 与 `--target-bits` 冲突，保留 `run --profile`）、`backend/js/{run,gen}.ts`（jrt 同源裁剪与 `targetPtrBytes` 透传）；
  - 补齐全部下游 AST 消费点（`resolver.ts`、`type_subst.ts`、`verify/decl_check/{synth,type_utils,decl_rules,unprovable}.ts`、`verify/borrow_cfg/build.ts`、`verify/ffi/unsafe_boundary.ts`、`backend/lower/{cleanup,gc_guards,gc_roots,mono}.ts`、`backend/c99/{context,emit_expr}.ts`）；
  - 新增 23 条单分支 `spec_corpus` 语料（`E0105-N35..N39`、`E0109-N18..N25/P6`、`E0344-N9..N12/P4`、`E0345-N453..N455/P128`）、21 项 [`compiler/tests/sema/spin_if_tests.ts`](../../../compiler/tests/sema/spin_if_tests.ts) 专项单测（接入 `sema/run_tests.ts`）、以及 `c99_diff.ts` `G8` 3 组宿主无关 `jrt ↔ C99`（64-bit / 32-bit / `gc_policy` 三档）双端差分用例。

### 2. 根本解决 / 临时补丁判定表与 `patch_census` 实测

| 修复 / 实现项 | 性质 | 说明 / 退役计划 |
| :--- | :---: | :--- |
| 第一类 `@spin if` 预解析静态裁剪遍（`sema/spin_prune.ts`）与 `assertNoUnprunedSpinIf` | **根本解决** | 在 `mergePairedAst`/`scanEdges`/`resolveModule` 前完成两级裁剪并强制零残留，彻底根治 `D166`/`D241` 无门禁与 `TyCoverageError` ICE |
| 单源 `TargetConfig` 与 `resolveEffectiveGcPolicyCore`（`sema/target_config.ts`） | **根本解决** | 全仓 CLI / 前端 / `verify/gc` / `jrt` / `C99` 共享唯一目标配置与 `gc_policy` 优先级实现，零平行状态表 |
| `parseAtDecl` 透传 `vis`、`@spin expr` 退役与未放开形态全量 `E0109` 门禁 | **根本解决** | 完整对齐 `P-30 §3.8.1` 与 `R14`/`R19`，无绕路或特判 |
| `backend/js/gen.ts` 补齐 `GenOptions.targetPtrBytes` 透传 | **根本解决** | 消除 32 位模式下 `jrt` 与 `C99` 在 `sizeof<usize>()` 上的硬编码 `8` 分叉 |
| 临时补丁数量 | **0 项** | 无新增任何临时补丁（无需登记 `T` 号） |

- `patch_census` 双目录实测（`3ba5773ef` vs `develop` 基准 `0ff1f5d3`，合计）：`S=100 F=42 T=5 R=214 W=163 K=33 G=13`（`preflight` 第 8 项 PASS）。

### 3. 提交记录（工作分支 `orch/T-20261211-s3-spin-1-platform-if-d166-d241`）

1. `eee76cbc2` — `[agy-code] docs(tasks): 完成 S3-Spin-1 第 0 步触点扫描、设计卡与 impact-predict`
2. `f84921878` — `[claude-acceptance] docs(handoff): S3-Spin-1 第 0 步核对通过（PASS_WITH_NOTES）`
3. `cc2cc39f2` — `[agy-code] feat(spec+compiler): 落地 R19 与第一类静态/平台 @spin if 并闭环 D166/D241`
4. `8c90a115b` — `[agy-code] test(sema): 补强顶层 @spin if 条件 import 剪枝的 scanEdges 与端到端断言`
5. `9ee879cc2` — `[agy-code] docs(tasks): 补全 impact-predict 预期内 3 处诊断文案/恢复变化`
6. `3ba5773ef` — `[agy-code] fix(compiler): 修复 E5 文法计数断言、E19 类型标注与 E34 门禁归属标签`

### 4. 实测验证结果

- **G2 先红后绿（23 条新增 `spec_corpus` 语料）**：
  - 实现前基线：`3/23` 通过，`20/23` 红；
  - 实现后实测：`23/23` 全部通过（退出码 0）。
- **主控自检 `node tools/orchestrator.ts verify`（提交 `3ba5773ef`，耗时 920.9s，已入账）**：
  - `preflight`：全部通过（四大真值源零漂移、工作区洁净与防越界、临时措施标记、提交格式、`impact_scan` 0 预测外变化、台账状态只追加、`patch_census` 通过、`formal/` 未触及 SKIP）；
  - `regress`：**50 / 50 全绿**（含 `E1–E4` 零漂移、`E5` 17/17、`E8` 33/33、`E9` 含 21/21 `spin_if_tests`、`E15` `spec_audit` D1=0/D2=0、`E16` `spec_corpus` 3333/3333 run 通过、`E19` `tsc` 0 错、`E23` 健全性缺陷 0/0、`E34` 能力缺口门禁 0 缺归属、`E37` 状态守卫 9/9、`E42` 形式化预言机 149/149 + 258/258、`E43` 导入方向守卫 0 违规、`E48` C 运行时 18/18、`E49` ABI 降级 19/19、`E50` C99-3 双后端差分 clang `runtimeDiffPassed=80, compileOnlyDriverLimitPassed=4, exempt=0, failed=0` + GCC 常驻档通过）；
  - `regress --catalog`：**一致**（出处 314 ID ↔ 清单 314 ID）。
- **`spec_corpus --cross-check`（`E16X_FULL_TRIGGERS` 必跑）**：
  - 实测：`3355 条 × 5 遍（顺序 / 倒序 / 随机#20261114 / 随机#20260901 / 随机#7）+ CLI 壳抽检 16 条差异 0`，耗时 220.5s，退出码 0。
- **本批次新种子 fuzz（种子 `1008089000`，已登记至 `docs/orchestrator/batches/B-20261211-s3-spin-1/fuzz_seeds.json`）**：
  - 命令：`cd compiler && node tools/fuzz.ts --n 3000 --seed 1008089000 --show 0`
  - 实测：语料种子 2928，变异体 2036（跳过 964），参考执行累计 239161 步；接受 294（干净 216，未验证 78），**健全性缺陷 0（内存）/ 0（类型）**，审计缺陷 0，不可达语句变多 0，退出码 0。
- **回撤变异实测（4 组，基于 `git archive HEAD` 导出临时副本 `/tmp/jenny-spin1-mut-*`，测后已删除）**：
  - **M1（撤回值位置缺 `else` 检查）**：`E0345-N453` 立即变红（缺 `E0345`），恢复后转绿；
  - **M2（撤回 `&&` 短路求值）**：`E0109-P6` 立即变红（多 `E0109`），恢复后转绿；
  - **M3（模拟裁剪晚于 `scanEdges`）**：`spin_if_tests.ts` #2 立即变红（`reachableModules` 丢失活分支 `spin_imp.linux_impl`），恢复后转绿；
  - **M4（撤回 9 类局部绑定遮蔽模块 `const` 检查）**：`spin_if_tests.ts` #6–#15 立即变红，恢复后转绿。
- **`impact_scan` 全量对账（共比对 9482 文件，预测外变化 0 处）**：
  - 第 0 步预测的 26 处变化全部命中（`predictedButUnchanged: []`）；
  - 实测额外发现的 3 处均为预期内拒绝态诊断文案/恢复变化，已逐项核对并补入 `impact-predict`：
    1. `docs/design/archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/p13_spin_in_jni_blueprint_neg.jn`（7 错 → 9 错：第 8 行已退役 `@spin expr` 报针对性 `E0105`，`@spin fn` 报 `E0109`，维持拒绝态）；
    2. `docs/design/archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/p17_spin_dsl_two_phase.jn`（6 错 → 7 错：第 3 行已取消 `@spin dsl` 报针对性 `E0105` 并恢复解析，维持拒绝态）；
    3. `library/archive/v2.0_std/str/fmt.jni`（235 错 → 235 错：归档错序写法 `@spin pub fn` 报错文案由“`@spin` 后期望 `fn`”同步为“`@spin` 顶层声明后期望 `if` 或 `fn`”，错数与拒绝态不变）。

### 5. 没做 / 交接给后续切片

- `S3-Spin-2`：第二类普通泛型 `@spin if T is <10 谓词>` 与 `JnTypeDict.pred_mask`（当前稳定报 `E0109`）；
- `S3-Spin-3`：`const fn`、`const { ... }` 与 `ConstEval` 升级（当前稳定报 `E0109`）；
- `S3-Spin-4`：`@spin fn<T>`、`@spin for $k`、`@spin error`、`$` 词法与 `.spun/` 两阶段管线（当前 `@spin fn`/`@spin for` 报 `E0109`，`$` 保持词法 `E0105`）；
- `spin.feature(...)` 与 `Tapestry.toml [features]`（当前稳定报 `E0109`）；
- `G-65`：`R19 §3.1` 封闭值集是否扩展 32 位 x86/ARM 与 BSD 目标待用户裁定。

---

## 返工阶段记录（REWORK #1，2026-12-12）

针对独立验收报告 [`2026-12-12_s3_spin_1_platform_if_d166_d241_acceptance.md`](../../tests/2026-12-12_s3_spin_1_platform_if_d166_d241_acceptance.md) 退回的 2 项本单引入局部缺陷，按 `plan → tests（先红）→ fix（转绿）→ mutate → verify + regress --full` 完成闭环修复：

### 1. 做了什么

- **缺陷 1 根治（`spin.target_os` 封闭值 `"freestanding"`）**：
  - 修改 [`compiler/src/sema/target_config.ts`](../../../compiler/src/sema/target_config.ts)：将 `TargetOs`、`SPIN_TARGET_OS_SET` 与 `parseTargetTriple` 中 `none`/`elf`/`eabi`/`eabihf`/`wasm32-unknown` 的映射目标从 `"none"` 统一修正为规范值 `"freestanding"`（`R19 §3`、`P-30 §3.2.1`）；
  - 修改 [`compiler/src/jenny_cli.ts`](../../../compiler/src/jenny_cli.ts)：同步 `--target-os` 参数校验错误文案与 `check`/`run`/`build`/`test` 及顶层 `USAGE` 帮助文案为 `linux|macos|windows|wasi|freestanding`。
- **缺陷 2 根治（局部绑定收集补齐 `while ... is` 与 `AnnotatedStmt`）**：
  - 修改 [`compiler/src/sema/spin_prune.ts`](../../../compiler/src/sema/spin_prune.ts)：
    - `pruneStmt` 的 `WhileStmt` 分支对 `stmt.cond` 调用 `collectCondIsBindings` 并并入循环体 `bodyLocals`；
    - 新增 `collectStmtBindings` 辅助函数，在 `pruneBlock` 中透传解包任意层 `AnnotatedStmt` 包裹的 `ValStmt`/`VarStmt`/`GuardStmt` 并收集局部绑定；
    - 同步补齐 `pruneExpr` 中 `BinaryExpr("&&")` 左侧 `is` 绑定向右侧透传，以及 `MatchArm.guard` 中的 `is` 绑定向臂体透传，确保全 AST 局部绑定收集无死角。
- **回归语料与单测补强**：
  - 新增 4 条单分支 `spec_corpus` 语料（[`E0344-N13.jn`](../../../compiler/tests/spec_corpus/E0344/E0344-N13.jn) `spin.target_os == "none"` → `E0344`、[`E0344-N14.jn`](../../../compiler/tests/spec_corpus/E0344/E0344-N14.jn) `while ... is` 绑定引用 → `E0344`、[`E0344-N15.jn`](../../../compiler/tests/spec_corpus/E0344/E0344-N15.jn) `@safe(...) val` 绑定引用 → `E0344`、[`E0344-P5.jn`](../../../compiler/tests/spec_corpus/E0344/E0344-P5.jn) 全部 5 项字符串属性 17 个封闭值逐值合法比较扫描）；
  - 扩充 [`compiler/tests/sema/spin_if_tests.ts`](../../../compiler/tests/sema/spin_if_tests.ts)（21 项 → 25 项）：覆盖 `--target-os=freestanding` 正例与 CLI 校验、`spin.target_os == "none"` 与 `--target-os=none` 反例、`--target=riscv64-unknown-none-elf` 与 `wasm32-unknown-unknown` 推导 `freestanding`、5 项字符串属性共 17 个封闭值逐值合法比较与覆盖命中扫描，以及 `while ... is` / `AnnotatedStmt`（`val`/`var`）遮蔽模块 `const` 与无同名 `const` 精确报 `E0344`（不报 `E0347`）回归。
- **台账与提案**：`docs/ledger/compiler.md` 中 `D166`/`D241` 及 `P-30` 提案与总表维持“自检通过，待独立验收”，无需重复追加轨迹。

### 2. 根本解决 / 临时补丁判定表（返工轮）

| 修复项 | 性质 | 说明 / 退役计划 |
| :--- | :---: | :--- |
| `target_config.ts` & `jenny_cli.ts` 统一修正 `"freestanding"` 封闭值 | **根本解决** | 单一真值源与 CLI 参数校验同步修正，零绕路 |
| `spin_prune.ts` 补齐 `WhileStmt` / `AnnotatedStmt` / `&&` / `MatchArm.guard` 局部绑定收集 | **根本解决** | 统一按 AST 作用域结构收集全部 11 类词法绑定，无特判 |
| 临时补丁数量 | **0 项** | 无新增临时补丁 |

### 3. 返工提交记录

- `63bc9f9a4` — `[agy-code] fix(sema): 修正 target_os freestanding 封闭值并补齐 while-is 与 AnnotatedStmt 局部绑定收集`

### 4. 返工实测验证结果（提交 `63bc9f9a4`）

- **G2 先红后绿**：
  - 修复前：新增 4 条语料 `0/4` 通过（`E0344-N13` 缺 `E0344`、`E0344-N14` 报 `E0347`、`E0344-N15` 报 `E0347`、`E0344-P5` 多 `E0344`），`spin_if_tests.ts` 在新增项 `#15` 变红；
  - 修复后：4 条新语料 `4/4` 全绿，`spin_if_tests.ts` **25 / 25** 全部通过；验收留出探针 `a01`（`--target-os=freestanding` 零 `E0344`）、`a02`（`E0344`）、`a03`（`E0344`，无 `E0347`）、`a04`（`E0344`，无 `E0347`）、`a05`（`E0344` + `E0316`）全部符合规范。
- **回撤变异实测（4 组，基于 `git archive 63bc9f9a4` 导出临时副本，测后自动删除）**：
  - **M4a（撤回 `WhileStmt` 的 `collectCondIsBindings`）**：`E0344-N14` 立即变红（报 `E0347` 缺 `E0344`），`spin_if_tests.ts` 变红；恢复后全绿；
  - **M4b（撤回 `collectStmtBindings` 对 `AnnotatedStmt` 的解包）**：`E0344-N15` 立即变红（报 `E0347` 缺 `E0344`），`spin_if_tests.ts` 变红；恢复后全绿；
  - **M4c（撤回全部 11 类局部绑定遮蔽检查）**：`E0344-N14`、`E0344-N15` 及 `spin_if_tests.ts` 全部变红；恢复后全绿；
  - **M5（将 `target_config.ts` 中 `"freestanding"` 改回 `"none"`）**：`E0344-N13`（缺 `E0344`）、`E0344-P5`（多 `E0344`）及 `spin_if_tests.ts` 全部变红；恢复后全绿。
- **主控自检 `node tools/orchestrator.ts verify`（提交 `63bc9f9a4`，耗时 1065.1s，已入账）**：
  - `preflight`：通过（`impact_scan` 0 预测外变化；`patch_census` 合计 `S=100 F=42 T=5 R=214 W=163 K=33 G=13`；`formal/` 未触及 SKIP）；
  - `regress`：**50 / 50** 全绿；`regress --catalog`：**一致**。
- **全量回归 `cd compiler && node tools/regress.ts --full`（提交 `63bc9f9a4`，耗时 1054.1s）**：
  - **50 / 50 项通过 + `E16x` 语料交叉校验通过**：`E1–E4` 零漂移、`E9` 含 25/25 `spin_if_tests`、`E15` D1=0/D2=0、`E16` `3337/3337` run 通过（共 3359 条）、`E16x` `3359 条 × 5 遍 + CLI 壳抽检 16 条差异 0`、`E19` `tsc 0 错误`、`E23` 健全性缺陷 `0/0`、`E24` 健全性缺陷 `0/0`、`E34` 缺归属 `0`、`E37` `9/9`、`E42` `149/149 + 258/258`、`E43` `0` 违规、`E48` `18/18`、`E49` `19/19`、`E50` clang `runtimeDiffPassed=80, compileOnlyDriverLimitPassed=4, exempt=0, failed=0` + GCC 常驻档通过。
