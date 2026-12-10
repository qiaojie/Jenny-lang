# 任务日志：T-20261206-orch-verify-and-cache

> **任务**：编排实施期 Verify RPC（`node tools/orchestrator.ts verify`）、`impact_scan.ts` 双树缓存与 2 核分片、以及 `formal_check` / `impact_scan` 中性合入缓存保活
> **短计划**：[`docs/plan/archive/2026-12-06_orch_verify_and_cache_plan.md`](../../plan/archive/2026-12-06_orch_verify_and_cache_plan.md)
> **分支与提交**：`T-20261206-orch-verify-and-cache`（基线 `develop` `6120b428`；计划 `e4f819c4`、实现 `597d96ce`、初版日志 `09ebedce`、验收报告 `c452c667`、返工修复 `a41e9301`）
> **状态**：🔎 返工自检通过，待独立复核
> **台账**：无需更新台账（本单为编排器与工具链提效，不涉及编译器缺陷台账或临时措施）

---

## 1. 交付清单

| 文件 | 性质 | 变更说明 |
| :--- | :--- | :--- |
| [`tools/lib/neutral_paths.ts`](../../../tools/lib/neutral_paths.ts) | 新建（单一真值源） | 抽离 `isRegressNeutralPath`、`isImpactNeutralPath`（排除任何 `.jn`/`.jni`/`.toml`）与 `impactTreeKey`（`git ls-tree -r -z` 过滤中性文档后取 SHA-256，纯日志/交接单改动或纯文档基准合入均命中同一缓存键） |
| [`compiler/tools/impact_scan.ts`](../../../compiler/tools/impact_scan.ts) | 修改（根本） | 新增 `--cur-cache` / `--cur-key`（与 `--base-cache` / `--base-key` 共用 `treeCachePath` / `loadTreeCache` / `saveTreeCache`，LRU 保留 24 份并在命中时刷新 mtime）及 `--jobs <N>`（默认 `min(2, availableParallelism())`，单侧命中时把并发配额给另一侧做轮转分片检查） |
| [`tools/preflight.ts`](../../../tools/preflight.ts) | 修改（根本） | 新增 `--skip-closure`（跳过第 2 项三件套闭环）与 `--skip-formal`（跳过第 9 项）；新增 `impactCacheArgs(root, mergeBase, headRef)` 双树缓存键并兼容旧 `impactBaseCacheArgs` |
| [`tools/orchestrator/gates.ts`](../../../tools/orchestrator/gates.ts) | 修改（根本） | 复用 `tools/lib/neutral_paths.ts`；放宽 `formalCacheUsable` 支持线性中性文档提交与纯文档合并提交；新增 `impactCacheUsable`（要求树等价且未改本单任务日志 `docs/log/tasks/<id>.md`）；`runPreflightGate` 支持 `skipClosure`、`previousFormal` 复用与 `preflightSummary` 实测摘要提取；`computeAcceptanceFacts` 支持等价 `mergeBase` 复用并传递双树缓存参数 |
| [`tools/orchestrator/verify_rpc.ts`](../../../tools/orchestrator/verify_rpc.ts) | 新建（根本） | 会话级临时本地 Verify RPC 服务端（`127.0.0.1` 随机端口 + 256-bit Bearer Token `timingSafeEqual` 校验 + 409 单飞并发保护 + 禁用默认 5 分钟 `requestTimeout`）与薄客户端 `runVerifyClient` |
| [`tools/orchestrator/state_machine.ts`](../../../tools/orchestrator/state_machine.ts) | 修改（根本） | `doImplementing` 挂接 `startVerifyServer` 并经 `env` 注入 `JENNY_ORCH_VERIFY_URL` / `JENNY_ORCH_VERIFY_TOKEN`：拒跑脏工作区、抢 `withHeavyGateLock` 执行门禁、通过即把 `regressCache`/`formal`/`impact` 入账并回传实测数字、失败关闭清旧缓存、`verify` 耗时单列进 `testMsTotal` 不挤占 `agentMsTotal`；`doPreflight` 透传 `previousFormal` |
| [`tools/orchestrator.ts`](../../../tools/orchestrator.ts) | 修改（根本） | 新增 `verify [--full-preflight]` 子命令 |
| [`tools/orchestrator/prompts.ts`](../../../tools/orchestrator/prompts.ts) | 修改（根本） | `promptImplementing` 第 4 步引导实施线先用 `node tools/orchestrator.ts verify` 完成提交态回归与预检入账，再据实测数字写日志/交接单 |
| [`docs/design/tools/agent_orchestrator_design.md`](../../design/tools/agent_orchestrator_design.md) | 修改（文档同步） | 同步模块索引、`IMPLEMENTING` / `PREFLIGHT` 状态机说明与 10 子命令列表 |
| [`tools/tests/orch_verify_and_cache_test.ts`](../../../tools/tests/orch_verify_and_cache_test.ts) | 新建（测试） | 8 组 23 条专项单测与端到端链路测试（先写跑红再实现） |

> **修法性质**：全部为根本解决（统一中性路径与树键至单一真值源 `tools/lib/neutral_paths.ts`；Verify 走主控进程受控 RPC 与既有 `runPreflightGate`/`withHeavyGateLock` 唯一通道，无旁注表或侧信道临时补丁）。

---

## 2. 实测验证结果

### 2.1 类型检查与工具测试套件（全部通过，总计 808 / 808 条断言）

| 检查项 | 命令 | 实测结果 |
| :--- | :--- | :--- |
| TypeScript 类型检查 | `node compiler/node_modules/typescript/bin/tsc -p tools/tsconfig.json --noEmit` | 退出码 0（0 errors） |
| 本单新增专项测试 | `node tools/tests/orch_verify_and_cache_test.ts` | **23 / 23 通过，0 失败** |
| 回归提效专项测试 | `node tools/tests/regress_efficiency_test.ts` | **33 / 33 通过，0 失败** |
| 预检 / 钩子 / 工单测试 | `node tools/tests/preflight_hooks_tickets_test.ts` | **205 / 205 通过，0 失败**（495s） |
| 编排器 V1 集成测试 | `node tools/tests/orchestrator_v1_test.ts` | **305 / 305 通过，0 失败**（301s） |
| 编排器 V1.1 集成测试 | `node tools/tests/orchestrator_v1_1_test.ts` | **242 / 242 通过，0 失败**（23.3s） |

### 2.2 全仓 `impact_scan.ts` 实测基准（2 核环境，8146 个可比 `.jn`/`.jni` 文件）

| 场景 | 实测总耗时 | 基准检查 | 当前检查 | 缓存命中 | JSON 逐字节一致性 |
| :--- | :---: | :---: | :---: | :--- | :---: |
| 双侧冷跑（基线参考，`--jobs 1`） | 181.0s | 178.0s | 177.4s | 基准 0/8146 | — |
| 基准命中 + 当前 1 核（旧方案基线，`--jobs 1`） | **122.4s** | 0.0s | 120.8s | 基准 8146/8146 | 基准文件 `out2.json` |
| 基准命中 + 当前 **2 核分片**（`--jobs 2`，同时落盘当前缓存） | **97.5s**（**-20.3%**） | 0.0s | 96.5s | 基准 8146/8146，当前 0/8146 | `out2 === out3` (`true`) |
| **双树缓存全命中**（模拟 `verify` 后仅改日志/交接单进 `PREFLIGHT`） | **0.9s**（**-99.3%**） | 0.0s | 0.0s | 基准 8146/8146，当前 8146/8146 | `out2 === out4` (`true`) |

---

## 3. 边界与交接说明

- **未做 / 留后续**：远程 Worker（规划中的 V3 `SshRunner`）目前尚未落地，当前 Verify RPC 针对本地 `LocalRunner` 绑定 `127.0.0.1`；未来引入 `SshRunner` 时可通过 SSH 反向端口转发沿用同一 HTTP + Bearer Token 协议。
- **准出状态**：返工自检通过，待独立复核。

---

## 4. 验收返工修复记录（对应报告 `2026-12-06_orch_verify_and_cache_acceptance.md` `c452c667`）

### 4.1 修复表

| 发现 | 根因类 | 同类路径全集 | 修法 | 修法性质 | 新增回归锁 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **R1**（阻断）：verify 期间 HEAD 变化或工作区变脏时，回归结果被记到未测提交上；同根 `close()` 不等在途 verify | 门禁结果与被测对象脱钩 | `gates.ts:runPreflightGate`（3 条通过出口与非 0 出口）、`state_machine.ts:doImplementing` verify 处理器、`verify_rpc.ts:startVerifyServer/close` | ① 抽单一定义 `listWorktreeDirty` 与 `checkWorktreeDrift`，`runPreflightGate` 严格以起始 `headBefore` 钉死 `regressCache.headCommit`，每步结束均验 `HEAD === headBefore && dirty === 0`，否则失败关闭、不返回任何缓存；② `verify_rpc.ts` 记录 `inFlight` 与 `closed`，`close()` 先置关闭拒收新请求（503）并等待在途 handler 结束后再返回；③ `state_machine.ts` 写回状态前先查 `req.isClosed()`（已关闭即丢弃不落盘）并双验 `headNow === headSha && dirtyNow.length === 0` | **根本**（门禁结果绑定被测提交与生命周期，唯一通道统一校验，无旁注表或特判） | `orch_verify_and_cache_test.ts` [5] `close()` 等待收尾 + [7b] P1a（HEAD 漂移）、P1b（脏改动）、P1c（端到端迟到 verify 不写状态且 PREFLIGHT 重跑） |
| **N1**：提示词未交代 `verify` 耗时与超时 | 提示词约束不完整 | `prompts.ts:promptImplementing` 第 4 步 | 明确写清 `verify` 约 5～10 分钟、须显式传 ≥ 15 分钟前台超时、不要后台化、返回前不要改动或提交工作区 | **根本**（在实施提示词唯一入口补齐口径） | `orch_verify_and_cache_test.ts` [8] 逐项断言 |
| **N2**：分片单测仅命中 1 个文件未走分片路径 | 单测过滤范围低于 32 分片门槛 | `orch_verify_and_cache_test.ts` [2] | 改用 `docs/tests/2026-11-14_s2_2_2_batch2_probes`（120 个可比文件 ≥ 32 门槛），显式覆盖 `--jobs 1`、双树冷跑、**基准命中 + 当前 2 核真分片**、双树全命中与 `--reverse` 字节级一致 | **根本**（补齐真实分片路径锁） | `orch_verify_and_cache_test.ts` [2] |
| **N3**：实施日志缺本单 `preflight` 实测 | 日志记录遗漏 | 本文件 §4.2 | 在返工提交态 `a41e9301` 实跑 `node tools/preflight.ts --task T-20261206-orch-verify-and-cache --base develop --skip-closure` 并回填全部实测数字 | **根本**（补齐提交态实测记录） | — |

### 4.2 返工后受影响测试与 `preflight` 实测（提交 `a41e9301`；按用户要求不重跑全量回归）

| 检查项 | 命令 | 实测结果 |
| :--- | :--- | :--- |
| TypeScript 类型检查 | `node compiler/node_modules/typescript/bin/tsc -p tools/tsconfig.json --noEmit` | 退出码 0（0 errors） |
| 专项测试（含 120 文件 2 核真分片、P1a/P1b/P1c、close 收尾、N1） | `node tools/tests/orch_verify_and_cache_test.ts` | **27 / 27 通过，0 失败** |
| 编排器 V1.1 测试（含提示词与状态机回归） | `node tools/tests/orchestrator_v1_1_test.ts` | **242 / 242 通过，0 失败**（23.9s） |
| 提交态预检（本单无独立交接单故用 `--skip-closure`） | `node tools/preflight.ts --task T-20261206-orch-verify-and-cache --base develop --skip-closure` | **退出码 0（30.7s）**：1 四大真值源 + `tools` tsc PASS（24.1s）、2 SKIP（`--skip-closure`）、3 洁净 PASS、4 临时措施 PASS、5 提交标记 PASS、6/7/9 SKIP、8 `patch_census` PASS（S=78 F=28 T=9 R=264 W=128 K=47 G=12，净增全 0） |

