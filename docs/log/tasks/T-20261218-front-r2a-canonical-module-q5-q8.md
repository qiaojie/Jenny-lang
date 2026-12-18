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

逐项核对基线 `checkModuleReport(bpAst, [], ...)` 对纯 `.jni` 执行的全部检查项目，并明确每一项在新架构下的**唯一负责处**：

| # | 基线纯 `.jni` 遍检查项 | 覆盖的 AST 消费点与诊断码 | 新架构唯一归宿 |
| :-: | :--- | :--- | :--- |
| **1** | 蓝图禁止 `@spin if` / `const {}`（`checkSpinIfInBlueprint`） | `.jni` 顶层与表达式位 `@spin if` / `const {}`（`E0105_JNI_PARSE_ERROR`） | Phase 1a / `check_file.ts` 纯 `.jni` 解析前哨（不变） |
| **2** | 蓝图禁无修饰符顶层声明（`checkPrivateInBlueprint`） | `.jni` 8 类顶层声明（`E0118`） | `check_file.ts` / `sema/check.ts` 对原始 `bpFile`（不变） |
| **3** | 蓝图禁用类型 / 良构 / 特性门禁 / GC 禁令 | `Option`/`Result`（`E0107`）、`E0304`/`W0304`、`E0109`、`E0520` | `check_file.ts:454-458` 对原始 `bpFile`（不变） |
| **4** | **纯 `.jni` 独立名字解析**（`resolveModule(bpCore, [], loadedBp, pureBpScope)`） | `.jni` 全部类型位、导入位、契约/常量/不变式/默认体标识符位（`E0347`、`E0316`、`E0317`、`E0318`、`E0350`；含 `badImports` 记入 `erroredTypes` 修复 `J81`） | **Phase 1b `buildGlobalDeclTable`（纯 `.jni` 作用域）** + 无包图 `synthCanonical` 同源执行；**统一单点产出 `bpResolveDiagnostics` 与 `bpErroredTypes`** |
| **5** | **纯 `.jni` 完整声明与成员隔离检查**（`checkDeclRulesWithIndex(bpClone, externalBpDecls, ...)`） | **全部 `.jni` 表达式与声明消费点**：<br>① 函数/方法 `requires`/`ensures` 契约（私有方法 `J01`/`K01_jni`/`K11`、私有关联常量 `J02`、私有关联函数 `J03`、私有 trait 方法 `N01` → `E0339`）；<br>② 顶层 `pub const` / `pub static` / `impl` `pub const` 初值（`K05` → `E0339`）；<br>③ 结构体 `invariant`（`K06` → `E0339`）；<br>④ 结构体字段默认值（`N02` → `E0339`）；<br>⑤ `trait` 默认方法体（`K07` → `E0339`）；<br>⑥ `@operator` 算符解析、`TypeArray.lenExpr`、`TypeConstArg`、固有关联类型投影 `Self.It`/`P.It`（`K08`）；<br>⑦ `impl` 目标模式合法性（`D12`/`J06` → `E0516`）；<br>⑧ **`.jni` 侧 `impl Trait for T` 方法与关联类型完整性**（`E06`/`E06_jni`/`E11`/`J41`/`A04` → `E0511`） | **新架构不变量 B**：在 `sema/check.ts#checkModuleReport` 检查配对入口时，于 **`cloneCoreFile(bpCore)` 隔离副本**上运行唯一一次纯 `.jni` `checkDeclRulesWithIndex`（见 §12.3） |
| **6** | **下游模块只看依赖的纯 `.jni` 接口** | 下游模块访问依赖模块类型的关联常量（`N04`）、私有固有方法（`K04` / `D524`）、私有关联函数（`N03` / `D524`）、私有 trait impl、私有算符 → `E0339` | **新架构不变量 A**：`sema/check.ts` 与 `stamp_package.ts#scopeForPkg` 对有配对 `.jni` 的依赖模块，向其他模块暴露的 `externalDecls`/`loadedModules`/`scope` **一律为纯 `.jni` `bpFile`**（见 §12.3） |
| **7** | 配对合并后的完整语义、覆写签名、里氏契约、借用、效果、纯度与代码生成 | `.jn` 函数体、`.jn` 对 trait 默认方法的覆写签名与契约（**G1**：`L01`～`L05`/`L09`/`L10`/`M01b`/`L13` → `E0511`；`L06`/`J43` 合法通过）、借用检查（`checkOwnership`）、效果推导（`inferEffects`）、规约纯度（`checkSpecPurity`）、`jrt`/`C99` 代码生成 | **`CanonicalModule.core` 唯一权威主遍**（删除 `bpDeclaredFnNames`，彻底解耦完整性检查与覆写签名检查） |

### 12.3 架构方案选型与核心设计（方案一 vs 方案二对比）

决策单 Q2 给出两条可选路线：
- **备选方案二（成员来源标记 + 查表过滤）**：给合入 `CanonicalModule.core` 的 `.jn` 私有方法/关联函数/关联常量/固有关联类型/私有 trait impl/私有算符打来源标记，并在 `decl_check` 内维护动态开关 `inBlueprintExpr`、在 `decl_index.ts`/`member_access.ts`/`synth.ts`/`check.ts`/`ctfe.ts`/`bounds.ts`/`call_sig.ts`/`decl_rules.ts` 等 8 个文件、15+ 张查表入口逐一过滤。**缺点**：触点高度分散、极易遗漏新表达式位（如数组长度表达式、字段默认值、算符、`old(...)` 内调用）或某张索引表，存在第三轮同类漏报风险，且在 `decl_check` 中引入大量条件分支补丁。
- **选定方案一（两项正交不变量：纯 `.jni` 隔离自足检查遍 + 下游纯 `.jni` 暴露边界）**：
  - **架构不变量 A（下游隔离边界，根治 `N04` 并自然覆盖 `D524`）**：
    - 忠实执行总计划 §2.1“任何模块看依赖模块时只看依赖模块的纯 `.jni` 蓝图，绝看不到 `b.jn` 的任何私有声明”；
    - 在 `compiler/src/sema/check.ts`（`externalDecls`、`loadedModules`、依赖定型 `depSubMods`/`depLoaded`、补齐遍 `subMods`/`loaded`）与 `compiler/src/resolve/stamp_package.ts#scopeForPkg` 中，凡模块存在配对 `.jni` 蓝图（`m.bpFile != null`，对应 `pkg.globalDeclTable.modules.get(m.pkgModKey).bpFile`），对外暴露给其他模块做名字解析与 `DeclIndex` 构建的文件**一律取其纯 `.jni` `bpFile`**，仅无 `.jni` 模块才回退 `coreOf(m.file)`；
    - 需要依赖实现体的 3 个受控通道保持清晰分离且不泄漏进 `DeclIndex`：① 依赖模块自身 `FlowImpl`/`dropFacts`/`EffectReport` 与 `checkPackageImplOverlap` 仍消费 `dep.canonical.core`；② 跨模块 CTFE 仍经独立隔离的 `constFnImplFiles`；③ `jrt`/`C99` 代码生成仍消费 `prep.coreFiles`（即 `canonical.core`，确保 `J43` 等 `.jn` 覆写运行期生效）。
    - **静默影响面核实**：静态扫描全仓 `compiler/tests/`、`library/`、`benchmarks/`、`docs/tests/` 共 **1,164 对**配对 `.jn`/`.jni` 文件，跨模块引用依赖 `.jn` 私有固有方法/关联函数/关联常量的命中数为 **0**。
  - **架构不变量 B（本模块 `.jni` 自足隔离遍，统一根治 F1 + F4 + G2 并消灭未来同类漏报）**：
    - 在 `compiler/src/sema/check.ts#checkModuleReport` 中，当当前检查的是配对模块（`activeCanonical !== undefined && bpSourceCore !== null` 且 `.jni` 自身无词法/语法阻断错误）时，在 `canonical.core` 主遍之前执行单点函数 `checkBlueprintSelfContained`：
      1. 对纯 `.jni` `bpSourceCore` 执行轻量纯结构深拷贝 `cloneCoreForSelfCheck(bpSourceCore)`：复制全部 AST 子树，保留 `span`/`declKey`/`declSegs`/`projTrait`/`pkgId`/`pkgModKey`，**剥除 `ty`/`coerce`/`inst`/`iterFn`/`itemTy`/`secondTy`/`binderTy`/`ext`/`constVal`**（绝对不写回 `phase1Table`/`GlobalDeclTable` 的 `bpFile`，且与 `canonical.core` 零共享表达式对象，绝不触发 `E36` `ty_audit` 写入冲突、绝不重复追加 `coerce`、绝不把 `canonical.core` 的 `inst.callee` 污染为无体 `.jni` `FnDecl`）；
      2. 在 `bpClone` 上运行 `resolveModule(bpClone, [], loadedBpModules, pureBpScope, false)` 与 `checkDeclRulesWithIndex(bpClone, externalBpDecls, fileStem, bpRes.diagnostics, bpRes.declRefs, pkgLabels, [bpClone, ...externalBpDecls], allowVnext, entryImplFilter, effectivePtrBytes, constFnImplFiles)`（其中 `constFnImplFiles` 仍允许 `.jni` `pub const K = pub_const_fn(1)` 做 CTFE 求值，而 `K05` 的 `P.C` 在 `checkExpr` 查 `idx.implConsts`/`idx.constDecls` 时绝不看 `constPrivateConsts`，必报 `E0339`）；
      3. 将 `bpSelfCheckDiags` 并入主遍诊断与 `preFiltered`（按 `code@resolve(file):startLine:startCol` 去重，保证从 `.jn` 与 `.jni` 双入口 100% 一致，且阻断错误态误抛 `TyCoverageError`）。
    - **为什么能一次终结 F1/F4/G2 复发**：`bpClone` 物理上完全不包含任何 `.jn` 声明、`.jn` 导入或 `.jn` 私有成员，且直接复用完整的 `resolveModule` + `checkDeclRulesWithIndex`——任何位于 `.jni` 内的契约、公开常量/静态变量初值、结构体不变式、字段默认值、trait 默认体、算符、关联类型投影、impl 目标与 trait impl 完整性，**无需任何特殊过滤分支即 100% 自动隔离**。
  - **G1 根治（完整性与覆写签名彻底解耦）**：
    - 彻底删除 `CoreImplDecl.bpDeclaredFnNames`（及其在 `core/ast.ts` `NON_CHILD_KEYS`、`canonical_merge.ts`、`typed_core_tests.ts` 中的全部痕迹）；
    - 恢复 `compiler/src/verify/decl_check/decl_rules.ts#checkTraitImpl` 为最纯净的单次查找：
      - `.jni` 侧的方法完整性（`E06`/`E06_jni`/`E11`/`J41`）已由架构不变量 B（纯 `.jni` 遍）100% 保证；
      - `canonical.core` 主遍的 `checkTraitImpl` 对 `d.members` 中所有实际存在的方法（无论 `.jni` 是否显式列出、无论 trait 是否有默认体或 `@builtin(builtin_default)`）一律执行 `sigCompat` 与里氏契约检查（`E0507`/`E0508`），**彻底根治 G1**（`L01`～`L05`、`L09`、`L10`、`M01b`、`L13` 全报 `E0511`，`L06`/`J43` 合法通过）。
  - **G3 根治（消除 `J07` 与 `J81` 叠报）**：
    - **`J07`（trait 实参含 `.jni` 未声明类型不叠报 `E0317`）**：在 `canonical_merge.ts` 中分别计算 `bpForTypeUnresolved = typeExprHasTypeName(it.forType ?? it.target, bpErroredTypes)`（控制 `E0516`，保持 `D12`/`J06` 报 `E0347,E0516`）与 `bpHeadUnresolved = bpForTypeUnresolved || (it.forType !== null && typeExprHasTypeName(it.target, bpErroredTypes))`（写入 `CoreImplDecl.bpHeadUnresolved?: true`，入 `NON_CHILD_KEYS`）；`decl_rules.ts:660` 在 `d.bpTargetUnresolved !== true && d.bpHeadUnresolved !== true` 时才写入 `seenTraitImpls`，`decl_index.ts` 对 `d.bpHeadUnresolved === true` 跳过重叠提供者登记（但不设 `malformed` 从而不伪报 `E0516`）；`J07` 精准只报 `E0347`。
    - **`J81`（导入失败成员名不叠报 `E0114`）**：在 `compiler/src/resolve/resolver.ts:450` 的 `else if (badImports.has(head))` 分支补入 `erroredTypes.add(t);`，使引用导入失败名 `Nope` 的 `TypeName` 进入 `bpErroredTypes`，从而在 `blueprint_signature.ts` 跳过误导性 `E0114`、在 `canonical_merge.ts` 不嫁接坏函数头、在 Phase 3 不被 `.jn` 私有同名类型复活；`J81` 精准报 `E0317,E0347`。
  - **三份坏类型遍历收归唯一真值源（补充 #5）**：
    - 在 `compiler/src/core/ast.ts` 新增导出 `errorSpecHasTypeName` 与穷尽 `switch (t.kind)` 的 `typeExprHasTypeName`（完整覆盖全部 10 种 `TypeExpr`，含 `TypeFn.ret.error` 与 `TypeResult.error`）；
    - 删除 `canonical_merge.ts#typeContainsErrored`、`blueprint_signature.ts#typeHasErrored/errSpecHasErrored`、`syntax_checker.ts#coreTypeHasErrored` 三份重复实现，统一复用 `core/ast.ts` 唯一导出（顺带修复 `syntax_checker.ts` 漏看错误域导致的 `J07` 潜在 `E0104` 漏跳）。

### 12.4 改什么 / 不改什么（精确触点矩阵）

| 文件 | 改 / 不改 | 改动摘要 |
| :--- | :---: | :--- |
| `compiler/src/core/ast.ts` | **改** | 删除 `ImplDecl.bpDeclaredFnNames`；保留 `bpTargetUnresolved` 并新增 `bpHeadUnresolved?: true`（同步 `NON_CHILD_KEYS`）；新增唯一公共函数 `typeExprHasTypeName`、`errorSpecHasTypeName` 与纯结构克隆辅助 `cloneCoreFileForCheck`（剥除定型/注解字段，保留身份与 span） |
| `compiler/src/resolve/resolver.ts` | **改** | `stampTypeName` 命中 `badImports.has(head)` 时加入 `erroredTypes.add(t)`（根治 G3 `J81`） |
| `compiler/src/resolve/stamp_package.ts` | **改** | `scopeForPkg` 对有配对 `.jni` 蓝图的模块返回纯 `.jni` `bpFile`（架构不变量 A） |
| `compiler/src/module/canonical_merge.ts` | **改** | 删除 `bpDeclaredFnNames` 与本地 `typeContainsErrored`（改复用 `core/ast.ts#typeExprHasTypeName`）；区分 `bpTargetUnresolved` 与 `bpHeadUnresolved`（根治 G3 `J07`） |
| `compiler/src/frontend/blueprint_signature.ts` | **改** | 删除本地 `typeHasErrored`/`errSpecHasErrored`，改复用 `core/ast.ts` 唯一导出 |
| `compiler/src/verify/syntax_checker.ts` | **改** | 删除漏看错误域的本地 `coreTypeHasErrored`，改复用 `core/ast.ts#typeExprHasTypeName` |
| `compiler/src/verify/decl_check/decl_rules.ts` | **改** | `checkTraitImpl` 删除 `bpDeclaredFnNames` / `validInherentCand` 补丁，恢复对合并块内全部存在方法做 `sigCompat` 与里氏契约检查（根治 G1）；`seenTraitImpls` 同时跳过 `d.bpHeadUnresolved === true`（根治 `J07`） |
| `compiler/src/verify/decl_check/decl_index.ts` | **改** | `d.bpHeadUnresolved === true` 的坏 `.jni` 块不注册进方法提供者表（防与 `.jn` 块撞 `E0317`），且不置 `malformed`（防 `J07` 误报 `E0516`） |
| `compiler/src/sema/check.ts` | **改** | ① 落地架构不变量 A：`externalDecls`、`loadedModules`、`depSubMods`/`depLoaded`、补齐遍 `subMods`/`loaded` 对有配对 `.jni` 的模块统一取纯 `.jni` `bpFile`；② 落地架构不变量 B：对配对入口（含 `pkg !== null` 与 `pkg === null` `synthCanonical`）在 `cloneCoreFileForCheck(bpCore)` 上运行单点纯 `.jni` 自足声明检查遍，合并去重诊断并纳入 `preFiltered` |
| `compiler/tests/core/typed_core_tests.ts` | **改** | 同步 `NON_CHILD_KEYS` 断言（移除 `bpDeclaredFnNames`、纳入 `bpHeadUnresolved`） |
| `compiler/tests/sema/canonical_module_tests.ts` | **改** | 补齐 G1（`L01`～`L05`/`L09`/`L10`/`M01b`/`L13`/`L06`/`J43`/`E06`/`E11`）、G2（`J01`～`J03`/`K01_jni`/`K05`～`K07`/`K11`/`N01`/`N02`/`N04`/`K04`/`N03`/`J12`）、G3（`J07`/`J81`）以及遗漏变异锁 `J41`（锁 `Y3`）、`J20`/`J23`（锁 `Y8`） |
| `compiler/src/backend/**`、`compiler/src/verify/spec_purity.ts`、`compiler/src/verify/ownership_checker.ts`、`D521`/`D522`/`D523`、`R2b`/`R2c` 留存项 | **不改** | 均不在本单范围（`spec_purity.ts` 已有 `m.canonical.core -> m.bpFile` 语义键桥接，天然兼容架构不变量 A 下游 `bpFile` 暴露） |

### 12.5 返工 2 失败关闭防线清单（按 AST 消费点与管线阶段清点）

| 编号 | 阶段 / AST 消费点 | 失败关闭防线要求 | 违例行为 / 断言 |
| :--- | :--- | :--- | :--- |
| **FC-R2-1** | `checkTraitImpl` 消费 `ImplDecl.members`（`decl_rules.ts`） | 完整性检查（纯 `.jni` 遍）与覆写签名/契约检查（`canonical.core` 主遍）彻底解耦；凡合并后 `d.members` 中存在同名覆写（无论 `.jni` 是否列出、无论 trait 是否有默认体或 `@builtin(builtin_default)`），**必须**进入 `sigCompat` 与 `E0507`/`E0508` 检查，严禁因默认体存在而 `continue` 跳过 | 签名错配必报 `E0511`（`L01`～`L05`/`L09`/`L10`/`M01b`/`L13`），阻断 C99 double free 与 `jrt` `illtyped` |
| **FC-R2-2** | 纯 `.jni` 自足遍消费全部 `.jni` 表达式位（`sema/check.ts`） | 对 `cloneCoreFileForCheck(bpCore)` 完整运行 `resolveModule` + `checkDeclRulesWithIndex`：覆盖 `FnDecl.contracts`（`requires`/`ensures`）、`ConstDecl.value`、`StaticDecl.value`、`StructDecl.invariants`、`StructDecl.fields[].defaultValue`、`TraitDecl` 默认体、`TypeArray.lenExpr`、`TypeConstArg`、`ImplDecl` 目标/关联常量/方法/完整性；禁止访问任何 `.jn` 私有顶层声明、私有导入、私有方法、私有关联函数、私有关联常量、私有 trait 与私有固有关联类型 | 顶层名隔离报 `E0347`，成员/算符/关联项隔离报 `E0339`，`.jni` 缺必需方法报 `E0511`，`.jni` 与 `.jn` 双入口诊断 100% 一致 |
| **FC-R2-3** | 下游模块消费依赖声明（`sema/check.ts` + `stamp_package.ts`） | 凡有配对 `.jni` 的依赖模块，向其他模块暴露的 `externalDecls`/`loadedModules`/`scopeForPkg` 一律为纯 `.jni` `bpFile`；下游绝不可见依赖 `.jn` 私有关联常量（`N04`）、私有固有方法（`K04`）、私有关联函数（`N03`）或私有 trait impl | 越权访问一律报 `E0339`；`constFnImplFiles` 隔离通道与后端 `prep.coreFiles`（`canonical.core`）零退化 |
| **FC-R2-4** | `cloneCoreFileForCheck` 只读与零污染边界（`core/ast.ts` + `sema/check.ts`） | 纯 `.jni` 自足遍仅操作剥除注解后的深拷贝 `bpClone`，绝不向 `phase1Table`/`GlobalDeclTable` 的 `bpFile` 写入任何 `ty`/`coerce`/`inst`，绝不与 `canonical.core` 共享表达式节点对象 | `E36` `ty_audit` 冲突 = 0、`E37` 0 新增状态、`phase1Table` 架构锁不变 |
| **FC-R2-5** | `badImports` 与 `bpHeadUnresolved` 坏类型防叠报（`resolver.ts` + `canonical_merge.ts` + `decl_rules.ts` + `decl_index.ts`） | 导入失败名（`badImports`）引用的 `TypeName` 必入 `erroredTypes`（`J81` 消 `E0114`）；`.jni` trait impl `target` 含坏节点时标 `bpHeadUnresolved`（`J07` 消 `E0317` 且不伪报 `E0516`）；`forType` 含坏节点时标 `bpTargetUnresolved`（`D12`/`J06` 仍报 `E0347,E0516`） | `J07` 精确报 `E0347`，`J81` 精确报 `E0317,E0347`，`D12`/`J06` 精确报 `E0347,E0516` |
| **FC-R2-6** | 单一 `typeExprHasTypeName` 穷尽遍历（`core/ast.ts`） | 全编译器仅此一处判断 `TypeExpr` 是否含指定 `TypeName` 集合，穷尽全部 10 种 `TypeExpr`（含 `TypeFn.ret.error` 与 `TypeResult.error`），`canonical_merge.ts`、`blueprint_signature.ts`、`syntax_checker.ts` 全部复用 | 零重复副本、`syntax_checker.ts` 不再漏看错误域 |

### 12.6 `impact-predict` 核对与探针/变异规划

- **`impact-predict`**：复用本日志 §7 既有 ```json impact-predict 代码块（不新增重复块防解析歧义）。理由：G1/G2/G3 均为恢复基线正确行为，全仓 1,164 对配对文件跨模块引用 `.jn` 私有成员静态扫描命中 0 处，预期较 `develop` 新增预测外变化 = 0（编码阶段由 `node tools/orchestrator.ts verify` 实测确认）。
- **探针重放目标（编码期必跑）**：
  - 本单全部 **165 格**验收探针（`docs/tests/2026-12-18_front_r2a_canonical_module_q5_q8_acceptance_probes/run_probes.mjs`）：目标 **165 / 165，不符 0**；
  - 旧探针重放：D494（258 格）、D495（141 格）、D496（129 格）均保持 **0 不符**。
- **常驻回归与撤回变异规划**：
  - `canonical_module_tests.ts` 补齐 G1～G3 正反例及 `J41`、`J20`、`J23`；
  - 导出副本撤回变异必杀清单：`Y3`（`J41` 变红）、`Y8`（`J20`/`J23` 变红）、`M-G1`（`L01`/`M01b` 变红）、`M-G2a`（`J01`～`J03`/`K05`～`K07`/`N01`/`N02` 变红）、`M-G2b`（`N04`/`K04`/`N03` 变红）、`M-G3a`（`J07` 变红）、`M-G3b`（`J81` 变红）。

### 12.7 返工 2 确认项（SOP §4.2 两节口径）

## 待用户裁定项

无。

（用户决策 Q2 已拍板选 A“先写结构方案，再修 G1～G3”；G1、G2、G3 的语言规则均由现行 `R05 §1`、`R03 §1.1` 与约束别名第 8 条、总计划 §2.1 明确规定并与 `develop` 基线一致，无规范空白或矛盾。）

## 请验收线确认项

1. **顺带解决 `D524` 的台账口径**：架构不变量 A（下游依赖对外一律只暴露纯 `.jni` `bpFile`）在根治 `N04`（下游私有关联常量）的同时，无需额外特判即自然解决 `D524`（`K04` 下游私有固有方法、`N03` 下游私有关联函数），且全仓 1,164 对文件静态扫描 0 误伤（符合决策单 Q2 选 A“还可能顺带解决 `D524`”的预期）。请核对线确认：编码实现后是否将 `D524` 同步追加一条“待验收”轨迹，或保持 `D524` 开放由验收复核后统一决定。
2. **纯 `.jni` 蓝图自足遍与 `CoreImplDecl` 字段取舍**：采用“在剥除注解的 `cloneCoreFileForCheck(bpCore)` 副本上复用 `checkDeclRulesWithIndex` 做纯 `.jni` 自足检查”后，合并后的 `CanonicalModule.core` 彻底移除 `bpDeclaredFnNames` 字段（避免再次扭曲 `checkTraitImpl` 引发 G1 同类问题），仅保留用于区分坏 `.jni` impl 头的只读元数据 `bpTargetUnresolved`（`D12`/`J06` 报 `E0516`）与 `bpHeadUnresolved`（`J07` 防叠报 `E0317`）。请核对线确认该架构边界与去重口径。

---

## 需留意事项（告知）

1. **返工 2 结构方案已就绪（决策 Q2 选 A）**：本轮仅完成第 0 步结构设计卡（任务日志 §12），未修改任何实现代码；提出“下游纯 `.jni` 暴露边界（架构不变量 A）+ 隔离副本纯 `.jni` 自足声明检查遍（架构不变量 B）+ 删除 `bpDeclaredFnNames` 解耦完整性与签名核对（根治 G1）”统一结构方案，同时覆盖 G3（`J07`/`J81`）与三份 `typeExprHasTypeName` 合并。
2. **`D524` 可随架构不变量 A 自然一并解决**：静态扫描全仓 1,164 对配对文件，跨模块引用 `.jn` 私有成员为 0 处；是否同步更新 `D524` 状态为“待验收”已列在 §12.7 请验收线确认。
3. **既有 `D513`/`D515` 与 `D521`～`D523` 状态不变**：本轮第 0 步不修改台账，待编码与独立验收复核通过后一并收口。

## 流程摩擦

无。
