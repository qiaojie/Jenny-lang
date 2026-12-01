import { corpus, lower, coreLower, gen } from "./h.ts";
const guardRe = /rt\.(gcEnterGuard|gcEnterMethodGuard|gcAssignWrite|gcIndexSet|gcAssignInPlace|gcCompoundAssign)\(([^;]*?)"([^"]+:\d+:\d+)"/g;
function run(label: string, code: string, f: (prog: any, cores: any) => void) {
  const r = corpus.checkerVerdict({ id: "p", corpus: "spec_corpus", files: [{ name: "p.jn", text: code }], knownGap: false });
  if (r.verdict !== "accepted") { console.log(label, "NOT ACCEPTED", r.codes.join(",")); return; }
  const inputs = r.asts.map((ast: any) => ({ file: ast.span.file, ast }));
  const js = gen.generateJs(inputs, null, {}).code;
  const cores = inputs.map((i: any) => coreLower.coreOf(i.ast));
  const prog = lower.lowerModuleGc(lower.buildLowerGcInput(cores));
  console.log(label, "gen", JSON.stringify([...js.matchAll(guardRe)].map((m) => `${m[1]}(${m[2].includes('"Reserve"') ? "Reserve" : m[2].includes('"Read"') ? "Read" : m[2].includes("MethodGuard") || m[1] === "gcEnterMethodGuard" ? "Dyn" : ""})@${m[3]}`)));
  console.log(label, "lower", JSON.stringify(prog.guardAuditReport.entries.map((e: any) => `${e.kind}@${e.site}/${e.fnName}/${e.capabilities.join("+")}`)));
  f(prog, cores);
}
// B8：泛型 trait 默认方法体内经 T(:= gc N) 的写
run("B8", `
struct N { x: i64 }
trait Hold<T> {
  fn get(self) -> i64
  fn w(self, t: T) -> i64 { return self.get() }
}
trait Wr<T> {
  fn get(self) -> i64
  fn put(self, t: T, v: i64) -> i64
}
struct S { v: i64 }
impl Hold<gc N> for S { fn get(self) -> i64 { return self.v } }
`, () => {});
run("B8b", `
struct N { x: i64 }
struct Box2 { n: gc N }
trait Hold<T> {
  fn get(self) -> i64
  fn w(self, t: T) -> i64 {
    val c = fn[copy t]() -> i64 { return 1 }
    return self.get() + c()
  }
}
struct S { v: i64 }
impl Hold<gc N> for S { fn get(self) -> i64 { return self.v } }
impl Hold<Box2> for Box2 { fn get(self) -> i64 { return 0 } }
`, (prog) => {
  for (const [impl, m] of prog.defaultMethodClosureEnvTypeIdx) for (const [cl, idx] of m) console.log("  env", impl.forType.path.join("."), JSON.stringify(prog.typeTable[idx]?.desc));
});
// B7：gc 接收者调用默认方法（mut self 与 只读 self）
run("B7", `
struct N { x: i64 }
trait Bm {
  fn id(self) -> i64
  fn bump(mut self) -> i64 { return self.id() }
  fn look(self) -> i64 { return self.id() }
}
impl Bm for N { fn id(self) -> i64 { return self.x } }
fn go(g: gc N) -> i64 { return g.bump() + g.look() }
`, () => {});
// B6：handle(own) Res 析构安全点
run("B6", `
struct Res { v: i64 }
impl Res { fn drop(own self) -> void { val _x: i64 = self.v } }
fn h() -> i64 { val hh: handle(own) Res = new handle Res { v: 1 }
  return 1 }
`, (prog, cores) => { const fn = cores[0].items.find((i: any) => i.kind === "FnDecl" && i.name === "h"); console.log("  sp", prog.fnPlans.get(fn).safepoints.map((s: any) => s.reason)); });
