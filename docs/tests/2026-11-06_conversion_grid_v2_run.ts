// 转换网格 v2 运行器（2026-11-06，claude-acceptance）。
// 用法：node --experimental-strip-types 2026-11-06_conversion_grid_v2_run.ts <compiler 目录> <cases 文件> [--seg S2] [--tsv 输出文件]
//   <compiler 目录>：被测编译器的 compiler/（导出副本或工作树均可）。
//   --seg S2：只统计标为 S2 的族；不给就统计全部。
// 分类：
//   符合：期望接受，实际接受、jrt pass 且返回值相同；期望拒绝，实际拒绝且含期望码。
//   码不符：期望拒绝，实际拒绝但不含期望码（fail-closed，单列）。
//   误拒：期望接受，实际拒绝。
//   漏报：期望拒绝，实际接受（再按 jrt 结论细分：运行干净 / 运行违例 / illtyped）。
//   运行违例、illtyped、返回值错：期望接受，实际接受，但 jrt 结论不对。
//   待定：条文没写清的格，只记录实际结果，不计入门禁。
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const [compilerDir, casesPath, ...rest] = process.argv.slice(2);
if (compilerDir === undefined || casesPath === undefined) {
  console.error("用法：<compiler 目录> <cases 文件> [--seg S2] [--tsv 输出文件]");
  process.exit(2);
}
const opt = (k: string): string | undefined => { const i = rest.indexOf(k); return i >= 0 ? rest[i + 1] : undefined; };
const segFilter = opt("--seg");
const tsvOut = opt("--tsv");
const root = resolve(compilerDir);
const corpus = await import(pathToFileURL(`${root}/src/backend/js/corpus.ts`).href);
const run = await import(pathToFileURL(`${root}/src/backend/js/run.ts`).href);

type Row = { id: string; fam: string; seg: string; exp: string; expArg: string; got: string; cls: string };
const rows: Row[] = [];
for (const b of readFileSync(casesPath, "utf8").split(/^\/\/# /m).slice(1)) {
  const nl = b.indexOf("\n");
  const [id, expStr, note] = b.slice(0, nl).split("|").map((s) => s.trim());
  const seg = (note ?? "").split("；")[0] ?? "";
  if (segFilter !== undefined && seg !== segFilter) continue;
  const [exp, ...ea] = (expStr ?? "").split(" ");
  const expArg = ea.join(" ");
  const text = b.slice(nl + 1);
  const parts = id!.split("/");
  const fam = parts[0] === "neg" ? `neg/${parts[1]}` : parts[0]!;
  let got = ""; let cls = "";
  try {
    const u = { id: id!, corpus: "spec_corpus", files: [{ name: "p.jn", text }], knownGap: false };
    const { verdict, codes, asts } = corpus.checkerVerdict(u);
    const cs = [...new Set((codes as string[]).map((c) => c.split("_")[0]))];
    if (verdict !== "accepted") {
      got = `拒绝 ${cs.join(",")}`;
      cls = exp === "接受" ? "误拒" : exp === "拒绝" ? (cs.includes(expArg) ? "符合" : "码不符") : "待定";
    } else {
      let kind = "loadfail"; let value = ""; let detail = "";
      try {
        const ld = run.load(asts.map((a: { span: { file: string } }) => ({ file: a.span.file, ast: a })), 50000);
        const d = run.collectDecls(asts);
        const o = run.driveRet(ld, d.fns.get("f"), d, 0);
        kind = o.outcome.kind; value = String(o.value); detail = String(o.outcome.detail ?? "").slice(0, 60);
      } catch (e) { detail = (e as Error).message.slice(0, 60); }
      got = `接受 ${kind} ${value} ${detail}`.trim();
      if (exp === "接受") cls = kind === "pass" ? (value === expArg ? "符合" : "返回值错") : kind === "violation" ? "运行违例" : kind === "illtyped" ? "illtyped" : `运行${kind}`;
      else if (exp === "拒绝") cls = kind === "violation" ? "漏报·运行违例" : kind === "illtyped" ? "漏报·illtyped" : "漏报·运行干净";
      else cls = "待定";
    }
  } catch (e) { got = `CRASH ${(e as Error).message.slice(0, 80)}`; cls = "崩溃"; }
  rows.push({ id: id!, fam, seg, exp, expArg, got, cls });
}

const CLS = ["符合", "码不符", "误拒", "漏报·运行干净", "漏报·运行违例", "漏报·illtyped", "运行违例", "illtyped", "返回值错", "崩溃", "待定"];
const byFam = new Map<string, Map<string, number>>();
for (const r of rows) {
  const m = byFam.get(r.fam) ?? new Map<string, number>();
  const k = CLS.includes(r.cls) ? r.cls : "其他";
  m.set(k, (m.get(k) ?? 0) + 1);
  byFam.set(r.fam, m);
}
const cols = [...CLS, "其他"].filter((c) => rows.some((r) => (CLS.includes(r.cls) ? r.cls : "其他") === c));
console.log(`| 族 | 段 | 格数 | ${cols.join(" | ")} |`);
console.log(`| :-- | :-: | --: | ${cols.map(() => "--:").join(" | ")} |`);
const tot = new Map<string, number>();
for (const [f, m] of byFam) {
  const seg = rows.find((r) => r.fam === f)!.seg;
  const n = [...m.values()].reduce((a, b) => a + b, 0);
  console.log(`| ${f} | ${seg} | ${n} | ${cols.map((c) => m.get(c) ?? 0).join(" | ")} |`);
  for (const [k, v] of m) tot.set(k, (tot.get(k) ?? 0) + v);
}
console.log(`| **合计** | | ${rows.length} | ${cols.map((c) => tot.get(c) ?? 0).join(" | ")} |`);
const gate = rows.filter((r) => r.cls !== "待定");
const bad = gate.filter((r) => r.cls !== "符合" && r.cls !== "码不符");
console.log(`\n门禁口径（不含待定）：${gate.length} 格，符合 ${gate.filter((r) => r.cls === "符合").length}，码不符 ${gate.filter((r) => r.cls === "码不符").length}，不符 ${bad.length}；` +
  `其中运行违例 ${rows.filter((r) => r.cls.includes("运行违例")).length}，illtyped ${rows.filter((r) => r.cls.includes("illtyped")).length}`);
if (tsvOut !== undefined) writeFileSync(tsvOut, rows.map((r) => [r.id, r.seg, `${r.exp} ${r.expArg}`, r.got, r.cls].join("\t")).join("\n") + "\n");
