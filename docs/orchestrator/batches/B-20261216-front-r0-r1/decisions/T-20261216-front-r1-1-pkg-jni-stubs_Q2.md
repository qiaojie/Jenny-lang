# T-20261216-front-r1-1-pkg-jni-stubs · 决策单 Q2：健全性红线 · 返工修好了首轮点名的全部写法，但同一根因在 .jni 的 jenny_test 段仍让 E0801 漏报（探针 H10，

- **卡点类型：** SOUNDNESS_REDLINE（🔴 熔断）
- **状态：** 已拍板
- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5

## 1. 任务定位

- 批次：B-20261216-front-r0-r1
- 任务：T-20261216-front-r1-1-pkg-jni-stubs · 返工修好了首轮点名的全部写法，但同一根因在 .jni 的 jenny_test 段仍让 E0801 漏报（探针 H10，
- 当前阶段：IMPLEMENTING（编码与自检）
- 分支与最新提交：orch/T-20261216-front-r1-1-pkg-jni-stubs @ 389f4bc0

## 2. 完整背景与具体现象

本单按决策 Q1 选项 A 修复 D498：检查配对模块的 .jni 时，编译器因缺少 .jn 函数体的泛型实例化信息而误报 E0204。首轮修法是在 .jni 这一遍跳过 .jn 函数体的析构效果，结果这一遍得到的效果集不完整，而规约纯度检查（compiler/src/verify/spec_purity.ts 的 checkSpecPurity）仍把它当完整集合使用，于是 .jni 里的循环规约漏报 E0801，首轮因此退回。

返工在 compiler/src/sema/check.ts 的 checkModuleReport 里加了一处补查 bpSpecTargets，用 .jn 遍的完整效果集再查一次配对蓝图。它只覆盖 .jni 声明区里带默认方法体的 trait。.jni 的测试区（jenny_test 段）同样可以写带 invariant 的循环（R05 §2.1），但 .jn 遍看不到这一段，所以漏报仍在。R01 §3.1 与 R05 §2.2 要求所有循环规约都是无副作用的纯表达式，违者报 E0801。

这是同一根因第二轮出现，按铁律 5 和验收 SOP §5 第 4 条，不能再自动返工，需要您决定修法。影响范围：规约在运行期擦除，不影响内存安全和程序行为；风险是有副作用的函数被当作合法规约，jenny verify 的前提会失真。

## 3. 实测证据与影响面

1. 未通过项：探针 H10（jenny_test 段内的循环 invariant 调用 pred，pred 的 .jn 体经泛型实例化析构带 IO 钩子的类型）。merge-base 4999cbd3 基线从 case.jn、case.jni 两个入口都报 E0801；待验提交 c40c7bfe 两个入口都零诊断。对照 H13（pred 直接调用 io.println）两版都报 E0801，说明测试区本来就受这条规则约束。
2. 已修好：首轮点名的 H01、H03、H04、H05、H06 都报 E0801，H02 不误报；返工自带的 3 处修法经撤回变异均会让测试变红。
3. 门禁：regress 52/52、catalog 一致、impact_scan 预测外 0、种子 889837004 的 fuzz 缺陷 0。现有语料没有覆盖 jenny_test 段内的循环规约，所以全绿也照不出来。
4. 夹具迁移（新增 623 个 .jni）首轮已核对合格，返工没有改动任何语料。
5. 结构修法原型（仅在临时副本试验，未提交）：.jni 各段的规约检查推迟到两侧都查完，统一用 .jn 遍的完整效果集执行，并删除 bpSpecTargets。实测 H01～H06、H08～H14 全部符合期望，tsc 0 错误，spec_corpus run 3531/3531，dropeff_tests 全过，p1a_lower_tests 63/63。没有跑全量 regress、impact_scan 与 fuzz。
6. 完整记录见 docs/tests/2026-12-16_front_r1_1_pkg_jni_stubs_acceptance_rework.md。

## 4. 备选方案详细对比

- **（推荐）退回实施线，按已试过的结构修法改**（选项 A）：优点：让 .jni 所有位置的规约都用完整效果集检查，从源头消除漏报，并去掉这次加的单点补查；改动集中在 compiler/src/sema/check.ts 与 compiler/src/check_file.ts，都在 Q1 选项 A 已允许的文件内；临时副本上的定向测试与全量规范语料已通过。缺点：再多一轮实施与验收；触及 check_file.ts，验收回归要升档为 regress --full，耗时更长；原型还没跑全量回归。
- **先写结构设计卡，核对后再编码**（选项 B）：优点：严格按“同类问题连续两轮先写结构方案”执行，可以把规约检查与效果集的关系一次写清，也能一并考虑 D500、D501。缺点：多一道设计与核对，R1-2 要等更久；修法已有可行原型，设计卡的新增价值有限。
- **撤回本单全部编译器改动，只合入夹具迁移**（选项 C）：优点：夹具迁移已核对合格，可以较快合入，本单不再改编译器，也就没有新增漏报。缺点：等于改回 Q1 的原选项 B，要撤下 E0204-P32/sub.jni 并列为豁免；D498 的误报继续存在，R1-2 开启 Q6 检查时会撞上这个豁免文件，仍须先修 D498；也要一轮实施与复核。

## 5. 操作指令与全文路径

- 决策单全文：docs/orchestrator/batches/B-20261216-front-r0-r1/decisions/T-20261216-front-r1-1-pkg-jni-stubs_Q2.md
- plan.md 索引：docs/orchestrator/batches/B-20261216-front-r0-r1/plan.md §5
- 终端命令（可直接复制）：

    node tools/orchestrator.ts decide T-20261216-front-r1-1-pkg-jni-stubs --choice A --note "简短说明"

## 拍板记录

- 选择：A（resume）
- 说明：按复核报告§7结构修法：将.jni各段规约纯度检查推迟到两侧查完后统一用.jn遍完整效果集执行，删除bpSpecTargets补丁并补齐H10-H12常驻测试
- 拍板人：human，2026-12-16 23:42:24 +09:00
