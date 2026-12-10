# P-29b：用户代码开放可变个数泛型参数包（`<...T>`）提案（远期草案）

> **状态**：📋 **远期占位草案（2026-12-11 从已归档原案 [`P-29` (`P-29a`)](../../archive/v0.2-landed-proposals/variadic_type_params_and_tuple_declaration_proposal.md) §7 第二步拆出，排期 `v1.0` 随 [`P-30`](./spin_metaprogramming_proposal.md) `@spin` 落地后再细化评审）**
> **前序已落地部分（已归档）**：[`P-29` (`P-29a`)](../../archive/v0.2-landed-proposals/variadic_type_params_and_tuple_declaration_proposal.md) 第 1 步——`@builtin` 专用的 `<...T>` / `pub ...p: T`、`Tuple<...T>` 蓝图化、`.pN` 字段访问、元组模式（`val`/`match`/`is`/`for`）、`E0116`/`E0117` 及 `T12` 转正——均已验收合入 `R01`/`R02`/`R14`/`R15`/`R17`。
> **关联提案**：[`P-30`（`@spin` 编译期代码纺纱与 `const fn`）](./spin_metaprogramming_proposal.md)、[`P-16`（编译期结构自省）](./compile_time_reflection_and_meta_attributes_proposal.md)

---

## 1. 背景与当前边界

现行规范中，`<...T>` 可变类型参数包语法仅限 `library/builtin/*.jni` 内部使用（承载 `struct Tuple<...T>`），用户代码书写 `...T` 一律由检查器静默拒绝报 `E0117`。

不提前向用户开放参数包的原因：没有编译期展开手段（`@spin for`）时，用户即使声明了 `fn f<...T>(args: (...T))`，也无法对参数包分量做逐项遍历、约束校验或字段拼接，只会造出半成品语法。

---

## 2. 留待 `v1.0` 立案细化的核心问题

待 `P-30`（`@spin` 模板纺纱）落地后，本提案需补充完整语义、L0 推演与正反例后再提请独立评审：

1. **参数包声明与约束**：允许用户泛型函数 / 结构体 / Trait 声明 `<...T: Bound>` 的边界条件（单包位置限制、包约束按分量展开的检查与诊断）；
2. **包展开与 `@spin for` 联动**：参数包长度查询、分量类型/值按索引访问以及与 `@spin for` 白盒展开（`.spun`）的结合方式；
3. **元组 Trait 归纳与 `E0117` 退场**：评估开放用户参数包后 `E0117` 是否退役或收窄为非法包展开位置报错，以及用户自定义变参包装结构体的单态化/字典 ABI。
