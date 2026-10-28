// ============================================================================
// k0_axiom_examples —— K0 公理正反例语料（35 号）实跑脚本，只读
//
// 依据：docs/plan/k0_c5_landing_plan.md §5、§8.4。不改编译器、不改规范。
// 语料围栏的信息串：```jenny k0 <ID> mode=<run|gap|parse> expect=<码,码|->
//   run   ：现行编译器须给出且只给出 expect 中的码（"-" 表示零诊断）；不符即失败
//   gap   ：expect 是目标码，现行编译器尚未实现；报告实际码，意外码记误报，命中则提示升为 run
//   parse ：vNext 待验证语料；只报告词法 / 语法 / 门禁 / 语义的实际码，不断言
//
// 运行：node tools/k0_axiom_examples.ts [语料.md]
// 输出：逐条结果表（Markdown）与汇总；有 run 失败或 gap 误报时退出码 1。
// ============================================================================

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseErrorCode } from "../src/frontend/forbid.ts";
import { featureGate } from "../src/frontend/feature_gate.ts";
import { lex } from "../src/frontend/lexer.ts";
import { parseTokens } from "../src/frontend/rd_parser.ts";
import { blocksSema, checkModule } from "../src/sema/check.ts";

type Mode = "run" | "gap" | "parse";

interface Example {
  readonly id: string;
  readonly mode: Mode;
  readonly expect: readonly string[];
  readonly code: string;
  readonly line: number;
}

const here = dirname(fileURLToPath(import.meta.url));
const defaultCorpus = join(here, "..", "..", "docs", "design", "specs", "tests", "35_k0_axiom_examples.md");

function readExamples(path: string): Example[] {
  const lines = readFileSync(path, "utf8").split(/\r?\n/);
  const out: Example[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    const m = /^```jenny k0 (\S+)(.*)$/.exec(lines[i] ?? "");
    if (m === null) continue;
    const id = m[1] ?? "";
    const attrs = new Map<string, string>();
    for (const kv of (m[2] ?? "").trim().split(/\s+/)) {
      const eq = kv.indexOf("=");
      if (eq > 0) attrs.set(kv.slice(0, eq), kv.slice(eq + 1));
    }
    const mode = attrs.get("mode");
    if (mode !== "run" && mode !== "gap" && mode !== "parse") throw new Error(`${id}：mode 缺失或非法`);
    const rawExpect = attrs.get("expect") ?? "-";
    const expect = rawExpect === "-" ? [] : rawExpect.split(",");
    const body: string[] = [];
    let j = i + 1;
    for (; j < lines.length && !(lines[j] ?? "").startsWith("```"); j += 1) body.push(lines[j] ?? "");
    out.push({ id, mode, expect, code: body.join("\n") + "\n", line: i + 1 });
    i = j;
  }
  return out;
}

/** 短码：E0105_JN_PARSE_ERROR → E0105；运行期名与待登记名原样。 */
function short(code: string): string {
  const m = /^(E\d{4}|W\d{4})/.exec(code);
  return m === null ? code : (m[1] ?? code);
}

/** 与 CLI 相同的顺序：词法、语法、门禁、语义；带 E0105 的段不跑语义。 */
function codesOf(src: string): { parse: string[]; sema: string[] } {
  const file = "k0.jn";
  const lx = lex(src, file);
  const pr = parseTokens(lx.tokens, file);
  const parse: string[] = [];
  for (const _d of lx.diagnostics) parse.push(parseErrorCode(file));
  for (const d of pr.diagnostics) parse.push(d.code ?? parseErrorCode(file));
  if (parse.some((c) => blocksSema(c))) return { parse, sema: [] };
  const sema: string[] = [];
  for (const g of featureGate(pr.file)) sema.push(g.code);
  for (const s of checkModule(pr.file)) sema.push(s.code);
  return { parse, sema };
}

function sameSet(a: readonly string[], b: readonly string[]): boolean {
  const sa = new Set(a);
  const sb = new Set(b);
  return sa.size === sb.size && [...sa].every((x) => sb.has(x));
}

const corpus = process.argv[2] ?? defaultCorpus;
const examples = readExamples(corpus);
let runPass = 0;
let runFail = 0;
let gapMissed = 0;
let gapHit = 0;
let gapFalse = 0;
let parseClean = 0;
const rows: string[] = ["| ID | 模式 | 期望 | 实际 | 结果 |", "| :--- | :-: | :--- | :--- | :--- |"];
for (const ex of examples) {
  const r = codesOf(ex.code);
  const actual = [...new Set([...r.parse, ...r.sema].map(short))];
  const shown = actual.length === 0 ? "-" : actual.join(", ");
  const want = ex.expect.length === 0 ? "-" : ex.expect.join(", ");
  let verdict: string;
  if (ex.mode === "run") {
    if (sameSet(actual, ex.expect)) {
      runPass += 1;
      verdict = "✅ 通过";
    } else {
      runFail += 1;
      verdict = "❌ 失败";
    }
  } else if (ex.mode === "gap") {
    // 正例零诊断不构成验证（组件未实现时本来就不报）；只有反例命中才算已实现。
    // 缺失码与意外码分开查：意外码即现行误报，不能被“漏报”掩盖
    const unexpected = actual.filter((c) => !ex.expect.includes(c));
    const missing = ex.expect.filter((c) => !actual.includes(c));
    if (unexpected.length > 0) {
      gapFalse += 1;
      verdict = `⚠️ 现行误报（意外码 ${unexpected.join(", ")}）`;
    } else if (ex.expect.length === 0) {
      gapMissed += 1;
      verdict = "◐ 零诊断（组件未实现，不构成验证）";
    } else if (missing.length === 0) {
      gapHit += 1;
      verdict = "⚠️ 已命中，可升为 run";
    } else {
      gapMissed += 1;
      verdict = "◐ 漏报（组件未实现）";
    }
  } else {
    const parseOnly = [...new Set(r.parse.map(short))];
    if (parseOnly.length === 0) parseClean += 1;
    const gated = r.sema.map(short).includes("E0109") ? "（门禁 E0109）" : "";
    verdict = parseOnly.length === 0 ? `解析通过${gated}` : `解析诊断：${parseOnly.join(", ")}`;
  }
  rows.push(`| ${ex.id} | ${ex.mode} | ${want} | ${shown} | ${verdict} |`);
}
console.log(rows.join("\n"));
const nParse = examples.filter((e) => e.mode === "parse").length;
console.log(
  `\n共 ${examples.length} 条：run ${runPass}/${runPass + runFail} 通过；` +
    `gap ${gapMissed + gapHit + gapFalse} 条（待组件 ${gapMissed}，已命中 ${gapHit}，误报 ${gapFalse}）；` +
    `parse ${nParse} 条（解析通过 ${parseClean}）。`,
);
process.exit(runFail > 0 || gapFalse > 0 ? 1 : 0);
