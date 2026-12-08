# 工程规范索引

工程规范分三层，用到哪层读哪层：

| 层 | 文件 | 内容 |
| :--- | :--- | :--- |
| 入口 | [`AGENTS.md`](../../AGENTS.md) | 每次都要知道的铁律和路由，所有 Agent 自动加载 |
| 索引 | 本文件 | 找规则、真值源、旧编号对照 |
| 细则 | 本目录下各文件 | 只在做对应的事时才读 |

语言规则不在这里，见[语言规范总索引](../design/specs/README.md)。

## 1. 文件

| 文件 | 何时读 |
| :--- | :--- |
| [`implementation_sop.md`](./implementation_sop.md) | 实施切片、修复验收发现 |
| [`acceptance_sop.md`](./acceptance_sop.md) | 独立验收、核对第 0 步设计卡、写五维留出探针与撤回变异 |
| [`compiler_architecture_guide.md`](./compiler_architecture_guide.md) | 定位编译器代码、检索大文件行号地标、查跨阶段数据流与历史避坑指南 |
| [`spec_change_sop.md`](./spec_change_sop.md) | 添加或修改语言规则、文法、诊断、属性、内建 |
| [`agent_collaboration.md`](./agent_collaboration.md) | 接任务、派任务、提交标记、交接文档、任务日志 |
| [`git_commit.md`](./git_commit.md) | 提交格式和顺序 |
| [`archive_sop.md`](./archive_sop.md) | 归档计划和 `MEMORY.md`、批量修复失效链接 |
| [`design_principles.md`](./design_principles.md) | 设计语言特性、写规范 |
| [`lessons.md`](./lessons.md) | v2.0 翻车教训；写提案、连续修补时 |
| [`project_discipline.md`](./project_discipline.md) | 基准实验、标准库、`MEMORY.md`、Markdown 链接、`public/` 同步 |
| [`std_production_bar.md`](./std_production_bar.md) | 设计/冻结 `library/std/` 蓝图、实现与验收标准库（四级成熟度、七条准出红线与全英文零 CJK 规则） |

## 2. 东西放哪里

| 内容 | 位置 |
| :--- | :--- |
| 进行中的状态 | `MEMORY.md` §1 |
| 计划 | `docs/plan/`；完成后 `docs/plan/archive/` |
| 语言提案 | `docs/design/specs/proposal/` |
| 切片日志 | `docs/log/` |
| 任务日志 | `docs/log/tasks/<任务 ID>.md` |
| 验收报告、实测 | `docs/tests/` |
| 任务交接和完成情况 | `docs/handoff/<任务 ID>.md`；阶段收尾后 `docs/handoff/archive/` |
| 过期记忆 | `docs/memo/` |
| 探针、一次性脚本 | 临时目录，不进仓库 |

## 3. 单一真值源

| 内容 | 真值源 |
| :--- | :--- |
| 规范入口、成熟度、MVP 范围 | [`specs/README.md`](../design/specs/README.md)；成熟度看卷首“成熟度”行（现行才是实现依据），目录不代表成熟度 |
| 进行中的语言变更 | [提案总表](../design/specs/proposal/README.md)和 `docs/plan/` 下已拍板或进行中的计划，以各自的“拍板结论”为准 |
| MVP 实施计划 | [`mvp_minimal_verifiable_plan.md`](../plan/archive/mvp_minimal_verifiable_plan.md) |
| 演进阶段和里程碑 | [`ROADMAP.md`](../../ROADMAP.md) 与 [`docs/roadmap/`](../roadmap/)（切片实时进度以 `MEMORY.md` §1 为准）；最小验证集方法论见[`演进路线与最小验证集.md`](../design/演进路线与最小验证集.md)，严禁跨阶段过度工程化 |
| 关键字、优先级、文法 | [`R14`（`reference/14`）](../design/specs/reference/14_grammar_reference.md) §1.2、§1.5、附录 A |
| 诊断码 | [`R15`（`reference/15`）](../design/specs/reference/15_diagnostics_registry.md) |
| 属性 | [`R16`（`reference/16`）](../design/specs/reference/16_attributes_registry.md) |
| 内建类型与方法 | [`R17`（`reference/17`）](../design/specs/reference/17_builtins_registry.md) |
| 回归基线 | [`regression_catalog.md`](../design/specs/tests/regression_catalog.md) |
| 差分模糊种子登记 | [`fuzz_seeds.json`](../tests/fuzz_seeds.json) |
| 路线和切片 | [`next_full_implementation_plan.md`](../plan/next_full_implementation_plan.md) |
| 项目总纲和六大架构法则 | [`哲学与总纲.md`](../design/哲学与总纲.md) |

生成和校验命令见 [`spec_change_sop.md`](./spec_change_sop.md) §2。v2.0 全套规范冻结在 [`docs/design/archive/v2.0/`](../design/archive/v2.0/)，只作历史查证。

## 4. 旧编号对照

2026-11-03 之前的文档按旧版 `AGENTS.md` 的章节引用，历史文档不改，按下表找：

| 旧引用 | 现在的位置 |
| :--- | :--- |
| `AGENTS §1` | 本文件 §3 和 `AGENTS.md` §1 |
| `AGENTS §2` | [`implementation_sop.md`](./implementation_sop.md) §2 末段“文档闭环”（原 §0，2026-11-11 并入 §2） |
| `AGENTS §3.1`、`§3.2 第 N 条` | [`design_principles.md`](./design_principles.md)，条号不变 |
| `AGENTS §3.3 第 N 条` | [`spec_change_sop.md`](./spec_change_sop.md) §3 第 N 步 |
| `AGENTS §3.3 第 4 条` 的门禁纪律 | [`implementation_sop.md`](./implementation_sop.md) §6 第 6 条 |
| `AGENTS §4 第 N 条` | [`lessons.md`](./lessons.md)，条号不变 |
| `AGENTS §5 第 N 条` | [`project_discipline.md`](./project_discipline.md)，条号不变 |
| `docs/plan/git_commit_convention.md` | [`git_commit.md`](./git_commit.md) |
| `docs/plan/implementation_sop.md` | [`implementation_sop.md`](./implementation_sop.md) |
