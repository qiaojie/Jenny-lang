# 任务日志与第 0 步结构设计卡：`T-20261218-front-r2a-canonical-module-q5-q8`

- **任务 ID**：`T-20261218-front-r2a-canonical-module-q5-q8`
- **所属批次**：`B-20261218-front-r2-two-phase-ast`（前端声明统一重构 Wave 2 第 1 单 `R2a`，前置 `R2b`、`R2c`）
- **阶段**：第 0 步结构设计卡（`STEP0_IMPL`）
- **执行者**：`agy-code`（实施线）
- **交接单**：[`docs/handoff/T-20261218-front-r2a-canonical-module-q5-q8.md`](../../handoff/T-20261218-front-r2a-canonical-module-q5-q8.md)
- **总计划**：[`docs/plan/2026-12-16_frontend_decl_unification_refactor_plan.md`](../../plan/2026-12-16_frontend_decl_unification_refactor_plan.md)
- **对照基准**：`develop`（当前工作分支 `orch/T-20261218-front-r2a-canonical-module-q5-q8` 起点 `HEAD` = **`606905ab1`**）
- **日期**：2026-12-18
- **当前状态**：📝 第 0 步结构设计卡已提交，待独立核对过审

---

## 1. 基线现状实测断言（`HEAD = 606905ab1`）

经 `rg` 与只读 AST 扫描实测，当前基线存在以下精确结构债与触点：

1. **解析前粗糙拼接与文本键合并（`D513` 残留）**：
   - `compiler/src/module/package.ts:639-767` 的 `mergePairedAst` 在名字解析之前运行，使用 `frontend/surface_ast.ts:58` 按源码文字拼接的 `implEntityKey`（`package.ts:645,652,663,696`）加“规则 B 兜底”（`:703`）；合并 `FnDecl` 时仅拼 `attrs` 与 `body`（`:691,725`），丢失 `.jn` 侧 `mask` 与 `decreases`，且未合入配对 `impl` 块中的 `.jn` 私有关联 `const`（M10）。
   - `package.ts:799-885` 的 `parsePairedModule` 在扫描包目录时同步读取并解析 `.jni` 与 `.jn`，无法实现“Phase 1 100% 纯 `.jni`”。
2. **入口与依赖管线分裂、`check_file.ts` 按段重解析与 `D515`**：
   - `compiler/src/check_file.ts:102-107` 的 `segmentFileAst` 对每个 `lineOffset > 1` 的 `.jni` 段重新 `lex("\n".repeat(off) + seg.segment.code)` + `parseTokens`；`runFrontendCore`（`:214-249`）既调 `loadFile` 又调 `loadPackage`，且入口从未走权威合并，只能由 `checkPairedSide`（`:369-391`）对 `.jn` 与 `.jni` 分别重复调用 `checkModuleReport`。
   - `compiler/src/check_file.ts:434` 以 `sibling.segs.every((s) => s.parseDiagnostics.length === 0)` 放行 `checkPairedSide`，把解析期警告（如 `W0304`）误当阻断错误导致跳过整个蓝图侧检查（**`D515`**）；同源条件还存在于 `check_file.ts:259`（跳过 `checkSpinIfInBlueprint`）与 `check_file.ts:286`（跳过 `pruneSpinModule`），三处须同根治。
3. **内存/单文件平行通道**：
   - `compiler/src/backend/js/corpus.ts:115-158` 自建平行解析、门禁与配对逻辑；
   - `compiler/src/sema/check.ts:421-432` 为 `pkg === null` 保留独立的 `blueprintSignatureMismatches` 与 `checkPrivateInBlueprint` 平行分支。
4. **Q5（`buildImAssocView`）、Q8 与 `R1-2` 告知项 #1（`pub import`）**：
   - `compiler/src/frontend/blueprint_signature.ts:507-548` 保留 `buildImAssocView`（且 `:606-625` 仍允许 `.jn` 重述 `AssocTypeBinding` 并仅在类型不同时报 `E0114`，`E0511-N7` 仍期待省略报 `E0511`）；
   - `blueprint_signature.ts:739-768` 仅检查 `pub`/`pkg` 方法与关联常量，未实现 Q8（`.jni` 对外可见类型的 `fn drop` 与对外 `impl Trait` 仅写在 `.jn` 时未报 `E0115`），且 `:631` 与 `verify/syntax_checker.ts:210` 未将 `.jni` 中省略 `pub`/`pkg` 的 `fn drop` 纳入 `E0114`/`E0104` 对称校验；
   - `blueprint_signature.ts:672,708` 按字面 `it.path.join(".")` 比对 `pub import`，导致 `R09`（`.jni` `pub import case.sub.{h, k}` vs `.jn` `pub import sub.{k, h}`）既在 `blueprint_signature` 报 `E0115` 又在 `resolver.ts:164` 报 `E0317`。
5. **全仓配对语料 Q5/Q8/D515 实扫数据（使用编译器自身 `extractSegments` + `lex` + `parseTokens` 只读实测）**：
   - 扫描目录：`compiler/tests`、`library`、`benchmarks`、`docs/tests` 共 **1,224** 对同干 `.jni` + `.jn`；
   - **Q5 重述（`.jni` 与 `.jn` 均含 `AssocTypeBinding`）**：**29** 份文件（全在 `compiler/tests/spec_corpus/`；`library/`、`benchmarks/`、`docs/tests/` 为 0），外加 1 处 TS 内联夹具 `compiler/tests/sema/flow_summary_tests.ts:1610-1611`；
   - **Q5 省略（`.jni` 有、`.jn` 省略 `AssocTypeBinding`）**：仅 **1** 份（`compiler/tests/spec_corpus/E0511/E0511-N7/case.jn`）；
   - **Q5 仅 `.jn` 写 `AssocTypeBinding`**：**0** 份；
   - **Q8 `fn drop` 仅在 `.jn`**：活跃测试/库/基准 **0** 份（`library/archive/v2.0_std/` 2 份含解析错不触发；`docs/tests/` 3 份历史探针见 §7）；
   - **Q8 `impl Trait for T` 仅在 `.jn`**：活跃 `compiler/tests` + `library` + `benchmarks` 共 9 处，全部为 `.jn` 模块私有 `struct`（合法豁免），对外可见类型 **0** 处（`docs/tests/` 历史探针 8 个目录见 §7）；
   - **D515 纯警告 `.jni`**：`compiler/tests/spec_corpus/W0304/W0304-N14/case.jni`（现状 `errors=0, warnings=2`）。

---

## 2. 改什么与不改什么（范围边界）

### 2.1 改什么（本单 `R2a` 范围）

1. **规范同步（`spec_change_sop.md`，同批运行 `diag-sync`）**：
   - `docs/design/specs/reference/05_modules_blueprints_and_stdlib_surface.md`（`R05 §1`）：更新 **Q5=5A**（配对 `impl` 关联类型绑定沿用 `.jni`，禁 `.jn` 重述报 `E0317`，禁 `.jn` 单侧新增报 `E0115`）、补充 **Q8**（配对模块对外可见类型的 `fn drop` 与对外 `impl Trait` 须在 `.jni` 声明，违者报 `E0115`；私有类型/私有辅助方法/私有 Trait `impl` 留在 `.jn`）、更新 **`pub import` 比对口径**（按解析后目标模块身份与成员名集合比对，兼容同包省略包名前缀）。
   - `docs/design/specs/reference/03_traits_and_generics.md`（`R03 §1.1`）：同步配对模块 `impl` 关联类型绑定沿用 `.jni`（`.jn` 省略不报 `E0511`、重述报 `E0317`）。
   - `docs/design/specs/reference/15_diagnostics_registry.md`（`R15 §2`）：同步 `E0115`、`E0317`、`E0511` 条目描述并跑 `node src/jenny.ts diag-sync` 同步 `compiler/src/diagnostics/registry.gen.ts`（严禁手改生成物）。
2. **新增 `compiler/src/module/global_decl_table.ts`（Phase 1 纯 `.jni` 只读全局声明表，零模块级可变状态）**：
   - 落地 `BlueprintModuleDecl`、`TypedImportEdge`（`source: "jni" | "jn"`）、`GlobalAliasIndex`、`FacadeExportEntry`、`GlobalImplIndex`、`PkgGrantInfo`、`GlobalDeclTable` 与纯 `.jni` 构表器 `buildGlobalDeclTable` 及 Phase 2b 屏障扩展器 `finalizeGlobalDeclTableAfterBarrier`。
3. **新增 `compiler/src/module/canonical_merge.ts`（Phase 2c 唯一权威合并，零模块级可变状态）**：
   - 落地 `CanonicalModule`、`CanonicalImportRecord` 与唯一合并入口 `buildCanonicalModule(bpDecl, implCore, resolved)`，严格按总计划 §4.1 字段归属真值表产出唯一 `CanonicalModule`（调用 `core/lower.ts#registerCanonicalCore` 保证 `coreOf(canonical.core) === canonical.core` 零二次降级与对象身份恒等）。
4. **重构 `compiler/src/module/package.ts` 为 Phase 0 → 1 → 2a → 2b → 2c 与统一磁盘/内存适配器**：
   - 抽出 `ModuleSourceAdapter`（磁盘适配器 `loadPackage` + 纯内存适配器 `loadPackageFromMemory`）；
   - **彻底删除旧 `mergePairedAst`**（同时根除 `D513` 残留的源码文字 `implEntityKey` 合并路径，废除规则 B 兜底）；
   - 在 `LoadedPackage` 暴露 `phase1Table: GlobalDeclTable`（纯 `.jni` 不可变快照）、`globalDeclTable: GlobalDeclTable`（Phase 2b 屏障完备表）；在 `LoadedModule` 挂载 `canonical: CanonicalModule` 且 `m.file` 统一指向 `canonical.core`（入口与依赖完全同构）。
5. **收口 `compiler/src/frontend/blueprint_signature.ts`（Q5、Q8、`pub import` 身份比对、删 `buildImAssocView`）**：
   - 删除 `buildImAssocView`；
   - 落实 Q5=5A：配对 `impl` 中 `.jn` 重述 `.jni` 已声明 `AssocTypeBinding` 一律报 `E0317`（无论类型是否一致）；`.jn` 单侧写未在 `.jni` 声明的 `AssocTypeBinding` 报 `E0115`；方法签名比对复用单一 `.jni`+`GlobalDeclTable` 索引展开 `Self.Item` 与具体投影；
   - 落实 Q8：对 `.jni` 声明的对外可见类型（含别名展开与泛型头）的 `fn drop`、以及对外可见 Trait 的 `impl Trait for T` 仅写在 `.jn` 时报 `E0115`；同步在 `blueprint_signature.ts`（`E0114`）与 `syntax_checker.ts`（`E0104`）补齐 `.jni` 中省略 `pub`/`pkg` 的 `fn drop` 对称校验；
   - 落实 `R1-2` 告知项 #1（`R09`）：`pub import` 经 `GlobalDeclTable.scope` 解析为目标模块 `pkgModKey`（未解析回退字面路径）后比对整模块与成员名集合，保持 `R1-2` `F1` 修复（整模块重导出不放行成员重导出）。
6. **重构 `compiler/src/check_file.ts`、`compiler/src/sema/check.ts` 与 `compiler/src/backend/js/corpus.ts`**：
   - **删除 `check_file.ts:102-107` `segmentFileAst` 按段重解析**：`loadFile` 一次按物理文件行偏移解析，仅对 `seg.parseDiagnostics`/`seg.diagnostics` 映射段内 span，保持全部 `toFileSpan` 消费方 100% 兼容；
   - **彻底修复 `D515`**：将 `check_file.ts:259,286,434` 三处 `parseDiagnostics.length === 0` 统一改为 `!seg.parseDiagnostics.some((d) => blocksSema(d.code))`，并在 `module/package.ts` 保留 `parseWarnings` 不阻断 `clean`/`pairClean`；
   - 入口检查切换为消费 `pkg.entry.canonical.core`（单遍检查合并模块 + 独立检查 `canonical.testSegs`），对 `E0114` 签名毒化函数不跨头移植体以防级联伪报错；
   - `prepareCheckedCoreProgram` 对配对模块将 `canonical.core` 入 `coreFiles`、`canonical.testSegs` 入 `blueprintFiles`/`entryBlueprintFiles`（避免 `resolveEffectiveFnContracts` 双份合取、保证 C99 `all_fns` 与 FV `entryImplFiles` 正确识别）；
   - **删除 `corpus.ts:115-158` 平行自解析**，内存与磁盘单元统一经 `loadPackageFromMemory` / `loadPackage` 走 Phase 1 → 2 主干；
   - **删除 `sema/check.ts:421-432` `pkg === null` 平行配对检查分支**，直调 `checkModule(impl, [bp])` 的单测通过轻量内存适配器走同一 `buildCanonicalModule` + `blueprintSignatureMismatches` 单源入口。
7. **语料迁移、新增常驻回归锁、影子对拍与台账更新**：
   - 按 §5 清单迁移受 Q5=5A 影响的 29 份语料、`E0511-N7` 与 `flow_summary_tests.ts:1610`；
   - 补齐 Q5、Q8、`D513`（`K04`/`Q05`/`Q22`）、`D515`（`V8`/`V11`/`V9`/`V12`）、`R09`、`CanonicalModule` 架构不变量锁与新旧管线影子对拍；
   - 更新 `docs/ledger/compiler.md`：`D513`、`D515` 推进至 `待验收`。

### 2.2 不改什么（严格留给后续单）

- **不改 Phase 3 顺序、不删 `sema/check.ts` 的 `withStampRollback` 补齐遍、不升级 `.jnsum` v3 Schema 或 `ComptimeFnTable`**（留给 **`R2b`**）；
- **不删后端 / FV 中的 `lookupFnBlueprintDecl` 回查、`resolveEffectiveFnContracts` 双侧合取，不改 C99 `@safe` 索引（M11）、`unsafe_boundary.ts` 签名、`backend/js/run.ts:1163-1176` 运行时重解析及 M12 其余文件身份消费点**（留给 **`R2c`**）；为保证 `R2b`/`R2c` 消费方平滑过渡，`R2a` 在 `LoadedModule` 上暂留只读 `bpFile`/`implFile` 引用指向 Phase 1/2a 原始源 AST，不再由任何合并逻辑写入；
- **不触碰 `D512`、`D516`**（归并行批次 `B-20261218-red-majors-d512-d516`）；
- **不改动 `docs/design/archive/` 与历史验收探针目录 `docs/tests/**`**（历史探针因 Q8/`R09` 产生的预期诊断变化统一登记在 §7 `impact-predict`）。

---

## 3. 核心架构与数据结构设计

### 3.1 `GlobalDeclTable`（`compiler/src/module/global_decl_table.ts`）

```ts
export interface BlueprintModuleDecl {
  readonly pkgModKey: string;
  readonly pkgId: PkgId;
  readonly module: string;
  readonly vis: "pub" | "pkg";
  readonly bpPath: string;
  /** Phase 1 物理坐标 Surface AST（仅 jenny_decl/jenny 围栏，绝不含 jenny_test） */
  readonly bpSurface: SurfaceModuleFile;
  /** Phase 1 已写模块身份与 declKey 的只读 Core AST（100% 来自 .jni） */
  readonly bpFile: CoreModuleFile;
  /** .jni 中的 jenny_test 段（独立保留供 R2b 升级 TestUnit，不进 GlobalDeclTable 与 .jnsum） */
  readonly testSegs: readonly SurfaceModuleFile[];
  /** 无阻断性围栏/词法/解析/@spin if 错误时为 true（W* 警告绝不置 false，根治 D515） */
  readonly clean: boolean;
  readonly parseDiags: readonly ModuleParseDiag[];
  readonly parseWarnings: readonly ModuleParseDiag[];
  /** .jni 顶层 const 初值固定标为未求值，推迟至 Phase 3 */
  readonly constEvalStatus: "unevaluated";
}

export interface TypedImportEdge extends ImportEdge {
  readonly source: "jni" | "jn";
}

export interface GlobalAliasIndex {
  readonly byKey: ReadonlyMap<string, CoreTypeAliasDecl>;
  readonly boundCtx: BoundAliasContext;
  readonly allBpFiles: readonly CoreModuleFile[];
}

export interface FacadeExportEntry {
  readonly targetModKeys: ReadonlySet<string>;
  readonly memberVis: ReadonlyMap<string, "pub" | "pkg" | null>;
}

export interface GlobalImplEntry {
  readonly modKey: string;
  readonly pkgId: PkgId;
  readonly file: CoreModuleFile;
  readonly impl: CoreImplDecl;
  /** 语义规范键：canonicalImplPairKey + canonImplBoundsSuffix（零源码文字 implEntityKey） */
  readonly canonicalKey: string;
}

export interface GlobalImplIndex {
  readonly byModKey: ReadonlyMap<string, readonly GlobalImplEntry[]>;
  readonly all: readonly GlobalImplEntry[];
}

export interface PkgGrantInfo {
  readonly pkgId: PkgId;
  readonly pkgDir: string;
  readonly displayName: string;
  readonly allowEffects: ReadonlySet<string>;
  readonly depEdgeGrants: ReadonlyMap<string, ReadonlySet<string>>;
  readonly stdGrant: ReadonlySet<string> | null;
  readonly ffi: ReadonlyMap<string, TomlFfiEntry>;
  readonly build: PkgBuildConfig;
}

export interface GlobalDeclTable {
  readonly scope: ImportScope;
  readonly modules: ReadonlyMap<string, BlueprintModuleDecl>;
  readonly declByKey: ReadonlyMap<string, CoreTopDecl>;
  readonly aliases: GlobalAliasIndex;
  readonly edges: ReadonlyMap<string, readonly TypedImportEdge[]>;
  readonly facadeExports: ReadonlyMap<string, FacadeExportEntry>;
  readonly implIndex: GlobalImplIndex;
  readonly implFilterFor: (modKey: string) => ImplVisibilityFilter;
  readonly pkgGrants: ReadonlyMap<PkgId, PkgGrantInfo>;
}
```

**不变量**：
1. Phase 1 `buildGlobalDeclTable` **全程不打开、不读取、不解析任何 `.jn` 文件**；修改模块 B 的 `.jn` 私有函数对模块 A 的 Phase 1 `GlobalDeclTable` 产生 **0 差异**。
2. Phase 2b 屏障若因 `.jn` 私有 `import`（如 `import std.io`）补载新包，产出新的只读快照 `globalDeclTable`（绝不原地篡改已发布的 Phase 1 `phase1Table`）。

### 3.2 `CanonicalModule` 与 `buildCanonicalModule`（`compiler/src/module/canonical_merge.ts`）

```ts
export interface CanonicalImportRecord {
  readonly decl: CoreImportDecl | CoreImportCDecl;
  readonly sources: readonly ("jni" | "jn")[];
}

export interface CanonicalModule {
  readonly pkgId: PkgId;
  readonly pkgModKey: string;
  readonly module: string;
  readonly vis: "pub" | "pkg";
  readonly bpPath: string | null;
  readonly implPath: string | null;
  /** 唯一权威合并 Core AST（已 registerCanonicalCore 保证 coreOf(core) === core，已写模块身份与 declKey） */
  readonly core: CoreModuleFile;
  /** 去重后保留来源的 import / import c 记录 */
  readonly imports: readonly CanonicalImportRecord[];
  /** 独立保留的 .jni jenny_test 段（不进 core，不进 GlobalDeclTable 与 .jnsum） */
  readonly testSegs: readonly SurfaceModuleFile[];
  /** Phase 2c 配对校验产出的 E0114 / E0115 / E0317 诊断 */
  readonly pairDiagnostics: readonly SigMismatch[];
  /** 因 E0114 签名/形参不匹配而被毒化、未将 .jn 函数体移植到 .jni 声明头的函数（防级联伪报错） */
  readonly poisonedImplFns: readonly CoreFnDecl[];
  readonly pairClean: boolean;
}
```

**`buildCanonicalModule(bpDecl, implCore, resolved)` 字段归属真值表（严格对齐总计划 §4.1）**：

| AST 节点 / 字段 | 权威来源 | 合并与冲突处理口径 |
| :--- | :---: | :--- |
| `ModuleFile.pkgId` / `pkgModKey` / `span.file` | 装载器 | `span.file` 优先 `implPath`（有 `.jn` 时），无 `.jn` 取 `bpPath`；调用 `stampModuleIdentity` + `registerCanonicalCore` |
| `ModuleDecl` | `.jni`（无 `.jni` 取 `.jn`） | 两侧并存且路径不同已在 Phase 2b 报 `E0501` |
| `pub import` | `.jni` 100% | 门面重导出只认蓝图；`.jn` 多写报 `E0115` |
| `import`（非 `pub`） | 两侧并集（去重保来源） | ① 整模块导入按解析后 `target.pkgModKey` 去重，同目标存在完整路径与省略包名路径（如 `case.sub` vs `sub`）时保留较长路径并取 `.jni` 的 `isPub`，避免 `ModulePaths` 误报 `E0350`；② 成员导入按 `(targetKey, memberName)` 去重，**同名异源（如 `case.a.{Foo}` vs `case.b.{Foo}`）必须全部保留**以触发 `E0317`（锁定 `E0114-N14`/`E0317-N21`） |
| `import c` | 两侧并集（去重保来源） | 按 `(alias, target)` 去重，保留 `sources` |
| 配对 `FnDecl` 声明侧：`vis`、声明属性、`isConst`/`isIter`/`isAsync`、`typeParams`/`params`/`variadic`/`ret`、`contracts`、`pkgId` | `.jni` 100% | 私有函数取 `.jn`；**若该 `FnDecl`（或所属 `ImplDecl` 块头）命中 `E0114` 签名/形参不匹配，标记毒化**：`CanonicalModule.core` 保留 `.jni` 声明（`body: null`），不把错配 `.jn` 函数体嫁接到 `.jni` 形参上，阻断 `E0347`/`E0345` 级联伪报错 |
| 配对 `FnDecl` 实现侧：实现属性（`@safe`/`@trusted`）、`mask`、`decreases`、`body` | `.jn` 100% | `attrs = [...bpDeclAttrs, ...imImplAttrs]`；完整保留 `.jn` `mask` 与 `decreases`；`span` 取 `imFn.span`（缺体时取 `bpFn.span`） |
| `StructDecl` / `EnumDecl` / `ErrorDecl` / `TraitDecl`（含默认方法体） / `TypeAliasDecl` / `ConstDecl` / `StaticDecl` | `.jni` 100%（私有项取 `.jn`） | `.jn` 重述已报 `E0317`，合并时跳过重复节点不写入 `core` |
| 配对 `ImplDecl`（按 `canonicalImplPairKey + canonImplBoundsSuffix` 精确配对，**零 `implEntityKey`、零规则 B 兜底**） | 块头/约束/`delegate`/`AssocTypeBinding`/公开关联 `const` 取 `.jni`；方法体、私有关联 `const`（M10）、私有辅助方法取 `.jn` | Q5=5A 关联类型绑定 100% 取 `.jni`（`.jn` 重述报 `E0317`、`.jn` 单侧新增报 `E0115`）；方法逐名合并；同 `(pairKey, boundsSuffix)` 多固有块仅在同桶内按方法名合并 |
| 仅 `.jn` 有的 `ImplDecl` | `.jn`（受 Q8 校验） | 对外可见类型 `fn drop` 或对外 `impl Trait` 未在 `.jni` 声明报 `E0115`；私有类型/私有辅助固有方法/私有 Trait `impl` 合法保留 |
| `SpinIfDecl` | 严禁出现 | 进入合并前执行 `assertNoUnprunedSpinIf`，残余即抛内部错误 |
| `BlueprintAssert` / `BlueprintTestBlock` | 独立 `testSegs` | 严禁进入 `CanonicalModule.core`、`GlobalDeclTable` 与 `.jnsum` |

### 3.3 两阶段装载与三段式 Phase 2 时序

```mermaid
flowchart TD
    P0["Phase 0: 统一源发现（DiskAdapter / MemoryAdapter）\n读 Tapestry.toml / 铸造 pkgId、vis、grants、[ffi]、[build]\n仅枚举模块 stem(bpPath, implPath)，绝不打开任何 .jn"]
    P1A["Phase 1a: 100% 纯 .jni 解析\n仅解析全部 .jni 的 jenny_decl（物理坐标单次解析）与 jenny_test 分离\n执行 checkSpinIfInBlueprint；若 .jni 导入 std.* 则仅挂载 std 的 .jni"]
    P1B["Phase 1b: 铸造只读 GlobalDeclTable (phase1Table)\n统一写模块身份与 declKey 戳；建 declByKey、aliases、edges(source='jni')、\nfacadeExports、implIndex、implFilterFor、pkgGrants；constEvalStatus='unevaluated'"]
    P2A["Phase 2a: 独立 .jn 解析与第一类 @spin if 裁剪\n逐个解析 .jn（物理坐标单次解析），仅传入本模块 bpDecl 视图 + 本 .jn 增量视图\n调用 pruneSpinModule（跨模块常量失败关闭）；W* 警告不阻断 clean"]
    P2B["Phase 2b: 全局依赖屏障\n扫描所有裁剪后 .jn 的 import / import c（source='jn'）\n新露出未挂载依赖（如 std.*）补载其 .jni(Phase 1) + .jn(Phase 2a) 至不动点\n产出屏障后只读 globalDeclTable，统一校验 E0501(Q6/module头)/E0502/E0504/E0505"]
    P2C["Phase 2c: 逐模块名字解析、配对校验与 CanonicalModule 唯一合并\n1. 查 globalDeclTable 对 .jn 做 resolveModule（各 .jn 互相不可见）\n2. pairClean 时跑 blueprintSignatureMismatches（Q1-Q6, Q8, pub import 模块身份）\n3. 调用 buildCanonicalModule 产出唯一同构 CanonicalModule，挂到 LoadedModule.canonical / .file"]

    P0 --> P1A --> P1B --> P2A --> P2B --> P2C
```

### 3.4 新旧管线影子对拍方案（实现期执行并落日志）

在实现期编写临时对比脚本（不入库，跑在 `git archive` 导出副本对比 `develop @ 606905ab1` vs 本单提交态），对**全量 `spec_corpus` + `seed_10` + `library/std` 8 模块 + `D513`/`D515`/`R09` 探针**执行三维度影子对拍：
1. **诊断码集合**：以 `impact_scan.ts` 全量比对 `file:line:col code` 多重集，核对每一条差异均落在 `impact-predict`（Q5、Q8、`D513`、`D515`、`R09`）且预期外差异 = **0**；
2. **`FlowImpl` 摘要**：对比 `checkModuleReport(...).flowImpls` 的每函数键与视图流集合，确认在全部未改动合法单元上 **0 差异**；
3. **效果集 `EffectReport`**：对比 `sets` / `typeDropEff` / `diags` 的能力标签集合，确认在全部未改动合法单元上 **0 差异**（若 `D515` 修复使原先跳过的 `.jni` 蓝图恢复参与分析，则单独记录正向恢复项）。

---

## 4. 全仓触点扫描与流水线逐阶段核对（SOP §4.2 第 2、3 项）

### 4.1 流水线逐阶段下游消费方核对（对照 `compiler_architecture_guide.md` §1）

| 流水线阶段 | 涉及模块 | 核对结论（无平行表 / 无第二套裸名表 / E37 & E43） |
| :--- | :--- | :--- |
| **1. 前端解析与门禁** | `check_file.ts`、`frontend/blueprint_signature.ts`、`frontend/feature_gate.ts`、`frontend/module_scope.ts`、`verify/syntax_checker.ts` | 删 `segmentFileAst` 重解析与 `buildImAssocView`；`check_file.ts` 统一修 3 处 `D515` 条件；`syntax_checker.ts` 补 `.jni` 无 `pub` `fn drop` 的 `E0104` 对称；零新增平行表 |
| **2. Core 去糖、包与名字解析** | `core/lower.ts`、`module/package.ts`、`module/global_decl_table.ts`（新）、`module/canonical_merge.ts`（新）、`resolve/stamp_package.ts`、`resolve/resolver.ts`、`resolve/module_paths.ts` | `core/lower.ts` 增 `registerCanonicalCore` 复用已有 `memo` `WeakMap`（`E37` 0 新增状态）；删 `mergePairedAst`；`GlobalDeclTable` 与 `CanonicalModule` 全程只读、按 `PkgModKey`/`DeclKey` 索引，无按裸名索引表；`stampPackage` 对已完成 Phase 2c 的包直接复用已有 `declKey` 戳，不重复写 |
| **3. 中立纯语义层（E43）** | `sema/check.ts`、`sema/spin_prune.ts`、`sema/type_subst.ts`、`sema/bound_alias.ts`、`sema/user_eq.ts` | `sema/check.ts` 删 `pkg === null` 平行配对分支；`spin_prune.ts` 已有跨模块常量 `E0109` 失败关闭与完整本模块视图；`type_subst.ts` / `bound_alias.ts` 仅被 `canonical_merge.ts` / `blueprint_signature.ts` 复用，不修改中立层导入方向（`E43` 全绿） |
| **4. 静态验证层（`verify/`）** | `decl_check/*`、`borrow_cfg/build.ts`、`ownership/*`、`effect_inferencer.ts`、`bounds_prover.ts`、`safe_attr.ts`、`gc/*`、`ffi/unsafe_boundary.ts`、`spec_purity.ts` | 全部消费 `CanonicalModule.core`（`span.file = implPath`，`TraitDecl` 默认体已直入 `borrow_cfg/build.ts:1875`）；`LoadedModule` 暂留只读 `bpFile`/`implFile` 供 `gc_policy.ts`/`gc_cycle_graph.ts`/`spec_purity.ts` 过渡至 `R2c`，零回归 |
| **5. 共用降级层（`backend/lower/`）** | `lower/index.ts`、`lower/mono.ts`、`lower/layout.ts`、`lower/cleanup.ts`、`lower/gc_*.ts` | 仅通过 `prepareCheckedCoreProgram` 消费 `CanonicalModule.core` 与 `testSegs`，不改代码；`E43` 0 违规 |
| **6. 双后端、运行时、FV 与工具** | `backend/js/{corpus,gen,run}.ts`、`backend/c99/{context,emit_stmt,emit_modules}.ts`、`fv/{index,call_graph}.ts`、`jenny_cli.ts`、`tools/{impact_scan,spec_corpus,solver_diff,skip_gate_lib}.ts` | `corpus.ts` 删平行自解析，切统一内存/磁盘适配器；`prepareCheckedCoreProgram` 将配对 `canonical.core` 入 `coreFiles`、`testSegs` 入 `blueprintFiles`/`entryBlueprintFiles`（避开 `c99/context.ts:1013`、`c99/emit_stmt.ts:4047`、`fv/call_graph.ts:416` 的 `bpSet` 跳过与 `resolveEffectiveFnContracts` 双份合取）；其余工具不改签名，向后兼容 |

### 4.2 全仓 `rg` 检索触点矩阵（SOP §4.2 第 3 项：每个命中文件均给出“改 / 不改”理由）

#### 检索 A：`rg -n "mergePairedAst|buildImAssocView|pairedBlueprints|bpFile|implFile" compiler/src/ compiler/tools/ compiler/tests/`

| 命中文件 | 改 / 不改 | 理由 |
| :--- | :---: | :--- |
| `compiler/src/module/package.ts` | **改** | 删除 `mergePairedAst`；重构为 Phase 0/1/2a/2b/2c 与统一磁盘/内存适配器；`LoadedModule` 挂 `canonical` 与只读 `bpFile`/`implFile` |
| `compiler/src/frontend/blueprint_signature.ts` | **改** | 删除 `buildImAssocView`；落地 Q5、Q8、`pub import` 模块身份比对与 `.jni` `fn drop` `E0114` 对称 |
| `compiler/src/sema/check.ts` | **改** | 入口与依赖统一消费 `CanonicalModule`；删除 `pkg === null` 平行配对分支；消费 Phase 2c `pairDiagnostics` |
| `compiler/src/resolve/stamp_package.ts` | **改** | 适配 Phase 1/2c 已完成 `declKey` 戳的 `LoadedPackage`，避免对 `CanonicalModule` 重复按旧双树路径写戳 |
| `compiler/src/verify/syntax_checker.ts` | **改** | `checkMissingImpls`（`E0104`）补齐 `.jni` 中省略 `pub`/`pkg` 的固有 `fn drop` 校验；`checkMissingEnsures` 兼容 `CanonicalModule` |
| `compiler/src/sema/spin_prune.ts` | **不改**（仅更新注释） | 已完整接收配对 `.jni` 声明视图并对跨模块常量失败关闭（`:665,720`）；仅清理文件头注释中对 `mergePairedAst` 的旧提及 |
| `compiler/src/frontend/module_scope.ts` | **不改** | `segBlueprints` 仍用于 `jenny_test` 段单向取同文件 `jenny_decl`（`D416`），留至 `R2b` `TestUnit` 升级时统一调整 |
| `compiler/src/verify/ffi/unsafe_boundary.ts` | **不改** | 交接单 §3 明确留给 `R2c`；`CanonicalModule.core` 已携带 `.jni` `@unsafe_api` 与 `.jn` `mask`，兼容现有入参 |
| `compiler/src/verify/spec_purity.ts` | **不改** | 交接单 §3 明确留给 `R2c`；`LoadedModule` 暂留只读 `bpFile`/`implFile` 保持完全兼容 |
| `compiler/src/verify/gc/gc_policy.ts` | **不改** | 交接单 §3 明确留给 `R2c`；暂读只读 `bpFile`/`implFile` 保持跨文件 `E0520` span 零偏移 |
| `compiler/src/verify/gc/gc_cycle_graph.ts` | **不改** | 交接单 §3 明确留给 `R2c`；暂读只读 `bpFile`/`implFile` 零回归 |
| `compiler/src/backend/js/run.ts` | **不改** | 交接单 §3 明确留给 `R2c`（`:1170` 运行时重解析留待 `R2c` 迁移至 `SpunCanonicalModule`） |
| `compiler/src/jenny_cli.ts` | **不改** | 依赖 `check_file.ts` 的 `FrontendResult` 与 `prepareCheckedCoreProgram`，接口保持兼容；`:897` 读只读 `bpFile` 留待 `R2c` |
| `compiler/tools/solver_diff.ts` | **不改** | 离线对比工具，使用 `check_file.ts` 公开 `toFileSpan` 与 `checkModule`，保持兼容（留 `R2c` 清理） |
| `compiler/tests/c99/d495_fn_type_impl_overlap_tests.ts` | **不改** | 注释提及 `mergePairedAst`，测试本体锁定 `canonicalImplPairKey`/`implEntityKey` 与 `K04`/`Q22`，应继续全绿 |
| `compiler/tests/c99/p06_2_fmt_interp_tests.ts` | **不改**（按需核对） | 仅构造手工 `LoadedModule` 测 `@std_fmt_sink`；`LoadedModule.canonical` 设为可选以兼容手工夹具 |
| `compiler/tests/c99/d496_trait_const_param_rebind_tests.ts` | **不改** | 仅局部变量名 `implFile`，与 `LoadedModule` 无关 |
| `compiler/tests/sema/syntax_tests.ts` | **改** | 保留 `D94` 回归测试并新增 Q5/Q8/`D513`/`D515`/`R09`/`CanonicalModule` 架构不变量单测 |

#### 检索 B：`rg -n "kind:\s*\"(ModuleFile|FnDecl|ImplDecl)\"" compiler/src/` 与 `rg -n "\.\.\.(it|im|bp|d|fn|m|f|file|core|impl|decl)\b" compiler/src/{module,frontend/blueprint_signature.ts,resolve/stamp_package.ts,sema/check.ts,check_file.ts}`

| 命中文件 | 改 / 不改 | 理由 |
| :--- | :---: | :--- |
| `compiler/src/module/package.ts` | **改** | 删 `mergePairedAst` 的全部 `{ ...it }` / `{ ...m }` 浅拷贝与 `ModuleFile` 构造；改由 `canonical_merge.ts` 单点构造 `CanonicalModule` |
| `compiler/src/frontend/blueprint_signature.ts` | **改** | 删 `buildImAssocView` 的 `{ ...it, members }` / `{ ...im, items }` 浅拷贝 |
| `compiler/src/core/ast.ts` / `frontend/surface_ast.ts` | **不改** | 仅类型定义，不新增 AST 节点 kind 或破坏 `NON_CHILD_KEYS` |
| `compiler/src/core/lower.ts` | **改** | 新增 `registerCanonicalCore(core)` 复用已有 `memo` `WeakMap`，避免 `coreOf(canonical.core)` 二次降级或丢 `declKey` |
| `compiler/src/check_file.ts` | **改** | 删 `segmentFileAst`；`loadFile` 单次物理坐标解析；修 3 处 `D515`；入口消费 `CanonicalModule`；`prepareCheckedCoreProgram` 切 `canonical.core` + `testSegs` |
| `compiler/src/sema/check.ts` | **改** | 保留 `traitDefaultOnly` 供 `R2b` 前依赖过渡；入口直消费 `CanonicalModule`；删 `pkg === null` 平行配对分支 |
| `compiler/src/frontend/rd_parser.ts` / `syntax/core_decl/index.ts` / `frontend/ast_printer.ts` | **不改** | 语法解析与打印不涉及配对合并 |
| `compiler/src/verify/borrow_cfg/build.ts` / `backend/js/gen.ts` / `backend/c99/context.ts` / `sema/predicates.ts` / `sema/builtins_ast.gen.ts` | **不改** | 仅构造合成测试包装 `FnDecl`/`ModuleFile` 或内建生成物，不受影响 |

#### 检索 C：`rg -n "loadPackage|checkerVerdict|prepareCheckedCoreProgram|toFileSpan" compiler/src/ compiler/tools/`

| 命中文件 | 改 / 不改 | 理由 |
| :--- | :---: | :--- |
| `compiler/src/backend/js/corpus.ts` | **改** | 删除 `:115-158` 平行自解析，改为统一调用 `loadPackage`（磁盘单元）与 `loadPackageFromMemory`（内存单元） |
| `compiler/src/check_file.ts` | **改** | 见上表；保持 `toFileSpan`、`loadFile`、`checkFile`、`frontendRun`、`prepareCheckedCoreProgram`、`inspectModuleStaticSummary` 导出签名稳定 |
| `compiler/tools/{impact_scan,spec_corpus,c99_diff,arena_elide_diff,skip_gate_lib}.ts` | **不改** | 全部经 `check_file.ts` / `package.ts` / `corpus.ts` 稳定公开入口接入，自动受益于统一管线 |

---

## 5. 逐文件清理清单（Q5=5A 语料与单测迁移）

**检索口径（供验收线同口径复核）**：
- 检索目录：`compiler/tests/`、`library/`、`benchmarks/`、`docs/tests/`；
- 检索方式：遍历全部同干配对 `.jn` + `.jni`，使用编译器自身 `extractSegments` + `lex` + `parseTokens` 解析 `.jni`（仅 `jenny_decl`/`jenny` 围栏）与 `.jn`，检查 `ImplDecl.members` 中 `kind === "AssocTypeBinding"` 在两侧的分布；另对 `compiler/tests/**/*.ts` 执行 `rg -n "jenny_decl" compiler/tests/ --glob "*.ts" -l | xargs rg -n "type\s+\w+\s*="`。

| 类别 | 文件清单（共 31 处） | 处置方案 |
| :--- | :--- | :--- |
| **Q5 原省略反例转正/重构（1 处）** | `compiler/tests/spec_corpus/E0511/E0511-N7/{case.jn,case.jni}` | 原用例测试“.jni 有 `type Item = str`、.jn 省略报 `E0511`”；Q5=5A 下此写法现已合法零诊断。将 `E0511-N7` 改为测试“`.jni` 本身遗漏 `type Item` 绑定报 `E0511`”，同时新增 `E0511-P4`（或 `E0114-P34`）锁住 Q5 省略绑定零诊断双端通过 |
| **Q5 原重述不一致 `E0114` 迁转 `E0317`（8 处）** | `E0114-N25`、`N27`、`N28`、`N29`、`N30`、`N31`、`N34`、`N35`（均位于 `compiler/tests/spec_corpus/E0114/`） | 这 8 例专测 `.jn` 重述不一致 `type Item = ...` 报 `E0114`；Q5=5A 下配对 `.jn` 重述 `.jni` 已声明关联类型绑定统一报 `E0317`（与 `R1-2` Q4=4A 清理 `E0114-N18..N24`/`N36..N41` 同口径）：从 `E0114/` 退役，并在 `E0317/` 新增 `E0317-N57`（同类型重述）、`E0317-N58`（异类型重述）、`E0317-N59`（跨模块泛型重述）锁死 Q5 禁重述 |
| **Q5 清理 `.jn` 冗余重述、保留原测试语义（21 处）** | `E0114-N26`、`N32`、`N33`；`E0114-P11`～`P20`、`P23`、`P24`；`E0207-N77`、`N79`、`P33`、`P34`；`E0345-N352`、`N353` | 这些用例测试的是 `Self.Item` 展开、`Holder.Item` 归一、形参改名、`E0207` 逃逸与 `E0345` 歧义，此前仅因 `E0511` 被迫在 `.jn` 重述 `type Item = ...`；删去 `.jn` 中冗余 `AssocTypeBinding` 行后继续锁定各自原始目标（同步验证 `E0114-P11` 在 `p1a_lower_tests.ts:222` 保持全绿） |
| **TS 内联单测清理（1 处）** | `compiler/tests/sema/flow_summary_tests.ts:1610-1611` | 删去内联配对 `.jn` 字符串中冗余的 `type Item = str;` |

---

## 6. 必做失败关闭防线清单（Fail-Closed Checklist，按 AST 消费点与管线阶段清点）

实现期 G4 须逐号回填 `文件:行号`：

| 编号 | 阶段 / AST 消费点 | 失败关闭防线要求 | 违例行为（诊断码 / 内部断言） |
| :--- | :--- | :--- | :--- |
| **FC-1** | Phase 1 纯 `.jni` 装载（`global_decl_table.ts` / `package.ts`） | Phase 1 严禁打开或解析任何 `.jn` 文件；`.jni` 中任何 `@spin if` 或 `const { ... }` 阻断 `clean` 标志，不得静默进入 `GlobalDeclTable` 合法声明 | 报 `E0105_JNI_PARSE_ERROR` 并置 `bpDecl.clean = false` |
| **FC-2** | Phase 1 `GlobalDeclTable` 只读性与 `.jni` `const` 求值时机 | `GlobalDeclTable` 所有字段与集合只读；`.jni` 顶层 `const` 标记 `constEvalStatus: "unevaluated"`，Phase 1 不执行跨模块 CTFE；Phase 2b 扩展返回新表，绝不回写 `phase1Table` | 架构锁单测断言改 B.jn 私有函数对 A 的 `phase1Table` 0 变更 |
| **FC-3** | Phase 2a 裁剪跨模块常量隔离（`spin_prune.ts`） | 裁剪 `.jn` 仅传入本模块 `bpDecl` 视图 + 本 `.jn` 增量视图，绝不传入其他模块 `.jni`/`.jn`；引用跨模块常量或未声明名失败关闭 | 跨模块常量报 `E0109` / 未知标识符报 `E0347`；进 Phase 2c 前 `assertNoUnprunedSpinIf` 残余抛内部错误 |
| **FC-4** | Phase 2b 全局依赖屏障不动点（`package.ts`） | 裁剪后新露出的 `.jn` 私有 `import`（含 `std.*`）循环补载至不动点（带已访包集防死循环）；环、未导出、未登记 FFI、无 `.jni` 模块导入在进入 Phase 2c 前统一判清 | 分别报 `E0502` / `E0504` / `E0505` / `E0501`；未知本地根名报 `E0347`，绝不静默滑入 `unloaded` |
| **FC-5** | Phase 2c `buildCanonicalModule` 消费 `ImplDecl`（`canonical_merge.ts`） | 废除按源码文字的 `implEntityKey` 与规则 B 兜底；按 `canonicalImplPairKey + canonImplBoundsSuffix`（展开别名 + `declKey`）精确配对；未匹配 `.jn` 块绝不跨约束块复制方法 | 关闭 `D513`；配对键未展开或跨约束块不合并，缺失方法由 `E0104` / 约束差异由 `E0114` 精确报告 |
| **FC-6** | Phase 2c `buildCanonicalModule` 消费 `FnDecl`（含 `mask`/`decreases`/属性/契约） | 声明侧 100% 取 `.jni`、实现侧（实现属性、`mask`、`decreases`、`body`）100% 取 `.jn`；若 `pairDiagnostics` 对该函数/所属 `ImplDecl` 已报 `E0114` 签名或形参错配，**禁止**将错配 `.jn` `body` 嫁接到 `.jni` 形参头（置毒化） | 正常配对完整保留 `mask`/`decreases` 与 `.jni` 契约；错配函数仅报 `E0114` 不产生伪 `E0347`/`E0345` 级联 |
| **FC-7** | Phase 2c `buildCanonicalModule` 消费 `ImportDecl` / `ImportCDecl` | `pub import` 100% 取 `.jni`；非 `pub` `import` 按 `(resolvedTargetKey, memberName)` 去重并保留来源；**同模块内同名异源成员导入（如 `case.a.{Foo}` vs `case.b.{Foo}`）严禁去重**；整模块同目标不同前缀写法归一为较长路径防 `E0350` | 同名异源必触发 `E0317`；`R09` 省略包名零误报 `E0115`/`E0317`/`E0350`；整模块 `pub import` 不放行 `.jn` 成员 `pub import`（守住 `R1-2` `F1`） |
| **FC-8** | Phase 2c Q5 关联类型绑定消费点（`blueprint_signature.ts` + `canonical_merge.ts` + `decl_rules.ts`） | 配对 `impl` 中 `.jn` 重述 `.jni` 已声明 `AssocTypeBinding` 一律报 `E0317`；`.jn` 单侧声明未出现在 `.jni` 的 `AssocTypeBinding` 报 `E0115`；`CanonicalModule` 100% 沿用 `.jni` 绑定使 `checkTraitImpl` 不误报 `E0511` | 重述报 `E0317_DUPLICATE_NAME`，单侧新增报 `E0115_PUB_ITEM_NOT_IN_BLUEPRINT`，`.jni` 自身缺失仍由 `checkTraitImpl` 报 `E0511` |
| **FC-9** | Phase 2c Q8 析构钩子 `fn drop` 与对外 `impl Trait` 消费点（`blueprint_signature.ts` + `syntax_checker.ts`） | 经 `resolveImplTargetType` 展开别名与泛型头：① `.jni` `pub`/`pkg` 类型的固有 `fn drop`（含无 `pub`/`pkg` 修饰符）仅在 `.jn` 出现必报 `E0115`；② 对外可见 Trait（含内建/导入/`.jni` `pub`/`pkg` Trait，不含 `.jn` 私有 Trait）对对外可见类型（不含 `.jn` 私有类型）的 `impl Trait for T` 仅在 `.jn` 出现必报 `E0115`；③ `.jni` 声明的无 `pub` `fn drop` 纳入 `E0114` 签名校验与 `E0104` 缺体校验 | 违例报 `E0115_PUB_ITEM_NOT_IN_BLUEPRINT` / `E0114` / `E0104`；私有类型、私有辅助固有方法与 `.jn` 私有 Trait `impl` 合法放行 |
| **FC-10** | `D515` 解析期警告与阻断错误分离（`check_file.ts:259,286,434` + `package.ts`） | 所有放行条件统一使用 `!parseDiagnostics.some((d) => blocksSema(d.code))`；`W*` 警告（如 `W0304`）正常上报至 CLI 结果但绝不置 `clean = false`、绝不跳过 `@spin if` 检查/裁剪或蓝图配对合并 | `V8` 双端零错误通过、`V11` 精确报 `E0345` + `W0304` |
| **FC-11** | `coreOf` 对象身份一致性与 `jenny_test` 隔离（`core/lower.ts` + `check_file.ts`） | `buildCanonicalModule` 产出 `core` 后调用 `registerCanonicalCore(core)` 使 `coreOf(core) === core`；`jenny_test` 仅存于 `testSegs`，严禁并入 `CanonicalModule.core` / `GlobalDeclTable`，检查时仅以同文件 `bpDecl.bpFile` 为可见蓝图（不暴露 `.jn` 私有 `fn assert` 等，`D416`） | 入口与依赖经同一 `buildCanonicalModule` 同构；`jenny_test` 隔离不退化 |
| **FC-12** | 统一内存适配器与无清单单文件模式（`package.ts` + `corpus.ts` + `sema/check.ts`） | 磁盘包、无清单单文件、`corpus.ts` 内存单元与直调 `checkModule(impl, [bp])` 全部经同一 Phase 1 → 2c 管线，零平行配对逻辑；无清单单文件保留 Q6=6A-2 豁免允许写 `pub` | 删尽 `corpus.ts:115-158` 与 `sema/check.ts:421-432` 平行分支 |
| **FC-13** | C99 / FV `CheckedCoreProgram` 边界防双契约（`check_file.ts#prepareCheckedCoreProgram`） | 配对模块将 `canonical.core` 入 `coreFiles`（不入 `blueprintFiles`），将 `testSegs` 入 `coreFiles` + `blueprintFiles` + `entryBlueprintFiles`；纯 `.jni` 模块才将 `bpFile` 入 `blueprintFiles` | `resolveEffectiveFnContracts` 0 双份合取；`c99` `all_fns` 与 `fv` `entryImplFiles` 不被 `bpSet` 误跳过 |
| **FC-14** | 零新增模块级可变状态与单向导入边界（`E37` + `E43`） | `global_decl_table.ts`、`canonical_merge.ts` 零模块级可变状态；不反向引入 `verify/` 至中立 `sema/` 或 `backend/lower/`/`backend/c99/` | `regress` `E37`、`E43` 全绿，`regress --full` 5 遍零漂移 |

---

## 7. 影响面预测（`impact-predict`）

> **说明**：
> - `impact_scan.ts` 仅比对基准树与当前树中**内容完全相同**的 `.jn`/`.jni` 文件（排除 `docs/design/archive/`）。§5 中将随本单修改的 30 个 `spec_corpus` 文件因两侧内容不同不参与未改动对比，不列入下表。
> - 以下全部路径均在 `HEAD = 606905ab1` 上实测基线诊断后精确归类：
>   - **`expected_new_reject`（2 文件）**：`docs/tests/2026-12-01_s2_7_1_fallback_trace_probes/pair/case.{jn,jni}` 基线 `errors=0`，因 `Hk` 为 `.jni` `pub struct` 而 `fn drop` 仅写在 `.jn`，Q8 生效后新增 `E0115`；
>   - **`expected_new_accept`（5 文件）**：`docs/tests/2026-12-16_front_r1_2_probes/R09/{case.jn,fac.jn,fac.jni,sub.jn,sub.jni}` 基线因 `pub import case.sub.{h, k}` vs `pub import sub.{k, h}` 报 `E0115`/`E0317`，`pub import` 按解析后模块身份比对与去重后全部转为 `errors=0`；
>   - **`expected_other_change`（27 文件）**：其余 10 个 `docs/tests/` 历史探针包在 `R1-2` 后基线已含 `E0317`/`E0115`，Q8 对其仅写在 `.jn` 的 `fn drop` 或对外 `impl Trait` 额外新增 `E0115`（均属已知历史探针，不改历史归档文件）。

```json impact-predict
{
  "expected_new_reject": [
    "docs/tests/2026-12-01_s2_7_1_fallback_trace_probes/pair/case.jn",
    "docs/tests/2026-12-01_s2_7_1_fallback_trace_probes/pair/case.jni",
    "docs/tests/2026-12-16_front_r1_1_probes/H07_jn_spec_paired_callee/case.jn",
    "docs/tests/2026-12-16_front_r1_1_probes/H07_jn_spec_paired_callee/case.jni"
  ],
  "expected_new_accept": [
    "docs/tests/2026-12-16_front_r1_2_probes/R09/case.jn",
    "docs/tests/2026-12-16_front_r1_2_probes/R09/fac.jn",
    "docs/tests/2026-12-16_front_r1_2_probes/R09/fac.jni",
    "docs/tests/2026-12-16_front_r1_2_probes/R09/sub.jn",
    "docs/tests/2026-12-16_front_r1_2_probes/R09/sub.jni"
  ],
  "expected_other_change": [
    "compiler/tests/spec_corpus/E0114/E0114-N26/case.jni",
    "compiler/tests/spec_corpus/E0114/E0114-N32/case.jni",
    "compiler/tests/spec_corpus/E0114/E0114-N33/case.jni",
    "compiler/tests/spec_corpus/E0207/E0207-N79/case.jni",
    "compiler/tests/spec_corpus/E0213/E0213-N7/case.jn",
    "compiler/tests/spec_corpus/E0213/E0213-N7/case.jni",
    "compiler/tests/spec_corpus/E0301/E0301-N4/case.jn",
    "compiler/tests/spec_corpus/E0301/E0301-N4/case.jni",
    "compiler/tests/spec_corpus/E0305/E0305-N35/case.jn",
    "compiler/tests/spec_corpus/E0305/E0305-N35/case.jni",
    "compiler/tests/spec_corpus/E0317/E0317-N19/case.jn",
    "compiler/tests/spec_corpus/E0317/E0317-N19/case.jni",
    "compiler/tests/spec_corpus/E0345/E0345-N352/case.jni",
    "compiler/tests/spec_corpus/E0345/E0345-N353/case.jni",
    "compiler/tests/spec_corpus/E0501/E0501-N3/a1.jn",
    "compiler/tests/spec_corpus/E0501/E0501-N3/a1.jni",
    "compiler/tests/spec_corpus/E0501/E0501-N3/a2.jn",
    "compiler/tests/spec_corpus/E0501/E0501-N3/a2.jni",
    "compiler/tests/spec_corpus/E0514/E0514-N2/src_a.jn",
    "compiler/tests/spec_corpus/E0514/E0514-N2/src_a.jni",
    "compiler/tests/spec_corpus/E0514/E0514-N2/src_b.jn",
    "compiler/tests/spec_corpus/E0514/E0514-N2/src_b.jni",
    "compiler/tests/spec_corpus/E0515/E0515-N66/case.jn",
    "compiler/tests/spec_corpus/E0515/E0515-N66/case.jni",
    "docs/tests/2026-11-28_s2_4_3_gc_jrt_runtime_acceptance_probes/pair/case.jn",
    "docs/tests/2026-11-28_s2_4_3_gc_jrt_runtime_acceptance_probes/pair/case.jni",
    "docs/tests/2026-12-01_s2_7_2_domain_end_probes/pkg/case.jn",
    "docs/tests/2026-12-01_s2_7_2_domain_end_probes/pkg/ringlib/ringlib.jn",
    "docs/tests/2026-12-01_s2_7_2_domain_end_probes/pkg/ringlib/ringlib.jni",
    "docs/tests/2026-12-02_d332_release_abort_probes/pkg/bomblib/bomblib.jn",
    "docs/tests/2026-12-02_d332_release_abort_probes/pkg/bomblib/bomblib.jni",
    "docs/tests/2026-12-02_d332_release_abort_probes/pkg/case.jn",
    "docs/tests/2026-12-09_ref_1a_d424_t22_todyn_acceptance_probes/h05_jni_pair/case.jn",
    "docs/tests/2026-12-09_ref_1a_d424_t22_todyn_acceptance_probes/h05_jni_pair/lib.jn",
    "docs/tests/2026-12-09_ref_1a_d424_t22_todyn_acceptance_probes/h05_jni_pair/lib.jni",
    "docs/tests/2026-12-09_ref_1b_d413_t20_agg_dyn_layout_acceptance_probes/h05_jni_pair/case.jn",
    "docs/tests/2026-12-09_ref_1b_d413_t20_agg_dyn_layout_acceptance_probes/h05_jni_pair/lib.jn",
    "docs/tests/2026-12-09_ref_1b_d413_t20_agg_dyn_layout_acceptance_probes/h05_jni_pair/lib.jni",
    "docs/tests/2026-12-09_ref_4a_d393_solver_linear_acceptance_probes/H06_pair/case.jn",
    "docs/tests/2026-12-09_ref_4a_d393_solver_linear_acceptance_probes/H06_pair/case.jni",
    "docs/tests/2026-12-10_ref_2_ownership_dag_and_cfg_acceptance_probes/H04_pair/case.jn",
    "docs/tests/2026-12-10_ref_2_ownership_dag_and_cfg_acceptance_probes/H04_pair/case.jni",
    "docs/tests/2026-12-10_ref_3_c99_emit_expr_split_acceptance_probes/H02_pkg/src/m1.jn",
    "docs/tests/2026-12-10_ref_3_c99_emit_expr_split_acceptance_probes/H02_pkg/src/m1.jni",
    "docs/tests/2026-12-10_ref_3_c99_emit_expr_split_acceptance_probes/H02_pkg/src/main.jn",
    "docs/tests/2026-12-10_ref_3_c99_emit_expr_split_acceptance_probes/H02_pkg/src/qual.jn",
    "docs/tests/2026-12-10_ref_3_c99_emit_expr_split_acceptance_probes/H04_samename/src/m1.jn",
    "docs/tests/2026-12-10_ref_3_c99_emit_expr_split_acceptance_probes/H04_samename/src/m1.jni",
    "docs/tests/2026-12-10_ref_3_c99_emit_expr_split_acceptance_probes/H04_samename/src/main.jn",
    "docs/tests/2026-12-10_ref_3_c99_emit_expr_split_acceptance_probes/H04b_shadow/src/m1.jn",
    "docs/tests/2026-12-10_ref_3_c99_emit_expr_split_acceptance_probes/H04b_shadow/src/m1.jni",
    "docs/tests/2026-12-10_ref_3_c99_emit_expr_split_acceptance_probes/H04b_shadow/src/main.jn",
    "docs/tests/2026-12-10_std_bugfix_1_slice_str_contract_cli_probes/h05_inv_pub/h05.jn",
    "docs/tests/2026-12-10_std_bugfix_1_slice_str_contract_cli_probes/h05_inv_pub/h05.jni",
    "docs/tests/2026-12-10_std_bugfix_1_slice_str_contract_cli_probes/h07_two_traits_same_target/t.jn",
    "docs/tests/2026-12-10_std_bugfix_1_slice_str_contract_cli_probes/h07_two_traits_same_target/t.jni",
    "docs/tests/2026-12-15_d491_c99_const_recv_method_acceptance_probes/h11_contract_mod/src/main.jn",
    "docs/tests/2026-12-15_d491_c99_const_recv_method_acceptance_probes/h11_contract_mod/src/main.jni",
    "docs/tests/2026-12-16_front_r1_2_probes/H01/case.jn",
    "docs/tests/2026-12-16_front_r1_2_probes/H01d/case.jn",
    "docs/tests/2026-12-16_front_r1_2_probes/H02/case.jn",
    "library/archive/v2.0_std/prim/limits.jn",
    "library/archive/v2.0_std/prim/limits.jni"
  ]
}
```

---

## 8. 探针维度与验收矩阵规划

| 维度 | 正反例覆盖 | 落位 |
| :--- | :--- | :--- |
| **Q5 关联类型绑定沿用与禁重述** | ① `.jni` 写 `type Item = str`、`.jn` 省略：零诊断 + `jrt`/`C99` 双端断言值（含 `Self.Item`、具体投影 `Holder.Item`、泛型 `Vec<T>`、跨模块别名）；② `.jn` 同类型重述报 `E0317`；③ `.jn` 异类型重述报 `E0317`；④ `.jn` 单侧写 `.jni` 未声明的 `type Item = str` 报 `E0115`；⑤ `.jni` 自身漏写 `type Item` 仍报 `E0511` | `spec_corpus`（`E0317-N57..N59`、`E0511-N7`/`P4`、`E0115-N20`）+ `syntax_tests.ts` + C99/jrt 双端测试 |
| **Q8 `fn drop` 与对外 `impl Trait`** | ① `.jni` `pub`/`pkg` `struct`/`enum`/`error`（含泛型与类型别名）的 `fn drop`（含无 `pub` 修饰）仅在 `.jn` 报 `E0115`，写入 `.jni` 后零诊断双端触发析构；② 对外 Trait（用户 `pub`/`pkg`、跨模块导入、内建 `Display`/`Eq`）为对外类型 `impl Trait for T` 仅在 `.jn` 报 `E0115`，写入 `.jni` 后通过；③ `.jn` 私有类型 `fn drop` / 私有辅助固有方法 / `.jn` 私有 Trait `impl` 合法通过；④ `.jni` 写无 `pub` `fn drop` 而 `.jn` 漏实现报 `E0104`、签名不符报 `E0114` | `spec_corpus`（`E0115-N21..N25`、`E0115-P6..P8`）+ `syntax_tests.ts` |
| **`D513` 声明身份配对合并** | `K04`（`.jni` `impl W<m.S1>` vs `.jn` 成员导入 `impl W<S1>`）、`Q05`/`Q22`（类型别名写法）、跨模块导入调用与配对 `impl` 私有关联 `const`（M10）+ `mask`/`decreases` 合并保留 | `syntax_tests.ts` + `d495_fn_type_impl_overlap_tests.ts` + 双端校验 |
| **`D515` `.jni` 解析期警告不跳过蓝图** | `V8`（`.jni` 含 `W0304` + 合法 `requires n > 100` → `jrt` + `C99` 双端零错误通过且报 `W0304`）、`V11`（`.jni` 含 `W0304` + 非法 `requires n` → 报 `E0345` + `W0304`）、对照 `V9` / `V12`；另补 `.jn` 含 `W0304` + `@spin if` 仍正常裁剪的同源格 | `syntax_tests.ts` + C99/jrt 双端测试 |
| **`R1-2` 告知项 #1（`R09`）** | 成对同构探针：`.jni` `pub import case.sub.{h, k}` vs `.jn` `pub import sub.{k, h}` 与反向写法、整模块 `pub import case.sub` vs `pub import sub` 均零诊断（无 `E0115`/`E0317`/`E0350`）；同时锁定 `F1` 整模块不放行成员 `pub import` 仍报 `E0115` | `spec_corpus`（`E0115-P9`）+ `syntax_tests.ts` |
| **架构不变量与统一适配器锁** | ① 改模块 B 的 `.jn` 私有函数，模块 A 的 Phase 1 `phase1Table` 全量恒等（且 Phase 1 0 次读 `.jn`）；② 入口与依赖经同一 `buildCanonicalModule` 产出同构 `FnDecl`（`vis`/`attrs`/`contracts`/`mask`/`decreases`/`body` 逐项一致）；③ 内存适配器 `loadPackageFromMemory` 与磁盘 `loadPackage` 产出同构诊断；④ `E37`、`E43`、`regress --full` 5 遍 0 漂移 | `compiler/tests/sema/canonical_module_tests.ts`（新建并接入 `regress.ts` 或并入 `syntax_tests.ts` 保持 `regress` 52/52 目录稳定） |
| **G4 撤回变异（规划 4 刀）** | M1 撤回 Q5 禁重述（`E0317-N57` 变红）；M2 撤回 Q8 `drop`/`impl Trait` 检查（`E0115-N21`/`N23` 变红）；M3 撤回 `D515` `blocksSema` 放行条件（`V8`/`V11` 变红）；M4 撤回 `pub import` 模块身份归一（`R09`/`E0115-P9` 变红） | G4 导出副本实测 |

---

## 9. 确认项（SOP §4.2 两节口径）

## 待用户裁定项

无。

（本单涉及的 Q5=5A、Q8 规则与 `E0115` 诊断码归属、`pub import` 按解析后模块身份比对、`GlobalDeclTable` / `CanonicalModule` 字段归属、关闭 `D513`/`D515` 与 `R2a`/`R2b`/`R2c` 边界，均已在 2026-12-16 用户拍板的总计划 v2、`R0` 留档、`R1-2` 复核报告与本单交接单中明确裁定。）

## 请验收线确认项

1. **Q5 `.jn` 单侧 `AssocTypeBinding` 失败关闭口径**：依据总计划 §4.1（配对 `impl` 的关联类型绑定 100% 取自 `.jni`）与 Q5=5A，若配对 `impl` 中 `.jni` 未声明某 `type Name = Type` 而 `.jn` 单侧写出，拟在 `blueprintSignatureMismatches` 报 `E0115_PUB_ITEM_NOT_IN_BLUEPRINT`（同时 `CanonicalModule` 不吸收 `.jn` 单侧绑定，若 trait 要求该关联类型则 `checkTraitImpl` 亦自然报 `E0511`）。请核对线确认该失败关闭口径。
2. **Q8 覆盖范围与无 `pub` `fn drop` 的对称性**：依据总计划 §2.1（Phase 1 纯 `.jni` 全局声明表）、§3.1 Q8 与 `R0` §4.1：
   - 对 `impl Trait for T` 仅在 `.jn` 出现：凡 `Trait` 为对外可见 Trait（内建 / 导入 / `.jni` `pub`/`pkg` Trait，排除 `.jn` 私有 Trait）且目标类型 `T` 非 `.jn` 私有类型（含 `.jni` `pub`/`pkg` 类型及其泛型/别名，以及内建/外部类型，如 `impl PubTrait for i64`）均报 `E0115`（全仓活跃测试/库 0 误伤）；
   - 对 `.jni` 中省略 `pub`/`pkg` 的固有 `fn drop(own self)`（现有测试普遍写法），同步纳入 `blueprint_signature.ts`（`E0114`）与 `syntax_checker.ts`（`E0104`），避免 Q8 强制写进 `.jni` 后反而漏检 `drop` 签名不符或缺体（全仓实测 0 现有文件受影响）。请核对线确认。
3. **`E0114` 签名/形参错配函数的毒化处理**：依据总计划 §2.4 第 3 条与 §4.1（“在 `blueprint_signature` 校验通过之后构建”），当某 `FnDecl`（或所属 `ImplDecl` 块头）已报 `E0114` 签名/形参不匹配时，`buildCanonicalModule` 不将错配 `.jn` 函数体嫁接到 `.jni` 形参头上，避免 `E0114-N3`/`N53`/`N56` 等既有语料出现伪 `E0347`/`E0345` 级联；局部 `.jn` 体自身错误（如 `E0114-N45` 的 `E0344`）仍独立上报。请核对线确认。
4. **`R2a` 过渡期 `LoadedModule` 与 `prepareCheckedCoreProgram` 边界**：依据交接单 §3（`R2b`/`R2c` 不在本单改动），本单 `LoadedModule.canonical` 与 `LoadedModule.file` 统一为唯一 `CanonicalModule`，同时保留只读 `bpFile`/`implFile` 引用供尚未迁移的 `R2b`/`R2c` 消费方（`run.ts`、`gc_policy.ts`、`gc_cycle_graph.ts`、`spec_purity.ts`、`jenny_cli.ts`）平滑过渡；`prepareCheckedCoreProgram` 对配对模块将 `canonical.core` 入 `coreFiles`、`testSegs` 入 `blueprintFiles`/`entryBlueprintFiles`，避免 `R2c` 尚未清理的 `resolveEffectiveFnContracts` 产生双份契约合取。请核对线确认。

---

## 10. 实施记录与实测结果（编码阶段）

### 10.1 决策 Q1=A 与核对补充（#1～#11）逐项落实

| 补充项 | 落位与落实结论 |
| :--- | :--- |
| **Q1=A 事项一（Q8 目标范围与私有类型豁免）** | `compiler/src/frontend/blueprint_signature.ts`（`typeMentionsPrivateDecl` 递归穿透类型构造器/别名）：对外 `impl Trait for T` 仅在 `.jn` 报 `E0115` 覆盖 `.jni` `pub`/`pkg` 类型、内建类型（如 `i64`/`Vec`）与外部类型；当 `Trait` 为 `.jn` 私有 Trait 或 `Trait` 实参 / `T` 递归提及任一 `.jn` 私有类型（如 `impl Nm for W<Priv>`、`impl Nm for Vec<Priv>`）时合法豁免。同步更新 `R05 §1`、`R15` `E0115` 与语料 `E0115-N20..N24`、`E0115-P6..P8` 及跨模块 `impl Nm for i64` 双端测试。 |
| **Q1=A 事项二（`E0104` 补齐）** | `compiler/src/verify/syntax_checker.ts#checkMissingImpls`：新增 `.jni` 固有 `impl` 无修饰符 `fn drop` 与显式 `impl Trait for T` 方法缺体报 `E0104`；空块盖章（`impl Tr for S {}`）、固有方法覆盖与 `trait` 默认方法体豁免。同步更新 `R05 §1`、`R15` `E0104` 与语料 `E0104-N5`、`E0104-N6`。 |
| **Q1=A 事项三（`.jn` 单侧 `AssocTypeBinding`）** | 不新增 `E0115`：`canonical_merge.ts` 在 trait `impl` 中不吸收 `.jn` 单侧绑定（由 `checkTraitImpl` 自然报 `E0511`，锁于 `E0511-N7`）；在固有 `impl` 中随私有成员合入。同步更新 `R05 §1`、`R03 §1.1`、`R15` `E0317`/`E0511`。 |
| **补充 #2（`.jni` 无修饰符 `fn drop` 纳入 `E0114`）** | `compiler/src/frontend/blueprint_signature.ts` L688-689：`isInherentDrop` 与 `pub`/`pkg`/trait `impl` 方法同参比对签名。 |
| **补充 #3（`E0114` 毒化防线 ①②）** | ① `compiler/src/check_file.ts#runFrontendCore` L505-555：`checkMissingImpls`（`E0104`）仅消费原始未毒化 `.jni`/`.jn` AST（`pkg.entry.bpFile`/`implFile`），绝不读毒化后 `body: null` 的 `canonical.core`，阻断假 `E0104`；② `compiler/src/sema/check.ts#checkModuleReport` L502-558：对 `canonical.poisonedImplFns` 构造独立局部 `poisonFile`（保留 `.jn` 自身 `ImportDecl`、`ImplDecl` 头与 `FnDecl` 形参头），在 `[core, ...externalDecls]` 上运行 `resolveModule` + `checkDeclRulesWithIndex`（过滤与 `.jni` 重复的 `E0317`/`E0507`/`E0511`），既阻断 `E0114-N3`/`N53`/`N56` 假 `E0347`/`E0345`，又完整保留 `E0114-N45` 的真实 `E0344`（锁于 `canonical_module_tests.ts` #8）。 |
| **补充 #4（过渡期 `bpFile`/`implFile` 与 `prepareCheckedCoreProgram`）** | `LoadedModule` 保留只读 `bpFile`/`implFile` 供 `R2b`/`R2c` 过渡；`check_file.ts#prepareCheckedCoreProgram`（FC-13）对配对模块仅将 `canonical.core` 推入 `coreFiles`（绝不入 `blueprintFiles`，避免 C99/FV `bpSet` 跳过或双份契约），独立 `testSegs` 推入 `blueprintFiles`/`entryBlueprintFiles`（锁于 `canonical_module_tests.ts` #9）；顺手在 `compiler/tools/c99_diff.ts:3712` 补 `&& prep.pkg?.entry?.bpPath == null` 防止无 `jenny_test` 的配对模块被误判单文件。 |
| **补充 #5（检索 C 补齐 10 个命中文件）** | 逐一核查结果如下：`compiler/tools/corpus_bundle_lib.ts`（经 `checkerVerdict` 消费，随 `corpus.ts` 自动统一，不改）、`compiler/tools/fuzz.ts`（单文件随机程序，经 `corpus.ts` 统一，不改）、`compiler/tools/k0_axiom_examples.ts`（单文件 `.jn` 调 `checkModule` 无配对，不改）、`compiler/tools/probe_conform.ts`（经 `corpus.ts#checkerVerdict` 消费内存探针，不改；已验证 1143+2=1145/1145 全部通过）、`compiler/tools/ref_exec.ts`（经 `corpus.ts` 消费，不改）、`compiler/tools/skip_gate.ts`（经 `corpus.ts` 消费，不改；已验证 E34 0 新发现）、`compiler/tools/soundness_matrix.ts`（经 `corpus.ts` 消费，不改；E27/E28/E29 全绿）、`compiler/tools/ty_audit.ts`（经 `corpus.ts` 消费，不改；E36 0 冲突）、`compiler/tools/zero_diff.ts`（仅调用 `checkFile` / `run`，不改）、`tools/std_test/c99_gate.ts`（调用 `loadFile` + `prepareCheckedCoreProgram`，自动受益于物理坐标单次解析与 `CanonicalModule`，不改）。 |
| **补充 #6（直接调用 `checkModule` 的文件与 `solver_diff.ts` 复核）** | 逐一核对：`formal_diff.ts`（单文件无蓝图）、`k0_axiom_examples.ts`（单文件无蓝图）、`spec_audit_lib.ts`（单文件提取 AST，无配对）、`solver_diff.ts:323,340`（传 `pkg = null` 对配对段调 `checkModule(s.ast, segBps, fileStem, null, false)` 后 `collectCoreNodes(asts.map(coreOf))`）、各单测（`syntax_tests.ts`、`flow_summary_tests.ts` 等）。`sema/check.ts` 删除旧 `pkg === null` 平行配对分支后，在 `pkg === null && rawCoreBps.length > 0 && file.span.file.endsWith(".jn")` 时统一经 `checkBlueprintPairing` + `buildCanonicalModule` 合成 `synthCanonical`（且 `mergePairedFnDecl` 复用原 `imFn.body` 对象引用，保证 `solver_diff.ts` 的 `collectCoreNodes` 照常读到全部定型标注，配对检查零静默丢失）。 |
| **补充 #7（测试 `.ts` 内联夹具 Q8 补查）** | 复查全仓 `compiler/tests/**/*.ts` 含 `jenny_decl` + `drop`/`impl ... for ...` 的 24 个测试文件并经全量 `regress.ts`（52/52）实跑验证，定位 3 处违反 R05 §1 / Q8 的内联测试夹具并同步修正：① `compiler/tests/sema/syntax_tests.ts:354`（`b.jni` 补 `pub struct Counter { n: i64 }`）；② `compiler/tests/core/typed_core_tests.ts:121-122`（`MyVal` 改为 `.jn` 私有类型以符合 Q1=A 事项一豁免并保持 S5-T1 反射测试本意）；③ `compiler/tests/fv/z3_soundness_tests.ts:2225`（`src/dep_eq.jni` 补 `impl Eq for Imp { fn eq(self, other: Imp) -> bool }`）。另有 2 处既有测试随 R2a 正向行为更新：`flow_summary_tests.ts:1488`（T55 直调 `checkModule(.jn, [bp])` 统一经 `CanonicalModule` 与 `checkFile` 对齐报 2 条 `E0203` 不翻倍）、`std_bugfix_2_tests.ts:648`（`h05_inv_pub` 中 `.jni` `pub` + `.jn` 省略 `pub` 的方法现正确继承 `vis: "pub"` 触发 `E0108`，改为经私有辅助方法改字段以保留无契约 `pub` 结构体不变式织入测试本意）。 |
| **补充 #8（`D513` 直接合并锁）** | 新增 `compiler/tests/sema/canonical_module_tests.ts` #3，直接断言 `loadPackage` 产出的 `CanonicalModule.core` 将 `.jni` `impl W<m.S1>` 与 `.jn` `impl W<AliasS1>` 合并为唯一 1 个 `ImplDecl`（非 2 个），且保留 M10 私有关联 `const STEP` 与 `mask [IO]` / `decreases n`。 |
| **补充 #9（`verify/syntax_checker.ts#implOwner`）** | 已删除 `implEntityKey(d)` 回退分支（`compiler/src/verify/syntax_checker.ts:53-63`），缺失 `Core ImplDecl` 时直接抛内部错误失败关闭。 |
| **补充 #10（G4 撤回变异 7 刀）** | 见 §10.4：M1、M2a/M2b、M3、M4、M5（FC-6）、M6（FC-13）、M7（FC-5 真实 `implEntityKey`）共 7 刀（8 处）全部在导出副本上实测击杀。 |
| **补充 #11（豁免正例与跨模块 `impl Nm for i64`）** | 新增 `E0115-P7`（`impl Nm for W<Priv>`）、`E0115-P8`（`impl Nm for Vec<Priv>`）、`E0115-N24`（`impl Nm for i64` 仅写 `.jn` 反例）及 `canonical_module_tests.ts` #6（跨模块 `lib.jni` 声明 `impl Nm for i64` 后下游 `main.jn` 调用 `k.nm()` 在 `jrt` + `C99` 双端返回 `42`）。 |

### 10.2 变更与提交（含 FC-1～FC-14 精确落点）

- 代码与规范提交：`bd1d7a727`（R2a 核心实施：规范 + 编译器 + 语料 + 架构单测）、`7b8ea0fc0`（`impact_scan` 实测捕获的 `H16_jni_test_method` 合并 impl 方法体区间覆盖修复 + `E0305-N38/N39` 子包无清单入口登记修复）。
- 失败关闭防线精确落点：
  - **FC-1**（Phase 1 零 `.jn` 接触 & `phase1Table` 不可变）：`compiler/src/module/package.ts:1380-1460`、`compiler/src/module/global_decl_table.ts:334-425`、`compiler/src/resolve/resolver.ts:110,1057`（`stampBlueprints = false` 保护 Phase 1 蓝图不被 `.jn` 冲突导入覆写）；
  - **FC-2**（Phase 2b 屏障不动点）：`compiler/src/module/package.ts:1548-1582`；
  - **FC-3**（零残留 `@spin if` 断言）：`compiler/src/module/canonical_merge.ts:300-303`；
  - **FC-4**（`coreOf(canonical.core) === canonical.core` 零新增 `E37` 状态）：`compiler/src/core/lower.ts:56-60`、`compiler/src/module/canonical_merge.ts:539`；
  - **FC-5**（彻底删除 `mergePairedAst` 与 `implEntityKey` 合并，关闭 `D513`）：`compiler/src/module/canonical_merge.ts:362-363`、`compiler/src/verify/syntax_checker.ts:53-63`；
  - **FC-6**（`E0114` 错配函数毒化不嫁接体 + 独立局部自检）：`compiler/src/frontend/blueprint_signature.ts:694`、`compiler/src/module/canonical_merge.ts:421-471`、`compiler/src/sema/check.ts:502-558`；
  - **FC-7**（`ImportDecl` 按目标模块身份去重、保来源、不吞跨源冲突）：`compiler/src/module/canonical_merge.ts:49-71,147-278`；
  - **FC-8**（Q5=5A 关联类型绑定沿用与禁重述 `E0317`，Q1=A 事项三）：`compiler/src/frontend/blueprint_signature.ts:672-682`、`compiler/src/module/canonical_merge.ts:454,500-505`；
  - **FC-9**（Q8 + Q1=A 事项一/二：`fn drop` & 对外 `impl Trait` `E0115` + 私有类型豁免 + `E0104` 补齐）：`compiler/src/frontend/blueprint_signature.ts:839-888`、`compiler/src/verify/syntax_checker.ts:245-268`；
  - **FC-10**（`pub import` 按目标模块身份比对 + 保留 `F1`）：`compiler/src/frontend/blueprint_signature.ts:721-745,800-824`；
  - **FC-11**（`D515` 根治：删除 `segmentFileAst`，单次物理坐标解析，`W*` 警告分离不阻断）：`compiler/src/check_file.ts:141-175,256,283,477`、`compiler/src/module/package.ts:682-739`；
  - **FC-12**（`jenny_test` 与 `jenny_decl` / `.jn` 隔离，维护 `D416`）：`compiler/src/module/package.ts:724-728`、`compiler/src/check_file.ts:426-445`、`compiler/src/verify/spec_purity.ts:179-225`；
  - **FC-13**（`prepareCheckedCoreProgram` 中 `canonical.core` 入 `coreFiles` 绝不入 `blueprintFiles`）：`compiler/src/check_file.ts:771-806`；
  - **FC-14**（磁盘/内存统一数据源适配器 `loadPackageFromMemory`，消灭 `corpus.ts` / `sema/check.ts` 平行路径）：`compiler/src/module/package.ts:593-680,1655-1678`、`compiler/src/backend/js/corpus.ts:104-168`、`compiler/src/sema/check.ts:142-181`。

### 10.3 G2 先红后绿、影子对比与提交态门禁实测

1. **G2 先红后绿**：
   - 基线先红（新增 15 个语料目录 + 改写 `E0511-N7`）：16 条中 12 条新规则用例全部在基线跑红（仅 3 条私有类型豁免正例 `E0115-P6/P7/P8` 与 `E0511-N7` 基线已绿）；
   - 实现后全绿：`spec_corpus.ts --only ...` **16/16 通过**；全量 `spec_corpus` **3641/3641 通过**（覆盖 137/137 码）。
2. **主控提交态自检 `node tools/orchestrator.ts verify`（提交 `7b8ea0fc0`，耗时 1018.2s）**：
   - **`preflight`**：通过；
   - **`impact_scan` 预测比对**：**PASS**（基准 vs 当前：可比 7310 个文件，相同 7236，新增拒绝 4、新增接受 5、其他诊断变化 63，**预测外变化 = 0**）；
   - **`patch_census`**：**PASS**（合计 `S=108 F=45 T=7 R=214 W=173 K=39 G=13`，较 `develop` **0 增量**）；
   - **`regress.ts`**：**52 / 52 全绿**（含 E16 规范语料 3641/3641、E19 `tsc` 0 错误、E23 差分 0 健全性/审计缺陷、E24 模糊 0 健全性/审计缺陷、E34 能力缺口 0 新发现、E36 `typeOf` 0 冲突、E37 状态守卫 9/9 一致、E43 导入方向 0 违规、E49 C99-0 26/26、E50 C99-3 clang+gcc 91+4 全绿、E51/E52 FVM 30/30 + Z3 75/75 全绿）；
   - **`regress --catalog`**：一致。
3. **敏感入口 5 遍交叉校验（`E16X_FULL_TRIGGERS` 命中 `check_file.ts`）**：
   - `cd compiler && node tools/spec_corpus.ts --cross-check`：**3663 条 × 5 遍（顺序 / 倒序 / 随机#20261114 / 随机#20260901 / 随机#7）+ CLI 壳抽检 16 条，差异 0**（耗时 264.6s）。
4. **影子对比（`FlowImpl` & `EffectReport`）**：
   - 在 `git archive develop` 与 `git archive HEAD` 导出副本上对 `benchmarks/seed_10` 全部配对单元及多模块 `spec_corpus` 单元（共 13 单元）逐项比对 `FlowImpl` 与 `EffectReport.sets`：**13 / 13 零分叉（diffs = 0）**。

### 10.4 G4 撤回变异实测（7 刀，导出副本独立运行）

| 刀次 | 撤回目标 | 击杀结果 | 击杀用例 |
| :--- | :--- | :---: | :--- |
| **M1** | 撤回 `blueprint_signature.ts` Q5 关联类型绑定禁重述 `E0317` | ✅ KILLED | `E0317-N57/N58/N59` |
| **M2a / M2b** | 分别撤回 `blueprint_signature.ts` Q8 `fn drop` 与对外 `impl Trait` 的 `E0115` | ✅ KILLED | `E0115-N20/N21`、`E0115-N22/N23/N24` |
| **M3** | 撤回 `D515` `W*` 警告分离与 `check_file.ts` 非警告放行条件 | ✅ KILLED | `canonical_module_tests.ts` #4（`W0304` + `@spin if`） |
| **M4** | 撤回 `blueprint_signature.ts` `pub import` 按目标模块身份比对（退回字面路径） | ✅ KILLED | `E0115-P9` |
| **M5（补充 #10）** | 恢复 `canonical_merge.ts` 错配 `.jn` 函数体嫁接到 `.jni` 声明头（FC-6） | ✅ KILLED | `canonical_module_tests.ts` #8（`E0114` 叠报假 `E0347`） |
| **M6（补充 #10）** | `check_file.ts#prepareCheckedCoreProgram` 将 `canonical.core` 误入 `blueprintFiles`（FC-13） | ✅ KILLED | `canonical_module_tests.ts` #9 |
| **M7（补充 #10）** | 恢复 `canonical_merge.ts` 按源码文字 `implEntityKey` 合并 `ImplDecl`（FC-5 / `D513`） | ✅ KILLED | `canonical_module_tests.ts` #3（产出 2 个未合并 `ImplDecl`） |

### 10.5 没做 / 交接给下游任务

- 不改 Phase 3 顺序、不删 `withStampRollback` 补齐遍、不升级 `.jnsum` v3、不建 `TestUnit`（留 `R2b`）；
- 不删 `lookupFnBlueprintDecl` / `resolveEffectiveFnContracts` 双侧合取与 C99 `@safe` `coverSpan.file` / `unsafe_boundary.ts` / `run.ts:1163-1176` / M12 消费方（留 `R2c`）；
- 不碰 `D512`、`D516`、`docs/design/archive/` 与历史探针文件 `docs/tests/**`。

---

## 11. 返工轮 1 实施记录与提交态实测（处理独立验收 F1–F9）

### 11.1 逐项根治清单（全部为根本解决，零补丁）

| 返工项 | 修法性质 | 根治落点与关键改动 |
| :--- | :---: | :--- |
| **F1（纯 `.jni` 蓝图自足与防叠报 `E0114`）** | 根本解决 | ① `compiler/src/resolve/resolver.ts`：`ResolveResult` 暴露 `erroredTypes: ReadonlySet<TypeName>`，`resolveModule` 新增可选 `skipTypeNames`，Phase 3 严禁为已在纯 `.jni` 阶段报错的 `TypeName` 借用 `.jn` 私有声明/私有导入盖戳复活；② `compiler/src/module/global_decl_table.ts`：Phase 1b 取消静默（`quiet = !(bp?.clean ?? true)`）并记录 `bpResolveDiags` / `bpErroredTypes`，`pureJniPackageScope` 命中已存在但无 `.jni` 的模块返回 `unloaded`（防 `H05` 叠报假 `E0347`）；③ `compiler/src/module/package.ts`：Phase 2a 注册无 `.jni` 模块时重建只读 `globalDeclTable`（绝不回写 `phase1Table`）；④ `compiler/src/frontend/blueprint_signature.ts`：跳过含 `bpErroredTypes` 节点的类型位置比对，消除 `D01`/`D02`/`D06` 误导性 `E0114`；⑤ `compiler/src/module/canonical_merge.ts` + `compiler/src/core/ast.ts` + `decl_index.ts` + `decl_rules.ts` + `sema/check.ts` + `check_file.ts`：向入口上报去重后的 `bpResolveDiagnostics`，坏 `.jni` 函数头不嫁接体，坏 `.jni` `impl` 目标标 `bpTargetUnresolved` 精准报 `E0347` + `E0516`（不叠报 `E0317`/`E0104`）。`D01`～`D13` 及 `D03_jni`～`D05_jni` 全部通过。 |
| **F2（`impl` 约束实参别名展开，根治 `D513` 与 D495 回归）** | 根本解决 | `compiler/src/sema/bound_alias.ts`：`BoundAliasContext` 增加 `valueAliasesByDeclKey`，`serImplBoundType` 与 `serImplBoundErrorSpec` 递归展开普通值类型别名（含无参、带参泛型别名与函数错误域别名）并统一按 `@declKey` 序列化；`canonical_merge.ts` 在 `.jn` 含私有别名/Trait 时扩展本模块 `boundCtx` 并向 `canonImplBoundsSuffix` 透传 `aliasMap`；`global_decl_table.ts` 同步透传 `aliasByKey`。`E12`/`E12a` 与 D495 141 格（含 `R15`/`R18`/`S1a`/`S1b`/`S2a`/`S2b`）全部 0 不符，零 `TyCoverageError`。 |
| **F3（多 `.jni` 固有块对单 `.jn` 块合写误报 `E0317`）** | 根本解决 | `compiler/src/module/canonical_merge.ts`：在合并前跨同键全部 `.jni` 块预认领对应的 `.jn` 方法（`claimedImByBpFn` / `claimedImImplFns`），仅将 `.jn` 侧未被任何同键 `.jni` 块认领的同名方法归入 `dupMembers` 保留给 IT-4。`E01`/`E01a` 双端通过，`E0317-N28` 保持不退化。 |
| **F4（按 `.jni` 侧检查 trait `impl` 方法完整性）** | 根本解决 | `compiler/src/core/ast.ts` + `canonical_merge.ts` + `verify/decl_check/decl_rules.ts`：合并配对 trait `ImplDecl` 时在只读元数据 `bpDeclaredFnNames`（已入 `NON_CHILD_KEYS`）记录 `.jni` 侧声明的方法名集合，`checkTraitImpl` 仅认 `.jni` 侧声明的方法（及对外可见固有方法空块盖章）满足 trait 方法要求。`E06`/`E06_jni`/`E11` 恢复精准报 `E0511`，`C07` 空块盖章双端通过。 |
| **F5（`jenny_test` 效果桥接消除裸名补丁）** | 根本解决 | `compiler/src/verify/spec_purity.ts`：彻底替换首轮按裸方法名合并的 `implTagsByName`，改按 `${canonicalImplPairKey(d, aliasMap, keyOf)}${canonImplBoundsSuffix(d, boundCtx, aliasMap)}\u0000${mem.name}` 精确桥接。`F01`/`F03` 零诊断，`F02` 仍报 `E0801`。 |
| **F6（Q8 私有别名按展开结果判断）** | 根本解决 | `compiler/src/frontend/blueprint_signature.ts`：从 `imPrivateTypeKeys`/`imPrivateTypeNames` 移除 `TypeAliasDecl`，且 `typeMentionsPrivateDecl` 先递归展开普通类型别名（含泛型别名实参代换）再判定是否涉及私有名义类型。`B05`/`B09`/`B10`/`B13` 精准报 `E0115`，`B11` 仍豁免双端通过。 |
| **F7 + X5（`E0104` 默认体按 trait 声明身份查 + 删除无依据固有方法豁免）** | 根本解决 | `compiler/src/verify/syntax_checker.ts`：彻底替换从配对键截字符串取裸名的补丁，在 `FnFact` 记录精确 `traitDeclKey`（`declKey`），`traitDefaults` 全按完整 trait 声明身份建键（`C03` 报 `E0104`，`C05` 零诊断）；核对 `R05 §1`、`R15` 与决策 Q1 选 A 确认规范仅豁免“空块盖章与由 `trait` 默认方法体提供”，删除无规范依据的 X5 固有方法豁免行（`C09a` 现按规范报 `E0104,E0317`）。 |
| **F8（常驻回归锁与撤回变异）** | 根本解决 | `compiler/tests/sema/canonical_module_tests.ts` 从 9 项扩充至 15 项（含原始 `V8`/`V11`、`H04`、`D01`～`D13`、`E12`/`R15`/`R18`、`E01`/`E06`/`E11`、`F01`/`F02`、`B02`/`B03`/`B05`/`B09`/`B10`/`B11`/`B13`、`C03`/`C04a`/`C05`/`C09a`）；同步 `compiler/tests/core/typed_core_tests.ts` 的 `NON_CHILD_KEYS` 断言纳入 `bpDeclaredFnNames` 与 `bpTargetUnresolved`。导出副本撤回变异 `X1`、`X3`、`X4` 与 `M-F1`～`M-F7`/`M-F6b` 全部 10/10 击杀变红。 |
| **F9（文档/台账更正与旧探针重放）** | 文本更正 | 见 §11.2 更正声明与 §11.3 提交态实测；`docs/ledger/compiler.md` 中 `D513`/`D515` 按只追加规范补记返工轨迹与更正，不删改既有行。 |

### 11.2 首轮记录更正声明（F9）

1. **更正 §10 关于 `V8`/`V9`/`V11`/`V12` 的表述**：首轮 `canonical_module_tests.ts` 第 4 项中的 `v8`/`v9` 为自写夹具，并非 D495 原始 `V8`/`V9`/`V11`/`V12` 探针，首轮任务日志与台账 `D515` 轨迹写为“`V8`/`V9`/`V11`/`V12` 双端实跑”不准确。返工轮已将原始 `V8`（`pub struct Z { pub v: [2]i64? }` + `requires n > 100` 双端运行）、原始 `V11`（`W0304` + `requires n` 双入口报 `E0345`）与 `H04` 补入 `canonical_module_tests.ts` 第 4 项，并在提交态全量重放 D495 141 格确认原始 `V8`/`V9`/`V11`/`V12` 全部符合。
2. **更正 §10.3 关于影子对比范围的表述**：首轮实施方自跑的影子对比仅覆盖 13 个单元，并非全量配对语料；全量 1,156 个配对 `.jn`（其中 666 个两侧零错单元，效果集 0 差异、流摘要 2 处可解释差异）系独立验收阶段扩大复核实测所得。

### 11.3 返工提交与提交态实测结果

- **代码与测试提交**：
  - `99dbe572f`：根治 F1–F8（14 文件，含 `canonical_module_tests.ts` 扩充至 15 项）；
  - `0005fe267`：Phase 2a 注册无 `.jni` 模块后触发 Phase 2b 重建只读 `globalDeclTable` 且 `pureJniPackageScope` 对无 `.jni` 现存模块返回 `unloaded`（消除 `impact_scan` 捕获的 `H05` 假 `E0347`）；
  - `1684a5022`：同步 `compiler/tests/core/typed_core_tests.ts` `NON_CHILD_KEYS` 断言纳入 `bpDeclaredFnNames` 与 `bpTargetUnresolved`。
- **主控提交态自检 `node tools/orchestrator.ts verify`（提交 `1684a5022`，耗时 671.4s，主控已入账）**：
  - **`preflight`**：通过（跳过第 2 项三件套闭环待 PREFLIGHT 核对）；
  - **`impact_scan` 预测比对**：**PASS**（预测外变化 **0**）；
  - **`patch_census`**：**PASS**（合计 `S=108 F=45 T=7 R=213 W=173 K=39 G=13`，较基准 **0 增量**）；
  - **`regress.ts`**：**52 / 52 全绿**（含 E9 `canonical_module_tests` 15/15、E16 规范语料 3641/3641、E19 `tsc` 0 错误、E31 `typed_core_tests` 21+1/22、E37 9/9、E40 0 绕过、E43 0 违规、E49 28/28、E50 clang+gcc 91+4、E51/E52 全绿）；
  - **`regress --catalog`**：一致。
- **敏感入口 5 遍交叉校验（提交 `1684a5022`）**：
  - `cd compiler && node tools/spec_corpus.ts --cross-check`：**3663 条 × 5 遍 + CLI 壳抽检 16 条，差异 0**（耗时 355.0s）。
- **全量留出探针重放（F9）**：
  - **本单 77 格验收探针**（`docs/tests/2026-12-18_front_r2a_canonical_module_q5_q8_acceptance_probes/run_probes.mjs`，提交态 `1684a5022`）：**76 / 77 符合**（含 8 格 `KNOWN`，全部 F1–F7 相关的 28 格回归与漏报全部修复通过）；唯一 1 格 `C09a` 实测报 `E0104,E0317`（探针原期望 `E0317` 系首轮额外豁免所致，返工按 `R05 §1` 与决策 Q1=A 删除无规范依据的 X5 固有方法豁免后，`C09a` 显式声明的 trait impl 方法缺体按规范同时报 `E0104` 与 `E0317`）。
  - **D494 探针**（`2026-12-17_d494_alias_head_args_acceptance_probes`）：**258 / 258，不符 0**；
  - **D495 探针**（`2026-12-17_d495_fn_type_impl_overlap_acceptance_probes`）：**141 / 141，不符 0**（含 `R15`/`R18`/`S1a`/`S1b`/`S2a`/`S2b` 及原始 `V8`/`V9`/`V11`/`V12` 全符合）；
  - **D496 探针**（`2026-12-17_d496_trait_const_param_rebind_acceptance_probes`）：**129 / 129，不符 0**。
- **返工导出副本撤回变异实测（对照基线 15/15 全绿后逐刀变异）**：
  - `X1`（`.jni` `W*` 警告重算阻断）：✅ KILLED（`#4` 失败）；
  - `X3`（Q8 `fn drop` 不展开别名）：✅ KILLED（`#14` 失败）；
  - `X4`（撤掉 `E0104` 默认体豁免）：✅ KILLED（`#15` 失败）；
  - `X5`（固有方法豁免）：已按 `R05 §1` 与决策 Q1=A **删除**无规范依据的豁免代码，由 `#15` `C09a` 反向锁死必报 `E0104`；
  - `M-F1`～`M-F7`（含 `M-F6b`）：7 / 7 全部 ✅ KILLED。

---

## 12. 返工 2 结构设计卡（G1–G3 统一架构方案，决策 Q2 选 A）

> **依据**：用户决策单 [`T-20261218-front-r2a-canonical-module-q5-q8_Q2.md`](../../orchestrator/batches/B-20261218-front-r2-two-phase-ast/decisions/T-20261218-front-r2a-canonical-module-q5-q8_Q2.md)（选 A：先写结构方案，再修 G1～G3）、独立返工复核报告 [`2026-12-18_front_r2a_canonical_module_q5_q8_acceptance_rework.md`](../../tests/2026-12-18_front_r2a_canonical_module_q5_q8_acceptance_rework.md)、总计划 §2.1、`R05 §1`、`R03 §1.1` 与约束别名第 8 条。
> **本阶段范围**：仅完成第 0 步结构方案与设计卡，不改实现代码。

### 12.1 根因复盘：为何 F1 / F4 / G1 / G2 反复复发

前两轮（首轮 F1/F4、返工 1 G1/G2）暴露的 4 个问题全部指向**同一结构性缺口**：
1. 基线（`develop` `dbb629e5`）对配对模块分别检查纯 `.jni` 蓝图与 `.jn` 实现，且合并时未把 `.jn` 私有关联常量放入依赖模块文件，因此“纯 `.jni` 自足”与“下游看不到 `.jn` 私有关联常量”天然成立；
2. `R2a` 将配对模块合并为唯一 `CanonicalModule.core` 后，删去了对纯 `.jni` 的完整声明检查遍，同时把 `dep.canonical.core`（含 `.jn` 全部私有成员）直接喂给了下游模块的 `externalDecls`；
3. 返工 1 试图在合并后的 `CanonicalModule.core` 上打侧向拦截：
   - 为修 F1 只补回了纯 `.jni` 名字解析（漏掉按类型查找的成员/关联常量/私有 trait 方法 → **G2**）；
   - 为修 F4 在合并后的 `CoreImplDecl` 上挂 `bpDeclaredFnNames` 并在 `checkTraitImpl` 里屏蔽未在 `.jni` 声明的方法名，结果把 `.jn` 覆写有默认体的 trait 方法一并屏蔽，跳过 `sigCompat` 和里氏契约检查，直接制造了内存与类型健全性缺陷（**G1**：`M01` C99 double free、`L01_run` `jrt` `illtyped`、`L04_run` 只读借用被改写）。

### 12.2 基线纯 `.jni` 独立检查覆盖项全量清点与新架构归宿

逐项核对基线 `checkModuleReport(bpAst, [], ...)` 对纯 `.jni` 执行的全部检查项目（含核对补充 #5 要求补齐的 4 项），明确每一项在新架构下的**唯一负责处**：

| # | 基线纯 `.jni` 遍检查项 | 覆盖的 AST 消费点与诊断码 | 新架构唯一归宿 |
| :-: | :--- | :--- | :--- |
| **1** | 蓝图禁止 `@spin if` / `const {}`（`checkSpinIfInBlueprint`） | `.jni` 顶层与表达式位 `@spin if` / `const {}`（`E0105_JNI_PARSE_ERROR`） | Phase 1a / `check_file.ts` 纯 `.jni` 解析前哨（不变） |
| **2** | 蓝图禁无修饰符顶层声明（`checkPrivateInBlueprint`） | `.jni` 8 类顶层声明（`E0118`） | `check_file.ts` / `sema/check.ts` 对原始 `bpFile`（不变） |
| **3** | 蓝图禁用类型 / 良构 / 特性门禁 / GC 禁令 | `Option`/`Result`（`E0107`）、`E0304`/`W0304`、`E0109`、`E0520` | `check_file.ts:454-458` 对原始 `bpFile`（不变） |
| **4** | **纯 `.jni` 独立名字解析**（`resolveModule(bpCore, [], loadedBp, pureBpScope)`） | `.jni` 全部类型位、导入位、契约/常量/不变式/默认体标识符位（`E0347`、`E0316`、`E0317`、`E0318`、`E0350`；含 `badImports` 记入 `erroredTypes` 修复 `J81`） | **Phase 1b `buildGlobalDeclTable`（纯 `.jni` 作用域）** + 无包图 `synthCanonical` 同源执行；**统一单点产出 `bpResolveDiagnostics` 与 `bpErroredTypes`** |
| **5** | **纯 `.jni` 完整声明与成员隔离检查**（`checkDeclRulesWithIndex(bpClone, externalViewDecls, ...)`） | **全部 `.jni` 表达式与声明消费点**：<br>① 函数/方法 `requires`/`ensures` 契约（私有方法 `J01`/`K01_jni`/`K11`、私有关联常量 `J02`、私有关联函数 `J03`、私有 trait 方法 `N01` → `E0339`）；<br>② 顶层 `pub const` / `pub static` / `impl` `pub const` 初值（`K05` → `E0339`）；<br>③ 结构体 `invariant`（`K06` → `E0339`）；<br>④ 结构体字段默认值（`N02` → `E0339`）；<br>⑤ `trait` 默认方法体（`K07` → `E0339`）；<br>⑥ `@operator` 算符解析、`TypeConstArg`、固有关联类型投影 `Self.It`/`P.It`（`K08`）；<br>⑦ `impl` 目标模式合法性（`D12`/`J06` → `E0516`）；<br>⑧ **`.jni` 侧 `impl Trait for T` 方法与关联类型完整性**（`E06`/`E06_jni`/`E11`/`J41`/`J42`/`A04` → `E0511`） | **新架构不变量 B**：在 `sema/check.ts#checkModuleReport` 检查配对入口时，于 **`cloneCoreFileForCheck(bpCore)` 隔离副本**上运行唯一一次纯 `.jni` `checkDeclRulesWithIndex`（见 §12.3.3） |
| **6** | **CTFE `constPrivateConsts` 作用域隔离**（`TypeArray.lenExpr` / `TypeConstArg` / 顶层常量表达式） | `.jni` 书写位与下游 `main.jn` 书写位直接引用 `.jn` 私有顶层/关联常量（如 `[P.C]u8`、`[const { P.C }]u8` → `E0344`），同时放行经 `pub const fn` 体内对所属模块私有常量的合法求值（`pub const K = get_c()`） | **CTFE 调用帧作用域门控**（`sema/const_eval.ts` + `verify/decl_check/ctfe.ts` + `decl_index.ts`；见 §12.3.4，属 SOP §4.3 连带修复基线既有漏报） |
| **7** | **下游模块对外可见接口边界** | 下游模块访问依赖模块 `.jn` 私有顶层项、私有关联常量（`N04`）、私有固有方法（`K04` / `D524`）、私有关联函数（`N03` / `D524`）、私有 trait impl、私有算符 → `E0339`；**同时**对 `.jni` 空块 `impl Df for P {}` + `.jn` 覆写默认方法保持真实 `FnDecl` 提供者（不退化到 trait 默认体） | **新架构不变量 A（修订版：`CanonicalModule.externalView`）** + `ownership/origin.ts` `FlowContract` 失败关闭防线（见 §12.3.1 与 §12.3.2） |
| **8** | **FFI 不安全边界检查**（`checkUnsafeBoundary`：`E0610` / `E0611` / `E0612` / `E0112`） | `@unsafe_api` 禁附着 `trait`/`impl Trait`（`E0112`）、`@unsafe_api`/`@safe_send`/`@safe_sync` 缺 `allow_effects = ["Unsafe"]`（`E0612`）、函数头 `mask [Unsafe]`（`E0611`）、`trait` 默认体与 `jenny_test` 中块级 `mask [Unsafe]` 与 `.await`（`E0610`/`E0611`） | **`CanonicalModule.core` 唯一权威主遍**（`sema/check.ts:620`，`canonical.core` 已完整保留 `.jni` 声明属性与 `trait` 默认体）+ `jenny_test` 独立段遍；`bpClone` 隔离遍不重复跑 |
| **9** | **边界证明检查**（`checkBounds`：`E0711` / `E0202` 围栏） | `.jn` 函数体、`.jni` `trait` 默认方法体、`.jni` `jenny_test` 块体内的 `uncheck(seq)` 围栏 | **`CanonicalModule.core` 唯一权威主遍**（`sema/check.ts:655`，覆盖全部 `.jn` 体与 `.jni` 默认体）+ `jenny_test` 独立段遍；`bpClone` 隔离遍不重复跑 |
| **10** | **缺 `ensures` 契约检查**（`checkMissingEnsures`：`E0108`） | `pub fn (mut self)` 修改 `self` 字段且 `.jni`/`.jn` 两侧均未写 `ensures` | **`CanonicalModule.core` 唯一权威主遍**（`sema/check.ts:654`，`canonical.core` 已合并 `.jni` 可见性/契约与 `.jn` 方法体，双入口统一由主遍唯一报出；仅无 `canonical` 回退态保留 `check_file.ts:559-580`）；`bpClone` 隔离遍不跑 |
| **11** | **孤儿规则检查**（`checkOrphanImpls`：`E0513`） | 全包所有模块的全部 `impl Trait for T`（含 `.jni` 声明与 `.jn` 私有 impl），经唯一 `resolveImplTargetType` 展开别名后判包属主 | **`sema/check.ts:500` 包级遍**（消费全包 `pkg.modules` 的 `m.canonical.core`，覆盖 `.jni` 与 `.jn` 两侧全部 impl）；`bpClone` 隔离遍不跑 |
| **12** | 配对合并后的完整语义、覆写签名、里氏契约、借用、效果、纯度与代码生成 | `.jn` 函数体、`.jn` 对 trait 默认方法的覆写签名与契约（**G1**：`L01`～`L05`/`L09`/`L10`/`M01b`/`L13` → `E0511`；`L06`/`J43` 合法通过）、借用检查（`checkOwnership`）、效果推导（`inferEffects`）、规约纯度（`checkSpecPurity`）、`checkPackageImplOverlap`、`jrt`/`C99` 代码生成 | **`CanonicalModule.core` 唯一权威主遍**（彻底删除 `bpDeclaredFnNames`，解耦完整性检查与覆写签名检查） |

### 12.3 架构方案选型与核心设计（含健全性漏洞根治与消费点全量清点）

核对线已确认选用**方案一（两条正交不变量）**而非“成员来源标记 + 查表过滤”。针对首版设计卡经试改暴露的两项健全性/覆盖面问题（不变量 A 漏掉 `.jn` 覆写默认体的 `FlowImpl` 与同源消费点；`TypeArray.lenExpr` 经 `constPrivateConsts` 泄漏），本节给出完整修订设计。

#### 12.3.1 架构不变量 A 修订：`CanonicalModule.externalView` 与 `FlowContract` 失败关闭防线（根治必改 #1）

**漏洞复盘**：当 `bx.jni` 写空块 `impl Df for P {}`（`Df.f` 有默认体），`bx.jn` 覆写 `fn f` 且签名合法时，若不变量 A 直接把纯 `.jni` `bpFile` 交给下游 `main.jn`：
1. **借用流 UAF 漏洞（核对试改已实证两例）**：`main.jn` 的 `borrow_cfg/build.ts:1798-1812` 看到 `bx.bpFile` 里 `impl Df for P {}` 为空，将 `P.f` 登记为 `viaDefault: true`；`ownership/origin.ts:1081` 见到 `viaDefault` 直接返回键 `Df.f`，套用 trait 默认体的 `FlowImpl` 而忽略 `externalImpls` 里已算好的 `Df|P#f`——导致① 默认体返回字面量、`.jn` 覆写返回形参 `a` 时下游逃逸漏报 `E0203`（`jrt` UAF）；② `.jn` 覆写返回 `self` 内 `String` 视图、下游 `drop p` 后再用时漏报 `E0202`（`jrt` UAF）。
2. **其余 3 处同源隐患（逐消费点核查新发现）**：若直接给下游传纯无体 `bpFile`（方案 A2），还会同时引发：
   - **`spec_purity.ts` 漏报 `E0801`**：`Df.f` 默认体纯、`.jn` 覆写含 `IO`（类似 `J46`），下游 `while ... invariant p.f() == 7` 的 `e.inst.callee` 会指向纯默认体 `Df.f` 而非含 `IO` 的 `.jn` 覆写，静默放行副作用规约；
   - **`fv/call_graph.ts` & `fv/vir_call.ts:1134` 崩溃**：`prepareCheckedCoreProgram`（`check_file.ts:810`）将 `canonical.core` 入 `coreFiles`、`bpFile` 不入 `blueprintFiles`，`fv/call_graph.ts` 按 `canonical.core` 的 `FnDecl` 对象身份建 `fnByDecl`；若下游 `e.inst.callee.fn` 指向 `bpFile` 的无体 `FnDecl` 对象，`vir_call.ts:1134` 的 `fnByDecl.get(resolved.fn)` 返回 `undefined` 并抛 `FV_UNSUPPORTED_CONSTRUCT`；
   - **`post_inst.ts:601` & `gc_cycle_graph.ts:707` 静默漏检**：两处均调用 `findImplEntityForMethod(idx, implId, name)` 并读取 `fn.body` 做跨模块泛型实例化后复查与 GC 强环闭包追踪（`decl_index.ts:1091` 明确注释不得落空于无体蓝图桩）；纯 `bpFile` 的 `fn.body === null` 会令两处静默跳过跨模块方法。

**方案对比与选型论证（方案 A1 vs 方案 A2）**：
- **否决方案 A2（保持纯 `bpFile` + 仅修 `FlowImpl` 查表）**：只能在 `ownership/origin.ts` 局部补救 `FlowImpl`，无法解决上述 `spec_purity`（`E0801` 漏报）、`fv/call_graph`（`fnByDecl` 对象身份不匹配崩溃）与 `post_inst`/`gc_cycle_graph`（`fn.body === null` 静默漏检）三处同源问题；若再为每处各写一套桥接，会退回分散补丁的老路。
- **选定方案 A1（在 `CanonicalModule` 上由 Phase 2c 单点产出只读对外投影 `externalView: CoreModuleFile`）**：
  - `externalView` 是 `CanonicalModule.core` 的**纯只读结构投影**（绝不克隆 AST 节点，与 `canonical.core` 共享同一批已合并的 `FnDecl` 对象引用，继承同一 `pkgId`/`pkgModKey`/`module` 身份，零平行状态表），在 `canonical_merge.ts#buildCanonicalModule` 内一次性构造，严格遵守以下投影白名单：
    1. **顶层 `ImportDecl` / `ImportCDecl`**：仅保留 `CanonicalModule.imports` 中来源包含 `"jni"` 的导入（绝不暴露 `.jn` 私有导入）；
    2. **顶层 `StructDecl` / `EnumDecl` / `ErrorDecl` / `TraitDecl` / `TypeAliasDecl` / `ConstDecl` / `StaticDecl`**：仅保留 `.jni` 声明项（绝不暴露 `.jn` 私有类型、私有别名、私有 trait、私有常量、私有静态变量）；
    3. **顶层 `FnDecl`**：仅保留 `.jni` 声明的顶层函数，引用 **`canonical.core` 中对应的合并后 `FnDecl` 对象**（参数/返回/可见性/契约 100% 取自 `.jni`，`body` 与属性已合并，且与 `canonical.core` 保持严格对象身份一致）；
    4. **固有 `ImplDecl`（`forType === null`）**：仅保留 `.jni` 声明的固有 `impl` 块，且块内成员**仅保留 `.jni` 声明的成员**（`FnDecl` 引用 `canonical.core` 中对应的合并后 `FnDecl` 对象，`ConstDecl` 仅保留 `.jni` 声明者；**彻底剥除一切 `.jn` 私有固有方法、私有关联函数、私有关联常量**，天然修复 `N04` 与 `D524` `K04`/`N03`）；
    5. **Trait `ImplDecl`（`forType !== null`）**：仅保留 `.jni` 声明的 trait `impl` 块（彻底剥除 `.jn` 私有 trait `impl`），块内成员包含：① `.jni` 声明的全部成员（`AssocTypeBinding` 与合并后 `FnDecl`）；② **加上**配对 `.jn` 同键块中对 **该 trait 已声明方法**的覆写 `FnDecl`（引用 `canonical.core` 中对应的合并后 `FnDecl` 对象；按 `GlobalDeclTable` / `allBpFiles` 与内建 trait 查出该 trait 声明的 `FnDecl` 方法名集合过滤，非 trait 声明的非法方法绝不泄漏；未解析的坏 trait 块不纳入覆写，失败关闭）。
  - **统一出口**：在 `sema/check.ts`（`externalDecls`、`loadedModules`、依赖定型 `depSubMods`/`depLoaded`、补齐遍 `subMods`/`loaded`）与 `stamp_package.ts#scopeForPkg` 中，定义唯一辅助函数 `externalViewOf(m: LoadedModule): CoreModuleFile`：优先取 `m.canonical?.externalView`，若无 `canonical` 但有 `m.bpFile` 取 `coreOf(m.bpFile)`，仅无 `.jni` 模块回退 `coreOf(m.file)`。
  - **额外校验：复用 `canonical.core` 的合并后 `FnDecl` 是否会向 `externalDecls` 泄漏任何 `.jn` 私有信息？**
    - `resolveModule` 仅扫描 `loadedModules` 顶层导出与导入，不进函数体；
    - `decl_check#buildIndex` 仅扫描 `externalDecls` 的签名与 `impl` 成员（不类型检查外部函数体），`constFnBodies` 本就需要 `pub const fn` 的体；
    - `borrow_cfg/build.ts` Pass 1 仅调用 `registerSig` 读签名（不脱糖 `externalDecls` 函数体），Pass 2 仅遍历当前被检文件 `file.items`；
    - 因此共享合并后 `FnDecl` 对象**零私有成员泄漏**，且一举消除 `FlowImpl`、`spec_purity`、`fv/call_graph`、`post_inst`、`gc_cycle_graph` 全部 5 处断层！
  - **强制失败关闭防线（`FC-R2-7`，纵深防御）**：在 `externalView`（保证覆写方法的 `viaDefault === false`、直接走 `${implId}#m` 查表，缺失时 `callApply` 自动回退保守 `FlowContract`）基础上，在 `ownership/origin.ts#calleeKey` + `sema/check.ts` 再加双保险：
    1. 在 `calleeKey` 命中 `ms.ms.viaDefault === true` 时：先检查 `const ovKey = `${ms.ms.implId}#${c.name}`; if (ctx.ledger.impls.has(ovKey)) return ovKey;`——若已收获到该 `impl` 的覆写摘要，**严禁**回落到默认体摘要 `Trait.m`；
    2. 在 `sema/check.ts` 收集未洁净收获依赖模块集合 `unharvestedImplModKeys`（如依赖 `.jn` 解析阻断 `dep.parseDiags.length > 0`、`dep.canonical?.pairClean === false` 或其他跳过收获情形），经 `BcModule` / `OwnershipCtx` 透传：凡 `ms.ms.viaDefault === true` 且该 `impl` 所属模块不在洁净已收获集内（无法静态证明 `.jn` 未覆写默认体），`calleeKey` 返回 **`null`**，强制 `callApply` 回退到保守 **`FlowContract`**，**严禁套用默认体摘要**！

#### 12.3.2 同源下游消费点全量清点表（根治必改 #2）

逐项核对全部依赖“方法由 trait 默认体还是由 `impl` 提供”或消费 `e.inst.callee` / 依赖 `FnDecl` 节点的下游消费点，及采用方案 A1（`CanonicalModule.externalView`）后的精确归宿：

| # | 消费点与文件位置 | 原先依赖什么 | 采用 `externalView`（方案 A1）后的精确归宿与验证 |
| :-: | :--- | :--- | :--- |
| **1** | **`FlowImpl` 查找**<br>`verify/borrow_cfg/build.ts:1798-1812`<br>`verify/ownership/origin.ts:1079-1086, 1228-1288` | `buildBorrowCfg` 根据 `impl` 块是否含同名方法决定 `viaDefault`；`calleeKey` 据此查 `Trait.m` 或 `${implId}#m` | `externalView` 在配对 trait `impl` 中保留 `.jn` 对 trait 已声明方法的覆写 → `viaDefault = false` → `calleeKey` 命中 `externalImpls` 中的 `${implId}#m`（修复 UAF 两例）；若未收获或缺失摘要，经 `FC-R2-7` 一律回退保守 `FlowContract`，绝不套用默认体摘要 |
| **2** | **效果推导**<br>`verify/effect_inferencer.ts:376-440` | 遍历 `pkg.modules` 的 `coreOf(m.file)` 建 `methodsByType`，仅在未覆写时补入 `traitDecls.defaults` | **继续消费 `m.file`（即完整 `m.canonical.core`）**，不经过 `externalView`；含全部 `.jn` 覆写体与私有辅助函数调用链，精准推导 `J46`（`IO`）等跨模块效果 |
| **3** | **规约纯度检查（`E0801`）**<br>`verify/spec_purity.ts:179-245, 268-342` | 消费 `decl_check` 写入的 `e.inst.callee` 查 `effects.sets` | 下游 `decl_check` 基于 `externalView` 选中配对 trait `impl` 的 `.jn` 覆写 `FnDecl`（与 `canonical.core` 对象全等），`e.inst.callee.fn` 直接按对象身份命中 `effectsByFn` → 捕获“纯默认体 + 含副作用 `.jn` 覆写”在下游 `invariant`/`decreases` 的 `E0801`；原有 F5 语义键桥接继续保留兜底纯 `.jni` `jenny_test` 段 |
| **4** | **析构事实与自定义 `drop`**<br>`sema/check.ts:256-278, 489-493`<br>`verify/decl_check/decl_index.ts:1073`<br>`verify/borrow_cfg/build.ts:1525` | `FnDropFacts`/`DropSigma` 按 `Block` 对象身份从依赖收齐；下游 `dropProviderFor`/`userDrop`/`customDrops` 判定类型 `NeedsDrop` | `dropFacts` 仍在 `sema/check.ts:256-278` 从 `dep.canonical.core` 收获（`Block` 对象与 `effect_inferencer` 一致）；下游 `userDrop`/`customDrops` 读 `externalView`，因 Q8 强制所有对外可见类型的 `fn drop` 声明于 `.jni`，100% 完整可见且不泄漏私有类型 `drop` |
| **5** | **重叠提供者判定（IT-4）**<br>`sema/check.ts:504-538` (`checkPackageImplOverlap`) | 按包收集 `pkg.modules` 的 `coreOf(m.file)` 查全部 `impl` 重叠 | **继续消费 `pkg.modules` 的 `m.canonical.core`**，覆盖 `.jni` 与 `.jn` 全部公私 `impl`，零漏检 |
| **6** | **形式化验证调用图与降级（`inst.callee` 消费方）**<br>`fv/call_graph.ts:169-172, 465-469, 639-641, 726`<br>`fv/vir_call.ts:1118-1155`<br>`fv/vir_lower.ts:897, 1795`<br>`fv/views.ts:534` | `fv/call_graph.ts` 对 `coreFiles` 的 `FnDecl` 按对象身份建 `fnByDecl`；`vir_call.ts:1134` 用 `e.inst.callee.fn` 查 `fnByDecl` | **（核对补充 #9 实测更正）**在 `develop` 导出副本与当前分支同探针实测：下游 `@verify` 调用配对依赖 `pub fn inc` 在两处均 `check` 0 诊断、`jenny verify` 报 `FV_UNSUPPORTED_CONSTRUCT`（`找不到被调函数 inc 的模块索引记录`），根因是 `prepareCheckedCoreProgram` 对每个依赖重新跑 `runFrontendCore` 产生新 `FnDecl` 对象（与 `externalView` 无关，属 `develop` 基线既有缺陷）；已领号登记台账 **`D525`** 留后续单，绝不写成“已对齐” |
| **7** | **泛型实例化后复查与 GC 强环闭包**<br>`verify/decl_check/post_inst.ts:601`<br>`verify/gc/gc_cycle_graph.ts:707` | 调用 `findImplEntityForMethod(idx, implId, name)` 并检查返回的 `fn.body` | `externalView` 中所有已配对 `FnDecl` 与 trait 覆写 `FnDecl` 均指向 `canonical.core` 含体节点（`body !== null`）→ 跨模块泛型实例化后复查与 `W0308` 强环追踪 100% 保持有效（彻底规避方案 A2 无体蓝图桩导致的静默漏检） |
| **8** | **后端代码生成（`jrt` / `C99`）**<br>`backend/js/gen.ts`、`backend/c99/**` | 消费 `prep.coreFiles`（即 `canonical.core`）与 `prep.blueprintFiles`（仅 `testSegs`） | 全仓 `grep` 确认两后端均**不读取 `e.inst.callee`**；发射继续消费 `canonical.core`，确保 `J43` 等 `.jn` 覆写运行期生效、零变更 |

**名字表文件集（`nameFiles`）一致性说明（确认项 #10）**：
- `sema/check.ts` 统一使用同一份 `nameFiles = [core, ...allExternalDecls]`（其中 `allExternalDecls = [...coreBps, ...depMods.map(externalViewOf)]`）传入 4 处：`dep` 收获的 `checkDeclRulesWithIndex` 与 `buildBorrowCfg`，以及入口的 `checkDeclRulesWithIndex`（修正当前 `:410` 传 `undefined` 的隐式依赖，显式传 `nameFiles`）与 `buildBorrowCfg`；
- 由此：① 入口与依赖对所有对外可见声明算得完全一致的 `uname`（`FlowImpl` 键 100% 对齐）；② 各依赖内部的 `.jn` 私有函数/私有类型不在 `nameFiles` 中，`unameOfKey` 确定性回退到带完整模块键的 `fullForm(key)`（`name~<pkgModKey>`），双依赖同名私有函数/私有类型绝不碰撞，也不污染入口诊断显示名。

#### 12.3.3 架构不变量 B：本模块 `.jni` 自足隔离检查遍（确认项 #2）

- 在 `sema/check.ts#checkModuleReport` 检查配对入口（`activeCanonical !== undefined && bpSourceCore !== null` 且 `.jni` 自身无词法/语法阻断错误）时，在 `canonical.core` 主遍之前执行单点函数 `checkBlueprintSelfContained`：
  1. 对纯 `.jni` `bpSourceCore` 执行纯结构深拷贝 `cloneCoreFileForCheck(bpSourceCore)`：保留 `span`/`declKey`/`declSegs`/`projTrait`/`pkgId`/`pkgModKey`，**剥除全部定型与注解字段**（`ty`/`coerce`/`inst`/`iterFn`/`itemTy`/`secondTy`/`binderTy`/`ext`/`constVal`），**绝不写回 `GlobalDeclTable` 的 `bpFile`，绝不与 `canonical.core` 共享任何表达式节点**；
  2. 在 `bpClone` 上运行 `resolveModule(bpClone, [], loadedExternalViews, externalScope, false)` 与 `checkDeclRulesWithIndex(bpClone, externalViewDecls, fileStem, bpRes.diagnostics, bpRes.declRefs, pkgLabels, [bpClone, ...externalViewDecls], allowVnext, entryImplFilter, effectivePtrBytes, constFnImplFiles)`；
  3. 将 `bpSelfCheckDiags` 并入主遍诊断与 `preFiltered`（按 `code@resolve(file):startLine:startCol` 去重，确保 `.jn`/`.jni` 双入口 100% 一致，且阻断错误态误抛 `TyCoverageError`）。

#### 12.3.4 CTFE `constPrivateConsts` 作用域门控：修复 `[P.C]u8` 基线既有漏报（根治必改 #3）

**基线实测结论（2026-12-18 于 `develop` 导出副本与当前 `HEAD` 实跑对比）**：

| 探针场景 | `develop` 基线实测 | 当前 `HEAD` 实测 | 归因 |
| :--- | :--- | :--- | :--- |
| **P1**：本地 `.jni` `pub struct S { pub a: [P.C]u8 }`（`P.C` 在 `bx.jn` `impl P { const C: i64 = 4 }`） | `check bx.jn`：**0 诊断**<br>`check bx.jni`：**0 诊断** | `check bx.jn`：**0 诊断**<br>`check bx.jni`：**0 诊断** | **`develop` 基线既有漏报**（非本单引入） |
| **P2**：下游 `main.jn` `struct M { a: [P.C]u8 }`（`P.C` 在依赖 `bx.jn`） | `check main.jn`：**0 诊断** | `check main.jn`：**0 诊断** | **同源 `develop` 基线既有漏报** |
| **P3**（对照）：本地 `.jni` `pub struct S { pub a: [K]u8 }`（`K` 在 `bx.jn` 顶层私有） | 双入口均报 `E0347` | 双入口均报 `E0347` | 顶层裸名已由 `resolveModule` 拦下 |
| **P5 / P6**（合法正例）：本地 `.jni` `pub const K: i64 = get_c()` 与下游 `const M: i64 = get_c()`（`get_c` 为 `bx.jn` `pub const fn`，体内读 `PRIV_C + P.AC`） | 双入口与下游均 **0 诊断** | 双入口与下游均 **0 诊断** | 必须保持通过 |

**精确根因（两处均未检查调用帧深度/模块归属）**：
1. `compiler/src/verify/decl_check/ctfe.ts:255-290`（`makeDeclConstEvalEnv` 的 `lookupTopConst` 与 `lookupAssocConst`）在查不到 `constDecls` / `resolveStaticAssocConst` 时，**无条件回退**到 `dc.in.idx.constPrivateConsts`（无论当前是否在 `const fn` 体内，即使 `sess.callDepth === 0` 的 `.jni` / 下游数组长度直写位也会命中）；
2. `compiler/src/verify/decl_check/decl_index.ts:499`（`buildConstIntIndex(constSourceFiles, ...)`）把 `constFnImplFiles` 直接混入 `constIntIndex`，使 `neutralEvalConstInt` 同样在顶层无条件查到 `.jn` 私有常量。

**按 SOP §4.3 4 项门槛评估并纳入连带修复（按核对补充 #4/#5 修订最终实现口径）**：
- **同触点**（直接决定不变量 B 与不变量 A 的常量隔离闭环，且触点仅限 `sema/const_eval.ts` + `decl_check/ctfe.ts` + `decl_check/decl_index.ts`）、**规范明文**（`R05 §1` 无修饰项模块内私有、`R15 E0344` 数组长度非合法常量表达式、`R19 §3.3` 第 3 条跨模块求值从配对 `.jn` 读函数体）、**小改动**（约 30 行 + 4 反例/6 正例）、**边界可控**（对既有语料影响为 0），满足 SOP §4.3 全部 4 项门槛，纳入本单连带根治：
  1. **同源物理文件门控（替代原初稿调用帧方案，一次性覆盖核对补充 #5 全部 6 类正例）**：在 `sema/const_eval.ts` 导出纯词法路径规范化判定 `sameConstSourceFile(refSpan, declSpan)`（无 `node:path` 导入，满足 `E43`），并在 `ConstEvalEnv.lookupTopConst` / `lookupAssocConst` 透传当前求值表达式 `expr.span`；`ctfe.ts` 的 `constPrivateConsts` 回退与 `const_eval.ts#buildConstIntIndex` 的 `extraImplFiles` 私有常量分桶均仅当 `sameConstSourceFile(refSpan, privDecl.span)` 为真时放行；
  2. **期望码精确口径（核对补充 #4 更正）**：
     - 本地 `.jni` 直接写 `[P.C]u8`（含先求 `pub const K = get_c()` 再写 `[P.C]u8` 的缓存次序反例）→ 双入口均报 **`E0344`**；
     - 本地 `.jni` 写 `[const { P.C }]u8` → 按 `R05 §1` / `R19 §3.1` 蓝图禁止 `const {}` 报 **`E0105`**（不是 `E0344`）；
     - 下游 `main.jn` 直接写 `[P.C]u8` → 报 **`E0344`**；下游写 `[const { P.C }]u8` → `decl_rules` 报 `E0339` + `const {}` 报 `E0355`（按 `R19 §3.2`）；
     - 核对补充 #5 全部 6 类合法正例（`const fn` 内嵌套 `const {}`、`const fn` 内类型位 `[P.C]u8`、私有 `struct` `invariant` 读私有常量、固有 `pub const fn` 调私有 `const fn`、双模块同名私有常量 `const fn` 互调、泛型函数/方法体内 `[P.C]u8`/`[P.C]T` 下游实例化）因 AST 表达式 `span.file` 均落在对应 `.jn` 内，全部 **0 诊断且双端通过**！
  3. **附带清理**：为防止未入 `nameFiles` 的 `.jn` 私有结构体在 `const fn` 跨模块求值时（正例 ③）经 `ctfe.ts#lookupStruct` 触发 `unameOfKey` 二次转码失真，同步使 `sema/type_names.ts#unameOfKey` 对已有 `名字~模块` 形式幂等；并在 `ctfe.ts#evalConstDecl` 对已知宿主缺成员 `unresolved_field` 交由 `checkTopDecls` 报 `E0339`（保持 `K05` 精准单报 `E0339`、不叠报 `E0344`）。

#### 12.3.5 G1、G3 与三份坏类型遍历收口

- **G1 根治（完整性与覆写签名彻底解耦）**：
  - 彻底删除 `CoreImplDecl.bpDeclaredFnNames`（及 `core/ast.ts` `NON_CHILD_KEYS`、`canonical_merge.ts`、`typed_core_tests.ts` 全部痕迹）；
  - `.jni` 侧 `impl Trait for T` 方法与关联类型完整性（`E06`/`E06_jni`/`E11`/`J41`/`J42`）由架构不变量 B（纯 `.jni` 隔离遍）100% 保证；
  - `canonical.core` 主遍的 `checkTraitImpl` 恢复对合并块 `d.members` 中所有实际存在的方法（无论 `.jni` 是否显式列出、无论 trait 是否有默认体或 `@builtin(builtin_default)`）一律执行 `sigCompat` 与里氏契约检查（`E0507`/`E0508`），**彻底根治 G1**（`L01`～`L05`/`L09`/`L10`/`M01b`/`L13` 报 `E0511`，`L06`/`J43` 通过）。
- **G3 根治（消除 `J07` 与 `J81` 叠报）**：
  - **`J07`**：在 `canonical_merge.ts` 区分 `bpTargetUnresolved`（`forType ?? target` 含坏节点 → 控 `E0516`，保 `D12`/`J06` 报 `E0347,E0516`）与 `bpHeadUnresolved`（`forType !== null` 且 `target` 或 `forType` 含坏节点 → 跳过 `seenTraitImpls` 与方法提供者登记但不设 `malformed`，消 `J07` 多报的 `E0317`）；
  - **`J81`**：在 `resolver.ts:450` 的 `badImports.has(head)` 分支补 `erroredTypes.add(t)`，阻断对失败导入名的误导性 `E0114`，`J81` 精准报 `E0317,E0347`。
- **三份坏类型遍历收归唯一真值源（补充 #5）**：
  - 在 `core/ast.ts` 导出 `errorSpecHasTypeName` 与穷尽全部 10 种 `TypeExpr`（含 `TypeFn.ret.error` 与 `TypeResult.error`）的 `typeExprHasTypeName`，删除 `canonical_merge.ts`、`blueprint_signature.ts`、`syntax_checker.ts` 三处本地实现（顺带修复 `syntax_checker.ts` 原先漏看错误域的缺陷）。

#### 12.3.6 `J42` 最终期望论证与基线实测（根治必改 #4）

**基线实测（2026-12-18 `develop` 导出副本 vs 当前 `HEAD`）**：
- `J42` 源码（`cases.jnp:1795-1805`）：`bx.jni` 写 `pub trait Nm { fn nm(self) -> i64 }; pub struct P { pub v: i64 }; impl Nm for P {}`；`bx.jn` 写 `impl P { pub fn nm(self) -> i64 { return self.v } }`。
- **`develop` 基线实测**：
  - `check bx.jn`：**`E0115`**（1 条诊断——因 `develop` 检查 `.jn` 时把 `.jn` 与 `.jni` 混在一起，`.jn` 未声明的 `pub fn P.nm` 泄漏满足了 `.jni` 的 `impl Nm for P {}`，掩盖了 `E0511`）；
  - `check bx.jni`：**`E0115, E0511`**（2 条诊断——因 `develop` 检查 `.jni` 时隔离检查纯 `.jni`，`impl Nm for P {}` 在 `.jni` 内缺 `nm` 报 `E0511`，同时配对检查报 `E0115`）！
- **当前 `HEAD`（返工 1）实测**：双入口均只报 `E0115`（与 `develop` `check bx.jni` 不一致）。
- **新架构不变量 B 下实测预期**：`check bx.jn` 与 `check bx.jni` **双入口均报 `E0115, E0511`**。

**结论：采用两码并报（`E0115, E0511`），不做去重，且绝不修改历史探针 `cases.jnp`**：
1. **规范依据（两处独立违例）**：`bx.jn:4:7` 违反 `R05 §1` Q6（`.jn` 写未在 `.jni` 声明的 `pub fn P.nm` → `E0115`）；`bx.jni:5:1` 违反 `R05 §1` 蓝图自足性（`.jni` 写空块 `impl Nm for P {}` 却未在 `.jni` 声明 `P.nm` → `E0511`，与 `J41` 以及 `develop` 基线 `check bx.jni` 行为完全一致）；
2. **禁止压制 `E0511` 的架构理由**：若为了在 `J42` 压掉 `E0511` 而让 `.jni` 隔离遍去偷看 `.jn` 未声明的 `pub fn nm`，会直接击穿不变量 B、重新制造 `.jn`/`.jni` 双入口诊断分裂，且当 `.jn` 存在另一处无关 `E0115` 时还会引入 `E0511` 漏报风险；
3. **与 `cases.jnp` 的口径说明**：`cases.jnp` 的 `J42` 冻标 `want=E0115` 是按 `develop` 基线 `check bx.jn` 记下的（未覆盖 `develop` `check bx.jni` 已报两码的事实）。本单**绝不修改 `cases.jnp`**，在 §12.6 如实将 165 格验收探针重放目标写明为“**164 / 165 严格匹配，唯一预期差异为 `J42`（新架构双入口一致报 `E0115,E0511`，与 `develop` `check bx.jni` 一致）**”，并列于 `## 请验收线确认项`。

### 12.4 改什么 / 不改什么（精确触点矩阵）

| 文件 | 改 / 不改 | 改动摘要 |
| :--- | :---: | :--- |
| `compiler/src/core/ast.ts` | **改** | 删除 `ImplDecl.bpDeclaredFnNames`；保留 `bpTargetUnresolved` 并新增 `bpHeadUnresolved?: true`（同步 `NON_CHILD_KEYS`）；新增唯一公共函数 `typeExprHasTypeName`、`errorSpecHasTypeName` 与纯结构克隆辅助 `cloneCoreFileForCheck` |
| `compiler/src/resolve/resolver.ts` | **改** | `stampTypeName` 命中 `badImports.has(head)` 时加入 `erroredTypes.add(t)`（根治 G3 `J81`） |
| `compiler/src/resolve/stamp_package.ts` | **改** | `scopeForPkg` 统一经 `externalViewOf(m)` 暴露对外纯 `.jni` 视图（架构不变量 A） |
| `compiler/src/module/canonical_merge.ts` | **改** | 删除 `bpDeclaredFnNames` 与本地 `typeContainsErrored`（复用 `core/ast.ts#typeExprHasTypeName`）；区分 `bpTargetUnresolved` 与 `bpHeadUnresolved`（根治 G3 `J07`）；在 `CanonicalModule` 新增只读对外投影 **`externalView: CoreModuleFile`**（保留 `.jni` 声明 + 配对 trait `impl` 中 `.jn` 对 trait 已声明方法的覆写，复用 `canonical.core` 的 `FnDecl` 对象引用，根治必改 #1/#2） |
| `compiler/src/frontend/blueprint_signature.ts` | **改** | 删除本地 `typeHasErrored`/`errSpecHasErrored`，复用 `core/ast.ts` 唯一导出 |
| `compiler/src/verify/syntax_checker.ts` | **改** | 删除漏看错误域的本地 `coreTypeHasErrored`，复用 `core/ast.ts#typeExprHasTypeName` |
| `compiler/src/verify/decl_check/decl_rules.ts` | **改** | `checkTraitImpl` 删除 `bpDeclaredFnNames` / `validInherentCand` 补丁，恢复对合并块内全部存在方法做 `sigCompat` 与里氏契约检查（根治 G1）；`seenTraitImpls` 同时跳过 `d.bpHeadUnresolved === true`（根治 `J07`） |
| `compiler/src/verify/decl_check/decl_index.ts` | **改** | ① `d.bpHeadUnresolved === true` 跳过方法提供者登记且不置 `malformed`（根治 `J07`）；② `constPrivateConsts` 记录所属 `modKey` 且 `buildConstIntIndex` 将 `constFnImplFiles` 私有常量分桶隔离（连带修复必改 #3） |
| `compiler/src/sema/const_eval.ts` | **改** | `EvalFrame` 增 `constFnModKey?: string`（仅 `callDepth > 0` 进入 `const fn` 时设定，顶层与 `const {}` 为 `undefined`），透传给 `lookupTopConst` / `lookupAssocConst`；`makeConstEvalEnvFromIndex` 同口径门控私有常量回退（连带修复必改 #3） |
| `compiler/src/verify/decl_check/ctfe.ts` | **改** | `lookupTopConst` 与 `lookupAssocConst` 仅当 `activeConstFnModKey !== undefined` 且匹配私有常量所属 `modKey` 时才查 `dc.in.idx.constPrivateConsts`（连带修复必改 #3：`[P.C]u8` 本地 `.jni` 与下游均报 `E0344`，`pub const K = get_c()` 保持通过） |
| `compiler/src/verify/borrow_cfg/ir.ts`、`compiler/src/verify/ownership/context.ts`、`compiler/src/verify/ownership/origin.ts` | **改** | 透传 `unharvestedImplModKeys`（未洁净收获依赖集合）；`calleeKey` 在 `ms.ms.viaDefault === true` 时：① 优先命中已收获的 `${implId}#m` 覆写摘要；② 若 `impl` 所属模块未洁净收获则返回 `null` 触发 `callApply` 回退保守 `FlowContract`，严禁套用默认体摘要（`FC-R2-7`） |
| `compiler/src/sema/check.ts` | **改** | ① 落地架构不变量 A（修订版）：`externalDecls`、`loadedModules`、依赖定型 `depSubMods`/`depLoaded`、补齐遍 `subMods`/`loaded` 统一经 `externalViewOf(m)` 取 `CanonicalModule.externalView`；向 `checkDeclRulesWithIndex` 显式传入与依赖一致的 `nameFiles`；记录未洁净收获模块集传入所有权检查器；② 落地架构不变量 B：对配对入口（含 `pkg !== null` 与 `pkg === null` `synthCanonical`）在 `cloneCoreFileForCheck(bpCore)` 上运行单点纯 `.jni` 自足声明检查遍，按 `code@file:line:col` 去重并纳入 `preFiltered` |
| `compiler/tests/core/typed_core_tests.ts` | **改** | 同步 `NON_CHILD_KEYS` 断言（移除 `bpDeclaredFnNames`、纳入 `bpHeadUnresolved`） |
| `compiler/tests/sema/canonical_module_tests.ts` | **改** | 补齐 G1～G3、`J41`/`J20`/`J23`、2 例 `FlowImpl` UAF 反例 + 对照例 + 正例、跨模块 `spec_purity` 覆写副作用反例、`[P.C]u8`（本地 `.jni` / 下游 / `const {}`）反例与 `pub const K = get_c()` 正例、2-依赖同名私有函数/私有类型探针、`D524`（`K04`/`N03`） |
| `docs/ledger/compiler.md` | **改（仅编码期）** | 编码完成并锁入 `K04`/`N03` 回归后，按核对答复 #7 给 `D524` 追加一条“已修，待独立验收”轨迹（是否关闭由验收线复核决定） |
| `compiler/src/backend/**`、`compiler/src/fv/**`、`compiler/src/verify/effect_inferencer.ts`、`compiler/src/verify/spec_purity.ts`、`docs/tests/**`、`D521`/`D522`/`D523`、`R2b`/`R2c` 留存项 | **不改** | 采用 `externalView` 复用 `canonical.core` `FnDecl` 对象身份后，`fv/call_graph.ts`、`fv/vir_call.ts`、`spec_purity.ts`、`post_inst.ts`、`gc_cycle_graph.ts` 与两后端全部天然对齐，无需修改；历史探针 `docs/tests/**` 只读不改 |

### 12.5 返工 2 失败关闭防线清单（按 AST 消费点与管线阶段清点）

| 编号 | 阶段 / AST 消费点 | 失败关闭防线要求 | 违例行为 / 断言 |
| :--- | :--- | :--- | :--- |
| **FC-R2-1** | `checkTraitImpl` 消费 `ImplDecl.members`（`decl_rules.ts`） | 完整性检查（纯 `.jni` 遍）与覆写签名/契约检查（`canonical.core` 主遍）彻底解耦；凡合并后 `d.members` 中存在同名覆写（无论 `.jni` 是否列出、无论 trait 是否有默认体或 `@builtin(builtin_default)`），**必须**进入 `sigCompat` 与 `E0507`/`E0508` 检查，严禁因默认体存在而跳过 | 签名错配必报 `E0511`（`L01`～`L05`/`L09`/`L10`/`M01b`/`L13`），阻断 C99 double free 与 `jrt` `illtyped` |
| **FC-R2-2** | 纯 `.jni` 自足遍消费全部 `.jni` 表达式位（`sema/check.ts`） | 对 `cloneCoreFileForCheck(bpCore)` 完整运行 `resolveModule` + `checkDeclRulesWithIndex`：覆盖 `FnDecl.contracts`、`ConstDecl.value`、`StaticDecl.value`、`StructDecl.invariants`、`StructDecl.fields[].defaultValue`、`TraitDecl` 默认体、`TypeConstArg`、`ImplDecl` 目标/关联常量/方法/完整性；禁止访问任何 `.jn` 私有顶层声明、私有导入、私有方法、私有关联函数、私有关联常量、私有 trait 与私有固有关联类型 | 顶层名隔离报 `E0347`，成员/算符/关联项隔离报 `E0339`，`.jni` 缺必需方法报 `E0511`（含 `J42` 双入口并报 `E0115,E0511`），双入口诊断 100% 一致 |
| **FC-R2-3** | 下游模块消费依赖对外投影 `externalView`（`canonical_merge.ts` + `sema/check.ts` + `stamp_package.ts`） | `externalView` 仅包含 `.jni` 声明项 + 配对 trait `impl` 中 `.jn` 对该 trait 已声明方法的覆写（共享 `canonical.core` 的 `StructDecl`/`EnumDecl`/`ErrorDecl`/`TraitDecl`/`TypeAliasDecl`/`ConstDecl`/`StaticDecl`/`FnDecl` 对象身份），每模块单次构造、绝不入 `coreFiles`/`blueprintFiles`；彻底剥除依赖 `.jn` 私有顶层项、私有固有方法（`K04`）、私有关联函数（`N03`）、私有关联常量（`N04`）、私有 trait impl 与非 trait 声明方法；`PackageScope.hasPrivateMember` 仅提供只读布尔谓词供成员导入区分 `E0504` 与 `E0347`（不暴露声明节点） | 下游越权访问报 `E0339`；`spec_purity.ts` 捕获覆写 `IO` 报 `E0801`、`post_inst`/`gc_cycle_graph` 零退化、`E0504-N3` 精准报 `E0504`（跨模块 `jenny verify` 基线既有缺陷已单列 `D525`） |
| **FC-R2-4** | `cloneCoreFileForCheck` 只读与零污染边界（`core/ast.ts` + `sema/check.ts`） | 纯 `.jni` 自足遍仅操作剥除注解后的深拷贝 `bpClone`，绝不向 `GlobalDeclTable` 的 `bpFile` 写入任何 `ty`/`coerce`/`inst`，绝不与 `canonical.core` 共享表达式节点对象 | `E36` `ty_audit` 冲突 = 0、`E37` 0 新增状态、`phase1Table` 架构锁不变 |
| **FC-R2-5** | `badImports` 与 `bpHeadUnresolved` 坏类型防叠报（`resolver.ts` + `canonical_merge.ts` + `decl_rules.ts` + `decl_index.ts`） | 导入失败名（`badImports`）引用的 `TypeName` 必入 `erroredTypes`（`J81` 消 `E0114`）；`.jni` trait impl `target` 含坏节点时标 `bpHeadUnresolved`（`J07` 消 `E0317` 且不伪报 `E0516`）；`forType` 含坏节点时标 `bpTargetUnresolved`（`D12`/`J06` 仍报 `E0347,E0516`） | `J07` 精确报 `E0347`，`J81` 精确报 `E0317,E0347`，`D12`/`J06` 精确报 `E0347,E0516` |
| **FC-R2-6** | 单一 `typeExprHasTypeName` 穷尽遍历（`core/ast.ts`） | 全编译器仅此一处判断 `TypeExpr` 是否含指定 `TypeName` 集合，穷尽全部 10 种 `TypeExpr`（含 `TypeFn.ret.error` 与 `TypeResult.error`），`canonical_merge.ts`、`blueprint_signature.ts`、`syntax_checker.ts` 全部复用 | 零重复副本、`syntax_checker.ts` 不再漏看错误域 |
| **FC-R2-7** | **下游 trait 方法 `FlowImpl` 失败关闭防线**（`ownership/origin.ts` + `sema/check.ts`） | 配对 trait `impl` 覆写默认方法时，下游 `buildBorrowCfg` 以 `viaDefault = false` 查 `${implId}#m`；即使某路径出现 `viaDefault = true`，`calleeKey` 先查已收获的 `${implId}#m`，且凡所属模块未洁净收获（无法静态证实未覆写）一律返回 `null` 触发 `callApply` 回退保守 `FlowContract`，**严禁套用 trait 默认体摘要** | 两例 UAF 反例稳定报 `E0203` / `E0202`；拿不到实际提供者摘要时一律走 `FlowContract` 保守封堵，绝不借用默认体放行 |
| **FC-R2-8** | **CTFE `constPrivateConsts` 同源文件门控**（`sema/const_eval.ts` + `decl_check/ctfe.ts` + `decl_index.ts`） | `lookupTopConst` / `lookupAssocConst` 与 `buildConstIntIndex` 的 `extraImplFiles` 私有常量分桶仅当 `sameConstSourceFile(refSpan, privDecl.span)` 为真时才允许回退命中；`.jni` 顶层位（含缓存次序反例）与下游模块严禁回退，`.jn` 内部 `const fn` / 嵌套 `const {}` / 私有 `invariant` / 泛型体天然放行 | 本地 `.jni` 与下游 `[P.C]u8`（含先 `pub const K = get_c()` 缓存次序）必报 `E0344`；本地 `.jni` `[const { P.C }]u8` 报 `E0105`；下游 `[const { P.C }]u8` 报 `E0339,E0355`；6 类正例全部 0 诊断且双端通过 |

### 12.6 `impact-predict` 核对与探针/变异规划

- **`impact-predict`**：复用本日志 §7 既有 ```json impact-predict 代码块（不新增重复块防解析歧义）。理由：G1/G2/G3 与 CTFE 私有常量门控均为修复规范违例与基线漏报，全仓 1,164 对配对文件跨模块引用 `.jn` 私有成员扫描命中 0 处，预期较 `develop` 新增预测外变化 = 0（编码阶段由 `node tools/orchestrator.ts verify` 实测确认）。
- **探针重放目标（编码期必跑）**：
  - 本单全部 **165 格**验收探针（`docs/tests/2026-12-18_front_r2a_canonical_module_q5_q8_acceptance_probes/run_probes.mjs`，不改历史探针文件）：目标 **164 / 165 严格匹配**，唯一预期差异为 **`J42`**（`cases.jnp` 冻标 `E0115`，新架构下双入口均报 `E0115,E0511`，与 `develop` 基线 `check bx.jni` 一致，见 §12.3.6）；
  - 旧探针重放：D494（258 格）、D495（141 格）、D496（129 格）均保持 **0 不符**。
- **常驻回归（`canonical_module_tests.ts`）与撤回变异规划（补齐必改 #6 与注 #10）**：
  - **常驻回归新增组**：
    1. G1～G3 全部正反例 + `J41`（锁 `Y3`）、`J20`/`J23`（锁 `Y8`）；
    2. **借用流 `FlowImpl` 4 例**（必改 #6）：① 反例一（默认体返回字面量、`.jn` 覆写返回形参 `a`，下游让结果逃出 `a` 作用域 → `E0203`）；② 反例二（`.jn` 覆写返回 `self` 内 `String` 视图，下游 `drop p` 后再用 → `E0202`）；③ 对照例（`.jni` 显式列出该方法 → `E0203`/`E0202`）；④ 正例（`.jn` 覆写借用流与默认体相同 → 零诊断 + `jrt` 通过）；
    3. **跨模块 `spec_purity` 反例**（必改 #2）：`.jni` 纯默认体 + 空块 `impl Df for P {}`，`.jn` 覆写含 `IO`，下游 `while ... invariant p.f() == 7` → `E0801`；
    4. **CTFE 私有常量隔离 4 例**（必改 #3/#6）：① 本地 `.jni` `pub struct S { pub a: [P.C]u8 }` → `E0344`；② 下游 `main.jn` `struct M { a: [P.C]u8 }` → `E0344`；③ `[const { P.C }]u8` → `E0344`；④ 正例 `.jni` `pub const K: i64 = get_c()` 与下游 `const M: i64 = get_c()`（经配对 `const fn` 合法读取 `.jn` 私有顶层与关联常量 → 零诊断）；
    5. **2-依赖同名私有函数/私有类型抽样探针**（注 #10）：两依赖模块各含同名私有函数与同名私有类型，入口同时导入二者，验证 `nameFiles` 一致性且零串名/误报；
    6. **`D524` 锁例**（注 #7）：`K04`（下游调用依赖私有固有方法 → `E0339`）、`N03`（下游调用依赖私有关联函数 → `E0339`）。
  - **导出副本撤回变异必杀清单（新增 `M-FlowImpl` 与 `M-CtfePriv`）**：
    - `Y3`（`J41` 变红）、`Y8`（`J20`/`J23` 变红）、`M-G1`（`L01`/`M01b` 变红）、`M-G2a`（`J01`～`J03`/`K05`～`K07`/`N01`/`N02` 变红）、`M-G2b`（`N04`/`K04`/`N03` 变红）、`M-G3a`（`J07` 变红）、`M-G3b`（`J81` 变红）、**`M-FlowImpl`**（令下游改回套用默认体摘要：删去 `externalView` 中的 `.jn` trait 覆写并撤销 `calleeKey` 的 `overrideKey` 保护 → 2 例 UAF 反例与 `spec_purity` 反例必变红）、**`M-CtfePriv`**（撤回 `ctfe.ts` 的 `activeConstFnModKey` 门控 → `[P.C]u8` 本地 `.jni` 与下游反例必变红）。

### 12.7 返工 2 确认项（历史归档）

#### 12.7.1 待用户裁定项（历史归档）

无。

（用户决策 Q2 已拍板选 A“先写结构方案，再修 G1～G3”；本次修订涉及的 `FlowImpl` 健全性、CTFE 私有常量作用域隔离与 `J42` 两码并报均由现行 `R03 §3.6/§3.7`、`R05 §1`、`R19 §3` 及 `develop` 基线实测直接确定，无规范空白或矛盾。）

#### 12.7.2 请验收线确认项（历史归档，已由返工 2 核对补充答复）

1. **架构不变量 A 修订选型（方案 A1 `CanonicalModule.externalView` + `FC-R2-7` `FlowContract` 失败关闭防线）**：如 §12.3.1 与 §12.3.2 论证，由 `buildCanonicalModule` 单点构造 `externalView`（仅含 `.jni` 声明 + 配对 trait `impl` 中 `.jn` 对该 trait 已声明方法的覆写，且复用 `canonical.core` 的 `FnDecl` 对象身份），同时在 `ownership/origin.ts#calleeKey` 增加覆写键优先与未收获模块回退保守 `FlowContract` 防线——一并解决 `FlowImpl` UAF、`spec_purity`（`E0801`）、`fv/call_graph` 对象身份匹配与 `post_inst`/`gc_cycle_graph` 体可见性 4 处同源问题。请核对线确认该方案。
2. **`J42` 最终期望为两码并报（`E0115,E0511`）且不修改 `cases.jnp`**：如 §12.3.6 实测，`develop` 基线 `check bx.jni` 已报 `E0115,E0511`（仅 `check bx.jn` 因漏隔离掩盖了 `E0511`）；新架构不变量 B 下双入口统一报 `E0115,E0511` 符合 `R05 §1`，165 格探针重放以 `164 / 165 + J42 预期并报` 口径复核，不改动历史探针文件。请核对线确认。
3. **连带修复基线既有 CTFE `[P.C]u8` 泄漏（SOP §4.3）**：如 §12.3.4 实测，本地 `.jni` 与下游 `main.jn` 的 `[P.C]u8` 在 `develop` 基线均漏报（0 诊断），根因是 `ctfe.ts`/`const_eval.ts` 未按 `const fn` 调用帧与模块归属门控 `constPrivateConsts`；修复约 25 行、规范明文且边界可控，拟按 SOP §4.3 纳入本单连带根治（同时保留 `pub const K = get_c()` 正例）。请核对线确认。

> **前序已确认项归档（本轮核对答复 #7～#10）**：① `D524`（`K04`/`N03`）随不变量 A 解决并在编码期锁入回归后追加“已修，待独立验收”轨迹；② 删除 `bpDeclaredFnNames`，仅保留 `bpTargetUnresolved` 与 `bpHeadUnresolved`，`bpClone` 零回写且按 `code@file:line:col` 去重；③ 采用方案一（两条正交不变量）；④ `nameFiles` 入口与依赖一致并补 2-依赖同名私有项回归。

---

## 13. 返工 2 实施记录与提交态实测

### 13.1 代码改动与提交清单（全部根治，零临时补丁）

| 提交短哈希 | 性质 | 改动摘要 |
| :--- | :---: | :--- |
| `3edb8abab` | 根本解决 | 落地 §12 返工 2 结构方案与核对补充 #1～#8：`core/ast.ts`（删 `bpDeclaredFnNames`、增 `bpHeadUnresolved` / `typeExprHasTypeName` / `errorSpecHasTypeName` / `cloneCoreFileForCheck`）、`canonical_merge.ts`（构造只读 `CanonicalModule.externalView` 方案 A1 + `bpHeadUnresolved`）、`decl_rules.ts` / `decl_index.ts`（G1 解耦 + `J07` 防叠报 + `ConstIntIndex` 私有常量分桶）、`resolver.ts`（`J81` `badImports` 并入 `erroredTypes`）、`sema/check.ts`（不变量 A `externalViewOf` + 按 `LoadedModule` 排除自身 + `unharvestedModKeys` + 不变量 B `bpClone` 隔离自检遍）、`ownership/origin.ts` / `context.ts` / `ownership_checker.ts` / `borrow_cfg/build.ts` / `core/types.ts`（`FC-R2-7` `FlowContract` 失败关闭防线）、`sema/const_eval.ts` / `decl_check/ctfe.ts` / `sema/type_names.ts`（`FC-R2-8` 同源文件私有常量门控 + `unameOfKey` 幂等化）、`blueprint_signature.ts` / `syntax_checker.ts`（复用单一坏类型遍历）；`typed_core_tests.ts` 同步 `NON_CHILD_KEYS`；`canonical_module_tests.ts` 扩至 21 项 |
| `5dca3ccd0` | 根本解决 | `resolve/module_paths.ts` + `resolve/stamp_package.ts`：为 `PackageScope` 新增只读布尔谓词 `hasPrivateMember(modKey, name)`（仅判 `.jn` 私有顶层名是否存在，绝不暴露声明节点或类型身份），消除不变量 A 落地后 `E0504-N3`（`import lib.a.{hidden}`）叠报 `E0347` 的预测外变化 |
| `0c9b09e0c` | 根本解决 | `sema/const_eval.ts`：用纯词法路径规范化 `normConstFilePath` 替换 `node:path` 导入，满足 `E43`（`lower_import_guard`）单向导入守卫 |

> **核对补充逐项落实情况**：
> - **核对补充 #1～#3（确认项 1～3）**：全部落地（方案 A1 `externalView` + `FC-R2-7` 保守 `FlowContract`；`J42` 双入口并报 `E0115,E0511` 且未改 `cases.jnp`；CTFE `[P.C]u8` 连带根治）。
> - **核对补充 #4（`[const { P.C }]u8` 期望码更正）**：已更正 §12.3.4 与 `FC-R2-8`，并在 `canonical_module_tests.ts` #20 分别锁住本地 `.jni` 报 `E0105`、下游 `main.jn` 报 `E0339,E0355`（以及本地 `.jni` 与下游 `[P.C]u8` 报 `E0344`）。
> - **核对补充 #5（6 类 CTFE 正例 + 缓存次序反例）**：`canonical_module_tests.ts` #20 全量锁住 4 反例（含先 `pub const K = get_c()` 再 `pub struct S { pub a: [P.C]u8 }` 缓存次序反例）+ 全部 6 类正例并实跑 `jrt` + `C99` 双端（`posAll` 得 `19`，`posCross` 得 `3`）。
> - **核对补充 #6（对象排除与 `allPkgCores`）**：`sema/check.ts` 依赖定型与补齐遍均改为 `pkg.modules.filter((x) => x !== dep).map(externalViewOf)` 按 `LoadedModule` 排除自身，`allPkgCores` 保留完整 `canonical.core` 供 `checkMissingEnsures` 使用。
> - **核对补充 #7（`externalView` 构造与无跨文件 `ImplDecl` 对象身份消费点）**：`externalView` 每模块只构造一次、`stampModuleIdentity` + `registerCanonicalCore` 登记、主声明与合并后 `FnDecl` 全部复用 `canonical.core` 同一对象、绝不入 `coreFiles`/`blueprintFiles`；全仓检索 `Map<...ImplDecl>` / `Set<...ImplDecl>` 确认无跨文件集按 `ImplDecl` 对象身份匹配（`borrow_cfg/build.ts#declImplEntityByDecl` 与 `decl_index.ts` 消费同一 `externalView`）。
> - **核对补充 #8（`unharvestedModKeys` 精确口径与纯 `.jni` 正例）**：仅当依赖模块存在 `.jn` 实现体（`dep.implFile != null`）且 `dep.parseDiags.length > 0` 或 `dep.canonical?.pairClean === false` 时记入 `unharvestedModKeys`；纯 `.jni` 模块、内建与 `std` 纯蓝图绝不进入；`canonical_module_tests.ts` #19 补锁纯 `.jni` 依赖空块盖章使用默认体下游零诊断 + 双端运行。
> - **核对补充 #9（跨模块 `jenny verify` 基线实测与建档）**：在 `develop` 导出副本上用同探针实测，确认 `develop` 同样在 `check` 0 诊断下 `jenny verify` 报 `FV_UNSUPPORTED_CONSTRUCT`（`找不到被调函数 inc 的模块索引记录`）；已运行 `node tools/ledger_seq.ts alloc D 1 --task T-20261218-front-r2a-canonical-module-q5-q8` 领取 **`D525`** 写入 `docs/ledger/compiler.md` 并如实更正 §12.3.2 #6 与 `FC-R2-3`。

### 13.2 提交态实测结果（基于代码最终提交 `0c9b09e0c`）

1. **主控自检门禁（`node tools/orchestrator.ts verify` on `0c9b09e0`，耗时 963.6s，已由主控入账）**：
   - **结果**：✅ **通过**
   - `preflight`：通过（跳过第 2 项三件套闭环留待 PREFLIGHT 核对）
   - 第 6 项 `impact_scan`：✅ **预测外变化 0**（含 `E0504-N3` 修复后全量语料 0 预测外差异）
   - 第 8 项 `patch_census`：✅ `S=108 F=45 T=7 R=213 W=173 K=39 G=13`
   - 第 9 项形式化门禁：SKIP（未触及 `formal/`）
   - `regress`：**52 / 52 全部通过**（含 E9 `canonical_module_tests` 21/21、E16 规范语料 `run 3641/3641`、E19 `tsc 0 错误`、E23 差分健全性缺陷 0/0、E24 模糊健全性缺陷 0/0、E27/E28/E29 健全性矩阵异常 0、E31 `typed_core_tests` 22/22、E32 转换网格 3143/3143、E33 R15 探针 1145/1145、E36 `typeOf` 冲突 0、E37 模块状态 9/9 一致、E43 导入方向 0 违规 47/47、E49 C99 ABI 28/28、E50 双后端黄金差分 `runtimeDiffPassed=91 + compileOnlyDriverLimitPassed=4, failed=0`、E52 Z3 健全性 75/75）
   - `regress --catalog`：✅ **一致**
   - 注：返工 2 未触及 `E16X_FULL_TRIGGERS`（`state_reset.ts`/`check_file.ts`/`jenny.ts` 等）且 `E37` 0 新增模块状态，按实施 SOP §5 无需另跑 `--full` / `--cross-check`。
2. **本单 165 格验收探针重放**（`node docs/tests/2026-12-18_front_r2a_canonical_module_q5_q8_acceptance_probes/run_probes.mjs compiler`，未改动只读 `cases.jnp`）：
   - **合计 165 格，待验侧匹配 164 / 165，唯一不符为预期内的 `J42`**：
     - `J42`：实测 `check=E0115,E0511`（与 `develop` `check bx.jni` 及核对答复 #2 批准口径完全一致；`cases.jnp` 冻标 `want=E0115` 未改动）；
     - G1 全组（`L01`～`L05`/`L09`/`L10`/`L13`/`M01b` → `E0511`；`L06`/`J43` → `0 诊断`）、G2 全组（`J01`～`J03`/`K01_jni`/`K05`～`K07`/`K11`/`N01`/`N02`/`N04` → `E0339`）、`D524`（`K04`/`N03` → `E0339`）、G3（`J07` → `E0347`，`J81` → `E0317,E0347`）全部符合，除 `J42` 外 **0 不符**。
3. **历史 `.jnp` 探针全量重放**：
   - `D494`（`2026-12-17_d494_alias_head_args_acceptance_probes`）：**合计 258 格，不符 0**；
   - `D495`（`2026-12-17_d495_fn_type_impl_overlap_acceptance_probes`）：**合计 141 格，不符 0**（含 `V8`/`V9`/`V11`/`V12`、`R15`/`R18`、`S1a`～`S2b`）；
   - `D496`（`2026-12-17_d496_trait_const_param_rebind_acceptance_probes`）：**合计 129 格，不符 0**。
4. **导出副本撤回变异实测（基于 `git archive 0c9b09e0`，9 / 9 全部击杀）**：

| 编号 | 变异内容 | 结果 | 捕获用例（`canonical_module_tests.ts`） |
| :--- | :--- | :---: | :--- |
| `Y3` | 跳过 `bpClone` 产出的 `E0511` | **KILLED** | #12 (`:585`) / #17 (`J41`) |
| `Y8` | `bound_alias.ts` 约束实参改回按源码文字 | **KILLED** | #11 (`:523`) / #17 (`J20`/`J23`) |
| `M-G1` | `decl_rules.ts#checkTraitImpl` 跳过默认体方法覆写签名核对 | **KILLED** | #16 (`:757`, `L01`/`M01b`) |
| `M-G2a` | `sema/check.ts` 关闭 `bpClone` 纯 `.jni` 隔离遍 | **KILLED** | #12 (`:585`) / #17 (`J01`～`N02`) |
| `M-G2b` | `stamp_package.ts#externalViewOf` 退回返回完整 `canonical.core` | **KILLED** | #17 (`:864`, `N04`/`K04`/`N03`) |
| `M-G3a` | 移除 `decl_index.ts`/`decl_rules.ts` 的 `bpHeadUnresolved` 守卫 | **KILLED** | #18 (`:921`, `J07`) |
| `M-G3b` | 移除 `resolver.ts` `badImports` 并入 `erroredTypes` | **KILLED** | #18 (`:931`, `J81`) |
| `M-FlowImpl` | `externalView` 剔除 `.jn` 默认体覆写且 `origin.ts#calleeKey` 撤销 `overrideKey` 优先 | **KILLED** | #19 (`:952`, UAF 反例 ①/② + `spec_purity`) |
| `M-CtfePriv` | `const_eval.ts#sameConstSourceFile` 恒返回 `true` | **KILLED** | #20 (`:1011`, `[P.C]u8` 本地 `.jni`/下游/缓存次序反例) |

### 13.3 没做 / 交接与台账同步

- **未做 / 留后续单**：R2b/R2c 清理（`LoadedModule.bpFile`/`implFile` 过渡期只读兼容字段与历史兼容分支）、基线既有台账 `D521`（C99 固有 `impl` 关联类型归一）、`D522`（`.jni` 显式列出默认体方法 `.jn` 省略时后端织入）、`D523`（`sigCompat` 错误域比较）、**`D525`**（`prepareCheckedCoreProgram` 重解析导致跨模块 `jenny verify` 报 `FV_UNSUPPORTED_CONSTRUCT`）。
- **台账更新（`docs/ledger/compiler.md`）**：
  - `D513`、`D515`：追加返工 2 验证轨迹，状态保持“待验收”；
  - `D524`：随不变量 A 一并根治且 `K04`/`N03` 锁入 `canonical_module_tests.ts` #17，按核对答复 #7 在总览更新短状态为“待验收”、在详情卡片追加“已修（根本解决），待独立验收”轨迹（是否关闭由独立验收复核决定）；
  - **`D525`**（经 `node tools/ledger_seq.ts alloc D 1` 领号）：新登记 `develop` 基线既有的跨模块 `jenny verify` `FV_UNSUPPORTED_CONSTRUCT` 缺陷，开放待排期。

---

## 14. 返工 3 结构设计卡（第 0 步：Q3=A 唯一方法提供者判定与后端按已解析 `impl` 派发）

> **依据**：用户决策 **Q3 = A**（[`T-20261218-front-r2a-canonical-module-q5-q8_Q3.md`](../../orchestrator/batches/B-20261218-front-r2-two-phase-ast/decisions/T-20261218-front-r2a-canonical-module-q5-q8_Q3.md)）——**同包按 `R03 §1.5 IT-4` 字面私有固有方法算提供者，跨包不算提供者，后端按已解析的 `impl` 派发**；同步回应返工 2 复核报告（[`2026-12-18_front_r2a_canonical_module_q5_q8_acceptance_rework2.md`](../../tests/2026-12-18_front_r2a_canonical_module_q5_q8_acceptance_rework2.md)）检出的 H1 健全性缺陷与 `Z1`/`Z3` 漏测项。本阶段**仅写设计卡，不改实现代码**。

### 14.1 根因复盘与触点扫描口径

**H1 根因（单句总结）**：
1. 返工 2 的架构不变量 A（`CanonicalModule.externalView`）把 `.jn` 私有固有方法从下游视图剥除后，**同包**内检查器（`decl_index.ts` / `decl_rules.ts`）看不到同包依赖的私有固有方法、按 trait 默认体定型，而重叠检查（`checkPackageImplOverlap`）与后端（`jrt` / `C99`）仍读完整 `canonical.core` 并按裸 `(类型头, 方法名)` 固有优先派发，导致 `S01`、`R03`、`S04`、`S05` 放行后运行违例；
2. **跨包**时，下游 `app` 合法地不视 `dep` 私有固有方法为提供者，但 `jrt`（`rt.call`/`rt.callBound` 忽略 `e.inst.call.implId`，因 `operators.ts:345` 为非泛型方法置 `recvDicts: true` 导致 `emitGenericMethodCall` 返回 `null`）与 `C99`（`mono.ts:1851` 无条件先查 `ctx.inherentMethods`、`c99/emit_call.ts:1453` 多候选无条件偏选 `traitKey === null`）仍按裸名派发到 `dep` 的私有固有方法，导致 `X02`、`X03`、`X04`（以及基线既有 `D350` / `X01`）出现 double free / `illtyped` / 错值；
3. 此外，核查 `prepareCheckedCoreProgram`（`check_file.ts:829-842`）发现：入口检查（`nameFiles = [entry, ...externalViews]`）与后端编译（`installNameTable(coreFiles)` 含所有依赖私有声明）的 `activeNames` 不同，**裸 `implId`（含 `uname`）会在两包存在同名私有 trait 时发生漂移**；故调用点注解必须携带与 `activeNames` 无关的稳定键 **`implModKey` + `traitDeclKey`**。

**实际检索目录与关键词/正则（供验收线同口径复核）**：
- `compiler/src/`：`grep -rn "inherentProviderFor\|inherentCover\|checkPackageImplOverlap\|implEntities\|emitImplBody" compiler/src/`
- `compiler/src/verify/decl_check/`：`grep -rn "writeCallInst(" compiler/src/verify/decl_check/`
- `compiler/src/backend/` 与 `compiler/runtime/`：`grep -rn "emitImplBody\|inst\.implId\|\.implId\|callMethod\|rpat\|recordVTable\|callBound\|operatorOf\|opCall" compiler/src/backend/ compiler/runtime/`
- `compiler/src/backend/js/gen.ts`：`grep -n "this\.methods\.get(\|rt\.(makeDyn|defineMethod|defineOperator|call\(|callBound|callStatic)" compiler/src/backend/js/gen.ts`
- `compiler/runtime/jrt.ts`：`grep -n "this\.methods\.get(\|this\.operators\.get(\|callBound\|selectDef\|dropDispatch" compiler/runtime/jrt.ts`
- `compiler/tests/spec_corpus/E0317/` 与 `E0511/`：`grep -rn "\[dependencies\]" compiler/tests/spec_corpus/E0317 compiler/tests/spec_corpus/E0511`（实测命中 **0 处**）。
- `compiler/tools/lower_import_guard.ts`：核对 `JRT_ALLOWED_SRC_FILES`（已含 `src/core/ast.ts`）与 `LOWER_ALLOWED_SEMA_FILES`，确认无需改动 `E43` 白名单、零新增模块级可变状态（`E37` 保持 9/9）。

### 14.2 单一真值判定与全部消费点全量清单（核对要求 #1）

#### 14.2.1 唯一判定函数（落点 `compiler/src/core/ast.ts`，全层含 `runtime/jrt.ts` 直接复用）

在 `compiler/src/core/ast.ts`（紧邻既有 `splitPkgModKey`，已在 `JRT_ALLOWED_SRC_FILES` 及全编译器无环底包中，**零 E43 白名单改动、零平行状态表**）定义全仓唯一一份 Q3 = A 判定原语：

1. **Trait `impl` 固有覆盖判定 `inherentMethodCoversTraitImpl(inherentModKey, inherentVis, traitImplModKey): boolean`**：
   - `inherentVis === "pub"` → **`true`**（任何包中公开固有方法均算提供者）；
   - `inherentModKey === traitImplModKey` → **`true`**（同模块固有方法均算提供者）；
   - `splitPkgModKey(inherentModKey).pkgId !== "" && splitPkgModKey(inherentModKey).pkgId === splitPkgModKey(traitImplModKey).pkgId` → **`true`**（**同包按 `R03 §1.5 IT-4` 字面，私有/`pkg` 固有方法均算提供者**）；
   - 其余（**跨包**或无清单单文件 `""` 下的私有/`pkg` 固有方法）→ **`false`**（**跨包不算提供者**）。
2. **三段式 Trait 方法提供者唯一次序**（所有检查器、重叠检查、借用流、效果推导、`jrt`、C99 共享同一算法）：
   给定目标类型 `τ`、目标 `traitImpl`（`traitDeclKey`, `traitImplModKey`）与方法 `m`（是否为 `@builtin(builtin_default)`）：
   - **① `traitImpl` 自身写出的方法体**（`m.body !== null`）；
   - **② 涵盖 `τ` 的固有方法 `inh`**：仅当 `!isBuiltinDefault && inherentMethodCoversTraitImpl(inh.modKey, inh.vis, traitImplModKey)` 为真；
   - **③ Trait 默认方法体**（`tm.body !== null`）。
3. **直接成员可见性仍严格正交（`R05 §1` / `D524` 不退化）**：
   无 trait `impl` 经由的直接调用 `p.m()` / `P.mk()` / `P.C` 仍只认 `externalView`（`pub` / 同模块 / 同包 `pkg`），同包与跨包直接调用 `.jn` 私有成员一律报 **`E0339`**（`K04`、`N03`、`R06`、`R07`、`R50`、`R51`、`X05` 零退化）。
4. **稳定调用点注解（`core/ast.ts#CallInst`，免疫 `activeNames` 漂移）**：
   在 `CallInst`（已在 `NON_CHILD_KEYS` 的 `inst` 内）新增三个只读可选字段：
   - `readonly implModKey?: string;`（具体调用解析到的权威 `impl` 所在 `pkgModKey`）；
   - `readonly traitDeclKey?: string | null;`（`null` = 固有 `impl`；非空稳定 `declKey` 如 `"path:...::app.main:My"` 或内建 `"Eq"` = 具体 trait `impl` / 泛型 `T: My` / `dyn My` 的目标 trait 身份）；
   - `readonly viaDefault?: boolean;`（是否经 trait 默认体提供）。

#### 14.2.2 全仓“方法由谁提供”消费点与各自输入全量清点表（共 15 处）

| # | 子系统与消费点（文件/函数） | 输入文件集 / 数据源 | 原先为何分叉 | Q3 = A 统一后的输入与判定 |
| :-: | :--- | :--- | :--- | :--- |
| **1** | **检查器声明索引**<br>`verify/decl_check/decl_index.ts`<br>`buildIndex` / `inherentCover` / `inherentProviderFor` / `pickProvider` | 主模块 `core` + `externalDecls`（`externalViewOf`）+ **新增 `samePkgInherentFiles`**（仅同包非空 `pkgId` 依赖的 `canonical.core`；纯 `.jni` 隔离遍 `bpClone` 与跨包一律传 `[]`） | `externalView` 剥除了同包 `.jn` 私有固有方法，导致 `inherentCover` / `inherentProviderFor` 看不到同包 `bx.P.hid`（触发 `R03`/`S01`/`S02`/`S04`） | 从 `samePkgInherentFiles` 单独建只读 `samePkgPrivateInherents`（**绝不进 `memberCands`/`memberAll`/`implConsts`**，保 `K04`/`N03`/`N04` 仍报 `E0339`）；`inherentCover` 与 `inherentProviderFor` 联合扫描可见固有 `impl` 与 `samePkgPrivateInherents`，统一调用 `inherentMethodCoversTraitImpl(h.modKey, hm.vis, traitImplModKey)`；当同包 `impl Trait for τ {}` 被私有固有方法 `hm` 覆盖时，`enumerateImplProviders` 不登记默认体、改为把该覆盖提供者 `{ entity: h, fn: hm, viaDefault: false }` 仅挂到该 trait `impl` 的解析结果上（保 `S02` 与 `R03`/`S04` `E0345,E0511`） |
| **2** | **检查器 Trait 完整性与签名校验**<br>`verify/decl_check/decl_rules.ts`<br>`checkTraitImpl` | `DeclIndex` + `d: ImplDecl`（所在模块 `modKey`） | 调用 `inherentProviderFor(idx, mem.name, d.forType!)` 未传 `d` 所在 `modKey`，且看不到同包私有固有方法 | 传入 `d` 的 `modKey` 调 `inherentProviderFor(idx, mem.name, d.forType!, implModKey)`；同包命中私有固有方法 → `sigCompat` 立即拦下 `R03`/`S01`/`S04`/`S05` 报 `E0511`（合法同签名 `S02` 放行）；跨包未命中 → 走默认体（`X02`/`X04` 通过）或必需方法缺体报 `E0511`（`R04_xpkg`） |
| **3** | **检查器调用点定型与注解写入**<br>`verify/decl_check/operators.ts`（`memberCallSig`）<br>`verify/decl_check/call_sig.ts`（具体/bound/`dyn`/静态/类型集）<br>`verify/decl_check/synth.ts`（关联常量） | `DeclIndex` + `CallExpr` / 算符表达式 | 非泛型具体方法写 `recvDicts: true` + 含 `uname` 的 `implId`，泛型 `T: My` 与 `dyn My` 未写稳定 `traitDeclKey` | 所有具体方法/静态关联函数/用户算符调用统一写入 `implModKey` + `traitDeclKey`（固有为 `null`，trait 为稳定 `declKey`）+ `viaDefault`；泛型 `T: My`（实例/静态/算符）与 `dyn My` 统一写入稳定 `traitDeclKey`（`declKeyOfDecl(trModKey, tr.name)`） |
| **4** | **包级重叠与跨模块覆盖检验**<br>`verify/decl_check.ts`<br>`checkPackageImplOverlap` | 同包全部模块的 `canonical.core`（`sema/check.ts:609` 按 `pkgId` 分组） | 只查 `E0317` 重叠，未查跨模块同包 `traitImpl` 被另一模块固有方法覆盖时的签名不符（致 `S05` `check main.jn` 零诊断、仅 `run` 报 `E0345`） | `buildIndex` 内自动按 `inherentMethodCoversTraitImpl` 判同包覆盖（同包 `R01`/`R02`/`R05` 保持 `E0317`）；**新增跨模块覆盖签名核对**：对同包跨模块（`fa !== fb`）的 `(traitImpl, covering inherentFn)` 若 `!sigCompat` 且 `traitImpl` 不在入口 `core`（防重报）→ 直接报 `E0511`，使 `S05` 在 `check main.jn` 即稳定拒绝 |
| **5** | **唯一提供者枚举核**<br>`sema/user_eq.ts`<br>`enumerateImplProviders` | `entities` + `traits` + `inherentCover` 回调 | 当 `inherentCover` 命中时只 `continue` 跳过默认体，对“同包私有固有方法不在 `entities` 里”无回传通道 | 保留 `inherentCover` 签名；在 `decl_index.ts` 调用侧对命中 `samePkgPrivateInherents` 的 trait `impl` 成员，将其作为非默认覆盖提供者登记（不暴露为裸固有方法），供 `S02` 与 `R03`/`S04` 一致解析；`fv` 保守视图仍省略 `inherentCover` 不受影响 |
| **6** | **借用 CFG 与 `FlowImpl` 溯源**<br>`verify/borrow_cfg/build.ts`（`:1808-1822`）<br>`verify/ownership/origin.ts` | `[...externalDecls, file]` + `bctx.declIdx`（含 `samePkgPrivateInherents`） | `:1814` `covered` 只扫 `implDecls`（来自 `externalDecls`），看不到同包私有固有覆盖（致 `S02` 若返回借用视图时套用默认体流摘要） | `buildBorrowCfg` 的 `covered` 同步检查 `bctx.declIdx.samePkgPrivateInherents` 并调用 `inherentMethodCoversTraitImpl(h.modKey, hm.vis, ie.modKey)`；命中时把 `MethodSig` 绑定到该固有 `implId`（其 `FlowImpl` 已由 `sema/check.ts` 从同包 `dep.canonical.core` 收获入 `externalImpls`），零流摘要错配 |
| **7** | **效果推导与规约纯度**<br>`verify/effect_inferencer.ts`（`:428-440`）<br>`verify/spec_purity.ts` | `pkg.modules` 全部 `canonical.core` | `effect_inferencer.ts:435` 用 `!methodsByType.has("${owner}.${m}")` 判断是否补入默认体效果，跨包私有固有方法会误屏蔽下游 trait 默认体的效果（如 `IO`） | 改为先判断 `impl` 自身是否覆写，再按 `inherentMethodCoversTraitImpl(inhModKey, inhVis, implModKey)` 判断是否有合法固有覆盖；跨包私有固有方法绝不屏蔽下游 trait 默认体效果；`spec_purity.ts` 直接消费 `e.inst.callee` 已对齐 |
| **8** | **CTFE 常量求值与泛型实例化后复查**<br>`verify/decl_check/ctfe.ts`（`:339`）<br>`verify/decl_check/post_inst.ts`（`:600`） | `DeclIndex` + `CallInst` | 均消费 `pickProvider` / `findImplEntityForMethod` | `ctfe.ts` 经 `pickProvider` 自动继承 Q3=A；`post_inst.ts` 查 `implId` 补支持 `(implModKey, traitDeclKey)` 兜底 |
| **9** | **共享单态化器（C99 前置）**<br>`backend/lower/mono.ts`<br>`scanCallExpr`（`:1849-1905`）/ `recordVTable`（`:1491-1527`）/ 算符入队（`:2134-2405`） | `prepareCheckedCoreProgram` 产出的全部 `coreFiles` + 各调用点 `e.inst.call` / `e.inst.opCall` | `:1851` 无条件先查 `ctx.inherentMethods` 并立即返回，直接吞掉跨包 `impl My for P` 与默认体（致 `X01`～`X04`、`D350` 崩溃）；`:1508` `recordVTable` 未按三段式查固有覆盖 | `MonoFnInst` 记录 `implModKey` 与 `traitDeclKey`（`instKey` 纳入 `traitDeclKey`，同包/跨包同名 trait 绝不冲突）；抽提唯一解析器 `resolveMonoMethodProvider(ctx, ownerKey, selfTy, mName, hint, callerModKey)`：按 `hint.traitDeclKey`（`null` → 固有；非空 → 精确 `traitImpl` + `inherentMethodCoversTraitImpl` 三段式；`undefined` → 内建/析构按规则兜底）；`scanCallExpr`、`recordVTable`、用户算符入队 3 处统一调用 |
| **10** | **共享 GC 守卫与根分析**<br>`backend/lower/gc_guards.ts`（`:569`, `:2082`）<br>`backend/lower/gc_roots.ts`（`:1612`） | `coreFiles` + `CallExpr.inst.call` | `gc_guards.ts:569` 仅按含 `uname` 的 `implId` 或单候选查 `self` 模态，跨包同名方法时可能取错 `Reserve`/`Read` | `gc_guards.ts:569` 优先按 `(implModKey, traitDeclKey)`（辅以 `implId`）精确定位目标方法读取 `self` 模态；`:2082` 与 `gc_roots.ts:1612` 均已逐 `impl` 展开默认体，天然覆盖两种派发目标 |
| **11** | **C99 方法与算符发射**<br>`backend/c99/emit_call.ts`（`tryFindMonoMethod`:1419、`emitUserOperatorCall`:236）<br>`backend/c99/emit_expr.ts` / `emit_agg.ts` / `emit_stmt.ts` | `ctx.mono.fns` + `e.inst.call` / `e.inst.opCall` | `emit_call.ts:1453` 多候选无条件偏选 `c.traitKey === null`（固有方法），完全忽略调用点已解析的 `impl`（致 `X01`/`X03` double free、`X02`/`X04` 跑错体） | `tryFindMonoMethod` 与 `tryFindMonoOperator` 接收 `{ implModKey, traitDeclKey }` + `callerModKey`：按与 `mono.ts` 完全相同的三段式筛选精确唯一 `MonoFnInst`（`traitDeclKey === null` → 固有；非空 → `traitImpl` 自身 → `inherentMethodCoversTraitImpl` 固有 → `trait_default`），绝不盲偏 `traitKey === null` |
| **12** | **JS 代码生成器（`jrt` 前端发射）**<br>`backend/js/gen.ts`<br>`emitImplBody` / `emitMethodAndOp` / `emitGenericMethodCall` / `call` / `callArgParamType` / `isTargetMethodMutSelf` | `prepareCheckedCoreProgram` 产出的 `coreFiles` + `e.inst.call` / `e.inst.opCall` | ① `emitImplBody` 登记 `rt.defineMethod` 未带稳定 `modKey`/`traitKey`/`vis`，且空块无默认体时未登记 `traitImpl`；② 非泛型具体调用因 `recvDicts: true` 跳过 `emitGenericMethodCall` 落入无提示 `rt.call`；③ `callBound` / `callBoundStatic` / `dyn` 未传 `traitDeclKey`；④ `callArgParamType:7944` 盲取 `?.[0]`、`isTargetMethodMutSelf:8591` 仅按 `implId` 查 | ① `implMeta` 携带 `{ modKey, traitKey, vis, isBuiltinDefault }`，并对每个 `impl Trait for T` 发射 `rt.defineTraitImpl(owner, traitDeclKey, modKey, pat)`；② 所有 `rt.call`、`rt.callBound`、`rt.callStatic`、`rt.callBoundStatic`、`rt.callForType` 及用户算符统一透传稳定 `DispatchHint` `{ modKey, traitKey }`；③ `emitGenericMethodCall`、`callArgParamType`、`isTargetMethodMutSelf` 全部按 `(implModKey, traitDeclKey)`（辅以 `implId`）精确定位 `FnInfo` |
| **13** | **参考执行运行时 `jrt`**<br>`compiler/runtime/jrt.ts`<br>`selectDef` / `selectMethodForNode` / `call` / `callBound` / `callStatic` / `callBoundStatic` / `callForType` / `dropDispatch` / 算符分派 | `rt.methods` / `rt.operators` / `rt.traitImpls` + 调用点传入的 `DispatchHint` | `selectDef` 只按 `viaDefault` 排先后、完全不看 `traitKey`/`modKey`/`vis`，跨包固有方法永远盖过下游 trait `impl` 与默认体（致 `X01`～`X04`、`D350`） | 直接从 `src/core/ast.ts` 导入 **`inherentMethodCoversTraitImpl`**（零 `E43` 违规！）；新增唯一分派入口 `selectMethodWithHint(node, name, hint)`（与 `selectOpWithHint`）：① `hint.traitKey === null` → 精确匹配固有 `impl`（校验 `modKey`）；② `hint.traitKey` 非空 → 查 `rt.traitImpls` 定位 `traitImplModKey`，按唯一三段式（自身体 → `inherentMethodCoversTraitImpl` 固有 → 默认体）精确选择；③ `dropDispatch` 限定固有 `impl`；④ `eq`/`cmp`/`hash`/`clone` 内建回退传对应内建 `traitKey` |
| **14** | **形式化验证调用图（只核对不改）**<br>`fv/call_graph.ts` | `coreFiles` | 跨模块 `jenny verify` 存在基线既有 `D525`（与 H1 无关） | 本单不动 `fv/`，保持 `D525` 独立排期 |
| **15** | **规范参考卷 `R03 §1.5 IT-4`**<br>`docs/design/specs/reference/03_traits_and_generics.md` | 规范明文 | `IT-4` 未说明跨包私有固有方法是否算提供者 | 按 Q3 = A 授权，在 `IT-4` 提供者次序与合一判定处补一句明文：“同包内固有方法均参与提供者次序与重叠判定；跨包时模块私有（及 `pkg`）固有方法不充当另一包 trait `impl` 的提供者，运行期按编译期解析的 `impl` 精确派发。” |

### 14.3 Q3 = A 完整真值表与探针预期（核对要求 #2/#4）

| 探针编号 | 跨包/同包 | 场景摘要 | Q3 = A 预期行为 | 备注 |
| :--- | :---: | :--- | :--- | :--- |
| `R01`、`R02`、`R05` | 同包 | 下游写 `impl My for P { fn hid/eat ... }` 与 `.jn` 私有固有方法同名 | **`E0317`** | 维持基线与 `cases.jnp` |
| `R03`、`S04` | 同包 | 下游空块 `impl My for P {}` + 默认体 `-> i64`，`.jn` 私有固有 `-> bool` | **`E0345,E0511`**（`check` 拒绝） | 维持基线；满足 `reject-or-ok` |
| `S01` | 同包 | 下游空块 `impl My for P {}` + 默认体 `self`，`.jn` 私有固有 `own self` | **`E0511`**（`check` 拒绝） | 维持基线；满足 `reject-or-ok` |
| `S05` | 同包 | 中间模块 `c2` 写空块 `impl My for bx.P {}`，`main` 调用 `c2.g(p)` | **`E0511`**（`check main.jn` 与 `check c2.jn` 均直接拒绝） | 比基线更早失败关闭；满足 `reject-or-ok` |
| **`S02`** | 同包 | 下游空块 `impl My for P {}` + 默认体 `42`，`.jn` 私有固有同签名返回 `5` | **`check` 0 诊断，双端执行 `bx.P.hid` 得 `5`** | 按 Q3=A 同包私有算提供者、维持基线；常驻回归锁 `== 5`（不改只读 `cases.jnp`） |
| **`R04`** | 同包 | 下游空块 `impl My for P {}` + 必需方法 `-> bool`，`.jn` 私有固有同签名 `-> bool` | **`check` 0 诊断、双端通过（`ok`）**（与基线及 `S02` 同一公式） | ⚠️ **`cases.jnp` 现写 `E0511`（Q3 拍板前所写）**，请核对线确认随 Q3=A 回到基线 `ok`；同时补**跨包版 `R04_xpkg`** 锁 **`E0511`** |
| `K04`、`N03`、`R06`、`R07`、`R50`、`R51` | 同包 | 直接调用 `.jn` 私有固有方法/关联函数（无 trait 盖章） | **`E0339`** | `D524` 零退化 |
| `R09` | 同包 | 下游调用 `.jn` trait `impl` 中 trait 未声明的额外方法 | **`E0339`** | 进常驻回归，锁死撤回变异 **`Z1`** |
| `R52` | 同包 | 成员导入 `.jn` 私有函数 `import pk.bx.{hid}` | **`E0504`**（不叠报 `E0347`） | 进常驻回归，锁死撤回变异 **`Z3`** |
| **`X01`** | **跨包** | `dep.bx` 私有 `hid() -> bool`；`app.main` 写出 `impl My for P { fn hid() -> i64 { 42 } }` | **`check` 0 诊断，`jrt` + `C99` 双端通过**（`g(p)==42`, `p.hid()==42`, `p.f()==1`） | 同步根治 `D350` 同源派发 |
| **`X02`** | **跨包** | `dep.bx` 私有 `hid() -> bool`；`app.main` 空块 `impl My for P {}` + 默认体 `42` | **`check` 0 诊断，`jrt` + `C99` 双端通过**（`g(p)==42`, `p.hid()==42`） | 跨包私有不算提供者，走默认体 |
| **`X03`** | **跨包** | `dep.bx` 私有 `hid(own self)`；`app.main` 写出 `impl My for P { fn hid(self) -> 42 }` | **`check` 0 诊断，`jrt` + `C99` 双端通过**（`g(p)==84`, `p.hid()==42`, `p.v.len()==1`） | 零 double free |
| **`X04`** | **跨包** | `dep.bx` 私有 `hid(own self)`；`app.main` 空块 `impl My for P {}` + 默认体 `self -> 42` | **`check` 0 诊断，`jrt` + `C99` 双端通过**（`g(p)==84`, `p.v.len()==1`） | 零 double free |
| **`X05`** | **跨包** | `dep.bx` 私有 `hid()`；`app.main` 直接调用 `P { v: 1 }.hid()` | **`E0339`** | 跨包直接调用仍拒绝 |
| `R04_xpkg`（新增） | **跨包** | `dep.bx` 私有 `hid() -> bool`；`app.main` 空块 `impl My for P {}` + 必需 `fn hid(self) -> bool` | **`E0511`** | 锁死跨包私有方法不得盖章必需方法 |
| `D350`（`h02`/`h02b`） | **跨包** | 两包各对 `i64` 实现不同本地 trait 的同名方法 `tag`（含各自契约） | **`check` 0 诊断，`jrt` + `C99` 双端通过** | 各自派发到各自 `impl` 并套各自契约 |
| 跨包 `dyn` / 算符 / 同名私有 trait（新增） | **跨包** | ① `val d: dyn My = p; d.hid()` 撞 `dep` 私有 `P.hid`；② 两包各定义同名 `trait My` 均对 `P` 实现 `hid`；③ 跨包自定义 `@operator("+")` 撞 `dep` 私有 `@operator("+")` | **`check` 0 诊断，`jrt` + `C99` 双端通过** | 验证 `dyn`、`activeNames` 漂移免疫与算符派发 |

### 14.4 改什么 / 不改什么

| 文件 | 改 / 不改 | 改动摘要 |
| :--- | :---: | :--- |
| `compiler/src/core/ast.ts` | **改** | ① 导出全仓唯一判定 `inherentMethodCoversTraitImpl(inherentModKey, inherentVis, traitImplModKey)`；② `CallInst` 增可选只读字段 `implModKey?: string`、`traitDeclKey?: string | null`、`viaDefault?: boolean` |
| `compiler/src/verify/decl_check/decl_index.ts` | **改** | `buildIndex` 增可选参数 `samePkgInherentFiles: readonly ModuleFile[] = []`，独立建 `samePkgPrivateInherents`（不入 `memberCands`/`memberAll`/`implConsts`）；`inherentCover` 与 `inherentProviderFor` 统一调 `inherentMethodCoversTraitImpl` 并在命中同包私有覆盖时将该提供者仅挂到该 trait `impl` 解析结果 |
| `compiler/src/verify/decl_check/decl_rules.ts` | **改** | `checkTraitImpl` 向 `inherentProviderFor` 传入当前 `impl` 的 `modKey`；导出可复用的单方法覆盖签名校验辅助供 `checkPackageImplOverlap` 共用 |
| `compiler/src/verify/decl_check.ts` | **改** | `checkDeclRulesWithIndex` 透传 `samePkgInherentFiles`；`checkPackageImplOverlap` 增跨模块同包固有覆盖签名不一致（`!sigCompat` → `E0511`）检查（捕获 `S05`，对已在入口 `core` 的 `traitImpl` 去重） |
| `compiler/src/verify/decl_check/operators.ts`、`call_sig.ts`、`synth.ts` | **改** | 全部 `writeCallInst` 站点（具体实例/静态/算符、泛型 `T: Trait` 实例/静态/算符、`dyn Trait`、关联常量）统一写入稳定 `implModKey`、`traitDeclKey`、`viaDefault` |
| `compiler/src/sema/check.ts` | **改** | 对主遍与同包依赖收获计算 `samePkgInherentFiles`（严格限定 `dep.pkgId !== "" && dep.pkgId === curPkgId`；`bpClone` 纯 `.jni` 隔离遍一律传 `[]`）；向 `checkPackageImplOverlap` 传入入口文件引用供 `S05` 去重 |
| `compiler/src/verify/borrow_cfg/build.ts` | **改** | `:1814` 织入 trait 默认体时的 `covered` 同步检查 `bctx.declIdx.samePkgPrivateInherents` 并调用 `inherentMethodCoversTraitImpl`，保证 `S02` 借用流与真实提供者一致 |
| `compiler/src/verify/effect_inferencer.ts` | **改** | `:428-440` 默认体效果补齐按 `inherentMethodCoversTraitImpl` 判断是否被固有覆盖，防止跨包私有固有方法屏蔽下游 trait 默认体效果 |
| `compiler/src/backend/lower/mono.ts` | **改** | `MonoFnInst` 增 `implModKey` / `traitDeclKey` 并纳入 `instKey`；统一 `resolveMonoMethodProvider`（按 `CallInst` 稳定键 + `inherentMethodCoversTraitImpl` 三段式），消除 `scanCallExpr`（`:1851`）、`recordVTable`（`:1508`）与用户算符入队的无条件固有优先 |
| `compiler/src/backend/lower/gc_guards.ts` | **改** | `:569` 方法 `self` 模态查询优先按 `(implModKey, traitDeclKey)` 匹配，避免跨包同名方法取错守卫类型 |
| `compiler/src/backend/c99/emit_call.ts`、`emit_expr.ts`、`emit_agg.ts`、`emit_stmt.ts` | **改** | `tryFindMonoMethod` 与 `tryFindMonoOperator` 接收 `{ implModKey, traitDeclKey }` + `callerModKey`，按三段式匹配精确 `MonoFnInst`，删除 `:1453` 无条件偏选 `traitKey === null` |
| `compiler/src/backend/js/gen.ts` | **改** | `implMeta` 携带 `modKey`/`traitKey`/`vis`/`isBuiltinDefault` 并对 trait `impl` 发射 `rt.defineTraitImpl`；全部调用点（`rt.call`/`callBound`/`callStatic`/`callBoundStatic`/`callForType`/算符）传递稳定 `DispatchHint`；`emitGenericMethodCall`/`callArgParamType`/`isTargetMethodMutSelf` 全部按 `(implModKey, traitDeclKey)` 精确匹配 |
| `compiler/runtime/jrt.ts` | **改** | 从 `src/core/ast.ts` 导入 `inherentMethodCoversTraitImpl`；实现 `defineTraitImpl` 与统一三段式 `selectMethodWithHint` / `selectOpWithHint`，覆盖 `call`/`callBound`/`callStatic`/`callBoundStatic`/`callForType`/`dropDispatch` 及算符分派 |
| `docs/design/specs/reference/03_traits_and_generics.md` | **改** | 按 Q3 = A 授权，在 §1.5 `IT-4` 补一句跨包私有固有方法不充当提供者与按已解析 `impl` 派发的明文 |
| `compiler/tests/sema/canonical_module_tests.ts` | **改** | 新增测试组锁住 `R03`/`S01`/`S02`(值=`5`)/`S04`/`S05`、`X01`～`X05`、`R04_xpkg`、`R09`(锁 `Z1`)、`R52`(锁 `Z3`)、`D350`(`h02`/`h02b`)、跨包 `dyn` / 同名私有 trait / 用户算符 |
| `docs/ledger/compiler.md` | **改（仅编码期）** | 编码完成并锁入 `h02`/`h02b`/`X01` 后，给 `D350` 追加“已修，待独立验收”轨迹（是否关闭由验收线定）；`D513`/`D515`/`D524` 追加返工 3 验证轨迹 |
| `compiler/tools/lower_import_guard.ts`、`compiler/src/fv/**`、`docs/tests/**`、`D521`～`D523`/`D525`/`D408` | **不改** | `core/ast.ts` 已在全层及 `JRT_ALLOWED_SRC_FILES` 内，无需改 `E43`；只读探针 `cases.jnp` 与 `run_xpkg.mjs` 绝不改动 |

### 14.5 失败关闭防线清单（按 AST 消费点与管线阶段清点）

| 编号 | AST 消费点 / 管线阶段 | 失败关闭防线要求 | 违例行为 / 断言 |
| :--- | :--- | :--- | :--- |
| **FC-R3-1** | 全仓提供者覆盖判定（`core/ast.ts#inherentMethodCoversTraitImpl`） | 检查器、包级重叠、`borrow_cfg`、`effect_inferencer`、`mono`、C99、`jrt` 全部导入同一纯函数，禁止任何文件内联第二份判定逻辑或引入模块级可变状态 | `E37` 0 新增、`E43` 0 违规 |
| **FC-R3-2** | `samePkgInherentFiles` 隔离边界（`sema/check.ts` + `decl_index.ts`） | 仅同包（`dep.pkgId !== "" && dep.pkgId === curPkgId`）依赖的 `canonical.core` 固有 `impl` 进入只读 `samePkgPrivateInherents`，绝不入 `memberCands`/`memberAll`/`implConsts`；`bpClone` 纯 `.jni` 自检与跨包调用一律传空 `[]` | `K04`/`N03`/`N04`/`R06`～`R09`/`R50`/`R51`/`X05` 全报 `E0339`；`J01`～`N02` 零退化 |
| **FC-R3-3** | 同包跨模块覆盖签名核对（`decl_check.ts#checkPackageImplOverlap`） | 同包跨模块 `(traitImpl in mod A, inherentImpl in mod B)` 发生固有覆盖时，必须校验 `sigCompat`；不符立即在 `check` 阶段报 `E0511`（不推迟到 `run` 期） | `S05` 在 `check main.jn` 即报 `E0511` |
| **FC-R3-4** | `CallInst` 稳定身份注解（`operators.ts` + `call_sig.ts` + `synth.ts`） | 覆盖全部 6 类调用/算符 AST 消费点（具体实例 `CallExpr`、泛型 bound `CallExpr`、`dyn` `CallExpr`、静态关联 `CallExpr`、类型集 `CallExpr`、以及 `UnaryExpr`/`BinaryExpr`/`IndexExpr`/`AssignStmt` 的 `opCall`），统一写入不依赖 `activeNames` 的 `implModKey` + `traitDeclKey` | 两包定义同名私有 `trait My` 时不因 `uname` 漂移失配 |
| **FC-R3-5** | `jrt` 按已解析 `impl` 派发（`js/gen.ts` + `runtime/jrt.ts`） | 所有 `call`/`callBound`/`callStatic`/`callBoundStatic`/`callForType`/算符均按 `DispatchHint` + `selectMethodWithHint`（导入 `inherentMethodCoversTraitImpl`）三段式派发；空块无默认体 trait `impl` 经 `defineTraitImpl` 登记 `modKey`；`callArgParamType` 与 `isTargetMethodMutSelf` 均按 `(implModKey, traitDeclKey)` 定位 | `X01`～`X04`、`D350`(`h02`/`h02b`) `jrt` 全通过；`S02` 得 `5`；缺失匹配抛 `TypeConfusion` 失败关闭 |
| **FC-R3-6** | C99 按已解析 `impl` 单态化与发射（`mono.ts` + `c99/emit_call.ts` + `gc_guards.ts`） | `MonoFnInst.key` 区分 `(ownerTypeKey, traitDeclKey, implModKey, fn.name)`；`scanCallExpr`、`recordVTable`、算符入队、`tryFindMonoMethod`、`tryFindMonoOperator`、`gc_guards` 全部按 `CallInst` 稳定键 + `inherentMethodCoversTraitImpl` 三段式解析，彻底删除无条件固有优先 | `X01`～`X04`、`D350`(`h02`/`h02b`) C99 全通过零 double free；`S02` 得 `5`；歧义抛 `MONO_METHOD_AMBIGUOUS` 失败关闭 |
| **FC-R3-7** | 借用流与效果推导同步（`borrow_cfg/build.ts` + `effect_inferencer.ts`） | 同包私有固有覆盖接入 `borrow_cfg` 的 `MethodSig`（复用已收获 `FlowImpl`）；跨包私有固有方法绝不屏蔽下游 trait 默认体的效果推导 | 借用流 UAF 反例与跨包默认体 `IO` 效果推导零漏报 |
| **FC-R3-8** | 规范与门禁同步（`R03 §1.5 IT-4`） | 仅在 `R03 §1.5 IT-4` 增补用户 Q3 = A 拍板的跨包提供者与派发明文，不动其余规范条款与生成物真值源 | `docs_audit` 0 失效链接、`regress --catalog` 一致 |

### 14.6 `impact-predict`、回归锁与撤回变异规划

- **`impact-predict`**：沿用本日志 §7 现有清单，本轮不新增条目（不改动 §7 `impact-predict` 代码块）。检索 `compiler/tests/spec_corpus/E0317/` 与 `E0511/` 均无跨包 `[dependencies]` 用例，同包维持基线行为，预期较 `develop` 预测外变化 = 0。
- **常驻回归新增组（`canonical_module_tests.ts`）**：
  1. 同包 H1 全组：`R01`/`R02`/`R05`（`E0317`）、`R03`/`S04`（`E0345,E0511`）、`S01`（`E0511`）、`S05`（`check main.jn` 报 `E0511`）、`S02`（双端实跑返回 **`5`**，含直接 `p.hid()` 与泛型 `g(p)`）；
  2. 跨包 H1 全组 + `D350`：`X01`～`X04`（`check` 0 诊断 + `jrt`/`C99` 双端通过，含 `X03`/`X04` `Vec` 所有权防 double free）、`X05`（`E0339`）、`R04_xpkg`（跨包空块必需方法报 `E0511`）、`D350`（`h02`/`h02b` 双端通过且各自契约独立生效）、跨包 `dyn My`、两包同名私有 `trait My` 防 `uname` 漂移、跨包自定义 `@operator("+")`；
  3. 补齐 `Z1`/`Z3` 回归锁：`R09`（下游调用 `.jn` trait `impl` 额外私有方法报 `E0339`，锁死 `Z1`）与 `R52`（成员导入 `.jn` 私有函数仅报 `E0504` 不叠报 `E0347`，锁死 `Z3`）。
- **重放清单（编码期必跑）**：本单 **200 格**（`run_probes.mjs`）+ **跨包 5 格**（`run_xpkg.mjs`）+ **D494（258）/ D495（141）/ D496（129）**。
- **导出副本撤回变异必杀清单（7 刀）**：
  - `Z1`（`externalView` 放出 trait `impl` 非 trait 方法 → `R09` 变红）；
  - `Z3`（`hasPrivateMember` 恒假 → `R52` 叠报 `E0347` 变红）；
  - `M-Q3-SamePkg`（`inherentMethodCoversTraitImpl` 对同包私有返回 `false` → `R03`/`S01`/`S02`/`S04`/`S05` 变红）；
  - `M-Q3-CrossPkg`（`inherentMethodCoversTraitImpl` 对跨包私有返回 `true` → `X02`/`X04` 变红）；
  - `M-Q3-JrtDispatch`（`jrt.ts` 忽略 `DispatchHint` → `X01`～`X04`/`D350` 在 `jrt` 变红）；
  - `M-Q3-C99Dispatch`（`mono.ts`/`c99/emit_call.ts` 恢复固有优先忽略 `traitDeclKey` → `X01`～`X04`/`D350` 在 `C99` 变红）；
  - `M-Q3-OverlapCheck`（移除 `checkPackageImplOverlap` 跨模块覆盖签名核对 → `S05` 在 `check main.jn` 变红）。

### 14.7 返工 3 确认项（SOP §4.2 两节口径）

## 待用户裁定项

无。

（用户决策 Q3 已拍板选 A“同包算提供者，跨包不算，后端按已解析的 `impl` 派发”，并授权在 `R03` 补一句说明跨包口径，无残余规范空白或矛盾。）

## 请验收线确认项

1. **同包 `R04` 与 `S02` 在 Q3 = A 下的探针期望（绝不修改只读 `cases.jnp`）**：
   - 依据：用户决策 Q3 = A 明确“同包按 `IT-4` 字面，私有固有方法算提供者，签名不符或重叠就报错，维持基线结论；跨包不算提供者”；`acceptance_rework2.md` §3 亦明确 `S02` 取值随裁定决定（A 取 `5`，C 取 `42`）。
   - 在单一提供者规则下，同包 `R04`（空块盖章必需方法，同包私有 `bx.P.hid` 签名完全匹配）与 `S02` 共享同一 `inherentMethodCoversTraitImpl === true` 条件：`S02` 双端返回 **`5`**，同包 `R04` 亦与 `develop` 基线一致返回 **`ok`（0 诊断 + 双端通过）**，而**跨包版 `R04_xpkg`** 报 **`E0511`**（且直接调用私有方法 `K04`/`N03`/`X05` 仍全部报 `E0339`）。
   - 因 `cases.jnp` 中 `R04` 在 Q3 拍板前冻结为 `want=E0511`、`S02` 源码写 `assert(g(...) == 42)`（标 `known:待裁定`），编码期绝不改动只读 `cases.jnp`，拟按“200 格中 `199/200` 匹配 + `R04` 随 Q3=A 回到基线 `ok`，常驻回归锁 `S02 == 5` 与 `R04_xpkg == E0511`”核对，验收期由验收线同步 `cases.jnp`。请核对线确认。
2. **顺手根治基线既有台账 `D350`（`h02`/`h02b`/`X01`）**：
   - 依据：Q3 决策单选项 A 明确“D350 的同类派发错误也能一并处理”。后端按已解析 `impl` 派发落地后天然根治 `D350`；拟在编码期将 `h02`/`h02b` 与 `X01`～`X05` 一并锁入 `canonical_module_tests.ts`，并给 `D350` 追加“已修，待独立验收”轨迹（是否关闭及严重等级调整由验收线/用户复核决定）。请核对线确认。
3. **`R03 §1.5 IT-4` 增补一句跨包口径明文**：
   - 依据：Q3 决策单选项 A 明确“并补一句规范说明跨包口径”。拟仅在 `docs/design/specs/reference/03_traits_and_generics.md` §1.5 `IT-4` 提供者次序处补一句跨包私有/`pkg` 固有方法不充当另一包 trait `impl` 提供者、运行期按已解析 `impl` 派发的明文，不动其余规范卷。请核对线确认。
4. **单一原语落点 `core/ast.ts`（免改 `E43` 白名单）**：
   - `src/core/ast.ts` 已在 `JRT_ALLOWED_SRC_FILES` 与全编译器无环底包中，将 `inherentMethodCoversTraitImpl` 放在 `core/ast.ts` 可由检查器、重叠检查、`borrow_cfg`、`effect_inferencer`、`mono`、C99、`js/gen` 与 `runtime/jrt.ts` 全链路直接导入，零 `lower_import_guard.ts` 改动、零模块级可变状态。请核对线确认。

---

## 15. 返工 3 实施与实测记录（Q3 = A 落地与核对补充 #1～#12 全量收口）

### 15.1 代码改动与提交清单（全部根治，零临时补丁）

| 提交短哈希 | 性质 | 改动摘要 |
| :--- | :---: | :--- |
| `aee360f8b` | 根本解决 | 落地 §14 结构方案与核对补充 #1～#12：`core/ast.ts`（`inherentMethodCoversTraitImpl` 保持 `pub`/`pkg` 放行、仅模块私有按同非空 `pkgId` 判定；`traitDeclKeyOfImpl`；`CallInst.{implModKey, traitDeclKey, viaDefault}`）、`sema/type_subst.ts`（`inherentImplCoversTraitImpl` 实现 IT-4(e) 单向目标模式涵盖判定）、`docs/design/specs/reference/03_traits_and_generics.md`（R03 §1.5 `IT-4` 仅增补模块私有固有方法跨包不充当提供者与按已解析 `impl` 派发明文）、`verify/decl_check/{impl_pat,decl_index,context,decl_rules,call_sig,synth,operators}.ts` + `verify/decl_check.ts`（`samePkgPrivateInherents` 仅挂目标 `traitImpl` 不扩可见面；`checkPackageImplOverlap` 跨模块覆盖签名校验捕获 `S05`；全部 7 类调用点含默认体内抽象 `Self` 写入稳定 `implModKey`/`traitDeclKey`/`viaDefault`）、`sema/check.ts`（主遍、`bpClone` 排除本模块 `.jn` 的同包固有、依赖补齐遍统一透传 `samePkgInherentFiles`）、`verify/borrow_cfg/build.ts`（同步接入同包私有固有覆盖）、`verify/effect_inferencer.ts`（默认体织入改用 `inherentImplCoversTraitImpl` 且 `selectImplNodes` 按已解析 `CallInst`/`callerModKey` 筛选）、`backend/lower/{index,gc_guards,mono}.ts`（`LowerMethodInfo` 补 `implId`/`implModKey`/`traitDeclKey`、`gc_guards` 按稳定键匹配、`mono` 统一 `resolveMonoMethodProvider` + `coveredTraitMethods`）、`backend/c99/{emit_call,emit_decl}.ts`（删除无条件偏选 `traitKey === null`，`findManualTraitMethod` 按 `traitKey === traitName` + `mono.coveredTraitMethods` 覆盖全部 8 项内建 trait）、`backend/js/gen.ts` + `runtime/jrt.ts`（`defineTraitImpl` + 稳定 `DispatchHint` + 共享 `inherentMethodCoversTraitImpl` 三段式派发）；`canonical_module_tests.ts` 扩至 **28 / 28** 双端用例 |
| `762d379be` | 根本解决 | `verify/decl_check/operators.ts`（bound 算符 `traitDeclKey` 补查 `dc.in.idx.traitDeclKeys` 写入稳定声明键）+ `backend/lower/mono.ts`（`enqueueFn` 仅在多模块同名 trait 冲突时才扩充 `declId` 尾标），修复 `E49` `T10`/`T12` 泛型算符与 `d487` / `domains_modules` / `p1a_lower` |
| `6231abc56` | 根本解决 | `backend/js/gen.ts`（切换 `declsSeenBy` 至 `externalViewOf` 后向原地 `checkDeclRules` 透传 `constFnImplFiles` 与同包固有文件），恢复 `E50` G8 `const_fn_cross_module_pkg` 双端通过 |
| `f0d9f4cb1` | 根本解决 | `backend/js/gen.ts`（单文件 `<main>` 无 `traitDeclKey` 时省略冗余 `{modKey:"<main>"}` `DispatchHint`）+ `tests/exec/exec_tests.ts`（U5 生成代码正则允许可选尾随 `DispatchHint`），恢复 `E20` 201/201 全绿 |

> **核对补充 #1～#12 逐项落实核对**：
> - **#1（`R04` / `S02`）**：`S02` 双端实测返 **`5`**，同包 `R04` 返 `ok`（与 `develop` 一致），跨包 `R04_xpkg` 报 `E0511`；只读 `cases.jnp` 零改动。
> - **#2（`D350`）**：`h02`、`h02b`、`X01`～`X05` 全部锁入 `canonical_module_tests.ts` #24～#25 双端通过；`docs/ledger/compiler.md` 为 `D350` 追加“已修，待独立验收”轨迹并保持原有 `🟡 Minor` 严重等级留待验收线与用户定。
> - **#3（`R03` 增补与跨包 `pkg`）**：`R03 §1.5 IT-4` 增补句严格仅写“模块私有固有方法”（不含 `pkg`）；`inherentMethodCoversTraitImpl` 保持 `pub`/`pkg` 返回 `true`；已用 `node tools/ledger_seq.ts alloc G 1` 领号 **`G-66`** 写入 `docs/ledger/spec_gap_ledger.md` 待用户裁定；`canonical_module_tests.ts` #26 锁住跨包 `pkg` 3 条回归（同签名空块得 `5`、必需方法空块通过、签名不符报 `E0511`）。
> - **#4（`core/ast.ts` 落点）**：`lower_import_guard` 159 文件 / 0 违规（47/47），未改 `E43` 白名单。
> - **#5（IT-4(e) 单向涵盖）**：`sema/type_subst.ts#inherentImplCoversTraitImpl` 以刚性形参 `\0rigid:<T>` 实现固有目标单向涵盖 trait `impl` 目标，并在检查器、`borrow_cfg`、`effect_inferencer`、`mono`、C99、`js/gen`、`jrt` 统一生效；`canonical_module_tests.ts` #26 锁住 `it4e_bool` 与 `it4e_own` 两格零诊断且双端走默认体、零 double free。
> - **#6（同包覆盖不扩大可见范围）**：`decl_index.ts` 将同包私有覆盖挂在 `{ entity: e, fn: privHit.fn, viaDefault: false, coveredByInherent: privHit }`（按 trait `impl` 目标 `e` 匹配），`canonical_module_tests.ts` #22 `gen_cov` 锁住 `W<u8>.hid()` 报 `E0339`、`W<i64>` 经泛型得私有方法返回值。
> - **#7（`bpClone` 与 `c2.jni` `R04`）**：在 `develop` 导出副本上实测 `c2.jni` `R04` 为 0 诊断；`sema/check.ts` 向 `bpClone` 传入 `samePkgInherentFilesFor(entry)`（仅含同包其他模块 `.jn`，排除本模块自身 `.jn`），实测 `c2.jni` `R04` 0 诊断且 `J41`/`J42` 零退化（锁入 `canonical_module_tests.ts` #22）。
> - **#8（补齐 4 处消费点审计）**：
>   1. `backend/lower/index.ts`（`collectLowerMethods`）：已改——为普通方法与默认体补填 `implId`/`implModKey`/`traitDeclKey`，供 `gc_guards.ts` 按 `(traitDeclKey, implModKey)` + `implId` 精确定位；
>   2. `backend/c99/emit_decl.ts`（`findManualTraitMethod`，`:909`）：已改——统一改为先匹配 `fn.traitKey === traitName`，再查 `ctx.mono.coveredTraitMethods.get("${traitName}|${selfKey}|${methodName}")`（仅收录经 `inherentImplCoversTraitImpl` 认证的合法覆盖），彻底消除盲吃无关私有固有方法；全部 8 项内建 trait（`Hash`:940、`Eq`:1216、`Ord`:1445、`Clone`:1589、`Default`:1785、`Display`:2154/:2670、`Debug`:2248、`FmtWrite`:2711/:2712）全部共享此唯一入口，零盲回退；
>   3. `verify/gc/gc_cycle_graph.ts:424` 与 `frontend/blueprint_signature.ts:657`：不改——前者仅遍历结构体/枚举字段与 `impl` 目标的可达引用图、不查方法提供者；后者仅在 `bp + otherModules` 上构造别名/名义头索引计算 `canonicalImplTargetKey`、不查 `memberCands`；
>   4. `sema/check.ts` 依赖补齐遍：已改——传入 `samePkgInherentFilesFor(dep)`，使同包依赖模块定型与主遍保持同一提供者视图。
> - **#9（效果推导全量按已解析提供者筛选）**：`verify/effect_inferencer.ts` 除默认体补齐改用 `inherentImplCoversTraitImpl` 外，调用点 `selectImplNodes` 同步按 `e.inst.call.{implModKey, traitDeclKey}` 与 `callerModKey` 筛选，不再盲取首个候选或把跨包无关私有方法效果算到下游；`canonical_module_tests.ts` #27 锁住“跨包私有方法返回类型不同 + 对返回值链式调用 `IO` 方法”稳定报 `E0204` 与自动派生 `Hash` 不误调跨包私有 `fn hash`。
> - **#10（两类派发探针 + `FC-R3-4` 补全）**：① trait 默认体内部经抽象 `Self` 调 `self.hid()`（`FC-R3-4` 增补第 7 类调用点：默认体内抽象 `Self` 接收者按当前 `traitDeclKey` 注解派发）；② 泛型静态调用 `T.mk()` 撞依赖包同名私有关联函数；两类均已锁入 `canonical_module_tests.ts` #24 双端通过。
> - **#11（11 刀导出副本撤回变异）**：原 7 刀 + 核对补充新增 4 刀（`M-IT4e-Cover`、`M-SamePkg-Scope`、`M-Xpkg-Pkg`、`M-Borrow-S02`）全部击杀（见 §15.2）。
> - **#12（修正 §14.6 文字）**：已将 §14.6 更正为“沿用本日志 §7 现有清单，本轮不新增条目”，未改写 §7 `impact-predict` 代码块。

### 15.2 提交态实测结果（基于代码最终提交 `f0d9f4cb1`）

1. **主控自检门禁（`node tools/orchestrator.ts verify` on `f0d9f4cb1`，耗时 985.1s，已由主控入账）**：
   - **结果**：✅ **通过**
   - `preflight`：通过（跳过第 2 项三件套闭环留待 PREFLIGHT 核对）
   - 第 6 项 `impact_scan`：✅ **预测外变化 0**
   - 第 8 项 `patch_census`：✅ `S=108 F=45 T=7 R=213 W=173 K=40(+1) G=13`
   - 第 9 项形式化门禁：SKIP（未触及 `formal/`）
   - `regress`：**52 / 52 全部通过**（含 E9 `canonical_module_tests` **28 / 28**、E19 `tsc 0 错误`、E20 `exec_tests` **201 / 201**、E37 模块状态 9/9 一致、E43 `lower_import_guard` 159 文件 0 违规 47/47、E49 C99 ABI 28/28、E50 双后端黄金差分 `91 + 4, failed=0`、E52 Z3 健全性 75/75）
   - `regress --catalog`：✅ **一致**
   - 注：返工 3 未触及 `E16X_FULL_TRIGGERS` 且 `E37` 零新增模块状态，按实施 SOP §5 无需另跑 `--full` / `--cross-check`。
2. **本单全量验收探针重放（合计 733 格，未改动任何只读 `cases.jnp` / `run_xpkg.mjs`）**：
   - **跨包 5 格（`run_xpkg.mjs compiler`）**：**5 / 5 全部通过**（`X01_expl` 0/0/0、`X02_empty` 0/0/0、`X03_own_expl` 0/0/0、`X04_own_empty` 0/0/0、`X05_call` `E0339`）；
   - **本单 200 格（`run_probes.mjs compiler`）**：**199 / 200 精确匹配，唯一差异为核对答复 #1 批准的预期差异 `R04`**（实测 `ok` vs 冻标 `E0511`）；`S02` 按已登记公开双端实测值均为 **`5`**；`R01`/`R02`/`R05`=`E0317`，`R03`/`S04`=`E0345,E0511`，`S01`/`S05`=`E0511`，`R09`=`E0339`，`R52`=`E0504`；除 `R04` 外 **0 不符**；
   - **D494（`2026-12-17_d494_alias_head_args_acceptance_probes`）**：**258 / 258，不符 0**；
   - **D495（`2026-12-17_d495_fn_type_impl_overlap_acceptance_probes`）**：**141 / 141，不符 0**；
   - **D496（`2026-12-17_d496_trait_const_param_rebind_acceptance_probes`）**：**129 / 129，不符 0**。
3. **导出副本撤回变异实测（基于 `git archive f0d9f4cb1`，11 / 11 全部击杀）**：

| 编号 | 变异目标与动作 | 结果 | 捕获用例（`canonical_module_tests.ts`） |
| :--- | :--- | :---: | :--- |
| `Z1` | `sema/check.ts` 下游绕过 `externalViewOf` | **KILLED** | #28（`R09`） |
| `Z3` | `resolve/module_paths.ts:331` 去掉 `hasPrivateMember` 判真 | **KILLED** | #28（`R52` 叠报 `E0347`） |
| `M-Q3-SamePkg` | `core/ast.ts:287` 同包私有分支改为恒返 `false` | **KILLED** | #22（`R03`/`R04`/`S01`/`S04`/`S05`）/ #23（`S02`） |
| `M-Q3-CrossPkg` | `core/ast.ts#inherentMethodCoversTraitImpl` 恒返 `true` | **KILLED** | #24（`X01`/`X02` `jrt` `illtyped`） |
| `M-Q3-JrtDispatch` | `runtime/jrt.ts#selectDef` 忽略 `hint.traitKey` | **KILLED** | #24（`X01`/`X02` `jrt` `illtyped`） |
| `M-Q3-C99Dispatch` | `backend/c99/emit_call.ts` 多候选恢复偏选 `traitKey === null` | **KILLED** | #24（`X01`/`X02` C99 错值 `3` vs `85`） |
| `M-Q3-OverlapCheck` | `verify/decl_check.ts:117` 跳过跨模块覆盖签名核对循环 | **KILLED** | #22（`S05`） |
| `M-IT4e-Cover` | `sema/type_subst.ts:1006` 涵盖判定放开反向匹配（具体 `W<i64>` 误盖泛型 `W<T>`） | **KILLED** | #26（`it4e_bool`/`it4e_own`） |
| `M-SamePkg-Scope` | `verify/decl_check/decl_index.ts:744` 同包覆盖登记到 `privHit.entity` | **KILLED** | #22（`gen_cov` `W<u8>.hid()` 漏报 `E0339`） |
| `M-Xpkg-Pkg` | `core/ast.ts#inherentMethodCoversTraitImpl` 拒绝跨包 `pkg` 固有方法 | **KILLED** | #26（`pkg_same_sig` `jrt` 返回 `42` vs `5`） |
| `M-Borrow-S02` | `verify/borrow_cfg/build.ts` 跳过 `samePkgPrivateInherents` 覆盖检查 | **KILLED** | #23（`s02_borrow` 漏报 `E0202`） |

### 15.3 没做 / 交接与台账同步

- **未做 / 留后续单**：R2b/R2c 清理（`LoadedModule.bpFile`/`implFile` 过渡期只读字段与兼容分支）、规范缺口 **`G-66`**（跨包 `pkg` 固有方法是否算提供者，待用户裁定）、既有编译器台账 `D521`/`D522`/`D523`/`D525`。
- **台账更新**：
  - `docs/ledger/compiler.md`：`D350` 总览更新为“待验收”、详情追加“已修，待独立验收”轨迹（严重等级保持 `🟡 Minor` 留验收线与用户定）；`D513`/`D515`/`D524` 追加返工 3 重验通过轨迹（均保持“待独立验收”）。
  - `docs/ledger/spec_gap_ledger.md`：经 `node tools/ledger_seq.ts alloc G 1 --task T-20261218-front-r2a-canonical-module-q5-q8` 领号新登记 **`G-66`**（状态 `待裁定`）。

---

## 16. 返工 4 实施与实测记录（Q4 = A：H2 根治、D350 跨包私有 `==` 残留清理与全量包组合覆盖矩阵）

### 16.1 代码改动与提交清单（全部根治，零临时补丁）

| 提交短哈希 | 性质 | 改动摘要 |
| :--- | :---: | :--- |
| `41bfac0a3` | 根本解决 | 按用户决策 **Q4 = A** 落地返工 4 全量修复与 4 组常驻双端回归（`canonical_module_tests.ts` 扩至 **32 / 32**）：① **H2 根治**：`sema/check.ts#samePkgInherentFilesFor` 与 `backend/js/gen.ts` 就地定型同步改为传入所有非 `curMod` 的有包模块核心文件（仍严格排除 `curMod` 自身保不变量 B / `J41`/`J42`，是否同包由唯一判定 `inherentMethodCoversTraitImpl(h.modKey, hm.vis, traitImplModKey)` 裁定），使下游包检查器完整看到依赖包内跨模块私有固有覆盖，`T01`/`T04`/`T39`/`T40` 全部恢复拒绝；② **D350 跨包私有 `@operator("==")` 残留根治**：`backend/lower/mono.ts` 向 `recordDerivedTrait` 透传 `callerModKey` 并将模块私有固有算符隔离至 `|priv|<modKey>` 槽（绝不污染无可见性标签的 `baseOpKey`），`backend/c99/emit_decl.ts` 的 `tryFindMonoOperator` 与 `ensureEqFn` 按 `ctx.activeFn?.modKey ?? ctx.headKey` 与 `inherentMethodCoversTraitImpl` 过滤跨包私有 `==`（且支持同程序依赖内调私有 `==` 与下游结构相等并存），`runtime/jrt.ts#eq` 与 `builtin("eq")` 将调用方 `modKey` 经 `recHint` 逐层透传至外层结构体/枚举/视图/元组字段递归，`T47`/`T15` 及同程序内外并存双端全通过；③ **`(B,A,A)` C99 泛型约束覆写查找根治**：构建全量包组合矩阵时发现 `app` 泛型函数 `fn g<T: My>` 调用 `dep` 内由私有固有方法覆盖的空块 `impl My for P {}` 在 C99 抛 `BUILTIN_METHOD_UNSUPPORTED`（原因：`emit_call.ts` 以 `callInst.implModKey ?? callerModKey` 回退到了 `app`），改为由 `mono.ts#enqueueForTraitHit` 直接将合法固有覆盖登记至 `ctx.coveredTraitMethods`、由 `c99/emit_call.ts` 直接查表零重猜；④ 新增 `canonical_module_tests.ts` #29～#32 覆盖 `T01`/`T04`/`T39`/`T40`/`T42`（锁 `V6`）、`T47`/`T15`、**`T25`**（锁 `V4`）及全部 reachable 包组合的 5 维（签名/借用/契约/效果/取值）。 |

### 16.2 入口所在包 × 盖章所在包 × 方法所在包 全部组合覆盖矩阵（返工要求 #3）

设 **E = 入口所在包**、**S = 空块盖章（`impl Trait for T {}`）所在包**、**M = 私有固有方法所在包**。三个变量在集合等价划分下共有 5 种全部可能组合（贝尔数 $B_3 = 5$）：

| 组合 `(E, S, M)` | Q3 = A 提供者判定 | 签名（Signature） | 借用（Borrow / `FlowImpl`） | 契约（Contract） | 效果（Effect / `spec_purity`） | 取值（Value，双端 `jrt` + `C99`） |
| :--- | :---: | :--- | :--- | :--- | :--- | :--- |
| **`(A, A, A)`**<br>三者同包（含 `E=S ≠ M` 与 `E ≠ S ≠ M` 三模块） | **算提供者**<br>（`S == M` 同包） | #22 `R03`/`S04`（`E0345,E0511`）、`S01`/`S05`（`E0511`）、`R04`/`c2.jni R04`（`0 诊断`）、`gen_cov`（未盖章 `W<u8>` 报 `E0339`） | #23 `s02_borrow`（默认体返字面量、私有方法返 `self.s` → `E0202`） | #31 `aaa_contract`（trait `requires`/`ensures` 织入私有覆盖者，双端 `5`） | #31 `aaa_eff`（私有方法含 `IO` 进 `while invariant` → `E0801`） | #23 `S02`（双端 `5`）；#31 **`T25`**（同包泛型 `impl<T> W<T>` + 泛型 + `dyn` + 默认体自调，双端 `35`，锁 **`V4`**） |
| **`(B, A, A)`**<br>下游包 `B` 入口，依赖包 `A` 内跨模块盖章 + 私有方法（**H2 核心组合**） | **算提供者**<br>（`S == M` 同在包 `A`） | #29 `baa_sig`（`dep.bx` 返回 `bool` vs `dep.c2` trait `-> i64`，`app` 入口报 `E0511`） | #29 **`T01`**（`E0202`）、**`T04`**（`E0202`）、**`T40`**（`E0202,E0203`）、**`T42`**（经 `dep.c2.h` 转手报 `E0202`，锁 **`V6`**） | #29 `baa_val_contract`（`dep.c2` trait `requires x > 0` / `ensures result > 0` + `dep.bx` 私有覆盖者，双端通过） | #29 **`T39`**（`dep.bx` 私有方法含 `IO`、`dep.c2` 默认体纯，`app` `while invariant` 报 `E0801`） | #29 `baa_val_contract`（直接 `p.hid(3)` + 泛型 `g<P>(p, 4)` 双端返 `11`） |
| **`(B, B, A)`**<br>下游包 `B` 入口并盖章，依赖包 `A` 有私有方法（**H1 核心组合**） | **不算提供者**<br>（`S ≠ M` 跨包，走默认体或自带体） | #24 `X01`～`X04`（`0 诊断`）、`R04_xpkg`（跨包空块必需方法报 `E0511`）、`X05`（直接调报 `E0339`） | #24 `X03`/`X04`（`dep` `own self` vs `app` `self` 零 double free）；#32 `bba_borrow_eff`（`dep` 私有返 `self.s`、`app` 默认体返 `"lit"`，`drop p` 双端合法） | #25 **`D350`** `h02`/`h02b`（两包各自 trait 契约独立生效，双端 `101`） | #27 `eff_chain`（跨包链式 `IO` 报 `E0204`）；#32 `bba_borrow_eff`（`dep` 私有含 `IO` 不污染 `app` 纯默认体 `invariant`，双端通过） | #24 `X01`～`X04`/`def_self`/`gen_static`/`dyn`/`op`/`same_trait`；#30 **`T47`**/`T15` + 同程序内外并存（双端 `1`/`31`） |
| **`(C, B, A)`**<br>三包链：`A` 私有方法 ← `B` 跨包盖章 ← `C` 入口调用 | **不算提供者**<br>（`S ≠ M` 跨包，走 `B` 默认体） | #32 `cba`（`pkga` 私有 `hid -> bool` 不干扰 `pkgb` 空块 `-> i64` 与 `pkgc` 调用，`0 诊断`） | #32 `cba`（`pkga` 私有 `view` 返 `self.s`、`pkgb` 默认体返 `"lit"`，`pkgc` `drop p` 后用 `v.len()` 双端合法） | #32 `cba`（`pkgb` trait `ensures result == 42` 在 `pkgc` 双端通过） | #32 `cba`（`pkga` 私有 `hid` 含 `IO` 不污染 `pkgb` 纯默认体，`pkgc` `while invariant` 零诊断且双端通过） | #32 `cba`（直接 `p.hid()` + 泛型 `g(p)` + `v.len()` 双端返 `87`） |
| **`(A, B, A)`**<br>入口与方法在包 `A`，盖章在另一包 `B` | **无环包图下不可达** | — | — | — | — | —（依据 `R03 §1.5` `E0513`，固有 `impl T` 须在类型 `T` 所在包 `A`；包 `B` 写 `impl Tr for T` 必依赖 `A`（`B → A`），入口在 `A` 导入 `B` 盖章需 `A → B`，触发包循环依赖 `E0503` 禁止） |

> 附：全部 4 类可达组合的 20 个单元格均已落入 `compiler/tests/sema/canonical_module_tests.ts`（#22～#32）并经双端实测通过。

### 16.3 提交态实测结果（基于代码最终提交 `41bfac0a3`）

1. **主控自检门禁（`node tools/orchestrator.ts verify` on `41bfac0a`，耗时 996.4s，已由主控入账）**：
   - **结果**：✅ **通过**
   - `preflight`：通过（跳过第 2 项三件套闭环留待 PREFLIGHT 核对）
   - 第 6 项 `impact_scan`：✅ **预测外变化 0**
   - 第 8 项 `patch_census`：✅ `S=108 F=45 T=7 R=213 W=173 K=40(+1) G=13`
   - 第 9 项形式化门禁：SKIP（未触及 `formal/`）
   - `regress`：**52 / 52 全部通过**（含 `canonical_module_tests` **32 / 32**、`tsc 0 错误`、`state_guard` `src 9 / runtime 0`、`lower_import_guard` `159 文件 0 违规 47/47`）
   - `regress --catalog`：✅ **一致**
   - 注：返工 4 未触及 `E16X_FULL_TRIGGERS` 且 `E37` 零新增模块状态，按实施 SOP §5 无需另跑 `--full` / `--cross-check`。
2. **全量验收探针重放（合计 774 格，全部 0 不符，未改动任何只读探针文件）**：
   - **本单 241 格（`run_probes.mjs compiler`）**：**合计 241 格，待验侧不符 0**（`T01`=`E0202`、`T04`=`E0202`、`T39`=`E0801`、`T40`=`E0202,E0203`、`T42`=`E0202`、`T15`=`ok/ok/ok`、`T47`=`ok/ok/ok`、`T25`=`ok/ok/ok`）；
   - **跨包 5 格（`run_xpkg.mjs compiler`）**：**5 / 5 全部通过**（`X01_expl`～`X04_own_empty` 0/0/0、`X05_call` `E0339`）；
   - **D494（`2026-12-17_d494_alias_head_args_acceptance_probes`）**：**合计 258 格，不符 0**；
   - **D495（`2026-12-17_d495_fn_type_impl_overlap_acceptance_probes`）**：**合计 141 格，不符 0**；
   - **D496（`2026-12-17_d496_trait_const_param_rebind_acceptance_probes`）**：**合计 129 格，不符 0**。
3. **导出副本撤回变异实测（基于 `git archive 41bfac0a3`，6 / 6 全部击杀，含点名 `V4`、`V6`）**：

| 编号 | 变异目标与动作 | 结果 | 捕获用例（`canonical_module_tests.ts`） |
| :--- | :--- | :---: | :--- |
| **`V4`** | `backend/lower/mono.ts:1695` `recordVTable` 虚表槽跳过 `findCoveringInherentInMono` | **KILLED** | #31 **`T25`**（C99 期望 `35`，实得 `257`） |
| **`V6`** | `sema/check.ts:281` 依赖模块定型传 `[]` 代替 `samePkgInherentFilesFor(dep)` | **KILLED** | #29 **`T42`**（期望 `["E0202"]`，实得 `[]`） |
| `M-H2` | `sema/check.ts:262` `samePkgInherentFilesFor` 退回只收 `m.pkgId === curMod.pkgId` | **KILLED** | #29 `T01`（期望 `["E0202"]`，实得 `[]`） |
| `M-Eq-Mono` | `backend/lower/mono.ts:1422` `recordDerivedTrait("Eq")` 不传 `callerModKey` | **KILLED** | #30 `T47`（C99 期望 `1`，实得 `0`） |
| `M-Eq-Jrt` | `runtime/jrt.ts:8919` `eq` 递归不透传 `recHint` | **KILLED** | #30 `T15`（`jrt` 期望 `31`，实得 `7`） |
| `M-Baa-C99Cov` | `backend/c99/emit_call.ts:1497` 禁用 `ctx.mono.coveredTraitMethods` 直查 | **KILLED** | #29 `baa_val_contract`（C99 报 `BUILTIN_METHOD_UNSUPPORTED`） |

### 16.4 没做 / 交接与台账同步

- **未做 / 留后续单**：R2b/R2c 过渡清理（`LoadedModule.bpFile`/`implFile` 只读兼容字段与兼容分支）、待裁定规范缺口 **`G-66`**（跨包 `pkg` 固有方法是否算提供者）、基线既有编译器台账 `D521`/`D522`/`D523`/`D525`/`D526`/`D527`。
- **台账更新（`docs/ledger/compiler.md`）**：
  - **`D350`**：追加返工 4 轨迹——已彻底清除跨包私有 `@operator("==")` 残留（`T15`/`T47` 及同程序内外并存双端通过，`M-Eq-Mono`/`M-Eq-Jrt` 击杀），状态保持“待验收”（关闭与严重等级留待独立验收与用户定）；
  - **`D513`、`D515`、`D524`**：追加返工 4 复验通过轨迹（均保持“待独立验收”）。

---

## 17. 返工 5 第 0 步设计卡（Q5 = A：`@operator("==")` 纳入 Q8 `E0115`、`==`/派生 `Eq` 减法与 `R03 IT-8` 显式 `Eq` 保留）

> **依据**：用户决策 **Q5 = A**（[`T-20261218-front-r2a-canonical-module-q5-q8_Q5.md`](../../orchestrator/batches/B-20261218-front-r2-two-phase-ast/decisions/T-20261218-front-r2a-canonical-module-q5-q8_Q5.md)）与返工 4 复核报告（[`2026-12-18_front_r2a_canonical_module_q5_q8_acceptance_rework4.md`](../../tests/2026-12-18_front_r2a_canonical_module_q5_q8_acceptance_rework4.md)）：
> 1. **`@operator("==")` 与 `impl Eq` 同等纳入 Q8 `E0115`**（含 `.jn` 私有类型的目标同样豁免），规范同步补写；每个类型全局唯一一个 `==`，在任何包里都用它；
> 2. **做减法**：只删除 `==` 与派生 `Eq` 的按调用方包过滤及包参数；**普通方法派发与非 `==` 算符的 Q3 = A 过滤（私有固有方法跨包不算提供者）必须保留**；
> 3. **修复本单引入的 `R03 IT-8` 回退**：依赖包有 `pub struct W<T>`，`.jn` 写 `impl Eq for W<K>`（或 `impl W<K> { @operator("==") ... }`，`K` 为 `.jn` 私有类型），下游比较 `W<i64>` 时对外视图须保留“该类型已有显式 `Eq`”的信息，恢复报 `E0339`；
> 4. 提供者多处推算的结构债不在本单扩改，留给手动单 `T-20261219-front-r2a-post-provider-debt-design`。
>
> **本阶段只做第 0 步，不写实现代码。**

### 17.1 根因复盘与全仓触点扫描口径

**根因复盘**：
1. **H3（本单引入，类型健全性）**：`R03 §1.2` 规定 `@operator("==")` 与 `impl Eq` 完全等价，决定类型的 `T: Eq` 满足性（类型固有属性）。返工 3（`jrt`）与返工 4（`C99`）按“比较代码所在包”过滤私有 `@operator("==")`，导致无配对 `.jni` 模块中私有类型的 `@operator("==")` 传入 `std.slice.contains<T: Eq>` 或另一包的 `eqv<T: Eq>` 时被后端滤掉、退回逐字段比较（字段含 `Vec` 时 `jrt` 报 `illtyped`，普通字段结果错误）。
2. **H4（返工 4 引入，值错误）**：返工 4 为 `mono.ts#recordDerivedTrait` 加了 `callerModKey` 参数却未纳入 `derivedMap` 去重键，且按包给 `ensureEqFn` 分缓存；采用 Q5 = A 后每个类型全局唯一一个 `==`，整套按调用方包过滤与按包分缓存直接做减法删去，H3、H4 同步根除。
3. **`R03 IT-8` 回退（本单引入）**：`CanonicalModule.externalView` 剥离了 `.jn` 中含私有类型实参的 `impl Eq for W<K>`（Q8 豁免），导致下游 `DeclIndex.explicitEq` 与 `const_eval.explicitEqTypes` 看不到“类型头 `W` 已有显式 `Eq`”，对 `W<i64>` 错误走了自动派生 `Eq`（`develop` 报 `E0339`，现零诊断且 C99 编译失败）。

**实际检索目录与关键词/正则（供验收线同口径复核）**：
- 配对 `.jni`/`.jn` 中 `.jn` 单侧 `@operator("==")` 全仓扫描：
  - 检索目录：`library/`、`compiler/tests/spec_corpus/`；脚本枚举所有存在同名 `.jni` 的 `.jn` 文件，匹配 `@operator("==")`。
  - **实测结果**：`BOTH` 3 处（`E0204-N57/util.jn`、`E0204-P32/util.jn`、`E0345-P115/case.jn`）；`JN-ONLY` 仅 2 处（`E0801-N14/case.jn`、`E0801-P4/case.jn`），二者均为 `.jn` 私有 `struct V { x: i64 }`，属于 Q5 = A 私有类型豁免范围。**既有语料与标准库零受影响文件！**
- `.ts` 单测内联夹具检索：`grep -rn 'operator.*==' compiler/tests/ | grep -v spec_corpus`
  - **实测结果**：`domains_modules_tests.ts`、`operators/run_tests.ts`、`fv/unit_tests.ts`、`fv/z3_soundness_tests.ts` 均为无 `.jni` 单文件或 `.jni`/`.jn` 双侧声明；`gc_lower_tests.ts` 跨模块测试已在 `.jni` 声明 `@operator("==")`；**唯一需更新的内联测试是本单返工 4 自加的 `canonical_module_tests.ts` #30**（按 Q5 = A 改为断言 `E0115` + 补 `.jni` 声明正例）。
- `explicitEq` / `explicitDebug` 全仓消费点检索：`grep -rn "explicitEq" compiler/src/`、`grep -rn "explicitDebug" compiler/src/`
- 后端 `==`/`Hash`/`Ord`/`Clone` 检索：`grep -n "ensureEqFn\|ensureHashFn\|ensureCmpFn\|ensureCloneFn\|recordDerivedTrait\|tryFindMonoOperator" compiler/src/backend/lower/mono.ts compiler/src/backend/c99/emit_decl.ts` 与 `grep -n "eq(\|valCmp(\|valHash(\|valClone(\|selectDef(" compiler/runtime/jrt.ts`
- `NON_CHILD_KEYS` 守卫检索：`grep -rn "NON_CHILD_KEYS" compiler/src/ compiler/tests/`（命中 `core/ast.ts:114` 与 `compiler/tests/core/typed_core_tests.ts:61`）。

### 17.2 `==` / `Eq`、`Hash`、`Ord`、`Clone` 提供者判定与双后端取用全表（核对要求 #1）

| 能力 | Q8 蓝图约束（`frontend/blueprint_signature.ts`） | 检查器提供者与自动合成判定处 | `jrt` 后端取用处（`js/gen.ts` + `runtime/jrt.ts`） | `C99` 后端取用处（`lower/mono.ts` + `c99/emit_decl.ts` + `emit_expr.ts`） | 是否按调用方包过滤 |
| :--- | :--- | :--- | :--- | :--- | :---: |
| **`==` / `Eq`** | **本轮对齐 Q5 = A**：① `impl Eq for T`（既有 Q8）；② 固有 `impl T { @operator("==") ... }`（新增）；③ `.jn` 私有 trait 含 `@operator("==")` 对外 `impl`（新增）。目标展开别名后不含 `.jn` 私有类型且未在 `.jni` 声明一律报 **`E0115`**；无 `.jni` 模块或目标含 `.jn` 私有类型豁免 | ① `verify/decl_check/operators.ts#opCallOf`（`pickProvider(idx, {kind:"op", op:"==", arity:2})` → `e.inst.opCall`；无用户算符时查 `pickProvider("eq")` 或内建结构相等）；② `verify/decl_check/bounds.ts#satisfiesTrait("Eq")`：先查 `@operator("==")` 提供者 → 再查 `traitImplFor("Eq")` → 仅当 `!dropProviderFor && !idx.explicitEq.has(n)` 时递归字段自动合成（`idx.explicitEq` 同时合入 `externalView.hiddenExplicitEqDeclKeys`）；③ `sema/const_eval.ts#buildConstIntIndex` 同源消费 `hiddenExplicitEqDeclKeys` | `runtime/jrt.ts#eq(a0, b0, site, hint)`（被 `binop("=="|"!=")`、`binopForType`、`builtin("eq")` 调用）：**本轮减法后**对 `operators.get(a.t)?.get("==#2")` 传 `hint?.traitKey !== undefined ? { traitKey: hint.traitKey, modKey: hint.modKey } : undefined`（不做按调用方 `modKey` 过滤；移除 `recHint` 与 `builtin("eq")` 透传）；未命中再查 `selectMethodForNode(aNode, "eq", { traitKey: "Eq" })`（含 `derefCover`）；否则递归字段/元素/变体结构相等 | ① `mono.ts#scanExpr` (`==`/`!=`) 与 `recordDerivedTrait("Eq")`（**本轮删去 `callerModKey` 参数**）：`resolveAndEnqueueOperator(ctx, r, "==", 2)` 对 `op === "=="` **不做按调用方包过滤、统一写入 `baseOpKey`**，再调 `enqueueBuiltinTraitMethod("Eq", "eq")`（`impl Eq` 自带体 → 同包固有覆盖记入 `coveredTraitMethods`）；② `c99/emit_expr.ts:806` 走 `e.inst.opCall` 或 `tryFindMonoOperator(ctx, ty, "==", 2)`；③ `c99/emit_decl.ts#ensureEqFn`（**本轮删去按包 `::pkg@` 缓存**）先查 `findManualTraitMethod("Eq", "eq")` → `tryFindMonoOperator(ctx, ty, "==", 2)` → 字段结构相等 | **否（全局唯一，任意包与泛型一致）** |
| **`Hash`** | 既有 Q8：`impl Hash for T` 属对外内建 trait，目标不含 `.jn` 私有类型且仅写在 `.jn` 报 `E0115`；固有 `fn hash()` 不构成 `Hash` 实现（除非同包覆盖空块 `impl Hash for T {}`） | `bounds.ts#satisfiesTrait("Hash")`：查 `traitImplFor("Hash")`；否则仅当 `!dropProviderFor && !explicitEqFor && !idx.explicitEq.has(n)` 时递归要求所有字段满足 `Eq + Hash` 自动合成；`decl_rules.ts:674` 强制手写 `impl Hash` 必配对显式 `Eq`（`E0511`） | `runtime/jrt.ts#valHash`：先调 `selectMethodForNode(vNode, "hash", { traitKey: "Hash" })`（仅认 `impl Hash` 与其同包 `derefCover`，`isBuiltinTrait` 遇无关私有 `fn hash` 返回 `null`）；未命中按字段/变体标签走 32 位全雪崩合成 | `mono.ts#recordDerivedTrait("Hash")` 调 `enqueueBuiltinTraitMethod("Hash", "hash")`（自带体或合法固有覆盖入 `coveredTraitMethods`）；`c99/emit_decl.ts#ensureHashFn` 调 `findManualTraitMethod(ctx, "Hash", "hash", ty)`，未命中按字段/变体标签合成 | **否（全局唯一，且屏蔽无关私有 `fn hash`）** |
| **`Ord`** | 既有 Q8：`impl Ord for T` 属对外内建 trait，目标不含 `.jn` 私有类型且仅写在 `.jn` 报 `E0115`；名义 `struct`/`enum` 绝不自动合成 `Ord` | `bounds.ts#satisfiesTrait("Ord")`：内建类型查 `BASE_BUILTIN_INDEX`；用户 `struct`/`enum` 仅认 `traitImplFor("Ord")`（不自动合成）；`decl_rules.ts:674` 强制手写 `impl Ord` 必配对显式 `Eq`（`E0511`） | `runtime/jrt.ts#valCmp`（被 `<`/`<=`/`>`/`>=` 与 `builtin("cmp")` 调用）：先调 `selectMethodForNode(aNode, "cmp", { traitKey: "Ord" })`（仅认 `impl Ord` 与其同包 `derefCover`，`isBuiltinTrait` 阻断无关私有 `fn cmp`）；标量/字符串/切片/元组/`Ordering` 走内建比较 | `mono.ts#recordDerivedTrait("Ord")` 调 `enqueueBuiltinTraitMethod("Ord", "cmp")`；`c99/emit_decl.ts#ensureCmpFn` 调 `findManualTraitMethod(ctx, "Ord", "cmp", ty)`；标量/字符串/切片/元组/`Ordering` 走内建比较 | **否（全局唯一，且屏蔽无关私有 `fn cmp`）** |
| **`Clone`** | 既有 Q8：`impl Clone for T` 属对外内建 trait，目标不含 `.jn` 私有类型且仅写在 `.jn` 报 `E0115` | `bounds.ts#satisfiesTrait("Clone")`：查 `traitImplFor("Clone")` 或内建 `TrivialCopy`/`SharedValue`/容器归纳 | `runtime/jrt.ts#valClone`：对 `rec`/`enum` 调 `selectDef(methods["clone"], node, { traitKey: "Clone" })`（仅认 `impl Clone` 与其同包 `derefCover`，`isBuiltinTrait` 阻断无关私有 `fn clone`）；未命中按字段/载荷递归克隆 | `mono.ts#recordDerivedTrait("Clone")` 调 `enqueueBuiltinTraitMethod("Clone", "clone")`；`c99/emit_decl.ts#ensureCloneFn` 调 `findManualTraitMethod(ctx, "Clone", "clone", ty)`；未命中按字段/载荷递归克隆 | **否（全局唯一，且屏蔽无关私有 `fn clone`）** |

> **关键边界对照（严格保留 Q3 = A）**：普通方法（如 `p.hid()`）与非 `==` 算符（如 `@operator("+")`、`"-"`、`"[]"`）**不属于**上表四类全局协议；其 `decl_index.ts`、`borrow_cfg/build.ts`、`effect_inferencer.ts`、`mono.ts`（`op !== "=="` 分支的 `callerModKey` 与 `|priv|` 槽）、`c99/emit_call.ts`、`c99/emit_decl.ts#tryFindMonoOperator`（`op !== "=="`）与 `runtime/jrt.ts#selectDef`（`hint?.modKey` 过滤）**全部原样保留**，确保 Q3 = A 与 `X01`～`X05` / `H1` / `H2` / `D350`（`h02`/`h02b`）零退化！

### 17.3 三块改动设计明细

#### 17.3.1 `@operator("==")` 纳入 Q8 `E0115`（`compiler/src/frontend/blueprint_signature.ts`）

在 `checkBlueprintPairing` 的 `ImplDecl` 检查段（`:861-932`）：
1. 新增纯辅助 `hasOpEqAttr(fn: FnDecl): boolean`：判定 `fn.attrs` 中是否存在 `a.name === "operator"` 且首参数为字符串字面量 `"=="`（与 `decl_index.ts#operatorOf` 同口径）。
2. 收集 `.jn` 私有 `TraitDecl` 集合中含 `@operator("==")` 成员的 trait 名/声明键（`imPrivTraitsWithOpEq`）。
3. **两条路径零漏网**：
   - **路径 A（固有 `impl` 或配对 `impl` 中新增 `@operator("==")` 方法）**：在成员循环 `if (m.kind === "FnDecl")` 中，紧邻 `fn drop` 检查增加分支：若 `hasOpEqAttr(m) && !bpFns.has(`${key}.${m.name}`)`，且目标类型 `targetTy = it.forType ?? it.target` 满足 `!typeMentionsPrivateDecl(targetTy, aliases, imPrivateTypeKeys, imPrivateTypeNames)`（已由 F6 自动展开 `.jn` 私有类型别名），且若为 trait `impl` 则 trait 实参亦不含 `.jn` 私有类型 → 报 **`E0115`**；
   - **路径 B（`.jn` 私有 trait 含 `@operator("==")` 默认体/方法，且在 `.jn` 对对外类型写 `impl PrivEq for P {}`）**：在块头检查（`:866-884`）处，即使 `trIsPrivate === true`，若该私有 trait 在 `imPrivTraitsWithOpEq` 中且 `!typeMentionsPrivateDecl(it.forType, aliases, imPrivateTypeKeys, imPrivateTypeNames)` → 同样报 **`E0115`**（堵死通过私有 trait 绕过 Q5 = A 的后门，且避免与路径 A 对显式写体重复报两次：块头命中时不再对同块成员重复报 `E0115`）。
4. 同步更新 `FIX_E0115` 修复建议文案，补充“对外可见类型的 `@operator("==")`”。

#### 17.3.2 做减法：仅删除 `==` 与派生 `Eq` 的按调用方包过滤及包参数

| 文件 | 具体删除 / 收简处 | 保留不动处（守住 Q3 = A） |
| :--- | :--- | :--- |
| `compiler/src/backend/lower/mono.ts` | ① `recordDerivedTrait`（`:1340-1485`）删除 `callerModKey` 形参与全部 9 处递归透传，`:1428` 改回 `resolveAndEnqueueOperator(ctx, r, "==", 2, depth, chain)`；② `:2043-2044`、`2422-2423` 对 `==` / `Eq` 不传 `callerModKey`；③ `resolveAndEnqueueOperator`（`:1250-1335`）：当 `op === "=="` 时，不按 `callerModKey` 过滤固有候选、直接写入 `baseOpKey`（不进 `|priv|` 隔离槽） | `op !== "=="`（`+`/`-`/`[]` 等）仍保留 `callerModKey` 过滤与 `|priv|<modKey>` 隔离槽；`scanCallExpr`、`recordVTable`、`coveredTraitMethods`、普通方法三段式解析完全保留 |
| `compiler/src/backend/c99/emit_decl.ts` | ① `ensureEqFn`（`:1218-1232`）删除返工 4 的 `hasPrivEq` / `pkgTag` / `::pkg@${pkgTag}` 按包分缓存逻辑，恢复 `const cacheKey = desc.key`（删无用 `splitPkgModKey` 导入）；② `tryFindMonoOperator`（`:1188-1215`）：`op === "=="` 直接查 `opCall` 精确键 → `baseOpKey`（不走 `callerModKey` 过滤） | `op !== "=="` 保留 `|priv|` + `inherentMethodCoversTraitImpl(..., callerModKey)` 过滤；`findManualTraitMethod`（覆盖全部 8 项内建 trait）完全保留 |
| `compiler/runtime/jrt.ts` | ① `eq`（`:8919-8956`）删除 `recHint` 及 3 处递归透传；`:8936` 改为仅在 `hint?.traitKey !== undefined` 时传 `{ traitKey: hint.traitKey, modKey: hint.modKey }`，否则传 `undefined`（不再按调用方 `modKey` 过滤 `==#2`）；② `call` `:10156`、`builtin` `:10858`/`10966` 移除仅为 `eq` 新增的 `hint` 透传 | `selectDef` `:9755-9764` 的 `hint?.modKey` 过滤、`defineTraitImpl`、`derefCover`、`call`/`callBound`/`binop`（非 `==`）普通方法与非 `==` 算符 Q3 = A 派发完全保留 |

#### 17.3.3 修复 `R03 IT-8` 回退：`externalView.hiddenExplicitEqDeclKeys`

1. **`compiler/src/core/ast.ts`**：
   - `ModuleFile` 增加只读可选元数据字段：`readonly hiddenExplicitEqDeclKeys?: readonly string[];`（仅写在 `CanonicalModule.externalView` 上，记录被 `externalView` 剥离的 `.jn` `impl Eq` / `@operator("==")` 对应的目标名义类型头 `declKey`）；
   - 将 `"hiddenExplicitEqDeclKeys"` 加入 `NON_CHILD_KEYS`（同步更新 `compiler/tests/core/typed_core_tests.ts:61` 断言列表）；零新增模块级可变状态（`E37` 保持 9/9）。
2. **`compiler/src/module/canonical_merge.ts`**（`buildCanonicalModule`）：
   - 合并 `typeAliases` 与 `im.items` 内的 `.jn` 局部 `TypeAliasDecl` 形成 `localAliases`（使 `type AliasW = W<K>; impl Eq for AliasW` 同样展开到 `W`）；
   - 遍历被剥离出 `externalView` 的两类 `.jn` 来源：① 未进入 `extItems` 的 `.jn` 独占 `ImplDecl`（非 `poisonedImImpls`）；② 配对 `ImplDecl` 中未进入 `extMembers` 的 `.jn` 成员 `FnDecl`；
   - 凡满足任一条件：① `d.forType !== null && (d.target.declKey === "Eq" || (d.target.declKey === undefined && d.target.path[d.target.path.length - 1] === "Eq"))`；② 含 2 参 `@operator("==")` 的 `FnDecl`；③ `d.forType !== null` 且指向含 2 参 `@operator("==")` 的 `.jn` 私有 `TraitDecl`：
     提取 `ownerT = resolveImplTargetType(d, localAliases)`；若 `ownerT.kind === "TypeName"`，取 `dk = ownerT.declKey ?? (ownerT.path.length === 1 && bpNonBodyNames.has(ownerT.path[0]!) ? declKeyOf(pkgModKey, ownerT.path[0]!) : undefined)`，非空则去重收入 `hiddenExplicitEqDeclKeys` 并挂到 `externalView`（空数组时省略该字段）。
   - **安全不变量**：`hiddenExplicitEqDeclKeys` 仅存 `string[]` 类型头键，绝不泄露任何 `.jn` 私有 `StructDecl` / `ImplDecl` / `FnDecl` 节点，架构不变量 A 与 `D524` 零受损。
3. **两处唯一消费点**：
   - **`compiler/src/verify/decl_check/decl_index.ts`**（`:701-703`）：
     在 `collectUserEqHeadsFromProviders` 写入 `idx.explicitEq` 后，紧接着遍历 `for (const f of files) for (const dk of f.hiddenExplicitEqDeclKeys ?? []) idx.explicitEq.add(unameOfKey(dk));`——`unameOfKey(dk)` 经 `activeNames` 精确映射到当前命名表的唯一名（`W` 或 `W~dep1.bx`），彻底免疫两依赖同名 `pub struct W<T>` 串台！
   - **`compiler/src/sema/const_eval.ts`**（`:830-875` `buildConstIntIndex`）：
     同步遍历 `for (const dk of f.hiddenExplicitEqDeclKeys ?? []) { explicitEqTypes.add(unameOfKey(dk)); explicitEqTypes.add(dk); }`，保证下游 `const { W<i64> { ... } == W<i64> { ... } }` 同样遵循 `R03 IT-8`！

#### 17.3.4 规范三处同步补写（按 Q5 = A 授权）

1. **`docs/design/specs/reference/03_traits_and_generics.md` §1.2**（“相等比较桥接”处）：补一句明文——对外可见类型的 `@operator("==")` 与 `impl Eq` 同等须在配对 `.jni` 蓝图中声明，仅写在 `.jn` 报 `E0115`（目标含 `.jn` 私有类型或无配对 `.jni` 的模块豁免）；每个类型全局至多一个 `==`，在所有包与泛型上下文中统一使用该实现。
2. **`docs/design/specs/reference/05_modules_blueprints_and_stdlib_surface.md` §1**（Q8 项）：将对外可见类型的 `@operator("==")`（含经 `.jn` 私有 trait 织入的 `@operator("==")`）与 `impl Eq` 同等纳入 Q8 `E0115`（目标经别名展开含 `.jn` 私有类型时同等豁免）。
3. **`docs/design/specs/reference/15_diagnostics_registry.md`**：`E0115` 行说明同步增补对外类型 `@operator("==")`。

### 17.4 H3 / H4 / Q5 = A 全量探针真值表（核对要求 #2/#3）

| 探针编号 | 场景摘要 | 原 `cases.jnp` 冻标 | **Q5 = A 预期结果** | 备注 |
| :--- | :--- | :---: | :--- | :--- |
| **`U06`** | 无 `.jni` 模块私有 `struct P` + `@operator("==")`，经 `std.slice.contains` | `ok` | **`check` 0 + 双端通过** | H3 根治 |
| **`U07`** | `app` 无 `.jni` 私有 `struct L` + `@operator("==")`，经 `dep.eqv<T: Eq>` | `ok` | **`check` 0 + 双端通过** | H3 根治 |
| **`U38`** | `U07` 外层版：`struct Q { l: L }` 经 `dep.eqv<T: Eq>` | `ok` | **`check` 0 + 双端通过** | H3 根治 |
| **`U41`** | 无 `.jni` 私有 `struct P` 只比 `id`，经 `std` `starts_with` + `contains` | `ok` | **`check` 0 + 双端通过** | H3 根治 |
| **`U42`** | 无 `.jni` 私有 `struct P { id, d: Vec<i64> }` + `@operator("==")`，经 `std.contains` | `ok` | **`check` 0 + 双端通过** | H3 根治（消 `illtyped`） |
| **`U43`** | `U42` 跨包版：`L` 含 `Vec<i64>` 经 `dep.eqv<T: Eq>` | `ok` | **`check` 0 + 双端通过** | H3 根治（消 `illtyped`） |
| **`U47`** | `U42` 取值版：`Vec` 内容不同、`id` 相同，私有 `==` 只比 `id` | `ok` | **`check` 0 + 双端通过** | H3 根治（消 `illtyped`+错值） |
| **`U48`** | `dep/bx.jni` `pub struct P`，`dep/bx.jn` 单侧写 `@operator("==")` 调 `std.contains` | `ok` | **`E0115`**（`check` 拒绝） | 随 Q5=A 更新期望；蓝图声明正例进常驻双端通过 |
| **`U01`/`U02`/`U31`/`U33`/`U34`/`U36`** | `dep/bx.jni` `pub struct P`，`dep/bx.jn` 单侧写 `@operator("==")`，外层 `Q`/枚举/`P?`/依赖泛型 | `ok` | **`E0115`**（`check` 拒绝） | 随 Q5=A 更新期望；蓝图声明正例（内外一致取该唯一 `==`）进常驻双端通过 |
| **`T15`/`T47`/`U50`/`U51`** | `bx.jni` `pub struct P`，`bx.jn` 单侧写 `@operator("==")` | `ok` / `ok-check` / `known:观察` | **`E0115`**（`check` 拒绝） | 与 `U49`（`impl Eq for P` → `E0115`）完全对齐 |
| **`U46`** | `bx.jni` `pub struct P { pub d: Vec<i64> }`，`bx.jn` 单侧写 `@operator("==")`，同包 `main` 比较 | `known:观察` | **`E0115,E0339`**（`check` 拒绝） | 既报未入蓝图 `E0115`，下游看不到 `Eq` 报 `E0339` |
| **`U49`** | 对照：`bx.jni` `pub struct P`，`bx.jn` 单侧写 `impl Eq for P` | `E0115` | **`E0115`** | 维持不变 |
| **`IT-8` 回退（新增）** | `dep/bx.jni` `pub struct W<T>`，`dep/bx.jn` `struct K` + `impl Eq for W<K>`（及 `@operator("==")` 变体），`app` 比较 `W<i64>` | （新增） | **`E0339`**（`<T: Eq>`/`<T: Hash>` 报 **`E0515`**） | 恢复与 `develop` 一致；同源另一包 `dep2.W<i64>` 仍双端通过 |

> 注：只读 `docs/tests/.../cases.jnp` 在编码期**绝不改动**，上表中原冻标与 Q5 = A 不同的 12 格（`T15`/`T47`/`U01`/`U02`/`U31`/`U33`/`U34`/`U36`/`U46`/`U48`/`U50`/`U51`）按预期差异汇报，由验收线在验收时同步 `cases.jnp`。

### 17.5 改什么 / 不改什么

| 文件 | 改 / 不改 | 改动摘要 |
| :--- | :---: | :--- |
| `compiler/src/core/ast.ts` | **改** | `ModuleFile` 增只读可选字段 `hiddenExplicitEqDeclKeys?: readonly string[]`，并加入 `NON_CHILD_KEYS` |
| `compiler/src/frontend/blueprint_signature.ts` | **改** | `checkBlueprintPairing` 将对外类型 `@operator("==")`（固有 `impl` + `.jn` 私有 trait 织入两条路径，经 `typeMentionsPrivateDecl` 展开私有别名、含 `.jn` 私有类型目标豁免）纳入 Q8 `E0115`，更新 `FIX_E0115` |
| `compiler/src/module/canonical_merge.ts` | **改** | `buildCanonicalModule` 构造 `externalView` 时计算被剥离 `.jn` `impl Eq` / `@operator("==")`（展开 `.jn` 局部别名）的目标名义头 `declKey` 列表写入 `externalView.hiddenExplicitEqDeclKeys` |
| `compiler/src/verify/decl_check/decl_index.ts` | **改** | 在 `idx.explicitEq` 汇总处合入所有输入文件的 `f.hiddenExplicitEqDeclKeys`（经 `unameOfKey(dk)` 映射） |
| `compiler/src/sema/const_eval.ts` | **改** | `buildConstIntIndex` 同步合入 `f.hiddenExplicitEqDeclKeys` 至 `explicitEqTypes` |
| `compiler/src/backend/lower/mono.ts` | **改（减法）** | 删除 `recordDerivedTrait` 的 `callerModKey` 参数及全部递归透传；`resolveAndEnqueueOperator` 对 `op === "=="` 不按调用方包过滤、统一写入 `baseOpKey`；保留 `op !== "=="` 的 Q3 = A 隔离 |
| `compiler/src/backend/c99/emit_decl.ts` | **改（减法）** | 删除 `ensureEqFn` 的 `hasPrivEq` / `pkgTag` 按包分缓存逻辑（恢复 `cacheKey = desc.key`）；`tryFindMonoOperator` 对 `op === "=="` 不按调用方包过滤，保留 `op !== "=="` 的 Q3 = A 过滤 |
| `compiler/runtime/jrt.ts` | **改（减法）** | `eq` 对 `==#2` 移除按 `hint.modKey` 过滤与 `recHint` 递归透传，移除 `builtin("eq")` 的 `hint` 透传；保留 `selectDef` 对普通方法与非 `==` 算符的 Q3 = A 过滤 |
| `docs/design/specs/reference/03_traits_and_generics.md`、`05_modules_blueprints_and_stdlib_surface.md`、`15_diagnostics_registry.md` | **改** | 按 Q5 = A 分别在 `R03 §1.2`、`R05 §1` Q8 与 `R15` `E0115` 行补写 `@operator("==")` 蓝图规则与全局唯一性 |
| `compiler/tests/core/typed_core_tests.ts` | **改** | `NON_CHILD_KEYS` 断言列表同步加入 `"hiddenExplicitEqDeclKeys"` |
| `compiler/tests/sema/canonical_module_tests.ts` | **改** | 更新 #30 为 Q5 = A 期望 + 蓝图声明全形态双端正例；新增 #33（H3 7 格 + `U48`/`U50`/私有 trait/别名绕过反例 + 私有类型豁免正例）与 #34（`R03 IT-8` `W<K>` `impl Eq` & `@operator("==")` & 别名 & 双依赖 `W` 不串台） |
| `compiler/src/sema/check.ts`、`compiler/src/backend/c99/emit_call.ts`、`compiler/src/backend/js/gen.ts`、`compiler/src/fv/**`、`docs/tests/**`、提供者多处推算结构债 | **不改** | Q3 = A 普通方法派发与 H2 修复完全不动；只读探针不改；提供者多处推算结构债按用户指示留给手动单 `T-20261219-front-r2a-post-provider-debt-design` |

### 17.6 失败关闭防线清单（按 AST 消费点与管线阶段系统清点）

| 编号 | AST 消费点 / 管线阶段 | 失败关闭防线要求 | 违例行为 / 断言 |
| :--- | :--- | :--- | :--- |
| **FC-R5-1** | `ImplDecl` / `FnDecl(@operator("=="))` 配对校验（`blueprint_signature.ts`） | 覆盖全部 3 类书写形态：① `.jn` 固有 `impl Target { @operator("==") fn ... }`（整块未入 `.jni` 或仅新增该方法）；② `.jn` 私有 trait 含 `@operator("==")` 对外 `impl PrivEq for Target {}`；③ 经 `.jn` 私有类型别名 `type A = P` 间接指向对外类型。凡展开别名后目标不含 `.jn` 私有类型且未在 `.jni` 声明，必报 `E0115`；目标含 `.jn` 私有类型（`struct V`、`W<K>`）或无 `.jni` 模块严格豁免 | `U48`/`U50`/`T15`/`T47`/私有 trait/别名绕过全报 `E0115`；`E0801-N14`/`E0801-P4`/`W<K>` 零误报 |
| **FC-R5-2** | `==`/`!=` 表达式、`T: Eq` 泛型调用、结构相等递归（`mono.ts` + `c99/emit_decl.ts` + `jrt.ts`） | `BinaryExpr("=="|"!=")`, `CallExpr(".eq")`, `std.slice.contains`/`starts_with`, 跨包 `fn eqv<T: Eq>`, 以及外层 `struct` / `enum` / `T?` / `[N]T` / `[]T` / `(T, ...)` 递归比较全部使用类型全局唯一 `==`，零按调用方包过滤、零按包分缓存 | `U06`/`U07`/`U38`/`U41`/`U42`/`U43`/`U47` 及蓝图声明版 `U01`/`U31`/`U33`/`U34`/`U36`/`U48` 双端全通过 |
| **FC-R5-3** | Q3 = A 普通方法与非 `==` 算符防退化边界（`mono.ts` + `c99/emit_decl.ts` + `jrt.ts`） | 减法严格限定于 `op === "=="` 与 `recordDerivedTrait("Eq")`；非 `==` 算符（`+`/`-`/`[]` 等）与普通方法仍完整保留 `callerModKey` / `|priv|` / `hint.modKey` Q3 = A 过滤 | `canonical_module_tests.ts` #22～#29、#31～#32 全部通过，`X01`～`X05` / `V4` / `V6` 零退化 |
| **FC-R5-4** | `R03 IT-8` 跨模块显式 `Eq` 屏蔽自动合成（`canonical_merge.ts` + `decl_index.ts` + `bounds.ts` + `const_eval.ts`） | `externalView.hiddenExplicitEqDeclKeys` 收集全部被剥离 `.jn` `impl Eq` / `@operator("==")` / 私有 trait `@operator("==")`（含 `.jn` 局部别名目标）的名义头 `declKey`；下游消费点覆盖 `==`/`!=`（`E0339`）、`<T: Eq>`/`<T: Hash>` 泛型实参（`E0515`）、外层结构体自动 `Eq`/`Hash`（`E0339`/`E0515`）及 `const {}` 编译期比较；经 `unameOfKey(dk)` 映射防多依赖同名 `W` 串台 | `dep1.W<K>` 写 `impl Eq` 或 `@operator("==")` 后下游 `dep1.W<i64> == dep1.W<i64>` 报 `E0339`、`<T: Eq>`/`<T: Hash>` 报 `E0515`，且不误伤 `dep2.W<i64>` |
| **FC-R5-5** | AST 遍历与状态守卫（`core/ast.ts` + `typed_core_tests.ts`） | `hiddenExplicitEqDeclKeys` 注册进 `NON_CHILD_KEYS`，不作为语法子树被反射遍历，且零新增模块级可变状态 | `typed_core_tests` 全绿、`E37` 9/0、`E43` 0 违规 |
| **FC-R5-6** | 规范与诊断真值源同步（`R03`/`R05`/`R15`） | 三卷措辞与编译器判定逐字一致，不改动其他规范条款 | `docs_audit` 0 失效链接、`regress --catalog` 一致 |

### 17.7 扩展版包组合覆盖矩阵（新增“泛型函数所在包 `G`”与“外层类型 `W`”两维，核对要求 #4）

> 注：同时更正 §16.2 中 #24 的子用例名标注——`canonical_module_tests.ts` #24 内实际变量名为 `xAdv`（覆盖 `dyn` / 默认体自调 / 泛型静态 `T.mk` / 跨包 `@operator("+")`）与 `xSameTrait`（覆盖两包同名私有 trait `My`）。

#### 表 A：普通方法 / Trait 盖章五元组 `(E, S, M, G, W)` 覆盖表（Q3 = A 维持）

| 入口包 `E` / 盖章包 `S` / 方法包 `M` | 泛型函数所在包 `G` | 外层类型 `W` | 签名 | 借用 | 契约 | 效果 | 取值（双端） |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `(A, A, A)` 同包 | `G = A`（#23 `S02`、#31 `T25`） | 直接 `P` / 泛型 `W<T>` / `dyn My` | #22 `R03`/`R04`/`S01`/`S04`/`S05`/`c2.jni R04`/`gen_cov` | #23 `s02_borrow` | #31 `aaa_contract` | #31 `aaa_eff`（`E0801`） | #23 `S02`（`5`）、#31 `T25`（`35`，锁 `V4`） |
| `(B, A, A)` 依赖包内盖章 | `G = B`（#29 `baa_val_contract` `g<T: My>`）、`G = A`（#29 `T42` `dep.c2.h`） | 直接 `P` / `H` / `String` 视图 | #29 `baa_sig`（`E0511`） | #29 `T01`/`T04`/`T40`/`T42`（锁 `V6`） | #29 `baa_val_contract` | #29 `T39`（`E0801`） | #29 `baa_val_contract`（`11`） |
| `(B, B, A)` 跨包盖章 | `G = B`（#24 `x1`～`x4`/`xAdv`）、`G = A`（#24 `xSameTrait` `dep_call`） | 直接 `P` / 含 `Vec` / `dyn My` | #24 `x1`～`x5`/`r04x` | #24 `x3`/`x4`、#32 `bba` | #25 `D350`（`h02`/`h02b`） | #27 `eff_chain`、#32 `bba` | #24 `x1`～`x4`/`xAdv`/`xSameTrait` |
| `(C, B, A)` 三包链 | `G = C`（#32 `cba` `g<T: My>`） | 直接 `P` 含 `String` | #32 `cba` | #32 `cba` | #32 `cba` | #32 `cba` | #32 `cba`（`87`） |
| `(A, B, A)` | — | — | 无环包图 + `R03 §1.5` `E0513` 下不可达 | — | — | — | — |

#### 表 B：`==` / `Eq` 专项五元组 `(类型可见性, 入口包 E, 泛型函数包 G, 外层类型 W)` 覆盖表（Q5 = A 新增规划）

| 类型与 `==` 定义位置 | 入口包 `E` | 泛型函数所在包 `G` | 外层类型包装 `W` | Q5 = A 预期行为 | 计划常驻用例（`canonical_module_tests.ts`） |
| :--- | :--- | :--- | :--- | :--- | :--- |
| 私有类型（无 `.jni`）+ 私有 `@operator("==")` | `E = 本包` | `G = std`（`std.slice.contains` / `starts_with`） | `[2]P` / `[]P`；字段含 `Vec<i64>` | `check` 0 + 双端走私有 `==`（H3 根治） | **#33**（`U06`/`U41`/`U42`/`U47`） |
| 私有类型（无 `.jni`）+ 私有 `@operator("==")` | `E = app` | `G = dep`（`dep.eqv<T: Eq>`） | 直接 `L` / 含 `Vec<i64>` / 外层 `struct Q { l: L }` | `check` 0 + 双端走私有 `==`（H3 根治） | **#33**（`U07`/`U38`/`U43`） |
| 对外 `pub struct P`（有 `.jni`）+ **仅 `.jn`** 写 `@operator("==")` 或私有 trait `@operator("==")` 或私有别名目标 | `E = 本模块` / `同包` / `app` | 任意（`std` / `dep` / `app`） | 直接 `P` / `struct Q` / `enum Q` / `P?` | **`E0115`**（Q8 拦截） | **#30**（`T47`/`T15`/`U01` 拒）+ **#33**（`U48`/`U50`/私有 trait/别名绕过） |
| 对外 `pub struct P`（有 `.jni`）+ **`.jni` 声明** `@operator("==")` | `E = app`（同时 `dep` 内也调） | `G = dep`、`G = app`、`G = std`（`contains`） | 直接 `P` / `struct Q { p: P }` / `enum Q { A(P), B }` / `P?` / `[1]P` / `(P, i64)` | `check` 0 + 全部包与外层双端统一走该唯一 `==` | **#30**（蓝图声明版 `U01`/`U31`/`U33`/`U34`/`U36`/`U48` 双端全覆） |
| 对外 `pub struct W<T>` + `.jn` 写 `impl Eq for W<K>` / `impl W<K> { @operator("==") }`（`K` 私有） | `E = app`（含双依赖 `dep1.W` vs `dep2.W`） | `G = app`（`<T: Eq>` / `<T: Hash>`） | 直接 `W<i64>` / 外层 `struct Outer { w: W<i64> }` / `const {}` | `dep1.W<i64>` 报 **`E0339`** / **`E0515`**；`dep2.W<i64>` 仍双端通过（`R03 IT-8`） | **#34**（`it8_impl_eq` / `it8_op_eq` / `it8_alias` / `it8_two_deps`） |

### 17.8 `impact-predict`、重放与撤回变异规划

- **`impact-predict`**：沿用本日志 §7 既有 ```json impact-predict 代码块，本轮不新增条目（实测全仓 `library/` 与 `compiler/tests/spec_corpus/` 零受 Q5 = A 影响的既有语料文件）。
- **编码期必跑重放清单（合计 824 格）**：本单 **291 格**（`run_probes.mjs compiler`，除只读 `cases.jnp` 尚未同步的 Q5 = A 12 格预期差异外 0 不符）+ **跨包 5 格**（`run_xpkg.mjs compiler`）+ **D494（258）/ D495（141）/ D496（129）**。
- **导出副本撤回变异规划**：
  - **`K1`（C99 相等函数不按包分缓存）**：**不适用**（按 Q5 = A 做减法，该按包缓存逻辑已彻底删除）；
  - **新增 5 刀必杀变异**：
    1. `M-Q5-E0115`（`blueprint_signature.ts` 移除固有 `@operator("==")` 的 Q8 `E0115` → #30/#33 `U50`/`T47`/`U48` 变红）；
    2. `M-Q5-PrivTraitEq`（`blueprint_signature.ts` 跳过 `.jn` 私有 trait `@operator("==")` 的 Q8 `E0115` → #33 私有 trait 绕过反例变红）；
    3. `M-Q5-JrtEq`（`runtime/jrt.ts#eq` 恢复向 `selectDef("==#2")` 传 `hint` 按调用方过滤 → #33 `U06`/`U42`/`U47` `jrt` 变红）；
    4. `M-Q5-C99Eq`（`mono.ts` 恢复对 `==` 按 `callerModKey` 过滤 → #33 `U06`/`U07`/`U38`/`U47` C99 变红）；
    5. `M-IT8-ExtView`（`decl_index.ts` 不合入 `hiddenExplicitEqDeclKeys` → #34 `W<K>` 下游 `W<i64> == W<i64>` 漏报 `E0339` 变红）；
  - **防退化抽检**：保留验证 `V4`、`V6` 与普通方法/非 `==` 算符 Q3 = A 回归全绿。

### 17.9 返工 5 确认项（SOP §4.2 两节口径）

## 待用户裁定项

无。

（用户决策 Q5 已拍板选 A，明确 `@operator("==")` 与 `impl Eq` 同等纳入 Q8 `E0115`、仅删除 `==` 与派生 `Eq` 的按调用方过滤、保留普通方法 Q3 = A 过滤、本单内修 `R03 IT-8` `W<K>` 回退，并将提供者多处推算结构债留给手动单 `T-20261219-front-r2a-post-provider-debt-design`；无残余规范空白或方案取舍。）

## 请验收线确认项

1. **只读 `cases.jnp` 中 12 格旧冻标的 Q5 = A 重放口径**：
   - 依据：用户决策 Q5 = A 明确“对外类型的 `==` 必须写进蓝图，只写在 `.jn` 报 `E0115`”；`cases.jnp` 中 `T15`、`T47`、`U01`、`U02`、`U31`、`U33`、`U34`、`U36`、`U46`、`U48`、`U50`、`U51` 共 12 格均为对外 `pub struct P` 仅在 `.jn` 写 `@operator("==")`，按 Q5 = A 均转为报 `E0115`（`U46` 为 `E0115,E0339`）。
   - 编码期绝不修改只读 `cases.jnp`，拟按“291 格中上述 12 格为 Q5 = A 预期差异（实测均报 `E0115`），其余 279 格（含 H3 全部 7 格 `U06`/`U07`/`U38`/`U41`/`U42`/`U43`/`U47`）0 不符”汇报，并由验收线在验收时同步 `cases.jnp` 冻标；同时在 `canonical_module_tests.ts` #30 中补齐“蓝图声明 `@operator("==")` 版”双端正例。请核对线确认。
2. **`.jn` 私有 trait 含 `@operator("==")` 对对外类型实现一并纳入 Q8 `E0115`**：
   - 依据：`R03 §1.2` 明文“经 `trait` 默认体织入的 `@operator("==")` 同样等价”于 `impl Eq`；若只拦固有 `impl` 而不拦 `.jn` 私有 trait（如 `trait PrivEq { @operator("==") ... }; impl PrivEq for P {}`），则对外类型 `P` 仍可绕过 Q5 = A 在 `.jn` 悄悄定义 `==`。将其一并纳入 `blueprint_signature.ts` Q8 `E0115` 与 `R05 §1` 文字可彻底封口。请核对线确认。
3. **`K1` 撤回变异不适用说明**：
   - 依据：提示词 #4 明确“撤回变异 `K1` 须变红（若该缓存随方案删除则不适用）”。按 Q5 = A 做减法后，`c99/emit_decl.ts#ensureEqFn` 的按包缓存 `::pkg@${pkgTag}` 将整体删除，`K1` 不再适用，拟改为执行 §17.8 的 5 刀新变异（`M-Q5-E0115`/`M-Q5-PrivTraitEq`/`M-Q5-JrtEq`/`M-Q5-C99Eq`/`M-IT8-ExtView`）。请核对线确认。
4. **`R03 IT-8` 仅保留 `hiddenExplicitEqDeclKeys`（不顺带扩改 `explicitDebug`）**：
   - 依据：决策 Q5 明确点名修复 `impl Eq for W<K>` 下游 `W<i64>` 回退（`R03 IT-8`）。`bounds.ts:707` 的 `explicitDebug` 虽有同类模式（`impl Debug for W<K>`），为严格守住本单范围与减法原则，默认本单只落 `hiddenExplicitEqDeclKeys`（不扩改 `explicitDebug`）；若核对线希望按 SOP §4.3 同触点一并带上 `hiddenExplicitDebugDeclKeys`（约 +8 行 + 1 用例），请在核对补充中指明，否则保持只修 `explicitEq` 并登记留后续单。请核对线确认。

---

## 18. 返工 5 实施与提交态实测记录（2026-12-19，代码最终提交 `1b11f0ee5`）

> 本节落实用户决策 Q5 = A 与第 0 步核对补充 #1～#10 全部 10 项工程/验证要求，所有改动均为根本解决、零临时补丁；以下全部数字均为提交 `1b11f0ee5` 实测。

### 18.1 代码、规范与回归改动清单（`1b11f0ee5`，13 个文件）

1. **Q5 = A：`@operator("==")` 纳入 Q8 `E0115`（`compiler/src/frontend/blueprint_signature.ts`）**：
   - 复用单一真值源 `core/operator_attr.ownOperatorOf` 导出 `hasOpEqAttr`、`collectImPrivateDecls`、`typeMentionsPrivateDecl`（供 `canonical_merge.ts` 共用，杜绝两套判定）。
   - **路径 A（固有 `impl`）**：展开局部与全局类型别名后，宿主为对外可见用户名义类型（不含 `.jn` 私有类型与内建基础类型）且 2 参 `@operator("==")` 未出现在 `bpFns` 时报 `E0115`；配对 trait `impl` 覆写 trait 已声明默认体方法（核对补充 #6）不走路径 A，不误报 `E0115`。
   - **路径 B（`.jn` 私有 Trait）**：`.jn` 私有 trait 声明了 2 参 `@operator("==")`（或其 `impl` 块含 2 参 `@operator("==")`）且目标为对外可见用户名义类型时报 `E0115`；不含 `==` 的私有 trait 照旧豁免；内建目标（如 `impl PrivEq for i64 {}`，核对补充 #2）不新增 `E0115`。
2. **做减法：移除 `==` 与派生 `Eq` 的按调用方包过滤（保留普通方法与非 `==` 算符的 Q3 = A 过滤）**：
   - `compiler/src/backend/lower/mono.ts`：删除 `recordDerivedTrait` 的 `callerModKey` 参数及全部递归透传；`resolveAndEnqueueOperator` 对 `op === "=="` 置 `effCallerModKey = undefined` 与 `isPrivInh = false`，统一写入 `baseOpKey`（同时保留 `opCall` 精确键）；对 `op !== "=="` 保持 Q3 = A `callerModKey` 过滤与 `|priv|<modKey>` 隔离。
   - `compiler/src/backend/c99/emit_decl.ts`：删除 `ensureEqFn` 的 `hasPrivEq`/`pkgTag`/`::pkg@${pkgTag}` 按包拆分缓存（恢复 `cacheKey = desc.key`），移除未使用的 `splitPkgModKey` 导入；`tryFindMonoOperator` 保留 `opCall` 精确键查表后回落 `ctx.mono.operatorFns.get(key)`（`baseOpKey`，核对补充 #9），非 `==` 算符仍扫描 `|priv|`。
   - `compiler/runtime/jrt.ts`：`eq` 删除 `recHint` 及全部 3 处递归透传，对 `==#2` 仅保留显式 `hint.traitKey !== undefined` 提示、剥离仅带调用方 `modKey` 的过滤；移除 `call` → `builtin("eq")` 的 `hint` 透传；完整保留 `selectDef` 对普通方法与非 `==` 算符的 Q3 = A 过滤。
3. **`R03 IT-8` 回退修复与 `develop` 基线实测（核对补充 #5/#7/#8）**：
   - **`develop` 基线实测（核对补充 #7）**：在 `git archive develop` 导出副本上构造跨包 `dep/bx.jni`（`pub struct W<T> { pub v: T }`）+ `dep/bx.jn`（`struct K { x: i64 }; impl Debug for W<K> { ... }`）+ `app/main.jn`（`fn need_dbg<T: Debug>(x: T) -> void {}` 传 `W<i64>`）：
     - `develop` 基线实测：报 `E0515_TRAIT_BOUND_UNSATISFIED`（2 条诊断，`rc=1`）；
     - 本单返工前提交 `1ee90155d` 实测：0 诊断（`rc=0`）；
     - 确认 `impl Debug for W<K>` 与 `impl Eq for W<K>` 同属本单剥离 `.jn` 私有 `impl` 引入的同类回退，按 SOP §4.3 一并纳入本单根本修复。
   - `compiler/src/core/ast.ts` & `compiler/tests/core/typed_core_tests.ts`：为 `ModuleFile` 增设 `hiddenExplicitEqDeclKeys?: readonly string[]` 与 `hiddenExplicitDebugDeclKeys?: readonly string[]` 并登记至 `NON_CHILD_KEYS`（无新增模块级可变状态）。
   - `compiler/src/module/canonical_merge.ts`：`buildCanonicalModule` 仅为 `externalView` 收集 **Q8 豁免目标**（与 `blueprint_signature.ts` 共用 `collectImPrivateDecls`、`hasOpEqAttr`、`typeMentionsPrivateDecl`，`isExemptByPrivType === true` 时才记录，已报 `E0115` 的对外目标不收，彻底消除额外 `E0339` 叠报，核对补充 #5）的显式 `Eq`/`@operator("==")` 与 `Debug` 目标名义头 `declKey`，不泄露任何 `.jn` 私有 AST 节点。
   - `compiler/src/verify/decl_check/decl_index.ts`：在 `buildIndex` 中合入 `f.hiddenExplicitEqDeclKeys` 至 `idx.explicitEq`、合入 `f.hiddenExplicitDebugDeclKeys` 至 `idx.explicitDebug`（统一经 `unameOfKey(dk)` 映射，防双依赖同名 `W` 串台）。
   - `compiler/src/sema/const_eval.ts`：`buildConstIntIndex` 对 `!isExtraPriv` 文件合入 `file.hiddenExplicitEqDeclKeys`（`unameOfKey(dk)` 与 `dk`），并给原有 `explicitEqTypes.add` 加 `!isExtraPriv` 保护与 `ownOperatorOf(m) === "=="` 统一解码，使 `externalView` 成为 `decl_index` 与 `const_eval` 的单一真值源。
4. **规范正文同步（核对补充 #3）**：
   - `docs/design/specs/reference/03_traits_and_generics.md` §1.2（相等比较桥接）：补写对外可见名义类型 2 参 `@operator("==")` 与 `impl Eq` 同等纳入 `R05 §1` `E0115` 及全程序唯一提供者语义。
   - `docs/design/specs/reference/05_modules_blueprints_and_stdlib_surface.md` §1 Q8 与 `docs/design/specs/reference/15_diagnostics_registry.md` `E0115` 行：在“不含 `.jn` 模块私有 Trait”与“实现 `.jn` 私有 Trait 的 `impl` 仍留在 `.jn`”等原句处直接加上“含 2 参 `@operator("==")` 且目标为对外可见名义类型的私有 Trait 除外”例外，消除句间自相矛盾。
5. **常驻回归锁（`compiler/tests/sema/canonical_module_tests.ts`，32 → 34 项全绿）**：
   - 更新 **#30**：`t47_e0115` 断言双入口仅报 `["E0115"]`（锁 `M-Q5-E0115` 与 `M-IT8-ExemptOnly`）；蓝图声明版 `bp_eq_global` 双端实跑 127 覆盖 `dep`/`app`/`std.contains`/`Q`/`E`/`P?`/`(P,i64)`/`[1]P`；新增 `unpaired_same_pkg_eq`（核对补充 #9：无 `.jni` 模块给同包对外类型写私有 `==`、同包另一模块比较，双端通过）。
   - 新增 **#33**：H3 7 格双端（`h3_std` 覆 `U06`/`U41`/`U42`/`U47` 得 `7`、`h3_xpkg` 覆 `U07`/`U38`/`U43` 得 `7`）+ Q8 路径 A/B 边界（`u50` `E0115`、`alias_bypass` `E0115`、`priv_trait_eq` `E0115`、`priv_trait_i64` 不含 `E0115`〔核对补充 #2〕、`paired_trait_override` 双端 `1`〔核对补充 #6〕）。
   - 新增 **#34**：`R03 IT-8` 全覆盖（`it8_impl_eq` 下游 `E0339`/`E0515` + 依赖本包 `W<K>` 双端 `1`、`it8_op_eq` `E0339`、`it8_alias` `E0339`、`it8_priv_tr` `E0339`、`it8_same_pkg` `E0339`、`it8_const_eval` + `buildConstIntIndex` 断言〔锁 `M-IT8-ConstEval`〕、`it8_two_deps` 双依赖 `W` 不串台双端 `1`、`it8_debug` `E0515`〔核对补充 #7〕）。

### 18.2 `mono.ts` 写键 ↔ `c99/emit_decl.ts` 读键对照表（核对补充 #9）

| 场景 | `mono.ts#resolveAndEnqueueOperator` 写入键 | `c99/emit_decl.ts#tryFindMonoOperator` 读取与回落路径 |
| :--- | :--- | :--- |
| 固有 `==`（含蓝图 `pub`/`pkg`、私有类型或无 `.jni` 同包私有 `==`），带 `opCall = { traitDeclKey: null, implModKey }` | `specOpKey = ${base}\|inh\|${implModKey}` + `${base}\|inh` + **`baseOpKey` (`${concreteSelf}\|==\|2`)**（`isPrivInh = false`，绝不写 `\|priv\|`） | ① 命中 `${base}\|inh\|${implModKey}` → ② `${base}\|inh` → ③ 兜底命中 **`baseOpKey`** |
| 固有 `==`，无 `opCall`（泛型 `T: Eq`、`std.slice.contains`、`recordDerivedTrait("Eq")`） | `specOpKey === baseOpKey` (`${concreteSelf}\|==\|2`) | 直接命中 **`baseOpKey`**（零调用方包过滤） |
| Trait `==`（如 `impl Df for P {}`），带 `opCall = { traitDeclKey: tk }` 或无 `opCall` | `${base}\|${tk}` + **`baseOpKey`** | 带 `opCall` 命中 `${base}\|${tk}`，否则兜底命中 **`baseOpKey`** |
| 非 `==` 算符（`+`/`-`/`[]` 等）公开 / Trait | `${base}\|inh\|${mod}` / `${base}\|${tk}` + `baseOpKey` | 按 `opCall` 命中或回落 `baseOpKey` |
| 非 `==` 算符模块私有固有实现（Q3 = A 保留） | 仅写 `specOpKey` 与 **`${base}\|priv\|${cand.modKey}`**（绝不污染 `baseOpKey`） | 带 `opCall` 查 `\|inh\|${mod}` / `\|priv\|${mod}`；无 `opCall` 仅在 `inherentMethodCoversTraitImpl(inst.implModKey, vis, callerModKey)` 为真时命中 `\|priv\|` |

### 18.3 全仓影响面扫描口径补记（核对补充 #10）

- 扫描目录与规模：`library/`、`compiler/`、`docs/`、`benchmarks/`、`formal/` 共 5 个目录、1605 对配对 `.jni`/`.jn` 文件；全仓 `.jn` 单侧写 `@operator("==")` 的仅 `compiler/tests/spec_corpus/E0801/E0801-N14/` 与 `E0801-P4/`，二者目标均为 `.jn` 私有结构体 `struct V`（Q5 = A 豁免）；主控 `impact_scan` 实测预测外变更 **0**。

### 18.4 提交态实测结果（基于代码最终提交 `1b11f0ee5`）

1. **主控统一自检（`node tools/orchestrator.ts verify`）**：✅ **通过**（提交 `1b11f0ee`，耗时 `1141.3s`，已由主控入账）：
   - `preflight`：通过（跳过第 2 项三件套闭环，留待 `PREFLIGHT` 核对）
   - `[PASS] 6 impact_scan 预测比对`：0 预测外变更
   - `[PASS] 8 patch_census 自动实跑`：`S=108 F=45 T=7 R=213 W=173 K=40(+1) G=13`
   - `[SKIP] 9 formal_check`：未触及 `formal/` 触发路径，跳过
   - `regress`：**52 / 52**
   - `regress --catalog`：**一致**
2. **专项单测与守卫**：
   - `npx tsc --noEmit`：0 错误
   - `typed_core_tests.ts`：**22 / 22** 通过
   - `canonical_module_tests.ts`：**34 / 34** 通过
   - `state_guard.ts`：27/27 自检通过，`src` 9/9，`runtime` 0/0
   - `lower_import_guard.ts`：159 文件 0 违例，47/47 自检通过
3. **全部 824 格留出探针实测重放（只读 `cases.jnp` 未改动，核对补充 #1）**：
   - **本单 291 格（`run_probes.mjs compiler`）**：除 Q5 = A 预期的 **20 格**外，**其余 271 格 0 处不符**；其中 **H3 全部 7 格**（`U06`、`U07`、`U38`、`U41`、`U42`、`U43`、`U47`）全部 `check=0 诊断 jrt=ok c99=ok` 双端通过。20 格 Q5 = A 预期差异逐格实测码如下：
     - 报 `E0115`（18 格，零额外 `E0339`）：`T15` (`E0115`)、`T47` (`E0115`)、`U01` (`E0115`)、`U02` (`E0115`)、`U03` (`E0115`)、`U04` (`E0115`)、`U08` (`E0115`)、`U29` (`E0115`)、`U31` (`E0115`)、`U32` (`E0115`)、`U33` (`E0115`)、`U34` (`E0115`)、`U35` (`E0115`)、`U36` (`E0115`)、`U45` (`E0115`)、`U48` (`E0115`)、`U50` (`E0115`)、`U51` (`KNOWN`，实测 `E0115`)；
     - 报 `E0115,E0339`（2 格，字段含 `Vec` 无法自动合成 `Eq`）：`U44` (`E0115,E0339`)、`U46` (`KNOWN`，实测 `E0115,E0339`)。
   - **跨包 5 格（`run_xpkg.mjs compiler`）**：**5 / 5 全部通过**（`X01_expl`/`X02_empty`/`X03_own_expl`/`X04_own_empty` 均 `0/0/0`，`X05_call` `check=1 E0339`）。
   - **D494（258 格）**：**合计 258 格，不符 0**。
   - **D495（141 格）**：**合计 141 格，不符 0**。
   - **D496（129 格）**：**合计 129 格，不符 0**。
4. **导出副本撤回变异实测（`git archive 1b11f0ee5`，7 / 7 全部击杀，`K1` 不适用，核对补充 #4）**：
   - `K1`（C99 相等函数按包分缓存）：**不适用**（按 Q5 = A 做减法，`::pkg@` 缓存拆分代码已整段删除）。
   - `M-Q5-E0115`（撤销 `blueprint_signature.ts` 路径 A）：**KILLED**（`canonical_module_tests` #30 `t47_e0115` `actual: []` vs `expected: ['E0115']`）。
   - `M-Q5-PrivTraitEq`（撤销 `blueprint_signature.ts` 路径 B）：**KILLED**（`canonical_module_tests` #33 `priv_trait_eq` `actual: []` vs `expected: ['E0115']`）。
   - `M-Q5-JrtEq`（`jrt.ts#eq` 恢复对 `==#2` 传原始 `hint`）：**KILLED**（`canonical_module_tests` #33 `h3_std` `jrt` 报 `illtyped: jrt：跨族比较 vec == vec`）。
   - `M-Q5-C99Eq`（将 `mono.ts` 退回返工前 `1ee90155d`）：**KILLED**（`canonical_module_tests` #33 `h3_std` C99 输出 `0` vs 期望 `7`）。
   - `M-IT8-ExtView`（撤销 `canonical_merge.ts` 在 `externalView` 上附加 `hiddenExplicitEqDeclKeys`/`hiddenExplicitDebugDeclKeys`）：**KILLED**（`canonical_module_tests` #34 `it8_impl_eq` 漏报 `E0339`）。
   - `M-IT8-ConstEval`（撤销 `const_eval.ts` 合入 `hiddenExplicitEqDeclKeys`）：**KILLED**（`canonical_module_tests` #34 ④ `buildConstIntIndex` 断言失败）。
   - `M-IT8-ExemptOnly`（撤销 `canonical_merge.ts` 的 `if (!isExemptByPrivType) return;` 放宽回全收）：**KILLED**（`canonical_module_tests` #30 `t47_e0115` 多报 `E0339` 失败）。

---

## 需留意事项（告知）

1. **返工 5（Q5 = A + `R03 IT-8` 回退修复）已完成并经主控 `verify` 通过（代码提交 `1b11f0ee5`）**：全部 10 项第 0 步核对补充已逐条落实；`D350`/`D513`/`D515`/`D524` 台账已追加返工 5 轨迹，最终关闭留待独立验收线确认。
2. **只读 `cases.jnp` 20 格旧冻标留待验收线按 Q5 = A 同步**：`T15`/`T47`/`U01`–`U04`/`U08`/`U29`/`U31`–`U36`/`U44`–`U46`/`U48`/`U50`/`U51` 均已按 Q5 = A 实测报 `E0115`（其中 `U44`/`U46` 报 `E0115,E0339`，其余 18 格纯 `E0115`），其余 271 格（含 H3 7 格 `U06`/`U07`/`U38`/`U41`/`U42`/`U43`/`U47`）及跨包 5 格 + D494/D495/D496 全部 0 不符。
3. **核对补充 #7 `impl Debug for W<K>` 经 `develop` 基线实测确认为同类回退并已同源修复**：`develop` 报 `E0515`（`rc=1`），返工前 `1ee90155d` 为 0 诊断（`rc=0`）；现经 `externalView.hiddenExplicitDebugDeclKeys` + `decl_index.ts` 恢复报 `E0515` 并入驻 `canonical_module_tests.ts` #34 ⑥。
4. **提供者多处推算结构债不在本单扩改**：按用户决策 Q5 说明留给手动单 `T-20261219-front-r2a-post-provider-debt-design`。

## 流程摩擦

无。
