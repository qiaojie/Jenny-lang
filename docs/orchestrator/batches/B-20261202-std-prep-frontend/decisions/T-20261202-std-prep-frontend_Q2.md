# T-20261202-std-prep-frontend · 决策单 Q2：运行异常 · 验收线写入越界（续接 1 次后仍未修正）

- **卡点类型：** RUNTIME_ERROR（🔴 熔断）
- **状态：** 已拍板
- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5

## 1. 任务定位

- 批次：B-20261202-std-prep-frontend
- 任务：T-20261202-std-prep-frontend · 验收线写入越界（续接 1 次后仍未修正）
- 当前阶段：ACCEPTING（独立验收与对齐基准）
- 分支与最新提交：orch/T-20261202-std-prep-frontend @ a2966c01

## 2. 完整背景与具体现象

验收线在 orch/T-20261202-std-prep-frontend-acc 上的提交未通过收单检查（与 pre-commit 钩子同一份规则 accept_rules.ts）。已续接验收会话 1 次要求追加修正提交，仍不合规。任务分支未推进；orch/T-20261202-std-prep-frontend-acc 与验收 worktree /home/ubuntu/workspace/.worktrees/jenny/orch-T-20261202-std-prep-frontend-acc 原样保留作证据。

## 3. 实测证据与影响面

本轮验收前已合并解冲突，但验收报告缺少“## 合并解冲突清单”章节，请补记各冲突文件的取舍依据

验收线可写范围：
- docs/tests/**：验收报告与留出探针，可新建、修改、删除
- 本单交接单 docs/handoff/T-20261202-std-prep-frontend.md：只许在末尾追加（验收结论 / 复核结论），不得改动或删除前文
- docs/handoff/T-<日期>-<名称>.md（新建）：可新建后续交接单；不得修改或删除其他既有交接单
- docs/ledger/*.md（不含 README.md）：只许追加：卡片式台账可更新总览表短状态、在详情卡片“- **状态轨迹**：”末尾追加子项，或同时新增总览行与详情卡片；表格台账只许状态列末尾追加或新增行；不得改写、删除既有内容，不得删除台账文件
- docs/design/specs/proposal/*.md：只许改提案卷首“> **状态”行与提案总表 README.md 里该提案一行；不得新建或删除提案文档

## 4. 备选方案详细对比

- **A（推荐）：人工在 orch/T-20261202-std-prep-frontend-acc 上追加修正提交后 retry**（选项 A）：在验收 worktree 里追加修正提交（不改写历史），retry 后直接重新收单，不再重跑验收。
- **B：终止本单**（选项 B）：任务置为终止，acc 分支保留。

## 5. 操作指令与全文路径

- 决策单全文：docs/orchestrator/batches/B-20261202-std-prep-frontend/decisions/T-20261202-std-prep-frontend_Q2.md
- plan.md 索引：docs/orchestrator/batches/B-20261202-std-prep-frontend/plan.md §5
- 终端命令（可直接复制）：

    node tools/orchestrator.ts decide T-20261202-std-prep-frontend --choice A --note "简短说明"

## 拍板记录

- 选择：retry（resume）
- 说明：人工 retry
- 拍板人：human，2026-12-02 22:59:26 +09:00
