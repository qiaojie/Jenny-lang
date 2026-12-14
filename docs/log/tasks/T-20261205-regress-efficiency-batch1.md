# T-20261205-regress-efficiency-batch1 任务日志

- **Agent：** agy-code
- **状态：** 🔎 自检通过，待独立复核（首轮退回后已完成 R1～R6 与 E38 去墙钟改造返工）
- **分支：** `T-20261205-regress-efficiency-batch1`（独立 worktree `/home/ubuntu/workspace/.worktrees/jenny/T-20261205-regress-efficiency-batch1`，起点 `develop` `1182a735`；计划 `1fd8a565`，首轮实现 `bcf7db39`、日志 `8443d1b0`、首轮验收 `00cf54fe`、交接单与勘误 `8ddd8f0d`..`ee15abae`；**返工实现 `50acc4a1`**）
- **计划：** [`2026-12-05_regress_efficiency_batch1_plan.md`](../../plan/archive/2026-12-05_regress_efficiency_batch1_plan.md)
- **性质：** 纯工具与测试执行层提速；不改语言规则、不改 `compiler/src/` 语义通道、不改语料与期望码。

## 1. 基线与动机（2026-12-05 实测）

- 单批无并发（同日 `B-20261205-spec-clean-rewrite` 实测）：`PREFLIGHT` 9m05s～11m04s（`preflight` 1m50s～2m04s + `regress` 7m15s～9m11s），`ACCEPTING` 13m31s～17m26s（`E16x --with-cli` 11m41s～15m04s + `impact_scan` 1m43s～2m19s），合计 **23～28 分钟**。
- 三批并发（2 核宿主机无跨批次门禁互斥锁）：`load average` 4.4～7.5（峰值 9.07），单批 `PREFLIGHT` 膨胀至 25～32m+，并导致 `E38` 固定墙钟阈值误报熔断（`develop` 1:1 复现）。

## 2. G2 先红测试记录

- 新增 [`tools/tests/regress_efficiency_test.ts`](../../../tools/tests/regress_efficiency_test.ts)（17 条断言，覆盖 `withHeavyGateLock` 四种场景、`needsFullCliCrossCheck`、`spec_corpus --fast` / `regress --jobs` / `--fast` 参数校验、`regress --only E1,E2,E3 --jobs=2` 并发保序、`readPreflightImpact` 失败关闭校验）。
- 实施前试跑先红：`SyntaxError: The requested module '../orchestrator/store.ts' does not provide an export named 'heavyGateLockPath'`。
- 在 [`tools/tests/orchestrator_v1_test.ts`](../../../tools/tests/orchestrator_v1_test.ts) 新增 `case16`（3 条端到端断言：常规单验收降频 `--fast`、敏感入口自动升 `--with-cli` + 同提交复用 `impact_scan`、`mergeBase` 变化拒绝复用退回实跑）。

## 3. 实现记录

1. **跨批次全局重型门禁互斥锁**：
   - `tools/orchestrator/store.ts`：新增 `heavyGateLockPath` / `readHeavyGateLock` / `withHeavyGateLock`（`.orchestrator/locks/heavy-gate.lock`，POSIX `O_EXCL` 原子抢锁、同进程重入保护、僵死 PID 自动清理、活 PID 排队与定期 `onWait` 回调、`finally` 校验 token 释放）。
   - `tools/orchestrator/state_machine.ts`：`doPreflight` 与 `doAccepting` 重型门禁入口接入 `withHeavyGateLock`。
2. **E16x 验收降频 + CLI 壳层抽检**：
   - `compiler/tools/spec_corpus.ts`：新增 `--cross-check --fast`（进程内顺序 + `随机#20261114` 共 2 遍 + 确定性抽检 16 条代表语料真实 CLI `--ai-json` 对比）。
   - `compiler/tools/regress.ts`：透传 `--full --fast`（与 `--with-cli` 互斥）。
   - `tools/orchestrator/gates.ts`：新增 `needsFullCliCrossCheck(changedFiles)`，常规单次验收默认走 `--fast`；改动触及 `jenny.ts` / `check_file.ts` / `state_reset.ts` / `spec_corpus.ts` / `regress.ts` / `state_scan.ts` / `state_guard.ts` 时自动升级全量 `--with-cli`。
3. **验收复用 PREFLIGHT 同提交 `impact_scan`**：
   - `tools/orchestrator/types.ts`、`store.ts`：新增可选持久化字段 `PreflightImpactSummary` / `lastPreflightImpact` 及 `Store.load()` 失败关闭校验。
   - `tools/orchestrator/gates.ts`、`state_machine.ts`：`readPreflightImpact` 仅在 PREFLIGHT 第 6 项 `pass` 且 `unexpected === []` 时落盘；ACCEPTING 在同提交（`formalCacheUsable`）且 `mergeBase` 未变时复用，否则退回实跑。
4. **`regress.ts` 多核并发调度 + `E38` 独占串行收尾**：
   - `compiler/tools/regress.ts`：子进程改为异步 `spawn`，新增 `--jobs=N`（默认 `availableParallelism()`，支持 `JENNY_REGRESS_JOBS`），按重项优先（LPT）并发调度，并发池清空后独占单核串行跑 `E38`；表格仍严格按 `E1`～`E46` 原序输出。
5. **热点脚本零语义损耗提速**：
   - `compiler/tools/ty_audit.ts`（E36）：`--gate` 模式结算完 `typeOf` 写入冲突后早退（跳过不输出的 `generateJs` / `coreOf` / `resolveModule` / AST 覆盖 `walk`）；`curWrites` 改为惰性序列化，单次写入节点跳过 `keyOf()`。
   - `compiler/tools/spec_corpus.ts`（E16）：`probe(c, true)` 复用 `checkFile` 结果传给 `execRun(c, prechecked)`，去掉所有 `run` 正例的重复 `checkFile`。
   - `compiler/tests/sema/m1_gate.ts`（E10）：删除与 `E13` 100% 重复的 20 次 `execFileSync("src/jenny.ts", "check", file)` 循环，保留进程内配对 `seed_10` 与未配对 `E0108` 断言。

## 4. 自检验证与实测对照

| 验证项 | 命令 | 实测结果 |
| :--- | :--- | :--- |
| 工具与编译器类型检查 | `npm --prefix tools run typecheck && npm --prefix compiler run typecheck` | **0 错误** |
| 新增专项单测 | `node tools/tests/regress_efficiency_test.ts` | **17 / 17 通过** |
| 编排器 V1 单测（含新增 `case16`） | `node tools/tests/orchestrator_v1_test.ts` | **302 / 302 通过** |
| 编排器 V1.1 单测 | `node tools/tests/orchestrator_v1_1_test.ts` | **242 / 242 通过** |
| 全量回归 + E16x `--fast` + `--catalog` | `cd compiler && node tools/regress.ts --full --fast && node tools/regress.ts --catalog` | **46 / 46 通过** + `E16x --fast`（3115 × 2 + CLI 壳抽检 16 条差异 0，**44.6s**）+ `E38` 独占收尾 **6.1s** 全在阈值内 + `--catalog` **314 / 314 一致**；46 项分项累计 918.6s，并发 2 墙钟 456.2s（**2.01× 并发比**），含 E16x 总计 **501.3s**（期间宿主机有并行验收负载） |
| E36 1:1 对照（同机连续实测） | `node compiler/tools/ty_audit.ts --gate` | 输出逐字一致（7705 单元 / 759260 求值 / 冲突 0 / flip 4886）；`real 80.51s → 58.28s`（**-27.6%**），`user 76.82s → 65.90s`（**-14.2%**） |
| E16 1:1 对照（同机连续实测） | `node compiler/tools/spec_corpus.ts --strict` | 输出逐字一致（128/128 码，3115 条 / run 3093 / gap 18 / known 4）；`user 39.90s → 33.28s`（**-16.6%**），`real 37.74s → 35.73s` |
| E10 去重实测 | `regress.ts` 分项 | 1.6s（6 passed，基线不变） |

## 5. 修法性质与后续待办

- **修法性质：** 全部 5 项均为**根本解决**（去掉重复计算、消除跨批次无锁争抢、建立确定性 CLI 壳层抽样与敏感入口自动升级规则），无临时补丁，未触及 `compiler/src/` 语义通道。
- **新发现的后续提速点（供第 2/3 批）**：全量分项表暴露 `E31`（`tests/core/typed_core_tests.ts`，60.0s）内部第 299 行同样全量重扫了一遍 `specCorpus()`（3115 条），后续可与 `E23`/`E34`/`E36` 一并收敛重复全仓检查。
- **当前状态：** 首轮已提交并经独立验收退回返工（`00cf54fe`）；下节记录返工实施与实测。

---

## 6. 首轮验收返工（R1～R6）与 E38 去墙钟改造（提交 `50acc4a1`）

依据交接单 [`T-20261205-regress-efficiency-batch1.md`](../../handoff/T-20261205-regress-efficiency-batch1.md)（含 2026-12-06 勘误与 `RLIMIT_CPU` 拍板）及先写的设计节 [`2026-12-05_regress_efficiency_batch1_plan.md` §3](../../plan/archive/2026-12-05_regress_efficiency_batch1_plan.md)（双向链接），本轮完整关闭 R1～R6 与 E38 进程 CPU 计时改造。

### 6.1 逐项修复与修法性质汇总（实施 SOP §4.1）

| 项目 | 改动文件与唯一定义处 | 改动要点 | 修法性质 |
| :--- | :--- | :--- | :---: |
| **R1 实际档位标签** | `tools/orchestrator/gates.ts`（`RegressFullMode` / `regressModeLabel` 唯一定义）、`state_machine.ts`、`plan_sync.ts`、`prompts.ts`、`orchestrator_v1_test.ts` | `AcceptanceFacts.regressFull.mode` 记录实际执行的 `"fast" \| "with-cli" \| "full"`；`renderFacts` / `factsVerdict` / `measurements`（`sendDoneCard` 兼容旧键）按 `regressModeLabel` 如实输出；`plan_sync.ts` `CHECKLIST.accept` 改为“独立验收（含对齐基准与全量回归）”；`prompts.ts` 解冲突提示同步为 `--full --fast` / 敏感入口 `--full --with-cli`。 | **根本解决** |
| **R2 E10/E13 零警告覆盖闭环** | `compiler/tools/regress.ts`（`seed()`）、`docs/design/specs/tests/regression_catalog.md` | `E13` `seed()` 同时断言 `r.code === 0` 与 `r.out.includes("零诊断通过")`，摘要升级为 `20 / 20 零诊断退出码 0`，补回 `E10` 去重删除 20 次 CLI 循环前的配对 CLI 警告通道覆盖。 | **根本解决** |
| **R3 补齐四组门禁测试锁** | `compiler/tools/regress.ts`（导出 `SERIAL_TAIL_IDS` / `scheduleRegressIds` + `isMain` 保护）、`tools/tests/regress_efficiency_test.ts`、`tools/tests/orchestrator_v1_test.ts` | ① M4 锁：`case16(d)` 构造同 `mergeBase` 下新增非 `docs/orchestrator/` 文件提交，断言禁止复用 `impact_scan` 并退回实跑；② M5 锁：保留 `E38` 独占串行收尾（理由：切片 C-4 仍用 `E38` 打印的墙钟对比性能，独占收尾让墙钟读数干净且避免并发期额外内存/GC 峰值），并在 `2k` 直接锁死 `SERIAL_TAIL_IDS` 与 `scheduleRegressIds`；③ 端到端 `case16(e)` 锁死 `doPreflight → lastPreflightImpact → doAccepting` 复用且零二次 `impact_scan`；④ 端到端 `case16(f)` 锁死 `doPreflight` 与 `doAccepting` 均经 `withHeavyGateLock` 错峰排队并打印等待日志。 | **根本解决** |
| **R4 规则与设计文档同步** | `docs/rules/acceptance_sop.md`、`implementation_sop.md`、`agent_collaboration.md`、`docs/design/tools/agent_orchestrator_design.md`、`docs/design/specs/tests/regression_catalog.md` | 同步常规 `--full --fast` / 敏感入口 `--full --with-cli`（注明唯一触发定义在 `tools/orchestrator/gates.ts` `E16X_FULL_CLI_TRIGGERS`）/ **波次出口 §7 统跑 `regress --full --with-cli`**、`withHeavyGateLock`（`.orchestrator/locks/heavy-gate.lock`）与 `lastPreflightImpact` 复用口径，并登记 `agent_orchestrator_design.md` 修改日志与 `regression_catalog.md` E13/E38/E16x 行。 | **根本解决** |
| **R5 交接单闭环** | `docs/handoff/T-20261205-regress-efficiency-batch1.md` | 交接单已由验收线补齐（`8ddd8f0d`..`ee15abae`），本轮文末补写 `## 返工完成情况汇总` 通过 `preflight.ts` 第 2 项。 | **根本解决** |
| **R6 锁竞态加固与 `--catalog` 免挡** | `tools/orchestrator/store.ts`、`compiler/tools/regress.ts`、`tools/tests/regress_efficiency_test.ts` | `withHeavyGateLock` 新增 `inspectHeavyGateLock` 与 `corruptGraceMs`（默认 `3000ms`），空文件/半写截断 JSON 锁文件宽限期内绝不立刻抢删；僵死/超期坏锁采用原子 `renameSync` 抢占后二次核对 token/PID 再 `rmSync`，消除多等待者误删竞态。`JENNY_REGRESS_JOBS` 移至 `wantCatalog` 之后解析，环境变量非法值不再阻断只读 `--catalog`（显式 `--jobs=0 --catalog` 仍报用法错误退出 2）。 | **根本解决** |
| **E38 进程 CPU 计时 + `RLIMIT_CPU` 卡死兜底** | `compiler/tools/check_perf_guard.ts`、`docs/plan/archive/2026-12-05_regress_efficiency_batch1_plan.md` §3、`regression_catalog.md` | 零改动 `compiler/src/`；每个探针独立起 `node --import <preload.mjs> src/jenny.ts check <file>` 子进程，在 `exit` 回调读取 `process.resourceUsage()`（`getrusage(RUSAGE_SELF)` 的 `userCPUTime + systemCPUTime`，含 V8 GC 与后台编译/辅助线程 CPU）写私有临时文件；POSIX 下经 `sh -c 'ulimit -c 0; ulimit -S -t 60; ulimit -H -t 62; exec "$@"'` 设纯 CPU 卡死上限（不设墙钟超时），识别 `SIGXCPU`（152）/ `SIGKILL`（137）并报“疑似卡死（CPU 超 60 秒上限）”；阈值按无编译缓存冷启与三刀退化实测标定为 **`opt16: 5.0s` / `add500: 6.0s` / `meth400: 12.0s`**（超阈值重跑 1 次取较小 CPU 值）；保留 `opt16`/`add500`/`meth400` 探针名并照常打印墙钟供切片 C-4 使用。 | **根本解决** |

本单全部 7 项均为**根本解决**，零临时补丁（0 个 `// TEMP(`），未触及 `compiler/src/` 语义、降级与运行时逻辑。**无需更新台账**（交接单提及的 `D107` 为历史已归档条目，见 `docs/ledger/compiler_archive.md`，本单不关闭任何开放台账条目）。

### 6.2 E38 阈值标定与抗负载实测（勘误 B.2 第 2～3 条）

同机无编译缓存直跑 `cd compiler && node tools/check_perf_guard.ts`（阈值 `5.0s / 6.0s / 12.0s`），对比空闲态与并发运行 **2 个 `node tools/spec_corpus.ts --strict`**（全程验证 `P1_UP P2_UP` 存活）期间连续 3 跑：

| 场景 | `opt16` CPU（墙钟） | `add500` CPU（墙钟） | `meth400` CPU（墙钟） | 退出码 |
| :--- | :---: | :---: | :---: | :---: |
| 空闲（无编译缓存直跑） | **1.42s**（1.22s） | **2.26s**（1.92s） | **6.26s**（7.34s） | `0` ✅ |
| 2× `spec_corpus --strict` 负载 · 第 1 跑 | **1.37s**（1.98s） | **2.25s**（4.05s） | **5.61s**（10.64s） | `0` ✅ |
| 2× `spec_corpus --strict` 负载 · 第 2 跑 | **1.47s**（2.14s） | **2.39s**（4.34s） | **6.32s**（10.81s） | `0` ✅ |
| 2× `spec_corpus --strict` 负载 · 第 3 跑 | **1.45s**（1.92s） | **2.32s**（3.87s） | **7.27s**（13.67s） | `0` ✅ |
| 负载期墙钟放大 vs CPU 波动 | 墙钟 1.6×～1.8×；CPU 仅 `1.37–1.47s`（Δ0.10s） | 墙钟 2.0×～2.3×；CPU 仅 `2.25–2.39s`（Δ0.14s） | 墙钟最高 **13.67s**（早先一轮曾飙至 **21.26s**，旧 5s 墙钟必红）；CPU 仅 `5.61–7.27s`（均远低于 12.0s） | **3 / 3 全通过** |

经 `regress.ts --only E38`（继承 `NODE_COMPILE_CACHE`）实测整体仅 **4.5s～6.3s**，3 探针全部在 CPU 阈值内。关于 V8 GC / 辅助线程 CPU 计入影响分析见计划文档 §3.1。

### 6.3 导出副本撤回变异实测（6 / 6 精准变红，全部在 `/tmp` 独立副本执行并销毁）

| 变异编号 | 目标与改动内容（每次仅改一处） | 运行命令 | 退出码与变红输出 |
| :--- | :--- | :--- | :--- |
| **H10（R2）** | `compiler/src/check_file.ts` 在 `checkMissingEnsures` 前对配对侧注入一条 `W0203` 警告 | `node tools/regress.ts --only E13` | `exit=1`：`E13 ❌ 10 / 20 零诊断退出码 0`（精准拦截全部 10 个配对 `.jni` 文件） |
| **M4（R3）** | `tools/orchestrator/gates.ts` 将 `impact_scan` 复用条件的 `formalCacheUsable(o.worktree, pfi.headCommit, o.tip)` 改为 `true` | `node tools/tests/orchestrator_v1_test.ts` | `exit=1`：`FAIL M4：同 mergeBase 下若 headCommit→tip 有非 docs/orchestrator/ 改动，则禁止复用 impact_scan 缓存并退回实跑`（304 通过，1 失败） |
| **M5（R3）** | `compiler/tools/regress.ts` 将 `SERIAL_TAIL_IDS` 置为空集 `new Set()` | `node tools/tests/regress_efficiency_test.ts` | `exit=1`：`FAIL 2k scheduleRegressIds 将 E38 划入 serialTail 且排除出并发池`（21 通过，1 失败） |
| **B3-1（`opt16` / D107）** | `compiler/src/verify/decl_check/synth.ts` `settleOptChains` 去掉 `\|\| cover.has(ex)`（恢复 D107 重复遍历操作数子树） | `node tools/check_perf_guard.ts` | `exit=1`：`FAIL opt16 CPU 60.00s（阈值 5.0s；墙钟 68.11s）疑似卡死（CPU 超 60 秒上限，SIGXCPU）`（同时 `add500` `8.56s > 6.0s`、`meth400` `40.84s > 12.0s`） |
| **B3-2（`add500`）** | `compiler/src/verify/decl_check/synth.ts` `case "BinaryExpr":` 在定型左操作数前加入 $O(n^2)$ 左脊柱重扫 `for (let q = e.left; q.kind === "BinaryExpr"; q = q.left) synth(dc, q.right, env)` | `node tools/check_perf_guard.ts` | `exit=1`：`ok opt16 1.32s` / **`FAIL add500 CPU 15.89s（user 15.46s + sys 0.43s，阈值 6.0s；墙钟 15.53s）`** / `ok meth400 5.87s`（精准 1/3 单项按 CPU 阈值变红） |
| **B3-3（`meth400`）** | `compiler/src/verify/decl_check/synth.ts` `case "CallExpr":` 对链式接收者多做一次 `sigOf(dc, e.callee.target, env)` | `node tools/check_perf_guard.ts` | `exit=1`：`ok opt16 1.40s` / `ok add500 2.06s` / **`FAIL meth400 CPU 60.00s（阈值 12.0s；墙钟 70.13s）疑似卡死（CPU 超 60 秒上限，SIGXCPU）`**（精准 1/3 单项触发 CPU 上限变红） |

### 6.4 返工最终门禁与单测实测

| 验证项 | 命令 | 实测结果 |
| :--- | :--- | :--- |
| 双类型检查 | `npm --prefix tools run typecheck && npm --prefix compiler run typecheck` | **0 错误** |
| 专项单测 | `node tools/tests/regress_efficiency_test.ts` | **22 / 22 通过**（含 R6 宽限期 / `--catalog`、M5） |
| 编排器 V1 单测 | `node tools/tests/orchestrator_v1_test.ts` | **305 / 305 通过**（含 R1 模式标签、M4、`doPreflight→doAccepting` 复用与门禁锁端到端） |
| 编排器 V1.1 单测 | `node tools/tests/orchestrator_v1_1_test.ts` | **242 / 242 通过** |
| 验收留出探针复跑 | `node docs/design/archive/v0.2-acceptance-probes/2026-12-06_regress_efficiency_batch1_probes/lock_probe.ts main /tmp/lockprobe_recheck` | `H05` `overlap: false` / `lockLeft: false`、`H04a` `waitedMs: 3036`、`H04b` `waitedMs: 3049` |
| E38 真实入口 | `cd compiler && node tools/check_perf_guard.ts && node tools/regress.ts --only E38` | `check_perf_guard.ts` 3/3 通过；`regress --only E38` ✅ `6.3s` |
| 覆盖校验 | `cd compiler && node tools/regress.ts --catalog` | **314 / 314 一致** |
| 全量默认回归 | `cd compiler && node tools/regress.ts` | **46 / 46 项通过**（`E13` `20 / 20 零诊断退出码 0`、`E38` `5.8s`），总耗时 `457.8s`（并发 2） |
| SOP §5 敏感入口兜底全量 | `cd compiler && node tools/regress.ts --full --with-cli` | **46 / 46 项通过 + `E16x --with-cli` ✅**（`3115 条 × 6 遍` 含逐条起进程**差异 0**，`747.3s`；46 项 `353.2s`，`E38` `4.5s`；总计 `1100.5s`，并发 2） |

## 7. 需留意事项（告知）

- 本单按验收 SOP §2.2 与 §7 同步了“单单常规验收默认 `--full --fast`、敏感入口自动 `--full --with-cli`、波次出口统跑 `regress --full --with-cli`”规则，唯一敏感触发列表在 `tools/orchestrator/gates.ts` 的 `E16X_FULL_CLI_TRIGGERS`。
- `E38` 现已彻底脱离墙钟判红（改按子进程自有 CPU 时间 `user + sys`，阈值 `5.0s / 6.0s / 12.0s`，`RLIMIT_CPU=60s` 兜底），但保留了 `regress.ts` 的独占收尾与墙钟打印，确保切片 C-4 等性能对比仍能拿到干净墙钟基线。

## 8. 流程摩擦

- 无新增流程摩擦（首轮验收指出的文档滞后、缺少交接单与 `E38` 墙钟误红均已在本轮闭环）。
