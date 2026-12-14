# T-20261202-slice-c-solver-design · 决策单 Q2：返工上限 · 第 2 轮验收仍要求返工，未满足自动续返工条件

- **卡点类型：** REWORK_LIMIT（🔴 熔断）
- **状态：** 已拍板
- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5

## 1. 任务定位

- 批次：B-20261202-slice-c-solver-design
- 任务：T-20261202-slice-c-solver-design · 第 2 轮验收仍要求返工，未满足自动续返工条件
- 当前阶段：IMPLEMENTING（编码与自检）
- 分支与最新提交：orch/T-20261202-slice-c-solver-design @ 6923c722

## 2. 完整背景与具体现象

已返工 1 轮（基础自动额度 1 轮，返工总上限 3 轮）；第 2 轮验收仍要求返工：验收线退回。未自动续返工的原因：验收线判定不宜自动续返工（doc_fix）：两轮问题都出在设计卡对“null 与数值字面量合流”的建模上（第 1 版写成 E0312，第 2 版写成一律 E0345），属同一根因复发；按铁律 5 不宜自动续返工，交用户知情后再退回。。

## 3. 实测证据与影响面

按复核报告 §3.1 的口径重写 §3.1.3 合一表中 Free(?null) 与 Free(?int)/Free(?float) 相交的格子：兄弟字面量的自然型不约束 null，合流结果为“可空的待定数值”，由外部约束决定结果（非可空数值约束在 null 叶子报 E0345；可空去向或 ?? 消费时得 T? 并接受；无外部约束时 null 叶子报 E0312）；同步修改 §3.1.4、§3.2 的 Phase 2a/2b/2c 时序、FC-4、§3.5 的 E0312/E0345 行与撤回刀 M1-3
在卡中逐格手推 docs/design/archive/v0.2-acceptance-probes/2026-12-02_slice_c_solver_design_acceptance_probes/rework/r01～r10 与首轮 s01～s04，写明结果，须与 HEAD 实测一致（r01～r03、r09、r10 接受；r04～r06 各 E0312×2；r07、r08 各 E0345×1）
从 C-2 白名单与“封闭清单”删掉 S-4“重复 E0345 2→1 收敛”，明确 s04 保持 2 条 E0345；如坚持收敛，就写进“## 待用户裁定项”，附受影响程序数量（用 impact_scan 或 solver_diff 原型统计）
修正 C-2 白名单第 3 项探针名为 d348_shell_cast_recv.jn；修正 C-3 白名单第 4 项 D318 的描述（类型集形参上的用户 impl 关联函数 T.mk(...)）；同步改卡首定位铁律中关于 S-4 的措辞
任务日志补记本轮复核发现与修改

## 4. 备选方案详细对比

- **A（推荐）：按建议处理后续跑**（选项 A）：编排器带着你的说明回到暂停前的阶段继续（保留会话与现场）。
- **B：终止本单**（选项 B）：任务置为终止，保留 worktree 与日志供排查；之后可 abort --cleanup 清理。
- **C：暂停，等你人工处理**（选项 C）：不改变任何内容，任务保持暂停；人工处理完用 retry 续跑。

## 5. 操作指令与全文路径

- 决策单全文：docs/orchestrator/batches/B-20261202-slice-c-solver-design/decisions/T-20261202-slice-c-solver-design_Q2.md
- plan.md 索引：docs/orchestrator/batches/B-20261202-slice-c-solver-design/plan.md §5
- 终端命令（可直接复制）：

    node tools/orchestrator.ts decide T-20261202-slice-c-solver-design --choice A --note "简短说明"

## 拍板记录

- 选择：A（resume）
- 说明：按复核报告修好 ?null 与数值字面量合流规则并手推 r01-r10/s01-s04；删掉 S-4 保持现行 2 条 E0345，不扩大范围
- 拍板人：human，2026-12-02 18:05:16 +09:00
