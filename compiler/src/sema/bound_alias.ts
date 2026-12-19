// ============================================================================
// sema/bound_alias —— Trait 约束别名（P-32）单一分类与展开真值源
//
// 全编译器唯一允许直接读取 TypeParam.bounds / TypeParam.unionBounds /
// AssocTypeDecl.bounds / TypeAliasDecl.boundTargets 进行语义展开的入口：
//   - decl_check（decl_index / ctfe / bounds / decl_rules / operators / check / member_access）
//   - predicates / borrow_cfg/build / effect_inferencer
//   - backend/js/gen
//   - frontend/blueprint_signature
//
// 内建超 trait 闭包（目前仅 Ord: Eq）唯一在此读取 BASE_BUILTIN_INDEX.traitSupertraits，
// 不在下游重复硬编码。由常驻守卫 compiler/tools/bound_entry_guard.ts 强制禁止绕过。
// ============================================================================

import {
  moduleKeyOf,
  type ImplDecl,
  type ModuleFile,
  type TraitDecl,
  type TypeAliasDecl,
  type TypeExpr,
  type TypeName,
  type TypeParam,
} from "../core/ast.ts";
import { declKeyOfDecl, displayName, modKeyIn, nomName, unameOfKey } from "./type_names.ts";
import { AUTO_MARKER_TRAITS, BUILTIN_TRAITS, BUILTIN_TYPE_SET_ALIASES } from "./builtins.ts";
import { getBuiltinSupertraits } from "./builtin_index.ts";
import { printType } from "../frontend/ast_printer.ts";

export interface ResolvedTraitBound {
  /** 规范键（用户 trait 为 unameOfKey(declKey) 或裸名；内建 trait / 标记 trait 为裸名） */
  readonly key: string;
  /** 原始 trait 展示名（用于诊断，如 `Hash`、`a.Foo`） */
  readonly displayName: string;
  /** 保留完整 TypeName（含 declKey 与 segArgs，不丢泛型 trait 实参） */
  readonly node: TypeName;
  /** 来源约束别名展示串（9A，如 `Key = Eq + Hash`；直接书写时为 null） */
  readonly sourceAlias: string | null;
}

export interface ResolvedBoundAlias {
  readonly key: string;
  readonly name: string;
  readonly decl: TypeAliasDecl;
  /** 若包含类型并集 / TypeSetAlias 则为求交后的候选类型表（未按 traits 过滤）；纯 trait 组合为 null */
  readonly cands: readonly TypeExpr[] | null;
  /** 展开并经内建超 trait 闭包、按声明身份键去重排序后的 trait 约束列表 */
  readonly traits: readonly ResolvedTraitBound[];
  /** 面向诊断的展开形（如 `Eq + Hash` 或 `Int + Hash`） */
  readonly display: string;
  /** 是否存在循环依赖（供 E0342 避免级联） */
  readonly cyclic: boolean;
  /** `+` 组合中出现的具体值类型 / ValueTypeAlias（违例，报 E0343） */
  readonly invalidConcrete: readonly TypeName[];
  /** `|` 并集中出现的 trait 或 BoundAlias（违例，报 E0343） */
  readonly invalidUnionBoundItems: readonly TypeExpr[];
  /** 直接写在 `+` 中的原始项（用于检查裸泛型 trait 缺实参 E0346） */
  readonly rawBoundItems: readonly TypeName[];
}

export interface ClassifiedAliases {
  readonly valueAliases: ReadonlyMap<string, TypeAliasDecl>;
  readonly typeSets: ReadonlyMap<string, readonly TypeExpr[]>;
  readonly boundAliases: ReadonlyMap<string, ResolvedBoundAlias>;
}

export interface BoundAliasContext {
  readonly typeSets: ReadonlyMap<string, readonly TypeExpr[]>;
  readonly boundAliases: ReadonlyMap<string, ResolvedBoundAlias>;
  readonly valueAliases: ReadonlyMap<string, TypeAliasDecl>;
  /** 按完整 `declKey` 索引的普通值类型别名（不受 `activeNames` 波动影响，供 `canonImplBoundsKey` 统一展开） */
  readonly valueAliasesByDeclKey?: ReadonlyMap<string, TypeAliasDecl>;
  readonly isTraitKey: (key: string) => boolean;
  /** P-33 Q7-B′：用户 trait 声明的标记超 trait 映射（按 DeclKey 唯一名键控；缺省时按空表失败关闭） */
  readonly userTraitSupertraits?: ReadonlyMap<string, readonly string[]>;
  readonly keyOfTypeName?: (t: TypeName) => string;
  readonly keyOfTypeExpr?: (t: TypeExpr) => string;
}

export interface ExpandedConstraints {
  /** 合并并求交后的候选类型列表（未按 traits 过滤）；不含类型集/并集时为 null */
  readonly rawUnionTypes: readonly TypeExpr[] | null;
  /** 展开并经内建超 trait 闭包后的规范 trait 列表（按 key 去重排序） */
  readonly traits: readonly ResolvedTraitBound[];
  /** 规范 trait 键集合（含内建超 trait 闭包） */
  readonly traitKeys: ReadonlySet<string>;
  /** 规范内建标记 trait 名集合（`TrivialCopy` / `SharedValue` / `Send` / `Sync`） */
  readonly markerNames: ReadonlySet<string>;
  /** trait key → 来源约束别名展示串（如 `Key = Eq + Hash`），供 9A 诊断 */
  readonly sources: ReadonlyMap<string, string>;
  /** 本约束位直接引用的约束别名展示列表（如 `["EH = Eq + Hash"]`），供 9A E0339 */
  readonly aliasDisplays: readonly string[];
  /** 本约束位直接引用的约束别名规范键列表 */
  readonly referencedBoundAliases: readonly string[];
  /** `|` 并集中误写的 trait / 约束别名项（用于报 E0343） */
  readonly invalidUnionBoundItems: readonly TypeExpr[];
  /** `+` 中误写的具体值类型（用于报 E0343） */
  readonly invalidConcrete: readonly TypeName[];
}

const BUILTIN_SYNTH_SPAN = { file: "<builtin>", startLine: 1, startCol: 1, endLine: 1, endCol: 1 };

function makeBuiltinTypeSets(): Map<string, readonly TypeExpr[]> {
  const out = new Map<string, readonly TypeExpr[]>();
  for (const [name, members] of Object.entries(BUILTIN_TYPE_SET_ALIASES)) {
    out.set(
      name,
      members.map((m) => ({
        kind: "TypeName" as const,
        path: [m],
        segArgs: [[]],
        span: BUILTIN_SYNTH_SPAN,
      })),
    );
  }
  return out;
}

const DEFAULT_BUILTIN_TYPE_SETS: ReadonlyMap<string, readonly TypeExpr[]> = makeBuiltinTypeSets();

function serBoundErrorSpec(err: import("../core/ast.ts").ErrorSpec | null): string {
  if (err === null) return "";
  if (err.kind === "ErrorAny") return "!AnyError";
  if (err.kind === "ErrorSingle") {
    const k = nomName(err.target);
    return k === "AnyError" ? "!AnyError" : `!${k}`;
  }
  const uniq = [...new Set(err.targets.map((t) => nomName(t)))].sort();
  return uniq.length === 1 ? `!${uniq[0]!}` : `!(${uniq.join("|")})`;
}

function defaultTypeExprKey(t: TypeExpr): string {
  switch (t.kind) {
    case "TypeName": {
      const k = nomName(t);
      const args = t.segArgs[t.path.length - 1] ?? [];
      return args.length === 0 ? k : `${k}<${args.map(defaultTypeExprKey).join(",")}>`;
    }
    case "TypeSlice":
      return `${t.mutable ? "mut " : ""}[]${defaultTypeExprKey(t.elem)}`;
    case "TypeArray":
      return `[${t.len}]${defaultTypeExprKey(t.elem)}`;
    case "TypeNullable":
      return `?(${defaultTypeExprKey(t.inner)})`;
    case "TypeTuple":
      return `(${t.items.map(defaultTypeExprKey).join(",")})`;
    case "TypeRef":
      return `${t.ctor}(${t.params.join(",")})${defaultTypeExprKey(t.inner)}`;
    case "TypeDyn":
      return `${t.mode === "mut" ? "mut " : ""}dyn ${defaultTypeExprKey(t.target)}`;
    case "TypeFn": {
      const ps = t.params.map((p, i) => `${t.paramModes[i] ? `${t.paramModes[i]}:` : ""}${defaultTypeExprKey(p)}`).join(",");
      const retStr = t.ret.type.kind === "TypeFn" ? `(${defaultTypeExprKey(t.ret.type)})` : defaultTypeExprKey(t.ret.type);
      return `fn(${ps})->${retStr}${serBoundErrorSpec(t.ret.error)}`;
    }
    case "TypeResult":
      return `${defaultTypeExprKey(t.ok)}${serBoundErrorSpec(t.error)}`;
    default:
      return printType(t);
  }
}

function expandValueAliasRec(
  t: TypeExpr,
  valueAliases: ReadonlyMap<string, TypeAliasDecl>,
  keyOfTN: (tn: TypeName) => string,
  seen: Set<string> = new Set(),
): TypeExpr {
  if (t.kind !== "TypeName") return t;
  const k = keyOfTN(t);
  const d = valueAliases.get(k);
  if (!d || d.typeParams.length > 0 || d.targets.length !== 1 || seen.has(k)) return t;
  const next = new Set(seen);
  next.add(k);
  return expandValueAliasRec(d.targets[0]!, valueAliases, keyOfTN, next);
}

/**
 * P-33 Q7-B′：从 trait 声明表收集用户 trait 声明的超 trait（全编译器读取 `TraitDecl.supertraits` 的唯一入口之一，由 E40 守卫）。
 * 返回按传入键（DeclKey 唯一名）索引的只读映射。
 */
export function collectUserTraitSupertraits(
  traits: ReadonlyMap<string, TraitDecl>,
): Map<string, readonly string[]> {
  const out = new Map<string, readonly string[]>();
  for (const [key, d] of traits) {
    if (d.supertraits && d.supertraits.length > 0) {
      out.set(key, d.supertraits.map((st) => st.path.join(".")));
    }
  }
  return out;
}

function addTraitWithSupertraits(
  target: Map<string, ResolvedTraitBound>,
  node: TypeName,
  key: string,
  sourceAlias: string | null,
  userTraitSupertraits?: ReadonlyMap<string, readonly string[]>,
): void {
  if (!target.has(key)) {
    target.set(key, {
      key,
      displayName: displayName(key),
      node,
      sourceAlias,
    });
  }
  // P-31 #18 + P-32 M2 + P-33 Q7-B′：内建超 trait 闭包与用户 trait 标记超 trait 的唯一传递 BFS 展开入口
  const queue: string[] = [key];
  const visited = new Set<string>([key]);
  while (queue.length > 0) {
    const cur = queue.shift()!;
    const builtinSupers = getBuiltinSupertraits(cur);
    const userSupers = userTraitSupertraits?.get(cur) ?? [];
    for (const sup of [...builtinSupers, ...userSupers]) {
      if (!target.has(sup)) {
        const supNode: TypeName = {
          kind: "TypeName",
          path: [sup],
          segArgs: [[]],
          span: node.span,
        };
        target.set(sup, {
          key: sup,
          displayName: sup,
          node: supNode,
          sourceAlias,
        });
      }
      if (!visited.has(sup)) {
        visited.add(sup);
        queue.push(sup);
      }
    }
  }
}

function intersectCands(
  cur: Map<string, TypeExpr> | null,
  incoming: readonly TypeExpr[],
  valueAliases: ReadonlyMap<string, TypeAliasDecl>,
  keyOfTN: (tn: TypeName) => string,
  keyOfTE: (te: TypeExpr) => string,
): Map<string, TypeExpr> {
  const incMap = new Map<string, TypeExpr>();
  for (const raw of incoming) {
    const exp = expandValueAliasRec(raw, valueAliases, keyOfTN);
    incMap.set(keyOfTE(exp), exp);
  }
  if (cur === null) return incMap;
  const out = new Map<string, TypeExpr>();
  for (const [k, v] of cur) {
    if (incMap.has(k)) out.set(k, v);
  }
  return out;
}

export interface ClassifyOptions {
  readonly rawAliases: ReadonlyMap<string, TypeAliasDecl>;
  readonly isTraitKey: (key: string) => boolean;
  readonly userTraitSupertraits?: ReadonlyMap<string, readonly string[]>;
  readonly keyOfTypeName?: (t: TypeName) => string;
  readonly keyOfTypeExpr?: (t: TypeExpr) => string;
  readonly builtinTypeSets?: ReadonlyMap<string, readonly TypeExpr[]>;
  /** 配对重述比较（8A）时跳过自身，避免展开正在比较的别名 */
  readonly selfSkip?: ReadonlySet<string>;
}

/**
 * 顶层 `type` 三分递归分类（ValueTypeAlias / TypeSetAlias / BoundAlias）。
 * 单一真值源：decl_index、gen.ts、predicates、borrow_cfg、effect_inferencer、blueprint_signature 全部复用。
 */
export function classifyTypeAliases(opts: ClassifyOptions): ClassifiedAliases {
  const { rawAliases, isTraitKey, selfSkip } = opts;
  const keyOfTN = opts.keyOfTypeName ?? nomName;
  const keyOfTE = opts.keyOfTypeExpr ?? defaultTypeExprKey;
  const builtinSets = opts.builtinTypeSets ?? DEFAULT_BUILTIN_TYPE_SETS;

  const kindMemo = new Map<string, "value" | "typeset" | "bound" | "cyclic">();

  const classifyOne = (key: string, visiting: Set<string>): "value" | "typeset" | "bound" | "cyclic" => {
    const cached = kindMemo.get(key);
    if (cached !== undefined) return cached;
    if (selfSkip?.has(key)) return "value";
    if (builtinSets.has(key)) return "typeset";
    const d = rawAliases.get(key);
    if (!d) return "value";
    if (visiting.has(key)) return "cyclic";

    const nextV = new Set(visiting);
    nextV.add(key);

    // 1. 语法上带 `+`（含 2B `A | B + Tr`）→ BoundAlias
    if (d.boundTargets && d.boundTargets.length > 0) {
      kindMemo.set(key, "bound");
      return "bound";
    }
    // 2. 语法上带 `|` 且无 `+` → TypeSetAlias
    if (d.targets.length > 1) {
      kindMemo.set(key, "typeset");
      return "typeset";
    }
    // 3. 单目标：按目标递归判定（3A：单成员指向 trait 或另一 BoundAlias → BoundAlias）
    if (d.targets.length === 1) {
      const single = d.targets[0]!;
      if (single.kind === "TypeName") {
        const tKey = keyOfTN(single);
        if (isTraitKey(tKey)) {
          kindMemo.set(key, "bound");
          return "bound";
        }
        if (builtinSets.has(tKey)) {
          kindMemo.set(key, "typeset");
          return "typeset";
        }
        if (rawAliases.has(tKey) && !selfSkip?.has(tKey)) {
          const sub = classifyOne(tKey, nextV);
          if (sub === "cyclic") {
            // 暂不缓存 cyclic 以便外层感知
            return "cyclic";
          }
          kindMemo.set(key, sub);
          return sub;
        }
      }
    }
    kindMemo.set(key, "value");
    return "value";
  };

  for (const key of rawAliases.keys()) {
    classifyOne(key, new Set());
  }

  const valueAliases = new Map<string, TypeAliasDecl>();
  for (const [key, d] of rawAliases) {
    const k = kindMemo.get(key) ?? "value";
    if (k === "value") valueAliases.set(key, d);
  }

  // 展开 TypeSetAlias
  const typeSets = new Map<string, readonly TypeExpr[]>(builtinSets);
  const expandTypeSet = (key: string, visiting: Set<string>): readonly TypeExpr[] => {
    const existing = typeSets.get(key);
    if (existing !== undefined) return existing;
    if (visiting.has(key)) return [];
    const d = rawAliases.get(key);
    if (!d) return [];
    const nextV = new Set(visiting);
    nextV.add(key);
    const out: TypeExpr[] = [];
    const seen = new Set<string>();
    const addOne = (t: TypeExpr): void => {
      const exp = expandValueAliasRec(t, valueAliases, keyOfTN);
      const ek = keyOfTE(exp);
      if (!seen.has(ek)) {
        seen.add(ek);
        out.push(exp);
      }
    };
    for (const t of d.targets) {
      if (t.kind === "TypeName") {
        const tk = keyOfTN(t);
        if (builtinSets.has(tk) || kindMemo.get(tk) === "typeset") {
          for (const m of expandTypeSet(tk, nextV)) addOne(m);
          continue;
        }
      }
      addOne(t);
    }
    typeSets.set(key, out);
    return out;
  };

  for (const [key] of rawAliases) {
    if (kindMemo.get(key) === "typeset") {
      expandTypeSet(key, new Set());
    }
  }

  // 展开 BoundAlias
  const boundAliases = new Map<string, ResolvedBoundAlias>();
  const expandBoundAlias = (key: string, visiting: Set<string>): ResolvedBoundAlias => {
    const cached = boundAliases.get(key);
    if (cached !== undefined) return cached;
    const d = rawAliases.get(key)!;
    if (visiting.has(key)) {
      return {
        key,
        name: d.name,
        decl: d,
        cands: null,
        traits: [],
        display: d.name,
        cyclic: true,
        invalidConcrete: [],
        invalidUnionBoundItems: [],
        rawBoundItems: [],
      };
    }
    const nextV = new Set(visiting);
    nextV.add(key);

    let candMap: Map<string, TypeExpr> | null = null;
    const traitMap = new Map<string, ResolvedTraitBound>();
    const invalidConcrete: TypeName[] = [];
    const invalidUnionBoundItems: TypeExpr[] = [];
    const rawBoundItems: TypeName[] = [];
    let cyclic = false;
    const displayParts: string[] = [];

    // 2B 情形：targets 有 `|` 并集项，同时有 boundTargets
    if (d.targets.length > 0 && d.boundTargets && d.boundTargets.length > 0) {
      const unionCands: TypeExpr[] = [];
      const uDisplay: string[] = [];
      for (const t of d.targets) {
        uDisplay.push(printType(t));
        if (t.kind === "TypeName") {
          const tk = keyOfTN(t);
          if (isTraitKey(tk) || kindMemo.get(tk) === "bound") {
            invalidUnionBoundItems.push(t);
            continue;
          }
          if (typeSets.has(tk)) {
            unionCands.push(...typeSets.get(tk)!);
            continue;
          }
        }
        unionCands.push(t);
      }
      candMap = intersectCands(null, unionCands, valueAliases, keyOfTN, keyOfTE);
      displayParts.push(uDisplay.join(" | "));
    }

    // 处理 `+` 项，或单成员 BoundAlias 的唯一目标
    const items: readonly TypeName[] =
      d.boundTargets && d.boundTargets.length > 0
        ? d.boundTargets
        : d.targets.length === 1 && d.targets[0]!.kind === "TypeName"
          ? [d.targets[0]!]
          : [];

    for (const item of items) {
      rawBoundItems.push(item);
      displayParts.push(printType(item));
      const ik = keyOfTN(item);
      if (isTraitKey(ik)) {
        addTraitWithSupertraits(traitMap, item, ik, null, opts.userTraitSupertraits);
      } else if (typeSets.has(ik)) {
        candMap = intersectCands(candMap, typeSets.get(ik)!, valueAliases, keyOfTN, keyOfTE);
      } else if (rawAliases.has(ik) && kindMemo.get(ik) === "bound" && !selfSkip?.has(ik)) {
        const sub = expandBoundAlias(ik, nextV);
        if (sub.cyclic) cyclic = true;
        for (const tr of sub.traits) {
          addTraitWithSupertraits(traitMap, tr.node, tr.key, null, opts.userTraitSupertraits);
        }
        if (sub.cands !== null) {
          candMap = intersectCands(candMap, sub.cands, valueAliases, keyOfTN, keyOfTE);
        }
      } else if (rawAliases.has(ik) && visiting.has(ik)) {
        cyclic = true;
      } else if (d.boundTargets && d.boundTargets.length > 0) {
        // 仅在 `+` 组合中，非 trait/非类型集/非约束别名（且已声明）才计入具体值类型违例
        // 未声明名由 resolver 报 E0347，这里只收集非未知名或统一交由 ctfe 判定
        invalidConcrete.push(item);
      }
    }

    const sortedTraits = [...traitMap.values()].sort((a, b) => a.key.localeCompare(b.key));
    const cands = candMap !== null ? [...candMap.values()] : null;
    const res: ResolvedBoundAlias = {
      key,
      name: d.name,
      decl: d,
      cands,
      traits: sortedTraits,
      display: displayParts.join(" + ") || d.name,
      cyclic,
      invalidConcrete,
      invalidUnionBoundItems,
      rawBoundItems,
    };
    boundAliases.set(key, res);
    return res;
  };

  for (const [key] of rawAliases) {
    if (kindMemo.get(key) === "bound") {
      expandBoundAlias(key, new Set());
    }
  }

  return { valueAliases, typeSets, boundAliases };
}

/**
 * 展开一组约束（`bounds` + `unionBounds`），供 `expandTypeParamConstraints` 与 `AssocTypeDecl.bounds` 共用。
 */
export function expandBoundList(
  bounds: readonly TypeName[] | null | undefined,
  unionBounds: readonly TypeExpr[] | null | undefined,
  ctx: BoundAliasContext,
): ExpandedConstraints {
  const keyOfTN = ctx.keyOfTypeName ?? nomName;
  const keyOfTE = ctx.keyOfTypeExpr ?? defaultTypeExprKey;

  let candMap: Map<string, TypeExpr> | null = null;
  const traitMap = new Map<string, ResolvedTraitBound>();
  const sources = new Map<string, string>();
  const aliasDisplays: string[] = [];
  const referencedBoundAliases: string[] = [];
  const invalidUnionBoundItems: TypeExpr[] = [];
  const invalidConcrete: TypeName[] = [];

  if (unionBounds && unionBounds.length > 0) {
    const unionCands: TypeExpr[] = [];
    for (const ub of unionBounds) {
      if (ub.kind === "TypeName") {
        const uk = keyOfTN(ub);
        if (ctx.isTraitKey(uk) || ctx.boundAliases.has(uk)) {
          invalidUnionBoundItems.push(ub);
          continue;
        }
        const ts = ctx.typeSets.get(uk);
        if (ts !== undefined) {
          unionCands.push(...ts);
          continue;
        }
      }
      unionCands.push(ub);
    }
    candMap = intersectCands(null, unionCands, ctx.valueAliases, keyOfTN, keyOfTE);
  }

  for (const b of bounds ?? []) {
    const bk = keyOfTN(b);
    const ba = ctx.boundAliases.get(bk);
    if (ba !== undefined) {
      referencedBoundAliases.push(bk);
      const srcLabel = `${printType(b)} = ${ba.display}`;
      aliasDisplays.push(srcLabel);
      for (const tr of ba.traits) {
        if (!sources.has(tr.key)) sources.set(tr.key, srcLabel);
        addTraitWithSupertraits(traitMap, tr.node, tr.key, srcLabel, ctx.userTraitSupertraits);
      }
      if (ba.cands !== null) {
        candMap = intersectCands(candMap, ba.cands, ctx.valueAliases, keyOfTN, keyOfTE);
      }
      continue;
    }
    const ts = ctx.typeSets.get(bk);
    if (ts !== undefined) {
      candMap = intersectCands(candMap, ts, ctx.valueAliases, keyOfTN, keyOfTE);
      continue;
    }
    if (ctx.isTraitKey(bk)) {
      addTraitWithSupertraits(traitMap, b, bk, null, ctx.userTraitSupertraits);
      continue;
    }
    // 未知名字（resolver 已报 E0347）或非法具体类型：保留为 trait 项以便既有未知名逻辑不崩，并记入 invalidConcrete
    addTraitWithSupertraits(traitMap, b, bk, null, ctx.userTraitSupertraits);
    invalidConcrete.push(b);
  }

  const traits = [...traitMap.values()].sort((a, b) => a.key.localeCompare(b.key));
  const traitKeys = new Set<string>();
  const markerNames = new Set<string>();
  for (const tr of traits) {
    traitKeys.add(tr.key);
    const tail = tr.node.path[tr.node.path.length - 1] ?? tr.key;
    if (AUTO_MARKER_TRAITS.has(tr.key)) markerNames.add(tr.key);
    else if (AUTO_MARKER_TRAITS.has(tail)) markerNames.add(tail);
  }

  return {
    rawUnionTypes: candMap !== null ? [...candMap.values()] : null,
    traits,
    traitKeys,
    markerNames,
    sources,
    aliasDisplays,
    referencedBoundAliases,
    invalidUnionBoundItems,
    invalidConcrete,
  };
}

/**
 * 展开单个泛型形参 `TypeParam` 的约束——全编译器消费 `TypeParam.bounds` / `TypeParam.unionBounds` 的唯一入口。
 */
export function expandTypeParamConstraints(tp: TypeParam, ctx: BoundAliasContext): ExpandedConstraints {
  if (tp.isConst) {
    return {
      rawUnionTypes: null,
      traits: [],
      traitKeys: new Set(),
      markerNames: new Set(),
      sources: new Map(),
      aliasDisplays: [],
      referencedBoundAliases: [],
      invalidUnionBoundItems: [],
      invalidConcrete: [],
    };
  }
  return expandBoundList(tp.bounds, tp.unionBounds, ctx);
}

/** 唯一入口检查 TypeParam 的常量类型 / trait 约束 / 并集约束中是否存在满足 pred 的类型节点（遵守 E40） */
export function typeParamHasMatchingType(tp: TypeParam, pred: (t: TypeExpr) => boolean): boolean {
  if (tp.constType != null && pred(tp.constType)) return true;
  if (tp.bounds != null && tp.bounds.some((b) => pred(b))) return true;
  if (tp.unionBounds != null && tp.unionBounds.some((u) => pred(u))) return true;
  return false;
}

/**
 * 为 `decl_check` 之外的子系统（`predicates`、`borrow_cfg`、`effect_inferencer`、`backend/js/gen`）
 * 从模块文件集合一次性构建 `BoundAliasContext`。
 */
export function buildBoundAliasContextFromFiles(
  files: readonly ModuleFile[],
  selfSkip?: ReadonlySet<string>,
): BoundAliasContext {
  const rawAliases = new Map<string, TypeAliasDecl>();
  const rawAliasesByDeclKey = new Map<string, { readonly dk: string; readonly uk: string; readonly decl: TypeAliasDecl }>();
  const traitKeys = new Set<string>([...BUILTIN_TRAITS, ...AUTO_MARKER_TRAITS]);
  const userTraitSupertraits = new Map<string, readonly string[]>();

  const headKey = files[0] !== undefined ? moduleKeyOf(files[0]) : moduleKeyOf({ module: null });
  const registerFile = (f: ModuleFile): void => {
    const mk = modKeyIn(f, headKey);
    for (const it of f.items) {
      if (it.kind === "TraitDecl") {
        const uk = mk ? unameOfKey(declKeyOfDecl(mk, it.name)) : it.name;
        traitKeys.add(uk);
        traitKeys.add(it.name);
        if (it.supertraits && it.supertraits.length > 0) {
          const sups = it.supertraits.map((st) => st.path.join("."));
          userTraitSupertraits.set(uk, sups);
          if (!userTraitSupertraits.has(it.name)) userTraitSupertraits.set(it.name, sups);
        }
      } else if (it.kind === "TypeAliasDecl") {
        const dk = mk ? declKeyOfDecl(mk, it.name) : it.name;
        const uk = mk ? unameOfKey(dk) : it.name;
        rawAliases.set(uk, it);
        if (!rawAliases.has(it.name)) rawAliases.set(it.name, it);
        rawAliasesByDeclKey.set(dk, { dk, uk, decl: it });
      }
    }
  };
  for (const f of files) registerFile(f);

  const isTraitKey = (k: string): boolean => traitKeys.has(k);
  const classified = classifyTypeAliases({
    rawAliases,
    isTraitKey,
    userTraitSupertraits,
    selfSkip,
  });

  const valueAliasesByDeclKey = new Map<string, TypeAliasDecl>();
  for (const { dk, uk, decl } of rawAliasesByDeclKey.values()) {
    if (classified.valueAliases.has(uk) || classified.valueAliases.has(decl.name)) {
      valueAliasesByDeclKey.set(dk, decl);
    }
  }

  return {
    typeSets: classified.typeSets,
    boundAliases: classified.boundAliases,
    valueAliases: classified.valueAliases,
    valueAliasesByDeclKey,
    isTraitKey,
    userTraitSupertraits,
  };
}

/** 读取 `AssocTypeDecl` 的约束列表经同一入口展开（供 `decl_rules` / `blueprint_signature` 使用） */
export function expandAssocTypeBounds(
  decl: { readonly bounds: readonly TypeName[] | null },
  ctx: BoundAliasContext,
): ExpandedConstraints {
  return expandBoundList(decl.bounds, null, ctx);
}

/** P-33 Q7-B′：读取 `TraitDecl.supertraits` 经同一入口展开（供 `decl_rules` / `bounds` / `blueprint_signature` 使用，由 E40 守卫） */
export function expandTraitSupertraits(
  decl: TraitDecl,
  ctx: BoundAliasContext,
): ExpandedConstraints {
  return expandBoundList(decl.supertraits ?? null, null, ctx);
}

/** P-33 Q7-B′：计算 `TraitDecl` 内部 `Self` 的规范约束集合（本 trait + 全部传递闭合的标记超 trait） */
export function expandTraitSelfBounds(
  traitKey: string,
  decl: TraitDecl,
  ctx: BoundAliasContext,
): Set<string> {
  const out = new Set<string>([traitKey]);
  const exp = expandTraitSupertraits(decl, ctx);
  for (const k of exp.traitKeys) out.add(k);
  for (const m of exp.markerNames) out.add(m);
  return out;
}

/** 检查 `TypeAliasDecl` 是否有 `+` 约束项（供 `ctfe` / `blueprint_signature` 使用，免除直接访问 `boundTargets`） */
export function aliasBoundTargetsOf(d: TypeAliasDecl): readonly TypeName[] {
  return d.boundTargets ?? [];
}

/** 抽象类型（类型形参 / Self / 抽象关联类型投影）的展开约束结果（单一入口，供 predicates / decl_check 共用） */
export interface ResolvedAbstractBounds {
  readonly isProj: boolean;
  readonly resolved: boolean;
  readonly traitKeys: ReadonlySet<string>;
  readonly markerNames: ReadonlySet<string>;
  readonly rawUnionTypes: readonly TypeExpr[] | null;
}

/**
 * 关联类型投影约束解析唯一入口（单级 `T.Item`/`Self.Item` 与多级 `T.It.Item` 同口径）：
 * 逐跳查当前约束集合中的 trait 声明；每跳仅当恰有 1 个 trait 声明该关联类型时展开其 `AssocTypeDecl.bounds`，
 * 0 命中或 >=2 个不同 trait 声明同名关联类型时一律失败关闭（`resolved: false`，返回空集合）。
 */
export function resolveAssocProjBounds(
  rootTraitKeys: ReadonlySet<string>,
  assocSegs: readonly string[],
  traits: ReadonlyMap<string, TraitDecl> | undefined,
  ctx: BoundAliasContext,
  firstTraitKey?: string,
): ResolvedAbstractBounds {
  const empty: ResolvedAbstractBounds = {
    isProj: true,
    resolved: false,
    traitKeys: new Set(),
    markerNames: new Set(),
    rawUnionTypes: null,
  };
  if (assocSegs.length === 0 || assocSegs.length > 8 || traits === undefined) return empty;
  let curTraits: ReadonlySet<string> = rootTraitKeys;
  let lastExp: ExpandedConstraints | null = null;
  for (let i = 0; i < assocSegs.length; i++) {
    const seg = assocSegs[i]!;
    const resolvedFirst =
      i === 0 && firstTraitKey !== undefined
        ? (traits.has(firstTraitKey) ? firstTraitKey : (traits.has(unameOfKey(firstTraitKey)) ? unameOfKey(firstTraitKey) : undefined))
        : undefined;
    const candidates: readonly string[] =
      resolvedFirst !== undefined
        ? [resolvedFirst]
        : [...curTraits];
    const seenTr = new Set<string>();
    const hits: { readonly traitKey: string; readonly decl: Extract<TraitDecl["members"][number], { kind: "AssocTypeDecl" }> }[] = [];
    for (const tk of candidates) {
      if (seenTr.has(tk)) continue;
      seenTr.add(tk);
      const td = traits.get(tk);
      if (td === undefined) continue;
      for (const mem of td.members) {
        if (mem.kind === "AssocTypeDecl" && mem.name === seg) {
          hits.push({ traitKey: tk, decl: mem });
          break;
        }
      }
    }
    if (hits.length !== 1) return empty;
    lastExp = expandAssocTypeBounds(hits[0]!.decl, ctx);
    const nextTraits = new Set<string>(lastExp.traitKeys);
    for (const m of lastExp.markerNames) nextTraits.add(m);
    curTraits = nextTraits;
  }
  if (lastExp === null) return empty;
  return {
    isProj: true,
    resolved: true,
    traitKeys: lastExp.traitKeys,
    markerNames: lastExp.markerNames,
    rawUnionTypes: lastExp.rawUnionTypes,
  };
}

/** 抽象类型（裸形参 / Self / 抽象关联类型投影）统一约束展开入口 */
export function resolveAbstractTypeBounds(
  t: TypeName,
  tpTraitKeys: ReadonlyMap<string, ReadonlySet<string>>,
  traits: ReadonlyMap<string, TraitDecl> | undefined,
  ctx: BoundAliasContext,
): ResolvedAbstractBounds | null {
  if (t.declKey !== undefined) return null;
  if (t.path.length === 1) {
    const lastArgs = (t.segArgs[0] ?? []).filter((a) => a.kind !== "TypeConstArg");
    if (lastArgs.length > 0) return null;
    const bs = tpTraitKeys.get(t.path[0]!);
    if (bs === undefined) return null;
    const markerNames = new Set<string>();
    for (const k of bs) if (AUTO_MARKER_TRAITS.has(k)) markerNames.add(k);
    return { isProj: false, resolved: true, traitKeys: bs, markerNames, rawUnionTypes: null };
  }
  if (t.path.length >= 2) {
    const rootBs = tpTraitKeys.get(t.path[0]!);
    if (rootBs === undefined) return null;
    return resolveAssocProjBounds(rootBs, t.path.slice(1), traits, ctx, t.projTrait);
  }
  return null;
}

const FALLBACK_IMPL_BOUNDS_CTX: BoundAliasContext = {
  typeSets: DEFAULT_BUILTIN_TYPE_SETS,
  boundAliases: new Map(),
  valueAliases: new Map(),
  isTraitKey: (k) => BUILTIN_TRAITS.has(k) || AUTO_MARKER_TRAITS.has(k),
};

function serImplBoundErrorSpec(
  err: import("../core/ast.ts").ErrorSpec | null,
  posMap: ReadonlyMap<string, string>,
  ctx: BoundAliasContext,
  extraAliases: ReadonlyMap<string, TypeAliasDecl> | undefined,
  seen: ReadonlySet<string>,
): string {
  if (err === null) return "";
  if (err.kind === "ErrorAny") return "!AnyError";
  const one = (tn: TypeName): string => {
    const s = serImplBoundType(tn, posMap, ctx, extraAliases, seen);
    return s === "AnyError" ? "AnyError" : s;
  };
  if (err.kind === "ErrorSingle") {
    return `!${one(err.target)}`;
  }
  const uniq = [...new Set(err.targets.map(one))].sort();
  return uniq.length === 1 ? `!${uniq[0]!}` : `!(${uniq.join("|")})`;
}

/** 展开普通值类型别名（含无参与带参泛型别名，按声明身份 declKey 比较，与 E0114 tpKey 完全同口径） */
function serImplBoundType(
  t: TypeExpr,
  posMap: ReadonlyMap<string, string>,
  ctx: BoundAliasContext,
  extraAliases?: ReadonlyMap<string, TypeAliasDecl>,
  seen: ReadonlySet<string> = new Set(),
): string {
  const keyOfTN = ctx.keyOfTypeName ?? nomName;
  switch (t.kind) {
    case "TypeName": {
      const firstArgs = t.segArgs[0] ?? [];
      if (t.declKey === undefined && t.path.length === 1 && firstArgs.length === 0) {
        const hit = posMap.get(t.path[0]!);
        if (hit !== undefined) return hit;
      }
      const args = t.segArgs[t.path.length - 1] ?? [];
      const dk = t.declKey;
      const alias =
        (dk !== undefined ? (extraAliases?.get(dk) ?? ctx.valueAliasesByDeclKey?.get(dk) ?? ctx.valueAliases.get(dk)) : undefined) ??
        ctx.valueAliases.get(keyOfTN(t)) ??
        (dk === undefined && t.path.length === 1 ? (extraAliases?.get(t.path[0]!) ?? ctx.valueAliases.get(t.path[0]!)) : undefined);
      const seenKey = dk ?? (t.path.length === 1 ? t.path[0]! : t.path.join("."));
      if (alias !== undefined && !seen.has(seenKey) && alias.targets.length === 1 && alias.typeParams.length === args.length) {
        const nextSeen = new Set([...seen, seenKey]);
        if (alias.typeParams.length === 0) {
          return serImplBoundType(alias.targets[0]!, new Map(), ctx, extraAliases, nextSeen);
        }
        const subMap = new Map<string, string>();
        for (let i = 0; i < alias.typeParams.length; i += 1) {
          subMap.set(alias.typeParams[i]!.name, serImplBoundType(args[i]!, posMap, ctx, extraAliases, seen));
        }
        return serImplBoundType(alias.targets[0]!, subMap, ctx, extraAliases, nextSeen);
      }
      const head = dk !== undefined ? `@${dk}` : t.path.join(".");
      return args.length === 0 ? head : `${head}<${args.map((a) => serImplBoundType(a, posMap, ctx, extraAliases, seen)).join(",")}>`;
    }
    case "TypeNullable":
      return `?(${serImplBoundType(t.inner, posMap, ctx, extraAliases, seen)})`;
    case "TypeRef":
      return `${t.ctor}${t.params.length > 0 ? `(${t.params.join(",")})` : ""} ${serImplBoundType(t.inner, posMap, ctx, extraAliases, seen)}`;
    case "TypeArray":
      return `[${t.len}]${serImplBoundType(t.elem, posMap, ctx, extraAliases, seen)}`;
    case "TypeSlice":
      return `${t.mutable ? "mut " : ""}[]${serImplBoundType(t.elem, posMap, ctx, extraAliases, seen)}`;
    case "TypeTuple":
      return `(${t.items.map((x) => serImplBoundType(x, posMap, ctx, extraAliases, seen)).join(",")})`;
    case "TypeDyn":
      return `${t.mode !== null ? "mut " : ""}dyn ${serImplBoundType(t.target, posMap, ctx, extraAliases, seen)}`;
    case "TypeFn": {
      const ps = t.params.map((p, i) => `${t.paramModes[i] ? `${t.paramModes[i]}:` : ""}${serImplBoundType(p, posMap, ctx, extraAliases, seen)}`).join(",");
      const retStr = t.ret.type.kind === "TypeFn"
        ? `(${serImplBoundType(t.ret.type, posMap, ctx, extraAliases, seen)})`
        : serImplBoundType(t.ret.type, posMap, ctx, extraAliases, seen);
      return `fn(${ps})->${retStr}${serImplBoundErrorSpec(t.ret.error, posMap, ctx, extraAliases, seen)}`;
    }
    case "TypeResult":
      return `${serImplBoundType(t.ok, posMap, ctx, extraAliases, seen)}${serImplBoundErrorSpec(t.error, posMap, ctx, extraAliases, seen)}`;
    case "TypeConstArg":
      return `#${printType(t)}`;
  }
}

/**
 * 固有 impl 泛型形参约束规范化签名（台账 D340 #1，设计卡 FC-3 唯一真值源）：
 * 按形参位置 0..n-1 归一、经 `expandTypeParamConstraints` 展开约束别名与内建/用户超 trait 闭包，
 * 并展开约束实参中的普通类型别名、按声明身份 `declKey` 比较后去重排序（与 E0114 `tpKey` 完全同口径）。
 * 供 `canonical_merge.ts` / `global_decl_table.ts` / `decl_index.ts` / `type_subst.ts` / `backend/js/gen.ts` 统一复用。
 */
export function canonImplBoundsKey(
  typeParams: readonly TypeParam[],
  boundCtx?: BoundAliasContext,
  extraAliases?: ReadonlyMap<string, TypeAliasDecl>,
): string {
  if (typeParams.length === 0) return "";
  const ctx = boundCtx ?? FALLBACK_IMPL_BOUNDS_CTX;
  const posMap = new Map<string, string>(typeParams.map((tp, i) => [tp.name, `?${i}`] as const));
  const parts: string[] = [];
  for (let i = 0; i < typeParams.length; i++) {
    const tp = typeParams[i]!;
    if (tp.isPack === true) {
      parts.push(`${i}:...`);
      continue;
    }
    if (tp.isConst === true) {
      parts.push(`${i}:const:${tp.constType ? serImplBoundType(tp.constType, posMap, ctx, extraAliases) : ""}`);
      continue;
    }
    const exp = expandTypeParamConstraints(tp, ctx);
    const traitSet = new Set<string>();
    for (const tr of exp.traits) {
      const trHead = tr.node.declKey !== undefined ? `@${tr.node.declKey}` : tr.key;
      const args = tr.node.segArgs[tr.node.path.length - 1] ?? [];
      traitSet.add(args.length === 0 ? trHead : `${trHead}<${args.map((a) => serImplBoundType(a, posMap, ctx, extraAliases)).join(",")}>`);
    }
    const traits = [...traitSet].sort().join("+");
    const unionSet = new Set<string>();
    for (const u of exp.rawUnionTypes ?? []) {
      unionSet.add(serImplBoundType(u, posMap, ctx, extraAliases));
    }
    const unions = [...unionSet].sort().join("|");
    if (traits !== "" || unions !== "") {
      parts.push(`${i}:${traits}${unions !== "" ? `=${unions}` : ""}`);
    }
  }
  return parts.join(";");
}

/**
 * impl 实体的规范化约束后缀（台账 D340 #1，设计卡 FC-3）：
 * - Trait impl（`forType !== null`）返回 `""`（P-24 IT-4 禁止同目标重复 trait impl，保留 E0317 与 ownership_checker trait 前缀口径）；
 * - 固有 impl（`forType === null`）无约束返回 `""`，有约束返回 `|<canonImplBoundsKey>`。
 */
export function canonImplBoundsSuffix(
  decl: Pick<ImplDecl, "forType" | "typeParams">,
  boundCtx?: BoundAliasContext,
  extraAliases?: ReadonlyMap<string, TypeAliasDecl>,
): string {
  if (decl.forType !== null) return "";
  const k = canonImplBoundsKey(decl.typeParams, boundCtx, extraAliases);
  return k === "" ? "" : `|${k}`;
}
