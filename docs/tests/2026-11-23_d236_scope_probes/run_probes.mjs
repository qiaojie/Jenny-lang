// D236 范围复测探针（claude-acceptance，2026-11-23，develop = 7739792a）
// 用法：node docs/tests/2026-11-23_d236_scope_probes/run_probes.mjs
// 每个探针写进临时目录（Tapestry.toml + local.jn），跑 jenny check，打印诊断码；带 run 标记的再跑 run --unchecked --fn f。
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
const here = dirname(fileURLToPath(import.meta.url));
const jenny = join(here, "../../../compiler/src/jenny.ts");
const HEAD = "module demo.local\npub struct Holder { pub s: str }\npub enum E { A(str) }\npub trait Tr { fn name(self) -> str }\nimpl Tr for Holder { pub fn name(self) -> str { return self.s } }\nimpl Tr for E { pub fn name(self) -> str { return match self { E.A(s) -> s } } }\nfn via_dyn(t: dyn Tr) -> str { return t.name() }\nfn via_val(t: Holder) -> str { return t.s }\nfn mk(s: str) -> Holder { return Holder { s: s } }\n";
const probes = {
  "k01_temp_literal": "fn f() -> i64 {\n  var buf: String = String.from_str(\"hello\")\n  val v: str = via_dyn(Holder { s: buf.as_str() })\n  buf = String.from_str(\"x\")\n  return v.len()\n}\n",
  "named_local": "fn f() -> i64 {\n  var buf: String = String.from_str(\"hello\")\n  val h = Holder { s: buf.as_str() }\n  val v: str = via_dyn(h)\n  buf = String.from_str(\"x\")\n  return v.len()\n}\n",
  "no_dyn": "fn f() -> i64 {\n  var buf: String = String.from_str(\"hello\")\n  val v: str = via_val(Holder { s: buf.as_str() })\n  buf = String.from_str(\"x\")\n  return v.len()\n}\n",
  "temp_call_result": "fn f() -> i64 {\n  var buf: String = String.from_str(\"hello\")\n  val v: str = via_dyn(mk(buf.as_str()))\n  buf = String.from_str(\"x\")\n  return v.len()\n}\n",
  "temp_enum": "fn f() -> i64 {\n  var buf: String = String.from_str(\"hello\")\n  val v: str = via_dyn(E.A(buf.as_str()))\n  buf = String.from_str(\"x\")\n  return v.len()\n}\n",
  "temp_paren": "fn f() -> i64 {\n  var buf: String = String.from_str(\"hello\")\n  val v: str = via_dyn((Holder { s: buf.as_str() }))\n  buf = String.from_str(\"x\")\n  return v.len()\n}\n",
  "temp_if_arm": "fn f() -> i64 {\n  var buf: String = String.from_str(\"hello\")\n  val v: str = via_dyn(if true { Holder { s: buf.as_str() } } else { Holder { s: \"a\" } })\n  buf = String.from_str(\"x\")\n  return v.len()\n}\n",
  "direct_method_dyn_local": "fn f() -> i64 {\n  var buf: String = String.from_str(\"hello\")\n  val d: dyn Tr = Holder { s: buf.as_str() }\n  val v: str = d.name()\n  buf = String.from_str(\"x\")\n  return v.len()\n}\n",
  "temp_no_mutation": "fn f() -> i64 {\n  var buf: String = String.from_str(\"hello\")\n  val v: str = via_dyn(Holder { s: buf.as_str() })\n  return v.len()\n}\n",
  "temp_static_field": "fn f() -> i64 {\n  val v: str = via_dyn(Holder { s: \"lit\" })\n  return v.len()\n}\n",
  "temp_nonview_struct": "pub struct Own { pub n: i64 }\nimpl Tr for Own { pub fn name(self) -> str { return \"k\" } }\nfn f() -> i64 {\n  val v: str = via_dyn(Own { n: 1 })\n  return v.len()\n}\n",
  "temp_dyn_method_direct": "fn f() -> i64 {\n  var buf: String = String.from_str(\"hello\")\n  val v: str = (Holder { s: buf.as_str() }).name()\n  buf = String.from_str(\"x\")\n  return v.len()\n}\n",
  "generic_temp": "fn via_gen<T: Tr>(t: T) -> str { return t.name() }\nfn f() -> i64 {\n  var buf: String = String.from_str(\"hello\")\n  val v: str = via_gen(Holder { s: buf.as_str() })\n  buf = String.from_str(\"x\")\n  return v.len()\n}\n",
  "fnvalue_temp": "fn f() -> i64 {\n  var buf: String = String.from_str(\"hello\")\n  val g: fn(Holder) -> str = via_val\n  val v: str = g(Holder { s: buf.as_str() })\n  buf = String.from_str(\"x\")\n  return v.len()\n}\n",
  "generic_named": "fn via_gen<T: Tr>(t: T) -> str { return t.name() }\nfn f() -> i64 {\n  var buf: String = String.from_str(\"hello\")\n  val h = Holder { s: buf.as_str() }\n  val v: str = via_gen(h)\n  buf = String.from_str(\"x\")\n  return v.len()\n}\n"
};
const runSet = new Set(["k01_temp_literal", "generic_temp", "temp_call_result"]);
const base = mkdtempSync(join(tmpdir(), "d236_probe_"));
try {
  for (const [id, src] of Object.entries(probes)) {
    const dir = join(base, id);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "Tapestry.toml"), '[package]\nname = "demo"\nversion = "0.1.0"\n');
    writeFileSync(join(dir, "local.jn"), HEAD + src);
    const r = spawnSync(process.execPath, [jenny, "check", "local.jn"], { cwd: dir, encoding: "utf8" });
    const codes = [...(r.stdout + r.stderr).matchAll(/\[(E\d{4}[A-Z0-9_]*)\]/g)].map((m) => m[1]);
    let line = id.padEnd(26) + " check exit=" + r.status + " " + (codes.join(",") || "零诊断");
    if (runSet.has(id)) {
      const u = spawnSync(process.execPath, [jenny, "run", "local.jn", "--unchecked", "--fn", "f"], { cwd: dir, encoding: "utf8" });
      line += " | run --unchecked: " + (/UAF/.test(u.stdout + u.stderr) ? "UAF" : "无 UAF");
    }
    console.log(line);
  }
} finally { rmSync(base, { recursive: true, force: true }); }
