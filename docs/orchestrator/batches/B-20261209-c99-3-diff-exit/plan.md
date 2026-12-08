# 批次 `B-20261209-c99-3-diff-exit` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261209-c99-3-diff-exit | C99-3：双后端黄金差分门禁 E50、物理裁剪/消毒器/32位/Fuzz 验证、L2 实测回填与 v0.2 准出（关闭 D407/D425） | — | agy-code → claude-acceptance | 待开工 | 待指派 | 尚未启动 | — | [交接单](../../../handoff/T-20261209-c99-3-diff-exit.md) · [流水](runs/T-20261209-c99-3-diff-exit.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

（暂无）
<!-- ORCH:END:issues_index -->

### 3. 人工决策记录

<!-- ORCH:BEGIN:decisions_index -->
> 副本。用户裁定以交接单 / 提案附录为准；决策单全文见 decisions/。

（暂无）
<!-- ORCH:END:decisions_index -->

---

## 附录：给人看的任务说明与实施过程

### 附 1：批前审阅说明（给负责人）

- **背景与目标**：三轮前置清障切片 `C99-P0`、`C99-P1a`、`C99-P1b` 均已独立验收合并至 `origin/develop`（`5282543d`），全仓开放 🔴 Major = **0**。原暂停旧批次 `B-20261208-c99-3-diff-exit` 与本地工作分支已按您的拍板清理删除，现基于最新干净 `develop` 全新开单 **`B-20261209-c99-3-diff-exit`**，完成 `M0.2.3` 最终收官与 `v0.2` 准出验证。
- **本单核心交付（已预置全部既有拍板口径 Q1=A / REM-Q1=A / D425 / D428-D429 按需顺修）**：
  1. **关闭 [`D407`](../../../../ledger/compiler.md#d407) 与接入两阶段 `__jn_gc_guard_upgrade`**：打通类型别名路径头（`A.mk()`/`A.K`/`C.red()`）并接通 `C99-P0` 预留的 GC 写守卫两阶段升级钩子；
  2. **构建加固版 `compiler/tools/c99_diff.ts` 并登记常驻门禁 `E50`（`regress` 升至 `50 / 50`）**：
     - 13 类黄金事件流全量逐条比对（带顶部显式归一化表、`drop_event` 比 `gc`+`handle`、非托管资源缺口新领号登记台账）；
     - 彻底封死 `"<value>"` 静默跳过与 `--bits32` 静默跳过漏洞；
     - `EXPLICIT_EXEMPTIONS` 零真实编译器缺陷（仅含规范明文排除项：`vnext: true` 5 条、`E0212-P4`、`import c` 3 条、已拍板 `REM-Q1=A` 的 `E0305-P3`）；
     - 物理裁剪符号门禁（`MODE=0/1` 零追踪符号残留、无域不链对应运行时模块）；
  3. **Linux ASan+UBSan+LSan + 真 32 位 `-m32` + `--fuzz-samples 100` 留档**：全量 0 报错、`live_allocs == 0`、`fuzz-100` 确定性种子与原始 JSON 落盘留档（若撞出 `D428`/`D429` 允许顺手同源修并关闭）；
  4. **规范回填、L2 基准实测报告与提案状态收尾**：同步落地 `REM-Q1=A`（`R03` 多态递归上限）与 [`D425`](../../../../ledger/compiler.md#d425)（`R08 §2.6` / `P-01 v2.2 §4.1`），产出 `docs/tests/2026-12-09_m0_2_3_c99_l2_benchmarks.md` 回填 `M0.2.3` 计划 §6.2，并将 `P-12`/`P-04`/`P-01 §4` 更新为“实施完成，待独立验收”（Windows 全量差分留待您本机实跑补记）。
- **开跑前置**：请审阅本节，执行 `git push origin develop`（如需同步清理远端旧分支可执行 `git push origin --delete orch/T-20261208-c99-3-diff-exit`），随后启动 `node tools/orchestrator.ts run B-20261209-c99-3-diff-exit`。

### 附 2：任务实施记录

<!-- ORCH:BEGIN:human_runs -->
*尚未开始执行。*
<!-- ORCH:END:human_runs -->

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
*尚未开始执行。*
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
*尚未产生结果。*
<!-- ORCH:END:human_summary -->
