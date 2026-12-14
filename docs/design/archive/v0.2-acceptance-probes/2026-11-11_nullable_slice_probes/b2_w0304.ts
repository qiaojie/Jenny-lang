// P-27 v2（评审 B2）：在原型（proto_parser.patch + proto_w0304.patch）上数每种写法报几次 W0304。
// 判定按产生式：切片 / 定长数组 / 数组构造头的直接元素由后缀产生式 TypeExpr = BaseType "?" 直接产出时报；分组 (T) 返回新节点，不报。
// 用法：把本文件放在导出副本的同一相对路径下，cd <副本>/compiler && node ../docs/tests/2026-11-11_nullable_slice_probes/b2_w0304.ts
import { lex } from "../../../compiler/src/frontend/lexer.ts";
import { parseTokens } from "../../../compiler/src/frontend/rd_parser.ts";
const types = [
  "[]u8?", "[](u8?)", "[]? u8", "([]u8)?", "[]? u8?", "[]? (u8?)", "[][]u8?", "[][]? u8", "[][]? u8?", "[][]? (u8?)",
  "[](i64, i64)?", "[]((i64, i64)?)", "[]([]u8)?", "[](([]u8)?)", "[3]([]u8)?", "[](fn(i64) -> i64)?", "[]((fn(i64) -> i64)?)",
  "[]heap? Node", "[](heap? Node)", "[3]i64?", "[3](i64?)", "[3]? i64", "Vec<[]u8?>", "fn(i64) -> []u8?", "fn(i64) -> i64?", "[]N",
];
const exprs = ["[3]i64? { 1, null, 3 }", "[3](i64?) { 1, null, 3 }", "new stack [n]u8? { fill: null }", "new stack [n](u8?) { fill: null }"];
const count = (src: string): { w: number; other: string[] } => {
  const l = lex(src, "<b2>"); const p = parseTokens(l.tokens, "<b2>");
  const ds = [...l.diagnostics, ...p.diagnostics];
  return { w: ds.filter((d) => d.code === "W0304_PROTO").length, other: ds.filter((d) => d.code !== "W0304_PROTO").map((d) => d.code ?? "?") };
};
for (const t of types) { const r = count(`fn f(a: ${t}) {}\n`); console.log(`${t}\tW0304×${r.w}${r.other.length ? `\t其他：${r.other.join(",")}` : ""}`); }
for (const e of exprs) { const r = count(`fn f(n: isize) { val a = ${e}\n}\n`); console.log(`${e}\tW0304×${r.w}${r.other.length ? `\t其他：${r.other.join(",")}` : ""}`); }
