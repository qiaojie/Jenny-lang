# T-20261126-g41-literal-natural-type · 决策单 Q5：返工上限 · Rework review 4 of G-41 at a02ba412. S3 is fixed and locked:

- **卡点类型：** REWORK_LIMIT（🔴 熔断）
- **状态：** 已拍板
- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5

## 1. 任务定位

- 批次：B-20261126-wave1-tail
- 任务：T-20261126-g41-literal-natural-type · Rework review 4 of G-41 at a02ba412. S3 is fixed and locked:
- 当前阶段：ACCEPTING（独立验收与对齐基准）
- 分支与最新提交：orch/T-20261126-g41-literal-natural-type @ 1111d831

## 2. 完整背景与具体现象

Task T-20261126-g41-literal-natural-type (G-41: literals with no type constraint fall back to i64 / f64; also closes D288 and D295) is on review round 4. Rework has used 4 rounds (fuzz-defect triage, F1/F2, Q3, Q4), past the default limit of 3. This round's fix (Q4 option A, commit 5da4e6c5) makes check.ts checkShellRules check every if/match branch against the merged type, even when the if/match has no expected type; catch recovery branches whose value is used are checked the same way. S3 is fixed: all seven H13 forms are rejected; withdrawing the fix turns 7 corpus cases red (E0313-N19–N24, E0345-N382) and lets H13 through again. Earlier fixes S1, S2, C1, F1 and F2 still hold, and the probes across all five dimensions pass. Gates: regress --full --with-cli 41/41, --catalog consistent, impact_scan 0 unexpected changes across 5817 files, new fuzz seed 311762012 with 0/0 defects. This task's soundness defect count is 0. One issue introduced by this task remains, a conservative false rejection called R1 (not a soundness issue).

## 3. 实测证据与影响面

R1 (probes docs/tests/2026-11-27_g41_literal_natural_type_acceptance_probes/H14_stmt_shell_discard/stmt_1–3.jn). These if/match forms are statements on their own, so their value is thrown away, and their branch tails are calls with different return types: `if c { fi() } else { fb() }` (i64 / bool), `match c { true -> { fi() } false -> { fb() } }`, and `match c { 0 -> { fi() } _ -> { fs() } }` (i64 / String). The task under review reports E0345 'branch types incompatible' for all three; last round's commit 0283d1a7 does the same; the baseline 827ffb44 reports nothing. next/00 §3.2 says a tail expression only matters in a value position, and the spec nowhere requires the branches of a statement-position if/match to share a type. The E0345 rule in core/01 §1.1 item 2 applies to if/match used as a value. R1 came from the Q3 rework (b13d56a8), which added a rule to checkShellRules: when an if/match has no expected type and its branches cannot be merged, report E0345. That rule does not exclude statement position, although the catch branch in the same function already distinguishes 'value used' from 'expression statement'. impact_scan found no affected file in library/, benchmarks/ or the corpus. Report: docs/tests/2026-11-27_g41_literal_natural_type_acceptance_rework4.md §6.

## 4. 备选方案详细对比

- **File R1 as a new D entry in the compiler ledger and close this task as accepted (G-41, D288 and D295 close; R1 goes to a follow-up task)**（选项 A）：Pros: this task's soundness problems are all fixed and locked, no repository file is affected, G-41/D288/D295 close at once, and the batch tail is unblocked; acceptance will allocate the ledger number, add the entry and record the closing status at close-out. Cons: develop will reject legal code the spec allows (statement-position if/match with different branch types) until the follow-up task lands; this narrows the confirmed scope, which needs your approval.
- **One more small round to fix only R1: exclude statement position from that rule in checkShellRules, matching the catch branch, then add H14 as positive corpus cases plus one negative case in a value position**（选项 B）：Pros: the fix is tiny (one condition plus about 4 corpus cases) and the task merges with no known problems. Cons: this is a 5th rework round followed by another review, so closing G-41/D288/D295 takes one more cycle.
- **Pause this task**（选项 C）：Pros: develop stays as it is. Cons: G-41/D288/D295 stay open and the batch tail stays blocked.

## 5. 操作指令与全文路径

- 决策单全文：docs/orchestrator/batches/B-20261126-wave1-tail/decisions/T-20261126-g41-literal-natural-type_Q5.md
- plan.md 索引：docs/orchestrator/batches/B-20261126-wave1-tail/plan.md §5
- 终端命令（可直接复制）：

    node tools/orchestrator.ts decide T-20261126-g41-literal-natural-type --choice A --note "简短说明"

## 拍板记录

- 选择：A（resume）
- 说明：全部健全性问题已清零，R1为0命中边缘误拒，登记台账后立即收口
- 拍板人：human，2026-11-27 17:07:51 +09:00
