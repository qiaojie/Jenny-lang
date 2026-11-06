// R15 S4 语法糖变异（claude-code，2026-11-06）：找出基准对括号、字段简写敏感的写法，并检验 S4 的 Core 是否等同于去糖形态。
// 用法（在任一编译器副本的 compiler/ 下）：
//   node --experimental-strip-types <本文件> <compiler 目录> paren <输出.cases> [每个种子的变异数=4]
//   node --experimental-strip-types <本文件> <compiler 目录> shorthand <输出.cases>
// paren：从语料与 docs/tests/*.cases 取种子，随机挑一个表达式套括号；同时写 <输出>.orig（同一种子不加括号、经同一打印器输出，
//   比较时用它，避免打印器自身的差异，如类型 `([]i64)?` 打印成 `[]i64?`）。
// shorthand：把每个 `{ f: e }` 字段初始化改成简写 `{ f }`（同名者语义不变，异名者变成引用同名绑定）。
// 比较：用 tools/zero_diff.ts 的 `--dump <副本根> <输出> <输入目录> probe` 分别在两版上测量，逐条比较结论、码与 jrt。
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const [comp, mode, outFile, perSeedS] = process.argv.slice(2);
const corpus = await import(`${comp}/src/backend/js/corpus.ts`);
const run = await import(`${comp}/src/backend/js/run.ts`);
const { printModule } = await import(`${comp}/src/frontend/ast_printer.ts`);
const EXPR = new Set(["LiteralExpr", "IdentExpr", "SelfExpr", "ResultExpr", "NullExpr", "OldExpr", "UnaryExpr", "OwnExpr", "BinaryExpr", "IsTestExpr", "DivergeExpr", "CallExpr", "IndexExpr", "FieldExpr", "OptChainExpr", "PropagateExpr", "AwaitExpr", "CastExpr", "TypeQueryExpr", "PipeExpr", "CatchExpr", "IfExpr", "MatchExpr", "ClosureExpr", "ConstructExpr", "NewExpr", "ArrayLitExpr", "GroupExpr", "TupleExpr", "SpinExpr"]);
let seed = 20261107;
const rnd = (): number => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
const texts: string[] = [];
for (const u of [...corpus.specCorpus(), ...corpus.corpus35(), ...corpus.seed10()]) for (const f of u.files) if (f.name.endsWith(".jn")) texts.push(f.text);
const tdir = join(comp, "../docs/tests");
for (const n of readdirSync(tdir).filter((x) => x.endsWith(".cases") && !x.includes("s4_sugar"))) {
  for (const part of readFileSync(join(tdir, n), "utf8").split(/\n(?=\/\/# )/)) if (part.startsWith("//# ")) texts.push(part.slice(part.indexOf("\n") + 1));
}
const out: string[] = []; const origs: string[] = []; let k = 0;
const collect = (root: unknown, pred: (o: Record<string, unknown>) => boolean): [Record<string, unknown>, string, number | null][] => {
  const slots: [Record<string, unknown>, string, number | null][] = [];
  const walk = (o: unknown): void => {
    if (o === null || typeof o !== "object") return;
    if (Array.isArray(o)) { o.forEach(walk); return; }
    for (const [key, v] of Object.entries(o as Record<string, unknown>)) {
      if (key === "span") continue;
      if (Array.isArray(v)) v.forEach((x, i) => { if (x && typeof x === "object" && pred(x as Record<string, unknown>)) slots.push([o as Record<string, unknown>, key, i]); walk(x); });
      else if (v && typeof v === "object") { if (pred(v as Record<string, unknown>)) slots.push([o as Record<string, unknown>, key, null]); walk(v); }
    }
  };
  walk(root);
  return slots;
};
for (const t of texts) {
  const p = run.parseSource(t, "p.jn");
  if (p.parseErrors.length > 0 || p.inputs.length !== 1) continue;
  const base = p.inputs[0].ast;
  if (mode === "paren") {
    for (let r = 0; r < Number(perSeedS ?? "4"); r++) {
      const ast = structuredClone(base);
      const slots = collect(ast, (o) => EXPR.has(o.kind as string));
      if (slots.length === 0) break;
      const [o, key, i] = slots[Math.floor(rnd() * slots.length)]!;
      const inner = (i === null ? o[key] : (o[key] as unknown[])[i]) as { kind: string; span: unknown };
      const g = { kind: "GroupExpr", inner, span: inner.span };
      if (i === null) o[key] = g; else (o[key] as unknown[])[i] = g;
      let text: string;
      try { text = printModule(ast); } catch { continue; }
      out.push(`//# PF${k} | ${inner.kind}@${key}\n${text}`);
      origs.push(`//# PF${k++} | orig\n${printModule(structuredClone(base))}`);
    }
  } else {
    const n = collect(base, (o) => o.kind === "FieldInit").length;
    for (let idx = 0; idx < n; idx++) {
      const ast = structuredClone(base);
      const [o, key, i] = collect(ast, (x) => x.kind === "FieldInit")[idx]!;
      const fi = (i === null ? o[key] : (o[key] as unknown[])[i]) as { name: string; value: unknown };
      if (fi.value === null) continue;
      fi.value = null;
      let text: string;
      try { text = printModule(ast); } catch { continue; }
      out.push(`//# SF${k++} | ${fi.name}\n${text}`);
    }
  }
}
writeFileSync(outFile, out.join("\n") + "\n");
if (mode === "paren") writeFileSync(outFile + ".orig", origs.join("\n") + "\n");
console.log(`变异 ${out.length} 条`);
