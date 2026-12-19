// ============================================================================
// sema/check —— C2 语义入口
// 解析成功后的模块走到这里：名字解析（E0111 / E0316–E0318，S4）先于 desugar，
// 再跑直线所有权，加上 E0107 / E0108 与类型良构（E03xx / W03xx）。
// E0104 要两份文件，由调用方把蓝图和实现分开传入。
// 带 E0105 的段不应调用这里。
// ============================================================================

import type { ModuleFile } from "../frontend/surface_ast.ts";
import { coreOf } from "../core/lower.ts";
import { cloneCoreFileForCheck, pkgModKeyOf, stampModuleIdentity, STD_PKG_ID } from "../core/ast.ts";
import type { CallInst, FnDecl as CoreFnDecl, ImplDecl as CoreImplDecl, ModuleFile as CoreModuleFile, TopDecl as CoreTopDecl } from "../core/ast.ts";
import { NON_CHILD_KEYS, withStampRollback } from "../core/ast.ts";
import { buildBorrowCfg } from "../verify/borrow_cfg/build.ts";
import { assertTypeKeys, resolveModule } from "../resolve/resolver.ts";
import {
  ensurePackageImplProviders,
  ensurePackageImplProvidersForBpSelfCheck,
  ensurePackageImplProvidersForCheck,
  externalViewOf,
  pairedBpForImpl,
  scopeForPkg,
  stampPackage,
} from "../resolve/stamp_package.ts";
import type { SemaDiagnostic } from "../diagnostics/sema_diag.ts";
import { checkOwnership, type FlowImpl, type FnDropFacts } from "../verify/ownership_checker.ts";
import { skipMark, skipRollback } from "../verify/skip_audit.ts";
import { checkForbiddenTypes, checkMissingEnsures, checkMissingImpls, checkPrivateInBlueprint } from "../verify/syntax_checker.ts";
import { checkTypeWellformed, isWarningCode } from "../verify/type_wellformed.ts";
import { checkDeclRules, checkDeclRulesWithIndex, checkPackageImplOverlap, typedCore } from "../verify/decl_check.ts";
import { assertTyCoverage } from "../verify/ty_coverage.ts";
import { featureGate } from "../frontend/feature_gate.ts";
import { blueprintSignatureMismatches, checkBlueprintPairing, unpairedModulePubItemDiags } from "../frontend/blueprint_signature.ts";
import { checkBounds } from "../verify/bounds_prover.ts";
import { buildVisibleImplFilter, checkModuleGraph, checkOrphanImpls, collectImportedModules, packageOf, pkgLabelsFor, type LoadedModule, type LoadedPackage } from "../module/package.ts";
import { buildCanonicalModule, type CanonicalModule, type PoisonedImplFn } from "../module/canonical_merge.ts";
import { makeBlueprintModuleDecl } from "../module/global_decl_table.ts";
import { inferEffects, inferSingle, type DropSigma, type EffectReport } from "../verify/effect_inferencer.ts";
import { checkSpecPurity, hasSpecClauses } from "../verify/spec_purity.ts";
import { resolve as resolvePath } from "node:path";
import type { SourceSpan } from "../frontend/span.ts";
import { applySafeSuppressions } from "../verify/safe_attr.ts";
import {
  checkGcForbidPolicy,
  checkGcStrongCycles,
  resolveEffectiveGcPolicy,
  type GcPolicyOptions,
} from "../verify/gc/index.ts";
import { checkUnsafeBoundary } from "../verify/ffi/index.ts";
import { assertNoUnprunedSpinIf, checkSpinIfInBlueprint, hasAnySpinIf, pruneSpinModule } from "./spin_prune.ts";
import { resolveTargetConfig, type TargetConfigOverrides } from "./target_config.ts";

export type { GcPolicyOptions, SemaDiagnostic, TargetConfigOverrides };
export { checkMissingEnsures, checkMissingImpls, checkForbiddenTypes, checkPrivateInBlueprint, checkTypeWellformed, isWarningCode };

/** 词法/语法诊断（含尚未打码的 null 与 E0119 缩进违例）不跑语义。E0109 与 E0101–E0103 不挡。 */
export function blocksSema(code: string | null): boolean {
  return code === null || code.startsWith("E0105") || code.startsWith("E0116") || code.startsWith("E0119");
}

/**
 * 一个文件里的门禁命中（未放开的特性）：产生式门禁加延迟域类型名门禁的 E0109。被检文件自己、导入闭包里的依赖模块（台账 D75）、
 * 被检文件配对的 `.jni` / `.jn`（台账 T4-M4）都用这一个函数，门禁规则只有这一处
 */
export function moduleGateDiags(f: ModuleFile): SemaDiagnostic[] {
  const hits: SemaDiagnostic[] = [];
  for (const g of featureGate(f)) hits.push({ code: g.code, message: g.message, fixRecipe: g.fixRecipe, span: g.span });
  for (const d of checkTypeWellformed(coreOf(f))) if (d.code !== null && d.code.startsWith("E0109")) hits.push(d);
  return hits;
}

export interface CheckReport {
  readonly diagnostics: SemaDiagnostic[];
  /** M2 §7 Q4：类型推不出而跳过的位置数（C3.1 类型底座上报，准出报告公开） */
  readonly unknownSites: number;
  /** C3.5 构建产物：每函数 FlowImpl 摘要（K-1 两层摘要实现侧） */
  readonly flowImpls: ReadonlyMap<string, FlowImpl>;
  /** 有包图时本次检查的效果推导结果（D133：含 dropCalls / typeDropEff，单测读它） */
  readonly effects?: EffectReport;
  /**
   * D498 / D499：调用方传 `deferSpecPurity = true`（如配对 `.jni` 各段）时，暂缓就地执行 `checkSpecPurity`
   * 并回传本闭包，供调用方在配对 `.jn` 遍产出完整 `EffectReport` 后统一补跑；若无配对 `.jn` 效果集，
   * 传 `undefined` 即退回本遍效果集（单 `.jni` 或 `.jn` 解析阻断兜底）。
   */
  readonly runSpecPurity?: (overrideEffects?: EffectReport) => SemaDiagnostic[];
}

export function checkModule(
  file: ModuleFile,
  blueprints: readonly ModuleFile[] = [],
  fileStem: string | null = null,
  pkg: LoadedPackage | null = null,
  allowVnext = false,
  gcOpts?: GcPolicyOptions,
  targetPtrBytes: 4 | 8 = 8,
  targetOverrides?: TargetConfigOverrides,
  preSemaDiags?: readonly SemaDiagnostic[],
  precomputedCanonical?: CanonicalModule,
): SemaDiagnostic[] {
  return checkModuleReport(file, blueprints, fileStem, pkg, allowVnext, gcOpts, targetPtrBytes, targetOverrides, preSemaDiags, false, precomputedCanonical).diagnostics;
}

export function checkModuleReport(
  rawFile: ModuleFile,
  blueprints: readonly ModuleFile[] = [],
  fileStem: string | null = null,
  pkg: LoadedPackage | null = null,
  allowVnext = false,
  gcOpts?: GcPolicyOptions,
  targetPtrBytes: 4 | 8 = 8,
  targetOverrides?: TargetConfigOverrides,
  preSemaDiags?: readonly SemaDiagnostic[],
  deferSpecPurity = false,
  precomputedCanonical?: CanonicalModule,
): CheckReport {
  const effectiveTarget =
    pkg?.targetConfig ??
    resolveTargetConfig(targetPtrBytes, { ...targetOverrides, ...(gcOpts ?? {}) }, undefined, true);
  const effectivePtrBytes: 4 | 8 = effectiveTarget.targetPtrBytes;
  const spinDiags: SemaDiagnostic[] = [...(preSemaDiags ?? [])];
  let file: ModuleFile = rawFile;
  const isJniFile = file.span.file.endsWith(".jni");
  if (isJniFile) {
    spinDiags.push(...checkSpinIfInBlueprint(file));
  } else if (hasAnySpinIf(file)) {
    const pruned = pruneSpinModule(file, effectiveTarget, blueprints);
    file = pruned.file;
    spinDiags.push(...pruned.diagnostics);
  }
  for (const bp of blueprints) {
    if (bp.span.file.endsWith(".jni")) {
      spinDiags.push(...checkSpinIfInBlueprint(bp));
    }
  }
  const externalDecls: CoreModuleFile[] = [];
  const externalImpls = new Map<string, FlowImpl>();
  // S4：语义检查与生成读 Core（coreOf 按节点记忆，gen 取到同一批节点，注解表对得上）；
  // syntax_checker 的两项（checkForbiddenTypes、checkMissingEnsures）是 Surface 检查，仍读 Surface
  const rawCore = coreOf(file);
  if (!isJniFile) {
    // 零残留防线（设计卡 FC-1 / step0_notes #2）：进入 resolveModule 前断言无未裁剪 @spin if
    assertNoUnprunedSpinIf(rawCore);
  }
  const rawCoreBps = blueprints.map(coreOf);
  // R2a：无包图直调 `checkModule(jn, [jni], ..., null)` 时，不再走旧平行配对分支，而是统一经
  // `checkBlueprintPairing` + `buildCanonicalModule` 合成唯一权威 `CanonicalModule`（补充 6 / FC-6）
  let core: CoreModuleFile = rawCore;
  let coreBps: readonly CoreModuleFile[] = rawCoreBps;
  let synthCanonical: CanonicalModule | undefined;
  let synthBpCore: CoreModuleFile | null = null;
  const synthBpPrivateDiags: SemaDiagnostic[] = [];
  if (pkg === null && rawCoreBps.length > 0 && file.span.file.endsWith(".jn")) {
    for (const bp of blueprints) {
      for (const d of checkPrivateInBlueprint(bp)) synthBpPrivateDiags.push(d);
    }
    const bpSurfaceMerged: ModuleFile = blueprints.length === 1
      ? blueprints[0]!
      : { ...blueprints[0]!, items: blueprints.flatMap((x) => x.items) };
    const bpModDeclPath = bpSurfaceMerged.module?.path.join(".") ?? rawCore.module?.path.join(".") ?? "";
    const synthModKey = pkgModKeyOf("", bpModDeclPath);
    const bpDecl = makeBlueprintModuleDecl({
      pkgModKey: synthModKey,
      pkgId: "",
      module: bpModDeclPath,
      vis: "pub",
      bpPath: bpSurfaceMerged.span.file,
      bpSurface: bpSurfaceMerged,
      testSegs: [],
      clean: true,
      parseDiags: [],
      parseWarnings: [],
    });
    const bpCore = bpDecl.bpFile;
    synthBpCore = bpCore;
    if (rawCore.pkgModKey === undefined) stampModuleIdentity(rawCore, "", synthModKey);
    const bpRes = resolveModule(bpCore, [], [], undefined, false);
    resolveModule(rawCore, [pairedBpForImpl(bpCore, rawCore)], [], undefined, true, false);
    const pairing = checkBlueprintPairing(bpCore, rawCore, [], { bpErroredTypes: bpRes.erroredTypes });
    synthCanonical = buildCanonicalModule({
      pkgId: "",
      pkgModKey: synthModKey,
      module: bpModDeclPath,
      vis: "pub",
      bpDecl,
      implPath: file.span.file,
      implCore: rawCore,
      pairClean: true,
      pairDiagnostics: pairing.diagnostics,
      bpResolveDiagnostics: bpRes.diagnostics,
      bpErroredTypes: bpRes.erroredTypes,
      poisonedImFns: pairing.poisonedImFns,
      poisonedImImpls: pairing.poisonedImImpls,
    });
    core = synthCanonical.core;
    coreBps = [];
  }
  // 模块身份（S2.1c T3b，设计 §2.2）：被检文件与它的配对蓝图是装载器里入口模块的各个围栏段 / 配对文件，同享入口的包身份与模块键；
  // 没有包（单文件直接检查）的不带身份，模块键取 `module` 头
  if (pkg !== null && pkg.entry !== null) {
    const entry = pkg.entry;
    const entryHdr = entry.file.module?.path.join(".") ?? "";
    for (const f of [core, ...coreBps]) {
      const hdr = f.module?.path.join(".") ?? "";
      stampModuleIdentity(f, entry.pkgId, hdr === "" || hdr === entryHdr ? entry.pkgModKey : pkgModKeyOf(entry.pkgId, hdr));
    }
  }
  // 台账 D75：导入闭包里依赖模块用到的未放开特性。门禁只扫被检文件，`import` 进来的模块里的 `handle` / `gc` 等
  // （别名、结构体字段、函数签名）会被使用方原样带进来，所以依赖模块的门禁命中同样算使用方的门禁命中：报在依赖模块自己的位置
  // （跨文件落点走 paired 通道），并且使用方按“命中门禁”处理，不断言覆盖不变式
  const depGateDiags: SemaDiagnostic[] = [];
  const depSpinDiags: SemaDiagnostic[] = [];
  const depMods = pkg !== null && pkg.entry !== null ? collectImportedModules(pkg, pkg.entry) : [];
  if (pkg !== null && pkg.entry !== null) {
    for (const dep of depMods) {
      if (dep.spinDiags !== undefined && dep.spinDiags.length > 0) {
        for (const d of dep.spinDiags) {
          if (d.code.startsWith("E0109")) {
            if (!allowVnext) depGateDiags.push({ code: d.code, message: `导入的模块 \`${dep.module}\` 用了尚未放开的特性：${d.message}`, fixRecipe: d.fixRecipe, span: d.span });
          } else {
            depSpinDiags.push(d);
          }
        }
      }
      if (!allowVnext) {
        const gateTargets = dep.canonical !== undefined ? [dep.implFile, dep.bpFile] : [dep.file, dep.implFile, dep.bpFile];
        for (const f of gateTargets) {
          if (f === null || f === undefined) continue;
          for (const g of moduleGateDiags(f)) {
            depGateDiags.push({ code: g.code, message: `导入的模块 \`${dep.module}\` 用了尚未放开的特性：${g.message}`, fixRecipe: g.fixRecipe, span: g.span });
          }
        }
      }
    }
  }
  // 架构不变量 A（方案 A1，设计卡 FC-R2-3）：下游模块一律消费依赖的只读对外投影 externalViewOf(dep)
  for (const dep of depMods) externalDecls.push(externalViewOf(dep));
  const allExternalDecls = [...coreBps, ...externalDecls];
  // 名字解析的“蓝图可用”范围是包里全部已装载的模块（含还没导入的，如 `import std.nope` 时的 `std` 各模块），不止入口导入闭包；
  // decl_check 的声明索引仍只用导入闭包（externalDecls）
  const loadedModules = pkg !== null ? pkg.modules.filter((m) => m !== pkg.entry).map(externalViewOf) : [];
  // 包作用域：导入路径只在调用方包自己的名字空间里解析（本包模块、本包 [dependencies] 的别名、内置 std）
  const scope = pkg !== null ? scopeForPkg(pkg) : undefined;
  // 依赖模块的流摘要与入口定型共用同一份名字表文件集（核对补充 #10），同名异源声明的唯一名在两处一致，摘要的键才不串
  const nameFiles = [core, ...allExternalDecls];
  const pkgLabels = pkg !== null ? pkgLabelsFor(pkg) : undefined;
  // 类型身份（S2.1b-4 D56，设计 §4.4；D72 前置）：先对包内全部模块写类型身份，确保依赖实现定型时所引用的跨模块声明均已带 declKey
  const pkgUnstamped = pkg !== null ? stampPackage(pkg) : [];
  // R2p：单次包级结算统一只读提供者解析表，供全五层共同消费（按有效 targetPtrBytes 缓存于 LoadedPackage）
  const pkgProviderTable = pkg !== null ? ensurePackageImplProviders(pkg, effectivePtrBytes) : undefined;
  // 保留完整 canonical.core 全集供 checkMissingEnsures 消费（核对补充 #3）
  const allPkgCores = pkg !== null ? pkg.modules.map((m) => coreOf(m.file)) : [];
  const hasTraitDefaultBody = (f: CoreModuleFile): boolean =>
    f.items.some((it) => it.kind === "TraitDecl" && it.members.some((m) => m.kind === "FnDecl" && m.body !== null));
  const traitDefaultOnly = (f: CoreModuleFile): CoreModuleFile => ({
    ...f,
    items: f.items.filter((it) => it.kind === "TraitDecl" && it.members.some((m) => m.kind === "FnDecl" && m.body !== null)),
  });
  const depBpOwnDiags: SemaDiagnostic[] = [];
  // D133 设计卡 §10.2：σ（析构点事实）面向 pkg.modules 全集收齐，键是函数体 Block 的对象身份；依赖实现这一遍顺带收下
  const dropFacts: FnDropFacts[] = [];
  // 入口模块的事实来自主遍与本模块蓝图默认体那一遍（被检文件另解析的物理坐标语法树），按位置键对到包内入口语法树（§10.2 v2 修订）
  const entryFacts: FnDropFacts[] = [];
  const harvested: LoadedModule[] = [];
  // 设计卡 FC-R2-7（核对补充 #5）：仅记录存在 .jn 实现体但未洁净收获 FlowImpl 的依赖模块键（纯 .jni 模块、内建与 std 纯蓝图不入此集）
  const unharvestedModKeys = new Set<string>();
  for (const dep of depMods) {
    const depHasImpl = dep.implFile !== null && dep.implFile !== undefined;
    if (dep.parseDiags !== undefined && dep.parseDiags.length > 0) {
      if (depHasImpl) unharvestedModKeys.add(dep.pkgModKey);
      continue;
    }
    if (depHasImpl && dep.canonical !== undefined && !dep.canonical.pairClean) {
      unharvestedModKeys.add(dep.pkgModKey);
    }
    harvested.push(dep);
    const depSubMods = collectImportedModules(pkg!, dep).map(externalViewOf);
    const depImplFilter = buildVisibleImplFilter(pkg!, dep);
    // 核对补充 #3：按 LoadedModule 身份排除模块自身，防止 externalView !== coreOf(dep.file) 把自身对外视图装入 depLoaded
    const depLoaded = pkg!.modules.filter((x) => x !== dep).map(externalViewOf);
    if (dep.canonical !== undefined) {
      // R2a：依赖模块统一基于 `CanonicalModule.core` 单遍定型并收集 FlowImpl / dropFacts；
      // 跳过无默认体的纯抽象 TraitDecl 契约检查（其 `self` 仍为抽象 `Self`，避免依赖模块向调用方泄漏 E34 skip），
      // 完整声明仍经 `[depCore, ...depSubMods]` 对 `ImplDecl` 与默认体可见
      const depCore = dep.canonical.core;
      const hasBodylessTrait = depCore.items.some(
        (it) => it.kind === "TraitDecl" && !it.members.some((m) => m.kind === "FnDecl" && m.body !== null),
      );
      const depCheckFile: CoreModuleFile = hasBodylessTrait
        ? { ...depCore, items: depCore.items.filter((it) => it.kind !== "TraitDecl" || it.members.some((m) => m.kind === "FnDecl" && m.body !== null)) }
        : depCore;
      const depExtDecls = hasBodylessTrait ? [depCore, ...depSubMods] : depSubMods;
      const depRes = resolveModule(depCheckFile, hasBodylessTrait ? [depCore] : [], depLoaded, scope, false, !hasBodylessTrait);
      const depSubImpls = collectImportedModules(pkg!, dep).flatMap((m) => (m.canonical !== undefined ? [m.canonical.core] : m.implFile != null ? [coreOf(m.implFile)] : []));
      const depIdx = !typedCore.has(depCheckFile)
        ? checkDeclRulesWithIndex(depCheckFile, depExtDecls, null, depRes.diagnostics, depRes.declRefs, pkgLabels, nameFiles, false, depImplFilter, effectivePtrBytes, depSubImpls, pkgProviderTable).idx
        : undefined;
      const depOwn = checkOwnership(
        buildBorrowCfg(depCheckFile, depRes.opaque, depExtDecls, depRes.declRefs, nameFiles, pkgLabels, depIdx, depImplFilter, pkgProviderTable),
        externalImpls,
      );
      for (const [k, v] of depOwn.flowImpls) externalImpls.set(k, v);
      dropFacts.push(...depOwn.dropFacts);
    } else {
      const depBpRaw = dep.bpFile !== null && dep.bpFile !== undefined ? coreOf(dep.bpFile) : null;
      if (depBpRaw !== null && hasTraitDefaultBody(depBpRaw)) {
        const depBpFile = dep.implFile !== null && dep.implFile !== undefined ? pairedBpForImpl(depBpRaw, coreOf(dep.implFile)) : depBpRaw;
        const bpRes = resolveModule(depBpFile, [], depLoaded, scope);
        const bpIdx = !typedCore.has(depBpFile)
          ? checkDeclRulesWithIndex(depBpFile, depSubMods, null, bpRes.diagnostics, bpRes.declRefs, pkgLabels, nameFiles, false, depImplFilter, effectivePtrBytes, undefined, pkgProviderTable).idx
          : undefined;
        const bpOwn = checkOwnership(
          buildBorrowCfg(traitDefaultOnly(depBpFile), bpRes.opaque, [depBpFile, ...depSubMods], bpRes.declRefs, nameFiles, pkgLabels, bpIdx, depImplFilter, pkgProviderTable),
          externalImpls,
        );
        for (const [k, v] of bpOwn.flowImpls) externalImpls.set(k, v);
        dropFacts.push(...bpOwn.dropFacts);
      }
      if (dep.implFile !== null && dep.implFile !== undefined) {
        const depImpl = coreOf(dep.implFile);
        const depBp = depBpRaw !== null ? [pairedBpForImpl(depBpRaw, depImpl)] : [];
        const depExtDecls = [...depBp, ...depSubMods];
        const depRes = resolveModule(depImpl, depBp, depLoaded, scope);
        const depSubImpls = collectImportedModules(pkg!, dep).flatMap((m) => (m.implFile != null ? [coreOf(m.implFile)] : []));
        const depIdx = !typedCore.has(depImpl)
          ? checkDeclRulesWithIndex(depImpl, depExtDecls, null, depRes.diagnostics, depRes.declRefs, pkgLabels, nameFiles, false, depImplFilter, effectivePtrBytes, depSubImpls, pkgProviderTable).idx
          : undefined;
        const depOwn = checkOwnership(
          buildBorrowCfg(depImpl, depRes.opaque, depExtDecls, depRes.declRefs, nameFiles, pkgLabels, depIdx, depImplFilter, pkgProviderTable),
          externalImpls,
        );
        for (const [k, v] of depOwn.flowImpls) externalImpls.set(k, v);
        dropFacts.push(...depOwn.dropFacts);
      }
    }
  }
  const entryImplFilter = pkg !== null && pkg.entry !== null ? buildVisibleImplFilter(pkg, pkg.entry) : undefined;
  // 本模块配对 .jni 中带默认方法体的 TraitDecl（仅抽取 TraitDecl 默认体检查 K1-I0 与推导 FlowImpl，不泄漏也不重报 .jni 其余声明诊断）
  for (const bp of coreBps) {
    if (!hasTraitDefaultBody(bp)) continue;
    const bpRes = resolveModule(bp, [], loadedModules, scope);
    const bpIdx = !typedCore.has(bp)
      ? checkDeclRulesWithIndex(bp, externalDecls, null, bpRes.diagnostics, bpRes.declRefs, pkgLabels, nameFiles, allowVnext, entryImplFilter, effectivePtrBytes, undefined, pkgProviderTable).idx
      : undefined;
    const bpOwn = checkOwnership(
      buildBorrowCfg(traitDefaultOnly(bp), bpRes.opaque, [bp, ...externalDecls], bpRes.declRefs, nameFiles, pkgLabels, bpIdx, entryImplFilter, pkgProviderTable),
      externalImpls,
    );
    for (const [k, v] of bpOwn.flowImpls) externalImpls.set(k, v);
    for (const d of bpOwn.diagnostics) depBpOwnDiags.push(d);
    entryFacts.push(...bpOwn.dropFacts);
  }
  // D133 设计卡 §10.2：补齐遍——导入闭包之外的模块（清单登记未导入的、未导入的 std 子模块）各取一遍析构点事实。
  // 诊断丢弃、skip() 回滚、FlowImpl 写进副本。模块状态供推导器把缺事实的节点归类（FC-2 / FC-3）。
  // 入口模块不在这里跑：对包内入口语法树做名字解析会改写它的类型身份戳，配对一致性检查（E0114）读的正是这些戳
  const moduleStatus: { readonly module: LoadedModule; readonly status: "reported" | "gated" }[] = [];
  if (pkg !== null) {
    for (const m of pkg.modules) {
      if (harvested.includes(m) || m === pkg.entry) continue;
      if (m.parseDiags !== undefined && m.parseDiags.length > 0) { moduleStatus.push({ module: m, status: "reported" }); continue; }
      if ([m.file, m.implFile, m.bpFile].some((f) => f != null && moduleGateDiags(f).length > 0)) {
        moduleStatus.push({ module: m, status: "gated" });
        continue;
      }
      const implCore = m.implFile != null ? coreOf(m.implFile) : null;
      const bpRaw = m.bpFile != null ? coreOf(m.bpFile) : null;
      const runImpl = implCore !== null;
      const runBp = bpRaw !== null && hasTraitDefaultBody(bpRaw);
      if (!runImpl && !runBp) continue;
      const subMods = collectImportedModules(pkg, m).map(externalViewOf);
      const mImplFilter = buildVisibleImplFilter(pkg, m);
      const loaded = pkg.modules.filter((x) => x !== m).map(externalViewOf);
      const mark = skipMark();
      let reported = false;
      // 名字解析写下的身份戳在本遍结束时恢复（见 withStampRollback）：补齐遍对包内语法树不留身份副作用
      try {
        withStampRollback(() => {
          if (runBp) {
            const bpFile = implCore !== null ? pairedBpForImpl(bpRaw!, implCore) : bpRaw!;
            const names = [bpFile, ...subMods];
            const res = resolveModule(bpFile, [], loaded, scope);
            const dr = !typedCore.has(bpFile) ? checkDeclRulesWithIndex(bpFile, subMods, null, res.diagnostics, res.declRefs, pkgLabels, names, false, mImplFilter, effectivePtrBytes, undefined, pkgProviderTable) : undefined;
            if (dr !== undefined && dr.diagnostics.some((d) => d.code !== null && !isWarningCode(d.code))) reported = true;
            dropFacts.push(...checkOwnership(buildBorrowCfg(traitDefaultOnly(bpFile), res.opaque, names, res.declRefs, names, pkgLabels, dr?.idx, mImplFilter, pkgProviderTable), new Map(externalImpls)).dropFacts);
          }
          if (runImpl) {
            const bp = bpRaw !== null ? [pairedBpForImpl(bpRaw, implCore!)] : [];
            const ext = [...bp, ...subMods];
            const names = [implCore!, ...ext];
            const res = resolveModule(implCore!, bp, loaded, scope);
            const dr = !typedCore.has(implCore!) ? checkDeclRulesWithIndex(implCore!, ext, null, res.diagnostics, res.declRefs, pkgLabels, names, false, mImplFilter, effectivePtrBytes, undefined, pkgProviderTable) : undefined;
            if (dr !== undefined && dr.diagnostics.some((d) => d.code !== null && !isWarningCode(d.code))) reported = true;
            dropFacts.push(...checkOwnership(buildBorrowCfg(implCore!, res.opaque, ext, res.declRefs, names, pkgLabels, dr?.idx, mImplFilter, pkgProviderTable), new Map(externalImpls)).dropFacts);
          }
        });
      } finally {
        skipRollback(mark);
      }
      if (reported) moduleStatus.push({ module: m, status: "reported" });
    }
  }
  const activeCanonical: CanonicalModule | undefined =
    pkg !== null && pkg.entry?.canonical !== undefined && core === pkg.entry.canonical.core
      ? pkg.entry.canonical
      : (synthCanonical ?? precomputedCanonical);
  const bpResolveDiags: readonly SemaDiagnostic[] = activeCanonical?.bpResolveDiagnostics ?? [];
  const bpErroredTypes = activeCanonical?.bpErroredTypes;
  const resolved = resolveModule(core, coreBps, loadedModules, scope, false, true, bpErroredTypes);
  const resolvedDiagsDedup: SemaDiagnostic[] = [...bpResolveDiags];
  if (bpResolveDiags.length > 0) {
    const bpDiagKeys = new Set(bpResolveDiags.map((d) => `${d.code}@${resolvePath(d.span.file)}:${d.span.startLine}:${d.span.startCol}`));
    for (const d of resolved.diagnostics) {
      const k = `${d.code}@${resolvePath(d.span.file)}:${d.span.startLine}:${d.span.startCol}`;
      if (!bpDiagKeys.has(k)) resolvedDiagsDedup.push(d);
    }
  } else {
    resolvedDiagsDedup.push(...resolved.diagnostics);
  }
  const unstamped = [...resolved.unstamped, ...pkgUnstamped];
  assertTypeKeys(unstamped, "名字解析之后");
  // S3-Spin-3：收集跨模块依赖 .jn 实现体（含当前配对入口的 .jn 实现体，供 .jni 中的 pub const = f(...) 查找 const fn 体）
  const constFnImplFiles: CoreModuleFile[] = [];
  for (const dep of depMods) {
    if (dep.canonical !== undefined && dep.implFile != null) {
      constFnImplFiles.push(dep.canonical.core);
    } else if (dep.implFile !== null && dep.implFile !== undefined) {
      constFnImplFiles.push(coreOf(dep.implFile));
    }
  }
  if (pkg !== null && pkg.entry !== null && pkg.entry.implFile !== null && pkg.entry.implFile !== undefined) {
    const entryImpl = coreOf(pkg.entry.implFile);
    if (entryImpl !== core && !constFnImplFiles.includes(entryImpl)) {
      constFnImplFiles.push(entryImpl);
    }
  } else if (synthCanonical !== undefined && rawCore !== core && !constFnImplFiles.includes(rawCore)) {
    constFnImplFiles.push(rawCore);
  }
  // 架构不变量 B（设计卡 FC-R2-2 / FC-R2-4）：对配对模块在纯结构隔离副本 bpClone 上运行单点纯 .jni 自足声明检查遍，
  // 统一拦截 .jni 全部表达式位对 .jn 私有成员/常量/方法/私有 trait 的越权访问（G2）及 .jni 侧 trait impl 完整性（F4/J41/J42），
  // 绝不写回 GlobalDeclTable 的 bpFile，绝不与 canonical.core 共享任何 AST 节点
  const bpSourceCore: CoreModuleFile | null =
    pkg !== null &&
    pkg.entry !== null &&
    pkg.entry.canonical !== undefined &&
    core === pkg.entry.canonical.core &&
    pkg.entry.bpFile != null &&
    pkg.entry.implFile != null
      ? coreOf(pkg.entry.bpFile)
      : synthBpCore;
  const bpSelfCheckDiags: SemaDiagnostic[] = [];
  if (bpSourceCore !== null) {
    const bpClone = cloneCoreFileForCheck(bpSourceCore);
    const bpMark = skipMark();
    try {
      const bpSelfRes = resolveModule(bpClone, [], loadedModules, scope, false);
      const bpSelfProviderTable =
        pkg !== null ? ensurePackageImplProvidersForBpSelfCheck(pkg, bpClone, effectivePtrBytes) : undefined;
      const bpSelfDecl = checkDeclRulesWithIndex(
        bpClone,
        externalDecls,
        fileStem,
        bpSelfRes.diagnostics,
        bpSelfRes.declRefs,
        pkgLabels,
        [bpClone, ...externalDecls],
        allowVnext,
        entryImplFilter,
        effectivePtrBytes,
        constFnImplFiles,
        bpSelfProviderTable,
      );
      bpSelfCheckDiags.push(...bpSelfDecl.diagnostics);
    } finally {
      skipRollback(bpMark);
    }
  }
  // B-α：decl 检查先于借用控制流构造——注解表（iter 源宿主、运算定型宽）由 borrow_cfg/gen 消费；同份 DeclIndex 透传给 borrow_cfg 共用
  const entryProviderTable =
    pkg !== null ? ensurePackageImplProvidersForCheck(pkg, core, effectivePtrBytes) : undefined;
  const declRes = checkDeclRulesWithIndex(core, allExternalDecls, fileStem, resolvedDiagsDedup, resolved.declRefs, pkgLabels, nameFiles, allowVnext, entryImplFilter, effectivePtrBytes, constFnImplFiles, entryProviderTable);
  const declDiags: SemaDiagnostic[] = [...declRes.diagnostics];
  if (bpSelfCheckDiags.length > 0) {
    const seenDeclDiagKeys = new Set<string>(
      [...resolvedDiagsDedup, ...declDiags].map((d) => `${d.code}@${resolvePath(d.span.file)}:${d.span.startLine}:${d.span.startCol}`),
    );
    for (const d of bpSelfCheckDiags) {
      const k = `${d.code}@${resolvePath(d.span.file)}:${d.span.startLine}:${d.span.startCol}`;
      if (!seenDeclDiagKeys.has(k)) {
        seenDeclDiagKeys.add(k);
        declDiags.push(d);
      }
    }
  }
  // S5e（S5 设计 §3.3）：覆盖不变式断言——名字解析与 decl_check 都没有报错时，每个值位置的 Core 表达式都带 `ty`；
  // 命中门禁的模块（未放开的特性：产生式门禁或延迟属主类型名门禁，与 decl_check 的 moduleGated 同口径；
  // `--allow-vnext` 越门禁检查时会走到这里）属 core/01 §1.4 第 5 条例外，不断言
  // 被检文件配对的蓝图（或实现）命中门禁，同样按“命中门禁”处理；诊断由 check_file 报在配对文件自己的位置（台账 T4-M4）
  const moduleGated =
    depGateDiags.length > 0 ||
    spinDiags.some((d) => d.code.startsWith("E0109")) ||
    blueprints.some((b) => moduleGateDiags(b).length > 0) ||
    (pkg !== null && pkg.entry !== null && core === pkg.entry.canonical?.core && (
      (pkg.entry.bpFile != null && moduleGateDiags(pkg.entry.bpFile).length > 0) ||
      (pkg.entry.implFile != null && moduleGateDiags(pkg.entry.implFile).length > 0)
    )) ||
    featureGate(file).length > 0 ||
    checkTypeWellformed(core).some((d) => d.code !== null && d.code.startsWith("E0109"));
  // P-35 S2.3-1d：复用同一 applySafeSuppressions 过滤被合法 `@safe` 放行的 E0329，保证 `@safe` 函数仍受覆盖不变式守门
  const preFiltered = applySafeSuppressions(core, [...spinDiags, ...depSpinDiags, ...resolvedDiagsDedup, ...declDiags], { enableStmt: true, emitUnused: false });
  if (!moduleGated && !preFiltered.some((d) => d.code !== null && !isWarningCode(d.code))) {
    const typeNames = new Set<string>();
    for (const f of [core, ...allExternalDecls]) {
      for (const it of f.items) {
        if (it.kind === "StructDecl" || it.kind === "EnumDecl" || it.kind === "ErrorDecl" || it.kind === "TraitDecl" || it.kind === "TypeAliasDecl") typeNames.add(it.name);
      }
    }
    assertTyCoverage(core, resolved.opaque, typeNames);
  }
  const ownership = checkOwnership(
    buildBorrowCfg(core, resolved.opaque, allExternalDecls, resolved.declRefs, nameFiles, pkgLabels, declRes.idx, entryImplFilter, entryProviderTable),
    externalImpls,
    undefined,
    unharvestedModKeys,
  );
  entryFacts.push(...ownership.dropFacts);
  // 被检文件自身有错误时，入口模块的事实可能不全：按 reported 归类（FC-2 / FC-3）；命中门禁的入口本遍已报门禁错误，同样按 reported，
  // 只有放开 vNext 检查时（门禁不报）才按 gated
  const isErr = (d: SemaDiagnostic): boolean => d.code !== null && !isWarningCode(d.code);
  if (pkg !== null && pkg.entry !== null) {
    if (preFiltered.some(isErr) || resolved.diagnostics.length > 0 || ownership.diagnostics.some(isErr)) moduleStatus.push({ module: pkg.entry, status: "reported" });
    else if (moduleGated) moduleStatus.push({ module: pkg.entry, status: allowVnext ? "gated" : "reported" });
  }
  const posKey = (s: SourceSpan): string => `${resolvePath(s.file)}:${s.startLine}:${s.startCol}`;
  const byPos = new Map<string, FnDropFacts[]>();
  for (const f of entryFacts) {
    const k = posKey(f.body.span);
    byPos.set(k, [...(byPos.get(k) ?? []), f]);
  }
  // 本遍覆盖的入口函数体：落在被检文件或其配对蓝图某个顶层声明、或合并后 ImplDecl/TraitDecl 内成员函数体区间内
  const coveredItems: { readonly file: string; readonly span: SourceSpan }[] = [];
  for (const f of [core, ...coreBps]) {
    for (const it of f.items) {
      coveredItems.push({ file: resolvePath(it.span.file), span: it.span });
      if (it.kind === "FnDecl" && it.body !== null) {
        coveredItems.push({ file: resolvePath(it.body.span.file), span: it.body.span });
      } else if (it.kind === "ImplDecl" || it.kind === "TraitDecl") {
        for (const m of it.members) {
          if (m.kind === "FnDecl") {
            coveredItems.push({ file: resolvePath(m.span.file), span: m.span });
            if (m.body !== null) coveredItems.push({ file: resolvePath(m.body.span.file), span: m.body.span });
          }
        }
      }
    }
  }
  const covered = (s: SourceSpan): boolean => {
    const fp = resolvePath(s.file);
    return coveredItems.some((c) => c.file === fp && c.span.startLine <= s.startLine && s.endLine <= c.span.endLine);
  };
  // 被检文件已定型语法树上的调用点实例化（按调用式起止位置），供推导器补入口模块泛型调用边的类型实参
  const instByPos = new Map<string, CallInst>();
  const spanKey = (s: SourceSpan): string => `${posKey(s)}-${s.endLine}:${s.endCol}`;
  const seenNodes = new Set<object>();
  const collectInst = (v: unknown): void => {
    if (v === null || typeof v !== "object" || seenNodes.has(v)) return;
    seenNodes.add(v);
    if (Array.isArray(v)) { for (const x of v) collectInst(x); return; }
    const rec = v as { readonly span?: SourceSpan; readonly inst?: { readonly call?: CallInst; readonly opCall?: CallInst } } & Record<string, unknown>;
    // 调用点记在 `inst.call`，用户算符调用点记在 `inst.opCall`（返工 B2）
    const ci = rec.inst?.call ?? rec.inst?.opCall;
    if (ci !== undefined && rec.span !== undefined && !instByPos.has(spanKey(rec.span))) instByPos.set(spanKey(rec.span), ci);
    for (const [k, x] of Object.entries(rec)) if (!NON_CHILD_KEYS.has(k)) collectInst(x);
  };
  if (pkg !== null && pkg.entry !== null) for (const f of [core, ...coreBps]) collectInst(f);
  const instAt = (s: SourceSpan): CallInst | undefined => instByPos.get(spanKey(s));
  const sigma: DropSigma = {
    facts: dropFacts,
    status: moduleStatus,
    ...(pkg !== null && pkg.entry !== null ? { entry: { module: pkg.entry, byPos, posKey, covered, instAt } } : {}),
  };
  const pkgDiags: SemaDiagnostic[] = [];
  let effects: EffectReport | undefined;
  if (pkg !== null) {
    effects = inferEffects(pkg, sigma);
    // 包级诊断不按当前文件过滤：装载闭包内任何模块的违规都计入（jenny.ts 按 span 去重，
    // 跨文件落点由 paired 通道用目标文件行渲染）；同位 E0513 与 declDiags 去重保证单 impl 只报 1 条
    const seenDeclE0513 = new Set(
      declDiags
        .filter((d) => d.code === "E0513")
        .map((d) => `${resolvePath(d.span.file)}:${d.span.startLine}:${d.span.startCol}`),
    );
    for (const d of [...checkModuleGraph(pkg), ...checkOrphanImpls(pkg, (m) => coreOf(m.file).items, pkgProviderTable), ...effects.diags]) {
      if (d.code === "E0513") {
        const k = `${resolvePath(d.span.file)}:${d.span.startLine}:${d.span.startCol}`;
        if (seenDeclE0513.has(k)) continue;
        seenDeclE0513.add(k);
      }
      pkgDiags.push({ code: d.code, message: d.message, fixRecipe: d.fixRecipe, span: d.span });
    }
    // R9-M3：IT-4 不相交判定按包（同一 pkg_id 下的全部模块）
    const byPkg = new Map<string, CoreModuleFile[]>();
    const allModCores = pkg.modules.map((m) => coreOf(m.file));
    for (const m of pkg.modules) {
      const l = byPkg.get(packageOf(m)) ?? [];
      l.push(coreOf(m.file));
      byPkg.set(packageOf(m), l);
      // 台账 D77 ①：.jni 蓝图中禁止无可见性修饰符的顶层声明（直接检查 .jni 入口自身时由 check_file 段级坐标统一上报，避免行号偏移重报）
      if (m.bpFile != null && (m !== pkg.entry || !file.span.file.endsWith(".jni"))) {
        for (const d of checkPrivateInBlueprint(m.bpFile)) pkgDiags.push(d);
      }
      // 台账 D199 / R2a：直接消费 Phase 2c `CanonicalModule.pairDiagnostics`，消除重复计算；无 canonical 的手造测试包保留兼容回退
      if (m.canonical !== undefined) {
        for (const mm of m.canonical.pairDiagnostics) {
          pkgDiags.push({ code: mm.code, message: mm.message, fixRecipe: mm.fixRecipe, span: mm.span });
        }
      } else if (m.bpFile != null && m.implFile != null && m.pairClean === true) {
        for (const mm of blueprintSignatureMismatches(coreOf(m.bpFile), coreOf(m.implFile), allModCores)) {
          pkgDiags.push({ code: mm.code, message: mm.message, fixRecipe: mm.fixRecipe, span: mm.span });
        }
      }
      if (
        !pkg.isManifestLess &&
        m.pkgId !== STD_PKG_ID &&
        m.bpPath == null &&
        m.bpFile == null &&
        m.implFile != null &&
        (m.parseDiags?.length ?? 0) === 0
      ) {
        // R05 §1 Q6=6A+6A-2（设计卡 FC-6）：包模式下无配对 .jni 的 .jn 文件禁止声明 pub / pkg 项与 pub import
        for (const mm of unpairedModulePubItemDiags(coreOf(m.implFile))) {
          pkgDiags.push({ code: mm.code, message: mm.message, fixRecipe: mm.fixRecipe, span: mm.span });
        }
      }
    }
    for (const files of byPkg.values()) pkgDiags.push(...checkPackageImplOverlap(files, core, pkgProviderTable));
  } else if (synthCanonical !== undefined) {
    // R2a：无包图直调 `checkModule(jn, [jni])` 已统一走 `checkBlueprintPairing` + `buildCanonicalModule`，此处直接消费其诊断
    pkgDiags.push(...synthBpPrivateDiags);
    for (const mm of synthCanonical.pairDiagnostics) {
      pkgDiags.push({ code: mm.code, message: mm.message, fixRecipe: mm.fixRecipe, span: mm.span });
    }
  }

  // R2a（补充 3 ② / 设计卡 FC-6）：被 E0114 毒化、未嫁接到 `.jni` 声明头的 `.jn` 函数/impl 块，
  // 用其自身的 `.jn` 声明头在独立局部上下文内自检，既阻断假 E0347/E0345 级联，又保留 `E0114-N45`（`E0344`）等真实 `.jn` 声明/体内诊断
  const activePoisoned: readonly PoisonedImplFn[] =
    pkg !== null && pkg.entry?.canonical !== undefined && core === pkg.entry.canonical.core
      ? pkg.entry.canonical.poisonedImplFns
      : (synthCanonical?.poisonedImplFns ?? precomputedCanonical?.poisonedImplFns ?? []);
  const poisonBodyDiags: SemaDiagnostic[] = [];
  if (activePoisoned.length > 0) {
    const imSource = pkg !== null && pkg.entry?.implFile != null ? coreOf(pkg.entry.implFile) : rawCore;
    const poisonItems: CoreTopDecl[] = [];
    for (const it of imSource.items) {
      if (it.kind === "ImportDecl" || it.kind === "ImportCDecl") poisonItems.push(it);
    }
    const groupedImpls = new Map<CoreImplDecl, CoreFnDecl[]>();
    for (const p of activePoisoned) {
      if (p.implDecl === null) {
        poisonItems.push(p.fn);
      } else {
        let list = groupedImpls.get(p.implDecl);
        if (list === undefined) {
          list = [];
          groupedImpls.set(p.implDecl, list);
        }
        list.push(p.fn);
      }
    }
    for (const [imp, fns] of groupedImpls) {
      poisonItems.push({ ...imp, members: fns });
    }
    const poisonFile: CoreModuleFile = {
      kind: "ModuleFile",
      module: core.module,
      items: poisonItems,
      span: imSource.span,
    };
    if (core.pkgId !== undefined && core.pkgModKey !== undefined) {
      stampModuleIdentity(poisonFile, core.pkgId, core.pkgModKey);
    }
    const pRes = resolveModule(poisonFile, [core], loadedModules, scope);
    const pDecl = checkDeclRulesWithIndex(
      poisonFile,
      [core, ...externalDecls],
      null,
      pRes.diagnostics,
      pRes.declRefs,
      pkgLabels,
      [poisonFile, core, ...externalDecls],
      allowVnext,
      entryImplFilter,
      effectivePtrBytes,
      constFnImplFiles,
    );
    const suppressDup = (c: string | null): boolean =>
      c !== null && (c.startsWith("E0317") || c.startsWith("E0507") || c.startsWith("E0511"));
    for (const d of [...pRes.diagnostics, ...pDecl.diagnostics]) {
      if (!suppressDup(d.code)) poisonBodyDiags.push(d);
    }
  }
  // S2.4-2（next/03 §13、P-04 第 1 步）：gc_policy 有效策略、forbid 禁令（E0520）与强引用类型图 G_S SCC（W0308）
  const resolvedGcPolicy = resolveEffectiveGcPolicy(pkg, gcOpts);
  const gcForbidDiags = checkGcForbidPolicy(core, coreBps, pkg, resolvedGcPolicy);
  const gcCycleDiags = checkGcStrongCycles({
    core,
    coreBps,
    pkg,
    declIdx: declRes.idx,
    pkgLabels,
    nameFiles,
    policy: resolvedGcPolicy,
    providerTable: entryProviderTable,
  }).diagnostics;

  // FFI-1（P-02 §4.1/§4.4/§5.4）：块级 mask [Unsafe]、@unsafe_api 与 E0610/E0611/E0612 唯一负责模块
  const entryPkgGrant = pkg !== null && pkg.entry !== null ? (pkg.grants.get(packageOf(pkg.entry)) ?? new Set<string>()) : null;
  const ffiUnsafeDiags = checkUnsafeBoundary({
    file: core,
    pairedBlueprints: coreBps,
    idx: declRes.idx,
    declRefs: resolved.declRefs,
    hasUnsafeGrant: entryPkgGrant?.has("Unsafe") ?? false,
    checkSingleFileMaskGrant: pkg === null,
  });

  // FVM-1 / D498 / D499（P-41 / R01 §3.1 / R05 §2.2）：循环 invariant / decreases 与函数 decreases 纯度检查（E0801）；
  // 若调用方要求推迟（配对 .jni 各段，含 jenny_decl 与 jenny_test），返回 runSpecPurity 供其在 .jn 遍产出完整效果集后统一执行
  const hasSpecs = hasSpecClauses(core);
  const specPurityEffects = effects ?? (hasSpecs ? inferSingle(core) : undefined);
  const runSpecPurity = (overrideEffects?: EffectReport): SemaDiagnostic[] =>
    checkSpecPurity({
      file: core,
      idx: declRes.idx,
      declRefs: resolved.declRefs,
      effects: overrideEffects ?? specPurityEffects,
      pkg,
    });
  const specPurityDiags = deferSpecPurity ? [] : runSpecPurity();

  const rawDiags: SemaDiagnostic[] = [
    ...spinDiags,
    ...depSpinDiags,
    ...resolvedDiagsDedup,
    ...depBpOwnDiags,
    ...ownership.diagnostics,
    ...checkForbiddenTypes(file),
    ...checkTypeWellformed(core, allowVnext),
    ...declDiags,
    ...ffiUnsafeDiags,
    ...specPurityDiags,
    ...checkMissingEnsures(file, blueprints, allPkgCores),
    ...checkBounds(core),
    ...pkgDiags,
    ...poisonBodyDiags,
    ...depGateDiags,
    ...gcForbidDiags,
    ...gcCycleDiags,
  ];
  return {
    diagnostics: applySafeSuppressions(core, rawDiags, { enableStmt: true, emitUnused: true }),
    unknownSites: ownership.unknownSites,
    flowImpls: ownership.flowImpls,
    ...(effects !== undefined ? { effects } : {}),
    ...(deferSpecPurity && hasSpecs ? { runSpecPurity } : {}),
  };
}
