# T-20261210-std-found-2b-p42-hw-intrinsics 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261210-std-found-2b-p42-hw-intrinsics.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261210-std-found-2
- 工作分支：orch/T-20261210-std-found-2b-p42-hw-intrinsics；最新提交：7dbde339
- 当前阶段：ACCEPTING（独立验收与对齐基准）；返工 0 次；预检重试 0 次；第 0 步退回 1 次
- 耗时拆解：总 54m49s（Agent 49m28s + 测试 5m21s）；消耗：agy 1.20M · claude 3.90M ($2.69)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-12-10 13:13:42 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-12-10 17:21:42 +09:00 | PENDING | PREPARE | 依赖已进入 develop，交接单就位 |
| 2026-12-10 17:21:43 +09:00 | PREPARE | STEP0_IMPL | 建好 orch/T-20261210-std-found-2b-p42-hw-intrinsics 与独立 worktree，先做第 0 步 |
| 2026-12-10 17:35:12 +09:00 | STEP0_IMPL | STEP0_REVIEW | 第 0 步已提交 d55b3972 并推送 |
| 2026-12-10 17:38:45 +09:00 | STEP0_REVIEW | STEP0_IMPL | 第 0 步核对 MINOR_FIX，退回重写（第 1 次） |
| 2026-12-10 17:41:57 +09:00 | STEP0_IMPL | STEP0_REVIEW | 第 0 步已提交 5e920809 并推送 |
| 2026-12-10 17:42:27 +09:00 | STEP0_REVIEW | IMPLEMENTING | 第 0 步核对通过 |
| 2026-12-10 18:16:41 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 26a2e0db |
| 2026-12-10 18:16:51 +09:00 | PREFLIGHT | ACCEPTING | preflight 通过（复用上一轮全量 regress 结果），已推送 orch/T-20261210-std-found-2b-p42-hw-intrinsics |

## 主控实测

- 自检分步耗时：preflight 1m22s · regress 3m53s · regress --catalog 0s；合计 5m16s
- verify：通过 @e2fdc010（第 1 次，315.8s；regress 50/50）
- 预检分步耗时：preflight 5s · regress --catalog 0s；合计 5s
- preflight：退出码 0；regress 50/50（复用 e2fdc010）；catalog 一致
- formal：preflight 第 9 项：未触及 formal/ 触发路径，跳过

## 任务告知与需留意事项

- 按 SOP §4.3 顺手根治既有 emit_builtin.ts i8/i16 负数 wrapping_shr/checked_shr 的 C 整提升缺陷并与 overflowing_shr 对齐，已在 E49 T16 与 E50 锁死。
- 清理 emit_decl.ts 11 个无调用/重复位循环与 checked 辅助函数，确立 runtime/c99/rt_core.h 第 7 节 RT-Arith (P-42) 为全仓唯一标量硬件算术定义处。
- gen.ts 的 declareMatches 经 checked 与 --unchecked 双模式探针实测无红用例，按第 0 步核对项 7 保持不动，仅收口 exprTypeSetParam 排除元组返回。
- 当前 Linux aarch64 宿主无原生 32 位 C 链接工具链，32 位与无 __int128 路径已通过 E9 32/64 位 target_alias 单测、E49 --target-bits=32 布局/代码生成测试及 E48 -DJN_FORCE_PORTABLE_ARITH=1（Clang/GCC 双工具链 -Werror + ASan/UBSan）全量覆盖。
- 本单未点名缺陷台账编号，无需更新台账；已同步更新 P-42 提案与 proposal/README.md 状态为自检通过待独立验收。
