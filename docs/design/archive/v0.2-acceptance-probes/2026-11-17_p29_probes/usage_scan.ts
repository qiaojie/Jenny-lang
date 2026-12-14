// 全库元组用量扫描：用项目自己的词法 / 解析器，数 TypeTuple（类型位）与 TupleExpr（表达式位）节点，逐处列出源码行。
// 用法：cd compiler && node ../docs/tests/2026-11-17_p29_probes/usage_scan.ts [--list]
// 范围：compiler/tests、library、benchmarks 下的 .jn / .jni，docs/design/specs 下（不含 archive）的 .md 围栏；
//       解析失败的段另计（元组读分量写法本来就解析失败，另用文本搜索补）。
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { extractSegments } from "../../../compiler/src/frontend/fence_extractor.ts";
import { lex } from "../../../compiler/src/frontend/lexer.ts";
import { parseTokens } from "../../../compiler/src/frontend/rd_parser.ts";

const root = join(import.meta.dirname, "..", "..", "..");
const list = process.argv.includes("--list");
const skipDir = new Set(["node_modules", ".git", ".worktrees", "archive", "2026-11-17_p29_probes"]);
function walk(d: string, out: string[], exts: string[]): void {
  for (const n of readdirSync(d)) {
    if (skipDir.has(n)) continue;
    const p = join(d, n);
    const st = statSync(p);
    if (st.isDirectory()) walk(p, out, exts);
    else if (exts.some((e) => n.endsWith(e))) out.push(p);
  }
}
const files: { path: string; group: string }[] = [];
for (const [dir, group, exts] of [
  ["compiler/tests", "语料与测试", [".jn", ".jni"]],
  ["library", "library", [".jn", ".jni"]],
  ["benchmarks", "benchmarks", [".jn", ".jni"]],
  ["docs/design/specs", "规范围栏", [".md"]],
] as const) {
  const acc: string[] = [];
  walk(join(root, dir), acc, [...exts]);
  for (const p of acc) files.push({ path: p, group });
}
interface Hit { kind: string; file: string; line: number; text: string }
const hits: Hit[] = [];
const failed: Record<string, number> = {};
const segCount: Record<string, number> = {};
const visit = (n: unknown, f: (x: any) => void): void => {
  if (n === null || typeof n !== "object") return;
  if (Array.isArray(n)) { for (const x of n) visit(x, f); return; }
  const o = n as any;
  if (typeof o.kind === "string") f(o);
  for (const [k, v] of Object.entries(o)) if (k !== "span") visit(v, f);
};
for (const { path, group } of files) {
  const rel = relative(root, path);
  const src = readFileSync(path, "utf8");
  const lines = src.split("\n");
  let segs;
  try { segs = extractSegments(src, rel).segments; } catch { continue; }
  for (const seg of segs) {
    segCount[group] = (segCount[group] ?? 0) + 1;
    const l = lex(seg.code, rel);
    const p = parseTokens(l.tokens, rel);
    if (l.diagnostics.length + p.diagnostics.length > 0) { failed[group] = (failed[group] ?? 0) + 1; continue; }
    visit(p.file, (x) => {
      if (x.kind === "TypeTuple" || x.kind === "TupleExpr") {
        const line = x.span.startLine + seg.lineOffset - 1;
        hits.push({ kind: x.kind, file: rel, line, text: (lines[line - 1] ?? "").trim().slice(0, 140) });
      }
    });
  }
}
const byGroup = (g: string) => files.filter((f) => f.group === g).map((f) => relative(root, f.path));
for (const g of ["语料与测试", "library", "benchmarks", "规范围栏"]) {
  const gs = new Set(byGroup(g));
  const hs = hits.filter((h) => gs.has(h.file));
  const fs = new Set(hs.map((h) => h.file));
  console.log(`${g}：扫描 ${gs.size} 个文件、${segCount[g] ?? 0} 个代码段（解析失败 ${failed[g] ?? 0} 段，不计入）；含元组的文件 ${fs.size} 个；TypeTuple ${hs.filter((h) => h.kind === "TypeTuple").length} 处，TupleExpr ${hs.filter((h) => h.kind === "TupleExpr").length} 处`);
}
if (list) for (const h of hits) console.log(`${h.kind}\t${h.file}:${h.line}\t${h.text}`);
