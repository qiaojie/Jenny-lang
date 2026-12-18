// R2a 返工 2 复核：跨包探针（依赖包的 .jn 私有固有方法与下游 trait impl 同名）
// 用法：node run_xpkg.mjs <compiler 目录> [<compiler 目录> …]，逐格打印 check、jrt、C99 的退出码与首条诊断，只公开实测、不判定。
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
const DEP = {
  bool: ["pub struct P { pub v: i64 }\nimpl P { pub fn f(self) -> i64 }",
    "impl P { fn hid(self) -> bool { return true }\n  pub fn f(self) -> i64 { if self.hid() { return 1 }\n  return 0 } }"],
  own: ["pub struct P { pub v: Vec<i64> }\nimpl P { pub fn f(self) -> i64 }\npub fn mk() -> P",
    "impl P { fn hid(own self) -> i64 { return 1 }\n  pub fn f(self) -> i64 { return self.v.len() } }\npub fn mk() -> P { var w: Vec<i64> = Vec.new()\n  w.push(5)\n  return P { v: own w } }"],
};
const EXPL = "trait My { fn hid(self) -> i64 }\nimpl My for P { fn hid(self) -> i64 { return 42 } }\n";
const EMPTY = "trait My { fn hid(self) -> i64 { return 42 } }\nimpl My for P {}\n";
const CASES = {
  X01_expl: ["bool", `import d.bx.{P}\n${EXPL}fn g<T: My>(x: T) -> i64 { return x.hid() }\nfn main() { val p: P = P { v: 1 }\n  assert(g(p) == 42)\n  assert(p.hid() == 42)\n  assert(p.f() == 1) }`],
  X02_empty: ["bool", `import d.bx.{P}\n${EMPTY}fn g<T: My>(x: T) -> i64 { return x.hid() }\nfn main() { val p: P = P { v: 1 }\n  assert(g(p) == 42)\n  assert(p.hid() == 42) }`],
  X03_own_expl: ["own", `import d.bx.{P, mk}\n${EXPL}fn g<T: My>(x: T) -> i64 { return x.hid() + x.hid() }\nfn main() { val p: P = mk()\n  assert(g(p) == 84)\n  assert(p.hid() == 42)\n  assert(p.v.len() == 1) }`],
  X04_own_empty: ["own", `import d.bx.{P, mk}\n${EMPTY}fn g<T: My>(x: T) -> i64 { return x.hid() + x.hid() }\nfn main() { val p: P = mk()\n  assert(g(p) == 84)\n  assert(p.v.len() == 1) }`],
  X05_call: ["bool", "import d.bx.{P}\nfn main() { assert(P { v: 1 }.hid()) }"],
};
const root = mkdtempSync(join(tmpdir(), "r2axp-"));
const put = (p, s) => { mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, s); };
for (const [k, [dep, main]] of Object.entries(CASES)) {
  const d = join(root, k);
  put(join(d, "dep/Tapestry.toml"), `[package]\nname = "dep"\nversion = "0.1.0"\n\n[modules]\nbx = { path = "bx.jn", vis = "pub" }\n`);
  put(join(d, "dep/bx.jni"), `\`\`\`jenny_decl\nmodule dep.bx\n${DEP[dep][0]}\n\`\`\`\n`);
  put(join(d, "dep/bx.jn"), `module dep.bx\n${DEP[dep][1]}\n`);
  put(join(d, "app/Tapestry.toml"), `[package]\nname = "app"\nversion = "0.1.0"\n\n[dependencies]\nd = { path = "../dep" }\n`);
  put(join(d, "app/main.jn"), `module app.main\n${main}\n`);
  for (const comp of process.argv.slice(2)) {
    const res = [];
    for (const [label, args] of [["check", ["check"]], ["jrt", ["run", "--fn", "main"]], ["c99", ["run", "--backend=c99", "--fn", "main"]]]) {
      const r = spawnSync("node", [resolve(comp, "src/jenny.ts"), args[0], join(d, "app/main.jn"), ...args.slice(1)], { encoding: "utf8", timeout: 180000 });
      const out = r.stdout + r.stderr;
      const codes = [...new Set(out.match(/\bE\d{4}/g) ?? [])].sort().join(",");
      const why = out.split("\n").find((l) => /✗|FAULT|free\(\)|double free|illtyped|STALE_REF|不成立/.test(l))?.trim().slice(0, 140) ?? "";
      res.push(`${label}=${r.status}${codes ? ` ${codes}` : ""}${why && r.status !== 0 ? ` ${why}` : ""}`);
      if (label === "check" && r.status !== 0) break;
    }
    console.log(`${k} [${comp}] ${res.join(" | ")}`);
  }
}
rmSync(root, { recursive: true, force: true });
