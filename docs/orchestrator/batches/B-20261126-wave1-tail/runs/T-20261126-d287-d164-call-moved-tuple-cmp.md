# T-20261126-d287-d164-call-moved-tuple-cmp 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261126-d287-d164-call-moved-tuple-cmp.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261126-wave1-tail
- 工作分支：orch/T-20261126-d287-d164-call-moved-tuple-cmp；最新提交：95b071e2
- 当前阶段：MERGED（已并入 develop）；返工 0 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 56m29s（Agent 45m45s + 测试 10m44s）；消耗：agy 556.4k · claude 6.98M ($4.17)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-11-26 20:52:01 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-11-26 20:52:04 +09:00 | PENDING | PREPARE | 依赖已进入 origin/develop，交接单就位 |
| 2026-11-26 20:52:05 +09:00 | PREPARE | IMPLEMENTING | 建好 orch/T-20261126-d287-d164-call-moved-tuple-cmp 与独立 worktree，本单不需要第 0 步 |
| 2026-11-26 21:01:15 +09:00 | IMPLEMENTING | BLOCKED_HUMAN | Agent 上报 NEED_HUMAN（SPEC_RULING）；决策单 docs/orchestrator/batches/B-20261126-wave1-tail/decisions/T-20261126-d287-d164-call-moved-tuple-cmp_Q1.md |
| 2026-11-26 21:04:05 +09:00 | BLOCKED_HUMAN | IMPLEMENTING | 决策 Q1：选 B，续跑（→ IMPLEMENTING）；放宽字面量元组比较按自然型默认 i64/f64 |
| 2026-11-26 21:26:36 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 60a0c097 |
| 2026-11-26 21:29:31 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261126-d287-d164-call-moved-tuple-cmp |
| 2026-11-26 21:46:56 +09:00 | ACCEPTING | MERGE_GATE | 独立验收通过（PASS_WITH_NOTES） |
| 2026-11-26 21:51:36 +09:00 | MERGE_GATE | READY_TO_MERGE | 预演合并门禁全绿，终态已推送 orch/T-20261126-d287-d164-call-moved-tuple-cmp |
| 2026-11-26 22:23:42 +09:00 | READY_TO_MERGE | MERGED | status 核对已合入 origin/develop，已自动清理 worktree 与锁 |

## 主控实测

- preflight：退出码 0；regress 41/41；catalog 一致
- regress --full：41/41
- patch_census：| 合计 | 51 | 21 | 6 | 300 | 108 | 38 | 9 |
- impact_scan：可比 5362 个，预测外 0 处
- fuzz：种子 311762001，健全性缺陷 0/0
- merge_gate：预演合并 regress --full --with-cli 41/41

## 任务告知与需留意事项

- D287 在同一入口 verify/ownership_checker.ts:checkCallModes 顺手根治了同源的同调用被调读预约缺失（cb(consume(own cb))、h.f(eat(own h))、a[0](eat(own a)) 基线 check 零诊断但 jrt 触发 STALE_REF），已补 E0201-N70～N72 与 E0106-N64 语料。
- D164 按用户决策 Q1 选 B 放宽字面量元组比较按自然型默认 i64/f64（使 d01/d08/d09 原样零诊断通过），本单未改现行规范卷 core/01 §1.1，后续如需同步措辞请另走规范修订单。
- 新登记两条基线既有 Minor 台账（与本单根因独立，未顺手修）：D288（数组字面量 [1, 2] 无条件默认 [2]i64 导致 a: [2]u8 比较误报 E0345）与 D289（jrt 将结构体字段上的闭包调用 h.f(...) 误按方法生成报未定义的方法 rec.f）。
- New ledger entry D291 (Minor, pre-existing on baseline): calling a heap fn temporary returned directly from a function, e.g. mk(k)(), passes check but leaks in jrt with [LEAK]; if fuzz ever generates this it would surface in E23/E24 as accepted-with-violation. Not counted in this ticket's soundness defects.
- New ledger entry D292 (Minor, pre-existing on baseline, fails closed): jrt reports unrunnable for a module-qualified const a.K; a member-imported bare K works.
- New spec-gap entry G-41: after the user's Q1-B ruling the compiler defaults literal-tuple comparisons to i64/f64, but core/01 §1.1 still says unconstrained literals on both sides of a comparison must report E0312; the spec needs a separate change (suggest deciding it together with D288, which covers array literals).
- Same-root behavior change: scalar bool/str/char literals and array literals in ordered comparisons (false < true, "a" < "b", [1, 2] < [1, 3]) are now accepted instead of falsely reporting E0345. This matches the spec, but the implementer's corpus does not cover these forms; only acceptance probe H20 locks them.
- Note for P-29: resolveCmpTupleOperand adds one more place that builds TypeTuple directly; it must be migrated when tuples become declared types. E28 CMP/lit_tup and probes H20–H35 can serve as regression locks.
- Same-entry fix confirmed: cb(consume(own cb)), h.f(eat(own h)) and a[0](eat(own a)) previously passed check and hit STALE_REF at run time; they are now reported, and withdrawal mutations M2/M3 confirm they are locked.

## 流程摩擦

- 【流程摩擦·agy-code·编码与自检】编排器与交接单 §2.5 / IMPLEMENTING 提示词要求实施方从本批次 docs/orchestrator/batches/B-20261126-wave1-tail/fuzz_seeds.json 的号段取未用种子并追加登记，但批次首次进入 IMPLEMENTING 时该文件尚未创建，文档未说明需按 tools/orchestrator/store.ts 的 batchSeedRange 算法自行新建该文件；本次因 D164 规范冲突先停单待裁定，待恢复编码时按 store.ts 同口径生成。
- 【流程摩擦·agy-code·编码与自检】编排器与交接单 §2.5 / IMPLEMENTING 提示词要求实施方从本批次 docs/orchestrator/batches/B-20261126-wave1-tail/fuzz_seeds.json 的号段取未用种子并追加登记，但批次首次进入 IMPLEMENTING 时该文件尚未创建，文档未说明需按 tools/orchestrator/store.ts 的 batchSeedRange 算法自行新建该文件；本次已按同口径计算号段 [311762000, 311763000) 新建并登记种子 311762000。
- 【流程摩擦·claude-acceptance·独立复核】The acceptance prompt says to exclude docs/ when copying the worktree for withdrawal mutations, but E28 (soundness_matrix.ts --matrix=type) reads docs/tests/2026-11-05_r13_probes.cases and crashed with ENOENT in a copy made that way; I copied docs/ into the temp copy as well to get it to run.
