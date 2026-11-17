// 规范围栏里“读元组分量”的写法（解析不了，所以 usage_scan 数不到）：文本搜索 `val (a, b) =`、`t.0`、`x is (…)`、`match … { (a, b) -> }`、`for (a, b) in`
// 用法：cd compiler && node ../docs/tests/2026-11-17_p29_probes/scan_spec_reads.ts
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { extractSegments } from "../../../compiler/src/frontend/fence_extractor.ts";
const root = join(import.meta.dirname, "..", "..", "..");
const skip = new Set(["archive", "node_modules", ".git"]);
const files: string[] = [];
const walk = (d: string): void => { for (const n of readdirSync(d)) { if (skip.has(n)) continue; const p = join(d, n); if (statSync(p).isDirectory()) walk(p); else if (n.endsWith(".md")) files.push(p); } };
walk(join(root, "docs/design/specs"));
const pats: [string, RegExp][] = [
  ["val 解构", /\b(val|var)\s*\([A-Za-z_][A-Za-z0-9_]*\s*,/],
  ["t.0 / t.1 访问", /[A-Za-z_)\]]\.[0-9]+\b/],
  ["is 元组模式", /\bis\s*\(/],
  ["match 元组模式", /^\s*\([A-Za-z_][A-Za-z0-9_]*\s*,[^)]*\)\s*(if\b[^>]*)?->/],
  ["for 元组模式", /\bfor\s*\(/],
];
let n = 0;
for (const f of files) {
  const rel = relative(root, f);
  const src = readFileSync(f, "utf8");
  for (const seg of extractSegments(src, rel).segments) {
    seg.code.split("\n").forEach((line, i) => {
      for (const [name, re] of pats) if (re.test(line)) { n++; console.log(`${name}\t${rel}:${seg.lineOffset + i}\t${line.trim().slice(0, 120)}`); }
    });
  }
}
console.log(`合计 ${n} 处`);
