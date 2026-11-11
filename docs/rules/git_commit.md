# Git 提交规范（按 C1 习惯）

> **状态**：2026-10-22 落盘。依据分支 `develop` 上 C1 窗口 `27c4c93..ab7be06` 的 17 次提交，不另起一套 Conventional Commits。
> **适用范围**：编译器重构（C1 起）及同一条线上的计划、规范回填、seed_10、落地日志。M0 更早的英文主题、`doces(fixed)`、无 type 的 `archive ...` 不作为样板。
> **对照**：工程闭环仍是 [`AGENTS.md`](../../AGENTS.md) 的 `plan → log → tests`。本文件只规定这些产物**如何进 Git**。

工作分支是 `develop`。`master` 与 `release/*` 不直接接收切片提交。

---

## 1. 主题

一行中文，正文留空。说明放落地日志，不放 commit body。主题前加 Agent 标识（2026-11-04 起），结尾带标记（2026-11-03 起）。用户手动提交（`human`）不作要求：

```text
[devin-impl] <主题>

Agent: devin-impl
Task: T-20261103-r7-b1
Co-Authored-By: ...
```

标记的含义、查询方法和钩子见 [`agent_collaboration.md`](./agent_collaboration.md) §3。

```
[<AgentName>] <type>(<scope>): <切片或主题>——<做法或验收数字>[；<补充>][/ <补充>]
```

- `type` 与 `scope` 用英文小写，冒号后一个空格。
- 破折号用 `——`。并列补充用 `；`，同一短语里的并列用 `/`。
- 主题里的数字必须是这次实测：`11/11`、`26正反例全过`、`54关键字/14级/104产生式`、`往返恒等 34/34 段`。未跑出的通过数不写进主题。
- 同一切片若回填了规范，写在同一条主题后部：`；规范回填…`。回填若是实现之后单独补的一轮，主题以 `规范回填` 起头，仍用 `feat(compiler)`。
- 不设 50 字符上限。C1.3、C1.4 一次提交可以含数十个文件，拆分单位是切片，不是目录，也不是单个文件。

无 scope 的 `docs:` 只用于落地日志。其他文档提交带 scope。

## 2. type(scope)

| type(scope) | 何时用 | C1 样例 |
| :--- | :--- | :--- |
| `docs(plan)` | 开工前的计划。可带同一次的日志附录、计划落锤的规范小改、以及不引用 feat 哈希的 MEMORY 条目 | `27c4c93` 立项；`3b7cdeb` 增补；`d5bd7cd` 迁移预判 |
| `docs(spec)` | 功能还没做的规范裁定。改了 EBNF 时，生成物 sha 跟在同一次提交 | `f49e50f` ASI 规则② |
| `feat(compiler)` | 一个切片的实现：源码、测试、该切片的规范回填、生成物、该切片迁移的 seed | `a78b72b` C1.1；`fae68d7` C1.2；`bdc0de8` C1.2 规范回填；`ef74bc0` C1.3；`53abf06` C1.4 |
| `feat(spec+compiler)` | 一条语言裁定和编译器 / 生成物同一次落地 | `d5a1a4e` InvariantBlock，106 产生式 |
| `docs` | feat 之后的落地日志。里程碑时加上 MEMORY | `dadf9bf`、`715265a`、`eb1cc0a`、`1930ec6`、`ab7be06` |
| `docs(compiler)` | 只改 `compiler/README.md`。不再跟一条日志提交 | `9582660` |
| `docs(agents)` | 修订 `AGENTS.md` 宪章。可带同一次的 `MEMORY.md` 条目与因章节变动而改的引用注释；不跟日志提交 | 2026-10-24 §3 去细则、新增 v2.0 教训 |
| `docs(audit)` | 规范一致性审计：审计报告（`docs/tests/`）、只读审计脚本（`compiler/tools/`）、对应日志与 MEMORY 条目；不改规范 | 2026-10-24 全卷一致性审计 |
| `docs(handoff)` | 派发交接文档（`docs/handoff/`），在任务开工之前 | 2026-11-03 |
| `docs(tasks)` | 任务日志和完成情况汇总，在该任务的实现提交之后 | `8ec8872` |
| `docs(rules)` | 修订 `docs/rules/` 下的工程规范，可带 `AGENTS.md` 入口的调整 | 2026-11-03 工程规范分层 |
| `docs(archive)` | 归档计划和 `MEMORY.md`（[`archive_sop.md`](./archive_sop.md)）；不和功能改动混在一起 | 2026-11-03 首轮归档 |
| `docs(regress)` | 回测清单（`docs/design/specs/tests/regression_catalog.md`）与只读回测脚本（`compiler/tools/regress.ts`）的建立与维护；不改规范与编译器源码 | 2026-10-28 回测清单建立 |
| `test(corpus)` | 规范语料（`compiler/tests/spec_corpus/`）与其执行脚本（`compiler/tools/spec_corpus.ts`）的切片；不改规范与编译器检查逻辑。后面单独跟一条 `docs:` 日志 | 2026-10-28 [规范语料补齐计划](../plan/archive/spec_corpus_plan.md) T1–T5 |
| `refactor(bench)` | 只改基准或 seed，没有编译器功能。后面单独跟一条 `docs:` 日志 | `cdcd256` 双区化，随后 `ab7be06` |
| `feat(formal)` | `formal/` 下的形式化验证模型、机器检查证明与可执行套件；不改现行规范与编译器源码 | 2026-11-11 核心内存模型 Lean 4 原型 |

新的 type 或 scope 先补进本表再用。这条线上不用 `fix`、`test`、`chore`，也不用无 type 的一句英文。

切片内的修复留在该切片的 `feat` 提交。落地之后的补丁：只改基准用 `refactor(bench)`，只改规范用 `docs(spec)`，改编译器实现用 `feat(compiler)`，主题写明是哪一刀的补丁。

## 3. 一个切片的提交顺序

1. **前置（可无）**：`docs(plan)` 或 `docs(spec)`。计划正文的立项、增补走 `docs(plan)`。测试还没过时不写落地日志。
2. **实现**：`feat(compiler)` 或 `feat(spec+compiler)`。测试代码在这一次里。规范回填若与实现同一轮，也在这一次里。
3. **回填若是后补的一轮**：再一条 `feat(compiler)`，主题写 `规范回填`。C1.2 的 `EscapeSeq`（104→105）就是这种后补，见 `bdc0de8`。
4. **落地日志**：实现提交之后的 `docs:`。正文要引用 feat 短哈希，所以这条必须严格晚于 feat，不能与 feat 对调，也不能 amend 进 feat。

计划里只改状态句或一两处口径时，留在该 feat 提交，不单开 `docs(plan)`。`d5a1a4e` 改了计划里的 invariant 口径，就是这样。

`docs(compiler)` 的 README 不需要第 4 步。`refactor(bench)` 需要第 4 步，不需要 MEMORY，除非它同时是里程碑。

## 4. 每次提交放什么

**`feat(compiler)` / `feat(spec+compiler)` 放：**

- `compiler/` 下该切片的源码与测试
- 随这次 EBNF 或生成器改动的生成物三件套：`compiler/src/grammar/jenny_grammar.spec.ts`、`compiler/GRAMMAR_CHECKLIST.md`、`compiler/src/syntax/index.gen.ts`
- 同一切片的规范回填（`docs/design/` 下被改的规范）
- 该切片迁移的 `benchmarks/seed_10/`

**同一次不放：** `MEMORY.md`，以及落地日志。引用 feat 哈希的 MEMORY 只能出现在后面的 `docs:` 提交。

**`docs:` 放：**

- 执行日志新增的一节
- 里程碑时的一条 `MEMORY.md`。中间切片可以不写 MEMORY，把结论并进下一次里程碑条目。C1.2 的日志提交 `715265a` 没有 MEMORY，结论写进了 C1.3 的条目

**`docs(plan)` 放：** 计划、同一次的日志附录、计划本身落锤的规范小改、不引用 feat 哈希的 MEMORY。不放功能代码。立项提交 `27c4c93` 同时改了计划、执行日志、卷 00 和 MEMORY，因为那次落锤的是计划本身。

验收数字写在落地日志的「验收实测」。C1 没有为测试另开 `docs/tests/` 提交。阶段报告若以后要进 `docs/tests/` 或 `docs/reports/`，单独一条 `docs` 提交，不塞进 feat。

## 5. 落地日志

C1 的载体是 [`docs/log/2026-10-21_m0_spec_freeze_execution_log.md`](../log/2026-10-21_m0_spec_freeze_execution_log.md) §14–§18，一节对应一条 `docs:` 提交。节内固定这几块，有则写，无则省：

- **交付**：落了哪些文件，行数或规模用实测
- **验收实测**：套件分数与退出码，写主线复验的数字
- **两阶段迭代闭环**：实现摩擦 → 规范回填或登记为待裁定
- **准出**：这一刀过没过，下一步是哪一刀

从 C2 起不再往 M0 冻结日志里追加。同一阶段追加到该阶段自己的执行日志，节结构与上面相同，文件名 `docs/log/YYYY-MM-DD_<阶段>_execution_log.md`。

C2 在本规范之前已经写了两份独立日志，补交时原样进入各自的 `docs:` 提交：

- [`docs/log/2026-10-22_c2_1_ownership_slice.md`](../log/2026-10-22_c2_1_ownership_slice.md)
- [`docs/log/2026-10-22_c2_2_syntax_diagnostics.md`](../log/2026-10-22_c2_2_syntax_diagnostics.md)

不回写进 M0 日志，也不为了对齐文件名而删掉重写。

## 6. MEMORY

[`MEMORY.md`](../../MEMORY.md) 一条勾选，引用**实现**提交的短哈希，不引用日志提交自己。样例是 C1.1 条目里的 `Commit \`a78b72b\``。

要写 MEMORY 的时机与宪章一致：里程碑完成、拍板一项语言设计、或跑出一组新的基准数据。中间切片只写落地日志。seed 双区化 `ab7be06` 只有日志，没有 MEMORY。

## 7. 生成物

`jenny_grammar.spec.ts`、`GRAMMAR_CHECKLIST.md`、`syntax/index.gen.ts` 只随改 EBNF 或生成器的那次提交进入仓库。不单开 “sync” 提交。只改规范、生成物仅 sha 变化时，跟 `docs(spec)` 走，见 `f49e50f`。这三份文件不手改。

## 8. 提交时不做的事

- 不把多个切片打成一次提交。
- 不把功能代码和落地日志或 MEMORY 打在同一次提交。
- 不 amend、不 rebase 已在 `develop` 上的提交。日志要引用的哈希以写日志时的 feat 为准。
- 主题不写未实测的通过数，正文不写长说明。
- 不使用 `doces(fixed): syntax error`（`1122abd`）、`archive old plan`（`bba5a9e`）、`archive prototype compiler`（`cd8608b`）这类主题。

## 9. C1 窗口对照

时间正序。`develop` @ `ab7be06` 时，这 17 次就是 C1 习惯的全部证据。

| 提交 | 主题 | 这次放了什么 |
| :--- | :--- | :--- |
| `27c4c93` | `docs(plan): 编译器重构立项——表驱动架构评估可行、EBNF真值源+特性门禁机制、两项语法裁定落锤（优先级14级分层/match臂->）` | 计划、日志附录、卷 00、MEMORY |
| `3b7cdeb` | `docs(plan): 编译器计划增补——GRAMMAR_CHECKLIST 清单生成 + syntax/ 生成式注册表可插拔架构` | 计划、日志附录 |
| `a78b72b` | `feat(compiler): C1.1 语法真值源闭环——ebnf_sync 四方校验 + 语法表/清单/注册表生成（54关键字/14级/104产生式）；规范回填3处标注缺口` | 编译器、测试、生成物、规范回填 |
| `dadf9bf` | `docs: C1.1 落地日志 + MEMORY 条目` | 日志 §14、MEMORY 引用 `a78b72b` |
| `fae68d7` | `feat(compiler): C1.2 词法器+围栏提取器——表驱动lexer/ASI状态机/SourceSpan凶案现场渲染/.jni围栏行号映射，26正反例全过` | 词法器与 26 个正反例 |
| `bdc0de8` | `feat(compiler): C1.2 规范回填——§1.6 注释与字面量细则 + EscapeSeq 产生式（105条）；B.2 新增 ASI 泛型歧义/多行字符串两项待裁定` | 后补回填 + 生成物 |
| `715265a` | `docs: C1.2 落地日志` | 只有日志 §15 |
| `f49e50f` | `docs(spec): ASI 规则②删去 <...> 层级跟踪（C1.3 前置裁定）；同步生成物 sha` | 规范裁定 + 生成物 sha |
| `d5bd7cd` | `docs(plan): seed_10 迁移预判——usize/invariant块/pub error 三类漂移实扫数据，invariant 块形式拟增补语法糖` | 计划两行 |
| `ef74bc0` | `feat(compiler): C1.3 全量递归下降+Pratt解析器——Surface AST/12特性模块注册表消费/105产生式语料覆盖/deferred可解析；规范B.2登记缺口族6/7` | 解析器、12 个特性模块、测试、B.2 登记 |
| `eb1cc0a` | `docs: C1.3 落地日志 + MEMORY 条目` | 日志 §16、MEMORY（含 C1.2） |
| `d5a1a4e` | `feat(spec+compiler): invariant 块形式语法糖落锤（InvariantBlock，106产生式）+ E0109 门禁码号裁定；生成物同步` | 规范、生成物、计划口径 |
| `53abf06` | `feat(compiler): C1.4 收官——ast_printer 往返恒等(24段)/feature_gate E0109/seed_10 全20文件迁移解析零诊断/清单状态列回填；规范回填 .as<T>()/try_as<T>() 与 LValue self 基部` | 编译器、测试、seed_10 迁移、规范回填 |
| `1930ec6` | `docs: C1.4 收官日志 + MEMORY（C1 整体验收通过）` | 日志 §17、MEMORY 引用 `53abf06` |
| `9582660` | `docs(compiler): README 架构与扩展指南——四法则/数据链/语法演进工作流四场景/命令速查` | 只有 README |
| `cdcd256` | `refactor(bench): seed_10 十个 .jni 双区化——jenny_decl/jenny_test 围栏拆分（宪章 §3.3 落地），往返恒等 34/34 段` | 只有十个 `.jni` |
| `ab7be06` | `docs: seed_10 双区化日志` | 只有日志 §18 |

## 10. 补交 C2.1 / C2.2 的记录

本规范落盘时（`be19439`）这两刀还在工作区。随后按切片拆开，没有打成一次混合提交，也没有写 MEMORY（C2 还没到阶段准出）：

| 切片 | 实现 | 日志 |
| :--- | :--- | :--- |
| C2.1 调用点三态与直线所有权 | `7854c48` | `38cb2fb` |
| C2.2 禁用语法与 ensures | `fdddbbd` | `64e63f5` |

共用文件按切片语义拆开：C2.1 只带 `CallArg.mode` / `OwnExpr` 与直线所有权；E0101–E0103 的恢复、E0104/E0107/E0108 与配对留在 C2.2。计划里的 C2.1 口径在 `7854c48`，C2.2 口径和状态句在 `fdddbbd`。C2 准出（M1）完成时再在那次日志提交里补 MEMORY。
