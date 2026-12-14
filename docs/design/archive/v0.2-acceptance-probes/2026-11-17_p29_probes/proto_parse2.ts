
import { lex } from "./src/frontend/lexer.ts";
import { parseTokens } from "./src/frontend/rd_parser.ts";
const snippets: [string, string][] = [
  ["臂 表达式体 后接 ( 起首的臂", "fn f(t: (i64, bool)) -> i64 {\n  return match t {\n    (a, true) -> a\n    (a, false) -> 0\n  }\n}"],
  ["臂 调用体 后接 ( 起首的臂", "fn g(x: i64) -> i64 { return x }\nfn f(t: (i64, bool)) -> i64 {\n  return match t {\n    (a, true) -> g(a)\n    (a, false) -> g(0)\n  }\n}"],
  ["语句 ( 起首（分组表达式语句）", "fn f(x: i64) -> i64 {\n  val y = x\n  (y)\n  return y\n}"],
  ["is 元组模式 后 {", "fn f(t: (i64, bool)) -> i64 {\n  if t is (a, b) {\n    return a\n  }\n  return 0\n}"],
  ["while is 元组模式", "fn f(t: (i64, bool)) -> i64 {\n  while t is (a, true) { return a }\n  return 0\n}"],
];
for (const [name, src] of snippets) {
  const l = lex(src, "p.jn");
  const p = parseTokens(l.tokens, "p.jn");
  const diags = [...l.diagnostics, ...p.diagnostics].map((d) => d.message);
  console.log(name.padEnd(30), "诊断", diags.length, diags.slice(0, 2).join(" ｜ "));
}
