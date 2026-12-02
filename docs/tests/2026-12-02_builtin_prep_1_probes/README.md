# `T-20261202-builtin-prep-1` 验收留出探针

- **权威来源**：结论与解读以 [验收报告](../2026-12-02_builtin_prep_1_acceptance.md) §4 为准，本页只列文件与跑法。
- **验收对象**：`86b9ba94`（验收 worktree 起点 `a030b7ab` 只多一笔 fuzz 种子登记）；基线：merge-base `788c23af`。
- **跑法**：`bash docs/tests/2026-12-02_builtin_prep_1_probes/run_probes.sh <仓库根>`，脚本只读。每格打印 `ok` / `FAIL`。待验副本 37 / 37 `ok`；基线副本 7 / 37（新功能在基线不存在，属预期）。
- **多包探针**：`h02*`、`h03*` 目录下的入口是 `case.jn`，依赖同目录 `pkga/`；`h05*` 是同茎 `case.jni` + `case.jn` 配对。

| 文件 | 维度 | 期望 |
| :-- | :-- | :-- |
| `h01.jn` / `h01p.jn` | 本地 | `Vec<S<UniqueNoClone>>` 报 `E0515`；正例 run pass（含 `--gc-audit=stress`） |
| `h02/` / `h02p/` | 成员导入 + 本地 `type` 别名 | `E0515` / run pass |
| `h03/` / `h03b/` / `h03p/` | 模块限定、跨包别名 | `E0515` / `E0515` / run pass |
| `h04a.jn` | 同名异源（用户自有同名方法） | 0 诊断，run pass |
| `h04b.jn` / `h04c.jn` / `h04d.jn` | 泛型形参遮蔽成对 / 无 `Clone` 约束 | 只报 `E0316` / 0 诊断 / `E0515` |
| `h05/` / `h05n/` | `.jni` / `.jn` 配对 | 0 诊断 + run pass / `E0515` |
| `h06a.jn` / `h06b.jn` / `h06c.jn` | `Range<char>` 迭代去叠报 / 宿主约束正例 | 各只 1 个 `E0515` / run pass |
| `h07.jn` | 闭包体 + 字段接收者 | `E0515` ×2 |
| `h08.jn` | 整数位操作与安全 `abs` 运行 | run pass |
| `h09.jn` / `h09c.jn` | 浮点边界运行 / `clamp` 违约 | run pass / 4 个函数都报 `CONTRACT_VIOLATION` |
| `h10a.jn`～`h10d.jn` | 签名类型 | `E0345` / `E0345` / `E0339` / `E0345` |
| `h11.jn` | 自别名 | `E0106`（现行借用规则静态拒绝） |
