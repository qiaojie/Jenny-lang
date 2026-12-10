// ============================================================================
// backend/lower/mono —— 单态化收集器（迭代工作表）与 jenny_build_cfg.h 裁剪宏判定（C99-0）
//
// 依据：R03 §2.2/§3.2-§3.3、R04 §1.1、P-12 v2.2 §4（7 项宏与 R-2=A）、P-40 v1.1、
//       docs/plan/2026-12-07_m0_2_3_c99_backend_plan.md §3(C99-Q1)/§4.4。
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
  type Block,
  type BlueprintAssert,
  type BlueprintTestBlock,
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
import { hasOperatorAttr, operatorOf, ownOperatorOf, traitMemberOf } from "../../core/operator_attr.ts";
import { collectUserTraitSupertraits } from "../../sema/bound_alias.ts";
import { BUILTIN_ERRORS_ALL } from "../../sema/builtins.ts";
import {
  isBuiltinDeferredHost,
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
  expandAliasWithMap,
  extractStaticTypePathWithKey,
  implTargetHeadKey,
  isAbstractAssocProj,
  isConcreteAssocProj,
  matchImplTargetPattern,
  pickMatchingImplDecl,
  resolveImplTargetType,
  resolveStaticTypePathHead,
  substSelfType,
  substTypeParamsStatic,
  type MatchImplTargetOptions,
} from "../../sema/type_subst.ts";
import { createMangleTable, type MangleTable } from "./abi.ts";
import { LowerUnsupportedError } from "./gc_typeinfo.ts";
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
  readonly ownerTypeKey: string | null;
  readonly traitKey: string | null;
  readonly selfType: TypeExpr | null;
  readonly typeArgs: readonly TypeExpr[];
  readonly depth: number;
  readonly implDecl?: ImplDecl | null;
  readonly typeEnv?: ReadonlyMap<string, TypeExpr>;
  readonly typeParams?: readonly TypeParam[];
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
  readonly vtables: readonly MonoVTableInst[];
  /** 设计卡 FC-8：程序可达签名与函数体中出现的所有 dyn Trait 键（含 supertraits，即使无本地具体擦除） */
  readonly dynTraitKeys: readonly string[];
  readonly errorRegistry: readonly ErrorRegistryEntry[];
  readonly layouts: readonly CLayoutDesc[];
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
  readonly typeEnv: ReadonlyMap<string, TypeExpr>;
  readonly typeParams: readonly TypeParam[];
  readonly typeArgs: readonly TypeExpr[];
  readonly depth: number;
  readonly chain: readonly string[];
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

/**
 * 迭代工作表单态化收集器（C99-Q1=A 全量静态单态化闭环）。
 */
export function collectMonoProgram(input: MonoInput): MonoProgram {
  const maxDepth = input.limits?.maxDepth ?? 64;
  const maxPerDecl = input.limits?.maxInstancesPerDecl ?? 256;
  const maxTotal = input.limits?.maxTotalInstances ?? 8192;

  const headKey = input.files[0] !== undefined ? modKeyIn(input.files[0], "<main>") : "<main>";
  const fnDecls = new Map<string, FnDecl>();
  const fnModKeys = new Map<FnDecl, string>();
  const traits = new Map<string, TraitDecl>();
  const impls: { readonly modKey: string; readonly decl: ImplDecl }[] = [];
  const inherentMethods = new Map<string, { readonly impl: ImplDecl; readonly fn: FnDecl }[]>();
  const traitImpls = new Map<string, { readonly impl: ImplDecl; readonly traitKey: string; readonly targetKey: string }[]>();
  const errorDecls = new Map<string, { readonly modKey: string; readonly decl: ErrorDecl }>();

  let usesFrameStack = false;
  let usesArena = false;
  let usesHandle = false;
  let usesGc = false;
  let hasExportC = false;
  let hasImportC = false;
  let hasThreadEnter = false;
  let hasAsyncOrConcurrency = false;
  let hasTlsOrShared = false;

  // 第一步：建立模块声明索引并扫描顶层并发/外部线程触发标志
  for (const file of input.files) {
    const mk = modKeyIn(file, headKey);
    for (const it of file.items) {
      if (it.kind === "ImportCDecl") {
        hasImportC = true;
        continue;
      }
      if (it.kind === "StaticDecl") {
        if (it.attrs.some((a) => a.name === "tls")) hasTlsOrShared = true;
        scanTypeForUsage(it.type);
        continue;
      }
      if (it.kind === "FnDecl") {
        const un = unameOfKey(declKeyOfDecl(mk, it.name));
        if (!fnDecls.has(un) || it.body !== null) fnDecls.set(un, it);
        fnModKeys.set(it, mk);
        if (it.attrs.some((a) => a.name === "export_c")) hasExportC = true;
        if (it.isAsync) hasAsyncOrConcurrency = true;
        continue;
      }
      if (it.kind === "TraitDecl") {
        const un = unameOfKey(declKeyOfDecl(mk, it.name));
        traits.set(un, it);
        traits.set(it.name, it);
        continue;
      }
      if (it.kind === "ErrorDecl") {
        const un = unameOfKey(declKeyOfDecl(mk, it.name));
        errorDecls.set(un, { modKey: mk, decl: it });
        errorDecls.set(it.name, { modKey: mk, decl: it });
        continue;
      }
      if (it.kind === "ImplDecl") {
        impls.push({ modKey: mk, decl: it });
        const host = hostOfImpl(it);
        const resolvedTarget = input.typeAliases !== undefined ? resolveImplTargetType(it, input.typeAliases) : (it.forType ?? it.target);
        const tpNames = new Set(it.typeParams.map((tp) => tp.name));
        const isBlanket =
          resolvedTarget.kind === "TypeName" &&
          resolvedTarget.path.length === 1 &&
          (resolvedTarget.segArgs[0]?.length ?? 0) === 0 &&
          tpNames.has(resolvedTarget.path[0]!);
        const ownerKey = isBlanket ? "*" : implTargetHeadKey(resolvedTarget);
        if (host === "inherent") {
          for (const m of it.members) {
            if (m.kind === "FnDecl") {
              fnModKeys.set(m, mk);
              const k = `${ownerKey}.${m.name}`;
              const list = inherentMethods.get(k) ?? [];
              list.push({ impl: it, fn: m });
              inherentMethods.set(k, list);
              if (m.isAsync) hasAsyncOrConcurrency = true;
            }
          }
        } else {
          const traitKey = nomName(it.target);
          const list = traitImpls.get(traitKey) ?? [];
          list.push({ impl: it, traitKey, targetKey: ownerKey });
          traitImpls.set(traitKey, list);
          for (const m of it.members) {
            if (m.kind === "FnDecl") {
              fnModKeys.set(m, mk);
              if (m.isAsync) hasAsyncOrConcurrency = true;
            }
          }
        }
      }
    }
  }

  // D405 / FC-9：基于 core/operator_attr.ts 单一真值建立用户 @operator 索引（覆盖固有、trait impl、trait 默认体与配对 .jni 蓝图桩）
  type OpCand = { readonly impl: ImplDecl; readonly fn: FnDecl; readonly traitKey: string | null; readonly viaDefault: boolean };
  const bpOpStubs = new Map<string, string>();
  const operatorIndex = new Map<string, OpCand[]>();
  const pushOpCand = (ownerKey: string, opSym: string, cand: OpCand): void => {
    const arity = cand.fn.params.length;
    const k = `${ownerKey}|${opSym}|${arity}`;
    const list = operatorIndex.get(k) ?? [];
    list.push(cand);
    operatorIndex.set(k, list);
  };
  for (const { decl: it } of impls) {
    const resolvedTarget = input.typeAliases !== undefined ? resolveImplTargetType(it, input.typeAliases) : (it.forType ?? it.target);
    const ownerKey = implTargetHeadKey(resolvedTarget);
    const traitKey = it.forType !== null ? nomName(it.target) : null;
    for (const m of it.members) {
      if (m.kind === "FnDecl" && m.body === null) {
        const stubOp = ownOperatorOf(m);
        if (stubOp !== null) bpOpStubs.set(`${ownerKey}|${traitKey ?? ""}|${m.name}`, stubOp);
      }
    }
  }
  for (const { decl: it } of impls) {
    const resolvedTarget = input.typeAliases !== undefined ? resolveImplTargetType(it, input.typeAliases) : (it.forType ?? it.target);
    const ownerKey = implTargetHeadKey(resolvedTarget);
    const traitKey = it.forType !== null ? nomName(it.target) : null;
    const trDecl = traitKey !== null ? traits.get(traitKey) : undefined;
    const overridden = new Set<string>();
    for (const m of it.members) {
      if (m.kind !== "FnDecl") continue;
      overridden.add(m.name);
      if (m.body === null) continue;
      let opSym = operatorOf(m, traitKey !== null ? traitMemberOf(trDecl, m) : null);
      if (opSym === null && !hasOperatorAttr(m)) {
        opSym = bpOpStubs.get(`${ownerKey}|${traitKey ?? ""}|${m.name}`) ?? null;
      }
      if (opSym !== null) {
        pushOpCand(ownerKey, opSym, { impl: it, fn: m, traitKey, viaDefault: false });
      }
    }
    if (trDecl !== undefined) {
      for (const tm of trDecl.members) {
        if (tm.kind !== "FnDecl" || tm.body === null || overridden.has(tm.name)) continue;
        const opSym = operatorOf(tm, null);
        if (opSym !== null) {
          pushOpCand(ownerKey, opSym, { impl: it, fn: tm, traitKey, viaDefault: true });
        }
      }
    }
  }

  const layoutRegistry = new LayoutRegistry({
    query: input.query,
    typeAliases: input.typeAliases,
  });
  const mangler: MangleTable = createMangleTable();

  const fnMap = new Map<string, MonoFnInst>();
  const operatorFns = new Map<string, MonoFnInst>();
  const structMap = new Map<string, MonoStructInst>();
  const enumMap = new Map<string, MonoEnumInst>();
  const derivedMap = new Map<string, MonoDerivedTraitInst>();
  const vtableMap = new Map<string, MonoVTableInst>();
  const reachableDynTraits = new Set<string>();
  const traitSuperMap = collectUserTraitSupertraits(traits);
  const recordDynTraitKey = (tk: string): void => {
    if (reachableDynTraits.has(tk)) return;
    reachableDynTraits.add(tk);
    for (const sup of traitSuperMap.get(tk) ?? []) recordDynTraitKey(sup);
  };
  const reachableErrors = new Set<string>();
  const declCounts = new Map<string, number>();
  let totalInstCount = 0;

  const queue: WorkItem[] = [];
  const queuedKeys = new Set<string>();

  function bumpLimit(declId: string, depth: number, chain: readonly string[], span: TypeExpr["span"]): void {
    if (depth > maxDepth) {
      throw new LowerUnsupportedError(
        "MONO_RECURSION_LIMIT",
        `单态化递归深度超过上限 ${maxDepth}（调用链：${[...chain, declId].slice(-8).join(" -> ")}）`,
        span,
      );
    }
    const nextDecl = (declCounts.get(declId) ?? 0) + 1;
    if (nextDecl > maxPerDecl) {
      throw new LowerUnsupportedError(
        "MONO_RECURSION_LIMIT",
        `声明 \`${declId}\` 单态化实例数超过上限 ${maxPerDecl}`,
        span,
      );
    }
    if (totalInstCount + 1 > maxTotal) {
      throw new LowerUnsupportedError(
        "MONO_RECURSION_LIMIT",
        `全构建图单态化总实例数超过上限 ${maxTotal}`,
        span,
      );
    }
    declCounts.set(declId, nextDecl);
    totalInstCount++;
  }

  function scanTypeForUsage(raw: TypeExpr): void {
    const t = input.typeAliases !== undefined && input.typeAliases.size > 0
      ? expandAliasWithMap(raw, input.typeAliases)
      : raw;
    switch (t.kind) {
      case "TypeRef":
        if (t.ctor === "arena") usesArena = true;
        if (t.ctor === "handle" || t.ctor === "borrow") usesHandle = true;
        if (t.ctor === "gc") usesGc = true;
        if (t.ctor === "shared") hasTlsOrShared = true;
        scanTypeForUsage(t.inner);
        return;
      case "TypeNullable":
        scanTypeForUsage(t.inner);
        return;
      case "TypeArray":
      case "TypeSlice":
        scanTypeForUsage(t.elem);
        return;
      case "TypeTuple":
        for (const x of t.items) scanTypeForUsage(x);
        return;
      case "TypeResult":
        scanTypeForUsage(t.ok);
        if (t.error.kind === "ErrorSingle") reachableErrors.add(nomName(t.error.target));
        else if (t.error.kind === "ErrorUnion") {
          for (const et of t.error.targets) reachableErrors.add(nomName(et));
        }
        return;
      case "TypeFn":
        for (const p of t.params) scanTypeForUsage(p);
        scanTypeForUsage(t.ret.type);
        if (t.ret.error?.kind === "ErrorSingle") reachableErrors.add(nomName(t.ret.error.target));
        else if (t.ret.error?.kind === "ErrorUnion") {
          for (const et of t.ret.error.targets) reachableErrors.add(nomName(et));
        }
        return;
      case "TypeName": {
        const n = nomName(t);
        if (n === "BumpArena") usesArena = true;
        if (isBuiltinDeferredHost(t)) hasAsyncOrConcurrency = true;
        if (errorDecls.has(n) || BUILTIN_ERRORS_ALL.some((be) => be.name === n)) {
          reachableErrors.add(n);
        }
        for (const seg of t.segArgs) {
          for (const a of seg) scanTypeForUsage(a);
        }
        return;
      }
      case "TypeDyn":
        recordDynTraitKey(nomName(t.target));
        return;
      case "TypeConstArg":
        return;
    }
  }

  function recordTypeInstance(raw: TypeExpr, unbound: ReadonlySet<string>): void {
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
    scanTypeForUsage(t);
    switch (t.kind) {
      case "TypeNullable":
      case "TypeRef":
        recordTypeInstance(t.inner, unbound);
        return;
      case "TypeArray":
      case "TypeSlice":
        recordTypeInstance(t.elem, unbound);
        return;
      case "TypeTuple":
        for (const x of t.items) recordTypeInstance(x, unbound);
        return;
      case "TypeResult":
        recordTypeInstance(t.ok, unbound);
        return;
      case "TypeFn":
        for (const p of t.params) recordTypeInstance(p, unbound);
        recordTypeInstance(t.ret.type, unbound);
        return;
      case "TypeName": {
        const declName = nomName(t);
        const args = lastTypeArgs(t);
        for (const a of args) {
          if (a.kind !== "TypeConstArg") recordTypeInstance(a, unbound);
        }
        const st = input.query.structs.get(declName);
        if (st !== undefined) {
          if (st.typeParams.length > 0 && args.length < st.typeParams.length) return;
          for (const a of args) assertConcreteType(a, unbound, input.query, input.typeAliases);
          const argKeys = args.map((a) => serializeConcreteKey(a, input.query, input.typeAliases));
          const key = argKeys.length > 0 ? `${declName}<${argKeys.join(",")}>` : declName;
          if (!structMap.has(key)) {
            const layout = layoutRegistry.lower(t);
            const mangledName = mangler.mangle({
              pkgModKey: input.query.pkgModPrefix ?? headKey,
              declKind: "struct",
              name: declName,
              monoTypeArgs: argKeys,
            });
            structMap.set(key, { key, mangledName, declName, declKey: t.declKey, decl: st, typeArgs: args, layout });
            const env = new Map<string, TypeExpr>();
            st.typeParams.forEach((tp, i) => {
              if (args[i] !== undefined) env.set(tp.name, args[i]!);
            });
            let hasStructAuxExprs = false;
            for (const m of st.members) {
              if (m.kind === "FieldDecl") {
                recordTypeInstance(substWithEnv(m.type, env, t, input.query, st.typeParams, null), new Set());
                if (m.default !== null) hasStructAuxExprs = true;
              } else if (m.kind === "InvariantClause" || m.kind === "InvariantBlock") {
                hasStructAuxExprs = true;
              }
            }
            if (hasStructAuxExprs) {
              queue.push({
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
            enqueueUserDropIfAny(declName, t, args);
          }
          return;
        }
        const en = input.query.enums.get(declName);
        if (en !== undefined) {
          if (en.typeParams.length > 0 && args.length < en.typeParams.length) return;
          for (const a of args) assertConcreteType(a, unbound, input.query, input.typeAliases);
          const argKeys = args.map((a) => serializeConcreteKey(a, input.query, input.typeAliases));
          const key = argKeys.length > 0 ? `${declName}<${argKeys.join(",")}>` : declName;
          if (!enumMap.has(key)) {
            const layout = layoutRegistry.lower(t);
            const mangledName = mangler.mangle({
              pkgModKey: input.query.pkgModPrefix ?? headKey,
              declKind: "enum",
              name: declName,
              monoTypeArgs: argKeys,
            });
            enumMap.set(key, { key, mangledName, declName, declKey: t.declKey, decl: en, typeArgs: args, layout });
            const env = new Map<string, TypeExpr>();
            en.typeParams.forEach((tp, i) => {
              if (args[i] !== undefined) env.set(tp.name, args[i]!);
            });
            for (const v of en.variants) {
              for (const pt of v.tuplePayload ?? []) recordTypeInstance(substWithEnv(pt, env, t, input.query, en.typeParams, null), new Set());
              for (const rf of v.recordPayload ?? []) recordTypeInstance(substWithEnv(rf.type, env, t, input.query, en.typeParams, null), new Set());
            }
            enqueueUserDropIfAny(declName, t, args);
          }
          return;
        }
        return;
      }
      case "TypeDyn":
        recordDynTraitKey(nomName(t.target));
        return;
      case "TypeConstArg":
        return;
    }
  }

  const implMatchOpts: MatchImplTargetOptions = {
    typeAliases: input.typeAliases,
    evalConstInt: input.query.evalConstInt,
    targetPtrBytes: input.query.targetPtrBytes ?? 8,
    resolveType: input.query.resolveType,
    keyOf: (tx) => serializeConcreteKey(tx, input.query, input.typeAliases),
  };

  function bindImplTypeParams(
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
      const hostPat = input.typeAliases !== undefined ? resolveImplTargetType(impl, input.typeAliases) : (impl.forType ?? impl.target);
      matchImplTargetPattern(hostPat, concreteHost, tpNames, implEnv, implMatchOpts);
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
    list: readonly T[],
    concreteHost: TypeExpr | null,
    strictMatch = false,
  ): T | undefined {
    return pickMatchingImplDecl(list, concreteHost, { ...implMatchOpts, strictMatch });
  }

  function enqueueUserDropIfAny(declName: string, concreteTy: TypeExpr, _args: readonly TypeExpr[]): void {
    const drops = (inherentMethods.get(`${declName}.drop`) ?? []).filter(
      (d) => d.fn.body !== null && isDropHook(d.fn, hostOfImpl(d.impl)) && d.fn.typeParams.length === 0,
    );
    const d = pickMatchingImpl(drops, concreteTy);
    if (d === undefined) return;
    const implEnv = bindImplTypeParams(d.impl, concreteTy, [], (x) => x);
    enqueueFn(d.fn, [], 0, [], {
      kind: "method",
      ownerTypeKey: declName,
      selfType: concreteTy,
      extraEnv: implEnv,
      implDecl: d.impl,
    });
  }

  function enqueueFn(
    fn: FnDecl,
    typeArgs: readonly TypeExpr[],
    depth: number,
    chain: readonly string[],
    opts?: {
      readonly kind?: "fn" | "method" | "trait_default";
      readonly ownerTypeKey?: string | null;
      readonly traitKey?: string | null;
      readonly selfType?: TypeExpr | null;
      readonly extraEnv?: ReadonlyMap<string, TypeExpr>;
      readonly implDecl?: ImplDecl | null;
    },
  ): string {
    const kind = opts?.kind ?? "fn";
    const ownerTypeKey = opts?.ownerTypeKey ?? null;
    const traitKey = opts?.traitKey ?? null;
    const selfType = opts?.selfType ?? null;
    const unbound = new Set<string>();
    for (const a of typeArgs) assertConcreteType(a, unbound, input.query, input.typeAliases);
    if (selfType !== null) assertConcreteType(selfType, unbound, input.query, input.typeAliases);

    const argKeys = typeArgs.map((a) => serializeConcreteKey(a, input.query, input.typeAliases));
    const selfKey = selfType !== null ? serializeConcreteKey(selfType, input.query, input.typeAliases) : "";
    const fnModKey = fnModKeys.get(fn) ?? headKey;
    const declId = ownerTypeKey === null
      ? `${fnModKey}#${fn.name}`
      : `${ownerTypeKey}${traitKey !== null ? `:${traitKey}` : ""}#${fn.name}`;
    const instKey = `${declId}[${selfKey}]<${argKeys.join(",")}>`;

    if (queuedKeys.has(instKey)) return instKey;
    bumpLimit(declId, depth, chain, fn.span);
    queuedKeys.add(instKey);

    const env = new Map<string, TypeExpr>(opts?.extraEnv);
    fn.typeParams.forEach((tp, i) => {
      if (typeArgs[i] !== undefined) env.set(tp.name, typeArgs[i]!);
    });

    const mangledName = mangler.mangle({
      pkgModKey: fnModKey,
      declKind: kind === "fn" ? "fn" : traitKey !== null ? "trait_method" : "method",
      name: fn.name,
      ownerTypeKey: selfKey || ownerTypeKey || undefined,
      traitKey: traitKey ?? undefined,
      monoTypeArgs: argKeys,
    });

    const combinedTypeParams: readonly TypeParam[] = [
      ...(opts?.implDecl?.typeParams ?? []),
      ...fn.typeParams,
    ];

    fnMap.set(instKey, {
      key: instKey,
      mangledName,
      kind: kind === "trait_default" ? "trait_default" : traitKey !== null ? "trait_method" : kind,
      decl: fn,
      modKey: fnModKey,
      ownerTypeKey: selfKey || ownerTypeKey,
      traitKey,
      selfType,
      typeArgs,
      depth,
      implDecl: opts?.implDecl ?? null,
      typeEnv: env,
      typeParams: combinedTypeParams,
    });

    queue.push({
      kind,
      decl: fn,
      ownerTypeKey: selfKey || ownerTypeKey,
      traitKey,
      selfType,
      typeEnv: env,
      typeParams: combinedTypeParams,
      typeArgs,
      depth,
      chain: [...chain, instKey],
    });
    return instKey;
  }

  function resolveAndEnqueueOperator(
    selfRaw: TypeExpr,
    op: string,
    arity: number,
    depth: number,
    chain: readonly string[],
  ): MonoFnInst | null {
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
    const ownerKey = implTargetHeadKey(cur);
    let concreteSelfKey: string;
    try {
      concreteSelfKey = serializeConcreteKey(cur, input.query, input.typeAliases);
    } catch {
      return null;
    }
    const opKey = `${concreteSelfKey}|${op}|${arity}`;
    const cached = operatorFns.get(opKey);
    if (cached !== undefined) return cached;
    const allCands = operatorIndex.get(`${ownerKey}|${op}|${arity}`) ?? [];
    if (allCands.length === 0) return null;
    // 优先级：固有 impl > 非默认 trait impl > trait 默认体
    const inherentCands = allCands.filter((c) => c.traitKey === null && !c.viaDefault);
    const directTraitCands = allCands.filter((c) => c.traitKey !== null && !c.viaDefault);
    const defaultCands = allCands.filter((c) => c.viaDefault);
    const cand =
      (inherentCands.length > 0 ? pickMatchingImpl(inherentCands, cur, true) : undefined) ??
      (directTraitCands.length > 0 ? pickMatchingImpl(directTraitCands, cur, true) : undefined) ??
      (defaultCands.length > 0 ? pickMatchingImpl(defaultCands, cur, true) : undefined);
    if (cand === undefined) return null;
    const implEnv = bindImplTypeParams(cand.impl, cur, [], (x) => x);
    const instKey = enqueueFn(cand.fn, [], depth + 1, chain, {
      kind: cand.viaDefault ? "trait_default" : "method",
      ownerTypeKey: ownerKey,
      traitKey: cand.traitKey,
      selfType: cur,
      extraEnv: implEnv,
      implDecl: cand.impl,
    });
    const inst = fnMap.get(instKey)!;
    operatorFns.set(opKey, inst);
    return inst;
  }

  function recordDerivedTrait(
    traitName: AutoDerivedTrait,
    concreteType: TypeExpr,
    depth = 0,
    chain: readonly string[] = [],
  ): void {
    const r = input.typeAliases !== undefined && input.typeAliases.size > 0
      ? expandAliasWithMap(concreteType, input.typeAliases)
      : concreteType;
    if (r.kind === "TypeNullable") {
      recordDerivedTrait(traitName, r.inner, depth, chain);
      return;
    }
    if (r.kind === "TypeArray" || r.kind === "TypeSlice") {
      recordDerivedTrait(traitName, r.elem, depth, chain);
      return;
    }
    if (r.kind === "TypeTuple") {
      for (const it of r.items) recordDerivedTrait(traitName, it, depth, chain);
      return;
    }
    if (r.kind === "TypeRef") {
      if (r.ctor === "heap") recordDerivedTrait(traitName, r.inner, depth, chain);
      return;
    }
    if (r.kind !== "TypeName") return;
    const declName = nomName(r);
    if (declName === "Vec" || declName === "SlotBuf" || declName === "Range" || declName === "RangeInclusive" || declName === "SlotPut") {
      for (const a of lastTypeArgs(r)) recordDerivedTrait(traitName, a, depth, chain);
      return;
    }
    if (!input.query.structs.has(declName) && !input.query.enums.has(declName)) return;
    const concreteTypeKey = serializeConcreteKey(r, input.query, input.typeAliases);
    const key = `${traitName}:${concreteTypeKey}`;
    if (derivedMap.has(key)) return;
    // D405 / FC-8：若存在用户手写 impl Eq / @operator("==") / impl Ord，必须将其方法入队单态化，绝不静默跳过
    if (traitName === "Eq") {
      const userOpEq = resolveAndEnqueueOperator(r, "==", 2, depth, chain);
      const eqImpl = pickMatchingImpl(
        (traitImpls.get("Eq") ?? []).filter((x) => x.targetKey === declName),
        r,
      );
      if (eqImpl !== undefined) {
        const eqFn = eqImpl.impl.members.find((m): m is FnDecl => m.kind === "FnDecl" && m.name === "eq" && m.body !== null);
        if (eqFn !== undefined) {
          const implEnv = bindImplTypeParams(eqImpl.impl, r, [], (x) => x);
          enqueueFn(eqFn, [], depth + 1, chain, {
            kind: "method",
            ownerTypeKey: declName,
            traitKey: "Eq",
            selfType: r,
            extraEnv: implEnv,
            implDecl: eqImpl.impl,
          });
        }
        return;
      }
      if (userOpEq !== null) return;
    } else if (traitName === "Ord") {
      const ordImpl = pickMatchingImpl(
        (traitImpls.get("Ord") ?? []).filter((x) => x.targetKey === declName),
        r,
      );
      if (ordImpl !== undefined) {
        const cmpFn = ordImpl.impl.members.find((m): m is FnDecl => m.kind === "FnDecl" && m.name === "cmp" && m.body !== null);
        if (cmpFn !== undefined) {
          const implEnv = bindImplTypeParams(ordImpl.impl, r, [], (x) => x);
          enqueueFn(cmpFn, [], depth + 1, chain, {
            kind: "method",
            ownerTypeKey: declName,
            traitKey: "Ord",
            selfType: r,
            extraEnv: implEnv,
            implDecl: ordImpl.impl,
          });
        }
        return;
      }
    } else {
      const hasManual = (traitImpls.get(traitName) ?? []).some((x) => x.targetKey === declName);
      if (hasManual) return;
    }
    const mangledName = mangler.mangle({
      pkgModKey: input.query.pkgModPrefix ?? headKey,
      declKind: "derived",
      name: `${traitName}_${declName}`,
      monoTypeArgs: [concreteTypeKey],
    });
    derivedMap.set(key, {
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
          recordDerivedTrait(traitName, ft, depth, chain);
        }
      } else {
        const en = input.query.enums.get(declName);
        if (en !== undefined) {
          for (const v of en.variants) {
            for (const p of v.tuplePayload ?? []) {
              const pt = en.typeParams.length > 0 && args.length === en.typeParams.length
                ? substTypeParamsStatic(p, en.typeParams, args)
                : p;
              recordDerivedTrait(traitName, pt, depth, chain);
            }
            for (const f of v.recordPayload ?? []) {
              const ft = en.typeParams.length > 0 && args.length === en.typeParams.length
                ? substTypeParamsStatic(f.type, en.typeParams, args)
                : f.type;
              recordDerivedTrait(traitName, ft, depth, chain);
            }
          }
        }
      }
    }
  }

  function recordVTable(concreteRaw: TypeExpr, traitTarget: TypeName, depth: number, chain: readonly string[]): void {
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
    if (vtableMap.has(key)) return;

    recordTypeInstance(concrete, new Set());
    const layout = layoutRegistry.lower(concrete);
    const { id: typeId } = evalTypeId(concrete, input.query);
    const needsDropFn = needsDropType(input.predIndex, concrete) === "yes";
    const needsGcTrace = mayContainStrongGcType(input.predIndex, concrete) === "yes";

    // 按 Trait 方法声明序（经 sema/bound_alias.ts 唯一入口展开 supertraits，满足 E40）收集绑定方法或默认方法
    const userTraitSuperMap = collectUserTraitSupertraits(traits);
    const collectTraitMethods = (tk: string, seenT: Set<string>, acc: { readonly traitKey: string; readonly fn: FnDecl }[]): void => {
      if (seenT.has(tk)) return;
      seenT.add(tk);
      const td = traits.get(tk);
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

    const concreteOwner = implTargetHeadKey(concrete);
    const matchingImpl = pickMatchingImpl(
      (traitImpls.get(traitKey) ?? []).filter((x) => x.targetKey === concreteOwner || x.targetKey === "*"),
      concrete,
      true,
    )?.impl ?? null;

    const methods: MonoVTableMethodSlot[] = [];
    for (const { traitKey: slotTraitKey, fn: tm } of allTraitMethods) {
      const slotImpl = pickMatchingImpl(
        (traitImpls.get(slotTraitKey) ?? []).filter((x) => x.targetKey === concreteOwner || x.targetKey === "*"),
        concrete,
        true,
      )?.impl ?? matchingImpl;
      const slotEnv = slotImpl !== null ? bindImplTypeParams(slotImpl, concrete, [], (x) => x) : new Map<string, TypeExpr>();
      const implFn = slotImpl?.members.find((m): m is FnDecl => m.kind === "FnDecl" && m.name === tm.name) ?? null;
      const targetFn = implFn ?? (tm.body !== null ? tm : null);
      let monoFnKey = `${concreteTypeKey}:${slotTraitKey}#${tm.name}`;
      if (targetFn !== null && targetFn.typeParams.length === 0) {
        monoFnKey = enqueueFn(targetFn, [], depth + 1, chain, {
          kind: implFn !== null ? "method" : "trait_default",
          ownerTypeKey: concreteOwner,
          traitKey: slotTraitKey,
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

    const mangledName = mangler.mangle({
      pkgModKey: input.query.pkgModPrefix ?? headKey,
      declKind: "vtable",
      name: `${concreteOwner || "dyn"}_${traitKey}`,
      monoTypeArgs: [concreteTypeKey, traitKey],
    });

    vtableMap.set(key, {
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
  }

  // 收集入口种子
  const includePub = input.includePubExports ?? false;
  for (const file of input.files) {
    for (const it of file.items) {
      if (it.kind === "FnDecl" && it.body !== null && it.typeParams.length === 0) {
        if (it.name === "main" || (includePub && it.vis === "pub")) {
          enqueueFn(it, [], 0, []);
        }
      } else if (it.kind === "BlueprintTestBlock") {
        queue.push({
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
        queue.push({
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
        const dk = declKeyOfDecl(modKeyIn(file, headKey), it.name);
        recordTypeInstance({ kind: "TypeName", path: [it.name], segArgs: [[]], ...(dk.includes(":") ? { declKey: dk, declSegs: 1 } : {}), span: it.span }, new Set());
      } else if (includePub && it.kind === "EnumDecl" && it.vis === "pub" && it.typeParams.length === 0) {
        const dk = declKeyOfDecl(modKeyIn(file, headKey), it.name);
        recordTypeInstance({ kind: "TypeName", path: [it.name], segArgs: [[]], ...(dk.includes(":") ? { declKey: dk, declSegs: 1 } : {}), span: it.span }, new Set());
      }
    }
  }
  for (const seed of input.explicitSeeds ?? []) {
    const seedKey = unameOfKey(declKeyOfDecl(headKey, seed.fnName));
    const fn = fnDecls.get(seedKey) ?? fnDecls.get(seed.fnName);
    if (fn !== undefined && fn.body !== null) {
      enqueueFn(fn, seed.typeArgs, 0, []);
    }
  }

  function peelExpectedForValue(exp: TypeExpr | null | undefined): TypeExpr | null {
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

  function refineExpectedNominal(cur: TypeExpr, expectedTy: TypeExpr | null | undefined): TypeExpr {
    const exp = peelExpectedForValue(expectedTy);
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

  function scanExpr(e: Expr, item: WorkItem, expectedTy?: TypeExpr | null): void {
    const subTy = (t: TypeExpr): TypeExpr =>
      substWithEnv(t, item.typeEnv, item.selfType, input.query, item.typeParams, item.traitKey);
    // 试探性表达式静态路径头展开（如 `f64.NAN.is_nan()` 可能是标量常量而非关联类型投影）：未命中关联绑定时保留原节点，不误报 ASSOC_PROJ_UNRESOLVED
    const subTySpeculative = (t: TypeExpr): TypeExpr =>
      substWithEnv(t, item.typeEnv, item.selfType, input.query, item.typeParams, item.traitKey, false);

    // 收集节点类型与隐式擦除转换（ToDyn / ToHeapDyn）
    if (e.ty !== undefined) {
      let concreteTy = subTy(e.ty);
      if (e.kind === "ConstructExpr" || e.kind === "FieldExpr") {
        concreteTy = refineExpectedNominal(concreteTy, expectedTy);
      }
      recordTypeInstance(concreteTy, new Set());
    }
    for (const c of e.coerce ?? []) {
      if (c.kind === "ToDyn" || c.kind === "ToHeapDyn") {
        let eraseConcrete = subTy(c.eraseTy);
        // ToHeapDyn 与 gc/heap/borrow/arena → dyn 的 eraseTy 保留外层引用包装；虚表描述的是载荷的具体对象类型 T
        if (
          eraseConcrete.kind === "TypeRef" &&
          (eraseConcrete.ctor === "heap" || eraseConcrete.ctor === "gc" || eraseConcrete.ctor === "borrow" || eraseConcrete.ctor === "arena")
        ) {
          eraseConcrete = eraseConcrete.inner;
        }
        recordVTable(eraseConcrete, c.trait, item.depth, item.chain);
      }
    }

    switch (e.kind) {
      case "LiteralExpr":
      case "SelfExpr":
      case "ResultExpr":
      case "NullExpr":
      case "ErrorExpr":
        return;

      case "IdentExpr": {
        if (e.name === "jenny_rt_thread_enter") hasThreadEnter = true;
        // 函数名作为一等值传递（只认前端身份键 declKey，不回落裸名；缺 dictArgs 时经 inferFnValueTypeArgs 反推）
        if (e.declKey !== undefined) {
          const valFn = fnDecls.get(unameOfKey(e.declKey));
          const concreteFnTy = e.ty !== undefined ? subTy(e.ty) : null;
          if (valFn !== undefined && valFn.body !== null && concreteFnTy?.kind === "TypeFn") {
            const rawArgs = e.inst?.call?.dictArgs ?? [];
            let subArgs: readonly TypeExpr[] = rawArgs.map(subTy);
            if (valFn.typeParams.length !== subArgs.length) {
              const inferred = inferFnValueTypeArgs(valFn, concreteFnTy);
              if (inferred !== null) subArgs = inferred;
            }
            if (valFn.typeParams.length === subArgs.length) {
              enqueueFn(valFn, subArgs, item.depth + 1, item.chain);
            }
          }
        }
        return;
      }

      case "OldExpr":
      case "PropagateExpr":
        scanExpr(e.inner, item);
        return;

      case "OwnExpr":
        scanExpr(e.inner, item, expectedTy);
        return;

      case "UnaryExpr": {
        scanExpr(e.operand, item);
        if (e.op === "-" || e.op === "~") {
          const opRecv = e.inst?.opCall?.recvTy ?? e.operand.ty;
          if (opRecv !== undefined && opRecv !== null) {
            resolveAndEnqueueOperator(subTy(opRecv), e.op, 1, item.depth, item.chain);
          }
        }
        return;
      }

      case "BinaryExpr": {
        scanExpr(e.left, item);
        scanExpr(e.right, item);
        if (e.op === "==" || e.op === "!=") {
          const eqRecv = e.inst?.opCall?.recvTy ?? (e.left.kind !== "NullExpr" ? e.left.ty : e.right.ty);
          if (eqRecv !== undefined && eqRecv !== null) {
            const concreteEq = subTy(eqRecv);
            resolveAndEnqueueOperator(concreteEq, "==", 2, item.depth, item.chain);
            recordDerivedTrait("Eq", concreteEq, item.depth, item.chain);
          }
        } else if (e.op === "<" || e.op === "<=" || e.op === ">" || e.op === ">=") {
          if (e.left.ty !== undefined) {
            recordDerivedTrait("Ord", subTy(e.left.ty), item.depth, item.chain);
          }
        } else if (["+", "-", "*", "/", "%", "&", "|", "^", "<<", ">>"].includes(e.op)) {
          const binRecv = e.inst?.opCall?.recvTy ?? e.left.ty;
          if (binRecv !== undefined && binRecv !== null) {
            resolveAndEnqueueOperator(subTy(binRecv), e.op, 2, item.depth, item.chain);
          }
        }
        return;
      }

      case "IsTestExpr": {
        scanExpr(e.target, item);
        // dyn 向下转型 `if d is Concrete(b)`：若模式指向具体类型且被测为 dyn，确保虚表与布局入表
        if (e.pattern.kind === "PatternVariant" && e.target.ty !== undefined) {
          const tgt = subTy(e.target.ty);
          const dynInner = tgt.kind === "TypeRef" && tgt.inner.kind === "TypeDyn" ? tgt.inner : tgt.kind === "TypeDyn" ? tgt : null;
          if (dynInner !== null) {
            recordVTable(e.pattern.type, dynInner.target, item.depth, item.chain);
          }
        }
        return;
      }

      case "DivergeExpr":
        if (e.value !== null) scanExpr(e.value, item);
        return;

      case "CastExpr":
        scanExpr(e.target, item);
        return;

      case "TypeQueryExpr":
        recordTypeInstance(subTy(e.targetType), new Set());
        return;

      case "FieldExpr": {
        // 模块限定具名函数作为一等函数值（如 mod.gid，step0_notes P0-7 补触点）
        if (e.declKey !== undefined) {
          const valFn = fnDecls.get(unameOfKey(e.declKey));
          const concreteFnTy = e.ty !== undefined ? subTy(e.ty) : null;
          if (valFn !== undefined && valFn.body !== null && concreteFnTy?.kind === "TypeFn") {
            const rawArgs = e.inst?.call?.dictArgs ?? [];
            let subArgs: readonly TypeExpr[] = rawArgs.map(subTy);
            if (valFn.typeParams.length !== subArgs.length) {
              const inferred = inferFnValueTypeArgs(valFn, concreteFnTy);
              if (inferred !== null) subArgs = inferred;
            }
            if (valFn.typeParams.length === subArgs.length) {
              enqueueFn(valFn, subArgs, item.depth + 1, item.chain);
            }
            return;
          }
        }
        scanExpr(e.target, item);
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
            if (errorDecls.has(rn)) reachableErrors.add(rn);
            else if (errorDecls.has(rShort)) reachableErrors.add(rShort);
          }
        }
        return;
      }
      case "OptChainExpr": {
        scanExpr(e.target, item);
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
            if (errorDecls.has(rn)) reachableErrors.add(rn);
            else if (errorDecls.has(rShort)) reachableErrors.add(rShort);
          }
        }
        return;
      }

      case "IndexExpr": {
        scanExpr(e.target, item);
        scanExpr(e.index, item);
        const idxRecv = e.inst?.opCall?.recvTy ?? e.target.ty;
        if (idxRecv !== undefined && idxRecv !== null) {
          resolveAndEnqueueOperator(subTy(idxRecv), "[]", 2, item.depth, item.chain);
        }
        return;
      }

      case "CallExpr": {
        // 若 callee 是直接具名自由函数或模块限定自由函数，下方分支已按 e.inst.call.dictArgs 精确单态化，
        // 不再把未特化的 callee 节点当作独立一等函数值扫描，避免误入队未绑定泛型形参的半单态实例。
        const curModKeyForCall = item.decl.kind === "FnDecl" ? (fnModKeys.get(item.decl) ?? headKey) : headKey;
        const isDirectNamedFnCallee =
          (e.callee.kind === "IdentExpr" &&
            fnDecls.has(
              e.callee.declKey !== undefined
                ? unameOfKey(e.callee.declKey)
                : unameOfKey(declKeyOfDecl(curModKeyForCall, e.callee.name)),
            )) ||
          (e.callee.kind === "FieldExpr" &&
            e.callee.declKey !== undefined &&
            fnDecls.has(unameOfKey(e.callee.declKey)));
        if (!isDirectNamedFnCallee) {
          scanExpr(e.callee, item);
        }
        // 先计算被调目标声明以便向实参透传形参期望类型（P1-C：take_w32(W { v: 12 })）
        let callArgExpectedTys: (TypeExpr | null)[] | null = null;
        if (e.callee.kind === "IdentExpr") {
          const fnKeyPre = e.callee.declKey !== undefined
            ? unameOfKey(e.callee.declKey)
            : unameOfKey(declKeyOfDecl(curModKeyForCall, e.callee.name));
          const targetFnPre = fnDecls.get(fnKeyPre);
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
          const modFnPre = fnDecls.get(unameOfKey(e.callee.declKey));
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
        e.args.forEach((a, idx) => scanExpr(a.value, item, callArgExpectedTys?.[idx] ?? null));

        // 检测外部线程接入钩子
        if (e.callee.kind === "IdentExpr" && e.callee.name === "jenny_rt_thread_enter") {
          hasThreadEnter = true;
        }

        // 1. 自由函数调用（优先前端身份键 declKey；无 declKey 的合成单模块 AST 仅限当前模块身份键，绝不跨模块回落裸名）
        if (e.callee.kind === "IdentExpr") {
          const curModKey = item.decl.kind === "FnDecl" ? (fnModKeys.get(item.decl) ?? headKey) : headKey;
          const fnKey = e.callee.declKey !== undefined
            ? unameOfKey(e.callee.declKey)
            : unameOfKey(declKeyOfDecl(curModKey, e.callee.name));
          const targetFn = fnDecls.get(fnKey);
          if (targetFn !== undefined && targetFn.body !== null) {
            const rawArgs = e.inst?.call?.dictArgs ?? [];
            const subArgs = rawArgs.map(subTy);
            if (targetFn.typeParams.length === subArgs.length) {
              enqueueFn(targetFn, subArgs, item.depth + 1, item.chain);
            } else if (targetFn.typeParams.length > 0 && subArgs.length === 0) {
              throw new LowerUnsupportedError("MONO_UNRESOLVED_TYPE_PARAM", `泛型函数 \`${targetFn.name}\` 调用缺少单态化类型实参`, e.span);
            }
          }
        }

        // 2. 方法 / 关联函数 / 模块限定自由函数调用
        if (e.callee.kind === "FieldExpr") {
          if (e.callee.declKey !== undefined) {
            const modFn = fnDecls.get(unameOfKey(e.callee.declKey));
            if (modFn !== undefined && modFn.body !== null) {
              const subArgs = (e.inst?.call?.dictArgs ?? []).map(subTy);
              if (modFn.typeParams.length === subArgs.length) {
                enqueueFn(modFn, subArgs, item.depth + 1, item.chain);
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
          const ownerKey = recvConcrete !== null
            ? implTargetHeadKey(recvConcrete)
            : resolvedStaticHead !== null
              ? implTargetHeadKey(resolvedStaticHead)
              : null;

          // 对静态关联函数调用（如 `Cnt.new()` / `A.mk()` / `m.AliasS.mk()` / `BoxI.mk(5)`），使用展开后的具体目标类型作为 selfType，
          // 确保单态化函数表与发射端 tryFindMonoMethod 键一致
          const effectiveSelfTy: TypeExpr | null = recvConcrete !== null
            ? recvConcrete
            : resolvedStaticHead !== null &&
                ownerKey !== null &&
                (input.query.structs.has(ownerKey) || input.query.enums.has(ownerKey) || errorDecls.has(ownerKey))
              ? resolvedStaticHead
              : null;
          if (ownerKey !== null && errorDecls.has(ownerKey)) {
            reachableErrors.add(ownerKey);
          }

          if (recvConcrete !== null) {
            if (mName === "hash") recordDerivedTrait("Hash", recvConcrete);
            if (mName === "eq") recordDerivedTrait("Eq", recvConcrete);
            if (mName === "cmp") recordDerivedTrait("Ord", recvConcrete);
            if (mName === "clone") recordDerivedTrait("Clone", recvConcrete);
            if (mName === "default") recordDerivedTrait("Default", recvConcrete);
          } else if (mName === "default" && resolvedStaticHead !== null) {
            // 关闭 D442：类型集泛型体内 `T.default()` 经 subTy 展开为具体类型后须同步登记派生 Default
            recordDerivedTrait("Default", effectiveSelfTy ?? resolvedStaticHead);
          }

          if (ownerKey !== null) {
            const tryEnqueueForOwner = (candOwnerKey: string, candSelfTy: TypeExpr | null): boolean => {
              // 先查固有 impl 方法（多特化 impl 时按具体宿主类型精确/合一匹配）
              const inhList = [
                ...(inherentMethods.get(`${candOwnerKey}.${mName}`) ?? []),
                ...(candOwnerKey !== "*" ? (inherentMethods.get(`*.${mName}`) ?? []) : []),
              ];
              const inh = pickMatchingImpl(inhList, candSelfTy, true);
              if (inh !== undefined && inh.fn.body !== null) {
                const implEnv = bindImplTypeParams(inh.impl, candSelfTy, explicitImplArgs, subTy);
                const dictArgs = (e.inst?.call?.dictArgs ?? []).map(subTy);
                if (inh.fn.typeParams.length === dictArgs.length) {
                  enqueueFn(inh.fn, dictArgs, item.depth + 1, item.chain, {
                    kind: "method",
                    ownerTypeKey: candOwnerKey,
                    selfType: candSelfTy,
                    extraEnv: implEnv,
                    implDecl: inh.impl,
                  });
                }
                return true;
              }
              // 再查 Trait impl（含继承的 Trait 默认方法与不相交特化）
              for (const [traitKey, list] of traitImpls) {
                const ownerHits = list.filter((x) => x.targetKey === candOwnerKey || x.targetKey === "*");
                const hit = pickMatchingImpl(ownerHits, candSelfTy, true);
                if (hit === undefined) continue;
                const implFn = hit.impl.members.find((m): m is FnDecl => m.kind === "FnDecl" && m.name === mName);
                const traitDecl = traits.get(traitKey);
                const defFn = implFn ?? traitDecl?.members.find((m): m is FnDecl => m.kind === "FnDecl" && m.name === mName && m.body !== null);
                if (defFn !== undefined && defFn.body !== null) {
                  const implEnv = bindImplTypeParams(hit.impl, candSelfTy, explicitImplArgs, subTy);
                  const dictArgs = (e.inst?.call?.dictArgs ?? []).map(subTy);
                  if (defFn.typeParams.length === dictArgs.length) {
                    enqueueFn(defFn, dictArgs, item.depth + 1, item.chain, {
                      kind: implFn !== undefined ? "method" : "trait_default",
                      ownerTypeKey: candOwnerKey,
                      traitKey,
                      selfType: candSelfTy,
                      extraEnv: implEnv,
                      implDecl: hit.impl,
                    });
                  }
                  return true;
                }
              }
              return false;
            };
            const foundDirect = tryEnqueueForOwner(ownerKey, effectiveSelfTy);
            // 设计卡 FC-10（P-38）：mut []T 未命中专属方法时单向回退查找 impl [Trait for] []T 只读切片方法
            if (!foundDirect && effectiveSelfTy !== null && effectiveSelfTy.kind === "TypeSlice" && effectiveSelfTy.mutable) {
              const roSliceTy: TypeExpr = { kind: "TypeSlice", elem: effectiveSelfTy.elem, span: effectiveSelfTy.span };
              tryEnqueueForOwner(implTargetHeadKey(roSliceTy), roSliceTy);
            }
          }
        }
        return;
      }

      case "ConstructExpr": {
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
          resolvedRecordTy = refineExpectedNominal(rawConcrete, expectedTy);
          recordTypeInstance(resolvedRecordTy, new Set());
        } else if (e.head.kind === "ArrayHead") {
          scanExpr(e.head.len, item);
          recordTypeInstance(subTy(e.head.elem), new Set());
        }
        if (e.init.kind === "FieldInits") {
          // 扫描结构体 / 枚举记录变体 / 错误记录变体的显式字段与省略字段默认表达式（含 P1-C 字段期望类型下推）
          if (e.head.kind === "RecordHead") {
            const provided = new Set(e.init.items.map((fi) => fi.name));
            const resConcrete = resolvedRecordTy ?? (e.ty !== undefined ? refineExpectedNominal(subTy(e.ty), expectedTy) : null);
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
              for (const fi of e.init.items) scanExpr(fi.value, item, fieldExpMap.get(fi.name) ?? null);
              const defItem: WorkItem = { ...item, typeEnv: defEnv, typeParams: stDecl.typeParams, selfType: resConcrete };
              for (const m of stDecl.members) {
                if (m.kind === "FieldDecl" && !provided.has(m.name) && m.default !== null) {
                  scanExpr(m.default, defItem, fieldExpMap.get(m.name) ?? null);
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
                  for (const fi of e.init.items) scanExpr(fi.value, item, fieldExpMap.get(fi.name) ?? null);
                  const defItem: WorkItem = { ...item, typeEnv: defEnv, typeParams: enDecl.typeParams, selfType: resConcrete };
                  for (const rf of vDecl.recordPayload) {
                    if (!provided.has(rf.name) && rf.default !== null) {
                      scanExpr(rf.default, defItem, fieldExpMap.get(rf.name) ?? null);
                    }
                  }
                } else {
                  for (const fi of e.init.items) scanExpr(fi.value, item);
                }
              } else {
                for (const fi of e.init.items) scanExpr(fi.value, item);
                let errOwnerName: string | null = errorDecls.has(targetName) ? targetName : null;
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
                    if (errorDecls.has(rn)) errOwnerName = rn;
                    else if (errorDecls.has(rShort)) errOwnerName = rShort;
                  }
                  if (errOwnerName === null && errorDecls.has(e.head.type.path[e.head.type.path.length - 2]!)) {
                    errOwnerName = e.head.type.path[e.head.type.path.length - 2]!;
                  }
                }
                if (errOwnerName !== null && e.head.type.path.length >= 2) {
                  reachableErrors.add(errOwnerName);
                  const errEntry = errorDecls.get(errOwnerName)!;
                  const vName = e.head.type.path[e.head.type.path.length - 1]!;
                  const vDecl = errEntry.decl.variants.find((v) => v.name === vName);
                  if (vDecl !== undefined && vDecl.recordPayload !== null) {
                    const defItem: WorkItem = { ...item, typeEnv: new Map(), typeParams: [], selfType: null };
                    for (const rf of vDecl.recordPayload) {
                      if (!provided.has(rf.name) && rf.default !== null) {
                        scanExpr(rf.default, defItem);
                      }
                    }
                  }
                }
              }
            }
          } else {
            for (const fi of e.init.items) scanExpr(fi.value, item);
          }
        } else if (e.init.kind === "PosInits") {
          for (const it of e.init.items) scanExpr(it, item);
        } else {
          scanExpr(e.init.value, item);
        }
        return;
      }

      case "NewExpr": {
        if (e.head.ctor === "stack") usesFrameStack = true;
        if (e.head.ctor === "arena") usesArena = true;
        if (e.head.ctor === "handle") usesHandle = true;
        if (e.head.ctor === "gc") usesGc = true;
        if (e.head.ctor === "shared") hasTlsOrShared = true;
        for (const opt of e.options) {
          scanExpr(opt.value, item);
        }
        const peeledNew = peelExpectedForValue(expectedTy);
        const innerExp = peeledNew?.kind === "TypeRef" ? peeledNew.inner : null;
        scanExpr(e.operand, item, innerExp);
        // E0345-P49：`new heap <val>` / `new gc <val>` 的节点类型本身已为 `heap dyn Trait` / `gc dyn Trait` 时记录具体擦除虚表
        if (e.ty !== undefined && e.operand.ty !== undefined) {
          const newConcrete = subTy(e.ty);
          if (
            newConcrete.kind === "TypeRef" &&
            (newConcrete.ctor === "heap" || (newConcrete.ctor === "gc" && !newConcrete.params.includes("weak"))) &&
            newConcrete.inner.kind === "TypeDyn"
          ) {
            recordVTable(subTy(e.operand.ty), newConcrete.inner.target, item.depth, item.chain);
          }
        }
        return;
      }

      case "ArrayLitExpr": {
        const peeledArr = peelExpectedForValue(expectedTy);
        const elemExp = peeledArr?.kind === "TypeArray" || peeledArr?.kind === "TypeSlice" ? peeledArr.elem : null;
        for (const x of e.items) scanExpr(x, item, elemExp);
        return;
      }
      case "TupleExpr": {
        const peeledTup = peelExpectedForValue(expectedTy);
        e.items.forEach((x, idx) => scanExpr(x, item, peeledTup?.kind === "TypeTuple" ? (peeledTup.items[idx] ?? null) : null));
        return;
      }

      case "IfExpr":
        scanExpr(e.cond, item);
        scanBlock(e.then, item, expectedTy);
        if (e.elseBranch !== null) {
          if (e.elseBranch.kind === "Block") scanBlock(e.elseBranch, item, expectedTy);
          else scanExpr(e.elseBranch, item, expectedTy);
        }
        return;

      case "MatchExpr":
        scanExpr(e.scrutinee, item);
        for (const arm of e.arms) {
          if (arm.guard !== null) scanExpr(arm.guard, item);
          if (arm.body.kind === "Block") scanBlock(arm.body, item, expectedTy);
          else scanExpr(arm.body, item, expectedTy);
        }
        return;

      case "CatchExpr":
        scanExpr(e.inner, item);
        if (e.body.kind === "Block") scanBlock(e.body, item, expectedTy);
        else scanExpr(e.body, item, expectedTy);
        return;

      case "ClosureExpr":
        for (const cap of e.captures) {
          if (cap.init !== null) scanExpr(cap.init, item);
        }
        for (const p of e.params) {
          if (p.type !== null) recordTypeInstance(subTy(p.type), new Set());
        }
        if (e.ret !== null) recordTypeInstance(subTy(e.ret.type), new Set());
        if (e.body.kind === "Block") scanBlock(e.body, item);
        else scanExpr(e.body, item);
        return;

      case "AwaitExpr":
        hasAsyncOrConcurrency = true;
        scanExpr(e.inner, item);
        return;

      case "SpinExpr":
        if (e.cond !== null) scanExpr(e.cond, item);
        scanBlock(e.then, item);
        if (e.elseBranch !== null) scanBlock(e.elseBranch, item);
        return;
    }
  }

  function scanStmt(s: Stmt, item: WorkItem): void {
    const subTy = (t: TypeExpr): TypeExpr =>
      substWithEnv(t, item.typeEnv, item.selfType, input.query, item.typeParams, item.traitKey);
    switch (s.kind) {
      case "AnnotatedStmt":
        scanStmt(s.stmt, item);
        return;
      case "ValStmt":
      case "VarStmt": {
        const annTy = s.typeAnn !== null ? subTy(s.typeAnn) : null;
        if (annTy !== null) recordTypeInstance(annTy, new Set());
        scanExpr(s.value, item, annTy);
        return;
      }
      case "AssignStmt": {
        for (const seg of s.target.path) {
          if (seg.kind === "index") scanExpr(seg.index, item);
        }
        scanExpr(s.value, item);
        // D405：用户 `[]=` 与只读 self 复合赋值 `op=` 入队单态化（优先消费检查器 s.inst.opCall.recvTy）
        if (s.inst?.opCall?.recvTy !== undefined && s.inst.opCall.recvTy !== null) {
          const opRecv = subTy(s.inst.opCall.recvTy);
          if (s.op === "=" && s.target.path.length > 0 && s.target.path[s.target.path.length - 1]!.kind === "index") {
            resolveAndEnqueueOperator(opRecv, "[]=", 3, item.depth, item.chain);
          } else if (s.op !== "=") {
            resolveAndEnqueueOperator(opRecv, s.op.slice(0, -1), 2, item.depth, item.chain);
          }
        }
        return;
      }
      case "GuardStmt":
        scanExpr(s.cond, item);
        scanBlock(s.elseBlock, item);
        return;
      case "WhileStmt":
        scanExpr(s.cond, item);
        scanBlock(s.body, item);
        return;
      case "ForStmt":
        scanExpr(s.iter, item);
        scanBlock(s.body, item);
        return;
      case "ReturnStmt": {
        const retExp = item.decl.kind === "FnDecl" && item.decl.ret !== null ? subTy(item.decl.ret.type) : null;
        if (s.value !== null) scanExpr(s.value, item, retExp);
        return;
      }
      case "RaiseStmt":
      case "YieldStmt":
        scanExpr(s.value, item);
        return;
      case "BreakStmt":
      case "ContinueStmt":
        return;
      case "MaskStmt":
      case "UncheckStmt":
        scanBlock(s.body, item);
        return;
      case "RcheckStmt":
        usesHandle = true;
        scanBlock(s.body, item);
        return;
      case "DropStmt":
        scanExpr(s.target, item);
        return;
      case "ExprStmt":
        scanExpr(s.expr, item);
        return;
    }
  }

  function scanBlock(block: Block, item: WorkItem, expectedTy?: TypeExpr | null): void {
    for (const s of block.stmts) scanStmt(s, item);
    if (block.tail !== null) scanExpr(block.tail, item, expectedTy);
  }

  // 主迭代 BFS 工作循环（严禁递归调用）
  let head = 0;
  while (head < queue.length) {
    const item = queue[head++]!;
    if (item.decl.kind === "FnDecl") {
      const subTy = (t: TypeExpr): TypeExpr =>
        substWithEnv(t, item.typeEnv, item.selfType, input.query, item.typeParams, item.traitKey);
      for (const p of item.decl.params) {
        if (p.type !== null) recordTypeInstance(subTy(p.type), new Set());
      }
      if (item.decl.ret !== null) {
        recordTypeInstance(subTy(item.decl.ret.type), new Set());
        if (item.decl.ret.error?.kind === "ErrorSingle") reachableErrors.add(nomName(item.decl.ret.error.target));
        else if (item.decl.ret.error?.kind === "ErrorUnion") {
          for (const et of item.decl.ret.error.targets) reachableErrors.add(nomName(et));
        }
      }
      for (const c of item.decl.contracts) {
        scanExpr(c.expr, item);
        if (c.kind === "RequiresClause" && c.elseExpr !== null) scanExpr(c.elseExpr, item);
      }
      // 设计卡 FC-10：同步扫描配对外部 .jni 蓝图契约（如 E0114-P25 ensures result.len() == 0）
      if (input.blueprintContracts !== undefined) {
        const bpOwner = item.selfType !== null && item.selfType.kind === "TypeName" ? nomName(item.selfType) : null;
        const bpDecl = (bpOwner !== null ? input.blueprintContracts.get(`${bpOwner}.${item.decl.name}`) : undefined)
          ?? input.blueprintContracts.get(item.decl.name);
        if (bpDecl !== undefined && bpDecl !== item.decl) {
          for (const c of bpDecl.contracts) {
            scanExpr(c.expr, item);
            if (c.kind === "RequiresClause" && c.elseExpr !== null) scanExpr(c.elseExpr, item);
          }
        }
      }
      const fnRetExp = item.decl.ret !== null ? subTy(item.decl.ret.type) : null;
      if (item.decl.body !== null) scanBlock(item.decl.body, item, fnRetExp);
    } else if (item.decl.kind === "StructDecl") {
      const subTy = (t: TypeExpr): TypeExpr =>
        substWithEnv(t, item.typeEnv, item.selfType, input.query, item.typeParams, item.traitKey);
      for (const m of item.decl.members) {
        if (m.kind === "InvariantClause") {
          scanExpr(m.expr, item);
        } else if (m.kind === "InvariantBlock") {
          for (const ie of m.exprs) scanExpr(ie, item);
        } else if (m.kind === "FieldDecl" && m.default !== null) {
          scanExpr(m.default, item, subTy(m.type));
        }
      }
    } else if (item.decl.kind === "BlueprintTestBlock") {
      scanBlock(item.decl.body, item);
    } else {
      scanExpr(item.decl.expr, item);
    }
  }

  // 收集可达错误变体并构建按 u64 升序排列的 __jn_error_registry（FC-13 碰撞失败关闭）
  const errorRegistry = buildErrorRegistry(reachableErrors, errorDecls, input.query.pkgRootId);

  return {
    ptrBytes: layoutRegistry.ptrBytes,
    fns: [...fnMap.values()],
    structs: [...structMap.values()],
    enums: [...enumMap.values()],
    derivedTraits: [...derivedMap.values()],
    operatorFns,
    vtables: [...vtableMap.values()],
    dynTraitKeys: [...reachableDynTraits],
    errorRegistry,
    layouts: layoutRegistry.allInTopoOrder(),
    usage: {
      usesFrameStack,
      usesArena,
      usesHandle,
      usesGc,
      hasExportC,
      hasImportC,
      hasThreadEnter,
      hasAsyncOrConcurrency,
      hasTlsOrShared,
    },
  };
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
