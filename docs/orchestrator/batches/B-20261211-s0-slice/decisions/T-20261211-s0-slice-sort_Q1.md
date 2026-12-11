# T-20261211-s0-slice-sort · 决策单 Q1：运行异常 · claude 调用超时（3600 秒（含宽限 30m 无操作））

- **卡点类型：** RUNTIME_ERROR（🔴 熔断）
- **状态：** 已拍板
- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5

## 1. 任务定位

- 批次：B-20261211-s0-slice
- 任务：T-20261211-s0-slice-sort · claude 调用超时（3600 秒（含宽限 30m 无操作））
- 当前阶段：ACCEPTING（独立验收与对齐基准）
- 分支与最新提交：orch/T-20261211-s0-slice-sort @ e243a8e5

## 2. 完整背景与具体现象

阶段 ACCEPTING 里 claude 超过 3600 秒（含宽限 30m 无操作）仍未返回，已终止子进程。worktree、原始日志与会话都已保留，没有重来。

## 3. 实测证据与影响面

日志：/home/ubuntu/workspace/jenny/.orchestrator/logs/B-20261211-s0-slice/T-20261211-s0-slice-sort/2026-12-11T09-05-00-002Z_ACCEPTING_claude.stdout.log；sessionId：6e4b74d0-d5c0-4a51-8dde-416b7eccc98b；超时可按单放宽（TaskSpec.override.impl_timeout_sec / timeout_grace_sec）。

## 4. 备选方案详细对比

- **A（推荐）：用原 sessionId 续跑（retry）**（选项 A）：不丢上下文，从保留的现场继续；如体量确实大，先放宽该任务的 impl_timeout_sec。
- **B：人工接管该 worktree 后再 retry**（选项 B）：你先 cd 进 worktree 看现场；处理完 retry 续跑。
- **C：终止本单**（选项 C）：任务置为终止，现场保留。

## 5. 操作指令与全文路径

- 决策单全文：docs/orchestrator/batches/B-20261211-s0-slice/decisions/T-20261211-s0-slice-sort_Q1.md
- plan.md 索引：docs/orchestrator/batches/B-20261211-s0-slice/plan.md §5
- 终端命令（可直接复制）：

    node tools/orchestrator.ts decide T-20261211-s0-slice-sort --choice A --note "简短说明"

## 拍板记录

- 选择：A（resume）
- 说明：上轮超时是变异 M3 死循环在 2 亿步规模预算下空转约 50 分钟（见 D459），不是验收体量问题。run_mutations.py 已改为 300s 超时记 timeout；M1–M11 结果已在 /tmp/acc_sort_gen/mut.log 和本会话上下文里（M3 超时即判被杀），不要重跑变异和 2 亿步规模探针，直接收尾：写验收报告、提交、出回执。
- 拍板人：human，2026-12-11 19:48:48 +09:00
