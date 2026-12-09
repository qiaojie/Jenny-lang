// ============================================================================
// Std-Found-4 独立验收留出探针（claude-acceptance，2026-12-10）
// 用法：node docs/tests/2026-12-09_std_found_4_frozen_jni_orch_acceptance_probes/frozen_holdout_probes.ts
// 夹具辅助函数照抄自 tools/tests/orch_std_frozen_jni_test.ts（第 1–487 行，仅改相对导入路径与 REPO_ROOT），
// 探针 H01–H09 为验收线独立构造；输出每条 PASS/FAIL 与“期望”说明。
// ============================================================================

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { git } from "../../../tools/lib/git_exec.ts";
import {
  STD_DESIGN_CONTEXT_FILE,
  STD_FROZEN_CONTEXT_FILE,
  checkStdFactoryTaskScope,
  checkStdFrozenChange,
  readStdDesignContext,
  readStdFrozenContext,
  renderStdFrozenWriteRules,
  writeStdDesignContext,
  writeStdFrozenContext,
} from "../../../tools/orchestrator/accept_rules.ts";
import {
  normalizeJnForDisk,
  runPackedModuleCodingLoop,
  type SessionFactoryFn,
} from "../../../tools/orchestrator/compiler_loop.ts";
import { parseCoderReply, stripJennyTestPreserveLines } from "../../../tools/orchestrator/context_packer.ts";
import { computeStdAcceptanceFacts, runStdPreflightGate, type GateEnv } from "../../../tools/orchestrator/gates.ts";
import { promptStdAccepting } from "../../../tools/orchestrator/prompts.ts";
import type { ChatMessage, ChatTurnResult, PackedCoderSession } from "../../../tools/orchestrator/runner_chat.ts";
import {
  applyDecision,
  createContext,
  decideTask,
  normalizeOptionNextStage,
  runBatch,
  stepTask,
} from "../../../tools/orchestrator/state_machine.ts";
import { stdRunDir } from "../../../tools/orchestrator/std_telemetry.ts";
import { validateBatchDir, validateBatchWarnings } from "../../../tools/orchestrator/store.ts";
import {
  BLUEPRINT_MODES,
  WORK_BRANCH_RE,
  effectiveBlueprintMode,
  effectiveDefaults,
  validateBatchSpec,
  type AgentReceipt,
  type BatchSpec,
  type Notifier,
  type RunAgentOpts,
  type RunAgentResult,
  type WorkerRunner,
} from "../../../tools/orchestrator/types.ts";

// 进程级 git 环境隔离（与 orchestrator_std_factory_test.ts 同口径）：
// 防止编排器给验收子进程注入的 GIT_CONFIG_* 覆盖夹具仓库自己的 core.hooksPath
for (const k of Object.keys(process.env)) {
  if (/^GIT_CONFIG_(COUNT|PARAMETERS|KEY_\d+|VALUE_\d+)$/.test(k)) delete process.env[k];
}

const REPO_ROOT = resolve(import.meta.dirname, "../../..");
const REAL_JENNY_TS = join(REPO_ROOT, "compiler", "src", "jenny.ts");
const REAL_PREFLIGHT_TS = join(REPO_ROOT, "tools", "preflight.ts");
const REAL_ORCH_TS = join(REPO_ROOT, "tools", "orchestrator.ts");

let passed = 0;
let failed = 0;
const tmpRoots: string[] = [];

function trackTmp(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tmpRoots.push(dir);
  return dir;
}

async function check(name: string, fn: () => void | Promise<void>): Promise<void> {
  try {
    await fn();
    passed += 1;
    console.log("  ok    " + name);
  } catch (err) {
    failed += 1;
    console.error("  FAIL  " + name);
    console.error("        " + (err instanceof Error ? (err.stack ?? err.message) : String(err)));
  }
}

function writeText(absPath: string, content: string): void {
  mkdirSync(dirname(absPath), { recursive: true });
  writeFileSync(absPath, content, "utf8");
}

function mustGit(cwd: string, args: string[], envExtra?: Record<string, string>): string {
  const r = spawnSync("git", args, {
    cwd,
    encoding: "utf8",
    windowsHide: true,
    env: envExtra === undefined ? process.env : { ...process.env, ...envExtra },
  });
  if (r.status !== 0) {
    throw new Error(`git ${args.join(" ")} 失败（exit=${r.status}）:\nstdout=${r.stdout}\nstderr=${r.stderr}`);
  }
  return r.stdout;
}

const VALID_CMP_JNI = [
  "# std.cmp frozen blueprint",
  "",
  "```jenny_decl",
  "module std_fixture.cmp",
  "",
  "pub fn max_i64(a: i64, b: i64) -> i64",
  "```",
  "",
  "```jenny_test",
  "test \"max_i64_basic\" {",
  "    assert(max_i64(3, 7) == 7)",
  "    assert(max_i64(9, 2) == 9)",
  "}",
  "```",
  "",
].join("\n");

const VALID_OTHER_JNI = [
  "# std.other frozen blueprint",
  "",
  "```jenny_decl",
  "module std_fixture.other",
  "",
  "pub fn id_i64(x: i64) -> i64",
  "```",
  "",
  "```jenny_test",
  "test \"id_i64_basic\" {",
  "    assert(id_i64(42) == 42)",
  "}",
  "```",
  "",
].join("\n");

const SHELL_NO_TEST_JNI = [
  "# empty shell blueprint",
  "",
  "```jenny_decl",
  "module std_fixture.cmp",
  "",
  "pub fn max_i64(a: i64, b: i64) -> i64",
  "```",
  "",
].join("\n");

const VALID_CMP_JN = [
  "module std_fixture.cmp",
  "",
  "pub fn max_i64(a: i64, b: i64) -> i64 {",
  "    if a >= b {",
  "        return a",
  "    }",
  "    return b",
  "}",
  "",
].join("\n");

const VALID_CMP_JN_V2 = [
  "module std_fixture.cmp",
  "",
  "pub fn max_i64(a: i64, b: i64) -> i64 {",
  "    if a > b {",
  "        return a",
  "    }",
  "    return b",
  "}",
  "",
].join("\n");

interface FixtureRepo {
  readonly baseDir: string;
  readonly originDir: string;
  readonly repoDir: string;
  readonly worktreesDir: string;
}

function createFixtureRepo(label: string, extraFiles: Record<string, string> = {}): FixtureRepo {
  const baseDir = trackTmp("jenny_frozen_orch_" + label + "_");
  const originDir = join(baseDir, "origin.git");
  const repoDir = join(baseDir, "repo");
  const worktreesDir = join(baseDir, "worktrees");
  mkdirSync(originDir, { recursive: true });
  mkdirSync(repoDir, { recursive: true });
  mkdirSync(worktreesDir, { recursive: true });

  mustGit(originDir, ["init", "--bare", "--initial-branch=develop"]);
  mustGit(repoDir, ["init", "--initial-branch=develop"]);
  mustGit(repoDir, ["config", "user.name", "Test Bot"]);
  mustGit(repoDir, ["config", "user.email", "test@jenny.invalid"]);
  mustGit(repoDir, ["remote", "add", "origin", originDir]);

  writeText(
    join(repoDir, "docs/rules/agent_collaboration.md"),
    [
      "# 多 Agent 协作",
      "",
      "## 1. Agent 标识",
      "",
      "| 标识 | 工具 | model | 职责 | lark-webhook |",
      "| :--- | :--- | :--- | :--- | :--- |",
      "| `agy-design` | agy | Gemini 4 | 蓝图设计 | |",
      "| `agy-code` | agy | Gemini 4 | 编码 | |",
      "| `api-code` | openai-chat | Local | std_factory 编码 | |",
      "| `claude-code` | claude | Sonnet | 编码 | |",
      "| `claude-acceptance` | claude | Opus | 验收 | |",
      "| `agy-acceptance` | agy | Gemini 4 | 验收 | |",
      "| `human` | — | — | 人工 | |",
      "",
    ].join("\n"),
  );
  writeText(
    join(repoDir, "docs/ledger/ai_friction.md"),
    "# AI 编码摩擦台账\n\n| 编号 | 类别 | 摘要 | 状态 |\n| :--- | :--- | :--- | :--- |\n",
  );
  writeText(join(repoDir, ".agents/skills/jenny-coding/SKILL.md"), "# Jenny Skill\nUse Jenny syntax.\n");
  writeText(join(repoDir, ".agents/skills/jenny-coding/references/memory_domains.md"), "# Memory Domains\nno gc.\n");
  writeText(join(repoDir, ".agents/skills/jenny-coding/references/builtins_and_stdlib.md"), "# Builtins\ni64 bool\n");
  writeText(join(repoDir, "benchmarks/eval/jenny_syntax_card.md"), "# Syntax Card\npub fn f(x: i64) -> i64\n");

  writeText(join(repoDir, "library/std/Tapestry.toml"), '[package]\nname = "std_fixture"\nversion = "0.1.0"\n');
  writeText(join(repoDir, "library/std/CHECKLIST.md"), "# std CHECKLIST\n");
  writeText(join(repoDir, "library/std/mod.jni"), "# std root\n\n```jenny_decl\nmodule std_fixture\n```\n\n```jenny_test\ntest \"noop\" { assert(true) }\n```\n");

  const realJennyPosix = REAL_JENNY_TS.replace(/\\/g, "/");
  writeText(
    join(repoDir, "compiler/src/jenny.ts"),
    [
      'import { spawnSync } from "node:child_process";',
      "const cmd = process.argv[2];",
      'if (cmd === "grammar-check" || cmd === "diag-check" || cmd === "attr-check" || cmd === "builtin-check") {',
      "  process.exit(0);",
      "}",
      `const r = spawnSync(process.execPath, [${JSON.stringify(realJennyPosix)}, ...process.argv.slice(2)], { stdio: "inherit", windowsHide: true });`,
      "process.exit(r.status ?? 1);",
      "",
    ].join("\n"),
  );
  writeText(join(repoDir, ".gitignore"), ".orchestrator/\n");

  for (const [rel, text] of Object.entries(extraFiles)) {
    writeText(join(repoDir, rel), text);
  }

  mustGit(repoDir, ["add", "-A"]);
  mustGit(repoDir, ["commit", "-m", "chore: init fixture repo"]);
  mustGit(repoDir, ["push", "-u", "origin", "develop"]);
  return { baseDir, originDir, repoDir, worktreesDir };
}

function addBatchToFixture(
  fx: FixtureRepo,
  spec: Record<string, unknown>,
  handoffs: Record<string, string>,
): void {
  const batchId = String(spec["batch_id"]);
  const bdir = join(fx.repoDir, "docs/orchestrator/batches", batchId);
  writeText(join(bdir, "batch.json"), JSON.stringify(spec, null, 2) + "\n");
  const tasks = Array.isArray(spec["tasks"]) ? (spec["tasks"] as Record<string, unknown>[]) : [];
  const taskRows = tasks.map((t) => "| " + String(t["id"]) + " | 待开工 |").join("\n");
  writeText(
    join(bdir, "plan.md"),
    [
      "# 批次 `" + batchId + "`",
      "",
      "### 1. 任务总表",
      "<!-- ORCH:BEGIN:tasks -->",
      taskRows,
      "<!-- ORCH:END:tasks -->",
      "",
      "### 2. 问题与待办索引",
      "<!-- ORCH:BEGIN:issues_index -->",
      "<!-- ORCH:END:issues_index -->",
      "",
      "### 3. 人工决策记录",
      "<!-- ORCH:BEGIN:decisions_index -->",
      "<!-- ORCH:END:decisions_index -->",
      "",
      "## 附录：给人看的任务说明与实施过程",
      "### 附 1. 任务目标、背景与实施方案",
      "测试批次。",
      "### 附 2. 实施与验收过程（按步骤自动追加）",
      "<!-- ORCH:BEGIN:human_log -->",
      "<!-- ORCH:END:human_log -->",
      "### 附 3. 最终结果与需你留意的事",
      "<!-- ORCH:BEGIN:human_summary -->",
      "<!-- ORCH:END:human_summary -->",
      "",
    ].join("\n"),
  );
  for (const [rel, text] of Object.entries(handoffs)) {
    writeText(join(fx.repoDir, rel), text);
  }
  mustGit(fx.repoDir, ["add", "-A"]);
  mustGit(fx.repoDir, ["commit", "-m", "docs: add batch " + batchId]);
  mustGit(fx.repoDir, ["push", "origin", "develop"]);
}

class CrossPlatformTestRunner implements WorkerRunner {
  readonly name = "cross-platform-test";
  readonly repoRoot: string;
  readonly worktreesRoot: string;
  private readonly agentHandler: (inp: RunAgentOpts) => Promise<RunAgentResult>;

  constructor(repoRoot: string, worktreesRoot: string, agentHandler: (inp: RunAgentOpts) => Promise<RunAgentResult>) {
    this.repoRoot = repoRoot;
    this.worktreesRoot = worktreesRoot;
    this.agentHandler = agentHandler;
  }

  async prepareWorkspace(taskId: string, baseRef: string, opts?: { resume?: boolean; batchId?: string }) {
    const branch = "orch/" + taskId;
    const wtPath = join(this.worktreesRoot, "orch-" + taskId);
    if (opts?.resume === true && existsSync(wtPath)) {
      return { branch, worktreePath: wtPath, reused: true };
    }
    mkdirSync(this.worktreesRoot, { recursive: true });
    const branchExists = git(this.repoRoot, ["rev-parse", "--verify", "--quiet", "refs/heads/" + branch]).code === 0;
    if (branchExists) {
      mustGit(this.repoRoot, ["worktree", "add", wtPath, branch]);
    } else {
      mustGit(this.repoRoot, ["worktree", "add", "--no-track", "-b", branch, wtPath, baseRef]);
    }
    return { branch, worktreePath: wtPath, reused: false };
  }

  async runCommand(cwd: string, cmd: string, _timeoutSec: number) {
    const r = spawnSync(cmd, [], { cwd, shell: true, encoding: "utf8", windowsHide: true });
    return { code: r.status ?? -1, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
  }

  async runAgent(inp: RunAgentOpts): Promise<RunAgentResult> {
    return this.agentHandler(inp);
  }

  async exportArchive(worktreePath: string, rev: string): Promise<string> {
    const dir = trackTmp("jenny_frozen_export_");
    mustGit(this.repoRoot, ["clone", "--no-hardlinks", "--quiet", worktreePath, dir]);
    mustGit(dir, ["checkout", "--detach", "--quiet", rev]);
    rmSync(join(dir, ".git"), { recursive: true, force: true });
    return dir;
  }

  async pushWorkBranch(worktreePath: string, branch: string): Promise<void> {
    if (!WORK_BRANCH_RE.test(branch)) throw new Error("非法工作分支：" + branch);
    mustGit(worktreePath, ["push", "-u", "origin", branch]);
  }

  async cleanupWorkspace(worktreePath: string, branch: string): Promise<void> {
    if (existsSync(worktreePath)) {
      const rm = git(this.repoRoot, ["worktree", "remove", "--force", worktreePath]);
      if (rm.code !== 0) {
        rmSync(worktreePath, { recursive: true, force: true });
        git(this.repoRoot, ["worktree", "prune"]);
      }
    }
    git(this.repoRoot, ["branch", "-D", branch]);
  }
}

function makeSilentNotifier(): Notifier {
  return { async send() { return { ok: true }; } };
}

function makeScriptedSessionFactory(
  scripts: Record<string, readonly string[]>,
  seenLabels: string[],
  onTurn?: (label: string, seq: number, userMsg: string) => void,
): SessionFactoryFn {
  return (spec): PackedCoderSession => {
    seenLabels.push(spec.label);
    const replies = scripts[spec.label] ?? scripts[spec.role] ?? [];
    let idx = 0;
    const messages: ChatMessage[] = [{ role: "system", content: spec.systemPrompt }];
    return {
      sendTurn: async (userMsg: string): Promise<ChatTurnResult> => {
        onTurn?.(spec.label, idx + 1, userMsg);
        messages.push({ role: "user", content: userMsg });
        const content = replies[Math.min(idx, replies.length - 1)] ?? "";
        idx += 1;
        messages.push({ role: "assistant", content });
        return {
          ok: true,
          rawReplyText: content,
          messagesSnapshot: [...messages],
          usage: { input_tokens: 150, output_tokens: 80, thinking_tokens: 0, cache_read_tokens: 0, cache_creation_tokens: 0, total_tokens: 230 },
          costUsd: 0.001,
          modelVersion: spec.model + "-v1",
          latencyMs: 5,
        };
      },
      close: () => undefined,
    };
  };
}

function makeReceiptResult(receipt: AgentReceipt): RunAgentResult {
  return {
    code: 0,
    receipt,
    rawLogPath: "",
    telemetry: {
      usage: { input_tokens: 100, output_tokens: 50, thinking_tokens: 0, cache_read_tokens: 0, cache_creation_tokens: 0, total_tokens: 150 },
      costUsd: 0.001,
      numTurns: 1,
    },
  };
}

function commitAcceptArtifacts(
  cwd: string,
  taskId: string,
  handoffRel: string,
  reportName: string,
  conclusionLine: string,
): string {
  writeText(join(cwd, "docs/tests", reportName), `# Acceptance Report ${taskId}\n\n${conclusionLine}\n`);
  const hpAbs = join(cwd, handoffRel);
  const prev = readFileSync(hpAbs, "utf8");
  writeFileSync(hpAbs, prev + "\n## 验收结论\n\n" + conclusionLine + "\n", "utf8");
  mustGit(cwd, ["add", "docs/tests/" + reportName, handoffRel]);
  mustGit(cwd, [
    "commit", "--no-verify", "-m",
    "[claude-acceptance] docs(tests): 验收产出\n\nAgent: claude-acceptance\nTask: " + taskId + "\n",
  ]);
  return mustGit(cwd, ["rev-parse", "--short", "HEAD"]).trim();
}

function frozenBatchJson(
  batchId: string,
  taskId: string,
  extra: { defaults?: Record<string, unknown>; task?: Record<string, unknown>; top?: Record<string, unknown> } = {},
): Record<string, unknown> {
  return {
    batch_id: batchId,
    workflow: "std_factory",
    base_branch: "origin/develop",
    mode: "serial",
    auto_push_work_branch: true,
    auto_merge_develop: true,
    auto_push_develop: false,
    defaults: {
      blueprint_mode: "frozen",
      impl_cli: "openai-chat",
      impl_agent_id: "api-code",
      impl_model: "qwen2.5-coder:3b",
      impl_api_base_url: "http://127.0.0.1:11434/v1",
      accept_cli: "claude",
      accept_agent_id: "claude-acceptance",
      accept_model: "opus-5.5-high",
      max_preflight_retries: 1,
      max_auto_rework: 1,
      impl_timeout_sec: 120,
      accept_timeout_sec: 120,
      ...(extra.defaults ?? {}),
    },
    tasks: [
      {
        id: taskId,
        title: "frozen std.cmp 盲写测试",
        handoff_path: "docs/handoff/" + taskId + ".md",
        target_module: "library/std/cmp/mod",
        step0_required: false,
        depends_on: [],
        ...(extra.task ?? {}),
      },
    ],
    ...(extra.top ?? {}),
  };
}


// ===========================================================================
// 验收线留出探针
// ===========================================================================

const PROBE_JNI = [
  "# holdout probe blueprint (acceptance artifact)",
  "",
  "```jenny_decl",
  "module holdout_probe",
  "",
  "pub fn probe_max(a: i64, b: i64) -> i64",
  "```",
  "",
].join("\n");

console.log("\n[H] Std-Found-4 留出探针");

await check("H01 FC-5 单一真值源：frozen 下验收产物 docs/tests/**/<probe>.jni 应放行（第 0 步核对补充：docs/tests/** 原样保留）；design 对照放行", () => {
  const base = { targetModule: "library/std/cmp/mod", taskId: "T-20261209-h01", handoffRel: "docs/handoff/T-20261209-h01.md" };
  const probe = "docs/tests/2026-12-10_std_cmp_acceptance_probes/holdout_cmp.jni";
  const design = checkStdFactoryTaskScope([probe], { ...base, blueprintMode: "design" });
  assert.deepEqual(design, [], "design 对照应放行：" + JSON.stringify(design));
  const frozen = checkStdFactoryTaskScope([probe], { ...base, blueprintMode: "frozen" });
  assert.deepEqual(frozen, [], "frozen 下验收探针 .jni 被拦：" + JSON.stringify(frozen));
});

await check("H02 frozen 端到端：首轮验收提交 docs/tests 探针 .jni 并 REWORK(IMPLEMENTING)，返工轮应能走完到 MERGED", async () => {
  const fx = createFixtureRepo("h02", { "library/std/cmp/mod.jni": VALID_CMP_JNI });
  const batchId = "B-20261210-h02";
  const taskId = "T-20261210-h02";
  const handoffRel = "docs/handoff/" + taskId + ".md";
  addBatchToFixture(fx, frozenBatchJson(batchId, taskId), { [handoffRel]: "# " + taskId + "\n" });
  let acceptRound = 0;
  const ctx = createContext({
    root: fx.repoDir,
    batchId,
    runner: new CrossPlatformTestRunner(fx.repoDir, fx.worktreesDir, async (inp) => {
      acceptRound += 1;
      const m = /docs\/tests\/([^\s`]+_acceptance[^\s`]*\.md)/.exec(inp.prompt);
      const reportName = m?.[1] ?? "2026-12-10_h02_acceptance.md";
      if (acceptRound === 1) {
        // 照 std 试水先例（2026-12-08_std_pilot_cmp_acceptance_probes/holdout_cmp.jni）提交配对探针 .jni
        writeText(join(inp.cwd, "docs/tests/2026-12-10_h02_acceptance_probes/holdout_cmp.jni"), PROBE_JNI);
        mustGit(inp.cwd, ["add", "docs/tests/2026-12-10_h02_acceptance_probes/holdout_cmp.jni"]);
        const sha = commitAcceptArtifacts(inp.cwd, taskId, handoffRel, reportName, "- **结论：** 退回返工");
        return makeReceiptResult({
          verdict: "REWORK", commit: sha, summary: "请微调实现", human_note: "实现小改，蓝图无问题。",
          unexpected_notes: [], process_friction: [], rework_target: "IMPLEMENTING", rework_items: ["把 >= 改成 >"],
        });
      }
      const sha = commitAcceptArtifacts(inp.cwd, taskId, handoffRel, reportName, "- **结论：** 已验收");
      return makeReceiptResult({
        verdict: "PASS", commit: sha, summary: "返工验收通过", human_note: "通过。", unexpected_notes: [], process_friction: [],
      });
    }),
    notifier: makeSilentNotifier(),
    worktreesRoot: fx.worktreesDir,
    opts: {
      stdSessionFactory: makeScriptedSessionFactory(
        {
          "primary-openai-chat-qwen2.5-coder:3b": ["```jenny\n" + VALID_CMP_JN + "```"],
          "primary-openai-chat-qwen2.5-coder:3b-rework1": ["```jenny\n" + VALID_CMP_JN_V2 + "```"],
        },
        [],
      ),
      stdJennyScriptPath: REAL_JENNY_TS,
    },
  });
  const t = ctx.state.tasks[taskId]!;
  const summary = await runBatch(ctx);
  const blk = t.block === null ? "" : (t.block.title + " | " + t.block.evidence);
  console.log("        [H02 实测] state=" + t.state + " acceptRound=" + acceptRound + (blk === "" ? "" : " block=" + blk.replace(/\n/g, " / ")));
  assert.equal(summary.allDone, true, "返工轮被拦：" + blk);
  assert.equal(t.state, "MERGED");
});

await check("H03 runStdPreflightGate(frozen)：嵌套新目录下未追踪 .jni 与已暂存未提交 Tapestry.toml 均拦截；仅新建目标 .jn 放行", async () => {
  const fx = createFixtureRepo("h03", { "library/std/cmp/mod.jni": VALID_CMP_JNI });
  const tid = "T-20261210-h03";
  addBatchToFixture(fx, frozenBatchJson("B-20261210-h03", tid), { ["docs/handoff/" + tid + ".md"]: "# " + tid + "\n" });
  const r = new CrossPlatformTestRunner(fx.repoDir, fx.worktreesDir, async () => { throw new Error("no"); });
  const prep = await r.prepareWorkspace(tid, "origin/develop");
  const wt = prep.worktreePath;
  writeText(join(wt, "library/std/cmp/mod.jn"), VALID_CMP_JN);
  mustGit(wt, ["add", "library/std/cmp/mod.jn"]);
  mustGit(wt, ["commit", "--no-verify", "-m", "[api-code] feat(std): cmp\n\nAgent: api-code\nTask: " + tid + "\n"]);
  const env: GateEnv = { runner: r, repoRoot: fx.repoDir };
  const opts = { taskId: tid, targetModule: "library/std/cmp/mod", handoffRel: "docs/handoff/" + tid + ".md", baseRef: "origin/develop", blueprintMode: "frozen" as const, jennyScriptPath: REAL_JENNY_TS };
  const ok = await runStdPreflightGate(env, wt, opts);
  assert.deepEqual(ok.scopeViolations, [], "仅目标 .jn 应放行：" + JSON.stringify(ok.scopeViolations));
  writeText(join(wt, "library/std/zz_new/deep/sub/x.jni"), PROBE_JNI);
  writeText(join(wt, "library/std/Tapestry.toml"), '[package]\nname = "std_fixture"\nversion = "0.1.1"\n');
  mustGit(wt, ["add", "library/std/Tapestry.toml"]);
  const bad = await runStdPreflightGate(env, wt, opts);
  assert.ok(bad.scopeViolations.some((v) => v.startsWith("library/std/zz_new/deep/sub/x.jni")), JSON.stringify(bad.scopeViolations));
  assert.ok(bad.scopeViolations.some((v) => v.startsWith("library/std/Tapestry.toml")), JSON.stringify(bad.scopeViolations));
});

await check("H04 模式覆写组合：批次 frozen + 任务级 design → design（design_cli 未预填，doStdDesigning 回落 agy）；批次 design + override frozen → frozen 且 validateBatchDir 强检 .jni", () => {
  const a = validateBatchSpec(frozenBatchJson("B-20261210-h04a", "T-20261210-h04a", { task: { blueprint_mode: "design" } }));
  assert.deepEqual(a.errors, []);
  assert.equal(effectiveBlueprintMode(a.spec!, a.spec!.tasks[0]!), "design");
  const b = validateBatchSpec(frozenBatchJson("B-20261210-h04b", "T-20261210-h04b", {
    defaults: { blueprint_mode: "design" }, task: { override: { blueprint_mode: "frozen" } },
  }));
  assert.deepEqual(b.errors, []);
  assert.equal(effectiveBlueprintMode(b.spec!, b.spec!.tasks[0]!), "frozen");
  const fx = createFixtureRepo("h04", {});
  addBatchToFixture(fx, frozenBatchJson("B-20261210-h04b", "T-20261210-h04b", {
    defaults: { blueprint_mode: "design" }, task: { override: { blueprint_mode: "frozen" } },
  }), { "docs/handoff/T-20261210-h04b.md": "# h04b\n" });
  const errs = validateBatchDir(fx.repoDir, "B-20261210-h04b");
  assert.ok(errs.some((e) => e.includes("frozen 模式下目标蓝图") && e.includes("不存在")), JSON.stringify(errs));
});

await check("H05 checkStdFrozenChange 边界：删目标 .jni、改名 .jni.bak、大写 .JNI、std 根 mod.jni、嵌套 CHECKLIST.md 全拦；目标 .jn / 任务日志 / ledger 放行", () => {
  const ctx = { targetModule: "library/std/cmp/mod", taskId: "T-20261210-h05", handoffRel: "docs/handoff/T-20261210-h05.md" };
  for (const p of ["library/std/cmp/mod.jni", "library/std/cmp/mod.jni.bak", "library/std/cmp/MOD.JNI", "library/std/mod.jni", "library/std/cmp/CHECKLIST.md", "library/std/Tapestry.toml"]) {
    assert.notEqual(checkStdFrozenChange(p, "x", p === "library/std/cmp/mod.jni" ? null : "y", ctx), null, p + " 应拦截");
  }
  for (const p of ["library/std/cmp/mod.jn", "docs/log/tasks/T-20261210-h05.md", "docs/ledger/ai_friction.md", "docs/plan/todo.md"]) {
    assert.equal(checkStdFrozenChange(p, "x", "y", ctx), null, p + " 应放行");
  }
  assert.notEqual(checkStdFrozenChange("library/std/cmp/mod.jn", "x", null, ctx), null, "删除目标 .jn 应拦截");
});

await check("H06 normalizeJnForDisk 对抗：多重 BOM、CR+CRLF 混合、行内 BOM 保留、纯换行折叠为空、幂等", () => {
  assert.equal(normalizeJnForDisk("﻿﻿a\r\r\n"), "a\n");
  assert.equal(normalizeJnForDisk("a\r\rb"), "a\n\nb\n");
  assert.equal(normalizeJnForDisk("a﻿b"), "a﻿b\n");
  assert.equal(normalizeJnForDisk("\n\r\n\r"), "");
  const once = normalizeJnForDisk("x\r\ny\r\n\r\n");
  assert.equal(once, "x\ny\n");
  assert.equal(normalizeJnForDisk(once), once);
});

// ---------------------------------------------------------------------------
// 复核轮新增（claude-acceptance，2026-12-10，返工提交 1e4b9f69）：H07–H09
// ---------------------------------------------------------------------------
const { frozenBlueprintForbiddenReason } = await import("../../../tools/orchestrator/accept_rules.ts");

await check("H07 docs/tests 豁免不外溢：前缀仿冒 / 穿越 / 大小写 / 其他 docs 目录的 .jni 仍拦；docs/tests 深层探针 .jni 放行", () => {
  const ctx = { targetModule: "library/std/cmp/mod", taskId: "T-20261210-h07", handoffRel: "docs/handoff/T-20261210-h07.md" };
  for (const p of ["docs/testsX/a.jni", "docs/tests/../library/std/cmp/mod.jni", "Docs/tests/a.jni", "docs/log/a.jni", "library/std/math/int.JNI", "benchmarks/x/y.jni"]) {
    assert.notEqual(frozenBlueprintForbiddenReason(p) ?? checkStdFrozenChange(p, null, "y", ctx), null, p + " 应拦截");
  }
  for (const p of ["docs/tests/a.jni", "docs/tests/2026-12-10_x_probes/deep/sub/pair.jni", "docs/tests/2026-12-10_x_probes/pair.jn"]) {
    assert.equal(frozenBlueprintForbiddenReason(p), null, p + " 谓词应放行");
    assert.equal(checkStdFrozenChange(p, null, "y", ctx), null, p + " 应放行");
  }
});

await check("H08 FC-3 / FC-5 / pre-commit 三处口径一致：同一组路径经 checkStdFactoryTaskScope(frozen) 与谓词判定结论相同", () => {
  const base = { targetModule: "library/std/cmp/mod", taskId: "T-20261210-h08", handoffRel: "docs/handoff/T-20261210-h08.md", blueprintMode: "frozen" as const };
  const paths = ["docs/tests/p/a.jni", "library/std/cmp/mod.jni", "library/std/mod.jni", "library/std/Tapestry.toml", "library/std/cmp/CHECKLIST.md", "library/std/CHECKLIST.md"];
  for (const p of paths) {
    const pred = frozenBlueprintForbiddenReason(p) !== null;
    const scope = checkStdFactoryTaskScope([p], base).length > 0;
    assert.equal(scope, pred, p + "：scope=" + scope + " 谓词=" + pred);
  }
});

await check("H09 （信息性）文件名含连续两点（非路径穿越）在 frozen 下的判定", () => {
  const p = "docs/tests/2026-12-10_x_probes/notes..md";
  const why = frozenBlueprintForbiddenReason(p);
  console.log("        [H09 实测] " + p + " → " + (why === null ? "放行" : "拦截：" + why));
});

for (const d of tmpRoots) rmSync(d, { recursive: true, force: true });
console.log(`\n留出探针：${passed} 通过，${failed} 失败`);
if (failed > 0) process.exit(1);
