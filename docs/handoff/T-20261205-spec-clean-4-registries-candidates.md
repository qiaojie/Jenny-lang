# T-20261205-spec-clean-4-registries-candidates：`Spec-Clean-4`——第四篇机读真值源章（`R14`–`R17`）与远期候选卷（`C01`–`C02`）净版誊写

- **来自 / 交给：** agy-acceptance（起草）→ agy-code（`gemini-4-neon-high`）→ claude-acceptance（`opus-high`）
- **执行模式：** 自动编排，串行批次 [`B-20261205-spec-clean-rewrite`](../orchestrator/batches/B-20261205-spec-clean-rewrite/plan.md) **第 1 单**（无批内前置；先落地 4 份真值源章与 2 份候选卷，为后续 `Spec-Clean-2`/`1`/`3` 提供卷首固定相对链接目标），**不跑第 0 步（`step0_required: false`）**（完整章节大纲、100% 映射表与体例卡已在已验收并拍板的 [`spec_clean_outline_and_mapping.md`](../plan/archive/spec_clean_outline_and_mapping.md) 中冻结）。
- **所属方案：** [`spec_clean_outline_and_mapping.md`](../plan/archive/spec_clean_outline_and_mapping.md) §1.2（`MC-1`–`MC-4`）、§2.2、§3.11（`§1.1`–`§1.6` & 附录 A）、§3.13、§3.14（`§3.3` 并发衔接）、§3.17、§3.19–§3.21、§4、§5.1、§7（2026-12-05 用户拍板 `SC0-Q1`～`SC0-Q7` 全选 A）。
- **分支和起点：** 编排器从最新 `origin/develop` 创建 `orch/T-20261205-spec-clean-4-registries-candidates`。
- **工作位置：** 独立 worktree，不碰主工作区。
- **结构设计卡：** 不适用（共用已验收并拍板的 [`spec_clean_outline_and_mapping.md`](../plan/archive/spec_clean_outline_and_mapping.md)；任务日志须放双向链接与空 `impact-predict` 清单）。
- **规范变更级别：** 纯重排誊写（仅在新增子目录 `docs/design/specs/reference/` 与 `docs/design/specs/candidate/` 新建 6 份文档；旧 `core/`、`surface/`、`next/`、`specs/README.md`、`archive/`、编译器源码、生成物、台账、`library/` 均严格零改动）。
- **落地的提案：** 无。
- **台账：** 本单不修改台账（`G-05` / `G-55` 留第 4 单 `Spec-Clean-Cutover` 统一关闭；如誊写中发现源卷间新的实质语义矛盾，按体例卡 §4.2 第 3 条停报 `NEED_HUMAN`）。

## 用户已定（已拍板约束，勿重复列为待裁定）

1. **`SC0-Q1 = A`**：新正式语言参考置于 `docs/design/specs/reference/`（短代号 `R01`–`R17`），远期候选卷置于 `docs/design/specs/candidate/`（短代号 `C01`–`C02`）；文法 EBNF 独立成章 **`R14`**。
2. **`SC0-Q2 = A`**：`next/02` 中已落地现行的同步世界 `Send`/`Sync` 封闭判定、`static` `E0704` 与 `ThreadLocal` `E0713` 归正式章 `R06 §6`（由第 2 单撰写）；本单撰写的 **`C01`** 仅保留并发类型扩展行（`shared`/`Fiber`/`Channel`/`LocalChannel`/`SyncContext`、`@tls static` 并发分流、`FiberLocal` 三分对比），并在卷首与对应节锚定 `` `R06 §6` ``。
3. **`SC0-Q3 = A`**：`next/03 §3.3` 异步续体帧 GC 根枚举耦合协议完整迁入本单撰写的 **`C01 §1.6`**（含冷纤程登记、`ACTION_CANCEL` 逐字段先析构后摘根、状态感知追踪）。
4. **`SC0-Q4 = A` & `SC0-Q5 = A`**：本单新建 4 份正式真值源章（`R14`–`R17`）须全部通过 `spec_audit.ts --check-file <章> --zero-debt`（`D1=D3=D3f=D5=0`）；`C01`、`C02` 属远期候选/草案卷，保留候选/草案成熟度与 `🔬` 标记，不跑 `--zero-debt`。
5. **并存期跨章链接口径（防止单文件 D1 失效链接）**：引用本单内已落地的 `R14`–`R17`、`C01`–`C02` 时使用相对 Markdown 链接；引用尚未落盘的 `R01`–`R13` 时**一律写纯短代号文本**（如 `` `R06 §6` ``、`` `R05 §1` ``，符合方案 §4.4 第 1 条），严禁写出尚不存在的 `./01_*.md`～`./13_*.md` 相对链接。
6. **铁律 11 活规范零回链**：6 份新文档正文均不得大段回链 `docs/design/archive/`。

## 1. 必读

- 权威蓝图与体例卡：[`docs/plan/archive/spec_clean_outline_and_mapping.md`](../plan/archive/spec_clean_outline_and_mapping.md)（§1.2 `MC-1`–`MC-4`、§2.1–§2.2、§3.11/§3.13/§3.14/§3.17/§3.19–§3.21、§4、§5.1、§7）
- 本单对应源卷（只读参照，严禁修改）：
  - `docs/design/specs/next/00_syntax_and_control_flow.md`（§1.1–§1.6、附录 A、以及核查附录 B.2 第 7 条中与 `§1.4` ASI 块尾值相关的消歧规则）
  - `docs/design/specs/next/08_diagnostics_registry.md`（全卷）
  - `docs/design/specs/next/09_attributes_registry.md`（全卷）
  - `docs/design/specs/next/10_builtins_registry.md`（全卷）
  - `docs/design/specs/next/02_concurrency_and_fiber.md`（全卷）
  - `docs/design/specs/next/03_gc_and_managed_heap.md`（仅 `### 3.3` 异步续体帧）
  - `docs/design/specs/next/06_domain_boundary.md`（全卷）
- 机读解析脚本（只读对照，确保 100% 兼容）：`compiler/src/grammar/ebnf_sync.ts`、`compiler/src/diagnostics/registry_sync.ts`、`compiler/src/attributes/registry_sync.ts`、`compiler/src/sema/builtin_sync.ts`

## 2. 要做什么

严格按 [`spec_clean_outline_and_mapping.md`](../plan/archive/spec_clean_outline_and_mapping.md) §3 映射表与 §4 体例卡，新建以下 **6 份文档**：

1. **`docs/design/specs/reference/14_grammar_reference.md`（`R14`：词法、优先级与完整 ISO EBNF）**：
   - 承接 `next/00` §1.1–§1.6 与附录 A，并吸收 `surface/01` §1.2–§1.3 去重内容；
   - **严守机读契约 `MC-1`**：保留 `### 1.2`（标题含 `共 49 个`）+ 2 列关键字表保序、保留 `### 1.5`（标题含 `（14 级`）+ 5 列 14 级优先级表保序（含 `(deferred)` 与精确结合律字样 `左`/`右`/`无结合`）、保留 `## 附录 A` + 完整 ```` ```ebnf ```` 围栏块（144 条产生式、`(* === A.x === *)` 分节横幅与全部 `deferred` 注释严格原样迁移，零语义增删）；
   - 清洗删除线、补丁注记与 `§1.6` 第 5 条中的“待裁定”触发词（改为指向活跃提案 `P-06`，消除 D5）；按验收防漏补记核实 `next/00 附录 B.2 第 7 条` 中“块尾值 × ASI 显式 `;` 才贬为语句”规则已完整落入 `R14 §1.4`。
2. **`docs/design/specs/reference/15_diagnostics_registry.md`（`R15`：编译期诊断码与运行期故障名注册表）**：
   - 承接 `next/08` 全卷；**严守机读契约 `MC-2`**：保持 `## 2.`（6 列 144 码）、`## 3.`（4 列 28 别名）、`## 4.`（5 列 27 故障名）节号、列数、全部码号/全名/级别/状态零改动；
   - “定义处”列全部更新为新短代号（`Rxx §y` / `C01 §y` / `C02`），顺手修复现状 4 处 D1 深层/失效引用（含原 L120 `surface/01 §7` → `R05 §8`），确保每条 `Rxx §y` 指向 §2.2 大纲中的真实节号。
3. **`docs/design/specs/reference/16_attributes_registry.md`（`R16`：属性登记表）**：
   - 承接 `next/09` 全卷；**严守机读契约 `MC-3`**：保持 `## 2.`（7 列 11 属性）节号、列数及属性名/状态/类别/附着位置/参数前导关键字零改动；
   - “定义处”列更新为新短代号（顺手修复原 L28 两处 `next/01 §1.7` → `R03 §1.2`），完整保留 `§3` 6 条维护规则（含 `U1` 声明/实现属性二分）。
4. **`docs/design/specs/reference/17_builtins_registry.md`（`R17`：内建类型与方法汇总登记表）**：
   - 承接 `next/10` 全卷；**严守机读契约 `MC-4`**：完整保留 4 对 HTML 注释起止标记（`BUILTIN_TYPES` / `BUILTIN_ERRORS` / `BUILTIN_CONSTS` / `BUILTIN_METHODS`）；
   - 标记外散文按体例卡清洗并补漏 `arena.jni` 提及、更新跨章引用为新短代号；标记内 4 张表保持与当前 `library/builtin/*.jni`经 `backfillNext10Doc` 生成结果字节级一致（本单不修改 `library/builtin/*.jni`，`spec = "..."` 元数据刷新按 `SC0-Q7 = A` 留第 4 单统一切换）。
5. **`docs/design/specs/candidate/01_concurrency_and_fiber.md`（`C01`：并发、纤程、结构化并发与同步共享）**：
   - 承接 `next/02` 全卷（剥离历史 `附录 A`；`§5`/`§7.2` 仅保留并发扩展行并锚定 `` `R06 §6` ``；`附录 B`/`C` 顺延为 `C01 附录 A`/`B`）+ 承接 `next/03 §3.3` 异步续体帧 GC 根枚举协议于 `C01 §1.6`；保留候选（`v0.4`）成熟度；跨章引用统一改用新短代号（引用 `R14`–`R17`、`C02` 可用相对链接，引用 `R01`–`R13` 写纯短代号）。
6. **`docs/design/specs/candidate/02_domain_boundary_and_ffi.md`（`C02`：域际迁移通道与外来内存 `raw T`）**：
   - 承接 `next/06` 全卷（`Part A`、`Part B`、`附录 A`、`附录 B`），保持草案（`v0.3`/`v0.4`）成熟度与 `🔬` 标记；`附录 A` 改为本卷独立登记（不再依赖已剥离的 `core/00 附录 B`）；跨章引用统一改用新短代号。

## 3. 不做什么

- **严禁修改**任何旧规范卷（`docs/design/specs/{README.md,core,surface,next}/**`）、`docs/design/archive/**`、编译器源码、生成物、`library/builtin/*.jni`、`tools/` 或台账；
- 不新建 `R01`–`R13`（分属后三单）。

## 4. 完成标准

1. **单章零债机检（4 份正式章全过）**：对 `R14`–`R17` 逐章运行：
   ```bash
   cd compiler && node tools/spec_audit.ts --check-file ../docs/design/specs/reference/<章>.md --zero-debt
   ```
   每章退出码均为 `0`（`D1=D3=D3f=D5=0`）。
2. **四套机读解析器干跑对拍（0 违规、0 逻辑差异）**：在只读 Node 命令中分别加载并解析新建的 `R14`–`R17` 与旧 `next/00`/`08`/`09`/`10` 逐字段比对：
   - `R14`：`parseKeywordTable`（49 关键字）、`parseOperatorTable`（14 级）、`extractEbnfBlock` + 产生式解析（144 条产生式）与旧 `next/00` 产出逻辑数据结构 100% 相等，0 违规；
   - `R15`：`parseRegistry(R15)` 0 违规，144 码 / 28 别名 / 27 故障名的码号/全名/级别/状态/别名归属与旧 `next/08` 100% 相等；
   - `R16`：`parseAttrRegistry(R16)` 0 违规，11 属性全部机读字段（除 `definedAt` 更新为新短代号外）与旧 `next/09` 100% 相等；
   - `R17`：`backfillNext10Doc(R17, parseBuiltinJniFiles(root))` 输出与 `R17` 自身字节级完全一致。
3. **诊断码与 `@属性` 补盲扫检**：用只读 Node 命令调用 `diagnostics/registry_sync.ts` 的 `scanSpecDocs` 与 `attributes/registry_sync.ts` 的 `scanSpecAttributes` 扫检本单新建的 6 份文档，确认 0 未登记诊断码、0 错全名、0 未登记 `@属性`。
4. **文档链接与编排预检**：
   - 任务日志必须含与 [`spec_clean_outline_and_mapping.md`](../plan/archive/spec_clean_outline_and_mapping.md) 的双向链接，以及空 `impact-predict` 代码块（`{"expected_new_reject":[],"expected_new_accept":[],"expected_other_change":[]}`）；
   - `node compiler/tools/docs_audit.ts --all` 退出码 `0`（核心文档 0 失效链接，本单 0 新增失效链接）；
   - `node tools/preflight.ts --task T-20261205-spec-clean-4-registries-candidates --base origin/develop` 退出码 `0`（全仓 `impact_scan` 0 变化）；
   - `cd compiler && node tools/regress.ts` 与 `--catalog` 全部通过（并存期旧门禁零受扰）。
5. **闭环**：补齐任务日志（含逐节核对勾单、`## 需留意事项（告知）`、`## 流程摩擦`）并在本文档末尾追加 `## 完成情况汇总`。

## 验收线核查要点（给独立验收）

- **机读对拍复测**：在导出副本独立重跑上述四套机读解析器对拍与 `--check-file --zero-debt`，确认 `R14`–`R17` 与旧真值源逻辑数据 0 差异；
- **1:1 防漏条核查**：逐行对照 [`spec_clean_outline_and_mapping.md`](../plan/archive/spec_clean_outline_and_mapping.md) §3.11（§1.1–§1.6 & 附录 A）、§3.13、§3.14（§3.3）、§3.17、§3.19–§3.21，重点抽查 `R14 §1.4` ASI 块尾值规则、`R15`/`R16` 新短代号映射准确性、`C01 §1.6` 异步帧完整度与 `C01 §5`/`§7.2` 并发边界；
- **范围检查**：确认旧 `core/`、`surface/`、`next/`、`specs/README.md`、`archive/`、编译器源码与 `library/` 严格零改动。

---

## 完成情况汇总

- **当前状态**：🔎 自检通过，待独立验收
- **执行方与日期**：`agy-code`（2026-12-05）
- **核心提交**：`ccd0d2f1`（新建 `docs/design/specs/reference/{14,15,16,17}_*.md` 与 `docs/design/specs/candidate/{01,02}_*.md`，共 6 文件 / 2,351 行 / 339,814 字节；旧规范、源码、生成物、`library/` 与台账严格零改动）
- **决策记录**：[`Q1`（选 A）](../orchestrator/batches/B-20261205-spec-clean-rewrite/decisions/T-20261205-spec-clean-4-registries-candidates_Q1.md)——维持 `SC0-Q7 = A` 与零改源码/蓝图隔离，`R17` 改验标记外 `D1=0`、`D3=D3f=D5=0` 与 `backfillNext10Doc` 字节级一致（805 处标记内旧卷 `spec` 留第 4 单统一刷新）；`R14` 允许同步更新 `§1.5` 说明列与附录 A 注释中的旧卷号为 `Rxx §y` / `C01 §y`
- **自检实测**：
  - 单章零债：`R14`、`R15`、`R16` 运行 `spec_audit.ts --check-file <章> --zero-debt` 均退出码 `0`（`D1=D3=D3f=D5=0`）；`R17` 按 `Q1 = A` 验真通过（`D3=D3f=D5=0`、标记外 `D1=0`、0 失效相对链接、805 处标记内旧卷引用）；`C01`/`C02` 相对链接 `D1=0`；
  - 四套机读解析器对拍：`R14`（49 关键字 / 14 级 / 144 产生式，0 违规）、`R15`（144 码 / 28 别名 / 27 故障名，0 违规）、`R16`（11 属性，0 违规）、`R17`（`backfillNext10Doc` 字节级一致，72 类 / 5 错误 / 44 常量 / 551 方法，0 违规）全部 100% 逻辑等价；
  - 诊断码与属性补盲：`scanSpecDocs` 与 `scanSpecAttributes` 扫检新建 6 文件均为 `0` 违例；
  - 文档与回归：`docs_audit.ts --all` 退出码 `0`（核心 228 文件 0 失效链接，本单 6 文件 0 失效链接）；`regress.ts` `46 / 46` 通过（478.4s）；`regress.ts --catalog` `314 / 314` ID 一致；
- **任务日志**：[`docs/log/tasks/T-20261205-spec-clean-4-registries-candidates.md`](../log/tasks/T-20261205-spec-clean-4-registries-candidates.md)（含逐节 1:1 勾单、空 `impact-predict` 清单、需留意事项与流程摩擦）

---

## 人工决策记录（Q1：开工核查发现交接单对 R17 的单文件零债门禁与不改 library/builtin/*.jni 字节级回填要求互斥（实）

- **选择：** A（(推荐) 维持 SC0-Q7=A 与零改源码/蓝图隔离，微调本单 R17 零债验真口径并明确 R14 说明/注释引文更新口径）；动作：resume（→ IMPLEMENTING）
- **说明：** 按推荐
- **拍板人与时间：** human，2026-12-05 11:53:17 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261205-spec-clean-rewrite/decisions/T-20261205-spec-clean-4-registries-candidates_Q1.md`

---

## 验收结论

- **结论：** 已验收
- **验收方与日期：** claude-acceptance，2026-12-05；待验提交 `8e61fcaa`
- **报告：** [`docs/tests/2026-12-05_spec_clean_4_registries_candidates_acceptance.md`](../tests/2026-12-05_spec_clean_4_registries_candidates_acceptance.md)
- **独立复测：** `R14`–`R16` `--check-file --zero-debt` 退出码均为 0；`R17` 按 `Q1 = A` 验真（D3=D3f=D5=0，805 条 D1 全部位于 4 对 `BUILTIN_*` 标记内，标记外 0 条）；四套解析器对拍的机读字段 0 差异（49 / 14 / 144、144 / 28 / 27、11，`R17` 回填字节一致）；3 刀撤回变异全部被抓到；`scanSpecDocs` / `scanSpecAttributes` 0 问题；`docs_audit --all` 退出码 0；范围 0 越界。
- **告知（切流单须知）：** 任务日志自报 `R14` 的“3 处 `note` / 14 处注释”不准，实测为 **7 级 `note`**（0 起下标 `[1,2,3,6,8,9,11]`）与 **46 条产生式注释**不同，都是体例卡要求的补丁标签清理与必要的引用修正，不改语法；`Spec-Clean-Cutover` 跑 `grammar-sync` 时，`jenny_grammar.spec.ts` 应出现 7 条 `note` 变化（已在临时副本预演）。`R14` `ScalarType` 注释“受 E0109 门禁”对应已拍板未落地的 `D161`；`C01 §5.1` 同步基例行须由 `Spec-Clean-2` 的 `R06 §6.1` 完整承接。详见报告“需留意事项（告知）”。
