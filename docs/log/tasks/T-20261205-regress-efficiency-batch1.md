# T-20261205-regress-efficiency-batch1 任务日志

- **Agent：** agy-code
- **状态：** 🔎 自检通过，待独立验收
- **分支：** `T-20261205-regress-efficiency-batch1`（独立 worktree `/home/ubuntu/workspace/.worktrees/jenny/T-20261205-regress-efficiency-batch1`，起点 `develop` `1182a735`；计划提交 `1fd8a565`，实现提交 `bcf7db39`）
- **计划：** [`2026-12-05_regress_efficiency_batch1_plan.md`](../../plan/2026-12-05_regress_efficiency_batch1_plan.md)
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
- **当前状态：** 计划 `1fd8a565`、实现 `bcf7db39` 与本日志均已提交至独立 worktree 分支 `T-20261205-regress-efficiency-batch1`（未推送，未合入 `develop`），待独立验收与合入。
