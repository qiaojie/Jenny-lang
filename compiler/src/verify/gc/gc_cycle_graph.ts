// ============================================================================
// verify/gc/gc_cycle_graph —— 强引用类型图 G_S = (V, E_gc ∪ E_own)、Tarjan SCC 与 W0308
//
// 规范依据：next/03 §13.3；next/05 §5.3；next/08 W0308；P-04 §3.3、附录 C Q4-A / Q8。
// 设计原则：
//   1. 单态化实例由“非泛型复合类型种子 + 全可达模块 AST 定型标注（e.ty / e.inst / e.coerce）
//      + 工作队列不动点闭包”枚举，深度上限复用 post_inst.ts 的 POST_INST_MAX_DEPTH；
//   2. 只读消费 checkModuleReport 已定型模块上的标注，绝不为 G_S 触发第二次定型；
//      模块导入环成员（未进 collectImportedModules）仅将声明合并进只读索引；
//   3. 零平行状态表：白盒容器与结构化内建复用 predicates.ts 导出的 WHITE_BOX / STRUCTURAL_BUILTIN，
//      关联类型投影复用 decl_index.ts 的 resolveAssocChain，类型身份统一用 DeclKey 唯一名 nomName；
//   4. 零模块级可变状态（E37 安全）；不直接读取未展开的 TypeParam.bounds（E40 安全）；
//   5. Tarjan SCC、最短代表环链 BFS 与诊断落点 span 均按规范键与 (file, line, col) 确定性归一化，
//      完全与入口文件无关，保证多入口检查按 span 去重一致。
// ============================================================================

import { resolve } from "node:path";
import {
  NON_CHILD_KEYS,
  lastTypeArgs,
  type Coercion,
  type EnumDecl,
  type ErrorSpec,
  type Expr,
  type FieldDecl,
  type FnDecl,
  type ImplDecl,
  type ModuleFile as CoreModuleFile,
  type StructDecl,
  type TypeExpr,
  type TypeFn,
  type TypeName,
  type TypeParam,
} from "../../core/ast.ts";
import { coreOf } from "../../core/lower.ts";
import type { SourceSpan } from "../../frontend/span.ts";
import { reachableModules, type LoadedModule, type LoadedPackage } from "../../module/package.ts";
import { AUTO_MARKER_TRAITS } from "../../sema/builtins.ts";
import type { SemaDiagnostic } from "../../diagnostics/sema_diag.ts";
import { STRUCTURAL_BUILTIN, WHITE_BOX } from "../../sema/predicates.ts";
import { identName, nomName } from "../../sema/type_names.ts";
import { concreteAssocProjDeclSegs, expandAliasWithMap, resolveImplTargetType } from "../../sema/type_subst.ts";
import { FIX, W0308 } from "../decl_check/codes.ts";
import {
  assocTraitLookup,
  buildIndex,
  findImplEntityForMethod,
  pickProvider,
  resolveAssocChain,
  type DeclIndex,
} from "../decl_check/decl_index.ts";
import { matchPat } from "../../sema/impl_pat.ts";
import { type ImplProviderTable } from "../../sema/impl_providers.ts";
import { ensurePackageImplProviders } from "../../resolve/stamp_package.ts";
import { POST_INST_MAX_DEPTH } from "../decl_check/post_inst.ts";
import {
  ALLOWED_OPERATORS,
  OPAQUE_SPAN,
  TYPE_KINDS,
  substSelf,
  substTypeParams,
} from "../decl_check/type_utils.ts";
import type { ResolvedGcPolicy } from "./gc_policy.ts";

/** 多态递归展开的顶点数硬上限（配合 post_inst.ts 的 POST_INST_MAX_DEPTH 共同防爆） */
const MAX_VERTICES = 4096;

export type VertexId = string;

interface GsEdge {
  readonly from: VertexId;
  readonly to: VertexId;
  readonly kind: "gc" | "own";
  /** 是否经过主柄 `handle(own)` / `handle(own)?`（判定跨界强环，P-04 Q8 全档位报 W0308） */
  readonly viaHandleOwn: boolean;
  readonly label: string;
  readonly span: SourceSpan;
}

interface TypeWorkItem {
  readonly vertexId: VertexId;
  readonly declKey: string;
  readonly concreteArgs: readonly TypeExpr[];
  readonly depth: number;
}

interface FnWorkItem {
  readonly fn: FnDecl;
  readonly substMap: ReadonlyMap<string, TypeExpr>;
  readonly selfTy: TypeExpr | null;
  readonly selfTraitKey: string | null;
  readonly depth: number;
}

export interface GcCycleCheckInput {
  readonly core: CoreModuleFile;
  readonly coreBps: readonly CoreModuleFile[];
  readonly pkg: LoadedPackage | null;
  readonly declIdx: DeclIndex;
  readonly pkgLabels?: ReadonlyMap<string, string>;
  readonly nameFiles?: readonly CoreModuleFile[];
  readonly policy: ResolvedGcPolicy;
  readonly providerTable?: ImplProviderTable;
}

export interface GcCycleCheckResult {
  readonly diagnostics: SemaDiagnostic[];
  readonly truncated: boolean;
}

// ---------------------------------------------------------------------------
// 类型规范化、规范键与展示名（零平行表，纯函数）
// ---------------------------------------------------------------------------

function applySubstMap(
  idx: DeclIndex,
  t: TypeExpr,
  substMap: ReadonlyMap<string, TypeExpr>,
  selfTy?: TypeExpr | null,
  selfTraitKey?: string | null,
): TypeExpr {
  let out = t;
  if (substMap.size > 0) {
    const tps: TypeParam[] = [];
    const args: TypeExpr[] = [];
    for (const [name, arg] of substMap) {
      tps.push({ kind: "TypeParam", name, bounds: null, span: OPAQUE_SPAN });
      args.push(arg);
    }
    out = substTypeParams(out, tps, args, assocTraitLookup(idx));
  }
  if (selfTy !== undefined && selfTy !== null) {
    out = substSelf(out, selfTy, selfTraitKey ?? undefined) ?? out;
  }
  return out;
}

function normType(idx: DeclIndex, t: TypeExpr): TypeExpr {
  const exp = expandAliasWithMap(t, idx.typeAliases) ?? t;
  const expSegs = concreteAssocProjDeclSegs(exp);
  if (exp.kind === "TypeName" && expSegs !== null) {
    const base: TypeExpr = {
      ...exp,
      path: exp.path.slice(0, expSegs),
      segArgs: exp.segArgs.slice(0, expSegs),
      declSegs: expSegs,
      projTrait: undefined,
    };
    const r = resolveAssocChain(idx, base, exp.path.slice(expSegs), exp.projTrait);
    if (r !== null) return expandAliasWithMap(r, idx.typeAliases) ?? r;
  }
  return exp;
}

function canonErrorSpec(idx: DeclIndex, es: ErrorSpec | null): string {
  if (es === null) return "";
  if (es.kind === "ErrorAny") return "!AnyError";
  if (es.kind === "ErrorSingle") return `!${nomName(es.target)}`;
  const names = es.targets.map((t) => nomName(t)).sort();
  return `!(${names.join("|")})`;
}

function canonTypeKey(idx: DeclIndex, t0: TypeExpr, depth = 0): string {
  if (depth > POST_INST_MAX_DEPTH + 4) return "<depth_limit>";
  const t = normType(idx, t0);
  switch (t.kind) {
    case "TypeName": {
      const k = nomName(t);
      const args = lastTypeArgs(t)
        .filter((a) => a.kind !== "TypeConstArg")
        .map((a) => canonTypeKey(idx, a, depth + 1));
      return args.length > 0 ? `${k}<${args.join(",")}>` : k;
    }
    case "TypeNullable":
      return `${canonTypeKey(idx, t.inner, depth + 1)}?`;
    case "TypeRef": {
      const ps = t.params.length > 0 ? `(${t.params.join(",")})` : "";
      return `${t.ctor}${ps} ${canonTypeKey(idx, t.inner, depth + 1)}`;
    }
    case "TypeArray":
      return `[${t.len}]${canonTypeKey(idx, t.elem, depth + 1)}`;
    case "TypeSlice":
      return `${t.mutable ? "mut " : ""}[]${canonTypeKey(idx, t.elem, depth + 1)}`;
    case "TypeTuple":
      return `(${t.items.map((x) => canonTypeKey(idx, x, depth + 1)).join(",")})`;
    case "TypeResult":
      return `(${canonTypeKey(idx, t.ok, depth + 1)}${canonErrorSpec(idx, t.error)})`;
    case "TypeDyn": {
      const args = lastTypeArgs(t.target)
        .filter((a) => a.kind !== "TypeConstArg")
        .map((a) => canonTypeKey(idx, a, depth + 1));
      const base = args.length > 0 ? `${nomName(t.target)}<${args.join(",")}>` : nomName(t.target);
      return `${t.mode === "mut" ? "mut " : ""}dyn ${base}`;
    }
    case "TypeFn": {
      const ps = t.params.map((p, i) => `${t.paramModes[i] ?? "ro"}:${canonTypeKey(idx, p, depth + 1)}`);
      return `fn(${ps.join(",")})->${canonTypeKey(idx, t.ret.type, depth + 1)}${canonErrorSpec(idx, t.ret.error)}`;
    }
    case "TypeConstArg":
      return "<const>";
  }
}

function showSimpleType(idx: DeclIndex, t0: TypeExpr, depth = 0): string {
  if (depth > 8) return "…";
  const t = normType(idx, t0);
  switch (t.kind) {
    case "TypeName": {
      const base = t.path[t.path.length - 1] ?? nomName(t);
      const args = lastTypeArgs(t)
        .filter((a) => a.kind !== "TypeConstArg")
        .map((a) => showSimpleType(idx, a, depth + 1));
      return args.length > 0 ? `${base}<${args.join(", ")}>` : base;
    }
    case "TypeNullable": {
      const inner = normType(idx, t.inner);
      if (inner.kind === "TypeRef") {
        const ps = inner.params.length > 0 ? `(${inner.params.join(", ")})` : "";
        return `${inner.ctor}${ps}? ${showSimpleType(idx, inner.inner, depth + 1)}`;
      }
      return `${showSimpleType(idx, inner, depth + 1)}?`;
    }
    case "TypeRef": {
      const ps = t.params.length > 0 ? `(${t.params.join(", ")})` : "";
      return `${t.ctor}${ps} ${showSimpleType(idx, t.inner, depth + 1)}`;
    }
    case "TypeArray":
      return `[${t.len}]${showSimpleType(idx, t.elem, depth + 1)}`;
    case "TypeSlice":
      return `${t.mutable ? "mut " : ""}[]${showSimpleType(idx, t.elem, depth + 1)}`;
    case "TypeTuple":
      return `(${t.items.map((x) => showSimpleType(idx, x, depth + 1)).join(", ")})`;
    case "TypeResult":
      return `${showSimpleType(idx, t.ok, depth + 1)}!`;
    case "TypeDyn": {
      const base = t.target.path[t.target.path.length - 1] ?? nomName(t.target);
      return `${t.mode === "mut" ? "mut " : ""}dyn ${base}`;
    }
    case "TypeFn": {
      const ps = t.params.map((p, i) => {
        const m = t.paramModes[i];
        return `${m !== null && m !== undefined ? `${m} ` : ""}${showSimpleType(idx, p, depth + 1)}`;
      });
      return `fn(${ps.join(", ")}) -> ${showSimpleType(idx, t.ret.type, depth + 1)}`;
    }
    case "TypeConstArg":
      return "_";
  }
}

function fnCarrierVertex(idx: DeclIndex, ctor: "gc" | "heap", fnTy: TypeFn): { readonly id: VertexId; readonly display: string } {
  const sigKey = canonTypeKey(idx, fnTy);
  return {
    id: `C:${ctor}_fn:${sigKey}`,
    display: `${ctor} ${showSimpleType(idx, fnTy)}`,
  };
}

function dynCarrierVertex(idx: DeclIndex, ctor: "gc" | "heap", traitTarget: TypeName): { readonly id: VertexId; readonly display: string } | null {
  const trKey = nomName(traitTarget);
  if (AUTO_MARKER_TRAITS.has(trKey)) return null;
  const args = lastTypeArgs(traitTarget)
    .filter((a) => a.kind !== "TypeConstArg")
    .map((a) => canonTypeKey(idx, a));
  const canon = args.length > 0 ? `${trKey}<${args.join(",")}>` : trKey;
  const shortName = traitTarget.path[traitTarget.path.length - 1] ?? trKey;
  const showArgs = lastTypeArgs(traitTarget)
    .filter((a) => a.kind !== "TypeConstArg")
    .map((a) => showSimpleType(idx, a));
  const disp = showArgs.length > 0 ? `${ctor} dyn ${shortName}<${showArgs.join(", ")}>` : `${ctor} dyn ${shortName}`;
  return { id: `C:${ctor}_dyn:${canon}`, display: disp };
}

function namedVertex(
  idx: DeclIndex,
  declKey: string,
  concreteArgs: readonly TypeExpr[],
): { readonly id: VertexId; readonly display: string } {
  const argKeys = concreteArgs.map((a) => canonTypeKey(idx, a));
  const id = argKeys.length > 0 ? `T:${declKey}<${argKeys.join(",")}>` : `T:${declKey}`;
  const showArgs = concreteArgs.map((a) => showSimpleType(idx, a));
  const display = showArgs.length > 0 ? `${declKey}<${showArgs.join(", ")}>` : declKey;
  return { id, display };
}

/** 判断类型是否不含自由类型形参或占位 `<opaque>` */
function isConcreteType(idx: DeclIndex, t0: TypeExpr, freeParams: ReadonlySet<string>, depth = 0): boolean {
  if (depth > POST_INST_MAX_DEPTH + 4) return false;
  const t = normType(idx, t0);
  switch (t.kind) {
    case "TypeName": {
      if (t.path[0] === "<opaque>") return false;
      if (t.declKey === undefined && t.path.length === 1 && freeParams.has(t.path[0]!)) return false;
      if (t.declKey === undefined && t.path[0] === "Self") return false;
      for (const sa of t.segArgs) {
        for (const a of sa) {
          if (a.kind === "TypeConstArg") continue;
          if (!isConcreteType(idx, a, freeParams, depth + 1)) return false;
        }
      }
      return true;
    }
    case "TypeNullable":
    case "TypeRef":
      return isConcreteType(idx, t.inner, freeParams, depth + 1);
    case "TypeArray":
    case "TypeSlice":
      return isConcreteType(idx, t.elem, freeParams, depth + 1);
    case "TypeTuple":
      return t.items.every((x) => isConcreteType(idx, x, freeParams, depth + 1));
    case "TypeResult":
      return isConcreteType(idx, t.ok, freeParams, depth + 1);
    case "TypeDyn":
      return lastTypeArgs(t.target)
        .filter((a) => a.kind !== "TypeConstArg")
        .every((a) => isConcreteType(idx, a, freeParams, depth + 1));
    case "TypeFn":
      return (
        t.params.every((p) => isConcreteType(idx, p, freeParams, depth + 1)) &&
        isConcreteType(idx, t.ret.type, freeParams, depth + 1)
      );
    case "TypeConstArg":
      return true;
  }
}

function buildParamMap(
  idx: DeclIndex,
  typeParams: readonly TypeParam[],
  args: readonly TypeExpr[],
): Map<string, TypeExpr> | null {
  if (typeParams.some((tp) => tp.isPack === true)) return null;
  const nonConst = typeParams.filter((tp) => tp.isConst !== true);
  const nonConstArgs = args.filter((a) => a.kind !== "TypeConstArg");
  if (nonConst.length === 0 || nonConst.length !== nonConstArgs.length) return null;
  const m = new Map<string, TypeExpr>();
  for (let i = 0; i < nonConst.length; i++) {
    m.set(nonConst[i]!.name, normType(idx, nonConstArgs[i]!));
  }
  return m;
}

function stripOuterToRef(idx: DeclIndex, t0: TypeExpr): Extract<TypeExpr, { kind: "TypeRef" }> | null {
  let t = normType(idx, t0);
  if (t.kind === "TypeResult") t = normType(idx, t.ok);
  if (t.kind === "TypeNullable") t = normType(idx, t.inner);
  return t.kind === "TypeRef" ? t : null;
}

function stripEraseShell(idx: DeclIndex, t0: TypeExpr, ctor: "gc" | "heap"): TypeExpr {
  let t = normType(idx, t0);
  if (t.kind === "TypeNullable") t = normType(idx, t.inner);
  if (t.kind === "TypeRef" && t.ctor === ctor && !t.params.includes("weak")) {
    return normType(idx, t.inner);
  }
  return t;
}

// ---------------------------------------------------------------------------
// 核心图构建与 Tarjan SCC
// ---------------------------------------------------------------------------

function cmpSpan(a: SourceSpan, b: SourceSpan): number {
  const fa = resolve(a.file);
  const fb = resolve(b.file);
  if (fa !== fb) return fa < fb ? -1 : 1;
  if (a.startLine !== b.startLine) return a.startLine - b.startLine;
  return a.startCol - b.startCol;
}

function cmpEdge(a: GsEdge, b: GsEdge): number {
  if (a.from !== b.from) return a.from < b.from ? -1 : 1;
  if (a.to !== b.to) return a.to < b.to ? -1 : 1;
  if (a.kind !== b.kind) return a.kind < b.kind ? -1 : 1;
  if (a.viaHandleOwn !== b.viaHandleOwn) return a.viaHandleOwn ? -1 : 1;
  const sp = cmpSpan(a.span, b.span);
  if (sp !== 0) return sp;
  return a.label < b.label ? -1 : a.label > b.label ? 1 : 0;
}

/** 收集全部可达模块文件（核对补充第 8 条：绝不触发二次定型，只读取已定型 AST 或声明） */
function collectGraphInputs(input: GcCycleCheckInput): {
  readonly scanFiles: CoreModuleFile[];
  readonly idx: DeclIndex;
} {
  const scanFiles: CoreModuleFile[] = [];
  const seenFile = new Set<object>();
  const addFile = (f: CoreModuleFile | null | undefined): void => {
    if (f === null || f === undefined || seenFile.has(f)) return;
    seenFile.add(f);
    scanFiles.push(f);
  };
  addFile(input.core);
  for (const bp of input.coreBps) addFile(bp);

  const extraDeclCores: CoreModuleFile[] = [];
  if (input.pkg !== null) {
    for (const dep of reachableModules(input.pkg)) {
      if (dep.parseDiags !== undefined && dep.parseDiags.length > 0) continue;
      if (dep.bpFile !== null && dep.bpFile !== undefined) addFile(coreOf(dep.bpFile));
      if (dep.implFile !== null && dep.implFile !== undefined) addFile(coreOf(dep.implFile));
      if (dep.bpFile == null && dep.implFile == null) addFile(coreOf(dep.file));
      extraDeclCores.push(coreOf(dep.file));
    }
  }

  // 若存在因模块导入环未进入 declIdx 的可达依赖模块，仅将其声明合并入只读索引，不二次定型
  let idx = input.declIdx;
  if (extraDeclCores.length > 0) {
    let missingDecl = false;
    for (const df of extraDeclCores) {
      for (const it of df.items) {
        if (it.kind === "StructDecl" || it.kind === "EnumDecl") {
          const allKnown = idx.structs.size + idx.onlyEnums.size;
          void allKnown;
          const found = [...idx.structs.values()].includes(it as StructDecl) || [...idx.onlyEnums.values()].includes(it as EnumDecl);
          if (!found) {
            missingDecl = true;
            break;
          }
        }
      }
      if (missingDecl) break;
    }
    if (missingDecl) {
      const mergedFiles = [input.core, ...input.coreBps, ...extraDeclCores];
      const pt = input.providerTable ?? (input.pkg !== null ? ensurePackageImplProviders(input.pkg, input.declIdx.typeQueryContext.targetPtrBytes ?? 8) : undefined);
      idx = buildIndex(mergedFiles, input.pkgLabels, input.nameFiles ?? mergedFiles, undefined, input.declIdx.typeQueryContext.targetPtrBytes ?? 8, [], pt);
    }
  }
  return { scanFiles, idx };
}

/** 构造 $G_S$、运行 Tarjan SCC 并按有效策略产出 `W0308` 诊断 */
export function checkGcStrongCycles(input: GcCycleCheckInput): GcCycleCheckResult {
  // forbid 档所有 gc 已报 E0520，不叠报 W0308（P-04 附录 C Q8）
  if (input.policy.effectivePolicy === "forbid") {
    return { diagnostics: [], truncated: false };
  }

  const { scanFiles, idx } = collectGraphInputs(input);
  const vertices = new Map<VertexId, string>(); // VertexId -> 展示名
  const adj = new Map<VertexId, GsEdge[]>();
  const edgeKeys = new Set<string>();
  const expandedTypes = new Set<VertexId>();
  const expandedFns = new Set<string>();
  const typeQueue: TypeWorkItem[] = [];
  const fnQueue: FnWorkItem[] = [];
  let truncated = false;

  const ensureVertex = (id: VertexId, display: string): boolean => {
    if (vertices.has(id)) return true;
    if (vertices.size >= MAX_VERTICES) {
      truncated = true;
      return false;
    }
    vertices.set(id, display);
    adj.set(id, []);
    return true;
  };

  const addEdge = (edge: GsEdge): void => {
    const k = `${edge.from}\u0000${edge.to}\u0000${edge.kind}\u0000${edge.viaHandleOwn ? "1" : "0"}\u0000${resolve(edge.span.file)}:${edge.span.startLine}:${edge.span.startCol}\u0000${edge.label}`;
    if (edgeKeys.has(k)) return;
    edgeKeys.add(k);
    const list = adj.get(edge.from);
    if (list !== undefined) list.push(edge);
  };

  const enqueueType = (declKey: string, concreteArgs: readonly TypeExpr[], depth: number): VertexId | null => {
    const decl = idx.structs.get(declKey) ?? idx.onlyEnums.get(declKey);
    if (decl === undefined) return null;
    const nonConstTps = decl.typeParams.filter((tp) => tp.isConst !== true);
    if (nonConstTps.length !== concreteArgs.length) return null;
    const v = namedVertex(idx, declKey, concreteArgs);
    if (!ensureVertex(v.id, v.display)) return null;
    if (!expandedTypes.has(v.id)) {
      if (depth > POST_INST_MAX_DEPTH) {
        truncated = true;
        return v.id;
      }
      expandedTypes.add(v.id);
      typeQueue.push({ vertexId: v.id, declKey, concreteArgs, depth });
    }
    return v.id;
  };

  const enqueueFn = (
    fn: FnDecl,
    typeParams: readonly TypeParam[],
    args: readonly TypeExpr[],
    selfTy: TypeExpr | null,
    selfTraitKey: string | null,
    depth: number,
    freeParams: ReadonlySet<string>,
  ): void => {
    if (fn.body === null) return;
    if (args.some((a) => a.kind !== "TypeConstArg" && !isConcreteType(idx, a, freeParams))) return;
    const substMap = buildParamMap(idx, typeParams, args);
    if (substMap === null || substMap.size === 0) return;
    const fnKey = `${resolve(fn.span.file)}:${fn.span.startLine}:${fn.span.startCol}:${fn.name}<${[...substMap.entries()].map(([k, v]) => `${k}=${canonTypeKey(idx, v)}`).join(",")}>`;
    if (expandedFns.has(fnKey)) return;
    if (depth > POST_INST_MAX_DEPTH) {
      truncated = true;
      return;
    }
    expandedFns.add(fnKey);
    fnQueue.push({ fn, substMap, selfTy, selfTraitKey, depth });
  };

  /** 扫描具体 TypeExpr 中出现的全部具名泛型实例并入队 */
  const collectTypeInstancesInType = (
    t0: TypeExpr,
    freeParams: ReadonlySet<string>,
    depth: number,
    recur = 0,
  ): void => {
    if (recur > POST_INST_MAX_DEPTH + 4) return;
    const t = normType(idx, t0);
    switch (t.kind) {
      case "TypeName": {
        const key = nomName(t);
        const args = lastTypeArgs(t).filter((a) => a.kind !== "TypeConstArg");
        for (const a of args) collectTypeInstancesInType(a, freeParams, depth, recur + 1);
        if (args.length > 0 && isConcreteType(idx, t, freeParams)) {
          enqueueType(key, args, depth);
        }
        break;
      }
      case "TypeNullable":
      case "TypeRef":
        collectTypeInstancesInType(t.inner, freeParams, depth, recur + 1);
        break;
      case "TypeArray":
      case "TypeSlice":
        collectTypeInstancesInType(t.elem, freeParams, depth, recur + 1);
        break;
      case "TypeTuple":
        for (const it of t.items) collectTypeInstancesInType(it, freeParams, depth, recur + 1);
        break;
      case "TypeResult":
        collectTypeInstancesInType(t.ok, freeParams, depth, recur + 1);
        break;
      case "TypeFn":
        for (const p of t.params) collectTypeInstancesInType(p, freeParams, depth, recur + 1);
        collectTypeInstancesInType(t.ret.type, freeParams, depth, recur + 1);
        break;
      case "TypeDyn":
        for (const a of lastTypeArgs(t.target)) {
          if (a.kind !== "TypeConstArg") collectTypeInstancesInType(a, freeParams, depth, recur + 1);
        }
        break;
      default:
        break;
    }
  };

  /**
   * 从起点顶点 `from` 沿类型 `t0` 递归穿透抽取 $E_{\text{gc}}$ 与 $E_{\text{own}}$ 边（next/03 §13.3）。
   * - 非强边（`gc(weak)`、弱柄 `handle`、`arena` 族、`BumpArena`、`raw`、`shared`、`borrow`、标量、视图、`error`）立即停止；
   * - 强托管 `gc U` 置 `curKind = "gc"`；主柄 `handle(own) U` 置 `viaHandleOwn = true`；
   * - 元组、`[N]X`、`X?`、`X ! E`、白盒容器 `WHITE_BOX`、结构化内建 `STRUCTURAL_BUILTIN` 透明穿透。
   */
  const extractTypeEdges = (
    from: VertexId,
    t0: TypeExpr,
    curKind: "gc" | "own" | null,
    viaHandleOwn: boolean,
    label: string,
    span: SourceSpan,
    depth: number,
    freeParams: ReadonlySet<string>,
    recur = 0,
  ): void => {
    if (recur > POST_INST_MAX_DEPTH + 4) return;
    const t = normType(idx, t0);
    switch (t.kind) {
      case "TypeNullable":
        extractTypeEdges(from, t.inner, curKind, viaHandleOwn, label, span, depth, freeParams, recur + 1);
        return;
      case "TypeResult":
        extractTypeEdges(from, t.ok, curKind, viaHandleOwn, label, span, depth, freeParams, recur + 1);
        return;
      case "TypeTuple":
        for (const it of t.items) {
          extractTypeEdges(from, it, curKind, viaHandleOwn, label, span, depth, freeParams, recur + 1);
        }
        return;
      case "TypeArray":
        extractTypeEdges(from, t.elem, curKind, viaHandleOwn, label, span, depth, freeParams, recur + 1);
        return;
      case "TypeRef": {
        if (t.ctor === "gc") {
          // gc(weak) 不入图
          if (t.params.includes("weak")) return;
          const inner = normType(idx, t.inner);
          if (inner.kind === "TypeDyn") {
            const c = dynCarrierVertex(idx, "gc", inner.target);
            if (c !== null && ensureVertex(c.id, c.display)) {
              addEdge({ from, to: c.id, kind: "gc", viaHandleOwn, label, span });
            }
            return;
          }
          if (inner.kind === "TypeFn") {
            const c = fnCarrierVertex(idx, "gc", inner);
            if (ensureVertex(c.id, c.display)) {
              addEdge({ from, to: c.id, kind: "gc", viaHandleOwn, label, span });
            }
            return;
          }
          extractTypeEdges(from, inner, "gc", viaHandleOwn, label, span, depth, freeParams, recur + 1);
          return;
        }
        if (t.ctor === "heap") {
          const inner = normType(idx, t.inner);
          const nextKind: "gc" | "own" = curKind ?? "own";
          if (inner.kind === "TypeDyn") {
            const c = dynCarrierVertex(idx, "heap", inner.target);
            if (c !== null && ensureVertex(c.id, c.display)) {
              addEdge({ from, to: c.id, kind: nextKind, viaHandleOwn, label, span });
            }
            return;
          }
          if (inner.kind === "TypeFn") {
            const c = fnCarrierVertex(idx, "heap", inner);
            if (ensureVertex(c.id, c.display)) {
              addEdge({ from, to: c.id, kind: nextKind, viaHandleOwn, label, span });
            }
            return;
          }
          extractTypeEdges(from, inner, nextKind, viaHandleOwn, label, span, depth, freeParams, recur + 1);
          return;
        }
        if (t.ctor === "handle") {
          // 弱柄 `handle U` 不入图；主柄 `handle(own) U` 纳入强拥有边并标记 viaHandleOwn
          if (!t.params.includes("own")) return;
          extractTypeEdges(from, t.inner, curKind ?? "own", true, label, span, depth, freeParams, recur + 1);
          return;
        }
        // arena / raw / shared / borrow 均不入 $G_S$
        return;
      }
      case "TypeName": {
        const key = nomName(t);
        if (key === "BumpArena" || key === "String" || key === "str" || key === "literal" || key === "AnyError") return;
        const args = lastTypeArgs(t).filter((a) => a.kind !== "TypeConstArg");
        // 内建白盒容器（未被用户同名类型遮蔽）与结构化内建透明穿透（直接复用 predicates.ts 单一真值源，设计卡 FC-1）
        const isBuiltinWb =
          WHITE_BOX.has(key) &&
          (t.declKey === undefined || !t.declKey.includes(":")) &&
          !idx.structs.has(key) &&
          !idx.onlyEnums.has(key) &&
          !idx.typeAliases.has(key);
        if (isBuiltinWb || STRUCTURAL_BUILTIN.has(key)) {
          const wbArgs = key === "InlineBuf" ? args.slice(0, 1) : args;
          for (const a of wbArgs) {
            extractTypeEdges(from, a, curKind, viaHandleOwn, label, span, depth, freeParams, recur + 1);
          }
          return;
        }
        // 具名复合类型（struct / enum）
        const decl = idx.structs.get(key) ?? idx.onlyEnums.get(key);
        if (decl !== undefined && isConcreteType(idx, t, freeParams)) {
          const targetId = enqueueType(key, args, depth + 1);
          if (targetId !== null) {
            addEdge({
              from,
              to: targetId,
              kind: curKind ?? "own",
              viaHandleOwn,
              label,
              span,
            });
          }
        }
        return;
      }
      default:
        // TypeSlice / TypeDyn(栈) / TypeFn(栈) / TypeConstArg 不入图
        return;
    }
  };

  /** 从调用点 `e.inst.call` 解析目标泛型函数/方法并入队（复用 decl_check/post_inst 同口径） */
  const enqueueCallFromInst = (
    e: Expr,
    substType: (t: TypeExpr) => TypeExpr,
    depth: number,
    freeParams: ReadonlySet<string>,
  ): void => {
    const note = e.inst?.call;
    if (note === undefined) return;
    if (e.kind === "IdentExpr") {
      const fn = idx.fns.get(identName(e));
      if (fn !== undefined && fn.typeParams.length > 0 && note.dictArgs.length === fn.typeParams.length) {
        enqueueFn(fn, fn.typeParams, note.dictArgs.map(substType), null, null, depth, freeParams);
      }
      return;
    }
    if (e.kind !== "CallExpr") return;
    const c = e.callee;
    if (c.kind === "IdentExpr") {
      const fn = idx.fns.get(identName(c));
      if (fn !== undefined && fn.typeParams.length > 0 && note.dictArgs.length === fn.typeParams.length) {
        enqueueFn(fn, fn.typeParams, note.dictArgs.map(substType), null, null, depth, freeParams);
      }
      return;
    }
    if (c.kind === "FieldExpr") {
      if (note.implId !== undefined) {
        const hit = findImplEntityForMethod(idx, note.implId, c.name);
        if (hit === null) return;
        const { entity, fn } = hit;
        const implTps = entity.decl.typeParams;
        let implArgs: TypeExpr[] = [];
        const recvTySub = note.recvTy !== null ? substType(note.recvTy) : null;
        const recvCore = recvTySub !== null
          ? (() => {
              const r0 = normType(idx, recvTySub);
              if (r0.kind === "TypeRef" && (r0.ctor === "heap" || r0.ctor === "borrow" || r0.ctor === "arena" || (r0.ctor === "gc" && !r0.params.includes("weak")))) {
                return normType(idx, r0.inner);
              }
              return r0;
            })()
          : null;
        if (implTps.length > 0) {
          if (note.implArgs.length === implTps.length) {
            implArgs = note.implArgs.map(substType);
          } else if (recvCore !== null) {
            const theta = new Map<string, TypeExpr>();
            const tpSet = new Set(entity.tps);
            if (matchPat(entity.target, recvCore, theta, tpSet, idx.typeAliases, idx.typeQueryContext.targetPtrBytes ?? 8, idx.typeQueryContext.evalConstInt)) {
              implArgs = implTps.map(
                (tp) => theta.get(tp.name) ?? ({ kind: "TypeName", path: [tp.name], segArgs: [[]], span: e.span } as TypeExpr),
              );
            }
          }
        }
        const methodArgs = note.dictArgs.map(substType);
        const mergedTps: TypeParam[] = [];
        const mergedArgs: TypeExpr[] = [];
        const seenTp = new Set<string>();
        for (let i = 0; i < fn.typeParams.length && i < methodArgs.length; i++) {
          const tp = fn.typeParams[i]!;
          seenTp.add(tp.name);
          mergedTps.push(tp);
          mergedArgs.push(methodArgs[i]!);
        }
        for (let i = 0; i < implTps.length && i < implArgs.length; i++) {
          const tp = implTps[i]!;
          if (seenTp.has(tp.name)) continue;
          mergedTps.push(tp);
          mergedArgs.push(implArgs[i]!);
        }
        if (mergedTps.length > 0) {
          enqueueFn(fn, mergedTps, mergedArgs, recvCore ?? entity.forType, entity.trait, depth, freeParams);
        }
        return;
      }
      // 模块限定自由函数（如 `lib.make_cb(c)`）：c.declKey 由 resolver 写入
      if (c.declKey !== undefined) {
        const fn = idx.fns.get(identName(c as unknown as Extract<Expr, { kind: "IdentExpr" }>));
        if (fn !== undefined && fn.typeParams.length > 0 && note.dictArgs.length === fn.typeParams.length) {
          enqueueFn(fn, fn.typeParams, note.dictArgs.map(substType), null, null, depth, freeParams);
        }
      }
    }
  };

  /** 从构造点 `e.inst.ctor` 提取具体类型实例入队 */
  const enqueueCtorFromInst = (
    e: Expr,
    substType: (t: TypeExpr) => TypeExpr,
    depth: number,
    freeParams: ReadonlySet<string>,
  ): void => {
    const ctorArgs = e.inst?.ctor;
    if (ctorArgs === undefined || ctorArgs.length === 0) return;
    const concrete = ctorArgs.map(substType).filter((a) => a.kind !== "TypeConstArg");
    if (concrete.some((a) => !isConcreteType(idx, a, freeParams))) return;
    let base: TypeName | null = null;
    if (e.kind === "ConstructExpr" && e.head.kind === "RecordHead") {
      base = e.head.type;
    } else if (e.ty?.kind === "TypeName") {
      base = e.ty;
    }
    if (base !== null) {
      enqueueType(nomName(base), concrete, depth);
    }
  };

  /** 检查泛型 impl 算符重载（BinaryExpr / UnaryExpr / IndexExpr） */
  const enqueueOpFromExpr = (
    e: Expr,
    substType: (t: TypeExpr) => TypeExpr,
    depth: number,
    freeParams: ReadonlySet<string>,
  ): void => {
    let recvRaw: TypeExpr | undefined;
    let op = "";
    let arity: 1 | 2 = 2;
    if (e.kind === "BinaryExpr") {
      recvRaw = e.left.ty;
      op = e.op;
      arity = 2;
    } else if (e.kind === "UnaryExpr" && (e.op === "-" || e.op === "~")) {
      recvRaw = e.operand.ty;
      op = e.op;
      arity = 1;
    } else if (e.kind === "IndexExpr") {
      recvRaw = e.target.ty;
      op = "[]";
      arity = 2;
    } else {
      return;
    }
    if (recvRaw === undefined) return;
    const sub = substType(recvRaw);
    if (!isConcreteType(idx, sub, freeParams)) return;
    const r0 = normType(idx, sub);
    const r1 = r0.kind === "TypeRef" && (r0.ctor === "heap" || (r0.ctor === "gc" && !r0.params.includes("weak"))) ? normType(idx, r0.inner) : r0;
    const lop = op === "!=" ? "==" : op;
    if (r1.kind !== "TypeName" || !ALLOWED_OPERATORS.has(lop)) return;
    const sel = pickProvider(idx, { kind: "op", op: lop, arity }, r1);
    if (sel === null || sel.prov.entity.decl.typeParams.length === 0) return;
    const implTps = sel.prov.entity.decl.typeParams;
    const implArgs = implTps.map(
      (tp) => sel.theta.get(tp.name) ?? ({ kind: "TypeName", path: [tp.name], segArgs: [[]], span: e.span } as TypeExpr),
    );
    enqueueFn(sel.prov.fn, implTps, implArgs, r1, sel.prov.entity.trait, depth, freeParams);
  };

  /** 处理一处 `new gc fn[caps]` / `new heap fn[caps]` 闭包捕获点 */
  const processClosureCapture = (
    ne: Extract<Expr, { kind: "NewExpr" }>,
    curEnv: ReadonlyMap<string, TypeExpr>,
    substType: (t: TypeExpr) => TypeExpr,
    depth: number,
    freeParams: ReadonlySet<string>,
  ): void => {
    if ((ne.head.ctor !== "gc" && ne.head.ctor !== "heap") || ne.operand.kind !== "ClosureExpr") return;
    const cl = ne.operand;
    // 优先使用检查器定型好的 NewExpr.ty，其次回退语法拼装 TypeFn
    let fnTy: TypeFn | null = null;
    if (ne.ty !== undefined) {
      const subTy = normType(idx, substType(ne.ty));
      if (subTy.kind === "TypeRef" && subTy.ctor === ne.head.ctor) {
        const inner = normType(idx, subTy.inner);
        if (inner.kind === "TypeFn") fnTy = inner;
      }
    }
    if (fnTy === null && cl.ty !== undefined) {
      const subCl = normType(idx, substType(cl.ty));
      if (subCl.kind === "TypeFn") fnTy = subCl;
    }
    if (fnTy === null) {
      const params: TypeExpr[] = [];
      const paramModes: ("mut" | "own" | null)[] = [];
      for (const p of cl.params) {
        if (p.type === null) return;
        params.push(substType(p.type));
        paramModes.push(p.mode);
      }
      const retType: TypeExpr = cl.ret !== null
        ? substType(cl.ret.type)
        : ({ kind: "TypeName", path: ["void"], segArgs: [[]], span: cl.span } as TypeExpr);
      fnTy = {
        kind: "TypeFn",
        params,
        paramModes,
        ret: { kind: "ReturnSpec", type: retType, error: cl.ret?.error ?? null, span: cl.span },
        span: cl.span,
      };
    }
    if (!isConcreteType(idx, fnTy, freeParams)) return;
    const carrier = fnCarrierVertex(idx, ne.head.ctor, fnTy);
    if (!ensureVertex(carrier.id, carrier.display)) return;

    // 核对补充第 7 条：next/03 §13.3 将 new gc fn 捕获点出发指向强持有目标的边归入 E_gc；heap fn 归入 E_own（捕获 gc 时穿透置 gc）
    const baseKind: "gc" | "own" | null = ne.head.ctor === "gc" ? "gc" : "own";
    for (const cap of cl.captures) {
      const rawCapTy = cap.init?.ty ?? curEnv.get(cap.name);
      if (rawCapTy === undefined) continue;
      const capTy = normType(idx, substType(rawCapTy));
      if (!isConcreteType(idx, capTy, freeParams)) continue;
      const modeTag = cap.mode ?? "borrow";
      const label = `捕获 ${modeTag} ${cap.name}: ${showSimpleType(idx, capTy)}`;
      extractTypeEdges(carrier.id, capTy, baseKind, false, label, cap.span, depth, freeParams);
    }
  };

  /** 处理一处 `ToDyn`（gc dyn）或 `ToHeapDyn`（heap dyn）擦除点 */
  const processErasureCoercions = (
    e: Expr,
    substType: (t: TypeExpr) => TypeExpr,
    depth: number,
    freeParams: ReadonlySet<string>,
  ): void => {
    const cs: readonly Coercion[] | undefined = e.coerce;
    if (cs === undefined || cs.length === 0) return;
    for (const c of cs) {
      if (c.kind !== "ToDyn" && c.kind !== "ToHeapDyn") continue;
      const targetRef = stripOuterToRef(idx, substType(c.to));
      if (targetRef === null || (targetRef.ctor !== "gc" && targetRef.ctor !== "heap")) continue;
      if (targetRef.params.includes("weak")) continue;
      const innerDyn = normType(idx, targetRef.inner);
      if (innerDyn.kind !== "TypeDyn") continue;
      const traitTarget = innerDyn.target;
      if (!isConcreteType(idx, innerDyn, freeParams)) continue;
      const carrier = dynCarrierVertex(idx, targetRef.ctor, traitTarget);
      if (carrier === null || !ensureVertex(carrier.id, carrier.display)) continue;

      const subErase = substType(c.eraseTy);
      const concreteTy = stripEraseShell(idx, subErase, targetRef.ctor);
      if (!isConcreteType(idx, concreteTy, freeParams)) continue;
      // 核对补充第 7 条：next/03 §13.3 将 gc dyn 擦除点出发的边归入 E_gc，heap dyn 擦除点归入 E_own
      const baseKind: "gc" | "own" = targetRef.ctor === "gc" ? "gc" : "own";
      const label = `擦除 ${showSimpleType(idx, concreteTy)} -> ${carrier.display}`;
      extractTypeEdges(carrier.id, concreteTy, baseKind, false, label, e.span, depth, freeParams);
    }
  };

  /** 在给定的代换映射与词法环境下扫描 AST 子树，收集实例化、捕获点与擦除点 */
  const scanSubtree = (
    root: unknown,
    substMap: ReadonlyMap<string, TypeExpr>,
    selfTy: TypeExpr | null,
    selfTraitKey: string | null,
    initEnv: ReadonlyMap<string, TypeExpr>,
    depth: number,
    freeParams: ReadonlySet<string>,
  ): void => {
    const seen = new Set<object>();
    const substType = (t: TypeExpr): TypeExpr =>
      substMap.size > 0 || selfTy !== null ? applySubstMap(idx, t, substMap, selfTy, selfTraitKey) : t;

    const walk = (v: unknown, curEnv: ReadonlyMap<string, TypeExpr>): void => {
      if (v === null || v === undefined || typeof v !== "object" || seen.has(v)) return;
      seen.add(v);
      if (Array.isArray(v)) {
        for (const item of v) walk(item, curEnv);
        return;
      }
      const rec = v as Record<string, unknown>;
      const kind = typeof rec.kind === "string" ? rec.kind : "";

      if (kind !== "" && TYPE_KINDS.has(kind)) {
        const sub = substType(v as TypeExpr);
        collectTypeInstancesInType(sub, freeParams, depth);
        return;
      }

      // 跟踪局部绑定类型（供闭包捕获变量查类型，与 post_inst.ts 同口径）
      let nextEnv = curEnv;
      if (kind === "ValStmt") {
        const vs = v as Extract<import("../../core/ast.ts").Stmt, { kind: "ValStmt" }>;
        if (vs.pattern.kind === "PatternBinding") {
          const bt = vs.typeAnn ?? vs.value.ty;
          if (bt !== undefined) {
            const m = new Map(curEnv);
            m.set(vs.pattern.name, bt);
            nextEnv = m;
          }
        }
      } else if (kind === "VarStmt") {
        const vs = v as Extract<import("../../core/ast.ts").Stmt, { kind: "VarStmt" }>;
        const bt = vs.typeAnn ?? vs.value.ty;
        if (bt !== undefined) {
          const m = new Map(curEnv);
          m.set(vs.name, bt);
          nextEnv = m;
        }
      } else if (kind === "ClosureExpr") {
        const cl = v as Extract<Expr, { kind: "ClosureExpr" }>;
        const m = new Map(curEnv);
        for (const p of cl.params) {
          if (p.type !== null) m.set(p.name, p.type);
        }
        nextEnv = m;
      }

      if (kind.endsWith("Expr")) {
        const expr = v as Expr;
        if (expr.ty !== undefined) {
          collectTypeInstancesInType(substType(expr.ty), freeParams, depth);
        }
        if (expr.kind === "NewExpr") {
          processClosureCapture(expr, curEnv, substType, depth, freeParams);
        }
        processErasureCoercions(expr, substType, depth, freeParams);
        enqueueCallFromInst(expr, substType, depth + 1, freeParams);
        enqueueCtorFromInst(expr, substType, depth, freeParams);
        enqueueOpFromExpr(expr, substType, depth + 1, freeParams);
      }

      for (const [k, val] of Object.entries(rec)) {
        if (NON_CHILD_KEYS.has(k)) continue;
        walk(val, nextEnv);
      }
    };

    walk(root, initEnv);
  };

  // ==================== 第一阶段：种子收集 ====================

  const emptyMap = new Map<string, TypeExpr>();
  const emptyFree = new Set<string>();

  // 1) 全部非泛型具名复合类型（struct / enum）直接入队（保证纯声明文件完整入图）
  for (const key of [...idx.structs.keys()].sort()) {
    const decl = idx.structs.get(key)!;
    if (decl.typeParams.filter((tp) => tp.isConst !== true).length === 0) {
      enqueueType(key, [], 0);
    }
  }
  for (const key of [...idx.onlyEnums.keys()].sort()) {
    const decl = idx.onlyEnums.get(key)!;
    if (decl.typeParams.filter((tp) => tp.isConst !== true).length === 0) {
      enqueueType(key, [], 0);
    }
  }

  // 2) 扫描全部可达模块的非泛型顶层声明（收集具体实例、泛型调用、闭包捕获点与擦除点）
  const scanFnDeclConcrete = (fn: FnDecl, selfTy: TypeExpr | null, selfTraitKey: string | null): void => {
    if (fn.typeParams.filter((tp) => tp.isConst !== true).length > 0) return;
    const env = new Map<string, TypeExpr>();
    for (const p of fn.params) {
      if (p.type !== null) {
        env.set(p.name, p.type);
        collectTypeInstancesInType(p.type, emptyFree, 0);
      } else if (p.isSelf && selfTy !== null) {
        env.set("self", selfTy);
      }
      if (p.default !== null) scanSubtree(p.default, emptyMap, selfTy, selfTraitKey, env, 0, emptyFree);
    }
    if (fn.variadic !== null) {
      env.set(fn.variadic.name, fn.variadic.type);
      collectTypeInstancesInType(fn.variadic.type, emptyFree, 0);
    }
    if (fn.ret !== null) collectTypeInstancesInType(fn.ret.type, emptyFree, 0);
    if (fn.body !== null) scanSubtree(fn.body, emptyMap, selfTy, selfTraitKey, env, 0, emptyFree);
  };

  for (const f of scanFiles) {
    for (const it of f.items) {
      switch (it.kind) {
        case "FnDecl":
          scanFnDeclConcrete(it, null, null);
          break;
        case "ImplDecl": {
          const impl = it as ImplDecl;
          if (impl.typeParams.filter((tp) => tp.isConst !== true).length > 0) break;
          // D396 / FC-21：经唯一入口 resolveImplTargetType 展开别名
          const selfTy = resolveImplTargetType(impl, idx.typeAliases);
          const selfTraitKey = impl.forType !== null ? nomName(impl.target) : null;
          collectTypeInstancesInType(selfTy, emptyFree, 0);
          for (const m of impl.members) {
            if (m.kind === "FnDecl") scanFnDeclConcrete(m, selfTy, selfTraitKey);
            else if (m.kind === "ConstDecl") {
              collectTypeInstancesInType(m.type, emptyFree, 0);
              scanSubtree(m.value, emptyMap, selfTy, selfTraitKey, emptyMap, 0, emptyFree);
            }
          }
          break;
        }
        case "StructDecl":
          if (it.typeParams.filter((tp) => tp.isConst !== true).length === 0) {
            for (const m of it.members) {
              if (m.kind === "FieldDecl" && m.default !== null) {
                scanSubtree(m.default, emptyMap, null, null, emptyMap, 0, emptyFree);
              } else if (m.kind === "ConstDecl") {
                collectTypeInstancesInType(m.type, emptyFree, 0);
                scanSubtree(m.value, emptyMap, null, null, emptyMap, 0, emptyFree);
              }
            }
          }
          break;
        case "TypeAliasDecl":
          if (it.typeParams.filter((tp) => tp.isConst !== true).length === 0 && it.targets.length === 1) {
            collectTypeInstancesInType(it.targets[0]!, emptyFree, 0);
          }
          break;
        case "ConstDecl":
          collectTypeInstancesInType(it.type, emptyFree, 0);
          scanSubtree(it.value, emptyMap, null, null, emptyMap, 0, emptyFree);
          break;
        case "StaticDecl":
          collectTypeInstancesInType(it.type, emptyFree, 0);
          if (it.value !== null) scanSubtree(it.value, emptyMap, null, null, emptyMap, 0, emptyFree);
          break;
        case "TraitDecl":
          if (it.typeParams.filter((tp) => tp.isConst !== true).length === 0) {
            for (const m of it.members) {
              if (m.kind === "FnDecl" && m.body !== null) scanFnDeclConcrete(m, null, null);
            }
          }
          break;
        case "BlueprintTestBlock":
          scanSubtree(it.body, emptyMap, null, null, emptyMap, 0, emptyFree);
          break;
        default:
          break;
      }
    }
  }

  // ==================== 第二阶段：工作队列不动点展开 ====================

  while (typeQueue.length > 0 || fnQueue.length > 0) {
    while (typeQueue.length > 0) {
      const item = typeQueue.shift()!;
      const structDecl = idx.structs.get(item.declKey);
      if (structDecl !== undefined) {
        const substMap = item.concreteArgs.length > 0
          ? (buildParamMap(idx, structDecl.typeParams, item.concreteArgs) ?? emptyMap)
          : emptyMap;
        for (const m of structDecl.members) {
          if (m.kind !== "FieldDecl" || m.isPack === true) continue;
          const fieldTy = substMap.size > 0 ? applySubstMap(idx, m.type, substMap) : m.type;
          const label = `字段 ${m.name}: ${showSimpleType(idx, fieldTy)}`;
          extractTypeEdges(item.vertexId, fieldTy, null, false, label, m.span, item.depth, emptyFree);
          if (m.default !== null) {
            scanSubtree(m.default, substMap, null, null, emptyMap, item.depth, emptyFree);
          }
        }
        continue;
      }
      const enumDecl: EnumDecl | undefined = idx.onlyEnums.get(item.declKey);
      if (enumDecl !== undefined) {
        const substMap = item.concreteArgs.length > 0
          ? (buildParamMap(idx, enumDecl.typeParams, item.concreteArgs) ?? emptyMap)
          : emptyMap;
        for (const v of enumDecl.variants) {
          for (let i = 0; i < (v.tuplePayload?.length ?? 0); i++) {
            const rawTy = v.tuplePayload![i]!;
            const pTy = substMap.size > 0 ? applySubstMap(idx, rawTy, substMap) : rawTy;
            const label = `变体 ${v.name}(#${i}): ${showSimpleType(idx, pTy)}`;
            extractTypeEdges(item.vertexId, pTy, null, false, label, rawTy.span, item.depth, emptyFree);
          }
          for (const rf of v.recordPayload ?? []) {
            const f = rf as FieldDecl;
            const fTy = substMap.size > 0 ? applySubstMap(idx, f.type, substMap) : f.type;
            const label = `变体 ${v.name}.${f.name}: ${showSimpleType(idx, fTy)}`;
            extractTypeEdges(item.vertexId, fTy, null, false, label, f.span, item.depth, emptyFree);
          }
        }
      }
    }

    while (fnQueue.length > 0) {
      const fItem = fnQueue.shift()!;
      const { fn, substMap, selfTy, selfTraitKey, depth } = fItem;
      const env = new Map<string, TypeExpr>();
      for (const p of fn.params) {
        if (p.type !== null) {
          env.set(p.name, p.type);
          collectTypeInstancesInType(applySubstMap(idx, p.type, substMap, selfTy, selfTraitKey), emptyFree, depth);
        } else if (p.isSelf && selfTy !== null) {
          env.set("self", selfTy);
        }
        if (p.default !== null) scanSubtree(p.default, substMap, selfTy, selfTraitKey, env, depth, emptyFree);
      }
      if (fn.variadic !== null) {
        env.set(fn.variadic.name, fn.variadic.type);
        collectTypeInstancesInType(applySubstMap(idx, fn.variadic.type, substMap, selfTy, selfTraitKey), emptyFree, depth);
      }
      if (fn.ret !== null) {
        collectTypeInstancesInType(applySubstMap(idx, fn.ret.type, substMap, selfTy, selfTraitKey), emptyFree, depth);
      }
      if (fn.body !== null) {
        scanSubtree(fn.body, substMap, selfTy, selfTraitKey, env, depth, emptyFree);
      }
    }
  }

  // ==================== 第三阶段：Tarjan SCC（确定性顺序） ====================

  const sortedVertices = [...vertices.keys()].sort();
  for (const v of sortedVertices) {
    adj.get(v)!.sort(cmpEdge);
  }

  const indexMap = new Map<VertexId, number>();
  const lowlink = new Map<VertexId, number>();
  const onStack = new Set<VertexId>();
  const stack: VertexId[] = [];
  const sccs: VertexId[][] = [];
  let nextIndex = 0;

  const strongConnect = (v: VertexId): void => {
    indexMap.set(v, nextIndex);
    lowlink.set(v, nextIndex);
    nextIndex += 1;
    stack.push(v);
    onStack.add(v);

    for (const e of adj.get(v) ?? []) {
      const w = e.to;
      if (!indexMap.has(w)) {
        strongConnect(w);
        lowlink.set(v, Math.min(lowlink.get(v)!, lowlink.get(w)!));
      } else if (onStack.has(w)) {
        lowlink.set(v, Math.min(lowlink.get(v)!, indexMap.get(w)!));
      }
    }

    if (lowlink.get(v) === indexMap.get(v)) {
      const comp: VertexId[] = [];
      let w: VertexId;
      do {
        w = stack.pop()!;
        onStack.delete(w);
        comp.push(w);
      } while (w !== v);
      comp.sort();
      sccs.push(comp);
    }
  };

  for (const v of sortedVertices) {
    if (!indexMap.has(v)) strongConnect(v);
  }

  // ==================== 第四阶段：最短代表环链 BFS 与分级报告 ====================

  /** 在 SCC 子图内找最短有向闭路（满足：含至少一条 E_gc 边；当 requireHandleOwn 为真时同时含至少一条 viaHandleOwn 边） */
  const findShortestCycle = (
    compSet: ReadonlySet<VertexId>,
    edgesInScc: readonly GsEdge[],
    requireHandleOwn: boolean,
  ): GsEdge[] | null => {
    const localAdj = new Map<VertexId, GsEdge[]>();
    for (const v of compSet) localAdj.set(v, []);
    for (const e of edgesInScc) localAdj.get(e.from)!.push(e);

    let best: GsEdge[] | null = null;
    const seeds = requireHandleOwn
      ? edgesInScc.filter((e) => e.viaHandleOwn)
      : edgesInScc.filter((e) => e.kind === "gc");

    for (const firstEdge of seeds) {
      if (best !== null && best.length === 1) break;
      // 检查自环单边是否已满足条件
      if (
        firstEdge.from === firstEdge.to &&
        firstEdge.kind === "gc" &&
        (!requireHandleOwn || firstEdge.viaHandleOwn)
      ) {
        const cand = [firstEdge];
        if (best === null || cand.length < best.length) best = cand;
        continue;
      }
      // 状态 BFS：(当前顶点, 是否已走过 gc 边, 是否已走过 handle(own) 边)
      interface NodeState {
        readonly v: VertexId;
        readonly hasGc: boolean;
        readonly hasHo: boolean;
        readonly path: GsEdge[];
      }
      const startState: NodeState = {
        v: firstEdge.to,
        hasGc: firstEdge.kind === "gc",
        hasHo: firstEdge.viaHandleOwn,
        path: [firstEdge],
      };
      const visitedState = new Set<string>([`${startState.v}|${startState.hasGc ? 1 : 0}|${startState.hasHo ? 1 : 0}`]);
      const q: NodeState[] = [startState];
      let head = 0;

      while (head < q.length) {
        const cur = q[head++]!;
        if (best !== null && cur.path.length >= best.length) break;
        if (cur.v === firstEdge.from && cur.hasGc && (!requireHandleOwn || cur.hasHo)) {
          best = cur.path;
          break;
        }
        for (const ne of localAdj.get(cur.v) ?? []) {
          const nextGc = cur.hasGc || ne.kind === "gc";
          const nextHo = cur.hasHo || ne.viaHandleOwn;
          const nextPath = [...cur.path, ne];
          if (ne.to === firstEdge.from && nextGc && (!requireHandleOwn || nextHo)) {
            if (best === null || nextPath.length < best.length) best = nextPath;
            continue;
          }
          if (best !== null && nextPath.length >= best.length) continue;
          const sk = `${ne.to}|${nextGc ? 1 : 0}|${nextHo ? 1 : 0}`;
          if (visitedState.has(sk)) continue;
          visitedState.add(sk);
          q.push({ v: ne.to, hasGc: nextGc, hasHo: nextHo, path: nextPath });
        }
      }
    }
    return best;
  };

  /** 入口无关归一化：把闭路旋转至 `(resolve(file), line, col, label)` 字典序最小的 `gc` 边起首 */
  const normalizeCycle = (cycle: readonly GsEdge[]): GsEdge[] => {
    let bestIdx = 0;
    let foundGc = false;
    for (let i = 0; i < cycle.length; i++) {
      const e = cycle[i]!;
      if (e.kind !== "gc") continue;
      if (!foundGc || cmpEdge(e, cycle[bestIdx]!) < 0) {
        bestIdx = i;
        foundGc = true;
      }
    }
    return [...cycle.slice(bestIdx), ...cycle.slice(0, bestIdx)];
  };

  const formatChain = (cycle: readonly GsEdge[]): string => {
    const parts: string[] = [];
    for (let i = 0; i < cycle.length; i++) {
      const e = cycle[i]!;
      const fromDisp = vertices.get(e.from) ?? e.from;
      const tag = e.viaHandleOwn
        ? (e.kind === "gc" ? "gc+handle(own)" : "own: handle(own)")
        : e.kind;
      parts.push(`${fromDisp} --(${tag}: ${e.label})--> `);
    }
    const endDisp = vertices.get(cycle[0]!.from) ?? cycle[0]!.from;
    return `${parts.join("")}${endDisp}`;
  };

  const diagnostics: SemaDiagnostic[] = [];
  const emittedCycles = new Set<string>();
  const truncNote = truncated
    ? `（注：单态化图展开触及上限 depth=${POST_INST_MAX_DEPTH} / vertices=${MAX_VERTICES} 已截断）`
    : "";

  for (const comp of sccs) {
    const compSet = new Set(comp);
    const edgesInScc: GsEdge[] = [];
    for (const v of comp) {
      for (const e of adj.get(v) ?? []) {
        if (compSet.has(e.to)) edgesInScc.push(e);
      }
    }
    // 无边或不含 E_gc 边（如纯 heap / 纯 handle(own) 自递归）不报
    if (edgesInScc.length === 0 || !edgesInScc.some((e) => e.kind === "gc")) continue;

    const isCrossDomain = edgesInScc.some((e) => e.viaHandleOwn);
    const isLevel2SelfCycle =
      !isCrossDomain &&
      comp.length === 1 &&
      comp[0]!.startsWith("T:");

    // 档位过滤（next/03 §13.3、P-04 附录 C Q4-A / Q8）
    if (!isCrossDomain) {
      if (input.policy.effectivePolicy !== "rc_only") continue;
      if (isLevel2SelfCycle && !input.policy.warnGcSelfCycles) continue;
    }

    const rawCycle = findShortestCycle(compSet, edgesInScc, isCrossDomain);
    if (rawCycle === null || rawCycle.length === 0) continue;
    const cycle = normalizeCycle(rawCycle);
    const anchor = cycle[0]!;
    const chainText = formatChain(cycle);
    const dedupKey = `${resolve(anchor.span.file)}:${anchor.span.startLine}:${anchor.span.startCol}:${chainText}`;
    if (emittedCycles.has(dedupKey)) continue;
    emittedCycles.add(dedupKey);

    let message: string;
    if (isCrossDomain) {
      message =
        `检测到 \`gc ↔ handle(own)\` 跨界潜在强引用环（级别 1；全部 gc_policy 档位均警告）：${chainText}` +
        `（域存续期句柄表作为复合根使后备追踪无法打断此环；建议改用 \`gc(weak)\` 或弱柄 \`handle\` 拆边）${truncNote}`;
    } else if (isLevel2SelfCycle) {
      message =
        `\`rc_only\` 模式下检测到同构自递归强托管边（级别 2）：${chainText}` +
        `（若运行期将祖先写入子孙将形成强引用环；可通过 \`[build] warn_gc_self_cycles = false\` 或 \`--allow-gc-self-cycles\` 静默）${truncNote}`;
    } else {
      message =
        `\`rc_only\` 模式下检测到潜在强引用环（级别 1）：${chainText}` +
        `（建议将回边改为 \`gc(weak)\` 或显式置 \`null\` 拆边）${truncNote}`;
    }

    diagnostics.push({
      code: W0308,
      message,
      fixRecipe: FIX[W0308],
      span: anchor.span,
    });
  }

  return { diagnostics, truncated };
}
