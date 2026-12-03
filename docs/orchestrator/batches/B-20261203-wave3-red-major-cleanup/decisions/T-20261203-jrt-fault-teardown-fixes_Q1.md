# T-20261203-jrt-fault-teardown-fixes · 决策单 Q1：健全性红线 · 已完成 D352～D358 全部 7 条 🔴 Major 的四簇单一入口根本修复（并全部落实第 0 步核对补充 9 条

- **卡点类型：** SOUNDNESS_REDLINE（🔴 熔断）
- **状态：** 已拍板
- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5

## 1. 任务定位

- 批次：B-20261203-wave3-red-major-cleanup
- 任务：T-20261203-jrt-fault-teardown-fixes · 已完成 D352～D358 全部 7 条 🔴 Major 的四簇单一入口根本修复（并全部落实第 0 步核对补充 9 条
- 当前阶段：ACCEPTING（独立验收与对齐基准）
- 分支与最新提交：orch/T-20261203-jrt-fault-teardown-fixes @ bd91d483

## 2. 完整背景与具体现象

本单（T-20261203-jrt-fault-teardown-fixes）目标为根治 D352～D358 共 7 条 jrt 故障拆除与 GC 审计 🔴 Major 并退役临时措施 T19（交接单 §3 明确禁止触碰 ownership_checker.ts）。目前 D352～D358 与 T19 退役已全部根本修复，3 × 3000 次 --gc-fault 新种子压测（675988002～675988004）全部 0 健全性缺陷、0 GC 审计缺陷、0 R5b。但按交接单 §4.3 补跑常规档新种子（675988000）时撞出一条范围外的全新基线既有 🔴 Major 健全性缺陷（已通过 ledger_seq.ts 领号登记为 D371），同时 --gc-audit=stress 新种子（675988001）命中已开放基线 🟡 Minor D334。按交接单 §2.4“若撞出范围外的新基线真缺陷，严格按 SOP 登记新台账并停下请示，不静默放过”，现停单报 NEED_HUMAN 请裁定放行进入独立验收。

## 3. 实测证据与影响面

1. 新基线红牌 D371（常规档 seed=675988000，样本由 E0325/E0325-P2.jn 经“分支内新绑定”变异而来）：`val m: []i64 = s.get_mut()?; match true { _ -> { val __bv: []i64 = own m } }; bump(mut m[0])` 经 jenny check 零诊断放行，运行期触发 `violation [READ_MOVED] 槽 m 已移交`。已在干净基准 `6b248469` 导出副本上 1:1 复现（`BASE b1: accepted bad= violation [READ_MOVED]`），归属本单禁碰的 `ownership_checker.ts`，已登记 `docs/ledger/compiler.md#d371`。\n2. 既开放基线 D334（`--gc-audit=stress` seed=675988001，W0308/W0308-N16 拒绝态负样本 `STALE_COMPOSITE_NOT_CLEARED`）：已在 `6b248469` 导出副本 1:1 复现，仅追加观察轨迹。\n3. 本单目标全量实测绿灯（导出副本 `41f66207` + 终态提交 `d967b0e4`）：`TEMP(T19)` / `checkFaultLeaks` 全仓 `compiler/` 0 命中；`typecheck` 0 错；4×`*-check` 0 漂移；`regress.ts` 46/46 PASS（`E16` 2978/2978 含 `E0106-P9`、`E18` 141 含 `K7` 16/16、`E20` 184 含 `NV-2` / `D332` / 黄金 `01`～`04` 零差异、`E27` 1206/1206、`E46` 19/19）；`--catalog` 310/310 一致；3×3000 `--gc-fault`（675988002～675988004）全 EXIT 0（0/0 健全性、0 审计、0 R5b）；9/9 撤回变异全红被杀；`preflight.ts`（`--base develop` 与 `--base origin/develop`）全部 PASS（`impact_scan` 7774 文件 0 预测外变化，`patch_census` `R -2`）。

## 4. 备选方案详细对比

- **确认 D371 与 D334 为范围外基线既有缺陷，D371 另案高优排期，本单直接放行进入独立验收（推荐）**（选项 A）：优点：本单目标 D352～D358 根治与 T19 退役已 100% 完成且 3×3000 --gc-fault 全 0 缺陷，严格守住不碰 ownership_checker.ts 的防撞车边界，不阻塞本批第 2 单；缺点：D371 需在后续独立任务中修复。
- **暂挂本单，先单独评估或优先处理 D371**（选项 B）：优点：可优先聚焦排查 ownership_checker.ts 对 arena 守卫视图 own 移交的红牌缺陷；缺点：会推迟本单独立验收与 T19 退役合入，同时延后本批后续任务。

## 5. 操作指令与全文路径

- 决策单全文：docs/orchestrator/batches/B-20261203-wave3-red-major-cleanup/decisions/T-20261203-jrt-fault-teardown-fixes_Q1.md
- plan.md 索引：docs/orchestrator/batches/B-20261203-wave3-red-major-cleanup/plan.md §5
- 终端命令（可直接复制）：

    node tools/orchestrator.ts decide T-20261203-jrt-fault-teardown-fixes --choice A --note "简短说明"

## 拍板记录

- 选择：A（resume）
- 说明：按推荐
- 拍板人：human，2026-12-04 00:54:02 +09:00
