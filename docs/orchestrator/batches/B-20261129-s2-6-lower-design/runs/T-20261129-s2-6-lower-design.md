# T-20261129-s2-6-lower-design 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261129-s2-6-lower-design.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261129-s2-6-lower-design
- 工作分支：orch/T-20261129-s2-6-lower-design；最新提交：e3fa1995
- 当前阶段：ACCEPTING（独立验收与对齐基准）；返工 0 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 24m（Agent 18m7s + 测试 5m53s）；消耗：agy 570.9k

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-11-30 21:10:01 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-11-30 21:10:04 +09:00 | PENDING | PREPARE | 依赖已进入 origin/develop，交接单就位 |
| 2026-11-30 21:10:05 +09:00 | PREPARE | IMPLEMENTING | 建好 orch/T-20261129-s2-6-lower-design 与独立 worktree，本单不需要第 0 步 |
| 2026-11-30 21:28:16 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 5b18c357 |
| 2026-11-30 21:34:15 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261129-s2-6-lower-design |

## 主控实测

- 预检分步耗时：preflight 6s · regress 5m47s · regress --catalog 0s；合计 5m53s
- preflight：退出码 0；regress 42/42；catalog 一致
- formal：preflight 第 9 项：未触及 formal/ 触发路径，跳过

## 任务告知与需留意事项

- next/03 §6.4 将白集合置 DEAD 写在清扫第 6 步，而 runtime/04 §3.2 写在清扫第 1 阶段与弱项失效同批，不影响 S2.6（不执行清扫），建议 S2.7 或 B3 开工前核对统一。
- S2.6-1 将 verify/type_names.ts 下沉至 sema/type_names.ts 时须同步改 compiler/src/state_reset.ts，按 SOP §5 该单实施期 G4 须跑 regress --full --with-cli。
- 按 next/03 §8.6 #1 将活跃 KA 隐式守卫（GcGuardV）显式纳入影子帧根槽与 jrt 独立真值遍历，避免别名覆写窗口内安全点漏根。
- TEMP(T17) 在 S2.6 期间原样保留，待 S2.7 落地后备追踪与域结束第 2～7 步后退役。
