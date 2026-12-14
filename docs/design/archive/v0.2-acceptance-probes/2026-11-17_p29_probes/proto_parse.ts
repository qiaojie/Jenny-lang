// 原型验证（P-29）：只验证文法层可行——在导出副本上打补丁后，解析下列片段，打印诊断与顶层 AST 形状。补丁见 proto_parse.patch。
// 用法：cd <打补丁的副本>/compiler && node proto_parse.ts
import { lex } from "./src/frontend/lexer.ts";
import { parseTokens } from "./src/frontend/rd_parser.ts";
const snippets: [string, string][] = [
  ["t.0", "fn f(t: (i64, bool)) -> i64 { return t.0 }"],
  ["t.0.1", "fn f(t: ((i64, i64), bool)) -> i64 { return t.0.1 }"],
  ["t.1.0", "fn f(t: (bool, (i64, i64))) -> i64 { return t.1.0 }"],
  ["t.p0.p1", "fn f(t: ((i64, i64), bool)) -> i64 { return t.p0.p1 }"],
  ["t.0 = 5", "fn f() -> i64 { var t: (i64, bool) = (1, true)\n  t.0 = 5\n  return 0 }"],
  ["val (a, b) = t", "fn f(t: (i64, bool)) -> i64 {\n  val (a, b) = t\n  return a\n}"],
  ["val (a, (b, c)) = t", "fn f(t: (i64, (i64, i64))) -> i64 {\n  val (a, (b, c)) = t\n  return a\n}"],
  ["val (a) = t（分组）", "fn f(t: i64) -> i64 {\n  val (a) = t\n  return a\n}"],
  ["match 元组模式", "fn f(t: (i64, bool)) -> i64 {\n  match t {\n    (a, true) -> { return a }\n    (a, false) -> { return 0 }\n  }\n  return 0\n}"],
  ["is 元组模式", "fn f(t: (i64, bool)) -> i64 {\n  if t is (a, b) { return a }\n  return 0\n}"],
  ["is 元组模式 + &&", "fn f(t: (i64, bool)) -> i64 {\n  if t is (a, b) && b { return a }\n  return 0\n}"],
  ["for 元组模式", "fn f(v: Vec<(i64, bool)>) -> i64 {\n  for (a, b) in v { return a }\n  return 0\n}"],
  ["fn f<...T>", "fn f<...T>(x: i64) -> i64 { return x }"],
  ["struct S<...T>", "struct Tuple<...T> { pub ...p: T }"],
  ["fn f<A, ...T>", "fn f<A, ...T>(x: i64) -> i64 { return x }"],
  ["区间 0..3 与 0..=3", "fn f() -> i64 { for i in 0..3 { } \n for j in 0..=3 { } \n return 0 }"],
  ["值层变参 ...xs", "fn sum(...xs: i64) -> i64 { return 0 }"],
];
for (const [name, src] of snippets) {
  const l = lex(src, "p.jn");
  const p = parseTokens(l.tokens, "p.jn");
  const diags = [...l.diagnostics, ...p.diagnostics].map((d) => d.message);
  console.log(`${name.padEnd(24)} 诊断 ${diags.length}${diags.length ? "：" + diags.slice(0, 2).join(" ｜ ") : ""}`);
}
