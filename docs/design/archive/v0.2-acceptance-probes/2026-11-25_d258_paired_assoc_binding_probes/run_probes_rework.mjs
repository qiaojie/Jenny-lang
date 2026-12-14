// D258 返工复核对抗探针（claude-acceptance，2026-11-25，复核对象 bad27194）
// 用法：node docs/tests/2026-11-25_d258_paired_assoc_binding_probes/run_probes_rework.mjs <副本根目录>（V=1 显示诊断行）；期望 "?" 为观察格，结论见复核报告 §3。
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
const root = resolve(process.argv[2]); const jenny = join(root, "compiler/src/jenny.ts");
const TOML = '[package]\nname = "case"\nversion = "0.1.0"\n';
const J = (b) => "```jenny_decl\n" + b + "```\n";
const TT = "pub struct Holder { pub s: str }\npub trait Gt {\n  type Item\n  fn a(self) -> Self.Item\n}\npub trait Gn {\n  type Item\n  fn b(self) -> Self.Item\n}\n";
const P = [
 ["R01_two_traits_conc_proj_in_Gn", "两 trait 同名 Item（Gt=str、Gn=i64）；Gn impl 内 .jni -> Holder.Item vs .jn -> i64", "?",
  { "case.jni": J("module case\n" + TT + "impl Gt for Holder {\n  type Item = str\n  fn a(self) -> Self.Item\n}\nimpl Gn for Holder {\n  type Item = i64\n  fn b(self) -> Holder.Item\n}\npub fn f() -> i64\n"),
    "case.jn": "module case\nimpl Gt for Holder {\n  type Item = str\n  fn a(self) -> str { return self.s }\n}\nimpl Gn for Holder {\n  type Item = i64\n  fn b(self) -> i64 { return 7 }\n}\npub fn f() -> i64 {\n  val h: Holder = Holder { s: \"abc\" }\n  return h.b()\n}\n" }, "case.jn", "f"],
 ["R01s_two_traits_single_file", "单文件对照：Gn impl 内 fn b(self) -> Holder.Item { return 7 }", "?",
  { "case.jn": "module case\n" + TT + "impl Gt for Holder {\n  type Item = str\n  fn a(self) -> str { return self.s }\n}\nimpl Gn for Holder {\n  type Item = i64\n  fn b(self) -> Holder.Item { return 7 }\n}\npub fn f() -> i64 {\n  val h: Holder = Holder { s: \"abc\" }\n  return h.b()\n}\n" }, "case.jn", "f"],
 ["R02_two_traits_consumer_str", "跨模块：dep 同 R01，使用方把 h.b() 当 str 用", "?",
  { "Tapestry.toml": TOML,
    "dep.jni": J("module case.dep\n" + TT + "impl Gt for Holder {\n  type Item = str\n  fn a(self) -> Self.Item\n}\nimpl Gn for Holder {\n  type Item = i64\n  fn b(self) -> Holder.Item\n}\n"),
    "dep.jn": "module case.dep\nimpl Gt for Holder {\n  type Item = str\n  fn a(self) -> str { return self.s }\n}\nimpl Gn for Holder {\n  type Item = i64\n  fn b(self) -> i64 { return 7 }\n}\n",
    "case.jn": "module case\nimport case.dep\npub fn f() -> i64 {\n  val h: dep.Holder = dep.Holder { s: \"abc\" }\n  val s: str = h.b()\n  return s.len()\n}\n" }, "case.jn", "f"],
 ["R03_bind_mismatch_conc_proj_both", ".jni Item=str -> Holder.Item vs .jn Item=i64 -> Holder.Item", "E0114",
  { "case.jni": J("module case\npub struct Holder { pub s: str }\npub trait Gt {\n  type Item\n  fn get(self) -> Self.Item\n}\nimpl Gt for Holder {\n  type Item = str\n  fn get(self) -> Holder.Item\n}\n"),
    "case.jn": "module case\nimpl Gt for Holder {\n  type Item = i64\n  fn get(self) -> Holder.Item { return 1 }\n}\n" }],
 ["R04_same_bind_conc_proj_vs_wrong", "同绑定 str：.jni -> Holder.Item vs .jn -> i64", "E0114",
  { "case.jni": J("module case\npub struct Holder { pub s: str }\npub trait Gt {\n  type Item\n  fn get(self) -> Self.Item\n}\nimpl Gt for Holder {\n  type Item = str\n  fn get(self) -> Holder.Item\n}\n"),
    "case.jn": "module case\nimpl Gt for Holder {\n  type Item = str\n  fn get(self) -> i64 { return 1 }\n}\n" }],
 ["R05_alias_host_ok", "宿主别名 type HH = Holder：.jni -> HH.Item vs .jn -> str", "-",
  { "case.jni": J("module case\npub struct Holder { pub s: str }\npub type HH = Holder\npub trait Gt {\n  type Item\n  fn get(self) -> Self.Item\n}\nimpl Gt for Holder {\n  type Item = str\n  fn get(self) -> HH.Item\n}\npub fn good() -> i64\n"),
    "case.jn": "module case\nimpl Gt for Holder {\n  type Item = str\n  fn get(self) -> str { return self.s }\n}\npub fn good() -> i64 {\n  val h: Holder = Holder { s: \"abc\" }\n  return h.get().len()\n}\n" }, "case.jn", "good"],
 ["R06_crossmod_host_ok", "模块限定宿主：impl d.Gt for d.H，.jni -> d.H.Item vs .jn -> str", "-",
  { "Tapestry.toml": TOML, "d.jni": J("module case.d\npub struct H { pub s: str }\npub trait Gt {\n  type Item\n  fn get(self) -> Self.Item\n}\n"), "d.jn": "module case.d\n",
    "case.jni": J("module case\nimport case.d\nimpl d.Gt for d.H {\n  type Item = str\n  fn get(self) -> d.H.Item\n}\npub fn good() -> i64\n"),
    "case.jn": "module case\nimport case.d\nimpl d.Gt for d.H {\n  type Item = str\n  fn get(self) -> str { return self.s }\n}\npub fn good() -> i64 {\n  val h: d.H = d.H { s: \"abc\" }\n  return h.get().len()\n}\n" }, "case.jn", "good"],
 ["R07_gen_impl_W_i64_proj", "泛型 impl<T> Gt for W<T> { Item = T }：.jni 形参 x: Self.Item vs .jn x: T（对照组）", "-",
  { "case.jni": J("module case\npub struct W<T: NonView> { pub v: T }\npub trait Gt {\n  type Item\n  fn n(self, x: Self.Item) -> i64\n}\nimpl<T: NonView> Gt for W<T> {\n  type Item = T\n  fn n(self, x: Self.Item) -> i64\n}\npub fn good() -> i64\n"),
    "case.jn": "module case\nimpl<U: NonView> Gt for W<U> {\n  type Item = U\n  fn n(self, x: U) -> i64 { return 2 }\n}\npub fn good() -> i64 {\n  val w: W<i64> = W<i64> { v: 1 }\n  return w.n(5)\n}\n" }, "case.jn", "good"],
 ["R08_other_type_proj_in_impl", "impl Gt for Holder 内写另一宿主 Other.Item（Other 绑 i64）vs .jn -> i64：宿主不是 Self，不应借用本 impl 绑定", "?",
  { "case.jni": J("module case\npub struct Holder { pub s: str }\npub struct Other { pub n: i64 }\npub trait Gt {\n  type Item\n  fn get(self) -> Self.Item\n  fn o(self) -> i64\n}\nimpl Gt for Other {\n  type Item = i64\n  fn get(self) -> Self.Item\n  fn o(self) -> i64\n}\nimpl Gt for Holder {\n  type Item = str\n  fn get(self) -> Self.Item\n  fn o(self) -> Other.Item\n}\n"),
    "case.jn": "module case\nimpl Gt for Other {\n  type Item = i64\n  fn get(self) -> i64 { return self.n }\n  fn o(self) -> i64 { return 1 }\n}\nimpl Gt for Holder {\n  type Item = str\n  fn get(self) -> str { return self.s }\n  fn o(self) -> str { return \"x\" }\n}\n" }],
];
for (const [id, desc, expect, files, entry = "case.jn", runFn = null] of P) {
  const dir = mkdtempSync(join(tmpdir(), "d258r-"));
  for (const [n, c] of Object.entries(files)) { mkdirSync(dirname(join(dir, n)), { recursive: true }); writeFileSync(join(dir, n), c); }
  const r = spawnSync("node", [jenny, "check", entry], { cwd: dir, encoding: "utf8" });
  const out = (r.stdout ?? "") + (r.stderr ?? "");
  const codes = [...new Set([...out.matchAll(/\b(E\d{4})(?![0-9])/g)].map((m) => m[1]))].sort();
  const got = codes.length ? codes.join(",") : (r.status === 0 ? "-" : `exit${r.status}`);
  let rr = "";
  if (runFn) { const x = spawnSync("node", [jenny, "run", entry, "--fn", runFn], { cwd: dir, encoding: "utf8" }); rr = ` run=${x.status} ${((x.stdout??"")+(x.stderr??"")).split("\n").filter(Boolean).slice(-2).join(" | ").slice(0,200)}`; }
  console.log(`${id} expect=${expect} got=${got}${rr}`);
  if (process.env.V) console.log("   " + out.split("\n").filter((l) => /\[E\d{4}/.test(l)).slice(0,4).join("\n   "));
  rmSync(dir, { recursive: true, force: true });
}
