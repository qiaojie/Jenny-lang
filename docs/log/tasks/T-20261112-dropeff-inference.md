# T-20261112-dropeff-inference：析构钩子效果 `DropEff` 计入效果推导（台账 `D133`）

- **Agent：** claude-code
- **状态：** 📋 结构设计卡 v1 已交，**待验收线评审**（评审通过前不编码，[实施 SOP](../../rules/implementation_sop.md) §4.2）；另有 2 项待用户裁定
- **来源：** [交接单](../../handoff/T-20261112-dropeff-inference.md)；[`core/04`](../../design/specs/core/04_errors_and_effects.md) §5.4；[`S2.2-0` 任务日志](./T-20261111-s2-2-0-p20-spec-landing.md)“没做 / 交接”第 1 条
- **分支和起点：** `DropEff`，从 `develop` @ `cfec213f` 拉出；并行小单，在 worktree `/home/ubuntu/workspace/.worktrees/jenny/DropEff` 上做（主线 `S2.7` 在编排器工作树里跑）
- **结构设计卡：** [`docs/plan/dropeff_inference_design.md`](../../plan/dropeff_inference_design.md)

## 做了什么（第 1 段：设计卡）

1. 对照 `cfec213f` 读了推导器全文（`effect_inferencer.ts` 1,408 行）、检查器的 σ 与出口处理（`ownership_checker.ts` 的 `Binding`、`dropFrame`、`phiMoved`、分支 / 循环 / 闭包岛、覆写、实参）、`borrow_cfg` 的 IR 与 `?` / `catch` / `drop` 降级、`sema/check.ts` 的依赖装配、`package.ts` 的合并 AST 与导入闭包、内建 `drops` 索引，以及运行时析构临时值的语义。现状断言 A1～A17 逐条附 `文件:行号`（设计卡 §1.2）。
2. 实测漏报：新增 9 个基线探针 [`docs/tests/2026-12-02_dropeff_baseline_probes/`](../../tests/2026-12-02_dropeff_baseline_probes/README.md)，覆盖块尾、临时值、一边移走、覆写、`drop`、`Vec.clear`、泛型、成员 8 类负例和 1 个反例。基准 `cfec213f` 上 8 个负例全部 `check：零诊断通过`（应报 `E0204`），反例零诊断。
3. 设计要点（详见设计卡 §0、§2）：σ 只在检查器算（补 may-alive 分量 `mayLive`，补 `?` 失败边、`?? break/continue`、闭包岛出口、语句级临时值）；`DropEff` 类型分解只在推导器按 `declKey` 做；析构点按“调用钩子”并成普通调用边，沿用现有不动点和 Gate 1 / Gate 2 / `E0506`；`check.ts` 增加补齐遍，保证每个有函数体的模块都有 σ。
4. 失败关闭防线 FC-1～FC-14、验收矩阵（约 20 类正反例）、10 刀撤回变异计划、补丁指标预测都已写入设计卡。

## 过程中查到的事实（实现时要用）

- `expr?` 降级成普通 `unwrap`，检查器没有失败出口边（`borrow_cfg/build.ts:694-695`、`ownership_checker.ts:4410-4413`）。
- 检查器的汇合把“一边移走”当成已移走（`ownership_checker.ts:1049-1051`），块尾不记析构。
- 闭包体内 `return` 走 `dropAll`，会析构外层函数的帧（`ownership_checker.ts:1295-1309`、`:1339-1343`）。
- `LoadedModule.file` 的 `FnDecl` 是合并时新建的对象，但函数体节点与 `.jn` 共享（`package.ts:664`、`:683`），所以析构点按 Core 体 `Block` 身份做键。
- `check.ts` 的依赖所有权检查跳过环形导入的模块（`package.ts:1473`），也不含清单登记未导入的模块，推导器却覆盖全部模块。
- 检查器的 `CoreType` 名与推导器的 `declKey` 不在同一键空间，两边只能用 Core `TypeExpr` 交换类型。

## 待用户裁定

见设计卡“待用户裁定项”：① 栈闭包 `own` 捕获值的计入点（规范只写了 `heap fn` / `gc fn`）；② `todo.md` 附带的结构体字面量尾逗号 `E0105` 提示是否随本单（不同触点，建议拆单）。

## 提交

- 设计卡、基线探针、本日志、台账 `D133` 状态：一次 `docs(plan)` 提交。查询：`git log --grep='^Task: T-20261112-dropeff-inference'`。

## 没做 / 交接

- 编码、语料、单测、G4 全部未开始：等设计卡评审通过和两项裁定。
- 交接单末尾的“完成情况汇总”在整单完成后写。
