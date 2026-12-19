// ============================================================================
// fv/adt —— 纯值聚合体 ADT 降级、char 标量域、.jni/.jn 结构体合并与 x16 守卫（FVM-3a）
//
// 仅依赖 core/ast.ts、frontend/span.ts、sema/{type_names,type_subst,impl_providers}.ts、fv/{types,vir}.ts，
// 零模块级可变状态（E37 / E43 第 9 条合规）。
// ============================================================================

import {
  type Attribute,
  type EnumDecl,
  type Expr,
  type FieldDecl,
  type InvariantBlock,
  type InvariantClause,
  type ModuleFile,
  type StructDecl,
  type TraitDecl,
  type TypeAliasDecl,
  type TypeExpr,
  type TypeName,
  type TypeParam,
  type Visibility,
  declKeyOf,
  lastTypeArgs,
  moduleKeyOf,
} from "../core/ast.ts";
import type { SourceSpan } from "../frontend/span.ts";
import { declKeyOfDecl, modKeyIn, nomName, unameOfKey } from "../sema/type_names.ts";
import {
  expandAliasWithMap,
  mergeTraitDeclContracts,
  substTypeParamsStatic,
} from "../sema/type_subst.ts";
import {
  type ImplProviderTable,
  settleImplProvidersFromFiles,
  typeTreeContainsUserEq,
} from "../sema/impl_providers.ts";
import type { FvErrorCode, VerifyLevel } from "./types.ts";
import {
  type IntWidth,
  VIEW_SLICE_ADT_ID,
  VIEW_SLICE_CTOR,
  VIEW_SLICE_LEN_SEL,
  VIEW_SLICE_OFF_SEL,
  type VirAdtCtor,
  type VirAdtDef,
  type VirAdtField,
  type VirEnumType,
  type VirEnumVariantType,
  type VirExpr,
  type VirIntType,
  type VirOptionType,
  type VirStructType,
  type VirTupleType,
  type VirType,
  intTypeBounds,
} from "./vir.ts";

// ============================================================================
// 失败关闭异常类型（fv/ 内部控制流，不对外泄漏未捕获异常）
// ============================================================================

export class FvLowerError extends Error {
  readonly code: FvErrorCode;
  readonly span: SourceSpan;

  constructor(code: FvErrorCode, message: string, span: SourceSpan) {
    super(message);
    this.code = code;
    this.span = span;
  }
}

// ============================================================================
// 属性与字面量纯函数辅助
// ============================================================================

const VALID_LEVELS: ReadonlySet<string> = new Set(["panic_free", "contracts", "full"]);

export function unquoteStringLiteral(raw: string): string {
  if (raw.length >= 2 && raw.startsWith("\"") && raw.endsWith("\"")) {
    try {
      return JSON.parse(raw) as string;
    } catch {
      return raw.slice(1, -1);
    }
  }
  return raw;
}

export function findAttr(attrs: readonly Attribute[] | undefined, name: string): Attribute | undefined {
  return attrs?.find((a) => a.name === name);
}

export function parseVerifyLevelAttr(attr: Attribute): VerifyLevel | null {
  if (attr.args.length === 0) return "contracts";
  const arg0 = attr.args[0]!;
  if (arg0.kind !== "string") return null;
  const v = unquoteStringLiteral(arg0.text);
  return VALID_LEVELS.has(v) ? (v as VerifyLevel) : null;
}

export function parseTrustedReason(attr: Attribute): string | null {
  if (attr.args.length !== 1) return null;
  const arg0 = attr.args[0]!;
  if (arg0.kind !== "string") return null;
  const reason = unquoteStringLiteral(arg0.text).trim();
  return reason.length > 0 ? reason : null;
}

export function maxVerifyLevel(a: VerifyLevel, b: VerifyLevel): VerifyLevel {
  const rank = (l: VerifyLevel): number => (l === "panic_free" ? 0 : l === "contracts" ? 1 : 2);
  return rank(a) >= rank(b) ? a : b;
}

/** 整型字面量解析（支持下划线与标量后缀如 100i8 / 15u32 / 0xff_u64） */
export function parseJennyIntLiteral(raw: string): bigint | null {
  const noSuffix = raw.replace(/(?:i8|i16|i32|i64|i128|isize|u8|u16|u32|u64|u128|usize)$/, "");
  const clean = noSuffix.replace(/_/g, "");
  if (clean.length === 0) return null;
  try {
    return BigInt(clean);
  } catch {
    return null;
  }
}

export function isValidUnicodeScalar(cp: number): boolean {
  return Number.isInteger(cp) && ((cp >= 0 && cp <= 0xd7ff) || (cp >= 0xe000 && cp <= 0x10ffff));
}

/** Jenny 字符字面量解码为 Unicode 标量码点（对齐 lexer.ts:321-339 与 R02 §1.3 第 9 条） */
export function parseJennyCharLiteral(raw: string): number | null {
  if (raw.length < 3 || !raw.startsWith("'") || !raw.endsWith("'")) return null;
  const inner = raw.slice(1, -1);
  if (inner.length === 0) return null;
  let cp: number;
  if (!inner.startsWith("\\")) {
    const first = inner.codePointAt(0);
    if (first === undefined) return null;
    const expectedLen = first > 0xffff ? 2 : 1;
    if (inner.length !== expectedLen) return null;
    cp = first;
  } else if (inner === "\\n") {
    cp = 0x0a;
  } else if (inner === "\\r") {
    cp = 0x0d;
  } else if (inner === "\\t") {
    cp = 0x09;
  } else if (inner === "\\0") {
    cp = 0x00;
  } else if (inner === "\\'") {
    cp = 0x27;
  } else if (inner === '\\"') {
    cp = 0x22;
  } else if (inner === "\\\\") {
    cp = 0x5c;
  } else if (inner.startsWith("\\u{") && inner.endsWith("}")) {
    const hex = inner.slice(3, -1);
    if (!/^[0-9a-fA-F]{1,6}$/.test(hex)) return null;
    cp = Number.parseInt(hex, 16);
  } else {
    return null;
  }
  return isValidUnicodeScalar(cp) ? cp : null;
}

// ============================================================================
// 程序级类型索引（合并 .jni/.jn 的 struct / enum / type alias / trait）
// ============================================================================

export interface MergedFieldInfo {
  readonly name: string;
  readonly vis: Visibility | null;
  readonly type: TypeExpr;
  readonly defaultExpr: Expr | null;
  readonly span: SourceSpan;
}

export interface MergedInvariantItem {
  readonly expr: Expr;
  readonly span: SourceSpan;
}

export interface MergedStructInfo {
  readonly declKey: string;
  readonly moduleKey: string;
  readonly name: string;
  readonly vis: Visibility | null;
  readonly typeParams: readonly TypeParam[];
  readonly verifyAttr: Attribute | undefined;
  readonly verifyLevel: VerifyLevel | null;
  readonly fields: readonly MergedFieldInfo[];
  readonly invariants: readonly MergedInvariantItem[];
  readonly hasDelegate: boolean;
  readonly span: SourceSpan;
}

export interface MergedEnumInfo {
  readonly declKey: string;
  readonly moduleKey: string;
  readonly name: string;
  readonly vis: Visibility | null;
  readonly typeParams: readonly TypeParam[];
  readonly decl: EnumDecl;
  readonly span: SourceSpan;
}

export interface ProgramTypeIndex {
  readonly structsByKey: ReadonlyMap<string, MergedStructInfo>;
  readonly structsByUname: ReadonlyMap<string, MergedStructInfo>;
  readonly enumsByKey: ReadonlyMap<string, MergedEnumInfo>;
  readonly enumsByUname: ReadonlyMap<string, MergedEnumInfo>;
  readonly typeAliases: ReadonlyMap<string, TypeAliasDecl>;
  readonly traitsByKey: ReadonlyMap<string, TraitDecl>;
  /** R2p：统一只读提供者解析表（含全部 Eq / @operator("==") / trait 默认体与 P4 固有覆盖，以及 reported 失败关闭防线） */
  readonly providerTable: ImplProviderTable;
}

function extractStructInvariants(decl: StructDecl): readonly MergedInvariantItem[] {
  const out: MergedInvariantItem[] = [];
  for (const m of decl.members) {
    if (m.kind === "InvariantClause") {
      out.push({ expr: (m as InvariantClause).expr, span: m.span });
    } else if (m.kind === "InvariantBlock") {
      for (const e of (m as InvariantBlock).exprs) {
        out.push({ expr: e, span: e.span });
      }
    }
  }
  return out;
}

function extractStructFields(decl: StructDecl): readonly FieldDecl[] {
  return decl.members.filter((m): m is FieldDecl => m.kind === "FieldDecl");
}

function hasDelegateMember(decl: StructDecl): boolean {
  return decl.members.some((m) => m.kind === "DelegateClause");
}

function mergeStructDecls(
  modKey: string,
  bpDecl: StructDecl | null,
  implDecl: StructDecl | null,
): MergedStructInfo {
  const primary = bpDecl ?? implDecl!;
  const declKey = declKeyOf(modKey, primary.name);
  const bpFields = bpDecl !== null ? extractStructFields(bpDecl) : [];
  const implFields = implDecl !== null ? extractStructFields(implDecl) : [];
  const bpFieldMap = new Map<string, FieldDecl>();
  for (const f of bpFields) bpFieldMap.set(f.name, f);

  const baseFields = bpFields.length > 0 ? bpFields : implFields;
  const implFieldMap = new Map<string, FieldDecl>();
  for (const f of implFields) implFieldMap.set(f.name, f);

  const fields: MergedFieldInfo[] = baseFields.map((f) => {
    const bpF = bpFieldMap.get(f.name);
    const implF = implFieldMap.get(f.name);
    return {
      name: f.name,
      vis: bpF?.vis ?? implF?.vis ?? null,
      type: bpF?.type ?? implF?.type ?? f.type,
      defaultExpr: bpF?.default ?? implF?.default ?? null,
      span: f.span,
    };
  });

  const bpInvs = bpDecl !== null ? extractStructInvariants(bpDecl) : [];
  const implInvs = implDecl !== null ? extractStructInvariants(implDecl) : [];
  const invariants = bpInvs.length > 0 ? bpInvs : implInvs;

  const verifyAttr = findAttr(bpDecl?.attrs, "verify") ?? findAttr(implDecl?.attrs, "verify");
  const verifyLevel = verifyAttr !== undefined ? parseVerifyLevelAttr(verifyAttr) : null;

  return {
    declKey,
    moduleKey: modKey,
    name: primary.name,
    vis: bpDecl?.vis ?? implDecl?.vis ?? null,
    typeParams: primary.typeParams,
    verifyAttr,
    verifyLevel,
    fields,
    invariants,
    hasDelegate: (bpDecl !== null && hasDelegateMember(bpDecl)) || (implDecl !== null && hasDelegateMember(implDecl)),
    span: primary.span,
  };
}

/** 按 DeclKey 合并全程序 `.jni` 与 `.jn` 的 struct / enum / type alias / trait */
export function buildProgramTypeIndex(
  coreFiles: readonly ModuleFile[],
  blueprintFiles: readonly ModuleFile[],
  precomputedProviderTable?: ImplProviderTable,
  targetPtrBytes: 4 | 8 = 8,
): ProgramTypeIndex {
  const bpSet = new Set<ModuleFile>(blueprintFiles);
  const headKey = coreFiles[0] !== undefined ? moduleKeyOf(coreFiles[0]) : "<main>";

  const bpStructs = new Map<string, { readonly modKey: string; readonly decl: StructDecl }>();
  const implStructs = new Map<string, { readonly modKey: string; readonly decl: StructDecl }>();
  const bpEnums = new Map<string, { readonly modKey: string; readonly decl: EnumDecl }>();
  const implEnums = new Map<string, { readonly modKey: string; readonly decl: EnumDecl }>();
  const typeAliases = new Map<string, TypeAliasDecl>();
  const traitsByKey = new Map<string, TraitDecl>();

  // 先扫描蓝图文件再扫描实现文件，去重并集覆盖 blueprintFiles + coreFiles（含全部被导入模块的 .jni 与 .jn，设计卡 §14.3 / R5）
  const orderedFiles: ModuleFile[] = [];
  const seenFiles = new Set<ModuleFile>();
  for (const f of [...blueprintFiles, ...coreFiles.filter((x) => bpSet.has(x)), ...coreFiles.filter((x) => !bpSet.has(x))]) {
    if (seenFiles.has(f)) continue;
    seenFiles.add(f);
    orderedFiles.push(f);
  }

  for (const f of orderedFiles) {
    const mk = modKeyIn(f, headKey);
    const isBp = bpSet.has(f);
    for (const it of f.items) {
      if (it.kind === "StructDecl") {
        const dk = declKeyOf(mk, it.name);
        if (isBp) bpStructs.set(dk, { modKey: mk, decl: it });
        else implStructs.set(dk, { modKey: mk, decl: it });
      } else if (it.kind === "EnumDecl") {
        const dk = declKeyOf(mk, it.name);
        if (isBp) bpEnums.set(dk, { modKey: mk, decl: it });
        else implEnums.set(dk, { modKey: mk, decl: it });
      } else if (it.kind === "TypeAliasDecl") {
        const dk = declKeyOfDecl(mk, it.name);
        const un = unameOfKey(dk);
        if (!typeAliases.has(un)) typeAliases.set(un, it);
        if (!typeAliases.has(dk)) typeAliases.set(dk, it);
      } else if (it.kind === "TraitDecl") {
        const dk = declKeyOfDecl(mk, it.name);
        const un = unameOfKey(dk);
        const merged = mergeTraitDeclContracts(traitsByKey.get(un), it);
        traitsByKey.set(un, merged);
        traitsByKey.set(dk, merged);
      }
    }
  }

  const structsByKey = new Map<string, MergedStructInfo>();
  const structsByUname = new Map<string, MergedStructInfo>();
  const allStructKeys = new Set<string>([...bpStructs.keys(), ...implStructs.keys()]);
  for (const dk of allStructKeys) {
    const bp = bpStructs.get(dk);
    const im = implStructs.get(dk);
    const mk = bp?.modKey ?? im!.modKey;
    const merged = mergeStructDecls(mk, bp?.decl ?? null, im?.decl ?? null);
    structsByKey.set(dk, merged);
    structsByUname.set(unameOfKey(dk), merged);
  }

  const enumsByKey = new Map<string, MergedEnumInfo>();
  const enumsByUname = new Map<string, MergedEnumInfo>();
  const allEnumKeys = new Set<string>([...bpEnums.keys(), ...implEnums.keys()]);
  for (const dk of allEnumKeys) {
    const bp = bpEnums.get(dk);
    const im = implEnums.get(dk);
    const primary = bp?.decl ?? im!.decl;
    const mk = bp?.modKey ?? im!.modKey;
    const info: MergedEnumInfo = {
      declKey: dk,
      moduleKey: mk,
      name: primary.name,
      vis: bp?.decl.vis ?? im?.decl.vis ?? null,
      typeParams: primary.typeParams,
      decl: primary,
      span: primary.span,
    };
    enumsByKey.set(dk, info);
    enumsByUname.set(unameOfKey(dk), info);
  }

  const providerTable =
    precomputedProviderTable ??
    settleImplProvidersFromFiles(orderedFiles, { targetPtrBytes });

  return {
    structsByKey,
    structsByUname,
    enumsByKey,
    enumsByUname,
    typeAliases,
    traitsByKey,
    providerTable,
  };
}

/** x16 全字段私有硬检查（第 0 步确认项 1：同时拦截 pub 与 pkg 字段） */
export function findNonPrivateStructField(info: MergedStructInfo): MergedFieldInfo | null {
  for (const f of info.fields) {
    if (f.vis !== null) return f;
  }
  return null;
}

export function assertStructAllPrivateFields(info: MergedStructInfo, span?: SourceSpan): void {
  const bad = findNonPrivateStructField(info);
  if (bad !== null) {
    throw new FvLowerError(
      "FV_UNSUPPORTED_CONSTRUCT",
      `Phase 1 要求 @verify 或携带 invariant 的结构体 \`${info.name}\` 全部字段私有，检测到非私有字段 \`${bad.vis} ${bad.name}\`（封堵 x16）`,
      span ?? bad.span,
    );
  }
}

// ============================================================================
// 纯值类型降级与 ADT 定义注册（每个被验证函数持有独立实例，零全局状态）
// ============================================================================

const FIXED_INT_SPECS: Readonly<Record<string, { readonly signed: boolean; readonly bits: IntWidth }>> = {
  i8: { signed: true, bits: 8 },
  i16: { signed: true, bits: 16 },
  i32: { signed: true, bits: 32 },
  i64: { signed: true, bits: 64 },
  u8: { signed: false, bits: 8 },
  u16: { signed: false, bits: 16 },
  u32: { signed: false, bits: 32 },
  u64: { signed: false, bits: 64 },
};

export const ORDERING_ADT_ID = "E_builtin_Ordering";

export interface AdtLoweringState {
  readonly targetBits: 32 | 64;
  readonly typeIndex: ProgramTypeIndex;
  readonly defs: Map<string, VirAdtDef>;
  /** 结构体 VirType.id -> 实例化参数映射（供泛型 struct invariant 降级使用） */
  readonly structInstances: Map<
    string,
    { readonly info: MergedStructInfo; readonly typeArgs: readonly TypeExpr[] }
  >;
  readonly visiting: Set<string>;
  /** 当前泛型函数可见的不透明类型形参集合（如 T -> Elem_T） */
  readonly opaqueTypeParams: ReadonlySet<string>;
  /** 引用的不透明类型形参名（供 smt_emit 发射 declare-sort Elem_T 0） */
  readonly usedOpaqueParams: Set<string>;
  /** 可选编译期常量求值器（用于 [N]T 数组长度 N 常量求值） */
  readonly evalConstBigInt?: (e: Expr) => bigint | null;
  /** 可选泛型形参代换栈（内联/模块化调用泛型被调方时实时替换形参类型） */
  typeParamSubst: ReadonlyMap<string, TypeExpr> | null;
}

export function createAdtLoweringState(
  targetBits: 32 | 64,
  typeIndex: ProgramTypeIndex,
  opts: {
    readonly opaqueTypeParams?: ReadonlySet<string>;
    readonly evalConstBigInt?: (e: Expr) => bigint | null;
  } = {},
): AdtLoweringState {
  return {
    targetBits,
    typeIndex,
    defs: new Map(),
    structInstances: new Map(),
    visiting: new Set(),
    opaqueTypeParams: opts.opaqueTypeParams ?? new Set(),
    usedOpaqueParams: new Set(),
    ...(opts.evalConstBigInt !== undefined ? { evalConstBigInt: opts.evalConstBigInt } : {}),
    typeParamSubst: null,
  };
}

export function registerViewSliceAdt(state: AdtLoweringState): void {
  if (state.defs.has(VIEW_SLICE_ADT_ID)) return;
  const isizeTy: VirIntType = { kind: "int", signed: true, bits: state.targetBits, isPlatform: true };
  state.defs.set(VIEW_SLICE_ADT_ID, {
    id: VIEW_SLICE_ADT_ID,
    kind: "struct",
    displayName: "ViewSlice",
    ctors: [
      {
        ctorName: VIEW_SLICE_CTOR,
        variantName: "ViewSlice",
        fields: [
          { selectorName: VIEW_SLICE_OFF_SEL, fieldName: "off", ty: isizeTy },
          { selectorName: VIEW_SLICE_LEN_SEL, fieldName: "len", ty: isizeTy },
        ],
      },
    ],
    deps: [],
  });
}

export function registerOrderingAdt(state: AdtLoweringState): VirEnumType {
  if (!state.defs.has(ORDERING_ADT_ID)) {
    const names = ["Less", "Equal", "Greater"] as const;
    const ctors: VirAdtCtor[] = names.map((v) => ({
      ctorName: enumVariantAdtIds(ORDERING_ADT_ID, v).ctorName,
      variantName: v,
      fields: [],
    }));
    state.defs.set(ORDERING_ADT_ID, {
      id: ORDERING_ADT_ID,
      kind: "enum",
      displayName: "Ordering",
      ctors,
      deps: [],
    });
  }
  return {
    kind: "enum",
    id: ORDERING_ADT_ID,
    declKey: "<builtin>:Ordering",
    displayName: "Ordering",
    variants: [
      { name: "Less", fieldNames: [], payload: [] },
      { name: "Equal", fieldNames: [], payload: [] },
      { name: "Greater", fieldNames: [], payload: [] },
    ],
  };
}

export function sanitizeSmtIdent(raw: string): string {
  return raw.replace(/[^A-Za-z0-9_]/g, "_");
}

export function mangleVirTypeKey(ty: VirType): string {
  switch (ty.kind) {
    case "int":
      return `${ty.signed ? "i" : "u"}${ty.bits}`;
    case "math_int":
      return `math_i${ty.bvBits}`;
    case "bool":
      return "bool";
    case "char":
      return "char";
    case "unit":
      return "unit";
    case "never":
      return "never";
    case "option":
      return ty.id ?? `Opt_${mangleVirTypeKey(ty.inner)}`;
    case "tuple":
      return ty.id ?? `Tup_${ty.items.map(mangleVirTypeKey).join("_")}`;
    case "struct":
    case "enum":
      return ty.id;
    case "slice":
      // ViewSlice ADT 在 SMT 中不区分 mut/elem 维度（统一为 (off, len)），但 option/tuple 的 ADT id 须含元素区分避免冲突
      return `Slice_${ty.mutable ? "mut_" : ""}${mangleVirTypeKey(ty.elem)}`;
    case "array":
      return `Arr${ty.len}_${mangleVirTypeKey(ty.elem)}`;
    case "array_storage":
      return `ArrStore_${mangleVirTypeKey(ty.elem)}`;
    case "opaque_param":
      return `Param_${sanitizeSmtIdent(ty.name)}`;
  }
}

export function optionAdtIds(inner: VirType): {
  readonly adtId: string;
  readonly noneCtor: string;
  readonly someCtor: string;
  readonly valSel: string;
} {
  const adtId = `Opt_${mangleVirTypeKey(inner)}`;
  return {
    adtId,
    noneCtor: `none_${adtId}`,
    someCtor: `some_${adtId}`,
    valSel: `val_${adtId}`,
  };
}

export function tupleAdtIds(items: readonly VirType[]): {
  readonly adtId: string;
  readonly ctorName: string;
  readonly selName: (idx: number) => string;
} {
  const adtId = `Tup_${items.length}_${items.map(mangleVirTypeKey).join("_")}`;
  return {
    adtId,
    ctorName: `mk_${adtId}`,
    selName: (idx: number) => `p${idx}_${adtId}`,
  };
}

export function structAdtIds(adtId: string): {
  readonly ctorName: string;
  readonly fieldSel: (fieldName: string) => string;
} {
  return {
    ctorName: `mk_${adtId}`,
    fieldSel: (fieldName: string) => `fld_${adtId}_${sanitizeSmtIdent(fieldName)}`,
  };
}

export function enumVariantAdtIds(adtId: string, variantName: string): {
  readonly ctorName: string;
  readonly payloadSel: (fieldOrIdx: string | number) => string;
} {
  const vClean = sanitizeSmtIdent(variantName);
  return {
    ctorName: `ctor_${adtId}_${vClean}`,
    payloadSel: (fieldOrIdx: string | number) =>
      `sel_${adtId}_${vClean}_${typeof fieldOrIdx === "number" ? String(fieldOrIdx) : sanitizeSmtIdent(fieldOrIdx)}`,
  };
}

function directAdtDepOf(ty: VirType): string | null {
  if (ty.kind === "struct" || ty.kind === "enum") return ty.id;
  if (ty.kind === "slice") return VIEW_SLICE_ADT_ID;
  if (ty.kind === "option") return ty.id ?? optionAdtIds(ty.inner).adtId;
  if (ty.kind === "tuple") return ty.id ?? tupleAdtIds(ty.items).adtId;
  return null;
}

export function virTypeContainsView(ty: VirType): boolean {
  switch (ty.kind) {
    case "slice":
      return true;
    case "tuple":
      return ty.items.some(virTypeContainsView);
    case "option":
      return virTypeContainsView(ty.inner);
    case "struct":
      return ty.fields.some((f) => virTypeContainsView(f.ty));
    case "enum":
      return ty.variants.some((v) => v.payload.some(virTypeContainsView));
    case "array":
    case "array_storage":
      return virTypeContainsView(ty.elem);
    default:
      return false;
  }
}

export function virTypeContainsArray(ty: VirType): boolean {
  switch (ty.kind) {
    case "array":
    case "array_storage":
      return true;
    case "slice":
      return virTypeContainsArray(ty.elem);
    case "tuple":
      return ty.items.some(virTypeContainsArray);
    case "option":
      return virTypeContainsArray(ty.inner);
    case "struct":
      return ty.fields.some((f) => virTypeContainsArray(f.ty));
    case "enum":
      return ty.variants.some((v) => v.payload.some(virTypeContainsArray));
    default:
      return false;
  }
}

export function virTypeContainsOpaqueParam(ty: VirType): boolean {
  switch (ty.kind) {
    case "opaque_param":
      return true;
    case "slice":
    case "array":
    case "array_storage":
      return virTypeContainsOpaqueParam(ty.elem);
    case "tuple":
      return ty.items.some(virTypeContainsOpaqueParam);
    case "option":
      return virTypeContainsOpaqueParam(ty.inner);
    case "struct":
      return ty.fields.some((f) => virTypeContainsOpaqueParam(f.ty));
    case "enum":
      return ty.variants.some((v) => v.payload.some(virTypeContainsOpaqueParam));
    default:
      return false;
  }
}

export function applyTypeParamSubstMap(t: TypeExpr, subst: ReadonlyMap<string, TypeExpr> | null): TypeExpr {
  if (subst === null || subst.size === 0) return t;
  switch (t.kind) {
    case "TypeName": {
      if (t.declKey === undefined && t.path.length === 1 && !t.segArgs.some((a) => a.length > 0)) {
        const hit = subst.get(t.path[0]!);
        if (hit !== undefined) return hit;
      }
      let changed = false;
      const segArgs = t.segArgs.map((sa) =>
        sa.map((a) => {
          const r = applyTypeParamSubstMap(a, subst);
          if (r !== a) changed = true;
          return r;
        }),
      );
      return changed ? { ...t, segArgs } : t;
    }
    case "TypeNullable": {
      const inner = applyTypeParamSubstMap(t.inner, subst);
      return inner === t.inner ? t : { ...t, inner };
    }
    case "TypeTuple": {
      let changed = false;
      const items = t.items.map((x) => {
        const r = applyTypeParamSubstMap(x, subst);
        if (r !== x) changed = true;
        return r;
      });
      return changed ? { ...t, items } : t;
    }
    case "TypeSlice": {
      const elem = applyTypeParamSubstMap(t.elem, subst);
      return elem === t.elem ? t : { ...t, elem };
    }
    case "TypeArray": {
      const elem = applyTypeParamSubstMap(t.elem, subst);
      return elem === t.elem ? t : { ...t, elem };
    }
    default:
      return t;
  }
}

function replaceSelfType(t: TypeExpr, selfType: TypeExpr | null): TypeExpr {
  if (selfType === null) return t;
  switch (t.kind) {
    case "TypeName": {
      if (t.declKey === undefined && t.path.length === 1 && t.path[0] === "Self") {
        return selfType;
      }
      let changed = false;
      const segArgs = t.segArgs.map((sa) =>
        sa.map((a) => {
          const r = replaceSelfType(a, selfType);
          if (r !== a) changed = true;
          return r;
        }),
      );
      return changed ? { ...t, segArgs } : t;
    }
    case "TypeNullable": {
      const inner = replaceSelfType(t.inner, selfType);
      return inner === t.inner ? t : { ...t, inner };
    }
    case "TypeTuple": {
      let changed = false;
      const items = t.items.map((x) => {
        const r = replaceSelfType(x, selfType);
        if (r !== x) changed = true;
        return r;
      });
      return changed ? { ...t, items } : t;
    }
    case "TypeSlice": {
      const elem = replaceSelfType(t.elem, selfType);
      return elem === t.elem ? t : { ...t, elem };
    }
    case "TypeArray": {
      const elem = replaceSelfType(t.elem, selfType);
      return elem === t.elem ? t : { ...t, elem };
    }
    default:
      return t;
  }
}

function resolveStructInfo(t: TypeName, index: ProgramTypeIndex): MergedStructInfo | undefined {
  if (t.declKey !== undefined) {
    return index.structsByKey.get(t.declKey) ?? index.structsByUname.get(unameOfKey(t.declKey));
  }
  return index.structsByUname.get(nomName(t));
}

function resolveEnumInfo(t: TypeName, index: ProgramTypeIndex): MergedEnumInfo | undefined {
  if (t.declKey !== undefined) {
    return index.enumsByKey.get(t.declKey) ?? index.enumsByUname.get(unameOfKey(t.declKey));
  }
  return index.enumsByUname.get(nomName(t));
}

export function registerOptionAdt(inner: VirType, state: AdtLoweringState): VirOptionType {
  const ids = optionAdtIds(inner);
  if (!state.defs.has(ids.adtId)) {
    const deps: string[] = [];
    const dep = directAdtDepOf(inner);
    if (dep !== null) deps.push(dep);
    state.defs.set(ids.adtId, {
      id: ids.adtId,
      kind: "option",
      displayName: `${mangleVirTypeKey(inner)}?`,
      ctors: [
        { ctorName: ids.noneCtor, variantName: "null", fields: [] },
        {
          ctorName: ids.someCtor,
          variantName: "some",
          fields: [{ selectorName: ids.valSel, fieldName: "value", ty: inner }],
        },
      ],
      deps,
    });
  }
  return { kind: "option", id: ids.adtId, inner };
}

export function registerTupleAdt(items: readonly VirType[], state: AdtLoweringState): VirTupleType {
  const ids = tupleAdtIds(items);
  if (!state.defs.has(ids.adtId)) {
    const deps: string[] = [];
    const fields: VirAdtField[] = [];
    for (let i = 0; i < items.length; i += 1) {
      const it = items[i]!;
      const dep = directAdtDepOf(it);
      if (dep !== null && !deps.includes(dep)) deps.push(dep);
      fields.push({ selectorName: ids.selName(i), fieldName: `p${i}`, ty: it });
    }
    state.defs.set(ids.adtId, {
      id: ids.adtId,
      kind: "tuple",
      displayName: `(${items.map(mangleVirTypeKey).join(", ")})`,
      ctors: [{ ctorName: ids.ctorName, variantName: "tuple", fields }],
      deps,
    });
  }
  return { kind: "tuple", id: ids.adtId, items };
}

/** 设计卡 FC-1 / FC-2 + 补充 FC：全 10 种 TypeExpr 穷尽降级，支持纯值 ADT、切片视图、定长数组与 Elem_T 透明泛型 */
export function lowerTypeToVir(
  rawType: TypeExpr,
  state: AdtLoweringState,
  span: SourceSpan,
  selfType: TypeExpr | null = null,
): VirType {
  const withSubst = applyTypeParamSubstMap(replaceSelfType(rawType, selfType), state.typeParamSubst);
  const t = expandAliasWithMap(withSubst, state.typeIndex.typeAliases);

  switch (t.kind) {
    case "TypeName": {
      // 1. 内建标量、内建 Ordering 与不透明泛型形参 Elem_T（无 declKey、单段、无泛型实参）
      if (t.declKey === undefined && t.path.length === 1 && !t.segArgs.some((a) => a.length > 0)) {
        const name = t.path[0]!;
        if (name === "bool") return { kind: "bool" };
        if (name === "char") return { kind: "char" };
        if (name === "void") return { kind: "unit" };
        if (name === "never") return { kind: "never" };
        if (name === "isize") return { kind: "int", signed: true, bits: state.targetBits, isPlatform: true };
        if (name === "usize") return { kind: "int", signed: false, bits: state.targetBits, isPlatform: true };
        if (name === "Ordering") return registerOrderingAdt(state);
        const fixed = FIXED_INT_SPECS[name];
        if (fixed !== undefined) {
          return { kind: "int", signed: fixed.signed, bits: fixed.bits };
        }
        if (state.opaqueTypeParams.has(name)) {
          state.usedOpaqueParams.add(name);
          return { kind: "opaque_param", name };
        }
      }

      // 2. 用户纯值 struct（含泛型实例化）
      const sInfo = resolveStructInfo(t, state.typeIndex);
      if (sInfo !== undefined) {
        if (sInfo.hasDelegate) {
          throw new FvLowerError(
            "FV_UNSUPPORTED_CONSTRUCT",
            `FVM-3a 暂不支持含 delegate 子句的结构体 \`${sInfo.name}\``,
            span,
          );
        }
        if (sInfo.verifyAttr !== undefined || sInfo.invariants.length > 0) {
          assertStructAllPrivateFields(sInfo, span);
        }
        const typeArgs = lastTypeArgs(t);
        if (sInfo.typeParams.length !== typeArgs.length) {
          throw new FvLowerError(
            "FV_UNSUPPORTED_CONSTRUCT",
            `结构体 \`${sInfo.name}\` 泛型实参数量不匹配（期望 ${sInfo.typeParams.length}，实际 ${typeArgs.length}）`,
            span,
          );
        }
        if (sInfo.typeParams.some((tp) => tp.isConst === true || tp.isPack === true)) {
          throw new FvLowerError(
            "FV_UNSUPPORTED_CONSTRUCT",
            `FVM-3a 暂不支持常量泛型或参数包结构体 \`${sInfo.name}\``,
            span,
          );
        }
        const loweredArgs = typeArgs.map((a) => lowerTypeToVir(a, state, span, selfType));
        const adtId =
          loweredArgs.length === 0
            ? `S_${sanitizeSmtIdent(sInfo.declKey)}`
            : `S_${sanitizeSmtIdent(sInfo.declKey)}__${loweredArgs.map(mangleVirTypeKey).join("_")}`;

        if (state.visiting.has(adtId)) {
          throw new FvLowerError(
            "FV_UNSUPPORTED_CONSTRUCT",
            `FVM-3a 不支持递归结构体 ADT \`${sInfo.name}\``,
            span,
          );
        }

        const existing = state.defs.get(adtId);
        if (existing !== undefined) {
          const ctor = existing.ctors[0]!;
          return {
            kind: "struct",
            id: adtId,
            declKey: sInfo.declKey,
            displayName: sInfo.name,
            fields: ctor.fields.map((f) => ({ name: f.fieldName, ty: f.ty })),
          };
        }

        state.visiting.add(adtId);
        try {
          const ids = structAdtIds(adtId);
          const deps: string[] = [];
          const virFields: { readonly name: string; readonly ty: VirType }[] = [];
          const adtFields: VirAdtField[] = [];
          for (const f of sInfo.fields) {
            const instFieldTy =
              sInfo.typeParams.length > 0
                ? substTypeParamsStatic(f.type, sInfo.typeParams, typeArgs)
                : f.type;
            const fVir = lowerTypeToVir(instFieldTy, state, f.span, null);
            if (fVir.kind === "unit" || fVir.kind === "never") {
              throw new FvLowerError(
                "FV_UNSUPPORTED_CONSTRUCT",
                `结构体 \`${sInfo.name}\` 的 ${fVir.kind === "never" ? "never" : "void"} 字段 \`${f.name}\` 暂不支持`,
                span,
              );
            }
            if (virTypeContainsView(fVir) || virTypeContainsArray(fVir)) {
              throw new FvLowerError(
                "FV_UNSUPPORTED_CONSTRUCT",
                `Phase 1 暂不支持结构体 \`${sInfo.name}\` 的字段 \`${f.name}\` 含切片视图或定长数组 [N]T`,
                span,
              );
            }
            const dep = directAdtDepOf(fVir);
            if (dep !== null && !deps.includes(dep)) deps.push(dep);
            virFields.push({ name: f.name, ty: fVir });
            adtFields.push({ selectorName: ids.fieldSel(f.name), fieldName: f.name, ty: fVir });
          }
          state.defs.set(adtId, {
            id: adtId,
            kind: "struct",
            displayName: sInfo.name,
            ctors: [{ ctorName: ids.ctorName, variantName: sInfo.name, fields: adtFields }],
            deps,
          });
          state.structInstances.set(adtId, { info: sInfo, typeArgs });
          return {
            kind: "struct",
            id: adtId,
            declKey: sInfo.declKey,
            displayName: sInfo.name,
            fields: virFields,
          };
        } finally {
          state.visiting.delete(adtId);
        }
      }

      // 3. 用户纯值 enum（含泛型实例化）
      const eInfo = resolveEnumInfo(t, state.typeIndex);
      if (eInfo !== undefined) {
        const typeArgs = lastTypeArgs(t);
        if (eInfo.typeParams.length !== typeArgs.length) {
          throw new FvLowerError(
            "FV_UNSUPPORTED_CONSTRUCT",
            `枚举 \`${eInfo.name}\` 泛型实参数量不匹配`,
            span,
          );
        }
        if (eInfo.typeParams.some((tp) => tp.isConst === true || tp.isPack === true)) {
          throw new FvLowerError(
            "FV_UNSUPPORTED_CONSTRUCT",
            `FVM-3a 暂不支持常量泛型或参数包枚举 \`${eInfo.name}\``,
            span,
          );
        }
        const loweredArgs = typeArgs.map((a) => lowerTypeToVir(a, state, span, selfType));
        const adtId =
          loweredArgs.length === 0
            ? `E_${sanitizeSmtIdent(eInfo.declKey)}`
            : `E_${sanitizeSmtIdent(eInfo.declKey)}__${loweredArgs.map(mangleVirTypeKey).join("_")}`;

        if (state.visiting.has(adtId)) {
          throw new FvLowerError(
            "FV_UNSUPPORTED_CONSTRUCT",
            `FVM-3a 不支持递归枚举 ADT \`${eInfo.name}\``,
            span,
          );
        }

        const existing = state.defs.get(adtId);
        if (existing !== undefined) {
          return {
            kind: "enum",
            id: adtId,
            declKey: eInfo.declKey,
            displayName: eInfo.name,
            variants: existing.ctors.map((c) => ({
              name: c.variantName,
              fieldNames: c.fields.map((f) => f.fieldName),
              payload: c.fields.map((f) => f.ty),
            })),
          };
        }

        state.visiting.add(adtId);
        try {
          const deps: string[] = [];
          const ctors: VirAdtCtor[] = [];
          const variants: VirEnumVariantType[] = [];
          for (const v of eInfo.decl.variants) {
            const vids = enumVariantAdtIds(adtId, v.name);
            const adtFields: VirAdtField[] = [];
            const payloadTys: VirType[] = [];
            const fieldNames: string[] = [];
            if (v.tuplePayload !== null) {
              for (let i = 0; i < v.tuplePayload.length; i += 1) {
                const rawP = v.tuplePayload[i]!;
                const instP =
                  eInfo.typeParams.length > 0
                    ? substTypeParamsStatic(rawP, eInfo.typeParams, typeArgs)
                    : rawP;
                const pVir = lowerTypeToVir(instP, state, rawP.span, null);
                if (pVir.kind === "never") {
                  throw new FvLowerError(
                    "FV_UNSUPPORTED_CONSTRUCT",
                    `Phase 1 暂不支持枚举 \`${eInfo.name}\` 变体 \`${v.name}\` 载荷含 never 类型`,
                    span,
                  );
                }
                if (virTypeContainsView(pVir) || virTypeContainsArray(pVir)) {
                  throw new FvLowerError(
                    "FV_UNSUPPORTED_CONSTRUCT",
                    `Phase 1 暂不支持枚举 \`${eInfo.name}\` 变体 \`${v.name}\` 载荷含切片视图或定长数组 [N]T`,
                    span,
                  );
                }
                const dep = directAdtDepOf(pVir);
                if (dep !== null && !deps.includes(dep)) deps.push(dep);
                payloadTys.push(pVir);
                fieldNames.push(String(i));
                adtFields.push({ selectorName: vids.payloadSel(i), fieldName: String(i), ty: pVir });
              }
            } else if (v.recordPayload !== null) {
              for (const f of v.recordPayload) {
                const instP =
                  eInfo.typeParams.length > 0
                    ? substTypeParamsStatic(f.type, eInfo.typeParams, typeArgs)
                    : f.type;
                const pVir = lowerTypeToVir(instP, state, f.span, null);
                if (pVir.kind === "never") {
                  throw new FvLowerError(
                    "FV_UNSUPPORTED_CONSTRUCT",
                    `Phase 1 暂不支持枚举 \`${eInfo.name}\` 变体 \`${v.name}\` 字段 \`${f.name}\` 含 never 类型`,
                    span,
                  );
                }
                if (virTypeContainsView(pVir) || virTypeContainsArray(pVir)) {
                  throw new FvLowerError(
                    "FV_UNSUPPORTED_CONSTRUCT",
                    `Phase 1 暂不支持枚举 \`${eInfo.name}\` 变体 \`${v.name}\` 字段 \`${f.name}\` 含切片视图或定长数组 [N]T`,
                    span,
                  );
                }
                const dep = directAdtDepOf(pVir);
                if (dep !== null && !deps.includes(dep)) deps.push(dep);
                payloadTys.push(pVir);
                fieldNames.push(f.name);
                adtFields.push({ selectorName: vids.payloadSel(f.name), fieldName: f.name, ty: pVir });
              }
            }
            ctors.push({ ctorName: vids.ctorName, variantName: v.name, fields: adtFields });
            variants.push({ name: v.name, fieldNames, payload: payloadTys });
          }
          state.defs.set(adtId, {
            id: adtId,
            kind: "enum",
            displayName: eInfo.name,
            ctors,
            deps,
          });
          return {
            kind: "enum",
            id: adtId,
            declKey: eInfo.declKey,
            displayName: eInfo.name,
            variants,
          };
        } finally {
          state.visiting.delete(adtId);
        }
      }

      throw new FvLowerError(
        "FV_UNSUPPORTED_CONSTRUCT",
        `FVM-3a 暂不支持类型 \`${t.path.join(".")}\`（仅支持定宽/平台整数、bool、char、void 与纯值 struct/enum/T?/元组）`,
        span,
      );
    }

    case "TypeNullable": {
      const inner = lowerTypeToVir(t.inner, state, span, selfType);
      if (inner.kind === "unit" || inner.kind === "never") {
        throw new FvLowerError(
          "FV_UNSUPPORTED_CONSTRUCT",
          `Phase 1 暂不支持 ${inner.kind === "never" ? "never" : "void"}?`,
          span,
        );
      }
      if (virTypeContainsArray(inner)) {
        throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "Phase 1 暂不支持可空定长数组 [N]T?（仅支持形参/局部顶层定长数组）", span);
      }
      return registerOptionAdt(inner, state);
    }

    case "TypeTuple": {
      if (t.items.length === 0) return { kind: "unit" };
      const items = t.items.map((x) => lowerTypeToVir(x, state, span, selfType));
      if (items.some((x) => x.kind === "never")) {
        throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "Phase 1 暂不支持元组内嵌 never 类型", span);
      }
      if (items.some(virTypeContainsArray)) {
        throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "Phase 1 暂不支持元组内嵌定长数组 [N]T（仅支持形参/局部顶层定长数组）", span);
      }
      return registerTupleAdt(items, state);
    }

    case "TypeSlice": {
      registerViewSliceAdt(state);
      const elem = lowerTypeToVir(t.elem, state, span, selfType);
      if (elem.kind === "unit" || elem.kind === "never") {
        throw new FvLowerError(
          "FV_UNSUPPORTED_CONSTRUCT",
          `Phase 1 暂不支持 ${elem.kind === "never" ? "never" : "void"} 元素切片`,
          span,
        );
      }
      if (virTypeContainsView(elem)) {
        throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "Phase 1 暂不支持切片元素嵌套视图（如 [][]T / []mut []T）", span);
      }
      if (virTypeContainsArray(elem)) {
        throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "Phase 1 暂不支持切片元素嵌套定长数组 [][N]T", span);
      }
      if (typeContainsInvariantStruct(elem, state.typeIndex)) {
        throw new FvLowerError(
          "FV_UNSUPPORTED_CONSTRUCT",
          "Phase 1 无量词模式暂不支持元素含 invariant 结构体的切片 []S / mut []S（无法无量词表达全元素不变式）",
          span,
        );
      }
      return { kind: "slice", elem, mutable: t.mutable === true };
    }

    case "TypeArray": {
      const elem = lowerTypeToVir(t.elem, state, span, selfType);
      if (elem.kind === "unit" || elem.kind === "never") {
        throw new FvLowerError(
          "FV_UNSUPPORTED_CONSTRUCT",
          `Phase 1 暂不支持 ${elem.kind === "never" ? "never" : "void"} 元素定长数组`,
          span,
        );
      }
      if (virTypeContainsView(elem)) {
        throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "Phase 1 暂不支持定长数组元素嵌套视图（如 [N][]T）", span);
      }
      if (virTypeContainsArray(elem)) {
        throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "Phase 1 暂不支持嵌套定长数组 [M][N]T", span);
      }
      if (typeContainsInvariantStruct(elem, state.typeIndex)) {
        throw new FvLowerError(
          "FV_UNSUPPORTED_CONSTRUCT",
          "Phase 1 无量词模式暂不支持元素含 invariant 结构体的定长数组 [N]S",
          span,
        );
      }
      let lenBig: bigint | null = null;
      if (t.lenExpr !== undefined && state.evalConstBigInt !== undefined) {
        lenBig = state.evalConstBigInt(t.lenExpr);
      }
      if (lenBig === null && t.len !== "") {
        lenBig = parseJennyIntLiteral(t.len);
      }
      const isizeMax = intTypeBounds({ kind: "int", signed: true, bits: state.targetBits, isPlatform: true })[1];
      if (lenBig === null || lenBig < 0n || lenBig > isizeMax || lenBig > BigInt(Number.MAX_SAFE_INTEGER)) {
        throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `无法求值定长数组长度 \`${t.len}\` 或长度越界`, span);
      }
      return { kind: "array", elem, len: Number(lenBig) };
    }

    case "TypeRef":
    case "TypeConstArg":
    case "TypeDyn":
    case "TypeFn":
    case "TypeResult":
      throw new FvLowerError(
        "FV_UNSUPPORTED_CONSTRUCT",
        `Phase 1 暂不支持类型构造 \`${t.kind}\`（存储域引用/dyn/函数值/错误联合留待后续切片或 Phase 2）`,
        span,
      );
  }
}

/** 对注册的 ADT 定义按依赖拓扑序排列（依赖在先、宿主在后） */
export function topoSortAdtDefs(defs: ReadonlyMap<string, VirAdtDef>): readonly VirAdtDef[] {
  const ordered: VirAdtDef[] = [];
  const visited = new Set<string>();
  const visiting = new Set<string>();

  const visit = (id: string): void => {
    if (visited.has(id)) return;
    if (visiting.has(id)) {
      throw new Error(`内部错误：ADT 拓扑排序发现环路 ${id}`);
    }
    const def = defs.get(id);
    if (def === undefined) return;
    visiting.add(id);
    for (const dep of def.deps) {
      visit(dep);
    }
    visiting.delete(id);
    visited.add(id);
    ordered.push(def);
  };

  for (const id of [...defs.keys()].sort()) {
    visit(id);
  }
  return ordered;
}

// ============================================================================
// VirType 比较、占位值与结构体字段纯函数式重建辅助
// ============================================================================

export function isVirIntType(t: VirType): t is VirIntType {
  return t.kind === "int";
}

export function sameIntType(a: VirIntType, b: VirIntType): boolean {
  return a.signed === b.signed && a.bits === b.bits;
}

export function virTypeEquals(a: VirType, b: VirType): boolean {
  if (a.kind !== b.kind) return false;
  switch (a.kind) {
    case "int":
      return sameIntType(a, b as VirIntType);
    case "math_int":
      return a.bvBits === (b as Extract<VirType, { kind: "math_int" }>).bvBits;
    case "bool":
    case "char":
    case "unit":
    case "never":
      return true;
    case "option":
      return virTypeEquals(a.inner, (b as VirOptionType).inner);
    case "tuple": {
      const bt = b as VirTupleType;
      return a.items.length === bt.items.length && a.items.every((x, i) => virTypeEquals(x, bt.items[i]!));
    }
    case "struct":
      return a.id === (b as VirStructType).id;
    case "enum":
      return a.id === (b as VirEnumType).id;
    case "slice": {
      const bs = b as Extract<VirType, { kind: "slice" }>;
      return a.mutable === bs.mutable && virTypeEquals(a.elem, bs.elem);
    }
    case "array": {
      const ba = b as Extract<VirType, { kind: "array" }>;
      return a.len === ba.len && virTypeEquals(a.elem, ba.elem);
    }
    case "array_storage": {
      const bs = b as Extract<VirType, { kind: "array_storage" }>;
      return virTypeEquals(a.elem, bs.elem);
    }
    case "opaque_param":
      return a.name === (b as Extract<VirType, { kind: "opaque_param" }>).name;
    default:
      return false;
  }
}

/** 构造任意支持 VirType 的合法占位值（用于临时声明初始化，随后由控制流分支赋值覆盖） */
export function defaultDummyExpr(ty: VirType, defs: ReadonlyMap<string, VirAdtDef>): VirExpr {
  switch (ty.kind) {
    case "bool":
    case "unit":
    case "never":
      return { kind: "bool_lit", value: false };
    case "int":
      return { kind: "int_lit", value: 0n, ty };
    case "math_int":
      return { kind: "math_int", value: 0n };
    case "char":
      return { kind: "char_lit", value: 0 };
    case "option": {
      const ids = optionAdtIds(ty.inner);
      return { kind: "adt_ctor", adtId: ids.adtId, ctorName: ids.noneCtor, args: [], ty };
    }
    case "tuple": {
      const ids = tupleAdtIds(ty.items);
      return {
        kind: "adt_ctor",
        adtId: ids.adtId,
        ctorName: ids.ctorName,
        args: ty.items.map((it) => defaultDummyExpr(it, defs)),
        ty,
      };
    }
    case "struct": {
      const ids = structAdtIds(ty.id);
      return {
        kind: "adt_ctor",
        adtId: ty.id,
        ctorName: ids.ctorName,
        args: ty.fields.map((f) => defaultDummyExpr(f.ty, defs)),
        ty,
      };
    }
    case "enum": {
      const def = defs.get(ty.id);
      const firstCtor = def?.ctors[0];
      if (firstCtor !== undefined) {
        return {
          kind: "adt_ctor",
          adtId: ty.id,
          ctorName: firstCtor.ctorName,
          args: firstCtor.fields.map((f) => defaultDummyExpr(f.ty, defs)),
          ty,
        };
      }
      return { kind: "bool_lit", value: false };
    }
    case "slice": {
      const def = defs.get(VIEW_SLICE_ADT_ID);
      const isizeTy = (def?.ctors[0]?.fields[0]?.ty ?? { kind: "int", signed: true, bits: 64, isPlatform: true }) as VirIntType;
      return {
        kind: "adt_ctor",
        adtId: VIEW_SLICE_ADT_ID,
        ctorName: VIEW_SLICE_CTOR,
        args: [
          { kind: "int_lit", value: 0n, ty: isizeTy },
          { kind: "int_lit", value: 0n, ty: isizeTy },
        ],
        ty,
      };
    }
    case "array":
    case "array_storage": {
      return {
        kind: "array_const",
        value: defaultDummyExpr(ty.elem, defs),
        elemTy: ty.elem,
        ty,
      };
    }
    case "opaque_param":
      return { kind: "opaque_dummy", name: ty.name, ty };
    default:
      return { kind: "bool_lit", value: false };
  }
}

/** 检查 VirType 是否递归包含任意携带 invariant 的结构体 */
export function typeContainsInvariantStruct(ty: VirType, typeIndex: ProgramTypeIndex): boolean {
  switch (ty.kind) {
    case "struct": {
      if (ty.declKey !== undefined) {
        const info = typeIndex.structsByKey.get(ty.declKey);
        if (info !== undefined && info.invariants.length > 0) return true;
      }
      return ty.fields.some((f) => typeContainsInvariantStruct(f.ty, typeIndex));
    }
    case "tuple":
      return ty.items.some((x) => typeContainsInvariantStruct(x, typeIndex));
    case "option":
      return typeContainsInvariantStruct(ty.inner, typeIndex);
    case "enum":
      return ty.variants.some((v) => v.payload.some((p) => typeContainsInvariantStruct(p, typeIndex)));
    default:
      return false;
  }
}

/** 检查 TypeExpr 是否在展开别名后直接或嵌套引用了目标结构体 declKey */
export function typeExprMentionsStructKey(
  rawType: TypeExpr,
  targetStructKey: string,
  typeIndex: ProgramTypeIndex,
  selfType: TypeExpr | null = null,
  seen: ReadonlySet<string> = new Set(),
): boolean {
  const t = expandAliasWithMap(replaceSelfType(rawType, selfType), typeIndex.typeAliases);
  switch (t.kind) {
    case "TypeName": {
      const sInfo = resolveStructInfo(t, typeIndex);
      if (sInfo !== undefined) {
        if (sInfo.declKey === targetStructKey) return true;
        if (!seen.has(sInfo.declKey)) {
          const nextSeen = new Set(seen);
          nextSeen.add(sInfo.declKey);
          const typeArgs = lastTypeArgs(t);
          for (const f of sInfo.fields) {
            const instF =
              sInfo.typeParams.length > 0 && sInfo.typeParams.length === typeArgs.length
                ? substTypeParamsStatic(f.type, sInfo.typeParams, typeArgs)
                : f.type;
            if (typeExprMentionsStructKey(instF, targetStructKey, typeIndex, null, nextSeen)) {
              return true;
            }
          }
        }
      }
      const eInfo = resolveEnumInfo(t, typeIndex);
      if (eInfo !== undefined && !seen.has(eInfo.declKey)) {
        const nextSeen = new Set(seen);
        nextSeen.add(eInfo.declKey);
        const typeArgs = lastTypeArgs(t);
        for (const v of eInfo.decl.variants) {
          const pTypes: TypeExpr[] = [
            ...(v.tuplePayload ?? []),
            ...(v.recordPayload?.map((f) => f.type) ?? []),
          ];
          for (const pt of pTypes) {
            const instP =
              eInfo.typeParams.length > 0 && eInfo.typeParams.length === typeArgs.length
                ? substTypeParamsStatic(pt, eInfo.typeParams, typeArgs)
                : pt;
            if (typeExprMentionsStructKey(instP, targetStructKey, typeIndex, null, nextSeen)) {
              return true;
            }
          }
        }
      }
      return t.segArgs.some((sa) =>
        sa.some((a) => typeExprMentionsStructKey(a, targetStructKey, typeIndex, selfType, seen)),
      );
    }
    case "TypeNullable":
    case "TypeRef":
      return typeExprMentionsStructKey(t.inner, targetStructKey, typeIndex, selfType, seen);
    case "TypeTuple":
      return t.items.some((x) => typeExprMentionsStructKey(x, targetStructKey, typeIndex, selfType, seen));
    case "TypeArray":
    case "TypeSlice":
      return typeExprMentionsStructKey(t.elem, targetStructKey, typeIndex, selfType, seen);
    case "TypeResult":
      return typeExprMentionsStructKey(t.ok, targetStructKey, typeIndex, selfType, seen);
    default:
      return false;
  }
}

/** 构造纯函数式结构体字段更新表达式（保留兄弟字段、仅替换指定字段） */
export function buildStructFieldUpdate(
  structExpr: VirExpr,
  structTy: VirStructType,
  fieldName: string,
  newValue: VirExpr,
  span: SourceSpan,
): VirExpr {
  const ids = structAdtIds(structTy.id);
  let found = false;
  const args: VirExpr[] = structTy.fields.map((f) => {
    if (f.name === fieldName) {
      found = true;
      return newValue;
    }
    return {
      kind: "adt_field",
      adtId: structTy.id,
      selectorName: ids.fieldSel(f.name),
      target: structExpr,
      ty: f.ty,
    };
  });
  if (!found) {
    throw new FvLowerError(
      "FV_UNSUPPORTED_CONSTRUCT",
      `结构体 \`${structTy.displayName ?? structTy.id}\` 不存在字段 \`${fieldName}\``,
      span,
    );
  }
  return {
    kind: "adt_ctor",
    adtId: structTy.id,
    ctorName: ids.ctorName,
    args,
    ty: structTy,
  };
}

/** R2p：经统一只读提供者表递归检查聚合体全部分量是否命中用户 Eq（设计卡 §14.3；含 reported 失败关闭） */
export function typeHasConservativeUserEq(
  rawTy: TypeExpr,
  typeIndex: ProgramTypeIndex,
  selfType: TypeExpr | null,
): boolean {
  return typeTreeContainsUserEq(
    typeIndex.providerTable,
    rawTy,
    {
      resolveStruct: (t) => resolveStructInfo(t, typeIndex),
      resolveEnum: (t) => resolveEnumInfo(t, typeIndex),
    },
    selfType,
  );
}
