// P31-1 第 1 步核对工具：比较两版 next/10 起止标记内的四张表（合并行按类型族展开后逐格比）
// 用法：node table_compare.mjs <基准 next/10 文件> <当前 next/10 文件>
import { readFileSync } from "node:fs";
const [fa, fb] = process.argv.slice(2);
const tables = (txt) => { const out = {}; const re = /<!-- (BUILTIN_\w+)_START -->([\s\S]*?)<!-- \1_END -->/g; let m;
  while ((m = re.exec(txt))) { const rows = m[2].split("\n").filter((l) => l.startsWith("|") && !/^\|\s*:?-/.test(l));
    const header = rows.shift().split("|").slice(1, -1).map((s) => s.trim());
    out[m[1]] = { header, rows: rows.map((r) => r.split(/(?<!\\)\|/).slice(1, -1).map((s) => s.trim())) }; } return out; };
const SC12 = ["i8","i16","i32","i64","u8","u16","u32","u64","f32","f64","bool","char"], INT8 = SC12.slice(0, 8);
const fam = (cell) => { const c = cell.replace(/`/g, "");
  if (/全体 12 定宽标量/.test(c)) return SC12; if (/11 个数值\/字符定宽标量/.test(c)) return SC12.filter((x) => x !== "bool");
  if (/8 个定宽整数标量/.test(c)) return INT8; if (/2 个浮点标量/.test(c)) return ["f32", "f64"];
  const m = c.match(/\b(?:i|u)(?:8|16|32|64)\b|\bf32\b|\bf64\b|\bbool\b|\bchar\b/g); if (/定宽整数|标量/.test(c) && m) return m;
  return c.split(/,\s*/).map((s) => s.trim()); };
const list = (cell) => cell.replace(/`/g, "").split(/,\s*/).map((s) => s.trim());
const A = tables(readFileSync(fa, "utf8")), B = tables(readFileSync(fb, "utf8"));
const report = {};
for (const t of Object.keys(A)) {
  const keyN = t === "BUILTIN_TYPES" ? 1 : 2;
  const idx = (rows) => { const mp = new Map(); for (const r of rows) for (const h of fam(r[0])) for (const x of keyN === 1 ? [""] : list(r[1])) { const k = h + "::" + x; if (!mp.has(k)) mp.set(k, r); } return mp; };
  const ia = idx(A[t].rows), ib = idx(B[t].rows); const diffs = [];
  for (const [k, ra] of ia) { const rb = ib.get(k); if (!rb) { diffs.push(k + ": missing"); continue; }
    const h = k.split("::")[0];
    for (let c = keyN; c < ra.length; c++) { const va = ra[c] ?? "", vb = rb[c] ?? "";
      if (va === vb || va.replace(/\bSelf\b|\bS\b|\bI\b|\bF\b/g, h) === vb) continue;
      diffs.push(k + " [" + A[t].header[c] + "]: " + va + "  =>  " + vb); } }
  for (const k of ib.keys()) if (!ia.has(k)) diffs.push(k + ": new");
  report[t] = diffs;
}
console.log(JSON.stringify(report, null, 1));
