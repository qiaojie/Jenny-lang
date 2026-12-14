# T-20261118-user-op-call-design-review：评审“用户算符调用统一判定”结构设计卡 v1——任务日志

- **执行：** `claude-code`（用户 2026-11-18 裁定 `R1` 取 A）。分支 `D180`，起点 `85757488`（交接单所在提交，`develop`）。
- **交接单：** [`T-20261118-user-op-call-design-review`](../../handoff/T-20261118-user-op-call-design-review.md)；设计卡 [`user_op_call_unification_design.md`](../../plan/archive/user_op_call_unification_design.md)。
- **产出：** 设计卡末尾的附录 A（正文未改）；评审探针 [`2026-11-18_user_op_call_design_review_probes/`](../../design/archive/v0.2-acceptance-probes/2026-11-18_user_op_call_design_review_probes/)（28 个 `.jn`、`results_runs.txt`、`README.md`）；台账新登记 `D184`～`D187`，并给 `D181` 补测两个变体。
- **没有做的：** 按交接单，没有改编译器代码、规范、语料和工具，也没有跑 `regress`（没有代码改动）。变异实验只在 `git archive HEAD compiler` 导出到会话临时目录的副本上做，没有改工作区。
- **状态：** 评审完成，结论是**需修订**。由用户决定 v2 交谁做，以及裁定 `R5`～`R8`。

## 1. 做了什么

1. **核对现状断言：**
   - 逐个打开 §1.2 的 `decl_check.ts` 行号，全部属实。补充了两处范围说明：成员分支到 `:3612`；一元 `synth` 从 `:5044` 起。
   - 下游有两处路径要更正：`compiler/runtime/jrt.ts`、`compiler/src/verify/ownership_checker.ts`。
   - §1.1 引文逐字核对：第 2～4 条一致；第 1 条的“impl 约束”在第 200 行，不是第 199 行；第 5 条是转述，不是原样摘录。
2. **重跑 §1.3：** 11 个探针在 `HEAD` 上用 `vrun.ts` 重跑，结论与设计卡全部一致，原样输出贴在附录 A.1。
3. **自己 grep 站点：** 查了 `operator`、`opCands`、`idx.operators`、`explicitEq`、`idx.impls`、`findTraitBoundOperator`、`selectOpProvider`、`validateOperatorMethod`，漏列的 7 组列为 `M1`。
4. **逐问作答：** 第 3～7 问逐一作答，见附录 A.3～A.7。
5. **自补探针与变异实验：** 自补 28 个探针，在导出副本上做了两刀变异实验：
   - `mutA`：删 `:7395` / `:7396`；
   - `mutB`：`candidateSupportsBinaryOp` 按 v1 的构造改走 `selectOpProvider`。

## 2. 结论与主要发现

- **结论：需修订。** 方向可以保留：`memberCallSig` 与 `opCallOf` 作唯一定义处，删除 `idx.operators`。共有 7 项 `M`、12 项 `m`、4 项新的待裁定（`R5`～`R8`）。
- **v1 改写规则本身的缺口：**
  - `M5`：`candidateSupports*` 按候选名重建 `TypeName` 会丢掉实例实参。变异副本实测，正确程序 `r08d`（`jrt` `pass = 4`）会变成 `E0339`；
  - `M2`：一元算符的失败关闭门控 `:7643` 用未展开别名的名字，`r05` 别名变体在 `HEAD` 上接受、`jrt` 报 `illtyped`，v1 改写后仍会漏过；
  - `M4`：`op=` 的返回 `Self` 判定按裸头名比较。
- **新登记台账：**
  - `D184`（Major）：带方法级类型形参的 `@operator` 被接受，`jrt` 报 `illtyped`；
  - `D185`（Major）：`op=` 返回实例错了也接受，`jrt` 报 `illtyped`；
  - `D186`（Minor）：trait 默认体的 `@operator` 不算提供者，误拒；
  - `D187`（Minor）：`@operator` 返回 `! E` 没有被拒，与规范不一致；
  - `D181` 补两个变体：别名接收者的 `r05`、类型集候选的 `r08c`。
- **待裁定：**
  - `R5`：算符方法能否带类型形参，建议 A，声明处报 `E0112`；
  - `R6`：trait 默认体算符是否算提供者，建议 A，算，并修订规范措辞；
  - `R7`：`! E` 返回，建议 A，按规范拒绝，另开单；
  - `R8`：v2 的范围，建议 A，`D185` 与 `D181` 的变体并入，`D184` 随 `R5` 并入。

## 3. 验证

- 所有探针的结论和 `jrt` 结果都是在 `HEAD` = `85757488` 上实测，原样输出见 `results_runs.txt`。
- 附录 A 引用的每个 `文件:行号` 都在 `HEAD` 上打开核对过。
