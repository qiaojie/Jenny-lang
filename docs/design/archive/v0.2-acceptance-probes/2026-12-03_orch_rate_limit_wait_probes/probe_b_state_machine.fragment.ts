// 验收留出探针 B（状态机侧）片段——T-20261202-orch-rate-limit-wait，claude-acceptance 2026-12-03
// 依赖 tools/tests/orchestrator_v1_test.ts 的 makeEnv / MockRunner / expect 等内部工具，不能单独运行。
// 组装运行（在导出副本或临时克隆里）：
//   sed '/^async function main(): Promise<void> {/,$d' tools/tests/orchestrator_v1_test.ts > tools/tests/_acc_rl_probe_b.ts
//   cat docs/tests/2026-12-03_orch_rate_limit_wait_probes/probe_b_state_machine.fragment.ts >> tools/tests/_acc_rl_probe_b.ts
//   node tools/tests/_acc_rl_probe_b.ts

// ---------------------------------------------------------------------------
// 验收留出探针 B（T-20261202-orch-rate-limit-wait，claude-acceptance 2026-12-03）：状态机侧
// ---------------------------------------------------------------------------
async function caseAccH(): Promise<void> {
  console.log("\n[ACC-H] 额度上限状态机留出探针");
  const H = 3600_000;
  const st = (c: OrchContext): string => JSON.stringify(Object.fromEntries(Object.entries(c.state.tasks).map(([k, v]) => [k, v.state])));
  const clockEnv = () => { const clock = { ms: Date.now() }; const sleeps: number[] = []; return { clock, sleeps, opts: { now: () => new Date(clock.ms), sleep: async (ms: number) => { sleeps.push(ms); clock.ms += ms; } } }; };
  // H06 周额度熔断后，用户到点 retry（选项 A）→ 续跑到 READY_TO_MERGE
  {
    const e = makeEnv(); const c = clockEnv();
    e.scn.queues.IMPLEMENTING = [{ rateLimit: { message: "weekly · resets Dec 9, 3pm (Asia/Tokyo)", resetAt: new Date(c.clock.ms + 10 * H).toISOString() }, sessionId: "sess-w" }, {}];
    const ctx = e.ctx(c.opts);
    await runBatch(ctx);
    const blocked = ctx.state.tasks[TA]!.state === "BLOCKED_HUMAN";
    c.clock.ms += 11 * H;
    const r = await retryTask(ctx, TA, { run: true });
    const impl = e.runner.calls.filter((x) => x.stage === "IMPLEMENTING" && x.task === TA);
    expect("H06 周额度熔断 → 到点 retry → READY_TO_MERGE；全程未 sleep；第二次调用续接 sess-w",
      blocked && r.ok && ctx.state.tasks[TA]!.state === "READY_TO_MERGE" && c.sleeps.length === 0 && impl.length === 2 && impl[1]!.sessionId === "sess-w" && ctx.state.tasks[TA]!.rateLimitWait === undefined,
      st(ctx) + JSON.stringify([r.message, c.sleeps, impl.map((x) => x.sessionId)]));
  }
  // H07 验收阶段（claude）撞限：续接验收会话 + 续跑提示词，清 claude 标记
  {
    const e = makeEnv(); const c = clockEnv();
    e.scn.queues.ACCEPTING = [{ rateLimit: { message: "5-hour", resetAt: new Date(c.clock.ms + 30 * 60_000).toISOString() }, sessionId: "sess-acc" }, {}];
    const ctx = e.ctx(c.opts);
    await runBatch(ctx);
    const acc = e.runner.calls.filter((x) => x.stage === "ACCEPTING" && x.task === TA);
    expect("H07 ACCEPTING 撞限：等 35 分钟，续接 sess-acc 且用续跑提示词，READY_TO_MERGE，claude 标记已清，返工 0",
      ctx.state.tasks[TA]!.state === "READY_TO_MERGE" && c.sleeps.length === 1 && c.sleeps[0] === 35 * 60_000 && acc.length === 2 && acc[1]!.sessionId === "sess-acc" && acc[1]!.prompt === RATE_LIMIT_CONTINUE_PROMPT && !existsSync(rateLimitMarkerPath(e.work, "claude")) && ctx.state.tasks[TA]!.reworkCount === 0,
      st(ctx) + JSON.stringify([c.sleeps, acc.map((x) => [x.sessionId, x.prompt.slice(0, 20)])]));
  }
  // H08 他单写的全局标记需等 9 小时（超过 8 小时上限）→ 不调用 Agent 直接熔断
  {
    const e = makeEnv(); const c = clockEnv();
    const mk = rateLimitMarkerPath(e.work, "agy");
    mkdirSync(dirname(mk), { recursive: true });
    writeFileSync(mk, JSON.stringify({ until: new Date(c.clock.ms + 9 * H).toISOString(), message: "weekly", batchId: "B-x", taskId: "T-x", at: "x" }));
    const ctx = e.ctx(c.opts);
    await runBatch(ctx);
    const t = ctx.state.tasks[TA]!;
    expect("H08 他单标记超上限：未调用 agy、未 sleep，熔断 RUNTIME_ERROR 且写明“其他批次”",
      t.state === "BLOCKED_HUMAN" && t.block?.gate_type === "RUNTIME_ERROR" && e.runner.calls.filter((x) => x.cli === "agy").length === 0 && c.sleeps.length === 0 && (t.block?.background ?? "").includes("其他批次"),
      st(ctx) + JSON.stringify([t.block?.background, c.sleeps]));
  }
  // H09 他单写了更晚的标记：本单撞限的较早 until 不覆盖它；本单只等自己的 until
  {
    const e = makeEnv(); const c = clockEnv();
    const mk = rateLimitMarkerPath(e.work, "agy");
    let seenMarker = "";
    e.scn.onAgent = (stage, task) => { if (stage === "IMPLEMENTING" && seenMarker === "") { mkdirSync(dirname(mk), { recursive: true }); writeFileSync(mk, JSON.stringify({ until: new Date(c.clock.ms + 2 * H).toISOString(), message: "other", batchId: "B-x", taskId: "T-x", at: "x" })); seenMarker = "w"; } };
    e.scn.queues.IMPLEMENTING = [{ rateLimit: { message: "5h", resetAt: new Date(c.clock.ms + 10 * 60_000).toISOString() } }, {}];
    const ctx = e.ctx(c.opts);
    await runBatch(ctx);
    const m = existsSync(mk) ? JSON.parse(readFileSync(mk, "utf8")) : null;
    expect("H09 更晚的他单标记不被覆盖、不被清；本单等 15 分钟后续跑完成",
      ctx.state.tasks[TA]!.state === "READY_TO_MERGE" && m?.taskId === "T-x" && c.sleeps[0] === 15 * 60_000,
      st(ctx) + JSON.stringify([m, c.sleeps]));
  }
  // H10 批次 defaults.rate_limit_max_waits = 0：第一次撞限即熔断
  {
    const e = makeEnv(); const c = clockEnv();
    e.scn.queues.IMPLEMENTING = [{ rateLimit: { message: "5h", resetAt: new Date(c.clock.ms + 10 * 60_000).toISOString() } }];
    const ctx = e.ctx(c.opts);
    (ctx.spec.defaults as { rate_limit_max_waits?: number }).rate_limit_max_waits = 0;
    await runBatch(ctx);
    expect("H10 rate_limit_max_waits=0：首次撞限直接熔断、不 sleep", ctx.state.tasks[TA]!.state === "BLOCKED_HUMAN" && c.sleeps.length === 0, st(ctx) + JSON.stringify(c.sleeps));
  }
  // H11 真实 CLI 入口：node tools/orchestrator.ts status <batch> 显示 ⏳
  {
    const e = makeEnv();
    const ctx = e.ctx();
    ctx.state.tasks[TA]!.rateLimitWait = { cli: "claude", until: new Date(Date.now() + H).toISOString(), message: "5-hour", waits: 1 };
    ctx.store.save(ctx.state, new Date().toISOString());
    const cli = join(import.meta.dirname, "..", "orchestrator.ts");
    const r = spawnSync(process.execPath, [cli, "status", BATCH], { cwd: e.work, encoding: "utf8" });
    expect("H11 真实 CLI status：退出码 0 且显示“⏳ 等待额度恢复（claude，至 …，第 1 次）”", r.status === 0 && r.stdout.includes("⏳ 等待额度恢复（claude，至 ") && r.stdout.includes("第 1 次"), String(r.status) + r.stdout.slice(0, 600) + r.stderr.slice(0, 600));
  }
}

async function main(): Promise<void> {
  await caseAccH();
  console.log("\n探针 B：通过 " + passed + "，失败 " + failures.length);
  for (const f of failures) console.log("  FAIL " + f);
  process.exitCode = failures.length === 0 ? 0 : 1;
}
await main();
