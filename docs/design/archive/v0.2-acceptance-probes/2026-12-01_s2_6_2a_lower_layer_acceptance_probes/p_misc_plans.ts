import { lowerSrc, fnPlan, show } from "./h.ts";
const T = (label: string, code: string, fns: string[]) => {
  try {
    const res = lowerSrc([{ name: "p.jn", text: code }]);
    for (const f of fns) console.log(label, f, JSON.stringify(show(res, fnPlan(res, f))));
  } catch (e) { console.log(label, "ERR", (e as Error).message.split("\n")[0]); }
};
// P1：Vec<Res>（Res 带 drop 钩子）作用域退出应识别为 user_drop_hook 安全点
T("P1", `
struct Node { v: i64 }
struct Res { v: i64 }
impl Drop for Res { fn drop(mut self) { val g: gc Node = new gc Node { v: 1 } } }
fn direct() -> i64 { val r: Res = Res { v: 1 }
  return 1 }
fn vec_res() -> i64 { var xs: Vec<Res> = Vec.new()
  xs.push(Res { v: 1 })
  return 1 }
struct W<T> { x: T }
fn generic_wrap() -> i64 { val w: W<Res> = W<Res> { x: Res { v: 2 } }
  return 1 }
`, ["direct", "vec_res", "generic_wrap"]);
// P2：泛型 T 局部 → compositeRoots type_param
T("P2", `
fn id<T>(own x: T) -> T { val y: T = own x
  return own y }
`, ["id"]);
// P3：复合形参 (gc N, i64) 只读借用 / mut；gc dyn / gc fn 局部
T("P3", `
struct N { v: i64 }
trait Sh { fn s(self) -> i64 }
impl Sh for N { fn s(self) -> i64 { return self.v } }
fn tp(p: (gc N, i64), mut q: (gc N, i64), own r: gc? N) -> i64 {
  val d: gc dyn Sh = new gc N { v: 1 }
  return p.1 + q.1 }
`, ["tp"]);
// P4：返回 T ! E 含 gc ok 侧 → returnTransitRoot composite；返回 gc? → direct
T("P4", `
struct N { v: i64 }
error E { Bad }
fn r1() -> gc N ! E { return new gc N { v: 1 } }
fn r2() -> gc? N { return null }
fn r3() -> (gc N, i64) { return (new gc N { v: 1 }, 2) }
`, ["r1", "r2", "r3"]);
// P5：嵌套作用域同名遮蔽 gc 局部，各自独立槽
T("P5", `
struct N { v: i64 }
fn sh() -> i64 {
  val a: gc N = new gc N { v: 1 }
  if true { val a: gc N = new gc N { v: 2 }
    return a.v }
  return a.v }
`, ["sh"]);
// P6：while is / for 绑定 gc 元素
T("P6", `
struct N { v: i64 }
fn wl(xs: Vec<gc N>, o: gc? N) -> i64 {
  var s: i64 = 0
  for n in xs { s += n.v }
  var cur: gc? N = o
  while cur is some(c) { s += c.v
    cur = null }
  return s }
`, ["wl"]);
