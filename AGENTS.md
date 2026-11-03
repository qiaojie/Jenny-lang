# AGENTS.md —— Jenny 语言项目 AI Agent 协同开发宪章

本文件是所有参与 **Spinning Jenny (`Jenny`)** 编程语言设计与开发的 AI Coding Agents 必须严格遵守的最高工程准则。

---

## 1. 启动前必读上下文 (Mandatory Onboarding)

在修改任何代码、规范或实验脚本之前，Agent 必须按以下优先级检视项目记忆与宪章：
1. **[`MEMORY.md`](./MEMORY.md)** & **[`ROADMAP.md`](./ROADMAP.md)**：了解当前所处的演进阶段（Stage 0 ~ Stage 4）、里程碑完成状态、已锁定的核心设计决策与本地工具链路径。
2. **[`docs/design/哲学与总纲.md`](./docs/design/哲学与总纲.md)**：理解 Jenny 的六大核心架构法则（`.jni` 文学化蓝图与 `.jn` 分离、一等公民契约、三态参数模式、Token 经济学、防膨胀构建、PL-LLM 联合演进）。
3. **[`docs/design/演进路线与最小验证集.md`](./docs/design/演进路线与最小验证集.md)**：明确当前阶段的 In-Scope 特性子集与准出指标（Gate Criteria），严禁跨阶段过度工程化。
4. **语言规范入口**：语言规则只以规范为准，本文件不复述（见 §3.1）。
   * **规范入口**：[`docs/design/specs/README.md`](./docs/design/specs/README.md)（2026-10-25 目录重组）。`core/`（L0 安全公理层）、`surface/`（L1 语义表面层）、`next/`（扩展卷组）只是卷组名，**目录不代表成熟度**：成熟度看卷首“成熟度”行（现行 = 实现依据；候选 / 草案 = 评审与纸面推演对象，不是实现依据），第一版编译器的实现范围看总索引“MVP 范围索引”与节级【MVP】标注；实施计划见 [`docs/plan/mvp_minimal_verifiable_plan.md`](./docs/plan/mvp_minimal_verifiable_plan.md)；
   * **文法单一真值源**：[`docs/design/specs/next/00_syntax_and_control_flow.md`](./docs/design/specs/next/00_syntax_and_control_flow.md) §1.2 关键字表、§1.5 优先级表与附录 A EBNF；编译器语法表由 `node src/jenny.ts grammar-sync` 生成、`grammar-check` 校验，禁止手改生成物；
   * **诊断码单一真值源**：[`docs/design/specs/next/08_diagnostics_registry.md`](./docs/design/specs/next/08_diagnostics_registry.md)（MVP 与 vNext 共用）；新诊断先登记再使用，编译器码表由 `node src/jenny.ts diag-sync` 生成、`diag-check` 校验规范与编译器引用；
   * **属性单一真值源**：[`docs/design/specs/next/09_attributes_registry.md`](./docs/design/specs/next/09_attributes_registry.md)（MVP 与 vNext 共用）；新属性先登记再使用，编译器属性表由 `node src/jenny.ts attr-sync` 生成、`attr-check` 校验规范中的 `@名字` 均已登记；
   * **内建类型与方法单一真值源**：[`docs/design/specs/next/10_builtins_registry.md`](./docs/design/specs/next/10_builtins_registry.md)（MVP 与 vNext 共用）；内建类型、内建错误、标量关联常量与内建方法先登记再使用，展示蓝图 `library/builtin/*.jni` 与编译器表 `compiler/src/sema/builtins.gen.ts` 由 `node src/jenny.ts builtin-sync` 双路生成、`builtin-check` 校验，禁止手改生成物；
   * **进行中的语言变更**：先看 `docs/plan/` 下状态为“已拍板 / 进行中”的提案，拍板结论以提案 §“拍板结论”为准；
   * **v2.0 归档**：全套 17 分卷已冻结为只读证据存档（[`docs/design/archive/v2.0/`](./docs/design/archive/v2.0/)），仅作历史查证，严禁当作现行规范引用或修改。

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
5. **实施流程看 [`docs/plan/implementation_sop.md`](./docs/plan/implementation_sop.md)**（草案，试行中）：
   * 计划模板、修复验收发现的步骤、提交态自检和交接方式以该文件为准；Devin 实施线用 `/jenny-slice` 启动。

---

## 3. 语言设计与规范工作原则

### 3.1 规范是语言规则的唯一出处

* 本文件只规定**工作纪律与设计取向**，不复述语法、关键字、诊断码、签名形态等语言细则。编写 `.jni` / `.jn`、规范示例与编译器测试时，以 §1 所列现行规范为准；规范没有写到的写法，不得凭印象臆造。
* 分工：**流程纪律以本文件为准，语言规则以规范为准**。发现规范之间、规范与编译器之间自相矛盾时，登记到计划或日志并请用户裁定，不自行择一。
* 不要把旧版本（v1.0 原型、v2.0 归档）或其他语言（Rust / C++ / Go）的习惯写法带入示例；拿不准时先查 `surface/01`（语法与控制流）与 `surface/02`（模块与 `.jni` 蓝图）。

### 3.2 稳定的设计取向（只列方向，细则见规范）

1. **AI-native 低心智负担**：不引入 Rust 式引用类型与生命周期参数，借用意图由参数三态（默认只读 / `mut` / `own`）表达。省掉的标注必须变成规范里**写全的**推理规则（“隐式可以，规则必须写全”）。任何受控例外只能经用户拍板写入规范。
2. **蓝图与实现分离**：`.jni` 文学化蓝图承载契约与验收，`.jn` 承载实现；模块私有实现不进蓝图；调用编码模型时剥离验收区做零信任盲测（细则见 `surface/02`）。
3. **规范三层冻结**：L0 安全公理层静态硬保证，修改必须纸面推演 + 编译器正反例；L1 语义表面层随实现迭代回填；L2 性能主张**只许测量回填，不许先验断言**，统一写成“目标值（待实测）”。
4. **两阶段迭代**：静态能证的静态证；证不了的走“编译期尽力证明 + 运行期检测 + 诊断报告 → 修正”，不要求代码第一次编写就满足全部形式化约束。
5. **范围纪律**：MVP 范围外的特性在规范中标 deferred，由编译器门禁拦截；vNext 卷进入实现前必须先完成推演与回归评审。

### 3.3 改语言的流程

1. **提案**：在 `docs/plan/` 写提案，说明动机、对 §4 第 1 条 A/B/C 三角的取舍、影响的规范卷与编译器消费者；
2. **拍板**：用户裁定前不改现行规范，新写法不得写进现行示例冒充合法语法；
3. **同批落地**：受影响的全部规范卷、文法真值源与生成物、编译器、语料与诊断文案在同一切片内切换，不留“部分卷新、部分卷旧”的中间态；
4. **验收**：按[回测清单](./docs/design/specs/tests/regression_catalog.md)回测，不凭印象挑用例：
   * `node compiler/tools/regress.ts` 全部通过，结果与清单 §1 基线逐项一致；基线变化须在日志中说明并更新清单；
   * **回归门禁使用纪律**：调试期用 `node compiler/tools/regress.ts --only E16,E28` 或单项脚本，成批改完再跑全量验证；提交前必须跑全量 `regress`（29/29 才准提交）；合入 `develop` 前与里程碑复验跑 `regress --full`（含语料 cross-check）；`--only` 输出标「部分运行，非门禁结论」，不得据此记录门禁通过；
   * 按清单 §2 从改动位置反查到的公理，其 §3 用例逐条回测：可执行的看脚本结果，纸面反例按原出处推导链重推；推导依据被本次改动触及的，重写推导链并在日志或推演报告中登记；
   * 跨卷的大规模改写先建拼写无关的基线，迁移后做结构差分，差异逐条登记理由。
5. **用例随规则同行**：新增或修改规则的同一切片内补正反例（可执行的进 35 号语料或编译器测试，纸面的写进推演报告或论证稿），并在回测清单登记；`node compiler/tools/regress.ts --catalog` 必须一致。只改清单、不写用例出处，或只写出处、不登记清单，都不算完成。

---

## 4. v2.0 翻车教训（每个 Agent 必须吸取）

v2.0 的 17 卷规范经六步全量纸面推演，确认 **100 项缺陷（🔴 致命 24 / 🟠 高危 46 / 🟡 中低危 30）**，且呈现“补一处、破三处”的结构性崩坏，于 2026-10-21 整体归档冻结，转向 MVP 重写（结论报告：[`docs/design/archive/v2.0/tests/v2.0_spec_dry_run_conclusion_report.md`](./docs/design/archive/v2.0/tests/v2.0_spec_dry_run_conclusion_report.md)）。以下教训对规范撰写、编译器实现与本文件的维护同样适用：

1. **先取舍，再设计**：v2.0 同时追求 A（编码心智负担最低）、B（编译期严格形式化安全）、C（全路径极致零成本），为了不加标注地证明一切微优化安全，把信息塞进大量互相碰撞的隐式规则。现行取舍是**保 A 与分层的 B，C 降级为实现期优化目标**；新特性提案必须写明它在三者间的取舍。
2. **隐式化不能转嫁代价（R-A）**：去掉用户标注，信息并不会消失，只会变成编译器规则。规则没写全就是未定义行为。v2.0 “无 `&T` 却处处依赖借用、借用绑定无定义”是头号痛点。
3. **不做全路径微优化（R-B）**：4B/8B 句柄分裂、移动式 GC、四态 SSO、错误暂存环、帧搬迁——每省一份常数成本，就换来一组跨卷交互规则。规范只承诺语义与 ABI，优化留给实现，并以实测为准。
4. **不要求先验完美证明（R-C）**：要求编写即通过副作用、SMT 边界、死锁、契约全部静态证明，语言层承载了过多证明义务，且与“先写、再观测、再修正”的真实工作方式相悖。
5. **不做过度承诺（R-D）**：“100% / 零开销 / 零重编 / <1ms”在推演中被逐一构造反例推翻。没有实测数据的数字一律写成“目标值（待实测）”，报告中的通过数只写实测结果。
6. **单一真值源（R-E）**：v2.0 的关键字（声称 42 个、实列 53 个）、文法（自称完整、缺 10+ 产生式）、优先级、诊断码（一码多义）、布局表分散在十余处人工维护，漂移不可避免。现在关键字 / 文法 / 优先级只在 next/00 维护、诊断码只在 next/08 登记，编译器表格由它们生成并校验。**本文件也受此约束**：v2.0 时代写进本文件的语法铁律（签名 `effects` 子句、指针记号、`<'a>` 全面禁令等）在规范演进后与现行规范冲突，正是同一失败模式，故已删除，只保留取向与流程。
7. **补丁前先推演，连环补丁要停**：L0 改动必须纸面推演 + 正反例。若一处修补引出别处缺口，停下来找结构性根因，不连续打补丁；跨卷修订逐触点核对，修订后做独立复审。
8. **层级不越界**：方法论或工具链文档不得改变语言规则（v2.0 曾由方法论分卷规定“调用点静默补全 `own`”）；语言规则只写在规范卷。
9. **示例即规范**：v2.0 旗舰示例有 8 处违规，各卷示例普遍与规则不符。规范示例与规则同等对待，尽量能被现行编译器解析；示例与规则冲突时视为规范缺陷修复，不容忍“示意代码”免检。
10. **里程碑做独立复验**：准出不以实现者自报为准，由主线复跑测试并做只读评审（C2 独立评审即从“全绿”中查出 1 Blocker + 9 Major）。
11. **新关键字优先上下文化，大迁移先建基线**（2026-10 命名统一的经验）：
    * 全局保留字会误伤值命名空间与已拍板 API（`weak` 全局保留曾使 `.weak()` 无法解析）；新增的语言词优先做成只在特定文法位置生效的上下文关键字；
    * 大规模记号迁移的顺序是：建拼写无关的语义基线 → 用旧解析器定位、一次性改写 → 切换编译器 → 结构差分，差异逐条有据；
    * 叙述历史的旧名（“更名自 …”“原设计 …”）与物理布局记法保留原样，不做机械替换。

---

## 5. 渐进式实证演进纪律 (Empirical Co-Design Discipline)

1. **小步快跑，数据说话**：
   * 任何新语法提案或编译器特性修改，优先在 `benchmarks/seed_10/` 上衡量五大指标（**TCR** Token 压缩比、**ECC** 上下文容量、**$\text{Pass}@1 / \text{Heal}@k$**、**SHR** 幻觉率、**HCS** 人类可读性）。
2. **标准库 (`library/std/`) 分形迭代 Checklist 纪律**：
   * 推进任何 `library/std/` 子域开发或裁剪时，必须遵循 [`library/std/CHECKLIST.md`](./library/std/CHECKLIST.md) 与各子目录 `library/std/<domain>/CHECKLIST.md` 的四阶闭环（`Plan Checklist -> .jni Blueprint -> .jn Implementation -> spindle std-check Verify`），严禁无契约盲写或堆积非正交冗余 API。
3. **保持 `MEMORY.md` 实时更新**：
   * 每当完成一个里程碑、拍板一项新的语言设计调整、或跑出一组新的基准实验数据后，Agent 必须主动将关键结论更新至 [`MEMORY.md`](./MEMORY.md)。
   * MEMORY.md 只记当前有效的结论、工作纪律与环境；完成的里程碑压成一行索引（细节留在 `docs/log/`）；被取代的裁定与过时内容移入 [`docs/memo/`](./docs/memo/) 归档，不在 MEMORY.md 中并存新旧两种说法。
4. **保持规范文档一致性**：
   * 若语言特性发生演进，必须同步更新 `docs/design/specs/` 下所有受影响的规范文档（归档目录 `docs/design/archive/` 为只读证据存档，严禁修改），绝不允许文档间出现互相矛盾的旧语法。
5. **仓库内 Markdown 链接一律使用相对路径**：
   * 在项目仓库内落盘的所有 `.md` 文档（如 `README.md`、`AGENTS.md`、`MEMORY.md`、`docs/**/*.md`）中，文档间引用**必须使用标准相对路径**（如 `./docs/design/哲学与总纲.md` 或 `../plan/archive/stage0_jenny_nano_plan.md`），**严禁在仓库 `.md` 文件内写入 `file:///f:/...` 本机绝对路径或 URL 编码的乱码文件名**，以保证 Git 仓库跨平台与 GitHub/GitLab 渲染的可移植性（仅在对话框聊天回复中才使用 IDE 要求的 `file:///` 链接）。
6. **对外开源仓库 (`public/`) 全英文工作语言与 `docs/zh/` 双语归档铁律**：
   * `public/` 目录是对外发布的开源版本仓库，**其默认工作语言为英文（English）**；
   * 每次将主仓库同步至 `public/` 时，**必须将所有对外文档（`public/README.md`、`public/ROADMAP.md`、`public/compiler/README.md`、`public/library/**/*.md`、`public/benchmarks/**/*.jni`、`public/docs/{design,roadmap,reports}/**/*.md`）以及代码中的注释/文档字符串/提示文案（`public/compiler/`、`public/benchmarks/`、`public/library/`、`public/tools/`）全部翻译为地道、准确的英文**（直接用中文原文覆盖英文文件属严重违规）；
   * `AGENTS.md`、`MEMORY.md`、`docs/log`、`docs/plan`、`docs/tests`、`docs/archive`、`docs/memo` 这些内部开发文档不对外发布，`docs/reports`仅发布阶段性报告。
   * 同时在 `public/docs/zh/`（以及顶层 `README_zh.md`、`ROADMAP_zh.md`、`docs/paper/spinning_jenny_paper_zh.md`）下完整保留对应的中文版文档，确保中英文读者均可无障碍查阅。
