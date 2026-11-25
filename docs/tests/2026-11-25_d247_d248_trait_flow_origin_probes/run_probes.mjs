// D247 + D248 独立验收五维留出探针（claude-acceptance，2026-11-25，验收对象 3b64a037）
// 用法：node docs/tests/2026-11-25_d247_d248_trait_flow_origin_probes/run_probes.mjs [<另一副本根目录>] [--only=<前缀>] [--verbose]
//   不带根目录参数时用本仓 compiler/src/jenny.ts；带参数时用 <根>/compiler/src/jenny.ts（基线对照）。
// 每个探针写进 os.tmpdir() 临时包目录，跑 jenny check case.jn 取诊断码；带 runFn 的再跑 run --unchecked --fn <fn>（UAF 即漏报实锤）。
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

// ---- D247 公共片段 ----
const D7 =
  "pub struct Holder { pub s: str }\npub struct OwnedBuf { pub buf: String }\n" +
  "pub trait Tr {\n  fn get(self) -> str\n  fn leak(self, mut dst: Holder) -> void { dst.s = self.get() }\n  fn first(self) -> str { return self.get() }\n  fn tag(self) -> str { return \"ok\" }\n}\n";
const D7_IMPL = "impl Tr for OwnedBuf { pub fn get(self) -> str { return self.buf.as_str() } }\n";
// 调用方：内层块具名局部经静态 viaDefault 调用把视图写到外层 var（应 E0203，run 无检查即 UAF）
const D7_OUTER = (call) => `fn f() -> i64 {\n  var v: str = ""\n  if true {\n    val ob: OwnedBuf = OwnedBuf { buf: String.from_str("hello") }\n    v = ${call}\n  }\n  return v.len()\n}\n`;
// ---- D248 公共片段 ----
const D8 =
  "pub struct Holder { pub s: str }\npub struct Own { pub n: i64 }\npub struct HS { pub s: str, pub n: i64 }\n" +
  "pub trait Gt {\n  type Item\n  fn get(self) -> Self.Item\n}\n" +
  "impl Gt for Holder {\n  type Item = str\n  fn get(self) -> str { return self.s }\n}\n" +
  "impl Gt for Own {\n  type Item = i64\n  fn get(self) -> i64 { return self.n }\n}\n" +
  "impl Gt for HS {\n  type Item = i64\n  fn get(self) -> i64 { return self.n }\n}\n";
const MUTBUF = (decl, use) => `fn f() -> i64 {\n  var buf: String = String.from_str("hello")\n  ${decl}\n  buf = String.from_str("x")\n  return ${use}\n}\n`;
const OKBUF = (decl, use) => `fn ok() -> i64 {\n  var buf: String = String.from_str("hello")\n  ${decl}\n  buf = String.from_str("x")\n  return ${use}\n}\n`;
const DEP8_JN = "module case.dep\n" + D8 + "pub fn via_gt<T: Gt>(t: T) -> T.Item { return t.get() }\n";
const DEP8_JNI =
  "```jenny_decl\nmodule case.dep\npub struct Holder { pub s: str }\npub struct Own { pub n: i64 }\npub struct HS { pub s: str, pub n: i64 }\n" +
  "pub trait Gt {\n  type Item\n  fn get(self) -> Self.Item\n}\n" +
  "impl Gt for Holder {\n  type Item = str\n  fn get(self) -> str\n}\nimpl Gt for Own {\n  type Item = i64\n  fn get(self) -> i64\n}\nimpl Gt for HS {\n  type Item = i64\n  fn get(self) -> i64\n}\n" +
  "pub fn via_gt<T: Gt>(t: T) -> T.Item\n```\n";
const DEP7_JN = "module case.dep\n" + D7;
const DEP7_JNI = "```jenny_decl\nmodule case.dep\n" + D7 + "pub fn helper() -> i64\n```\n";

// [id, 维度, 期望, files, runFn?, flags?]
const probes = [
  // ======== D247 ========
  // 维度 1：本地
  ["A01_def_ret_place_outer_var", "D247-1 本地 静态 viaDefault first() 内层块写外层（K1-I0 place:self）", "E0203", { "case.jn": "module case\n" + D7 + D7_IMPL + D7_OUTER("ob.first()") }, "f"],
  ["A02_def_ret_place_temp", "D247-1 本地 静态 viaDefault first() 临时接收者（D7 片段含违例 leak，定义处另报 E0203）", "E0203,E0207", { "case.jn": "module case\n" + D7 + D7_IMPL + "fn f() -> i64 {\n  val v: str = (OwnedBuf { buf: String.from_str(\"hello\") }).first()\n  return v.len()\n}\n" }, "f"],
  ["A03_generic_method_default", "D247-1 本地 带方法级类型形参的默认体 leak<V> 写 mut", "E0203", { "case.jn": "module case\npub struct Holder { pub s: str }\npub trait Tr {\n  fn get(self) -> str\n  fn leak<V>(self, mut dst: Holder, v: V) -> void { dst.s = self.get() }\n}\n" }, null],
  ["A04_default_via_free_generic", "D247-1 本地 默认体经泛型自由函数 pick(self) 写 mut", "E0203", { "case.jn": "module case\n" + D7.replace("fn tag(self)", "fn leak2(self, mut dst: Holder) -> void { dst.s = pick(self) }\n  fn tag(self)") + "fn pick<T: Tr>(t: T) -> str { return t.get() }\n" }, null],
  ["A05_other_self_calls_default", "D247-1 本地 默认体经 other: Self 调另一默认方法 first() 写 mut", "E0203", { "case.jn": "module case\npub struct Holder { pub s: str }\npub trait Tr {\n  fn get(self) -> str\n  fn first(self) -> str { return self.get() }\n  fn leak(self, other: Self, mut dst: Holder) -> void { dst.s = other.first() }\n}\n" }, null],
  ["A06_def_tag_named_ok", "D247-1 本地（近邻正例）静态 viaDefault tag() 内层块写外层", "-", { "case.jn": "module case\n" + D7.replace("  fn leak(self, mut dst: Holder) -> void { dst.s = self.get() }\n", "") + D7_IMPL + D7_OUTER("ob.tag()").replace("fn f()", "fn ok()") }, "ok"],
  ["A07_default_only_local_use_ok", "D247-1 本地（近邻正例）默认体只在本语句用 self.get()", "-", { "case.jn": "module case\npub struct OwnedBuf { pub buf: String }\npub trait Tr {\n  fn get(self) -> str\n  fn n(self) -> i64 { return self.get().len() }\n}\nimpl Tr for OwnedBuf { pub fn get(self) -> str { return self.buf.as_str() } }\nfn ok() -> i64 {\n  return (OwnedBuf { buf: String.from_str(\"hello\") }).n()\n}\n" }, "ok"],
  ["A08_alias_paren_recv", "D247-1 本地 类型别名 + 括号接收者 (ob).first()", "E0203", { "case.jn": "module case\n" + D7 + D7_IMPL + "type OB = OwnedBuf\nfn f() -> i64 {\n  var v: str = \"\"\n  if true {\n    val ob: OB = OB { buf: String.from_str(\"hello\") }\n    v = (ob).first()\n  }\n  return v.len()\n}\n" }, "f"],
  ["A09_generic_bound_default", "D247-1 本地 泛型约束 T: Tr 调默认方法 first()", "E0207", { "case.jn": "module case\n" + D7.replace("  fn leak(self, mut dst: Holder) -> void { dst.s = self.get() }\n", "") + D7_IMPL + "fn g<T: Tr>(t: T) -> str { return t.first() }\nfn f() -> i64 {\n  val v: str = g(OwnedBuf { buf: String.from_str(\"hello\") })\n  return v.len()\n}\n" }, "f"],
  // 维度 2：成员导入 / 重命名
  ["A10_member_import_trait", "D247-2 成员导入 {Tr}，impl 在本模块，静态调默认 first()", "E0203", { "Tapestry.toml": TOML, "dep.jn": DEP7_JN.replace("  fn leak(self, mut dst: Holder) -> void { dst.s = self.get() }\n", ""), "case.jn": "module case\nimport case.dep.{Tr}\npub struct OwnedBuf { pub buf: String }\nimpl Tr for OwnedBuf { pub fn get(self) -> str { return self.buf.as_str() } }\n" + D7_OUTER("ob.first()") }, "f"],
  ["A11_member_import_tag_ok", "D247-2 成员导入 {Tr}（近邻正例）静态调安全默认 tag()", "-", { "Tapestry.toml": TOML, "dep.jn": DEP7_JN.replace("  fn leak(self, mut dst: Holder) -> void { dst.s = self.get() }\n", ""), "case.jn": "module case\nimport case.dep.{Tr}\npub struct OwnedBuf { pub buf: String }\nimpl Tr for OwnedBuf { pub fn get(self) -> str { return self.buf.as_str() } }\nfn ok() -> i64 {\n  val v: str = (OwnedBuf { buf: String.from_str(\"hi\") }).tag()\n  return v.len()\n}\n" }, "ok"],
  // 维度 3：模块限定
  ["A12_qualified_trait_impl", "D247-3 模块限定 impl dep.Tr，静态调默认 first()", "E0203", { "Tapestry.toml": TOML, "dep.jn": DEP7_JN.replace("  fn leak(self, mut dst: Holder) -> void { dst.s = self.get() }\n", ""), "case.jn": "module case\nimport case.dep\npub struct OwnedBuf { pub buf: String }\nimpl dep.Tr for OwnedBuf { pub fn get(self) -> str { return self.buf.as_str() } }\n" + D7_OUTER("ob.first()") }, "f"],
  ["A13_qualified_dep_bad_default", "D247-3 模块限定：依赖 .jn 默认体违例（检 dep.jn）", "E0203", { "Tapestry.toml": TOML, "dep.jn": DEP7_JN, "case.jn": "module case\nimport case.dep\nfn ok() -> i64 { return 1 }\n" }, null, [], "dep.jn"],
  // 维度 4：同名异源（成对同构）
  ["A14a_inherent_same_name_first", "D247-4 同名：固有方法 first 与 trait 默认 first 并存（固有优先，安全）", "-", { "case.jn": "module case\n" + D7.replace("  fn leak(self, mut dst: Holder) -> void { dst.s = self.get() }\n", "") + D7_IMPL + "impl OwnedBuf { pub fn first(self) -> str { return \"k\" } }\n" + D7_OUTER("ob.first()").replace("fn f()", "fn ok()") }, "ok"],
  ["A14b_local_named_Self_like", "D247-4 同名：调用方局部名 self_ 与 trait 方法形参同名不串（对照 A01）", "E0203", { "case.jn": "module case\n" + D7 + D7_IMPL + D7_OUTER("ob.first()").replaceAll("ob", "self_") }, "f"],
  ["A15a_gen_trait_U_named_T", "D247-4 同名：泛型 trait Tr<T> 默认体（形参叫 T）", "E0203", { "case.jn": "module case\npub struct Holder { pub s: str }\npub trait Tg<T> {\n  fn get(self) -> str\n  fn leak(self, mut dst: Holder, x: T) -> void { dst.s = self.get() }\n}\n" }, null],
  ["A15b_gen_trait_U_renamed", "D247-4 改名对照：泛型 trait Tr<U>", "E0203", { "case.jn": "module case\npub struct Holder { pub s: str }\npub trait Tg<U> {\n  fn get(self) -> str\n  fn leak(self, mut dst: Holder, x: U) -> void { dst.s = self.get() }\n}\n" }, null],
  // 维度 5：配对 .jni / .jn
  ["A16_paired_dep_jni_first_outer", "D247-5 依赖 dep.jni 声明默认 first()，本模块 impl，静态调", "E0203", { "Tapestry.toml": TOML, "dep.jni": DEP7_JNI.replace("  fn leak(self, mut dst: Holder) -> void { dst.s = self.get() }\n", ""), "dep.jn": "module case.dep\npub fn helper() -> i64 { return 1 }\n", "case.jn": "module case\nimport case.dep\npub struct OwnedBuf { pub buf: String }\nimpl dep.Tr for OwnedBuf { pub fn get(self) -> str { return self.buf.as_str() } }\n" + D7_OUTER("ob.first()") }, "f"],
  ["A17_paired_dep_jni_only_no_jn", "D247-5 依赖只有 dep.jni（无 dep.jn），默认 first() 静态调", "E0203", { "Tapestry.toml": TOML, "dep.jni": "```jenny_decl\nmodule case.dep\n" + D7.replace("  fn leak(self, mut dst: Holder) -> void { dst.s = self.get() }\n", "") + "```\n", "case.jn": "module case\nimport case.dep\npub struct OwnedBuf { pub buf: String }\nimpl dep.Tr for OwnedBuf { pub fn get(self) -> str { return self.buf.as_str() } }\n" + D7_OUTER("ob.first()") }, null],
  ["A18_paired_self_jni_first_outer", "D247-5 本模块配对 case.jni 默认 first()，case.jn 静态调", "E0203", { "case.jni": "```jenny_decl\nmodule case\n" + D7.replace("  fn leak(self, mut dst: Holder) -> void { dst.s = self.get() }\n", "") + "pub struct OwnedBuf2 { pub buf: String }\npub fn f() -> i64\n```\n", "case.jn": "module case\n" + D7_IMPL.replace(/OwnedBuf/g, "OwnedBuf2").replace("pub fn get", "fn get") + D7_OUTER("ob.first()").replace(/OwnedBuf/g, "OwnedBuf2").replace("fn f()", "pub fn f()") }, "f"],

  // ======== D248 ========
  // 维度 1：本地
  ["B01_proj_nonview_mut_hs_ok", "D248-1 本地（精度）type Item: NonView，mut out: T.Item 实例化 i64，宿主含视图字段", "-", { "case.jn": "module case\n" + D8 + "pub trait Gn {\n  type Item: NonView\n  fn gn(self) -> Self.Item\n}\nimpl Gn for HS {\n  type Item = i64\n  fn gn(self) -> i64 { return self.n }\n}\nfn put<T: Gn>(t: T, mut out: T.Item) -> void { out = t.gn() }\n" + OKBUF("var n: i64 = 0\n  put(HS { s: buf.as_str(), n: 3 }, mut n)", "n") }, "ok"],
  ["B02_ret_hs_i64_ok", "D248-1 本地（精度）via_gt(HS{s:视图,n}) 实例化 i64 后改源", "-", { "case.jn": "module case\n" + D8 + "fn via_gt<T: Gt>(t: T) -> T.Item { return t.get() }\n" + OKBUF("val n: i64 = via_gt(HS { s: buf.as_str(), n: 3 })", "n") }, "ok"],
  ["B03_ret_holder_into_struct", "D248-1 本地 via_gt 结果装进结构体字段后改源", "E0207,E0202", { "case.jn": "module case\n" + D8 + "fn via_gt<T: Gt>(t: T) -> T.Item { return t.get() }\n" + MUTBUF("val w: Holder = Holder { s: via_gt(Holder { s: buf.as_str() }) }", "w.s.len()") }, "f"],
  ["B04_ret_holder_nested_call", "D248-1 本地 嵌套 id(via_gt(...))", "E0207,E0202", { "case.jn": "module case\n" + D8 + "fn via_gt<T: Gt>(t: T) -> T.Item { return t.get() }\nfn id_s(s: str) -> str { return s }\n" + MUTBUF("val v: str = id_s(via_gt(Holder { s: buf.as_str() }))", "v.len()") }, "f"],
  ["B05_two_level_generic", "D248-1 本地 两层泛型转发 outer<T: Gt> -> T.Item 调 via_gt", "E0207,E0202", { "case.jn": "module case\n" + D8 + "fn via_gt<T: Gt>(t: T) -> T.Item { return t.get() }\nfn outer<U: Gt>(u: U) -> U.Item { return via_gt(u) }\n" + MUTBUF("val v: str = outer(Holder { s: buf.as_str() })", "v.len()") }, "f"],
  ["B06_two_level_i64_ok", "D248-1 本地（精度）两层泛型转发实例化 i64", "-", { "case.jn": "module case\n" + D8 + "fn via_gt<T: Gt>(t: T) -> T.Item { return t.get() }\nfn outer<U: Gt>(u: U) -> U.Item { return via_gt(u) }\n" + OKBUF("val n: i64 = outer(HS { s: buf.as_str(), n: 2 })", "n") }, "ok"],
  ["B07_paren_alias_proj", "D248-1 本地 类型别名 HA = Holder + 括号实参", "E0207,E0202", { "case.jn": "module case\n" + D8 + "type HA = Holder\nfn via_gt<T: Gt>(t: T) -> T.Item { return t.get() }\n" + MUTBUF("val v: str = via_gt((HA { s: buf.as_str() }))", "v.len()") }, "f"],
  ["B08_concrete_proj_alias", "D248-1 本地 type HI = Holder.Item 作自由函数返回类型", "E0202", { "case.jn": "module case\n" + D8 + "type HI = Holder.Item\nfn fr(h: Holder) -> HI { return h.s }\nfn f() -> i64 {\n  var buf: String = String.from_str(\"hello\")\n  val h: Holder = Holder { s: buf.as_str() }\n  val v: str = fr(h)\n  buf = String.from_str(\"x\")\n  return v.len()\n}\n" }, "f"],
  ["B09_self_item_default_body_ret", "D248-1 本地 trait 默认体 -> Self.Item 经静态 viaDefault 临时接收者", "E0207,E0202", { "case.jn": "module case\npub struct Holder { pub s: str }\npub trait Gt {\n  type Item\n  fn get(self) -> Self.Item\n  fn get2(self) -> Self.Item { return self.get() }\n}\nimpl Gt for Holder {\n  type Item = str\n  fn get(self) -> str { return self.s }\n}\n" + MUTBUF("val v: str = (Holder { s: buf.as_str() }).get2()", "v.len()") }, "f"],
  // 维度 2：成员导入 / 重命名
  ["B10_member_import_via_gt", "D248-2 成员导入 via_gt、Holder", "E0207,E0202", { "Tapestry.toml": TOML, "dep.jn": DEP8_JN, "case.jn": "module case\nimport case.dep.{via_gt, Holder}\n" + MUTBUF("val v: str = via_gt(Holder { s: buf.as_str() })", "v.len()") }, "f"],
  ["B11_member_import_trait", "D248-2 成员导入 {Gt}，本地泛型 T: Gt -> T.Item", "E0207,E0202", { "Tapestry.toml": TOML, "dep.jn": DEP8_JN, "case.jn": "module case\nimport case.dep.{Gt, Holder}\nfn mine<T: Gt>(t: T) -> T.Item { return t.get() }\n" + MUTBUF("val v: str = mine(Holder { s: buf.as_str() })", "v.len()") }, "f"],
  ["B12_member_import_i64_ok", "D248-2 成员导入（精度）实例化 HS -> i64", "-", { "Tapestry.toml": TOML, "dep.jn": DEP8_JN, "case.jn": "module case\nimport case.dep.{via_gt, HS}\n" + OKBUF("val n: i64 = via_gt(HS { s: buf.as_str(), n: 5 })", "n") }, "ok"],
  // 维度 3：模块限定
  ["B13_qualified_bound", "D248-3 模块限定 T: dep.Gt -> T.Item", "E0207,E0202", { "Tapestry.toml": TOML, "dep.jn": DEP8_JN, "case.jn": "module case\nimport case.dep\nfn mine<T: dep.Gt>(t: T) -> T.Item { return t.get() }\n" + MUTBUF("val v: str = mine(dep.Holder { s: buf.as_str() })", "v.len()") }, "f"],
  ["B14_qualified_concrete_proj", "D248-3 模块限定具体投影 -> dep.Holder.Item", "E0202", { "Tapestry.toml": TOML, "dep.jn": DEP8_JN, "case.jn": "module case\nimport case.dep\nfn fr(h: dep.Holder) -> dep.Holder.Item { return h.get() }\nfn f() -> i64 {\n  var buf: String = String.from_str(\"hello\")\n  val h: dep.Holder = dep.Holder { s: buf.as_str() }\n  val v: str = fr(h)\n  buf = String.from_str(\"x\")\n  return v.len()\n}\n" }, "f"],
  ["B15_qualified_concrete_i64_ok", "D248-3 模块限定具体投影（精度）-> dep.Own.Item", "-", { "Tapestry.toml": TOML, "dep.jn": DEP8_JN, "case.jn": "module case\nimport case.dep\nfn fr(h: dep.HS) -> dep.HS.Item { return h.get() }\n" + OKBUF("val n: i64 = fr(dep.HS { s: buf.as_str(), n: 4 })", "n") }, "ok"],
  // 维度 4：同名异源（成对同构）
  ["B16a_tp_shadows_struct_Own", "D248-4 同名：类型形参名 Own 遮蔽 struct Own（Item=i64）——按 E0316 遮蔽禁令在声明处拒（不进入投影误归一路径）", "E0316", { "case.jn": "module case\n" + D8 + "fn via<Own: Gt>(t: Own) -> Own.Item { return t.get() }\n" + MUTBUF("val v: str = via(Holder { s: buf.as_str() })", "v.len()") }, "f"],
  ["B16b_tp_renamed_T", "D248-4 改名对照：类型形参名 T", "E0207,E0202", { "case.jn": "module case\n" + D8 + "fn via<T: Gt>(t: T) -> T.Item { return t.get() }\n" + MUTBUF("val v: str = via(Holder { s: buf.as_str() })", "v.len()") }, "f"],
  ["B17a_struct_named_Item_ok", "D248-4 同名：同模块 struct Item（非视图）+ T.Item 实例化 i64", "-", { "case.jn": "module case\npub struct Item { pub n: i64 }\n" + D8 + "fn via<T: Gt>(t: T) -> T.Item { return t.get() }\n" + OKBUF("val n: i64 = via(HS { s: buf.as_str(), n: 1 })", "n") }, "ok"],
  ["B17b_struct_named_Item_bad", "D248-4 同名：同模块 struct Item（非视图）+ T.Item 实例化 str", "E0207,E0202", { "case.jn": "module case\npub struct Item { pub n: i64 }\n" + D8 + "fn via<T: Gt>(t: T) -> T.Item { return t.get() }\n" + MUTBUF("val v: str = via(Holder { s: buf.as_str() })", "v.len()") }, "f"],
  ["B18_local_named_t_outer", "D248-4 同名：调用方局部 t 与被调形参 t 同名，内层块写外层", "E0203,E0202", { "case.jn": "module case\n" + D8 + "fn via_gt<T: Gt>(t: T) -> T.Item { return t.get() }\nfn f() -> i64 {\n  var buf: String = String.from_str(\"hello\")\n  var v: str = \"\"\n  if true {\n    val t: Holder = Holder { s: buf.as_str() }\n    v = via_gt(t)\n  }\n  buf = String.from_str(\"x\")\n  return v.len()\n}\n" }, "f"],
  // 维度 5：配对 .jni / .jn
  ["B19_paired_dep_via_gt", "D248-5 配对 dep.jni/dep.jn：dep.via_gt(Holder) 后改源", "E0207,E0202", { "Tapestry.toml": TOML, "dep.jni": DEP8_JNI, "dep.jn": DEP8_JN, "case.jn": "module case\nimport case.dep\n" + MUTBUF("val v: str = dep.via_gt(dep.Holder { s: buf.as_str() })", "v.len()") }, "f"],
  ["B20_paired_dep_i64_ok", "D248-5 配对 dep.jni/dep.jn（精度）dep.via_gt(HS) -> i64", "-", { "Tapestry.toml": TOML, "dep.jni": DEP8_JNI, "dep.jn": DEP8_JN, "case.jn": "module case\nimport case.dep\n" + OKBUF("val n: i64 = dep.via_gt(dep.HS { s: buf.as_str(), n: 6 })", "n") }, "ok"],
  ["B21_paired_self_jni_proj", "D248-5 本模块配对 case.jni 声明 via_gt -> T.Item，case.jn 实现 + 调用", "E0207,E0202", { "case.jni": "```jenny_decl\nmodule case\n" + D8.replace(/fn get\(self\) -> (str|i64) \{ return self\.\w+ \}/g, "fn get(self) -> $1") + "pub fn via_gt<T: Gt>(t: T) -> T.Item\npub fn f() -> i64\n```\n", "case.jn": "module case\nimpl Gt for Holder {\n  type Item = str\n  fn get(self) -> str { return self.s }\n}\nimpl Gt for Own {\n  type Item = i64\n  fn get(self) -> i64 { return self.n }\n}\nimpl Gt for HS {\n  type Item = i64\n  fn get(self) -> i64 { return self.n }\n}\npub fn via_gt<T: Gt>(t: T) -> T.Item { return t.get() }\n" + MUTBUF("val v: str = via_gt(Holder { s: buf.as_str() })", "v.len()").replace("fn f()", "pub fn f()") }, "f"],
  // 对抗：复合投影
  ["B22_bx_proj_field", "D248 对抗 Bx<T.Item> 包装返回后取字段", "E0207,E0202", { "case.jn": "module case\n" + D8 + "pub struct Bx<V> { pub v: V }\nfn wrap<T: Gt>(t: T) -> Bx<T.Item> { return Bx { v: t.get() } }\n" + MUTBUF("val b: Bx<str> = wrap(Holder { s: buf.as_str() })", "b.v.len()") }, "f"],
  ["B23_bx_proj_i64_ok", "D248 对抗（精度）Bx<T.Item> 实例化 i64", "-", { "case.jn": "module case\n" + D8 + "pub struct Bx<V> { pub v: V }\nfn wrap<T: Gt>(t: T) -> Bx<T.Item> { return Bx { v: t.get() } }\n" + OKBUF("val b: Bx<i64> = wrap(HS { s: buf.as_str(), n: 9 })", "b.v") }, "ok"],
  // 对抗：本模块配对 .jni/.jn（impl 关联类型绑定在 .jni 与 .jn 各写一份，是配对模块的常规写法）
  ["B24_paired_self_via_gt_named_ok", "D248-5 本模块配对（近邻正例）具名宿主 via_gt(h) 同作用域使用", "-", { "case.jni": "```jenny_decl\nmodule case\npub struct Holder { pub s: str }\npub struct OwnedBuf { pub buf: String }\npub trait Gt {\n  type Item\n  fn get(self) -> Self.Item\n}\nimpl Gt for Holder {\n  type Item = str\n  fn get(self) -> str\n}\nimpl Gt for OwnedBuf {\n  type Item = str\n  fn get(self) -> str\n}\npub fn via_gt<T: Gt>(t: T) -> T.Item\npub fn ok() -> i64\npub fn f() -> i64\n```\n", "case.jn": "module case\nimpl Gt for Holder {\n  type Item = str\n  fn get(self) -> Self.Item { return self.s }\n}\nimpl Gt for OwnedBuf {\n  type Item = str\n  fn get(self) -> str { return self.buf.as_str() }\n}\npub fn via_gt<T: Gt>(t: T) -> T.Item { return t.get() }\n" + "pub fn ok() -> i64 {\n  val h: Holder = Holder { s: \"abc\" }\n  val v: str = via_gt(h)\n  return v.len()\n}\npub fn f() -> i64 { return 0 }\n" }, "ok"],
  ["B25_paired_self_owned_temp_bad", "D248-5 本模块配对 via_gt(OwnedBuf 临时值) 绑定 str", "E0207", { "case.jni": "```jenny_decl\nmodule case\npub struct Holder { pub s: str }\npub struct OwnedBuf { pub buf: String }\npub trait Gt {\n  type Item\n  fn get(self) -> Self.Item\n}\nimpl Gt for Holder {\n  type Item = str\n  fn get(self) -> str\n}\nimpl Gt for OwnedBuf {\n  type Item = str\n  fn get(self) -> str\n}\npub fn via_gt<T: Gt>(t: T) -> T.Item\npub fn ok() -> i64\npub fn f() -> i64\n```\n", "case.jn": "module case\nimpl Gt for Holder {\n  type Item = str\n  fn get(self) -> Self.Item { return self.s }\n}\nimpl Gt for OwnedBuf {\n  type Item = str\n  fn get(self) -> str { return self.buf.as_str() }\n}\npub fn via_gt<T: Gt>(t: T) -> T.Item { return t.get() }\n" + "pub fn f() -> i64 {\n  val v: str = via_gt(OwnedBuf { buf: String.from_str(\"abc\") })\n  return v.len()\n}\npub fn ok() -> i64 { return 0 }\n" }, "f"],
  // 对抗：宿主同时实现两个都带同名关联类型 Item 的 trait（调用点代换丢 trait 归属 → 歧义）
  ["B26_two_traits_same_assoc_ok", "D248 对抗（近邻正例）Holder 实现 Gt、Gn 都有 Item，via_gt(h) 绑 str", "-", { "case.jn": "module case\npub struct Holder { pub s: str }\npub struct OwnedBuf { pub buf: String }\npub trait Gt {\n  type Item\n  fn get(self) -> Self.Item\n}\npub trait Gn {\n  type Item\n  fn gn(self) -> Self.Item\n}\nimpl Gt for Holder {\n  type Item = str\n  fn get(self) -> str { return self.s }\n}\nimpl Gn for Holder {\n  type Item = i64\n  fn gn(self) -> i64 { return 1 }\n}\nimpl Gt for OwnedBuf {\n  type Item = str\n  fn get(self) -> str { return self.buf.as_str() }\n}\nimpl Gn for OwnedBuf {\n  type Item = str\n  fn gn(self) -> str { return \"k\" }\n}\nimpl OwnedBuf {\n  fn peek(self) -> i64 { return self.buf.len() }\n}\nfn via_gt<T: Gt>(t: T) -> T.Item { return t.get() }\n" + "fn ok() -> i64 {\n  val h: Holder = Holder { s: \"abc\" }\n  val v: str = via_gt(h)\n  return v.len()\n}\n" }, "ok"],
  ["B27_two_traits_type_confusion", "D248 对抗（类型健全）两 trait 同名 Item：via_gt(ob) 结果当 OwnedBuf 用", "E0345", { "case.jn": "module case\npub struct Holder { pub s: str }\npub struct OwnedBuf { pub buf: String }\npub trait Gt {\n  type Item\n  fn get(self) -> Self.Item\n}\npub trait Gn {\n  type Item\n  fn gn(self) -> Self.Item\n}\nimpl Gt for Holder {\n  type Item = str\n  fn get(self) -> str { return self.s }\n}\nimpl Gn for Holder {\n  type Item = i64\n  fn gn(self) -> i64 { return 1 }\n}\nimpl Gt for OwnedBuf {\n  type Item = str\n  fn get(self) -> str { return self.buf.as_str() }\n}\nimpl Gn for OwnedBuf {\n  type Item = str\n  fn gn(self) -> str { return \"k\" }\n}\nimpl OwnedBuf {\n  fn peek(self) -> i64 { return self.buf.len() }\n}\nfn via_gt<T: Gt>(t: T) -> T.Item { return t.get() }\n" + "fn f() -> i64 {\n  val ob: OwnedBuf = OwnedBuf { buf: String.from_str(\"abcdef\") }\n  val v: OwnedBuf = via_gt(ob)\n  return v.peek()\n}\n" }, "f"],
  ["B28_one_trait_type_confusion", "D248 对抗（类型健全对照）单 trait：via_gt(ob) 结果当 OwnedBuf 用", "E0345", { "case.jn": "module case\npub struct OwnedBuf { pub buf: String }\npub trait Gt {\n  type Item\n  fn get(self) -> Self.Item\n}\nimpl Gt for OwnedBuf {\n  type Item = str\n  fn get(self) -> str { return self.buf.as_str() }\n}\nimpl OwnedBuf {\n  fn peek(self) -> i64 { return self.buf.len() }\n}\nfn via_gt<T: Gt>(t: T) -> T.Item { return t.get() }\n" + "fn f() -> i64 {\n  val ob: OwnedBuf = OwnedBuf { buf: String.from_str(\"abcdef\") }\n  val v: OwnedBuf = via_gt(ob)\n  return v.peek()\n}\n" }, "f"],
];

const base = mkdtempSync(join(tmpdir(), "d247_d248_accept_"));
let ok = 0, n = 0;
try {
  for (const [id, dim, expect, files, runFn, flags = [], entry = "case.jn"] of probes) {
    if (only !== undefined && !id.startsWith(only)) continue;
    n++;
    const dir = join(base, id);
    mkdirSync(dir, { recursive: true });
    if (files["Tapestry.toml"] === undefined) writeFileSync(join(dir, "Tapestry.toml"), TOML);
    for (const [name, src] of Object.entries(files)) writeFileSync(join(dir, name), src);
    const r = spawnSync(process.execPath, [jenny, "check", entry, ...flags], { cwd: dir, encoding: "utf8" });
    const codes = [...new Set([...(r.stdout + r.stderr).matchAll(/\[(E\d{4})[A-Z0-9_]*\]/g)].map((m) => m[1]))].sort();
    const got = codes.join(",") || "-";
    const want = expect.split(",").sort().join(",");
    const pass = got === want;
    if (pass) ok++;
    let line = `${pass ? "OK  " : "DIFF"} ${id.padEnd(34)} [${dim}] 期望 ${expect} | check exit=${r.status} ${got}`;
    if (runFn !== null) {
      const u = spawnSync(process.execPath, [jenny, "run", entry, "--unchecked", "--fn", runFn, ...flags], { cwd: dir, encoding: "utf8" });
      const out = (u.stdout + u.stderr).trim().split("\n").slice(-1)[0] ?? "";
      line += ` | run --unchecked --fn ${runFn}: exit=${u.status} ${/UAF/.test(u.stdout + u.stderr) ? "UAF" : out.slice(0, 60)}`;
    }
    if (!pass && verbose) line += "\n" + (r.stdout + r.stderr);
    console.log(line);
  }
  console.log(`合计 ${ok}/${n} 与期望一致`);
} finally {
  rmSync(base, { recursive: true, force: true });
}
