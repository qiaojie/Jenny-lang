// ============================================================================
// probe_conform —— 探针按期望列打分（R15 S6-2，台账 D42）
//
// 核心解析与判定逻辑位于 `tools/probe_conform_lib.ts`，供本独立 CLI 与 `tools/corpus_bundle.ts` 共用。
// 用法（compiler/ 下）：
//   node tools/probe_conform.ts                 内置文件集（PROBE_FILES），逐文件摘要
//   node tools/probe_conform.ts --show 20       不符的最多列 20 条（默认 50）
//   node tools/probe_conform.ts --list          只列每个文件的计分 / 未计条数
//   node tools/probe_conform.ts a.cases b.cases 指定文件（路径相对 docs/tests/ 或绝对）
// 退出码：有不符为 1；文件缺失或解析不出任何探针为 2。
// ============================================================================

import { existsSync, readFileSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { checkerVerdict } from "../src/backend/js/corpus.ts";
import {
  formatProbeConformSummary,
  formatProbeExpectWant,
  judgeProbeVerdict,
  parseProbeCases,
  PROBE_FILES,
  type ProbeFileSpec,
} from "./probe_conform_lib.ts";

const here = dirname(fileURLToPath(import.meta.url));
const compilerDir = resolve(here, "..");
const testsDir = resolve(compilerDir, "../docs/tests");

function main(): number {
  const argv = process.argv.slice(2);
  let show = 50;
  let listOnly = false;
  const files: ProbeFileSpec[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "--show") show = Number(argv[++i]);
    else if (a === "--list") listOnly = true;
    else if (a.startsWith("--")) {
      console.error(`未知参数 ${a}`);
      return 2;
    } else files.push({ file: a });
  }
  const specs = files.length > 0 ? files : PROBE_FILES;

  let scored = 0;
  let good = 0;
  let unscored = 0;
  let waived = 0;
  const bad: string[] = [];
  for (const spec of specs) {
    const path = isAbsolute(spec.file) ? spec.file : join(testsDir, spec.file);
    if (!existsSync(path)) {
      console.error(`找不到 ${path}`);
      return 2;
    }
    const probes = parseProbeCases(readFileSync(path, "utf8"), spec.stripModule === true);
    if (probes.length === 0) {
      console.error(`${spec.file}：解析不出任何探针`);
      return 2;
    }
    let fScored = 0;
    let fGood = 0;
    const fSkipped: string[] = [];
    const fWaived: string[] = [];
    let fNone = 0;
    for (const p of probes) {
      const skipWhy = spec.skip?.[p.id];
      if (skipWhy !== undefined) {
        fSkipped.push(`${p.id}（${skipWhy}）`);
        continue;
      }
      if (p.expect.kind === "none") {
        fNone++;
        continue;
      }
      fScored++;
      if (listOnly) continue;
      const u = { id: `p/${p.id}`, corpus: "spec_corpus" as const, files: [{ name: "p.jn", text: p.text }], knownGap: false };
      const r = judgeProbeVerdict(p, checkerVerdict(u));
      const w = spec.waive?.[p.id];
      if (r.ok) fGood++;
      else if (w !== undefined && r.got === w.got) {
        fGood++;
        fWaived.push(`${p.id}（${w.why}）`);
      } else {
        bad.push(`${spec.file} ${p.id}${p.n > 1 ? `#${p.n}` : ""}：期望 ${formatProbeExpectWant(p.expect)}，实得 ${r.got}`);
      }
    }
    scored += fScored;
    good += listOnly ? 0 : fGood;
    unscored += fNone + fSkipped.length;
    console.log(
      `${listOnly || fGood === fScored ? "✅" : "❌"} ${spec.file}：${probes.length} 条，计分 ${fScored}${listOnly ? "" : `、符合 ${fGood}`}，` +
        `未计 ${fNone + fSkipped.length}${fSkipped.length > 0 ? `（${fSkipped.join("；")}）` : ""}` +
        (fWaived.length > 0 ? `；豁免 ${fWaived.length}：${fWaived.join("；")}` : ""),
    );
    waived += fWaived.length;
  }
  if (listOnly) {
    console.log(`\n探针 ${specs.length} 个文件，计分 ${scored} 条，未计 ${unscored} 条`);
    return 0;
  }
  for (const b of bad.slice(0, show)) console.log(`  不符：${b}`);
  if (bad.length > show) console.log(`  …另有 ${bad.length - show} 条不符`);
  console.log(`\n${formatProbeConformSummary(specs.length, scored, good, waived, bad.length, unscored)}`);
  return bad.length === 0 ? 0 : 1;
}

process.exit(main());
