// ============================================================================
// skip_gate —— 能力缺口计数门禁（S2.1b-4 第 1 步；计划 b-5 第 3 项提前；台账 D44）
//
// 对规范语料、35 号、seed_10 逐单元跑检查器，统计**被接受的单元**里 `capability` 类
// `skip()` 的次数，按规则名列出。准出要求为 0（“接受 = 证明过”：被接受的程序里
// 检查器不能有“推不出就放行”的点）。
//
// 已登记名单 `tools/skip_gate.known.json`：逐条 `单元|规则|位置`。名单内的缺口不算新发现，
// 但名单里已经不再出现的条目要从名单删除（报“名单内已修”，同样使门禁变红），
// 所以名单只会缩短、不会悄悄变长。**S2.1b-4 准出时名单必须为空。**
//
// 运行：node tools/skip_gate.ts [--verbose] [--emit-known]
// 退出码：有新发现或名单内已修为 1；名单非空本身不使退出码变化（由准出条件单独要求），
//        但摘要里会写明“登记 N 条”。
// ============================================================================

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { checkerVerdict, corpus35, seed10, specCorpus } from "../src/backend/js/corpus.ts";
import { resetSkips, skipEvents } from "../src/verify/skip_audit.ts";

const here = dirname(fileURLToPath(import.meta.url));
const knownPath = join(here, "skip_gate.known.json");

interface Hit {
  readonly unit: string;
  readonly rule: string;
  readonly site: string;
}

const key = (h: Hit): string => `${h.unit}|${h.rule}|${h.site}`;

/** 逐单元跑，收集被接受单元里的能力缺口 */
export function collectHits(): { units: number; accepted: number; hits: Hit[] } {
  const hits: Hit[] = [];
  let units = 0;
  let accepted = 0;
  for (const u of [...specCorpus(), ...corpus35(), ...seed10()]) {
    units += 1;
    resetSkips();
    const { verdict } = checkerVerdict(u);
    if (verdict !== "accepted") continue;
    accepted += 1;
    for (const e of skipEvents()) {
      if (e.category === "capability") hits.push({ unit: `${u.corpus}:${u.id}`, rule: e.rule, site: e.site });
    }
  }
  resetSkips();
  return { units, accepted, hits };
}

function loadKnown(): string[] {
  if (!existsSync(knownPath)) return [];
  return (JSON.parse(readFileSync(knownPath, "utf8")) as { known: string[] }).known;
}

function main(argv: readonly string[]): number {
  const verbose = argv.includes("--verbose");
  const { units, accepted, hits } = collectHits();
  const byRule = new Map<string, number>();
  for (const h of hits) byRule.set(h.rule, (byRule.get(h.rule) ?? 0) + 1);

  if (argv.includes("--emit-known")) {
    const known = [...new Set(hits.map(key))].sort();
    writeFileSync(knownPath, JSON.stringify({ known }, null, 2) + "\n");
    console.log(`名单已写：${known.length} 条`);
    return 0;
  }

  const known = new Set(loadKnown());
  const seen = new Set(hits.map(key));
  const fresh = [...seen].filter((k) => !known.has(k)).sort();
  const fixed = [...known].filter((k) => !seen.has(k)).sort();
  const rules = [...byRule.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([r, n]) => `${r} ${n}`).join("、");
  if (verbose) for (const h of hits) console.log(`  ${key(h)}`);
  if (fresh.length > 0) {
    console.log("❌ 新发现（未登记）：");
    for (const k of fresh) console.log(`  ${k}`);
  }
  if (fixed.length > 0) {
    console.log("⚠ 名单内已修（请从 tools/skip_gate.known.json 删除）：");
    for (const k of fixed) console.log(`  ${k}`);
  }
  console.log(
    `能力缺口门禁：${units} 个单元，接受 ${accepted}；被接受单元里的 capability 跳过 ${hits.length} 次` +
      `${rules === "" ? "" : `（${rules}）`}；登记 ${known.size} 条，新发现 ${fresh.length}，名单内已修 ${fixed.length}。`,
  );
  return fresh.length + fixed.length > 0 ? 1 : 0;
}

if (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1]) {
  process.exit(main(process.argv.slice(2)));
}
