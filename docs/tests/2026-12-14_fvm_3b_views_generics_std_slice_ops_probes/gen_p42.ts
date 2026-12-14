// P-42 差分探针生成器：按 R02 §1.3 第 3/4 条独立用 BigInt 计算期望值，
// 生成 good（ensures 精确值，期望 verified）与 bad（ensures 取反，期望 falsified）函数对。
// 用法：node gen_p42.ts <bits:64|32> <out.jn>
import { writeFileSync } from "node:fs";
const ptrBits = Number(process.argv[2]);
const outPath = process.argv[3]!;
type H = { name: string; bits: number; signed: boolean };
const hosts: H[] = [
  { name: "i8", bits: 8, signed: true }, { name: "u8", bits: 8, signed: false },
  { name: "i32", bits: 32, signed: true }, { name: "u32", bits: 32, signed: false },
  { name: "i64", bits: 64, signed: true }, { name: "u64", bits: 64, signed: false },
  { name: "isize", bits: ptrBits, signed: true }, { name: "usize", bits: ptrBits, signed: false },
];
const B = (n: number | bigint) => BigInt(n);
const rng = (h: H): [bigint, bigint] => h.signed ? [-(1n << B(h.bits - 1)), (1n << B(h.bits - 1)) - 1n] : [0n, (1n << B(h.bits)) - 1n];
const wrap = (h: H, x: bigint) => { const m = 1n << B(h.bits); let r = ((x % m) + m) % m; if (h.signed && r >= m / 2n) r -= m; return r; };
const pat = (h: H, x: bigint) => { const m = 1n << B(h.bits); return ((x % m) + m) % m; };
const inR = (h: H, x: bigint) => { const [lo, hi] = rng(h); return lo <= x && x <= hi; };
const tdiv = (a: bigint, b: bigint) => a / b; // BigInt 除法即向零截断
const trem = (a: bigint, b: bigint) => a % b;
const shr = (h: H, a: bigint, s: bigint) => h.signed ? (a >= 0n ? a >> s : -((-a - 1n) >> s) - 1n) : a >> s;
const popc = (x: bigint) => { let c = 0n; while (x > 0n) { c += x & 1n; x >>= 1n; } return c; };
const lit = (h: H, x: bigint) => { const [lo] = rng(h); if (x === lo && h.signed) return `(${lo + 1n} - 1)`; return x < 0n ? `(${x})` : `${x}`; };
type R = { kind: "int"; v: bigint; h: H } | { kind: "opt"; v: bigint | null; h: H } | { kind: "pair"; v: bigint; b: bigint | boolean; h: H; h2?: H } | { kind: "isize"; v: bigint };
const isizeH: H = { name: "isize", bits: ptrBits, signed: true };
function model(h: H, op: string, a: bigint, b: bigint, c: boolean): R | null {
  const [lo, hi] = rng(h); const n = B(h.bits);
  switch (op) {
    case "checked_add": { const r = a + b; return { kind: "opt", v: inR(h, r) ? r : null, h }; }
    case "checked_sub": { const r = a - b; return { kind: "opt", v: inR(h, r) ? r : null, h }; }
    case "checked_mul": { const r = a * b; return { kind: "opt", v: inR(h, r) ? r : null, h }; }
    case "checked_div": return { kind: "opt", v: b === 0n || (h.signed && a === lo && b === -1n) ? null : tdiv(a, b), h };
    case "checked_rem": return { kind: "opt", v: b === 0n || (h.signed && a === lo && b === -1n) ? null : trem(a, b), h };
    case "checked_neg": return { kind: "opt", v: h.signed ? (a === lo ? null : -a) : (a === 0n ? 0n : null), h };
    case "checked_shl": return { kind: "opt", v: b >= n ? null : wrap(h, a << b), h };
    case "checked_shr": return { kind: "opt", v: b >= n ? null : shr(h, a, b), h };
    case "wrapping_add": return { kind: "int", v: wrap(h, a + b), h };
    case "wrapping_sub": return { kind: "int", v: wrap(h, a - b), h };
    case "wrapping_mul": return { kind: "int", v: wrap(h, a * b), h };
    case "wrapping_neg": return { kind: "int", v: wrap(h, -a), h };
    case "wrapping_shl": return { kind: "int", v: wrap(h, a << (b & (n - 1n))), h };
    case "wrapping_shr": return { kind: "int", v: shr(h, a, b & (n - 1n)), h };
    case "saturating_add": { const r = a + b; return { kind: "int", v: r < lo ? lo : r > hi ? hi : r, h }; }
    case "saturating_sub": { const r = a - b; return { kind: "int", v: r < lo ? lo : r > hi ? hi : r, h }; }
    case "saturating_mul": { const r = a * b; return { kind: "int", v: r < lo ? lo : r > hi ? hi : r, h }; }
    case "overflowing_add": return { kind: "pair", v: wrap(h, a + b), b: !inR(h, a + b), h };
    case "overflowing_sub": return { kind: "pair", v: wrap(h, a - b), b: !inR(h, a - b), h };
    case "overflowing_mul": return { kind: "pair", v: wrap(h, a * b), b: !inR(h, a * b), h };
    case "overflowing_neg": return { kind: "pair", v: wrap(h, -a), b: h.signed ? a === lo : a !== 0n, h };
    case "overflowing_shl": return { kind: "pair", v: wrap(h, a << (b & (n - 1n))), b: b >= n, h };
    case "overflowing_shr": return { kind: "pair", v: shr(h, a, b & (n - 1n)), b: b >= n, h };
    case "rotate_left": case "rotate_right": {
      const k = b % n; const p = pat(h, a); const m = (1n << n) - 1n;
      const r = op === "rotate_left" ? ((p << k) | (p >> ((n - k) % n))) & m : ((p >> k) | (p << ((n - k) % n))) & m;
      return { kind: "int", v: wrap(h, r), h };
    }
    case "count_ones": return { kind: "isize", v: popc(pat(h, a)) };
    case "count_zeros": return { kind: "isize", v: n - popc(pat(h, a)) };
    case "leading_zeros": { const p = pat(h, a); let c = 0n; for (let i = n - 1n; i >= 0n && ((p >> i) & 1n) === 0n; i--) c++; return { kind: "isize", v: c }; }
    case "trailing_zeros": { const p = pat(h, a); let c = 0n; for (let i = 0n; i < n && ((p >> i) & 1n) === 0n; i++) c++; return { kind: "isize", v: c }; }
    case "leading_ones": { const p = pat(h, a); let c = 0n; for (let i = n - 1n; i >= 0n && ((p >> i) & 1n) === 1n; i--) c++; return { kind: "isize", v: c }; }
    case "trailing_ones": { const p = pat(h, a); let c = 0n; for (let i = 0n; i < n && ((p >> i) & 1n) === 1n; i++) c++; return { kind: "isize", v: c }; }
    case "checked_abs": return h.signed ? { kind: "opt", v: a === lo ? null : (a < 0n ? -a : a), h } : null;
    case "wrapping_abs": return h.signed ? { kind: "int", v: wrap(h, a < 0n ? -a : a), h } : null;
    case "saturating_abs": return h.signed ? { kind: "int", v: a === lo ? hi : (a < 0n ? -a : a), h } : null;
    case "overflowing_abs": return h.signed ? { kind: "pair", v: wrap(h, a < 0n ? -a : a), b: a === lo, h } : null;
    case "unsigned_abs": { if (!h.signed) return null; const uh: H = { name: "u" + h.name.slice(1), bits: h.bits, signed: false }; return { kind: "int", v: a < 0n ? -a : a, h: uh }; }
    case "widening_mul": { if (h.signed) return null; const p = a * b; return { kind: "pair", v: p & ((1n << n) - 1n), b: p >> n, h, h2: h }; }
    case "carrying_add": { if (h.signed) return null; const s = a + b + (c ? 1n : 0n); return { kind: "pair", v: wrap(h, s), b: s > hi, h }; }
    case "borrowing_sub": { if (h.signed) return null; const d = a - b - (c ? 1n : 0n); return { kind: "pair", v: wrap(h, d), b: d < 0n, h }; }
  }
  throw new Error(op);
}
const binOps = ["checked_add", "checked_sub", "checked_mul", "checked_div", "checked_rem", "wrapping_add", "wrapping_sub", "wrapping_mul", "saturating_add", "saturating_sub", "saturating_mul", "overflowing_add", "overflowing_sub", "overflowing_mul", "widening_mul"];
const unOps = ["checked_neg", "wrapping_neg", "overflowing_neg", "count_ones", "count_zeros", "leading_zeros", "trailing_zeros", "leading_ones", "trailing_ones", "checked_abs", "wrapping_abs", "saturating_abs", "overflowing_abs", "unsigned_abs"];
const shOps = ["checked_shl", "checked_shr", "wrapping_shl", "wrapping_shr", "overflowing_shl", "overflowing_shr", "rotate_left", "rotate_right"];
const carryOps = ["carrying_add", "borrowing_sub"];
function vals(h: H): bigint[] { const [lo, hi] = rng(h); return h.signed ? [hi, lo, -7n, 5n, 0n, -1n] : [hi, 0n, 5n, 1n, hi - 2n]; }
function binPairs(h: H): [bigint, bigint][] { const [lo, hi] = rng(h); return h.signed ? [[hi, 1n], [lo, -1n], [-7n, 2n], [lo, 2n], [hi, -2n], [5n, 0n], [-7n, -3n]] : [[hi, 1n], [0n, 1n], [hi, 2n], [7n, 3n], [hi, hi], [5n, 0n]]; }
let src = "";
let idx = 0;
const fns: { name: string; expect: string }[] = [];
function emit(h: H, op: string, args: string, params: string, req: string, r: R) {
  const id = idx++;
  let retTy: string, ens: string;
  if (r.kind === "int") { retTy = r.h.name; ens = `result == ${lit(r.h, r.v)}`; }
  else if (r.kind === "isize") { retTy = "isize"; ens = `result == ${r.v}`; }
  else if (r.kind === "opt") { retTy = `${r.h.name}?`; ens = r.v === null ? `result == null` : `(match result { some(v) -> v == ${lit(r.h, r.v)}\n        null -> false })`; }
  else { const h2 = r.h2 ?? null; retTy = `(${r.h.name}, ${h2 ? h2.name : "bool"})`; ens = `result.p0 == ${lit(r.h, r.v)} && result.p1 == ${typeof r.b === "boolean" ? r.b : lit(h2!, r.b)}`; }
  for (const [tag, e, exp] of [["g", ens, "verified"], ["b", `!(${ens})`, "falsified"]] as const) {
    const name = `${tag}${id}_${h.name}_${op}`;
    src += `@verify("contracts")\npub fn ${name}(${params}) -> ${retTy}\n    requires ${req}\n    ensures ${e}\n{\n    return a.${op}(${args})\n}\n\n`;
    fns.push({ name, expect: exp });
  }
}
for (const h of hosts) {
  for (const op of binOps) for (const [a, b] of binPairs(h)) { const r = model(h, op, a, b, false); if (r) emit(h, op, "b", `a: ${h.name}, b: ${h.name}`, `a == ${lit(h, a)} && b == ${lit(h, b)}`, r); }
  for (const op of unOps) for (const a of vals(h)) { const r = model(h, op, a, 0n, false); if (r) emit(h, op, "", `a: ${h.name}`, `a == ${lit(h, a)}`, r); }
  for (const op of shOps) for (const a of [vals(h)[0]!, vals(h)[1]!, vals(h)[2]!]) for (const s of [0n, 3n, B(h.bits - 1), B(h.bits), B(h.bits + 3), 4294967295n]) { const r = model(h, op, a, s, false); if (r) emit(h, op, "s", `a: ${h.name}, s: u32`, `a == ${lit(h, a)} && s == ${s}`, r); }
  for (const op of carryOps) for (const [a, b] of binPairs(h)) for (const c of [false, true]) { const r = model(h, op, a, b, c); if (r) emit(h, op, "b, c", `a: ${h.name}, b: ${h.name}, c: bool`, `a == ${lit(h, a)} && b == ${lit(h, b)} && c == ${c}`, r); }
}
writeFileSync(outPath, src);
writeFileSync(outPath + ".expect.json", JSON.stringify(fns));
console.log(`生成 ${fns.length} 个函数 → ${outPath}`);
