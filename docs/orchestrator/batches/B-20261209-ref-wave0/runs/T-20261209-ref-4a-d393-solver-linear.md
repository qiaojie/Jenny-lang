# T-20261209-ref-4a-d393-solver-linear 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261209-ref-4a-d393-solver-linear.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261209-ref-wave0
- 工作分支：orch/T-20261209-ref-4a-d393-solver-linear；最新提交：2c97cf5f
- 当前阶段：ACCEPTING（独立验收与对齐基准）；返工 0 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 44m20s（Agent 38m44s + 测试 5m36s）；消耗：agy 927.3k · claude 3.46M ($2.06)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-12-10 01:05:49 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-12-10 04:06:16 +09:00 | PENDING | PREPARE | 依赖已进入 develop，交接单就位 |
| 2026-12-10 04:06:16 +09:00 | PREPARE | STEP0_IMPL | 建好 orch/T-20261209-ref-4a-d393-solver-linear 与独立 worktree，先做第 0 步 |
| 2026-12-10 04:20:50 +09:00 | STEP0_IMPL | STEP0_REVIEW | 第 0 步已提交 3d007d11 并推送 |
| 2026-12-10 04:24:35 +09:00 | STEP0_REVIEW | IMPLEMENTING | 第 0 步核对 PASS_WITH_NOTES，补充追加进交接单，直接进编码 |
| 2026-12-10 04:50:40 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 c40523e4 |
| 2026-12-10 04:50:49 +09:00 | PREFLIGHT | ACCEPTING | preflight 通过（复用上一轮全量 regress 结果），已推送 orch/T-20261209-ref-4a-d393-solver-linear |

## 主控实测

- 自检分步耗时：preflight 1m54s · regress 3m37s · regress --catalog 0s；合计 5m31s
- verify：通过 @96a5a6e3（第 1 次，330.9s；regress 50/50）
- 预检分步耗时：preflight 5s · regress --catalog 0s；合计 5s
- preflight：退出码 0；regress 50/50（复用 96a5a6e3）；catalog 一致
- formal：preflight 第 9 项：未触及 formal/ 触发路径，跳过

## 任务告知与需留意事项

- 同根超线性路径纯字面量移位链 lit_shift 与禁算符占位链 vec_err 已一并压至 18–20ms（900 项），无语义变化且未扩范围
- E38 新增报错探针采用 --ai-json 重定向临时文件做精确诊断多重集校验（lit_u8_ovf450 为 E0313×1、err_field300 为 E0345×300），规避大量文本诊断在管道上的截断问题
- 响应核对补充将两项诊断索引合并为单字段 cache.diagIdx，DeclCheckCtx 叶字段实测为 28（原设计卡误写为 27，仍在上限 32 内）
- patch_census 实测 S=98(+1)（仅 literals.ts 新增显式后序栈位掩码器 litFlagsOf），其余 F/T/R/W/K/G 全 +0
- 已在本批次 fuzz_seeds.json 登记种子 847416013、更新 regression_catalog.md 的 E38/E47 行并在 compiler.md 为 D393 追加“已修，待独立验收”轨迹
