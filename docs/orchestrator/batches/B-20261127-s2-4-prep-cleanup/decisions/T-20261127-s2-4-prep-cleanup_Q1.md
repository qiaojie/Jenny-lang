# T-20261127-s2-4-prep-cleanup · 决策单 Q1：预测外影响 · 完成 D127+D232 与 D289+D291 两组根本修复、39 条规范语料、运行级回归、台账 D301-D303 

- **卡点类型：** UNEXPECTED_IMPACT（🟠 决策门）
- **状态：** 已拍板
- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5

## 1. 任务定位

- 批次：B-20261127-s2-4-prep-cleanup
- 任务：T-20261127-s2-4-prep-cleanup · 完成 D127+D232 与 D289+D291 两组根本修复、39 条规范语料、运行级回归、台账 D301-D303 
- 当前阶段：IMPLEMENTING（编码与自检）
- 分支与最新提交：orch/T-20261127-s2-4-prep-cleanup @ 808c78fe

## 2. 完整背景与具体现象

两组实现（D127+D232 提交 cb917c15、D289+D291 提交 409e64c9）与文档台账收口（13c9ee84）已全部完成，41/41 全量回归、fuzz 3000（seed 228163000，0/0 健全性缺陷）、4 刀撤回变异与 preflight 机械检查（1/2/3/4/5/7/8）全部通过。但 preflight 第 6 项全仓 impact_scan（共比对 5732 文件，默认与 --allow-vnext 结果一致）返回退出码 2：检出 5 个未列入第 0 步 impact-predict 清单的 docs/tests/ 历史反例探针变化（library/、benchmarks/ 与 compiler/tests/spec_corpus/ 均为 0 变化）。按协作规则不擅自修改 impact-predict 绕过门禁，提请确认是否接受这 5 处变化并更新预测清单。

## 3. 实测证据与影响面

preflight 第 6 项（merge-base ec2eff7e → HEAD 13c9ee84）预测外 5 处（均为 docs/tests/ 历史反例探针，0 误报）：
1. [新增拒绝] docs/design/archive/v0.2-acceptance-probes/2026-11-24_s2_3_1b_brandless_cleanup_acceptance_probes/h13b_shadow_generic_renamed.jn（0→1 错，+ E0340@14:18）：该探针首行注释写明“与 H13a 同构，结论须一致（1 条 E0340）”，原 fnTypeidParams 旁路漏报显式 tid<str>()，本单唯一入口补齐后按探针原意报 E0340。
2. [其他诊断变化] docs/design/archive/v0.2-acceptance-probes/2026-11-24_s2_3_1b_brandless_cleanup_acceptance_probes/h13a_shadow_generic_named_document.jn（1→2 错，+ E0340@14:18）：同上，补齐显式 tid<str>() 的 E0340。
3. [其他诊断变化] docs/design/archive/v0.2-acceptance-probes/2026-11-15_spec_pending_markers_census_probes/a8_local.jn（3→4 错，+ E0305@4:41）：Box { v: new heap U { v: 1 } } 推断构造（ctorInst）同步补齐实例化点 E0305。
4. [其他诊断变化] docs/design/archive/v0.2-acceptance-probes/2026-11-22_p33_nonview_boxable_acceptance_probes/cases/h28.jn（1→2 错，+ E0305@3:15）：传递泛型别名 HB2<str>→HB<str>→heap str 补齐 E0305。
5. [其他诊断变化] docs/design/archive/v0.2-acceptance-probes/2026-11-22_p33_owned_boxable_probes/p02_boxed_body_leak.jn（2→3 错，+ E0305@6:40）：该探针原名即 p02_boxed_body_leak，补齐函数体实例化点 f(own u) 的 E0305。

## 4. 备选方案详细对比

- **A（推荐）：接受这 5 处 docs/tests/ 历史反例探针变化，授权更新 impact-predict 清单后重跑 preflight 进入独立验收**（选项 A）：改动范围：仅更新任务日志中的 impact-predict 5 条路径并提交，不改任何编译器代码；优点：5 处均为 D127 真实漏报收口且 library/benchmarks/spec_corpus 零变化，不丢已有全部实现与回归成果；代价：需你确认这 5 处变化符合预期。
- **B：暂缓放行，进一步逐条核查这 5 处历史探针的诊断口径**（选项 B）：优点：可在合入前复核每条新增诊断是否需要调整规则；代价：任务停在 HOLD 等待进一步指示。

## 5. 操作指令与全文路径

- 决策单全文：docs/orchestrator/batches/B-20261127-s2-4-prep-cleanup/decisions/T-20261127-s2-4-prep-cleanup_Q1.md
- plan.md 索引：docs/orchestrator/batches/B-20261127-s2-4-prep-cleanup/plan.md §5
- 终端命令（可直接复制）：

    node tools/orchestrator.ts decide T-20261127-s2-4-prep-cleanup --choice A --note "简短说明"

## 拍板记录

- 选择：A（resume）
- 说明：（无）
- 拍板人：human，2026-11-27 12:16:35 +09:00
