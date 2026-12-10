# T-20261210-std-found-2a-generics-invariant 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261210-std-found-2a-generics-invariant.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261210-std-found-2
- 工作分支：orch/T-20261210-std-found-2a-generics-invariant；最新提交：d35f5d57
- 当前阶段：MERGED（已并入 develop）；返工 1 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 1h57m（Agent 1h31m + 测试 26m50s）；消耗：agy 2.53M · claude 23.77M ($10.23)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-12-10 13:13:42 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-12-10 13:13:44 +09:00 | PENDING | PREPARE | 依赖已进入 develop，交接单就位 |
| 2026-12-10 13:13:44 +09:00 | PREPARE | STEP0_IMPL | 建好 orch/T-20261210-std-found-2a-generics-invariant 与独立 worktree，先做第 0 步 |
| 2026-12-10 13:30:03 +09:00 | STEP0_IMPL | BLOCKED_HUMAN | Agent 上报 NEED_HUMAN（SPEC_RULING）；决策单 docs/orchestrator/batches/B-20261210-std-found-2/decisions/T-20261210-std-found-2a-generics-invariant_Q1.md |
| 2026-12-10 15:39:30 +09:00 | BLOCKED_HUMAN | STEP0_IMPL | 决策 Q1：选 A，续跑（→ STEP0_IMPL）；按推荐 |
| 2026-12-10 15:42:07 +09:00 | STEP0_IMPL | STEP0_REVIEW | 第 0 步已提交 8b31e5d3 并推送 |
| 2026-12-10 15:44:46 +09:00 | STEP0_REVIEW | IMPLEMENTING | 第 0 步核对 PASS_WITH_NOTES，补充追加进交接单，直接进编码 |
| 2026-12-10 16:40:20 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 b3a82361 |
| 2026-12-10 16:46:08 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261210-std-found-2a-generics-invariant |
| 2026-12-10 17:02:48 +09:00 | ACCEPTING | IMPLEMENTING | 验收要求返工（第 1 轮，→ IMPLEMENTING）：验收线退回 |
| 2026-12-10 17:13:59 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 3ddd4533 |
| 2026-12-10 17:17:59 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261210-std-found-2a-generics-invariant |
| 2026-12-10 17:21:40 +09:00 | ACCEPTING | MERGED | 独立验收通过（PASS_WITH_NOTES），已合入本地 develop（9fc55e8e，未推送） |

## 主控实测

- 自检分步耗时：preflight 1m14s · regress 3m41s · regress --catalog 0s；合计 4m55s
- verify：通过 @9d3027ca（第 1 次，294.7s；regress 50/50）
- 预检分步耗时：preflight 16s · regress 3m39s · regress --catalog 0s；合计 3m56s
- preflight：退出码 0；regress 50/50；catalog 一致
- formal：验收：未触及 formal/ 触发路径，跳过
- 验收事实分步耗时：导出待验树 0s · E16x 交叉校验（--full） 51s · regress --catalog 0s · 导出基准树 0s · patch_census 0s · fuzz 14s · fuzz --gc-fault 9s；合计 1m15s
- patch_census：| 合计 | 98 | 41 | 5 | 214 | 161 | 32（+1） | 13 |
- impact_scan：可比 8943 个，预测外 0 处
- fuzz：种子 855662003，健全性缺陷 0/0
- fuzz_gc_fault：种子 855662004，健全性缺陷 0/0
- regress --full：50/50（全量复用 PREFLIGHT 在 8b7a1303 上的实测；E16x --full 本次实跑通过）

## 任务告知与需留意事项

- 按用户决策 Q1=A（724d0eb8），jrt 与 C99 双端默认仅收集入口模块自身蓝图测试（entryOnly=true，保留显式 false 全依赖 AST 去重），并已同步更新 p1b_codegen_tests 默认断言为 1 条。
- D418 按实施 SOP §4.3 连带补齐了 C99 端 pub fn 实例方法入口/出口/错误出口 invariant 编织与配对 .jni 不变式继承，并通过中立层唯一判定函数与现有 requires/ensures 契约开关保持双端 1:1 一致。
- D415 已彻底移除 std::std.mem 硬编码特判，仅对未装载依赖的单文件内联测试夹具保留结构性回退（c.declKey 为空且 this.fns 无该声明），待单文件测试统一接入包装载器后可退役。
- 全仓最后一个活跃临时措施 T21 已退役（TEMP(T*) 清零为 0），且对试探性表达式静态路径头（如 f64.NAN.is_nan()）做了标量常量防误伤收口，全部真实类型位仍维持严格失败关闭。
- 中立层 sema/type_subst.ts#lookupMethodBlueprintDecl 现由 jrt（gen.ts#emitFn）与 C99（emit_stmt.ts#emitMonoFnDef）共同消费，实例方法蓝图查找严格按 Owner.name 匹配不再回退裸名。
- 验收线另行登记的基线既有缺陷 D443（emit_stmt.ts#collectFnContracts 裸名回退）按验收指引保持未触碰，留待后续专单处理。
- 首轮登记的 D443～D446 仍开放（基线既有、范围外）：D443 是 C99 契约按裸函数名跨模块串挂，与本单返工同源，但本单只修了 invariant 判定
- 32 位覆盖面：本机 arm64 只核到 C99 生成代码（isize.MAX→INT32_MAX、BITS→32u），没有实跑 32 位二进制
- 入口判定仍是两份计算（jrt 侧 entryFilePathsOf、C99 侧 check_file entryBlueprintFiles），现在有入口和非入口两条常驻测试锁住等价，以后改其中一处要同步
- docs/plan/todo.md 没有本单专属待办行（第 39 行是标准库地基清障总条目），未勾选

## 流程摩擦

- 【流程摩擦·agy-code·第 0 步：写设计卡】docs/rules/implementation_sop.md §4.2 #3 建议用 rg / grep 检索，但当前 Linux 环境未安装 rg（command not found），已改用 grep -rn 并在设计卡统一记录同口径命令。
- 【流程摩擦·claude-acceptance·独立验收与对齐基准】验收 SOP §3 维度 1 要求执行类正例断言可区分对错的计算值，但 jenny run --fn（含 --json）只输出 pass / fault、不输出返回值；验收线只能自写进程内对拍脚本 dual.ts（check→jrt 取返回值→C99 取 stdout）绕路，已随探针入库供复用
