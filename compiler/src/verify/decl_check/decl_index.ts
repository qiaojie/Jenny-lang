// decl_check/decl_index.ts —— 自 verify/decl_check.ts 搬出（T-20261119-decl-check-split-impl 第 1 段；设计卡 docs/plan/decl_check_split_design.md §3.2）。
import {
  type ConstDecl,
  type EnumDecl,
  type ErrorDecl,
  type FnDecl,
  type ImplDecl,
  type ModuleFile,
  type StaticDecl,
  type StructDecl,
  type TraitDecl,
  type TypeAliasDecl,
  type TypeExpr,
  type TypeName,
  type TypeParam,
  type VariantDecl,
} from "../../core/ast.ts";
import { type TypeQueryContext } from "../../sema/type_id.ts";
import { moduleKeyOf } from "../../core/ast.ts";
import { declKeyOfDecl, installNameTable, modKeyIn, nomName, unameOfKey } from "../type_names.ts";
import { BUILTIN_ERRORS_ACTIVE, BUILTIN_TYPE_SET_ALIASES, FAULT_CODE_VARIANTS, PRELUDE_BUILTIN_NAMES } from "../../sema/builtins.ts";
import { hostOfImpl, isDropHook } from "../../core/drop_hook.ts";
import { operatorOf, traitMemberOf } from "../../core/operator_attr.ts";
import { type SourceSpan } from "../../frontend/span.ts";
import { type ImplEntity, type ImplProvider, patOfType, type ImplPat, patBucket, matchPat, type ProvKey, recvBucketOf } from "./impl_pat.ts";
import { OPAQUE_SPAN, expandAliasWithMap, ISIZE, keyOf, SCALARS } from "./type_utils.ts";

// ---------------- 声明索引 ----------------

export interface VariantInfo {
  readonly owner: EnumDecl | ErrorDecl;
  /** 属主类型的唯一名（`owner.name` 是声明名；同名异源的属主靠它区分，合成属主类型名节点时用它） */
  readonly ownerName: string;
  readonly variant: VariantDecl;
}

export interface DeclIndex {
  readonly structs: Map<string, StructDecl>;
  readonly enums: Map<string, EnumDecl | ErrorDecl>;
  readonly onlyEnums: Map<string, EnumDecl>;
  readonly errors: Map<string, ErrorDecl>;
  readonly traits: Map<string, TraitDecl>;
  readonly variants: Map<string, VariantInfo>; // "Owner.V" 与裸 "V"
  readonly fns: Map<string, FnDecl>;
  readonly methods: Map<string, FnDecl>; // "Type.name"；impl Trait for Type 的方法登记在具体类型名下
  readonly methodImpls: Map<string, ImplDecl>; // "Type.name" → 贡献该方法的 impl 块（impl 层形参/约束的来源，R5-B11）
  readonly impls: Map<string, Set<string>>; // trait 名 → 已 impl 的具体类型名集（E0512 擦除关系）
  readonly customDrops: Set<string>;
  // ---- P-24/R8：impl 实体层（完整目标模式为一等键；上方 head 键仅作遗留兜底）----
  readonly implEntities: ImplEntity[];
  readonly memberCands: Map<string, ImplProvider[]>; // "${bucket}.${member}" → 提供者
  readonly memberAll: Map<string, ImplProvider[]>; // member → 全部提供者（重叠判定用）
  readonly opCands: Map<string, ImplProvider[]>; // "${bucket}.${op}.${arity}"
  readonly implConsts: Map<string, { entity: ImplEntity; decl: ConstDecl }[]>; // member → impl 常量提供者（P-24 §7 宿主实参路径）
  readonly explicitEq: Set<string>;
  readonly rawTypeAliases: Map<string, TypeAliasDecl>;
  readonly typeAliases: Map<string, TypeAliasDecl>; // ValueTypeAlias
  readonly typeSets: Map<string, readonly TypeExpr[]>; // TypeSetAlias（含内建 Int/UInt/Float/Numeric）：成员存完整类型（台账 D189，`W<i64> | i64` 的实例成员不丢实参）
  readonly constDecls: Map<string, ConstDecl>; // "NAME" 或 "Owner.NAME"
  readonly statics: Map<string, StaticDecl>; // 顶层 static（值位可解析，类型取其声明类型）
  /** 被检文件本模块声明的类型的唯一名：依赖图无环，蓝图不可用的外部模块不可能导出本模块的声明（设计 §10 裁定 3） */
  readonly localTypes: Set<string>;
  readonly typeQueryContext: TypeQueryContext;
}

export function mkBuiltinTrait(name: string, fnName: string, hasSelf: boolean, otherSelf: boolean, retName: string): TraitDecl {
  const params: FnDecl["params"][number][] = [];
  if (hasSelf) {
    params.push({ kind: "Param", isSelf: true, mode: null, name: "self", type: null, default: null, span: OPAQUE_SPAN });
  }
  if (otherSelf) {
    params.push({
      kind: "Param",
      isSelf: false,
      mode: null,
      name: "other",
      type: { kind: "TypeName", path: ["Self"], segArgs: [[]], span: OPAQUE_SPAN },
      default: null,
      span: OPAQUE_SPAN,
    });
  }
  const fn: FnDecl = {
    kind: "FnDecl",
    attrs: [],
    vis: "pub",
    isIter: false,
    isAsync: false,
    name: fnName,
    typeParams: [],
    params,
    variadic: null,
    ret: {
      kind: "ReturnSpec",
      type: { kind: "TypeName", path: [retName], segArgs: [[]], span: OPAQUE_SPAN },
      error: null,
      span: OPAQUE_SPAN,
    },
    mask: null,
    contracts: [],
    body: null,
    span: OPAQUE_SPAN,
  };
  return {
    kind: "TraitDecl",
    vis: "pub",
    name,
    typeParams: [],
    members: [fn],
    span: OPAQUE_SPAN,
  };
}

export function mkRangeStruct(name: string): StructDecl {
  const tType: TypeName = { kind: "TypeName", path: ["T"], segArgs: [[]], span: OPAQUE_SPAN };
  return {
    kind: "StructDecl",
    attrs: [],
    vis: "pub",
    name,
    typeParams: [{ kind: "TypeParam", name: "T", bounds: [{ kind: "TypeName", path: ["Ord"], segArgs: [[]], span: OPAQUE_SPAN }], span: OPAQUE_SPAN }],
    members: [
      { kind: "FieldDecl", vis: "pub", name: "start", type: tType, default: null, span: OPAQUE_SPAN },
      { kind: "FieldDecl", vis: "pub", name: "end", type: tType, default: null, span: OPAQUE_SPAN },
    ],
    span: OPAQUE_SPAN,
  };
}

export function buildIndex(files: readonly ModuleFile[], pkgLabels?: ReadonlyMap<string, string>): DeclIndex {
  // 键 → 唯一名表（见 type_names.ts）。无 `module` 头的文件（被检文件的配对蓝图）与第一个文件同模块
  const headKey = files[0] !== undefined ? moduleKeyOf(files[0]) : moduleKeyOf({ module: null });
  const modKeyOf = (f: ModuleFile): string => modKeyIn(f, headKey);
  installNameTable(files, [], pkgLabels);
  /** 声明的唯一名：此后全部索引表（structs、enums、fns、`${宿主}.${成员}`……）都按它登记 */
  const U = (f: ModuleFile, name: string): string => unameOfKey(declKeyOfDecl(modKeyOf(f), name));
  const structs = new Map<string, StructDecl>();
  const enums = new Map<string, EnumDecl | ErrorDecl>();
  const onlyEnums = new Map<string, EnumDecl>();
  const errors = new Map<string, ErrorDecl>();
  const traits = new Map<string, TraitDecl>();
  const variants = new Map<string, VariantInfo>();
  const fns = new Map<string, FnDecl>();
  const methods = new Map<string, FnDecl>();
  const methodImpls = new Map<string, ImplDecl>();
  const impls = new Map<string, Set<string>>();
  const customDrops = new Set<string>();
  const explicitEq = new Set<string>();
  const rawTypeAliases = new Map<string, TypeAliasDecl>();
  const typeAliases = new Map<string, TypeAliasDecl>();
  const typeSets = new Map<string, readonly TypeExpr[]>(
    Object.entries(BUILTIN_TYPE_SET_ALIASES).map(([k, v]) => [k, v.map((n) => ({ kind: "TypeName", path: [n], segArgs: [[]], span: OPAQUE_SPAN } as TypeExpr))]),
  );
  const constDecls = new Map<string, ConstDecl>();
  const statics = new Map<string, StaticDecl>();
  const localTypes = new Set<string>();
  const pkgModPrefix = files[0]?.module !== null && files[0]?.module !== undefined
    ? `<main>::${files[0].module.path.join(".")}`
    : "<main>";
  const typeQueryContext: TypeQueryContext = {
    pkgModPrefix,
    pkgRootId: files[0]?.pkgId,
    structs,
    enums: onlyEnums,
    errors,
    resolveType: (t) => expandAliasWithMap(t, typeAliases),
  };
  const idx: DeclIndex = {
    structs,
    enums,
    onlyEnums,
    errors,
    traits,
    variants,
    fns,
    methods,
    methodImpls,
    impls,
    customDrops,
    implEntities: [],
    memberCands: new Map(),
    memberAll: new Map(),
    opCands: new Map(),
    implConsts: new Map(),
    explicitEq,
    rawTypeAliases,
    typeAliases,
    typeSets,
    constDecls,
    statics,
    localTypes,
    typeQueryContext,
  };
  idx.structs.set("Range", mkRangeStruct("Range"));
  idx.structs.set("RangeInclusive", mkRangeStruct("RangeInclusive"));
  idx.traits.set("Eq", mkBuiltinTrait("Eq", "eq", true, true, "bool"));
  idx.traits.set("Ord", mkBuiltinTrait("Ord", "cmp", true, true, "Ordering"));
  idx.traits.set("Hash", mkBuiltinTrait("Hash", "hash", true, false, "u64"));
  idx.traits.set("Default", mkBuiltinTrait("Default", "default", false, false, "Self"));
  idx.traits.set("Clone", mkBuiltinTrait("Clone", "clone", true, false, "Self"));
  const ordDecl: EnumDecl = {
    kind: "EnumDecl",
    vis: "pub",
    name: "Ordering",
    typeParams: [],
    variants: ["Less", "Equal", "Greater"].map((vn) => ({
      kind: "VariantDecl",
      name: vn,
      tuplePayload: null,
      recordPayload: null,
      message: null,
      span: OPAQUE_SPAN,
    })),
    span: OPAQUE_SPAN,
  };
  idx.enums.set("Ordering", ordDecl);
  idx.onlyEnums.set("Ordering", ordDecl);
  for (const v of ordDecl.variants) idx.variants.set(`Ordering.${v.name}`, { owner: ordDecl, ownerName: "Ordering", variant: v });
  const faultCodeDecl: EnumDecl = {
    kind: "EnumDecl",
    vis: "pub",
    name: "FaultCode",
    typeParams: [],
    variants: FAULT_CODE_VARIANTS.map((vn) => ({
      kind: "VariantDecl",
      name: vn,
      tuplePayload: null,
      recordPayload: null,
      message: null,
      span: OPAQUE_SPAN,
    })),
    span: OPAQUE_SPAN,
  };
  idx.enums.set("FaultCode", faultCodeDecl);
  idx.onlyEnums.set("FaultCode", faultCodeDecl);
  for (const v of faultCodeDecl.variants) idx.variants.set(`FaultCode.${v.name}`, { owner: faultCodeDecl, ownerName: "FaultCode", variant: v });
  const slotPutDecl: EnumDecl = {
    kind: "EnumDecl",
    vis: "pub",
    name: "SlotPut",
    typeParams: [{ kind: "TypeParam", name: "T", bounds: [], span: OPAQUE_SPAN }],
    variants: [
      {
        kind: "VariantDecl",
        name: "Placed",
        tuplePayload: [ISIZE],
        recordPayload: null,
        message: null,
        span: OPAQUE_SPAN,
      },
      {
        kind: "VariantDecl",
        name: "Full",
        tuplePayload: [{ kind: "TypeName", path: ["T"], segArgs: [[]], span: OPAQUE_SPAN }],
        recordPayload: null,
        message: null,
        span: OPAQUE_SPAN,
      },
    ],
    span: OPAQUE_SPAN,
  };
  idx.enums.set("SlotPut", slotPutDecl);
  idx.onlyEnums.set("SlotPut", slotPutDecl);
  for (const v of slotPutDecl.variants) idx.variants.set(`SlotPut.${v.name}`, { owner: slotPutDecl, ownerName: "SlotPut", variant: v });
  for (const err of BUILTIN_ERRORS_ACTIVE) {
    const ed: ErrorDecl = {
      kind: "ErrorDecl",
      vis: "pub",
      name: err.name,
      variants: err.variants.map((vn) => ({
        kind: "VariantDecl",
        name: vn,
        tuplePayload: null,
        recordPayload: null,
        message: null,
        span: OPAQUE_SPAN,
      })),
      span: OPAQUE_SPAN,
    };
    idx.enums.set(err.name, ed);
    idx.errors.set(err.name, ed);
    for (const v of ed.variants) idx.variants.set(`${err.name}.${v.name}`, { owner: ed, ownerName: err.name, variant: v });
  }
  for (const f of files) {
    const isLocalFile = modKeyOf(f) === headKey;
    for (const d of f.items) {
      if (isLocalFile && (d.kind === "StructDecl" || d.kind === "EnumDecl" || d.kind === "ErrorDecl" || d.kind === "TraitDecl") && !PRELUDE_BUILTIN_NAMES.has(d.name)) {
        idx.localTypes.add(U(f, d.name));
      }
      if (d.kind === "StructDecl") {
        idx.structs.set(U(f, d.name), d);
        for (const m of d.members) {
          if (m.kind === "ConstDecl") idx.constDecls.set(`${U(f, d.name)}.${m.name}`, m);
        }
      } else if (d.kind === "EnumDecl" || d.kind === "ErrorDecl") {
        const un = U(f, d.name);
        idx.enums.set(un, d);
        if (d.kind === "EnumDecl") idx.onlyEnums.set(un, d);
        else idx.errors.set(un, d);
        for (const v of d.variants) {
          idx.variants.set(`${un}.${v.name}`, { owner: d, ownerName: un, variant: v });
          if (!idx.variants.has(v.name)) idx.variants.set(v.name, { owner: d, ownerName: un, variant: v });
        }
      } else if (d.kind === "TraitDecl") {
        idx.traits.set(U(f, d.name), d);
      } else if (d.kind === "FnDecl") {
        idx.fns.set(U(f, d.name), d);
      } else if (d.kind === "TypeAliasDecl") {
        idx.rawTypeAliases.set(U(f, d.name), d);
      } else if (d.kind === "ConstDecl") {
        idx.constDecls.set(U(f, d.name), d);
      } else if (d.kind === "StaticDecl") {
        idx.statics.set(U(f, d.name), d);
      } else if (d.kind === "ImplDecl") {
        // S1.3：impl Trait for Type 的方法归在具体类型名下（与 desugar implOwner 同口径）；目标节点上的身份键随合成节点带过去
        const ownerT = d.forType ?? ({ kind: "TypeName", path: d.target.path, segArgs: d.target.segArgs, declKey: d.target.declKey, declSegs: d.target.declSegs } as TypeExpr);
        const owner = ownerT.kind === "TypeName" ? nomName(ownerT) : nomName(d.target);
        for (const m of d.members) {
          if (m.kind === "ConstDecl") {
            idx.constDecls.set(`${owner}.${m.name}`, m);
          } else if (m.kind === "FnDecl") {
            idx.methods.set(`${owner}.${m.name}`, m);
            idx.methodImpls.set(`${owner}.${m.name}`, d);
            if (isDropHook(m, hostOfImpl(d))) idx.customDrops.add(owner);
          }
        }
        // E0512：impl 关系登记（仅 `impl Trait for Type`；裸 `impl Type` 不是 trait 实现）
        if (d.forType !== null) {
          const key = nomName(d.target);
          if (!idx.impls.has(key)) idx.impls.set(key, new Set());
          idx.impls.get(key)!.add(owner);
          if (key === "Eq") idx.explicitEq.add(owner);
        }
      }
    }
  }
  // 分类 TypeAliasDecl：ValueTypeAlias vs TypeSetAlias（P-17 §2.2）
  const resolveTypeSet = (name: string, visiting: Set<string>): readonly TypeExpr[] | null => {
    if (idx.typeSets.has(name)) return idx.typeSets.get(name)!;
    if (visiting.has(name)) return null;
    const decl = idx.rawTypeAliases.get(name);
    if (decl === undefined) return null;
    visiting.add(name);
    if (decl.targets.length > 1) {
      // 成员按完整类型存（台账 D189）：`type S = W<i64> | i64` 的实例成员 `W<i64>` 不再被丢掉（原来只收无实参的裸名）
      const members = new Map<string, TypeExpr>();
      const nameTe = (n: string): TypeExpr => ({ kind: "TypeName", path: [n], segArgs: [[]], span: OPAQUE_SPAN }) as TypeExpr;
      for (const ut of decl.targets) {
        if (ut.kind === "TypeName" && ut.path.length === 1 && (ut.segArgs[0]?.length ?? 0) === 0) {
          const bName = nomName(ut);
          const sub = resolveTypeSet(bName, visiting);
          if (sub !== null) {
            for (const s of sub) members.set(keyOf(s), s);
          } else {
            const valAlias = idx.rawTypeAliases.get(bName);
            const m = valAlias && valAlias.targets.length === 1 && valAlias.targets[0]!.kind === "TypeName" ? nameTe(nomName(valAlias.targets[0]!)) : nameTe(bName);
            members.set(keyOf(m), m);
          }
        } else {
          members.set(keyOf(ut), ut);
        }
      }
      const list = [...members.values()];
      idx.typeSets.set(name, list);
      return list;
    }
    const singleTarget = decl.targets[0];
    if (singleTarget !== undefined && singleTarget.kind === "TypeName" && singleTarget.path.length === 1 && (singleTarget.segArgs[0]?.length ?? 0) === 0) {
      const sub = resolveTypeSet(nomName(singleTarget), visiting);
      if (sub !== null) {
        idx.typeSets.set(name, sub);
        return sub;
      }
    }
    return null;
  };
  for (const name of idx.rawTypeAliases.keys()) {
    const asSet = resolveTypeSet(name, new Set());
    if (asSet === null) {
      idx.typeAliases.set(name, idx.rawTypeAliases.get(name)!);
    }
  }
  // P-24/R8：impl 实体表——每个 impl 解析为完整目标模式；提供者含 trait 默认织入，
  // 织入时固有 impl 覆盖即不登记（P-24 §10.8 固有方法优先于 trait 默认）。
  {
    for (const f of files) {
      for (const d of f.items) {
        if (d.kind !== "ImplDecl") continue;
        const ownerT = d.forType ?? ({ kind: "TypeName", path: d.target.path, segArgs: d.target.segArgs, declKey: d.target.declKey, declSegs: d.target.declSegs } as TypeExpr);
        const tpSet = new Set(d.typeParams.map((tp) => tp.name));
        const knownHead = (n: string): boolean =>
          SCALARS.has(n) || n === "str" || n === "String" || n === "bool" || n === "literal" || n === "void" || n === "never" ||
          idx.structs.has(n) || idx.onlyEnums.has(n) || idx.errors.has(n) || idx.typeAliases.has(n) || idx.constDecls.has(n);
        const implicit = new Set<string>();
        const target = patOfType(ownerT, tpSet, idx.typeAliases, knownHead, implicit);
        // P-24 IT-1(b)/IT-3：目标里的名字必须是已声明的 impl 形参或可见类型——
        // 撤销隐式绑定（`impl Gb<T>` 未声明 T 不再是 `impl<T> Gb<T>` 简写，报 E0516）；
        // impl<…> 声明了未在目标出现的形参，或目标含关联类型投影 → malformed
        let malformed: string | null = implicit.size > 0
          ? `目标含未声明的形参名 \`${[...implicit].join("、")}\`（须写在 impl<…> 中，P-24 IT-1(b)）`
          : null;
        {
          const used = new Set<string>();
          const walkP = (p: ImplPat): void => {
            if (p.k === "p") used.add(p.name);
            for (const key of ["args", "items", "params"] as const) {
              const sub = (p as unknown as Record<string, unknown>)[key];
              if (Array.isArray(sub)) for (const s of sub) {
                if (s !== null && typeof s === "object" && "k" in s) {
                  if ((s as { k: string }).k === "c") {
                    const c = s as { s: string; bind: boolean };
                    if (c.bind) used.add(c.s);
                  } else walkP(s as ImplPat);
                }
              }
            }
            for (const key of ["elem", "inner", "ret"] as const) {
              const sub = (p as unknown as Record<string, unknown>)[key];
              if (sub !== null && typeof sub === "object" && "k" in (sub as object)) walkP(sub as ImplPat);
            }
          };
          walkP(target);
          if (target.k === "arr" && target.bindLen) used.add(target.len);
          const unused = [...tpSet].filter((n) => !used.has(n));
          if (malformed === null && unused.length > 0) malformed = `impl 形参 \`${unused.join("、")}\` 未出现在目标中`;
          if (malformed === null) {
            const hasProj = (t: TypeExpr): boolean => {
              if (t.kind === "TypeName" && t.path.length > 1 && (tpSet.has(t.path[0]!) || !knownHead(nomName(t)))) return true;
              const sa = (t as unknown as { segArgs?: readonly (readonly TypeExpr[])[] }).segArgs ?? [];
              for (const s of sa) for (const a of s) if (hasProj(a)) return true;
              const rec = t as unknown as Record<string, unknown>;
              for (const k of ["inner", "elem", "ok", "error"] as const) {
                const sub = rec[k];
                if (sub !== null && typeof sub === "object" && "kind" in (sub as object) && hasProj(sub as TypeExpr)) return true;
              }
              for (const k of ["items", "params", "targets"] as const) {
                const sub = rec[k];
                if (Array.isArray(sub)) for (const a of sub) {
                  if (a !== null && typeof a === "object" && "kind" in (a as object) && hasProj(a as TypeExpr)) return true;
                }
              }
              return false;
            };
            if (hasProj(ownerT)) malformed = "目标含关联类型投影";
          }
        }
        idx.implEntities.push({
          id: idx.implEntities.length,
          decl: d,
          target,
          head: patBucket(target),
          tps: [...d.typeParams.map((tp) => tp.name), ...implicit],
          malformed,
          trait: d.forType !== null ? nomName(d.target) : null,
          forType: ownerT,
        });
      }
    }
    const pushP = (m: Map<string, ImplProvider[]>, k: string, p: ImplProvider): void => {
      let l = m.get(k);
      if (l === undefined) { l = []; m.set(k, l); }
      l.push(p);
    };
    const inherentCover = (e: ImplEntity, mem: string): FnDecl | null => {
      for (const h of idx.implEntities) {
        if (h.trait !== null || h.id === e.id) continue;
        const hm = h.decl.members.find((m): m is FnDecl => m.kind === "FnDecl" && m.name === mem);
        if (hm === undefined) continue;
        if (matchPat(h.target, e.forType, new Map(), new Set(h.tps), idx.typeAliases)) return hm;
      }
      return null;
    };
    /** 提供者的算符串：读法只有 `core/operator_attr.ts` 一处（台账 D192：impl 方法的算符属性随它实现的 trait 成员；织入的默认体就是 trait 成员自己） */
    const opOfProv = (p: ImplProvider): string | null =>
      operatorOf(p.fn, p.viaDefault || p.entity.trait === null ? null : traitMemberOf(idx.traits.get(p.entity.trait), p.fn));
    // 用户算符调用统一判定设计卡 §3.1：提供者统一登记——每个 impl 实体先求提供者列表（① impl 写出的成员；③ trait 默认体，
    // 被固有方法覆盖的除外，next/01 §1.5 IT-4 提供者次序），再由同一段写成员表与算符表；默认体的 `@operator` 同样是算符提供者（用户裁定 R6）
    for (const e of idx.implEntities) {
      const owner = e.forType.kind === "TypeName" ? nomName(e.forType) : nomName(e.decl.target);
      const provs: ImplProvider[] = [];
      const ownFns = new Set<string>();
      for (const m of e.decl.members) {
        if (m.kind !== "FnDecl") continue;
        ownFns.add(m.name);
        provs.push({ entity: e, fn: m, viaDefault: false });
      }
      if (e.malformed === null && e.trait !== null) {
        const tr = idx.traits.get(e.trait);
        if (tr !== undefined) {
          for (const tm of tr.members) {
            if (tm.kind !== "FnDecl" || tm.body === null || ownFns.has(tm.name)) continue;
            if (inherentCover(e, tm.name) !== null) continue;
            provs.push({ entity: e, fn: tm, viaDefault: true });
          }
        }
      }
      // IT-8：类型头上任一实例显式提供 `==`（含织入的默认体），全族不再自动合成 Eq / Hash（next/01 §1.2 规则 1）
      for (const p of provs) if (opOfProv(p) === "==" && p.fn.params.length === 2) idx.explicitEq.add(owner);
      if (e.malformed !== null) continue; // P-24：非法目标 impl 不注册提供者（声明处 E0516 收口）
      for (const m of e.decl.members) {
        if (m.kind !== "ConstDecl") continue;
        const l = idx.implConsts.get(m.name) ?? [];
        l.push({ entity: e, decl: m });
        idx.implConsts.set(m.name, l);
      }
      for (const p of provs) {
        pushP(idx.memberCands, `${e.head}.${p.fn.name}`, p);
        pushP(idx.memberAll, p.fn.name, p);
        const op = opOfProv(p);
        if (op !== null) pushP(idx.opCands, `${e.head}.${op}.${p.fn.params.length}`, p);
      }
    }
  }
  return idx;
}

/**
 * impl 提供者选择的唯一入口（设计卡 §3.2）：分桶粗筛（接收者桶与 `*` 桶）+ 完整目标模式匹配；非默认提供者优先（P-24 §10.8，
 * next/01 §1.5 IT-4 提供者次序）。方法调用与用户算符共用，成员表 `memberCands` 与算符表 `opCands` 由同一段登记写入。
 */
export function pickProvider(
  idx: DeclIndex,
  key: ProvKey,
  recvTy: TypeExpr,
): { prov: ImplProvider; theta: ReadonlyMap<string, TypeExpr> } | null {
  const b = recvBucketOf(recvTy, idx.typeAliases);
  const table = key.kind === "member" ? idx.memberCands : idx.opCands;
  const suffix = key.kind === "member" ? key.name : `${key.op}.${key.arity}`;
  const cands = [
    ...(b !== null ? (table.get(`${b}.${suffix}`) ?? []) : []),
    ...(table.get(`*.${suffix}`) ?? []),
  ];
  const hits: { prov: ImplProvider; env: Map<string, TypeExpr> }[] = [];
  for (const p of cands) {
    const env = new Map<string, TypeExpr>();
    if (matchPat(p.entity.target, recvTy, env, new Set(p.entity.tps), idx.typeAliases)) hits.push({ prov: p, env });
  }
  if (hits.length === 0) return null;
  const pick = hits.filter((h) => !h.prov.viaDefault)[0] ?? hits[0]!;
  return { prov: pick.prov, theta: pick.env };
}

/**
 * 选中的 impl 提供者按接收者实例得出的类型实参（台账 D176）：impl 形参列表顺序即注解 `implArgs` 序；目标模式没绑定到的形参保留为同名类型形参。
 * 方法调用与用户算符（二元、一元、比较、复合赋值、`[]`、`[]=`）共用这一处，把签名里的 `impl<T>` 形参代入成接收者的实例实参。
 */
export function implInstOf(
  sel: { prov: ImplProvider; theta: ReadonlyMap<string, TypeExpr> },
  span: SourceSpan,
): { implTps: readonly TypeParam[]; implArgs: TypeExpr[] } {
  const impl = sel.prov.entity.decl;
  const implTps: readonly TypeParam[] = sel.prov.entity.tps.map(
    (n) => impl.typeParams.find((tp) => tp.name === n) ?? ({ kind: "TypeParam", name: n, bounds: [], span } as TypeParam));
  const implArgs: TypeExpr[] = implTps.map((tp) =>
    sel.theta.get(tp.name) ?? ({ kind: "TypeName", path: [tp.name], segArgs: [[]], span } as TypeExpr));
  return { implTps, implArgs };
}

/**
 * trait impl 实例匹配：`impl Tr for P` 中 P 覆盖 ty、且 impl 形参约束满足的实体（next/01 §1.5 IT-2 第 5 条）。
 * `boundsOk` 收到目标匹配得出的形参替换表，返回约束是否满足。检查器内一律经 `traitImplFor` 传入约束校验；
 * 只有两处只看目标模式：模块级 `explicitEqFor`（判“类型头已有显式 Eq”，不看约束更保守），
 * 以及擦除点在无匹配时区分 `E0512`（目标不匹配）和 `E0515`（匹配后约束不满足）。
 */
export function traitImplMatch(
  idx: DeclIndex,
  trait: string,
  ty: TypeExpr,
  boundsOk: ((e: ImplEntity, theta: ReadonlyMap<string, TypeExpr>) => boolean) | null,
): ImplEntity | null {
  for (const e of idx.implEntities) {
    if (e.trait !== trait) continue;
    const theta = new Map<string, TypeExpr>();
    if (!matchPat(e.target, ty, theta, new Set(e.tps), idx.typeAliases)) continue;
    if (boundsOk === null || boundsOk(e, theta)) return e;
  }
  return null;
}

/** 固有 impl 提供者：覆盖 forType 的固有 impl 中名为 mem 的方法 */
export function inherentProviderFor(idx: DeclIndex, mem: string, forType: TypeExpr): FnDecl | null {
  for (const h of idx.implEntities) {
    if (h.trait !== null) continue;
    const hm = h.decl.members.find((m): m is FnDecl => m.kind === "FnDecl" && m.name === mem);
    if (hm === undefined) continue;
    if (matchPat(h.target, forType, new Map(), new Set(h.tps), idx.typeAliases)) return hm;
  }
  return null;
}

/** drop 提供者匹配（实例级） */
export function dropProviderFor(idx: DeclIndex, ty: TypeExpr): ImplProvider | null {
  const all = idx.memberAll.get("drop") ?? [];
  for (const p of all) {
    if (p.viaDefault) continue;
    // 钩子认定只此一处（core/drop_hook.ts）：非钩子的同名成员（E0228 另报）不让类型变成“有 drop”
    if (!isDropHook(p.fn, hostOfImpl(p.entity.decl))) continue;
    if (matchPat(p.entity.target, ty, new Map(), new Set(p.entity.tps), idx.typeAliases)) return p;
  }
  return null;
}

/** 显式相等实现（实例级）：`impl Eq for P` 或 `@operator("==")` 提供者覆盖 ty */
export function explicitEqFor(idx: DeclIndex, ty: TypeExpr): boolean {
  return traitImplMatch(idx, "Eq", ty, null) !== null || pickProvider(idx, { kind: "op", op: "==", arity: 2 }, ty) !== null;
}
