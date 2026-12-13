# T-20261213-s3-spin-3-const-fn-eval-g65 · 决策单 Q1：健全性红线 · Rework review of S3-Spin-3: the first round's A–E and minor 

- **卡点类型：** SOUNDNESS_REDLINE（🔴 熔断）
- **状态：** 已拍板
- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5

## 1. 任务定位

- 批次：B-20261213-s3-spin-3
- 任务：T-20261213-s3-spin-3-const-fn-eval-g65 · Rework review of S3-Spin-3: the first round's A–E and minor 
- 当前阶段：IMPLEMENTING（编码与自检）
- 分支与最新提交：orch/T-20261213-s3-spin-3-const-fn-eval-g65 @ ca6d95af

## 2. 完整背景与具体现象

S3-Spin-3 delivers const fn / const { } evaluated at compile time by ConstEval. R19 §3.1 item 3 and handoff §2.3 item 4 / §4 item 2 require `const { f(x) }` to give exactly the same result as the runtime `f(x)`. The first acceptance round sent it back over A (generic Eq folded structurally, giving the wrong value) plus B–E. All the first-round items pass in this review. But the new probes found defect F: inside a const fn, element writes to a `[N]T { fill: x }` array nested inside a struct field, a tuple component or an array element are silently dropped by ConstEval, so the compile-time value differs from the runtime value with zero diagnostics. Acceptance SOP §5 item 4 says a review round that still has an in-scope soundness defect is a hard circuit-breaker and must go to the user.

## 3. 实测证据与影响面

Probes are under docs/tests/2026-12-13_s3_spin_3_const_fn_eval_g65_acceptance_probes/rework/defect/. Measured on C99 (jrt gives the same assertion results): `s.arr[2] = 9` gives 4 at compile time vs 9 at runtime; `s.inner.arr[1] = 11` gives 700 vs 711; `a[1].arr[0] = 3` gives 50 vs 53; `tp.p1[2] = 9` gives 4 vs 9; compound assignment `tp.p1[1] += 10` / `s.arr[0] *= 3` gives 110404 vs 111412. The same writes with a literal array `[3]i64 { 4, 4, 4 }` instead give 9 vs 9. The wrong value reaches the type level: `const BUF: [fil()]u8 = [4]u8 { fill: 1 }` passes with zero diagnostics while runtime `fil()` returns 9, and writing `[9]u8` instead reports E0345. Root cause: when the AssignStmt branch in compiler/src/sema/const_eval.ts materializes a lazy arr_fill, it writes the result back to baseCell only for the first path segment (i === 0) or a single-segment path, so deeper materialized arrays are never attached to their parent slot. Exporting the first-round commit 1038bca6 reproduces the same values, so this is not introduced by the rework; on merge-base a569bf44, const fn is gated by E0109, so the bug belongs entirely to this slice. Also: G, an `own` expression in a const fn always reports E0355 (OwnExpr is not a legal constant expression), so the generic constructor `make(own x: T) -> Wr<T>` cannot be written; this is a conservative false rejection. Gates are all green: regress --full 50/50, impact_scan has 0 unpredicted changes, and new fuzz seeds 821093003 / 821093004 give 0/0.

## 4. 备选方案详细对比

- **Send back to the implementation line for one more local-fix round (recommended): fix F's arr_fill write-back at any depth, support OwnExpr for G, and add a systematic `const { f() } == f()` differential guard on jrt and C99 64/32**（选项 A）：Pros: the root cause is clear and confined to one function in const_eval.ts, so it can be done in one round, and the differential guard stops a third recurrence of "wrong value with zero diagnostics". Cons: one more rework round (about one verify cycle, roughly 25 minutes plus review).
- **Ask for a structural plan first: rewrite the step-0 design card section on ConstEval value representation and place writes (e.g. drop the lazy arr_fill representation and unify the lvalue write path), specify a generative differential harness, then implement**（选项 B）：Pros: tackles the general risk behind two consecutive rounds of wrong values instead of patching examples. Cons: longer cycle; F itself does not need a big restructure, so this may be over-scoped.
- **Pause this slice (HOLD) and decide after the parallel batches**（选项 C）：Pros: no implementation effort for now. Cons: S3-Spin-3 and G-65 cannot merge, and downstream S3-Spin-4 and std libraries that depend on const fn stay blocked.

## 5. 操作指令与全文路径

- 决策单全文：docs/orchestrator/batches/B-20261213-s3-spin-3/decisions/T-20261213-s3-spin-3-const-fn-eval-g65_Q1.md
- plan.md 索引：docs/orchestrator/batches/B-20261213-s3-spin-3/plan.md §5
- 终端命令（可直接复制）：

    node tools/orchestrator.ts decide T-20261213-s3-spin-3-const-fn-eval-g65 --choice A --note "简短说明"

## 拍板记录

- 选择：A（resume）
- 说明：按推荐选 A：统一左值槽位写回根治任意深度 arr_fill（含 ensureBacking/slice_ref 同源排查），支持 OwnExpr，并补齐 const { f() } == f() 双后端系统性差分守卫
- 拍板人：human，2026-12-14 00:55:16 +09:00
