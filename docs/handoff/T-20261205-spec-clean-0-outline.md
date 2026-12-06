# T-20261205-spec-clean-0-outline：`Spec-Clean-0`——`v0.2` 正式规范新章节大纲、100% 旧→新映射总表与净版拆单方案（纯文档）

- **来自 / 交给：** agy-code（起草）→ agy-code（`gemini-4-neon-high`）→ agy-acceptance（`gemini-4-neon-high`，对照 `HEAD` 逐项复核覆盖率、机读契约与拆单方案）
- **执行模式：** **手动文档线（不进编排器）**，纯文档单（不改现行规范卷、不改源码与语料；完成后通过对话交给 `agy-acceptance` 独立复核，由用户合入）。
- **所属方案：** [`2026-12-02_spec_archive_and_clean_rewrite_plan.md`](../plan/archive/2026-12-02_spec_archive_and_clean_rewrite_plan.md) §3 第 2 单（承接已验收合入的第 1 单 [`T-20261202-spec-archive-v02`](./T-20261202-spec-archive-v02.md)，合入提交 `f0082f3d`）。
- **分支和起点：** 从本文档合入后的最新 `develop` 拉出分支 `T-20261205-spec-clean-0-outline`。
- **工作位置：** 独立 `git worktree` 执行（不碰主工作区；开工前向用户明示“本单走手动文档线”与具体 worktree 路径）。
- **交付物：** 新建 `docs/plan/archive/spec_clean_outline_and_mapping.md`（供第 3 批 `Spec-Clean-1`～`N` 与第 4 单 `Spec-Clean-Cutover` 共用）；任务日志 `docs/log/tasks/T-20261205-spec-clean-0-outline.md` 放双向链接及盘点/覆盖校验所用的全部命令。
- **规范变更级别：** 无（本单不修改任何现行规范卷、归档文件、真值源、编译器源码或语料）。发现隐藏的规范矛盾或新缺口，只按 SOP 登记 [`spec_gap_ledger.md`](../ledger/spec_gap_ledger.md) 并写入本方案的“待用户裁定项”。
- **落地的提案：** 无。
- **可并行：** 与编译器核心轨（切片 C `C-1`～`C-4`）、`std` 轨（`JrtProfiler A2`）及 `tools/` 小工具单零文件重叠，可完全并行。

## 用户已定（已拍板约束，勿重复列为待裁定）

- **四步重排切流路线（2026-12-02 拍板）**：① 第 1 单归档冻结底稿与 20 份提案、迁改历史记录链接（**已完成并合入 `f0082f3d`**）；② 本单 `Spec-Clean-0` 定正式规范大纲、100% 旧→新映射总表、体例卡与拆单；③ 第 3 批 `Spec-Clean-1`～`N` 新旧错名并存撰写净版并 1:1 防漏条验收；④ 第 4 单 `Spec-Clean-Cutover` 切换编译器脚本与活入口链接后 `git rm` 拆除旧 `core/`、`surface/`、`next/`。
- **`SC-Q3 = B`（净版范围，2026-12-02 拍板）**：新正式语言规范覆盖全部已现行分卷 + `next/03` 已落地的同步单线程 GC 主体；未落地的远期扩展卷（`next/02` 并发与纤程、`next/06` 域际边界与 C FFI）单独归入候选扩展卷区（如 `candidate/`）。
- **源卷实测基线更正（对照 `HEAD` `bdb818be`）**：2026-12-02 方案稿曾误写“现行 15 卷”，实测现行 `docs/design/specs/` 共有 **20 份规范分卷**（另加总索引 `README.md`，不含 `runtime/`、`proposal/`、`tests/`）：
  - `core/` **6 卷**（`00`～`05`，全现行）；
  - `surface/` **3 卷**（`01`～`03`，全现行）；
  - `next/` **11 卷**：其中 **8 卷现行**（`00`、`01`、`04`、`05`、`07`、`08`、`09`、`10`）、**1 卷半现行候选**（`03` GC 与托管堆——同步单线程主体已完成，完整升格留 `v0.4`）、**2 卷远期候选/草案**（`02` 并发与纤程 [候选，`v0.4`]、`06` 域际边界 [草案，`v0.3`]）。
  - 因此本方案必须 **100% 覆盖全部 20 卷 + 总索引 `README.md`**（17 卷现行 + `next/03` 同步主体进入正式规范；`next/02`、`next/06` 及 `next/03` 的并发/未决部分按设计切入候选区或清晰标注）。`docs/design/specs/runtime/`（7 卷 + README）保持独立目录不混入语言参考，但在总索引中保留入口。
- **第 1 单验收附带用户裁定（2026-12-05，见 [`2026-12-05_spec_archive_v02_acceptance.md`](../tests/2026-12-05_spec_archive_v02_acceptance.md)）**：① `docs/design/archive/v0.2-working-specs/` 已永久只读，严禁修改；② 另立小工具单在 `Spec-Clean-Cutover` 前让 `preflight.ts` 第 7 项放行“台账状态列仅改链接路径、文字与锚点不变”的差异。

## 1. 必读

- 上级方案与第 1 单结果：
  - [`docs/plan/archive/2026-12-02_spec_archive_and_clean_rewrite_plan.md`](../plan/archive/2026-12-02_spec_archive_and_clean_rewrite_plan.md)（全文）
  - [`docs/handoff/T-20261202-spec-archive-v02.md`](./T-20261202-spec-archive-v02.md)（重点看“完成情况汇总 → 没做的”约 320 处未改链清单）
  - [`docs/tests/2026-12-05_spec_archive_v02_acceptance.md`](../tests/2026-12-05_spec_archive_v02_acceptance.md)（重点看“需留意事项”）
- 现行规范总索引与全部 20 份规范分卷：
  - [`docs/design/specs/README.md`](../design/specs/README.md)
  - `docs/design/specs/core/*.md`（6 卷）、`docs/design/specs/surface/*.md`（3 卷）、`docs/design/specs/next/*.md`（11 卷）
  - 相关台账：[`docs/ledger/spec_gap_ledger.md`](../ledger/spec_gap_ledger.md)（重点看 `G-05`、`G-55` 与全部开放项）
- 编译器与工具对规范路径与机读格式的硬依赖（实测核对，防止新目录布局破坏门禁）：
  - `compiler/src/grammar/ebnf_sync.ts`（`SPEC_DOC_REL` 及对关键字表、优先级表、附录 A EBNF 围栏的解析格式）
  - `compiler/src/diagnostics/registry_sync.ts`（`REGISTRY_DOC_REL`、`SPEC_DIRS_REL` 及表结构解析格式）
  - `compiler/src/attributes/registry_sync.ts`（`ATTR_DOC_REL`、`SPEC_DIRS_REL` 及表结构解析格式）
  - `compiler/src/sema/builtin_sync.ts`（`BUILTIN_DOC_REL` 及自动回填起止标记）
  - `compiler/tools/spec_audit.ts`（`ZERO_DEBT_VOLUMES`、`listSpecs()` 扫描顶层 `docs/design/specs/*.md` 的坑、`keyOf()`、D1 交叉引用正则与 `--check-file <md> --zero-debt` 单文件审计机制）
  - `compiler/tests/diagnostics/run_tests.ts`、`compiler/tests/builtins/run_tests.ts`、`compiler/tests/naming/corpus.ts`

## 2. 要做什么

新建 **`docs/plan/archive/spec_clean_outline_and_mapping.md`**，写齐以下六节。**所有卷数、行数、节数、代码块数、代码路径与行号均须在实时 `HEAD` 上用可复现命令实测并写明命令与提交号；工作量预估等非实测项一律标“目标值（待实测）”。**

### 2.1 §1 源卷全量盘点与结构痛点诊断

1. **20 卷 + 总索引量化盘点表**：逐卷实测列出路径、成熟度、行数/字节数、`##` 一级节数、`###` 二级节数、附录数、现行 `jenny` 代码块数（含 `spec_audit.ts` D1～D5 现状计数）、删除线（`~~`）行数与补丁注记密度。
2. **机读契约清单**：逐一核对 4 个 `*-sync` 脚本与 `spec_audit.ts` 所依赖的精确路径常量、Markdown 标题/表格/围栏/HTML 注释起止标记（精确到 `文件:行号`），写明哪些机读区块在誊写时必须**字节/语义严格兼容**以保障切流后生成物 **0 字节变化**。
3. **跨卷重叠与历史病灶清单**：逐一列出须在重排中消解的重复和割裂点，至少覆盖：
   - `surface/01` 与 `next/00` 的词法/语法/控制流重复；
   - `core/00` 总纲/公理层、`core/05` 17 行存储类别卡片与各域专卷（`next/04`、`05`、`07`、`03`）的职责边界与跨引用方式；
   - `surface/03`（`new` 表达式与最小标准库表面）与 `next/10`（内建登记表）的重叠与职责分工；
   - `next/03` 中已落地的同步单线程 GC 主体 vs `v0.4` 并发根/纤程内容及附录 C（未定回收策略候选）的切分边界；
   - 已知待顺手收口的措辞/示例债务（含 `G-55` `next/07 §2` 第 4 条残留，以及 `ZERO_DEBT_VOLUMES` 四卷外剩余的 `G-05` 混写示例块实测清单）。

### 2.2 §2 新版正式规范目录布局与章节大纲

1. **目录结构与并存期零干扰设计**：
   - 给出彻底摆脱 `core/surface/next` 历史三分法的目录布局与命名规范（例如 `docs/design/specs/reference/` 存放正式语言参考各章与注册表 + `docs/design/specs/candidate/` 存放未落地远期候选卷 `next/02`、`next/06`，总索引仍在 `docs/design/specs/README.md`，`runtime/`、`proposal/`、`tests/` 目录保持不动）。
   - **明确论证并存期零干扰**：核实新目录在 `Spec-Clean-1`～`N` 推进期间不会被现有 `spec_audit.ts`（注意其 `listSpecs()` 扫 `docs/design/specs/*.md` 顶层文件且 `keyOf()` 只认 `core|surface|next`）、`registry_sync.ts`、`docs_audit.ts` 误扫或破坏门禁；同时证明每写完一章即可运行 `node compiler/tools/spec_audit.ts --check-file <新章路径> --zero-debt` 独立机检。
2. **正式规范章节大纲**：
   - 给出完整章节列表（章号、文件名、短代号、篇组归属、定位与主要二级节大纲），结构应清晰面向“语言参考读者 + C99 后端/运行时实现者 + AI 编码知识抽取”，避免历史演进痕迹；
   - 明确 4 份机读真值源（文法 EBNF、诊断码注册表、属性登记表、内建登记表）的独立章位，便于未来持续同步与机器解析；
   - 给出新版 `docs/design/specs/README.md` 总索引结构草图（含导航地图、版本与成熟度说明、`reference/` / `candidate/` / `runtime/` / `proposal/` / `tests/` / `archive/` 六区职责分工）。

### 2.3 §3《旧卷每节 → 新章每节 100% 覆盖映射总表》（核心交付）

- 对全部 **20 份源卷**（`core/00`～`05`、`surface/01`～`03`、`next/00`～`10`）的**每一个 `##` 一级节与每一个附录**（凡一节内容须拆入多个新章，或包含部分迁入/部分进 `candidate/`/部分剥离的，**必须展开到 `###` 二级节**），逐行建立映射表：
  - 列：`旧卷` | `旧节号与标题` | `处置方式`（`迁入净版` / `合并去重（注明主承接节）` / `按切分线拆入正式与候选` / `剥离历史流水账（注明取代出处）` / `移入 candidate/` / `机读表原样迁移`） | `目标新章与新节` | `誊写要点与防漏备忘`（标注必须扶正的括号/脚注边界规则、保留的公理编号 `A1`–`A16` / 存储卡片 / 诊断码引用、`G-55` 顺手修正等）。
- **机械 100% 覆盖自检**：用可复现脚本在 `HEAD` 上核验：
  1. 20 份源卷中所有 `##` 节与附录标题在 §3 映射表中的覆盖率必须为 **100%**（`0` 遗漏）；
  2. §3 映射表中所有“目标新章”均存在于 §2 大纲中（`0` 悬空目标）；
  3. §2 大纲中每个正式章都有明确内容来源（`0` 空章）。
  将脚本命令与实测覆盖率结果写进文档与任务日志。

### 2.4 §4 净版正式规范写作体例卡（供第 3 批与验收线共用）

给出清晰可执行的红线与体例规则：
1. **卷首元信息模板**：统一格式（章节定位、成熟度、适用版本、`v0.2` 工作底稿查证入口说明——注意不让活规范大段回链 `archive/`，遵守铁律 11 精神，仅在总索引统一说明历史归档入口）。
2. **清洗准则（删噪音不删规则）**：
   - 必须清理：删除线（`~~...~~`）、“原设计 / 改写理由”历史对比脚注、“2026-11-xx P-xx 补丁”编年体注记、已过时的 `【MVP】`/`【vNext】`/`【deferred】` 过渡标签、旧 `§0 裁定总览` 流水账；
   - **严禁丢失**：隐藏在括号、脚注、修订说明中的有效边界规则、特例、公理编号（`A1`–`A16`、`K-0`～`K-6`、`KA`/`KB`/`KR`）、诊断码与故障名引用、不可删除的 L2 “目标值（待实测）”标注——全部扶正为一等正文明文条文；
   - **严禁改义**：不得借誊写之机私自修改任何语言规则、诊断码含义、ABI 契约或未决裁定；遇到源卷间实质矛盾时，不私下择一，须立即停下或登记 `spec_gap_ledger.md` 提请用户裁定。
3. **代码示例与零债门禁**：规范 `jenny` / `jenny expect=CODE` / `jenny skip=m6` / `jenny fragment` 四类围栏用法，要求新正式章全部通过 `spec_audit.ts --check-file <章> --zero-debt`。
4. **跨章引用体例**：统一新章短代号（例如 `R01 §3.2` 或 `ref/01 §3.2`）与相对 Markdown 链接规范，并明确第 4 单 `spec_audit.ts` D1 正则如何适配。

### 2.5 §5 第 3 批（净版誊写）与第 4 单（切流收官）拆单方案

1. **第 3 批（`Spec-Clean-1`～`N`）拆单**：
   - 按主题内聚、字节体量均衡、文件完全互斥（支持并行跑编排）拆分实施单（基准参考为 3 单；若按约 1.3 MB 源卷总规模拆 4 单更利于单轮上下文质量与 1:1 防漏条验收，可比较 3 单 vs 4 单并给出推荐）；
   - 每单写明：负责的新章清单、对应源卷总字节、走编排的配置建议（`skip_regress: true` + 每章必跑 `spec_audit --check-file --zero-debt`）、独立验收 1:1 防漏条核查法（逐节勾对 §3 映射表 + 抽检括号边界规则扶正）。
2. **第 4 单（`Spec-Clean-Cutover`）完整清单**：
   - 精确列出编译器与测试侧须同步改路径的全部文件与行号（4 个 `*-sync`、`spec_audit.ts`、`compiler/tests/{diagnostics,builtins,naming}/` 等），明确验真铁律：**切换后重跑四个 `*-sync` / `*-check`，所有 `.gen.ts` 与 `GRAMMAR_CHECKLIST.md`（除源路径注释行外，若有）生成逻辑产物零语义差异**（具体注释行策略写清）；
   - 实测清点全仓仍指向旧 `docs/design/specs/{README.md,core,surface,next}` 的**全部现行链接**，分为两类：
     - A 类：活入口清单（`AGENTS.md`、`MEMORY.md`、`ROADMAP.md`、`docs/rules/**`、`regression_catalog.md`、`35_k0_axiom_examples.md`、`formal/README.md`、活跃 `docs/plan/*.md`、活跃 `proposal/*.md` 等）——切向新正式章；
     - B 类：第 1 单未覆盖的约 320 处历史/混合目录链接（`specs/tests/independent/`、`00_syntax_dry_run.md`/`tests/archive/`/`axiom_r1/`、`docs/design/memory/`、`docs/ledger/`、`docs/research/`、`docs/design/tools/`、`docs/orchestrator/`、`compiler/README.md` 等）——逐目录判定应“改指 `archive/v0.2-working-specs/specs/`”还是“切向新正式章”，写入 §6 请用户一次性拍板；
   - 明确前置依赖：必须在 `Spec-Clean-Cutover` 开工前合入 `preflight.ts` 第 7 项放行“台账状态列仅改链接路径”的小工具单。

### 2.6 §6 待用户裁定项（集中一张表）

把本方案中所有须用户拍板的架构与口径选择集中成一张表（每项列：编号、议题、出处/现状、候选方案、推荐及理由），尽量一次列完，至少涵盖：
- 新正式规范目录布局与短代号体系；
- `next/03` 同步主体与并发/未决回收策略附录的切分与安置方式；
- 第 3 批拆单数量与划分（3 单 vs 4 单）；
- 四卷外剩余 `G-05` 混写示例块是否随第 3 批一并拆清并把全部新正式章纳入 `ZERO_DEBT_VOLUMES`；
- 第 1 单遗留约 320 处未归类链接的目录级分流（哪些指归档、哪些切新章）；
- `spec_audit.ts` 与四个 `*-sync` 切流时，生成物头注释的源路径更新口径。

## 3. 不做什么

- **不修改任何现有规范卷**（`docs/design/specs/**` 严格零改动）；
- **严禁触碰 `docs/design/archive/**`**（受永久只读守卫保护）；
- 不修改编译器源码、真值源生成物、测试语料、`library/`、`formal/` 或 `tools/`；
- 不起草第 3 批与第 4 单的交接单（等本单验收并经用户拍板 §6 裁定表后再起草）。

## 4. 需要停下来问用户

- 盘点中若发现多处核心规范卷之间存在无法靠单一解释判定的实质语义矛盾、足以阻塞章节大纲结构划分时，再停下来请用户裁定；常规的章节组织取舍与目录分流选择一律写入 §6 待用户裁定表，不在本单中途反复打断。

## 5. 完成标准

1. `docs/plan/archive/spec_clean_outline_and_mapping.md` 完整包含 §1～§6 六节，所有量化数字与代码路径/行号均附可复现命令与 `HEAD` 提交号。
2. §3 映射表经脚本复测确认：**全部 20 份源卷的每一个 `##` 一级节与每一个附录 100% 映射、0 遗漏、0 悬空目标新章**。
3. 改动范围严格限于新建设计方案、任务日志、本交接单完成汇总（及如有新发现的规范缺口台账，须按 SOP 领号）；`docs/design/specs/`、`docs/design/archive/`、`compiler/`、`library/`、`tools/` 零改动。
4. `node tools/preflight.ts --task T-20261205-spec-clean-0-outline --base develop` 退出码 `0`；`node compiler/tools/docs_audit.ts --all` 退出码 `0`（0 新增失效链接）。
5. **闭环**：补全任务日志 `docs/log/tasks/T-20261205-spec-clean-0-outline.md`（含与设计方案的双向链接、全部实测命令、`## 需留意事项（告知）`、`## 流程摩擦`）；在本交接单末尾追加 `## 完成情况汇总`（`🔎 自检通过，待独立验收`）。

## 验收线核查要点（给 `agy-acceptance`）

- **100% 节级覆盖实测复核**：在导出副本上独立写/重跑脚本提取 20 份源卷的全部 `##` 节与附录标题，与 §3 映射表做集合差，确认 **0 遗漏、0 虚构旧节号、0 悬空新章**；抽查至少 10 个包含复杂子节或历史补丁的章节（尤其 `core/00`、`core/02`、`next/00`、`next/01`、`next/03`、`next/04`、`next/05`），核查是否有重要 `###` 子节、公理编号或边界规则被错误标为“剥离历史流水账”。
- **机读契约与并存期门禁核查**：对照 `ebnf_sync.ts`、`diagnostics/registry_sync.ts`、`attributes/registry_sync.ts`、`builtin_sync.ts`、`spec_audit.ts` 源码，逐项核实方案 §1.2 与 §2.1 给出的路径常量、解析锚点与并存期零干扰论证是否准确无遗漏（重点核对 `spec_audit.ts:57` 顶层扫描与 `keyOf()`）。
- **链接盘点与切流清单核查**：抽检 §5.2 列出的编译器路径常量与全仓剩余旧链接目录分类（对照 `T-20261202-spec-archive-v02` 汇总表与当前 `HEAD` 实测），确认没有漏掉 `docs/design/specs/` 依赖方。
- **范围与越界检查**：确认未修改任何规范卷、归档文件、编译器源码或语料；若新登台账，核实已在 `meta/ledger-seq` 正式领号。

## 完成后

1. 全部改动提交到分支 `T-20261205-spec-clean-0-outline`（不推送、不合入 `develop`）。主题带 `[agy-code]` 前缀；`Agent: agy-code`、`Task: T-20261205-spec-clean-0-outline` 与 `Co-Authored-By` 三行连写在最后一段。
2. 向用户汇报完成情况与实测摘要，等待交给 `agy-acceptance` 做独立复核验收。

## 完成情况汇总

- **状态：** 🔎 自检通过，待独立验收（实施 `agy-code`，2026-12-05，手动文档线）
- **分支与工作位置：** `T-20261205-spec-clean-0-outline`（起点 `develop` `2188ae5b`；独立 worktree `F:/projects/.worktrees/jenny/T-20261205-spec-clean-0-outline`；未合入、未推送）
- **提交：** `0b994a4f`（`docs(plan)` 方案正文）、本日志与汇总一笔（`docs(tasks)`）
- **核心交付：** [`docs/plan/archive/spec_clean_outline_and_mapping.md`](../plan/archive/spec_clean_outline_and_mapping.md)
- **任务日志：** [`docs/log/tasks/T-20261205-spec-clean-0-outline.md`](../log/tasks/T-20261205-spec-clean-0-outline.md)
- **台账：** 无需更新台账（未发现阻塞大纲划分的新跨卷实质语义矛盾）
- **改动范围确认：** 严格限于 `docs/plan/archive/spec_clean_outline_and_mapping.md`、`docs/log/tasks/T-20261205-spec-clean-0-outline.md` 与本交接单完成情况汇总；`docs/design/specs/`、`docs/design/archive/`、`compiler/`、`library/`、`tools/` 零改动。

### 做了什么

1. **§1 源卷全量盘点与痛点诊断**：基于 `HEAD 2188ae5b` 实测全部 20 卷 + 总索引量化指标（9,692 行 / 1,382.5 KB / 183 顶层节 / 321 二级节 / 67 `jenny` 块 / 91 删除线行 / `spec_audit` `D1=20, D2=0, D3=13, D3f=26, D4=68, D5=49`）；逐行号梳理 4 个 `*-sync`、`spec_audit.ts` 与 5 份测试语料的机读契约（`MC-1`–`MC-6`）；诊断 5 大重叠与病灶（含 `G-55`、`G-05` 四卷外 5 处混写块、以及 `next/02 §5`/`§7.2` 现行条款错位）。
2. **§2 新版目录布局与 17+2 章节大纲**：规划 `docs/design/specs/reference/`（4 篇 17 章 `R01`–`R17`，其中 `R14`–`R17` 为 4 份独立机读真值源）+ `docs/design/specs/candidate/`（`C01`–`C02`）；基于源码行号论证并存期对 `spec_audit.ts:57,65`、`registry_sync.ts:13` 等门禁零干扰并给出单章 `--check-file --zero-debt` + 诊断/属性快速补盲做法。
3. **§3 100% 旧→新节级映射总表**：覆盖 20 卷 + 总索引全部 187 个顶层 `##` 节与附录（另展开 44 条 `###` 子节，共 231 行）；经独立只读脚本双向集合差校验确认 **100.0% 覆盖、0 遗漏、0 虚构、0 悬空目标、0 空章**。
4. **§4 体例卡、§5 拆单与切流清单、§6 待裁定表**：制定净版清洗/扶正/零债红线与 `Rxx §y.z` 引用体例；推荐按四大篇拆 **4 单**（`Spec-Clean-1`～`4`，文件 100% 互斥）；清点第 4 单全部编译器/测试/工具/形式化路径依赖与全仓 **794 处**剩余外部旧规范链接（A 类活入口 470 + B 类遗留 324）；将 7 项待拍板决策集中写入 §6（`SC0-Q1`～`SC0-Q7`）。

## 验收结论

- **结论：** 已验收（`PASS_WITH_NOTES`）
- **验收方与日期：** `agy-acceptance`（2026-12-05，手动文档线）
- **验收对象：** `T-20261205-spec-clean-0-outline` @ `c2aa20cd`（基准 `develop` `2188ae5b`，共 2 笔提交，仅改动 3 份文档）
- **验收报告：** [`docs/tests/2026-12-05_spec_clean_0_outline_acceptance.md`](../tests/2026-12-05_spec_clean_0_outline_acceptance.md)
- **关键实测摘要：**
  - 导出副本独立脚本双向集合差复核：20 卷 + 总索引 187 顶层 `##` 节 + 44 展开 `###` 子节（10 个父节全量展开）= 231 行，**100.0% 覆盖、0 遗漏、0 虚构、0 悬空目标、0 空章**；
  - 临时共享克隆 `preflight.ts` 退出码 `0`（第 1–5 项 PASS，第 6–9 项 SKIP）；导出副本 `docs_audit.ts --all` 退出码 `0`（0 新增失效链接）、`spec_audit.ts --json` 退出码 `0`（21 文件 D1–D5 逐格一致）；
  - 并存期零干扰实测确认：`reference/`、`candidate/` 新增含违例文件时旧门禁（`spec_audit`、`diag-check`、`attr-check`）均退出码 `0`，单文件 `--check-file --zero-debt` 精准拦截退出码 `1`；
  - 15 份复杂源卷深度抽查与源码逐行核查确认 `MC-1`–`MC-6` 及全仓硬依赖无遗漏；5 条不阻塞合入的细节勘误与第 3/4 批防漏提醒（含 `next/00 附录 B.2 第 7 条` 其余 3 项解析消歧规则、`next/04 §8.3` 已废止口径、两处汇总小笔误）已写入验收报告“需留意事项（告知）”。
- **后续动作：** 等待用户合入 `develop` 并一次性拍板方案 §6 的 `SC0-Q1`～`SC0-Q7`，随后起草第 3 批（`Spec-Clean-1`～`4`）交接单。
