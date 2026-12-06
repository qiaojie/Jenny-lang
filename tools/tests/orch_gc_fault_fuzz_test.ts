// ============================================================================
// orch_gc_fault_fuzz_test —— 编排器 --gc-fault 选开档与 fuzz_replay 策略透传单测
// ============================================================================

import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { validateBatchSpec, type WorkerRunner } from "../orchestrator/types.ts";
import {
  computeAcceptanceFacts,
  DEFAULT_GC_FAULT_FUZZ_N,
  factsVerdict,
  renderFacts,
  shouldRunGcFaultFuzz,
  type AcceptanceFacts,
} from "../orchestrator/gates.ts";
import { judgeOne, readManifest, type ReplayDefect } from "../orchestrator/fuzz_replay.ts";

let pass = 0;
let fail = 0;

function expect(name: string, cond: boolean, detail = ""): void {
  if (cond) {
    pass += 1;
    console.log("  ✔ " + name);
  } else {
    fail += 1;
    console.error("  ✘ " + name + (detail === "" ? "" : " :: " + detail));
  }
}

const baseBatch = () => ({
  batch_id: "B-20261207-gc-fault-test",
  base_branch: "develop",
  mode: "serial",
  auto_push_develop: false,
  defaults: {
    impl_cli: "agy",
    impl_agent_id: "agy-code",
    accept_cli: "claude",
    accept_agent_id: "claude-acceptance",
    max_preflight_retries: 3,
    max_auto_rework: 2,
    max_rework_rounds: 3,
    impl_timeout_sec: 1200,
    accept_timeout_sec: 1200,
  },
  tasks: [
    {
      id: "T-20261207-sample",
      title: "sample",
      handoff_path: "docs/handoff/T-20261207-sample.md",
      step0_required: false,
      depends_on: [],
    },
  ],
});

// ---------------------------------------------------------------------------
// 1. types.ts：fuzz_gc_fault / fuzz_gc_fault_n 校验
// ---------------------------------------------------------------------------
console.log("[1] validateBatchSpec：fuzz_gc_fault 与 fuzz_gc_fault_n 校验");
{
  const ok1 = validateBatchSpec({
    ...baseBatch(),
    defaults: { ...baseBatch().defaults, fuzz_gc_fault: "on", fuzz_gc_fault_n: 1500 },
  });
  expect(
    "defaults.fuzz_gc_fault='on' + fuzz_gc_fault_n=1500 通过校验",
    ok1.errors.length === 0 && ok1.spec?.defaults.fuzz_gc_fault === "on" && ok1.spec?.defaults.fuzz_gc_fault_n === 1500,
    JSON.stringify(ok1.errors),
  );

  const badMode = validateBatchSpec({
    ...baseBatch(),
    defaults: { ...baseBatch().defaults, fuzz_gc_fault: "always" },
  });
  expect(
    "非法 defaults.fuzz_gc_fault 被拒",
    badMode.errors.some((e) => e.includes("defaults.fuzz_gc_fault")),
    JSON.stringify(badMode.errors),
  );

  const badN = validateBatchSpec({
    ...baseBatch(),
    defaults: { ...baseBatch().defaults, fuzz_gc_fault_n: 0 },
  });
  expect(
    "defaults.fuzz_gc_fault_n=0 被拒",
    badN.errors.some((e) => e.includes("defaults.fuzz_gc_fault_n")),
    JSON.stringify(badN.errors),
  );

  const badOv = validateBatchSpec({
    ...baseBatch(),
    tasks: [{ ...baseBatch().tasks[0]!, override: { fuzz_gc_fault: "nope", fuzz_gc_fault_n: 99999 } }],
  });
  expect(
    "override 非法 fuzz_gc_fault 与越界 fuzz_gc_fault_n 均被拒",
    badOv.errors.some((e) => e.includes("override.fuzz_gc_fault")) &&
      badOv.errors.some((e) => e.includes("override.fuzz_gc_fault_n")),
    JSON.stringify(badOv.errors),
  );
}

// ---------------------------------------------------------------------------
// 2. gates.ts：shouldRunGcFaultFuzz 触发判定（auto / on / off）
// ---------------------------------------------------------------------------
console.log("\n[2] shouldRunGcFaultFuzz：触发判定");
{
  const a1 = shouldRunGcFaultFuzz(["compiler/runtime/gc_rt.ts"], "auto");
  expect("auto：触及 compiler/runtime/ 自动开启 --gc-fault", a1.run === true, JSON.stringify(a1));

  const a2 = shouldRunGcFaultFuzz(["compiler/src/backend/lower/gc_roots.ts"], "auto");
  expect("auto：触及 compiler/src/backend/lower/ 自动开启 --gc-fault", a2.run === true, JSON.stringify(a2));

  const a3 = shouldRunGcFaultFuzz(["compiler/src/frontend/lexer.ts"], "auto");
  expect("auto：仅触及前端 lexer.ts 不开启 --gc-fault", a3.run === false, JSON.stringify(a3));

  const on1 = shouldRunGcFaultFuzz(["compiler/src/frontend/lexer.ts"], "on");
  expect("on：触及 FUZZ_DIRS 强制开启 --gc-fault", on1.run === true, JSON.stringify(on1));

  const onDoc = shouldRunGcFaultFuzz(["docs/plan/todo.md"], "on");
  expect("on：纯文档改动不跑 --gc-fault", onDoc.run === false, JSON.stringify(onDoc));

  const off1 = shouldRunGcFaultFuzz(["compiler/runtime/gc_rt.ts"], "off");
  expect("off：即便触及 compiler/runtime/ 也显式关闭", off1.run === false, JSON.stringify(off1));
}

// ---------------------------------------------------------------------------
// 3. fuzz_replay.ts：readManifest 与 judgeOne 透传 gcPolicy / strictGcCycles（FC-7）
// ---------------------------------------------------------------------------
console.log("\n[3] fuzz_replay：清单读取与 rc_only 策略透传（FC-7）");
{
  const tmp = mkdtempSync(join(tmpdir(), "jenny_gc_fault_replay_"));
  try {
    const manifestPath = join(tmp, "defects.json");
    writeFileSync(
      manifestPath,
      JSON.stringify({
        schema: 1,
        seed: 77,
        defects: [
          {
            id: "defect_1",
            kind: "memory",
            unit: "u1",
            desc: "rc_only_test",
            detail: "leak",
            main: "a.jn",
            files: [{ name: "a.jn", text: "fn main() {}" }],
            gcPolicy: "rc_only",
            strictGcCycles: true,
          },
        ],
        auditDefects: [
          {
            id: "audit_defect_1",
            kind: "audit",
            unit: "u2",
            desc: "audit_rc_only",
            detail: "audit",
            main: "b.jn",
            files: [{ name: "b.jn", text: "fn main() {}" }],
            gcPolicy: "rc_only",
            strictGcCycles: true,
          },
        ],
      }),
      "utf8",
    );
    const sd = readManifest(manifestPath, "soundness");
    const ad = readManifest(manifestPath, "audit");
    expect(
      "readManifest 保留 soundness 与 audit 条目的 gcPolicy / strictGcCycles",
      sd[0]?.gcPolicy === "rc_only" &&
        sd[0]?.strictGcCycles === true &&
        ad[0]?.gcPolicy === "rc_only" &&
        ad[0]?.strictGcCycles === true,
      JSON.stringify({ sd, ad }),
    );

    const seenCvOpts: unknown[] = [];
    const seenLoadOpts: unknown[] = [];
    const fakeApi = {
      checkerVerdict: (_u: unknown, opts?: { gcPolicy?: string }) => {
        seenCvOpts.push(opts);
        return { verdict: "accepted", codes: [], asts: [{ span: { file: "a.jn" } }] };
      },
      unitOutcome: () => "bad",
      isBad: () => true,
      isGcAuditViolation: () => true,
      load: (_inputs: unknown[], _budget: number, _ext?: unknown, opts?: Record<string, unknown>) => {
        seenLoadOpts.push(opts);
        return { tests: [{ name: "t", fn: {} }] };
      },
      collectDecls: () => ({ fns: new Map() }),
      drive: () => ({ kind: "bad", detail: "boom" }),
      runOne: () => ({ kind: "bad", detail: "boom" }),
      VARIANTS: 1,
    };

    const rSound = judgeOne(fakeApi as never, sd[0] as ReplayDefect);
    const rAudit = judgeOne(fakeApi as never, ad[0] as ReplayDefect, { gcAuditMode: "stress" });
    expect(
      "judgeOne（soundness 与 audit）均将 gcPolicy='rc_only' 与 strictGcCycles=true 透传给 checkerVerdict 和 load",
      rSound.verdict === "reproduced" &&
        rAudit.verdict === "reproduced" &&
        (seenCvOpts[0] as { gcPolicy?: string } | undefined)?.gcPolicy === "rc_only" &&
        (seenCvOpts[1] as { gcPolicy?: string } | undefined)?.gcPolicy === "rc_only" &&
        (seenLoadOpts[0] as { gcPolicy?: string; strictGcCycles?: boolean } | undefined)?.gcPolicy === "rc_only" &&
        (seenLoadOpts[0] as { gcPolicy?: string; strictGcCycles?: boolean } | undefined)?.strictGcCycles === true &&
        (seenLoadOpts[1] as { gcAuditMode?: string; gcPolicy?: string; strictGcCycles?: boolean } | undefined)?.gcAuditMode === "stress" &&
        (seenLoadOpts[1] as { gcPolicy?: string; strictGcCycles?: boolean } | undefined)?.gcPolicy === "rc_only" &&
        (seenLoadOpts[1] as { strictGcCycles?: boolean } | undefined)?.strictGcCycles === true,
      JSON.stringify({ rSound, rAudit, seenCvOpts, seenLoadOpts }),
    );
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

// ---------------------------------------------------------------------------
// 4. gates.ts：computeAcceptanceFacts / factsVerdict / renderFacts 端到端测试
// ---------------------------------------------------------------------------
console.log("\n[4] computeAcceptanceFacts / factsVerdict / renderFacts：端到端");
{
  const tmp = mkdtempSync(join(tmpdir(), "jenny_gc_fault_e2e_"));
  const repo = join(tmp, "repo");
  mkdirSync(repo, { recursive: true });
  const gitExec = (args: string[]) => execFileSync("git", args, { cwd: repo, encoding: "utf8" }).trim();
  const put = (rel: string, text: string) => {
    const abs = join(repo, rel);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, text, "utf8");
  };
  try {
    gitExec(["init", "-q"]);
    gitExec(["config", "user.email", "t@e"]);
    gitExec(["config", "user.name", "t"]);
    put("compiler/runtime/gc_rt.ts", "export const v = 0;\n");
    put("docs/log/tasks/T-20261207-sample.md", "# log\n");
    gitExec(["add", "-A"]);
    gitExec(["commit", "-q", "-m", "base"]);
    const baseSha = gitExec(["rev-parse", "HEAD"]);

    put("compiler/runtime/gc_rt.ts", "export const v = 1;\n");
    gitExec(["add", "-A"]);
    gitExec(["commit", "-q", "-m", "touch gc_rt"]);
    const tipSha = gitExec(["rev-parse", "HEAD"]);

    const makeRunner = (cmds: string[], gcFaultStdout?: string, gcFaultCode = 0): WorkerRunner => ({
      name: "mock",
      prepareWorkspace: async () => { throw new Error("not used"); },
      pushWorkBranch: async () => {},
      cleanupWorkspace: async () => {},
      runCommand: async (_cwd, cmd) => {
        cmds.push(cmd);
        if (cmd.includes("regress.ts --catalog")) return { code: 0, stdout: "目录校验通过\n", stderr: "", timedOut: false };
        if (cmd.includes("regress.ts")) return { code: 0, stdout: "48 / 48 项通过\n", stderr: "", timedOut: false };
        if (cmd.includes("patch_census.py")) return { code: 0, stdout: "| 合计 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |\n", stderr: "", timedOut: false };
        if (cmd.includes("impact_scan.ts")) return { code: 0, stdout: "可比文件 10 个\n", stderr: "", timedOut: false };
        if (cmd.includes("fuzz.ts --gc-fault")) {
          return {
            code: gcFaultCode,
            stdout: gcFaultStdout ?? "健全性缺陷 0（内存） / 0（类型）\n变异后不可达语句变多的变异体 0\n审计缺陷 0。\n",
            stderr: "",
            timedOut: false,
          };
        }
        if (cmd.includes("fuzz.ts")) {
          return {
            code: 0,
            stdout: "健全性缺陷 0（内存） / 0（类型）\n变异后不可达语句变多的变异体 0\n审计缺陷 0。\n",
            stderr: "",
            timedOut: false,
          };
        }
        return { code: 0, stdout: "", stderr: "", timedOut: false };
      },
      runAgent: async () => { throw new Error("unused"); },
      exportArchive: async (_wt, rev) => {
        const dst = mkdtempSync(join(tmp, "exp_"));
        const files = gitExec(["ls-tree", "-r", "--name-only", rev]).split(/\r?\n/).filter((x) => x !== "");
        for (const f of files) {
          const out = join(dst, f);
          mkdirSync(dirname(out), { recursive: true });
          writeFileSync(out, gitExec(["show", `${rev}:${f}`]), "utf8");
        }
        return dst;
      },
    });

    // 4a) auto 触及 compiler/runtime/gc_rt.ts → 加跑 --gc-fault --n DEFAULT_GC_FAULT_FUZZ_N
    const cmds1: string[] = [];
    let nextSeed = 100;
    const f1 = await computeAcceptanceFacts(
      { runner: makeRunner(cmds1), repoRoot: repo },
      {
        worktree: repo,
        task: baseBatch().tasks[0]!,
        baseRef: baseSha,
        tip: tipSha,
        allocateSeed: () => ++nextSeed,
      },
    );
    const rendered1 = renderFacts(f1);
    const v1 = factsVerdict(f1);
    expect(
      "auto 触及 compiler/runtime/：主控加跑 fuzz.ts --gc-fault 并分配独立种子",
      f1.fuzz.ran === true &&
        f1.fuzz.seed === 101 &&
        f1.gcFaultFuzz?.ran === true &&
        f1.gcFaultFuzz.seed === 102 &&
        cmds1.some((c) => c.includes(`fuzz.ts --gc-fault --n ${DEFAULT_GC_FAULT_FUZZ_N} --seed 102`)) &&
        rendered1.includes("新种子 fuzz（--gc-fault）：种子 102") &&
        v1.hardBlockers.length === 0 &&
        v1.reworkItems.length === 0,
      JSON.stringify({ gcFaultFuzz: f1.gcFaultFuzz, cmds1, v1 }),
    );

    // 4b) fuzz_gc_fault='off' → 显式关闭，不跑 --gc-fault
    const cmds2: string[] = [];
    const f2 = await computeAcceptanceFacts(
      { runner: makeRunner(cmds2), repoRoot: repo },
      {
        worktree: repo,
        task: baseBatch().tasks[0]!,
        baseRef: baseSha,
        tip: tipSha,
        allocateSeed: () => ++nextSeed,
        fuzzGcFault: "off",
      },
    );
    expect(
      "fuzz_gc_fault='off'：跳过 --gc-fault 档",
      f2.fuzz.ran === true &&
        f2.gcFaultFuzz?.ran === false &&
        !cmds2.some((c) => c.includes("--gc-fault")),
      JSON.stringify({ gcFaultFuzz: f2.gcFaultFuzz, cmds2 }),
    );

    // 4c) --gc-fault 档出现未确认基线的健全性缺陷 → 进入 hardBlockers 且不放行
    const fakeFacts: AcceptanceFacts = {
      ...f1,
      gcFaultFuzz: {
        ran: true,
        seed: 202,
        code: 1,
        memoryDefects: 1,
        typeDefects: 0,
        auditDefects: 0,
        deadIntroduced: 0,
        triage: { outcome: "not_all_baseline", items: [], reason: "本单新引入 1 个" },
      },
    };
    const vBad = factsVerdict(fakeFacts);
    const renderedBad = renderFacts(fakeFacts);
    expect(
      "--gc-fault 档新引入健全性缺陷进入 hardBlockers 并在事实块标【硬红线】",
      vBad.soundness === 1 &&
        vBad.hardBlockers.some((h) => h.includes("--gc-fault") && h.includes("健全性缺陷")) &&
        renderedBad.includes("【硬红线】"),
      JSON.stringify({ vBad }),
    );

    // 4d) --gc-fault 档健全性缺陷全部基线既有（all_baseline），常规 fuzz 0 缺陷 → 不进入 hardBlockers，renderFacts 不误标【硬红线】
    const fakeBaseFacts: AcceptanceFacts = {
      ...f1,
      gcFaultFuzz: {
        ran: true,
        seed: 203,
        code: 1,
        memoryDefects: 1,
        typeDefects: 0,
        auditDefects: 0,
        deadIntroduced: 0,
        triage: { outcome: "all_baseline", items: [], reason: "" },
      },
    };
    const vBase = factsVerdict(fakeBaseFacts);
    const renderedBase = renderFacts(fakeBaseFacts);
    expect(
      "--gc-fault 档全部基线既有时不入 hardBlockers 且不误标【硬红线】",
      vBase.soundness === 1 &&
        vBase.hardBlockers.length === 0 &&
        vBase.reworkItems.length === 0 &&
        !renderedBase.includes("【硬红线】"),
      JSON.stringify({ vBase }),
    );

    // 4e) --gc-fault 档出现未确认基线的 GC 审计缺陷 → 进入 reworkItems（不进 hardBlockers）
    const fakeAuditFacts: AcceptanceFacts = {
      ...f1,
      gcFaultFuzz: {
        ran: true,
        seed: 204,
        code: 1,
        memoryDefects: 0,
        typeDefects: 0,
        auditDefects: 1,
        deadIntroduced: 0,
        auditTriage: { outcome: "not_all_baseline", items: [], reason: "本单新引入 1 个" },
      },
    };
    const vAudit = factsVerdict(fakeAuditFacts);
    expect(
      "--gc-fault 档新引入 GC 审计缺陷进入 reworkItems 且不入 hardBlockers",
      vAudit.hardBlockers.length === 0 &&
        vAudit.reworkItems.some((it) => it.includes("--gc-fault") && it.includes("GC 审计缺陷")),
      JSON.stringify({ vAudit }),
    );
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

console.log(`\n汇总：${pass} / ${pass + fail} 通过`);
if (fail > 0) process.exit(1);
