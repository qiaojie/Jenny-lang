# T-20261204-p38-2-jrt-oracle-and-formal 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261204-p38-2-jrt-oracle-and-formal.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261204-p38-mut-slice
- 工作分支：orch/T-20261204-p38-2-jrt-oracle-and-formal；最新提交：75d84b23
- 当前阶段：IMPLEMENTING（编码与自检）；返工 0 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 22m22s（Agent 22m22s + 测试 0s）；消耗：agy 681.5k · claude 4.02M ($2.63)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-12-04 09:19:05 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-12-04 13:18:03 +09:00 | PENDING | PREPARE | 依赖已进入 develop，交接单就位 |
| 2026-12-04 13:18:03 +09:00 | PREPARE | STEP0_IMPL | 建好 orch/T-20261204-p38-2-jrt-oracle-and-formal 与独立 worktree，先做第 0 步 |
| 2026-12-04 13:35:10 +09:00 | STEP0_IMPL | STEP0_REVIEW | 第 0 步已提交 99474c07 并推送 |
| 2026-12-04 13:40:31 +09:00 | STEP0_REVIEW | IMPLEMENTING | 第 0 步核对 PASS_WITH_NOTES，补充追加进交接单，直接进编码 |

## 主控实测

（暂无）

## 流程摩擦

- 【流程摩擦·agy-code·第 0 步：写设计卡】交接单 docs/handoff/T-20261204-p38-2-jrt-oracle-and-formal.md 多处引用不存在的 docs/ledger/formal_lags.md，仓库实际路径为 docs/ledger/formal.md（含 FM2），本步已按实际路径对账并记录。
- 【流程摩擦·agy-code·第 0 步：写设计卡】交接单 §4 #2 要求实施方跑 regress.ts --full --with-cli，与 docs/rules/implementation_sop.md §5 禁止将实施方门禁提升到 --full/--with-cli（本单未改动例外项）冲突，已在请验收线确认项 #4 提请核对线明确实施阶段实跑档位。
- 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单 §4 #2 要求实施方跑 regress --full --with-cli，与 implementation_sop.md §5“交接单不得把实施方门禁提升到 --full / --with-cli”冲突；按 SOP 更具体条文裁断，实施线只跑全量 regress 和 --catalog（不带 --full），--full 归验收线，--with-cli 归合入前。
- 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单仍引用已退役的 checkFaultLeaks 开关和不存在的 docs/ledger/formal_lags.md，交接单模板或起草自查没有核对引用的符号和路径是否存在；本轮在 step0_notes 里给了替代口径。
