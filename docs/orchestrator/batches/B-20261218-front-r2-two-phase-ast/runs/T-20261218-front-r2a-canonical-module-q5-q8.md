# T-20261218-front-r2a-canonical-module-q5-q8 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261218-front-r2a-canonical-module-q5-q8.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261218-front-r2-two-phase-ast
- 工作分支：orch/T-20261218-front-r2a-canonical-module-q5-q8；最新提交：c7e56312
- 当前阶段：MERGED（已并入 develop）；返工 5 次；预检重试 0 次；第 0 步退回 1 次
- 耗时拆解：总 19h18m（Agent 14h18m + 测试 4h59m）；消耗：agy 9.21M · claude 33.11M ($48.00)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-12-18 12:14:43 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-12-18 12:14:45 +09:00 | PENDING | PREPARE | 依赖已进入 develop，交接单就位 |
| 2026-12-18 12:14:49 +09:00 | PREPARE | STEP0_IMPL | 建好 orch/T-20261218-front-r2a-canonical-module-q5-q8 与独立 worktree，先做第 0 步 |
| 2026-12-18 12:28:30 +09:00 | STEP0_IMPL | STEP0_REVIEW | 第 0 步已提交 c49bc1b9 并推送 |
| 2026-12-18 12:32:20 +09:00 | STEP0_REVIEW | BLOCKED_HUMAN | Agent 上报 NEED_HUMAN（SPEC_RULING）；决策单 docs/orchestrator/batches/B-20261218-front-r2-two-phase-ast/decisions/T-20261218-front-r2a-canonical-module-q5-q8_Q1.md |
| 2026-12-18 12:33:53 +09:00 | BLOCKED_HUMAN | IMPLEMENTING | 决策 Q1：选 A，续跑（→ IMPLEMENTING）；按推荐 |
| 2026-12-18 14:12:26 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 50febfb3 |
| 2026-12-18 14:23:17 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261218-front-r2a-canonical-module-q5-q8 |
| 2026-12-18 15:44:29 +09:00 | ACCEPTING | IMPLEMENTING | 验收要求返工（第 1 轮，→ IMPLEMENTING）：验收线退回 |
| 2026-12-18 17:06:51 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 7604e88a |
| 2026-12-18 17:17:43 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261218-front-r2a-canonical-module-q5-q8 |
| 2026-12-18 18:15:16 +09:00 | ACCEPTING | BLOCKED_HUMAN | Agent 上报 NEED_HUMAN（SOUNDNESS_REDLINE）；决策单 docs/orchestrator/batches/B-20261218-front-r2-two-phase-ast/decisions/T-20261218-front-r2a-canonical-module-q5-q8_Q2.md |
| 2026-12-18 18:16:58 +09:00 | BLOCKED_HUMAN | STEP0_IMPL | 决策 Q2：选 A，续跑（→ STEP0_IMPL）；按推荐修复 |
| 2026-12-18 18:23:10 +09:00 | STEP0_IMPL | STEP0_REVIEW | 第 0 步已提交 8160e69e 并推送 |
| 2026-12-18 18:35:02 +09:00 | STEP0_REVIEW | STEP0_IMPL | 第 0 步核对 MINOR_FIX，退回重写（第 1 次） |
| 2026-12-18 18:46:00 +09:00 | STEP0_IMPL | STEP0_REVIEW | 第 0 步已提交 0b5dcb4e 并推送 |
| 2026-12-18 18:50:01 +09:00 | STEP0_REVIEW | IMPLEMENTING | 第 0 步核对 PASS_WITH_NOTES，补充追加进交接单，直接进编码 |
| 2026-12-18 20:37:37 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 b0e1f85b |
| 2026-12-18 20:49:12 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261218-front-r2a-canonical-module-q5-q8 |
| 2026-12-18 21:44:02 +09:00 | ACCEPTING | BLOCKED_HUMAN | Agent 上报 NEED_HUMAN（SOUNDNESS_REDLINE）；决策单 docs/orchestrator/batches/B-20261218-front-r2-two-phase-ast/decisions/T-20261218-front-r2a-canonical-module-q5-q8_Q3.md |
| 2026-12-18 21:45:23 +09:00 | BLOCKED_HUMAN | STEP0_IMPL | 决策 Q3：选 A，续跑（→ STEP0_IMPL）；按推荐 |
| 2026-12-18 21:56:15 +09:00 | STEP0_IMPL | STEP0_REVIEW | 第 0 步已提交 a373acc9 并推送 |
| 2026-12-18 22:26:15 +09:00 | STEP0_REVIEW | IMPLEMENTING | 第 0 步核对 PASS_WITH_NOTES，补充追加进交接单，直接进编码 |
| 2026-12-19 01:22:57 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 3b131e62 |
| 2026-12-19 01:34:53 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261218-front-r2a-canonical-module-q5-q8 |
| 2026-12-19 02:28:37 +09:00 | ACCEPTING | BLOCKED_HUMAN | Agent 上报 NEED_HUMAN（SOUNDNESS_REDLINE）；决策单 docs/orchestrator/batches/B-20261218-front-r2-two-phase-ast/decisions/T-20261218-front-r2a-canonical-module-q5-q8_Q4.md |
| 2026-12-19 02:35:17 +09:00 | BLOCKED_HUMAN | IMPLEMENTING | 决策 Q4：选 A，续跑（→ IMPLEMENTING）；按推荐 |
| 2026-12-19 03:46:51 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 3e13a4e7 |
| 2026-12-19 03:58:33 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261218-front-r2a-canonical-module-q5-q8 |
| 2026-12-19 05:06:42 +09:00 | ACCEPTING | BLOCKED_HUMAN | Agent 上报 NEED_HUMAN（SOUNDNESS_REDLINE）；决策单 docs/orchestrator/batches/B-20261218-front-r2-two-phase-ast/decisions/T-20261218-front-r2a-canonical-module-q5-q8_Q5.md |
| 2026-12-19 12:03:57 +09:00 | BLOCKED_HUMAN | STEP0_IMPL | 决策 Q5：选 A，续跑（→ STEP0_IMPL）；@operator("==") 与 impl Eq 同等纳入 Q8 E0115（含 .jn 私有类型的目标同样豁免），规范同步补写。做减法：只删除 == 与派生 Eq 的按调用方包过滤及包参数；普通方法派发的 Q3=A 过滤（私有固有方法跨包不算提供者）必须保留。另须在本单内修复一处本单引入的回退：依赖包有 pub struct W<T>，.jn 写 impl Eq for W<K>（K 为 .jn 私有类型），下游比较 W<i64> 时 develop 报 E0339，现在零诊断且 C99 编译失败；对外视图须保留“该类型已有显式 Eq”的信息（R03 IT-8），并加进常驻回归。提供者多处推算的结构债不在本单扩改，留给手动单 T-20261219-front-r2a-post-provider-debt-design。 |
| 2026-12-19 12:10:28 +09:00 | STEP0_IMPL | STEP0_REVIEW | 第 0 步已提交 d134d742 并推送 |
| 2026-12-19 12:17:26 +09:00 | STEP0_REVIEW | IMPLEMENTING | 第 0 步核对 PASS_WITH_NOTES，补充追加进交接单，直接进编码 |
| 2026-12-19 13:48:16 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 825b4c12 |
| 2026-12-19 14:01:14 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261218-front-r2a-canonical-module-q5-q8 |
| 2026-12-19 15:00:19 +09:00 | ACCEPTING | BLOCKED_HUMAN | Agent 上报 NEED_HUMAN（REWORK_LIMIT）；决策单 docs/orchestrator/batches/B-20261218-front-r2-two-phase-ast/decisions/T-20261218-front-r2a-canonical-module-q5-q8_Q6.md |
| 2026-12-19 15:56:34 +09:00 | BLOCKED_HUMAN | ACCEPTING | 决策 Q6：选 B，续跑（→ ACCEPTING）；同意按 B 直接收尾：R2a 零健全性缺陷且 819 格全绿，将两处公开 trait 默认 == / 仅 trait 实参私有边角正式登记台账，连同 D528/D529/G-66 统一交由紧随其后的手动单 T-20261219-front-r2a-post-provider-debt-design 从结构上根治 |
| 2026-12-19 16:07:28 +09:00 | ACCEPTING | MERGED | 独立验收通过（PASS_WITH_NOTES），已合入本地 develop（f36517c8，未推送） |

## 主控实测

- 自检分步耗时：preflight 6m40s · regress 12m21s · regress --catalog 0s；合计 19m1s
- verify：通过 @1b11f0ee（第 1 次，1141.3s；regress 52/52）
- 预检分步耗时：preflight 18s · regress 12m30s · regress --catalog 0s；合计 12m48s
- preflight：退出码 0；regress 52/52；catalog 一致
- formal：验收：未触及 formal/ 触发路径，跳过
- 验收事实分步耗时：导出待验树 2s · E16x 交叉校验（--full） 5m2s · regress --catalog 0s · 导出基准树 1s · patch_census 1s · fuzz 1m · fuzz --gc-fault 24s；合计 6m30s
- patch_census：| 合计 | 108 | 45 | 7 | 213 | 173 | 40（+1） | 13 |
- impact_scan：可比 7310 个，预测外 0 处
- fuzz：种子 375481010，健全性缺陷 0/0
- fuzz_gc_fault：种子 375481011，健全性缺陷 0/0
- regress --full：52/52（全量复用 PREFLIGHT 在 f35e3af5 上的实测；E16x --full 本次实跑通过）

## 任务告知与需留意事项

- 触及敏感入口 compiler/src/check_file.ts（E16X_FULL_TRIGGERS），已实跑 spec_corpus --cross-check（3663×5 遍 + 16 条 CLI 抽检差异 0），提醒独立验收按 SOP 复核。
- 顺手根治 3 处同源小问题：drop_eff.ts 跳过 InlineBuf 常量容量实参 N 消除 E0515-P50.jn 的 E0204-dropeff 能力跳过；CanonicalModule 正确继承 .jni pub 修饰符与合并函数声明后，既有 E0108 漏报（h05_inv_pub）与 E0801 漏报（H07_jn_spec_paired_callee）现被正常检出。
- docs/ledger/compiler.md 中 D513 与 D515 已更新为“待验收”并追加根本解决轨迹，待独立验收确认关闭。
- docs/tests/ 下历史探针因 Q8、R09、H07 真实 E0801、h05 真实 E0108 及配对单遍去重产生 4 处新增拒绝、5 处新增接受与 63 处其他诊断变化，均已录入任务日志 impact-predict（预测外 0），未改动历史探针文件。
- develop 随本次合并带入 D512、D516 对 jrt、双后端与 sema 的修复（compiler/src、compiler/runtime 共 12 个文件）。两侧除台账外没有改到同一文件，双方关键套件合并后全过，但全量回归仍须在 aa06553d5 上重测，实施方在 7b8ea0fc0 上的 52/52 不能沿用。
- 用户决策 Q1=A 的口径（内建与外部类型纳入 E0115、含 .jn 私有类型的 impl 豁免、E0104 补到 drop 与 trait impl 方法）在合并后仍由 canonical_module_tests 第 6 项锁住并通过；规范文字与留出探针的核对留到正式验收。
- D514 索引行状态为“已验收”，末列仍写着“自检通过，待独立验收”；合并前两侧都是这样，本次未改，留台账整理时处理。
- 按 R05 §1 与决策 Q1=A 删除无规范依据的 X5 固有方法豁免后，77 格历史验收探针中 C09a 实测从 E0317 变为 E0104,E0317（其余 76 格全符合），全量 regress 52/52 零影响。
- 敏感入口 check_file.ts 在提交态 1684a5022 已实跑 spec_corpus --cross-check（3663 条 × 5 遍 + 16 条 CLI 抽检，差异 0）。
- 历史 .jnp 探针全量重放全部 0 不符：D494 258/258、D495 141/141（含原始 V8/V9/V11/V12 与 R15/R18/S1a/S1b/S2a/S2b）、D496 129/129。
- docs/ledger/compiler.md 中 D513/D515 已按只追加规则补记返工根本解决与 V8/V11 轨迹更正，保持“待验收”待独立验收复核关闭。
- 新登记基线既有台账 D525：实测 develop 与当前分支在跨模块 @verify 调用配对依赖 pub fn 时均 check 零诊断但 jenny verify 报 FV_UNSUPPORTED_CONSTRUCT，已领号建档并更正设计卡 §12.3.2 #6 与 FC-R2-3。
- 随架构不变量 A 顺手根治基线既有台账 D524（K04/N03 均报 E0339 并锁入回归，已追加“已修，待独立验收”待验收线复核关闭），并按 SOP §4.3 与核对答复连带根治基线既有 CTFE [P.C]u8 私有常量泄漏（4 反例含缓存次序 + 6 正例双端通过，同时使 unameOfKey 对已有唯一名形式幂等）。
- 本单 165 格只读验收探针重放结果为 164/165 匹配，唯一预期差异为核对答复 #2 批准双入口并报 E0115,E0511 的 J42（未改 cases.jnp）；除 J42 外 0 不符，D494(258)/D495(141)/D496(129) 均 0 不符，9/9 撤回变异击杀。
- 自检 verify 捕获并根治两项问题：以 PackageScope.hasPrivateMember 只读布尔谓词消除不变量 A 导致的 E0504-N3 叠报 E0347，以纯词法路径规范化消除 const_eval.ts 的 node:path 依赖以过 E43 守卫，最终 0c9b09e0 全绿入账。
- 新登记规范缺口台账 G-66（跨包 pkg 固有方法是否算 trait impl 提供者，待用户裁定，不阻塞本单）；本单按核对补充 #3 维持跨包 pkg 算提供者现状并在 R03 §1.5 IT-4 仅写明模块私有固有方法，已锁 3 条常驻回归。
- 顺手根治基线既有台账 D350（跨包同名 trait 方法与契约分派错位），h02/h02b 与 X01～X05 已锁入常驻双端回归，D350 已更新为待验收并追加“已修，待独立验收”轨迹（关闭与严重等级留待独立验收与用户定）。
- 200 格验收探针中同包 R04 随 Q3=A 回到与基线一致的通过（相对未改动的只读冻标 E0511 为核对答复 #1 批准的预期差异 1 格，跨包 R04_xpkg 已锁死 E0511），S02 双端实测均返回 5，待验收期由验收线同步 cases.jnp。
- R03 §1.5 IT-4 已按 Q3=A 仅增补模块私有固有方法跨包不充当提供者与按已解析 impl 派发一句明文；D521/D522/D523/D525 与 R2b/R2c 过渡清理按原边界留待后续单。
- D350 残留跨包私有 @operator("==") 已彻底根治并补充台账轨迹，T47、T15 及同程序内外并存均双端通过并锁入常驻回归，待独立验收复核关闭。
- 构建 (E, S, M) 全量包组合覆盖矩阵时顺手根治 (B, A, A) 下 C99 泛型约束调用覆写查找缺陷：mono.ts#enqueueForTraitHit 将合法固有覆盖写入 coveredTraitMethods 供 c99/emit_call.ts 直查，避免回退调用方 callerModKey。
- 规范缺口 G-66（跨包 pkg 固有方法是否算提供者）仍待用户裁定、不阻塞本单；D521/D522/D523/D525/D526/D527 等基线既有台账及 R2b/R2c 过渡清理按原边界留待后续单。
- 只读 cases.jnp 中 20 格旧冻标（T15/T47/U01-U04/U08/U29/U31-U36/U45/U48/U50/U51 实测纯 E0115，U44/U46 实测 E0115,E0339）已按 Q5=A 转拒，待验收线验收时同步冻标；其余 271 格（含 H3 7 格 U06/U07/U38/U41/U42/U43/U47 双端通过）、跨包 5 格与 D494/D495/D496 全部 0 不符
- 按核对补充 #7 在 develop 基线导出副本实测 impl Debug for W<K> 跨包报 E0515（rc=1），确认与 impl Eq for W<K> 同属本单剥离 .jn 私有 impl 引入的同类回退，已同源通过 externalView.hiddenExplicitDebugDeclKeys + decl_index.ts 一并根治并锁入 canonical_module_tests #34 ⑥
- 全仓 5 目录（library/compiler/docs/benchmarks/formal，1605 对配对文件）仅 E0801-N14 与 E0801-P4 在 .jn 单侧写 @operator("==") 且均为私有类型豁免，主控 impact_scan 预测外变更 0；台账 D350/D513/D515/D524 已追加返工 5 轨迹，关闭留待独立验收
- 提供者多处推算结构债按决策 Q5 说明未在本单扩改，留给手动单 T-20261219-front-r2a-post-provider-debt-design
- D530（本单引入，按 Q6=B 放行）：公开 trait 默认体带 ==、.jn 写 impl Df for W<K> {}（K 私有）时，下游比较 W<i64> 零诊断，基线报 E0339 或 E0515。放行后双端按逐字段比较执行，未见错误结果。
- D531（按 Q6=B 放行）：对外类型只有 trait 实参私有时，== 只写在 .jn 不报 E0115。V35 把有 IO 的 == 用在循环 invariant 里，基线报 E0801，现在零诊断，这一格是本单引入；V36 下游比较两个相同的值得到假，V12 零诊断，这两格与基线相同。
- D531 涉及规范文字冲突：R05 §1 写“目标类型或 Trait 实参”含私有类型即豁免，与 R03 §1.2 的唯一 == 提供者要求不一致，须在手动单里一并改正。
- 手动单 T-20261219-front-r2a-post-provider-debt-design 的交接文件只写了 D521～D527 和 G-66，没有 D528～D531。验收线无权修改该文件，已在 docs/plan/todo.md 新增一行待办。
- D530、D531 的修法只在临时副本试过：专项套件 34/34、相关 57 格不符 0，没有跑全量回归。
- 用户所说的 819 格全绿不含上一轮新增的 37 格 V 组探针；其中 10 格当时不符，本轮已改标为 D530（6 格）和 D531（4 格）。
- 撤回变异 N1（对外类型只认本模块蓝图）下专项套件仍全绿，属漏测；探针 V15 能抓到，建议随手动单纳入常驻回归。
- D495 探针 K04、V8、V11 的期望已由“已登记”改为真实结果，以后退化会直接变红。
- 仍开放且不阻塞本单：D521～D523、D525～D529、G-66。formal_check 未跑（未触及触发路径）。

## 流程摩擦

- 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单 §2.1 写 Q8 时只说“实现对外可见 Trait 的 impl Trait for T”，没有带上总计划和 R0 日志里“对 .jni 中声明的对外可见类型”这一限定，导致设计卡把范围扩大到内建和外部类型；已转 NEED_HUMAN 裁定。
- 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】提示词允许在 /tmp 自建目录跑探针并要求用完删除，但一条含批量删除的探针命令被权限模式拒绝；改为只新增子目录后重跑成功，最后单独删除了该临时目录。
- 【流程摩擦·claude-acceptance·独立验收与对齐基准】上轮验收线给 T15、T47 定期望时没有核对 R03 §1.2 的桥接条文，也没有测“泛型函数在另一个包”这一维，返工 4 因此多走了一轮。
