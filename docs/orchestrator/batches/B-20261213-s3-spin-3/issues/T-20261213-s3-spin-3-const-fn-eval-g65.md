# T-20261213-s3-spin-3-const-fn-eval-g65 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：流程摩擦

- 发现于：STEP0_REVIEW，2026-12-13 21:07:43 +09:00
- 现象：【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单 §2.1 #2 让实施方「核对 E0354 是否空闲」，但 R15 只登记现行码，已拍板未落地提案预定的码号（P-23b 的 E0120/E0229/E0354）不在任何统一登记处；实施方只查了 R15，误判 E0354 空闲。核对线靠全仓 grep 提案才发现，已在 step0_notes 中裁定改用 E0355。

## P2：流程摩擦

- 发现于：IMPLEMENTING，2026-12-13 23:13:07 +09:00
- 现象：【流程摩擦·agy-code·编码与自检】node tools/orchestrator.ts verify 在 preflight 因 impact_scan 预测外变化返回退出码 2 时，终端仅截出尾部约 60 行被 patch_census 长表占满而截断了第 6 项预测外文件列表，实施方不得不另跑一次 preflight.ts --skip-census 读取缓存结果才定位到具体差异文件。

## P3：主控 fuzz 基线分流

- 发现于：ACCEPTING，2026-12-13 23:19:15 +09:00
- 现象：种子 821093001 的健全性缺陷 内存 0 / 类型 1 经主控在基线副本重放全部复现，判为基线既有：未退回返工、未计返工轮次（第 1 次基线分流），交验收线查台账登记：type_defect_1（E0106/E0106-P32）

## P4：流程摩擦

- 发现于：ACCEPTING，2026-12-13 23:39:30 +09:00
- 现象：【流程摩擦·claude-acceptance·独立验收与对齐基准】`jenny run --fn` on the jrt backend prints only pass/fail, not the return value (C99 does print it). For three-backend differential probes I had to rewrite every probe as an internal assertion in `--fn t` and use the C99 printout to cross-check. A return-value output switch for jrt would help.

## P5：验收返工

- 发现于：ACCEPTING，2026-12-13 23:39:33 +09:00
- 现象：验收线退回（含健全性缺陷 1 个，自主返工）：[A, must fix] When a generic T: Eq `==`/`!=` dispatches to a user `impl Eq` type (struct / enum / composite value containing one), ConstEval must fail closed with E0355 instead of rtValEquals structural comparison; also check other rtValEquals call sites. docs/tests/2026-12-13_s3_spin_3_const_fn_eval_g65_acceptance_probes/defect/d1_generic_eq_struct_fold.jn and d1b_generic_eq_enum_fold.jn must report E0355; add E0355 corpus cases (one struct, one enum).；[B, must fix] The FieldExpr branch in sema/const_eval.ts tests tuple indices with /^\d+$/, which never matches `.p0`. Support reading tuple components `.pN` (and assignment, if the language has it). defect/d2_tuple_field_proj.jn must pass with zero diagnostics on all three backends; add a positive corpus case and E50 differentials using `.p0`/`.p1` for overflowing_* / widening_mul.；[C, must fix] When ctfe.ts checkConstPurity builds fnTpSet, include the enclosing `impl<T>` type parameters as uninstantiated parameters, and make sure the concrete call site substitutes the impl type arguments. defect/d3_generic_impl_ret_T.jn must have zero diagnostics and pass on all three backends (value 42).；[D, must fix] In evalExprRt UnaryExpr, a minus sign applied directly to an integer literal must negate first and then fit the type, per R02 §1.1 item 3. defect/d4_neg_literal_min_const_eval.jn must have zero diagnostics. Recommended: fix the shared helper, also fix the direct-constant path, and close D475 (put affected probes in impact-predict).；[E, must fix, test gap] Add one single-cause E0355 corpus case each for the closure-literal ban (define a closure without calling it) and the ban on indirect calls through a fn-typed parameter (no closure), with assertions pinned to the error message. Withdrawal mutations MA/MB (removing the indirect / ClosureExpr report in ctfe.ts) must then each turn red.；[Minor fix] Add freebsd to the `--target-os` value lists in the usage strings at jenny_cli.ts lines 549/822/1052/1222; update the stale comment at target_config.ts line 115; error messages for the capture barrier and const {} liftability cite R19 §3.3 but the rule is in §3.2 and should be aligned.；Put the conclusion changes of this report's defect/ probes after rework into impact-predict: d1/d1b → E0355, d2/d3/d4 → zero diagnostics, and l01 → zero diagnostics if D475 is fixed too. Append `## 完成情况汇总（返工）` at the end of the handoff.

## P6：健全性红线

- 发现于：ACCEPTING，2026-12-14 00:43:40 +09:00
- 现象：Rework review of S3-Spin-3: the first round's A–E and minor ：S3-Spin-3 delivers const fn / const { } evaluated at compile time by ConstEval. R19 §3.1 item 3 and handoff §2.3 item 4 

