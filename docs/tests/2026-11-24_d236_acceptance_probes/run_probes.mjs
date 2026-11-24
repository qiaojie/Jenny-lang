// D236 独立验收五维留出探针（claude-acceptance，2026-11-24，验收对象 33945f63）
// 用法：node docs/tests/2026-11-24_d236_acceptance_probes/run_probes.mjs [<另一副本根目录>]
//   不带参数时用本仓 compiler/src/jenny.ts；带参数时用 <根>/compiler/src/jenny.ts（基线对照）。
// 每个探针写进 os.tmpdir() 临时包目录，跑 jenny check，打印诊断码；带 run 标记的再跑 run --unchecked --fn <fn>。
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const verbose = args.includes("--verbose");
const only = args.find((a) => a.startsWith("--only="))?.slice(7);
const rootArg = args.find((a) => !a.startsWith("--"));
const root = rootArg !== undefined ? resolve(rootArg) : join(here, "../../..");
const jenny = join(root, "compiler/src/jenny.ts");
const TOML = '[package]\nname = "case"\nversion = "0.1.0"\n';
const HEAD =
  "module case\npub struct Holder { pub s: str }\npub struct Own { pub n: i64 }\npub trait Tr { fn name(self) -> str }\n" +
  "impl Tr for Holder { pub fn name(self) -> str { return self.s } }\nimpl Tr for Own { pub fn name(self) -> str { return \"k\" } }\n" +
  "fn via_dyn(t: dyn Tr) -> str { return t.name() }\nfn via_gen<T: Tr>(t: T) -> str { return t.name() }\n";
const BODY_MUT = (call) => `fn f() -> i64 {\n  var buf: String = String.from_str("hello")\n  val v: str = ${call}\n  buf = String.from_str("x")\n  return v.len()\n}\n`;
const DEP_JN =
  "module case.dep\npub struct Holder { pub s: str }\npub trait Tr { fn name(self) -> str }\n" +
  "impl Tr for Holder { pub fn name(self) -> str { return self.s } }\n" +
  "pub fn via_dyn(t: dyn Tr) -> str { return t.name() }\npub fn via_gen<T: Tr>(t: T) -> str { return t.name() }\n";
const DEP_JNI =
  "```jenny_decl\nmodule case.dep\npub struct Holder { pub s: str }\npub trait Tr { fn name(self) -> str }\n" +
  "impl Tr for Holder { pub fn name(self) -> str }\npub fn via_dyn(t: dyn Tr) -> str\npub fn via_gen<T: Tr>(t: T) -> str\n```\n";

// [id, 维度, 期望, files, runFn?]
const probes = [
  // ---- 维度 1：本作用域直接声明 ----
  ["H01_gen_trait_arg_bound", "1 本地", "E0207,E0202", { "case.jn": HEAD + "pub trait Get<U> { fn get(self) -> U }\npub struct Bx<U> { pub v: U }\nimpl<U> Get<U> for Bx<U> { pub fn get(self) -> U { return self.v } }\nfn via_get<T: Get<str>>(t: T) -> str { return t.get() }\n" + BODY_MUT("via_get(Bx { v: buf.as_str() })") }, "f"],
  ["H02_dyn_gen_trait_nonview_ok", "1 本地（近邻正例）", "-", { "case.jn": HEAD + "pub trait Get<U> { fn get(self) -> U }\npub struct HB<U> { pub s: str, pub v: U }\nimpl<U> Get<U> for HB<U> { pub fn get(self) -> U { return self.v } }\nfn via_get(t: dyn Get<i64>) -> i64 { return t.get() }\nfn ok() -> i64 {\n  var buf: String = String.from_str(\"hello\")\n  val n: i64 = via_get(HB { s: buf.as_str(), v: 7 })\n  buf = String.from_str(\"x\")\n  return n\n}\n" }, "ok"],
  ["H03_nested_call_arg", "1 本地", "E0207,E0202", { "case.jn": HEAD + "fn id_s(s: str) -> str { return s }\n" + BODY_MUT("id_s(via_dyn(Holder { s: buf.as_str() }))") }, "f"],
  ["H04_same_stmt_use_ok", "1 本地（近邻正例）", "-", { "case.jn": HEAD + "fn ok() -> i64 {\n  var buf: String = String.from_str(\"hello\")\n  val n: i64 = via_dyn(Holder { s: buf.as_str() }).len() + via_gen(Holder { s: buf.as_str() }).len()\n  buf = String.from_str(\"x\")\n  return n\n}\n" }, "ok"],
  ["H05_into_struct_field", "1 本地", "E0207,E0202", { "case.jn": HEAD + "fn f() -> i64 {\n  var buf: String = String.from_str(\"hello\")\n  val w: Holder = Holder { s: via_gen(Holder { s: buf.as_str() }) }\n  buf = String.from_str(\"x\")\n  return w.s.len()\n}\n" }, "f"],
  ["H06_ret_self_generic", "1 本地", "E0207,E0202", { "case.jn": HEAD + "pub trait Cl { fn dup(self) -> Self }\nimpl Cl for Holder { pub fn dup(self) -> Holder { return Holder { s: self.s } } }\nfn via_cl<T: Cl>(t: T) -> T { return t.dup() }\nfn f() -> i64 {\n  var buf: String = String.from_str(\"hello\")\n  val h: Holder = via_cl(Holder { s: buf.as_str() })\n  buf = String.from_str(\"x\")\n  return h.s.len()\n}\n" }, "f"],
  ["H07_nullable_ret_dyn", "1 本地", "E0207,E0202", { "case.jn": HEAD + "pub trait Op { fn opt(self) -> str? }\nimpl Op for Holder { pub fn opt(self) -> str? { return self.s } }\nfn via_op(t: dyn Op) -> str? { return t.opt() }\nfn f() -> i64 {\n  var buf: String = String.from_str(\"hello\")\n  val v: str? = via_op(Holder { s: buf.as_str() })\n  buf = String.from_str(\"x\")\n  return (v ?? \"\").len()\n}\n" }, "f"],
  ["H08_static_body_ok", "1 本地（近邻正例：返回 Static）", "-", { "case.jn": HEAD + "fn st_dyn(t: dyn Tr) -> str { return \"lit\" }\nfn st_gen<T: Tr>(t: T) -> str { return \"lit\" }\nfn ok() -> i64 {\n  var buf: String = String.from_str(\"hello\")\n  val a: str = st_dyn(Holder { s: buf.as_str() })\n  buf = String.from_str(\"x\")\n  return a.len()\n}\n" }, "ok"],
  ["H09_gen_nonview_ret_ok", "1 本地（近邻正例：返回非视图）", "-", { "case.jn": HEAD + "pub trait Cnt { fn cnt(self) -> i64 }\nimpl Cnt for Holder { pub fn cnt(self) -> i64 { return self.s.len() } }\nfn via_cnt<T: Cnt>(t: T) -> i64 { return t.cnt() }\nfn via_cntd(t: dyn Cnt) -> i64 { return t.cnt() }\nfn ok() -> i64 {\n  var buf: String = String.from_str(\"hello\")\n  val a: i64 = via_cnt(Holder { s: buf.as_str() })\n  val b: i64 = via_cntd(Holder { s: buf.as_str() })\n  buf = String.from_str(\"x\")\n  return a + b\n}\n" }, "ok"],
  // ---- 维度 2：成员导入 / 类型别名 ----
  ["H10_member_import", "2 成员导入", "E0207,E0202", { "Tapestry.toml": TOML, "dep.jn": DEP_JN, "case.jn": "module case\nimport case.dep.{via_dyn, via_gen, Holder}\nfn f() -> i64 {\n  var buf: String = String.from_str(\"hello\")\n  val v: str = via_dyn(Holder { s: buf.as_str() })\n  buf = String.from_str(\"x\")\n  return v.len()\n}\n" }, "f"],
  ["H11_member_import_gen_alias", "2 成员导入 + type 别名", "E0207,E0202", { "Tapestry.toml": TOML, "dep.jn": DEP_JN, "case.jn": "module case\nimport case.dep.{via_gen, Holder}\ntype HA = Holder\nfn f() -> i64 {\n  var buf: String = String.from_str(\"hello\")\n  val v: str = via_gen(HA { s: buf.as_str() })\n  buf = String.from_str(\"x\")\n  return v.len()\n}\n" }, "f"],
  ["H12_member_import_named_ok", "2 成员导入（近邻正例）", "-", { "Tapestry.toml": TOML, "dep.jn": DEP_JN, "case.jn": "module case\nimport case.dep.{via_dyn, via_gen, Holder}\nfn ok() -> i64 {\n  val buf: String = String.from_str(\"hello\")\n  val h: Holder = Holder { s: buf.as_str() }\n  val a: str = via_dyn(h)\n  val b: str = via_gen(h)\n  return a.len() + b.len()\n}\n" }, "ok"],
  // ---- 维度 3：模块限定路径（trait 约束 / dyn 目标用限定名） ----
  ["H13_qualified_bound_local_gen", "3 模块限定 T: dep.Tr", "E0207,E0202", { "Tapestry.toml": TOML, "dep.jn": DEP_JN, "case.jn": "module case\nimport case.dep\nfn mine<T: dep.Tr>(t: T) -> str { return t.name() }\nfn f() -> i64 {\n  var buf: String = String.from_str(\"hello\")\n  val v: str = mine(dep.Holder { s: buf.as_str() })\n  buf = String.from_str(\"x\")\n  return v.len()\n}\n" }, "f"],
  ["H14_qualified_dyn_local", "3 模块限定 dyn dep.Tr", "E0207,E0202", { "Tapestry.toml": TOML, "dep.jn": DEP_JN, "case.jn": "module case\nimport case.dep\nfn mine(t: dyn dep.Tr) -> str { return t.name() }\nfn f() -> i64 {\n  var buf: String = String.from_str(\"hello\")\n  val v: str = mine(dep.Holder { s: buf.as_str() })\n  buf = String.from_str(\"x\")\n  return v.len()\n}\n" }, "f"],
  // ---- 维度 4：同名异源（成对同构） ----
  ["H15a_trait_tp_same_name_T", "4 同名：trait 形参与调用方形参都叫 T", "E0207,E0202", { "case.jn": HEAD + "pub trait Get<T> { fn get(self) -> T }\npub struct Bx<T> { pub v: T }\nimpl<T> Get<T> for Bx<T> { pub fn get(self) -> T { return self.v } }\nfn via_get<T: Get<str>>(t: T) -> str { return t.get() }\n" + BODY_MUT("via_get(Bx { v: buf.as_str() })") }, null],
  ["H15b_trait_tp_renamed_U", "4 改名对照：trait 形参叫 U", "E0207,E0202", { "case.jn": HEAD + "pub trait Get<U> { fn get(self) -> U }\npub struct Bx<U> { pub v: U }\nimpl<U> Get<U> for Bx<U> { pub fn get(self) -> U { return self.v } }\nfn via_get<T: Get<str>>(t: T) -> str { return t.get() }\n" + BODY_MUT("via_get(Bx { v: buf.as_str() })") }, null],
  ["H16a_dyn_gen_T_shadow_ok", "4 同名：dyn Get<i64> 的 trait 形参 T 与外层泛型 T 同名（正例）", "-", { "case.jn": HEAD + "pub trait Get<T> { fn get(self) -> T }\npub struct HB<T> { pub s: str, pub v: T }\nimpl<T> Get<T> for HB<T> { pub fn get(self) -> T { return self.v } }\nfn via_get<T>(x: T, t: dyn Get<i64>) -> i64 { return t.get() }\nfn ok() -> i64 {\n  var buf: String = String.from_str(\"hello\")\n  val n: i64 = via_get(1, HB { s: buf.as_str(), v: 7 })\n  buf = String.from_str(\"x\")\n  return n\n}\n" }, "ok"],
  ["H16b_dyn_gen_renamed_ok", "4 改名对照（正例）", "-", { "case.jn": HEAD + "pub trait Get<U> { fn get(self) -> U }\npub struct HB<U> { pub s: str, pub v: U }\nimpl<U> Get<U> for HB<U> { pub fn get(self) -> U { return self.v } }\nfn via_get<T>(x: T, t: dyn Get<i64>) -> i64 { return t.get() }\nfn ok() -> i64 {\n  var buf: String = String.from_str(\"hello\")\n  val n: i64 = via_get(1, HB { s: buf.as_str(), v: 7 })\n  buf = String.from_str(\"x\")\n  return n\n}\n" }, "ok"],
  ["H17a_local_named_t_shadow", "4 同名：调用方局部 t 与被调形参 t 同名", "E0203,E0202", { "case.jn": HEAD + "fn f() -> i64 {\n  var buf: String = String.from_str(\"hello\")\n  var v: str = \"\"\n  if true {\n    val t: Holder = Holder { s: buf.as_str() }\n    v = via_gen(t)\n  }\n  buf = String.from_str(\"x\")\n  return v.len()\n}\n" }, null],
  ["H17b_local_renamed_h", "4 改名对照：局部叫 h", "E0203,E0202", { "case.jn": HEAD + "fn f() -> i64 {\n  var buf: String = String.from_str(\"hello\")\n  var v: str = \"\"\n  if true {\n    val h: Holder = Holder { s: buf.as_str() }\n    v = via_gen(h)\n  }\n  buf = String.from_str(\"x\")\n  return v.len()\n}\n" }, null],
  // ---- 维度 5：.jni 蓝图 + .jn 实现配对 ----
  ["H18_paired_jni_jn_dyn", "5 配对 .jni/.jn（dyn）", "E0207,E0202", { "Tapestry.toml": TOML, "dep.jni": DEP_JNI, "dep.jn": DEP_JN, "case.jn": "module case\nimport case.dep\nfn f() -> i64 {\n  var buf: String = String.from_str(\"hello\")\n  val v: str = dep.via_dyn(dep.Holder { s: buf.as_str() })\n  buf = String.from_str(\"x\")\n  return v.len()\n}\n" }, "f"],
  ["H19_paired_jni_jn_gen", "5 配对 .jni/.jn（泛型约束）", "E0207,E0202", { "Tapestry.toml": TOML, "dep.jni": DEP_JNI, "dep.jn": DEP_JN, "case.jn": "module case\nimport case.dep\nfn f() -> i64 {\n  var buf: String = String.from_str(\"hello\")\n  val v: str = dep.via_gen(dep.Holder { s: buf.as_str() })\n  buf = String.from_str(\"x\")\n  return v.len()\n}\n" }, "f"],
  ["H20_paired_jni_jn_ok", "5 配对 .jni/.jn（近邻正例）", "-", { "Tapestry.toml": TOML, "dep.jni": DEP_JNI, "dep.jn": DEP_JN, "case.jn": "module case\nimport case.dep\nfn ok() -> i64 {\n  val buf: String = String.from_str(\"hello\")\n  val h: dep.Holder = dep.Holder { s: buf.as_str() }\n  return dep.via_dyn(h).len() + dep.via_gen(h).len()\n}\n" }, "ok"],
  // ---- 对抗补充：retMayBeView 守卫与返回类型形态（函数值 / dyn 走 FlowContract） ----
  ["H21_assoc_proj_ret_gen", "对抗 关联类型投影返回 T.Item（泛型约束）", "E0207,E0202", { "case.jn": HEAD + "trait Gt {\n  type Item\n  fn get(self) -> Self.Item\n}\nimpl Gt for Holder {\n  type Item = str\n  fn get(self) -> str { return self.s }\n}\nfn via_gt<T: Gt>(t: T) -> T.Item { return t.get() }\nfn f() -> i64 {\n  var buf: String = String.from_str(\"hello\")\n  val v: str = via_gt(Holder { s: buf.as_str() })\n  buf = String.from_str(\"x\")\n  return v.len()\n}\n" }, "f"],
  ["H22_assoc_proj_inner_ok", "对抗 近邻正例：体内经 T: Gt 调 get 但返回字面量", "-", { "case.jn": HEAD + "trait Gt {\n  type Item\n  fn get(self) -> Self.Item\n}\nimpl Gt for Holder {\n  type Item = str\n  fn get(self) -> str { return self.s }\n}\nfn via_gt2<T: Gt>(t: T) -> str { val x: T.Item = t.get()\n return \"k\" }\nfn via_fv(g: fn(Holder) -> str, h: Holder) -> str { return g(h) }\nfn f() -> i64 {\n  var buf: String = String.from_str(\"hello\")\n  val v: str = via_gt2(Holder { s: buf.as_str() })\n  buf = String.from_str(\"x\")\n  return v.len()\n}\n" }, null],
  ["H23_fnval_ret_slice_view", "对抗 返回 []str", "E0202", { "case.jn": HEAD + "fn sl(x: []str) -> []str { return x }\nfn f() -> i64 {\n  var buf: String = String.from_str(\"hello\")\n  val g: fn([]str) -> []str = sl\n  val arr: [1]str = [buf.as_str()]\n  val t: []str = g(arr.as_slice())\n  buf = String.from_str(\"x\")\n  return t.len()\n}\n" }, "f"],
  ["H24_fnval_ret_gc_struct", "对抗 返回含 unknown（gc）字段的视图结构", "E0202", { "case.jn": HEAD + "struct HG { s: str, g: gc i64 }\nfn mk(h: Holder, g: gc i64) -> HG { return HG { s: h.s, g: g } }\nfn f(g: gc i64) -> i64 {\n  var buf: String = String.from_str(\"hello\")\n  val fv: fn(Holder, gc i64) -> HG = mk\n  val h: Holder = Holder { s: buf.as_str() }\n  val r: HG = fv(h, g)\n  buf = String.from_str(\"x\")\n  return r.s.len()\n}\n" }, null, ["--allow-vnext"]],
  ["H25_dyn_ret_gc_struct", "对抗 dyn 方法返回含 gc 字段的视图结构", "E0207,E0202", { "case.jn": HEAD + "struct HG { s: str, g: gc i64 }\ntrait Mk { fn mk(self, g: gc i64) -> HG }\nimpl Mk for Holder { fn mk(self, g: gc i64) -> HG { return HG { s: self.s, g: g } } }\nfn via_mk(t: dyn Mk, g: gc i64) -> HG { return t.mk(g) }\nfn f(g: gc i64) -> i64 {\n  var buf: String = String.from_str(\"hello\")\n  val r: HG = via_mk(Holder { s: buf.as_str() }, g)\n  buf = String.from_str(\"x\")\n  return r.s.len()\n}\n" }, null, ["--allow-vnext"]],
  ["H26_assoc_proj_named_outer", "对抗 关联类型投影：内层块具名局部（非临时值）", "E0203,E0202", { "case.jn": HEAD + "trait Gt {\n  type Item\n  fn get(self) -> Self.Item\n}\nimpl Gt for Holder {\n  type Item = str\n  fn get(self) -> str { return self.s }\n}\nfn via_gt<T: Gt>(t: T) -> T.Item { return t.get() }\nfn f() -> i64 {\n  var buf: String = String.from_str(\"hello\")\n  var v: str = \"\"\n  if true {\n    val h: Holder = Holder { s: buf.as_str() }\n    v = via_gt(h)\n  }\n  buf = String.from_str(\"x\")\n  return v.len()\n}\n" }, "f"],
  ["H27_assoc_proj_static_call_ctrl", "对照 同一 trait 静态解析调用（FlowImpl，In(self) 取字段视图不含 Temp）", "E0202", { "case.jn": HEAD + "trait Gt {\n  type Item\n  fn get(self) -> Self.Item\n}\nimpl Gt for Holder {\n  type Item = str\n  fn get(self) -> str { return self.s }\n}\nfn via_gt<T: Gt>(t: T) -> T.Item { return t.get() }\nfn f() -> i64 {\n  var buf: String = String.from_str(\"hello\")\n  val v: str = (Holder { s: buf.as_str() }).get()\n  buf = String.from_str(\"x\")\n  return v.len()\n}\n" }, null],
  // ---- 精度分支（Self 代换只删边；撤代换应出现误报）：锁 tpBounds / boundMethodSig 的 substEnv ----
  ["H28_bound_self_param_nonview_ok", "精度 T: Pk + NonView 经约束调 pick(self, other: Self)", "-", { "case.jn": HEAD + "trait Pk { fn pick(self, other: Self) -> str }\nimpl Pk for Own { fn pick(self, other: Own) -> str { return \"k\" } }\nfn g<T: Pk + NonView>(a: T, b: T) -> str { return a.pick(b) }\n" }, null],
  ["H29_bound_assoc_fn_nonview_ok", "精度 T: Mk + NonView 经 T.from_other(x: Self)", "-", { "case.jn": HEAD + "trait Mk { fn from_other(x: Self) -> str }\nimpl Mk for Own { fn from_other(x: Own) -> str { return \"k\" } }\nfn g<T: Mk + NonView>(x: T) -> str { return T.from_other(x) }\n" }, null],
];

const base = mkdtempSync(join(tmpdir(), "d236_accept_"));
let ok = 0;
try {
  for (const [id, dim, expect, files, runFn, flags = []] of probes) {
    if (only !== undefined && !id.startsWith(only)) continue;
    const dir = join(base, id);
    mkdirSync(dir, { recursive: true });
    if (files["Tapestry.toml"] === undefined) writeFileSync(join(dir, "Tapestry.toml"), TOML);
    for (const [name, src] of Object.entries(files)) writeFileSync(join(dir, name), src);
    const r = spawnSync(process.execPath, [jenny, "check", "case.jn", ...flags], { cwd: dir, encoding: "utf8" });
    const codes = [...new Set([...(r.stdout + r.stderr).matchAll(/\[(E\d{4})[A-Z0-9_]*\]/g)].map((m) => m[1]))].sort();
    const got = codes.join(",") || "-";
    const want = expect.split(",").sort().join(",");
    const pass = got === want;
    if (pass) ok++;
    let line = `${pass ? "OK  " : "DIFF"} ${id.padEnd(30)} [${dim}] 期望 ${expect} | check exit=${r.status} ${got}`;
    if (runFn !== null) {
      const u = spawnSync(process.execPath, [jenny, "run", "case.jn", "--unchecked", "--fn", runFn, ...flags], { cwd: dir, encoding: "utf8" });
      const out = (u.stdout + u.stderr).trim().split("\n").slice(-1)[0] ?? "";
      line += ` | run --unchecked --fn ${runFn}: exit=${u.status} ${/UAF/.test(u.stdout + u.stderr) ? "UAF" : out.slice(0, 60)}`;
    }
    if (!pass && verbose) line += "\n" + (r.stdout + r.stderr);
    console.log(line);
  }
  console.log(`合计 ${ok}/${probes.length} 与期望一致`);
} finally {
  rmSync(base, { recursive: true, force: true });
}
