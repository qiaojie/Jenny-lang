import { corpus, lower, coreLower, gen } from "./h.ts";
const guardRe = /rt\.(gcEnterGuard|gcEnterMethodGuard|gcAssignWrite|gcIndexSet|gcAssignInPlace|gcCompoundAssign)\(([^;]*?)"([^"]+:\d+:\d+)"/g;
function run(label: string, code: string) {
  const r = corpus.checkerVerdict({ id: "p", corpus: "spec_corpus", files: [{ name: "p.jn", text: code }], knownGap: false });
  if (r.verdict !== "accepted") { console.log(label, "NOT ACCEPTED", r.verdict, r.codes.join(",")); return null; }
  const inputs = r.asts.map((ast: any) => ({ file: ast.span.file, ast }));
  const js = gen.generateJs(inputs, null, {}).code;
  const cores = inputs.map((i: any) => coreLower.coreOf(i.ast));
  let prog;
  try { prog = lower.lowerModuleGc(lower.buildLowerGcInput(cores)); } catch (e) { console.log(label, "LOWER THROW", (e as Error).message); return null; }
  const gs = [...js.matchAll(guardRe)].map((m) => m[3]).sort();
  const ls = prog.guardAuditReport.entries.map((e: any) => e.site).sort();
  console.log(label, "gen守卫", JSON.stringify(gs), "lower", JSON.stringify(prog.guardAuditReport.entries.map((e: any) => `${e.kind}@${e.site}/${e.fnName}/${e.capabilities.join("+")}`)));
  return { cores, prog };
}
const showPlan = (prog: any, p: any) => p === undefined ? "无计划" : JSON.stringify({ d: p.directSlots.map((s: any) => `${s.name}:${s.kind}${s.isBorrowedParam ? ":B" : ""}${s.isMutParam ? ":M" : ""}`), c: p.compositeRoots.map((c: any) => `${c.name}:${c.hostKind}:${JSON.stringify(prog.typeTable[c.typeIdx]?.desc)}`), ret: p.returnTransitRoot, sp: p.safepoints.map((s: any) => s.reason) });
function dm(res: any) {
  const out: string[] = [];
  for (const [impl, m] of res.prog.defaultMethodPlans) for (const [fd, p] of m) out.push(`${impl.forType?.path?.join(".") ?? "?"}::${fd.name} => ${showPlan(res.prog, p)}`);
  for (const [impl, m] of res.prog.defaultMethodClosurePlans) for (const [cl, p] of m) out.push(`${impl.forType?.path?.join(".") ?? "?"}::closure@${cl.span.startLine} => ${showPlan(res.prog, p)} env=${JSON.stringify(res.prog.typeTable[res.prog.defaultMethodClosureEnvTypeIdx.get(impl)?.get(cl) ?? 0]?.desc)}`);
  return out;
}
// R1：两个 impl，Self 一个含 gc、一个不含；默认方法里 Self 局部 + 闭包捕获 Self 值 + 写 gc 字段
const r1 = run("R1", `
struct N { x: i64 }
trait Mk {
  fn mk(self) -> Self
  fn twice(self, g: gc N) -> i64 {
    val a: Self = self.mk()
    g.x = 7
    val cb = fn[copy g]() -> i64 { return g.x }
    return cb()
  }
}
struct A { h: gc N }
impl Mk for A { fn mk(self) -> A { return A { h: self.h } } }
struct B { v: i64 }
impl Mk for B { fn mk(self) -> B { return B { v: self.v } } }
struct C { v: i64 }
impl Mk for C {
  fn mk(self) -> C { return C { v: self.v } }
  fn twice(self, g: gc N) -> i64 { return 0 }
}
`);
if (r1) for (const l of dm(r1)) console.log("  ", l);
// R2：泛型 trait 实参替换 T := gc N
const r2 = run("R2", `
struct N { x: i64 }
trait Hold<T> {
  fn get(self) -> i64
  fn keep(self, own t: T) -> i64 {
    val u: T = own t
    return self.get()
  }
}
struct S { v: i64 }
impl Hold<gc N> for S { fn get(self) -> i64 { return self.v } }
struct S2 { v: i64 }
impl Hold<i64> for S2 { fn get(self) -> i64 { return self.v } }
`);
if (r2) for (const l of dm(r2)) console.log("  ", l);
// R3：默认方法内 gc 接收者方法调用（self 模态 mut / read）与 mut 实参
const r3 = run("R3", `
struct N { x: i64 }
impl N {
  fn rd(self) -> i64 { return self.x }
  fn wr(mut self) { self.x += 1 }
}
fn bump(mut n: N) { n.x += 1 }
trait T1 {
  fn id(self) -> i64
  fn go(self, g: gc N) -> i64 {
    g.wr()
    bump(mut *g)
    return g.rd() + self.id()
  }
}
struct P { v: i64 }
impl T1 for P { fn id(self) -> i64 { return self.v } }
`);
if (r3) for (const l of dm(r3)) console.log("  ", l);
