# T-20261128-s2-4-3-gc-jrt-runtime 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261128-s2-4-3-gc-jrt-runtime.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261128-s2-4-3-gc-jrt-runtime
- 工作分支：orch/T-20261128-s2-4-3-gc-jrt-runtime；最新提交：5719ae78
- 当前阶段：MERGED（已并入 develop）；返工 1 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 2h0m（Agent 1h40m + 测试 20m3s）；消耗：agy 1.45M · claude 24.20M ($10.60)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-11-28 20:56:52 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-11-28 20:56:54 +09:00 | PENDING | PREPARE | 依赖已进入 origin/develop，交接单就位 |
| 2026-11-28 20:56:55 +09:00 | PREPARE | STEP0_IMPL | 建好 orch/T-20261128-s2-4-3-gc-jrt-runtime 与独立 worktree，先做第 0 步 |
| 2026-11-28 21:08:33 +09:00 | STEP0_IMPL | STEP0_REVIEW | 第 0 步已提交 5b403fda 并推送 |
| 2026-11-28 21:13:16 +09:00 | STEP0_REVIEW | IMPLEMENTING | 第 0 步核对 PASS_WITH_NOTES，补充追加进交接单，直接进编码 |
| 2026-11-28 22:07:43 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 88430498 |
| 2026-11-28 22:10:57 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261128-s2-4-3-gc-jrt-runtime |
| 2026-11-28 22:38:29 +09:00 | ACCEPTING | IMPLEMENTING | 验收要求返工（第 1 轮）：验收线退回 |
| 2026-11-28 22:46:27 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 a5e3f807 |
| 2026-11-28 22:49:50 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261128-s2-4-3-gc-jrt-runtime |
| 2026-11-28 22:58:18 +09:00 | ACCEPTING | READY_TO_MERGE | 独立验收通过（PASS_WITH_NOTES），终态已推送 orch/T-20261128-s2-4-3-gc-jrt-runtime |
| 2026-11-28 22:59:22 +09:00 | READY_TO_MERGE | MERGED | status 核对已合入 origin/develop，已自动清理 worktree 与锁 |

## 主控实测

- preflight：退出码 0；regress 42/42；catalog 一致
- formal：验收：未触及 formal/ 触发路径，跳过
- regress --full --with-cli：42/42
- patch_census：| 合计 | 54 | 22 | 7 | 282 | 113 | 39 | 9 |
- impact_scan：可比 6498 个，预测外 0 处
- fuzz：种子 103122002，健全性缺陷 0/0

## 任务告知与需留意事项

- 已退役临时措施 T15（删 verify/gc/gc_runtime_guard.ts 与 gen.ts TEMP(T15)，gen.ts K 回落 -1），并经 ledger_seq.ts 新登记两条过渡窗口临时措施：T16（KA/KB 隐式守卫窗口，归 S2.5 退役）与 T17（域结束残余强环归 fail 窗口，归 S2.7 退役）。
- 35 号语料 A16-N1 原写 keep.push(n) 在 S2.4-1 Q2 后触发 E0211，参照 A11-P1 先例迁写为 keep.push(n.clone()) 后静态零诊断并在注入 gcRcMax=8 下实测触发 REFCOUNT_OVERFLOW（rc === 8）。
- 纳入两项 SOP §4.3 连带根本修复：① jrt.ts ownArg 对 storage === "shared" 具名位置按值 copy（补 String 单测与端到端回归，零泄漏零双释）；② jrt.ts Vec.push/reserveVec/insertVec 重分配按 old.cells.length 计步（tick(cost)），根治 A16-N1 无限 push 循环在 ref_exec 中 O(N^2) 挂死问题。
- 24 条 S2.4-1 exec: skip 语料中 22 条已转真跑通过（18 条直跑 + 4 条含泛型辅助函数的 E0106-P23/E0515-P42/E0515-P43/E0515-P45 标 exec: driver 且非泛型入口真跑通过）；剩余 2 条非 gc 阻塞（E0106-P20 受 D274 阻塞、E0215-P3 归 M6 async）保留 skip 并刷新理由。
- 本单未在 fuzz.ts 中新增 gc 算子（仅以批次新种子 103122000 回归既有模糊测试 0/0 缺陷）；§8.4 免视图 for 脱糖覆盖全部线性容器（Vec/[N]T/String UTF-8），关联容器 HashMap 待 v0.3 标准库落地时沿同入口接入；与 S2.4-2 并行合入仅在 compiler.md 与 regression_catalog.md 存在常规文档合并点。
- The base brings 5 new corpus cases (W0308-P2–P5 and E0520-P2) whose `exec: skip` reason says the runtime assertions come with S2.4-3. So after the merge, this task's claim that it cleared every gc exec skip pointing at S2.4-3 no longer holds: the formal acceptance step must decide whether these 5 count as unfinished work for this task.
- The catalog E16 row now reads 2750 cases, run 2728/2728, gap 18, known 4, 128/128 codes covered (I ran spec_corpus --strict after the merge). This task added no corpus cases; the 48 new ones come from the base's S2.4-2, and none of the case IDs overlap.
- jrt_tests #106 已锁死 FC-10（ownArg 对 shared String 与 gc 具名位置均断言非 Loc、计数 1->2、被调重赋不改写调用方），/tmp 副本撤回 FC-10 变异实测即红（M8/X1）。
- 合并 S2.4-2 带入的 5 条过期 S2.4-3 exec: skip 已清零：W0308-P2/P4 与 E0520-P2 去 skip 真跑通过，W0308-P5 补无副作用非泛型入口 ok() 真跑通过，W0308-P3（闭包捕获强环正例）理由改指 T17 / S2.7，已同步回测清单 E16/E18 行。
- D319（🟡 Minor，基线既有、范围外，首轮已登记）仍开放：本模块有同名类型时，模块限定向下转型模式 `d is m.Btn(b)` 不命中，栈 dyn / heap dyn / gc dyn 三族都受影响，留后续单处理。
- W0308-P3 正例本身构造闭包捕获强环，仍保留 exec: skip（理由已改指 T17 / S2.7），等后备追踪落地、退役 T17 时再转真跑。
- 台账收尾：T15 追加“已验收（退役）”，T16 / T17 追加“已验收（临时措施）”，报告均为 2026-11-28_s2_4_3_gc_jrt_runtime_acceptance_rework.md。
- fuzz 生成器仍没有 gc 算子（交接单“不做什么”），差分模糊对托管堆运行时的覆盖只来自语料与 35 号公理里的 gc 程序。

## 流程摩擦

- 【流程摩擦·claude-acceptance·独立验收与对齐基准】The merge-step prompt says to run the relevant `*-check` commands, but it doesn't say where they live: there are none in tools/ or in any package.json. I found them in spec_change_sop.md (`node src/jenny.ts grammar-check` and the rest), and spec_corpus.ts is under compiler/tools/, not the top-level tools/ path the catalog row suggests. It took some searching, but every check ran.
