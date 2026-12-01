import { lowerSrc, fnPlan, show } from "./h.ts";
const T = (label: string, code: string, fns: string[]) => {
  try {
    const res = lowerSrc([{ name: "p.jn", text: code }]);
    for (const f of fns) console.log(label, f, JSON.stringify(show(res, fnPlan(res, f))));
  } catch (e) { console.log(label, "ERR", (e as Error).message.split("\n")[0]); }
};
T("P1", `
struct Node { v: i64 }
struct Res { v: i64 }
impl Res { fn drop(own self) -> void { val _x: i64 = self.v } }
fn direct() -> i64 { val r: Res = Res { v: 1 }
  return 1 }
fn vec_res() -> i64 { var xs: Vec<Res> = Vec.new()
  xs.push(Res { v: 1 })
  return 1 }
struct W<T> { x: T }
fn generic_wrap() -> i64 { val w: W<Res> = W<Res> { x: Res { v: 2 } }
  return 1 }
fn opt_res() -> i64 { val o: Res? = Res { v: 3 }
  return 1 }
fn heap_res() -> i64 { val h: heap Res = new heap Res { v: 4 }
  return 1 }
`, ["direct", "vec_res", "generic_wrap", "opt_res", "heap_res"]);
T("P3", `
struct N { v: i64 }
trait Sh { fn s(self) -> i64 }
impl Sh for N { fn s(self) -> i64 { return self.v } }
fn tp(p: (gc N, i64), mut q: (gc N, i64), own r: gc? N) -> i64 {
  val d: gc dyn Sh = new gc N { v: 1 }
  return p.1 + q.1 }
`, ["tp"]);
T("P3b", `
struct N { v: i64 }
fn tp(p: (gc N, i64), mut q: (gc N, i64), own r: gc? N) -> i64 {
  return 1 }
`, ["tp"]);
