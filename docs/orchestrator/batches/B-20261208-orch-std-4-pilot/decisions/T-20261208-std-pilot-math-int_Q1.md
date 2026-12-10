# T-20261208-std-pilot-math-int · 决策单 Q1：运行异常 · std_factory 编码闭环失败（FAILED_BLIND_TEST）

- **卡点类型：** RUNTIME_ERROR（🔴 熔断）
- **状态：** 已拍板
- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5

## 1. 任务定位

- 批次：B-20261208-orch-std-4-pilot
- 任务：T-20261208-std-pilot-math-int · std_factory 编码闭环失败（FAILED_BLIND_TEST）
- 当前阶段：IMPLEMENTING（编码与自检）
- 分支与最新提交：orch/T-20261208-std-pilot-math-int @ 2ac877de

## 2. 完整背景与具体现象

编码器 `primary-claude-haiku-low` 在目标模块 `library/std/math/int` 上返回 `FAILED_BLIND_TEST`（编译自愈 1 轮，揭盲自愈 1 轮）。

## 3. 实测证据与影响面

黑盒验收测试未通过（共 19 项，通过 15 项，失败 4 项）：
断言 #2（被测函数 checked_abs_i64）：fail
断言 #15（被测函数 <模块入口>）：illtyped
断言 #17（被测函数 <模块入口>）：illtyped
断言 #19（被测函数 <模块入口>）：illtyped

## 4. 备选方案详细对比

- **A（推荐）：按建议处理后续跑**（选项 A）：编排器带着你的说明回到暂停前的阶段继续（保留会话与现场）。
- **B：终止本单**（选项 B）：任务置为终止，保留 worktree 与日志供排查；之后可 abort --cleanup 清理。
- **C：暂停，等你人工处理**（选项 C）：不改变任何内容，任务保持暂停；人工处理完用 retry 续跑。

## 5. 操作指令与全文路径

- 决策单全文：docs/orchestrator/batches/B-20261208-orch-std-4-pilot/decisions/T-20261208-std-pilot-math-int_Q1.md
- plan.md 索引：docs/orchestrator/batches/B-20261208-orch-std-4-pilot/plan.md §5
- 终端命令（可直接复制）：

    node tools/orchestrator.ts decide T-20261208-std-pilot-math-int --choice A --note "简短说明"

## 拍板记录

- 选择：A（resume）
- 说明：基线已修复 jrt 标量 BITS 为 u32 与蓝图单行断言 => null 缺陷（c6348346）并同步合入本分支，请重新执行打包编码环。
- 拍板人：human，2026-12-08 21:43:26 +09:00
