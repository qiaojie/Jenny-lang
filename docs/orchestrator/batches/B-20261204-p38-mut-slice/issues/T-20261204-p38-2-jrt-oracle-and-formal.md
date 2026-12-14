# T-20261204-p38-2-jrt-oracle-and-formal 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：流程摩擦

- 发现于：STEP0_IMPL，2026-12-04 13:35:08 +09:00
- 现象：【流程摩擦·agy-code·第 0 步：写设计卡】交接单 docs/handoff/T-20261204-p38-2-jrt-oracle-and-formal.md 多处引用不存在的 docs/ledger/formal_lags.md，仓库实际路径为 docs/ledger/formal.md（含 FM2），本步已按实际路径对账并记录。

## P2：流程摩擦

- 发现于：STEP0_IMPL，2026-12-04 13:35:08 +09:00
- 现象：【流程摩擦·agy-code·第 0 步：写设计卡】交接单 §4 #2 要求实施方跑 regress.ts --full --with-cli，与 docs/rules/implementation_sop.md §5 禁止将实施方门禁提升到 --full/--with-cli（本单未改动例外项）冲突，已在请验收线确认项 #4 提请核对线明确实施阶段实跑档位。

## P3：流程摩擦

- 发现于：STEP0_REVIEW，2026-12-04 13:40:31 +09:00
- 现象：【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单 §4 #2 要求实施方跑 regress --full --with-cli，与 implementation_sop.md §5“交接单不得把实施方门禁提升到 --full / --with-cli”冲突；按 SOP 更具体条文裁断，实施线只跑全量 regress 和 --catalog（不带 --full），--full 归验收线，--with-cli 归合入前。

## P4：流程摩擦

- 发现于：STEP0_REVIEW，2026-12-04 13:40:31 +09:00
- 现象：【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单仍引用已退役的 checkFaultLeaks 开关和不存在的 docs/ledger/formal_lags.md，交接单模板或起草自查没有核对引用的符号和路径是否存在；本轮在 step0_notes 里给了替代口径。

## P5：验收返工

- 发现于：ACCEPTING，2026-12-04 15:23:07 +09:00
- 现象：验收线退回（含健全性缺陷 1 个，自主返工）：【根因修复】让临时值上的独占/只读降级标签寿命对齐检查器的借用区间，涉及三处：① 栈 dyn / mut dyn 实参（gen.ts 约 5860、5983-5986 本单新加的 rt.tmp 包装）的重借标签在调用返回时释放，或者像 mut []T 形参那样改为在被调方形参槽建子标签、出口释放；② 右值视图（v.as_mut_slice()、返回重借的调用结果）作为实参、接收者或下标基底被消费后，在该操作结束时释放标签，返回值携带重借（reborrowRet）时随结果转移；③ if 条件里的临时标签在进入块体前释放，并自查 match 被匹配表达式与 if … is 被测表达式。不得按探针语法形状逐个特判，修法性质写进任务日志。；【锁死回归】把 docs/design/archive/v0.2-acceptance-probes/2026-12-04_p38_2_jrt_oracle_and_formal_acceptance_probes/fp/F01-F10 与 ok/K02、ok/K04 作为合法正例加入 exec_tests.ts（或可执行的 spec_corpus 正例），断言计算值、pass 和 leakedExclusiveTags(0)===0；同时补 match 被匹配表达式、if … is、方法接收者 .len() 的同类变体。；【补测】为 jrt.ts:1934“经只读降级标签写入”分支补一条直接单测（可照搬 byp/B02_ro_write.jn），确保撤回该分支会变红。；【复核】返工后在导出副本跑 bash docs/design/archive/v0.2-acceptance-probes/2026-12-04_p38_2_jrt_oracle_and_formal_acceptance_probes/run.sh <仓库根>，要求全部 OK，再跑全量 regress 与 --catalog。

## P6：流程摩擦

- 发现于：ACCEPTING，2026-12-04 16:32:37 +09:00
- 现象：【流程摩擦·claude-acceptance·独立验收与对齐基准】交接单“验收线核查要点”要求验收通过时勾选 docs/plan/todo.md §4.2 `Phase 1.1-G4a`，但编排模式下验收线的可写范围不含 docs/plan/；本轮没有改，已在报告和交接单复核结论里注明，留给合入后或波次出口处理。

