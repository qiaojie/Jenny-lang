# T-20261128-s2-4-1-gc-gate-static 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261128-s2-4-1-gc-gate-static.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261128-s2-4-1-gc-gate-static
- 工作分支：orch/T-20261128-s2-4-1-gc-gate-static；最新提交：531d8fe8
- 当前阶段：MERGED（已并入 develop）；返工 2 次；预检重试 0 次；第 0 步退回 1 次
- 耗时拆解：总 2h48m（Agent 2h16m + 测试 31m35s）；消耗：agy 3.11M · claude 38.93M ($15.38)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-11-28 15:21:16 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-11-28 15:21:18 +09:00 | PENDING | PREPARE | 依赖已进入 origin/develop，交接单就位 |
| 2026-11-28 15:21:19 +09:00 | PREPARE | STEP0_IMPL | 建好 orch/T-20261128-s2-4-1-gc-gate-static 与独立 worktree，先做第 0 步 |
| 2026-11-28 15:40:59 +09:00 | STEP0_IMPL | BLOCKED_HUMAN | Agent 上报 NEED_HUMAN（SPEC_RULING）；决策单 docs/orchestrator/batches/B-20261128-s2-4-1-gc-gate-static/decisions/T-20261128-s2-4-1-gc-gate-static_Q1.md |
| 2026-11-28 15:48:13 +09:00 | BLOCKED_HUMAN | STEP0_IMPL | 决策 Q1：选 A，续跑（→ STEP0_IMPL）；gc 与现行 handle 严格对齐 |
| 2026-11-28 15:49:34 +09:00 | STEP0_IMPL | STEP0_REVIEW | 第 0 步已提交 8e38880f 并推送 |
| 2026-11-28 15:53:50 +09:00 | STEP0_REVIEW | STEP0_IMPL | 第 0 步核对 MINOR_FIX，退回重写（第 1 次） |
| 2026-11-28 15:59:06 +09:00 | STEP0_IMPL | STEP0_REVIEW | 第 0 步已提交 a6d91b5c 并推送 |
| 2026-11-28 16:00:01 +09:00 | STEP0_REVIEW | IMPLEMENTING | 第 0 步核对 PASS_WITH_NOTES，补充追加进交接单，直接进编码 |
| 2026-11-28 17:06:09 +09:00 | IMPLEMENTING | BLOCKED_HUMAN | Agent 上报 NEED_HUMAN（UNEXPECTED_IMPACT）；决策单 docs/orchestrator/batches/B-20261128-s2-4-1-gc-gate-static/decisions/T-20261128-s2-4-1-gc-gate-static_Q2.md |
| 2026-11-28 17:08:40 +09:00 | BLOCKED_HUMAN | IMPLEMENTING | 决策 Q2：选 A，续跑（→ IMPLEMENTING）；确认两处 E0211 符合规范 |
| 2026-11-28 17:12:50 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 f3e1e722 |
| 2026-11-28 17:17:07 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261128-s2-4-1-gc-gate-static |
| 2026-11-28 17:42:42 +09:00 | ACCEPTING | IMPLEMENTING | 验收要求返工（第 1 轮）：验收线退回 |
| 2026-11-28 17:50:43 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 16aeed0b |
| 2026-11-28 17:54:00 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261128-s2-4-1-gc-gate-static |
| 2026-11-28 18:03:06 +09:00 | ACCEPTING | BLOCKED_HUMAN | 返工熔断（验收线回执没有给出可否自动续返工的判断（rework_assessment））；决策单 docs/orchestrator/batches/B-20261128-s2-4-1-gc-gate-static/decisions/T-20261128-s2-4-1-gc-gate-static_Q3.md |
| 2026-11-28 18:12:55 +09:00 | BLOCKED_HUMAN | IMPLEMENTING | 决策 Q3：选 A，续跑（→ IMPLEMENTING）；确认 l10_generic_alias_inst.jn为并行单新合入探针，且 handle_tree_only 去除与 E0305 叠报的冗余 E0335 符合预期；请仅将其补入 impact-predict 的    expected_other_change 并在任务日志补记该行去叠报说明后重过 preflight 进入复核 |
| 2026-11-28 18:15:38 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 65129a44 |
| 2026-11-28 18:19:05 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261128-s2-4-1-gc-gate-static |
| 2026-11-28 18:30:02 +09:00 | ACCEPTING | READY_TO_MERGE | 独立验收通过（PASS_WITH_NOTES），终态已推送 orch/T-20261128-s2-4-1-gc-gate-static |
| 2026-11-28 18:31:32 +09:00 | READY_TO_MERGE | MERGED | status 核对已合入 origin/develop，已自动清理 worktree 与锁 |

## 主控实测

- preflight：退出码 0；regress 42/42；catalog 一致
- formal：验收：未触及 formal/ 触发路径，跳过
- regress --full --with-cli：42/42
- patch_census：| 合计 | 54 | 22 | 7 | 282（-1） | 113 | 39（+1） | 9 |
- impact_scan：可比 6136 个，预测外 0 处
- fuzz：种子 420293003，健全性缺陷 0/0

## 任务告知与需留意事项

- 业务裁定补记（用户决策 Q1 / D301 选 A）：E0335 在 gc 宿主上的检查粒度与现行 handle 严格对齐，具体非泛型类型标注位统一留待 D301 收口。
- 业务裁定补记（用户决策 Q2 选 A）：确认 S2.4-0 两份仅解析探针（01_gc_weak_dom_node.jn、03_a16_dom_node.jn）第 12 行 parent.children.push(child) 报 E0211 符合 core/02 §2.1，已在 impact-predict 移至 expected_other_change（不改历史探针与编译器行为）。
- 连带根本修复同源小漏洞（SOP §4.3）：new handle own p（p: heap T）遗漏 E0515 已随 Q11 在同入口一并根本修复并提示改写 own *p。
- 形式化差距表 formal_diff.gaps.json 净减 4 条 compiler_lags（S2.4 2 条 + D126 2 条），E42 保持 predicate 120/120, matrix 198/198 (compiler_lags=16, formal_lags=10)，未改任何向量。
- 新登记临时措施 T15（docs/ledger/compiler.md）：gen.ts 复用 Unsupported 通道拦截运行期 gc 用法（覆盖 dependencyInputs，豁免 TypeQueryExpr），exec_tests #108 锁死，计划随 S2.4-3 退役。
- next/08 E0213 判定列口径漏写 TreeOnly 提醒：本单严格以 next/03 §11 第 2 条（MayContainStrongGc ∨ TreeOnly）为准实现。
- Q4 维 ④ 语料替换说明：局部声明 trait Eq 触发 E0317（内建 trait 禁止重定义），按第 0 步核对补充改落合法成对同构探针 E0515-P44（本地 struct Item vs 跨包 a.Item）。
- 既有占位语料与 type_identity_tests.ts T4-M4 已将占位 gc 迁至 shared 并更新头注释。
- 合并带入的基准交接单勘误要求：gc 宿主在具体类型位置（如 struct 字段 gc Cache）本单不报 E0335；如果写了锁现状的零诊断正例，语料头要注明“随 D301 收口单改为 E0335”，任务日志“需留意事项”也要列出。正式验收时需核对本单语料与日志是否满足这条。
- 基准把 docs/ledger/compiler.md 里的 D301 更新为“已裁定 A，收口单排在 S2.4-1 合入后”，与本单 T15/D297/D126 条目不冲突，无撞号。
- 连带根本修复补登与补锁（R1 / D315）：ownership_checker.ts 返回值检查对 deref 改走 copyPlace 同步修掉基线 heap 误拒与 [UAF]，已补 E0211-P17/N94 锁死并将 D315 推进至待验收。
- 连带根本修复补登与补锁（R2 选 a / D316）：保留 compat.ts typeSame 对 handle(own)/arena(mut)/borrow(mut) 的嵌套区分，已按一分支一文件补 E0345-N411～N415 锁死并将 D316 推进至待验收。
- 连带根本修复补登与补锁（R3 / Q11 arena 头）：确认 checkNewRefOwnPayloadBoxable 同步修正基线 new arena(a) own p 放行，已补 E0515-N71 锁死。
- 上游 merge 带入的 MEMORY.md §1 刚好 8.0 KB 导致 docs_audit 体积项提示（本单未改动 MEMORY.md，核心文档失效链接 0/168）。
- 基准的 T-20261128-next00-matrix-sync 也新建了 E0305-N40，与本单用例撞号；本单 gc(weak) 泛型别名用例已顺延为 E0305-N41，本单文档中没有引用旧编号。
- 合并后实测：规范语料 2692 条，run 2670/2670、gap 18、known 4；E42 compiler_lags=16、formal_lags=0（本单删去 4 条 compiler_lags，基准把 FM01 清零，两者叠加）；已写进回测清单 E16 / E42。
- 业务裁定补记（用户决策 Q3 选 A）：并行单 next00-matrix-sync 新探针 l10_generic_alias_inst.jn 落入 otherChange 是因 post_inst.ts handle_tree_only 跳过 TypeDyn/TypeFn 去除与 E0305 叠报的冗余 E0335（拒绝结论不变），已补入 impact-predict 的 expected_other_change 并在日志补记。
- 连带根本修复补登与补锁（返工 1 R1～R3）：D315（E0211-P17/N94）、D316 选 a（E0345-N411～N415）与 Q11 arena 头（E0515-N71）均已锁死并推进 D315/D316 台账至待验收。
- 合并基准时本单语料 E0305-N40 与基准同号用例撞号，本单用例已顺延为 E0305-N41。
- 本单顺带修好的两处基线问题随本单关闭：D315（heap 上 return *p 读出口径，基线在 own p: heap U 上放行，运行期 UAF）和 D316（嵌套位置的 handle(own) / borrow(mut) / arena(mut) 与不带参数的版本被当成同一类型），均已验收。
- post_inst 的 handle_tree_only 对 dyn / fn 内层不再叠报 E0335，只保留 E0305，已按用户决策 Q3 确认。
- T15 运行期失败关闭仍在用，等 S2.4-3 的 gc 托管堆运行时落地后退役；本单正例一律 exec: skip。
- D317（(*p).m(...) 同名冲突提示的覆盖面）仍开放，留在 Minor 清债池；next/08 的 E0213 判定列漏写 TreeOnly，仍待规范清债。
- 具体非泛型类型位的 gc 宿主 E0335 按用户裁定 A，与 handle 一起留给 D301 收口单。

## 流程摩擦

- 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单“需要停下来问”写着“impact_scan 门禁一遍出现任何变化”就停单，而本单的目标正是放开 gc 门禁，默认模式下用到 gc 的文件诊断必然改变（交接单 §4 第 6 条本身也要求逐个预测这些变化），两条要求互相矛盾；本轮按更具体的 §4 第 6 条裁断为“出现预测之外的变化才停单”，并写进 step0_notes。建议交接单模板对放开门禁类任务改用这一措辞。
- 【流程摩擦·claude-acceptance·独立验收与对齐基准】主控提示要求解冲突后“运行相关 *-check”，但没给入口：compiler/package.json 只有 typecheck 脚本，根目录也没有 package.json；最后从 spec_change_sop.md 查到要用 node src/jenny.ts <name>-check 在 compiler/ 下运行，才跑成 grammar/diag/attr/builtin 四项检查。
- 【流程摩擦·claude-acceptance·独立验收与对齐基准】impact_scan 的预测对照规则有缺口：实施方的 impact-predict 是在合并基准之前写的，主控却在合并最新基准之后才跑 impact_scan。基准里并行单新增的探针 l10_generic_alias_inst.jn 受本单改动影响，实施方事先不可能列进预测；现行规则也没有“合并后对基准新增文件重新预测”的口径，只能整轮退回，再走一次用户决策（Q3）补登。
