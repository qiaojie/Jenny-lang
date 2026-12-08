# 实证与仓库纪律

> **何时读**：做基准实验、推进标准库、维护 `MEMORY.md`、写仓库文档、同步 `public/` 时。
> **编号**：沿用原 `AGENTS.md` §5 的条号。

1. **小步快跑，数据说话**：
   * 任何新语法提案或编译器特性修改，优先在 `benchmarks/seed_10/` 上衡量五大指标（**TCR** Token 压缩比、**ECC** 上下文容量、**$\text{Pass}@1 / \text{Heal}@k$**、**SHR** 幻觉率、**HCS** 人类可读性）。
2. **标准库 (`library/std/`) 分形迭代 Checklist 与正式版准出纪律**：
   * 推进任何 `library/std/` 子域开发或裁剪时，必须遵循 [`library/std/CHECKLIST.md`](../../library/std/CHECKLIST.md) 与 [`std_production_bar.md`](./std_production_bar.md)（四级成熟度挂牌、人工交互共创冻结 `.jni` → `frozen_jni` 盲写 `.jn`、七条正式版硬红线 `R-Std-1`～`R-Std-7`），严禁无契约盲写、堆积非正交冗余 API 或粉饰 `Stub`/`Prototype` 原型；
   * **标准库原生全英文纪律（`R-Std-7`）**：为直接支撑对外开源发布，`library/std/` 下所有文档（`CHECKLIST.md`、`.jni` Markdown 正文与表格）、代码注释（`//`、`/* */`）及 `test "..."` 描述必须**直接在主仓库中以地道英文编写**（`Frozen-Blueprint` / `Production` 模块强制零 CJK 字符），免去同步 `public/library/std/` 时的二次人工翻译。
3. **保持 `MEMORY.md` 实时更新**：
   * 每当完成一个里程碑、拍板一项新的语言设计调整、或跑出一组新的基准实验数据后，Agent 必须主动将关键结论更新至 [`MEMORY.md`](../../MEMORY.md)。
   * MEMORY.md 只记当前有效的结论、工作纪律与环境；完成的里程碑压成一行索引（细节留在 `docs/log/`）；被取代的裁定与过时内容移入 [`docs/memo/`](../memo) 归档，不在 MEMORY.md 中并存新旧两种说法。
4. **保持规范文档一致性**：
   * 若语言特性发生演进，必须同步更新 `docs/design/specs/` 下所有受影响的规范文档（归档目录 `docs/design/archive/` 为只读证据存档，严禁修改），绝不允许文档间出现互相矛盾的旧语法。
5. **仓库内 Markdown 链接一律使用相对路径**：
   * 在项目仓库内落盘的所有 `.md` 文档（如 `README.md`、`AGENTS.md`、`MEMORY.md`、`docs/**/*.md`）中，文档间引用**必须使用标准相对路径**（如 `./docs/design/哲学与总纲.md` 或 `../plan/archive/stage0_jenny_nano_plan.md`），**严禁在仓库 `.md` 文件内写入 `file:///f:/...` 本机绝对路径或 URL 编码的乱码文件名**，以保证 Git 仓库跨平台与 GitHub/GitLab 渲染的可移植性（仅在对话框聊天回复中才使用 IDE 要求的 `file:///` 链接）。
6. **对外开源仓库 (`public/`) 全英文工作语言与 `docs/zh/` 双语归档铁律**：
   * `public/` 目录是对外发布的开源版本仓库，**其默认工作语言为英文（English）**；
   * 每次将主仓库同步至 `public/` 时，**必须将所有对外文档（`public/README.md`、`public/ROADMAP.md`、`public/compiler/README.md`、`public/library/**/*.md`、`public/benchmarks/**/*.jni`、`public/docs/{design,roadmap,reports}/**/*.md`）以及代码中的注释/文档字符串/提示文案（`public/compiler/`、`public/benchmarks/`、`public/library/`、`public/tools/`）全部翻译为地道、准确的英文**（直接用中文原文覆盖英文文件属严重违规）；
   * `AGENTS.md`、`MEMORY.md`、`docs/rules`、`docs/log`、`docs/plan`、`docs/tests`、`docs/archive`、`docs/memo` 这些内部开发文档不对外发布，`docs/reports`仅发布阶段性报告。
   * 同时在 `public/docs/zh/`（以及顶层 `README_zh.md`、`ROADMAP_zh.md`、`docs/paper/spinning_jenny_paper_zh.md`）下完整保留对应的中文版文档，确保中英文读者均可无障碍查阅。
