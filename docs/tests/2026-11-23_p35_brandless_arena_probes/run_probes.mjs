// P-35 现状探针：无品牌 Arena 与 @safe 运行期校验直访（2026-11-23）
// 用法：node docs/tests/2026-11-23_p35_brandless_arena_probes/run_probes.mjs
// 每个探针写进临时目录（Tapestry.toml + local.jn），分别跑 jenny check（默认）与 jenny check --allow-vnext，打印诊断码；
// 同时抽查 jrt run 现状（BumpArena 随 S2.3-2 落地，当前不可执行）。
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const jenny = join(here, "../../../compiler/src/jenny.ts");
const HEAD = "module demo.local\n";

const AST = [
  "struct AstNode {",
  "  kind: i64",
  "  inferred: i64",
  "  text: arena str",
  "  parent: arena(mut) AstNode",
  "  children: arena(mut) []AstNode",
  "}",
].join("\n") + "\n";

const probes = {
  "p01_get_explicit": AST + [
    "fn sum_tree(p: arena AstNode) -> i64 ! ArenaError {",
    "  val n: AstNode = p.get()?",
    "  val s: str = n.text.get()?",
    "  var total: i64 = n.kind + s.len()",
    '  @safe("只读遍历期间无并发写")',
    "  val ch: []AstNode = n.children.get()?",
    "  var i: isize = 0",
    "  while i < ch.len() {",
    "    total = total + sum_tree(n.children.at(i))?",
    "    i = i + 1",
    "  }",
    "  return total",
    "}",
  ].join("\n") + "\n",

  "p02_safe_fn_direct_read": AST + [
    '@safe("仅由 Document 只读入口调用，期间 arena 存活且非空")',
    "fn sum_tree(p: arena AstNode) -> i64 {",
    "  var total: i64 = p.kind + (*p.text).len()",
    "  var i: isize = 0",
    "  while i < p.children.len() {",
    "    total = total + sum_tree(p.children.at(i))",
    "    i = i + 1",
    "  }",
    "  return total",
    "}",
  ].join("\n") + "\n",

  "p03_safe_fn_direct_mut": AST + [
    '@safe("仅在 Document 构造期单线程调用，arena 存活")',
    "fn set_parents(p: arena(mut) AstNode) -> void {",
    "  var i: isize = 0",
    "  while i < p.children.len() {",
    "    p.children[i].parent = p",
    "    p.children[i].inferred = p.kind",
    "    set_parents(p.children.at(i))",
    "    i = i + 1",
    "  }",
    "}",
  ].join("\n") + "\n",

  "p04_safe_stmt_direct": [
    "struct Node { kind: i64 }",
    "fn read_one(p: arena Node) -> i64 {",
    '  @safe("调用方保证 p 非空且所属域存活")',
    "  val k: i64 = p.kind",
    "  return k",
    "}",
  ].join("\n") + "\n",

  "p05_doc_return_no_w0204": AST + [
    "pub struct Document {",
    "  arena: BumpArena",
    "  root: arena AstNode",
    "}",
    "pub fn make_node(a: BumpArena, src: str) -> arena(mut) AstNode {",
    "  return new arena(a) AstNode { kind: 1, inferred: 0, text: a.alloc_str(src), parent: null, children: a.empty_slice() }",
    "}",
    "pub fn make_doc(src: str) -> Document {",
    "  var a: BumpArena = BumpArena.new(4096)",
    "  val r: arena AstNode = make_node(a, src)",
    "  return Document { arena: own a, root: r }",
    "}",
  ].join("\n") + "\n",

  "p06_dyn_closure_typeid": [
    "struct Node { kind: i64 }",
    "struct Doc { arena: BumpArena  root: arena Node }",
    "trait HasKind { fn k(self) -> i64 }",
    "struct Wrap { p: arena Node }",
    "impl HasKind for Wrap {",
    '  @safe("测试 dyn")',
    "  fn k(self) -> i64 { return self.p.kind }",
    "}",
    "fn f(a: BumpArena, b: BumpArena) -> u64 {",
    "  val p1: arena Node = new arena(a) Node { kind: 1 }",
    "  val p2: arena Node = new arena(b) Node { kind: 2 }",
    "  var v: Vec<arena Node> = Vec.new()",
    "  v.push(p1)",
    "  v.push(p2)",
    "  val w: Wrap = Wrap { p: p1 }",
    "  val d: dyn HasKind = w",
    "  val c: fn() -> arena Node = fn[copy p1]() -> arena Node { return p1 }",
    "  val _x: i64 = d.k()",
    "  val _y: arena Node = c()",
    "  return typeid<Doc>()",
    "}",
  ].join("\n") + "\n",

  "p07_get_opt_null_check": [
    "struct Node { kind: i64  next: arena Node }",
    "fn next_kind(p: arena Node) -> i64 {",
    "  if p.get_opt() is some(n) {",
    "    if n.next.get_opt() is some(m) {",
    "      return m.kind",
    "    }",
    "    return n.kind",
    "  }",
    "  return 0",
    "}",
  ].join("\n") + "\n",

  "n01_direct_without_safe": [
    "struct Node { kind: i64 }",
    "fn bad(p: arena Node) -> i64 {",
    "  return p.kind",
    "}",
  ].join("\n") + "\n",

  "n02_safe_stmt_closure_escape": [
    "struct Node { kind: i64 }",
    "fn bad(p: arena Node) -> i64 {",
    '  @safe("语句级不进入闭包体")',
    "  val c: fn() -> i64 = fn[copy p]() -> i64 { return p.kind }",
    "  return c()",
    "}",
  ].join("\n") + "\n",

  "n03_safe_empty_reason": [
    "struct Node { kind: i64 }",
    '@safe("")',
    "fn bad(p: arena Node) -> i64 {",
    "  return p.kind",
    "}",
  ].join("\n") + "\n",

  "n04_unused_safe": [
    "struct Node { kind: i64 }",
    '@safe("多余申明")',
    "fn bad(p: arena Node) -> i64 ! ArenaError {",
    "  val n: Node = p.get()?",
    "  return n.kind",
    "}",
  ].join("\n") + "\n",

  "n05_local_arena_escape": [
    "struct Node { kind: i64 }",
    '@safe("即使标 safe 也不能放行必然失效")',
    "fn bad() -> arena Node {",
    "  var a: BumpArena = BumpArena.new(4096)",
    "  return new arena(a) Node { kind: 1 }",
    "}",
  ].join("\n") + "\n",

  "n06_safe_readonly_write": [
    "struct Node { kind: i64 }",
    '@safe("只读指针不能写")',
    "fn bad(p: arena Node) -> void {",
    "  p.kind = 2",
    "}",
  ].join("\n") + "\n",

  "n07_safe_view_escape": [
    "struct Node { text: arena str }",
    '@safe("派生视图不能逃出函数")',
    "fn bad(p: arena Node) -> str {",
    "  return *p.text",
    "}",
  ].join("\n") + "\n",

  "n08_brand_bumparena_removed": [
    "fn bad() -> void {",
    "  var a: BumpArena<'a> = BumpArena.new(4096)",
    "  return",
    "}",
  ].join("\n") + "\n",

  "n09_brand_ref_removed": [
    "struct Node { kind: i64 }",
    "fn bad(a: BumpArena<'a>, p: arena('a) Node) -> i64 {",
    "  return p.kind",
    "}",
  ].join("\n") + "\n",

  "n10_safe_implicit_deref": [
    "struct Node { text: arena str }",
    "fn take(s: str) -> isize { return s.len() }",
    '@safe("不写 * 仍应报 E0216")',
    "fn bad(p: arena Node) -> isize {",
    "  return take(p.text)",
    "}",
  ].join("\n") + "\n",

  "n11_safe_narrowing_forbidden": [
    "struct Node { opt: i64? }",
    '@safe("经 arena 胖指针字段不开放可空窄化")',
    "fn bad(p: arena Node) -> i64 {",
    "  if p.opt != null {",
    "    return p.opt",
    "  }",
    "  return 0",
    "}",
  ].join("\n") + "\n",

  "n12_local_no_l0_bypass": [
    "struct Node { kind: i64 }",
    "fn f() -> i64 {",
    "  var a: BumpArena = BumpArena.new(4096)",
    "  val p: arena(mut) Node = new arena(a) Node { kind: 7 }",
    "  return p.kind",
    "}",
  ].join("\n") + "\n",
};

const runSet = new Set(["n12_local_no_l0_bypass"]);
const codesOf = (r) => [...(r.stdout + r.stderr).matchAll(/\[([EW]\d{4}[A-Z0-9_]*)\]/g)].map((m) => m[1].slice(0, 5));
const base = mkdtempSync(join(tmpdir(), "p35_probe_"));
try {
  for (const [id, src] of Object.entries(probes)) {
    const dir = join(base, id);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "Tapestry.toml"), '[package]\nname = "demo"\nversion = "0.1.0"\n');
    writeFileSync(join(dir, "local.jn"), HEAD + src);
    const d = spawnSync(process.execPath, [jenny, "check", "local.jn"], { cwd: dir, encoding: "utf8" });
    const v = spawnSync(process.execPath, [jenny, "check", "local.jn", "--allow-vnext"], { cwd: dir, encoding: "utf8" });
    let line = id.padEnd(30) + " 默认=" + ([...new Set(codesOf(d))].join(",") || "零诊断") + "  --allow-vnext=" + ([...new Set(codesOf(v))].join(",") || "零诊断");
    if (runSet.has(id)) {
      const r = spawnSync(process.execPath, [jenny, "run", "local.jn", "--unchecked", "--allow-vnext", "--fn", "f"], { cwd: dir, encoding: "utf8" });
      const out = (r.stdout + r.stderr).replace(/\s+/g, " ").trim();
      line += "  run=" + out.slice(0, 90);
    }
    console.log(line);
  }
} finally {
  rmSync(base, { recursive: true, force: true });
}
