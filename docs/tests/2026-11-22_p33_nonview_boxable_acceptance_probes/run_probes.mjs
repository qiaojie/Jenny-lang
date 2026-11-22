// P-33 / D231 独立验收留出探针（claude-acceptance，2026-11-22）
// 用法：node run_probes.mjs <编译器 jenny.ts 路径> [输出目录] [非 OK 项详细输出日志]
// 把探针写到 <输出目录>（默认本脚本目录下 cases/），逐个跑 check（正例另跑 run --fn good），
// 打印“编号 | 期望 | 实测 | 判定”。期望写法：[] 表示零诊断；["E0515"] 表示诊断码集合恰为该集合。
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const jenny = process.argv[2];
const outDir = process.argv[3] ?? path.join(here, "cases");
if (!jenny) { console.error("usage: node run_probes.mjs <jenny.ts> [outDir]"); process.exit(2); }

const TOML = (name, deps = []) =>
  `[package]\nname = "${name}"\n` + (deps.length ? `\n[dependencies]\n` + deps.map((d) => `${d} = { path = "${d}" }`).join("\n") + "\n" : "");
const JNI = (body) => "```jenny_decl\n" + body.trim() + "\n```\n";

/** @type {{id:string, dim:string, desc:string, files:Record<string,string>, entry:string, expect:string[], run?:boolean}[]} */
const P = [];
const single = (id, dim, desc, src, expect, run = false) =>
  P.push({ id, dim, desc, files: { [`${id}.jn`]: src }, entry: `${id}.jn`, expect, run });

// ---------- 维度 1：本作用域直接声明 ----------
single("h01", "1 本地", "struct Box<T> { v: heap T } 缺 Boxable", `struct Box<T> { v: heap T }\n`, ["E0515"]);
single("h02", "1 本地", "Box<T: Boxable> 正例，jrt 断言值", `
struct Box<T: Boxable> { v: heap T }
fn mk<T: Boxable>(own x: T) -> Box<T> { return Box { v: new heap own x } }
fn good() -> i64 {
  val b: Box<i64> = mk(41)
  assert(*b.v == 41)
  return *b.v + 1
}
`, [], true);
single("h03", "1 本地", "调用点：Box<T: Boxable> 以 str 实例化（字面量构造）", `
struct Box<T: Boxable> { v: heap T }
fn bad(s: str) -> i64 {
  val b: Box<str> = Box { v: new heap s }
  return 0
}
`, ["E0515"]);
single("h04", "1 本地", "调用点：boxed<T: Boxable> 以 str 推断实例化", `
fn boxed<T: Boxable>(own x: T) -> heap T { return new heap own x }
fn bad(s: str) -> i64 {
  val h = boxed(s)
  return 0
}
`, ["E0515"]);
single("h05", "1 本地", "调用点：boxed<T: Boxable> 以只含视图字段的记录实例化", `
struct V { s: str }
fn boxed<T: Boxable>(own x: T) -> heap T { return new heap own x }
fn bad(s: str) -> i64 {
  val h = boxed(V { s: s })
  return 0
}
`, ["E0515"]);
single("h06", "1 本地", "调用点：boxed 以 i64?（NonView 但非 Boxable）实例化", `
fn boxed<T: Boxable>(own x: T) -> heap T { return new heap own x }
fn bad(x: i64?) -> i64 {
  val h = boxed(x)
  return 0
}
`, ["E0515"]);
single("h07", "1 本地", "调用点：boxed 以 heap i64 实例化（引用构造器不 Boxable）", `
fn boxed<T: Boxable>(own x: T) -> heap T { return new heap own x }
fn bad(own x: heap i64) -> i64 {
  val h = boxed(own x)
  return 0
}
`, ["E0515"]);
single("h08", "1 本地", "NonView 不蕴含 Boxable：<T: NonView> 用 heap T", `
fn bad<T: NonView>(own x: T) -> heap T { return new heap own x }
`, ["E0515"]);
single("h09", "1 本地", "泛型转发：外层 U 无约束调 boxed<T: Boxable>（无标注局部）", `
fn boxed<T: Boxable>(own x: T) -> heap T { return new heap own x }
fn outer<U>(own x: U) -> i64 {
  val h = boxed(own x)
  return 0
}
`, ["E0515"]);
single("h10", "1 本地", "泛型转发：外层 U: NonView 调 boxed<T: Boxable>", `
fn boxed<T: Boxable>(own x: T) -> heap T { return new heap own x }
fn outer<U: NonView>(own x: U) -> i64 {
  val h = boxed(own x)
  return 0
}
`, ["E0515"]);
single("h11", "1 本地", "无标注 new heap own x（泛型 T 无约束）", `
fn leak<T>(own x: T) -> i64 {
  val h = new heap own x
  return 0
}
`, ["E0515"]);
single("h12", "1 本地", "显式实参 need<V>：只含视图字段记录实例化 NonView", `
struct V { s: str }
fn need<T: NonView>(x: T) -> i64 { return 0 }
fn bad1(s: str) -> i64 { return need<V>(V { s: s }) }
`, ["E0515"]);
single("h13", "1 本地", "定长数组 [2]str 实例化 NonView", `
fn need<T: NonView>(own x: T) -> i64 { return 0 }
fn bad2(s: str) -> i64 { return need([s, s]) }
`, ["E0515"]);
single("h14", "1 本地", "类型集含视图候选 <T: i64 | str> 放进 Vec<T>", `
fn bad<T: i64 | str>(own x: T) -> Vec<T> { return Vec.new() }
`, ["E0515"]);
single("h15", "1 本地", "类型集全非视图 <T: i64 | u8> 放进 Vec<T>，jrt 断言", `
fn mk<T: i64 | u8>(own x: T) -> Vec<T> {
  var v: Vec<T> = Vec.new()
  v.push(own x)
  return v
}
fn good() -> i64 {
  val v: Vec<i64> = mk(5)
  assert(v.len() == 1)
  return v.len().as<i64>()
}
`, [], true);
single("h16", "1 本地", "enum 载荷 heap T 缺 Boxable", `
enum E<T> { A(heap T), B }
`, ["E0515"]);
single("h17", "1 本地", "impl<T> 方法体 heap T 缺 Boxable（形参来自 impl）", `
struct W<T> { x: T }
impl<T> W<T> {
  fn boxit(own self) -> i64 {
    val h: heap T = new heap own self.x
    return 0
  }
}
`, ["E0515"]);
single("h18", "1 本地", "trait: NonView 默认体用 heap Self（缺 Boxable）", `
trait Rep: NonView {
  fn boxme(own self) -> heap Self { return new heap own self }
}
`, ["E0515"]);
single("h19", "1 本地", "trait: Boxable 默认体用 heap Self，jrt 断言", `
trait Rep: Boxable {
  fn v(self) -> i64
  fn boxme(own self) -> heap Self { return new heap own self }
}
struct It { n: i64 }
impl Rep for It { fn v(self) -> i64 { return self.n } }
fn good() -> i64 {
  val h: heap It = It { n: 7 }.boxme()
  assert((*h).n == 7)
  return (*h).n
}
`, [], true);
single("h20", "1 本地", "impl Rep for 只含视图字段记录（Rep: NonView）", `
trait Rep: NonView { fn t(self) -> i64 }
struct V { s: str }
impl Rep for V { fn t(self) -> i64 { return 1 } }
`, ["E0515"]);
single("h21", "1 本地", "impl Rep for i64?（Rep: Boxable，可空不 Boxable）", `
trait Rep: Boxable { fn t(self) -> i64 }
impl Rep for i64? { fn t(self) -> i64 { return 1 } }
`, ["E0515"]);
single("h22", "1 本地", "D231：TrivialCopy 以 str 实例化（G-32：视图不属 TrivialCopy）", `
fn need<T: TrivialCopy>(x: T) -> i64 { return 0 }
fn bad(s: str) -> i64 { return need(s) }
`, ["E0515"]);
single("h23", "1 本地", "D231：Send 以只含视图字段记录实例化", `
struct V { s: str }
fn need<T: Send>(x: T) -> i64 { return 0 }
fn bad(s: str) -> i64 { return need(V { s: s }) }
`, ["E0515"]);
single("h24", "1 本地", "D231：UniqueMove 以 String / 含 Vec 记录（正例）jrt 断言", `
struct U { v: Vec<i64> }
fn need<T: UniqueMove>(own x: T) -> i64 { return 4 }
fn good() -> i64 {
  var v: Vec<i64> = Vec.new()
  val r: i64 = need(own U { v: own v })
  assert(r == 4)
  return r
}
`, [], true);
single("h25", "1 本地", "D231：<T: Send> 转发给 <U: NonView>（闭包传递），jrt 断言", `
fn mk<U: NonView>(own x: U) -> Vec<U> {
  var v: Vec<U> = Vec.new()
  v.push(own x)
  return v
}
fn via<T: Send>(own x: T) -> isize { return mk(own x).len() }
fn good() -> i64 {
  assert(via(3) == 1)
  return 1
}
`, [], true);
single("h26", "1 本地", "Q5：heap dyn NonView / dyn Boxable 作字段", `
struct S { d: heap dyn Boxable }
`, ["E0343"]);
single("h27", "1 本地", "嵌套泛型别名：type HB<T> = heap T; type HB2<T> = HB<T>; 无约束 U 用 HB2<U>", `
type HB<T> = heap T
type HB2<T> = HB<T>
fn bad<U>(b: HB2<U>) -> i64 { return 0 }
`, ["E0515"]);
single("h28", "1 本地", "嵌套泛型别名代入视图：HB2<str> 作字段", `
type HB<T> = heap T
type HB2<T> = HB<T>
struct S { b: HB2<str> }
`, ["E0305"]);
single("h29", "1 本地", "泛型别名 V<T> = Vec<T> 在 struct 泛型字段 V<U> 无约束", `
type V<T> = Vec<T>
struct Bag<U> { items: V<U> }
`, ["E0515"]);
single("h30", "1 本地", "结构体字段经泛型 struct 间接实例化 Bag<str>（Bag<T: NonView>）", `
struct Bag<T: NonView> { items: Vec<T> }
struct Outer { b: Bag<str> }
`, ["E0515"]);
single("h31", "1 本地", "UAF 原路径：Box<T: Boxable> 在函数体以 str 实例化后返回", `
struct Box<T: Boxable> { v: heap T }
fn mk<T: Boxable>(own x: T) -> Box<T> { return Box { v: new heap own x } }
fn leak() -> Box<str> {
  val s: String = String.from_str("hi")
  return mk(s.as_str())
}
`, ["E0515"]);
single("h32", "1 本地", "impl<T> Bag<T> 头部（Bag<T: NonView>）漏写约束", `
struct Bag<T: NonView> { items: Vec<T> }
impl<T> Bag<T> {
  fn n(self) -> isize { return self.items.len() }
}
`, ["E0515"]);
single("h33", "1 本地", "无标注 Vec 推断元素为 str（函数体；不得零诊断）", `
fn f(s: str) -> isize {
  var v = Vec.new()
  v.push(s)
  return v.len()
}
`, ["!"]);
single("h34", "1 本地", "无标注 Vec 推断元素为无约束 T（无任何类型标注出现 Vec<T>；不得零诊断）", `
fn f<T>(own x: T) -> isize {
  var v = Vec.new()
  v.push(own x)
  return v.len()
}
`, ["!"]);
single("h37", "1 本地", "impl<T> Rep for W<T>（Rep: NonView，W<T> { x: T }，T 无约束）", `
trait Rep: NonView { fn t(self) -> i64 }
struct W<T> { x: T }
impl<T> Rep for W<T> { fn t(self) -> i64 { return 1 } }
`, ["E0515"]);
single("h38", "1 本地", "impl<T: NonView> Rep for W<T> 正例 + <U: Rep> 放进 Vec<U>，jrt 断言", `
trait Rep: NonView { fn t(self) -> i64 }
struct W<T> { x: T }
impl<T: NonView> Rep for W<T> { fn t(self) -> i64 { return 1 } }
fn put<U: Rep>(own u: U) -> isize {
  var v: Vec<U> = Vec.new()
  v.push(own u)
  return v.len()
}
fn good() -> i64 {
  assert(put(W { x: 3 }) == 1)
  return 1
}
`, [], true);
single("h39", "1 本地", "D231：UniqueMove 以无约束 W<T> 单独实例化（N44 b8 拆出单测）", `
struct W<T> { x: T }
fn need_unique<T: UniqueMove>(own x: T) -> i64 { return 0 }
fn b8<T>(own w: W<T>) -> i64 { return need_unique(own w) }
`, ["E0515"]);
single("h35", "1 本地", "h34 再以 str 调用（端到端不得零诊断）", `
fn f<T>(own x: T) -> isize {
  var v = Vec.new()
  v.push(own x)
  return v.len()
}
fn g(s: str) -> isize { return f(s) }
`, ["!"]);
single("h36", "1 本地", "Vec.new<T>() 显式实参在无约束 T 下（表达式位类型实参）", `
fn f<T>(own x: T) -> isize {
  var v = Vec.new<T>()
  return 0
}
`, ["!"]);

// ---------- 维度 2：成员导入 / 约束别名改名 ----------
P.push({
  id: "h40", dim: "2 成员导入", desc: "import pa.{Tag}（Tag: Boxable）+ 约束别名改名 type Rp = Tag；Rp 作 heap T 约束，jrt 断言",
  files: {
    "h40/Tapestry.toml": TOML("case", ["pa"]),
    "h40/pa/Tapestry.toml": TOML("pa"),
    "h40/pa/pkg.jni": JNI(`module pa\n\npub trait Tag: Boxable {\n  fn id(self) -> i64\n}`),
    "h40/case.jn": `module case
import pa
import pa.{Tag}
type Rp = Tag
struct It { n: i64 }
impl Tag for It { fn id(self) -> i64 { return self.n } }
fn bx<T: Rp>(own x: T) -> heap T { return new heap own x }
fn good() -> i64 {
  val h: heap It = bx(It { n: 3 })
  assert((*h).id() == 3)
  return (*h).id()
}
`,
  }, entry: "h40/case.jn", expect: [], run: true,
});
P.push({
  id: "h41", dim: "2 成员导入", desc: "import pa.{Tag}（Tag: NonView）不蕴含 Boxable：heap T 应拒",
  files: {
    "h41/Tapestry.toml": TOML("case", ["pa"]),
    "h41/pa/Tapestry.toml": TOML("pa"),
    "h41/pa/pkg.jni": JNI(`module pa\n\npub trait Tag: NonView {\n  fn id(self) -> i64\n}`),
    "h41/case.jn": `module case
import pa
import pa.{Tag}
fn bad<T: Tag>(own x: T) -> heap T { return new heap own x }
`,
  }, entry: "h41/case.jn", expect: ["E0515"],
});
P.push({
  id: "h42", dim: "2 成员导入", desc: "导入的泛型 struct pa.{Box}（Box<T: Boxable>）以 str 实例化",
  files: {
    "h42/Tapestry.toml": TOML("case", ["pa"]),
    "h42/pa/Tapestry.toml": TOML("pa"),
    "h42/pa/pkg.jni": JNI(`module pa\n\npub struct Box<T: Boxable> { pub v: heap T }`),
    "h42/case.jn": `module case
import pa
import pa.{Box}
struct Hold { b: Box<str> }
`,
  }, entry: "h42/case.jn", expect: ["E0515"],
});
P.push({
  id: "h43", dim: "2 成员导入", desc: "导入的约束别名 pa.{Key}（Key = NonView + Eq）用于 Vec<T>，jrt 断言",
  files: {
    "h43/Tapestry.toml": TOML("case", ["pa"]),
    "h43/pa/Tapestry.toml": TOML("pa"),
    "h43/pa/pkg.jni": JNI(`module pa\n\npub type Key = NonView + Eq`),
    "h43/case.jn": `module case
import pa
import pa.{Key}
fn mk<T: Key>(own x: T) -> Vec<T> {
  var v: Vec<T> = Vec.new()
  v.push(own x)
  return v
}
fn good() -> i64 {
  val v: Vec<i64> = mk(2)
  assert(v.len() == 1)
  return 1
}
`,
  }, entry: "h43/case.jn", expect: [], run: true,
});
P.push({
  id: "h44", dim: "2 成员导入", desc: "导入泛型别名 pa.{HB}（HB<T> = heap T）在无约束 U 上使用",
  files: {
    "h44/Tapestry.toml": TOML("case", ["pa"]),
    "h44/pa/Tapestry.toml": TOML("pa"),
    "h44/pa/pkg.jni": JNI(`module pa\n\npub type HB<T> = heap T`),
    "h44/case.jn": `module case
import pa
import pa.{HB}
fn bad<U>(b: HB<U>) -> i64 { return 0 }
`,
  }, entry: "h44/case.jn", expect: ["E0515"],
});

// ---------- 维度 3：模块限定路径 ----------
P.push({
  id: "h50", dim: "3 模块限定", desc: "impl pa.Tag for str（pa.Tag: NonView）",
  files: {
    "h50/Tapestry.toml": TOML("case", ["pa"]),
    "h50/pa/Tapestry.toml": TOML("pa"),
    "h50/pa/pkg.jni": JNI(`module pa\n\npub trait Tag: NonView {\n  fn id(self) -> i64\n}`),
    "h50/case.jn": `module case
import pa
impl pa.Tag for str { fn id(self) -> i64 { return 1 } }
`,
  }, entry: "h50/case.jn", expect: ["E0515"],
});
P.push({
  id: "h51", dim: "3 模块限定", desc: "限定泛型 struct pa.Box<str> 作字段",
  files: {
    "h51/Tapestry.toml": TOML("case", ["pa"]),
    "h51/pa/Tapestry.toml": TOML("pa"),
    "h51/pa/pkg.jni": JNI(`module pa\n\npub struct Box<T: Boxable> { pub v: heap T }`),
    "h51/case.jn": `module case
import pa
struct Hold { b: pa.Box<str> }
`,
  }, entry: "h51/case.jn", expect: ["E0515"],
});
P.push({
  id: "h52", dim: "3 模块限定", desc: "限定泛型 struct pa.Box<U>，U 无约束",
  files: {
    "h52/Tapestry.toml": TOML("case", ["pa"]),
    "h52/pa/Tapestry.toml": TOML("pa"),
    "h52/pa/pkg.jni": JNI(`module pa\n\npub struct Box<T: Boxable> { pub v: heap T }`),
    "h52/case.jn": `module case
import pa
struct Hold<U> { b: pa.Box<U> }
`,
  }, entry: "h52/case.jn", expect: ["E0515"],
});
P.push({
  id: "h53", dim: "3 模块限定", desc: "限定调用 pa.save(s)（save<T: Boxable>）传只含视图字段记录",
  files: {
    "h53/Tapestry.toml": TOML("case", ["pa"]),
    "h53/pa/Tapestry.toml": TOML("pa"),
    "h53/pa/pkg.jni": JNI(`module pa\n\npub fn save<T: Boxable>(own x: T) -> heap T`),
    "h53/case.jn": `module case
import pa
struct V { s: str }
fn bad(s: str) -> i64 {
  val h = pa.save(V { s: s })
  return 0
}
`,
  }, entry: "h53/case.jn", expect: ["E0515"],
});
P.push({
  id: "h54", dim: "3 模块限定", desc: "限定约束别名 pa.Key（NonView + Eq）不蕴含 Boxable，heap T 应拒",
  files: {
    "h54/Tapestry.toml": TOML("case", ["pa"]),
    "h54/pa/Tapestry.toml": TOML("pa"),
    "h54/pa/pkg.jni": JNI(`module pa\n\npub type Key = NonView + Eq`),
    "h54/case.jn": `module case
import pa
fn bad<T: pa.Key>(own x: T) -> heap T { return new heap own x }
`,
  }, entry: "h54/case.jn", expect: ["E0515"],
});

// ---------- 维度 4：同名异源与局部遮蔽 ----------
P.push({
  id: "h60", dim: "4 同名异源", desc: "本地 trait Tag（无标记）遮蔽导入 pa.Tag: NonView 的同名；<T: Tag> 用 Vec<T> 应拒",
  files: {
    "h60/Tapestry.toml": TOML("case", ["pa"]),
    "h60/pa/Tapestry.toml": TOML("pa"),
    "h60/pa/pkg.jni": JNI(`module pa\n\npub trait Tag: NonView {\n  fn id(self) -> i64\n}`),
    "h60/case.jn": `module case
import pa
trait Tag { fn id(self) -> i64 }
fn bad<T: Tag>(own x: T) -> Vec<T> { return Vec.new() }
`,
  }, entry: "h60/case.jn", expect: ["E0515"],
});
P.push({
  id: "h61", dim: "4 同名异源", desc: "h60 对照：本地 Tag 改名 LTag，<T: pa.Tag> 用 Vec<T> 应过，jrt 断言",
  files: {
    "h61/Tapestry.toml": TOML("case", ["pa"]),
    "h61/pa/Tapestry.toml": TOML("pa"),
    "h61/pa/pkg.jni": JNI(`module pa\n\npub trait Tag: NonView {\n  fn id(self) -> i64\n}`),
    "h61/case.jn": `module case
import pa
trait LTag { fn id(self) -> i64 }
struct It { n: i64 }
impl pa.Tag for It { fn id(self) -> i64 { return self.n } }
fn ok<T: pa.Tag>(own x: T) -> Vec<T> {
  var v: Vec<T> = Vec.new()
  v.push(own x)
  return v
}
fn good() -> i64 {
  val v: Vec<It> = ok(It { n: 1 })
  assert(v.len() == 1)
  return 1
}
`,
  }, entry: "h61/case.jn", expect: [], run: true,
});
single("h62", "4 局部遮蔽", "泛型形参名取 Boxable（遮蔽内建标记），heap Boxable 应拒", `
fn bad<Boxable>(own x: Boxable) -> heap Boxable { return new heap own x }
`, ["E0515"]);
single("h63", "4 局部遮蔽", "h62 对照：形参改名 X，heap X 应拒（结论应与 h62 一致）", `
fn bad<X>(own x: X) -> heap X { return new heap own x }
`, ["E0515"]);
single("h64", "4 局部遮蔽", "用户 struct 名 NonView 与内建标记同名", `
struct NonView { n: i64 }
fn f(x: NonView) -> i64 { return x.n }
`, ["?"]);
single("h65", "4 局部遮蔽", "泛型形参名 NonView 作 Vec 元素：Vec<NonView>（形参无约束）应拒", `
fn bad<NonView>(own x: NonView) -> Vec<NonView> { return Vec.new() }
`, ["E0515"]);
P.push({
  id: "h66", dim: "4 同名异源", desc: "两包同名 trait：pa.Tag: Boxable、pb.Tag 无标记；<T: pb.Tag> 用 heap T 应拒",
  files: {
    "h66/Tapestry.toml": TOML("case", ["pa", "pb"]),
    "h66/pa/Tapestry.toml": TOML("pa"),
    "h66/pa/pkg.jni": JNI(`module pa\n\npub trait Tag: Boxable {\n  fn id(self) -> i64\n}`),
    "h66/pb/Tapestry.toml": TOML("pb"),
    "h66/pb/pkg.jni": JNI(`module pb\n\npub trait Tag {\n  fn id(self) -> i64\n}`),
    "h66/case.jn": `module case
import pa
import pb
fn bad<T: pb.Tag>(own x: T) -> heap T { return new heap own x }
`,
  }, entry: "h66/case.jn", expect: ["E0515"],
});
for (const [id, which, expect] of [["h67", "pb", []], ["h68", "pa", ["E0515"]]]) P.push({
  id, dim: "4 同名异源",
  desc: `两包同名 trait（pa.Tag: Boxable、pb.Tag 无标记）：impl ${which}.Tag for 本地视图记录 V { s: str }` + (which === "pb" ? " 应过（jrt 断言）" : " 应拒"),
  files: {
    [`${id}/Tapestry.toml`]: TOML("case", ["pa", "pb"]),
    [`${id}/pa/Tapestry.toml`]: TOML("pa"),
    [`${id}/pa/pkg.jni`]: JNI(`module pa\n\npub trait Tag: Boxable {\n  fn id(self) -> i64\n}`),
    [`${id}/pb/Tapestry.toml`]: TOML("pb"),
    [`${id}/pb/pkg.jni`]: JNI(`module pb\n\npub trait Tag {\n  fn id(self) -> i64\n}`),
    [`${id}/case.jn`]: `module case
import pa
import pb
struct V { s: str }
impl ${which}.Tag for V { fn id(self) -> i64 { return 1 } }
fn good() -> i64 {
  val v: V = V { s: "x" }
  assert(v.id() == 1)
  return v.id()
}
`,
  }, entry: `${id}/case.jn`, expect, run: expect.length === 0,
});

// ---------- 维度 5：.jni / .jn 配对 ----------
P.push({
  id: "h70", dim: "5 配对", desc: ".jni 声明 trait Rep: NonView，.jn 实现同声明；<T: a.Rep> 用 Vec<T>，jrt 断言",
  files: {
    "h70/Tapestry.toml": TOML("case"),
    "h70/a.jni": JNI(`module case.a\n\npub trait Rep: NonView {\n  fn v(self) -> i64\n}\npub fn mk<T: Rep>(own x: T) -> Vec<T>`),
    "h70/a.jn": `module case.a
pub trait Rep: NonView {
  fn v(self) -> i64
}
pub fn mk<T: Rep>(own x: T) -> Vec<T> {
  var v: Vec<T> = Vec.new()
  v.push(own x)
  return v
}
`,
    "h70/case.jn": `module case
import case.a
struct It { n: i64 }
impl a.Rep for It { fn v(self) -> i64 { return self.n } }
fn good() -> i64 {
  val v: Vec<It> = a.mk(It { n: 5 })
  assert(v.len() == 1)
  return 1
}
`,
  }, entry: "h70/case.jn", expect: [], run: true,
});
P.push({
  id: "h71", dim: "5 配对", desc: ".jni 写 trait Rep: NonView、.jn 漏写超 trait（签名不一致应报错）",
  files: {
    "h71/Tapestry.toml": TOML("case"),
    "h71/a.jni": JNI(`module case.a\n\npub trait Rep: NonView {\n  fn v(self) -> i64\n}`),
    "h71/a.jn": `module case.a
pub trait Rep {
  fn v(self) -> i64
}
`,
    "h71/case.jn": `module case
import case.a
fn good() -> i64 { return 1 }
`,
  }, entry: "h71/case.jn", expect: ["!"],
});
P.push({
  id: "h72", dim: "5 配对", desc: ".jni 声明 fn mk<T: NonView>，.jn 实现体用 heap T（缺 Boxable）",
  files: {
    "h72/Tapestry.toml": TOML("case"),
    "h72/a.jni": JNI(`module case.a\n\npub fn mk<T: NonView>(own x: T) -> i64`),
    "h72/a.jn": `module case.a
pub fn mk<T: NonView>(own x: T) -> i64 {
  val h: heap T = new heap own x
  return 0
}
`,
    "h72/case.jn": `module case
import case.a
fn good() -> i64 { return a.mk(1) }
`,
  }, entry: "h72/a.jn", expect: ["E0515"],
});
P.push({
  id: "h73", dim: "5 配对", desc: ".jni struct Box<T: Boxable> + .jn 同声明；调用方 a.Box<str> 作字段",
  files: {
    "h73/Tapestry.toml": TOML("case"),
    "h73/a.jni": JNI(`module case.a\n\npub struct Box<T: Boxable> { pub v: heap T }`),
    "h73/a.jn": `module case.a
pub struct Box<T: Boxable> { pub v: heap T }
`,
    "h73/case.jn": `module case
import case.a
struct Hold { b: a.Box<str> }
`,
  }, entry: "h73/case.jn", expect: ["E0515"],
});
P.push({
  id: "h74", dim: "5 配对", desc: ".jni impl 块：struct W<T> 的 impl<T> 方法签名返回 heap T（缺 Boxable）",
  files: {
    "h74/Tapestry.toml": TOML("case"),
    "h74/a.jni": JNI(`module case.a\n\npub struct W<T> { pub x: T }\nimpl<T> W<T> {\n  pub fn boxit(own self) -> heap T\n}`),
    "h74/a.jn": `module case.a
pub struct W<T> { pub x: T }
impl<T> W<T> {
  pub fn boxit(own self) -> heap T { return new heap own self.x }
}
`,
    "h74/case.jn": `module case
import case.a
fn good() -> i64 { return 1 }
`,
  }, entry: "h74/a.jni", expect: ["E0515"],
});

// ---------- 执行 ----------
fs.rmSync(outDir, { recursive: true, force: true });
for (const p of P) for (const [rel, src] of Object.entries(p.files)) {
  const f = path.join(outDir, rel);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, src.replace(/^\n/, ""));
}
const codesOf = (out) => [...new Set([...out.matchAll(/\[(E\d{4})_/g)].map((m) => m[1]))].sort();
let bad = 0;
const rows = [];
for (const p of P) {
  const file = path.join(outDir, p.entry);
  const r = spawnSync("node", [jenny, "check", file], { encoding: "utf8" });
  const out = (r.stdout ?? "") + (r.stderr ?? "");
  const got = codesOf(out);
  let runRes = "";
  if (p.run && got.length === 0) {
    const rr = spawnSync("node", [jenny, "run", file, "--fn", "good"], { encoding: "utf8" });
    const ro = (rr.stdout ?? "") + (rr.stderr ?? "");
    runRes = rr.status === 0 ? "run:pass" : `run:FAIL(${rr.status}) ${ro.split("\n").filter((l) => /violation|fail|错误|error|UAF|定型/i.test(l)).slice(0, 2).join(" / ")}`;
  }
  const exp = p.expect;
  let ok;
  if (exp[0] === "?") ok = "INFO";
  else if (exp[0] === "!") ok = got.length > 0 ? "OK" : "MISS";
  else {
    const same = JSON.stringify(exp.slice().sort()) === JSON.stringify(got);
    const subset = exp.length > 0 && exp.every((c) => got.includes(c));
    ok = same ? "OK" : subset ? "OK+extra" : exp.length === 0 ? "FALSE-REJECT" : got.length === 0 ? "MISS" : "DIFF";
    if (p.run && got.length === 0 && runRes !== "run:pass") ok = "RUN-FAIL";
  }
  if (!["OK", "INFO"].includes(ok)) bad++;
  rows.push(`| ${p.id} | ${p.dim} | ${p.desc} | ${exp.join(",") || "零诊断"} | ${got.join(",") || "零诊断"} ${runRes} | ${ok} |`);
  if (process.argv[4] && !["OK"].includes(ok)) fs.appendFileSync(process.argv[4], `----- ${p.id} (${ok})\n${out}\n`);
}
console.log("| 编号 | 维度 | 构造 | 期望 | 实测 | 判定 |\n| :-- | :-- | :-- | :-- | :-- | :-- |\n" + rows.join("\n"));
console.log(`\n非 OK 项：${bad} / ${P.length}`);
