# `T-20261202-d342-shell-implicit-move` 第 0 步基线与原型探针清单

- **任务日志 / 设计卡**：[`docs/log/tasks/T-20261202-d342-shell-implicit-move.md`](../../log/tasks/T-20261202-d342-shell-implicit-move.md)
- **基准 `HEAD`**：`bb865254`（`orch/T-20261202-d342-shell-implicit-move`）

| 文件 | 用途 | 基线 `bb865254` 实测 | 导出副本原型（方案 A）实测 |
| :--- | :--- | :--- | :--- |
| [`baseline_d342_repro.jn`](./baseline_d342_repro.jn) | 复现 `D342` 5 类点位 + `return r catch _ { r2 }` `[UAF]` 冲突 | `check` 0 诊断；`run` 11/11 全违例（`[READ_MOVED]` / `[DOUBLE_DROP]` / `[UAF]`） | `check` 拒绝全部非法项（`E0211`） |
| [`baseline_extra_major_repro.jn`](./baseline_extra_major_repro.jn) | 复现新照出 4 项基线独立 🔴 Major（`D359`～`D362`） | `check` 0 诊断；`run` 6/6 全违例（`[UAF]` / `[DOUBLE_DROP]` / `[READ_MOVED]`） | 不在本单范围，已登记台账 `D359`～`D362` |
| [`proto_neg_e0211.jn`](./proto_neg_e0211.jn) | 方案 A 下 16 组负例（值位壳、只读实参壳、`return` 非拥有、`catch`、`??`、`coalesce`、嵌套块臂尾、泛型 `T`） | 基线仅报 `n11` 的 `E0201` 漏报其余 23 条 `E0211` | `check` 精确报 24 条错误（23 `E0211` + 1 `E0201`），0 警告 |
| [`proto_pos_run.jn`](./proto_pos_run.jn) | 方案 A 下 9 组正例（`own` 产值、`return` 拥有局部免 `own`、`??`/`coalesce`/`catch`、栈 `dyn`、视图、`TrivialCopy`/`SharedValue` 泛型、丢弃位 `if`/`match`、`own self`、`&&` 链 `is own`） | `check` 0 诊断，`run` 9/9 通过 | `check` 0 诊断，`run` 9/9 通过，0 违例 |
