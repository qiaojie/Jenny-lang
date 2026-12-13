// ============================================================================
// core/const_val —— 编译期求值结果单源数据结构（S3-Spin-3；R19 §3）
//
// 职责：
//   1. 为 sema/const_eval、verify/decl_check/ctfe、backend/c99、backend/js 提供
//      唯一的无损编译期常量值表示 `ConstVal`；
//   2. 提供 IEEE 754 `f32`/`f64` 逐位编解码与静默正 NaN 规范化工具（R19 §3.2）；
//   3. 零模块级可变状态，零 verify/ 与 backend/ 依赖。
// ============================================================================

export const CANONICAL_F32_QNAN_BITS = 0x7fc0_0000n;
export const CANONICAL_F64_QNAN_BITS = 0x7ff8_0000_0000_0000n;

export interface ConstIntVal {
  readonly kind: "int";
  readonly v: bigint;
  readonly ty: string | null;
}

export interface ConstFloatVal {
  readonly kind: "float";
  readonly v: number;
  readonly ty: "f32" | "f64" | null;
  /** 精确 IEEE 754 位模式（f32 为 32 位无符号，f64 为 64 位无符号；NaN 规范化为静默正 NaN） */
  readonly bits: bigint;
}

export type ConstVal =
  | ConstIntVal
  | ConstFloatVal
  | { readonly kind: "bool"; readonly v: boolean }
  | { readonly kind: "char"; readonly v: string }
  | { readonly kind: "str"; readonly v: string }
  | { readonly kind: "void" }
  | { readonly kind: "null" }
  | { readonly kind: "some"; readonly inner: ConstVal }
  | { readonly kind: "arr"; readonly items: readonly ConstVal[] }
  | { readonly kind: "arr_fill"; readonly elem: ConstVal; readonly len: number }
  | { readonly kind: "tuple"; readonly items: readonly ConstVal[] }
  | {
      readonly kind: "struct";
      readonly typeKey: string;
      readonly fields: Readonly<Record<string, ConstVal>>;
    }
  | {
      readonly kind: "enum";
      readonly typeKey: string;
      readonly variant: string;
      readonly payloadKind: "unit" | "tuple" | "record";
      readonly tupleItems?: readonly ConstVal[];
      readonly recordFields?: Readonly<Record<string, ConstVal>>;
    }
  | { readonly kind: "abstract"; readonly ty: string | null };

/** 读取浮点数的精确 IEEE 754 位模式；任何 NaN 规范化为静默正 NaN（R19 §3.2） */
export function floatToCanonicalBits(v: number, isF32: boolean): bigint {
  if (Number.isNaN(v)) {
    return isF32 ? CANONICAL_F32_QNAN_BITS : CANONICAL_F64_QNAN_BITS;
  }
  const buf = new ArrayBuffer(8);
  const dv = new DataView(buf);
  if (isF32) {
    dv.setFloat32(0, Math.fround(v), true);
    return BigInt(dv.getUint32(0, true));
  }
  dv.setFloat64(0, v, true);
  return dv.getBigUint64(0, true);
}

/** 规范化任意 IEEE 754 浮点位模式中的 NaN 为静默正 NaN */
export function canonicalizeFloatBits(bits: bigint, isF32: boolean): bigint {
  if (isF32) {
    const u = bits & 0xffff_ffffn;
    const exp = (u >> 23n) & 0xffn;
    const frac = u & 0x7f_ffffn;
    if (exp === 0xffn && frac !== 0n) return CANONICAL_F32_QNAN_BITS;
    return u;
  }
  const u = bits & 0xffff_ffff_ffff_ffffn;
  const exp = (u >> 52n) & 0x7ffn;
  const frac = u & 0xf_ffff_ffff_ffffn;
  if (exp === 0x7ffn && frac !== 0n) return CANONICAL_F64_QNAN_BITS;
  return u;
}

/** 将 IEEE 754 位模式解码为 JS number（f32 经 DataView 精确窄化） */
export function bitsToFloat(bits: bigint, isF32: boolean): number {
  const buf = new ArrayBuffer(8);
  const dv = new DataView(buf);
  if (isF32) {
    dv.setUint32(0, Number(bits & 0xffff_ffffn), true);
    return dv.getFloat32(0, true);
  }
  dv.setBigUint64(0, bits & 0xffff_ffff_ffff_ffffn, true);
  return dv.getFloat64(0, true);
}

/** 构造带规范化位模式的 `ConstFloatVal` */
export function makeConstFloat(v0: number, ty: "f32" | "f64" | null): ConstFloatVal {
  const isF32 = ty === "f32";
  const v = isF32 ? Math.fround(v0) : v0;
  const bits = floatToCanonicalBits(v, isF32);
  return { kind: "float", v: Number.isNaN(v) ? Number.NaN : v, ty, bits };
}

/** 从精确位模式构造 `ConstFloatVal`（NaN 规范化为静默正 NaN） */
export function makeConstFloatFromBits(rawBits: bigint, ty: "f32" | "f64"): ConstFloatVal {
  const isF32 = ty === "f32";
  const bits = canonicalizeFloatBits(rawBits, isF32);
  const v = bitsToFloat(bits, isF32);
  return { kind: "float", v: Number.isNaN(v) ? Number.NaN : v, ty, bits };
}

/** 递归检查 `ConstVal` 是否可安全提交到 AST（不含 `abstract` 占位） */
export function isConcreteConstVal(v: ConstVal): boolean {
  switch (v.kind) {
    case "abstract":
      return false;
    case "some":
      return isConcreteConstVal(v.inner);
    case "arr":
      return v.items.every(isConcreteConstVal);
    case "arr_fill":
      return isConcreteConstVal(v.elem);
    case "tuple":
      return v.items.every(isConcreteConstVal);
    case "struct":
      return Object.values(v.fields).every(isConcreteConstVal);
    case "enum":
      if (v.payloadKind === "tuple") return (v.tupleItems ?? []).every(isConcreteConstVal);
      if (v.payloadKind === "record") return Object.values(v.recordFields ?? {}).every(isConcreteConstVal);
      return true;
    default:
      return true;
  }
}
