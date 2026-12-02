# T-20261202-s2-8-2-next05-closeout 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261202-s2-8-2-next05-closeout.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261202-s2-8-prep
- 工作分支：orch/T-20261202-s2-8-2-next05-closeout；最新提交：211227ac
- 当前阶段：ACCEPTING（独立验收与对齐基准）；返工 0 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 39m39s（Agent 31m12s + 测试 8m27s）；消耗：agy 532.8k · claude 2.48M ($1.71)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-12-03 01:57:38 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-12-03 03:31:09 +09:00 | PENDING | PREPARE | 依赖已进入 develop，交接单就位 |
| 2026-12-03 03:31:10 +09:00 | PREPARE | STEP0_IMPL | 建好 orch/T-20261202-s2-8-2-next05-closeout 与独立 worktree，先做第 0 步 |
| 2026-12-03 03:39:49 +09:00 | STEP0_IMPL | STEP0_REVIEW | 第 0 步已提交 17c1c09b 并推送 |
| 2026-12-03 03:42:39 +09:00 | STEP0_REVIEW | IMPLEMENTING | 第 0 步核对 PASS_WITH_NOTES，补充追加进交接单，直接进编码 |
| 2026-12-03 04:02:34 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 00dd08e7 |
| 2026-12-03 04:11:06 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261202-s2-8-2-next05-closeout |

## 主控实测

- 预检分步耗时：preflight 2m8s · regress 6m19s · regress --catalog 0s；合计 8m27s
- preflight：退出码 0；regress 45/45；catalog 一致
- formal：preflight 第 9 项：未触及 formal/ 触发路径，跳过

## 任务告知与需留意事项

- 交接单与计划文档将 E0348 全名误写为未登记名 E0348_INVALID_LVALUE 且漏写 `?`，已按 next/08 真值源与核对补充 #1 统一落地为 E0348_TYPE_NOT_PROVABLE 与 `.name()?` 形态，并在 spec_gap_ledger.md G-50 格注明拍板原文差异。
- 本单严守“不改编译器语义检查代码”边界，未改动 call_sig.ts:960/971 仍含“规范未规定其余写法的诊断码”的报错文案，已按核对补充 #4 在 spec_gap_ledger.md G-50 格登记残留项与退役时机（下次触碰 call_sig.ts 时改为引用 core/02 §3.5）。
- 按核对补充 #3 与全量语料实测评估，未将 E0335 纳入 corpus.ts MEMORY_CODES（纳入会造成 30 条既有静态语料误判 suspectedFalseReject），改由 s2_8_bypass_tests.ts 4 组默认/严格双模式用例覆盖 E0335 运行期后果。
- 按核对补充 #5 实测发现 Arena 指针经 `.get()?` 作位置调用前缀（p.get()?.f = v）在现行编译器报 E0324，与 core/02 §3.5 写明的 E0106 不一致，已通过 ledger_seq.ts 取号新登记 spec_gap_ledger.md G-53 交用户裁定，本单不解决。

## 流程摩擦

- 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单 §1 与“用户已定”第 2 条（来源是 s2_8_promotion_plan.md §4 Q2 拍板文本）点名要写“E0348_INVALID_LVALUE”，但 next/08 登记表没有这个名字，按铁律 2 也写不进规范。只读核对时按验收 SOP §6.1 的“交接单错漏裁断”放行，改用登记表里的现名；问题出在计划起草阶段：选项文本没有对照注册表核对全名，用户就按错的名字拍了板。
