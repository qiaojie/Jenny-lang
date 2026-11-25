// D258 独立验收五维留出探针（claude-acceptance，2026-11-25，验收对象 8044e0a8）
// 用法：node docs/tests/2026-11-25_d258_paired_assoc_binding_probes/run_probes.mjs <副本根目录> [--only=<前缀>]
// 每个探针写进 os.tmpdir() 临时目录，跑 jenny check <entry> 取诊断码；带 runFn 的再跑 jenny run --fn 真执行。
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
const args = process.argv.slice(2);
const root = resolve(args[0]);
const only = args.find((a) => a.startsWith("--only="))?.slice(7);
const jenny = join(root, "compiler/src/jenny.ts");
const TOML = '[package]\nname = "case"\nversion = "0.1.0"\n';
const J = (body) => "```jenny_decl\n" + body + "```\n";
const HDR = "pub struct Holder { pub s: str }\npub trait Gt {\n  type Item\n  fn get(self) -> Self.Item\n}\n";
const GOOD = "pub fn good() -> i64 {\n  val h: Holder = Holder { s: \"abc\" }\n  val a: str = h.get()\n  return a.len()\n}\n";
// [id, desc, expect, files, entry?, runFn?]
const P = [
  // ---- 维度 1：本地（同模块配对） ----
  ["L01_conc_proj_vs_conc_ok", "本地 .jni -> Holder.Item vs .jn -> str（同绑定 str，规范 next/01 §1.1 归一后同型）", "-",
    { "case.jni": J("module case\n" + HDR + "impl Gt for Holder {\n  type Item = str\n  fn get(self) -> Holder.Item\n}\npub fn good() -> i64\n"),
      "case.jn": "module case\nimpl Gt for Holder {\n  type Item = str\n  fn get(self) -> str { return self.s }\n}\n" + GOOD }, "case.jn", "good"],
  ["L02_self_proj_vs_conc_proj_ok", "本地 .jni -> Self.Item vs .jn -> Holder.Item（同绑定）", "-",
    { "case.jni": J("module case\n" + HDR + "impl Gt for Holder {\n  type Item = str\n  fn get(self) -> Self.Item\n}\npub fn good() -> i64\n"),
      "case.jn": "module case\nimpl Gt for Holder {\n  type Item = str\n  fn get(self) -> Holder.Item { return self.s }\n}\n" + GOOD }, "case.jn", "good"],
  ["L03_bind_nullable_mismatch", "本地 绑定 str? vs str", "E0114",
    { "case.jni": J("module case\n" + HDR + "impl Gt for Holder {\n  type Item = str?\n  fn get(self) -> Self.Item\n}\n"),
      "case.jn": "module case\nimpl Gt for Holder {\n  type Item = str\n  fn get(self) -> Self.Item { return self.s }\n}\n" }],
  ["L04_bind_vec_arg_mismatch", "本地 绑定 Vec<str> vs Vec<i64>，方法不引用 Item", "E0114",
    { "case.jni": J("module case\npub struct Holder { pub s: str }\npub trait Gt {\n  type Item\n  fn n(self) -> i64\n}\nimpl Gt for Holder {\n  type Item = Vec<i64>\n  fn n(self) -> i64\n}\n"),
      "case.jn": "module case\nimpl Gt for Holder {\n  type Item = Vec<str>\n  fn n(self) -> i64 { return 1 }\n}\n" }],
  ["L05_gen_impl_param_swap", "本地 impl<A,B> Gt for P<A,B> { Item = A } vs impl<X,Y> { Item = Y }", "E0114",
    { "case.jni": J("module case\npub struct P<A: NonView, B: NonView> { pub a: A, pub b: B }\npub trait Gt {\n  type Item\n  fn n(self) -> i64\n}\nimpl<A: NonView, B: NonView> Gt for P<A, B> {\n  type Item = A\n  fn n(self) -> i64\n}\n"),
      "case.jn": "module case\nimpl<X: NonView, Y: NonView> Gt for P<X, Y> {\n  type Item = Y\n  fn n(self) -> i64 { return 1 }\n}\n" }],
  ["L06_gen_impl_rename_ok", "本地 impl<A,B> { Item = (A, B) } vs impl<X,Y> { Item = (X, Y) }，形参 x: Self.Item vs x: (X, Y)", "-",
    { "case.jni": J("module case\npub struct P<A: NonView, B: NonView> { pub a: A, pub b: B }\npub trait Gt {\n  type Item\n  fn pick(self, x: Self.Item) -> i64\n}\nimpl<A: NonView, B: NonView> Gt for P<A, B> {\n  type Item = (A, B)\n  fn pick(self, x: Self.Item) -> i64\n}\npub fn good() -> i64\n"),
      "case.jn": "module case\nimpl<X: NonView, Y: NonView> Gt for P<X, Y> {\n  type Item = (X, Y)\n  fn pick(self, x: (X, Y)) -> i64 { return 3 }\n}\npub fn good() -> i64 {\n  val p: P<i64, i64> = P<i64, i64> { a: 1, b: 2 }\n  return p.pick((1, 2))\n}\n" }, "case.jn", "good"],
  ["L07_param_self_item_vs_wrong", "本地 同绑定 str，形参 .jni x: Self.Item vs .jn x: i64（无 pub）", "E0114",
    { "case.jni": J("module case\npub struct Holder { pub s: str }\npub trait Gt {\n  type Item\n  fn put(self, x: Self.Item) -> i64\n}\nimpl Gt for Holder {\n  type Item = str\n  fn put(self, x: Self.Item) -> i64\n}\n"),
      "case.jn": "module case\nimpl Gt for Holder {\n  type Item = str\n  fn put(self, x: i64) -> i64 { return x }\n}\n" }],
  ["L08_jni_omits_binding_jn_writes", ".jni impl 省略绑定、.jn 写 Item = i64（.jni 侧不完整）", "ANY_ERR",
    { "case.jni": J("module case\n" + HDR + "impl Gt for Holder {\n  fn get(self) -> Self.Item\n}\n"),
      "case.jn": "module case\nimpl Gt for Holder {\n  type Item = i64\n  fn get(self) -> i64 { return 42 }\n}\n" }],
  ["L09_inherent_and_trait_impl", "本地 固有 impl 与 trait impl 并存，trait 绑定错配", "E0114",
    { "case.jni": J("module case\n" + HDR + "impl Holder {\n  pub fn len(self) -> i64\n}\nimpl Gt for Holder {\n  type Item = str\n  fn get(self) -> Self.Item\n}\n"),
      "case.jn": "module case\nimpl Holder {\n  pub fn len(self) -> i64 { return self.s.len() }\n}\nimpl Gt for Holder {\n  type Item = i64\n  fn get(self) -> i64 { return 1 }\n}\n" }],
  ["L10_generic_trait_binding_mismatch", "本地 泛型 trait Gt<K> 的两个 impl（Gt<i64>、Gt<str>）各自绑定，其中一个错配", "E0114",
    { "case.jni": J("module case\npub struct Holder { pub s: str }\npub trait Gt<K> {\n  type Item\n  fn n(self, k: K) -> i64\n}\nimpl Gt<i64> for Holder {\n  type Item = str\n  fn n(self, k: i64) -> i64\n}\nimpl Gt<bool> for Holder {\n  type Item = i64\n  fn n(self, k: bool) -> i64\n}\n"),
      "case.jn": "module case\nimpl Gt<i64> for Holder {\n  type Item = str\n  fn n(self, k: i64) -> i64 { return k }\n}\nimpl Gt<bool> for Holder {\n  type Item = str\n  fn n(self, k: bool) -> i64 { return 1 }\n}\n" }],
  ["L11_generic_trait_both_ok", "本地 泛型 trait 两 impl 绑定均一致——同 trait 头同目标按 next/01 §1.5 IT-4(b) 报 E0317（规范拒绝，非本单）", "E0317",
    { "case.jni": J("module case\npub struct Holder { pub s: str }\npub trait Gt<K> {\n  type Item\n  fn n(self, k: K) -> Self.Item\n}\nimpl Gt<i64> for Holder {\n  type Item = str\n  fn n(self, k: i64) -> Self.Item\n}\nimpl Gt<bool> for Holder {\n  type Item = i64\n  fn n(self, k: bool) -> Self.Item\n}\npub fn good() -> i64\n"),
      "case.jn": "module case\nimpl Gt<i64> for Holder {\n  type Item = str\n  fn n(self, k: i64) -> str { return self.s }\n}\nimpl Gt<bool> for Holder {\n  type Item = i64\n  fn n(self, k: bool) -> i64 { return 7 }\n}\npub fn good() -> i64 {\n  val h: Holder = Holder { s: \"abc\" }\n  return 7\n}\n" }, "case.jn", "good"],
  ["L12_self_in_param_ok", "本地 .jni fn eq(self, o: Self) vs .jn fn eq(self, o: Holder)（trait impl 无 pub）", "-",
    { "case.jni": J("module case\npub struct Holder { pub s: str }\npub trait Cmp {\n  fn same(self, o: Self) -> bool\n}\nimpl Cmp for Holder {\n  fn same(self, o: Self) -> bool\n}\npub fn good() -> i64\n"),
      "case.jn": "module case\nimpl Cmp for Holder {\n  fn same(self, o: Holder) -> bool { return self.s.len() == o.s.len() }\n}\npub fn good() -> i64 {\n  val h: Holder = Holder { s: \"a\" }\n  val o: Holder = Holder { s: \"b\" }\n  if h.same(o) { return 1 }\n  return 0\n}\n" }, "case.jn", "good"],
  ["L13_trait_impl_mode_mismatch", "本地 trait impl 无 pub 方法形参模态 mut vs 默认", "E0114",
    { "case.jni": J("module case\npub struct Holder { pub s: str }\npub trait Tk {\n  fn take(self, x: Holder) -> i64\n}\nimpl Tk for Holder {\n  fn take(self, x: Holder) -> i64\n}\n"),
      "case.jn": "module case\nimpl Tk for Holder {\n  fn take(self, mut x: Holder) -> i64 { return 1 }\n}\n" }],
  ["L14_pub_self_proj_vs_conc_proj_ok", "本地 pub 方法 .jni -> Self.Item vs .jn -> Holder.Item（基线同样误报，返工同修）", "-",
    { "case.jni": J("module case\n" + HDR + "impl Gt for Holder {\n  type Item = str\n  pub fn get(self) -> Self.Item\n}\npub fn good() -> i64\n"),
      "case.jn": "module case\nimpl Gt for Holder {\n  type Item = str\n  pub fn get(self) -> Holder.Item { return self.s }\n}\n" + GOOD }, "case.jn", "good"],
  ["L15_free_fn_conc_proj_vs_conc", "本地 自由函数 .jni -> Holder.Item vs .jn -> str（基线既有误报，登记 D265，不在本单返工范围）", "-",
    { "case.jni": J("module case\n" + HDR + "impl Gt for Holder {\n  type Item = str\n  fn get(self) -> Self.Item\n}\npub fn f(h: Holder) -> Holder.Item\n"),
      "case.jn": "module case\nimpl Gt for Holder {\n  type Item = str\n  fn get(self) -> str { return self.s }\n}\npub fn f(h: Holder) -> str { return h.get() }\n" }],
  // ---- 维度 2：成员导入 ----
  ["M01_member_vs_qualified_ok", "成员导入 .jni import case.d.{Foo} Item = Foo vs .jn import case.d  Item = d.Foo", "-",
    { "Tapestry.toml": TOML, "d.jni": J("module case.d\npub struct Foo { pub x: i64 }\n"), "d.jn": "module case.d\n",
      "case.jni": J("module case\nimport case.d.{Foo}\npub struct Holder { pub s: str }\npub trait Gt {\n  type Item\n  fn get(self) -> Self.Item\n}\nimpl Gt for Holder {\n  type Item = Foo\n  fn get(self) -> Self.Item\n}\npub fn good() -> i64\n"),
      "case.jn": "module case\nimport case.d\nimpl Gt for Holder {\n  type Item = d.Foo\n  fn get(self) -> d.Foo { return d.Foo { x: 3 } }\n}\npub fn good() -> i64 {\n  val h: Holder = Holder { s: \"a\" }\n  return h.get().x\n}\n" }, "case.jn", "good"],
  ["M02_member_import_trait_mismatch", "成员导入 trait {Gt} 来自 dep，配对 impl 绑定错配", "E0114",
    { "Tapestry.toml": TOML, "t.jni": J("module case.t\npub trait Gt {\n  type Item\n  fn get(self) -> Self.Item\n}\n"), "t.jn": "module case.t\n",
      "case.jni": J("module case\nimport case.t.{Gt}\npub struct Holder { pub s: str }\nimpl Gt for Holder {\n  type Item = str\n  fn get(self) -> Self.Item\n}\n"),
      "case.jn": "module case\nimport case.t.{Gt}\nimpl Gt for Holder {\n  type Item = i64\n  fn get(self) -> i64 { return 1 }\n}\n" }],
  ["M03_member_alias_ok", "成员导入别名 {S}（type S = str）vs 原类型 str", "-",
    { "Tapestry.toml": TOML, "a.jni": J("module case.a\npub type S = str\n"), "a.jn": "module case.a\n",
      "case.jni": J("module case\nimport case.a.{S}\n" + HDR + "impl Gt for Holder {\n  type Item = S\n  fn get(self) -> Self.Item\n}\npub fn good() -> i64\n"),
      "case.jn": "module case\nimpl Gt for Holder {\n  type Item = str\n  fn get(self) -> str { return self.s }\n}\n" + GOOD }, "case.jn", "good"],
  // ---- 维度 3：模块限定 ----
  ["Q01_qualified_trait_vs_member", ".jni impl t.Gt for Holder vs .jn impl Gt（成员导入）绑定错配", "E0114",
    { "Tapestry.toml": TOML, "t.jni": J("module case.t\npub trait Gt {\n  type Item\n  fn get(self) -> Self.Item\n}\n"), "t.jn": "module case.t\n",
      "case.jni": J("module case\nimport case.t\npub struct Holder { pub s: str }\nimpl t.Gt for Holder {\n  type Item = str\n  fn get(self) -> Self.Item\n}\n"),
      "case.jn": "module case\nimport case.t.{Gt}\nimpl Gt for Holder {\n  type Item = i64\n  fn get(self) -> i64 { return 1 }\n}\n" }],
  ["Q02_qualified_consumer_check", "跨模块使用方 check：dep 配对绑定错配（无 Self.Item 方法），使用方按蓝图用 T.Item", "E0114",
    { "Tapestry.toml": TOML,
      "dep.jni": J("module case.dep\npub struct Holder { pub s: str }\npub trait Gt {\n  type Item\n  fn get(self) -> Self.Item\n}\nimpl Gt for Holder {\n  type Item = str\n  fn get(self) -> str\n}\npub fn via<T: Gt>(t: T) -> T.Item\n"),
      "dep.jn": "module case.dep\nimpl Gt for Holder {\n  type Item = i64\n  fn get(self) -> str { return self.s }\n}\npub fn via<T: Gt>(t: T) -> T.Item { return t.get() }\n",
      "case.jn": "module case\nimport case.dep\npub fn f() -> i64 {\n  val s: str = dep.via(dep.Holder { s: \"abc\" })\n  return s.len()\n}\n" }, "case.jn", "f"],
  // ---- 维度 4：同名异源 ----
  ["S01_local_vs_imported_same_name", "同名异源 .jni Item = Foo（本模块 struct）vs .jn Item = d.Foo", "E0114",
    { "Tapestry.toml": TOML, "d.jni": J("module case.d\npub struct Foo { pub x: i64 }\n"), "d.jn": "module case.d\n",
      "case.jni": J("module case\npub struct Foo { pub x: i64 }\n" + HDR + "impl Gt for Holder {\n  type Item = Foo\n  fn get(self) -> Self.Item\n}\n"),
      "case.jn": "module case\nimport case.d\nimpl Gt for Holder {\n  type Item = d.Foo\n  fn get(self) -> d.Foo { return d.Foo { x: 1 } }\n}\n" }],
  ["S02_assoc_named_like_type", "同名异源：关联类型名 Item 与本模块 struct Item 同名；.jni Item = Item（struct）vs .jn Item = i64", "E0114",
    { "case.jni": J("module case\npub struct Item { pub z: i64 }\n" + HDR + "impl Gt for Holder {\n  type Item = Item\n  fn get(self) -> Self.Item\n}\n"),
      "case.jn": "module case\nimpl Gt for Holder {\n  type Item = i64\n  fn get(self) -> i64 { return 1 }\n}\n" }],
  ["S03_two_traits_cross_name", "同名异源：Gt.Item 与 Gn.Item，.jni Gt=str/Gn=i64 vs .jn Gt=i64/Gn=str（交叉）", "E0114",
    { "case.jni": J("module case\npub struct Holder { pub s: str }\npub trait Gt {\n  type Item\n  fn a(self) -> i64\n}\npub trait Gn {\n  type Item\n  fn b(self) -> i64\n}\nimpl Gt for Holder {\n  type Item = str\n  fn a(self) -> i64\n}\nimpl Gn for Holder {\n  type Item = i64\n  fn b(self) -> i64\n}\n"),
      "case.jn": "module case\nimpl Gn for Holder {\n  type Item = str\n  fn b(self) -> i64 { return 1 }\n}\nimpl Gt for Holder {\n  type Item = i64\n  fn a(self) -> i64 { return 1 }\n}\n" }],
  // ---- 维度 5：配对 .jni/.jn（跨包 / 依赖入口） ----
  ["X01_dep_entry_jni", "配对：直接 check dep.jni（绑定错配、无 Self.Item 方法）", "E0114",
    { "Tapestry.toml": TOML,
      "dep.jni": J("module case.dep\npub struct Holder { pub s: str }\npub trait Gt {\n  type Item\n  fn n(self) -> i64\n}\nimpl Gt for Holder {\n  type Item = str\n  fn n(self) -> i64\n}\n"),
      "dep.jn": "module case.dep\nimpl Gt for Holder {\n  type Item = i64\n  fn n(self) -> i64 { return 1 }\n}\n",
      "case.jn": "module case\nimport case.dep\nfn ok() -> i64 { return 1 }\n" }, "dep.jni"],
  ["X02_jn_writes_extra_binding_name", ".jn 写 trait 未声明的关联类型 Extra（.jni 无）——规范未定（登记 G-38），基线同样零诊断，期望记 ANY_ERR 仅作观察", "ANY_ERR",
    { "case.jni": J("module case\n" + HDR + "impl Gt for Holder {\n  type Item = str\n  fn get(self) -> Self.Item\n}\n"),
      "case.jn": "module case\nimpl Gt for Holder {\n  type Item = str\n  type Extra = i64\n  fn get(self) -> str { return self.s }\n}\n" }],
  ["X03_cycle_both_sides", "失败关闭：两侧都写 type A = Self.A（环）", "ANY_ERR",
    { "case.jni": J("module case\npub struct Holder { pub s: str }\npub trait Gt {\n  type A\n  fn n(self) -> i64\n}\nimpl Gt for Holder {\n  type A = Self.A\n  fn n(self) -> i64\n}\n"),
      "case.jn": "module case\nimpl Gt for Holder {\n  type A = Self.A\n  fn n(self) -> i64 { return 1 }\n}\n" }],
];
let pass = 0, fail = 0;
for (const [id, desc, expect, files, entry = "case.jn", runFn = null] of P) {
  if (only && !id.startsWith(only)) continue;
  const dir = mkdtempSync(join(tmpdir(), "d258p-"));
  for (const [n, c] of Object.entries(files)) { mkdirSync(dirname(join(dir, n)), { recursive: true }); writeFileSync(join(dir, n), c); }
  const r = spawnSync("node", [jenny, "check", entry], { cwd: dir, encoding: "utf8" });
  const out = (r.stdout ?? "") + (r.stderr ?? "");
  const codes = [...new Set([...out.matchAll(/\b(E\d{4})(?![0-9])/g)].map((m) => m[1]))].sort();
  const got = codes.length ? codes.join(",") : (r.status === 0 ? "-" : `exit${r.status}`);
  let runRes = "";
  if (runFn) {
    const rr = spawnSync("node", [jenny, "run", entry, "--fn", runFn], { cwd: dir, encoding: "utf8" });
    runRes = ` run=${rr.status}` + (rr.status !== 0 ? ` ${((rr.stdout ?? "") + (rr.stderr ?? "")).split("\n").filter(Boolean).slice(0, 2).join(" | ").slice(0, 160)}` : "");
  }
  let ok;
  if (expect === "-") ok = got === "-";
  else if (expect === "ANY_ERR") ok = got !== "-";
  else ok = expect.split(",").every((c) => codes.includes(c));
  ok ? pass++ : fail++;
  console.log(`${ok ? "OK  " : "MISS"} ${id} expect=${expect} got=${got}${runRes}`);
  if (!ok || process.env.V) console.log("     " + desc + "\n     " + out.split("\n").filter((l) => /E\d{4}/.test(l)).slice(0, 4).join("\n     "));
  rmSync(dir, { recursive: true, force: true });
}
console.log(`符合 ${pass} / 不符 ${fail}`);
