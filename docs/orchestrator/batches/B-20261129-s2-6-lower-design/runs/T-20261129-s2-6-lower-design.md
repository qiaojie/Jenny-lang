# T-20261129-s2-6-lower-design 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261129-s2-6-lower-design.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261129-s2-6-lower-design
- 工作分支：orch/T-20261129-s2-6-lower-design；最新提交：a89473c1
- 当前阶段：MERGED（已并入 develop）；返工 2 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 1h32m（Agent 49m9s + 测试 43m3s）；消耗：agy 1.04M · claude 8.73M ($4.91)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-11-30 21:10:01 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-11-30 21:10:04 +09:00 | PENDING | PREPARE | 依赖已进入 origin/develop，交接单就位 |
| 2026-11-30 21:10:05 +09:00 | PREPARE | IMPLEMENTING | 建好 orch/T-20261129-s2-6-lower-design 与独立 worktree，本单不需要第 0 步 |
| 2026-11-30 21:28:16 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 5b18c357 |
| 2026-11-30 21:34:15 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261129-s2-6-lower-design |
| 2026-11-30 22:05:59 +09:00 | ACCEPTING | IMPLEMENTING | 验收要求返工（第 1 轮）：验收线退回 |
| 2026-11-30 22:17:07 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 0aaceffb |
| 2026-11-30 22:22:46 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261129-s2-6-lower-design |
| 2026-11-30 22:25:17 +09:00 | ACCEPTING | BLOCKED_HUMAN | 返工熔断（验收线判定不宜自动续返工（doc_fix）：R7 与上轮 R2 同根因（审计真值）；决策单 docs/orchestrator/batches/B-20261129-s2-6-lower-design/decisions/T-20261129-s2-6-lower-design_Q1.md |
| 2026-11-30 22:44:23 +09:00 | BLOCKED_HUMAN | IMPLEMENTING | 决策 Q1：选 A，续跑（→ IMPLEMENTING）；按建议处理 |
| 2026-11-30 22:54:48 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 0f3af6cd |
| 2026-11-30 23:00:22 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261129-s2-6-lower-design |
| 2026-11-30 23:02:14 +09:00 | ACCEPTING | READY_TO_MERGE | 独立验收通过（PASS_WITH_NOTES），终态已推送 orch/T-20261129-s2-6-lower-design |
| 2026-11-30 23:36:00 +09:00 | READY_TO_MERGE | MERGED | status 核对已合入 origin/develop，已自动清理 worktree 与锁 |

## 主控实测

- 预检分步耗时：preflight 5s · regress 5m22s · regress --catalog 0s；合计 5m28s
- preflight：退出码 0；regress 42/42；catalog 一致
- formal：preflight 第 9 项：未触及 formal/ 触发路径，跳过
- 验收事实分步耗时：导出待验树 1s · E16x 交叉校验（--full --with-cli） 26m7s · regress --catalog 0s · 导出基准树 1s；合计 26m9s
- regress --full --with-cli：42/42（42 项复用 PREFLIGHT 同一棵树 e3fa1995 的实测；E16x 本次实跑通过）

## 任务告知与需留意事项

- next/03 §6.4 将白集合置 DEAD 写在清扫第 6 步，而 runtime/04 §3.2 写在清扫第 1 阶段与弱项失效同批，不影响 S2.6（不执行清扫），建议 S2.7 或 B3 开工前核对统一。
- S2.6-1 将 verify/type_names.ts 下沉至 sema/type_names.ts 时须同步改 compiler/src/state_reset.ts，按 SOP §5 该单实施期 G4 须跑 regress --full --with-cli。
- 按 next/03 §8.6 #1 将活跃 KA 隐式守卫（GcGuardV）显式纳入影子帧根槽与 jrt 独立真值遍历，避免别名覆写窗口内安全点漏根。
- TEMP(T17) 在 S2.6 期间原样保留，待 S2.7 落地后备追踪与域结束第 2～7 步后退役。
- next/03 §6.4（第 6 步）与 runtime/04 §3.2（第 1 阶段）关于清扫置 DEAD 时机的措辞差异不影响 S2.6，建议在 S2.7 或 B3 前核对统一。
- S2.6-1 将 verify/type_names.ts 迁至 sema/type_names.ts 触及 state_reset.ts，按 SOP §5 实施期 G4 须跑 regress --full --with-cli，起草 S2.6-1 交接单时需注明。
- S2.6-2b 单独合入时 RuntimeOptions.gcAuditMode 默认先设 off（单测与 E18 24 向量显式启用）以保既有回归全绿；S2.6-3 接通 gen.ts 与 corpus.ts/ref_exec.ts/fuzz.ts 的 GC_AUDIT_* auditDefects 硬失败分类的同时，将默认值（含 jenny run CLI）统一翻转为 normal。
- TEMP(T17) 在 S2.6 原样保留不动，待 S2.7 退役；历史一次性脚本 compiler/tools/decl_split_manifest.ts 不在 S2.6-1 修改范围内。
- S2.6-2b 包含 runtime/jrt.ts 析构路径语义层重构（exit/tend 先析构再移出、dropValue alreadyTracked + inFlightOwners + finally 移出标记、dropDetachedCells），触及 E18、E20～E24 全量执行路径与 fuzz，本单默认先设 gcAuditMode 为 off；S2.6-3 接通 gen.ts 与 corpus.ts/ref_exec.ts/fuzz.ts 的 GC_AUDIT_* auditDefects 硬失败分类的同时，将默认值（含 jenny run CLI）统一翻转为 normal。
- S2.6 各实施单要等用户确认拆单方案（S2.6-1 → 2a ∥ 2b → 3）后再起草，本单验收通过不等于已批准拆单。
- S2.6-2b 是 jrt 析构路径的语义重构（exit / tend 改为先析构再移出、dropValue 全分支的移出标记移到 finally），会影响 E18、E20～E24 与 fuzz，起草交接单时应要求 G4 跑全量回归和新种子 fuzz。
- 设计卡机制 2 有一处标签笔误：:6177 实际是 consumeMatchHost，:3514-3515 是 discard，jrt.ts 里没有 dropVal 函数；不影响方案，起草 S2.6-2b 时更正。
- next/03 §6.4 与 runtime/04 §3.2 对置 DEAD 时机的措辞差异仍待 S2.7 开工前核对。

## 流程摩擦

- 【流程摩擦·claude-acceptance·独立验收与对齐基准】交接单“验收线评审要点”要求报告名为 docs/tests/<日期>_s2_6_lower_design_review.md，编排提示词指定 docs/tests/2026-11-30_s2_6_lower_design_acceptance.md，两者不一致；按编排提示词命名，并在报告中注明。
