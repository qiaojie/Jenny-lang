// 用法：node decl_only.ts <树根> <文件…> —— 只跑 lex + parse + coreOf + checkDeclRules（不进下游所有权检查），
// 打印诊断码多重集或 RangeError 发生的首个栈帧，用于把 decl_check 与下游递归深度分开定位（D139 口径）
import { readFileSync } from "node:fs";
import { basename, resolve } from "node:path";
const root = resolve(process.argv[2]!);
const src = (p: string) => import(`${root}/compiler/src/${p}`);
const { lex } = await src("frontend/lexer.ts");
const { parseTokens } = await src("frontend/rd_parser.ts");
const { coreOf } = await src("core/lower.ts");
const { checkDeclRules } = await src("verify/decl_check.ts");
const { resetCompilerState } = await src("state_reset.ts");
for (const f of process.argv.slice(3)) {
  let out: string;
  try {
    resetCompilerState();
    const lx = lex(readFileSync(f, "utf8"), basename(f));
    const pr = parseTokens(lx.tokens, basename(f));
    const core = coreOf(pr.file);
    const t0 = performance.now();
    const ds = checkDeclRules(core, []) as { code: string }[];
    const ms = Math.round(performance.now() - t0);
    const m = new Map<string, number>();
    for (const d of ds) m.set(d.code, (m.get(d.code) ?? 0) + 1);
    out = ([...m].sort().map(([c, n]) => `${c}×${n}`).join(" ") || "0诊断") + ` (${ms}ms)`;
  } catch (e) {
    const err = e as Error;
    const frame = (err.stack ?? "").split("\n").find((l) => l.includes("/compiler/src/")) ?? "";
    out = `${err.name}: ${frame.replace(/.*\/compiler\/src\//, "").replace(/\)$/, "")}`;
  }
  console.log(`${basename(f)} | ${out}`);
}
