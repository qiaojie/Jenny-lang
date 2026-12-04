// ============================================================================
// spec_archive_relink —— 把历史记录里指向现行规范卷的链接改指 v0.2 归档底稿（T-20261202-spec-archive-v02）
//
// 用法（仓库根）：node tools/spec_archive_relink.ts            只列出将改写的链接
//                 node tools/spec_archive_relink.ts --write    改写
//
// 改什么：下面“历史记录集合”里的 .md 中，目标落在 docs/design/specs/{README.md,core,surface,next} 的相对链接，
//         改指 docs/design/archive/v0.2-working-specs/specs/ 的同名路径，#锚点原样保留。
// 不改：代码块和行内代码里的链接、纯文本路径、目标在归档底稿里不存在的链接（原本就失效）。
// 要求：先把底稿复制进归档（未入库也可以）。确定性：输出只取决于工作树内容，重复运行不再有改动。
//
// 历史记录集合（交接单 §1 第 3 条）：
//   docs/log/、docs/tests/、docs/memo/、docs/plan/archive/、formal/docs/；
//   docs/handoff/ 里已闭环的交接单（含 archive/）；
//   docs/design/specs/tests/ 下编号 01～39 的纸面推演报告（35_k0_axiom_examples.md 是活入口，除外）；
//   本批迁入 docs/design/archive/v0.2-working-specs/proposals/ 的提案（入库后只读，须在迁入的同一提交里改完）。
// ============================================================================

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, relative, resolve, sep } from "node:path";

const repo = resolve(import.meta.dirname, "..");
const SNAP = "docs/design/archive/v0.2-working-specs/specs";
const PROPOSALS = "docs/design/archive/v0.2-working-specs/proposals/";
const SPEC_TARGET = /^docs\/design\/specs\/((?:README\.md|core|surface|next)(?:\/.*)?)$/;
const LINK = /\]\(([^)\s]+)\)/g;

/** 没有完成情况汇总、也没有验收结论，但早已被后续单取代的交接单 */
const SUPERSEDED_HANDOFFS = new Set(["docs/handoff/T-20261123-s2-3-1b-arena-brand-rules.md"]);

function handoffClosed(rel: string): boolean {
  if (rel.startsWith("docs/handoff/archive/") || SUPERSEDED_HANDOFFS.has(rel)) return true;
  return /^##[ \t]+[^\n]*(完成情况汇总|验收结论|验收意见|复核结论)/m.test(readFileSync(resolve(repo, rel), "utf8"));
}

function isHistory(rel: string): boolean {
  if (["docs/log/", "docs/tests/", "docs/memo/", "docs/plan/archive/", "formal/docs/", PROPOSALS].some((d) => rel.startsWith(d))) return true;
  if (rel.startsWith("docs/handoff/")) return handoffClosed(rel);
  const dry = /^docs\/design\/specs\/tests\/(\d\d)_[^/]*\.md$/.exec(rel);
  if (dry === null || rel.endsWith("/35_k0_axiom_examples.md")) return false;
  return Number(dry[1]) >= 1 && Number(dry[1]) <= 39;
}

function relLink(fromFile: string, target: string): string {
  const r = relative(dirname(fromFile), target).split(sep).join("/");
  return r.startsWith(".") ? r : `./${r}`;
}

function rewrite(rel: string, url: string): string | null {
  if (/^[a-z][a-z0-9+.-]*:/i.test(url) || url.startsWith("#")) return null;
  const i = url.indexOf("#");
  const path = i < 0 ? url : url.slice(0, i);
  const frag = i < 0 ? "" : url.slice(i);
  if (path === "") return null;
  let decoded = path;
  try { decoded = decodeURI(path); } catch { /* 保持原样 */ }
  const from = resolve(repo, rel);
  const target = relative(repo, resolve(dirname(from), decoded)).split(sep).join("/");
  const m = SPEC_TARGET.exec(target);
  if (m === null) return null;
  const snap = resolve(repo, SNAP, m[1]!);
  if (!existsSync(snap)) return null;
  const link = relLink(from, snap) + (path.endsWith("/") ? "/" : "");
  return link + frag;
}

const args = process.argv.slice(2);
if (args.some((a) => a !== "--write")) {
  console.error("用法：node tools/spec_archive_relink.ts [--write]");
  process.exit(2);
}
if (!existsSync(resolve(repo, SNAP))) {
  console.error(`找不到归档底稿 ${SNAP}，先复制快照`);
  process.exit(2);
}
const ls = spawnSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", "*.md"], { cwd: repo, encoding: "utf8", maxBuffer: 1 << 28 });
if (ls.status !== 0) {
  console.error(`git ls-files 失败：${ls.stderr}`);
  process.exit(2);
}
const perDir = new Map<string, number>();
let links = 0;
let files = 0;
for (const rel of [...new Set(ls.stdout.split("\0"))].sort()) {
  if (rel === "" || !existsSync(resolve(repo, rel)) || !isHistory(rel)) continue;
  const text = readFileSync(resolve(repo, rel), "utf8");
  let inFence = false;
  let n = 0;
  const next = text
    .split("\n")
    .map((line) => {
      if (/^\s*(```|~~~)/.test(line)) { inFence = !inFence; return line; }
      if (inFence) return line;
      return line.replace(LINK, (whole, url: string, offset: number) => {
        if (((line.slice(0, offset).match(/`/g) ?? []).length & 1) === 1) return whole;
        const to = rewrite(rel, url);
        if (to === null) return whole;
        n += 1;
        return `](${to})`;
      });
    })
    .join("\n");
  if (n === 0) continue;
  links += n;
  files += 1;
  const dir = rel.split("/").slice(0, rel.startsWith("docs/design/") ? 4 : 2).join("/");
  perDir.set(dir, (perDir.get(dir) ?? 0) + n);
  if (args.includes("--write")) writeFileSync(resolve(repo, rel), next);
}
for (const [d, n] of [...perDir].sort()) console.log(`  ${d}  ${n}`);
console.log(`${args.includes("--write") ? "已改写" : "将改写"} ${links} 处链接，${files} 个文件`);
