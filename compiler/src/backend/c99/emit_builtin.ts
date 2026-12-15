// ============================================================================
// backend/c99/emit_builtin —— C99 同步内建方法、容器辅助与自由函数代码生成
//
// 覆盖：整数/浮点/bool/char/String/str/literal/[]T/[N]T/Vec<T>/SlotBuf<T>/
//       Range/RangeInclusive/T?/ErrorValue/AnyError/FaultCode/通用合成方法/自由函数。
// FC-8：未识别的宿主/方法一律抛出 C99UnsupportedError，严禁静默降级。
// ============================================================================

import {
  lastTypeArgs,
  type TypeExpr,
  type TypeName,
} from "../../core/ast.ts";
import type { SourceSpan } from "../../frontend/span.ts";
import { nomName } from "../../sema/type_names.ts";
import { sanitizeCIdent } from "../lower/index.ts";
import { C99CodegenCtx, cConstPtr } from "./context.ts";
import {
  emitNullableIsSomeExpr,
  emitNullableNullExpr,
  emitNullableUnwrapExpr,
  emitNullableWrapExpr,
  emitResultErrExpr,
  emitResultOkExpr,
  ensureCloneFn,
  ensureDebugFn,
  ensureDefaultFn,
  ensureDisplayFn,
  ensureDisplayToStringFn,
  ensureDropFn,
  ensureEqFn,
  ensureFmtDispatchHelpers,
  ensureFmtWriteCharFn,
  ensureHashFn,
  ensureOrdFn,
  lookupErrorVariantMeta,
} from "./emit_decl.ts";
import { C99CodegenError, C99UnsupportedError } from "./types.ts";

export interface BuiltinCallArg {
  readonly expr: string;
  readonly ty: TypeExpr;
  readonly mode: "mut" | "own" | null;
}

const SIGNED_INT_TYPES = new Set(["i8", "i16", "i32", "i64", "isize"]);
const UNSIGNED_INT_TYPES = new Set(["u8", "u16", "u32", "u64", "usize"]);
const FLOAT_TYPES = new Set(["f32", "f64"]);

export function isSignedIntName(name: string): boolean {
  return SIGNED_INT_TYPES.has(name);
}

export function isUnsignedIntName(name: string): boolean {
  return UNSIGNED_INT_TYPES.has(name);
}

export function isIntTypeName(name: string): boolean {
  return SIGNED_INT_TYPES.has(name) || UNSIGNED_INT_TYPES.has(name);
}

export function isFloatTypeName(name: string): boolean {
  return FLOAT_TYPES.has(name);
}

export function intBitWidth(name: string, ptrBytes: 4 | 8): number {
  switch (name) {
    case "i8": case "u8": return 8;
    case "i16": case "u16": return 16;
    case "i32": case "u32": return 32;
    case "i64": case "u64": return 64;
    case "isize": case "usize": return ptrBytes * 8;
    default: return 64;
  }
}

function unsignedCTypeFor(name: string, ptrBytes: 4 | 8): string {
  switch (intBitWidth(name, ptrBytes)) {
    case 8: return "uint8_t";
    case 16: return "uint16_t";
    case 32: return "uint32_t";
    default: return "uint64_t";
  }
}

function intLimitsExpr(name: string, ptrBytes: 4 | 8): { min: string; max: string } {
  const bits = intBitWidth(name, ptrBytes);
  const signed = isSignedIntName(name);
  if (signed) {
    if (bits === 8) return { min: "INT8_MIN", max: "INT8_MAX" };
    if (bits === 16) return { min: "INT16_MIN", max: "INT16_MAX" };
    if (bits === 32) return { min: "INT32_MIN", max: "INT32_MAX" };
    return { min: "INT64_MIN", max: "INT64_MAX" };
  }
  if (bits === 8) return { min: "0u", max: "UINT8_MAX" };
  if (bits === 16) return { min: "0u", max: "UINT16_MAX" };
  if (bits === 32) return { min: "0u", max: "UINT32_MAX" };
  return { min: "0ULL", max: "UINT64_MAX" };
}

/** 延迟生成并缓存 Vec<T> 对应元素类型 T 的全部运行期操作函数族 */
export function ensureVecHelperPrefix(ctx: C99CodegenCtx, elemRawTy: TypeExpr): string {
  const elemTy = ctx.substType(elemRawTy);
  const elemDesc = ctx.lowerLayout(elemTy);
  const key = elemDesc.key;
  const cached = ctx.emittedVecHelpers.get(key);
  if (cached !== undefined) return cached;

  const prefix = `__jn_vec_${sanitizeCIdent(elemDesc.cTypeName)}`;
  ctx.emittedVecHelpers.set(key, prefix);

  const T = elemDesc.cTypeName;
  const stride = elemDesc.isZst ? 0 : elemDesc.cSize;
  const align = Math.max(elemDesc.align, 1);
  const optTy: TypeExpr = { kind: "TypeNullable", inner: elemTy, span: elemTy.span };
  const optDesc = ctx.lowerLayout(optTy);
  const elemDrop = ensureDropFn(ctx, elemTy);

  const fwd = [
    `extern jn_vec_t ${prefix}_with_cap(int64_t cap, const char* site);`,
    `extern void ${prefix}_reserve(jn_vec_t* v, int64_t extra, const char* site);`,
    `extern void ${prefix}_push(jn_vec_t* v, ${T} item, const char* site);`,
    `extern ${optDesc.cTypeName} ${prefix}_pop(jn_vec_t* v);`,
    `extern void ${prefix}_clear(jn_vec_t* v);`,
    `extern void ${prefix}_truncate(jn_vec_t* v, int64_t new_len, const char* site);`,
    `extern void ${prefix}_insert(jn_vec_t* v, int64_t idx, ${T} item, const char* site);`,
    `extern ${T} ${prefix}_remove(jn_vec_t* v, int64_t idx, const char* site);`,
    `extern void ${prefix}_swap(jn_vec_t* v, int64_t i, int64_t j, const char* site);`,
  ];
  ctx.bufCommonExterns.push(...fwd);

  const lines: string[] = [];
  // with_cap
  lines.push(`jn_vec_t ${prefix}_with_cap(int64_t cap, const char* site) {`);
  lines.push(`  if (cap < 0) __jn_panic_bad_length(cap, site);`);
  lines.push(`  if (cap == 0) return (jn_vec_t){ NULL, 0, 0 };`);
  if (stride === 0) {
    lines.push(`  return (jn_vec_t){ (void*)(uintptr_t)${align}u, 0, (intptr_t)cap };`);
  } else {
    lines.push(`  if ((uint64_t)cap > (uint64_t)(SIZE_MAX / (size_t)${stride}u)) __jn_fault_fatal(JN_FAULT_OUT_OF_MEMORY, "Vec capacity overflow", site);`);
    lines.push(`  void* mem = __jn_alloc_at((size_t)cap * (size_t)${stride}u, (size_t)${align}u, site);`);
    lines.push(`  return (jn_vec_t){ mem, 0, (intptr_t)cap };`);
  }
  lines.push(`}`);

  // reserve
  lines.push(`void ${prefix}_reserve(jn_vec_t* v, int64_t extra, const char* site) {`);
  lines.push(`  if (extra < 0) __jn_panic_bad_length(extra, site);`);
  lines.push(`  if (extra == 0) return;`);
  lines.push(`  if ((uint64_t)extra > (uint64_t)INTPTR_MAX - (uint64_t)v->len) __jn_fault_fatal(JN_FAULT_OUT_OF_MEMORY, "Vec length overflow", site);`);
  lines.push(`  intptr_t need = v->len + (intptr_t)extra;`);
  lines.push(`  if (need <= v->cap) return;`);
  lines.push(`  intptr_t ncap = v->cap > 0 ? v->cap : 4;`);
  lines.push(`  while (ncap < need) {`);
  lines.push(`    if (ncap > INTPTR_MAX / 2) { ncap = need; break; }`);
  lines.push(`    ncap *= 2;`);
  lines.push(`  }`);
  if (stride === 0) {
    lines.push(`  v->data = (void*)(uintptr_t)${align}u; v->cap = ncap;`);
  } else {
    lines.push(`  if ((size_t)ncap > SIZE_MAX / (size_t)${stride}u) __jn_fault_fatal(JN_FAULT_OUT_OF_MEMORY, "Vec capacity overflow", site);`);
    lines.push(`  size_t old_bytes = (size_t)v->cap * (size_t)${stride}u;`);
    lines.push(`  size_t new_bytes = (size_t)ncap * (size_t)${stride}u;`);
    lines.push(`  v->data = v->data == NULL ? __jn_alloc_at(new_bytes, (size_t)${align}u, site) : __jn_realloc_at(v->data, old_bytes, new_bytes, (size_t)${align}u, site);`);
    lines.push(`  v->cap = ncap;`);
  }
  lines.push(`}`);

  // push
  lines.push(`void ${prefix}_push(jn_vec_t* v, ${T} item, const char* site) {`);
  lines.push(`  ${prefix}_reserve(v, 1, site);`);
  if (!elemDesc.isZst) {
    lines.push(`  ((${T}*)v->data)[v->len] = item;`);
  } else {
    lines.push(`  (void)item;`);
  }
  lines.push(`  v->len += 1;`);
  lines.push(`}`);

  // pop
  lines.push(`${optDesc.cTypeName} ${prefix}_pop(jn_vec_t* v) {`);
  lines.push(`  if (v->len <= 0) return ${emitNullableNullExpr(ctx, optDesc)};`);
  lines.push(`  v->len -= 1;`);
  if (elemDesc.isZst) {
    lines.push(`  ${T} __z = { 0u };`);
    lines.push(`  return ${emitNullableWrapExpr("__z", optDesc)};`);
  } else {
    lines.push(`  ${T} __val = ((${T}*)v->data)[v->len];`);
    lines.push(`  return ${emitNullableWrapExpr("__val", optDesc)};`);
  }
  lines.push(`}`);

  // clear
  lines.push(`void ${prefix}_clear(jn_vec_t* v) {`);
  if (elemDrop !== null) {
    lines.push(`  for (intptr_t i = v->len - 1; i >= 0; i--) {`);
    if (elemDesc.isZst) lines.push(`    ${T} __z = { 0u }; ${elemDrop}(&__z);`);
    else lines.push(`    ${elemDrop}(&((${T}*)v->data)[i]);`);
    lines.push(`  }`);
  }
  lines.push(`  v->len = 0;`);
  lines.push(`}`);

  // truncate
  lines.push(`void ${prefix}_truncate(jn_vec_t* v, int64_t new_len, const char* site) {`);
  lines.push(`  if (new_len < 0) __jn_panic_bad_length(new_len, site);`);
  lines.push(`  if (new_len >= (int64_t)v->len) return;`);
  if (elemDrop !== null) {
    lines.push(`  for (intptr_t i = v->len - 1; i >= (intptr_t)new_len; i--) {`);
    if (elemDesc.isZst) lines.push(`    ${T} __z = { 0u }; ${elemDrop}(&__z);`);
    else lines.push(`    ${elemDrop}(&((${T}*)v->data)[i]);`);
    lines.push(`  }`);
  }
  lines.push(`  v->len = (intptr_t)new_len;`);
  lines.push(`}`);

  // insert
  lines.push(`void ${prefix}_insert(jn_vec_t* v, int64_t idx, ${T} item, const char* site) {`);
  lines.push(`  if (idx < 0 || idx > (int64_t)v->len) __jn_panic_oob(idx, (int64_t)v->len, site);`);
  lines.push(`  ${prefix}_reserve(v, 1, site);`);
  if (!elemDesc.isZst) {
    lines.push(`  ${T}* arr = (${T}*)v->data;`);
    lines.push(`  if ((intptr_t)idx < v->len) memmove(arr + idx + 1, arr + idx, (size_t)(v->len - (intptr_t)idx) * sizeof(${T}));`);
    lines.push(`  arr[idx] = item;`);
  } else {
    lines.push(`  (void)item;`);
  }
  lines.push(`  v->len += 1;`);
  lines.push(`}`);

  // remove
  lines.push(`${T} ${prefix}_remove(jn_vec_t* v, int64_t idx, const char* site) {`);
  lines.push(`  if (idx < 0 || idx >= (int64_t)v->len) __jn_panic_oob(idx, (int64_t)v->len, site);`);
  if (elemDesc.isZst) {
    lines.push(`  v->len -= 1;`);
    lines.push(`  ${T} __z = { 0u }; return __z;`);
  } else {
    lines.push(`  ${T}* arr = (${T}*)v->data;`);
    lines.push(`  ${T} out = arr[idx];`);
    lines.push(`  if ((intptr_t)idx + 1 < v->len) memmove(arr + idx, arr + idx + 1, (size_t)(v->len - (intptr_t)idx - 1) * sizeof(${T}));`);
    lines.push(`  v->len -= 1;`);
    lines.push(`  return out;`);
  }
  lines.push(`}`);

  // swap
  lines.push(`void ${prefix}_swap(jn_vec_t* v, int64_t i, int64_t j, const char* site) {`);
  lines.push(`  if (i < 0 || i >= (int64_t)v->len) __jn_panic_oob(i, (int64_t)v->len, site);`);
  lines.push(`  if (j < 0 || j >= (int64_t)v->len) __jn_panic_oob(j, (int64_t)v->len, site);`);
  if (!elemDesc.isZst) {
    lines.push(`  if (i != j) { ${T}* a = (${T}*)v->data; ${T} tmp = a[i]; a[i] = a[j]; a[j] = tmp; }`);
  }
  lines.push(`}`);

  ctx.bufHelpers.push(lines.join("\n"));
  return prefix;
}

/** 仅在实际调用 Vec<T>.extend_from_slice 时按需发射克隆扩展辅助（避免非 Clone 元素如 heap fn / heap dyn 触发 Clone 合成） */
function ensureVecExtendSliceFn(ctx: C99CodegenCtx, elemRawTy: TypeExpr): string {
  const elemTy = ctx.substType(elemRawTy);
  const elemDesc = ctx.lowerLayout(elemTy);
  const key = elemDesc.key;
  const cached = ctx.emittedVecExtendHelpers.get(key);
  if (cached !== undefined) return cached;

  const prefix = ensureVecHelperPrefix(ctx, elemTy);
  const fnName = `${prefix}_extend_slice`;
  ctx.emittedVecExtendHelpers.set(key, fnName);

  const T = elemDesc.cTypeName;
  const elemClone = ensureCloneFn(ctx, elemTy);
  ctx.bufCommonExterns.push(`extern void ${fnName}(jn_vec_t* v, jn_slice_t sl, const char* site);`);
  const lines: string[] = [
    `void ${fnName}(jn_vec_t* v, jn_slice_t sl, const char* site) {`,
    `  size_t n = (size_t)sl.meta;`,
    `  if (n == 0u) return;`,
    `  ${prefix}_reserve(v, (int64_t)n, site);`,
    `  for (size_t i = 0u; i < n; i++) {`,
  ];
  if (elemDesc.isZst) {
    lines.push(`    ${T} __z = { 0u }; ${prefix}_push(v, ${elemClone}(&__z), site);`);
  } else {
    lines.push(`    ${cConstPtr(T)} src = (${cConstPtr(T)})sl.data;`);
    lines.push(`    ((${T}*)v->data)[v->len] = ${elemClone}(&src[i]);`);
    lines.push(`    v->len += 1;`);
  }
  lines.push(`  }`, `}`);
  ctx.bufHelpers.push(lines.join("\n"));
  return fnName;
}

/** 延迟生成并缓存 SlotBuf<T> 对应元素类型 T 的全部运行期操作函数族（冻结 3P jn_slotbuf_t + 单块 [items, occupied]） */
export function ensureSlotBufHelperPrefix(ctx: C99CodegenCtx, elemRawTy: TypeExpr): string {
  const elemTy = ctx.substType(elemRawTy);
  const elemDesc = ctx.lowerLayout(elemTy);
  const key = elemDesc.key;
  const cached = ctx.emittedSlotBufHelpers.get(key);
  if (cached !== undefined) return cached;

  const prefix = `__jn_sbuf_${sanitizeCIdent(elemDesc.cTypeName)}`;
  ctx.emittedSlotBufHelpers.set(key, prefix);

  const T = elemDesc.cTypeName;
  const stride = elemDesc.isZst ? 0 : elemDesc.cSize;
  const align = Math.max(elemDesc.align, 1);
  const optTy: TypeExpr = { kind: "TypeNullable", inner: elemTy, span: elemTy.span };
  const optDesc = ctx.lowerLayout(optTy);
  const putTy: TypeName = { kind: "TypeName", path: ["SlotPut"], segArgs: [[elemTy]], span: elemTy.span };
  const putDesc = ctx.lowerLayout(putTy);
  const elemDrop = ensureDropFn(ctx, elemTy);

  const fwd = [
    `extern jn_slotbuf_t ${prefix}_new(int64_t cap, const char* site);`,
    `extern bool ${prefix}_is_occ(const jn_slotbuf_t* b, int64_t idx, const char* site);`,
    `extern ${putDesc.cTypeName} ${prefix}_put(jn_slotbuf_t* b, ${T} val);`,
    `extern ${optDesc.cTypeName} ${prefix}_take(jn_slotbuf_t* b, int64_t idx, const char* site);`,
    `extern ${optDesc.cTypeName} ${prefix}_set(jn_slotbuf_t* b, int64_t idx, ${T} val, const char* site);`,
    `extern void ${prefix}_swap(jn_slotbuf_t* b, int64_t i, int64_t j, const char* site);`,
    `extern void ${prefix}_clear(jn_slotbuf_t* b);`,
    `extern ${T}* ${prefix}_index_ptr(const jn_slotbuf_t* b, int64_t idx, const char* site);`,
  ];
  ctx.bufCommonExterns.push(...fwd);

  const lines: string[] = [];
  // new: 单块 [T items[cap], uint8_t occupied[cap]] + 溢出检查
  lines.push(`jn_slotbuf_t ${prefix}_new(int64_t cap, const char* site) {`);
  lines.push(`  if (cap < 0) __jn_panic_bad_length(cap, site);`);
  lines.push(`  if (cap == 0) return (jn_slotbuf_t){ NULL, 0, 0 };`);
  lines.push(`  size_t ucap = (size_t)cap;`);
  lines.push(`  if (ucap > (SIZE_MAX / (size_t)${stride + 1}u)) __jn_fault_fatal(JN_FAULT_OUT_OF_MEMORY, "SlotBuf capacity overflow", site);`);
  lines.push(`  size_t items_bytes = ucap * (size_t)${stride}u;`);
  lines.push(`  size_t total = items_bytes + ucap;`);
  lines.push(`  void* mem = __jn_alloc_at(total, (size_t)${align}u, site);`);
  lines.push(`  memset((uint8_t*)mem + items_bytes, 0, ucap);`);
  lines.push(`  return (jn_slotbuf_t){ mem, 0, (intptr_t)cap };`);
  lines.push(`}`);

  // is_occ
  lines.push(`bool ${prefix}_is_occ(const jn_slotbuf_t* b, int64_t idx, const char* site) {`);
  lines.push(`  if (idx < 0 || idx >= (int64_t)b->cap) __jn_panic_oob(idx, (int64_t)b->cap, site);`);
  lines.push(`  uint8_t* occ = (uint8_t*)b->data + (size_t)b->cap * (size_t)${stride}u;`);
  lines.push(`  return occ[idx] != 0u;`);
  lines.push(`}`);

  // put
  lines.push(`${putDesc.cTypeName} ${prefix}_put(jn_slotbuf_t* b, ${T} val) {`);
  lines.push(`  if (b->data != NULL && b->cap > 0) {`);
  lines.push(`    uint8_t* occ = (uint8_t*)b->data + (size_t)b->cap * (size_t)${stride}u;`);
  lines.push(`    for (intptr_t i = 0; i < b->cap; i++) {`);
  lines.push(`      if (occ[i] == 0u) {`);
  if (!elemDesc.isZst) {
    lines.push(`        ((${T}*)b->data)[i] = val;`);
  } else {
    lines.push(`        (void)val;`);
  }
  lines.push(`        occ[i] = 1u; b->len += 1;`);
  lines.push(`        ${putDesc.cTypeName} res; memset(&res, 0, sizeof(res)); res.tag = 0u; res.u.placed = i; return res;`);
  lines.push(`      }`);
  lines.push(`    }`);
  lines.push(`  }`);
  lines.push(`  ${putDesc.cTypeName} full; memset(&full, 0, sizeof(full)); full.tag = 1u;`);
  if (!elemDesc.isZst) lines.push(`  full.u.full = val;`);
  else lines.push(`  (void)val;`);
  lines.push(`  return full;`);
  lines.push(`}`);

  // take
  lines.push(`${optDesc.cTypeName} ${prefix}_take(jn_slotbuf_t* b, int64_t idx, const char* site) {`);
  lines.push(`  if (idx < 0 || idx >= (int64_t)b->cap) __jn_panic_oob(idx, (int64_t)b->cap, site);`);
  lines.push(`  uint8_t* occ = (uint8_t*)b->data + (size_t)b->cap * (size_t)${stride}u;`);
  lines.push(`  if (occ[idx] == 0u) return ${emitNullableNullExpr(ctx, optDesc)};`);
  lines.push(`  occ[idx] = 0u; b->len -= 1;`);
  if (elemDesc.isZst) {
    lines.push(`  ${T} __z = { 0u }; return ${emitNullableWrapExpr("__z", optDesc)};`);
  } else {
    lines.push(`  ${T} v = ((${T}*)b->data)[idx]; return ${emitNullableWrapExpr("v", optDesc)};`);
  }
  lines.push(`}`);

  // set（返回旧值 T?）
  lines.push(`${optDesc.cTypeName} ${prefix}_set(jn_slotbuf_t* b, int64_t idx, ${T} val, const char* site) {`);
  lines.push(`  if (idx < 0 || idx >= (int64_t)b->cap) __jn_panic_oob(idx, (int64_t)b->cap, site);`);
  lines.push(`  uint8_t* occ = (uint8_t*)b->data + (size_t)b->cap * (size_t)${stride}u;`);
  lines.push(`  if (occ[idx] != 0u) {`);
  if (elemDesc.isZst) {
    lines.push(`    (void)val; ${T} __z = { 0u }; return ${emitNullableWrapExpr("__z", optDesc)};`);
  } else {
    lines.push(`    ${T} old = ((${T}*)b->data)[idx]; ((${T}*)b->data)[idx] = val; return ${emitNullableWrapExpr("old", optDesc)};`);
  }
  lines.push(`  }`);
  if (!elemDesc.isZst) lines.push(`  ((${T}*)b->data)[idx] = val;`);
  else lines.push(`  (void)val;`);
  lines.push(`  occ[idx] = 1u; b->len += 1;`);
  lines.push(`  return ${emitNullableNullExpr(ctx, optDesc)};`);
  lines.push(`}`);

  // swap
  lines.push(`void ${prefix}_swap(jn_slotbuf_t* b, int64_t i, int64_t j, const char* site) {`);
  lines.push(`  if (i < 0 || i >= (int64_t)b->cap) __jn_panic_oob(i, (int64_t)b->cap, site);`);
  lines.push(`  if (j < 0 || j >= (int64_t)b->cap) __jn_panic_oob(j, (int64_t)b->cap, site);`);
  lines.push(`  if (i == j) return;`);
  lines.push(`  uint8_t* occ = (uint8_t*)b->data + (size_t)b->cap * (size_t)${stride}u;`);
  lines.push(`  uint8_t oi = occ[i], oj = occ[j]; occ[i] = oj; occ[j] = oi;`);
  if (!elemDesc.isZst) {
    lines.push(`  ${T}* arr = (${T}*)b->data;`);
    lines.push(`  if (oi != 0u && oj != 0u) { ${T} t = arr[i]; arr[i] = arr[j]; arr[j] = t; }`);
    lines.push(`  else if (oi != 0u) { arr[j] = arr[i]; }`);
    lines.push(`  else if (oj != 0u) { arr[i] = arr[j]; }`);
  }
  lines.push(`}`);

  // clear
  lines.push(`void ${prefix}_clear(jn_slotbuf_t* b) {`);
  lines.push(`  if (b->data == NULL || b->cap <= 0) return;`);
  lines.push(`  uint8_t* occ = (uint8_t*)b->data + (size_t)b->cap * (size_t)${stride}u;`);
  if (elemDrop !== null) {
    lines.push(`  for (intptr_t i = b->cap - 1; i >= 0; i--) {`);
    lines.push(`    if (occ[i] != 0u) {`);
    if (elemDesc.isZst) lines.push(`      ${T} __z = { 0u }; ${elemDrop}(&__z);`);
    else lines.push(`      ${elemDrop}(&((${T}*)b->data)[i]);`);
    lines.push(`      occ[i] = 0u;`);
    lines.push(`    }`);
    lines.push(`  }`);
  } else {
    lines.push(`  memset(occ, 0, (size_t)b->cap);`);
  }
  lines.push(`  b->len = 0;`);
  lines.push(`}`);

  // index_ptr（索引空槽按越界故障处理）
  lines.push(`${T}* ${prefix}_index_ptr(const jn_slotbuf_t* b, int64_t idx, const char* site) {`);
  lines.push(`  if (idx < 0 || idx >= (int64_t)b->cap) __jn_panic_oob(idx, (int64_t)b->cap, site);`);
  lines.push(`  uint8_t* occ = (uint8_t*)b->data + (size_t)b->cap * (size_t)${stride}u;`);
  lines.push(`  if (occ[idx] == 0u) __jn_panic_oob(idx, (int64_t)b->len, site);`);
  if (elemDesc.isZst) {
    lines.push(`  static ${T} __z_dummy = { 0u }; return &__z_dummy;`);
  } else {
    lines.push(`  return &((${T}*)b->data)[idx];`);
  }
  lines.push(`}`);

  ctx.bufHelpers.push(lines.join("\n"));
  return prefix;
}

/** 延迟生成并缓存 InlineBuf<T, const N> 对应 (T, N) 的全部运行期操作函数族（P-39：零堆分配，活前缀 [0, len)） */
export function ensureInlineBufHelperPrefix(ctx: C99CodegenCtx, ibRawTy: TypeExpr): string {
  const ibTy = ctx.substType(ibRawTy);
  const ibDesc = ctx.lowerLayout(ibTy);
  const key = ibDesc.key;
  const cached = ctx.emittedInlineBufHelpers.get(key);
  if (cached !== undefined) return cached;

  const elemTy = ibTy.kind === "TypeName" ? ctx.substType(lastTypeArgs(ibTy)[0]!) : ibTy;
  const elemDesc = ctx.lowerLayout(elemTy);
  const optTy: TypeExpr = { kind: "TypeNullable", inner: elemTy, span: ibTy.span };
  const optDesc = ctx.lowerLayout(optTy);
  const putTy: TypeExpr = { kind: "TypeName", path: ["SlotPut"], segArgs: [[elemTy]], span: ibTy.span };
  const putDesc = ctx.lowerLayout(putTy);
  const prefix = `__jn_ib_${sanitizeCIdent(ibDesc.cTypeName)}`;
  ctx.emittedInlineBufHelpers.set(key, prefix);

  const IB = ibDesc.cTypeName;
  const T = elemDesc.cTypeName;
  const cap = ibDesc.inlineBufCap ?? 0;
  const hasData = ibDesc.inlineBufHasDataField === true;
  const elemDrop = ensureDropFn(ctx, elemTy);

  ctx.bufCommonExterns.push(
    `extern void ${prefix}_push(${IB}* b, ${T} item, const char* site);`,
    `extern ${putDesc.cTypeName} ${prefix}_try_push(${IB}* b, ${T} item);`,
    `extern ${optDesc.cTypeName} ${prefix}_pop(${IB}* b);`,
    `extern void ${prefix}_clear(${IB}* b);`,
    `extern void ${prefix}_truncate(${IB}* b, int64_t new_len, const char* site);`,
    `extern void ${prefix}_insert(${IB}* b, int64_t idx, ${T} item, const char* site);`,
    `extern ${putDesc.cTypeName} ${prefix}_try_insert(${IB}* b, int64_t idx, ${T} item, const char* site);`,
    `extern ${T} ${prefix}_remove(${IB}* b, int64_t idx, const char* site);`,
    `extern void ${prefix}_swap(${IB}* b, int64_t i, int64_t j, const char* site);`,
  );

  const lines: string[] = [];

  // push（满容抛 BAD_LENGTH，先析构传入 own item 防泄漏）
  lines.push(`void ${prefix}_push(${IB}* b, ${T} item, const char* site) {`);
  lines.push(`  if ((int64_t)b->len >= ${cap}LL) {`);
  if (elemDrop !== null) lines.push(`    ${elemDrop}(&item);`);
  else lines.push(`    (void)item;`);
  lines.push(`    __jn_panic_bad_length((int64_t)b->len + 1LL, site);`);
  lines.push(`  }`);
  if (hasData) {
    lines.push(`  b->data[b->len] = item;`);
  } else {
    lines.push(`  (void)item;`);
  }
  lines.push(`  b->len += 1;`);
  lines.push(`}`);

  // try_push（满容原样退回 SlotPut.Full(item)，不析构）
  lines.push(`${putDesc.cTypeName} ${prefix}_try_push(${IB}* b, ${T} item) {`);
  lines.push(`  if ((int64_t)b->len >= ${cap}LL) {`);
  lines.push(`    ${putDesc.cTypeName} full; memset(&full, 0, sizeof(full)); full.tag = 1u;`);
  if (!elemDesc.isZst) lines.push(`    full.u.full = item;`);
  else lines.push(`    (void)item;`);
  lines.push(`    return full;`);
  lines.push(`  }`);
  lines.push(`  intptr_t idx = (intptr_t)b->len;`);
  if (hasData) {
    lines.push(`  b->data[idx] = item;`);
  } else {
    lines.push(`  (void)item;`);
  }
  lines.push(`  b->len += 1;`);
  lines.push(`  ${putDesc.cTypeName} res; memset(&res, 0, sizeof(res)); res.tag = 0u; res.u.placed = idx; return res;`);
  lines.push(`}`);

  // pop
  lines.push(`${optDesc.cTypeName} ${prefix}_pop(${IB}* b) {`);
  lines.push(`  if (b->len <= 0) return ${emitNullableNullExpr(ctx, optDesc)};`);
  lines.push(`  intptr_t idx = (intptr_t)b->len - 1;`);
  if (hasData) {
    lines.push(`  ${T} __val = b->data[idx];`);
    lines.push(`  memset(&b->data[idx], 0, sizeof(${T}));`);
    lines.push(`  b->len = idx;`);
    lines.push(`  return ${emitNullableWrapExpr("__val", optDesc)};`);
  } else {
    lines.push(`  b->len = idx;`);
    lines.push(`  ${T} __z = { 0u };`);
    lines.push(`  return ${emitNullableWrapExpr("__z", optDesc)};`);
  }
  lines.push(`}`);

  // clear（先缩 len 再 LIFO 析构并清零空位）
  lines.push(`void ${prefix}_clear(${IB}* b) {`);
  if (elemDrop !== null && hasData) {
    lines.push(`  while (b->len > 0) {`);
    lines.push(`    intptr_t __i = (intptr_t)b->len - 1;`);
    lines.push(`    ${T} __tmp = b->data[__i];`);
    lines.push(`    memset(&b->data[__i], 0, sizeof(${T}));`);
    lines.push(`    b->len = __i;`);
    lines.push(`    ${elemDrop}(&__tmp);`);
    lines.push(`  }`);
  } else if (elemDrop !== null && elemDesc.isZst) {
    lines.push(`  while (b->len > 0) {`);
    lines.push(`    b->len -= 1;`);
    lines.push(`    ${T} __z = { 0u }; ${elemDrop}(&__z);`);
    lines.push(`  }`);
  } else {
    lines.push(`  b->len = 0;`);
  }
  lines.push(`}`);

  // truncate（requires len >= 0 -> BAD_LENGTH；new_len >= len 无操作，与 slots.jni / jrt / R05 §7.1 Vec.truncate 一致）
  lines.push(`void ${prefix}_truncate(${IB}* b, int64_t new_len, const char* site) {`);
  lines.push(`  if (new_len < 0) __jn_panic_bad_length(new_len, site);`);
  lines.push(`  if (new_len >= (int64_t)b->len) return;`);
  if (elemDrop !== null && hasData) {
    lines.push(`  while ((int64_t)b->len > new_len) {`);
    lines.push(`    intptr_t __i = (intptr_t)b->len - 1;`);
    lines.push(`    ${T} __tmp = b->data[__i];`);
    lines.push(`    memset(&b->data[__i], 0, sizeof(${T}));`);
    lines.push(`    b->len = __i;`);
    lines.push(`    ${elemDrop}(&__tmp);`);
    lines.push(`  }`);
  } else if (elemDrop !== null && elemDesc.isZst) {
    lines.push(`  while ((int64_t)b->len > new_len) {`);
    lines.push(`    b->len -= 1;`);
    lines.push(`    ${T} __z = { 0u }; ${elemDrop}(&__z);`);
    lines.push(`  }`);
  } else {
    lines.push(`  b->len = (intptr_t)new_len;`);
  }
  lines.push(`}`);

  // insert（先判 0 <= idx <= len 抛 OOB，再判 len < cap 抛 BAD_LENGTH；故障前均析构 own item）
  lines.push(`void ${prefix}_insert(${IB}* b, int64_t idx, ${T} item, const char* site) {`);
  lines.push(`  if (idx < 0 || idx > (int64_t)b->len) {`);
  if (elemDrop !== null) lines.push(`    ${elemDrop}(&item);`);
  else lines.push(`    (void)item;`);
  lines.push(`    __jn_panic_oob(idx, (int64_t)b->len, site);`);
  lines.push(`  }`);
  lines.push(`  if ((int64_t)b->len >= ${cap}LL) {`);
  if (elemDrop !== null) lines.push(`    ${elemDrop}(&item);`);
  else lines.push(`    (void)item;`);
  lines.push(`    __jn_panic_bad_length((int64_t)b->len + 1LL, site);`);
  lines.push(`  }`);
  if (hasData) {
    lines.push(`  if ((intptr_t)idx < (intptr_t)b->len) memmove(&b->data[idx + 1], &b->data[idx], (size_t)((intptr_t)b->len - (intptr_t)idx) * sizeof(${T}));`);
    lines.push(`  b->data[idx] = item;`);
  } else {
    lines.push(`  (void)item;`);
  }
  lines.push(`  b->len += 1;`);
  lines.push(`}`);

  // try_insert（先判 0 <= idx <= len 抛 OOB，再判满容返回 SlotPut.Full(item)）
  lines.push(`${putDesc.cTypeName} ${prefix}_try_insert(${IB}* b, int64_t idx, ${T} item, const char* site) {`);
  lines.push(`  if (idx < 0 || idx > (int64_t)b->len) {`);
  if (elemDrop !== null) lines.push(`    ${elemDrop}(&item);`);
  else lines.push(`    (void)item;`);
  lines.push(`    __jn_panic_oob(idx, (int64_t)b->len, site);`);
  lines.push(`  }`);
  lines.push(`  if ((int64_t)b->len >= ${cap}LL) {`);
  lines.push(`    ${putDesc.cTypeName} full; memset(&full, 0, sizeof(full)); full.tag = 1u;`);
  if (!elemDesc.isZst) lines.push(`    full.u.full = item;`);
  else lines.push(`    (void)item;`);
  lines.push(`    return full;`);
  lines.push(`  }`);
  if (hasData) {
    lines.push(`  if ((intptr_t)idx < (intptr_t)b->len) memmove(&b->data[idx + 1], &b->data[idx], (size_t)((intptr_t)b->len - (intptr_t)idx) * sizeof(${T}));`);
    lines.push(`  b->data[idx] = item;`);
  } else {
    lines.push(`  (void)item;`);
  }
  lines.push(`  b->len += 1;`);
  lines.push(`  ${putDesc.cTypeName} res; memset(&res, 0, sizeof(res)); res.tag = 0u; res.u.placed = (intptr_t)idx; return res;`);
  lines.push(`}`);

  // remove
  lines.push(`${T} ${prefix}_remove(${IB}* b, int64_t idx, const char* site) {`);
  lines.push(`  if (idx < 0 || idx >= (int64_t)b->len) __jn_panic_oob(idx, (int64_t)b->len, site);`);
  if (hasData) {
    lines.push(`  ${T} out = b->data[idx];`);
    lines.push(`  if ((intptr_t)idx + 1 < (intptr_t)b->len) memmove(&b->data[idx], &b->data[idx + 1], (size_t)((intptr_t)b->len - (intptr_t)idx - 1) * sizeof(${T}));`);
    lines.push(`  b->len -= 1;`);
    lines.push(`  memset(&b->data[b->len], 0, sizeof(${T}));`);
    lines.push(`  return out;`);
  } else {
    lines.push(`  b->len -= 1;`);
    lines.push(`  ${T} __z = { 0u }; return __z;`);
  }
  lines.push(`}`);

  // swap
  lines.push(`void ${prefix}_swap(${IB}* b, int64_t i, int64_t j, const char* site) {`);
  lines.push(`  if (i < 0 || i >= (int64_t)b->len) __jn_panic_oob(i, (int64_t)b->len, site);`);
  lines.push(`  if (j < 0 || j >= (int64_t)b->len) __jn_panic_oob(j, (int64_t)b->len, site);`);
  if (hasData) {
    lines.push(`  if (i != j) { ${T} tmp = b->data[i]; b->data[i] = b->data[j]; b->data[j] = tmp; }`);
  }
  lines.push(`}`);

  ctx.bufHelpers.push(lines.join("\n"));
  return prefix;
}

/** 发射内建自由函数调用（返回 C 表达式字符串；非内建返回 null） */
export function tryEmitBuiltinFreeCall(
  ctx: C99CodegenCtx,
  fnName: string,
  args: readonly BuiltinCallArg[],
  resultTy: TypeExpr,
  span: SourceSpan,
): string | null {
  const site = ctx.siteLit(span);
  switch (fnName) {
    case "print":
    case "println": {
      const nl = fnName === "println" ? "true" : "false";
      if (args.length === 0) {
        ctx.emitLine(`__jn_print_str(__jn_str_empty(), ${nl});`);
      } else {
        const a0 = args[0]!;
        const aTy = ctx.substType(a0.ty);
        const an = aTy.kind === "TypeName" ? nomName(aTy) : "";
        if (an === "String" || an === "str" || an === "literal") {
          ctx.emitLine(`__jn_print_str(${a0.expr}, ${nl});`);
        } else if (isSignedIntName(an)) {
          const s = ctx.nextTmp("__pr_");
          ctx.emitLine(`jn_str_t ${s} = __jn_str_to_string_i64((int64_t)(${a0.expr}));`);
          ctx.emitLine(`__jn_print_str(${s}, ${nl}); __jn_str_release(${s});`);
        } else if (isUnsignedIntName(an)) {
          const s = ctx.nextTmp("__pr_");
          ctx.emitLine(`jn_str_t ${s} = __jn_str_to_string_u64((uint64_t)(${a0.expr}));`);
          ctx.emitLine(`__jn_print_str(${s}, ${nl}); __jn_str_release(${s});`);
        } else if (an === "f32") {
          const s = ctx.nextTmp("__pr_");
          ctx.emitLine(`jn_str_t ${s} = __jn_str_to_string_f32((float)(${a0.expr}));`);
          ctx.emitLine(`__jn_print_str(${s}, ${nl}); __jn_str_release(${s});`);
        } else if (an === "f64") {
          const s = ctx.nextTmp("__pr_");
          ctx.emitLine(`jn_str_t ${s} = __jn_str_to_string_f64((double)(${a0.expr}));`);
          ctx.emitLine(`__jn_print_str(${s}, ${nl}); __jn_str_release(${s});`);
        } else if (an === "bool") {
          const s = ctx.nextTmp("__pr_");
          ctx.emitLine(`jn_str_t ${s} = __jn_str_to_string_bool(${a0.expr});`);
          ctx.emitLine(`__jn_print_str(${s}, ${nl}); __jn_str_release(${s});`);
        } else if (an === "char") {
          const s = ctx.nextTmp("__pr_");
          ctx.emitLine(`jn_str_t ${s} = __jn_str_to_string_char(${a0.expr});`);
          ctx.emitLine(`__jn_print_str(${s}, ${nl}); __jn_str_release(${s});`);
        } else {
          throw new C99UnsupportedError("BUILTIN_PRINT_ARG", `print(${an})`, "C99-2a", "不支持的 print 参数类型", span);
        }
      }
      return "/*void*/0";
    }

    case "assert": {
      const cond = args[0]?.expr ?? "false";
      if (args.length >= 2) {
        const msgTmp = ctx.nextTmp("__amsg_");
        ctx.emitLine(`jn_str_t ${msgTmp} = ${args[1]!.expr};`);
        ctx.emitLine(`if (!(${cond})) __jn_fault_recoverable(JN_FAULT_CONTRACT_VIOLATION, (const char*)${msgTmp}.ptr, ${site});`);
      } else {
        ctx.emitLine(`(void)__jn_assert_fail_helper((${cond}), "assertion failed", ${site});`);
      }
      return "/*void*/0";
    }

    case "dyn_type_id": {
      const d = args[0]!;
      return `((${d.expr}).vtable != NULL ? ((const jn_vtable_hdr_t*)(${d.expr}).vtable)->type_id : 0ULL)`;
    }

    case "enable_dynamic_pool": {
      ctx.emitLine(`__jn_lit_enable_dynamic_pool();`);
      return "/*void*/0";
    }

    case "get_literal": {
      const s = args[0]!;
      const resDesc = ctx.lowerLayout(resultTy);
      const out = ctx.nextTmp("__glit_");
      const src = ctx.nextTmp("__glsrc_");
      ctx.emitLine(`jn_str_t ${src} = ${s.expr};`);
      ctx.emitLine(`jn_str_t ${out} = ${emitNullableNullExpr(ctx, resDesc)};`);
      ctx.emitLine(`{ jn_str_t __tmp = __jn_str_empty(); if (__jn_lit_get(${src}.ptr, jn_str_len(${src}), &__tmp)) ${out} = __tmp; }`);
      return out;
    }

    case "create_literal": {
      const s = args[0]!;
      const resDesc = ctx.lowerLayout(resultTy);
      const out = ctx.nextTmp("__clit_");
      const src = ctx.nextTmp("__clsrc_");
      const disabledMeta = lookupErrorVariantMeta(ctx, "LiteralError", "DynamicLiteralPoolDisabled");
      const invalidMeta = lookupErrorVariantMeta(ctx, "LiteralError", "InvalidUtf8");
      ctx.emitLine(`jn_str_t ${src} = ${s.expr};`);
      ctx.emitLine(`${resDesc.cTypeName} ${out}; memset(&${out}, 0, sizeof(${out}));`);
      ctx.emitLine(`{`);
      ctx.emitLine(`  jn_str_t __tmp = __jn_str_empty();`);
      ctx.emitLine(`  int __rc = __jn_lit_create(${src}.ptr, jn_str_len(${src}), &__tmp);`);
      ctx.emitLine(`  if (__rc == 0) { ${out} = ${emitResultOkExpr("__tmp", resDesc)}; }`);
      ctx.emitLine(`  else if (__rc == -1) { jn_error_t __e = { 0x${disabledMeta.code.toString(16).padStart(16, "0")}ULL, 0LL }; ${out} = ${emitResultErrExpr("__e", resDesc)}; }`);
      ctx.emitLine(`  else { jn_error_t __e = { 0x${invalidMeta.code.toString(16).padStart(16, "0")}ULL, 0LL }; ${out} = ${emitResultErrExpr("__e", resDesc)}; }`);
      ctx.emitLine(`}`);
      return out;
    }

    case "panic":
    case "unreachable": {
      ctx.emitLine(`__jn_fault_recoverable(JN_FAULT_CONTRACT_VIOLATION, "${fnName}", ${site});`);
      return "/*never*/0";
    }

    default:
      return null;
  }
}

/** 发射内建静态关联函数调用（如 `String.from_str`、`Vec.new`、`SlotBuf.new`、`char.from_u32`、`T.default`、`i32.from_le_bytes`）；实参惰性求值，返回 null 前零语句发射 */
export function tryEmitBuiltinStaticCall(
  ctx: C99CodegenCtx,
  hostTy: TypeExpr,
  methodName: string,
  argCount: number,
  emitArgs: () => readonly BuiltinCallArg[],
  getResultTy: () => TypeExpr,
  span: SourceSpan,
): string | null {
  const h = ctx.substType(hostTy);
  const site = ctx.siteLit(span);

  // 任意类型的 default()
  if (methodName === "default" && argCount === 0) {
    const resTy = ctx.substType(getResultTy());
    const fn = ensureDefaultFn(ctx, resTy);
    return `${fn}()`;
  }

  if (h.kind !== "TypeName") return null;
  const hostName = nomName(h);

  // Vec<T> 静态构造
  if (hostName === "Vec") {
    const resTy = ctx.substType(getResultTy());
    const elemTy = resTy.kind === "TypeName" ? (lastTypeArgs(resTy)[0] ?? lastTypeArgs(h)[0]) : lastTypeArgs(h)[0];
    if (elemTy === undefined) throw new C99CodegenError("VEC_MISSING_ELEM", `Vec.${methodName} 缺少元素类型实参`, span);
    const prefix = ensureVecHelperPrefix(ctx, elemTy);
    if (methodName === "new") return `((jn_vec_t){ NULL, 0, 0 })`;
    if (methodName === "with_capacity") {
      const args = emitArgs();
      return `${prefix}_with_cap((int64_t)(${args[0]!.expr}), ${site})`;
    }
    throw new C99UnsupportedError("BUILTIN_VEC_METHOD", `Vec.${methodName}`, "C99-2a", `未支持的 Vec 静态方法：${methodName}`, span);
  }

  // InlineBuf<T, const N> 静态构造（零堆分配，全零初始化）
  if (hostName === "InlineBuf") {
    const resTy = ctx.substType(getResultTy());
    const targetTy = resTy.kind === "TypeName" && nomName(resTy) === "InlineBuf" ? resTy : h;
    const ibDesc = ctx.lowerLayout(targetTy);
    if (methodName === "new") {
      const tmp = ctx.nextTmp("__ibn_");
      ctx.emitLine(`${ibDesc.cTypeName} ${tmp}; memset(&${tmp}, 0, sizeof(${tmp}));`);
      return tmp;
    }
    throw new C99UnsupportedError("BUILTIN_INLINEBUF_METHOD", `InlineBuf.${methodName}`, "C99-2a", `未支持的 InlineBuf 静态方法：${methodName}`, span);
  }

  // SlotBuf<T> 静态构造
  if (hostName === "SlotBuf") {
    const resTy = ctx.substType(getResultTy());
    const elemTy = resTy.kind === "TypeName" ? (lastTypeArgs(resTy)[0] ?? lastTypeArgs(h)[0]) : lastTypeArgs(h)[0];
    if (elemTy === undefined) throw new C99CodegenError("SLOTBUF_MISSING_ELEM", `SlotBuf.${methodName} 缺少元素类型实参`, span);
    const prefix = ensureSlotBufHelperPrefix(ctx, elemTy);
    if (methodName === "new") {
      const args = emitArgs();
      return `${prefix}_new((int64_t)(${args[0]!.expr}), ${site})`;
    }
    throw new C99UnsupportedError("BUILTIN_SLOTBUF_METHOD", `SlotBuf.${methodName}`, "C99-2a", `未支持的 SlotBuf 静态方法：${methodName}`, span);
  }

  // literal.enable_dynamic_pool()
  if (hostName === "literal") {
    if (methodName === "enable_dynamic_pool") {
      ctx.emitLine(`__jn_lit_enable_dynamic_pool();`);
      return "/*void*/0";
    }
    throw new C99UnsupportedError("BUILTIN_LITERAL_METHOD", `literal.${methodName}`, "C99-2a", `未支持的 literal 静态方法：${methodName}`, span);
  }

  // StringBuf 静态构造
  if (hostName === "StringBuf") {
    if (methodName === "new") return `__jn_strbuf_new()`;
    if (methodName === "with_capacity") {
      const args = emitArgs();
      return `__jn_strbuf_with_capacity((int64_t)(${args[0]!.expr}))`;
    }
    if (methodName === "from_str") {
      const args = emitArgs();
      return `__jn_strbuf_from_str(${args[0]!.expr})`;
    }
    throw new C99UnsupportedError("BUILTIN_STRBUF_METHOD", `StringBuf.${methodName}`, "C99-2a", `未支持的 StringBuf 静态方法：${methodName}`, span);
  }

  // String 静态构造
  if (hostName === "String") {
    if (methodName === "new") return `__jn_str_empty()`;
    if (methodName === "from_str") {
      const args = emitArgs();
      return `__jn_str_from_view(${args[0]!.expr})`;
    }
    if (methodName === "from_utf8_lossy") {
      const args = emitArgs();
      const sl = ctx.nextTmp("__sl_");
      ctx.emitLine(`jn_slice_t ${sl} = ${args[0]!.expr};`);
      return `__jn_str_from_utf8_lossy((const uint8_t*)${sl}.data, (size_t)${sl}.meta)`;
    }
    if (methodName === "from_utf8") {
      const resTy = ctx.substType(getResultTy());
      const args = emitArgs();
      const resDesc = ctx.lowerLayout(resTy);
      const sl = ctx.nextTmp("__sl_");
      const out = ctx.nextTmp("__u8r_");
      const errMeta = lookupErrorVariantMeta(ctx, "StrError", "InvalidUtf8");
      ctx.emitLine(`jn_slice_t ${sl} = ${args[0]!.expr};`);
      ctx.emitLine(`${resDesc.cTypeName} ${out}; memset(&${out}, 0, sizeof(${out}));`);
      ctx.emitLine(`{ jn_str_t __s = __jn_str_empty(); if (__jn_str_from_utf8((const uint8_t*)${sl}.data, (size_t)${sl}.meta, &__s)) { ${out} = ${emitResultOkExpr("__s", resDesc)}; } else { jn_error_t __e = { 0x${errMeta.code.toString(16).padStart(16, "0")}ULL, 0LL }; ${out} = ${emitResultErrExpr("__e", resDesc)}; } }`);
      return out;
    }
    throw new C99UnsupportedError("BUILTIN_STRING_METHOD", `String.${methodName}`, "C99-2a", `未支持的 String 静态方法：${methodName}`, span);
  }

  // char.from_u32
  if (hostName === "char") {
    if (methodName === "from_u32") {
      const resTy = ctx.substType(getResultTy());
      const args = emitArgs();
      const optDesc = ctx.lowerLayout(resTy);
      const u = ctx.nextTmp("__cp_");
      const out = ctx.nextTmp("__ch_");
      ctx.emitLine(`uint32_t ${u} = (uint32_t)(${args[0]!.expr});`);
      ctx.emitLine(`uint32_t ${out} = (${u} <= 0x10FFFFu && !(${u} >= 0xD800u && ${u} <= 0xDFFFu)) ? ${u} : ${emitNullableNullExpr(ctx, optDesc)};`);
      return out;
    }
    throw new C99UnsupportedError("BUILTIN_CHAR_METHOD", `char.${methodName}`, "C99-2a", `未支持的 char 静态方法：${methodName}`, span);
  }

  // 标量整数 / 浮点静态构造（from_le_bytes / from_be_bytes / from_bits）
  if (isIntTypeName(hostName)) {
    const desc = ctx.lowerLayout(h);
    const nBytes = desc.logicalSize;
    const uCType = unsignedCTypeFor(hostName, ctx.ptrBytes);
    if (methodName === "from_le_bytes" || methodName === "from_be_bytes") {
      const args = emitArgs();
      const arr = ctx.nextTmp("__ba_");
      const acc = ctx.nextTmp("__bacc_");
      const out = ctx.nextTmp("__bout_");
      const aDesc = ctx.lowerLayout(args[0]!.ty);
      ctx.emitLine(`${aDesc.cTypeName} ${arr} = ${args[0]!.expr};`);
      ctx.emitLine(`${uCType} ${acc} = 0;`);
      for (let i = 0; i < nBytes; i += 1) {
        const shift = methodName === "from_le_bytes" ? i * 8 : (nBytes - 1 - i) * 8;
        ctx.emitLine(`${acc} |= ((${uCType})${arr}.items[${i}]) << ${shift}u;`);
      }
      ctx.emitLine(`${desc.cTypeName} ${out}; memcpy(&${out}, &${acc}, sizeof(${out}));`);
      return out;
    }
  }

  if (isFloatTypeName(hostName)) {
    const is32 = hostName === "f32";
    const cT = is32 ? "float" : "double";
    const uT = is32 ? "uint32_t" : "uint64_t";
    const nBytes = is32 ? 4 : 8;
    if (methodName === "from_bits") {
      const args = emitArgs();
      const bits = ctx.nextTmp("__fb_");
      const out = ctx.nextTmp("__fv_");
      ctx.emitLine(`${uT} ${bits} = (${uT})(${args[0]!.expr});`);
      ctx.emitLine(`${cT} ${out}; memcpy(&${out}, &${bits}, sizeof(${out}));`);
      return out;
    }
    if (methodName === "from_le_bytes" || methodName === "from_be_bytes") {
      const args = emitArgs();
      const arr = ctx.nextTmp("__fba_");
      const acc = ctx.nextTmp("__fbacc_");
      const out = ctx.nextTmp("__fbout_");
      const aDesc = ctx.lowerLayout(args[0]!.ty);
      ctx.emitLine(`${aDesc.cTypeName} ${arr} = ${args[0]!.expr};`);
      ctx.emitLine(`${uT} ${acc} = 0;`);
      for (let i = 0; i < nBytes; i += 1) {
        const shift = methodName === "from_le_bytes" ? i * 8 : (nBytes - 1 - i) * 8;
        ctx.emitLine(`${acc} |= ((${uT})${arr}.items[${i}]) << ${shift}u;`);
      }
      ctx.emitLine(`${cT} ${out}; memcpy(&${out}, &${acc}, sizeof(${out}));`);
      return out;
    }
  }

  return null;
}

/**
 * 发射内建实例方法调用：
 * - `recvExpr`: 接收者值表达式（对于需 `mut self` 的方法另提供 `recvPtrExpr` 指向接收者存储位置）
 * - 未匹配到任何内建方法时返回 `null`（由调用方检查用户方法或报 FC-8）
 */
export function tryEmitBuiltinInstanceCall(
  ctx: C99CodegenCtx,
  recvExpr: string,
  recvPtrExpr: string | null,
  recvRawTy: TypeExpr,
  methodName: string,
  args: readonly BuiltinCallArg[],
  resultTy: TypeExpr,
  span: SourceSpan,
): string | null {
  const recvTy = ctx.substType(recvRawTy);
  const resTy = ctx.substType(resultTy);
  const site = ctx.siteLit(span);

  // 1. 可空类型 T? 的内建方法
  if (recvTy.kind === "TypeNullable") {
    const desc = ctx.lowerLayout(recvTy);
    if (methodName === "take") {
      if (recvPtrExpr === null) throw new C99CodegenError("OPT_TAKE_NO_ADDR", `T?.take() 需要可寻址 mut 接收者`, span);
      const out = ctx.nextTmp("__otk_");
      ctx.emitLine(`${desc.cTypeName} ${out} = *(${recvPtrExpr});`);
      ctx.emitLine(`*(${recvPtrExpr}) = ${emitNullableNullExpr(ctx, desc)};`);
      return out;
    }
    if (methodName === "is_some") return emitNullableIsSomeExpr(ctx, recvExpr, desc);
    if (methodName === "is_none") return `(!(${emitNullableIsSomeExpr(ctx, recvExpr, desc)}))`;
    if (methodName === "unwrap_or") {
      const tmp = ctx.nextTmp("__ouo_");
      ctx.emitLine(`${desc.cTypeName} ${tmp} = ${recvExpr};`);
      return `(${emitNullableIsSomeExpr(ctx, tmp, desc)} ? ${emitNullableUnwrapExpr(tmp, desc)} : (${args[0]!.expr}))`;
    }
  }

  // 2. 切片 []T / mut []T 方法
  if (recvTy.kind === "TypeSlice") {
    const elemTy = ctx.substType(recvTy.elem);
    const elemDesc = ctx.lowerLayout(elemTy);
    const stride = elemDesc.isZst ? 0 : elemDesc.cSize;
    if (methodName === "len") return `((jn_isize_t)(${recvExpr}).meta)`;
    if (methodName === "is_empty") return `((${recvExpr}).meta == 0u)`;
    if (methodName === "as_slice" || methodName === "as_mut_slice") return `(${recvExpr})`;
    if (methodName === "get") {
      const sl = ctx.nextTmp("__slg_");
      const idx = ctx.nextTmp("__sli_");
      const resDesc = ctx.lowerLayout(resTy);
      const out = ctx.nextTmp("__slgr_");
      const oobMeta = lookupErrorVariantMeta(ctx, "BoundsError", "OutOfBounds");
      ctx.emitLine(`jn_slice_t ${sl} = ${recvExpr};`);
      ctx.emitLine(`int64_t ${idx} = (int64_t)(${args[0]!.expr});`);
      ctx.emitLine(`${resDesc.cTypeName} ${out}; memset(&${out}, 0, sizeof(${out}));`);
      ctx.emitLine(`if (${idx} >= 0 && (uint64_t)${idx} < (uint64_t)${sl}.meta) {`);
      if (elemDesc.isZst) {
        ctx.emitLine(`  ${out} = ${emitResultOkExpr(null, resDesc)};`);
      } else {
        ctx.emitLine(`  ${elemDesc.cTypeName} __gv = ((${cConstPtr(elemDesc.cTypeName)})${sl}.data)[${idx}];`);
        if (elemTy.kind === "TypeName" && nomName(elemTy) === "String") ctx.emitLine(`  __jn_str_retain(__gv);`);
        ctx.emitLine(`  ${out} = ${emitResultOkExpr("__gv", resDesc)};`);
      }
      ctx.emitLine(`} else { jn_error_t __e = { 0x${oobMeta.code.toString(16).padStart(16, "0")}ULL, 0LL }; ${out} = ${emitResultErrExpr("__e", resDesc)}; }`);
      return out;
    }
    if (methodName === "get_opt") {
      const sl = ctx.nextTmp("__slgo_");
      const idx = ctx.nextTmp("__sli_");
      const optDesc = ctx.lowerLayout(resTy);
      const out = ctx.nextTmp("__slres_");
      ctx.emitLine(`jn_slice_t ${sl} = ${recvExpr};`);
      ctx.emitLine(`int64_t ${idx} = (int64_t)(${args[0]!.expr});`);
      ctx.emitLine(`${optDesc.cTypeName} ${out} = ${emitNullableNullExpr(ctx, optDesc)};`);
      if (elemDesc.isZst) {
        ctx.emitLine(`if (${idx} >= 0 && (uint64_t)${idx} < (uint64_t)${sl}.meta) { ${elemDesc.cTypeName} __z = { 0u }; ${out} = ${emitNullableWrapExpr("__z", optDesc)}; }`);
      } else {
        ctx.emitLine(`if (${idx} >= 0 && (uint64_t)${idx} < (uint64_t)${sl}.meta) { ${elemDesc.cTypeName} __gv = ((${cConstPtr(elemDesc.cTypeName)})${sl}.data)[${idx}]; ${elemTy.kind === "TypeName" && nomName(elemTy) === "String" ? "__jn_str_retain(__gv); " : ""}${out} = ${emitNullableWrapExpr("__gv", optDesc)}; }`);
      }
      return out;
    }
    if (methodName === "slice" || methodName === "slice_mut") {
      // slice(start, len) / slice_mut(start, len)：第 2 参数为 len
      const sl = ctx.nextTmp("__sls_");
      const st = ctx.nextTmp("__slst_");
      const ln = ctx.nextTmp("__slln_");
      ctx.emitLine(`jn_slice_t ${sl} = ${recvExpr};`);
      ctx.emitLine(`int64_t ${st} = (int64_t)(${args[0]!.expr}); int64_t ${ln} = (int64_t)(${args[1]!.expr});`);
      ctx.emitLine(`if (${ln} < 0) __jn_panic_bad_length(${ln}, ${site});`);
      ctx.emitLine(`if (${st} < 0 || ${st} > (int64_t)${sl}.meta || ${ln} > (int64_t)${sl}.meta - ${st}) __jn_panic_oob(${st}, (int64_t)${sl}.meta, ${site});`);
      const ptrExpr = stride === 0 ? `${sl}.data` : `(void*)((uint8_t*)${sl}.data + (size_t)${st} * (size_t)${stride}u)`;
      return `((jn_slice_t){ (${ln} > 0) ? ${ptrExpr} : (void*)(uintptr_t)${Math.max(elemDesc.align, 1)}u, (uintptr_t)${ln} })`;
    }
    if (methodName === "split_at_mut") {
      const sl = ctx.nextTmp("__slsp_");
      const mid = ctx.nextTmp("__slmid_");
      const tupDesc = ctx.lowerLayout(resTy);
      const out = ctx.nextTmp("__sltup_");
      ctx.emitLine(`jn_slice_t ${sl} = ${recvExpr};`);
      ctx.emitLine(`int64_t ${mid} = (int64_t)(${args[0]!.expr});`);
      ctx.emitLine(`__jn_check_slice_range(0, ${mid}, (int64_t)${sl}.meta, ${site});`);
      const rPtr = stride === 0 ? `${sl}.data` : `(void*)((uint8_t*)${sl}.data + (size_t)${mid} * (size_t)${stride}u)`;
      const f0 = tupDesc.fields?.[0]?.cFieldName ?? "p0";
      const f1 = tupDesc.fields?.[1]?.cFieldName ?? "p1";
      ctx.emitLine(`${tupDesc.cTypeName} ${out};`);
      ctx.emitLine(`${out}.${f0} = (jn_slice_t){ ${mid} > 0 ? ${sl}.data : (void*)(uintptr_t)${Math.max(elemDesc.align, 1)}u, (uintptr_t)${mid} };`);
      ctx.emitLine(`${out}.${f1} = (jn_slice_t){ ((int64_t)${sl}.meta > ${mid}) ? ${rPtr} : (void*)(uintptr_t)${Math.max(elemDesc.align, 1)}u, (uintptr_t)((int64_t)${sl}.meta - ${mid}) };`);
      return out;
    }
    if (methodName === "swap") {
      const sl = ctx.nextTmp("__slsw_");
      const i = ctx.nextTmp("__swi_");
      const j = ctx.nextTmp("__swj_");
      ctx.emitLine(`jn_slice_t ${sl} = ${recvExpr};`);
      ctx.emitLine(`jn_isize_t ${i} = __jn_check_idx((int64_t)(${args[0]!.expr}), (int64_t)${sl}.meta, ${site});`);
      ctx.emitLine(`jn_isize_t ${j} = __jn_check_idx((int64_t)(${args[1]!.expr}), (int64_t)${sl}.meta, ${site});`);
      if (!elemDesc.isZst) {
        ctx.emitLine(`if (${i} != ${j}) { ${elemDesc.cTypeName}* __a = (${elemDesc.cTypeName}*)${sl}.data; ${elemDesc.cTypeName} __t = __a[${i}]; __a[${i}] = __a[${j}]; __a[${j}] = __t; }`);
      }
      return "/*void*/0";
    }
  }

  // 3. 定长数组 [N]T 方法
  if (recvTy.kind === "TypeArray") {
    const desc = ctx.lowerLayout(recvTy);
    const n = desc.arrayLen ?? 0;
    const elemDesc = ctx.lowerLayout(recvTy.elem);
    if (methodName === "len") return `((jn_isize_t)${n})`;
    if (methodName === "is_empty") return `(${n === 0 ? "true" : "false"})`;
    if (methodName === "as_slice" || methodName === "as_mut_slice") {
      if (recvPtrExpr === null) throw new C99CodegenError("ARR_SLICE_NO_ADDR", `数组切片视图需要可寻址接收者`, span);
      const dataPtr = desc.isZst || n === 0 ? `(void*)(uintptr_t)${Math.max(elemDesc.align, 1)}u` : `(void*)((${recvPtrExpr})->items)`;
      return `((jn_slice_t){ ${dataPtr}, (uintptr_t)${n}u })`;
    }
    if (methodName === "get") {
      const idx = ctx.nextTmp("__ari_");
      const resDesc = ctx.lowerLayout(resTy);
      const out = ctx.nextTmp("__argr_");
      const oobMeta = lookupErrorVariantMeta(ctx, "BoundsError", "OutOfBounds");
      ctx.emitLine(`int64_t ${idx} = (int64_t)(${args[0]!.expr});`);
      ctx.emitLine(`${resDesc.cTypeName} ${out}; memset(&${out}, 0, sizeof(${out}));`);
      ctx.emitLine(`if (${idx} >= 0 && ${idx} < (int64_t)${n}) {`);
      if (desc.isZst) {
        ctx.emitLine(`  ${out} = ${emitResultOkExpr(null, resDesc)};`);
      } else {
        const src = recvPtrExpr !== null ? `(${recvPtrExpr})->items[${idx}]` : `(${recvExpr}).items[${idx}]`;
        ctx.emitLine(`  ${elemDesc.cTypeName} __gv = ${src};`);
        if (recvTy.elem.kind === "TypeName" && nomName(recvTy.elem) === "String") ctx.emitLine(`  __jn_str_retain(__gv);`);
        ctx.emitLine(`  ${out} = ${emitResultOkExpr("__gv", resDesc)};`);
      }
      ctx.emitLine(`} else { jn_error_t __e = { 0x${oobMeta.code.toString(16).padStart(16, "0")}ULL, 0LL }; ${out} = ${emitResultErrExpr("__e", resDesc)}; }`);
      return out;
    }
    if (methodName === "get_opt") {
      const idx = ctx.nextTmp("__ari_");
      const optDesc = ctx.lowerLayout(resTy);
      const out = ctx.nextTmp("__arres_");
      ctx.emitLine(`int64_t ${idx} = (int64_t)(${args[0]!.expr});`);
      ctx.emitLine(`${optDesc.cTypeName} ${out} = ${emitNullableNullExpr(ctx, optDesc)};`);
      if (desc.isZst) {
        ctx.emitLine(`if (${idx} >= 0 && ${idx} < (int64_t)${n}) { ${elemDesc.cTypeName} __z = { 0u }; ${out} = ${emitNullableWrapExpr("__z", optDesc)}; }`);
      } else {
        const src = recvPtrExpr !== null ? `(${recvPtrExpr})->items[${idx}]` : `(${recvExpr}).items[${idx}]`;
        ctx.emitLine(`if (${idx} >= 0 && ${idx} < (int64_t)${n}) { ${out} = ${emitNullableWrapExpr(src, optDesc)}; }`);
      }
      return out;
    }
    if (methodName === "slice" || methodName === "slice_mut") {
      if (recvPtrExpr === null) throw new C99CodegenError("ARR_SLICE_NO_ADDR", `数组切片需要可寻址接收者`, span);
      const st = ctx.nextTmp("__ast_");
      const ed = ctx.nextTmp("__aed_");
      ctx.emitLine(`int64_t ${st} = (int64_t)(${args[0]!.expr}); int64_t ${ed} = (int64_t)(${args[1]!.expr});`);
      ctx.emitLine(`__jn_check_slice_range(${st}, ${ed}, (int64_t)${n}, ${site});`);
      const ptr = desc.isZst || n === 0 ? `(void*)(uintptr_t)${Math.max(elemDesc.align, 1)}u` : `(void*)(&((${recvPtrExpr})->items[${st}]))`;
      return `((jn_slice_t){ (${ed} > ${st}) ? ${ptr} : (void*)(uintptr_t)${Math.max(elemDesc.align, 1)}u, (uintptr_t)(${ed} - ${st}) })`;
    }
    if (methodName === "swap") {
      if (recvPtrExpr === null) throw new C99CodegenError("ARR_SWAP_NO_ADDR", `数组 swap 需要 mut 接收者`, span);
      const i = ctx.nextTmp("__aswi_");
      const j = ctx.nextTmp("__aswj_");
      ctx.emitLine(`jn_isize_t ${i} = __jn_check_idx((int64_t)(${args[0]!.expr}), (int64_t)${n}, ${site});`);
      ctx.emitLine(`jn_isize_t ${j} = __jn_check_idx((int64_t)(${args[1]!.expr}), (int64_t)${n}, ${site});`);
      if (!desc.isZst) {
        ctx.emitLine(`if (${i} != ${j}) { ${elemDesc.cTypeName} __t = (${recvPtrExpr})->items[${i}]; (${recvPtrExpr})->items[${i}] = (${recvPtrExpr})->items[${j}]; (${recvPtrExpr})->items[${j}] = __t; }`);
      }
      return "/*void*/0";
    }
  }

  // 4. 具名内建宿主方法
  if (recvTy.kind === "TypeName") {
    const hostName = nomName(recvTy);

    // 4a. 整数方法
    if (isIntTypeName(hostName)) {
      const r = emitIntMethod(ctx, hostName, recvExpr, methodName, args, resTy, span);
      if (r !== null) return r;
    }
    // 4b. 浮点方法
    if (isFloatTypeName(hostName)) {
      const r = emitFloatMethod(ctx, hostName, recvExpr, methodName, args, resTy, span);
      if (r !== null) return r;
    }
    // 4c. bool 方法
    if (hostName === "bool") {
      if (methodName === "to_string") return `__jn_str_to_string_bool(${recvExpr})`;
    }
    // 4d. char 方法
    if (hostName === "char") {
      if (methodName === "len_utf8") return `__jn_char_len_utf8(${recvExpr})`;
      if (methodName === "encode_utf8") return `__jn_char_encode_utf8(${recvExpr}, ${args[0]!.expr}, ${site})`;
      if (methodName === "is_ascii") return `((${recvExpr}) < 0x80u)`;
      if (methodName === "is_ascii_digit") return `((${recvExpr}) >= 0x30u && (${recvExpr}) <= 0x39u)`;
      if (methodName === "is_ascii_alphabetic") return `(((${recvExpr}) >= 0x41u && (${recvExpr}) <= 0x5Au) || ((${recvExpr}) >= 0x61u && (${recvExpr}) <= 0x7Au))`;
      if (methodName === "is_ascii_alphanumeric") return `(((${recvExpr}) >= 0x30u && (${recvExpr}) <= 0x39u) || ((${recvExpr}) >= 0x41u && (${recvExpr}) <= 0x5Au) || ((${recvExpr}) >= 0x61u && (${recvExpr}) <= 0x7Au))`;
      if (methodName === "is_ascii_whitespace") return `((${recvExpr}) == 0x20u || (${recvExpr}) == 0x09u || (${recvExpr}) == 0x0Au || (${recvExpr}) == 0x0Cu || (${recvExpr}) == 0x0Du)`;
      if (methodName === "to_string") return `__jn_str_to_string_char(${recvExpr})`;
    }

    // 4e. String / str / literal 方法
    if (hostName === "String" || hostName === "str" || hostName === "literal") {
      if (methodName === "len") return `((jn_isize_t)jn_str_len(${recvExpr}))`;
      if (methodName === "is_empty") return `(jn_str_len(${recvExpr}) == 0u)`;
      if (methodName === "as_str") return `__jn_str_as_view(${recvExpr})`;
      if (methodName === "as_bytes") return `__jn_str_as_bytes(${recvExpr})`;
      if (methodName === "byte_at") return `__jn_str_byte_at(${recvExpr}, (int64_t)(${args[0]!.expr}), ${site})`;
      if (methodName === "is_char_boundary") return `__jn_str_is_char_boundary(${recvExpr}, (int64_t)(${args[0]!.expr}))`;
      if (methodName === "trim") return `__jn_str_trim(${recvExpr})`;
      if (methodName === "starts_with") return `__jn_str_starts_with(${recvExpr}, ${args[0]!.expr})`;
      if (methodName === "ends_with") return `__jn_str_ends_with(${recvExpr}, ${args[0]!.expr})`;
      if (methodName === "contains") return `__jn_str_contains(${recvExpr}, ${args[0]!.expr})`;
      if (methodName === "find") {
        const optDesc = ctx.lowerLayout(resTy);
        const fi = ctx.nextTmp("__sfi_");
        const out = ctx.nextTmp("__sfo_");
        ctx.emitLine(`int64_t ${fi} = __jn_str_find_idx(${recvExpr}, ${args[0]!.expr});`);
        ctx.emitLine(`${optDesc.cTypeName} ${out} = ${emitNullableNullExpr(ctx, optDesc)};`);
        ctx.emitLine(`if (${fi} >= 0) { ${out} = ${emitNullableWrapExpr(`(jn_isize_t)${fi}`, optDesc)}; }`);
        return out;
      }
      if (methodName === "slice" || methodName === "sub_string") {
        // String/str slice(start, len) -> str ! StrError / sub_string(start, len) -> String ! StrError
        const s = ctx.nextTmp("__ss_");
        const st = ctx.nextTmp("__sst_");
        const ln = ctx.nextTmp("__sln_");
        const out = ctx.nextTmp("__ssout_");
        const resDesc = ctx.lowerLayout(resTy);
        const oobMeta = lookupErrorVariantMeta(ctx, "StrError", "OutOfBounds");
        const bndMeta = lookupErrorVariantMeta(ctx, "StrError", "InvalidUtf8Boundary");
        ctx.emitLine(`jn_str_t ${s} = ${recvExpr};`);
        ctx.emitLine(`int64_t ${st} = (int64_t)(${args[0]!.expr}); int64_t ${ln} = (int64_t)(${args[1]!.expr});`);
        ctx.emitLine(`${resDesc.cTypeName} ${out}; memset(&${out}, 0, sizeof(${out}));`);
        ctx.emitLine(`if (${st} < 0 || ${ln} < 0 || ${st} > (int64_t)jn_str_len(${s}) || ${ln} > (int64_t)jn_str_len(${s}) - ${st}) {`);
        ctx.emitLine(`  jn_error_t __e = { 0x${oobMeta.code.toString(16).padStart(16, "0")}ULL, 0LL }; ${out} = ${emitResultErrExpr("__e", resDesc)};`);
        ctx.emitLine(`} else if (!__jn_str_is_char_boundary(${s}, ${st}) || !__jn_str_is_char_boundary(${s}, ${st} + ${ln})) {`);
        ctx.emitLine(`  jn_error_t __e = { 0x${bndMeta.code.toString(16).padStart(16, "0")}ULL, 0LL }; ${out} = ${emitResultErrExpr("__e", resDesc)};`);
        ctx.emitLine(`} else {`);
        ctx.emitLine(`  size_t __slen = (size_t)${ln};`);
        ctx.emitLine(`  bool __sasc = jn_str_is_ascii(${s});`);
        ctx.emitLine(`  if (!__sasc) { __sasc = true; for (size_t __k = 0u; __k < __slen; __k++) { if (${s}.ptr[(size_t)${st} + __k] >= 0x80u) { __sasc = false; break; } } }`);
        if (methodName === "sub_string") {
          ctx.emitLine(`  jn_str_t __sv = __slen == 0u ? __jn_str_empty() : __jn_str_from_bytes_unchecked(${s}.ptr + (size_t)${st}, __slen, __sasc);`);
        } else {
          ctx.emitLine(`  jn_str_t __sv = { __slen > 0u ? (${s}.ptr + (size_t)${st}) : __jn_str_empty().ptr, (__sasc ? JN_STR_IS_ASCII_MASK : (uintptr_t)0u) | (uintptr_t)__slen };`);
        }
        ctx.emitLine(`  ${out} = ${emitResultOkExpr("__sv", resDesc)};`);
        ctx.emitLine(`}`);
        return out;
      }
      if (methodName === "get_literal") {
        const resDesc = ctx.lowerLayout(resTy);
        const s = ctx.nextTmp("__glsrc_");
        const out = ctx.nextTmp("__glit_");
        ctx.emitLine(`jn_str_t ${s} = ${recvExpr};`);
        ctx.emitLine(`jn_str_t ${out} = ${emitNullableNullExpr(ctx, resDesc)};`);
        ctx.emitLine(`{ jn_str_t __tmp = __jn_str_empty(); if (__jn_lit_get(${s}.ptr, jn_str_len(${s}), &__tmp)) ${out} = __tmp; }`);
        return out;
      }
      if (methodName === "create_literal") {
        const resDesc = ctx.lowerLayout(resTy);
        const s = ctx.nextTmp("__clsrc_");
        const out = ctx.nextTmp("__clit_");
        const disabledMeta = lookupErrorVariantMeta(ctx, "StrError", "DynamicLiteralPoolDisabled");
        const invalidMeta = lookupErrorVariantMeta(ctx, "StrError", "InvalidUtf8");
        ctx.emitLine(`jn_str_t ${s} = ${recvExpr};`);
        ctx.emitLine(`${resDesc.cTypeName} ${out}; memset(&${out}, 0, sizeof(${out}));`);
        ctx.emitLine(`{ jn_str_t __tmp = __jn_str_empty(); int __rc = __jn_lit_create(${s}.ptr, jn_str_len(${s}), &__tmp); if (__rc == 0) { ${out} = ${emitResultOkExpr("__tmp", resDesc)}; } else if (__rc == -1) { jn_error_t __e = { 0x${disabledMeta.code.toString(16).padStart(16, "0")}ULL, 0LL }; ${out} = ${emitResultErrExpr("__e", resDesc)}; } else { jn_error_t __e = { 0x${invalidMeta.code.toString(16).padStart(16, "0")}ULL, 0LL }; ${out} = ${emitResultErrExpr("__e", resDesc)}; } }`);
        return out;
      }
      if (methodName === "push_str" && hostName === "String") {
        if (recvPtrExpr === null) throw new C99CodegenError("STR_PUSH_NO_ADDR", `String.push_str 需要 mut 接收者`, span);
        const oldS = ctx.nextTmp("__psold_");
        const nextS = ctx.nextTmp("__psnew_");
        ctx.emitLine(`jn_str_t ${oldS} = *(${recvPtrExpr});`);
        ctx.emitLine(`jn_str_t ${nextS} = __jn_str_concat(${oldS}, ${args[0]!.expr});`);
        ctx.emitLine(`*(${recvPtrExpr}) = ${nextS};`);
        ctx.emitLine(`__jn_str_release(${oldS});`);
        return "/*void*/0";
      }
      if (methodName === "push_char" && hostName === "String") {
        if (recvPtrExpr === null) throw new C99CodegenError("STR_PUSH_NO_ADDR", `String.push_char 需要 mut 接收者`, span);
        const oldS = ctx.nextTmp("__pcold_");
        const chS = ctx.nextTmp("__pcch_");
        const nextS = ctx.nextTmp("__pcnew_");
        ctx.emitLine(`jn_str_t ${oldS} = *(${recvPtrExpr});`);
        ctx.emitLine(`jn_str_t ${chS} = __jn_str_to_string_char(${args[0]!.expr});`);
        ctx.emitLine(`jn_str_t ${nextS} = __jn_str_concat(${oldS}, ${chS});`);
        ctx.emitLine(`*(${recvPtrExpr}) = ${nextS};`);
        ctx.emitLine(`__jn_str_release(${chS}); __jn_str_release(${oldS});`);
        return "/*void*/0";
      }
      if (methodName === "clear" && hostName === "String") {
        if (recvPtrExpr === null) throw new C99CodegenError("STR_CLEAR_NO_ADDR", `String.clear 需要 mut 接收者`, span);
        const oldS = ctx.nextTmp("__scl_");
        ctx.emitLine(`jn_str_t ${oldS} = *(${recvPtrExpr});`);
        ctx.emitLine(`*(${recvPtrExpr}) = __jn_str_empty();`);
        ctx.emitLine(`__jn_str_release(${oldS});`);
        return "/*void*/0";
      }
      if (methodName === "to_string") {
        if (hostName === "String") {
          const out = ctx.nextTmp("__sts_");
          ctx.emitLine(`jn_str_t ${out} = ${recvExpr}; __jn_str_retain(${out});`);
          return out;
        }
        return `__jn_str_from_view(${recvExpr})`;
      }
      if (methodName === "hash") {
        if (hostName === "String") return `__jn_string_hash(${recvExpr})`;
        if (hostName === "literal") return `__jn_lit_hash(${recvExpr})`;
        return `__jn_str_hash(${recvExpr})`;
      }
      if (methodName === "eq") {
        return `__jn_str_eq(${recvExpr}, ${args[0]!.expr})`;
      }
    }

    // 4f. Vec<T> 实例方法
    if (hostName === "Vec") {
      const elemTy = lastTypeArgs(recvTy)[0]!;
      const elemDesc = ctx.lowerLayout(elemTy);
      const prefix = ensureVecHelperPrefix(ctx, elemTy);
      if (methodName === "len") return `((jn_isize_t)(${recvExpr}).len)`;
      if (methodName === "cap") return `((jn_isize_t)(${recvExpr}).cap)`;
      if (methodName === "is_empty") return `((${recvExpr}).len == 0)`;
      if (methodName === "as_slice" || methodName === "as_mut_slice") {
        const v = ctx.nextTmp("__vas_");
        ctx.emitLine(`jn_vec_t ${v} = ${recvExpr};`);
        return `((jn_slice_t){ ${v}.len > 0 ? ${v}.data : (void*)(uintptr_t)${Math.max(elemDesc.align, 1)}u, (uintptr_t)${v}.len })`;
      }
      if (methodName === "get") {
        const v = ctx.nextTmp("__vg_");
        const i = ctx.nextTmp("__vgi_");
        const resDesc = ctx.lowerLayout(resTy);
        const out = ctx.nextTmp("__vgr_");
        const oobMeta = lookupErrorVariantMeta(ctx, "BoundsError", "OutOfBounds");
        ctx.emitLine(`jn_vec_t ${v} = ${recvExpr};`);
        ctx.emitLine(`int64_t ${i} = (int64_t)(${args[0]!.expr});`);
        ctx.emitLine(`${resDesc.cTypeName} ${out}; memset(&${out}, 0, sizeof(${out}));`);
        ctx.emitLine(`if (${i} >= 0 && ${i} < (int64_t)${v}.len) {`);
        if (elemDesc.isZst) {
          ctx.emitLine(`  ${out} = ${emitResultOkExpr(null, resDesc)};`);
        } else {
          ctx.emitLine(`  ${elemDesc.cTypeName} __gv = ((${cConstPtr(elemDesc.cTypeName)})${v}.data)[${i}];`);
          if (elemTy.kind === "TypeName" && nomName(elemTy) === "String") ctx.emitLine(`  __jn_str_retain(__gv);`);
          ctx.emitLine(`  ${out} = ${emitResultOkExpr("__gv", resDesc)};`);
        }
        ctx.emitLine(`} else { jn_error_t __e = { 0x${oobMeta.code.toString(16).padStart(16, "0")}ULL, 0LL }; ${out} = ${emitResultErrExpr("__e", resDesc)}; }`);
        return out;
      }
      if (methodName === "get_opt") {
        const v = ctx.nextTmp("__vgo_");
        const i = ctx.nextTmp("__vgi_");
        const optDesc = ctx.lowerLayout(resTy);
        const out = ctx.nextTmp("__vgres_");
        ctx.emitLine(`jn_vec_t ${v} = ${recvExpr};`);
        ctx.emitLine(`int64_t ${i} = (int64_t)(${args[0]!.expr});`);
        ctx.emitLine(`${optDesc.cTypeName} ${out} = ${emitNullableNullExpr(ctx, optDesc)};`);
        if (elemDesc.isZst) {
          ctx.emitLine(`if (${i} >= 0 && ${i} < (int64_t)${v}.len) { ${elemDesc.cTypeName} __z = { 0u }; ${out} = ${emitNullableWrapExpr("__z", optDesc)}; }`);
        } else {
          ctx.emitLine(`if (${i} >= 0 && ${i} < (int64_t)${v}.len) { ${out} = ${emitNullableWrapExpr(`((${cConstPtr(elemDesc.cTypeName)})${v}.data)[${i}]`, optDesc)}; }`);
        }
        return out;
      }
      if (methodName === "push") {
        if (recvPtrExpr === null) throw new C99CodegenError("VEC_MUT_NO_ADDR", `Vec.push 需要 mut 接收者`, span);
        ctx.emitLine(`${prefix}_push((${recvPtrExpr}), ${args[0]!.expr}, ${site});`);
        return "/*void*/0";
      }
      if (methodName === "pop") {
        if (recvPtrExpr === null) throw new C99CodegenError("VEC_MUT_NO_ADDR", `Vec.pop 需要 mut 接收者`, span);
        return `${prefix}_pop(${recvPtrExpr})`;
      }
      if (methodName === "clear") {
        if (recvPtrExpr === null) throw new C99CodegenError("VEC_MUT_NO_ADDR", `Vec.clear 需要 mut 接收者`, span);
        ctx.emitLine(`${prefix}_clear(${recvPtrExpr});`);
        return "/*void*/0";
      }
      if (methodName === "reserve") {
        if (recvPtrExpr === null) throw new C99CodegenError("VEC_MUT_NO_ADDR", `Vec.reserve 需要 mut 接收者`, span);
        ctx.emitLine(`${prefix}_reserve((${recvPtrExpr}), (int64_t)(${args[0]!.expr}), ${site});`);
        return "/*void*/0";
      }
      if (methodName === "truncate") {
        if (recvPtrExpr === null) throw new C99CodegenError("VEC_MUT_NO_ADDR", `Vec.truncate 需要 mut 接收者`, span);
        ctx.emitLine(`${prefix}_truncate((${recvPtrExpr}), (int64_t)(${args[0]!.expr}), ${site});`);
        return "/*void*/0";
      }
      if (methodName === "insert") {
        if (recvPtrExpr === null) throw new C99CodegenError("VEC_MUT_NO_ADDR", `Vec.insert 需要 mut 接收者`, span);
        ctx.emitLine(`${prefix}_insert((${recvPtrExpr}), (int64_t)(${args[0]!.expr}), ${args[1]!.expr}, ${site});`);
        return "/*void*/0";
      }
      if (methodName === "remove") {
        if (recvPtrExpr === null) throw new C99CodegenError("VEC_MUT_NO_ADDR", `Vec.remove 需要 mut 接收者`, span);
        return `${prefix}_remove((${recvPtrExpr}), (int64_t)(${args[0]!.expr}), ${site})`;
      }
      if (methodName === "swap") {
        if (recvPtrExpr === null) throw new C99CodegenError("VEC_MUT_NO_ADDR", `Vec.swap 需要 mut 接收者`, span);
        ctx.emitLine(`${prefix}_swap((${recvPtrExpr}), (int64_t)(${args[0]!.expr}), (int64_t)(${args[1]!.expr}), ${site});`);
        return "/*void*/0";
      }
      if (methodName === "extend_from_slice") {
        if (recvPtrExpr === null) throw new C99CodegenError("VEC_MUT_NO_ADDR", `Vec.extend_from_slice 需要 mut 接收者`, span);
        const extFn = ensureVecExtendSliceFn(ctx, elemTy);
        ctx.emitLine(`${extFn}((${recvPtrExpr}), ${args[0]!.expr}, ${site});`);
        return "/*void*/0";
      }
    }

    // 4g-ii. InlineBuf<T, const N> 实例方法（严禁按值拷贝宿主构造视图指针，全部借用/切片走 recvPtrExpr）
    if (hostName === "InlineBuf") {
      const elemTy = ctx.substType(lastTypeArgs(recvTy)[0]!);
      const elemDesc = ctx.lowerLayout(elemTy);
      const ibDesc = ctx.lowerLayout(recvTy);
      const cap = ibDesc.inlineBufCap ?? 0;
      const hasData = ibDesc.inlineBufHasDataField === true;
      const prefix = ensureInlineBufHelperPrefix(ctx, recvTy);
      const ensurePtr = (): string => {
        if (recvPtrExpr !== null) return recvPtrExpr;
        const tmp = ctx.nextTmp("__ibp_");
        ctx.emitLine(`${ibDesc.cTypeName} ${tmp} = ${recvExpr};`);
        return `&${tmp}`;
      };
      if (methodName === "len") return recvPtrExpr !== null ? `((jn_isize_t)(${recvPtrExpr})->len)` : `((jn_isize_t)(${recvExpr}).len)`;
      if (methodName === "cap") return `((jn_isize_t)${cap}LL)`;
      if (methodName === "is_empty") return recvPtrExpr !== null ? `((${recvPtrExpr})->len == 0)` : `((${recvExpr}).len == 0)`;
      if (methodName === "is_full") return recvPtrExpr !== null ? `((int64_t)(${recvPtrExpr})->len == ${cap}LL)` : `((int64_t)(${recvExpr}).len == ${cap}LL)`;
      if (methodName === "as_slice" || methodName === "as_mut_slice") {
        const ptr = ensurePtr();
        const dataPtr = hasData ? `(void*)((${ptr})->data)` : `(void*)(uintptr_t)${Math.max(elemDesc.align, 1)}u`;
        return `((jn_slice_t){ (${ptr})->len > 0 ? ${dataPtr} : (void*)(uintptr_t)${Math.max(elemDesc.align, 1)}u, (uintptr_t)(${ptr})->len })`;
      }
      if (methodName === "get") {
        const ptr = ensurePtr();
        const i = ctx.nextTmp("__ibi_");
        const resDesc = ctx.lowerLayout(resTy);
        const out = ctx.nextTmp("__ibr_");
        const oobMeta = lookupErrorVariantMeta(ctx, "BoundsError", "OutOfBounds");
        ctx.emitLine(`int64_t ${i} = (int64_t)(${args[0]!.expr});`);
        ctx.emitLine(`${resDesc.cTypeName} ${out}; memset(&${out}, 0, sizeof(${out}));`);
        ctx.emitLine(`if (${i} >= 0 && ${i} < (int64_t)(${ptr})->len) {`);
        if (!hasData) {
          ctx.emitLine(`  ${out} = ${emitResultOkExpr(null, resDesc)};`);
        } else {
          const needsRetain = ctx.classifyDrop(elemTy) !== "none";
          if (needsRetain) {
            const cf = ensureCloneFn(ctx, elemTy);
            ctx.emitLine(`  ${elemDesc.cTypeName} __gv = ${cf}(&(${ptr})->data[${i}]);`);
          } else {
            ctx.emitLine(`  ${elemDesc.cTypeName} __gv = (${ptr})->data[${i}];`);
          }
          ctx.emitLine(`  ${out} = ${emitResultOkExpr("__gv", resDesc)};`);
        }
        ctx.emitLine(`} else { jn_error_t __e = { 0x${oobMeta.code.toString(16).padStart(16, "0")}ULL, 0LL }; ${out} = ${emitResultErrExpr("__e", resDesc)}; }`);
        return out;
      }
      if (methodName === "get_opt") {
        const ptr = ensurePtr();
        const i = ctx.nextTmp("__ibi_");
        const optDesc = ctx.lowerLayout(resTy);
        const out = ctx.nextTmp("__ibo_");
        ctx.emitLine(`int64_t ${i} = (int64_t)(${args[0]!.expr});`);
        ctx.emitLine(`${optDesc.cTypeName} ${out} = ${emitNullableNullExpr(ctx, optDesc)};`);
        ctx.emitLine(`if (${i} >= 0 && ${i} < (int64_t)(${ptr})->len) {`);
        if (!hasData) {
          ctx.emitLine(`  ${elemDesc.cTypeName} __z = { 0u }; ${out} = ${emitNullableWrapExpr("__z", optDesc)};`);
        } else {
          const needsRetain = ctx.classifyDrop(elemTy) !== "none";
          if (needsRetain) {
            const cf = ensureCloneFn(ctx, elemTy);
            ctx.emitLine(`  ${elemDesc.cTypeName} __gv = ${cf}(&(${ptr})->data[${i}]);`);
            ctx.emitLine(`  ${out} = ${emitNullableWrapExpr("__gv", optDesc)};`);
          } else {
            ctx.emitLine(`  ${out} = ${emitNullableWrapExpr(`(${ptr})->data[${i}]`, optDesc)};`);
          }
        }
        ctx.emitLine(`}`);
        return out;
      }
      if (methodName === "push") {
        if (recvPtrExpr === null) throw new C99CodegenError("INLINEBUF_MUT_NO_ADDR", `InlineBuf.push 需要 mut 接收者`, span);
        ctx.emitLine(`${prefix}_push((${recvPtrExpr}), ${args[0]!.expr}, ${site});`);
        return "/*void*/0";
      }
      if (methodName === "try_push") {
        if (recvPtrExpr === null) throw new C99CodegenError("INLINEBUF_MUT_NO_ADDR", `InlineBuf.try_push 需要 mut 接收者`, span);
        return `${prefix}_try_push((${recvPtrExpr}), ${args[0]!.expr})`;
      }
      if (methodName === "pop") {
        if (recvPtrExpr === null) throw new C99CodegenError("INLINEBUF_MUT_NO_ADDR", `InlineBuf.pop 需要 mut 接收者`, span);
        return `${prefix}_pop(${recvPtrExpr})`;
      }
      if (methodName === "clear") {
        if (recvPtrExpr === null) throw new C99CodegenError("INLINEBUF_MUT_NO_ADDR", `InlineBuf.clear 需要 mut 接收者`, span);
        ctx.emitLine(`${prefix}_clear(${recvPtrExpr});`);
        return "/*void*/0";
      }
      if (methodName === "truncate") {
        if (recvPtrExpr === null) throw new C99CodegenError("INLINEBUF_MUT_NO_ADDR", `InlineBuf.truncate 需要 mut 接收者`, span);
        ctx.emitLine(`${prefix}_truncate((${recvPtrExpr}), (int64_t)(${args[0]!.expr}), ${site});`);
        return "/*void*/0";
      }
      if (methodName === "insert") {
        if (recvPtrExpr === null) throw new C99CodegenError("INLINEBUF_MUT_NO_ADDR", `InlineBuf.insert 需要 mut 接收者`, span);
        ctx.emitLine(`${prefix}_insert((${recvPtrExpr}), (int64_t)(${args[0]!.expr}), ${args[1]!.expr}, ${site});`);
        return "/*void*/0";
      }
      if (methodName === "try_insert") {
        if (recvPtrExpr === null) throw new C99CodegenError("INLINEBUF_MUT_NO_ADDR", `InlineBuf.try_insert 需要 mut 接收者`, span);
        return `${prefix}_try_insert((${recvPtrExpr}), (int64_t)(${args[0]!.expr}), ${args[1]!.expr}, ${site})`;
      }
      if (methodName === "remove") {
        if (recvPtrExpr === null) throw new C99CodegenError("INLINEBUF_MUT_NO_ADDR", `InlineBuf.remove 需要 mut 接收者`, span);
        return `${prefix}_remove((${recvPtrExpr}), (int64_t)(${args[0]!.expr}), ${site})`;
      }
      if (methodName === "swap") {
        if (recvPtrExpr === null) throw new C99CodegenError("INLINEBUF_MUT_NO_ADDR", `InlineBuf.swap 需要 mut 接收者`, span);
        ctx.emitLine(`${prefix}_swap((${recvPtrExpr}), (int64_t)(${args[0]!.expr}), (int64_t)(${args[1]!.expr}), ${site});`);
        return "/*void*/0";
      }
    }

    // 4g. SlotBuf<T> 实例方法
    if (hostName === "SlotBuf") {
      const elemTy = lastTypeArgs(recvTy)[0]!;
      const prefix = ensureSlotBufHelperPrefix(ctx, elemTy);
      if (methodName === "len") return `((jn_isize_t)(${recvExpr}).len)`;
      if (methodName === "cap") return `((jn_isize_t)(${recvExpr}).cap)`;
      if (methodName === "is_empty") return `((${recvExpr}).len == 0)`;
      if (methodName === "is_occupied") {
        const tmp = ctx.nextTmp("__sbo_");
        ctx.emitLine(`jn_slotbuf_t ${tmp} = ${recvExpr};`);
        return `${prefix}_is_occ(&${tmp}, (int64_t)(${args[0]!.expr}), ${site})`;
      }
      if (methodName === "put") {
        if (recvPtrExpr === null) throw new C99CodegenError("SLOTBUF_MUT_NO_ADDR", `SlotBuf.put 需要 mut 接收者`, span);
        return `${prefix}_put((${recvPtrExpr}), ${args[0]!.expr})`;
      }
      if (methodName === "take") {
        if (recvPtrExpr === null) throw new C99CodegenError("SLOTBUF_MUT_NO_ADDR", `SlotBuf.take 需要 mut 接收者`, span);
        return `${prefix}_take((${recvPtrExpr}), (int64_t)(${args[0]!.expr}), ${site})`;
      }
      if (methodName === "set") {
        if (recvPtrExpr === null) throw new C99CodegenError("SLOTBUF_MUT_NO_ADDR", `SlotBuf.set 需要 mut 接收者`, span);
        return `${prefix}_set((${recvPtrExpr}), (int64_t)(${args[0]!.expr}), ${args[1]!.expr}, ${site})`;
      }
      if (methodName === "swap_slots") {
        if (recvPtrExpr === null) throw new C99CodegenError("SLOTBUF_MUT_NO_ADDR", `SlotBuf.swap_slots 需要 mut 接收者`, span);
        ctx.emitLine(`${prefix}_swap((${recvPtrExpr}), (int64_t)(${args[0]!.expr}), (int64_t)(${args[1]!.expr}), ${site});`);
        return "/*void*/0";
      }
      if (methodName === "clear") {
        if (recvPtrExpr === null) throw new C99CodegenError("SLOTBUF_MUT_NO_ADDR", `SlotBuf.clear 需要 mut 接收者`, span);
        ctx.emitLine(`${prefix}_clear(${recvPtrExpr});`);
        return "/*void*/0";
      }
    }

    // 4h. Range / RangeInclusive 方法
    if (hostName === "Range" || hostName === "RangeInclusive") {
      const r = ctx.nextTmp("__rng_");
      const rDesc = ctx.lowerLayout(recvTy);
      ctx.emitLine(`${rDesc.cTypeName} ${r} = ${recvExpr};`);
      if (methodName === "is_empty") {
        return hostName === "Range" ? `(${r}.start >= ${r}.end)` : `(${r}.start > ${r}.end)`;
      }
      if (methodName === "contains") {
        const x = ctx.nextTmp("__rngx_");
        const xDesc = ctx.lowerLayout(args[0]!.ty);
        ctx.emitLine(`${xDesc.cTypeName} ${x} = ${args[0]!.expr};`);
        return hostName === "Range" ? `(${x} >= ${r}.start && ${x} < ${r}.end)` : `(${x} >= ${r}.start && ${x} <= ${r}.end)`;
      }
    }

    // 4i. ErrorValue / AnyError / 具体错误类型方法（严格对齐 library/builtin/marker.jni）
    if (hostName === "AnyError" || ctx.errors.has(hostName) || ctx.errorCodeSetByOwner.has(hostName)) {
      if (methodName === "error_code") return `((int64_t)(${recvExpr}).code)`;
      if (methodName === "variant_name") {
        const e = ctx.nextTmp("__evn_");
        const out = ctx.nextTmp("__evns_");
        ctx.emitLine(`jn_error_t ${e} = ${recvExpr};`);
        ctx.emitLine(`const jn_error_variant_desc_t* __d_${e} = __jn_err_lookup(${e}.code);`);
        ctx.emitLine(`const char* __s_${e} = (__d_${e} != NULL && __d_${e}->qualified_name != NULL) ? __d_${e}->qualified_name : "<unknown>";`);
        ctx.emitLine(`size_t __l_${e} = strlen(__s_${e});`);
        ctx.emitLine(`jn_str_t ${out} = { (const uint8_t*)__s_${e}, JN_STR_IS_ASCII_MASK | (uintptr_t)__l_${e} };`);
        return out;
      }
      if (methodName === "declared_message") {
        const e = ctx.nextTmp("__edm_");
        const out = ctx.nextTmp("__edms_");
        ctx.emitLine(`jn_error_t ${e} = ${recvExpr};`);
        ctx.emitLine(`const jn_error_variant_desc_t* __d_${e} = __jn_err_lookup(${e}.code);`);
        ctx.emitLine(`jn_str_t ${out} = __jn_str_empty();`);
        ctx.emitLine(`if (__d_${e} != NULL && __d_${e}->declared_message != NULL) { size_t __l = strlen(__d_${e}->declared_message); bool __asc = true; for (size_t __i = 0u; __i < __l; __i++) { if (((const uint8_t*)__d_${e}->declared_message)[__i] >= 0x80u) { __asc = false; break; } } ${out} = __jn_str_from_bytes_unchecked((const uint8_t*)__d_${e}->declared_message, __l, __asc); }`);
        return out;
      }
      if (methodName === "message") return `__jn_err_message(${recvExpr})`;
      if (methodName === "format") return `__jn_err_format(${recvExpr})`;
      if (methodName === "to_any_error") return `(${recvExpr})`;
      if (methodName === "into_parent") {
        const e = ctx.nextTmp("__eip_");
        const out = ctx.nextTmp("__eipo_");
        ctx.emitLine(`jn_error_t ${e} = ${recvExpr};`);
        ctx.emitLine(`jn_error_t ${out} = { 0ULL, 0LL };`);
        ctx.emitLine(`{ const jn_error_variant_desc_t* __d = __jn_err_lookup(${e}.code); if (__d != NULL && __d->extract_parent_fn != NULL && __d->extract_parent_fn(${e}.payload, &${out})) { if (__d->drop_payload_fn != NULL) __d->drop_payload_fn(${e}.payload); } else { __jn_err_drop(${e}); } }`);
        if (resTy.kind === "TypeNullable") {
          const optDesc = ctx.lowerLayout(resTy);
          const optOut = ctx.nextTmp("__eipo_opt_");
          ctx.emitLine(`${optDesc.cTypeName} ${optOut} = (${out}.code != 0ULL) ? ${emitNullableWrapExpr(out, optDesc)} : ${emitNullableNullExpr(ctx, optDesc)};`);
          return optOut;
        }
        return out;
      }
    }

    // 4j. FaultCode.name()
    if (hostName === "FaultCode" && methodName === "name") {
      const f = ctx.nextTmp("__fc_");
      const out = ctx.nextTmp("__fcs_");
      ctx.emitLine(`const char* ${f} = __jn_fault_code_name((jn_fault_code_t)(${recvExpr}));`);
      ctx.emitLine(`jn_str_t ${out} = { (const uint8_t*)${f}, JN_STR_IS_ASCII_MASK | (uintptr_t)strlen(${f}) };`);
      return out;
    }

    // 4k. StringBuf 实例方法（P-06 v2.2 §3.2 & RT-Vol.1 §2.3 关 G-62）
    if (hostName === "StringBuf") {
      const roPtr = (): string => {
        if (recvPtrExpr !== null) return recvPtrExpr;
        const tmp = ctx.nextTmp("__sb_");
        ctx.emitLine(`jn_strbuf_t ${tmp} = ${recvExpr};`);
        return `&${tmp}`;
      };
      if (methodName === "len") return `((jn_isize_t)__jn_strbuf_len(${roPtr()}))`;
      if (methodName === "cap") return `((jn_isize_t)__jn_strbuf_cap(${roPtr()}))`;
      if (methodName === "is_empty") return `__jn_strbuf_is_empty(${roPtr()})`;
      if (methodName === "as_str") return `__jn_strbuf_as_str(${roPtr()})`;
      if (methodName === "as_bytes") {
        const p = roPtr();
        const l = ctx.nextTmp("__sbl_");
        ctx.emitLine(`size_t ${l} = (size_t)__jn_strbuf_len(${p});`);
        return `((jn_slice_t){ ${l} == 0u ? (void*)1u : (void*)(${p})->data, (jn_usize_t)${l} })`;
      }
      if (methodName === "byte_at") {
        return `__jn_strbuf_byte_at(${roPtr()}, (int64_t)(${args[0]!.expr}), ${site})`;
      }
      if (methodName === "is_char_boundary") {
        return `__jn_strbuf_is_char_boundary(${roPtr()}, (int64_t)(${args[0]!.expr}))`;
      }
      if (methodName === "reserve") {
        if (recvPtrExpr === null) throw new C99CodegenError("STRBUF_MUT_NO_ADDR", "StringBuf.reserve 需要 mut 接收者", span);
        ctx.emitLine(`__jn_strbuf_reserve((${recvPtrExpr}), (int64_t)(${args[0]!.expr}));`);
        return "/*void*/0";
      }
      if (methodName === "shrink_to_fit") {
        if (recvPtrExpr === null) throw new C99CodegenError("STRBUF_MUT_NO_ADDR", "StringBuf.shrink_to_fit 需要 mut 接收者", span);
        ctx.emitLine(`__jn_strbuf_shrink_to_fit((${recvPtrExpr}));`);
        return "/*void*/0";
      }
      if (methodName === "clear") {
        if (recvPtrExpr === null) throw new C99CodegenError("STRBUF_MUT_NO_ADDR", "StringBuf.clear 需要 mut 接收者", span);
        ctx.emitLine(`__jn_strbuf_clear((${recvPtrExpr}));`);
        return "/*void*/0";
      }
      if (methodName === "truncate") {
        if (recvPtrExpr === null) throw new C99CodegenError("STRBUF_MUT_NO_ADDR", "StringBuf.truncate 需要 mut 接收者", span);
        const rDesc = ctx.lowerLayout(resTy);
        const errMeta = lookupErrorVariantMeta(ctx, "StrError", "InvalidUtf8Boundary");
        const out = ctx.nextTmp("__sbtr_");
        ctx.emitLine(`${rDesc.cTypeName} ${out} = __jn_strbuf_truncate((${recvPtrExpr}), (int64_t)(${args[0]!.expr})) ? ${emitResultOkExpr(null, rDesc)} : ${emitResultErrExpr(`((jn_error_t){ 0x${errMeta.code.toString(16)}ULL, 0LL })`, rDesc)};`);
        return out;
      }
      if (methodName === "push_str") {
        if (recvPtrExpr === null) throw new C99CodegenError("STRBUF_MUT_NO_ADDR", "StringBuf.push_str 需要 mut 接收者", span);
        ctx.emitLine(`__jn_strbuf_push_str((${recvPtrExpr}), ${args[0]!.expr});`);
        return "/*void*/0";
      }
      if (methodName === "push_char") {
        if (recvPtrExpr === null) throw new C99CodegenError("STRBUF_MUT_NO_ADDR", "StringBuf.push_char 需要 mut 接收者", span);
        ctx.emitLine(`__jn_strbuf_push_char((${recvPtrExpr}), (uint32_t)(${args[0]!.expr}));`);
        return "/*void*/0";
      }
      if (methodName === "to_string") {
        return `__jn_strbuf_to_string(${roPtr()})`;
      }
      if (methodName === "into_string") {
        return `__jn_strbuf_into_string(${recvExpr})`;
      }
      if (methodName === "write_str") {
        if (recvPtrExpr === null) throw new C99CodegenError("STRBUF_MUT_NO_ADDR", "StringBuf.write_str 需要 mut 接收者", span);
        const { fmtResDesc } = ensureFmtDispatchHelpers(ctx);
        ctx.emitLine(`__jn_strbuf_push_str((${recvPtrExpr}), ${args[0]!.expr});`);
        return emitResultOkExpr(null, fmtResDesc);
      }
      if (methodName === "write_char") {
        if (recvPtrExpr === null) throw new C99CodegenError("STRBUF_MUT_NO_ADDR", "StringBuf.write_char 需要 mut 接收者", span);
        const { fmtResDesc } = ensureFmtDispatchHelpers(ctx);
        ctx.emitLine(`__jn_strbuf_push_char((${recvPtrExpr}), (uint32_t)(${args[0]!.expr}));`);
        return emitResultOkExpr(null, fmtResDesc);
      }
    }
  }

  // 5. 通用标准合成 trait 方法（eq / cmp / hash / clone / fmt_display / to_string / fmt_debug / write_char）
  if (methodName === "fmt_display" && args.length === 1) {
    const fn = ensureDisplayFn(ctx, recvTy);
    const desc = ctx.lowerLayout(recvTy);
    const a = ctx.nextTmp("__fda_");
    const o = ctx.nextTmp("__fdo_");
    ctx.emitLine(`${desc.cTypeName} ${a} = ${recvExpr}; jn_dyn_t ${o} = ${args[0]!.expr};`);
    return `${fn}(&${a}, &${o})`;
  }
  if (methodName === "to_string" && args.length === 0) {
    const fn = ensureDisplayToStringFn(ctx, recvTy);
    const desc = ctx.lowerLayout(recvTy);
    const a = ctx.nextTmp("__tsa_");
    ctx.emitLine(`${desc.cTypeName} ${a} = ${recvExpr};`);
    return `${fn}(&${a})`;
  }
  if (methodName === "fmt_debug" && args.length === 1) {
    const fn = ensureDebugFn(ctx, recvTy);
    const desc = ctx.lowerLayout(recvTy);
    const a = ctx.nextTmp("__fga_");
    const o = ctx.nextTmp("__fgo_");
    ctx.emitLine(`${desc.cTypeName} ${a} = ${recvExpr}; jn_dyn_t ${o} = ${args[0]!.expr};`);
    return `${fn}(&${a}, &${o})`;
  }
  if (methodName === "write_char" && args.length === 1) {
    if (recvPtrExpr === null) throw new C99CodegenError("FMTWRITE_MUT_NO_ADDR", "FmtWrite.write_char 需要 mut 接收者", span);
    const fn = ensureFmtWriteCharFn(ctx, recvTy);
    return `${fn}((${recvPtrExpr}), (uint32_t)(${args[0]!.expr}))`;
  }
  if (methodName === "eq" && args.length === 1) {
    const fn = ensureEqFn(ctx, recvTy);
    const desc = ctx.lowerLayout(recvTy);
    const a = ctx.nextTmp("__eqa_");
    const b = ctx.nextTmp("__eqb_");
    ctx.emitLine(`${desc.cTypeName} ${a} = ${recvExpr}; ${desc.cTypeName} ${b} = ${args[0]!.expr};`);
    return `${fn}(&${a}, &${b})`;
  }
  if (methodName === "cmp" && args.length === 1) {
    const fn = ensureOrdFn(ctx, recvTy);
    const desc = ctx.lowerLayout(recvTy);
    const a = ctx.nextTmp("__cmpa_");
    const b = ctx.nextTmp("__cmpb_");
    ctx.emitLine(`${desc.cTypeName} ${a} = ${recvExpr}; ${desc.cTypeName} ${b} = ${args[0]!.expr};`);
    return `${fn}(&${a}, &${b})`;
  }
  if (methodName === "hash" && args.length === 0) {
    const fn = ensureHashFn(ctx, recvTy);
    const desc = ctx.lowerLayout(recvTy);
    const a = ctx.nextTmp("__ha_");
    ctx.emitLine(`${desc.cTypeName} ${a} = ${recvExpr};`);
    return `${fn}(&${a})`;
  }
  if (methodName === "clone" && args.length === 0) {
    const fn = ensureCloneFn(ctx, recvTy);
    const desc = ctx.lowerLayout(recvTy);
    const a = ctx.nextTmp("__cla_");
    ctx.emitLine(`${desc.cTypeName} ${a} = ${recvExpr};`);
    return `${fn}(&${a})`;
  }

  return null;
}

/** 校验 2 元组返回布局并提取 C 字段名（设计卡 FC-9 失败关闭） */
function lowerPairTuple(
  ctx: C99CodegenCtx,
  resTy: TypeExpr,
): { cTypeName: string; f0: string; f1: string } | null {
  if (resTy.kind !== "TypeTuple" || resTy.items.length !== 2) return null;
  const tupDesc = ctx.lowerLayout(resTy);
  if (!tupDesc.fields || tupDesc.fields.length !== 2) return null;
  return {
    cTypeName: tupDesc.cTypeName,
    f0: tupDesc.fields[0]!.cFieldName,
    f1: tupDesc.fields[1]!.cFieldName,
  };
}

/** 整数内建方法（零 C11 UB，严格按位宽与符号性语义） */
function emitIntMethod(
  ctx: C99CodegenCtx,
  typeName: string,
  recvExpr: string,
  methodName: string,
  args: readonly BuiltinCallArg[],
  resTy: TypeExpr,
  span: SourceSpan,
): string | null {
  const signed = isSignedIntName(typeName);
  const bits = intBitWidth(typeName, ctx.ptrBytes);
  const cT = ctx.lowerLayout({ kind: "TypeName", path: [typeName], segArgs: [[]], span }).cTypeName;
  const uT = unsignedCTypeFor(typeName, ctx.ptrBytes);
  const fixedT = `${signed ? "int" : "uint"}${bits}_t`;
  const tag = `${signed ? "i" : "u"}${bits}`;
  const lim = intLimitsExpr(typeName, ctx.ptrBytes);
  const site = ctx.siteLit(span);

  switch (methodName) {
    case "wrapping_add":
      return `((${cT})((${uT})(${recvExpr}) + (${uT})(${args[0]!.expr})))`;
    case "wrapping_sub":
      return `((${cT})((${uT})(${recvExpr}) - (${uT})(${args[0]!.expr})))`;
    case "wrapping_mul":
      return `((${cT})((${uT})(${recvExpr}) * (${uT})(${args[0]!.expr})))`;
    case "wrapping_neg":
      return `((${cT})((${uT})0 - (${uT})(${recvExpr})))`;
    case "wrapping_shl": {
      const s = ctx.nextTmp("__wsh_");
      ctx.emitLine(`uint32_t ${s} = (uint32_t)(${args[0]!.expr}) & ${bits - 1}u;`);
      return `((${cT})((${uT})(${recvExpr}) << ${s}))`;
    }
    case "wrapping_shr": {
      const s = ctx.nextTmp("__wsh_");
      const a = ctx.nextTmp("__wsa_");
      ctx.emitLine(`${cT} ${a} = (${recvExpr}); uint32_t ${s} = (uint32_t)(${args[0]!.expr}) & ${bits - 1}u;`);
      if (!signed) return `((${cT})((${uT})${a} >> ${s}))`;
      return `(${a} >= 0 ? (${cT})((${uT})${a} >> ${s}) : (${cT})(~((${uT})(~(${uT})${a}) >> (unsigned)${s})))`;
    }
    case "wrapping_div": {
      const a = ctx.nextTmp("__wd_a_");
      const b = ctx.nextTmp("__wd_b_");
      ctx.emitLine(`${cT} ${a} = (${recvExpr}); ${cT} ${b} = (${args[0]!.expr});`);
      ctx.emitLine(`if (${b} == 0) __jn_panic_arith(JN_FAULT_DIVIDE_BY_ZERO, "divide by zero", ${site});`);
      if (signed) return `((${a} == ${lim.min} && ${b} == -1) ? ${lim.min} : (${cT})(${a} / ${b}))`;
      return `((${cT})(${a} / ${b}))`;
    }
    case "wrapping_rem": {
      const a = ctx.nextTmp("__wr_a_");
      const b = ctx.nextTmp("__wr_b_");
      ctx.emitLine(`${cT} ${a} = (${recvExpr}); ${cT} ${b} = (${args[0]!.expr});`);
      ctx.emitLine(`if (${b} == 0) __jn_panic_arith(JN_FAULT_DIVIDE_BY_ZERO, "remainder by zero", ${site});`);
      if (signed) return `((${a} == ${lim.min} && ${b} == -1) ? (${cT})0 : (${cT})(${a} % ${b}))`;
      return `((${cT})(${a} % ${b}))`;
    }
    case "wrapping_abs": {
      const a = ctx.nextTmp("__wa_");
      ctx.emitLine(`${cT} ${a} = (${recvExpr});`);
      if (!signed) return a;
      return `(${a} < 0 ? (${cT})((${uT})0 - (${uT})${a}) : ${a})`;
    }
    case "abs": {
      const a = ctx.nextTmp("__ab_");
      ctx.emitLine(`${cT} ${a} = (${recvExpr});`);
      if (!signed) return a;
      ctx.emitLine(`if (${a} == ${lim.min}) __jn_panic_arith(JN_FAULT_INTEGER_OVERFLOW, "abs overflow", ${site});`);
      return `(${a} < 0 ? (${cT})(-${a}) : ${a})`;
    }
    case "unsigned_abs": {
      const a = ctx.nextTmp("__uab_");
      ctx.emitLine(`${cT} ${a} = (${recvExpr});`);
      if (!signed) return `((${uT})${a})`;
      return `(${a} < 0 ? (${uT})((${uT})0 - (${uT})${a}) : (${uT})${a})`;
    }
    case "saturating_add": {
      const a = ctx.nextTmp("__sa_a_");
      const b = ctx.nextTmp("__sa_b_");
      const out = ctx.nextTmp("__sa_o_");
      ctx.emitLine(`${cT} ${a} = (${recvExpr}); ${cT} ${b} = (${args[0]!.expr}); ${cT} ${out};`);
      if (signed) {
        ctx.emitLine(`if (${b} > 0 && ${a} > ${lim.max} - ${b}) ${out} = ${lim.max}; else if (${b} < 0 && ${a} < ${lim.min} - ${b}) ${out} = ${lim.min}; else ${out} = (${cT})(${a} + ${b});`);
      } else {
        ctx.emitLine(`${out} = (${a} > ${lim.max} - ${b}) ? ${lim.max} : (${cT})(${a} + ${b});`);
      }
      return out;
    }
    case "saturating_sub": {
      const a = ctx.nextTmp("__ss_a_");
      const b = ctx.nextTmp("__ss_b_");
      const out = ctx.nextTmp("__ss_o_");
      ctx.emitLine(`${cT} ${a} = (${recvExpr}); ${cT} ${b} = (${args[0]!.expr}); ${cT} ${out};`);
      if (signed) {
        ctx.emitLine(`if (${b} < 0 && ${a} > ${lim.max} + ${b}) ${out} = ${lim.max}; else if (${b} > 0 && ${a} < ${lim.min} + ${b}) ${out} = ${lim.min}; else ${out} = (${cT})(${a} - ${b});`);
      } else {
        ctx.emitLine(`${out} = (${a} < ${b}) ? (${cT})0 : (${cT})(${a} - ${b});`);
      }
      return out;
    }
    case "saturating_mul": {
      const a = ctx.nextTmp("__sm_a_");
      const b = ctx.nextTmp("__sm_b_");
      const out = ctx.nextTmp("__sm_o_");
      ctx.emitLine(`${cT} ${a} = (${recvExpr}); ${cT} ${b} = (${args[0]!.expr}); ${cT} ${out};`);
      if (signed) {
        const res64 = ctx.nextTmp("__sm_r_");
        ctx.emitLine(`int64_t ${res64} = 0;`);
        if (bits < 64) {
          ctx.emitLine(`${res64} = (int64_t)${a} * (int64_t)${b};`);
          ctx.emitLine(`if (${res64} > (int64_t)${lim.max}) ${out} = ${lim.max}; else if (${res64} < (int64_t)${lim.min}) ${out} = ${lim.min}; else ${out} = (${cT})${res64};`);
        } else {
          ctx.emitLine(`if (__jn_ovf_mul_i64(${a}, ${b}, &${res64})) { ${out} = ((${a} > 0) == (${b} > 0)) ? INT64_MAX : INT64_MIN; } else { ${out} = ${res64}; }`);
        }
      } else {
        const res64 = ctx.nextTmp("__sm_u_");
        ctx.emitLine(`uint64_t ${res64} = 0u;`);
        if (bits < 64) {
          ctx.emitLine(`${res64} = (uint64_t)${a} * (uint64_t)${b};`);
          ctx.emitLine(`${out} = (${res64} > (uint64_t)${lim.max}) ? ${lim.max} : (${cT})${res64};`);
        } else {
          ctx.emitLine(`${out} = __jn_ovf_mul_u64(${a}, ${b}, &${res64}) ? UINT64_MAX : ${res64};`);
        }
      }
      return out;
    }
    case "saturating_abs": {
      const a = ctx.nextTmp("__sab_");
      ctx.emitLine(`${cT} ${a} = (${recvExpr});`);
      if (!signed) return a;
      return `(${a} == ${lim.min} ? ${lim.max} : (${a} < 0 ? (${cT})(-${a}) : ${a}))`;
    }
    case "saturating_neg": {
      const a = ctx.nextTmp("__sng_");
      ctx.emitLine(`${cT} ${a} = (${recvExpr});`);
      if (!signed) return `((${cT})0)`;
      return `(${a} == ${lim.min} ? ${lim.max} : (${cT})(-${a}))`;
    }
    case "checked_add":
    case "checked_sub":
    case "checked_mul":
    case "checked_div":
    case "checked_rem":
    case "checked_neg":
    case "checked_abs":
    case "checked_shl":
    case "checked_shr": {
      const optDesc = ctx.lowerLayout(resTy);
      const a = ctx.nextTmp("__ca_");
      const out = ctx.nextTmp("__co_");
      ctx.emitLine(`${cT} ${a} = (${recvExpr});`);
      ctx.emitLine(`${optDesc.cTypeName} ${out} = ${emitNullableNullExpr(ctx, optDesc)};`);
      if (methodName === "checked_neg") {
        if (signed) {
          ctx.emitLine(`if (${a} != ${lim.min}) { ${cT} __r = (${cT})(-${a}); ${out} = ${emitNullableWrapExpr("__r", optDesc)}; }`);
        } else {
          ctx.emitLine(`if (${a} == 0) { ${cT} __r = 0; ${out} = ${emitNullableWrapExpr("__r", optDesc)}; }`);
        }
        return out;
      }
      if (methodName === "checked_abs") {
        if (signed) {
          ctx.emitLine(`if (${a} != ${lim.min}) { ${cT} __r = ${a} < 0 ? (${cT})(-${a}) : ${a}; ${out} = ${emitNullableWrapExpr("__r", optDesc)}; }`);
        } else {
          ctx.emitLine(`${out} = ${emitNullableWrapExpr(a, optDesc)};`);
        }
        return out;
      }
      if (methodName === "checked_shl" || methodName === "checked_shr") {
        const s = ctx.nextTmp("__csh_");
        ctx.emitLine(`int64_t ${s} = (int64_t)(${args[0]!.expr});`);
        if (methodName === "checked_shl") {
          ctx.emitLine(`if (${s} >= 0 && ${s} < ${bits}) { ${cT} __r = (${cT})((${uT})${a} << (uint32_t)${s}); ${out} = ${emitNullableWrapExpr("__r", optDesc)}; }`);
        } else if (signed) {
          ctx.emitLine(`if (${s} >= 0 && ${s} < ${bits}) { ${cT} __r = ${a} >= 0 ? (${cT})((${uT})${a} >> (uint32_t)${s}) : (${cT})(~((${uT})(~(${uT})${a}) >> (uint32_t)${s})); ${out} = ${emitNullableWrapExpr("__r", optDesc)}; }`);
        } else {
          ctx.emitLine(`if (${s} >= 0 && ${s} < ${bits}) { ${cT} __r = (${cT})((${uT})${a} >> (uint32_t)${s}); ${out} = ${emitNullableWrapExpr("__r", optDesc)}; }`);
        }
        return out;
      }
      const b = ctx.nextTmp("__cb_");
      ctx.emitLine(`${cT} ${b} = (${args[0]!.expr});`);
      if (methodName === "checked_add") {
        ctx.emitLine(`{ ${fixedT} __r = 0; if (!__jn_ovf_add_${tag}((${fixedT})${a}, (${fixedT})${b}, &__r)) { ${cT} __rv = (${cT})__r; ${out} = ${emitNullableWrapExpr("__rv", optDesc)}; } }`);
      } else if (methodName === "checked_sub") {
        ctx.emitLine(`{ ${fixedT} __r = 0; if (!__jn_ovf_sub_${tag}((${fixedT})${a}, (${fixedT})${b}, &__r)) { ${cT} __rv = (${cT})__r; ${out} = ${emitNullableWrapExpr("__rv", optDesc)}; } }`);
      } else if (methodName === "checked_mul") {
        ctx.emitLine(`{ ${fixedT} __r = 0; if (!__jn_ovf_mul_${tag}((${fixedT})${a}, (${fixedT})${b}, &__r)) { ${cT} __rv = (${cT})__r; ${out} = ${emitNullableWrapExpr("__rv", optDesc)}; } }`);
      } else if (methodName === "checked_div") {
        if (signed) {
          ctx.emitLine(`if (${b} != 0 && !(${a} == ${lim.min} && ${b} == -1)) { ${cT} __r = (${cT})(${a} / ${b}); ${out} = ${emitNullableWrapExpr("__r", optDesc)}; }`);
        } else {
          ctx.emitLine(`if (${b} != 0) { ${cT} __r = (${cT})(${a} / ${b}); ${out} = ${emitNullableWrapExpr("__r", optDesc)}; }`);
        }
      } else if (methodName === "checked_rem") {
        if (signed) {
          ctx.emitLine(`if (${b} != 0 && !(${a} == ${lim.min} && ${b} == -1)) { ${cT} __r = (${cT})(${a} % ${b}); ${out} = ${emitNullableWrapExpr("__r", optDesc)}; }`);
        } else {
          ctx.emitLine(`if (${b} != 0) { ${cT} __r = (${cT})(${a} % ${b}); ${out} = ${emitNullableWrapExpr("__r", optDesc)}; }`);
        }
      }
      return out;
    }
    case "count_ones":
      return bits === 64
        ? `((jn_isize_t)__jn_popcount64((uint64_t)(${uT})(${recvExpr})))`
        : `((jn_isize_t)__jn_popcount32((uint32_t)(${uT})(${recvExpr})))`;
    case "count_zeros":
      return bits === 64
        ? `((jn_isize_t)(64u - __jn_popcount64((uint64_t)(${uT})(${recvExpr}))))`
        : `((jn_isize_t)(${bits}u - __jn_popcount32((uint32_t)(${uT})(${recvExpr}))))`;
    case "leading_zeros":
      return `((jn_isize_t)__jn_clz${bits}((${uT})(${recvExpr})))`;
    case "trailing_zeros":
      return `((jn_isize_t)__jn_ctz${bits}((${uT})(${recvExpr})))`;
    case "leading_ones":
      return `((jn_isize_t)__jn_clz${bits}((${uT})(~(${uT})(${recvExpr}))))`;
    case "trailing_ones":
      return `((jn_isize_t)__jn_ctz${bits}((${uT})(~(${uT})(${recvExpr}))))`;
    case "rotate_left":
      return `((${cT})__jn_rotl${bits}((${uT})(${recvExpr}), (uint32_t)(${args[0]!.expr})))`;
    case "rotate_right":
      return `((${cT})__jn_rotr${bits}((${uT})(${recvExpr}), (uint32_t)(${args[0]!.expr})))`;
    case "swap_bytes":
      if (bits === 8) return `((${cT})(${recvExpr}))`;
      return `((${cT})__jn_bswap${bits}((${uT})(${recvExpr})))`;
    case "reverse_bits":
      return `((${cT})__jn_bitreverse${bits}((${uT})(${recvExpr})))`;
    case "widening_mul": {
      if (signed) return null;
      const tup = lowerPairTuple(ctx, resTy);
      if (!tup) return null;
      const out = ctx.nextTmp("__wm_o_");
      if (bits === 64) {
        const hi = ctx.nextTmp("__wm_hi_");
        const lo = ctx.nextTmp("__wm_lo_");
        ctx.emitLine(`uint64_t ${hi} = 0u; uint64_t ${lo} = __jn_u64_widening_mul((uint64_t)(${recvExpr}), (uint64_t)(${args[0]!.expr}), &${hi});`);
        ctx.emitLine(`${tup.cTypeName} ${out}; ${out}.${tup.f0} = (${cT})${lo}; ${out}.${tup.f1} = (${cT})${hi};`);
      } else {
        const wideT = bits === 8 ? "uint16_t" : (bits === 16 ? "uint32_t" : "uint64_t");
        const p = ctx.nextTmp("__wm_p_");
        ctx.emitLine(`${wideT} ${p} = (${wideT})(${uT})(${recvExpr}) * (${wideT})(${uT})(${args[0]!.expr});`);
        ctx.emitLine(`${tup.cTypeName} ${out}; ${out}.${tup.f0} = (${cT})(${uT})${p}; ${out}.${tup.f1} = (${cT})(${uT})(${p} >> ${bits}u);`);
      }
      return out;
    }
    case "carrying_add": {
      if (signed) return null;
      const tup = lowerPairTuple(ctx, resTy);
      if (!tup) return null;
      const r = ctx.nextTmp("__ca_r_");
      const c = ctx.nextTmp("__ca_c_");
      const out = ctx.nextTmp("__ca_o_");
      ctx.emitLine(`${uT} ${r} = 0u; bool ${c} = __jn_carrying_add_${tag}((${uT})(${recvExpr}), (${uT})(${args[0]!.expr}), (bool)(${args[1]!.expr}), &${r});`);
      ctx.emitLine(`${tup.cTypeName} ${out}; ${out}.${tup.f0} = (${cT})${r}; ${out}.${tup.f1} = ${c};`);
      return out;
    }
    case "borrowing_sub": {
      if (signed) return null;
      const tup = lowerPairTuple(ctx, resTy);
      if (!tup) return null;
      const r = ctx.nextTmp("__bs_r_");
      const b = ctx.nextTmp("__bs_b_");
      const out = ctx.nextTmp("__bs_o_");
      ctx.emitLine(`${uT} ${r} = 0u; bool ${b} = __jn_borrowing_sub_${tag}((${uT})(${recvExpr}), (${uT})(${args[0]!.expr}), (bool)(${args[1]!.expr}), &${r});`);
      ctx.emitLine(`${tup.cTypeName} ${out}; ${out}.${tup.f0} = (${cT})${r}; ${out}.${tup.f1} = ${b};`);
      return out;
    }
    case "overflowing_add":
    case "overflowing_sub":
    case "overflowing_mul": {
      const tup = lowerPairTuple(ctx, resTy);
      if (!tup) return null;
      const op = methodName === "overflowing_add" ? "add" : (methodName === "overflowing_sub" ? "sub" : "mul");
      const r = ctx.nextTmp("__ov_r_");
      const ov = ctx.nextTmp("__ov_f_");
      const out = ctx.nextTmp("__ov_o_");
      ctx.emitLine(`${fixedT} ${r} = 0; bool ${ov} = __jn_ovf_${op}_${tag}((${fixedT})(${recvExpr}), (${fixedT})(${args[0]!.expr}), &${r});`);
      ctx.emitLine(`${tup.cTypeName} ${out}; ${out}.${tup.f0} = (${cT})${r}; ${out}.${tup.f1} = ${ov};`);
      return out;
    }
    case "overflowing_neg": {
      const tup = lowerPairTuple(ctx, resTy);
      if (!tup) return null;
      const a = ctx.nextTmp("__ovn_a_");
      const out = ctx.nextTmp("__ovn_o_");
      ctx.emitLine(`${cT} ${a} = (${recvExpr}); ${tup.cTypeName} ${out};`);
      ctx.emitLine(`${out}.${tup.f0} = (${cT})((${uT})0u - (${uT})${a});`);
      ctx.emitLine(`${out}.${tup.f1} = ${signed ? `(${a} == ${lim.min})` : `(${a} != 0u)`};`);
      return out;
    }
    case "overflowing_abs": {
      if (!signed) return null;
      const tup = lowerPairTuple(ctx, resTy);
      if (!tup) return null;
      const a = ctx.nextTmp("__ova_a_");
      const out = ctx.nextTmp("__ova_o_");
      ctx.emitLine(`${cT} ${a} = (${recvExpr}); ${tup.cTypeName} ${out};`);
      ctx.emitLine(`${out}.${tup.f0} = ${a} < 0 ? (${cT})((${uT})0u - (${uT})${a}) : ${a};`);
      ctx.emitLine(`${out}.${tup.f1} = (${a} == ${lim.min});`);
      return out;
    }
    case "overflowing_shl": {
      const tup = lowerPairTuple(ctx, resTy);
      if (!tup) return null;
      const a = ctx.nextTmp("__ovs_a_");
      const n = ctx.nextTmp("__ovs_n_");
      const s = ctx.nextTmp("__ovs_s_");
      const out = ctx.nextTmp("__ovs_o_");
      ctx.emitLine(`${cT} ${a} = (${recvExpr}); uint32_t ${n} = (uint32_t)(${args[0]!.expr}); uint32_t ${s} = ${n} & ${bits - 1}u;`);
      ctx.emitLine(`${tup.cTypeName} ${out}; ${out}.${tup.f0} = (${cT})((${uT})${a} << ${s}); ${out}.${tup.f1} = (${n} >= ${bits}u);`);
      return out;
    }
    case "overflowing_shr": {
      const tup = lowerPairTuple(ctx, resTy);
      if (!tup) return null;
      const a = ctx.nextTmp("__ovr_a_");
      const n = ctx.nextTmp("__ovr_n_");
      const s = ctx.nextTmp("__ovr_s_");
      const out = ctx.nextTmp("__ovr_o_");
      ctx.emitLine(`${cT} ${a} = (${recvExpr}); uint32_t ${n} = (uint32_t)(${args[0]!.expr}); uint32_t ${s} = ${n} & ${bits - 1}u;`);
      if (!signed) {
        ctx.emitLine(`${tup.cTypeName} ${out}; ${out}.${tup.f0} = (${cT})((${uT})${a} >> ${s}); ${out}.${tup.f1} = (${n} >= ${bits}u);`);
      } else {
        ctx.emitLine(`${tup.cTypeName} ${out}; ${out}.${tup.f0} = ${a} >= 0 ? (${cT})((${uT})${a} >> ${s}) : (${cT})(~((${uT})(~(${uT})${a}) >> (unsigned)${s})); ${out}.${tup.f1} = (${n} >= ${bits}u);`);
      }
      return out;
    }
    case "to_le_bytes":
    case "to_be_bytes": {
      const nBytes = bits / 8;
      const arrDesc = ctx.lowerLayout(resTy);
      const v = ctx.nextTmp("__tbv_");
      const out = ctx.nextTmp("__tbo_");
      ctx.emitLine(`${uT} ${v} = (${uT})(${recvExpr});`);
      ctx.emitLine(`${arrDesc.cTypeName} ${out};`);
      for (let i = 0; i < nBytes; i += 1) {
        const shift = methodName === "to_le_bytes" ? i * 8 : (nBytes - 1 - i) * 8;
        ctx.emitLine(`${out}.items[${i}] = (uint8_t)((${v} >> ${shift}u) & 0xFFu);`);
      }
      return out;
    }
    case "min": {
      const a = ctx.nextTmp("__mna_");
      const b = ctx.nextTmp("__mnb_");
      ctx.emitLine(`${cT} ${a} = (${recvExpr}); ${cT} ${b} = (${args[0]!.expr});`);
      return `(${a} < ${b} ? ${a} : ${b})`;
    }
    case "max": {
      const a = ctx.nextTmp("__mxa_");
      const b = ctx.nextTmp("__mxb_");
      ctx.emitLine(`${cT} ${a} = (${recvExpr}); ${cT} ${b} = (${args[0]!.expr});`);
      return `(${a} > ${b} ? ${a} : ${b})`;
    }
    case "clamp": {
      const x = ctx.nextTmp("__clx_");
      const lo = ctx.nextTmp("__cll_");
      const hi = ctx.nextTmp("__clh_");
      ctx.emitLine(`${cT} ${x} = (${recvExpr}); ${cT} ${lo} = (${args[0]!.expr}); ${cT} ${hi} = (${args[1]!.expr});`);
      ctx.emitLine(`if (${lo} > ${hi}) __jn_fault_recoverable(JN_FAULT_CONTRACT_VIOLATION, "clamp min > max", ${site});`);
      return `(${x} < ${lo} ? ${lo} : (${x} > ${hi} ? ${hi} : ${x}))`;
    }
    case "to_string":
      return signed
        ? `__jn_str_to_string_i64((int64_t)(${recvExpr}))`
        : `__jn_str_to_string_u64((uint64_t)(${recvExpr}))`;
    default:
      return null;
  }
}

/** 浮点内建方法（IEEE 754 f32 / f64） */
function emitFloatMethod(
  ctx: C99CodegenCtx,
  typeName: string,
  recvExpr: string,
  methodName: string,
  args: readonly BuiltinCallArg[],
  resTy: TypeExpr,
  span: SourceSpan,
): string | null {
  const is32 = typeName === "f32";
  const cT = is32 ? "float" : "double";
  const uT = is32 ? "uint32_t" : "uint64_t";
  const suf = is32 ? "f" : "";
  const site = ctx.siteLit(span);

  switch (methodName) {
    case "is_nan": return `(isnan(${recvExpr}) != 0)`;
    case "is_infinite": return `(isinf(${recvExpr}) != 0)`;
    case "is_finite": return `(isfinite(${recvExpr}) != 0)`;
    case "is_sign_positive": return `(signbit(${recvExpr}) == 0)`;
    case "is_sign_negative": return `(signbit(${recvExpr}) != 0)`;
    case "abs": return `fabs${suf}(${recvExpr})`;
    case "copysign": return `copysign${suf}(${recvExpr}, ${args[0]!.expr})`;
    case "min": return `__jn_fmin${suf}(${recvExpr}, ${args[0]!.expr})`;
    case "max": return `__jn_fmax${suf}(${recvExpr}, ${args[0]!.expr})`;
    case "clamp": {
      const x = ctx.nextTmp("__fclx_");
      const lo = ctx.nextTmp("__fcll_");
      const hi = ctx.nextTmp("__fclh_");
      ctx.emitLine(`${cT} ${x} = (${recvExpr}); ${cT} ${lo} = (${args[0]!.expr}); ${cT} ${hi} = (${args[1]!.expr});`);
      ctx.emitLine(`if (${lo} > ${hi} || isnan(${lo}) || isnan(${hi})) __jn_fault_recoverable(JN_FAULT_CONTRACT_VIOLATION, "float clamp invalid bounds", ${site});`);
      return `(isnan(${x}) ? ${x} : (${x} < ${lo} ? ${lo} : (${x} > ${hi} ? ${hi} : ${x})))`;
    }
    case "floor": return `floor${suf}(${recvExpr})`;
    case "ceil": return `ceil${suf}(${recvExpr})`;
    case "trunc": return `trunc${suf}(${recvExpr})`;
    case "round": return `round${suf}(${recvExpr})`;
    case "round_ties_even": return `nearbyint${suf}((${cT})(${recvExpr}))`;
    case "mul_add": return `fma${suf}((${cT})(${recvExpr}), (${cT})(${args[0]!.expr}), (${cT})(${args[1]!.expr}))`;
    case "fract": {
      const x = ctx.nextTmp("__frx_");
      ctx.emitLine(`${cT} ${x} = (${recvExpr});`);
      return `(${x} - trunc${suf}(${x}))`;
    }
    case "sqrt": return `sqrt${suf}(${recvExpr})`;
    case "cbrt": return `cbrt${suf}(${recvExpr})`;
    case "hypot": return `hypot${suf}(${recvExpr}, ${args[0]!.expr})`;
    case "exp": return `exp${suf}(${recvExpr})`;
    case "exp2": return `exp2${suf}(${recvExpr})`;
    case "ln": return `log${suf}(${recvExpr})`;
    case "log2": return `log2${suf}(${recvExpr})`;
    case "log10": return `log10${suf}(${recvExpr})`;
    case "powf": return `pow${suf}(${recvExpr}, ${args[0]!.expr})`;
    case "powi": return `pow${suf}(${recvExpr}, (${cT})(${args[0]!.expr}))`;
    case "sin": return `sin${suf}(${recvExpr})`;
    case "cos": return `cos${suf}(${recvExpr})`;
    case "tan": return `tan${suf}(${recvExpr})`;
    case "asin": return `asin${suf}(${recvExpr})`;
    case "acos": return `acos${suf}(${recvExpr})`;
    case "atan": return `atan${suf}(${recvExpr})`;
    case "atan2": return `atan2${suf}(${recvExpr}, ${args[0]!.expr})`;
    case "to_bits": {
      const v = ctx.nextTmp("__ftbv_");
      const out = ctx.nextTmp("__ftbo_");
      ctx.emitLine(`${cT} ${v} = (${recvExpr}); ${uT} ${out}; memcpy(&${out}, &${v}, sizeof(${out}));`);
      return out;
    }
    case "to_le_bytes":
    case "to_be_bytes": {
      const nBytes = is32 ? 4 : 8;
      const arrDesc = ctx.lowerLayout(resTy);
      const v = ctx.nextTmp("__ffbv_");
      const bits = ctx.nextTmp("__ffbb_");
      const out = ctx.nextTmp("__ffbo_");
      ctx.emitLine(`${cT} ${v} = (${recvExpr}); ${uT} ${bits}; memcpy(&${bits}, &${v}, sizeof(${bits}));`);
      ctx.emitLine(`${arrDesc.cTypeName} ${out};`);
      for (let i = 0; i < nBytes; i += 1) {
        const shift = methodName === "to_le_bytes" ? i * 8 : (nBytes - 1 - i) * 8;
        ctx.emitLine(`${out}.items[${i}] = (uint8_t)((${bits} >> ${shift}u) & 0xFFu);`);
      }
      return out;
    }
    case "total_cmp": {
      const a = ctx.nextTmp("__tca_");
      const b = ctx.nextTmp("__tcb_");
      const ia = ctx.nextTmp("__tcia_");
      const ib = ctx.nextTmp("__tcib_");
      const sT = is32 ? "int32_t" : "int64_t";
      const mask = is32 ? "0x7FFFFFFFu" : "0x7FFFFFFFFFFFFFFFULL";
      const sh = is32 ? "31u" : "63u";
      ctx.emitLine(`${cT} ${a} = (${recvExpr}); ${cT} ${b} = (${args[0]!.expr});`);
      ctx.emitLine(`${uT} __ua_${a}, __ub_${b}; memcpy(&__ua_${a}, &${a}, sizeof(__ua_${a})); memcpy(&__ub_${b}, &${b}, sizeof(__ub_${b}));`);
      ctx.emitLine(`${sT} ${ia} = (${sT})(__ua_${a} ^ (-(${sT})(__ua_${a} >> ${sh}) & (${uT})${mask}));`);
      ctx.emitLine(`${sT} ${ib} = (${sT})(__ub_${b} ^ (-(${sT})(__ub_${b} >> ${sh}) & (${uT})${mask}));`);
      return `((uint8_t)(${ia} < ${ib} ? 0u : (${ia} > ${ib} ? 2u : 1u)))`;
    }
    case "to_string":
      return is32 ? `__jn_str_to_string_f32((float)(${recvExpr}))` : `__jn_str_to_string_f64((double)(${recvExpr}))`;
    default:
      return null;
  }
}
