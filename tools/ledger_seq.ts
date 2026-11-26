// ============================================================================
// ledger_seq —— 基于 Git 孤儿分支（meta/ledger-seq）的分布式台账发号器
//
// 目的：多台机器并行执行任务时，通过 Git 远端普通推送的天然 CAS（non-fast-forward）
// 原子性，保证 D / T / G 等台账编号全局严格连续、零撞号，且全程使用 git plumbing
// 对象命令，不切分支、不建 worktree、不污染当前工作区。
//
// 用法（仓库根或任意子目录）：
//   node tools/ledger_seq.ts init  [--remote origin] [--branch meta/ledger-seq]
//   node tools/ledger_seq.ts peek  [--remote origin] [--branch meta/ledger-seq] [--json]
//   node tools/ledger_seq.ts alloc <D|T|G|...> [count=1] [--task <TaskID>] [--note <说明>] [--remote origin] [--json]
// ============================================================================

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { git, repoRootOf } from "./lib/git_exec.ts";

export const LEDGER_SEQ_BRANCH = "meta/ledger-seq";
export const LEDGER_SEQ_FILE = "seq.json";

export interface LedgerAllocationRecord {
  readonly prefix: string;
  readonly ids: readonly string[];
  readonly task: string;
  readonly at: string;
  readonly note?: string;
}

export interface LedgerSeqFile {
  readonly version: 1;
  readonly last: Record<string, number>;
  readonly allocations: readonly LedgerAllocationRecord[];
}

export interface InitResult {
  readonly created: boolean;
  readonly last: Record<string, number>;
  readonly commit: string;
}

export interface AllocResult {
  readonly ids: string[];
  readonly commit: string;
  readonly attempts: number;
  readonly last: Record<string, number>;
}

/** 格式化台账编号：G 带连字符（G-39），其余无连字符（D272、T15、TL1） */
export function formatLedgerId(prefix: string, n: number): string {
  const p = prefix.toUpperCase();
  return p === "G" ? `G-${n}` : `${p}${n}`;
}

/** 扫描本地 docs/ledger/*.md 中已有的 D / T / G 最大编号，用作初始化起点与发号保底 */
export function scanLocalMaxIds(repoRoot: string): Record<string, number> {
  const max: Record<string, number> = { D: 0, T: 0, G: 0 };
  const dir = join(repoRoot, "docs", "ledger");
  if (!existsSync(dir)) return max;
  for (const name of readdirSync(dir)) {
    if (!name.endsWith(".md") || name === "README.md") continue;
    const txt = readFileSync(join(dir, name), "utf8");
    const re = /^(?:\|\s*(?:\[\*\*([A-Z]{1,3})-?(\d+)\*\*\]\([^)]*\)|\*\*([A-Z]{1,3})-?(\d+)\*\*|([A-Z]{1,3})-(\d+))\s*\||###\s+([A-Z]{1,3})-?(\d+)(?:$|\s|[:：]))/gm;
    for (const m of txt.matchAll(re)) {
      const p = (m[1] ?? m[3] ?? m[5] ?? m[7])!;
      const n = Number(m[2] ?? m[4] ?? m[6] ?? m[8]);
      if (!Number.isFinite(n)) continue;
      if (n > (max[p] ?? 0)) max[p] = n;
    }
  }
  return max;
}

/** 扫描文本数组中的占位编号（如 D_NEW_1、T_NEW_1、G_NEW_2），按前缀分组并按数字升序去重 */
export function findLedgerPlaceholders(texts: readonly string[]): Map<string, string[]> {
  const perPrefix = new Map<string, Map<number, string>>();
  const re = /\b([A-Z]{1,3})_NEW_(\d+)\b/g;
  for (const txt of texts) {
    for (const m of txt.matchAll(re)) {
      const prefix = m[1]!;
      const num = Number(m[2]!);
      const token = m[0]!;
      let map = perPrefix.get(prefix);
      if (map === undefined) {
        map = new Map<number, string>();
        perPrefix.set(prefix, map);
      }
      if (!map.has(num)) map.set(num, token);
    }
  }
  const out = new Map<string, string[]>();
  for (const [prefix, map] of perPrefix) {
    const sorted = [...map.entries()].sort((a, b) => a[0] - b[0]).map(([, tok]) => tok);
    if (sorted.length > 0) out.set(prefix, sorted);
  }
  return out;
}

/** 把文本中的占位编号（含小写 Markdown 锚点 #d_new_1）批量替换为正式编号 */
export function applyPlaceholderMap(text: string, mapping: ReadonlyMap<string, string>): string {
  if (mapping.size === 0) return text;
  // 按长度倒序避免前缀误伤，并加词边界保护
  const entries = [...mapping.entries()].sort((a, b) => b[0].length - a[0].length);
  let out = text;
  for (const [placeholder, realId] of entries) {
    const upperRe = new RegExp(`\\b${placeholder}\\b`, "g");
    const anchorRe = new RegExp(`#${placeholder.toLowerCase()}\\b`, "g");
    out = out.replace(upperRe, realId).replace(anchorRe, `#${realId.toLowerCase()}`);
  }
  return out;
}

/**
 * newText 相对 oldText 新增（含改写）的行：按多重集合逐行对消，对不上的行记为新增；oldText 为 null（新文件）时整篇都算新增。
 * 占位号只认这些行——卷首说明、既有条目里本来就写着的 D_NEW_1 字样不是本次新登记（2026-11-26 a9994a59 误领 D280/D281 的根因）。
 */
export function addedLineMask(oldText: string | null, newText: string): boolean[] {
  const lines = newText.split("\n");
  if (oldText === null) return lines.map(() => true);
  const left = new Map<string, number>();
  for (const l of oldText.split("\n")) left.set(l, (left.get(l) ?? 0) + 1);
  return lines.map((l) => {
    const c = left.get(l) ?? 0;
    if (c === 0) return true;
    left.set(l, c - 1);
    return false;
  });
}

/** 只取新增行拼成的文本（供 findLedgerPlaceholders 扫描） */
export function addedLinesText(oldText: string | null, newText: string): string {
  const mask = addedLineMask(oldText, newText);
  return newText.split("\n").filter((_, i) => mask[i]).join("\n");
}

/** 只在新增行里替换占位号，原有行（如台账卷首对占位号规则的说明）原样保留 */
export function applyPlaceholderMapToAdded(oldText: string | null, newText: string, mapping: ReadonlyMap<string, string>): string {
  if (mapping.size === 0) return newText;
  const mask = addedLineMask(oldText, newText);
  return newText.split("\n").map((l, i) => (mask[i] ? applyPlaceholderMap(l, mapping) : l)).join("\n");
}

function identArgs(repoRoot: string): string[] {
  const name = git(repoRoot, ["config", "user.name"]).out.trim();
  const email = git(repoRoot, ["config", "user.email"]).out.trim();
  const args: string[] = [];
  if (name === "") args.push("-c", "user.name=jenny-ledger-seq");
  if (email === "") args.push("-c", "user.email=ledger-seq@jenny.local");
  return args;
}

function fetchRemoteSeq(repoRoot: string, remote: string, branch: string): { sha: string; seq: LedgerSeqFile } | null {
  const f = git(repoRoot, ["fetch", "-q", remote, `refs/heads/${branch}`]);
  if (f.code !== 0) {
    const msg = (f.err + "\n" + f.out).trim();
    if (/couldn't find remote ref|not found|does not match/i.test(msg)) return null;
    throw new Error(`git fetch ${remote} ${branch} 失败：${msg}`);
  }
  const sha = git(repoRoot, ["rev-parse", "FETCH_HEAD"]).out.trim();
  const show = git(repoRoot, ["show", `${sha}:${LEDGER_SEQ_FILE}`]);
  if (show.code !== 0) throw new Error(`远端 ${remote}/${branch} 缺少 ${LEDGER_SEQ_FILE}：${show.err.trim()}`);
  const seq = JSON.parse(show.out) as LedgerSeqFile;
  if (typeof seq !== "object" || seq === null || typeof seq.last !== "object" || seq.last === null) {
    throw new Error(`远端 ${remote}/${branch} 的 ${LEDGER_SEQ_FILE} 格式无效`);
  }
  return { sha, seq };
}

function writeSeqCommit(repoRoot: string, parentSha: string | null, seq: LedgerSeqFile, msg: string): string {
  const body = JSON.stringify(seq, null, 2) + "\n";
  const blob = git(repoRoot, ["hash-object", "-w", "--stdin"], body);
  if (blob.code !== 0) throw new Error(`git hash-object 失败：${blob.err.trim()}`);
  const tree = git(repoRoot, ["mktree"], `100644 blob ${blob.out.trim()}\t${LEDGER_SEQ_FILE}\n`);
  if (tree.code !== 0) throw new Error(`git mktree 失败：${tree.err.trim()}`);
  const args = [...identArgs(repoRoot), "commit-tree", tree.out.trim(), ...(parentSha === null ? [] : ["-p", parentSha]), "-m", msg];
  const c = git(repoRoot, args);
  if (c.code !== 0) throw new Error(`git commit-tree 失败：${c.err.trim()}`);
  return c.out.trim();
}

/** 初始化远端孤儿分支 meta/ledger-seq（已存在时直接返回，不覆盖） */
export function initLedgerSeq(
  repoRoot: string,
  opts: { remote?: string; branch?: string; initialLast?: Record<string, number> } = {},
): InitResult {
  const remote = opts.remote ?? "origin";
  const branch = opts.branch ?? LEDGER_SEQ_BRANCH;
  const existing = fetchRemoteSeq(repoRoot, remote, branch);
  if (existing !== null) {
    return { created: false, last: { ...existing.seq.last }, commit: existing.sha };
  }
  const last = opts.initialLast !== undefined ? { ...opts.initialLast } : scanLocalMaxIds(repoRoot);
  const seq: LedgerSeqFile = { version: 1, last, allocations: [] };
  const commit = writeSeqCommit(repoRoot, null, seq, `init ${branch}: ${JSON.stringify(last)}`);
  const push = git(repoRoot, ["push", "-q", remote, `${commit}:refs/heads/${branch}`]);
  if (push.code !== 0) throw new Error(`推送孤儿分支 ${remote}/${branch} 失败：${(push.err + push.out).trim()}`);
  return { created: true, last, commit };
}

/** 只读查看远端当前台账序列 */
export function peekLedgerSeq(
  repoRoot: string,
  opts: { remote?: string; branch?: string } = {},
): LedgerSeqFile | null {
  const remote = opts.remote ?? "origin";
  const branch = opts.branch ?? LEDGER_SEQ_BRANCH;
  const cur = fetchRemoteSeq(repoRoot, remote, branch);
  return cur === null ? null : cur.seq;
}

/** 原子申请 count 个连续台账编号（基于远端普通 push 的 CAS 重试，保证多机并发零撞号） */
export function allocLedgerIds(
  repoRoot: string,
  opts: {
    prefix: string;
    count?: number;
    task?: string;
    note?: string;
    remote?: string;
    branch?: string;
    maxRetries?: number;
    /** 仅单测注入并发抢号冲突用 */
    beforePushHook?: (attempt: number) => void;
  },
): AllocResult {
  const prefix = opts.prefix.toUpperCase();
  if (!/^[A-Z]{1,3}$/.test(prefix)) throw new Error(`非法台账前缀：${opts.prefix}（须为 1~3 位大写字母，如 D / T / G）`);
  const count = opts.count ?? 1;
  if (!Number.isInteger(count) || count < 1 || count > 50) throw new Error(`非法申请个数：${count}（须为 1..50 的整数）`);
  const remote = opts.remote ?? "origin";
  const branch = opts.branch ?? LEDGER_SEQ_BRANCH;
  const task = opts.task ?? "manual";
  const maxRetries = opts.maxRetries ?? 5;
  const localFloor = scanLocalMaxIds(repoRoot)[prefix] ?? 0;

  let lastErr = "";
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    const cur = fetchRemoteSeq(repoRoot, remote, branch);
    if (cur === null) {
      throw new Error(`远端 ${remote}/${branch} 尚未初始化，请先运行：node tools/ledger_seq.ts init --remote ${remote}`);
    }
    const baseNum = Math.max(cur.seq.last[prefix] ?? 0, localFloor);
    const ids: string[] = [];
    for (let i = 1; i <= count; i++) ids.push(formatLedgerId(prefix, baseNum + i));
    const nextLast: Record<string, number> = { ...cur.seq.last, [prefix]: baseNum + count };
    const rec: LedgerAllocationRecord = {
      prefix,
      ids,
      task,
      at: new Date().toISOString(),
      ...(opts.note !== undefined && opts.note !== "" ? { note: opts.note } : {}),
    };
    const nextSeq: LedgerSeqFile = {
      version: 1,
      last: nextLast,
      allocations: [...cur.seq.allocations, rec],
    };
    const commit = writeSeqCommit(repoRoot, cur.sha, nextSeq, `alloc ${ids.join(",")} (${task})`);
    if (opts.beforePushHook !== undefined) opts.beforePushHook(attempt);
    const push = git(repoRoot, ["push", "-q", remote, `${commit}:refs/heads/${branch}`]);
    if (push.code === 0) {
      return { ids, commit, attempts: attempt, last: nextLast };
    }
    lastErr = (push.err + "\n" + push.out).trim();
    if (!/non-fast-forward|fetch first|rejected|cannot lock ref/i.test(lastErr)) {
      throw new Error(`推送 ${remote}/${branch} 失败（非并发冲突）：${lastErr}`);
    }
  }
  throw new Error(`并发抢号重试 ${maxRetries} 次仍失败：${lastErr}`);
}

function cli(argv: readonly string[]): void {
  const cmd = argv[0];
  if (cmd === undefined || cmd === "-h" || cmd === "--help") {
    console.log([
      "用法：",
      "  node tools/ledger_seq.ts init  [--remote origin] [--branch meta/ledger-seq]",
      "  node tools/ledger_seq.ts peek  [--remote origin] [--branch meta/ledger-seq] [--json]",
      "  node tools/ledger_seq.ts alloc <D|T|G> [count=1] [--task <TaskID>] [--note <说明>] [--remote origin] [--json]",
    ].join("\n"));
    return;
  }
  const root = repoRootOf(process.cwd());
  if (root === null) throw new Error("当前目录不在 git 仓库内");

  let remote = "origin";
  let branch = LEDGER_SEQ_BRANCH;
  let task = "manual";
  let note: string | undefined;
  let asJson = false;
  const pos: string[] = [];
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "--remote" && argv[i + 1]) { remote = argv[++i]!; continue; }
    if (a === "--branch" && argv[i + 1]) { branch = argv[++i]!; continue; }
    if (a === "--task" && argv[i + 1]) { task = argv[++i]!; continue; }
    if (a === "--note" && argv[i + 1]) { note = argv[++i]!; continue; }
    if (a === "--json") { asJson = true; continue; }
    pos.push(a);
  }

  if (cmd === "init") {
    const r = initLedgerSeq(root, { remote, branch });
    if (asJson) console.log(JSON.stringify(r, null, 2));
    else console.log((r.created ? "已初始化" : "已存在（未覆盖）") + ` ${remote}/${branch} @ ${r.commit.slice(0, 8)}：` + JSON.stringify(r.last));
    return;
  }
  if (cmd === "peek") {
    const r = peekLedgerSeq(root, { remote, branch });
    if (r === null) {
      console.error(`远端 ${remote}/${branch} 尚未初始化`);
      process.exit(1);
    }
    if (asJson) console.log(JSON.stringify(r, null, 2));
    else console.log(`${remote}/${branch} 当前最大号：` + JSON.stringify(r.last) + `（历史记录 ${r.allocations.length} 条）`);
    return;
  }
  if (cmd === "alloc") {
    const prefix = pos[0];
    if (prefix === undefined) throw new Error("alloc 缺少前缀参数，例如：alloc D 1");
    const count = pos[1] === undefined ? 1 : Number(pos[1]);
    const r = allocLedgerIds(root, { prefix, count, task, remote, branch, ...(note === undefined ? {} : { note }) });
    if (asJson) console.log(JSON.stringify(r, null, 2));
    else console.log(r.ids.join(" "));
    return;
  }
  throw new Error(`未知子命令：${cmd}`);
}

const isEntry = process.argv[1] !== undefined && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (isEntry) {
  try {
    cli(process.argv.slice(2));
  } catch (e) {
    console.error("[ledger_seq] " + (e instanceof Error ? e.message : String(e)));
    process.exit(1);
  }
}
