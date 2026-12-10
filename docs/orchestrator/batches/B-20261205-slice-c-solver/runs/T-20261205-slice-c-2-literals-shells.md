# T-20261205-slice-c-2-literals-shells 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261205-slice-c-2-literals-shells.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261205-slice-c-solver
- 工作分支：orch/T-20261205-slice-c-2-literals-shells；最新提交：593e09bf
- 当前阶段：MERGED（已并入 develop）；返工 2 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 3h44m（Agent 2h46m + 测试 57m28s）；消耗：agy 2.04M · claude 23.32M ($10.99)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-12-05 20:08:50 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-12-06 17:52:11 +09:00 | PENDING | PREPARE | 依赖已进入 develop，交接单就位 |
| 2026-12-06 17:52:13 +09:00 | PREPARE | STEP0_IMPL | 建好 orch/T-20261205-slice-c-2-literals-shells 与独立 worktree，先做第 0 步 |
| 2026-12-06 18:01:49 +09:00 | STEP0_IMPL | STEP0_REVIEW | 第 0 步已提交 c0b7f72f 并推送 |
| 2026-12-06 18:04:34 +09:00 | STEP0_REVIEW | IMPLEMENTING | 第 0 步核对 PASS_WITH_NOTES，补充追加进交接单，直接进编码 |
| 2026-12-06 19:33:38 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 2023cf66 |
| 2026-12-06 19:42:49 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261205-slice-c-2-literals-shells |
| 2026-12-06 20:10:36 +09:00 | ACCEPTING | IMPLEMENTING | 验收要求返工（第 1 轮，→ IMPLEMENTING）：验收线退回 |
| 2026-12-06 20:36:42 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 5c11fcfe |
| 2026-12-06 20:43:46 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261205-slice-c-2-literals-shells |
| 2026-12-06 20:57:25 +09:00 | ACCEPTING | BLOCKED_HUMAN | 复核轮健全性缺陷熔断；决策单 docs/orchestrator/batches/B-20261205-slice-c-solver/decisions/T-20261205-slice-c-2-literals-shells_Q1.md |
| 2026-12-06 20:59:53 +09:00 | BLOCKED_HUMAN | IMPLEMENTING | 决策 Q1：选 A，续跑（→ IMPLEMENTING）；按建议 |
| 2026-12-06 21:21:09 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 231cbe2f |
| 2026-12-06 21:21:28 +09:00 | PREFLIGHT | ACCEPTING | preflight 通过（复用上一轮全量 regress 结果），已推送 orch/T-20261205-slice-c-2-literals-shells |
| 2026-12-06 21:36:54 +09:00 | ACCEPTING | BLOCKED_HUMAN | Agent 上报 NEED_HUMAN（REWORK_LIMIT）；决策单 docs/orchestrator/batches/B-20261205-slice-c-solver/decisions/T-20261205-slice-c-2-literals-shells_Q2.md |
| 2026-12-06 21:38:07 +09:00 | BLOCKED_HUMAN | ACCEPTING | 决策 Q2：选 A，续跑（→ ACCEPTING）；按推荐收尾 |
| 2026-12-06 22:18:19 +09:00 | ACCEPTING | MERGED | 独立验收通过（PASS_WITH_NOTES），已合入本地 develop（4dda8c4b，未推送） |

## 主控实测

- 自检分步耗时：preflight 1m54s · regress 4m21s · regress --catalog 0s；合计 6m16s
- verify：通过 @965441b3（第 1 次，376.4s；regress 47/47）
- 预检分步耗时：preflight 12s · regress --catalog 0s；合计 12s
- preflight：退出码 0；regress 47/47（复用 965441b3）；catalog 一致
- formal：验收：未触及 formal/ 触发路径，跳过
- 验收事实分步耗时：导出待验树 1s · E16x 交叉校验（--full --fast） 39s · regress --catalog 0s · 导出基准树 1s · patch_census 1s · fuzz 29s；合计 1m11s
- patch_census：| 合计 | 78 | 29（+1） | 9 | 262（-2） | 127（-1） | 47 | 12 |
- impact_scan：可比 8143 个，预测外 0 处
- fuzz：种子 464971005，健全性缺陷 0/0
- regress --full --fast：47/47（全量复用 PREFLIGHT 在 965441b3 上的实测；E16x --full --fast 本次实跑通过）

## 任务告知与需留意事项

- 既有语料 E0345-N376～N379 在 G-41 时期写成 expect: E0345 属旧 FlexMask 实现兜底产物、非用户裁定结果；本单按 R02 §1.1 第 4 条与 Q1=A（S-3）已迁至 E0313-N31～N34（删除旧文件），并将 H11_tuple_i64_to_f64/{s2a,s2b,s2c}.jn 纳入 impact-predict。
- impact_scan 检出历史探针 docs/tests/2026-11-27_jrt_slot_family_tags_acceptance_probes/unchk/u15_nullable_slot_float.jn（var o: i64? = null; o = 2.5）与 D349 同根（原 litRangeCheck 漏解包 TypeNullable 致基线零诊断放行并在 jrt 报 illtyped），现由 unwrapLitTarget 统一稳定报 E0313@3:7，已补入 impact-predict expected_new_reject 并经 verify 通过。
- soundness_matrix.ts 中 SH/if/noexp/mix_cont_bad_f 仅校验 expect: reject（未锁死必须为 E0313 而非 E0345），故 M2-4a/M2-4b 撤回变异由 spec_corpus 单分支语料 E0313-N31～N35 精准锁死并变红。
- docs/ledger/compiler.md 已为 D327、D348、D349 追加“已修，待独立验收”轨迹；批次 fuzz_seeds.json 已登记新种子 464971002（未改全局 docs/tests/fuzz_seeds.json 与 docs/design/specs/）。
- 返工单测与语料锁均在 solver.ts 根因处闭环，未改动首轮台账状态（D327/D348/D349 保持“已修，待独立验收”）且未引入额外补丁指标增长（patch_census 与首轮持平）。
- 按权威设计卡 §3.1.4（数值期望下推 lhs）、R03 §1.2 第三类（同 val a: f64 = 1 & 2）及基线零漂移原则，整数字面量移位进浮点去向（含与 2.5 在数组/壳内合流）统一报 E0339，可空浮点位 val a: f64? = 1 << 1 报 E0345，浮点字面量移位量 1 << 2.5 恢复报 E0313（详见任务日志 §8.1 真值表）。
- 本轮结构重构净删 solver.ts 47 行，patch_census 与首轮持平无补丁增长；docs/ledger/compiler.md 中 D327/D348/D349 保持“已修，待独立验收”待复核关闭。
- 新登记 D390（本单引入，经用户 Q2=A 同意留后续单）：移位量是含浮点字面量的 if/match 壳时报 E0345，基线报 E0313；程序仍被拒，不是健全性问题。
- 基线既有台账仍开放：D388（(1 + 1) ?? 2.5 进 f64 放行、jrt illtyped）与 D389（(1 << x, 2).p0 误报 E0348），建议随切片 C 后续单处理。
- D327、D348、D349 已追加“已验收（根本）”，总览状态改为“已验收”；docs/plan/todo.md 里没有本单单独的待办行，批次行等 C-3/C-4 完成再勾。
- 两处补丁性质的修法留档：算术不提升可空守卫（已有语料锁 E0345-N432），以及浮点移位量按语法形状判断（D390），C-3/C-4 改写求解器时应顺带收口。
- 门禁覆盖面：回归、solver_diff、差分和 fuzz 都没有“移位 × 浮点”和“?? 左侧字面量算术 × 浮点”这两种写法，建议在 E32 转换网格或 fuzz 算子里补上。

## 流程摩擦

- 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单 §2 第 3 条写“不修改 docs/design/specs/”，但回测清单 regression_catalog.md 也放在 docs/design/specs/tests/ 下，按惯例新增语料后要更新 E16 行；交接单没说这个目录是否算在禁改范围内。已在 step0_notes 第 5 条按条文本意裁断：禁改指规范卷正文，可以只更新 E16 计数行。
