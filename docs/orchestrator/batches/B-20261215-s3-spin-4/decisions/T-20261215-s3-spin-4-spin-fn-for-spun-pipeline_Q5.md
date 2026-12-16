# T-20261215-s3-spin-4-spin-fn-for-spun-pipeline · 决策单 Q5：健全性红线 · 第 3 轮验收仍有健全性缺陷（2 个）

- **卡点类型：** SOUNDNESS_REDLINE（🔴 熔断）
- **状态：** 已拍板
- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5

## 1. 任务定位

- 批次：B-20261215-s3-spin-4
- 任务：T-20261215-s3-spin-4-spin-fn-for-spun-pipeline · 第 3 轮验收仍有健全性缺陷（2 个）
- 当前阶段：IMPLEMENTING（编码与自检）
- 分支与最新提交：orch/T-20261215-s3-spin-4-spin-fn-for-spun-pipeline @ 98e10a20

## 2. 完整背景与具体现象

已返工 2 轮（基础自动额度 1 轮，返工总上限 3 轮）；第 3 轮验收仍存在本单健全性缺陷（验收线退回（含健全性缺陷 2 个，自主返工））。复核轮仍有本单健全性缺陷 2 个，按健全性红线必须交用户裁定。

## 3. 实测证据与影响面

S7/F15：模板定义必须让签名与函数体使用同一套形参名（编织器改用原始 .jn 声明，或在 mergePairedAst 合并时按位置改名），覆盖自由函数、impl 形参、方法自身形参三处（探针 h43～h46）。
S8：蓝图契约织入模板前，按位置把类型与常量形参（含 impl 形参）改成实现侧名字，复用 type_subst.ts 已有的 trait 契约重绑定，不另写一套（h47）。
F16：阶段 2 把关联常量引用纳入 E0521 复查（h49）；若决定不查，则删掉从未读取的 constMemberVis，并先请用户裁定条文。
F17：canonicalImplTargetKey 区分“可空的切片”与“元素可空的切片”，引用等其他带前缀的构造一并核对（h48）。
补测试：h43～h49 的形态进 spec_corpus 或专项测试，S7、S8 同时进 c99_diff；MB3 补一条能锁住 check.ts 接线的用例，或订正自报。
编码前列出编织器里所有仍按名字查找的表（形参代换、契约、别名、常量），逐项写明名字属于哪一侧的作用域，经用户确认后再改。

## 4. 备选方案详细对比

- **A（推荐）：按建议处理后续跑**（选项 A）：编排器带着你的说明回到暂停前的阶段继续（保留会话与现场）。
- **B：终止本单**（选项 B）：任务置为终止，保留 worktree 与日志供排查；之后可 abort --cleanup 清理。
- **C：暂停，等你人工处理**（选项 C）：不改变任何内容，任务保持暂停；人工处理完用 retry 续跑。

## 5. 操作指令与全文路径

- 决策单全文：docs/orchestrator/batches/B-20261215-s3-spin-4/decisions/T-20261215-s3-spin-4-spin-fn-for-spun-pipeline_Q5.md
- plan.md 索引：docs/orchestrator/batches/B-20261215-s3-spin-4/plan.md §5
- 终端命令（可直接复制）：

    node tools/orchestrator.ts decide T-20261215-s3-spin-4-spin-fn-for-spun-pipeline --choice A --note "简短说明"

## 拍板记录

- 选择：A（resume）
- 说明：已按验收线快审意见（docs/plan/2026-12-16_s3_spin_4_rework3_design_review.md）吸收 B1～B3 统一蓝图视图修法与全部 10 条随单订正，落盘第 3 轮返工修复卡 v2 终稿（docs/plan/2026-12-16_s3_spin_4_rework3_scope_audit_and_fix.md，请随本单提交并写入任务日志）。用户裁定（2026-12-16）：严守本单边界，只修 @spin fn（S7/S8/F15/F16/F17 + B1～B3 + 随单订正 #1～#10），D493 与单外两项（buildTraitContractRebindOptions 常量形参、blueprint_signature ser []i64? 歧义）不扩本单、写入日志需留意事项。请严格按修复卡 v2 实施：先在 98e10a20e 上建齐 h43-h49 + B1～B3 跨模块红灯用例 + 随单订正 #2/#3/#4/#5/#6/#9 用例确认红灯，改后 89/89 旧探针与全部新增用例全过，S7/S8 进 c99_diff，MB3 如实锁定或订正口径，跑全量 verify 52/52 与 spec_corpus --cross-check，回填 FC-R9～FC-R11 实测行号，一次性收官！
- 拍板人：human，2026-12-16 11:31:26 +09:00
