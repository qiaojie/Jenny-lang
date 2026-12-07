# T-20261207-c99-2a-codegen-core 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261207-c99-2a-codegen-core.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261207-c99-2a-codegen-core
- 工作分支：orch/T-20261207-c99-2a-codegen-core；最新提交：82664c49
- 当前阶段：MERGED（已并入 develop）；返工 2 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 3h28m（Agent 2h41m + 测试 46m50s）；消耗：agy 2.67M · claude 27.75M ($11.44)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-12-07 14:09:44 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-12-07 14:09:46 +09:00 | PENDING | PREPARE | 依赖已进入 develop，交接单就位 |
| 2026-12-07 14:09:50 +09:00 | PREPARE | STEP0_IMPL | 建好 orch/T-20261207-c99-2a-codegen-core 与独立 worktree，先做第 0 步 |
| 2026-12-07 14:18:30 +09:00 | STEP0_IMPL | STEP0_REVIEW | 第 0 步已提交 10cab17f 并推送 |
| 2026-12-07 14:21:44 +09:00 | STEP0_REVIEW | IMPLEMENTING | 第 0 步核对 PASS_WITH_NOTES，补充追加进交接单，直接进编码 |
| 2026-12-07 15:42:27 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 43c70540 |
| 2026-12-07 15:48:05 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261207-c99-2a-codegen-core |
| 2026-12-07 16:11:37 +09:00 | ACCEPTING | IMPLEMENTING | 验收要求返工（第 1 轮，→ IMPLEMENTING）：验收线退回（含健全性缺陷 1 个，自主返工） |
| 2026-12-07 16:49:07 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 f744de7f |
| 2026-12-07 16:49:33 +09:00 | PREFLIGHT | ACCEPTING | preflight 通过（复用上一轮全量 regress 结果），已推送 orch/T-20261207-c99-2a-codegen-core |
| 2026-12-07 17:10:46 +09:00 | ACCEPTING | BLOCKED_HUMAN | Agent 上报 NEED_HUMAN（SOUNDNESS_REDLINE）；决策单 docs/orchestrator/batches/B-20261207-c99-2a-codegen-core/decisions/T-20261207-c99-2a-codegen-core_Q1.md |
| 2026-12-07 17:15:33 +09:00 | BLOCKED_HUMAN | IMPLEMENTING | 决策 Q1：选 A，续跑（→ IMPLEMENTING）；再修一轮 |
| 2026-12-07 17:31:50 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 e2baab90 |
| 2026-12-07 17:32:14 +09:00 | PREFLIGHT | ACCEPTING | preflight 通过（复用上一轮全量 regress 结果），已推送 orch/T-20261207-c99-2a-codegen-core |
| 2026-12-07 17:44:17 +09:00 | ACCEPTING | MERGED | 独立验收通过（PASS_WITH_NOTES），已合入本地 develop（381e4100，未推送） |

## 主控实测

- 自检分步耗时：preflight 2m14s · regress 5m24s · regress --catalog 0s；合计 7m38s
- verify：通过 @9c5921c1（第 1 次，458.9s；regress 49/49）
- 预检分步耗时：preflight 15s · regress --catalog 0s；合计 16s
- preflight：退出码 0；regress 49/49（复用 9c5921c1）；catalog 一致
- formal：验收：未触及 formal/ 触发路径，跳过
- 验收事实分步耗时：导出待验树 1s · E16x 交叉校验（--full） 1m34s · regress --catalog 0s · 导出基准树 1s · patch_census 1s · fuzz 35s · fuzz --gc-fault 40s；合计 2m52s
- patch_census：| 合计 | 78 | 29 | 5 | 243（+1） | 121 | 47 | 12 |
- impact_scan：可比 8512 个，预测外 0 处
- fuzz：种子 423328005，健全性缺陷 0/0
- fuzz_gc_fault：种子 423328006，健全性缺陷 0/0
- regress --full：49/49（全量复用 PREFLIGHT 在 9c5921c1 上的实测；E16x --full 本次实跑通过）

## 任务告知与需留意事项

- 交接单 §3.3 提及的 `=> fault(...)` 与 `.jn` 内 `test` 块不属现行文法（R14 / rd_parser.ts:362），已按第 0 步核对补充确认项 1 严守铁律 1 不臆造新语法，仅支持 `.jni` `jenny_test` 三种现行形态并通过单层 `setjmp` 壳结构化报告 `fault(<FaultCode>)`（与 jrt `TestOutcome.kind === "fault"` 同口径）。
- `compiler/src/verify/decl_check/operators.ts` 仅存在未使用的 `INT_RANGES` 导入，32 位下无影响；其余全部 32 位触点（含核对补充点名的 `synth.ts:755`、`core/types.ts:83`、`borrow_cfg/types.ts:1408`、`ctfe.ts` `wrapConstInt`/`evalBuiltinConst`）已全部贯通 `targetPtrBytes: 4 | 8 = 8`，64 位默认行为逐比特不变。
- 本单改动了敏感入口 `check_file.ts` 与 `jenny_cli.ts`，已补跑 `spec_corpus.ts --cross-check`（3193 条 × 5 遍 + CLI 16 条，差异 0）及批次新种子 `423328000` 3000 样本差分模糊（健全性缺陷 0/0）。
- `docs/ledger/compiler.md` 中 `D398` 已刷新总览短状态并在详情卡片末尾追加 `→ **已修，待独立验收**`（既有轨迹未改动），待独立验收通过后正式关闭。
- 本轮返工修复了顺带暴露的 PatternWildcard 丢弃纯表达式求值副作用问题（如 val _ = -a），确保算术溢检与副作用在通配丢弃位置恒定执行。
- 将 emit_expr.ts 的整型有符号/无符号算术、移位与一元取负统一收口委派至 emit_decl.ts 预置内联原语作为唯一真值源，消除重复逻辑并使撤回变异 MB 精准击中。
- 本单关闭 D398（🔴 Major）：台账追加“已验收（根本）”，总览改为已验收；todo.md 已勾选 D398 回归锁与 C99-2a 两条待办。
- 多模块调用（dep.sum(...)、两模块同名私有函数）仍以内部错误码失败关闭，没有提示“留待 C99-2b”；属 C99-2b 范围，C99-2b 接手时需要知情。
- 栈闭包 own 捕获没有 jrt 预言机（jrt 报 unrunnable），C99 侧只能靠手算值加 live_allocs 审计验证，C99-3 做 c99_diff 时需要知情。
- tryFindMonoMethod 在找不到精确匹配时仍回落到 cands[0]，属于启发式选择；三轮探针都没有触发错配，建议后续收紧。
- jenny test 默认后端是 c99（jenny run 仍默认 js），在没有 C 编译器的环境里 jenny test 默认会失败。

## 流程摩擦

- 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单 §3.3 写了“支持 `=> err(...)` / `=> fault(...)` 断言”和“`.jn` `test` 块”，但现行规范 R05 §2.1/R14 都没有这两样，交接单和规范冲突；实施方在设计卡里按铁律 1 降成故障结构化报告，验收线在 step0_notes 里按“铁律 1 > 交接单”裁断后放行。
- 【流程摩擦·claude-acceptance·独立验收与对齐基准】验收提示词要求五维留出探针并与 jrt 对拍，但仓库还没有 C99 对 jrt 的逐函数差分工具（E50 c99_diff.ts 留给 C99-3）；验收线临时写了 harness/jrt_vals.ts 和 diff.sh 绕过，已随探针入库。
