# T-20261126-g41-literal-natural-type · 决策单 Q3：健全性红线 · Rework review 2 of G-41 at 4cca4d69: F1 and F2 are fixed, al

- **卡点类型：** SOUNDNESS_REDLINE（🔴 熔断）
- **状态：** 已拍板
- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5

## 1. 任务定位

- 批次：B-20261126-wave1-tail
- 任务：T-20261126-g41-literal-natural-type · Rework review 2 of G-41 at 4cca4d69: F1 and F2 are fixed, al
- 当前阶段：IMPLEMENTING（编码与自检）
- 分支与最新提交：orch/T-20261126-g41-literal-natural-type @ 3fea16cc

## 2. 完整背景与具体现象

Task T-20261126-g41-literal-natural-type (G-41: literals with no type constraint fall back to i64 / f64; also closes D288 and D295) is on review round 2 after its rework. Last round's F1 (int/float literal mixes typed differently depending on order) and F2 (generic-argument ordering pass had no test) are both fixed: all 12 order-swapped pairs in probe H06 behave the same, new corpus cases E0312-P10/P11/P12 and E0339-N191 lock them, and withdrawing each fix turns them red. Gates: regress --full --with-cli 41/41, --catalog consistent, impact_scan 0 unexpected changes, new fuzz seed 311762010 with 0 memory and 0 type defects. My new blind probes still found two type-soundness defects introduced by this task, plus one checker crash. Acceptance SOP §5 item 4 says a review round that still finds soundness defects must stop (no automatic rework), and S2 was introduced by last round's F1 fix, which iron rule 5 ('stop when one fix breaks another') also covers, so you need to rule.

## 3. 实测证据与影响面

S1 (type soundness; present since round 1, missed by last round's acceptance): when an if-expression with literal arms of different kinds is a comparison operand, the checker does not check the arm kinds. Accepted with zero diagnostics: `(if c { 1 } else { true }) == true`, the same with the arms swapped, `b == (if c { 1 } else { true })`, `(if c { 1 } else { "s" }) == "s"` and `(if c { 2 } else { false }) != false`. The baseline ec2eff7e reports E0345 for all of them. The same if-expression as an initializer, an argument or a return value still gets E0345. At runtime JavaScript loose equality treats 1 == true as true, so `assert(!a3(true))` fails. This violates core/01 §1.1 item 2 (branches with no common widening type → E0345) and §1.4 item 3 (a bool literal is compatible only with bool). Probes: H10_shell_arm_family/s1a–s1e.jn. S2 (type soundness; introduced by this round's F1 fix, commit 02d8fdfa): the new compat.ts joinLitFallbackTy merges i64 with f64 into f64 based only on the type names, so it cannot tell an integer literal's default i64 from a typed i64 value. With x: i64, `[(x, 1), (2.5, 2)][0].p0` and `(if c { (x, 1) } else { (2.5, 2) }).p0` are accepted as f64 with zero diagnostics. Last round's commit 77716d88 reported E0348; the baseline reports E0313. The scalar forms `[x, 2.5][0]` and `if c { x } else { 2.5 }` still get E0345. At runtime t9(9007199254740993) silently returns 9007199254740992.0, which violates core/01 §1's rule that conversions which can lose precision must be explicit. Probes: H11_tuple_i64_to_f64/s2a–s2c.jn. C1 (checker crash, fails closed; present since round 1): `[1, true] == [1, true]` and `[(1, 2.5), (true, 1)] == [(1, 2.5), (true, 1)]` make check throw the internal error 'coverage invariant does not hold' (TyCoverageError). The baseline reports E0345 / E0313. This is the same kind of comparison crash as D295, which this task closes. Probes: H12_mixed_family_array_crash/c1a–c1b.jn. D304 and D305 (Q2) still reproduce, remain open, and do not count against this task. Report: docs/tests/2026-11-27_g41_literal_natural_type_acceptance_rework2.md, §5 and §6.

## 4. 备选方案详细对比

- **Send it back to the implementer for one more round to fix S1, S2 and C1 together (recommended)**（选项 A）：Pros: fixes all three directly. S2: apply the i64+f64→f64 merge only to tuple or array elements that are literals in the source; elements with a declared type use only lossless widening. S1: when filling in a deferred literal arm of an if-expression, check that the literal's kind is compatible with the merged type, as the existing synthShell path already does. C1: when the fallback merge fails, the comparison path must report E0345/E0312. Turn H10–H12 into paired negative corpus cases. The task can then be accepted and G-41/D288/D295 closed. Cons: this is the third implementation round, and the fallback merge has already broken once after being patched; the implementer must write a one-page structural note (inputs to the merge, how origin is decided, who reports the error on failure) in the task log first, and acceptance will check against it.
- **Return to step 0: redesign the literal fallback merge and the merge-failure handling in the design card, have acceptance check it, then implement**（选项 B）：Pros: deals with iron rule 5 at the root by putting 'origin-aware merge' and 'who reports the error when the fallback fails' into the design card, so the same problem area does not keep needing patches. Cons: adds a full step-0 round, so G-41, D288 and D295 close later, and with them the tail of this batch.
- **Pause this task and decide later**（选项 C）：Pros: develop stays unaffected, since the task branch has not been merged. Cons: G-41, D288 and D295 stay open; the batch tail and later tasks that depend on literal type inference stay blocked.

## 5. 操作指令与全文路径

- 决策单全文：docs/orchestrator/batches/B-20261126-wave1-tail/decisions/T-20261126-g41-literal-natural-type_Q3.md
- plan.md 索引：docs/orchestrator/batches/B-20261126-wave1-tail/plan.md §5
- 终端命令（可直接复制）：

    node tools/orchestrator.ts decide T-20261126-g41-literal-natural-type --choice A --note "简短说明"

## 拍板记录

- 选择：A（resume）
- 说明：（无）
- 拍板人：human，2026-11-27 13:24:20 +09:00
