# AGENTS.md —— Jenny 项目 Agent 工作入口

所有 Agent 都要遵守本文件。这里只放**每次都要知道的事**，细则按需读 [`docs/rules/`](./docs/rules/README.md)。

**不要在这里加细则。** 语言规则写在规范卷，流程细则写在 `docs/rules/`。本文件控制在 8 KB 内。

## 1. 开工先做

1. 读 [`MEMORY.md`](./MEMORY.md) 的 §1（当前状态）。需要时再看其他节，不要整篇读。
2. **用户说“执行 `<任务 ID>`”时，** 读 `docs/handoff/<任务 ID>.md`，按里面的内容做，完成后在文末写“完成情况汇总”。
3. 按下表读当前任务需要的文档。

## 2. 按任务找规则

| 要做什么 | 读什么 |
| :--- | :--- |
| 实施切片、修复验收发现 | [`implementation_sop.md`](./docs/rules/implementation_sop.md)（Devin 用 `/jenny-slice`） |
| 独立验收、核对第 0 步、写留出探针 | [`acceptance_sop.md`](./docs/rules/acceptance_sop.md) |
| 检索编译器代码、查架构与避坑指南 | [`compiler_architecture_guide.md`](./docs/rules/compiler_architecture_guide.md) |
| 添加或修改语言规则、文法、诊断、属性、内建 | [`spec_change_sop.md`](./docs/rules/spec_change_sop.md) |
| 接任务、派任务 | [`agent_collaboration.md`](./docs/rules/agent_collaboration.md) |
| 提交 Git | [`git_commit.md`](./docs/rules/git_commit.md) |
| 归档计划和 `MEMORY.md` | [`archive_sop.md`](./docs/rules/archive_sop.md) |
| 设计语言特性、写规范示例 | [`design_principles.md`](./docs/rules/design_principles.md)、[`lessons.md`](./docs/rules/lessons.md) |
| 基准实验、标准库、`public/` 同步 | [`project_discipline.md`](./docs/rules/project_discipline.md) |
| 形式化验证线协同（`formal/`、`E42`、`formal_check.ts`） | [`formal_pipeline_integration_design.md`](./docs/design/tools/formal_pipeline_integration_design.md) |
| 其他，或找不到 | [`docs/rules/README.md`](./docs/rules/README.md) |

语言规则看[规范总索引](./docs/design/specs/README.md)。

## 3. 铁律

1. **语言规则只以规范为准。** 规范没写的写法不臆造；规范之间、规范与编译器矛盾时，登记后请用户裁定，不自行择一。
2. **单一真值源。** 文法、诊断码、属性、内建都先登记再使用，生成物由 `*-sync` 生成，禁止手改。
3. **拍板前不改现行规范。** 改语言走提案，受影响的规范、生成物、编译器、语料同批切换。
4. **先计划，后动手。** 流程是 `plan → log → tests`，先写用例跑红，再实现。
5. **连环补丁要停。** 修一处破一处时，停下来找根因；同类问题连续两轮复发，写结构方案，等用户确认。每项修复都要标明是根本解决还是临时补丁，临时补丁要登记退役计划；实施和验收都要记录（[实施 SOP](./docs/rules/implementation_sop.md) §4.1）。
6. **准出不以实现者自报为准。** 实施方只写到“自检通过，待独立验收”，只有验收线能写“已验收”。
7. **只报实测。** 日志只写提交态实测的数字；没有实测的数字写成“目标值（待实测）”。
8. **用户确认的方案不能悄悄缩小。** 要缩小先问，没做的内容写进交接。
9. **保护工作区。** 只提交自己任务的文件；变异实验在导出副本上做；有未提交改动时不用 `git checkout -- <路径>`、`git restore`、`git reset --hard`、`git clean`。
10. **提交要可追踪，任务要闭环。** 每次提交的主题前加 `[<Agent 标识>]`，结尾带 `Agent:`、`Task:` 标记（用户手动提交不作要求）；每个任务有 `docs/log/tasks/<任务 ID>.md` 和交接文档 `docs/handoff/<任务 ID>.md`（用户当面派的手动单可写短版，2026-12-09 用户定），完成后在交接文档写汇总。除了交接文档和用户派给你的任务提交，只有用户要求时才提交；推送一律等用户要求；例外一是任何模式下运行 `node tools/ledger_seq.ts alloc` 领台账号时推送发号孤儿分支 `meta/ledger-seq`（只推这一个分支，用户 2026-12-09 授权）；例外二是编排模式（[编排设计](./docs/design/tools/agent_orchestrator_design.md)）下，编排器可推送本单的 `orch/<任务 ID>` 工作分支（用户 2026-11-20 授权），独立验收通过后可在主工作区干净时将本单合入本地 `develop` 并提交 `plan.md` 收口状态（只合入与提交本地 `develop`，绝不推送，用户 2026-11-26 授权），`develop` / `master` 的推送与 `master` 合并仍一律由用户执行。
11. **`docs/design/archive/` 已入库文件只读。** 任何提交都不得修改、删除或移出；只有 `docs(archive)` 提交可向新归档子目录写入（[归档 SOP](./docs/rules/archive_sop.md) §6）。归档是证据存档，不当现行规范引用。
12. 用**简体中文**和用户交流。

## 4. 项目速览

**Spinning Jenny（`Jenny`）** 是面向 AI 编码的编程语言：`.jni` 蓝图和 `.jn` 实现分离，不引入 Rust 式引用类型和生命周期参数，用参数三态（默认只读、`mut`、`own`）表达借用意图。取舍是**保低心智负担和分层的安全保证，零成本降级为实现期优化目标**。

| 位置 | 内容 |
| :--- | :--- |
| `MEMORY.md` | 当前状态、裁定提要、环境、里程碑索引 |
| `docs/rules/` | 工程规范 |
| `docs/design/specs/` | 语言规范（`core/`、`surface/`、`next/`、`proposal/`、`tests/`） |
| `docs/plan/`、`docs/log/`、`docs/tests/`、`docs/handoff/`、`docs/ledger/` | 计划、日志、验收报告、任务交接、问题与临时措施台账 |
| `compiler/` | 编译器和参考执行（`jrt`）；回归：`node compiler/tools/regress.ts` |
| `library/`、`benchmarks/` | 内建蓝图和标准库、基准 |
