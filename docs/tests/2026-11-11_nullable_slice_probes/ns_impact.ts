// P-27 影响面实测：逐个解析语料、库、基准与规范围栏，按类型 AST 统计切片 / 定长数组与可空的组合写法。
// 用法：cd compiler && node ../docs/tests/2026-11-11_nullable_slice_probes/ns_impact.ts [--list]
// 分类（只看类型树，与正则无关）：
//   bare        []T? / [N]T?：元素是 TypeNullable、元素源码不以 "(" 开头、以 "?" 结尾（落地后报警告的写法）
//   elemParen   [](T?) / [N](T?)：元素是 TypeNullable、元素源码以 "(" 开头（显式写出元素可空）
//   elemRefQ    []heap? T：元素是引用构造器自带的可空（heap? T），不以 "?" 结尾
//   whole       ([]T)? / ([N]T)?：TypeNullable 的内层是切片 / 数组（整体可空，今天只能加括号写）
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { extractSegments } from "../../../compiler/src/frontend/fence_extractor.ts";
import { lex } from "../../../compiler/src/frontend/lexer.ts";
import { parseTokens } from "../../../compiler/src/frontend/rd_parser.ts";

const repo = join(import.meta.dirname, "..", "..", "..");
const groups: Record<string, { dir: string; exts: string[] }> = {
  corpus: { dir: "compiler/tests", exts: [".jn", ".jni"] },
  probes: { dir: "docs/tests/2026-11-11_nullable_slice_probes/cases", exts: [".jn"] },
  library: { dir: "library", exts: [".jn", ".jni"] },
  benchmarks: { dir: "benchmarks", exts: [".jn", ".jni"] },
  specs: { dir: "docs/design/specs", exts: [".md"] },
};
const list = process.argv.includes("--list");
function walk(d: string, exts: string[], out: string[]): void {
  for (const n of readdirSync(d)) {
    if (n === "node_modules") continue;
    const p = join(d, n);
    if (statSync(p).isDirectory()) walk(p, exts, out);
    else if (exts.some((e) => n.endsWith(e))) out.push(p);
  }
}
function* nodes(n: any): Generator<any> {
  if (n === null || typeof n !== "object") return;
  if (Array.isArray(n)) { for (const x of n) yield* nodes(x); return; }
  if (typeof n.kind === "string") yield n;
  for (const [k, v] of Object.entries(n)) if (k !== "span") yield* nodes(v);
}
const result: Record<string, Record<string, number>> = {};
const hits: string[] = [];
for (const [g, { dir, exts }] of Object.entries(groups)) {
  const files: string[] = [];
  walk(join(repo, dir), exts, files);
  const c: Record<string, number> = { files: files.length, segments: 0, parseFail: 0, sliceBare: 0, sliceElemParen: 0, sliceElemRefQ: 0, sliceWhole: 0, arrayBare: 0, arrayElemParen: 0, arrayElemRefQ: 0, arrayWhole: 0 };
  for (const f of files) {
    const src = readFileSync(f, "utf8");
    for (const seg of extractSegments(src, f).segments) {
      c.segments++;
      const lines = seg.code.split("\n");
      const l = lex(seg.code, f);
      const p = parseTokens(l.tokens, f);
      const errs = [...l.diagnostics, ...p.diagnostics].filter((d: any) => !String(d.code ?? "").startsWith("E0109"));
      if (errs.length > 0) { c.parseFail++; if (process.argv.includes("--fails")) console.error(`${relative(repo, f)}: ${errs[0].code ?? ""} ${errs[0].message}`); }
      const text = (s: any): string => {
        if (s.startLine === s.endLine) return lines[s.startLine - 1]!.slice(s.startCol - 1, s.endCol);
        return lines[s.startLine - 1]!.slice(s.startCol - 1) + "…";
      };
      const seen = new Set<any>();
      for (const n of nodes(p.file)) {
        if (seen.has(n)) continue;
        seen.add(n);
        const where = `${relative(repo, f)}:${seg.lineOffset + (n.span?.startLine ?? 1) - 1}`;
        const isSlice = n.kind === "TypeSlice", isArray = n.kind === "TypeArray" || n.kind === "ArrayHead";
        if ((isSlice || isArray) && n.elem.kind === "TypeNullable") {
          const t = text(n.elem.span);
          const kind = t.startsWith("(") ? "ElemParen" : t.endsWith("?") ? "Bare" : "ElemRefQ";
          c[(isSlice ? "slice" : "array") + kind]++;
          hits.push(`${g}\t${(isSlice ? "slice" : "array") + kind}\t${where}\t${text(n.span)}`);
        }
        if (n.kind === "TypeNullable" && (n.inner.kind === "TypeSlice" || n.inner.kind === "TypeArray")) {
          c[(n.inner.kind === "TypeSlice" ? "slice" : "array") + "Whole"]++;
          hits.push(`${g}\t${(n.inner.kind === "TypeSlice" ? "slice" : "array")}Whole\t${where}\t${text(n.span)}`);
        }
      }
    }
  }
  result[g] = c;
}
console.log(JSON.stringify(result, null, 1));
if (list) console.log(hits.join("\n"));
