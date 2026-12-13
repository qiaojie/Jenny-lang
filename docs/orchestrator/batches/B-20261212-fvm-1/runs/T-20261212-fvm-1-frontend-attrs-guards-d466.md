# T-20261212-fvm-1-frontend-attrs-guards-d466 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261212-fvm-1-frontend-attrs-guards-d466.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261212-fvm-1
- 工作分支：orch/T-20261212-fvm-1-frontend-attrs-guards-d466；最新提交：21b66b9c
- 当前阶段：ACCEPTING（独立验收与对齐基准）；返工 2 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 3h46m（Agent 1h43m + 测试 2h2m）；消耗：agy 1.98M · claude 22.11M ($8.81)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-12-13 11:57:49 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-12-13 11:57:51 +09:00 | PENDING | PREPARE | 依赖已进入 develop，交接单就位 |
| 2026-12-13 11:57:53 +09:00 | PREPARE | STEP0_IMPL | 建好 orch/T-20261212-fvm-1-frontend-attrs-guards-d466 与独立 worktree，先做第 0 步 |
| 2026-12-13 12:10:05 +09:00 | STEP0_IMPL | BLOCKED_HUMAN | Agent 上报 NEED_HUMAN（SPEC_RULING）；决策单 docs/orchestrator/batches/B-20261212-fvm-1/decisions/T-20261212-fvm-1-frontend-attrs-guards-d466_Q1.md |
| 2026-12-13 12:11:51 +09:00 | BLOCKED_HUMAN | IMPLEMENTING | 决策 Q1：选 B，续跑（→ IMPLEMENTING）；按推荐 |
| 2026-12-13 13:33:05 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 bd0f2520 |
| 2026-12-13 13:47:36 +09:00 | PREFLIGHT | ACCEPTING | preflight 通过（复用上一轮全量 regress 结果），已推送 orch/T-20261212-fvm-1-frontend-attrs-guards-d466 |
| 2026-12-13 14:12:09 +09:00 | ACCEPTING | IMPLEMENTING | 验收要求返工（第 1 轮，→ IMPLEMENTING）：验收线退回（含健全性缺陷 1 个，自主返工） |
| 2026-12-13 14:46:11 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 732bc078 |
| 2026-12-13 14:46:34 +09:00 | PREFLIGHT | ACCEPTING | preflight 通过（复用上一轮全量 regress 结果），已推送 orch/T-20261212-fvm-1-frontend-attrs-guards-d466 |
| 2026-12-13 15:21:20 +09:00 | ACCEPTING | BLOCKED_HUMAN | Agent 上报 NEED_HUMAN（REWORK_LIMIT）；决策单 docs/orchestrator/batches/B-20261212-fvm-1/decisions/T-20261212-fvm-1-frontend-attrs-guards-d466_Q2.md |
| 2026-12-13 15:22:35 +09:00 | BLOCKED_HUMAN | IMPLEMENTING | 决策 Q2：选 A，续跑（→ IMPLEMENTING）；再修一轮 |
| 2026-12-13 15:48:08 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 6b3aa30d |
| 2026-12-13 15:48:29 +09:00 | PREFLIGHT | ACCEPTING | preflight 通过（复用上一轮全量 regress 结果），已推送 orch/T-20261212-fvm-1-frontend-attrs-guards-d466 |

## 主控实测

- 自检分步耗时：preflight 4m1s · regress 12m38s · regress --catalog 0s；合计 16m39s
- verify：通过 @1d39e617（第 1 次，999.1s；regress 50/50）
- 预检分步耗时：preflight 14s · regress --catalog 0s；合计 14s
- preflight：退出码 0；regress 50/50（复用 1d39e617）；catalog 一致
- formal：preflight 第 9 项：未触及 formal/ 触发路径，跳过
- 验收事实分步耗时：导出待验树 2s · regress --full 16m50s · regress --catalog 0s · 导出基准树 1s · patch_census 1s · impact_scan 7m3s · fuzz 45s；合计 24m43s
- patch_census：| 合计 | 101 | 42 | 5 | 214 | 165 | 33 | 13 |
- impact_scan：可比 9582 个，预测外 2 处
- fuzz：种子 741214002，健全性缺陷 0/0
- regress --full：50/50

## 任务告知与需留意事项

- 基线编译器尚无既有的 R05 §2.2 契约纯度检查路径，本单新建单源模块 verify/spec_purity.ts 并顺排登记 E0801_IMPURE_SPEC_EXPR（现行），首期覆盖本单新增的循环 invariant/decreases 与函数 decreases，不回溯收紧存量 requires/ensures/struct invariant。
- D466 按用户决策 Q1=B 落地（块结尾 } 语句自终结免 ;，非块语句同行无 ; 报 E0105），同步修复 17 个历史同行漏 ; 的 E0345 语料，并将 D466 台账与 P-41 提案状态更新为“待独立验收”。
- 历史评审探针 b2_loop_invariant_newline.jn 与 x1_brace_on_own_line.jn 落地后解析错清零，但因探针调用未导入的 print(i) 报 E0347，在 impact_scan 中归为 expected_other_change（非 new_accept）；b3_verify_attr.jn 零诊断通过，x17 精确报 E0105。
- 本批次 fuzz 种子 741214000（3000 轮、0 健全性缺陷）已登记至 docs/orchestrator/batches/B-20261212-fvm-1/fuzz_seeds.json，未触碰全局 docs/tests/fuzz_seeds.json 与任何并发隔离红线文件。
- 纯度检查已彻底移除 verify/spec_purity.ts 平行方法查表（净减 84 行），改为在 core/ast.ts Inst（NON_CHILD_KEYS）写入 decl_check 解析的 callee 单源摘要并对未解析调用一律失败关闭，patch_census 全 7 列增量为 +0。
- 本单语料撞号顺延：E0345-N456→N460、N457→N461、P129→P130（基准 S3-Spin-2 已占用原号）；任务日志 FC-9/FC-10/擦除对拍表和验收报告 M6 行里引用的地方已补注顺延。
- 合并时 spin_prune.ts 里循环 invariants/decreases 改为透传基准新增的 allowGenericPred，函数 decreases 与函数契约一样取 true，以便和基准 S3-Spin-2 的泛型谓词剪枝口径一致。
- 合并 develop（1d12944f）新带入的 2 处 S3-Spin-2 验收探针（own/p5_loop_then.jn、own/p6_join_after_trivial_moves.jn，同行多条 assert 缺分号）已补录进任务日志 impact-predict 的 expected_new_reject，与 D466 裁定 B 一致且 impact_scan 预测外变化归零。
- 算符纯度与方法调用现已统一消费 e.inst.callee 单源字段（覆盖用户 @operator、显式 impl Eq/Ord、trait 约束与类型集算符及纯内建/负数字面量），verify/spec_purity.ts 已零平行查表，patch_census 相对合并基准增量为 +0。
