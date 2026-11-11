// P-27 v2（评审 M1）：原型打印器（待裁定第 3 项取 A + 元素加括号收紧）上的往返：解析 → 打印 → 再解析，AST 相同且打印结果不报 W0304。
// 用法同 b2_w0304.ts（放进导出副本同一相对路径；副本须打 proto_parser.patch、proto_w0304.patch、proto_printer.patch）。
import { lex } from "../../../compiler/src/frontend/lexer.ts";
import { parseTokens } from "../../../compiler/src/frontend/rd_parser.ts";
import { printModule, astEquivalent } from "../../../compiler/src/frontend/ast_printer.ts";
const types = [
  "([]i64)?", "[]i64?", "([3]u8)?", "[3]u8?", "(fn(i64) -> i64)?", "fn(i64?) -> i64?", "([]i64?)?", "(i64?)?",
  "heap? Node", "heap Node?", "heap ([]i64)?", "[]heap? Node", "([](i64?))?", "(i64, bool?)?", "dyn Show?", "Vec<([]u8)?>",
  "[]([]u8)?", "([][]u8)?", "[3]([]u8)?", "(Vec<i64>)?",
  "[]? i64", "[3]? u8", "[]? i64?", "[][]? u8", "[][]? u8?", "[]? []u8", "[](i64, i64)?", "[](fn(i64) -> i64)?", "[]fn(i64) -> i64?",
];
const parse = (src: string) => { const l = lex(src, "<rt>"); const p = parseTokens(l.tokens, "<rt>"); return { ast: p.file, diags: [...l.diagnostics, ...p.diagnostics] }; };
for (const ty of types) {
  const a = parse(`fn f(a: ${ty}) {}\n`);
  const printed = printModule(a.ast);
  const b = parse(printed);
  const line = printed.split("\n").find((x) => x.includes("fn f(")) ?? printed;
  const w1 = a.diags.filter((d) => d.code === "W0304_PROTO").length, w2 = b.diags.filter((d) => d.code === "W0304_PROTO").length;
  const other = b.diags.filter((d) => d.code !== "W0304_PROTO").length;
  console.log(`${ty}\t首次 W0304×${w1}\t打印 ${line.trim()}\t再解析 W0304×${w2}\t其他诊断 ${other}\tAST ${astEquivalent(a.ast, b.ast) ? "同" : "不同"}`);
}
