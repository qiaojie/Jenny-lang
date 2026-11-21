// pkg_m1 的 g2q 变体定位脚本（验收线，2026-11-21）：把 case.jn 换成单条函数，逐条看诊断。
// 用法：node docs/tests/2026-11-21_d209_probes/variants.mjs <仓库或导出副本根目录>
import { cpSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
const root = process.argv[2] ?? "/tmp/jenny_orch_export_26iUyK";
const variants = {
  v1: `fn g<T: A | B>(w: a.W<T>) -> bool { return need(w) }`,
  v2: `fn g<T: a.A | a.B>(w: W<T>) -> bool { return need(w) }`,
  v3: `fn g<T: a.A | a.B>(w: a.W<T>) -> bool { return need(w) }`,
  v4: `fn g<T: A | B>(w: W<T>) -> bool { return need(w) }`,
  v5: `fn g<T: a.A | a.B>(w: a.W<T>) -> bool { return 1 > 0 }`,
  v6: `fn g<T: A | B>(w: W<T>) -> bool { return a.need(w) }`,
  v7: `fn g(w: W<a.A>) -> bool { return need(w) }`,
  v8: `fn g(w: W<A>) -> bool { return need(w) }`,
  v9: `fn g(w: a.W<a.A>) -> bool { return a.need(w) }`,
};
for (const [k, body] of Object.entries(variants)) {
  const d = mkdtempSync(join(tmpdir(), "d209v_"));
  cpSync(join(root, "docs/tests/2026-11-21_d209_probes/pkg_m1"), d, { recursive: true });
  writeFileSync(join(d, "case.jn"), `module case\nimport case.a\nimport case.a.{A, B, C, Tr, W, need}\n\n${body}\n`);
  const r = spawnSync("node", ["src/jenny.ts", "check", join(d, "case.jn"), "--ai-json"], { cwd: root + "/compiler", encoding: "utf8" });
  const j = JSON.parse(r.stdout);
  const ds = [...(j.fenceDiagnostics ?? []), ...j.segments.flatMap((x) => x.diagnostics), ...(j.pairedDiagnostics ?? [])];
  console.log(k, body, "=>", ds.map((x) => x.code.split("_")[0] + "@" + x.span.startLine + " " + x.message.replace(/^\[[^\]]*\] /, "").slice(0, 90)).join(" | ") || "ACCEPT");
  rmSync(d, { recursive: true, force: true });
}
