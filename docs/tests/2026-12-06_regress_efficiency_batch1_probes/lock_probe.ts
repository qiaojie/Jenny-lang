// T-20261205-regress-efficiency-batch1 独立验收留出探针（claude-acceptance，2026-12-06）
// 跨进程争锁 H05、同进程并发 H06、空/截断锁文件 H04a/H04b。
// 运行：cd docs/tests/2026-12-06_regress_efficiency_batch1_probes && mkdir -p /tmp/lockroot && node lock_probe.ts main /tmp/lockroot
// 验收时实测：H05 overlap=false / waits=12 / 锁文件已释放；H06 order=1s,2s,1e,2e（同 PID 视为重入，第二个调用运行期间锁已被第一个释放）；
// H04a/H04b 空文件或截断 JSON（含活 PID）被当作僵死锁立即删除（等待 6ms / 1ms）。

import { withHeavyGateLock, heavyGateLockPath, readHeavyGateLock } from "../../../tools/orchestrator/store.ts";
import { appendFileSync, writeFileSync, mkdirSync, existsSync, readFileSync, rmSync } from "node:fs";
import { spawn } from "node:child_process";
import { dirname } from "node:path";
const [mode, root, tag, holdMs, out] = process.argv.slice(2);
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
if (mode === "child") {
  await withHeavyGateLock(root!, { batch: "B-" + tag, task: "T-" + tag, phase: "PREFLIGHT" }, async () => {
    appendFileSync(out!, JSON.stringify({ tag, ev: "start", t: Date.now() }) + "\n");
    await sleep(Number(holdMs));
    appendFileSync(out!, JSON.stringify({ tag, ev: "end", t: Date.now() }) + "\n");
  }, { pollMs: 50, logIntervalMs: 200, onWait: (h, ms) => appendFileSync(out!, JSON.stringify({ tag, ev: "wait", holder: h.task, ms }) + "\n") });
  process.exit(0);
}
const res: Record<string, unknown> = {};
// H05 三个真实进程争锁
{
  const r = root + "/h05"; mkdirSync(r, { recursive: true }); const o = r + "/ev.jsonl"; writeFileSync(o, "");
  const ps = ["a", "b", "c"].map((t) => new Promise<number>((ok) => { const c = spawn(process.execPath, [process.argv[1]!, "child", r, t, "800", o], { stdio: "inherit" }); c.on("close", (code) => ok(code ?? -1)); }));
  const codes = await Promise.all(ps);
  const evs = readFileSync(o, "utf8").trim().split("\n").map((l) => JSON.parse(l));
  const iv = ["a", "b", "c"].map((t) => [evs.find((e) => e.tag === t && e.ev === "start").t, evs.find((e) => e.tag === t && e.ev === "end").t]).sort((x, y) => x[0] - y[0]);
  const overlap = iv.some((x, i) => i > 0 && x[0] < iv[i - 1]![1]);
  res.H05 = { codes, overlap, waits: evs.filter((e) => e.ev === "wait").length, lockLeft: existsSync(heavyGateLockPath(r)) };
}
// H06 同进程并发两次调用（重入判据只看 PID）
{
  const r = root + "/h06"; mkdirSync(r, { recursive: true });
  const log: string[] = [];
  let lockAfterFirst: unknown = "n/a";
  await Promise.all([
    withHeavyGateLock(r, { batch: "B1", task: "T1", phase: "PREFLIGHT" }, async () => { log.push("1s"); await sleep(300); log.push("1e"); }, { pollMs: 20 }),
    (async () => { await sleep(50); await withHeavyGateLock(r, { batch: "B2", task: "T2", phase: "ACCEPTING" }, async () => { log.push("2s"); await sleep(600); lockAfterFirst = readHeavyGateLock(r); log.push("2e"); }, { pollMs: 20 }); })(),
  ]);
  res.H06 = { order: log.join(","), lockWhileSecondStillRunning: lockAfterFirst };
}
// H04a 空锁文件（持锁方 openSync('wx') 后、写入前的瞬间）被当作僵死锁删掉
{
  const r = root + "/h04"; const p = heavyGateLockPath(r); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, "");
  const t0 = Date.now(); let held = "";
  await withHeavyGateLock(r, { batch: "B9", task: "T9", phase: "PREFLIGHT" }, async () => { held = readHeavyGateLock(r)!.task; }, { pollMs: 50 });
  res.H04a = { waitedMs: Date.now() - t0, acquiredBy: held };
}
// H04b 活进程持锁但锁文件 JSON 截断
{
  const r = root + "/h04b"; const p = heavyGateLockPath(r); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, '{"pid": ' + process.ppid + ', "ts"');
  const t0 = Date.now(); let held = "";
  await withHeavyGateLock(r, { batch: "B9", task: "T9b", phase: "PREFLIGHT" }, async () => { held = readHeavyGateLock(r)!.task; }, { pollMs: 50 });
  res.H04b = { waitedMs: Date.now() - t0, acquiredBy: held };
}
console.log(JSON.stringify(res, null, 1));
