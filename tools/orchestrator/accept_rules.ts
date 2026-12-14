// ============================================================================
// accept_rules —— 验收线写入规则的唯一定义（T-20261126-orch-acceptance-self-commit）
//
// 三处调用方只读这一份：
//   1. pre-commit 钩子（tools/preflight.ts --hook pre-commit，当前分支是 orch/<TaskID>-acc 时）——提交时当场拒绝；
//   2. 编排器收单（state_machine.ts intakeAcceptance）——对 <tip>..acc 的每个改动再查一遍，不悄悄丢；
//   3. 验收提示词（prompts.ts promptAccepting）——可写范围文字由 renderAcceptWriteRules 生成，不手写。
// 规则本身与改造前 syncBackAcceptance 的白名单一致，外加“本单交接单只许末尾追加”。
// ============================================================================

import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { addedLinesText, applyPlaceholderMapToAdded, findLedgerPlaceholders } from "../ledger_seq.ts";
import { git } from "../lib/git_exec.ts";
import { checkLedgerAppendOnly } from "../lib/ledger_rules.ts";

export interface AcceptWriteRule {
  readonly id: "tests" | "own-handoff" | "new-handoff" | "ledger" | "proposal" | "todo";
  /** 路径范围（人话，{handoff} 渲染时替换为本单交接单路径） */
  readonly scope: string;
  /** 允许怎么改 */
  readonly how: string;
}

/** 验收线可写范围：唯一定义。改规则只改这里，提示词与两处检查自动跟上 */
export const ACCEPT_WRITE_RULES: readonly AcceptWriteRule[] = [
  { id: "tests", scope: "docs/tests/**", how: "验收报告与留出探针，可新建、修改、删除" },
  { id: "own-handoff", scope: "本单交接单 {handoff}", how: "只许在末尾追加（验收结论 / 复核结论），不得改动或删除前文" },
  { id: "new-handoff", scope: "docs/handoff/T-<日期>-<名称>.md（新建）", how: "可新建后续交接单；不得修改或删除其他既有交接单" },
  { id: "ledger", scope: "docs/ledger/*.md（不含 README.md）", how: "只许追加：卡片式台账可更新总览表短状态、在详情卡片“- **状态轨迹**：”末尾追加子项，或同时新增总览行与详情卡片；表格台账只许状态列末尾追加或新增行；不得改写、删除既有内容，不得删除台账文件" },
  { id: "proposal", scope: "docs/design/specs/proposal/*.md", how: "只许改提案卷首状态行（以“> **状态”或“- **状态”开头）与提案总表 README.md 里该提案一行；不得新建或删除提案文档" },
  { id: "todo", scope: "docs/plan/todo.md", how: "只许勾选既有 `- [ ]` 待办为 `- [x]` 并在原条目末尾追加验收结论/报告链接、在既有 `- [x]` 行末尾补注，或新增 `- [ ]` 后续待办行；严禁删除既有条目、改回 `[ ]`、改写原正文、改标题/普通说明/顶部 `> **最后更新：**` 行，不得触碰 `docs/plan/` 下其他文件" },
];

export interface AcceptCheckCtx {
  /** 本单交接单相对路径 */
  readonly handoffRel: string;
}

export const NEW_HANDOFF_RE = /^docs\/handoff\/T-\d{8}-[a-z0-9-]+\.md$/;
const LEDGER_RE = /^docs\/ledger\/[^/]+\.md$/;
const PROPOSAL_DOC_RE = /^docs\/design\/specs\/proposal\/[^/]+\.md$/;

/** 验收分支名：orch/<TaskID>-acc（只在本地，不推送） */
export const ACC_BRANCH_RE = /^orch\/(T-\d{8}-[a-z0-9-]+)-acc$/;
export const acceptanceBranchOf = (taskId: string): string => "orch/" + taskId + "-acc";
/** 每个验收 worktree 私有的上下文文件（git rev-parse --git-path 解析到该 worktree 的 gitdir 下） */
export const ACC_CONTEXT_FILE = "jenny-acceptance.json";

export interface AcceptContextFile {
  readonly task: string;
  readonly handoff: string;
  readonly tip: string;
  /** 本轮验收 worktree 获授权执行合并解冲突时的目标基准提交 sha（非空时 pre-commit 放行该笔 Merge commit，仍检查禁改路径/密钥/真值源） */
  readonly mergeTarget?: string;
}

/** 路径归属哪条规则；不属于任何一条返回 null */
export function classifyAcceptPath(path: string, ctx: AcceptCheckCtx): AcceptWriteRule["id"] | null {
  if (path.startsWith("docs/tests/")) return "tests";
  if (path === ctx.handoffRel) return "own-handoff";
  if (NEW_HANDOFF_RE.test(path)) return "new-handoff";
  if (LEDGER_RE.test(path) && path !== "docs/ledger/README.md") return "ledger";
  if (PROPOSAL_DOC_RE.test(path)) return "proposal";
  if (path === "docs/plan/todo.md") return "todo";
  return null;
}

/**
 * docs/plan/todo.md 的改动守卫：
 * - 禁止改动或删除任何非待办行（含标题、说明与顶部 `> **最后更新：**` 行，防止并行批次冲突）；
 * - 既有 `- [ ] <body>` 行只许改为同缩进的 `- [x] <body>`（可在原正文末尾追加结论/报告链接）；
 * - 既有 `- [x] <body>` 行只许在原正文末尾追加补注（严禁改回 `- [ ]` 或删改正文）；
 * - 纯新增行只许以 `^\s*- \[ \] \S` 开头（新增未勾选后续待办）。
 * 合法返回 null，否则返回第一条越界原因。
 */
export function todoCheckOnlyViolation(oldText: string, newText: string): string | null {
  const oldLines = oldText.replace(/\r\n/g, "\n").split("\n");
  const newLines = newText.replace(/\r\n/g, "\n").split("\n");
  const oldCount = new Map<string, number>();
  for (const l of oldLines) oldCount.set(l, (oldCount.get(l) ?? 0) + 1);
  const added: string[] = [];
  for (const l of newLines) {
    const c = oldCount.get(l) ?? 0;
    if (c > 0) oldCount.set(l, c - 1);
    else added.push(l);
  }
  const removed: string[] = [];
  for (const [l, c] of oldCount) for (let i = 0; i < c; i++) removed.push(l);

  const usedAdded = new Array<boolean>(added.length).fill(false);
  const TODO_ITEM_RE = /^([ \t]*)- \[([ x])\] (.+)$/;
  const parsedRemoved: { raw: string; indent: string; body: string }[] = [];
  for (const r of removed) {
    const rm = TODO_ITEM_RE.exec(r);
    if (rm === null) return "不得改动或删除非待办行：" + r.slice(0, 80);
    parsedRemoved.push({ raw: r, indent: rm[1]!, body: rm[3]!.trimEnd() });
  }
  // 按原正文长度降序匹配，并优先精确匹配，消除前缀包含条目反序勾选时的贪心误拒
  parsedRemoved.sort((a, b) => b.body.length - a.body.length);
  for (const r of parsedRemoved) {
    let matched = -1;
    for (let i = 0; i < added.length; i++) {
      if (usedAdded[i]) continue;
      const am = TODO_ITEM_RE.exec(added[i]!);
      if (am === null) continue;
      if (am[1] !== r.indent || am[2] !== "x") continue;
      const newBody = am[3]!.trimEnd();
      if (newBody === r.body) {
        matched = i;
        break;
      }
      if (matched === -1 && newBody.startsWith(r.body)) {
        matched = i;
      }
    }
    if (matched === -1) return "不得删除、改回 [ ] 或改写既有待办行：" + r.raw.slice(0, 80);
    usedAdded[matched] = true;
  }

  for (let i = 0; i < added.length; i++) {
    if (usedAdded[i]) continue;
    const a = added[i]!;
    if (!/^[ \t]*- \[ \] \S/.test(a)) {
      return "仅允许勾选既有待办行并末尾追加说明，或新增 - [ ] 待办行；越界新增：" + a.slice(0, 80);
    }
  }
  return null;
}

/**
 * 提案文档的改动是否只落在状态上：提案正文只许增删改以“> **状态”或“- **状态”开头的行（卷首两种写法并存，
 * P-12 / P-36 / P-40 等用列表格式，T-20261209-v0-2-friction 放开）；提案总表 README.md 只许改“| **P-数字** |”开头的提案行。
 * 按行多重集比较（不看顺序）；返回第一条越界行，没有越界返回 null。
 */
export function proposalStatusOnlyViolation(oldText: string, newText: string, isReadme: boolean): string | null {
  const allowed = (l: string): boolean => (isReadme ? /^\|\s*\*\*P-\d+[a-z]?\*\*\s*\|/.test(l) : /^(?:> |- )\*\*状态/.test(l));
  const count = new Map<string, number>();
  for (const l of oldText.split("\n")) count.set(l, (count.get(l) ?? 0) + 1);
  for (const l of newText.split("\n")) {
    const c = count.get(l) ?? 0;
    if (c > 0) count.set(l, c - 1);
    else if (!allowed(l)) return "新增 " + l;
  }
  for (const [l, c] of count) if (c > 0 && !allowed(l)) return "删除 " + l;
  return null;
}

/** 台账新增行含占位号（D_NEW_1 等）时，先用临时号干跑替换，再按只追加校验（不浪费正式号）；原有行里的占位号字样不动 */
function ledgerCheckText(oldText: string, text: string): string {
  const phs = findLedgerPlaceholders([addedLinesText(oldText, text)]);
  if (phs.size === 0) return text;
  const dry = new Map<string, string>();
  let seq = 999901;
  for (const [prefix, toks] of phs) for (const tok of toks) dry.set(tok, prefix === "G" ? "G-" + seq++ : prefix + seq++);
  return applyPlaceholderMapToAdded(oldText, text, dry);
}

/**
 * 一个文件的改动是否在验收线可写范围内。oldText 取验收起点 <tip> 的版本（不存在为 null），newText 取改后版本（删除为 null）。
 * 合法返回 null，否则返回一句违规原因（不含路径）。
 */
export function checkAcceptanceChange(path: string, oldText: string | null, newText: string | null, ctx: AcceptCheckCtx): string | null {
  const kind = classifyAcceptPath(path, ctx);
  switch (kind) {
    case "tests":
      return null;
    case "own-handoff":
      if (newText === null) return "不得删除本单交接单";
      if (oldText !== null && !newText.startsWith(oldText)) {
        const a = oldText.split("\n");
        const b = newText.split("\n");
        let i = 0;
        while (i < a.length && i < b.length && a[i] === b[i]) i++;
        return "本单交接单只许在末尾追加，第 " + (i + 1) + " 行起的前文被改动";
      }
      return null;
    case "new-handoff":
      if (oldText === null && newText !== null) return null;
      return newText === null ? "不得删除既有交接单" : "不得修改其他既有交接单（只许新建后续交接单）";
    case "ledger": {
      if (newText === null) return "不得删除台账文件";
      if (oldText === null) return null;
      const errs = checkLedgerAppendOnly(oldText, ledgerCheckText(oldText, newText));
      return errs.length === 0 ? null : "台账只许追加，既有内容被改写：" + errs[0]!.split("\n")[0];
    }
    case "proposal": {
      if (newText === null) return "不得删除提案文档";
      if (oldText === null) return "不得新建提案文档";
      const bad = proposalStatusOnlyViolation(oldText, newText, path.endsWith("/README.md"));
      return bad === null ? null : "提案只许改状态行，越界：" + bad.slice(0, 80);
    }
    case "todo": {
      if (newText === null) return "不得删除待办总表 docs/plan/todo.md";
      if (oldText === null) return "不得新建 docs/plan/todo.md";
      const bad = todoCheckOnlyViolation(oldText, newText);
      return bad === null ? null : "todo.md 越界：" + bad;
    }
    default:
      return "不在验收线可写范围内";
  }
}

/** 可写范围的人话清单（提示词与钩子 / 收单报错共用） */
export function renderAcceptWriteRules(handoffRel: string): string {
  return ACCEPT_WRITE_RULES.map((r) => "- " + r.scope.replace("{handoff}", handoffRel) + "：" + r.how).join("\n");
}

// ---------------------------------------------------------------------------
// std_factory DESIGNING 阶段写范围规则（单一真值源，对应扩展计划 §2.5 / R7）
// ---------------------------------------------------------------------------

export interface StdDesignWriteRule {
  readonly id: "target-jni" | "std-tapestry" | "std-checklist" | "task-log";
  /** 路径范围（人话，{targetModule} / {taskId} 渲染时替换） */
  readonly scope: string;
  /** 允许怎么改 */
  readonly how: string;
}

/** std_factory DESIGNING 阶段可写范围：唯一定义。提示词与收单检查共用 */
export const STD_DESIGN_WRITE_RULES: readonly StdDesignWriteRule[] = [
  { id: "target-jni", scope: "{targetModule}.jni", how: "目标模块蓝图，可新建或修改，严禁删除" },
  { id: "std-tapestry", scope: "library/std/Tapestry.toml", how: "标准库包清单，可修改（登记模块），严禁删除" },
  { id: "std-checklist", scope: "library/std/CHECKLIST.md 或 library/std/**/CHECKLIST.md", how: "标准库建设清单，可新建或修改，严禁删除" },
  { id: "task-log", scope: "docs/log/tasks/{taskId}.md", how: "本单任务日志，可新建或修改，严禁删除" },
];

export interface StdDesignCheckCtx {
  /** 本单交接单相对路径 */
  readonly handoffRel: string;
  /** 本单任务 ID */
  readonly taskId: string;
  /** 目标模块路径干（如 library/std/cmp/mod，不含 .jni / .jn 后缀） */
  readonly targetModule: string;
}

const STD_NESTED_CHECKLIST_RE = /^library\/std\/(?:[^/]+\/)+CHECKLIST\.md$/;

/** 路径归属哪条 DESIGNING 阶段规则；不属于任何一条返回 null */
export function classifyStdDesignPath(path: string, ctx: StdDesignCheckCtx): StdDesignWriteRule["id"] | null {
  if (path.includes("..") || path.includes("\\")) return null;
  if (path === ctx.targetModule + ".jni") return "target-jni";
  if (path === "library/std/Tapestry.toml") return "std-tapestry";
  if (path === "library/std/CHECKLIST.md" || STD_NESTED_CHECKLIST_RE.test(path)) return "std-checklist";
  if (path === "docs/log/tasks/" + ctx.taskId + ".md") return "task-log";
  return null;
}

/**
 * 一个文件的改动是否在 std_factory DESIGNING 阶段可写范围内。
 * oldText 取阶段起点版本（不存在为 null），newText 取改后版本（删除为 null）。
 * 合法返回 null，否则返回一句明确违规原因（不含路径）。
 */
export function checkStdDesignChange(
  path: string,
  oldText: string | null,
  newText: string | null,
  ctx: StdDesignCheckCtx,
): string | null {
  if (path.endsWith(".jn")) return "DESIGNING 阶段严禁写入、修改或删除 .jn 实现文件";
  const kind = classifyStdDesignPath(path, ctx);
  switch (kind) {
    case "target-jni":
      if (newText === null) return "DESIGNING 阶段不得删除目标蓝图文件";
      return null;
    case "std-tapestry":
      if (newText === null) return "DESIGNING 阶段不得删除 library/std/Tapestry.toml";
      if (oldText === null) return "DESIGNING 阶段只许修改既有 library/std/Tapestry.toml，不得新建";
      return null;
    case "std-checklist":
      if (newText === null) return "DESIGNING 阶段不得删除标准库 CHECKLIST.md";
      return null;
    case "task-log":
      if (newText === null) return "DESIGNING 阶段不得删除本单任务日志";
      return null;
    default:
      if (path.startsWith("compiler/") || path.startsWith("formal/") || path.startsWith("docs/design/specs/")) {
        return "不在 DESIGNING 阶段可写范围内（严禁触及 compiler/、formal/、docs/design/specs/）";
      }
      if (path.endsWith(".jni")) {
        return "不在 DESIGNING 阶段可写范围内（仅允许编辑本单目标蓝图 " + ctx.targetModule + ".jni）";
      }
      return "不在 DESIGNING 阶段可写范围内";
  }
}

/** DESIGNING 阶段可写范围的人话清单（提示词与收单报错共用） */
export function renderStdDesignWriteRules(ctx: Pick<StdDesignCheckCtx, "targetModule" | "taskId">): string {
  return STD_DESIGN_WRITE_RULES.map(
    (r) => "- " + r.scope.replace("{targetModule}", ctx.targetModule).replace("{taskId}", ctx.taskId) + "：" + r.how,
  ).join("\n");
}

/** DESIGNING 阶段写范围守卫上下文文件（存在任务 worktree 的 gitdir 下，不进工作树） */
export const STD_DESIGN_CONTEXT_FILE = "jenny-std-design.json";

export interface StdDesignContextFile {
  readonly task: string;
  readonly handoff: string;
  readonly targetModule: string;
  readonly tip: string;
}

export function stdDesignContextPath(root: string): string {
  const p = git(root, ["rev-parse", "--git-path", STD_DESIGN_CONTEXT_FILE]).out.trim();
  return p === "" ? "" : isAbsolute(p) ? p : join(root, p);
}

export function writeStdDesignContext(root: string, ctx: StdDesignContextFile): string {
  // 与 frozen 模式上下文互斥，确保两者不同时存在
  removeStdFrozenContext(root);
  const abs = stdDesignContextPath(root);
  if (abs === "") throw new Error("无法解析 worktree gitdir 路径以写入 " + STD_DESIGN_CONTEXT_FILE);
  writeFileSync(abs, JSON.stringify(ctx, null, 2) + "\n", "utf8");
  return abs;
}

export function readStdDesignContext(root: string): StdDesignContextFile | null {
  const abs = stdDesignContextPath(root);
  if (abs === "" || !existsSync(abs)) return null;
  try {
    const j = JSON.parse(readFileSync(abs, "utf8")) as Partial<StdDesignContextFile>;
    if (
      typeof j.task === "string" && j.task !== "" &&
      typeof j.handoff === "string" && j.handoff !== "" &&
      typeof j.targetModule === "string" && j.targetModule !== "" &&
      typeof j.tip === "string" && j.tip !== ""
    ) {
      return { task: j.task, handoff: j.handoff, targetModule: j.targetModule, tip: j.tip };
    }
  } catch { /* 格式损坏时按缺失处理 */ }
  return null;
}

export function removeStdDesignContext(root: string): void {
  const abs = stdDesignContextPath(root);
  if (abs !== "" && existsSync(abs)) {
    rmSync(abs, { force: true });
  }
}

/**
 * pre-commit 钩子：当 worktree 存在 STD_DESIGN_CONTEXT_FILE 时，对暂存区每个改动调用
 * checkStdDesignChange 校验，越界（如偷写 .jn 或改 compiler/）当场拒绝。
 */
export function stdDesignStagedViolations(root: string): {
  readonly context: StdDesignContextFile | null;
  readonly violations: string[];
} {
  const c = readStdDesignContext(root);
  if (c === null) return { context: null, violations: [] };
  const ctx: StdDesignCheckCtx = { handoffRel: c.handoff, targetModule: c.targetModule, taskId: c.task };
  const raw = git(root, ["diff", "--cached", "--name-status", "-z", "--no-renames"]).out.split("\0").filter((s) => s !== "");
  const violations: string[] = [];
  for (let i = 0; i + 1 < raw.length; i += 2) {
    const status = raw[i]!;
    const path = raw[i + 1]!;
    const oldText = showAt(root, c.tip, path);
    const newText = status.startsWith("D") ? null : showAt(root, "", path);
    const why = checkStdDesignChange(path, oldText, newText, ctx);
    if (why !== null) violations.push(path + "：" + why);
  }
  return { context: c, violations };
}

export interface StdFactoryScopeCtx {
  readonly targetModule: string;
  readonly taskId: string;
  readonly handoffRel: string;
  /** 可选：本批次编排器目录相对路径（如 docs/orchestrator/batches/B-...），用于放行编排器自动同步的 plan.md / runs / decisions / issues */
  readonly batchDirRel?: string;
  /** 蓝图模式：默认 "design"；"frozen" 模式下严禁修改任何 .jni、library/std/Tapestry.toml 与标准库 CHECKLIST.md */
  readonly blueprintMode?: "frozen" | "design";
}

const ORCH_BATCH_DIR_RE = /^docs\/orchestrator\/batches\/B-\d{8}-[a-z0-9-]+\//;

/**
 * frozen 模式禁改路径的唯一真值谓词（Std-Found-4 返工 F1/F2 单一真值源）：
 * - 对验收产物目录 docs/tests/** 豁免（放行验收线留出探针 .jni，不阻塞 REWORK 返工轮）；
 * - 严禁仓内其他任何位置的 .jni（大小写不敏感，含 library/std/**、benchmarks/** 等）、
 *   library/std/Tapestry.toml 与 library/std/CHECKLIST.md / 嵌套 CHECKLIST.md；
 * - 路径穿越（..）或绝对路径（/ 开头）一律失败关闭，不享受 docs/tests/ 豁免。
 * 允许返回 null，禁改返回原因（不含路径前缀）。
 */
export function frozenBlueprintForbiddenReason(path: string): string | null {
  const p = path.replace(/\\/g, "/").trim();
  if (p === "") return null;
  if (p.includes("..") || p.startsWith("/")) {
    return "非法路径（禁止路径穿越或绝对路径）";
  }
  if (p.startsWith("docs/tests/")) return null;
  if (/\.jni$/i.test(p)) {
    return "FC-3/FC-5 拦截——frozen 模式下严禁改动或新增任何 .jni 蓝图文件（须保持 0 字节改动；验收探针 docs/tests/** 除外）";
  }
  if (p === "library/std/Tapestry.toml") {
    return "FC-3/FC-5 拦截——frozen 模式下严禁改动 library/std/Tapestry.toml（须保持 0 字节改动）";
  }
  if (p === "library/std/CHECKLIST.md" || STD_NESTED_CHECKLIST_RE.test(p)) {
    return "FC-3/FC-5 拦截——frozen 模式下严禁改动标准库 CHECKLIST.md";
  }
  return null;
}

/**
 * FC-5：std_factory 全任务改动范围守卫（单一真值源）。
 * - design 模式（默认）：放行目标模块 .jni/.jn、Tapestry.toml、CHECKLIST.md、本单交接单/任务日志、docs/tests/**、
 *   docs/ledger/*.md（不含 README.md）、docs/plan/todo.md 及编排器批次同步目录；
 * - frozen 模式（Std-Found-4）：禁改路径统一委托 frozenBlueprintForbiddenReason（豁免验收产物 docs/tests/**，
 *   严禁 library/** 及其他位置的 .jni、library/std/Tapestry.toml 与标准库 CHECKLIST.md 的 0 字节铁锁），
 *   仅放行目标 .jn 及任务日志/交接单/验收产物/批次同步目录；
 * 任何触及 compiler/**、formal/**、docs/design/specs/**、无关 docs/plan/*.md 或无关 library/std/ 模块的改动一律失败关闭拦截。
 */
export function checkStdFactoryTaskScope(changedFiles: readonly string[], ctx: StdFactoryScopeCtx): string[] {
  const targetJni = ctx.targetModule.replace(/\\/g, "/") + ".jni";
  const targetJn = ctx.targetModule.replace(/\\/g, "/") + ".jn";
  const handoff = ctx.handoffRel.replace(/\\/g, "/");
  const taskLog = "docs/log/tasks/" + ctx.taskId + ".md";
  const batchPrefix = ctx.batchDirRel !== undefined ? ctx.batchDirRel.replace(/\\/g, "/").replace(/\/+$/, "") + "/" : null;
  const frozen = ctx.blueprintMode === "frozen";

  const violations: string[] = [];
  for (const raw of changedFiles) {
    const p = raw.replace(/\\/g, "/").trim();
    if (p === "") continue;
    if (p.includes("..") || p.startsWith("/")) {
      violations.push(p + "：非法路径（禁止路径穿越或绝对路径）");
      continue;
    }
    if (p.startsWith("compiler/") || p.startsWith("formal/") || p.startsWith("docs/design/specs/")) {
      violations.push(p + "：FC-5 拦截——std_factory 任务严禁修改 compiler/、formal/ 或 docs/design/specs/");
      continue;
    }
    if (frozen) {
      const frozenWhy = frozenBlueprintForbiddenReason(p);
      if (frozenWhy !== null) {
        violations.push(p + "：" + frozenWhy);
        continue;
      }
    }
    const allowed =
      (!frozen && p === targetJni) ||
      p === targetJn ||
      (!frozen && p === "library/std/Tapestry.toml") ||
      (!frozen && (p === "library/std/CHECKLIST.md" || STD_NESTED_CHECKLIST_RE.test(p))) ||
      p === handoff ||
      p === taskLog ||
      p.startsWith("docs/tests/") ||
      (LEDGER_RE.test(p) && p !== "docs/ledger/README.md") ||
      p === "docs/plan/todo.md" ||
      (batchPrefix !== null ? p.startsWith(batchPrefix) : ORCH_BATCH_DIR_RE.test(p));
    if (!allowed) {
      if (p.startsWith("library/std/")) {
        violations.push(
          frozen
            ? p + "：FC-5 拦截——frozen 模式下仅允许新建或替换目标实现 " + targetJn + "（严禁触碰其他标准库文件）"
            : p + "：FC-5 拦截——不在本单目标模块 " + ctx.targetModule + ".{jni,jn} 或允许的标准库清单范围内",
        );
      } else {
        violations.push(p + "：FC-5 拦截——不在 std_factory 任务允许改动范围内");
      }
    }
  }
  return violations;
}

// ---------------------------------------------------------------------------
// std_factory frozen 模式工作树提交前铁锁（与 STD_DESIGN_CONTEXT_FILE 互斥，直接复用 checkStdFactoryTaskScope 单一真值源）
// ---------------------------------------------------------------------------

/** frozen 模式可写范围说明（仅用于报错/提示展示，判定一律委托 checkStdFactoryTaskScope(..., blueprintMode: "frozen")） */
export const STD_FROZEN_WRITE_RULES: readonly { readonly id: string; readonly scope: string; readonly how: string }[] = [
  { id: "target-jn", scope: "{targetModule}.jn", how: "目标模块实现文件，可新建或替换，严禁删除（library/** 及其他位置 .jni、library/std/Tapestry.toml、CHECKLIST.md 均须保持 0 字节改动；验收探针 docs/tests/** 除外）" },
  { id: "task-log", scope: "docs/log/tasks/{taskId}.md", how: "本单任务日志，可新建或修改，严禁删除" },
  { id: "own-handoff", scope: "本单交接单 {handoff}", how: "可追加完成情况汇总，严禁删除" },
  { id: "accept-artifacts", scope: "docs/tests/**、docs/ledger/*.md（不含 README.md）、docs/plan/todo.md 与本批次编排目录", how: "验收产物与编排同步文档" },
];

export interface StdFrozenCheckCtx {
  readonly handoffRel: string;
  readonly taskId: string;
  readonly targetModule: string;
  readonly batchDirRel?: string;
}

export function renderStdFrozenWriteRules(ctx: Pick<StdFrozenCheckCtx, "targetModule" | "taskId"> & { readonly handoffRel?: string }): string {
  const handoff = ctx.handoffRel ?? "docs/handoff/" + ctx.taskId + ".md";
  return STD_FROZEN_WRITE_RULES.map(
    (r) =>
      "- " +
      r.scope
        .replace("{targetModule}", ctx.targetModule)
        .replace("{taskId}", ctx.taskId)
        .replace("{handoff}", handoff) +
      "：" +
      r.how,
  ).join("\n");
}

/** frozen 模式写范围守卫上下文文件（存在任务 worktree 的 gitdir 下，与 jenny-std-design.json 互斥） */
export const STD_FROZEN_CONTEXT_FILE = "jenny-std-frozen.json";

export interface StdFrozenContextFile {
  readonly task: string;
  readonly handoff: string;
  readonly targetModule: string;
  readonly baseTip: string;
  readonly batchDirRel?: string;
}

export function stdFrozenContextPath(root: string): string {
  const p = git(root, ["rev-parse", "--git-path", STD_FROZEN_CONTEXT_FILE]).out.trim();
  return p === "" ? "" : isAbsolute(p) ? p : join(root, p);
}

export function writeStdFrozenContext(root: string, ctx: StdFrozenContextFile): string {
  // 与 DESIGNING 上下文互斥，确保 frozen 模式下不存在 jenny-std-design.json
  removeStdDesignContext(root);
  const abs = stdFrozenContextPath(root);
  if (abs === "") throw new Error("无法解析 worktree gitdir 路径以写入 " + STD_FROZEN_CONTEXT_FILE);
  writeFileSync(abs, JSON.stringify(ctx, null, 2) + "\n", "utf8");
  return abs;
}

export function readStdFrozenContext(root: string): StdFrozenContextFile | null {
  const abs = stdFrozenContextPath(root);
  if (abs === "" || !existsSync(abs)) return null;
  try {
    const j = JSON.parse(readFileSync(abs, "utf8")) as Partial<StdFrozenContextFile>;
    if (
      typeof j.task === "string" && j.task !== "" &&
      typeof j.handoff === "string" && j.handoff !== "" &&
      typeof j.targetModule === "string" && j.targetModule !== "" &&
      typeof j.baseTip === "string" && j.baseTip !== ""
    ) {
      return {
        task: j.task,
        handoff: j.handoff,
        targetModule: j.targetModule,
        baseTip: j.baseTip,
        ...(typeof j.batchDirRel === "string" && j.batchDirRel !== "" ? { batchDirRel: j.batchDirRel } : {}),
      };
    }
  } catch { /* 格式损坏时按缺失处理 */ }
  return null;
}

export function removeStdFrozenContext(root: string): void {
  const abs = stdFrozenContextPath(root);
  if (abs !== "" && existsSync(abs)) {
    rmSync(abs, { force: true });
  }
}

/**
 * frozen 模式单文件改动守卫：路径范围唯一委托 checkStdFactoryTaskScope(..., blueprintMode: "frozen")，
 * 另禁删目标 .jn、本单交接单与任务日志。合法返回 null，否则返回违规原因。
 */
export function checkStdFrozenChange(
  path: string,
  _oldText: string | null,
  newText: string | null,
  ctx: StdFrozenCheckCtx,
): string | null {
  const scopeErrs = checkStdFactoryTaskScope([path], {
    targetModule: ctx.targetModule,
    taskId: ctx.taskId,
    handoffRel: ctx.handoffRel,
    ...(ctx.batchDirRel === undefined ? {} : { batchDirRel: ctx.batchDirRel }),
    blueprintMode: "frozen",
  });
  if (scopeErrs.length > 0) {
    const prefix = path.replace(/\\/g, "/").trim() + "：";
    const first = scopeErrs[0]!;
    return first.startsWith(prefix) ? first.slice(prefix.length) : first;
  }
  const norm = path.replace(/\\/g, "/").trim();
  if (newText === null) {
    if (norm === ctx.targetModule.replace(/\\/g, "/") + ".jn") return "frozen 模式下不得删除目标实现文件 " + norm;
    if (norm === ctx.handoffRel.replace(/\\/g, "/")) return "frozen 模式下不得删除本单交接单";
    if (norm === "docs/log/tasks/" + ctx.taskId + ".md") return "frozen 模式下不得删除本单任务日志";
  }
  return null;
}

/**
 * pre-commit 钩子：当 worktree 存在 STD_FROZEN_CONTEXT_FILE 时，对暂存区每个改动调用
 * checkStdFrozenChange（底层委托 checkStdFactoryTaskScope(..., blueprintMode: "frozen")），
 * 暂存任何 .jni、library/std/Tapestry.toml、CHECKLIST.md 或越界路径当场拒绝提交。
 */
export function stdFrozenStagedViolations(root: string): {
  readonly context: StdFrozenContextFile | null;
  readonly violations: string[];
} {
  const c = readStdFrozenContext(root);
  if (c === null) return { context: null, violations: [] };
  const ctx: StdFrozenCheckCtx = {
    handoffRel: c.handoff,
    targetModule: c.targetModule,
    taskId: c.task,
    ...(c.batchDirRel === undefined ? {} : { batchDirRel: c.batchDirRel }),
  };
  const raw = git(root, ["diff", "--cached", "--name-status", "-z", "--no-renames"]).out.split("\0").filter((s) => s !== "");
  const violations: string[] = [];
  for (let i = 0; i + 1 < raw.length; i += 2) {
    const status = raw[i]!;
    const path = raw[i + 1]!;
    const oldText = showAt(root, c.baseTip, path);
    const newText = status.startsWith("D") ? null : showAt(root, "", path);
    const why = checkStdFrozenChange(path, oldText, newText, ctx);
    if (why !== null) violations.push(path + "：" + why);
  }
  return { context: c, violations };
}

const showAt = (root: string, rev: string, path: string): string | null => {
  const r = git(root, ["cat-file", "-p", rev + ":" + path]);
  return r.code === 0 ? r.out : null;
};

/** 读验收 worktree 的上下文文件；缺失时按约定推导（交接单 docs/handoff/<TaskID>.md，起点 merge-base(HEAD, orch/<TaskID>)，再不行退到 HEAD） */
export function readAcceptContext(root: string, taskId: string): AcceptContextFile {
  const p = git(root, ["rev-parse", "--git-path", ACC_CONTEXT_FILE]).out.trim();
  const abs = p === "" ? "" : isAbsolute(p) ? p : join(root, p);
  if (abs !== "" && existsSync(abs)) {
    try {
      const j = JSON.parse(readFileSync(abs, "utf8")) as Partial<AcceptContextFile>;
      if (j.task === taskId && typeof j.handoff === "string" && typeof j.tip === "string" && j.tip !== "") {
        return {
          task: taskId,
          handoff: j.handoff,
          tip: j.tip,
          ...(typeof j.mergeTarget === "string" && j.mergeTarget !== "" ? { mergeTarget: j.mergeTarget } : {}),
        };
      }
    } catch { /* 落到推导 */ }
  }
  const mb = git(root, ["merge-base", "HEAD", "refs/heads/orch/" + taskId]).out.trim();
  return { task: taskId, handoff: "docs/handoff/" + taskId + ".md", tip: mb !== "" ? mb : "HEAD" };
}

/**
 * 检查验收 worktree 当前是否正处于已授权的合并解冲突提交（MERGE_HEAD 存在且指向上下文记录的 mergeTarget）。
 * - `authorized: true`：pre-commit 放行本笔 Merge commit 的文件范围（仍继续跑禁改路径、密钥、真值源与 tools 类型检查）；
 * - `unauthorizedReason`：MERGE_HEAD 存在但未获授权或指向非目标提交时拒绝。
 */
export function checkAcceptMergeState(root: string, taskId: string): { authorized: boolean; unauthorizedReason?: string } {
  const gp = git(root, ["rev-parse", "--git-path", "MERGE_HEAD"]).out.trim();
  const abs = gp === "" ? "" : isAbsolute(gp) ? gp : join(root, gp);
  if (abs === "" || !existsSync(abs)) return { authorized: false };
  const mergeHead = readFileSync(abs, "utf8").trim().split("\n")[0]?.trim() ?? "";
  const ctx = readAcceptContext(root, taskId);
  if (ctx.mergeTarget === undefined || ctx.mergeTarget === "") {
    return { authorized: false, unauthorizedReason: "本轮验收未授权合并其他分支（检测到 MERGE_HEAD " + mergeHead.slice(0, 8) + "）" };
  }
  if (mergeHead !== ctx.mergeTarget) {
    return { authorized: false, unauthorizedReason: "合并目标与授权基准不符：期望 " + ctx.mergeTarget.slice(0, 8) + "，实际 MERGE_HEAD " + mergeHead.slice(0, 8) };
  }
  return { authorized: true };
}

/**
 * pre-commit 钩子：验收分支上暂存区的每个改动，对照验收起点 <tip> 调用 checkAcceptanceChange（累计口径：
 * 第二次提交修改自己刚新建的后续交接单仍算“新建”）。若当前为已授权的合并解冲突提交，放行文件白名单（禁改路径/密钥/真值源仍由上层钩子检查）。
 * 返回违规条目（已含路径），空数组表示放行。
 */
export function acceptanceStagedViolations(root: string, taskId: string): string[] {
  const mg = checkAcceptMergeState(root, taskId);
  if (mg.authorized) return [];
  if (mg.unauthorizedReason !== undefined) return [mg.unauthorizedReason];
  const c = readAcceptContext(root, taskId);
  const ctx: AcceptCheckCtx = { handoffRel: c.handoff };
  const raw = git(root, ["diff", "--cached", "--name-status", "-z", "--no-renames"]).out.split("\0").filter((s) => s !== "");
  const out: string[] = [];
  for (let i = 0; i + 1 < raw.length; i += 2) {
    const status = raw[i]!;
    const path = raw[i + 1]!;
    const oldText = showAt(root, c.tip, path);
    const newText = status.startsWith("D") ? null : showAt(root, "", path);
    const why = checkAcceptanceChange(path, oldText, newText, ctx);
    if (why !== null) out.push(path + "：" + why);
  }
  return out;
}
