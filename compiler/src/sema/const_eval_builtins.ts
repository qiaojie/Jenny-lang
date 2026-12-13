// ============================================================================
// sema/const_eval_builtins —— 编译期求值内建标量常量与原语方法单源求值（S3-Spin-3；R19 §3.2）
//
// 职责：
//   1. 内建标量常量求值（整型 MIN/MAX/BITS、f32/f64 极限与特殊值、char 常量）；
//   2. 内建标量 `pub const fn` 关联与实例方法纯函数求值，资格以 `lookupBuiltinMethod(host, name)?.isConst === true`
//      为唯一真值源（来自 `library/builtin/scalars.jni` 经 `builtin-sync` 生成的 `builtins.gen.ts`）；
//   3. 浮点原语与 `jrt.ts` / C99 `<math.h>` 保持 0 ULP 逐位一致（含单次舍入 IEEE 754 FMA、roundTiesToAway、
//      roundTiesToEven、copysign、minNum/maxNum、total_cmp、±0.0、±Inf、次正规数与静默正 NaN 规范化）；
//   4. 零模块级可变状态（E37），零 verify/、backend/、runtime/、sema/type_id.ts 依赖（E43）。
// ============================================================================

import {
  type ConstFloatVal,
  type ConstIntVal,
  type ConstVal,
  bitsToFloat,
  makeConstFloat,
  makeConstFloatFromBits,
} from "../core/const_val.ts";
import type { SourceSpan } from "../frontend/span.ts";
import { BUILTIN_CONST_MAP } from "./builtins.ts";
import { lookupBuiltinMethod } from "./builtin_index.ts";

export interface BuiltinEvalErr {
  readonly kind: "err";
  readonly errKind: "not_const_builtin" | "contract_violation" | "invalid_arg" | "overflow" | "div_by_zero";
  readonly message: string;
  readonly span: SourceSpan;
}

export type BuiltinEvalResult =
  | { readonly kind: "ok"; readonly val: ConstVal }
  | BuiltinEvalErr;

const FIXED_INT_BYTES: Readonly<Record<string, number>> = {
  i8: 1,
  u8: 1,
  i16: 2,
  u16: 2,
  i32: 4,
  u32: 4,
  i64: 8,
  u64: 8,
  i128: 16,
  u128: 16,
};

const NON_INT_BITS_HOSTS: Readonly<Record<string, bigint>> = {
  f32: 32n,
  f64: 64n,
  char: 32n,
};

const SIGNED_TO_UNSIGNED: Readonly<Record<string, string>> = {
  i8: "u8",
  i16: "u16",
  i32: "u32",
  i64: "u64",
  i128: "u128",
  isize: "usize",
};

function intBytesOf(ty: string, ptrBytes: 4 | 8): number | undefined {
  if (ty === "isize" || ty === "usize") return ptrBytes;
  return FIXED_INT_BYTES[ty];
}

function intRangeOf(ty: string, ptrBytes: 4 | 8): readonly [bigint, bigint] | undefined {
  const bytes = intBytesOf(ty, ptrBytes);
  if (bytes === undefined) return undefined;
  const bits = BigInt(bytes * 8);
  if (ty.startsWith("i")) {
    const hi = (1n << (bits - 1n)) - 1n;
    return [-(hi + 1n), hi];
  }
  return [0n, (1n << bits) - 1n];
}

function wrapInt(v: bigint, ty: string, ptrBytes: 4 | 8): bigint {
  const bits = (intBytesOf(ty, ptrBytes) ?? 8) * 8;
  return ty.startsWith("i") ? BigInt.asIntN(bits, v) : BigInt.asUintN(bits, v);
}

function toUnsignedBits(v: bigint, bits: number): bigint {
  return BigInt.asUintN(bits, v);
}

function fromUnsignedBits(u: bigint, signed: boolean, bits: number): bigint {
  return signed ? BigInt.asIntN(bits, u) : BigInt.asUintN(bits, u);
}

function errOf(
  errKind: BuiltinEvalErr["errKind"],
  message: string,
  span: SourceSpan,
): BuiltinEvalErr {
  return { kind: "err", errKind, message, span };
}

const BUILTIN_HOST_ALIAS: Readonly<Record<string, string>> = {
  Array: "[N]T",
  Slice: "[]T",
  MutSlice: "mut []T",
};

/** 查询内建方法是否在 `library/builtin/*.jni` 中声明为 `pub const fn` */
export function isBuiltinConstMethod(host: string, methodName: string): boolean {
  const normHost = BUILTIN_HOST_ALIAS[host] ?? host;
  const hit = lookupBuiltinMethod(normHost, methodName);
  if (hit !== undefined) return hit.isConst === true;
  if (normHost === "mut []T") {
    return lookupBuiltinMethod("[]T", methodName)?.isConst === true;
  }
  return false;
}

/** 全标量内建关联常量求值（整型 / f32 / f64 / char） */
export function evalBuiltinConstVal(
  host: string,
  name: string,
  ptrBytes: 4 | 8 = 8,
): ConstVal | null {
  if (BUILTIN_CONST_MAP[`${host}.${name}`] === undefined) return null;
  const rng = intRangeOf(host, ptrBytes);
  if (rng !== undefined) {
    if (name === "MIN") return { kind: "int", v: rng[0], ty: host };
    if (name === "MAX") return { kind: "int", v: rng[1], ty: host };
    if (name === "BITS") return { kind: "int", v: BigInt((intBytesOf(host, ptrBytes) ?? 8) * 8), ty: "u32" };
    return null;
  }
  if (name === "BITS") {
    const bits = NON_INT_BITS_HOSTS[host];
    if (bits !== undefined) return { kind: "int", v: bits, ty: "u32" };
  }
  if (host === "f32" || host === "f64") {
    if (name === "MIN") return makeConstFloat(host === "f32" ? -3.4028234663852886e38 : -Number.MAX_VALUE, host);
    if (name === "MAX") return makeConstFloat(host === "f32" ? 3.4028234663852886e38 : Number.MAX_VALUE, host);
    if (name === "MIN_POSITIVE") return makeConstFloat(host === "f32" ? 1.1754943508222875e-38 : 2.2250738585072014e-308, host);
    if (name === "EPSILON") return makeConstFloat(host === "f32" ? 1.1920928955078125e-7 : Number.EPSILON, host);
    if (name === "INFINITY") return makeConstFloat(Infinity, host);
    if (name === "NEG_INFINITY") return makeConstFloat(-Infinity, host);
    if (name === "NAN") return makeConstFloat(Number.NaN, host);
  }
  if (host === "char") {
    if (name === "MIN") return { kind: "char", v: "\u0000" };
    if (name === "MAX") return { kind: "char", v: "\u{10FFFF}" };
    if (name === "REPLACEMENT_CHAR") return { kind: "char", v: "\uFFFD" };
  }
  return null;
}

// ============================================================================
// IEEE 754 精确浮点原语（零模块级状态，与 jrt.ts & C99 <math.h> 0 ULP 一致）
// ============================================================================

function floatSignBit(bits: bigint, isF32: boolean): boolean {
  return isF32 ? ((bits >> 31n) & 1n) !== 0n : ((bits >> 63n) & 1n) !== 0n;
}

function floatTotalKey(bits: bigint, isF32: boolean): bigint {
  if (isF32) {
    let s = BigInt.asIntN(32, bits);
    if (s < 0n) s ^= 0x7fff_ffffn;
    return s;
  }
  let s = BigInt.asIntN(64, bits);
  if (s < 0n) s ^= 0x7fff_ffff_ffff_ffffn;
  return s;
}

function floatCopysignVal(mag: ConstFloatVal, sign: ConstFloatVal, ty: "f32" | "f64"): ConstFloatVal {
  const isF32 = ty === "f32";
  const neg = floatSignBit(sign.bits, isF32);
  if (isF32) {
    const outBits = (mag.bits & 0x7fff_ffffn) | (neg ? 0x8000_0000n : 0n);
    return makeConstFloatFromBits(outBits, "f32");
  }
  const outBits = (mag.bits & 0x7fff_ffff_ffff_ffffn) | (neg ? 0x8000_0000_0000_0000n : 0n);
  return makeConstFloatFromBits(outBits, "f64");
}

function floatRoundTiesToAway(x0: number, isF32: boolean): number {
  const x = isF32 ? Math.fround(x0) : x0;
  if (!Number.isFinite(x) || x === 0) return x;
  const t = Math.trunc(x);
  if (x > 0) {
    const res = x - t >= 0.5 ? t + 1 : t;
    return isF32 ? Math.fround(res) : res;
  }
  const res = t - x >= 0.5 ? t - 1 : t;
  return isF32 ? Math.fround(res) : res;
}

function floatRoundTiesToEven(x0: number, isF32: boolean): number {
  const x = isF32 ? Math.fround(x0) : x0;
  if (!Number.isFinite(x) || x === 0) return x;
  const ax = Math.abs(x);
  const limit = isF32 ? 8388608 : 4503599627370496;
  if (ax >= limit) return x;
  const lo = Math.floor(ax);
  const diff = ax - lo;
  let mag: number;
  if (diff < 0.5) mag = lo;
  else if (diff > 0.5) mag = lo + 1;
  else mag = lo % 2 === 0 ? lo : lo + 1;
  const res = Object.is(x, -0) || x < 0 ? -mag : mag;
  return isF32 ? Math.fround(res) : res;
}

function bigIntBitLength(n: bigint): number {
  let bits = 0;
  let cur = n;
  while (cur > 0n) {
    if (cur > 0xffffffffn) {
      cur >>= 32n;
      bits += 32;
    } else {
      bits += 32 - Math.clz32(Number(cur));
      break;
    }
  }
  return bits;
}

/** IEEE 754-2008 精确单次舍入 fusedMultiplyAdd（与 jrt.ts:ieeeFma 及 C99 fma/fmaf 逐位一致） */
function ieeeFma(x0: number, a0: number, b0: number, isF32: boolean): number {
  const p = isF32 ? 24 : 53;
  const bias = isF32 ? 127 : 1023;
  const eMin = isF32 ? -126 : -1022;
  const eMax = isF32 ? 127 : 1023;
  const expMaxField = isF32 ? 0xff : 0x7ff;
  const qMin = eMin - (p - 1);
  const fracBits = p - 1;
  const fracMask = (1n << BigInt(fracBits)) - 1n;
  const implicitBit = 1n << BigInt(fracBits);

  const buf = new ArrayBuffer(8);
  const dv = new DataView(buf);
  const unpack = (v0: number): { sign: 0 | 1; exp: number; frac: bigint; isNaN: boolean; isInf: boolean; isZero: boolean } => {
    let sign: 0 | 1;
    let exp: number;
    let frac: bigint;
    if (isF32) {
      dv.setFloat32(0, Math.fround(v0), true);
      const u = dv.getUint32(0, true);
      sign = (u >>> 31) as 0 | 1;
      exp = (u >>> 23) & 0xff;
      frac = BigInt(u & 0x7fffff);
    } else {
      dv.setFloat64(0, v0, true);
      const u = dv.getBigUint64(0, true);
      sign = Number(u >> 63n) as 0 | 1;
      exp = Number((u >> 52n) & 0x7ffn);
      frac = u & 0xfffffffffffffn;
    }
    return {
      sign,
      exp,
      frac,
      isNaN: exp === expMaxField && frac !== 0n,
      isInf: exp === expMaxField && frac === 0n,
      isZero: exp === 0 && frac === 0n,
    };
  };

  const x = unpack(x0);
  const a = unpack(a0);
  const b = unpack(b0);

  if ((x.isZero && a.isInf) || (x.isInf && a.isZero)) return Number.NaN;
  if (x.isNaN || a.isNaN || b.isNaN) return Number.NaN;

  const prodSign: 0 | 1 = (x.sign ^ a.sign) as 0 | 1;
  if (x.isInf || a.isInf) {
    if (b.isInf && b.sign !== prodSign) return Number.NaN;
    return prodSign === 1 ? -Infinity : Infinity;
  }
  if (b.isInf) return b.sign === 1 ? -Infinity : Infinity;

  if (x.isZero || a.isZero) {
    if (b.isZero) return prodSign === 1 && b.sign === 1 ? -0.0 : 0.0;
    return isF32 ? Math.fround(b0) : b0;
  }

  const mX = x.exp === 0 ? x.frac : implicitBit | x.frac;
  const qX = x.exp === 0 ? qMin : x.exp - bias - fracBits;
  const mA = a.exp === 0 ? a.frac : implicitBit | a.frac;
  const qA = a.exp === 0 ? qMin : a.exp - bias - fracBits;

  const mP = mX * mA;
  const qP = qX + qA;

  let q: number;
  let total: bigint;
  if (b.isZero) {
    q = qP;
    total = prodSign === 1 ? -mP : mP;
  } else {
    const mB = b.exp === 0 ? b.frac : implicitBit | b.frac;
    const qB = b.exp === 0 ? qMin : b.exp - bias - fracBits;
    q = qP < qB ? qP : qB;
    const sp = prodSign === 1 ? -(mP << BigInt(qP - q)) : (mP << BigInt(qP - q));
    const sb = b.sign === 1 ? -(mB << BigInt(qB - q)) : (mB << BigInt(qB - q));
    total = sp + sb;
  }

  if (total === 0n) return 0.0;

  const resSign: 0 | 1 = total < 0n ? 1 : 0;
  const mag = total < 0n ? -total : total;
  const bitLen = bigIntBitLength(mag);
  let e = q + bitLen - 1;
  const wasSubnormal = e < eMin;
  const targetQ = wasSubnormal ? qMin : e - fracBits;
  const shift = targetQ - q;

  let sig: bigint;
  if (shift <= 0) {
    sig = mag << BigInt(-shift);
  } else {
    const sBig = BigInt(shift);
    const quot = mag >> sBig;
    const half = 1n << BigInt(shift - 1);
    const rem = mag & ((1n << sBig) - 1n);
    const roundUp = rem > half || (rem === half && (quot & 1n) === 1n);
    sig = roundUp ? quot + 1n : quot;
  }

  let finalExp: number;
  let finalFrac: bigint;
  if (wasSubnormal) {
    if (sig === 0n) return resSign === 1 ? -0.0 : 0.0;
    if (sig === implicitBit) {
      finalExp = 1;
      finalFrac = 0n;
    } else {
      finalExp = 0;
      finalFrac = sig;
    }
  } else {
    if (sig === (1n << BigInt(p))) {
      sig >>= 1n;
      e += 1;
    }
    if (e > eMax) return resSign === 1 ? -Infinity : Infinity;
    finalExp = e + bias;
    finalFrac = sig & fracMask;
  }

  if (isF32) {
    const bits32 = (BigInt(resSign) << 31n) | (BigInt(finalExp) << 23n) | finalFrac;
    return bitsToFloat(bits32, true);
  }
  const bits64 = (BigInt(resSign) << 63n) | (BigInt(finalExp) << 52n) | finalFrac;
  return bitsToFloat(bits64, false);
}

function floatMinNum(a0: number, b0: number, isF32: boolean): number {
  const a = isF32 ? Math.fround(a0) : a0;
  const b = isF32 ? Math.fround(b0) : b0;
  if (Number.isNaN(a)) return b;
  if (Number.isNaN(b)) return a;
  if (a === 0 && b === 0) return Object.is(a, -0) || Object.is(b, -0) ? -0 : 0;
  return a < b ? a : b;
}

function floatMaxNum(a0: number, b0: number, isF32: boolean): number {
  const a = isF32 ? Math.fround(a0) : a0;
  const b = isF32 ? Math.fround(b0) : b0;
  if (Number.isNaN(a)) return b;
  if (Number.isNaN(b)) return a;
  if (a === 0 && b === 0) return Object.is(a, 0) || Object.is(b, 0) ? 0 : -0;
  return a > b ? a : b;
}

// ============================================================================
// 字节数组读写辅助
// ============================================================================

function readByteArray(val: ConstVal, expectedBytes: number, span: SourceSpan): readonly bigint[] | BuiltinEvalErr {
  if (val.kind === "arr_fill") {
    if (val.len !== expectedBytes || val.elem.kind !== "int") {
      return errOf("invalid_arg", `期望 [${expectedBytes}]u8 字节数组`, span);
    }
    const b = val.elem.v & 0xffn;
    return Array.from({ length: expectedBytes }, () => b);
  }
  if (val.kind !== "arr" || val.items.length !== expectedBytes) {
    return errOf("invalid_arg", `期望 [${expectedBytes}]u8 字节数组`, span);
  }
  const out: bigint[] = [];
  for (const it of val.items) {
    if (it.kind !== "int") return errOf("invalid_arg", `字节数组元素必须为 u8`, span);
    out.push(it.v & 0xffn);
  }
  return out;
}

function assembleBytes(bytes: readonly bigint[], littleEndian: boolean): bigint {
  let acc = 0n;
  const n = bytes.length;
  for (let i = 0; i < n; i++) {
    const b = bytes[i]! & 0xffn;
    const shift = BigInt((littleEndian ? i : n - 1 - i) * 8);
    acc |= b << shift;
  }
  return acc;
}

function splitToBytes(u: bigint, nBytes: number, littleEndian: boolean): ConstVal {
  const items: ConstIntVal[] = [];
  for (let i = 0; i < nBytes; i++) {
    const shift = BigInt((littleEndian ? i : nBytes - 1 - i) * 8);
    items.push({ kind: "int", v: (u >> shift) & 0xffn, ty: "u8" });
  }
  return { kind: "arr", items };
}

// ============================================================================
// 1. 静态关联内建 const 方法（Type.method(args...)）
// ============================================================================

export function evalBuiltinStaticConstMethod(
  host: string,
  methodName: string,
  args: readonly ConstVal[],
  ptrBytes: 4 | 8,
  span: SourceSpan,
): BuiltinEvalResult {
  if (!isBuiltinConstMethod(host, methodName)) {
    return errOf("not_const_builtin", `内建方法 \`${host}.${methodName}\` 未标记为 \`const fn\`，不允许在编译期调用`, span);
  }

  // 整型 from_le_bytes / from_be_bytes
  const intBytes = intBytesOf(host, ptrBytes);
  if (intBytes !== undefined) {
    if (methodName === "from_le_bytes" || methodName === "from_be_bytes") {
      if (args.length !== 1) return errOf("invalid_arg", `\`${host}.${methodName}\` 需要 1 个参数`, span);
      const bs = readByteArray(args[0]!, intBytes, span);
      if (!Array.isArray(bs)) return bs as BuiltinEvalErr;
      const u = assembleBytes(bs, methodName === "from_le_bytes");
      return { kind: "ok", val: { kind: "int", v: fromUnsignedBits(u, host.startsWith("i"), intBytes * 8), ty: host } };
    }
  }

  // 浮点 from_bits / from_le_bytes / from_be_bytes
  if (host === "f32" || host === "f64") {
    const nBytes = host === "f32" ? 4 : 8;
    if (methodName === "from_bits") {
      if (args.length !== 1 || args[0]!.kind !== "int") {
        return errOf("invalid_arg", `\`${host}.from_bits\` 需要整型位模式实参`, span);
      }
      return { kind: "ok", val: makeConstFloatFromBits(args[0]!.v, host) };
    }
    if (methodName === "from_le_bytes" || methodName === "from_be_bytes") {
      if (args.length !== 1) return errOf("invalid_arg", `\`${host}.${methodName}\` 需要 1 个参数`, span);
      const bs = readByteArray(args[0]!, nBytes, span);
      if (!Array.isArray(bs)) return bs as BuiltinEvalErr;
      const u = assembleBytes(bs, methodName === "from_le_bytes");
      return { kind: "ok", val: makeConstFloatFromBits(u, host) };
    }
  }

  // char.from_u32
  if (host === "char" && methodName === "from_u32") {
    if (args.length !== 1 || args[0]!.kind !== "int") {
      return errOf("invalid_arg", "`char.from_u32` 需要 `u32` 实参", span);
    }
    const cp = Number(args[0]!.v);
    const valid = (cp >= 0 && cp <= 0xd7ff) || (cp >= 0xe000 && cp <= 0x10ffff);
    if (!valid) return { kind: "ok", val: { kind: "null" } };
    return { kind: "ok", val: { kind: "some", inner: { kind: "char", v: String.fromCodePoint(cp) } } };
  }

  return errOf("not_const_builtin", `编译期求值暂不支持静态内建方法 \`${host}.${methodName}\``, span);
}

// ============================================================================
// 2. 实例内建 const 方法（recv.method(args...)）
// ============================================================================

function countPopBits(u: bigint, bits: number): number {
  let c = 0;
  let cur = u;
  for (let i = 0; i < bits; i++) {
    if ((cur & 1n) !== 0n) c++;
    cur >>= 1n;
  }
  return c;
}

function countLeadingZeros(u: bigint, bits: number): number {
  let c = 0;
  for (let i = bits - 1; i >= 0; i--) {
    if (((u >> BigInt(i)) & 1n) !== 0n) break;
    c++;
  }
  return c;
}

function countTrailingZeros(u: bigint, bits: number): number {
  if (u === 0n) return bits;
  let c = 0;
  let cur = u;
  while ((cur & 1n) === 0n && c < bits) {
    c++;
    cur >>= 1n;
  }
  return c;
}

function bitReverse(u: bigint, bits: number): bigint {
  let out = 0n;
  for (let i = 0; i < bits; i++) {
    if (((u >> BigInt(i)) & 1n) !== 0n) {
      out |= 1n << BigInt(bits - 1 - i);
    }
  }
  return out;
}

function byteSwap(u: bigint, nBytes: number): bigint {
  let out = 0n;
  for (let i = 0; i < nBytes; i++) {
    const b = (u >> BigInt(i * 8)) & 0xffn;
    out |= b << BigInt((nBytes - 1 - i) * 8);
  }
  return out;
}

export function evalBuiltinInstanceConstMethod(
  host: string,
  recv: ConstVal,
  methodName: string,
  args: readonly ConstVal[],
  ptrBytes: 4 | 8,
  span: SourceSpan,
): BuiltinEvalResult {
  if (!isBuiltinConstMethod(host, methodName)) {
    return errOf("not_const_builtin", `内建方法 \`${host}.${methodName}\` 未标记为 \`const fn\`，不允许在编译期调用`, span);
  }

  // 整型方法
  const intBytes = intBytesOf(host, ptrBytes);
  if (intBytes !== undefined && recv.kind === "int") {
    const bits = intBytes * 8;
    const signed = host.startsWith("i");
    const [lo, hi] = intRangeOf(host, ptrBytes)!;
    const a = wrapInt(recv.v, host, ptrBytes);
    const au = toUnsignedBits(a, bits);
    const mask = (1n << BigInt(bits)) - 1n;

    const argInt = (idx: number): bigint | null => {
      const x = args[idx];
      return x !== undefined && x.kind === "int" ? x.v : null;
    };
    const mkInt = (v: bigint, ty: string = host): BuiltinEvalResult => ({
      kind: "ok",
      val: { kind: "int", v, ty },
    });
    const mkPair = (v: bigint, flag: boolean): BuiltinEvalResult => ({
      kind: "ok",
      val: { kind: "tuple", items: [{ kind: "int", v, ty: host }, { kind: "bool", v: flag }] },
    });
    const mkOpt = (v: bigint | null): BuiltinEvalResult => ({
      kind: "ok",
      val: v === null ? { kind: "null" } : { kind: "some", inner: { kind: "int", v, ty: host } },
    });

    switch (methodName) {
      case "wrapping_add": {
        const b = argInt(0);
        if (b === null) return errOf("invalid_arg", "期望整型实参", span);
        return mkInt(wrapInt(a + wrapInt(b, host, ptrBytes), host, ptrBytes));
      }
      case "wrapping_sub": {
        const b = argInt(0);
        if (b === null) return errOf("invalid_arg", "期望整型实参", span);
        return mkInt(wrapInt(a - wrapInt(b, host, ptrBytes), host, ptrBytes));
      }
      case "wrapping_mul": {
        const b = argInt(0);
        if (b === null) return errOf("invalid_arg", "期望整型实参", span);
        return mkInt(wrapInt(a * wrapInt(b, host, ptrBytes), host, ptrBytes));
      }
      case "wrapping_neg":
        return mkInt(wrapInt(-a, host, ptrBytes));
      case "wrapping_abs":
        return mkInt(a < 0n ? wrapInt(-a, host, ptrBytes) : a);
      case "wrapping_shl": {
        const n = argInt(0);
        if (n === null) return errOf("invalid_arg", "期望移位位数实参", span);
        const s = n & BigInt(bits - 1);
        return mkInt(fromUnsignedBits((au << s) & mask, signed, bits));
      }
      case "wrapping_shr": {
        const n = argInt(0);
        if (n === null) return errOf("invalid_arg", "期望移位位数实参", span);
        const s = n & BigInt(bits - 1);
        return mkInt(signed ? (a >> s) : (au >> s));
      }
      case "saturating_add": {
        const b = argInt(0);
        if (b === null) return errOf("invalid_arg", "期望整型实参", span);
        const r = a + wrapInt(b, host, ptrBytes);
        return mkInt(r < lo ? lo : r > hi ? hi : r);
      }
      case "saturating_sub": {
        const b = argInt(0);
        if (b === null) return errOf("invalid_arg", "期望整型实参", span);
        const r = a - wrapInt(b, host, ptrBytes);
        return mkInt(r < lo ? lo : r > hi ? hi : r);
      }
      case "saturating_mul": {
        const b = argInt(0);
        if (b === null) return errOf("invalid_arg", "期望整型实参", span);
        const r = a * wrapInt(b, host, ptrBytes);
        return mkInt(r < lo ? lo : r > hi ? hi : r);
      }
      case "saturating_abs": {
        if (a >= 0n) return mkInt(a);
        const r = -a;
        return mkInt(r > hi ? hi : r);
      }
      case "checked_add": {
        const b = argInt(0);
        if (b === null) return errOf("invalid_arg", "期望整型实参", span);
        const r = a + wrapInt(b, host, ptrBytes);
        return mkOpt(r < lo || r > hi ? null : r);
      }
      case "checked_sub": {
        const b = argInt(0);
        if (b === null) return errOf("invalid_arg", "期望整型实参", span);
        const r = a - wrapInt(b, host, ptrBytes);
        return mkOpt(r < lo || r > hi ? null : r);
      }
      case "checked_mul": {
        const b = argInt(0);
        if (b === null) return errOf("invalid_arg", "期望整型实参", span);
        const r = a * wrapInt(b, host, ptrBytes);
        return mkOpt(r < lo || r > hi ? null : r);
      }
      case "checked_div": {
        const b0 = argInt(0);
        if (b0 === null) return errOf("invalid_arg", "期望整型实参", span);
        const b = wrapInt(b0, host, ptrBytes);
        if (b === 0n || (signed && a === lo && b === -1n)) return mkOpt(null);
        return mkOpt(a / b);
      }
      case "checked_rem": {
        const b0 = argInt(0);
        if (b0 === null) return errOf("invalid_arg", "期望整型实参", span);
        const b = wrapInt(b0, host, ptrBytes);
        if (b === 0n || (signed && a === lo && b === -1n)) return mkOpt(null);
        return mkOpt(a % b);
      }
      case "checked_neg": {
        const r = -a;
        return mkOpt(r < lo || r > hi ? null : r);
      }
      case "checked_abs": {
        if (a >= 0n) return mkOpt(a);
        const r = -a;
        return mkOpt(r > hi ? null : r);
      }
      case "checked_shl": {
        const n0 = argInt(0);
        if (n0 === null) return errOf("invalid_arg", "期望移位位数实参", span);
        const n = BigInt.asUintN(32, n0);
        if (n >= BigInt(bits)) return mkOpt(null);
        return mkOpt(fromUnsignedBits((au << n) & mask, signed, bits));
      }
      case "checked_shr": {
        const n0 = argInt(0);
        if (n0 === null) return errOf("invalid_arg", "期望移位位数实参", span);
        const n = BigInt.asUintN(32, n0);
        if (n >= BigInt(bits)) return mkOpt(null);
        return mkOpt(signed ? (a >> n) : (au >> n));
      }
      case "overflowing_add": {
        const b = argInt(0);
        if (b === null) return errOf("invalid_arg", "期望整型实参", span);
        const r = a + wrapInt(b, host, ptrBytes);
        return mkPair(wrapInt(r, host, ptrBytes), r < lo || r > hi);
      }
      case "overflowing_sub": {
        const b = argInt(0);
        if (b === null) return errOf("invalid_arg", "期望整型实参", span);
        const r = a - wrapInt(b, host, ptrBytes);
        return mkPair(wrapInt(r, host, ptrBytes), r < lo || r > hi);
      }
      case "overflowing_mul": {
        const b = argInt(0);
        if (b === null) return errOf("invalid_arg", "期望整型实参", span);
        const r = a * wrapInt(b, host, ptrBytes);
        return mkPair(wrapInt(r, host, ptrBytes), r < lo || r > hi);
      }
      case "overflowing_neg": {
        const r = -a;
        return mkPair(wrapInt(r, host, ptrBytes), signed ? a === lo : a !== 0n);
      }
      case "overflowing_abs": {
        const r = a < 0n ? -a : a;
        return mkPair(wrapInt(r, host, ptrBytes), a === lo);
      }
      case "overflowing_shl": {
        const n0 = argInt(0);
        if (n0 === null) return errOf("invalid_arg", "期望移位位数实参", span);
        const n = BigInt.asUintN(32, n0);
        const s = n & BigInt(bits - 1);
        return mkPair(fromUnsignedBits((au << s) & mask, signed, bits), n >= BigInt(bits));
      }
      case "overflowing_shr": {
        const n0 = argInt(0);
        if (n0 === null) return errOf("invalid_arg", "期望移位位数实参", span);
        const n = BigInt.asUintN(32, n0);
        const s = n & BigInt(bits - 1);
        return mkPair(signed ? (a >> s) : (au >> s), n >= BigInt(bits));
      }
      case "widening_mul": {
        const b0 = argInt(0);
        if (b0 === null) return errOf("invalid_arg", "期望无符号整型实参", span);
        const bu = toUnsignedBits(b0, bits);
        const prod = au * bu;
        const loPart = prod & mask;
        const hiPart = (prod >> BigInt(bits)) & mask;
        return {
          kind: "ok",
          val: { kind: "tuple", items: [{ kind: "int", v: loPart, ty: host }, { kind: "int", v: hiPart, ty: host }] },
        };
      }
      case "carrying_add": {
        const b0 = argInt(0);
        const c0 = args[1];
        if (b0 === null || c0 === undefined || c0.kind !== "bool") {
          return errOf("invalid_arg", "期望 `(rhs, carry: bool)` 实参", span);
        }
        const bu = toUnsignedBits(b0, bits);
        const sum = au + bu + (c0.v ? 1n : 0n);
        return mkPair(sum & mask, sum > mask);
      }
      case "borrowing_sub": {
        const b0 = argInt(0);
        const br0 = args[1];
        if (b0 === null || br0 === undefined || br0.kind !== "bool") {
          return errOf("invalid_arg", "期望 `(rhs, borrow: bool)` 实参", span);
        }
        const bu = toUnsignedBits(b0, bits);
        const diff = au - bu - (br0.v ? 1n : 0n);
        return mkPair(BigInt.asUintN(bits, diff), diff < 0n);
      }
      case "count_ones":
        return mkInt(BigInt(countPopBits(au, bits)), "isize");
      case "count_zeros":
        return mkInt(BigInt(bits - countPopBits(au, bits)), "isize");
      case "leading_zeros":
        return mkInt(BigInt(countLeadingZeros(au, bits)), "isize");
      case "trailing_zeros":
        return mkInt(BigInt(countTrailingZeros(au, bits)), "isize");
      case "leading_ones":
        return mkInt(BigInt(countLeadingZeros((~au) & mask, bits)), "isize");
      case "trailing_ones":
        return mkInt(BigInt(countTrailingZeros((~au) & mask, bits)), "isize");
      case "rotate_left": {
        const n0 = argInt(0);
        if (n0 === null) return errOf("invalid_arg", "期望移位位数实参", span);
        const s = BigInt.asUintN(32, n0) % BigInt(bits);
        const r = s === 0n ? au : (((au << s) | (au >> (BigInt(bits) - s))) & mask);
        return mkInt(fromUnsignedBits(r, signed, bits));
      }
      case "rotate_right": {
        const n0 = argInt(0);
        if (n0 === null) return errOf("invalid_arg", "期望移位位数实参", span);
        const s = BigInt.asUintN(32, n0) % BigInt(bits);
        const r = s === 0n ? au : (((au >> s) | (au << (BigInt(bits) - s))) & mask);
        return mkInt(fromUnsignedBits(r, signed, bits));
      }
      case "swap_bytes":
        return mkInt(fromUnsignedBits(byteSwap(au, intBytes), signed, bits));
      case "reverse_bits":
        return mkInt(fromUnsignedBits(bitReverse(au, bits), signed, bits));
      case "unsigned_abs": {
        const uHost = SIGNED_TO_UNSIGNED[host] ?? host;
        return mkInt(a < 0n ? -a : a, uHost);
      }
      case "to_le_bytes":
        return { kind: "ok", val: splitToBytes(au, intBytes, true) };
      case "to_be_bytes":
        return { kind: "ok", val: splitToBytes(au, intBytes, false) };
      case "min": {
        const b0 = argInt(0);
        if (b0 === null) return errOf("invalid_arg", "期望整型实参", span);
        const b = wrapInt(b0, host, ptrBytes);
        return mkInt(a < b ? a : b);
      }
      case "max": {
        const b0 = argInt(0);
        if (b0 === null) return errOf("invalid_arg", "期望整型实参", span);
        const b = wrapInt(b0, host, ptrBytes);
        return mkInt(a > b ? a : b);
      }
      case "clamp": {
        const loArg = argInt(0);
        const hiArg = argInt(1);
        if (loArg === null || hiArg === null) return errOf("invalid_arg", "期望整型上下界实参", span);
        const minV = wrapInt(loArg, host, ptrBytes);
        const maxV = wrapInt(hiArg, host, ptrBytes);
        if (minV > maxV) {
          return errOf("contract_violation", `编译期 \`${host}.clamp\` 前置条件违背：min (${minV}) > max (${maxV})`, span);
        }
        return mkInt(a < minV ? minV : a > maxV ? maxV : a);
      }
      default:
        break;
    }
  }

  // 浮点方法（f32 / f64）
  if ((host === "f32" || host === "f64") && recv.kind === "float") {
    const isF32 = host === "f32";
    const xVal = makeConstFloat(recv.v, host);
    const x = xVal.v;
    const argFloat = (idx: number): ConstFloatVal | null => {
      const a = args[idx];
      if (a === undefined) return null;
      if (a.kind === "float") return makeConstFloat(a.v, host);
      if (a.kind === "int") return makeConstFloat(Number(a.v), host);
      return null;
    };

    switch (methodName) {
      case "is_nan": return { kind: "ok", val: { kind: "bool", v: Number.isNaN(x) } };
      case "is_infinite": return { kind: "ok", val: { kind: "bool", v: !Number.isFinite(x) && !Number.isNaN(x) } };
      case "is_finite": return { kind: "ok", val: { kind: "bool", v: Number.isFinite(x) } };
      case "is_sign_positive": return { kind: "ok", val: { kind: "bool", v: !floatSignBit(xVal.bits, isF32) } };
      case "is_sign_negative": return { kind: "ok", val: { kind: "bool", v: floatSignBit(xVal.bits, isF32) } };
      case "abs": {
        const absBits = isF32 ? (xVal.bits & 0x7fff_ffffn) : (xVal.bits & 0x7fff_ffff_ffff_ffffn);
        return { kind: "ok", val: makeConstFloatFromBits(absBits, host) };
      }
      case "copysign": {
        const s = argFloat(0);
        if (s === null) return errOf("invalid_arg", "期望浮点实参", span);
        return { kind: "ok", val: floatCopysignVal(xVal, s, host) };
      }
      case "min": {
        const other = argFloat(0);
        if (other === null) return errOf("invalid_arg", "期望浮点实参", span);
        return { kind: "ok", val: makeConstFloat(floatMinNum(x, other.v, isF32), host) };
      }
      case "max": {
        const other = argFloat(0);
        if (other === null) return errOf("invalid_arg", "期望浮点实参", span);
        return { kind: "ok", val: makeConstFloat(floatMaxNum(x, other.v, isF32), host) };
      }
      case "clamp": {
        const loV = argFloat(0);
        const hiV = argFloat(1);
        if (loV === null || hiV === null) return errOf("invalid_arg", "期望浮点上下界实参", span);
        if (Number.isNaN(loV.v) || Number.isNaN(hiV.v) || loV.v > hiV.v) {
          return errOf("contract_violation", `编译期 \`${host}.clamp\` 前置条件违背：边界非法或 min > max`, span);
        }
        if (Number.isNaN(x)) return { kind: "ok", val: makeConstFloat(Number.NaN, host) };
        const res = x < loV.v ? loV.v : x > hiV.v ? hiV.v : x;
        return { kind: "ok", val: makeConstFloat(res, host) };
      }
      case "floor": return { kind: "ok", val: makeConstFloat(Math.floor(x), host) };
      case "ceil": return { kind: "ok", val: makeConstFloat(Math.ceil(x), host) };
      case "trunc": return { kind: "ok", val: makeConstFloat(Math.trunc(x), host) };
      case "round": return { kind: "ok", val: makeConstFloat(floatRoundTiesToAway(x, isF32), host) };
      case "round_ties_even": return { kind: "ok", val: makeConstFloat(floatRoundTiesToEven(x, isF32), host) };
      case "fract": return { kind: "ok", val: makeConstFloat(x - Math.trunc(x), host) };
      case "sqrt": return { kind: "ok", val: makeConstFloat(Math.sqrt(x), host) };
      case "mul_add": {
        const aV = argFloat(0);
        const bV = argFloat(1);
        if (aV === null || bV === null) return errOf("invalid_arg", "期望两个浮点实参", span);
        return { kind: "ok", val: makeConstFloat(ieeeFma(x, aV.v, bV.v, isF32), host) };
      }
      case "to_bits":
        return { kind: "ok", val: { kind: "int", v: xVal.bits, ty: isF32 ? "u32" : "u64" } };
      case "to_le_bytes":
        return { kind: "ok", val: splitToBytes(xVal.bits, isF32 ? 4 : 8, true) };
      case "to_be_bytes":
        return { kind: "ok", val: splitToBytes(xVal.bits, isF32 ? 4 : 8, false) };
      case "total_cmp": {
        const other = argFloat(0);
        if (other === null) return errOf("invalid_arg", "期望浮点实参", span);
        const ka = floatTotalKey(xVal.bits, isF32);
        const kb = floatTotalKey(other.bits, isF32);
        const variant = ka < kb ? "Less" : ka > kb ? "Greater" : "Equal";
        return { kind: "ok", val: { kind: "enum", typeKey: "Ordering", variant, payloadKind: "unit" } };
      }
      default:
        break;
    }
  }

  // char 实例方法
  if (host === "char" && recv.kind === "char") {
    const cp = recv.v.codePointAt(0) ?? 0;
    switch (methodName) {
      case "len_utf8": {
        const len = cp <= 0x7f ? 1n : cp <= 0x7ff ? 2n : cp <= 0xffff ? 3n : 4n;
        return { kind: "ok", val: { kind: "int", v: len, ty: "isize" } };
      }
      case "is_ascii":
        return { kind: "ok", val: { kind: "bool", v: cp <= 0x7f } };
      case "is_ascii_digit":
        return { kind: "ok", val: { kind: "bool", v: cp >= 0x30 && cp <= 0x39 } };
      case "is_ascii_alphabetic":
        return { kind: "ok", val: { kind: "bool", v: (cp >= 0x41 && cp <= 0x5a) || (cp >= 0x61 && cp <= 0x7a) } };
      case "is_ascii_whitespace":
        return { kind: "ok", val: { kind: "bool", v: cp === 0x09 || cp === 0x0a || cp === 0x0c || cp === 0x0d || cp === 0x20 } };
      default:
        break;
    }
  }

  // Range / RangeInclusive 实例方法
  if ((host === "Range" || host === "RangeInclusive") && recv.kind === "struct") {
    const sVal = recv.fields.start;
    const eVal = recv.fields.end;
    if (sVal !== undefined && eVal !== undefined && sVal.kind === "int" && eVal.kind === "int") {
      if (methodName === "is_empty") {
        const empty = host === "Range" ? sVal.v >= eVal.v : sVal.v > eVal.v;
        return { kind: "ok", val: { kind: "bool", v: empty } };
      }
      if (methodName === "contains") {
        const item = args[0];
        if (item !== undefined && item.kind === "int") {
          const hit = host === "Range"
            ? (item.v >= sVal.v && item.v < eVal.v)
            : (item.v >= sVal.v && item.v <= eVal.v);
          return { kind: "ok", val: { kind: "bool", v: hit } };
        }
      }
    }
  }

  return errOf("not_const_builtin", `编译期求值暂不支持内建方法 \`${host}.${methodName}\``, span);
}
