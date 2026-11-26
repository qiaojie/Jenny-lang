# T-20261126-d287-d164-call-moved-tuple-cmp 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261126-d287-d164-call-moved-tuple-cmp.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261126-wave1-tail
- 工作分支：orch/T-20261126-d287-d164-call-moved-tuple-cmp；最新提交：e54979b1
- 当前阶段：ACCEPTING（独立复核）；返工 0 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 34m30s（Agent 31m38s + 测试 2m52s）；消耗：agy 556.4k

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-11-26 20:52:01 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-11-26 20:52:04 +09:00 | PENDING | PREPARE | 依赖已进入 origin/develop，交接单就位 |
| 2026-11-26 20:52:05 +09:00 | PREPARE | IMPLEMENTING | 建好 orch/T-20261126-d287-d164-call-moved-tuple-cmp 与独立 worktree，本单不需要第 0 步 |
| 2026-11-26 21:01:15 +09:00 | IMPLEMENTING | BLOCKED_HUMAN | Agent 上报 NEED_HUMAN（SPEC_RULING）；决策单 docs/orchestrator/batches/B-20261126-wave1-tail/decisions/T-20261126-d287-d164-call-moved-tuple-cmp_Q1.md |
| 2026-11-26 21:04:05 +09:00 | BLOCKED_HUMAN | IMPLEMENTING | 决策 Q1：选 B，续跑（→ IMPLEMENTING）；放宽字面量元组比较按自然型默认 i64/f64 |
| 2026-11-26 21:26:36 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 60a0c097 |
| 2026-11-26 21:29:31 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261126-d287-d164-call-moved-tuple-cmp |

## 主控实测

- preflight：退出码 0；regress 41/41；catalog 一致

## 任务告知与需留意事项

- D287 在同一入口 verify/ownership_checker.ts:checkCallModes 顺手根治了同源的同调用被调读预约缺失（cb(consume(own cb))、h.f(eat(own h))、a[0](eat(own a)) 基线 check 零诊断但 jrt 触发 STALE_REF），已补 E0201-N70～N72 与 E0106-N64 语料。
- D164 按用户决策 Q1 选 B 放宽字面量元组比较按自然型默认 i64/f64（使 d01/d08/d09 原样零诊断通过），本单未改现行规范卷 core/01 §1.1，后续如需同步措辞请另走规范修订单。
- 新登记两条基线既有 Minor 台账（与本单根因独立，未顺手修）：D288（数组字面量 [1, 2] 无条件默认 [2]i64 导致 a: [2]u8 比较误报 E0345）与 D289（jrt 将结构体字段上的闭包调用 h.f(...) 误按方法生成报未定义的方法 rec.f）。

## 流程摩擦

- 【流程摩擦·agy-code·编码与自检】编排器与交接单 §2.5 / IMPLEMENTING 提示词要求实施方从本批次 docs/orchestrator/batches/B-20261126-wave1-tail/fuzz_seeds.json 的号段取未用种子并追加登记，但批次首次进入 IMPLEMENTING 时该文件尚未创建，文档未说明需按 tools/orchestrator/store.ts 的 batchSeedRange 算法自行新建该文件；本次因 D164 规范冲突先停单待裁定，待恢复编码时按 store.ts 同口径生成。
- 【流程摩擦·agy-code·编码与自检】编排器与交接单 §2.5 / IMPLEMENTING 提示词要求实施方从本批次 docs/orchestrator/batches/B-20261126-wave1-tail/fuzz_seeds.json 的号段取未用种子并追加登记，但批次首次进入 IMPLEMENTING 时该文件尚未创建，文档未说明需按 tools/orchestrator/store.ts 的 batchSeedRange 算法自行新建该文件；本次已按同口径计算号段 [311762000, 311763000) 新建并登记种子 311762000。
