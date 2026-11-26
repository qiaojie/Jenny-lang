# T-20261126-paired-sig-closeout · 决策单 Q2：运行异常 · 预演合并冲突

- **卡点类型：** RUNTIME_ERROR（🔴 熔断）
- **状态：** 待拍板
- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5

## 1. 任务定位

- 批次：B-20261126-paired-sig-closeout
- 任务：T-20261126-paired-sig-closeout · 预演合并冲突
- 当前阶段：MERGE_GATE（合并预演）
- 分支与最新提交：orch/T-20261126-paired-sig-closeout @ 7518ad32

## 2. 完整背景与具体现象

orch/T-20261126-paired-sig-closeout 与最新 origin/develop 预演 --no-ff 合并时冲突，涉及：compiler/tests/spec_corpus/E0345/E0345-N350.jn、compiler/tests/spec_corpus/E0345/E0345-N351.jn、docs/ledger/compiler.md。已在临时副本里放弃，真实 develop 与 orch/T-20261126-paired-sig-closeout 都没有被改动。

## 3. 实测证据与影响面

预演合并冲突（3 个文件）
Auto-merging compiler/tests/spec_corpus/E0345/E0345-N350.jn
CONFLICT (add/add): Merge conflict in compiler/tests/spec_corpus/E0345/E0345-N350.jn
Auto-merging compiler/tests/spec_corpus/E0345/E0345-N351.jn
CONFLICT (add/add): Merge conflict in compiler/tests/spec_corpus/E0345/E0345-N351.jn
Auto-merging docs/ledger/compiler.md
CONFLICT (content): Merge conflict in docs/ledger/compiler.md
Automatic merge failed; fix conflicts and then commit the result.

## 4. 备选方案详细对比

- **A（推荐）：人工处理后 retry**（选项 A）：你在 /home/ubuntu/workspace/.worktrees/jenny/orch-T-20261126-paired-sig-closeout 里合并最新基准并解冲突、提交后，retry 重新预演；注意独立验收是在合并前的提交上做的，冲突较大时再决定是否重验。
- **B：终止本单**（选项 B）：任务置为终止，现场保留。

## 5. 操作指令与全文路径

- 决策单全文：docs/orchestrator/batches/B-20261126-paired-sig-closeout/decisions/T-20261126-paired-sig-closeout_Q2.md
- plan.md 索引：docs/orchestrator/batches/B-20261126-paired-sig-closeout/plan.md §5
- 终端命令（可直接复制）：

    node tools/orchestrator.ts decide T-20261126-paired-sig-closeout --choice A --note "简短说明"

## 拍板记录

（待拍板）
