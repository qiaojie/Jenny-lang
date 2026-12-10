// 验收线：用 <仓库根> 的编译器对文件清单逐个生成 C99 产物（tests 入口，64/32 位 × cyclic/rc_only），
// 同时取 --dump-lower 摘要与 lowerModuleGc 确定性快照，输出哈希；哈希前把命令行给出的各仓库根替换成 <root>。
// 用法：node lower_hash.ts <仓库根> <清单文件> <输出文件> [要归一化的其他仓库根 ...]
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const [side, list, out, ...others] = process.argv.slice(2) as [string, string, string, ...string[]];
const roots = [side, ...others].sort((a, b) => b.length - a.length);
const R = (s: string): string => roots.reduce((acc, r) => acc.split(r).join("<root>"), s);
const h = (s: string): string => createHash("sha256").update(R(s)).digest("hex").slice(0, 16);
const cf = await import(join(side, "compiler/src/check_file.ts"));
const c99 = await import(join(side, "compiler/src/backend/c99/index.ts"));
const lower = await import(join(side, "compiler/src/backend/lower/index.ts"));
const isAst = (o: any): boolean => o !== null && typeof o === "object" && typeof o.kind === "string" && typeof o.span === "object";
const tag = (o: any): string => `${o.kind}@${o.span.file}:${o.span.startLine}:${o.span.startCol}`;
function ser(v: any, st: Set<any>, top = false): any {
  if (v === null || v === undefined) return null;
  if (typeof v === "function") return "<fn>";
  if (typeof v !== "object") return typeof v === "bigint" ? String(v) : v;
  if (!top && isAst(v)) return { $ast: tag(v) };
  if (st.has(v)) return "<cycle>";
  st.add(v);
  let r: any;
  if (v instanceof Map) r = { $map: [...v.entries()].map(([k, x]) => [isAst(k) ? tag(k) : ser(k, st), ser(x, st)]) };
  else if (v instanceof Set) r = { $set: [...v].map((x) => (isAst(x) ? tag(x) : ser(x, st))) };
  else if (Array.isArray(v)) r = v.map((x) => ser(x, st));
  else { r = {}; for (const k of Object.keys(v)) if (k !== "predIndex") r[k] = ser(v[k], st); }
  st.delete(v);
  return r;
}
const err = (e: unknown): string => "ERR:" + R(String((e as Error)?.message ?? e).split("\n")[0]!);
const lines: string[] = [];
for (const entry of readFileSync(list, "utf8").trim().split("\n")) {
  const rec: Record<string, string> = { entry: R(entry) };
  for (const bits of [8, 4] as const) {
    try {
      const prep = cf.prepareCheckedCoreProgram(entry, { targetPtrBytes: bits });
      if (prep.totalErrors > 0) { rec[`p${bits}`] = "CHECKERR"; continue; }
      const input = { files: prep.coreFiles, blueprintFiles: prep.blueprintFiles, entryBlueprintFiles: prep.entryBlueprintFiles, entryFile: entry, targetPtrBytes: bits };
      try { rec[`dump${bits}`] = "OK:" + h(c99.dumpLowerSummary(input, {})); } catch (e) { rec[`dump${bits}`] = err(e); }
      for (const pol of ["cyclic", "rc_only"] as const) {
        for (const mode of ["main", "tests"] as const) {
          try {
            const cg = c99.generateC99Program(input, { gcPolicy: pol, ...(mode === "tests" ? { entryMode: { kind: "tests" }, buildTarget: "test" } : {}) });
            rec[`${mode}${bits}_${pol}`] = "OK:" + h(JSON.stringify({ c: cg.cSource, hd: cg.headers, u: cg.units, b: cg.buildCfgHeader, l: cg.lowerDump, t: cg.tests, s: cg.shadowPlanCoverages }));
          } catch (e) { rec[`${mode}${bits}_${pol}`] = err(e); }
        }
        if (bits === 8) {
          try { rec[`gc_${pol}`] = "OK:" + h(JSON.stringify(ser(lower.lowerModuleGc(lower.buildLowerGcInput(prep.coreFiles, { gcPolicy: pol })), new Set(), true))); }
          catch (e) { rec[`gc_${pol}`] = err(e); }
        }
      }
    } catch (e) { rec[`p${bits}`] = err(e); }
  }
  lines.push(JSON.stringify(rec));
}
writeFileSync(out, lines.join("\n") + "\n");
