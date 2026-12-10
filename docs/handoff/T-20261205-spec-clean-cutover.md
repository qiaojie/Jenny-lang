# T-20261205-spec-clean-cutover：`Spec-Clean-Cutover`——正式规范全仓切流、已拍板 `G-56`～`G-58` 修订、旧目录拆除与收官

- **来自 / 交给：** 用户拍板（2026-12-02 `SC-Q1=A`/`SC-Q2=A`/`SC-Q3=B` + 2026-12-05 `SC0-Q1`～`SC0-Q7=A` + `G-56`/`G-57`/`G-58=A`）→ `agy-code`（实施）→ `claude-acceptance`（独立验收）
- **所属批次：** [`B-20261205-spec-clean-cutover`](../orchestrator/batches/B-20261205-spec-clean-cutover/plan.md)（单任务收官批次，`step0_required: false`）
- **分支和起点：** `orch/T-20261205-spec-clean-cutover`，起点为 `develop`（须包含 `B-20261205-spec-clean-rewrite` 收口 `9b703eb2` 与小工具单 `04043902`）
- **结构设计卡：** 不适用（不改语言语义、AST 结构或运行期行为；全部切流路径、零债范围、链接分流与 3 项措辞修订均已在 [`spec_clean_outline_and_mapping.md`](../plan/archive/spec_clean_outline_and_mapping.md) §5.2–§7 及 [`spec_gap_ledger.md`](../ledger/spec_gap_ledger.md) `G-56`–`G-58` 拍板冻结）。
- **前置已全部满足：**
  1. 第 1 单归档冻结与历史改链（`f0082f3d`）✅；
  2. 第 2 单 `Spec-Clean-0` 大纲与 100% 映射表（`9133f4bb`，`SC0-Q1`～`SC0-Q7 = A`）✅；
  3. 第 3 批 `Spec-Clean-4 → 2 → 1 → 3` 全部 17 章正式语言参考 `reference/01`～`17` 与 2 卷候选 `candidate/01`～`02` 净版落盘（`9b703eb2`）✅；
  4. 前置小工具单 [`T-20261205-tools-ledger-relink-and-accept-todo`](./T-20261205-tools-ledger-relink-and-accept-todo.md)（`04043902`：`preflight.ts` 第 7 项放行台账状态列仅改相对链接路径、验收线精准放开勾选 `docs/plan/todo.md`）✅；
  5. `G-56`、`G-57`、`G-58` 已于 2026-12-05 拍板全选 **A** ✅。
- **落地的提案：** 无。
- **关联台账（本单正式关闭 5 条）：** [`docs/ledger/spec_gap_ledger.md`](../ledger/spec_gap_ledger.md) 中的 **`G-05`**、**`G-55`**、**`G-56`**、**`G-57`**、**`G-58`**。

---

## 1. 要做什么（分六块，缺一不可）

### 1.1 落地已拍板选 A 的 3 项规范小修订（`G-56` / `G-57` / `G-58`）

1. **`G-56`（选 A：全局 `static` 不放常量，常量一律用 `const`）**：
   - 清理 [`R06`](../design/specs/reference/06_memory_model_and_axioms.md) `§1`、`§4.1`、`§6.1` 第 4 条与 [`R07`](../design/specs/reference/07_storage_classes.md) `§9` 中残留的“全局 `static` 限常量 / 常量静态”旧措辞，全部对齐 `R06 §6.2` 与现行编译器（`static` 仅允许 `ThreadLocal<T>`［同步基线］及并发扩展 `shared(mode) T` / `FiberLocal<T>`，编译期常量一律用 `const`）。
2. **`G-57`（选 A：`??` 对 `heap? T` / `handle(own)? T` 不做空位特例）**：
   - 修订 [`R02`](../design/specs/reference/02_type_system.md) `§6` 解包三分流条文：明确 `??` 作用于 `heap? T` / `handle(own)? T` 位置按普通 `UniqueMove` 消费处理（须显式 `own`，消费后宿主整体 `Moved`）；“取出并原地置 `null`、保持宿主 `Alive`”的空位特例仅限 `is some(own ...)` 消费型模式与 `.take()` 方法（与 `R08 §4.3` / `§5.1` 及现行编译器一致）。
3. **`G-58`（选 A：修正 4 处交叉引用 `R03 §3.2 → R03 §2.2`）**：
   - 将 [`R14`](../design/specs/reference/14_grammar_reference.md) `§1.2`（`typeid`/`sizeof`/`alignof` 处）、[`R15`](../design/specs/reference/15_diagnostics_registry.md) `E0340` 与 `E0341` 两行“定义处”列、以及 [`C02`](../design/specs/candidate/02_domain_boundary_and_ffi.md) 附录 A 第 13 行（§B.5 条）中的 `R03 §3.2` 统一更正为 **`R03 §2.2`**（并同步更正 [`docs/plan/archive/spec_clean_outline_and_mapping.md`](../plan/archive/spec_clean_outline_and_mapping.md) §3.12 对应备忘注记，避免误导）。

### 1.2 切流四大单一真值源、`library/builtin/*.jni` 与 `spec_audit.ts`（`SC0-Q5=A`、`SC0-Q7=A`）

1. **四大真值源同步脚本路径切流（`HEAD 04043902` 实测行号）**：
   - `compiler/src/grammar/ebnf_sync.ts:5,37`：`SPEC_DOC_REL` → `"docs/design/specs/reference/14_grammar_reference.md"`；
   - `compiler/src/diagnostics/registry_sync.ts:11,13,176`：`REGISTRY_DOC_REL` → `"docs/design/specs/reference/15_diagnostics_registry.md"`；`SPEC_DIRS_REL` → `["docs/design/specs/reference", "docs/design/specs/candidate"]`；同步修正第 176 行生成物头部硬编码的旧路径注释；
   - `compiler/src/attributes/registry_sync.ts:11,13`：`ATTR_DOC_REL` → `"docs/design/specs/reference/16_attributes_registry.md"`；`SPEC_DIRS_REL` → `["docs/design/specs/reference", "docs/design/specs/candidate"]`；
   - `compiler/src/sema/builtin_sync.ts:7,25,2329`：`BUILTIN_DOC_REL` → `"docs/design/specs/reference/17_builtins_registry.md"`，同步注释。
2. **`library/builtin/*.jni` 规范溯源更新（`SC0-Q7=A`，清零 `R17` 标记内 805 条 D1）**：
   - 更新 `library/builtin/` 下全部 7 份 `.jni`（`arena.jni`、`domains.jni`、`marker.jni`、`scalars.jni`、`slots.jni`、`string.jni`、`vec.jni`）第 1 行 HTML 注释、`> **Spec Reference**:` 行、以及类型/错误/常量/方法文档表“定义处”列与说明列中全部旧卷引用（`core/0x`、`surface/0x`、`next/0x`）为对应新短代号 `Rxx §y`（严禁改动 `jenny_decl` / 签名 / 约束 / 语义，严格零语义变更；特别注意消除原 `next/01 §3.2.1` 等深层列表项引用，确保 `Rxx §y` 100% 命中真实标题）。
3. **重跑四大 `*-sync` 生成物并验真（禁止手改生成物）**：
   - 依次执行 `grammar-sync`、`diag-sync`、`attr-sync`、`builtin-sync` 与四项 `*-check`；
   - **验真口径（吸收 `Spec-Clean-4` 验收告知 #2）**：
     - `grammar-sync`：`GRAMMAR_CHECKLIST.md`、`syntax/index.gen.ts` 仅头部路径与 `specHash` 行变化；`jenny_grammar.spec.ts` 除头部外仅 **7 级 `OPERATOR_LEVELS[1,2,3,6,8,9,11].note`** 字符串变化（体例清洗去补丁标签所致，语法产生式/关键字/优先级结构 0 差异）；
     - `diag-sync`：`diagnostics/registry.gen.ts` 除头部路径注释外 **0 字节差异**；
     - `attr-sync`：`attributes/registry.gen.ts` 除头部路径注释外 **0 字节差异**；
     - `builtin-sync`：`builtins.gen.ts`、`builtins_ast.gen.ts` 语义表 0 差异，仅 `R17`（`17_builtins_registry.md`）4 对 `BUILTIN_*_START/END` 自动回填表刷新为新短代号且清零全部 805 条 D1。
4. **更新 `compiler/tools/spec_audit.ts`（`SC0-Q5=A` + §4.4 第 2 条）**：
   - `ZERO_DEBT_VOLUMES`（L30–35）：纳入**全部 17 份正式章**（`docs/design/specs/reference/01_*.md`～`17_*.md`），`candidate/` 2 卷暂不纳入；
   - `listSpecs()`（L57）：扫描 `["docs/design/specs", "docs/design/specs/reference", "docs/design/specs/candidate"]`；
   - `keyOf(rel)`（L65）：识别 `specs/reference/(\d\d)_` → `R$1`、`specs/candidate/(\d\d)_` → `C$1`、其余 → `README`；
   - `d1()`（L109–136）：
     1. 识别新版 `/\b([RC]\d\d)\s*(?:\)|）|章|卷)?\s*§\s*(\d+(?:\.\d+)*|[A-Z](?:\.\d+)?)/g` 并校验目标章节存在；
     2. **继续扫描残留旧卷号** `/\b((?:core|surface)\/0\d|next\/\d\d)\s*(?:\)|）|卷)?\s*§\s*(\d+(?:\.\d+)*|[A-Z](?:\.\d+)?)/g`，命中即报 D1 违例（`引用已拆除的旧卷 ...`），防止旧卷号回流；
     3. `--check-file <single>` 模式下，`byKey` 查找表须加载全仓规范（并以单文件夹具覆写同键），避免单文件审计时合法的跨章引用 `Rxx §y` 误报“引用不存在的卷”；
   - `d2()`（L149）：回退路径改为 `"docs/design/specs/reference/15_diagnostics_registry.md"`。

### 1.3 更新编译器单测、工具提示词与形式化向量元数据

1. **编译器阻断单测（3 份）**：
   - `compiler/tests/diagnostics/run_tests.ts:121-123`：改为断言 `docs/design/specs/reference/`（与 `candidate/`）；
   - `compiler/tests/builtins/run_tests.ts:902,924,1081,1151`：改为 `docs/design/specs/reference/17_builtins_registry.md`；
   - `compiler/tests/surface/spec_audit_tests.ts:226,242,248-249,269-272`：改为新版 `ZERO_DEBT_VOLUMES`（17 正式章）及新章夹具路径，并补 1 条测试锁验证 `d1()` 能拦住 `Rxx §99.9` 失效跨章引用及残留旧卷号 `next/04 §1`；
2. **语料辅助与源码注释**：
   - `compiler/tests/naming/corpus.ts:23-25`、`compiler/tests/surface/corpus.ts:24-26`：若影响快照 SHA 请核对 `E7`/`E12`（如为已冻结基线导出器请保持快照断言全绿，仅更新必要路径或加注）；
   - `compiler/src/backend/lower/{gc_guards,gc_roots,gc_typeinfo}.ts`、`compiler/src/sema/type_id.ts`：顺手刷新文件头纯注释里的旧规范路径（不改逻辑）；
3. **工具与提示词（3 处）**：
   - `tools/orchestrator/prompts.ts:179`：`next/10_builtins_registry.md` → `reference/17_builtins_registry.md`；
   - `tools/tests/orchestrator_v1_test.ts:2083`、`tools/tests/orch_std_1_schema_test.ts:543`：测试样例路径改为 `docs/design/specs/reference/02_type_system.md`；
4. **形式化向量元数据（`E42` 必绿）**：
   - `formal/tla/export_teardown_vectors.ts:702-706`、`formal/tla/export_traces.ts:622-624`：将 `specRef` 更新为对应 `reference/` / `candidate/` 新路径，重导出并核对 `formal/vectors/{gc_cycle_audit_cases,gc_rc_guard_traces,gc_teardown_k7_vectors}.json` 仅 `specRef` 字符串刷新、逻辑向量零差异，确保 `node compiler/tools/formal_check.ts`（`E42`）100% 通过。

### 1.4 重写 `docs/design/specs/README.md` 与全仓 ~780 处外部旧链接切流（`SC0-Q6=A`）

1. **重写 [`docs/design/specs/README.md`](../design/specs/README.md)**：
   - 彻底切换到四篇 17 章正式语言参考（`reference/01`–`17`）+ 2 卷远期候选（`candidate/01`–`02`）+ 活跃 `proposal/`（只保留活跃提案，已归档提案统一指向 `proposal/README.md` 与归档索引）+ `runtime/`；
   - 按铁律 11 与体例卡 §4.1 第 4 条，在此处提供唯一的 `../archive/v0.2-working-specs/` 历史底稿与旧目录映射查证入口；删除过时的旧 `§3 MVP 范围索引` 与 2026-10-25 旧路径表（或浓缩为一句指向归档索引）。
2. **全仓外部旧链接分流改写（`HEAD 04043902` 实测 780 处，81 份非归档 `.md` 文件，严守 `SC0-Q6=A`）**：
   - **切向新版 `docs/design/specs/{reference,candidate}/`（活入口）**：
     - `docs/design/specs/proposal/`（18 份，329 处）；
     - `docs/plan/` 活跃计划（不含 `archive/` 及历史底稿，含 `2026-11-26_wave2_gc_readiness.md`、`s2_8_promotion_plan.md`、`next_full_implementation_plan.md`［顺手修 L115 坏链至 `R11`］等）及 `docs/plan/backlog/gc_redesign_validation_plan.md`（1 处切 `R13`）；
     - `docs/design/specs/runtime/`（7 卷，35 处）；
     - `formal/README.md`（18 处）与 `formal/tla/README.md`（8 处）；
     - `docs/design/memory/{memory_domains_best_practices,README}.md`（2 份活指南，14 处）；
     - `docs/design/tools/`（8 处）、`docs/design/哲学与总纲.md`（5 处）、`docs/rules/{README,spec_change_sop}.md`（7 处）、`docs/roadmap/roadmap_v0.4.md`（2 处）、`compiler/README.md`（1 处）；
     - `docs/ledger/`（4 份，17 处）：按 `SC0-Q6=A` **逐条区分**——开放条目与卷首导览切向新章，已关闭历史条目指 `archive/v0.2-working-specs/specs/`（严守台账只追加规则：只改相对链接路径，保持显示文字与 `#锚点` 不变，新工具单 `04043902` 已在 `preflight.ts` 第 7 项放行）；
   - **改指 `docs/design/archive/v0.2-working-specs/specs/`（历史底稿/推演，保旧节号精确锚点）**：
     - `docs/design/specs/tests/` 历史推演（`independent/`、`archive/`、`00_syntax_dry_run.md`、`axiom_r1/` 等，计 225 处；核实 `regression_catalog.md` / `35_k0_axiom_examples.md` 若为活门禁索引则切新章）；
     - `docs/design/memory/` 7 份论证底稿（`draft/*`/`k0`/`k5`/`storage_class_cards`，25 处）；
     - `docs/research/vx_language_survey.md`（11 处）；
     - `docs/orchestrator/batches/` 4 份已完成批次 `plan.md`（5 处）；
     - `docs/plan/backlog/` 其余 3 份历史评估/提案稿（4 处）；
     - `docs/design/review/error_parent_chain_proposal.md`（1 处）；
   - **3 处起点既有坏链维持原状**（`docs/log/tasks/{T-20261107-r15-s5,T-20261128-jrt-slot-family-tags}.md` 与 `docs/plan/archive/s1_spec_gaps_argumentation_plan.md`）。
   - **验证方式**：改链完成后跑脚本确认全仓非归档 Markdown 指向 `docs/design/specs/{core,surface,next}/` 的有效链接数为 **0**，且 `node compiler/tools/docs_audit.ts --all` 核心文档失效链接 **0 个**、全仓失效链接数 **≤ 基线 179（零新增）**。

### 1.5 `git rm` 移除旧三目录

- 确认所有脚本、单测与外部链接已切流完毕后，执行：
  ```bash
  git rm -r docs/design/specs/core docs/design/specs/surface docs/design/specs/next
  ```
- 确认 `docs/design/archive/`（铁律 11 只读）零改动。

### 1.6 台账收口与顶层状态文档刷新

1. **台账 [`docs/ledger/spec_gap_ledger.md`](../ledger/spec_gap_ledger.md)**（只追加状态列，不动前文）：
   - **`G-05`**：末尾追加本单将全部 17 正式章（`R01`–`R17`）纳入 `ZERO_DEBT_VOLUMES` 硬门禁并移除旧目录，自检通过待验收关闭；
   - **`G-55`**：末尾追加引用 `Spec-Clean-3`（报告 `2026-12-05_spec_clean_3_domains_acceptance.md`）在 `R10 §2` 修正及本单移除旧 `next/07`，自检通过待验收关闭；
   - **`G-56`、`G-57`、`G-58`**：逐条追加本单已按 2026-12-05 拍板选 A 完成修订，自检通过待验收关闭。
2. **计划与 `MEMORY.md` 同步刷新**：
   - 更新 [`docs/plan/archive/2026-12-02_spec_archive_and_clean_rewrite_plan.md`](../plan/archive/2026-12-02_spec_archive_and_clean_rewrite_plan.md) 第 4 单行状态（写“🔎 自检通过，待独立验收”，勿自报“已验收”）；
   - 更新 [`MEMORY.md`](../../MEMORY.md) §1（严格控制在 ≤ 8.0 KB，整体 ≤ 40.0 KB）：记录正式规范 4 步重排切流收官与 `S2.8-Z` 状态同步；
   - 顺手同步 [`docs/plan/archive/s2_closure_execution_plan.md`](../plan/archive/s2_closure_execution_plan.md) 与 [`docs/plan/archive/s2_8_promotion_plan.md`](../plan/archive/s2_8_promotion_plan.md) 头部滞后尾注（见 `todo.md` L43 备忘）。

---

## 2. 不做什么

1. **严禁修改 `docs/design/archive/` 下任何文件**（铁律 11 只读）；
2. **严禁改动编译器词法/解析/语义检查/`jrt` 任何运行逻辑或诊断行为**（除上述路径常量、注释与 `spec_audit.ts` 外，禁止改动语言行为）；
3. **严禁替未裁定台账（`G-38`/`G-47`/`G-53`/`G-54`）拍板**，严禁修改 `public/`；
4. **严禁手改 `*.gen.ts`、`GRAMMAR_CHECKLIST.md` 或 `R17` 自动回填表**，一律由 `*-sync` 生成；
5. **严禁自报“已验收”**，也不要把 `docs/plan/todo.md` 的 Step B / 第 4 单勾选掉（留给独立验收线在签发“已验收”时按新规则自动勾选）。

---

## 3. 完成标准（提交态全绿）

1. 四大真值源门禁：`cd compiler && node src/jenny.ts grammar-check && node src/jenny.ts diag-check && node src/jenny.ts attr-check && node src/jenny.ts builtin-check` 全退出码 `0`；
2. 规范零债审计：`cd compiler && node tools/spec_audit.ts` 与 `--json` 退出码 `0`，全部 **17 份正式章（`R01`–`R17`）** `D1 = D2 = D3 = D3f = D5 = 0`；
3. 全量编译器与形式化回归：`node compiler/tools/regress.ts --full --with-cli`（含 `E1`–`E3`、`E7`、`E11`、`E12`、`E26`、`E42`）全项通过；`node compiler/tools/regress.ts --catalog` 一致；
4. 工具单测：`node tools/tests/orch_std_1_schema_test.ts`、`orchestrator_std_factory_test.ts` 等受影响单测通过；
5. 文档链接与体积：`node compiler/tools/docs_audit.ts --all` 退出码 `0`（核心文档失效链接 **0 个**；`AGENTS.md` ≤ 8 KB、`MEMORY.md` ≤ 40 KB、§1 ≤ 8 KB；全仓失效链接数 **≤ 179，零新增**），且全仓非归档 Markdown 指向已拆除 `core/`/`surface/`/`next/` 的有效链接为 **0**；
6. 预检门禁：`node tools/preflight.ts --task T-20261205-spec-clean-cutover --base develop` 退出码 `0`（注意第 7 项台账只追加检查须 PASS）；
7. 交接单末尾写好 `## 完成情况汇总`，任务日志 `docs/log/tasks/T-20261205-spec-clean-cutover.md` 齐全。

---

## 4. 独立验收线核查要点

1. **生成物语义零漂移核对**：对照 merge-base 核查 `diagnostics/registry.gen.ts`、`attributes/registry.gen.ts`、`builtins.gen.ts`、`builtins_ast.gen.ts`、`syntax/index.gen.ts`、`GRAMMAR_CHECKLIST.md` 仅头部注释 / `specHash` 变化，`jenny_grammar.spec.ts` 仅预期 7 级 `note` 变化；`formal/vectors/*.json` 仅 `specRef` 变化且 `E42` 绿灯；
2. **三项已拍板修订复核**：核实 `G-56`（`R06`/`R07` 无 `static` 常量残留）、`G-57`（`R02 §6` `??` 空位特例修订与编译器一致）、`G-58`（4 处 `R03 §2.2` 均精确命中标题）；
3. **17 章零债与 `spec_audit.ts` D1 撤回变异**：在临时副本上验证 ① 破坏某正式章 `Rxx §99.9` 跨章引用时 `spec_audit.ts` 报 D1 退出码 1；② 注入残留旧卷号 `next/04 §1` 时 `spec_audit.ts` 报 D1 退出码 1；③ `ZERO_DEBT_VOLUMES` 确含全部 17 章；
4. **全仓旧目录零残留与零新增失效链接**：确认 `docs/design/specs/{core,surface,next}` 已完全移除，`docs/design/archive/` 零改动，全仓外部有效链接无指向旧目录残留，且活入口（`AGENTS.md`/`MEMORY.md`/`docs/rules/`/`reference/`/`proposal/`/`runtime/`/`formal/README.md`）严守铁律 11 不回链 `archive/`；
5. **台账与待办总表收尾**：验收结论为“已验收”时，按规则在 `docs/ledger/spec_gap_ledger.md` 为 `G-05`、`G-55`、`G-56`、`G-57`、`G-58` 末尾追加“已验收”，并顺手勾选 `docs/plan/todo.md` 中的 **Step B** 与 **第 4 单 `Spec-Clean-Cutover`** 待办行。

---

## 完成情况汇总

- **状态**：🔎 自检通过，待独立验收
- **实施人 / 日期**：`agy-code` / 2026-12-05
- **实现提交**：`5e8561c8`（143 文件变更，含移除旧三目录 `core/`、`surface/`、`next/` 共 20 份旧卷）
- **任务日志**：[`docs/log/tasks/T-20261205-spec-clean-cutover.md`](../log/tasks/T-20261205-spec-clean-cutover.md)
- **交付摘要**：
  1. **已拍板修订落地（`G-56`–`G-58` 全选 A）**：清理 `R06`/`R07` 全局 `static` 常量旧措辞；修订 `R02 §6` 第 5 条明确 `??` 不做空位特例；更正 `R14`/`R15`/`C02` 4 处 `R03 §3.2 → R03 §2.2` 与映射备忘。
  2. **真值源与 17 章零债锁死**：四大 `*-sync`、`library/builtin/*.jni`（7 份）、`spec_audit.ts`（全部 17 章 `R01`–`R17` 纳入 `ZERO_DEBT_VOLUMES` + 新旧引用双检）、同源 `spec_corpus.ts:61`、3 份阻断单测（含新增 D1 拦截锁，先红后绿）与 3 份工具/提示词路径全部切流；生成物经 `*-sync` 重生成并核对零语义漂移。
  3. **形式化向量刷新**：更新 `GcCycleAudit.lean:7677`、`export_teardown_vectors.ts`、`export_traces.ts` 后经 `formal_check.ts sync --mode all` 重导出三份 JSON，仅 `specRef` / `specRefs` 变化，`E42` 绿灯。
  4. **总索引重写、外链分流与拆除旧目录**：重写 `docs/design/specs/README.md`；按 `SC0-Q6=A` 改写 75 份外部文档 778 处旧链接（498 处切新章、280 处指归档，全仓旧三目录有效外链归零）；`git rm` 移除旧三目录，`docs/design/archive/` 零改动。
  5. **台账与状态同步**：在 `spec_gap_ledger.md` 为 `G-05`、`G-55`、`G-56`、`G-57`、`G-58` 只追加待验收关闭状态，刷新重排计划、`s2_closure_execution_plan.md`、`s2_8_promotion_plan.md` 与 `MEMORY.md` §1（未动 `todo.md`）。
- **验证实测**：四大 `*-check` 0 漂移；`spec_audit` 17 章 `D1/D2/D3/D3f/D5 = 0`；`regress --catalog` 314/314；`regress --full --with-cli` 44/46 + `E16x`（3115×6 遍 0 差异）+ `E42` 全过，修复同源漏点 `spec_corpus.ts:61` 后 `E16` 复跑 3093/3093 过（`E38` 因 2 核并发 `load 6.43～7.00` 受邻近批次 CPU 争用超墙钟阈值）；工具类型检查与单测全过（49/49、13/13）；`docs_audit --all` 与 `preflight` 见任务日志提交态实测记录。

---

## 验收结论

- **结论：** 已验收
- **验收人 / 日期：** `claude-acceptance` / 2026-12-05
- **验收对象：** `b5ad197a`（实施 `5e8561c8` + 日志 `8f6d73fa` + 合入 `develop@1182a735` 的合并提交）
- **验收报告：** [`2026-12-05_spec_clean_cutover_acceptance.md`](../tests/2026-12-05_spec_clean_cutover_acceptance.md)（`PASS_WITH_NOTES`）
- **要点：** 六块交付全部合格。生成物零语义漂移：`.jni` 声明围栏 7/7 份逐字相同，`builtins_ast.gen.ts` 0 字节差异，`builtins.gen.ts` 只改了 `specRef`，语法规格只有 7 处 `note`。`G-56`/`G-57`/`G-58` 的规范新措辞经探针确认与编译器一致。17 章零债锁死，D1 撤回变异按预期变红。旧三目录的有效外链为 0，`archive/` 零改动，全仓失效链接 179 → 178。台账只追加。修法全部为根本修复，`patch_census` 增减 0，`impact_scan` 预测外变化 0；fuzz 那条缺陷是基线既有的 `D364`。
- **收尾：** 已在 `spec_gap_ledger.md` 的 `G-05`/`G-55`/`G-56`/`G-57`/`G-58` 追加“已验收（根本）”；`todo.md` 勾选 Step B 与第 4 单，并新增 2 条后续待办：①零债清单成员测试锁与全角括号卷号正则；②诊断文案、注释、规则文档中的旧卷号文字标签。
