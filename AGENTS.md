# AGENTS.md —— Jenny 语言项目 AI Agent 协同开发宪章

本文件是所有参与 **Spinning Jenny (`Jenny`)** 编程语言设计与开发的 AI Coding Agents 必须严格遵守的最高工程准则。

---

## 1. 启动前必读上下文 (Mandatory Onboarding)

在修改任何代码、规范或实验脚本之前，Agent 必须按以下优先级检视项目记忆与宪章：
1. **[`MEMORY.md`](./MEMORY.md)** & **[`ROADMAP.md`](./ROADMAP.md)**：了解当前所处的演进阶段（Stage 0 ~ Stage 4）、里程碑完成状态、已锁定的核心设计决策与本地工具链路径。
2. **[`docs/design/哲学与总纲.md`](./docs/design/哲学与总纲.md)**：理解 Jenny 的六大核心架构法则（`.jni` 文学化蓝图与 `.jn` 分离、一等公民契约、三态参数模式、Token 经济学、防膨胀构建、PL-LLM 联合演进）。
3. **[`docs/design/演进路线与最小验证集.md`](./docs/design/演进路线与最小验证集.md)**：明确当前阶段的 In-Scope 特性子集与准出指标（Gate Criteria），严禁跨阶段过度工程化。
4. **语言规范入口（2026-10-21 起）**：现行规范为 [`docs/design/mvp/specs/`](./docs/design/mvp/specs/) 下的 **MVP（最小可验证核心）规范**（誊写撰写中，实施计划见 [`docs/plan/mvp_minimal_verifiable_plan.md`](./docs/plan/mvp_minimal_verifiable_plan.md)）；旧 v2.0 全套 17 分卷已归档冻结为只读证据存档（[`docs/design/archive/v2.0/specs/00_index_and_overview.md`](./docs/design/archive/v2.0/specs/00_index_and_overview.md)），仅作历史查证，严禁当作现行规范引用或修改。

---

## 2. 工程研发 SOP 铁律：`plan` $\rightarrow$ `log` $\rightarrow$ `tests`

任何阶段的开发、重构或基准实验，必须严格遵循以下三步文档闭环纪律：

1. **开工前先写计划 (`docs/plan/`)**：
   * 在编写任何功能代码或实验脚本之前，必须先在 `docs/plan/` 下创建或更新对应的计划文档（明确目标、特性范围、模块拆分、交付物与预期指标）。
2. **开发过程实时记录 (`docs/log/`)**：
   * 在开发与调试过程中，必须在 `docs/log/` 下记录开发日志（包含关键实现决策、遇到的语法/编译摩擦点、修复方案及演进轨迹）。
3. **测试与量化验收归档 (`docs/tests/`)**：
   * 功能或实验完成后，必须在 `docs/tests/` 下记录完整的测试用例、量化实测数据（如 **TCR** Token 压缩比、**$\text{Pass}@1 / \text{Heal}@k$**、契约拦截率）与准出验收结论。
4. **按切片提交 Git（[`docs/plan/git_commit_convention.md`](./docs/plan/git_commit_convention.md)）**：
   * 编译器重构从 C1 起，一个切片一次 `feat`，落地日志与 `MEMORY.md` 在其后的 `docs` 提交。功能落地后即提交，不把未提交实现留在工作区跨切片累积。

---

## 3. Jenny v2.0 语法与语义核心铁律（严禁退化为旧版 v1.0 或 Rust 习惯）

在编写任何 `.jni`（蓝图）与 `.jn`（实现）示例或编译器测试时，必须严格遵守 **v2.0 AI 原生规范**：

1. **严禁出现 `&T`、`&mut T`、`&self`、`&mut self`、`&*T`、`&^T`！**
   * 函数参数与方法接收者**默认即为只读借用**（直接写 `x: T`、`self`）；
   * 原地修改显式写 **`mut x: T`**、**`mut self`**；
   * 转移并接管所有权显式写 **`own x: T`**、**`own self`**（如 `fn drop(own self)`）。
2. **严禁出现 `view struct` 或 `<'a>` 生命周期标注！**
   * 所有结构体统一声明为 `struct`；编译器自动将包含 `str` 或 `[]T` 切片的结构体识别为栈绑定视图。
3. **文学化蓝图 `.jni` 双区规范与模块私有函数铁律**：
   * `.jni` 文件的顶层直接就是 **原生标准 Markdown**（严禁使用 `///` 文档注释符号）；
   * `.jni` 内部的形式化代码块拆分为两个正交章节（向下兼容单块 ```` ```jenny ````）：
     * **第一章 ```` ```jenny_decl ````（声明与契约区）**：仅放置 `module`、`import`、`pub import`（JS 风格门面重导出，编译器执行零成本按需符号穿透）、`pub error`、`pub enum`、`pub struct`（含 `invariant`）、`pub trait` 及 `pub fn` / `pkg fn` 签名（含 `effects`、`requires`、`ensures`）。`jni_abi_hash` 与 `spindle context` 仅作用于 `jenny_decl`；
     * **第二章 ```` ```jenny_test ````（验收与测试区）**：单行断言直接简写为 **`<expr> => <expected>`** 或 **`<expr> => err(<ErrorVariant>)`**（免写 `@example` 前缀），多行有状态测试写为 **`test "<描述>" { ... }`**（严禁为了测试而在 `jenny_decl` 中暴露伪造的 `pub fn` 辅助函数）；
     * **零信任盲测隔离与架构模型根因审计铁律**：调用编码模型（Code Agent）生成 `.jn` 时，**必须物理剥离 `jenny_test`**（仅喂入 Markdown 与 `jenny_decl`），并通过 `E0905_TEST_LITERAL_OVERFITTING` 拦截针对测试字面量的硬编码走捷径；若 3 轮修复（`Heal@3`）仍失败，必须触发拥有全视角的**架构设计模型（Architect Agent）执行根因审计（`RC1` 蓝图欠规范 / `RC2` 测试缺陷 / `RC3` 算法死胡同）**；
   * **模块内私有函数（无修饰符 `fn`）仅存在于 `<mod>.jn` 实现文件中**，严禁出现在 `<mod>.jni` 蓝图中。
4. **控制流与错误处理规范**：
   * 具名函数（`fn`）若返回非 `void`，必须显式书写 `return expr`；
   * 废除 `? :` 三元运算符（统一使用 `if c { a } else { b }` 值表达式）；
   * 模式测试与提前返回统一使用 `if x is Pattern` 与 `guard x is Pattern else { ... }`（严禁使用 `if let`）；
   * **具名错误类型必须使用专属关键字 `pub error XxxError { ... }` 声明**（普通 `pub enum` 仅用于业务数据/状态，严禁将普通 `enum` 用于 `T ! E` 或 `raise`）；错误签名按层级选用：底层 `T ! E`、抽象接口/领域层 `T ! (BizError | AnyError)`、顶层简写 `T!`；
   * **受控副作用阻断（`mask [...]`）与编译期边界完备性证明（`Jenny-BoundsProver`）**：底层锁/信号量/原子操作标记为 `effects [Sync]`，底层免检访问标记为 `effects [Unsafe]`；当具体实现（`.jn`）在内部安全消化了同步或已完成前置 `requires`/`guard` 边界检查时，使用 **`mask [Sync]` / `mask [AllocNative]` / `mask [Unsafe]`** 阻断副作用向 `trait` 抽象接口传染（编译器静态强制 `E0709_MASKED_LOCK_ESCAPE` 锁守卫零逃逸与 `E0711_UNPROVEN_BOUNDS_CONTAINMENT` `QF_LIA` 边界完备性反例检验，并汇总至 `spindle audit` 的 `effect_mask_audit_signals`）；
   * 编译期元编程与条件编译统一使用 `@spin`（`@spin fn`、`@spin dsl { ... }`、`@spin if`），落盘目录为 `.spun/`（严禁使用旧名 `@meta` 或 `#if`）。

---

## 4. 渐进式实证演进纪律 (Empirical Co-Design Discipline)

1. **小步快跑，数据说话**：
   * 任何新语法提案或编译器特性修改，优先在 `benchmarks/seed_10/` 上衡量五大指标（**TCR** Token 压缩比、**ECC** 上下文容量、**$\text{Pass}@1 / \text{Heal}@k$**、**SHR** 幻觉率、**HCS** 人类可读性）。
2. **标准库 (`library/std/`) 分形迭代 Checklist 纪律**：
   * 推进任何 `library/std/` 子域开发或裁剪时，必须遵循 [`library/std/CHECKLIST.md`](./library/std/CHECKLIST.md) 与各子目录 `library/std/<domain>/CHECKLIST.md` 的四阶闭环（`Plan Checklist -> .jni Blueprint -> .jn Implementation -> spindle std-check Verify`），严禁无契约盲写或堆积非正交冗余 API。
3. **保持 `MEMORY.md` 实时更新**：
   * 每当完成一个里程碑、拍板一项新的语言设计调整、或跑出一组新的基准实验数据后，Agent 必须主动将关键结论更新至 [`MEMORY.md`](./MEMORY.md)。
4. **保持规范文档一致性**：
   * 若语言特性发生演进，必须同步更新 `docs/design/mvp/specs/` 下对应的规范文档（归档目录 `docs/design/archive/` 为只读证据存档，严禁修改），绝不允许文档间出现互相矛盾的旧语法。
5. **仓库内 Markdown 链接一律使用相对路径**：
   * 在项目仓库内落盘的所有 `.md` 文档（如 `README.md`、`AGENTS.md`、`MEMORY.md`、`docs/**/*.md`）中，文档间引用**必须使用标准相对路径**（如 `./docs/design/哲学与总纲.md` 或 `../plan/archive/stage0_jenny_nano_plan.md`），**严禁在仓库 `.md` 文件内写入 `file:///f:/...` 本机绝对路径或 URL 编码的乱码文件名**，以保证 Git 仓库跨平台与 GitHub/GitLab 渲染的可移植性（仅在对话框聊天回复中才使用 IDE 要求的 `file:///` 链接）。
6. **对外开源仓库 (`public/`) 全英文工作语言与 `docs/zh/` 双语归档铁律**：
   * `public/` 目录是对外发布的开源版本仓库，**其默认工作语言为英文（English）**；
   * 每次将主仓库同步至 `public/` 时，**必须将所有对外文档（`public/README.md`、`public/ROADMAP.md`、`public/compiler/README.md`、`public/library/**/*.md`、`public/benchmarks/**/*.jni`、`public/docs/{design,roadmap,reports}/**/*.md`）以及代码中的注释/文档字符串/提示文案（`public/compiler/`、`public/benchmarks/`、`public/library/`、`public/tools/`）全部翻译为地道、准确的英文**（直接用中文原文覆盖英文文件属严重违规）；
   * `AGENTS.md`、`MEMORY.md`、`docs/log`、`docs/plan`、`docs/tests`、`docs/archive` 这些内部开发文档不对外发布，`docs/reports`仅发布阶段性报告。
   * 同时在 `public/docs/zh/`（以及顶层 `README_zh.md`、`ROADMAP_zh.md`、`docs/paper/spinning_jenny_paper_zh.md`）下完整保留对应的中文版文档，确保中英文读者均可无障碍查阅。
