// ============================================================================
// regress_efficiency_test —— T-20261205-regress-efficiency-batch1 专项单测
//
// 覆盖：
//   1. 全局重型门禁互斥锁（withHeavyGateLock：正常加解锁 / 异常释放 / 僵死 PID 回收 / 活 PID 排队等待）
//   2. E16x 降频触发判据（needsFullCliCrossCheck）与 CLI 参数校验（spec_corpus --fast / regress --jobs / --fast）
//   3. regress.ts 并发调度（--jobs=2 输出严格保序、--only 组合含 E38 独占收尾）
//   4. 编排器 PREFLIGHT impact_scan 摘要提取与 ACCEPTING 同提交复用 / 基准变化失效关闭
// ============================================================================

import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { heavyGateLockPath, readHeavyGateLock, withHeavyGateLock } from "../orchestrator/store.ts";
import { needsFullCliCrossCheck, readPreflightImpact } from "../orchestrator/gates.ts";
import { SERIAL_TAIL_IDS, scheduleRegressIds } from "../../compiler/tools/regress.ts";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, "..", "..");
const compilerDir = join(repoRoot, "compiler");

let passed = 0;
const failures: string[] = [];

function expect(name: string, cond: boolean, detail = ""): void {
  if (cond) {
    passed += 1;
    console.log("  ✔ " + name);
  } else {
    failures.push(name + (detail === "" ? "" : " :: " + detail));
    console.log("  ✘ " + name + (detail === "" ? "" : " :: " + detail));
  }
}

const tmp = mkdtempSync(join(tmpdir(), "jenny_eff_test_"));

async function caseHeavyGateLock(): Promise<void> {
  console.log("\n[1] 全局重型门禁互斥锁（withHeavyGateLock）");
  const root = join(tmp, "repo1");
  mkdirSync(root, { recursive: true });
  const lp = heavyGateLockPath(root);

  // 1a 正常加锁 + 回调内存在锁文件 + 结束后释放
  let insideLockPid = -1;
  const val = await withHeavyGateLock(root, { batch: "B-1", task: "T-1", phase: "PREFLIGHT" }, async () => {
    const info = readHeavyGateLock(root);
    insideLockPid = info?.pid ?? -1;
    return 42;
  }, { pollMs: 20 });
  expect("1a 正常加锁返回结果，持锁期锁文件为当前 PID，结束后释放", val === 42 && insideLockPid === process.pid && !existsSync(lp), `val=${val} pid=${insideLockPid} exists=${existsSync(lp)}`);

  // 1b 回调抛异常时仍释放锁
  let threw = false;
  try {
    await withHeavyGateLock(root, { batch: "B-1", task: "T-1", phase: "PREFLIGHT" }, async () => {
      throw new Error("boom");
    }, { pollMs: 20 });
  } catch {
    threw = true;
  }
  expect("1b 回调抛异常仍释放锁文件", threw && !existsSync(lp), `threw=${threw} exists=${existsSync(lp)}`);

  // 1c 僵死 PID 遗留锁文件自动清理接管
  mkdirSync(dirname(lp), { recursive: true });
  writeFileSync(lp, JSON.stringify({ pid: 99999999, ts: "2026-12-05T00:00:00Z", batch: "B-dead", task: "T-dead", phase: "PREFLIGHT", token: "stale" }));
  let deadReclaimed = false;
  await withHeavyGateLock(root, { batch: "B-2", task: "T-2", phase: "ACCEPTING" }, async () => {
    deadReclaimed = readHeavyGateLock(root)?.task === "T-2";
  }, { pollMs: 20 });
  expect("1c 僵死 PID 锁自动回收接管并正常释放", deadReclaimed && !existsSync(lp), `reclaimed=${deadReclaimed} exists=${existsSync(lp)}`);

  // 1d 存活 PID 持锁时必须排队等待，直至释放/退出后接管
  const sleeper = spawn(process.execPath, ["-e", "setTimeout(() => {}, 400)"], { stdio: "ignore" });
  const childPid = sleeper.pid!;
  writeFileSync(lp, JSON.stringify({ pid: childPid, ts: new Date().toISOString(), batch: "B-other", task: "T-other", phase: "PREFLIGHT", token: "other" }));
  const waits: string[] = [];
  const t0 = Date.now();
  await withHeavyGateLock(root, { batch: "B-3", task: "T-3", phase: "PREFLIGHT" }, async () => {
    expect("1d 排队接管后锁文件归属新任务", readHeavyGateLock(root)?.task === "T-3");
  }, {
    pollMs: 40,
    logIntervalMs: 100,
    onWait: (holder) => { waits.push(holder.task); },
  });
  const elapsed = Date.now() - t0;
  expect("1d 活 PID 持锁期间确实排队等待（>= 300ms 且触发 onWait）", elapsed >= 300 && waits.includes("T-other") && !existsSync(lp), `elapsed=${elapsed}ms waits=${JSON.stringify(waits)}`);

  // 1e（R6/H04a）刚创建的空锁文件（写入尚未完成窗口）：不得立刻删除，须等完宽限期再回收
  writeFileSync(lp, "");
  const tEmpty = Date.now();
  let emptyReclaimed = false;
  await withHeavyGateLock(root, { batch: "B-4", task: "T-4", phase: "PREFLIGHT" }, async () => {
    emptyReclaimed = readHeavyGateLock(root)?.task === "T-4";
  }, { pollMs: 20, corruptGraceMs: 200 });
  const emptyElapsed = Date.now() - tEmpty;
  expect("1e 空锁文件宽限期内不立刻抢删（等待 >= 150ms 后再回收接管）", emptyReclaimed && emptyElapsed >= 150 && !existsSync(lp), `reclaimed=${emptyReclaimed} elapsed=${emptyElapsed}ms exists=${existsSync(lp)}`);

  // 1f（R6/H04b）截断 JSON 锁文件（半写态窗口）：同样等完宽限期再回收，不立刻删
  writeFileSync(lp, '{"pid":');
  const tTrunc = Date.now();
  let truncReclaimed = false;
  await withHeavyGateLock(root, { batch: "B-5", task: "T-5", phase: "ACCEPTING" }, async () => {
    truncReclaimed = readHeavyGateLock(root)?.task === "T-5";
  }, { pollMs: 20, corruptGraceMs: 200 });
  const truncElapsed = Date.now() - tTrunc;
  expect("1f 截断 JSON 锁文件宽限期内不立刻抢删（等待 >= 150ms 后再回收接管）", truncReclaimed && truncElapsed >= 150 && !existsSync(lp), `reclaimed=${truncReclaimed} elapsed=${truncElapsed}ms exists=${existsSync(lp)}`);
}

function caseCliFlagsAndTriggers(): void {
  console.log("\n[2] E16x 降频判据与 CLI 参数校验");
  expect("2a 普通编译器/文档改动不触发全量 --with-cli",
    !needsFullCliCrossCheck(["compiler/src/verify/decl_check.ts", "docs/plan/todo.md"]) &&
    !needsFullCliCrossCheck(["compiler/runtime/jrt.ts", "compiler/src/backend/js/gen.ts"]));
  expect("2b 敏感入口改动自动触发全量 --with-cli",
    needsFullCliCrossCheck(["compiler/src/state_reset.ts"]) &&
    needsFullCliCrossCheck(["compiler/src/check_file.ts"]) &&
    needsFullCliCrossCheck(["compiler/src/jenny.ts"]) &&
    needsFullCliCrossCheck(["compiler/tools/spec_corpus.ts"]) &&
    needsFullCliCrossCheck(["compiler/tools/regress.ts"]) &&
    needsFullCliCrossCheck(["compiler/tools/state_scan.ts"]) &&
    needsFullCliCrossCheck(["compiler/tools/state_guard.ts"]));

  // spec_corpus.ts --fast 参数校验
  const scBad1 = spawnSync(process.execPath, ["tools/spec_corpus.ts", "--fast"], { cwd: compilerDir, encoding: "utf8" });
  expect("2c spec_corpus 单传 --fast 报用法错误退出 2", scBad1.status === 2, `status=${scBad1.status}`);
  const scBad2 = spawnSync(process.execPath, ["tools/spec_corpus.ts", "--cross-check", "--fast", "--with-cli"], { cwd: compilerDir, encoding: "utf8" });
  expect("2d spec_corpus --fast 与 --with-cli 互斥退出 2", scBad2.status === 2, `status=${scBad2.status}`);

  // regress.ts --jobs / --fast 参数校验
  const rgBad1 = spawnSync(process.execPath, ["tools/regress.ts", "--jobs=0"], { cwd: compilerDir, encoding: "utf8" });
  expect("2e regress --jobs=0 退出 2", rgBad1.status === 2, `status=${rgBad1.status}`);
  const rgBad2 = spawnSync(process.execPath, ["tools/regress.ts", "--fast"], { cwd: compilerDir, encoding: "utf8" });
  expect("2f regress 单传 --fast 退出 2", rgBad2.status === 2, `status=${rgBad2.status}`);
  const rgBad3 = spawnSync(process.execPath, ["tools/regress.ts", "--full", "--fast", "--with-cli"], { cwd: compilerDir, encoding: "utf8" });
  expect("2g regress --fast 与 --with-cli 互斥退出 2", rgBad3.status === 2, `status=${rgBad3.status}`);

  // regress.ts --only E1,E2,E3 --jobs=2 并发执行且输出严格按 E1 -> E2 -> E3 顺序
  const rgPar = spawnSync(process.execPath, ["tools/regress.ts", "--only", "E1,E2,E3", "--jobs=2"], { cwd: compilerDir, encoding: "utf8" });
  const ids = [...rgPar.stdout.matchAll(/^\|\s*(E\d+)\s*\|/gm)].map((m) => m[1]);
  expect("2h regress --only E1,E2,E3 --jobs=2 通过且输出严格按原序", rgPar.status === 0 && ids.join(",") === "E1,E2,E3", `status=${rgPar.status} ids=${ids.join(",")} out=${rgPar.stdout.slice(0, 300)}`);

  // 2i（R6/H02）无效环境变量 JENNY_REGRESS_JOBS 不应阻断只读 --catalog；显式 --jobs=0 --catalog 仍报用法错误退出 2
  const rgCatEnv = spawnSync(process.execPath, ["tools/regress.ts", "--catalog"], { cwd: compilerDir, encoding: "utf8", env: { ...process.env, JENNY_REGRESS_JOBS: "0" } });
  expect("2i JENNY_REGRESS_JOBS=0 不阻断只读 --catalog（退出 0）", rgCatEnv.status === 0, `status=${rgCatEnv.status} out=${rgCatEnv.stdout}${rgCatEnv.stderr}`);
  const rgCatFlag = spawnSync(process.execPath, ["tools/regress.ts", "--jobs=0", "--catalog"], { cwd: compilerDir, encoding: "utf8" });
  expect("2j 显式传参 --jobs=0 --catalog 仍报用法错误退出 2", rgCatFlag.status === 2, `status=${rgCatFlag.status}`);

  // 2k（R3/M5）E38 独占收尾调度不变量：SERIAL_TAIL_IDS 含 E38，并发计划中 E38 必在 serialTail 且不在 parallel
  const plan2 = scheduleRegressIds(["E1", "E38", "E9", "E36"], 2);
  expect("2k scheduleRegressIds 将 E38 划入 serialTail 且排除出并发池，重项按 LPT 排序",
    SERIAL_TAIL_IDS.has("E38") &&
    plan2.serialTail.join(",") === "E38" &&
    !plan2.parallel.includes("E38") &&
    plan2.parallel.join(",") === "E9,E36,E1",
    JSON.stringify(plan2));
}

function casePreflightImpactExtract(): void {
  console.log("\n[3] preflight impact_scan 缓存摘要提取（失败关闭）");
  const head = "a".repeat(40);
  const mb = "b".repeat(40);
  const okRep = {
    head,
    mergeBase: mb,
    exitCode: 0,
    checks: [{ id: 6, name: "impact_scan 预测比对", status: "pass", lines: ["预测清单来自 docs/log/tasks/T-x.md 的 impact-predict 代码块"], durationMs: 12000 }],
    impact: { compared: 8112, unexpected: [], predictedButUnchanged: [] },
  };
  const extracted = readPreflightImpact(okRep);
  expect("3a 合法 pass 报告正确提取 head/mergeBase/compared/unexpected",
    extracted !== null && extracted.headCommit === head && extracted.mergeBase === mb && extracted.compared === 8112 && extracted.unexpected.length === 0,
    JSON.stringify(extracted));

  const badUnexpected = { ...okRep, impact: { compared: 8112, unexpected: ["[newReject] a.jn"] } };
  expect("3b 含预测外变化时返回 null（不缓存）", readPreflightImpact(badUnexpected) === null);

  const skipped = { ...okRep, checks: [{ id: 6, name: "impact_scan 预测比对", status: "skip", lines: [] }] };
  expect("3c 第 6 项 skip 时返回 null（不缓存）", readPreflightImpact(skipped) === null);

  const badHash = { ...okRep, mergeBase: "not-a-sha" };
  expect("3d mergeBase 非 40 位哈希时返回 null（失败关闭）", readPreflightImpact(badHash) === null);
}

try {
  await caseHeavyGateLock();
  caseCliFlagsAndTriggers();
  casePreflightImpactExtract();
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

console.log(`\n${failures.length === 0 ? "全部通过" : "有失败"}：通过 ${passed} 条，失败 ${failures.length} 条`);
for (const f of failures) console.log("  FAIL " + f);
process.exitCode = failures.length === 0 ? 0 : 1;
