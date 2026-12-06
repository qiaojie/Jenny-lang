// H13：规模点逐点独立 load() 锁——超预算大点排在最前，后续小点不得被连坐
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
const repo = resolve(process.argv[2] ?? ".");
const F = "```";
const d = mkdtempSync(join(tmpdir(), "acc-h13-"));
try {
  writeFileSync(join(d, "Tapestry.toml"), `[package]\nname = "qp"\nversion = "0.1.0"\nedition = "2026"\n`);
  writeFileSync(join(d, "q.jni"), `${F}jenny_decl\nmodule qp.q\npub fn quad(n: i64) -> i64\n${F}\n${F}jenny_test\ntest "q" { assert(quad(2) == 4) }\n${F}\n`);
  writeFileSync(join(d, "q.jn"), `module qp.q\npub fn quad(n: i64) -> i64 {\n  var i: i64 = 0\n  var acc: i64 = 0\n  while i < n {\n    var j: i64 = 0\n    while j < n {\n      acc = acc + 1\n      j = j + 1\n    }\n    i = i + 1\n  }\n  return acc\n}\n`);
  mkdirSync(join(d, "p"));
  writeFileSync(join(d, "p", "s.jni"), `${F}jenny_decl\nimport qp.q\n${F}\n${F}jenny_test\ntest "g@N=32" { assert(q.quad(32) == 1024) }\ntest "g@N=4" { assert(q.quad(4) == 16) }\ntest "g@N=6" { assert(q.quad(6) == 36) }\ntest "g@N=8" { assert(q.quad(8) == 64) }\n${F}\n`);
  const rp = join(d, "r.json");
  const r = spawnSync(process.execPath, [join(repo, "tools/std_test.ts"), join(d, "q"), "--stage", "accepting", "--no-revdeps", "--scale-probe", join(d, "p", "s.jni"), "--scale-budget", "500", "--report-out", rp], { encoding: "utf8" });
  const j = JSON.parse(readFileSync(rp, "utf8"));
  const pts = j.c5_profile.scaling_groups[0].point_results.map((p: any) => `${p.n}:${p.kind}`);
  const ok = r.status === 0 && JSON.stringify(pts.sort()) === JSON.stringify(["32:timeout", "4:pass", "6:pass", "8:pass"].sort());
  console.log(`${ok ? "ok  " : "FAIL"} H13 exit=${r.status} points=${JSON.stringify(pts)} class=${j.c5_profile.scaling_groups[0].scale_class}`);
  process.exit(ok ? 0 : 1);
} finally { rmSync(d, { recursive: true, force: true }); }
