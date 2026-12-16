// ============================================================================
// sema/check —— C2 语义入口
// 解析成功后的模块走到这里：名字解析（E0111 / E0316–E0318，S4）先于 desugar，
// 再跑直线所有权，加上 E0107 / E0108 与类型良构（E03xx / W03xx）。
// E0104 要两份文件，由调用方把蓝图和实现分开传入。
// 带 E0105 的段不应调用这里。
// ============================================================================

import type { ModuleFile } from "../frontend/surface_ast.ts";
import { coreOf } from "../core/lower.ts";
import { moduleKeyOf, pkgModKeyOf, stampModuleIdentity } from "../core/ast.ts";
import type { CallInst, FnDecl, ModuleFile as CoreModuleFile, SpunFnOrigin } from "../core/ast.ts";
import { NON_CHILD_KEYS, withStampRollback } from "../core/ast.ts";
import { buildBorrowCfg } from "../verify/borrow_cfg/build.ts";
import { assertTypeKeys, resolveModule } from "../resolve/resolver.ts";
import { pairedBpForImpl, scopeForPkg, stampPackage } from "../resolve/stamp_package.ts";
import type { SemaDiagnostic } from "../diagnostics/sema_diag.ts";
import { checkOwnership, type FlowImpl, type FnDropFacts } from "../verify/ownership_checker.ts";
import { skipMark, skipRollback } from "../verify/skip_audit.ts";
import { checkForbiddenTypes, checkMissingEnsures, checkMissingImpls, checkPrivateInBlueprint } from "../verify/syntax_checker.ts";
import { checkTypeWellformed, isWarningCode } from "../verify/type_wellformed.ts";
import { checkDeclRules, checkDeclRulesWithIndex, checkPackageImplOverlap, typedCore } from "../verify/decl_check.ts";
import { buildIndex } from "../verify/decl_check/decl_index.ts";
import { FIX, W0309 } from "../verify/decl_check/codes.ts";
import { assertTyCoverage } from "../verify/ty_coverage.ts";
import { featureGate } from "../frontend/feature_gate.ts";
import { blueprintSignatureMismatches } from "../frontend/blueprint_signature.ts";
import { checkBounds } from "../verify/bounds_prover.ts";
import { buildVisibleImplFilter, checkModuleGraph, checkOrphanImpls, collectImportedModules, packageOf, pkgLabelsFor, type ImplVisibilityFilter, type LoadedModule, type LoadedPackage } from "../module/package.ts";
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
import { attachSpunRelatedSpans, findUnwovenSpinSites, makeEvalConstKeyForIdx, weaveSpinModule, type SpunFileOutput } from "./spin_weaver.ts";
import { canonicalImplTargetKey, collectModuleAliases, spinTemplateIdentityKey } from "./type_subst.ts";
import { printType } from "../frontend/ast_printer.ts";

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
  /** S3-Spin-4：编织 `.spun` 具体实例后的入口模块 Core AST（无实例时同原 core） */
  readonly wovenCore?: CoreModuleFile;
  /** S3-Spin-4：依赖模块/同包模块编织 `.spun` 后的 Core AST 覆写表（供 jrt / C99 / 效果推导消费） */
  readonly wovenDepCores?: ReadonlyMap<LoadedModule, CoreModuleFile>;
  /** S3-Spin-4：本次编织产出的 `.spun` 文件清单 */
  readonly spunFiles?: readonly SpunFileOutput[];
  /** S3-Spin-4：内存态 `.spun` 源码表（供未落盘场景诊断行渲染） */
  readonly spunSourcesByPath?: ReadonlyMap<string, string>;
}

export interface SpinWeaveOptions {
  /** 是否将 `.spun/` 产物落盘（进程内 API 默认 false；`jenny build` 默认 true；`check`/`run`/`test` 经 `--emit-spun` 开启） */
  readonly emitSpunToDisk?: boolean;
  /** 落盘项目根目录（有清单时默认 `pkg.rootDir`） */
  readonly projectRoot?: string;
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
  spinWeaveOpts?: SpinWeaveOptions,
): SemaDiagnostic[] {
  return checkModuleReport(file, blueprints, fileStem, pkg, allowVnext, gcOpts, targetPtrBytes, targetOverrides, preSemaDiags, spinWeaveOpts).diagnostics;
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
  spinWeaveOpts?: SpinWeaveOptions,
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
  const core = coreOf(file);
  if (!isJniFile) {
    // 零残留防线（设计卡 FC-1 / step0_notes #2）：进入 resolveModule 前断言无未裁剪 @spin if
    assertNoUnprunedSpinIf(core);
  }
  const coreBps = blueprints.map(coreOf);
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
        for (const f of [dep.file, dep.implFile, dep.bpFile]) {
          if (f === null || f === undefined) continue;
          for (const g of moduleGateDiags(f)) {
            depGateDiags.push({ code: g.code, message: `导入的模块 \`${dep.module}\` 用了尚未放开的特性：${g.message}`, fixRecipe: g.fixRecipe, span: g.span });
          }
        }
      }
    }
  }
  for (const dep of depMods) externalDecls.push(coreOf(dep.file));
  const allExternalDecls = [...coreBps, ...externalDecls];
  // 名字解析的“蓝图可用”范围是包里全部已装载的模块（含还没导入的，如 `import std.nope` 时的 `std` 各模块），不止入口导入闭包；
  // decl_check 的声明索引仍只用导入闭包（externalDecls）
  const loadedModules = pkg !== null ? pkg.modules.filter((m) => m !== pkg.entry).map((m) => coreOf(m.file)) : [];
  // 包作用域：导入路径只在调用方包自己的名字空间里解析（本包模块、本包 [dependencies] 的别名、内置 std）
  const scope = pkg !== null ? scopeForPkg(pkg) : undefined;
  // 依赖模块的流摘要用与被检单元相同的名字表文件集，同名异源声明的唯一名在两处一致，摘要的键才不串
  const nameFiles = [core, ...allExternalDecls];
  const pkgLabels = pkg !== null ? pkgLabelsFor(pkg) : undefined;
  // 类型身份（S2.1b-4 D56，设计 §4.4；D72 前置）：先对包内全部模块写类型身份，确保依赖实现定型时所引用的跨模块声明均已带 declKey
  const pkgUnstamped = pkg !== null ? stampPackage(pkg) : [];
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
  // S3-Spin-4：跨模块 `.spun` 编织产物、全包实例化计数（W0309）、诊断回指与内存态源码
  const wovenDepCores = new Map<LoadedModule, CoreModuleFile>();
  const allInstantiatedTemplates = new Set<string>();
  const spunFiles: SpunFileOutput[] = [];
  const allSpunOriginsByPath = new Map<string, readonly SpunFnOrigin[]>();
  const allSpunSourcesByPath = new Map<string, string>();
  const emitSpunToDisk = spinWeaveOpts?.emitSpunToDisk === true;
  const effectiveProjectRoot = spinWeaveOpts?.projectRoot ?? pkg?.rootDir;
  const entryPkgId = pkg?.entry?.pkgId ?? "";
  let pkgW0309Incomplete = false;

  const modByKeyMap = new Map<string, LoadedModule>();
  if (pkg !== null) {
    for (const m of pkg.modules) {
      modByKeyMap.set(m.pkgModKey, m);
      modByKeyMap.set(moduleKeyOf(coreOf(m.file)), m);
    }
  }
  const implFilterForMod = (mk: string): ImplVisibilityFilter | undefined => {
    if (pkg === null) return undefined;
    const hit = modByKeyMap.get(mk);
    return hit !== undefined ? buildVisibleImplFilter(pkg, hit) : undefined;
  };
  const mergeSpunMeta = (w: ReturnType<typeof weaveSpinModule>): void => {
    for (const k of w.instantiatedTemplateKeys) allInstantiatedTemplates.add(k);
    if (w.spunFile !== null) spunFiles.push(w.spunFile);
    for (const [p, os] of w.spunOriginsByPath) allSpunOriginsByPath.set(p, os);
    for (const [p, s] of w.spunSourcesByPath) allSpunSourcesByPath.set(p, s);
  };
  const probeBpTestInstantiations = (
    bpTest: CoreModuleFile,
    bpDecls: readonly CoreModuleFile[],
    subMods: readonly CoreModuleFile[],
    loadedForTest: readonly CoreModuleFile[],
    implFiles: readonly CoreModuleFile[],
    filter: ImplVisibilityFilter | undefined,
  ): void => {
    const mark = skipMark();
    try {
      withStampRollback(() => {
        const tExt = [...bpDecls, ...subMods];
        const tRes = resolveModule(bpTest, bpDecls, loadedForTest, scope, true);
        const tDecl = checkDeclRulesWithIndex(bpTest, tExt, null, tRes.diagnostics, tRes.declRefs, pkgLabels, [bpTest, ...tExt], allowVnext, filter, effectivePtrBytes, implFiles);
        const tWeave = weaveSpinModule({
          core: bpTest,
          blueprints: bpDecls,
          allExternalDecls: tExt,
          loadedModules: loadedForTest,
          templateImplFiles: implFiles,
          idx: tDecl.idx,
          declRefs: tRes.declRefs,
          target: effectiveTarget,
          scope,
          pkgLabels,
          nameFiles: [bpTest, ...tExt],
          allowVnext,
          emitSpunToDisk: false,
          entryImplFilter: filter,
          implFilterForMod,
          allVisibleFiles: allPkgCores.length > 0 ? allPkgCores : [bpTest, ...tExt],
        });
        for (const k of tWeave.instantiatedTemplateKeys) allInstantiatedTemplates.add(k);
      });
    } finally {
      skipRollback(mark);
    }
  };

  for (const dep of depMods) {
    if (dep.parseDiags !== undefined && dep.parseDiags.length > 0) {
      if (dep.pkgId === entryPkgId) pkgW0309Incomplete = true;
      continue;
    }
    harvested.push(dep);
    const depSubMods = collectImportedModules(pkg!, dep).map((m) => coreOf(m.file));
    const depImplFilter = buildVisibleImplFilter(pkg!, dep);
    const depLoaded = allPkgCores.filter((f) => f !== coreOf(dep.file));
    const depBpRaw = dep.bpFile !== null && dep.bpFile !== undefined ? coreOf(dep.bpFile) : null;
    if (depBpRaw !== null && hasTraitDefaultBody(depBpRaw)) {
      const depBpFile = dep.implFile !== null && dep.implFile !== undefined ? pairedBpForImpl(depBpRaw, coreOf(dep.implFile)) : depBpRaw;
      const bpRes = resolveModule(depBpFile, [], depLoaded, scope);
      const bpIdx = !typedCore.has(depBpFile)
        ? checkDeclRulesWithIndex(depBpFile, depSubMods, null, bpRes.diagnostics, bpRes.declRefs, pkgLabels, nameFiles, false, depImplFilter, effectivePtrBytes).idx
        : undefined;
      const bpOwn = checkOwnership(
        buildBorrowCfg(traitDefaultOnly(depBpFile), bpRes.opaque, [depBpFile, ...depSubMods], bpRes.declRefs, nameFiles, pkgLabels, bpIdx, depImplFilter),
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
      // 台账 D72 根治：依赖实现须在真实定型的 Core AST 上推导 FlowImpl（写入 ty/coerce/inst 且用与被检单元一致的 nameFiles 建唯一名表），
      // 同一 LoadedPackage 内每份 depImpl 至多定型一次（typedCore 守卫）；依赖模块自身的不相关诊断不泄漏到调用方
      const depSubImpls = collectImportedModules(pkg!, dep).flatMap((m) => (m.implFile != null ? [coreOf(m.implFile)] : []));
      const depDeclRes = !typedCore.has(depImpl)
        ? checkDeclRulesWithIndex(depImpl, depExtDecls, null, depRes.diagnostics, depRes.declRefs, pkgLabels, nameFiles, false, depImplFilter, effectivePtrBytes, depSubImpls)
        : undefined;
      if (dep.pkgId === entryPkgId && depDeclRes !== undefined && depDeclRes.diagnostics.some((d) => d.code !== null && !isWarningCode(d.code))) {
        pkgW0309Incomplete = true;
      }
      const depIdxForWeave = depDeclRes?.idx ?? buildIndex([depImpl, ...depExtDecls], pkgLabels, nameFiles, depImplFilter, effectivePtrBytes, depSubImpls);
      // step0_notes #3：依赖模块内部调用自己的 `@spin fn` 时同样先纺纱再推导 FlowImpl、析构事实与效果
      const depWeave = weaveSpinModule({
        core: depImpl,
        blueprints: depBp,
        allExternalDecls: depExtDecls,
        loadedModules: depLoaded,
        templateImplFiles: [depImpl, ...depSubImpls],
        idx: depIdxForWeave,
        declRefs: depRes.declRefs,
        target: effectiveTarget,
        scope,
        pkgLabels,
        nameFiles,
        allowVnext: false,
        emitSpunToDisk,
        projectRoot: effectiveProjectRoot,
        moduleDiskName: dep.module || undefined,
        entryImplFilter: depImplFilter,
        implFilterForMod,
        allVisibleFiles: allPkgCores,
      });
      mergeSpunMeta(depWeave);
      const activeDepImpl = depWeave.didWeave ? depWeave.wovenCore : depImpl;
      const activeDepRes = depWeave.didWeave ? depWeave.wovenResolved! : depRes;
      const activeDepIdx = depWeave.didWeave ? depWeave.wovenDeclRes!.idx : depDeclRes?.idx;
      if (depWeave.didWeave) {
        wovenDepCores.set(dep, activeDepImpl);
      }
      // 设计卡 §3.1：依赖模块编织诊断无条件并入 depSpinDiags，即使 didWeave === false（如 FC-R1b/FC-R2/FC-R3/上限中止）也不得静默丢弃
      for (const d of depWeave.diagnostics) depSpinDiags.push(d);
      const depOwn = checkOwnership(
        buildBorrowCfg(activeDepImpl, activeDepRes.opaque, depExtDecls, activeDepRes.declRefs, nameFiles, pkgLabels, activeDepIdx, depImplFilter),
        externalImpls,
        undefined,
        depWeave.w0203ExemptSpans,
      );
      for (const [k, v] of depOwn.flowImpls) externalImpls.set(k, v);
      dropFacts.push(...depOwn.dropFacts);
      if (dep.pkgId === entryPkgId && dep.bpTestFile != null) {
        probeBpTestInstantiations(coreOf(dep.bpTestFile), depBp, depSubMods, depLoaded, [depImpl, ...depSubImpls], depImplFilter);
      }
    }
  }
  const entryImplFilter = pkg !== null && pkg.entry !== null ? buildVisibleImplFilter(pkg, pkg.entry) : undefined;
  // 本模块配对 .jni 中带默认方法体的 TraitDecl（仅抽取 TraitDecl 默认体检查 K1-I0 与推导 FlowImpl，不泄漏也不重报 .jni 其余声明诊断）
  for (const bp of coreBps) {
    if (!hasTraitDefaultBody(bp)) continue;
    const bpRes = resolveModule(bp, [], loadedModules, scope);
    const bpIdx = !typedCore.has(bp)
      ? checkDeclRulesWithIndex(bp, externalDecls, null, bpRes.diagnostics, bpRes.declRefs, pkgLabels, nameFiles, allowVnext, entryImplFilter, effectivePtrBytes).idx
      : undefined;
    const bpOwn = checkOwnership(
      buildBorrowCfg(traitDefaultOnly(bp), bpRes.opaque, [bp, ...externalDecls], bpRes.declRefs, nameFiles, pkgLabels, bpIdx, entryImplFilter),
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
      if (m.parseDiags !== undefined && m.parseDiags.length > 0) {
        if (m.pkgId === entryPkgId) pkgW0309Incomplete = true;
        moduleStatus.push({ module: m, status: "reported" });
        continue;
      }
      if ([m.file, m.implFile, m.bpFile].some((f) => f != null && moduleGateDiags(f).length > 0)) {
        if (m.pkgId === entryPkgId) pkgW0309Incomplete = true;
        moduleStatus.push({ module: m, status: "gated" });
        continue;
      }
      const implCore = m.implFile != null ? coreOf(m.implFile) : null;
      const bpRaw = m.bpFile != null ? coreOf(m.bpFile) : null;
      const runImpl = implCore !== null;
      const runBp = bpRaw !== null && hasTraitDefaultBody(bpRaw);
      if (!runImpl && !runBp && m.bpTestFile == null) continue;
      const subMods = collectImportedModules(pkg, m).map((x) => coreOf(x.file));
      const subImpls = collectImportedModules(pkg, m).flatMap((x) => (x.implFile != null ? [coreOf(x.implFile)] : []));
      const mImplFilter = buildVisibleImplFilter(pkg, m);
      const loaded = allPkgCores.filter((f) => f !== coreOf(m.file));
      const mark = skipMark();
      let reported = false;
      // 名字解析写下的身份戳在本遍结束时恢复（见 withStampRollback）：补齐遍对包内语法树不留身份副作用
      try {
        withStampRollback(() => {
          if (runBp) {
            const bpFile = implCore !== null ? pairedBpForImpl(bpRaw!, implCore) : bpRaw!;
            const names = [bpFile, ...subMods];
            const res = resolveModule(bpFile, [], loaded, scope);
            const dr = !typedCore.has(bpFile) ? checkDeclRulesWithIndex(bpFile, subMods, null, res.diagnostics, res.declRefs, pkgLabels, names, false, mImplFilter, effectivePtrBytes) : undefined;
            if (dr !== undefined && dr.diagnostics.some((d) => d.code !== null && !isWarningCode(d.code))) reported = true;
            dropFacts.push(...checkOwnership(buildBorrowCfg(traitDefaultOnly(bpFile), res.opaque, names, res.declRefs, names, pkgLabels, dr?.idx, mImplFilter), new Map(externalImpls)).dropFacts);
          }
          if (runImpl) {
            const bp = bpRaw !== null ? [pairedBpForImpl(bpRaw, implCore!)] : [];
            const ext = [...bp, ...subMods];
            const names = [implCore!, ...ext];
            const res = resolveModule(implCore!, bp, loaded, scope);
            const dr = !typedCore.has(implCore!) ? checkDeclRulesWithIndex(implCore!, ext, null, res.diagnostics, res.declRefs, pkgLabels, names, false, mImplFilter, effectivePtrBytes, subImpls) : undefined;
            if (dr !== undefined && dr.diagnostics.some((d) => d.code !== null && !isWarningCode(d.code))) reported = true;
            const mIdxForWeave = dr?.idx ?? buildIndex([implCore!, ...ext], pkgLabels, names, mImplFilter, effectivePtrBytes, subImpls);
            // step0_notes #3 & #6：补齐遍同样纺纱，确保析构事实/效果完整并统计同包其他模块对入口 pub @spin fn 的实例化
            const mWeave = weaveSpinModule({
              core: implCore!,
              blueprints: bp,
              allExternalDecls: ext,
              loadedModules: loaded,
              templateImplFiles: [implCore!, ...subImpls],
              idx: mIdxForWeave,
              declRefs: res.declRefs,
              target: effectiveTarget,
              scope,
              pkgLabels,
              nameFiles: names,
              allowVnext: false,
              emitSpunToDisk: false,
              entryImplFilter: mImplFilter,
              implFilterForMod,
              allVisibleFiles: allPkgCores,
            });
            for (const k of mWeave.instantiatedTemplateKeys) allInstantiatedTemplates.add(k);
            const activeMCore = mWeave.didWeave ? mWeave.wovenCore : implCore!;
            const activeMRes = mWeave.didWeave ? mWeave.wovenResolved! : res;
            const activeMIdx = mWeave.didWeave ? mWeave.wovenDeclRes!.idx : dr?.idx;
            if (mWeave.didWeave) wovenDepCores.set(m, activeMCore);
            dropFacts.push(...checkOwnership(buildBorrowCfg(activeMCore, activeMRes.opaque, ext, activeMRes.declRefs, names, pkgLabels, activeMIdx, mImplFilter), new Map(externalImpls), undefined, mWeave.w0203ExemptSpans).dropFacts);
          }
          if (m.pkgId === entryPkgId && m.bpTestFile != null) {
            const bp = bpRaw !== null ? [bpRaw] : [];
            probeBpTestInstantiations(coreOf(m.bpTestFile), bp, subMods, loaded, [...(implCore !== null ? [implCore] : []), ...subImpls], mImplFilter);
          }
        });
      } finally {
        skipRollback(mark);
      }
      if (reported) {
        if (m.pkgId === entryPkgId) pkgW0309Incomplete = true;
        moduleStatus.push({ module: m, status: "reported" });
      }
    }
  }
  const resolved = resolveModule(core, coreBps, loadedModules, scope);
  const unstamped = [...resolved.unstamped, ...pkgUnstamped];
  assertTypeKeys(unstamped, "名字解析之后");
  // S3-Spin-3：收集跨模块依赖 .jn 实现体（含当前配对入口的 .jn 实现体，供 .jni 中的 pub const = f(...) 查找 const fn 体）
  const constFnImplFiles: CoreModuleFile[] = [];
  for (const dep of depMods) {
    if (dep.implFile !== null && dep.implFile !== undefined) {
      constFnImplFiles.push(coreOf(dep.implFile));
    }
  }
  if (pkg !== null && pkg.entry !== null && pkg.entry.implFile !== null && pkg.entry.implFile !== undefined) {
    const entryImpl = coreOf(pkg.entry.implFile);
    if (entryImpl !== core && !constFnImplFiles.includes(entryImpl)) {
      constFnImplFiles.push(entryImpl);
    }
  }
  // B-α：decl 检查先于借用控制流构造——注解表（iter 源宿主、运算定型宽）由 borrow_cfg/gen 消费；同份 DeclIndex 透传给 borrow_cfg 共用
  const declRes = checkDeclRulesWithIndex(core, allExternalDecls, fileStem, resolved.diagnostics, resolved.declRefs, pkgLabels, undefined, allowVnext, entryImplFilter, effectivePtrBytes, constFnImplFiles);
  // S3-Spin-4（第 4 步）：展开主模块/jenny_test 的 `@spin fn` 调用点与函数作值点，二次解析与单次定型 `.spun` 具体实例
  const entryWeave = weaveSpinModule({
    core,
    blueprints: coreBps,
    allExternalDecls,
    loadedModules,
    templateImplFiles: constFnImplFiles,
    idx: declRes.idx,
    declRefs: resolved.declRefs,
    target: effectiveTarget,
    scope,
    pkgLabels,
    nameFiles,
    allowVnext,
    emitSpunToDisk,
    projectRoot: effectiveProjectRoot,
    moduleDiskName: (() => {
      const base = pkg?.entry?.module || fileStem || undefined;
      if (base === undefined) return undefined;
      return isJniFile ? `${base}_test` : base;
    })(),
    entryImplFilter,
    implFilterForMod,
    allVisibleFiles: allPkgCores.length > 0 ? allPkgCores : [core, ...allExternalDecls],
  });
  mergeSpunMeta(entryWeave);
  if (!isJniFile && pkg !== null && pkg.entry !== null && pkg.entry.bpTestFile != null) {
    // step0_notes #6：统计配对 `.jni` `jenny_test` 中的 `pub @spin fn` 实例化，避免对仅有蓝图测试实例的模板误报 W0309
    probeBpTestInstantiations(
      coreOf(pkg.entry.bpTestFile),
      [core, ...coreBps],
      externalDecls,
      loadedModules,
      [core, ...constFnImplFiles],
      entryImplFilter,
    );
  }
  const activeCore = entryWeave.didWeave ? entryWeave.wovenCore : core;
  const activeResolved = entryWeave.didWeave ? entryWeave.wovenResolved! : resolved;
  const activeDeclIdx = entryWeave.didWeave ? entryWeave.wovenDeclRes!.idx : declRes.idx;
  const activeNameFiles = entryWeave.didWeave ? [activeCore, ...allExternalDecls] : nameFiles;
  if (entryWeave.didWeave && pkg !== null && pkg.entry !== null) {
    wovenDepCores.set(pkg.entry, activeCore);
  }
  // 合并第 3 步（严格调用方 implFilter）与第 4 步（`.spun` 展开体）诊断并去重
  const declDiags: SemaDiagnostic[] = [...declRes.diagnostics, ...entryWeave.diagnostics];
  const resolvedDiags: SemaDiagnostic[] = [...resolved.diagnostics];
  if (entryWeave.didWeave) {
    const diagKey = (d: SemaDiagnostic): string => `${d.code}|${d.span.file}|${d.span.startLine}:${d.span.startCol}|${d.message}`;
    const seenRes = new Set(resolvedDiags.map(diagKey));
    for (const d of activeResolved.diagnostics) {
      if (!seenRes.has(diagKey(d))) { seenRes.add(diagKey(d)); resolvedDiags.push(d); }
    }
    const seenDecl = new Set(declDiags.map(diagKey));
    for (const d of entryWeave.wovenDeclRes!.diagnostics) {
      if (!seenDecl.has(diagKey(d))) { seenDecl.add(diagKey(d)); declDiags.push(d); }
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
    featureGate(file).length > 0 ||
    checkTypeWellformed(activeCore).some((d) => d.code !== null && d.code.startsWith("E0109"));
  // P-35 S2.3-1d：复用同一 applySafeSuppressions 过滤被合法 `@safe` 放行的 E0329，保证 `@safe` 函数仍受覆盖不变式守门
  let preFiltered = applySafeSuppressions(activeCore, [...spinDiags, ...depSpinDiags, ...resolvedDiags, ...declDiags], { enableStmt: true, emitUnused: false });
  // 设计卡 FC-R8：编织后失败关闭断言——本模块尚无错误级诊断且未命中门禁时，非模板体内若仍残留指向 `isSpin === true` 模板的调用点或作值点，直接报 E0355；
  // 不再用 `fn.body !== null` 豁免跨模块 `.jni` 声明，仅对纯 `.jni` 无配对实现体检查放行
  if (!(isJniFile && constFnImplFiles.length === 0) && !moduleGated && !preFiltered.some((d) => d.code !== null && !isWarningCode(d.code))) {
    const unwoven = findUnwovenSpinSites(activeCore, activeResolved.declRefs);
    if (unwoven.length > 0) {
      for (const u of unwoven) {
        declDiags.push({
          code: "E0355_SPIN_EVAL_ERROR",
          message: `内部失败关闭：\`@spin fn ${u.fnName}\` 的调用点或函数作值点在纺纱阶段未被编织展开（R19 §5.1）`,
          fixRecipe: "检查模板调用点或函数作值点是否提供了完整具体类型实参。",
          span: u.span,
        });
      }
      preFiltered = applySafeSuppressions(activeCore, [...spinDiags, ...depSpinDiags, ...resolvedDiags, ...declDiags], { enableStmt: true, emitUnused: false });
    }
  }
  if (!moduleGated && !preFiltered.some((d) => d.code !== null && !isWarningCode(d.code))) {
    const typeNames = new Set<string>();
    for (const f of [activeCore, ...allExternalDecls]) {
      for (const it of f.items) {
        if (it.kind === "StructDecl" || it.kind === "EnumDecl" || it.kind === "ErrorDecl" || it.kind === "TraitDecl" || it.kind === "TypeAliasDecl") typeNames.add(it.name);
      }
    }
    assertTyCoverage(activeCore, activeResolved.opaque, typeNames);
  }
  const ownership = checkOwnership(
    buildBorrowCfg(activeCore, activeResolved.opaque, allExternalDecls, activeResolved.declRefs, activeNameFiles, pkgLabels, activeDeclIdx, entryImplFilter),
    externalImpls,
    undefined,
    entryWeave.w0203ExemptSpans,
  );
  entryFacts.push(...ownership.dropFacts);
  // 被检文件自身有错误时，入口模块的事实可能不全：按 reported 归类（FC-2 / FC-3）；命中门禁的入口本遍已报门禁错误，同样按 reported，
  // 只有放开 vNext 检查时（门禁不报）才按 gated
  const isErr = (d: SemaDiagnostic): boolean => d.code !== null && !isWarningCode(d.code);
  const entryHasErr = preFiltered.some(isErr) || resolvedDiags.some(isErr) || ownership.diagnostics.some(isErr);
  if (pkg !== null && pkg.entry !== null) {
    if (entryHasErr) moduleStatus.push({ module: pkg.entry, status: "reported" });
    else if (moduleGated) moduleStatus.push({ module: pkg.entry, status: allowVnext ? "gated" : "reported" });
  }
  const posKey = (s: SourceSpan): string => `${resolvePath(s.file)}:${s.startLine}:${s.startCol}`;
  const byPos = new Map<string, FnDropFacts[]>();
  for (const f of entryFacts) {
    const k = posKey(f.body.span);
    byPos.set(k, [...(byPos.get(k) ?? []), f]);
  }
  // 本遍覆盖的入口函数体：落在被检文件或其配对蓝图某个顶层声明的行区间内
  const coveredItems = [activeCore, ...coreBps].flatMap((f) => f.items.map((it) => ({ file: resolvePath(it.span.file), span: it.span })));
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
  if (pkg !== null && pkg.entry !== null) for (const f of [activeCore, ...coreBps]) collectInst(f);
  const instAt = (s: SourceSpan): CallInst | undefined => instByPos.get(spanKey(s));
  const sigma: DropSigma = {
    facts: dropFacts,
    status: moduleStatus,
    ...(pkg !== null && pkg.entry !== null ? { entry: { module: pkg.entry, byPos, posKey, covered, instAt } } : {}),
  };
  const pkgDiags: SemaDiagnostic[] = [];
  let effects: EffectReport | undefined;
  if (pkg !== null) {
    effects = inferEffects(pkg, sigma, wovenDepCores.size > 0 ? wovenDepCores : undefined);
    // 包级诊断不按当前文件过滤：装载闭包内任何模块的违规都计入（jenny.ts 按 span 去重，
    // 跨文件落点由 paired 通道用目标文件行渲染）
    for (const d of [...checkModuleGraph(pkg), ...checkOrphanImpls(pkg, (m) => (wovenDepCores.get(m) ?? coreOf(m.file)).items), ...effects.diags]) {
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
      // 台账 D199 / D194～D198：配对一致性（E0114 / E0115）在名字解析与 stampPackage 之后按类型身份比较
      if (m.bpFile != null && m.implFile != null && m.pairClean === true) {
        for (const mm of blueprintSignatureMismatches(coreOf(m.bpFile), coreOf(m.implFile), allModCores)) {
          pkgDiags.push({ code: mm.code, message: mm.message, fixRecipe: mm.fixRecipe, span: mm.span });
        }
      }
    }
    for (const files of byPkg.values()) pkgDiags.push(...checkPackageImplOverlap(files));
  } else if (coreBps.length > 0 && file.span.file.endsWith(".jn")) {
    // 无包图（内存单元 / 差分变异体）：同样经同一定义检查配对一致性与 .jni 顶层私有声明（D77 ①）
    for (const bp of blueprints) {
      for (const d of checkPrivateInBlueprint(bp)) pkgDiags.push(d);
    }
    const bpMerged: CoreModuleFile = coreBps.length === 1
      ? coreBps[0]!
      : { ...coreBps[0]!, items: coreBps.flatMap((x) => x.items) };
    for (const mm of blueprintSignatureMismatches(bpMerged, core, [])) {
      pkgDiags.push({ code: mm.code, message: mm.message, fixRecipe: mm.fixRecipe, span: mm.span });
    }
  }
  // R19 §5.3 / step0_notes #6 / 设计卡 K1：W0309_UNINSTANTIATED_PUB_SPIN_FN（全包无任何实例的 pub @spin fn 警告，统一使用 spinTemplateIdentityKey；包内有模块异常/门禁中断时抑制）
  const w0309Diags: SemaDiagnostic[] = [];
  if (!isJniFile && !pkgW0309Incomplete && !moduleGated && !entryHasErr) {
    const curModKey = moduleKeyOf(core);
    const sameModBps = coreBps.filter((b) => moduleKeyOf(b) === curModKey);
    const w0309Aliases = collectModuleAliases([core, ...sameModBps], [core, ...allExternalDecls]);
    const w0309EvalConstKey = makeEvalConstKeyForIdx(activeDeclIdx);
    const w0309KeyOpts = {
      aliases: w0309Aliases,
      evalConstKey: w0309EvalConstKey,
      targetPtrBytes: effectivePtrBytes,
      inherentOnly: true,
    } as const;
    const bpPubKeys = new Set<string>();
    for (const bp of sameModBps) {
      for (const it of bp.items) {
        if (it.kind === "FnDecl" && it.isSpin === true && it.vis === "pub") {
          bpPubKeys.add(spinTemplateIdentityKey(curModKey, null, it.name));
        } else if (it.kind === "ImplDecl" && it.forType === null) {
          const ik = canonicalImplTargetKey(it, w0309KeyOpts);
          if (!ik.ok) continue;
          for (const m of it.members) {
            if (m.kind === "FnDecl" && m.isSpin === true && m.vis === "pub") {
              bpPubKeys.add(spinTemplateIdentityKey(curModKey, ik.key, m.name));
            }
          }
        }
      }
    }
    const checkPubSpinFn = (fn: FnDecl, key: string, label: string, isPub: boolean): void => {
      if (!isPub || allInstantiatedTemplates.has(key)) return;
      w0309Diags.push({
        code: W0309,
        message: `公开模板 \`pub @spin fn ${label}\` 在当前包内未产生任何实例化，其展开体未经全量安全检查（R19 §5.3）`,
        fixRecipe: FIX[W0309],
        span: fn.span,
      });
    };
    for (const it of core.items) {
      if (it.kind === "FnDecl" && it.isSpin === true) {
        const key = spinTemplateIdentityKey(curModKey, null, it.name);
        checkPubSpinFn(it, key, it.name, it.vis === "pub" || bpPubKeys.has(key));
      } else if (it.kind === "ImplDecl" && it.forType === null) {
        const ik = canonicalImplTargetKey(it, w0309KeyOpts);
        if (!ik.ok) continue;
        const targetDisp = printType(it.target);
        for (const m of it.members) {
          if (m.kind === "FnDecl" && m.isSpin === true) {
            const key = spinTemplateIdentityKey(curModKey, ik.key, m.name);
            checkPubSpinFn(m, key, `${targetDisp}.${m.name}`, m.vis === "pub" || bpPubKeys.has(key));
          }
        }
      }
    }
  }
  // S2.4-2（next/03 §13、P-04 第 1 步）：gc_policy 有效策略、forbid 禁令（E0520）与强引用类型图 G_S SCC（W0308）
  const resolvedGcPolicy = resolveEffectiveGcPolicy(pkg, gcOpts);
  const gcForbidDiags = checkGcForbidPolicy(activeCore, coreBps, pkg, resolvedGcPolicy);
  const gcCycleDiags = checkGcStrongCycles({
    core: activeCore,
    coreBps,
    pkg,
    declIdx: activeDeclIdx,
    pkgLabels,
    nameFiles: activeNameFiles,
    policy: resolvedGcPolicy,
  }).diagnostics;

  // FFI-1（P-02 §4.1/§4.4/§5.4）：块级 mask [Unsafe]、@unsafe_api 与 E0610/E0611/E0612 唯一负责模块
  const entryPkgGrant = pkg !== null && pkg.entry !== null ? (pkg.grants.get(packageOf(pkg.entry)) ?? new Set<string>()) : null;
  const ffiUnsafeDiags = checkUnsafeBoundary({
    file: activeCore,
    pairedBlueprints: coreBps,
    idx: activeDeclIdx,
    declRefs: activeResolved.declRefs,
    hasUnsafeGrant: entryPkgGrant?.has("Unsafe") ?? false,
    checkSingleFileMaskGrant: pkg === null,
  });

  // FVM-1（P-41 / R01 §3.1 / R05 §2.2）：循环 invariant / decreases 与函数 decreases 纯度检查（E0801）
  const specPurityEffects = effects ?? (hasSpecClauses(activeCore) ? inferSingle(activeCore) : undefined);
  const specPurityDiags = checkSpecPurity({
    file: activeCore,
    idx: activeDeclIdx,
    declRefs: activeResolved.declRefs,
    effects: specPurityEffects,
    pkg,
  });

  const rawDiags: SemaDiagnostic[] = attachSpunRelatedSpans(
    [
      ...spinDiags,
      ...depSpinDiags,
      ...resolvedDiags,
      ...depBpOwnDiags,
      ...ownership.diagnostics,
      ...checkForbiddenTypes(file),
      ...checkTypeWellformed(activeCore, allowVnext),
      ...declDiags,
      ...ffiUnsafeDiags,
      ...specPurityDiags,
      ...checkMissingEnsures(file, blueprints),
      ...checkBounds(activeCore),
      ...pkgDiags,
      ...depGateDiags,
      ...gcForbidDiags,
      ...gcCycleDiags,
      ...w0309Diags,
    ],
    allSpunOriginsByPath,
  );
  return {
    diagnostics: applySafeSuppressions(activeCore, rawDiags, { enableStmt: true, emitUnused: true }),
    unknownSites: ownership.unknownSites,
    flowImpls: ownership.flowImpls,
    ...(effects !== undefined ? { effects } : {}),
    ...(entryWeave.didWeave ? { wovenCore: activeCore } : {}),
    ...(wovenDepCores.size > 0 ? { wovenDepCores } : {}),
    ...(spunFiles.length > 0 ? { spunFiles } : {}),
    ...(allSpunSourcesByPath.size > 0 ? { spunSourcesByPath: allSpunSourcesByPath } : {}),
  };
}
