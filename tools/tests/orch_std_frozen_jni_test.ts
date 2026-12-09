// ============================================================================
// orch_std_frozen_jni_test —— Std-Found-4（std_factory frozen_jni 仅盲写 .jn 模式、
// FC-3/FC-5 零字节蓝图铁锁、ACCEPTING 禁退回 DESIGNING、落盘卫生归一化与真实 CLI/钩子）全套测试
//
// 用法：node tools/tests/orch_std_frozen_jni_test.ts
// 零 /bin/sh、零 tar 依赖，纯 Node + git；测完自动清理所有临时目录。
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
import { git } from "../lib/git_exec.ts";
import {
  STD_DESIGN_CONTEXT_FILE,
  STD_FROZEN_CONTEXT_FILE,
  checkStdFactoryTaskScope,
  checkStdFrozenChange,
  frozenBlueprintForbiddenReason,
  readStdDesignContext,
  readStdFrozenContext,
  renderStdFrozenWriteRules,
  writeStdDesignContext,
  writeStdFrozenContext,
} from "../orchestrator/accept_rules.ts";
import {
  normalizeJnForDisk,
  runPackedModuleCodingLoop,
  type SessionFactoryFn,
} from "../orchestrator/compiler_loop.ts";
import { parseCoderReply, stripJennyTestPreserveLines } from "../orchestrator/context_packer.ts";
import { computeStdAcceptanceFacts, runStdPreflightGate, type GateEnv } from "../orchestrator/gates.ts";
import { promptStdAccepting } from "../orchestrator/prompts.ts";
import type { ChatMessage, ChatTurnResult, PackedCoderSession } from "../orchestrator/runner_chat.ts";
import {
  applyDecision,
  createContext,
  decideTask,
  normalizeOptionNextStage,
  runBatch,
  stepTask,
} from "../orchestrator/state_machine.ts";
import { stdRunDir } from "../orchestrator/std_telemetry.ts";
import { validateBatchDir, validateBatchWarnings } from "../orchestrator/store.ts";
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
} from "../orchestrator/types.ts";

// 进程级 git 环境隔离（与 orchestrator_std_factory_test.ts 同口径）：
// 防止编排器给验收子进程注入的 GIT_CONFIG_* 覆盖夹具仓库自己的 core.hooksPath
for (const k of Object.keys(process.env)) {
  if (/^GIT_CONFIG_(COUNT|PARAMETERS|KEY_\d+|VALUE_\d+)$/.test(k)) delete process.env[k];
}

const REPO_ROOT = resolve(import.meta.dirname, "../..");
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
// [1] Schema & validateBatchDir & validateBatchWarnings
// ===========================================================================

console.log("\n[1] blueprint_mode Schema 与静态校验（types.ts + store.ts）");

await check("1.1 frozen 模式无需填写任何 design_* 字段，有效模式解析为 frozen", () => {
  assert.deepEqual([...BLUEPRINT_MODES], ["frozen", "design"]);
  const raw = frozenBatchJson("B-20261209-frozen-s1", "T-20261209-frozen-s1");
  const r = validateBatchSpec(raw);
  assert.equal(r.errors.length, 0, JSON.stringify(r.errors));
  assert.ok(r.spec !== undefined);
  assert.equal(r.spec.defaults.blueprint_mode, "frozen");
  assert.equal(r.spec.defaults.design_cli, undefined);
  assert.equal(r.spec.defaults.design_agent_id, undefined);
  assert.equal(r.spec.defaults.design_timeout_sec, undefined);
  assert.equal(effectiveBlueprintMode(r.spec, r.spec.tasks[0]!), "frozen");
});

await check("1.2 任务级与 override 级 blueprint_mode 覆写批次默认；缺省向后兼容 design", () => {
  const batchFrozenTaskDesign = validateBatchSpec(
    frozenBatchJson("B-20261209-frozen-s2", "T-20261209-frozen-s2", {
      task: { blueprint_mode: "design" },
    }),
  );
  assert.equal(batchFrozenTaskDesign.errors.length, 0, JSON.stringify(batchFrozenTaskDesign.errors));
  assert.equal(effectiveBlueprintMode(batchFrozenTaskDesign.spec!, batchFrozenTaskDesign.spec!.tasks[0]!), "design");

  const batchDesignOvFrozen = validateBatchSpec(
    frozenBatchJson("B-20261209-frozen-s3", "T-20261209-frozen-s3", {
      defaults: { blueprint_mode: undefined },
      task: { override: { blueprint_mode: "frozen" } },
    }),
  );
  assert.equal(batchDesignOvFrozen.errors.length, 0, JSON.stringify(batchDesignOvFrozen.errors));
  assert.equal(batchDesignOvFrozen.spec!.defaults.design_cli, "agy");
  assert.equal(effectiveBlueprintMode(batchDesignOvFrozen.spec!, batchDesignOvFrozen.spec!.tasks[0]!), "frozen");
  assert.equal(effectiveDefaults(batchDesignOvFrozen.spec!, batchDesignOvFrozen.spec!.tasks[0]!).blueprint_mode, "frozen");

  const legacyOmitted = validateBatchSpec(
    frozenBatchJson("B-20261209-legacy", "T-20261209-legacy", {
      defaults: { blueprint_mode: undefined },
    }),
  );
  assert.equal(legacyOmitted.errors.length, 0, JSON.stringify(legacyOmitted.errors));
  assert.equal(effectiveBlueprintMode(legacyOmitted.spec!, legacyOmitted.spec!.tasks[0]!), "design");
  assert.equal(legacyOmitted.spec!.defaults.design_cli, "agy");
  assert.equal(legacyOmitted.spec!.defaults.design_agent_id, "agy-design");
});

await check("1.3 非法 blueprint_mode（defaults / task / override）与 frozen 下非法 design_cli 失败关闭拒绝", () => {
  const b1 = validateBatchSpec(frozenBatchJson("B-20261209-bad1", "T-20261209-bad1", { defaults: { blueprint_mode: "frozen_jni" } }));
  assert.ok(b1.errors.some((e) => e.includes("defaults.blueprint_mode")), JSON.stringify(b1.errors));

  const b2 = validateBatchSpec(frozenBatchJson("B-20261209-bad2", "T-20261209-bad2", { task: { blueprint_mode: "" } }));
  assert.ok(b2.errors.some((e) => e.includes("T-20261209-bad2.blueprint_mode")), JSON.stringify(b2.errors));

  const b3 = validateBatchSpec(frozenBatchJson("B-20261209-bad3", "T-20261209-bad3", { task: { override: { blueprint_mode: 123 } } }));
  assert.ok(b3.errors.some((e) => e.includes("override.blueprint_mode")), JSON.stringify(b3.errors));

  const b4 = validateBatchSpec(frozenBatchJson("B-20261209-bad4", "T-20261209-bad4", { defaults: { design_cli: "openai-chat" } }));
  assert.ok(b4.errors.some((e) => e.includes("defaults.design_cli")), JSON.stringify(b4.errors));
});

await check("1.4 validateBatchDir 在 frozen 下强检 .jni 存在、为常规文件且通过 FC-1，design 模式保持兼容", () => {
  const dir = trackTmp("jenny_frozen_valdir_");
  const setup = (batchId: string, taskId: string, specObj: Record<string, unknown>): void => {
    const bdir = join(dir, "docs/orchestrator/batches", batchId);
    writeText(join(bdir, "batch.json"), JSON.stringify(specObj, null, 2));
    writeText(join(bdir, "plan.md"), "## 2. 任务\n| " + taskId + " | 待开工 |\n");
    writeText(join(dir, "docs/handoff/" + taskId + ".md"), "# " + taskId + "\n\n## 完成标准\n- 自检通过\n");
  };

  // 反例 1：缺失 .jni
  setup("B-20261209-missing", "T-20261209-missing", frozenBatchJson("B-20261209-missing", "T-20261209-missing"));
  const missingErrs = validateBatchDir(dir, "B-20261209-missing");
  assert.ok(missingErrs.some((e) => e.includes("frozen") && e.includes("library/std/cmp/mod.jni") && e.includes("不存在")), JSON.stringify(missingErrs));

  // 反例 2：空壳 .jni（无 jenny_test）
  writeText(join(dir, "library/std/cmp/mod.jni"), SHELL_NO_TEST_JNI);
  setup("B-20261209-shell", "T-20261209-shell", frozenBatchJson("B-20261209-shell", "T-20261209-shell"));
  const shellErrs = validateBatchDir(dir, "B-20261209-shell");
  assert.ok(shellErrs.some((e) => e.includes("FC-1") && e.includes("jenny_test")), JSON.stringify(shellErrs));

  // 反例 3：目标是目录而非文件
  mkdirSync(join(dir, "library/std/dirmod/mod.jni"), { recursive: true });
  setup("B-20261209-isdir", "T-20261209-isdir", frozenBatchJson("B-20261209-isdir", "T-20261209-isdir", {
    task: { target_module: "library/std/dirmod/mod" },
  }));
  const isDirErrs = validateBatchDir(dir, "B-20261209-isdir");
  assert.ok(isDirErrs.some((e) => e.includes("library/std/dirmod/mod.jni")), JSON.stringify(isDirErrs));

  // 正例：合法 .jni
  writeText(join(dir, "library/std/cmp/mod.jni"), VALID_CMP_JNI);
  const okErrs = validateBatchDir(dir, "B-20261209-shell");
  assert.equal(okErrs.length, 0, JSON.stringify(okErrs));

  // 兼容：design 模式不要求 .jni 预先存在
  setup("B-20261209-design", "T-20261209-design", frozenBatchJson("B-20261209-design", "T-20261209-design", {
    defaults: { blueprint_mode: "design" },
    task: { target_module: "library/std/not_created_yet/mod" },
  }));
  const designErrs = validateBatchDir(dir, "B-20261209-design");
  assert.equal(designErrs.length, 0, JSON.stringify(designErrs));
});

await check("1.5 validateBatchWarnings 在 frozen 下不误报 design(agy) 同族，仅检 impl vs accept 与 confirm_blueprint", () => {
  const dir = trackTmp("jenny_frozen_warn_");
  writeText(join(dir, "library/std/cmp/mod.jni"), VALID_CMP_JNI);
  const setup = (batchId: string, taskId: string, specObj: Record<string, unknown>): void => {
    const bdir = join(dir, "docs/orchestrator/batches", batchId);
    writeText(join(bdir, "batch.json"), JSON.stringify(specObj, null, 2));
    writeText(join(bdir, "plan.md"), "## 2. 任务\n| " + taskId + " | 待开工 |\n");
    writeText(join(dir, "docs/handoff/" + taskId + ".md"), "# " + taskId + "\n\n## 完成标准\n- 自检通过\n");
  };

  // frozen + impl=claude + accept=agy（无 design_*）→ 0 告警（不会错把默认 agy 设计线拿来比）
  setup("B-20261209-w1", "T-20261209-w1", frozenBatchJson("B-20261209-w1", "T-20261209-w1", {
    defaults: { impl_cli: "claude", impl_model: "haiku-low", accept_cli: "agy", accept_agent_id: "agy-acceptance", accept_model: "gemini-4-neon-high" },
  }));
  const w1 = validateBatchWarnings(dir, "B-20261209-w1");
  assert.equal(w1.length, 0, JSON.stringify(w1));

  // frozen + impl=agy + accept=agy + confirm_blueprint=true → 两条精确告警
  setup("B-20261209-w2", "T-20261209-w2", frozenBatchJson("B-20261209-w2", "T-20261209-w2", {
    defaults: { impl_cli: "agy", impl_model: "gemini-4-hydrogen-medium", accept_cli: "agy", accept_agent_id: "agy-acceptance", accept_model: "gemini-4-neon-high" },
    task: { confirm_blueprint: true },
  }));
  const w2 = validateBatchWarnings(dir, "B-20261209-w2");
  assert.ok(w2.some((w) => w.includes("编码线") && w.includes("gemini")), JSON.stringify(w2));
  assert.ok(w2.some((w) => w.includes("confirm_blueprint")), JSON.stringify(w2));
});

// ===========================================================================
// [2] 状态机 PREPARE -> IMPLEMENTING 与禁入 DESIGNING
// ===========================================================================

console.log("\n[2] 状态机 PREPARE 直通 IMPLEMENTING 与三重禁入 DESIGNING");

await check("2.1 frozen 正向全链路：PREPARE 直通 IMPLEMENTING，0 次调用设计线，历史无 DESIGNING/BLUEPRINT_REVIEW，直至 MERGED", async () => {
  const fx = createFixtureRepo("happy", { "library/std/cmp/mod.jni": VALID_CMP_JNI });
  const batchId = "B-20261209-frozen-happy";
  const taskId = "T-20261209-frozen-happy";
  const handoffRel = "docs/handoff/" + taskId + ".md";
  addBatchToFixture(fx, frozenBatchJson(batchId, taskId), {
    [handoffRel]: "# " + taskId + "\n\n## 要做什么\n实现 frozen std.cmp\n",
  });
  const baseSha = mustGit(fx.repoDir, ["rev-parse", "origin/develop"]).trim();

  let designCalls = 0;
  let acceptCalls = 0;
  let seenFrozenPrompt = "";
  const runner = new CrossPlatformTestRunner(fx.repoDir, fx.worktreesDir, async (inp) => {
    if (inp.prompt.includes("蓝图设计线")) {
      designCalls += 1;
      throw new Error("frozen 模式严禁调用设计线");
    }
    acceptCalls += 1;
    seenFrozenPrompt = inp.prompt;
    const m = /docs\/tests\/([^\s`]+_acceptance[^\s`]*\.md)/.exec(inp.prompt);
    const reportName = m?.[1] ?? "2026-12-09_frozen_happy_acceptance.md";
    const sha = commitAcceptArtifacts(inp.cwd, taskId, handoffRel, reportName, "- **结论：** 已验收");
    return makeReceiptResult({
      verdict: "PASS",
      commit: sha,
      summary: "frozen 验收通过",
      human_note: "冻结蓝图 0 字节改动，实现全绿。",
      unexpected_notes: [],
      process_friction: [],
    });
  });

  const seenLabels: string[] = [];
  const ctx = createContext({
    root: fx.repoDir,
    batchId,
    runner,
    notifier: makeSilentNotifier(),
    worktreesRoot: fx.worktreesDir,
    opts: {
      stdSessionFactory: makeScriptedSessionFactory(
        { primary: ["```jenny\n" + VALID_CMP_JN + "```"] },
        seenLabels,
      ),
      stdJennyScriptPath: REAL_JENNY_TS,
    },
  });

  // 逐步走到 IMPLEMENTING 之前，先验证 PREPARE 后的上下文文件与 blueprint_commit
  const t = ctx.state.tasks[taskId]!;
  await stepTask(ctx, t); // PENDING -> PREPARE
  assert.equal(t.state, "PREPARE");
  await stepTask(ctx, t); // PREPARE -> IMPLEMENTING
  assert.equal(t.state, "IMPLEMENTING");
  assert.equal(t.measurements["blueprint_commit"], baseSha);
  assert.ok(t.worktreePath !== null);
  assert.ok(readStdFrozenContext(t.worktreePath) !== null, "PREPARE 后应写入 jenny-std-frozen.json");
  assert.equal(readStdDesignContext(t.worktreePath), null, "frozen 模式下不应存在 jenny-std-design.json");

  const summary = await runBatch(ctx);
  assert.equal(summary.allDone, true, JSON.stringify(summary));
  assert.equal(t.state, "MERGED");
  assert.equal(designCalls, 0);
  assert.equal(acceptCalls, 1);
  assert.ok(!t.history.some((h) => h.to === "DESIGNING" || h.to === "BLUEPRINT_REVIEW"), JSON.stringify(t.history));
  assert.ok(seenFrozenPrompt.includes("frozen") && seenFrozenPrompt.includes("SPEC_RULING"));
  assert.ok(existsSync(join(fx.repoDir, "library/std/cmp/mod.jn")));
  assert.equal(readFileSync(join(fx.repoDir, "library/std/cmp/mod.jni"), "utf8"), VALID_CMP_JNI);
});

await check("2.2 PREPARE 核验基准分支缺 .jni、空壳 .jni 与复用 worktree 磁盘漂移，全部失败关闭停在 BLOCKED_HUMAN(RUNTIME_ERROR)", async () => {
  // 2.2a 缺失 .jni
  {
    const fx = createFixtureRepo("prep-missing");
    const batchId = "B-20261209-prep-miss";
    const taskId = "T-20261209-prep-miss";
    addBatchToFixture(fx, frozenBatchJson(batchId, taskId), {
      ["docs/handoff/" + taskId + ".md"]: "# " + taskId + "\n",
    });
    const ctx = createContext({
      root: fx.repoDir,
      batchId,
      runner: new CrossPlatformTestRunner(fx.repoDir, fx.worktreesDir, async () => { throw new Error("should not call agent"); }),
      notifier: makeSilentNotifier(),
      worktreesRoot: fx.worktreesDir,
    });
    await runBatch(ctx);
    const t = ctx.state.tasks[taskId]!;
    assert.equal(t.state, "BLOCKED_HUMAN");
    assert.equal(t.block?.gate_type, "RUNTIME_ERROR");
    assert.equal(t.block?.resume, "PREPARE");
    assert.ok(t.block?.title.includes("蓝图") || t.block?.background.includes("library/std/cmp/mod.jni"));
  }

  // 2.2b 空壳 .jni
  {
    const fx = createFixtureRepo("prep-shell", { "library/std/cmp/mod.jni": SHELL_NO_TEST_JNI });
    const batchId = "B-20261209-prep-shell";
    const taskId = "T-20261209-prep-shell";
    addBatchToFixture(fx, frozenBatchJson(batchId, taskId), {
      ["docs/handoff/" + taskId + ".md"]: "# " + taskId + "\n",
    });
    const ctx = createContext({
      root: fx.repoDir,
      batchId,
      runner: new CrossPlatformTestRunner(fx.repoDir, fx.worktreesDir, async () => { throw new Error("should not call agent"); }),
      notifier: makeSilentNotifier(),
      worktreesRoot: fx.worktreesDir,
    });
    await runBatch(ctx);
    const t = ctx.state.tasks[taskId]!;
    assert.equal(t.state, "BLOCKED_HUMAN");
    assert.equal(t.block?.gate_type, "RUNTIME_ERROR");
    assert.ok(t.block?.evidence.includes("FC-1") || t.block?.evidence.includes("jenny_test"));
  }

  // 2.2c 复用 worktree（prep.reused=true）时磁盘 .jni 与基准 blob 不一致 → 失败关闭
  {
    const fx = createFixtureRepo("prep-reused-drift", { "library/std/cmp/mod.jni": VALID_CMP_JNI });
    const batchId = "B-20261209-prep-drift";
    const taskId = "T-20261209-prep-drift";
    addBatchToFixture(fx, frozenBatchJson(batchId, taskId), {
      ["docs/handoff/" + taskId + ".md"]: "# " + taskId + "\n",
    });
    const runner = new CrossPlatformTestRunner(fx.repoDir, fx.worktreesDir, async () => { throw new Error("should not call agent"); });
    const prep = await runner.prepareWorkspace(taskId, "origin/develop");
    // 模拟复用 worktree 上有人改写了 .jni（并甚至提交到了分支 HEAD）
    writeText(join(prep.worktreePath, "library/std/cmp/mod.jni"), VALID_CMP_JNI + "\n// tampered\n");
    mustGit(prep.worktreePath, ["add", "library/std/cmp/mod.jni"]);
    mustGit(prep.worktreePath, ["commit", "-m", "tamper jni on reused branch"]);

    const ctx = createContext({
      root: fx.repoDir,
      batchId,
      runner,
      notifier: makeSilentNotifier(),
      worktreesRoot: fx.worktreesDir,
    });
    const t = ctx.state.tasks[taskId]!;
    t.state = "PREPARE";
    t.branch = prep.branch;
    t.worktreePath = prep.worktreePath;
    await stepTask(ctx, t);
    assert.equal(t.state, "BLOCKED_HUMAN");
    assert.equal(t.block?.gate_type, "RUNTIME_ERROR");
    assert.ok(t.block?.background.includes("不一致") || t.block?.evidence.includes("library/std/cmp/mod.jni"));
  }
});

await check("2.3 三重禁入 DESIGNING：stepTask / normalizeOptionNextStage / applyDecision & decideTask", async () => {
  // normalizeOptionNextStage 矩阵
  assert.equal(normalizeOptionNextStage("compiler", "DESIGNING"), "STEP0_IMPL");
  assert.equal(normalizeOptionNextStage("compiler", "BLUEPRINT_REVIEW"), "STEP0_IMPL");
  assert.equal(normalizeOptionNextStage("std_factory", "DESIGNING", "design"), "DESIGNING");
  assert.equal(normalizeOptionNextStage("std_factory", "DESIGNING", "frozen"), "HOLD");
  assert.equal(normalizeOptionNextStage("std_factory", "BLUEPRINT_REVIEW", "frozen"), "HOLD");
  assert.equal(normalizeOptionNextStage("std_factory", "IMPLEMENTING", "frozen"), "IMPLEMENTING");

  const fx = createFixtureRepo("triple-guard", { "library/std/cmp/mod.jni": VALID_CMP_JNI });
  const batchId = "B-20261209-tguard";
  const taskId = "T-20261209-tguard";
  addBatchToFixture(fx, frozenBatchJson(batchId, taskId), {
    ["docs/handoff/" + taskId + ".md"]: "# " + taskId + "\n",
  });
  let agentCalled = false;
  const ctx = createContext({
    root: fx.repoDir,
    batchId,
    runner: new CrossPlatformTestRunner(fx.repoDir, fx.worktreesDir, async () => { agentCalled = true; throw new Error("must not call"); }),
    notifier: makeSilentNotifier(),
    worktreesRoot: fx.worktreesDir,
  });
  const t = ctx.state.tasks[taskId]!;
  await stepTask(ctx, t); // PENDING -> PREPARE
  await stepTask(ctx, t); // PREPARE -> IMPLEMENTING

  // 强行将状态置为 DESIGNING → stepTask 拦截并转 BLOCKED_HUMAN(SPEC_RULING)
  t.state = "DESIGNING";
  await stepTask(ctx, t);
  assert.equal(agentCalled, false);
  assert.equal(t.state, "BLOCKED_HUMAN");
  assert.equal(t.block?.gate_type, "SPEC_RULING");
  assert.ok(!t.block?.options.some((o) => o.resume === "DESIGNING" || o.resume === "BLUEPRINT_REVIEW"));

  // applyDecision & decideTask 在 frozen 模式下拒绝 resume="DESIGNING" 的选项（不落状态）
  t.block = {
    gate_type: "SPEC_RULING",
    red: false,
    title: "手工注入非法 DESIGNING 选项",
    background: "test",
    evidence: "test",
    resume: "DESIGNING",
    options: [{ key: "A", label: "A：去 DESIGNING", pros_cons: "bad", action: "resume", resume: "DESIGNING" }],
    question: 99,
    decisionFile: "docs/orchestrator/batches/" + batchId + "/decisions/" + taskId + "_Q99.md",
  };
  const preCheck = applyDecision(ctx.state, taskId, { choice: "A" }, "2026-12-09T00:00:00Z", ctx.spec);
  assert.ok(preCheck.error !== undefined && preCheck.error.includes("frozen"), JSON.stringify(preCheck));
  assert.equal(preCheck.state.tasks[taskId]!.state, "BLOCKED_HUMAN");

  const decRes = await decideTask(ctx, taskId, { choice: "A" }, { run: false });
  assert.equal(decRes.ok, false);
  assert.ok(decRes.message.includes("frozen"));
  assert.equal(ctx.state.tasks[taskId]!.state, "BLOCKED_HUMAN");
});

await check("2.4 frozen 模式下编码器上报 REPORTED_ISSUE 不提供 DESIGNING 选项", async () => {
  const fx = createFixtureRepo("report-issue", { "library/std/cmp/mod.jni": VALID_CMP_JNI });
  const batchId = "B-20261209-ri";
  const taskId = "T-20261209-ri";
  addBatchToFixture(fx, frozenBatchJson(batchId, taskId), {
    ["docs/handoff/" + taskId + ".md"]: "# " + taskId + "\n",
  });
  const ctx = createContext({
    root: fx.repoDir,
    batchId,
    runner: new CrossPlatformTestRunner(fx.repoDir, fx.worktreesDir, async () => { throw new Error("no agent"); }),
    notifier: makeSilentNotifier(),
    worktreesRoot: fx.worktreesDir,
    opts: {
      stdSessionFactory: makeScriptedSessionFactory(
        {
          primary: [
            "```json report_issue\n" +
              JSON.stringify({ kind: "CONTRACT_CONFLICT", missing_or_conflict: "max_i64 契约歧义", detail: "需要人工修订冻结蓝图" }) +
              "\n```",
          ],
        },
        [],
      ),
      stdJennyScriptPath: REAL_JENNY_TS,
    },
  });
  await runBatch(ctx);
  const t = ctx.state.tasks[taskId]!;
  assert.equal(t.state, "BLOCKED_HUMAN");
  assert.equal(t.block?.gate_type, "SPEC_RULING");
  assert.equal(t.block?.resume, "IMPLEMENTING");
  assert.ok(!t.block?.options.some((o) => o.resume === "DESIGNING"), JSON.stringify(t.block?.options));
  assert.equal(t.block?.options[0]?.action, "hold");
});

// ===========================================================================
// [3] FC-3 / FC-5 零字节防篡改、SIGKILL 残留、对齐合并与空 merge-base
// ===========================================================================

console.log("\n[3] FC-3 / FC-5 蓝图只读铁锁、SIGKILL 残留、对齐合并与空 merge-base");

await check("3.1 checkStdFactoryTaskScope 与 checkStdFrozenChange 单一真值源拦截 .jni / Tapestry.toml / CHECKLIST.md", () => {
  const scopeCtx = {
    targetModule: "library/std/cmp/mod",
    taskId: "T-20261209-s",
    handoffRel: "docs/handoff/T-20261209-s.md",
    batchDirRel: "docs/orchestrator/batches/B-20261209-s",
    blueprintMode: "frozen" as const,
  };
  const forbidden = [
    "library/std/cmp/mod.jni",
    "library/std/Tapestry.toml",
    "library/std/mod.jni",
    "library/std/other/mod.jni",
    "library/std/CHECKLIST.md",
    "library/std/cmp/CHECKLIST.md",
    "docs/random/evil.jni",
    "compiler/src/jenny.ts",
  ];
  for (const f of forbidden) {
    const v = checkStdFactoryTaskScope([f], scopeCtx);
    assert.ok(v.length > 0, "frozen 模式应拦截：" + f);
    const vHook = checkStdFrozenChange(f, "old", "new", {
      targetModule: scopeCtx.targetModule,
      taskId: scopeCtx.taskId,
      handoffRel: scopeCtx.handoffRel,
      batchDirRel: scopeCtx.batchDirRel,
    });
    assert.ok(vHook !== null, "checkStdFrozenChange 应拦截：" + f);
  }

  const allowed = [
    "library/std/cmp/mod.jn",
    "docs/handoff/T-20261209-s.md",
    "docs/log/tasks/T-20261209-s.md",
    "docs/tests/2026-12-09_s_acceptance.md",
    "docs/tests/2026-12-10_s_acceptance_probes/holdout_cmp.jni",
    "docs/ledger/ai_friction.md",
    "docs/plan/todo.md",
    "docs/orchestrator/batches/B-20261209-s/plan.md",
  ];
  assert.deepEqual(checkStdFactoryTaskScope(allowed, scopeCtx), []);
  // 单一真值谓词 frozenBlueprintForbiddenReason：豁免 docs/tests/**/*.jni，拦 library/std/**/*.jni、大写 .JNI、Tapestry.toml、CHECKLIST.md 与路径穿越
  assert.equal(frozenBlueprintForbiddenReason("docs/tests/2026-12-10_s_acceptance_probes/holdout_cmp.jni"), null);
  assert.equal(
    checkStdFrozenChange("docs/tests/2026-12-10_s_acceptance_probes/holdout_cmp.jni", null, "# probe", {
      targetModule: scopeCtx.targetModule,
      taskId: scopeCtx.taskId,
      handoffRel: scopeCtx.handoffRel,
    }),
    null,
  );
  for (const badPath of [
    "library/std/cmp/mod.jni",
    "library/std/cmp/MOD.JNI",
    "library/std/mod.jni",
    "library/std/Tapestry.toml",
    "library/std/CHECKLIST.md",
    "library/std/cmp/CHECKLIST.md",
    "docs/random/evil.jni",
    "docs/tests/../../library/std/cmp/mod.jni",
  ]) {
    assert.notEqual(frozenBlueprintForbiddenReason(badPath), null, "frozenBlueprintForbiddenReason 应拦截：" + badPath);
  }
  // 删除目标 .jn 在 checkStdFrozenChange 下被拦截
  assert.ok(
    checkStdFrozenChange("library/std/cmp/mod.jn", "old", null, {
      targetModule: scopeCtx.targetModule,
      taskId: scopeCtx.taskId,
      handoffRel: scopeCtx.handoffRel,
    }) !== null,
  );
  // design 模式向后兼容放行 .jni / Tapestry.toml / CHECKLIST.md
  assert.deepEqual(
    checkStdFactoryTaskScope(
      ["library/std/cmp/mod.jni", "library/std/Tapestry.toml", "library/std/CHECKLIST.md"],
      { ...scopeCtx, blueprintMode: "design" },
    ),
    [],
  );
  assert.ok(renderStdFrozenWriteRules({ targetModule: "library/std/cmp/mod", taskId: "T-20261209-s" }).includes("library/std/cmp/mod.jn"));
});

await check("3.2 SIGKILL 磁盘残留脱敏 .jni 反例：doStdImplementing 入口读 originalJniBuf 前直接失败关闭", async () => {
  const fx = createFixtureRepo("sigkill-residue", { "library/std/cmp/mod.jni": VALID_CMP_JNI });
  const batchId = "B-20261209-sigkill";
  const taskId = "T-20261209-sigkill";
  addBatchToFixture(fx, frozenBatchJson(batchId, taskId), {
    ["docs/handoff/" + taskId + ".md"]: "# " + taskId + "\n",
  });
  let coderCalled = false;
  const ctx = createContext({
    root: fx.repoDir,
    batchId,
    runner: new CrossPlatformTestRunner(fx.repoDir, fx.worktreesDir, async () => { throw new Error("no agent"); }),
    notifier: makeSilentNotifier(),
    worktreesRoot: fx.worktreesDir,
    opts: {
      stdSessionFactory: () => {
        coderCalled = true;
        throw new Error("磁盘残留脱敏 .jni 时绝不应进入编码环");
      },
      stdJennyScriptPath: REAL_JENNY_TS,
    },
  });
  const t = ctx.state.tasks[taskId]!;
  await stepTask(ctx, t); // PENDING -> PREPARE
  await stepTask(ctx, t); // PREPARE -> IMPLEMENTING
  assert.equal(t.state, "IMPLEMENTING");

  // 模拟上次进程 SIGKILL 在磁盘残留了脱敏版 .jni（去掉了 jenny_test）
  const stripped = stripJennyTestPreserveLines(VALID_CMP_JNI, "library/std/cmp/mod.jni").stripped;
  writeText(join(t.worktreePath!, "library/std/cmp/mod.jni"), stripped);

  await stepTask(ctx, t); // doStdImplementing 入口应立刻拦截
  assert.equal(coderCalled, false, "存在磁盘脱敏残留时不得启动编码器");
  assert.equal(t.state, "BLOCKED_HUMAN");
  assert.equal(t.block?.gate_type, "RUNTIME_ERROR");
  assert.ok(t.block?.title.includes("FC-3 入口硬拦截：目标蓝图与基准字节不一致"), "应由入口字节比对防线拦截：" + JSON.stringify(t.block));
});

await check("3.3 编码环期间恶意篡改 Tapestry.toml / mod.jni / 新增未追踪 .jni / 目标 .jni 1 字节被 FC-3 出口拦截", async () => {
  for (const [tag, tamperPath, tamperContent, tamperOnRun] of [
    ["tapestry", "library/std/Tapestry.toml", '[package]\nname = "tampered"\n', false],
    ["modjni", "library/std/mod.jni", "# tampered\n", false],
    ["untracked-jni", "library/std/sneaky.jni", VALID_OTHER_JNI, false],
    // target-1byte 在 withStrippedJniInPlace 还原后的 run 阶段篡改目标 .jni（模拟绕过编译环后修改 1 字节）
    ["target-1byte", "library/std/cmp/mod.jni", VALID_CMP_JNI + "\n", true],
  ] as const) {
    const fx = createFixtureRepo("fc3-" + tag, { "library/std/cmp/mod.jni": VALID_CMP_JNI });
    const batchId = "B-20261209-fc3-" + tag;
    const taskId = "T-20261209-fc3-" + tag;
    addBatchToFixture(fx, frozenBatchJson(batchId, taskId), {
      ["docs/handoff/" + taskId + ".md"]: "# " + taskId + "\n",
    });
    const ctx = createContext({
      root: fx.repoDir,
      batchId,
      runner: new CrossPlatformTestRunner(fx.repoDir, fx.worktreesDir, async () => { throw new Error("no agent"); }),
      notifier: makeSilentNotifier(),
      worktreesRoot: fx.worktreesDir,
      opts: {
        stdSessionFactory: makeScriptedSessionFactory(
          { primary: ["```jenny\n" + VALID_CMP_JN + "```"] },
          [],
          tamperOnRun
            ? undefined
            : () => {
                const wt = ctx.state.tasks[taskId]!.worktreePath!;
                writeText(join(wt, tamperPath), tamperContent);
              },
        ),
        ...(tamperOnRun
          ? {
              stdCompilerRunner: async (args, cwd) => {
                const r = spawnSync(process.execPath, [REAL_JENNY_TS, ...args], { cwd, encoding: "utf8", windowsHide: true });
                if (args[0] === "run") {
                  writeText(join(cwd, tamperPath), tamperContent);
                }
                return { code: r.status ?? -1, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
              },
            }
          : {}),
        stdJennyScriptPath: REAL_JENNY_TS,
      },
    });
    const t = ctx.state.tasks[taskId]!;
    await stepTask(ctx, t); // PENDING -> PREPARE
    await stepTask(ctx, t); // PREPARE -> IMPLEMENTING
    await stepTask(ctx, t); // IMPLEMENTING -> FC-3 block!
    assert.equal(t.state, "BLOCKED_HUMAN", tag + " 应触发 FC-3 熔断");
    assert.equal(t.block?.gate_type, "RUNTIME_ERROR", tag);
    assert.ok((t.block?.title + " " + t.block?.evidence).includes("FC-3"), tag + ": " + JSON.stringify(t.block));
  }
});

await check("3.4 基准分支前进改了别的模块 .jni，对齐合并后 REWORK→IMPLEMENTING 不误报；真实篡改目标 .jni 仍拦截", async () => {
  const fx = createFixtureRepo("align-merge", {
    "library/std/cmp/mod.jni": VALID_CMP_JNI,
    "library/std/other/mod.jni": VALID_OTHER_JNI,
  });
  const batchId = "B-20261209-align";
  const taskId = "T-20261209-align";
  const handoffRel = "docs/handoff/" + taskId + ".md";
  addBatchToFixture(fx, frozenBatchJson(batchId, taskId), {
    [handoffRel]: "# " + taskId + "\n",
  });

  let acceptRound = 0;
  const ctx = createContext({
    root: fx.repoDir,
    batchId,
    runner: new CrossPlatformTestRunner(fx.repoDir, fx.worktreesDir, async (inp) => {
      acceptRound += 1;
      const m = /docs\/tests\/([^\s`]+_acceptance[^\s`]*\.md)/.exec(inp.prompt);
      const reportName = m?.[1] ?? "2026-12-09_align_acceptance.md";
      if (acceptRound === 1) {
        const sha = commitAcceptArtifacts(inp.cwd, taskId, handoffRel, reportName, "- **结论：** 退回返工");
        return makeReceiptResult({
          verdict: "REWORK",
          commit: sha,
          summary: "请微调实现",
          human_note: "实现小改，蓝图无问题。",
          unexpected_notes: [],
          process_friction: [],
          rework_target: "IMPLEMENTING",
          rework_items: ["把 >= 改成 >"],
        });
      }
      const sha = commitAcceptArtifacts(inp.cwd, taskId, handoffRel, reportName, "- **结论：** 已验收");
      return makeReceiptResult({
        verdict: "PASS",
        commit: sha,
        summary: "返工验收通过",
        human_note: "对齐基准并改完实现后通过。",
        unexpected_notes: [],
        process_friction: [],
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
  await stepTask(ctx, t); // PENDING -> PREPARE
  await stepTask(ctx, t); // PREPARE -> IMPLEMENTING
  await stepTask(ctx, t); // IMPLEMENTING -> PREFLIGHT

  // 在 PREFLIGHT 前推进 develop：合法修改另一个模块 library/std/other/mod.jni
  writeText(join(fx.repoDir, "library/std/other/mod.jni"), VALID_OTHER_JNI + "\n<!-- base advance -->\n");
  mustGit(fx.repoDir, ["add", "library/std/other/mod.jni"]);
  mustGit(fx.repoDir, ["commit", "-m", "docs: advance other module jni on develop"]);
  mustGit(fx.repoDir, ["push", "origin", "develop"]);

  // 继续跑完 PREFLIGHT（自动对齐合并）→ ACCEPTING(REWORK) → IMPLEMENTING(rework1) → PREFLIGHT → ACCEPTING(PASS) → MERGED
  const summary = await runBatch(ctx);
  assert.equal(summary.allDone, true, "基准推进改了其他 .jni 不应误报：" + JSON.stringify(t.block));
  assert.equal(t.state, "MERGED");
  assert.equal(acceptRound, 2);

  // 对照：若对齐合并后在工作分支真实篡改目标 .jni，runStdPreflightGate 仍拦截
  const fx2 = createFixtureRepo("align-tamper", {
    "library/std/cmp/mod.jni": VALID_CMP_JNI,
    "library/std/other/mod.jni": VALID_OTHER_JNI,
  });
  const b2 = "B-20261209-aligntamp";
  const t2 = "T-20261209-aligntamp";
  addBatchToFixture(fx2, frozenBatchJson(b2, t2), { ["docs/handoff/" + t2 + ".md"]: "# " + t2 + "\n" });
  const r2 = new CrossPlatformTestRunner(fx2.repoDir, fx2.worktreesDir, async () => { throw new Error("no"); });
  const prep2 = await r2.prepareWorkspace(t2, "origin/develop");
  writeText(join(prep2.worktreePath, "library/std/cmp/mod.jni"), VALID_CMP_JNI + "\n<!-- illegal -->\n");
  mustGit(prep2.worktreePath, ["add", "library/std/cmp/mod.jni"]);
  mustGit(prep2.worktreePath, ["commit", "-m", "[api-code] feat(std): illegal jni\n\nAgent: api-code\nTask: " + t2 + "\n"]);
  const pfEnv: GateEnv = { runner: r2, repoRoot: fx2.repoDir };
  const pfRes = await runStdPreflightGate(pfEnv, prep2.worktreePath, {
    taskId: t2,
    targetModule: "library/std/cmp/mod",
    handoffRel: "docs/handoff/" + t2 + ".md",
    baseRef: "origin/develop",
    blueprintMode: "frozen",
    jennyScriptPath: REAL_JENNY_TS,
  });
  assert.equal(pfRes.ok, false);
  assert.ok(pfRes.scopeViolations.some((v) => v.includes("library/std/cmp/mod.jni")), JSON.stringify(pfRes.scopeViolations));
});

await check("3.5 连带修复正反例：gates.ts merge-base 为空时失败关闭（不静默置空），有效 baseRef 正常通过", async () => {
  const fx = createFixtureRepo("empty-mb", { "library/std/cmp/mod.jni": VALID_CMP_JNI });
  const batchId = "B-20261209-mb";
  const taskId = "T-20261209-mb";
  const handoffRel = "docs/handoff/" + taskId + ".md";
  addBatchToFixture(fx, frozenBatchJson(batchId, taskId), { [handoffRel]: "# " + taskId + "\n" });
  const runner = new CrossPlatformTestRunner(fx.repoDir, fx.worktreesDir, async () => { throw new Error("no"); });
  const prep = await runner.prepareWorkspace(taskId, "origin/develop");
  writeText(join(prep.worktreePath, "library/std/cmp/mod.jn"), VALID_CMP_JN);
  mustGit(prep.worktreePath, ["add", "library/std/cmp/mod.jn"]);
  mustGit(prep.worktreePath, ["commit", "-m", "[api-code] feat(std): cmp\n\nAgent: api-code\nTask: " + taskId + "\n"]);

  const env: GateEnv = { runner, repoRoot: fx.repoDir };
  // 反例：不存在的 baseRef → merge-base 为空 → 失败关闭报错
  const badPf = await runStdPreflightGate(env, prep.worktreePath, {
    taskId,
    targetModule: "library/std/cmp/mod",
    handoffRel,
    baseRef: "refs/heads/nonexistent-base-ref",
    blueprintMode: "frozen",
    jennyScriptPath: REAL_JENNY_TS,
  });
  assert.equal(badPf.ok, false);
  assert.ok(badPf.scopeViolations.some((v) => v.includes("merge-base")), JSON.stringify(badPf.scopeViolations));

  const expDir = await runner.exportArchive(prep.worktreePath, "HEAD");
  const badAcc = await computeStdAcceptanceFacts(env, {
    batchId,
    task: { id: taskId, title: "mb", handoff_path: handoffRel, target_module: "library/std/cmp/mod", step0_required: false, depends_on: [] },
    targetModule: "library/std/cmp/mod",
    baseRef: "refs/heads/nonexistent-base-ref",
    branch: prep.branch,
    exportDir: expDir,
    blueprintMode: "frozen",
    jennyScriptPath: REAL_JENNY_TS,
  });
  assert.ok(badAcc.scopeViolations.some((v) => v.includes("merge-base")), JSON.stringify(badAcc.scopeViolations));

  // 正例：有效 baseRef → scopeViolations 为空
  const okAcc = await computeStdAcceptanceFacts(env, {
    batchId,
    task: { id: taskId, title: "mb", handoff_path: handoffRel, target_module: "library/std/cmp/mod", step0_required: false, depends_on: [] },
    targetModule: "library/std/cmp/mod",
    baseRef: "origin/develop",
    branch: prep.branch,
    exportDir: expDir,
    blueprintMode: "frozen",
    jennyScriptPath: REAL_JENNY_TS,
  });
  assert.deepEqual(okAcc.scopeViolations, []);
});

await check("3.6 返工端到端（F1）：首轮验收提交 docs/tests 留出探针 .jni 后 REWORK(IMPLEMENTING)，返工轮走完到 MERGED", async () => {
  const fx = createFixtureRepo("rework-probe-jni", { "library/std/cmp/mod.jni": VALID_CMP_JNI });
  const batchId = "B-20261210-rework-probe";
  const taskId = "T-20261210-rework-probe";
  const handoffRel = "docs/handoff/" + taskId + ".md";
  addBatchToFixture(fx, frozenBatchJson(batchId, taskId), { [handoffRel]: "# " + taskId + "\n" });

  let acceptRound = 0;
  const ctx = createContext({
    root: fx.repoDir,
    batchId,
    runner: new CrossPlatformTestRunner(fx.repoDir, fx.worktreesDir, async (inp) => {
      acceptRound += 1;
      const m = /docs\/tests\/([^\s`]+_acceptance[^\s`]*\.md)/.exec(inp.prompt);
      const reportName = m?.[1] ?? "2026-12-10_rework_probe_acceptance.md";
      if (acceptRound === 1) {
        const probeRel = "docs/tests/2026-12-10_rework_probe_acceptance_probes/holdout_cmp.jni";
        writeText(join(inp.cwd, probeRel), VALID_OTHER_JNI);
        mustGit(inp.cwd, ["add", probeRel]);
        const sha = commitAcceptArtifacts(inp.cwd, taskId, handoffRel, reportName, "- **结论：** 退回返工");
        return makeReceiptResult({
          verdict: "REWORK",
          commit: sha,
          summary: "请微调实现",
          human_note: "附带配对留出探针 .jni 退回修实现。",
          unexpected_notes: [],
          process_friction: [],
          rework_target: "IMPLEMENTING",
          rework_items: ["把 >= 改成 >"],
        });
      }
      const sha = commitAcceptArtifacts(inp.cwd, taskId, handoffRel, reportName, "- **结论：** 已验收");
      return makeReceiptResult({
        verdict: "PASS",
        commit: sha,
        summary: "返工复核通过",
        human_note: "探针与实现全部通过。",
        unexpected_notes: [],
        process_friction: [],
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
  assert.equal(summary.allDone, true, "提交 docs/tests 探针 .jni 后返工轮不应被误拦：" + JSON.stringify(t.block));
  assert.equal(t.state, "MERGED");
  assert.equal(acceptRound, 2);
});

await check("3.7 runStdPreflightGate(frozen) 锁死工作树脏改动与未追踪 .jni / Tapestry.toml（锁 M3）", async () => {
  const fx = createFixtureRepo("pf-dirty", { "library/std/cmp/mod.jni": VALID_CMP_JNI });
  const batchId = "B-20261210-pfdirty";
  const taskId = "T-20261210-pfdirty";
  const handoffRel = "docs/handoff/" + taskId + ".md";
  addBatchToFixture(fx, frozenBatchJson(batchId, taskId), { [handoffRel]: "# " + taskId + "\n" });

  const runner = new CrossPlatformTestRunner(fx.repoDir, fx.worktreesDir, async () => { throw new Error("no"); });
  const prep = await runner.prepareWorkspace(taskId, "origin/develop");
  const wt = prep.worktreePath;
  writeText(join(wt, "library/std/cmp/mod.jn"), VALID_CMP_JN);
  mustGit(wt, ["add", "library/std/cmp/mod.jn"]);
  mustGit(wt, ["commit", "--no-verify", "-m", "[api-code] feat(std): cmp\n\nAgent: api-code\nTask: " + taskId + "\n"]);

  const env: GateEnv = { runner, repoRoot: fx.repoDir };
  const opts = {
    taskId,
    targetModule: "library/std/cmp/mod",
    handoffRel,
    baseRef: "origin/develop",
    blueprintMode: "frozen" as const,
    jennyScriptPath: REAL_JENNY_TS,
  };
  const cleanRes = await runStdPreflightGate(env, wt, opts);
  assert.deepEqual(cleanRes.scopeViolations, [], "干净目标 .jn 应放行：" + JSON.stringify(cleanRes.scopeViolations));

  // 在嵌套新目录写入未追踪 .jni，且修改并暂存未提交的 library/std/Tapestry.toml
  writeText(join(wt, "library/std/zz_untracked/sub/sneaky.jni"), VALID_OTHER_JNI);
  writeText(join(wt, "library/std/Tapestry.toml"), '[package]\nname = "std_fixture"\nversion = "0.2.0"\n');
  mustGit(wt, ["add", "library/std/Tapestry.toml"]);
  const dirtyRes = await runStdPreflightGate(env, wt, opts);
  assert.equal(dirtyRes.ok, false);
  assert.ok(dirtyRes.scopeViolations.some((v) => v.startsWith("library/std/zz_untracked/sub/sneaky.jni")), JSON.stringify(dirtyRes.scopeViolations));
  assert.ok(dirtyRes.scopeViolations.some((v) => v.startsWith("library/std/Tapestry.toml")), JSON.stringify(dirtyRes.scopeViolations));
});

// ===========================================================================
// [4] ACCEPTING 禁 rework_target: "DESIGNING" 与 NEED_HUMAN(SPEC_RULING)
// ===========================================================================

console.log("\n[4] ACCEPTING 返工收紧与提示词模式感知");

await check("4.1 promptStdAccepting 区分 frozen 与 design 返工指令", () => {
  const dummySpec = validateBatchSpec(frozenBatchJson("B-20261209-p", "T-20261209-p")).spec!;
  const pctx = {
    agentId: "claude-acceptance",
    batchId: dummySpec.batch_id,
    task: dummySpec.tasks[0]!,
    branch: "orch/T-20261209-p",
    baseRef: "develop",
    handoffPath: dummySpec.tasks[0]!.handoff_path,
    logPath: "docs/log/tasks/T-20261209-p.md",
    notes: [],
  };
  const frozenPrompt = promptStdAccepting(pctx, {
    targetModule: "library/std/cmp/mod",
    facts: "facts",
    reportName: "r.md",
    workDir: "/tmp/w",
    accBranch: "orch/T-20261209-p-acc",
    accTip: "abc1234",
    blueprintMode: "frozen",
  });
  assert.ok(frozenPrompt.includes("严禁填写 `rework_target: \"DESIGNING\"`") && frozenPrompt.includes("SPEC_RULING"));

  const designPrompt = promptStdAccepting(pctx, {
    targetModule: "library/std/cmp/mod",
    facts: "facts",
    reportName: "r.md",
    workDir: "/tmp/w",
    accBranch: "orch/T-20261209-p-acc",
    accTip: "abc1234",
    blueprintMode: "design",
  });
  assert.ok(designPrompt.includes("退回蓝图设计线修订"));
});

await check("4.2 frozen 下验收回执误填 rework_target=DESIGNING 被拦截挂起 SPEC_RULING（绝不进 DESIGNING）", async () => {
  for (const verdict of ["REWORK", "MINOR_FIX"] as const) {
    const fx = createFixtureRepo("acc-rework-des-" + verdict, { "library/std/cmp/mod.jni": VALID_CMP_JNI });
    const batchId = "B-20261209-accdes-" + verdict.toLowerCase().replace("_", "");
    const taskId = "T-20261209-accdes-" + verdict.toLowerCase().replace("_", "");
    const handoffRel = "docs/handoff/" + taskId + ".md";
    addBatchToFixture(fx, frozenBatchJson(batchId, taskId), { [handoffRel]: "# " + taskId + "\n" });

    const ctx = createContext({
      root: fx.repoDir,
      batchId,
      runner: new CrossPlatformTestRunner(fx.repoDir, fx.worktreesDir, async (inp) => {
        const m = /docs\/tests\/([^\s`]+_acceptance[^\s`]*\.md)/.exec(inp.prompt);
        const sha = commitAcceptArtifacts(inp.cwd, taskId, handoffRel, m?.[1] ?? "r.md", "- **结论：** 退回返工");
        return makeReceiptResult({
          verdict,
          commit: sha,
          summary: "怀疑蓝图有缺陷",
          human_note: "误填了 DESIGNING",
          unexpected_notes: [],
          process_friction: [],
          rework_target: "DESIGNING",
          rework_items: ["蓝图签名需调整"],
        });
      }),
      notifier: makeSilentNotifier(),
      worktreesRoot: fx.worktreesDir,
      opts: {
        stdSessionFactory: makeScriptedSessionFactory({ primary: ["```jenny\n" + VALID_CMP_JN + "```"] }, []),
        stdJennyScriptPath: REAL_JENNY_TS,
      },
    });

    await runBatch(ctx);
    const t = ctx.state.tasks[taskId]!;
    assert.equal(t.state, "BLOCKED_HUMAN", verdict);
    assert.equal(t.block?.gate_type, "SPEC_RULING", verdict);
    assert.ok(!t.history.some((h) => h.to === "DESIGNING"), verdict + " 严禁进入 DESIGNING");
    assert.ok(!t.block?.options.some((o) => o.resume === "DESIGNING" || o.resume === "BLUEPRINT_REVIEW"), JSON.stringify(t.block?.options));
    assert.equal(t.block?.options[0]?.action, "hold");
  }
});

await check("4.3 frozen 下验收返回 NEED_HUMAN(SPEC_RULING) 正确挂起且误填 next_stage=DESIGNING 自动收口为 HOLD", async () => {
  const fx = createFixtureRepo("acc-need-human", { "library/std/cmp/mod.jni": VALID_CMP_JNI });
  const batchId = "B-20261209-accnh";
  const taskId = "T-20261209-accnh";
  const handoffRel = "docs/handoff/" + taskId + ".md";
  addBatchToFixture(fx, frozenBatchJson(batchId, taskId), { [handoffRel]: "# " + taskId + "\n" });

  const ctx = createContext({
    root: fx.repoDir,
    batchId,
    runner: new CrossPlatformTestRunner(fx.repoDir, fx.worktreesDir, async (inp) => {
      const m = /docs\/tests\/([^\s`]+_acceptance[^\s`]*\.md)/.exec(inp.prompt);
      const sha = commitAcceptArtifacts(inp.cwd, taskId, handoffRel, m?.[1] ?? "r.md", "- **结论：** 待用户裁定");
      return makeReceiptResult({
        verdict: "NEED_HUMAN",
        commit: sha,
        summary: "冻结蓝图缺少边界约定",
        human_note: "需人工修订冻结蓝图。",
        unexpected_notes: [],
        process_friction: [],
        human_gate: {
          gate_type: "SPEC_RULING",
          background: "冻结 .jni 缺少溢出语义",
          evidence: "library/std/cmp/mod.jni L5",
          options: [
            { key: "A", label: "A：人工修订冻结蓝图", pros_cons: "人工会话改完重新冻结", next_stage: "DESIGNING" },
            { key: "B", label: "B：保持蓝图仅重跑实现", pros_cons: "重跑 .jn", next_stage: "IMPLEMENTING" },
          ],
        },
      });
    }),
    notifier: makeSilentNotifier(),
    worktreesRoot: fx.worktreesDir,
    opts: {
      stdSessionFactory: makeScriptedSessionFactory({ primary: ["```jenny\n" + VALID_CMP_JN + "```"] }, []),
      stdJennyScriptPath: REAL_JENNY_TS,
    },
  });

  await runBatch(ctx);
  const t = ctx.state.tasks[taskId]!;
  assert.equal(t.state, "BLOCKED_HUMAN");
  assert.equal(t.block?.gate_type, "SPEC_RULING");
  assert.equal(t.block?.options[0]?.action, "hold", "frozen 下 next_stage=DESIGNING 必须收口为 hold");
  assert.equal(t.block?.options[1]?.resume, "IMPLEMENTING");
});

// ===========================================================================
// [5] 落盘代码卫生归一化（compiler_loop.ts + context_packer.ts CR 切行）
// ===========================================================================

console.log("\n[5] 落盘代码卫生归一化（BOM / CRLF / CR / 单尾随 LF）");

await check("5.1 normalizeJnForDisk 单元测试（BOM / CRLF / CR / 缺尾换行 / 多尾换行 / 幂等 / 空串）", () => {
  assert.equal(normalizeJnForDisk("pub fn a() -> i64 { 1 }"), "pub fn a() -> i64 { 1 }\n");
  assert.equal(normalizeJnForDisk("\uFEFFpub fn a() -> i64 {\r\n    return 1\r}\r\n\r\n"), "pub fn a() -> i64 {\n    return 1\n}\n");
  assert.equal(normalizeJnForDisk("\uFEFF\uFEFFpub fn a() -> i64 { 1 }\n\n\n"), "pub fn a() -> i64 { 1 }\n");
  assert.equal(normalizeJnForDisk("pub fn a() -> i64 { 1 }\n"), "pub fn a() -> i64 { 1 }\n");
  assert.equal(normalizeJnForDisk(""), "");
  assert.equal(normalizeJnForDisk("\uFEFF"), "");
});

await check("5.2 连带修复正反例：parseCoderReply 兼容孤立 CR 换行围栏（正例解析，未闭合 CR 围栏仍判 malformed）", () => {
  const crGood = parseCoderReply("```jenny\rpub fn f() -> i64 {\r    return 1\r}\r```");
  assert.equal(crGood.kind, "code", JSON.stringify(crGood));
  if (crGood.kind === "code") {
    assert.equal(normalizeJnForDisk(crGood.jnCode), "pub fn f() -> i64 {\n    return 1\n}\n");
  }
  const crUnclosed = parseCoderReply("```jenny\rpub fn f() -> i64 { 1 }\r");
  assert.equal(crUnclosed.kind, "malformed", JSON.stringify(crUnclosed));
});

await check("5.3 runPackedModuleCodingLoop 落盘 .jn 与留档快照 seq_001.jn 全部无 BOM、纯 LF、单尾随 \\n", async () => {
  const fx = createFixtureRepo("hygiene", { "library/std/cmp/mod.jni": VALID_CMP_JNI });
  const dirtyBody = "\uFEFFmodule std_fixture.cmp\r\n\rpub fn max_i64(a: i64, b: i64) -> i64 {\r\n    if a >= b {\r        return a\r\n    }\r\n    return b\r}\r\n\r\n";
  const dirtyReply = "```jenny\r\n" + dirtyBody + "\r\n```";

  const loopRes = await runPackedModuleCodingLoop({
    repoRoot: fx.repoDir,
    worktreePath: fx.repoDir,
    batchId: "B-20261209-hygiene",
    taskId: "T-20261209-hygiene",
    targetModule: "library/std/cmp/mod",
    primary: { label: "primary-hygiene", cli: "openai-chat", model: "mock", prefixTier: "full_skill", maxCompileHealRounds: 1, maxBlindHealRounds: 0 },
    sessionFactory: makeScriptedSessionFactory({ "primary-hygiene": [dirtyReply] }, []),
    jennyScriptPath: REAL_JENNY_TS,
  });

  assert.equal(loopRes.status, "PASSED", JSON.stringify(loopRes));
  const jnAbs = join(fx.repoDir, "library/std/cmp/mod.jn");
  const snapAbs = join(stdRunDir(fx.repoDir, "B-20261209-hygiene", "T-20261209-hygiene"), "snapshots/primary-hygiene/seq_001.jn");
  for (const [label, p] of [["目标 .jn", jnAbs], ["快照 seq_001.jn", snapAbs]] as const) {
    const buf = readFileSync(p);
    assert.ok(!(buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf), label + " 不得含 UTF-8 BOM");
    const txt = buf.toString("utf8");
    assert.ok(!txt.includes("\r"), label + " 不得含 CR");
    assert.ok(txt.endsWith("\n") && !txt.endsWith("\n\n"), label + " 必须恰好以单个 LF 结尾");
    assert.equal(txt, VALID_CMP_JN, label + " 归一化后应与标准内容逐字节一致");
  }
});

// ===========================================================================
// [6] 真实 CLI `node tools/orchestrator.ts validate` 与真实 `git commit` 钩子测试
// ===========================================================================

console.log("\n[6] 真实 CLI validate 与临时 git clone --shared 真实 git commit 钩子验证");

await check("6.1 真实 CLI node tools/orchestrator.ts validate（frozen 正例、缺 .jni 反例、空壳反例与历史 Pilot 回归）", () => {
  const fx = createFixtureRepo("real-cli", { "library/std/cmp/mod.jni": VALID_CMP_JNI });
  const okId = "B-20261209-cli-ok";
  const missId = "B-20261209-cli-miss";
  const shellId = "B-20261209-cli-shell";

  addBatchToFixture(fx, frozenBatchJson(okId, "T-20261209-cli-ok"), {
    "docs/handoff/T-20261209-cli-ok.md": "# T-20261209-cli-ok\n\n## 完成标准\n- 自检通过\n",
  });
  addBatchToFixture(
    fx,
    frozenBatchJson(missId, "T-20261209-cli-miss", { task: { target_module: "library/std/missing/mod" } }),
    { "docs/handoff/T-20261209-cli-miss.md": "# T-20261209-cli-miss\n\n## 完成标准\n- 自检通过\n" },
  );
  writeText(join(fx.repoDir, "library/std/shell/mod.jni"), SHELL_NO_TEST_JNI);
  addBatchToFixture(
    fx,
    frozenBatchJson(shellId, "T-20261209-cli-shell", { task: { target_module: "library/std/shell/mod" } }),
    { "docs/handoff/T-20261209-cli-shell.md": "# T-20261209-cli-shell\n\n## 完成标准\n- 自检通过\n" },
  );

  const runCli = (cwd: string, batchId: string) =>
    spawnSync(process.execPath, [REAL_ORCH_TS, "validate", batchId], { cwd, encoding: "utf8", windowsHide: true });

  const rOk = runCli(fx.repoDir, okId);
  assert.equal(rOk.status, 0, rOk.stdout + rOk.stderr);
  assert.ok(rOk.stdout.includes("validate 通过") && rOk.stdout.includes("frozen"), rOk.stdout);

  const rMiss = runCli(fx.repoDir, missId);
  assert.equal(rMiss.status, 1, rMiss.stdout + rMiss.stderr);
  assert.ok((rMiss.stdout + rMiss.stderr).includes("library/std/missing/mod.jni"), rMiss.stdout + rMiss.stderr);

  const rShell = runCli(fx.repoDir, shellId);
  assert.equal(rShell.status, 1, rShell.stdout + rShell.stderr);
  assert.ok((rShell.stdout + rShell.stderr).includes("FC-1"), rShell.stdout + rShell.stderr);

  // 真实仓库历史批次 B-20261208-orch-std-4-pilot 100% 兼容（在含 .git 的工作树内执行）
  if (existsSync(join(REPO_ROOT, ".git"))) {
    const rPilot = runCli(REPO_ROOT, "B-20261208-orch-std-4-pilot");
    assert.equal(rPilot.status, 0, rPilot.stdout + rPilot.stderr);
    assert.ok(rPilot.stdout.includes("validate 通过") && rPilot.stdout.includes("design"), rPilot.stdout);
  }
});

await check("6.2 真实 git commit 触发 pre-commit 钩子（非 -acc 分支，手动提交路径，拦截 .jni/Tapestry.toml/mod.jni/CHECKLIST.md 并放行目标 .jn）", () => {
  const fx = createFixtureRepo("real-hook", {
    "library/std/cmp/mod.jni": VALID_CMP_JNI,
    "library/std/cmp/mod.jn": VALID_CMP_JN,
  });
  const taskId = "T-20261209-frozen-hook";
  mustGit(fx.repoDir, ["checkout", "-b", "orch/" + taskId]);

  // 写入最小壳 pre-commit 指向本树真实 tools/preflight.ts --hook pre-commit（兼容未提交态与 git archive 导出副本）
  const hooksDir = join(fx.baseDir, "hooks");
  mkdirSync(hooksDir, { recursive: true });
  const preCommitPath = join(hooksDir, "pre-commit");
  writeText(
    preCommitPath,
    `#!/bin/sh\nexec "${process.execPath.replace(/\\/g, "/")}" "${REAL_PREFLIGHT_TS.replace(/\\/g, "/")}" --hook pre-commit\n`,
  );
  if (process.platform !== "win32") {
    spawnSync("chmod", ["+x", preCommitPath], { windowsHide: true });
  }
  mustGit(fx.repoDir, ["config", "core.hooksPath", hooksDir.replace(/\\/g, "/")]);

  // 验证 jenny-std-frozen.json 与 jenny-std-design.json 互斥清理及写入
  writeStdDesignContext(fx.repoDir, { task: taskId, handoff: "docs/handoff/" + taskId + ".md", targetModule: "library/std/cmp/mod", tip: "HEAD" });
  const baseTip = mustGit(fx.repoDir, ["rev-parse", "HEAD"]).trim();
  writeStdFrozenContext(fx.repoDir, {
    task: taskId,
    handoff: "docs/handoff/" + taskId + ".md",
    targetModule: "library/std/cmp/mod",
    baseTip,
  });
  assert.ok(readStdFrozenContext(fx.repoDir) !== null, STD_FROZEN_CONTEXT_FILE + " 应已写入");
  assert.equal(readStdDesignContext(fx.repoDir), null, "写入 " + STD_FROZEN_CONTEXT_FILE + " 须自动清除互斥的 " + STD_DESIGN_CONTEXT_FILE);

  const tryCommit = (msg: string) =>
    spawnSync(
      "git",
      ["commit", "-m", "[agy-code] feat(std): " + msg + "\n\nAgent: agy-code\nTask: " + taskId + "\n"],
      { cwd: fx.repoDir, encoding: "utf8", windowsHide: true, env: { ...process.env, JENNY_SKIP_HOOKS: "" } },
    );

  // 反例 1：篡改目标 .jni → 被真实 pre-commit 拒绝
  const cmpJniPath = join(fx.repoDir, "library/std/cmp/mod.jni");
  const origCmpJni = readFileSync(cmpJniPath, "utf8");
  writeFileSync(cmpJniPath, origCmpJni + "\n// tampered\n", "utf8");
  mustGit(fx.repoDir, ["add", "library/std/cmp/mod.jni"]);
  const c1 = tryCommit("tamper cmp.jni");
  assert.notEqual(c1.status, 0, "篡改目标 .jni 应被 pre-commit 拦截");
  assert.ok((c1.stdout + c1.stderr).includes("frozen"), c1.stdout + c1.stderr);
  mustGit(fx.repoDir, ["reset", "HEAD", "--", "library/std/cmp/mod.jni"]);
  writeFileSync(cmpJniPath, origCmpJni, "utf8");

  // 反例 2：篡改 library/std/Tapestry.toml → 被真实 pre-commit 拒绝
  const tapPath = join(fx.repoDir, "library/std/Tapestry.toml");
  const origTap = readFileSync(tapPath, "utf8");
  writeFileSync(tapPath, origTap + "\n# tampered\n", "utf8");
  mustGit(fx.repoDir, ["add", "library/std/Tapestry.toml"]);
  const c2 = tryCommit("tamper Tapestry.toml");
  assert.notEqual(c2.status, 0, "篡改 Tapestry.toml 应被 pre-commit 拦截");
  assert.ok((c2.stdout + c2.stderr).includes("Tapestry.toml"), c2.stdout + c2.stderr);
  mustGit(fx.repoDir, ["reset", "HEAD", "--", "library/std/Tapestry.toml"]);
  writeFileSync(tapPath, origTap, "utf8");

  // 反例 3：篡改 library/std/mod.jni → 被真实 pre-commit 拒绝
  const modJniPath = join(fx.repoDir, "library/std/mod.jni");
  const origModJni = readFileSync(modJniPath, "utf8");
  writeFileSync(modJniPath, origModJni + "\n// tampered\n", "utf8");
  mustGit(fx.repoDir, ["add", "library/std/mod.jni"]);
  const c3 = tryCommit("tamper mod.jni");
  assert.notEqual(c3.status, 0, "篡改 mod.jni 应被 pre-commit 拦截");
  mustGit(fx.repoDir, ["reset", "HEAD", "--", "library/std/mod.jni"]);
  writeFileSync(modJniPath, origModJni, "utf8");

  // 反例 4：篡改 library/std/CHECKLIST.md → 被真实 pre-commit 拒绝
  const chkPath = join(fx.repoDir, "library/std/CHECKLIST.md");
  const origChk = readFileSync(chkPath, "utf8");
  writeFileSync(chkPath, origChk + "\n- tampered\n", "utf8");
  mustGit(fx.repoDir, ["add", "library/std/CHECKLIST.md"]);
  const c4 = tryCommit("tamper CHECKLIST.md");
  assert.notEqual(c4.status, 0, "篡改 CHECKLIST.md 应被 pre-commit 拦截");
  mustGit(fx.repoDir, ["reset", "HEAD", "--", "library/std/CHECKLIST.md"]);
  writeFileSync(chkPath, origChk, "utf8");

  // 正例 1：暂存验收探针 docs/tests/**/*.jni → 真实 pre-commit 放行
  const probeRel = "docs/tests/2026-12-10_hook_probes/holdout.jni";
  writeText(join(fx.repoDir, probeRel), VALID_OTHER_JNI);
  mustGit(fx.repoDir, ["add", probeRel]);
  const cProbeOk = tryCommit("add holdout probe jni");
  assert.equal(cProbeOk.status, 0, "验收探针 docs/tests/**/*.jni 应放行：" + cProbeOk.stdout + cProbeOk.stderr);

  // 正例 2：仅修改目标 <target_module>.jn → 真实 git commit 放行通过
  const cmpJnPath = join(fx.repoDir, "library/std/cmp/mod.jn");
  const origCmpJn = readFileSync(cmpJnPath, "utf8");
  writeFileSync(cmpJnPath, origCmpJn.trimEnd() + "\n// hook test ok\n", "utf8");
  mustGit(fx.repoDir, ["add", "library/std/cmp/mod.jn"]);
  const cOk = tryCommit("update cmp.jn");
  assert.equal(cOk.status, 0, "仅修改目标 .jn 应放行：" + cOk.stdout + cOk.stderr);
});

// ===========================================================================
// 清理与汇总
// ===========================================================================

for (const d of tmpRoots) {
  rmSync(d, { recursive: true, force: true });
}

console.log(`\n总计：${passed} 通过，${failed} 失败`);
if (failed > 0) process.exit(1);
