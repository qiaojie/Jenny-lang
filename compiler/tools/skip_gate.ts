// ============================================================================
// skip_gate —— 能力缺口计数门禁（S2.1b-4 第 1 步；计划 b-5 第 3 项提前；台账 D44）
//
// 核心统计与判定逻辑位于 `tools/skip_gate_lib.ts`，供本独立 CLI 与 `tools/corpus_bundle.ts` 共用。
// 运行：node tools/skip_gate.ts [--verbose] [--emit-known] [--census]
// 退出码：有新发现或名单内已修为 1；名单非空本身不使退出码变化（由准出条件单独要求），
//        但摘要里会写明“登记 N 条”。
// ============================================================================

import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { checkerVerdict, corpus35, seed10, specCorpus } from "../src/backend/js/corpus.ts";
import { resetSkips, skipEvents } from "../src/verify/skip_audit.ts";
import { createSkipGateAccumulator, SKIP_GATE_KNOWN_PATH, skipHitKey, type SkipHit } from "./skip_gate_lib.ts";

/** 逐单元跑，收集被接受单元里的能力缺口 */
export function collectHits(): { units: number; accepted: number; hits: SkipHit[]; gatedUntagged: SkipHit[]; gatedByOwner: Map<string, number> } {
  const acc = createSkipGateAccumulator();
  for (const u of [...specCorpus(), ...corpus35(), ...seed10()]) {
    resetSkips();
    const { verdict, asts } = checkerVerdict(u);
    acc.feed(u, verdict, asts, skipEvents());
  }
  resetSkips();
  return acc.snapshot();
}

/** 四类 `skip()` 在全部单元与被接受单元里的次数（同一批输入、同一口径） */
export function census(): { units: number; accepted: number; all: Record<string, number>; acc: Record<string, number>; byRuleAccepted: Map<string, number> } {
  const CATS = ["reported", "gated", "external", "capability"];
  const all: Record<string, number> = Object.fromEntries(CATS.map((c) => [c, 0]));
  const acc: Record<string, number> = Object.fromEntries(CATS.map((c) => [c, 0]));
  const byRuleAccepted = new Map<string, number>();
  let units = 0;
  let accepted = 0;
  for (const u of [...specCorpus(), ...corpus35(), ...seed10()]) {
    units += 1;
    resetSkips();
    const { verdict } = checkerVerdict(u);
    const isAcc = verdict === "accepted";
    if (isAcc) accepted += 1;
    for (const e of skipEvents()) {
      all[e.category] = (all[e.category] ?? 0) + 1;
      if (isAcc) {
        acc[e.category] = (acc[e.category] ?? 0) + 1;
        const k = `${e.category}/${e.rule}`;
        byRuleAccepted.set(k, (byRuleAccepted.get(k) ?? 0) + 1);
      }
    }
  }
  resetSkips();
  return { units, accepted, all, acc, byRuleAccepted };
}

function main(argv: readonly string[]): number {
  const verbose = argv.includes("--verbose");
  if (argv.includes("--census")) {
    const c = census();
    console.log(`skip() 四类计数（规范语料、35 号、seed_10：${c.units} 个单元，接受 ${c.accepted}）`);
    console.log("| 类别 | 全部单元 | 被接受单元 |\n| :-- | --: | --: |");
    for (const k of ["reported", "gated", "external", "capability"]) console.log(`| ${k} | ${c.all[k]} | ${c.acc[k]} |`);
    const rules = [...c.byRuleAccepted.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([r, n]) => `${r} ${n}`).join("、");
    console.log(`被接受单元里按规则：${rules === "" ? "无" : rules}`);
    return 0;
  }
  const acc = createSkipGateAccumulator();
  for (const u of [...specCorpus(), ...corpus35(), ...seed10()]) {
    resetSkips();
    const { verdict, asts } = checkerVerdict(u);
    acc.feed(u, verdict, asts, skipEvents());
  }
  resetSkips();
  const ev = acc.evaluate();

  if (argv.includes("--emit-known")) {
    const known = [...new Set(ev.hits.map(skipHitKey))].sort();
    writeFileSync(SKIP_GATE_KNOWN_PATH, JSON.stringify({ known }, null, 2) + "\n");
    console.log(`名单已写：${known.length} 条`);
    return 0;
  }

  if (verbose) for (const h of ev.hits) console.log(`  ${skipHitKey(h)}`);
  if (ev.fresh.length > 0) {
    console.log("❌ 新发现（未登记）：");
    for (const k of ev.fresh) console.log(`  ${k}`);
  }
  if (ev.fixed.length > 0) {
    console.log("⚠ 名单内已修（请从 tools/skip_gate.known.json 删除）：");
    for (const k of ev.fixed) console.log(`  ${k}`);
  }
  if (ev.gatedUntagged.length > 0) {
    console.log("❌ 门禁内跳过点没有写归属切片（站点文本缺 `[S2.x …]`）：");
    for (const h of ev.gatedUntagged.slice(0, 20)) console.log(`  ${skipHitKey(h)}`);
  }
  console.log(ev.summary);
  return ev.ok ? 0 : 1;
}

if (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1]) {
  process.exit(main(process.argv.slice(2)));
}
