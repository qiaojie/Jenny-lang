# T-20261215-fvm-5-vacuity-check-deny-vacuous · 决策单 Q1：范围变更 · 完成 FVM-5 第 0 步全仓触点扫描与设计卡落盘（0aa24b96c），但实测发现现行 fv/adt.ts 尚不支持

- **卡点类型：** SCOPE_CHANGE（🟠 决策门）
- **状态：** 已拍板
- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5

## 1. 任务定位

- 批次：B-20261215-fvm-5
- 任务：T-20261215-fvm-5-vacuity-check-deny-vacuous · 完成 FVM-5 第 0 步全仓触点扫描与设计卡落盘（0aa24b96c），但实测发现现行 fv/adt.ts 尚不支持
- 当前阶段：STEP0_IMPL（第 0 步：写设计卡）
- 分支与最新提交：orch/T-20261215-fvm-5-vacuity-check-deny-vacuous @ a4febaee

## 2. 完整背景与具体现象

FVM-5 交接单 §2.2 第 2 条与 §4 第 2.3 条明确要求“返回类型 -> never 函数豁免查询 ②”并在真实 Z3 健全性套件 E52 中验证，但现行主线 develop @ 2b829d49a（HEAD 0faec0573）的 formal_verifier_mvp_design.md §1.2（Tier V-Core-MVP）与 compiler/src/fv/adt.ts 尚未支持 never 类型。现行代码在 vir_lower.ts:2475 调用 adt.ts#lowerTypeToVir，遇到 -> never 直接失败关闭报 FV_UNSUPPORTED_CONSTRUCT（退出码 1），导致端到端 .jn 测试无法进入空洞检测阶段；同时 adt.ts 未列在交接单 §1 允许修改的 7 文件清单内（仅列 types/vir/loop_cut/vcgen/smt_emit/solver_proc/index.ts）。核查并行批 B-20261215-s3-spin-4 交接单（L24–26）与本批 batch.json regress_affecting_paths，S3-Spin-4 不会触碰 adt.ts（仅可能触碰 vir_lower.ts / call_graph.ts），且改 adt.ts 不触发全量回归回退。请在“放开最小改动 adt.ts 以端到端支持 -> never”与“严守原 7 文件清单、E52 改用合成 VirFn 测 -> never 豁免”之间拍板。

## 3. 实测证据与影响面

1) 现行只读实测：含 @verify("contracts") fn diverge_with_ensures(x: i64) -> never ensures false { while true invariant true {} } 的探针通过 jenny check（0 诊断），但 jenny verify 在 compiler/src/fv/adt.ts:1080-1084（lowerTypeToVir）返回 status="unsupported"、exitCode=1、code="FV_UNSUPPORTED_CONSTRUCT"（信息：FVM-3a 暂不支持类型 `never`）。2) 穷尽分支实测检索：全仓 compiler/src/fv/ 中 VirType 的无 default 穷尽 switch 仅位于 adt.ts（L526 mangleVirTypeKey、L1215 virTypeEquals、L1255 defaultVirValue）与 smt_emit.ts（L58 sortOfType），vir_lower.ts 与 call_graph.ts 均无 VirType 穷尽 switch，因此仅扩展 adt.ts 约 25 行 + index.ts 入口校验 validateNeverReturnOnly（对形参/局部变量/被调返回值/表达式含 never 报 FV_UNSUPPORTED_CONSTRUCT）即可在不触碰 vir_lower.ts 与 call_graph.ts、与 S3-Spin-4 保持物理 0 文件重叠的前提下端到端支持 -> never 顶层返回类型。3) 基线实测：E8/E19/E37/E38/E43/E51/E52 7/7 全绿（E51 24/24，E52 69/69，37.4s），--catalog 314/314 一致，docs_audit 退出码 0，Z3 5.4.1。

## 4. 备选方案详细对比

- **(推荐) 允许本单增量改动 compiler/src/fv/adt.ts（约 25 行），端到端支持顶层 -> never 返回类型并在 E52 跑真实 .jn 用例**（选项 A）：优点：完整兑现交接单 §2.2 与 §4 第 2.3 条的端到端 -> never 豁免验证（同时测 requires 矛盾与豁免查询 ②），仍不改 vir_lower.ts / call_graph.ts，与并行批 S3-Spin-4 保持物理 0 文件重叠且不触发全量回归；复合类型与非返回位 never 在 adt.ts 与 index.ts 严格失败关闭。缺点：比交接单 §1 原清单多改 1 个文件（adt.ts），并在 Tier V-Core-MVP 增量放开顶层 -> never 返回类型。
- **严守交接单 §1 原 7 文件清单不碰 adt.ts，E52 改用合成 VirFn + 真实 Z3 验证 -> never 豁免，端到端 .jn 支持留待后续单**（选项 B）：优点：100% 不偏离交接单 §1 原文件清单与 Tier V-Core-MVP 类型表。缺点：端到端 jenny verify foo.jn 对真实 -> never 函数仍报 FV_UNSUPPORTED_CONSTRUCT，相当于缩小了交接单 §4 第 2.3 条的端到端验收覆盖。
- **暂缓本单，待进一步评估后再推进**（选项 C）：优点：不立即扩大范围也不缩小验收面。缺点：暂停 FVM-5 推进节奏。

## 5. 操作指令与全文路径

- 决策单全文：docs/orchestrator/batches/B-20261215-fvm-5/decisions/T-20261215-fvm-5-vacuity-check-deny-vacuous_Q1.md
- plan.md 索引：docs/orchestrator/batches/B-20261215-fvm-5/plan.md §5
- 终端命令（可直接复制）：

    node tools/orchestrator.ts decide T-20261215-fvm-5-vacuity-check-deny-vacuous --choice A --note "简短说明"

## 拍板记录

- 选择：A（resume）
- 说明：按推荐
- 拍板人：human，2026-12-15 18:20:55 +09:00
