// ============================================================================
// backend/lower/mono —— 单态化收集器（迭代工作表）与 jenny_build_cfg.h 裁剪宏判定（C99-0）
//
// 依据：R03 §2.2/§3.2-§3.3、R04 §1.1、P-12 v2.2 §4（7 项宏与 R-2=A）、P-40 v1.1、
//       docs/plan/archive/2026-12-07_m0_2_3_c99_backend_plan.md §3(C99-Q1)/§4.4。
//
// 铁律：
//   - 纯显式迭代工作表（BFS），无深递归爆栈；无界递归单态化超限立即抛 MONO_RECURSION_LIMIT；
//   - 严禁含未绑定类型形参或未求值常量实参进入具体实例键（FC-11）；
//   - __jn_error_registry 按无符号 u64 升序排列并执行零碰撞失败关闭校验（FC-13）；
//   - JENNY_RT_SINGLE_THREADED 严格执行 R-2=A 失败关闭（FC-14）；
//   - 零 verify/ 依赖、零 backend/js/ 依赖、零模块级可变状态（过 E37 / E43）。
// ============================================================================

import {
  lastTypeArgs,
  traitDeclKeyOfImpl,
  type Block,
  type BlueprintAssert,
  type BlueprintTestBlock,
  type CallInst,
  type EnumDecl,
  type ErrorDecl,
  type Expr,
  type FieldDecl,
  type FnDecl,
  type ImplDecl,
  type ModuleFile,
  type Stmt,
  type StructDecl,
  type TraitDecl,
  type TypeAliasDecl,
  type TypeExpr,
  type TypeName,
  type TypeParam,
} from "../../core/ast.ts";
import { hostOfImpl, isDropHook } from "../../core/drop_hook.ts";
import { buildBoundAliasContextFromFiles, collectUserTraitSupertraits } from "../../sema/bound_alias.ts";
import { BUILTIN_ERRORS_ALL } from "../../sema/builtins.ts";
import { BASE_BUILTIN_INDEX } from "../../sema/builtin_index.ts";
import {
  evalSpinGenericCond,
  isBuiltinDeferredHost,
  isRetainedGenericSpinIf,
  mayContainStrongGcType,
  needsDropType,
  type PredIndex,
} from "../../sema/predicates.ts";
import {
  canonicalTypeParts,
  computeTypeId64,
  evalArrayLen,
  evalConstTypeQuery,
  evalTypeId,
  hashModKey,
  type TypeQueryContext,
} from "../../sema/type_id.ts";
import { declKeyOfDecl, modKeyIn, nomName, unameOfKey } from "../../sema/type_names.ts";
import {
  AssocProjUnresolvedError,
  computeImplId,
  expandAliasWithMap,
  extractStaticTypePathWithKey,
  implTargetHeadKey,
  isAbstractAssocProj,
  isConcreteAssocProj,
  lookupFnBlueprintDecl,
  matchImplTargetPattern,
  pickMatchingImplDecl,
  mergeTraitDeclContracts,
  resolveEffectiveFnContracts,
  resolveImplTargetType,
  resolveStaticTypePathHead,
  substSelfType,
  substTypeParamsStatic,
  type MatchImplTargetOptions,
} from "../../sema/type_subst.ts";
import {
  entryForImplDecl,
  selectMethod,
  selectOperator,
  settleImplProvidersFromFiles,
  type ImplProviderTable,
} from "../../sema/impl_providers.ts";
import { createMangleTable, type MangleTable } from "./abi.ts";
import { LowerUnsupportedError } from "./gc_typeinfo.ts";
import { buildIterSubstMaps, MAX_ITER_INLINE_DEPTH, resolveUserIterFnDecl } from "./iter_inline.ts";
import { LayoutRegistry, type CLayoutDesc } from "./layout.ts";

export interface MonoLimits {
  readonly maxDepth?: number;
  readonly maxInstancesPerDecl?: number;
  readonly maxTotalInstances?: number;
}

export interface MonoExplicitSeed {
  readonly fnName: string;
  readonly typeArgs: readonly TypeExpr[];
}

export interface MonoInput {
  readonly files: readonly ModuleFile[];
  readonly query: TypeQueryContext;
  readonly predIndex: PredIndex;
  readonly typeAliases?: ReadonlyMap<string, TypeAliasDecl>;
  readonly includePubExports?: boolean;
  readonly explicitSeeds?: readonly MonoExplicitSeed[];
  readonly blueprintContracts?: ReadonlyMap<string, FnDecl>;
  /** D464（设计卡 FC-16）：可选预合并的配对 `.jni` 蓝图 Trait 声明表（保留其 requires/ensures 契约） */
  readonly traits?: ReadonlyMap<string, TraitDecl>;
  /** R2p：可选预结算的统一只读提供者解析表（缺省从 files 结算） */
  readonly providerTable?: ImplProviderTable;
  readonly limits?: MonoLimits;
}

export interface MonoStructInst {
  readonly key: string;
  readonly mangledName: string;
  readonly declName: string;
  readonly declKey?: string;
  readonly decl: StructDecl;
  readonly typeArgs: readonly TypeExpr[];
  readonly layout: CLayoutDesc;
}

export interface MonoEnumInst {
  readonly key: string;
  readonly mangledName: string;
  readonly declName: string;
  readonly declKey?: string;
  readonly decl: EnumDecl;
  readonly typeArgs: readonly TypeExpr[];
  readonly layout: CLayoutDesc;
}

export interface MonoFnInst {
  readonly key: string;
  readonly mangledName: string;
  readonly kind: "fn" | "method" | "trait_method" | "trait_default";
  readonly decl: FnDecl;
  /** 归属模块规范键（来自 fnModKeys，供 emit_modules 按模块分组与 .h 防火墙发射） */
  readonly modKey: string;
  readonly implModKey?: string;
  readonly ownerTypeKey: string | null;
  readonly traitKey: string | null;
  readonly traitDeclKey?: string | null;
  readonly selfType: TypeExpr | null;
  readonly typeArgs: readonly TypeExpr[];
  readonly depth: number;
  readonly implDecl?: ImplDecl | null;
  readonly typeEnv?: ReadonlyMap<string, TypeExpr>;
  readonly typeParams?: readonly TypeParam[];
  readonly providerFn?: string;
}

export type AutoDerivedTrait = "Eq" | "Ord" | "Hash" | "Default" | "Clone";

export interface MonoDerivedTraitInst {
  readonly key: string;
  readonly mangledName: string;
  readonly traitName: AutoDerivedTrait;
  readonly concreteTypeKey: string;
  readonly concreteType: TypeExpr;
  /** P-40：Hash 合成统一产出 u32 */
  readonly hashContractBits?: 32;
}

export interface MonoVTableMethodSlot {
  readonly name: string;
  readonly monoFnKey: string;
  readonly needsConsumeThunk: boolean;
}

export interface MonoVTableInst {
  readonly key: string;
  readonly mangledName: string;
  readonly concreteTypeKey: string;
  readonly traitKey: string;
  readonly typeId: bigint;
  readonly size: number;
  readonly align: number;
  readonly needsDropFn: boolean;
  readonly needsTraceFn: boolean;
  readonly needsDetachFn: boolean;
  readonly methods: readonly MonoVTableMethodSlot[];
  readonly concreteType?: TypeExpr;
  readonly implDecl?: ImplDecl | null;
}

export interface ErrorRegistryEntry {
  readonly code: bigint;
  readonly normTypeKey: string;
  readonly qualifiedName: string;
  readonly variantName: string;
  readonly declaredMessage: string | null;
  readonly isBuiltin: boolean;
}

export interface MonoUsageFlags {
  readonly usesFrameStack: boolean;
  readonly usesArena: boolean;
  readonly usesHandle: boolean;
  readonly usesGc: boolean;
  readonly hasExportC: boolean;
  readonly hasImportC: boolean;
  readonly hasThreadEnter: boolean;
  readonly hasAsyncOrConcurrency: boolean;
  readonly hasTlsOrShared: boolean;
}

export interface MonoProgram {
  readonly ptrBytes: 4 | 8;
  readonly fns: readonly MonoFnInst[];
  readonly structs: readonly MonoStructInst[];
  readonly enums: readonly MonoEnumInst[];
  readonly derivedTraits: readonly MonoDerivedTraitInst[];
  /** D405：按 `${concreteSelfKey}|${op}|${arity}` 索引的单态化用户 @operator 方法（14 串 / 15 形态唯一真值表） */
  readonly operatorFns: ReadonlyMap<string, MonoFnInst>;
  /** 设计卡 FC-R3-3（核对补充 #8 ②）：被合法固有方法覆盖的空块内建 Trait 实现（`${traitName}|${concreteTypeKey}|${methodName}`） */
  readonly coveredTraitMethods?: ReadonlyMap<string, MonoFnInst>;
  readonly vtables: readonly MonoVTableInst[];
  /** 设计卡 FC-8：程序可达签名与函数体中出现的所有 dyn Trait 键（含 supertraits，即使无本地具体擦除） */
  readonly dynTraitKeys: readonly string[];
  readonly errorRegistry: readonly ErrorRegistryEntry[];
  readonly layouts: readonly CLayoutDesc[];
  /** D464 跨模块 Trait 契约私有助手等跨 TU 被调用的自由函数实例键集合（供 emit_modules / context.ts 精确放行外部链接，不泄露模块内纯私有助手） */
  readonly crossModCalledFnKeys: ReadonlySet<string>;
  /** P-23b v1.2 §3.5：跨模块 `pub iter fn` 展开体直接/传递引用的定义模块私有函数实例键集合（发射至 `<mod>.iter.internal.h`，严禁进入公开 `<mod>.h`） */
  readonly iterPromotedPrivateFnKeys: ReadonlySet<string>;
  /** P-23b v1.2 §3.5：跨模块 `iter fn` 调用者模块键 → 被展开定义模块键集合（供 emit_modules 定向 `#include "<mod>.iter.internal.h"`） */
  readonly iterCrossModDeps: ReadonlyMap<string, ReadonlySet<string>>;
  readonly usage: MonoUsageFlags;
}

export interface BuildCfgOptions {
  readonly buildTarget?: "bin" | "test" | "staticlib" | "cdylib";
  readonly gcPolicy?: "cyclic" | "rc_only" | "forbid";
  readonly release?: boolean;
  readonly forceSingleThreaded?: boolean;
  readonly auditGc?: boolean;
  readonly goldenStream?: boolean;
  readonly auditAlloc?: boolean;
}

export interface BuildCfgMacros {
  readonly JENNY_RT_SINGLE_THREADED: 0 | 1;
  readonly JENNY_RT_ENABLE_FIBER: 0 | 1;
  readonly JENNY_RT_ENABLE_FRAME_STACK: 0 | 1;
  readonly JENNY_RT_ENABLE_ARENA: 0 | 1;
  readonly JENNY_RT_ENABLE_HANDLE: 0 | 1;
  readonly JENNY_RT_GC_MODE: 0 | 1 | 2 | 3;
  readonly JENNY_RT_AUDIT_GC: 0 | 1;
  readonly JENNY_RT_GOLDEN_STREAM: 0 | 1;
  readonly JENNY_RT_AUDIT_ALLOC: 0 | 1;
  /** 诊断信息：促使 SINGLE_THREADED 降为 0 的具体原因列表 */
  readonly multiThreadReasons: readonly string[];
}

interface WorkItem {
  readonly kind: "fn" | "method" | "trait_default" | "test" | "assert" | "struct_aux";
  readonly decl: FnDecl | BlueprintTestBlock | BlueprintAssert | StructDecl;
  readonly ownerTypeKey: string | null;
  readonly traitKey: string | null;
  readonly selfType: TypeExpr | null;
  readonly implDecl?: ImplDecl | null;
  readonly typeEnv: ReadonlyMap<string, TypeExpr>;
  readonly typeParams: readonly TypeParam[];
  readonly typeArgs: readonly TypeExpr[];
  readonly depth: number;
  readonly chain: readonly string[];
  /** P-23b v1.2：若当前正在扫描跨模块展开的 `iter fn` 体，记录其调用方模块键以按需提升定义模块的私有助手 */
  readonly iterExpansionCallerModKey?: string;
  readonly iterDepth?: number;
}

function substWithEnv(
  t: TypeExpr,
  env: ReadonlyMap<string, TypeExpr>,
  selfTy: TypeExpr | null,
  query: TypeQueryContext,
  realTypeParams?: readonly TypeParam[],
  selfTraitKey?: string | null,
  strictAssoc = true,
): TypeExpr {
  const withSelf = selfTy !== null ? substSelfType(t, selfTy, selfTraitKey ?? undefined) : t;
  let sub = withSelf;
  if (env.size > 0) {
    const paramByName = new Map<string, TypeParam>();
    for (const tp of realTypeParams ?? []) {
      paramByName.set(tp.name, tp);
    }
    const tps: TypeParam[] = [];
    const args: TypeExpr[] = [];
    for (const [name, val] of env) {
      const realTp = paramByName.get(name);
      tps.push(
        realTp ?? {
          kind: "TypeParam",
          name,
          bounds: [],
          isConst: val.kind === "TypeConstArg",
          constType: null,
          span: withSelf.span,
        },
      );
      args.push(val);
    }
    sub = substTypeParamsStatic(withSelf, tps, args, query.projTraitLookup, { substConstArgs: true });
  }
  if (query.resolveType !== undefined) {
    try {
      sub = query.resolveType(sub);
    } catch (err) {
      if (err instanceof AssocProjUnresolvedError) {
        if (!strictAssoc) return sub;
        throw new LowerUnsupportedError("ASSOC_PROJ_UNRESOLVED", err.message, t.span);
      }
      throw err;
    }
  }
  return sub;
}

function serializeConcreteKey(t: TypeExpr, query: TypeQueryContext, aliases?: ReadonlyMap<string, TypeAliasDecl>): string {
  let r = aliases !== undefined && aliases.size > 0 ? expandAliasWithMap(t, aliases) : t;
  if (query.resolveType !== undefined) {
    try {
      r = query.resolveType(r);
    } catch (err) {
      if (err instanceof AssocProjUnresolvedError) {
        throw new LowerUnsupportedError("ASSOC_PROJ_UNRESOLVED", err.message, t.span);
      }
      throw err;
    }
  }
  if (r.kind === "TypeConstArg") {
    const n = evalConstTypeQuery(r.expr, query);
    if (n === null) {
      throw new LowerUnsupportedError("MONO_UNRESOLVED_CONST_ARG", "单态化常量泛型实参无法在编译期求值", r.span);
    }
    return `#${n}`;
  }
  try {
    const { pkgModKey, canonicalKey } = canonicalTypeParts(r, query);
    return pkgModKey === "builtin" ? canonicalKey : `${pkgModKey}:${canonicalKey}`;
  } catch (err) {
    if (err instanceof LowerUnsupportedError) throw err;
    throw new LowerUnsupportedError("MONO_UNRESOLVED_CONST_ARG", String(err), r.span);
  }
}

function assertConcreteType(
  t: TypeExpr,
  unboundParams: ReadonlySet<string>,
  query: TypeQueryContext,
  aliases?: ReadonlyMap<string, TypeAliasDecl>,
): void {
  let r = aliases !== undefined && aliases.size > 0 ? expandAliasWithMap(t, aliases) : t;
  if (query.resolveType !== undefined) {
    try {
      r = query.resolveType(r);
    } catch (err) {
      if (err instanceof AssocProjUnresolvedError) {
        throw new LowerUnsupportedError("ASSOC_PROJ_UNRESOLVED", err.message, t.span);
      }
      throw err;
    }
  }
  switch (r.kind) {
    case "TypeName": {
      if (isConcreteAssocProj(r) || isAbstractAssocProj(r)) {
        throw new LowerUnsupportedError("ASSOC_PROJ_UNRESOLVED", `单态化实参残留未归约关联类型投影 \`${r.path.join(".")}\``, r.span);
      }
      const n = nomName(r);
      if (r.path.length === 1 && unboundParams.has(n)) {
        throw new LowerUnsupportedError("MONO_UNRESOLVED_TYPE_PARAM", `单态化实参残留未绑定泛型形参 \`${n}\``, r.span);
      }
      for (const seg of r.segArgs) {
        for (const a of seg) assertConcreteType(a, unboundParams, query, aliases);
      }
      return;
    }
    case "TypeConstArg": {
      if (evalConstTypeQuery(r.expr, query) === null) {
        throw new LowerUnsupportedError("MONO_UNRESOLVED_CONST_ARG", "单态化常量泛型实参无法求值", r.span);
      }
      return;
    }
    case "TypeNullable":
    case "TypeRef":
      assertConcreteType(r.inner, unboundParams, query, aliases);
      return;
    case "TypeArray":
      if (evalArrayLen(r, query) === null) {
        throw new LowerUnsupportedError("MONO_UNRESOLVED_CONST_ARG", `定长数组长度无法在编译期求值：\`${r.len}\``, r.span);
      }
      assertConcreteType(r.elem, unboundParams, query, aliases);
      return;
    case "TypeSlice":
      assertConcreteType(r.elem, unboundParams, query, aliases);
      return;
    case "TypeTuple":
      for (const x of r.items) assertConcreteType(x, unboundParams, query, aliases);
      return;
    case "TypeResult":
      assertConcreteType(r.ok, unboundParams, query, aliases);
      return;
    case "TypeFn":
      for (const p of r.params) assertConcreteType(p, unboundParams, query, aliases);
      assertConcreteType(r.ret.type, unboundParams, query, aliases);
      return;
    case "TypeDyn":
      return;
  }
}

/**
 * 从具名函数声明签名与具体化的 `TypeFn` 期望类型结构合一反推泛型实参（供 mono.ts 与 c99/emit_expr.ts 共用唯一真值）。
 * 若存在未绑定形参则返回 null（调用方按失败关闭处置）。
 */
export function inferFnValueTypeArgs(
  fnDecl: FnDecl,
  fnTy: Extract<TypeExpr, { kind: "TypeFn" }>,
): TypeExpr[] | null {
  if (fnDecl.typeParams.length === 0) return [];
  if (fnDecl.params.length !== fnTy.params.length) return null;
  const tpSet = new Set(fnDecl.typeParams.map((tp) => tp.name));
  const bound = new Map<string, TypeExpr>();
  const unify = (pat: TypeExpr | null, act: TypeExpr | null): void => {
    if (pat === null || act === null) return;
    if (pat.kind === "TypeName" && pat.path.length === 1 && lastTypeArgs(pat).length === 0 && tpSet.has(pat.path[0]!)) {
      // 禁止把未实例化的自身泛型形参（如直接调用的未特化 callee.ty）自绑定回自身
      if (
        act.kind === "TypeName" &&
        act.path.length === 1 &&
        lastTypeArgs(act).length === 0 &&
        act.declKey === undefined &&
        tpSet.has(act.path[0]!)
      ) {
        return;
      }
      if (!bound.has(pat.path[0]!)) bound.set(pat.path[0]!, act);
      return;
    }
    if (pat.kind !== act.kind) return;
    switch (pat.kind) {
      case "TypeName": {
        const pa = lastTypeArgs(pat);
        const aa = lastTypeArgs(act as Extract<TypeExpr, { kind: "TypeName" }>);
        const n = Math.min(pa.length, aa.length);
        for (let i = 0; i < n; i += 1) unify(pa[i]!, aa[i]!);
        return;
      }
      case "TypeRef":
      case "TypeNullable":
        unify(pat.inner, (act as typeof pat).inner);
        return;
      case "TypeArray":
      case "TypeSlice":
        unify(pat.elem, (act as typeof pat).elem);
        return;
      case "TypeTuple": {
        const ai = (act as Extract<TypeExpr, { kind: "TypeTuple" }>).items;
        const n = Math.min(pat.items.length, ai.length);
        for (let i = 0; i < n; i += 1) unify(pat.items[i]!, ai[i]!);
        return;
      }
      case "TypeFn": {
        const af = act as Extract<TypeExpr, { kind: "TypeFn" }>;
        const n = Math.min(pat.params.length, af.params.length);
        for (let i = 0; i < n; i += 1) unify(pat.params[i]!, af.params[i]!);
        unify(pat.ret.type, af.ret.type);
        return;
      }
      case "TypeResult":
        unify(pat.ok, (act as Extract<TypeExpr, { kind: "TypeResult" }>).ok);
        return;
      default:
        return;
    }
  };
  for (let i = 0; i < fnDecl.params.length; i += 1) {
    unify(fnDecl.params[i]!.type, fnTy.params[i]!);
  }
  unify(fnDecl.ret?.type ?? null, fnTy.ret.type);
  const out: TypeExpr[] = [];
  for (const tp of fnDecl.typeParams) {
    const v = bound.get(tp.name);
    if (v === undefined) return null;
    out.push(v);
  }
  return out;
}

interface MonoUsageState {
  usesFrameStack: boolean;
  usesArena: boolean;
  usesHandle: boolean;
  usesGc: boolean;
  hasExportC: boolean;
  hasImportC: boolean;
  hasThreadEnter: boolean;
  hasAsyncOrConcurrency: boolean;
  hasTlsOrShared: boolean;
}

interface OpCand {
  readonly impl: ImplDecl;
  readonly modKey: string;
  readonly fn: FnDecl;
  readonly traitKey: string | null;
  readonly traitDeclKey: string | null;
  readonly viaDefault: boolean;
  readonly providerFn?: string;
}

interface MonoTraitImplEntry {
  readonly impl: ImplDecl;
  readonly modKey: string;
  readonly traitKey: string;
  readonly traitDeclKey: string;
  readonly targetKey: string;
}

/** 文件内私有单态化收集器共享上下文（全部可变标志与计数器经 ctx 原位读写，零局部副本） */
interface MonoCtx {
  readonly input: MonoInput;
  readonly maxDepth: number;
  readonly maxPerDecl: number;
  readonly maxTotal: number;
  readonly headKey: string;
  readonly implMatchOpts: MatchImplTargetOptions;
  readonly providerTable: ImplProviderTable;
  readonly fnKeyByDecl: Map<FnDecl, string>;

  readonly fnDecls: Map<string, FnDecl>;
  readonly fnModKeys: Map<FnDecl, string>;
  readonly traits: Map<string, TraitDecl>;
  readonly traitsByDeclKey: Map<string, TraitDecl>;
  traitSuperMap: ReadonlyMap<string, readonly string[]>;
  readonly impls: { readonly modKey: string; readonly decl: ImplDecl }[];
  readonly implModKeys: Map<ImplDecl, string>;
  readonly implById: Map<string, ImplDecl>;
  readonly inherentMethods: Map<string, { readonly impl: ImplDecl; readonly modKey: string; readonly fn: FnDecl }[]>;
  readonly traitImpls: Map<string, MonoTraitImplEntry[]>;
  readonly traitImplsByDeclKey: Map<string, MonoTraitImplEntry[]>;
  readonly errorDecls: Map<string, { readonly modKey: string; readonly decl: ErrorDecl }>;
  readonly operatorIndex: Map<string, OpCand[]>;

  readonly layoutRegistry: LayoutRegistry;
  readonly mangler: MangleTable;
  readonly fnMap: Map<string, MonoFnInst>;
  readonly operatorFns: Map<string, MonoFnInst>;
  readonly coveredTraitMethods: Map<string, MonoFnInst>;
  readonly structMap: Map<string, MonoStructInst>;
  readonly enumMap: Map<string, MonoEnumInst>;
  readonly derivedMap: Map<string, MonoDerivedTraitInst>;
  readonly vtableMap: Map<string, MonoVTableInst>;
  readonly reachableDynTraits: Set<string>;
  readonly reachableErrors: Set<string>;
  readonly declCounts: Map<string, number>;
  totalInstCount: number;
  readonly queue: WorkItem[];
  readonly queuedKeys: Set<string>;
  readonly crossModCalledFnKeys: Set<string>;
  readonly iterPromotedPrivateFnKeys: Set<string>;
  readonly iterCrossModDeps: Map<string, Set<string>>;

  readonly usage: MonoUsageState;
}

function monoHeadKey(ctx: MonoCtx, t: TypeExpr): string {
  return implTargetHeadKey(t, ctx.implMatchOpts.targetPtrBytes ?? 8);
}

/** 阶段 1：建立模块声明索引、用户 @operator 索引并构造显式 MonoCtx */
function buildMonoDeclIndex(input: MonoInput): MonoCtx {
  const headKey = input.files[0] !== undefined ? modKeyIn(input.files[0], "<main>") : "<main>";
  const providerTable = input.providerTable ?? settleImplProvidersFromFiles(input.files, {
    targetPtrBytes: input.query.targetPtrBytes ?? 8,
  });
  const fnKeyByDecl = new Map<FnDecl, string>();
  for (const [fk, fn] of providerTable.runtime.fnByKey) {
    if (!fnKeyByDecl.has(fn)) fnKeyByDecl.set(fn, fk);
  }
  const ctx: MonoCtx = {
    input,
    maxDepth: input.limits?.maxDepth ?? 64,
    maxPerDecl: input.limits?.maxInstancesPerDecl ?? 256,
    maxTotal: input.limits?.maxTotalInstances ?? 8192,
    headKey,
    providerTable,
    fnKeyByDecl,
    implMatchOpts: {
      typeAliases: input.typeAliases,
      evalConstInt: input.query.evalConstInt,
      targetPtrBytes: input.query.targetPtrBytes ?? 8,
      resolveType: input.query.resolveType,
      keyOf: (tx) => serializeConcreteKey(tx, input.query, input.typeAliases),
    },
    fnDecls: new Map<string, FnDecl>(),
    fnModKeys: new Map<FnDecl, string>(),
    traits: new Map<string, TraitDecl>(),
    traitsByDeclKey: new Map<string, TraitDecl>(),
    traitSuperMap: new Map<string, readonly string[]>(),
    impls: [],
    implModKeys: new Map<ImplDecl, string>(),
    implById: new Map<string, ImplDecl>(),
    inherentMethods: new Map(),
    traitImpls: new Map(),
    traitImplsByDeclKey: new Map(),
    errorDecls: new Map(),
    operatorIndex: new Map<string, OpCand[]>(),
    layoutRegistry: new LayoutRegistry({
      query: input.query,
      typeAliases: input.typeAliases,
    }),
    mangler: createMangleTable(),
    fnMap: new Map<string, MonoFnInst>(),
    operatorFns: new Map<string, MonoFnInst>(),
    coveredTraitMethods: new Map<string, MonoFnInst>(),
    structMap: new Map<string, MonoStructInst>(),
    enumMap: new Map<string, MonoEnumInst>(),
    derivedMap: new Map<string, MonoDerivedTraitInst>(),
    vtableMap: new Map<string, MonoVTableInst>(),
    reachableDynTraits: new Set<string>(),
    reachableErrors: new Set<string>(),
    declCounts: new Map<string, number>(),
    totalInstCount: 0,
    queue: [],
    queuedKeys: new Set<string>(),
    crossModCalledFnKeys: new Set<string>(),
    iterPromotedPrivateFnKeys: new Set<string>(),
    iterCrossModDeps: new Map<string, Set<string>>(),
    usage: {
      usesFrameStack: false,
      usesArena: false,
      usesHandle: false,
      usesGc: false,
      hasExportC: false,
      hasImportC: false,
      hasThreadEnter: false,
      hasAsyncOrConcurrency: false,
      hasTlsOrShared: false,
    },
  };

  // P-06 v2.2：预装内建 Trait 声明（FmtWrite / Display / Debug 等）供 recordVTable 收集方法槽
  for (const tName of ["Eq", "Ord", "Hash", "Default", "Clone", "FmtWrite", "Display", "Debug"] as const) {
    const bd = BASE_BUILTIN_INDEX.decls.traits[tName];
    if (bd !== undefined) {
      ctx.traits.set(tName, bd as unknown as TraitDecl);
      ctx.traitsByDeclKey.set(tName, bd as unknown as TraitDecl);
    }
  }
  // D464（设计卡 FC-16）：先从 input.traits 预置配对 .jni 蓝图 Trait（保留契约），再合并 input.files
  if (input.traits !== undefined) {
    for (const [k, td] of input.traits) {
      ctx.traits.set(k, td);
      ctx.traitsByDeclKey.set(k, td);
    }
  }
  // 第一步：建立模块声明索引并扫描顶层并发/外部线程触发标志
  for (const file of input.files) {
    const mk = modKeyIn(file, headKey);
    for (const it of file.items) {
      if (it.kind === "ImportCDecl") {
        ctx.usage.hasImportC = true;
        continue;
      }
      if (it.kind === "StaticDecl") {
        if (it.attrs.some((a) => a.name === "tls")) ctx.usage.hasTlsOrShared = true;
        scanTypeForUsage(ctx, it.type);
        continue;
      }
      if (it.kind === "FnDecl") {
        const un = unameOfKey(declKeyOfDecl(mk, it.name));
        if (!ctx.fnDecls.has(un) || it.body !== null) ctx.fnDecls.set(un, it);
        ctx.fnModKeys.set(it, mk);
        if (it.attrs.some((a) => a.name === "export_c")) ctx.usage.hasExportC = true;
        if (it.isAsync) ctx.usage.hasAsyncOrConcurrency = true;
        continue;
      }
      if (it.kind === "TraitDecl") {
        const dkey = declKeyOfDecl(mk, it.name);
        const un = unameOfKey(dkey);
        const merged = mergeTraitDeclContracts(ctx.traitsByDeclKey.get(dkey) ?? ctx.traits.get(un), it);
        ctx.traits.set(un, merged);
        ctx.traitsByDeclKey.set(dkey, merged);
        ctx.traits.set(it.name, mergeTraitDeclContracts(ctx.traits.get(it.name), merged));
        continue;
      }
      if (it.kind === "ErrorDecl") {
        const un = unameOfKey(declKeyOfDecl(mk, it.name));
        ctx.errorDecls.set(un, { modKey: mk, decl: it });
        ctx.errorDecls.set(it.name, { modKey: mk, decl: it });
        continue;
      }
      if (it.kind === "ImplDecl") {
        const implModKey = mk;
        ctx.impls.push({ modKey: implModKey, decl: it });
        ctx.implModKeys.set(it, implModKey);
        const host = hostOfImpl(it);
        const resolvedTarget = input.typeAliases !== undefined ? resolveImplTargetType(it, input.typeAliases) : (it.forType ?? it.target);
        const tpNames = new Set(it.typeParams.map((tp) => tp.name));
        const isBlanket =
          resolvedTarget.kind === "TypeName" &&
          resolvedTarget.path.length === 1 &&
          (resolvedTarget.segArgs[0]?.length ?? 0) === 0 &&
          tpNames.has(resolvedTarget.path[0]!);
        const ownerKey = isBlanket ? "*" : monoHeadKey(ctx, resolvedTarget);
        if (host === "inherent") {
          for (const m of it.members) {
            if (m.kind === "FnDecl") {
              ctx.fnModKeys.set(m, implModKey);
              const k = `${ownerKey}.${m.name}`;
              const list = ctx.inherentMethods.get(k) ?? [];
              list.push({ impl: it, modKey: implModKey, fn: m });
              ctx.inherentMethods.set(k, list);
              if (m.isAsync) ctx.usage.hasAsyncOrConcurrency = true;
            }
          }
        } else {
          const traitKey = nomName(it.target);
          const traitDeclKey = traitDeclKeyOfImpl(it) ?? traitKey;
          const entry: MonoTraitImplEntry = { impl: it, modKey: implModKey, traitKey, traitDeclKey, targetKey: ownerKey };
          const list = ctx.traitImpls.get(traitKey) ?? [];
          list.push(entry);
          ctx.traitImpls.set(traitKey, list);
          const dkList = ctx.traitImplsByDeclKey.get(traitDeclKey) ?? [];
          dkList.push(entry);
          ctx.traitImplsByDeclKey.set(traitDeclKey, dkList);
          for (const m of it.members) {
            if (m.kind === "FnDecl") {
              ctx.fnModKeys.set(m, implModKey);
              if (m.isAsync) ctx.usage.hasAsyncOrConcurrency = true;
            }
          }
        }
      }
    }
  }

  const boundAliasCtx = buildBoundAliasContextFromFiles(input.files);
  const implIdOpts = {
    typeAliases: input.typeAliases,
    boundAliasCtx,
    targetPtrBytes: input.query.targetPtrBytes ?? 8,
    evalConstInt: input.query.evalConstInt,
  } as const;
  for (const { decl: it } of ctx.impls) {
    const id = computeImplId(it, implIdOpts);
    const hasBody = it.members.some((m) => m.kind === "FnDecl" && m.body !== null);
    const prev = ctx.implById.get(id);
    if (prev === undefined || (hasBody && !prev.members.some((m) => m.kind === "FnDecl" && m.body !== null))) {
      ctx.implById.set(id, it);
    }
  }

  // R2p：用户 @operator 索引直接读取统一只读表 providerTable（覆盖固有、trait impl、P4 固有覆盖与默认体；跳过 reported）
  const pushOpCand = (ownerKey: string, opSym: string, arity: number, cand: OpCand): void => {
    const k = `${ownerKey}|${opSym}|${arity}`;
    const list = ctx.operatorIndex.get(k) ?? [];
    list.push(cand);
    ctx.operatorIndex.set(k, list);
  };
  for (const entry of providerTable.byImpl.values()) {
    if (entry.status !== "ok") continue;
    const it = providerTable.runtime.implByKey.get(entry.implKey);
    if (it === undefined) continue;
    const resolvedTarget = input.typeAliases !== undefined ? resolveImplTargetType(it, input.typeAliases) : (it.forType ?? it.target);
    const ownerKey = monoHeadKey(ctx, resolvedTarget);
    const traitKey = it.forType !== null ? nomName(it.target) : null;
    const traitDeclKey = entry.traitDeclKey;
    for (const slot of entry.slots.values()) {
      if (slot.op === null || slot.providerFn === null) continue;
      const fn = providerTable.runtime.fnByKey.get(slot.providerFn);
      if (fn === undefined || fn.body === null) continue;
      if (slot.kind === "inherent" && slot.inherentImplKey !== undefined) {
        const inhImpl = providerTable.runtime.implByKey.get(slot.inherentImplKey);
        const inhEntry = providerTable.byImpl.get(slot.inherentImplKey);
        if (inhImpl !== undefined && inhEntry !== undefined) {
          pushOpCand(ownerKey, slot.op.symbol, slot.op.arity, {
            impl: inhImpl,
            modKey: inhEntry.modKey,
            fn,
            traitKey,
            traitDeclKey,
            viaDefault: false,
            providerFn: slot.providerFn,
          });
        }
      } else {
        pushOpCand(ownerKey, slot.op.symbol, slot.op.arity, {
          impl: it,
          modKey: entry.modKey,
          fn,
          traitKey,
          traitDeclKey,
          viaDefault: slot.kind === "default",
          providerFn: slot.providerFn,
        });
      }
    }
  }

  ctx.traitSuperMap = collectUserTraitSupertraits(ctx.traits);
  return ctx;
}

function recordDynTraitKey(ctx: MonoCtx, tk: string): void {
  if (ctx.reachableDynTraits.has(tk)) return;
  ctx.reachableDynTraits.add(tk);
  for (const sup of ctx.traitSuperMap.get(tk) ?? []) recordDynTraitKey(ctx, sup);
}

function bumpMonoLimit(ctx: MonoCtx, declId: string, depth: number, chain: readonly string[], span: TypeExpr["span"]): void {
  if (depth > ctx.maxDepth) {
    throw new LowerUnsupportedError(
      "MONO_RECURSION_LIMIT",
      `单态化递归深度超过上限 ${ctx.maxDepth}（调用链：${[...chain, declId].slice(-8).join(" -> ")}）`,
      span,
    );
  }
  const nextDecl = (ctx.declCounts.get(declId) ?? 0) + 1;
  if (nextDecl > ctx.maxPerDecl) {
    throw new LowerUnsupportedError(
      "MONO_RECURSION_LIMIT",
      `声明 \`${declId}\` 单态化实例数超过上限 ${ctx.maxPerDecl}`,
      span,
    );
  }
  if (ctx.totalInstCount + 1 > ctx.maxTotal) {
    throw new LowerUnsupportedError(
      "MONO_RECURSION_LIMIT",
      `全构建图单态化总实例数超过上限 ${ctx.maxTotal}`,
      span,
    );
  }
  ctx.declCounts.set(declId, nextDecl);
  ctx.totalInstCount++;
}

function scanTypeForUsage(ctx: MonoCtx, raw: TypeExpr): void {
  const input = ctx.input;
  const t = input.typeAliases !== undefined && input.typeAliases.size > 0
    ? expandAliasWithMap(raw, input.typeAliases)
    : raw;
  switch (t.kind) {
    case "TypeRef":
      if (t.ctor === "arena") ctx.usage.usesArena = true;
      if (t.ctor === "handle" || t.ctor === "borrow") ctx.usage.usesHandle = true;
      if (t.ctor === "gc") ctx.usage.usesGc = true;
      if (t.ctor === "shared") ctx.usage.hasTlsOrShared = true;
      scanTypeForUsage(ctx, t.inner);
      return;
    case "TypeNullable":
      scanTypeForUsage(ctx, t.inner);
      return;
    case "TypeArray":
    case "TypeSlice":
      scanTypeForUsage(ctx, t.elem);
      return;
    case "TypeTuple":
      for (const x of t.items) scanTypeForUsage(ctx, x);
      return;
    case "TypeResult":
      scanTypeForUsage(ctx, t.ok);
      if (t.error.kind === "ErrorSingle") ctx.reachableErrors.add(nomName(t.error.target));
      else if (t.error.kind === "ErrorUnion") {
        for (const et of t.error.targets) ctx.reachableErrors.add(nomName(et));
      }
      return;
    case "TypeFn":
      for (const p of t.params) scanTypeForUsage(ctx, p);
      scanTypeForUsage(ctx, t.ret.type);
      if (t.ret.error?.kind === "ErrorSingle") ctx.reachableErrors.add(nomName(t.ret.error.target));
      else if (t.ret.error?.kind === "ErrorUnion") {
        for (const et of t.ret.error.targets) ctx.reachableErrors.add(nomName(et));
      }
      return;
    case "TypeName": {
      const n = nomName(t);
      if (n === "BumpArena") ctx.usage.usesArena = true;
      if (isBuiltinDeferredHost(t)) ctx.usage.hasAsyncOrConcurrency = true;
      if (ctx.errorDecls.has(n) || BUILTIN_ERRORS_ALL.some((be) => be.name === n)) {
        ctx.reachableErrors.add(n);
      }
      for (const seg of t.segArgs) {
        for (const a of seg) scanTypeForUsage(ctx, a);
      }
      return;
    }
    case "TypeDyn":
      recordDynTraitKey(ctx, nomName(t.target));
      return;
    case "TypeConstArg":
      return;
  }
}

function recordTypeInstance(ctx: MonoCtx, raw: TypeExpr, unbound: ReadonlySet<string>): void {
  const input = ctx.input;
  let t = input.typeAliases !== undefined && input.typeAliases.size > 0
    ? expandAliasWithMap(raw, input.typeAliases)
    : raw;
  if (input.query.resolveType !== undefined) {
    try {
      t = input.query.resolveType(t);
    } catch (err) {
      if (err instanceof AssocProjUnresolvedError) {
        throw new LowerUnsupportedError("ASSOC_PROJ_UNRESOLVED", err.message, raw.span);
      }
      throw err;
    }
  }
  scanTypeForUsage(ctx, t);
  switch (t.kind) {
    case "TypeNullable":
    case "TypeRef":
      recordTypeInstance(ctx, t.inner, unbound);
      return;
    case "TypeArray":
    case "TypeSlice":
      recordTypeInstance(ctx, t.elem, unbound);
      return;
    case "TypeTuple":
      for (const x of t.items) recordTypeInstance(ctx, x, unbound);
      return;
    case "TypeResult":
      recordTypeInstance(ctx, t.ok, unbound);
      return;
    case "TypeFn":
      for (const p of t.params) recordTypeInstance(ctx, p, unbound);
      recordTypeInstance(ctx, t.ret.type, unbound);
      return;
    case "TypeName": {
      const declName = nomName(t);
      const args = lastTypeArgs(t);
      for (const a of args) {
        if (a.kind !== "TypeConstArg") recordTypeInstance(ctx, a, unbound);
      }
      const st = input.query.structs.get(declName);
      if (st !== undefined) {
        if (st.typeParams.length > 0 && args.length < st.typeParams.length) return;
        for (const a of args) assertConcreteType(a, unbound, input.query, input.typeAliases);
        const argKeys = args.map((a) => serializeConcreteKey(a, input.query, input.typeAliases));
        const key = argKeys.length > 0 ? `${declName}<${argKeys.join(",")}>` : declName;
        if (!ctx.structMap.has(key)) {
          const layout = ctx.layoutRegistry.lower(t);
          const mangledName = ctx.mangler.mangle({
            pkgModKey: input.query.pkgModPrefix ?? ctx.headKey,
            declKind: "struct",
            name: declName,
            monoTypeArgs: argKeys,
          });
          ctx.structMap.set(key, { key, mangledName, declName, declKey: t.declKey, decl: st, typeArgs: args, layout });
          const env = new Map<string, TypeExpr>();
          st.typeParams.forEach((tp, i) => {
            if (args[i] !== undefined) env.set(tp.name, args[i]!);
          });
          let hasStructAuxExprs = false;
          for (const m of st.members) {
            if (m.kind === "FieldDecl") {
              recordTypeInstance(ctx, substWithEnv(m.type, env, t, input.query, st.typeParams, null), new Set());
              if (m.default !== null) hasStructAuxExprs = true;
            } else if (m.kind === "InvariantClause" || m.kind === "InvariantBlock") {
              hasStructAuxExprs = true;
            }
          }
          if (hasStructAuxExprs) {
            ctx.queue.push({
              kind: "struct_aux",
              decl: st,
              ownerTypeKey: declName,
              traitKey: null,
              selfType: t,
              typeEnv: env,
              typeParams: st.typeParams,
              typeArgs: args,
              depth: 0,
              chain: [`struct:${key}`],
            });
          }
          // 可达结构体的自定义 drop(mut self) 钩子自动入队单态化（C99-2a 析构发射）
          enqueueUserDropIfAny(ctx, declName, t, args);
        }
        return;
      }
      const en = input.query.enums.get(declName);
      if (en !== undefined) {
        if (en.typeParams.length > 0 && args.length < en.typeParams.length) return;
        for (const a of args) assertConcreteType(a, unbound, input.query, input.typeAliases);
        const argKeys = args.map((a) => serializeConcreteKey(a, input.query, input.typeAliases));
        const key = argKeys.length > 0 ? `${declName}<${argKeys.join(",")}>` : declName;
        if (!ctx.enumMap.has(key)) {
          const layout = ctx.layoutRegistry.lower(t);
          const mangledName = ctx.mangler.mangle({
            pkgModKey: input.query.pkgModPrefix ?? ctx.headKey,
            declKind: "enum",
            name: declName,
            monoTypeArgs: argKeys,
          });
          ctx.enumMap.set(key, { key, mangledName, declName, declKey: t.declKey, decl: en, typeArgs: args, layout });
          const env = new Map<string, TypeExpr>();
          en.typeParams.forEach((tp, i) => {
            if (args[i] !== undefined) env.set(tp.name, args[i]!);
          });
          for (const v of en.variants) {
            for (const pt of v.tuplePayload ?? []) recordTypeInstance(ctx, substWithEnv(pt, env, t, input.query, en.typeParams, null), new Set());
            for (const rf of v.recordPayload ?? []) recordTypeInstance(ctx, substWithEnv(rf.type, env, t, input.query, en.typeParams, null), new Set());
          }
          enqueueUserDropIfAny(ctx, declName, t, args);
        }
        return;
      }
      return;
    }
    case "TypeDyn":
      recordDynTraitKey(ctx, nomName(t.target));
      return;
    case "TypeConstArg":
      return;
  }
}

function bindImplTypeParams(
  ctx: MonoCtx,
  impl: ImplDecl,
  concreteHost: TypeExpr | null,
  explicitImplArgs: readonly TypeExpr[],
  subTy: (t: TypeExpr) => TypeExpr,
): Map<string, TypeExpr> {
  const implEnv = new Map<string, TypeExpr>();
  if (impl.typeParams.length === 0) return implEnv;
  const subExplicit = explicitImplArgs.map(subTy);
  if (subExplicit.length > 0) {
    impl.typeParams.forEach((tp, i) => {
      if (subExplicit[i] !== undefined) implEnv.set(tp.name, subExplicit[i]!);
    });
    return implEnv;
  }
  if (concreteHost !== null) {
    const tpNames = new Set(impl.typeParams.map((tp) => tp.name));
    const hostPat = ctx.input.typeAliases !== undefined ? resolveImplTargetType(impl, ctx.input.typeAliases) : (impl.forType ?? impl.target);
    matchImplTargetPattern(hostPat, concreteHost, tpNames, implEnv, ctx.implMatchOpts);
    if (implEnv.size < impl.typeParams.length && concreteHost.kind === "TypeName") {
      const args = lastTypeArgs(concreteHost);
      impl.typeParams.forEach((tp, i) => {
        if (!implEnv.has(tp.name) && args[i] !== undefined) implEnv.set(tp.name, args[i]!);
      });
    }
  }
  return implEnv;
}

function pickMatchingImpl<T extends { readonly impl: ImplDecl }>(
  ctx: MonoCtx,
  list: readonly T[],
  concreteHost: TypeExpr | null,
  strictMatch = false,
): T | undefined {
  return pickMatchingImplDecl(list, concreteHost, { ...ctx.implMatchOpts, strictMatch });
}

function enqueueUserDropIfAny(ctx: MonoCtx, declName: string, concreteTy: TypeExpr, _args: readonly TypeExpr[]): void {
  const drops = (ctx.inherentMethods.get(`${declName}.drop`) ?? []).filter(
    (d) => d.fn.body !== null && isDropHook(d.fn, hostOfImpl(d.impl)) && d.fn.typeParams.length === 0,
  );
  const d = pickMatchingImpl(ctx, drops, concreteTy);
  if (d === undefined) return;
  const implEnv = bindImplTypeParams(ctx, d.impl, concreteTy, [], (x) => x);
  enqueueFn(ctx, d.fn, [], 0, [], {
    kind: "method",
    ownerTypeKey: declName,
    selfType: concreteTy,
    extraEnv: implEnv,
    implDecl: d.impl,
  });
}

function enqueueFn(
  ctx: MonoCtx,
  fn: FnDecl,
  typeArgs: readonly TypeExpr[],
  depth: number,
  chain: readonly string[],
  opts?: {
    readonly kind?: "fn" | "method" | "trait_default";
    readonly ownerTypeKey?: string | null;
    readonly traitKey?: string | null;
    readonly traitDeclKey?: string | null;
    readonly implModKey?: string;
    readonly selfType?: TypeExpr | null;
    readonly extraEnv?: ReadonlyMap<string, TypeExpr>;
    readonly implDecl?: ImplDecl | null;
    readonly callerModKey?: string;
    readonly fromCrossModIter?: boolean;
    readonly providerFn?: string;
  },
): string {
  const input = ctx.input;
  const kind = opts?.kind ?? "fn";
  const ownerTypeKey = opts?.ownerTypeKey ?? null;
  const traitKey = opts?.traitKey ?? null;
  const selfType = opts?.selfType ?? null;
  const unbound = new Set<string>();
  for (const a of typeArgs) assertConcreteType(a, unbound, input.query, input.typeAliases);
  if (selfType !== null) assertConcreteType(selfType, unbound, input.query, input.typeAliases);

  const argKeys = typeArgs.map((a) => serializeConcreteKey(a, input.query, input.typeAliases));
  const selfKey = selfType !== null ? serializeConcreteKey(selfType, input.query, input.typeAliases) : "";
  const fnModKey = ctx.fnModKeys.get(fn) ?? ctx.headKey;
  const effImplModKey = opts?.implModKey ?? (opts?.implDecl != null ? ctx.implModKeys.get(opts.implDecl) : undefined) ?? fnModKey;
  const effTraitDeclKey =
    opts?.traitDeclKey !== undefined
      ? opts.traitDeclKey
      : opts?.implDecl != null
        ? traitDeclKeyOfImpl(opts.implDecl)
        : traitKey;
  const traitKeyCollides =
    traitKey !== null &&
    new Set((ctx.traitImpls.get(traitKey) ?? []).map((x) => x.traitDeclKey)).size > 1;
  const effTraitTag = traitKeyCollides ? (effTraitDeclKey ?? traitKey) : (traitKey ?? effTraitDeclKey);
  const declId = ownerTypeKey === null
    ? `${fnModKey}#${fn.name}`
    : `${ownerTypeKey}${effTraitTag !== null ? `:${effTraitTag}` : ""}#${fn.name}`;
  const instKey = `${declId}[${selfKey}]<${argKeys.join(",")}>`;

  if (opts?.callerModKey !== undefined && opts.callerModKey !== fnModKey) {
    if (opts.fromCrossModIter === true && fn.vis !== "pub") {
      ctx.iterPromotedPrivateFnKeys.add(instKey);
    } else if (ownerTypeKey === null) {
      ctx.crossModCalledFnKeys.add(instKey);
    }
  }

  if (ctx.queuedKeys.has(instKey)) return instKey;
  bumpMonoLimit(ctx, declId, depth, chain, fn.span);
  ctx.queuedKeys.add(instKey);

  const env = new Map<string, TypeExpr>(opts?.extraEnv);
  fn.typeParams.forEach((tp, i) => {
    if (typeArgs[i] !== undefined) env.set(tp.name, typeArgs[i]!);
  });

  const mangledName = ctx.mangler.mangle({
    pkgModKey: effTraitTag !== null ? effImplModKey : fnModKey,
    declKind: kind === "fn" ? "fn" : traitKey !== null ? "trait_method" : "method",
    name: fn.name,
    ownerTypeKey: selfKey || ownerTypeKey || undefined,
    traitKey: effTraitTag ?? undefined,
    monoTypeArgs: argKeys,
  });

  const combinedTypeParams: readonly TypeParam[] = [
    ...(opts?.implDecl?.typeParams ?? []),
    ...fn.typeParams,
  ];

  const effProviderFn = opts?.providerFn ?? ctx.fnKeyByDecl.get(fn);
  ctx.fnMap.set(instKey, {
    key: instKey,
    mangledName,
    kind: kind === "trait_default" ? "trait_default" : traitKey !== null ? "trait_method" : kind,
    decl: fn,
    modKey: fnModKey,
    implModKey: effImplModKey,
    ownerTypeKey: selfKey || ownerTypeKey,
    traitKey,
    traitDeclKey: effTraitDeclKey,
    selfType,
    typeArgs,
    depth,
    implDecl: opts?.implDecl ?? null,
    typeEnv: env,
    typeParams: combinedTypeParams,
    ...(effProviderFn !== undefined ? { providerFn: effProviderFn } : {}),
  });

  ctx.queue.push({
    kind,
    decl: fn,
    ownerTypeKey: selfKey || ownerTypeKey,
    traitKey: effTraitDeclKey ?? traitKey,
    selfType,
    implDecl: opts?.implDecl ?? null,
    typeEnv: env,
    typeParams: combinedTypeParams,
    typeArgs,
    depth,
    chain: [...chain, instKey],
  });
  return instKey;
}

function resolveAndEnqueueOperator(
  ctx: MonoCtx,
  selfRaw: TypeExpr,
  op: string,
  arity: number,
  depth: number,
  chain: readonly string[],
  opCall?: CallInst,
  callerModKey?: string,
): MonoFnInst | null {
  const input = ctx.input;
  let cur = input.typeAliases !== undefined && input.typeAliases.size > 0
    ? expandAliasWithMap(selfRaw, input.typeAliases)
    : selfRaw;
  if (input.query.resolveType !== undefined) {
    try {
      cur = input.query.resolveType(cur);
    } catch (err) {
      if (err instanceof AssocProjUnresolvedError) {
        throw new LowerUnsupportedError("ASSOC_PROJ_UNRESOLVED", err.message, selfRaw.span);
      }
      throw err;
    }
  }
  if (cur.kind === "TypeRef") {
    if (op === "==") {
      if (cur.ctor !== "heap") return null;
      cur = input.typeAliases !== undefined && input.typeAliases.size > 0
        ? expandAliasWithMap(cur.inner, input.typeAliases)
        : cur.inner;
    } else if (cur.ctor === "heap" || (cur.ctor === "gc" && !cur.params.includes("weak")) || cur.ctor === "borrow" || cur.ctor === "arena") {
      cur = input.typeAliases !== undefined && input.typeAliases.size > 0
        ? expandAliasWithMap(cur.inner, input.typeAliases)
        : cur.inner;
    } else {
      return null;
    }
    if (input.query.resolveType !== undefined) {
      cur = input.query.resolveType(cur);
    }
  }
  const ownerKey = monoHeadKey(ctx, cur);
  let concreteSelfKey: string;
  try {
    concreteSelfKey = serializeConcreteKey(cur, input.query, input.typeAliases);
  } catch {
    return null;
  }
  const isEqOp = op === "==";
  const effCallerModKey = isEqOp ? undefined : callerModKey;
  const baseOpKey = `${concreteSelfKey}|${op}|${arity}`;
  const pfOpKey = opCall?.providerFn !== undefined ? `${baseOpKey}|pf|${opCall.providerFn}` : undefined;
  const specOpKey =
    pfOpKey ??
    (opCall?.traitDeclKey !== undefined
      ? opCall.traitDeclKey === null
        ? `${baseOpKey}|inh|${opCall.implModKey ?? ""}`
        : `${baseOpKey}|${opCall.traitDeclKey}`
      : effCallerModKey !== undefined
        ? `${baseOpKey}|caller|${effCallerModKey}`
        : baseOpKey);
  const cached =
    (pfOpKey !== undefined ? ctx.operatorFns.get(pfOpKey) : undefined) ??
    ctx.operatorFns.get(specOpKey) ??
    (opCall === undefined && effCallerModKey === undefined ? ctx.operatorFns.get(baseOpKey) : undefined);
  if (cached !== undefined) return cached;

  // R2p：执行视图统一经 selectOperator 查询 providerTable；命中 reported 立即失败关闭
  const selOp = selectOperator(
    ctx.providerTable,
    cur,
    op,
    arity,
    effCallerModKey !== undefined ? { modKey: effCallerModKey } : undefined,
    {
      view: "exec",
      traitDeclKeyHint: opCall?.traitDeclKey,
      implModKeyHint: opCall?.implModKey,
    },
  );
  if (selOp.kind === "reported") {
    throw new LowerUnsupportedError(
      "REPORTED_IMPL",
      `算符 \`${op}\` 命中已被静态检查拒绝的 impl（${selOp.entry.reportedReason ?? "reported"}），单态化失败关闭`,
      cur.span,
    );
  }
  let cand: OpCand | undefined;
  if (opCall?.providerFn !== undefined) {
    const allCands = [
      ...(ctx.operatorIndex.get(`${ownerKey}|${op}|${arity}`) ?? []),
      ...(ownerKey !== "*" ? (ctx.operatorIndex.get(`*|${op}|${arity}`) ?? []) : []),
    ];
    cand = allCands.find((c) => c.providerFn === opCall.providerFn);
    if (cand === undefined) {
      const fn = ctx.providerTable.runtime.fnByKey.get(opCall.providerFn);
      if (fn !== undefined && fn.body !== null) {
        const owningEntry = [...ctx.providerTable.byImpl.values()].find(
          (e) => e.status === "ok" && [...e.slots.values()].some((s) => s.providerFn === opCall.providerFn),
        );
        const effImpl =
          owningEntry !== undefined ? ctx.providerTable.runtime.implByKey.get(owningEntry.implKey) : undefined;
        if (owningEntry !== undefined && effImpl !== undefined) {
          cand = {
            impl: effImpl,
            modKey: owningEntry.modKey,
            fn,
            traitKey: effImpl.forType !== null ? nomName(effImpl.target) : null,
            traitDeclKey: owningEntry.traitDeclKey,
            viaDefault: false,
            providerFn: opCall.providerFn,
          };
        }
      }
    }
  }
  if (cand === undefined && selOp.kind === "ok" && selOp.slot.providerFn !== null) {
    const fn = selOp.fn;
    if (fn.body !== null) {
      const effImplKey =
        selOp.slot.kind === "inherent" && selOp.slot.inherentImplKey !== undefined
          ? selOp.slot.inherentImplKey
          : selOp.entry.implKey;
      const effImpl = ctx.providerTable.runtime.implByKey.get(effImplKey);
      const effEntry = ctx.providerTable.byImpl.get(effImplKey);
      if (effImpl !== undefined && effEntry !== undefined) {
        cand = {
          impl: effImpl,
          modKey: effEntry.modKey,
          fn,
          traitKey: effImpl.forType !== null ? nomName(effImpl.target) : null,
          traitDeclKey: effEntry.traitDeclKey,
          viaDefault: selOp.slot.kind === "default",
          providerFn: selOp.slot.providerFn,
        };
      }
    }
  }
  if (cand === undefined) return null;
  const implEnv = bindImplTypeParams(ctx, cand.impl, cur, [], (x) => x);
  const instKey = enqueueFn(ctx, cand.fn, [], depth + 1, chain, {
    kind: cand.viaDefault ? "trait_default" : "method",
    ownerTypeKey: ownerKey,
    traitKey: cand.traitKey,
    traitDeclKey: cand.traitDeclKey,
    implModKey: cand.modKey,
    selfType: cur,
    extraEnv: implEnv,
    implDecl: cand.impl,
    providerFn: cand.providerFn,
  });
  const inst = ctx.fnMap.get(instKey)!;
  const isPrivInh = !isEqOp && cand.traitDeclKey === null && (cand.fn.vis === null || cand.fn.vis === undefined);
  ctx.operatorFns.set(specOpKey, inst);
  if (cand.providerFn !== undefined) {
    ctx.operatorFns.set(`${baseOpKey}|pf|${cand.providerFn}`, inst);
  }
  if (!isPrivInh) {
    if (opCall?.traitDeclKey === null && !ctx.operatorFns.has(`${baseOpKey}|inh`)) {
      ctx.operatorFns.set(`${baseOpKey}|inh`, inst);
    }
    if (!ctx.operatorFns.has(baseOpKey)) ctx.operatorFns.set(baseOpKey, inst);
  }
  return inst;
}

function recordDerivedTrait(
  ctx: MonoCtx,
  traitName: AutoDerivedTrait,
  concreteType: TypeExpr,
  depth = 0,
  chain: readonly string[] = [],
): void {
  const input = ctx.input;
  const r = input.typeAliases !== undefined && input.typeAliases.size > 0
    ? expandAliasWithMap(concreteType, input.typeAliases)
    : concreteType;
  if (r.kind === "TypeNullable") {
    recordDerivedTrait(ctx, traitName, r.inner, depth, chain);
    return;
  }
  if (r.kind === "TypeArray" || r.kind === "TypeSlice") {
    recordDerivedTrait(ctx, traitName, r.elem, depth, chain);
    return;
  }
  if (r.kind === "TypeTuple") {
    for (const it of r.items) recordDerivedTrait(ctx, traitName, it, depth, chain);
    return;
  }
  if (r.kind === "TypeRef") {
    if (r.ctor === "heap") recordDerivedTrait(ctx, traitName, r.inner, depth, chain);
    return;
  }
  if (r.kind !== "TypeName") return;
  const declName = nomName(r);
  if (declName === "InlineBuf") {
    const elemArg = lastTypeArgs(r)[0];
    if (elemArg !== undefined && elemArg.kind !== "TypeConstArg") recordDerivedTrait(ctx, traitName, elemArg, depth, chain);
    return;
  }
  if (declName === "Vec" || declName === "SlotBuf" || declName === "Range" || declName === "RangeInclusive" || declName === "SlotPut") {
    for (const a of lastTypeArgs(r)) recordDerivedTrait(ctx, traitName, a, depth, chain);
    return;
  }
  if (!input.query.structs.has(declName) && !input.query.enums.has(declName)) return;
  const concreteTypeKey = serializeConcreteKey(r, input.query, input.typeAliases);
  const key = `${traitName}:${concreteTypeKey}`;
  if (ctx.derivedMap.has(key)) return;
  // D405 / FC-8 + 核对补充 #8 ②：若存在用户手写 impl Eq/Ord/Hash/Clone/Default（含空块由合法固有方法覆盖），入队单态化并登记覆盖映射
  const enqueueBuiltinTraitMethod = (
    trName: AutoDerivedTrait,
    mName: string,
  ): boolean => {
    const hit = pickMatchingImpl(
      ctx,
      (ctx.traitImpls.get(trName) ?? []).filter((x) => x.targetKey === declName || x.targetKey === "*"),
      r,
    );
    if (hit === undefined) return false;
    const pEntry = entryForImplDecl(ctx.providerTable, hit.impl, hit.modKey);
    if (pEntry?.status === "reported") {
      throw new LowerUnsupportedError(
        "REPORTED_IMPL",
        `内建 trait \`${trName}\` 方法 \`${declName}.${mName}\` 命中已被静态检查拒绝的 impl（${pEntry.reportedReason ?? "reported"}）`,
        r.span,
      );
    }
    const pSlot = pEntry?.slots.get(mName);
    if (pSlot !== undefined && pSlot.providerFn !== null) {
      const slotFn = ctx.providerTable.runtime.fnByKey.get(pSlot.providerFn);
      if (slotFn !== undefined && slotFn.body !== null) {
        if (pSlot.kind === "own") {
          const implEnv = bindImplTypeParams(ctx, hit.impl, r, [], (x) => x);
          enqueueFn(ctx, slotFn, [], depth + 1, chain, {
            kind: "method",
            ownerTypeKey: declName,
            traitKey: trName,
            traitDeclKey: hit.traitDeclKey,
            implModKey: hit.modKey,
            selfType: r,
            extraEnv: implEnv,
            implDecl: hit.impl,
            providerFn: pSlot.providerFn,
          });
          return true;
        }
        if (pSlot.kind === "inherent" && pSlot.inherentImplKey !== undefined) {
          const inhImpl = ctx.providerTable.runtime.implByKey.get(pSlot.inherentImplKey);
          const inhEntry = ctx.providerTable.byImpl.get(pSlot.inherentImplKey);
          if (inhImpl !== undefined && inhEntry !== undefined) {
            const implEnv = bindImplTypeParams(ctx, inhImpl, r, [], (x) => x);
            const ik = enqueueFn(ctx, slotFn, [], depth + 1, chain, {
              kind: "method",
              ownerTypeKey: declName,
              traitKey: null,
              traitDeclKey: null,
              implModKey: inhEntry.modKey,
              selfType: r,
              extraEnv: implEnv,
              implDecl: inhImpl,
              providerFn: pSlot.providerFn,
            });
            const inst = ctx.fnMap.get(ik);
            if (inst !== undefined) ctx.coveredTraitMethods.set(`${trName}|${concreteTypeKey}|${mName}`, inst);
            return true;
          }
        }
      }
    }
    return true;
  };
  if (traitName === "Eq") {
    const userOpEq = resolveAndEnqueueOperator(ctx, r, "==", 2, depth, chain);
    if (enqueueBuiltinTraitMethod("Eq", "eq")) return;
    if (userOpEq !== null) return;
  } else if (traitName === "Ord") {
    if (enqueueBuiltinTraitMethod("Ord", "cmp")) return;
  } else if (traitName === "Hash") {
    if (enqueueBuiltinTraitMethod("Hash", "hash")) return;
  } else if (traitName === "Clone") {
    if (enqueueBuiltinTraitMethod("Clone", "clone")) return;
  } else if (traitName === "Default") {
    if (enqueueBuiltinTraitMethod("Default", "default")) return;
  }
  const mangledName = ctx.mangler.mangle({
    pkgModKey: input.query.pkgModPrefix ?? ctx.headKey,
    declKind: "derived",
    name: `${traitName}_${declName}`,
    monoTypeArgs: [concreteTypeKey],
  });
  ctx.derivedMap.set(key, {
    key,
    mangledName,
    traitName,
    concreteTypeKey,
    concreteType: r,
    ...(traitName === "Hash" ? { hashContractBits: 32 as const } : {}),
  });
  // 递归派生复合子字段/变体载荷（确保 Outer { k: Key } == Outer { k: Key } 入队 Key 的 @operator("==") / impl Eq）
  if (traitName === "Eq" || traitName === "Ord") {
    const st = input.query.structs.get(declName);
    const args = lastTypeArgs(r);
    if (st !== undefined) {
      for (const m of st.members) {
        if (m.kind !== "FieldDecl") continue;
        const ft = st.typeParams.length > 0 && args.length === st.typeParams.length
          ? substTypeParamsStatic(m.type, st.typeParams, args)
          : m.type;
        recordDerivedTrait(ctx, traitName, ft, depth, chain);
      }
    } else {
      const en = input.query.enums.get(declName);
      if (en !== undefined) {
        for (const v of en.variants) {
          for (const p of v.tuplePayload ?? []) {
            const pt = en.typeParams.length > 0 && args.length === en.typeParams.length
              ? substTypeParamsStatic(p, en.typeParams, args)
              : p;
            recordDerivedTrait(ctx, traitName, pt, depth, chain);
          }
          for (const f of v.recordPayload ?? []) {
            const ft = en.typeParams.length > 0 && args.length === en.typeParams.length
              ? substTypeParamsStatic(f.type, en.typeParams, args)
              : f.type;
            recordDerivedTrait(ctx, traitName, ft, depth, chain);
          }
        }
      }
    }
  }
}

const SYNTH_SPAN = { file: "<mono>", startLine: 0, startCol: 0, endLine: 0, endCol: 0 } as const;
const STRBUF_TYPE_EXPR: TypeExpr = { kind: "TypeName", path: ["StringBuf"], segArgs: [[]], span: SYNTH_SPAN };
const FMT_WRITE_TARGET: TypeName = { kind: "TypeName", path: ["FmtWrite"], segArgs: [[]], span: SYNTH_SPAN };

/** 递归入队目标类型及其结构子分量上用户手写的 Display / Debug / FmtWrite impl 方法（用于插值、to_string 与自动合成 Debug） */
function enqueueFmtTraitImpls(
  ctx: MonoCtx,
  rawTy: TypeExpr,
  traitName: "Display" | "Debug" | "FmtWrite",
  depth: number,
  chain: readonly string[],
  seen: Set<string>,
): void {
  const input = ctx.input;
  const ty = input.typeAliases !== undefined && input.typeAliases.size > 0
    ? expandAliasWithMap(rawTy, input.typeAliases)
    : rawTy;
  let tk: string;
  try {
    tk = `${traitName}|${serializeConcreteKey(ty, input.query, input.typeAliases)}`;
  } catch {
    return;
  }
  if (seen.has(tk)) return;
  seen.add(tk);
  recordTypeInstance(ctx, ty, new Set());
  const owner = monoHeadKey(ctx, ty);
  const hit = pickMatchingImpl(
    ctx,
    (ctx.traitImpls.get(traitName) ?? []).filter((x) => x.targetKey === owner || x.targetKey === "*"),
    ty,
    true,
  );
  if (hit !== null && hit !== undefined) {
    const concreteTypeKey = serializeConcreteKey(ty, input.query, input.typeAliases);
    const implEnv = bindImplTypeParams(ctx, hit.impl, ty, [], (x) => x);
    const ownNames = new Set<string>();
    for (const m of hit.impl.members) {
      if (m.kind === "FnDecl" && m.body !== null && m.typeParams.length === 0) {
        ownNames.add(m.name);
        enqueueFn(ctx, m, [], depth + 1, chain, {
          kind: "method",
          ownerTypeKey: owner,
          traitKey: traitName,
          traitDeclKey: hit.traitDeclKey,
          implModKey: hit.modKey,
          selfType: ty,
          extraEnv: implEnv,
          implDecl: hit.impl,
        });
      }
    }
    const fmtMethods =
      traitName === "Display"
        ? ["fmt_display", "to_string"]
        : traitName === "Debug"
          ? ["fmt_debug"]
          : ["write_char", "write_str"];
    const pEntry = entryForImplDecl(ctx.providerTable, hit.impl, hit.modKey);
    if (pEntry?.status === "reported") {
      throw new LowerUnsupportedError(
        "REPORTED_IMPL",
        `格式化 trait \`${traitName}\` 命中已被静态检查拒绝的 impl（${pEntry.reportedReason ?? "reported"}）`,
        ty.span,
      );
    }
    for (const fm of fmtMethods) {
      if (ownNames.has(fm)) continue;
      const pSlot = pEntry?.slots.get(fm);
      if (pSlot !== undefined && pSlot.kind === "inherent" && pSlot.inherentImplKey !== undefined && pSlot.providerFn !== null) {
        const inhImpl = ctx.providerTable.runtime.implByKey.get(pSlot.inherentImplKey);
        const inhEntry = ctx.providerTable.byImpl.get(pSlot.inherentImplKey);
        const inhFn = ctx.providerTable.runtime.fnByKey.get(pSlot.providerFn);
        if (inhImpl !== undefined && inhEntry !== undefined && inhFn !== undefined && inhFn.body !== null && inhFn.typeParams.length === 0) {
          const covEnv = bindImplTypeParams(ctx, inhImpl, ty, [], (x) => x);
          const ik = enqueueFn(ctx, inhFn, [], depth + 1, chain, {
            kind: "method",
            ownerTypeKey: owner,
            traitKey: null,
            traitDeclKey: null,
            implModKey: inhEntry.modKey,
            selfType: ty,
            extraEnv: covEnv,
            implDecl: inhImpl,
            providerFn: pSlot.providerFn,
          });
          const inst = ctx.fnMap.get(ik);
          if (inst !== undefined) ctx.coveredTraitMethods.set(`${traitName}|${concreteTypeKey}|${fm}`, inst);
        }
      }
    }
    return;
  }
  if (traitName !== "Debug") return;
  if (ty.kind === "TypeRef") {
    if (ty.ctor === "heap") enqueueFmtTraitImpls(ctx, ty.inner, "Debug", depth, chain, seen);
    return;
  }
  if (ty.kind === "TypeSlice" || ty.kind === "TypeArray") {
    enqueueFmtTraitImpls(ctx, ty.elem, "Debug", depth, chain, seen);
    return;
  }
  if (ty.kind === "TypeNullable") {
    enqueueFmtTraitImpls(ctx, ty.inner, "Debug", depth, chain, seen);
    return;
  }
  if (ty.kind === "TypeResult") {
    enqueueFmtTraitImpls(ctx, ty.ok, "Debug", depth, chain, seen);
    return;
  }
  if (ty.kind === "TypeTuple") {
    for (const it of ty.items) enqueueFmtTraitImpls(ctx, it, "Debug", depth, chain, seen);
    return;
  }
  if (ty.kind === "TypeName") {
    const n = nomName(ty);
    const targs = lastTypeArgs(ty);
    if (n === "Vec" || n === "InlineBuf" || n === "SlotPut" || n === "Range" || n === "RangeInclusive") {
      if (targs[0] !== undefined) enqueueFmtTraitImpls(ctx, targs[0], "Debug", depth, chain, seen);
      return;
    }
    const st = input.query.structs.get(n);
    if (st !== undefined && !(st.attrs?.some((a) => a.name === "builtin") ?? false)) {
      const fenv = new Map<string, TypeExpr>();
      st.typeParams.forEach((tp, idx) => {
        if (targs[idx] !== undefined) fenv.set(tp.name, targs[idx]!);
      });
      for (const m of st.members) {
        if (m.kind === "FieldDecl" && m.vis === "pub") {
          const ft = substWithEnv(m.type, fenv, ty, input.query, st.typeParams, null);
          enqueueFmtTraitImpls(ctx, ft, "Debug", depth, chain, seen);
        }
      }
      return;
    }
    const en = input.query.enums.get(n);
    if (en !== undefined && en.vis === "pub") {
      const eenv = new Map<string, TypeExpr>();
      en.typeParams.forEach((tp, idx) => {
        if (targs[idx] !== undefined) eenv.set(tp.name, targs[idx]!);
      });
      for (const v of en.variants) {
        for (const pt of v.tuplePayload ?? []) {
          enqueueFmtTraitImpls(ctx, substWithEnv(pt, eenv, ty, input.query, en.typeParams, null), "Debug", depth, chain, seen);
        }
        for (const rf of v.recordPayload ?? []) {
          enqueueFmtTraitImpls(ctx, substWithEnv(rf.type, eenv, ty, input.query, en.typeParams, null), "Debug", depth, chain, seen);
        }
      }
    }
  }
}

function recordVTable(ctx: MonoCtx, concreteRaw: TypeExpr, traitTarget: TypeName, depth: number, chain: readonly string[]): void {
  const input = ctx.input;
  let concrete = input.typeAliases !== undefined && input.typeAliases.size > 0
    ? expandAliasWithMap(concreteRaw, input.typeAliases)
    : concreteRaw;
  if (input.query.resolveType !== undefined) {
    try {
      concrete = input.query.resolveType(concrete);
    } catch (err) {
      if (err instanceof AssocProjUnresolvedError) {
        throw new LowerUnsupportedError("ASSOC_PROJ_UNRESOLVED", err.message, concreteRaw.span);
      }
      throw err;
    }
  }
  assertConcreteType(concrete, new Set(), input.query, input.typeAliases);
  const concreteTypeKey = serializeConcreteKey(concrete, input.query, input.typeAliases);
  const traitKey = nomName(traitTarget);
  const key = `${concreteTypeKey}=>${traitKey}`;
  if (ctx.vtableMap.has(key)) return;

  recordTypeInstance(ctx, concrete, new Set());
  const layout = ctx.layoutRegistry.lower(concrete);
  const { id: typeId } = evalTypeId(concrete, input.query);
  const needsDropFn = needsDropType(input.predIndex, concrete) === "yes";
  const needsGcTrace = mayContainStrongGcType(input.predIndex, concrete) === "yes";

  // 按 Trait 方法声明序（经 sema/bound_alias.ts 唯一入口展开 supertraits，满足 E40）收集绑定方法或默认方法
  const userTraitSuperMap = collectUserTraitSupertraits(ctx.traits);
  const collectTraitMethods = (tk: string, seenT: Set<string>, acc: { readonly traitKey: string; readonly fn: FnDecl }[]): void => {
    if (seenT.has(tk)) return;
    seenT.add(tk);
    const td = ctx.traits.get(tk);
    if (td === undefined) return;
    for (const sup of userTraitSuperMap.get(tk) ?? []) {
      collectTraitMethods(sup, seenT, acc);
    }
    for (const tm of td.members) {
      if (tm.kind !== "FnDecl") continue;
      if (acc.some((x) => x.fn.name === tm.name)) continue;
      acc.push({ traitKey: tk, fn: tm });
    }
  };
  const allTraitMethods: { readonly traitKey: string; readonly fn: FnDecl }[] = [];
  collectTraitMethods(traitKey, new Set(), allTraitMethods);

  const concreteOwner = monoHeadKey(ctx, concrete);
  const findTraitImplEntry = (tk: string): MonoTraitImplEntry | null => {
    const list = ctx.traitImplsByDeclKey.get(tk) ?? ctx.traitImpls.get(tk) ?? [];
    return (
      pickMatchingImpl(
        ctx,
        list.filter((x) => x.targetKey === concreteOwner || x.targetKey === "*"),
        concrete,
        true,
      ) ?? null
    );
  };
  const matchingEntry = findTraitImplEntry(traitKey);
  const matchingImpl = matchingEntry?.impl ?? null;

  const methods: MonoVTableMethodSlot[] = [];
  for (const { traitKey: slotTraitKey, fn: tm } of allTraitMethods) {
    const slotEntry = findTraitImplEntry(slotTraitKey) ?? matchingEntry;
    const slotImpl = slotEntry?.impl ?? null;
    const pEntry = slotImpl !== null ? entryForImplDecl(ctx.providerTable, slotImpl, slotEntry?.modKey) : undefined;
    if (pEntry?.status === "reported") {
      throw new LowerUnsupportedError(
        "REPORTED_IMPL",
        `虚表槽 \`${concreteTypeKey}:${slotTraitKey}#${tm.name}\` 命中已被静态检查拒绝的 impl（${pEntry.reportedReason ?? "reported"}）`,
        concrete.span,
      );
    }
    const pSlot = pEntry?.slots.get(tm.name);
    let monoFnKey = `${concreteTypeKey}:${slotEntry?.traitDeclKey ?? slotTraitKey}#${tm.name}`;
    if (pSlot !== undefined && pSlot.providerFn !== null) {
      const slotFn = ctx.providerTable.runtime.fnByKey.get(pSlot.providerFn);
      if (slotFn !== undefined && slotFn.body !== null && slotFn.typeParams.length === 0) {
        if (pSlot.kind === "own") {
          const slotEnv = bindImplTypeParams(ctx, slotImpl!, concrete, [], (x) => x);
          monoFnKey = enqueueFn(ctx, slotFn, [], depth + 1, chain, {
            kind: "method",
            ownerTypeKey: concreteOwner,
            traitKey: slotEntry?.traitKey ?? slotTraitKey,
            traitDeclKey: slotEntry?.traitDeclKey ?? slotTraitKey,
            implModKey: slotEntry?.modKey,
            selfType: concrete,
            extraEnv: slotEnv,
            implDecl: slotImpl,
            providerFn: pSlot.providerFn,
          });
        } else if (pSlot.kind === "inherent" && pSlot.inherentImplKey !== undefined) {
          const inhImpl = ctx.providerTable.runtime.implByKey.get(pSlot.inherentImplKey);
          const inhEntry = ctx.providerTable.byImpl.get(pSlot.inherentImplKey);
          if (inhImpl !== undefined && inhEntry !== undefined) {
            const covEnv = bindImplTypeParams(ctx, inhImpl, concrete, [], (x) => x);
            monoFnKey = enqueueFn(ctx, slotFn, [], depth + 1, chain, {
              kind: "method",
              ownerTypeKey: concreteOwner,
              traitKey: null,
              traitDeclKey: null,
              implModKey: inhEntry.modKey,
              selfType: concrete,
              extraEnv: covEnv,
              implDecl: inhImpl,
              providerFn: pSlot.providerFn,
            });
          }
        } else if (pSlot.kind === "default") {
          const slotEnv = slotImpl !== null ? bindImplTypeParams(ctx, slotImpl, concrete, [], (x) => x) : new Map<string, TypeExpr>();
          monoFnKey = enqueueFn(ctx, slotFn, [], depth + 1, chain, {
            kind: "trait_default",
            ownerTypeKey: concreteOwner,
            traitKey: slotEntry?.traitKey ?? slotTraitKey,
            traitDeclKey: slotEntry?.traitDeclKey ?? slotTraitKey,
            implModKey: slotEntry?.modKey,
            selfType: concrete,
            extraEnv: slotEnv,
            implDecl: slotImpl,
            providerFn: pSlot.providerFn,
          });
        }
      }
    } else if (tm.body !== null && tm.typeParams.length === 0) {
      const slotEnv = slotImpl !== null ? bindImplTypeParams(ctx, slotImpl, concrete, [], (x) => x) : new Map<string, TypeExpr>();
      monoFnKey = enqueueFn(ctx, tm, [], depth + 1, chain, {
        kind: "trait_default",
        ownerTypeKey: concreteOwner,
        traitKey: slotEntry?.traitKey ?? slotTraitKey,
        traitDeclKey: slotEntry?.traitDeclKey ?? slotTraitKey,
        implModKey: slotEntry?.modKey,
        selfType: concrete,
        extraEnv: slotEnv,
        implDecl: slotImpl,
      });
    }
    const p0 = tm.params[0];
    methods.push({
      name: tm.name,
      monoFnKey,
      needsConsumeThunk: p0?.isSelf === true && p0.mode === "own",
    });
  }

  const mangledName = ctx.mangler.mangle({
    pkgModKey: input.query.pkgModPrefix ?? ctx.headKey,
    declKind: "vtable",
    name: `${concreteOwner || "dyn"}_${traitKey}`,
    monoTypeArgs: [concreteTypeKey, traitKey],
  });

  ctx.vtableMap.set(key, {
    key,
    mangledName,
    concreteTypeKey,
    traitKey,
    typeId,
    size: layout.logicalSize,
    align: layout.align,
    needsDropFn,
    needsTraceFn: needsGcTrace,
    needsDetachFn: needsGcTrace,
    methods,
    concreteType: concrete,
    implDecl: matchingImpl,
  });
  if (traitKey === "Display") {
    recordVTable(ctx, STRBUF_TYPE_EXPR, FMT_WRITE_TARGET, depth + 1, chain);
    enqueueFmtTraitImpls(ctx, concrete, "Display", depth, chain, new Set());
  } else if (traitKey === "Debug") {
    enqueueFmtTraitImpls(ctx, concrete, "Debug", depth, chain, new Set());
  } else if (traitKey === "FmtWrite") {
    enqueueFmtTraitImpls(ctx, concrete, "FmtWrite", depth, chain, new Set());
  }
}

/** 阶段 2：收集根入口种子（main / pub 导出 / 蓝图测试与断言 / 显式种子） */
function seedMonoRoots(ctx: MonoCtx): void {
  const input = ctx.input;
  const includePub = input.includePubExports ?? false;
  for (const file of input.files) {
    for (const it of file.items) {
      if (it.kind === "FnDecl" && !it.isIter && it.body !== null && it.typeParams.length === 0) {
        if (it.name === "main" || (includePub && it.vis === "pub")) {
          enqueueFn(ctx, it, [], 0, []);
        }
      } else if (it.kind === "BlueprintTestBlock") {
        ctx.queue.push({
          kind: "test",
          decl: it,
          ownerTypeKey: null,
          traitKey: null,
          selfType: null,
          typeEnv: new Map(),
          typeParams: [],
          typeArgs: [],
          depth: 0,
          chain: [`test:${it.desc}`],
        });
      } else if (it.kind === "BlueprintAssert") {
        ctx.queue.push({
          kind: "assert",
          decl: it,
          ownerTypeKey: null,
          traitKey: null,
          selfType: null,
          typeEnv: new Map(),
          typeParams: [],
          typeArgs: [],
          depth: 0,
          chain: [`assert@${it.span.startLine}`],
        });
      } else if (includePub && it.kind === "StructDecl" && it.vis === "pub" && it.typeParams.length === 0) {
        const dk = declKeyOfDecl(modKeyIn(file, ctx.headKey), it.name);
        recordTypeInstance(ctx, { kind: "TypeName", path: [it.name], segArgs: [[]], ...(dk.includes(":") ? { declKey: dk, declSegs: 1 } : {}), span: it.span }, new Set());
      } else if (includePub && it.kind === "EnumDecl" && it.vis === "pub" && it.typeParams.length === 0) {
        const dk = declKeyOfDecl(modKeyIn(file, ctx.headKey), it.name);
        recordTypeInstance(ctx, { kind: "TypeName", path: [it.name], segArgs: [[]], ...(dk.includes(":") ? { declKey: dk, declSegs: 1 } : {}), span: it.span }, new Set());
      }
    }
  }
  for (const seed of input.explicitSeeds ?? []) {
    const seedKey = unameOfKey(declKeyOfDecl(ctx.headKey, seed.fnName));
    const fn = ctx.fnDecls.get(seedKey) ?? ctx.fnDecls.get(seed.fnName);
    if (fn !== undefined && fn.body !== null) {
      enqueueFn(ctx, fn, seed.typeArgs, 0, []);
    }
  }
}

function peelExpectedForValue(input: MonoInput, exp: TypeExpr | null | undefined): TypeExpr | null {
  if (exp === null || exp === undefined) return null;
  let cur = input.typeAliases !== undefined && input.typeAliases.size > 0
    ? expandAliasWithMap(exp, input.typeAliases)
    : exp;
  if (input.query.resolveType !== undefined) {
    cur = input.query.resolveType(cur);
  }
  while (cur.kind === "TypeResult" || cur.kind === "TypeNullable") {
    cur = cur.kind === "TypeResult" ? cur.ok : cur.inner;
    if (input.typeAliases !== undefined && input.typeAliases.size > 0) {
      cur = expandAliasWithMap(cur, input.typeAliases);
    }
    if (input.query.resolveType !== undefined) {
      cur = input.query.resolveType(cur);
    }
  }
  return cur;
}

function refineExpectedNominal(input: MonoInput, cur: TypeExpr, expectedTy: TypeExpr | null | undefined): TypeExpr {
  const exp = peelExpectedForValue(input, expectedTy);
  if (exp === null || cur.kind !== "TypeName" || exp.kind !== "TypeName") return cur;
  if (nomName(cur) !== nomName(exp)) return cur;
  const expArgs = lastTypeArgs(exp);
  if (expArgs.length === 0) return cur;
  const declName = nomName(cur);
  const st = input.query.structs.get(declName);
  const en = input.query.enums.get(declName);
  const declTps = st?.typeParams ?? en?.typeParams;
  if (declTps === undefined || declTps.length === 0 || expArgs.length < declTps.length) return cur;
  return exp;
}

/** 阶段 3b：调用/方法/关联函数/派生方法解析与单态化入队 */
function resolveCallAndOp(
  ctx: MonoCtx,
  e: Extract<Expr, { kind: "CallExpr" }>,
  item: WorkItem,
  subTy: (t: TypeExpr) => TypeExpr,
  subTySpeculative: (t: TypeExpr) => TypeExpr,
): void {
  const input = ctx.input;
  // 若 callee 是直接具名自由函数或模块限定自由函数，下方分支已按 e.inst.call.dictArgs 精确单态化，
  // 不再把未特化的 callee 节点当作独立一等函数值扫描，避免误入队未绑定泛型形参的半单态实例。
  const curModKeyForCall = item.decl.kind === "FnDecl" ? (ctx.fnModKeys.get(item.decl) ?? ctx.headKey) : ctx.headKey;
  const isDirectNamedFnCallee =
    (e.callee.kind === "IdentExpr" &&
      ctx.fnDecls.has(
        e.callee.declKey !== undefined
          ? unameOfKey(e.callee.declKey)
          : unameOfKey(declKeyOfDecl(curModKeyForCall, e.callee.name)),
      )) ||
    (e.callee.kind === "FieldExpr" &&
      e.callee.declKey !== undefined &&
      ctx.fnDecls.has(unameOfKey(e.callee.declKey)));
  if (!isDirectNamedFnCallee) {
    scanExpr(ctx, e.callee, item);
  }
  // 先计算被调目标声明以便向实参透传形参期望类型（P1-C：take_w32(W { v: 12 })）
  let callArgExpectedTys: (TypeExpr | null)[] | null = null;
  if (e.callee.kind === "IdentExpr") {
    const fnKeyPre = e.callee.declKey !== undefined
      ? unameOfKey(e.callee.declKey)
      : unameOfKey(declKeyOfDecl(curModKeyForCall, e.callee.name));
    const targetFnPre = ctx.fnDecls.get(fnKeyPre);
    if (targetFnPre !== undefined) {
      const rawArgs = e.inst?.call?.dictArgs ?? [];
      const subArgs = rawArgs.map(subTy);
      const pEnv = new Map<string, TypeExpr>();
      targetFnPre.typeParams.forEach((tp, i) => {
        if (subArgs[i] !== undefined) pEnv.set(tp.name, subArgs[i]!);
      });
      callArgExpectedTys = targetFnPre.params
        .filter((p) => !p.isSelf)
        .map((p) => (p.type !== null ? substWithEnv(p.type, pEnv, null, input.query, targetFnPre.typeParams, null) : null));
    }
  } else if (e.callee.kind === "FieldExpr" && e.callee.declKey !== undefined) {
    const modFnPre = ctx.fnDecls.get(unameOfKey(e.callee.declKey));
    if (modFnPre !== undefined) {
      const subArgs = (e.inst?.call?.dictArgs ?? []).map(subTy);
      const pEnv = new Map<string, TypeExpr>();
      modFnPre.typeParams.forEach((tp, i) => {
        if (subArgs[i] !== undefined) pEnv.set(tp.name, subArgs[i]!);
      });
      callArgExpectedTys = modFnPre.params
        .filter((p) => !p.isSelf)
        .map((p) => (p.type !== null ? substWithEnv(p.type, pEnv, null, input.query, modFnPre.typeParams, null) : null));
    }
  }
  e.args.forEach((a, idx) => scanExpr(ctx, a.value, item, callArgExpectedTys?.[idx] ?? null));

  // 检测外部线程接入钩子
  if (e.callee.kind === "IdentExpr" && e.callee.name === "jenny_rt_thread_enter") {
    ctx.usage.hasThreadEnter = true;
  }

  // 1. 自由函数调用（优先前端身份键 declKey；无 declKey 的合成单模块 AST 仅限当前模块身份键，绝不跨模块回落裸名）
  const callerModKey = item.iterExpansionCallerModKey ?? (item.decl.kind === "FnDecl" ? (ctx.fnModKeys.get(item.decl) ?? ctx.headKey) : "__entry__");
  const fromCrossModIter = item.iterExpansionCallerModKey !== undefined;
  if (e.callee.kind === "IdentExpr") {
    const curModKey = item.decl.kind === "FnDecl" ? (ctx.fnModKeys.get(item.decl) ?? ctx.headKey) : ctx.headKey;
    const fnKey = e.callee.declKey !== undefined
      ? unameOfKey(e.callee.declKey)
      : unameOfKey(declKeyOfDecl(curModKey, e.callee.name));
    const targetFn = ctx.fnDecls.get(fnKey);
    if (targetFn !== undefined && !targetFn.isIter && targetFn.body !== null) {
      const rawArgs = e.inst?.call?.dictArgs ?? [];
      const subArgs = rawArgs.map(subTy);
      if (targetFn.typeParams.length === subArgs.length) {
        enqueueFn(ctx, targetFn, subArgs, item.depth + 1, item.chain, { callerModKey, fromCrossModIter });
      } else if (targetFn.typeParams.length > 0 && subArgs.length === 0) {
        throw new LowerUnsupportedError("MONO_UNRESOLVED_TYPE_PARAM", `泛型函数 \`${targetFn.name}\` 调用缺少单态化类型实参`, e.span);
      }
    }
  }

  // 2. 方法 / 关联函数 / 模块限定自由函数调用
  if (e.callee.kind === "FieldExpr") {
    if (e.callee.declKey !== undefined) {
      const modFn = ctx.fnDecls.get(unameOfKey(e.callee.declKey));
      if (modFn !== undefined && !modFn.isIter && modFn.body !== null) {
        const subArgs = (e.inst?.call?.dictArgs ?? []).map(subTy);
        if (modFn.typeParams.length === subArgs.length) {
          enqueueFn(ctx, modFn, subArgs, item.depth + 1, item.chain, { callerModKey, fromCrossModIter });
        } else if (modFn.typeParams.length > 0 && subArgs.length === 0) {
          throw new LowerUnsupportedError("MONO_UNRESOLVED_TYPE_PARAM", `泛型函数 \`${modFn.name}\` 调用缺少单态化类型实参`, e.span);
        }
        return;
      }
    }
    const mName = e.callee.name;
    let recvRaw = e.inst?.call?.recvTy ?? e.callee.target.ty ?? null;
    // 外部 .jni 蓝图契约 AST 未必挂 .ty（架构指南 §5 坑 4）：支持 result.m() 与 self.m()
    if (recvRaw === null) {
      if (e.callee.target.kind === "ResultExpr" && item.decl.kind === "FnDecl" && item.decl.ret !== null) {
        recvRaw = item.decl.ret.type;
      } else if (e.callee.target.kind === "SelfExpr" && item.selfType !== null) {
        recvRaw = item.selfType;
      }
    }
    const recvConcreteRaw = recvRaw !== null ? subTy(recvRaw) : null;
    const isRefOwnBuiltin = (r: TypeExpr, mn: string): boolean => {
      if (r.kind !== "TypeRef") return false;
      if (mn === "fmt_debug") return r.ctor !== "heap";
      if (r.ctor === "arena") return ["get", "get_mut", "get_opt", "set", "len", "at", "eq", "clone"].includes(mn);
      if (r.ctor === "handle") return ["get", "get_mut", "weak", "is_borrowed", "eq", "clone"].includes(mn);
      if (r.ctor === "gc") return ["weak", "downgrade", "upgrade", "is_alive", "eq", "hash", "clone"].includes(mn);
      return false;
    };
    const recvConcrete =
      recvConcreteRaw !== null &&
      recvConcreteRaw.kind === "TypeRef" &&
      (recvConcreteRaw.ctor === "heap" || recvConcreteRaw.ctor === "gc" || recvConcreteRaw.ctor === "borrow" || recvConcreteRaw.ctor === "arena") &&
      !isRefOwnBuiltin(recvConcreteRaw, mName)
        ? subTy(recvConcreteRaw.inner)
        : recvConcreteRaw;
    const explicitImplArgs = e.inst?.call?.implArgs ?? [];
    const subImplArgs = explicitImplArgs.map(subTy);
    // 关闭 D407（设计卡 FC-1）：经中立层唯一 resolveStaticTypePathHead 展开静态类型路径头（支持单段别名、多级别名、具体泛型别名与模块限定别名）
    const staticHeadInfo = recvConcrete === null ? extractStaticTypePathWithKey(e.callee.target) : null;
    const resolvedStaticHead =
      staticHeadInfo !== null
        ? resolveStaticTypePathHead(
            staticHeadInfo.path,
            staticHeadInfo.declKey,
            subImplArgs,
            e.callee.target.span,
            input.typeAliases ?? new Map(),
            subTySpeculative,
          )
        : null;
    const annotatedImpl = recvConcrete === null && e.inst?.call?.implId !== undefined
      ? ctx.implById.get(e.inst.call.implId)
      : undefined;
    const annotatedStaticHost: TypeExpr | null = annotatedImpl !== undefined
      ? (() => {
          const rawT = input.typeAliases !== undefined
            ? resolveImplTargetType(annotatedImpl, input.typeAliases)
            : (annotatedImpl.forType ?? annotatedImpl.target);
          const instT = annotatedImpl.typeParams.length > 0 && subImplArgs.length >= annotatedImpl.typeParams.length
            ? substTypeParamsStatic(rawT, annotatedImpl.typeParams, subImplArgs)
            : rawT;
          return subTy(instT);
        })()
      : null;
    const effectiveStaticHead = annotatedStaticHost ?? resolvedStaticHead;
    const ownerKey = recvConcrete !== null
      ? monoHeadKey(ctx, recvConcrete)
      : effectiveStaticHead !== null
        ? monoHeadKey(ctx, effectiveStaticHead)
        : null;

    // 对静态关联函数调用（如 `Cnt.new()` / `A.mk()` / `m.AliasS.mk()` / `BoxI.mk(5)` / `isize.mk(10)`），使用展开后的具体目标类型作为 selfType，
    // 确保单态化函数表与发射端 tryFindMonoMethod 键一致，且内建具体标量上的 Self 签名可正确代换
    const isConcreteBuiltinStaticHost =
      ownerKey !== null &&
      (BASE_BUILTIN_INDEX.decls.structs[ownerKey]?.typeParams.length === 0 ||
        BASE_BUILTIN_INDEX.decls.enums[ownerKey]?.typeParams.length === 0);
    const effectiveSelfTy: TypeExpr | null = recvConcrete !== null
      ? recvConcrete
      : effectiveStaticHead !== null &&
          ownerKey !== null &&
          (input.query.structs.has(ownerKey) ||
            input.query.enums.has(ownerKey) ||
            ctx.errorDecls.has(ownerKey) ||
            isConcreteBuiltinStaticHost)
        ? effectiveStaticHead
        : null;
    if (ownerKey !== null && ctx.errorDecls.has(ownerKey)) {
      ctx.reachableErrors.add(ownerKey);
    }

    if (recvConcrete !== null) {
      if (mName === "hash") recordDerivedTrait(ctx, "Hash", recvConcrete, item.depth, item.chain);
      if (mName === "eq") recordDerivedTrait(ctx, "Eq", recvConcrete, item.depth, item.chain);
      if (mName === "cmp") recordDerivedTrait(ctx, "Ord", recvConcrete);
      if (mName === "clone") recordDerivedTrait(ctx, "Clone", recvConcrete);
      if (mName === "default") recordDerivedTrait(ctx, "Default", recvConcrete);
      if (mName === "to_string") {
        recordVTable(ctx, STRBUF_TYPE_EXPR, FMT_WRITE_TARGET, item.depth, item.chain);
        enqueueFmtTraitImpls(ctx, recvConcrete, "Display", item.depth, item.chain, new Set());
      } else if (mName === "fmt_display") {
        enqueueFmtTraitImpls(ctx, recvConcrete, "Display", item.depth, item.chain, new Set());
      } else if (mName === "fmt_debug") {
        enqueueFmtTraitImpls(ctx, recvConcrete, "Debug", item.depth, item.chain, new Set());
      } else if (mName === "write_char") {
        enqueueFmtTraitImpls(ctx, recvConcrete, "FmtWrite", item.depth, item.chain, new Set());
      }
    } else if (mName === "default" && resolvedStaticHead !== null) {
      // 关闭 D442：类型集泛型体内 `T.default()` 经 subTy 展开为具体类型后须同步登记派生 Default
      recordDerivedTrait(ctx, "Default", effectiveSelfTy ?? resolvedStaticHead);
    }

    if (ownerKey !== null) {
      const callInst = e.inst?.call;
      const dictArgs = (callInst?.dictArgs ?? []).map(subTy);
      const enqueueInhEntry = (
        inh: { readonly impl: ImplDecl; readonly modKey: string; readonly fn: FnDecl },
        candOwnerKey: string,
        candSelfTy: TypeExpr | null,
      ): { readonly ok: boolean; readonly inst: MonoFnInst | null } => {
        if (inh.fn.body === null) return { ok: false, inst: null };
        const implEnv = bindImplTypeParams(ctx, inh.impl, candSelfTy, explicitImplArgs, subTy);
        let inst: MonoFnInst | null = null;
        if (inh.fn.typeParams.length === dictArgs.length) {
          const ik = enqueueFn(ctx, inh.fn, dictArgs, item.depth + 1, item.chain, {
            kind: "method",
            ownerTypeKey: candOwnerKey,
            traitKey: null,
            traitDeclKey: null,
            implModKey: inh.modKey,
            selfType: candSelfTy,
            extraEnv: implEnv,
            implDecl: inh.impl,
            callerModKey,
            fromCrossModIter,
          });
          inst = ctx.fnMap.get(ik) ?? null;
        }
        return { ok: true, inst };
      };
      const enqueueForTraitHit = (
        hit: MonoTraitImplEntry,
        candOwnerKey: string,
        candSelfTy: TypeExpr | null,
      ): boolean => {
        // R2p：直接读取统一只读表 providerTable 的已结算槽位（own / inherent / default；命中 reported 失败关闭）
        const pEntry = entryForImplDecl(ctx.providerTable, hit.impl, hit.modKey);
        if (pEntry?.status === "reported") {
          throw new LowerUnsupportedError(
            "REPORTED_IMPL",
            `trait 方法 \`${candOwnerKey}.${mName}\` 命中已被静态检查拒绝的 impl（${pEntry.reportedReason ?? "reported"}）`,
            e.span,
          );
        }
        const pSlot = pEntry?.slots.get(mName);
        if (pSlot === undefined || pSlot.providerFn === null) return false;
        const slotFn = ctx.providerTable.runtime.fnByKey.get(pSlot.providerFn);
        if (slotFn === undefined || slotFn.body === null) return false;
        if (pSlot.kind === "own") {
          const implEnv = bindImplTypeParams(ctx, hit.impl, candSelfTy, explicitImplArgs, subTy);
          if (slotFn.typeParams.length === dictArgs.length) {
            enqueueFn(ctx, slotFn, dictArgs, item.depth + 1, item.chain, {
              kind: "method",
              ownerTypeKey: candOwnerKey,
              traitKey: hit.traitKey,
              traitDeclKey: hit.traitDeclKey,
              implModKey: hit.modKey,
              selfType: candSelfTy,
              extraEnv: implEnv,
              implDecl: hit.impl,
              callerModKey,
              fromCrossModIter,
              providerFn: pSlot.providerFn,
            });
          }
          return true;
        }
        if (pSlot.kind === "inherent" && pSlot.inherentImplKey !== undefined) {
          const inhImpl = ctx.providerTable.runtime.implByKey.get(pSlot.inherentImplKey);
          const inhEntry = ctx.providerTable.byImpl.get(pSlot.inherentImplKey);
          if (inhImpl === undefined || inhEntry === undefined) return false;
          const res = enqueueInhEntry({ impl: inhImpl, modKey: inhEntry.modKey, fn: slotFn }, candOwnerKey, candSelfTy);
          if (res.inst !== null && candSelfTy !== null) {
            try {
              const sk = serializeConcreteKey(candSelfTy, input.query, input.typeAliases);
              ctx.coveredTraitMethods.set(`${hit.traitDeclKey}|${sk}|${mName}`, res.inst);
              ctx.coveredTraitMethods.set(`${hit.traitKey}|${sk}|${mName}`, res.inst);
            } catch {
              // 非具体类型键略过缓存
            }
          }
          return res.ok;
        }
        if (pSlot.kind === "default") {
          const implEnv = bindImplTypeParams(ctx, hit.impl, candSelfTy, explicitImplArgs, subTy);
          if (slotFn.typeParams.length === dictArgs.length) {
            enqueueFn(ctx, slotFn, dictArgs, item.depth + 1, item.chain, {
              kind: "trait_default",
              ownerTypeKey: candOwnerKey,
              traitKey: hit.traitKey,
              traitDeclKey: hit.traitDeclKey,
              implModKey: hit.modKey,
              selfType: candSelfTy,
              extraEnv: implEnv,
              implDecl: hit.impl,
              callerModKey,
              fromCrossModIter,
              providerFn: pSlot.providerFn,
            });
          }
          return true;
        }
        return false;
      };
      const tryEnqueueForOwner = (candOwnerKey: string, candSelfTy: TypeExpr | null): boolean => {
        const inhAll = [
          ...(ctx.inherentMethods.get(`${candOwnerKey}.${mName}`) ?? []),
          ...(candOwnerKey !== "*" ? (ctx.inherentMethods.get(`*.${mName}`) ?? []) : []),
        ];
        // 1) 检查器明确解析为固有 impl 调用（traitDeclKey === null）：仅搜固有 impl
        if (callInst?.traitDeclKey === null) {
          const byMod =
            callInst.implModKey !== undefined && callInst.implModKey !== ""
              ? inhAll.filter((h) => h.modKey === callInst.implModKey)
              : [];
          const inh = pickMatchingImpl(ctx, byMod.length > 0 ? byMod : inhAll, candSelfTy, true);
          return inh !== undefined && enqueueInhEntry(inh, candOwnerKey, candSelfTy).ok;
        }
        // 2) 检查器明确解析为 Trait impl / 泛型约束 / 抽象 Self / 静态关联调用（traitDeclKey 非空）：按统一只读表槽位解析
        if (callInst?.traitDeclKey !== undefined) {
          const tk = callInst.traitDeclKey;
          const list = ctx.traitImplsByDeclKey.get(tk) ?? ctx.traitImpls.get(tk) ?? [];
          const ownerHits = list.filter((x) => x.targetKey === candOwnerKey || x.targetKey === "*");
          const byMod =
            callInst.implModKey !== undefined && callInst.implModKey !== ""
              ? ownerHits.filter((x) => x.modKey === callInst.implModKey)
              : [];
          const hit = pickMatchingImpl(ctx, byMod.length > 0 ? byMod : ownerHits, candSelfTy, true);
          if (hit !== undefined && enqueueForTraitHit(hit, candOwnerKey, candSelfTy)) return true;
          // 约束超 trait 方法调用：沿 supertrait 链查找
          for (const sup of ctx.traitSuperMap.get(tk) ?? []) {
            const sList = ctx.traitImplsByDeclKey.get(sup) ?? ctx.traitImpls.get(sup) ?? [];
            const sHit = pickMatchingImpl(ctx, sList.filter((x) => x.targetKey === candOwnerKey || x.targetKey === "*"), candSelfTy, true);
            if (sHit !== undefined && enqueueForTraitHit(sHit, candOwnerKey, candSelfTy)) return true;
          }
          return false;
        }
        // 3) 无 callInst 提示（如未注解的 .jni 契约表达式）：统一经 selectMethod 查询执行视图
        if (candSelfTy !== null) {
          const sel = selectMethod(ctx.providerTable, candSelfTy, mName, { modKey: callerModKey }, { view: "exec" });
          if (sel.kind === "reported") {
            throw new LowerUnsupportedError(
              "REPORTED_IMPL",
              `方法 \`${candOwnerKey}.${mName}\` 命中已被静态检查拒绝的 impl（${sel.entry.reportedReason ?? "reported"}）`,
              e.span,
            );
          }
          if (sel.kind === "ok" && sel.slot.providerFn !== null) {
            const effImplKey =
              sel.slot.kind === "inherent" && sel.slot.inherentImplKey !== undefined
                ? sel.slot.inherentImplKey
                : sel.entry.implKey;
            const effImpl = ctx.providerTable.runtime.implByKey.get(effImplKey);
            const effEntry = ctx.providerTable.byImpl.get(effImplKey);
            if (effImpl !== undefined && effEntry !== undefined && sel.fn.body !== null) {
              if (effEntry.traitDeclKey === null) {
                return enqueueInhEntry({ impl: effImpl, modKey: effEntry.modKey, fn: sel.fn }, candOwnerKey, candSelfTy).ok;
              }
              const implEnv = bindImplTypeParams(ctx, effImpl, candSelfTy, explicitImplArgs, subTy);
              if (sel.fn.typeParams.length === dictArgs.length) {
                enqueueFn(ctx, sel.fn, dictArgs, item.depth + 1, item.chain, {
                  kind: sel.slot.kind === "default" ? "trait_default" : "method",
                  ownerTypeKey: candOwnerKey,
                  traitKey: nomName(effImpl.target),
                  traitDeclKey: effEntry.traitDeclKey,
                  implModKey: effEntry.modKey,
                  selfType: candSelfTy,
                  extraEnv: implEnv,
                  implDecl: effImpl,
                  callerModKey,
                  fromCrossModIter,
                  providerFn: sel.slot.providerFn,
                });
              }
              return true;
            }
          }
        }
        return false;
      };
      const foundDirect = tryEnqueueForOwner(ownerKey, effectiveSelfTy);
      // 设计卡 FC-10（P-38）：mut []T 未命中专属方法时单向回退查找 impl [Trait for] []T 只读切片方法
      if (!foundDirect && effectiveSelfTy !== null && effectiveSelfTy.kind === "TypeSlice" && effectiveSelfTy.mutable) {
        const roSliceTy: TypeExpr = { kind: "TypeSlice", elem: effectiveSelfTy.elem, span: effectiveSelfTy.span };
        tryEnqueueForOwner(monoHeadKey(ctx, roSliceTy), roSliceTy);
      }
    }
  }
}

/** 阶段 3c：ConstructExpr 结构体/枚举/错误记录与数组构造扫描（含省略字段默认表达式期望类型下推） */
function scanConstructExpr(
  ctx: MonoCtx,
  e: Extract<Expr, { kind: "ConstructExpr" }>,
  item: WorkItem,
  expectedTy: TypeExpr | null | undefined,
  subTy: (t: TypeExpr) => TypeExpr,
): void {
  const input = ctx.input;
  let resolvedRecordTy: TypeExpr | null = null;
  if (e.head.kind === "RecordHead") {
    const ctorArgs = (e.inst?.ctor ?? []).map(subTy);
    const baseTy: TypeName = ctorArgs.length > 0 && lastTypeArgs(e.head.type).length === 0
      ? {
          ...e.head.type,
          segArgs: [
            ...e.head.type.segArgs.slice(0, -1),
            ctorArgs,
          ],
        }
      : e.head.type;
    const isEnumOrErrVariantHead =
      e.head.type.path.length >= 2 &&
      e.head.type.declSegs !== undefined &&
      e.head.type.declSegs < e.head.type.path.length;
    const rawConcrete = subTy(
      e.ty !== undefined && (lastTypeArgs(baseTy).length === 0 || isEnumOrErrVariantHead) ? e.ty : baseTy,
    );
    resolvedRecordTy = refineExpectedNominal(input, rawConcrete, expectedTy);
    recordTypeInstance(ctx, resolvedRecordTy, new Set());
  } else if (e.head.kind === "ArrayHead") {
    scanExpr(ctx, e.head.len, item);
    recordTypeInstance(ctx, subTy(e.head.elem), new Set());
  }
  if (e.init.kind === "FieldInits") {
    // 扫描结构体 / 枚举记录变体 / 错误记录变体的显式字段与省略字段默认表达式（含 P1-C 字段期望类型下推）
    if (e.head.kind === "RecordHead") {
      const provided = new Set(e.init.items.map((fi) => fi.name));
      const resConcrete = resolvedRecordTy ?? (e.ty !== undefined ? refineExpectedNominal(input, subTy(e.ty), expectedTy) : null);
      const targetName = resConcrete?.kind === "TypeName" ? nomName(resConcrete) : nomName(e.head.type);
      const targetArgs = resConcrete?.kind === "TypeName" ? lastTypeArgs(resConcrete) : [];
      const stDecl = input.query.structs.get(targetName);
      const fieldExpMap = new Map<string, TypeExpr>();
      if (stDecl !== undefined) {
        const defEnv = new Map<string, TypeExpr>();
        stDecl.typeParams.forEach((tp, i) => {
          if (targetArgs[i] !== undefined) defEnv.set(tp.name, targetArgs[i]!);
        });
        for (const m of stDecl.members) {
          if (m.kind === "FieldDecl") {
            fieldExpMap.set(m.name, substWithEnv(m.type, defEnv, resConcrete, input.query, stDecl.typeParams, null));
          }
        }
        for (const fi of e.init.items) scanExpr(ctx, fi.value, item, fieldExpMap.get(fi.name) ?? null);
        const defItem: WorkItem = { ...item, typeEnv: defEnv, typeParams: stDecl.typeParams, selfType: resConcrete };
        for (const m of stDecl.members) {
          if (m.kind === "FieldDecl" && !provided.has(m.name) && m.default !== null) {
            scanExpr(ctx, m.default, defItem, fieldExpMap.get(m.name) ?? null);
          }
        }
      } else {
        const enDecl = input.query.enums.get(targetName);
        if (enDecl !== undefined && e.head.type.path.length >= 2) {
          const vName = e.head.type.path[e.head.type.path.length - 1]!;
          const vDecl = enDecl.variants.find((v) => v.name === vName);
          if (vDecl !== undefined && vDecl.recordPayload !== null) {
            const defEnv = new Map<string, TypeExpr>();
            enDecl.typeParams.forEach((tp, i) => {
              if (targetArgs[i] !== undefined) defEnv.set(tp.name, targetArgs[i]!);
            });
            for (const rf of vDecl.recordPayload) {
              fieldExpMap.set(rf.name, substWithEnv(rf.type, defEnv, resConcrete, input.query, enDecl.typeParams, null));
            }
            for (const fi of e.init.items) scanExpr(ctx, fi.value, item, fieldExpMap.get(fi.name) ?? null);
            const defItem: WorkItem = { ...item, typeEnv: defEnv, typeParams: enDecl.typeParams, selfType: resConcrete };
            for (const rf of vDecl.recordPayload) {
              if (!provided.has(rf.name) && rf.default !== null) {
                scanExpr(ctx, rf.default, defItem, fieldExpMap.get(rf.name) ?? null);
              }
            }
          } else {
            for (const fi of e.init.items) scanExpr(ctx, fi.value, item);
          }
        } else {
          for (const fi of e.init.items) scanExpr(ctx, fi.value, item);
          let errOwnerName: string | null = ctx.errorDecls.has(targetName) ? targetName : null;
          if (errOwnerName === null && e.head.type.path.length >= 2) {
            const ownerPath = e.head.type.path.slice(0, -1);
            const ownerDeclKey =
              e.head.type.declKey !== undefined && e.head.type.declSegs === ownerPath.length
                ? e.head.type.declKey
                : undefined;
            const resolvedErrOwner = resolveStaticTypePathHead(
              ownerPath,
              ownerDeclKey,
              [],
              e.head.type.span,
              input.typeAliases ?? new Map(),
            );
            if (resolvedErrOwner.kind === "TypeName") {
              const rn = nomName(resolvedErrOwner);
              const rShort = resolvedErrOwner.path[resolvedErrOwner.path.length - 1] ?? "";
              if (ctx.errorDecls.has(rn)) errOwnerName = rn;
              else if (ctx.errorDecls.has(rShort)) errOwnerName = rShort;
            }
            if (errOwnerName === null && ctx.errorDecls.has(e.head.type.path[e.head.type.path.length - 2]!)) {
              errOwnerName = e.head.type.path[e.head.type.path.length - 2]!;
            }
          }
          if (errOwnerName !== null && e.head.type.path.length >= 2) {
            ctx.reachableErrors.add(errOwnerName);
            const errEntry = ctx.errorDecls.get(errOwnerName)!;
            const vName = e.head.type.path[e.head.type.path.length - 1]!;
            const vDecl = errEntry.decl.variants.find((v) => v.name === vName);
            if (vDecl !== undefined && vDecl.recordPayload !== null) {
              const defItem: WorkItem = { ...item, typeEnv: new Map(), typeParams: [], selfType: null };
              for (const rf of vDecl.recordPayload) {
                if (!provided.has(rf.name) && rf.default !== null) {
                  scanExpr(ctx, rf.default, defItem);
                }
              }
            }
          }
        }
      }
    } else {
      for (const fi of e.init.items) scanExpr(ctx, fi.value, item);
    }
  } else if (e.init.kind === "PosInits") {
    for (const it of e.init.items) scanExpr(ctx, it, item);
  } else {
    scanExpr(ctx, e.init.value, item);
  }
}

/** 阶段 3d：29 类 Expr 单态化扫描主分派 */
function scanExpr(ctx: MonoCtx, e: Expr, item: WorkItem, expectedTy?: TypeExpr | null): void {
  const input = ctx.input;
  const subTy = (t: TypeExpr): TypeExpr =>
    substWithEnv(t, item.typeEnv, item.selfType, input.query, item.typeParams, item.traitKey);
  // 试探性表达式静态路径头展开（如 `f64.NAN.is_nan()` 可能是标量常量而非关联类型投影）：未命中关联绑定时保留原节点，不误报 ASSOC_PROJ_UNRESOLVED
  const subTySpeculative = (t: TypeExpr): TypeExpr =>
    substWithEnv(t, item.typeEnv, item.selfType, input.query, item.typeParams, item.traitKey, false);

  // 收集节点类型与隐式擦除转换（ToDyn / ToHeapDyn）
  if (e.ty !== undefined) {
    let concreteTy = subTy(e.ty);
    if (e.kind === "ConstructExpr" || e.kind === "FieldExpr") {
      concreteTy = refineExpectedNominal(input, concreteTy, expectedTy);
    }
    recordTypeInstance(ctx, concreteTy, new Set());
  }
  for (const c of e.coerce ?? []) {
    if (c.kind === "ToDyn" || c.kind === "ToHeapDyn") {
      let eraseConcrete = subTy(c.eraseTy);
      // ToHeapDyn 与 gc/heap/borrow/arena → dyn 的 eraseTy 保留外层引用包装；虚表描述的是载荷的具体对象类型 T
      // P-06 v2.2：擦除到 dyn Debug 时，gc/borrow/arena 必须保留外层引用形态以输出不透明摘要（不解引用），仅 heap T 透明下钻至 T
      const isDebugErase = nomName(c.trait) === "Debug";
      if (
        eraseConcrete.kind === "TypeRef" &&
        (isDebugErase
          ? eraseConcrete.ctor === "heap"
          : (eraseConcrete.ctor === "heap" || eraseConcrete.ctor === "gc" || eraseConcrete.ctor === "borrow" || eraseConcrete.ctor === "arena"))
      ) {
        eraseConcrete = eraseConcrete.inner;
      }
      recordVTable(ctx, eraseConcrete, c.trait, item.depth, item.chain);
    }
  }

  switch (e.kind) {
    case "LiteralExpr":
    case "SelfExpr":
    case "ResultExpr":
    case "NullExpr":
    case "ErrorExpr":
      return;

    case "InterpStringExpr": {
      if (e.slots.length > 0) {
        recordVTable(ctx, STRBUF_TYPE_EXPR, FMT_WRITE_TARGET, item.depth, item.chain);
        for (const slot of e.slots) {
          scanExpr(ctx, slot, item);
          if (slot.ty !== undefined) {
            enqueueFmtTraitImpls(ctx, subTy(slot.ty), "Display", item.depth, item.chain, new Set());
          }
        }
      }
      return;
    }

    case "IdentExpr": {
      if (e.name === "jenny_rt_thread_enter") ctx.usage.hasThreadEnter = true;
      // 函数名作为一等值传递（只认前端身份键 declKey，不回落裸名；缺 dictArgs 时经 inferFnValueTypeArgs 反推）
      if (e.declKey !== undefined) {
        const valFn = ctx.fnDecls.get(unameOfKey(e.declKey));
        const concreteFnTy = e.ty !== undefined ? subTy(e.ty) : null;
        if (valFn !== undefined && valFn.body !== null && concreteFnTy?.kind === "TypeFn") {
          const rawArgs = e.inst?.call?.dictArgs ?? [];
          let subArgs: readonly TypeExpr[] = rawArgs.map(subTy);
          if (valFn.typeParams.length !== subArgs.length) {
            const inferred = inferFnValueTypeArgs(valFn, concreteFnTy);
            if (inferred !== null) subArgs = inferred;
          }
          if (valFn.typeParams.length === subArgs.length) {
            const callerModKey = item.decl.kind === "FnDecl" ? (ctx.fnModKeys.get(item.decl) ?? ctx.headKey) : "__entry__";
            enqueueFn(ctx, valFn, subArgs, item.depth + 1, item.chain, { callerModKey });
          }
        }
      }
      return;
    }

    case "OldExpr":
    case "PropagateExpr":
      scanExpr(ctx, e.inner, item);
      return;

    case "OwnExpr":
      scanExpr(ctx, e.inner, item, expectedTy);
      return;

    case "UnaryExpr": {
      scanExpr(ctx, e.operand, item);
      if (e.op === "-" || e.op === "~") {
        const opRecv = e.inst?.opCall?.recvTy ?? e.operand.ty;
        if (opRecv !== undefined && opRecv !== null) {
          const opCallerMk = item.decl.kind === "FnDecl" ? (ctx.fnModKeys.get(item.decl) ?? ctx.headKey) : ctx.headKey;
          resolveAndEnqueueOperator(ctx, subTy(opRecv), e.op, 1, item.depth, item.chain, e.inst?.opCall, opCallerMk);
        }
      }
      return;
    }

    case "BinaryExpr": {
      scanExpr(ctx, e.left, item);
      scanExpr(ctx, e.right, item);
      const opCallerMk = item.decl.kind === "FnDecl" ? (ctx.fnModKeys.get(item.decl) ?? ctx.headKey) : ctx.headKey;
      if (e.op === "==" || e.op === "!=") {
        const eqRecv = e.inst?.opCall?.recvTy ?? (e.left.kind !== "NullExpr" ? e.left.ty : e.right.ty);
        if (eqRecv !== undefined && eqRecv !== null) {
          const concreteEq = subTy(eqRecv);
          resolveAndEnqueueOperator(ctx, concreteEq, "==", 2, item.depth, item.chain, e.inst?.opCall);
          recordDerivedTrait(ctx, "Eq", concreteEq, item.depth, item.chain);
        }
      } else if (e.op === "<" || e.op === "<=" || e.op === ">" || e.op === ">=") {
        if (e.left.ty !== undefined) {
          recordDerivedTrait(ctx, "Ord", subTy(e.left.ty), item.depth, item.chain);
        }
      } else if (["+", "-", "*", "/", "%", "&", "|", "^", "<<", ">>"].includes(e.op)) {
        const binRecv = e.inst?.opCall?.recvTy ?? e.left.ty;
        if (binRecv !== undefined && binRecv !== null) {
          resolveAndEnqueueOperator(ctx, subTy(binRecv), e.op, 2, item.depth, item.chain, e.inst?.opCall, opCallerMk);
        }
      }
      return;
    }

    case "IsTestExpr": {
      scanExpr(ctx, e.target, item);
      // dyn 向下转型 `if d is Concrete(b)`：若模式指向具体类型且被测为 dyn，确保虚表与布局入表
      if (e.pattern.kind === "PatternVariant" && e.target.ty !== undefined) {
        const tgt = subTy(e.target.ty);
        const dynInner = tgt.kind === "TypeRef" && tgt.inner.kind === "TypeDyn" ? tgt.inner : tgt.kind === "TypeDyn" ? tgt : null;
        if (dynInner !== null) {
          recordVTable(ctx, e.pattern.type, dynInner.target, item.depth, item.chain);
        }
      }
      return;
    }

    case "DivergeExpr":
      if (e.value !== null) scanExpr(ctx, e.value, item);
      return;

    case "CastExpr":
      scanExpr(ctx, e.target, item);
      return;

    case "TypeQueryExpr":
      recordTypeInstance(ctx, subTy(e.targetType), new Set());
      return;

    case "FieldExpr": {
      // 模块限定具名函数作为一等函数值（如 mod.gid，step0_notes P0-7 补触点）
      if (e.declKey !== undefined) {
        const valFn = ctx.fnDecls.get(unameOfKey(e.declKey));
        const concreteFnTy = e.ty !== undefined ? subTy(e.ty) : null;
        if (valFn !== undefined && valFn.body !== null && concreteFnTy?.kind === "TypeFn") {
          const rawArgs = e.inst?.call?.dictArgs ?? [];
          let subArgs: readonly TypeExpr[] = rawArgs.map(subTy);
          if (valFn.typeParams.length !== subArgs.length) {
            const inferred = inferFnValueTypeArgs(valFn, concreteFnTy);
            if (inferred !== null) subArgs = inferred;
          }
          if (valFn.typeParams.length === subArgs.length) {
            const callerModKey = item.decl.kind === "FnDecl" ? (ctx.fnModKeys.get(item.decl) ?? ctx.headKey) : "__entry__";
            enqueueFn(ctx, valFn, subArgs, item.depth + 1, item.chain, { callerModKey });
          }
          return;
        }
      }
      scanExpr(ctx, e.target, item);
      const fieldStaticHead = extractStaticTypePathWithKey(e.target);
      if (fieldStaticHead !== null) {
        const resolvedFieldHead = resolveStaticTypePathHead(
          fieldStaticHead.path,
          fieldStaticHead.declKey,
          [],
          e.target.span,
          input.typeAliases ?? new Map(),
          subTySpeculative,
        );
        if (resolvedFieldHead.kind === "TypeName") {
          const rn = nomName(resolvedFieldHead);
          const rShort = resolvedFieldHead.path[resolvedFieldHead.path.length - 1] ?? "";
          if (ctx.errorDecls.has(rn)) ctx.reachableErrors.add(rn);
          else if (ctx.errorDecls.has(rShort)) ctx.reachableErrors.add(rShort);
        }
      }
      return;
    }
    case "OptChainExpr": {
      scanExpr(ctx, e.target, item);
      const fieldStaticHead = extractStaticTypePathWithKey(e.target);
      if (fieldStaticHead !== null) {
        const resolvedFieldHead = resolveStaticTypePathHead(
          fieldStaticHead.path,
          fieldStaticHead.declKey,
          [],
          e.target.span,
          input.typeAliases ?? new Map(),
          subTySpeculative,
        );
        if (resolvedFieldHead.kind === "TypeName") {
          const rn = nomName(resolvedFieldHead);
          const rShort = resolvedFieldHead.path[resolvedFieldHead.path.length - 1] ?? "";
          if (ctx.errorDecls.has(rn)) ctx.reachableErrors.add(rn);
          else if (ctx.errorDecls.has(rShort)) ctx.reachableErrors.add(rShort);
        }
      }
      return;
    }

    case "IndexExpr": {
      scanExpr(ctx, e.target, item);
      scanExpr(ctx, e.index, item);
      const idxRecv = e.inst?.opCall?.recvTy ?? e.target.ty;
      if (idxRecv !== undefined && idxRecv !== null) {
        const opCallerMk = item.decl.kind === "FnDecl" ? (ctx.fnModKeys.get(item.decl) ?? ctx.headKey) : ctx.headKey;
        resolveAndEnqueueOperator(ctx, subTy(idxRecv), "[]", 2, item.depth, item.chain, e.inst?.opCall, opCallerMk);
      }
      return;
    }

    case "CallExpr":
      resolveCallAndOp(ctx, e, item, subTy, subTySpeculative);
      return;

    case "ConstructExpr":
      scanConstructExpr(ctx, e, item, expectedTy, subTy);
      return;

    case "NewExpr": {
      if (e.head.ctor === "stack") ctx.usage.usesFrameStack = true;
      if (e.head.ctor === "arena") ctx.usage.usesArena = true;
      if (e.head.ctor === "handle") ctx.usage.usesHandle = true;
      if (e.head.ctor === "gc") ctx.usage.usesGc = true;
      if (e.head.ctor === "shared") ctx.usage.hasTlsOrShared = true;
      for (const opt of e.options) {
        scanExpr(ctx, opt.value, item);
      }
      const peeledNew = peelExpectedForValue(input, expectedTy);
      const innerExp = peeledNew?.kind === "TypeRef" ? peeledNew.inner : null;
      scanExpr(ctx, e.operand, item, innerExp);
      // E0345-P49：`new heap <val>` / `new gc <val>` 的节点类型本身已为 `heap dyn Trait` / `gc dyn Trait` 时记录具体擦除虚表
      if (e.ty !== undefined && e.operand.ty !== undefined) {
        const newConcrete = subTy(e.ty);
        if (
          newConcrete.kind === "TypeRef" &&
          (newConcrete.ctor === "heap" || (newConcrete.ctor === "gc" && !newConcrete.params.includes("weak"))) &&
          newConcrete.inner.kind === "TypeDyn"
        ) {
          recordVTable(ctx, subTy(e.operand.ty), newConcrete.inner.target, item.depth, item.chain);
        }
      }
      return;
    }

    case "ArrayLitExpr": {
      const peeledArr = peelExpectedForValue(input, expectedTy);
      const elemExp = peeledArr?.kind === "TypeArray" || peeledArr?.kind === "TypeSlice" ? peeledArr.elem : null;
      for (const x of e.items) scanExpr(ctx, x, item, elemExp);
      return;
    }
    case "TupleExpr": {
      const peeledTup = peelExpectedForValue(input, expectedTy);
      e.items.forEach((x, idx) => scanExpr(ctx, x, item, peeledTup?.kind === "TypeTuple" ? (peeledTup.items[idx] ?? null) : null));
      return;
    }

    case "IfExpr":
      scanExpr(ctx, e.cond, item);
      scanBlock(ctx, e.then, item, expectedTy);
      if (e.elseBranch !== null) {
        if (e.elseBranch.kind === "Block") scanBlock(ctx, e.elseBranch, item, expectedTy);
        else scanExpr(ctx, e.elseBranch, item, expectedTy);
      }
      return;

    case "MatchExpr":
      scanExpr(ctx, e.scrutinee, item);
      for (const arm of e.arms) {
        if (arm.guard !== null) scanExpr(ctx, arm.guard, item);
        if (arm.body.kind === "Block") scanBlock(ctx, arm.body, item, expectedTy);
        else scanExpr(ctx, arm.body, item, expectedTy);
      }
      return;

    case "CatchExpr":
      scanExpr(ctx, e.inner, item);
      if (e.body.kind === "Block") scanBlock(ctx, e.body, item, expectedTy);
      else scanExpr(ctx, e.body, item, expectedTy);
      return;

    case "ClosureExpr":
      for (const cap of e.captures) {
        if (cap.init !== null) scanExpr(ctx, cap.init, item);
      }
      for (const p of e.params) {
        if (p.type !== null) recordTypeInstance(ctx, subTy(p.type), new Set());
      }
      if (e.ret !== null) recordTypeInstance(ctx, subTy(e.ret.type), new Set());
      if (e.body.kind === "Block") scanBlock(ctx, e.body, item);
      else scanExpr(ctx, e.body, item);
      return;

    case "AwaitExpr":
      ctx.usage.hasAsyncOrConcurrency = true;
      scanExpr(ctx, e.inner, item);
      return;

    case "SpinExpr": {
      if (!isRetainedGenericSpinIf(e)) {
        throw new LowerUnsupportedError("MONO_UNSUPPORTED_EXPR", `单态化不支持未求值 \`@spin ${e.form}\` 表达式`, e.span);
      }
      // S3-Spin-2（设计卡 FC-8 / step0_notes #6）：在当前具体 typeEnv 下折叠泛型谓词，仅扫描选中分支并跳过 e.cond
      const condVal = evalSpinGenericCond(e.cond!, item.typeEnv, ctx.input.predIndex);
      if (condVal === null) {
        throw new LowerUnsupportedError("SPIN_PRED_UNRESOLVED", `单态化无法在当前类型环境下求值 \`@spin if\` 泛型谓词`, e.span);
      }
      if (condVal) {
        scanBlock(ctx, e.then, item, expectedTy);
      } else if (e.elseBranch !== null) {
        if (e.elseBranch.kind === "Block") scanBlock(ctx, e.elseBranch, item, expectedTy);
        else scanExpr(ctx, e.elseBranch, item, expectedTy);
      }
      return;
    }

    case "ConstBlockExpr": {
      if (e.constVal === undefined) {
        throw new LowerUnsupportedError("MONO_UNSUPPORTED_EXPR", "单态化遇到未折叠的 `const { ... }` 表达式（缺少 constVal）", e.span);
      }
      const resTy = e.ty ?? expectedTy ?? null;
      if (resTy !== null) recordTypeInstance(ctx, subTy(resTy), new Set());
      return;
    }
  }
}

/** 阶段 3e：17 类 Stmt 单态化扫描 */
function scanStmt(ctx: MonoCtx, s: Stmt, item: WorkItem): void {
  const input = ctx.input;
  const subTy = (t: TypeExpr): TypeExpr =>
    substWithEnv(t, item.typeEnv, item.selfType, input.query, item.typeParams, item.traitKey);
  switch (s.kind) {
    case "AnnotatedStmt":
      scanStmt(ctx, s.stmt, item);
      return;
    case "ValStmt":
    case "VarStmt": {
      const annTy = s.typeAnn !== null ? subTy(s.typeAnn) : null;
      if (annTy !== null) recordTypeInstance(ctx, annTy, new Set());
      scanExpr(ctx, s.value, item, annTy);
      return;
    }
    case "AssignStmt": {
      for (const seg of s.target.path) {
        if (seg.kind === "index") scanExpr(ctx, seg.index, item);
      }
      scanExpr(ctx, s.value, item);
      // D405：用户 `[]=` 与只读 self 复合赋值 `op=` 入队单态化（优先消费检查器 s.inst.opCall.recvTy）
      if (s.inst?.opCall?.recvTy !== undefined && s.inst.opCall.recvTy !== null) {
        const opRecv = subTy(s.inst.opCall.recvTy);
        const opCallerMk = item.decl.kind === "FnDecl" ? (ctx.fnModKeys.get(item.decl) ?? ctx.headKey) : ctx.headKey;
        if (s.op === "=" && s.target.path.length > 0 && s.target.path[s.target.path.length - 1]!.kind === "index") {
          resolveAndEnqueueOperator(ctx, opRecv, "[]=", 3, item.depth, item.chain, s.inst.opCall, opCallerMk);
        } else if (s.op !== "=") {
          resolveAndEnqueueOperator(ctx, opRecv, s.op.slice(0, -1), 2, item.depth, item.chain, s.inst.opCall, opCallerMk);
        }
      }
      return;
    }
    case "GuardStmt":
      scanExpr(ctx, s.cond, item);
      scanBlock(ctx, s.elseBlock, item);
      return;
    case "WhileStmt":
      scanExpr(ctx, s.cond, item);
      scanBlock(ctx, s.body, item);
      return;
    case "ForStmt": {
      scanExpr(ctx, s.iter, item);
      if (s.iterFn !== undefined && (s.iterFn.kind === "user_free" || s.iterFn.kind === "user_method")) {
        const resolved = resolveUserIterFnDecl(ctx.input.files, s.iterFn);
        const curIterDepth = (item.iterDepth ?? 0) + 1;
        if (resolved !== null && resolved.fn.body !== null && curIterDepth <= MAX_ITER_INLINE_DEPTH) {
          const { typeParamMap, selfTy } = buildIterSubstMaps(resolved, s.iterFn, subTy);
          const iterModKey = modKeyIn(resolved.file, ctx.headKey);
          const callerModKey =
            item.iterExpansionCallerModKey ??
            (item.decl.kind === "FnDecl" ? (ctx.fnModKeys.get(item.decl) ?? ctx.headKey) : ctx.headKey);
          const isCrossMod = callerModKey !== iterModKey;
          if (isCrossMod) {
            let deps = ctx.iterCrossModDeps.get(callerModKey);
            if (deps === undefined) {
              deps = new Set<string>();
              ctx.iterCrossModDeps.set(callerModKey, deps);
            }
            deps.add(iterModKey);
          }
          const iterTps: TypeParam[] = [
            ...(resolved.implDecl?.typeParams ?? []),
            ...resolved.fn.typeParams,
          ];
          const iterSubTy = (t: TypeExpr): TypeExpr =>
            substWithEnv(t, typeParamMap, selfTy, input.query, iterTps, null);
          for (const p of resolved.fn.params) {
            if (p.type !== null) recordTypeInstance(ctx, iterSubTy(p.type), new Set());
          }
          if (resolved.fn.ret !== null) recordTypeInstance(ctx, iterSubTy(resolved.fn.ret.type), new Set());
          const iterItem: WorkItem = {
            kind: resolved.implDecl !== null ? "method" : "fn",
            decl: resolved.fn,
            ownerTypeKey: resolved.implDecl !== null ? monoHeadKey(ctx, resolved.implDecl.forType ?? resolved.implDecl.target) : null,
            traitKey: null,
            selfType: selfTy,
            implDecl: resolved.implDecl,
            typeEnv: typeParamMap,
            typeParams: iterTps,
            typeArgs: [],
            depth: item.depth + 1,
            chain: [...item.chain, `iter:${resolved.fn.name}`],
            ...(isCrossMod ? { iterExpansionCallerModKey: callerModKey } : {}),
            iterDepth: curIterDepth,
          };
          scanBlock(ctx, resolved.fn.body, iterItem);
        }
      }
      scanBlock(ctx, s.body, item);
      return;
    }
    case "ReturnStmt": {
      const retExp = item.decl.kind === "FnDecl" && item.decl.ret !== null ? subTy(item.decl.ret.type) : null;
      if (s.value !== null) scanExpr(ctx, s.value, item, retExp);
      return;
    }
    case "RaiseStmt":
    case "YieldStmt":
      scanExpr(ctx, s.value, item);
      return;
    case "BreakStmt":
    case "ContinueStmt":
      return;
    case "MaskStmt":
    case "UncheckStmt":
      scanBlock(ctx, s.body, item);
      return;
    case "RcheckStmt":
      ctx.usage.usesHandle = true;
      scanBlock(ctx, s.body, item);
      return;
    case "DropStmt":
      scanExpr(ctx, s.target, item);
      return;
    case "ExprStmt":
      scanExpr(ctx, s.expr, item);
      return;
  }
}

function scanBlock(ctx: MonoCtx, block: Block, item: WorkItem, expectedTy?: TypeExpr | null): void {
  for (const s of block.stmts) scanStmt(ctx, s, item);
  if (block.tail !== null) scanExpr(ctx, block.tail, item, expectedTy);
}

/** 阶段 3：主迭代 BFS 工作表展开（严禁递归调用） */
function expandWorklist(ctx: MonoCtx): void {
  const input = ctx.input;
  let head = 0;
  while (head < ctx.queue.length) {
    const item = ctx.queue[head++]!;
    if (item.decl.kind === "FnDecl") {
      const subTy = (t: TypeExpr): TypeExpr =>
        substWithEnv(t, item.typeEnv, item.selfType, input.query, item.typeParams, item.traitKey);
      for (const p of item.decl.params) {
        if (p.type !== null) recordTypeInstance(ctx, subTy(p.type), new Set());
      }
      if (item.decl.ret !== null) {
        recordTypeInstance(ctx, subTy(item.decl.ret.type), new Set());
        if (item.decl.ret.error?.kind === "ErrorSingle") ctx.reachableErrors.add(nomName(item.decl.ret.error.target));
        else if (item.decl.ret.error?.kind === "ErrorUnion") {
          for (const et of item.decl.ret.error.targets) ctx.reachableErrors.add(nomName(et));
        }
      }
      // 设计卡 FC-5 / FC-16（D443 + D464）：统一经中立层 lookupFnBlueprintDecl + resolveEffectiveFnContracts 扫描全部有效契约（含继承 Trait 契约）
      const bpDecl = input.blueprintContracts !== undefined
        ? lookupFnBlueprintDecl(input.blueprintContracts, {
            modKey: ctx.fnModKeys.get(item.decl) ?? ctx.headKey,
            fnName: item.decl.name,
            implDecl: item.implDecl ?? null,
            selfType: item.selfType,
            traitKey: item.traitKey,
            typeAliases: input.typeAliases,
          })
        : undefined;
      const effectiveContracts = resolveEffectiveFnContracts({
        fnDecl: item.decl,
        blueprintDecl: bpDecl ?? null,
        implDecl: item.implDecl ?? null,
        selfType: item.selfType,
        traits: ctx.traits,
        typeAliases: input.typeAliases,
      });
      for (const c of effectiveContracts) {
        scanExpr(ctx, c.expr, item);
        if (c.kind === "RequiresClause" && c.elseExpr !== null) scanExpr(ctx, c.elseExpr, item);
      }
      const fnRetExp = item.decl.ret !== null ? subTy(item.decl.ret.type) : null;
      if (item.decl.body !== null) scanBlock(ctx, item.decl.body, item, fnRetExp);
    } else if (item.decl.kind === "StructDecl") {
      const subTy = (t: TypeExpr): TypeExpr =>
        substWithEnv(t, item.typeEnv, item.selfType, input.query, item.typeParams, item.traitKey);
      for (const m of item.decl.members) {
        if (m.kind === "InvariantClause") {
          scanExpr(ctx, m.expr, item);
        } else if (m.kind === "InvariantBlock") {
          for (const ie of m.exprs) scanExpr(ctx, ie, item);
        } else if (m.kind === "FieldDecl" && m.default !== null) {
          scanExpr(ctx, m.default, item, subTy(m.type));
        }
      }
    } else if (item.decl.kind === "BlueprintTestBlock") {
      scanBlock(ctx, item.decl.body, item);
    } else {
      scanExpr(ctx, item.decl.expr, item);
    }
  }
}

/** 阶段 4：构建可达错误注册表（FC-13 碰撞失败关闭）并物化最终只读 MonoProgram */
function materializeMonoItems(ctx: MonoCtx): MonoProgram {
  const errorRegistry = buildErrorRegistry(ctx.reachableErrors, ctx.errorDecls, ctx.input.query.pkgRootId);
  return {
    ptrBytes: ctx.layoutRegistry.ptrBytes,
    fns: [...ctx.fnMap.values()],
    structs: [...ctx.structMap.values()],
    enums: [...ctx.enumMap.values()],
    derivedTraits: [...ctx.derivedMap.values()],
    operatorFns: ctx.operatorFns,
    coveredTraitMethods: ctx.coveredTraitMethods,
    vtables: [...ctx.vtableMap.values()],
    dynTraitKeys: [...ctx.reachableDynTraits],
    errorRegistry,
    layouts: ctx.layoutRegistry.allInTopoOrder(),
    crossModCalledFnKeys: ctx.crossModCalledFnKeys,
    iterPromotedPrivateFnKeys: ctx.iterPromotedPrivateFnKeys,
    iterCrossModDeps: ctx.iterCrossModDeps,
    usage: {
      usesFrameStack: ctx.usage.usesFrameStack,
      usesArena: ctx.usage.usesArena,
      usesHandle: ctx.usage.usesHandle,
      usesGc: ctx.usage.usesGc,
      hasExportC: ctx.usage.hasExportC,
      hasImportC: ctx.usage.hasImportC,
      hasThreadEnter: ctx.usage.hasThreadEnter,
      hasAsyncOrConcurrency: ctx.usage.hasAsyncOrConcurrency,
      hasTlsOrShared: ctx.usage.hasTlsOrShared,
    },
  };
}

/**
 * 迭代工作表单态化收集器（C99-Q1=A 全量静态单态化闭环）。
 */
export function collectMonoProgram(input: MonoInput): MonoProgram {
  const ctx = buildMonoDeclIndex(input);
  seedMonoRoots(ctx);
  expandWorklist(ctx);
  return materializeMonoItems(ctx);
}

/**
 * 构建 __jn_error_registry 升序表并执行零碰撞校验（FC-13，对齐 R04 §1.1 & runtime/c99/rt_core.c）。
 * 导出供单测验证碰撞失败关闭分支。
 */
export function buildErrorRegistry(
  reachableNames: ReadonlySet<string>,
  userErrors: ReadonlyMap<string, { readonly modKey: string; readonly decl: ErrorDecl }>,
  pkgRootId?: string,
  codeOf: (normTypeKey: string, variantName: string) => bigint = computeTypeId64,
): ErrorRegistryEntry[] {
  const byCode = new Map<bigint, ErrorRegistryEntry>();
  const addEntry = (entry: ErrorRegistryEntry): void => {
    const prev = byCode.get(entry.code);
    if (prev !== undefined) {
      if (prev.qualifiedName === entry.qualifiedName && prev.variantName === entry.variantName) return;
      throw new LowerUnsupportedError(
        "ERROR_CODE_COLLISION",
        `错误变体 64 位错误码碰撞（0x${entry.code.toString(16)}）：\`${prev.qualifiedName}.${prev.variantName}\` 与 \`${entry.qualifiedName}.${entry.variantName}\``,
      );
    }
    byCode.set(entry.code, entry);
  };

  for (const name of [...reachableNames].sort()) {
    const builtin = BUILTIN_ERRORS_ALL.find((e) => e.name === name);
    if (builtin !== undefined) {
      const normTypeKey = `builtin.${builtin.name}`;
      for (const v of builtin.variants) {
        addEntry({
          code: codeOf(normTypeKey, v),
          normTypeKey,
          qualifiedName: normTypeKey,
          variantName: v,
          declaredMessage: null,
          isBuiltin: true,
        });
      }
      continue;
    }
    const user = userErrors.get(name);
    if (user !== undefined) {
      const normMod = user.modKey === "<main>"
        ? "<main>"
        : user.modKey.includes("::")
          ? hashModKey(user.modKey, pkgRootId)
          : user.modKey;
      const normTypeKey = normMod === "<main>" ? user.decl.name : `${normMod}.${user.decl.name}`;
      for (const v of user.decl.variants) {
        addEntry({
          code: codeOf(normTypeKey, v.name),
          normTypeKey,
          qualifiedName: normTypeKey,
          variantName: v.name,
          declaredMessage: v.message,
          isBuiltin: false,
        });
      }
    }
  }

  return [...byCode.values()].sort((a, b) => (a.code < b.code ? -1 : a.code > b.code ? 1 : 0));
}

/**
 * 机械判定 jenny_build_cfg.h 全部 7 项物理裁剪宏 + 诊断宏（P-12 v2.2 §4 & R-2=A，FC-14）。
 * 注：除 P-12 v2.2 §4 明文触发源（staticlib/cdylib、@export_c、extern("C") fn、jenny_rt_thread_enter、v0.4 并发）
 * 与交接单要求（@tls/shared）外，对 `ImportCDecl` 亦做偏保守失败关闭置 0（本单自定保守扩展，非 P-12 原文）。
 */
export function analyzeBuildCfg(usage: MonoUsageFlags, opts: BuildCfgOptions = {}): BuildCfgMacros {
  const target = opts.buildTarget ?? "bin";
  const gcPolicy = opts.gcPolicy ?? "cyclic";
  if (gcPolicy !== "cyclic" && gcPolicy !== "rc_only" && gcPolicy !== "forbid") {
    throw new LowerUnsupportedError("INVALID_GC_POLICY", `未知 gc_policy 档位：\`${String(gcPolicy)}\``);
  }
  const release = opts.release ?? false;

  const multiThreadReasons: string[] = [];
  if (target === "staticlib" || target === "cdylib") multiThreadReasons.push(`buildTarget=${target}`);
  if (usage.hasExportC) multiThreadReasons.push("@export_c");
  if (usage.hasImportC) multiThreadReasons.push("ImportCDecl(conservative)");
  if (usage.hasThreadEnter) multiThreadReasons.push("jenny_rt_thread_enter");
  if (usage.hasAsyncOrConcurrency) multiThreadReasons.push("v0.4_concurrency");
  if (usage.hasTlsOrShared) multiThreadReasons.push("@tls_or_shared");
  if (opts.forceSingleThreaded === false) multiThreadReasons.push("explicit_override_0");

  const singleThreaded: 0 | 1 = multiThreadReasons.length === 0 ? 1 : 0;

  let gcMode: 0 | 1 | 2 | 3;
  if (gcPolicy === "forbid" || !usage.usesGc) {
    gcMode = 0;
  } else if (gcPolicy === "rc_only") {
    gcMode = release ? 1 : 2;
  } else {
    gcMode = 3;
  }

  return {
    JENNY_RT_SINGLE_THREADED: singleThreaded,
    JENNY_RT_ENABLE_FIBER: 0,
    JENNY_RT_ENABLE_FRAME_STACK: usage.usesFrameStack ? 1 : 0,
    JENNY_RT_ENABLE_ARENA: usage.usesArena ? 1 : 0,
    JENNY_RT_ENABLE_HANDLE: usage.usesHandle ? 1 : 0,
    JENNY_RT_GC_MODE: gcMode,
    JENNY_RT_AUDIT_GC: gcMode === 3 && opts.auditGc === true ? 1 : 0,
    JENNY_RT_GOLDEN_STREAM: opts.goldenStream === true ? 1 : 0,
    JENNY_RT_AUDIT_ALLOC: opts.auditAlloc === true ? 1 : 0,
    multiThreadReasons,
  };
}

/**
 * 渲染确定性、零时间戳的 `jenny_build_cfg.h` 头文件文本（可直接被 `runtime/c99/rt_config.h` 包含，支持内容哈希缓存）。
 */
export function renderBuildCfgHeader(cfg: BuildCfgMacros): string {
  return [
    `#ifndef JENNY_BUILD_CFG_H`,
    `#define JENNY_BUILD_CFG_H`,
    ``,
    `/* Auto-generated by compiler/src/backend/lower/mono.ts (P-12 v2.2 §4) */`,
    `#define JENNY_RT_SINGLE_THREADED    ${cfg.JENNY_RT_SINGLE_THREADED}`,
    `#define JENNY_RT_ENABLE_FIBER       ${cfg.JENNY_RT_ENABLE_FIBER}`,
    `#define JENNY_RT_ENABLE_FRAME_STACK ${cfg.JENNY_RT_ENABLE_FRAME_STACK}`,
    `#define JENNY_RT_ENABLE_ARENA       ${cfg.JENNY_RT_ENABLE_ARENA}`,
    `#define JENNY_RT_ENABLE_HANDLE      ${cfg.JENNY_RT_ENABLE_HANDLE}`,
    `#define JENNY_RT_GC_MODE            ${cfg.JENNY_RT_GC_MODE}`,
    `#define JENNY_RT_AUDIT_GC           ${cfg.JENNY_RT_AUDIT_GC}`,
    `#define JENNY_RT_GOLDEN_STREAM      ${cfg.JENNY_RT_GOLDEN_STREAM}`,
    `#define JENNY_RT_AUDIT_ALLOC        ${cfg.JENNY_RT_AUDIT_ALLOC}`,
    ``,
    `#endif /* JENNY_BUILD_CFG_H */`,
    ``,
  ].join("\n");
}
