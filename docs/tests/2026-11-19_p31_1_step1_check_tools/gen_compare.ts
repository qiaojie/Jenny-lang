// P31-1 第 1 步核对工具：逐字段比较两份导出副本的 builtins.gen.ts
// 用法：node gen_compare.ts <基准副本根> <当前副本根>（在任一副本的 compiler/ 下运行，以便解析 TS）
const [baseRoot, headRoot] = process.argv.slice(2);
const A = await import(baseRoot + "/compiler/src/sema/builtins.gen.ts");
const B = await import(headRoot + "/compiler/src/sema/builtins.gen.ts");
const norm = (v) => {
  if (v instanceof Set) return [...v].map(norm).sort();
  if (v instanceof Map) return [...v.entries()].map(([k, x]) => [k, norm(x)]).sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1));
  if (Array.isArray(v)) return v.map(norm);
  if (v && typeof v === "object") return Object.fromEntries(Object.keys(v).sort().map((k) => [k, norm(v[k])]));
  return v;
};
const out = { exports: {}, methods: {}, types: [] };
for (const k of new Set([...Object.keys(A), ...Object.keys(B)])) out.exports[k] = JSON.stringify(norm(A[k])) === JSON.stringify(norm(B[k])) ? "same" : "diff";
const key = (m) => m.host + "." + m.name + (m.isAssocFn ? "()" : "");
const mA = new Map(A.BUILTIN_METHODS_RAW.map((m) => [key(m), m])), mB = new Map(B.BUILTIN_METHODS_RAW.map((m) => [key(m), m]));
for (const [k, a] of mA) { const b = mB.get(k); if (!b) { out.methods[k] = "missing"; continue; }
  for (const f of new Set([...Object.keys(a), ...Object.keys(b)])) if (JSON.stringify(a[f]) !== JSON.stringify(b[f])) out.methods[k + "." + f] = [a[f], b[f]]; }
const tA = new Map(); for (const t of A.BUILTIN_TYPES) for (const n of t.names) tA.set(n, t);
const tB = new Map(); for (const t of B.BUILTIN_TYPES) for (const n of t.names) tB.set(n, t);
for (const [n, a] of tA) { const b = tB.get(n); if (!b) { out.types.push(n + ": missing"); continue; }
  for (const f of ["kind", "layout", "ownership", "specRef", "stage", "status", "jniFile"]) if (JSON.stringify(a[f]) !== JSON.stringify(b[f])) out.types.push(n + "." + f + ": " + JSON.stringify(a[f]) + " -> " + JSON.stringify(b[f])); }
console.log(JSON.stringify(out, null, 1));
