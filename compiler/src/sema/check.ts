// ============================================================================
// sema/check —— C2 语义入口
// 解析成功后的模块走到这里：名字解析（E0111 / E0316–E0318，S4）先于 desugar，
// 再跑直线所有权，加上 E0107 / E0108 与类型良构（E03xx / W03xx）。
// E0104 要两份文件，由调用方把蓝图和实现分开传入。
// 带 E0105 的段不应调用这里。
// ============================================================================

import type { ModuleFile } from "../frontend/surface_ast.ts";
import { coreOf } from "../core/lower.ts";
import { pkgModKeyOf, stampModuleIdentity } from "../core/ast.ts";
import type { ModuleFile as CoreModuleFile } from "../core/ast.ts";
import { buildBorrowCfg } from "../verify/borrow_cfg/build.ts";
import { assertTypeKeys, resolveModule } from "../resolve/resolver.ts";
import { scopeForPkg, stampPackage } from "../resolve/stamp_package.ts";
import { checkOwnership, type FlowImpl, type SemaDiagnostic } from "../verify/ownership_checker.ts";
import { withSkipsMuted } from "../verify/skip_audit.ts";
import { checkForbiddenTypes, checkMissingEnsures, checkMissingImpls } from "../verify/syntax_checker.ts";
import { checkTypeWellformed, isWarningCode } from "../verify/type_wellformed.ts";
import { checkDeclRules, checkPackageImplOverlap } from "../verify/decl_check.ts";
import { assertTyCoverage } from "../verify/ty_coverage.ts";
import { featureGate } from "../frontend/feature_gate.ts";
import { blueprintSignatureMismatches } from "../frontend/blueprint_signature.ts";
import { checkBounds } from "../verify/bounds_prover.ts";
import { checkModuleGraph, checkOrphanImpls, collectImportedModules, packageOf, pkgLabelsFor, type LoadedPackage } from "../module/package.ts";
import { inferEffects } from "../verify/effect_inferencer.ts";

export type { SemaDiagnostic };
export { checkMissingEnsures, checkMissingImpls, checkForbiddenTypes, checkTypeWellformed, isWarningCode };

/** 词法/语法诊断（含尚未打码的 null）不跑语义。E0109 与 E0101–E0103 不挡。 */
export function blocksSema(code: string | null): boolean {
  return code === null || code.startsWith("E0105");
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
}

export function checkModule(
  file: ModuleFile,
  blueprints: readonly ModuleFile[] = [],
  fileStem: string | null = null,
  pkg: LoadedPackage | null = null,
  allowVnext = false,
): SemaDiagnostic[] {
  return checkModuleReport(file, blueprints, fileStem, pkg, allowVnext).diagnostics;
}

export function checkModuleReport(
  file: ModuleFile,
  blueprints: readonly ModuleFile[] = [],
  fileStem: string | null = null,
  pkg: LoadedPackage | null = null,
  allowVnext = false,
): CheckReport {
  const externalDecls: CoreModuleFile[] = [];
  const externalImpls = new Map<string, FlowImpl>();
  // S4：语义检查与生成读 Core（coreOf 按节点记忆，gen 取到同一批节点，注解表对得上）；
  // syntax_checker 的两项（checkForbiddenTypes、checkMissingEnsures）是 Surface 检查，仍读 Surface
  const core = coreOf(file);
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
  const depMods = pkg !== null && pkg.entry !== null ? collectImportedModules(pkg, pkg.entry) : [];
  if (pkg !== null && pkg.entry !== null && !allowVnext) {
    for (const dep of depMods) {
      for (const f of [dep.file, dep.implFile, dep.bpFile]) {
        if (f === null || f === undefined) continue;
        for (const g of moduleGateDiags(f)) {
          depGateDiags.push({ code: g.code, message: `导入的模块 \`${dep.module}\` 用了尚未放开的特性：${g.message}`, fixRecipe: g.fixRecipe, span: g.span });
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
  for (const dep of depMods) {
    if (dep.implFile !== null && dep.implFile !== undefined) {
      const depBp = dep.bpFile !== null && dep.bpFile !== undefined ? [coreOf(dep.bpFile)] : [];
      const depSubMods = collectImportedModules(pkg!, dep).map((m) => coreOf(m.file));
      const depImpl = coreOf(dep.implFile);
      const depRes = resolveModule(depImpl, depBp, [], scope);
      // 依赖流摘要：只取 flowImpls，诊断全部丢弃，依赖函数体也没经 decl_check 定型（没有 ty）。这里的跳过影响不到本单元的
      // 接受结论，不计入本单元的 skip() 四类（用户 2026-11-11 裁定，S2.1c T2；依赖体在未定型状态下求摘要另行登记台账）
      const depOwn = withSkipsMuted(() => checkOwnership(
        buildBorrowCfg(depImpl, depRes.opaque, [...depBp, ...depSubMods], depRes.declRefs, nameFiles, pkgLabels),
        externalImpls,
      ));
      for (const [k, v] of depOwn.flowImpls) externalImpls.set(k, v);
    }
  }
  const resolved = resolveModule(core, coreBps, loadedModules, scope);
  // 类型身份（S2.1b-4 D56，设计 §4.4）：被检文件与配对蓝图已在上面写过；索引范围里其余模块（依赖、同包模块，效果推导遍历 pkg.modules）
  // 在各自的视角下写一遍。键只取决于声明所在模块，重复写的是同一个值
  const unstamped = [...resolved.unstamped, ...(pkg !== null ? stampPackage(pkg) : [])];
  assertTypeKeys(unstamped, "名字解析之后");
  // B-α：decl 检查先于借用控制流构造——注解表（iter 源宿主、运算定型宽）由 borrow_cfg/gen 消费
  const declDiags = checkDeclRules(core, allExternalDecls, fileStem, resolved.diagnostics, resolved.declRefs, pkgLabels);
  // S5e（S5 设计 §3.3）：覆盖不变式断言——名字解析与 decl_check 都没有报错时，每个值位置的 Core 表达式都带 `ty`；
  // 命中门禁的模块（未放开的特性：产生式门禁或延迟属主类型名门禁，与 decl_check 的 moduleGated 同口径；
  // `--allow-vnext` 越门禁检查时会走到这里）属 core/01 §1.4 第 5 条例外，不断言
  // 被检文件配对的蓝图（或实现）命中门禁，同样按“命中门禁”处理；诊断由 check_file 报在配对文件自己的位置（台账 T4-M4）
  const moduleGated = depGateDiags.length > 0 || blueprints.some((b) => moduleGateDiags(b).length > 0) || featureGate(file).length > 0 || checkTypeWellformed(core).some((d) => d.code !== null && d.code.startsWith("E0109"));
  if (!moduleGated && ![...resolved.diagnostics, ...declDiags].some((d) => d.code !== null && !isWarningCode(d.code))) {
    const typeNames = new Set<string>();
    for (const f of [core, ...allExternalDecls]) {
      for (const it of f.items) {
        if (it.kind === "StructDecl" || it.kind === "EnumDecl" || it.kind === "ErrorDecl" || it.kind === "TraitDecl" || it.kind === "TypeAliasDecl") typeNames.add(it.name);
      }
    }
    assertTyCoverage(core, resolved.opaque, typeNames);
  }
  const ownership = checkOwnership(buildBorrowCfg(core, resolved.opaque, allExternalDecls, resolved.declRefs, nameFiles, pkgLabels), externalImpls);
  const pkgDiags: SemaDiagnostic[] = [];
  if (pkg !== null) {
    // 包级诊断不按当前文件过滤：装载闭包内任何模块的违规都计入（jenny.ts 按 span 去重，
    // 跨文件落点由 paired 通道用目标文件行渲染）
    for (const d of [...checkModuleGraph(pkg), ...checkOrphanImpls(pkg, (m) => coreOf(m.file).items), ...inferEffects(pkg).diags]) {
      pkgDiags.push({ code: d.code, message: d.message, fixRecipe: d.fixRecipe, span: d.span });
    }
    // R9-M3：IT-4 不相交判定按包（同一 pkg_id 下的全部模块）
    const byPkg = new Map<string, CoreModuleFile[]>();
    const allModCores = pkg.modules.map((m) => coreOf(m.file));
    for (const m of pkg.modules) {
      const l = byPkg.get(packageOf(m)) ?? [];
      l.push(coreOf(m.file));
      byPkg.set(packageOf(m), l);
      // 台账 D199 / D194～D198：配对一致性（E0114 / E0115）在名字解析与 stampPackage 之后按类型身份比较
      if (m.bpFile != null && m.implFile != null && m.pairClean === true) {
        for (const mm of blueprintSignatureMismatches(coreOf(m.bpFile), coreOf(m.implFile), allModCores)) {
          pkgDiags.push({ code: mm.code, message: mm.message, fixRecipe: mm.fixRecipe, span: mm.span });
        }
      }
    }
    for (const files of byPkg.values()) pkgDiags.push(...checkPackageImplOverlap(files));
  } else if (coreBps.length > 0 && file.span.file.endsWith(".jn")) {
    // 无包图（内存单元 / 差分变异体）：同样经同一定义检查配对一致性
    const bpMerged: CoreModuleFile = coreBps.length === 1
      ? coreBps[0]!
      : { ...coreBps[0]!, items: coreBps.flatMap((x) => x.items) };
    for (const mm of blueprintSignatureMismatches(bpMerged, core, [])) {
      pkgDiags.push({ code: mm.code, message: mm.message, fixRecipe: mm.fixRecipe, span: mm.span });
    }
  }
  return {
    diagnostics: [
      ...resolved.diagnostics,
      ...ownership.diagnostics,
      ...checkForbiddenTypes(file),
      ...checkTypeWellformed(core, allowVnext),
      ...declDiags,
      ...checkMissingEnsures(file, blueprints),
      ...checkBounds(core),
      ...pkgDiags,
      ...depGateDiags,
    ],
    unknownSites: ownership.unknownSites,
    flowImpls: ownership.flowImpls,
  };
}
