# T-20261118-user-op-call-design-review：评审“用户算符调用统一判定”结构设计卡 v1（只评审，不写代码）

- **来自 / 交给：** claude-acceptance → claude-code（用户 2026-11-18 裁定 `R1` 取 A：由 `claude-code` 评审）
- **分支和起点：** `D180`，起点是本文档所在的提交。设计卡的基准是 `develop` = `fabeacde`；`compiler/` 从那以后没有改动，可用 `git diff --stat fabeacde HEAD -- compiler` 确认为空
- **来由：** `D175`、`D176`、`D180` 连续三轮都是“算符调用没有走方法调用的检查”，触发 `AGENTS.md` §3 铁律 5。用户 2026-11-18 定走结构方案，设计卡由 `claude-acceptance` 起草。按 [实施 SOP](../rules/implementation_sop.md) §4.2，起草线不能自评，评审交给持有代码上下文的编码线。评审通过、用户确认后，编码另派，默认也交 `claude-code`。
- **必读：**
  - [设计卡](../plan/archive/user_op_call_unification_design.md) 全文；
  - [D176 / D177 验收报告](../tests/2026-11-18_d176_d177_acceptance.md) §4、§5；
  - 探针：[`2026-11-18_user_op_call_design_probes/`](../design/archive/v0.2-acceptance-probes/2026-11-18_user_op_call_design_probes/)，以及 [`2026-11-18_d176_d177_acceptance_probes/`](../design/archive/v0.2-acceptance-probes/2026-11-18_d176_d177_acceptance_probes/) 的 `h1`、`h1m`、`k1_d179_slice_param`；
  - 台账 `D175`、`D176`、`D179`、`D180`、`D181`（`docs/tests/2026-11-06_r15_deferred_issues.md`）；
  - [实施 SOP](../rules/implementation_sop.md) §4.1 第 7 条、§4.2；[编译器架构图纸](../rules/compiler_architecture_guide.md) §1。
- **已定事项（不再讨论）：** 设计卡 §9 的 `R1`～`R4` 用户 2026-11-18 均取 A：
  - `R1`：由 `claude-code` 评审；
  - `R2`：只收口检查器，下游三处另登记台账；
  - `R3`：成对同构矩阵做成工具并进 `regress`；
  - `R4`：排在 `D174` 之前。

## 要做什么

对照 `HEAD` 的代码逐项核对设计卡，在设计卡末尾追加 **“附录 A：第 1 轮评审（`claude-code`）”**，不改正文。

附录 A 先给结论：**通过 / 小修后通过 / 需修订**。然后逐条列意见，分 `M`（必须改）和 `m`（建议改）两级。每条都写依据：`文件:行号`、命令和原样输出，或探针的实测结果。

**评审要回答的问题：**

1. **现状断言属实吗？**
   - §1.2 每个 `文件:行号` 都要逐个打开核对；
   - §1.3 的探针要在 `HEAD` 上用 `vrun.ts`（`docs/design/archive/v0.2-acceptance-probes/2026-11-17_s2_2_exit_fixes_acceptance_probes/vrun.ts`）重跑，结果原样贴进附录；
   - §1.1 的规范引文逐字核对。
2. **站点清单全吗？**
   - 自己 `grep` 一遍。凡是回答“这个接收者有没有某个用户算符”或“用户算符的签名是什么”的代码，都要在 §1.2 表里，包括 `findTraitBoundOperator`、`explicitEqFor`、`satisfiesTrait` 的 `Eq` 分支、`validateOperatorMethod`；
   - 漏掉的列成 `M` 项，并说明这一处要不要并入 `opCallOf`。
3. **§3.1 抽取能做到行为不变吗？** 成员分支 `:3553`～`:3609` 依赖不少闭包变量：`bt`、`bt0`、`recvKey`、`expected`、`instUndet`、`e`。请逐一说明 `memberCallSig` 的签名是否装得下：
   - 需要多传什么参数；
   - `noteCall` 的优先级与冲突检查会不会因为算符站点不写注解而改变；
   - 方法级类型形参的实例化（`instantiateSig`）对算符是不是恒为空。规范的签名形态是 `(self, rhs: Rhs)`，请核对声明处有没有拒绝 `@operator` 方法带类型形参；如果没有拒绝，要写明 `opCallOf` 怎么处理。
4. **§3.3 的改写有没有新的失败关闭缺口？** 重点核对以下几处：
   - **一元 `synth`：** 找不到提供者时返回 `null`。会不会触发“覆盖不变式不成立——decl_check 未报错，但值位置的表达式没有类型”这一内部断言？防线第 1 条要求先报 `E0339`，核对报错和返回 `null` 的先后顺序在所有调用路径上都成立，尤其是 `synth` 被单独调用、不经过 `checkRulesAt` 的路径；
   - **`candidateSupports*` 改用 `opCallOf`：** 只用候选名构造 `TypeName`（没有 `declKey`）时，`recvBucketOf` / `selectOpProvider` 能不能找到同名异源的类型？找不到的话，给出正确的构造方式；
   - **`synth` 与 `checkRulesAt` 都会调 `opCallOf`：** `E0515` 依赖 `diag` 的同码同文同位去重（`:1613`）才不叠报。请确认两处的文案和位置一致；
   - **`op=` 和 `[]=` 是语句，传 `node: null`：** 有没有下游依赖算符节点上的注解。
5. **§4 流水线核对全吗？** 检查器以外还有没有别的消费方会因为检查器多拒绝 `D180` / `D181` 这两类程序而受影响。所有权检查的 `selectOperator` 与检查器的新入口，在“约束不满足”这类实例上会不会不一致，比如所有权检查按另一个 impl 判模态。
6. **是真结构方案吗？**（SOP §4.1 第 7 条）改完后，检查器内是否只剩一个算符选择入口、一个成员调用签名定义？有没有残留的平行表或桥接？逐条评估 §6 防线清单是否足以拦住回退。
7. **§7 的用例与门禁够不够？**
   - 成对同构矩阵的维度要补什么。至少考虑：`own self` 接收者、`T?` / `Result` 返回、trait 约束里的算符（类型形参接收者）、`heap` 接收者、`==` / `!=`；
   - 撤回变异的 4 刀能不能各自独立变红。

**自己再找反例：** 不限于设计卡列出的形态，至少补 5 个自己设计的探针，看现状或改后方案会不会出错。探针放进 `docs/design/archive/v0.2-acceptance-probes/2026-11-18_user_op_call_design_review_probes/`，结果表写进附录 A。

## 不做什么

- 不写编译器代码，不改规范、语料、工具。
- 不改设计卡正文，意见全部写在附录 A。确需修订的，由用户决定交谁做 v2。
- 不重新讨论 `R1`～`R4`。发现新的需要用户裁定的问题，在附录 A 末尾列成 `R5` 起编号，每项给出建议。
- 不记录任何“用户裁定”，除非它已经写在设计卡、本文档或台账里。

## 完成标准

- 附录 A 对“要做什么”的第 1～7 问逐一作答，有结论、有依据。
- §1.3 的探针在 `HEAD` 上的重跑结果已原样贴出，与设计卡不一致的列为 `M` 项。
- 至少 5 个新探针，结果表齐全。

## 完成后

1. 建任务日志 `docs/log/tasks/T-20261118-user-op-call-design-review.md`，在本文档末尾写“完成情况汇总”，一起提交，都带 `Agent:`、`Task:` 标记；不推送。
2. 告诉用户评审结论。评审结论是“通过”或“小修后通过”的，由 `claude-acceptance` 写编码交接单；“需修订”的，由用户定 v2 交谁做。


---

## 完成情况汇总（`claude-code`，2026-11-18）

- **状态：评审完成，结论是“需修订”。** 附录 A 写在[设计卡](../plan/archive/user_op_call_unification_design.md)末尾，正文未改；任务日志见 [`T-20261118-user-op-call-design-review`](../log/tasks/T-20261118-user-op-call-design-review.md)。在分支 `D180` 上提交，起点 `85757488`，未推送。
- **第 1～7 问：** 逐一作答，见附录 A.1～A.7。
  - §1.2 行号全部属实。
  - §1.3 的 11 个探针在 `HEAD` 上重跑，结论全部一致，原样输出贴在附录 A.1。
  - §1.1 有一处行号错误（第 199 行应为第 200 行），另有一条是转述，不是原样摘录（`m1`、`m2`）。
- **意见：** 共 7 项 `M`、12 项 `m`。最要紧的三项：
  - `M5`：v1 的 `candidateSupports*` 构造会误拒正确程序，已在变异副本上实测；
  - `M2`：一元门控不展开别名，`D181` 的别名变体会漏过；
  - `M4`：`op=` 的返回 `Self` 按裸头名判定。
- **自补探针：** 28 个，结果表见附录 A.8，探针在 [`2026-11-18_user_op_call_design_review_probes/`](../design/archive/v0.2-acceptance-probes/2026-11-18_user_op_call_design_review_probes/)。
- **台账：** 新登记 `D184`、`D185`（Major）和 `D186`、`D187`（Minor）；`D181` 补测两个变体。
- **待用户裁定：** `R5`～`R8`（附录 A.10），每项都给了建议。按交接单，评审结论是“需修订”时，由用户决定 v2 交谁做。
