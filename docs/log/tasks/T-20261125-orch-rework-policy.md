# T-20261125-orch-rework-policy：返工计数修复、熔断文案对齐与验收线判定自动续返工

- **Agent：** `claude-code`
- **状态：** 🔎 自检通过，待独立验收
- **来源：** 用户 2026-11-25 复盘 `T-20261125-s2-3-2a-arena-jrt-runtime` 的 Q3 熔断（[交接单](../../handoff/T-20261125-s2-3-2a-arena-jrt-runtime.md)），要求修返工计数与熔断文案，并改为“先由 Agent 判断能否自动返工，尽量减少人工决策”
- **分支和起点：** `develop`（起点 `45565179`），主工作区；实现提交 `648b4485`
- **性质：** 根本解决（计数按挂起阶段判定；返工放行规则集中在纯函数 `decideAutoRework` 一处）；无临时补丁，无需更新 R15 台账

## 问题

1. **返工计数多记一轮。** `applyDecision` 在拍板续跑回 `IMPLEMENTING` 时，只要历史里出现过 `ACCEPTING` 就 `reworkCount++`。2a 单在返工轮内由实施线上抛 `NEED_HUMAN`（Q2，挂起于 `IMPLEMENTING`），拍板续跑仍是同一轮，却被记成第 2 轮；第 2 次验收退回时就按“已返工 2 轮”熔断。
2. **熔断文案与实际不符。** 标题“验收第 `reworkCount+1` 轮仍不通过，自动返工上限 1 轮”、背景“已自动返工 N 轮……按设计第 2 轮不通过强制红色熔断”，受第 1 条影响变成“第 3 轮 / 已自动返工 2 轮”，且“第 2 轮”是硬编码，与 `max_auto_rework` 配置脱节。
3. **返工上限一刀切。** 基础额度 1 轮用完后，任何退回都熔断交用户，包括 2a 第 2 次这种“实现正确、只缺测试锁和一处文档改坏”的情况。

## 做了什么

- `types.ts`：`BatchDefaults.max_rework_rounds`（默认 3，校验不得小于 `max_auto_rework`）；回执新增 `rework_assessment{auto_rework_ok, kind, same_root_cause, reason}`（JSON Schema 与 `normalizeReceipt` 校验）；`REWORK_KINDS` / `AUTO_REWORK_KINDS`；`BlockInfo.raisedIn`。
- `state_machine.ts`：
  - `block()` 记录挂起时阶段 `raisedIn`；`applyDecision` 只在挂起于 `ACCEPTING` 时推进 `reworkCount`（旧缓存无 `raisedIn` 时按最近一次进入 `BLOCKED_HUMAN` 的迁移回推）。
  - 新增纯函数 `decideAutoRework`：基础额度内自动；复核轮有本单健全性缺陷 → 不自动；达总上限 → 不自动；否则需验收线判定 `auto_rework_ok`、非同根因、`kind ∈ {test_gap, doc_fix, local_fix}`。
  - `handleRework` 改用该函数；熔断标题写“第 N 轮验收仍要求返工，未满足自动续返工条件”，背景写“已返工 M 轮（基础自动额度 X 轮，返工总上限 Y 轮）”和具体原因；凭验收线判定续返工时问题台账与迁移说明留痕。
  - 主控 fuzz 复核轮熔断背景“已自动返工”改“已返工”。
- `prompts.ts`：回执字段说明加 `rework_assessment`；验收提示词写明各 `kind` 口径、判 `true` 的条件、照实判断不放宽，以及复核轮更宜收尾时走 `NEED_HUMAN(REWORK_LIMIT)`。
- `docs/rules/acceptance_sop.md` §4 第 4 条、`docs/design/tools/agent_orchestrator_design.md`（§4.1、§4.2、§4.3、§6.2、修改日志）同步。

**不变的部分：** 复核轮仍有本单健全性缺陷一律 🔴 `SOUNDNESS_REDLINE`；同根因复发熔断（铁律 5）；主控 fuzz 复核轮熔断；预检重试上限与第 0 步退回上限不变。

## 验证（实测）

- 先红：`orchestrator_v1_test.ts` 新增第 6b 组 12 条断言，修前 12 条全红（含“拍板续跑 reworkCount 不推进（修前误记为 2）”“标题不再出现第 3 轮”）。
- 修后：
  - `cd tools && npm run typecheck`：0 错误；
  - `node tools/tests/orchestrator_v1_test.ts`：158 / 158 通过；
  - `node tools/tests/orchestrator_v1_1_test.ts`：125 / 125 通过；
  - `node tools/tests/preflight_hooks_tickets_test.ts`：106 / 106 通过。
- 撤回变异（scratchpad 下 `git archive` 副本 + 覆盖本次改动，测完删除）：

| 刀 | 撤回点 | 结果 |
| :-: | :-- | :-- |
| M1 | `applyDecision` 恢复“历史出现过 ACCEPTING 即推进” | 红 2 条（计数、熔断标题） |
| M2 | `decideAutoRework` 忽略 `rework_assessment` | 红 5 条 |
| M3 | 忽略 `same_root_cause` | 红 1 条 |
| M4 | 忽略 `kind` 白名单 | 红 1 条 |
| M5 | 去掉总上限 | 红 1 条 |
| M6 | 去掉复核轮健全性红线判断 | 红 1 条 |

## 需留意事项（告知）

- 正在运行的 `B-20261125-s2-3-2-arena-jrt` 守护进程（Q3 选 A 后由 `decide --fg` 启动）加载的是旧代码，状态缓存里 2a 的 `reworkCount` 已是 3（按新口径应为 2）。新代码下 3 = 默认总上限，2a 下一次验收若再退回会直接熔断；如需按新口径续跑，在守护进程停止后把该缓存的 `reworkCount` 改回 2。
- 历史决策单 `…2a…_Q3.md` 的文案按旧逻辑生成，作为证据保留不改。

## 流程摩擦

- 无。
