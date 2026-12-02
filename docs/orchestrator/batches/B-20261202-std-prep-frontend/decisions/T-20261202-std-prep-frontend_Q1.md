# T-20261202-std-prep-frontend · 决策单 Q1：规范裁定 · 第 0 步核对结论：D339 与 D340 #1、#3 的方案方向和触点基本完整，可以放行，但要补几处同步和验证。D34

- **卡点类型：** SPEC_RULING（🟠 决策门）
- **状态：** 已拍板
- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5

## 1. 任务定位

- 批次：B-20261202-std-prep-frontend
- 任务：T-20261202-std-prep-frontend · 第 0 步核对结论：D339 与 D340 #1、#3 的方案方向和触点基本完整，可以放行，但要补几处同步和验证。D34
- 当前阶段：IMPLEMENTING（编码与自检）
- 分支与最新提交：orch/T-20261202-std-prep-frontend @ 7c04f767

## 2. 完整背景与具体现象

D340 #2 要求：门面 mod.jn 私有 import 子模块后，子模块里的 Trait impl 不得泄漏给只 import 门面的外部包（交接单『用户已定』第 3 条；P-36 附录 B 中的 M1/M2 并入 D340）。现行规范只有 surface/02 §4.3『pub import 伴随可见性』一条正向条文，没有 Trait impl 何时可见、何时不可见的一般规则，提案也没有给出精确规则。实施方设计卡（任务日志 §0.3-4 D340 #2）在 package.ts 新增 buildVisibleImplFilter，规定外部模块的 Trait impl 只在以下四种情况可见：① impl 所在模块被直接 import，或经无花括号 pub import 整体重导出；② 该 Trait 经花括号 pub import 重导出；③ 宿主类型经 pub import 重导出，且 impl 位于该类型的声明或重导出模块；④ Trait 是内建 Eq、Ord、Hash、Default、Clone。其余一律屏蔽，调用报 E0339。设计卡把『待用户裁定项』写成『无』，也没有安排规范条文。

## 3. 实测证据与影响面

① 作用范围超出用户裁定：设计卡判定条件写的是 modKeyOf(f) !== targetMod.pkgModKey，即所有非本模块，也包括同一个包内的其他模块；用户裁定只针对『外部包调用点』。当前 package.ts:1466 collectImportedModules 对导入闭包是传递收集的，同包 A import B、B 私有 import C 时，C 的 Trait impl 今天在 A 中可用，改后会变为 E0339，属于新增拒绝。② 影响面超出方法调用：设计卡防线 FC-4 把过滤接进 decl_index.buildIndex 的 impls、traitImplMatch（Trait 约束满足）、opCands（运算符）、assocCands（关联类型）和 borrow_cfg 的 MethodSig、FlowImpl，相当于让约束满足也依赖调用点的可见范围；这与包级孤儿规则 E0513（next/01 §1.4）隐含的全局一致性前提有关，规范没有说明。③ 规则 ② 与 ④（Trait 可见则它的所有 impl 都可见、内建标准 Trait 永远可见）在任何规范卷里都没有条文。④ 设计卡的 impact-predict 只核对了多包 pub import 语料，没有核对同包传递导入的存量语料和 exec_tests。

## 4. 备选方案详细对比

- **（推荐）采纳四条可见性规则，但只用于跨包（impl 所在包不同于调用方的包）；同包模块之间维持现行传递可见。本单同批在 surface/02 §4.3 增补条文。**（选项 A）：优点：严格落在用户已定的『外部包』范围内，同包存量行为零变化，r01c 负例和 pub import 门面正例都能满足，规则有规范落点。缺点：同包和跨包的可见性口径不一致，以后若要统一还得再提案。
- **按设计卡原样采纳（所有非本模块都过滤，包括同包；约束满足、运算符、关联类型同口径），本单同批在 surface/02 增补完整条文，impact_scan 加 exec_tests 须证明存量 0 新增拒绝。**（选项 B）：优点：口径统一，接近 Rust『Trait 须在作用域内』的模型，以后不用再改。缺点：属于新增语言规则、扩大报错范围，可能打破同包存量写法；改动面和验收面都更大。
- **把 D340 #2 拆出本单另行提案，本单只做 D339、D340 #1、D340 #3（加上 D346 连带修复）。**（选项 C）：优点：本单不碰未定语义，可以马上进入编码。缺点：D340 不能整张关闭，私有 import 泄漏在 std 门面落地前须另排一单。
- **暂停本单，等可见性规则的提案定下后再开工。**（选项 D）：优点：规则先定再实现，最稳妥。缺点：阻塞 std Phase 1.1 的 G2 门禁和后续容器单。

## 5. 操作指令与全文路径

- 决策单全文：docs/orchestrator/batches/B-20261202-std-prep-frontend/decisions/T-20261202-std-prep-frontend_Q1.md
- plan.md 索引：docs/orchestrator/batches/B-20261202-std-prep-frontend/plan.md §5
- 终端命令（可直接复制）：

    node tools/orchestrator.ts decide T-20261202-std-prep-frontend --choice A --note "简短说明"

## 拍板记录

- 选择：A（resume）
- 说明：采纳四条可见性规则
- 拍板人：human，2026-12-02 20:11:45 +09:00
