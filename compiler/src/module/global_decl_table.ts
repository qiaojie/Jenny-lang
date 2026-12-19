// ============================================================================
// module/global_decl_table —— Phase 1（100% 纯 .jni）只读全局声明表（前端重构 R2a）
//
// 依据：docs/plan/2026-12-16_frontend_decl_unification_refactor_plan.md §2.1、§2.3、§4.1。
// 架构不变量：
//   1. Phase 1 绝不打开、不读取、不解析任何 `.jn` 文件；
//   2. `GlobalDeclTable` 全程只读，Phase 2b 屏障扩展返回新只读快照，不回写 Phase 1 快照；
//   3. 全部索引按 `PkgModKey` / `DeclKey` 建键，禁止按末段裸名建平行表；
//   4. 零模块级可变状态（过 E37）。
// ============================================================================

import type { ModuleFile as SurfaceModuleFile } from "../frontend/surface_ast.ts";
import {
  declKeyOf,
  keyOf,
  moduleKeyOf,
  stampModuleIdentity,
  type ImplDecl as CoreImplDecl,
  type ModuleFile as CoreModuleFile,
  type TopDecl as CoreTopDecl,
  type TypeAliasDecl as CoreTypeAliasDecl,
  type TypeName as CoreTypeName,
} from "../core/ast.ts";
import { coreOf } from "../core/lower.ts";
import { buildBoundAliasContextFromFiles, canonImplBoundsSuffix, type BoundAliasContext } from "../sema/bound_alias.ts";
import { BUILTIN_TRAITS } from "../sema/builtins.ts";
import { canonicalImplPairKey } from "../sema/type_subst.ts";
import type { PkgBuildConfig } from "../sema/target_config.ts";
import type { PackageScope } from "../resolve/module_paths.ts";
import { resolveModule, type ResolveDiagnostic } from "../resolve/resolver.ts";
import type {
  ImplVisibilityFilter,
  ImportEdge,
  ImportScope,
  LoadedModule,
  ModuleParseDiag,
  PkgId,
  TomlFfiEntry,
} from "./package.ts";

/** Phase 1 产出的单模块纯 `.jni` 蓝图声明（绝不含 `.jn` 实现或 `jenny_test`） */
export interface BlueprintModuleDecl {
  readonly pkgModKey: string;
  readonly pkgId: PkgId;
  readonly module: string;
  readonly vis: "pub" | "pkg";
  readonly bpPath: string;
  /** Phase 1 物理坐标 Surface AST（仅 `jenny_decl` / `jenny` 围栏） */
  readonly bpSurface: SurfaceModuleFile;
  /** Phase 1 已写模块身份与 `declKey` 的只读 Core AST（100% 来自 `.jni`） */
  readonly bpFile: CoreModuleFile;
  /** `.jni` 中的 `jenny_test` 段（独立保留供 R2b 升级 `TestUnit`，不进 `GlobalDeclTable` 与 `.jnsum`） */
  readonly testSegs: readonly SurfaceModuleFile[];
  /** 无阻断性围栏/词法/解析/@spin if 错误时为 true（W* 警告绝不置 false，根治 D515） */
  readonly clean: boolean;
  readonly parseDiags: readonly ModuleParseDiag[];
  readonly parseWarnings: readonly ModuleParseDiag[];
  /** `.jni` 顶层 `const` 初值固定标为未求值，推迟至 Phase 3 求值 */
  readonly constEvalStatus: "unevaluated";
}

/** 区分来源（`.jni` 或 `.jn`）的导入边 */
export interface TypedImportEdge extends ImportEdge {
  readonly source: "jni" | "jn";
}

/** 全局类型别名与约束别名只读索引（100% 来自 `.jni`） */
export interface GlobalAliasIndex {
  readonly byKey: ReadonlyMap<string, CoreTypeAliasDecl>;
  readonly boundCtx: BoundAliasContext;
  readonly allBpFiles: readonly CoreModuleFile[];
}

/** 单个模块的 `pub import` 门面重导出摘要 */
export interface FacadeExportEntry {
  readonly targetModKeys: ReadonlySet<string>;
  readonly memberVis: ReadonlyMap<string, "pub" | "pkg" | null>;
}

/** Phase 1 `.jni` 全局 `impl` 索引条目（按声明身份与规范约束建键，零源码文字 `implEntityKey`） */
export interface GlobalImplEntry {
  readonly modKey: string;
  readonly pkgId: PkgId;
  readonly file: CoreModuleFile;
  readonly impl: CoreImplDecl;
  readonly canonicalKey: string;
}

export interface GlobalImplIndex {
  readonly byModKey: ReadonlyMap<string, readonly GlobalImplEntry[]>;
  readonly all: readonly GlobalImplEntry[];
}

/** 包级授权与配置信息（只读） */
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

/** Phase 1 产出的只读全局声明表（100% 纯 `.jni`，全程只读） */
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
  /** Phase 1b 纯 `.jni` 独立名字解析诊断（`modKey` → 诊断列表，绝不借用 `.jn` 私有名字/私有导入，F1） */
  readonly bpResolveDiags: ReadonlyMap<string, readonly ResolveDiagnostic[]>;
  /** Phase 1b 纯 `.jni` 独立名字解析中已报错的 `TypeName` 节点集合（`modKey` → 节点集） */
  readonly bpErroredTypes: ReadonlyMap<string, ReadonlySet<CoreTypeName>>;
}

export interface BuildGlobalDeclTableInput {
  readonly scope: ImportScope;
  readonly blueprints: readonly BlueprintModuleDecl[];
  readonly edges: ReadonlyMap<string, readonly TypedImportEdge[]>;
  readonly pkgGrants: ReadonlyMap<PkgId, PkgGrantInfo>;
  readonly resolveImport: (scope: ImportScope, callerPkgId: PkgId, path: readonly string[]) =>
    | { readonly kind: "module"; readonly mod: LoadedModule }
    | { readonly kind: "unloaded" }
    | { readonly kind: "missing"; readonly message: string; readonly undeclaredRoot?: true };
}

/** 按调用方包作用域把导入路径解析为目标模块的包级模块键（`pkgModKey`）；未解析时返回 null */
export function resolveImportTargetModKey(
  scope: ImportScope | undefined,
  callerPkgId: PkgId | undefined,
  path: readonly string[],
  resolveImport: BuildGlobalDeclTableInput["resolveImport"],
): string | null {
  if (scope === undefined || callerPkgId === undefined) return null;
  const r = resolveImport(scope, callerPkgId, path);
  if (r.kind !== "module") return null;
  return r.mod.pkgModKey || null;
}

/** 构建仅使用 Phase 1 `.jni` 蓝图 AST 的 `PackageScope`（绝不触碰任何 `.jn`） */
export function pureJniPackageScope(
  scope: ImportScope,
  bpByKey: ReadonlyMap<string, BlueprintModuleDecl>,
  resolveImport: BuildGlobalDeclTableInput["resolveImport"],
  sharedPackage = false,
): PackageScope {
  return {
    sharedPackage,
    resolveImport: (callerPkgId, path) => {
      const r = resolveImport(scope, callerPkgId, path);
      if (r.kind !== "module") return r;
      const bp = bpByKey.get(r.mod.pkgModKey);
      if (bp === undefined) {
        // 模块存在但无配对 .jni（如被导入的无蓝图 .jn 模块，由 checkModuleGraph 报 E0501）：
        // 绝不暴露其 .jn 私有声明，也不伪报 missing 叠报假 E0347
        return { kind: "unloaded" };
      }
      if (bp.bpFile.module == null) {
        return { kind: "missing", message: `包 \`${path[0]}\` 里没有模块 \`${path.slice(1).join(".") || path[0]}\`` };
      }
      return { kind: "module", file: bp.bpFile };
    },
  };
}

function ownBpMemberVis(bp: BlueprintModuleDecl): Map<string, "pub" | "pkg" | null> {
  const out = new Map<string, "pub" | "pkg" | null>();
  for (const it of bp.bpFile.items) {
    if ("name" in it && typeof it.name === "string" && "vis" in it) {
      const cur = out.get(it.name);
      const next = (it.vis as "pub" | "pkg" | null) ?? null;
      if (cur === undefined || cur === null || next === "pub") out.set(it.name, next);
    }
  }
  return out;
}

function computeFacadeExports(
  modules: ReadonlyMap<string, BlueprintModuleDecl>,
  edges: ReadonlyMap<string, readonly TypedImportEdge[]>,
): ReadonlyMap<string, FacadeExportEntry> {
  const effVisCache = new Map<string, Map<string, "pub" | "pkg" | null>>();
  const effectiveVis = (modKey: string, visiting: Set<string>): Map<string, "pub" | "pkg" | null> => {
    const hit = effVisCache.get(modKey);
    if (hit !== undefined) return hit;
    const bp = modules.get(modKey);
    const out = bp !== undefined ? ownBpMemberVis(bp) : new Map<string, "pub" | "pkg" | null>();
    if (visiting.has(modKey)) return out;
    visiting.add(modKey);
    for (const e of edges.get(modKey) ?? []) {
      if (e.source !== "jni" || !e.decl.isPub || e.target === null) continue;
      const subVis = effectiveVis(e.target.pkgModKey, visiting);
      if (e.decl.names === null) {
        const subLast = e.decl.path[e.decl.path.length - 1];
        if (subLast !== undefined && !out.has(subLast)) out.set(subLast, "pub");
        for (const [k, v] of subVis) {
          if (v === "pub" && !out.has(k)) out.set(k, "pub");
        }
      } else {
        for (const n of e.decl.names) {
          const orig = subVis.get(n);
          if (orig === "pub") out.set(n, "pub");
          else if (orig !== undefined && !out.has(n)) out.set(n, orig);
        }
      }
    }
    visiting.delete(modKey);
    effVisCache.set(modKey, out);
    return out;
  };

  const result = new Map<string, FacadeExportEntry>();
  for (const [modKey] of modules) {
    const targetModKeys = new Set<string>();
    for (const e of edges.get(modKey) ?? []) {
      if (e.source === "jni" && e.decl.isPub && e.decl.names === null && e.target !== null) {
        targetModKeys.add(e.target.pkgModKey);
      }
    }
    result.set(modKey, {
      targetModKeys,
      memberVis: effectiveVis(modKey, new Set()),
    });
  }
  return result;
}

function buildImplFilterForModKey(
  modKey: string,
  callerPkgId: PkgId,
  modules: ReadonlyMap<string, BlueprintModuleDecl>,
  edges: ReadonlyMap<string, readonly TypedImportEdge[]>,
): ImplVisibilityFilter {
  const fullExportModKeys = new Set<string>([modKey]);
  const visibleTraitKeys = new Set<string>();
  const visibleTypeMods = new Map<string, Set<string>>();

  const addVisibleTypeMods = (typeKey: string, modKeys: readonly string[]): void => {
    let set = visibleTypeMods.get(typeKey);
    if (set === undefined) {
      set = new Set<string>();
      visibleTypeMods.set(typeKey, set);
    }
    for (const mk of modKeys) set.add(mk);
  };

  const recordExportedMember = (
    targetModKey: string,
    name: string,
    chain: readonly string[],
    visiting: Set<string>,
  ): void => {
    const visitKey = `${targetModKey}:${name}`;
    if (visiting.has(visitKey)) return;
    visiting.add(visitKey);
    const nextChain = [...chain, targetModKey];
    const bp = modules.get(targetModKey);
    if (bp !== undefined) {
      for (const it of bp.bpFile.items) {
        if (it.kind === "TraitDecl" && it.name === name) {
          visibleTraitKeys.add(declKeyOf(targetModKey, name));
        } else if (
          (it.kind === "StructDecl" || it.kind === "EnumDecl" || it.kind === "ErrorDecl" || it.kind === "TypeAliasDecl") &&
          it.name === name
        ) {
          addVisibleTypeMods(declKeyOf(targetModKey, name), nextChain);
        }
      }
    }
    for (const e of edges.get(targetModKey) ?? []) {
      if (e.source !== "jni" || !e.decl.isPub || e.target === null) continue;
      if (e.decl.names === null || e.decl.names.includes(name)) {
        recordExportedMember(e.target.pkgModKey, name, nextChain, visiting);
      }
    }
    visiting.delete(visitKey);
  };

  const walkPubReexports = (curModKey: string, seenFull: Set<string>): void => {
    for (const e of edges.get(curModKey) ?? []) {
      if (e.source !== "jni" || !e.decl.isPub || e.target === null) continue;
      const tKey = e.target.pkgModKey;
      if (e.decl.names === null) {
        fullExportModKeys.add(tKey);
        if (!seenFull.has(tKey)) {
          seenFull.add(tKey);
          walkPubReexports(tKey, seenFull);
        }
      } else {
        for (const n of e.decl.names) recordExportedMember(tKey, n, [curModKey], new Set());
      }
    }
  };

  for (const e of edges.get(modKey) ?? []) {
    if (e.target === null) continue;
    const tKey = e.target.pkgModKey;
    fullExportModKeys.add(tKey);
    if (e.decl.names === null) {
      walkPubReexports(tKey, new Set([tKey]));
    } else {
      for (const n of e.decl.names) recordExportedMember(tKey, n, [], new Set());
    }
  }

  return (file: CoreModuleFile, impl: CoreImplDecl): boolean => {
    if (impl.forType === null) return true;
    if ((file.pkgId ?? "") === callerPkgId) return true;
    const fModKey = moduleKeyOf(file);
    if (fullExportModKeys.has(fModKey)) return true;
    const trKey = impl.target.declKey;
    if (trKey !== undefined && visibleTraitKeys.has(trKey)) return true;
    if (impl.forType.kind === "TypeName" && impl.forType.declKey !== undefined) {
      const allowedMods = visibleTypeMods.get(impl.forType.declKey);
      if (allowedMods !== undefined && allowedMods.has(fModKey)) return true;
    }
    const trBare = impl.target.path[impl.target.path.length - 1] ?? "";
    if (
      (trKey === undefined || !trKey.includes(":")) &&
      BUILTIN_TRAITS.has(trBare) &&
      impl.forType.kind === "TypeName" &&
      impl.forType.declKey !== undefined &&
      impl.forType.declKey.includes(":")
    ) {
      return true;
    }
    return false;
  };
}

/**
 * 构建只读 `GlobalDeclTable`（Phase 1b 与 Phase 2b 屏障共用，100% 纯 `.jni`）：
 * 1. 对所有 `.jni` Core AST 统一写模块身份与 `declKey` 戳；
 * 2. 建立 `declByKey`、`aliases`、`facadeExports`、`implIndex` 与 `implFilterFor`；
 * 3. 全程不打开也不读取任何 `.jn` 文件。
 */
export function buildGlobalDeclTable(
  input: BuildGlobalDeclTableInput,
  pkgIdOfModKey?: (modKey: string) => PkgId | undefined,
): GlobalDeclTable {
  const modules = new Map<string, BlueprintModuleDecl>();
  const allBpFiles: CoreModuleFile[] = [];

  for (const bp of input.blueprints) {
    stampModuleIdentity(bp.bpFile, bp.pkgId, bp.pkgModKey);
    if (!modules.has(bp.pkgModKey)) {
      modules.set(bp.pkgModKey, bp);
      allBpFiles.push(bp.bpFile);
    }
  }

  // Phase 1b：按纯 .jni 作用域对每个 .jni Core AST 统一写 declKey 身份戳，并收集纯 .jni 独立名字解析诊断（F1）
  const pkgScope = pureJniPackageScope(input.scope, modules, input.resolveImport);
  const bpResolveDiags = new Map<string, readonly ResolveDiagnostic[]>();
  const bpErroredTypes = new Map<string, ReadonlySet<CoreTypeName>>();
  for (let i = 0; i < allBpFiles.length; i += 1) {
    const bpFile = allBpFiles[i]!;
    const modKey = moduleKeyOf(bpFile);
    const bp = modules.get(modKey);
    const rest = allBpFiles.filter((_, j) => j !== i);
    const res = resolveModule(bpFile, [], rest, pkgScope, !(bp?.clean ?? true));
    if (res.diagnostics.length > 0) bpResolveDiags.set(modKey, res.diagnostics);
    if (res.erroredTypes.size > 0) bpErroredTypes.set(modKey, res.erroredTypes);
  }

  // 构建全局只读 declByKey 与 aliases
  const declByKey = new Map<string, CoreTopDecl>();
  const aliasByKey = new Map<string, CoreTypeAliasDecl>();
  for (const [modKey, bp] of modules) {
    for (const it of bp.bpFile.items) {
      if ("name" in it && typeof it.name === "string") {
        const dk = declKeyOf(modKey, it.name);
        if (!declByKey.has(dk)) declByKey.set(dk, it);
        if (it.kind === "TypeAliasDecl" && !aliasByKey.has(dk)) {
          aliasByKey.set(dk, it);
        }
      }
    }
  }
  const boundCtx = buildBoundAliasContextFromFiles(allBpFiles);
  const aliases: GlobalAliasIndex = {
    byKey: aliasByKey,
    boundCtx,
    allBpFiles,
  };

  // 构建全局只读 implIndex（零源码文字 implEntityKey，完全按 declKey + 别名展开 + 规范约束建键）
  const implByModKey = new Map<string, GlobalImplEntry[]>();
  const allImpls: GlobalImplEntry[] = [];
  for (const [modKey, bp] of modules) {
    const list: GlobalImplEntry[] = [];
    for (const it of bp.bpFile.items) {
      if (it.kind !== "ImplDecl") continue;
      const canonicalKey = `${canonicalImplPairKey(it, aliasByKey, keyOf)}${canonImplBoundsSuffix(it, boundCtx, aliasByKey)}`;
      const entry: GlobalImplEntry = {
        modKey,
        pkgId: bp.pkgId,
        file: bp.bpFile,
        impl: it,
        canonicalKey,
      };
      list.push(entry);
      allImpls.push(entry);
    }
    if (list.length > 0) implByModKey.set(modKey, list);
  }
  const implIndex: GlobalImplIndex = {
    byModKey: implByModKey,
    all: allImpls,
  };

  // 拷贝只读 edges 快照（防止外部调用方后续变更影响已发布的 Phase 1 表）
  const edgesCopy = new Map<string, readonly TypedImportEdge[]>();
  for (const [k, es] of input.edges) edgesCopy.set(k, [...es]);

  const facadeExports = computeFacadeExports(modules, edgesCopy);

  const implFilterFor = (modKey: string): ImplVisibilityFilter => {
    const callerPkgId = modules.get(modKey)?.pkgId ?? pkgIdOfModKey?.(modKey) ?? "";
    return buildImplFilterForModKey(modKey, callerPkgId, modules, edgesCopy);
  };

  return {
    scope: input.scope,
    modules,
    declByKey,
    aliases,
    edges: edgesCopy,
    facadeExports,
    implIndex,
    implFilterFor,
    pkgGrants: new Map(input.pkgGrants),
    bpResolveDiags,
    bpErroredTypes,
  };
}

/** 构造单份纯 `.jni` 蓝图声明节点（仅解析，不写跨模块戳，供 Phase 1a 调用） */
export function makeBlueprintModuleDecl(params: {
  readonly pkgModKey: string;
  readonly pkgId: PkgId;
  readonly module: string;
  readonly vis: "pub" | "pkg";
  readonly bpPath: string;
  readonly bpSurface: SurfaceModuleFile;
  readonly testSegs: readonly SurfaceModuleFile[];
  readonly clean: boolean;
  readonly parseDiags: readonly ModuleParseDiag[];
  readonly parseWarnings: readonly ModuleParseDiag[];
}): BlueprintModuleDecl {
  const bpFile = coreOf(params.bpSurface);
  stampModuleIdentity(bpFile, params.pkgId, params.pkgModKey);
  return {
    pkgModKey: params.pkgModKey,
    pkgId: params.pkgId,
    module: params.module,
    vis: params.vis,
    bpPath: params.bpPath,
    bpSurface: params.bpSurface,
    bpFile,
    testSegs: params.testSegs,
    clean: params.clean,
    parseDiags: params.parseDiags,
    parseWarnings: params.parseWarnings,
    constEvalStatus: "unevaluated",
  };
}
