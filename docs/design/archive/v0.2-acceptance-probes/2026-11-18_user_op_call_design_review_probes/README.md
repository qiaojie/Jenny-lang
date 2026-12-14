# 用户算符调用统一判定设计卡 v1 评审探针（`claude-code`，2026-11-18）

- 任务：[`T-20261118-user-op-call-design-review`](../../handoff/T-20261118-user-op-call-design-review.md)；结论写在[设计卡](../../plan/archive/user_op_call_unification_design.md)附录 A。
- 运行：`node docs/tests/2026-11-17_s2_2_exit_fixes_acceptance_probes/vrun.ts <绝对路径>/compiler <绝对路径>/<探针> main --unchecked`。
- `results_runs.txt`：在 `HEAD` = `85757488` 上的原样输出，分三部分：设计卡 §1.3 探针重跑、本目录探针、两刀变异实验（`mutA`、`mutB`，都在 `git archive HEAD compiler` 导出的副本上做）。
- 文件名后缀 `m` 是同签名的方法调用对照。

| 探针 | 测什么 |
| :--- | :--- |
| `r01` / `r01m` | trait 默认体的 `@operator` 是否算提供者（`D186`） |
| `r02` / `r02m` | 重叠 impl 的同名算符和方法报 `E0317`（IT-4(c)） |
| `r03` | 带方法级类型形参的 `@operator`（`D184`） |
| `r04` / `r04b` | `op=` 返回类型按裸头名判 `Self`（`D185`）；`a = a + b` 对照 |
| `r05` / `r05b` | 别名接收者上的一元 / 二元错实例（`D181` 变体） |
| `r06` | 错实例上的 `==` |
| `r07` / `r07m` | `borrow` 接收者（P-28 规定的预期分歧） |
| `r08` / `r08b` / `r08c` / `r08d` | 类型集候选是泛型实例：正确实例（`r08`、`r08d`）/ 错实例（`r08b`、`r08c`，`D181` 同根） |
| `r09` | `@operator` 返回 `! E`（`D187`） |
| `r10` | 左右操作数实例不同的错实例 |
| `r11*` | `own self` 算符与方法的移交 |
| `r12` | trait 约束里的一元算符 |
| `r13` / `r14`（含 `m`） | 切片 / 数组作 impl 目标（解析报 `E0105`） |
