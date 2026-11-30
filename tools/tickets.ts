// ============================================================================
// tickets —— 任务状态总览（T-20261121-preflight-hooks-tickets，编排地基工具单 1）
//
// 用法（仓库根目录或 compiler/ 目录下都行）：
//   node tools/tickets.ts [status] [--active-only] [--json] [--base <ref>]
//     status         子命令，目前只有它，可省略
//     --active-only  不列“已验收/已关闭”
//     --json         输出 JSON（任务数组 + plan.md 一致性提示），不打印表格
//     --base <ref>   “是否已合入”的判定基准，默认 develop（没有就依次退到 origin/develop、HEAD）
//
// 数据来源（只读，不改任何文件；100% 向下兼容现有全部交接单，不要求回填）：
//   · docs/handoff/T-*.md：标题、“- **来自 / 交给：**”（执行方取“交给”一侧：标“实施 / 执行”的段优先，三段以上不取末段验收方）、
//     文末“## 完成情况汇总”与“## 验收结论 / 复核结论 / 验收退回”（可带“返工 / 最终 / 二次 / 第 N 轮”等前缀）
//     （各取文件里最后出现的一节为准：返工后再验收的任务，后出现的结论覆盖先出现的）
//   · 本地 git 分支：提交尾标 Task: <任务 ID> 且改了交接单以外文件的提交，所在的、尚未合入基准的分支
//   · .orchestrator/locks/<任务 ID>.lock（若存在）：有锁视为实施中
//
// 状态（七类）：待指派 / 实施中 / 待验收 / 退回返工 / 已验收待合入 / 已验收/已关闭 / 暂停
//   · 最后一节是汇总：含 ⏹ 或“已取代 / 被替代 / 作废”→ 已验收/已关闭；含 ⏸ 或“暂停”→ 暂停；含 ✅ 或“已完成”→ 已验收/已关闭；含 🚧 或“进行中”→ 实施中；
//     其余：实施提交已合入基准且没有未合入的任务分支 → 已验收/已关闭（合入前经过验收，只是没往交接单追加结论）；否则 → 待验收
//   · 最后一节是结论（取“- **结论：**”行；没有时标题含“退回”用标题，否则取正文首个加粗短语，再否则取去掉引号内容的正文）：含“不通过 / 未通过 / 退回 / 返工”→ 退回返工；含“通过 / 已验收”→ 仍有未合入的任务分支则已验收待合入，否则已验收/已关闭
//   · 没有任何汇总或结论：有未合入的任务分支或锁 → 实施中；已有合入基准的实施提交 → 已验收/已关闭（只有合入记录，验收情况以台账为准）；否则 → 待指派
//
// plan.md 一致性（docs/orchestrator/batches/*/plan.md，存在才检查；只看任务总表：ORCH:tasks 锚点区块或 §2 小节，表头有“当前状态 / 状态”列时只看该列）：表格行里的任务 ID 与状态词，
// 和上面从交接单 / git 推导出的状态不一致时打印 [WARN]。只提示、不拦截，退出码仍为 0；以权威来源为准修正 plan.md。
// ============================================================================

import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export type TicketState = "待指派" | "实施中" | "待验收" | "退回返工" | "已验收待合入" | "已验收/已关闭" | "暂停";

export interface Ticket {
  readonly id: string;
  readonly title: string;
  readonly executor: string;
  readonly branches: readonly string[];
  readonly state: TicketState;
  readonly next: string;
  /** 判定依据（调试与 --json 用） */
  readonly evidence: readonly string[];
}

const STATE_ORDER: readonly TicketState[] = ["实施中", "待验收", "已验收待合入", "退回返工", "暂停", "待指派", "已验收/已关闭"];

// ---------------------------------------------------------------------------
// git 小工具
// ---------------------------------------------------------------------------

function git(root: string, args: readonly string[]): { code: number; out: string } {
  const r = spawnSync("git", ["-c", "core.quotepath=false", ...args], { cwd: root, encoding: "utf8", maxBuffer: 1 << 29 });
  return { code: r.status ?? -1, out: r.stdout ?? "" };
}

function resolveBase(root: string, want: string): string {
  for (const ref of [want, "origin/" + want, "HEAD"]) {
    if (git(root, ["rev-parse", "--verify", "--quiet", ref + "^{commit}"]).code === 0) return ref;
  }
  return "HEAD";
}

interface TaskGit {
  /** 已合入基准的实施提交数（改了交接单以外文件、带 Task 尾标） */
  merged: number;
  /** 分支名 → 该分支上（未合入基准的）实施提交数 */
  branches: Map<string, number>;
}

const BATCH_PLAN_RE = /^docs\/orchestrator\/batches\/[^/]+\/(?:batch\.json|plan\.md)$/;
/** 明确属于实施产出的路径（代码、库、工具、基准、formal/（formal/docs/ 与 formal/README.md 除外）、正式规范卷、编排运行期产物 runs/issues/decisions）；与本单任务日志一起构成正向实施证据 */
const IMPL_ARTIFACT_RE = /^(?:compiler\/|library\/|tools\/|benchmarks\/|formal\/(?!docs\/|README\.md$)|docs\/design\/specs\/(?:core|surface|next)\/|docs\/orchestrator\/batches\/[^/]+\/(?:runs|issues|decisions)\/)/;

/**
 * 判断提交里的某个文件路径是否属于“实施产出”（而非批前规划脚手架）。
 * 批前在 develop 上同批提交交接单与 docs/orchestrator/batches/<batch>/{batch.json,plan.md} 并带 Task: 尾标时，
 * 这些规划脚手架不算已合入的实施提交（runs/、issues/、decisions/ 及任务日志 / 业务代码仍算实施产出）。
 */
export function isImplFile(file: string, taskId: string, handoffRel?: string): boolean {
  const hp = handoffRel ?? `docs/handoff/${taskId}.md`;
  return file !== hp && !BATCH_PLAN_RE.test(file);
}

/**
 * 判断带 `Task: <taskId>` 尾标的整笔提交是否属于“实施产出”（供 tickets.ts 与 orchestrator/store.ts 共用单一真值）。
 * 结构不变量（不靠易碎的文档目录白名单）：
 * - 若提交仅含交接单或批次脚手架（batch.json / plan.md），不是实施产出；
 * - 若提交触及交接单或批次脚手架，且未改动任何代码/库/工具/基准/正式规范卷或本单任务日志，
 *   同时该提交里的交接单尚无“完成情况汇总 / 验收结论 / 复核结论”，则判定为批前立项/起草提交（无论顺带同步了何种复核探针、台账、规划或提案文档），不算已实施产出。
 */
export function isImplCommit(
  root: string,
  sha: string,
  files: readonly string[],
  taskId: string,
  handoffRel?: string,
): boolean {
  const hp = handoffRel ?? `docs/handoff/${taskId}.md`;
  if (!files.some((f) => isImplFile(f, taskId, hp))) return false;
  const touchesScaffold = files.includes(hp) || files.some((f) => BATCH_PLAN_RE.test(f));
  if (!touchesScaffold) return true;
  const taskLog = `docs/log/tasks/${taskId}.md`;
  const hasImplArtifact = files.some((f) => IMPL_ARTIFACT_RE.test(f) || f === taskLog);
  if (hasImplArtifact) return true;
  const r = git(root, ["show", `${sha}:${hp}`]);
  if (r.code !== 0) return false;
  return sectionsOf(r.out).length > 0;
}

/**
 * 一次 git log 扫出 [任务 ID → 实施提交]。
 * 不用 git 自带的 %(trailers)：它只认提交信息最后一段，Task: 与 Co-Authored-By: 之间隔了空行就整段漏掉
 * （develop 上有 349 个这样的提交）。这里直接读完整提交信息，认任意行首的 “Task: <任务 ID>”。
 * 记录格式：RS<sha>GS<完整提交信息>US<文件名每行一个>，RS = 0x1e，GS = 0x1d，US = 0x1f。
 */
function scanLog(root: string, range: string, onTask: (id: string, nonHandoffFiles: number) => void): void {
  const out = git(root, ["log", "--no-renames", "--name-only", "--format=%x1e%H%x1d%B%x1f", range]).out;
  for (const rec of out.split("\x1e")) {
    const gs = rec.indexOf("\x1d");
    const us = rec.indexOf("\x1f");
    if (gs < 0 || us < gs) continue;
    const sha = rec.slice(0, gs).trim();
    const body = rec.slice(gs + 1, us);
    const tasks = new Set([...body.matchAll(/^Task:[ \t]*(T-\d{8}-[a-z0-9-]+)[ \t]*$/gm)].map((m) => m[1]!));
    if (tasks.size === 0) continue;
    const files = rec.slice(us + 1).split("\n").map((s) => s.trim()).filter((s) => s !== "");
    for (const t of tasks) {
      if (isImplCommit(root, sha, files, t)) onTask(t, files.filter((f) => isImplFile(f, t)).length);
    }
  }
}

function gatherGit(root: string, baseRef: string): Map<string, TaskGit> {
  const byTask = new Map<string, TaskGit>();
  const get = (id: string): TaskGit => {
    let g = byTask.get(id);
    if (g === undefined) { g = { merged: 0, branches: new Map() }; byTask.set(id, g); }
    return g;
  };
  scanLog(root, baseRef, (id) => { get(id).merged++; });
  const unmerged = git(root, ["for-each-ref", "--no-merged=" + baseRef, "--format=%(refname:short)", "refs/heads"]).out.split("\n").map((s) => s.trim()).filter((s) => s !== "");
  for (const br of unmerged) {
    scanLog(root, `${baseRef}..${br}`, (id) => { const m = get(id).branches; m.set(br, (m.get(br) ?? 0) + 1); });
  }
  return byTask;
}

// ---------------------------------------------------------------------------
// 交接单解析
// ---------------------------------------------------------------------------

export interface Section {
  readonly kind: "汇总" | "结论";
  readonly heading: string;
  readonly body: string;
}

/** 汇总 / 结论小节标题：“完成情况汇总 / 验收结论 / 复核结论 / 验收退回”，可带一个修饰前缀（T-20261130-tickets-parse-fix） */
const SECTION_HEAD_RE = /^##[ \t]+(?:返工|最终|二次|再次|第[^\s，、：:]{1,4}[轮批次])?[ \t]*(完成情况汇总|验收结论|复核结论|验收退回)[^\n]*$/gm;

export function sectionsOf(text: string): Section[] {
  const out: Section[] = [];
  // 关键词须在标题开头，或只隔一个修饰前缀（返工 / 最终 / 二次 / 再次 / 第 N 轮·批·次），免得“## 补充：验收结论的写法”这类说明节被误认
  const heads = [...text.matchAll(SECTION_HEAD_RE)];
  for (const h of heads) {
    const after = text.slice(h.index + h[0].length);
    const nx = after.search(/^##[ \t]/m);
    out.push({ kind: h[1] === "完成情况汇总" ? "汇总" : "结论", heading: h[0], body: (nx < 0 ? after : after.slice(0, nx)).trim() });
  }
  return out;
}

export function executorOf(text: string): string {
  const m = /^- \*\*来自 \/ 交给：\*\*[ \t]*(.*)$/m.exec(text);
  if (m === null) return "—";
  const parts = m[1]!.split(/→|->/).map((p) => p.replace(/\*/g, "").trim());
  if (parts.length < 2) return "—";
  // “来自 → 交给”：第 1 段是派单 / 起草方；后面各段里，括注标“实施 / 执行”的优先，其次取第一个不标“验收 / 复核 / 评审”的段；
  // 三段以上时末段按惯例是验收方（“起草 → 实施 → 验收”），不当执行方
  const nameOf = (p: string): string => p.split(/[（(，,；;]/)[0]!.trim();
  const rest = parts.slice(1);
  const marked = rest.find((p) => /[（(][ \t]*(实施|执行)(方|线)?[ \t]*[）)，,、]/.test(p));
  const cands = rest.filter((p, i) => !/[（(][^）)]*(验收|复核|评审)/.test(p) && !(rest.length >= 2 && i === rest.length - 1));
  const pick = marked ?? cands[0] ?? rest[0]!;
  const name = nameOf(pick);
  return name === "" ? "—" : name;
}

function titleOf(text: string, id: string): string {
  const m = /^#[ \t]+(.+)$/m.exec(text);
  if (m === null) return id;
  const t = m[1]!.trim();
  const i = t.search(/[：:]/);
  return i < 0 ? t : t.slice(i + 1).trim();
}

/** 交接单“分支和起点”一行里反引号包着、且确实是本地分支名的词 */
function branchTokens(text: string, localBranches: ReadonlySet<string>): string[] {
  const m = /^- \*\*分支和起点：\*\*(.*)$/m.exec(text);
  if (m === null) return [];
  return [...m[1]!.matchAll(/\x60([^\x60]+)\x60/g)].map((x) => x[1]!).filter((b) => localBranches.has(b));
}

/**
 * 结论节没有“- **结论：**”行时的判读文本：标题带“退回”直接用标题；否则取正文第一个加粗短语；
 * 都没有就用去掉中文引号内容后的正文前 200 字（引号里多半是在复述别的小节，如“上一节‘验收退回’”）
 */
function verdictFallback(sec: Section): string {
  if (/退回/.test(sec.heading)) return sec.heading;
  const bold = /\*\*([^*\n]+)\*\*/.exec(sec.body)?.[1];
  if (bold !== undefined) return bold;
  return sec.body.replace(/“[^”]*”/g, "").slice(0, 200);
}

export function stateOf(sec: Section | undefined, hasOpenBranch: boolean, hasMerged: boolean, locked: boolean): { state: TicketState; why: string } {
  if (sec === undefined) {
    if (hasOpenBranch || locked) return { state: "实施中", why: locked ? "有排他锁" : "有未合入的任务分支，交接单还没有汇总" };
    if (hasMerged) return { state: "已验收/已关闭", why: "只有已合入的实施提交，交接单没有汇总或结论，验收情况以台账为准" };
    return { state: "待指派", why: "没有汇总、结论，也没有实施提交" };
  }
  if (sec.kind === "汇总") {
    const line = /^- \*\*状态[^\n]*$/m.exec(sec.body)?.[0] ?? sec.body.slice(0, 200);
    if (/⏹|已取代|被取代|被替代|已作废|作废|不再执行/.test(line)) return { state: "已验收/已关闭", why: "最后一节是汇总，状态为已取代 / 作废" };
    if (/⏸|暂停/.test(line)) return { state: "暂停", why: "最后一节是汇总，状态为暂停" };
    if (/✅|已完成/.test(line)) return { state: "已验收/已关闭", why: "最后一节是汇总，状态为已完成" };
    if (/🚧|进行中/.test(line)) return { state: "实施中", why: "最后一节是汇总，状态为进行中" };
    if (hasMerged && !hasOpenBranch) return { state: "已验收/已关闭", why: "最后一节是汇总，实施提交已合入基准（合入前经验收），交接单未追加结论，验收情况以台账 / 验收报告为准" };
    return { state: "待验收", why: "最后一节是汇总（自检通过，待独立验收）" };
  }
  const line = /^- \*\*结论[^\n]*$/m.exec(sec.body)?.[0] ?? verdictFallback(sec);
  if (/不通过|未通过|退回|返工/.test(line)) return { state: "退回返工", why: "最后一节是结论：" + line.replace(/^- \*\*结论[：:]?\*\*[：:]?/, "").trim().slice(0, 40) };
  if (/待用户裁定|待裁定/.test(line)) return { state: "暂停", why: "最后一节是结论：待用户裁定" };
  if (/通过|已验收|✅/.test(line)) return hasOpenBranch ? { state: "已验收待合入", why: "已验收，任务分支还没合入基准" } : { state: "已验收/已关闭", why: "已验收，没有未合入的任务分支" };
  return { state: "待验收", why: "最后一节是结论，但无法判读，按待验收处理" };
}

function nextOf(state: TicketState, executor: string, id: string): string {
  switch (state) {
    case "待指派": return executor === "—" || executor.includes("待") ? "用户指派执行方" : `用户说“执行 ${id}”交给 ${executor}`;
    case "实施中": return executor === "—" ? "实施方" : executor;
    case "待验收": return "验收线";
    case "退回返工": return "验收线写返工单 → 用户派发";
    case "已验收待合入": return "用户（合入 develop）";
    case "暂停": return `用户裁定后 ${executor === "—" ? "实施方" : executor} 续做`;
    case "已验收/已关闭": return "—";
  }
}

/**
 * 给定交接单全文与 git 事实，按与 collectTickets 完全相同的规则推导状态（编排器 plan_sync 用它写 plan.md 的状态列，
 * 保证 plan.md 与 tickets.ts 零偏差）。flags：openBranch=有未合入的任务分支，merged=基准里有已合入的实施提交，locked=有排他锁。
 */
export function deriveTicketState(handoffText: string, flags: { openBranch: boolean; merged: boolean; locked: boolean }): { state: TicketState; why: string } {
  const secs = sectionsOf(handoffText);
  return stateOf(secs[secs.length - 1], flags.openBranch, flags.merged, flags.locked);
}

export function collectTickets(root: string, baseWant = "develop"): Ticket[] {
  const dir = join(root, "docs", "handoff");
  if (!existsSync(dir)) return [];
  const baseRef = resolveBase(root, baseWant);
  const g = gatherGit(root, baseRef);
  const local = new Set(git(root, ["for-each-ref", "--format=%(refname:short)", "refs/heads"]).out.split("\n").map((s) => s.trim()).filter((s) => s !== ""));
  const tickets: Ticket[] = [];
  for (const f of readdirSync(dir).filter((x) => /^T-.*\.md$/.test(x)).sort()) {
    const id = f.replace(/\.md$/, "");
    const text = readFileSync(join(dir, f), "utf8");
    const secs = sectionsOf(text);
    const tg = g.get(id);
    const lock = existsSync(join(root, ".orchestrator", "locks", id + ".lock"));
    const orch = "orch/" + id;
    const branches = [...new Set([...(tg?.branches.keys() ?? []), ...(local.has(orch) ? [orch] : []), ...branchTokens(text, local)])].filter((b) => b !== "develop" && b !== "master" && b !== baseWant);
    const openBranch = (tg?.branches.size ?? 0) > 0;
    const { state, why } = stateOf(secs[secs.length - 1], openBranch, (tg?.merged ?? 0) > 0, lock);
    const executor = executorOf(text);
    tickets.push({ id, title: titleOf(text, id), executor, branches, state, next: nextOf(state, executor, id), evidence: [why, ...(lock ? ["锁文件存在"] : [])] });
  }
  return tickets;
}

// ---------------------------------------------------------------------------
// plan.md 一致性（只提示）
// ---------------------------------------------------------------------------

type Bucket = "pending" | "working" | "review" | "rework" | "merge" | "done" | "blocked";

/** plan.md 里可能出现的状态词 → 桶；长词优先，避免“已验收待合入”被“已验收”抢先 */
const PLAN_WORDS: readonly (readonly [string, Bucket])[] = [
  ["已验收待合入", "merge"], ["READY_TO_MERGE", "merge"], ["MERGE_GATE", "merge"], ["待合入", "merge"],
  ["已验收/已关闭", "done"], ["MERGED", "done"], ["已合入", "done"], ["已关闭", "done"], ["已验收", "done"], ["已完成", "done"],
  ["STEP0_REVIEW", "working"], ["STEP0_IMPL", "working"], ["IMPLEMENTING", "working"], ["PREFLIGHT", "working"], ["PREPARE", "working"], ["实施中", "working"], ["进行中", "working"],
  ["ACCEPTING", "review"], ["待验收", "review"], ["验收中", "review"],
  ["退回返工", "rework"],
  ["BLOCKED_HUMAN", "blocked"], ["暂停", "blocked"],
  ["PENDING", "pending"], ["待指派", "pending"], ["待开始", "pending"], ["未开始", "pending"],
].sort((a, b) => b[0].length - a[0].length) as [string, Bucket][];

const BUCKET_OF_STATE: Readonly<Record<TicketState, Bucket>> = {
  "待指派": "pending", "实施中": "working", "待验收": "review", "退回返工": "rework", "已验收待合入": "merge", "已验收/已关闭": "done", "暂停": "blocked",
};

/** 任务总表的行范围 [from, to)：优先 ORCH:tasks 锚点区块，其次 “## 2.” 小节；都没有返回 null（简易 plan.md，回退扫全部表格行） */
function taskTableRange(lines: readonly string[]): [number, number] | null {
  const b = lines.findIndex((l) => l.includes("<!-- ORCH:BEGIN:tasks -->"));
  if (b >= 0) {
    const e = lines.findIndex((l, i) => i > b && l.includes("<!-- ORCH:END:tasks -->"));
    return [b + 1, e < 0 ? lines.length : e];
  }
  const h = lines.findIndex((l) => /^##[ \t]+2[.\s、]/.test(l));
  if (h >= 0) {
    const n = lines.findIndex((l, i) => i > h && /^##[ \t]/.test(l));
    return [h + 1, n < 0 ? lines.length : n];
  }
  return null;
}

/** 表格行的单元格（去首尾竖线，按未转义的竖线切） */
function cellsOf(line: string): string[] {
  const t = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  const out: string[] = [];
  let cur = "";
  for (let i = 0; i < t.length; i++) {
    if (t[i] === "\\" && t[i + 1] === "|") { cur += "|"; i++; continue; }
    if (t[i] === "|") { out.push(cur.trim()); cur = ""; continue; }
    cur += t[i];
  }
  out.push(cur.trim());
  return out;
}

/**
 * 存在 plan.md 时比对其记录的任务状态与权威来源，返回提示文本（空数组 = 无偏差或没有 plan.md）。
 * 只检查“任务总表”（ORCH:tasks 锚点区块或 §2 小节）：问题台账、决策清单、流水索引里的历史描述文字不是任务当前状态，不参与比对；
 * 表头里有“当前状态 / 状态”列时只看该单元格（任务标题、备注碰巧含状态词不会误报）；没有分节、没有表头的简易 plan.md 才退回扫全部表格行整行匹配。
 */
export function checkPlanConsistency(root: string, baseWant = "develop", known?: readonly Ticket[]): string[] {
  const batches = join(root, "docs", "orchestrator", "batches");
  if (!existsSync(batches)) return [];
  const plans = readdirSync(batches).map((d) => join(batches, d, "plan.md")).filter((p) => existsSync(p));
  if (plans.length === 0) return [];
  const byId = new Map((known ?? collectTickets(root, baseWant)).map((t) => [t.id, t]));
  const warns: string[] = [];
  for (const p of plans) {
    const rel = p.slice(root.length + 1);
    const planLines = readFileSync(p, "utf8").split("\n");
    const range = taskTableRange(planLines);
    let statusCol = -1;
    planLines.forEach((line, i) => {
      if (range !== null && (i < range[0] || i >= range[1])) return;
      if (!line.startsWith("|")) return;
      const idm = /T-\d{8}-[a-z0-9-]+/.exec(line);
      if (idm === null) {
        // 表头行：记下“当前状态 / 状态”列的位置；分隔行与其他无任务 ID 的行跳过
        if (/^\|[\s:|-]+\|?$/.test(line)) return; // 分隔行
        const cells = cellsOf(line);
        const c = cells.findIndex((x) => x === "当前状态");
        const d = cells.findIndex((x) => x === "状态");
        statusCol = c >= 0 ? c : d; // 没有状态列的表头：清掉上一张表的列位置
        return;
      }
      const id = idm[0].replace(/-+$/, "");
      const cells = cellsOf(line);
      const target = statusCol >= 0 && cells.length > statusCol ? cells[statusCol]! : line.replace(idm[0], " ");
      const hit = PLAN_WORDS.find(([w]) => target.includes(w));
      if (hit === undefined) return;
      const t = byId.get(id);
      if (t === undefined) { warns.push(`${rel}:${i + 1} 任务 ${id} 在 docs/handoff/ 里没有交接单（权威来源缺失）`); return; }
      if (BUCKET_OF_STATE[t.state] !== hit[1]) {
        warns.push(`${rel}:${i + 1} 任务 ${id} 记录为“${hit[0]}”，交接单 / git 推导的状态是“${t.state}”（${t.evidence[0]}）；以权威来源为准修正 plan.md`);
      }
    });
  }
  return warns;
}

// ---------------------------------------------------------------------------
// 表格输出（中日韩字符按 2 列宽对齐）
// ---------------------------------------------------------------------------

function width(s: string): number {
  let w = 0;
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    w += (c >= 0x1100 && c <= 0x115f) || (c >= 0x2e80 && c <= 0xa4cf) || (c >= 0xac00 && c <= 0xd7a3) || (c >= 0xf900 && c <= 0xfaff) || (c >= 0xfe30 && c <= 0xfe6f) || (c >= 0xff00 && c <= 0xff60) || (c >= 0xffe0 && c <= 0xffe6) || c >= 0x1f300 ? 2 : 1;
  }
  return w;
}

const pad = (s: string, n: number): string => s + " ".repeat(Math.max(0, n - width(s)));

export function renderTable(ts: readonly Ticket[]): string {
  const head = ["任务 ID", "执行方", "关联分支", "当前状态", "下一步该谁"];
  const rows = ts.map((t) => [t.id, t.executor, t.branches.length === 0 ? "—" : t.branches.slice(0, 2).join(",") + (t.branches.length > 2 ? ` +${t.branches.length - 2}` : ""), t.state, t.next]);
  const ws = head.map((h, c) => Math.max(width(h), ...rows.map((r) => width(r[c]!))));
  const fmt = (r: readonly string[]): string => r.map((x, c) => pad(x, ws[c]!)).join("  ").trimEnd();
  return [fmt(head), ws.map((w) => "-".repeat(w)).join("  "), ...rows.map(fmt)].join("\n");
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

function main(argv: string[]): number {
  let activeOnly = false;
  let json = false;
  let base = "develop";
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "status") continue;
    else if (a === "--active-only") activeOnly = true;
    else if (a === "--json") json = true;
    else if (a === "--base") { const v = argv[++i]; if (v === undefined) { console.error("--base 需要一个 ref"); return 1; } base = v; }
    else { console.error("用法：node tools/tickets.ts [status] [--active-only] [--json] [--base <ref>]"); return 1; }
  }
  const top = git(process.cwd(), ["rev-parse", "--show-toplevel"]);
  if (top.code !== 0) { console.error("tickets：当前目录不在 git 仓库里"); return 1; }
  const root = top.out.trim();
  const all = collectTickets(root, base);
  const shown = (activeOnly ? all.filter((t) => t.state !== "已验收/已关闭") : [...all]).sort((a, b) => STATE_ORDER.indexOf(a.state) - STATE_ORDER.indexOf(b.state) || a.id.localeCompare(b.id));
  const warns = checkPlanConsistency(root, base, all);
  if (json) {
    console.log(JSON.stringify({ tickets: shown, planWarnings: warns }, null, 2));
    return 0;
  }
  console.log(renderTable(shown));
  const counts = STATE_ORDER.map((s) => `${s} ${all.filter((t) => t.state === s).length}`).join("，");
  console.log(`\n共 ${all.length} 张交接单（${counts}）${activeOnly ? "；已按 --active-only 隐去已验收/已关闭" : ""}`);
  for (const w of warns) console.log(`[WARN] ${w}`);
  return 0;
}

if (import.meta.main) {
  process.exitCode = main(process.argv.slice(2));
}
