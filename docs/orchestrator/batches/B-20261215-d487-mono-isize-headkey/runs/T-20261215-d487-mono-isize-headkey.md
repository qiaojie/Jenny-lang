# T-20261215-d487-mono-isize-headkey 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261215-d487-mono-isize-headkey.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261215-d487-mono-isize-headkey
- 工作分支：orch/T-20261215-d487-mono-isize-headkey；最新提交：5806963d
- 当前阶段：MERGED（已并入 develop）；返工 0 次；预检重试 1 次；第 0 步退回 0 次
- 耗时拆解：总 1h1m（Agent 37m28s + 测试 23m59s）；消耗：agy 1.04M · claude 12.08M ($5.68)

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
| 2026-12-16 01:01:22 +09:00 | ACCEPTING | MERGED | 独立验收通过（PASS_WITH_NOTES），已合入本地 develop（d04848f0，未推送） |

## 主控实测

- 自检分步耗时：preflight 6s · regress 6m16s · regress --catalog 0s；合计 6m22s
- verify：通过 @d581e22a（第 1 次，382.0s；regress 52/52）
- 预检分步耗时：preflight 5s · regress --catalog 0s；合计 5s
- preflight：退出码 0；regress 52/52（复用 d581e22a）；catalog 一致
- formal：验收：未触及 formal/ 触发路径，跳过
- 验收事实分步耗时：导出待验树 0s · E16x 交叉校验（--full --fast） 58s · regress --catalog 0s · 导出基准树 0s · patch_census 0s · fuzz 26s · fuzz --gc-fault 11s；合计 1m35s
- regress --full --fast：52/52（全量复用 PREFLIGHT 在 d581e22a 上的实测；E16x --full --fast 本次实跑通过）
- patch_census：| 合计 | 108 | 45 | 7 | 214 | 173 | 39 | 13 |
- impact_scan：可比 6293 个，预测外 0 处
- fuzz：种子 226118001，健全性缺陷 0/0
- fuzz_gc_fault：种子 226118002，健全性缺陷 0/0

## 任务告知与需留意事项

- 按 2026-12-16 决策 Q1 选 A 扩大本单范围，除 type_subst.ts 与 mono.ts（10 处头键 + L1776 零形参内建标量 effectiveSelfTy）外，同批根治了 compiler/runtime/jrt.ts 方法/算符表宿主头键与 compiler/src/verify/decl_check/call_sig.ts 静态关联函数头键规范化。
- 下游复核静态关联函数 trait Mk { fn mk(v: Self) -> Self } 时发现 compiler/src/backend/c99/emit_expr.ts L870-874 漏代换 instBinop 中的 Self（生成 __jn_add_Self），已顺手统一经 ctx.substType 根治并通过撤回变异 M5 验证。
- Linux aarch64 宿主无 32 位原生工具链，本单 32 位已由 E49 T22 targetPtrBytes: 4 单态化与 C99 代码生成验证，真 32 位原生编链运行按交接单留待 Windows 宿主补测。
- 新登记 D488（🟡）：jrt 在 --target-bits=32 下按固定 64 位处理 isize/usize（基线既有：isize 传给 i32 形参报 illtyped、溢出不报错）；本单的 jrt 归一使“同一 Trait 同时 impl for isize 和 impl for i64”这种只有 32 位合法的程序在 32 位 jrt 下由通过变成误分派，C99 和 64 位 jrt 不受影响，不计入本单健全性缺陷。
- 新登记 D489（⚪ 能力缺口）：Trait 里有签名提到 Self 的方法时，C99 做 dyn 擦除报 LAYOUT_UNRESOLVED，基线用 u64/i64 就能 1:1 复现，和 isize 无关。
- 新登记 D490（🟡）：val d: dyn E = u64 { 64 } 检查器放行、jrt 报 UAF <临时>、C99 加 ASan 正常，同样写法换成结构体会报 E0207；基线 1:1 复现，需按 P-25 §3 定口径。
- 改动面比 Q1 拍板的 4 个文件多一个 backend/c99/emit_expr.ts（2 行，instBinop 统一经 ctx.substType 代换 Self），是交接单要求的下游复核里发现的，isize.mk(v: Self) 用例要靠它才能生成 C99；已核实是根本修复，撤回变异能击杀。
- 32 位覆盖只验到单态化和 C99 代码生成（宿主编 32 位运行时缺 bits/wordsize.h），真 32 位原生编链运行还要用户在 Windows 宿主补测。

## 流程摩擦

- 【流程摩擦·agy-code·编码与自检】编排提示词与 tools/lib/neutral_paths.ts 口径不一致：提示词要求在 verify 通过后“仅提交文档改动（含台账更新），PREFLIGHT 将秒级复用本次实测结果”，但 neutral_paths.ts L34 将 docs/ledger/ 划为非回归中性路径导致 verify 缓存失效并触发重跑全量 regress；已在含台账提交的 d581e22a 上重跑 verify 通过（52/52），随后仅提交回归中性的任务日志与交接汇总绕过。
