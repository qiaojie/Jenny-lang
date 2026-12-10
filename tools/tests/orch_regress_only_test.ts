// ============================================================================
// orch_regress_only_test —— 编排器 regress_only 定向回归开关与失败关闭单测
// ============================================================================

import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { validateBatchSpec, type WorkerRunner } from "../orchestrator/types.ts";
import { computeAcceptanceFacts, regressModeLabel, regressOnlyDecision, regressOnlySwitchVoidText, runPreflightGate } from "../orchestrator/gates.ts";
import { buildDeltaSummary } from "../orchestrator/state_machine.ts";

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
  batch_id: "B-20261207-c99-1-runtime",
  base_branch: "origin/develop",
  mode: "serial",
  auto_push_work_branch: true,
  auto_push_develop: false,
  defaults: {
    impl_cli: "agy",
    impl_agent_id: "agy-code",
    accept_cli: "claude",
    accept_agent_id: "claude-acceptance",
    max_preflight_retries: 2,
    max_auto_rework: 1,
    impl_timeout_sec: 7200,
    accept_timeout_sec: 5400,
  },
  tasks: [
    {
      id: "T-20261207-c99-1a-rt-core",
      title: "C99-1a",
      handoff_path: "docs/handoff/T-20261207-c99-1a-rt-core.md",
      step0_required: true,
      depends_on: [],
    },
  ],
});

console.log("[1] validateBatchSpec：regress_only 校验与去重、与 skip_regress 互斥");
{
  const ok = validateBatchSpec({
    ...baseBatch(),
    defaults: {
      ...baseBatch().defaults,
      regress_only: ["E19", "E37", "E43", "E48", "E19"],
      regress_affecting_paths: ["compiler/src/", "library/", "docs/design/specs/reference/"],
    },
  });
  expect(
    "defaults.regress_only 合法数组通过且去重",
    ok.errors.length === 0 && JSON.stringify(ok.spec?.defaults.regress_only) === JSON.stringify(["E19", "E37", "E43", "E48"]),
    JSON.stringify(ok.errors),
  );

  const badEmpty = validateBatchSpec({ ...baseBatch(), defaults: { ...baseBatch().defaults, regress_only: [] } });
  expect("空数组被拒", badEmpty.errors.some((e) => e.includes("regress_only")), JSON.stringify(badEmpty.errors));

  const badId = validateBatchSpec({ ...baseBatch(), defaults: { ...baseBatch().defaults, regress_only: ["E19", "foo"] } });
  expect("非法项号被拒", badId.errors.some((e) => e.includes("regress_only[1]")), JSON.stringify(badId.errors));

  const badMutex = validateBatchSpec({
    ...baseBatch(),
    defaults: { ...baseBatch().defaults, skip_regress: true, regress_only: ["E48"] },
  });
  expect("defaults 同时设 skip_regress 与 regress_only 被拒", badMutex.errors.some((e) => e.includes("互斥")), JSON.stringify(badMutex.errors));

  const badOvMutex = validateBatchSpec({
    ...baseBatch(),
    defaults: { ...baseBatch().defaults, skip_regress: true },
    tasks: [{ ...baseBatch().tasks[0]!, override: { regress_only: ["E48"] } }],
  });
  expect("defaults.skip_regress + override.regress_only 互斥被拒", badOvMutex.errors.some((e) => e.includes("互斥")), JSON.stringify(badOvMutex.errors));

  const okOv = validateBatchSpec({
    ...baseBatch(),
    tasks: [{ ...baseBatch().tasks[0]!, override: { regress_only: ["E19", "E48"] } }],
  });
  expect(
    "task.override.regress_only 合法通过",
    okOv.errors.length === 0 && JSON.stringify(okOv.spec?.tasks[0]?.override?.regress_only) === JSON.stringify(["E19", "E48"]),
    JSON.stringify(okOv.errors),
  );
}

console.log("\n[2] regressOnlyDecision：失败关闭判定");
{
  const aff = ["compiler/src/", "library/", "docs/design/specs/reference/"];
  const dOk = regressOnlyDecision(
    ["E19", "E37", "E43", "E48"],
    ["runtime/c99/rt_core.c", "compiler/tests/c99_rt/run_tests.ts", "compiler/tools/regress.ts", "docs/design/specs/runtime/02_error_fault_and_telemetry_rt.md"],
    aff,
  );
  expect("仅改 runtime/c99 与 C 单测时定向回归生效", dOk.active && dOk.blocking.length === 0 && dOk.suites.length === 4);

  const dBlock = regressOnlyDecision(
    ["E19", "E37", "E43", "E48"],
    ["runtime/c99/rt_core.c", "compiler/src/jenny_cli.ts"],
    aff,
  );
  expect("触及 compiler/src/ 时失败关闭回退全量", !dBlock.active && dBlock.blocking.length === 1 && dBlock.blocking[0] === "compiler/src/jenny_cli.ts");

  const dEmpty = regressOnlyDecision(["E48"], [], aff);
  expect("空改动时失败关闭回退全量", !dEmpty.active);

  const voidMsg = regressOnlySwitchVoidText(["E19", "E48"], ["compiler/src/jenny_cli.ts"]);
  expect("失效说明文案包含项号与阻断文件", voidMsg.includes("E19,E48") && voidMsg.includes("compiler/src/jenny_cli.ts") && voidMsg.includes("照常跑全量"));
  expect("regressModeLabel(\"only\") 返回 regress --only", regressModeLabel("only") === "regress --only");
}

console.log("\n[3] runPreflightGate & computeAcceptanceFacts：端到端定向回归与失败关闭回退");
{
  const tmp = mkdtempSync(join(tmpdir(), "jenny_regress_only_e2e_"));
  try {
    const repo = join(tmp, "repo");
    mkdirSync(repo, { recursive: true });
    const gitExec = (args: string[]): string => execFileSync("git", args, { cwd: repo, encoding: "utf8" }).trim();
    const put = (rel: string, content: string): void => {
      const full = join(repo, rel);
      mkdirSync(dirname(full), { recursive: true });
      writeFileSync(full, content, "utf8");
    };
    gitExec(["init", "-q", "-b", "develop"]);
    gitExec(["config", "user.name", "Test"]);
    gitExec(["config", "user.email", "test@example.com"]);
    put("README.md", "# test\n");
    put("compiler/tools/regress.ts", "// stub\n");
    gitExec(["add", "-A"]);
    gitExec(["commit", "-q", "-m", "base"]);
    const baseSha = gitExec(["rev-parse", "HEAD"]);

    // 分支 1：仅改 runtime/c99/ 与 compiler/tests/c99_rt/（均不在 affectingPaths）
    put("runtime/c99/rt_core.c", "int rt_ok(void) { return 0; }\n");
    put("compiler/tests/c99_rt/run_tests.ts", "export {};\n");
    put("docs/log/tasks/T-20261207-c99-1a-rt-core.md", "# log\n");
    gitExec(["add", "-A"]);
    gitExec(["commit", "-q", "-m", "rt only"]);
    const rtSha = gitExec(["rev-parse", "HEAD"]);

    const cmds1: string[] = [];
    const makeRunner = (cmds: string[]): WorkerRunner => ({
      name: "mock-regress-only",
      async prepareWorkspace() { throw new Error("unused"); },
      async runAgent() { throw new Error("unused"); },
      async pushWorkBranch() {},
      async cleanupWorkspace() {},
      async exportArchive() {
        const exp = mkdtempSync(join(tmp, "exp_"));
        mkdirSync(join(exp, "compiler"), { recursive: true });
        return exp;
      },
      async runCommand(_cwd, cmd) {
        cmds.push(cmd);
        if (cmd.includes("tools/preflight.ts")) {
          const m = /--json\s+'([^']+)'/.exec(cmd);
          if (m !== null) writeFileSync(m[1]!, JSON.stringify({ head: gitExec(["rev-parse", "HEAD"]), mergeBase: baseSha, checks: [] }));
          return { code: 0, stdout: "preflight ok\n", stderr: "" };
        }
        if (cmd.includes("regress.ts --catalog")) return { code: 0, stdout: "catalog ok\n", stderr: "" };
        if (cmd.includes("regress.ts --only")) return { code: 0, stdout: "| E48 | C99 RT | ✅ | 0.2s | 10 passed |\n4 / 4 项通过\n", stderr: "" };
        if (cmd.includes("regress.ts")) return { code: 0, stdout: "| E1 | 文法 | ✅ | 0.1s | ok |\n48 / 48 项通过\n", stderr: "" };
        if (cmd.includes("patch_census.py")) return { code: 0, stdout: "| **合计** | 0 | 0 | 0 | 0 | 0 | 0 | 0 |\n", stderr: "" };
        return { code: 0, stdout: "", stderr: "" };
      },
    });

    const aff = ["compiler/src/", "library/", "docs/design/specs/reference/"];
    const only = ["E19", "E37", "E43", "E48"];
    const pf1 = await runPreflightGate(
      { runner: makeRunner(cmds1), repoRoot: repo },
      { worktree: repo, taskId: "T-20261207-c99-1a-rt-core", baseRef: baseSha, regressOnly: only, affectingPaths: aff },
    );
    expect(
      "PREFLIGHT 定向生效：只跑 --only E19,E37,E43,E48，不写全量 regressCache",
      pf1.outcome === "pass" &&
        pf1.regressOnly?.join(",") === "E19,E37,E43,E48" &&
        pf1.regressCache === undefined &&
        cmds1.some((c) => c.includes("regress.ts --only 'E19,E37,E43,E48'")) &&
        !cmds1.some((c) => c === "node tools/regress.ts"),
      JSON.stringify({ pf1, cmds1 }),
    );

    const cmds2: string[] = [];
    const acc1 = await computeAcceptanceFacts(
      { runner: makeRunner(cmds2), repoRoot: repo },
      {
        worktree: repo,
        task: { id: "T-20261207-c99-1a-rt-core", title: "C99-1a", handoff_path: "docs/handoff/T-20261207-c99-1a-rt-core.md", step0_required: true, depends_on: [] },
        baseRef: baseSha,
        tip: rtSha,
        allocateSeed: () => 42,
        regressOnly: only,
        affectingPaths: aff,
      },
    );
    expect(
      "ACCEPTING 定向生效：导出副本跑 --only，跳过 E16x 与 fuzz",
      acc1.regressFull.code === 0 &&
        acc1.regressFull.mode === "only" &&
        acc1.fuzz.ran === false &&
        cmds2.some((c) => c.includes("regress.ts --only 'E19,E37,E43,E48'")) &&
        !cmds2.some((c) => c.includes("spec_corpus.ts --cross-check")),
      JSON.stringify({ regressFull: acc1.regressFull, fuzz: acc1.fuzz, cmds2 }),
    );

    // 分支 2：额外改动 compiler/src/jenny_cli.ts → 必须失败关闭回退全量
    put("compiler/src/jenny_cli.ts", "export const x = 1;\n");
    gitExec(["add", "-A"]);
    gitExec(["commit", "-q", "-m", "touch compiler src"]);
    const srcSha = gitExec(["rev-parse", "HEAD"]);

    const cmds3: string[] = [];
    const pf2 = await runPreflightGate(
      { runner: makeRunner(cmds3), repoRoot: repo },
      { worktree: repo, taskId: "T-20261207-c99-1a-rt-core", baseRef: baseSha, regressOnly: only, affectingPaths: aff },
    );
    expect(
      "PREFLIGHT 触及 compiler/src/ 失败关闭：记录 regressSwitchVoid 并回退全量 regress",
      pf2.outcome === "pass" &&
        pf2.regressOnly === undefined &&
        (pf2.regressSwitchVoid ?? "").includes("compiler/src/jenny_cli.ts") &&
        cmds3.some((c) => c === "node tools/regress.ts"),
      JSON.stringify({ pf2, cmds3 }),
    );

    const cmds4: string[] = [];
    const acc2 = await computeAcceptanceFacts(
      { runner: makeRunner(cmds4), repoRoot: repo },
      {
        worktree: repo,
        task: { id: "T-20261207-c99-1a-rt-core", title: "C99-1a", handoff_path: "docs/handoff/T-20261207-c99-1a-rt-core.md", step0_required: true, depends_on: [] },
        baseRef: baseSha,
        tip: srcSha,
        allocateSeed: () => 42,
        regressOnly: only,
        affectingPaths: aff,
      },
    );
    expect(
      "ACCEPTING 触及 compiler/src/ 失败关闭：notes 记录失效并回退 regress --full",
      acc2.regressFull.code === 0 &&
        acc2.regressFull.mode !== "only" &&
        acc2.notes.some((n) => n.includes("compiler/src/jenny_cli.ts")) &&
        cmds4.some((c) => c.includes("regress.ts --full")),
      JSON.stringify({ regressFull: acc2.regressFull, notes: acc2.notes, cmds4 }),
    );

    // 分支 3：复核轮仅改顶层 runtime/c99/rt_gc.c → buildDeltaSummary 必须判定 touchesRetest=true 且不报“零改动”
    put("runtime/c99/rt_gc.c", "int rt_gc(void) { return 1; }\n");
    gitExec(["add", "-A"]);
    gitExec(["commit", "-q", "-m", "rework rt_gc"]);
    const reworkRtSha = gitExec(["rev-parse", "HEAD"]);
    const delta = buildDeltaSummary(repo, srcSha, reworkRtSha, baseSha);
    expect(
      "buildDeltaSummary 识别顶层 runtime/c99/ 返工改动：touchesRetest=true 且不误报零改动",
      delta.valid === true &&
        delta.touchesRetest === true &&
        delta.files.includes("runtime/c99/rt_gc.c") &&
        !delta.summaryLine.includes("零改动"),
      JSON.stringify(delta),
    );
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

console.log(`\n汇总：${pass} / ${pass + fail} 通过`);
if (fail > 0) process.exit(1);
