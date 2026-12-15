// 蜕变探针：把语料正例中被调用的顶层 `fn` 机械改成 `@spin fn`，对比两版诊断。用法：复制到导出副本 compiler/ 下，node meta_spin.ts <输出目录>（只写输出目录）
import { readdirSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { checkFile } from "./src/check_file.ts";
const root = "tests/spec_corpus";
const out = process.argv[2]!; mkdirSync(out, { recursive: true });
const codes = (f: string): string[] => {
  const r = checkFile(f, false);
  const o: string[] = [];
  for (const s of r.current.segs) for (const d of s.diagnostics) if (d.code) o.push(d.code.slice(0, 5) + "|" + d.message.slice(0, 160));
  for (const p of r.paired) if (p.diag.code) o.push(p.diag.code.slice(0, 5) + "|" + p.diag.message.slice(0, 160));
  return o;
};
let n = 0, same = 0; const diffs: string[] = []; const hist = new Map<string, number>();
for (const dir of readdirSync(root).sort()) {
  let fs: string[]; try { fs = readdirSync(join(root, dir)); } catch { continue; }
  for (const f of fs.sort()) {
    if (!/-P\d+\.jn$/.test(f)) continue;
    const src = readFileSync(join(root, dir, f), "utf8");
    if (src.includes("```") || /@spin|const fn|iter fn/.test(src) || !/mode: run/.test(src)) continue;
    let changed = 0;
    const conv = src.split("\n").map((l) => {
      const m = /^fn (\w+)/.exec(l);
      if (!m || m[1] === "main") return l;
      const uses = src.match(new RegExp(`\\b${m[1]}\\b`, "g"))!.length;
      if (uses < 2) return l;
      changed++; return "@spin " + l;
    }).join("\n");
    if (!changed) continue;
    const p = join(out, f);
    writeFileSync(p, conv);
    n++;
    let a: string[], b: string[];
    try { a = codes(join(root, dir, f)); } catch (e) { a = ["THROW " + e]; }
    try { b = codes(p); } catch (e) { b = ["THROW " + String(e).slice(0, 300)]; }
    const sa = new Set(a.map((x) => x.slice(0, 5))), extra = b.filter((x) => !sa.has(x.slice(0, 5)) && !x.startsWith("W0309"));
    if (extra.length === 0) { same++; continue; }
    const c = [...new Set(extra.map((x) => x.slice(0, 5)))].join(",");
    hist.set(c, (hist.get(c) ?? 0) + 1);
    diffs.push(`${f}\t${extra[0]}`);
  }
}
console.log({ n, same }); console.log([...hist].sort((x, y) => y[1] - x[1]));
console.log(diffs.join("\n"));
