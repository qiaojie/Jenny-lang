// 只读探针：在不依赖 z3 的前提下，按 SMT-LIB 2.6 Ints 理论对 div/mod 的定义
// （b != 0 时 a = b*q + r 且 0 <= r < |b|）逐点核对 formal_verifier_mvp_design.md §5.2 的 jn_tdiv / jn_trem
// 是否与 Jenny（jrt / C99）向零截断的 / 与 % 一致。运行：node tdiv_semantics_check.ts
function smtDiv(a: bigint, b: bigint): bigint {
  // 欧几里得除法：余数恒非负
  const absB = b < 0n ? -b : b;
  let r = a % absB; // JS bigint % 与被除数同号
  if (r < 0n) r += absB;
  return (a - r) / b;
}
function smtMod(a: bigint, b: bigint): bigint {
  const absB = b < 0n ? -b : b;
  let r = a % absB;
  if (r < 0n) r += absB;
  return r;
}
function jnTdiv(a: bigint, b: bigint): bigint {
  if (a >= 0n) return smtDiv(a, b);
  if (smtMod(a, b) === 0n) return smtDiv(a, b);
  return b > 0n ? smtDiv(a, b) + 1n : smtDiv(a, b) - 1n;
}
function jnTrem(a: bigint, b: bigint): bigint {
  return a - jnTdiv(a, b) * b;
}
let checked = 0;
const bad: string[] = [];
const edge = [0n, 1n, -1n, 2n, -2n, 3n, -3n, 7n, -7n, 127n, -128n, 2n ** 63n - 1n, -(2n ** 63n)];
const vals: bigint[] = [];
for (let i = -60n; i <= 60n; i++) vals.push(i);
for (const e of edge) if (!vals.includes(e)) vals.push(e);
for (const a of vals) {
  for (const b of vals) {
    if (b === 0n) continue;
    const q = a / b; // bigint / 向零截断，与 C99 / jrt 一致
    const r = a % b; // bigint % 与被除数同号，与 C99 / jrt 一致
    checked++;
    if (jnTdiv(a, b) !== q || jnTrem(a, b) !== r) bad.push(`a=${a} b=${b} jn_tdiv=${jnTdiv(a, b)} q=${q} jn_trem=${jnTrem(a, b)} r=${r}`);
    if (smtDiv(a, b) !== q && a >= 0n && b > 0n) bad.push(`smt div 非负象限不一致 a=${a} b=${b}`);
  }
}
const euclidDiffers = smtDiv(-3n, 2n) !== -3n / 2n;
console.log(JSON.stringify({ checked, mismatches: bad.length, sample: bad.slice(0, 5), euclid_div_neg3_2: String(smtDiv(-3n, 2n)), trunc_div_neg3_2: String(-3n / 2n), euclidDiffers }));
