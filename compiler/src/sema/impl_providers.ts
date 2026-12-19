// ============================================================================
// sema/impl_providers —— 编译器唯一的只读提供者解析表 ImplProviderTable 生产与查询模块（R2p）
//
// 依据：docs/plan/2026-12-19_impl_provider_table_design.md（P1–P5 全选 A）；
//       docs/handoff/T-20261219-front-r2p-impl-provider-table.md。
//
// 架构不变量：
//   1. 全仓唯一保有 `inherentMethodCoversTraitImpl` 与 `inherentImplCoversTraitImpl`（E43 规则 10 守卫）；
//   2. 中立纯语义层，仅依赖 core/{ast,drop_hook,operator_attr}.ts 与 sema/{bound_alias,builtin_index,builtins,impl_pat,type_names,type_subst}.ts，
//      零 verify/ / backend/ / module/ / const_eval.ts 依赖，零模块级可变状态（E37 / E43 合规）；
//   3. 整包按确定性顺序单次结算一次，换入口文件、换模块扫描顺序产出逐键一致的表；
//   4. 表本体仅含稳定字符串键与只读值（不含 AST 引用，兼容未来 .jnsum v3）；内存旁挂 `runtime` 映射供各消费层零重算取得 FnDecl / ImplPat / theta；
//   5. 双入口隔离（检查入口按查询方过滤可见性且仅暴露 autoDeriveBlocked 布尔；执行入口暴露全表并按目标模式精确识别 reported 失败关闭）。
// ============================================================================

import {
  declKeyOf,
  lastTypeArgs,
  moduleKeyIn,
  moduleKeyOf,
  splitPkgModKey,
  traitDeclKeyOfImpl,
  type AssocTypeBinding,
  type EnumDecl,
  type Expr,
  type FnDecl,
  type ImplDecl,
  type ModuleFile,
  type StructDecl,
  type TraitDecl,
  type TypeAliasDecl,
  type TypeExpr,
  type TypeName,
  type TypeParam,
} from "../core/ast.ts";
import { hasOperatorAttr, operatorOf, ownOperatorOf, traitMemberOf } from "../core/operator_attr.ts";
import type { SourceSpan } from "../frontend/span.ts";
import { buildBoundAliasContextFromFiles, canonImplBoundsSuffix, type BoundAliasContext } from "./bound_alias.ts";
import { BASE_BUILTIN_INDEX } from "./builtin_index.ts";
import { BUILTIN_TRAITS, NOMINAL_BUILTIN_TYPES, PRELUDE_BUILTIN_NAMES } from "./builtins.ts";
import {
  matchPat,
  normHead,
  patBucket,
  patOfType,
  recvBucketOf,
  serPat,
  stableTypeHeadKey,
  type ImplPat,
} from "./impl_pat.ts";
import { declKeyOfDecl, nomName, unameOfKey } from "./type_names.ts";
import {
  canonicalImplPairKey,
  expandAliasWithMap,
  implTargetHeadKey,
  mergeTraitDeclContracts,
  resolveImplTargetType,
  substSelfType,
  substTypeParamsStatic,
  type AssocBindingEntry,
  type AssocTypeIndex,
} from "./type_subst.ts";

// ============================================================================
// 1. 公共数据结构（表本体不含 AST 引用；内存旁挂 runtime 对照表）
// ============================================================================

export type ImplKey = string;
export type FnKey = string;

export interface ProviderSlot {
  readonly kind: "own" | "inherent" | "default" | "missing";
  readonly providerFn: FnKey | null;
  readonly op: { readonly symbol: string; readonly arity: number } | null;
  /** 当 `kind === "inherent"` 时，记录提供实现的覆盖固有 impl 键与形参替换表 */
  readonly inherentImplKey?: ImplKey;
  readonly inherentTheta?: ReadonlyMap<string, TypeExpr>;
}

export type ReportedReason = "parse" | "bad_head" | "e0115" | "p2_e0513" | "malformed";

export interface ImplEntry {
  readonly implKey: ImplKey;
  readonly pkgId: string;
  readonly modKey: string;
  /** 固有 impl 为 null；trait impl 为稳定声明键（用户 trait 为 `<modKey>:<Name>`，内建 trait 为裸名如 `"Eq"`） */
  readonly traitDeclKey: string | null;
  /** 展开别名后的稳定类型头分桶键（用户类型为 `<modKey>:<Name>`，内建/原语为规范头名，切片为 `[]T`/`mut []T`，数组为 `[N]T` 等） */
  readonly targetHead: string;
  readonly exposure: "external" | "hidden";
  readonly status: "ok" | "reported";
  readonly reportedReason?: ReportedReason;
  readonly slots: ReadonlyMap<string, ProviderSlot>;
  readonly assoc: ReadonlyMap<string, TypeExpr>;
}

export interface AutoDeriveBlockedFlags {
  readonly eq: boolean;
  readonly debug: boolean;
}

export interface P2OrphanEqViolation {
  readonly implKey: ImplKey;
  readonly impl: ImplDecl;
  readonly modKey: string;
  readonly pkgId: string;
  readonly traitName: string;
  readonly targetDesc: string;
  readonly span: SourceSpan;
}

export interface ImplRuntimeMeta {
  readonly implKey: ImplKey;
  readonly decl: ImplDecl;
  readonly forType: TypeExpr;
  readonly targetPat: ImplPat;
  readonly tps: readonly string[];
  readonly traitDecl: TraitDecl | null;
  readonly isJniOnlyModule: boolean;
  /** 当槽位 `kind === "inherent"` 时，记录 `matchPat(inhPat, rigidTraitTarget)` 产出的固有形参代换表 */
  readonly inherentCoverThetas: ReadonlyMap<string, ReadonlyMap<string, TypeExpr>>;
  /** 保留完整 AssocTypeBinding（含 span），供检查器与 AssocTypeIndex 复用 */
  readonly assocBindings: ReadonlyMap<string, AssocTypeBinding>;
  /** 供 Hash/Ord 成对检查在 reported 条目上避免追加新级联 E0511（第 0 步核对补充 #5） */
  readonly representsEqSource: boolean;
}

export interface ImplProviderRuntimeLookup {
  readonly fnByKey: ReadonlyMap<FnKey, FnDecl>;
  readonly fnModKeyByKey: ReadonlyMap<FnKey, string>;
  readonly implByKey: ReadonlyMap<ImplKey, ImplDecl>;
  readonly implKeyByDecl: ReadonlyMap<ImplDecl, ImplKey>;
  readonly entryMeta: ReadonlyMap<ImplKey, ImplRuntimeMeta>;
  readonly typeAliases: ReadonlyMap<string, TypeAliasDecl>;
  readonly traitsByDeclKey: ReadonlyMap<string, TraitDecl>;
  readonly boundAliasCtx: BoundAliasContext;
  readonly typeOwnerPkg: ReadonlyMap<string, string>;
  readonly p2Violations: readonly P2OrphanEqViolation[];
  readonly p2ViolationByDecl: ReadonlyMap<ImplDecl, P2OrphanEqViolation>;
  readonly evalConstInt?: (e: Expr) => number | null;
}

export interface ImplProviderTable {
  readonly targetPtrBytes: 4 | 8;
  readonly byImpl: ReadonlyMap<ImplKey, ImplEntry>;
  readonly byHead: ReadonlyMap<string, readonly ImplKey[]>;
  readonly autoDeriveBlocked: ReadonlyMap<string, AutoDeriveBlockedFlags>;
  /** 内存旁挂映射（不进可序列化 .jnsum v3 表体） */
  readonly runtime: ImplProviderRuntimeLookup;
}

export interface SettleModuleInput {
  readonly modKey: string;
  readonly pkgId: string;
  readonly core: ModuleFile;
  /** 若该模块有 CanonicalModule.externalView，提供其对外视图的 ImplDecl 集合用于准确判定 exposure */
  readonly externalView?: ModuleFile | null;
  /** 纯 .jni 独立名字解析中出错的 TypeName 节点 */
  readonly bpErroredTypes?: ReadonlySet<TypeName>;
  /** 该模块是否存在阻断性解析错误（parseDiags.length > 0） */
  readonly hasParseError?: boolean;
  /** Phase 2c 配对检查报出 E0115 的源码位置集合（用于标记对应 impl 为 status: "reported"） */
  readonly e0115Spans?: readonly SourceSpan[];
  /** 是否为仅有 .jni 蓝图、无 .jn 实现文件的纯蓝图模块 */
  readonly isBlueprintOnly?: boolean;
}

export interface SettleImplProvidersOptions {
  readonly targetPtrBytes?: 4 | 8;
  readonly evalConstInt?: (e: Expr) => number | null;
}

// ============================================================================
// 2. 全仓唯一固有覆盖判定（模块私有，严禁导出；E43 规则 10 守卫）
// ============================================================================

/**
 * P1（G-66 = A）+ Q3=A 唯一固有方法跨模块/跨包提供者资格判定：
 * - `pub` 固有方法可跨包充当 trait `impl` 的提供者；
 * - `pkg` 与模块私有（`null`/`undefined`）固有方法仅在同模块或同非空 `pkgId` 包内充当提供者，跨包一律返回 `false`。
 */
function inherentMethodCoversTraitImpl(
  inherentModKey: string,
  inherentVis: "pub" | "pkg" | null | undefined,
  traitImplModKey: string,
): boolean {
  if (inherentVis === "pub") return true;
  if (inherentModKey === traitImplModKey) return true;
  const iPkg = splitPkgModKey(inherentModKey).pkgId;
  const uPkg = splitPkgModKey(traitImplModKey).pkgId;
  return iPkg !== "" && iPkg === uPkg;
}

/**
 * R03 §1.5 IT-4(e) + P1 唯一“固有 impl 涵盖 trait impl”判定：
 * 先判模块/包提供者资格，再把 trait impl 的目标 `τ` 替换为刚性哨兵后做单向 `matchPat` 匹配；
 * 若匹配成功，将固有 impl 形参绑定写入 `thetaOut`（若提供）。
 */
function inherentImplCoversTraitImpl(
  inherentPat: ImplPat,
  inherentTps: ReadonlySet<string>,
  inherentModKey: string,
  inherentVis: "pub" | "pkg" | null | undefined,
  traitImpl: ImplDecl,
  traitTarget: TypeExpr,
  traitImplModKey: string,
  aliases: ReadonlyMap<string, TypeAliasDecl>,
  ptrBytes: 4 | 8,
  evalConstInt?: (e: Expr) => number | null,
  thetaOut?: Map<string, TypeExpr>,
): boolean {
  if (!inherentMethodCoversTraitImpl(inherentModKey, inherentVis, traitImplModKey)) return false;
  const rigidTarget =
    traitImpl.typeParams.length > 0
      ? substTypeParamsStatic(
          traitTarget,
          traitImpl.typeParams,
          traitImpl.typeParams.map((tp) => ({
            kind: "TypeName" as const,
            path: [`\0rigid:${tp.name}`],
            segArgs: [[]],
            span: tp.span,
          })),
          undefined,
          { substConstArgs: true },
        )
      : traitTarget;
  const env = thetaOut ?? new Map<string, TypeExpr>();
  return matchPat(inherentPat, rigidTarget, env, inherentTps, aliases, ptrBytes, evalConstInt, stableTypeHeadKey);
}

// ============================================================================
// 3. 辅助判定与稳定键构造
// ============================================================================

const BUILTIN_PRIMITIVE_AND_HOST_HEADS: ReadonlySet<string> = new Set([
  "i8", "i16", "i32", "i64", "i128", "isize",
  "u8", "u16", "u32", "u64", "u128", "usize",
  "f16", "f32", "f64", "bool", "char", "str", "String", "literal", "void", "never",
  "Vec", "SlotBuf", "SlotPut", "InlineBuf", "BumpArena", "AnyError", "Phantom",
  "Range", "RangeInclusive", "Ordering", "FaultCode", "StringBuf",
  "BoundsError", "CastError", "StrError", "ArenaError", "HandleError", "FmtError",
  ...PRELUDE_BUILTIN_NAMES,
  ...NOMINAL_BUILTIN_TYPES,
]);

function isBuiltinDefaultFn(fn: FnDecl): boolean {
  return (
    fn.attrs?.some(
      (a) =>
        a.name === "builtin" &&
        a.args.some((arg) => arg.kind === "ident" && arg.text === "builtin_default"),
    ) === true
  );
}

function mergeTraitDeclWithAttrs(prev: TraitDecl | undefined, next: TraitDecl): TraitDecl {
  const base = mergeTraitDeclContracts(prev, next);
  if (prev === undefined || prev === next) return base;
  const prevFns = new Map<string, FnDecl>();
  for (const m of prev.members) {
    if (m.kind === "FnDecl") prevFns.set(m.name, m);
  }
  let changed = false;
  const members = base.members.map((m) => {
    if (m.kind !== "FnDecl") return m;
    const pm = prevFns.get(m.name);
    if (pm === undefined) return m;
    const mergedAttrs = !hasOperatorAttr(m) && hasOperatorAttr(pm) ? [...m.attrs, ...pm.attrs] : m.attrs;
    const mergedBody = m.body ?? pm.body;
    if (mergedAttrs !== m.attrs || mergedBody !== m.body) {
      changed = true;
      return { ...m, attrs: mergedAttrs, body: mergedBody };
    }
    return m;
  });
  return changed ? { ...base, members } : base;
}

function spanKey(s: SourceSpan): string {
  return `${s.file}:${s.startLine}:${s.startCol}:${s.endLine}:${s.endCol}`;
}

function typeHasErroredNode(t: TypeExpr | null, errored: ReadonlySet<TypeName> | undefined): boolean {
  if (t === null || errored === undefined || errored.size === 0) return false;
  switch (t.kind) {
    case "TypeName":
      if (errored.has(t)) return true;
      return t.segArgs.some((seg) => seg.some((a) => typeHasErroredNode(a, errored)));
    case "TypeNullable":
    case "TypeRef":
      return typeHasErroredNode(t.inner, errored);
    case "TypeArray":
    case "TypeSlice":
      return typeHasErroredNode(t.elem, errored);
    case "TypeTuple":
      return t.items.some((x) => typeHasErroredNode(x, errored));
    case "TypeFn":
      return t.params.some((x) => typeHasErroredNode(x, errored)) || typeHasErroredNode(t.ret.type, errored);
    case "TypeDyn":
      return typeHasErroredNode(t.target, errored);
    case "TypeResult":
      return typeHasErroredNode(t.ok, errored);
    case "TypeConstArg":
      return false;
  }
}

/** 按稳定 declKey 生成与 GlobalImplEntry.canonicalKey 同口径的 ImplKey（不依赖 activeNames） */
export function computeStableImplKey(
  modKey: string,
  d: ImplDecl,
  typeAliases: ReadonlyMap<string, TypeAliasDecl>,
  boundAliasCtx?: BoundAliasContext,
): ImplKey {
  const pairKey = canonicalImplPairKey(d, typeAliases, stableTypeHeadKey);
  const boundsSuffix = canonImplBoundsSuffix(d, boundAliasCtx);
  return `${modKey}|${pairKey}${boundsSuffix}`;
}

/**
 * 从统一只读表中按 ImplDecl 查找对应的已结算 ImplEntry：
 * 优先按 AST 对象身份 O(1) 命中；若调用方持有未合并的原始 .jni/.jn 节点（如 gen.ts / 独立单测），
 * 按稳定语义键 `computeStableImplKey(modKey, d)` 回退查找，保证全五层同源不丢槽。
 */
export function entryForImplDecl(
  table: ImplProviderTable,
  d: ImplDecl,
  modKey?: string,
): ImplEntry | undefined {
  const direct = table.runtime.implKeyByDecl.get(d);
  if (direct !== undefined) return table.byImpl.get(direct);
  if (modKey === undefined) return undefined;
  const stable = computeStableImplKey(modKey, d, table.runtime.typeAliases, table.runtime.boundAliasCtx);
  const cands: ImplEntry[] = [];
  const baseHit = table.byImpl.get(stable);
  if (baseHit !== undefined) cands.push(baseHit);
  const prefix = `${stable}@`;
  for (const [k, entry] of table.byImpl) {
    if (k.startsWith(prefix)) cands.push(entry);
  }
  if (cands.length === 0) return undefined;
  if (cands.length === 1) return cands[0];
  // 同模块存在多个同结构 impl（如重复定义触发 E0317 或多固有块）：按源码精确位置对齐，再按成员名匹配
  const bySpan = cands.find((e) => {
    const sp = table.runtime.implByKey.get(e.implKey)?.span;
    return sp !== undefined && sp.startLine === d.span.startLine && sp.startCol === d.span.startCol;
  });
  if (bySpan !== undefined) return bySpan;
  const dMems = d.members.filter((m): m is FnDecl => m.kind === "FnDecl");
  if (dMems.length > 0) {
    const byMems = cands.find((e) => dMems.every((m) => e.slots.has(m.name)));
    if (byMems !== undefined) return byMems;
  }
  return cands[0];
}

function normalizeStableHead(
  forType: TypeExpr,
  fallbackTarget: TypeName,
  ptrBytes: 4 | 8,
): string {
  if (forType.kind === "TypeName") {
    return normHead(stableTypeHeadKey(forType), ptrBytes);
  }
  if (forType.kind === "TypeSlice") return forType.mutable ? "mut []T" : "[]T";
  if (forType.kind === "TypeArray") return "[N]T";
  if (forType.kind === "TypeFn") return "fn";
  if (forType.kind === "TypeNullable" || forType.kind === "TypeRef") {
    return normalizeStableHead(forType.inner, fallbackTarget, ptrBytes);
  }
  return "*";
}

function stableHeadForAutoDerive(
  forType: TypeExpr,
  fallbackTarget: TypeName,
  ptrBytes: 4 | 8,
): string {
  if (forType.kind === "TypeName") return normHead(stableTypeHeadKey(forType), ptrBytes);
  if (forType.kind === "TypeTuple") return "__tuple__";
  if (forType.kind === "TypeNullable") return "__nullable__";
  return normalizeStableHead(forType, fallbackTarget, ptrBytes);
}

function checkImplTargetMalformed(
  d: ImplDecl,
  rawOwnerT: TypeExpr,
  ownerT: TypeExpr,
  targetPat: ImplPat,
  tpSet: ReadonlySet<string>,
  knownHead: (n: string) => boolean,
  implicit: ReadonlySet<string>,
): boolean {
  if (d.bpTargetUnresolved === true) return true;
  if (implicit.size > 0) return true;
  if (targetPat.k === "p") return true; // IT-1(d): 裸 impl 形参
  const used = new Set<string>();
  const walkP = (p: ImplPat): void => {
    if (p.k === "p") used.add(p.name);
    for (const key of ["args", "items", "params"] as const) {
      const sub = (p as unknown as Record<string, unknown>)[key];
      if (Array.isArray(sub)) {
        for (const s of sub) {
          if (s !== null && typeof s === "object" && "k" in s) {
            if ((s as { k: string }).k === "c") {
              const c = s as { s: string; bind: boolean };
              if (c.bind) used.add(c.s);
            } else {
              walkP(s as ImplPat);
            }
          }
        }
      }
    }
    for (const key of ["elem", "inner", "ret", "ok"] as const) {
      const sub = (p as unknown as Record<string, unknown>)[key];
      if (sub !== null && typeof sub === "object" && "k" in (sub as object)) walkP(sub as ImplPat);
    }
  };
  walkP(targetPat);
  if (targetPat.k === "arr" && targetPat.bindLen) used.add(targetPat.len);
  for (const n of tpSet) {
    if (!used.has(n)) return true; // IT-1(a)
  }
  const hasProj = (t: TypeExpr): boolean => {
    if (t.kind === "TypeDyn") {
      return t.target.segArgs.some((s) => s.some(hasProj));
    }
    if (t.kind === "TypeName" && t.path.length > 1) {
      const segs = t.declKey !== undefined ? (t.declSegs ?? t.path.length) : t.path.length;
      if (segs < t.path.length) return true;
      if (t.declKey === undefined && (tpSet.has(t.path[0]!) || !knownHead(stableTypeHeadKey(t)))) return true;
    }
    if (t.kind === "TypeName") {
      return t.segArgs.some((s) => s.some(hasProj));
    }
    if (t.kind === "TypeNullable" || t.kind === "TypeRef") return hasProj(t.inner);
    if (t.kind === "TypeArray" || t.kind === "TypeSlice") return hasProj(t.elem);
    if (t.kind === "TypeTuple") return t.items.some(hasProj);
    if (t.kind === "TypeFn") return t.params.some(hasProj) || hasProj(t.ret.type);
    if (t.kind === "TypeResult") return hasProj(t.ok);
    return false;
  };
  if (hasProj(rawOwnerT) || hasProj(ownerT)) return true; // IT-1(c)
  return false;
}

// ============================================================================
// 4. 单次确定性整包 / 文件集结算（settleImplProviders）
// ============================================================================

interface DraftImplRecord {
  readonly implKey: ImplKey;
  readonly decl: ImplDecl;
  readonly modKey: string;
  readonly pkgId: string;
  readonly traitDeclKey: string | null;
  readonly traitDecl: TraitDecl | null;
  readonly forType: TypeExpr;
  readonly targetPat: ImplPat;
  readonly targetHead: string;
  readonly autoDeriveHead: string;
  readonly tps: readonly string[];
  readonly exposure: "external" | "hidden";
  status: "ok" | "reported";
  reportedReason?: ReportedReason;
  readonly isJniOnlyModule: boolean;
  readonly isJniFile: boolean;
  readonly sourceCore: ModuleFile;
  /** 配对 .jni 蓝图同 implKey 成员的 @operator 继承表 */
  readonly bpOpByMethod: Map<string, string>;
  readonly slots: Map<string, ProviderSlot>;
  readonly assoc: Map<string, TypeExpr>;
  readonly assocBindings: Map<string, AssocTypeBinding>;
  readonly inherentCoverThetas: Map<string, ReadonlyMap<string, TypeExpr>>;
  representsEqSource: boolean;
}

export function settleImplProviders(
  modulesInput: readonly SettleModuleInput[],
  opts: SettleImplProvidersOptions = {},
): ImplProviderTable {
  const ptrBytes: 4 | 8 = opts.targetPtrBytes ?? 8;
  const evalConstInt = opts.evalConstInt;

  // 确定性排序：按 modKey 字典序排列，再按文件内声明顺序，保证换入口/换扫描顺序结果逐键一致
  const modules = [...modulesInput].sort((a, b) => (a.modKey < b.modKey ? -1 : a.modKey > b.modKey ? 1 : 0));

  const allCoreFiles: ModuleFile[] = modules.map((m) => m.core);
  const typeAliases = new Map<string, TypeAliasDecl>();
  const traitsByDeclKey = new Map<string, TraitDecl>();
  const traitOwnerPkg = new Map<string, string>();
  const typeOwnerPkg = new Map<string, string>();
  const knownHeads = new Set<string>(BUILTIN_PRIMITIVE_AND_HOST_HEADS);

  // 预加载内建 trait AST（Eq / Ord / Hash / Default / Clone / Display / Debug / FmtWrite 等）
  for (const [bName, bTrait] of Object.entries(BASE_BUILTIN_INDEX.decls.traits)) {
    traitsByDeclKey.set(bName, bTrait as unknown as TraitDecl);
  }

  for (const m of modules) {
    const mk = m.modKey;
    for (const it of m.core.items) {
      if (it.kind === "TypeAliasDecl") {
        const dk = declKeyOfDecl(mk, it.name);
        knownHeads.add(dk);
        knownHeads.add(it.name);
        if (it.targets.length === 1) {
          typeAliases.set(dk, it);
          if (!typeAliases.has(it.name)) typeAliases.set(it.name, it);
        }
      } else if (it.kind === "TraitDecl") {
        const dk = declKeyOfDecl(mk, it.name);
        const merged = mergeTraitDeclWithAttrs(traitsByDeclKey.get(dk), it);
        traitsByDeclKey.set(dk, merged);
        traitOwnerPkg.set(dk, m.pkgId);
        if (!PRELUDE_BUILTIN_NAMES.has(it.name) && !traitsByDeclKey.has(it.name)) {
          // 仅作为单文件未写戳退路
        }
      } else if (it.kind === "StructDecl" || it.kind === "EnumDecl" || it.kind === "ErrorDecl") {
        const dk = declKeyOfDecl(mk, it.name);
        knownHeads.add(dk);
        knownHeads.add(it.name);
        typeOwnerPkg.set(dk, m.pkgId);
      } else if (it.kind === "ConstDecl") {
        knownHeads.add(declKeyOfDecl(mk, it.name));
        knownHeads.add(it.name);
      }
    }
  }

  const boundAliasCtx = buildBoundAliasContextFromFiles(allCoreFiles);

  // 收集全部 ImplDecl 草稿记录；若无合并的配对 .jni/.jn 出现相同 implKey，保留 .jn 带体版并继承 .jni @operator 声明属性
  const drafts: DraftImplRecord[] = [];
  const draftByKey = new Map<ImplKey, DraftImplRecord>();
  const implKeyByDecl = new Map<ImplDecl, ImplKey>();
  const dupCounterByKey = new Map<ImplKey, number>();

  for (const m of modules) {
    const mk = m.modKey;
    const e0115SpanSet = new Set<string>((m.e0115Spans ?? []).map(spanKey));
    const extImplDecls = new Set<ImplDecl>();
    const extImplKeys = new Set<ImplKey>();
    if (m.externalView !== null && m.externalView !== undefined) {
      for (const ei of m.externalView.items) {
        if (ei.kind === "ImplDecl") {
          extImplDecls.add(ei);
          extImplKeys.add(computeStableImplKey(mk, ei, typeAliases, boundAliasCtx));
        }
      }
    }

    for (const d of m.core.items) {
      if (d.kind !== "ImplDecl") continue;
      const baseImplKey = computeStableImplKey(mk, d, typeAliases, boundAliasCtx);
      const isJniFile = d.span.file.endsWith(".jni");
      const rawOwnerT: TypeExpr = d.forType ?? d.target;
      const ownerT = resolveImplTargetType(d, typeAliases, stableTypeHeadKey);
      const tpSet = new Set(d.typeParams.map((tp) => tp.name));
      const implicit = new Set<string>();
      const targetPat = patOfType(
        ownerT,
        tpSet,
        typeAliases,
        (n) => knownHeads.has(n),
        implicit,
        ptrBytes,
        evalConstInt,
        stableTypeHeadKey,
      );
      const targetHead = patBucket(targetPat);
      const autoDeriveHead = stableHeadForAutoDerive(ownerT, d.target, ptrBytes);

      const rawTrDk = d.forType !== null ? traitDeclKeyOfImpl(d) : null;
      const fallbackTrDk =
        rawTrDk !== null && d.target.declKey === undefined
          ? declKeyOfDecl(mk, d.target.path[d.target.path.length - 1] ?? "")
          : null;
      const trDk =
        rawTrDk !== null
          ? (traitsByDeclKey.has(rawTrDk)
              ? rawTrDk
              : fallbackTrDk !== null && traitsByDeclKey.has(fallbackTrDk)
                ? fallbackTrDk
                : rawTrDk)
          : null;
      const trDecl = trDk !== null ? (traitsByDeclKey.get(trDk) ?? null) : null;

      // 配对 .jni/.jn 未预合并（例如单文件传 [jn, jni]）时的同键合并；
      // 严禁把同一 CanonicalModule.core 内的两个重复 impl 误判为配对合并（守卫 E0317-N28）
      const existingSame = draftByKey.get(baseImplKey);
      const isPairedMerge =
        existingSame !== undefined &&
        existingSame.sourceCore !== m.core &&
        existingSame.modKey === mk &&
        existingSame.isJniFile !== isJniFile;

      if (isPairedMerge && existingSame !== undefined) {
        if (isJniFile) {
          // 现有是 .jn，当前是 .jni：把 .jni 的 @operator 与关联类型绑定补给现有
          for (const mem of d.members) {
            if (mem.kind === "FnDecl") {
              const op = ownOperatorOf(mem);
              if (op !== null && !existingSame.bpOpByMethod.has(mem.name)) existingSame.bpOpByMethod.set(mem.name, op);
            } else if (mem.kind === "AssocTypeBinding" && !existingSame.assoc.has(mem.name)) {
              existingSame.assoc.set(mem.name, mem.bound);
              existingSame.assocBindings.set(mem.name, mem);
            }
          }
          implKeyByDecl.set(d, existingSame.implKey);
          continue;
        }
        // 现有是 .jni，当前是 .jn：升级现有记录为主记录并保留 .jni @operator
        const bpOps = new Map<string, string>(existingSame.bpOpByMethod);
        for (const mem of existingSame.decl.members) {
          if (mem.kind === "FnDecl") {
            const op = ownOperatorOf(mem);
            if (op !== null && !bpOps.has(mem.name)) bpOps.set(mem.name, op);
          }
        }
        const mergedAssoc = new Map<string, TypeExpr>(existingSame.assoc);
        const mergedAssocBindings = new Map<string, AssocTypeBinding>(existingSame.assocBindings);
        for (const mem of d.members) {
          if (mem.kind === "AssocTypeBinding") {
            mergedAssoc.set(mem.name, mem.bound);
            mergedAssocBindings.set(mem.name, mem);
          }
        }
        const idxPos = drafts.indexOf(existingSame);
        const upgraded: DraftImplRecord = {
          ...existingSame,
          decl: d,
          isJniFile: false,
          isJniOnlyModule: false,
          bpOpByMethod: bpOps,
          assoc: mergedAssoc,
          assocBindings: mergedAssocBindings,
        };
        if (idxPos >= 0) drafts[idxPos] = upgraded;
        draftByKey.set(baseImplKey, upgraded);
        implKeyByDecl.set(d, baseImplKey);
        continue;
      }

      // 同模块存在多个同键 impl（如多固有 impl 块或重复错误 impl）时分配稳定唯一后缀，确保不丢条目
      let implKey = baseImplKey;
      if (draftByKey.has(implKey)) {
        const seq = (dupCounterByKey.get(baseImplKey) ?? 1) + 1;
        dupCounterByKey.set(baseImplKey, seq);
        implKey = `${baseImplKey}@${seq}`;
      }

      const exposure: "external" | "hidden" =
        m.externalView !== null && m.externalView !== undefined
          ? extImplDecls.has(d) || extImplKeys.has(baseImplKey)
            ? "external"
            : "hidden"
          : "external";

      let status: "ok" | "reported" = "ok";
      let reportedReason: ReportedReason | undefined;
      if (m.hasParseError === true) {
        status = "reported";
        reportedReason = "parse";
      } else if (
        d.bpTargetUnresolved === true ||
        d.bpHeadUnresolved === true ||
        typeHasErroredNode(d.target, m.bpErroredTypes) ||
        typeHasErroredNode(d.forType, m.bpErroredTypes)
      ) {
        status = "reported";
        reportedReason = "bad_head";
      } else if (e0115SpanSet.has(spanKey(d.span)) || d.members.some((mem) => mem.kind === "FnDecl" && e0115SpanSet.has(spanKey(mem.span)))) {
        status = "reported";
        reportedReason = "e0115";
      } else if (checkImplTargetMalformed(d, rawOwnerT, ownerT, targetPat, tpSet, (n) => knownHeads.has(n), implicit)) {
        status = "reported";
        reportedReason = "malformed";
      }

      const assoc = new Map<string, TypeExpr>();
      const assocBindings = new Map<string, AssocTypeBinding>();
      for (const mem of d.members) {
        if (mem.kind === "AssocTypeBinding") {
          assoc.set(mem.name, mem.bound);
          assocBindings.set(mem.name, mem);
        }
      }

      const draft: DraftImplRecord = {
        implKey,
        decl: d,
        modKey: mk,
        pkgId: m.pkgId,
        traitDeclKey: trDk,
        traitDecl: trDecl,
        forType: ownerT,
        targetPat,
        targetHead,
        autoDeriveHead,
        tps: [...d.typeParams.map((tp) => tp.name)],
        exposure,
        status,
        reportedReason,
        isJniOnlyModule: m.isBlueprintOnly === true,
        isJniFile,
        sourceCore: m.core,
        bpOpByMethod: new Map(),
        slots: new Map(),
        assoc,
        assocBindings,
        inherentCoverThetas: new Map(),
        representsEqSource: false,
      };
      drafts.push(draft);
      draftByKey.set(implKey, draft);
      implKeyByDecl.set(d, implKey);
    }
  }

  const fnByKey = new Map<FnKey, FnDecl>();
  const fnModKeyByKey = new Map<FnKey, string>();
  const implByKey = new Map<ImplKey, ImplDecl>();

  // 登记所有 trait 默认方法体的 FnKey（`traitDeclKey#methodName`）
  for (const [trDk, tr] of traitsByDeclKey) {
    const trModKey = trDk.includes(":") ? trDk.slice(0, trDk.lastIndexOf(":")) : "";
    for (const tm of tr.members) {
      if (tm.kind !== "FnDecl") continue;
      if (tm.body !== null || isBuiltinDefaultFn(tm)) {
        const fk: FnKey = `${trDk}#${tm.name}`;
        fnByKey.set(fk, tm);
        fnModKeyByKey.set(fk, trModKey);
      }
    }
  }

  // ---- Pass 1：结算所有固有 impl 的槽位 ----
  const okInherentsByMethod = new Map<string, { readonly draft: DraftImplRecord; readonly fn: FnDecl; readonly slot: ProviderSlot }[]>();
  for (const dr of drafts) {
    implByKey.set(dr.implKey, dr.decl);
    if (dr.traitDeclKey !== null) continue;
    for (const m of dr.decl.members) {
      if (m.kind !== "FnDecl") continue;
      const opSym = ownOperatorOf(m) ?? dr.bpOpByMethod.get(m.name) ?? null;
      const op = opSym !== null ? { symbol: opSym, arity: m.params.length } : null;
      if (op !== null && op.symbol === "==" && op.arity === 2) {
        dr.representsEqSource = true;
      }
      // 固有 impl 声明的 FnDecl 均登记为 own 以保留方法签名（防 E0114 失配后调用点级联 E0348）；
      // 但无函数体且非纯 .jni 蓝图模块的声明桩绝不进入 okInherentsByMethod（不充当 trait impl 固有覆盖）
      const fk: FnKey = `${dr.implKey}#${m.name}`;
      fnByKey.set(fk, m);
      fnModKeyByKey.set(fk, dr.modKey);
      const slot: ProviderSlot = { kind: "own", providerFn: fk, op };
      dr.slots.set(m.name, slot);
      if (dr.status === "ok" && (m.body !== null || dr.isJniOnlyModule)) {
        let list = okInherentsByMethod.get(m.name);
        if (list === undefined) {
          list = [];
          okInherentsByMethod.set(m.name, list);
        }
        list.push({ draft: dr, fn: m, slot });
      }
    }
  }

  // ---- Pass 2：结算所有 trait impl 的槽位（① own → ② inherent → ③ default → ④ missing；含 P1、P4、D522）----
  for (const dr of drafts) {
    if (dr.traitDeclKey === null) continue;
    if (dr.traitDeclKey === "Eq") dr.representsEqSource = true;

    const writtenByName = new Map<string, FnDecl>();
    for (const m of dr.decl.members) {
      if (m.kind !== "FnDecl") continue;
      // 保留带体实现优先（防同块意外重复）
      const prev = writtenByName.get(m.name);
      if (prev === undefined || (prev.body === null && m.body !== null)) {
        writtenByName.set(m.name, m);
      }
      const ownOp = ownOperatorOf(m) ?? dr.bpOpByMethod.get(m.name);
      if (ownOp === "==" && m.params.length === 2) dr.representsEqSource = true;
    }

    const handled = new Set<string>();
    const tr = dr.traitDecl;
    if (tr !== null) {
      for (const tm of tr.members) {
        if (tm.kind !== "FnDecl") continue;
        handled.add(tm.name);
        const tmOp = ownOperatorOf(tm);
        if (tmOp === "==" && tm.params.length === 2) dr.representsEqSource = true;
        const written = writtenByName.get(tm.name);
        const isBuiltinDef = isBuiltinDefaultFn(tm);

        // ① impl 写出的方法（D522：若无函数体且 trait 有默认体则不记 own、直落 ③ 默认体；无默认体的纯 .jni 声明桩仍记 own 以保留声明期成员身份与 E0317，且绝不被 ② 固有覆盖）
        if (written !== undefined && (written.body !== null || (tm.body === null && !isBuiltinDef))) {
          const opSym = operatorOf(written, tm) ?? dr.bpOpByMethod.get(tm.name) ?? null;
          const fk: FnKey = `${dr.implKey}#${tm.name}`;
          fnByKey.set(fk, written);
          fnModKeyByKey.set(fk, dr.modKey);
          dr.slots.set(tm.name, {
            kind: "own",
            providerFn: fk,
            op: opSym !== null ? { symbol: opSym, arity: written.params.length } : null,
          });
          continue;
        }

        // ② 涵盖 τ 的固有方法（impl 未写出函数体时依次回落 ② 固有 → ③ 默认体；无默认体的纯 .jni 声明桩已在 ① 收口不落入此处，保 H34/C09a 现状等 G-67；P1 跨包 pkg/私有不算覆盖；P4 算符属性随 trait 声明 tm）
        if ((written === undefined || written.body === null) && !isBuiltinDef && dr.status === "ok") {
          const inhCands = okInherentsByMethod.get(tm.name) ?? [];
          let covHit: { readonly draft: DraftImplRecord; readonly fn: FnDecl; readonly theta: Map<string, TypeExpr> } | null = null;
          for (const cand of inhCands) {
            const theta = new Map<string, TypeExpr>();
            if (
              inherentImplCoversTraitImpl(
                cand.draft.targetPat,
                new Set(cand.draft.tps),
                cand.draft.modKey,
                cand.fn.vis,
                dr.decl,
                dr.forType,
                dr.modKey,
                typeAliases,
                ptrBytes,
                evalConstInt,
                theta,
              )
            ) {
              covHit = { draft: cand.draft, fn: cand.fn, theta };
              break;
            }
          }
          if (covHit !== null) {
            const fk: FnKey = `${covHit.draft.implKey}#${tm.name}`;
            const opSym = operatorOf(covHit.fn, tm);
            dr.inherentCoverThetas.set(tm.name, covHit.theta);
            dr.slots.set(tm.name, {
              kind: "inherent",
              providerFn: fk,
              op: opSym !== null ? { symbol: opSym, arity: covHit.fn.params.length } : null,
              inherentImplKey: covHit.draft.implKey,
              inherentTheta: covHit.theta,
            });
            continue;
          }
        }

        // ③ trait 默认体（含 @builtin(builtin_default)）
        if (tm.body !== null || isBuiltinDef) {
          const fk: FnKey = `${dr.traitDeclKey}#${tm.name}`;
          const opSym = ownOperatorOf(tm);
          dr.slots.set(tm.name, {
            kind: "default",
            providerFn: fk,
            op: opSym !== null ? { symbol: opSym, arity: tm.params.length } : null,
          });
          continue;
        }

        // 纯 .jni 蓝图模块（无 .jn）且 trait 成员无默认体时，保留 written 桩
        if (written !== undefined && dr.isJniOnlyModule) {
          const opSym = operatorOf(written, tm) ?? dr.bpOpByMethod.get(tm.name) ?? null;
          const fk: FnKey = `${dr.implKey}#${tm.name}`;
          fnByKey.set(fk, written);
          fnModKeyByKey.set(fk, dr.modKey);
          dr.slots.set(tm.name, {
            kind: "own",
            providerFn: fk,
            op: opSym !== null ? { symbol: opSym, arity: written.params.length } : null,
          });
          continue;
        }

        // ④ 缺失
        dr.slots.set(tm.name, { kind: "missing", providerFn: null, op: null });
      }
    }

    // 保留 impl 块中超出 trait 声明的额外方法（供签名/错误诊断检查，不静默丢弃）
    for (const [mName, m] of writtenByName) {
      if (handled.has(mName)) continue;
      if (m.body === null && !dr.isJniOnlyModule) {
        dr.slots.set(mName, { kind: "missing", providerFn: null, op: null });
        continue;
      }
      const opSym = operatorOf(m, traitMemberOf(tr ?? undefined, m)) ?? dr.bpOpByMethod.get(mName) ?? null;
      const fk: FnKey = `${dr.implKey}#${mName}`;
      fnByKey.set(fk, m);
      fnModKeyByKey.set(fk, dr.modKey);
      dr.slots.set(mName, {
        kind: "own",
        providerFn: fk,
        op: opSym !== null ? { symbol: opSym, arity: m.params.length } : null,
      });
    }
  }

  // ---- Pass 3：P2（D528 = A）2 参 @operator("==") 孤儿禁令（含边界 (a)/(b)/(c)）----
  const p2Violations: P2OrphanEqViolation[] = [];
  const p2ViolationByDecl = new Map<ImplDecl, P2OrphanEqViolation>();

  for (const dr of drafts) {
    if (dr.traitDeclKey === null || dr.status !== "ok") continue;
    // 内建 trait（如 Eq）与既不在 trait 包也不在 type 包的跨包 impl 由标准孤儿规则报 E0513，避免双报
    if (BUILTIN_TRAITS.has(dr.traitDeclKey)) continue;
    const tPkg = traitOwnerPkg.get(dr.traitDeclKey);
    // P2 仅拦“trait 属于当前包（含无清单单文件 mode pkgId===""），但目标类型不属于当前包”的新增 == 提供者
    if (tPkg === undefined || tPkg !== dr.pkgId) continue;

    // 判定目标类型是否属于外部包或内建/原语/非名义类型
    let targetIsForeignOrBuiltin = false;
    let targetDesc = dr.targetHead;
    if (dr.forType.kind !== "TypeName") {
      targetIsForeignOrBuiltin = true;
      targetDesc = serPat(dr.targetPat);
    } else {
      const hKey = stableTypeHeadKey(dr.forType);
      const fallbackHKey = dr.forType.declKey === undefined ? declKeyOfDecl(dr.modKey, hKey) : hKey;
      const ownerPkg = typeOwnerPkg.get(hKey) ?? typeOwnerPkg.get(fallbackHKey);
      targetDesc = dr.forType.path.join(".");
      if (ownerPkg !== undefined) {
        targetIsForeignOrBuiltin = ownerPkg !== dr.pkgId;
      } else if (BUILTIN_PRIMITIVE_AND_HOST_HEADS.has(hKey)) {
        targetIsForeignOrBuiltin = true;
      }
    }
    if (!targetIsForeignOrBuiltin) continue;

    // 检查该 trait impl 是否引入了新的 2 参 @operator("==") 提供者
    let introducesNewOpEq = false;
    for (const [mName, slot] of dr.slots) {
      if (slot.kind === "missing" || slot.op === null) continue;
      if (slot.op.symbol !== "==" || slot.op.arity !== 2) continue;
      if (slot.kind === "inherent" && slot.inherentImplKey !== undefined) {
        // 第 0 步核对补充 #6 边界 (b)：外部类型自身已有 pub 固有 @operator("==") 且本空块沿用之，不新增提供者，放行；
        // 边界 (a)：外部类型固有方法本身不带 @operator("==")，经本 trait 才获得 ==，属于新增，报 E0513。
        const inhDraft = draftByKey.get(slot.inherentImplKey);
        const inhSlot = inhDraft?.slots.get(mName);
        if (inhSlot?.op?.symbol === "==" && inhSlot.op.arity === 2) {
          continue;
        }
      }
      introducesNewOpEq = true;
      break;
    }

    if (introducesNewOpEq) {
      dr.status = "reported";
      dr.reportedReason = "p2_e0513";
      const viol: P2OrphanEqViolation = {
        implKey: dr.implKey,
        impl: dr.decl,
        modKey: dr.modKey,
        pkgId: dr.pkgId,
        traitName: dr.decl.target.path.join("."),
        targetDesc,
        span: dr.decl.span,
      };
      p2Violations.push(viol);
      p2ViolationByDecl.set(dr.decl, viol);
    }
  }

  // ---- Pass 4：构建只读表、分桶索引与 autoDeriveBlocked（含隐藏 impl 与未导入模块，关 D529/D530）----
  const byImpl = new Map<ImplKey, ImplEntry>();
  const byHeadMut = new Map<string, ImplKey[]>();
  const autoDeriveBlockedMut = new Map<string, { eq: boolean; debug: boolean }>();
  const entryMeta = new Map<ImplKey, ImplRuntimeMeta>();

  const markAutoBlock = (head: string, kind: "eq" | "debug"): void => {
    let flags = autoDeriveBlockedMut.get(head);
    if (flags === undefined) {
      flags = { eq: false, debug: false };
      autoDeriveBlockedMut.set(head, flags);
    }
    flags[kind] = true;
  };

  for (const dr of drafts) {
    const entry: ImplEntry = {
      implKey: dr.implKey,
      pkgId: dr.pkgId,
      modKey: dr.modKey,
      traitDeclKey: dr.traitDeclKey,
      targetHead: dr.targetHead,
      exposure: dr.exposure,
      status: dr.status,
      ...(dr.reportedReason !== undefined ? { reportedReason: dr.reportedReason } : {}),
      slots: dr.slots,
      assoc: dr.assoc,
    };
    byImpl.set(dr.implKey, entry);

    let bucket = byHeadMut.get(dr.targetHead);
    if (bucket === undefined) {
      bucket = [];
      byHeadMut.set(dr.targetHead, bucket);
    }
    bucket.push(dr.implKey);

    entryMeta.set(dr.implKey, {
      implKey: dr.implKey,
      decl: dr.decl,
      forType: dr.forType,
      targetPat: dr.targetPat,
      tps: dr.tps,
      traitDecl: dr.traitDecl,
      isJniOnlyModule: dr.isJniOnlyModule,
      inherentCoverThetas: dr.inherentCoverThetas,
      assocBindings: dr.assocBindings,
      representsEqSource: dr.representsEqSource,
    });

    if (dr.status === "ok") {
      if (dr.traitDeclKey === "Eq") {
        markAutoBlock(dr.autoDeriveHead, "eq");
      } else if (dr.traitDeclKey === "Debug") {
        markAutoBlock(dr.autoDeriveHead, "debug");
      }
      for (const slot of dr.slots.values()) {
        if (slot.kind !== "missing" && slot.op !== null && slot.op.symbol === "==" && slot.op.arity === 2) {
          markAutoBlock(dr.autoDeriveHead, "eq");
          break;
        }
      }
    }
  }

  return {
    targetPtrBytes: ptrBytes,
    byImpl,
    byHead: byHeadMut,
    autoDeriveBlocked: autoDeriveBlockedMut,
    runtime: {
      fnByKey,
      fnModKeyByKey,
      implByKey,
      implKeyByDecl,
      entryMeta,
      typeAliases,
      traitsByDeclKey,
      boundAliasCtx,
      typeOwnerPkg,
      p2Violations,
      p2ViolationByDecl,
      evalConstInt,
    },
  };
}

/** 无包单文件/独立工具模式：对给定文件集合结算一份 ImplProviderTable */
export function settleImplProvidersFromFiles(
  files: readonly ModuleFile[],
  opts: SettleImplProvidersOptions & { readonly headKey?: string } = {},
): ImplProviderTable {
  const dedup: ModuleFile[] = [];
  const seen = new Set<ModuleFile>();
  for (const f of files) {
    if (seen.has(f)) continue;
    seen.add(f);
    dedup.push(f);
  }
  const effHeadKey = opts.headKey ?? (dedup[0] !== undefined ? moduleKeyOf(dedup[0]) : "<main>");
  // 若同模块同时传入 .jni 与 .jn，则不算纯蓝图模块
  const modHasJn = new Set<string>();
  for (const f of dedup) {
    if (!f.span.file.endsWith(".jni")) modHasJn.add(moduleKeyIn(f, effHeadKey));
  }
  const mods: SettleModuleInput[] = dedup.map((f) => {
    const mk = moduleKeyIn(f, effHeadKey);
    const pkgId = f.pkgId ?? splitPkgModKey(mk).pkgId;
    return {
      modKey: mk,
      pkgId,
      core: f,
      isBlueprintOnly: f.span.file.endsWith(".jni") && !modHasJn.has(mk),
    };
  });
  return settleImplProviders(mods, opts);
}

// ============================================================================
// 5. 四大只读查询函数 + 双入口隔离 + 关联类型适配
// ============================================================================

export interface CheckViewer {
  readonly pkgId: string;
  readonly modKey: string;
  readonly visibleModKeys?: ReadonlySet<string>;
}

function isVisibleToCheckViewer(entry: ImplEntry, viewer: CheckViewer | undefined): boolean {
  if (viewer === undefined) return true;
  if (entry.modKey === viewer.modKey) return true;
  if (viewer.visibleModKeys !== undefined && !viewer.visibleModKeys.has(entry.modKey)) return false;
  return entry.exposure === "external";
}

export type ProviderOfResult =
  | { readonly kind: "slot"; readonly entry: ImplEntry; readonly slot: ProviderSlot; readonly fn: FnDecl | null }
  | { readonly kind: "reported"; readonly entry: ImplEntry }
  | { readonly kind: "missing" };

/** O(1) 读取指定 implKey 的方法槽位 */
export function providerOf(
  table: ImplProviderTable,
  implKey: ImplKey,
  method: string,
  opts?: { readonly view?: "check" | "exec"; readonly viewer?: CheckViewer },
): ProviderOfResult {
  const entry = table.byImpl.get(implKey);
  if (entry === undefined) return { kind: "missing" };
  if (opts?.view === "check" && !isVisibleToCheckViewer(entry, opts.viewer)) return { kind: "missing" };
  if (entry.status === "reported") {
    return opts?.view === "exec" ? { kind: "reported", entry } : { kind: "missing" };
  }
  const slot = entry.slots.get(method);
  if (slot === undefined) return { kind: "missing" };
  const fn = slot.providerFn !== null ? (table.runtime.fnByKey.get(slot.providerFn) ?? null) : null;
  return { kind: "slot", entry, slot, fn };
}

export type SelectImplResult =
  | { readonly kind: "ok"; readonly entry: ImplEntry; readonly theta: ReadonlyMap<string, TypeExpr> }
  | { readonly kind: "reported"; readonly entry: ImplEntry }
  | { readonly kind: "none" };

/** 按类型头分桶 + IT-2 目标模式匹配选择 impl（traitDeclKey=null 查固有 impl） */
export function selectImpl(
  table: ImplProviderTable,
  ty: TypeExpr,
  traitDeclKey: string | null,
  opts?: {
    readonly view?: "check" | "exec";
    readonly viewer?: CheckViewer;
  },
): SelectImplResult {
  const view = opts?.view ?? "exec";
  const pb = table.targetPtrBytes;
  const aliases = table.runtime.typeAliases;
  const evc = table.runtime.evalConstInt;
  const b = recvBucketOf(ty, aliases, pb, stableTypeHeadKey);
  const keys = [
    ...(b !== null ? (table.byHead.get(b) ?? []) : []),
    ...(b !== "*" ? (table.byHead.get("*") ?? []) : []),
  ];
  let reportedHit: ImplEntry | null = null;
  for (const k of keys) {
    const entry = table.byImpl.get(k)!;
    if (entry.traitDeclKey !== traitDeclKey) continue;
    if (view === "check" && !isVisibleToCheckViewer(entry, opts?.viewer)) continue;
    const meta = table.runtime.entryMeta.get(k)!;
    const env = new Map<string, TypeExpr>();
    if (!matchPat(meta.targetPat, ty, env, new Set(meta.tps), aliases, pb, evc, stableTypeHeadKey)) continue;
    if (entry.status === "reported") {
      if (view === "exec") reportedHit = entry;
      continue;
    }
    return { kind: "ok", entry, theta: env };
  }
  if (reportedHit !== null) return { kind: "reported", entry: reportedHit };
  return { kind: "none" };
}

export type SelectOperatorResult =
  | {
      readonly kind: "ok";
      readonly entry: ImplEntry;
      readonly slot: ProviderSlot;
      readonly fn: FnDecl;
      readonly theta: ReadonlyMap<string, TypeExpr>;
    }
  | { readonly kind: "reported"; readonly entry: ImplEntry }
  | { readonly kind: "none" };

/**
 * 统一算符解析入口：
 * - 2 参 `==`（含 `!=` 映射）忽略 `from`（全程序唯一，R03 §1.2 + P2）；
 * - 其余算符保留 Q3=A 按调用方 `from` 过滤跨包私有固有算符（不触碰 D76 直接调用 `pkg` 算符）；
 * - 执行视图下若目标模式精确命中 `reported` 条目（而非仅同类型头），返回 `reported` 供调用方失败关闭。
 */
export function selectOperator(
  table: ImplProviderTable,
  rawTy: TypeExpr,
  op: string,
  arity: number,
  from?: { readonly pkgId?: string; readonly modKey?: string; readonly viewer?: CheckViewer },
  opts?: {
    readonly view?: "check" | "exec";
    readonly traitDeclKeyHint?: string | null;
    readonly implModKeyHint?: string;
    readonly unwrapRef?: boolean;
  },
): SelectOperatorResult {
  const view = opts?.view ?? "exec";
  const pb = table.targetPtrBytes;
  const aliases = table.runtime.typeAliases;
  const evc = table.runtime.evalConstInt;
  const lop = op === "!=" ? "==" : op;
  const isEq2 = lop === "==" && arity === 2;

  let cur = expandAliasWithMap(rawTy, aliases) ?? rawTy;
  if (opts?.unwrapRef === true && cur.kind === "TypeRef") {
    if (isEq2) {
      if (cur.ctor !== "heap") return { kind: "none" };
      cur = expandAliasWithMap(cur.inner, aliases) ?? cur.inner;
    } else if (cur.ctor === "heap" || (cur.ctor === "gc" && !cur.params.includes("weak")) || cur.ctor === "borrow" || cur.ctor === "arena") {
      cur = expandAliasWithMap(cur.inner, aliases) ?? cur.inner;
    } else {
      return { kind: "none" };
    }
  }

  const b = recvBucketOf(cur, aliases, pb, stableTypeHeadKey);
  const keys = [
    ...(b !== null ? (table.byHead.get(b) ?? []) : []),
    ...(b !== "*" ? (table.byHead.get("*") ?? []) : []),
  ];

  const callerModKey = from?.modKey;
  const callerPkgId = from?.pkgId ?? (callerModKey !== undefined ? splitPkgModKey(callerModKey).pkgId : undefined);
  const directInherentVisible = (entry: ImplEntry, fn: FnDecl): boolean => {
    if (isEq2) return true;
    if (entry.traitDeclKey !== null) return true;
    if (callerModKey === undefined || callerModKey === "") return true;
    // D76 不在本单修改范围：直接调用点保留 pub/pkg 可见，仅拦截跨包模块私有固有算符
    if (fn.vis === "pub" || fn.vis === "pkg") return true;
    if (entry.modKey === callerModKey) return true;
    return callerPkgId !== undefined && callerPkgId !== "" && entry.pkgId === callerPkgId;
  };

  interface OpHit {
    readonly entry: ImplEntry;
    readonly slot: ProviderSlot;
    readonly fn: FnDecl;
    readonly theta: Map<string, TypeExpr>;
  }
  const okHits: OpHit[] = [];
  let reportedHit: ImplEntry | null = null;

  for (const k of keys) {
    const entry = table.byImpl.get(k)!;
    if (view === "check" && !isEq2 && !isVisibleToCheckViewer(entry, from?.viewer)) continue;
    if (opts?.traitDeclKeyHint !== undefined) {
      if (opts.traitDeclKeyHint === null) {
        if (entry.traitDeclKey !== null) continue;
      } else if (entry.traitDeclKey !== opts.traitDeclKeyHint && (entry.traitDeclKey === null || unameOfKey(entry.traitDeclKey) !== opts.traitDeclKeyHint)) {
        continue;
      }
    }
    const meta = table.runtime.entryMeta.get(k)!;
    const env = new Map<string, TypeExpr>();
    if (!matchPat(meta.targetPat, cur, env, new Set(meta.tps), aliases, pb, evc, stableTypeHeadKey)) continue;

    if (entry.status === "reported") {
      if (view === "exec") {
        // 仅当该 reported 条目确实与当前算符相关（例如 Eq/2参== 或含同算符槽位）时失败关闭
        const relevant =
          (isEq2 && meta.representsEqSource) ||
          [...entry.slots.values()].some((s) => s.op !== null && s.op.symbol === lop && s.op.arity === arity);
        if (relevant) reportedHit = entry;
      }
      continue;
    }

    for (const slot of entry.slots.values()) {
      if (slot.kind === "missing" || slot.providerFn === null || slot.op === null) continue;
      if (slot.op.symbol !== lop || slot.op.arity !== arity) continue;
      const fn = table.runtime.fnByKey.get(slot.providerFn);
      if (fn === undefined) continue;
      if (!directInherentVisible(entry, fn)) continue;
      okHits.push({ entry, slot, fn, theta: env });
    }
  }

  if (okHits.length > 0) {
    const preferMod =
      opts?.implModKeyHint !== undefined && opts.implModKeyHint !== ""
        ? okHits.filter((h) => h.entry.modKey === opts.implModKeyHint)
        : [];
    const pool = preferMod.length > 0 ? preferMod : okHits;
    const nonDef = pool.filter((h) => h.slot.kind !== "default");
    const chosen = nonDef[0] ?? pool[0]!;
    return { kind: "ok", entry: chosen.entry, slot: chosen.slot, fn: chosen.fn, theta: chosen.theta };
  }
  if (reportedHit !== null) return { kind: "reported", entry: reportedHit };
  return { kind: "none" };
}

/**
 * 统一方法解析入口（供 mono / C99 等执行视图在无 `providerFn` 提示时复用，零平行覆盖判定）：
 * - 按 `ty` 的目标模式匹配并筛出方法名为 `methodName` 的已结算槽位；
 * - 若有 `traitDeclKeyHint` 则锁定对应 trait（或 null = 仅固有）；否则按 `from` 过滤跨包模块私有固有方法；
 * - 执行视图下若目标模式精确命中 `reported` 条目，返回 `reported` 供调用方失败关闭。
 */
export function selectMethod(
  table: ImplProviderTable,
  rawTy: TypeExpr,
  methodName: string,
  from?: { readonly pkgId?: string; readonly modKey?: string; readonly viewer?: CheckViewer },
  opts?: {
    readonly view?: "check" | "exec";
    readonly traitDeclKeyHint?: string | null;
    readonly implModKeyHint?: string;
  },
): SelectOperatorResult {
  const view = opts?.view ?? "exec";
  const pb = table.targetPtrBytes;
  const aliases = table.runtime.typeAliases;
  const evc = table.runtime.evalConstInt;
  const cur = expandAliasWithMap(rawTy, aliases) ?? rawTy;

  const b = recvBucketOf(cur, aliases, pb, stableTypeHeadKey);
  const keys = [
    ...(b !== null ? (table.byHead.get(b) ?? []) : []),
    ...(b !== "*" ? (table.byHead.get("*") ?? []) : []),
  ];

  const callerModKey = from?.modKey;
  const callerPkgId = from?.pkgId ?? (callerModKey !== undefined ? splitPkgModKey(callerModKey).pkgId : undefined);
  const directInherentVisible = (entry: ImplEntry, fn: FnDecl): boolean => {
    if (entry.traitDeclKey !== null) return true;
    if (callerModKey === undefined || callerModKey === "") return true;
    if (fn.vis === "pub" || fn.vis === "pkg") return true;
    if (entry.modKey === callerModKey) return true;
    return callerPkgId !== undefined && callerPkgId !== "" && entry.pkgId === callerPkgId;
  };

  interface MethodHit {
    readonly entry: ImplEntry;
    readonly slot: ProviderSlot;
    readonly fn: FnDecl;
    readonly theta: Map<string, TypeExpr>;
  }
  const okHits: MethodHit[] = [];
  let reportedHit: ImplEntry | null = null;

  for (const k of keys) {
    const entry = table.byImpl.get(k)!;
    if (view === "check" && !isVisibleToCheckViewer(entry, from?.viewer)) continue;
    if (opts?.traitDeclKeyHint !== undefined) {
      if (opts.traitDeclKeyHint === null) {
        if (entry.traitDeclKey !== null) continue;
      } else if (
        entry.traitDeclKey !== opts.traitDeclKeyHint &&
        (entry.traitDeclKey === null || unameOfKey(entry.traitDeclKey) !== opts.traitDeclKeyHint)
      ) {
        continue;
      }
    }
    const meta = table.runtime.entryMeta.get(k)!;
    const env = new Map<string, TypeExpr>();
    if (!matchPat(meta.targetPat, cur, env, new Set(meta.tps), aliases, pb, evc, stableTypeHeadKey)) continue;

    if (entry.status === "reported") {
      if (view === "exec") {
        const hasMember =
          entry.slots.has(methodName) ||
          table.runtime.implByKey.get(k)?.members.some((m) => m.kind === "FnDecl" && m.name === methodName) === true;
        if (hasMember) reportedHit = entry;
      }
      continue;
    }

    const slot = entry.slots.get(methodName);
    if (slot === undefined || slot.kind === "missing" || slot.providerFn === null) continue;
    const fn = table.runtime.fnByKey.get(slot.providerFn);
    if (fn === undefined) continue;
    if (opts?.traitDeclKeyHint === undefined && !directInherentVisible(entry, fn)) continue;
    okHits.push({ entry, slot, fn, theta: env });
  }

  if (okHits.length > 0) {
    const preferMod =
      opts?.implModKeyHint !== undefined && opts.implModKeyHint !== ""
        ? okHits.filter((h) => h.entry.modKey === opts.implModKeyHint)
        : [];
    const pool = preferMod.length > 0 ? preferMod : okHits;
    const nonDef = pool.filter((h) => h.slot.kind !== "default");
    const chosen = nonDef[0] ?? pool[0]!;
    return { kind: "ok", entry: chosen.entry, slot: chosen.slot, fn: chosen.fn, theta: chosen.theta };
  }
  if (reportedHit !== null) return { kind: "reported", entry: reportedHit };
  return { kind: "none" };
}

/** R03 §1.5 IT-8：查询类型头是否禁用自动合成 Eq / Debug（含跨包隐藏 impl 与未导入模块） */
export function isAutoDeriveBlocked(
  table: ImplProviderTable,
  headOrType: string | TypeExpr,
  trait: "Eq" | "Debug",
): boolean {
  const prop = trait === "Eq" ? "eq" : "debug";
  if (typeof headOrType === "string") {
    const direct = table.autoDeriveBlocked.get(headOrType);
    if (direct?.[prop] === true) return true;
    const normed = normHead(headOrType, table.targetPtrBytes);
    if (normed !== headOrType && table.autoDeriveBlocked.get(normed)?.[prop] === true) return true;
    // 兼容按 unameOfKey / 短名查询（仅在精确命中对应稳定 declKey 映射时返回）
    for (const [k, v] of table.autoDeriveBlocked) {
      if (!v[prop]) continue;
      if (unameOfKey(k) === headOrType) return true;
    }
    return false;
  }
  const exp = expandAliasWithMap(headOrType, table.runtime.typeAliases) ?? headOrType;
  if (exp.kind === "TypeName") {
    const h = normHead(stableTypeHeadKey(exp), table.targetPtrBytes);
    return table.autoDeriveBlocked.get(h)?.[prop] === true;
  }
  if (exp.kind === "TypeTuple") return table.autoDeriveBlocked.get("__tuple__")?.[prop] === true;
  if (exp.kind === "TypeNullable") return table.autoDeriveBlocked.get("__nullable__")?.[prop] === true;
  return false;
}

/**
 * R03 §1.2 规则 2 + §1.5 IT-8：判断具体类型 `ty` 是否存在显式 `Eq` / 2 参 `==` 实现。
 * `includeReported: true` 时同时认已标 `reported` 的 `impl Eq` / `@operator("==")`，防止对 `impl Hash`/`impl Ord` 追加新的级联 `E0511`（第 0 步核对补充 #5）。
 */
export function hasExplicitEqForType(
  table: ImplProviderTable,
  ty: TypeExpr,
  opts?: { readonly includeReported?: boolean },
): boolean {
  const pb = table.targetPtrBytes;
  const aliases = table.runtime.typeAliases;
  const evc = table.runtime.evalConstInt;
  const exp = expandAliasWithMap(ty, aliases) ?? ty;
  const b = recvBucketOf(exp, aliases, pb, stableTypeHeadKey);
  const keys = [
    ...(b !== null ? (table.byHead.get(b) ?? []) : []),
    ...(b !== "*" ? (table.byHead.get("*") ?? []) : []),
  ];
  for (const k of keys) {
    const entry = table.byImpl.get(k)!;
    const meta = table.runtime.entryMeta.get(k)!;
    if (entry.status === "reported") {
      if (opts?.includeReported !== true) continue;
      if (!meta.representsEqSource) continue;
      // 坏头/malformed 的 impl Eq（如 impl<T> Eq for S）按同类型头兜底吸收，避免追加新级联 E0511
      if (entry.reportedReason === "malformed" || entry.reportedReason === "bad_head") {
        if (b !== null && entry.targetHead === b) return true;
      }
      if (matchPat(meta.targetPat, exp, new Map(), new Set(meta.tps), aliases, pb, evc, stableTypeHeadKey)) {
        return true;
      }
      continue;
    }
    const isEqEntry =
      entry.traitDeclKey === "Eq" ||
      [...entry.slots.values()].some((s) => s.kind !== "missing" && s.op?.symbol === "==" && s.op.arity === 2);
    if (!isEqEntry) continue;
    if (matchPat(meta.targetPat, exp, new Map(), new Set(meta.tps), aliases, pb, evc, stableTypeHeadKey)) {
      return true;
    }
  }
  return false;
}

/**
 * 从 `ImplProviderTable` 直接派生中立 `AssocTypeIndex`（退役旧 `buildAssocTypeIndex` 独立扫描；
 * 同时收录固有 `impl`（关闭 D521）与 trait `impl` 稳定 `traitDeclKey`（关闭 D526））。
 */
export function assocIndexFromProviderTable(
  table: ImplProviderTable,
  opts?: { readonly includeReportedForCheck?: boolean },
): AssocTypeIndex {
  const byHeadAndAssoc = new Map<string, AssocBindingEntry[]>();
  const aliases = table.runtime.typeAliases;
  const includeReported = opts?.includeReportedForCheck === true;

  for (const [implKey, entry] of table.byImpl) {
    if (entry.assoc.size === 0) continue;
    if (entry.status !== "ok") {
      if (!includeReported || (entry.reportedReason !== "e0115" && entry.reportedReason !== "parse")) continue;
    }
    const meta = table.runtime.entryMeta.get(implKey)!;
    const tpNames = new Set(meta.tps);
    const targetPattern = meta.forType;
    const isBlanket =
      targetPattern.kind === "TypeName" &&
      targetPattern.path.length === 1 &&
      (targetPattern.segArgs[0]?.length ?? 0) === 0 &&
      tpNames.has(targetPattern.path[0]!);
    const headKey = isBlanket ? "*" : implTargetHeadKey(targetPattern);
    const traitKey = entry.traitDeclKey !== null ? unameOfKey(entry.traitDeclKey) : null;
    const hasImplBody = !meta.isJniOnlyModule || meta.decl.members.some((m) => m.kind === "FnDecl" && m.body !== null);

    for (const [assocName, binding] of meta.assocBindings) {
      const bucketKey = `${headKey}::${assocName}`;
      let bucket = byHeadAndAssoc.get(bucketKey);
      if (bucket === undefined) {
        bucket = [];
        byHeadAndAssoc.set(bucketKey, bucket);
      }
      bucket.push({
        traitKey,
        traitDeclKey: entry.traitDeclKey,
        impl: meta.decl,
        targetPattern,
        tpNames,
        binding,
        hasImplBody,
      });
    }
  }

  // 额外支持按稳定 declKey 桶查找：当 `implTargetHeadKey` 因 `activeNames` 不同时，保持原桶口径一致
  void aliases;
  return { byHeadAndAssoc };
}

/**
 * 直接在 `ImplProviderTable` 上查询具体关联类型绑定并应用 `matchPat` 产出的类型实参代换表（核验约束 #3）。
 */
export function resolveAssocFromTable(
  table: ImplProviderTable,
  hostTy: TypeExpr,
  assocName: string,
  traitDeclKey?: string | null,
): TypeExpr | null {
  const pb = table.targetPtrBytes;
  const aliases = table.runtime.typeAliases;
  const evc = table.runtime.evalConstInt;
  const cur = expandAliasWithMap(hostTy, aliases) ?? hostTy;
  const b = recvBucketOf(cur, aliases, pb, stableTypeHeadKey);
  const keys = [
    ...(b !== null ? (table.byHead.get(b) ?? []) : []),
    ...(b !== "*" ? (table.byHead.get("*") ?? []) : []),
  ];
  const hits: { readonly entry: ImplEntry; readonly meta: ImplRuntimeMeta; readonly bound: TypeExpr; readonly env: Map<string, TypeExpr> }[] = [];
  for (const k of keys) {
    const entry = table.byImpl.get(k)!;
    if (entry.status !== "ok") continue;
    const bound = entry.assoc.get(assocName);
    if (bound === undefined) continue;
    if (traitDeclKey !== undefined && traitDeclKey !== null) {
      if (entry.traitDeclKey !== traitDeclKey && (entry.traitDeclKey === null || unameOfKey(entry.traitDeclKey) !== traitDeclKey)) {
        continue;
      }
    }
    const meta = table.runtime.entryMeta.get(k)!;
    const env = new Map<string, TypeExpr>();
    if (matchPat(meta.targetPat, cur, env, new Set(meta.tps), aliases, pb, evc, stableTypeHeadKey)) {
      hits.push({ entry, meta, bound, env });
    }
  }
  if (hits.length === 0) return null;
  const exact = hits.filter((h) => h.meta.decl.typeParams.length === 0);
  const chosen = exact.length > 0 ? exact : hits;
  if (chosen.length !== 1) return null;
  const hit = chosen[0]!;
  let rhs = substSelfType(hit.bound, cur, hit.entry.traitDeclKey ?? undefined);
  if (hit.meta.decl.typeParams.length > 0) {
    const implArgs = hit.meta.decl.typeParams.map(
      (tp) => hit.env.get(tp.name) ?? ({ kind: "TypeName", path: [tp.name], segArgs: [[]], span: tp.span } as TypeExpr),
    );
    rhs = substTypeParamsStatic(rhs, hit.meta.decl.typeParams, implArgs, undefined, { substConstArgs: true });
  }
  return rhs;
}

// ============================================================================
// 6. Phase 2c 配对检查与 fv 聚合体检查的纯辅助函数
// ============================================================================

/**
 * 供 Phase 2c `frontend/blueprint_signature.ts`（早于整包表结算）单源判定某 `ImplDecl` 是否提供 2 参 `@operator("==")`（P3 / D531）：
 * 覆盖：① `impl Eq`；② 公开/导入/私有 trait 声明带 2 参 `@operator("==")` 成员；③ `impl` 块成员自带 2 参 `@operator("==")`。
 */
export function implDeclProvidesOpEq(
  d: ImplDecl,
  traitsByKey: ReadonlyMap<string, TraitDecl>,
  traitsByShortName?: ReadonlyMap<string, TraitDecl>,
): boolean {
  if (d.members.some((m) => m.kind === "FnDecl" && m.params.length === 2 && ownOperatorOf(m) === "==")) {
    return true;
  }
  if (d.forType === null) return false;
  const trDk = traitDeclKeyOfImpl(d);
  if (trDk === "Eq") return true;
  const shortName = d.target.path[d.target.path.length - 1] ?? "";
  if (d.target.declKey === undefined && shortName === "Eq") return true;
  const tr =
    (trDk !== null ? traitsByKey.get(trDk) : undefined) ??
    (d.target.declKey === undefined ? traitsByShortName?.get(shortName) : undefined);
  if (tr === undefined) return false;
  return tr.members.some((m) => m.kind === "FnDecl" && m.params.length === 2 && ownOperatorOf(m) === "==");
}

export interface UserEqAggregateLookup {
  readonly resolveStruct: (
    t: TypeName,
  ) =>
    | {
        readonly typeParams: readonly TypeParam[];
        readonly fields: readonly { readonly type: TypeExpr }[];
      }
    | undefined;
  readonly resolveEnum: (
    t: TypeName,
  ) =>
    | {
        readonly typeParams: readonly TypeParam[];
        readonly decl: EnumDecl;
      }
    | undefined;
}

function replaceSelfInTypeExpr(t: TypeExpr, selfType: TypeExpr | null): TypeExpr {
  if (selfType === null) return t;
  switch (t.kind) {
    case "TypeName":
      if (t.path.length === 1 && t.path[0] === "Self") return selfType;
      return {
        ...t,
        segArgs: t.segArgs.map((seg) => seg.map((a) => replaceSelfInTypeExpr(a, selfType))),
      };
    case "TypeNullable":
      return { ...t, inner: replaceSelfInTypeExpr(t.inner, selfType) };
    case "TypeTuple":
      return { ...t, items: t.items.map((it) => replaceSelfInTypeExpr(it, selfType)) };
    case "TypeArray":
      return { ...t, elem: replaceSelfInTypeExpr(t.elem, selfType) };
    default:
      return t;
  }
}

/**
 * 含全部类型实参的稳定类型键序列化（供 `typeTreeContainsUserEq` 环检测去重）：
 * 绝不截断为“类型头 + 实参个数”，确保 `Box<Box<K>>`、`Box<Box<K>?>`、`Opt<Opt<K>>`、`Box<(Box<K>, i64)>`
 * 内外层键值互异，不跳过内层用户 `==` 检查。
 */
function serializeStableTypeKey(t: TypeExpr, aliases: ReadonlyMap<string, TypeAliasDecl>): string {
  const e = expandAliasWithMap(t, aliases);
  switch (e.kind) {
    case "TypeName": {
      const head = stableTypeHeadKey(e);
      const args = lastTypeArgs(e);
      if (args.length === 0) return head;
      return `${head}<${args.map((a) => serializeStableTypeKey(a, aliases)).join(",")}>`;
    }
    case "TypeNullable":
      return `${serializeStableTypeKey(e.inner, aliases)}?`;
    case "TypeTuple":
      return `(${e.items.map((x) => serializeStableTypeKey(x, aliases)).join(",")})`;
    case "TypeArray":
      return `[${e.len ?? "?"}]${serializeStableTypeKey(e.elem, aliases)}`;
    case "TypeSlice":
      return `${e.mutable ? "mut " : ""}[]${serializeStableTypeKey(e.elem, aliases)}`;
    case "TypeRef":
      return `${e.ctor}${e.params.length > 0 ? `(${e.params.join(",")})` : ""} ${serializeStableTypeKey(e.inner, aliases)}`;
    case "TypeConstArg":
      return `const:${e.expr.kind === "LiteralExpr" ? e.expr.value : e.expr.kind}`;
    default:
      return e.kind;
  }
}

/**
 * 供 `fv` 消费执行入口 `ImplProviderTable`：按 R03 §1.2 递归检查聚合体全部分量是否存在任一类型命中用户 Eq（或精确匹配到 `reported` Eq 条目）。
 */
export function typeTreeContainsUserEq(
  table: ImplProviderTable,
  rawTy: TypeExpr,
  lookup: UserEqAggregateLookup,
  selfType: TypeExpr | null = null,
  visiting: Set<string> = new Set(),
): boolean {
  const expanded = expandAliasWithMap(replaceSelfInTypeExpr(rawTy, selfType), table.runtime.typeAliases);

  switch (expanded.kind) {
    case "TypeNullable":
      if (isAutoDeriveBlocked(table, expanded, "Eq")) return true;
      return typeTreeContainsUserEq(table, expanded.inner, lookup, null, visiting);

    case "TypeTuple":
      if (isAutoDeriveBlocked(table, expanded, "Eq")) return true;
      return expanded.items.some((item) => typeTreeContainsUserEq(table, item, lookup, null, visiting));

    case "TypeArray":
      if (isAutoDeriveBlocked(table, expanded, "Eq")) return true;
      return typeTreeContainsUserEq(table, expanded.elem, lookup, null, visiting);

    case "TypeName": {
      if (isAutoDeriveBlocked(table, expanded, "Eq")) return true;
      // 第 0 步核对补充 #4：执行入口若精确匹配到 reported 的 ==/Eq 条目，fv 同样判 unverified（不按整个类型头误伤无关实例）
      const opCheck = selectOperator(table, expanded, "==", 2, undefined, { view: "exec" });
      if (opCheck.kind === "ok" || opCheck.kind === "reported") return true;
      const eqCheck = selectImpl(table, expanded, "Eq", { view: "exec" });
      if (eqCheck.kind === "ok" || eqCheck.kind === "reported") return true;

      const vKey = serializeStableTypeKey(expanded, table.runtime.typeAliases);
      if (visiting.has(vKey)) return false;
      visiting.add(vKey);
      try {
        const typeArgs = lastTypeArgs(expanded);
        const sInfo = lookup.resolveStruct(expanded);
        if (sInfo !== undefined) {
          for (const f of sInfo.fields) {
            const instF =
              sInfo.typeParams.length > 0 && sInfo.typeParams.length === typeArgs.length
                ? substTypeParamsStatic(f.type, sInfo.typeParams, typeArgs)
                : f.type;
            if (typeTreeContainsUserEq(table, instF, lookup, null, visiting)) return true;
          }
          return false;
        }

        const eInfo = lookup.resolveEnum(expanded);
        if (eInfo !== undefined) {
          for (const v of eInfo.decl.variants) {
            if (v.tuplePayload !== null) {
              for (const p of v.tuplePayload) {
                const instP =
                  eInfo.typeParams.length > 0 && eInfo.typeParams.length === typeArgs.length
                    ? substTypeParamsStatic(p, eInfo.typeParams, typeArgs)
                    : p;
                if (typeTreeContainsUserEq(table, instP, lookup, null, visiting)) return true;
              }
            } else if (v.recordPayload !== null) {
              for (const rf of v.recordPayload) {
                const instP =
                  eInfo.typeParams.length > 0 && eInfo.typeParams.length === typeArgs.length
                    ? substTypeParamsStatic(rf.type, eInfo.typeParams, typeArgs)
                    : rf.type;
                if (typeTreeContainsUserEq(table, instP, lookup, null, visiting)) return true;
              }
            }
          }
          return false;
        }

        return false;
      } finally {
        visiting.delete(vKey);
      }
    }

    default:
      return false;
  }
}
