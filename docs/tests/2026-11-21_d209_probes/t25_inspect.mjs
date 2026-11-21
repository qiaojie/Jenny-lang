// 验收线探查：type_tests T25 正例 / 反例的写法在 parseTokens 阶段是否有解析消息、闭包是否真成为 ClosureExpr。
// 用法：node docs/tests/2026-11-21_d209_probes/t25_inspect.mjs <compiler 目录>
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
const c = resolve(process.argv[2]);
const imp = (p) => import(pathToFileURL(join(c, p)).href);
const { lex } = await imp("src/frontend/lexer.ts");
const { parseTokens } = await imp("src/frontend/rd_parser.ts");
const { checkModuleReport } = await imp("src/sema/check.ts");
const PRE = `
trait Tr {}
struct A { v: i64 }
struct B { v: i64 }
struct C { v: i64 }
impl Tr for A {}
impl Tr for B {}
fn need<U: Tr>(x: U) {}
`;
const cases = {
  "T25 正例原文": PRE + `fn f<T: A | B>(x: T) {
  need(x)
  val c1: fn() = [x] fn() {
    val c2: fn() = [x] fn() {
      need(x)
    }
    c2()
  }
  c1()
  val c3: fn() = [x] fn() => need(x)
  c3()
}`,
  "正确写法：闭包形参携带 T": PRE + `fn f<T: A | B>(x: T) {
  val c1: fn(T) = fn(y: T) { need(y) }
}`,
};
function count(node, kind, acc = { n: 0 }) {
  if (node && typeof node === "object") {
    if (node.kind === kind) acc.n++;
    for (const v of Object.values(node)) if (v && typeof v === "object") count(v, kind, acc);
  }
  return acc.n;
}
for (const [name, src] of Object.entries(cases)) {
  const lx = lex(src, "t.jn");
  const pr = parseTokens(lx.tokens, "t.jn");
  const msgs = [...lx.diagnostics, ...pr.diagnostics].map((d) => d.message);
  const rep = checkModuleReport(pr.file);
  console.log(`## ${name}\n  解析消息 ${msgs.length} 条：${msgs.slice(0, 3).join(" | ")}\n  ClosureExpr 节点数 ${count(pr.file, "ClosureExpr")}\n  诊断：${rep.diagnostics.map((d) => d.code.split("_")[0]).join(",") || "(无)"}`);
}
