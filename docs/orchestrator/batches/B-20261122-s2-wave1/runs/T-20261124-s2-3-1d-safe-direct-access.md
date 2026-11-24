# T-20261124-s2-3-1d-safe-direct-access 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261124-s2-3-1d-safe-direct-access.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261122-s2-wave1
- 工作分支：orch/T-20261124-s2-3-1d-safe-direct-access；最新提交：2e1c4904
- 当前阶段：IMPLEMENTING（编码与自检）；返工 0 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 29m37s（Agent 29m37s + 测试 0s）；消耗：agy 869.9k · claude 6.50M ($3.84)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-11-25 01:54:25 +09:00 | PENDING | PREPARE | 依赖已进入 origin/develop，交接单就位 |
| 2026-11-25 01:54:25 +09:00 | PREPARE | STEP0_IMPL | 建好 orch/T-20261124-s2-3-1d-safe-direct-access 与独立 worktree，先做第 0 步 |
| 2026-11-25 02:11:43 +09:00 | STEP0_IMPL | STEP0_REVIEW | 第 0 步已提交 ca386cab 并推送 |
| 2026-11-25 02:17:44 +09:00 | STEP0_REVIEW | BLOCKED_HUMAN | Agent 上报 NEED_HUMAN（SPEC_RULING）；决策单 docs/orchestrator/batches/B-20261122-s2-wave1/decisions/T-20261124-s2-3-1d-safe-direct-access_Q1.md |
| 2026-11-25 02:29:49 +09:00 | BLOCKED_HUMAN | STEP0_IMPL | 决策 Q1：选 A，续跑（→ STEP0_IMPL）；以 next/08 为准：实参个数不符报 E0346、类型不符报 E0345，两者均附 (*p).m(...) 提示；P-35 §5 N18 与附录 B Q13 加注记更正，并按第 0 步核对的返工清单与补充重写第 0 步 |
| 2026-11-25 02:35:34 +09:00 | STEP0_IMPL | STEP0_REVIEW | 第 0 步已提交 0c2cda55 并推送 |
| 2026-11-25 02:36:23 +09:00 | STEP0_REVIEW | IMPLEMENTING | 第 0 步核对 PASS_WITH_NOTES，补充追加进交接单，直接进编码 |

## 主控实测

（暂无）

## 预期外情况

- 【流程摩擦·agy-code·第 0 步：写设计卡】交接单完成标准要求实施方跑完 regress --full 全绿，但实施规范第五节明确禁止交接单把实施门禁提升到 --full（无新增模块级可变状态等例外），已在任务日志流程摩擦一节登记，后续实施期按实施规范分档跑 regress 与 --catalog，留 --full 给验收线。
- 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单完成标准要求实施方达到“regress --full 全绿”，但 implementation_sop.md L196-199 与 §5 G4 规定实施方只跑全量 regress 加 --catalog，--full 由验收线跑。实施方已在日志“流程摩擦”中如实上报，本线核实属实，建议修订交接单模板。
- 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】acceptance_sop.md §6.1 要求第 0 步发现的范围外既有问题“登记台账”，但本阶段是只读导出副本、禁止写任何文件，无法登记 h09_spin_not_hijacked 的 TyCoverageError。本线改为写入 unexpected_notes，并在返工条目里要求实施方登记。
- 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单要求第 0 步给出 1b 遗留“逐文件清单”，但没有规定检索口径（只查“无品牌/不带品牌”，还是查所有“品牌”字样；后者另外命中 E0105-N17～N21、E0339-N172 等迁移提示语料）。实施方清单与实测不符，本线把精确清单写进返工条目，建议交接单今后直接给出检索命令。
- 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】检索工具限制：只读核对禁止用 Bash 跑 grep，git grep 等价物只能用 Grep 工具。实施方声称“实测 git grep 清点”，本线无法在无 .git 的副本上复现同一命令，只能用 Grep 重查，结果不一致。
- 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单完成标准要求实施方跑 regress --full，与 implementation_sop.md §5 / L196-199 规定的“实施方只跑全量 regress 加 --catalog，--full 留给验收线”冲突。实施方已在日志里如实报出，本线核实属实，按 SOP 执行，建议改交接单模板。
- 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】acceptance_sop.md §6.2 要求验收结论落盘到验收报告并追加进交接单，但本阶段是只读导出副本、禁止写文件，本线只能把核对结论、补充点和流程摩擦写进 JSON 回执，由编排器回写。
