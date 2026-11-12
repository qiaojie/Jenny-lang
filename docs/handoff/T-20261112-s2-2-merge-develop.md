# T-20261112-s2-2-merge-develop：`S2.2` 与 `develop` 合流

- **来自 / 交给：** claude-acceptance → claude-code
- **分支和起点：** 在 `S2.2`（worktree `/home/ubuntu/workspace/.worktrees/jenny/S2.2`，`f8c3a41`）上合入 `develop`（`e5bdd5d`，已含 S2.1c 全部验收工作与 P-26、P-27 拍板）
- **必读：** [S2.2 计划 v2](../plan/s2_2_handle_runtime_borrow_plan.md)；`S2.2-0` 验收报告（只在 `S2.2` 分支：`docs/tests/2026-11-12_s2_2_0_acceptance.md`）；[T6 验收报告](../tests/2026-11-12_s2_1c_t6_acceptance.md)；[`git_commit.md`](../rules/git_commit.md)
- **结构设计卡：** 不适用

## 为什么单独做
`S2.2-0`（P-20 落卷）和 S2.1c 的 T6 都改了规范与生成物。验收线用 `git merge-tree` 试合并，有 7 个文件冲突：`MEMORY.md`、`compiler/GRAMMAR_CHECKLIST.md`、`compiler/src/grammar/jenny_grammar.spec.ts`、`compiler/src/syntax/index.gen.ts`、`docs/design/specs/core/01_types.md`、`docs/design/specs/tests/regression_catalog.md`、`docs/tests/2026-11-06_r15_deferred_issues.md`。`S2.2-1` 和 P-27 落地都要在合流后的基线上开工，所以先把合流做干净、验收过，再开后面的任务。

## 要做什么
1. 在 `S2.2` 上 `git merge develop`（产生一个合并提交，不 rebase）。
2. **按类别解决冲突：**
   - **生成物**（`GRAMMAR_CHECKLIST.md`、`jenny_grammar.spec.ts`、`index.gen.ts`）：先解决 `next/00` 的冲突（若有），再跑 `grammar-sync` 重新生成，**不手工合并生成物**；随后 `diag-sync`、`builtin-sync`、`attr-sync` 各跑一次确认幂等。
   - **规范正文**（`core/01`）：两边的改动都保留（`S2.2-0` 的 P-20 可空主柄条文与 T6 的 `R5d` / `D80` / `D81` 条文），逐段核对语义不冲突；有语义冲突就停下问用户。
   - **R15 台账**：两边新增的行都保留，按编号排（`S2.2` 上 `D88`、`D89`；`develop` 上 `D90`～`D94`），变更记录按日期合并。没有编号重复（验收线核过）。
   - **回测清单**（`regression_catalog.md`）：基线数字以合流后的实测为准重写（E2 码数、E15、E16 条数、E25、E34、E36 单元数等），说明里写清来自哪两边。
   - **`MEMORY.md`** §1：两边的状态行都保留，按现状合成一条，控制体积（≤ 40 KB）。
3. 合流后若出现新的红（两边各自绿、合起来红），按根因处理并写进日志；成片出现或要改语义时停下问用户。

## 不做什么
- 不在合并提交里夹带任何新功能或修复；合流引出的修正单独提交。
- 不推送（等用户）。
- 不改 `S2.2-0` 遗留的三项待裁定（`E0711` 改 `E0327`、`P20-R9` 范围、`E0109-N4` / `N15` 期望码）。

## 完成标准
- 合流后 `grammar-check`、`diag-check`、`attr-check`、`builtin-check` 通过；
- G4：导出副本上 `regress --full` 36 / 36、`--catalog` 一致；没用过的新种子 `fuzz.ts --n 3000`（用过的有 `20261111`～`20261116`、`20261118`、`20261211`、`20261222`～`20261224`、`20261230`、`20261301`～`20261304`、`20261401`、`20261501`）；
- `docs_links.ts` 找不到目标不高于 114；
- 日志里列出每个冲突文件怎么解的。

## 完成后
1. 补全任务日志 `docs/log/tasks/T-20261112-s2-2-merge-develop.md`，在本文档末尾写“完成情况汇总”，一起提交，都带 `Agent:`、`Task:` 标记。
2. 状态只写到“自检通过，待独立验收”。下一步交 `claude-acceptance` 验收；验收后由用户把 `S2.2` 合回 `develop`（届时是快进）。
