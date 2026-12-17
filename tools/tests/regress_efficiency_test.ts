// ============================================================================
// regress_efficiency_test —— T-20261205-regress-efficiency-batch1 / T-20261206-retire-with-cli / Batch2 专项单测
//
// 覆盖：
//   1. 全局重型门禁互斥锁（withHeavyGateLock：正常加解锁 / 异常释放 / 僵死 PID 回收 / 活 PID 排队等待 / F2 linkSync 归还不覆盖新锁）
//   2. E16x 两档触发判据（needsFullCrossCheck）与 CLI 参数校验（--with-cli 退役退出 2 / --fast / --jobs / --no-bundle / --full 含 CLI 壳抽检 16 条）
//   3. regress.ts 并发调度（--jobs=2 输出严格保序、软链接绝对路径调用 F1、独立模块 regress_schedule.ts 的 E38 独占收尾）
//   4. 编排器 PREFLIGHT impact_scan 摘要提取与 ACCEPTING 同提交复用 / 基准变化失效关闭
//   5. Batch 2：runJennyInProcess 与真实子进程 CLI 逐字符对拍；共享检查束与 --no-bundle 6/6 汇总逐字符一致
// ============================================================================

import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { heavyGateLockPath, readHeavyGateLock, restoreReclaimedLock, withHeavyGateLock } from "../orchestrator/store.ts";
import { E16X_FULL_TRIGGERS, needsFullCrossCheck, readPreflightImpact } from "../orchestrator/gates.ts";
import { SERIAL_TAIL_IDS, scheduleRegressIds } from "../../compiler/tools/regress_schedule.ts";
import {
  computeAutoConcurrency,
  formatAutoConcurrencyNote,
  parseLinuxMemAvailableBytes,
  readCgroupMemoryHeadroomBytes,
} from "../../compiler/tools/runtime_concurrency.ts";
import { runJennyInProcess } from "../../compiler/tests/cli_inproc.ts";
import { buildC99Binary, normalizeCForBinCacheHash, runC99Binary } from "../../compiler/src/backend/c99/driver.ts";
import type { C99CodegenResult } from "../../compiler/src/backend/c99/types.ts";
import { runCorpusBundleUnitTests } from "./corpus_bundle_test.ts";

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

  // 1g（F2）restoreReclaimedLock 使用 linkSync 原子归还：目标位置已有新锁时绝不覆盖（返回 false，保留新锁内容）；空位时正确归还
  const f2Dir = join(tmp, "f2_lock");
  mkdirSync(f2Dir, { recursive: true });
  const f2Lock = join(f2Dir, "heavy-gate.lock");
  const f2Rec1 = join(f2Dir, "heavy-gate.lock.reclaim.1");
  writeFileSync(f2Rec1, '{"token":"old-holder"}');
  writeFileSync(f2Lock, '{"token":"new-holder"}');
  const over = restoreReclaimedLock(f2Rec1, f2Lock);
  const afterContent = readFileSync(f2Lock, "utf8");
  expect("1g F2 归还锁遇到已有新锁时不得覆盖（返回 false 且保留新锁内容）", !over && afterContent === '{"token":"new-holder"}', `over=${over} after=${afterContent}`);
  rmSync(f2Lock, { force: true });
  const f2Rec2 = join(f2Dir, "heavy-gate.lock.reclaim.2");
  writeFileSync(f2Rec2, '{"token":"live-holder"}');
  const restored = restoreReclaimedLock(f2Rec2, f2Lock);
  const restoredContent = existsSync(f2Lock) ? readFileSync(f2Lock, "utf8") : "";
  expect("1h F2 归还锁在目标空位时经 linkSync 原子还原（返回 true 且内容一致）", restored && restoredContent === '{"token":"live-holder"}', `restored=${restored} content=${restoredContent}`);
}

function caseCliFlagsAndTriggers(): void {
  console.log("\n[2] E16x 两档触发判据与 CLI 参数校验（含 --with-cli 退役与 F1 软链入口）");
  expect("2a 普通编译器/文档改动不触发全量 --full（走 --fast）",
    !needsFullCrossCheck(["compiler/src/verify/decl_check.ts", "docs/plan/todo.md"]) &&
    !needsFullCrossCheck(["compiler/runtime/jrt.ts", "compiler/src/backend/js/gen.ts"]));
  const expectedTriggers = [
    "compiler/src/jenny.ts",
    "compiler/src/jenny_cli.ts",
    "compiler/src/check_file.ts",
    "compiler/src/state_reset.ts",
    "compiler/tools/spec_corpus.ts",
    "compiler/tools/regress.ts",
    "compiler/tools/corpus_bundle.ts",
    "compiler/tools/corpus_bundle_lib.ts",
    "compiler/tools/state_scan.ts",
    "compiler/tools/state_guard.ts",
  ];
  expect("2b E16X_FULL_TRIGGERS 名单恰好为 10 个敏感入口且逐一触发 needsFullCrossCheck",
    E16X_FULL_TRIGGERS.length === 10 &&
    expectedTriggers.every((p) => E16X_FULL_TRIGGERS.includes(p) && needsFullCrossCheck([p])),
    JSON.stringify(E16X_FULL_TRIGGERS));

  // spec_corpus.ts --fast 与退役的 --with-cli 参数校验
  const scBad1 = spawnSync(process.execPath, ["tools/spec_corpus.ts", "--fast"], { cwd: compilerDir, encoding: "utf8" });
  expect("2c spec_corpus 单传 --fast 报用法错误退出 2", scBad1.status === 2, `status=${scBad1.status}`);
  const scRet = spawnSync(process.execPath, ["tools/spec_corpus.ts", "--cross-check", "--with-cli"], { cwd: compilerDir, encoding: "utf8" });
  expect("2d spec_corpus --cross-check --with-cli 退出 2 且提示已退役改用 --full",
    scRet.status === 2 && (scRet.stderr + scRet.stdout).includes("退役") && (scRet.stderr + scRet.stdout).includes("--full"),
    `status=${scRet.status} out=${scRet.stderr}${scRet.stdout}`);

  // regress.ts --jobs / --fast 与退役的 --with-cli 参数校验
  const rgBad1 = spawnSync(process.execPath, ["tools/regress.ts", "--jobs=0"], { cwd: compilerDir, encoding: "utf8" });
  expect("2e regress --jobs=0 退出 2", rgBad1.status === 2, `status=${rgBad1.status}`);
  const rgBad2 = spawnSync(process.execPath, ["tools/regress.ts", "--fast"], { cwd: compilerDir, encoding: "utf8" });
  expect("2f regress 单传 --fast 退出 2", rgBad2.status === 2, `status=${rgBad2.status}`);
  const rgRet = spawnSync(process.execPath, ["tools/regress.ts", "--full", "--with-cli"], { cwd: compilerDir, encoding: "utf8" });
  expect("2g regress --full --with-cli 退出 2 且提示已退役改用 --full",
    rgRet.status === 2 && (rgRet.stderr + rgRet.stdout).includes("退役") && (rgRet.stderr + rgRet.stdout).includes("--full"),
    `status=${rgRet.status} out=${rgRet.stderr}${rgRet.stdout}`);

  // regress.ts --only E1,E2,E3 --jobs=2 并发执行且输出严格按 E1 -> E2 -> E3 顺序
  const rgPar = spawnSync(process.execPath, ["tools/regress.ts", "--only", "E1,E2,E3", "--jobs=2"], { cwd: compilerDir, encoding: "utf8" });
  const ids = [...rgPar.stdout.matchAll(/^\|\s*(E\d+)\s*\|/gm)].map((m) => m[1]);
  expect("2h regress --only E1,E2,E3 --jobs=2 通过且输出严格按原序", rgPar.status === 0 && ids.join(",") === "E1,E2,E3", `status=${rgPar.status} ids=${ids.join(",")} out=${rgPar.stdout.slice(0, 300)}`);

  // 2i（R6/H02）无效环境变量 JENNY_REGRESS_JOBS 不应阻断只读 --catalog；显式 --jobs=0 --catalog 仍报用法错误退出 2
  const rgCatEnv = spawnSync(process.execPath, ["tools/regress.ts", "--catalog"], { cwd: compilerDir, encoding: "utf8", env: { ...process.env, JENNY_REGRESS_JOBS: "0" } });
  expect("2i JENNY_REGRESS_JOBS=0 不阻断只读 --catalog（退出 0）", rgCatEnv.status === 0, `status=${rgCatEnv.status} out=${rgCatEnv.stdout}${rgCatEnv.stderr}`);
  const rgCatFlag = spawnSync(process.execPath, ["tools/regress.ts", "--jobs=0", "--catalog"], { cwd: compilerDir, encoding: "utf8" });
  expect("2j 显式传参 --jobs=0 --catalog 仍报用法错误退出 2", rgCatFlag.status === 2, `status=${rgCatFlag.status}`);

  // 2k（R3/M5 + F1）独立调度模块 regress_schedule.ts 的 E38 独占收尾不变量
  const plan2 = scheduleRegressIds(["E1", "E38", "E9", "E36"], 2);
  expect("2k scheduleRegressIds 将 E38 划入 serialTail 且排除出并发池，重项按 LPT 排序",
    SERIAL_TAIL_IDS.has("E38") &&
    plan2.serialTail.join(",") === "E38" &&
    !plan2.parallel.includes("E38") &&
    plan2.parallel.join(",") === "E9,E36,E1",
    JSON.stringify(plan2));

  // 2l（F1）经软链接绝对路径调用 regress.ts --only E3：必须正常执行并输出 E3 行，不得静默空输出退出 0
  const symDir = join(tmp, "lnk_compiler");
  symlinkSync(compilerDir, symDir, process.platform === "win32" ? "junction" : "dir");
  const rgSym = spawnSync(process.execPath, [join(symDir, "tools", "regress.ts"), "--only", "E3"], { cwd: tmp, encoding: "utf8" });
  expect("2l F1 软链接绝对路径调用 regress.ts --only E3 正常输出 E3 并退出 0",
    rgSym.status === 0 && rgSym.stdout.includes("| E3 |") && rgSym.stdout.includes("1 / 1 项通过"),
    `status=${rgSym.status} out=${rgSym.stdout.slice(0, 300)} err=${rgSym.stderr.slice(0, 300)}`);

  // 2m --full（spec_corpus --cross-check）同样执行 16 条 CLI 壳抽检（耗时 ~7 分钟，传 --fast 时跳过）
  if (!process.argv.includes("--fast")) {
    const scFull = spawnSync(process.execPath, ["tools/spec_corpus.ts", "--cross-check"], { cwd: compilerDir, encoding: "utf8" });
    expect("2m spec_corpus --cross-check（--full 档）通过且汇总行含“× 5 遍”与“CLI 壳抽检 16 条差异 0”",
      scFull.status === 0 && scFull.stdout.includes("× 5 遍") && scFull.stdout.includes("CLI 壳抽检 16 条差异 0"),
      `status=${scFull.status} out=${scFull.stdout.slice(-300)} err=${scFull.stderr.slice(-200)}`);
  }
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

function parseRegressTable(stdout: string): Map<string, { verdict: string; summary: string }> {
  const out = new Map<string, { verdict: string; summary: string }>();
  for (const line of stdout.split("\n")) {
    const m = /^\|\s*(E\d+)\s*\|\s*[^|]+?\s*\|\s*(✅|❌)\s*\|\s*[^|]+?\s*\|\s*(.+?)\s*\|$/.exec(line);
    if (m) out.set(m[1]!, { verdict: m[2]!, summary: m[3]! });
  }
  return out;
}

function caseBatch2InProcAndBundleParity(): void {
  console.log("\n[4] Batch 2：进程内 CLI 对拍与共享检查束 vs --no-bundle 逐项对拍");
  const sampleDir = join(tmp, "batch2_cli");
  mkdirSync(sampleDir, { recursive: true });
  const okFile = join(sampleDir, "ok.jn");
  writeFileSync(okFile, "fn main() -> i64 {\n  return 42\n}\n");
  const badFile = join(sampleDir, "bad.jn");
  writeFileSync(badFile, 'fn main() -> i64 {\n  return "oops"\n}\n');
  const exitFile = join(sampleDir, "fail_run.jn");
  writeFileSync(exitFile, "fn main() -> i64 {\n  assert(1 == 2)\n  return 0\n}\n");

  const cliCases: Array<{ label: string; args: string[] }> = [
    { label: "4a check 正常文件", args: ["check", okFile] },
    { label: "4b check 类型报错", args: ["check", badFile] },
    { label: "4c check --ai-json 报错", args: ["check", "--ai-json", badFile] },
    { label: "4d run --fn main --json 正常退出", args: ["run", "--fn", "main", "--json", okFile] },
    { label: "4e run --fn main 非零退出（assert 失败）", args: ["run", "--fn", "main", exitFile] },
  ];
  for (const tc of cliCases) {
    const sub = spawnSync(process.execPath, ["src/jenny.ts", ...tc.args], { cwd: compilerDir, encoding: "utf8" });
    const inp = runJennyInProcess(tc.args, { cwd: compilerDir });
    const same = sub.status === inp.status && sub.stdout === inp.stdout && sub.stderr === inp.stderr;
    expect(
      `${tc.label}：runJennyInProcess 与真实 CLI 退出码/stdout/stderr 逐字节一致`,
      same,
      `sub=(${sub.status}, out=${JSON.stringify(sub.stdout.slice(0, 120))}, err=${JSON.stringify(sub.stderr.slice(0, 120))}) vs inp=(${inp.status}, out=${JSON.stringify(inp.stdout.slice(0, 120))}, err=${JSON.stringify(inp.stderr.slice(0, 120))})`,
    );
  }

  // 4f 共享检查束 vs --no-bundle 6/6 项对拍（2 核机单跑耗时 ~30 分钟，传 --fast 时跳过本项）
  if (!process.argv.includes("--fast")) {
    const bundleIds = ["E23", "E31", "E32", "E33", "E34", "E36"];
    const rgBundled = spawnSync(process.execPath, ["tools/regress.ts", "--only", bundleIds.join(","), "--jobs=2"], {
      cwd: compilerDir,
      encoding: "utf8",
    });
    const rgPlain = spawnSync(process.execPath, ["tools/regress.ts", "--no-bundle", "--only", bundleIds.join(","), "--jobs=2"], {
      cwd: compilerDir,
      encoding: "utf8",
    });
    const tB = parseRegressTable(rgBundled.stdout);
    const tP = parseRegressTable(rgPlain.stdout);
    const diffs: string[] = [];
    for (const id of bundleIds) {
      const rb = tB.get(id);
      const rp = tP.get(id);
      if (!rb || !rp || rb.verdict !== rp.verdict || rb.summary !== rp.summary) {
        diffs.push(`${id}: bundled=${JSON.stringify(rb)} vs no-bundle=${JSON.stringify(rp)}`);
      }
    }
    expect(
      "4f 共享检查束（E23/E31/E32/E33/E34/E36）与 --no-bundle 退出码及 6/6 汇总逐字符一致",
      rgBundled.status === 0 && rgPlain.status === 0 && diffs.length === 0,
      `bundled=${rgBundled.status} plain=${rgPlain.status} diffs=${diffs.join("; ")}`,
    );
  }

  // 4g R1 异常传播与 N4 重试去重纯函数单测
  const { passed: cbPassed } = runCorpusBundleUnitTests();
  expect("4g corpus_bundle R1 异常传播与 N4 重试去重 4 条断言全部通过", cbPassed === 4, `cbPassed=${cbPassed}`);
}

function caseRuntimeAutoConcurrency(): void {
  console.log("\n[5] 运行时 CPU + 空闲内存自适应并发（2c4G / 20c32G / cgroup / 嵌套池）");
  const GiB = 1024 * 1024 * 1024;
  const MiB = 1024 * 1024;

  // 5a Linux /proc/meminfo MemAvailable 解析
  const memSample = [
    "MemTotal:        4096000 kB",
    "MemFree:          180000 kB",
    "MemAvailable:    2457600 kB",
    "Buffers:          120000 kB",
  ].join("\n");
  expect(
    "5a parseLinuxMemAvailableBytes 正确提取 MemAvailable（忽略偏小的 MemFree）",
    parseLinuxMemAvailableBytes(memSample) === 2457600 * 1024,
  );
  expect("5b 缺失 MemAvailable 时返回 null（回退 os.freemem）", parseLinuxMemAvailableBytes("MemFree: 100 kB\n") === null);

  // 5c cgroup v2 限额余量读取
  const cgV2 = readCgroupMemoryHeadroomBytes(16 * GiB, (p) => {
    if (p === "/sys/fs/cgroup/memory.max") return String(4 * GiB);
    if (p === "/sys/fs/cgroup/memory.current") return String(2.5 * GiB);
    return null;
  });
  expect(
    "5c cgroup v2 正确计算容器剩余内存（4G - 2.5G = 1.5G）",
    cgV2.version === "cgroup_v2" && cgV2.limitBytes === 4 * GiB && cgV2.availableBytes === 1.5 * GiB,
    JSON.stringify(cgV2),
  );

  // 5d 2 核 4G 远程开发机：空闲 2.4 GiB → regress 开 2 并发；空闲降到 1.5 GiB → 自动降档至 1 防 OOM
  const r2c4gHealthy = computeAutoConcurrency(
    { platform: "linux", cpuCount: 2, totalMemBytes: 4 * GiB, availableMemBytes: Math.floor(2.4 * GiB), memSource: "proc_meminfo", parentJobs: 1 },
    { perWorkerMB: 768 },
  );
  expect(
    "5d 2 核 4G 空闲 2.4 GiB 时 regress 自动开 2 并发",
    r2c4gHealthy.jobs === 2 && r2c4gHealthy.memLimit === 2 && r2c4gHealthy.cpuLimit === 2,
    JSON.stringify(r2c4gHealthy),
  );

  const r2c4gTight = computeAutoConcurrency(
    { platform: "linux", cpuCount: 2, totalMemBytes: 4 * GiB, availableMemBytes: Math.floor(1.5 * GiB), memSource: "proc_meminfo", parentJobs: 1 },
    { perWorkerMB: 768 },
  );
  expect(
    "5e 2 核 4G 空闲仅 1.5 GiB（如并行跑第二批）时自动降档至 1 且标记 memory 受限",
    r2c4gTight.jobs === 1 && r2c4gTight.limitedBy === "memory",
    JSON.stringify(r2c4gTight),
  );

  // 5f 嵌套感知：2 核 4G 下由 regress（parentJobs=2）拉起 E50 c99_diff 时，子并发自动收窄至 1 防嵌套过载
  const rNested = computeAutoConcurrency(
    { platform: "linux", cpuCount: 2, totalMemBytes: 4 * GiB, availableMemBytes: Math.floor(2.5 * GiB), memSource: "proc_meminfo", parentJobs: 2 },
    { perWorkerMB: 640, maxCap: 16 },
  );
  expect(
    "5f 2 核 4G 嵌套在 parentJobs=2 的 regress 内时，c99_diff 子并发收敛为 1（limitedBy=nested）",
    rNested.jobs === 1 && rNested.limitedBy === "nested",
    JSON.stringify(rNested),
  );

  // 5g 20 核 32G 开发机：空闲 12.5 GiB → regress 按内存安全上限开 15、c99_diff 单跑封顶 16；空闲降到 2.5 GiB → 降档至 2
  const r20c32g = computeAutoConcurrency(
    { platform: "win32", cpuCount: 20, totalMemBytes: 32 * GiB, availableMemBytes: Math.floor(12.5 * GiB), memSource: "os_freemem", parentJobs: 1 },
    { perWorkerMB: 768 },
  );
  expect(
    "5g 20 核 32G 空闲 12.5 GiB 时 regress 自动按内存安全算得 15 并发（保留 1 GiB 缓冲）",
    r20c32g.jobs === 15 && r20c32g.reserveBytes === 1024 * MiB && r20c32g.limitedBy === "memory",
    JSON.stringify(r20c32g),
  );

  const r20cLowMem = computeAutoConcurrency(
    { platform: "win32", cpuCount: 20, totalMemBytes: 32 * GiB, availableMemBytes: Math.floor(2.5 * GiB), memSource: "os_freemem", parentJobs: 1 },
    { perWorkerMB: 768 },
  );
  expect(
    "5h 20 核 32G 空闲降到 2.5 GiB 时自动降档至 2 并发防止换页",
    r20cLowMem.jobs === 2 && r20cLowMem.limitedBy === "memory",
    JSON.stringify(r20cLowMem),
  );

  const rC99Standalone = computeAutoConcurrency(
    { platform: "win32", cpuCount: 20, totalMemBytes: 32 * GiB, availableMemBytes: Math.floor(12.5 * GiB), memSource: "os_freemem", parentJobs: 1 },
    { perWorkerMB: 640, maxCap: 16 },
  );
  expect(
    "5i 20 核 32G 单跑 c99_diff 自动扩展至 maxCap=16（不再硬编码封顶 4）",
    rC99Standalone.jobs === 16 && rC99Standalone.limitedBy === "cap",
    JSON.stringify(rC99Standalone),
  );

  const note = formatAutoConcurrencyNote(r2c4gTight);
  expect("5j formatAutoConcurrencyNote 含核数、空闲 GiB 与限制原因", note.includes("2 核") && note.includes("1.5/4.0 GiB") && note.includes("内存受限"), note);

  // 5k 微调后预算：2 核 4G 空闲 1.8 GiB 时 regress（512 MiB）与单跑 c99_diff（480 MiB）均可稳定开 2 并发；降到 1.4 GiB 仍自动降档至 1 防 OOM
  const r2c4gTunedOk = computeAutoConcurrency(
    { platform: "linux", cpuCount: 2, totalMemBytes: 4 * GiB, availableMemBytes: Math.floor(1.8 * GiB), memSource: "proc_meminfo", parentJobs: 1 },
    { perWorkerMB: 512 },
  );
  const r2c4gTunedTight = computeAutoConcurrency(
    { platform: "linux", cpuCount: 2, totalMemBytes: 4 * GiB, availableMemBytes: Math.floor(1.4 * GiB), memSource: "proc_meminfo", parentJobs: 1 },
    { perWorkerMB: 512 },
  );
  const rC99Tuned2c = computeAutoConcurrency(
    { platform: "linux", cpuCount: 2, totalMemBytes: 4 * GiB, availableMemBytes: Math.floor(1.7 * GiB), memSource: "proc_meminfo", parentJobs: 1 },
    { perWorkerMB: 480, maxCap: 16 },
  );
  expect(
    "5k 2 核 4G 预算微调（regress=512M / c99_diff=480M）：1.7-1.8G 开 2 并发，1.4G 仍回落 1 防 OOM",
    r2c4gTunedOk.jobs === 2 && r2c4gTunedTight.jobs === 1 && r2c4gTunedTight.limitedBy === "memory" && rC99Tuned2c.jobs === 2,
    JSON.stringify({ r2c4gTunedOk, r2c4gTunedTight, rC99Tuned2c }),
  );
}

function caseP0PerfAndC99BinCache(): void {
  console.log("\n[6] P0 提速：HEAVY_RANK E49 优先、--fail-fast 与 C99 内容寻址二进制缓存");

  // 6a HEAVY_RANK 调度：BUNDLE 居首，E49 紧随其后（先于 E50/E16/E52/轻项），E38 独占收尾
  const sched = scheduleRegressIds(["E1", "E38", "E48", "E49", "E50", "E16", "BUNDLE", "E52"], 2);
  expect(
    "6a HEAVY_RANK 调度把 E49 排在 BUNDLE 之后、E50/E16/E52 之前，消除尾部单核空转",
    sched.parallel[0] === "BUNDLE" &&
      sched.parallel[1] === "E49" &&
      sched.parallel.indexOf("E49") < sched.parallel.indexOf("E50") &&
      sched.parallel.indexOf("E48") < sched.parallel.indexOf("E1") &&
      sched.serialTail.length === 1 &&
      sched.serialTail[0] === "E38",
    JSON.stringify(sched),
  );

  // 6b regress --help 包含 --fail-fast，且 --fail-fast 与单快项配合正常退出 0
  const helpR = spawnSync(process.execPath, ["tools/regress.ts", "--help"], { cwd: compilerDir, encoding: "utf8" });
  expect("6b regress --help 声明 --fail-fast", helpR.status === 0 && helpR.stdout.includes("--fail-fast"), helpR.stdout.slice(0, 200));
  const ffOk = spawnSync(process.execPath, ["tools/regress.ts", "--fail-fast", "--only", "E6,E7"], { cwd: compilerDir, encoding: "utf8" });
  expect("6c regress --fail-fast 全绿输出与退出码 0 正常", ffOk.status === 0 && ffOk.stdout.includes("2 / 2 项通过") && !ffOk.stdout.includes("提前中止"), ffOk.stdout.slice(-200));

  // 6d normalizeCForBinCacheHash 仅剥离 #line 的临时目录前缀，保留行号、基名与全部 C 代码
  const n1 = normalizeCForBinCacheHash('#line 12 "/tmp/jenny-aaa111/sub/case.jn"\nint x = 1;\n');
  const n2 = normalizeCForBinCacheHash('#line 12 "/tmp/jenny-bbb222/other/case.jn"\nint x = 1;\n');
  const n3 = normalizeCForBinCacheHash('#line 13 "/tmp/jenny-bbb222/other/case.jn"\nint x = 1;\n');
  expect("6d #line 路径归一化：不同临时目录归一相同、不同行号保持不同", n1 === n2 && n1 !== n3 && n1.includes('#line 12 "case.jn"'), JSON.stringify({ n1, n2, n3 }));

  // 6e C99 内容寻址二进制缓存：首编 miss → 同源不同 #line 目录 hit（删输出不毁缓存）→ 改 1 字节 miss → JENNY_NO_C99_BIN_CACHE=1 绕过
  const c99Cache = join(tmp, "c99_bin_cache");
  const makeCg = (tmpTag: string, retVal: number): C99CodegenResult => ({
    buildCfgHeader: [
      "#ifndef JENNY_BUILD_CFG_H",
      "#define JENNY_BUILD_CFG_H",
      "#define JENNY_RT_ENABLE_FRAME_STACK 0",
      "#define JENNY_RT_ENABLE_ARENA 0",
      "#define JENNY_RT_ENABLE_HANDLE 0",
      "#define JENNY_RT_GC_MODE 0",
      "#endif",
      "",
    ].join("\n"),
    headers: [],
    units: [],
    cSource: [
      "#include <stdio.h>",
      `#line 1 "/tmp/jenny-${tmpTag}/app.jn"`,
      `int main(void) { printf("RES=%d\\n", ${retVal}); return 0; }`,
      "",
    ].join("\n"),
    targetPtrBytes: 8,
    entryMode: { kind: "main" },
    testCases: [],
    lowerSummary: "",
  });

  const b1 = buildC99Binary(makeCg("run1", 42), { cacheDir: c99Cache });
  const r1 = runC99Binary(b1.binaryPath);
  rmSync(dirname(b1.binaryPath), { recursive: true, force: true });
  expect("6e-1 首次编译 binCacheHit=false 且二进制执行返回 RES=42", b1.binCacheHit === false && r1.exitCode === 0 && r1.stdout.trim() === "RES=42", JSON.stringify({ b1, r1 }));

  const b2 = buildC99Binary(makeCg("run2", 42), { cacheDir: c99Cache });
  const r2 = runC99Binary(b2.binaryPath);
  rmSync(dirname(b2.binaryPath), { recursive: true, force: true });
  expect("6e-2 同 C 源（不同 #line 临时目录）且上次输出已删仍 binCacheHit=true 且实跑返回 RES=42", b2.binCacheHit === true && r2.exitCode === 0 && r2.stdout.trim() === "RES=42", JSON.stringify({ b2, r2 }));

  const b3 = buildC99Binary(makeCg("run3", 43), { cacheDir: c99Cache });
  const r3 = runC99Binary(b3.binaryPath);
  rmSync(dirname(b3.binaryPath), { recursive: true, force: true });
  expect("6e-3 C 源码改动 1 字节自动失效重编（binCacheHit=false）并实跑返回 RES=43", b3.binCacheHit === false && r3.exitCode === 0 && r3.stdout.trim() === "RES=43", JSON.stringify({ b3, r3 }));

  const prevBypass = process.env["JENNY_NO_C99_BIN_CACHE"];
  process.env["JENNY_NO_C99_BIN_CACHE"] = "1";
  try {
    const b4 = buildC99Binary(makeCg("run4", 42), { cacheDir: c99Cache });
    const r4 = runC99Binary(b4.binaryPath);
    rmSync(dirname(b4.binaryPath), { recursive: true, force: true });
    expect("6e-4 JENNY_NO_C99_BIN_CACHE=1 强制绕过缓存重编（binCacheHit=false）", b4.binCacheHit === false && r4.exitCode === 0 && r4.stdout.trim() === "RES=42", JSON.stringify({ b4, r4 }));
  } finally {
    if (prevBypass === undefined) delete process.env["JENNY_NO_C99_BIN_CACHE"];
    else process.env["JENNY_NO_C99_BIN_CACHE"] = prevBypass;
  }
}

try {
  await caseHeavyGateLock();
  caseCliFlagsAndTriggers();
  casePreflightImpactExtract();
  caseBatch2InProcAndBundleParity();
  caseRuntimeAutoConcurrency();
  caseP0PerfAndC99BinCache();
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

console.log(`\n${failures.length === 0 ? "全部通过" : "有失败"}：通过 ${passed} 条，失败 ${failures.length} 条`);
for (const f of failures) console.log("  FAIL " + f);
process.exitCode = failures.length === 0 ? 0 : 1;
