# T-20261128-s2-4-1-gc-gate-static · 决策单 Q3：返工上限 · 第 2 轮验收仍要求返工，未满足自动续返工条件

- **卡点类型：** REWORK_LIMIT（🔴 熔断）
- **状态：** 已拍板
- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5

## 1. 任务定位

- 批次：B-20261128-s2-4-1-gc-gate-static
- 任务：T-20261128-s2-4-1-gc-gate-static · 第 2 轮验收仍要求返工，未满足自动续返工条件
- 当前阶段：IMPLEMENTING（编码与自检）
- 分支与最新提交：orch/T-20261128-s2-4-1-gc-gate-static @ 1f4c7fa8

## 2. 完整背景与具体现象

已返工 1 轮（基础自动额度 1 轮，返工总上限 3 轮）；第 2 轮验收仍要求返工：主控实测事实不达标。未自动续返工的原因：验收线回执没有给出可否自动续返工的判断（rework_assessment）。

## 3. 实测证据与影响面

impact_scan 出现预测清单之外的变化 1 处：[otherChange] docs/design/archive/v0.2-acceptance-probes/2026-11-28_next00_matrix_sync_acceptance_probes/l10_generic_alias_inst.jn

## 4. 备选方案详细对比

- **A（推荐）：按建议处理后续跑**（选项 A）：编排器带着你的说明回到暂停前的阶段继续（保留会话与现场）。
- **B：终止本单**（选项 B）：任务置为终止，保留 worktree 与日志供排查；之后可 abort --cleanup 清理。
- **C：暂停，等你人工处理**（选项 C）：不改变任何内容，任务保持暂停；人工处理完用 retry 续跑。

## 5. 操作指令与全文路径

- 决策单全文：docs/orchestrator/batches/B-20261128-s2-4-1-gc-gate-static/decisions/T-20261128-s2-4-1-gc-gate-static_Q3.md
- plan.md 索引：docs/orchestrator/batches/B-20261128-s2-4-1-gc-gate-static/plan.md §5
- 终端命令（可直接复制）：

    node tools/orchestrator.ts decide T-20261128-s2-4-1-gc-gate-static --choice A --note "简短说明"

## 拍板记录

- 选择：A（resume）
- 说明：确认 l10_generic_alias_inst.jn为并行单新合入探针，且 handle_tree_only 去除与 E0305 叠报的冗余 E0335 符合预期；请仅将其补入 impact-predict 的    expected_other_change 并在任务日志补记该行去叠报说明后重过 preflight 进入复核
- 拍板人：human，2026-11-28 18:12:55 +09:00
