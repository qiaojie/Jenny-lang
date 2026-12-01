import { corpus, lower, coreLower, gen } from "./h.ts";
const code = `
struct N { x: i64 }
trait Bump {
  fn get(self) -> i64
  fn bump_via(self, g: gc N) -> i64 {
    val local: gc N = new gc N { x: 0 }
    g.x = 5
    val cb = fn[copy g]() -> i64 { return g.x }
    return self.get() + local.x + cb()
  }
}
struct S { v: i64 }
impl Bump for S {
  fn get(self) -> i64 { return self.v }
}
fn main_like() -> i64 {
  val g: gc N = new gc N { x: 1 }
  val s: S = S { v: 2 }
  return s.bump_via(g)
}
`;
const r = corpus.checkerVerdict({ id: "p", corpus: "spec_corpus", files: [{ name: "p.jn", text: code }], knownGap: false });
console.log("verdict", r.verdict, r.codes.join(","));
const inputs = r.asts.map((ast: any) => ({ file: ast.span.file, ast }));
const js = gen.generateJs(inputs, null, {}).code;
const cores = inputs.map((i: any) => coreLower.coreOf(i.ast));
const prog = lower.lowerModuleGc(lower.buildLowerGcInput(cores));
const guardRe = /rt\.(gcEnterGuard|gcEnterMethodGuard|gcAssignWrite|gcIndexSet|gcAssignInPlace|gcCompoundAssign)\(([^;]*?)"([^"]+:\d+:\d+)"/g;
console.log("gen 守卫点位:", [...js.matchAll(guardRe)].map((m) => `${m[1]}@${m[3]}`));
console.log("lower 守卫条目:", prog.guardAuditReport.entries.map((e: any) => `${e.kind}@${e.site}/${e.fnName}`));
const trait = cores[0].items.find((it: any) => it.kind === "TraitDecl");
const dm = trait.members.find((m: any) => m.kind === "FnDecl" && m.body !== null);
console.log("默认方法 bump_via 有计划:", prog.fnPlans.has(dm));
console.log("fnPlans 键名:", [...prog.fnPlans.values()].map((p: any) => p.fnName));
console.log("gen 是否发射默认方法体（含 gcShadow/局部 local 声明）:", /"local"/.test(js));
const selfTy = { kind: "TypeName", path: ["Self"], segArgs: [[]], span: dm.span };
console.log("mayContainStrongGc(Self) 无 impl 上下文:", prog.mayContainStrongGc(selfTy));
try { console.log("lookupTypeIdx(Self):", prog.lookupTypeIdx(selfTy)); } catch (e) { console.log("lookupTypeIdx(Self) 抛:", (e as Error).name, (e as Error).message); }
