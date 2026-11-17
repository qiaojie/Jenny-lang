// ============================================================================
// P-31 现状实测驱动（Node.js 跨平台运行：node docs/tests/2026-11-17_p31_builtin_probes/run_probes.mjs）
// 1. 对 cases/*.jn（共 31 个探针）依次执行 jenny check 与 jenny run --fn main
// 2. 实测当前 5 份 library/builtin/*.jni：
//    - 顶层声明数、AST 节点总数、共享冻结 BUILTIN_SPAN 的真实 TS 生成物字节数（2A）
//    - 独立冷子进程读取+解析耗时（N=11 取中位数，对应每次 CLI jenny check 启动时解析开销，2C）
//    - 同进程连续读取+解析耗时（N=21 取中位数）
// 输出快照写入 results_current.txt
// ============================================================================
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";
import { extractSegments } from "../../../compiler/src/frontend/fence_extractor.ts";
import { lex } from "../../../compiler/src/frontend/lexer.ts";
import { parseTokens } from "../../../compiler/src/frontend/rd_parser.ts";

const probeDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(probeDir, "..", "..", "..");
const jennyCli = join(repoRoot, "compiler", "src", "jenny.ts");
const casesDir = join(probeDir, "cases");

// 子进程单次冷解析模式（供下方 N=11 独立子进程中位数测量调用）
if (process.argv[2] === "--cold-parse-once") {
  const builtinFiles = ["marker.jni", "scalars.jni", "string.jni", "vec.jni", "slots.jni"];
  const t0 = performance.now();
  for (const bf of builtinFiles) {
    const rel = `library/builtin/${bf}`;
    const raw = readFileSync(join(repoRoot, rel), "utf8");
    const segs = extractSegments(raw, rel);
    for (const seg of segs.segments) {
      const lx = lex(seg.code, rel);
      parseTokens(lx.tokens, rel, { allowBuiltinAttr: true });
    }
  }
  const dt = performance.now() - t0;
  process.stdout.write(dt.toFixed(3));
  process.exit(0);
}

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

const builtinFiles = ["marker.jni", "scalars.jni", "string.jni", "vec.jni", "slots.jni"];

function parseAllBuiltinsOnce() {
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
  return { parsedMods, totalTopDecls };
}

function median(nums) {
  const s = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

// 1. N=11 独立冷子进程读取+解析中位数耗时
const coldSamples = [];
const selfPath = fileURLToPath(import.meta.url);
for (let i = 0; i < 11; i++) {
  const r = spawnSync(process.execPath, [selfPath, "--cold-parse-once"], {
    cwd: repoRoot,
    encoding: "utf8",
  });
  coldSamples.push(Number(r.stdout.trim()));
}
const coldMedianMs = median(coldSamples).toFixed(2);
const coldMinMs = Math.min(...coldSamples).toFixed(2);
const coldMaxMs = Math.max(...coldSamples).toFixed(2);

// 2. N=21 同进程连续读取+解析中位数耗时
const warmSamples = [];
let lastParsed = null;
for (let i = 0; i < 21; i++) {
  const t0 = performance.now();
  lastParsed = parseAllBuiltinsOnce();
  warmSamples.push(performance.now() - t0);
}
const warmMedianMs = median(warmSamples).toFixed(2);

const { parsedMods, totalTopDecls } = lastParsed;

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

function emitTsLiteral(x) {
  if (x === null || typeof x !== "object") return JSON.stringify(x);
  if (Array.isArray(x)) return `[${x.map(emitTsLiteral).join(",")}]`;
  const parts = [];
  for (const [k, v] of Object.entries(x)) {
    const key = /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(k) ? k : JSON.stringify(k);
    if (k === "span") {
      parts.push(`${key}:S`);
    } else {
      parts.push(`${key}:${emitTsLiteral(v)}`);
    }
  }
  return `{${parts.join(",")}}`;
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
const tsModuleCode =
  `// AUTO-GENERATED by builtin-sync — DO NOT EDIT\n` +
  `import type { SourceSpan } from "../frontend/span.ts";\n` +
  `import type { ModuleFile } from "../frontend/surface_ast.ts";\n` +
  `const S: SourceSpan = Object.freeze({ file: "<builtin>", startLine: 0, startCol: 0, endLine: 0, endCol: 0, startOffset: 0, endOffset: 0 });\n` +
  `export const BUILTIN_AST_MODULES: readonly { readonly file: string; readonly ast: ModuleFile }[] = ${emitTsLiteral(parsedMods)};\n`;

const summaryLine =
  `\n[AST 规模与 2A vs 2C 实测] 文件数=${builtinFiles.length}, 顶层声明数=${totalTopDecls}, AST节点数=${nodeCount}, ` +
  `含span JSON=${jsonRaw.length}B, 去span JSON=${jsonStripped.length}B, 共享span TS生成文件(builtins_ast.gen.ts)=${Buffer.byteLength(tsModuleCode, "utf8")}B; ` +
  `启动时冷解析耗时(N=11独立子进程)=中位数 ${coldMedianMs}ms (范围 ${coldMinMs}..${coldMaxMs}ms), 同进程热态解析(N=21)=中位数 ${warmMedianMs}ms`;
lines.push(summaryLine);
console.log(summaryLine);

writeFileSync(join(probeDir, "results_current.txt"), lines.join("\n") + "\n", "utf8");
