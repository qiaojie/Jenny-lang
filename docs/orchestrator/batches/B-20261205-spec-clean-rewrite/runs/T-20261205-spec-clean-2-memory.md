# T-20261205-spec-clean-2-memory 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261205-spec-clean-2-memory.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261205-spec-clean-rewrite
- 工作分支：orch/T-20261205-spec-clean-2-memory；最新提交：3ba6930c
- 当前阶段：MERGED（已并入 develop）；返工 1 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 1h43m（Agent 54m16s + 测试 49m20s）；消耗：agy 678.9k · claude 11.55M ($5.36)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-12-05 11:41:58 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-12-05 12:48:39 +09:00 | PENDING | PREPARE | 依赖已进入 develop，交接单就位 |
| 2026-12-05 12:48:41 +09:00 | PREPARE | IMPLEMENTING | 建好 orch/T-20261205-spec-clean-2-memory 与独立 worktree，本单不需要第 0 步 |
| 2026-12-05 13:17:46 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 b0d6233c |
| 2026-12-05 13:27:36 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261205-spec-clean-2-memory |
| 2026-12-05 13:52:02 +09:00 | ACCEPTING | IMPLEMENTING | 验收要求返工（第 1 轮，→ IMPLEMENTING）：验收线退回 |
| 2026-12-05 14:05:46 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 058162c9 |
| 2026-12-05 14:16:57 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261205-spec-clean-2-memory |
| 2026-12-05 14:32:55 +09:00 | ACCEPTING | MERGED | 独立验收通过（PASS_WITH_NOTES），已合入本地 develop（ace8b5cf，未推送） |

## 主控实测

- 预检分步耗时：preflight 1m54s · regress 9m11s · regress --catalog 0s；合计 11m4s
- preflight：退出码 0；regress 46/46；catalog 一致
- formal：验收：未触及 formal/ 触发路径，跳过
- 验收事实分步耗时：导出待验树 1s · E16x 交叉校验（--full --with-cli） 12m20s · regress --catalog 0s · 导出基准树 1s · impact_scan 1m43s；合计 14m5s
- regress --full --with-cli：46/46（42 项复用 PREFLIGHT 在 e53ba400 上的实测；E16x 本次实跑通过）
- impact_scan：可比 8112 个，预测外 0 处

## 任务告知与需留意事项

- R07 §6 Arena 卡片已同步对齐 2026-12-04 已验收合入的 P-38 Q13 现行口径（四表侧表含 active_slice_muts 及 arena(mut) []T.get_mut()? 返回一等 mut []T、退役原整段 E0325 禁令），修复源卷 core/05 §6 的滞后措辞，确保与 R06/R08/R09/next/04 一致。
- 并存期对尚未落盘的 R01–R05 与 R10–R13 统一按纯短代号文本引用（无悬空相对路径），待第 4 单全量 17 章齐备后视需统一核对链接形式。
- 基线既有冲突 G-56（全局 static 能否放常量）与 G-57（heap? T ?? default 空位特例编译器未实现）已由验收线登记；本轮仅还原 R06 §6.2 原义，R06 §1/§4.1 与 R07 §9 照承源卷的常量措辞保持不动待 G-56 裁定，G-57 留待 Spec-Clean-1 处理。
- 任务日志已逐条披露 R08 §5 拆清混写块时的 5 处源示例改写、R07 各卡片第 15 行增补的 7 处已登记诊断码、R07 §6 对齐 P-38 Q13 的四表侧表与一等 mut []T 口径，以及并存期未落盘章纯短代号引用形式。
- G-56 仍开放（基线既有）：全局 static 能否放常量，core/00、core/05 与 next/02 §5.2 及编译器说法不一；R06 §6.2 已与编译器一致，但 R06 §1/§4.1、R07 §9 仍是旧“常量”措辞，同一章前后不一致，须在第 4 单切流前裁定。
- G-57 仍开放（基线既有）：heap? T ?? default 的空位特例编译器没有实现，Spec-Clean-1 誊写 R02 §6 前须先裁定。
- G-05 只在状态列追加了 Spec-Clean-2 阶段已验收记录，整条仍待 Spec-Clean-1 拆清 core/04:348、第 4 单纳入 ZERO_DEBT_VOLUMES 后关闭。
- 门禁覆盖面：spec_audit 的 D1 在第 4 单适配前不识别 Rxx §y 新短代号，--zero-debt 也不查反例诊断是否来自声称的规则，后续誊写单的验收仍需人工或脚本补核。

## 流程摩擦

- 【流程摩擦·agy-code·编码与自检】交接单 §4.3 要求对 preflight.ts 传 --base origin/develop，但编排模式仅合入本地 develop 而不推送远端，origin/develop 停留在第 1 单合入前，实操中改按提示词口径使用 --base develop 完成本单净差异预检。
