// 验收线全语料双树零差异采集（规范语料 + seed_10 + 35 号，共 3327 单元）：
// 每单元取 JS 后端产物 / 不支持清单 / GC 守卫审计报告 / jrt 侧 lowerModuleGc 快照；接受且可定位的单元另取
// --dump-lower（64/32 位）、C99 产物（main 入口，64/32 位 × cyclic/rc_only）与 lowerModuleGc 快照（cyclic/rc_only）的哈希。
// 用法：node corpus_hash.ts <仓库根> <输出文件> [要归一化的其他仓库根 ...]；两侧输出直接 cmp。
// 注意：多模块单元的名字修饰哈希含入口绝对路径，跨仓库会有路径噪声，需用 lower_hash.ts 以同一输入路径复核。
import { createHash } from "node:crypto";
import { statSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
const side = process.argv[2]!;
const outFile = process.argv[3]!;
const roots = [side, ...process.argv.slice(4)].sort((a, b) => b.length - a.length);
const comp = join(side, "compiler");
const corpus = await import(join(comp, "src/backend/js/corpus.ts"));
const run = await import(join(comp, "src/backend/js/run.ts"));
const gen = await import(join(comp, "src/backend/js/gen.ts"));
const cf = await import(join(comp, "src/check_file.ts"));
const c99 = await import(join(comp, "src/backend/c99/index.ts"));
const lower = await import(join(comp, "src/backend/lower/index.ts"));
const norm = (s: string): string => roots.reduce((acc, r) => acc.split(r).join("<root>"), s);
const h = (s: string): string => createHash("sha256").update(norm(s)).digest("hex").slice(0, 16);
const isAst = (o: any): boolean => o !== null && typeof o === "object" && typeof o.kind === "string" && o.span !== undefined && typeof o.span === "object";
const astTag = (o: any): string => `${o.kind}@${o.span.file ?? ""}:${o.span.line ?? o.span.start?.line ?? ""}:${o.span.col ?? o.span.start?.col ?? ""}:${o.span.offset ?? o.span.start?.offset ?? ""}`;
function ser(v: any, stack: Set<any>, top = false): any {
  if (v === null || v === undefined) return v ?? null;
  if (typeof v === "function") return "<fn>";
  if (typeof v !== "object") return v;
  if (!top && isAst(v)) return { $ast: astTag(v) };
  if (stack.has(v)) return "<cycle>";
  stack.add(v);
  let r: any;
  if (v instanceof Map) r = { $map: [...v.entries()].map(([k, x]) => [isAst(k) ? astTag(k) : ser(k, stack), ser(x, stack)]) };
  else if (v instanceof Set) r = { $set: [...v].map((x) => (isAst(x) ? astTag(x) : ser(x, stack))) };
  else if (Array.isArray(v)) r = v.map((x) => ser(x, stack));
  else { r = {}; for (const k of Object.keys(v)) { if (k === "predIndex") continue; r[k] = ser(v[k], stack); } }
  stack.delete(v);
  return r;
}
const snap = (x: any): string => JSON.stringify(ser(x, new Set(), true));
const units = [...corpus.specCorpus(), ...corpus.seed10(), ...corpus.corpus35()];
const lines: string[] = [];
const err = (e: any): string => norm(`ERR:${e?.constructor?.name}:${String(e?.message ?? e).slice(0, 300)}`);
let n = 0;
for (const u of units) {
  const rec: Record<string, string> = {};
  let cv: any;
  try { cv = corpus.checkerVerdict(u); } catch (e) { rec.check = err(e); lines.push(JSON.stringify({ id: `${u.corpus}:${u.id}`, ...rec })); continue; }
  rec.verdict = cv.verdict;
  if (cv.verdict === "parse" || cv.verdict === "vnext") { lines.push(JSON.stringify({ id: `${u.corpus}:${u.id}`, ...rec })); continue; }
  // JS 后端（jrt 共用 lowerModuleGc）
  try {
    const inputs = cv.asts.map((ast: any) => ({ file: ast.span.file, ast }));
    const dep = u.src !== undefined ? run.dependencyInputs(statSync(u.src).isDirectory() ? join(u.src, "case.jn") : u.src, inputs.map((i: any) => i.file)) : null;
    const g = gen.generateJs([...inputs, ...(dep?.extra ?? [])], dep?.pkg ?? null, {});
    rec.js = h(g.code);
    rec.jsUnsup = h(JSON.stringify(g.unsupported));
    rec.jsAudit = h(snap(g.gcGuardAuditReport));
    rec.jsLower = g.gcLower ? h(snap(g.gcLower)) : "null";
  } catch (e) { rec.js = err(e); }
  // C99 后端（仅接受且磁盘可定位的单元）
  if (cv.verdict === "accepted" && u.src !== undefined) {
    const entry = statSync(u.src).isDirectory() ? join(u.src, "case.jn") : u.src;
    if (existsSync(entry)) {
      for (const bits of [8, 4] as const) {
        try {
          const prep = cf.prepareCheckedCoreProgram(entry, { targetPtrBytes: bits });
          if (prep.totalErrors > 0) { rec[`c${bits}`] = `CHECKERR:${prep.totalErrors}`; continue; }
          const input = { files: prep.coreFiles, blueprintFiles: prep.blueprintFiles, entryBlueprintFiles: prep.entryBlueprintFiles, entryFile: entry, targetPtrBytes: bits };
          try { rec[`dump${bits}`] = h(c99.dumpLowerSummary(input, {})); } catch (e) { rec[`dump${bits}`] = err(e); }
          for (const pol of ["cyclic", "rc_only"] as const) {
            try {
              const cg = c99.generateC99Program(input, { gcPolicy: pol });
              rec[`c${bits}_${pol}`] = h(JSON.stringify({ c: cg.cSource, hd: cg.headers, u: cg.units, b: cg.buildCfgHeader, l: cg.lowerDump, t: cg.tests, s: cg.shadowPlanCoverages }));
            } catch (e) { rec[`c${bits}_${pol}`] = err(e); }
            if (bits === 8) {
              try {
                const lg = lower.lowerModuleGc(lower.buildLowerGcInput(prep.coreFiles, { gcPolicy: pol }));
                rec[`gc_${pol}`] = h(snap(lg));
              } catch (e) { rec[`gc_${pol}`] = err(e); }
            }
          }
        } catch (e) { rec[`c${bits}`] = err(e); }
      }
    }
  }
  lines.push(JSON.stringify({ id: `${u.corpus}:${u.id}`, ...rec }));
  n++;
}
writeFileSync(outFile, lines.join("\n") + "\n");
console.log(`units=${units.length} processed=${n}`);
