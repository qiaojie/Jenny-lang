# T-20261129-std-prep-assoc-fn 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261129-std-prep-assoc-fn.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261129-std-prep-assoc-fn
- 工作分支：orch/T-20261129-std-prep-assoc-fn；最新提交：2a56f022
- 当前阶段：MERGED（已并入 develop）；返工 1 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 1h36m（Agent 1h4m + 测试 32m7s）；消耗：agy 1.01M · claude 6.15M ($3.89)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-11-29 03:22:01 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-11-29 03:22:04 +09:00 | PENDING | PREPARE | 依赖已进入 origin/develop，交接单就位 |
| 2026-11-29 03:22:04 +09:00 | PREPARE | STEP0_IMPL | 建好 orch/T-20261129-std-prep-assoc-fn 与独立 worktree，先做第 0 步 |
| 2026-11-29 03:41:20 +09:00 | STEP0_IMPL | STEP0_REVIEW | 第 0 步已提交 47da6305 并推送 |
| 2026-11-29 03:42:39 +09:00 | STEP0_REVIEW | IMPLEMENTING | 第 0 步核对 PASS_WITH_NOTES，补充追加进交接单，直接进编码 |
| 2026-11-29 04:03:49 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 c7b18ef8 |
| 2026-11-29 04:09:13 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261129-std-prep-assoc-fn |
| 2026-11-29 04:27:23 +09:00 | ACCEPTING | IMPLEMENTING | 验收要求返工（第 1 轮）：验收线退回 |
| 2026-11-29 04:42:36 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 d0a2c1e4 |
| 2026-11-29 04:49:28 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261129-std-prep-assoc-fn |
| 2026-11-29 04:59:06 +09:00 | ACCEPTING | READY_TO_MERGE | 独立验收通过（PASS），终态已推送 orch/T-20261129-std-prep-assoc-fn |
| 2026-11-29 11:13:28 +09:00 | READY_TO_MERGE | MERGED | status 核对已合入 origin/develop，已自动清理 worktree 与锁 |

## 主控实测

- preflight：退出码 0；regress 42/42；catalog 一致
- formal：验收：未触及 formal/ 触发路径，跳过
- regress --full --with-cli：42/42
- patch_census：| 合计 | 57 | 23 | 7 | 280（-1） | 114 | 39 | 9 |
- impact_scan：可比 6617 个，预测外 0 处
- fuzz：种子 825644002，健全性缺陷 0/0

## 任务告知与需留意事项

- 既有探针 docs/design/archive/v0.2-acceptance-probes/2026-11-27_s2_4_prep_cleanup_acceptance_probes/p3_paired_assoc_fn/case.jn 由崩溃 TyCoverageError 转为正常报 E0305（与设计卡 impact-predict 一致，library/ 与 benchmarks/ 零变化）。
- 配对 .jn 中 `val b = Boxy.new()`（省略目标类型标注）由旧的 E0311+E0348 正常收敛为与单文件 .jn 一致的 E0311+E0345（已落单分支反例 E0345-N425）。
- D318 经第 0 步实测与核对确认属不同根因（泛型类型集实例化，与无 self 关联函数配对无关），本单未并入且未改动 D318 台账，留待后续类型集专项单处理。
- 已全面落实第 0 步核对补充建议：复用前端唯一真值键 surface_ast.implEntityKey（未改 impl_pat.ts），并抽取共享辅助 findImplEntityForMethod 供 post_inst.ts 与 gc_cycle_graph.ts 共用。
- 返工新增单分支配对语料 E0339-P51（.jni 写 @operator("+")、.jn 省略，双处断言 2*10+3==23）并纳入 exec_tests #124，补齐此前 E0345-P115 因 == 结构相等兜底未能锁住 U1 回退的缺口（撤回变异 #4 实测单报 E0339 变红）。
- 逐一核查全仓消费 memberCands/memberAll/opCands 的 8 处读点并实测确认原 FC-7 viaDefault 跳过分支严格无可观测差异，已从 decl_index.ts 删除该防御分支与 jnImplKeys，使剩余改动分支 100% 承重且全被单点撤回变异击杀。
- 返工删除了 FC-7 viaDefault 跳过分支：配对 .jni/.jn 的 trait impl 现在会各织入一份默认体提供者，目前所有消费点都没有可观测差异（留出探针 H12、H15 复核通过），以后如果改成按提供者个数判歧义，需要留意。
- D318（类型集形参上的用户 impl 关联函数）第 0 步定为不同根，仍保持开放，待后续类型集专项单处理。

## 流程摩擦

- 【流程摩擦·agy-code·编码与自检】docs_audit.ts 链接检查将前序第 0 步核对补充（80d8d60b）中未加反引号的 Jenny 类型写法 `[](u8?)` 误判为失效 Markdown 链接 `u8?`；本次仅为其补齐行内代码反引号，未改任何原文语义。
