# G-41 第 0 步现状矩阵复测（`HEAD` `37dbaf9b` / `origin/develop` `580e16bc`）

复现命令（仓库根）：

```bash
node docs/tests/2026-11-27_g41_literal_natural_type_step0/run_matrix.mjs
```

说明：
- Part A：在 `P-29` 第一步合入后基线上重跑 [`docs/tests/2026-11-26_g41_drafting_probes/`](../2026-11-26_g41_drafting_probes/README.md) 全 32 支探针，结果与 `b41639ca` 逐项一致。
- Part B：7 种字面量形态（`int` / `float` / `null` / `[]` / `(1, 2)` / `[1, 2]` / `[(1, 2)]`）× 10 种位置（比较两侧无约束 / 对侧有类型 / 算术 / `if` 合流 / `match` 被匹配值 / `for` 遍历源 / 区间端点 / 泛型实参 / 实参有期望 / 返回值）= 70 格全量实测。
- Part C：25 项嵌套形态、无自然型组合、窄整型越界与顺序无关性（`if` / 区间 / 数组元素 / 方法泛型 / 自由泛型）实测。

完整“现状 → 落地后”对照表与规则依据见任务日志 [`docs/log/tasks/T-20261126-g41-literal-natural-type.md`](../../log/tasks/T-20261126-g41-literal-natural-type.md)。
