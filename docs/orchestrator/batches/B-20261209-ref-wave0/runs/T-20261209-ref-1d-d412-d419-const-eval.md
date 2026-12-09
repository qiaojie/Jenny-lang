# T-20261209-ref-1d-d412-d419-const-eval 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261209-ref-1d-d412-d419-const-eval.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261209-ref-wave0
- 工作分支：orch/T-20261209-ref-1d-d412-d419-const-eval；最新提交：d86c101e
- 当前阶段：ACCEPTING（独立验收与对齐基准）；返工 0 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 32m5s（Agent 27m2s + 测试 5m3s）；消耗：agy 640.4k · claude 2.76M ($1.79)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-12-10 01:05:49 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-12-10 03:21:37 +09:00 | PENDING | PREPARE | 依赖已进入 develop，交接单就位 |
| 2026-12-10 03:21:37 +09:00 | PREPARE | STEP0_IMPL | 建好 orch/T-20261209-ref-1d-d412-d419-const-eval 与独立 worktree，先做第 0 步 |
| 2026-12-10 03:33:32 +09:00 | STEP0_IMPL | STEP0_REVIEW | 第 0 步已提交 3b1d0260 并推送 |
| 2026-12-10 03:39:10 +09:00 | STEP0_REVIEW | IMPLEMENTING | 第 0 步核对 PASS_WITH_NOTES，补充追加进交接单，直接进编码 |
| 2026-12-10 03:53:46 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 f9a5539b |
| 2026-12-10 03:53:55 +09:00 | PREFLIGHT | ACCEPTING | preflight 通过（复用上一轮全量 regress 结果），已推送 orch/T-20261209-ref-1d-d412-d419-const-eval |

## 主控实测

- 自检分步耗时：preflight 1m21s · regress 3m37s · regress --catalog 0s；合计 4m58s
- verify：通过 @6e41f35d（第 1 次，297.9s；regress 50/50）
- 预检分步耗时：preflight 5s · regress --catalog 0s；合计 5s
- preflight：退出码 0；regress 50/50（复用 6e41f35d）；catalog 一致
- formal：preflight 第 9 项：未触及 formal/ 触发路径，跳过

## 任务告知与需留意事项

- D419 根因位于 resolve/resolver.ts:961 对 ImplDecl 成员 ConstDecl 跳过 walkExpr，已一并根治并连带收口 backend/js/gen.ts:4397,5319（含跨模块限定 a.K）、backend/c99/emit_expr.ts:1133,2083、verify/decl_check/{decl_rules,bounds,ctfe}.ts 同源裸名断口
- 迁入 sema/const_eval.ts#buildConstIntIndex 时顺手补齐原 type_id.ts 遗漏的 StructDecl 成员 ConstDecl 索引与 headKey 透传，并对多模块同名裸名歧义实施失败关闭
- E43 守卫规则 8 新增显式禁止 src/sema/const_eval.ts 导入 src/sema/type_id.ts 的单向 DAG 硬约束（自检 39/39），全仓 TS 值循环维持 2 处不增，patch_census 指标净减 W: -2
