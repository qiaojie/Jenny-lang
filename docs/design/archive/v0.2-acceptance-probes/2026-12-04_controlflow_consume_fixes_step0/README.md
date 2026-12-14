# `T-20261203-controlflow-consume-fixes` 第 0 步探针目录

- **基线 `HEAD`**：`b76fa84e`（`orch/T-20261203-controlflow-consume-fixes`）
- **关联任务日志**：[`docs/log/tasks/T-20261203-controlflow-consume-fixes.md`](../../log/tasks/T-20261203-controlflow-consume-fixes.md)

## 文件清单

| 文件 | 用途 | 基线 `b76fa84e` 实测 | 第 0 步导出副本原型实测 |
| :--- | :--- | :--- | :--- |
| [`step0_new_majors_repro.jn`](./step0_new_majors_repro.jn) | 全 `BcExpr` 审计新照出的 3 条独立基线 🔴 Major 复现（`D373`/`D374`/`D375`） | `check` 0 诊断；`run` 6/6 未通过（5 violation + 1 leak） | 本单范围外，不修改 |
| [`step0_proto_pos_run.jn`](./step0_proto_pos_run.jn) | `D359a/b/c`、`D360`、`D361` 合法写法、`D362`、`o?`/`r?` 栈 `dyn` 擦除正例 | 多项触发 `[DOUBLE_DROP]` / `[READ_MOVED]` / `[UAF]` | `check` 0 诊断；`run` 8/8 通过（0 违例、0 泄漏） |
| [`step0_proto_neg.jn`](./step0_proto_neg.jn) | `D359`、`D361`（含 `guard is` 同源）、`D363` 负例 | 全部漏报或部分漏报 | 全部按规范精确拒绝（`E0211` / `E0207` / `E0205`） |
