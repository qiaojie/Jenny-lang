# AGENTS.md —— Jenny 语言项目 AI Agent 协同开发宪章

本文件是所有参与 **Spinning Jenny (`Jenny`)** 编程语言设计与开发的 AI Coding Agents 必须严格遵守的最高工程准则。

---

## 1. 启动前必读上下文 (Mandatory Onboarding)

在修改任何代码、规范或实验脚本之前，Agent 必须按以下优先级检视项目记忆与宪章：
1. **[`MEMORY.md`](file:///f:/projects/jenny/MEMORY.md)**：了解当前所处的演进阶段（Stage 0 ~ Stage 4）、已锁定的核心设计决策、本地工具链路径与最近的任务进展。
2. **[`design/哲学与总纲.md`](file:///f:/projects/jenny/design/%E5%93%B2%E5%AD%A6%E4%B8%8E%E6%80%BB%E7%BA%B2.md)**：理解 Jenny 的六大核心架构法则（`.jni` 文学化蓝图与 `.jn` 分离、一等公民契约、三态参数模式、Token 经济学、防膨胀构建、PL-LLM 联合演进）。
3. **[`design/演进路线与最小验证集.md`](file:///f:/projects/jenny/design/%E6%BC%94%E8%BF%9B%E8%B7%AF%E7%BA%BF%E4%B8%8E%E6%9C%80%E5%B0%8F%E9%AA%8C%E8%AF%81%E9%9B%86.md)**：明确当前阶段的 In-Scope 特性子集与准出指标（Gate Criteria），严禁跨阶段过度工程化。
4. **[`design/specs/00_index_and_overview.md`](file:///f:/projects/jenny/design/specs/00_index_and_overview.md)**：按需查阅 01 ~ 11 分卷详细语言规范。

---

## 2. Jenny v2.0 语法与语义核心铁律（严禁退化为旧版 v1.0 或 Rust 习惯）

在编写任何 `.jni`（蓝图）与 `.jn`（实现）示例或编译器测试时，必须严格遵守 **v2.0 AI 原生规范**：

1. **严禁出现 `&T`、`&mut T`、`&self`、`&mut self`、`&*T`、`&^T`！**
   * 函数参数与方法接收者**默认即为只读借用**（直接写 `x: T`、`self`）；
   * 原地修改显式写 **`mut x: T`**、**`mut self`**；
   * 转移并接管所有权显式写 **`own x: T`**、**`own self`**（如 `fn drop(own self)`）。
2. **严禁出现 `view struct` 或 `<'a>` 生命周期标注！**
   * 所有结构体统一声明为 `struct`；编译器自动将包含 `str` 或 `[]T` 切片的结构体识别为栈绑定视图。
3. **文学化蓝图 `.jni` 规范**：
   * `.jni` 文件的顶层直接就是 **原生标准 Markdown**（严禁使用 `///` 文档注释符号）；
   * 形式化接口、类型定义与契约（`requires` / `ensures` / `invariant` / `@example`）统一放置在 ```` ```jenny ```` 围栏代码块中。
4. **控制流与错误处理规范**：
   * 具名函数（`fn`）若返回非 `void`，必须显式书写 `return expr`；
   * 废除 `? :` 三元运算符（统一使用 `if c { a } else { b }` 值表达式）；
   * 模式测试与提前返回统一使用 `if x is Pattern` 与 `guard x is Pattern else { ... }`（严禁使用 `if let`）；
   * 错误签名按层级选用：底层 `T ! E`、抽象接口/领域层 `T ! (BizError | AnyError)`、顶层简写 `T!`；
   * 编译期元编程与条件编译统一使用 `@spin`（`@spin fn`、`@spin dsl { ... }`、`@spin if`），落盘目录为 `.spun/`（严禁使用旧名 `@meta` 或 `#if`）。

---

## 3. 渐进式实证演进纪律 (Empirical Co-Design Discipline)

1. **小步快跑，数据说话**：
   * 任何新语法提案或编译器特性修改，优先在 `benchmarks/seed_10/` 上衡量五大指标（**TCR** Token 压缩比、**ECC** 上下文容量、**$\text{Pass}@1 / \text{Heal}@k$**、**SHR** 幻觉率、**HCS** 人类可读性）。
2. **保持 `MEMORY.md` 实时更新**：
   * 每当完成一个里程碑、拍板一项新的语言设计调整、或跑出一组新的基准实验数据后，Agent 必须主动将关键结论更新至 [`MEMORY.md`](file:///f:/projects/jenny/MEMORY.md)。
3. **保持规范文档一致性**：
   * 若语言特性发生演进，必须同步更新 `design/specs/` 下对应的分卷文档以及 `00_index_and_overview.md`，绝不允许文档间出现互相矛盾的旧语法。
