# T-20261126-g41-literal-natural-type · 决策单 Q4：健全性红线 · Rework review 3 of G-41 at merge commit 0283d1a7: S1, S2 and

- **卡点类型：** SOUNDNESS_REDLINE（🔴 熔断）
- **状态：** 已拍板
- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5

## 1. 任务定位

- 批次：B-20261126-wave1-tail
- 任务：T-20261126-g41-literal-natural-type · Rework review 3 of G-41 at merge commit 0283d1a7: S1, S2 and
- 当前阶段：IMPLEMENTING（编码与自检）
- 分支与最新提交：orch/T-20261126-g41-literal-natural-type @ 78d1fc96

## 2. 完整背景与具体现象

Task T-20261126-g41-literal-natural-type (G-41: literals with no type constraint fall back to i64 / f64; also closes D288 and D295) is on review round 3; the default limit is 3 rework rounds in total. After your Q3 ruling (option A) the implementer added origin tracking to the literal fallback merge: each element is tagged as an untyped int literal, an untyped float literal, or a value with a declared type (FlexMask, compat.ts joinFlexFallbackTy, synth.ts resolveExprTypeFlex). They also made if/match merges and container literals report E0345 when the merge fails (check.ts checkShellRules / checkLitContainer). Results: last round's S1 (an int literal branch accepted as bool in a comparison), S2 (a typed i64 inside a tuple silently merged into f64) and C1 (mixed literal arrays crashing the checker) are all fixed. Probes H10, H11 and H12 are all rejected as expected. Withdrawing one layer of the S2 defense still leaves the second layer blocking it. Gates: regress --full --with-cli 41/41, --catalog consistent, impact_scan 0 unexpected changes, new fuzz seed 311762011 with 0/0 defects. But my new probes found S3, a type-soundness defect introduced by this task that the gates do not catch. It has the same root cause as S1: when an if/match has a deferred literal branch, that branch is not fully re-checked against the merged type. Under acceptance SOP §5 item 4 (a review round that still finds soundness defects must stop) and iron rule 5 (the same class of problem recurring), you need to rule.

## 3. 实测证据与影响面

S3 (probes docs/tests/2026-11-27_g41_literal_natural_type_acceptance_probes/H13_shell_container_arm/, one function per file). When one branch of an if/match is a typed tuple or array, the other is a literal tuple or array, and the result is used for a field access (.p0/.p1) or an index ([0]), the literal branch's elements are not checked against the merged type, so all of these pass with zero diagnostics. (1) t: (i64, bool), `(if c { t } else { (1, 2) }).p1` returned as bool: running it, the reference runtime reports illtyped, 'int cannot be typed as bool'. (2) t: (i64, i64), `(if c { t } else { (2.5, 2) }).p0` returned as i64: at runtime the assertion `r > 2 && r < 3` on that i64 passes, i.e. it holds 2.5. (3) a: [2]u8, `(if c { a } else { [300, 2] })[0]`: the runtime faults with INTEGER_OVERFLOW '300 exceeds u8' instead of a compile-time E0313. The match version, the swapped-branch version, the `[2.5, 2]` array version and `(if c { t } else { (300, 2) }).p0 == 1` with t: (u8, u8) also pass with zero diagnostics. The baseline 827ffb44 rejects all seven (E0313/E0345). Last round's commit 4cca4d69 already accepted the `(2.5, 2)` and `[2.5, 2]` versions, so the problem was there before this round. The same if/match is correctly rejected with E0313 once it has an expected type: a type annotation, a return type of (i64, i64), or a comparison with t. This violates core/01 §1.1 item 2 (branch merging), item ③ (literals take the other side's type; out of range is E0313) and §1.4 items 3–4 (literal compatibility; a float literal can only be a float type). Suggested fix: once an if/match has a merged type, check every branch against that type with the normal checkRules, wherever the expression sits, and let the existing E0313/E0345 logic recurse into tuple and array elements; turn H13 into paired negative corpus cases. Report: docs/tests/2026-11-27_g41_literal_natural_type_acceptance_rework3.md §6.

## 4. 备选方案详细对比

- **One more targeted round with a fixed fix direction (recommended): once an if/match has a merged type, check every branch against it with checkRules wherever the expression sits, and lock the 7 H13 forms as paired negative corpus cases**（选项 A）：Pros: the root cause is clear and limited to one step, re-checking if/match branches; the fix reuses the existing E0313/E0345 checks instead of adding another hand-written kind check, which also covers S1-type cases; the origin-aware merge, F1/F2 and all five probe dimensions are already in order, so this round should close G-41, D288 and D295. Cons: this goes past the default limit of 3 rework rounds, so you must authorize it explicitly; if acceptance still finds a variant of the same root cause, it will have to go back to step 0.
- **Return to step 0: put 'who re-checks if/match branches and when' into the design card, have acceptance check it, then implement**（选项 B）：Pros: settles the root cause at the design level and answers iron rule 5 on the same class recurring for two rounds. Cons: adds a full step-0 round, so G-41, D288 and D295 close later and the tail of this batch keeps waiting; the existing origin-aware merge does not need a redesign, so most of the round would be overhead.
- **Pause this task**（选项 C）：Pros: develop stays unaffected, since the task branch has not been merged. Cons: G-41, D288 and D295 stay open; the batch tail and later work that depends on literal type inference stays blocked.

## 5. 操作指令与全文路径

- 决策单全文：docs/orchestrator/batches/B-20261126-wave1-tail/decisions/T-20261126-g41-literal-natural-type_Q4.md
- plan.md 索引：docs/orchestrator/batches/B-20261126-wave1-tail/plan.md §5
- 终端命令（可直接复制）：

    node tools/orchestrator.ts decide T-20261126-g41-literal-natural-type --choice A --note "简短说明"

## 拍板记录

- 选择：A（resume）
- 说明：（无）
- 拍板人：human，2026-11-27 16:29:15 +09:00
