# T-20261125-s2-3-2b-arena-elide-diff 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261125-s2-3-2b-arena-elide-diff.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261125-s2-3-2-arena-jrt
- 工作分支：orch/T-20261125-s2-3-2b-arena-elide-diff；最新提交：298cdd03
- 当前阶段：READY_TO_MERGE（等待用户合并）；返工 1 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 1h37m（Agent 1h22m + 测试 15m48s）；消耗：agy 1.39M · claude 12.98M ($7.07)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-11-25 18:13:01 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-11-25 22:04:03 +09:00 | PENDING | PREPARE | 依赖已进入 origin/develop，交接单就位 |
| 2026-11-25 22:04:04 +09:00 | PREPARE | STEP0_IMPL | 建好 orch/T-20261125-s2-3-2b-arena-elide-diff 与独立 worktree，先做第 0 步 |
| 2026-11-25 22:17:49 +09:00 | STEP0_IMPL | STEP0_REVIEW | 第 0 步已提交 fe71dc7d 并推送 |
| 2026-11-25 22:20:52 +09:00 | STEP0_REVIEW | BLOCKED_HUMAN | Agent 上报 NEED_HUMAN（SCOPE_CHANGE）；决策单 docs/orchestrator/batches/B-20261125-s2-3-2-arena-jrt/decisions/T-20261125-s2-3-2b-arena-elide-diff_Q1.md |
| 2026-11-25 22:31:13 +09:00 | BLOCKED_HUMAN | IMPLEMENTING | 决策 Q1：选 A，续跑（→ IMPLEMENTING）；继续 |
| 2026-11-25 23:09:03 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 c07aaa4c |
| 2026-11-25 23:11:51 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261125-s2-3-2b-arena-elide-diff |
| 2026-11-25 23:25:49 +09:00 | ACCEPTING | IMPLEMENTING | 验收要求返工（第 1 轮）：验收线退回 |
| 2026-11-25 23:40:26 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 48ee0a23 |
| 2026-11-25 23:43:12 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261125-s2-3-2b-arena-elide-diff |
| 2026-11-25 23:48:25 +09:00 | ACCEPTING | MERGE_GATE | 独立验收通过（PASS_WITH_NOTES） |
| 2026-11-25 23:52:41 +09:00 | MERGE_GATE | READY_TO_MERGE | 预演合并门禁全绿，终态已推送 orch/T-20261125-s2-3-2b-arena-elide-diff |

## 主控实测

- preflight：退出码 0；regress 41/41；catalog 一致
- regress --full：41/41
- patch_census：| 合计 | 51 | 21 | 6 | 301（-1） | 106 | 38 | 9 |
- impact_scan：可比 4777 个，预测外 0 处
- fuzz：种子 437641001，健全性缺陷 0/0
- merge_gate：预演合并 regress --full --with-cli 41/41

## 任务告知与需留意事项

- 按决策 Q1 B1-A 微调了 arena_rt.ts 中此前零覆盖的 elideBorrow: true 预留分支以保留入口冲突检查与写检查点（默认 elideBorrow: false 语义零改动），并用 6 原语单测锁死。
- 按第 0 步补充 #1～#4 补齐了用户 fn drop 钩子阻断（含同块 LIFO 声明与子表达式临时值析构）、双点站点键碰撞防线、局部借用绑定逃逸白名单，E41 全程在默认 borrowCap 下运行。
- 因改动 compiler/tools/regress.ts 新增 E41，按实施 SOP §5 在导出副本跑完了全量 regress --full --with-cli（41/41 + E16x 2088x6 差异 0）。
- 范围外既有台账（D261、G-35～G-37/T14）及两项检查器偏严观察未触碰，无需更新 R15 台账。
- E41 新增 verifyCheckGate 过检守卫，51 条对抗用例中 50 条（含 t3_base_closure_rebind_default 与除 D263 外全部 t12b_*、跨模块与 FC2-8 用例）均已通过 jenny check 零错误；仅 t12b_base_default_same 因基线台账 D263（闭包内 expr? 语句触发 TyCoverageError）列入显式 CHECK_EXEMPTIONS，并防陈旧例外。
- 验收报告三刀撤回变异 MB（WhileStmt）、ME（walkForStmt）、MD（IfExpr 汇合）在导出副本上逐刀复测均使 E41 立即转红（分别检出 1、1、2 处 ARENA_STALE_ACCESS vs UAF 分歧），且新增显式变异 E-M4 纳入常驻自验必抓 4 例。
- 无需更新 R15 台账（D263 / D264 已由首轮验收线登记，本轮未发现新缺陷）。
- Ledger entries D263 (using `expr?` as a statement in a closure body crashes the checker) and D264 (jrt silently replaces a user-defined `fn assert` with the builtin; the spec doesn't say whether `assert` is reserved) are still open. E41's t12b_base_default_same is on CHECK_EXEMPTIONS because of D263, so when D263 is fixed the guard will flag that entry as stale and it must be removed.
- Elision skips checkBorrowCap, so with a lowered arenaBorrowCap the borrow-count-overflow fault will differ between modes. This is the borrow-count elision that next/04 §4.5 allows; E41 only runs at the default cap.
- After the annotations were added, the measured E41 elision rate moved from ① 31 / ② 11 (131 access points) to ① 30 / ② 12 (139 access points); these are reported as measured, with no threshold.
- The P-35 front-matter S2.3-2b status line and its row in the proposal summary table now end with "accepted (report 2026-11-25_s2_3_2b_arena_elide_diff_acceptance_rework.md)". The handoff named no ledger entries to close.

## 流程摩擦

- 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单“要做什么 #4”要求把“默认不消除”列为待裁定，但交接单起草早于第 1 单决策单 Q1，A6 已在 2026-11-25 拍板却没回填到本单“用户已定”。实施方只好把已决事项当作 B2 再列一次，验收线按“待裁定非空即 NEED_HUMAN”的规则一并上报，处理办法是在 human_gate 里建议直接确认沿用。
- 【流程摩擦·claude-acceptance·独立复核】Neither the handoff nor the implementation SOP requires differential or execution adversarial cases to pass `jenny check` first, and `load()` does not run the checker, so 41 of 42 inline cases with E0311 and similar errors got into the gate unnoticed. I had to extract the sources and check them one by one to find this. Suggest the SOP or handoff template require these cases to pass check, with an explicit exception list.
