// 验收探针（T-20261205-spec-clean-3-domains）：R/C 正式章与候选卷跨章、章内 § 节号存在性检查。
// 用法：node xref_check.mjs <仓库根> R10 R11 R12 R13
import fs from 'fs'; import path from 'path';
const root = process.argv[2];
const dirs = {R: path.join(root,'docs/design/specs/reference'), C: path.join(root,'docs/design/specs/candidate')};
const files = {};
for (const [k,d] of Object.entries(dirs)) for (const f of fs.readdirSync(d)) { const m = f.match(/^(\d\d)_/); if (m) files[k+m[1]] = path.join(d,f); }
const heads = {};
for (const [k,f] of Object.entries(files)) { heads[k] = new Set(); for (const l of fs.readFileSync(f,'utf8').split('\n')) { const m = l.match(/^#{2,4}\s+(?:Part\s+)?([0-9A-Z]+(?:\.\d+)*)[.\s：]/); if (m) heads[k].add(m[1]); } }
let total=0, bad=[];
for (const tgt of process.argv.slice(3)) {
  const self = tgt; const txt = fs.readFileSync(files[tgt],'utf8');
  // cross-chapter
  for (const m of txt.matchAll(/\b([RC]\d\d)\s*(?:\)|）|章|卷|\]\([^)]*\))?\s*§\s*(\d+(?:\.\d+)*|[A-Z](?:\.\d+)?)/g)) { total++; const k=m[1], s=m[2]; if (!heads[k]) { bad.push(`${tgt}: ${m[0]} (no file)`); continue;} if (!heads[k].has(s)) bad.push(`${tgt}: ${m[0]}`); }
  // in-chapter: '§x.y' not preceded by Rxx
  for (const m of txt.matchAll(/(?<![RC]\d\d\s*(?:\)|）|章|卷|\]\([^)]*\))?\s*)§\s*(\d+(?:\.\d+)*)/g)) { total++; if (!heads[self].has(m[1])) bad.push(`${tgt}: in-chapter §${m[1]}`); }
}
console.log('refs', total, 'bad', bad.length); for (const b of bad) console.log(b);
