# T-20261215-d487-mono-isize-headkey 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261215-d487-mono-isize-headkey.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261215-d487-mono-isize-headkey
- 工作分支：orch/T-20261215-d487-mono-isize-headkey；最新提交：bdf39b06
- 当前阶段：IMPLEMENTING（编码与自检）；返工 0 次；预检重试 1 次；第 0 步退回 0 次
- 耗时拆解：总 37m（Agent 21m3s + 测试 15m57s）；消耗：agy 909.5k

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-12-15 23:58:07 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-12-15 23:58:09 +09:00 | PENDING | PREPARE | 依赖已进入 develop，交接单就位 |
| 2026-12-15 23:58:10 +09:00 | PREPARE | IMPLEMENTING | 建好 orch/T-20261215-d487-mono-isize-headkey 与独立 worktree，本单不需要第 0 步 |
| 2026-12-16 00:07:17 +09:00 | IMPLEMENTING | BLOCKED_HUMAN | Agent 上报 NEED_HUMAN（SCOPE_CHANGE）；决策单 docs/orchestrator/batches/B-20261215-d487-mono-isize-headkey/decisions/T-20261215-d487-mono-isize-headkey_Q1.md |
| 2026-12-16 00:08:42 +09:00 | BLOCKED_HUMAN | IMPLEMENTING | 决策 Q1：选 A，续跑（→ IMPLEMENTING）；按推荐 |
| 2026-12-16 00:30:22 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 0019702a |
| 2026-12-16 00:36:42 +09:00 | PREFLIGHT | IMPLEMENTING | 预检失败，带日志回实施（重试 1/2） |

## 主控实测

- 自检分步耗时：preflight 3m21s · regress 6m17s · regress --catalog 0s；合计 9m39s
- verify：通过 @57d826b6（第 1 次，578.9s；regress 52/52）
- 预检分步耗时：preflight 5s · regress 6m12s；合计 6m18s
- preflight：退出码 0；regress 51/52
- formal：preflight 第 9 项：未触及 formal/ 触发路径，跳过

## 任务告知与需留意事项

- 按 2026-12-16 决策 Q1 选 A 扩大本单范围，除 type_subst.ts 与 mono.ts（10 处头键 + L1776 零形参内建标量 effectiveSelfTy）外，同批根治了 compiler/runtime/jrt.ts 方法/算符表宿主头键与 compiler/src/verify/decl_check/call_sig.ts 静态关联函数头键规范化。
- 下游复核静态关联函数 trait Mk { fn mk(v: Self) -> Self } 时发现 compiler/src/backend/c99/emit_expr.ts L870-874 漏代换 instBinop 中的 Self（生成 __jn_add_Self），已顺手统一经 ctx.substType 根治并通过撤回变异 M5 验证。
- Linux aarch64 宿主无 32 位原生工具链，本单 32 位已由 E49 T22 targetPtrBytes: 4 单态化与 C99 代码生成验证，真 32 位原生编链运行按交接单留待 Windows 宿主补测。
