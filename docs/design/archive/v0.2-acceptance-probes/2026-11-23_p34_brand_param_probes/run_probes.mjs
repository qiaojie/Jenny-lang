// P-34 现状探针（claude-acceptance，2026-11-23）
// 用法：node docs/tests/2026-11-23_p34_brand_param_probes/run_probes.mjs
// 每个探针写进临时目录（Tapestry.toml + local.jn），分别跑 jenny check（默认）与 jenny check --allow-vnext，打印诊断码；
// q04 另跑 run --unchecked --fn f 看运行期结果。
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
const here = dirname(fileURLToPath(import.meta.url));
const jenny = join(here, "../../../compiler/src/jenny.ts");
const HEAD = "module demo.local\n";
const probes = {
  "q01_implicit_node": "struct AstNode {\n  kind: i64\n  text: arena('a) str\n  children: arena(mut, 'a) []AstNode\n}\nfn make(a: BumpArena<'a>, src: str) -> arena(mut, 'a) AstNode {\n  val leaf: AstNode = AstNode { kind: 1, text: a.alloc_str(src), children: a.empty_slice() }\n  return new arena(a) AstNode { kind: 2, text: a.alloc_str(src), children: a.alloc_slice_fill(2, leaf) }\n}\n",
  "q02_explicit_node": "struct AstNode<'a> {\n  kind: i64\n  text: arena('a) str\n  children: arena(mut, 'a) []AstNode<'a>\n}\nfn make(a: BumpArena<'a>, src: str) -> arena(mut, 'a) AstNode<'a> {\n  val leaf: AstNode<'a> = AstNode { kind: 1, text: a.alloc_str(src), children: a.empty_slice() }\n  return new arena(a) AstNode<'a> { kind: 2, text: a.alloc_str(src), children: a.alloc_slice_fill(2, leaf) }\n}\n",
  "q03_explicit_missing_arg": "struct AstNode<'a> {\n  kind: i64\n  text: arena('a) str\n  children: arena(mut, 'a) []AstNode<'a>\n}\nfn count(a: BumpArena<'a>, n: AstNode) -> isize {\n  return n.children.len()\n}\n",
  "q04_implicit_mix": "struct AstNode {\n  kind: i64\n  text: arena('a) str\n  children: arena(mut, 'a) []AstNode\n}\nfn f() -> i64 {\n  var a: BumpArena<'a> = BumpArena.new(4096)\n  var b: BumpArena<'b> = BumpArena.new(4096)\n  var x: AstNode = AstNode { kind: 1, text: a.alloc_str(\"aaaa\"), children: a.empty_slice() }\n  val y: AstNode = AstNode { kind: 2, text: b.alloc_str(\"bbbb\"), children: b.empty_slice() }\n  x = y\n  drop b\n  return x.kind\n}\n",
  "q05_enum_explicit": "enum Expr<'a> {\n  Lit(i64)\n  Add(arena('a) Expr<'a>, arena('a) Expr<'a>)\n}\nfn lit(a: BumpArena<'a>, v: i64) -> arena('a) Expr<'a> {\n  return new arena(a) Expr<'a> { Expr.Lit(v) }\n}\n",
  "q06_fn_brand_param": "fn f<'a>(a: BumpArena<'a>) -> void {\n  return\n}\n",
  "q07_brand_and_type_param": "struct Tree<'a, T> {\n  val_: T\n  next: arena('a)? Tree<'a, T>\n}\n",
  "q08_vec_brand_arg": "fn f(a: BumpArena<'a>) -> void {\n  val v: Vec<'a> = Vec.new()\n  return\n}\n",
  "q09_host_with_explicit_node": "struct AstNode<'a> {\n  kind: i64\n  text: arena('a) str\n  children: arena(mut, 'a) []AstNode<'a>\n}\npub struct Document {\n  arena: BumpArena<'a>\n  root: arena('a) AstNode<'a>\n}\n",
  "q10_field_brand_lost": "struct AstNode {\n  kind: i64\n  text: arena('a) str\n  children: arena(mut, 'a) []AstNode\n}\nfn f(a: BumpArena<'a>, n: AstNode) -> i64 {\n  return (*n.text).len()\n}\n"
};
const runSet = new Set(["q04_implicit_mix"]);
const codesOf = (r) => [...(r.stdout + r.stderr).matchAll(/\[([EW]\d{4}[A-Z0-9_]*)\]/g)].map((m) => m[1].slice(0, 5));
const base = mkdtempSync(join(tmpdir(), "p34_probe_"));
try {
  for (const [id, src] of Object.entries(probes)) {
    const dir = join(base, id);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "Tapestry.toml"), '[package]\nname = "demo"\nversion = "0.1.0"\n');
    writeFileSync(join(dir, "local.jn"), HEAD + src);
    const d = spawnSync(process.execPath, [jenny, "check", "local.jn"], { cwd: dir, encoding: "utf8" });
    const v = spawnSync(process.execPath, [jenny, "check", "local.jn", "--allow-vnext"], { cwd: dir, encoding: "utf8" });
    let line = id.padEnd(28) + " 默认=" + ([...new Set(codesOf(d))].join(",") || "零诊断") + "  --allow-vnext=" + ([...new Set(codesOf(v))].join(",") || "零诊断");
    if (runSet.has(id)) {
      const r = spawnSync(process.execPath, [jenny, "run", "local.jn", "--unchecked", "--allow-vnext", "--fn", "f"], { cwd: dir, encoding: "utf8" });
      const out = (r.stdout + r.stderr).replace(/\s+/g, " ").trim();
      line += "  run=" + (out.match(/[A-Z_]{6,}/)?.[0] ?? out.slice(0, 80));
    }
    console.log(line);
  }
} finally { rmSync(base, { recursive: true, force: true }); }
