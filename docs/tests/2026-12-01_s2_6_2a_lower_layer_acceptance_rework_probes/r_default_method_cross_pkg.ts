import { corpus, lower, coreLower, gen } from "./h.ts";
import { pathToFileURL } from "node:url"; import { join } from "node:path"; import { readFileSync } from "node:fs";
const run = await import(pathToFileURL(join(process.env.CD!, "src/backend/js/run.ts")).href);
const guardRe = /rt\.(gcEnterGuard|gcEnterMethodGuard|gcAssignWrite|gcIndexSet|gcAssignInPlace|gcCompoundAssign)\(([^;]*?)"([^"]+:\d+:\d+)"/g;
for (const v of (process.env.VS ?? "q,m").split(",")) {
  const dir = `/tmp/acc2a/pkg/${v}`;
  const u = { id: v, corpus: "spec_corpus", files: [{ name: "case.jn", text: readFileSync(join(dir, "case.jn"), "utf8") }], knownGap: false, src: dir };
  const r = corpus.checkerVerdict(u);
  if (r.verdict !== "accepted") { console.log(v, "NOT ACCEPTED", r.codes); continue; }
  const inputs0 = r.asts.map((ast: any) => ({ file: ast.span.file, ast }));
  const dep = run.dependencyInputs(join(dir, "case.jn"), inputs0.map((i: any) => i.file));
  const all = [...inputs0, ...dep.extra];
  const js = gen.generateJs(all, dep.pkg, {}).code;
  try {
    const prog = lower.lowerModuleGc(lower.buildLowerGcInput(all.map((i: any) => coreLower.coreOf(i.ast))));
    const n = [...prog.defaultMethodPlans.values()].reduce((a: number, m: any) => a + m.size, 0);
    console.log(v, "gen守卫", [...js.matchAll(guardRe)].map((m) => m[3].replace(/.*\//, "")), "lower", prog.guardAuditReport.entries.map((e: any) => `${e.kind}@${e.site.replace(/.*\//, "")}/${e.fnName}`), "默认方法计划数", n);
  } catch (e) { console.log(v, "LOWER THROW", (e as Error).message); }
}
