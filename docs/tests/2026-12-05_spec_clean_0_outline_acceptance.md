# 验收报告：T-20261205-spec-clean-0-outline（`Spec-Clean-0`——`v0.2` 正式规范新章节大纲、100% 旧→新映射总表与净版拆单方案）

- **验收方**：`agy-acceptance`（独立验收，手动文档线）
- **日期**：2026-12-05
- **验收对象**：分支 `T-20261205-spec-clean-0-outline`，待验提交 `c2aa20cd`（相对基准 `develop` `2188ae5b` 共 2 笔：`0b994a4f` `docs(plan)` 方案正文、`c2aa20cd` `docs(tasks)` 日志与交接汇总；改动严格限于 3 份文档，+792 / -0）
- **交接单**：[`docs/handoff/T-20261205-spec-clean-0-outline.md`](../handoff/T-20261205-spec-clean-0-outline.md)；任务日志：[`docs/log/tasks/T-20261205-spec-clean-0-outline.md`](../log/tasks/T-20261205-spec-clean-0-outline.md)；交付方案：[`docs/plan/archive/spec_clean_outline_and_mapping.md`](../plan/archive/spec_clean_outline_and_mapping.md)
- **结论**：**已验收**（`PASS_WITH_NOTES`）。方案 §1～§6 六节完整，20 份规范源卷 + 总索引全部 187 个顶层 `##` 节与附录 + 44 个展开 `###` 子节在导出副本经独立脚本复核达到 **100.0% 覆盖、0 遗漏、0 虚构、0 悬空目标、0 空章**；6 项机读契约（`MC-1`–`MC-6`）与并存期零干扰均经源码与实测验证成立；改动范围严格零越界。另查出 5 条不阻塞合入的细节勘误与第 3/4 批防漏提醒（见“需留意事项（告知）”），交付后续拍板与起草第 3 批交接单时直接吸收。

---

## 1. 门禁与只读复测实测表（导出副本 / 临时共享克隆，提交 `c2aa20cd`）

| 项 | 命令与运行环境 | 实测结果 |
| :--- | :--- | :--- |
| 改动范围与越界检查 | `git diff --stat develop..T-20261205-spec-clean-0-outline` | 仅改动 3 份文档：`docs/plan/archive/spec_clean_outline_and_mapping.md`（+697）、`docs/log/tasks/T-20261205-spec-clean-0-outline.md`（+78）、`docs/handoff/T-20261205-spec-clean-0-outline.md`（+17）；`docs/design/specs/`、`docs/design/archive/`、`compiler/`、`library/`、`tools/`、`formal/`、`docs/ledger/` **严格零改动** |
| 提交格式与尾标 | `git log develop..T-20261205-spec-clean-0-outline` | 2 笔提交按 `docs(plan)` → `docs(tasks)` 拆分，均带 `[agy-code]` 前缀及 `Agent:` / `Task:` / `Co-Authored-By:` 三行尾标 |
| `preflight.ts` | 临时共享克隆 `node tools/preflight.ts --task T-20261205-spec-clean-0-outline --base develop` | **退出码 0**（41.5 秒）：第 1 项四大真值源零漂移 PASS（26.6s）、第 2 项三件套闭环 PASS、第 3 项防越界/归档只读/密钥扫描 PASS、第 4 项 `TEMP(` PASS、第 5 项尾标 PASS；第 6–9 项 SKIP（未触及源码/台账/规范/`formal/`） |
| `docs_audit.ts --all` | 导出副本 `node compiler/tools/docs_audit.ts --all` | **退出码 0**：核心文档失效链接 **0 个**（224 文件）；全仓非归档失效链接 179 个（与基线 `2188ae5b` 一致，本单 **0 新增失效链接**） |
| `spec_audit.ts --json` | 导出副本 `cd compiler && node tools/spec_audit.ts --json` | **退出码 0**：20 卷 D1–D5 逐卷实测与方案 §1.1 **100% 逐格一致**（20 卷合计 `20/0/13/26/68/49`，`README.md` `0/0/0/0/1/1`） |
| 100% 节级覆盖独立复核 | 导出副本自写只读脚本双向集合差（见 §2） | 20 卷 + 总索引共 **187** 顶层 `##` 节（20 卷 183 + `README` 4），§3 映射 **187** 顶层行 + **44** 展开 `###` 子节行 = **231** 行；`Missing=0`、`Fabricated H2=0`、`Fabricated H3=0`、`MissingExpandedChild=0`（10 个展开父节 44/44 子节全覆盖）、`Dangling=0`、`Empty=0` |
| 并存期零干扰实测 | 导出副本向新建 `reference/01_probe.md` 与 `candidate/01_probe.md` 注入 D3 + D5 违例后实跑 | `spec_audit.ts --json` 退出码 **0**、`diag-check` 退出码 **0**、`attr-check` 退出码 **0**（旧门禁 100% 跳过新子目录）；单文件 `spec_audit.ts --check-file ../docs/design/specs/reference/01_probe.md --zero-debt` 退出码 **1**（精准拦截 D3 + D5 共 2 条违例） |
| 全量 `regress --full --with-cli` / `--catalog` / `patch_census` / `impact_scan` / 新种子 `fuzz` | — | **未跑（按验收 SOP §2.2 文档设计类任务口径）**：本单仅修改 3 份中性路径文档（`isRegressNeutralPath` 全命中），`compiler/`、`library/`、`docs/design/specs/`、`docs/ledger/`、`tools/`、`formal/` 严格零改动；`preflight` 第 1 项已核验四大真值源零漂移，无需重跑约 20 分钟全量回归与 fuzz |

**实施方自报数字核对**：
- 20 份源卷总字节 `1,415,664 B`（`1,382.5 KB`）、`README.md` `19,473 B`、152 正文 `##` + 31 附录 = 183 顶层节（加 `README` 4 节共 187）、321 `###` 节、91 行删除线、四卷外 5 处 `✅`/`❌` 混写块（`core/02:430`、`core/03:247`、`core/04:348`、`next/02:632`、`next/06:98`）、全部 21 份文件 `D1`–`D5` 计数、以及基线 `2188ae5b` 全仓外部旧规范链接 **84 文件 / 794 处**（A 类 43 文件 470 处 + B 类 41 文件 324 处，提交态含本方案自身 1 处 `README.md` 链接为 85 文件 795 处）**全部复现一致**。
- 发现两处统计汇总笔误（不涉及规范规则或覆盖率）：① §1.1 第 22/47 行合计将表内 20 卷 `jenny` 代码块明细之和 **`67（31/7/1/28）`** 误写为 `67（29/7/1/30）`（表内各卷明细行均正确）；② §6 `SC0-Q6` 选项 A 括号中“286 / 35 / 3”的拆分对 `docs/ledger/` 17 处做了 15/2 粗估，详见“需留意事项”。另行数口径采用 `split("\n").length`（含末行换行多计 1 行/文件，实际换行数为 20 卷 9,672 行、`README.md` 135 行）。

---

## 2. 交接单四项验收要点逐项核查

### 2.1 100% 节级覆盖实测与 15 份复杂源卷深度抽查

在导出副本上运行独立只读脚本，逐卷比对全部 20 卷 + `README.md` 的非代码块 `##` / `###` 标题与方案 §3 映射表：
- 覆盖闭包：`Missing H2 = 0`、`Fabricated H2 = 0`、`Fabricated H3 = 0`、`Dangling target chapters = 0`、`Empty chapters = 0`；
- 展开子节完整性：10 个含 `[展开子节]` 的父 `##` 节（`core/00 §9` 3/3、`core/03 §3` 8/8、`core/04 §2` 5/5、`next/00 §1` 7/7、`next/02 §5` 2/2、`next/02 §7` 2/2、`next/03 §2` 4/4、`next/03 §3` 4/4、`next/03 §8` 6/6、`next/04 §8` 3/3）**44/44 子节全部覆盖、0 遗漏**；
- 深度抽查 **15 份源卷** 中全部被标为“剥离历史流水账”或“按切分线拆入正式与候选”的节（覆盖交接单重点点名的 `core/00`、`core/02`、`next/00`、`next/01`、`next/03`、`next/04`、`next/05` 及 `core/01`、`core/03`、`core/04`、`surface/01`–`03`、`next/02`、`next/07`）：
  - `core/00` §9、附录 A/B/D：`§9.1`–`§9.2` 属过时 MVP/vNext 划分、`§9.3` 核心仲裁原则与依赖图迁入 `R06 §1.2`；附录 B 6 条已删线关闭、余 2 条由 `C02` 承接；附录 D（K5 联合接口表）完整迁入 `R06 附录 A`，无有效规则流失；
  - `core/01`、`core/02`、`core/03`、`core/04`、`surface/01`–`03` 各附录：均已落地正文、合并入 `R09 附录 A`（保留原 `B.4` `from` 第二动机判据）或归单一真值源 `R15`，无误剥离；
  - `next/01` §4 准确抓出原卷 `### 4.3` 排在 `### 4.2` 之前的编号倒挂；附录 A/B 均已关闭归档；
  - `next/02` §5 & §7.2 敏锐识别 `v0.2` 编译器已落地现行的 `Send`/`Sync`、`E0704` 与 `ThreadLocal` `E0713` 错位并提炼至 `R06 §6`（列入 `SC0-Q2` 裁定），结构判断准确；
  - `next/03` §0、§2.3、§3.3、§8.2、§10、附录 A–D：逐节对照原文确认同步单线程现行条款均在正文 §1–§9/§11–§13 完整承接，历史路线对照与异步帧切分合理；
  - `next/05` §0、附录 A/B 与 `next/07` §0、§2（核实 L76 确实残留 `G-55` 冲突措辞）、附录（5 条全关闭）：处置准确；
  - **抽查发现 2 处细节须在第 3 批防漏留意**：① `next/00 附录 B.2 第 7 条`（L843）除 `is TypePath {` 消歧外，还包含条件位抑制构造表达式、裸 `Ident` 绑定消歧、块尾值 × ASI 显式分号规则共 4 项解析硬规则，剥离前须全部核实扶正（见“需留意事项”第 1 条）；② `next/04 §8.3 in_finalizer 守卫`（L685）原文已是一行废止说明（“第九轮第 40 条删除：域销毁不运行用户代码”），并非现行守卫逻辑（见“需留意事项”第 2 条）。

### 2.2 机读契约与并存期零干扰核查（源码逐行对照）

逐一对照源码核对方案 §1.2（`MC-1`–`MC-6`）与 §2.1：
- `compiler/src/grammar/ebnf_sync.ts`（L5,37,258-386）：`SPEC_DOC_REL`、`### 1.2`（`/共\s*(\d+)\s*个/` + 2 列关键字表）、`### 1.5`（`/（\s*(\d+)\s*级/` + 5 列 14 级优先级表 + `左`/`右`/`无结合`）、`"## 附录 A"` + ```` ```ebnf ```` 围栏——**100% 准确**；
- `compiler/src/diagnostics/registry_sync.ts`（L11-13,88-165,176）：`REGISTRY_DOC_REL`、`SPEC_DIRS_REL`、`## 2.`/`## 3.`/`## 4.` 三表列数（6/4/5）与 L176 历史硬编码旧路径头注释——**100% 准确**；
- `compiler/src/attributes/registry_sync.ts`（L11-13,82-148）：`ATTR_DOC_REL`、`SPEC_DIRS_REL`、`## 2.` 7 列及参数前导关键字校验、L148 动态头注释——**100% 准确**；
- `compiler/src/sema/builtin_sync.ts`（L7,25,2262-2290,2329）：`BUILTIN_DOC_REL` 与 4 对 `<!-- BUILTIN_*_START/END -->` 起止标记——**100% 准确**；
- `compiler/tools/spec_audit.ts`（L30-35,57,65,115,149,370-402）：`ZERO_DEBT_VOLUMES`、`listSpecs()` 非递归扫 4 个固定目录（含 `docs/design/specs/*.md` 顶层坑）、`keyOf()` 只认 `core|surface|next`、`--check-file` 跳过 `d2`——**100% 准确且经导出副本实测验证**。

### 2.3 全仓代码依赖与旧链接盘点核查

独立对导出副本 `compiler/`、`tools/`、`formal/` 执行全仓路径检索，并与方案 §5.2 A 表逐一比对：
- 阻断级编译器与单测硬编码（4 个 `*-sync`、`spec_audit.ts`、`diagnostics/run_tests.ts:121-123`、`builtins/run_tests.ts:902,924,1081,1151`、`spec_audit_tests.ts:226-272`）、历史辅助 `corpus.ts`、工具与提示词（`prompts.ts:179` 等）、形式化导出器与向量 JSON（`formal/tla/export_{teardown_vectors,traces}.ts` 及 `formal/vectors/*.json`）及源码注释 **全部命中，零遗漏**；
- 全仓非归档 Markdown 外部链接与第 1 单汇总表（[`2026-12-05_spec_archive_v02_acceptance.md`](./2026-12-05_spec_archive_v02_acceptance.md) 约 320 处遗留）实测吻合：A 类 43 文件 470 处 + B 类 41 文件 324 处 = 84 文件 794 处（含 3 处 B 类既有坏链；另 A 类 `docs/plan/next_full_implementation_plan.md:115` 含 1 处既有错拼坏链 `04_arena_and_region_memory.md`，见“需留意事项”第 5 条）。

### 2.4 撤回变异与修法性质判定

- **撤回变异**：本单为纯文档架构与映射方案单，不涉及任何源码逻辑变更，不适用代码撤回变异；针对方案核心架构声明（§2.1 并存期零干扰与单文件 `--zero-debt` 有效拦截），已在导出副本以“新建带违例 `reference/01_probe.md` + `candidate/01_probe.md`”方式做对抗实测，确认旧门禁 3 项全绿（0 误扫）且 `--check-file --zero-debt` 精准退出码 1（2 条违例）。
- **修法性质**：纯文档架构设计单（无代码改动、无补丁、无 `TEMP(` 临时措施、未改台账）。

---

## 需留意事项（告知）

1. **第 3 批防漏提醒——`next/00 附录 B.2 第 7 条` 含 4 项解析消歧规则**：方案 §3.11（L371）仅重点提醒了 `is TypePath {` 字段模式消歧（S1-1）；实读 `next/00:843` 原文，第 7 条还包含另外 3 项生效的解析器规则——① 条件位（`if`/`while`/`guard`/`for`/`match`/`@spin if`/契约子句）一律抑制构造表达式（`{` 视作块）；② 裸 `Ident` 模式按绑定消歧；③ 块尾值 × ASI 按“显式 `;` 才贬为语句”解读。起草 `Spec-Clean-1` / `Spec-Clean-4` 交接单时须明确要求剥离 `next/00 附录 B` 前将这 4 项全部核实扶正入 `R01`/`R14` 正文。
2. **第 3 批措辞提醒——`next/04 §8.3 in_finalizer 守卫` 已是废止条文**：方案 §2.2（`R11 §7`）与 §3.15（L461）将 `next/04 §8.3` 写作“完整迁入 `in_finalizer` 守卫联动规则”；实读 `next/04:685` 原文仅一行“第九轮第 40 条删除：域销毁不运行用户代码”（`in_finalizer` 守卫仅存在于托管堆 `next/03 §4.2`）。撰写 `R11 §7.2` 时只需一句正面陈述“域销毁不运行用户代码，不触碰托管堆析构与 `in_finalizer`”即可，勿将其误写为 Arena 现行守卫。
3. **两处非阻断统计汇总小笔误**：
   - 方案 §1.1 第 22 行与第 47 行合计将 20 卷 `jenny` 块表内明细之和 **`67（31/7/1/28）`** 误写为 `67（29/7/1/30）`（表格各卷明细行均正确）；
   - 方案 §6 `SC0-Q6` 选项 A 括号列举汇总实测为：历史推演/底稿等 271 处（不含 `ledger/`）+ 活指南/设计等 33 处（不含 `ledger/`）+ `docs/ledger/` 17 处（`builtin_gaps` 4、`builtin_inherent_impl` 5、`compiler` 2、`spec_gap_ledger` 6）+ 既有坏链 3 处 = 324 处；原文“共 286 / 35 处”相当于把 `docs/ledger/` 17 处按 15/2 粗估拆并，实际 `docs/ledger/` 17 处里卷首纪律与开放设计引用不止 2 处，第 4 单切流时应逐条核实这 17 处的归属。
4. **§3 两处多目标 `##` 节未拆 `[展开子节]` 行**：`core/00 §7`（目标 `R06 §6` & `C01 §8`）与 `surface/01 §1`（目标 `R01 §1`、`R14 §1.4–§1.5`）未单独展开 `###` 子节行，但已在“誊写要点与防漏备忘”列逐子节指明准确归属，第 3 批实施与 1:1 验收按备忘列逐子节核对即可。
5. **A 类既有起点坏链 1 处顺手修复提示**：`docs/plan/next_full_implementation_plan.md:115` 含 1 处拼错旧文件名的既有坏链（`../design/specs/next/04_arena_and_region_memory.md`，实际文件为 `04_arena.md`），已被归入 A 类 `docs/plan/` 63 处中，第 4 单切流时顺手修正为 `R11` 即可。

## 流程摩擦

无。
