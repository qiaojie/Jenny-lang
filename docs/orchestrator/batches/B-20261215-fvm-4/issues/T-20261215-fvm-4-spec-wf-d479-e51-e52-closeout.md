# T-20261215-fvm-4-spec-wf-d479-e51-e52-closeout 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：流程摩擦

- 发现于：STEP0_REVIEW，2026-12-15 14:19:08 +09:00
- 现象：【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单（T-20261215-fvm-4）的探针编号与 GoalKind 名称（cs01～cs04、p05、p06、call_requires、loop_invariant_base/step）和已拍板上位设计 v2.1 及现行代码不一致，核对线只能按“现行代码与上位设计优先”自行裁断，写进 step0_notes 后放行；建议起草交接单时直接引用设计文档原编号，不要转述。

## P2：主控 fuzz 基线分流

- 发现于：ACCEPTING，2026-12-15 15:01:39 +09:00
- 现象：种子 278148000 的健全性缺陷 内存 0 / 类型 1 经主控在基线副本重放全部复现，判为基线既有：未退回返工、未计返工轮次（第 1 次基线分流），交验收线查台账登记：type_defect_1（E0106/E0106-P32）

## P3：验收返工

- 发现于：ACCEPTING，2026-12-15 15:24:59 +09:00
- 现象：验收线退回：E52 (`compiler/tests/fv/z3_soundness_tests.ts`): add three branch-wf negative locks, taken directly from the three functions in `docs/tests/2026-12-15_fvm_4_acceptance_probes/b04_branch_wf_negative.jn`: `ensures if c { true } else { 100 / d == 100 / d }`, `ensures (o ?? (100 / d)) == (o ?? (100 / d))`, and `ensures match o { some(v) -> 100 / v == 100 / v, null -> true }`. Each must report spec_wf falsified. Confirm on an exported copy that dropping the if-else-branch wf push in `vir_lower.ts`, the `??` fallback wf in `vir_pat.ts`, and the match arm-body wf in `vir_pat.ts` each turns its lock red.；E52: add an RC2 division-width lock, taken from `c13_min_div_neg1.jn`. With `x = i64.MIN`, `invariant x / -1 > 0` must verify in both Int and BitVec encodings, and `invariant x / -1 < 0` must be falsified in both. Confirm that changing the `/` result width in `vir.ts#inferMathBitWidth` from `l.bits + 1` to `l.bits` turns the lock red.；Task log §7.5: append the committed-state measurements for these 4 rollback mutations.；`docs/design/specs/proposal/README.md` P-41 row: restore the existing "→ partially accepted (report …)" status trail that was deleted, and append this ticket's status at the end of the cell instead.；(Optional) In `.agents/skills/jenny-coding/SKILL.md`, change "`for` ranges auto-derive `decreases`" to "`for` ranges need no explicit `decreases`".

