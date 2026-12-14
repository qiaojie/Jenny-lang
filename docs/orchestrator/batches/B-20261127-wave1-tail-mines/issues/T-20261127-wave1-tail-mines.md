# T-20261127-wave1-tail-mines 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：范围变更

- 发现于：STEP0_IMPL，2026-11-27 20:55:17 +09:00
- 现象：完成第 0 步结构设计卡、三张基线扫描矩阵（75+50+80 格）与 impact-predict（提交 d639605：本单 T-20261127-wave1-tail-mines（B1）第 0 步已完成触点扫描、结构设计卡、三张基线正交矩阵实测与 impact-predict（提交 d6396055，任务日志 docs/log/tasks/T-202611

## P2：验收返工

- 发现于：ACCEPTING，2026-11-27 21:53:10 +09:00
- 现象：验收线退回（含健全性缺陷 1 个，自主返工）：In ownership_checker, make `bind:<name>@<seq>` tokens part of the same root-freeze check that ordinary local roots get (next/04 §4.1 Origin={b}; see the b06 control). Reassigning or rebinding a guard-root `var` while any live binding's origin carries that token must report E0202. After the fix, b01, b05, b09 and b11 must report E0202 and a06 must still be accepted. Do not close this only by keeping locks across reassignment, because that blocks `drop` but not the early KR release in b01/b05. If this turns out to need a new rule rather than wiring the existing freeze rule to `bind:` tokens, stop and raise NEED_HUMAN.；Lock it in with corpus files: one negative each for b09 (copy through a function call, then reassign, then `drop a`, expect E0202) and b05 (overwrite a writable guard root while a derived view is alive, expect E0202), plus one positive for a06 (mode: run). Add one withdrawal mutation: with the root-overwrite freeze removed, the b09-shaped negative must go back to zero diagnostics.；Either make the claimed `branch` / `coalesce` recursion in arenaDomainLocksOfExpr actually work (a08 should report E0202), or remove the dead branches and correct the task log. If the spec does not say whether a `get_opt()` result holds a lock (a12), do not invent a rule: claim a number with `node tools/ledger_seq.ts alloc D 1 --task T-20261127-wave1-tail-mines` and log it in the ledger.；After the fix, rerun exec_tests, spec_corpus, E41 and docs/design/archive/v0.2-acceptance-probes/2026-11-27_wave1_tail_mines_acceptance_probes/run_probes.sh, record the results in the task log, and correct the 'fix nature' and FC-3 sections to match what was actually done.

