# T-20261111-s2-1c-t3b-pkg-identity-impl：按设计卡实现 `D60` 包身份键

- **来自 / 交给：** claude-acceptance → claude-code
- **分支和起点：** `S2.1c`，T4 验收之后的提交（用户另有安排时以用户为准）
- **必读：** 评审通过的设计卡 `docs/plan/s2_1c_t3_pkg_identity_design.md`（由 [`T-20261111-s2-1c-t3a-pkg-identity-design`](./T-20261111-s2-1c-t3a-pkg-identity-design.md) 产出，含评审附录）；[落盘计划](../plan/s2_1c_retro_landing_plan.md) §3 的 T3 行、§7；[R15 台账](../tests/2026-11-06_r15_deferred_issues.md) `D60` 行；[复盘草案](../plan/s2_1_retrospective_and_improvement_draft.md) §4.1.1 第 4 项（G4 逐号勾稽与撤回变异）
- **开工条件（两条都要满足）：** ① 设计卡经 `claude-acceptance` 评审通过，待裁定项已有用户结论；② T4（`T-20261111-s2-1c-t4-names-types`）已验收。
- **替代：** 本文档与 [`T-20261111-s2-1c-t3a-pkg-identity-design`](./T-20261111-s2-1c-t3a-pkg-identity-design.md) 一起替代 [`T-20261111-s2-1c-t3-pkg-identity`](./T-20261111-s2-1c-t3-pkg-identity.md)。

## 要做什么
1. **开工先核对设计卡的现状断言。** 设计卡的基准早于 T4，行号和部分触点会变。在当前 `HEAD` 上重新 grep 复制触点清单和消费方清单，差异写进任务日志；差异改变了设计结论的，停下问用户。
2. **按设计卡的批次实现：** `DeclKey` 并入 `pkg_id`；每个包的 `import` 只在本包 `[dependencies]` 键名空间内解析；同包内重复的 `module` 路径按裁定的诊断码报错。
3. **先红后绿：** 设计卡里的成对探针先固化为矩阵格或语料并跑红。

## 不做什么
- 不偏离设计卡。认为某条防线多余或某处设计走不通，先停下问用户，不自行跳过（`D56` 首轮返工就出在跳过失败关闭兜底）。
- 不改规范；不加按裸路径改写的桥接。
- 不动字段可见性（`D61`）。

## 完成标准
- 任务日志逐号对照设计卡的失败关闭防线清单，写 `文件:行号`。
- 成对探针：同名版与改名版的诊断码和运行结果一致；混用两个包的同名类型被拒绝。
- 撤回任一处身份键传递（导出副本上做 2～4 刀），程序被拒绝或门禁变红，不能静默接受。
- G4：导出副本上 `regress --full`、`--catalog` 全过；新种子 `fuzz.ts --n 3000`；补丁指标增减写进日志。
- 台账 `D60` 达到关闭条件。

## 完成后
1. 补全任务日志 `docs/log/tasks/T-20261111-s2-1c-t3b-pkg-identity-impl.md`，在本文档末尾写“完成情况汇总”，一起提交，都带 `Agent:`、`Task:` 标记。
2. 状态只写到“自检通过，待独立验收”。告诉用户结果，下一步交 `claude-acceptance` 验收。
