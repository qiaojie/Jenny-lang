# T-20261210-std-found-2a-generics-invariant · 决策单 Q1：规范裁定 · 完成 Std-Found-2a 第 0 步设计卡（8 项根因、全仓触点矩阵、14 条 FC 防线与零变化 impact-

- **卡点类型：** SPEC_RULING（🟠 决策门）
- **状态：** 已拍板
- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5

## 1. 任务定位

- 批次：B-20261210-std-found-2
- 任务：T-20261210-std-found-2a-generics-invariant · 完成 Std-Found-2a 第 0 步设计卡（8 项根因、全仓触点矩阵、14 条 FC 防线与零变化 impact-
- 当前阶段：STEP0_IMPL（第 0 步：写设计卡）
- 分支与最新提交：orch/T-20261210-std-found-2a-generics-invariant @ deb71aa2

## 2. 完整背景与具体现象

本单交接单第 2 项（D416）要求“同步确保 jenny run <entry.jni> 在 jrt 侧仅收集入口模块自身的 BlueprintTestBlock，不混跑被导入依赖包的测试块”（源自 2026-12-08 标准库差距报告，当时 C99-2b 默认仅跑入口测试）。但 2026-12-09 合入的 C99-P1b（提交 9dfece67）反向将 C99 tests 模式默认口径改为“全依赖 blueprintFiles（按 AST 身份去重）”以对齐当时 jrt，并在 E49 与 E50 锁死了双端全依赖条数一致的硬断言。若仅按本单字面把 jrt 改为仅入口收集而不动 C99，将直接击穿 E49（jenny test --backend=js 与 --backend=c99 名称列表对拍）与 E50（jrtPass === c99Res.passed）；反之若双向翻转回仅入口默认，将推翻 C99-P1b 的 P2-B 既有口径；若放弃本单该要求，又会缩小已确认交接单范围。请裁定 jenny run / jenny test 的默认蓝图测试收集口径。

## 3. 实测证据与影响面

1) 交接单 docs/handoff/T-20261210-std-found-2a-generics-invariant.md 第 2 项明确要求 jrt 侧 jenny run <entry.jni> 仅收集入口模块自身 BlueprintTestBlock；2) 基线 develop（6a239535）中 compiler/src/jenny_cli.ts:1030 将 jenny test --backend=js 直接透传至 cmdRun，compiler/tests/c99/p1b_codegen_tests.ts:850-914（P2B_E0339-P54_blueprint_tests_parity_and_dedup）硬断言 E0339-P54 默认跑 2 条、菱形导入跑 3 条、且 jenny test --backend=js 与 --backend=c99 测试名完全一致，compiler/tools/c99_diff.ts:2106 硬断言 c99Res.passed === jrtPass；3) 实测在 6a239535 下对导入 std.cmp 的下游 .jni（d416.jni）跑 jenny run 时 jrt 混跑 13 项（含 std.cmp 12 项），跑 jenny test --backend=c99 时因混编 std/cmp/mod.jni 测试块内的私有辅助函数 mod10 直接报 [C_COMPILE_FAILED] 未声明函数 jn_fn_cmp_mod10_edcf3c807aacee9b。

## 4. 备选方案详细对比

- **（推荐）jrt 与 C99 双端统一默认仅收集入口模块自身蓝图测试（entryOnly=true），保留全依赖可选开关**（选项 A）：优点：完全满足 Std-Found-2a 交接单第 2 项，保持 jrt/C99/jenny run/jenny test 四处口径完全一致，且天然根除下游 .jni 导入含私有测试辅助函数的库（如 std.cmp）时 C99 测试编译失败的问题；代价：需同步将 p1b_codegen_tests.ts:850-914 默认对拍断言调整为 1 条（保留显式 entryOnly: false 下的 2 条与菱形 3 条回归锁）、同步 c99_diff.ts 仅入口口径及 E0339-P54 注释。
- **维持 C99-P1b 全依赖默认口径，本单仅修 D416 辅助 struct 导入作用域并在 jrt 补可选 entryOnly 开关**（选项 B）：优点：零改动 p1b_codegen_tests.ts、c99_diff.ts 与 E0339-P54，严格沿用 C99-P1b 已验收的 P2-B 默认口径；代价：缩小本单交接单第 2 项（jenny run 仍混跑被导入包的全部测试），且下游 .jni 导入 std.cmp 跑 jenny test --backend=c99 的私有辅助函数编译失败需另立台账单修。
- **暂停本单，等待整体重新评估蓝图测试运行模型**（选项 C）：优点：给测试收集规则留出额外设计时间；代价：阻塞批 B 的 Std-Found-2a 与后续 Std-Found-2b（P-42）以及首批正式版标准库建设。

## 5. 操作指令与全文路径

- 决策单全文：docs/orchestrator/batches/B-20261210-std-found-2/decisions/T-20261210-std-found-2a-generics-invariant_Q1.md
- plan.md 索引：docs/orchestrator/batches/B-20261210-std-found-2/plan.md §5
- 终端命令（可直接复制）：

    node tools/orchestrator.ts decide T-20261210-std-found-2a-generics-invariant --choice A --note "简短说明"

## 拍板记录

- 选择：A（resume）
- 说明：按推荐
- 拍板人：human，2026-12-10 15:39:30 +09:00
