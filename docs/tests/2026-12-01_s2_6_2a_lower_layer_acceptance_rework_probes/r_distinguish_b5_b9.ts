import { corpus, lower, coreLower, gen } from "./h.ts";
function lw(code: string) {
  const r = corpus.checkerVerdict({ id: "p", corpus: "spec_corpus", files: [{ name: "p.jn", text: code }], knownGap: false });
  if (r.verdict !== "accepted") { console.log("NOT ACCEPTED", r.codes.join(",")); return null; }
  const inputs = r.asts.map((ast: any) => ({ file: ast.span.file, ast }));
  gen.generateJs(inputs, null, {});
  return lower.lowerModuleGc(lower.buildLowerGcInput(inputs.map((i: any) => coreLower.coreOf(i.ast))));
}
// B5：默认方法内闭包 own 捕获 Self 值，A 含 gc、B 不含
const p5 = lw(`
struct N { x: i64 }
trait Mk {
  fn mk(self) -> Self
  fn f(self) -> i64 {
    val a: Self = self.mk()
    val cb = fn[own a]() -> i64 { return 1 }
    return cb()
  }
}
struct B { v: i64 }
impl Mk for B { fn mk(self) -> B { return B { v: self.v } } }
struct A { h: gc N }
impl Mk for A { fn mk(self) -> A { return A { h: self.h } } }
`);
if (p5) for (const [impl, m] of p5.defaultMethodClosureEnvTypeIdx) for (const [, idx] of m) console.log("B5 env", impl.forType.path.join("."), "idx", idx, JSON.stringify(p5.typeTable[idx]?.desc));
// B9：默认方法内 KA 守卫槽
const p9 = lw(`
struct N { x: i64 }
impl N { fn wr(mut self) { self.x += 1 } }
trait T1 {
  fn id(self) -> i64
  fn go(self, g: gc N) -> i64 { g.wr()
    return self.id() }
}
struct P { v: i64 }
impl T1 for P { fn id(self) -> i64 { return self.v } }
`);
if (p9) for (const [, m] of p9.defaultMethodPlans) for (const [, pl] of m) console.log("B9 slots", JSON.stringify(pl.directSlots.map((s: any) => s.kind)));
