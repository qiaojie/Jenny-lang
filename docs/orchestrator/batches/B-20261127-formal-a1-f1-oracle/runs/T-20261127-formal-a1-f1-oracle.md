# T-20261127-formal-a1-f1-oracle 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261127-formal-a1-f1-oracle.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261127-formal-a1-f1-oracle
- 工作分支：orch/T-20261127-formal-a1-f1-oracle；最新提交：8d7438b5
- 当前阶段：MERGED（已并入 develop）；返工 0 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 1h44m（Agent 1h20m + 测试 24m15s）；消耗：agy 1.14M · claude 10.87M ($6.12)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-11-28 00:48:13 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-11-28 00:48:16 +09:00 | PENDING | PREPARE | 依赖已进入 develop，交接单就位 |
| 2026-11-28 00:48:17 +09:00 | PREPARE | STEP0_IMPL | 建好 orch/T-20261127-formal-a1-f1-oracle 与独立 worktree，先做第 0 步 |
| 2026-11-28 01:03:51 +09:00 | STEP0_IMPL | STEP0_REVIEW | 第 0 步已提交 3749b5a1 并推送 |
| 2026-11-28 01:08:36 +09:00 | STEP0_REVIEW | BLOCKED_HUMAN | Agent 上报 NEED_HUMAN（SPEC_RULING）；决策单 docs/orchestrator/batches/B-20261127-formal-a1-f1-oracle/decisions/T-20261127-formal-a1-f1-oracle_Q1.md |
| 2026-11-28 01:11:39 +09:00 | BLOCKED_HUMAN | IMPLEMENTING | 决策 Q1：选 A，续跑（→ IMPLEMENTING） |
| 2026-11-28 02:01:45 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 ecacd494 |
| 2026-11-28 02:09:33 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261127-formal-a1-f1-oracle |
| 2026-11-28 02:36:32 +09:00 | ACCEPTING | MERGED | 独立验收通过（PASS_WITH_NOTES），已合入本地 develop（d8009618，未推送） |

## 主控实测

- preflight：退出码 0；regress 42/42；catalog 一致
- regress --full --with-cli：42/42
- patch_census：| 合计 | 54 | 22 | 7 | 285 | 112 | 38 | 9 |
- impact_scan：可比 5995 个，预测外 0 处

## 任务告知与需留意事项

- 新登记官方台账 G-45（docs/ledger/spec_gap_ledger.md），记录用户裁定 Q1=A 后 next/00 §1.7.1 L175 与 L186 两处待后续规范同步单清理的历史措辞残留。
- 新建形式化台账 docs/ledger/formal.md 并登记 FM01（formal_lags，10 格 {handle, handle(own), handle(own)?, borrow, borrow(mut)} × {dyn P, fn}，observed=["E0203"]）；按核对补充项 8，Lean 维持对齐现行书面 next/00 §1.7.1（E0304），待 D126 ① 规范回填并 spec-sync 后同批改 Lean 并删掉豁免。
- matrixCases 已按核对补充项 2 与 7 双侧锁定 source/inst 非对称（arena ViewS 报 E0327 vs AliasArena1<ViewS> 报 E0305）及 <ctor> ((dyn P)?) 合法双码级联（["E0203","E0302"] / ["E0302","E0327"]），严格使用排序去重精确集合相等比对。
- formal/tools/audit_axioms.lean 已一次性覆盖 formal/JennyCore/*.lean 全部 185 条公开定理（formal/README.md §3 既有 28 条核心定理声明全部未改 + A1 新增 5 条分极性定理），可供后续切片 A2 X4 直接复用。
- 因本单修改 compiler/tools/regress.ts 接入 E42，已按实施 SOP §5 在提交态导出副本补跑 regress --full --with-cli（42/42 + E16x 2545×6 差异 0）；未触及 compiler/src/ 故按交接单免跑新种子 fuzz。
- FM01 卡片正文写“8 格”，formal_diff.gaps.json 实际挂了 10 格（多出 handle(own)? × dyn/fn），验收线已在状态轨迹末尾补记；D126 ① 回填规范时须按 10 格清零。
- Lean 导出的 matrixExpectedDiags 用手写的形状表 dynOptCascade 补出 12 格 <ctor> ((dyn P)?) 的级联第二码，这部分反映的是编译器现有行为，定理不覆盖；以后编译器调整级联去重导致 E42 变红时，应先对照规范再定改哪一边。
- FC-9 的 observed 漂移冻结只作用于 matrixCases，谓词侧豁免没有冻结；目前谓词豁免为 0，建议在 A2 补齐。
- E42 是纯 Node 门禁，不检查 Predicates.lean 与冻结向量是否同步（归 A2 formal_check）；A2 落地前，改 Lean 的单子须手动跑 --dump-f1-vectors 再 diff。
- 健全性定理的 SatBound 对 trivialCopy/arenaStorable/boxableArena 多要求 treeOnly=false（依据 next/05 §5.3 E0335），所以定理只对良构代入成立，源码注释已写明。
- E42 冷启动单跑 formal_diff 墙钟 2.0 秒，经 regress --only E42 冷启动 3.8 秒，超过交接单 <1.5s 的预期值（实施方报的 1.4 秒是热缓存数字）；不阻塞。
- G-45（next/00 §1.7.1 第 175、186 行措辞）仍待后续规范同步单处理；本单没有新登记缺陷。

## 流程摩擦

- 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单 §2 把 arena ViewS 的分诊交给实施方，在“Predicates 对齐、编译器差异登记、NEED_HUMAN”三者中任选一个；但 MEMORY.md §2 第 31 行同时写了“专卷 > 总纲卷”和“规范之间矛盾登记后请用户裁定”，没说哪条优先，next/00 算不算“总纲卷”也没有定义，于是实施方自己按优先级择一。验收线按 AGENTS.md 铁律 1 从严，改发 NEED_HUMAN。
