# T-20261125-s2-3-2a-arena-jrt-runtime 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261125-s2-3-2a-arena-jrt-runtime.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261125-s2-3-2-arena-jrt
- 工作分支：orch/T-20261125-s2-3-2a-arena-jrt-runtime；最新提交：e4ecfbf8
- 当前阶段：ACCEPTING（独立复核）；返工 2 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 2h29m（Agent 2h9m + 测试 20m5s）；消耗：agy 2.33M · claude 23.57M ($11.25)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-11-25 18:13:01 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-11-25 18:13:04 +09:00 | PENDING | PREPARE | 依赖已进入 origin/develop，交接单就位 |
| 2026-11-25 18:13:04 +09:00 | PREPARE | STEP0_IMPL | 建好 orch/T-20261125-s2-3-2a-arena-jrt-runtime 与独立 worktree，先做第 0 步 |
| 2026-11-25 18:32:30 +09:00 | STEP0_IMPL | STEP0_REVIEW | 第 0 步已提交 4531335c 并推送 |
| 2026-11-25 18:37:03 +09:00 | STEP0_REVIEW | BLOCKED_HUMAN | Agent 上报 NEED_HUMAN（SPEC_RULING）；决策单 docs/orchestrator/batches/B-20261125-s2-3-2-arena-jrt/decisions/T-20261125-s2-3-2a-arena-jrt-runtime_Q1.md |
| 2026-11-25 18:39:08 +09:00 | BLOCKED_HUMAN | STEP0_IMPL | 决策 Q1：选 A，续跑（→ STEP0_IMPL）；按推荐 |
| 2026-11-25 18:51:36 +09:00 | STEP0_IMPL | STEP0_REVIEW | 第 0 步已提交 97f51ab5 并推送 |
| 2026-11-25 18:53:05 +09:00 | STEP0_REVIEW | IMPLEMENTING | 第 0 步核对 PASS_WITH_NOTES，补充追加进交接单，直接进编码 |
| 2026-11-25 19:49:31 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 98ba1268 |
| 2026-11-25 19:52:12 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261125-s2-3-2a-arena-jrt-runtime |
| 2026-11-25 19:55:10 +09:00 | ACCEPTING | IMPLEMENTING | 验收要求返工（第 1 轮）：主控 fuzz 实测出现健全性缺陷（首轮交实施线自主判断） |
| 2026-11-25 19:58:04 +09:00 | IMPLEMENTING | BLOCKED_HUMAN | Agent 上报 NEED_HUMAN（SOUNDNESS_REDLINE）；决策单 docs/orchestrator/batches/B-20261125-s2-3-2-arena-jrt/decisions/T-20261125-s2-3-2a-arena-jrt-runtime_Q2.md |
| 2026-11-25 20:24:28 +09:00 | BLOCKED_HUMAN | IMPLEMENTING | 决策 Q2：选 A，续跑（→ IMPLEMENTING）；继续 |
| 2026-11-25 20:32:08 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 4c4f60a8 |
| 2026-11-25 20:34:50 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261125-s2-3-2a-arena-jrt-runtime |
| 2026-11-25 20:51:57 +09:00 | ACCEPTING | BLOCKED_HUMAN | 返工上限熔断；决策单 docs/orchestrator/batches/B-20261125-s2-3-2-arena-jrt/decisions/T-20261125-s2-3-2a-arena-jrt-runtime_Q3.md |
| 2026-11-25 20:55:49 +09:00 | BLOCKED_HUMAN | IMPLEMENTING | 决策 Q3：选 A，续跑（→ IMPLEMENTING）；按验收三项补锁 |
| 2026-11-25 21:04:28 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 8e67433a |
| 2026-11-25 21:08:14 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261125-s2-3-2a-arena-jrt-runtime |
| 2026-11-25 21:15:54 +09:00 | ACCEPTING | MERGE_GATE | 独立验收通过（PASS_WITH_NOTES） |
| 2026-11-25 21:15:56 +09:00 | MERGE_GATE | BLOCKED_HUMAN | 预演合并冲突（2 个文件）；决策单 docs/orchestrator/batches/B-20261125-s2-3-2-arena-jrt/decisions/T-20261125-s2-3-2a-arena-jrt-runtime_Q4.md |
| 2026-11-25 21:35:59 +09:00 | BLOCKED_HUMAN | ACCEPTING | retry：从最近干净状态回到 ACCEPTING（保留 sessionId 与现场） |

## 主控实测

- preflight：退出码 0；regress 40/40；catalog 一致
- regress --full：40/40
- patch_census：| 合计 | 51 | 21 | 6 | 295（+13） | 104 | 38（+2） | 9 |
- impact_scan：可比 4605 个，预测外 0 处
- fuzz：种子 20280025，健全性缺陷 0/0
- merge_gate：预演合并冲突（2 个文件）

## 任务告知与需留意事项

- 按第 0 步核对补充在 docs/ledger/compiler.md 登记 D259（ownership_checker.ts 对 var r = p.get()? 保留既有偏严 E0202 域锁以锁死本单零漂移，运行期按复制位处理，R3 一致性守卫中逐条声明为唯一合法非对称）
- T14（BumpArena.new 负 cap 抛 OUT_OF_MEMORY，对应 G-37）已按 Q1 A5(ii) 落地于 compiler/runtime/arena_rt.ts:324，仅 jrt_tests.ts 内部自检覆盖，未写规范锁定语料
- E0329-P5 因依赖 pa/pkg.jni 无 .jn 实现体改标非 Arena 跳过，gen.ts 同步为纯 .jni 无实现体 impl 方法登记 Unrunnable 桩消除 E23 误报 illtyped；测试实施中由 p1_p2_p5_p8 暴露 arena str 字符区间与同块 chunk.cells 槽号碰撞，已用负命名空间从根源修复
- 返工按决策 Q2 选 A 登记并根本修复基线既有类型健全性缺陷 D260（literals.ts null 类型集逐候选校验，补 E0345-N321/N322/P84，patch_census 在 literals.ts 上 7 列全 +0），种子 20280023 健全性缺陷由 0/1 降至 0/0
- 新登记台账（首轮/返工轮 #1 登记，本轮未改台账，供合并与后续排期知情）：D259（ownership_checker.ts 对 var r = p.get()? 偏严 E0202 锁，保持零漂移待后续放宽）、D260（返工轮 #1 经 Q2 授权顺修的基线既有类型健全性缺陷，待验收线关闭）、G-35（runtime/03 §1 留阶段 4）、G-36（next/04 §6.6 措辞残留）、G-37 + T14（BumpArena.new 负 cap 临时措施 OUT_OF_MEMORY 待裁定退役）。
- 交接给第 2 单 T-20261125-s2-3-2b-arena-elide-diff：next/04 §4.5/§9.2 检查消除与开关差分（ArenaElidePolicy 接口已就位）；T6（gc 属 S2.4）、T7（@tls static）、跨 .await 语法格（v0.4）保持 skip。
- D259 is still open: the checker over-strictly reports E0202 for `var r = p.get()?`. This unit does not fix it; it needs scheduling.
- G-35 and G-36 (spec text wording to sync) are pending; G-37 (what a negative cap means for BumpArena.new) awaits a user ruling. The temporary measure T14 has been accepted as a temporary measure and will be retired once G-37 is ruled on.
- Two checker strictness observations are still unclassified and not in the ledger: `p.get_mut()?.bump()` reports E0106, and `is null` on an arena pointer reports E0345. The baseline behaves the same and the spec doesn't say either way; suggest confirming them in 2b or during S2.3-3's matrix expansion.
- E0329-P5 (cross-package + alias + @safe) is still exec: skip. That dimension's runtime coverage exists only in the acceptance holdout probes H2/H3, which are not part of the regression gate.

## 流程摩擦

- 【流程摩擦·agy-code·第 0 步：写设计卡】编排第 0 步通用提示词要求在任务日志里写设计卡，但本单交接单要求写进两单共用的 docs/plan/s2_3_2_arena_jrt_design.md；我把完整设计卡落盘在交接单指定文件，同时在任务日志里保留核心摘要与 impact-predict 并做双向链接，兼顾两边要求。
- 【流程摩擦·agy-code·第 0 步：写设计卡】docs/ledger/spec_gap_ledger.md 的既有 §4 统计要求与表格行数一致，但 G-34 落地后统计仍滞留在合计 33；本次登记 G-35/G-36 时一并按表内实际 36 条做了校准并在标题注明。
- 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】实施 SOP 规定待裁定项“未决不动相关代码”，G1 也要求“有待裁定项时已得到回复”；但编排器第 0 步核对的 PASS / PASS_WITH_NOTES 路径会直接进入编码，没有收用户对设计卡 §10 A1～A6 答复的环节。我改用 NEED_HUMAN，把裁定项和返工清单一并交给用户。
- 【流程摩擦·agy-code·编码与自检】清理 26 条 S2.3-2 exec: skip 时发现 E0329-P5/pa/pkg.jni 仅声明 pub fn get 无 .jn 实现体（此前被 S2.3-2 skip 掩盖），gen.ts 对无实现体的纯 .jni impl 方法未登记不可执行桩导致 E23 ref_exec 误报类型健全性缺陷（illtyped）；已在 gen.ts 补纯蓝图方法 Unrunnable 桩并将 E0329-P5 按 E0207-P24 惯例标为非 Arena 纯 .jni 蓝图跳过
- 【流程摩擦·agy-code·编码与自检】patch_census.py 的 R 列正则 \bR[0-9]+\b 将注释中引用设计卡条款号（R1/R2/R3/R4/R5）计入 +13，实际非轮次补丁标记，已在任务日志逐项说明
- 【流程摩擦·claude-acceptance·独立复核】The orchestration prompt says to use the facts block without re-running anything, but the block has no per-suite counts for jrt_tests, exec_tests or builtins. To check the implementer's numbers I ran those three read-only suites myself; regress, fuzz and impact_scan were not re-run.
- 【流程摩擦·claude-acceptance·独立复核】The prompt says to skip the node_modules symlink when building a mutation copy, but does not mention that library/ must be copied too. A copy of compiler/ alone made spec_corpus --only falsely report 2 failures; copying the whole export (minus docs/ and node_modules) fixed it.
- 【流程摩擦·claude-acceptance·独立复核】Acceptance SOP §4 says to return for rework when a mutation survives (missing test), but does not say how that interacts with being in a rework-review round. The previous round was a fuzz auto-reject with no full review, so this is the first full review yet already a rework round. I returned it per SOP with soundness_defects=0 and left any rework-limit decision to the orchestrator.
