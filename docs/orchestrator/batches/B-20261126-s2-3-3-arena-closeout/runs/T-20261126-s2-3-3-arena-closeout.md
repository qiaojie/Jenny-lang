# T-20261126-s2-3-3-arena-closeout 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261126-s2-3-3-arena-closeout.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261126-s2-3-3-arena-closeout
- 工作分支：orch/T-20261126-s2-3-3-arena-closeout；最新提交：ffa8c7e2
- 当前阶段：MERGED（已并入 develop）；返工 1 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 1h36m（Agent 1h23m + 测试 12m26s）；消耗：agy 2.05M · claude 15.94M ($7.89)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-11-26 02:09:05 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-11-26 15:33:43 +09:00 | PENDING | PREPARE | 依赖已进入 origin/develop，交接单就位 |
| 2026-11-26 15:33:44 +09:00 | PREPARE | STEP0_IMPL | 建好 orch/T-20261126-s2-3-3-arena-closeout 与独立 worktree，先做第 0 步 |
| 2026-11-26 15:48:29 +09:00 | STEP0_IMPL | BLOCKED_HUMAN | Agent 上报 NEED_HUMAN（SPEC_RULING）；决策单 docs/orchestrator/batches/B-20261126-s2-3-3-arena-closeout/decisions/T-20261126-s2-3-3-arena-closeout_Q1.md |
| 2026-11-26 16:09:37 +09:00 | BLOCKED_HUMAN | STEP0_IMPL | 决策 Q1：选 B，续跑（→ STEP0_IMPL）；Q1直接并入本单修复、Q2维持is null限T?、Q3迁移A11-P1翻run |
| 2026-11-26 16:14:17 +09:00 | STEP0_IMPL | STEP0_REVIEW | 第 0 步已提交 cd48847c 并推送 |
| 2026-11-26 16:17:32 +09:00 | STEP0_REVIEW | IMPLEMENTING | 第 0 步核对 PASS_WITH_NOTES，补充追加进交接单，直接进编码 |
| 2026-11-26 16:57:32 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 e5b54797 |
| 2026-11-26 17:00:44 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261126-s2-3-3-arena-closeout |
| 2026-11-26 17:14:01 +09:00 | ACCEPTING | BLOCKED_HUMAN | Agent 上报 NEED_HUMAN（SPEC_RULING）；决策单 docs/orchestrator/batches/B-20261126-s2-3-3-arena-closeout/decisions/T-20261126-s2-3-3-arena-closeout_Q2.md |
| 2026-11-26 17:25:43 +09:00 | BLOCKED_HUMAN | IMPLEMENTING | 决策 Q2：选 A，续跑（→ IMPLEMENTING）；按现行规范对齐：撤掉句柄临时guard静态锁与mut a域锁检查，保留Arena临时接收者own a/drop的E0202 |
| 2026-11-26 17:35:03 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 c312df67 |
| 2026-11-26 17:37:56 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261126-s2-3-3-arena-closeout |
| 2026-11-26 17:43:07 +09:00 | ACCEPTING | MERGE_GATE | 独立验收通过（PASS_WITH_NOTES） |
| 2026-11-26 17:43:09 +09:00 | MERGE_GATE | BLOCKED_HUMAN | 预演合并冲突（3 个文件）；决策单 docs/orchestrator/batches/B-20261126-s2-3-3-arena-closeout/decisions/T-20261126-s2-3-3-arena-closeout_Q3.md |
| 2026-11-26 17:49:40 +09:00 | BLOCKED_HUMAN | BLOCKED_HUMAN | 决策 Q3：选 A（保持暂停）；已在工作树合并 origin/develop  |
| 2026-11-26 17:50:04 +09:00 | BLOCKED_HUMAN | MERGE_GATE | retry：从最近干净状态回到 MERGE_GATE（保留 sessionId 与现场） |
| 2026-11-26 17:50:07 +09:00 | MERGE_GATE | BLOCKED_HUMAN | 预演合并冲突（0 个文件）；决策单 docs/orchestrator/batches/B-20261126-s2-3-3-arena-closeout/decisions/T-20261126-s2-3-3-arena-closeout_Q4.md |
| 2026-11-26 18:03:18 +09:00 | BLOCKED_HUMAN | MERGED | status 核对已合入 origin/develop，已自动清理 worktree 与锁 |

## 主控实测

- preflight：退出码 0；regress 41/41；catalog 一致
- regress --full：41/41
- patch_census：| 合计 | 51 | 21 | 6 | 301 | 107（+1） | 38 | 9 |
- impact_scan：可比 5120 个，预测外 0 处
- fuzz：种子 775151010，健全性缺陷 0/0
- merge_gate：预演合并冲突（0 个文件）

## 任务告知与需留意事项

- 基线 032d744e 实测 skip_gate --census 为 gated 35/1（S3.4 31、S2.3–S4.1 4），较交接单 3ae67217 的 40/1 少 5 条；本单收口后为 gated 31/0（全归 S3.4，S2.3 与接受单元 gated/capability 均为 0）。
- G-39 与 G-40 已按用户决策 Q1 选 B 领号登记于 spec_gap_ledger.md 并随本单回填规范（含 next/00 grammar-sync）与双侧实现，且按第 0 步核对补充 #1 补齐临时链式 get_mut()?.m() 的调用期域锁/主柄锁（E0202）与 mut 实参 arenaDomainLockHit。
- E0221 误标 gated 的 4 条实测命中均来自 heap dyn 与泛型形参；现改为仅 deferredIn(t) 记 gated、现场局部识别 heap dyn 与含类型形参的非具体类型、残余未知记 capability（接受单元 capability 为 0），致 patch_census ownership_checker.ts W 列 +1（其余全 +0）。
- ref_exec --neg-arena 在交接单给定捕获标签之外单列 LEAK（5 条非 ArenaStorable 入域泄漏反例），并由 exec_tests.ts ANV-9 独立锁死。
- 实施期 6 颗 fuzz 种子（含两颗 N=5000 正式种子 775151007/775151008）按第 0 步核对补充 #2 仅以 phase=IMPLEMENTING 登记于批次 fuzz_seeds.json，未改动全局 docs/tests/fuzz_seeds.json。
- 全仓 impact_scan（5120 文件）中，docs/tests/ 下 2 条专门测临时链式 get_mut()?.m() 的历史验收探针（pc_stmt_method.jn 与 h10_same_stmt.jn）随 G-39 由 E0106 转为接受，已按第 0 步核对补充 #6(c) 补入 impact-predict；compiler/tests/ 既有语料 0 变化。
- 按用户决策 Q2 选 A 对齐现行规范：撤掉 ownership_checker.ts 中 mut 实参 Arena 域锁检查与句柄临时 guard 主柄位置锁（保留 Arena 临时接收者 own a/drop 的 E0202），并将 E0202-N102/N103 迁为正例 E0202-P27/P28，同步将 E27 kill_mut_arg（2 格）与 E29 arena_temp_lock_mut_a / handle_temp_lock_own_o（2 格）改为接受并做 jrt 精确返回值断言。
- 规范 core/02 §3.5 与 next/05 §4.1 已明示临时链式 get_mut()?.m(...) 调用期持运行期借用锁，静态锁定边界与 next/04 §4.2、next/05 §3.5 第 6 条及 core/02 §4.3 第 1 条完全一致；spec_gap_ledger.md G-39 状态列已只追加返工记录。
- 返工后 ref_exec --neg-arena 为 109 条 Arena 反例（原 E0202-N102 迁为正例 P27，实跑 95、捕获 35、其他违例 0、无后果 43、不可执行 16）；E23 接受且干净增至 457、疑似误拒降至 156，健全性缺陷仍为 0/0。
- 按 Q2-A，Arena 派生借用存活期间 f(mut a) 交出 BumpArena、句柄临时 guard 调用中 own o 都不再静态报错，由运行期延迟释放/Deferred 兜底，新正例 E0202-P27/P28 锁住这两条口径。
- Arena 只读临时接收者 p.get()?.m(own a) 由基线接受改为 E0202（有 next/04 §4.2 依据），本轮保留；全仓语料与库都没有这种写法，impact_scan 看不到。
- 首轮提的两条非阻塞问题仍开着：exactGatedOwnerOfTypeExpr 的宿主名单没有复用 DEFERRED_HOSTS（只影响 gated 归属标签）；E27～E29 的“拒绝但码不符”只输出文字，不影响退出码。
- 台账 D261（根本）、G-39、G-40 与 P-35 卷首、提案总表已追加已验收；2B′ 对账表留到波次出口核对。

## 流程摩擦

- 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单准出指标 4 只要求“先查 batches/*/fuzz_seeds.json 不能重复”，没说实施方自选种子登记到哪；而 acceptance_sop.md 规定编排模式不改全局 fuzz_seeds.json，编排器 allocateFuzzSeed 又从批次号段起点顺序分配。设计卡因此准备从批次号段取号却登记到全局表，与编排器下一次分配撞号。处理：通过 step0_notes 要求改为以 allocations 条目登记进本批次表；建议交接单模板写明实施方自用种子的登记位置。
- 【流程摩擦·claude-acceptance·独立复核】第 0 步核对补充（验收线撰写、编排器直接追加进交接单）可以规定新语义而不经用户裁定：补充 #1 要求临时接收者的 own a / mut a 与“绑定形态同一结论（E0202）”，但前提有误（绑定形态的 mut a 基线是接受的，句柄临时 guard 规范明文不加锁）；补充里写了“口径不同就报 NEED_HUMAN”，实施线没有触发，规则就落进了代码与语料，只能在验收阶段按铁律 1 挂起。
- 【流程摩擦·orchestrator·独立复核】验收线新登记台账仍用占位号（D_NEW_1、D_NEW_2），已由主控领号替换为 D280、D281；验收线可直接运行 node tools/ledger_seq.ts alloc 领正式号
