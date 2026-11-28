# T-20261128-s2-4-3-gc-jrt-runtime 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261128-s2-4-3-gc-jrt-runtime.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261128-s2-4-3-gc-jrt-runtime
- 工作分支：orch/T-20261128-s2-4-3-gc-jrt-runtime；最新提交：35c512ca
- 当前阶段：ACCEPTING（独立验收与对齐基准）；返工 0 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 1h13m（Agent 1h10m + 测试 3m12s）；消耗：agy 1.35M · claude 3.62M ($2.59)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-11-28 20:56:52 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-11-28 20:56:54 +09:00 | PENDING | PREPARE | 依赖已进入 origin/develop，交接单就位 |
| 2026-11-28 20:56:55 +09:00 | PREPARE | STEP0_IMPL | 建好 orch/T-20261128-s2-4-3-gc-jrt-runtime 与独立 worktree，先做第 0 步 |
| 2026-11-28 21:08:33 +09:00 | STEP0_IMPL | STEP0_REVIEW | 第 0 步已提交 5b403fda 并推送 |
| 2026-11-28 21:13:16 +09:00 | STEP0_REVIEW | IMPLEMENTING | 第 0 步核对 PASS_WITH_NOTES，补充追加进交接单，直接进编码 |
| 2026-11-28 22:07:43 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 88430498 |
| 2026-11-28 22:10:57 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261128-s2-4-3-gc-jrt-runtime |

## 主控实测

- preflight：退出码 0；regress 42/42；catalog 一致
- formal：preflight 第 9 项：未触及 formal/ 触发路径，跳过

## 任务告知与需留意事项

- 已退役临时措施 T15（删 verify/gc/gc_runtime_guard.ts 与 gen.ts TEMP(T15)，gen.ts K 回落 -1），并经 ledger_seq.ts 新登记两条过渡窗口临时措施：T16（KA/KB 隐式守卫窗口，归 S2.5 退役）与 T17（域结束残余强环归 fail 窗口，归 S2.7 退役）。
- 35 号语料 A16-N1 原写 keep.push(n) 在 S2.4-1 Q2 后触发 E0211，参照 A11-P1 先例迁写为 keep.push(n.clone()) 后静态零诊断并在注入 gcRcMax=8 下实测触发 REFCOUNT_OVERFLOW（rc === 8）。
- 纳入两项 SOP §4.3 连带根本修复：① jrt.ts ownArg 对 storage === "shared" 具名位置按值 copy（补 String 单测与端到端回归，零泄漏零双释）；② jrt.ts Vec.push/reserveVec/insertVec 重分配按 old.cells.length 计步（tick(cost)），根治 A16-N1 无限 push 循环在 ref_exec 中 O(N^2) 挂死问题。
- 24 条 S2.4-1 exec: skip 语料中 22 条已转真跑通过（18 条直跑 + 4 条含泛型辅助函数的 E0106-P23/E0515-P42/E0515-P43/E0515-P45 标 exec: driver 且非泛型入口真跑通过）；剩余 2 条非 gc 阻塞（E0106-P20 受 D274 阻塞、E0215-P3 归 M6 async）保留 skip 并刷新理由。
- 本单未在 fuzz.ts 中新增 gc 算子（仅以批次新种子 103122000 回归既有模糊测试 0/0 缺陷）；§8.4 免视图 for 脱糖覆盖全部线性容器（Vec/[N]T/String UTF-8），关联容器 HashMap 待 v0.3 标准库落地时沿同入口接入；与 S2.4-2 并行合入仅在 compiler.md 与 regression_catalog.md 存在常规文档合并点。
