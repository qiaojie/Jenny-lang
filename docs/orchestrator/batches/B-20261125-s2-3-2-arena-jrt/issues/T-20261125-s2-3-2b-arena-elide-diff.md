# T-20261125-s2-3-2b-arena-elide-diff 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：流程摩擦

- 发现于：STEP0_REVIEW，2026-11-25 22:20:52 +09:00
- 现象：【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单“要做什么 #4”要求把“默认不消除”列为待裁定，但交接单起草早于第 1 单决策单 Q1，A6 已在 2026-11-25 拍板却没回填到本单“用户已定”。实施方只好把已决事项当作 B2 再列一次，验收线按“待裁定非空即 NEED_HUMAN”的规则一并上报，处理办法是在 human_gate 里建议直接确认沿用。

## P2：范围变更

- 发现于：STEP0_REVIEW，2026-11-25 22:20:52 +09:00
- 现象：第 0 步设计卡（共用设计卡 §11 加任务日志）结构合格：单一出口、3 处差距、两类前提判定器、12 条失败关闭防线、：本单是 S2.3-2 第 2 单，任务是给 jrt 的 Arena 访问加一个“后端检查消除”开关，再做开、关两种模式的差分测试。交接单“不做什么”规定不改第 1 单的运行期语义，需要改的要说明理由并停下来问。设计卡 §11.9 B 节列了

## P3：流程摩擦

- 发现于：ACCEPTING，2026-11-25 23:25:49 +09:00
- 现象：【流程摩擦·claude-acceptance·独立复核】Neither the handoff nor the implementation SOP requires differential or execution adversarial cases to pass `jenny check` first, and `load()` does not run the checker, so 41 of 42 inline cases with E0311 and similar errors got into the gate unnoticed. I had to extract the sources and check them one by one to find this. Suggest the SOP or handoff template require these cases to pass check, with an explicit exception list.

## P4：验收返工

- 发现于：ACCEPTING，2026-11-25 23:25:49 +09:00
- 现象：验收线退回：Add FC2-8 control-flow adversarial cases to E41: a kill at the end of a while loop body followed by an access at the loop head (same shape as probe h07), the same for a for loop (h30), a kill inside an if branch followed by an access after the merge (h19), and an inner block that owns a BumpArena and destroys it on exit followed by an outer access (h21). Each case's expectOff asserts ARENA_STALE_ACCESS. Preferably add an explicit 'merge / loop head not cleared' mutant to MUTANT_CHECKS so it must turn red. In the task log, record that E41 turns red under the report's three withdrawal cuts MB, ME and MD.；Make the E41 inline and cross-module adversarial cases pass `jenny check` with zero errors: add type annotations to fix E0311 and remove `drop` on values that own no resource (E0221). Cases the checker rejects statically, or that D263 blocks, can only serve as runtime adversarial cases (t3_base_closure_rebind_default, t12b_*). Put them on an explicit exception list with reasons, and add an assertion in E41 that every case not on that list passes check with zero errors.

