# T-20261215-s3-spin-4-spin-fn-for-spun-pipeline · 决策单 Q4：健全性红线 · 第 2 轮验收仍有健全性缺陷（2 个）

- **卡点类型：** SOUNDNESS_REDLINE（🔴 熔断）
- **状态：** 已拍板
- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5

## 1. 任务定位

- 批次：B-20261215-s3-spin-4
- 任务：T-20261215-s3-spin-4-spin-fn-for-spun-pipeline · 第 2 轮验收仍有健全性缺陷（2 个）
- 当前阶段：IMPLEMENTING（编码与自检）
- 分支与最新提交：orch/T-20261215-s3-spin-4-spin-fn-for-spun-pipeline @ 3fa52ef8

## 2. 完整背景与具体现象

已返工 1 轮（基础自动额度 1 轮，返工总上限 3 轮）；第 2 轮验收仍存在本单健全性缺陷（验收线退回（含健全性缺陷 2 个，自主返工））。复核轮仍有本单健全性缺陷 2 个，按健全性红线必须交用户裁定。

## 3. 实测证据与影响面

S5/S6/F11：模板身份改为“模块 + impl 完整目标模式 + 方法名”（可复用 implId），byKey、bpContractsByKey、byFnObj、实例符号、instantiatedTemplateKeys 统一用同一把键（探针 h32～h36）。
F12：E0521 的可见性表与 effVis 改用同一把键，按接收者具体类型选中 impl，消除漏报 h41 与误报 h42。
F13：编织器取 impl 实参时处理 recvDicts: true（由 recvTy 与目标模式匹配求出），关联函数用已定型的 implArgs 代换目标类型（h37～h39）。
F14：多级关联投影 T.It.Item 每一级都按约束 trait 消歧（h40、语料 E0211-P14 蜕变样本）。
删除 resolveTemplateForFn 的两条按名字兜底路径，或改为报内部错误。
补测试：h32～h42 的形态进 spec_corpus 或专项测试，S5/S6 同时进 c99_diff；为存活变异 MB1、MB3、MB6、MB8 各补一条能击杀的用例，MB5 若确属重复逻辑则删掉一份。
订正日志 §16.1 的行数与“全部根本解决”表述。
编码前先写结构方案，列出所有以头名或方法名为键的位置，经用户确认后再动手。

## 4. 备选方案详细对比

- **A（推荐）：按建议处理后续跑**（选项 A）：编排器带着你的说明回到暂停前的阶段继续（保留会话与现场）。
- **B：终止本单**（选项 B）：任务置为终止，保留 worktree 与日志供排查；之后可 abort --cleanup 清理。
- **C：暂停，等你人工处理**（选项 C）：不改变任何内容，任务保持暂停；人工处理完用 retry 续跑。

## 5. 操作指令与全文路径

- 决策单全文：docs/orchestrator/batches/B-20261215-s3-spin-4/decisions/T-20261215-s3-spin-4-spin-fn-for-spun-pipeline_Q4.md
- plan.md 索引：docs/orchestrator/batches/B-20261215-s3-spin-4/plan.md §5
- 终端命令（可直接复制）：

    node tools/orchestrator.ts decide T-20261215-s3-spin-4-spin-fn-for-spun-pipeline --choice A --note "简短说明"

## 拍板记录

- 选择：A（resume）
- 说明：已按验收线复核 PASS_WITH_NOTES 确认结构设计卡 v3（docs/plan/2026-12-16_s3_spin_4_rework2_structural_design.md，评审记录见同目录 2026-12-16_s3_spin_4_rework2_design_review.md，请随本单提交并写入任务日志）。用户裁定 R5=A（2026-12-16）：pub/pkg @spin fn 模板内裸头静态关联成员（如 Box.ps()）采用两阶段 E0521 精确检查——定义处全部候选不可见立报 E0521，公私候选并存时定义处放行、实例化后对所有带 inst.callee.fn 的节点（含嵌套 @spin fn 与 @operator）复查可见性报 E0521；同批修订 R19 §5.3 与 R15 E0521 条文并跑 diag-sync；decl_index.ts constMethodBodies 不扩本单，在日志需留意事项登记待核查。请严格按设计卡 v3 全量实施：先在 3fa52ef84 上建探针锁绿（R10 8形态+N1）与跑红（h32-h42+R1/R3-R9/N2），改后原67格+新增探针全过，在导出副本自证击杀 MB1/MB3/MB6/MB8，订正日志 §16.1 实测行数与首轮 F4 修法性质，逐号回填 FC-R1a～FC-R8 文件:行号。
- 拍板人：human，2026-12-16 09:12:38 +09:00
