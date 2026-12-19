# T-20261218-front-r2a-canonical-module-q5-q8 · 决策单 Q6：返工上限 · 返工 5 复核不通过，待用户裁定。上轮的 H3、H4 已根本修好，没有发现内存或类型缺陷；原有 291 格（20 格期望

- **卡点类型：** REWORK_LIMIT（🔴 熔断）
- **状态：** 已拍板
- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5

## 1. 任务定位

- 批次：B-20261218-front-r2-two-phase-ast
- 任务：T-20261218-front-r2a-canonical-module-q5-q8 · 返工 5 复核不通过，待用户裁定。上轮的 H3、H4 已根本修好，没有发现内存或类型缺陷；原有 291 格（20 格期望
- 当前阶段：ACCEPTING（独立验收与对齐基准）
- 分支与最新提交：orch/T-20261218-front-r2a-canonical-module-q5-q8 @ bce7360c

## 2. 完整背景与具体现象

Q5=A 有两项要求：对外类型的 == 必须写进蓝图，只豁免目标含 .jn 私有类型的写法；对外视图要保留“该类型已有显式 Eq”的信息（R03 §1.5 IT-8）。返工 5 主体已落实，H3、H4 也已根本修好，但各漏一种写法。第一种：蓝图有公开 trait，默认体带 @operator("==")，.jn 写空块 impl Df for W<K>（K 私有）。对外视图的标记只认私有 trait 或 impl 块里直接写出的 ==，没有查公开 trait 的声明，下游因此不知道 W 已有显式 ==。第二种：.jn 写 impl Tx<K> for P，P 对外、只有 trait 实参 K 私有。R05 §1 仍保留“Trait 实参含私有类型则豁免”，与 R03 §1.2 新写的“全程序至多一个 == 提供者”冲突，实施方照 R05 原句放行。这两处与前几轮同属一类：对外视图剥掉私有 impl 后，下游少了判定所需的信息。返工已到第 5 轮，所以请您定是再修一轮还是先收尾。

## 3. 实测证据与影响面

第一种：V02、V04、V07、V31、V33 待验零诊断，基线报 E0339；V32 待验零诊断，基线报 E0515；单模块对照 V34 正确报 E0339。放行后 jrt 与 C99 都按逐字段比较执行，没有见到错误结果。第二种：V35（== 有 IO，用在循环 invariant 里）待验零诊断，基线报 E0801；V36 下游比较两个相同的值得到假，V12 零诊断，这两格基线相同；V13 能报 E0115，但多报一个 E0339。都不是内存或类型缺陷，soundness_defects 记 0。已验证修法：在 canonical_merge.ts 的标记收集和 blueprint_signature.ts 的 E0115 判定中计入公开 trait，并让标记只在目标含私有类型时收集；临时副本里 canonical_module_tests 34/34，相关 57 格探针不符 0，没有跑全量回归。主控 regress 52/52、impact_scan 预测外 0、fuzz 375481010 / 375481011 健全性缺陷 0。报告：docs/tests/2026-12-19_front_r2a_canonical_module_q5_q8_acceptance_rework.md

## 4. 备选方案详细对比

- **再返工一轮，只按已验证的位置小改，并确认：对外类型的 == 即使只有 trait 实参是私有类型，也要写进蓝图（推荐）**（选项 A）：优点：Q5 的两项要求落全，改动很小且修法已验证，不带着已知回退合入。代价：多一轮实施、全量回归和复核；R05 §1 与 R15 的 E0115 行要补一处例外。
- **登记两处台账，交给手动单 T-20261219-front-r2a-post-provider-debt-design，本单直接收尾**（选项 B）：优点：R2a 可以马上合入，该手动单的范围已写明要包含下游看不见的 impl，可以一次理清。代价：缩小了 Q5 已确认的范围，合入后这类程序会漏报 E0339、E0515 和 E0801，直到后续单修好；R05 与 R03 的冲突也暂时保留。
- **暂停本单**（选项 C）：优点：可以先完成提供者规则的整体梳理再回来。代价：该手动单要求 R2a 先合入才能启动，需要调整顺序；R2b、R2c 继续等待，D350、D513、D515、D524 也不能关闭。

## 5. 操作指令与全文路径

- 决策单全文：docs/orchestrator/batches/B-20261218-front-r2-two-phase-ast/decisions/T-20261218-front-r2a-canonical-module-q5-q8_Q6.md
- plan.md 索引：docs/orchestrator/batches/B-20261218-front-r2-two-phase-ast/plan.md §5
- 终端命令（可直接复制）：

    node tools/orchestrator.ts decide T-20261218-front-r2a-canonical-module-q5-q8 --choice A --note "简短说明"

## 拍板记录

- 选择：B（resume）
- 说明：同意按 B 直接收尾：R2a 零健全性缺陷且 819 格全绿，将两处公开 trait 默认 == / 仅 trait 实参私有边角正式登记台账，连同 D528/D529/G-66 统一交由紧随其后的手动单 T-20261219-front-r2a-post-provider-debt-design 从结构上根治
- 拍板人：human，2026-12-19 15:56:34 +09:00
