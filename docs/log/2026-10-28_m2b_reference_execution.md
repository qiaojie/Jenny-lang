# M2b-1 JS 参考执行开发日志（2026-10-28 起）

依据：[M2b-1 计划](../plan/m2b_reference_execution_plan.md)。

## 裁定落盘

- 用户：“好的，按你的建议裁定，开始R0”。计划 §8 五项均采纳建议。
- Q1、Q2 涉及规范：surface/02 §2 新增“测试区补充规则”——`assert(c)` 为测试区内建，为假即测试失败（不是故障）；测试区同样适用 next/00 §2.1 规则一、二。`attr-check`、`spec_audit` 不变。

## R0 语义对照表

- 产出：[R0 语义对照表](../plan/m2b_reference_execution_semantics.md)，覆盖值模型、绑定与移交、调用、析构、构造、序列与字符串、控制流与错误、整数、闭包、契约与蓝图测试、最坏情况实现。
- **判定原则调整**：参考执行只判真实的内存错误（UAF、双重析构、泄漏、读未初始化或已移交的值），不复判冻结、预订、三禁忌等静态规则——后者是“可能出错”的保守近似，违反而未出错的程序归“疑似误拒”。
- **V3 改口径**：析构次序由 `jrt` 自己按 core/02 §3.2 执行，自己不会违反自己，判定无意义；改为输出析构事件序列，留给 M2b-2 与 C 后端差分。计划 §3.1 同步。
- **位置引用**：元素位置、视图、借用绑定、`mut` 实参统一为 `Loc`（宿主或缓冲区 + 路径 + 取得时的代际号），每次访问校验；`Vec.push` 总是重新分配，使跨 `push` 的位置与视图必然失效。
- **发现**：G1（`builtins.ts` 有规范未定义的 `Vec.iter` / `Vec.map` / `String.from_literal`）、G2（`String` 不可变与 `push_str(mut self)`）、G3–G8，见对照表 §12，待用户审阅。

## R0 审阅与 G1–G8 落地

- 用户：“好的，开始”。§12 G1–G8 均按建议采纳。
- G1：`builtins.ts` 删 `Vec.map`、`Vec.iter`、`String.from_literal`（规范无出处；seed_10、规范与测试均未使用）。E9 140、E16 run 91/91 不变。
- G2：surface/03 §4 `push_str` 行补说明——`self` 改指新内容的 `String`，原缓冲区释放一份持有，其他共享者不受影响。
- G7：surface/02 §3 `ensures` 条补规则——`old(expr)` 只用于 `TrivialCopy` / `SharedValue`，`UniqueMove` 取标量投影。
