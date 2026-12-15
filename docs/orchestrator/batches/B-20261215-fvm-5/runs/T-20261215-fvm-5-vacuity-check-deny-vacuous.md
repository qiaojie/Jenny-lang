# T-20261215-fvm-5-vacuity-check-deny-vacuous 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261215-fvm-5-vacuity-check-deny-vacuous.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261215-fvm-5
- 工作分支：orch/T-20261215-fvm-5-vacuity-check-deny-vacuous；最新提交：ccc7f431
- 当前阶段：ACCEPTING（独立验收与对齐基准）；返工 0 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 43m17s（Agent 38m34s + 测试 4m43s）；消耗：agy 1.41M · claude 2.08M ($2.09)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-12-15 18:06:26 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-12-15 18:06:28 +09:00 | PENDING | PREPARE | 依赖已进入 develop，交接单就位 |
| 2026-12-15 18:06:28 +09:00 | PREPARE | STEP0_IMPL | 建好 orch/T-20261215-fvm-5-vacuity-check-deny-vacuous 与独立 worktree，先做第 0 步 |
| 2026-12-15 18:18:53 +09:00 | STEP0_IMPL | BLOCKED_HUMAN | Agent 上报 NEED_HUMAN（SCOPE_CHANGE）；决策单 docs/orchestrator/batches/B-20261215-fvm-5/decisions/T-20261215-fvm-5-vacuity-check-deny-vacuous_Q1.md |
| 2026-12-15 18:20:55 +09:00 | BLOCKED_HUMAN | STEP0_IMPL | 决策 Q1：选 A，续跑（→ STEP0_IMPL）；按推荐 |
| 2026-12-15 18:24:04 +09:00 | STEP0_IMPL | STEP0_REVIEW | 第 0 步已提交 4f74abe5 并推送 |
| 2026-12-15 18:29:31 +09:00 | STEP0_REVIEW | IMPLEMENTING | 第 0 步核对 PASS_WITH_NOTES，补充追加进交接单，直接进编码 |
| 2026-12-15 18:51:14 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 5ddb7d6a |
| 2026-12-15 18:52:04 +09:00 | PREFLIGHT | ACCEPTING | preflight 与定向回归（--only E8,E19,E37,E38,E43,E51,E52）全绿，已推送 orch/T-20261215-fvm-5-vacuity-check-deny-vacuous |

## 主控实测

- 自检分步耗时：preflight 2m54s · regress --only E8,E19,E37,E38,E43,E51,E52 1m3s · regress --catalog 0s；合计 3m57s
- verify：通过 @1c7edde1（第 1 次，237.6s；regress 7/7（--only E8,E19,E37,E38,E43,E51,E52））
- 预检分步耗时：preflight 6s · regress --only E8,E19,E37,E38,E43,E51,E52 39s · regress --catalog 0s；合计 45s
- regress_only：生效：定向回归 --only E8,E19,E37,E38,E43,E51,E52
- preflight：退出码 0；regress 7/7（--only E8,E19,E37,E38,E43,E51,E52）；catalog 一致
- formal：preflight 第 9 项：未触及 formal/ 触发路径，跳过

## 任务告知与需留意事项

- 已按用户决策 Q1（选 A）增量支持顶层 -> never 返回类型并在真实 Z3 套件跑通正反例，非顶层返回位三层失败关闭，全程未触碰 vir_lower.ts 与 call_graph.ts。
- RC5 发散豁免在循环出口不可达基础上叠加循环体起始可达（reach(bodyBlock)=sat）作为解释性收紧；无循环调用方直接调用 contracts 档已证毕 ensures false 被调方按 RC5 字面不豁免（已在 E52 锁定）。
- TCB 归因采用方案（a）机械依赖判定（检查 unverified_ensures assume 前后可达变量由 sat 变为 unsat），避免未阻断路径的 TCB 条目误挂归因。
- 零目标但带 ensures 的函数按需探测 Z3，缺少 Z3 时仅将该函数记为 vacuityStatus=inconclusive，不把报告升级为 solver_error 或退出码 2。
- 本单无需更新台账（docs/ledger 零改动），同会话空洞检测在 Int 与 BitVec 双档实测额外开销为 0–3 ms/函数。

## 流程摩擦

- 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单 §2.1#3 第 2 点把循环体空洞查询的触发条件写得和上位 v2.1 组件 1D#2 / FVH-Q2 拍板行不一致（漏了“含后置/出口不变式”前提），实施方据此设计了无后置目标函数的入口可达守卫并列为确认项；验收线按交接单自带的“以上位已拍板正文为准”条款裁定后放行，没有停单。
