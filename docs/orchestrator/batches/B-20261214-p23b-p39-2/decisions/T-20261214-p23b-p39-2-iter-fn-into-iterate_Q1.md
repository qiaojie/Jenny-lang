# T-20261214-p23b-p39-2-iter-fn-into-iterate · 决策单 Q1：返工上限 · Rework round 2 re-review: F4 is root-fixed and its withdrawa

- **卡点类型：** REWORK_LIMIT（🔴 熔断）
- **状态：** 已拍板
- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5

## 1. 任务定位

- 批次：B-20261214-p23b-p39-2
- 任务：T-20261214-p23b-p39-2-iter-fn-into-iterate · Rework round 2 re-review: F4 is root-fixed and its withdrawa
- 当前阶段：IMPLEMENTING（编码与自检）
- 分支与最新提交：orch/T-20261214-p23b-p39-2-iter-fn-into-iterate @ 09eed3f1

## 2. 完整背景与具体现象

Task T-20261214-p23b-p39-2-iter-fn-into-iterate (P-23b v1.2 user iter fn / yield plus P39-2 into_iterate) has been through 2 rework rounds; the default cap is 3. Round 1 fixed F1 (jrt single-yield direct-inline path did not switch iterExpandStack), F2 (all_fns drivers did not exclude iter fn) and F3 (test lock). Round 2 fixed F4 (C99 cross-module hoisted body written to the wrong TU). In this round-2 re-review, F4 passed, but new holdout probes found F5: in compiler/src/backend/js/gen.ts, the closure() function boundary saves only scopes/loops/fn and does not isolate iterExpandStack/hoistedYBodyStack. As a result, a return inside a closure is hijacked by the iter fn's 'end sequence early' logic or by the hoisted body's control-code logic (R01 §6.2.2 #2/#4 define iter fn expansion semantics; a closure is an independent function boundary, and its return should only return from the closure). F5 shares F1's root cause (jrt expansion context stack not delimited at a boundary). Iron law 5 says same-class recurrence must stop and go to the user.

## 3. 实测证据与影响面

Measured on commit 9a9e2eac: 61 holdout probes, 58 pass. h22 (closure with return inside an iter fn body): jrt generates `break L_iter_12` and the process crashes with a Node SyntaxError; C99 correctly returns 6. h23 (f64 closure with return inside a multi-yield hoisted caller loop body): jenny run reports pass but jrt returns 4, while C99 correctly returns 25, so jrt silently miscomputes. In the i64 variant jrt reports illtyped. m09 (three-module chain where b.tripled's body contains a closure): jrt crashes the same way; C99 correctly returns 576. All three reproduce identically on round-one commit 673c5b5a, so the rework did not introduce them. Controller gates are all green (regress --full 50/50, fuzz 372486006/372486007 with 0 soundness defects, impact_scan 0 unpredicted changes), because none of the existing corpus or tests covers 'closure inside expansion context'. F4's withdrawal mutation (reverting finalizeFunctionDef to modKey) is killed by T20_11.

## 4. 备选方案详细对比

- **Send back to the implementation line for a 3rd rework (the last one within the cap), with a 'boundary consolidation' fix instead of a point fix**（选项 A）：Pros: the fix is small (fold iterExpandStack/hoistedYBodyStack into function-level save/clear, applied uniformly at the closure, hoisted-body and direct-inline boundaries), the cycle is short, and a {closure, nested iter, hoisted body, direct-inline body} × {return, raise/?, break, continue} × two-backend boundary matrix test seals off this class of problem. Cons: this is the last round within the cap; if the re-review finds another problem of the same class, the task can only be fused and handed to you.
- **Write a structural plan first (redo the step-0 design card): a unified design for expansion context frames covering both jrt and C99, coded only after review**（选项 B）：Pros: addresses at the root the pattern that has recurred in all three rounds (F1/F4/F5), so the most solid option. Cons: longest cycle, delays the S2a/S2b std library batches.
- **Claim a number and register F5 as a ledger entry, and close out this task directly as accepted**（选项 C）：Pros: unblocks downstream fastest. Cons: the reference executor jrt (the E23/E24/fuzz differential judge and the default backend of jenny run / jenny test) would merge with a known silent-miscompute and crash defect, and closures inside container iter fns are common in std libraries; not recommended. This also shrinks the confirmed scope (handoff §2.3 #1 requires the expansion semantics to hold on both backends).
- **Pause this task**（选项 D）：Keeps the status quo while you weigh the overall schedule; blocks downstream work.

## 5. 操作指令与全文路径

- 决策单全文：docs/orchestrator/batches/B-20261214-p23b-p39-2/decisions/T-20261214-p23b-p39-2-iter-fn-into-iterate_Q1.md
- plan.md 索引：docs/orchestrator/batches/B-20261214-p23b-p39-2/plan.md §5
- 终端命令（可直接复制）：

    node tools/orchestrator.ts decide T-20261214-p23b-p39-2-iter-fn-into-iterate --choice A --note "简短说明"

## 拍板记录

- 选择：A（resume）
- 说明：再修一轮
- 拍板人：human，2026-12-14 11:14:15 +09:00
