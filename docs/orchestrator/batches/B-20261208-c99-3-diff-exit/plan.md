# 批次 `B-20261208-c99-3-diff-exit` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261208-c99-3-diff-exit | C99-3：双后端黄金差分门禁 E50、裁剪/消毒器验证、L2 实测回填与 v0.2 准出（关闭 D407） | — | agy-code → claude-acceptance | 待开工 | 待指派 | 尚未启动 | — | [交接单](../../../handoff/T-20261208-c99-3-diff-exit.md) · [流水](runs/T-20261208-c99-3-diff-exit.md) |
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

- **背景与目标**：`C99-1`、`C99-0`、`C99-2a`、`C99-2b` 与两轮红牌清零均已验收合入，全仓目前 **开放 🔴 Major = 0、在用 `Txx` = 0、`formal_lags` = 0**。本批次启动 **`M0.2.3` 与 `v0.2` 的最终收官准出单 `C99-3`**，以双后端自动化黄金差分（`E50`）、物理裁剪符号门禁、Linux 全套消毒器（ASan+UBSan+LSan）、真 32 位原生验证与 L2 基准实测回填完成闭环，经独立验收通过后正式宣布 **`M0.2.3` 与 `v0.2` 准出**，解锁 `v0.3 M0.3.1`（`P-02 v3.2` + `P-39 v1.2`）。
- **本单具体做什么（4 项核心交付）**：
  1. **顺带关闭 ⚪ [`D407`](../../../../ledger/compiler.md#d407)**：补齐 C99 经类型别名名作路径头访问关联函数 / 关联常量（`A.mk()`、`A.K`、`C.red()`），避免 `E50` 全量差分在别名路径头语料上失败关闭。
  2. **双后端黄金差分工具 `compiler/tools/c99_diff.ts` 与常驻门禁 `E50`（全量 `regress` 升至 `50 / 50`）**：
     - 常驻门禁档（默认 `E50`，控时 ≤ 60s）：覆盖 `benchmarks/seed_10` 全部 10 项、`library/std` 纯安全模块、`35_k0_axiom_examples.md` 同步公理（含 `A13-R` 8 条域退出故障注入）、`B3 K7` 向量、`golden_events` 多档（`cyclic` / `rc_only` Debug & Release / `forbid`）、`P-40` `u32` 哈希逐位对拍、真 32 位抽样与**物理裁剪符号门禁**（无 GC / `rc_only` Release 符号表零追踪残留）；
     - 全量准出档（`--full`）：覆盖 `spec_corpus` 全量已放开同步可执行正例，采用显式豁免白名单制（绝不静默跳过），任一分歧直报首个分叉事件的 `seq`/`kind`/`site`。
  3. **Linux 消毒器 + 真 32 位 + 多种子 Fuzz 双后端对拍**：开启 `-fsanitize=address,undefined,leak`（0 报错、`live_allocs == 0`）、真 32 位 `--target-bits=32` 原生验证，并抽样 ≥ 100 个同步合法 fuzz 样本对拍 `jrt ↔ C99`。
  4. **L2 原生基准实测报告与提案状态收尾**：新增 `docs/tests/2026-12-08_m0_2_3_c99_l2_benchmarks.md` 实测回填 5 组 L2 数据并挂链至 `M0.2.3` 计划 §6.2；更新 `P-12`（第 1 阶 `libjenny_rt v1`）、`P-04`（第 3 步物理裁剪）与 `P-01` §4 卷首与总表为“实施完成，待独立验收”，由独立验收线最终确认“已验收”并收口 `v0.2` 准出。
- **明确不做什么**：不改现行语言规范卷（`R01`–`R17`）与四大真值源；不提前实现 `v0.3`（`P-02`/`P-39`）或 `v0.4`（`C01`）特性。
- **开跑前置**：请审阅本节，并将本地刚合入的 `B-20261208-pre-c99-3-red-majors`（`9c5670eb`）与本批起草提交一并 `git push origin develop` 后，执行 `node tools/orchestrator.ts run B-20261208-c99-3-diff-exit`。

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
