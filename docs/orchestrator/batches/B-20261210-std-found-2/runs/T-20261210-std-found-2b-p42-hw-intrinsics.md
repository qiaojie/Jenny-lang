# T-20261210-std-found-2b-p42-hw-intrinsics 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261210-std-found-2b-p42-hw-intrinsics.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261210-std-found-2
- 工作分支：orch/T-20261210-std-found-2b-p42-hw-intrinsics；最新提交：e1b61735
- 当前阶段：MERGED（已并入 develop）；返工 0 次；预检重试 0 次；第 0 步退回 1 次
- 耗时拆解：总 1h25m（Agent 1h18m + 测试 6m8s）；消耗：agy 1.20M · claude 22.58M ($10.06)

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
| 2026-12-10 18:47:13 +09:00 | ACCEPTING | MERGED | 独立验收通过（PASS_WITH_NOTES），已合入本地 develop（094d748b，未推送） |

## 主控实测

- 自检分步耗时：preflight 1m22s · regress 3m53s · regress --catalog 0s；合计 5m16s
- verify：通过 @e2fdc010（第 1 次，315.8s；regress 50/50）
- 预检分步耗时：preflight 5s · regress --catalog 0s；合计 5s
- preflight：退出码 0；regress 50/50（复用 e2fdc010）；catalog 一致
- formal：验收：未触及 formal/ 触发路径，跳过
- 验收事实分步耗时：导出待验树 0s · E16x 交叉校验（--full --fast） 24s · regress --catalog 0s · 导出基准树 0s · patch_census 0s · fuzz 14s · fuzz --gc-fault 8s；合计 47s
- regress --full --fast：50/50（全量复用 PREFLIGHT 在 e2fdc010 上的实测；E16x --full --fast 本次实跑通过）
- patch_census：| 合计 | 98 | 41 | 5 | 214 | 161 | 32 | 13 |
- impact_scan：可比 8977 个，预测外 0 处
- fuzz：种子 855662006，健全性缺陷 0/0
- fuzz_gc_fault：种子 855662007，健全性缺陷 0/0

## 任务告知与需留意事项

- 按 SOP §4.3 顺手根治既有 emit_builtin.ts i8/i16 负数 wrapping_shr/checked_shr 的 C 整提升缺陷并与 overflowing_shr 对齐，已在 E49 T16 与 E50 锁死。
- 清理 emit_decl.ts 11 个无调用/重复位循环与 checked 辅助函数，确立 runtime/c99/rt_core.h 第 7 节 RT-Arith (P-42) 为全仓唯一标量硬件算术定义处。
- gen.ts 的 declareMatches 经 checked 与 --unchecked 双模式探针实测无红用例，按第 0 步核对项 7 保持不动，仅收口 exprTypeSetParam 排除元组返回。
- 当前 Linux aarch64 宿主无原生 32 位 C 链接工具链，32 位与无 __int128 路径已通过 E9 32/64 位 target_alias 单测、E49 --target-bits=32 布局/代码生成测试及 E48 -DJN_FORCE_PORTABLE_ARITH=1（Clang/GCC 双工具链 -Werror + ASan/UBSan）全量覆盖。
- 本单未点名缺陷台账编号，无需更新台账；已同步更新 P-42 提案与 proposal/README.md 状态为自检通过待独立验收。
- 新登记台账 D447（基线既有，不计入本单）：C99 后端对常量接收者调用带实参的内建方法（如 K.rotate_left(1)、ar.LIM.widening_mul(ar.LIM)）时实参被重复发射，报 GC_EXPR_DUPLICATE_EMIT 拒绝编译；属失败关闭，不是健全性缺陷，jrt 正常，merge-base 基线一样复现；建议随批 C Ref-3 拆 emit_expr.ts 时一并处理。
- gen.ts exprTypeSetParam（FC-5）的改动对类型正确的程序没有可观测差异，撤回后所有门禁和专门写的 --unchecked 探针结果都不变；这是防御性收口，没有回归锁。
- E50 G5:p42 没测 overflowing_shl 的溢出位，也没测进借位链的第二步，这两处变异只被 E48/E49 抓到；以后如果压缩 E49，需要把这两类断言补进 E50。
- 32 位的 isize/usize 运行期语义没有实跑：本机 aarch64 没有 32 位 C 工具链，jrt 也固定 64 位，只做了 check --target-bits=32 和 E49 代码文本断言；留待波次出口在有 32 位环境时复验。
- 类型规则补记（不是缺陷）：f64.mul_add 接受 f32 实参、usize.widening_mul 的结果可以标注成 (u64, u64)、32 位目标下 overflowing_shl 接受 usize 移位量，都属于 R02 §1 的既有无损拓宽口径，基线行为相同。
- 实施日志的门禁编号有笔误：jrt_tests 147 项应属 E18，日志写成了 E21；数字本身属实。

## 流程摩擦

- 【流程摩擦·claude-acceptance·独立验收与对齐基准】验收提示词要求不要 cd 离开验收 worktree，但 Bash 工具在附加工作目录（只读基线副本）和 worktree 子目录里 cd 之后会保留当前目录，验收中有两次落在基线副本和语料子目录（没有写入任何文件）；之后一律改用子 shell ( cd … && … ) 绕开。
