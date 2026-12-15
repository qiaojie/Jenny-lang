// ============================================================================
// corpus_bundle_lib —— 回归测试共享全语料检查束纯逻辑模块（零顶层副作用）
//
// `tools/corpus_bundle.ts` 为薄 CLI 入口，无条件调用 `runCorpusBundleCli(process.argv.slice(2))`。
// Pass 1 抽离为纯函数 `runSharedCorpusPass(selected, batches, tyGate, checkFn)`，
// 供 CLI 与单测注入异常判定函数（零生产代码测试开关），严守设计卡 FC-2“绝不吞异常”。
// ============================================================================

import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { checkerVerdict, corpus35, seed10, specCorpus, type Unit, type Verdict } from "../src/backend/js/corpus.ts";
import { collectDecls, driveRet, load } from "../src/backend/js/run.ts";
import type { ModuleFile as CoreModuleFile } from "../src/core/ast.ts";
import type { ModuleFile } from "../src/frontend/surface_ast.ts";
import { probeInvariantCheck } from "../src/verify/decl_check/probe_guard.ts";
import { resetSkips, skipEvents } from "../src/verify/skip_audit.ts";
import { createRefExecAccumulator } from "./ref_exec_lib.ts";
import { createSkipGateAccumulator } from "./skip_gate_lib.ts";
import {
  formatProbeConformSummary,
  formatProbeExpectWant,
  judgeProbeVerdict,
  parseProbeCases,
  PROBE_FILES,
} from "./probe_conform_lib.ts";
import { createTyGateAccumulator, dirUnits } from "./ty_audit_lib.ts";

type SkipEvent = ReturnType<typeof skipEvents>[number];
export type TyGateAcc = ReturnType<typeof createTyGateAccumulator>;
export type CheckerVerdictResult = {
  readonly verdict: Verdict;
  readonly codes: string[];
  readonly asts: ModuleFile[];
  readonly wovenCores?: ReadonlyMap<ModuleFile, CoreModuleFile>;
};
export type CheckerVerdictFn = (u: Unit) => CheckerVerdictResult;

const here = dirname(fileURLToPath(import.meta.url));
const compilerDir = resolve(here, "..");
const repo = resolve(compilerDir, "..");
const testsDir = resolve(repo, "docs", "tests");

export const BUNDLE_ITEM_IDS: ReadonlySet<string> = new Set(["E23", "E31", "E32", "E33", "E34", "E36"]);

export interface BundleItemOutput {
  readonly ok: boolean;
  readonly summary: string;
  readonly secs: number;
}

export interface BundlePayload {
  readonly results: Record<string, BundleItemOutput>;
  readonly totalSecs: number;
}

export interface SharedCorpusBatch {
  readonly units: readonly Unit[];
  readonly isSpecCorpus: boolean;
}

interface GridFileStats {
  readonly name: string;
  readonly n: number;
  readonly good: number;
  readonly codeBad: number;
  readonly bad: number;
  readonly viol: number;
  readonly ill: number;
}

/**
 * 转换网格 v2 分类判定（N2 同步义务说明）：
 * 逻辑精确对齐验收线维护的只读脚本 `docs/tests/2026-11-06_conversion_grid_v2_run.ts`（L40–L62），
 * 因该只读脚本不可修改，故保留此等价映射。凡 `2026-11-06_conversion_grid_v2_run.ts` 变更口径，
 * 必须同步更新本函数并通过 `regress_efficiency_test.ts` 4f（共享束 vs `--no-bundle`）验证逐字一致。
 */
function classifyGridCase(
  exp: string,
  expArg: string,
  verdict: Verdict,
  codes: readonly string[],
  asts: ModuleFile[],
): string {
  const cs = [...new Set(codes.map((c) => c.split("_")[0]!))];
  if (verdict !== "accepted") {
    return exp === "接受" ? "误拒" : exp === "拒绝" ? (cs.includes(expArg) ? "符合" : "码不符") : "待定";
  }
  let kind = "loadfail";
  let value = "";
  try {
    const ld = load(asts.map((a) => ({ file: a.span.file, ast: a })), 50_000);
    const d = collectDecls(asts);
    const fn = d.fns.get("f");
    if (fn !== undefined) {
      const o = driveRet(ld, fn, d, 0);
      kind = o.outcome.kind;
      value = String(o.value);
    }
  } catch {
    // 保持 kind = "loadfail"，与 2026-11-06_conversion_grid_v2_run.ts 口径一致
  }
  if (exp === "接受") {
    return kind === "pass"
      ? (value === expArg ? "符合" : "返回值错")
      : kind === "violation"
        ? "运行违例"
        : kind === "illtyped"
          ? "illtyped"
          : `运行${kind}`;
  }
  if (exp === "拒绝") {
    return kind === "violation" ? "漏报·运行违例" : kind === "illtyped" ? "漏报·illtyped" : "漏报·运行干净";
  }
  return "待定";
}

function formatCrashSummary(crashes: readonly string[]): string {
  return `检查器抛异常 ${crashes.length} 个单元：${crashes[0]!}${crashes.length > 1 ? "…" : ""}`;
}

/**
 * Pass 1 纯函数：在共享语料批次上执行单遍检查并向 E23 / E31 / E34 / E36 累加器分发结果。
 * 异常口径（R1 / FC-2）：
 *   1. 若开启 D33（`probeInvariantCheck.on = true`）抛错，先撤回本次 `tyGate` 计数（N4 防重复计单元）再关闭 D33 重试一次：
 *      - 重试通过 → 确认为 D33 探阶段副作用，仅令 E31 报 `D33 失败：...`，其余项正常消费重试结果；
 *      - 重试仍抛错 → 确认为检查器自身崩溃（非 D33），记入 `pass1Crashes`（与 `specCrashes`），令 E23、E34、E31 全部判红并报 `检查器抛异常 N 个单元：...`。
 *   2. 若未开启 D33（如 35 号、seed_10 或未选中 E31）抛错，直接记入 `pass1Crashes`，绝不静默跳过，E23 / E34 一律判红。
 */
export function runSharedCorpusPass(
  selected: ReadonlySet<string>,
  batches: readonly SharedCorpusBatch[],
  tyGate: TyGateAcc | null,
  checkFn: CheckerVerdictFn = checkerVerdict,
  minE31Units = 400,
): Record<string, BundleItemOutput> {
  const wantE23 = selected.has("E23");
  const wantE31 = selected.has("E31");
  const wantE34 = selected.has("E34");

  const refAcc = wantE23 ? createRefExecAccumulator() : null;
  const skipAcc = wantE34 ? createSkipGateAccumulator() : null;
  const results: Record<string, BundleItemOutput> = {};

  const tPass1 = Date.now();
  let e31Count = 0;
  let d33OnlyError: string | null = null;
  const pass1Crashes: string[] = [];
  const specCrashes: string[] = [];

  for (const batch of batches) {
    for (const u of batch.units) {
      const enableD33 = wantE31 && batch.isSpecCorpus;
      let r: CheckerVerdictResult | null = null;
      let threw = false;
      let thrownMsg = "";
      let events: SkipEvent[] = [];

      if (wantE34) resetSkips();
      if (tyGate !== null) tyGate.beginUnit();
      if (enableD33) probeInvariantCheck.on = true;
      try {
        r = checkFn(u);
        if (enableD33) e31Count += 1;
      } catch (err) {
        threw = true;
        thrownMsg = `${u.id}: ${(err as Error)?.message ?? String(err)}`;
      } finally {
        probeInvariantCheck.on = false;
        if (wantE34) {
          events = [...skipEvents()];
          resetSkips();
        }
      }

      if (threw && enableD33) {
        // 先撤回本次未定论的 tyGate 计数（N4），再关闭 probeInvariantCheck 区分“D33 探阶段失败”与“检查器自身崩溃”
        if (tyGate !== null) tyGate.discardUnit();
        let retryThrew = false;
        let retryMsg = "";
        if (wantE34) resetSkips();
        if (tyGate !== null) tyGate.beginUnit();
        try {
          r = checkFn(u);
        } catch (err) {
          retryThrew = true;
          retryMsg = `${u.id}: ${(err as Error)?.message ?? String(err)}`;
        } finally {
          if (tyGate !== null) tyGate.endUnit(u.id, retryThrew);
          if (wantE34) {
            events = [...skipEvents()];
            resetSkips();
          }
        }
        if (retryThrew) {
          pass1Crashes.push(retryMsg);
          specCrashes.push(retryMsg);
        } else {
          if (d33OnlyError === null) d33OnlyError = thrownMsg;
          threw = false;
        }
      } else {
        if (tyGate !== null) tyGate.endUnit(u.id, threw);
        if (threw) {
          pass1Crashes.push(thrownMsg);
          if (batch.isSpecCorpus) specCrashes.push(thrownMsg);
        }
      }

      if (!threw && r !== null) {
        if (skipAcc !== null) skipAcc.feed(u, r.verdict, r.asts, events);
        if (refAcc !== null) refAcc.feed(u, r.verdict, r.codes, r.asts, r.wovenCores);
      }
    }
  }

  const pass1Secs = (Date.now() - tPass1) / 1000;
  if (wantE31) {
    if (specCrashes.length > 0) {
      results.E31 = { ok: false, summary: formatCrashSummary(specCrashes), secs: pass1Secs };
    } else if (d33OnlyError !== null) {
      results.E31 = { ok: false, summary: `D33 失败：${d33OnlyError}`, secs: pass1Secs };
    } else if (e31Count <= minE31Units) {
      results.E31 = { ok: false, summary: `D33 失败：语料单元只有 ${e31Count} 个`, secs: pass1Secs };
    } else {
      results.E31 = { ok: true, summary: `D33 规范语料探阶段零效应通过（${e31Count} 单元）`, secs: pass1Secs };
    }
  }
  if (refAcc !== null) {
    if (pass1Crashes.length > 0) {
      results.E23 = { ok: false, summary: formatCrashSummary(pass1Crashes), secs: pass1Secs };
    } else {
      const res = refAcc.finish();
      results.E23 = { ok: res.ok, summary: res.summary, secs: pass1Secs };
    }
  }
  if (skipAcc !== null) {
    if (pass1Crashes.length > 0) {
      results.E34 = { ok: false, summary: formatCrashSummary(pass1Crashes), secs: pass1Secs };
    } else {
      const ev = skipAcc.evaluate();
      results.E34 = { ok: ev.ok, summary: ev.summary, secs: pass1Secs };
    }
  }
  return results;
}

export function runBundle(selected: ReadonlySet<string>): BundlePayload {
  const tAll0 = Date.now();
  const wantE23 = selected.has("E23");
  const wantE31 = selected.has("E31");
  const wantE32 = selected.has("E32");
  const wantE33 = selected.has("E33");
  const wantE34 = selected.has("E34");
  const wantE36 = selected.has("E36");

  const tyGate = wantE36 ? createTyGateAccumulator() : null;
  const results: Record<string, BundleItemOutput> = {};

  // ---- Pass 1：共享 3204 语料单元（specCorpus + corpus35 + seed10） ----
  if (wantE23 || wantE31 || wantE34 || wantE36) {
    const specUnits = specCorpus();
    const needOtherTwo = wantE23 || wantE34 || wantE36;
    const batches: SharedCorpusBatch[] = needOtherTwo
      ? [
          { units: specUnits, isSpecCorpus: true },
          { units: corpus35(), isSpecCorpus: false },
          { units: seed10(), isSpecCorpus: false },
        ]
      : [{ units: specUnits, isSpecCorpus: true }];
    Object.assign(results, runSharedCorpusPass(selected, batches, tyGate));
  }

  // ---- Pass 2：library/ 与 benchmarks/（不含 seed_10）→ 仅 E36 ----
  if (tyGate !== null) {
    const extraUnits = [
      ...dirUnits(join(repo, "library"), "library"),
      ...dirUnits(join(repo, "benchmarks"), "benchmarks").filter((u) => !u.id.startsWith("benchmarks/seed_10")),
    ];
    for (const u of extraUnits) {
      let threw = false;
      tyGate.beginUnit();
      try {
        checkerVerdict(u);
      } catch {
        threw = true;
      } finally {
        tyGate.endUnit(u.id, threw);
      }
    }
  }

  // ---- Pass 3：docs/tests/*.cases（17 份探针）→ E33 + E36 ----
  if (wantE33 || tyGate !== null) {
    const tPass3 = Date.now();
    const seenFiles = new Set<string>();
    let scored = 0;
    let good = 0;
    let unscored = 0;
    let waived = 0;
    const bad: string[] = [];
    let e33Fatal: string | null = null;

    if (wantE33) {
      for (const spec of PROBE_FILES) {
        const path = join(testsDir, spec.file);
        if (!existsSync(path)) {
          e33Fatal = `找不到 ${path}`;
          break;
        }
        seenFiles.add(spec.file);
        const raw = readFileSync(path, "utf8");
        if (spec.stripModule === true) {
          // 唯一一份 stripModule: true（2026-11-08_r15_s5a_holdout.cases）：E33 跑剥离版，E36 跑原始版，保 100% 口径一致
          const probes = parseProbeCases(raw, true);
          if (probes.length === 0) {
            e33Fatal = `${spec.file}：解析不出任何探针`;
            break;
          }
          for (const p of probes) {
            if (spec.skip?.[p.id] !== undefined) {
              unscored += 1;
              continue;
            }
            if (p.expect.kind === "none") {
              unscored += 1;
              continue;
            }
            scored += 1;
            const u: Unit = { id: `p/${p.id}`, corpus: "spec_corpus", files: [{ name: "p.jn", text: p.text }], knownGap: false };
            const r = judgeProbeVerdict(p, checkerVerdict(u));
            const w = spec.waive?.[p.id];
            if (r.ok) good += 1;
            else if (w !== undefined && r.got === w.got) {
              good += 1;
              waived += 1;
            } else {
              bad.push(`${spec.file} ${p.id}${p.n > 1 ? `#${p.n}` : ""}：期望 ${formatProbeExpectWant(p.expect)}，实得 ${r.got}`);
            }
          }
          if (tyGate !== null) {
            const rawProbes = parseProbeCases(raw, false);
            for (const p of rawProbes) {
              const u: Unit = { id: `probe/${spec.file}/${p.id}#${p.n}`, corpus: "spec_corpus", files: [{ name: "p.jn", text: p.text }], knownGap: false };
              let threw = false;
              tyGate.beginUnit();
              try {
                checkerVerdict(u);
              } catch {
                threw = true;
              } finally {
                tyGate.endUnit(u.id, threw);
              }
            }
          }
          continue;
        }

        // 其余 13 份非 stripModule 探针文件：1 次 checkerVerdict 同时供 E33 与 E36 复用
        const probes = parseProbeCases(raw, false);
        if (probes.length === 0) {
          e33Fatal = `${spec.file}：解析不出任何探针`;
          break;
        }
        for (const p of probes) {
          const isSkipped = spec.skip?.[p.id] !== undefined;
          const isNone = !isSkipped && p.expect.kind === "none";
          const e33Scores = !isSkipped && !isNone;
          if (!e33Scores) unscored += 1;
          else scored += 1;

          if (!e33Scores && tyGate === null) continue;
          const u: Unit = { id: `probe/${spec.file}/${p.id}#${p.n}`, corpus: "spec_corpus", files: [{ name: "p.jn", text: p.text }], knownGap: false };
          let vr: CheckerVerdictResult | null = null;
          let threw = false;
          if (tyGate !== null) tyGate.beginUnit();
          try {
            vr = checkerVerdict(u);
          } catch (err) {
            threw = true;
            if (e33Scores && e33Fatal === null) {
              bad.push(`${spec.file} ${p.id}${p.n > 1 ? `#${p.n}` : ""}：检查器抛异常 ${(err as Error).message.slice(0, 60)}`);
            }
          } finally {
            if (tyGate !== null) tyGate.endUnit(u.id, threw);
          }

          if (e33Scores && !threw && vr !== null) {
            const r = judgeProbeVerdict(p, vr);
            const w = spec.waive?.[p.id];
            if (r.ok) good += 1;
            else if (w !== undefined && r.got === w.got) {
              good += 1;
              waived += 1;
            } else {
              bad.push(`${spec.file} ${p.id}${p.n > 1 ? `#${p.n}` : ""}：期望 ${formatProbeExpectWant(p.expect)}，实得 ${r.got}`);
            }
          }
        }
      }

      const pass3Secs = (Date.now() - tPass3) / 1000;
      if (e33Fatal !== null) {
        results.E33 = { ok: false, summary: e33Fatal, secs: pass3Secs };
      } else {
        results.E33 = {
          ok: bad.length === 0,
          summary: formatProbeConformSummary(PROBE_FILES.length, scored, good, waived, bad.length, unscored),
          secs: pass3Secs,
        };
      }
    }

    // 其余未列入 PROBE_FILES 的 docs/tests/*.cases（目前 3 份）补给 E36
    if (tyGate !== null) {
      for (const cfName of readdirSync(testsDir).filter((n) => n.endsWith(".cases")).sort()) {
        if (seenFiles.has(cfName)) continue;
        const raw = readFileSync(join(testsDir, cfName), "utf8");
        const probes = parseProbeCases(raw, false);
        for (const p of probes) {
          const u: Unit = { id: `probe/${cfName}/${p.id}#${p.n}`, corpus: "spec_corpus", files: [{ name: "p.jn", text: p.text }], knownGap: false };
          let threw = false;
          tyGate.beginUnit();
          try {
            checkerVerdict(u);
          } catch {
            threw = true;
          } finally {
            tyGate.endUnit(u.id, threw);
          }
        }
      }
    }
  }

  // ---- Pass 4：转换网格 v2（3143 格，仅调用一次 python3 生成）→ E32 + E36 ----
  if (wantE32 || tyGate !== null) {
    const tPass4 = Date.now();
    const tmpGrid = mkdtempSync(join(tmpdir(), "jenny_bundle_grid2_"));
    let gridGenErr: string | null = null;
    try {
      try {
        execFileSync(process.platform === "win32" ? "python" : "python3", [join(repo, "docs", "tests", "2026-11-06_conversion_grid_v2.py"), tmpGrid], {
          stdio: "pipe",
          encoding: "utf8",
        });
      } catch (err) {
        gridGenErr = String((err as { stderr?: string; message?: string }).stderr || (err as Error).message || err).trim().slice(0, 200);
      }

      if (gridGenErr !== null) {
        if (wantE32) {
          results.E32 = { ok: false, summary: `网格生成失败：${gridGenErr}`, secs: (Date.now() - tPass4) / 1000 };
        }
      } else {
        const gridSpecs: ReadonlyArray<readonly [string, string]> = [
          ["正向", "grid2.cases"],
          ["负向", "grid2neg.cases"],
        ];
        const fileStats: GridFileStats[] = [];
        for (const [name, cfName] of gridSpecs) {
          const cfPath = join(tmpGrid, cfName);
          if (!existsSync(cfPath)) {
            if (wantE32) {
              results.E32 = { ok: false, summary: `${name}：缺少生成的 ${cfName}`, secs: (Date.now() - tPass4) / 1000 };
            }
            continue;
          }
          const raw = readFileSync(cfPath, "utf8");
          const seen = new Map<string, number>();
          let n = 0;
          let good = 0;
          let codeBad = 0;
          let bad = 0;
          let viol = 0;
          let ill = 0;

          for (const part of raw.split(/\n(?=\/\/# )/)) {
            const m = /^\/\/# (\S+)([^\n]*)/.exec(part);
            if (m === null) continue;
            const id = m[1]!;
            const cnt = (seen.get(id) ?? 0) + 1;
            seen.set(id, cnt);
            const nl = part.indexOf("\n");
            const headLine = nl >= 0 ? part.slice(4, nl) : part.slice(4);
            const [, expStr] = headLine.split("|").map((s) => s.trim());
            const [exp = "", ...ea] = (expStr ?? "").split(" ");
            const expArg = ea.join(" ");
            const body = nl >= 0 ? part.slice(nl + 1) : "";
            const u: Unit = {
              id: `grid/${cfName}/${id}#${cnt}`,
              corpus: "spec_corpus",
              files: [{ name: "p.jn", text: body }],
              knownGap: false,
            };

            let vr: CheckerVerdictResult | null = null;
            let threw = false;
            if (tyGate !== null) tyGate.beginUnit();
            try {
              vr = checkerVerdict(u);
            } catch {
              threw = true;
            } finally {
              if (tyGate !== null) tyGate.endUnit(u.id, threw);
            }

            if (wantE32) {
              const cls = threw || vr === null ? "崩溃" : classifyGridCase(exp, expArg, vr.verdict, vr.codes, vr.asts);
              if (cls !== "待定") {
                n += 1;
                if (cls === "符合") good += 1;
                else if (cls === "码不符") codeBad += 1;
                else bad += 1;
              }
              if (cls.includes("运行违例")) viol += 1;
              if (cls.includes("illtyped")) ill += 1;
            }
          }
          fileStats.push({ name, n, good, codeBad, bad, viol, ill });
        }

        if (wantE32 && results.E32 === undefined) {
          let total = 0;
          let okAll = true;
          const parts: string[] = [];
          for (const st of fileStats) {
            total += st.n;
            if (st.good !== st.n || st.codeBad !== 0 || st.bad !== 0 || st.viol !== 0 || st.ill !== 0) okAll = false;
            parts.push(
              `${st.name} ${st.good}/${st.n}${st.codeBad + st.bad + st.viol + st.ill > 0 ? `（码不符 ${st.codeBad}、不符 ${st.bad}、运行违例 ${st.viol}、illtyped ${st.ill}）` : ""}`,
            );
          }
          results.E32 = {
            ok: okAll,
            summary: `${total} 格：${parts.join("，")}`,
            secs: (Date.now() - tPass4) / 1000,
          };
        }
      }
    } finally {
      rmSync(tmpGrid, { recursive: true, force: true });
    }
  }

  const totalSecs = (Date.now() - tAll0) / 1000;
  if (tyGate !== null) {
    const gateRes = tyGate.finish();
    results.E36 = { ok: gateRes.ok, summary: gateRes.summary, secs: totalSecs };
  }

  return { results, totalSecs };
}

export function runCorpusBundleCli(argv: readonly string[]): number {
  let itemsArg: string | null = null;
  let jsonOut: string | null = null;
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i]!;
    if (a === "--items") {
      itemsArg = argv[++i] ?? null;
    } else if (a.startsWith("--items=")) {
      itemsArg = a.slice("--items=".length);
    } else if (a === "--json") {
      jsonOut = argv[++i] ?? null;
    } else if (a.startsWith("--json=")) {
      jsonOut = a.slice("--json=".length);
    } else {
      console.error(`未知参数：${a}`);
      return 2;
    }
  }
  if (itemsArg === null || itemsArg.trim() === "") {
    console.error("用法：node tools/corpus_bundle.ts --items E23,E31,E32,E33,E34,E36 [--json <out.json>]");
    return 2;
  }
  const selected = new Set(itemsArg.split(",").map((s) => s.trim()).filter((s) => s !== ""));
  for (const id of selected) {
    if (!BUNDLE_ITEM_IDS.has(id)) {
      console.error(`不支持的共享检查束项号：${id}`);
      return 2;
    }
  }

  const payload = runBundle(selected);
  const text = JSON.stringify(payload, null, 2);
  if (jsonOut !== null) {
    writeFileSync(jsonOut, text, "utf8");
  } else {
    console.log(text);
  }
  return 0;
}
