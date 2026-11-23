# T-20261123-s2-3-1a-arena-gate-typing · 决策单 Q1：健全性红线 · 验收线报告健全性缺陷 3 个

- **卡点类型：** SOUNDNESS_REDLINE（🔴 熔断）
- **状态：** 已拍板
- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5

## 1. 任务定位

- 批次：B-20261122-s2-wave1
- 任务：T-20261123-s2-3-1a-arena-gate-typing · 验收线报告健全性缺陷 3 个
- 当前阶段：IMPLEMENTING（编码与自检）
- 分支与最新提交：orch/T-20261123-s2-3-1a-arena-gate-typing @ 7606ebd3

## 2. 完整背景与具体现象

验收线回执 metrics.soundness_defects = 3。红线零容忍：不自动返工，等用户裁定。

## 3. 实测证据与影响面

S2.3-1a 验收挂红：门禁全绿、大部分规则通过留出探针，但发现 2 个本单引入的健全性缺陷（arena 指针结构模式解构被接受、宿主字段上的域所有者 kill 漏报 E0202）、1 个既有同类缺陷（D242 已登记）、1 个 narrow_to 检查器崩溃和 2 处漏测。
验收对象提交：5bdee34f（相对 merge-base f7741b2f，改动 157 个文件）
- regress --full：通过 40/40
- regress --catalog：一致
- patch_census：| 合计 | 51 | 22 | 6 | 270 | 105（+2） | 35（-1） | 9 |
- impact_scan：可比文件 4248 个；预测清单之外的变化 0 处（预测来源：任务日志 impact-predict 代码块）
- 新种子 fuzz：种子 20280012，退出码 0，健全性缺陷 0（内存）/ 0（类型），R5b 不可达语句变多 0
- probes_script：无

## 4. 备选方案详细对比

- **A（推荐）：按建议处理后续跑**（选项 A）：编排器带着你的说明回到暂停前的阶段继续（保留会话与现场）。
- **B：终止本单**（选项 B）：任务置为终止，保留 worktree 与日志供排查；之后可 abort --cleanup 清理。
- **C：暂停，等你人工处理**（选项 C）：不改变任何内容，任务保持暂停；人工处理完用 retry 续跑。

## 5. 操作指令与全文路径

- 决策单全文：docs/orchestrator/batches/B-20261122-s2-wave1/decisions/T-20261123-s2-3-1a-arena-gate-typing_Q1.md
- plan.md 索引：docs/orchestrator/batches/B-20261122-s2-wave1/plan.md §5
- 终端命令（可直接复制）：

    node tools/orchestrator.ts decide T-20261123-s2-3-1a-arena-gate-typing --choice A --note "简短说明"

## 拍板记录

- 选择：A（resume）
- 说明：继续，做完再评估
- 拍板人：human，2026-11-23 16:27:59 +09:00
