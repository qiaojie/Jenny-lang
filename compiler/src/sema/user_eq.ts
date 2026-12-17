// ============================================================================
// sema/user_eq —— 编译器唯一的 impl 提供者枚举与用户 Eq 判定真值源（Q1 决策 A）
//
// 职责：
//   1. `enumerateImplProviders`：唯一一份逐 impl 实体提供者枚举与算符解析实现
//      （① impl 写出成员、③ trait 默认体织入、可选 inherentCover 过滤、
//       配对 .jni 蓝图桩 U1 @operator 继承与 core/operator_attr.ts 读取），
//      同时供 verify/decl_check/decl_index.ts（写入 explicitEq / memberCands /
//      memberAll / opCands）与 fv/**（保守头级用户 Eq 集合）复用；
//   2. 双视图同源导出（设计卡 §14.2 / D477）：
//      - 检查器逐位一致视图：decl_index.ts 通过回调注入原 matchPat inherentCover，
//        逐位保留 R03 §1.5 IT-4 过滤与既有 malformed / P-38 Q6 语义；
//      - fv 保守健全视图（buildConservativeUserEqHeads）：调用同一枚举器但省略
//        inherentCover 过滤、按类型头级汇总，彻底封堵 D477 固有同名 eq 遮蔽时的
//        运行期默认体调用与 R02/R03/R5 漏判；
//   3. `typeTreeContainsUserEqHead`：按 R03 §1.2 第 2 条递归检查聚合体全部分量
//      （struct 字段、enum 全变体载荷、tuple 分量、T? 内层，含别名与泛型实参代换）。
//
// 仅依赖 core/{ast,operator_attr}.ts 与 sema/{bound_alias,type_names,type_subst}.ts，
// 零模块级可变状态（E37 / E40 / E43 规则 8、9a 合规）。
// ============================================================================

import {
  type EnumDecl,
  type FnDecl,
  type ImplDecl,
  type ModuleFile,
  type TraitDecl,
  type TypeAliasDecl,
  type TypeExpr,
  type TypeName,
  type TypeParam,
  lastTypeArgs,
  moduleKeyOf,
} from "../core/ast.ts";
import { hasOperatorAttr, operatorOf, ownOperatorOf, traitMemberOf } from "../core/operator_attr.ts";
import { canonImplBoundsSuffix } from "./bound_alias.ts";
import { declKeyOfDecl, modKeyIn, nomName, unameOfKey } from "./type_names.ts";
import {
  blueprintImplTargetKey,
  canonicalErrorSpecKey,
  expandAliasWithMap,
  formatFnErrorSuffix,
  formatFnParamKey,
  mergeTraitDeclContracts,
  resolveImplTargetType,
  substTypeParamsStatic,
} from "./type_subst.ts";

// ============================================================================
// 1. 唯一提供者枚举器（decl_index.ts 与 fv 共用）
// ============================================================================

export interface ImplProviderEntityBase {
  readonly decl: ImplDecl;
  readonly trait: string | null;
  readonly forType: TypeExpr;
  readonly malformed: string | null;
}

export interface EnumeratedImplProvider<TEnt extends ImplProviderEntityBase> {
  readonly entity: TEnt;
  readonly fn: FnDecl;
  readonly viaDefault: boolean;
  /** 经 core/operator_attr.ts 与配对 .jni 蓝图桩（U1）回退算出的算符串 */
  readonly op: string | null;
}

export interface EnumeratedEntityProviders<TEnt extends ImplProviderEntityBase> {
  readonly entity: TEnt;
  readonly ownerHead: string;
  readonly providers: readonly EnumeratedImplProvider<TEnt>[];
}

export interface EnumerateImplProvidersInput<TEnt extends ImplProviderEntityBase> {
  readonly entities: readonly TEnt[];
  readonly traits: ReadonlyMap<string, TraitDecl>;
  readonly getPairKey: (ent: TEnt) => string;
  readonly isJniEntity: (ent: TEnt) => boolean;
  /**
   * 可选固有方法覆盖回调：
   * - `decl_index.ts` 通过回调注入原 `impl_pat.ts#matchPat` `inherentCover`，保证检查器逐位不变；
   * - `fv` 保守视图省略此回调，避免被 `D477` 固有同名 eq 遮蔽三方分歧绕过。
   */
  readonly inherentCover?: (ent: TEnt, memberName: string) => FnDecl | null;
}

/** 宿主类型头名（与 decl_index.ts:362-369 / :619-626 逐位一致） */
export function implOwnerHead(forType: TypeExpr, fallbackTarget: TypeName): string {
  if (forType.kind === "TypeName") return nomName(forType);
  if (forType.kind === "TypeSlice") return forType.mutable ? "mut []T" : "[]T";
  if (forType.kind === "TypeArray") return "[N]T";
  return nomName(fallbackTarget);
}

/**
 * 编译器唯一一份逐 impl 实体提供者枚举与算符解析（设计卡 §14.3）：
 * ① impl 写出的成员（同模块配对 .jni/.jn 收敛 + U1 蓝图桩 @operator 继承）；
 * ③ 非 malformed trait impl 的默认体织入（可选 inherentCover 过滤）。
 */
export function enumerateImplProviders<TEnt extends ImplProviderEntityBase>(
  input: EnumerateImplProvidersInput<TEnt>,
): readonly EnumeratedEntityProviders<TEnt>[] {
  const jnImplFns = new Set<string>();
  const bpStubFns = new Map<string, FnDecl>();

  for (const ent of input.entities) {
    if (ent.malformed !== null) continue;
    const pk = input.getPairKey(ent);
    if (!input.isJniEntity(ent)) {
      for (const m of ent.decl.members) {
        if (m.kind === "FnDecl" && m.body !== null) jnImplFns.add(`${pk}|${m.name}`);
      }
    } else {
      for (const m of ent.decl.members) {
        if (m.kind === "FnDecl" && m.body === null) {
          const mk = `${pk}|${m.name}`;
          if (!bpStubFns.has(mk)) bpStubFns.set(mk, m);
        }
      }
    }
  }

  const lookupTrait = (ent: TEnt): TraitDecl | undefined => {
    if (ent.trait === null) return undefined;
    return (
      input.traits.get(ent.trait) ??
      (ent.decl.target.declKey !== undefined
        ? input.traits.get(unameOfKey(ent.decl.target.declKey))
        : undefined) ??
      input.traits.get(nomName(ent.decl.target))
    );
  };

  const opOfProv = (ent: TEnt, fn: FnDecl, viaDefault: boolean): string | null => {
    const tr = lookupTrait(ent);
    const op = operatorOf(fn, viaDefault || ent.trait === null ? null : traitMemberOf(tr, fn));
    if (op !== null) return op;
    if (!viaDefault && !hasOperatorAttr(fn) && !input.isJniEntity(ent)) {
      const bpFn = bpStubFns.get(`${input.getPairKey(ent)}|${fn.name}`);
      if (bpFn !== undefined) return ownOperatorOf(bpFn);
    }
    return null;
  };

  const out: EnumeratedEntityProviders<TEnt>[] = [];
  for (const ent of input.entities) {
    const isBp = input.isJniEntity(ent);
    const pk = input.getPairKey(ent);
    const ownerHead = implOwnerHead(ent.forType, ent.decl.target);
    const provs: EnumeratedImplProvider<TEnt>[] = [];
    const ownFns = new Set<string>();

    for (const m of ent.decl.members) {
      if (m.kind !== "FnDecl") continue;
      ownFns.add(m.name);
      if (isBp && m.body === null && jnImplFns.has(`${pk}|${m.name}`)) continue;
      provs.push({ entity: ent, fn: m, viaDefault: false, op: opOfProv(ent, m, false) });
    }

    if (ent.malformed === null && ent.trait !== null) {
      const tr = lookupTrait(ent);
      if (tr !== undefined) {
        for (const tm of tr.members) {
          const isBuiltinDef =
            tm.kind === "FnDecl" &&
            tm.attrs?.some(
              (a) =>
                a.name === "builtin" &&
                a.args.some((arg) => arg.kind === "ident" && arg.text === "builtin_default"),
            ) === true;
          if (tm.kind !== "FnDecl" || (tm.body === null && !isBuiltinDef) || ownFns.has(tm.name)) continue;
          if (!isBuiltinDef && input.inherentCover !== undefined && input.inherentCover(ent, tm.name) !== null) continue;
          provs.push({ entity: ent, fn: tm, viaDefault: true, op: opOfProv(ent, tm, true) });
        }
      }
    }

    out.push({ entity: ent, ownerHead, providers: provs });
  }

  return out;
}

// ============================================================================
// 2. 类型头级用户 Eq 汇总（decl_index.ts 与 fv 共用）
// ============================================================================

export interface UserEqHeadSummary {
  /** 具有显式 impl Eq 或 2 参 == 算符提供者（含织入默认体）的类型头集合 */
  readonly explicitEqHeads: ReadonlySet<string>;
  /** 兜底标记：是否存在直接针对非名义聚合体（元组/可空）的用户 Eq 实现 */
  readonly hasNonNominalUserEq: boolean;
}

/**
 * 从唯一提供者枚举结果汇总类型头级用户 Eq 集合：
 * - 保留 decl_index.ts:389 既有语义：所有 `impl Eq` 实体（含 malformed）均登记 explicitEq；
 * - 保留 decl_index.ts:646 既有语义：所有 2 参 `op === "=="` 提供者（含默认体织入）均登记 explicitEq。
 */
export function collectUserEqHeadsFromProviders<TEnt extends ImplProviderEntityBase>(
  rows: readonly EnumeratedEntityProviders<TEnt>[],
): UserEqHeadSummary {
  const explicitEqHeads = new Set<string>();
  let hasNonNominalUserEq = false;

  const markOwner = (ent: TEnt, ownerHead: string): void => {
    explicitEqHeads.add(ownerHead);
    if (ent.forType.kind === "TypeTuple" || ent.forType.kind === "TypeNullable") {
      hasNonNominalUserEq = true;
    }
  };

  for (const row of rows) {
    if (row.entity.trait === "Eq") {
      markOwner(row.entity, row.ownerHead);
    }
    for (const p of row.providers) {
      if (p.op === "==" && p.fn.params.length === 2) {
        markOwner(row.entity, row.ownerHead);
      }
    }
  }

  return { explicitEqHeads, hasNonNominalUserEq };
}

// ============================================================================
// 3. fv 保守视图构建器与递归分量检查（设计卡 §14.2–§14.3、补充 B / R5）
// ============================================================================

export interface ConservativeUserEqHeads extends UserEqHeadSummary {
  readonly typeAliases: ReadonlyMap<string, TypeAliasDecl>;
}

export interface BuildConservativeUserEqInput {
  /** 全量程序文件（去重并集：blueprintFiles + coreFiles，含所有被导入模块的 .jni 与 .jn 实现文件） */
  readonly files: readonly ModuleFile[];
  readonly typeAliases: ReadonlyMap<string, TypeAliasDecl>;
  /** 可选预合并 trait 表；未传时从 files 按同口径合并（保留两侧 body 与 @operator 属性） */
  readonly traits?: ReadonlyMap<string, TraitDecl>;
  readonly headKey?: string;
}

interface SimpleImplEntity extends ImplProviderEntityBase {
  readonly modKey: string;
}

function serializeTypeExprKey(t: TypeExpr): string {
  switch (t.kind) {
    case "TypeName": {
      const args = lastTypeArgs(t);
      const head = t.declKey ?? nomName(t);
      return args.length === 0 ? head : `${head}<${args.map(serializeTypeExprKey).join(",")}>`;
    }
    case "TypeNullable":
      return `?(${serializeTypeExprKey(t.inner)})`;
    case "TypeTuple":
      return `(${t.items.map(serializeTypeExprKey).join(",")})`;
    case "TypeSlice":
      return `${t.mutable ? "mut " : ""}[]${serializeTypeExprKey(t.elem)}`;
    case "TypeArray":
      return `[${t.len}]${serializeTypeExprKey(t.elem)}`;
    case "TypeRef":
      return `${t.ctor}(${t.params.join(",")}) ${serializeTypeExprKey(t.inner)}`;
    case "TypeResult":
      return `${serializeTypeExprKey(t.ok)}${formatFnErrorSuffix(canonicalErrorSpecKey(t.error))}`;
    case "TypeFn": {
      const ps = t.params.map((p, i) => formatFnParamKey(t.paramModes[i], serializeTypeExprKey(p))).join(",");
      const retStr = t.ret.type.kind === "TypeFn" ? `(${serializeTypeExprKey(t.ret.type)})` : serializeTypeExprKey(t.ret.type);
      return `fn(${ps})->${retStr}${formatFnErrorSuffix(canonicalErrorSpecKey(t.ret.error))}`;
    }
    case "TypeDyn":
      return `${t.mode === "mut" ? "mut " : ""}dyn ${nomName(t.target)}`;
    case "TypeConstArg":
      return t.expr.kind === "LiteralExpr"
        ? `const:${t.expr.value}`
        : t.expr.kind === "IdentExpr"
          ? `const:${t.expr.name}`
          : "const:expr";
  }
}

/** 合并配对 .jni/.jn 两侧 TraitDecl，同时保留默认方法体与 @operator 等声明属性 */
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
    const mergedAttrs =
      !hasOperatorAttr(m) && hasOperatorAttr(pm) ? [...m.attrs, ...pm.attrs] : m.attrs;
    const mergedBody = m.body ?? pm.body;
    if (mergedAttrs !== m.attrs || mergedBody !== m.body) {
      changed = true;
      return { ...m, attrs: mergedAttrs, body: mergedBody };
    }
    return m;
  });
  return changed ? { ...base, members } : base;
}

/**
 * 构建 `fv` 专用保守用户 Eq 类型头集合（设计卡 §14.2 / 补充 B / R5）：
 * - 复用唯一函数 `enumerateImplProviders`，但**刻意省略 `inherentCover` 回调**，
 *   使 trait 默认体 `@operator("==")` 即使存在固有同名 `fn eq` 也进入保守集合（封堵 D477）；
 * - `fvPairKey` 使用 `modKey | trait | blueprintImplTargetKey | typeParams+bounds`：
 *   绝不会把不同 impl 误配对，即便配对未命中也会保留 `.jni` 桩自身 `@operator("==")`，只偏向保守。
 */
export function buildConservativeUserEqHeads(input: BuildConservativeUserEqInput): ConservativeUserEqHeads {
  const dedupFiles: ModuleFile[] = [];
  const seenFiles = new Set<ModuleFile>();
  for (const f of input.files) {
    if (seenFiles.has(f)) continue;
    seenFiles.add(f);
    dedupFiles.push(f);
  }

  const effHeadKey = input.headKey ?? (dedupFiles[0] !== undefined ? moduleKeyOf(dedupFiles[0]) : "<main>");

  const traits = new Map<string, TraitDecl>();
  if (input.traits !== undefined) {
    for (const [k, v] of input.traits.entries()) traits.set(k, v);
  }
  // 始终从全量 files 补齐合并 .jni/.jn 两侧 TraitDecl，保留默认体 body 与 @operator 属性
  for (const f of dedupFiles) {
    const mk = modKeyIn(f, effHeadKey);
    for (const it of f.items) {
      if (it.kind !== "TraitDecl") continue;
      const dk = declKeyOfDecl(mk, it.name);
      const un = unameOfKey(dk);
      const merged = mergeTraitDeclWithAttrs(traits.get(un) ?? traits.get(dk), it);
      traits.set(un, merged);
      traits.set(dk, merged);
    }
  }

  const entities: SimpleImplEntity[] = [];
  for (const f of dedupFiles) {
    const mk = modKeyIn(f, effHeadKey);
    for (const it of f.items) {
      if (it.kind !== "ImplDecl") continue;
      const forType = resolveImplTargetType(it, input.typeAliases);
      const trait = it.forType !== null ? nomName(it.target) : null;
      entities.push({
        decl: it,
        trait,
        forType,
        malformed: null,
        modKey: mk,
      });
    }
  }

  const fvPairKey = (ent: SimpleImplEntity): string => {
    const targetKey =
      blueprintImplTargetKey(ent.forType, ent.decl.typeParams, input.typeAliases) ??
      serializeTypeExprKey(ent.forType);
    const tpNames = ent.decl.typeParams.map((tp) => tp.name).join(",");
    return `${ent.modKey}|${ent.trait ?? ""}|${targetKey}|${tpNames}${canonImplBoundsSuffix(ent.decl)}`;
  };

  const rows = enumerateImplProviders({
    entities,
    traits,
    getPairKey: fvPairKey,
    isJniEntity: (ent) => ent.decl.span.file.endsWith(".jni"),
    // 保守健全视图：刻意省略 inherentCover（封堵 D477 运行期调用默认体分歧）
  });

  const summary = collectUserEqHeadsFromProviders(rows);
  return {
    explicitEqHeads: summary.explicitEqHeads,
    hasNonNominalUserEq: summary.hasNonNominalUserEq,
    typeAliases: input.typeAliases,
  };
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
    default:
      return t;
  }
}

/**
 * 按 R03 §1.2 第 2 条递归检查聚合体全部分量（结构体字段、枚举全部变体载荷、元组分量、
 * T? 内层，含 Self / 别名展开与泛型实参代换）是否存在任一类型头命中用户 Eq。
 */
export function typeTreeContainsUserEqHead(
  heads: ConservativeUserEqHeads,
  rawTy: TypeExpr,
  lookup: UserEqAggregateLookup,
  selfType: TypeExpr | null = null,
  visiting: Set<string> = new Set(),
): boolean {
  const expanded = expandAliasWithMap(replaceSelfInTypeExpr(rawTy, selfType), heads.typeAliases);

  switch (expanded.kind) {
    case "TypeNullable":
      if (heads.hasNonNominalUserEq) return true;
      return typeTreeContainsUserEqHead(heads, expanded.inner, lookup, null, visiting);

    case "TypeTuple":
      if (heads.hasNonNominalUserEq) return true;
      return expanded.items.some((item) =>
        typeTreeContainsUserEqHead(heads, item, lookup, null, visiting),
      );

    case "TypeName": {
      const nom = nomName(expanded);
      if (
        heads.explicitEqHeads.has(nom) ||
        (expanded.declKey !== undefined &&
          (heads.explicitEqHeads.has(expanded.declKey) ||
            heads.explicitEqHeads.has(unameOfKey(expanded.declKey))))
      ) {
        return true;
      }

      const vKey = serializeTypeExprKey(expanded);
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
            if (typeTreeContainsUserEqHead(heads, instF, lookup, null, visiting)) {
              return true;
            }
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
                if (typeTreeContainsUserEqHead(heads, instP, lookup, null, visiting)) {
                  return true;
                }
              }
            } else if (v.recordPayload !== null) {
              for (const rf of v.recordPayload) {
                const instP =
                  eInfo.typeParams.length > 0 && eInfo.typeParams.length === typeArgs.length
                    ? substTypeParamsStatic(rf.type, eInfo.typeParams, typeArgs)
                    : rf.type;
                if (typeTreeContainsUserEqHead(heads, instP, lookup, null, visiting)) {
                  return true;
                }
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
