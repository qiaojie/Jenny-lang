# T-20261209-ref-4a-d393-solver-linear 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：额度上限

- 发现于：ACCEPTING，2026-12-10 04:52:31 +09:00
- 现象：claude 撞上额度上限（You've hit your 5-hour limit · resets 6am (Asia/Tokyo)），自动等待至 2026-12-10 06:05:00 +09:00（第 1 次）

## P2：验收返工

- 发现于：ACCEPTING，2026-12-10 06:33:52 +09:00
- 现象：验收线退回：在 E47（compiler/tests/sema/solver_tests.ts）补一个用例锁住 FC-R4A-8 的右操作数分支（A7）：配 import nowhere，取验收探针 H08_probe_ref.jn 的 r6（fn r6(s: S) -> bool { return 1 + 2 + nowhere.k }）和 r7（fn r7() -> i64 { return 1 + 2 + nowhere.k + 3 }）。断言诊断里没有 E0348_TYPE_NOT_PROVABLE，且 r6 返回表达式的 e.ty 为 bool。在 /tmp 副本把 unprovable.ts 中 bin_right 帧的 if (lastVerdict !== null) 改成恒真时，这个用例必须变红，实测结果写进撤回变异表。；在 E47 补一个用例锁住 probeRef 缓存命中时对 lastGatedOwner 的还原（A9）：同一语句里对含延迟域宿主（gated）的二元链先后两次走 probeRef / reportUnprovable，中间夹一次另一归属切片的 gated 判定，断言第二次跳过审计记录里的归属切片与基线一致。在 /tmp 副本删掉 unprovable.ts 里两处 dc.state.lastGatedOwner = hit/cached.gatedOwner 时必须变红。若实测证明该还原在任何可达路径上都不可观测，就在任务日志写明检索命令和证据，交验收线复核，不要硬写恒真断言。；同步 regression_catalog.md 的 E47 行（用例数和覆盖面）；在任务日志 §8.5 撤回变异表补上 A7、A9 两刀的实测结果；在交接单文末追加「## 完成情况汇总（返工）」。不改实现，不改语料期望。

