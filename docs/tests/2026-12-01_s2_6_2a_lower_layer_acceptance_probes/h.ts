import { pathToFileURL } from "node:url";
import { join } from "node:path";
export const cd = process.env.CD!;
const imp = (p: string) => import(pathToFileURL(join(cd, p)).href);
export const corpus = await imp("src/backend/js/corpus.ts");
export const lower = await imp("src/backend/lower/index.ts");
export const coreLower = await imp("src/core/lower.ts");
export const gen = await imp("src/backend/js/gen.ts");
export function lowerSrc(files: { name: string; text: string }[], src?: string) {
  const r = corpus.checkerVerdict({ id: "p", corpus: "spec_corpus", files, knownGap: false, ...(src ? { src } : {}) });
  if (r.verdict !== "accepted") throw new Error("not accepted: " + r.verdict + " " + r.codes.join(","));
  const inputs = r.asts.map((ast: any) => ({ file: ast.span.file, ast }));
  gen.generateJs(inputs, null, {}); // 与 gen.ts 同序装名字表
  const cores = inputs.map((i: any) => coreLower.coreOf(i.ast));
  return { cores, prog: lower.lowerModuleGc(lower.buildLowerGcInput(cores)) };
}
export function fnPlan(res: any, name: string) {
  for (const c of res.cores) for (const it of c.items) {
    if (it.kind === "FnDecl" && it.name === name) return res.prog.fnPlans.get(it);
    if (it.kind === "ImplDecl") for (const m of it.members) if (m.kind === "FnDecl" && m.name === name) return res.prog.fnPlans.get(m);
  }
  throw new Error("no fn " + name);
}
export function show(res: any, plan: any) {
  return {
    direct: plan.directSlots.map((s: any) => `${s.name}:${s.kind}${s.isBorrowedParam ? ":B" : ""}${s.isMutParam ? ":M" : ""}`),
    comp: plan.compositeRoots.map((c: any) => `${c.name}:${c.hostKind}:${JSON.stringify(res.prog.typeTable[c.typeIdx]?.desc)}`),
    ret: plan.returnTransitRoot,
    temps: [...plan.tempRootByExpr.values()].length,
    sp: plan.safepoints.map((s: any) => `${s.reason ?? s.kind}@${s.site ?? (s.span ? s.span.startLine : "?")}`),
  };
}
