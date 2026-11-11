// 打印入口函数的返回值（jenny run 只报 pass / fail）。用法：cd compiler && node ../docs/tests/2026-11-11_nullable_slice_probes/probe_ret.ts <file.jn> [fn=main]
import { readFileSync } from "node:fs";
import { parseSource, load, collectDecls, driveRet } from "../../../compiler/src/backend/js/run.ts";
const file = process.argv[2]!;
const fnName = process.argv[3] ?? "main";
const { inputs, parseErrors } = parseSource(readFileSync(file, "utf8"), file);
if (parseErrors.length > 0) { console.log(parseErrors.join("\n")); process.exit(1); }
const ld = load(inputs);
const d = collectDecls(inputs.map((i) => i.ast));
const decl = inputs.flatMap((i) => i.ast.items).find((x) => x.kind === "FnDecl" && x.name === fnName);
if (decl === undefined || decl.kind !== "FnDecl") { console.log(`没有函数 ${fnName}`); process.exit(1); }
const r = driveRet(ld, decl, d);
console.log(`${r.outcome.kind} ${r.outcome.detail} value=${r.value}`);
