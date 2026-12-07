# T-20261207-c99-2b-domains-modules 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261207-c99-2b-domains-modules.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261207-c99-2b-domains-modules
- 工作分支：orch/T-20261207-c99-2b-domains-modules；最新提交：21eeb84e
- 当前阶段：MERGED（已并入 develop）；返工 4 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 6h25m（Agent 5h9m + 测试 1h15m）；消耗：agy 4.87M · claude 56.88M ($24.79)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-12-07 17:52:14 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-12-07 17:52:15 +09:00 | PENDING | PREPARE | 依赖已进入 develop，交接单就位 |
| 2026-12-07 17:52:17 +09:00 | PREPARE | STEP0_IMPL | 建好 orch/T-20261207-c99-2b-domains-modules 与独立 worktree，先做第 0 步 |
| 2026-12-07 18:05:24 +09:00 | STEP0_IMPL | STEP0_REVIEW | 第 0 步已提交 56d3abc3 并推送 |
| 2026-12-07 18:15:50 +09:00 | STEP0_REVIEW | IMPLEMENTING | 第 0 步核对 PASS_WITH_NOTES，补充追加进交接单，直接进编码 |
| 2026-12-07 20:01:42 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 ab14925f |
| 2026-12-07 20:02:00 +09:00 | PREFLIGHT | IMPLEMENTING | 预检失败，带日志回实施（重试 1/2） |
| 2026-12-07 20:04:30 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 33ea4736 |
| 2026-12-07 20:09:33 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261207-c99-2b-domains-modules |
| 2026-12-07 20:28:18 +09:00 | ACCEPTING | IMPLEMENTING | 验收要求返工（第 1 轮，→ IMPLEMENTING）：验收线退回 |
| 2026-12-07 21:02:51 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 67889e35 |
| 2026-12-07 21:03:13 +09:00 | PREFLIGHT | ACCEPTING | preflight 通过（复用上一轮全量 regress 结果），已推送 orch/T-20261207-c99-2b-domains-modules |
| 2026-12-07 21:16:45 +09:00 | ACCEPTING | IMPLEMENTING | 验收要求返工（第 2 轮，→ IMPLEMENTING）：验收线退回（验收线判定可自动返工（local_fix，非同根因）：根因已定位到具体消费点：后端没有使用已有的 nullifyPoints，作用域退出时也没清影子槽，这与首轮的 enum 身份缺失、测试缺锁都不是同一根因；修法在本单范围内，不涉及规范空白或范围变化，返工条目明确到实施线照做即可。） |
| 2026-12-07 21:39:04 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 d98ba894 |
| 2026-12-07 21:39:23 +09:00 | PREFLIGHT | ACCEPTING | preflight 通过（复用上一轮全量 regress 结果），已推送 orch/T-20261207-c99-2b-domains-modules |
| 2026-12-07 21:58:22 +09:00 | ACCEPTING | BLOCKED_HUMAN | Agent 上报 NEED_HUMAN（SOUNDNESS_REDLINE）；决策单 docs/orchestrator/batches/B-20261207-c99-2b-domains-modules/decisions/T-20261207-c99-2b-domains-modules_Q1.md |
| 2026-12-08 00:00:30 +09:00 | BLOCKED_HUMAN | DESIGNING | 决策 Q1：选 A，续跑（→ DESIGNING）；按推荐 |
| 2026-12-08 00:00:37 +09:00 | DESIGNING | BLOCKED_HUMAN | agy 回执非法；决策单 docs/orchestrator/batches/B-20261207-c99-2b-domains-modules/decisions/T-20261207-c99-2b-domains-modules_Q2.md |
| 2026-12-08 00:08:43 +09:00 | BLOCKED_HUMAN | STEP0_IMPL | 编排器修复工作流护栏（04e81ee7）：解除误入 DESIGNING 产生的 Q2，按 Q1 选 A 拨正至 STEP0_IMPL 出结构方案 |
| 2026-12-08 00:23:31 +09:00 | STEP0_IMPL | STEP0_REVIEW | 第 0 步已提交 8e46566b 并推送 |
| 2026-12-08 00:25:20 +09:00 | STEP0_REVIEW | IMPLEMENTING | 第 0 步核对 PASS_WITH_NOTES，补充追加进交接单，直接进编码 |
| 2026-12-08 01:15:32 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 ca71613f |
| 2026-12-08 01:20:13 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261207-c99-2b-domains-modules |
| 2026-12-08 01:38:20 +09:00 | ACCEPTING | BLOCKED_HUMAN | Agent 上报 NEED_HUMAN（SOUNDNESS_REDLINE）；决策单 docs/orchestrator/batches/B-20261207-c99-2b-domains-modules/decisions/T-20261207-c99-2b-domains-modules_Q3.md |
| 2026-12-08 01:39:33 +09:00 | BLOCKED_HUMAN | IMPLEMENTING | 决策 Q3：选 A，续跑（→ IMPLEMENTING）；继续修复 |
| 2026-12-08 02:08:49 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 8bac7a67 |
| 2026-12-08 02:13:52 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261207-c99-2b-domains-modules |
| 2026-12-08 02:38:23 +09:00 | ACCEPTING | MERGED | 独立验收通过（PASS_WITH_NOTES），已合入本地 develop（ba7d5d07，未推送） |

## 主控实测

- 自检分步耗时：preflight 1m38s · regress 4m37s · regress --catalog 0s；合计 6m14s
- verify：通过 @58172055（第 1 次，374.7s；regress 49/49）
- 预检分步耗时：preflight 12s · regress 4m44s · regress --catalog 0s；合计 4m56s
- preflight：退出码 0；regress 49/49；catalog 一致
- formal：验收：未触及 formal/ 触发路径，跳过
- 验收事实分步耗时：导出待验树 1s · E16x 交叉校验（--full） 1m19s · regress --catalog 0s · 导出基准树 1s · patch_census 1s · fuzz 28s · fuzz --gc-fault 21s；合计 2m11s
- patch_census：| 合计 | 78 | 29 | 5 | 243 | 122（+1） | 47 | 12 |
- impact_scan：可比 8532 个，预测外 0 处
- fuzz：种子 257757009，健全性缺陷 0/0
- fuzz_gc_fault：种子 257757010，健全性缺陷 0/0
- regress --full：49/49（全量复用 PREFLIGHT 在 53441615 上的实测；E16x --full 本次实跑通过）

## 任务告知与需留意事项

- 按第 0 步确认项 #4 纳入两项同触点连带根因修复（均为根本解决）：(1) 蓝图 test 块内 ? 传播 Result 写 *out_fail、清理帧退栈并返回 false，使 benchmarks/seed_10 全部 10 项在 64 位与 Linux ASan/UBSan 下全绿且 live_allocs==0；(2) 实现 library/std/mem 的 __jn_mem_{swap,replace,take} 三原语并与 jrt 对拍通过。
- 按第 0 步确认项 #1 在 runtime/c99/rt_{core,handle,gc}.{h,c} 补齐多用例测试驱动专用 reopen/reset 原语（未关闭调用 fatal；main 入口零引用且经 -ffunction-sections/-Wl,--gc-sections 物理裁剪零符号残留，E48 16/16 与 D05 nm 门禁锁死），并在 rt_arena.c __jn_arena_domain_teardown 补齐无残留 pending 域时的段表/空闲栈元数据归还。
- benchmarks/seed_10 中部分既有基准（如 B01_ring_buffer）声明 i64 作为数组下标，在 32 位（--target-bits=32，isize==i32）下按现行规范被前端 E0345 正常拒检；本单未改写 benchmarks/ 基准源码，D08 已对全部 10 项执行 64 位 + Linux ASan/UBSan 全量验证并对 32 位兼容基准执行 -m32 真 32 位编跑。
- E0319-P7.jn 因含 fn viaDyn(d: dyn Show)（驱动无法合成 dyn 实参），遵循既有惯例将 // exec: skip 改为 // exec: driver，使 good() 在 spec_corpus（E16 3171/3171）与 C99/jrt 双侧真实执行通过；docs/ledger/compiler.md 已更新 D79 与 D138 为“已修，待独立验收”。
- 同步根治了两处非本单新引入但阻塞 C99-2b 落地的底座问题：emit_expr.ts 的 ? 运算符传播补齐 try_err 解包以跑通 seed_10；rt_mem 补齐 std.mem 宿主桥接符号与 mono.ts 单模块回退作用域限缩（curModKey + FnDecl）以消除跨模块同名误绑定并保住 T06。
- 运行时补齐了多模块与测试必需的弱/显式出口：driver.ts 在 Linux 下启用 -ffunction-sections / -Wl,--gc-sections 避免正式二进制链接测试专用 reopen 钩子；rt_arena.c 在 __jn_arena_domain_teardown 无活跃 arena 时释放 g_atab.segs 与 freelist 元数据，消除 D02 审计 2 块假泄漏。
- seed_10 仅在 64 位目标上跑通下标路径（数组索引按 i64 生成，32 位目标如需兼容留待后续平台切片评估）。
- D79 与 D138 已在 docs/ledger/compiler.md 更新为「已修，待独立验收」并追加状态轨迹；E0319-P7.jn 由 exec: skip 改为 exec: driver 放行 good() 在 jrt 与 C99 双侧实测通过。
- 基准 develop 这次只带进 3 个纯文档文件（compiler_query_and_audit_design.md、docs/research/README.md，以及新增的 tacit_equivalence 调研文档），不涉及编译器代码、真值源和生成物，所以合并后不需要重跑任何 *-sync。
- R1 跨模块 enum 的根因位于前端 decl_check 合成变体类型时遗漏 ownerDeclKey，已统一经 VariantInfo.ownerDeclKey 与 variantOwnerTypeName 携带 declKey（与结构体同口径、零新增名字解析表），同步补齐 mono/context/emit_expr 的 declKey 透传，impact_scan 零预测外变化。
- R3 补齐 5 类复合根中途回收测试锁时在 --gc-audit=stress 下暴露并连带根治了 3 处真实 GC/所有权缺陷：consumeValOwnership 补齐复合 SharedCopy 克隆增持、ownTempVal 接通 JN_GC_HOST_STACK_TEMP 临时复合根、emit_gc 补齐 gc_fn_env 与非结构体宿主的 drop_fn 登记。
- R4 撞名用例已改用通过前端零诊断校验的 struct R / enum E { R { tag: i64 }, S } 夹具（避开基线既有缺陷 D399），在 jrt 与 C99 双侧实测通过并验证 M5 撤回变异精准变红。
- RR1 同步将 DropStmt 调整为严格遵循 RT-Vol.4 §5“先 drop 再摘除”次序，并将 ValStmt/ForStmt 解构绑定与 Vec.push(own a) 等内建实例/闭包/dyn 调用一并接入 FnShadowPlan.nullifyPoints 与 ownConsumedArgExprs 消费。
- RR2 将无载荷/记录/元组三类用户枚举变体构造的后端 declKey 兜底统一改为失败关闭断言 C99CodegenError(ENUM_MISSING_DECL_KEY)，实测单独撤回检查器 variantOwnerTypeName 写 declKey 即令 D07/D10 变红。
- 台账 D402（String? 与 gc? 可空模式 own 移交二次释放）已同步更新总览状态与详情轨迹为“自检通过，待独立验收”，待独立验收确认后关闭。
- 实施期顺手根治 3 处同源隐患：gc dyn/heap dyn 向下转型改为绑定 gc/heap 指针而非按值浅拷结构体；作用域/临时/异常拆栈复合根改为两遍清退严格遵守先 drop 再摘除；new gc 构造事务改为先锚定临时字段根并分配再消费移入载荷。
- patch_census 在 0af80d1b 实测为 S=78 F=29 T=5 R=244(+1) W=122(+1) K=47 G=12（preflight 第 8 项已通过）。
- 台账 D403 已同步更新总览状态并追加轨迹至“🔎 自检通过，待独立验收”，待独立验收确认后关闭。
- patch_census 在 58172055 实测 S=78 F=29 T=5 R=243 W=122(+1) K=47 G=12（较上轮 R=244(+1) 已归零，仅余既有 W+1）。
- 新登记 D404（🔴，基线既有）：C99 上 `var v: Vec<T>` 写入后 `return v`（不写 own）会二次释放，属 C99-2a 既有问题、与 gc 无关，写法常见，建议优先排期。
- 新登记 D405（⚪ 能力缺口，基线既有）：C99 对用户 @operator("==")/@operator("[]") 方法调用报 MONO_METHOD_NOT_FOUND，失败关闭。
- 新登记 D406（🔴，基线既有）：gc_roots.ts 的 mayHitSafepoint 不把用户 ==/!=/[] 算符调用视为安全点，jrt 在 RW12/q1、q2 上报 GC_AUDIT_MISSED_ROOT；C99 当前因 D405 失败关闭而不可达，D405 落地前必须先修 D406。
- D403 已按卡片描述的范围根治并关闭，用户算符形态的残余由 D406 跟踪；D79/D138/D402/D403 已验收，D399～D401 仍开放。
- jrt 在默认档跑大循环跨模块探针（RW14，2400 次分配）会超时，与 H08/s1 同属 jrt 性能限制，改 20 轮后压力档通过。

## 流程摩擦

- 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单 §5 第 3 条要求从批次 fuzz_seeds.json 取 1 个未用种子；但导出副本的批次目录下没有这个文件（只有 batch.json、issues、plan.md、runs），无从取种。处理：认可设计卡 §2.6 由实施方新建该文件、登记新种子的做法，并写进 step0_notes。
- 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】验收 SOP §6.1 要求设计卡有“## 待用户裁定项”一节，但没说同一任务日志里追加的第二份设计卡（§12）要不要再起一个二级标题；实施方只在 §12.8 用列表写了“无”。我把它与 §7 前已有的“## 待用户裁定项：无”合并视为满足要求，照常放行。
- 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】Q1 决策单记下的去向是“DESIGNING（设计 .jni 蓝图）”，而按提示词口径，普通编译器单重写设计卡应走 STEP0_IMPL，DESIGNING 只用于 std_factory 蓝图流水线。阶段标签与本单性质不符，但实际仍按第 0 步核对流转，没有受影响，记在这里备查。
