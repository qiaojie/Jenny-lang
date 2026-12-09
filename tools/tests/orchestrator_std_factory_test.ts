// ============================================================================
// orchestrator_std_factory_test —— Orch-Std-3 全链路跨平台集成测试
//
// 零 /bin/sh、零 bash、零 POSIX tar 依赖：全程纯 Node process.execPath + git，
// Windows 与 Linux 原生一键运行。
//
// 覆盖矩阵（docs/handoff/T-20261201-orch-std-3-pipeline-corpus.md §2.6 #2）：
//   1. 完整正向流水线：PENDING -> PREPARE -> DESIGNING(confirm_blueprint) -> BLUEPRINT_REVIEW
//      -> decide -> IMPLEMENTING(primary+shadow) -> PREFLIGHT(含 std_test_cmd) -> ACCEPTING(含 friction_items)
//      -> MERGED + 自动 exportBatchCorpus 5 产物 + plan_sync openai-chat 汇总；
//   2. DESIGNING 越界写 .jn / FC-1 空壳 .jni 拦截 + 真实 git commit 触发 pre-commit 钩子拒绝与清除后放行；
//   3. IMPLEMENTING REPORT_ISSUE -> BLOCKED_HUMAN（含 friction_events 收录与非 MERGED 不入 SFT）；
//   4. ACCEPTING REWORK 精确分流：rework_target="DESIGNING" 与 rework_target="IMPLEMENTING"
//      （验证 -rework<N> 不覆盖首轮 seq_001.jn 且返工轮默认不重跑影子矩阵）；
//   5. FC-5 范围守卫在 PREFLIGHT 拦截篡改 compiler/；
//   6. 防污染铁律（未 MERGED 与 benchmarks/seed_10/ 禁入 SFT / DPO chosen_jn）+ 真实 CLI export-corpus 逐字节幂等；
//   7. compiler 缺省工作流回归锁（PREPARE -> STEP0_IMPL，100% 零变化）。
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
import { initLedgerSeq } from "../ledger_seq.ts";
import { git } from "../lib/git_exec.ts";
import {
  STD_DESIGN_CONTEXT_FILE,
  checkStdFactoryTaskScope,
  readStdDesignContext,
  removeStdDesignContext,
  writeStdDesignContext,
} from "../orchestrator/accept_rules.ts";
import type { SessionFactoryFn } from "../orchestrator/compiler_loop.ts";
import { runStdBlueprintGate } from "../orchestrator/gates.ts";
import { formatTaskUsageTotals } from "../orchestrator/plan_sync.ts";
import type { ChatMessage, ChatTurnResult, PackedCoderSession } from "../orchestrator/runner_chat.ts";
import {
  createContext,
  decideTask,
  retryTask,
  runBatch,
  stepTask,
} from "../orchestrator/state_machine.ts";
import {
  appendAttemptRecord,
  exportBatchCorpus,
  readTaskAttempts,
  stdRunDir,
  writeAttemptSnapshot,
} from "../orchestrator/std_telemetry.ts";
import { Store } from "../orchestrator/store.ts";
import {
  WORK_BRANCH_RE,
  type AgentReceipt,
  type BatchSpec,
  type BatchState,
  type Notifier,
  type RunAgentOpts,
  type RunAgentResult,
  type WorkerRunner,
} from "../orchestrator/types.ts";

// 进程级 git 环境隔离（T-20261209-v0-2-friction，与 preflight_hooks_tickets_test.ts 8aeb2226 同法）：编排器给验收子进程注入
// GIT_CONFIG_COUNT/KEY_n/VALUE_n（core.hooksPath 指向验收 worktree 钩子），这些变量优先于夹具仓库自己写的 core.hooksPath，
// 曾让 2.1“真实 git commit 拒绝暂存 .jn”在验收会话里误报（B-20261205-spec-clean-cutover、B-20261206-std-lightweight-runner）。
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
  "# std.cmp 蓝图",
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

const BROKEN_COMPILE_JN = [
  "module std_fixture.cmp",
  "",
  "pub fn max_i64(a: i64, b: i64) -> i64 {",
  "    let bad = a + b",
  "    return bad",
  "}",
  "",
].join("\n");

const WRONG_LOGIC_JN = [
  "module std_fixture.cmp",
  "",
  "pub fn max_i64(a: i64, b: i64) -> i64 {",
  "    return a",
  "}",
  "",
].join("\n");

const EMPTY_SHELL_JNI = [
  "# 空壳蓝图（缺少 jenny_test）",
  "",
  "```jenny_decl",
  "module std_fixture.cmp",
  "",
  "pub fn max_i64(a: i64, b: i64) -> i64",
  "```",
  "",
].join("\n");

interface FixtureRepo {
  readonly baseDir: string;
  readonly originDir: string;
  readonly repoDir: string;
  readonly worktreesDir: string;
}

function createFixtureRepo(label: string): FixtureRepo {
  const baseDir = trackTmp("jenny_std_orch_" + label + "_");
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

  // 协作规范 §1（供 preflight 检查提交标记与 Agent ID）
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
      "| `human` | — | — | 人工 | |",
      "",
    ].join("\n"),
  );

  writeText(
    join(repoDir, "docs/ledger/ai_friction.md"),
    [
      "# AI 编码摩擦台账",
      "",
      "| 编号 | 类别 | 摘要 | 状态 |",
      "| :--- | :--- | :--- | :--- |",
      "",
    ].join("\n"),
  );

  // 最小 Skill 与语法卡夹具（供 context_packer buildModuleContextPack 使用）
  writeText(join(repoDir, ".agents/skills/jenny-coding/SKILL.md"), "# Jenny Skill\nUse Jenny syntax.\n");
  writeText(join(repoDir, ".agents/skills/jenny-coding/references/memory_domains.md"), "# Memory Domains\nno gc in std.\n");
  writeText(join(repoDir, ".agents/skills/jenny-coding/references/builtins_and_stdlib.md"), "# Builtins\ni64 bool\n");
  writeText(join(repoDir, "benchmarks/eval/jenny_syntax_card.md"), "# Syntax Card\npub fn f(x: i64) -> i64\n");

  writeText(
    join(repoDir, "library/std/Tapestry.toml"),
    ['[package]', 'name = "std_fixture"', 'version = "0.1.0"', ''].join("\n"),
  );
  writeText(join(repoDir, "library/std/CHECKLIST.md"), "# std CHECKLIST\n");

  // 最小 compiler/src/jenny.ts 垫片：四项真值源 *-check 返回 0；check/run 委托真实编译器！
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

  mustGit(repoDir, ["add", "-A"]);
  mustGit(repoDir, ["commit", "-m", "chore: init fixture repo"]);
  mustGit(repoDir, ["push", "-u", "origin", "develop"]);
  return { baseDir, originDir, repoDir, worktreesDir };
}

function addBatchToFixture(
  fx: FixtureRepo,
  spec: BatchSpec,
  handoffs: Record<string, string>,
): void {
  const bdir = join(fx.repoDir, "docs/orchestrator/batches", spec.batch_id);
  writeText(join(bdir, "batch.json"), JSON.stringify(spec, null, 2) + "\n");
  writeText(
    join(bdir, "plan.md"),
    [
      "# 批次 `" + spec.batch_id + "`",
      "",
      "### 1. 任务总表",
      "<!-- ORCH:BEGIN:tasks -->",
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
  mustGit(fx.repoDir, ["commit", "-m", "docs: add batch " + spec.batch_id]);
  mustGit(fx.repoDir, ["push", "origin", "develop"]);
}

/** 跨平台测试用 WorkerRunner（纯 git + Node fs，零 /bin/sh、零 tar） */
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
    const dir = trackTmp("jenny_export_");
    // 纯 git clone + checkout + 删除 .git，Windows/Linux 完全原生，零 POSIX tar 依赖
    mustGit(this.repoRoot, ["clone", "--no-hardlinks", "--quiet", worktreePath, dir]);
    mustGit(dir, ["checkout", "--detach", "--quiet", rev]);
    rmSync(join(dir, ".git"), { recursive: true, force: true });
    return dir;
  }

  async pushWorkBranch(worktreePath: string, branch: string): Promise<void> {
    if (!WORK_BRANCH_RE.test(branch)) {
      throw new Error("非法工作分支：" + branch);
    }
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
  return {
    async send() {
      return { ok: true };
    },
  };
}

function makeScriptedSessionFactory(
  scripts: Record<string, readonly string[]>,
  seenLabels: string[],
  seenPrompts?: Map<string, string[]>,
): SessionFactoryFn {
  return (spec): PackedCoderSession => {
    seenLabels.push(spec.label);
    const replies = scripts[spec.label] ?? scripts[spec.role] ?? [];
    let idx = 0;
    const messages: ChatMessage[] = [{ role: "system", content: spec.systemPrompt }];
    return {
      sendTurn: async (userMsg: string): Promise<ChatTurnResult> => {
        if (seenPrompts !== undefined) {
          const arr = seenPrompts.get(spec.label) ?? [];
          arr.push(userMsg);
          seenPrompts.set(spec.label, arr);
        }
        messages.push({ role: "user", content: userMsg });
        const content = replies[Math.min(idx, replies.length - 1)] ?? "";
        idx += 1;
        messages.push({ role: "assistant", content });
        return {
          ok: true,
          rawReplyText: content,
          messagesSnapshot: [...messages],
          usage: {
            input_tokens: 200,
            output_tokens: 100,
            thinking_tokens: 0,
            cache_read_tokens: idx > 1 ? 100 : 0,
            cache_creation_tokens: 0,
            total_tokens: 300,
          },
          costUsd: 0.002,
          modelVersion: spec.model + "-v1",
          latencyMs: 5,
        };
      },
      close: () => undefined,
    };
  };
}

function commitInDir(cwd: string, agentId: string, taskId: string, subject: string, paths: string[]): string {
  mustGit(cwd, ["add", "-A", "--", ...paths]);
  const msg = `[${agentId}] ${subject}\n\nAgent: ${agentId}\nTask: ${taskId}\n`;
  mustGit(cwd, ["-c", "user.name=Test Agent", "-c", "user.email=agent@jenny.invalid", "commit", "--no-verify", "-m", msg]);
  return mustGit(cwd, ["rev-parse", "--short", "HEAD"]).trim();
}

// ===========================================================================
// 1. 完整正向流水线（含 BLUEPRINT_REVIEW、影子矩阵、std_test_cmd、friction_items、MERGED 自动导语料）
// ===========================================================================
console.log("\n[1] 完整正向 std_factory 流水线（PENDING -> ... -> MERGED + 自动 export-corpus）");

await check("1.1 全流程跑通并自动产出 5 个语料与指标文件", async () => {
  const fx = createFixtureRepo("full_e2e");
  const taskId = "T-20261201-std-cmp-e2e";
  const batchId = "B-20261201-std-e2e";
  const targetMod = "library/std/cmp/mod";
  const stdTestMarkerDir = trackTmp("jenny_std_test_markers_");
  const stdTestScript = join(stdTestMarkerDir, "std_test_hook.mjs");
  writeText(
    stdTestScript,
    [
      'import { writeFileSync } from "node:fs";',
      'import { join } from "node:path";',
      `const markerDir = ${JSON.stringify(stdTestMarkerDir)};`,
      'const stage = process.env.JENNY_STD_STAGE || "none";',
      'const mod = process.env.JENNY_STD_TARGET_MODULE || "none";',
      'writeFileSync(join(markerDir, `stage_${stage}.txt`), `${stage}|${mod}|${process.argv.slice(2).join(" ")}`, "utf8");',
      'console.log("std_test_cmd ok:", stage, mod);',
      "",
    ].join("\n"),
  );

  const spec: BatchSpec = {
    batch_id: batchId,
    workflow: "std_factory",
    base_branch: "origin/develop",
    mode: "serial",
    auto_push_work_branch: true,
    auto_merge_develop: true,
    auto_push_develop: false,
    defaults: {
      impl_cli: "openai-chat",
      impl_agent_id: "api-code",
      impl_model: "qwen3-coder-32b",
      impl_api_base_url: "http://127.0.0.1:11434/v1",
      impl_temperature: 0,
      design_cli: "agy",
      design_agent_id: "agy-design",
      design_model: "gemini-4-neon-high",
      accept_cli: "claude",
      accept_agent_id: "claude-acceptance",
      accept_model: "opus-5.5-high",
      prefix_tier: "syntax_card",
      max_preflight_retries: 2,
      max_auto_rework: 1,
      max_rework_rounds: 3,
      impl_timeout_sec: 120,
      accept_timeout_sec: 120,
      max_compile_heal_rounds: 2,
      max_blind_heal_rounds: 1,
      std_test_cmd: `node "${stdTestScript}" {stage} {target_module} {task_id}`,
      impl_matrix: [
        {
          label: "shadow-small",
          cli: "openai-chat",
          model: "qwen3-8b",
          api_base_url: "http://127.0.0.1:11434/v1",
          prefix_tier: "syntax_card",
        },
      ],
    },
    tasks: [
      {
        id: taskId,
        title: "实现 std.cmp 最小模块",
        handoff_path: "docs/handoff/" + taskId + ".md",
        step0_required: false,
        depends_on: [],
        target_module: targetMod,
        confirm_blueprint: true,
      },
    ],
  };

  addBatchToFixture(fx, spec, {
    ["docs/handoff/" + taskId + ".md"]: `# ${taskId}\n\n- **来自 / 交给：** agy-design -> api-code -> claude-acceptance\n`,
  });

  const seenAgentStages: string[] = [];
  const seenCoderLabels: string[] = [];
  const corpusOutDir = join(fx.baseDir, "corpus_out");

  const runner = new CrossPlatformTestRunner(fx.repoDir, fx.worktreesDir, async (inp) => {
    const stage = inp.tag?.stage ?? "UNKNOWN";
    seenAgentStages.push(stage);
    if (stage === "DESIGNING") {
      // 确认 DESIGNING 上下文已写入 worktree gitdir
      const designCtx = readStdDesignContext(inp.cwd);
      assert.ok(designCtx !== null && designCtx.targetModule === targetMod, "DESIGNING 阶段须存在 jenny-std-design.json");
      writeText(join(inp.cwd, targetMod + ".jni"), VALID_CMP_JNI);
      const sha = commitInDir(inp.cwd, "agy-design", taskId, "feat(std): 设计 std.cmp 蓝图", [targetMod + ".jni"]);
      const receipt: AgentReceipt = {
        verdict: "PASS",
        commit: sha,
        summary: "完成 std.cmp 蓝图与隐藏测试",
        human_note: "已写出 std.cmp 蓝图声明与隐藏测试并通过检查。",
        unexpected_notes: [],
        process_friction: [],
      };
      return { code: 0, receipt, rawLogPath: "", sessionId: "sess-design-1" };
    }
    if (stage === "ACCEPTING") {
      assert.ok(inp.prompt.includes("AI 编码器实测指标"), "验收提示词应注入主控编码器指标事实块");
      const repPath = "docs/tests/2026-12-01_std_cmp_e2e_acceptance.md";
      writeText(join(inp.cwd, repPath), "# 验收报告\n\n通过。\n");
      const hpAbs = join(inp.cwd, "docs/handoff/" + taskId + ".md");
      writeText(hpAbs, readFileSync(hpAbs, "utf8") + "\n## 验收结论\n\n- **结论：** 已验收\n");
      const sha = commitInDir(inp.cwd, "claude-acceptance", taskId, "docs(tests): std.cmp 验收通过", [repPath, "docs/handoff/" + taskId + ".md"]);
      const receipt: AgentReceipt = {
        verdict: "PASS",
        commit: sha,
        summary: "std.cmp 蓝图与实现双向审查通过",
        human_note: "蓝图契约严密，实现与留出探针全过。",
        unexpected_notes: [],
        process_friction: [],
        friction_items: [
          {
            category: "DIAG_RECIPE_WEAK",
            summary: "初稿误用 let 关键字后诊断提示可再简明",
            diag_codes: ["E0001"],
            root_cause: "模型迁移 Rust 习惯",
          },
        ],
      };
      return { code: 0, receipt, rawLogPath: "", sessionId: "sess-acc-1" };
    }
    throw new Error("未预期的阶段调用：" + stage);
  });

  const sessionFactory = makeScriptedSessionFactory(
    {
      "primary-openai-chat-qwen3-coder-32b": [
        "```jenny\n" + BROKEN_COMPILE_JN + "```",
        "```jenny\n" + VALID_CMP_JN + "```",
      ],
      "shadow-small": [
        "```jenny\n" + WRONG_LOGIC_JN + "```",
      ],
    },
    seenCoderLabels,
  );

  const ctx = createContext({
    root: fx.repoDir,
    batchId,
    runner,
    notifier: makeSilentNotifier(),
    worktreesRoot: fx.worktreesDir,
    opts: {
      skipFetch: true,
      stdSessionFactory: sessionFactory,
      stdCorpusOutDir: corpusOutDir,
    },
  });

  // 第一段：停在 BLUEPRINT_REVIEW
  const run1 = await runBatch(ctx);
  assert.equal(run1.allDone, false);
  assert.equal(run1.at?.state, "BLUEPRINT_REVIEW");
  const tAfterDesign = ctx.state.tasks[taskId]!;
  assert.equal(tAfterDesign.state, "BLUEPRINT_REVIEW");
  assert.equal(readStdDesignContext(tAfterDesign.worktreePath!), null, "离开 DESIGNING 后必须清除 jenny-std-design.json");

  // 人工 decide A 放行至 IMPLEMENTING -> PREFLIGHT -> ACCEPTING -> MERGED
  const decRes = await decideTask(ctx, taskId, { choice: "A", note: "蓝图通过" }, { run: true });
  assert.equal(decRes.ok, true);
  assert.equal(decRes.summary?.allDone, true);
  assert.equal(ctx.state.tasks[taskId]!.state, "MERGED");
  assert.deepEqual(seenAgentStages, ["DESIGNING", "ACCEPTING"]);
  assert.ok(seenCoderLabels.includes("primary-openai-chat-qwen3-coder-32b"));
  assert.ok(seenCoderLabels.includes("shadow-small"));

  // 验证 std_test_cmd 在 preflight 与 accepting 两阶段均被调用且变量替换正确
  assert.equal(existsSync(join(stdTestMarkerDir, "stage_preflight.txt")), true);
  assert.equal(existsSync(join(stdTestMarkerDir, "stage_accepting.txt")), true);
  assert.ok(readFileSync(join(stdTestMarkerDir, "stage_preflight.txt"), "utf8").includes(`preflight|${targetMod}|preflight ${targetMod} ${taskId}`));
  assert.ok(readFileSync(join(stdTestMarkerDir, "stage_accepting.txt"), "utf8").includes(`accepting|${targetMod}|accepting ${targetMod} ${taskId}`));

  // 验证 plan_sync.ts formatTaskUsageTotals 包含 openai-chat 消耗
  const usageLine = formatTaskUsageTotals(ctx.state.tasks[taskId]!);
  assert.ok(usageLine.includes("openai-chat"), "formatTaskUsageTotals 必须统计 openai-chat：" + usageLine);

  // 验证 MERGED 后自动触发 exportBatchCorpus 产出 5 个文件
  const sftFile = join(corpusOutDir, "sft_blueprint_impl.jsonl");
  const trajFile = join(corpusOutDir, "traj_self_heal.jsonl");
  const dpoFile = join(corpusOutDir, "pref_dpo_pairs.jsonl");
  const fricFile = join(corpusOutDir, "friction_events.jsonl");
  const metricsFile = join(corpusOutDir, "batch_ai_metrics.md");
  for (const f of [sftFile, trajFile, dpoFile, fricFile, metricsFile]) {
    assert.equal(existsSync(f), true, "应自动产出语料文件：" + f);
  }
  const sftRows = readFileSync(sftFile, "utf8").trim().split("\n").map((l) => JSON.parse(l) as Record<string, unknown>);
  assert.equal(sftRows.length, 1);
  assert.equal(sftRows[0]!["target_module"], targetMod);
  assert.ok(String(sftRows[0]!["accepted_impl_jn"]).includes("max_i64"));
  assert.ok(!String(sftRows[0]!["blueprint_decl_md"]).includes("jenny_test"), "SFT blueprint_decl_md 不得泄露 jenny_test");

  const trajRows = readFileSync(trajFile, "utf8").trim().split("\n").map((l) => JSON.parse(l) as Record<string, unknown>);
  assert.equal(trajRows.length, 1);
  assert.equal(trajRows[0]!["final_accepted"], true);

  const dpoRows = readFileSync(dpoFile, "utf8").trim().split("\n").map((l) => JSON.parse(l) as Record<string, unknown>);
  assert.ok(dpoRows.length >= 2, "应包含主编码器 check 失败对与影子模型 hidden_test 失败对，实得 " + dpoRows.length);
  assert.ok(dpoRows.some((r) => r["failure_stage"] === "check"));
  assert.ok(dpoRows.some((r) => r["failure_stage"] === "hidden_test"));

  const fricRows = readFileSync(fricFile, "utf8").trim().split("\n").map((l) => JSON.parse(l) as Record<string, unknown>);
  assert.equal(fricRows.length, 1);
  assert.equal(fricRows[0]!["source"], "acceptance_friction");
  assert.equal(fricRows[0]!["category"], "DIAG_RECIPE_WEAK");

  const metricsMd = readFileSync(metricsFile, "utf8");
  assert.ok(metricsMd.includes("primary-openai-chat-qwen3-coder-32b"));
  assert.ok(metricsMd.includes("shadow-small"));
});

// ===========================================================================
// 2. DESIGNING 守卫（FC-1 空壳拦截 + 写 .jn 拦截 + 真实 git commit 触发 pre-commit）
// ===========================================================================
console.log("\n[2] DESIGNING 写范围守卫、FC-1 蓝图门禁与真实 git commit pre-commit 钩子");

await check("2.1 真实 git commit 在存在 jenny-std-design.json 时拒绝暂存 .jn，移除后放行", () => {
  const fx = createFixtureRepo("precommit_hook");
  const hooksDir = join(fx.baseDir, "hooks");
  mkdirSync(hooksDir, { recursive: true });
  const preCommitPath = join(hooksDir, "pre-commit");
  const nodeExecPosix = process.execPath.replace(/\\/g, "/");
  const preflightPosix = REAL_PREFLIGHT_TS.replace(/\\/g, "/");
  writeText(
    preCommitPath,
    `#!/bin/sh\nexec "${nodeExecPosix}" "${preflightPosix}" --hook pre-commit\n`,
  );
  // Windows Git Bash / Linux 均需可执行位
  if (process.platform !== "win32") {
    spawnSync("chmod", ["+x", preCommitPath], { windowsHide: true });
  }
  mustGit(fx.repoDir, ["config", "core.hooksPath", hooksDir.replace(/\\/g, "/")]);

  const tip = mustGit(fx.repoDir, ["rev-parse", "HEAD"]).trim();
  const targetMod = "library/std/cmp/mod";
  writeStdDesignContext(fx.repoDir, {
    task: "T-20261201-std-hook",
    handoff: "docs/handoff/T-20261201-std-hook.md",
    targetModule: targetMod,
    tip,
  });

  // 试图提交 .jn → 必须被 pre-commit 当场拒绝
  writeText(join(fx.repoDir, targetMod + ".jn"), VALID_CMP_JN);
  mustGit(fx.repoDir, ["add", targetMod + ".jn"]);
  const badCommit = spawnSync("git", ["commit", "-m", "[agy-design] feat(std): illegal jn"], {
    cwd: fx.repoDir,
    encoding: "utf8",
    windowsHide: true,
    env: { ...process.env, JENNY_SKIP_HOOKS: "" },
  });
  assert.notEqual(badCommit.status, 0, "DESIGNING 阶段暂存 .jn 必须被 pre-commit 拒绝");
  assert.ok(
    (badCommit.stderr + badCommit.stdout).includes("DESIGNING 阶段写入越界"),
    "报错应含 DESIGNING 阶段写入越界：" + badCommit.stderr,
  );

  // 撤销 .jn 暂存，改暂存合法 .jni → 必须放行
  mustGit(fx.repoDir, ["reset", "-q", "HEAD", "--", targetMod + ".jn"]);
  rmSync(join(fx.repoDir, targetMod + ".jn"), { force: true });
  writeText(join(fx.repoDir, targetMod + ".jni"), VALID_CMP_JNI);
  mustGit(fx.repoDir, ["add", targetMod + ".jni"]);
  const okJniCommit = spawnSync("git", ["commit", "-m", "[agy-design] feat(std): valid jni"], {
    cwd: fx.repoDir,
    encoding: "utf8",
    windowsHide: true,
    env: { ...process.env, JENNY_SKIP_HOOKS: "" },
  });
  assert.equal(okJniCommit.status, 0, "DESIGNING 阶段提交合法 .jni 应放行：" + okJniCommit.stderr);

  // 清除 DESIGNING 上下文后，提交 .jn 必须放行
  removeStdDesignContext(fx.repoDir);
  assert.equal(readStdDesignContext(fx.repoDir), null);
  writeText(join(fx.repoDir, targetMod + ".jn"), VALID_CMP_JN);
  mustGit(fx.repoDir, ["add", targetMod + ".jn"]);
  const okJnCommit = spawnSync("git", ["commit", "-m", "[api-code] feat(std): valid jn"], {
    cwd: fx.repoDir,
    encoding: "utf8",
    windowsHide: true,
    env: { ...process.env, JENNY_SKIP_HOOKS: "" },
  });
  assert.equal(okJnCommit.status, 0, "移除 " + STD_DESIGN_CONTEXT_FILE + " 后提交 .jn 应放行：" + okJnCommit.stderr);
});

await check("2.2 runStdBlueprintGate 拦截空壳 .jni（FC-1）与非法 .jn 文件", async () => {
  const fx = createFixtureRepo("bp_gate");
  const startTip = mustGit(fx.repoDir, ["rev-parse", "HEAD"]).trim();
  const targetMod = "library/std/cmp/mod";
  const dummyRunner = new CrossPlatformTestRunner(fx.repoDir, fx.worktreesDir, async () => {
    throw new Error("unused");
  });

  // 空壳蓝图（无 jenny_test）
  writeText(join(fx.repoDir, targetMod + ".jni"), EMPTY_SHELL_JNI);
  commitInDir(fx.repoDir, "agy-design", "T-20261201-bp-gate", "feat(std): empty shell", [targetMod + ".jni"]);
  const res1 = await runStdBlueprintGate(
    { runner: dummyRunner, repoRoot: fx.repoDir },
    fx.repoDir,
    { taskId: "T-20261201-bp-gate", targetModule: targetMod, startTip },
  );
  assert.equal(res1.ok, false);
  assert.equal(res1.fc1Ok, false, "缺 jenny_test 必须触发 FC-1 拦截");

  // 补齐合法蓝图但偷写未提交的 .jn
  writeText(join(fx.repoDir, targetMod + ".jni"), VALID_CMP_JNI);
  commitInDir(fx.repoDir, "agy-design", "T-20261201-bp-gate", "feat(std): valid jni", [targetMod + ".jni"]);
  writeText(join(fx.repoDir, targetMod + ".jn"), VALID_CMP_JN);
  const res2 = await runStdBlueprintGate(
    { runner: dummyRunner, repoRoot: fx.repoDir },
    fx.repoDir,
    { taskId: "T-20261201-bp-gate", targetModule: targetMod, startTip },
  );
  assert.equal(res2.ok, false);
  assert.equal(res2.jnExists, true, "存在目标 .jn 必须拦截");

  // 删除 .jn 后蓝图门禁通过
  rmSync(join(fx.repoDir, targetMod + ".jn"), { force: true });
  const res3 = await runStdBlueprintGate(
    { runner: dummyRunner, repoRoot: fx.repoDir },
    fx.repoDir,
    { taskId: "T-20261201-bp-gate", targetModule: targetMod, startTip },
  );
  assert.equal(res3.ok, true, "合法蓝图且无 .jn 应通过：" + res3.summary);
});

// ===========================================================================
// 3. IMPLEMENTING REPORT_ISSUE -> BLOCKED_HUMAN
// ===========================================================================
console.log("\n[3] IMPLEMENTING report_issue 诚实挂起与防污染");

await check("3.1 编码器返回 report_issue 自动挂起 BLOCKED_HUMAN 且不入 SFT 正样本", async () => {
  const fx = createFixtureRepo("report_issue");
  const taskId = "T-20261201-std-ri";
  const batchId = "B-20261201-std-ri";
  const targetMod = "library/std/cmp/mod";
  const spec: BatchSpec = {
    batch_id: batchId,
    workflow: "std_factory",
    base_branch: "origin/develop",
    mode: "serial",
    auto_push_work_branch: true,
    auto_merge_develop: true,
    auto_push_develop: false,
    defaults: {
      impl_cli: "openai-chat",
      impl_agent_id: "api-code",
      impl_model: "qwen3-coder-32b",
      impl_api_base_url: "http://127.0.0.1:11434/v1",
      design_cli: "agy",
      design_agent_id: "agy-design",
      accept_cli: "claude",
      accept_agent_id: "claude-acceptance",
      prefix_tier: "syntax_card",
      max_preflight_retries: 1,
      max_auto_rework: 1,
      max_rework_rounds: 3,
      impl_timeout_sec: 120,
      accept_timeout_sec: 120,
    },
    tasks: [
      {
        id: taskId,
        title: "测试 report_issue",
        handoff_path: "docs/handoff/" + taskId + ".md",
        step0_required: false,
        depends_on: [],
        target_module: targetMod,
      },
    ],
  };
  addBatchToFixture(fx, spec, { ["docs/handoff/" + taskId + ".md"]: `# ${taskId}\n` });

  const runner = new CrossPlatformTestRunner(fx.repoDir, fx.worktreesDir, async (inp) => {
    writeText(join(inp.cwd, targetMod + ".jni"), VALID_CMP_JNI);
    const sha = commitInDir(inp.cwd, "agy-design", taskId, "feat(std): design", [targetMod + ".jni"]);
    const receipt: AgentReceipt = { verdict: "PASS", commit: sha, summary: "done", unexpected_notes: [], process_friction: [] };
    return { code: 0, receipt, rawLogPath: "" };
  });

  const sessionFactory = makeScriptedSessionFactory(
    {
      primary: [
        '```json report_issue\n{"kind":"CONTRACT_CONFLICT","missing_or_conflict":"max_i64","detail":"蓝图缺少相等分支契约"}\n```',
      ],
    },
    [],
  );

  const ctx = createContext({
    root: fx.repoDir,
    batchId,
    runner,
    notifier: makeSilentNotifier(),
    worktreesRoot: fx.worktreesDir,
    opts: { skipFetch: true, stdSessionFactory: sessionFactory },
  });

  const res = await runBatch(ctx);
  assert.equal(res.allDone, false);
  assert.equal(res.at?.state, "BLOCKED_HUMAN");
  const t = ctx.state.tasks[taskId]!;
  assert.equal(t.block?.gate_type, "SPEC_RULING");
  assert.equal(t.block?.options[0]?.resume, "DESIGNING");

  // 导出语料：friction_events 含 1 条 report_issue，SFT 与 DPO 严格 0 条
  const outDir = trackTmp("jenny_corpus_ri_");
  const exp = exportBatchCorpus({ repoRoot: fx.repoDir, batchId, spec, state: ctx.state, outDir });
  assert.equal(exp.counts.sft, 0);
  assert.equal(exp.counts.dpo, 0);
  assert.equal(exp.counts.friction, 1);
});

// ===========================================================================
// 4. ACCEPTING REWORK 精确分流（DESIGNING vs IMPLEMENTING + -rework<N> 快照隔离）
// ===========================================================================
console.log("\n[4] ACCEPTING REWORK 路由分流与返工编码器 -rework<N> 快照隔离");

await check("4.1 rework_target=DESIGNING 回设计线，rework_target=IMPLEMENTING 回编码环并保留首轮 seq_001.jn", async () => {
  const fx = createFixtureRepo("rework_routing");
  const taskId = "T-20261201-std-rw";
  const batchId = "B-20261201-std-rw";
  const targetMod = "library/std/cmp/mod";
  const spec: BatchSpec = {
    batch_id: batchId,
    workflow: "std_factory",
    base_branch: "origin/develop",
    mode: "serial",
    auto_push_work_branch: true,
    auto_merge_develop: true,
    auto_push_develop: false,
    defaults: {
      impl_cli: "openai-chat",
      impl_agent_id: "api-code",
      impl_model: "qwen3-coder-32b",
      impl_api_base_url: "http://127.0.0.1:11434/v1",
      design_cli: "agy",
      design_agent_id: "agy-design",
      accept_cli: "claude",
      accept_agent_id: "claude-acceptance",
      prefix_tier: "syntax_card",
      max_preflight_retries: 2,
      max_auto_rework: 2,
      max_rework_rounds: 3,
      impl_timeout_sec: 120,
      accept_timeout_sec: 120,
      impl_matrix: [
        {
          label: "shadow-r0",
          cli: "openai-chat",
          model: "qwen3-8b",
          api_base_url: "http://127.0.0.1:11434/v1",
          prefix_tier: "syntax_card",
        },
      ],
    },
    tasks: [
      {
        id: taskId,
        title: "测试双目标返工路由",
        handoff_path: "docs/handoff/" + taskId + ".md",
        step0_required: false,
        depends_on: [],
        target_module: targetMod,
      },
    ],
  };
  addBatchToFixture(fx, spec, { ["docs/handoff/" + taskId + ".md"]: `# ${taskId}\n` });

  let designCalls = 0;
  let acceptCalls = 0;
  const seenLabels: string[] = [];
  const seenPrompts = new Map<string, string[]>();

  const runner = new CrossPlatformTestRunner(fx.repoDir, fx.worktreesDir, async (inp) => {
    const stage = inp.tag?.stage ?? "UNKNOWN";
    if (stage === "DESIGNING") {
      designCalls += 1;
      const jniText = designCalls === 1 ? VALID_CMP_JNI : VALID_CMP_JNI + "\n<!-- revised blueprint -->\n";
      writeText(join(inp.cwd, targetMod + ".jni"), jniText);
      const sha = commitInDir(inp.cwd, "agy-design", taskId, "feat(std): blueprint v" + designCalls, [targetMod + ".jni"]);
      const receipt: AgentReceipt = { verdict: "PASS", commit: sha, summary: "blueprint v" + designCalls, unexpected_notes: [], process_friction: [] };
      return { code: 0, receipt, rawLogPath: "" };
    }
    if (stage === "ACCEPTING") {
      acceptCalls += 1;
      const hpAbs = join(inp.cwd, "docs/handoff/" + taskId + ".md");
      if (acceptCalls === 1) {
        // 第 1 次验收：退回 DESIGNING
        writeText(hpAbs, readFileSync(hpAbs, "utf8") + "\n## 验收结论\n\n- **结论：** 退回返工\n");
        const sha = commitInDir(inp.cwd, "claude-acceptance", taskId, "docs(tests): rework to DESIGNING", ["docs/handoff/" + taskId + ".md"]);
        const receipt: AgentReceipt = {
          verdict: "REWORK",
          commit: sha,
          summary: "蓝图契约需补充说明",
          rework_items: ["补充蓝图契约注释"],
          rework_target: "DESIGNING",
          rework_assessment: { auto_rework_ok: true, kind: "doc_fix", same_root_cause: false, reason: "蓝图补充" },
          unexpected_notes: [],
          process_friction: [],
        };
        return { code: 0, receipt, rawLogPath: "" };
      }
      if (acceptCalls === 2) {
        // 第 2 次验收：退回 IMPLEMENTING
        writeText(hpAbs, readFileSync(hpAbs, "utf8") + "\n## 复核结论\n\n- **结论：** 退回返工\n");
        const sha = commitInDir(inp.cwd, "claude-acceptance", taskId, "docs(tests): rework to IMPLEMENTING", ["docs/handoff/" + taskId + ".md"]);
        const receipt: AgentReceipt = {
          verdict: "REWORK",
          commit: sha,
          summary: "实现建议改用严格大于分支",
          rework_items: ["请改用 if a > b 分支写法"],
          rework_target: "IMPLEMENTING",
          rework_assessment: { auto_rework_ok: true, kind: "local_fix", same_root_cause: false, reason: "局部实现调整" },
          unexpected_notes: [],
          process_friction: [],
        };
        return { code: 0, receipt, rawLogPath: "" };
      }
      // 第 3 次验收：通过
      writeText(hpAbs, readFileSync(hpAbs, "utf8") + "\n## 复核结论\n\n- **结论：** 已验收\n");
      const sha = commitInDir(inp.cwd, "claude-acceptance", taskId, "docs(tests): accepted", ["docs/handoff/" + taskId + ".md"]);
      const receipt: AgentReceipt = { verdict: "PASS", commit: sha, summary: "复核通过", unexpected_notes: [], process_friction: [] };
      return { code: 0, receipt, rawLogPath: "" };
    }
    throw new Error("未预期阶段：" + stage);
  });

  const sessionFactory = makeScriptedSessionFactory(
    {
      "primary-openai-chat-qwen3-coder-32b": ["```jenny\n" + VALID_CMP_JN + "```"],
      "shadow-r0": ["```jenny\n" + VALID_CMP_JN + "```"],
      "primary-openai-chat-qwen3-coder-32b-rework1": ["```jenny\n" + VALID_CMP_JN + "```"],
      "primary-openai-chat-qwen3-coder-32b-rework2": ["```jenny\n" + VALID_CMP_JN_V2 + "```"],
    },
    seenLabels,
    seenPrompts,
  );

  const corpusOut = trackTmp("jenny_corpus_rw_");
  const ctx = createContext({
    root: fx.repoDir,
    batchId,
    runner,
    notifier: makeSilentNotifier(),
    worktreesRoot: fx.worktreesDir,
    opts: { skipFetch: true, stdSessionFactory: sessionFactory, stdCorpusOutDir: corpusOut },
  });

  const runRes = await runBatch(ctx);
  assert.equal(runRes.allDone, true);
  assert.equal(ctx.state.tasks[taskId]!.state, "MERGED");
  assert.equal(designCalls, 2, "rework_target=DESIGNING 必须再次调用设计线（实际 " + designCalls + "）");
  assert.equal(acceptCalls, 3, "应经历 3 轮验收");
  assert.equal(seenLabels.filter((l) => l === "shadow-r0").length, 1, "返工轮默认不重跑影子矩阵");
  assert.ok(seenLabels.includes("primary-openai-chat-qwen3-coder-32b"));
  assert.ok(seenLabels.includes("primary-openai-chat-qwen3-coder-32b-rework1"));
  assert.ok(seenLabels.includes("primary-openai-chat-qwen3-coder-32b-rework2"));

  // 确认返工提示词注入了 rework_items
  const rw2Prompts = seenPrompts.get("primary-openai-chat-qwen3-coder-32b-rework2") ?? [];
  assert.ok(rw2Prompts.some((p) => p.includes("请改用 if a > b 分支写法")), "返工轮提示词应包含验收 rework_items");

  // 确认首轮 seq_001.jn 快照完好无损且独立于返工轮快照
  const runDir = stdRunDir(fx.repoDir, batchId, taskId);
  const r0Snap = join(runDir, "snapshots/primary-openai-chat-qwen3-coder-32b/seq_001.jn");
  const r2Snap = join(runDir, "snapshots/primary-openai-chat-qwen3-coder-32b-rework2/seq_001.jn");
  assert.equal(existsSync(r0Snap), true);
  assert.equal(existsSync(r2Snap), true);
  assert.ok(readFileSync(r0Snap, "utf8").includes("if a >= b"), "首轮快照不得被返工轮覆盖");
  assert.ok(readFileSync(r2Snap, "utf8").includes("if a > b"), "返工轮快照应独立落盘");

  // 首轮被验收退回的初稿与最终合并稿形成 holdout_probe DPO 对
  const dpoLines = readFileSync(join(corpusOut, "pref_dpo_pairs.jsonl"), "utf8").trim().split("\n").filter(Boolean);
  const dpoRows = dpoLines.map((l) => JSON.parse(l) as Record<string, unknown>);
  assert.ok(dpoRows.some((r) => r["failure_stage"] === "holdout_probe"), "验收退回旧稿应生成 holdout_probe DPO 对");
});

// ===========================================================================
// 5. FC-5 范围守卫在 PREFLIGHT 拦截篡改 compiler/
// ===========================================================================
console.log("\n[5] FC-5 范围守卫（纯函数与 PREFLIGHT 实跑拦截 compiler/ 篡改）");

await check("5.1 checkStdFactoryTaskScope 与 doStdPreflight 失败关闭拦截 compiler/ 改动（含 todo.md 放行与无关 docs/plan 拦截）", async () => {
  const v = checkStdFactoryTaskScope(
    ["library/std/cmp/mod.jni", "library/std/cmp/mod.jn", "compiler/src/evil.ts"],
    { targetModule: "library/std/cmp/mod", taskId: "T-20261201-std-fc5", handoffRel: "docs/handoff/T-20261201-std-fc5.md" },
  );
  assert.equal(v.length, 1);
  assert.ok(v[0]!.includes("FC-5"));

  // R1：std_factory 验收线允许勾选 docs/plan/todo.md（与 promptStdAccepting 保持闭环），但仍严禁修改其他 docs/plan/*.md
  const vTodoOk = checkStdFactoryTaskScope(
    ["library/std/cmp/mod.jni", "library/std/cmp/mod.jn", "docs/plan/todo.md"],
    { targetModule: "library/std/cmp/mod", taskId: "T-20261201-std-fc5", handoffRel: "docs/handoff/T-20261201-std-fc5.md" },
  );
  assert.equal(vTodoOk.length, 0, "FC-5 应放行 docs/plan/todo.md：" + JSON.stringify(vTodoOk));
  const vOtherPlanBad = checkStdFactoryTaskScope(
    ["library/std/cmp/mod.jni", "docs/plan/other.md"],
    { targetModule: "library/std/cmp/mod", taskId: "T-20261201-std-fc5", handoffRel: "docs/handoff/T-20261201-std-fc5.md" },
  );
  assert.equal(vOtherPlanBad.length, 1);
  assert.ok(vOtherPlanBad[0]!.includes("FC-5"));

  const fx = createFixtureRepo("fc5_guard");
  const taskId = "T-20261201-std-fc5";
  const batchId = "B-20261201-std-fc5";
  const targetMod = "library/std/cmp/mod";
  const spec: BatchSpec = {
    batch_id: batchId,
    workflow: "std_factory",
    base_branch: "origin/develop",
    mode: "serial",
    auto_push_work_branch: true,
    auto_merge_develop: true,
    auto_push_develop: false,
    defaults: {
      impl_cli: "openai-chat",
      impl_agent_id: "api-code",
      impl_model: "qwen3-coder-32b",
      impl_api_base_url: "http://127.0.0.1:11434/v1",
      design_cli: "agy",
      design_agent_id: "agy-design",
      accept_cli: "claude",
      accept_agent_id: "claude-acceptance",
      prefix_tier: "syntax_card",
      max_preflight_retries: 2,
      max_auto_rework: 1,
      max_rework_rounds: 3,
      impl_timeout_sec: 120,
      accept_timeout_sec: 120,
    },
    tasks: [
      {
        id: taskId,
        title: "FC-5 越界测试",
        handoff_path: "docs/handoff/" + taskId + ".md",
        step0_required: false,
        depends_on: [],
        target_module: targetMod,
      },
    ],
  };
  addBatchToFixture(fx, spec, { ["docs/handoff/" + taskId + ".md"]: `# ${taskId}\n` });

  let acceptCalled = false;
  const runner = new CrossPlatformTestRunner(fx.repoDir, fx.worktreesDir, async (inp) => {
    if (inp.tag?.stage === "DESIGNING") {
      writeText(join(inp.cwd, targetMod + ".jni"), VALID_CMP_JNI);
      const sha = commitInDir(inp.cwd, "agy-design", taskId, "feat(std): design", [targetMod + ".jni"]);
      const receipt: AgentReceipt = { verdict: "PASS", commit: sha, summary: "ok", unexpected_notes: [], process_friction: [] };
      return { code: 0, receipt, rawLogPath: "" };
    }
    acceptCalled = true;
    throw new Error("不应进入 ACCEPTING");
  });

  const sessionFactory = makeScriptedSessionFactory(
    { primary: ["```jenny\n" + VALID_CMP_JN + "```"] },
    [],
  );

  const ctx = createContext({
    root: fx.repoDir,
    batchId,
    runner,
    notifier: makeSilentNotifier(),
    worktreesRoot: fx.worktreesDir,
    opts: { skipFetch: true, stdSessionFactory: sessionFactory },
  });

  // 推进到 PREFLIGHT 前
  const t = ctx.state.tasks[taskId]!;
  while (t.state !== "PREFLIGHT") {
    const out = await stepTask(ctx, t);
    assert.equal(out, "continue");
  }
  // 在任务 worktree 内篡改 compiler/src/evil.ts 并提交
  writeText(join(t.worktreePath!, "compiler/src/evil.ts"), "export const hacked = true;\n");
  commitInDir(t.worktreePath!, "api-code", taskId, "chore: tamper compiler", ["compiler/src/evil.ts"]);

  const pfOut = await stepTask(ctx, t);
  assert.equal(pfOut, "stop");
  assert.equal(t.state, "BLOCKED_HUMAN", "FC-5 越界修改 compiler/ 必须在 PREFLIGHT 拦截");
  assert.ok(t.block?.title.includes("FC-5"), "阻断标题应注明 FC-5：" + t.block?.title);
  assert.equal(acceptCalled, false);
});

// ===========================================================================
// 6. 防污染铁律与真实 CLI export-corpus 逐字节幂等
// ===========================================================================
console.log("\n[6] 防污染铁律（未 MERGED / benchmarks/seed_10）与真实 CLI export-corpus 逐字节幂等");

await check("6.1 仅 MERGED 且非留出路径入 SFT/DPO，真实 CLI 重复导出逐字节一致且密钥脱敏", () => {
  const fx = createFixtureRepo("corpus_antipollution");
  const batchId = "B-20261201-std-corpus";
  const tMerged = "T-20261201-std-merged";
  const tUnmerged = "T-20261201-std-unmerged";
  const tHoldout = "T-20261201-std-holdout";

  // 把 3 个模块的 .jni / .jn 写入仓库（其中 tHoldout 使用 benchmarks/seed_10/s01 路径测试防污染）
  writeText(join(fx.repoDir, "library/std/cmp/mod.jni"), VALID_CMP_JNI);
  writeText(join(fx.repoDir, "library/std/cmp/mod.jn"), VALID_CMP_JN);
  writeText(join(fx.repoDir, "library/std/math/mod.jni"), VALID_CMP_JNI.replace(/std\.cmp/g, "std.math"));
  writeText(join(fx.repoDir, "library/std/math/mod.jn"), VALID_CMP_JN.replace(/std\.cmp/g, "std.math"));
  writeText(join(fx.repoDir, "benchmarks/seed_10/s01.jni"), VALID_CMP_JNI);
  writeText(join(fx.repoDir, "benchmarks/seed_10/s01.jn"), VALID_CMP_JN);

  const spec: BatchSpec = {
    batch_id: batchId,
    workflow: "std_factory",
    base_branch: "origin/develop",
    mode: "serial",
    auto_push_work_branch: true,
    auto_merge_develop: true,
    auto_push_develop: false,
    defaults: {
      impl_cli: "openai-chat",
      impl_agent_id: "api-code",
      impl_model: "qwen3-coder-32b",
      impl_api_base_url: "http://127.0.0.1:11434/v1",
      design_cli: "agy",
      design_agent_id: "agy-design",
      accept_cli: "claude",
      accept_agent_id: "claude-acceptance",
      max_preflight_retries: 2,
      max_auto_rework: 1,
      max_rework_rounds: 3,
      impl_timeout_sec: 120,
      accept_timeout_sec: 120,
    },
    tasks: [
      { id: tMerged, title: "已合并模块", handoff_path: "docs/handoff/" + tMerged + ".md", step0_required: false, depends_on: [], target_module: "library/std/cmp/mod" },
      { id: tUnmerged, title: "未合并模块（停 PREFLIGHT）", handoff_path: "docs/handoff/" + tUnmerged + ".md", step0_required: false, depends_on: [], target_module: "library/std/math/mod" },
    ],
  };
  addBatchToFixture(fx, spec, {
    ["docs/handoff/" + tMerged + ".md"]: `# ${tMerged}\n`,
    ["docs/handoff/" + tUnmerged + ".md"]: `# ${tUnmerged}\n`,
  });

  // 写入带 holdout 任务的 state & 尝试遥测
  const now = "2026-12-01T00:00:00.000Z";
  const state: BatchState = {
    schema_version: 1,
    batch_id: batchId,
    updated_at: now,
    tasks: {
      [tMerged]: {
        id: tMerged, state: "MERGED", branch: "orch/" + tMerged, worktreePath: null, lastCommit: "HEAD",
        reworkCount: 0, preflightRetries: 0, step0Fixes: 0, pendingNotes: [], block: null,
        steps: {}, history: [], measurements: {}, issues: [], decisionLog: [], unexpected: [], frictions: [], updatedAt: now,
      },
      [tUnmerged]: {
        id: tUnmerged, state: "PREFLIGHT", branch: "orch/" + tUnmerged, worktreePath: null, lastCommit: "HEAD",
        reworkCount: 0, preflightRetries: 0, step0Fixes: 0, pendingNotes: [], block: null,
        steps: {}, history: [], measurements: {}, issues: [], decisionLog: [], unexpected: [], frictions: [], updatedAt: now,
      },
    },
  };
  new Store(fx.repoDir, batchId).save(state, now);

  const leakSecret = ["sk", "ant", "api03", "TESTREDACT1234567890ABCDEF"].join("-");
  for (const [tid, mod] of [[tMerged, "library/std/cmp/mod"], [tUnmerged, "library/std/math/mod"]] as const) {
    const snap1 = writeAttemptSnapshot(fx.repoDir, batchId, tid, "primary-qwen", 1, BROKEN_COMPILE_JN);
    const snap2 = writeAttemptSnapshot(fx.repoDir, batchId, tid, "primary-qwen", 2, VALID_CMP_JN);
    appendAttemptRecord(fx.repoDir, {
      schema_version: 1, ts: now, batch_id: batchId, task_id: tid, target_module: mod, spec_commit: "abc1234",
      coder_role: "primary", coder_label: "primary-qwen", cli: "openai-chat", model: "qwen3-coder-32b",
      model_version: "qwen3-v1", prefix_tier: "syntax_card", prefix_sha256: "deadbeef12345678",
      temperature: 0, seed: 42, max_tokens: 4096, phase: "initial", seq: 1, compile_heal_round: 0, blind_heal_round: 0,
      reply_kind: "code", snapshot_rel_path: snap1, report_issue: null,
      check_result: { exit_code: 1, passed: false, error_count: 1, warning_count: 0, error_codes: ["E0001"], warning_codes: [], diagnostics_count: 1, stderr_excerpt: "Bearer " + leakSecret },
      blind_test_result: null, shr_hallucination: { hit: true, patterns: ["let"] },
      usage: { input_tokens: 100, output_tokens: 50, thinking_tokens: 0, cache_read_tokens: 0, cache_creation_tokens: 0, total_tokens: 150 },
      cost_usd: 0.001, latency_ms: 10,
    });
    appendAttemptRecord(fx.repoDir, {
      schema_version: 1, ts: now, batch_id: batchId, task_id: tid, target_module: mod, spec_commit: "abc1234",
      coder_role: "primary", coder_label: "primary-qwen", cli: "openai-chat", model: "qwen3-coder-32b",
      model_version: "qwen3-v1", prefix_tier: "syntax_card", prefix_sha256: "deadbeef12345678",
      temperature: 0, seed: 42, max_tokens: 4096, phase: "compile_heal", seq: 2, compile_heal_round: 1, blind_heal_round: 0,
      reply_kind: "code", snapshot_rel_path: snap2, report_issue: null,
      check_result: { exit_code: 0, passed: true, error_count: 0, warning_count: 0, error_codes: [], warning_codes: [], diagnostics_count: 0 },
      blind_test_result: { exit_code: 0, passed: true, check_status: "ok", total_count: 1, pass_count: 1, fail_count: 0, unsupported_count: 0, summary_text: "通过" },
      shr_hallucination: { hit: false, patterns: [] },
      usage: { input_tokens: 120, output_tokens: 60, thinking_tokens: 0, cache_read_tokens: 60, cache_creation_tokens: 0, total_tokens: 180 },
      cost_usd: 0.001, latency_ms: 10,
    });
  }

  // 直接 API 测试含 benchmarks/seed_10/ 留出路径的 spec → 绝不入 SFT / DPO
  const holdoutSpec: BatchSpec = {
    ...spec,
    tasks: [
      ...spec.tasks,
      { id: tHoldout, title: "留出评测集", handoff_path: "docs/handoff/" + tHoldout + ".md", step0_required: false, depends_on: [], target_module: "benchmarks/seed_10/s01" },
    ],
  };
  const holdoutState: BatchState = {
    ...state,
    tasks: {
      ...state.tasks,
      [tHoldout]: {
        id: tHoldout, state: "MERGED", branch: "orch/" + tHoldout, worktreePath: null, lastCommit: "HEAD",
        reworkCount: 0, preflightRetries: 0, step0Fixes: 0, pendingNotes: [], block: null,
        steps: {}, history: [], measurements: {}, issues: [], decisionLog: [], unexpected: [], frictions: [], updatedAt: now,
      },
    },
  };
  const apiOut = trackTmp("jenny_corpus_api_");
  const apiRes = exportBatchCorpus({ repoRoot: fx.repoDir, batchId, spec: holdoutSpec, state: holdoutState, outDir: apiOut });
  assert.equal(apiRes.counts.sft, 1, "仅 MERGED 且非 benchmarks/seed_10/ 的 1 条应进入 SFT");
  assert.equal(apiRes.counts.dpo, 1, "仅 MERGED 且非 benchmarks/seed_10/ 的 1 条应生成 DPO 对");
  const sftText = readFileSync(apiRes.files.sft, "utf8");
  assert.ok(sftText.includes("library/std/cmp/mod"));
  assert.ok(!sftText.includes("library/std/math/mod"), "未 MERGED 模块绝不得进入 SFT");
  assert.ok(!sftText.includes("benchmarks/seed_10/s01"), "留出集 benchmarks/seed_10/ 绝不得进入 SFT");

  // 经真实 CLI 运行两次 export-corpus 验证逐字节幂等 + 脱敏
  const cliOut1 = trackTmp("jenny_corpus_cli1_");
  const cliOut2 = trackTmp("jenny_corpus_cli2_");
  const r1 = spawnSync(process.execPath, [REAL_ORCH_TS, "export-corpus", batchId, "--out", cliOut1], {
    cwd: fx.repoDir,
    encoding: "utf8",
    windowsHide: true,
  });
  assert.equal(r1.status, 0, "真实 CLI export-corpus 第 1 次应退出 0：" + r1.stdout + r1.stderr);
  const r2 = spawnSync(process.execPath, [REAL_ORCH_TS, "export-corpus", batchId, "--out", cliOut2], {
    cwd: fx.repoDir,
    encoding: "utf8",
    windowsHide: true,
  });
  assert.equal(r2.status, 0, "真实 CLI export-corpus 第 2 次应退出 0：" + r2.stdout + r2.stderr);

  const fileNames = [
    "sft_blueprint_impl.jsonl",
    "traj_self_heal.jsonl",
    "pref_dpo_pairs.jsonl",
    "friction_events.jsonl",
    "batch_ai_metrics.md",
  ];
  for (const name of fileNames) {
    const b1 = readFileSync(join(cliOut1, name));
    const b2 = readFileSync(join(cliOut2, name));
    assert.equal(Buffer.compare(b1, b2), 0, `重复运行 export-corpus 文件 ${name} 必须逐字节幂等`);
    assert.ok(!b1.toString("utf8").includes(leakSecret), `导出文件 ${name} 不得包含明文密钥`);
  }

  // 非法批次名退出码 1
  const rBad = spawnSync(process.execPath, [REAL_ORCH_TS, "export-corpus", "B-20261201-nonexistent", "--out", cliOut2], {
    cwd: fx.repoDir,
    encoding: "utf8",
    windowsHide: true,
  });
  assert.equal(rBad.status, 1, "不存在的批次名必须返回退出码 1");
});

// ===========================================================================
// 7. compiler 缺省工作流回归锁（100% 向后兼容）
// ===========================================================================
console.log("\n[7] compiler 缺省工作流回归锁（PREPARE -> STEP0_IMPL）");

await check("7.1 省略 workflow 时仍按 compiler 工作流走 PREPARE -> STEP0_IMPL，绝不进 DESIGNING", async () => {
  const fx = createFixtureRepo("compiler_compat");
  const taskId = "T-20261201-comp-compat";
  const batchId = "B-20261201-comp-compat";
  const spec: BatchSpec = {
    batch_id: batchId,
    base_branch: "origin/develop",
    mode: "serial",
    auto_push_work_branch: true,
    auto_merge_develop: true,
    auto_push_develop: false,
    defaults: {
      impl_cli: "agy",
      impl_agent_id: "agy-code",
      accept_cli: "claude",
      accept_agent_id: "claude-acceptance",
      max_preflight_retries: 2,
      max_auto_rework: 1,
      max_rework_rounds: 3,
      impl_timeout_sec: 120,
      accept_timeout_sec: 120,
    },
    tasks: [
      {
        id: taskId,
        title: "编译器常规任务",
        handoff_path: "docs/handoff/" + taskId + ".md",
        step0_required: true,
        depends_on: [],
      },
    ],
  };
  addBatchToFixture(fx, spec, { ["docs/handoff/" + taskId + ".md"]: `# ${taskId}\n` });

  const runner = new CrossPlatformTestRunner(fx.repoDir, fx.worktreesDir, async () => {
    throw new Error("should stop before calling agent");
  });
  const ctx = createContext({
    root: fx.repoDir,
    batchId,
    runner,
    notifier: makeSilentNotifier(),
    worktreesRoot: fx.worktreesDir,
    opts: { skipFetch: true },
  });
  const t = ctx.state.tasks[taskId]!;
  assert.equal(t.state, "PENDING");
  await stepTask(ctx, t);
  assert.equal(t.state, "PREPARE");
  await stepTask(ctx, t);
  assert.equal(t.state, "STEP0_IMPL", "compiler 工作流 PREPARE 后必须进入 STEP0_IMPL，而非 DESIGNING");
  assert.equal(readTaskAttempts(fx.repoDir, batchId, taskId).length, 0);
});

// ===========================================================================
// 8. 验收返工回归锁（R1 / R2 / R3：H02a / H02b / H05a / H05b / H06 / H07 / H08 / H09）
// ===========================================================================
console.log("\n[8] 验收返工回归锁（R1/R2/R3：H02a/H02b/H05a/H05b/H06/H07/H08/H09）");

await check("8.1 R1(H02a/H02b)：DESIGNING 漏 commit、0 新提交空转与非法 verdict 全部失败关闭", async () => {
  // H02a：在已追踪目录写 .jni 但漏 git commit → runStdBlueprintGate 必须拒绝
  const fx = createFixtureRepo("r1_h02");
  const targetMod = "library/std/cmp/mod";
  const startTip = mustGit(fx.repoDir, ["rev-parse", "HEAD"]).trim();
  const dummyRunner = new CrossPlatformTestRunner(fx.repoDir, fx.worktreesDir, async () => {
    throw new Error("unused");
  });
  writeText(join(fx.repoDir, targetMod + ".jni"), VALID_CMP_JNI);
  // 不 commit 直接测门禁，同时放一个未追踪子目录验证不触发 EISDIR
  mkdirSync(join(fx.repoDir, "docs/log/untracked_dir"), { recursive: true });
  writeText(join(fx.repoDir, "docs/log/untracked_dir/tmp.md"), "dirty\n");
  const dirtyGate = await runStdBlueprintGate(
    { runner: dummyRunner, repoRoot: fx.repoDir },
    fx.repoDir,
    { taskId: "T-20261201-h02a", targetModule: targetMod, startTip },
  );
  assert.equal(dirtyGate.ok, false, "H02a：未 commit 的 .jni 与脏目录必须被拦截");
  assert.ok(dirtyGate.violations.some((v) => v.includes("未提交")), "应明确指出未提交改动：" + dirtyGate.violations.join("；"));
  assert.ok(dirtyGate.violations.some((v) => v.includes("未产生真实新提交")), "应明确指出无真实新提交");

  // H02b：BLUEPRINT_REVIEW 选 B 打回 DESIGNING 后，设计线 0 新提交返回 PASS 必须拦截；非法 verdict 必须立即阻断
  const taskId = "T-20261201-std-h02b";
  const batchId = "B-20261201-std-h02b";
  const fx2 = createFixtureRepo("r1_h02b");
  const spec: BatchSpec = {
    batch_id: batchId,
    workflow: "std_factory",
    base_branch: "origin/develop",
    mode: "serial",
    auto_push_work_branch: true,
    auto_merge_develop: true,
    auto_push_develop: false,
    defaults: {
      impl_cli: "openai-chat",
      impl_agent_id: "api-code",
      impl_model: "qwen3-coder-32b",
      impl_api_base_url: "http://127.0.0.1:11434/v1",
      design_cli: "agy",
      design_agent_id: "agy-design",
      accept_cli: "claude",
      accept_agent_id: "claude-acceptance",
      prefix_tier: "syntax_card",
      max_preflight_retries: 0,
      max_auto_rework: 1,
      max_rework_rounds: 3,
      impl_timeout_sec: 120,
      accept_timeout_sec: 120,
    },
    tasks: [
      {
        id: taskId,
        title: "测试 H02b 0 提交空转拦截",
        handoff_path: "docs/handoff/" + taskId + ".md",
        step0_required: false,
        depends_on: [],
        target_module: targetMod,
        confirm_blueprint: true,
      },
    ],
  };
  addBatchToFixture(fx2, spec, { ["docs/handoff/" + taskId + ".md"]: `# ${taskId}\n` });

  let designCalls = 0;
  const runner2 = new CrossPlatformTestRunner(fx2.repoDir, fx2.worktreesDir, async (inp) => {
    designCalls += 1;
    if (designCalls === 1) {
      writeText(join(inp.cwd, targetMod + ".jni"), VALID_CMP_JNI);
      const sha = commitInDir(inp.cwd, "agy-design", taskId, "feat(std): v1", [targetMod + ".jni"]);
      const receipt: AgentReceipt = { verdict: "PASS", commit: sha, summary: "v1", unexpected_notes: [], process_friction: [] };
      return { code: 0, receipt, rawLogPath: "" };
    }
    if (designCalls === 2) {
      // H02b：0 新提交返回 PASS → 必须被拦截进入 BLOCKED_HUMAN
      const receipt: AgentReceipt = { verdict: "PASS", commit: null, summary: "no commit", unexpected_notes: [], process_friction: [] };
      return { code: 0, receipt, rawLogPath: "" };
    }
    // 第 3 次：返回非法 verdict=REWORK → 必须立即失败关闭
    const receipt: AgentReceipt = { verdict: "REWORK", commit: null, summary: "bad verdict", unexpected_notes: [], process_friction: [] };
    return { code: 0, receipt, rawLogPath: "" };
  });

  const ctx2 = createContext({
    root: fx2.repoDir,
    batchId,
    runner: runner2,
    notifier: makeSilentNotifier(),
    worktreesRoot: fx2.worktreesDir,
    opts: { skipFetch: true },
  });
  const r1 = await runBatch(ctx2);
  assert.equal(r1.at?.state, "BLUEPRINT_REVIEW");

  const dB = await decideTask(ctx2, taskId, { choice: "B", note: "请修订蓝图" }, { run: true });
  assert.equal(dB.ok, true);
  assert.equal(ctx2.state.tasks[taskId]!.state, "BLOCKED_HUMAN", "H02b：返工 0 提交返回 PASS 不得回 BLUEPRINT_REVIEW");
  assert.ok(ctx2.state.tasks[taskId]!.block?.evidence.includes("未产生真实新提交"));

  const ret = await retryTask(ctx2, taskId, { run: true });
  assert.equal(ret.ok, true);
  assert.equal(ctx2.state.tasks[taskId]!.state, "BLOCKED_HUMAN", "DESIGNING 非法 verdict=REWORK 必须失败关闭");
  assert.ok(ctx2.state.tasks[taskId]!.block?.title.includes("verdict 非法"));
});

await check("8.2 R1(H05a/H05b)：FAILED_COMPILE 回滚残留 .jn、REPORT_ISSUE 提交日志保洁净，退回 DESIGNING 后顺利合入", async () => {
  const fx = createFixtureRepo("r1_h05");
  const taskId = "T-20261201-std-h05";
  const batchId = "B-20261201-std-h05";
  const targetMod = "library/std/cmp/mod";
  const spec: BatchSpec = {
    batch_id: batchId,
    workflow: "std_factory",
    base_branch: "origin/develop",
    mode: "serial",
    auto_push_work_branch: true,
    auto_merge_develop: true,
    auto_push_develop: false,
    defaults: {
      impl_cli: "openai-chat",
      impl_agent_id: "api-code",
      impl_model: "qwen3-coder-32b",
      impl_api_base_url: "http://127.0.0.1:11434/v1",
      design_cli: "agy",
      design_agent_id: "agy-design",
      accept_cli: "claude",
      accept_agent_id: "claude-acceptance",
      prefix_tier: "syntax_card",
      max_preflight_retries: 1,
      max_auto_rework: 1,
      max_rework_rounds: 3,
      max_compile_heal_rounds: 0,
      impl_timeout_sec: 120,
      accept_timeout_sec: 120,
    },
    tasks: [
      {
        id: taskId,
        title: "测试 H05a/H05b 异常恢复洁净度",
        handoff_path: "docs/handoff/" + taskId + ".md",
        step0_required: false,
        depends_on: [],
        target_module: targetMod,
      },
    ],
  };
  addBatchToFixture(fx, spec, { ["docs/handoff/" + taskId + ".md"]: `# ${taskId}\n` });

  let designCalls = 0;
  let coderCall = 0;
  const runner = new CrossPlatformTestRunner(fx.repoDir, fx.worktreesDir, async (inp) => {
    const stage = inp.tag?.stage ?? "";
    if (stage === "DESIGNING") {
      designCalls += 1;
      writeText(join(inp.cwd, targetMod + ".jni"), VALID_CMP_JNI + (designCalls > 1 ? "\n<!-- revised after H05 -->\n" : ""));
      const sha = commitInDir(inp.cwd, "agy-design", taskId, "feat(std): design v" + designCalls, [targetMod + ".jni"]);
      const receipt: AgentReceipt = { verdict: "PASS", commit: sha, summary: "design v" + designCalls, unexpected_notes: [], process_friction: [] };
      return { code: 0, receipt, rawLogPath: "" };
    }
    if (stage === "ACCEPTING") {
      const hpAbs = join(inp.cwd, "docs/handoff/" + taskId + ".md");
      writeText(hpAbs, readFileSync(hpAbs, "utf8") + "\n## 验收结论\n\n- **结论：** 已验收\n");
      const sha = commitInDir(inp.cwd, "claude-acceptance", taskId, "docs(tests): accept", ["docs/handoff/" + taskId + ".md"]);
      const receipt: AgentReceipt = { verdict: "PASS", commit: sha, summary: "accepted", unexpected_notes: [], process_friction: [] };
      return { code: 0, receipt, rawLogPath: "" };
    }
    throw new Error("unexpected stage: " + stage);
  });

  const sessionFactory: SessionFactoryFn = (s): PackedCoderSession => {
    coderCall += 1;
    const round = coderCall;
    const msgs: ChatMessage[] = [{ role: "system", content: s.systemPrompt }];
    return {
      sendTurn: async (u: string): Promise<ChatTurnResult> => {
        msgs.push({ role: "user", content: u });
        const reply =
          round === 1
            ? "```jenny\n" + BROKEN_COMPILE_JN + "```"
            : round === 2
              ? '```json report_issue\n{"kind":"CONTRACT_CONFLICT","missing_or_conflict":"max_i64","detail":"需修订蓝图"}\n```'
              : "```jenny\n" + VALID_CMP_JN + "```";
        msgs.push({ role: "assistant", content: reply });
        return { ok: true, rawReplyText: reply, messagesSnapshot: [...msgs], latencyMs: 5 };
      },
      close: () => undefined,
    };
  };

  const ctx = createContext({
    root: fx.repoDir,
    batchId,
    runner,
    notifier: makeSilentNotifier(),
    worktreesRoot: fx.worktreesDir,
    opts: { skipFetch: true, stdSessionFactory: sessionFactory, stdCorpusOutDir: trackTmp("jenny_h05_corpus_") },
  });

  // 1. 首轮编译失败 → 挂起且工作树无残留 .jn
  const r1 = await runBatch(ctx);
  assert.equal(r1.at?.state, "BLOCKED_HUMAN");
  const wt = ctx.state.tasks[taskId]!.worktreePath!;
  assert.equal(existsSync(join(wt, targetMod + ".jn")), false, "H05b：FAILED_COMPILE 后必须回滚残留 .jn");

  // 2. retry → 次轮 REPORT_ISSUE → 任务日志已提交、工作树 100% 干净
  const r2 = await retryTask(ctx, taskId, { run: true });
  assert.equal(r2.ok, true);
  assert.equal(ctx.state.tasks[taskId]!.state, "BLOCKED_HUMAN");
  assert.equal(ctx.state.tasks[taskId]!.block?.gate_type, "SPEC_RULING");
  const dirtyAfterRi = mustGit(wt, ["status", "--porcelain=v1", "--untracked-files=all"]).trim();
  assert.equal(dirtyAfterRi, "", "H05a：REPORT_ISSUE 挂起后任务日志须已提交、工作树零残留：" + dirtyAfterRi);

  // 3. decide A 退回 DESIGNING → 修订蓝图 → 重新编码 → 顺利 MERGED
  const r3 = await decideTask(ctx, taskId, { choice: "A", note: "修订蓝图后重跑" }, { run: true });
  assert.equal(r3.ok, true);
  assert.equal(r3.summary?.allDone, true);
  assert.equal(ctx.state.tasks[taskId]!.state, "MERGED");
  assert.equal(designCalls, 2);
});

await check("8.3 R2(H06/H07)：留出集禁入 traj_self_heal.jsonl 且未闭合 jenny_test 围栏 FC-2 失败关闭", () => {
  const fx = createFixtureRepo("r2_h06_h07");
  const batchId = "B-20261201-std-r2";
  const tHoldout = "T-20261201-std-h06";
  const tBrokenFence = "T-20261201-std-h07";
  const now = "2026-12-01T00:00:00.000Z";

  // H06 留出集模块
  writeText(join(fx.repoDir, "benchmarks/seed_10/s01.jni"), VALID_CMP_JNI);
  writeText(join(fx.repoDir, "benchmarks/seed_10/s01.jn"), VALID_CMP_JN);
  // H07 含未闭合 jenny_test 围栏的受损 .jni（包含隐藏测试敏感词 SECRET_TEST_ASSERT）
  const brokenFenceJni = [
    "# broken fence",
    "```jenny_decl",
    "module std_fixture.cmp",
    "pub fn max_i64(a: i64, b: i64) -> i64",
    "```",
    "```jenny_test",
    "test \"SECRET_TEST_ASSERT\" {",
    "    assert(max_i64(1, 2) == 2)",
    "}",
  ].join("\n");
  writeText(join(fx.repoDir, "library/std/cmp/mod.jni"), brokenFenceJni);
  writeText(join(fx.repoDir, "library/std/cmp/mod.jn"), VALID_CMP_JN);
  mustGit(fx.repoDir, ["add", "-A"]);
  mustGit(fx.repoDir, ["commit", "-m", "chore: add h06 and h07 fixtures"]);

  const spec: BatchSpec = {
    batch_id: batchId,
    workflow: "std_factory",
    base_branch: "origin/develop",
    mode: "serial",
    auto_push_work_branch: true,
    auto_merge_develop: true,
    auto_push_develop: false,
    defaults: {
      impl_cli: "openai-chat",
      impl_agent_id: "api-code",
      impl_model: "qwen3-coder-32b",
      impl_api_base_url: "http://127.0.0.1:11434/v1",
      design_cli: "agy",
      design_agent_id: "agy-design",
      accept_cli: "claude",
      accept_agent_id: "claude-acceptance",
      max_preflight_retries: 1,
      max_auto_rework: 1,
      max_rework_rounds: 3,
      impl_timeout_sec: 120,
      accept_timeout_sec: 120,
    },
    tasks: [
      { id: tHoldout, title: "留出集自愈轨迹", handoff_path: "docs/handoff/" + tHoldout + ".md", step0_required: false, depends_on: [], target_module: "benchmarks/seed_10/s01" },
      { id: tBrokenFence, title: "未闭合围栏 FC-2", handoff_path: "docs/handoff/" + tBrokenFence + ".md", step0_required: false, depends_on: [], target_module: "library/std/cmp/mod" },
    ],
  };
  const state: BatchState = {
    schema_version: 1,
    batch_id: batchId,
    updated_at: now,
    tasks: {
      [tHoldout]: {
        id: tHoldout, state: "MERGED", branch: "orch/" + tHoldout, worktreePath: null, lastCommit: "HEAD",
        reworkCount: 0, preflightRetries: 0, step0Fixes: 0, pendingNotes: [], block: null,
        steps: {}, history: [], measurements: {}, issues: [], decisionLog: [], unexpected: [], frictions: [], updatedAt: now,
      },
      [tBrokenFence]: {
        id: tBrokenFence, state: "MERGED", branch: "orch/" + tBrokenFence, worktreePath: null, lastCommit: "HEAD",
        reworkCount: 0, preflightRetries: 0, step0Fixes: 0, pendingNotes: [], block: null,
        steps: {}, history: [], measurements: {}, issues: [], decisionLog: [], unexpected: [], frictions: [], updatedAt: now,
      },
    },
  };

  for (const [tid, mod] of [[tHoldout, "benchmarks/seed_10/s01"], [tBrokenFence, "library/std/cmp/mod"]] as const) {
    const s1 = writeAttemptSnapshot(fx.repoDir, batchId, tid, "primary-qwen", 1, BROKEN_COMPILE_JN);
    const s2 = writeAttemptSnapshot(fx.repoDir, batchId, tid, "primary-qwen", 2, VALID_CMP_JN);
    appendAttemptRecord(fx.repoDir, {
      schema_version: 1, ts: now, batch_id: batchId, task_id: tid, target_module: mod, spec_commit: "abc1234",
      coder_role: "primary", coder_label: "primary-qwen", cli: "openai-chat", model: "qwen3-coder-32b",
      model_version: "v1", prefix_tier: "syntax_card", prefix_sha256: "deadbeef12345678",
      temperature: 0, seed: null, max_tokens: null, phase: "initial", seq: 1, compile_heal_round: 0, blind_heal_round: 0,
      reply_kind: "code", snapshot_rel_path: s1, report_issue: null,
      check_result: { exit_code: 1, passed: false, error_count: 1, warning_count: 0, error_codes: ["E0001"], warning_codes: [], diagnostics_count: 1 },
      blind_test_result: null, shr_hallucination: { hit: true, patterns: ["let"] }, usage: null, cost_usd: null, latency_ms: 5,
    });
    appendAttemptRecord(fx.repoDir, {
      schema_version: 1, ts: now, batch_id: batchId, task_id: tid, target_module: mod, spec_commit: "abc1234",
      coder_role: "primary", coder_label: "primary-qwen", cli: "openai-chat", model: "qwen3-coder-32b",
      model_version: "v1", prefix_tier: "syntax_card", prefix_sha256: "deadbeef12345678",
      temperature: 0, seed: null, max_tokens: null, phase: "compile_heal", seq: 2, compile_heal_round: 1, blind_heal_round: 0,
      reply_kind: "code", snapshot_rel_path: s2, report_issue: null,
      check_result: { exit_code: 0, passed: true, error_count: 0, warning_count: 0, error_codes: [], warning_codes: [], diagnostics_count: 0 },
      blind_test_result: { exit_code: 0, passed: true, check_status: "ok", total_count: 1, pass_count: 1, fail_count: 0, unsupported_count: 0, summary_text: "ok" },
      shr_hallucination: { hit: false, patterns: [] }, usage: null, cost_usd: null, latency_ms: 5,
    });
  }

  const outDir = trackTmp("jenny_r2_out_");
  const res = exportBatchCorpus({ repoRoot: fx.repoDir, batchId, spec, state, outDir });
  assert.equal(res.counts.sft, 0, "H06/H07：留出集与未闭合围栏均不得进入 SFT");
  assert.equal(res.counts.traj, 0, "H06/H07：留出集与未闭合围栏均不得进入 traj_self_heal.jsonl");
  assert.equal(res.counts.dpo, 0, "H06/H07：留出集与未闭合围栏均不得进入 DPO");
  for (const f of Object.values(res.files)) {
    assert.ok(!readFileSync(f, "utf8").includes("SECRET_TEST_ASSERT"), "H07：任何导出文件均严禁泄露未闭合 jenny_test 原文");
  }
});

await check("8.4 R2(H08 + 多轮 holdout_probe DPO)：手动合并本地 develop 后 CLI 直接导出（含缓存对账与冷重建）", async () => {
  const fx = createFixtureRepo("r2_h08");
  const taskId = "T-20261201-std-h08";
  const batchId = "B-20261201-std-h08";
  const targetMod = "library/std/cmp/mod";
  const spec: BatchSpec = {
    batch_id: batchId,
    workflow: "std_factory",
    base_branch: "origin/develop",
    mode: "serial",
    auto_push_work_branch: true,
    auto_merge_develop: false,
    auto_push_develop: false,
    defaults: {
      impl_cli: "openai-chat",
      impl_agent_id: "api-code",
      impl_model: "qwen3-coder-32b",
      impl_api_base_url: "http://127.0.0.1:11434/v1",
      design_cli: "agy",
      design_agent_id: "agy-design",
      accept_cli: "claude",
      accept_agent_id: "claude-acceptance",
      prefix_tier: "syntax_card",
      max_preflight_retries: 1,
      max_auto_rework: 2,
      max_rework_rounds: 3,
      impl_timeout_sec: 120,
      accept_timeout_sec: 120,
    },
    tasks: [
      {
        id: taskId,
        title: "手动合入 CLI 导出与中间轮 DPO",
        handoff_path: "docs/handoff/" + taskId + ".md",
        step0_required: false,
        depends_on: [],
        target_module: targetMod,
      },
    ],
  };
  addBatchToFixture(fx, spec, { ["docs/handoff/" + taskId + ".md"]: `# ${taskId}\n` });

  const VALID_CMP_JN_V1_ALT = [
    "module std_fixture.cmp",
    "",
    "pub fn max_i64(a: i64, b: i64) -> i64 {",
    "    if b > a {",
    "        return b",
    "    }",
    "    return a",
    "}",
    "",
  ].join("\n");

  let acceptCalls = 0;
  const runner = new CrossPlatformTestRunner(fx.repoDir, fx.worktreesDir, async (inp) => {
    const stage = inp.tag?.stage ?? "";
    if (stage === "DESIGNING") {
      writeText(join(inp.cwd, targetMod + ".jni"), VALID_CMP_JNI);
      const sha = commitInDir(inp.cwd, "agy-design", taskId, "feat(std): design", [targetMod + ".jni"]);
      const receipt: AgentReceipt = { verdict: "PASS", commit: sha, summary: "ok", unexpected_notes: [], process_friction: [] };
      return { code: 0, receipt, rawLogPath: "" };
    }
    if (stage === "ACCEPTING") {
      acceptCalls += 1;
      const hpAbs = join(inp.cwd, "docs/handoff/" + taskId + ".md");
      if (acceptCalls <= 2) {
        writeText(hpAbs, readFileSync(hpAbs, "utf8") + "\n## 验收结论\n\n- **结论：** 退回返工\n");
        const sha = commitInDir(inp.cwd, "claude-acceptance", taskId, "docs(tests): rework " + acceptCalls, ["docs/handoff/" + taskId + ".md"]);
        const receipt: AgentReceipt = {
          verdict: "REWORK",
          commit: sha,
          summary: "请换分支写法 " + acceptCalls,
          rework_items: ["调整分支写法 " + acceptCalls],
          rework_target: "IMPLEMENTING",
          rework_assessment: { auto_rework_ok: true, kind: "local_fix", same_root_cause: false, reason: "局部调整" },
          unexpected_notes: [],
          process_friction: [],
        };
        return { code: 0, receipt, rawLogPath: "" };
      }
      writeText(hpAbs, readFileSync(hpAbs, "utf8") + "\n## 复核结论\n\n- **结论：** 已验收\n");
      const sha = commitInDir(inp.cwd, "claude-acceptance", taskId, "docs(tests): pass", ["docs/handoff/" + taskId + ".md"]);
      const receipt: AgentReceipt = { verdict: "PASS", commit: sha, summary: "pass", unexpected_notes: [], process_friction: [] };
      return { code: 0, receipt, rawLogPath: "" };
    }
    throw new Error("unexpected stage: " + stage);
  });

  const sessionFactory = makeScriptedSessionFactory(
    {
      "primary-openai-chat-qwen3-coder-32b": ["```jenny\n" + VALID_CMP_JN + "```"],
      "primary-openai-chat-qwen3-coder-32b-rework1": ["```jenny\n" + VALID_CMP_JN_V1_ALT + "```"],
      "primary-openai-chat-qwen3-coder-32b-rework2": ["```jenny\n" + VALID_CMP_JN_V2 + "```"],
    },
    [],
  );

  const ctx = createContext({
    root: fx.repoDir,
    batchId,
    runner,
    notifier: makeSilentNotifier(),
    worktreesRoot: fx.worktreesDir,
    opts: { skipFetch: true, stdSessionFactory: sessionFactory },
  });

  const r = await runBatch(ctx);
  assert.equal(r.allDone, false);
  assert.equal(ctx.state.tasks[taskId]!.state, "READY_TO_MERGE");

  // 模拟用户手动在本地 develop 合入（未推送 origin/develop，也未跑 status）
  mustGit(fx.repoDir, ["merge", "--no-ff", "--no-verify", "-m", "Merge manual " + taskId, "orch/" + taskId]);

  // 场景 A：存在 READY_TO_MERGE 缓存态时直接调 CLI export-corpus
  const out1 = trackTmp("jenny_h08_cli1_");
  const c1 = spawnSync(process.execPath, [REAL_ORCH_TS, "export-corpus", batchId, "--out", out1], {
    cwd: fx.repoDir,
    encoding: "utf8",
    windowsHide: true,
  });
  assert.equal(c1.status, 0, "H08 场景 A CLI 应退出 0：" + c1.stdout + c1.stderr);
  const sft1 = readFileSync(join(out1, "sft_blueprint_impl.jsonl"), "utf8").trim().split("\n").filter(Boolean);
  assert.equal(sft1.length, 1, "H08：手动合入本地 develop 后应识别为 MERGED 并导出 1 条 SFT");
  const dpo1 = readFileSync(join(out1, "pref_dpo_pairs.jsonl"), "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l) as Record<string, unknown>);
  assert.ok(dpo1.some((p) => p["coder_label"] === "primary-openai-chat-qwen3-coder-32b" && p["failure_stage"] === "holdout_probe"));
  assert.ok(dpo1.some((p) => p["coder_label"] === "primary-openai-chat-qwen3-coder-32b-rework1" && p["failure_stage"] === "holdout_probe"), "中间返工轮 -rework1 退回草稿也应导出为 holdout_probe DPO 对");

  // 场景 B：删除本地 .orchestrator/state/<batchId>.json 冷重建后直接调 CLI export-corpus
  rmSync(join(fx.repoDir, ".orchestrator/state", batchId + ".json"), { force: true });
  const out2 = trackTmp("jenny_h08_cli2_");
  const c2 = spawnSync(process.execPath, [REAL_ORCH_TS, "export-corpus", batchId, "--out", out2], {
    cwd: fx.repoDir,
    encoding: "utf8",
    windowsHide: true,
  });
  assert.equal(c2.status, 0, "H08 场景 B 冷重建 CLI 应退出 0：" + c2.stdout + c2.stderr);
  const sft2 = readFileSync(join(out2, "sft_blueprint_impl.jsonl"), "utf8").trim().split("\n").filter(Boolean);
  assert.equal(sft2.length, 1, "H08 冷重建后也应导出 1 条 SFT");
  assert.equal(Buffer.compare(readFileSync(join(out1, "pref_dpo_pairs.jsonl")), readFileSync(join(out2, "pref_dpo_pairs.jsonl"))), 0);
});

await check("8.5 R3(H09)：验收占位号 AF_NEW_1 领号替换为 AF1 后同步映射至 friction_events.jsonl", async () => {
  const fx = createFixtureRepo("r3_h09");
  initLedgerSeq(fx.repoDir);
  const taskId = "T-20261201-std-h09";
  const batchId = "B-20261201-std-h09";
  const targetMod = "library/std/cmp/mod";
  const spec: BatchSpec = {
    batch_id: batchId,
    workflow: "std_factory",
    base_branch: "origin/develop",
    mode: "serial",
    auto_push_work_branch: true,
    auto_merge_develop: true,
    auto_push_develop: false,
    defaults: {
      impl_cli: "openai-chat",
      impl_agent_id: "api-code",
      impl_model: "qwen3-coder-32b",
      impl_api_base_url: "http://127.0.0.1:11434/v1",
      design_cli: "agy",
      design_agent_id: "agy-design",
      accept_cli: "claude",
      accept_agent_id: "claude-acceptance",
      prefix_tier: "syntax_card",
      max_preflight_retries: 1,
      max_auto_rework: 1,
      max_rework_rounds: 3,
      impl_timeout_sec: 120,
      accept_timeout_sec: 120,
    },
    tasks: [
      {
        id: taskId,
        title: "测试 AF_NEW_1 占位号回执映射",
        handoff_path: "docs/handoff/" + taskId + ".md",
        step0_required: false,
        depends_on: [],
        target_module: targetMod,
      },
    ],
  };
  addBatchToFixture(fx, spec, { ["docs/handoff/" + taskId + ".md"]: `# ${taskId}\n` });

  const corpusOut = trackTmp("jenny_h09_corpus_");
  const runner = new CrossPlatformTestRunner(fx.repoDir, fx.worktreesDir, async (inp) => {
    const stage = inp.tag?.stage ?? "";
    if (stage === "DESIGNING") {
      writeText(join(inp.cwd, targetMod + ".jni"), VALID_CMP_JNI);
      const sha = commitInDir(inp.cwd, "agy-design", taskId, "feat(std): design", [targetMod + ".jni"]);
      const receipt: AgentReceipt = { verdict: "PASS", commit: sha, summary: "ok", unexpected_notes: [], process_friction: [] };
      return { code: 0, receipt, rawLogPath: "" };
    }
    if (stage === "ACCEPTING") {
      const afPath = join(inp.cwd, "docs/ledger/ai_friction.md");
      writeText(afPath, readFileSync(afPath, "utf8") + "| AF_NEW_1 | SKILL_GAP | 缺示例 | 开放（2026-12-01） |\n");
      const hpAbs = join(inp.cwd, "docs/handoff/" + taskId + ".md");
      writeText(hpAbs, readFileSync(hpAbs, "utf8") + "\n## 验收结论\n\n- **结论：** 已验收\n");
      const sha = commitInDir(inp.cwd, "claude-acceptance", taskId, "docs(tests): accept with AF_NEW_1", ["docs/ledger/ai_friction.md", "docs/handoff/" + taskId + ".md"]);
      const receipt: AgentReceipt = {
        verdict: "PASS",
        commit: sha,
        summary: "已验收并登记摩擦 AF_NEW_1",
        unexpected_notes: [],
        process_friction: [],
        friction_items: [
          {
            category: "SKILL_GAP",
            summary: "缺少配对函数示例",
            ledger_id: "AF_NEW_1",
          },
        ],
      };
      return { code: 0, receipt, rawLogPath: "" };
    }
    throw new Error("unexpected stage: " + stage);
  });

  const sessionFactory = makeScriptedSessionFactory(
    { primary: ["```jenny\n" + VALID_CMP_JN + "```"] },
    [],
  );

  const ctx = createContext({
    root: fx.repoDir,
    batchId,
    runner,
    notifier: makeSilentNotifier(),
    worktreesRoot: fx.worktreesDir,
    opts: { skipFetch: true, stdSessionFactory: sessionFactory, stdCorpusOutDir: corpusOut },
  });

  const r = await runBatch(ctx);
  assert.equal(r.allDone, true);
  assert.equal(ctx.state.tasks[taskId]!.state, "MERGED");

  // 确认 ai_friction.md 与 friction_events.jsonl 均已同步为 AF1，零 AF_NEW_1 残留
  const ledgerText = readFileSync(join(fx.repoDir, "docs/ledger/ai_friction.md"), "utf8");
  assert.ok(ledgerText.includes("| AF1 |"), "台账应已替换为正式号 AF1");
  assert.ok(!ledgerText.includes("AF_NEW_1"), "台账不得残留 AF_NEW_1");

  const fricLines = readFileSync(join(corpusOut, "friction_events.jsonl"), "utf8").trim().split("\n").filter(Boolean);
  assert.equal(fricLines.length, 1);
  const ev = JSON.parse(fricLines[0]!) as Record<string, unknown>;
  assert.equal(ev["ledger_id"], "AF1", "H09：friction_events.jsonl 的 ledger_id 必须同步映射为 AF1");
});

await check("8.6 续跑多 epoch 隔离：旧 epoch 失败记录与同名覆写快照不产生假 DPO 对，最新 epoch 指标与语料纯净", () => {
  const fx = createFixtureRepo("resume_epoch_dpo");
  const taskId = "T-20261208-std-epoch-dpo";
  const batchId = "B-20261208-std-epoch-dpo";
  const targetMod = "library/std/cmp/mod";
  const spec: BatchSpec = {
    batch_id: batchId,
    workflow: "std_factory",
    base_branch: "origin/develop",
    mode: "serial",
    auto_push_work_branch: true,
    auto_merge_develop: true,
    auto_push_develop: false,
    defaults: {
      impl_cli: "claude",
      impl_agent_id: "claude-code",
      impl_model: "haiku-low",
      design_cli: "agy",
      design_agent_id: "agy-design",
      accept_cli: "agy",
      accept_agent_id: "agy-acceptance",
      prefix_tier: "full_skill",
      max_preflight_retries: 1,
      max_auto_rework: 1,
      max_rework_rounds: 3,
      impl_timeout_sec: 120,
      accept_timeout_sec: 120,
    },
    tasks: [
      {
        id: taskId,
        title: "续跑多 epoch DPO 防污染",
        handoff_path: "docs/handoff/" + taskId + ".md",
        step0_required: false,
        depends_on: [],
        target_module: targetMod,
      },
    ],
  };
  const chosenJn = VALID_CMP_JN;
  const altValidShadowJn = VALID_CMP_JN + "\n// shadow variant\n";
  addBatchToFixture(fx, spec, {
    ["docs/handoff/" + taskId + ".md"]: `# ${taskId}\n`,
    [targetMod + ".jni"]: VALID_CMP_JNI,
    [targetMod + ".jn"]: chosenJn,
  });

  // 写入跨两个 epoch 的 attempts.jsonl（Epoch 1 因基线缺陷误失败；Epoch 2 覆写 seq_001.jn 且全绿通过）
  const runDir = join(fx.repoDir, ".orchestrator/std_runs", batchId, taskId);
  writeText(join(runDir, "snapshots/shadow-coder/seq_001.jn"), altValidShadowJn);
  writeText(join(runDir, "snapshots/primary-coder/seq_001.jn"), chosenJn);
  const mk = (over: Record<string, unknown>) => ({
    schema_version: 1,
    ts: "2026-12-08T12:00:00.000Z",
    batch_id: batchId,
    task_id: taskId,
    target_module: targetMod,
    spec_commit: "deadbeef",
    coder_role: "shadow",
    coder_label: "shadow-coder",
    cli: "agy",
    model: "gemini-4-hydrogen-medium",
    model_version: null,
    prefix_tier: "full_skill",
    prefix_sha256: "0123456789abcdef",
    temperature: 0,
    seed: null,
    max_tokens: null,
    phase: "initial",
    seq: 1,
    compile_heal_round: 0,
    blind_heal_round: 0,
    reply_kind: "code",
    snapshot_rel_path: "snapshots/shadow-coder/seq_001.jn",
    report_issue: null,
    check_result: { exit_code: 0, passed: true, error_count: 0, warning_count: 0, error_codes: [], warning_codes: [], diagnostics_count: 0 },
    blind_test_result: null,
    shr_hallucination: { hit: false, patterns: [] },
    usage: null,
    cost_usd: 0,
    latency_ms: 10,
    ...over,
  });
  const rows = [
    // Epoch 1（受基线缺陷影响假失败）
    mk({}),
    mk({ phase: "shadow_final_eval", blind_test_result: { exit_code: 1, passed: false, check_status: "passed", total_count: 10, pass_count: 8, fail_count: 2, unsupported_count: 0, summary_text: "old bug" } }),
    // Epoch 2（修复后一次全过）
    mk({}),
    mk({ phase: "shadow_final_eval", blind_test_result: { exit_code: 0, passed: true, check_status: "passed", total_count: 10, pass_count: 10, fail_count: 0, unsupported_count: 0, summary_text: "ok" } }),
    mk({ coder_role: "primary", coder_label: "primary-coder", snapshot_rel_path: "snapshots/primary-coder/seq_001.jn", blind_test_result: { exit_code: 0, passed: true, check_status: "passed", total_count: 10, pass_count: 10, fail_count: 0, unsupported_count: 0, summary_text: "ok" } }),
  ];
  writeText(join(runDir, "attempts.jsonl"), rows.map((r) => JSON.stringify(r)).join("\n") + "\n");

  const st: BatchState = {
    schema_version: 1,
    batch_id: batchId,
    updated_at: "2026-12-08T12:00:00.000Z",
    tasks: {
      [taskId]: {
        id: taskId,
        state: "MERGED",
        branch: "orch/" + taskId,
        worktreePath: null,
        lastCommit: null,
        reworkCount: 0,
        preflightRetries: 0,
        step0Fixes: 0,
        steps: {},
        updatedAt: "2026-12-08T12:00:00.000Z",
        block: null,
        pendingNotes: [],
        issues: [],
        decisionLog: [],
        stepLogs: [],
        measurements: {},
        unexpected: [],
        frictions: [],
        sessionSnapshots: {},
        usageTotals: {},
        agentMsTotal: 0,
        testMsTotal: 0,
        history: [],
      },
    },
  };
  const outDir = trackTmp("jenny_epoch_dpo_");
  const exp = exportBatchCorpus({ repoRoot: fx.repoDir, batchId, spec, state: st, outDir });
  assert.equal(exp.counts.sft, 1);
  assert.equal(exp.counts.dpo, 0, "旧 epoch 假失败不得导出为 DPO 负样本");
  const md = readFileSync(exp.files.metrics, "utf8");
  assert.ok(md.includes("| shadow-coder |") && md.includes("| PASS | PASS | 0 | 0 |"), "指标表应反映最新 epoch PASS/PASS");
});

// ---------------------------------------------------------------------------
// 清理临时目录与汇总退出
// ---------------------------------------------------------------------------
for (const dir of tmpRoots) {
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch {
    // 忽略 Windows 句柄延迟释放
  }
}

console.log(`\n总计：${passed} 通过，${failed} 失败。`);
if (failed > 0) process.exit(1);
