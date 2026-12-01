import { readFileSync } from "node:fs";
const root = process.argv[2]!;
const run = await import(`${root}/compiler/src/backend/js/run.ts`);
const gen = await import(`${root}/compiler/src/backend/js/gen.ts`);
const guards = await import(`${root}/compiler/src/backend/lower/gc_guards.ts`);
const f = process.argv[3]!;
const { inputs } = run.parseSource(readFileSync(f, "utf8"), f);
const r = gen.generateJs(inputs, null);
for (const [k, p] of r.gcLower.fnPlans) if ((k as any).name === "main") {
  console.log("ownConsumed:", p.ownConsumedArgExprs.size, "tempRoots:", p.tempRootByExpr.size);
}
const mainFn = inputs[0].ast.items.find((x: any) => x.kind === "FnDecl" && x.name === "main");
const call = JSON.stringify(mainFn.body, (k, v) => (k === "span" ? undefined : v)).slice(0, 0);
const ret = mainFn.body.stmts?.[0] ?? mainFn.body.items?.[0];
console.log("callee kind:", ret?.value?.callee?.kind, "declKey:", ret?.value?.callee?.declKey, "target:", ret?.value?.callee?.target?.kind, ret?.value?.callee?.target?.name, "callee.ty:", JSON.stringify(ret?.value?.callee?.ty)?.slice(0, 80));
