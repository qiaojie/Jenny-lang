# T-20261215-d487-mono-isize-headkey 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261215-d487-mono-isize-headkey.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261215-d487-mono-isize-headkey
- 工作分支：orch/T-20261215-d487-mono-isize-headkey；最新提交：e9cd913f
- 当前阶段：ACCEPTING（独立验收与对齐基准）；返工 0 次；预检重试 1 次；第 0 步退回 0 次
- 耗时拆解：总 46m26s（Agent 24m2s + 测试 22m24s）；消耗：agy 1.04M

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
| 2026-12-16 00:46:04 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 ee64aacb |
| 2026-12-16 00:46:15 +09:00 | PREFLIGHT | ACCEPTING | preflight 通过（复用上一轮全量 regress 结果），已推送 orch/T-20261215-d487-mono-isize-headkey |

## 主控实测

- 自检分步耗时：preflight 6s · regress 6m16s · regress --catalog 0s；合计 6m22s
- verify：通过 @d581e22a（第 1 次，382.0s；regress 52/52）
- 预检分步耗时：preflight 5s · regress --catalog 0s；合计 5s
- preflight：退出码 0；regress 52/52（复用 d581e22a）；catalog 一致
- formal：preflight 第 9 项：未触及 formal/ 触发路径，跳过

## 任务告知与需留意事项

- 按 2026-12-16 决策 Q1 选 A 扩大本单范围，除 type_subst.ts 与 mono.ts（10 处头键 + L1776 零形参内建标量 effectiveSelfTy）外，同批根治了 compiler/runtime/jrt.ts 方法/算符表宿主头键与 compiler/src/verify/decl_check/call_sig.ts 静态关联函数头键规范化。
- 下游复核静态关联函数 trait Mk { fn mk(v: Self) -> Self } 时发现 compiler/src/backend/c99/emit_expr.ts L870-874 漏代换 instBinop 中的 Self（生成 __jn_add_Self），已顺手统一经 ctx.substType 根治并通过撤回变异 M5 验证。
- Linux aarch64 宿主无 32 位原生工具链，本单 32 位已由 E49 T22 targetPtrBytes: 4 单态化与 C99 代码生成验证，真 32 位原生编链运行按交接单留待 Windows 宿主补测。

## 流程摩擦

- 【流程摩擦·agy-code·编码与自检】编排提示词与 tools/lib/neutral_paths.ts 口径不一致：提示词要求在 verify 通过后“仅提交文档改动（含台账更新），PREFLIGHT 将秒级复用本次实测结果”，但 neutral_paths.ts L34 将 docs/ledger/ 划为非回归中性路径导致 verify 缓存失效并触发重跑全量 regress；已在含台账提交的 d581e22a 上重跑 verify 通过（52/52），随后仅提交回归中性的任务日志与交接汇总绕过。
