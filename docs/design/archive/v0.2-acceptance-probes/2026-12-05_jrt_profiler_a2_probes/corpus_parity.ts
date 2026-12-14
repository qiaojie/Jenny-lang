// H01 / H02 / H03 —— JrtProfiler A2 全语料对拍留出探针（claude-acceptance，2026-12-06）
//
// 对规范语料 + 35 号 + seed_10 全部 accepted / rejected 单元：
//   H01 语义零入侵：关态（profile=false, emitProfileHooks=false）与开态（profile=true, emitProfileHooks=true,
//       targetModKeys = 单元自身文件模块键）逐条比对 TestOutcome（剥 profile）、rt.events、rt.minorEvents、rt.stepCount；
//       开态装载失败（生成 JS 语法错误等）单列。
//   H02 帧栈平衡：开态每条结果为 pass 的运行在 endTest 结算前 fnStack / loopStack 必须已空（残余帧 = 漏退栈）。
//   H03 Arena 守恒：源码含 arena 的单元，elide=on 与 elide=off（均开钩子）都 pass 时
//       arenaRtChecks(on) + arenaDynamicElidedHits(on) === arenaRtChecks(off)（wholeTest）。
//
// 用法：cd compiler && node ../docs/tests/2026-12-05_jrt_profiler_a2_probes/corpus_parity.ts [--only=子串]
import { statSync } from "node:fs";
import { join } from "node:path";
import { checkerVerdict, corpus35, seed10, specCorpus, type Unit } from "../../../compiler/src/backend/js/corpus.ts";
import { collectDecls, dependencyInputs, drive, load, runOne, type Loaded, type TestOutcome } from "../../../compiler/src/backend/js/run.ts";
import type { ModuleFile } from "../../../compiler/src/frontend/surface_ast.ts";

const only = process.argv.find((a) => a.startsWith("--only="))?.slice(7);

interface RunRes {
  readonly outs: TestOutcome[];
  readonly ld: Loaded | null;
  readonly loadErr: string | null;
  readonly residual: string[];
}

function exec(u: Unit, asts: ModuleFile[], on: boolean, elide: boolean): RunRes {
  const inputs = asts.map((ast) => ({ file: ast.span.file, ast }));
  let ld: Loaded;
  try {
    const dep = u.src !== undefined ? dependencyInputs(statSync(u.src).isDirectory() ? join(u.src, "case.jn") : u.src, inputs.map((i) => i.file)) : null;
    ld = load([...inputs, ...(dep?.extra ?? [])], 200_000, dep?.pkg ?? null, on ? { profile: true } : {}, on ? { emitProfileHooks: true, elideArenaChecks: elide } : { elideArenaChecks: elide });
  } catch (e) {
    return { outs: [], ld: null, loadErr: (e as Error).message.split("\n")[0]!, residual: [] };
  }
  const residual: string[] = [];
  let curName = "";
  if (on) {
    // 在 endTest 结算前探测残余帧（私有字段，运行期可读）
    const prof = (ld.rt as unknown as { prof: { endTest: (...a: unknown[]) => unknown; fnStack: unknown[]; loopStack: unknown[] } }).prof;
    const orig = prof.endTest.bind(prof);
    prof.endTest = (...a: unknown[]) => {
      if (a[0] === "pass" && (prof.fnStack.length > 0 || prof.loopStack.length > 0)) {
        residual.push(`${curName}: fn=${prof.fnStack.length} loop=${prof.loopStack.length}`);
      }
      return orig(...a);
    };
  }
  const target = on ? [...new Set(inputs.map((i) => ld.fileModKeys[i.file]).filter((x): x is string => x !== undefined))] : undefined;
  const d = collectDecls(asts);
  const outs: TestOutcome[] = [];
  for (const decl of d.fns.values()) {
    curName = decl.name;
    outs.push(drive(ld, decl, d, 0, target));
  }
  for (const t of ld.tests) {
    curName = t.name;
    outs.push(runOne(ld, t.name, t.fn, target));
  }
  return { outs, ld, loadErr: null, residual };
}

function strip(o: TestOutcome): unknown {
  const { profile: _p, ...rest } = o;
  return rest;
}

const units = [...specCorpus(), ...corpus35(), ...seed10()].filter((u) => only === undefined || u.id.includes(only));
let n = 0, mismatches = 0, loadOnlyOn = 0, residualUnits = 0, arenaUnits = 0, arenaPairs = 0, arenaBad = 0, arenaHitsTotal = 0, runs = 0;
const report: string[] = [];
for (const u of units) {
  const { verdict, asts } = checkerVerdict(u);
  if (verdict !== "accepted" && verdict !== "rejected") continue;
  n += 1;
  const off = exec(u, asts, false, false);
  const on = exec(u, asts, true, false);
  if (off.loadErr !== null || on.loadErr !== null) {
    if (off.loadErr === null && on.loadErr !== null) {
      loadOnlyOn += 1;
      report.push(`H01 装载仅开态失败 ${u.id}: ${on.loadErr}`);
    }
    continue;
  }
  runs += on.outs.length;
  const a = JSON.stringify(off.outs.map(strip));
  const b = JSON.stringify(on.outs.map(strip));
  const ev = JSON.stringify(off.ld!.rt.events) === JSON.stringify(on.ld!.rt.events);
  const mev = JSON.stringify(off.ld!.rt.minorEvents) === JSON.stringify(on.ld!.rt.minorEvents);
  const sc = off.ld!.rt.stepCount === on.ld!.rt.stepCount;
  if (a !== b || !ev || !mev || !sc) {
    mismatches += 1;
    report.push(`H01 不一致 ${u.id}: outcomes=${a === b} events=${ev} minor=${mev} steps=${off.ld!.rt.stepCount}/${on.ld!.rt.stepCount}`);
  }
  if (on.residual.length > 0) {
    residualUnits += 1;
    report.push(`H02 残余帧 ${u.id}: ${on.residual.join("; ")}`);
  }
  if (/\barena\b|BumpArena/.test(u.files.map((f) => f.text).join("\n"))) {
    arenaUnits += 1;
    const el = exec(u, asts, true, true);
    if (el.loadErr !== null) continue;
    for (let i = 0; i < Math.min(on.outs.length, el.outs.length); i++) {
      const p0 = on.outs[i]!, p1 = el.outs[i]!;
      if (p0.kind !== "pass" || p1.kind !== "pass" || p0.profile === undefined || p1.profile === undefined) continue;
      arenaPairs += 1;
      const s0 = p0.profile.wholeTest.t1.safetyChecks, s1 = p1.profile.wholeTest.t1.safetyChecks;
      arenaHitsTotal += s1.arenaDynamicElidedHits;
      if (s0.arenaDynamicElidedHits !== 0 || s1.arenaRtChecks + s1.arenaDynamicElidedHits !== s0.arenaRtChecks) {
        arenaBad += 1;
        report.push(`H03 守恒破缺 ${u.id}#${p0.name}: off=${s0.arenaRtChecks}(+${s0.arenaDynamicElidedHits}) on=${s1.arenaRtChecks}+${s1.arenaDynamicElidedHits}`);
      }
    }
  }
}
for (const r of report) console.log(r);
console.log(`单元 ${n}，开态运行 ${runs}；H01 不一致 ${mismatches}，仅开态装载失败 ${loadOnlyOn}；H02 残余帧单元 ${residualUnits}；H03 arena 单元 ${arenaUnits}、可比 pass 对 ${arenaPairs}、累计消检命中 ${arenaHitsTotal}、守恒破缺 ${arenaBad}`);
process.exitCode = mismatches + loadOnlyOn + residualUnits + arenaBad > 0 ? 1 : 0;
