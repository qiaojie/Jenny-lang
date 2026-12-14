// 验收探针：lower/ guardAuditReport 点位 vs gen.ts 实际发射的守卫点位（逐站点差分）
// 用法：node /tmp/acc2a/probe_guard_diff.ts <compilerDir> [--filter=gc] [--show=N]
import { pathToFileURL } from "node:url";
import { join } from "node:path";

const compilerDir = process.argv[2]!;
const show = Number(/--show=(\d+)/.exec(process.argv.join(" "))?.[1] ?? "20");
const imp = (p: string) => import(pathToFileURL(join(compilerDir, p)).href);

const corpus = await imp("src/backend/js/corpus.ts");
const lower = await imp("src/backend/lower/index.ts");
const coreLower = await imp("src/core/lower.ts");
const run = await imp("src/backend/js/run.ts");
const gen = await imp("src/backend/js/gen.ts");

const units = [...corpus.specCorpus(), ...corpus.corpus35(), ...corpus.seed10()];
let nUnits = 0, nAccepted = 0, nLowerThrow = 0, nGenFail = 0, nSame = 0, nDiff = 0;
let sitesGen = 0, sitesLower = 0;
const throws: string[] = [];
const diffs: string[] = [];
const kindCounts = new Map<string, number>();

const guardRe = /rt\.(gcEnterGuard|gcEnterMethodGuard|gcAssignWrite|gcIndexSet|gcAssignInPlace|gcCompoundAssign)\(([^;]*?)"([^"]+:\d+:\d+)"/g;

for (const u of units) {
  if (!u.files.some((f: { text: string }) => /\bgc\b/.test(f.text))) continue;
  nUnits++;
  const r = corpus.checkerVerdict(u);
  if (r.verdict !== "accepted") continue;
  nAccepted++;
  const inputs0 = r.asts.map((ast: { span: { file: string } }) => ({ file: ast.span.file, ast }));
  const { statSync } = await import("node:fs");
  const dep = u.src !== undefined ? run.dependencyInputs(statSync(u.src).isDirectory() ? join(u.src, "case.jn") : u.src, inputs0.map((i: { file: string }) => i.file)) : null;
  const allInputs = [...inputs0, ...(dep?.extra ?? [])];
  let code = "";
  try {
    code = gen.generateJs(allInputs, dep?.pkg ?? null, {}).code;
  } catch (e) {
    nGenFail++;
    continue;
  }
  let prog;
  try {
    const cores = allInputs.map((i: { ast: unknown }) => coreLower.coreOf(i.ast));
    prog = lower.lowerModuleGc(lower.buildLowerGcInput(cores));
  } catch (e) {
    nLowerThrow++;
    throws.push(`${u.id}: ${(e as Error).name}: ${(e as Error).message.split("\n")[0]}`);
    continue;
  }
  const genSites: string[] = [];
  for (const m of code.matchAll(guardRe)) genSites.push(`${m[1] === "gcEnterGuard" || m[1] === "gcEnterMethodGuard" ? "G" : "W"}@${m[3]}`);
  const lowSites: string[] = prog.guardAuditReport.entries.map((e: { kind: string; site: string }) => {
    kindCounts.set(e.kind, (kindCounts.get(e.kind) ?? 0) + 1);
    return `${e.kind === "write_checkpoint" ? "W" : "G"}@${e.site}`;
  });
  sitesGen += genSites.length; sitesLower += lowSites.length;
  const cnt = (xs: string[]) => { const m = new Map<string, number>(); for (const x of xs) m.set(x, (m.get(x) ?? 0) + 1); return m; };
  const g = cnt(genSites), l = cnt(lowSites);
  const keys = new Set([...g.keys(), ...l.keys()]);
  const delta: string[] = [];
  for (const k of [...keys].sort()) if ((g.get(k) ?? 0) !== (l.get(k) ?? 0)) delta.push(`${k} gen=${g.get(k) ?? 0} lower=${l.get(k) ?? 0}`);
  if (delta.length === 0) nSame++; else { nDiff++; diffs.push(`${u.id}: ${delta.join("; ")}`); }
}
console.log(`含 gc 单元 ${nUnits}，接受 ${nAccepted}；lower 抛错 ${nLowerThrow}；gen 失败 ${nGenFail}；点位一致 ${nSame}，不一致 ${nDiff}；gen 守卫 ${sitesGen}，lower 条目 ${sitesLower}`);
console.log(`lower kind 分布：${[...kindCounts].map(([k, v]) => `${k}=${v}`).join(", ")}`);
for (const t of throws.slice(0, show)) console.log(`THROW ${t}`);
for (const d of diffs.slice(0, show)) console.log(`DIFF ${d}`);
