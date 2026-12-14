// 验收探针：对截获源码（单文件）逐个跑 gen.ts 与 lower/，比对守卫点位
import { pathToFileURL } from "node:url";
import { join } from "node:path";
import { readFileSync } from "node:fs";
const cd = process.argv[2]!; const rec = process.argv[3]!;
const show = Number(/--show=(\d+)/.exec(process.argv.join(" "))?.[1] ?? "30");
const imp = (p: string) => import(pathToFileURL(join(cd, p)).href);
const corpus = await imp("src/backend/js/corpus.ts"); const lower = await imp("src/backend/lower/index.ts");
const coreLower = await imp("src/core/lower.ts"); const gen = await imp("src/backend/js/gen.ts");
const guardRe = /rt\.(gcEnterGuard|gcEnterMethodGuard|gcAssignWrite|gcIndexSet|gcAssignInPlace|gcCompoundAssign)\(([^;]*?)"([^"]+:\d+:\d+)"/g;
let n = 0, acc = 0, thr = 0, same = 0, diff = 0, sg = 0, sl = 0, genFail = 0;
const out: string[] = []; const throws: string[] = [];
const kinds = new Map<string, number>();
for (const line of readFileSync(rec, "utf8").split("\n")) {
  if (line.trim() === "") continue;
  const { file, text } = JSON.parse(line);
  if (!/\bgc\b/.test(text) || !file.endsWith(".jn")) continue;
  n++;
  const r = corpus.checkerVerdict({ id: file, corpus: "spec_corpus", files: [{ name: file, text }], knownGap: false });
  if (r.verdict !== "accepted") continue;
  acc++;
  const inputs = r.asts.map((ast: any) => ({ file: ast.span.file, ast }));
  let code = "";
  try { code = gen.generateJs(inputs, null, {}).code; } catch { genFail++; continue; }
  let prog;
  try { prog = lower.lowerModuleGc(lower.buildLowerGcInput(inputs.map((i: any) => coreLower.coreOf(i.ast)))); }
  catch (e) { thr++; throws.push(`${file}: ${(e as Error).message.split("\n")[0]}`); continue; }
  const g = new Map<string, number>(), l = new Map<string, number>();
  for (const m of code.matchAll(guardRe)) { const k = `${m[1]!.startsWith("gcEnter") ? "G" : "W"}@${m[3]!.replace(/:\d+$/, "")}`; g.set(k, (g.get(k) ?? 0) + 1); sg++; }
  for (const e of prog.guardAuditReport.entries) { const k = `${e.kind === "write_checkpoint" ? "W" : "G"}@${e.site.replace(/:\d+$/, "")}`; l.set(k, (l.get(k) ?? 0) + 1); sl++; kinds.set(e.kind, (kinds.get(e.kind) ?? 0) + 1); }
  const d: string[] = [];
  for (const k of [...new Set([...g.keys(), ...l.keys()])].sort()) if ((g.get(k) ?? 0) !== (l.get(k) ?? 0)) d.push(`${k} gen=${g.get(k) ?? 0} lower=${l.get(k) ?? 0}`);
  if (d.length === 0) same++; else { diff++; out.push(`${file}: ${d.join("; ")}`); }
}
console.log(`含 gc 源 ${n}，接受 ${acc}；gen 失败 ${genFail}；lower 抛错 ${thr}；一致 ${same}，不一致 ${diff}；gen 守卫 ${sg}，lower 条目 ${sl}`);
console.log(`lower kind：${[...kinds].map(([k, v]) => `${k}=${v}`).join(", ")}`);
for (const t of throws.slice(0, show)) console.log("THROW " + t);
for (const t of out.slice(0, show)) console.log("DIFF " + t);
