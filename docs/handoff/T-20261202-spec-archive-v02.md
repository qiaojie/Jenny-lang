# T-20261202-spec-archive-v02：冻结备份 `v0.2-working-specs` 规范底稿、归档 20 份已完成提案并将全仓历史文档链接迁移至归档路径

- **来自 / 交给：** agy-code（起草）→ agy-code / claude-code（手动执行）→ `claude-acceptance`（独立验收）
- **执行模式：** **手动单，不走编排**（涉及 `tools/githooks/pre-commit`、`tools/preflight.ts`、`compiler/tools/docs_links.ts` 与 `AGENTS.md` 铁律 11 精确化）。
- **所属方案：** [`2026-12-02_spec_archive_and_clean_rewrite_plan.md`](../plan/archive/2026-12-02_spec_archive_and_clean_rewrite_plan.md) §3 第 1 单（共四步）。
- **开工条件：** Wave 3 [`S2.8-Z`](../plan/archive/s2_8_promotion_plan.md) 升格收口 **与** `std` Phase 1.1 [`Builtin-Prep-3`](./T-20261202-builtin-prep-3.md) 均已验收合入 `develop`（确保冻结的 `v0.2` 底稿与 `P-37` 内建真值源已 100% 收口定型）。
- **分支和起点：** 从满足开工条件时的最新 `develop` 创建分支 `T-20261202-spec-archive-v02`（独立 worktree 执行）。
- **规范变更级别：** C 级归档与历史链接迁移（零语言语义变更；为后续 `Spec-Clean` 正式规范章节重排扫清历史锚点依赖）。

## 用户已定（2026-12-02 拍板）

- [x] **四步重排与分流改链路线**：本单先将现有规范复制备份至 `docs/design/archive/v0.2-working-specs/specs/`、将已完成提案迁入 `proposals/`，**并将全仓历史记录目录的规范链接一次性全部修复到 `archive/v0.2-working-specs/specs/`**；现行 `docs/design/specs/` 原文件暂留原位托底，供后续 `Spec-Clean` 按全新正式章节大纲分批誊写并在最后一单切流拆除。
- [x] **`SC-Q1 = A`（归档只读守卫精准化）**：将 `pre-commit` / `preflight.ts` / `docs_links.ts` 升级为“对 `docs/design/archive/` 下**已入库文件**永久严禁任何修改、删除或移出（保护 `v2.0/` 与归档后的 `v0.2-working-specs/` 物理只读），仅对 `docs(archive)` 任务放行向新归档子目录写入快照或 `--into-archive` 迁入文件”，同步补注 `AGENTS.md` 铁律 11。
- [x] **`SC-Q2 = A`（20 份提案整批归档）**：除 18 份完结/撤回提案（`P-07, P-13, P-14, P-15, P-17, P-20, P-22, P-24, P-25, P-26, P-27, P-28, P-31, P-32, P-33, P-34, P-35, P-37`）外，将 `P-03` 仅剩的 `§5 try_reserve` 记入 [`next_full_implementation_plan.md`](../plan/next_full_implementation_plan.md) 阶段 4 清单、将 `P-05` 仅剩的 `WCStr` 补记入 [`P-02`](../design/specs/proposal/c_ffi_and_domain_boundary_completion_proposal.md) 承接范围后，把 **`P-03` 与 `P-05` 一并归档**（共 20 份）。
- [x] **`SC-Q3 = B`（后续净版范围）**：后续 `Spec-Clean` 新正式规范覆盖现行 15 卷 + `next/03` 已落地的同步单线程 GC 主体。

## 1. 要做什么

1. **升级归档只读守卫与链接迁移工具（第 1 笔工具提交）**：
   - 更新 [`tools/githooks/pre-commit`](../../tools/githooks/pre-commit) 与 [`tools/preflight.ts`](../../tools/preflight.ts)：对 `docs/design/archive/` 下任何已存在追踪文件的修改/删除/改名移出（`M`/`D`/`T` 及源位于 `archive/` 的 `R`）无条件拒绝；仅当提交主题匹配 `docs(archive):`（`preflight` 匹配归档单）时，允许向尚未存在的新子目录 `docs/design/archive/<new-subdir>/` 新增（`A`）或从外部 `git mv` 迁入（`R`）；
   - 更新 [`compiler/tools/docs_links.ts`](../../compiler/tools/docs_links.ts)：支持 `--move --into-archive <旧路径> <docs/design/archive/...>` 自动改写全仓非归档文档的相对路径引用（对 `docs/design/archive/` 内已有历史文件严格零修改）；
   - 更新 [`tools/tests/preflight_hooks_tickets_test.ts`](../../tools/tests/preflight_hooks_tickets_test.ts)、[`tools/README.md`](../../tools/README.md)、[`AGENTS.md`](../../AGENTS.md) §3 铁律 11 与 [`docs/rules/archive_sop.md`](../rules/archive_sop.md)。
2. **冻结备份 `docs/design/archive/v0.2-working-specs/specs/`（第 2 笔 `docs(archive)` 提交）**：
   - 将当时 `develop` 上的 `docs/design/specs/README.md`、`core/*.md`、`surface/*.md`、`next/*.md` 完整复制至 `docs/design/archive/v0.2-working-specs/specs/`（保持原路径副本不动以供编译器门禁托底）；
   - 编写 `docs/design/archive/v0.2-working-specs/README.md`（体例对齐 [`v2.0/README.md`](../design/archive/v2.0/README.md)）：注明源基准 Commit Hash、所含 18 卷工作底稿与 20 份已完成提案、以及只读查证纪律。
3. **归档 20 份已完成提案并批量迁移全仓历史文档的规范链接**：
   - 剥离登记 `P-03`（`try_reserve` → 阶段 4 清单）与 `P-05`（`WCStr` → `P-02`），修正 `P-31`/`P-37` 卷首状态后，使用 `docs_links.ts --move --into-archive` 将全部 20 份提案移入 `docs/design/archive/v0.2-working-specs/proposals/`（全仓指向这 20 份提案的链接自动修复到归档路径），并刷新 [`docs/design/specs/proposal/README.md`](../design/specs/proposal/README.md)；
   - 编写并执行确定性改链脚本，将**历史记录目录**（`docs/log/`、`docs/tests/`、`docs/memo/`、`docs/plan/archive/`、已闭环 `docs/handoff/`、历史纸面推演报告 `docs/design/specs/tests/01_*`～`39_*`、`formal/docs/`）中指向 `docs/design/specs/{README.md,core/*,surface/*,next/*}` 的相对链接（保留全部 `#节号锚点`）统一改写为指向 `docs/design/archive/v0.2-working-specs/specs/...`；
   - **明确排除改链的现行活入口白名单**（保持指向 `docs/design/specs/`，留待第 4 单 `Spec-Clean-Cutover` 切向新正式章节）：`AGENTS.md`、`MEMORY.md`、`ROADMAP.md`、`docs/rules/**`、`docs/design/specs/{README.md,core/**,surface/**,next/**,runtime/**}`、活跃 `docs/design/specs/proposal/**`、`docs/design/specs/tests/{regression_catalog.md,35_k0_axiom_examples.md,defect_ledger.md}`、`formal/{README.md,tla/README.md}`、当前未归档的活跃 `docs/plan/*.md` 与未闭环 `docs/handoff/*.md`。

## 2. 不做什么

- **严禁触碰 `docs/design/archive/v2.0/` 下任何文件**。
- 本单不删除或改写 `docs/design/specs/{core,surface,next}/*.md` 的正文规则（仅其内部指向被归档提案的链接随提案移动更新）。
- 不改编译器源码、内建蓝图或测试语料。

## 3. 完成标准

1. `npm --prefix tools test` 全绿，且单测锁死：普通提交写 `docs/design/archive/` 必拒、任何提交改/删 `docs/design/archive/` 已入库文件必拒、仅 `docs(archive)` 向新子目录新增/迁入放行。
2. 四个 `*-check`、`node compiler/tools/spec_audit.ts`、`node compiler/tools/regress.ts` 与 `node compiler/tools/docs_audit.ts --all` 全部通过，**全仓（含历史目录与活入口）0 新增失效链接**，且历史目录链接的 `#锚点` 原样保留指向 `archive/v0.2-working-specs/specs/`。
3. 补齐任务日志 `docs/log/tasks/T-20261202-spec-archive-v02.md`，在本交接单末尾追加 `## 完成情况汇总`（`🔎 自检通过，待独立验收`）。

## 验收线核查要点（给 `claude-acceptance`）

- 核实 `git diff <base>..HEAD -- docs/design/archive/v2.0/` 严格为空；
- 核实本单提交后修改 `docs/design/archive/v0.2-working-specs/` 内任一文件均被 `pre-commit` 与 `preflight.ts` 硬拦截；
- 抽查历史记录目录（`docs/log/`、`docs/tests/`、`docs/plan/archive/`、推演报告）已准确指向 `archive/v0.2-working-specs/specs/`，而活入口（`AGENTS.md`、`docs/rules/`、`regression_catalog.md`）仍指向现行 `docs/design/specs/`。

## 完成情况汇总

- **状态：** 🔎 自检通过，待独立验收（实施 `claude-code`，2026-12-04）
- **分支：** `T-20261202-spec-archive-v02`（起点 `develop` `3f0f8bbc`；未合入、未推送）
- **提交：** `2f519d1f`（工具与守卫）、`995b213a`（`docs(archive)`）、本汇总与日志一笔
- **任务日志：** [`docs/log/tasks/T-20261202-spec-archive-v02.md`](../log/tasks/T-20261202-spec-archive-v02.md)（实测数字都在那里）
- **台账：** 无需更新台账（本单不点名任何台账条目，不改语言规则与编译器检查逻辑）

### 做了什么

1. 归档只读守卫（`SC-Q1 = A`）：已入库归档文件任何提交都不得改、删、移出；只有 `docs(archive):` 提交可向尚不存在的子目录新增 / 迁入。`docs_links.ts` 增加 `--move --into-archive`；同步 `AGENTS.md` 铁律 11、归档 SOP §6、`tools/README.md`。
2. `docs/design/archive/v0.2-working-specs/`：基准提交上的总索引与 20 份分卷原样副本（逐文件 blob 哈希一致）、20 份提案、README。
3. 历史记录与迁入提案的规范链接改指归档底稿（`tools/spec_archive_relink.ts`，1358 处 / 214 个文件，重跑为 0）。
4. `P-03` / `P-05` 尾项剥离，`P-31` / `P-37` 等卷首补归档状态，提案总索引分为活跃 18 份与已归档 20 份。

### 与交接单的出入（请验收线与用户核对）

| # | 出入 | 说明 |
| :-: | :--- | :--- |
| 1 | `npm --prefix tools test` **没有全绿** | 该命令原先不存在，本单补了 `test` 脚本。`orch_std_1_schema_test.ts` 有 2 条失败，在起点 `3f0f8bbc` 的导出副本上同样失败（用例假设 `ai_friction.md` 里没有 AF 条目），不属本单，未修。`formal_check_test` 有 3 项因本机 `formal/.lake` 未构建而 SKIP |
| 2 | 快照、提案迁入、改链合成**一笔** `docs(archive)` 提交 | 守卫只放行“尚不存在的子目录”，分两笔则第二笔写 `proposals/` 会被自己拦下 |
| 3 | 底稿分卷实为 **20** 份（另加总索引），交接单写的是 18 | `core` 6、`surface` 3、`next` 11 |
| 4 | 快照按原样复制，**内部有 262 处相对链接失效** | 指向 `proposal/`、`tests/`、`runtime/`、计划等归档外目标；卷间链接可用。README 已写明（体例同 `v2.0/`）。入库后不可改，如要改成可用链接须在合入前重做 |
| 5 | `try_reserve` 记在总计划 §5 `v0.3` 行 | 总计划现行版已没有“阶段 4 清单” |
| 6 | `T-20261123-s2-3-1b-arena-brand-rules.md` 按已闭环处理 | 它没有汇总与验收节，但已被无品牌清理单取代 |

### preflight（提交 `9b4ac467`）：第 7 项未过，请用户裁定

第 1～6、8 项 PASS（第 6 项预测外变化为 0），第 9 项 SKIP，**第 7 项“台账状态列只追加”FAIL**：`BG1`～`BG6`、`D61`、`D77`、`D170`、`D125`、`D221` 共 11 条。

原因是两条要求冲突：交接单要求指向已归档提案的链接随移动改写，而这些链接写在台账状态列里。实测把链接路径归一成“文件名 + 锚点”后违规为 **0** 条，即只改了链接路径，状态文字没有改动。本单**没有**放宽守卫，也没有回退链接。可选处理：

1. 认可为本单一次性例外，守卫不动；
2. 修改第 7 项，使它忽略“只改链接目录、文件名和锚点不变”的差异（建议：`Spec-Clean-Cutover` 还要改台账里的规范链接，会再次撞上）；
3. 台账里保留旧链接（11 处会失效，与完成标准第 2 条冲突，不建议）。

### 没做的（交给用户裁定或 `Spec-Clean-Cutover`）

交接单的“历史记录目录”和“活入口白名单”都没列到下面这些位置，本单**没有改链**，仍指向现行 `docs/design/specs/`（现在不失效，删旧目录时会失效）：

| 位置 | 链接数 |
| :--- | ---: |
| `docs/design/specs/tests/independent/` | 202 |
| `docs/design/specs/tests/` 的 `00_syntax_dry_run.md`、`archive/`、`axiom_r1/` | 7 / 13 / 2 |
| `docs/design/memory/` | 39 |
| `docs/ledger/` | 17 |
| `docs/research/` | 12 |
| `docs/design/tools/`、`docs/design/哲学与总纲.md`、`docs/design/review/` | 9 / 6 / 1 |
| `docs/orchestrator/`、`docs/plan/backlog/`、`docs/roadmap/`、`compiler/README.md` | 5 / 5 / 2 / 1 |

其中前两行（共 224 处）看性质是历史推演记录。建议在 `Spec-Clean-Cutover` 前裁定是否同样改指归档。

另：`docs/log/`、`docs/plan/archive/` 里各有链接指向从不存在的规范文件名（共 3 处，起点即失效），脚本不改。

### 合入时注意

- `develop` 若在合入前有新提交：合入后跑 `node tools/spec_archive_relink.ts`（应为 0 处，否则 `--write` 补改归档外的历史文件）和 `node compiler/tools/docs_audit.ts --all`（新文件里指向已移走提案的链接用 `docs_links.ts --fix`）。
- 验收若退回且要改归档目录内的文件：守卫不允许叠加修补提交，须撤掉 `995b213a` 及其后的提交重做。
- 活入口（`MEMORY.md`、`docs/rules/lessons.md`、现行卷等）里指向那 20 份提案的链接现在指向 `archive/`，这是交接单要求的结果；规范卷链接仍指向现行 `docs/design/specs/`。

## 验收结论

- **结论：** 已验收
- **验收方：** `claude-acceptance`（独立验收，手动单），2026-12-05；报告 [`2026-12-05_spec_archive_v02_acceptance.md`](../tests/2026-12-05_spec_archive_v02_acceptance.md)
- **待验提交：** `378a0dec`（起点 `develop` `3f0f8bbc`）
- **用户裁定（2026-12-05）：** ① preflight 第 7 项 FAIL（11 条台账状态列里的已归档提案链接路径）按本单一次性例外放行，守卫不动，另立小工具单在 `Spec-Clean-Cutover` 前让第 7 项忽略“只改链接路径”的差异；② 归档底稿 `specs/` 内部 262 处失效相对链接接受原样。
- **实测：** `regress --full --with-cli` 46 / 46 + `E16x` ✅；`--catalog` 314 一致；四个 `*-check`、`spec_audit`、`docs_audit --all` 退出码 0；归档外新增失效链接 0；preflight 第 1～6、8 项 PASS（预测外变化 0）、第 9 项 SKIP、第 7 项按裁定例外；`patch_census` 增减全 0；`v2.0/` diff 为空；底稿 21 个文件 blob 与 `3f0f8bbc` 一致；改链 1358 处 / 214 个文件复数一致、锚点零改动、重跑 0 处。
- **探针与变异：** 钩子真提交探针 H01～H18、`docs_links` / 改链脚本探针 L01～L08 全部符合预期；撤回变异 4 刀（M1～M4）全部精准变红。
- **修法性质：** 归档守卫、`--into-archive` 为根本；`spec_archive_relink.ts` 为一次性迁移工具；第 7 项例外为用户裁定的临时处置，后续工具单已记入 `todo.md`。
- **需留意（不阻塞）：** `orch_std_1_schema_test` 基线既有 2 败（待领号登记）；改链把几张仍待验收的交接单也算作已闭环；`docs_links --move` 改写了历史日志里的纯文本命令路径；约 320 处未列入改链范围的链接待 `Spec-Clean-Cutover` 前裁定。详见报告“需留意事项”。
- **合入：** 手动单，验收线不合入；合入 `develop` 由用户执行或另行授权。合入前若 `develop` 有新提交，按上方“合入时注意”重跑 `node tools/spec_archive_relink.ts`（应为 0）与 `node compiler/tools/docs_audit.ts --all`。
