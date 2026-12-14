// ============================================================================
// T-20261206-orch-verify-and-cache 专项测试：
//   1. tools/lib/neutral_paths.ts：isRegressNeutralPath / isImpactNeutralPath / impactTreeKey
//   2. compiler/tools/impact_scan.ts：双树缓存（--cur-cache / --cur-key）与 2 核分片（--jobs）确定性
//   3. tools/preflight.ts：--skip-closure / --skip-formal 与双树缓存参数 impactCacheArgs
//   4. tools/orchestrator/gates.ts：formalCacheUsable / impactCacheUsable 中性合入保活与失败关闭
//   5. tools/orchestrator/verify_rpc.ts + tools/orchestrator.ts verify + state_machine.ts 端到端链路
//
// 运行：node tools/tests/orch_verify_and_cache_test.ts
// ============================================================================

import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { isImpactNeutralPath, isImpactNeutralPathWith, isImpactScanExcludedPath, isImpactTreeInputPath, isRegressNeutralPath, isRegressNeutralPathWith, impactTreeKey } from "../lib/neutral_paths.ts";
import { impactCacheArgs, runPreflight } from "../preflight.ts";
import { extractRegressTimingBody, formalCacheUsable, impactCacheUsable, regressReusable, regressSkipDecision, runPreflightGate, type GateEnv } from "../orchestrator/gates.ts";
import { heavyGateLockPath, validateBatchWarnings } from "../orchestrator/store.ts";
import { validateBatchSpec } from "../orchestrator/types.ts";
import { startVerifyServer, runVerifyClient, VERIFY_TOKEN_ENV, VERIFY_URL_ENV } from "../orchestrator/verify_rpc.ts";
import { promptImplementing } from "../orchestrator/prompts.ts";
import { createContext, normalizeOptionNextStage, resolveSafeSessionId, runBatch, stepTask } from "../orchestrator/state_machine.ts";
import { main as orchMain } from "../orchestrator.ts";
import type {
  AgentReceipt, LarkMessage, Notifier, PrepareResult, RunAgentOpts, RunAgentResult,
  WorkerRunner,
} from "../orchestrator/types.ts";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

let passed = 0;
let failed = 0;

function expect(name: string, ok: boolean, detail = ""): void {
  if (ok) {
    passed++;
    console.log("  ✅ " + name);
  } else {
    failed++;
    console.error("  ❌ " + name + (detail === "" ? "" : "\n     " + detail));
  }
}

function G(cwd: string, args: string[]): string {
  const r = spawnSync("git", args, { cwd, encoding: "utf8" });
  if (r.status !== 0) throw new Error("git " + args.join(" ") + " failed: " + r.stderr + r.stdout);
  return r.stdout;
}

function put(root: string, rel: string, content: string): void {
  const p = join(root, rel);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, content);
}

function initGitRepo(dir: string): void {
  mkdirSync(dir, { recursive: true });
  G(dir, ["init", "-q", "-b", "develop"]);
  G(dir, ["config", "user.name", "test"]);
  G(dir, ["config", "user.email", "test@jenny.invalid"]);
}

function httpRaw(url: string, opts: { method?: string; token?: string; body?: string }): Promise<{ status: number; body: string }> {
  return new Promise((res, rej) => {
    const u = new URL(url);
    const req = http.request({
      hostname: u.hostname,
      port: Number(u.port),
      path: u.pathname,
      method: opts.method ?? "POST",
      headers: {
        ...(opts.token === undefined ? {} : { Authorization: "Bearer " + opts.token }),
        "Content-Type": "application/json",
      },
    }, (r) => {
      let data = "";
      r.on("data", (c) => { data += String(c); });
      r.on("end", () => res({ status: r.statusCode ?? 0, body: data }));
    });
    req.on("error", rej);
    if (opts.body !== undefined) req.write(opts.body);
    req.end();
  });
}

const tmp = mkdtempSync(join(tmpdir(), "jenny_orch_verify_test_"));

try {
  // -------------------------------------------------------------------------
  // [1] neutral_paths.ts：单一真值源与 impactTreeKey
  // -------------------------------------------------------------------------
  console.log("\n[1] neutral_paths：isRegressNeutralPath / isImpactNeutralPath / impactTreeKey");
  expect("docs/log/*.md 与 docs/handoff/*.md、MEMORY.md、plan.md、docs/design/specs/proposal/*.md 均为 regress/impact 双中性",
    isRegressNeutralPath("docs/log/tasks/T-1.md") && isImpactNeutralPath("docs/log/tasks/T-1.md") &&
    isRegressNeutralPath("docs/handoff/T-1.md") && isImpactNeutralPath("docs/handoff/T-1.md") &&
    isRegressNeutralPath("docs/orchestrator/batches/B/plan.md") && isImpactNeutralPath("docs/orchestrator/batches/B/plan.md") &&
    isRegressNeutralPath("MEMORY.md") && isImpactNeutralPath("MEMORY.md") &&
    isRegressNeutralPath("docs/tests/2026-12-06_report.md") && isImpactNeutralPath("docs/tests/2026-12-06_report.md") &&
    isRegressNeutralPath("docs/design/specs/proposal/README.md") && isImpactNeutralPath("docs/design/specs/proposal/README.md") &&
    isRegressNeutralPath("docs/design/specs/proposal/p39.md") && isImpactNeutralPath("docs/design/specs/proposal/p39.md"));
  expect("compiler/、formal/、docs/design/specs/reference|candidate|tests|README.md、proposal/*.jn、docs/ledger/ 与嵌套 docs/tests/probes/ 均非中性",
    !isImpactNeutralPath("compiler/src/check_file.ts") &&
    !isImpactNeutralPath("formal/JennyCore/Basic.lean") &&
    !isImpactNeutralPath("docs/design/specs/reference/01_syntax.md") &&
    !isImpactNeutralPath("docs/design/specs/candidate/01_concurrency.md") &&
    !isImpactNeutralPath("docs/design/specs/tests/35_k0_axiom_examples.md") &&
    !isImpactNeutralPath("docs/design/specs/README.md") &&
    !isRegressNeutralPath("docs/design/specs/proposal/sample.jn") &&
    !isImpactNeutralPath("docs/design/specs/proposal/sample.jn") &&
    !isImpactNeutralPath("docs/ledger/compiler.md") &&
    !isImpactNeutralPath("docs/tests/foo_probes/a.jn"));
  expect("即使放在 docs/log/ 下的 .jn / .jni / .toml 也不算 impact 中性（防漏扫）",
    isRegressNeutralPath("docs/log/snippet.jn") &&
    !isImpactNeutralPath("docs/log/snippet.jn") &&
    !isImpactNeutralPath("docs/log/snippet.jni") &&
    !isImpactNeutralPath("docs/log/jenny.toml"));

  const r1 = join(tmp, "treekey_repo");
  initGitRepo(r1);
  put(r1, "compiler/src/a.ts", "export const a = 1;\n");
  put(r1, "library/x.jni", "pub fn f() -> void\n");
  G(r1, ["add", "-A"]);
  G(r1, ["commit", "-q", "-m", "base"]);
  const c0 = G(r1, ["rev-parse", "HEAD"]).trim();
  const k0 = impactTreeKey(r1, c0);
  put(r1, "docs/log/tasks/T-20261206-x.md", "# log\n");
  put(r1, "docs/handoff/T-20261206-x.md", "## 完成情况汇总\n");
  G(r1, ["add", "-A"]);
  G(r1, ["commit", "-q", "-m", "neutral docs"]);
  const c1 = G(r1, ["rev-parse", "HEAD"]).trim();
  const k1 = impactTreeKey(r1, c1);
  put(r1, "docs/log/stray.jn", "fn main() {}\n");
  G(r1, ["add", "-A"]);
  G(r1, ["commit", "-q", "-m", "stray jn in docs/log"]);
  const c2 = G(r1, ["rev-parse", "HEAD"]).trim();
  const k2 = impactTreeKey(r1, c2);
  expect("impactTreeKey：仅增改 docs/log/*.md 与 docs/handoff/*.md 时键完全不变；新增任意 .jn 时键立即变化",
    k0 !== null && k0.startsWith("tree-") && k0 === k1 && k2 !== null && k2 !== k1,
    JSON.stringify({ k0, k1, k2 }));

  const argsDual = impactCacheArgs(r1, c0, c1);
  expect("impactCacheArgs 同时携带 --base-cache/--base-key 与 --cur-cache/--cur-key 且两键相等（中性提交）",
    argsDual.includes("--base-cache") && argsDual.includes("--base-key") &&
    argsDual.includes("--cur-cache") && argsDual.includes("--cur-key") &&
    argsDual[argsDual.indexOf("--base-key") + 1] === argsDual[argsDual.indexOf("--cur-key") + 1],
    JSON.stringify(argsDual));

  // -------------------------------------------------------------------------
  // [2] impact_scan.ts：双树缓存 + 2 核分片确定性（选 ≥ 32 文件的目录，真正命中 2 路分片路径）
  // -------------------------------------------------------------------------
  console.log("\n[2] impact_scan.ts：双树缓存 + 2 核分片确定性（120 文件真实分片）");
  const cacheDir = join(tmp, "impact_cache");
  const jsonJ1 = join(tmp, "imp_j1.json");
  const jsonBaseWarm = join(tmp, "imp_warm.json");
  const jsonSharded = join(tmp, "imp_sharded.json");
  const jsonHit = join(tmp, "imp_hit.json");
  const jsonRev = join(tmp, "imp_rev.json");
  const impScript = join(REPO, "compiler", "tools", "impact_scan.ts");
  const runImp = (extra: string[]): ReturnType<typeof spawnSync> =>
    spawnSync(process.execPath, [impScript, REPO, REPO, "--filter", "docs/tests/2026-11-14_s2_2_2_batch2_probes", "--report-only", ...extra], { cwd: REPO, encoding: "utf8" });

  // 1) 单核基线；2) 预热基准缓存；3) 基准全命中 + 当前 2 核真分片（120 文件 >= 32 门槛，curWorkers=2）；4) 双树全命中；5) 倒序
  const rJ1 = runImp(["--jobs", "1", "--json", jsonJ1]);
  const rWarm = runImp(["--jobs", "2", "--base-cache", cacheDir, "--base-key", "kbase", "--json", jsonBaseWarm]);
  const rSharded = runImp(["--jobs", "2", "--base-cache", cacheDir, "--base-key", "kbase", "--cur-cache", cacheDir, "--cur-key", "kcur", "--json", jsonSharded]);
  const rHit = runImp(["--jobs", "2", "--base-cache", cacheDir, "--base-key", "kbase", "--cur-cache", cacheDir, "--cur-key", "kcur", "--json", jsonHit]);
  const rRev = runImp(["--jobs", "2", "--reverse", "--base-cache", cacheDir, "--base-key", "kbase", "--cur-cache", cacheDir, "--cur-key", "kcur", "--json", jsonRev]);
  const rBad = runImp(["--cur-cache", cacheDir]);

  const resJ1 = rJ1.status === 0 ? JSON.parse(readFileSync(jsonJ1, "utf8")) : null;
  const resWarm = rWarm.status === 0 ? JSON.parse(readFileSync(jsonBaseWarm, "utf8")) : null;
  const resSharded = rSharded.status === 0 ? JSON.parse(readFileSync(jsonSharded, "utf8")) : null;
  const resHit = rHit.status === 0 ? JSON.parse(readFileSync(jsonHit, "utf8")) : null;
  const resRev = rRev.status === 0 ? JSON.parse(readFileSync(jsonRev, "utf8")) : null;
  expect("impact_scan 可比文件数 >= 32（确保真正进入 2 核分片），且 --jobs 1 / 双树冷跑 / 基准命中+当前2核分片三份 results 字节级完全一致",
    rJ1.status === 0 && rWarm.status === 0 && rSharded.status === 0 &&
    resJ1 !== null && resJ1.comparable >= 32 &&
    JSON.stringify(resJ1.results) === JSON.stringify(resWarm.results) &&
    JSON.stringify(resJ1.results) === JSON.stringify(resSharded.results) &&
    String(rSharded.stdout).includes("基准缓存命中 " + resSharded.comparable + " / " + resSharded.comparable) &&
    String(rSharded.stdout).includes("当前缓存命中 0 / " + resSharded.comparable),
    "comparable=" + resJ1?.comparable + " j1=" + rJ1.status + " sharded=" + rSharded.status + " stdout=" + String(rSharded.stdout).slice(-300));
  expect("impact_scan 双树缓存全命中（0 文件重检）且结果一致",
    rHit.status === 0 && resHit !== null &&
    JSON.stringify(resHit.results) === JSON.stringify(resJ1.results) &&
    String(rHit.stdout).includes("当前缓存命中 " + resHit.comparable + " / " + resHit.comparable) &&
    String(rHit.stdout).includes("基准缓存命中 " + resHit.comparable + " / " + resHit.comparable),
    String(rHit.stdout).slice(-400));
  expect("impact_scan --reverse 与正序结果完全一致且不报缓存命中",
    rRev.status === 0 && resRev !== null && JSON.stringify(resRev.results) === JSON.stringify(resJ1.results) &&
    !String(rRev.stdout).includes("当前缓存命中"),
    String(rRev.stdout).slice(-300));
  expect("impact_scan 只给 --cur-cache 不给 --cur-key 时退出码 2", rBad.status === 2, "status=" + rBad.status);

  // -------------------------------------------------------------------------
  // [3] gates.ts：formalCacheUsable / impactCacheUsable 中性合入保活与失败关闭
  // -------------------------------------------------------------------------
  console.log("\n[3] gates.ts：formalCacheUsable / impactCacheUsable 中性合入保活与失败关闭");
  const r2 = join(tmp, "neutral_merge_repo");
  initGitRepo(r2);
  put(r2, "compiler/src/x.ts", "export const x = 1;\n");
  put(r2, "docs/log/tasks/T-20261206-a.md", "# a\n");
  G(r2, ["add", "-A"]);
  G(r2, ["commit", "-q", "-m", "base"]);
  G(r2, ["checkout", "-q", "-b", "orch/T-20261206-a"]);
  put(r2, "compiler/src/x.ts", "export const x = 2;\n");
  G(r2, ["add", "-A"]);
  G(r2, ["commit", "-q", "-m", "impl code"]);
  const implSha = G(r2, ["rev-parse", "HEAD"]).trim();

  // 线性中性文档提交（模拟 verify 后写日志/交接单）
  put(r2, "docs/log/tasks/T-20261206-a.md", "# a\n实测 47/47\n");
  put(r2, "docs/handoff/T-20261206-a.md", "## 完成情况汇总\n");
  G(r2, ["add", "-A"]);
  G(r2, ["commit", "-q", "-m", "docs log"]);
  const logSha = G(r2, ["rev-parse", "HEAD"]).trim();

  // develop 上合入他人纯文档提交，再 merge 进分支
  G(r2, ["checkout", "-q", "develop"]);
  put(r2, "docs/log/tasks/T-20261206-other.md", "# other\n");
  put(r2, "docs/orchestrator/batches/B1/plan.md", "# plan\n");
  G(r2, ["add", "-A"]);
  G(r2, ["commit", "-q", "-m", "other docs on develop"]);
  const devNeutralSha = G(r2, ["rev-parse", "HEAD"]).trim();
  G(r2, ["checkout", "-q", "orch/T-20261206-a"]);
  G(r2, ["merge", "-q", "--no-ff", "--no-edit", devNeutralSha]);
  const mergeNeutralSha = G(r2, ["rev-parse", "HEAD"]).trim();

  // develop 上合入代码改动，再 merge 进分支
  G(r2, ["checkout", "-q", "develop"]);
  put(r2, "lib/dev_moved.txt", "code\n");
  G(r2, ["add", "-A"]);
  G(r2, ["commit", "-q", "-m", "code on develop"]);
  const devCodeSha = G(r2, ["rev-parse", "HEAD"]).trim();
  G(r2, ["checkout", "-q", "orch/T-20261206-a"]);
  G(r2, ["merge", "-q", "--no-ff", "--no-edit", devCodeSha]);
  const mergeCodeSha = G(r2, ["rev-parse", "HEAD"]).trim();

  expect("formalCacheUsable：线性中性文档提交与纯文档合并提交均返回 true",
    formalCacheUsable(r2, implSha, logSha) === true &&
    formalCacheUsable(r2, logSha, mergeNeutralSha) === true &&
    formalCacheUsable(r2, implSha, mergeNeutralSha) === true);
  expect("formalCacheUsable：合并带入非中性文件（lib/dev_moved.txt）或非法 SHA 一律返回 false（失败关闭）",
    formalCacheUsable(r2, logSha, mergeCodeSha) === false &&
    formalCacheUsable(r2, "0".repeat(40), mergeNeutralSha) === false);
  expect("impactCacheUsable：logSha → mergeNeutralSha（未改本单任务日志）可复用；implSha → logSha（改了本单任务日志）必须重核 impact-predict",
    impactCacheUsable(r2, logSha, mergeNeutralSha, "T-20261206-a") === true &&
    impactCacheUsable(r2, implSha, logSha, "T-20261206-a") === false &&
    impactCacheUsable(r2, logSha, mergeCodeSha, "T-20261206-a") === false);

  // -------------------------------------------------------------------------
  // [4] preflight.ts --skip-closure 与 --skip-formal
  // -------------------------------------------------------------------------
  console.log("\n[4] preflight.ts：--skip-closure 跳过第 2 项、--skip-formal 跳过第 9 项");
  const rPf = join(tmp, "pf_repo");
  initGitRepo(rPf);
  put(rPf, "docs/rules/agent_collaboration.md", "# 协作\n\n## 1. Agent 表\n\n| 标识 | 说明 |\n| :--- | :--- |\n| `agy-code` | code |\n");
  put(rPf, "compiler/src/jenny.ts", "process.exit(0);\n");
  G(rPf, ["add", "-A"]);
  G(rPf, ["commit", "-q", "-m", "base"]);
  G(rPf, ["checkout", "-q", "-b", "orch/T-20261206-pf"]);
  put(rPf, "formal/JennyCore/Test.lean", "-- lean\n");
  G(rPf, ["add", "-A"]);
  G(rPf, ["commit", "-q", "-m", "[agy-code] feat(formal): test\n\nAgent: agy-code\nTask: T-20261206-pf\n"]);
  const pfJson = join(tmp, "pf_skip.json");
  const pfCode = await runPreflight(rPf, {
    task: "T-20261206-pf", base: "develop", predict: null,
    skipImpact: true, skipCensus: true, skipClosure: true, skipFormal: true,
    impactFilters: [], json: pfJson,
  });
  const pfRep = JSON.parse(readFileSync(pfJson, "utf8")) as { checks: { id: number; status: string }[] };
  const c2Status = pfRep.checks.find((c) => c.id === 2)?.status;
  const c9Status = pfRep.checks.find((c) => c.id === 9)?.status;
  expect("preflight --skip-closure --skip-formal 跳过第 2 项与第 9 项并返回退出码 0",
    pfCode === 0 && c2Status === "skip" && c9Status === "skip",
    JSON.stringify({ pfCode, c2Status, c9Status, checks: pfRep.checks }));

  // 不带 --skip-closure 时，缺少任务日志与交接单的第 2 项必须失败
  const pfFailCode = await runPreflight(rPf, {
    task: "T-20261206-pf", base: "develop", predict: null,
    skipImpact: true, skipCensus: true, skipFormal: true,
    impactFilters: [], json: null,
  });
  expect("不带 --skip-closure 时，缺少任务日志/交接单照常拦截（退出码 1）", pfFailCode === 1, "code=" + pfFailCode);

  // -------------------------------------------------------------------------
  // [5] verify_rpc.ts：鉴权、单飞并发拦截与未在编排会话内提示
  // -------------------------------------------------------------------------
  console.log("\n[5] verify_rpc.ts：Bearer 鉴权、防并发、无环境变量提示");
  let releaseFirst!: () => void;
  const firstStarted = new Promise<void>((r) => { /* resolved inside handler */ void r; });
  void firstStarted;
  let startedResolve!: () => void;
  const startedP = new Promise<void>((r) => { startedResolve = r; });
  const srv = await startVerifyServer(async (req) => {
    startedResolve();
    await new Promise<void>((r) => { releaseFirst = r; });
    return { ok: true, outcome: "pass", exitCode: 0, output: "verified full=" + String(req.fullPreflight) };
  });
  try {
    const r403 = await httpRaw(srv.url, { token: "wrong-token", body: "{}" });
    const rNoTok = await httpRaw(srv.url, { body: "{}" });
    const r404 = await httpRaw(srv.url.replace("/verify", "/other"), { token: srv.token, body: "{}" });
    expect("verify RPC 鉴权与路由拦截：错 Token / 无 Token 403、错路径 404",
      r403.status === 403 && rNoTok.status === 403 && r404.status === 404,
      JSON.stringify({ r403: r403.status, rNoTok: rNoTok.status, r404: r404.status }));

    // 并发单飞锁测试
    const p1 = runVerifyClient({ env: { [VERIFY_URL_ENV]: srv.url, [VERIFY_TOKEN_ENV]: srv.token }, fullPreflight: true });
    await startedP;
    const p2 = await runVerifyClient({ env: { [VERIFY_URL_ENV]: srv.url, [VERIFY_TOKEN_ENV]: srv.token } });
    releaseFirst();
    const res1 = await p1;
    expect("verify RPC 并发拦截：第二路并发请求被拒（exitCode 1），第一路正常返回 exitCode 0",
      res1.exitCode === 0 && res1.output.includes("verified full=true") &&
      p2.exitCode === 1 && p2.output.includes("仍在执行中"),
      JSON.stringify({ res1, p2 }));
  } finally {
    await srv.close();
  }

  // 会话外运行 orchestrator.ts verify
  const outNoEnv: string[] = [];
  const codeNoEnv = await orchMain(["verify"], { cwd: REPO, out: (s) => outNoEnv.push(s) });
  expect("编排会话外调用 orchestrator.ts verify 退出码 1 并提示仅在 IMPLEMENTING 会话内可用",
    codeNoEnv === 1 && outNoEnv.join("\n").includes("IMPLEMENTING"),
    outNoEnv.join("\n"));

  // close() 等待在途处理器结束，且处理器内 req.isClosed() 变为 true（防孤儿 verify 跨阶段写状态）
  let releaseLate!: () => void;
  let lateStartedResolve!: () => void;
  const lateStarted = new Promise<void>((r) => { lateStartedResolve = r; });
  let sawClosedInHandler = false;
  let handlerFinishedBeforeCloseResolved = false;
  let closeResolved = false;
  const srvClose = await startVerifyServer(async (req) => {
    lateStartedResolve();
    await new Promise<void>((r) => { releaseLate = r; });
    sawClosedInHandler = req.isClosed();
    handlerFinishedBeforeCloseResolved = !closeResolved;
    return { ok: false, outcome: "fail", exitCode: 1, output: "discarded" };
  });
  const lateCall = runVerifyClient({ env: srvClose.env });
  await lateStarted;
  const closeP = srvClose.close().then(() => { closeResolved = true; });
  // 等一个事件循环确认 close() 没有抢在 handler 结束前返回
  await new Promise((r) => setTimeout(r, 30));
  const stillWaitingBeforeRelease = !closeResolved && srvClose.isClosed();
  releaseLate();
  await Promise.all([closeP, lateCall]);
  expect("verify_rpc close()：标记已关闭并等待在途 handler 结束后才返回，handler 内 req.isClosed() 为 true",
    stillWaitingBeforeRelease && sawClosedInHandler && handlerFinishedBeforeCloseResolved && closeResolved,
    JSON.stringify({ stillWaitingBeforeRelease, sawClosedInHandler, handlerFinishedBeforeCloseResolved, closeResolved }));

  // -------------------------------------------------------------------------
  // [6] 端到端：IMPLEMENTING 调 verify（脏→失败→修好通过→写日志）→ PREFLIGHT 秒级复用 → ACCEPTING 复用
  // -------------------------------------------------------------------------
  console.log("\n[6] 端到端：IMPLEMENTING verify 入账 → PREFLIGHT 零重跑 regress/formal → ACCEPTING 复用");
  const e2eRoot = join(tmp, "e2e_repo");
  const e2eBare = join(tmp, "e2e_bare.git");
  const e2eWts = join(tmp, "e2e_wts");
  initGitRepo(e2eRoot);
  put(e2eRoot, "compiler/src/a.ts", "export const v = 1;\n");
  put(e2eRoot, "docs/handoff/T-20261206-v.md", "# T-20261206-v\n\n## 任务内容\n验证 verify RPC。\n");
  put(e2eRoot, "docs/orchestrator/batches/B-20261206-v/batch.json", JSON.stringify({
    schema_version: 1,
    batch_id: "B-20261206-v",
    base_branch: "origin/develop",
    mode: "serial",
    auto_push_work_branch: true,
    auto_merge_develop: false,
    auto_push_develop: false,
    defaults: {
      impl_cli: "agy", impl_agent_id: "agy-code",
      accept_cli: "claude", accept_agent_id: "claude-acceptance",
      max_preflight_retries: 2, max_auto_rework: 1,
      impl_timeout_sec: 120, accept_timeout_sec: 120,
    },
    tasks: [{ id: "T-20261206-v", title: "verify 端到端", handoff_path: "docs/handoff/T-20261206-v.md", step0_required: false, depends_on: [] }],
  }, null, 2));
  put(e2eRoot, "docs/orchestrator/batches/B-20261206-v/plan.md", "# B-20261206-v\n\n- T-20261206-v\n");
  G(e2eRoot, ["add", "-A"]);
  G(e2eRoot, ["commit", "-q", "-m", "init"]);
  G(tmp, ["clone", "-q", "--bare", e2eRoot, e2eBare]);
  G(e2eRoot, ["remote", "add", "origin", e2eBare]);
  G(e2eRoot, ["fetch", "-q", "origin"]);

  const cmdLog: string[] = [];
  let regressCalls = 0;
  let formalPreflightSkipCalls = 0;
  let verifyResults: { tag: string; code: number; out: string }[] = [];
  let buggy = true;

  const mockRunner: WorkerRunner = {
    name: "mock-e2e",
    async prepareWorkspace(taskId, baseRef): Promise<PrepareResult> {
      const wt = join(e2eWts, "orch-" + taskId);
      const branch = "orch/" + taskId;
      mkdirSync(e2eWts, { recursive: true });
      G(e2eRoot, ["worktree", "add", "--no-track", "-b", branch, wt, baseRef]);
      return { worktreePath: wt, branch, reused: false };
    },
    async pushWorkBranch(wt: string, branch: string): Promise<void> {
      G(wt, ["push", "-q", "origin", "refs/heads/" + branch + ":refs/heads/" + branch]);
    },
    async cleanupWorkspace(): Promise<void> {},
    async exportArchive(wt, commit): Promise<string> {
      const dst = mkdtempSync(join(tmp, "e2e_exp_"));
      const r = spawnSync("bash", ["-lc", "git archive " + commit + " | tar -x -C " + JSON.stringify(dst)], { cwd: wt, encoding: "utf8" });
      if (r.status !== 0) throw new Error("archive failed: " + r.stderr);
      return dst;
    },
    async runCommand(cwd, cmd): Promise<{ code: number; stdout: string; stderr: string }> {
      cmdLog.push(cmd);
      if (cmd.includes("tools/preflight.ts")) {
        const m = /--json\s+'([^']+)'/.exec(cmd);
        const head = G(cwd, ["rev-parse", "HEAD"]).trim();
        const mb = G(cwd, ["merge-base", "origin/develop", "HEAD"]).trim();
        const skipClosure = cmd.includes("--skip-closure");
        const skipFormal = cmd.includes("--skip-formal");
        if (skipFormal) formalPreflightSkipCalls++;
        if (m !== null) {
          writeFileSync(m[1]!, JSON.stringify({
            task: "T-20261206-v", base: "origin/develop", mergeBase: mb, head, exitCode: 0,
            checks: [
              { id: 1, name: "四大真值源零漂移", status: "pass", lines: [], durationMs: 100 },
              { id: 2, name: "三件套闭环核对", status: skipClosure ? "skip" : "pass", lines: [], durationMs: 50 },
              { id: 6, name: "impact_scan 预测比对", status: "pass", lines: ["预测清单来自 docs/log/tasks/T-20261206-v.md 的 impact-predict 代码块"], durationMs: 200 },
              { id: 8, name: "patch_census 自动实跑", status: "pass", lines: ["实测输出（当前树 vs 基准树，合计）：S=10 F=2 T=0 R=0 W=1 K=0 G=0"], durationMs: 80 },
            ],
            impact: { compared: 8146, unexpected: [], predictedButUnchanged: [] },
            formal: skipFormal
              ? { mode: "skip", status: "skip", triggeredBy: [], exitCode: null, checks: [], envMissing: [], durationMs: 0 }
              : { mode: "lean", status: "pass", triggeredBy: ["formal/x.lean"], exitCode: 0, checks: [{ id: "X1", status: "pass" }], envMissing: [], durationMs: 500 },
          }));
        }
        return { code: 0, stdout: "preflight 结果：全部通过\n", stderr: "" };
      }
      if (cmd.includes("node tools/regress.ts --catalog")) {
        return { code: 0, stdout: "catalog 一致\n", stderr: "" };
      }
      if (cmd.includes("node tools/regress.ts")) {
        regressCalls++;
        if (buggy) {
          return { code: 1, stdout: "| E20 | 诊断回归 | ❌ | 1.0s | 1 failed |\n46 / 47 项通过\n", stderr: "" };
        }
        return { code: 0, stdout: "| E1 | 词法 | ✅ | 0.1s | 10 passed |\n47 / 47 项通过\n", stderr: "" };
      }
      if (cmd.includes("spec_corpus.ts --cross-check")) {
        return { code: 0, stdout: "交叉校验 100% 一致\n", stderr: "" };
      }
      if (cmd.includes("patch_census.py")) {
        return { code: 0, stdout: "| **合计** | 10 | 2 | 0 | 0 | 1 | 0 | 0 |\n", stderr: "" };
      }
      if (cmd.includes("fuzz.ts")) {
        return { code: 0, stdout: "健全性缺陷 0（内存）/ 0（类型）\n审计缺陷 0。\n", stderr: "" };
      }
      return { code: 0, stdout: "", stderr: "" };
    },
    async runAgent(opts: RunAgentOpts): Promise<RunAgentResult> {
      const stage = opts.tag?.stage ?? "";
      if (stage === "IMPLEMENTING") {
        // 1) 未提交脏工作区调 verify → 应直接被拒（exit 1）
        put(opts.cwd, "compiler/src/a.ts", "export const v = 999;\n");
        const vDirty = await runVerifyClient({ env: opts.env });
        verifyResults.push({ tag: "dirty", code: vDirty.exitCode, out: vDirty.output });

        // 2) 提交有 bug 代码 C1 调 verify → regress 失败（exit 1），原地修复不走预检返工
        G(opts.cwd, ["add", "-A"]);
        G(opts.cwd, ["commit", "-q", "-m", "[agy-code] feat(compiler): buggy v1\n\nAgent: agy-code\nTask: T-20261206-v\n"]);
        const vFail = await runVerifyClient({ env: opts.env });
        verifyResults.push({ tag: "fail", code: vFail.exitCode, out: vFail.output });

        // 3) 原地修复并提交 C2 调 verify → 通过（exit 0），主控入账
        buggy = false;
        put(opts.cwd, "compiler/src/a.ts", "export const v = 2;\n");
        G(opts.cwd, ["add", "-A"]);
        G(opts.cwd, ["commit", "-q", "-m", "[agy-code] feat(compiler): fixed v2\n\nAgent: agy-code\nTask: T-20261206-v\n"]);
        const vPass = await runVerifyClient({ env: opts.env });
        verifyResults.push({ tag: "pass", code: vPass.exitCode, out: vPass.output });

        // 4) 写任务日志与交接单并提交 C3（仅中性文档）
        put(opts.cwd, "docs/log/tasks/T-20261206-v.md", "# 日志\n47/47 通过\n");
        put(opts.cwd, "docs/handoff/T-20261206-v.md", "# T-20261206-v\n\n## 任务内容\n验证。\n\n## 完成情况汇总\n自检通过，待独立验收。\n");
        G(opts.cwd, ["add", "-A"]);
        G(opts.cwd, ["commit", "-q", "-m", "[agy-code] docs(tasks): 补日志与交接单\n\nAgent: agy-code\nTask: T-20261206-v\n"]);
        const sha = G(opts.cwd, ["rev-parse", "--short=8", "HEAD"]).trim();
        const receipt: AgentReceipt = {
          verdict: "PASS", summary: "实施与 verify 全部通过", commit: sha,
          unexpected_notes: [],
        };
        return { code: 0, receipt, sessionId: "impl-s1", rawLogPath: "" };
      }
      if (stage === "ACCEPTING") {
        put(opts.cwd, "docs/tests/2026-12-06_v_acceptance.md", "# 验收报告\n已验收。\n");
        put(opts.cwd, "docs/handoff/T-20261206-v.md", readFileSync(join(opts.cwd, "docs/handoff/T-20261206-v.md"), "utf8") + "\n## 验收结论\n- **结论：** 已验收\n");
        G(opts.cwd, ["add", "-A"]);
        G(opts.cwd, ["commit", "-q", "-m", "[claude-acceptance] docs(tests): 验收通过\n\nAgent: claude-acceptance\nTask: T-20261206-v\n"]);
        const sha = G(opts.cwd, ["rev-parse", "--short=8", "HEAD"]).trim();
        const receipt: AgentReceipt = {
          verdict: "PASS", summary: "已验收", commit: sha,
          unexpected_notes: [],
        };
        return { code: 0, receipt, sessionId: "acc-s1", rawLogPath: "" };
      }
      return { code: 1, error: "unexpected stage " + stage, rawLogPath: "" };
    },
  };

  const noopNotifier: Notifier = { async send(_e: LarkMessage): Promise<{ ok: boolean }> { return { ok: true }; } };
  const logs: string[] = [];
  const ctx = createContext({ root: e2eRoot, batchId: "B-20261206-v", runner: mockRunner, notifier: noopNotifier, opts: { log: (s) => logs.push(s) } });
  const batchRes = await runBatch(ctx);
  const tv = ctx.state.tasks["T-20261206-v"]!;

  const rDirty = verifyResults.find((x) => x.tag === "dirty");
  const rFail = verifyResults.find((x) => x.tag === "fail");
  const rPass = verifyResults.find((x) => x.tag === "pass");
  expect("verify 脏工作区拦截（exit 1 且提示先提交）",
    rDirty !== undefined && rDirty.code === 1 && rDirty.out.includes("工作树"),
    JSON.stringify(rDirty));
  expect("verify 回归失败原地返回 E20 尾部（exit 1），不触发 PREFLIGHT 退回",
    rFail !== undefined && rFail.code === 1 && rFail.out.includes("E20"),
    JSON.stringify(rFail));
  expect("verify 修好后通过（exit 0）并回传实测数字（47/47 与 patch_census）",
    rPass !== undefined && rPass.code === 0 && rPass.out.includes("47/47") && rPass.out.includes("S=10"),
    JSON.stringify(rPass));
  expect("端到端零返工到达 READY_TO_MERGE，PREFLIGHT 零重跑 regress（总 regressCalls === 2：verify 失败 1 + verify 通过 1）且跳过 formal 重跑",
    tv.state === "READY_TO_MERGE" && tv.reworkCount === 0 && tv.preflightRetries === 0 &&
    regressCalls === 2 && formalPreflightSkipCalls === 1 &&
    (tv.measurements["preflight"] ?? "").includes("复用") &&
    tv.lastPreflightFormal?.mode === "lean" && tv.lastPreflightFormal?.status === "pass" &&
    (batchRes.at === null || batchRes.at?.state === "READY_TO_MERGE"),
    JSON.stringify({ state: tv.state, rework: tv.reworkCount, pfRetries: tv.preflightRetries, regressCalls, formalPreflightSkipCalls, measurements: tv.measurements, formal: tv.lastPreflightFormal }));

  // -------------------------------------------------------------------------
  // [7] 失败关闭：verify 通过后若实施方又改了非中性代码文件，PREFLIGHT 必须失效重跑 regress
  // -------------------------------------------------------------------------
  console.log("\n[7] 失败关闭：verify 通过后改动代码文件，PREFLIGHT 自动失效重跑 regress");
  const rFc = join(tmp, "fc_repo");
  initGitRepo(rFc);
  put(rFc, "compiler/src/m.ts", "export const m = 1;\n");
  G(rFc, ["add", "-A"]);
  G(rFc, ["commit", "-q", "-m", "base"]);
  const cBase = G(rFc, ["rev-parse", "HEAD"]).trim();
  put(rFc, "compiler/src/m.ts", "export const m = 2;\n");
  G(rFc, ["add", "-A"]);
  G(rFc, ["commit", "-q", "-m", "after verify code edit"]);
  let fcRegress = 0;
  let fcPreflightHadSkipFormal = false;
  const fcEnv: GateEnv = {
    repoRoot: rFc,
    runner: {
      ...mockRunner,
      async runCommand(cwd, cmd) {
        if (cmd.includes("tools/preflight.ts")) {
          if (cmd.includes("--skip-formal")) fcPreflightHadSkipFormal = true;
          const m = /--json\s+'([^']+)'/.exec(cmd);
          const head = G(cwd, ["rev-parse", "HEAD"]).trim();
          if (m !== null) writeFileSync(m[1]!, JSON.stringify({ task: "T-20261206-fc", base: cBase, mergeBase: cBase, head, exitCode: 0, checks: [], formal: { mode: "skip", status: "skip", triggeredBy: [], exitCode: null, checks: [], envMissing: [], durationMs: 0 } }));
          return { code: 0, stdout: "ok", stderr: "" };
        }
        if (cmd.includes("node tools/regress.ts --catalog")) return { code: 0, stdout: "ok", stderr: "" };
        if (cmd.includes("node tools/regress.ts")) { fcRegress++; return { code: 0, stdout: "| E1 | a | ✅ | 0.1s | ok |\n47 / 47 项通过\n", stderr: "" }; }
        return { code: 0, stdout: "", stderr: "" };
      },
    },
  };
  const fcGate = await runPreflightGate(fcEnv, {
    worktree: rFc, taskId: "T-20261206-fc", baseRef: cBase,
    previousRegress: { headCommit: cBase, summary: "47/47", suites: [{ id: "E1", name: "a", ok: true, detail: "ok" }] },
    previousFormal: { headCommit: cBase, mode: "lean", status: "pass", checks: [{ id: "X1", status: "pass" }], envMissing: [] },
  });
  expect("代码改动导致 previousRegress 与 previousFormal 双失效：重新实跑 regress 且不传 --skip-formal",
    fcGate.outcome === "pass" && fcRegress === 1 && !fcPreflightHadSkipFormal && fcGate.regressReusedFrom === undefined,
    JSON.stringify({ fcGate, fcRegress, fcPreflightHadSkipFormal }));

  // -------------------------------------------------------------------------
  // [7b] 阻断缺陷回归锁：verify / regress 期间 HEAD 漂移或工作区变脏必须失败关闭且不返回任何缓存
  // -------------------------------------------------------------------------
  console.log("\n[7b] 头部漂移与脏工作区回归锁：自检期间提交或改文件必须作废且不入账");
  const rDrift = join(tmp, "drift_repo");
  initGitRepo(rDrift);
  put(rDrift, "compiler/src/d.ts", "export const d = 1;\n");
  G(rDrift, ["add", "-A"]);
  G(rDrift, ["commit", "-q", "-m", "base"]);
  const dBase = G(rDrift, ["rev-parse", "HEAD"]).trim();
  put(rDrift, "compiler/src/d.ts", "export const d = 2;\n");
  G(rDrift, ["add", "-A"]);
  G(rDrift, ["commit", "-q", "-m", "c1"]);
  const dC1 = G(rDrift, ["rev-parse", "HEAD"]).trim();

  // P1a：regress 期间在工作区提交新 commit C1b → runPreflightGate 必须判 fail 且不返回 regressCache / impact / formal
  const driftCommitEnv: GateEnv = {
    repoRoot: rDrift,
    runner: {
      ...mockRunner,
      async runCommand(cwd, cmd) {
        if (cmd.includes("tools/preflight.ts")) {
          const m = /--json\s+'([^']+)'/.exec(cmd);
          if (m !== null) {
            writeFileSync(m[1]!, JSON.stringify({
              task: "T-20261206-drift", base: dBase, mergeBase: dBase, head: dC1, exitCode: 0,
              checks: [{ id: 6, name: "impact_scan 预测比对", status: "pass", lines: ["预测清单来自 docs/log/tasks/T-20261206-drift.md 的 impact-predict 代码块"], durationMs: 10 }],
              impact: { compared: 100, unexpected: [], predictedButUnchanged: [] },
              formal: { mode: "lean", status: "pass", triggeredBy: ["formal/x.lean"], exitCode: 0, checks: [{ id: "X1", status: "pass" }], envMissing: [], durationMs: 10 },
            }));
          }
          return { code: 0, stdout: "ok", stderr: "" };
        }
        if (cmd.includes("node tools/regress.ts --catalog")) return { code: 0, stdout: "ok", stderr: "" };
        if (cmd.includes("node tools/regress.ts")) {
          // 模拟 Agent 在 regress 执行期间又提交了未测代码 C1b
          put(rDrift, "compiler/src/d.ts", "export const d = 999;\n");
          G(rDrift, ["add", "-A"]);
          G(rDrift, ["commit", "-q", "-m", "untested c1b during regress"]);
          return { code: 0, stdout: "| E1 | a | ✅ | 0.1s | ok |\n47 / 47 项通过\n", stderr: "" };
        }
        return { code: 0, stdout: "", stderr: "" };
      },
    },
  };
  const gDriftCommit = await runPreflightGate(driftCommitEnv, { worktree: rDrift, taskId: "T-20261206-drift", baseRef: dBase, skipClosure: true });
  expect("P1a：regress 期间发生新提交（HEAD 漂移）→ 失败关闭，不返回 regressCache / impact / formal",
    gDriftCommit.outcome === "fail" &&
    gDriftCommit.regressCache === undefined &&
    gDriftCommit.impact === undefined &&
    gDriftCommit.formal === undefined &&
    gDriftCommit.tail.includes("HEAD"),
    JSON.stringify(gDriftCommit));

  // P1b：regress 期间工作区出现未提交脏改动 → 同样失败关闭且不返回任何缓存
  const dC1b = G(rDrift, ["rev-parse", "HEAD"]).trim();
  const driftDirtyEnv: GateEnv = {
    repoRoot: rDrift,
    runner: {
      ...mockRunner,
      async runCommand(_cwd, cmd) {
        if (cmd.includes("tools/preflight.ts")) {
          const m = /--json\s+'([^']+)'/.exec(cmd);
          if (m !== null) {
            writeFileSync(m[1]!, JSON.stringify({
              task: "T-20261206-drift", base: dBase, mergeBase: dBase, head: dC1b, exitCode: 0,
              checks: [],
              formal: { mode: "skip", status: "skip", triggeredBy: [], exitCode: null, checks: [], envMissing: [], durationMs: 0 },
            }));
          }
          return { code: 0, stdout: "ok", stderr: "" };
        }
        if (cmd.includes("node tools/regress.ts --catalog")) return { code: 0, stdout: "ok", stderr: "" };
        if (cmd.includes("node tools/regress.ts")) {
          put(rDrift, "compiler/src/d.ts", "export const d = 1000;\n");
          return { code: 0, stdout: "| E1 | a | ✅ | 0.1s | ok |\n47 / 47 项通过\n", stderr: "" };
        }
        return { code: 0, stdout: "", stderr: "" };
      },
    },
  };
  const gDriftDirty = await runPreflightGate(driftDirtyEnv, { worktree: rDrift, taskId: "T-20261206-drift", baseRef: dBase, skipClosure: true });
  expect("P1b：regress 期间工作区产生未提交脏改动 → 失败关闭，不返回 regressCache / impact / formal",
    gDriftDirty.outcome === "fail" &&
    gDriftDirty.regressCache === undefined &&
    gDriftDirty.impact === undefined &&
    gDriftDirty.formal === undefined &&
    gDriftDirty.tail.includes("未提交改动"),
    JSON.stringify(gDriftDirty));

  // P1c：端到端验证“会话已退出但 verify 仍在途”→ close() 等其收尾，迟到结果被丢弃且不入账，PREFLIGHT 照常实跑 regress
  const lateRoot = join(tmp, "late_repo");
  const lateBare = join(tmp, "late_bare.git");
  const lateWts = join(tmp, "late_wts");
  initGitRepo(lateRoot);
  put(lateRoot, "compiler/src/z.ts", "export const z = 1;\n");
  put(lateRoot, "docs/handoff/T-20261206-late.md", "# T-20261206-late\n\n## 任务内容\n验证迟到 verify 不写状态。\n");
  put(lateRoot, "docs/orchestrator/batches/B-20261206-late/batch.json", JSON.stringify({
    schema_version: 1,
    batch_id: "B-20261206-late",
    base_branch: "origin/develop",
    mode: "serial",
    auto_push_work_branch: true,
    auto_merge_develop: false,
    auto_push_develop: false,
    defaults: {
      impl_cli: "agy", impl_agent_id: "agy-code",
      accept_cli: "claude", accept_agent_id: "claude-acceptance",
      max_preflight_retries: 2, max_auto_rework: 1,
      impl_timeout_sec: 120, accept_timeout_sec: 120,
    },
    tasks: [{ id: "T-20261206-late", title: "迟到 verify 拦截", handoff_path: "docs/handoff/T-20261206-late.md", step0_required: false, depends_on: [] }],
  }, null, 2));
  put(lateRoot, "docs/orchestrator/batches/B-20261206-late/plan.md", "# B-20261206-late\n\n- T-20261206-late\n");
  G(lateRoot, ["add", "-A"]);
  G(lateRoot, ["commit", "-q", "-m", "init"]);
  G(tmp, ["clone", "-q", "--bare", lateRoot, lateBare]);
  G(lateRoot, ["remote", "add", "origin", lateBare]);
  G(lateRoot, ["fetch", "-q", "origin"]);

  let lateRegressStartedResolve!: () => void;
  const lateRegressStarted = new Promise<void>((r) => { lateRegressStartedResolve = r; });
  let lateRegressCalls = 0;
  const lateClientHolder: { p: Promise<{ exitCode: number; output: string }> | null } = { p: null };
  const lateRunner: WorkerRunner = {
    ...mockRunner,
    async prepareWorkspace(taskId, baseRef): Promise<PrepareResult> {
      const wt = join(lateWts, "orch-" + taskId);
      const branch = "orch/" + taskId;
      mkdirSync(lateWts, { recursive: true });
      G(lateRoot, ["worktree", "add", "--no-track", "-b", branch, wt, baseRef]);
      return { worktreePath: wt, branch, reused: false };
    },
    async runCommand(cwd, cmd) {
      if (cmd.includes("node tools/regress.ts --catalog")) return { code: 0, stdout: "catalog 一致\n", stderr: "" };
      if (cmd.includes("node tools/regress.ts")) {
        lateRegressCalls++;
        if (lateRegressCalls === 1) {
          lateRegressStartedResolve();
          // 等待足够久，让 Agent 先退出、doImplementing 进入 finally 调 verifySrv.close()
          await new Promise((r) => setTimeout(r, 80));
        }
        return { code: 0, stdout: "| E1 | a | ✅ | 0.1s | ok |\n47 / 47 项通过\n", stderr: "" };
      }
      return mockRunner.runCommand(cwd, cmd, 60);
    },
    async runAgent(opts: RunAgentOpts): Promise<RunAgentResult> {
      const stage = opts.tag?.stage ?? "";
      if (stage === "IMPLEMENTING") {
        put(opts.cwd, "compiler/src/z.ts", "export const z = 2;\n");
        put(opts.cwd, "docs/log/tasks/T-20261206-late.md", "# 日志\n");
        put(opts.cwd, "docs/handoff/T-20261206-late.md", "# T-20261206-late\n\n## 任务内容\n验证。\n\n## 完成情况汇总\n完成。\n");
        G(opts.cwd, ["add", "-A"]);
        G(opts.cwd, ["commit", "-q", "-m", "[agy-code] feat(compiler): z=2\n\nAgent: agy-code\nTask: T-20261206-late\n"]);
        // 发起 verify 但不等其结束，直接返回 PASS（模拟客户端超时后会话结束）
        lateClientHolder.p = runVerifyClient({ env: opts.env });
        await lateRegressStarted;
        const sha = G(opts.cwd, ["rev-parse", "--short=8", "HEAD"]).trim();
        return { code: 0, receipt: { verdict: "PASS", summary: "直接返回", commit: sha, unexpected_notes: [] }, sessionId: "late-s1", rawLogPath: "" };
      }
      if (stage === "ACCEPTING") {
        put(opts.cwd, "docs/tests/2026-12-06_late_acceptance.md", "# 报告\n");
        put(opts.cwd, "docs/handoff/T-20261206-late.md", readFileSync(join(opts.cwd, "docs/handoff/T-20261206-late.md"), "utf8") + "\n## 验收结论\n- **结论：** 已验收\n");
        G(opts.cwd, ["add", "-A"]);
        G(opts.cwd, ["commit", "-q", "-m", "[claude-acceptance] docs(tests): 验收\n\nAgent: claude-acceptance\nTask: T-20261206-late\n"]);
        const sha = G(opts.cwd, ["rev-parse", "--short=8", "HEAD"]).trim();
        return { code: 0, receipt: { verdict: "PASS", summary: "已验收", commit: sha, unexpected_notes: [] }, sessionId: "late-acc", rawLogPath: "" };
      }
      return { code: 1, error: "unexpected stage " + stage, rawLogPath: "" };
    },
  };
  const lateLogs: string[] = [];
  const lateCtx = createContext({ root: lateRoot, batchId: "B-20261206-late", runner: lateRunner, notifier: noopNotifier, opts: { log: (s) => lateLogs.push(s) } });
  await runBatch(lateCtx);
  const lateClientRes = lateClientHolder.p === null ? null : await lateClientHolder.p;
  const tLate = lateCtx.state.tasks["T-20261206-late"]!;
  expect("P1c：实施会话提前结束后，在途 verify 结果被丢弃且不写状态，PREFLIGHT 重新实跑 regress（总 regressCalls === 2）",
    lateClientRes !== null && lateClientRes.exitCode === 1 && lateClientRes.output.includes("已丢弃") &&
    lateLogs.some((l) => l.includes("丢弃在途 verify")) &&
    lateRegressCalls === 2 &&
    !(tLate.measurements["preflight"] ?? "").includes("复用") &&
    tLate.state === "READY_TO_MERGE",
    JSON.stringify({ lateClientRes, lateRegressCalls, preflight: tLate.measurements["preflight"], state: tLate.state }));

  // -------------------------------------------------------------------------
  // [8] prompts.ts：实施提示词引导 verify、交代超时与静止要求，且保留“默认不跑 --full”
  // -------------------------------------------------------------------------
  console.log("\n[8] prompts.ts：实施提示词引导 verify、交代超时/不后台化/不改工作区且保留“默认不跑 --full”");
  const pImpl = promptImplementing({
    batchId: "B-20261206-p",
    task: { id: "T-20261206-p", title: "提示词", handoff_path: "docs/handoff/T-20261206-p.md", step0_required: false, depends_on: [] },
    handoffPath: "docs/handoff/T-20261206-p.md",
    logPath: "docs/log/tasks/T-20261206-p.md",
    branch: "orch/T-20261206-p",
    baseRef: "origin/develop",
    agentId: "agy-code",
  }, { rework: false });
  expect("promptImplementing 引导 node tools/orchestrator.ts verify、写明 5～10 分钟与 ≥ 15 分钟超时/不要后台化/返回前不要改动工作区，并保留“默认不跑 --full”与 fuzz_seeds.json 规则",
    pImpl.includes("node tools/orchestrator.ts verify") &&
    pImpl.includes("5～10 分钟") &&
    pImpl.includes("≥ 15 分钟") &&
    pImpl.includes("不要后台化") &&
    pImpl.includes("返回前不要改动或提交工作区") &&
    pImpl.includes("默认不跑 --full") &&
    pImpl.includes("docs/orchestrator/batches/B-20261206-p/fuzz_seeds.json"),
    pImpl.slice(pImpl.indexOf("收尾必做"), pImpl.indexOf("收尾必做") + 1400));

  // -------------------------------------------------------------------------
  // [9] 回归测试耗时结果输出到 .orchestrator/logs/<batchId>/regress_timings.log
  // -------------------------------------------------------------------------
  console.log("\n[9] 回归测试耗时结果持久化日志（regress_timings.log）");
  const sampleOut = [
    "无关前置输出",
    "| # | 项 | 结果 | 耗时 | 摘要 |",
    "| :-: | :--- | :-: | --: | :--- |",
    "| E1 | 词法 | ✅ | 0.4s | 10 passed |",
    "| E20 | 参考执行 | ✅ | 24.5s | 200 passed |",
    "",
    "47 / 47 项通过；摘要与回测清单 §1 基线逐项对照。总耗时 240.4 秒（并发 2）。",
  ].join("\n");
  const body = extractRegressTimingBody(sampleOut);
  expect("extractRegressTimingBody 完整保留表格头、全部套件行与总耗时汇总行，过滤无关杂项",
    !body.includes("无关前置输出") && body.includes("| # | 项 |") && body.includes("| E1 |") && body.includes("| E20 |") && body.includes("总耗时 240.4 秒"),
    body);

  const timingLogFile = join(e2eRoot, ".orchestrator", "logs", "B-20261206-v", "regress_timings.log");
  const timingLogText = existsSync(timingLogFile) ? readFileSync(timingLogFile, "utf8") : "";
  expect("端到端运行自动写出 .orchestrator/logs/<batch>/regress_timings.log，覆盖 VERIFY 失败/通过、PREFLIGHT 复用与 ACCEPTING E16x，并回写自检分步耗时",
    existsSync(timingLogFile) &&
    timingLogText.includes("T-20261206-v | VERIFY |") &&
    timingLogText.includes("| E20 | 诊断回归 | ❌ | 1.0s |") &&
    timingLogText.includes("| E1 | 词法 | ✅ | 0.1s |") &&
    timingLogText.includes("47 / 47 项通过") &&
    timingLogText.includes("T-20261206-v | PREFLIGHT |") &&
    timingLogText.includes("♻ 复用") &&
    timingLogText.includes("T-20261206-v | ACCEPTING |") &&
    timingLogText.includes("E16x") &&
    logs.some((l) => l.replaceAll("\\", "/").includes("回归耗时明细：.orchestrator/logs/B-20261206-v/regress_timings.log")) &&
    (tv.measurements["自检分步耗时"] ?? "").includes("regress"),
    timingLogText + "\n---\n" + JSON.stringify(tv.measurements));

  // -------------------------------------------------------------------------
  // [10] batch.json 配置项 regress_affecting_paths（纯白名单覆写 + validate 预警不阻塞）
  // -------------------------------------------------------------------------
  console.log("\n[10] batch.json 配置项 regress_affecting_paths（校验、预警与门禁复用）");
  const baseBatch = {
    schema_version: 1,
    batch_id: "B-20261206-rap",
    base_branch: "origin/develop",
    mode: "serial",
    auto_push_work_branch: true,
    auto_merge_develop: false,
    auto_push_develop: false,
    defaults: {
      impl_cli: "agy", impl_agent_id: "agy-code",
      accept_cli: "claude", accept_agent_id: "claude-acceptance",
      max_preflight_retries: 2, max_auto_rework: 1,
      impl_timeout_sec: 120, accept_timeout_sec: 120,
      regress_affecting_paths: ["tools/", "docs/design/specs/README.md"],
    },
    tasks: [{
      id: "T-20261206-rap",
      title: "自定义影响目录",
      handoff_path: "docs/handoff/T-20261206-rap.md",
      step0_required: false,
      depends_on: [],
      override: { regress_affecting_paths: ["compiler/", "library/", "tools/"] },
    }],
  };
  const vOk = validateBatchSpec(baseBatch);
  const vBadEmpty = validateBatchSpec({ ...baseBatch, defaults: { ...baseBatch.defaults, regress_affecting_paths: [] } });
  const vBadTrav = validateBatchSpec({ ...baseBatch, defaults: { ...baseBatch.defaults, regress_affecting_paths: ["../etc/"] } });
  const vBadAbs = validateBatchSpec({ ...baseBatch, defaults: { ...baseBatch.defaults, regress_affecting_paths: ["/compiler/"] } });
  expect("validateBatchSpec：合法 regress_affecting_paths（defaults + override）通过；空数组、.. 越界、绝对路径拒绝",
    vOk.errors.length === 0 &&
    vOk.spec?.defaults.regress_affecting_paths?.join(",") === "tools/,docs/design/specs/README.md" &&
    vOk.spec?.tasks[0]?.override?.regress_affecting_paths?.join(",") === "compiler/,library/,tools/" &&
    vBadEmpty.errors.length > 0 && vBadTrav.errors.length > 0 && vBadAbs.errors.length > 0,
    JSON.stringify({ ok: vOk.errors, empty: vBadEmpty.errors, trav: vBadTrav.errors, abs: vBadAbs.errors }));

  // validateBatchWarnings：选 B 仅预警不阻塞（defaults 缺 compiler/、library/ 报预警；override 齐全不报）
  const rWarn = join(tmp, "rap_warn_repo");
  initGitRepo(rWarn);
  put(rWarn, "docs/handoff/T-20261206-rap.md", "# T-20261206-rap\n");
  put(rWarn, "docs/orchestrator/batches/B-20261206-rap/batch.json", JSON.stringify(baseBatch, null, 2));
  const warns = validateBatchWarnings(rWarn, "B-20261206-rap");
  expect("validateBatchWarnings（选项 B）：defaults 未覆盖 compiler/、library/ 时发预警不阻塞，override 已覆盖时不误报",
    warns.length === 1 && warns[0]!.includes("defaults") && warns[0]!.includes("compiler/") && warns[0]!.includes("library/"),
    JSON.stringify(warns));

  // 纯白名单覆写行为：仅配置的目录/精确文件判为影响测试，其余均中性；impact 仍强制拦 .jn/.jni/.toml
  const customPaths = ["tools/", "docs/design/specs/README.md"];
  expect("自定义 regress_affecting_paths：前缀与精确路径命中非中性，未命中路径（含 compiler/）按纯白名单放行；impact 仍拦 .jn",
    !isRegressNeutralPathWith("tools/preflight.ts", customPaths) &&
    !isRegressNeutralPathWith("docs/design/specs/README.md", customPaths) &&
    isRegressNeutralPathWith("docs/design/specs/reference/01_syntax.md", customPaths) &&
    isRegressNeutralPathWith("compiler/src/a.ts", customPaths) &&
    !isImpactNeutralPathWith("compiler/tests/a.jn", customPaths) &&
    regressSkipDecision(true, ["docs/design/specs/proposal/p39.md", "compiler/src/a.ts"], customPaths).skip === true &&
    regressSkipDecision(true, ["tools/preflight.ts"], customPaths).skip === false);

  // 真实 git 树校验：proposal/*.md 合并进分支后，默认规则下 regressReusable 与 formalCacheUsable 均保持可复用
  const rProp = join(tmp, "prop_reuse_repo");
  initGitRepo(rProp);
  put(rProp, "compiler/src/a.ts", "export const a = 1;\n");
  G(rProp, ["add", "-A"]);
  G(rProp, ["commit", "-q", "-m", "base"]);
  const pC1 = G(rProp, ["rev-parse", "HEAD"]).trim();
  const pK1 = impactTreeKey(rProp, pC1);
  put(rProp, "docs/design/specs/proposal/README.md", "# proposals\n");
  put(rProp, "docs/design/specs/proposal/p39.md", "# P-39\n");
  G(rProp, ["add", "-A"]);
  G(rProp, ["commit", "-q", "-m", "add proposal drafts"]);
  const pC2 = G(rProp, ["rev-parse", "HEAD"]).trim();
  const pK2 = impactTreeKey(rProp, pC2);
  put(rProp, "tools/x.ts", "export const x = 1;\n");
  G(rProp, ["add", "-A"]);
  G(rProp, ["commit", "-q", "-m", "touch tools"]);
  const pC3 = G(rProp, ["rev-parse", "HEAD"]).trim();
  expect("默认规则：合入 docs/design/specs/proposal/*.md 不打穿 regressReusable / formalCacheUsable / impactTreeKey；自定义白名单 ['compiler/'] 下改 tools/x.ts 仍可复用，['tools/'] 下失效",
    regressReusable(rProp, pC1, pC2).ok === true &&
    formalCacheUsable(rProp, pC1, pC2) === true &&
    pK1 !== null && pK1 === pK2 &&
    regressReusable(rProp, pC2, pC3).ok === false &&
    regressReusable(rProp, pC2, pC3, ["compiler/"]).ok === true &&
    regressReusable(rProp, pC2, pC3, ["tools/"]).ok === false,
    JSON.stringify({ pK1, pK2 }));

  // -------------------------------------------------------------------------
  // [9] impactTreeKey 收窄（runtime/c99、regression_catalog、TS 单测不打穿缓存）+ perf_probes 排除 + 同键去重
  // -------------------------------------------------------------------------
  console.log("\n[9] impactTreeKey 收窄 + perf_probes 排除 + impact_scan 双树同键复用");
  expect("isImpactScanExcludedPath / isImpactTreeInputPath 语义精确",
    isImpactScanExcludedPath("docs/design/archive/a.jn") &&
    isImpactScanExcludedPath("docs/tests/c4_probes/perf_probes/d02_900.jn") &&
    isImpactScanExcludedPath("perf_probes/heavy.jn") &&
    !isImpactScanExcludedPath("docs/tests/c4_probes/m01.jn") &&
    isImpactTreeInputPath("compiler/src/check_file.ts") &&
    isImpactTreeInputPath("library/std/core.jni") &&
    isImpactTreeInputPath("docs/tests/c4_probes/m01.jn") &&
    isImpactTreeInputPath("docs/log/stray.jn") &&
    !isImpactTreeInputPath("docs/tests/c4_probes/perf_probes/d02_900.jn") &&
    !isImpactTreeInputPath("compiler/src/fv/vir.ts") &&
    !isImpactTreeInputPath("compiler/src/fv/index.ts") &&
    !isImpactTreeInputPath("runtime/c99/jenny_rt.c") &&
    !isImpactTreeInputPath("compiler/tests/c99_rt/run_tests.ts") &&
    !isImpactTreeInputPath("compiler/tools/regress.ts") &&
    !isImpactTreeInputPath("docs/design/specs/tests/regression_catalog.md"));

  const rNarrow = join(tmp, "narrow_treekey_repo");
  initGitRepo(rNarrow);
  put(rNarrow, "compiler/src/check_file.ts", "export const v = 1;\n");
  put(rNarrow, "docs/tests/demo_probes/m01.jn", "fn f() -> i64 { return 1 }\n");
  G(rNarrow, ["add", "-A"]);
  G(rNarrow, ["commit", "-q", "-m", "base"]);
  const nC0 = G(rNarrow, ["rev-parse", "HEAD"]).trim();
  const nK0 = impactTreeKey(rNarrow, nC0);
  put(rNarrow, "runtime/c99/jenny_gc.c", "int x = 1;\n");
  put(rNarrow, "compiler/src/fv/vir.ts", "export const fv = 1;\n");
  put(rNarrow, "compiler/tests/c99_rt/run_tests.ts", "export {};\n");
  put(rNarrow, "compiler/tools/regress.ts", "export {};\n");
  put(rNarrow, "docs/design/specs/tests/regression_catalog.md", "# cat\n");
  put(rNarrow, "docs/tests/demo_probes/perf_probes/heavy_900.jn", "fn f() -> i64 { return 1 }\n");
  G(rNarrow, ["add", "-A"]);
  G(rNarrow, ["commit", "-q", "-m", "non-check files and perf_probes"]);
  const nC1 = G(rNarrow, ["rev-parse", "HEAD"]).trim();
  const nK1 = impactTreeKey(rNarrow, nC1);
  put(rNarrow, "docs/tests/demo_probes/m02.jn", "fn g() -> i64 { return 2 }\n");
  G(rNarrow, ["add", "-A"]);
  G(rNarrow, ["commit", "-q", "-m", "normal probe"]);
  const nC2 = G(rNarrow, ["rev-parse", "HEAD"]).trim();
  const nK2 = impactTreeKey(rNarrow, nC2);
  expect("impactTreeKey：仅改 runtime/c99、c99_rt 单测、regress.ts、regression_catalog.md 与 perf_probes/*.jn 时键不变；新增常规探针立刻换键",
    nK0 !== null && nK0 === nK1 && nK2 !== null && nK2 !== nK1,
    JSON.stringify({ nK0, nK1, nK2 }));

  // impact_scan：排除 perf_probes/ 目录 + 冷缓存双树同键只跑单侧并复用
  const rSameTree = join(tmp, "impact_same_key_tree");
  mkdirSync(join(rSameTree, "compiler"), { recursive: true });
  // 通过软链复用真实编译器源码与标准库，只放自定义探针目录测试过滤与同键去重
  G(REPO, ["rev-parse", "HEAD"]);
  const { symlinkSync } = await import("node:fs");
  const linkType = process.platform === "win32" ? "junction" : "dir";
  symlinkSync(join(REPO, "compiler", "src"), join(rSameTree, "compiler", "src"), linkType);
  symlinkSync(join(REPO, "compiler", "node_modules"), join(rSameTree, "compiler", "node_modules"), linkType);
  symlinkSync(join(REPO, "library"), join(rSameTree, "library"), linkType);
  put(rSameTree, "docs/tests/demo_probes/normal.jn", "fn main() -> i64 { return 42 }\n");
  put(rSameTree, "docs/tests/demo_probes/perf_probes/skipped_900.jn", "this is invalid syntax that would fail if scanned\n");
  const sameCache = join(tmp, "same_key_cache");
  const sameJson = join(tmp, "same_key.json");
  const rSame = spawnSync(
    process.execPath,
    [impScript, rSameTree, rSameTree, "--filter", "docs/tests/demo_probes", "--report-only", "--jobs", "2", "--base-cache", sameCache, "--base-key", "ksame", "--cur-cache", sameCache, "--cur-key", "ksame", "--json", sameJson],
    { cwd: REPO, encoding: "utf8" },
  );
  const resSame = rSame.status === 0 ? JSON.parse(readFileSync(sameJson, "utf8")) : null;
  expect("impact_scan 自动排除 perf_probes/（仅扫 normal.jn）且双树同键冷跑时只检单侧并输出双树同键复用",
    rSame.status === 0 && resSame !== null &&
    resSame.comparable === 1 &&
    resSame.results.length === 1 &&
    resSame.results[0].file === "docs/tests/demo_probes/normal.jn" &&
    String(rSame.stdout).includes("当前检查 0.0 秒，双树同键复用"),
    "status=" + rSame.status + " stdout=" + String(rSame.stdout) + " stderr=" + String(rSame.stderr));

  // -------------------------------------------------------------------------
  // [10] 工作流 next_stage 护栏与跨 CLI 会话隔离
  // -------------------------------------------------------------------------
  console.log("\n[10] 工作流 next_stage 护栏（DESIGNING 仅限 std_factory）与跨 CLI 会话隔离");
  expect("normalizeOptionNextStage：compiler/缺省批次把 DESIGNING/BLUEPRINT_REVIEW 映射为 STEP0_IMPL；std_factory 保留原值",
    normalizeOptionNextStage("compiler", "DESIGNING") === "STEP0_IMPL" &&
    normalizeOptionNextStage(undefined, "BLUEPRINT_REVIEW") === "STEP0_IMPL" &&
    normalizeOptionNextStage("compiler", "IMPLEMENTING") === "IMPLEMENTING" &&
    normalizeOptionNextStage("compiler", "ACCEPTING") === "ACCEPTING" &&
    normalizeOptionNextStage("compiler", "HOLD") === "HOLD" &&
    normalizeOptionNextStage("std_factory", "DESIGNING") === "DESIGNING" &&
    normalizeOptionNextStage("std_factory", "BLUEPRINT_REVIEW") === "BLUEPRINT_REVIEW");

  const mockTaskState = {
    reviewSessionId: "claude-sid-001",
    implSessionId: "agy-sid-002",
    sessionSnapshots: {
      "claude:claude-sid-001": { cli: "claude", usage: { input_tokens: 10, output_tokens: 5, thinking_tokens: 0, cache_read_tokens: 0, cache_creation_tokens: 0, total_tokens: 15 }, costUsd: 0.01 },
      "agy:agy-sid-002": { cli: "agy", usage: { input_tokens: 20, output_tokens: 10, thinking_tokens: 0, cache_read_tokens: 0, cache_creation_tokens: 0, total_tokens: 30 }, costUsd: 0 },
    },
  } as unknown as Parameters<typeof resolveSafeSessionId>[0];
  expect("resolveSafeSessionId：阻止把 claude 会话 ID 跨 CLI 传给 agy，同 CLI 正常复用",
    resolveSafeSessionId(mockTaskState, "reviewSessionId", "agy") === undefined &&
    resolveSafeSessionId(mockTaskState, "reviewSessionId", "claude") === "claude-sid-001" &&
    resolveSafeSessionId(mockTaskState, "implSessionId", "agy") === "agy-sid-002" &&
    resolveSafeSessionId(mockTaskState, "implSessionId", "claude") === undefined);

  // -------------------------------------------------------------------------
  // [11] PREFLIGHT 文档早退保活 lastPreflightRegress + 重型门禁锁等待不计入测试耗时
  // -------------------------------------------------------------------------
  console.log("\n[11] PREFLIGHT 早退保活回归缓存 + 重型门禁锁等待不计入 testMs");
  const rBug = join(tmp, "bugfix_repo");
  const rBugBare = join(tmp, "bugfix_bare.git");
  const rBugWts = join(tmp, "bugfix_wts");
  initGitRepo(rBug);
  put(rBug, "compiler/src/b.ts", "export const b = 1;\n");
  put(rBug, "docs/handoff/T-20261214-bf.md", "# T-20261214-bf\n");
  put(rBug, "docs/orchestrator/batches/B-20261214-bf/batch.json", JSON.stringify({
    schema_version: 1,
    batch_id: "B-20261214-bf",
    base_branch: "origin/develop",
    mode: "serial",
    auto_push_work_branch: true,
    auto_merge_develop: false,
    auto_push_develop: false,
    defaults: {
      impl_cli: "agy", impl_agent_id: "agy-code",
      accept_cli: "claude", accept_agent_id: "claude-acceptance",
      max_preflight_retries: 2, max_auto_rework: 1,
      impl_timeout_sec: 120, accept_timeout_sec: 120,
    },
    tasks: [{ id: "T-20261214-bf", title: "保活回归缓存与锁耗时剔除", handoff_path: "docs/handoff/T-20261214-bf.md", step0_required: false, depends_on: [] }],
  }, null, 2));
  put(rBug, "docs/orchestrator/batches/B-20261214-bf/plan.md", "# B-20261214-bf\n");
  G(rBug, ["add", "-A"]);
  G(rBug, ["commit", "-q", "-m", "init"]);
  G(tmp, ["clone", "-q", "--bare", rBug, rBugBare]);
  G(rBug, ["remote", "add", "origin", rBugBare]);
  G(rBug, ["fetch", "-q", "origin"]);

  let bfRegressCalls = 0;
  let bfPfCalls = 0;
  let bfImplTurn = 0;
  const bfLogs: string[] = [];
  const bfRunner: WorkerRunner = {
    ...mockRunner,
    name: "mock-bf",
    async prepareWorkspace(taskId, baseRef): Promise<PrepareResult> {
      const wt = join(rBugWts, "orch-" + taskId);
      const branch = "orch/" + taskId;
      mkdirSync(rBugWts, { recursive: true });
      G(rBug, ["worktree", "add", "--no-track", "-b", branch, wt, baseRef]);
      return { worktreePath: wt, branch, reused: false };
    },
    async pushWorkBranch(wt: string, branch: string): Promise<void> {
      G(wt, ["push", "-q", "origin", "refs/heads/" + branch + ":refs/heads/" + branch]);
    },
    async runCommand(cwd, cmd) {
      if (cmd.includes("tools/preflight.ts")) {
        const m = /--json\s+'([^']+)'/.exec(cmd);
        const head = G(cwd, ["rev-parse", "HEAD"]).trim();
        const mb = G(cwd, ["merge-base", "origin/develop", "HEAD"]).trim();
        const isClosureSkipped = cmd.includes("--skip-closure");
        if (!isClosureSkipped) bfPfCalls++;
        // 首次 PREFLIGHT 模拟第 2 项三件套文档缺失提前失败（exit 1），第二次通过
        const exitCode = !isClosureSkipped && bfPfCalls === 1 ? 1 : 0;
        if (m !== null) {
          writeFileSync(m[1]!, JSON.stringify({
            task: "T-20261214-bf", base: "origin/develop", mergeBase: mb, head, exitCode,
            checks: [{ id: 2, name: "三件套闭环核对", status: exitCode === 0 ? "pass" : "fail", lines: [], durationMs: 5 }],
            formal: { mode: "skip", status: "skip", triggeredBy: [], exitCode: null, checks: [], envMissing: [], durationMs: 0 },
          }));
        }
        return { code: exitCode, stdout: exitCode === 0 ? "ok" : "三件套缺完成情况汇总", stderr: "" };
      }
      if (cmd.includes("node tools/regress.ts --catalog")) return { code: 0, stdout: "ok", stderr: "" };
      if (cmd.includes("node tools/regress.ts")) {
        bfRegressCalls++;
        return { code: 0, stdout: "| E1 | 词法 | ✅ | 0.1s | ok |\n50 / 50 项通过\n", stderr: "" };
      }
      return { code: 0, stdout: "", stderr: "" };
    },
    async runAgent(opts: RunAgentOpts): Promise<RunAgentResult> {
      bfImplTurn++;
      if (bfImplTurn === 1) {
        put(opts.cwd, "compiler/src/b.ts", "export const b = 2;\n");
        G(opts.cwd, ["add", "-A"]);
        G(opts.cwd, ["commit", "-q", "-m", "[agy-code] feat: code\n\nAgent: agy-code\nTask: T-20261214-bf\n"]);
        const vr = await runVerifyClient({ env: opts.env ?? {} });
        if (vr.exitCode !== 0) throw new Error("verify failed: " + vr.output);
      } else {
        put(opts.cwd, "docs/handoff/T-20261214-bf.md", "# T-20261214-bf\n\n## 完成情况汇总\n已补。\n");
        G(opts.cwd, ["add", "-A"]);
        G(opts.cwd, ["commit", "-q", "-m", "[agy-code] docs: add closure\n\nAgent: agy-code\nTask: T-20261214-bf\n"]);
      }
      const sha = G(opts.cwd, ["rev-parse", "--short=8", "HEAD"]).trim();
      const receipt: AgentReceipt = {
        verdict: "PASS",
        summary: "turn " + bfImplTurn,
        commit: sha,
        unexpected_notes: [],
      };
      return { code: 0, receipt, sessionId: "bf-s" + bfImplTurn, rawLogPath: "" };
    },
    async cleanupWorkspace(): Promise<void> {},
  };
  const bfCtx = createContext({ root: rBug, batchId: "B-20261214-bf", runner: bfRunner, notifier: noopNotifier, opts: { log: (s) => bfLogs.push(s) } });
  const bfTask = bfCtx.state.tasks["T-20261214-bf"]!;
  // PENDING -> PREPARE -> IMPLEMENTING (verify caches regress) -> PREFLIGHT #1 (doc fail, exit 1)
  for (let step = 0; step < 6 && bfTask.state !== "PREFLIGHT" && bfTask.state !== "BLOCKED_HUMAN"; step++) {
    await stepTask(bfCtx, bfTask);
  }
  const cachedAfterVerify = bfTask.lastPreflightRegress?.headCommit;
  await stepTask(bfCtx, bfTask); // PREFLIGHT #1 fails with preflightCode=1 -> back to IMPLEMENTING
  const cachedAfterDocFail = bfTask.lastPreflightRegress?.headCommit;
  await stepTask(bfCtx, bfTask); // IMPLEMENTING turn 2: doc-only fix -> PREFLIGHT #2
  // 预占重型门禁锁 350ms，检验 PREFLIGHT #2 等锁耗时不计入 testMsTotal，且复用缓存 0 重跑 regress
  const lp = heavyGateLockPath(rBug);
  mkdirSync(dirname(lp), { recursive: true });
  writeFileSync(lp, JSON.stringify({ pid: process.pid, batch: "other", task: "other", phase: "VERIFY", at: new Date().toISOString() }), "utf8");
  const testMsBeforePf2 = bfTask.testMsTotal ?? 0;
  const wallStart = Date.now();
  const unlockTimer = setTimeout(() => { try { rmSync(lp, { force: true }); } catch { /* ignore */ } }, 350);
  try {
    await stepTask(bfCtx, bfTask); // PREFLIGHT #2
  } finally {
    clearTimeout(unlockTimer);
    try { rmSync(lp, { force: true }); } catch { /* ignore */ }
  }
  const wallMs = Date.now() - wallStart;
  const pf2TestMs = (bfTask.testMsTotal ?? 0) - testMsBeforePf2;
  expect("Bug A：PREFLIGHT 第 2 项文档失败提前退出不清空 lastPreflightRegress，补文档后复用缓存总 regressCalls === 1",
    cachedAfterVerify !== undefined &&
    cachedAfterDocFail === cachedAfterVerify &&
    bfTask.state === "ACCEPTING" &&
    bfRegressCalls === 1 &&
    (bfTask.measurements["preflight"] ?? "").includes("复用"),
    JSON.stringify({ cachedAfterVerify, cachedAfterDocFail, state: bfTask.state, bfRegressCalls, pf: bfTask.measurements["preflight"] }));
  expect("Bug B：重型门禁锁排队等待不计入 PREFLIGHT testMs（剔除等待 >= 1s、pf2TestMs < wallMs / 2 且打印等锁提示）",
    wallMs - pf2TestMs >= 1000 && pf2TestMs < wallMs / 2 && bfLogs.some((l) => l.includes("等锁") && l.includes("不计入测试耗时")),
    JSON.stringify({ wallMs, pf2TestMs, waitLogs: bfLogs.filter((l) => l.includes("门禁锁")) }));

  // -------------------------------------------------------------------------
  // [12] PREFLIGHT exit=2 时把 impact_scan 预测外变化置顶，不被 patch_census 长表冲掉
  // -------------------------------------------------------------------------
  console.log("\n[12] PREFLIGHT exit=2 置顶 impact.unexpected 防截断");
  const imp2Env: GateEnv = {
    repoRoot: rBug,
    runner: {
      ...bfRunner,
      async runCommand(cwd, cmd) {
        if (cmd.includes("tools/preflight.ts")) {
          const m = /--json\s+'([^']+)'/.exec(cmd);
          const head = G(cwd, ["rev-parse", "HEAD"]).trim();
          const mb = G(cwd, ["merge-base", "origin/develop", "HEAD"]).trim();
          if (m !== null) {
            writeFileSync(m[1]!, JSON.stringify({
              task: "T-20261214-bf", base: "origin/develop", mergeBase: mb, head, exitCode: 2,
              checks: [{ id: 6, name: "impact_scan 预测比对", status: "warn", lines: [], durationMs: 5 }],
              impact: {
                compared: 100,
                unexpected: [
                  "docs/tests/demo_a.jn: pass -> fail(E0301)",
                  "docs/tests/demo_b.jn: fail(E0301) -> pass",
                ],
                predictedButUnchanged: [],
              },
              formal: { mode: "skip", status: "skip", triggeredBy: [], exitCode: null, checks: [], envMissing: [], durationMs: 0 },
            }));
          }
          const longCensus = Array.from({ length: 85 }, (_, i) => `| compiler/src/f${i}.ts | 1 | 0 | 0 | 0 | 0 | 0 | 0 |`).join("\n");
          return { code: 2, stdout: "[WARN] 6 impact_scan\n" + longCensus + "\n| **合计** | 85 | 0 | 0 | 0 | 0 | 0 | 0 |\n", stderr: "" };
        }
        return { code: 0, stdout: "", stderr: "" };
      },
    },
  };
  const gImp2 = await runPreflightGate(imp2Env, {
    worktree: join(rBugWts, "orch-T-20261214-bf"),
    taskId: "T-20261214-bf",
    baseRef: "origin/develop",
  });
  expect("PREFLIGHT exit=2：即使 patch_census 输出超 85 行，tail 头部仍保留完整 impact.unexpected 列表",
    gImp2.outcome === "impact2" &&
    gImp2.tail.includes("[第 6 项 impact_scan 预测外变化共 2 处（已置顶防截断）]") &&
    gImp2.tail.includes("docs/tests/demo_a.jn: pass -> fail(E0301)") &&
    gImp2.tail.includes("docs/tests/demo_b.jn: fail(E0301) -> pass"),
    gImp2.tail.slice(0, 600));
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

console.log("\n结果：" + passed + " 通过，" + failed + " 失败");
if (failed > 0) process.exit(1);
