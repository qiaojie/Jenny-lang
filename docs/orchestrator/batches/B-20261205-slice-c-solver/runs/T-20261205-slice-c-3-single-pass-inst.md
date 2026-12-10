# T-20261205-slice-c-3-single-pass-inst 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261205-slice-c-3-single-pass-inst.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261205-slice-c-solver
- 工作分支：orch/T-20261205-slice-c-3-single-pass-inst；最新提交：5e5312fc
- 当前阶段：MERGED（已并入 develop）；返工 1 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 3h6m（Agent 2h6m + 测试 1h0m）；消耗：agy 1.92M · claude 24.62M ($10.27)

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
| 2026-12-07 00:20:27 +09:00 | ACCEPTING | IMPLEMENTING | 验收要求返工（第 1 轮，→ IMPLEMENTING）：验收线退回 |
| 2026-12-07 01:02:12 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 f92a504f |
| 2026-12-07 01:09:52 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261205-slice-c-3-single-pass-inst |
| 2026-12-07 01:26:09 +09:00 | ACCEPTING | MERGED | 独立验收通过（PASS_WITH_NOTES），已合入本地 develop（169608da，未推送） |

## 主控实测

- 自检分步耗时：preflight 2m3s · regress 4m31s · regress --catalog 0s；合计 6m34s
- verify：通过 @3b11b41f（第 4 次，394.4s；regress 47/47）
- 预检分步耗时：preflight 3m20s · regress 4m12s · regress --catalog 0s；合计 7m32s
- preflight：退出码 0；regress 47/47；catalog 一致
- formal：preflight 第 9 项：未触及 formal/ 触发路径，跳过
- 验收事实分步耗时：导出待验树 1s · regress --full --fast 4m31s · regress --catalog 0s · 导出基准树 1s · patch_census 1s · impact_scan 2m49s · fuzz 29s；合计 7m51s
- patch_census：| 合计 | 78 | 29 | 5（-4） | 243（-19） | 127 | 47 | 12 |
- impact_scan：可比 8279 个，预测外 0 处
- fuzz：种子 464971008，健全性缺陷 0/0
- regress --full --fast：47/47

## 任务告知与需留意事项

- compiler/tests/builtins/run_tests.ts:1385（P31-2 T26）原写 assert(SlotPut.Placed(0) == SlotPut.Placed(0)) 依赖与 D347 同源的比较位外域占位 T:=T 自绑定漏洞；修复 D347 后按 R03 §3.5 拒绝未定 T，已对齐为与 E0339-P42.jn 一致的 val sp: SlotPut<i64> = SlotPut.Placed(0); assert(sp == SlotPut.Placed(0))。
- solver_diff（base 91dd994c，12,985 单元 / 339,818 节点）除白名单 D308（17 处）、D282/D331（4 处）、D347（4 处）外，存在 143 处零诊断差异的纯节点净化：单趟 CallExpr.ty 消除旧两趟无期望 synth 残留的未替换占位 T/K/V（81 处），以及退役 D41 四表后已报 E0345 未定反例不再向 e.inst 写入未定占位 [T]（62 处）；全部 12,985 单元诊断差异仅含白名单新增 D282/D347 语料变异体 5 条（spec_corpus/matrix/k0/library/benchmarks/grid 均 0 诊断差异）。
- D318 语句位 3 个历史探针（d318b_assoc_stmt.jn、d318_check/bad_stmt.jn、d318_check/ok_stmt.jn）实测均保持原状（TyCoverageError），严格遵守第 0 步核对红线，未关闭 D318。
- b05_generic_struct_vec.jn（D331 同根）已按第 0 步核对补充加入 impact-predict expected_new_accept，实测零诊断通过。
- backend/js/gen.ts literal() 对 D308（e.ty = TypeName(T)）原生兼容，本单零改动 backend/ 与 runtime/；已登记本批次新 fuzz 种子 464971006 至 docs/orchestrator/batches/B-20261205-slice-c-solver/fuzz_seeds.json。
- 语句位模块限定泛型函数名作值（a13：`std.mem.replace`）按 R03 §3.4 / D341 裁定现被正确拒绝（E0345），已新增单分支反例 E0345-N440.jn 与可运行正例 E0345-P125.jn 锁死（ME2 撤回变异实测变红）。
- 将 BinaryExpr 规则检查从 checkRulesAt 抽离为独立函数 checkBinaryExprRules 并在 checkRules 中经 shellOf(e) === null 守卫直分派，消除左深 500 层二元树沿巨栈帧递归引发的 V8 栈溢出（E38 add500 CPU 2.05s / 阈值 6.0s），patch_census 零增。
- docs/ledger/compiler.md 已按只追加规则在 D347 状态轨迹末尾补记本次返工说明（状态保持待验收）。
- 新登记 D392（🟡 Minor，基线既有）：非可空实参进泛型 T? 形参、又没有期望类型时推不出 T。本单起 `wrap(q) == null`、`wrap(q) ?? 0` 一类写法由“检查放行、被调体用 T 字典时运行期 unrunnable”改为编译期 E0345/E0348；impact_scan 预测外 0，现有代码不受影响。
- D391（Opt.N == Opt.N 零诊断放行）仍开放，本单未处理；docs/plan/todo.md 已新增 D391/D392 后续待办。
- BinaryExpr 规则检查已抽成独立函数 checkBinaryExprRules（为避开 E38 左深二元树的栈溢出），经逐行对照语义不变；后续改比较/算术规则须改这个函数。
- BumpArena 泛型方法分支仍不产出未定掩码（与 merge-base 一致），这条路径上的未定 T 不经 D347 防线，暂无探针命中。
- D41/D282/D308/D331/D347 总览状态已改为已验收，详情卡片已追加“已验收（根本）”。
