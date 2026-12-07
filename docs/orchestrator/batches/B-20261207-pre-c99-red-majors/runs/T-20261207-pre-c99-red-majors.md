# T-20261207-pre-c99-red-majors 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261207-pre-c99-red-majors.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261207-pre-c99-red-majors
- 工作分支：orch/T-20261207-pre-c99-red-majors；最新提交：3bf20e91
- 当前阶段：MERGED（已并入 develop）；返工 0 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 1h30m（Agent 1h13m + 测试 16m36s）；消耗：agy 1.01M · claude 14.82M ($7.52)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-12-07 07:55:25 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-12-07 07:55:26 +09:00 | PENDING | PREPARE | 依赖已进入 develop，交接单就位 |
| 2026-12-07 07:55:28 +09:00 | PREPARE | STEP0_IMPL | 建好 orch/T-20261207-pre-c99-red-majors 与独立 worktree，先做第 0 步 |
| 2026-12-07 08:19:04 +09:00 | STEP0_IMPL | STEP0_REVIEW | 第 0 步已提交 001c25e1 并推送 |
| 2026-12-07 08:22:20 +09:00 | STEP0_REVIEW | IMPLEMENTING | 第 0 步核对 PASS_WITH_NOTES，补充追加进交接单，直接进编码 |
| 2026-12-07 08:54:09 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 01f4d5a1 |
| 2026-12-07 08:54:27 +09:00 | PREFLIGHT | ACCEPTING | preflight 通过（复用上一轮全量 regress 结果），已推送 orch/T-20261207-pre-c99-red-majors |
| 2026-12-07 09:26:10 +09:00 | ACCEPTING | MERGED | 独立验收通过（PASS_WITH_NOTES），已合入本地 develop（0b0d56ef，未推送） |

## 主控实测

- 自检分步耗时：preflight 12s · regress 4m1s · regress --catalog 0s；合计 4m13s
- verify：通过 @eeb03cf4（第 2 次，253.1s；regress 48/48）
- 预检分步耗时：preflight 11s · regress --catalog 0s；合计 12s
- preflight：退出码 0；regress 48/48（复用 eeb03cf4）；catalog 一致
- formal：preflight 第 9 项：未触及 formal/ 触发路径，跳过
- 验收事实分步耗时：导出待验树 1s · regress --full --fast 4m43s · regress --catalog 0s · 导出基准树 1s · patch_census 0s · impact_scan 1s · fuzz 27s；合计 5m14s
- regress --full --fast：48/48
- patch_census：| 合计 | 78 | 29 | 5 | 237 | 123 | 47 | 12 |
- impact_scan：可比 8365 个，预测外 0 处
- fuzz：种子 618269001，健全性缺陷 0/0

## 任务告知与需留意事项

- 连带修复 borrow_cfg/build.ts:1697（Pass 2 coreImplId 补齐 canonImplBoundsSuffix）作用于所有 forType 为空且带泛型约束的固有 impl（不止常量泛型），已补非常量泛型反例 E0202-N157 与正例 E0202-P33 验证且全仓 8367 文件 impact_scan 新增接受为 0。
- 移除 D381 的 inFnWithBody 平行分流后，有体函数签名位与 .jni 及 Lean 4 预言机 mat.heap.opt.dyn 口径完全一致，已同步更新 E0302-N1.jn、E0515-N40.jn（impact_scan 归入内容不同）及 compiler/tests/sema/syntax_tests.ts:579 的断言；skip_gate 原 E0203-container 能力计数随删除 checkViewContainer 归零。
- D386 同步覆盖 effect_inferencer.ts 常量泛型形参位置对齐与 unifyImplTarget 常量匹配，顺手修复了跨包 ConstRes<4, i64>.drop 效果传导漏报 E0204 的同源缺陷（已由 flow_summary_tests T63 锁定）。
- 编码期观察到一处与本单无关的既有基线现象：在 trait 默认方法体中调用返回 void 的同 trait 方法（如 fn reset(mut self)）时，decl_check/unprovable.ts 的 fillExtOpaque 会在已接受单文件上触发 E0345/external-without-unloaded-import 跳过（返回非 void 如 i64 则正常），特此告知留待后续 decl_check 排期关注。
- 合并解冲突清单：唯一冲突文件 docs/ledger/compiler.md。D381 行取本单版本（状态“待验收”，去向 T-20261207-pre-c99-red-majors），D382 行取基准版本（`T ! (E1 \| AnyError)` 竖线转义修表格断列）；没有撞号，也没有重复行。
- 基准侧改动了 compiler/src 下多个文件（gen.ts、borrow_cfg/types.ts、ownership_checker.ts 等），和本单改动的源码文件没有交集，属于自动合并。正式验收时，D381、D386、D387 的修复需要在合并后的提交 9c64a7ea 上重新实测。
- 新登记 D394（🟡，基线既有，与 D387 根因独立）：返回 mut []T 的函数若在 ensures 里不经 old 直接读宿主（如 result.len() == self.v.len()），check 零诊断，jrt 却报 EXCLUSIVE_VIOLATION 冲突读；规范 R05 §2.2 没有写明口径，需用户裁定后再决定改检查器还是改 jrt，可用 old(...) 绕开，P-39 SmallVec 契约要注意。
- 新登记 D395（🟡，基线既有误拒）：具体常量 impl<T> CB<T, 4> 的方法，用具名常量 CB<i64, K> 或括号表达式 CB<i64, (2 + 2)> 调用时误报 E0339，建议随 P39-1 处理，届时一并核对 borrow_cfg constExprKey 按语法拼键的问题。
- 撤回变异 V4：删掉 checkRefCtorInnerBoxable 的同行去重早退后，语料与全量 regress 仍 48/48，只有留出探针 H18 的 E0203 从 1 条变成 3 条；只影响重复诊断条数，不影响接受或拒绝，所以没有退回，已在 todo.md 登记补一条按条数断言的锁死用例。
- effect_inferencer.unifyImplTarget 把常量位当通配，效果推导会多给候选边（偏保守），本轮探针未观察到误拒。
- 统一归口后顺带消除一处基线误报：泛型形参名遮蔽外层视图结构体时，基线多报的 E0203 不再出现（只剩 E0316）。
- 实施方告知的 trait 默认方法调 void 同 trait 方法产生 E0345 能力跳过的现象，验收线没有复核，也还没有登记台账。
- 合并解冲突：唯一冲突文件是 docs/ledger/compiler.md，D381 行取本单版本，D382 行取 develop 的竖线转义版本。
