// ============================================================================
// sema/check —— C2 语义入口
// 解析成功后的模块走到这里：名字解析（E0111 / E0316–E0318，S4）先于 desugar，
// 再跑直线所有权，加上 E0107 / E0108 与类型良构（E03xx / W03xx）。
// E0104 要两份文件，由调用方把蓝图和实现分开传入。
// 带 E0105 的段不应调用这里。
// ============================================================================

import type { ModuleFile } from "../frontend/surface_ast.ts";
import { coreOf } from "../core/lower.ts";
import type { ModuleFile as CoreModuleFile } from "../core/ast.ts";
import { buildBorrowCfg } from "../verify/borrow_cfg/build.ts";
import { assertTypeKeys, resolveModule, stampTypes } from "../resolve/resolver.ts";
import type { PackageInfo } from "../resolve/module_paths.ts";
import { checkOwnership, type FlowImpl, type SemaDiagnostic } from "../verify/ownership_checker.ts";
import { checkForbiddenTypes, checkMissingEnsures, checkMissingImpls } from "../verify/syntax_checker.ts";
import { checkTypeWellformed, isWarningCode } from "../verify/type_wellformed.ts";
import { checkDeclRules, checkPackageImplOverlap } from "../verify/decl_check.ts";
import { assertTyCoverage } from "../verify/ty_coverage.ts";
import { featureGate } from "../frontend/feature_gate.ts";
import { checkBounds } from "../verify/bounds_prover.ts";
import { checkModuleGraph, checkOrphanImpls, collectImportedModules, packageOf, type LoadedPackage } from "../module/package.ts";
import { inferEffects } from "../verify/effect_inferencer.ts";

export type { SemaDiagnostic };
export { checkMissingEnsures, checkMissingImpls, checkForbiddenTypes, checkTypeWellformed, isWarningCode };

/** 词法/语法诊断（含尚未打码的 null）不跑语义。E0109 与 E0101–E0103 不挡。 */
export function blocksSema(code: string | null): boolean {
  return code === null || code.startsWith("E0105");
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
  if (pkg !== null && pkg.entry !== null) {
    const depMods = collectImportedModules(pkg, pkg.entry);
    for (const dep of depMods) {
      externalDecls.push(coreOf(dep.file));
      if (dep.implFile !== null && dep.implFile !== undefined) {
        const depBp = dep.bpFile !== null && dep.bpFile !== undefined ? [coreOf(dep.bpFile)] : [];
        const depSubMods = collectImportedModules(pkg, dep).map((m) => coreOf(m.file));
        const depImpl = coreOf(dep.implFile);
        const depRes = resolveModule(depImpl, depBp);
        const depOwn = checkOwnership(
          buildBorrowCfg(depImpl, depRes.opaque, [...depBp, ...depSubMods]),
          externalImpls,
        );
        const shortMod = dep.module.split(".").pop() ?? "";
        for (const [k, v] of depOwn.flowImpls) {
          externalImpls.set(k, v);
          if (shortMod !== "" && !k.includes(".")) externalImpls.set(`${shortMod}.${k}`, v);
          if (dep.module !== "" && dep.module !== shortMod && !k.includes(".")) {
            externalImpls.set(`${dep.module}.${k}`, v);
          }
        }
      }
    }
  }
  // S4：语义检查与生成读 Core（coreOf 按节点记忆，gen 取到同一批节点，注解表对得上）；
  // syntax_checker 的两项（checkForbiddenTypes、checkMissingEnsures）是 Surface 检查，仍读 Surface
  const core = coreOf(file);
  const coreBps = blueprints.map(coreOf);
  const allExternalDecls = [...coreBps, ...externalDecls];
  // 名字解析的“蓝图可用”范围是包里全部已装载的模块（含还没导入的，如 `import std.nope` 时的 `std` 各模块），不止入口导入闭包；
  // decl_check 的声明索引仍只用导入闭包（externalDecls）
  const loadedModules = pkg !== null ? pkg.modules.filter((m) => m !== pkg.entry).map((m) => coreOf(m.file)) : [];
  // 包信息（台账 D57）：当前单元所在的包，和各已装载模块所属的包，`pkg` 成员只对同包可见
  const pkgInfo: PackageInfo = {
    current: pkg !== null && pkg.entry !== null ? packageOf(pkg.entry) : null,
    of: new Map(pkg !== null ? pkg.modules.filter((m) => m !== pkg.entry).map((m): [CoreModuleFile, string] => [coreOf(m.file), packageOf(m)]) : []),
  };
  const resolved = resolveModule(core, coreBps, loadedModules, pkgInfo);
  // 类型身份（S2.1b-4 D56，设计 §4.4）：被检文件与配对蓝图已在上面写过；索引范围里其余模块（依赖、同包模块，效果推导遍历 pkg.modules）
  // 在各自的视角下写一遍。键只取决于声明所在模块，重复写的是同一个值
  const unstamped = [...resolved.unstamped];
  if (pkg !== null) {
    const allMods = pkg.modules.map((m) => coreOf(m.file));
    const modPkgs = new Map<CoreModuleFile, string>(pkg.modules.map((m): [CoreModuleFile, string] => [coreOf(m.file), packageOf(m)]));
    for (let i = 0; i < pkg.modules.length; i++) {
      const m = pkg.modules[i]!;
      if (m === pkg.entry) continue;
      unstamped.push(...stampTypes(allMods[i]!, allMods.filter((_, j) => j !== i), { current: packageOf(m), of: modPkgs }));
    }
  }
  assertTypeKeys(unstamped, "名字解析之后");
  // B-α：decl 检查先于借用控制流构造——注解表（iter 源宿主、运算定型宽）由 borrow_cfg/gen 消费
  const declDiags = checkDeclRules(core, allExternalDecls, fileStem, resolved.diagnostics, resolved.declRefs);
  // S5e（S5 设计 §3.3）：覆盖不变式断言——名字解析与 decl_check 都没有报错时，每个值位置的 Core 表达式都带 `ty`；
  // 命中门禁的模块（未放开的特性：产生式门禁或延迟属主类型名门禁，与 decl_check 的 moduleGated 同口径；
  // `--allow-vnext` 越门禁检查时会走到这里）属 core/01 §1.4 第 5 条例外，不断言
  const moduleGated = featureGate(file).length > 0 || checkTypeWellformed(core).some((d) => d.code !== null && d.code.startsWith("E0109"));
  if (!moduleGated && ![...resolved.diagnostics, ...declDiags].some((d) => d.code !== null && !isWarningCode(d.code))) {
    const typeNames = new Set<string>();
    for (const f of [core, ...allExternalDecls]) {
      for (const it of f.items) {
        if (it.kind === "StructDecl" || it.kind === "EnumDecl" || it.kind === "ErrorDecl" || it.kind === "TraitDecl" || it.kind === "TypeAliasDecl") typeNames.add(it.name);
      }
    }
    assertTyCoverage(core, resolved.opaque, typeNames);
  }
  const ownership = checkOwnership(buildBorrowCfg(core, resolved.opaque, allExternalDecls), externalImpls);
  const pkgDiags: SemaDiagnostic[] = [];
  if (pkg !== null) {
    // 包级诊断不按当前文件过滤：装载闭包内任何模块的违规都计入（jenny.ts 按 span 去重，
    // 跨文件落点由 paired 通道用目标文件行渲染）
    for (const d of [...checkModuleGraph(pkg), ...checkOrphanImpls(pkg), ...inferEffects(pkg).diags]) {
      pkgDiags.push({ code: d.code, message: d.message, fixRecipe: d.fixRecipe, span: d.span });
    }
    // R9-M3：IT-4 不相交判定按包（同一 pkg_id 下的全部模块）
    const byPkg = new Map<string, CoreModuleFile[]>();
    for (const m of pkg.modules) {
      const l = byPkg.get(packageOf(m)) ?? [];
      l.push(coreOf(m.file));
      byPkg.set(packageOf(m), l);
    }
    for (const files of byPkg.values()) pkgDiags.push(...checkPackageImplOverlap(files));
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
    ],
    unknownSites: ownership.unknownSites,
    flowImpls: ownership.flowImpls,
  };
}
