// S2.3-1d 独立验收留出探针定义（claude-acceptance，2026-11-25）。
// expect 为期望诊断码集合（按 P-35 / 现行规范“落地后”口径），空数组表示零诊断。
// 维度标记：D1 本地、D2 成员导入/别名、D3 模块限定、D4 同名异源/局部遮蔽、D5 配对 .jni/.jn 与闭包/impl 等多入口。
const H = "module demo.local\n";
const NODE = "struct Node { kind: i64 }\n";
const DOC = "struct Doc { arena: BumpArena, root: arena Node }\n";
const AST = [
  "struct AstNode {",
  "  kind: i64",
  "  inferred: i64",
  "  opt: i64?",
  "  text: arena str",
  "  ro_children: arena []AstNode",
  "  children: arena(mut) []AstNode",
  "}",
  "impl AstNode {",
  "  fn score(self) -> i64 { return self.kind }",
  "  fn bump(mut self) -> void { self.inferred = self.inferred + 1 }",
  "  fn get(self, k: i64) -> i64 { return self.kind + k }",
  "}",
].join("\n") + "\n";
const L = (...xs) => H + xs.join("\n") + "\n";
const TOML_DEP = (deps) => "[package]\nname = \"demo\"\nversion = \"0.1.0\"\n\n[dependencies]\n" + deps.map((d) => `${d} = { path = "${d}" }`).join("\n") + "\n";

export const probes = {
  // ───────────── R4：E0322 局部溯源（允许漏报、不许误报） ─────────────
  H01_r4_pack_local_then_return: {
    // P-35 R4 第 3 条原文点名的豁免写法：val d = Document { arena: own a, root: r }; return d
    src: L(NODE + DOC, "fn mk() -> Doc {", "  var a: BumpArena = BumpArena.new(64)", "  val p: arena Node = new arena(a) Node { kind: 1 }", "  val d: Doc = Doc { arena: own a, root: p }", "  return d", "}"),
    expect: [],
  },
  H02_r4_pack_local_var_then_return: {
    src: L(NODE + DOC, "fn mk() -> Doc {", "  var a: BumpArena = BumpArena.new(64)", "  val p: arena Node = new arena(a) Node { kind: 1 }", "  var d: Doc = Doc { arena: own a, root: p }", "  return d", "}"),
    expect: [],
  },
  H03_r4_pack_local_then_own_return: {
    src: L(NODE + DOC, "fn mk() -> Doc {", "  var a: BumpArena = BumpArena.new(64)", "  val p: arena Node = new arena(a) Node { kind: 1 }", "  val d: Doc = Doc { arena: own a, root: p }", "  return own d", "}"),
    expect: [],
  },
  H04_r4_pack_local_then_store_param: {
    // 打包进局部 d 后整体存入外部 mut 形参（a 随 d 移出函数）
    src: L(NODE + DOC, "fn mk(mut out: Vec<Doc>) -> void {", "  var a: BumpArena = BumpArena.new(64)", "  val p: arena Node = new arena(a) Node { kind: 1 }", "  val d: Doc = Doc { arena: own a, root: p }", "  out.push(own d)", "}"),
    expect: [],
  },
  H05_r4_local_rebind_not_moved: {
    // val a2 = own a 仍在出口析构 → 应报 E0322
    src: L(NODE, "fn bad() -> arena Node {", "  var a: BumpArena = BumpArena.new(64)", "  val p: arena Node = new arena(a) Node { kind: 1 }", "  val a2: BumpArena = own a", "  return p", "}"),
    expect: ["E0322"],
  },
  H06_r4_alias_type_alloc_str: {
    // D2：BumpArena 类型别名 + alloc_str 直接产物返回
    src: L("type BA = BumpArena", "fn bad() -> arena str {", "  var a: BA = BumpArena.new(64)", "  return a.alloc_str(\"x\")", "}"),
    expect: ["E0322"],
  },
  H07_r4_alias_target_new: {
    src: L(NODE, "type RN = arena Node", "fn bad() -> RN {", "  var a: BumpArena = BumpArena.new(64)", "  val p: RN = new arena(a) Node { kind: 1 }", "  return p", "}"),
    expect: ["E0322"],
  },
  H08_r4_closure_escape: {
    src: L(NODE, "fn bad() -> fn() -> i64 {", "  var a: BumpArena = BumpArena.new(64)", "  val p: arena Node = new arena(a) Node { kind: 1 }", "  return fn[p]() -> i64 { return 1 }", "}"),
    expect: ["E0205"], // 捕获借用的闭包逃出先报 E0205（与基线一致），E0322 不叠报
  },
  H09_r4_store_param_field: {
    src: L(NODE, "struct Holder { root: arena Node }", "fn bad(mut out: Holder) -> void {", "  var a: BumpArena = BumpArena.new(64)", "  out.root = new arena(a) Node { kind: 1 }", "}"),
    expect: ["E0322"],
  },
  H10_r4_struct_literal_return: {
    src: L(NODE, "struct Holder { root: arena Node, n: i64 }", "fn bad() -> Holder {", "  var a: BumpArena = BumpArena.new(64)", "  val p: arena Node = new arena(a) Node { kind: 1 }", "  val h: Holder = Holder { root: p, n: 1 }", "  return h", "}"),
    expect: ["E0322"],
  },
  H11_r4_param_arena_no_report: {
    // D4：形参 a 与局部同名产物——形参不纳入来源
    src: L(NODE, "fn ok(a: BumpArena) -> arena Node {", "  val p: arena Node = new arena(a) Node { kind: 1 }", "  return p", "}"),
    expect: [],
  },
  H12_r4_direct_pack_return: {
    // 对照：直接 return Doc { arena: own a, root: p }（E0322-P2 同型）
    src: L(NODE + DOC, "fn mk() -> Doc {", "  var a: BumpArena = BumpArena.new(64)", "  val p: arena Node = new arena(a) Node { kind: 1 }", "  return Doc { arena: own a, root: p }", "}"),
    expect: [],
  },
  H13_r4_cross_pkg_doc_local_then_return: {
    // D3：跨包 pa.Doc 打包到局部再 return
    src: {
      "Tapestry.toml": TOML_DEP(["pa"]),
      "local.jn": "module demo.local\nimport pa\n\nfn mk() -> pa.Doc {\n  val a: BumpArena = BumpArena.new(64)\n  val r: arena pa.Node = new arena(a) pa.Node { v: 1 }\n  val d: pa.Doc = pa.Doc { arena: own a, root: r }\n  return d\n}\n",
      "pa/Tapestry.toml": "[package]\nname = \"pa\"\n",
      "pa/pkg.jni": "```jenny_decl\nmodule pa\n\npub struct Node {\n  pub v: i64\n}\n\npub struct Doc {\n  pub arena: BumpArena,\n  pub root: arena Node\n}\n```\n",
    },
    expect: [],
  },
  H14_r4_cross_pkg_escape: {
    src: {
      "Tapestry.toml": TOML_DEP(["pa"]),
      "local.jn": "module demo.local\nimport pa\n\nfn bad() -> arena pa.Node {\n  val a: BumpArena = BumpArena.new(64)\n  return new arena(a) pa.Node { v: 1 }\n}\n",
      "pa/Tapestry.toml": "[package]\nname = \"pa\"\n",
      "pa/pkg.jni": "```jenny_decl\nmodule pa\n\npub struct Node {\n  pub v: i64\n}\n```\n",
    },
    expect: ["E0322"],
  },
  H15_r4_safe_cannot_exempt_w0307: {
    src: L(NODE, "@safe(\"不能豁免 E0322\")", "fn bad() -> arena Node {", "  var a: BumpArena = BumpArena.new(64)", "  return new arena(a) Node { kind: 1 }", "}"),
    expect: ["E0322", "W0307"],
  },
  H16_r4_branch_return_local_doc: {
    // 分支尾表达式里打包移出
    src: L(NODE + DOC, "fn mk(c: bool) -> Doc {", "  var a: BumpArena = BumpArena.new(64)", "  val p: arena Node = new arena(a) Node { kind: 1 }", "  val d: Doc = Doc { arena: own a, root: p }", "  if c {", "    return d", "  }", "  return d", "}"),
    expect: [],
  },

  // ───────────── 返工复核新增：R1 修复后豁免不得过宽 ─────────────
  H17_rw_chain_pack_then_return: {
    // d 持 own a，w 持 own d，return w → a 传递移出，零诊断
    src: L(NODE + DOC, "struct W { doc: Doc }", "fn mk() -> W {", "  var a: BumpArena = BumpArena.new(64)", "  val p: arena Node = new arena(a) Node { kind: 1 }", "  val d: Doc = Doc { arena: own a, root: p }", "  val w: W = W { doc: own d }", "  return w", "}"),
    expect: [],
  },
  H18_rw_return_other_local: {
    // d 持 own a 但未移出；返回的是另一个局部指针 e → a 出口必然析构，仍应报 E0322
    src: L(NODE + DOC, "fn bad() -> arena Node {", "  var a: BumpArena = BumpArena.new(64)", "  val p: arena Node = new arena(a) Node { kind: 1 }", "  val d: Doc = Doc { arena: own a, root: p }", "  val e: arena Node = p", "  return e", "}"),
    expect: ["E0322"],
  },
  H19_rw_return_field_of_holder: {
    // 只返回 d.root，d 本身未移出：R4 传播封闭定义不含“从局部结构体取字段”，属允许漏报（首轮 da153049 同口径），运行期 L0 兜底
    src: L(NODE + DOC, "fn bad() -> arena Node {", "  var a: BumpArena = BumpArena.new(64)", "  val p: arena Node = new arena(a) Node { kind: 1 }", "  val d: Doc = Doc { arena: own a, root: p }", "  return d.root", "}"),
    expect: [],
  },
  H19b_rw_return_holder_field_direct_p: {
    // 返回 p（不是 d），d 未移出 → 仍应报 E0322
    src: L(NODE + DOC, "fn bad() -> arena Node {", "  var a: BumpArena = BumpArena.new(64)", "  val p: arena Node = new arena(a) Node { kind: 1 }", "  val d: Doc = Doc { arena: own a, root: p }", "  return p", "}"),
    expect: ["E0322"],
  },
  H19c_rw_closure_body_return_not_exempt: {
    // 闭包体内 return d 只从闭包返回，不能让外层 a 豁免；外层 return p 仍应报 E0322
    src: L(NODE + DOC, "fn bad() -> arena Node {", "  var a: BumpArena = BumpArena.new(64)", "  val p: arena Node = new arena(a) Node { kind: 1 }", "  val d: Doc = Doc { arena: own a, root: p }", "  val f: fn() -> i64 = fn[]() -> i64 { return 1 }", "  return p", "}"),
    expect: ["E0322"],
  },
  H19d_rw_cross_pkg_pack_store_param: {
    // D3：跨包 pa.Doc 打包到局部后 own 存入外部 Vec，零诊断
    src: {
      "Tapestry.toml": TOML_DEP(["pa"]),
      "local.jn": "module demo.local\nimport pa\n\nfn mk(mut out: Vec<pa.Doc>) -> void {\n  val a: BumpArena = BumpArena.new(64)\n  val r: arena pa.Node = new arena(a) pa.Node { v: 1 }\n  val d: pa.Doc = pa.Doc { arena: own a, root: r }\n  out.push(own d)\n}\n",
      "pa/Tapestry.toml": "[package]\nname = \"pa\"\n",
      "pa/pkg.jni": "```jenny_decl\nmodule pa\n\npub struct Node {\n  pub v: i64\n}\n\npub struct Doc {\n  pub arena: BumpArena,\n  pub root: arena Node\n}\n```\n",
    },
    expect: [],
  },
  H19e_rw_alias_doc_return: {
    // D2：Doc 类型别名 + 打包到局部再 return
    src: L(NODE + DOC, "type D2 = Doc", "fn mk() -> D2 {", "  var a: BumpArena = BumpArena.new(64)", "  val p: arena Node = new arena(a) Node { kind: 1 }", "  val d: D2 = Doc { arena: own a, root: p }", "  return d", "}"),
    expect: [],
  },

  // ───────────── R3：@safe 放行 E0329 与边界 ─────────────
  H20_safe_impl_method: {
    // D5：impl 方法上的函数级 @safe
    src: L(AST, "struct W { n: i64 }", "impl W {", "  @safe(\"调用方保证存活\")", "  fn f(self, p: arena AstNode) -> i64 { return p.kind + self.n }", "}"),
    expect: [],
  },
  H21_safe_jni_jn_impl_pair: {
    // D5：配对 .jni 声明 impl 方法，.jn 实现加 @safe
    src: {
      "case.jni": "```jenny_decl\nmodule case\n\npub struct Node {\n  pub kind: i64\n}\n\npub struct W {\n  pub n: i64\n}\n\nimpl W {\n  pub fn f(self, p: arena Node) -> i64\n}\n```\n",
      "case.jn": "module case\n\npub struct Node {\n  pub kind: i64\n}\n\npub struct W {\n  pub n: i64\n}\n\nimpl W {\n  @safe(\"调用方保证存活\")\n  pub fn f(self, p: arena Node) -> i64 {\n    return p.kind + self.n\n  }\n}\n",
    },
    entry: "case.jn",
    expect: [],
  },
  H22_no_safe_impl_method: {
    src: L(AST, "struct W { n: i64 }", "impl W {", "  fn f(self, p: arena AstNode) -> i64 { return p.kind + self.n }", "}"),
    expect: ["E0329"],
  },
  H23_safe_fn_nested_closure_in_capture_init: {
    // Q10：函数级 @safe 下，捕获初始化器里嵌套闭包体内的直访仍报 E0329
    src: L(NODE, "@safe(\"外层直访\")", "fn bad(p: arena Node) -> i64 {", "  val k: i64 = p.kind", "  val f: fn() -> i64 = fn[g = fn[p]() -> i64 { return p.kind }]() -> i64 { return g() }", "  return k + f()", "}"),
    expect: ["E0329"],
  },
  H24_safe_fn_capture_init_direct_ok: {
    // Q10：捕获初始化器在外层作用域求值，函数级 @safe 覆盖
    src: L(NODE, "@safe(\"外层直访\")", "fn ok(p: arena Node) -> i64 {", "  val f: fn() -> i64 = fn[k = p.kind]() -> i64 { return k }", "  return f()", "}"),
    expect: [],
  },
  H25_local_shadow_non_arena: {
    // D4：局部非 arena 变量 p 遮蔽 arena 形参名，@safe 下无直访 → W0307
    src: L(NODE, "@safe(\"无直访\")", "fn f(q: arena Node) -> i64 {", "  val p: Node = Node { kind: 1 }", "  return p.kind", "}"),
    expect: ["W0307"],
  },
  H26_local_shadow_non_arena_no_safe: {
    src: L(NODE, "fn f(q: arena Node) -> i64 {", "  val p: Node = Node { kind: 1 }", "  return p.kind", "}"),
    expect: [],
  },
  H27_member_import_alias_safe: {
    // D2/D3：成员导入 + 模块限定 + 别名，@safe 下直访、穿透与 (*p) 同名消歧
    src: {
      "Tapestry.toml": TOML_DEP(["pa"]),
      "local.jn": "module demo.local\nimport pa\nimport pa.{Node}\n\ntype NP = arena(mut) Node\n\n@safe(\"跨包直访\")\nfn f(p: NP, q: arena pa.Node) -> i64 {\n  p.v = q.v + (*q).get(1) + q.score()\n  return p.v\n}\n",
      "pa/Tapestry.toml": "[package]\nname = \"pa\"\n",
      "pa/pkg.jni": "```jenny_decl\nmodule pa\n\npub struct Node {\n  pub v: i64\n}\n\nimpl Node {\n  pub fn get(self, d: i64) -> i64\n  pub fn score(self) -> i64\n}\n```\n",
    },
    expect: [],
  },
  H28_member_import_q13_count: {
    // D2/D3：跨包类型同名 get，p.get(1) → E0346
    src: {
      "Tapestry.toml": TOML_DEP(["pa"]),
      "local.jn": "module demo.local\nimport pa\n\n@safe(\"跨包同名\")\nfn f(q: arena pa.Node) -> i64 {\n  val k: i64 = q.v\n  return k + q.get(1)\n}\n",
      "pa/Tapestry.toml": "[package]\nname = \"pa\"\n",
      "pa/pkg.jni": "```jenny_decl\nmodule pa\n\npub struct Node {\n  pub v: i64\n}\n\nimpl Node {\n  pub fn get(self, d: i64) -> i64\n}\n```\n",
    },
    expect: ["E0345", "E0346"], // E0345 来自 i64 + 内建 get 的返回类型，属探针写法
  },
  H29_q13_type_mismatch: {
    src: L(AST, "@safe(\"同名 eq\")", "fn f(p: arena AstNode) -> bool {", "  val k: i64 = p.kind", "  return p.eq(123)", "}"),
    expect: ["E0345"],
  },
  H30_q13_deref_explicit_ok: {
    src: L(AST, "@safe(\"显式消歧\")", "fn f(p: arena AstNode) -> i64 {", "  return (*p).get(1) + p.score()", "}"),
    expect: [],
  },
  H31_no_safe_deref_method: {
    src: L(AST, "fn f(p: arena AstNode) -> i64 {", "  return (*p).score()", "}"),
    expect: ["E0329"],
  },
  H32_safe_ro_mut_self: {
    src: L(AST, "@safe(\"只读调 mut self\")", "fn f(p: arena AstNode) -> void {", "  p.bump()", "}"),
    expect: ["E0324", "W0307"],
  },
  H33_safe_ro_mut_self_deref: {
    src: L(AST, "@safe(\"只读调 mut self\")", "fn f(p: arena AstNode) -> void {", "  (*p).bump()", "}"),
    expect: ["E0324"], // *p 的 E0329 被 @safe 放行计为有效使用，故无 W0307（与 H32 不对称但符合规则）
  },
  H34_safe_ro_slice_elem_mut_self: {
    src: L(AST, "@safe(\"只读切片元素调 mut self\")", "fn f(p: arena(mut) AstNode) -> void {", "  p.ro_children[0].bump()", "}"),
    expect: ["E0324"],
  },
  H35_safe_e0216_implicit: {
    src: L(AST, "fn take(n: AstNode) -> i64 { return n.kind }", "@safe(\"不写 * 仍报 E0216\")", "fn f(p: arena AstNode) -> i64 {", "  return take(p)", "}"),
    expect: ["E0216", "W0307"],
  },
  H36_safe_explicit_deref_arg_ok: {
    src: L(AST, "fn take(n: AstNode) -> i64 { return n.kind }", "@safe(\"显式 *p\")", "fn f(p: arena AstNode) -> i64 {", "  return take(*p)", "}"),
    expect: [],
  },
  H37_safe_slice_narrowing: {
    src: L(AST, "@safe(\"切片下标路径不开放窄化\")", "fn f(p: arena AstNode) -> i64 {", "  if p.ro_children[0].opt != null {", "    return p.ro_children[0].opt", "  }", "  return 0", "}"),
    expect: ["E0345"],
  },
  H38_safe_missing_field: {
    src: L(AST, "@safe(\"缺字段\")", "fn f(p: arena AstNode) -> i64 {", "  return p.missing", "}"),
    expect: ["E0339", "W0307"],
  },
  H39_safe_field_write_type_mismatch: {
    src: L(AST, "@safe(\"类型不符\")", "fn f(p: arena(mut) AstNode) -> void {", "  p.kind = \"x\"", "}"),
    expect: ["E0345"],
  },
  H40_safe_slice_index_type: {
    src: L(AST, "@safe(\"下标类型\")", "fn f(p: arena(mut) AstNode) -> void {", "  p.children[\"x\"].inferred = 1", "}"),
    expect: ["E0345"],
  },
  H41_safe_closure_stmt_inside_body_ok: {
    src: L(NODE, "fn ok(p: arena Node) -> i64 {", "  val f: fn() -> i64 = fn[p]() -> i64 {", "    @safe(\"闭包体内自写\")", "    val k: i64 = p.kind", "    return k", "  }", "  return f()", "}"),
    expect: [],
  },
  H42_safe_complex_typing_no_crash: {
    // assertTyCoverage：@safe 函数内各类直访都须有类型，不得 TyCoverageError
    src: L(AST, "@safe(\"覆盖不变式\")", "fn f(p: arena(mut) AstNode) -> i64 {", "  var acc: i64 = p.children[0].kind + (*p).score()", "  for x in p.ro_children {", "    acc = acc + x.kind + x.score()", "  }", "  val g: fn() -> i64 = fn[copy k = p.children[0].inferred]() -> i64 { return k }", "  p.children[0].bump()", "  return acc + g()", "}"),
    expect: [],
  },
  H43_safe_pattern_destructure: {
    // FC-7：@safe 下 arena 指针仍不能直接按结构体模式解构
    src: L(NODE, "@safe(\"解构\")", "fn f(p: arena Node) -> i64 {", "  val Node { kind: k } = p", "  return k", "}"),
    expect: ["E0216", "W0307"], // 与基线一致：解构仍拒绝
  },

  // ───────────── D246 ─────────────
  H50_d246_alias_mut_slice_path: {
    src: L(AST, "type RM = arena(mut) AstNode", "@safe(\"D246\")", "fn f(p: RM) -> void {", "  p.children[0].inferred = 1", "  p.children[0].children[0].kind = 2", "}"),
    expect: [],
  },
  H51_d246_ro_slice_path: {
    src: L(AST, "@safe(\"只读切片元素写\")", "fn f(p: arena(mut) AstNode) -> void {", "  p.ro_children[0].inferred = 1", "}"),
    expect: ["E0324"],
  },
  H52_d246_local_struct_host: {
    src: L(AST, "struct Host { ro: arena AstNode, m: arena(mut) AstNode }", "@safe(\"宿主路径\")", "fn f(h: Host) -> void {", "  h.m.kind = 1", "  h.ro.kind = 1", "}"),
    expect: ["E0324"],
  },
  H53_d246_mut_arg_ro_slice: {
    src: L(AST, "fn t(mut x: i64) -> void { x = x + 1 }", "@safe(\"mut 实参经只读切片\")", "fn f(p: arena(mut) AstNode) -> void {", "  t(mut p.ro_children[0].kind)", "}"),
    expect: ["E0324"],
  },

  // ───────────── Q12 / Q14：get() 借用与复制位置 ─────────────
  H60_get_borrow_annot_then_drop: {
    src: L(NODE, "fn bad() -> i64 ! ArenaError {", "  var a: BumpArena = BumpArena.new(64)", "  val p: arena Node = new arena(a) Node { kind: 1 }", "  val r = p.get()?", "  drop a", "  return r.kind", "}"),
    expect: ["E0202", "E0311"], // E0311 为未标注类型的 val（与基线一致）
  },
  H61_copy_deref_then_drop_ok: {
    src: L(NODE, "@safe(\"复制位置\")", "fn ok() -> i64 {", "  var a: BumpArena = BumpArena.new(64)", "  val p: arena Node = new arena(a) Node { kind: 1 }", "  val v: Node = *p", "  drop a", "  return v.kind", "}"),
    expect: [],
  },
  H62_copy_struct_field_init_then_drop_ok: {
    src: L(NODE, "struct Box { n: Node }", "fn ok() -> i64 ! ArenaError {", "  var a: BumpArena = BumpArena.new(64)", "  val p: arena Node = new arena(a) Node { kind: 1 }", "  val b: Box = Box { n: p.get()? }", "  drop a", "  return b.n.kind", "}"),
    expect: [],
  },
  H63_get_borrow_then_reassign_owner: {
    src: L(NODE, "fn bad() -> i64 ! ArenaError {", "  var a: BumpArena = BumpArena.new(64)", "  val p: arena Node = new arena(a) Node { kind: 1 }", "  val r: Node = p.get()?", "  a = BumpArena.new(64)", "  return r.kind", "}"),
    expect: ["E0202"],
  },
  H64_get_borrow_dead_before_drop_ok: {
    // 借用绑定 r 最后一次使用在 drop 之前（若检查器按 NLL 计存活期应零诊断；按词法作用域则 E0202）
    src: L(NODE, "fn f() -> i64 ! ArenaError {", "  var a: BumpArena = BumpArena.new(64)", "  val p: arena Node = new arena(a) Node { kind: 1 }", "  val r: Node = p.get()?", "  val k: i64 = r.kind", "  drop a", "  return k", "}"),
    expect: ["E0202"], // 借用存活期按词法作用域计，与基线 arena str 视图 s.get()? 同口径
  },
};
