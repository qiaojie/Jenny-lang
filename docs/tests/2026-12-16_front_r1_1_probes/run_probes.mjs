// 用法：node docs/tests/2026-12-16_front_r1_1_probes/run_probes.mjs [<树根>]   （默认本仓库；可指向基线副本对照）
// 每个探针包从 case.jn 与 case.jni 两个入口各查一遍，比对诊断码集合；E* 组把根包 allow_effects 改成空集后复查 E0204。
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(process.argv[2] ?? join(here, "../../.."));
const { checkFile } = await import(pathToFileURL(join(root, "compiler/src/check_file.ts")).href);
const { resetCompilerState } = await import(pathToFileURL(join(root, "compiler/src/state_reset.ts")).href);
// 期望码集合：spec = 根包 allow_effects = ["IO"]；empty = 根包 allow_effects = []
const EXPECT = {
  H01_jni_spec_generic_drop: { spec: "E0801", empty: "E0204,E0801" },
  H02_jni_spec_generic_plain: { spec: "", empty: "" },
  H03_jni_spec_qualified: { spec: "E0801", empty: "E0204,E0801" },
  H04_jni_spec_alias: { spec: "E0801", empty: "E0204,E0801" },
  H05_jni_spec_transitive: { spec: "E0801", empty: "E0204,E0801" },
  H06_jni_spec_hook_only: { spec: "E0801", empty: "E0204,E0801" },
  H07_jn_spec_paired_callee: { spec: "E0801", empty: "E0204,E0801" },
  H08_jn_spec_private_callee: { spec: "E0801", empty: "E0204,E0801" },
  H09_jn_spec_imported_callee: { spec: "E0801", empty: "E0801" },
  H10_jni_test_generic_drop: { spec: "E0801", empty: "E0204,E0801" },
  H11_jni_test_generic_plain: { spec: "", empty: "" },
  H12_jni_test_hook_only: { spec: "E0801", empty: "E0204,E0801" },
  H13_jni_test_direct: { spec: "E0801", empty: "E0204,E0801" },
  H14_jni_default_for_decreases: { spec: "E0801", empty: "E0204,E0801" },
  H15_jn_spec_generic_direct: { spec: "E0801", empty: "E0801" },
  H16_jni_test_method: { spec: "E0801", empty: "E0204,E0801" },
  H17_jni_multi_test_segs: { spec: "E0801", empty: "E0204,E0801" },
  H18_jni_spec_with_warning: { spec: "E0801", empty: "E0204,E0801" },
  H19_jni_same_name: { spec: "", empty: "E0204" },
  H20_jni_test_only_import: { spec: "E0801", empty: "E0204,E0801" },
};
const codes = (f) => {
  resetCompilerState();
  const r = checkFile(f, false);
  const out = r.current.segs.flatMap((s) => s.diagnostics.map((d) => d.code));
  out.push(...r.paired.map((p) => p.diag.code));
  return [...new Set(out.filter((c) => c !== null && !c.startsWith("W")).map((c) => c.slice(0, 5)))].sort().join(",");
};
let bad = 0;
const tmp = mkdtempSync(join(tmpdir(), "r11-probes-"));
try {
  for (const name of readdirSync(here).filter((n) => n in EXPECT).sort()) {
    for (const mode of ["spec", "empty"]) {
      const dir = join(tmp, `${name}-${mode}`);
      cpSync(join(here, name), dir, { recursive: true });
      if (mode === "empty") {
        const t = join(dir, "Tapestry.toml");
        writeFileSync(t, readFileSync(t, "utf8").replace('allow_effects = ["IO"]', "allow_effects = []"));
      }
      for (const entry of ["case.jn", "case.jni"]) {
        const got = codes(join(dir, entry));
        const ok = got === EXPECT[name][mode];
        if (!ok) bad++;
        console.log(`${ok ? "符合" : "不符"}  ${name} [${mode}] ${entry}  期望 {${EXPECT[name][mode]}} 实测 {${got}}`);
      }
    }
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
console.log(`不符 ${bad} 格`);
process.exit(bad === 0 ? 0 : 1);
