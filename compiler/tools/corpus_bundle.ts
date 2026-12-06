// ============================================================================
// corpus_bundle —— 回归测试共享全语料检查束（Batch 2 方向 B，只读）
//
// 当 regress.ts 同时选中 {E23, E31, E32, E33, E34, E36} 中至少 2 项且未传 --no-bundle 时，
// 以单次遍历复用 checkerVerdict(u)，彻底消除 6 项之间对 3204 语料单元、docs/tests/*.cases、
// 以及 3143 格网格 v2 的重复检查，同时严格保持：
//   1. 与各独立工具共用同一判定真值模块（ref_exec_lib / skip_gate_lib / probe_conform_lib / ty_audit_lib）；
//   2. 三个只读检查钩子（tyWriteAudit.cb、probeInvariantCheck.on、skipEvents）仅在 checkerVerdict 期间激活，
//      进入 jrt 执行前一律在 finally 关闭，绝不串扰；
//   3. 每项输出与 --no-bundle 独立运行的摘要逐字符一致。
//
// 用法（compiler/ 下）：
//   node tools/corpus_bundle.ts --items E23,E31,E32,E33,E34,E36 [--json <out.json>]
// ============================================================================

import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { checkerVerdict, corpus35, seed10, specCorpus, type Unit, type Verdict } from "../src/backend/js/corpus.ts";
import { collectDecls, driveRet, load } from "../src/backend/js/run.ts";
import type { ModuleFile } from "../src/frontend/surface_ast.ts";
import { probeInvariantCheck } from "../src/verify/decl_check/probe_guard.ts";
import { resetSkips, skipEvents } from "../src/verify/skip_audit.ts";
type SkipEvent = ReturnType<typeof skipEvents>[number];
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

interface GridFileStats {
  readonly name: string;
  readonly n: number;
  readonly good: number;
  readonly codeBad: number;
  readonly bad: number;
  readonly viol: number;
  readonly ill: number;
}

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

function runBundle(selected: ReadonlySet<string>): BundlePayload {
  const tAll0 = Date.now();
  const wantE23 = selected.has("E23");
  const wantE31 = selected.has("E31");
  const wantE32 = selected.has("E32");
  const wantE33 = selected.has("E33");
  const wantE34 = selected.has("E34");
  const wantE36 = selected.has("E36");

  const refAcc = wantE23 ? createRefExecAccumulator() : null;
  const skipAcc = wantE34 ? createSkipGateAccumulator() : null;
  const tyGate = wantE36 ? createTyGateAccumulator() : null;

  let e31Count = 0;
  let e31Error: string | null = null;
  const results: Record<string, BundleItemOutput> = {};

  // ---- Pass 1：共享 3204 语料单元（specCorpus + corpus35 + seed10） ----
  if (wantE23 || wantE31 || wantE34 || wantE36) {
    const tPass1 = Date.now();
    const specUnits = specCorpus();
    const needOtherTwo = wantE23 || wantE34 || wantE36;
    const batches: ReadonlyArray<{ readonly units: readonly Unit[]; readonly isSpecCorpus: boolean }> = needOtherTwo
      ? [
          { units: specUnits, isSpecCorpus: true },
          { units: corpus35(), isSpecCorpus: false },
          { units: seed10(), isSpecCorpus: false },
        ]
      : [{ units: specUnits, isSpecCorpus: true }];

    for (const batch of batches) {
      for (const u of batch.units) {
        const enableD33 = wantE31 && batch.isSpecCorpus;
        let r: { verdict: Verdict; codes: string[]; asts: ModuleFile[] } | null = null;
        let threw = false;
        let events: SkipEvent[] = [];

        if (wantE34) resetSkips();
        if (tyGate !== null) tyGate.beginUnit();
        if (enableD33) probeInvariantCheck.on = true;
        try {
          r = checkerVerdict(u);
          if (enableD33) e31Count += 1;
        } catch (err) {
          threw = true;
          if (enableD33 && e31Error === null) {
            e31Error = `${u.id}: ${(err as Error).message}`;
          }
        } finally {
          probeInvariantCheck.on = false;
          if (tyGate !== null) tyGate.endUnit(u.id, threw);
          if (wantE34) {
            events = [...skipEvents()];
            resetSkips();
          }
        }

        // 若仅因 D33 probeGuard 抛出异常而中断，且还选中了 E23/E34/E36，关闭 probeInvariantCheck 补测该单元以保持其余项口径独立
        if (threw && enableD33 && (wantE23 || wantE34 || wantE36)) {
          let retryThrew = false;
          if (wantE34) resetSkips();
          if (tyGate !== null) tyGate.beginUnit();
          try {
            r = checkerVerdict(u);
          } catch {
            retryThrew = true;
          } finally {
            if (tyGate !== null) tyGate.endUnit(u.id, retryThrew);
            if (wantE34) {
              events = [...skipEvents()];
              resetSkips();
            }
          }
          threw = retryThrew;
        }

        if (!threw && r !== null) {
          if (skipAcc !== null) skipAcc.feed(u, r.verdict, r.asts, events);
          if (refAcc !== null) refAcc.feed(u, r.verdict, r.codes, r.asts);
        }
      }
    }
    const pass1Secs = (Date.now() - tPass1) / 1000;
    if (wantE31) {
      const ok = e31Error === null && e31Count > 400;
      const summary = ok
        ? `D33 规范语料探阶段零效应通过（${e31Count} 单元）`
        : e31Error !== null
          ? `D33 失败：${e31Error}`
          : `D33 失败：语料单元只有 ${e31Count} 个`;
      results.E31 = { ok, summary, secs: pass1Secs };
    }
    if (refAcc !== null) {
      const res = refAcc.finish();
      results.E23 = { ok: res.ok, summary: res.summary, secs: pass1Secs };
    }
    if (skipAcc !== null) {
      const ev = skipAcc.evaluate();
      results.E34 = { ok: ev.ok, summary: ev.summary, secs: pass1Secs };
    }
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
          let vr: { verdict: Verdict; codes: string[]; asts: ModuleFile[] } | null = null;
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

            let vr: { verdict: Verdict; codes: string[]; asts: ModuleFile[] } | null = null;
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

function main(): number {
  const argv = process.argv.slice(2);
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

process.exit(main());
