// ============================================================================
// fv/vir —— 验证中间表示（VIR）不可变数据结构定义（FVM-2/3a；设计文档 §3.2 + MC1/MC3）
//
// 仅依赖 frontend/span.ts 与 fv/types.ts（纯类型导入），零模块级可变状态（E37 / E43 第 9 条）。
// 提前保留 RootId / VirRootStorage / VirViewDesc，供 FVM-3b 视图别名描述符无缝扩展。
// ============================================================================

import type { SourceSpan } from "../frontend/span.ts";
import type { GoalKind, InlineRecord, TcbEntry, VerifyLevel } from "./types.ts";

export type IntWidth = 8 | 16 | 32 | 64;

/** 底层唯一序列根标识（切片形参 / [N]T 局部数组，供 FVM-3b 视图别名描述符使用） */
export type RootId = string;

export interface VirRootStorage {
  readonly root: RootId;
  readonly elem: VirType;
  readonly lenVar: string;
  readonly elemsVar: string;
}

export interface VirViewDesc {
  readonly root: RootId;
  readonly off: VirExpr;
  readonly len: VirExpr;
}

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
  | { readonly kind: "adt_is"; readonly adtId: string; readonly ctorName: string; readonly target: VirExpr };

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
      return e.ty;
  }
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
  /** 是否含任何位运算（& | ^ ~ << >>），决定整函数是否切换 BitVec（MVP-Q2 = A） */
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
