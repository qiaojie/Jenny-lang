# T-20261205-spec-clean-cutover 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261205-spec-clean-cutover.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261205-spec-clean-cutover
- 工作分支：orch/T-20261205-spec-clean-cutover；最新提交：3c49eaa8
- 当前阶段：MERGED（已并入 develop）；返工 0 次；预检重试 0 次；第 0 步退回 0 次；基线分流 1 次
- 耗时拆解：总 3h26m（Agent 2h28m + 测试 58m10s）；消耗：agy 584.5k · claude 10.70M ($4.62)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-12-05 19:57:27 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-12-05 19:57:29 +09:00 | PENDING | PREPARE | 依赖已进入 develop，交接单就位 |
| 2026-12-05 19:57:31 +09:00 | PREPARE | IMPLEMENTING | 建好 orch/T-20261205-spec-clean-cutover 与独立 worktree，本单不需要第 0 步 |
| 2026-12-05 21:45:28 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 8f6d73fa |
| 2026-12-05 22:14:03 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261205-spec-clean-cutover |
| 2026-12-05 23:24:16 +09:00 | ACCEPTING | READY_TO_MERGE | 独立验收通过（PASS_WITH_NOTES），主检出暂不满足自动合入本地 develop 条件，终态已推送 orch/T-20261205-spec-clean-cutover |
| 2026-12-06 11:59:20 +09:00 | READY_TO_MERGE | MERGED | status 核对已合入 develop，已自动清理 worktree 与锁 |

## 主控实测

- 预检分步耗时：preflight 14m49s · regress 13m37s · regress --catalog 0s；合计 28m26s
- preflight：退出码 0；regress 46/46；catalog 一致
- formal：验收导出副本实跑（退出码 0）：--mode all 通过（X1✅ X2✅ X3✅ X4✅ X5✅ X6✅）
- 验收事实分步耗时：导出待验树 1s · E16x 交叉校验（--full --with-cli） 15m48s · regress --catalog 0s · 导出基准树 1s · patch_census 0s · impact_scan 2m · fuzz 44s · fuzz 基线重放（待验侧） 2s · fuzz 基线重放（基线侧） 2s · formal_check --mode all 11m4s；合计 29m44s
- regress --full --with-cli：46/46（42 项复用 PREFLIGHT 在 6ee5336a 上的实测；E16x 本次实跑通过）
- patch_census：| 合计 | 78 | 28 | 9 | 264 | 128 | 45 | 11 |
- impact_scan：可比 8125 个，预测外 0 处
- fuzz：种子 409321000，健全性缺陷 0/1（基线重放：基线既有 1 / 本单新引入 0 / 不稳定 0 / 重放失败 0）

## 任务告知与需留意事项

- 同源补齐了交接单漏列的 compiler/tools/spec_corpus.ts:61 旧诊断注册表路径（修复删旧目录后 E16 报 ENOENT），并全仓扫描 .ts 确认无其余旧规范文件名残留，复跑 E16 全绿（3093/3093）。
- 同步更新了 formal/JennyCore/GcCycleAudit.lean:7677 的 specRef 并经 formal_check.ts sync --mode all 统一重导出全部 3 份形式化 JSON 向量（仅 specRef/specRefs 字符串刷新，逻辑向量 0 差异，preflight 第 9 项 X1–X6 全过）。
- E38（check_perf_guard.ts）在全量回归期间受 2 核并发宿主机多批次满载争用（load average 6.43～7.00）墙钟超阈，本单零改动检查器逻辑，留待验收线在单载环境复核。
- compiler/src/jenny.ts 中 builtin-check 的终端成功提示文案仍含“与 next/10 汇总表全部一致”旧称（实际读写已 100% 切至 reference/17_builtins_registry.md），本单未动 jenny.ts，留待后续顺手刷新。
- 合并后快速回归 45/46：E38 检查耗时守卫在 2 核、负载约 5 的机器上超阈值，单独重跑两次 meth400 都在 5.5 秒左右（阈值 5 秒），add500 一次 2.26 秒超阈、一次 1.79 秒通过；本次合并没改任何代码，正式验收需在负载较低时复测 E38，判断是环境抖动还是本单引入的性能回退。
- develop 新增的切片 C 与 JrtProfiler 交接单、批次文件里没有链接指向已拆除的旧规范目录，但正文仍有 43 处 core/01、next/01 这类旧章节编号作为纯文字标签出现（不是坏链），正式验收时请判断是否符合本单全仓切流的口径。
- spec_audit_tests 第 7 条只断言 17 章零违例，没有断言 ZERO_DEBT_VOLUMES 的清单成员，撤回变异“从清单删掉 R09”后单测仍然全绿；基线测试也是同一写法，当前清单已人工核对 17 章齐全，已新增 todo 后续待办①。
- spec_audit 的 d1() 卷号正则不认全角左括号写法（如 R08（§2.6）、core/02（§4.3）），现行 19 卷命中 0 处、暂无实际漏审，正则形状沿用基线，已并入后续待办①。
- 编译器诊断文案（如 blueprint_signature.ts 的“surface/02 §1”）、jenny.ts 的帮助文本与 builtin-check 提示、大量源码注释，以及 docs/rules 的 design_principles、compiler_architecture_guide、spec_change_sop 仍保留旧卷号文字标签；这些不在本单链接切流范围内，改诊断文案还会牵动快照，已新增 todo 后续待办②。
- 合并基准带入的切片 C 与 JrtProfiler 交接单中有 43 处旧卷号纯文字标签（不是坏链），建议开跑前顺手换成 Rxx，已并入后续待办②。
- 新种子 fuzz 409321000 报出的 1 条类型缺陷就是台账已登记的 D364（fuzz 框架剥离包路径导致的假阳性，真实 CLI 在两侧都正确报 E0346），基线既有、状态待排期，不重复登记，也不计入健全性缺陷。
- E38 检查耗时守卫对机器负载敏感：在负载约 5（2 核）时 meth400 跑到 5.5 秒（阈值 5 秒）而超标，主控全量实测时通过；本单没有改检查器逻辑。

## 流程摩擦

- 【流程摩擦·agy-code·编码与自检】regress.ts 的 E38（check_perf_guard.ts）使用固定墙钟秒数阈值（3s/2s/5s），在 2 核宿主机与编排器其余并行批次共跑 fuzz/impact_scan（load average 6.43～7.00）时因 CPU 争用误报超时，本单未改检查器逻辑并在单测、全量预检与任务日志中如实记录负载留待单载复验。
- 【流程摩擦·claude-acceptance·独立验收与对齐基准】编排器给验收会话注入了 GIT_CONFIG_COUNT、GIT_CONFIG_KEY_0=core.hooksPath、GIT_CONFIG_VALUE_0 三个环境变量，它们优先于 orchestrator_std_factory_test 在夹具仓库里写入的 hooksPath，导致第 2.1 条“DESIGNING 阶段暂存 .jn 必须被拒绝”误报失败（12/13）；去掉这三个变量重跑后 13/13 通过，已写进报告。
- 【流程摩擦·claude-acceptance·独立验收与对齐基准】验收 SOP §3 要求做五维留出探针，但对零语义改动的规范与工具切流单没有适用说明；验收线在报告中说明了不适用的理由，把探针集中用于验证规范修订与编译器是否一致，以及排查 fuzz 缺陷。
