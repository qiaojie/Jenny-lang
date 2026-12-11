// ============================================================================
// preflight_hooks_tickets_test —— 编排地基工具单 1 的自动化造错单测（T-20261121-preflight-hooks-tickets）
//
// 用法：node tools/tests/preflight_hooks_tickets_test.ts
//   · 在 os.tmpdir() 下建一个临时迷你仓库（把当前工作树的全部文件拷过去，初始化成 develop 分支的 git 仓库），
//     每个用例从 develop 拉出分支、造错、提交，再跑 preflight / 钩子 / tickets，断言退出码与关键输出；跑完自动清理。
//   · 被测的是“当前工作树里”的脚本（含未提交的），不是某个提交。
//   · 不并入 regress（保持 regress 项数不变）；全程约 2～4 分钟。JENNY_PHT_KEEP=1 保留临时目录便于排错。
//
// 九组用例（对应交接单“自动化造错单测”）：
//   1 真值源漂移  2 三件套缺失  3 越界文件与 Webhook 放行  4 临时措施标记  5 提交标记  6 impact_scan 预测与退出码 2
//   7 台账状态列只追加  8 patch_census 双目录实跑  9 tickets 全仓实扫与 plan.md 偏差提示
// 后续追加：10 返工回归  11 tools 类型检查守卫
//   12 formal 第 9 项门禁、pre-commit formal 两条规则、tickets 识别 formal/（T-20261127-formal-a2-pipeline-gates）
//   13 继承的 GIT_CONFIG_* 不漏进临时仓库（T-20261130-pht-env-isolation）
//   14 归档只读守卫与 docs_links --into-archive（T-20261202-spec-archive-v02）
// 另有 0 组（基线：全对的分支必须 0）与工具函数的小单测。
// 只跑部分组：JENNY_PHT_ONLY=u,0,12（u 是工具函数小单测；逗号分隔组号）。
// ============================================================================

import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, cpSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { FORMAL_LEAN_PATHS, checkLedgerSetAppendOnly, classifyFormalPaths, extractNamedLedgerIds, formalModeFor, formalPreCommitPlan, git, hasStructuredLedgerExemption, loadAgentIds, parseAddedLines, parseTrailers, repoRootOf, splitRow, validateCommitMessage, type PreflightFormalReport } from "../preflight.ts";
import { isImplCommit } from "../tickets.ts";

// 进程级 git 环境隔离（T-20261130-pht-env-isolation，根本解决）：编排器给验收子进程注入 GIT_CONFIG_COUNT/KEY_n/VALUE_n
// （core.hooksPath 指向验收 worktree 钩子），git -c 也会经 GIT_CONFIG_PARAMETERS 传给子进程。这些变量对任何仓库都生效，
// 会把钩子强加到下面的临时迷你仓库上（准备阶段的提交本就故意不启用钩子）。启动时一律清掉，本文件和它拉起的子进程都看不到；
// 需要钩子的用例仍按命令显式传 -c core.hooksPath=…。第 13 组锁住这一点。
for (const k of Object.keys(process.env)) {
  if (/^GIT_CONFIG_(COUNT|PARAMETERS|KEY_\d+|VALUE_\d+)$/.test(k)) delete process.env[k];
}

// ---------------------------------------------------------------------------
// 断言与进程小工具
// ---------------------------------------------------------------------------

let passed = 0;
const failures: string[] = [];

function expect(name: string, ok: boolean, detail = ""): void {
  if (ok) { passed++; console.log(`  ok    ${name}`); return; }
  failures.push(name);
  console.log(`  FAIL  ${name}${detail === "" ? "" : "\n        " + detail.slice(-900).split("\n").join("\n        ")}`);
}

interface Run {
  readonly code: number;
  readonly out: string;
  readonly ms: number;
}

function cleanEnv(extra: Record<string, string>): NodeJS.ProcessEnv {
  const e: NodeJS.ProcessEnv = { ...process.env };
  delete e["JENNY_SKIP_HOOKS"];
  delete e["JENNY_HUMAN_COMMIT"];
  return { ...e, ...extra };
}

function run(cmd: string, args: readonly string[], cwd: string, env: Record<string, string> = {}, unset: readonly string[] = []): Run {
  const t0 = Date.now();
  const e = cleanEnv(env);
  for (const k of unset) delete e[k];
  const r = spawnSync(cmd, args, { cwd, encoding: "utf8", env: e, maxBuffer: 1 << 28 });
  return { code: r.status ?? -1, out: (r.stdout ?? "") + (r.stderr ?? ""), ms: Date.now() - t0 };
}

/** 临时措施标记：拆开写，免得本测试文件自己被第 4 项扫到 */
const tempMark = (inner: string): string => "// TEMP" + "(" + inner + ")";

// ---------------------------------------------------------------------------
// 临时迷你仓库
// ---------------------------------------------------------------------------

// 源码树根目录：优先按脚本自身位置（tools/tests/ 往上两级）定位，所以在 git archive 导出的纯目录（没有 .git）里也能裸跑；
// 找不到再退回 cwd 所在的 git 仓库根。
const byScript = resolve(import.meta.dirname, "../..");
const srcRoot: string | null = existsSync(join(byScript, "compiler/src/jenny.ts")) ? byScript : repoRootOf(process.cwd());
if (srcRoot === null) { console.error("找不到源码树：脚本不在 tools/tests/ 下，cwd 也不在 git 仓库里"); process.exit(1); }
const hasGit = existsSync(join(srcRoot, ".git"));
const tmp = mkdtempSync(join(tmpdir(), "jenny_pht_"));
const repo = join(tmp, "repo");

function G(args: readonly string[]): string {
  const r = git(repo, args);
  if (r.code !== 0) throw new Error(`git ${args.join(" ")} 失败：${r.err}`);
  return r.out;
}
function put(rel: string, content: string): void {
  mkdirSync(dirname(join(repo, rel)), { recursive: true });
  writeFileSync(join(repo, rel), content);
}
function get(rel: string): string {
  return readFileSync(join(repo, rel), "utf8");
}

let msgSeq = 0;
/** 为 true 时 Co-Authored-By 与 Agent:/Task: 之间隔一个空行（Claude CLI 真实产出的格式） */
let trailerGap = false;
/** 提交当前全部改动（临时仓库没启用钩子，坏提交也能造出来）；agent / task 传 null 表示省略该尾标 */
function commitAll(subject: string, agent: string | null, task: string | null): void {
  const msg = subject + "\n\n" + (agent === null ? "" : `Agent: ${agent}\n`) + (task === null ? "" : `Task: ${task}\n`) + (trailerGap ? "\n" : "") + "Co-Authored-By: Test <test@example.invalid>\n";
  const f = join(tmp, `msg${++msgSeq}.txt`);
  writeFileSync(f, msg);
  G(["add", "-A"]);
  G(["commit", "-q", "--allow-empty", "-F", f]);
}

/** 没有 .git 时的回退：遍历文件系统，排除 .git、node_modules、.orchestrator */
function walkFiles(dir: string, rel = ""): string[] {
  const out: string[] = [];
  for (const e of readdirSync(join(dir, rel), { withFileTypes: true })) {
    if (e.name === ".git" || e.name === "node_modules" || e.name === ".orchestrator") continue;
    const r = rel === "" ? e.name : rel + "/" + e.name;
    if (e.isDirectory()) out.push(...walkFiles(dir, r));
    else if (e.isFile()) out.push(r);
  }
  return out;
}

function setup(): void {
  const files = hasGit
    ? git(srcRoot!, ["ls-files", "-co", "--exclude-standard", "-z"]).out.split("\0").filter((f) => f !== "")
    : walkFiles(srcRoot!);
  for (const f of files) {
    // 隔离外层仓库正在进行的编排批次目录，避免进行中分支的 plan.md 干扰本测试的合成仓库断言
    if (f.startsWith("docs/orchestrator/batches/")) continue;
    const from = join(srcRoot!, f);
    if (!existsSync(from)) continue;
    mkdirSync(dirname(join(repo, f)), { recursive: true });
    cpSync(from, join(repo, f));
  }
  // impact_scan 用例要用的小语料（base 里就有，保证只在 filter 范围内比对）
  put("zz_pht/ok.jn", "fn main() -> i64 {\n  return 0\n}\n");
  G(["init", "-q", "-b", "develop"]);
  G(["config", "user.name", "pht"]);
  G(["config", "user.email", "pht@example.invalid"]);
  commitAll("[human] base", null, null);
}

let scn = 0;
/** 回到干净的 develop，拉新分支，写三件套并提交。返回任务 ID */
function goodBranch(o: { handoffExtra?: string; noLog?: boolean; summary?: "full" | "none" | "empty"; logExtra?: string; base?: string } = {}): string {
  scn++;
  const task = `T-20261121-pht-${scn}`;
  G(["reset", "-q", "--hard", "develop"]);
  G(["clean", "-fdq"]);
  G(["checkout", "-q", "-B", "scn", o.base ?? "develop"]);
  const summary = o.summary ?? "full";
  put(
    `docs/handoff/${task}.md`,
    `# ${task}：造错用例\n\n- **来自 / 交给：** agy-acceptance → claude-code\n\n## 要做什么\n\n测试${o.handoffExtra ?? ""}\n` +
      (summary === "full" ? "\n## 完成情况汇总\n\n- **状态：** 🔎 自检通过，待独立验收\n" : summary === "empty" ? "\n## 完成情况汇总\n\n" : ""),
  );
  if (o.noLog !== true) put(`docs/log/tasks/${task}.md`, `# ${task}：造错用例\n\n做了什么。${o.logExtra ?? ""}\n`);
  commitAll("[claude-code] test: 三件套", "claude-code", task);
  return task;
}

function pf(task: string, o: { impact?: boolean; census?: boolean; extra?: readonly string[]; base?: string; env?: Record<string, string>; unset?: readonly string[] } = {}): Run {
  const args = ["tools/preflight.ts", "--task", task, "--base", o.base ?? "develop"];
  if (o.impact !== true) args.push("--skip-impact");
  if (o.census !== true) args.push("--skip-census");
  args.push(...(o.extra ?? []));
  return run(process.execPath, args, repo, o.env ?? {}, o.unset ?? []);
}

/** 用钩子真提交一次（core.hooksPath 只对这一条命令生效，不写任何配置） */
function hookCommit(msg: string, env: Record<string, string> = {}): Run {
  return run("git", ["-c", "core.hooksPath=tools/githooks", "commit", "-q", "-m", msg], repo, env);
}

function checkLine(out: string, n: number, status: string): boolean {
  return out.includes(`[${status}] ${n} `);
}

// ---------------------------------------------------------------------------
// 台账改写小工具（只在临时仓库里）
// ---------------------------------------------------------------------------

const LEDGER = "docs/ledger/compiler.md";
const LEDGER_ARCHIVE = "docs/ledger/compiler_archive.md";

/** 取表格行最后一个单元格的起止下标（最后一个未转义竖线之前的那段） */
function lastCellSpan(line: string): [number, number] {
  const end = line.lastIndexOf("|");
  let i = end - 1;
  while (i >= 0 && !(line[i] === "|" && line[i - 1] !== "\\")) i--;
  return [i + 1, end];
}

/** 在编译器台账及其归档（2026-11-26 拆分后已关闭条目在归档里）中找条目行 */
function ledgerRow(id: string): { line: string; idx: number; lines: string[]; file: string } {
  for (const file of [LEDGER, LEDGER_ARCHIVE]) {
    if (!existsSync(join(repo, file))) continue;
    const lines = get(file).split("\n");
    const idx = lines.findIndex((l) => l.startsWith(`| **${id}** |`));
    if (idx >= 0) return { line: lines[idx]!, idx, lines, file };
  }
  throw new Error(`台账里没有 ${id}`);
}

function rewriteStatus(id: string, f: (status: string) => string): void {
  const { line, idx, lines, file } = ledgerRow(id);
  const [a, b] = lastCellSpan(line);
  lines[idx] = line.slice(0, a) + " " + f(line.slice(a, b).trim()) + " " + line.slice(b);
  put(file, lines.join("\n"));
}

/** 编译器台账（现行）里最后一条 D 条目的编号：兼容表格与卡片两种模式 */
function lastActiveRowId(): string {
  const txt = get(LEDGER);
  const cardIds = [...txt.matchAll(/^###\s+(D\d+)(?:$|\s|[:：])/gm)].map((m) => m[1]!);
  if (cardIds.length > 0) return cardIds[cardIds.length - 1]!;
  const ids = [...txt.matchAll(/^\| \*\*(D\d+)\*\* \|/gm)].map((m) => m[1]!);
  if (ids.length === 0) throw new Error("compiler.md 里没有 D 条目");
  return ids[ids.length - 1]!;
}

/** 在卡片式台账中定位 ### <id> 卡片的起止行 [start, end) 以及总览表行号 */
function ledgerCardSpan(text: string, id: string): { cardStart: number; cardEnd: number; summaryIdx: number; lines: string[] } {
  const lines = text.split("\n");
  const summaryIdx = lines.findIndex((l) => new RegExp(`^\\|\\s*(?:\\[\\*\\*${id}\\*\\*\\]\\([^)]*\\)|\\*\\*${id}\\*\\*)\\s*\\|`).test(l));
  const cardStart = lines.findIndex((l) => new RegExp(`^###\\s+${id}(?:$|\\s|[:：])`).test(l));
  if (cardStart < 0) throw new Error(`找不到卡片 ### ${id}`);
  let cardEnd = lines.length;
  for (let i = cardStart + 1; i < lines.length; i++) {
    if (/^##\s|^###\s/.test(lines[i]!)) { cardEnd = i; break; }
  }
  return { cardStart, cardEnd, summaryIdx, lines };
}

// ---------------------------------------------------------------------------
// 用例
// ---------------------------------------------------------------------------

function unitTests(): void {
  console.log("\n[0] 工具函数小单测");
  const diff = [
    "diff --git a/f b/f", "--- a/f", "+++ b/f", "@@ -1,2 +1,3 @@",
    " keep", "--- gone", "+++ added", "+ok",
  ].join("\n");
  const add = parseAddedLines(diff);
  expect("parseAddedLines：内容以“++ ”开头的新增行不被当成文件头，行号正确", add.length === 2 && add[0]!.text === "++ added" && add[0]!.line === 2 && add[1]!.text === "ok" && add[1]!.line === 3, JSON.stringify(add));
  const cells = splitRow("| **D9** | a \\| b | 状态 \\| 还有 |");
  expect("splitRow：转义竖线不切分", cells.length === 3 && cells[1] === "a \\| b" && cells[2] === "状态 \\| 还有", JSON.stringify(cells));
  const ids = loadAgentIds(readFileSync(join(srcRoot!, "docs/rules/agent_collaboration.md"), "utf8"));
  expect("loadAgentIds：现行表含 agy-code、claude-code，不含 human 与旧名", ids.includes("agy-code") && ids.includes("claude-code") && !ids.includes("human") && !ids.includes("antigravity-noen"), ids.join(","));
  expect("validateCommitMessage：Merge 提交与 human 提交放行", validateCommitMessage("Merge branch 'x'", ids).skipped && validateCommitMessage("[human] 手动\n", ids).skipped);
  const gapMsg = "[claude-code] docs: 摘要\n\n正文一段。\n\nAgent: claude-code\nTask: T-20261121-x\n\nCo-Authored-By: Claude <noreply@anthropic.com>\n";
  const gt = parseTrailers(gapMsg);
  expect("parseTrailers：Task: 与 Co-Authored-By: 之间隔空行，三个尾标都认", gt["agent"]?.[0] === "claude-code" && gt["task"]?.[0] === "T-20261121-x" && gt["co-authored-by"]?.length === 1, JSON.stringify(gt));
  expect("validateCommitMessage：隔空行的尾标写法放行（Claude CLI 真实格式）", validateCommitMessage(gapMsg, ids, "T-20261121-x").errors.length === 0, JSON.stringify(validateCommitMessage(gapMsg, ids, "T-20261121-x")));
  const bodyOnly = parseTrailers("[claude-code] s\n\nNote: 这是正文里的一句话\n\n还有一段正文\n\nCo-Authored-By: T <t@x.invalid>\n");
  expect("parseTrailers：遇到非纯尾标段落即停，不把更前面的正文当尾标", bodyOnly["note"] === undefined && bodyOnly["co-authored-by"]?.length === 1, JSON.stringify(bodyOnly));
  const trailing = parseTrailers("[claude-code] s\n\nAgent: claude-code\nTask: T-20261121-x\n\n结尾正文，不是尾标\n");
  expect("parseTrailers：末段是正文时不向上吸收更早的尾标段", Object.keys(trailing).length === 0, JSON.stringify(trailing));

  // 台账集合只追加（2026-11-26 台账拆分：条目可整行移到同目录另一份台账）
  const A = "docs/ledger/a.md", AR = "docs/ledger/a_archive.md";
  const two = "| **D1** | x \\| y | 开放 |\n| **D2** | y | 开放 |\n";
  const base = new Map([[A, two], [AR, "# 归档\n"]]);
  const mvOk = checkLedgerSetAppendOnly(base, new Map([[A, "| **D2** | y | 开放 |\n"], [AR, "# 归档\n| **D1** | x \\| y | 开放 → **已验收** |\n"]]));
  expect("checkLedgerSetAppendOnly：整行移到另一份台账 + 状态列追加 → 无违规，记 1 条移动", mvOk.errors.length === 0 && mvOk.moved.length === 1 && mvOk.moved[0]!.id === "D1" && mvOk.moved[0]!.to === AR, JSON.stringify(mvOk));
  const mvBad = checkLedgerSetAppendOnly(base, new Map([[A, "| **D2** | y | 开放 |\n"], [AR, "# 归档\n| **D1** | x | 已关闭 |\n"]]));
  expect("checkLedgerSetAppendOnly：移动时改写状态 → 违规点名 D1 与所在文件", mvBad.errors.length === 1 && mvBad.errors[0]!.includes("D1") && mvBad.errors[0]!.includes(AR), JSON.stringify(mvBad));
  const gone = checkLedgerSetAppendOnly(base, new Map([[A, "| **D2** | y | 开放 |\n"], [AR, "# 归档\n"]]));
  expect("checkLedgerSetAppendOnly：整行删除 → 违规", gone.errors.length === 1 && gone.errors[0]!.includes("D1：基准里有这一行"), JSON.stringify(gone));
  const dup = checkLedgerSetAppendOnly(base, new Map([[A, two], [AR, "# 归档\n| **D1** | x \\| y | 开放 |\n"]]));
  expect("checkLedgerSetAppendOnly：复制成两份（原行未删）→ 违规", dup.errors.length === 1 && dup.errors[0]!.includes("多份台账"), JSON.stringify(dup));
  const same = checkLedgerSetAppendOnly(base, new Map([[A, two + "| **D3** | z | 开放 |\n"], [AR, "# 归档\n"]]));
  expect("checkLedgerSetAppendOnly：原地新增条目 → 无违规、无移动", same.errors.length === 0 && same.moved.length === 0 && same.rows === 2, JSON.stringify(same));

  // 卡片式台账（总览表 + 条目详情卡片；状态轨迹在卡片中只追加，总览表短状态/排期可更新）
  const cardBaseDoc = [
    "# 编译器台账",
    "",
    "## 总览",
    "",
    "| ID | 摘要 | 来源 | 归属 | 优先级 | 状态 | 排期 |",
    "| :-- | :-- | :-- | :-- | :-: | :-: | :-- |",
    "| [**D1**](#d1) | 甲问题 | 测试 | sema | 🟡 Minor | 开放 | 待排期 |",
    "| [**D2**](#d2) | 乙问题 | 测试 | jrt | 🔴 Major | 已排单 | wave1b |",
    "",
    "## 条目详情",
    "",
    "### D1",
    "> **甲问题**",
    "",
    "- **现象**：详见代码",
    "  ```jenny",
    "  ### D999 围栏内的假标题",
    "  | **D999** | 假行 |",
    "  ```",
    "- **状态轨迹**：",
    "  - 开放（Minor）",
    "",
    "### D2",
    "> **乙问题**",
    "",
    "- **状态轨迹**：",
    "  - 开放（Major）",
    "  - → 2026-11-25：已排单",
    "",
  ].join("\n");
  const cardBase = new Map([[A, cardBaseDoc], [AR, "# 归档\n"]]);
  const cardUpdateSummaryAndAppend = cardBaseDoc
    .replace("| 开放 | 待排期 |", "| 待验收 | wave1b |")
    .replace("  - 开放（Minor）", "  - 开放（Minor）\n  - 2026-11-26：**已修，待独立验收**");
  const cOk = checkLedgerSetAppendOnly(cardBase, new Map([[A, cardUpdateSummaryAndAppend], [AR, "# 归档\n"]]));
  expect("卡片台账：改总览短状态/排期 + 卡片状态轨迹追加（且忽略代码块内假标题）→ 0 违规", cOk.errors.length === 0 && cOk.rows === 2, JSON.stringify(cOk));

  const cardRewriteTrace = cardBaseDoc.replace("  - 开放（Minor）", "  - 已关闭");
  const cBad = checkLedgerSetAppendOnly(cardBase, new Map([[A, cardRewriteTrace], [AR, "# 归档\n"]]));
  expect("卡片台账：改写卡片状态轨迹 → 违规点名 D1", cBad.errors.length === 1 && cBad.errors[0]!.includes("D1"), JSON.stringify(cBad));

  const cardMismatch = cardBaseDoc.replace("| [**D2**](#d2) | 乙问题 | 测试 | jrt | 🔴 Major | 已排单 | wave1b |\n", "");
  const cMis = checkLedgerSetAppendOnly(cardBase, new Map([[A, cardMismatch], [AR, "# 归档\n"]]));
  expect("卡片台账：总览表缺少卡片对应的 D2 → 违规提示总览与详情不一致", cMis.errors.length >= 1 && cMis.errors.some((e) => e.includes("D2") && e.includes("总览")), JSON.stringify(cMis));

  const cardMissingDetail = cardBaseDoc.replace("### D2\n> **乙问题**\n\n- **状态轨迹**：\n  - 开放（Major）\n  - → 2026-11-25：已排单\n", "");
  const cMissCard = checkLedgerSetAppendOnly(cardBase, new Map([[A, cardMissingDetail], [AR, "# 归档\n"]]));
  expect("卡片台账：删除 D2 详情卡片但留总览行 → 违规点名 D2", cMissCard.errors.length >= 1 && cMissCard.errors.some((e) => e.includes("D2")), JSON.stringify(cMissCard));

  // 卡片条目归档到归档台账（移除现行总览行与卡片，整卡移入归档并追加轨迹）
  const cardHeadAfterArchive = cardBaseDoc
    .replace("| [**D1**](#d1) | 甲问题 | 测试 | sema | 🟡 Minor | 开放 | 待排期 |\n", "")
    .replace(/### D1[\s\S]*?(?=### D2)/, "");
  const archivedCard = "# 归档\n\n## 条目详情（已关闭）\n\n### D1\n> **甲问题**\n\n- **状态轨迹**：\n  - 开放（Minor）\n  - 2026-11-26：**已验收（根本，报告 r）**\n";
  const cArchOk = checkLedgerSetAppendOnly(cardBase, new Map([[A, cardHeadAfterArchive], [AR, archivedCard]]));
  expect("卡片台账：整卡归档到归档文件 + 追加状态轨迹 → 0 违规且记 1 条移动", cArchOk.errors.length === 0 && cArchOk.moved.length === 1 && cArchOk.moved[0]!.id === "D1" && cArchOk.moved[0]!.to === AR, JSON.stringify(cArchOk));

  // 旧表行无损迁移为卡片（含 → 多段轨迹）
  const legacyToCardBase = new Map([[A, "| **D1** | 甲 | 开放 → 2026-11-25：已排单 |\n"]]);
  const legacyToCardHead = new Map([[A, "# 台账\n\n## 总览\n\n| ID | 摘要 | 来源 | 归属 | 优先级 | 状态 | 排期 |\n| :-- | :-- | :-- | :-- | :-: | :-: | :-- |\n| [**D1**](#d1) | 甲 | 测试 | sema | 🟡 Minor | 已排单 | wave1b |\n\n## 条目详情\n\n### D1\n> **甲**\n\n- **状态轨迹**：\n  - 开放\n  - → 2026-11-25：已排单\n"]]);
  const cMig = checkLedgerSetAppendOnly(legacyToCardBase, legacyToCardHead);
  expect("旧表格行迁入卡片模式（轨迹按 → 分项保留原文）→ 0 违规", cMig.errors.length === 0, JSON.stringify(cMig));

  // 链接路径改写放行（Spec-Clean-Cutover 前置裁定：仅改 Markdown 链接目标相对路径、显示文字与 #锚点不变 → 放行；改文字/锚点/外链/删链接壳 → 拦截）
  const linkTableBase = new Map([[A, "| **BG1** | 内建缺口 | 开放 → 见 [`P-37`](../design/specs/proposal/p37.md#sec-1) 与 [01_types.md](../design/specs/core/01_types.md) |\n"]]);
  const linkTableRelinkOk = new Map([[A, "| **BG1** | 内建缺口 | 开放 → 见 [`P-37`](../design/archive/v0.2-working-specs/proposals/p37.md#sec-1) 与 [01_types.md](../design/specs/reference/02_type_system.md) → **已验收** |\n"]]);
  const linkTableBadAnchor = new Map([[A, "| **BG1** | 内建缺口 | 开放 → 见 [`P-37`](../design/archive/v0.2-working-specs/proposals/p37.md#sec-2) 与 [01_types.md](../design/specs/reference/02_type_system.md) |\n"]]);
  const linkTableBadText = new Map([[A, "| **BG1** | 内建缺口 | 开放 → 见 [`P-38`](../design/archive/v0.2-working-specs/proposals/p37.md#sec-1) 与 [01_types.md](../design/specs/reference/02_type_system.md) |\n"]]);
  const linkTableDropLink = new Map([[A, "| **BG1** | 内建缺口 | 开放 → 见 `P-37` 与 [01_types.md](../design/specs/core/01_types.md) |\n"]]);
  expect("表格台账：状态列仅改相对链接路径（文字与 #锚点不变）+ 追加 → 0 违规", checkLedgerSetAppendOnly(linkTableBase, linkTableRelinkOk).errors.length === 0, JSON.stringify(checkLedgerSetAppendOnly(linkTableBase, linkTableRelinkOk)));
  expect("表格台账：改了链接 #锚点 → 拦截", checkLedgerSetAppendOnly(linkTableBase, linkTableBadAnchor).errors.length === 1);
  expect("表格台账：改了链接显示文字 → 拦截", checkLedgerSetAppendOnly(linkTableBase, linkTableBadText).errors.length === 1);
  expect("表格台账：删去链接外壳 → 拦截", checkLedgerSetAppendOnly(linkTableBase, linkTableDropLink).errors.length === 1);

  const linkCardBase = new Map([[A, "# 台账\n\n## 总览\n\n| ID | 摘要 | 来源 | 归属 | 优先级 | 状态 | 排期 |\n| :-- | :-- | :-- | :-- | :-: | :-: | :-- |\n| [**D61**](#d61) | 私有字段 | P-26 | sema | 🟡 Minor | 已验收 | wave1 |\n\n## 条目详情\n\n### D61\n> **私有字段**\n\n- **状态轨迹**：\n  - 开放（见 [`P-26`](../design/specs/proposal/p26.md#fv-1)、[外链](https://example.com/a) 与 [§1](#sec-1)）\n"]]);
  const linkCardOk = new Map([[A, linkCardBase.get(A)!.replace("../design/specs/proposal/p26.md#fv-1", "../design/archive/v0.2-working-specs/proposals/p26.md#fv-1")]]);
  const linkCardBadExt = new Map([[A, linkCardBase.get(A)!.replace("https://example.com/a", "https://example.com/b")]]);
  const linkCardRelToExt = new Map([[A, linkCardBase.get(A)!.replace("../design/specs/proposal/p26.md#fv-1", "https://evil.example/p26.md#fv-1")]]);
  const linkCardPureAnchorToRel = new Map([[A, linkCardBase.get(A)!.replace("[§1](#sec-1)", "[§1](../a.md#sec-1)")]]);
  const linkCardProtoRel = new Map([[A, linkCardBase.get(A)!.replace("../design/specs/proposal/p26.md#fv-1", "//evil.example/p26.md#fv-1")]]);
  expect("卡片台账：状态轨迹仅改相对链接路径（文字与 #锚点不变）→ 0 违规", checkLedgerSetAppendOnly(linkCardBase, linkCardOk).errors.length === 0, JSON.stringify(checkLedgerSetAppendOnly(linkCardBase, linkCardOk)));
  expect("卡片台账：改动 Markdown 外部绝对链接 URL → 拦截（不归一化外链）", checkLedgerSetAppendOnly(linkCardBase, linkCardBadExt).errors.length === 1);
  expect("卡片台账：相对路径替换为外部绝对链接 → 拦截", checkLedgerSetAppendOnly(linkCardBase, linkCardRelToExt).errors.length === 1);
  expect("卡片台账：纯 #锚点改为相对路径加 #锚点 → 拦截", checkLedgerSetAppendOnly(linkCardBase, linkCardPureAnchorToRel).errors.length === 1);
  expect("卡片台账：相对路径替换为协议相对 URL（//...）→ 拦截", checkLedgerSetAppendOnly(linkCardBase, linkCardProtoRel).errors.length === 1);

  // 带连字符编号（G-xx，如 spec_gap_ledger.md）卡片模式只追加与跨文件归档
  const SG = "docs/ledger/sg.md", SG_AR = "docs/ledger/sg_archive.md";
  const sgBaseDoc = [
    "# 规范缺口台账",
    "",
    "## 总览",
    "",
    "| ID | 摘要 | 来源 | 类别 | 触及卷 | 状态 | 备注 |",
    "| :-- | :-- | :-- | :-- | :-- | :-: | :-- |",
    "| [**G-35**](#g-35) | RT-Vol.3 滞后 | S2.3-2a | 跨卷冲突 | RT-Vol.3 | 待落地 | — |",
    "| [**G-38**](#g-38) | 额外关联绑定 | D258 | 缺口 | R03 | 待裁定 | — |",
    "",
    "## 条目详情",
    "",
    "### G-35",
    "> **RT-Vol.3 滞后**",
    "",
    "- **状态轨迹**：",
    "  - **待落地**（留待 C99）",
    "",
    "### G-38",
    "> **额外关联绑定**",
    "",
    "- **状态轨迹**：",
    "  - **待裁定**",
    "",
  ].join("\n");
  const sgBase = new Map([[SG, sgBaseDoc], [SG_AR, "# 规范缺口台账（归档）\n\n## 总览\n\n| ID | 摘要 | 来源 | 类别 | 触及卷 | 状态 | 备注 |\n| :-- | :-- | :-- | :-- | :-- | :-: | :-- |\n\n## 条目详情（已关闭）\n"]]);
  const sgHeadCur = sgBaseDoc
    .replace("| [**G-35**](#g-35) | RT-Vol.3 滞后 | S2.3-2a | 跨卷冲突 | RT-Vol.3 | 待落地 | — |\n", "")
    .replace(/### G-35[\s\S]*?(?=### G-38)/, "");
  const sgHeadArch = [
    "# 规范缺口台账（归档）",
    "",
    "## 总览",
    "",
    "| ID | 摘要 | 来源 | 类别 | 触及卷 | 状态 | 备注 |",
    "| :-- | :-- | :-- | :-- | :-- | :-: | :-- |",
    "| [**G-35**](#g-35) | RT-Vol.3 滞后 | S2.3-2a | 跨卷冲突 | RT-Vol.3 | 已回填 | P-12 v2.1 |",
    "",
    "## 条目详情（已关闭）",
    "",
    "### G-35",
    "> **RT-Vol.3 滞后**",
    "",
    "- **状态轨迹**：",
    "  - **待落地**（留待 C99）",
    "  - → **已回填**（2026-12-07）",
    "",
  ].join("\n");
  const sgOk = checkLedgerSetAppendOnly(sgBase, new Map([[SG, sgHeadCur], [SG_AR, sgHeadArch]]));
  expect("带连字符编号（G-xx）卡片台账：整卡归档 + 追加轨迹 → 0 违规且记 1 条移动", sgOk.errors.length === 0 && sgOk.moved.length === 1 && sgOk.moved[0]!.id === "G-35" && sgOk.rows === 2, JSON.stringify(sgOk));
  const sgBad = checkLedgerSetAppendOnly(sgBase, new Map([[SG, sgHeadCur.replace("  - **待裁定**", "  - 已关闭")], [SG_AR, sgHeadArch]]));
  expect("带连字符编号（G-xx）卡片台账：改写轨迹 → 拦截点名 G-38", sgBad.errors.length === 1 && sgBad.errors[0]!.includes("G-38"), JSON.stringify(sgBad));
}

function case0(): void {
  console.log("\n[基线] 三件套齐全、提交标记合规的分支必须 0");
  const t = goodBranch();
  const r = pf(t);
  expect("基线 preflight 退出码 0", r.code === 0, r.out);
  expect("基线 1～5 项均 PASS", [1, 2, 3, 4, 5].every((n) => checkLine(r.out, n, "PASS")), r.out);
  expect("基线 6、7、8、9 项在未触及对应目录时 SKIP", [6, 7, 8, 9].every((n) => checkLine(r.out, n, "SKIP")), r.out);
  // 逐项计时（T-20261130-orch-step-timing）：汇总行带耗时，末尾一行总耗时，--json 报告每项带 durationMs
  expect("汇总行逐项带耗时（· N.Ns），末尾打印 preflight 总耗时",
    /^\[PASS\] 1 四大真值源零漂移 · \d+\.\ds$/m.test(r.out) && /^\[SKIP\] 9 \S.* · \d+\.\ds$/m.test(r.out) && /^preflight 总耗时 \d+\.\d 秒$/m.test(r.out), r.out);
  const rep = join(tmp, "pf_timing.json");
  const rj = pf(t, { extra: ["--json", rep] });
  const checks = rj.code === 0 && existsSync(rep) ? (JSON.parse(readFileSync(rep, "utf8")) as { checks: { id: number; durationMs?: unknown }[] }).checks : [];
  expect("--json 报告每项带 durationMs（非负整数毫秒）", checks.length === 9 && checks.every((c) => typeof c.durationMs === "number" && Number.isInteger(c.durationMs) && c.durationMs >= 0), JSON.stringify(checks.map((c) => [c.id, c.durationMs])));
  put("docs/tests/pht_second.md", "x\n");
  commitAll("[agy-code] docs: 第二个提交", "agy-code", t);
  const r2 = pf(t);
  expect("现行 [agy-code] + 完整尾标 → 放行", r2.code === 0, r2.out);
}

function case1(): void {
  console.log("\n[1] 真值源漂移拦截");
  const t = goodBranch();
  const gen = "compiler/src/diagnostics/registry.gen.ts";
  put(gen, get(gen) + "\n// 漂移\n");
  commitAll("[claude-code] test: 制造诊断登记生成物漂移", "claude-code", t);
  const r = pf(t);
  expect("preflight 以 1 拦截，并点名 diag-check 与修复命令 diag-sync", r.code === 1 && checkLine(r.out, 1, "FAIL") && r.out.includes("diag-check") && r.out.includes("diag-sync"), r.out);

  G(["reset", "-q", "--hard", "develop"]);
  G(["checkout", "-q", "-B", "hook1", "develop"]);
  put(gen, get(gen) + "\n// 漂移\n");
  G(["add", gen]);
  const before = G(["rev-parse", "HEAD"]);
  const h = hookCommit("[claude-code] x\n\nAgent: claude-code\nTask: T-20261121-pht-x", { JENNY_HUMAN_COMMIT: "1" });
  expect("pre-commit 以 1 拦截，并点名 diag-check", h.code === 1 && h.out.includes("diag-check"), h.out);
  expect("被拦截后没有产生新提交", G(["rev-parse", "HEAD"]) === before);
  G(["reset", "-q", "--hard", "develop"]);
}

function case2(): void {
  console.log("\n[2] 三件套缺失拦截");
  let t = goodBranch({ noLog: true });
  let r = pf(t);
  expect("缺任务日志 → 1", r.code === 1 && checkLine(r.out, 2, "FAIL") && r.out.includes("缺任务日志"), r.out);
  t = goodBranch({ summary: "none" });
  r = pf(t);
  expect("缺“## 完成情况汇总” → 1", r.code === 1 && r.out.includes("没有“## 完成情况汇总”节"), r.out);
  t = goodBranch({ summary: "empty" });
  r = pf(t);
  expect("“## 完成情况汇总”为空 → 1", r.code === 1 && r.out.includes("是空的"), r.out);
  t = goodBranch({ handoffExtra: "，关联台账 D999" });
  r = pf(t);
  expect("交接单点名 D999 而台账未改、日志也没注明 → 1", r.code === 1 && r.out.includes("点名了台账编号（D999）"), r.out);
  t = goodBranch({ handoffExtra: "，关联台账 D999", logExtra: "\n\n本单无需更新台账。" });
  r = pf(t);
  expect("日志写明“无需更新台账” → 放行", r.code === 0, r.out);
  t = goodBranch({ handoffExtra: "，关联台账 D999" });
  put(LEDGER, get(LEDGER) + "\n- 2026-11-21：造错用例追加一行变更记录。\n");
  commitAll("[claude-code] test: 台账有改动", "claude-code", t);
  r = pf(t);
  expect("台账在差异里有改动 → 放行", r.code === 0, r.out);

  // D461 回归：依赖提及与验收附加条件不触发台账闭环要求；显式“处理的台账”覆盖正文
  const depOnlyIds = extractNamedLedgerIds([
    "# T-20261211-demo：门面单",
    "- **分支和起点：** `develop`（建议在 `B-20261211-std-bugfix-1` 关闭 `D429` 之后执行）",
    "## 要做什么",
    "### 1. IMPLEMENTING",
    "- 不顺手修改 `D394`/`D395`（留给 `P39-1`）；",
    "### 2. ACCEPTING",
    "- 若 `D429` 已合入，额外验证 `[N]T.as_slice().contains(...)`。",
  ].join("\n"));
  expect("D461：仅依赖/排除/验收条件提及 D429/D394/D395 不计入本单台账点名", depOnlyIds.length === 0, JSON.stringify(depOnlyIds));
  const explicitNoneIds = extractNamedLedgerIds("- **处理的台账：** 无\n\n## 要做什么\n关闭 D429\n");
  expect("D461：头部显式 `- **处理的台账：** 无` 覆盖正文", explicitNoneIds.length === 0, JSON.stringify(explicitNoneIds));
  const explicitNamedIds = extractNamedLedgerIds("- **处理的台账：** `D458`、`D460`\n\n## 要做什么\n顺提 D999\n");
  expect("D461：头部显式 `- **处理的台账：**` 精确提取 D458/D460", explicitNamedIds.join(",") === "D458,D460", JSON.stringify(explicitNamedIds));
  t = goodBranch({
    handoffExtra: "\n- **分支和起点：** `develop`（建议在关闭 `D429` 之后执行）\n\n### 2. ACCEPTING\n- 若 `D429` 已合入，额外验证。",
  });
  r = pf(t);
  expect("D461 端到端：交接单仅依赖与验收条件提及 D429 时第 2 项 PASS", r.code === 0 && checkLine(r.out, 2, "PASS"), r.out);

  // D462 回归：REPORT_ISSUE 引述/引用块/叙述不误放行；结构化声明正常放行
  const quotedReportLog = [
    "# T-demo",
    "",
    "## 编码器诚实上报问题（REPORT_ISSUE）",
    "- **详细说明**：如果确实不影响，就在任务日志中写明「无需更新台账」及理由。",
    "",
    "> 预检原文：任务日志里也没写“无需更新台账”",
  ].join("\n");
  expect("D462：REPORT_ISSUE 原文与引用块中的“无需更新台账”不判豁免", !hasStructuredLedgerExemption(quotedReportLog));
  expect("D462：## 台账闭环 节下 `- 无需更新台账：理由` 正常判豁免", hasStructuredLedgerExemption("# T-demo\n\n## 台账闭环\n\n- 无需更新台账：D429 已于前置批次关闭。\n"));
  t = goodBranch({ handoffExtra: "，关联台账 D999", logExtra: "\n" + quotedReportLog });
  r = pf(t);
  expect("D462 端到端：日志仅含 REPORT_ISSUE 引述“无需更新台账”时第 2 项 FAIL", r.code === 1 && checkLine(r.out, 2, "FAIL"), r.out);
  t = goodBranch({ handoffExtra: "，关联台账 D999", logExtra: "\n## 台账闭环\n\n- 无需更新台账：D999 为前置已关依赖。\n" });
  r = pf(t);
  expect("D462 端到端：日志含结构化“## 台账闭环 / - 无需更新台账：理由”时第 2 项 PASS", r.code === 0 && checkLine(r.out, 2, "PASS"), r.out);
}

function case3(): void {
  console.log("\n[3] 越界文件拦截与 Webhook 放行");
  const bad = (name: string, rel: string, content: string, needle: string): void => {
    const t = goodBranch();
    put(rel, content);
    G(["add", "-f", "--", rel]); // .gitignore 已忽略 .orchestrator/：强制入库，模拟有人绕过忽略规则提交运行态
    commitAll(`[claude-code] test: ${name}`, "claude-code", t);
    const r = pf(t);
    expect(`${name} → 1，输出点名 ${needle}`, r.code === 1 && checkLine(r.out, 3, "FAIL") && r.out.includes(needle), r.out);
  };
  bad("改 jenny.code-workspace", "jenny.code-workspace", get("jenny.code-workspace") + " ", "jenny.code-workspace");
  bad("新增归档目录文件 docs/design/archive/foo.md", "docs/design/archive/foo.md", "x\n", "docs/design/archive/foo.md");
  bad("新增 library/archive 文件", "library/archive/foo.jni", "x\n", "library/archive/foo.jni");
  bad("新增 .orchestrator 运行态文件", ".orchestrator/state/b.json", "{}\n", ".orchestrator/state/b.json");
  bad("新增私钥块", "docs/tests/pht_key.txt", "-----BEGIN RSA " + "PRIVATE KEY-----\nabc\n", "私钥块");
  bad("新增 JENNY_LARK_SECRET 明文赋值", "docs/tests/pht_secret.txt", "JENNY_LARK_SECRET" + "=abcdef0123456789\n", "JENNY_LARK_SECRET");

  {
    // 文档里提到这个变量名（反引号、占位符）不是明文赋值：本单交接单正文就有这样的句子，自举时曾被误报
    const t0 = goodBranch();
    put("docs/tests/pht_doc_ref.md", "不拦截明文赋值写法 `JENNY_LARK_SECRET=` 的说明文字；环境变量示例 JENNY_LARK_SECRET=<从密钥库取> 与 JENNY_LARK_SECRET=$SECRET。\n");
    commitAll("[claude-code] test: 文档里提到密钥变量名", "claude-code", t0);
    const r0 = pf(t0);
    expect("文档里提到 JENNY_LARK_SECRET 变量名（反引号、占位符）不误报 → 放行", r0.code === 0 && checkLine(r0.out, 3, "PASS"), r0.out);
  }
  const agentDoc = readFileSync(join(srcRoot!, "docs/rules/agent_collaboration.md"), "utf8");
  const hook = /https:\/\/open\.larksuite\.com\/open-apis\/bot\/v2\/hook\/[0-9a-f-]+/.exec(agentDoc)?.[0] ?? "";
  expect("（前置）协作规范里能取到 Lark Webhook 地址", hook !== "");
  const t = goodBranch();
  put("docs/tests/pht_webhook.md", `机器人地址：${hook}\n`);
  commitAll("[claude-code] test: 含 Lark Webhook 地址", "claude-code", t);
  const r = pf(t);
  expect("含 agent_collaboration.md 同款 Lark Webhook URL → 放行", r.code === 0 && checkLine(r.out, 3, "PASS"), r.out);

  // 钩子
  G(["reset", "-q", "--hard", "develop"]);
  G(["checkout", "-q", "-B", "hook3", "develop"]);
  put("jenny.code-workspace", get("jenny.code-workspace") + " ");
  G(["add", "jenny.code-workspace"]);
  const h = hookCommit("[claude-code] x\n\nAgent: claude-code\nTask: T-20261121-pht-x", { JENNY_HUMAN_COMMIT: "1" });
  expect("pre-commit 拦截暂存的 jenny.code-workspace（1）", h.code === 1 && h.out.includes("jenny.code-workspace"), h.out);
  const sk = hookCommit("[claude-code] x\n\nAgent: claude-code\nTask: T-20261121-pht-x", { JENNY_SKIP_HOOKS: "1" });
  expect("JENNY_SKIP_HOOKS=1 应急跳过，并打印跳过提示", sk.code === 0 && sk.out.includes("JENNY_SKIP_HOOKS=1"), sk.out);
  G(["reset", "-q", "--hard", "develop"]);
  G(["checkout", "-q", "-B", "hook3b", "develop"]);
  put("docs/tests/pht_doc.md", `机器人地址：${hook}\n`);
  G(["add", "-f", "docs/tests/pht_doc.md"]);
  const ok = hookCommit("[claude-code] docs: 只改文档\n\nAgent: claude-code\nTask: T-20261121-pht-x");
  expect("pre-commit 放行只改文档且含 Webhook 的提交，耗时 < 3 秒", ok.code === 0 && ok.ms < 3000, `${ok.ms}ms ${ok.out}`);
  G(["reset", "-q", "--hard", "develop"]);
}

function case4(): void {
  console.log("\n[4] 临时措施标记拦截");
  const one = (name: string, line: string, want: number, needle?: string): void => {
    const t = goodBranch();
    put("benchmarks/pht_marker.ts", `export const x = 1;\n${line}\n`);
    commitAll(`[claude-code] test: ${name}`, "claude-code", t);
    const r = pf(t);
    expect(`${name} → ${want}`, r.code === want && (want === 0 ? checkLine(r.out, 4, "PASS") : checkLine(r.out, 4, "FAIL") && (needle === undefined || r.out.includes(needle))), r.out);
  };
  one("未登记的临时措施 T999", tempMark("T999"), 1, "T999");
  one("临时措施挂 D 号 D209", tempMark("D209"), 1, "必须编 T 号");
  one("括号内不是 T 号", tempMark("xyz"), 1, "T<数字>");
  one("已登记的临时措施 T12", tempMark("T12"), 0);
}

function case5(): void {
  console.log("\n[5] 提交标记拦截（preflight 与 commit-msg）");
  const badCommit = (name: string, subject: string, agent: string | null, withTask: boolean, needle: string): void => {
    const t = goodBranch();
    put("docs/tests/pht_c.md", "x\n");
    commitAll(subject, agent, withTask ? t : null);
    const r = pf(t);
    expect(`preflight：${name} → 1`, r.code === 1 && checkLine(r.out, 5, "FAIL") && r.out.includes(needle), r.out);
  };
  badCommit("退役旧名 [antigravity-noen]", "[antigravity-noen] test: 旧名", "antigravity-noen", true, "已退役");
  badCommit("未登记名 [foo-agent]", "[foo-agent] test: 未登记", "foo-agent", true, "不是协作规范 §1 登记的");
  badCommit("缺 Task: 尾标", "[agy-code] test: 缺 Task", "agy-code", false, "缺 Task: 尾标");
  badCommit("缺 Agent: 尾标", "[agy-code] test: 缺 Agent", null, true, "缺 Agent: 尾标");
  badCommit("Agent: 尾标与前缀不一致", "[agy-code] test: 不一致", "claude-code", true, "不一致");
  badCommit("没有 [前缀]", "test: 没有前缀", "agy-code", true, "须以 [<Agent 标识>] 开头");

  const hookFile = join(repo, "tools/githooks/commit-msg");
  const msgCheck = (msg: string, env: Record<string, string> = {}): Run => {
    const f = join(tmp, `cm${++msgSeq}.txt`);
    writeFileSync(f, msg);
    return run("bash", [hookFile, f], repo, env);
  };
  const tail = "\n\nAgent: agy-code\nTask: T-20261121-example\nCo-Authored-By: X <x@example.invalid>\n";
  let m = msgCheck("[antigravity-noen] 旧名" + tail.replace("agy-code", "antigravity-noen"));
  expect("commit-msg：退役旧名 [antigravity-noen] → 1，并给出标准格式示例", m.code === 1 && m.out.includes("已退役") && m.out.includes("标准格式"), m.out);
  m = msgCheck("[foo-agent] 未登记" + tail.replace("agy-code", "foo-agent"));
  expect("commit-msg：未登记名 [foo-agent] → 1", m.code === 1, m.out);
  m = msgCheck("[agy-code] 缺 Task\n\nAgent: agy-code\n");
  expect("commit-msg：缺 Task: 尾标 → 1", m.code === 1 && m.out.includes("缺 Task"), m.out);
  m = msgCheck("[agy-code] 现行标识 + 完整尾标" + tail);
  expect("commit-msg：[agy-code] + 完整尾标 → 放行", m.code === 0, m.out);
  m = msgCheck("手动提交，没有前缀\n");
  expect("commit-msg：没有前缀的手动提交默认拒绝", m.code === 1, m.out);
  m = msgCheck("手动提交，没有前缀\n", { JENNY_HUMAN_COMMIT: "1" });
  expect("commit-msg：JENNY_HUMAN_COMMIT=1 放行", m.code === 0, m.out);
  m = msgCheck("Merge branch 'x' into develop\n");
  expect("commit-msg：Merge 开头的合并提交放行", m.code === 0, m.out);

  // 端到端：真走 git commit
  G(["reset", "-q", "--hard", "develop"]);
  G(["checkout", "-q", "-B", "hook5", "develop"]);
  put("docs/tests/pht_e2e.md", "x\n");
  G(["add", "-f", "docs/tests/pht_e2e.md"]);
  const before = G(["rev-parse", "HEAD"]);
  const bad = hookCommit("[foo-agent] 未登记\n\nAgent: foo-agent\nTask: T-20261121-pht-x");
  expect("git commit 经 commit-msg 钩子被拒（1），没有产生新提交", bad.code === 1 && G(["rev-parse", "HEAD"]) === before, bad.out);
  const good = hookCommit("[agy-code] 合规\n\nAgent: agy-code\nTask: T-20261121-pht-x");
  expect("git commit 经两个钩子后通过（0）", good.code === 0 && G(["rev-parse", "HEAD"]) !== before, good.out);
  G(["reset", "-q", "--hard", "develop"]);
}

/** checkFile 入口的签名会随功能加参数（如 gcOpts），锚点只认函数头、不写死参数表；找不到时第 6 组直接判失败 */
const INJECT_ANCHOR_RE = /export function checkFile\([^)]*\): FrontendResult \{/;

function case6(): void {
  console.log("\n[6] impact_scan 预测比对与退出码 2");
  const t = goodBranch();
  const cf = "compiler/src/check_file.ts";
  const src = get(cf);
  const injected = src.replace(INJECT_ANCHOR_RE, (head) => head + '\n  if (file.includes("zz_pht")) throw new Error("pht 注入的预测外变化");');
  expect("注入锚点命中 check_file.ts 的 checkFile 入口（锚点失配时不再悄悄不注入）", injected !== src, "锚点：" + String(INJECT_ANCHOR_RE));
  if (injected === src) return;
  put(cf, injected);
  commitAll("[claude-code] test: 在检查入口注入一处诊断变化", "claude-code", t);
  const filter = ["--impact-filter", "zz_pht/"];
  let r = pf(t, { impact: true, extra: filter });
  expect("预测外的新增拒绝 → 精确返回退出码 2，并逐文件打印差异", r.code === 2 && checkLine(r.out, 6, "EXIT2") && r.out.includes("[新增拒绝] zz_pht/ok.jn"), r.out);

  const block = (cat: string): string => `\n${"\x60\x60\x60"}json impact-predict\n${JSON.stringify({ expected_new_reject: cat === "reject" ? ["zz_pht/ok.jn"] : [], expected_new_accept: [], expected_other_change: cat === "other" ? ["zz_pht/ok.jn"] : [] }, null, 2)}\n${"\x60\x60\x60"}\n`;
  put(`docs/log/tasks/${t}.md`, get(`docs/log/tasks/${t}.md`) + block("reject"));
  commitAll("[claude-code] test: 把变化写进 impact-predict 清单", "claude-code", t);
  r = pf(t, { impact: true, extra: filter });
  expect("加入任务日志的 impact-predict 清单后 → 0", r.code === 0 && checkLine(r.out, 6, "PASS"), r.out);

  const file = join(tmp, "predict.json");
  writeFileSync(file, JSON.stringify({ expected_new_reject: ["zz_pht/ok.jn"] }));
  G(["reset", "-q", "--hard", "HEAD~1"]);
  r = pf(t, { impact: true, extra: [...filter, "--predict", file] });
  expect("--predict <文件> 同样生效 → 0", r.code === 0, r.out);

  put(`docs/log/tasks/${t}.md`, get(`docs/log/tasks/${t}.md`) + block("other"));
  commitAll("[claude-code] test: 清单类别写错（新增拒绝记成其他变化）", "claude-code", t);
  r = pf(t, { impact: true, extra: filter });
  expect("预测类别写错也算预测外 → 2", r.code === 2, r.out);

  // 机械问题与 2 同时出现时返回 1：此时清单仍是错的（预测外），再删掉任务日志造一个机械失败
  G(["rm", "-q", `docs/log/tasks/${t}.md`]);
  commitAll("[claude-code] test: 删日志", "claude-code", t);
  r = pf(t, { impact: true, extra: filter });
  expect("机械失败（缺日志）优先于 2：返回 1", r.code === 1, r.out);
}

function case7(): void {
  console.log("\n[7] 台账状态列只追加");
  // 表格模式含转义竖线 \| 的只追加校验：T11 在临时措施表格中含转义竖线 \|；同时对 D205/D213/D225 兼容卡片与表格双形态
  for (const id of ["T11", "D205", "D213", "D225"]) {
    const isCardInArch = /^##\s+条目详情/m.test(get(LEDGER_ARCHIVE)) && id.startsWith("D");
    if (!isCardInArch) {
      const { line } = ledgerRow(id);
      expect(`（前置）${id} 行含转义竖线 \\|`, line.includes("\\|"));
      const attempt = (name: string, f: (s: string) => string, want: number): void => {
        const t = goodBranch();
        rewriteStatus(id, f);
        commitAll(`[claude-code] test: ${id} ${name}`, "claude-code", t);
        const r = pf(t);
        expect(`${id} ${name} → ${want}`, r.code === want && (want === 0 ? checkLine(r.out, 7, "PASS") : checkLine(r.out, 7, "FAIL") && r.out.includes(id) && r.out.includes("行")), r.out);
      };
      attempt("状态整体改写", () => "已修", 1);
      attempt("状态被删减一半", (s) => s.slice(0, Math.floor(s.length / 2)), 1);
      attempt("原状态去掉 ** 后原样保留并在末尾追加", (s) => s.replace(/\*\*/g, "") + " → **已修，待独立验收**", 0);
      attempt("原状态原样保留（含粗体）并在末尾追加", (s) => s + " → **已修，待独立验收**", 0);
    } else {
      const attemptCard = (name: string, mutateTrace: (traceLines: string[]) => string[], want: number): void => {
        const t = goodBranch();
        const sp = ledgerCardSpan(get(LEDGER_ARCHIVE), id);
        const card = sp.lines.slice(sp.cardStart, sp.cardEnd);
        const traceIdx = card.findIndex((l) => /^-\s+\*\*状态轨迹\*\*/.test(l));
        const headPart = card.slice(0, traceIdx + 1);
        const tailPart = card.slice(traceIdx + 1);
        const traceItems = tailPart.filter((l) => l.trim() !== "");
        const updatedCard = [...headPart, ...mutateTrace(traceItems), ""];
        const next = [...sp.lines.slice(0, sp.cardStart), ...updatedCard, ...sp.lines.slice(sp.cardEnd)];
        put(LEDGER_ARCHIVE, next.join("\n"));
        commitAll(`[claude-code] test: ${id} ${name}`, "claude-code", t);
        const r = pf(t);
        expect(`${id}（归档卡片）${name} → ${want}`, r.code === want && (want === 0 ? checkLine(r.out, 7, "PASS") : checkLine(r.out, 7, "FAIL") && r.out.includes(id) && r.out.includes("行")), r.out);
      };
      attemptCard("状态整体改写", () => ["  - 已修"], 1);
      attemptCard("状态被删减一半", (ts) => [ts[0]!.slice(0, Math.floor(ts[0]!.length / 2))], 1);
      attemptCard("原状态去掉 ** 后原样保留并在末尾追加", (ts) => [...ts.map((l) => l.replace(/\*\*/g, "")), "  - → **已修，待独立验收**"], 0);
      attemptCard("原状态原样保留（含粗体）并在末尾追加", (ts) => [...ts, "  - → **已修，待独立验收**"], 0);
    }
  }
  const t = goodBranch();
  if (/^##\s+条目详情/m.test(get(LEDGER_ARCHIVE))) {
    const sp = ledgerCardSpan(get(LEDGER_ARCHIVE), "D1");
    const next = [...sp.lines];
    next.splice(sp.cardStart, sp.cardEnd - sp.cardStart);
    if (sp.summaryIdx >= 0) next.splice(sp.summaryIdx, 1);
    put(LEDGER_ARCHIVE, next.join("\n"));
  } else {
    const { lines, idx, file: d1File } = ledgerRow("D1");
    lines.splice(idx, 1);
    put(d1File, lines.join("\n"));
  }
  commitAll("[claude-code] test: 删除 D1 整条", "claude-code", t);
  const r = pf(t);
  expect("删除既有条目整行/整卡 → 1", r.code === 1 && r.out.includes("D1：基准里有这一行"), r.out);

  // 跨文件移动（2026-11-26 台账拆分与卡片化）：已关闭条目从 compiler.md 移到 compiler_archive.md，状态轨迹只追加 → 放行；
  // 移动时改写状态、复制成两份 → 拦截；在现行卡片台账改总览短状态 + 追加轨迹 → 放行
  const mv = lastActiveRowId();
  const isCardMode = /^##\s+条目详情/m.test(get(LEDGER));
  if (isCardMode) {
    // 卡片式原位更新：总览改短状态 + 卡片追加轨迹 → 0；改写既有轨迹 → 1
    const tc1 = goodBranch();
    const sp1 = ledgerCardSpan(get(LEDGER), mv);
    const ls1Clean = [...sp1.lines];
    ls1Clean[sp1.summaryIdx] = ls1Clean[sp1.summaryIdx]!.replace(/\|\s*(开放|待裁定|已排单|已拍板|部分关闭|暂缓)\s*\|/, "| 待验收 |");
    let insertAt = sp1.cardEnd;
    while (insertAt > sp1.cardStart && ls1Clean[insertAt - 1]!.trim() === "") insertAt--;
    ls1Clean.splice(insertAt, 0, "  - → **已修，待独立验收**");
    put(LEDGER, ls1Clean.join("\n"));
    commitAll(`[claude-code] test: 卡片台账 ${mv} 改总览短状态并追加轨迹`, "claude-code", tc1);
    const rc1 = pf(tc1);
    expect(`卡片台账 ${mv}：改总览短状态 + 卡片轨迹追加 → 0`, rc1.code === 0 && checkLine(rc1.out, 7, "PASS"), rc1.out);

    const moveCard = (name: string, transformCard: (cardLines: string[]) => string[], keepSource: boolean, want: number, mustSay: string): void => {
      const tm = goodBranch();
      const sp = ledgerCardSpan(get(LEDGER), mv);
      const summaryLine = sp.summaryIdx >= 0 ? sp.lines[sp.summaryIdx]! : "";
      const cardSlice = transformCard(sp.lines.slice(sp.cardStart, sp.cardEnd));
      if (!keepSource) {
        const next = [...sp.lines];
        next.splice(sp.cardStart, sp.cardEnd - sp.cardStart);
        next.splice(sp.summaryIdx, 1);
        put(LEDGER, next.join("\n"));
      }
      const arch = existsSync(join(repo, LEDGER_ARCHIVE)) ? get(LEDGER_ARCHIVE) : "# 归档\n";
      if (/^##\s+总览/m.test(arch) && /^##\s+条目详情/m.test(arch)) {
        const archLines = arch.split("\n");
        const detailIdx = archLines.findIndex((l) => /^##\s+条目详情/.test(l));
        const tempIdx = archLines.findIndex((l, i) => i > detailIdx && /^##\s+/.test(l));
        const cardInsert = tempIdx >= 0 ? tempIdx : archLines.length;
        // 先插卡片（靠后），再插总览行（靠前，位于 ## 条目详情 之前）
        archLines.splice(cardInsert, 0, "", ...cardSlice.join("\n").replace(/\n+$/, "").split("\n"), "");
        let sumInsert = detailIdx;
        while (sumInsert > 0 && archLines[sumInsert - 1]!.trim() === "") sumInsert--;
        if (summaryLine !== "") archLines.splice(sumInsert, 0, summaryLine);
        put(LEDGER_ARCHIVE, archLines.join("\n"));
      } else {
        put(LEDGER_ARCHIVE, arch.replace(/\n*$/, "\n\n") + "## 条目详情（已关闭）\n\n" + cardSlice.join("\n").replace(/\n*$/, "\n"));
      }
      commitAll(`[claude-code] test: ${mv} ${name}`, "claude-code", tm);
      const rm = pf(tm);
      expect(`跨文件移动 ${mv}：${name} → ${want}`, rm.code === want && checkLine(rm.out, 7, want === 0 ? "PASS" : "FAIL") && rm.out.includes(mustSay), rm.out);
    };
    moveCard("整卡移到归档并在状态轨迹末尾追加", (cl) => {
      let at = cl.length;
      while (at > 0 && cl[at - 1]!.trim() === "") at--;
      return [...cl.slice(0, at), "  - → **已验收（根本，报告 x）**", ...cl.slice(at)];
    }, false, 0, "移到");
    moveCard("移到归档时改写状态轨迹", (cl) => cl.map((l) => (/^[ \t]+-\s+/.test(l) ? "  - 已关闭" : l)), false, 1, mv);
    moveCard("复制到归档而不删现行卡片", (cl) => cl, true, 1, "多份台账");
  } else {
    const moveTo = (name: string, f: (s: string) => string, keepSource: boolean, want: number, mustSay: string): void => {
      const tm = goodBranch();
      const { line, idx: i, lines: ls } = ledgerRow(mv);
      const [a, b] = lastCellSpan(line);
      const moved = line.slice(0, a) + " " + f(line.slice(a, b).trim()) + " " + line.slice(b);
      if (!keepSource) { ls.splice(i, 1); put(LEDGER, ls.join("\n")); }
      const arch = existsSync(join(repo, LEDGER_ARCHIVE)) ? get(LEDGER_ARCHIVE) : "# 归档\n\n| 编号 | 现象 | 状态 |\n| :-- | :-- | :-- |\n";
      put(LEDGER_ARCHIVE, arch.replace(/\n*$/, "\n") + moved + "\n");
      commitAll(`[claude-code] test: ${mv} ${name}`, "claude-code", tm);
      const rm = pf(tm);
      expect(`跨文件移动 ${mv}：${name} → ${want}`, rm.code === want && checkLine(rm.out, 7, want === 0 ? "PASS" : "FAIL") && rm.out.includes(mustSay), rm.out);
    };
    moveTo("整行移到归档并在状态列末尾追加", (s) => s + " → **已验收（根本，报告 x）**", false, 0, "移到");
    moveTo("移到归档时改写状态", () => "已关闭", false, 1, mv);
    moveTo("复制到归档而不删原行", (s) => s, true, 1, "多份台账");
  }

  // 多台账目录守卫：docs/ledger/ 下新建第二个模块台账（如 tools.md）同样受只追加守卫与 TEMP(Txx) 登记支持
  G(["checkout", "-q", "develop"]);
  put("docs/ledger/tools.md", "# 工具台账\n\n| 编号 | 现象 | 状态 |\n| :--- | :--- | :--- |\n| **TL1** | 示例问题 | 开放（Minor） |\n\n## 临时措施\n\n| 编号 | 说明 | 状态 |\n| :--- | :--- | :--- |\n| **T88** | 工具过渡补丁 | 在用 |\n");
  commitAll("[claude-code] docs: 新增模块台账 tools.md", "claude-code", "T-20261122-multi-ledger-base");
  const t2 = goodBranch();
  put("docs/ledger/tools.md", "# 工具台账\n\n| 编号 | 现象 | 状态 |\n| :--- | :--- | :--- |\n| **TL1** | 示例问题 | 已修 |\n\n## 临时措施\n\n| 编号 | 说明 | 状态 |\n| :--- | :--- | :--- |\n| **T88** | 工具过渡补丁 | 在用 |\n");
  commitAll("[claude-code] test: 覆盖 tools.md TL1 状态", "claude-code", t2);
  const r2 = pf(t2);
  expect("多台账守卫：覆盖 docs/ledger/tools.md 既有 TL1 状态 → 1", r2.code === 1 && checkLine(r2.out, 7, "FAIL") && r2.out.includes("TL1"), r2.out);

  const t3 = goodBranch();
  put("docs/ledger/tools.md", "# 工具台账\n\n| 编号 | 现象 | 状态 |\n| :--- | :--- | :--- |\n| **TL1** | 示例问题 | 开放（Minor） → **已修，待独立验收** |\n\n## 临时措施\n\n| 编号 | 说明 | 状态 |\n| :--- | :--- | :--- |\n| **T88** | 工具过渡补丁 | 在用 |\n");
  put("tools/_tmp_t88_probe.ts", "// TEMP(T88): 多台账临时措施验证\nexport const x = 1;\n");
  commitAll("[claude-code] test: tools.md 只追加且引用 T88", "claude-code", t3);
  const r3 = pf(t3);
  expect("多台账守卫：tools.md 只追加 + 引用 tools.md 登记的 TEMP(T88) → 0", r3.code === 0 && checkLine(r3.out, 4, "PASS") && checkLine(r3.out, 7, "PASS"), r3.out);
  G(["checkout", "-q", "develop"]);
  G(["reset", "-q", "--hard", "HEAD~1"]);
}

function case8(): void {
  console.log("\n[8] patch_census 双目录实跑");
  const t = goodBranch();
  const f = "compiler/src/verify/bounds_prover.ts";
  put(f, get(f) + "\n// R15 复验 补丁标记\n");
  commitAll("[claude-code] test: 增加一行带验收轮次标记的注释", "claude-code", t);
  const report = join(tmp, "pf.json");
  const r = pf(t, { census: true, extra: ["--json", report] });
  const m = /R=(\d+)\(\+1\)/.exec(r.out);
  expect("preflight 退出码 0，第 8 项 PASS", r.code === 0 && checkLine(r.out, 8, "PASS"), r.out);
  expect("输出 7 列实测，R 列为 +1（当前树减基准树，方向没传反），其余列非假 0", /S=\d+ F=\d+ T=\d+ R=\d+\(\+1\) W=\d+ K=\d+ G=\d+/.test(r.out) && m !== null && Number(m[1]) > 1 && /S=([1-9]\d*)/.test(r.out), r.out);
  const j = JSON.parse(readFileSync(report, "utf8")) as { census?: { total: ({ value: number; delta: number } | null)[] }; exitCode: number };
  expect("--json 报告含 patch_census 7 列实测（R 列 delta = 1）", j.exitCode === 0 && j.census?.total.length === 7 && j.census.total[3]?.delta === 1, JSON.stringify(j.census));
}

function case9(): void {
  console.log("\n[9] tickets 全仓实扫与 plan.md 偏差提示");
  // 有 .git 时扫真实仓库；纯导出目录（git archive）没有历史，改扫临时仓库 develop 基线（同样带着全部 106+ 张真实交接单）
  let realRoot = srcRoot!;
  if (!hasGit) { G(["reset", "-q", "--hard", "develop"]); G(["clean", "-fdq"]); G(["checkout", "-q", "develop"]); realRoot = repo; }
  const real = run(process.execPath, ["tools/tickets.ts", "status", "--active-only"], realRoot);
  expect("真实仓库全量扫描零异常，退出 0，有表头与汇总行", real.code === 0 && real.out.includes("任务 ID") && /共 \d+ 张交接单/.test(real.out) && !/Error|at .*\.ts:\d+/.test(real.out), real.out.slice(0, 800));
  const rj = run(process.execPath, ["tools/tickets.ts", "--json"], realRoot);
  let parsed: { tickets: { id: string; state: string }[] } | null = null;
  try { parsed = JSON.parse(rj.out) as { tickets: { id: string; state: string }[] }; } catch { /* 下面断言 */ }
  const states = new Set(parsed?.tickets.map((x) => x.state));
  expect("--json 输出可解析，状态都落在七类里", rj.code === 0 && parsed !== null && parsed.tickets.length > 100 && [...states].every((s) => ["待指派", "实施中", "待验收", "退回返工", "已验收待合入", "已验收/已关闭", "暂停"].includes(s)), rj.out.slice(0, 300));

  const t = goodBranch();
  const closed = (JSON.parse(run(process.execPath, ["tools/tickets.ts", "--json"], repo).out) as { tickets: { id: string; state: string }[] }).tickets.find((x) => x.state === "已验收/已关闭");
  expect("（前置）临时仓库里能找到一张已验收/已关闭的任务", closed !== undefined);
  const plan = (status: string): string => `# 批次\n\n## 2. 任务总表\n\n| 任务 ID | 目标 | 状态 | 分支 |\n| :-- | :-- | :-- | :-- |\n| ${closed!.id} | 测试 | ${status} | orch/${closed!.id} |\n`;
  put("docs/orchestrator/batches/B-20261121-pht/plan.md", plan("IMPLEMENTING"));
  commitAll("[claude-code] test: 状态滞后的 plan.md", "claude-code", t);
  const lag = run(process.execPath, ["tools/tickets.ts", "status"], repo);
  expect("状态滞后的 plan.md → 打印 [WARN] 点名任务，退出码仍为 0", lag.code === 0 && lag.out.includes("[WARN]") && lag.out.includes(closed!.id), lag.out.slice(-600));
  const r = pf(t);
  expect("preflight 同样只打印 [WARN]，不改变退出码（0）", r.code === 0 && r.out.includes("[WARN]") && r.out.includes(closed!.id), r.out);
  put("docs/orchestrator/batches/B-20261121-pht/plan.md", plan("已关闭"));
  commitAll("[claude-code] test: 修正 plan.md", "claude-code", t);
  const fine = run(process.execPath, ["tools/tickets.ts", "status"], repo);
  expect("plan.md 与权威来源一致 → 没有 [WARN]", fine.code === 0 && !fine.out.includes("[WARN]"), fine.out.slice(-600));
  // 回归（T-20261121-orchestrator-v1 发现）：只领先于基准、没有分叉的任务分支也算“未合入分支”（以前用 --no-contains，这种分支被漏掉，实施中误判成待指派）
  const open = goodBranch({ summary: "none" });
  const tj = JSON.parse(run(process.execPath, ["tools/tickets.ts", "--json"], repo).out) as { tickets: { id: string; state: string; branches: string[] }[] };
  const mine = tj.tickets.find((x) => x.id === open);
  expect("领先于基准的任务分支（带 Task 尾标的实施提交、交接单无汇总）→ 实施中并列出分支，不是待指派", mine?.state === "实施中" && mine.branches.includes("scn"), JSON.stringify(mine));
  // 回归（T-20261121-orchestrator-v1 验收返工 H03）：只比对任务总表；表头有“当前状态”列时只看该列。§4 问题台账等历史描述、任务标题里的状态词都不再误报
  const sc9 = goodBranch();
  const cid = sc9; // 本分支这一单：交接单有汇总、分支未合入 → 待验收
  const planScoped = (status: string): string => [
    "# 批次", "", "## 2. 任务总表", "", "<!-- ORCH:BEGIN:tasks -->", "| 任务 ID | 目标 | 当前状态 | 编排阶段 |", "| :-- | :-- | :-- | :-- |",
    "| " + cid + " | 标题里碰巧写着已验收待合入和暂停 | " + status + " | 编码与自检 |", "<!-- ORCH:END:tasks -->", "",
    "## 4. 问题台账索引", "", "| 编号 | 所属任务 | 一句话现象 | 备注 |", "| :-- | :-- | :-- | :-- |",
    "| P01 | " + cid + " | 阶段 IMPLEMENTING 里超时，随后退回返工，PREFLIGHT 重试 | 已验收待合入 |", "",
  ].join("\n");
  put("docs/orchestrator/batches/B-20261121-pht-scoped/plan.md", planScoped("待验收"));
  commitAll("[claude-code] test: 分节 plan.md（§4 有历史状态词）", "claude-code", sc9);
  const okScoped = run(process.execPath, ["tools/tickets.ts", "status"], repo);
  expect("只扫任务总表且只看状态列：§4 里的 IMPLEMENTING / 退回返工 / PREFLIGHT / 已验收待合入（表头没有状态列也不看）与任务总表标题里的“已验收待合入、暂停”都不引发 [WARN]", okScoped.code === 0 && !okScoped.out.includes("[WARN]"), okScoped.out.split("\n").filter((l) => l.includes("[WARN]")).join("\n"));
  put("docs/orchestrator/batches/B-20261121-pht-scoped/plan.md", planScoped("实施中"));
  commitAll("[claude-code] test: 总表状态滞后", "claude-code", sc9);
  const badScoped = run(process.execPath, ["tools/tickets.ts", "status"], repo);
  expect("（对照）任务总表状态列写错时仍然报 [WARN] 点名任务，退出码仍为 0", badScoped.code === 0 && badScoped.out.includes("[WARN]") && badScoped.out.includes(cid) && badScoped.out.includes("记录为“实施中”"), badScoped.out.split("\n").filter((l) => l.includes("[WARN]")).join("\n"));
  // 回归（T-20261122-orch-batch-scaffold-fix）：develop 上起草批次与交接单的规划提交（handoff + batch.json + plan.md 带 Task: 尾标）不算已合入实施提交
  G(["checkout", "-q", "develop"]);
  const tp = "T-20261122-pht-planonly";
  put("docs/handoff/" + tp + ".md", "# " + tp + "：仅规划\n\n- **来自 / 交给：** agy-acceptance → agy-code\n\n## 要做什么\n\n测试。\n");
  put("docs/orchestrator/batches/B-20261122-planonly/batch.json", "{\"batch_id\":\"B-20261122-planonly\"}\n");
  put("docs/orchestrator/batches/B-20261122-planonly/plan.md", "# 批次\n\n## 2. 任务总表\n\n| 任务 ID | 当前状态 |\n| :-- | :-- |\n| " + tp + " | 待指派 |\n");
  commitAll("[agy-acceptance] docs(orchestrator): 起草批次与交接单", "agy-acceptance", tp);
  const tjPlan = JSON.parse(run(process.execPath, ["tools/tickets.ts", "--json"], repo).out) as { tickets: { id: string; state: string }[]; planWarnings: string[] };
  const tpState = tjPlan.tickets.find((x) => x.id === tp)?.state;
  expect("develop 上仅含 handoff + batch.json + plan.md 的规划提交 → 待指派且零 planWarnings（不误判已验收/已关闭）", tpState === "待指派" && tjPlan.planWarnings.every((w) => !w.includes(tp)), tpState + " | " + tjPlan.planWarnings.join("; "));
}

/** H01～H03：验收报告 2026-11-21 要求补的回归断言 */
function case10(): void {
  console.log("\n[10] 返工回归（H01 未追踪文件、H02 中间提交泄漏、H03 尾标隔空行、返工汇总）");

  // H01：未追踪文件
  let t = goodBranch();
  put("compiler/node_modules/pht_ignored.txt", "x\n"); // 被 .gitignore 忽略的不算
  const ign = pf(t);
  expect("H01 被 .gitignore 忽略的未追踪文件不拦（退出码 0）", ign.code === 0, ign.out);
  put("compiler/src/untracked_helper.ts", "export const helper = 1;\n"); // 漏 git add
  const unt = pf(t);
  expect("H01 漏 git add 的新源文件 → 退出码 1，点名文件与“未追踪”", unt.code === 1 && unt.out.includes("未追踪") && unt.out.includes("compiler/src/untracked_helper.ts"), unt.out);
  const hk = run("bash", ["tools/githooks/pre-commit"], repo);
  expect("H01 pre-commit 钩子不受影响（只看暂存区，未暂存的未追踪文件不拦提交）", hk.code === 0, hk.out);

  // H02：中间提交引入密钥后又删掉
  t = goodBranch();
  const secretLine = "export const k = \"JENNY_LARK_" + "SECRET=abcdef0123456789\";\n";
  put("compiler/src/h02_leak.ts", secretLine);
  commitAll("[claude-code] test: 误提交密钥", "claude-code", t);
  const leakSha = G(["rev-parse", "HEAD"]).trim().slice(0, 8);
  G(["rm", "-q", "compiler/src/h02_leak.ts"]);
  commitAll("[claude-code] test: 删掉密钥", "claude-code", t);
  const net = G(["diff", "--name-only", "develop", "HEAD"]).split("\n").filter((x) => x.includes("h02_leak"));
  const leak = pf(t);
  expect("H02（前置）终态净 diff 里已没有这个文件", net.length === 0, net.join(","));
  expect("H02 中间提交引入、后面删掉的密钥 → 退出码 1，点名中间提交短 SHA", leak.code === 1 && checkLine(leak.out, 3, "FAIL") && leak.out.includes("中间提交 " + leakSha) && leak.out.includes("JENNY_LARK_SECRET 明文赋值"), leak.out);

  t = goodBranch();
  put(".orchestrator/state/x.json", "{}\n");
  G(["add", "-f", "--", ".orchestrator/state/x.json"]); // .gitignore 已忽略 .orchestrator/，强制入库模拟绕过
  commitAll("[claude-code] test: 误提交运行态", "claude-code", t);
  const orchSha = G(["rev-parse", "HEAD"]).trim().slice(0, 8);
  G(["rm", "-q", "-r", ".orchestrator"]);
  commitAll("[claude-code] test: 删掉运行态", "claude-code", t);
  const orch = pf(t);
  expect("H02 中间提交引入、后面删掉的 .orchestrator/ 路径 → 退出码 1，点名短 SHA 与路径", orch.code === 1 && orch.out.includes("中间提交 " + orchSha) && orch.out.includes(".orchestrator/state/x.json"), orch.out);

  t = goodBranch();
  put("compiler/src/h02_stays.ts", secretLine);
  commitAll("[claude-code] test: 密钥留在终态", "claude-code", t);
  const stay = pf(t);
  expect("H02 密钥留在终态时只报一次（终态扫描报过的，历史扫描不重复）", stay.code === 1 && !stay.out.includes("中间提交") && stay.out.includes("h02_stays.ts"), stay.out);

  // H03：尾标与 Co-Authored-By 之间隔空行
  trailerGap = true;
  t = goodBranch();
  put("docs/tests/pht_gap.md", "x\n");
  commitAll("[claude-code] test: 隔空行写法", "claude-code", t);
  const gap = pf(t);
  expect("H03 preflight 第 5 项放行隔空行的尾标写法（退出码 0）", gap.code === 0 && checkLine(gap.out, 5, "PASS"), gap.out);
  const hook = run("git", ["-c", "core.hooksPath=tools/githooks", "commit", "-q", "--allow-empty", "-m", "[claude-code] test: 钩子隔空行", "-m", "Agent: claude-code\nTask: " + t, "-m", "Co-Authored-By: Test <test@example.invalid>"], repo);
  expect("H03 commit-msg 钩子放行隔空行写法（真提交成功）", hook.code === 0, hook.out);
  // tickets：Task: 在空行之前的已合入提交要认得，不再漏扫
  G(["checkout", "-q", "develop"]);
  G(["merge", "-q", "--no-ff", "-m", "Merge branch scn", "scn"]);
  const tj = JSON.parse(run(process.execPath, ["tools/tickets.ts", "--json"], repo).out) as { tickets: { id: string; state: string; evidence: string[] }[] };
  const mine = tj.tickets.find((x) => x.id === t);
  expect("H03 tickets 识别隔空行尾标的已合入提交 → 已验收/已关闭（旧实现漏扫会判待验收）", mine?.state === "已验收/已关闭", JSON.stringify(mine));
  trailerGap = false;

  // 返工汇总（验收报告 §4 小意见）
  t = goodBranch();
  const hp = `docs/handoff/${t}.md`;
  put(hp, get(hp) + "\n## 返工（agy-acceptance，2026-11-21）\n\n按验收报告修。\n");
  commitAll("[agy-acceptance] docs: 退回返工", "agy-acceptance", t);
  const nore = pf(t);
  expect("返工节之后没有新汇总 → 第 2 项失败（退出码 1），提示补返工汇总", nore.code === 1 && checkLine(nore.out, 2, "FAIL") && nore.out.includes("完成情况汇总（返工）"), nore.out);
  put(hp, get(hp) + "\n## 完成情况汇总（返工）\n\n- **状态：** 🔎 自检通过，待独立验收\n");
  commitAll("[claude-code] docs: 返工汇总", "claude-code", t);
  const yes = pf(t);
  expect("补了“## 完成情况汇总（返工）”→ 放行（退出码 0）", yes.code === 0 && checkLine(yes.out, 2, "PASS"), yes.out);
  put(hp, get(hp) + "\n## 验收结论\n\n- **结论：** 通过\n");
  commitAll("[agy-acceptance] docs: 验收通过", "agy-acceptance", t);
  const pass = pf(t);
  expect("末尾是“通过”的验收结论不当作待返工（退出码 0）", pass.code === 0 && checkLine(pass.out, 2, "PASS"), pass.out);
}


const TSC_FIX = "修复：node compiler/node_modules/typescript/bin/tsc -p tools/tsconfig.json --noEmit";

/** 单 2b：tools 目录下 .ts 的类型检查守卫（preflight 第 1 项与 pre-commit 钩子）；需要 compiler/node_modules，没有时只验证“跳过不失败” */
function case11(): void {
  console.log("\n[11] tools 类型检查守卫（改动 / 暂存触及 tools/**/*.ts）");
  const nm = join(srcRoot!, "compiler/node_modules");
  const hasTsc = existsSync(join(nm, "typescript/bin/tsc"));
  if (hasTsc) {
    // 前面的用例（H01）在临时仓库里留过一个空的 compiler/node_modules 目录：换成指向真实依赖的软链（.gitignore 的 node_modules 同样忽略软链）
    rmSync(join(repo, "compiler/node_modules"), { recursive: true, force: true });
    symlinkSync(nm, join(repo, "compiler/node_modules"), "dir");
  }
  let t = goodBranch();
  put("tools/zz_typeerr.ts", "export const n: number = \"这是字符串\";\n");
  commitAll("[claude-code] test: tools 里引入类型错误", "claude-code", t);
  let r = pf(t);
  if (hasTsc) {
    expect("tools/**/*.ts 里有类型错误 → preflight 第 1 项失败（退出码 1），点名“tools 类型检查失败”与错误位置", r.code === 1 && checkLine(r.out, 1, "FAIL") && r.out.includes("tools 类型检查失败") && r.out.includes("zz_typeerr.ts"), r.out);
    expect("preflight 修复提示直接调 compiler/node_modules 的 tsc，不再要求 cd tools && npm run typecheck", r.out.includes(TSC_FIX) && !r.out.includes("npm run typecheck"), r.out);
    put("tools/zz_typeerr2.ts", "export const m: number = \"又一个\";\n");
    G(["add", "tools/zz_typeerr2.ts"]);
    const hk = run("bash", ["tools/githooks/pre-commit"], repo);
    expect("pre-commit 钩子：暂存区触及 tools/**/*.ts 且有类型错误 → 拒绝（退出码 1）", hk.code === 1 && hk.out.includes("tools 类型检查失败"), hk.out);
    expect("pre-commit 修复提示与 preflight 同一写法", hk.out.includes(TSC_FIX) && !hk.out.includes("npm run typecheck"), hk.out);
    G(["reset", "-q"]);
    rmSync(join(repo, "tools/zz_typeerr2.ts"));
    put("tools/zz_typeerr.ts", "export const n: number = 1;\n");
    commitAll("[claude-code] test: 修好类型错误", "claude-code", t);
    r = pf(t);
    expect("类型错误修好后 preflight 放行（退出码 0），输出“tools 类型检查通过”", r.code === 0 && r.out.includes("tools 类型检查通过"), r.out);
    t = goodBranch();
    put("tools/vscode-jenny/zz_ignored.ts", "export const n: number = \"插件目录不参与类型检查\";\n");
    commitAll("[claude-code] test: 只改 vscode-jenny", "claude-code", t);
    r = pf(t);
    expect("只改 tools/vscode-jenny/ 下的 .ts 不触发 tools 类型检查（退出码 0，输出里没有类型检查行）", r.code === 0 && !r.out.includes("tools 类型检查"), r.out);
  } else {
    expect("（没有 compiler/node_modules/typescript）tools 类型检查跳过且不算失败：退出码 0，给出提示", r.code === 0 && r.out.includes("跳过 tools 类型检查"), r.out);
  }
  t = goodBranch();
  put("docs/tests/pht_no_tools.md", "x\n");
  commitAll("[claude-code] test: 只改文档", "claude-code", t);
  r = pf(t);
  expect("没有触及 tools/**/*.ts 时不跑 tools 类型检查（输出里没有类型检查行）", r.code === 0 && !r.out.includes("tools 类型检查"), r.out);
}

// ---------------------------------------------------------------------------
// 12 formal：preflight 第 9 项、pre-commit formal 两条规则、tickets 识别 formal/（T-20261127-formal-a2-pipeline-gates）
// ---------------------------------------------------------------------------

/** tools/formal_check.ts 的测试桩：只模拟命令行契约（check --mode --json、退出码、[PASS] Xn 行），行为由 PHT_FC_KIND 控制，调用记录追加到 PHT_FC_LOG */
const FORMAL_STUB = [
  "// 测试桩（preflight_hooks_tickets_test case12）：模拟 tools/formal_check.ts 的命令行契约",
  'import { appendFileSync, writeFileSync } from "node:fs";',
  "const a = process.argv.slice(2);",
  "const at = (k: string): string | undefined => { const i = a.indexOf(k); return i < 0 ? undefined : a[i + 1]; };",
  'const mode = at("--mode") ?? "all";',
  'const json = at("--json");',
  'const kind = process.env["PHT_FC_KIND"] ?? "pass";',
  'const logf = process.env["PHT_FC_LOG"];',
  'if (logf !== undefined) appendFileSync(logf, JSON.stringify({ argv: a, cwd: process.cwd() }) + "\\n");',
  'const ids: Record<string, string[]> = { static: ["X1"], lean: ["X1", "X2", "X3", "X4", "X5"], tla: ["X6"], all: ["X1", "X2", "X3", "X4", "X5", "X6"] };',
  'const fail = kind === "fail";',
  'const checks = (ids[mode] ?? []).map((id, i) => ({ id, name: "桩 " + id, status: fail && i === 0 ? "fail" : "pass", lines: fail && i === 0 ? ["桩：故意失败的明细"] : [], durationMs: 1 }));',
  'for (const c of checks) { console.log("[" + c.status.toUpperCase() + "] " + c.id + " " + c.name); for (const l of c.lines) console.log("      " + l); }',
  "const code = fail ? 1 : 0;",
  'console.log(code === 0 ? "formal_check 结果：全部通过" : "formal_check 结果：退出码 1：桩失败");',
  'const report = { schemaVersion: 1, tool: "formal_check", command: "check", mode, root: process.cwd(), exitCode: code, ok: code === 0, envMissing: fail ? ["lake"] : [], backends: { lake: null, tlc: null }, checks, durationMs: 1 };',
  'if (json !== undefined && kind !== "noreport") writeFileSync(json, kind === "garbage" ? "{ 不是 JSON" : JSON.stringify(report));',
  "process.exitCode = code;",
  "",
].join("\n");

function case12(): void {
  console.log("\n[12] formal：preflight 第 9 项、pre-commit formal 规则、tickets 识别 formal/");

  // 12a 纯函数：分类、模式路由、钩子规则（进程内）
  const m = formalModeFor;
  const leanHits = ["formal/JennyCore/Types.lean", "formal/Main.lean", "formal/JennyCore.lean", "formal/lakefile.toml", "formal/lean-toolchain", "formal/lake-manifest.json", "formal/tools/audit_axioms.lean", "formal/tools/export.sh", "formal/Extra/New.lean", "formal/vectors/f1_predicates.json", "formal/vectors/gc_cycle_audit_cases.json"];
  const leanBad = leanHits.filter((f) => m([f]) !== "lean");
  expect("formalModeFor：Lean 源与 LEAN_VECTOR_EXPORTS 登记向量（含 f1_predicates.json 与 gc_cycle_audit_cases.json）归 lean", leanBad.length === 0, leanBad.join(", "));
  const tlaHits = ["formal/tla/M.tla", "formal/tla/M.cfg", "formal/tla/mutations.json", "formal/vectors/gc_rc_guard_traces.json", "formal/vectors/sub/f1_predicates.json"];
  const tlaBad = tlaHits.filter((f) => m([f]) !== "tla");
  expect("formalModeFor：formal/tla/ 非 .md 与未登记于 LEAN_VECTOR_EXPORTS 的向量（含 gc_rc_guard_traces.json 与子目录同名文件）归 tla", tlaBad.length === 0, tlaBad.join(", "));
  expect("formalModeFor：两边都命中 → all", m(["formal/tla/M.tla", "formal/Main.lean"]) === "all" && m(["formal/vectors/gc_x.json", "formal/vectors/f1_predicates.json"]) === "all" && m(["formal/vectors/gc_rc_guard_traces.json", "formal/vectors/gc_cycle_audit_cases.json"]) === "all" && m(["formal/tla/M.tla", "formal/vectors/f1_predicates.json"]) === "all");
  const noTrig = ["formal/README.md", "formal/docs/plan/formal_spec_verification_plan.md", "formal/docs/handoff/old.lean", "formal/.gitignore", "formal/tla/README.md", "docs/ledger/formal.md", "compiler/tools/formal_diff.gaps.json", "compiler/src/sema/predicates.ts"];
  const trigBad = noTrig.filter((f) => m([f]) !== "skip");
  expect("formalModeFor：formal/README.md、formal/docs/**、formal/.gitignore、formal/tla/*.md、docs/ledger/formal.md、formal_diff.gaps.json 不触发", trigBad.length === 0 && m([]) === "skip" && m(noTrig) === "skip", trigBad.join(", "));
  expect("FORMAL_LEAN_PATHS 含 formal/tools/ 与 formal/lake-manifest.json", FORMAL_LEAN_PATHS.includes("formal/tools/") && FORMAL_LEAN_PATHS.includes("formal/lake-manifest.json"));
  const cls = classifyFormalPaths(["formal/Main.lean", "formal/tla/M.tla", "formal/tla/README.md", "formal/vectors/f1_predicates.json", "formal/vectors/gc_cycle_audit_cases.json", "formal/vectors/gc_rc_guard_traces.json", "formal/README.md"]);
  expect("classifyFormalPaths：四组各归其位（gc_cycle_audit_cases 归 leanVec、gc_rc_guard_traces 归 tlaVec），文档不进任何组", JSON.stringify(cls) === JSON.stringify({ leanSrc: ["formal/Main.lean"], tlaSrc: ["formal/tla/M.tla"], leanVec: ["formal/vectors/f1_predicates.json", "formal/vectors/gc_cycle_audit_cases.json"], tlaVec: ["formal/vectors/gc_rc_guard_traces.json"] }), JSON.stringify(cls));
  const plan = formalPreCommitPlan;
  const p1 = plan(["formal/JennyCore/Types.lean"]);
  expect("钩子规则：暂存 Lean 源 → 跑 --mode static，不拦向量", p1.staticCheck && p1.handEditedVectors.length === 0, JSON.stringify(p1));
  const p2 = plan(["formal/vectors/f1_predicates.json", "formal/README.md", "compiler/tools/formal_diff.gaps.json"]);
  expect("钩子规则：只暂存向量（文档、豁免表不算生成源）→ 拒绝并点名向量，不跑 static", !p2.staticCheck && JSON.stringify(p2.handEditedVectors) === JSON.stringify(["formal/vectors/f1_predicates.json"]), JSON.stringify(p2));
  const p3 = plan(["formal/vectors/gc_trace.json"]);
  expect("钩子规则：只暂存 TLA 向量同样拒绝", JSON.stringify(p3.handEditedVectors) === JSON.stringify(["formal/vectors/gc_trace.json"]), JSON.stringify(p3));
  const p3b = plan(["formal/vectors/gc_cycle_audit_cases.json"]);
  expect("钩子规则：只暂存 gc_cycle_audit_cases.json 同样拒绝", !p3b.staticCheck && JSON.stringify(p3b.handEditedVectors) === JSON.stringify(["formal/vectors/gc_cycle_audit_cases.json"]), JSON.stringify(p3b));
  const p4 = plan(["formal/vectors/f1_predicates.json", "formal/JennyCore/Predicates.lean"]);
  const p4b = plan(["formal/vectors/gc_cycle_audit_cases.json", "formal/JennyCore/GcCycleAudit.lean"]);
  const p5 = plan(["formal/vectors/gc_trace.json", "formal/tla/M.tla"]);
  expect("钩子规则：向量与生成源同批暂存 → 放行向量（Lean 源仍跑 static；TLA 源不跑 static）", p4.staticCheck && p4.handEditedVectors.length === 0 && p4b.staticCheck && p4b.handEditedVectors.length === 0 && !p5.staticCheck && p5.handEditedVectors.length === 0, JSON.stringify([p4, p4b, p5]));
  const p6 = plan(["formal/README.md", "docs/ledger/formal.md", "compiler/tools/formal_diff.gaps.json"]);
  expect("钩子规则：只改 formal 文档与豁免表 → 不跑 static、不拦", !p6.staticCheck && p6.handEditedVectors.length === 0, JSON.stringify(p6));

  // 12b 桩：第 9 项零开销 SKIP、--mode 路由、报告字段、FC11（退出码非 0 / 报告缺失 / 报告不可解析）
  G(["reset", "-q", "--hard", "develop"]);
  G(["clean", "-fdq"]);
  G(["checkout", "-q", "-B", "fbase", "develop"]);
  put("tools/formal_check.ts", FORMAL_STUB);
  commitAll("[human] 测试桩 formal_check", null, null);
  G(["checkout", "-q", "-B", "scn", "develop"]); // 离开 fbase：goodBranch 会把当前分支 reset 到 develop
  const fcLog = join(tmp, "fc_calls.jsonl");
  const calls = (): { argv: string[]; cwd: string }[] => (existsSync(fcLog) ? readFileSync(fcLog, "utf8").split("\n").filter((l) => l !== "").map((l) => JSON.parse(l) as { argv: string[]; cwd: string }) : []);
  const report = join(tmp, "pf_formal.json");
  const readFormal = (): { formal?: PreflightFormalReport; checks: { id: number; status: string }[] } => JSON.parse(readFileSync(report, "utf8")) as { formal?: PreflightFormalReport; checks: { id: number; status: string }[] };
  const pfStub = (task: string, kind: string): Run => {
    rmSync(fcLog, { force: true });
    rmSync(report, { force: true });
    return pf(task, { base: "fbase", env: { PHT_FC_LOG: fcLog, PHT_FC_KIND: kind }, extra: ["--json", report] });
  };
  const modeOf = (c: { argv: string[] } | undefined): string | undefined => (c === undefined ? undefined : c.argv[c.argv.indexOf("--mode") + 1]);

  let t = goodBranch({ base: "fbase" });
  put("formal/README.md", get("formal/README.md") + "\n<!-- pht：纯文档改动 -->\n");
  put("docs/ledger/formal.md", get("docs/ledger/formal.md") + "\n- 2026-11-28：造错用例追加一行变更记录。\n");
  commitAll("[claude-code] test: 只改 formal 文档与 formal 台账", "claude-code", t);
  let r = pfStub(t, "pass");
  let j = readFormal();
  expect("T-P1 只改 formal/README.md、docs/ledger/formal.md → 第 9 项 SKIP（退出码 0），提示未触及触发路径", r.code === 0 && checkLine(r.out, 9, "SKIP") && r.out.includes("未触及 formal/ 触发路径（FORMAL_LEAN_PATHS / FORMAL_TLA_PATHS / FORMAL_VECTOR_PATHS）：跳过"), r.out);
  expect("T-P1 SKIP 时不起 formal_check 子进程（桩调用记录为空）", calls().length === 0, JSON.stringify(calls()));
  expect("T-P1 --json 报告 formal 为零开销 skip 摘要（exitCode null、durationMs 0），checks 含 id 9", JSON.stringify(j.formal) === JSON.stringify({ mode: "skip", status: "skip", triggeredBy: [], exitCode: null, checks: [], envMissing: [], durationMs: 0 }) && j.checks.some((c) => c.id === 9 && c.status === "skip"), JSON.stringify(j.formal));

  t = goodBranch({ base: "fbase" });
  put("formal/JennyCore/Types.lean", get("formal/JennyCore/Types.lean") + "\n-- pht：Lean 源改动\n");
  commitAll("[claude-code] test: 改 Lean 源", "claude-code", t);
  r = pfStub(t, "pass");
  j = readFormal();
  const c1 = calls();
  expect("Lean 源改动 → 第 9 项按 --mode lean 跑 formal_check 并通过（退出码 0），首行点名命中文件，附上各项行", r.code === 0 && checkLine(r.out, 9, "PASS") && r.out.includes("模式 --mode lean（命中：formal/JennyCore/Types.lean）") && r.out.includes("[PASS] X1") && r.out.includes("[PASS] X5"), r.out);
  expect("formal_check 恰好起 1 次：check --mode lean --json <临时文件>，cwd 为仓库根", c1.length === 1 && c1[0]!.argv[0] === "check" && modeOf(c1[0]) === "lean" && c1[0]!.argv.includes("--json") && resolve(c1[0]!.cwd) === resolve(repo), JSON.stringify(c1));
  expect("--json 报告 formal：mode lean、pass、exitCode 0、5 项检查、triggeredBy 点名文件", j.formal?.mode === "lean" && j.formal.status === "pass" && j.formal.exitCode === 0 && j.formal.checks.length === 5 && j.formal.checks.every((c) => c.status === "pass") && JSON.stringify(j.formal.triggeredBy) === JSON.stringify(["formal/JennyCore/Types.lean"]) && j.formal.envMissing.length === 0 && typeof j.formal.durationMs === "number", JSON.stringify(j.formal));
  r = pfStub(t, "fail");
  j = readFormal();
  expect("formal_check 退出码 1 → 第 9 项 FAIL，preflight 退出码 1，附上失败明细", r.code === 1 && checkLine(r.out, 9, "FAIL") && r.out.includes("[FAIL] X1") && r.out.includes("桩：故意失败的明细"), r.out);
  expect("失败时 --json 报告 formal：status fail、exitCode 1、envMissing 取自报告", j.formal?.status === "fail" && j.formal.exitCode === 1 && JSON.stringify(j.formal.envMissing) === JSON.stringify(["lake"]) && j.formal.checks[0]?.status === "fail", JSON.stringify(j.formal));
  r = pfStub(t, "noreport");
  j = readFormal();
  expect("FC11 formal_check 退出码 0 但没写 --json 报告 → 第 9 项 FAIL（退出码 1）", r.code === 1 && checkLine(r.out, 9, "FAIL") && r.out.includes("报告") && j.formal?.status === "fail", r.out);
  r = pfStub(t, "garbage");
  j = readFormal();
  expect("FC11 formal_check 报告不是合法 JSON → 第 9 项 FAIL（退出码 1）", r.code === 1 && checkLine(r.out, 9, "FAIL") && j.formal?.status === "fail", r.out);

  t = goodBranch({ base: "fbase" });
  put("formal/vectors/gc_pht_trace.json", "[]\n");
  commitAll("[claude-code] test: 新增 TLA gc_ 向量", "claude-code", t);
  r = pfStub(t, "pass");
  expect("只改未登记于 LEAN_VECTOR_EXPORTS 的 formal/vectors/gc_pht_trace.json → --mode tla", r.code === 0 && r.out.includes("模式 --mode tla（命中：formal/vectors/gc_pht_trace.json）") && modeOf(calls()[0]) === "tla" && readFormal().formal?.checks.length === 1, r.out);

  t = goodBranch({ base: "fbase" });
  put("formal/vectors/gc_cycle_audit_cases.json", "{}\n");
  commitAll("[claude-code] test: 只改 Lean 导出的 gc_cycle_audit_cases.json", "claude-code", t);
  r = pfStub(t, "pass");
  expect("只改 formal/vectors/gc_cycle_audit_cases.json → --mode lean（5 项含 X5）", r.code === 0 && r.out.includes("模式 --mode lean（命中：formal/vectors/gc_cycle_audit_cases.json）") && r.out.includes("[PASS] X5") && modeOf(calls()[0]) === "lean" && readFormal().formal?.checks.length === 5, r.out);

  t = goodBranch({ base: "fbase" });
  put("formal/tla/M.tla", "---- MODULE M ----\n====\n");
  put("formal/vectors/f1_predicates.json", get("formal/vectors/f1_predicates.json") + "\n");
  commitAll("[claude-code] test: TLA 源 + f1 向量", "claude-code", t);
  r = pfStub(t, "pass");
  expect("TLA 源 + f1_*.json 同改 → --mode all（6 项）", r.code === 0 && r.out.includes("模式 --mode all") && modeOf(calls()[0]) === "all" && readFormal().formal?.checks.length === 6, r.out);

  // 12c 真实 formal_check：没有 lake / TLC 的最小环境（T-P2）
  const hasReal = existsSync(join(srcRoot!, "tools/formal_check.ts"));
  expect("（前置）源码树里有 tools/formal_check.ts（真实命令行）", hasReal);
  const bin = join(tmp, "bin_min");
  const home = join(tmp, "home_min");
  mkdirSync(bin, { recursive: true });
  mkdirSync(home, { recursive: true });
  for (const b of ["git", "sh"]) {
    const w = spawnSync("sh", ["-c", "command -v " + b], { encoding: "utf8" }).stdout.trim();
    if (w !== "" && !existsSync(join(bin, b))) symlinkSync(w, join(bin, b));
  }
  const minEnv = { env: { PATH: bin, HOME: home }, unset: ["TLC_BIN", "TLA2TOOLS_JAR", "JAVA_HOME"] };
  t = goodBranch();
  put("formal/JennyCore/Types.lean", get("formal/JennyCore/Types.lean") + "\n-- pht：Lean 源改动\n");
  commitAll("[claude-code] test: 改 Lean 源（无 lake）", "claude-code", t);
  r = pf(t, minEnv);
  expect("T-P2 无 lake 环境改 .lean → 第 9 项 FAIL（退出码 1），输出含 --mode lean 与 lake 配置说明", r.code === 1 && checkLine(r.out, 9, "FAIL") && r.out.includes("--mode lean") && r.out.includes("已查 PATH 与 ~/.elan/bin"), r.out);
  t = goodBranch();
  put("formal/tla/M.tla", "---- MODULE M ----\n====\n");
  commitAll("[claude-code] test: 改 TLA 源（无 TLC）", "claude-code", t);
  r = pf(t, minEnv);
  expect("T-P2 无 TLC 环境改 formal/tla/M.tla → 第 9 项 FAIL，输出含 --mode tla、TLC_BIN、TLA2TOOLS_JAR", r.code === 1 && checkLine(r.out, 9, "FAIL") && r.out.includes("--mode tla") && r.out.includes("TLC_BIN") && r.out.includes("TLA2TOOLS_JAR"), r.out);
  put("formal/Main.lean", get("formal/Main.lean") + "\n-- pht：两边都改\n");
  commitAll("[claude-code] test: 再改 Lean 源", "claude-code", t);
  r = pf(t, minEnv);
  expect("T-P2 两边都改 → --mode all，FAIL", r.code === 1 && checkLine(r.out, 9, "FAIL") && r.out.includes("--mode all"), r.out);

  // 12d 钩子真提交（T-P3）：core.hooksPath 指向仓库内壳脚本
  G(["reset", "-q", "--hard", "develop"]);
  G(["clean", "-fdq"]);
  G(["checkout", "-q", "-B", "hook12", "develop"]);
  const msg = "[claude-code] x\n\nAgent: claude-code\nTask: T-20261121-pht-x";
  put("formal/JennyCore/ZzSorry.lean", "theorem zzSorry : 1 = 1 := by\n  sorry\n");
  G(["add", "formal/JennyCore/ZzSorry.lean"]);
  let before = G(["rev-parse", "HEAD"]);
  let h = hookCommit(msg, { JENNY_HUMAN_COMMIT: "1" });
  expect("T-P3 暂存含 sorry 的 .lean → pre-commit 拒绝，点名 formal_check --mode static 失败（X1）与文件", h.code !== 0 && h.out.includes("formal_check --mode static 失败（X1）") && h.out.includes("ZzSorry.lean"), h.out);
  expect("T-P3 被拒后没有产生新提交", G(["rev-parse", "HEAD"]) === before);
  G(["reset", "-q", "--hard", "develop"]);
  G(["clean", "-fdq"]);
  put("formal/vectors/f1_predicates.json", get("formal/vectors/f1_predicates.json") + "\n");
  G(["add", "formal/vectors/f1_predicates.json"]);
  h = hookCommit(msg, { JENNY_HUMAN_COMMIT: "1" });
  expect("T-P3 只暂存手改的 f1_predicates.json → 拒绝，提示 formal_diff.gaps.json 与 sync", h.code !== 0 && h.out.includes("派生向量禁止直接手改") && h.out.includes("formal/vectors/f1_predicates.json") && h.out.includes("compiler/tools/formal_diff.gaps.json") && h.out.includes("node tools/formal_check.ts sync"), h.out);
  expect("T-P3 被拒后没有产生新提交（向量）", G(["rev-parse", "HEAD"]) === before);
  G(["reset", "-q", "--hard", "develop"]);
  put("formal/vectors/gc_cycle_audit_cases.json", "{}\n");
  G(["add", "formal/vectors/gc_cycle_audit_cases.json"]);
  h = hookCommit(msg, { JENNY_HUMAN_COMMIT: "1" });
  expect("T-P3 只暂存手改的 gc_cycle_audit_cases.json → 拒绝", h.code !== 0 && h.out.includes("派生向量禁止直接手改") && h.out.includes("formal/vectors/gc_cycle_audit_cases.json"), h.out);
  expect("T-P3 被拒后没有产生新提交（gc_cycle_audit_cases.json）", G(["rev-parse", "HEAD"]) === before);
  put("formal/Main.lean", get("formal/Main.lean") + "\n-- pht：与 gc_cycle_audit_cases 同批暂存\n");
  G(["add", "formal/Main.lean"]);
  h = hookCommit(msg, { JENNY_HUMAN_COMMIT: "1" });
  expect("T-P3 gc_cycle_audit_cases.json 与 Lean 源同批暂存 → 放行（真提交成功）", h.code === 0 && G(["rev-parse", "HEAD"]) !== before, h.out);
  G(["reset", "-q", "--hard", "develop"]);
  before = G(["rev-parse", "HEAD"]);
  put("formal/Main.lean", get("formal/Main.lean") + "\n-- pht：钩子放行的干净改动\n");
  G(["add", "formal/Main.lean"]);
  h = hookCommit(msg, { JENNY_HUMAN_COMMIT: "1" });
  expect("T-P3 暂存干净的 .lean 改动 → 放行（真提交成功）", h.code === 0 && G(["rev-parse", "HEAD"]) !== before, h.out);
  G(["reset", "-q", "--hard", "develop"]);

  // 12e tickets：isImplCommit 识别 formal/ 实施提交（T-P4）
  t = goodBranch({ summary: "none" });
  const sha = G(["rev-parse", "HEAD"]).trim();
  const hp = "docs/handoff/" + t + ".md";
  expect("T-P4 交接单 + formal/JennyCore 改动 → 算实施产出", isImplCommit(repo, sha, [hp, "formal/JennyCore/Types.lean"], t));
  expect("T-P4 交接单 + formal/tla 改动 → 算实施产出", isImplCommit(repo, sha, [hp, "formal/tla/M.tla"], t));
  expect("T-P4 交接单 + formal/docs/ 改动 → 不算", !isImplCommit(repo, sha, [hp, "formal/docs/plan/formal_spec_verification_plan.md"], t));
  expect("T-P4 交接单 + formal/README.md 改动 → 不算", !isImplCommit(repo, sha, [hp, "formal/README.md"], t));
  G(["reset", "-q", "--hard", "develop"]);
}

function case13(): void {
  console.log("\n[13] 继承的 GIT_CONFIG_* 不漏进临时迷你仓库（编排器验收子进程注入 core.hooksPath 时本测试照常可跑）");
  // 造一个“一律拒绝”的钩子目录，用 GIT_CONFIG_COUNT/KEY_0/VALUE_0 注入（与编排器 acceptHookEnv 同形），子进程只跑 0 组（不再递归）
  const hooks = join(tmp, "reject_all_hooks");
  mkdirSync(hooks, { recursive: true });
  for (const h of ["pre-commit", "commit-msg"]) {
    writeFileSync(join(hooks, h), "#!/bin/sh\necho '[pht13] 注入的钩子被调用了' >&2\nexit 1\n");
    spawnSync("chmod", ["+x", join(hooks, h)]);
  }
  const r = run(process.execPath, [join(srcRoot!, "tools/tests/preflight_hooks_tickets_test.ts")], srcRoot!, {
    GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "core.hooksPath", GIT_CONFIG_VALUE_0: hooks, JENNY_PHT_ONLY: "0",
  }, ["JENNY_PHT_KEEP"]);
  expect("注入 GIT_CONFIG_* 指向一律拒绝的钩子时，子进程 0 组照常全绿（准备阶段的无钩子提交不受影响）",
    r.code === 0 && r.out.includes("全部通过") && !r.out.includes("[pht13]"), r.out);
}

// ---------------------------------------------------------------------------
// 14 归档只读守卫（T-20261202-spec-archive-v02，SC-Q1=A）
// ---------------------------------------------------------------------------

function case14(): void {
  console.log("\n[14] 归档只读守卫：已入库文件禁改删移出；仅 docs(archive) 向新子目录新增 / 迁入");
  const OLD = "docs/design/archive/pht-old/a.md";
  const NEW = "docs/design/archive/pht-new/b.md";
  const SRC = "docs/pht_movable.md";
  // 底座分支：归档里已有一个入库文件，归档外有一个可迁入的文件
  G(["reset", "-q", "--hard", "develop"]);
  G(["clean", "-fdq"]);
  G(["checkout", "-q", "-B", "arch-base", "develop"]);
  put(OLD, "# 旧归档\n\n原文一。\n原文二。\n原文三。\n");
  put(SRC, "# 可迁入\n\n甲。\n乙。\n丙。\n");
  G(["add", "-f", "--", OLD, SRC]);
  commitAll("[human] arch base", null, null);
  G(["checkout", "-q", "develop"]); // goodBranch 会先 reset --hard 当前分支，别停在底座分支上

  const pfCase = (name: string, subject: string, mutate: () => void, ok: boolean, needle: string): void => {
    const t = goodBranch({ base: "arch-base" });
    mutate();
    commitAll(subject, "claude-code", t);
    const r = pf(t, { base: "arch-base" });
    expect(`preflight：${name}`, ok ? checkLine(r.out, 3, "PASS") : r.code === 1 && checkLine(r.out, 3, "FAIL") && r.out.includes(needle), r.out);
  };
  const PLAIN = "[claude-code] test: 普通提交";
  const ARCH = "[claude-code] docs(archive): 归档";
  const addNew = (): void => { put(NEW, "x\n"); G(["add", "-f", "--", NEW]); };
  const moveIn = (): void => { mkdirSync(join(repo, dirname(NEW)), { recursive: true }); G(["mv", SRC, NEW]); };
  const modOld = (): void => put(OLD, get(OLD) + "改\n");
  const delOld = (): void => { G(["rm", "-q", "--", OLD]); };
  const moveOut = (): void => { G(["mv", OLD, "docs/pht_moved_out.md"]); };
  const addIntoOld = (): void => { const p = "docs/design/archive/pht-old/c.md"; put(p, "x\n"); G(["add", "-f", "--", p]); };

  pfCase("普通提交向新归档子目录新增 → 拒", PLAIN, addNew, false, NEW);
  pfCase("普通提交把文件迁入归档 → 拒", PLAIN, moveIn, false, NEW);
  pfCase("docs(archive) 向新子目录新增 → 放行", ARCH, addNew, true, "");
  pfCase("docs(archive) 从外部 git mv 迁入新子目录 → 放行", ARCH, moveIn, true, "");
  for (const [who, subject] of [["普通提交", PLAIN], ["docs(archive)", ARCH]] as const) {
    pfCase(`${who}修改归档已入库文件 → 拒`, subject, modOld, false, OLD);
    pfCase(`${who}删除归档已入库文件 → 拒`, subject, delOld, false, OLD);
    pfCase(`${who}把归档文件改名移出 → 拒`, subject, moveOut, false, OLD);
    pfCase(`${who}向已存在的归档子目录追加文件 → 拒`, subject, addIntoOld, false, "pht-old/c.md");
  }
  {
    // 同一分支里：先 docs(archive) 新增，后一个提交又改它 —— 逐提交扫描必须拦下（净 diff 看只是新增）
    const t = goodBranch({ base: "arch-base" });
    addNew();
    commitAll(ARCH, "claude-code", t);
    put(NEW, "改过\n");
    commitAll(ARCH, "claude-code", t);
    const r = pf(t, { base: "arch-base" });
    expect("preflight：分支内归档文件入库后又被改 → 拒", r.code === 1 && checkLine(r.out, 3, "FAIL") && r.out.includes(NEW), r.out);
  }

  // 钩子（真提交）
  const msg = (s: string): string => s + "\n\nAgent: claude-code\nTask: T-20261121-pht-arch";
  const hookCase = (name: string, subject: string, mutate: () => void, ok: boolean, env: Record<string, string> = {}): void => {
    G(["reset", "-q", "--hard"]);
    G(["clean", "-fdq"]);
    G(["checkout", "-q", "-B", "hook14", "arch-base"]);
    mutate();
    G(["add", "-A", "-f", "--", "docs"]);
    const h = hookCommit(msg(subject), env);
    expect(`钩子：${name}`, ok ? h.code === 0 : h.code === 1 && h.out.includes("docs/design/archive/"), h.out);
  };
  hookCase("普通提交向新子目录新增 → 拒", PLAIN, addNew, false);
  hookCase("人工提交（JENNY_HUMAN_COMMIT）普通主题新增 → 仍拒", "改点东西", addNew, false, { JENNY_HUMAN_COMMIT: "1" });
  hookCase("docs(archive) 向新子目录新增 → 放行", ARCH, addNew, true);
  hookCase("docs(archive) 迁入新子目录 → 放行", ARCH, moveIn, true);
  hookCase("docs(archive) 修改归档已入库文件 → 拒", ARCH, modOld, false);
  hookCase("docs(archive) 删除归档已入库文件 → 拒", ARCH, delOld, false);
  hookCase("docs(archive) 把归档文件移出 → 拒", ARCH, moveOut, false);
  hookCase("docs(archive) 向已存在归档子目录追加 → 拒", ARCH, addIntoOld, false);
  G(["reset", "-q", "--hard"]);
  G(["clean", "-fdq"]);

  // docs_links --move --into-archive
  G(["checkout", "-q", "-B", "links14", "arch-base"]);
  put("docs/pht_ref.md", "见 [甲](./pht_movable.md#甲)。\n");
  put("docs/design/archive/pht-old/ref.md", "见 [甲](../../../pht_movable.md)。\n");
  G(["add", "-f", "--", "docs/pht_ref.md", "docs/design/archive/pht-old/ref.md"]);
  commitAll("[human] links base", null, null);
  const links = (...a: string[]): Run => run(process.execPath, ["compiler/tools/docs_links.ts", ...a], repo);
  const refuse = (name: string, ...a: string[]): void => {
    const r = links(...a);
    expect(`docs_links：${name} → 退出码 2，工作树不动`, r.code === 2 && G(["status", "--porcelain"]).trim() === "", r.out);
  };
  refuse("不带 --into-archive 移入归档", "--move", SRC, NEW);
  refuse("--into-archive 目标不在归档下", "--move", "--into-archive", SRC, "docs/pht_other.md");
  refuse("--into-archive 目标是已入库的归档子目录", "--move", "--into-archive", SRC, "docs/design/archive/pht-old/z.md");
  refuse("--into-archive 把归档文件当源", "--move", "--into-archive", OLD, NEW);
  const frozenBefore = get("docs/design/archive/pht-old/ref.md");
  const r1 = links("--move", "--into-archive", SRC, "docs/design/archive/pht-new/pht_movable.md");
  expect("docs_links：--into-archive 迁入成功并改写归档外引用（保留锚点）", r1.code === 0 && get("docs/pht_ref.md").includes("](./design/archive/pht-new/pht_movable.md#甲)"), r1.out + get("docs/pht_ref.md"));
  expect("docs_links：归档内已入库文件零修改", get("docs/design/archive/pht-old/ref.md") === frozenBefore, get("docs/design/archive/pht-old/ref.md"));
  // 第二次迁入同一新子目录：上一次迁入、尚未提交的归档文件里指向本文件的链接要跟着改
  put("docs/pht_second.md", "见 [甲](./design/archive/pht-new/pht_movable.md)。\n");
  G(["add", "-A"]);
  commitAll("[human] second base placeholder", null, null);
  G(["reset", "-q", "--soft", "HEAD~1"]);
  put("docs/design/archive/pht-new/sib.md", "见 [二](../../../pht_second.md)。\n");
  const r2 = links("--move", "--into-archive", "docs/pht_second.md", "docs/design/archive/pht-new/pht_second.md");
  expect("docs_links：同一新子目录可连续迁入，未入库的归档文件链接随之改写", r2.code === 0 && get("docs/design/archive/pht-new/sib.md").includes("](./pht_second.md)"), r2.out + get("docs/design/archive/pht-new/sib.md"));
  G(["reset", "-q", "--hard"]);
  G(["clean", "-fdq"]);
}

// ---------------------------------------------------------------------------

const ONLY = (process.env["JENNY_PHT_ONLY"] ?? "").split(",").map((x) => x.trim()).filter((x) => x !== "");
const want = (id: string): boolean => ONLY.length === 0 || ONLY.includes(id);

try {
  const t0 = Date.now();
  console.log(`临时迷你仓库：${repo}`);
  setup();
  if (want("u")) unitTests();
  if (want("0")) case0();
  if (want("1")) case1();
  if (want("2")) case2();
  if (want("3")) case3();
  if (want("4")) case4();
  if (want("5")) case5();
  if (want("6")) case6();
  if (want("7")) case7();
  if (want("8")) case8();
  if (want("9")) case9();
  if (want("10")) case10();
  if (want("11")) case11();
  if (want("12")) case12();
  if (want("13")) case13();
  if (want("14")) case14();
  console.log(`\n${failures.length === 0 ? "全部通过" : "有失败"}：通过 ${passed} 条断言，失败 ${failures.length} 条，耗时 ${((Date.now() - t0) / 1000).toFixed(0)} 秒`);
  for (const f of failures) console.log("  FAIL " + f);
  process.exitCode = failures.length === 0 ? 0 : 1;
} finally {
  if (process.env["JENNY_PHT_KEEP"] === "1") console.log("保留临时目录：" + tmp);
  else rmSync(tmp, { recursive: true, force: true });
}
