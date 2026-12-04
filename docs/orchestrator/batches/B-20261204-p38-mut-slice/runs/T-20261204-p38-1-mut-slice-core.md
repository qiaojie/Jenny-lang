# T-20261204-p38-1-mut-slice-core 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261204-p38-1-mut-slice-core.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261204-p38-mut-slice
- 工作分支：orch/T-20261204-p38-1-mut-slice-core；最新提交：347f011d
- 当前阶段：MERGED（已并入 develop）；返工 2 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 3h58m（Agent 3h28m + 测试 29m56s）；消耗：agy 3.59M · claude 27.19M ($11.79)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-12-04 09:19:05 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-12-04 09:19:07 +09:00 | PENDING | PREPARE | 依赖已进入 develop，交接单就位 |
| 2026-12-04 09:19:08 +09:00 | PREPARE | STEP0_IMPL | 建好 orch/T-20261204-p38-1-mut-slice-core 与独立 worktree，先做第 0 步 |
| 2026-12-04 09:36:23 +09:00 | STEP0_IMPL | STEP0_REVIEW | 第 0 步已提交 7db65bb2 并推送 |
| 2026-12-04 09:43:07 +09:00 | STEP0_REVIEW | IMPLEMENTING | 第 0 步核对 PASS_WITH_NOTES，补充追加进交接单，直接进编码 |
| 2026-12-04 12:02:28 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 8002f798 |
| 2026-12-04 12:06:54 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261204-p38-1-mut-slice-core |
| 2026-12-04 12:24:30 +09:00 | ACCEPTING | IMPLEMENTING | 验收要求返工（第 1 轮，→ IMPLEMENTING）：验收线退回（含健全性缺陷 1 个，自主返工） |
| 2026-12-04 12:37:23 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 5b6a2b0a |
| 2026-12-04 12:41:45 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261204-p38-1-mut-slice-core |
| 2026-12-04 12:55:50 +09:00 | ACCEPTING | IMPLEMENTING | 验收要求返工（第 2 轮，→ IMPLEMENTING）：验收线退回（验收线判定可自动返工（test_gap，非同根因）：实现经复核正确、健全性缺陷已清零，只缺一条非 gc arena 守卫形态的回归断言和一刀撤回变异记录；与上一轮“实现判定写错”的根因不同，返工清单具体到可以直接照搬的探针。） |
| 2026-12-04 13:03:57 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 5afd32c4 |
| 2026-12-04 13:08:21 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261204-p38-1-mut-slice-core |
| 2026-12-04 13:18:00 +09:00 | ACCEPTING | MERGED | 独立验收通过（PASS_WITH_NOTES），已合入本地 develop（039a3669，未推送） |

## 主控实测

- 预检分步耗时：preflight 57s · regress 3m22s · regress --catalog 0s；合计 4m20s
- preflight：退出码 0；regress 46/46；catalog 一致
- formal：验收：未触及 formal/ 触发路径，跳过
- 验收事实分步耗时：导出待验树 0s · E16x 交叉校验（--full --with-cli） 4m32s · regress --catalog 0s · 导出基准树 0s · patch_census 0s · impact_scan 55s · fuzz 12s；合计 5m40s
- regress --full --with-cli：46/46（42 项复用 PREFLIGHT 在 6a818b83 上的实测；E16x 本次实跑通过）
- patch_census：| 合计 | 78（+6） | 27 | 9 | 264（-8） | 128（+3） | 42（+1） | 11 |
- impact_scan：可比 7795 个，预测外 0 处
- fuzz：种子 180747007，健全性缺陷 0/0

## 任务告知与需留意事项

- 运行期文件真实路径为 compiler/runtime/jrt.ts 与 compiler/runtime/arena_rt.ts，E46 对应 compiler/tests/runtime/fuzz_ops_tests.ts（已补入全部 next/04 §4.2 active_slice_muts 反向求交矩阵与 @safe p.x 非对称用例）。
- 按第 0 步确认项 #1，经 ledger_seq 领号在 docs/ledger/formal.md 新登记 FM2（Lean 模型缺 mut []T / IsExclusiveView，归 P38-2 清零，不改 formal/ 与 formal_diff.gaps.json）。
- 实施期 --gc-audit=stress fuzz 检出 2 条 origin/develop 基线既有缺陷（均已在 origin/develop 1:1 复现，与 P-38 根因独立），已领号登记于 docs/ledger/compiler.md：D376（Major，seed=180747001，val (c, d) = own tmp 触发 [UAF]）与 D377（Minor，seed=180747003，W0308-N16 变异 make_cb(own c) 触发 [GC_AUDIT_DANGLING_ROOT]）。
- D371 修复精确对齐 ownership_checker.ts#ownMoves：gen.ts#isViewExprType 与 gc_roots.ts 仅对 isViewType && !needsDropType 走 rt.use；含 gc 字段的视图结构体（ViewGc）仍走 rt.take + emitClearRoot，已在 exec_tests.ts #185 --gc-audit=stress 下验证。
- gc_typeinfo.ts canonicalGcTypeKey 对 []T 与 mut []T 共享 slice(...) 键（16B 胖指针同布局，且视图禁入 gc/heap 宿主）。
- preflight impact_scan 检出 7 份既有 E0106-N*（N39/N40/N47/N74/N82/N83/N86）含旧 !ro/mut xs: []T 辅助噪声，已同批迁为干净 P-38 写法使 preflight impact_scan 预测外变化清零（exit 0）。
- 非 gc 程序现在在 JsGen.generate() 中统一通过 createPredIndex(buildLowerGcInput(genFiles)) 构建与检查器同源的 PredIndex，同时继续跳过 lowerModuleGc 以保持零额外 GC 代码发射；E37 状态登记守卫与 E43 导入方向守卫均零新增违规。
- 门禁覆盖面提醒：参考执行对 Vec 派生的切片、[]T、str、纯视图结构体做 take 不留可观察痕迹，只有 arena 守卫形态能锁住 gen.ts 的视图 own 判定；现在由 exec_tests #186（非 gc）和 #185（gc）两侧锁住，后续改动须保留这两条。
- gen.ts 现在对所有程序都构建 PredIndex（原先只有含 gc 的程序才建），E38 耗时守卫和 E16x 六遍交叉校验均通过。
- arena_access.ts:90 与 post_inst.ts:264 的 !mutable 属防御性改动，没有独立锁；可观察行为（E0327）已由语料锁住。
- 依赖包里含 mut []T 字段的 struct从使用方检查时不报，直接检查依赖包报 E0203；这与基线对 Vec<[]i64> 字段的口径一致，未登记台账。
- 相关台账 D376、D377（基线既有）与 FM2（归 P38-2）仍开放，不计入本单。
- 台账 D367/D369/D370/D371（compiler.md）与 AF1（ai_friction.md）已追加“已验收（根本）”，P-38 卷首与提案总表已追加第 1 步“已验收”；提案总表里的批次对账表留到波次出口核对。

## 流程摩擦

- 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】提案 §7.1 要求 P38-1 期间“按 SOP 暂登 FMxx（formal_lags）”，但 formal_diff.gaps.json 是双向棘轮：没有实际向量差异的豁免条目会被 E42 直接判红，两者无法同时照做；核对时裁定为只在 docs/ledger/formal.md 登记 FMxx，不加 gaps 条目。
