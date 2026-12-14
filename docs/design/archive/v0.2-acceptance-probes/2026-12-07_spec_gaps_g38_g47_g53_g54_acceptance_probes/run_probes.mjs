// T-20261207-spec-gaps-g38-g47-g53-g54 独立验收五维留出探针（claude-acceptance，2026-12-07，验收对象 cd84e9f8 / 实现 5cc386f1）
// 期望值按现行规范与 2026-12-07 用户裁定（G-53 arena str 调 get_mut 一律 E0323）设定；验收时 MISS 4 格：B06/B60/B61（左侧字面量漏报 E0345）与 C28（arena str 位置调用前缀仍报 E0324），均为退回返工项
// 用法：node run_probes.mjs <副本根目录> [--only=<前缀>]
// 每个探针写进 os.tmpdir() 临时目录，跑 jenny check <entry> 取诊断码（按出现次数计，检查无叠报）；带 runFn 的再跑 jenny run。
// expect 写法："-" 零诊断；"E0511" 恰好 1 条 E0511 且无其他码；"E0511*2" 恰好 2 条；"OBS" 只记录不计分。
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
const args = process.argv.slice(2);
const root = resolve(args[0]);
const only = args.find((a) => a.startsWith("--only="))?.slice(7);
const jenny = join(root, "compiler/src/jenny.ts");
const TOML = '[package]\nname = "case"\nversion = "0.1.0"\n';
const J = (decl, test = null) => "```jenny_decl\n" + decl + "```\n" + (test === null ? "" : "\n```jenny_test\n" + test + "```\n");
const P = [];
const add = (id, desc, expect, files, entry = "case.jn", run = null) => P.push({ id, desc, expect, files, entry, run });

// ======================= G-38：impl 写 trait 未声明的关联类型绑定 =======================
const GT = "trait Gt {\n  type Item\n  fn get(self) -> Self.Item\n}\n";
// 维度 1 本地
add("A01_generic_impl_extra", "泛型 impl<T> Gt for Bx<T> 多写 type Extra = T", "E0511",
  { "case.jn": "struct Bx<T: TrivialCopy> { v: T }\n" + GT + "impl<T: TrivialCopy> Gt for Bx<T> {\n  type Item = T\n  type Extra = T\n  fn get(self) -> T { return self.v }\n}\n" });
add("A02_two_extras", "同一 impl 多写两条未声明绑定 → 各报一次", "E0511*2",
  { "case.jn": "struct H { v: i64 }\n" + GT + "impl Gt for H {\n  type Item = i64\n  type X1 = bool\n  type X2 = str\n  fn get(self) -> i64 { return self.v }\n}\n" });
add("A03_two_assoc_ok", "trait 声明两个关联类型且都绑定 → 零诊断并可执行", "-",
  { "case.jn": "struct H { v: i64 }\ntrait Two {\n  type A\n  type B\n  fn a(self) -> Self.A\n  fn b(self) -> Self.B\n}\nimpl Two for H {\n  type A = i64\n  type B = bool\n  fn a(self) -> i64 { return self.v }\n  fn b(self) -> bool { return true }\n}\nfn main() -> i64 {\n  val h: H = H { v: 7 }\n  if h.b() { return h.a() }\n  return 0\n}\n" }, "case.jn", "main");
add("A04_builtin_trait_extra", "为本包类型实现内建 trait Eq 时多写 type Extra", "E0511",
  { "case.jn": "struct H { v: i64 }\nimpl Eq for H {\n  type Extra = i64\n  fn eq(self, other: H) -> bool { return self.v == other.v }\n}\n" });
add("A05_builtin_trait_ok", "对照：impl Eq for H 不写额外绑定 → 零诊断", "-",
  { "case.jn": "struct H { v: i64 }\nimpl Eq for H {\n  fn eq(self, other: H) -> bool { return self.v == other.v }\n}\n" });
add("A06_generic_trait_extra", "泛型 trait Gk<K> 的 impl 多写 type Extra（第二条 E0511 为既有 D223 泛型 trait 签名误拒，见 A06b）", "E0511*2",
  { "case.jn": "struct H { v: i64 }\ntrait Gk<K> {\n  type Item\n  fn n(self, k: K) -> Self.Item\n}\nimpl Gk<i64> for H {\n  type Item = i64\n  type Extra = i64\n  fn n(self, k: i64) -> i64 { return k }\n}\n" });
// 维度 2 成员导入与重命名
const TMOD = { "Tapestry.toml": TOML, "t.jni": J("module case.t\npub trait Gt {\n  type Item\n  fn get(self) -> Self.Item\n}\n"), "t.jn": "module case.t\n" };
add("A07_member_import_extra", "import case.t.{Gt}；配对 .jni/.jn 的 impl 都多写 Extra（两文件各报一次）", "E0511*2",
  { ...TMOD, "case.jni": J("module case\nimport case.t.{Gt}\npub struct H { pub v: i64 }\nimpl Gt for H {\n  type Item = i64\n  type Extra = bool\n  fn get(self) -> Self.Item\n}\n"),
    "case.jn": "module case\nimport case.t.{Gt}\nimpl Gt for H {\n  type Item = i64\n  type Extra = bool\n  fn get(self) -> i64 { return self.v }\n}\n" }, "case.jni");
// 维度 3 模块限定
add("A09_qualified_trait_extra", "import case.t；impl t.Gt for H 多写 Extra（两文件各报一次）", "E0511*2",
  { ...TMOD, "case.jni": J("module case\nimport case.t\npub struct H { pub v: i64 }\nimpl t.Gt for H {\n  type Item = i64\n  type Extra = bool\n  fn get(self) -> Self.Item\n}\n"),
    "case.jn": "module case\nimport case.t\nimpl t.Gt for H {\n  type Item = i64\n  type Extra = bool\n  fn get(self) -> i64 { return self.v }\n}\n" }, "case.jni");
add("A10_qualified_trait_ok", "对照：impl t.Gt for H 只绑 Item → 零诊断", "-",
  { ...TMOD, "case.jni": J("module case\nimport case.t\npub struct H { pub v: i64 }\nimpl t.Gt for H {\n  type Item = i64\n  fn get(self) -> Self.Item\n}\n"),
    "case.jn": "module case\nimport case.t\nimpl t.Gt for H {\n  type Item = i64\n  fn get(self) -> i64 { return self.v }\n}\n" }, "case.jni");
// 维度 4 同名异源与遮蔽
add("A11_extra_named_like_struct", "额外绑定名与本模块结构体同名（type H = i64）→ 仍报 E0511", "E0511",
  { "case.jn": "struct H { v: i64 }\n" + GT + "impl Gt for H {\n  type Item = i64\n  type H = i64\n  fn get(self) -> i64 { return self.v }\n}\n" });
add("A12_extra_named_like_method", "额外绑定名与 trait 方法同名（type get = i64）→ 仍报 E0511", "E0511",
  { "case.jn": "struct H { v: i64 }\n" + GT + "impl Gt for H {\n  type Item = i64\n  type get = i64\n  fn get(self) -> i64 { return self.v }\n}\n" });
add("A13_impl_param_named_Item_ok", "impl 形参名与关联类型同名 impl<Item> ... { type Item = Item } → 零诊断（不按名字误杀）", "-",
  { "case.jn": "struct Bx<T: TrivialCopy> { v: T }\n" + GT + "impl<Item: TrivialCopy> Gt for Bx<Item> {\n  type Item = Item\n  fn get(self) -> Item { return self.v }\n}\n" });
add("A14_other_trait_assoc_name", "两个 trait：Gt 声明 Item，Ot 未声明；impl Ot for H 写 type Item → E0511（不跨 trait 串名）", "E0511",
  { "case.jn": "struct H { v: i64 }\n" + GT + "trait Ot {\n  fn o(self) -> i64\n}\nimpl Gt for H {\n  type Item = i64\n  fn get(self) -> i64 { return self.v }\n}\nimpl Ot for H {\n  type Item = i64\n  fn o(self) -> i64 { return 1 }\n}\n" });
// 维度 5 配对边界
add("A15_jni_only_extra", "只有 .jni 的 impl 多写 Extra，.jn 不写", "E0511",
  { "case.jni": J("module case\npub struct H { pub v: i64 }\npub trait Gt {\n  type Item\n  fn get(self) -> Self.Item\n}\nimpl Gt for H {\n  type Item = i64\n  type Extra = bool\n  fn get(self) -> Self.Item\n}\n"),
    "case.jn": "module case\nimpl Gt for H {\n  type Item = i64\n  fn get(self) -> i64 { return self.v }\n}\n" }, "case.jni");
add("A16_jn_only_extra", "只有 .jn 的 impl 多写 Extra（D258 X02 同构），.jni 不写", "E0511",
  { "case.jni": J("module case\npub struct H { pub v: i64 }\npub trait Gt {\n  type Item\n  fn get(self) -> Self.Item\n}\nimpl Gt for H {\n  type Item = i64\n  fn get(self) -> Self.Item\n}\n"),
    "case.jn": "module case\nimpl Gt for H {\n  type Item = i64\n  type Extra = bool\n  fn get(self) -> i64 { return self.v }\n}\n" }, "case.jni");
add("A17_delegate_with_extra", "delegate Gt to self.inner 的同时 impl 块多写 Extra（delegate 仍在 E0109 门禁内）", "E0109,E0511",
  { "case.jn": "struct In { v: i64 }\nstruct H { inner: In }\n" + GT + "impl Gt for In {\n  type Item = i64\n  fn get(self) -> i64 { return self.v }\n}\nimpl Gt for H {\n  type Extra = i64\n  delegate Gt to self.inner\n}\n" });

// ======================= G-47：.jni jenny_test 单行断言 => err(...) 静态校验 =======================
const DECL = "module case\npub error MyErr { Bad, Other }\npub error OtherErr { X }\npub struct NotErr { pub x: i64 }\npub enum Color { Red }\npub type MyErrAlias = MyErr\npub type A2 = MyErrAlias\npub type NA = NotErr\npub fn fail_one() -> i64 ! MyErr\npub fn fail_void() -> void ! MyErr\npub fn fail_any() -> i64!\npub fn fail_union(f: bool) -> i64 ! (MyErr | ArenaError)\npub fn fail_ua(f: bool) -> i64 ! (MyErr | AnyError)\npub fn ok_only() -> i64\npub fn gen<T: NonView>(x: T) -> T ! MyErr\n";
const IMPL = "module case\npub fn fail_one() -> i64 ! MyErr { raise MyErr.Bad }\npub fn fail_void() -> void ! MyErr { raise MyErr.Other }\npub fn fail_any() -> i64! { raise OtherErr.X }\npub fn fail_union(f: bool) -> i64 ! (MyErr | ArenaError) {\n  if f { raise MyErr.Bad }\n  raise ArenaError.Invalid\n}\npub fn fail_ua(f: bool) -> i64 ! (MyErr | AnyError) {\n  if f { raise MyErr.Bad }\n  raise OtherErr.X\n}\npub fn ok_only() -> i64 { return 1 }\npub fn gen<T: NonView>(x: T) -> T ! MyErr { raise MyErr.Bad }\n";
const t47 = (id, desc, expect, line, run = null) => add(id, desc, expect, { "case.jni": J(DECL, line + "\n"), "case.jn": IMPL }, "case.jni", run);
t47("B01_anyerror_variant", "fail_any() => err(AnyError.X)", "E0339", "fail_any() => err(AnyError.X)");
t47("B02_anyerror_on_single", "fail_one() => err(AnyError)（单错误域不含 AnyError，规范第 3 条按声明身份 → E0345）", "E0345", "fail_one() => err(AnyError)");
t47("B03_enum_operand", "fail_one() => err(Color.Red)（普通 enum 非错误类型）→ 只报 E0345 不叠 E0339", "E0345", "fail_one() => err(Color.Red)");
t47("B04_struct_alias_operand", "fail_one() => err(NA)（别名展开到 struct）", "E0345", "fail_one() => err(NA)");
t47("B05_scalar_operand", "fail_one() => err(i64)", "E0345", "fail_one() => err(i64)");
t47("B06_left_literal", "5 => err(MyErr)（左侧非可失败）", "E0345", "5 => err(MyErr)");
t47("B07_void_bang_ok", "fail_void() => err(MyErr.Other) → 零诊断且 run pass", "-", "fail_void() => err(MyErr.Other)", "pass");
t47("B08_alias_chain_ok", "fail_one() => err(A2.Bad)（二级别名）→ 零诊断且 run pass", "-", "fail_one() => err(A2.Bad)", "pass");
t47("B09_alias_chain_novariant", "fail_one() => err(A2.Nope)", "E0339", "fail_one() => err(A2.Nope)");
t47("B10_alias_extra_seg", "fail_one() => err(MyErrAlias.Bad.Extra)", "E0339", "fail_one() => err(MyErrAlias.Bad.Extra)");
t47("B11_union_out_of_domain", "fail_union(true) => err(OtherErr.X)", "E0345", "fail_union(true) => err(OtherErr.X)");
t47("B12_union_builtin_novariant", "fail_union(false) => err(ArenaError.Nope)", "E0339", "fail_union(false) => err(ArenaError.Nope)");
t47("B13_union_with_any_ok", "fail_ua(false) => err(OtherErr.X)（联合含 AnyError 放行）→ 零诊断且 run pass", "-", "fail_ua(false) => err(OtherErr.X)", "pass");
t47("B14_any_ok", "fail_any() => err(OtherErr.X)（T! 放行任意错误）→ 零诊断且 run pass", "-", "fail_any() => err(OtherErr.X)", "pass");
t47("B15_generic_novariant", "gen(1) => err(MyErr.Nope)（泛型调用左侧）", "E0339", "gen(1) => err(MyErr.Nope)");
t47("B16_generic_out_of_domain", "gen(1) => err(ArenaError)", "E0345", "gen(1) => err(ArenaError)");
t47("B17_generic_ok", "gen(1) => err(MyErr.Bad) → 零诊断且 run pass", "-", "gen(1) => err(MyErr.Bad)", "pass");
t47("B18_value_assert_untouched", "ok_only() => 1（值断言路径不受影响）→ 零诊断且 run pass", "-", "ok_only() => 1", "pass");
t47("B19_undeclared_no_cascade", "fail_one() => err(Nope)（未声明名只报 E0347 一条）", "E0347", "fail_one() => err(Nope)");
t47("B20_three_bad_lines", "三条非法断言各报一次：E0339 + E0345 + E0339", "E0339*2,E0345", "fail_one() => err(MyErr.Nope)\nfail_one() => err(OtherErr)\nfail_union(true) => err(MyErr.Bad.X)");
t47("B21_err_struct_variantlike", "fail_one() => err(NotErr.x)（struct 字段名冒充变体）→ E0345", "E0345", "fail_one() => err(NotErr.x)");
t47("B22_left_nullable", "ok_only() => err(MyErr)（左侧 i64 非可失败）", "E0345", "ok_only() => err(MyErr)");
// 维度 2/3 跨模块：成员导入、重命名、模块限定
const SUB = { "Tapestry.toml": TOML, "sub.jni": J("module case.sub\npub error SubErr { Oops, Other }\npub struct SubS { pub x: i64 }\npub fn boom() -> i64 ! SubErr\n"), "sub.jn": "module case.sub\npub fn boom() -> i64 ! SubErr { raise SubErr.Oops }\n" };
const xm = (id, desc, expect, imp, subE, boomCall, line, run = null) => add(id, desc, expect, { ...SUB,
  "case.jni": J("module case\n" + imp + "\npub error MyErr { Bad }\npub fn call_sub() -> i64 ! " + subE + "\npub fn mine() -> i64 ! MyErr\n", line + "\n"),
  "case.jn": "module case\n" + imp + "\npub fn call_sub() -> i64 ! " + subE + " { return " + boomCall + " }\npub fn mine() -> i64 ! MyErr { raise MyErr.Bad }\n" }, "case.jni", run);
const qual = (id, desc, expect, line, run = null) => xm(id, desc, expect, "import case.sub", "sub.SubErr", "sub.boom()", line, run);
const mem = (id, desc, expect, line, run = null) => xm(id, desc, expect, "import case.sub.{SubErr, boom}", "SubErr", "boom()", line, run);
const ali = (id, desc, expect, line, run = null) => add(id, desc, expect, { ...SUB,
  "case.jni": J("module case\nimport case.sub\npub type SE = sub.SubErr\npub error MyErr { Bad }\npub fn call_sub() -> i64 ! sub.SubErr\npub fn mine() -> i64 ! MyErr\n", line + "\n"),
  "case.jn": "module case\nimport case.sub\npub fn call_sub() -> i64 ! sub.SubErr { return sub.boom() }\npub fn mine() -> i64 ! MyErr { raise MyErr.Bad }\n" }, "case.jni", run);
qual("B30_qual_ok", "限定 call_sub() => err(sub.SubErr.Oops) → 零诊断且 run pass", "-", "call_sub() => err(sub.SubErr.Oops)", "pass");
qual("B31_qual_novariant", "限定 err(sub.SubErr.Nope)", "E0339", "call_sub() => err(sub.SubErr.Nope)");
qual("B32_qual_extra_seg", "限定 err(sub.SubErr.Oops.Extra)", "E0339", "call_sub() => err(sub.SubErr.Oops.Extra)");
qual("B33_qual_struct", "限定 err(sub.SubS)（struct）", "E0345", "call_sub() => err(sub.SubS)");
qual("B34_qual_out_of_domain", "mine() => err(sub.SubErr)（目标不在 MyErr 域）", "E0345", "mine() => err(sub.SubErr)");
qual("B35_qual_undeclared", "限定 err(sub.Nope)", "E0347", "call_sub() => err(sub.Nope)");
mem("B36_member_ok", "成员导入 {SubErr} err(SubErr.Oops) → 零诊断且 run pass", "-", "call_sub() => err(SubErr.Oops)", "pass");
mem("B37_member_novariant", "成员导入 {SubErr} err(SubErr.Nope)", "E0339", "call_sub() => err(SubErr.Nope)");
mem("B37b_member_out_of_domain", "成员导入 {SubErr} mine() => err(SubErr.Oops)", "E0345", "mine() => err(SubErr.Oops)");
ali("B38_alias_ok", "跨模块类型别名 type SE = sub.SubErr；err(SE.Oops) → 零诊断且 run pass", "-", "call_sub() => err(SE.Oops)", "pass");
ali("B39_alias_novariant", "跨模块别名 err(SE.Nope)", "E0339", "call_sub() => err(SE.Nope)");
ali("B40_alias_out_of_domain", "跨模块别名 mine() => err(SE)", "E0345", "mine() => err(SE)");
// 维度 4 同名异源：错误类型名与另一错误的变体同名（成对）
const SH = (id, errName, expect, line, run) => add(id, "错误类型 " + errName + " 与 MyErr 的变体同名/不同名成对：" + line, expect,
  { "case.jni": J("module case\npub error MyErr { Bad }\npub error " + errName + " { X }\npub fn fail_one() -> i64 ! MyErr\n", line + "\n"), "case.jn": "module case\npub fn fail_one() -> i64 ! MyErr { raise MyErr.Bad }\n" }, "case.jni", run);
SH("B50_shadow_variant_name_ok", "Bad", "-", "fail_one() => err(MyErr.Bad)", "pass");
SH("B51_shadow_variant_name_ood", "Bad", "E0345", "fail_one() => err(Bad.X)");
SH("B52_rename_ood", "Bad2", "E0345", "fail_one() => err(Bad2.X)");
SH("B53_shadow_bad_variant", "Bad", "E0339", "fail_one() => err(Bad.Y)");

// ======================= G-53：Arena / 句柄位置调用左值诊断码 =======================
const N = "struct Node { x: i64 }\nimpl Node {\n  fn bump(mut self) -> void { self.x = self.x + 1 }\n}\n";
add("C01_ro_arena_get", "只读 arena Node：p.get()?.x = 1", "E0324", { "case.jn": N + "fn bad(p: arena Node) -> void ! ArenaError {\n  p.get()?.x = 1\n}\n" });
add("C02_mut_slice_get_index", "arena(mut) []i64：p.get()?[0] = 1", "E0324", { "case.jn": "fn bad(p: arena(mut) []i64) -> void ! ArenaError {\n  p.get()?[0] = 1\n}\n" });
add("C03_get_mut_self_call", "arena(mut) Node：p.get()?.bump()（mut self 接收者，R11 §4.2 第 1 条 → E0106）", "E0106", { "case.jn": N + "fn bad(p: arena(mut) Node) -> void ! ArenaError {\n  p.get()?.bump()\n}\n" });
add("C04_ro_get_mut", "只读 arena Node：p.get_mut()?.x = 1", "E0324", { "case.jn": N + "fn bad(p: arena Node) -> void ! ArenaError {\n  p.get_mut()?.x = 1\n}\n" });
add("C05_ro_slice_get_mut", "只读 arena []i64：p.get_mut()?[0] = 1", "E0324", { "case.jn": "fn bad(p: arena []i64) -> void ! ArenaError {\n  p.get_mut()?[0] = 1\n}\n" });
add("C06_str_get_mut_value", "arena str：值位置 val m: mut []u8 = s.get_mut()?（裁定统一 E0323）", "E0323", { "case.jn": "fn bad(s: arena str) -> i64 ! ArenaError {\n  val m: mut []u8 = s.get_mut()?\n  return 0\n}\n" });
add("C07_unknown_method_place", "arena(mut) Node：p.foo()?.x = 1（不存在的方法）", "E0339", { "case.jn": N + "fn bad(p: arena(mut) Node) -> void ! ArenaError {\n  p.foo()?.x = 1\n}\n" });
add("C08_handle_get", "handle(own) Node：h.get()?.x = 1 → E0106（句柄侧）", "E0106", { "case.jn": N + "fn bad(h: handle(own) Node) -> void ! HandleError {\n  h.get()?.x = 1\n}\n" });
add("C09_mut_get_mut_ok", "对照：arena(mut) Node p.get_mut()?.x = 1 → 零诊断", "-", { "case.jn": N + "fn ok(p: arena(mut) Node) -> void ! ArenaError {\n  p.get_mut()?.x = 1\n}\n" });
add("C10_alias_ptr", "type AN = arena(mut) Node；p: AN 的 p.get()?.x = 1", "E0324", { "case.jn": N + "type AN = arena(mut) Node\nfn bad(p: AN) -> void ! ArenaError {\n  p.get()?.x = 1\n}\n" });
add("C11_field_ptr", "结构体字段 w.p.get()?.x = 1", "E0324", { "case.jn": N + "struct W { p: arena(mut) Node }\nfn bad(w: W) -> void ! ArenaError {\n  w.p.get()?.x = 1\n}\n" });
add("C12_get_opt_ro", "只读 arena Node：p.get_opt()?.x = 1", "E0339", { "case.jn": N + "fn bad(p: arena Node) -> void ! ArenaError {\n  p.get_opt()?.x = 1\n}\n" });
add("C13_weak_handle", "句柄 h.weak()?.x = 1 → E0348（未改，回归对照）", "E0348", { "case.jn": N + "fn bad(h: handle(own) Node) -> void ! HandleError {\n  h.weak()?.x = 1\n}\n" });

// ======================= G-54：固有 impl mut []T =======================
add("D01_generic_mut_slice_inherent", "impl<T> mut []T { } 泛型固有（解析错误级联两条）", "E0105*2", { "case.jn": "impl<T> mut []T {\n  pub fn n(self) -> i64 { return 0 }\n}\n" });
add("D02_slice_inherent", "impl []i64 {}（对照，解析错误级联两条）", "E0105*2", { "case.jn": "impl []i64 {\n  pub fn n(self) -> i64 { return 0 }\n}\n" });
add("D03_user_trait_for_mut_slice_ok", "本包 trait：impl Tr for mut []i64 合法", "-", { "case.jn": "trait Tr {\n  fn n(self) -> i64\n}\nimpl Tr for mut []i64 {\n  fn n(self) -> i64 { return self.len() }\n}\n" });
add("D04_alias_mut_slice_inherent", "type MS = mut []i64；impl MS { }（经别名绕文法，D396）", "OBS", { "case.jn": "type MS = mut []i64\nimpl MS {\n  pub fn n(self) -> i64 { return 0 }\n}\n" });

// ---- 追加：疑点细化 ----
t47("B60_left_bool_literal", "true => err(MyErr)（左侧 bool 字面量）", "E0345", "true => err(MyErr)");
t47("B61_left_str_literal", "\"s\" => err(MyErr)", "E0345", "\"s\" => err(MyErr)");
t47("B62_left_int_arith", "ok_only() + 1 => err(MyErr)", "E0345", "ok_only() + 1 => err(MyErr)");
t47("B63_left_int_literal_novariant", "5 => err(MyErr.Nope)（变体检查在左侧检查之前）", "E0339", "5 => err(MyErr.Nope)");
add("C20_ro_get_self_call", "只读 arena Node：p.get()?.bump()（R11 §4.2 → E0106）", "E0106", { "case.jn": N + "fn bad(p: arena Node) -> void ! ArenaError {\n  p.get()?.bump()\n}\n" });
add("C21_ro_get_mut_self_call", "只读 arena Node：p.get_mut()?.bump()", "E0324", { "case.jn": N + "fn bad(p: arena Node) -> void ! ArenaError {\n  p.get_mut()?.bump()\n}\n" });
add("C22_mut_get_mut_self_call_ok", "对照：arena(mut) Node：p.get_mut()?.bump() → 零诊断", "-", { "case.jn": N + "fn ok(p: arena(mut) Node) -> void ! ArenaError {\n  p.get_mut()?.bump()\n}\n" });
add("C23_str_get_mut_stmt", "arena str：表达式语句 s.get_mut()?（裁定统一 E0323）", "E0323", { "case.jn": "fn bad(s: arena str) -> void ! ArenaError {\n  s.get_mut()?\n}\n" });
add("C24_str_get_mut_arg", "arena str：实参 f(s.get_mut()?)（裁定统一 E0323）", "E0323", { "case.jn": "fn f(m: mut []u8) -> i64 { return m.len() }\nfn bad(s: arena str) -> i64 ! ArenaError {\n  return f(s.get_mut()?)\n}\n" });
add("C25_ro_slice_get_mut_value", "只读 arena []i64：值位置 val m: mut []i64 = p.get_mut()?", "E0324", { "case.jn": "fn bad(p: arena []i64) -> i64 ! ArenaError {\n  val m: mut []i64 = p.get_mut()?\n  return 0\n}\n" });
add("C26_ro_get_mut_value", "只读 arena Node：值位置 val n: Node = p.get_mut()?", "E0324", { "case.jn": N + "fn bad(p: arena Node) -> i64 ! ArenaError {\n  val n: Node = p.get_mut()?\n  return n.x\n}\n" });
add("C28_str_get_mut_place_prefix", "arena str：位置调用前缀 s.get_mut()?[0] = 65（裁定统一 E0323；验收时实报 E0324，同 E0324-N16）", "E0323", { "case.jn": "fn bad(s: arena str) -> void ! ArenaError {\n  s.get_mut()?[0] = 65\n}\n" });
add("C27_handle_get_self_call", "句柄：h.get()?.bump()（mut self）→ E0106", "E0106", { "case.jn": N + "fn bad(h: handle(own) Node) -> void ! HandleError {\n  h.get()?.bump()\n}\n" });
add("D05_alias_slice_inherent", "type S = []i64；impl S { }（D396）", "OBS", { "case.jn": "type S = []i64\nimpl S {\n  fn n(self) -> i64 { return 0 }\n}\n" });
add("D06_alias_i64_inherent", "type I = i64；impl I { }（D396）", "OBS", { "case.jn": "type I = i64\nimpl I {\n  fn n(self) -> i64 { return 0 }\n}\n" });
add("D07_alias_str_inherent", "type Sx = str；impl Sx { }（D396）", "OBS", { "case.jn": "type Sx = str\nimpl Sx {\n  fn n(self) -> i64 { return 0 }\n}\n" });
add("D08_alias_vec_inherent", "type V = Vec<i64>；impl V { }（对照：内建名义类型）（D396）", "OBS", { "case.jn": "type V = Vec<i64>\nimpl V {\n  fn n(self) -> i64 { return 0 }\n}\n" });
add("D09_alias_mut_slice_use", "type MS = mut []i64；impl MS { fn n } 后调用 m.n()（D396）", "OBS", { "case.jn": "type MS = mut []i64\nimpl MS {\n  fn n(self) -> i64 { return self.len() }\n}\nfn main() -> i64 {\n  val v: Vec<i64> = Vec.new()\n  return 0\n}\n" });

add("A06b_generic_trait_no_extra", "A06 去掉 Extra：泛型 trait Gk<K> 方法返回 Self.Item（既有 D223，基线同样报）", "E0511",
  { "case.jn": "struct H { v: i64 }\ntrait Gk<K> {\n  type Item\n  fn n(self, k: K) -> Self.Item\n}\nimpl Gk<i64> for H {\n  type Item = i64\n  fn n(self, k: i64) -> i64 { return k }\n}\n" });
add("D10_direct_vec_inherent", "impl Vec<i64> { }（直接写，对照 D08）", "E0513", { "case.jn": "impl Vec<i64> {\n  fn n(self) -> i64 { return 0 }\n}\n" });
add("D11_alias_vec_inherent_call", "type V = Vec<i64>；impl V { fn n } 并调用 v.n()（D396）", "OBS", { "case.jn": "type V = Vec<i64>\nimpl V {\n  fn n(self) -> i64 { return 7 }\n}\nfn main() -> i64 {\n  val v: Vec<i64> = Vec.new()\n  return v.n()\n}\n" }, "case.jn", "main");
add("D12_alias_i64_inherent_call", "type I = i64；impl I { fn n } 并调用 x.n()（D396）", "OBS", { "case.jn": "type I = i64\nimpl I {\n  fn n(self) -> i64 { return self + 1 }\n}\nfn main() -> i64 {\n  val x: i64 = 6\n  return x.n()\n}\n" }, "case.jn", "main");
add("D13_user_struct_alias_impl_call", "type A = S；impl A { fn n } 并调用 s.n()（用户结构体别名同样 check 过、jrt illtyped，D396）", "OBS", { "case.jn": "struct S { v: i64 }\ntype A = S\nimpl A {\n  fn n(self) -> i64 { return self.v + 1 }\n}\nfn main() -> i64 {\n  val s: S = S { v: 6 }\n  return s.n()\n}\n" }, "case.jn", "main");
let pass = 0, fail = 0, obs = 0;
for (const p of P) {
  if (only && !p.id.startsWith(only)) continue;
  const dir = mkdtempSync(join(tmpdir(), "g38p-"));
  for (const [n, c] of Object.entries(p.files)) { mkdirSync(dirname(join(dir, n)), { recursive: true }); writeFileSync(join(dir, n), c); }
  const r = spawnSync("node", [jenny, "check", p.entry], { cwd: dir, encoding: "utf8" });
  const out = (r.stdout ?? "") + (r.stderr ?? "");
  const all = [...out.matchAll(/\b(E\d{4})_[A-Z_]+/g)].map((m) => m[1]);
  const cnt = {}; for (const c of all) cnt[c] = (cnt[c] ?? 0) + 1;
  const got = Object.keys(cnt).length ? Object.entries(cnt).sort().map(([c, n]) => n > 1 ? c + "*" + n : c).join(",") : (r.status === 0 ? "-" : "exit" + r.status);
  let runRes = "";
  let runOk = true;
  if (p.run) {
    const rr = spawnSync("node", [jenny, "run", p.entry, ...(p.run === "pass" ? [] : ["--fn", p.run])], { cwd: dir, encoding: "utf8" });
    const ro = (rr.stdout ?? "") + (rr.stderr ?? "");
    if (p.run === "pass") { runOk = rr.status === 0 && /\bpass\b/.test(ro) && !/\bfail\b/.test(ro); runRes = " run=" + rr.status + (runOk ? " pass" : " " + ro.trim().split("\n").slice(0, 3).join(" | ").slice(0, 200)); }
    else { runOk = rr.status === 0; runRes = " run=" + rr.status + " " + ro.trim().split("\n").slice(-1)[0]?.slice(0, 80); }
  }
  const want = p.expect.split(",").sort().join(",");
  let tag;
  if (p.expect === "OBS") { tag = "OBS "; obs++; }
  else { const ok = got === want && runOk; tag = ok ? "OK  " : "MISS"; ok ? pass++ : fail++; }
  console.log(tag + " " + p.id + " expect=" + p.expect + " got=" + got + runRes);
  if (tag !== "OK  " || process.env.V) console.log("     " + p.desc + "\n     " + out.split("\n").filter((l) => /E\d{4}/.test(l)).slice(0, 4).join("\n     "));
  rmSync(dir, { recursive: true, force: true });
}
console.log("符合 " + pass + " / 不符 " + fail + " / 观察 " + obs);
