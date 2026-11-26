// ============================================================================
// preflight —— 提交前与验收前统一查漏脚本（T-20261121-preflight-hooks-tickets，编排地基工具单 1）
//
// 设计依据：docs/design/tools/agent_orchestrator_design.md §3.1、§3.2、§6.2；零新增第三方依赖（Node 原生 API + 现有 python3）。
//
// 用法（仓库根目录或 compiler/ 目录下都行）：
//   node tools/preflight.ts --task <TaskID> [--base <ref>] [--predict <path>] [--skip-impact] [--skip-census]
//                                    [--impact-filter <子串>]... [--json <out>]
//     --task          任务 ID（T-YYYYMMDD-短名），必填
//     --base          对照基准，默认 develop；所有“相对基准的改动”都按 merge-base(<base>, HEAD)..HEAD 计，
//                     develop 前进后分支不会把别人的合入算成自己的改动
//     --predict       impact_scan 预测清单 JSON 文件；缺省时取任务日志里的 ```json impact-predict 代码块
//     --skip-impact   跳过第 6 项（impact_scan 预测比对）
//     --skip-census   跳过第 8 项（patch_census）
//     --impact-filter 透传给 impact_scan 的 --filter（可重复）；只用于缩小比对范围加快试跑，正式验收不要用
//     --json          把每项结果、impact_scan 差异与 patch_census 实测输出写成 JSON 报告
//
// 8 项检查（序号与设计 §3.1 一致）：
//   1 四大真值源零漂移（grammar/diag/attr/builtin-check；改动触及 tools/**/*.ts 时另跑 tools 类型检查）   2 三件套闭环（任务日志、交接单汇总、台账点名）
//   3 工作区洁净与防越界（禁改文件、疑似密钥）            4 临时措施标记登记（须为 T 号且已登记在台账）
//   5 提交标记格式（[<已登记 Agent>] 前缀与 Agent:、Task: 尾标）
//   6 impact_scan 预测比对（预测外变化 → 退出码 2）        7 台账状态列只追加（全部台账按编号跨文件核对，允许整行归档）
//   8 patch_census 双目录实跑（第 1 个参数是当前树，第 2 个是基准树；与 impact_scan 相反）
//
// 开始前要求：已追踪文件无未提交改动（测的是提交态）；jenny.code-workspace、.orchestrator/ 的改动不计入。
//
// 退出码：0 全过；1 第 1～5、7 项有失败，或第 8 项工具自身失败，或参数 / 环境错误；
//         2 只有第 6 项发现预测清单之外的变化（编排器据此直接进人类决策门，不当普通重试）。
//         两类同时出现时返回 1：先把机械问题修掉，修完再看 2。
//
// 同一份规则也给 Git 钩子复用（tools/githooks/ 的两个脚本只是壳）：
//   node tools/preflight.ts --hook pre-commit
//   node tools/preflight.ts --hook commit-msg <提交信息文件>
// 启用钩子：git config core.hooksPath tools/githooks（本脚本不改任何 git 配置）。
//
// 非阻断提示：存在 docs/orchestrator/batches/*/plan.md 时调用 tickets.ts 的一致性检查，
// 偏差打印 [WARN]，不改变退出码（plan.md 是副本，以权威来源为准）。
// ============================================================================

import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { checkPlanConsistency } from "./tickets.ts";

// ---------------------------------------------------------------------------
// 常量
// ---------------------------------------------------------------------------

export const LEDGER_DIR_REL = "docs/ledger/";
export const LEDGER_REL = "docs/ledger/compiler.md";
/** 归属台账守卫的清单文件：docs/ledger/*.md（排除 README.md） */
export function isLedgerFile(f: string): boolean {
  return f.startsWith(LEDGER_DIR_REL) && f.endsWith(".md") && f !== LEDGER_DIR_REL + "README.md";
}
export const AGENT_TABLE_REL = "docs/rules/agent_collaboration.md";
/** 禁止出现在提交里的单个文件 */
export const FORBIDDEN_FILES: readonly string[] = ["jenny.code-workspace"];
/** 禁止出现在提交里的目录前缀（只读归档、编排运行态） */
export const FORBIDDEN_DIRS: readonly string[] = [".orchestrator/", "docs/design/archive/", "library/archive/"];
/** 已退役的 Agent 标识 → 现行标识（只用来给出更准的报错提示；新提交不认旧名） */
export const RETIRED_AGENT_IDS: Readonly<Record<string, string>> = {
  "devin-impl": "devin-code",
  "grok-impl": "grok-code",
  "antigravity-noen": "agy-code",
  "antigravity": "agy-design",
};
/** [检查命令, 重新生成命令]，顺序固定 */
export const TRUTH_CHECKS: readonly (readonly [string, string])[] = [
  ["grammar-check", "grammar-sync"],
  ["diag-check", "diag-sync"],
  ["attr-check", "attr-sync"],
  ["builtin-check", "builtin-sync"],
];
/** 第 6 项：改动触到这些目录而没给预测清单时，按全空预测清单比对 */
const IMPACT_DIRS: readonly string[] = ["compiler/src/", "library/", "docs/design/specs/"];
/** pre-commit：暂存区触到这些路径才跑四项 *-check */
const PRECOMMIT_TRUTH_DIRS: readonly string[] = ["docs/design/specs/", "library/builtin/", "compiler/src/", "compiler/tests/spec_corpus/"];
const TASK_ID_RE = /^T-\d{8}-[a-z0-9-]+$/;
/** 提交标记标准格式示例（报错时打印） */
export const COMMIT_FORMAT_EXAMPLE = [
  "[agy-code] feat(scope): 一句话摘要",
  "",
  "Agent: agy-code",
  "Task: T-20261121-example",
  "Co-Authored-By: <模型名>",
].join("\n");

/** 临时措施标记前缀；拆开写，免得本文件自己被第 4 项扫到 */
const TEMP_OPEN = "TEMP" + "(";
const tempTag = (inner: string): string => TEMP_OPEN + inner + ")";

// ---------------------------------------------------------------------------
// git 与文件小工具
// ---------------------------------------------------------------------------

export interface GitResult {
  readonly code: number;
  readonly out: string;
  readonly err: string;
}

/** 在 root 下跑 git（不经 shell）；core.quotepath=false 让中文路径原样输出 */
export function git(root: string, args: readonly string[], input?: string): GitResult {
  const r = spawnSync("git", ["-c", "core.quotepath=false", ...args], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 1 << 29,
    ...(input === undefined ? {} : { input }),
  });
  return { code: r.status ?? -1, out: r.stdout ?? "", err: r.stderr ?? "" };
}

export function repoRootOf(cwd: string): string | null {
  const r = git(cwd, ["rev-parse", "--show-toplevel"]);
  return r.code === 0 ? r.out.trim() : null;
}

/** git show <rev>:<path>，不存在返回 null */
export function showAt(root: string, rev: string, rel: string): string | null {
  const r = git(root, ["show", `${rev}:${rel}`]);
  return r.code === 0 ? r.out : null;
}

function splitZ(s: string): string[] {
  return s.split("\0").filter((x) => x !== "");
}

function inDirs(file: string, dirs: readonly string[]): boolean {
  return dirs.some((d) => file.startsWith(d));
}

// ---------------------------------------------------------------------------
// diff 解析：新增行
// ---------------------------------------------------------------------------

export interface AddedLine {
  readonly file: string;
  readonly line: number;
  readonly text: string;
}

/** 解析 unified diff 的新增行；按 hunk 头里的行数计数，所以内容以“++ ”“-- ”开头的行不会被当成文件头 */
export function parseAddedLines(diff: string): AddedLine[] {
  const out: AddedLine[] = [];
  let file = "";
  let remOld = 0;
  let remNew = 0;
  let ln = 0;
  for (const raw of diff.split("\n")) {
    if (remOld > 0 || remNew > 0) {
      const c = raw[0];
      if (c === " ") { remOld--; remNew--; ln++; continue; }
      if (c === "-") { remOld--; continue; }
      if (c === "+") { out.push({ file, line: ln, text: raw.slice(1) }); remNew--; ln++; continue; }
      if (c === "\\") continue; // “\ No newline at end of file”
      remOld = 0; remNew = 0; // 防御：hunk 提前结束
    }
    if (raw.startsWith("+++ ")) {
      const p = raw.slice(4).replace(/\t.*$/, "");
      file = p === "/dev/null" ? "" : p.replace(/^b\//, "");
      continue;
    }
    const h = /^@@ -\d+(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(raw);
    if (h !== null) {
      remOld = h[1] === undefined ? 1 : Number(h[1]);
      remNew = h[3] === undefined ? 1 : Number(h[3]);
      ln = Number(h[2]);
    }
  }
  return out;
}

const DIFF_FLAGS = ["--no-color", "--no-ext-diff", "--no-textconv", "--no-renames", "-U0", "--src-prefix=a/", "--dst-prefix=b/"] as const;

// ---------------------------------------------------------------------------
// 共用规则：禁改文件、疑似密钥、真值源检查
// ---------------------------------------------------------------------------

/** 在文件清单里挑出禁止提交的路径，返回 [路径, 原因] */
export function findForbiddenPaths(files: readonly string[]): [string, string][] {
  const bad: [string, string][] = [];
  for (const f of files) {
    if (FORBIDDEN_FILES.includes(f) || FORBIDDEN_FILES.some((x) => f.endsWith("/" + x))) bad.push([f, "用户本地工作区文件，不属于任何任务"]);
    else if (f.startsWith(".orchestrator/")) bad.push([f, "编排器本地运行态，严禁入库"]);
    else if (f.startsWith("docs/design/archive/") || f.startsWith("library/archive/")) bad.push([f, "只读归档目录，不修改"]);
  }
  return bad;
}

/** 疑似密钥模式。Lark Webhook 地址不在其中：按用户 2026-11-20 裁定，它由 IP 白名单保护并登记在协作规范 Agent 表里 */
const SECRET_PATTERNS: readonly (readonly [string, RegExp])[] = [
  ["私钥块", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ["JENNY_LARK_SECRET 明文赋值", /JENNY_LARK_SECRET\s*=\s*["']?(?![$<])[A-Za-z0-9+\/_.-]{8,}/],
  ["疑似明文密钥赋值", /(?:app_secret|APP_SECRET|SIGN_SECRET|secret_key)["']?\s*[:=]\s*["'][A-Za-z0-9+/_-]{16,}["']/],
  ["AWS Access Key", /AKIA[0-9A-Z]{16}/],
  ["GitHub Token", /gh[pousr]_[A-Za-z0-9]{36}/],
  ["Slack Token", /xox[baprs]-[A-Za-z0-9-]{10,}/],
  ["Anthropic API Key", /sk-ant-[A-Za-z0-9_-]{20,}/],
];

export function scanSecrets(added: readonly AddedLine[]): string[] {
  const hits: string[] = [];
  for (const a of added) {
    for (const [name, re] of SECRET_PATTERNS) {
      if (re.test(a.text)) hits.push(`${a.file}:${a.line}  ${name}`);
    }
  }
  return hits;
}

/**
 * 逐个提交扫描 mb..HEAD 里每个非合并提交触及的路径与新增行（终态净 diff 看不到“中间提交引入、后面又删掉”的内容，
 * 而编排器会把整条分支推上远端，历史对象一并带走）。返回带短 SHA 的报错行；
 * finalPaths / finalSecretKeys 里已经由终态扫描报过的同一路径、同一文件同一类型不重复报。
 */
export function scanHistory(root: string, mb: string, finalPaths: ReadonlySet<string>, finalSecretKeys: ReadonlySet<string>): string[] {
  const lines: string[] = [];
  const MARK = "@@COMMIT@@";
  const names = git(root, ["log", "--no-merges", "--no-renames", "--name-only", `--format=${MARK}%H`, `${mb}..HEAD`]).out;
  const diff = git(root, ["log", "--no-merges", ...DIFF_FLAGS, "-p", `--format=${MARK}%H`, `${mb}..HEAD`]).out;
  for (const chunk of names.split(MARK)) {
    const nl = chunk.indexOf("\n");
    if (nl < 0) continue;
    const sha = chunk.slice(0, nl).trim().slice(0, 8);
    const paths = chunk.slice(nl + 1).split("\n").map((s) => s.trim()).filter((s) => s !== "");
    for (const [f, why] of findForbiddenPaths(paths)) {
      if (!finalPaths.has(f)) lines.push(`中间提交 ${sha} 触及禁止入库的路径：${f}（${why}；后面的提交即使删掉，推送后历史里仍在，须 rebase 清掉这个提交）`);
    }
  }
  for (const chunk of diff.split(MARK)) {
    const nl = chunk.indexOf("\n");
    if (nl < 0) continue;
    const sha = chunk.slice(0, nl).trim().slice(0, 8);
    for (const a of parseAddedLines(chunk.slice(nl + 1))) {
      for (const [name, re] of SECRET_PATTERNS) {
        if (re.test(a.text) && !finalSecretKeys.has(`${a.file}\0${name}`)) lines.push(`中间提交 ${sha} 疑似密钥：${a.file}:${a.line}  ${name}（后面的提交即使删掉，推送后历史里仍在，须 rebase 清掉这个提交）`);
      }
    }
  }
  return lines;
}

interface Proc {
  readonly code: number;
  readonly out: string;
}

function runAsync(cmd: string, args: readonly string[], cwd: string): Promise<Proc> {
  return new Promise((res) => {
    const p = spawn(cmd, args, { cwd, stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    p.stdout.on("data", (d: Buffer) => { out += d.toString("utf8"); });
    p.stderr.on("data", (d: Buffer) => { out += d.toString("utf8"); });
    p.on("error", (e) => res({ code: -1, out: String(e) }));
    p.on("close", (code) => res({ code: code ?? -1, out }));
  });
}

/** tools/ 下受类型检查守卫的 .ts（排除 tools/vscode-jenny/ 与 node_modules） */
export function isToolsTs(f: string): boolean {
  return f.startsWith("tools/") && f.endsWith(".ts") && !f.startsWith("tools/vscode-jenny/") && !f.includes("/node_modules/");
}

export const TOOLS_TSC_REL = "compiler/node_modules/typescript/bin/tsc";

export interface ToolsTypecheck {
  /** 没有 compiler/node_modules/typescript（或没有 tools/tsconfig.json）：跳过，不算失败 */
  readonly skipped: boolean;
  readonly ok: boolean;
  readonly out: string;
}

/** tools/ 的类型检查守卫：复用 compiler/node_modules 里的 tsc，不在 tools/ 下装包；不进 compiler/tools/regress.ts，免得 compiler/ 反向耦合顶层 tools/ */
export async function runToolsTypecheck(root: string): Promise<ToolsTypecheck> {
  const tsc = join(root, TOOLS_TSC_REL);
  if (!existsSync(tsc) || !existsSync(join(root, "tools", "tsconfig.json"))) return { skipped: true, ok: true, out: "" };
  const r = await runAsync(process.execPath, [tsc, "-p", join(root, "tools", "tsconfig.json")], root);
  const lines = r.out.trim().split("\n").filter((l) => l !== "");
  return { skipped: false, ok: r.code === 0, out: lines.slice(0, 12).join("\n") + (lines.length > 12 ? "\n  …（共 " + lines.length + " 行）" : "") };
}

export interface TruthCheckFailure {
  readonly check: string;
  readonly fix: string;
  readonly tail: string;
}

/** 四项真值源检查并发运行（与 regress 同口径：在 compiler/ 下 node src/jenny.ts <命令>） */
export async function runTruthChecks(root: string): Promise<TruthCheckFailure[]> {
  const cwd = join(root, "compiler");
  const results = await Promise.all(TRUTH_CHECKS.map(([c]) => runAsync(process.execPath, ["src/jenny.ts", c], cwd)));
  const failures: TruthCheckFailure[] = [];
  results.forEach((r, i) => {
    if (r.code === 0) return;
    const [check, sync] = TRUTH_CHECKS[i]!;
    const lines = r.out.trim().split("\n");
    failures.push({ check, fix: `cd compiler && node src/jenny.ts ${sync}`, tail: lines.slice(0, 12).join("\n") + (lines.length > 12 ? `\n  …（共 ${lines.length} 行）` : "") });
  });
  return failures;
}

// ---------------------------------------------------------------------------
// Agent 标识表与提交信息
// ---------------------------------------------------------------------------

/** 读协作规范 §1 现行 Agent 表第 1 列（排除 human） */
export function loadAgentIds(text: string): string[] {
  const start = text.search(/^## 1\./m);
  if (start < 0) return [];
  const rest = text.slice(start + 3);
  const next = rest.search(/^## /m);
  const sec = next < 0 ? rest : rest.slice(0, next);
  const ids: string[] = [];
  for (const line of sec.split("\n")) {
    const m = /^\|\s*`([a-z0-9-]+)`\s*\|/.exec(line);
    if (m !== null && m[1] !== "human") ids.push(m[1]!);
  }
  return ids;
}

const TRAILER_LINE_RE = /^([A-Za-z][A-Za-z0-9-]*):[ \t]*(.*)$/;

/**
 * 取提交信息末尾的 “Key: value” 尾标（Agent:、Task:、Co-Authored-By: …）。
 * 从文末向上连续吸收“每行都是 Key: value”的段落，遇到第一个不是纯尾标的段落（正文或主题）就停——
 * 既认紧邻写法，也认 Claude CLI 在 Task: 与 Co-Authored-By: 之间隔一个空行的写法。首段（主题）不当尾标。
 */
export function parseTrailers(msg: string): Record<string, string[]> {
  const text = msg.replace(/\r/g, "").replace(/\s+$/, "");
  const paras = text.split(/\n[ \t]*\n/);
  const out: Record<string, string[]> = {};
  for (let i = paras.length - 1; i >= 1; i--) {
    const lines = paras[i]!.split("\n").filter((l) => l.trim() !== "");
    if (lines.length === 0 || !lines.every((l) => TRAILER_LINE_RE.test(l))) break;
    for (const line of lines) {
      const m = TRAILER_LINE_RE.exec(line)!;
      (out[m[1]!.toLowerCase()] ??= []).push(m[2]!.trim());
    }
  }
  return out;
}

export interface CommitVerdict {
  readonly skipped: boolean;
  readonly errors: string[];
}

/**
 * 校验一条提交信息：[<已登记 Agent>] 前缀，尾标 Agent: 与前缀一致，Task: 为任务 ID。
 * expectTask 给定时（preflight）Task 尾标必须等于它；没给（commit-msg 钩子）只校验格式。
 * Merge 提交、human 提交（[human] 前缀或 Agent: human）不作要求。
 */
export function validateCommitMessage(msg: string, agentIds: readonly string[], expectTask?: string): CommitVerdict {
  const subject = (msg.split("\n")[0] ?? "").trim();
  const tr = parseTrailers(msg);
  if (/^Merge /.test(subject)) return { skipped: true, errors: [] };
  if (/^\[human\]/.test(subject) || (tr["agent"] ?? []).includes("human")) return { skipped: true, errors: [] };
  const errors: string[] = [];
  const m = /^\[([^\]\s]+)\]\s+\S/.exec(subject);
  let prefix = "";
  if (m === null) {
    errors.push("主题首行须以 [<Agent 标识>] 开头，后面接摘要");
  } else {
    prefix = m[1]!;
    if (!agentIds.includes(prefix)) {
      const renamed = RETIRED_AGENT_IDS[prefix];
      errors.push(
        renamed !== undefined
          ? `[${prefix}] 是已退役标识，新提交改用 [${renamed}]`
          : `[${prefix}] 不是协作规范 §1 登记的 Agent 标识（现行：${agentIds.join("、")}）`,
      );
    }
  }
  const agents = tr["agent"] ?? [];
  if (agents.length === 0) errors.push("缺 Agent: 尾标");
  else if (prefix !== "" && !agents.includes(prefix)) errors.push(`Agent: 尾标（${agents.join("、")}）与主题前缀 [${prefix}] 不一致`);
  const tasks = tr["task"] ?? [];
  if (tasks.length === 0) errors.push("缺 Task: 尾标");
  else if (expectTask !== undefined) {
    if (!tasks.includes(expectTask)) errors.push(`Task: 尾标（${tasks.join("、")}）与本次任务 ${expectTask} 不一致`);
  } else if (!tasks.some((t) => TASK_ID_RE.test(t))) errors.push(`Task: 尾标（${tasks.join("、")}）不是任务 ID（T-YYYYMMDD-短名）`);
  return { skipped: false, errors };
}

// ---------------------------------------------------------------------------
// R15 台账解析（第 4、7 项）
// ---------------------------------------------------------------------------

/** 按未转义的竖线切分表格行；\| 属于单元格内容，原样保留 */
export function splitRow(line: string): string[] {
  const cells: string[] = [];
  let cur = "";
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!;
    if (c === "\\" && i + 1 < line.length) { cur += c + line[i + 1]!; i++; continue; }
    if (c === "|") { cells.push(cur); cur = ""; continue; }
    cur += c;
  }
  cells.push(cur);
  // 行首、行尾的竖线各带来一个空单元格
  if (cells.length > 0 && cells[0]!.trim() === "") cells.shift();
  if (cells.length > 0 && cells[cells.length - 1]!.trim() === "") cells.pop();
  return cells.map((x) => x.trim());
}

export interface LedgerRow {
  readonly id: string;
  readonly line: number;
  readonly status: string;
  readonly kind?: "table" | "card";
}

interface ParsedLedgerDoc {
  readonly rows: Map<string, LedgerRow>;
  readonly summaryIds: Map<string, number>;
  readonly cardIds: Map<string, number>;
  readonly duplicateSummaryIds: { id: string; line: number }[];
  readonly duplicateCardIds: { id: string; line: number }[];
  readonly emptyTraceCards: { id: string; line: number }[];
  readonly hasSummarySection: boolean;
  readonly hasDetailSection: boolean;
}

const TABLE_ID_RE = /^\|\s*(?:\[\*\*([A-Z]{1,3}\d+)\*\*\]\([^)]*\)|\*\*([A-Z]{1,3}\d+)\*\*)\s*\|/;
const CARD_HEAD_RE = /^###\s+([A-Z]{1,3}\d+)(?:$|\s|[:：])/;
const TRACE_HEAD_RE = /^-\s+\*\*状态轨迹\*\*\s*[：:]\s*(.*)$/;
const FENCE_RE = /^[ \t]*(`{3,}|~{3,})/;

/**
 * 解析台账文档，同时支持两种形态：
 * 1. 卡片模式（`## 总览` 精简表 + `## 条目详情` 下的 `### <ID>` 卡片）：
 *    以卡片内 `- **状态轨迹**：` 下的列表项为只追加真值源，总览表的短状态 / 排期允许更新；
 * 2. 纯表格模式（`compiler_archive.md`、`spec_gap_ledger.md`、`## 临时措施` 等）：
 *    以 `| **<ID>** | ... | <状态> |` 表格行最后一列为只追加真值源。
 */
function parseLedgerDocument(text: string): ParsedLedgerDoc {
  const tableRows = new Map<string, LedgerRow>();
  const summaryTableRows = new Map<string, LedgerRow>();
  const cardRows = new Map<string, LedgerRow>();
  const summaryIds = new Map<string, number>();
  const cardIds = new Map<string, number>();
  const duplicateSummaryIds: { id: string; line: number }[] = [];
  const duplicateCardIds: { id: string; line: number }[] = [];
  const emptyTraceCards: { id: string; line: number }[] = [];
  let hasSummarySection = false;
  let hasDetailSection = false;
  let section = "";
  let fenceChar = "";
  let fenceLen = 0;

  interface ActiveCard {
    id: string;
    line: number;
    inTrace: boolean;
    traceParts: string[];
  }
  let curCard: ActiveCard | null = null;
  const flushCard = (): void => {
    if (curCard === null) return;
    const status = curCard.traceParts.join(" ").trim();
    if (status === "") emptyTraceCards.push({ id: curCard.id, line: curCard.line });
    if (!cardRows.has(curCard.id)) {
      cardRows.set(curCard.id, { id: curCard.id, line: curCard.line, status, kind: "card" });
    }
    curCard = null;
  };

  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const ln = i + 1;
    const fm = FENCE_RE.exec(line);
    if (fm !== null) {
      const marker = fm[1]!;
      if (fenceChar === "") { fenceChar = marker[0]!; fenceLen = marker.length; continue; }
      if (marker[0] === fenceChar && marker.length >= fenceLen && line.trim() === marker) {
        fenceChar = ""; fenceLen = 0; continue;
      }
    }
    if (fenceChar !== "") continue;

    const h2 = /^##\s+(.+)$/.exec(line);
    if (h2 !== null) {
      flushCard();
      section = h2[1]!.trim();
      if (section.startsWith("总览")) hasSummarySection = true;
      if (section.startsWith("条目详情")) hasDetailSection = true;
      continue;
    }

    const h3 = CARD_HEAD_RE.exec(line);
    if (h3 !== null) {
      flushCard();
      const id = h3[1]!;
      if (cardIds.has(id)) duplicateCardIds.push({ id, line: ln });
      else cardIds.set(id, ln);
      curCard = { id, line: ln, inTrace: false, traceParts: [] };
      continue;
    }

    if (curCard !== null) {
      const tm = TRACE_HEAD_RE.exec(line);
      if (tm !== null) {
        curCard.inTrace = true;
        const inline = tm[1]!.trim();
        if (inline !== "") curCard.traceParts.push(inline);
        continue;
      }
      if (curCard.inTrace) {
        const bm = /^[ \t]+-\s+(.*)$/.exec(line);
        if (bm !== null) {
          const item = bm[1]!.trim();
          if (item !== "") curCard.traceParts.push(item);
          continue;
        }
        if (/^[ \t]+\S/.test(line)) {
          if (curCard.traceParts.length > 0) curCard.traceParts[curCard.traceParts.length - 1] += " " + line.trim();
          else curCard.traceParts.push(line.trim());
          continue;
        }
        if (line.trim() === "") continue;
        curCard.inTrace = false;
      }
      continue;
    }

    const rm = TABLE_ID_RE.exec(line);
    if (rm !== null) {
      const id = (rm[1] ?? rm[2])!;
      const cells = splitRow(line);
      if (cells.length < 2) continue;
      const row: LedgerRow = { id, line: ln, status: cells[cells.length - 1]!, kind: "table" };
      if (section.startsWith("总览")) {
        if (summaryIds.has(id)) duplicateSummaryIds.push({ id, line: ln });
        else summaryIds.set(id, ln);
        summaryTableRows.set(id, row);
      } else {
        tableRows.set(id, row);
      }
    }
  }
  flushCard();

  const rows = new Map<string, LedgerRow>();
  for (const [id, r] of tableRows) rows.set(id, r);
  if (!hasDetailSection) {
    for (const [id, r] of summaryTableRows) rows.set(id, r);
  }
  for (const [id, r] of cardRows) rows.set(id, r);

  return { rows, summaryIds, cardIds, duplicateSummaryIds, duplicateCardIds, emptyTraceCards, hasSummarySection, hasDetailSection };
}

/** 校验卡片式台账自身结构一致性：总览与条目详情 ID 一一对应、无重号、卡片含非空状态轨迹 */
export function checkLedgerStructure(text: string, fileLabel?: string): string[] {
  const doc = parseLedgerDocument(text);
  const pfx = fileLabel === undefined ? "" : `[${fileLabel}] `;
  const errs: string[] = [];
  for (const d of doc.duplicateCardIds) errs.push(`${pfx}${d.id}（第 ${d.line} 行）：同一台账出现多张 ### ${d.id} 详情卡片`);
  for (const e of doc.emptyTraceCards) errs.push(`${pfx}${e.id}（第 ${e.line} 行）：详情卡片缺少非空的“- **状态轨迹**：”`);
  if (doc.hasSummarySection && doc.hasDetailSection) {
    for (const d of doc.duplicateSummaryIds) errs.push(`${pfx}${d.id}（第 ${d.line} 行）：总览表出现重复编号`);
    for (const [id, ln] of doc.summaryIds) {
      if (!doc.cardIds.has(id)) errs.push(`${pfx}${id}（第 ${ln} 行）：总览表列有 ${id}，但“条目详情”缺少对应的 ### ${id} 卡片`);
    }
    for (const [id, ln] of doc.cardIds) {
      if (!doc.summaryIds.has(id)) errs.push(`${pfx}${id}（第 ${ln} 行）：“条目详情”有 ### ${id} 卡片，但“总览”表缺少对应行`);
    }
  }
  return errs;
}

/** 解析台账条目（兼容卡片模式与传统表格模式） */
export function parseLedgerRows(text: string): Map<string, LedgerRow> {
  return parseLedgerDocument(text).rows;
}

/** 去掉粗体符号、统一箭头两侧空白并压缩空白，供状态列 / 状态轨迹“原文是否保留为前缀”的比较 */
export function normStatus(s: string): string {
  return s.replace(/\*\*/g, "").replace(/\s*→\s*/g, " → ").replace(/\s+/g, " ").trim();
}

/** 台账“临时措施”一节登记的 T 编号（支持表格行 `| **Txx** |`、`|[**Txx**](#...)|` 与卡片 `### Txx`） */
export function registeredTemps(text: string): Set<string> {
  const s = text.search(/^## 临时措施/m);
  const out = new Set<string>();
  if (s < 0) return out;
  const rest = text.slice(s + 3);
  const next = rest.search(/^## /m);
  let fenceChar = "";
  let fenceLen = 0;
  for (const line of (next < 0 ? rest : rest.slice(0, next)).split("\n")) {
    const fm = FENCE_RE.exec(line);
    if (fm !== null) {
      const marker = fm[1]!;
      if (fenceChar === "") { fenceChar = marker[0]!; fenceLen = marker.length; continue; }
      if (marker[0] === fenceChar && marker.length >= fenceLen && line.trim() === marker) {
        fenceChar = ""; fenceLen = 0; continue;
      }
    }
    if (fenceChar !== "") continue;
    const m = /^\|\s*(?:\[\*\*(T\d+)\*\*\]\([^)]*\)|\*\*(T\d+)\*\*)\s*\|/.exec(line) ?? /^###\s+(T\d+)(?:$|\s|[:：])/.exec(line);
    if (m !== null) out.add((m[1] ?? m[2])!);
  }
  return out;
}

/** 第 4 项核心：扫新增行里的临时措施标记（只看非 .md 文件） */
export function checkTempMarkers(added: readonly AddedLine[], registered: ReadonlySet<string>): string[] {
  const errs: string[] = [];
  const re = /TEMP\(([^)]*)\)/g;
  for (const a of added) {
    if (a.file.endsWith(".md")) continue;
    for (const m of a.text.matchAll(re)) {
      const inner = m[1]!;
      const where = `${a.file}:${a.line}`;
      if (/^D\d+$/.test(inner)) errs.push(`${where}  ${tempTag(inner)}：临时措施必须编 T 号并登记在台账“临时措施”表，不能挂 D 号（D72 类无号逾期补丁）`);
      else if (/^T\d+$/.test(inner)) {
        if (!registered.has(inner)) errs.push(`${where}  ${tempTag(inner)}：${inner} 没有登记在 ${LEDGER_DIR_REL}*.md 的“临时措施”表`);
      } else errs.push(`${where}  ${tempTag(inner)}：括号内须为 T<数字>`);
    }
  }
  return errs;
}

/** 第 7 项核心：台账状态列 / 卡片状态轨迹只许追加。返回违规描述（含 HEAD 里的行号） */
export function checkLedgerAppendOnly(baseText: string, headText: string): string[] {
  const base = parseLedgerRows(baseText);
  const head = parseLedgerRows(headText);
  const errs: string[] = [...checkLedgerStructure(headText)];
  for (const [id, b] of base) {
    const h = head.get(id);
    if (h === undefined) {
      errs.push(`${id}：基准里有这一行，HEAD 里没有了（台账条目不删除）`);
      continue;
    }
    const nb = normStatus(b.status);
    const nh = normStatus(h.status);
    if (!nh.startsWith(nb)) {
      errs.push(
        `${id}（台账第 ${h.line} 行）：状态没有完整保留原文，只许在末尾追加\n` +
          `      基准：${nb.slice(0, 160)}${nb.length > 160 ? "…" : ""}\n` +
          `      HEAD：${nh.slice(0, 160)}${nh.length > 160 ? "…" : ""}`,
      );
    }
  }
  return errs;
}

export interface LedgerSetCheck {
  readonly errors: string[];
  /** 整行 / 整卡移到另一份台账的条目（如已关闭条目归档到 compiler_archive.md） */
  readonly moved: { id: string; from: string; to: string }[];
  /** 基准里的既有条目数（全部台账合计） */
  readonly rows: number;
}

/**
 * 第 7 项核心（2026-11-26 台账拆分与卡片化）：把 docs/ledger/ 下全部模块台账当作一个集合核对。
 * 基准里的每个条目，在 HEAD 里先找同一文件、再找其他台账文件；找到即要求状态列 / 卡片状态轨迹只追加。
 * 因此“已关闭条目整行或整卡移到归档台账”放行，删除、改写、复制成多份、总览与详情失配都拦截。
 * base / head：台账相对路径 → 全文（文件不存在就不放进去）。
 */
export function checkLedgerSetAppendOnly(base: ReadonlyMap<string, string>, head: ReadonlyMap<string, string>): LedgerSetCheck {
  const errors: string[] = [];
  const headRows = new Map<string, { file: string; row: LedgerRow }[]>();
  for (const [file, text] of head) {
    errors.push(...checkLedgerStructure(text, file));
    for (const row of parseLedgerRows(text).values()) {
      const list = headRows.get(row.id) ?? [];
      list.push({ file, row });
      headRows.set(row.id, list);
    }
  }
  const baseFilesOf = new Map<string, string[]>();
  const baseRows: { file: string; row: LedgerRow }[] = [];
  for (const [file, text] of base) {
    for (const row of parseLedgerRows(text).values()) {
      baseRows.push({ file, row });
      baseFilesOf.set(row.id, [...(baseFilesOf.get(row.id) ?? []), file]);
    }
  }
  const moved: { id: string; from: string; to: string }[] = [];
  for (const { file, row: b } of baseRows) {
    const hits = headRows.get(b.id) ?? [];
    if (hits.length === 0) {
      errors.push(`[${file}] ${b.id}：基准里有这一行，HEAD 里没有了（台账条目不删除；归档请把整行或整卡移到 docs/ledger/ 下的另一份台账）`);
      continue;
    }
    if (hits.length > 1 && (baseFilesOf.get(b.id)?.length ?? 0) < hits.length) {
      errors.push(`[${hits.map((h) => h.file).join("、")}] ${b.id}：同一编号出现在多份台账里（移动要整行/整卡剪切，不留原条）`);
      continue;
    }
    const h = hits.find((x) => x.file === file) ?? hits[0]!;
    if (h.file !== file) moved.push({ id: b.id, from: file, to: h.file });
    const nb = normStatus(b.status);
    const nh = normStatus(h.row.status);
    if (!nh.startsWith(nb)) {
      errors.push(
        `[${h.file}] ${b.id}（台账第 ${h.row.line} 行）：状态没有完整保留原文，只许在末尾追加\n` +
          `      基准：${nb.slice(0, 160)}${nb.length > 160 ? "…" : ""}\n` +
          `      HEAD：${nh.slice(0, 160)}${nh.length > 160 ? "…" : ""}`,
      );
    }
  }
  return { errors, moved, rows: baseRows.length };
}

// ---------------------------------------------------------------------------
// 第 6、8 项用到的导出副本
// ---------------------------------------------------------------------------

interface Trees {
  readonly tmp: string;
  readonly baseDir: string;
  readonly headDir: string;
}

function exportRev(root: string, rev: string, dest: string): void {
  mkdirSync(dest, { recursive: true });
  const r = spawnSync("sh", ["-c", 'git -C "$1" archive "$2" | tar -x -C "$3"', "sh", root, rev, dest], { encoding: "utf8" });
  if (r.status !== 0) throw new Error(`git archive ${rev} 失败：${(r.stderr || "").trim().slice(0, 300)}`);
}

// ---------------------------------------------------------------------------
// preflight 主流程
// ---------------------------------------------------------------------------

export type CheckStatus = "pass" | "fail" | "skip" | "unexpected";

export interface CheckResult {
  readonly id: number;
  readonly name: string;
  status: CheckStatus;
  readonly lines: string[];
}

export interface PreflightOpts {
  readonly task: string;
  readonly base: string;
  readonly predict: string | null;
  readonly skipImpact: boolean;
  readonly skipCensus: boolean;
  readonly impactFilters: readonly string[];
  readonly json: string | null;
}

export interface Predict {
  expected_new_reject: string[];
  expected_new_accept: string[];
  expected_other_change: string[];
}

export function parsePredict(text: string, source: string): Predict {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch (e) { throw new Error(`预测清单（${source}）不是合法 JSON：${String(e)}`); }
  if (typeof raw !== "object" || raw === null) throw new Error(`预测清单（${source}）必须是 JSON 对象`);
  const o = raw as Record<string, unknown>;
  const pick = (k: string): string[] => {
    const v = o[k] ?? [];
    if (!Array.isArray(v) || !v.every((x) => typeof x === "string")) throw new Error(`预测清单（${source}）的 ${k} 必须是字符串数组`);
    return v as string[];
  };
  return { expected_new_reject: pick("expected_new_reject"), expected_new_accept: pick("expected_new_accept"), expected_other_change: pick("expected_other_change") };
}

interface ImpactSide {
  readonly errors: number;
  readonly diags: readonly { readonly code: string; readonly line: number; readonly col: number }[];
}
interface ImpactEntry {
  readonly file: string;
  readonly cat: string;
  readonly base: ImpactSide;
  readonly cur: ImpactSide;
}

function describeEntry(e: ImpactEntry): string {
  const codes = (d: ImpactSide): string => d.diags.slice(0, 4).map((x) => `${x.code}@${x.line}:${x.col}`).join(" ") + (d.diags.length > 4 ? " …" : "");
  return `基准 ${e.base.errors} 错 [${codes(e.base)}] → 当前 ${e.cur.errors} 错 [${codes(e.cur)}]`;
}

const CAT_LABEL: Readonly<Record<string, readonly [string, keyof Predict]>> = {
  newReject: ["新增拒绝", "expected_new_reject"],
  newAccept: ["新增接受", "expected_new_accept"],
  otherChange: ["其他诊断变化", "expected_other_change"],
};

export async function runPreflight(root: string, o: PreflightOpts): Promise<number> {
  const results: CheckResult[] = [];
  const mk = (id: number, name: string): CheckResult => { const r: CheckResult = { id, name, status: "pass", lines: [] }; results.push(r); return r; };
  const log = (s: string): void => { console.log(s); };

  if (!TASK_ID_RE.test(o.task)) { console.error(`preflight：--task 必须是任务 ID（T-YYYYMMDD-短名），实得 ${o.task}`); return 1; }

  // 提交态要求：已追踪文件不能有未提交改动，也不能有没被 .gitignore 忽略的未追踪文件
  // （漏 git add 的新文件会让工作树里的检查通过，到 git archive 导出的验收副本里才炸）
  const st = git(root, ["status", "--porcelain"]);
  const dirty = st.out.split("\n").filter((l) => l.trim() !== "").filter((l) => {
    const p = l.slice(3);
    return p !== "jenny.code-workspace" && !p.startsWith(".orchestrator/");
  });
  if (dirty.length > 0) {
    const untracked = dirty.filter((l) => l.startsWith("??"));
    const tracked = dirty.filter((l) => !l.startsWith("??"));
    const parts: string[] = [];
    if (tracked.length > 0) parts.push("已追踪文件有未提交改动，先提交（测的是提交态）：\n" + tracked.map((l) => "  " + l).join("\n"));
    if (untracked.length > 0) parts.push("有没被 .gitignore 忽略的未追踪文件：要入库就 git add 并提交，不入库就加进 .gitignore 或删掉（否则导出副本验收时会缺文件）：\n" + untracked.map((l) => "  " + l).join("\n"));
    console.error("preflight：工作树不是干净的提交态：\n" + parts.join("\n"));
    return 1;
  }
  if (git(root, ["rev-parse", "--verify", "--quiet", o.base + "^{commit}"]).code !== 0) { console.error(`preflight：基准 ${o.base} 不存在（--base <ref>）`); return 1; }
  const mb = git(root, ["merge-base", o.base, "HEAD"]).out.trim();
  if (mb === "") { console.error(`preflight：${o.base} 与 HEAD 没有共同祖先`); return 1; }
  const head = git(root, ["rev-parse", "HEAD"]).out.trim();

  const files = splitZ(git(root, ["diff", "--name-only", "-z", "--no-renames", mb, "HEAD"]).out);
  const addedAll = parseAddedLines(git(root, ["diff", ...DIFF_FLAGS, mb, "HEAD"]).out);
  log(`preflight：任务 ${o.task}；基准 ${o.base}（merge-base ${mb.slice(0, 8)}）→ HEAD ${head.slice(0, 8)}；改动 ${files.length} 个文件`);

  const handoffRel = `docs/handoff/${o.task}.md`;
  const logRel = `docs/log/tasks/${o.task}.md`;
  const fileText = (rel: string): string | null => (existsSync(join(root, rel)) ? readFileSync(join(root, rel), "utf8") : null);

  // 1 四大真值源
  {
    const r = mk(1, "四大真值源零漂移");
    const fails = await runTruthChecks(root);
    if (fails.length > 0) {
      r.status = "fail";
      for (const f of fails) r.lines.push(`${f.check} 失败；修复：${f.fix}\n${f.tail.split("\n").map((l) => "      " + l).join("\n")}`);
    }
    // 改动触及 tools/**/*.ts：同时跑 tools/ 的类型检查（node compiler/node_modules/typescript/bin/tsc -p tools/tsconfig.json）
    if (files.some(isToolsTs)) {
      const tc = await runToolsTypecheck(root);
      if (tc.skipped) r.lines.push("[提示] 改动触及 tools/**/*.ts，但没有 compiler/node_modules/typescript（或 tools/tsconfig.json），跳过 tools 类型检查；先在 compiler/ 里 npm install");
      else if (!tc.ok) { r.status = "fail"; r.lines.push(`tools 类型检查失败；修复：cd tools && npm run typecheck\n${tc.out.split("\n").map((l) => "      " + l).join("\n")}`); }
      else r.lines.push("tools 类型检查通过（tsc -p tools/tsconfig.json）");
    }
  }

  // 2 三件套闭环
  {
    const r = mk(2, "三件套闭环核对");
    const logText = fileText(logRel);
    if (logText === null || logText.trim() === "") r.lines.push(`缺任务日志或为空：${logRel}`);
    else if (!files.includes(logRel)) r.lines.push(`任务日志 ${logRel} 没有出现在 ${o.base}..HEAD 的改动里`);
    const hand = fileText(handoffRel);
    if (hand === null) r.lines.push(`缺交接单：${handoffRel}`);
    else {
      const heads = [...hand.matchAll(/^##\s+(?:返工)?完成情况汇总.*$/gm)];
      const last = heads[heads.length - 1];
      let body = "";
      if (last !== undefined) {
        const after = hand.slice(last.index + last[0].length);
        const nx = after.search(/^##\s/m);
        body = (nx < 0 ? after : after.slice(0, nx)).trim();
      }
      if (last === undefined) r.lines.push(`交接单 ${handoffRel} 没有“## 完成情况汇总”节`);
      else if (body === "") r.lines.push(`交接单 ${handoffRel} 的“## 完成情况汇总”节是空的`);
      else {
        // 返工轮：最后一个汇总之后又出现了“退回 / 返工”节，却没有新的汇总，说明实施方还没交返工汇总
        const rework = [...hand.matchAll(/^##[ \t]+(返工验收结论|验收结论|复核结论|验收退回|返工(?!完成情况汇总))[^\n]*$/gm)].filter((h) => {
          if (h.index <= last.index) return false;
          if (h[1] === "返工" || h[1] === "验收退回") return true;
          const after = hand.slice(h.index + h[0].length);
          const nx = after.search(/^##\s/m);
          const line = /^- \*\*结论[^\n]*$/m.exec(nx < 0 ? after : after.slice(0, nx))?.[0] ?? "";
          return /不通过|未通过|退回|返工/.test(line);
        });
        if (rework.length > 0) r.lines.push(`交接单 ${handoffRel} 最后一个完成情况汇总之后出现了“${rework[rework.length - 1]![0].replace(/^##\s+/, "").trim()}”，其后还没有新的“## 完成情况汇总（返工）”`);
      }
      if (!files.includes(handoffRel)) r.lines.push(`交接单 ${handoffRel} 没有出现在 ${o.base}..HEAD 的改动里（完成汇总要随任务一起提交）`);
      // 台账点名：只看交接单“任务内容”部分（汇总、结论是后来追加的）
      const cut = hand.search(/^##\s+(完成情况汇总|验收结论|复核结论)/m);
      const content = cut < 0 ? hand : hand.slice(0, cut);
      const ids = [...new Set(content.match(/\bD\d+\b/g) ?? [])];
      if (ids.length > 0) {
        const ledgerTouched = files.some(isLedgerFile);
        const exempt = logText !== null && /无需更新\s*(R15\s*)?台账/.test(logText);
        if (!ledgerTouched && !exempt) r.lines.push(`交接单点名了台账编号（${ids.join("、")}），但 ${LEDGER_DIR_REL} 下台账文件在 ${o.base}..HEAD 没有改动，任务日志里也没写“无需更新台账”`);
      }
    }
    if (r.lines.length > 0) r.status = "fail";
  }

  // 3 工作区洁净与防越界
  {
    const r = mk(3, "工作区洁净与防越界");
    const bad = findForbiddenPaths(files);
    for (const [f, why] of bad) r.lines.push(`禁止出现在提交里：${f}（${why}）`);
    const secretHits = scanSecrets(addedAll);
    for (const h of secretHits) r.lines.push(`疑似密钥：${h}`);
    // 终态净 diff 之外，再逐个提交扫一遍：中间提交引入、后面又删掉的内容，推送后历史里仍在
    const secretKeys = new Set(secretHits.map((h) => { const m = /^(.*):\d+  (.*)$/.exec(h); return m === null ? h : `${m[1]}\0${m[2]}`; }));
    r.lines.push(...scanHistory(root, mb, new Set(bad.map(([f]) => f)), secretKeys));
    if (r.lines.length > 0) r.status = "fail";
  }

  // 4 临时措施登记（汇总扫描 docs/ledger/*.md）
  {
    const r = mk(4, "临时措施标记登记");
    const ledgerFiles = splitZ(git(root, ["ls-tree", "-r", "--name-only", "-z", "HEAD", "--", LEDGER_DIR_REL]).out).filter(isLedgerFile);
    const allRegistered = new Set<string>();
    for (const lf of ledgerFiles) {
      for (const id of registeredTemps(showAt(root, "HEAD", lf) ?? "")) allRegistered.add(id);
    }
    r.lines.push(...checkTempMarkers(addedAll, allRegistered));
    if (r.lines.length > 0) r.status = "fail";
  }

  // 5 提交标记格式
  {
    const r = mk(5, "提交标记格式");
    const agentText = fileText(AGENT_TABLE_REL);
    const ids = agentText === null ? [] : loadAgentIds(agentText);
    if (ids.length === 0) r.lines.push(`读不到 ${AGENT_TABLE_REL} §1 的 Agent 登记表，无法校验`);
    const log5 = git(root, ["log", "--no-merges", "--format=%H%x1f%B%x1e", `${mb}..HEAD`]).out;
    let n = 0;
    for (const rec of log5.split("\x1e")) {
      const t = rec.replace(/^\n+/, "");
      if (t.trim() === "") continue;
      const [sha = "", msg = ""] = t.split("\x1f");
      n++;
      const v = validateCommitMessage(msg, ids, o.task);
      if (v.skipped) continue;
      for (const e of v.errors) r.lines.push(`${sha.slice(0, 8)} ${(msg.split("\n")[0] ?? "").slice(0, 60)}：${e}`);
    }
    if (n === 0) r.lines.push(`${o.base}..HEAD 没有提交`);
    if (r.lines.length > 0) { r.status = "fail"; r.lines.push("标准格式：\n" + COMMIT_FORMAT_EXAMPLE.split("\n").map((l) => "      " + l).join("\n")); }
  }

  // 导出副本在第 6、8 项里按需创建，结束时清理
  let trees: Trees | null = null;
  const getTrees = (): Trees => {
    if (trees === null) {
      const tmp = mkdtempSync(join(tmpdir(), "jenny_preflight_"));
      trees = { tmp, baseDir: join(tmp, "base"), headDir: join(tmp, "head") };
      exportRev(root, mb, trees.baseDir);
      exportRev(root, "HEAD", trees.headDir);
    }
    return trees;
  };
  const rep: { impact?: unknown; census?: unknown } = {};

  try {
    // 6 impact_scan 预测比对
    {
      const r = mk(6, "impact_scan 预测比对");
      const touches = files.some((f) => inDirs(f, IMPACT_DIRS));
      let predict: Predict | null = null;
      let source = "";
      try {
        if (o.predict !== null) { source = o.predict; predict = parsePredict(readFileSync(resolve(o.predict), "utf8"), source); }
        else {
          const logText = fileText(logRel);
          const m = logText === null ? null : /^\x60\x60\x60json\s+impact-predict\s*\n([\s\S]*?)\n\x60\x60\x60/m.exec(logText);
          if (m !== null) { source = `${logRel} 的 impact-predict 代码块`; predict = parsePredict(m[1]!, source); }
        }
      } catch (e) {
        r.status = "fail";
        r.lines.push(String((e as Error).message));
      }
      if (r.status === "fail") { /* 预测清单本身不合法 */ }
      else if (o.skipImpact) { r.status = "skip"; r.lines.push("--skip-impact：已跳过"); }
      else if (predict === null && !touches) { r.status = "skip"; r.lines.push("没有预测清单，且改动未触及 compiler/src/、library/、docs/design/specs/：跳过 impact_scan"); }
      else {
        const exp: Predict = predict ?? { expected_new_reject: [], expected_new_accept: [], expected_other_change: [] };
        r.lines.push(predict === null ? "未提供预测清单，改动触及受影响目录：按全空预测清单比对" : `预测清单来自 ${source}`);
        const t = getTrees();
        const jsonOut = join(t.tmp, "impact.json");
        // 参数顺序：前者是基准树根，后者是当前树根
        const args = [join(root, "compiler", "tools", "impact_scan.ts"), t.baseDir, t.headDir, "--report-only", "--json", jsonOut];
        for (const f of o.impactFilters) args.push("--filter", f);
        log("  运行 impact_scan（全仓约 45 秒）…");
        const run = await runAsync(process.execPath, args, root);
        if (run.code !== 0 || !existsSync(jsonOut)) {
          r.status = "fail";
          r.lines.push(`impact_scan 自身失败（退出码 ${run.code}）：${run.out.trim().split("\n").slice(-6).join(" / ")}`);
        } else {
          const res = (JSON.parse(readFileSync(jsonOut, "utf8")) as { results: ImpactEntry[] }).results;
          const unexpected: string[] = [];
          const seen = new Set<string>();
          for (const e of res) {
            const meta = CAT_LABEL[e.cat];
            if (meta === undefined) continue;
            seen.add(e.file);
            if (!exp[meta[1]].includes(e.file)) unexpected.push(`[${meta[0]}] ${e.file}  ${describeEntry(e)}`);
          }
          const declared = [...exp.expected_new_reject, ...exp.expected_new_accept, ...exp.expected_other_change];
          const missing = declared.filter((f) => !seen.has(f));
          rep.impact = { unexpected, predictedButUnchanged: missing, compared: res.length };
          if (unexpected.length > 0) {
            r.status = "unexpected";
            r.lines.push(`预测清单之外的诊断变化 ${unexpected.length} 处（退出码 2，交人类决策）：`, ...unexpected.map((l) => "  " + l));
          } else r.lines.push(`可比文件 ${res.length} 个，诊断变化均在预测清单内`);
          if (missing.length > 0) r.lines.push(`[提示] 预测清单里 ${missing.length} 个文件实际没有变化：${missing.slice(0, 5).join("、")}${missing.length > 5 ? " …" : ""}`);
        }
      }
    }

    // 7 台账状态列只追加（覆盖 docs/ledger/*.md 全部模块台账）
    {
      const r = mk(7, "台账状态列只追加");
      const touchedLedgers = files.filter(isLedgerFile);
      if (touchedLedgers.length === 0) { r.status = "skip"; r.lines.push("台账未改动"); }
      else {
        // 全部台账一起核对：条目可整行移到另一份台账（归档），但不许删、改写或复制成多份
        const listAt = (rev: string): string[] => splitZ(git(root, ["ls-tree", "-r", "--name-only", "-z", rev, "--", LEDGER_DIR_REL]).out).filter(isLedgerFile);
        const baseSet = new Map<string, string>();
        const headSet = new Map<string, string>();
        for (const lf of new Set([...listAt(mb), ...listAt("HEAD")])) {
          const b = showAt(root, mb, lf);
          const h = showAt(root, "HEAD", lf);
          if (b !== null) baseSet.set(lf, b);
          else r.lines.push(`${lf}：新增台账文件，基准里尚无既有行`);
          if (h !== null) headSet.set(lf, h);
        }
        const res = checkLedgerSetAppendOnly(baseSet, headSet);
        if (res.errors.length > 0) {
          r.status = "fail";
          r.lines.push(...res.errors);
        } else {
          if (res.moved.length > 0) {
            const groups = new Map<string, string[]>();
            for (const m of res.moved) groups.set(`${m.from} → ${m.to}`, [...(groups.get(`${m.from} → ${m.to}`) ?? []), m.id]);
            for (const [k, ids] of groups) r.lines.push(`整行移到另一份台账 ${ids.length} 条（${k}）：${ids.slice(0, 8).join("、")}${ids.length > 8 ? " …" : ""}`);
          }
          if (res.rows > 0) r.lines.push(`共核对 ${baseSet.size} 份台账（既有条目 ${res.rows} 条，本次改动 ${touchedLedgers.length} 份），状态列均为只追加`);
        }
      }
    }

    // 8 patch_census 双目录实跑
    {
      const r = mk(8, "patch_census 自动实跑");
      const touches = files.some((f) => f.startsWith("compiler/"));
      if (o.skipCensus) { r.status = "skip"; r.lines.push("--skip-census：已跳过"); }
      else if (!touches) { r.status = "skip"; r.lines.push("改动未触及 compiler/：跳过"); }
      else {
        const t = getTrees();
        const script = join(root, "docs", "tests", "patch_census.py");
        // 参数顺序：第 1 个是当前树，第 2 个是基准树（与 impact_scan 相反）
        const run = await runAsync("python3", [script, join(t.headDir, "compiler"), join(t.baseDir, "compiler")], root);
        const sum = run.out.split("\n").find((l) => l.startsWith("| **合计**"));
        const cells = sum === undefined ? [] : splitRow(sum).slice(1);
        const nums = cells.map((c) => {
          const m = /^(\d+)(?:（([+-]\d+)）)?$/.exec(c);
          return m === null ? null : { value: Number(m[1]), delta: m[2] === undefined ? 0 : Number(m[2]) };
        });
        if (run.code !== 0) { r.status = "fail"; r.lines.push(`patch_census 退出码 ${run.code}：${run.out.trim().slice(0, 300)}`); }
        else if (nums.length !== 7 || nums.some((x) => x === null)) { r.status = "fail"; r.lines.push(`patch_census 输出里没有 7 列“合计”行：${(sum ?? "（无）").slice(0, 200)}`); }
        else if (nums.every((x) => x!.value === 0 && x!.delta === 0)) { r.status = "fail"; r.lines.push("patch_census 合计 7 列全 0：疑似目录参数传错（P32-1 先例），不采信"); }
        else {
          const keys = ["S", "F", "T", "R", "W", "K", "G"];
          const line = nums.map((x, i) => `${keys[i]}=${x!.value}${x!.delta !== 0 ? `(${x!.delta > 0 ? "+" : ""}${x!.delta})` : ""}`).join(" ");
          r.lines.push("实测输出（当前树 vs 基准树，合计）：" + line);
          r.lines.push(...run.out.trim().split("\n").map((l) => "  " + l));
        }
        rep.census = { output: run.out, total: nums };
      }
    }
  } finally {
    const t = trees as Trees | null;
    if (t !== null) rmSync(t.tmp, { recursive: true, force: true });
  }

  // 汇总输出
  log("");
  const label: Record<CheckStatus, string> = { pass: "PASS", fail: "FAIL", skip: "SKIP", unexpected: "EXIT2" };
  for (const r of [...results].sort((a, b) => a.id - b.id)) {
    log(`[${label[r.status]}] ${r.id} ${r.name}`);
    for (const l of r.lines) log(l.split("\n").map((x) => "      " + x).join("\n"));
  }

  // 非阻断：plan.md 与权威来源的一致性
  try {
    const warns = checkPlanConsistency(root, o.base);
    for (const w of warns) log(`[WARN] ${w}`);
  } catch (e) {
    log(`[WARN] plan.md 一致性检查自身出错（不影响结果）：${String(e)}`);
  }

  const mech = results.some((r) => r.status === "fail");
  const two = results.some((r) => r.status === "unexpected");
  const code = mech ? 1 : two ? 2 : 0;
  log("");
  log(`preflight 结果：${code === 0 ? "全部通过" : code === 2 ? "退出码 2：impact_scan 出现预测清单之外的变化，需要人类决策" : "退出码 1：有未通过项"}`);
  if (o.json !== null) {
    writeFileSync(resolve(o.json), JSON.stringify({ task: o.task, base: o.base, mergeBase: mb, head, exitCode: code, checks: results.map((r) => ({ id: r.id, name: r.name, status: r.status, lines: r.lines })), ...rep }, null, 2) + "\n");
  }
  return code;
}

// ---------------------------------------------------------------------------
// Git 钩子入口（tools/githooks/ 的壳脚本调用这里，规则与 preflight 共用）
// ---------------------------------------------------------------------------

export async function hookPreCommit(root: string): Promise<number> {
  const staged = splitZ(git(root, ["diff", "--cached", "--name-only", "-z", "--no-renames"]).out);
  if (staged.length === 0) return 0;
  const errs: string[] = [];
  // 验收分支 orch/<TaskID>-acc：按 accept_rules.ts 的唯一规则当场拒绝越界改动（动态 import，避免与 accept_rules 循环依赖）
  const branch = git(root, ["symbolic-ref", "--quiet", "--short", "HEAD"]).out.trim();
  const accTask = /^orch\/(T-\d{8}-[a-z0-9-]+)-acc$/.exec(branch)?.[1];
  let accRulesText = "";
  if (accTask !== undefined) {
    const ar = await import("./orchestrator/accept_rules.ts");
    for (const v of ar.acceptanceStagedViolations(root, accTask)) errs.push(`验收线写入越界：${v}`);
    if (errs.length > 0) accRulesText = ar.renderAcceptWriteRules(ar.readAcceptContext(root, accTask).handoff);
  }
  const accRejected = errs.length > 0;
  for (const [f, why] of findForbiddenPaths(staged)) errs.push(`禁止提交：${f}（${why}）`);
  for (const h of scanSecrets(parseAddedLines(git(root, ["diff", "--cached", ...DIFF_FLAGS]).out))) errs.push(`疑似密钥：${h}`);
  // 验收越界已拒绝时不再跑耗时的真值源与类型检查
  if (!accRejected && staged.some((f) => inDirs(f, PRECOMMIT_TRUTH_DIRS))) {
    for (const f of await runTruthChecks(root)) errs.push(`${f.check} 失败（真值源漂移）；修复：${f.fix}\n${f.tail.split("\n").map((l) => "      " + l).join("\n")}`);
  }
  if (!accRejected && staged.some(isToolsTs)) {
    const tc = await runToolsTypecheck(root);
    if (!tc.skipped && !tc.ok) errs.push(`tools 类型检查失败；修复：cd tools && npm run typecheck\n${tc.out.split("\n").map((l) => "      " + l).join("\n")}`);
  }
  if (errs.length > 0) {
    console.error("[pre-commit] 拒绝提交：\n" + errs.map((e) => "  - " + e).join("\n") +
      (accRulesText === "" ? "" : "\n验收线可写范围（tools/orchestrator/accept_rules.ts）：\n" + accRulesText + "\n改正后重新 git add / git commit；编排器收单时会按同一规则再查一遍。") +
      "\n应急跳过：JENNY_SKIP_HOOKS=1 git commit …（只用于紧急情况）");
    return 1;
  }
  return 0;
}

export function hookCommitMsg(root: string, msgFile: string): number {
  if (process.env["JENNY_HUMAN_COMMIT"] === "1") return 0;
  const msg = readFileSync(msgFile, "utf8").split("\n").filter((l) => !l.startsWith("#")).join("\n");
  const agentText = existsSync(join(root, AGENT_TABLE_REL)) ? readFileSync(join(root, AGENT_TABLE_REL), "utf8") : "";
  const ids = loadAgentIds(agentText);
  if (ids.length === 0) { console.error(`[commit-msg] 读不到 ${AGENT_TABLE_REL} §1 的 Agent 登记表，无法校验`); return 1; }
  const v = validateCommitMessage(msg, ids);
  if (v.skipped || v.errors.length === 0) return 0;
  console.error(
    "[commit-msg] 拒绝提交，提交信息不符合协作规范 §3：\n" + v.errors.map((e) => "  - " + e).join("\n") +
      "\n标准格式：\n" + COMMIT_FORMAT_EXAMPLE.split("\n").map((l) => "    " + l).join("\n") +
      "\n用户手动提交：JENNY_HUMAN_COMMIT=1 git commit …；Merge 提交自动放行。",
  );
  return 1;
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

function usage(): never {
  console.error("用法：node tools/preflight.ts --task <TaskID> [--base <ref>] [--predict <path>] [--skip-impact] [--skip-census] [--impact-filter <子串>]... [--json <out>]\n      node tools/preflight.ts --hook pre-commit | --hook commit-msg <文件>");
  process.exit(1);
}

async function main(argv: string[]): Promise<number> {
  let task = "";
  let base = "develop";
  let predict: string | null = null;
  let json: string | null = null;
  let skipImpact = false;
  let skipCensus = false;
  let hook: string | null = null;
  let hookArg = "";
  const impactFilters: string[] = [];
  const val = (i: number): string => { const v = argv[i]; if (v === undefined) usage(); return v; };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "--task") task = val(++i);
    else if (a === "--base") base = val(++i);
    else if (a === "--predict") predict = val(++i);
    else if (a === "--json") json = val(++i);
    else if (a === "--impact-filter") impactFilters.push(val(++i));
    else if (a === "--skip-impact") skipImpact = true;
    else if (a === "--skip-census") skipCensus = true;
    else if (a === "--hook") { hook = val(++i); if (hook === "commit-msg") hookArg = val(++i); }
    else usage();
  }
  const root = repoRootOf(process.cwd());
  if (root === null) { console.error("preflight：当前目录不在 git 仓库里"); return 1; }
  if (hook === "pre-commit") return hookPreCommit(root);
  if (hook === "commit-msg") return hookCommitMsg(root, hookArg);
  if (hook !== null) usage();
  if (task === "") usage();
  return runPreflight(root, { task, base, predict, skipImpact, skipCensus, impactFilters, json });
}

if (import.meta.main) {
  process.exitCode = await main(process.argv.slice(2));
}
