// decl_check/decl_index.ts —— 自 verify/decl_check.ts 搬出（T-20261119-decl-check-split-impl 第 1 段；设计卡 docs/plan/archive/decl_check_split_design.md §3.2）。
import {
  type AssocTypeBinding,
  type Attribute,
  type ConstDecl,
  type EnumDecl,
  type ErrorDecl,
  type Expr,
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
import { evalLayout, type TypeQueryContext } from "../../sema/type_id.ts";
import { buildConstIntIndex, makeEvalConstInt } from "../../sema/const_eval.ts";
import { inherentMethodCoversTraitImpl, moduleKeyOf } from "../../core/ast.ts";
import { declKeyOfDecl, installNameTable, modKeyIn, nomName, unameOfKey } from "../../sema/type_names.ts";
import { AUTO_MARKER_TRAITS, BUILTIN_ERRORS_ACTIVE, BUILTIN_TYPE_SET_ALIASES, NOMINAL_BUILTIN_TYPES, PRELUDE_BUILTIN_NAMES } from "../../sema/builtins.ts";
import { BASE_BUILTIN_INDEX } from "../../sema/builtin_index.ts";
import {
  canonImplBoundsSuffix,
  classifyTypeAliases,
  collectUserTraitSupertraits,
  expandTypeParamConstraints,
  type BoundAliasContext,
  type ResolvedBoundAlias,
} from "../../sema/bound_alias.ts";
import type { ImplVisibilityFilter } from "../../module/package.ts";
import {
  buildAssocTypeIndex,
  canonicalErrorSpecKey,
  canonicalImplPairKey,
  computeImplId,
  concreteAssocProjDeclSegs,
  concreteAssocProjHostName,
  expandAliasWithMap,
  formatFnErrorSuffix,
  formatFnParamKey,
  makeProjTraitLookup,
  reduceTypeWithAssoc,
  resolveImplTargetType,
  substTypeParamsStatic,
  type AssocReduceContext,
  type ProjTraitLookup,
} from "../../sema/type_subst.ts";
import { hostOfImpl, isDropHook } from "../../core/drop_hook.ts";
import { operatorOf } from "../../core/operator_attr.ts";
import { collectUserEqHeadsFromProviders, enumerateImplProviders } from "../../sema/user_eq.ts";
import { type SourceSpan } from "../../frontend/span.ts";
import { type ImplEntity, type ImplProvider, implIdOf, normHead, patOfType, patVarsOf, type ImplPat, patBucket, matchPat, unifyPat, type ProvKey, recvBucketOf } from "./impl_pat.ts";
import { BUILTIN_HOSTS, OPAQUE_SPAN, keyOf, SCALARS, substSelf, substTypeParams } from "./type_utils.ts";

// ---------------- 声明索引 ----------------

export interface VariantInfo {
  readonly owner: EnumDecl | ErrorDecl;
  /** 属主类型的唯一名（`owner.name` 是声明名；同名异源的属主靠它区分，合成属主类型名节点时用它） */
  readonly ownerName: string;
  /** 属主类型的声明身份键（用户 enum/error 跨模块合成属主 TypeName 时携带，与结构体构造同口径） */
  readonly ownerDeclKey?: string;
  readonly variant: VariantDecl;
}

/** 从 VariantInfo 合成带声明身份键的属主 TypeName（统一 unit / tuple / record 变体构造定型） */
export function variantOwnerTypeName(
  vi: VariantInfo,
  args: readonly TypeExpr[],
  span: SourceSpan,
): TypeName {
  return {
    kind: "TypeName",
    path: [vi.ownerName],
    segArgs: [[...args]],
    ...(vi.ownerDeclKey !== undefined ? { declKey: vi.ownerDeclKey, declSegs: 1 } : {}),
    span,
  };
}

export interface DeclIndex {
  readonly structs: Map<string, StructDecl>;
  /** 结构体唯一名 → 定义所在模块的包级模块键（P-26 字段可见性判定） */
  readonly structModKeys: Map<string, string>;
  readonly enums: Map<string, EnumDecl | ErrorDecl>;
  readonly onlyEnums: Map<string, EnumDecl>;
  readonly errors: Map<string, ErrorDecl>;
  readonly traits: Map<string, TraitDecl>;
  /** Q3=A（设计卡 FC-R3-4）：trait 唯一名 → 稳定声明键（declKey，内建 trait 为裸名），免疫跨 nameFiles 的 uname 漂移 */
  readonly traitDeclKeys: Map<string, string>;
  readonly variants: Map<string, VariantInfo>; // "Owner.V" 与裸 "V"
  readonly fns: Map<string, FnDecl>;
  readonly methods: Map<string, FnDecl>; // "Type.name"；impl Trait for Type 的方法登记在具体类型名下
  readonly methodImpls: Map<string, ImplDecl>; // "Type.name" → 贡献该方法的 impl 块（impl 层形参/约束的来源，R5-B11）
  readonly impls: Map<string, Set<string>>; // trait 名 → 已 impl 的具体类型名集（E0512 擦除关系）
  readonly customDrops: Set<string>;
  // ---- P-24/R8：impl 实体层（完整目标模式为一等键；上方 head 键仅作遗留兜底）----
  readonly implEntities: ImplEntity[];
  /** Q3=A（设计卡 FC-R3-2）：同包依赖 `.jn` 私有固有 impl 实体（仅供 inherentCover / inherentProviderFor / borrow_cfg 消费，绝不入 memberCands / memberAll / implConsts） */
  readonly samePkgPrivateInherents: ImplEntity[];
  readonly memberCands: Map<string, ImplProvider[]>; // "${bucket}.${member}" → 提供者
  readonly memberAll: Map<string, ImplProvider[]>; // member → 全部提供者（重叠判定用）
  readonly opCands: Map<string, ImplProvider[]>; // "${bucket}.${op}.${arity}"
  readonly implConsts: Map<string, { entity: ImplEntity; decl: ConstDecl }[]>; // member → impl 常量提供者（P-24 §7 宿主实参路径）
  readonly assocCands: Map<string, { entity: ImplEntity; binding: AssocTypeBinding }[]>; // "${bucket}.${assocName}" → impl 关联类型绑定
  readonly explicitEq: Set<string>;
  readonly explicitDebug: Set<string>;
  readonly rawTypeAliases: Map<string, TypeAliasDecl>;
  readonly typeAliases: Map<string, TypeAliasDecl>; // ValueTypeAlias
  readonly typeSets: Map<string, readonly TypeExpr[]>; // TypeSetAlias（含内建 Int/UInt/Float/Numeric）：成员存完整类型（台账 D189，`W<i64> | i64` 的实例成员不丢实参）
  readonly boundAliases: Map<string, ResolvedBoundAlias>; // P-32 BoundAlias -> 规范展开结果
  readonly boundAliasCtx: BoundAliasContext; // 单一展开上下文
  readonly emptyBoundAliases: Set<string>; // 6A 声明处空集记录（使用处不重复级联 E0515）
  readonly constDecls: Map<string, ConstDecl>; // "NAME" 或 "Owner.NAME"
  readonly statics: Map<string, StaticDecl>; // 顶层 static（值位可解析，类型取其声明类型）
  /** 被检文件本模块声明的类型的唯一名：依赖图无环，蓝图不可用的外部模块不可能导出本模块的声明（设计 §10 裁定 3） */
  readonly localTypes: Set<string>;
  /** 合并配对 .jni 与 .jn 的声明属性只读索引（键：struct `<un>` / fn `fn:<un>` / 固有方法 `method:<owner>.<m>`；FFI-1 零平行表） */
  readonly declAttrs: ReadonlyMap<string, readonly Attribute[]>;
  readonly hasStructAttr: (name: string, attr: string) => boolean;
  readonly typeQueryContext: TypeQueryContext;
  /** S3-Spin-3：编译期求值专用的 const fn 函数体表（含跨模块依赖 .jn，按 unameOfKey 索引，绝不泄漏到 idx.fns） */
  readonly constFnBodies: ReadonlyMap<string, FnDecl>;
  /** S3-Spin-3：编译期求值专用的固有 impl const fn 方法体表（键 `${hostKey}.${methodName}`） */
  readonly constMethodBodies: ReadonlyMap<string, FnDecl>;
  /** S3-Spin-3：固有 impl const fn 对应的外层 ImplDecl（用于泛型 impl<T> 调用点代入） */
  readonly constMethodImpls: ReadonlyMap<string, ImplDecl>;
  /** F2 / D504：固有 impl const fn 实现体按方法名分组列表（供完整目标类型精确选 impl） */
  readonly implConstMethods: ReadonlyMap<string, readonly { readonly impl: ImplDecl; readonly fn: FnDecl; readonly hostKey: string }[]>;
  /** S3-Spin-3：跨模块依赖 .jn 私有 const 声明表（仅在求值该依赖模块 const fn 体时按 DeclKey 查找，不泄漏到 idx.constDecls） */
  readonly constPrivateConsts: ReadonlyMap<string, ConstDecl>;
  /** S3-Spin-3：合并 .jni 与 .jn 的结构体 invariant 表达式表（键为结构体唯一名） */
  readonly mergedStructInvariants: ReadonlyMap<string, readonly Expr[]>;
  /** S3-Spin-3：跨模块依赖 .jn 私有结构体与枚举（仅在求值该依赖模块 const fn 体时可见） */
  readonly constPrivateStructs: ReadonlyMap<string, StructDecl>;
  readonly constPrivateEnums: ReadonlyMap<string, EnumDecl>;
  /** S3-Spin-3：跨模块依赖 .jn 私有显式 Eq / @operator("==") 类型集合（供 ConstEval 失败关闭判定） */
  readonly constPrivateExplicitEq: ReadonlySet<string>;
}

export function buildIndex(
  files: readonly ModuleFile[],
  pkgLabels?: ReadonlyMap<string, string>,
  nameFiles?: readonly ModuleFile[],
  implFilter?: ImplVisibilityFilter,
  targetPtrBytes: 4 | 8 = 8,
  constFnImplFiles: readonly ModuleFile[] = [],
  samePkgInherentFiles: readonly ModuleFile[] = [],
): DeclIndex {
  // 键 → 唯一名表（见 type_names.ts）。无 `module` 头的文件（被检文件的配对蓝图）与第一个文件同模块；
  // 依赖实现定型时传入与被检单元一致的 `nameFiles`（与 borrow_cfg/build.ts 同口径），保证 `inst`/`implId` 唯一名一致
  const headKey = files[0] !== undefined ? moduleKeyOf(files[0]) : moduleKeyOf({ module: null });
  const modKeyOf = (f: ModuleFile): string => modKeyIn(f, headKey);
  installNameTable(nameFiles ?? files, [], pkgLabels);
  /** 声明的唯一名：此后全部索引表（structs、enums、fns、`${宿主}.${成员}`……）都按它登记 */
  const U = (f: ModuleFile, name: string): string => unameOfKey(declKeyOfDecl(modKeyOf(f), name));
  const structs = new Map<string, StructDecl>();
  const structModKeys = new Map<string, string>();
  const enums = new Map<string, EnumDecl | ErrorDecl>();
  const onlyEnums = new Map<string, EnumDecl>();
  const errors = new Map<string, ErrorDecl>();
  const traits = new Map<string, TraitDecl>();
  const traitDeclKeys = new Map<string, string>();
  const variants = new Map<string, VariantInfo>();
  const fns = new Map<string, FnDecl>();
  const methods = new Map<string, FnDecl>();
  const methodImpls = new Map<string, ImplDecl>();
  const impls = new Map<string, Set<string>>();
  const customDrops = new Set<string>();
  const explicitEq = new Set<string>();
  const explicitDebug = new Set<string>();
  const rawTypeAliases = new Map<string, TypeAliasDecl>();
  const typeAliases = new Map<string, TypeAliasDecl>();
  const typeSets = new Map<string, readonly TypeExpr[]>(
    Object.entries(BUILTIN_TYPE_SET_ALIASES).map(([k, v]) => [k, v.map((n) => ({ kind: "TypeName", path: [n], segArgs: [[]], span: OPAQUE_SPAN } as TypeExpr))]),
  );
  const boundAliases = new Map<string, ResolvedBoundAlias>();
  const emptyBoundAliases = new Set<string>();
  const userTraitSupertraits = new Map<string, readonly string[]>();
  const isTraitKey = (k: string): boolean => traits.has(k) || AUTO_MARKER_TRAITS.has(k);
  const boundAliasCtx: BoundAliasContext = {
    typeSets,
    boundAliases,
    valueAliases: typeAliases,
    isTraitKey,
    userTraitSupertraits,
    keyOfTypeName: nomName,
    keyOfTypeExpr: keyOf,
  };
  const constDecls = new Map<string, ConstDecl>();
  const statics = new Map<string, StaticDecl>();
  const localTypes = new Set<string>();
  const declAttrs = new Map<string, Attribute[]>();
  const constFnBodies = new Map<string, FnDecl>();
  const constMethodBodies = new Map<string, FnDecl>();
  const constMethodImpls = new Map<string, ImplDecl>();
  const implConstMethods = new Map<string, { readonly impl: ImplDecl; readonly fn: FnDecl; readonly hostKey: string }[]>();
  const constPrivateConsts = new Map<string, ConstDecl>();
  const mergedStructInvariants = new Map<string, Expr[]>();
  const constPrivateStructs = new Map<string, StructDecl>();
  const constPrivateEnums = new Map<string, EnumDecl>();
  const constPrivateExplicitEq = new Set<string>();
  const mergeDeclAttrs = (key: string, attrs: readonly Attribute[] | undefined): void => {
    if (attrs === undefined || attrs.length === 0) return;
    const cur = declAttrs.get(key) ?? [];
    for (const a of attrs) {
      if (!cur.some((x) => x.name === a.name)) cur.push(a);
    }
    declAttrs.set(key, cur);
  };
  const pkgModPrefix = files[0]?.module !== null && files[0]?.module !== undefined
    ? `<main>::${files[0].module.path.join(".")}`
    : "<main>";
  let assocReduceCtx: AssocReduceContext | null = null;
  const typeQueryContext: TypeQueryContext = {
    pkgModPrefix,
    pkgRootId: files[0]?.pkgId,
    targetPtrBytes,
    structs,
    enums: onlyEnums,
    errors,
    resolveType: (t) => {
      const expanded = expandAliasWithMap(t, typeAliases);
      if (assocReduceCtx === null) return expanded;
      const reduced = reduceTypeWithAssoc(expanded, assocReduceCtx, { strict: false });
      return reduced === expanded ? expanded : expandAliasWithMap(reduced, typeAliases);
    },
  };
  const idx: DeclIndex = {
    structs,
    structModKeys,
    enums,
    onlyEnums,
    errors,
    traits,
    traitDeclKeys,
    variants,
    fns,
    methods,
    methodImpls,
    impls,
    customDrops,
    implEntities: [],
    samePkgPrivateInherents: [],
    memberCands: new Map(),
    memberAll: new Map(),
    opCands: new Map(),
    implConsts: new Map(),
    assocCands: new Map(),
    explicitEq,
    explicitDebug,
    rawTypeAliases,
    typeAliases,
    typeSets,
    boundAliases,
    boundAliasCtx,
    emptyBoundAliases,
    constDecls,
    statics,
    localTypes,
    declAttrs,
    hasStructAttr: (name: string, attr: string): boolean => {
      const merged = declAttrs.get(name);
      if (merged !== undefined && merged.some((a) => a.name === attr)) return true;
      return structs.get(name)?.attrs?.some((a) => a.name === attr) ?? false;
    },
    typeQueryContext,
    constFnBodies,
    constMethodBodies,
    constMethodImpls,
    implConstMethods,
    constPrivateConsts,
    mergedStructInvariants,
    constPrivateStructs,
    constPrivateEnums,
    constPrivateExplicitEq,
  };
  // P-31 2A：直接从只读冻结内建底座 BASE_BUILTIN_INDEX.decls 装入内建声明（仅用于签名与变体索引，绝不原地写脏）
  for (const sName of ["Range", "RangeInclusive", "Phantom"] as const) {
    const d = BASE_BUILTIN_INDEX.decls.structs[sName];
    if (d) idx.structs.set(sName, d as unknown as StructDecl);
  }
  for (const tName of ["Eq", "Ord", "Hash", "Default", "Clone", "FmtWrite", "Display", "Debug"] as const) {
    const d = BASE_BUILTIN_INDEX.decls.traits[tName];
    if (d) {
      idx.traits.set(tName, d as unknown as TraitDecl);
      idx.traitDeclKeys.set(tName, tName);
    }
  }
  for (const eName of ["Ordering", "FaultCode", "SlotPut"] as const) {
    const d = BASE_BUILTIN_INDEX.decls.enums[eName] as unknown as EnumDecl | undefined;
    if (!d) continue;
    idx.enums.set(eName, d);
    idx.onlyEnums.set(eName, d);
    for (const v of d.variants) idx.variants.set(`${eName}.${v.name}`, { owner: d, ownerName: eName, variant: v });
  }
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
        const un = U(f, d.name);
        idx.structs.set(un, d);
        idx.structModKeys.set(un, modKeyOf(f));
        mergeDeclAttrs(un, d.attrs);
        for (const m of d.members) {
          if (m.kind === "ConstDecl") idx.constDecls.set(`${un}.${m.name}`, m);
        }
      } else if (d.kind === "EnumDecl" || d.kind === "ErrorDecl") {
        const dk = declKeyOfDecl(modKeyOf(f), d.name);
        const ownerDeclKey = dk.includes(":") ? dk : undefined;
        const un = unameOfKey(dk);
        idx.enums.set(un, d);
        if (d.kind === "EnumDecl") idx.onlyEnums.set(un, d);
        else idx.errors.set(un, d);
        for (const v of d.variants) {
          idx.variants.set(`${un}.${v.name}`, { owner: d, ownerName: un, ownerDeclKey, variant: v });
          if (!idx.variants.has(v.name)) idx.variants.set(v.name, { owner: d, ownerName: un, ownerDeclKey, variant: v });
        }
      } else if (d.kind === "TraitDecl") {
        const dk = declKeyOfDecl(modKeyOf(f), d.name);
        const un = unameOfKey(dk);
        idx.traits.set(un, d);
        idx.traitDeclKeys.set(un, dk);
      } else if (d.kind === "FnDecl") {
        // 配对 .jni 蓝图在 files 中位于 .jn 之后：不要用无函数体的蓝图桩覆盖已登记的 .jn 实现体（台账 D127）
        const fnKey = U(f, d.name);
        mergeDeclAttrs(`fn:${fnKey}`, d.attrs);
        const prevFn = idx.fns.get(fnKey);
        if (prevFn === undefined || d.body !== null || prevFn.body === null) {
          idx.fns.set(fnKey, d);
        }
      } else if (d.kind === "TypeAliasDecl") {
        idx.rawTypeAliases.set(U(f, d.name), d);
      } else if (d.kind === "ConstDecl") {
        idx.constDecls.set(U(f, d.name), d);
      } else if (d.kind === "StaticDecl") {
        idx.statics.set(U(f, d.name), d);
      }
    }
  }
  // 分类 TypeAliasDecl：ValueTypeAlias / TypeSetAlias / BoundAlias（P-17 §2.2 + P-32 + P-33 Q7-B′ 单一入口）
  {
    for (const [k, sups] of collectUserTraitSupertraits(idx.traits)) userTraitSupertraits.set(k, sups);
    const classified = classifyTypeAliases({
      rawAliases: idx.rawTypeAliases,
      isTraitKey,
      userTraitSupertraits,
      keyOfTypeName: nomName,
      keyOfTypeExpr: keyOf,
      builtinTypeSets: idx.typeSets,
    });
    for (const [k, d] of classified.valueAliases) idx.typeAliases.set(k, d);
    for (const [k, list] of classified.typeSets) idx.typeSets.set(k, list);
    for (const [k, ba] of classified.boundAliases) idx.boundAliases.set(k, ba);
  }
  // D396 / FC-13：ImplDecl 必须在 typeAliases 就绪后登记，经唯一入口 resolveImplTargetType 展开别名再归属宿主表
  for (const f of files) {
    for (const d of f.items) {
      if (d.kind !== "ImplDecl") continue;
      if (implFilter !== undefined && !implFilter(f, d)) continue;
      const ownerT = resolveImplTargetType(d, idx.typeAliases);
      const owner =
        ownerT.kind === "TypeName"
          ? nomName(ownerT)
          : ownerT.kind === "TypeSlice"
            ? (ownerT.mutable ? "mut []T" : "[]T")
            : ownerT.kind === "TypeArray"
              ? "[N]T"
              : nomName(d.target);
      for (const m of d.members) {
        if (m.kind === "ConstDecl") {
          idx.constDecls.set(`${owner}.${m.name}`, m);
        } else if (m.kind === "FnDecl") {
          const mk = `${owner}.${m.name}`;
          if (d.forType === null) mergeDeclAttrs(`method:${mk}`, m.attrs);
          const prevM = idx.methods.get(mk);
          if (prevM === undefined || m.body !== null || prevM.body === null) {
            idx.methods.set(mk, m);
            idx.methodImpls.set(mk, d);
          }
          if (isDropHook(m, hostOfImpl(d))) idx.customDrops.add(owner);
        }
      }
      // E0512：impl 关系登记（仅 `impl Trait for Type`；裸 `impl Type` 不是 trait 实现；explicitEq 由下方 sema/user_eq 单源汇总）
      if (d.forType !== null) {
        const key = nomName(d.target);
        if (!idx.impls.has(key)) idx.impls.set(key, new Set());
        idx.impls.get(key)!.add(owner);
        if (key === "Debug") idx.explicitDebug.add(owner);
      }
    }
  }
  // 关闭 D414 / 退役 T21 / 关闭 D421 / 关闭 D395：在构造 implEntities 之前先初始化关联类型归约与统一常量求值器（sema/const_eval.ts 单一真值源），
  // 使 impl<T> CB<T, 4>、CB<i64, K>、CB<i64, (2 + 2)> 与 sizeof 常量在 impl 模式、方法查找、borrow_cfg、单态化全链路完全一致
  assocReduceCtx = {
    assocIndex: buildAssocTypeIndex(files, idx.typeAliases),
    traits,
    typeAliases: idx.typeAliases,
    boundAliasCtx,
    projTraitLookup: makeProjTraitLookup(traits, boundAliasCtx),
    targetPtrBytes,
  };
  const constSourceFiles = constFnImplFiles.length > 0 ? [...files, ...constFnImplFiles] : files;
  // S3-Spin-3：收集 const fn 实现体、固有 impl const 方法体、跨模块 .jn 私有常量/类型与合并后的结构体 invariant
  {
    const seenInvStructs = new Set<object>();
    const seenConstMethodIdx = new Map<string, { readonly list: { impl: ImplDecl; fn: FnDecl; hostKey: string }[]; readonly idx: number; readonly fromJni: boolean }>();
    for (const f of constSourceFiles) {
      const isExtraImpl = !files.includes(f);
      for (const d of f.items) {
        if (d.kind === "FnDecl" && d.isConst === true && d.body !== null) {
          const dk = declKeyOfDecl(modKeyOf(f), d.name);
          const un = unameOfKey(dk);
          if (!constFnBodies.has(un)) constFnBodies.set(un, d);
          if (!constFnBodies.has(dk)) constFnBodies.set(dk, d);
        } else if (d.kind === "ConstDecl" && isExtraImpl) {
          const dk = declKeyOfDecl(modKeyOf(f), d.name);
          const un = unameOfKey(dk);
          if (!constPrivateConsts.has(un)) constPrivateConsts.set(un, d);
          if (!constPrivateConsts.has(dk)) constPrivateConsts.set(dk, d);
        } else if (d.kind === "StructDecl") {
          if (seenInvStructs.has(d)) continue;
          seenInvStructs.add(d);
          const dk = declKeyOfDecl(modKeyOf(f), d.name);
          const un = unameOfKey(dk);
          const invs = d.members.flatMap((m) =>
            m.kind === "InvariantClause" ? [m.expr] : m.kind === "InvariantBlock" ? [...m.exprs] : [],
          );
          if (invs.length > 0) {
            const list = mergedStructInvariants.get(un) ?? [];
            for (const e of invs) list.push(e);
            mergedStructInvariants.set(un, list);
          }
          if (isExtraImpl) {
            if (!constPrivateStructs.has(un)) constPrivateStructs.set(un, d);
            for (const m of d.members) {
              if (m.kind === "ConstDecl") {
                const mk = `${un}.${m.name}`;
                if (!constPrivateConsts.has(mk)) constPrivateConsts.set(mk, m);
              }
            }
          }
        } else if (d.kind === "EnumDecl" && isExtraImpl) {
          const un = U(f, d.name);
          if (!constPrivateEnums.has(un)) constPrivateEnums.set(un, d);
        } else if (d.kind === "ImplDecl" && d.forType === null) {
          const ownerT = resolveImplTargetType(d, idx.typeAliases);
          const owner = ownerT.kind === "TypeName" ? nomName(ownerT) : nomName(d.target);
          for (const m of d.members) {
            if (m.kind === "FnDecl" && m.isConst === true && m.body !== null) {
              const mk = `${owner}.${m.name}`;
              if (!constMethodBodies.has(mk)) {
                constMethodBodies.set(mk, m);
                constMethodImpls.set(mk, d);
              }
              const cmKey = `${computeImplId(d, { typeAliases: idx.typeAliases, boundAliasCtx, targetPtrBytes })}#${m.name}`;
              const fromJni = f.span.file.endsWith(".jni");
              const prevCm = seenConstMethodIdx.get(cmKey);
              if (prevCm === undefined) {
                const list = implConstMethods.get(m.name) ?? [];
                const idxPos = list.length;
                list.push({ impl: d, fn: m, hostKey: owner });
                implConstMethods.set(m.name, list);
                seenConstMethodIdx.set(cmKey, { list, idx: idxPos, fromJni });
              } else if (prevCm.fromJni && !fromJni) {
                prevCm.list[prevCm.idx] = { impl: d, fn: m, hostKey: owner };
                seenConstMethodIdx.set(cmKey, { list: prevCm.list, idx: prevCm.idx, fromJni: false });
              }
            } else if (m.kind === "ConstDecl" && isExtraImpl) {
              const mk = `${owner}.${m.name}`;
              if (!constPrivateConsts.has(mk)) constPrivateConsts.set(mk, m);
            }
            if (isExtraImpl && m.kind === "FnDecl" && operatorOf(m, null) === "==" && m.params.length === 2) {
              constPrivateExplicitEq.add(owner);
            }
          }
        } else if (d.kind === "ImplDecl" && d.forType !== null && isExtraImpl) {
          const ownerT = resolveImplTargetType(d, idx.typeAliases);
          const owner = ownerT.kind === "TypeName" ? nomName(ownerT) : d.forType.kind === "TypeName" ? nomName(d.forType) : null;
          if (owner !== null && nomName(d.target) === "Eq") {
            constPrivateExplicitEq.add(owner);
          }
        }
      }
    }
  }
  const constIntIndex = buildConstIntIndex(files, idx.typeAliases, headKey, constFnImplFiles);
  const neutralEvalConstInt = makeEvalConstInt(
    constIntIndex,
    (tq) => {
      if (tq.op !== "sizeof" && tq.op !== "alignof") return null;
      const layout = evalLayout(tq.targetType, typeQueryContext);
      if (layout === null) return null;
      return { kind: "int", v: BigInt(tq.op === "sizeof" ? layout.size : layout.align), ty: "usize" };
    },
    () => targetPtrBytes,
  );
  (typeQueryContext as { evalConstInt?: (e: import("../../core/ast.ts").Expr) => number | null }).evalConstInt = neutralEvalConstInt;
  // P-24/R8：impl 实体表——每个 impl 解析为完整目标模式；提供者含 trait 默认织入，
  // 织入时固有 impl 覆盖即不登记（P-24 §10.8 固有方法优先于 trait 默认）。
  {
    for (const f of files) {
      for (const d of f.items) {
        if (d.kind !== "ImplDecl") continue;
        if (implFilter !== undefined && !implFilter(f, d)) continue;
        const rawOwnerT: TypeExpr = d.forType ?? d.target;
        const ownerT = resolveImplTargetType(d, idx.typeAliases);
        const tpSet = new Set(d.typeParams.map((tp) => tp.name));
        const knownHead = (n: string): boolean =>
          SCALARS.has(n) || n === "str" || n === "String" || n === "bool" || n === "literal" || n === "void" || n === "never" ||
          BUILTIN_HOSTS.has(n) || NOMINAL_BUILTIN_TYPES.has(n) ||
          idx.structs.has(n) || idx.onlyEnums.has(n) || idx.errors.has(n) || idx.typeAliases.has(n) || idx.constDecls.has(n);
        const implicit = new Set<string>();
        const target = patOfType(ownerT, tpSet, idx.typeAliases, knownHead, implicit, targetPtrBytes, neutralEvalConstInt);
        // P-24 IT-1(b)/IT-3：目标里的名字必须是已声明的 impl 形参或可见类型——
        // 撤销隐式绑定（`impl Gb<T>` 未声明 T 不再是 `impl<T> Gb<T>` 简写，报 E0516）；
        // impl<…> 声明了未在目标出现的形参，或目标含关联类型投影 → malformed
        let malformed: string | null = d.bpTargetUnresolved === true
          ? `impl 目标类型未在 .jni 蓝图声明（P-24 IT-1(b)）`
          : implicit.size > 0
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
            for (const key of ["elem", "inner", "ret", "ok"] as const) {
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
              if (t.kind === "TypeDyn") {
                for (const s of t.target.segArgs) for (const a of s) if (hasProj(a)) return true;
                return false;
              }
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
            if (hasProj(rawOwnerT) || hasProj(ownerT)) malformed = "目标含关联类型投影";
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
          modKey: modKeyOf(f),
          boundsSuffix: canonImplBoundsSuffix(d, idx.boundAliasCtx),
        });
      }
    }
    // Q3=A（设计卡 FC-R3-2）：收集同包其他模块 .jn 私有固有 impl（仅用于 trait impl 固有覆盖与签名校验，绝不入 memberCands / memberAll / implConsts）
    if (samePkgInherentFiles.length > 0) {
      const visibleImplDecls = new Set<ImplDecl>(idx.implEntities.map((e) => e.decl));
      const knownHeadPriv = (n: string): boolean =>
        SCALARS.has(n) || n === "str" || n === "String" || n === "bool" || n === "literal" || n === "void" || n === "never" ||
        BUILTIN_HOSTS.has(n) || NOMINAL_BUILTIN_TYPES.has(n) ||
        idx.structs.has(n) || idx.onlyEnums.has(n) || idx.errors.has(n) || idx.typeAliases.has(n) || idx.constDecls.has(n);
      for (const sf of samePkgInherentFiles) {
        if (files.includes(sf)) continue;
        const sfModKey = modKeyOf(sf);
        for (const d of sf.items) {
          if (d.kind !== "ImplDecl" || d.forType !== null) continue;
          if (visibleImplDecls.has(d)) continue;
          const privFns = d.members.filter((m): m is FnDecl => m.kind === "FnDecl" && (m.vis === null || m.vis === undefined));
          if (privFns.length === 0) continue;
          const ownerT = resolveImplTargetType(d, idx.typeAliases);
          const tpSet = new Set(d.typeParams.map((tp) => tp.name));
          const implicit = new Set<string>();
          const target = patOfType(ownerT, tpSet, idx.typeAliases, knownHeadPriv, implicit, targetPtrBytes, neutralEvalConstInt);
          if (implicit.size > 0) continue;
          idx.samePkgPrivateInherents.push({
            id: -(idx.samePkgPrivateInherents.length + 1),
            decl: d,
            target,
            head: patBucket(target),
            tps: [...d.typeParams.map((tp) => tp.name)],
            malformed: null,
            trait: null,
            forType: ownerT,
            modKey: sfModKey,
            boundsSuffix: canonImplBoundsSuffix(d, idx.boundAliasCtx),
          });
        }
      }
    }
    const pushP = (m: Map<string, ImplProvider[]>, k: string, p: ImplProvider): void => {
      let l = m.get(k);
      if (l === undefined) { l = []; m.set(k, l); }
      l.push(p);
    };
    const rigidForTypeOf = (e: ImplEntity): TypeExpr =>
      e.decl.typeParams.length > 0
        ? substTypeParamsStatic(
            e.forType,
            e.decl.typeParams,
            e.decl.typeParams.map((tp) => ({ kind: "TypeName" as const, path: [`\0rigid:${tp.name}`], segArgs: [[]], span: tp.span })),
            undefined,
            { substConstArgs: true },
          )
        : e.forType;
    const samePkgInherentCover = (e: ImplEntity, mem: string): { readonly entity: ImplEntity; readonly fn: FnDecl } | null => {
      const eModKey = e.modKey ?? "";
      const rigidT = rigidForTypeOf(e);
      for (const h of idx.samePkgPrivateInherents) {
        const hm = h.decl.members.find((m): m is FnDecl => m.kind === "FnDecl" && m.name === mem && (m.vis === null || m.vis === undefined));
        if (hm === undefined) continue;
        if (!inherentMethodCoversTraitImpl(h.modKey ?? "", hm.vis, eModKey)) continue;
        if (matchPat(h.target, rigidT, new Map(), new Set(h.tps), idx.typeAliases, targetPtrBytes, neutralEvalConstInt)) {
          return { entity: h, fn: hm };
        }
      }
      return null;
    };
    const inherentCover = (e: ImplEntity, mem: string): FnDecl | null => {
      const eModKey = e.modKey ?? "";
      const rigidT = rigidForTypeOf(e);
      for (const h of idx.implEntities) {
        if (h.trait !== null || h.id === e.id) continue;
        const hm = h.decl.members.find((m): m is FnDecl => m.kind === "FnDecl" && m.name === mem);
        if (hm === undefined) continue;
        if (!inherentMethodCoversTraitImpl(h.modKey ?? "", hm.vis, eModKey)) continue;
        if (matchPat(h.target, rigidT, new Map(), new Set(h.tps), idx.typeAliases, targetPtrBytes, neutralEvalConstInt)) return hm;
      }
      const priv = samePkgInherentCover(e, mem);
      return priv !== null ? priv.fn : null;
    };
    // 台账 D290 + D320（设计卡 §14.3）：提供者枚举、配对 .jni/.jn 收敛（U1）、trait 默认体织入与
    // explicitEq 汇总统一复用中立单源 sema/user_eq.ts#enumerateImplProviders（回调注入 matchPat inherentCover 保逐位不变）
    const isJniEnt = (ent: ImplEntity): boolean => ent.decl.span.file.endsWith(".jni");
    const pairKeyOf = (ent: ImplEntity): string => `${ent.modKey ?? ""}|${canonicalImplPairKey(ent.decl, idx.typeAliases, nomName)}${ent.boundsSuffix}`;
    const providerRows = enumerateImplProviders({
      entities: idx.implEntities,
      traits: idx.traits,
      getPairKey: pairKeyOf,
      isJniEntity: isJniEnt,
      inherentCover,
    });
    // IT-8：先按全实体（含 malformed）登记 explicitEq，再跳过 malformed 实体的成员/算符表注册（保留既有顺序语义）
    for (const h of collectUserEqHeadsFromProviders(providerRows).explicitEqHeads) {
      idx.explicitEq.add(h);
    }
    // 决策 Q5=A / R03 IT-8（核对补充 #5/#7）：合入对外视图保留的 Q8 豁免显式 Eq/Debug 类型头，经 unameOfKey 防多依赖同名串台
    for (const f of files) {
      for (const dk of f.hiddenExplicitEqDeclKeys ?? []) idx.explicitEq.add(unameOfKey(dk));
      for (const dk of f.hiddenExplicitDebugDeclKeys ?? []) idx.explicitDebug.add(unameOfKey(dk));
    }
    for (const row of providerRows) {
      const e = row.entity;
      // P-24：非法目标 impl 不注册提供者（声明处 E0516 收口）；设计卡 FC-R2-5（J07）：坏 trait 实参头不注册提供者防叠报 E0317，且不设 malformed 防误报 E0516
      if (e.malformed !== null || e.decl.bpHeadUnresolved === true) continue;
      for (const m of e.decl.members) {
        if (m.kind === "ConstDecl") {
          const l = idx.implConsts.get(m.name) ?? [];
          l.push({ entity: e, decl: m });
          idx.implConsts.set(m.name, l);
        } else if (m.kind === "AssocTypeBinding") {
          const k = `${e.head}.${m.name}`;
          const l = idx.assocCands.get(k) ?? [];
          l.push({ entity: e, binding: m });
          idx.assocCands.set(k, l);
        }
      }
      for (const p of row.providers) {
        const prov: ImplProvider = { entity: p.entity, fn: p.fn, viaDefault: p.viaDefault };
        pushP(idx.memberCands, `${e.head}.${p.fn.name}`, prov);
        pushP(idx.memberAll, p.fn.name, prov);
        if (p.op !== null) pushP(idx.opCands, `${e.head}.${p.op}.${p.fn.params.length}`, prov);
      }
      // Q3=A（设计卡 FC-R3-2 / 核对补充 #6）：同包私有固有方法覆盖空块 trait impl 时，以 trait impl 自身目标（e.target）
      // 登记覆盖提供者（绝不以私有泛型固有 impl 目标扩可见范围，保未盖章实例 W<u8>.hid() 仍报 E0339）
      if (e.trait !== null && idx.samePkgPrivateInherents.length > 0) {
        const tr = idx.traits.get(e.trait);
        if (tr !== undefined) {
          const ownNames = new Set(e.decl.members.filter((m): m is FnDecl => m.kind === "FnDecl").map((m) => m.name));
          for (const tm of tr.members) {
            if (tm.kind !== "FnDecl" || ownNames.has(tm.name)) continue;
            const isBuiltinDef =
              tm.attrs?.some(
                (a) =>
                  a.name === "builtin" &&
                  a.args.some((arg) => arg.kind === "ident" && arg.text === "builtin_default"),
              ) === true;
            if (isBuiltinDef) continue;
            const privHit = samePkgInherentCover(e, tm.name);
            if (privHit === null) continue;
            const op = operatorOf(privHit.fn, tm);
            const prov: ImplProvider = { entity: e, fn: privHit.fn, viaDefault: false, coveredByInherent: privHit };
            pushP(idx.memberCands, `${e.head}.${tm.name}`, prov);
            if (op !== null) pushP(idx.opCands, `${e.head}.${op}.${privHit.fn.params.length}`, prov);
          }
        }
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
  const pb = idx.typeQueryContext.targetPtrBytes ?? 8;
  const evc = idx.typeQueryContext.evalConstInt;
  const b = recvBucketOf(recvTy, idx.typeAliases, pb);
  const table = key.kind === "member" ? idx.memberCands : idx.opCands;
  const suffix = key.kind === "member" ? key.name : `${key.op}.${key.arity}`;
  const cands = [
    ...(b !== null ? (table.get(`${b}.${suffix}`) ?? []) : []),
    ...(table.get(`*.${suffix}`) ?? []),
  ];
  const hits: { prov: ImplProvider; env: Map<string, TypeExpr> }[] = [];
  for (const p of cands) {
    const env = new Map<string, TypeExpr>();
    if (matchPat(p.entity.target, recvTy, env, new Set(p.entity.tps), idx.typeAliases, pb, evc)) hits.push({ prov: p, env });
  }
  if (hits.length === 0) {
    // P-38 Q6：mut []T 无专属 impl 时，仅回退 impl Ext for []T 的只读 self 方法（绝不回退 mut self 重绑头方法）
    const recvExp = expandAliasWithMap(recvTy, idx.typeAliases) ?? recvTy;
    if (recvExp.kind === "TypeSlice" && recvExp.mutable) {
      const roRecv: TypeExpr = { ...recvExp, mutable: false };
      const roCands = table.get(`[]T.${suffix}`) ?? [];
      for (const p of roCands) {
        const sp = p.fn.params[0];
        if (!(sp?.isSelf === true && sp.mode === null)) continue;
        const env = new Map<string, TypeExpr>();
        if (matchPat(p.entity.target, roRecv, env, new Set(p.entity.tps), idx.typeAliases, pb, evc)) hits.push({ prov: p, env });
      }
    }
  }
  if (hits.length === 0) return null;
  const pick = hits.filter((h) => !h.prov.viaDefault)[0] ?? hits[0]!;
  return { prov: pick.prov, theta: pick.env };
}

/** 静态类型头解析结果（D494 / D454 唯一真值源）：保留值别名展开后的完整具体类型实参或泛型别名模板 */
export interface ResolvedTypeHost {
  /** 底层名义宿主唯一名（用于 struct / enum / trait / builtin / scalar / typeParam 查表） */
  readonly host: string;
  /** 非泛型值别名展开后的完整具体目标类型（如 `type B = Bx<bool>` → `Bx<bool>`）；裸头或带自由形参的泛型别名时为 null */
  readonly exactType: TypeExpr | null;
  /** 裸用泛型值别名（如 `type IntPair<T> = Pair<i64, T>`）展开后的模板类型与自由形参表 */
  readonly genericAlias: {
    readonly template: TypeExpr;
    readonly typeParams: readonly TypeParam[];
  } | null;
}

/**
 * 静态类型头唯一解析入口（关闭 D494 / D454）：
 * - 类型集别名与约束别名不展开（仍由调用方报 E0343）；
 * - 非泛型单目标值别名（含多级嵌套与泛型别名实例化，如 `type MyBx<U> = Bx<U>; type B = MyBx<bool>`）展开为完整 `exactType`；
 * - 泛型单目标值别名（如 `type IntPair<T> = Pair<i64, T>`）保留 `genericAlias` 模板供目标合一过滤；
 * - 非别名裸头返回 `{ host: rawName, exactType: null, genericAlias: null }`。
 */
export function resolveTypeHostOfIndex(idx: DeclIndex, rawName: string): ResolvedTypeHost {
  if (idx.typeSets.has(rawName) || idx.boundAliases.has(rawName)) {
    return { host: rawName, exactType: null, genericAlias: null };
  }
  const al = idx.typeAliases.get(rawName);
  if (al === undefined || al.targets.length !== 1) {
    return { host: rawName, exactType: null, genericAlias: null };
  }
  const expanded = expandAliasWithMap(al.targets[0]!, idx.typeAliases, new Set([rawName]));
  const host =
    expanded.kind === "TypeName"
      ? nomName(expanded)
      : expanded.kind === "TypeSlice"
        ? (expanded.mutable ? "mut []T" : "[]T")
        : expanded.kind === "TypeArray"
          ? "[N]T"
          : rawName;
  if (al.typeParams.length === 0) {
    return { host, exactType: expanded, genericAlias: null };
  }
  const tpNames = new Set(al.typeParams.map((tp) => tp.name));
  const pb = idx.typeQueryContext.targetPtrBytes ?? 8;
  const gaPat = patOfType(expanded, tpNames, idx.typeAliases, undefined, undefined, pb, idx.typeQueryContext.evalConstInt);
  if (patVarsOf(gaPat).size === 0) {
    return { host, exactType: expanded, genericAlias: null };
  }
  return { host, exactType: null, genericAlias: { template: expanded, typeParams: al.typeParams } };
}

export type StaticAssocConstHit =
  | { readonly kind: "impl"; readonly entity: ImplEntity; readonly decl: ConstDecl; readonly theta: ReadonlyMap<string, TypeExpr> }
  | { readonly kind: "ambiguous"; readonly hits: readonly { readonly entity: ImplEntity; readonly decl: ConstDecl; readonly theta: ReadonlyMap<string, TypeExpr> }[] }
  | { readonly kind: "struct_body"; readonly decl: ConstDecl }
  | { readonly kind: "missing" };

/**
 * 静态类型头关联常量唯一解析入口（关闭 D494）：
 * - `exactType !== null` 时严格按完整目标类型经 `matchPat` 匹配固有 `impl` 常量，无匹配时只查结构体体常量，严禁回退按裸名建键的扁平 `idx.constDecls`；
 * - `genericAlias !== null` 时按模板经 `unifyPat` 过滤候选；
 * - 裸头保持原有按宿主分桶匹配语义。
 */
export function resolveStaticAssocConst(
  idx: DeclIndex,
  resolvedHost: ResolvedTypeHost,
  memberName: string,
): StaticAssocConstHit {
  const pb = idx.typeQueryContext.targetPtrBytes ?? 8;
  const evc = idx.typeQueryContext.evalConstInt;
  const allImplConsts = (idx.implConsts.get(memberName) ?? []).filter((cp) => cp.entity.trait === null);

  if (resolvedHost.exactType !== null) {
    const exact = resolvedHost.exactType;
    const hits: { entity: ImplEntity; decl: ConstDecl; theta: ReadonlyMap<string, TypeExpr> }[] = [];
    for (const cp of allImplConsts) {
      const theta = new Map<string, TypeExpr>();
      if (matchPat(cp.entity.target, exact, theta, new Set(cp.entity.tps), idx.typeAliases, pb, evc)) {
        hits.push({ entity: cp.entity, decl: cp.decl, theta });
      }
    }
    if (hits.length > 1) return { kind: "ambiguous", hits };
    if (hits.length === 1) {
      const h = hits[0]!;
      return { kind: "impl", entity: h.entity, decl: h.decl, theta: h.theta };
    }
    const stDecl = idx.structs.get(resolvedHost.host);
    const bodyConst = stDecl?.members.find((m): m is ConstDecl => m.kind === "ConstDecl" && m.name === memberName);
    if (bodyConst !== undefined) return { kind: "struct_body", decl: bodyConst };
    return { kind: "missing" };
  }

  if (resolvedHost.genericAlias !== null) {
    const ga = resolvedHost.genericAlias;
    const gaPat = patOfType(ga.template, new Set(ga.typeParams.map((tp) => tp.name)), idx.typeAliases, undefined, undefined, pb, evc);
    const hits = allImplConsts
      .filter((cp) => unifyPat(cp.entity.target, gaPat, new Map()))
      .map((cp) => ({ entity: cp.entity, decl: cp.decl, theta: new Map<string, TypeExpr>() as ReadonlyMap<string, TypeExpr> }));
    if (hits.length > 1) return { kind: "ambiguous", hits };
    if (hits.length === 1) {
      const h = hits[0]!;
      return { kind: "impl", entity: h.entity, decl: h.decl, theta: h.theta };
    }
    const stDecl = idx.structs.get(resolvedHost.host);
    const bodyConst = stDecl?.members.find((m): m is ConstDecl => m.kind === "ConstDecl" && m.name === memberName);
    if (bodyConst !== undefined) return { kind: "struct_body", decl: bodyConst };
    return { kind: "missing" };
  }

  const hb = normHead(resolvedHost.host, pb);
  const kc = allImplConsts.filter((cp) => cp.entity.head === hb);
  if (kc.length > 1) {
    return {
      kind: "ambiguous",
      hits: kc.map((cp) => ({ entity: cp.entity, decl: cp.decl, theta: new Map<string, TypeExpr>() })),
    };
  }
  if (kc.length === 1) {
    const h = kc[0]!;
    return { kind: "impl", entity: h.entity, decl: h.decl, theta: new Map() };
  }
  const flatDecl = idx.constDecls.get(`${resolvedHost.host}.${memberName}`);
  if (flatDecl !== undefined) return { kind: "struct_body", decl: flatDecl };
  return { kind: "missing" };
}

/**
 * 静态类型头关联函数提供者唯一筛选入口（关闭 D494 / D454）：
 * 按完整 `exactType` 经 `matchPat` 精确筛选并收集 `theta`（或按 `genericAlias` 经 `unifyPat` 过滤，或裸头分桶），按 `entity.id` 去重。
 */
export function filterStaticAssocProviders(
  idx: DeclIndex,
  resolvedHost: ResolvedTypeHost,
  memberName: string,
  opts?: { readonly includeDefaults?: boolean },
): readonly { readonly prov: ImplProvider; readonly theta: ReadonlyMap<string, TypeExpr> }[] {
  const pb = idx.typeQueryContext.targetPtrBytes ?? 8;
  const evc = idx.typeQueryContext.evalConstInt;
  const includeDefaults = opts?.includeDefaults === true;

  const bucket =
    resolvedHost.exactType !== null
      ? recvBucketOf(resolvedHost.exactType, idx.typeAliases, pb)
      : resolvedHost.genericAlias !== null
        ? recvBucketOf(resolvedHost.genericAlias.template, idx.typeAliases, pb)
        : normHead(resolvedHost.host, pb);

  const rawProvs = [
    ...(bucket !== null ? (idx.memberCands.get(`${bucket}.${memberName}`) ?? []) : []),
    ...(idx.memberCands.get(`*.${memberName}`) ?? []),
  ];
  const staticProvs = rawProvs.filter(
    (p) => (includeDefaults || !p.viaDefault) && !p.fn.params.some((pp) => pp.isSelf),
  );

  const seenIds = new Set<number>();
  const out: { prov: ImplProvider; theta: ReadonlyMap<string, TypeExpr> }[] = [];

  if (resolvedHost.exactType !== null) {
    const exact = resolvedHost.exactType;
    for (const p of staticProvs) {
      if (seenIds.has(p.entity.id)) continue;
      const theta = new Map<string, TypeExpr>();
      if (matchPat(p.entity.target, exact, theta, new Set(p.entity.tps), idx.typeAliases, pb, evc)) {
        seenIds.add(p.entity.id);
        out.push({ prov: p, theta });
      }
    }
    return out;
  }

  if (resolvedHost.genericAlias !== null) {
    const ga = resolvedHost.genericAlias;
    const gaPat = patOfType(ga.template, new Set(ga.typeParams.map((tp) => tp.name)), idx.typeAliases, undefined, undefined, pb, evc);
    for (const p of staticProvs) {
      if (seenIds.has(p.entity.id)) continue;
      if (unifyPat(p.entity.target, gaPat, new Map())) {
        seenIds.add(p.entity.id);
        out.push({ prov: p, theta: new Map() });
      }
    }
    return out;
  }

  for (const p of staticProvs) {
    if (seenIds.has(p.entity.id)) continue;
    seenIds.add(p.entity.id);
    out.push({ prov: p, theta: new Map() });
  }
  return out;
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
  const pb = idx.typeQueryContext.targetPtrBytes ?? 8;
  const evc = idx.typeQueryContext.evalConstInt;
  for (const e of idx.implEntities) {
    if (e.trait !== trait) continue;
    const theta = new Map<string, TypeExpr>();
    if (!matchPat(e.target, ty, theta, new Set(e.tps), idx.typeAliases, pb, evc)) continue;
    if (boundsOk === null || boundsOk(e, theta)) return e;
  }
  return null;
}

/** 按唯一约束展开入口（bound_alias.ts）求形参 tp 上唯一声明关联类型 assocName 的 trait 唯一名；无或歧义返回 undefined */
export function assocTraitOfParam(idx: DeclIndex, tp: TypeParam, assocName: string): string | undefined {
  const exp = expandTypeParamConstraints(tp, idx.boundAliasCtx);
  let hit: string | undefined;
  for (const tk of exp.traitKeys) {
    const tr = idx.traits.get(tk);
    if (tr === undefined) continue;
    if (tr.members.some((m) => m.kind === "AssocTypeDecl" && m.name === assocName)) {
      if (hit !== undefined && hit !== tk) return undefined;
      hit = tk;
    }
  }
  return hit;
}

export function assocTraitLookup(idx: DeclIndex): ProjTraitLookup {
  return (tp, assocName) => assocTraitOfParam(idx, tp, assocName);
}

function assocBoundKey(t: TypeExpr, aliases: ReadonlyMap<string, TypeAliasDecl>): string {
  const x = expandAliasWithMap(t, aliases) ?? t;
  if (x.kind === "TypeName") {
    const segs = concreteAssocProjDeclSegs(x);
    const head = segs !== null
      ? `${concreteAssocProjHostName(x, segs)}.${x.path.slice(segs).join(".")}`
      : x.declKey !== undefined ? nomName(x) : x.path.join(".");
    const args = (x.segArgs[x.segArgs.length - 1] ?? []).map((a) => assocBoundKey(a, aliases)).join(",");
    return args.length > 0 ? `${head}<${args}>` : head;
  }
  if (x.kind === "TypeNullable") return `?(${assocBoundKey(x.inner, aliases)})`;
  if (x.kind === "TypeRef") return `${x.ctor}(${x.params.join(",")}) ${assocBoundKey(x.inner, aliases)}`;
  if (x.kind === "TypeArray") return `[${x.len}]${assocBoundKey(x.elem, aliases)}`;
  if (x.kind === "TypeSlice") return `${x.mutable ? "mut " : ""}[]${assocBoundKey(x.elem, aliases)}`;
  if (x.kind === "TypeTuple") return `(${x.items.map((i) => assocBoundKey(i, aliases)).join(",")})`;
  if (x.kind === "TypeDyn") return `${x.mode === "mut" ? "mut " : ""}dyn ${nomName(x.target)}`;
  if (x.kind === "TypeResult") return `${assocBoundKey(x.ok, aliases)}${formatFnErrorSuffix(canonicalErrorSpecKey(x.error, aliases))}`;
  if (x.kind === "TypeFn") {
    const ps = x.params.map((p, i) => formatFnParamKey(x.paramModes[i], assocBoundKey(p, aliases))).join(",");
    const retStr = x.ret.type.kind === "TypeFn" ? `(${assocBoundKey(x.ret.type, aliases)})` : assocBoundKey(x.ret.type, aliases);
    return `fn(${ps})->${retStr}${formatFnErrorSuffix(canonicalErrorSpecKey(x.ret.error, aliases))}`;
  }
  return keyOf(x);
}

/** 具体关联类型投影单跳/链式归一的三态结果（next/01 §1.1 第 3 条单源真值，台账 D265/D266） */
export type AssocResolveResult =
  | { readonly kind: "ok"; readonly type: TypeExpr }
  | { readonly kind: "ambiguous"; readonly assocName: string; readonly count: number }
  | { readonly kind: "missing" };

/** next/01 §1.1 第 3 条单源真值：按唯一匹配的 impl AssocTypeBinding 归一，区分唯一命中 / 多 impl 歧义 / 缺失 */
export function resolveAssocBindingResult(
  idx: DeclIndex,
  hostTy: TypeExpr,
  assocName: string,
  traitKey?: string,
): AssocResolveResult {
  const pb = idx.typeQueryContext.targetPtrBytes ?? 8;
  const expHost = expandAliasWithMap(hostTy, idx.typeAliases) ?? hostTy;
  const bucket = recvBucketOf(expHost, idx.typeAliases, pb);
  const cands = [
    ...(bucket !== null ? (idx.assocCands.get(`${bucket}.${assocName}`) ?? []) : []),
    ...(idx.assocCands.get(`*.${assocName}`) ?? []),
  ];
  const lookup = assocTraitLookup(idx);
  const resolved: TypeExpr[] = [];
  const seenPaired = new Set<string>();
  for (const c of cands) {
    if (traitKey !== undefined && c.entity.trait !== traitKey) continue;
    const theta = new Map<string, TypeExpr>();
    if (!matchPat(c.entity.target, expHost, theta, new Set(c.entity.tps), idx.typeAliases, pb, idx.typeQueryContext.evalConstInt)) continue;
    let bound = c.binding.bound;
    const tps = c.entity.decl.typeParams;
    if (tps.length > 0) {
      const args = tps.map((tp) => theta.get(tp.name) ?? ({ kind: "TypeName", path: [tp.name], segArgs: [[]], span: bound.span } as TypeExpr));
      bound = substTypeParams(bound, tps, args, lookup);
    }
    const ty = substSelf(bound, expHost, c.entity.trait ?? undefined) ?? bound;
    // 合并同模块配对 .jni/.jn 重复登记的同一个 trait impl 绑定，避免被误判为歧义
    if (c.entity.trait !== null && c.entity.modKey !== undefined) {
      const dedupKey = `${c.entity.modKey}|${c.entity.trait}|${assocBoundKey(ty, idx.typeAliases)}`;
      if (seenPaired.has(dedupKey)) continue;
      seenPaired.add(dedupKey);
    }
    resolved.push(ty);
  }
  if (resolved.length === 1) return { kind: "ok", type: resolved[0]! };
  if (resolved.length > 1) return { kind: "ambiguous", assocName, count: resolved.length };
  return { kind: "missing" };
}

/** 连续解析多段关联类型投影链（三态返回，供 decl_check / bounds / borrow_cfg / blueprint_signature 共用，唯一真值源） */
export function resolveAssocChainResult(
  idx: DeclIndex,
  hostTy: TypeExpr,
  assocSegs: readonly string[],
  traitKey?: string,
  depth = 0,
): AssocResolveResult {
  if (depth > 8 || assocSegs.length === 0) return { kind: "missing" };
  let cur: TypeExpr = expandAliasWithMap(hostTy, idx.typeAliases) ?? hostTy;
  for (let i = 0; i < assocSegs.length; i++) {
    const next = resolveAssocBindingResult(idx, cur, assocSegs[i]!, i === 0 ? traitKey : undefined);
    if (next.kind !== "ok") return next;
    const exp = expandAliasWithMap(next.type, idx.typeAliases) ?? next.type;
    const expSegs = concreteAssocProjDeclSegs(exp);
    if (exp.kind === "TypeName" && expSegs !== null) {
      const base: TypeExpr = {
        ...exp,
        path: exp.path.slice(0, expSegs),
        segArgs: exp.segArgs.slice(0, expSegs),
        declSegs: expSegs,
        projTrait: undefined,
      };
      const sub = resolveAssocChainResult(idx, base, exp.path.slice(expSegs), exp.projTrait, depth + 1);
      if (sub.kind === "ambiguous") return sub;
      cur = sub.kind === "ok" ? sub.type : exp;
    } else {
      cur = exp;
    }
  }
  return { kind: "ok", type: cur };
}

/** 连续解析多段关联类型投影链（供 decl_check、borrow_cfg.coreType 与 blueprint_signature 共用，唯一真值源） */
export function resolveAssocChain(
  idx: DeclIndex,
  hostTy: TypeExpr,
  assocSegs: readonly string[],
  traitKey?: string,
  depth = 0,
): TypeExpr | null {
  const r = resolveAssocChainResult(idx, hostTy, assocSegs, traitKey, depth);
  return r.kind === "ok" ? r.type : null;
}

/** 固有 impl 提供者：覆盖 forType 的固有 impl 中名为 mem 的方法（Q3=A + IT-4(e)：按 traitImplModKey 判同包/跨包资格并把 traitImplTypeParams 视作刚性） */
export function inherentProviderFor(
  idx: DeclIndex,
  mem: string,
  forType: TypeExpr,
  traitImplModKey?: string,
  traitImplTypeParams?: readonly TypeParam[],
): FnDecl | null {
  const pb = idx.typeQueryContext.targetPtrBytes ?? 8;
  const rigidT =
    traitImplTypeParams !== undefined && traitImplTypeParams.length > 0
      ? substTypeParamsStatic(
          forType,
          traitImplTypeParams,
          traitImplTypeParams.map((tp) => ({ kind: "TypeName" as const, path: [`\0rigid:${tp.name}`], segArgs: [[]], span: tp.span })),
          undefined,
          { substConstArgs: true },
        )
      : forType;
  for (const h of idx.implEntities) {
    if (h.trait !== null) continue;
    const hm = h.decl.members.find((m): m is FnDecl => m.kind === "FnDecl" && m.name === mem);
    if (hm === undefined) continue;
    if (traitImplModKey !== undefined && !inherentMethodCoversTraitImpl(h.modKey ?? "", hm.vis, traitImplModKey)) continue;
    if (matchPat(h.target, rigidT, new Map(), new Set(h.tps), idx.typeAliases, pb, idx.typeQueryContext.evalConstInt)) return hm;
  }
  if (traitImplModKey !== undefined) {
    for (const h of idx.samePkgPrivateInherents) {
      const hm = h.decl.members.find((m): m is FnDecl => m.kind === "FnDecl" && m.name === mem && (m.vis === null || m.vis === undefined));
      if (hm === undefined) continue;
      if (!inherentMethodCoversTraitImpl(h.modKey ?? "", hm.vis, traitImplModKey)) continue;
      if (matchPat(h.target, rigidT, new Map(), new Set(h.tps), idx.typeAliases, pb, idx.typeQueryContext.evalConstInt)) return hm;
    }
  }
  return null;
}

/** drop 提供者匹配（实例级） */
export function dropProviderFor(idx: DeclIndex, ty: TypeExpr): ImplProvider | null {
  const pb = idx.typeQueryContext.targetPtrBytes ?? 8;
  const all = idx.memberAll.get("drop") ?? [];
  for (const p of all) {
    if (p.viaDefault) continue;
    // 钩子认定只此一处（core/drop_hook.ts）：非钩子的同名成员（E0228 另报）不让类型变成“有 drop”
    if (!isDropHook(p.fn, hostOfImpl(p.entity.decl))) continue;
    if (matchPat(p.entity.target, ty, new Map(), new Set(p.entity.tps), idx.typeAliases, pb, idx.typeQueryContext.evalConstInt)) return p;
  }
  return null;
}

/** 显式相等实现（实例级）：`impl Eq for P` 或 `@operator("==")` 提供者覆盖 ty */
export function explicitEqFor(idx: DeclIndex, ty: TypeExpr): boolean {
  return traitImplMatch(idx, "Eq", ty, null) !== null || pickProvider(idx, { kind: "op", op: "==", arity: 2 }, ty) !== null;
}

/**
 * 按 implId 与成员名定位 impl 实体及方法声明（设计卡 FC-6；post_inst 与 gc_cycle_graph 唯一共用入口）：
 * 同模块配对 .jni 蓝图桩排在 .jn 实现体之前时，优先返回含方法体（`body !== null`）的实现实体，
 * 避免实例化后复查与 GC 强环闭包静默落空于无体蓝图桩。
 */
export function findImplEntityForMethod(
  idx: DeclIndex,
  implId: string,
  methodName: string,
): { readonly entity: ImplEntity; readonly fn: FnDecl } | null {
  let fallback: { readonly entity: ImplEntity; readonly fn: FnDecl } | null = null;
  for (const entity of idx.implEntities) {
    if (implIdOf(entity) !== implId) continue;
    const fn = entity.decl.members.find((m): m is FnDecl => m.kind === "FnDecl" && m.name === methodName);
    if (fn === undefined) continue;
    if (fn.body !== null) return { entity, fn };
    if (fallback === null) fallback = { entity, fn };
  }
  return fallback;
}
