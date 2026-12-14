// ============================================================================
// fv/vir —— 验证中间表示（VIR）不可变数据结构定义（FVM-2/3a；设计文档 §3.2 + MC1/MC3）
//
// 仅依赖 frontend/span.ts 与 fv/types.ts（纯类型导入），零模块级可变状态（E37 / E43 第 9 条）。
// 提前保留 RootId / VirRootStorage / VirViewDesc，供 FVM-3b 视图别名描述符无缝扩展。
// ============================================================================

import type { SourceSpan } from "../frontend/span.ts";
import type { GoalKind, InlineRecord, TcbEntry, VerifyLevel } from "./types.ts";

export type IntWidth = 8 | 16 | 32 | 64;

/** 底层唯一序列根标识（切片形参 / [N]T 局部数组，FVM-3b 视图别名描述符） */
export type RootId = string;

export const VIEW_SLICE_ADT_ID = "ViewSlice";
export const VIEW_SLICE_CTOR = "mk_ViewSlice";
export const VIEW_SLICE_OFF_SEL = "view_off";
export const VIEW_SLICE_LEN_SEL = "view_len";

export interface VirRootStorage {
  readonly root: RootId;
  readonly elem: VirType;
  readonly lenVar: string;
  readonly elemsVar: string;
  /** 定长数组 [N]T 的编译期常量长度；动态切片为 undefined */
  readonly fixedLen?: number;
  /** 是否为函数入参的底层根存储（仅入参根长度允许作为顶层静态边界约束，严守 F3） */
  readonly isParam?: boolean;
  /** 入参源码名（供反例解码渲染 `s.len()`） */
  readonly paramSourceName?: string;
}

export interface VirViewDesc {
  readonly root: RootId;
  readonly off: VirExpr;
  readonly len: VirExpr;
}

/** 静态视图根溯源树（与运行时 ViewSlice(off, len) 正交，保证跨根合并失败关闭） */
export type ViewRootTree =
  | { readonly kind: "none" }
  | { readonly kind: "slice"; readonly root: RootId }
  | { readonly kind: "tuple"; readonly items: readonly ViewRootTree[] }
  | { readonly kind: "option"; readonly inner: ViewRootTree }
  | { readonly kind: "option_none" };

/** 零公理未解释函数声明（供 Elem_T 上 Eq/Clone/Ord/Hash 协议 Trait 方法使用） */
export interface VirUfDecl {
  readonly name: string;
  readonly argTys: readonly VirType[];
  readonly retTy: VirType;
}

export type VirBitOpKind =
  | "rotl"
  | "rotr"
  | "clz"
  | "ctz"
  | "clo"
  | "cto"
  | "popcnt"
  | "widening_mul_lo"
  | "widening_mul_hi";

export interface VirIntType {
  readonly kind: "int";
  readonly signed: boolean;
  readonly bits: IntWidth;
  readonly isPlatform?: boolean;
}

export interface VirCharType {
  readonly kind: "char";
}

export interface VirStructType {
  readonly kind: "struct";
  readonly id: string;
  readonly declKey?: string;
  readonly displayName?: string;
  readonly fields: readonly { readonly name: string; readonly ty: VirType }[];
}

export interface VirEnumVariantType {
  readonly name: string;
  readonly fieldNames?: readonly string[];
  readonly payload: readonly VirType[];
}

export interface VirEnumType {
  readonly kind: "enum";
  readonly id: string;
  readonly declKey?: string;
  readonly displayName?: string;
  readonly variants: readonly VirEnumVariantType[];
}

export interface VirOptionType {
  readonly kind: "option";
  readonly id?: string;
  readonly inner: VirType;
}

export interface VirTupleType {
  readonly kind: "tuple";
  readonly id?: string;
  readonly items: readonly VirType[];
}

export type VirType =
  | VirIntType
  | { readonly kind: "bool" }
  | VirCharType
  | { readonly kind: "unit" }
  | { readonly kind: "slice"; readonly elem: VirType; readonly mutable: boolean }
  | { readonly kind: "array"; readonly elem: VirType; readonly len: number }
  | { readonly kind: "array_storage"; readonly elem: VirType }
  | VirTupleType
  | VirOptionType
  | VirStructType
  | VirEnumType
  | { readonly kind: "opaque_param"; readonly name: string };

// ============================================================================
// SMT-LIB2 `declare-datatype` 聚合体定义描述（由 adt.ts 收集、smt_emit.ts 拓扑发射）
// ============================================================================

export interface VirAdtField {
  readonly selectorName: string;
  readonly fieldName: string;
  readonly ty: VirType;
}

export interface VirAdtCtor {
  readonly ctorName: string;
  readonly variantName: string;
  readonly fields: readonly VirAdtField[];
}

export interface VirAdtDef {
  readonly id: string;
  readonly kind: "struct" | "enum" | "option" | "tuple";
  readonly displayName: string;
  readonly ctors: readonly VirAdtCtor[];
  readonly deps: readonly string[];
}

/** 整型最小/最大值精确边界（bigint） */
export function intTypeBounds(ty: VirIntType): readonly [bigint, bigint] {
  const bits = BigInt(ty.bits);
  if (ty.signed) {
    const hi = (1n << (bits - 1n)) - 1n;
    return [-(hi + 1n), hi];
  }
  return [0n, (1n << bits) - 1n];
}

export function intTypeLabel(ty: VirIntType): string {
  if (ty.isPlatform) return ty.signed ? "isize" : "usize";
  return `${ty.signed ? "i" : "u"}${ty.bits}`;
}

export type VirUnaryOp = "!" | "-" | "~";

export type VirBinaryOp =
  | "+"
  | "-"
  | "*"
  | "/"
  | "%"
  | "<<"
  | ">>"
  | "&"
  | "|"
  | "^"
  | "=="
  | "!="
  | "<"
  | "<="
  | ">"
  | ">="
  | "&&"
  | "||";

/**
 * 无副作用纯 VIR 表达式（短路求值与隐式检查目标在降级/循环剪切阶段拆成显式语句/分支）。
 */
export type VirExpr =
  | { readonly kind: "int_lit"; readonly value: bigint; readonly ty: VirIntType }
  | { readonly kind: "math_int"; readonly value: bigint }
  | { readonly kind: "bool_lit"; readonly value: boolean }
  | { readonly kind: "char_lit"; readonly value: number }
  | { readonly kind: "var"; readonly name: string; readonly ty: VirType }
  | { readonly kind: "unary"; readonly op: VirUnaryOp; readonly operand: VirExpr; readonly ty: VirType }
  | { readonly kind: "binary"; readonly op: VirBinaryOp; readonly left: VirExpr; readonly right: VirExpr; readonly ty: VirType; readonly mathOnly?: boolean }
  | { readonly kind: "cast"; readonly operand: VirExpr; readonly fromTy: VirIntType | VirCharType; readonly toTy: VirIntType | VirCharType; readonly ty: VirIntType | VirCharType }
  | { readonly kind: "ite"; readonly cond: VirExpr; readonly thenExpr: VirExpr; readonly elseExpr: VirExpr; readonly ty: VirType }
  | { readonly kind: "adt_ctor"; readonly adtId: string; readonly ctorName: string; readonly args: readonly VirExpr[]; readonly ty: VirType }
  | { readonly kind: "adt_field"; readonly adtId: string; readonly selectorName: string; readonly target: VirExpr; readonly ty: VirType }
  | { readonly kind: "adt_is"; readonly adtId: string; readonly ctorName: string; readonly target: VirExpr }
  | { readonly kind: "array_select"; readonly array: VirExpr; readonly index: VirExpr; readonly ty: VirType }
  | { readonly kind: "array_store"; readonly array: VirExpr; readonly index: VirExpr; readonly value: VirExpr; readonly ty: VirType }
  | { readonly kind: "array_const"; readonly value: VirExpr; readonly elemTy: VirType; readonly ty: VirType }
  | { readonly kind: "int_wrap"; readonly operand: VirExpr; readonly ty: VirIntType }
  | { readonly kind: "uf_call"; readonly fnName: string; readonly argTys: readonly VirType[]; readonly args: readonly VirExpr[]; readonly ty: VirType }
  | { readonly kind: "opaque_dummy"; readonly name: string; readonly ty: VirType }
  | { readonly kind: "bit_op"; readonly op: VirBitOpKind; readonly args: readonly VirExpr[]; readonly ty: VirType };

export function virExprTy(e: VirExpr): VirType {
  switch (e.kind) {
    case "int_lit":
      return e.ty;
    case "math_int":
      return { kind: "int", signed: true, bits: 64 };
    case "bool_lit":
    case "adt_is":
      return { kind: "bool" };
    case "char_lit":
      return { kind: "char" };
    case "var":
    case "unary":
    case "binary":
    case "cast":
    case "ite":
    case "adt_ctor":
    case "adt_field":
    case "array_select":
    case "array_store":
    case "array_const":
    case "int_wrap":
    case "uf_call":
    case "opaque_dummy":
    case "bit_op":
      return e.ty;
  }
}

/** 构造路径局部视图合法区间不变式：0 <= off && 0 <= len && off + len <= rootLen（支持 slice / tuple / option，闭环 F3） */
export function buildViewBoundsExpr(
  valExpr: VirExpr,
  ty: VirType,
  tree: ViewRootTree,
  roots: ReadonlyMap<RootId, VirRootStorage>,
  targetBits: 32 | 64,
): VirExpr | null {
  const isizeTy: VirIntType = { kind: "int", signed: true, bits: targetBits, isPlatform: true };
  const andPair = (a: VirExpr | null, b: VirExpr | null): VirExpr | null => {
    if (a === null) return b;
    if (b === null) return a;
    return { kind: "binary", op: "&&", left: a, right: b, ty: { kind: "bool" } };
  };

  if (ty.kind === "slice" && tree.kind === "slice") {
    const storage = roots.get(tree.root);
    if (storage === undefined) return null;
    const offExpr: VirExpr = {
      kind: "adt_field",
      adtId: VIEW_SLICE_ADT_ID,
      selectorName: VIEW_SLICE_OFF_SEL,
      target: valExpr,
      ty: isizeTy,
    };
    const lenExpr: VirExpr = {
      kind: "adt_field",
      adtId: VIEW_SLICE_ADT_ID,
      selectorName: VIEW_SLICE_LEN_SEL,
      target: valExpr,
      ty: isizeTy,
    };
    const rootLenExpr: VirExpr =
      storage.fixedLen !== undefined
        ? { kind: "int_lit", value: BigInt(storage.fixedLen), ty: isizeTy }
        : { kind: "var", name: storage.lenVar, ty: isizeTy };
    const cOff: VirExpr = {
      kind: "binary",
      op: "<=",
      left: { kind: "math_int", value: 0n },
      right: offExpr,
      ty: { kind: "bool" },
      mathOnly: true,
    };
    const cLen: VirExpr = {
      kind: "binary",
      op: "<=",
      left: { kind: "math_int", value: 0n },
      right: lenExpr,
      ty: { kind: "bool" },
      mathOnly: true,
    };
    const sumOffLen: VirExpr = {
      kind: "binary",
      op: "+",
      left: offExpr,
      right: lenExpr,
      ty: isizeTy,
      mathOnly: true,
    };
    const cSum: VirExpr = {
      kind: "binary",
      op: "<=",
      left: sumOffLen,
      right: rootLenExpr,
      ty: { kind: "bool" },
      mathOnly: true,
    };
    return andPair(andPair(cOff, cLen), cSum);
  }

  if (ty.kind === "tuple" && tree.kind === "tuple" && ty.id !== undefined) {
    let acc: VirExpr | null = null;
    for (let i = 0; i < ty.items.length && i < tree.items.length; i += 1) {
      const elemTy = ty.items[i]!;
      const elemTree = tree.items[i]!;
      const elemExpr: VirExpr = {
        kind: "adt_field",
        adtId: ty.id,
        selectorName: `p${i}_${ty.id}`,
        target: valExpr,
        ty: elemTy,
      };
      acc = andPair(acc, buildViewBoundsExpr(elemExpr, elemTy, elemTree, roots, targetBits));
    }
    return acc;
  }

  if (ty.kind === "option" && tree.kind === "option" && ty.id !== undefined) {
    const innerExpr: VirExpr = {
      kind: "adt_field",
      adtId: ty.id,
      selectorName: `val_${ty.id}`,
      target: valExpr,
      ty: ty.inner,
    };
    const innerBounds = buildViewBoundsExpr(innerExpr, ty.inner, tree.inner, roots, targetBits);
    if (innerBounds === null) return null;
    const isSome: VirExpr = {
      kind: "adt_is",
      adtId: ty.id,
      ctorName: `some_${ty.id}`,
      target: valExpr,
    };
    return {
      kind: "binary",
      op: "||",
      left: { kind: "unary", op: "!", operand: isSome, ty: { kind: "bool" } },
      right: innerBounds,
      ty: { kind: "bool" },
    };
  }

  return null;
}

export interface VirGoal {
  readonly id: string;
  readonly kind: GoalKind;
  readonly span: SourceSpan;
  readonly label: string;
  readonly expr: VirExpr;
  /** 是否在检查后对后续路径追加 assume（设计文档 §4.2：故障目标与归纳/前提检验为 true） */
  readonly assumeAfter: boolean;
}

/** 结构化 VIR 语句（`vir_lower.ts` 产出，`loop_cut.ts` 消解循环与短路为无环 CFG） */
export type VirStmt =
  | { readonly kind: "decl"; readonly name: string; readonly ty: VirType; readonly init: VirExpr; readonly span: SourceSpan; readonly sourceName?: string }
  | { readonly kind: "assign"; readonly target: string; readonly value: VirExpr; readonly span: SourceSpan }
  | { readonly kind: "assert"; readonly goal: VirGoal }
  | { readonly kind: "assume"; readonly expr: VirExpr; readonly span: SourceSpan }
  | { readonly kind: "havoc"; readonly targets: readonly { readonly name: string; readonly ty: VirType }[]; readonly span: SourceSpan }
  | { readonly kind: "if"; readonly cond: VirExpr; readonly thenStmts: readonly VirStmt[]; readonly elseStmts: readonly VirStmt[]; readonly span: SourceSpan }
  | { readonly kind: "block"; readonly stmts: readonly VirStmt[]; readonly span: SourceSpan }
  | {
      readonly kind: "inline_scope";
      readonly retVar: string | null;
      readonly retTy: VirType | null;
      readonly body: readonly VirStmt[];
      readonly span: SourceSpan;
    }
  | {
      readonly kind: "while";
      readonly condStmts: readonly VirStmt[];
      readonly cond: VirExpr;
      readonly invariants: readonly { readonly expr: VirExpr; readonly span: SourceSpan; readonly label: string }[];
      readonly decreases: readonly { readonly expr: VirExpr; readonly span: SourceSpan; readonly label: string }[] | null;
      readonly body: readonly VirStmt[];
      readonly span: SourceSpan;
    }
  | {
      readonly kind: "for_range";
      readonly itemName: string;
      readonly itemTy: VirIntType;
      readonly inclusive: boolean;
      readonly loStmts: readonly VirStmt[];
      readonly lo: VirExpr;
      readonly hiStmts: readonly VirStmt[];
      readonly hi: VirExpr;
      readonly invariants: readonly { readonly expr: VirExpr; readonly span: SourceSpan; readonly label: string }[];
      readonly decreases: readonly { readonly expr: VirExpr; readonly span: SourceSpan; readonly label: string }[] | null;
      readonly body: readonly VirStmt[];
      readonly span: SourceSpan;
    }
  | { readonly kind: "break"; readonly span: SourceSpan }
  | { readonly kind: "continue"; readonly span: SourceSpan }
  | { readonly kind: "return"; readonly value: VirExpr | null; readonly span: SourceSpan };

export interface VirParam {
  readonly name: string;
  readonly ty: VirType;
  readonly mutable: boolean;
  readonly oldName: string | null;
  readonly span: SourceSpan;
}

export interface VirContractItem {
  readonly expr: VirExpr;
  readonly span: SourceSpan;
  readonly label: string;
}

export interface VirFn {
  readonly fnKey: string;
  readonly moduleKey: string;
  readonly name: string;
  readonly span: SourceSpan;
  readonly level: VerifyLevel;
  readonly targetBits: 32 | 64;
  readonly params: readonly VirParam[];
  readonly retTy: VirType;
  readonly requires: readonly VirContractItem[];
  readonly ensures: readonly VirContractItem[];
  readonly decreases: readonly VirContractItem[] | null;
  readonly body: readonly VirStmt[];
  readonly tcbEntries: readonly TcbEntry[];
  readonly inlineRecords: readonly InlineRecord[];
  /** 按依赖拓扑序排列的聚合体 ADT 定义表 */
  readonly adtDefs: readonly VirAdtDef[];
  /** 底层序列根存储表（切片形参 / 定长数组 [N]T） */
  readonly roots: readonly VirRootStorage[];
  /** 含视图变量的静态根溯源映射（供 loop_cut 在 Havoc 后重注入路径局部区间不变式） */
  readonly viewVarRoots: ReadonlyMap<string, ViewRootTree>;
  /** 透明元素泛型不透明排序名列表（发射 declare-sort Elem_<name> 0） */
  readonly opaqueParams: readonly string[];
  /** 零公理未解释函数声明表（Elem_T 协议 Trait 方法） */
  readonly ufDecls: readonly VirUfDecl[];
  /** 是否含任何位运算（& | ^ ~ << >> 或位级 P-42 原语），决定整函数是否切换 BitVec（MVP-Q2 = A） */
  readonly usesBitwise: boolean;
  /** 变量名 -> 源码变量名映射（供反例解码还原） */
  readonly sourceNames: ReadonlyMap<string, string>;
}

// ============================================================================
// 无环 CFG 表示（`loop_cut.ts` 产出，`vcgen.ts` 消费）
// ============================================================================

export type VirCfgOp =
  | { readonly kind: "assign"; readonly target: string; readonly ty: VirType; readonly value: VirExpr; readonly span: SourceSpan }
  | { readonly kind: "havoc"; readonly target: string; readonly ty: VirType; readonly span: SourceSpan }
  | { readonly kind: "assume"; readonly expr: VirExpr; readonly span: SourceSpan }
  | { readonly kind: "assert"; readonly goal: VirGoal };

export type VirCfgTerm =
  | { readonly kind: "goto"; readonly target: string }
  | { readonly kind: "branch"; readonly cond: VirExpr; readonly thenTarget: string; readonly elseTarget: string }
  | { readonly kind: "halt" };

export interface VirCfgBlock {
  readonly id: string;
  readonly ops: readonly VirCfgOp[];
  readonly term: VirCfgTerm;
}

export interface VirCfg {
  readonly fn: VirFn;
  readonly entry: string;
  /** 拓扑有序（每个块的所有前驱均排在其前）的无环基本块列表 */
  readonly blocks: readonly VirCfgBlock[];
}
