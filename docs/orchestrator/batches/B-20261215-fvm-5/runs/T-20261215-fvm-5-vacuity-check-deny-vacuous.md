# T-20261215-fvm-5-vacuity-check-deny-vacuous 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261215-fvm-5-vacuity-check-deny-vacuous.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261215-fvm-5
- 工作分支：orch/T-20261215-fvm-5-vacuity-check-deny-vacuous；最新提交：22bfec2e
- 当前阶段：MERGED（已并入 develop）；返工 0 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 1h0m（Agent 54m46s + 测试 5m50s）；消耗：agy 1.41M · claude 12.32M ($6.71)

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
| 2026-12-15 19:09:30 +09:00 | ACCEPTING | MERGED | 独立验收通过（PASS_WITH_NOTES），已合入本地 develop（90c2fb0a，未推送） |

## 主控实测

- 自检分步耗时：preflight 2m54s · regress --only E8,E19,E37,E38,E43,E51,E52 1m3s · regress --catalog 0s；合计 3m57s
- verify：通过 @1c7edde1（第 1 次，237.6s；regress 7/7（--only E8,E19,E37,E38,E43,E51,E52））
- 预检分步耗时：preflight 6s · regress --only E8,E19,E37,E38,E43,E51,E52 39s · regress --catalog 0s；合计 45s
- regress_only：生效：定向回归 --only E8,E19,E37,E38,E43,E51,E52
- preflight：退出码 0；regress 7/7（--only E8,E19,E37,E38,E43,E51,E52）；catalog 一致
- formal：验收：未触及 formal/ 触发路径，跳过
- 验收事实分步耗时：导出待验树 0s · regress --only E8,E19,E37,E38,E43,E51,E52 40s · regress --catalog 0s · 导出基准树 0s · patch_census 0s · fuzz 26s；合计 1m7s
- regress --only：7/7（批次定向门禁 --only E8,E19,E37,E38,E43,E51,E52；改动 18 个文件均未触及回归影响路径，跳过其余前端套组与 E16x）
- patch_census：| 合计 | 108 | 45 | 7 | 214 | 173 | 39 | 13 |
- impact_scan：可比 6285 个，预测外 0 处
- fuzz：种子 1055767000，健全性缺陷 0/0

## 任务告知与需留意事项

- 已按用户决策 Q1（选 A）增量支持顶层 -> never 返回类型并在真实 Z3 套件跑通正反例，非顶层返回位三层失败关闭，全程未触碰 vir_lower.ts 与 call_graph.ts。
- RC5 发散豁免在循环出口不可达基础上叠加循环体起始可达（reach(bodyBlock)=sat）作为解释性收紧；无循环调用方直接调用 contracts 档已证毕 ensures false 被调方按 RC5 字面不豁免（已在 E52 锁定）。
- TCB 归因采用方案（a）机械依赖判定（检查 unverified_ensures assume 前后可达变量由 sat 变为 unsat），避免未阻断路径的 TCB 条目误挂归因。
- 零目标但带 ensures 的函数按需探测 Z3，缺少 Z3 时仅将该函数记为 vacuityStatus=inconclusive，不把报告升级为 solver_error 或退出码 2。
- 本单无需更新台账（docs/ledger 零改动），同会话空洞检测在 Int 与 BitVec 双档实测额外开销为 0–3 ms/函数。
- 新登记 D481（⚪ 能力缺口，merge-base 基线 1:1 复现，与本单根因无关）：jenny verify 对同包跨模块调用（成员导入 f() 和模块限定 mod.f()）一律报“找不到被调函数的模块索引记录”，调用方判为 unsupported。这与 MVP 设计“支持跨模块调用”的口径不符，std 进入 Phase 2 验证前需要排期修复。
- RC5 按设计字面执行：发散循环体内或循环前有不可达的早退 return 时，判为非豁免 FV_VACUOUS_NO_RETURN，--deny-vacuous 下退出 1。属于偏严的口径，std 门禁打开后这类写法需要删掉死分支。
- FV_VACUOUS_LOOP_BODY 对死分支里的循环也会提示（设计把 reach_loop_body 定义为“循环入口可达且 I∧cond 可满足”），文案可能误导，但不进阻断集。
- 某个循环的 RC5 子查询未决时，警告按非豁免发出（进阻断集），同时 vacuityStatus 记为 inconclusive，属于偏严的失败关闭口径。
- 任务日志里有两处措辞与代码不符：一处写 assume 新增了 tcbCallee 字段，代码里没有；一处写 trusted_stmt 保守归因，代码实际只对 unverified_ensures 做机械归因。不影响行为。

## 流程摩擦

- 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单 §2.1#3 第 2 点把循环体空洞查询的触发条件写得和上位 v2.1 组件 1D#2 / FVH-Q2 拍板行不一致（漏了“含后置/出口不变式”前提），实施方据此设计了无后置目标函数的入口可达守卫并列为确认项；验收线按交接单自带的“以上位已拍板正文为准”条款裁定后放行，没有停单。
