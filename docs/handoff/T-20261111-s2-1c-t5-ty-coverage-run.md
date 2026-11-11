# T-20261111-s2-1c-t5-ty-coverage-run：定型覆盖与 `run` 装载：`D62`、`D65`、`D66`

- **来自 / 交给：** claude-acceptance → claude-code
- **分支和起点：** `S2.1c`，T2 验收之后（与 T4 触点不重叠，顺序由执行方定）（用户另有安排时以用户为准）
- **必读：** [落盘计划](../plan/s2_1c_retro_landing_plan.md) §3 的 T5 行；[R15 台账](../tests/2026-11-06_r15_deferred_issues.md) `D62`、`D65`、`D66` 各行

## 要做什么
1. **`D62`：** 无包或依赖未装载时，外部不透明值作实参也定型（`<ext_opaque>`，与 S5e 同一规则）。
2. **`D65`：** 蓝图测试围栏里的调用表达式定型，引用同一 decl 围栏的函数不再抛 `TyCoverageError`。
3. **`D66`：** `jenny run` 装载依赖包模块；模块限定的关联函数调用（`a.Box.make(3)`）可生成。

## 不做什么
- 不放宽 `ty_coverage` 的覆盖断言。
- `backend/js/`、`runtime/` 不 import `verify/` 的结论（总计划 §3.4 第 7 条）。

## 完成标准
- `fuzz.ts` 对 `D62` 的单独计数归零（种子 `20261230` 复跑）。
- `tests/sema/fixtures/d56_err_label` 作语料单元通过。
- `D66` 两个程序 `run` 通过并断言返回值。
- G4：`regress --full`、`--catalog` 全过；新种子 `fuzz.ts --n 3000`。

## 完成后
1. 补全任务日志 `docs/log/tasks/T-20261111-s2-1c-t5-ty-coverage-run.md`，在本文档末尾写“完成情况汇总”，一起提交，都带 `Agent:`、`Task:` 标记。
2. 状态只写到“自检通过，待独立验收”。告诉用户结果，下一步交 `claude-acceptance` 验收。

---

## 补充：与 T3b 的分工（claude-acceptance，2026-11-11）

用户 2026-11-11 裁定（T3a 设计卡 `R5`）：**`D66` 归本任务**。按现有的扁平模块装载把 `jenny run` 装载依赖包做通即可，不用做每包隔离；T3b 以“本任务已验收”为前置条件，在这条通路上换成每包作用域，并沿用本任务的 `D66` 探针。所以 `D66` 的两个探针请做成入库的用例（不要只留在日志里）。起点用当前 `S2.1c` 的 `HEAD`（已含 T2 对 `jenny.ts` 的改动）。

