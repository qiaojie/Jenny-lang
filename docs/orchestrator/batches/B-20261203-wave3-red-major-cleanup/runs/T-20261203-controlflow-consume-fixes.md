# T-20261203-controlflow-consume-fixes 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261203-controlflow-consume-fixes.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261203-wave3-red-major-cleanup
- 工作分支：orch/T-20261203-controlflow-consume-fixes；最新提交：529c37c0
- 当前阶段：ACCEPTING（独立验收与对齐基准）；返工 1 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 2h4m（Agent 1h49m + 测试 14m25s）；消耗：agy 5.53M · claude 12.15M ($7.09)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-12-03 23:45:20 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-12-04 01:26:06 +09:00 | PENDING | PREPARE | 依赖已进入 develop，交接单就位 |
| 2026-12-04 01:26:07 +09:00 | PREPARE | STEP0_IMPL | 建好 orch/T-20261203-controlflow-consume-fixes 与独立 worktree，先做第 0 步 |
| 2026-12-04 02:14:45 +09:00 | STEP0_IMPL | STEP0_REVIEW | 第 0 步已提交 a2760f6e 并推送 |
| 2026-12-04 02:18:47 +09:00 | STEP0_REVIEW | BLOCKED_HUMAN | Agent 上报 NEED_HUMAN（SPEC_RULING）；决策单 docs/orchestrator/batches/B-20261203-wave3-red-major-cleanup/decisions/T-20261203-controlflow-consume-fixes_Q1.md |
| 2026-12-04 02:28:09 +09:00 | BLOCKED_HUMAN | IMPLEMENTING | 决策 Q1：选 A，续跑（→ IMPLEMENTING）；按推荐 |
| 2026-12-04 02:59:26 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 0db934ec |
| 2026-12-04 03:04:11 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261203-controlflow-consume-fixes |
| 2026-12-04 03:22:03 +09:00 | ACCEPTING | IMPLEMENTING | 验收要求返工（第 1 轮，→ IMPLEMENTING）：验收线退回 |
| 2026-12-04 03:35:42 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 e8368f33 |
| 2026-12-04 03:39:59 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261203-controlflow-consume-fixes |

## 主控实测

- 预检分步耗时：preflight 55s · regress 3m17s · regress --catalog 0s；合计 4m12s
- preflight：退出码 0；regress 46/46；catalog 一致
- formal：preflight 第 9 项：未触及 formal/ 触发路径，跳过
- 验收事实分步耗时：导出待验树 0s · E16x 交叉校验（--full --with-cli） 4m27s · regress --catalog 0s · 导出基准树 0s · patch_census 0s · impact_scan 54s · fuzz 11s；合计 5m32s
- regress --full --with-cli：46/46（42 项复用 PREFLIGHT 在 2d132838 上的实测；E16x 本次实跑通过）
- patch_census：| 合计 | 72（+3） | 27 | 9 | 272（-1） | 125 | 41 | 11 |
- impact_scan：可比 7800 个，预测外 0 处
- fuzz：种子 675988007，健全性缺陷 0/0

## 任务告知与需留意事项

- 按用户裁定 Q1=A 同批更新 docs/design/specs/core/03_views_and_origin.md §3.1 第 2 条，在栈 dyn 擦除壳清单中补入 catch 与后缀 ?。
- 实施发现 jrt.place(只读形参) 透传调用方 owned Loc，propagate 统一对位置实参走 this.copy 并在 copy enum 保留 anyError: true，已由 ownership_tests.ts #19 实测覆盖 String 与 AnyError+parent 错误路径，且完全未触碰第 1 单故障拆除链。
- 第 0 步全 BcExpr 审计新登记的 3 条基线既有独立 🔴 Major（D373 while...is 临时宿主提前释放、D374 T? 可选链浅复制/泄漏、D375 带初值 heap fn own 捕获浅复制）属本单界外，保持开放待后续排期；E0207-P38.jn 中 while mk_opt() is some(c) 因运行时命中 D373 暂包于 if false 仅做静态核验。
- 按 SOP §4.3 连带修复近邻 🟡 Minor D363，并在 D361 同一 outlivesStmt 机制下同步闭合 guard is 临时宿主逃逸；批次 Fuzz 去重种子 675988006 已登记至 B-20261203-wave3-red-major-cleanup/fuzz_seeds.json（未改全局 fuzz_seeds.json）。
- 返工轮 1 未新增范围外变更、未触碰规范或 jrt.ts；前序告知项（Q1=A 同步 core/03 §3.1、D373～D375 界外基线 🔴 Major 保持开放、连带修复 D363 与批次种子 675988006）不变。

## 流程摩擦

- 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】设计卡“检索方法”一节给出的复核命令都是 git grep，但只读核对用的导出副本没有 .git，没法照原命令复核，改用 grep/rg 做等价检索；这次核对没有受影响。
