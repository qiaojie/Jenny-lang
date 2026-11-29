# T-20261129-baml-and-analysis-research：BAML 语言与 Agent 工具链调研及静动态协同逻辑收敛研究

- **Agent：** agy-design
- **状态：** ✅ 已完成（纯文档调研与待办登记）
- **来源：** 用户会话直接指令（调研本地克隆仓库 `BoundaryML/baml` `dd7bc974ee`，深挖语言自省与 AST 质量度量等工程经验，并延伸调研静动态协同的程序逻辑拆解与多轮迭代收敛体系，更新 `todo.md` 备忘）
- **分支和起点：** `develop`，`f6796a8c`

## 做了什么

1. 新增 [`baml_language_survey.md`](../../research/baml_language_survey.md)（159 行）：实测盘点 `BoundaryML/baml` 全仓规模（`baml_language/crates/` 75 个 Crate 共 706,446 行 Rust、自举标准库 `baml_std/` 128 个文件共 39,362 行 BAML），梳理其从 v0 提示词 DSL 到面向 Agent 通用静态类型语言的演进、集合论并集 + 不变泛型 + 并发感知流窄化 + `let type` 刚性运行期类型绑定、受检 `throws` 与无色并发、Salsa 增量编译器与 `BexVm` 复制式 GC 及与 Jenny 的生态位对比。
2. 新增 [`baml_agent_toolchain_and_compiler_engineering.md`](../../research/baml_agent_toolchain_and_compiler_engineering.md)（205 行）：源码级拆解 `baml describe`（四源合一自省、外来词纠偏映射、渐进式签名优先截断与双词表 `--search`）、脱糖前 AST 认知复杂度度量（`codequality`）、Agent 环境探针与紧凑诊断格式 + 工具链版本锁定的 `SKILL.md` 硬门禁、Salsa 无 Span 防火墙与诚实预言机、`cargo stow` / `cargo hawk` 架构与死导出守卫、CAS 惰性遥测 SQL `baml_code()` 反编译转单测等 8 项机制，并给出面向 Jenny 的 P0–P2 吸收路线。
3. 新增 [`static_dynamic_program_analysis_and_convergence_survey.md`](../../research/static_dynamic_program_analysis_and_convergence_survey.md)（173 行）：梳理 CPG 多图融合（CFG+SSA、PDG 最小割切片、LCOM4）、隐式状态机反向提取、抽象解释（Zone/Octagon）与分离逻辑 Bi-abduction、Daikon 动态不变式挖掘与“猜想-求证-证伪”闭环，结合 Jenny 现有 `bounds_prover`、`borrow_cfg` 与 `JrtProfiler` 设计 L1–L4 多轮单调逻辑收敛框架与三步演进路线。
4. 更新 [`docs/research/README.md`](../../research/README.md) 索引表，并在 [`docs/plan/todo.md`](../../plan/todo.md) §4 下分别登记 Phase 1 `std` 工具链配套增强备忘与“静动态协同逻辑拆解与多轮迭代收敛”中长期专项。

## 提交

- `f7a5f36a` — `[agy-design] docs(plan): 新增 BAML 语言与工具链调研、静动态协同程序逻辑收敛调研及 todo 备忘`

查询：`git log --grep='^Task: T-20261129-baml-and-analysis-research'`。

## 验证

- PowerShell 正则扫描 `docs/research/*.md`、`docs/research/README.md` 与 `docs/plan/todo.md` 全部相对路径链接目标存在性：缺失链接 0 处，本机绝对路径 / `file://` 残留 0 处。
- `git status` 核对仅暂存与提交本任务文档，主工作区原有的 `jenny.code-workspace` 本地未提交改动原样保留未触碰。

## 没做 / 交接

- 无遗留；调研提炼的工具链与静动态收敛项已登记至 [`docs/plan/todo.md`](../../plan/todo.md) 备忘，未修改现行语言规范与编译器源码。本地 `develop` 已提交，按铁律未推送远端。

## 需留意事项（告知）

- 无。

## 流程摩擦

- 无。
