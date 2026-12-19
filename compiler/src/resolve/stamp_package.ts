// ============================================================================
// resolve/stamp_package —— 给包里每个已装载模块写类型身份（S2.1b-4 D56，设计 §4.4）
//
// 类型身份（`TypeName.declKey`）由名字解析写在 Core 节点上。被检文件在 `resolveModule` 里写；索引范围里其余模块
// （依赖、同包模块；效果推导遍历 `pkg.modules`，孤儿规则读各模块的 impl 目标）在各自的视角下静默写一遍。
// 键只取决于声明所在模块，与从哪个单元看它无关，所以同一个包只需要写一次；`inferEffects`、`checkOrphanImpls` 的直接调用方
// （测试、工具）也经这里，不依赖谁先跑了检查。
// ============================================================================

import { coreOf } from "../core/lower.ts";
import { moduleKeyOf, stampModuleIdentity } from "../core/ast.ts";
import type { ModuleFile, TypeName } from "../core/ast.ts";
import * as nodePath from "node:path";
import { resolveImportInPkg, type LoadedModule, type LoadedPackage } from "../module/package.ts";
import { pairedBpForImpl } from "../module/canonical_merge.ts";
import { flatScope, type DeclRef, type PackageScope } from "./module_paths.ts";
import {
  entryForImplDecl,
  type ImplProviderTable,
  settleImplProviders,
  type SettleModuleInput,
} from "../sema/impl_providers.ts";
import { buildConstIntIndex, makeEvalConstInt } from "../sema/const_eval.ts";
import { resolveModule, stampTypes } from "./resolver.ts";

export { pairedBpForImpl };

/**
 * 架构不变量 A（方案 A1，设计卡 FC-R2-3）唯一对外视图出口：
 * 有配对 `.jni` 的模块对外一律返回 `CanonicalModule.externalView`（仅含 `.jni` 声明 + 配对 trait `impl` 中 `.jn` 对该 trait 已声明方法的覆写，
 * 彻底剥除 `.jn` 私有项与私有固有成员）；无 `canonical` 但有 `bpFile` 时回退 `coreOf(bpFile)`；仅无 `.jni` 模块返回 `coreOf(m.file)`。
 */
export function externalViewOf(m: LoadedModule): ModuleFile {
  if (m.canonical !== undefined) return m.canonical.externalView;
  if (m.bpFile !== null && m.bpFile !== undefined) return coreOf(m.bpFile);
  return coreOf(m.file);
}

/**
 * 包的导入作用域：调用方包的名字空间里解析导入路径（`resolveImportInPkg`，设计 §2.3），命中的模块换成它的对外 Core 视图（架构不变量 A）。
 * 没有 `module` 头的模块不能被导入，按“包里没有这个模块”算。`sharedPackage` 为真时所有输入算同一个包（生成不判可见性）
 */
export function scopeForPkg(pkg: LoadedPackage, sharedPackage = false): PackageScope {
  const modByKey = new Map<string, LoadedModule>();
  for (const m of pkg.modules) modByKey.set(m.pkgModKey, m);
  return {
    sharedPackage,
    resolveImport: (callerPkgId, path) => {
      const r = resolveImportInPkg(pkg, callerPkgId, path);
      if (r.kind !== "module") return r;
      if (r.mod.file.module == null) return { kind: "missing", message: `包 \`${path[0]}\` 里没有模块 \`${path.slice(1).join(".") || path[0]}\`` };
      return { kind: "module", file: externalViewOf(r.mod) };
    },
    hasPrivateMember: (modKey, name) => {
      const m = modByKey.get(modKey);
      if (m === undefined) return false;
      for (const it of m.file.items) {
        if ("name" in it && it.name === name && "vis" in it && (it.vis === null || it.vis === undefined)) {
          return true;
        }
      }
      return false;
    },
  };
}

const stamped = new WeakMap<LoadedPackage, readonly TypeName[]>();

/** 对 `pkg.modules` 的每个模块写类型身份；返回仍没有身份的用户类型名（应为空，非空是内部错误）。同一个包只做一次 */
export function stampPackage(pkg: LoadedPackage): readonly TypeName[] {
  const done = stamped.get(pkg);
  if (done !== undefined) return done;
  const allMods = pkg.modules.map((m) => coreOf(m.file));
  const allExtMods = pkg.modules.map(externalViewOf);
  const scope = scopeForPkg(pkg);
  const unstamped: TypeName[] = [];
  for (let i = 0; i < pkg.modules.length; i++) {
    const rest = allExtMods.filter((_, j) => j !== i);
    const m = pkg.modules[i]!;
    // R2a：经 Phase 1 + Phase 2c 构造的模块已在 `loadPackage` 内完成 `.jni` / `.jn` 各自定戳与 `CanonicalModule` 合并；
    // 仅对外部手动构造（无 `canonical`）的兼容包仍保留 D199 双侧前置写戳
    if (m.canonical === undefined && m.bpFile != null && m.implFile != null && m.pairClean === true) {
      const bpCore = coreOf(m.bpFile);
      const imCore = coreOf(m.implFile);
      resolveModule(bpCore, [], rest, scope, true);
      resolveModule(imCore, [pairedBpForImpl(bpCore, imCore)], rest, scope, true);
    }
    // 设计卡 FC-1：对 canonical.core 透传 bpErroredTypes，防止纯 .jni 坏头被同模块 .jn 私有同名类型复活盖戳
    unstamped.push(...stampTypes(allMods[i]!, rest, scope, m.canonical?.bpErroredTypes));
  }
  stamped.set(pkg, unstamped);
  return unstamped;
}

function buildPkgSettleInputs(
  pkg: LoadedPackage,
  ptrBytes: 4 | 8,
  extraCores: readonly ModuleFile[] = [],
  replaceEntry?: { readonly entry: LoadedModule; readonly core: ModuleFile; readonly isBlueprintOnly: boolean },
): { readonly mods: SettleModuleInput[]; readonly evalConstInt: (e: import("../core/ast.ts").Expr) => number | null } {
  const allCores = [
    ...pkg.modules.map((m) => (replaceEntry !== undefined && m === replaceEntry.entry ? replaceEntry.core : coreOf(m.file))),
    ...extraCores,
  ];
  const typeAliases = new Map<string, import("../core/ast.ts").TypeAliasDecl>();
  for (const core of allCores) {
    const mk = moduleKeyOf(core);
    for (const it of core.items) {
      if (it.kind === "TypeAliasDecl" && it.targets.length === 1) {
        typeAliases.set(`${mk}:${it.name}`, it);
        if (!typeAliases.has(it.name)) typeAliases.set(it.name, it);
      }
    }
  }
  const constIdx = buildConstIntIndex(allCores, typeAliases, undefined, [], {
    conservativeExplicitEq: true,
  });
  const evalConstInt = makeEvalConstInt(constIdx, () => null, () => ptrBytes);
  const mods: SettleModuleInput[] = pkg.modules.map((m) => {
    if (replaceEntry !== undefined && m === replaceEntry.entry) {
      return {
        modKey: m.pkgModKey,
        pkgId: m.pkgId,
        core: replaceEntry.core,
        externalView: null,
        hasParseError: false,
        isBlueprintOnly: replaceEntry.isBlueprintOnly,
      };
    }
    return {
      modKey: m.pkgModKey,
      pkgId: m.pkgId,
      core: coreOf(m.file),
      externalView: m.canonical?.externalView ?? null,
      bpErroredTypes: m.canonical?.bpErroredTypes,
      hasParseError: m.parseDiags !== undefined && m.parseDiags.length > 0,
      e0115Spans: m.canonical?.pairDiagnostics
        .filter((d) => d.code === "E0115_PUB_ITEM_NOT_IN_BLUEPRINT")
        .map((d) => d.span),
      isBlueprintOnly: m.isBlueprint,
    };
  });
  for (const extra of extraCores) {
    mods.push({
      modKey: moduleKeyOf(extra),
      pkgId: extra.pkgId ?? "",
      core: extra,
      externalView: null,
      hasParseError: false,
      isBlueprintOnly: false,
    });
  }
  return { mods, evalConstInt };
}

/**
 * R2p 唯一整包结算入口：先幂等执行 `stampPackage(pkg)`，再按 `targetPtrBytes`（32/64 位独立缓存）
 * 在 `LoadedPackage.implProviderTables` 上单次结算并返回只读 `ImplProviderTable`（零模块级可变状态，过 E37）。
 * 结算期常量求值采用保守 `hasExplicitEq: () => true` 回调，遇依赖用户 `==` 的常量长度表达式失败关闭（第 0 步核对补充 #9）。
 */
export function ensurePackageImplProviders(
  pkg: LoadedPackage,
  targetPtrBytes?: 4 | 8,
): ImplProviderTable {
  const ptrBytes: 4 | 8 = targetPtrBytes ?? pkg.targetConfig?.targetPtrBytes ?? 8;
  const cached = pkg.implProviderTables?.[ptrBytes];
  if (cached !== undefined) return cached;
  stampPackage(pkg);
  const { mods, evalConstInt } = buildPkgSettleInputs(pkg, ptrBytes);
  const table = settleImplProviders(mods, { targetPtrBytes: ptrBytes, evalConstInt });
  const writable = pkg as { implProviderTables?: Partial<Record<4 | 8, ImplProviderTable>> };
  if (writable.implProviderTables === undefined) writable.implProviderTables = {};
  writable.implProviderTables[ptrBytes] = table;
  return table;
}

/**
 * 为单模块检查视图返回整包提供者表：若 `core` 中的所有 `ImplDecl` 均已由 `ensurePackageImplProviders(pkg)` 覆盖，
 * 直接复用缓存表（零额外开销）；仅当 `core` 含包外局部声明（如 `.jni` 中的 `jenny_test` 段）时叠加该段并完整保留
 * 包内各模块的 `e0115Spans` 与 `bpErroredTypes`。
 */
export function ensurePackageImplProvidersForFiles(
  pkg: LoadedPackage,
  files: readonly ModuleFile[],
  targetPtrBytes?: 4 | 8,
): ImplProviderTable {
  const ptrBytes: 4 | 8 = targetPtrBytes ?? pkg.targetConfig?.targetPtrBytes ?? 8;
  const base = ensurePackageImplProviders(pkg, ptrBytes);
  const extras: ModuleFile[] = [];
  for (const f of files) {
    const mk = moduleKeyOf(f);
    if (f.items.some((it) => it.kind === "ImplDecl" && entryForImplDecl(base, it, mk) === undefined)) {
      extras.push(f);
    }
  }
  if (extras.length === 0) return base;
  const { mods, evalConstInt } = buildPkgSettleInputs(pkg, ptrBytes, extras);
  return settleImplProviders(mods, { targetPtrBytes: ptrBytes, evalConstInt });
}

export function ensurePackageImplProvidersForCheck(
  pkg: LoadedPackage,
  core: ModuleFile,
  targetPtrBytes?: 4 | 8,
): ImplProviderTable {
  return ensurePackageImplProvidersForFiles(pkg, [core], targetPtrBytes);
}

/**
 * 架构不变量 B（.jni 蓝图自足检查）：将入口模块替换为纯蓝图隔离副本 `bpClone`，保留同包其余模块与包内全部 `e0115Spans`。
 */
export function ensurePackageImplProvidersForBpSelfCheck(
  pkg: LoadedPackage,
  bpClone: ModuleFile,
  targetPtrBytes?: 4 | 8,
): ImplProviderTable {
  const ptrBytes: 4 | 8 = targetPtrBytes ?? pkg.targetConfig?.targetPtrBytes ?? 8;
  stampPackage(pkg);
  const replaceEntry =
    pkg.entry !== null ? { entry: pkg.entry, core: bpClone, isBlueprintOnly: true } : undefined;
  const extraCores = replaceEntry === undefined ? [bpClone] : [];
  const { mods, evalConstInt } = buildPkgSettleInputs(pkg, ptrBytes, extraCores, replaceEntry);
  return settleImplProviders(mods, { targetPtrBytes: ptrBytes, evalConstInt });
}

/**
 * 生成用：把输入文件的模块身份对上装载进来的包图（按文件路径找 `LoadedModule`，写它的 `pkgId` / `pkgModKey`）。
 * 同一个物理文件的各围栏段是同一个模块；找不到的输入（内存里造的）保持不带身份
 */
export function stampInputIdentity(files: readonly ModuleFile[], pkg: LoadedPackage): void {
  const byFile = new Map<string, (typeof pkg.modules)[number]>();
  for (const m of pkg.modules) {
    for (const path of [m.path, m.bpPath, m.implPath]) if (path != null) byFile.set(path, m);
  }
  for (const f of files) {
    const m = byFile.get(resolveAbs(f.span.file));
    if (m !== undefined) stampModuleIdentity(f, m.pkgId, m.pkgModKey);
  }
}

function resolveAbs(p: string): string {
  return nodePath.resolve(p);
}

/**
 * 入口模块自身及其配对 `.jni`/`.jn` 的规范化绝对路径集合（用户决策 Q1=A，关闭 D416）：
 * 与 `check_file.ts#prepareCheckedCoreProgram` 的 `entryBlueprintFiles` 同源，供 `jenny_cli.ts`、`c99_diff.ts`、
 * `gen.ts` 共用，禁止退回 `inputs[0]` 启发式。
 */
export function entryFilePathsOf(entryFile: string, pkg: LoadedPackage | null = null): ReadonlySet<string> {
  const out = new Set<string>();
  const add = (p: string | null | undefined): void => {
    if (p != null && p !== "") out.add(resolveAbs(p));
  };
  add(entryFile);
  if (entryFile.endsWith(".jn")) add(`${entryFile.slice(0, -3)}.jni`);
  else if (entryFile.endsWith(".jni")) add(`${entryFile.slice(0, -4)}.jn`);
  if (pkg !== null && pkg.entry !== null) {
    add(pkg.entry.path);
    add(pkg.entry.bpPath);
    add(pkg.entry.implPath);
  }
  return out;
}

/**
 * 生成用：给一次 `generateJs` 的全部输入（同一个 VM 里装载的模块，`jenny run` 不经检查器）写类型身份。视角是各输入自己的导入；
 * 输入彼此都算同一个包（运行期不判可见性）；模块键相同的输入（`.jni` 蓝图与它配对的 `.jn`）互为蓝图。
 * 给了包图时，各输入按自己所属包的名字空间解析导入（多包执行不串）；没给时按各输入 `module` 头的点分路径查
 */
export function stampInputs(
  files: readonly ModuleFile[],
  pkg: LoadedPackage | null = null,
  testSegs?: ReadonlySet<ModuleFile>,
): { readonly unstamped: readonly TypeName[]; readonly declRefs: ReadonlyMap<ModuleFile, ReadonlyMap<object, DeclRef>> } {
  if (pkg !== null) {
    stampInputIdentity(files, pkg);
    stampPackage(pkg); // 装载器合并好的模块节点（就地定型时当声明用）也要有类型身份
  }
  const scope: PackageScope = pkg !== null ? scopeForPkg(pkg, true) : { ...flatScope(files), sharedPackage: true };
  const unstamped: TypeName[] = [];
  const declRefs = new Map<ModuleFile, ReadonlyMap<object, DeclRef>>();
  // 关闭 D416：优先以显式 fenceKind === "jenny_test" 传入的 testSegs 判定测试段（允许测试段内定义辅助 struct/fn/impl），
  // 未传 testSegs 时保留旧纯测试项启发式作后备兼容
  const isBlueprintTestSeg = (m: ModuleFile): boolean =>
    testSegs !== undefined
      ? testSegs.has(m)
      : (m.module === null &&
          m.items.length > 0 &&
          m.items.every((it) => it.kind === "BlueprintTestBlock" || it.kind === "BlueprintAssert"));
  for (const f of files) {
    const key = moduleKeyOf(f);
    const fIsTest = isBlueprintTestSeg(f);
    // 台账 D268 / D416：同一物理 `.jni` 的 `jenny_test` 测试段单向以同文件非测试段（`jenny_decl`）为可见蓝图，
    // 与 `frontend/module_scope.ts` `segBlueprints` 同口径；`jenny_decl` / `.jn` 不得反过来把测试段纳入蓝图，
    // 避免 `.jn` 的模块私有声明经 `jenny_decl` 配对链泄漏到测试区标识符的 `declKey`
    const pair = files.filter((g) => {
      if (g === f || isBlueprintTestSeg(g)) return false;
      if (fIsTest) return f.span.file !== "" && g.span.file === f.span.file;
      return f.module !== null && g.module !== null && moduleKeyOf(g) === key;
    });
    const rest = files.filter((g) => g !== f && !pair.includes(g));
    const r = resolveModule(f, pair, rest, scope, true);
    unstamped.push(...r.unstamped);
    declRefs.set(f, r.declRefs);
  }
  return { unstamped, declRefs };
}
