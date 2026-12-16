# T-20261215-s3-spin-4-spin-fn-for-spun-pipeline · 决策单 Q6：预测外影响 · 完成返工三 S7/S8/F15-F17、B1-B3 与随单订正 #1-#10 编码与 89/89 探针验证（17747a

- **卡点类型：** UNEXPECTED_IMPACT（🟠 决策门）
- **状态：** 已拍板
- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5

## 1. 任务定位

- 批次：B-20261215-s3-spin-4
- 任务：T-20261215-s3-spin-4-spin-fn-for-spun-pipeline · 完成返工三 S7/S8/F15-F17、B1-B3 与随单订正 #1-#10 编码与 89/89 探针验证（17747a
- 当前阶段：IMPLEMENTING（编码与自检）
- 分支与最新提交：orch/T-20261215-s3-spin-4-spin-fn-for-spun-pipeline @ 749a7dad

## 2. 完整背景与具体现象

返工第 3 轮已按用户 Q5 裁定与修复卡 v2（docs/plan/2026-12-16_s3_spin_4_rework3_scope_audit_and_fix.md）全量实施 S7/S8/F15/F16/F17、B1～B3 统一蓝图视图及随单订正 #1～#10，提交 17747af93 经 89/89 独立留出探针、18/18 返工三专项探针、32/32 spin_template_tests、c99_diff 双端 64/32 对拍与 patch_census 全零增量验证通过。但在运行 node tools/orchestrator.ts verify 时，Preflight 第 6 项 impact_scan 报出 1 组（2 个文件）预测清单之外的既有基线语料诊断变化：compiler/tests/spec_corpus/E0104/E0104-N2/{case.jn,case.jni}。根因完全清晰：该用例（台账 D94）的 case.jni 声明 impl W<([]u8)?> { pub fn f }，而 case.jn 实现 impl W<[](u8?)> { pub fn f }——二者是不同 impl，依 surface/02 §1 本应同时报 E0104（蓝图 W<([]u8)?>.f 缺实现）与 E0115（.jn 中 pub fn W<[](u8?)>.f 未在 .jni 声明）。develop 基线上只报 E0104 未报 E0115，是因为 blueprint_signature.ts 此前将 ([]u8)? 与 [](u8?) 碰撞为同键 []u8? 而漏报 E0115；返工二已将 blueprint_signature.ts#implKeyOf 统一复用 sema/type_subst.ts#canonicalImplTargetKey，本轮 F17 对 canonicalImplTargetKey 的 6 类复合类型做括号化消歧后，implKeyOf 自动不再碰撞，于是 E0104-N2 补齐了原本漏报的 E0115。因触及既有非 @spin fn 基线语料的预期诊断，按编排规则停单请裁定。

## 3. 实测证据与影响面

提交：17747af93（工作区干净）。1) node tools/orchestrator.ts verify（473.3s，退出码 2）：Preflight 第 6 项 impact_scan 仅报出 2 处预测外变化——compiler/tests/spec_corpus/E0104/E0104-N2/case.jn（基准 1 错 [E0104_MISSING_FUNCTION_IMPLEMENTATION@7:7] → 当前 2 错 [E0115_PUB_ITEM_NOT_IN_BLUEPRINT@10:7, E0104_MISSING_FUNCTION_IMPLEMENTATION@7:7]）与 E0104-N2/case.jni（同）；其余全量 3600+ 语料零预测外变化；patch_census 7 列严格 +0（108/45/7/214/173/39/13）。2) cd compiler && node tools/spec_corpus.ts --only=E0104 确认 E0104-N2 仅因多出 E0115 未通过（expect: E0104，实际: E0115, E0104）。3) 本单全部专项验证已绿：docs/tests/2026-12-15_s3_spin_4_spin_fn_for_spun_pipeline_probes/run_probes.mjs 实测 89/89（h01～h49 与 p01～p40 全符）；18/18 返工三新增探针全过；spin_template_tests.ts 32/32 全过；c99_diff --filter spin_template 2/2（含新增 S7/S8 跨模块配对包 G8:spin_template:paired_pkg，jrt + C99 64/32）；spec_corpus --only=E0114,E0115 92/92；spec_corpus --only=E0355,E0521 48/48；tsc --noEmit 0 错误；bound_entry_guard / lower_import_guard 0 违规。

## 4. 备选方案详细对比

- **（推荐）认可同源补齐的 E0115 修复：保持 canonicalImplTargetKey 单一真值源不加特判，更新 E0104-N2/case.jn 期望为 E0104, E0115 并在任务日志 impact-predict 登记 E0104-N2 两个路径，随后重跑 verify 52/52 与 --cross-check 收官**（选项 A）：优：完全符合 surface/02 §1（E0104-N2 的 case.jn 确实写了未在 .jni 声明的 pub fn f，本应同时报 E0104 与 E0115）；保持 canonicalImplTargetKey 单一真值源零临时兼容分叉，顺手彻底关闭 blueprint_signature.ts#implKeyOf 的可空切片键碰撞漏报。缺：需修改 1 条既有非 @spin fn 基线语料 E0104-N2/case.jn 的 // expect 行并登记 impact-predict。
- **严守零既有语料变更边界：在 canonicalImplTargetKey 增加兼容开关由 blueprint_signature.ts#implKeyOf 暂沿用旧无括号键，保持 E0104-N2 仍仅报 E0104 且 impact_scan 零变化，将 blueprint_signature.ts 漏报 E0115 留待后续单处理**（选项 B）：优：零既有语料修改、impact_scan 零预测外变化，严格不改变非 @spin fn 路径的既有诊断。缺：在单一真值源 canonicalImplTargetKey 中引入临时旧 bug 兼容分支（需后续登记退场），且暂时保留 blueprint_signature.ts 已知的 E0115 漏报。

## 5. 操作指令与全文路径

- 决策单全文：docs/orchestrator/batches/B-20261215-s3-spin-4/decisions/T-20261215-s3-spin-4-spin-fn-for-spun-pipeline_Q6.md
- plan.md 索引：docs/orchestrator/batches/B-20261215-s3-spin-4/plan.md §5
- 终端命令（可直接复制）：

    node tools/orchestrator.ts decide T-20261215-s3-spin-4-spin-fn-for-spun-pipeline --choice A --note "简短说明"

## 拍板记录

- 选择：A（resume）
- 说明：按推荐
- 拍板人：human，2026-12-16 12:08:05 +09:00
