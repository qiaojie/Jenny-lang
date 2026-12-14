// P-26 字段可见性验收留出探针（claude-acceptance，2026-11-26）
// 用法：node run_probes.mjs <仓库根（含 compiler/src/jenny.ts）> [--only=H01,H02] [--quiet]
// 每格在 /tmp 生成一个目录单元（Tapestry.toml + 多模块 + dep 包），对 case.jn 跑 `jenny.ts check`，
// 比对诊断码集合（去重、按码名前缀 Exxxx）与期望。不改仓库任何文件。
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";

const root = process.argv[2];
if (!root) { console.error("需要仓库根路径"); process.exit(2); }
const only = (process.argv.find((a) => a.startsWith("--only=")) ?? "").slice(7).split(",").filter(Boolean);
const quiet = process.argv.includes("--quiet");

const LIB_A = `module case.a

pub struct S {
  pub pub_v: i64,
  pkg pkg_v: i64,
  priv_v: i64,
}

pub struct Box<T> {
  pub pub_v: T,
  inner: T,
}

pub struct Inner {
  pub x: i64,
}

impl Inner {
  pub fn gx(self) -> i64 { return self.x }
}

pub struct Wrap {
  pub pub_inner: Inner,
  inner: Inner,
}

pub struct WithDef {
  pub pub_v: i64,
  priv_d: i64 = 7,
}

pub struct A2 {
  pub pub_v: i64,
  pub both: i64,
}

pub struct B2 {
  pub pub_v: i64,
  pub both: i64,
}

impl S {
  pub fn same(self, other: Self) -> bool { return self.priv_v == other.priv_v }
}

pub struct Rn {
  pub pub_cb: heap fn(i64) -> i64,
  priv_cb: heap fn(i64) -> i64,
}

pub struct HH {
  pub pub_h: handle(own) S,
  priv_h: handle(own) S,
}

pub fn make_s() -> S { return S { pub_v: 1, pkg_v: 2, priv_v: 3 } }
pub fn make_box() -> Box<i64> { return Box<i64> { pub_v: 10, inner: 20 } }
pub fn make_wrap() -> Wrap { return Wrap { pub_inner: Inner { x: 1 }, inner: Inner { x: 2 } } }
`;

const DEP = {
  "dep/Tapestry.toml": `[package]\nname = "dep"\n`,
  "dep/mod.jn": `module dep\npub struct D { pub pub_v: i64, pkg pkg_v: i64 }\npub fn mk() -> D { return D { pub_v: 1, pkg_v: 2 } }\n`,
};
const TOML = `[package]\nname = "case"\n\n[dependencies]\ndep = { path = "dep" }\n`;

/** 每格：id、维度、期望（码前缀数组，空数组=零诊断）、case.jn 正文（自动加 module case / import），额外文件 */
const C = [];
const add = (id, dim, expect, body, extra = {}, head = "module case\nimport case.a\n", entry = "case.jn") => C.push({ id, dim, expect, body, extra, head, entry });

// ---- 维度 1：本作用域直接声明 ----
add("H01", "1 本地", [], `
struct L { pub p: i64, q: i64 }
pub fn good() -> i64 {
  var l: L = L { p: 1, q: 2 }
  l.q = 5
  val L { q } = l
  return l.q + q
}`);
add("H02", "1 本地+跨模块读", ["E0519"], `
pub fn bad() -> i64 { return a.make_s().priv_v }`);
add("H03", "1 闭包体内读", ["E0519"], `
pub fn bad(s: a.S) -> i64 {
  val f = fn[copy s](x: i64) -> i64 { return s.priv_v + x }
  return f(1)
}`);
add("H04", "1 match 守卫内读", ["E0519"], `
pub fn bad(s: a.S) -> i64 {
  return match s {
    a.S { pub_v } if s.priv_v > 0 -> pub_v
    _ -> 0
  }
}`);
add("H05", "1 省略不可见字段的单臂 match 仍穷尽(11a)", [], `
pub fn good(s: a.S) -> i64 {
  return match s {
    a.S { pub_v, pkg_v } -> pub_v + pkg_v
  }
}`);

// ---- 维度 2：成员导入与重命名 / 类型别名 ----
add("H06", "2 成员导入读", ["E0519"], `
pub fn bad(s: S) -> i64 { return s.priv_v }`, {}, "module case\nimport case.a.{S}\n");
add("H07", "2 门面重导出后成员导入构造", ["E0519"], `
pub fn bad() -> S { return S { pub_v: 1, pkg_v: 2, priv_v: 3 } }`, { "re.jn": "module case.re\npub import case.a.{S}\n" }, "module case\nimport case.re.{S}\n");
add("H08", "2 门面重导出后成员导入解构", ["E0519"], `
pub fn bad(s: S) -> i64 { val S { priv_v } = s
  return priv_v }`, { "re.jn": "module case.re\npub import case.a.{S}\n" }, "module case\nimport case.re.{S}\n");
add("H09", "2 类型别名模式", ["E0519"], `
type Al = a.S
pub fn bad(s: Al) -> i64 { return match s { Al { priv_v: x } -> x } }`);
add("H10", "2 泛型实例别名省略无默认私有字段", ["E0519"], `
type BI = a.Box<i64>
pub fn bad() -> BI { return BI { pub_v: 1 } }`);
add("H11", "2 门面重导出正例(pub+pkg 同包)", [], `
pub fn good(s: S) -> i64 { val S { pub_v, pkg_v } = s
  return pub_v + pkg_v + s.pkg_v }`, { "re.jn": "module case.re\npub import case.a.{S}\n" }, "module case\nimport case.re.{S}\n");

// ---- 维度 3：模块限定路径 / 嵌套路径 ----
add("H12", "3 全路径限定类型读", ["E0519"], `
pub fn bad(s: case.a.S) -> i64 { return s.priv_v }`);
add("H13", "3 泛型构造指名私有字段", ["E0519"], `
pub fn bad() -> a.Box<i64> { return a.Box<i64> { pub_v: 1, inner: 2 } }`);
add("H14", "3 嵌套写首段私有", ["E0519"], `
pub fn bad() -> i64 {
  var w: a.Wrap = a.make_wrap()
  w.inner.x = 5
  return w.pub_inner.x
}`);
add("H15", "3 嵌套写首段公开（对照）", [], `
pub fn good() -> i64 {
  var w: a.Wrap = a.make_wrap()
  w.pub_inner.x = 5
  return w.pub_inner.x
}`);
add("H16", "3 私有字段作方法接收者", ["E0519"], `
pub fn bad(w: a.Wrap) -> i64 { return w.inner.gx() }`);
add("H17", "3 数组下标写私有字段", ["E0519"], `
pub fn bad() -> i64 {
  var arr: [2]a.S = [a.make_s(), a.make_s()]
  arr[0].priv_v = 9
  return arr[0].pub_v
}`);
add("H18", "3 数组下标读私有字段", ["E0519"], `
pub fn bad() -> i64 {
  val arr: [2]a.S = [a.make_s(), a.make_s()]
  return arr[1].priv_v
}`);
add("H19", "3 some(...) 内嵌结构体模式点名私有", ["E0519"], `
pub fn bad(o: a.S?) -> i64 {
  return match o {
    some(a.S { priv_v }) -> priv_v
    null -> 0
  }
}`);
add("H20", "3 结构体模式嵌套点名私有", ["E0519"], `
pub fn bad(w: a.Wrap) -> i64 { val a.Wrap { inner: a.Inner { x } } = w
  return x }`);
add("H21", "3 结构体模式嵌套公开（对照）", [], `
pub fn good(w: a.Wrap) -> i64 { val a.Wrap { pub_inner: a.Inner { x } } = w
  return x }`);
add("H22", "3 泛型函数内读私有", ["E0519"], `
pub fn bad<T>(b: a.Box<T>) -> T { return b.inner }`);
add("H23", "3 FieldInit 简写指名私有", ["E0519"], `
pub fn bad(pub_v: i64, pkg_v: i64, priv_v: i64) -> a.S { return a.S { pub_v, pkg_v, priv_v } }`);
add("H24", "3 mut 实参传私有字段", ["E0519"], `
fn bump(mut x: i64) { x += 1 }
pub fn bad() -> i64 {
  var s: a.S = a.make_s()
  bump(mut s.priv_v)
  return s.pub_v
}`);
add("H25", "3 省略带默认值私有字段构造（对照）", [], `
pub fn good() -> i64 { val w: a.WithDef = a.WithDef { pub_v: 4 }
  return w.pub_v }`);

// ---- 维度 4：同名异源 / 包边界 ----
add("H26", "4 本地同名 struct S（局部私有可见）+ a.S 私有", ["E0519"], `
struct S { priv_v: i64 }
pub fn bad(x: a.S) -> i64 {
  val l: S = S { priv_v: 1 }
  return l.priv_v + x.priv_v
}`);
add("H27", "4 改名对照 struct L（结论须与 H26 一致）", ["E0519"], `
struct L { priv_v: i64 }
pub fn bad(x: a.S) -> i64 {
  val l: L = L { priv_v: 1 }
  return l.priv_v + x.priv_v
}`);
add("H28", "4 局部绑定与私有字段同名不误杀", [], `
pub fn good(s: a.S) -> i64 {
  val priv_v: i64 = 3
  return s.pub_v + priv_v
}`);
add("H29", "4 同包异模块 pkg：读写构造解构全零", [], `
pub fn good() -> i64 {
  var s: a.S = a.make_s()
  s.pkg_v = 4
  s.pkg_v += 1
  val a.S { pkg_v } = s
  return s.pkg_v + pkg_v
}`);
add("H30", "4 跨包 pkg 构造", ["E0519"], `
pub fn bad() -> dep.D { return dep.D { pub_v: 1, pkg_v: 2 } }`, DEP, "module case\nimport dep\n");
add("H31", "4 跨包 pkg 解构", ["E0519"], `
pub fn bad(d: dep.D) -> i64 { val dep.D { pkg_v } = d
  return pkg_v }`, DEP, "module case\nimport dep\n");
add("H32", "4 跨包 pkg 复合赋值", ["E0519"], `
pub fn bad() -> i64 { var d: dep.D = dep.mk()
  d.pkg_v += 1
  return d.pub_v }`, DEP, "module case\nimport dep\n");
add("H33", "4 跨包 pub 读（对照）", [], `
pub fn good(d: dep.D) -> i64 { return d.pub_v }`, DEP, "module case\nimport dep\n");
add("H34", "4 同包跨模块 impl 写 pkg（FV-7 用 pkg 共享）", [], `
impl a.S {
  fn setp(mut self, v: i64) { self.pkg_v = v }
}`);
add("H35", "4 跨模块 impl 里 other: Self 读私有", ["E0519"], `
impl a.S {
  pub fn eq2(self, other: Self) -> i64 {
    val n: i64 = other.priv_v
    return n
  }
}`);
add("H36", "4 类型集两候选均 pub（对照）", [], `
pub fn good<T: a.A2 | a.B2>(t: T) -> i64 { return t.both }`);

// ---- 维度 5：.jni / .jn 配对边界 ----
add("H37", "5 .jni 写 pkg y、.jn 省略；同包下游读 y 零诊断", [], `
pub fn good() -> i64 { val p: m.P = m.mk()
  return p.x + p.y }`, {
  "m.jni": "```jenny_decl\nmodule case.m\n\npub struct P {\n  pub x: i64,\n  pkg y: i64,\n}\npub fn mk() -> P\n```\n",
  "m.jn": "module case.m\n\npub struct P {\n  pub x: i64,\n  y: i64,\n}\npub fn mk() -> P { return P { x: 1, y: 2 } }\n",
}, "module case\nimport case.m\n");
add("H38", "5 .jni 写私有 y；下游跨模块读 y 报错（同上配对件）", ["E0519"], `
pub fn bad() -> i64 { val p: m.P = m.mk()
  return p.y + p.x }`, {
  "m.jni": "```jenny_decl\nmodule case.m\n\npub struct P {\n  pub x: i64,\n  y: i64,\n}\npub fn mk() -> P\n```\n",
  "m.jn": "module case.m\n\npub struct P {\n  pub x: i64,\n  y: i64,\n}\npub fn mk() -> P { return P { x: 1, y: 2 } }\n",
}, "module case\nimport case.m\n");
add("H39", "5 本模块 struct invariant 引用他模块私有字段", ["E0519"], `
pub struct L {
  pub s: a.S,
  invariant self.s.priv_v > 0
}`);
add("H40", "5 .jni 无修饰符顶层 fn → E0118", ["E0118"], `
pub fn good() -> i64 { return m.k() }`, {
  "m.jni": "```jenny_decl\nmodule case.m\n\npub fn k() -> i64\nfn hidden() -> i64\n```\n",
  "m.jn": "module case.m\n\npub fn k() -> i64 { return hidden() }\nfn hidden() -> i64 { return 1 }\n",
}, "module case\nimport case.m\n");
add("H41", "5 .jni 私有字段 + jenny_test 读私有零诊断", [], `
pub fn good() -> i64 { return m.mk().x }`, {
  "m.jni": "```jenny_decl\nmodule case.m\n\npub struct P {\n  pub x: i64,\n  y: i64,\n}\npub fn mk() -> P\n```\n\n```jenny_test\nmk().y => 2\n```\n",
  "m.jn": "module case.m\n\npub struct P {\n  pub x: i64,\n  y: i64,\n}\npub fn mk() -> P { return P { x: 1, y: 2 } }\n",
}, "module case\nimport case.m\n");
add("H42", "5 记录变体载荷写 pkg → E0105", ["E0105"], `
pub enum E { V { pkg code: i64 } }`, {}, "module case\n");
add("H43", "5 .jni 契约 requires 引用他模块私有字段（以 .jni 为入口）", ["E0519"], `
pub fn f(s: a.S) -> i64 { return s.pub_v }`, {
  "case.jni": "```jenny_decl\nmodule case\nimport case.a\n\npub fn f(s: a.S) -> i64\n  requires s.priv_v > s.pub_v\n```\n",
}, undefined, "case.jni");

// ---- 追加：跨模块 impl 的 Self / trait impl / 泛型 impl / 无清单 ----
add("H45", "4 跨模块 impl 内 self 写私有", ["E0519"], `
impl a.S {
  fn w(mut self) { self.priv_v = 1 }
}`);
add("H47", "4 跨模块 trait impl 读私有（FV-7）", ["E0519"], `
pub trait Show { fn show(self) -> i64 }
impl Show for a.S {
  fn show(self) -> i64 { return self.priv_v }
}`);
add("H48", "4 跨模块泛型 impl 读私有", ["E0519"], `
impl<T> a.Box<T> {
  pub fn g(self) -> T { return self.inner }
}`);
add("H51", "3 泛型调用返回值上读私有", ["E0519"], `
fn id<T>(x: T) -> T { return x }
pub fn bad(s: a.S) -> i64 { return id(s).priv_v }`);
add("H52", "3 own 私有唯一所有者字段移出（E0214 为所有权层既有判定，与基线同）", ["E0214", "E0519"], `
fn eat(own h: handle(own) a.S) {}
pub fn bad(own w: a.HH) { eat(own w.priv_h) }`);

add("H53", "3 heap 接收者调用私有函数类型字段", ["E0519"], `
pub fn bad(h: heap a.Rn) -> i64 { return h.priv_cb(1) }`);
add("H55", "3 heap 接收者调用公开函数类型字段（对照）", [], `
pub fn good(h: heap a.Rn) -> i64 { return h.pub_cb(1) }`);

let pass = 0, fail = 0;
const rows = [];
for (const c of C) {
  if (only.length && !only.includes(c.id)) continue;
  const dir = mkdtempSync(join(tmpdir(), `p26probe_${c.id}_`));
  const files = { "Tapestry.toml": TOML, "a.jn": LIB_A, ...DEP, "case.jn": `${c.head}${c.body}\n`, ...c.extra };
  for (const [p, txt] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, p)), { recursive: true });
    writeFileSync(join(dir, p), txt);
  }
  const r = spawnSync("node", [join(root, "compiler/src/jenny.ts"), "check", join(dir, c.entry)], { encoding: "utf8" });
  const out = (r.stdout ?? "") + (r.stderr ?? "");
  const codes = [...new Set([...out.matchAll(/\[([EW]\d{4})_[A-Z0-9_]+\]/g)].map((m) => m[1]))].sort();
  const exp = [...c.expect].sort();
  const ok = codes.join(",") === exp.join(",");
  ok ? pass++ : fail++;
  rows.push(`${ok ? "✅" : "❌"} ${c.id} [${c.dim}] 期望 {${exp.join(",") || "-"}} 实测 {${codes.join(",") || "-"}}`);
  if (!ok && !quiet) rows.push(out.split("\n").filter((l) => /\[[EW]\d{4}|error|Error/.test(l)).slice(0, 6).map((l) => "     " + l).join("\n"));
  rmSync(dir, { recursive: true, force: true });
}
console.log(rows.join("\n"));
console.log(`合计：符合 ${pass}，不符 ${fail}`);
process.exit(fail ? 1 : 0);
