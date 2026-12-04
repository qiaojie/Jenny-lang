// ============================================================================
// docs_links —— 批量修复失效链接、移动文档并改写引用
//
// 依据：docs/rules/archive_sop.md §2。默认只列出，不改文件。
//
// 运行：node compiler/tools/docs_links.ts                 列出失效链接和修复方案
//       node compiler/tools/docs_links.ts --fix           应用能唯一确定的修复
//       node compiler/tools/docs_links.ts --move <旧> <新>  移动文档并改写全仓引用
//       node compiler/tools/docs_links.ts --move --into-archive <旧> <docs/design/archive/新子目录/…>
//                                                           迁入归档并改写归档外引用
//
// 修复规则：按失效链接的文件名找仓库里的同名文件。只有一个候选，或者路径后缀
// 匹配最长的候选只有一个时才修；其余列出来，由人判断。
// 不改：docs/design/archive/（只读证据存档）；代码块和行内代码里的链接（是示例）。
// --into-archive 只能迁到 HEAD 里还不存在的归档子目录（archive_sop.md §6）；同一批里已迁入、尚未提交的
// 归档文件会跟着改链接，已入库的归档文件零修改。要原样保存的快照请在全部迁移做完之后再复制。
// 退出码：--fix 后仍有失效链接不算失败，看输出；参数错误为 2。
// ============================================================================

import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const SKIP_DIRS = new Set(["node_modules", ".git", "public", ".jenny-cache"]);
const FROZEN = join(repo, "docs", "design", "archive");
const LINK = /\]\(([^)\s]+)\)/g;

function usage(message: string): never {
  console.error(`${message}\n用法：node compiler/tools/docs_links.ts [--fix | --move [--into-archive] <旧路径> <新路径>]`);
  process.exit(2);
}

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

function isFrozen(file: string): boolean {
  return file === FROZEN || file.startsWith(FROZEN + sep);
}

function isExternal(url: string): boolean {
  return /^[a-z][a-z0-9+.-]*:/i.test(url) || url.startsWith("#");
}

function decode(path: string): string {
  try {
    return decodeURI(path);
  } catch {
    return path;
  }
}

function relLink(fromFile: string, target: string): string {
  const r = relative(dirname(fromFile), target).split(sep).join("/");
  return r.startsWith(".") ? r : `./${r}`;
}

/** 对正文里的链接做替换，跳过代码块和行内代码。 */
function mapLinks(text: string, fn: (url: string) => string | null): string {
  let inFence = false;
  return text
    .split("\n")
    .map((line) => {
      if (/^\s*(```|~~~)/.test(line)) {
        inFence = !inFence;
        return line;
      }
      if (inFence) return line;
      // 反引号之外的片段才处理；链接文字里的行内代码（[`a.md`](./a.md)）不受影响，因为 `]( 在反引号外
      return line.replace(LINK, (whole, url: string, offset: number) => {
        const before = line.slice(0, offset);
        if (((before.match(/`/g) ?? []).length & 1) === 1) return whole;
        const next = fn(url);
        return next === null ? whole : `](${next})`;
      });
    })
    .join("\n");
}

function splitUrl(url: string): { path: string; frag: string } {
  const i = url.indexOf("#");
  return i < 0 ? { path: url, frag: "" } : { path: url.slice(0, i), frag: url.slice(i) };
}

// ---- 列出和修复 ------------------------------------------------------------

function commonSuffix(a: string[], b: string[]): number {
  let n = 0;
  while (n < a.length && n < b.length && a[a.length - 1 - n] === b[b.length - 1 - n]) n += 1;
  return n;
}

function pick(url: string, candidates: readonly string[]): string | null {
  if (candidates.length === 1) return candidates[0] ?? null;
  const want = decode(splitUrl(url).path).split("/").filter((s) => s !== "." && s !== "..");
  const scored = candidates.map((c) => ({ c, n: commonSuffix(want, relative(repo, c).split(sep)) }));
  const best = Math.max(...scored.map((s) => s.n));
  const top = scored.filter((s) => s.n === best);
  // 只比文件名算不上证据：至少要多匹配一级目录，并且结果唯一
  return best >= 2 && top.length === 1 ? (top[0]?.c ?? null) : null;
}

function scan(fix: boolean): void {
  const all = walk(repo);
  const byName = new Map<string, string[]>();
  for (const f of all) {
    const name = basename(f);
    byName.set(name, [...(byName.get(name) ?? []), f]);
  }
  let fixed = 0;
  const ambiguous: string[] = [];
  const missing = new Map<string, number>();
  const fixes: string[] = [];
  for (const file of all) {
    if (!file.endsWith(".md") || isFrozen(file)) continue;
    const text = readFileSync(file, "utf8");
    const next = mapLinks(text, (url) => {
      if (isExternal(url)) return null;
      const { path, frag } = splitUrl(url);
      if (path === "" || existsSync(resolve(dirname(file), decode(path)))) return null;
      const name = basename(decode(path));
      const candidates = (byName.get(name) ?? []).filter((c) => !isFrozen(c) || decode(path).includes("archive"));
      const target = pick(url, candidates);
      if (target !== null) {
        fixed += 1;
        const link = `${relLink(file, target)}${frag}`;
        fixes.push(`${relative(repo, file)}：${url} → ${link}`);
        return link;
      }
      if (candidates.length > 1) ambiguous.push(`${relative(repo, file)}：${url}（${candidates.length} 个同名候选）`);
      else missing.set(name, (missing.get(name) ?? 0) + 1);
      return null;
    });
    if (fix && next !== text) writeFileSync(file, next);
  }
  const shown = fix ? fixes.slice(0, 10) : fixes;
  console.log(`## 能确定的修复（${fixed} 个${fix ? "，已应用" : "，加 --fix 应用"}）\n`);
  for (const l of shown) console.log(`  ${l}`);
  if (fix && fixes.length > shown.length) console.log(`  ……其余 ${fixes.length - shown.length} 个`);
  console.log(`\n## 有多个同名候选，需要人判断（${ambiguous.length} 个）\n`);
  for (const l of ambiguous) console.log(`  ${l}`);
  const total = [...missing.values()].reduce((a, b) => a + b, 0);
  console.log(`\n## 仓库里找不到目标（${total} 个，${missing.size} 种文件名）\n`);
  for (const [name, n] of [...missing].sort((a, b) => b[1] - a[1])) console.log(`  ${name}：${n} 处`);
}

// ---- 移动 ------------------------------------------------------------------

/** HEAD 里是否已有归档子目录 docs/design/archive/<sub> */
function committedArchiveSub(sub: string): boolean {
  const r = spawnSync("git", ["ls-tree", "--name-only", "HEAD", "--", `docs/design/archive/${sub}`], { cwd: repo, encoding: "utf8" });
  if (r.status !== 0) usage(`读不到 HEAD，无法判断归档子目录是否已入库：${(r.stderr ?? "").trim()}`);
  return r.stdout.trim() !== "";
}

/** 归档文件所在的第一层子目录名；直接放在 archive/ 下返回 null */
function archiveSub(file: string): string | null {
  const parts = relative(FROZEN, file).split(sep);
  return parts.length > 1 ? (parts[0] ?? null) : null;
}

function move(oldArg: string, newArg: string, intoArchive: boolean): void {
  const oldAbs = resolve(process.cwd(), oldArg);
  const newAbs = resolve(process.cwd(), newArg);
  if (!existsSync(oldAbs)) usage(`找不到：${oldArg}`);
  if (existsSync(newAbs)) usage(`目标已存在：${newArg}`);
  if (isFrozen(oldAbs)) usage("docs/design/archive/ 是只读存档，不能移动");
  if (intoArchive) {
    const sub = isFrozen(newAbs) ? archiveSub(newAbs) : null;
    if (sub === null) usage("--into-archive 的目标必须在 docs/design/archive/<新子目录>/ 下");
    if (committedArchiveSub(sub)) usage(`docs/design/archive/${sub}/ 已入库，只读，不能再迁入`);
  } else if (isFrozen(newAbs)) {
    usage("docs/design/archive/ 是只读存档；迁入归档用 --move --into-archive");
  }
  /** 归档里的文件：只有本批迁入、所在子目录尚未入库的才改 */
  const readOnly = (file: string): boolean => {
    if (!isFrozen(file)) return false;
    const sub = archiveSub(file);
    return !intoArchive || sub === null || committedArchiveSub(sub);
  };
  const oldRel = relative(repo, oldAbs).split(sep).join("/");
  const newRel = relative(repo, newAbs).split(sep).join("/");
  let changed = 0;
  for (const file of walk(repo)) {
    if (!/\.(md|ts)$/.test(file) || readOnly(file)) continue;
    const text = readFileSync(file, "utf8");
    let next = text;
    if (file.endsWith(".md")) {
      const self = file === oldAbs;
      next = mapLinks(next, (url) => {
        if (isExternal(url)) return null;
        const { path, frag } = splitUrl(url);
        if (path === "") return null;
        const target = resolve(dirname(file), decode(path));
        if (target !== oldAbs && !self) return null;
        const realTarget = target === oldAbs ? newAbs : target;
        return `${relLink(self ? newAbs : file, realTarget)}${frag}`;
      });
    }
    // 行内写的完整路径（代码注释、反引号里的路径）
    next = next.split(oldRel).join(newRel);
    if (next !== text) {
      writeFileSync(file, next);
      changed += 1;
    }
  }
  mkdirSync(dirname(newAbs), { recursive: true });
  const mv = spawnSync("git", ["mv", oldAbs, newAbs], { cwd: repo, encoding: "utf8" });
  if (mv.status !== 0) renameSync(oldAbs, newAbs);
  console.log(`已移动 ${oldRel} → ${newRel}；改写 ${changed} 个文件。`);
}

// ---- 入口 ------------------------------------------------------------------

const args = process.argv.slice(2);
if (args.length === 0) scan(false);
else if (args.length === 1 && args[0] === "--fix") scan(true);
else if (args.length === 4 && args[0] === "--move" && args[1] === "--into-archive") move(args[2] ?? "", args[3] ?? "", true);
else if (args.length === 3 && args[0] === "--move" && !(args[1] ?? "").startsWith("--")) move(args[1] ?? "", args[2] ?? "", false);
else usage(`参数不对：${args.join(" ")}`);
