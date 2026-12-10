# P-23b：`iter fn` / `yield` 借用迭代原位展开与开放范围提案

> **状态**：📋 **待裁定与细化（2026-12-11 从已归档原案 [`P-23` (`P-23a`)](../../archive/v0.2-landed-proposals/builtin_iteration_declaration_proposal.md) §8.0 第 3～5 步拆出，面向 `v0.3` `M0.3.1` 与 [`P-39 v1.2`](./container_extensibility_and_inline_buf_proposal.md) `P39-2` 协同落地）**
> **前序已落地部分（已归档）**：[`P-23` (`P-23a`)](../../archive/v0.2-landed-proposals/builtin_iteration_declaration_proposal.md) 第 1～2 步——内建 `iter fn`（`iterate`/`enumerate`）登记、`for` 三路径边界、消费式遍历 `for own x in own c`、`E0109` 门禁及 `R01`/`R08`/`R09`/`R14`/`R17` 现行条款均已验收合入。
> **关联提案与计划**：[`P-39 v1.2`](./container_extensibility_and_inline_buf_proposal.md)（`P39-2` `into_iterate(own self)` 消费迭代）、[`2026-12-06_p02_p39_m0_3_1_landing_plan.md`](../../../plan/2026-12-06_p02_p39_m0_3_1_landing_plan.md)、[`2026-12-08_std_foundation_remediation_plan.md`](../../../plan/archive/2026-12-08_std_foundation_remediation_plan.md) §6
> **触及规范卷**：[`R01`](../reference/01_declarations_expressions_and_control_flow.md)、[`R08`](../reference/08_ownership_and_borrowing.md) §4.4–§4.5、[`R09`](../reference/09_views_and_origin.md)、[`R14`](../reference/14_grammar_reference.md)、[`R15`](../reference/15_diagnostics_registry.md)

---

## 1. 定位与目标

`v0.2` 已落地内建类型的 `iter fn`（`Vec`、`[]T`、`[N]T`、`Range`、`String`/`str`/`literal`），但用纯 `.jn` 编写的 `iter fn` 函数体与 `yield` 语句仍在 `feature_gate.ts` 中受 `E0109` 门禁拦截。结果是第二批标准库（`std.collections` 的 `HashMap`/`VecDeque`/`BinaryHeap`/`FlatMap`/`BitSet`/`LruCache`，以及 `std.str` 的惰性 `split`/`lines`/`chars`、`std.path.components`）无法原生支持 `for x in c`，若强行提前写只能退化为分配 `Vec` 的 `*_to_vec()` 过渡废接口。

本提案聚焦完成原 `P-23` §8.0 剩余的 **第 3～5 步**，并与已拍板的 `P-39 v1.2` `P39-2`（`into_iterate(own self)` + `yield own`）在 **`v0.3` `M0.3.1`** 统一打穿前端、`jrt` 与 C99 原生后端。

---

## 2. 沿用已拍板的硬不变量（源自原 `P-23` §2.3 & §4）

1. **原位展开（Zero-Heap-Closure Inlining）**：`iter fn` 调用不作为一等值（非 `for` 位维持报错），编译期直接原位展开到调用方 `for` 循环点，零状态机堆分配、零隐式捕获。
2. **一元 vs 二元负载语法判别**：声明返回签名在泛型代入与别名展开前写成顶层二元组 `-> (A, B)` 时，体内 `yield` 必须写二元组字面量 `yield (e1, e2)`，对应 `for a, b in ...`（不构造运行期元组值，支持借用绑定分量）；其余均按一元 `yield e` 对应 `for x in ...`。
3. **禁止递归展开**：`iter fn` 严禁直接或间接递归调用自身（包括在 `iter fn iterate(self)` 体内写 `for x in self`），保证编译期原位展开恒终止。
4. **宿主冻结与所有权分流**：展开期间宿主 `self` 遵守 `R08 §4.4` 迭代冻结公理；产出绑定按 `R08 §4.1` 四分流（借用迭代）或按 `P39-2` `yield own` 规则移交新根（消费迭代）。

---

## 3. 开工前须补齐的纸面推演与待裁定项（`P23b-Q1`～`Q4`）

在进入 `M0.3.1` 编码前，须针对原 `P-23` 未展开的 `yield` 机制完成 L0 推演并由用户拍板以下 4 项：

| 编号 | 待裁定议题 | 备选方案与说明 |
| :-: | :--- | :--- |
| **`P23b-Q1`** | **开放范围（原 `P-23` 第 3 步 vs 第 5 步）** | **A（保守分步）**：先仅对 `STD_PKG_ID === "std"` 放开 `.jn` 中的 `iter fn`/`yield`，验证标准库全部容器与字符串迭代器无漏洞后再向用户包开放；<br>**B（一步到位）**：直接向全部用户包与 `std` 同步放开 `iter fn`/`yield`（`std` 与用户平权）。 |
| **`P23b-Q2`** | **循环控制流与提前退出析构（`break` / `continue` / `return` / `?` / 故障）** | 明确调用方循环体执行 `break`、`return`、`?` 或触发可恢复故障时，`iter fn` 体内当前活跃局部变量的 LIFO 逆序析构语义（以及带标签 `break 'outer` 的穿透规则），并在 `jrt` 与 C99 后端用故障注入验证零泄漏、零双释。 |
| **`P23b-Q3`** | **跨模块 `.jni` 蓝图可见性与原位展开边界** | `iter fn` 原位展开需要读到函数体（与现行 `.jni` 头文件防火墙的关系）：需定夺 `.jnsum` 携带精简展开体 vs `iter fn` 仅限包内展开 / `std` 透明展开，并明确对增量编译的影响。 |
| **`P23b-Q4`** | **`|>` 惰性流管道（`<iter-call> |> ...`）处置** | 建议本轮保持 `<iter-call> |> ...` 继续报 `E0109` 留待后续专项，先集中把 `for ... in c` / `for own ... in own c` 借用与消费双轨迭代打透。 |

---

## 4. 建议落地切片（协同 `M0.3.1` `P39-2`）

1. **前置评审**：补全 L0 控制流/析构纸面推演并拍板 `P23b-Q1`～`Q4`；
2. **全栈实施（与 `P-39` `P39-2` 同批或紧邻）**：打通检查器原位展开与递归环拦截、`jrt` 与 C99 代码生成、提前 `break`/`return`/`?` 与故障拆除测试；
3. **解锁下游**：验收合入后立即解锁 `library/std` 第二批正式版（`std.collections` 全容器迭代与 `std.str`/`std.path` 零分配惰性切分）。
