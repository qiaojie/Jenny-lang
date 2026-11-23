# T-20261123-s2-3-1a-arena-gate-typing 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261123-s2-3-1a-arena-gate-typing.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261122-s2-wave1
- 工作分支：orch/T-20261123-s2-3-1a-arena-gate-typing；最新提交：4cd1401f
- 当前阶段：ACCEPTING（独立复核）；返工 0 次；预检重试 0 次；第 0 步退回 1 次
- 耗时拆解：总 1h51m（Agent 1h46m + 测试 5m1s）；消耗：agy 2.20M · claude 4.75M ($3.07)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-11-23 14:13:21 +09:00 | PENDING | PREPARE | 依赖已进入 origin/develop，交接单就位 |
| 2026-11-23 14:13:21 +09:00 | PREPARE | STEP0_IMPL | 建好 orch/T-20261123-s2-3-1a-arena-gate-typing 与独立 worktree，先做第 0 步 |
| 2026-11-23 14:31:26 +09:00 | STEP0_IMPL | STEP0_REVIEW | 第 0 步已提交 1fbcd197 并推送 |
| 2026-11-23 14:36:13 +09:00 | STEP0_REVIEW | STEP0_IMPL | 第 0 步核对 MINOR_FIX，退回重写（第 1 次） |
| 2026-11-23 14:41:42 +09:00 | STEP0_IMPL | STEP0_REVIEW | 第 0 步已提交 c21eee8d 并推送 |
| 2026-11-23 14:42:28 +09:00 | STEP0_REVIEW | IMPLEMENTING | 第 0 步核对 PASS_WITH_NOTES，补充追加进交接单，直接进编码 |
| 2026-11-23 16:00:22 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 a0eb1c8e |
| 2026-11-23 16:05:26 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261123-s2-3-1a-arena-gate-typing |

## 主控实测

- preflight：退出码 0；regress 40/40；catalog 一致

## 预期外情况

- 【流程摩擦·agy-code·第 0 步：写设计卡】交接单要求 E0322 语料保持 gap 且本单期间报 W0204，但 spec_corpus 校验器会把 gap 下多出的 W0204 判成现行误报；第 0 步未改代码，已在设计卡标出并请核对线确认在实施期暂切为 known 归属 1b。
- 【流程摩擦·agy-code·第 0 步：写设计卡】next/09 与 P-07 §3.4.4 未明确函数体本身已有 E0202/E0227 错误且未消警时是否仍报 W0307，实测波及 8 个既有 run 语料和 7 个历史探针；第 0 步暂按规范严格字面口径写入设计卡与影响预测，请核对线在补充说明中确认。
- 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单“本单不做”第 3 条要求 E0322 语料保持 gap，而 spec_corpus.ts judge 的 gap 分支把放开后多出的 W0204 判为现行误报，两者冲突；实施方已报告，验收线在 rework_items 里给出处置：N1 改 known 归 1b，P1 补 @safe 并保持 gap。
- 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】实施方把需要验收线答复的口径问题（E0322 的 mode、W0307 是否按严格口径）寄望写进 step0_notes，但本轮结论是 MINOR_FIX，回执里只有 rework_items 一个落点；验收线把两条答复并入了 rework_items，编排器需注意别把它们当成纯返工项丢掉。
- 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】acceptance_sop §6.1 对 PASS_WITH_NOTES（补 1～2 个点）和 MINOR_FIX（缺关键触点）的边界只给了定性描述；本轮补充点约 10 条，其中有交接单第 0 步第 2 项明确点名的 skip_audit 触点，验收线据此判 MINOR_FIX，属主观裁量。
- 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】只读核对要求不用 Bash 跑 grep，而 impact_scan 和先红实测都要在实现后的副本上跑；本轮没有复跑实施方报的 22/22 先红与 24 条探针数字，只核对了源码与规范，相关数字仍以实施方自报为准。
- 【流程摩擦·agy-code·第 0 步：写设计卡】交接单要求 E0322 语料保持 gap 且本单期间报 W0204，与 spec_corpus 把 gap 下多出 W0204 判成现行误报冲突；已按第 0 步核对答复定案，E0322-N1 改 mode: known（归 1b）、E0322-P1 补 @safe 保持 gap 与 expect: -。
- 【流程摩擦·agy-code·第 0 步：写设计卡】交接单未提前提示严格落实 W0307 会波及 8 个既有含错误 run 语料、2 个既有正例与 7 个历史探针；已按第 0 步核对答复确认为严格口径，并约定实施期先单独成刀完成 W0201 零漂移迁移。
- 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单要求 E0322 语料保持 gap，而 spec_corpus.ts 的 gap 判定会把放开后多出的 W0204 判为误报，两者冲突；本轮核实实施方已按上轮答复处理：N1 改 known 归 1b，P1 补 @safe 后保持 gap。冲突本身在交接单层面仍然存在，建议波次出口时修订交接单模板对“保持 gap”的写法。
- 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】只读核对不允许跑实现后的 impact_scan 和先红探针，本轮只核对了源码与规范，实施方自报的 22/22 先红、census 基线 1927/542/gated 37 这些数字没有复跑，留到正式验收时实测。
- 【流程摩擦·agy-code·编码与自检】交接单与 spec_corpus 校验规则冲突：交接单要求 E0322 保持 gap 且 1a 期间报 W0204，但 spec_corpus 会把 gap 里多出的 W0204 判为误报；已按第 0 步核对定案将 E0322-N1 切为 mode: known（归 1b）并给 E0322-P1 补 @safe 保持 gap。
- 【流程摩擦·agy-code·编码与自检】W0307 波及范围未在交接单提示：严格落实 W0307 会影响 8 条既有含错 @safe 语料与 7 条历史探针；已按第 0 步核对确认严格口径，同步更新语料并先单独成刀完成 W0201 零漂移迁移。
- 【流程摩擦·agy-code·编码与自检】builtin_sync 导出过滤限制：原脚本只导出文档表阶段 1 类型且保留状态列反引号，导致阶段 2 现行的 ArenaStorable 无法自动进入内建标记特征表；已扩充 3 行规则纳入全部状态为现行的 marker_trait 并重新生成产物。
- 【流程摩擦·agy-code·编码与自检】impact_scan 配对路径与 3 条品牌正例归属微调：impact_scan 对配对探针同时登记 .jn 与 .jni（补入 h06_stmt_safe_contexts/case.jni），且 E0329-P1/E0331-P1/W0204-P1 实含品牌故保持未改留 1b（另补无品牌 P2）并从 contentDiffers 调入 expected_other_change，同时移除未变化的 h01_safe_method_jn/case.jn。
- 【流程摩擦·agy-code·编码与自检】fuzz.ts 暂未支持显式 --seed 透传与无品牌 Arena 生成算子：传入 --seed 20261123 后工具实跑内置随机种子 1784 且无 Arena 算子；已如实记录实测种子 1784 零缺陷结果，并将 Arena fuzz 算子按交接单口径记入已知未实现留 S2.3-3。
