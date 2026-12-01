import { lowerSrc, fnPlan, show } from "./h.ts";
const T = (label: string, code: string, fns: string[]) => {
  try {
    const res = lowerSrc([{ name: "p.jn", text: code }]);
    for (const f of fns) { const pl = fnPlan(res, f); console.log(label, f, JSON.stringify(show(res, pl)), JSON.stringify(pl.directSlots.concat(pl.compositeRoots).map((s: any) => s.astNode?.kind + "@" + s.span.startLine + ":" + s.span.startCol))); }
  } catch (e) { console.log(label, "ERR", (e as Error).message.split("\n")[0]); }
};
const PRE = `
struct N { v: i64 }
struct P { a: gc N, b: gc N }
impl N { fn add(self, o: gc N) -> i64 { return self.v + o.v } }
fn mk() -> gc N { return new gc N { v: 1 } }
fn mko() -> gc? N { return new gc N { v: 1 } }
fn mkv() -> Vec<gc N> { var xs: Vec<gc N> = Vec.new()
  return own xs }
fn use1(a: gc N) -> i64 { return a.v }
fn use2(a: gc N, b: gc N) -> i64 { return a.v + b.v }
fn pure(x: i64) -> i64 { return x }
`;
T("TA", PRE + `
fn t_arg1() -> i64 { return use1(mk()) }
fn t_arg2() -> i64 { return use2(mk(), mk()) }
fn t_recv() -> i64 { return mk().add(mk()) }
fn t_ctor() -> i64 { val p: P = P { a: mk(), b: mk() }
  return p.a.v }
fn t_arr() -> i64 { val xs: [2]gc N = [2]gc N { mk(), mk() }
  return 1 }
fn t_tup() -> i64 { val t: (gc N, gc N) = (mk(), mk())
  return 1 }
fn t_host() -> i64 { var s: i64 = 0
  for n in mkv() { s += n.v }
  if mko() is some(z) { s += z.v }
  return s }
`, ["t_arg1", "t_arg2", "t_recv", "t_ctor", "t_arr", "t_tup", "t_host"]);
