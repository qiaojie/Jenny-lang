# 任务日志：T-20261206-orch-verify-and-cache

> **任务**：编排实施期 Verify RPC（`node tools/orchestrator.ts verify`）、`impact_scan.ts` 双树缓存与 2 核分片、以及 `formal_check` / `impact_scan` 中性合入缓存保活
> **短计划**：[`docs/plan/2026-12-06_orch_verify_and_cache_plan.md`](../../plan/2026-12-06_orch_verify_and_cache_plan.md)
> **分支与提交**：`T-20261206-orch-verify-and-cache`（基线 `develop` `6120b428`；计划 `e4f819c4`、实现 `597d96ce`）
> **状态**：🔎 自检通过，待独立验收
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
- **准出状态**：自检全部通过，工作区待用户决定是否本地提交及后续独立验收。
