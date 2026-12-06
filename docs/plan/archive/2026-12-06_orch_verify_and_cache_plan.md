# 编排实施期 Verify RPC、impact_scan 双树缓存分片与中性合入保活短计划

> **任务 ID**：`T-20261206-orch-verify-and-cache`
> **状态**：🔎 自检通过，待独立验收（2026-12-06，用户已拍板确认口径：1. `verify` 默认跳过 Check #2 三件套闭环；2. 三项优化合并实施）
> **基线**：`develop` `6120b428`

## 1. 目标与不做

**目标：**
1. **`node tools/orchestrator.ts verify`（主控进程内嵌临时 Verify RPC）**：
   - `doImplementing` 启动实施 Agent 前在主控进程内启一个仅绑定 `127.0.0.1` 的临时 HTTP 服务，生成每会话随机 256-bit Bearer Token，经 `JENNY_ORCH_VERIFY_URL` 与 `JENNY_ORCH_VERIFY_TOKEN` 注入 Agent 环境变量（会话结束 `finally` 关停）。
   - 实施 Agent 提交代码 commit `C1` 后可运行 `node tools/orchestrator.ts verify`（支持 `--full-preflight` 显式不跳过 Check #2）：由主控校验工作区干净、抢 `withHeavyGateLock`、执行 `runPreflightGate`（默认 `--skip-closure` 跳过 Check #2 三件套闭环），失败时原地返回实测尾部供 Agent 当场修复重跑，通过时直接把 `regressCache` / `formal` / `impact` 入账 `TaskRunState` 并返回实测摘要。
   - Agent 据实测数据写任务日志与交接单提交 `C2`（仅中性文档）后，`PREFLIGHT` 自动复用 `C1` 的 47 项 `regress`、`formal_check` 与双树缓存的 `impact_scan`，数秒完成闭环与格式核对后直入 `ACCEPTING`。
2. **`compiler/tools/impact_scan.ts` 双树缓存 + 2 核分片**：
   - 新增 `--cur-cache <dir> --cur-key <key>` 与 `--jobs <N>`（默认 `Math.max(1, Math.min(2, availableParallelism()))`）；基准/当前缓存目录保留上限升至 24 并按命中刷新 mtime（LRU）。
   - 当一侧全命中（常见：基准缓存命中）且另一侧待检文件 `>= 32` 时，按轮转分片起 `jobs` 个子进程并发检查，输出与单进程严格一致。
   - 共享叶子模块 [`tools/lib/neutral_paths.ts`](../../../tools/lib/neutral_paths.ts) 统一 `isRegressNeutralPath`、`isImpactNeutralPath` 与 `impactTreeKey(root, rev)`（`git ls-tree -r -z` 过滤中性文档后取 SHA-256），使 `C1 → C2` 纯日志/交接单提交与纯文档基准合入都保持 `impactTreeKey` 不变、`impact_scan` 双树全命中。
3. **`formalCacheUsable` 与 `impact` 缓存放宽中性合入失效**：
   - `formalCacheUsable(wt, headCommit, tip)` 改为按两棵树净 diff 全属 `isImpactNeutralPath` 判定（允许线性中性文档提交及仅带入中性文档的合并提交；触及任意代码/规范/台账/formal/`.jn`/`.jni`/`.toml` 或 git 出错均失败关闭）。
   - `computeAcceptanceFacts` 的 `impact` 缓存复用放宽为：`mergeBase` 相等或两基准间全中性、且 `headCommit..tip` 全中性且未改本单任务日志 `docs/log/tasks/<id>.md`（防 `impact-predict` 变动绕过）。
   - `runPreflightGate` 支持 `skipClosure` 与 `previousFormal` 复用（传 `--skip-formal` 并在返回中保活 `formal`）。

**不做：**
- 不改动任何语言规范、编译器语义与 `compiler/src/` 检查逻辑；
- 不削弱任何独立验收检查、`UNEXPECTED_IMPACT`（exit 2）人工门禁或硬红线判定；
- 不新增任何第三方依赖。

## 2. 改动文件清单

| 文件 | 改动 |
| :--- | :--- |
| `tools/lib/neutral_paths.ts`（新建） | 单一真值源：`isRegressNeutralPath`、`isImpactNeutralPath`、`impactTreeKey` |
| `compiler/tools/impact_scan.ts` | 新增 `--cur-cache` / `--cur-key` / `--jobs`；2 核轮转分片；LRU 24 份缓存 |
| `tools/preflight.ts` | 新增 `--skip-closure` / `--skip-formal`；`impactCacheArgs` 双树缓存键；复用 `tools/lib/neutral_paths.ts` |
| `tools/orchestrator/gates.ts` | 复用 `neutral_paths.ts`；放宽 `formalCacheUsable` 与 `impactCacheUsable`；`runPreflightGate` 支持 `skipClosure` / `previousFormal` 与实测摘要回传 |
| `tools/orchestrator/verify_rpc.ts`（新建） | 主控临时 HTTP Verify RPC 服务端（Bearer 校验、防并发、无短超时）与薄客户端 |
| `tools/orchestrator/state_machine.ts` | `doImplementing` 挂接 Verify RPC（注入 env、统计 `testMs`、写入状态缓存）；`doPreflight` 透传 `previousFormal` |
| `tools/orchestrator.ts` | 新增 `verify [--full-preflight]` 子命令 |
| `tools/orchestrator/prompts.ts` | `promptImplementing` 第 4 步引导实施线先用 `node tools/orchestrator.ts verify` 自检入账 |
| `docs/design/tools/agent_orchestrator_design.md` | 同步 `IMPLEMENTING` Verify RPC、`impact_scan` 双树缓存与中性保活口径 |
| `tools/tests/orch_verify_and_cache_test.ts`（新建） | 专项单测与端到端测试（先写跑红再实现） |

## 3. 验收与验证命令

- `node tools/tests/orch_verify_and_cache_test.ts`（新增专项红→绿验证）
- `node compiler/node_modules/typescript/bin/tsc -p tools/tsconfig.json --noEmit`
- `node tools/tests/preflight_hooks_tickets_test.ts`
- `node tools/tests/regress_efficiency_test.ts`
- `node tools/tests/orchestrator_v1_test.ts`
- `node tools/tests/orchestrator_v1_1_test.ts`
- `impact_scan.ts` 真实双树分片 + 双树缓存实测耗时与单进程结果零差异核对
