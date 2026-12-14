# T-20261214-p23b-p39-2-iter-fn-into-iterate 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：流程摩擦

- 发现于：STEP0_IMPL，2026-12-14 02:57:59 +09:00
- 现象：【流程摩擦·agy-code·第 0 步：写设计卡】编排提示词 4b 与 store.ts 要求批次 fuzz 种子登记表使用 schema_version: 1 和 allocations 字段，但本批次预建的 fuzz_seeds.json 实际使用了 used 字段且缺 schema_version；第 0 步未改动该表，已规划在实施期按规范格式补齐并请验收线确认。

## P2：流程摩擦

- 发现于：STEP0_IMPL，2026-12-14 02:57:59 +09:00
- 现象：【流程摩擦·agy-code·第 0 步：写设计卡】实施 SOP §5 规定交接单不得把普通单的实施方门禁提升到 regress --full，但本单交接单 §4 #1 笼统写了 regress --full；经核实本单不触及敏感入口，已规划实施期按 SOP §5 走 orchestrator.ts verify 并将 --full 留归验收线。

## P3：流程摩擦

- 发现于：ACCEPTING，2026-12-14 05:20:35 +09:00
- 现象：【流程摩擦·claude-acceptance·独立验收与对齐基准】Acceptance SOP requires the baseline copy to stay read-only, but c99_diff.ts writes its runtime cache into compiler/.jenny-cache/ under the tree being tested by default. Running it in the baseline copy wrote 362 cache files. I confirmed they all came from this run and deleted them to restore the copy. Future baseline comparisons should pass --cache-dir /tmp/..., or the SOP should say so.

## P4：验收返工

- 发现于：ACCEPTING，2026-12-14 05:20:36 +09:00
- 现象：验收线退回：F1: In compiler/src/backend/js/gen.ts, the m=1 single-yield direct-inline path (onYield, around lines 4505-4565) does not switch the iterExpandStack top back to the caller's expansion context while emitting the caller's loop body, and it also sets callerIterActive.inIterBody to false. As a result, a YieldStmt in the caller's body that belongs to the outer iter fn fails closed at line 3281 with 'yield 不在 iter fn 展开上下文内'. Fix it the same way scopes/loops are switched: while emitting the caller body, truncate the stack to the caller's level and restore it afterwards. Add three dual-backend cases to T20: a single-yield delegation chain such as wrap→leaf; an iter fn whose body contains implicit-protocol `for x in s { if … { yield x } }`; and a multi-yield outer iter fn wrapping a single-yield inner one. They correspond to holdout probes h13/h17/h18.；F2: Exclude iter fn from the C99 all_fns seed enumeration (compiler/src/backend/c99/context.ts around line 1012, `it.kind === "FnDecl" && it.body !== null`), from emitAllFnsEntry, and from the jrt `jenny run --all` driver, because an iter fn call is not a value (R01 §6.2.2 #1). Afterwards `node tools/c99_diff.ts --full` must have 0 failures (E0114-P31 and E0354-P1 currently fail with C_COMPILE_FAILED; baseline has 0 failures), and a case where a file containing a free iter fn runs all_fns must pass on both backends. Holdout probe h08 should turn green.；F3: Add an assertion at the tyCoverageGaps level for compiler/src/verify/ty_coverage.ts (step-0 review supplement #1). Clear the ty of an implicit for source node (`for x in s` / `for own x in own b`) and assert that tyCoverageGaps reports the gap, while the CallExpr of an explicit `for x in gen()` stays exempt. Currently, removing the `implicit !== true` condition leaves T20, E31 and E36 all green.；After the fixes, rerun holdout probes with `node docs/tests/2026-12-13_p23b_p39_2_iter_fn_into_iterate_acceptance_probes/run_probes.ts <tree root> <probe dir>` and expect all 52 to pass. Append '## 完成情况汇总（返工）' at the end of the handoff doc.

## P5：预检失败

- 发现于：PREFLIGHT，2026-12-14 05:41:19 +09:00
- 现象：        | `backend/lower/cleanup.ts` | 6 | 2 | 0 | 0 | 4 | 3 | 0 | /         | `backend/lower/gc_guards.ts` | 7 | 3 | 0 | 0 | 5 | 0 | 1 | /         | `backend/lower/gc_roots.ts` | 6 | 2 | 2 | 0 | 5 | 0 | 0 | /         | `backend/lower/gc_typeinfo.ts` | 0 | 0 | 0 | 0 | 3 | 0 | 0 | /         | `backend/lower/index.ts` | 0 | 0 | 0 | 0 | 1 | 0 | 0 | /         | `backend/lower/iter_inline.ts` | 3（+3） | 2（+2） | 0 | 0 | 3（+3） | 0 | 0 |

## P6：验收返工

- 发现于：ACCEPTING，2026-12-14 05:58:31 +09:00
- 现象：验收线退回（验收线判定可自动返工（local_fix，非同根因）：F4 is a single local defect in C99 hoist emission, where the output TU and the name-resolution module are conflated into one field. Its root cause differs from round-one F1/F2/F3, the fix point is pinned to file and line, it fails closed rather than being a soundness issue, and the implementation line can just make the fix.）：F4: In compiler/src/backend/c99/emit_stmt.ts, the m>=2 hoist path writes the env typedef and forward declaration by ctx.activeUnitKey (around line 2245), but writes the hoisted function definition by yBodyState.modKey = callerFn.modKey (around lines 1841/2331, emitted via getUnitBuf(fnState.modKey) around line 3031). During cross-module nested expansion, callerFn.modKey is temporarily switched to the iter fn's defining module (around lines 2057/2484/2533), so the definition lands in the library module's TU while its type and forward declaration sit in the caller's TU, causing C_COMPILE_FAILED. Fix: always write the hoisted function's typedef, forward declaration and definition into the TU where the caller function physically lives, and split the output TU from the name-resolution modKey into two fields.；Add a dual-backend T20 case locking F4. Shape: module lib has a private single-yield iter fn base; Ring.iterate(self) contains a builtin for over self.data with a nested for over base(x) and a yield; pub iter fn twice_each(r: Ring) uses implicit-protocol for x in r with a yield; the main module calls lib.twice_each (expected 16). Also assert the public header does not leak private symbols, and self-prove with one withdrawal mutation.；After fixing, rerun the 56 holdout probes and expect 56/56, including m08_cross_module_delegate. Run node tools/c99_diff.ts --full and expect 0 failures. Append '## 完成情况汇总（返工）' at the end of the handoff doc, marked as rework round 2.

## P7：返工上限

- 发现于：ACCEPTING，2026-12-14 06:19:42 +09:00
- 现象：Rework round 2 re-review: F4 is root-fixed and its withdrawa：Task T-20261214-p23b-p39-2-iter-fn-into-iterate (P-23b v1.2 user iter fn / yield plus P39-2 into_iterate) has been throu

## P8：流程摩擦

- 发现于：ACCEPTING，2026-12-14 11:46:24 +09:00
- 现象：【流程摩擦·claude-acceptance·独立验收与对齐基准】验收线写入守卫 accept_rules.ts 的 README 提案行正则 P-\d+ 不支持 P-23b / P-29b 这类带字母后缀的编号，导致验收线无法按规则回写这些提案的总表状态；建议放宽为 P-\d+[a-z]?

