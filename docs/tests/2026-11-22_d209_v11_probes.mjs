// T-20261122-d209-v11 返工复核：五维留出探针 + 撤回变异（claude-acceptance，2026-11-22）
// 用法：node docs/tests/2026-11-22_d209_v11_probes.mjs [<仓库根>] [--no-mut] [--only=<名前缀>]
// 探针与变异都在 os.tmpdir() 下的临时副本里跑，跑完删除；不改动仓库内任何文件。
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
const noMut = args.includes("--no-mut");
const only = args.find((a) => a.startsWith("--only="))?.slice(7);
const ROOT = path.resolve(args.find((a) => !a.startsWith("--")) ?? path.join(path.dirname(fileURLToPath(import.meta.url)), "..", ".."));

const PRE = `trait Tr { fn t(self) -> i64 }
struct A { x: i64 }
struct B { y: i64 }
struct C { z: i64 }
impl Tr for A { fn t(self) -> i64 { return self.x } }
impl Tr for B { fn t(self) -> i64 { return self.y } }
fn need<U: Tr>(u: U) -> i64 { return u.t() }
`;
const NEST = `struct Inner<X> { v: X }
impl<X: A | B> Tr for Inner<X> { fn t(self) -> i64 { return self.v.t() + 100 } }
struct Outer<U: Tr> { item: U }
`;
const PRE_PUB = `pub trait Tr { fn t(self) -> i64 }
pub struct A { pub x: i64 }
pub struct B { pub y: i64 }
pub struct C { pub z: i64 }
impl Tr for A { fn t(self) -> i64 { return self.x } }
impl Tr for B { fn t(self) -> i64 { return self.y } }
pub fn need<U: Tr>(u: U) -> i64 { return u.t() }
pub struct Inner<X> { pub v: X }
impl<X: A | B> Tr for Inner<X> { fn t(self) -> i64 { return self.v.t() + 100 } }
pub struct Outer<U: Tr> { pub item: U }
pub trait S {
  type K: Tr
  fn k(self) -> Self.K
}
pub trait S2 {
  type K: Tr
  fn tag(self) -> i64
}
pub type AB = A | B
`;
const TOML = `[package]\nname = "case"\n`;
const MOD_A = { "Tapestry.toml": TOML, "a.jn": `module case.a\n${PRE_PUB}` };

// expect: "pass" = run --fn good 必须 pass 且零诊断；数字 n = check 恰报 n 条 E0515 且无其他错误码；"≥1" = 至少 1 条 E0515 且无其他错误码
const probes = [];
const P = (name, expect, files, entry) => probes.push({ name, expect, files: typeof files === "string" ? { "p.jn": files } : files, entry });

// 维度 1：本作用域直接声明（5 个入口各一正一反 + 跨声明不泄漏）
const methClosure = (set) => `${PRE}struct W<T> { v: T }
impl<T: ${set}> W<T> {
  fn m(self) -> i64 {
    val outer: fn(T) -> i64 = fn(x: T) -> i64 {
      val inner: fn(T) -> i64 = fn(y: T) -> i64 { return need(y) + 1 }
      return inner(x) * 2
    }
    return outer(self.v)
  }
}
`;
P("D1-P1 impl 方法内两层嵌套闭包（visitFn + ClosureExpr）", "pass", methClosure("A | B") + `fn good() -> i64 {
  val a: W<A> = W<A> { v: A { x: 4 } }
  val b: W<B> = W<B> { v: B { y: 9 } }
  assert(a.m() == 10)
  assert(b.m() == 20)
  return a.m() + b.m()
}
`);
P("D1-N1 同上 impl<T: A | C>（need 调用处按现行口径报 2 条：泛型实参 + 实参类型）", 2, methClosure("A | C"));
const assocSet = (set) => `${PRE}type AB = A | B
trait S {
  type K: AB
  fn k(self) -> Self.K
}
struct W<T> { v: T }
impl<T: ${set}> S for W<T> {
  type K = T
  fn k(self) -> T { return self.v }
}
`;
P("D1-P2 关联类型候选集约束 type K: AB（AB = A | B（checkTraitImpl 的 satisfiesCandidateSet 走 implSets）", "pass", assocSet("A | B") + `fn good() -> i64 {
  val w: W<A> = W<A> { v: A { x: 7 } }
  assert(w.k().x == 7)
  return w.k().x
}
`);
P("D1-N2 同上 impl<T: A | C>", 1, assocSet("A | C"));
P("D1-P3 函数签名与局部绑定里的 Outer<Inner<T>>（walkTypes 函数形参 + 默认 tpSets 的 implBoundFailures）", "pass", `${PRE}${NEST}fn f<T: A | B>(o: Outer<Inner<T>>) -> i64 {
  val z: Outer<Inner<T>> = o
  return need(z.item)
}
fn good() -> i64 {
  val o: Outer<Inner<A>> = Outer<Inner<A>> { item: Inner<A> { v: A { x: 1 } } }
  val r: i64 = f(o)
  assert(r == 101)
  return r
}
`);
P("D1-N3 同上 fn f<T: A | C>", "≥1", `${PRE}${NEST}fn f<T: A | C>(o: Outer<Inner<T>>) -> i64 {
  return need(o.item)
}
`);
P("D1-P4 invariant 里 need(self.o.item)（Inner<T> 经条件 impl，invariant ctx 默认 tpSets）", "pass", `${PRE}${NEST}struct H<T: A | B> {
  o: Outer<Inner<T>>
  invariant need(self.o.item) > 0
}
fn good() -> i64 {
  val h: H<B> = H<B> { o: Outer<Inner<B>> { item: Inner<B> { v: B { y: 2 } } } }
  assert(h.o.item.v.y == 2)
  return h.o.item.v.y
}
`);
P("D1-N4 不泄漏：A|B 的 invariant / 闭包 / trait impl / struct 字段之后，A|C 的同构声明各报 1 条（need 调用处各 2 条，共 6）", 6, `${PRE}${NEST}trait S {
  type K: Tr
  fn k(self) -> Self.K
}
struct W<T: A | B> {
  v: T
  invariant need(self.v) > 0
}
fn f<T: A | B>(x: T) -> i64 {
  val c: fn(T) -> i64 = fn(y: T) -> i64 { return need(y) }
  return c(x)
}
struct P<T> { v: T }
impl<T: A | B> S for P<T> {
  type K = T
  fn k(self) -> T { return self.v }
}
struct F1<T: A | B> { o: Outer<Inner<T>> }
fn g<T: A | C>(x: T) -> i64 { return need(x) }
struct Q<T> { v: T }
impl<T: A | C> S for Q<T> {
  type K = T
  fn k(self) -> T { return self.v }
}
struct F2<T: A | C> { o: Outer<T> }
struct V<T: A | C> {
  v: T
  invariant need(self.v) > 0
}
`);

// 维度 2：成员导入、约束别名
P("D2-P1 成员导入 import case.a.{...} 后闭包 / 嵌套实参 / invariant", "pass", { ...MOD_A, "case.jn": `module case
import case.a.{Tr, A, B, need, Inner, Outer}
pub fn f<T: A | B>(x: T) -> i64 {
  val c: fn(T) -> i64 = fn(y: T) -> i64 { return need(y) }
  return c(x)
}
pub struct H<T: A | B> {
  o: Outer<Inner<T>>
  invariant need(self.o.item) > 0
}
pub fn good() -> i64 {
  val r: i64 = f(A { x: 6 })
  val h: H<A> = H<A> { o: Outer<Inner<A>> { item: Inner<A> { v: A { x: 1 } } } }
  assert(r == 6)
  assert(need(h.o.item) == 101)
  return r
}
` }, "case.jn");
P("D2-N1 成员导入 C 替换 B", "≥1", { ...MOD_A, "case.jn": `module case
import case.a.{Tr, A, C, need}
pub fn f<T: A | C>(x: T) -> i64 {
  val c: fn(T) -> i64 = fn(y: T) -> i64 { return need(y) }
  return c(x)
}
` }, "case.jn");
P("D2-P2 导入约束别名 AB（= A | B）用在 impl<T: AB> S2 for W<T>（type K = Inner<T>）与 struct 字段", "pass", { ...MOD_A, "case.jn": `module case
import case.a.{Tr, A, B, AB, S2, need, Inner, Outer}
pub struct W<T> { v: T }
impl<T: AB> S2 for W<T> {
  type K = Inner<T>
  fn tag(self) -> i64 { return 77 }
}
pub struct G<T: AB> { o: Outer<Inner<T>> }
pub fn good() -> i64 {
  val w: W<B> = W<B> { v: B { y: 8 } }
  val g: G<A> = G<A> { o: Outer<Inner<A>> { item: Inner<A> { v: A { x: 8 } } } }
  val r: i64 = need(g.o.item) + w.tag()
  assert(r == 185)
  return r
}
` }, "case.jn");
// 维度 3：模块限定路径
P("D3-P1 模块限定 a.A | a.B：闭包内 a.need、a.Outer<T>、impl a.S", "pass", { ...MOD_A, "case.jn": `module case
import case.a
pub fn f<T: a.A | a.B>(x: T) -> i64 {
  val c: fn(T) -> i64 = fn(y: T) -> i64 { return a.need(y) }
  return c(x)
}
pub struct G<T: a.A | a.B> { o: a.Outer<T> }
pub struct W<T> { v: T }
impl<T: a.A | a.B> a.S for W<T> {
  type K = T
  fn k(self) -> T { return self.v }
}
pub fn good() -> i64 {
  val r: i64 = f(a.B { y: 5 })
  val w: W<a.A> = W<a.A> { v: a.A { x: 3 } }
  assert(r == 5)
  assert(a.need(w.k()) == 3)
  return r + a.need(w.k())
}
` }, "case.jn");
const qualNested = (imp, q) => `module case
import ${imp}
pub struct H<T: ${q}A | ${q}B> {
  o: ${q}Outer<${q}Inner<T>>
  invariant ${q}need(self.o.item) > 0
}
pub fn good() -> i64 {
  val h: H<${q}A> = H<${q}A> { o: ${q}Outer<${q}Inner<${q}A>> { item: ${q}Inner<${q}A> { v: ${q}A { x: 1 } } } }
  val r: i64 = ${q}need(h.o.item)
  assert(r == 101)
  return r
}
`;
P("D3-P2 模块限定嵌套 a.Outer<a.Inner<T>> + invariant a.need(self.o.item)（T: a.A | a.B）——【起点就有的误拒，记录现状 5 条 E0515；规范期望零诊断，见报告 §5】", 5, { ...MOD_A, "case.jn": qualNested("case.a", "a.") }, "case.jn");
P("D3-P2c 对照：同一程序改成员导入写法", "pass", { ...MOD_A, "case.jn": qualNested("case.a.{A, B, need, Inner, Outer}", "") }, "case.jn");
P("D3-N1 模块限定 a.A | a.C（闭包、invariant、impl a.S、a.Outer<T> 各 1）", 4, { ...MOD_A, "case.jn": `module case
import case.a
pub fn f<T: a.A | a.C>(x: T) -> i64 {
  val c: fn(T) -> i64 = fn(y: T) -> i64 { return a.need(y) }
  return c(x)
}
pub struct H<T: a.A | a.C> {
  v: T
  invariant a.need(self.v) > 0
}
pub struct W<T> { v: T }
impl<T: a.A | a.C> a.S for W<T> {
  type K = T
  fn k(self) -> T { return self.v }
}
pub struct G<T: a.A | a.C> { o: a.Outer<T> }
` }, "case.jn");

// 维度 4：同名异源与遮蔽（成对同构：同名版 vs 改名版结论必须一致）
const sameName = (g, w) => `${PRE}fn f<T: A | B>(x: T) -> i64 { return need(x) }
fn g<${g}: A | C>(x: ${g}) -> i64 { return need(x) }
struct W<${w}: A | C> {
  v: ${w}
  invariant need(self.v) > 0
}
`;
P("D4-a 同名 T：f<T: A|B> 之后 g<T: A|C>、W<T: A|C> invariant", 4, sameName("T", "T"));
P("D4-b 改名版：g<V: A|C>、W<Z: A|C>", 4, sameName("V", "Z"));
P("D4-c 外层形参与被调形参同名 U：h<U: A|B> 闭包内调 need<U: Tr>", "pass", `${PRE}fn h<U: A | B>(x: U) -> i64 {
  val c: fn(U) -> i64 = fn(y: U) -> i64 { return need(y) }
  return c(x)
}
fn good() -> i64 {
  val r: i64 = h(B { y: 12 })
  assert(r == 12)
  return r
}
`);
P("D4-d 外层形参与条件 impl 形参同名 X：struct S<X: A|B> { o: Outer<Inner<X>> }", "pass", `${PRE}${NEST}struct S<X: A | B> { o: Outer<Inner<X>> }
fn good() -> i64 {
  val s: S<A> = S<A> { o: Outer<Inner<A>> { item: Inner<A> { v: A { x: 9 } } } }
  val r: i64 = need(s.o.item)
  assert(r == 109)
  return r
}
`);
P("D4-e 同上反例 S<X: A|C>", 1, `${PRE}${NEST}struct S<X: A | C> { o: Outer<Inner<X>> }\n`);
// 维度 5：.jni / .jn 配对
P("D5-P1 .jni 声明 + .jn 实现：闭包、Outer<Inner<T>> 形参、关联类型 impl", "pass", {
  "case.jni": "```jenny_decl\nmodule case\n\npub trait Tr { fn t(self) -> i64 }\npub struct A { pub x: i64 }\npub struct B { pub y: i64 }\npub struct Inner<X> { pub v: X }\npub struct Outer<U: Tr> { pub item: U }\npub struct W<T> { pub v: T }\npub trait S {\n  type K: Tr\n  fn k(self) -> Self.K\n}\npub fn need<U: Tr>(u: U) -> i64\npub fn apply<T: A | B>(v: T) -> i64\npub fn deep<T: A | B>(o: Outer<Inner<T>>) -> i64\npub fn good() -> i64\n```\n",
  "case.jn": `module case
impl Tr for A { fn t(self) -> i64 { return self.x } }
impl Tr for B { fn t(self) -> i64 { return self.y } }
impl<X: A | B> Tr for Inner<X> { fn t(self) -> i64 { return self.v.t() + 100 } }
impl<T: A | B> S for W<T> {
  type K = T
  fn k(self) -> T { return self.v }
}
pub fn need<U: Tr>(u: U) -> i64 { return u.t() }
pub fn apply<T: A | B>(v: T) -> i64 {
  val c: fn(T) -> i64 = fn(y: T) -> i64 { return need(y) }
  return c(v)
}
pub fn deep<T: A | B>(o: Outer<Inner<T>>) -> i64 { return need(o.item) }
pub fn good() -> i64 {
  val r1: i64 = apply(A { x: 2 })
  val r2: i64 = deep(Outer<Inner<B>> { item: Inner<B> { v: B { y: 3 } } })
  val w: W<B> = W<B> { v: B { y: 4 } }
  assert(r1 == 2)
  assert(r2 == 103)
  assert(need(w.k()) == 4)
  return r1 + r2 + need(w.k())
}
`,
}, "case.jn");
P("D5-N1 .jni/.jn 配对，apply<T: A | C>", 2, {
  "case.jni": "```jenny_decl\nmodule case\n\npub trait Tr { fn t(self) -> i64 }\npub struct A { pub x: i64 }\npub struct C { pub z: i64 }\npub fn need<U: Tr>(u: U) -> i64\npub fn apply<T: A | C>(v: T) -> i64\n```\n",
  "case.jn": `module case
impl Tr for A { fn t(self) -> i64 { return self.x } }
pub fn need<U: Tr>(u: U) -> i64 { return u.t() }
pub fn apply<T: A | C>(v: T) -> i64 {
  val c: fn(T) -> i64 = fn(y: T) -> i64 { return need(y) }
  return c(v)
}
`,
}, "case.jn");

// 撤回变异：每刀只动一处（file 相对 compiler/src）
const mutations = [
  { name: "M1 implBoundFailures 候选集判定丢 tpSets（satisfiesCandidateSet(..., tpSets) → new Map()）", file: "verify/decl_check/bounds.ts",
    from: "if (reqSet !== null && !satisfiesCandidateSet(dc, aE, reqSet, tpSets)) {", to: "if (reqSet !== null && !satisfiesCandidateSet(dc, aE, reqSet, new Map())) {" },
  { name: "M2 satisfiesTrait 用户类型分支 traitImplFor 不透传 tpSets（回落默认 ctx）", file: "verify/decl_check/bounds.ts",
    from: "if (traitImplFor(dc, traitName, t, tpBounds, tpSets, depth) !== null) return true;", to: "if (traitImplFor(dc, traitName, t, tpBounds, undefined, depth) !== null) return true;" },
  { name: "M3 ClosureExpr 不继承外层候选集（typeParamSets: saved.typeParamSets → new Map()）", file: "verify/decl_check/check.ts",
    from: "typeParamSets: saved.typeParamSets,", to: "typeParamSets: new Map()," },
  { name: "M4 invariant ctx 不建候选集（typeParamSets: extractCandidateSets(...) → new Map()）", file: "verify/decl_check/decl_rules.ts",
    from: "typeParamSets: extractCandidateSets(dc, d.typeParams, new Map(), false),", to: "typeParamSets: new Map()," },
];

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "jenny_d209v11_"));
try {
  const cdir = path.join(tmp, "repo", "compiler");
  fs.mkdirSync(cdir, { recursive: true });
  for (const e of fs.readdirSync(path.join(ROOT, "compiler"))) {
    if (e === "node_modules" || e === "tests") continue;
    fs.cpSync(path.join(ROOT, "compiler", e), path.join(cdir, e), { recursive: true });
  }
  fs.symlinkSync(fs.realpathSync(path.join(ROOT, "compiler", "node_modules")), path.join(cdir, "node_modules"));
  for (const d of ["library", "docs"]) fs.symlinkSync(path.join(ROOT, d), path.join(tmp, "repo", d));
  const jenny = path.join(cdir, "src", "jenny.ts");
  const pdirs = probes.map((p, i) => {
    const d = path.join(tmp, "probes", `p${String(i).padStart(2, "0")}`);
    fs.mkdirSync(d, { recursive: true });
    for (const [f, c] of Object.entries(p.files)) fs.writeFileSync(path.join(d, f), c);
    return path.join(d, p.entry ?? "p.jn");
  });
  const runOne = (p, entry) => {
    const cmd = p.expect === "pass" ? ["run", entry, "--fn", "good"] : ["check", entry];
    const r = spawnSync(process.execPath, [jenny, ...cmd], { encoding: "utf8", timeout: 120000 });
    const out = (r.stdout ?? "") + (r.stderr ?? "");
    const codes = [...out.matchAll(/\[(E\d{4})_[A-Z0-9_]+\]/g)].map((m) => m[1]);
    const n515 = codes.filter((c) => c === "E0515").length;
    const other = codes.filter((c) => c !== "E0515");
    let ok;
    if (p.expect === "pass") ok = r.status === 0 && codes.length === 0 && /pass/.test(out);
    else if (p.expect === "≥1") ok = n515 >= 1 && other.length === 0;
    else ok = n515 === p.expect && other.length === 0;
    return { ok, status: r.status, n515, other, out };
  };
  const runAll = () => probes.map((p, i) => (only && !p.name.startsWith(only) ? null : runOne(p, pdirs[i])));
  const base = runAll();
  let fail = 0;
  console.log("== 基线（未变异）==");
  probes.forEach((p, i) => {
    const r = base[i];
    if (r === null) return;
    if (!r.ok) fail++;
    console.log(`${r.ok ? "✓" : "✗"} ${p.name}  期望=${p.expect} 退出=${r.status} E0515=${r.n515}${r.other.length ? " 其他=" + r.other.join(",") : ""}`);
    if (!r.ok || process.env.VERBOSE) console.log(r.out.split("\n").filter((l) => /\[E\d{4}|错误|✗|pass|fail|违例/i.test(l)).slice(0, 14).map((l) => "    " + l).join("\n"));
  });
  console.log(`基线：${base.filter((r) => r && r.ok).length} / ${base.filter((r) => r).length} 符合期望`);
  if (!noMut) {
    for (const m of mutations) {
      const f = path.join(cdir, "src", m.file);
      const orig = fs.readFileSync(f, "utf8");
      const hits = orig.split(m.from).length - 1;
      if (hits !== 1) { console.log(`\n!! ${m.name}：锚点命中 ${hits} 次，跳过`); continue; }
      fs.writeFileSync(f, orig.replace(m.from, m.to));
      const res = runAll();
      fs.writeFileSync(f, orig);
      const red = probes.map((p, i) => (res[i] && base[i] && base[i].ok && !res[i].ok ? `${p.name.split(" ")[0]}(E0515=${res[i].n515})` : null)).filter(Boolean);
      console.log(`\n== ${m.name} ==\n  变红 ${red.length} 条：${red.join("、") || "（无）"}`);
    }
  }
  process.exitCode = fail === 0 ? 0 : 1;
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
