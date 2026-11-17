// ============================================================================
// P-31 现状实测驱动（Node.js 跨平台运行：node docs/tests/2026-11-17_p31_builtin_probes/run_probes.mjs）
// 对 cases/*.jn 依次执行 jenny check 与 jenny run --fn main，输出 results_current.txt
// 并实测当前 library/builtin/*.jni 预解析为 AST 的节点数、序列化体积与耗时。
// ============================================================================
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { extractSegments } from "../../../compiler/src/frontend/fence_extractor.ts";
import { lex } from "../../../compiler/src/frontend/lexer.ts";
import { parseTokens } from "../../../compiler/src/frontend/rd_parser.ts";

const probeDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(probeDir, "..", "..", "..");
const jennyCli = join(repoRoot, "compiler", "src", "jenny.ts");
const casesDir = join(probeDir, "cases");

const files = readdirSync(casesDir).filter((f) => f.endsWith(".jn")).sort();
const lines = [];

for (const f of files) {
  const rel = `docs/tests/2026-11-17_p31_builtin_probes/cases/${f}`;
  const chk = spawnSync(process.execPath, [jennyCli, "check", rel], {
    cwd: repoRoot,
    encoding: "utf8",
  });
  const chkOut = ((chk.stdout ?? "") + (chk.stderr ?? "")).trim();
  const codes = [...chkOut.matchAll(/\b([EW]\d{4}[A-Z0-9_]*)\b/g)].map((m) => m[1]);
  const uniqCodes = [...new Set(codes)];
  const firstDiagLine =
    chkOut
      .split(/\r?\n/)
      .find((l) => /[EW]\d{4}|错误|警告|Error/.test(l)) ??
    chkOut.split(/\r?\n/).slice(-1)[0] ??
    "";

  let runSummary = "—";
  if (chk.status === 0) {
    const run = spawnSync(process.execPath, [jennyCli, "run", rel, "--fn", "main"], {
      cwd: repoRoot,
      encoding: "utf8",
    });
    const runOut = ((run.stdout ?? "") + (run.stderr ?? "")).trim();
    const keyLine =
      runOut
        .split(/\r?\n/)
        .find((l) => l.startsWith("✗") || l.startsWith("◇") || l.startsWith("✓") || l.startsWith("run：")) ??
      runOut.split(/\r?\n/)[0] ??
      "";
    runSummary = `exit=${run.status} | ${keyLine.trim()}`;
  }

  const row = `${f}\tcheck_exit=${chk.status}\tcodes=[${uniqCodes.join(", ")}]\tfirst=${firstDiagLine.trim()}\trun=${runSummary}`;
  lines.push(row);
  console.log(row);
}

// 实测当前 5 份 library/builtin/*.jni 预解析为 AST 的规模
const builtinFiles = ["marker.jni", "scalars.jni", "string.jni", "vec.jni", "slots.jni"];
const t0 = performance.now();
const parsedMods = [];
let totalTopDecls = 0;
for (const bf of builtinFiles) {
  const rel = `library/builtin/${bf}`;
  const raw = readFileSync(join(repoRoot, rel), "utf8");
  const segs = extractSegments(raw, rel);
  for (const seg of segs.segments) {
    const lx = lex(seg.code, rel);
    const pr = parseTokens(lx.tokens, rel, { allowBuiltinAttr: true });
    totalTopDecls += pr.file.items.length;
    parsedMods.push({ file: bf, ast: pr.file });
  }
}
const parseMs = (performance.now() - t0).toFixed(2);

function stripSpans(x) {
  if (x === null || typeof x !== "object") return x;
  if (Array.isArray(x)) return x.map(stripSpans);
  const out = {};
  for (const [k, v] of Object.entries(x)) {
    if (k === "span") continue;
    out[k] = stripSpans(v);
  }
  return out;
}

function countAstNodes(x) {
  if (x === null || typeof x !== "object") return 0;
  if (Array.isArray(x)) return x.reduce((s, item) => s + countAstNodes(item), 0);
  let c = typeof x.kind === "string" ? 1 : 0;
  for (const [k, v] of Object.entries(x)) {
    if (k === "span") continue;
    c += countAstNodes(v);
  }
  return c;
}

const stripped = stripSpans(parsedMods);
const nodeCount = countAstNodes(stripped);
const jsonRaw = JSON.stringify(parsedMods);
const jsonStripped = JSON.stringify(stripped);
const summaryLine = `\n[AST 预解析基线实测] 文件数=${builtinFiles.length}, 顶层声明数=${totalTopDecls}, AST节点数=${nodeCount}, 含span JSON=${jsonRaw.length}B, 去span紧凑AST JSON=${jsonStripped.length}B, 单次解析耗时=${parseMs}ms`;
lines.push(summaryLine);
console.log(summaryLine);

writeFileSync(join(probeDir, "results_current.txt"), lines.join("\n") + "\n", "utf8");
