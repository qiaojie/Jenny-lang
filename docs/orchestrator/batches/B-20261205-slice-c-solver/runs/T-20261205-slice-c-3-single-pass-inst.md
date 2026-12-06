# T-20261205-slice-c-3-single-pass-inst 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261205-slice-c-3-single-pass-inst.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261205-slice-c-solver
- 工作分支：orch/T-20261205-slice-c-3-single-pass-inst；最新提交：098b9f2e
- 当前阶段：ACCEPTING（独立验收与对齐基准）；返工 0 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 1h41m（Agent 1h14m + 测试 27m12s）；消耗：agy 1.47M · claude 1.65M ($1.30)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-12-05 20:08:50 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-12-06 22:18:25 +09:00 | PENDING | PREPARE | 依赖已进入 develop，交接单就位 |
| 2026-12-06 22:18:26 +09:00 | PREPARE | STEP0_IMPL | 建好 orch/T-20261205-slice-c-3-single-pass-inst 与独立 worktree，先做第 0 步 |
| 2026-12-06 22:27:57 +09:00 | STEP0_IMPL | STEP0_REVIEW | 第 0 步已提交 530697ce 并推送 |
| 2026-12-06 22:34:01 +09:00 | STEP0_REVIEW | IMPLEMENTING | 第 0 步核对 PASS_WITH_NOTES，补充追加进交接单，直接进编码 |
| 2026-12-06 23:53:46 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 64931e50 |
| 2026-12-07 00:00:49 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261205-slice-c-3-single-pass-inst |

## 主控实测

- 自检分步耗时：preflight 2m12s · regress 9m1s · regress --catalog 0s；合计 11m13s
- verify：通过 @78143758（第 3 次，674.0s；regress 47/47）
- 预检分步耗时：preflight 3m4s · regress 3m51s · regress --catalog 0s；合计 6m55s
- preflight：退出码 0；regress 47/47；catalog 一致
- formal：preflight 第 9 项：未触及 formal/ 触发路径，跳过

## 任务告知与需留意事项

- compiler/tests/builtins/run_tests.ts:1385（P31-2 T26）原写 assert(SlotPut.Placed(0) == SlotPut.Placed(0)) 依赖与 D347 同源的比较位外域占位 T:=T 自绑定漏洞；修复 D347 后按 R03 §3.5 拒绝未定 T，已对齐为与 E0339-P42.jn 一致的 val sp: SlotPut<i64> = SlotPut.Placed(0); assert(sp == SlotPut.Placed(0))。
- solver_diff（base 91dd994c，12,985 单元 / 339,818 节点）除白名单 D308（17 处）、D282/D331（4 处）、D347（4 处）外，存在 143 处零诊断差异的纯节点净化：单趟 CallExpr.ty 消除旧两趟无期望 synth 残留的未替换占位 T/K/V（81 处），以及退役 D41 四表后已报 E0345 未定反例不再向 e.inst 写入未定占位 [T]（62 处）；全部 12,985 单元诊断差异仅含白名单新增 D282/D347 语料变异体 5 条（spec_corpus/matrix/k0/library/benchmarks/grid 均 0 诊断差异）。
- D318 语句位 3 个历史探针（d318b_assoc_stmt.jn、d318_check/bad_stmt.jn、d318_check/ok_stmt.jn）实测均保持原状（TyCoverageError），严格遵守第 0 步核对红线，未关闭 D318。
- b05_generic_struct_vec.jn（D331 同根）已按第 0 步核对补充加入 impact-predict expected_new_accept，实测零诊断通过。
- backend/js/gen.ts literal() 对 D308（e.ty = TypeName(T)）原生兼容，本单零改动 backend/ 与 runtime/；已登记本批次新 fuzz 种子 464971006 至 docs/orchestrator/batches/B-20261205-slice-c-solver/fuzz_seeds.json。
