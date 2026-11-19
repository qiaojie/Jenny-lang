#!/usr/bin/env node
// P-32 现状实测探针运行脚本
// 在仓库根目录执行：node docs/tests/2026-11-19_p32_trait_alias_probes/run_probes.mjs
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..", "..", "..");
const compilerDir = path.join(repoRoot, "compiler");
const jennyCli = path.join(compilerDir, "src", "jenny.ts");
const casesDir = path.join(__dirname, "cases");

function listTargets() {
  const entries = fs.readdirSync(casesDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  const targets = [];
  for (const e of entries) {
    const full = path.join(casesDir, e.name);
    if (e.isFile() && e.name.endsWith(".jn")) {
      targets.push({ name: e.name.replace(/\.jn$/, ""), file: full });
    } else if (e.isDirectory()) {
      const candCase = path.join(full, "case.jn");
      const candM = path.join(full, "m.jn");
      const entryFile = fs.existsSync(candCase) ? candCase : fs.existsSync(candM) ? candM : null;
      if (entryFile !== null) {
        targets.push({ name: e.name, file: entryFile });
      }
    }
  }
  return targets;
}

function runJenny(args) {
  try {
    const out = execFileSync(process.execPath, [jennyCli, ...args], {
      cwd: compilerDir,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    return { exitCode: 0, stdout: out, stderr: "" };
  } catch (err) {
    return {
      exitCode: typeof err.status === "number" ? err.status : 1,
      stdout: typeof err.stdout === "string" ? err.stdout : "",
      stderr: typeof err.stderr === "string" ? err.stderr : "",
    };
  }
}

function extractCodes(text) {
  const re = /\[((?:E|W)\d{4}_[A-Z0-9_]+)\]/g;
  const codes = [];
  let m;
  while ((m = re.exec(text)) !== null) {
    codes.push(m[1]);
  }
  return codes;
}

function firstDiagMessages(text) {
  const lines = text.split(/\r?\n/);
  const msgs = [];
  for (const line of lines) {
    const idx = line.indexOf("[E");
    const idxW = line.indexOf("[W");
    const pos = idx >= 0 ? idx : idxW;
    if (pos >= 0) {
      msgs.push(line.slice(pos).trim());
    }
  }
  return msgs;
}

const gitHead = execFileSync("git", ["rev-parse", "--short", "HEAD"], { cwd: repoRoot, encoding: "utf8" }).trim();
const targets = listTargets();

const outLines = [];
outLines.push(`# P-32 现状实测结果（baseline=${gitHead}, node=${process.version}, total=${targets.length}）`);
outLines.push("");

let passCheck = 0;
let passRun = 0;

for (const t of targets) {
  const src = fs.readFileSync(t.file, "utf8");
  const hasGood = /\bfn\s+good\s*\(/.test(src);
  const checkRes = runJenny(["check", t.file]);
  const combined = checkRes.stdout + "\n" + checkRes.stderr;
  const codes = extractCodes(combined);
  const uniqueCodes = [...new Set(codes)];
  const msgs = firstDiagMessages(combined);

  let runSummary = "—";
  if (hasGood) {
    if (checkRes.exitCode === 0) {
      const runRes = runJenny(["run", t.file, "--fn", "good"]);
      const runOut = (runRes.stdout + "\n" + runRes.stderr).trim().replace(/\s+/g, " ");
      runSummary = runRes.exitCode === 0 ? `OK (${runOut})` : `FAIL(${runRes.exitCode}): ${runOut}`;
      if (runRes.exitCode === 0) passRun++;
    } else {
      runSummary = "SKIP (check 未通过)";
    }
  }

  if (checkRes.exitCode === 0) passCheck++;

  const codeStr = uniqueCodes.length > 0 ? uniqueCodes.join(", ") : "(none)";
  const line = `[${t.name}] check=${checkRes.exitCode === 0 ? "PASS" : `FAIL(${checkRes.exitCode})`} codes=[${codeStr}] (n=${codes.length}) | jrt=${runSummary}`;
  outLines.push(line);
  for (const m of msgs.slice(0, 6)) {
    outLines.push(`    ${m}`);
  }
  if (msgs.length > 6) {
    outLines.push(`    ... (+${msgs.length - 6} more)`);
  }
}

outLines.push("");
outLines.push(`Summary: total=${targets.length}, check_pass=${passCheck}, jrt_run_pass=${passRun}`);

const resultText = outLines.join("\n") + "\n";
const resultFile = path.join(__dirname, "results_current.txt");
fs.writeFileSync(resultFile, resultText, "utf8");
console.log(resultText);
