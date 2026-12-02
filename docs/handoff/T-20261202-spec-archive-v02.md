# T-20261202-spec-archive-v02：冻结备份 `v0.2-working-specs` 规范底稿、归档 20 份已完成提案并将全仓历史文档链接迁移至归档路径

- **来自 / 交给：** agy-code（起草）→ agy-code / claude-code（手动执行）→ `claude-acceptance`（独立验收）
- **执行模式：** **手动单，不走编排**（涉及 `tools/githooks/pre-commit`、`tools/preflight.ts`、`compiler/tools/docs_links.ts` 与 `AGENTS.md` 铁律 11 精确化）。
- **所属方案：** [`2026-12-02_spec_archive_and_clean_rewrite_plan.md`](../plan/2026-12-02_spec_archive_and_clean_rewrite_plan.md) §3 第 1 单（共四步）。
- **开工条件：** Wave 3 [`S2.8-Z`](../plan/s2_8_promotion_plan.md) 升格收口 **与** `std` Phase 1.1 [`Builtin-Prep-3`](./T-20261202-builtin-prep-3.md) 均已验收合入 `develop`（确保冻结的 `v0.2` 底稿与 `P-37` 内建真值源已 100% 收口定型）。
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
