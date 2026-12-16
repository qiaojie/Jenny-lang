// 多文件蜕变探针：把目录型语料（正例与反例）里被调用的自由 fn / 固有 impl 方法在 .jn 与 .jni 两侧同步改成 `@spin fn`，比较改写前后的错误码集合。
// 用法：复制到导出副本 compiler/ 下运行 node meta_spin_pkg.ts <输出目录>（只写输出目录）
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { checkFile } from "./src/check_file.ts";
const root = "tests/spec_corpus", out = process.argv[2]!; mkdirSync(out, { recursive: true });
const codes = (f: string): Set<string> => {
  const o = new Set<string>();
  try {
    const r = checkFile(f, false);
    for (const s of r.current.segs) for (const d of s.diagnostics) if (d.code) o.add(d.code.slice(0, 5));
    for (const p of r.paired) if (p.diag.code) o.add(p.diag.code.slice(0, 5));
  } catch (e) { o.add("THROW " + String(e).slice(0, 120)); }
  return o;
};
const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(join(d, e.name)) : /\.jni?$/.test(e.name) ? [join(d, e.name)] : []);
let n = 0, same = 0; const rows: string[] = [];
for (const c of readdirSync(root).filter((x) => /^[EW]\d{4}$/.test(x)).sort()) for (const d of readdirSync(join(root, c), { withFileTypes: true })) {
  if (!d.isDirectory() || !existsSync(join(root, c, d.name, "case.jn"))) continue;
  const src = join(root, c, d.name), dst = join(out, d.name);
  rmSync(dst, { recursive: true, force: true }); cpSync(src, dst, { recursive: true });
  const files = walk(dst), text = files.map((f) => readFileSync(f, "utf8"));
  if (text.some((t) => /@spin|const fn|iter fn|decreases/.test(t))) continue;
  const all = text.join("\n"), decl = /^(\s*)((?:pub |pkg )?)fn (\w+)/;
  const uses = (nm: string) => [...all.matchAll(new RegExp(`(?<!fn )\\b${nm}\\b(?=\\s*[(<,;)\\n])`, "g"))].length;
  let changed = 0;
  files.forEach((f, i) => {
    let impl: "top" | "inh" | "no" = "top";
    const t = text[i]!.split("\n").map((l) => {
      if (/^impl\b/.test(l)) { impl = / for /.test(l) ? "no" : "inh"; if (/\}\s*$/.test(l)) { impl = "top"; } return l; }
      if (/^(pub |pkg )?(trait|struct|enum|error)\b/.test(l)) { impl = /\}\s*$/.test(l) ? "top" : "no"; return l; }
      if (/^\}/.test(l)) { impl = "top"; return l; }
      const m = decl.exec(l); if (!m || m[3] === "main" || impl === "no" || (impl === "top" && m[1] !== "")) return l;
      if (uses(m[3]!) < 1) return l;
      changed++; return `${m[1]}${m[2]}@spin ${l.slice(m[1]!.length + m[2]!.length)}`;
    }).join("\n");
    writeFileSync(f, t);
  });
  if (!changed) continue; n++;
  const a = codes(join(src, "case.jn")), b = codes(join(dst, "case.jn"));
  const lost = [...a].filter((x) => !b.has(x)), extra = [...b].filter((x) => !a.has(x) && x !== "W0309");
  if (!lost.length && !extra.length) same++; else rows.push(`${lost.length ? "LOST " + lost : ""} ${extra.length ? "EXTRA " + extra : ""}\t${c}/${d.name}`);
}
console.log({ n, same }); console.log(rows.sort().join("\n"));
