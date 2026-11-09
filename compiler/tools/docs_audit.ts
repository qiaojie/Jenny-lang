// ============================================================================
// docs_audit —— 工程文档体检，只读
//
// 依据：docs/rules/archive_sop.md §5。不进回归门禁，由人判断处置。
//
// 运行：node compiler/tools/docs_audit.ts        核心文档体积和链接、待归档计划、
//                                                未闭环的交接文档、提交标记
//       node compiler/tools/docs_audit.ts --all  另外列出全仓失效链接
// 退出码：AGENTS.md、MEMORY.md 超限，或 AGENTS.md、MEMORY.md、docs/rules/、docs/handoff/ 有失效
//         链接时为 1；未知参数为 2；其余只提示。
// ============================================================================

import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const LIMITS = { agents: 8 * 1024, memory: 40 * 1024, memoryStatus: 8 * 1024 };
const SKIP_DIRS = new Set(["node_modules", ".git", "public", ".jenny-cache"]);
const FROZEN = join(repo, "docs", "design", "archive");

const args = process.argv.slice(2);
for (const a of args) {
  if (a !== "--all") {
    console.error(`未知参数：${a}\n用法：node compiler/tools/docs_audit.ts [--all]`);
    process.exit(2);
  }
}

function markdownFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const p = join(dir, name);
    if (p === FROZEN) continue;
    if (statSync(p).isDirectory()) out.push(...markdownFiles(p));
    else if (name.endsWith(".md")) out.push(p);
  }
  return out;
}

/** 交接文档只能追加，是历史快照：它引用的源码路径（`compiler/`）会随重构改名或删除，不算失效；指向 `docs/` 的链接照查（用户 2026-11-09 裁定，台账 D7） */
const HANDOFF_DIR = join(repo, "docs", "handoff");
const SOURCE_DIR = join(repo, "compiler");

function brokenLinks(file: string): string[] {
  const out: string[] = [];
  const isHandoff = file.startsWith(HANDOFF_DIR + "/") || file.startsWith(HANDOFF_DIR + "\\");
  // 代码围栏和行内代码里的 `](…)` 不是链接（如 `h[0](v)`、`a[i](x)` 这类写法），先剔掉；链接文字本身带反引号时
  // （`[`x.ts`](../x.ts)`）剔掉后仍剩 `](../x.ts)`，照常检查（台账 D7）
  const text = readFileSync(file, "utf8").replace(/^```[^\n]*\n[\s\S]*?^```/gm, "").replace(/`[^`\n]*`/g, "``");
  for (const m of text.matchAll(/\]\(([^)\s]+)\)/g)) {
    const url = m[1] ?? "";
    if (/^[a-z]+:/.test(url) || url.startsWith("#")) continue;
    const path = url.split("#")[0] ?? "";
    if (path === "") continue;
    const target = resolve(dirname(file), path);
    if (isHandoff && (target === SOURCE_DIR || target.startsWith(SOURCE_DIR + "/") || target.startsWith(SOURCE_DIR + "\\"))) continue;
    if (!existsSync(target)) out.push(url);
  }
  return out;
}

function kb(n: number): string {
  return `${(n / 1024).toFixed(1)} KB`;
}

let failed = false;
function check(ok: boolean, line: string): void {
  console.log(`${ok ? "✅" : "❌"} ${line}`);
  if (!ok) failed = true;
}

// ---- 体积 ------------------------------------------------------------------
console.log("## 体积\n");
const agents = readFileSync(join(repo, "AGENTS.md"));
check(agents.length <= LIMITS.agents, `AGENTS.md ${kb(agents.length)}（上限 ${kb(LIMITS.agents)}）`);
const memory = readFileSync(join(repo, "MEMORY.md"));
check(memory.length <= LIMITS.memory, `MEMORY.md ${kb(memory.length)}（上限 ${kb(LIMITS.memory)}）`);
const status = /^## 1\. [^\n]*\n([\s\S]*?)^## 2\. /m.exec(memory.toString("utf8"))?.[1] ?? "";
const statusBytes = Buffer.byteLength(status);
check(statusBytes <= LIMITS.memoryStatus, `MEMORY.md §1 ${kb(statusBytes)}（上限 ${kb(LIMITS.memoryStatus)}）`);

// ---- 核心链接 --------------------------------------------------------------
console.log("\n## 核心文档链接\n");
const handoffRoot = join(repo, "docs", "handoff");
const core = [
  join(repo, "AGENTS.md"),
  join(repo, "MEMORY.md"),
  ...markdownFiles(join(repo, "docs", "rules")),
  ...(existsSync(handoffRoot) ? markdownFiles(handoffRoot) : []),
];
let coreBroken = 0;
for (const f of core) {
  for (const url of brokenLinks(f)) {
    coreBroken += 1;
    console.log(`  ${relative(repo, f)}：${url}`);
  }
}
check(coreBroken === 0, `失效链接 ${coreBroken} 个（${core.length} 个文件）`);

// ---- 待归档计划 ------------------------------------------------------------
console.log("\n## 可能待归档的计划（只提示，归档条件见 archive_sop.md §2）\n");
const planDir = join(repo, "docs", "plan");
let candidates = 0;
for (const name of readdirSync(planDir).sort()) {
  if (!name.endsWith(".md")) continue;
  const statusLine = readFileSync(join(planDir, name), "utf8").split("\n").find((l) => l.includes("状态")) ?? "";
  if (!/🚧|进行中/.test(statusLine) && /已验收|已完成|已全部落地|已准出/.test(statusLine)) {
    candidates += 1;
    console.log(`  ${name}：${statusLine.replace(/^>\s*/, "").slice(0, 60)}`);
  }
}
if (candidates === 0) console.log("  无");

// ---- 交接文档 --------------------------------------------------------------
console.log("\n## 未闭环的交接文档（缺完成情况汇总）\n");
const handoffDir = join(repo, "docs", "handoff");
let openTasks = 0;
if (existsSync(handoffDir)) {
  for (const n of readdirSync(handoffDir).sort()) {
    if (!n.endsWith(".md")) continue;
    const text = readFileSync(join(handoffDir, n), "utf8");
    if (/^## 完成情况汇总/m.test(text)) continue;
    openTasks += 1;
    const days = (Date.now() - statSync(join(handoffDir, n)).mtimeMs) / 86_400_000;
    console.log(`  ${n}（${days.toFixed(1)} 天前修改）`);
  }
}
if (openTasks === 0) console.log("  无");

// ---- 提交标记 --------------------------------------------------------------
console.log("\n## 提交标记（只查首个带标记的提交之后）\n");
const log = spawnSync(
  "git",
  ["log", "-200", "--format=%h%x09%(trailers:key=Agent,valueonly,separator=)%x09%(trailers:key=Task,valueonly,separator=)%x09%s"],
  { cwd: repo, encoding: "utf8" },
);
const rows = (log.stdout ?? "").trim().split("\n").map((l) => l.split("\t"));
const firstMarked = rows.map((r) => (r[1] ?? "") !== "").lastIndexOf(true);
const unmarked = rows.slice(0, firstMarked + 1).filter((r) => (r[1] ?? "") === "" || ((r[1] ?? "") !== "human" && (r[2] ?? "") === ""));
for (const r of unmarked) console.log(`  ${r[0]} ${(r[3] ?? "").slice(0, 60)}`);
console.log(firstMarked < 0 ? "  还没有带标记的提交" : `  缺标记 ${unmarked.length} 个（已检查 ${firstMarked + 1} 个）`);

// ---- 全仓链接 --------------------------------------------------------------
if (args.includes("--all")) {
  console.log("\n## 全仓失效链接（不含 docs/design/archive）\n");
  let total = 0;
  for (const f of markdownFiles(repo)) {
    const bad = brokenLinks(f);
    if (bad.length === 0) continue;
    total += bad.length;
    console.log(`  ${relative(repo, f)}：${bad.length} 个，如 ${bad[0] ?? ""}`);
  }
  console.log(`\n  共 ${total} 个`);
}

process.exit(failed ? 1 : 0);
