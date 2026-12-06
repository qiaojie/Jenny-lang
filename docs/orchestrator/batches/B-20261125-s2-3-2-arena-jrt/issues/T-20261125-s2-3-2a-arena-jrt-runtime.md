# T-20261125-s2-3-2a-arena-jrt-runtime 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：流程摩擦

- 发现于：STEP0_IMPL，2026-11-25 18:32:28 +09:00
- 现象：【流程摩擦·agy-code·第 0 步：写设计卡】编排第 0 步通用提示词要求在任务日志里写设计卡，但本单交接单要求写进两单共用的 docs/plan/archive/s2_3_2_arena_jrt_design.md；我把完整设计卡落盘在交接单指定文件，同时在任务日志里保留核心摘要与 impact-predict 并做双向链接，兼顾两边要求。

## P2：流程摩擦

- 发现于：STEP0_IMPL，2026-11-25 18:32:28 +09:00
- 现象：【流程摩擦·agy-code·第 0 步：写设计卡】docs/ledger/spec_gap_ledger.md 的既有 §4 统计要求与表格行数一致，但 G-34 落地后统计仍滞留在合计 33；本次登记 G-35/G-36 时一并按表内实际 36 条做了校准并在标题注明。

## P3：流程摩擦

- 发现于：STEP0_REVIEW，2026-11-25 18:37:03 +09:00
- 现象：【流程摩擦·claude-acceptance·第 0 步：核对设计卡】实施 SOP 规定待裁定项“未决不动相关代码”，G1 也要求“有待裁定项时已得到回复”；但编排器第 0 步核对的 PASS / PASS_WITH_NOTES 路径会直接进入编码，没有收用户对设计卡 §10 A1～A6 答复的环节。我改用 NEED_HUMAN，把裁定项和返工清单一并交给用户。

## P4：规范裁定

- 发现于：STEP0_REVIEW，2026-11-25 18:37:03 +09:00
- 现象：第 0 步设计卡覆盖面较全：7 条必备失败关闭防线、两张矩阵、反例运行级验证格、26 条 skip 的去向和 12 刀撤：S2.3-2 第 1 单（Arena 的 jrt 运行期语义）的第 0 步设计卡 docs/plan/archive/s2_3_2_arena_jrt_design.md 已交。卡的 §10 列了 6 个待裁定项：A1 runtime/03 §1 是否本单

## P5：流程摩擦

- 发现于：IMPLEMENTING，2026-11-25 19:49:31 +09:00
- 现象：【流程摩擦·agy-code·编码与自检】清理 26 条 S2.3-2 exec: skip 时发现 E0329-P5/pa/pkg.jni 仅声明 pub fn get 无 .jn 实现体（此前被 S2.3-2 skip 掩盖），gen.ts 对无实现体的纯 .jni impl 方法未登记不可执行桩导致 E23 ref_exec 误报类型健全性缺陷（illtyped）；已在 gen.ts 补纯蓝图方法 Unrunnable 桩并将 E0329-P5 按 E0207-P24 惯例标为非 Arena 纯 .jni 蓝图跳过

## P6：流程摩擦

- 发现于：IMPLEMENTING，2026-11-25 19:49:31 +09:00
- 现象：【流程摩擦·agy-code·编码与自检】patch_census.py 的 R 列正则 \bR[0-9]+\b 将注释中引用设计卡条款号（R1/R2/R3/R4/R5）计入 +13，实际非轮次补丁标记，已在任务日志逐项说明

## P7：验收返工

- 发现于：ACCEPTING，2026-11-25 19:55:10 +09:00
- 现象：主控 fuzz 实测出现健全性缺陷（首轮交实施线自主判断）：主控新种子 20280023 的差分模糊在导出副本上发现健全性缺陷：内存 0 / 类型 1。请先定位根因并自主判断：根因清晰且属本单可修就直接修复并自检重验；若属规范空白、既有缺陷或需调整架构，请返回 NEED_HUMAN 并附完整 human_gate 交用户裁定。
  验收对象提交：4a2f061a（相对 merge-base c64d0033，改动 54 个文件）
  - regress --full：通过 40/40
  - regress --catalog：一致
  - patch_census：| 合计 | 51 | 21 | 6 | 295（+13） | 104 | 38（+2） | 9 |
  - impact_scan：可比文件 4605 个；预测清单之外的变化 0 处（预测来源：任务日志 impact-predict 代码块）
  - 新种子 fuzz：种子 20280023，退出码 1，健全性缺陷 0（内存）/ 1（类型），R5b 不可达语句变多 0
  - probes_script：无

## P8：健全性红线

- 发现于：IMPLEMENTING，2026-11-25 19:58:04 +09:00
- 现象：已定位主控 fuzz 种子 20280023 的 1 例类型健全性缺陷为 origin/develop 基线既有的静态检：主控新种子 20280023 在本单待验提交 4a2f061a 上触发 1 例类型健全性缺陷（内存 0 / 类型 1）：对既有语料 E0515/E0515-P24.jn 做“值位替换为异类字面量”变异，将 impl<T: A | B> St

## P9：流程摩擦

- 发现于：ACCEPTING，2026-11-25 20:51:56 +09:00
- 现象：【流程摩擦·claude-acceptance·独立复核】The orchestration prompt says to use the facts block without re-running anything, but the block has no per-suite counts for jrt_tests, exec_tests or builtins. To check the implementer's numbers I ran those three read-only suites myself; regress, fuzz and impact_scan were not re-run.

## P10：流程摩擦

- 发现于：ACCEPTING，2026-11-25 20:51:56 +09:00
- 现象：【流程摩擦·claude-acceptance·独立复核】The prompt says to skip the node_modules symlink when building a mutation copy, but does not mention that library/ must be copied too. A copy of compiler/ alone made spec_corpus --only falsely report 2 failures; copying the whole export (minus docs/ and node_modules) fixed it.

## P11：流程摩擦

- 发现于：ACCEPTING，2026-11-25 20:51:56 +09:00
- 现象：【流程摩擦·claude-acceptance·独立复核】Acceptance SOP §4 says to return for rework when a mutation survives (missing test), but does not say how that interacts with being in a rework-review round. The previous round was a fuzz auto-reject with no full review, so this is the first full review yet already a rework round. I returned it per SOP with soundness_defects=0 and left any rework-limit decision to the orchestrator.

## P12：返工上限

- 发现于：ACCEPTING，2026-11-25 20:51:57 +09:00
- 现象：验收第 3 轮仍不通过，自动返工上限 1 轮：已自动返工 2 轮，本轮验收仍要求返工：验收线退回。按设计第 2 轮不通过强制红色熔断，不再自动重试。

## P13：运行异常

- 发现于：MERGE_GATE，2026-11-25 21:15:56 +09:00
- 现象：预演合并冲突：orch/T-20261125-s2-3-2a-arena-jrt-runtime 与最新 origin/develop 预演 --no-ff 合并时冲突，涉及：docs/ledger/compiler.md、docs/tests/fuzz

## P14：流程摩擦

- 发现于：ACCEPTING，2026-11-25 21:41:51 +09:00
- 现象：【流程摩擦·claude-acceptance·独立复核】The controller facts block reports '197 files touched relative to the previous commit', which mixes in changes merged from develop without separating this unit's own changes. To establish this unit's actual change set, I diffed against a copy of the new merge-base myself.

## P15：流程摩擦

- 发现于：ACCEPTING，2026-11-25 21:41:51 +09:00
- 现象：【流程摩擦·claude-acceptance·独立复核】The orchestrator allocates new fuzz seeds from fuzz_seeds.json using only the current branch. Two parallel batches each allocated the same seeds (20280023/20280024), and this only surfaced as a fuzz_seeds.json conflict during the pre-merge rehearsal. This round I used the controller results from seed 20280026 (the next_seed after merging) and did nothing further.

