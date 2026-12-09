# T-20261209-ref-0-guards-and-win-regress 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261209-ref-0-guards-and-win-regress.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261209-ref-wave0
- 工作分支：orch/T-20261209-ref-0-guards-and-win-regress；最新提交：88245bd4
- 当前阶段：MERGED（已并入 develop）；返工 0 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 26m25s（Agent 20m3s + 测试 6m22s）；消耗：agy 354.0k · claude 1.76M ($1.47)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-12-10 01:05:49 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-12-10 01:05:51 +09:00 | PENDING | PREPARE | 依赖已进入 develop，交接单就位 |
| 2026-12-10 01:05:52 +09:00 | PREPARE | IMPLEMENTING | 建好 orch/T-20261209-ref-0-guards-and-win-regress 与独立 worktree，本单不需要第 0 步 |
| 2026-12-10 01:27:18 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 61741b97 |
| 2026-12-10 01:27:38 +09:00 | PREFLIGHT | ACCEPTING | preflight 通过（复用上一轮全量 regress 结果），已推送 orch/T-20261209-ref-0-guards-and-win-regress |
| 2026-12-10 01:32:29 +09:00 | ACCEPTING | MERGED | 独立验收通过（PASS_WITH_NOTES），已合入本地 develop（51103a29，未推送） |

## 主控实测

- 自检分步耗时：preflight 1m16s · regress 3m35s · regress --catalog 0s；合计 4m51s
- verify：通过 @4fa14a88（第 1 次，291.3s；regress 50/50）
- 预检分步耗时：preflight 16s · regress --catalog 0s；合计 16s
- preflight：退出码 0；regress 50/50（复用 4fa14a88）；catalog 一致
- formal：验收：未触及 formal/ 触发路径，跳过
- 验收事实分步耗时：导出待验树 0s · E16x 交叉校验（--full） 51s · regress --catalog 0s · 导出基准树 0s · patch_census 0s · fuzz 14s · fuzz --gc-fault 9s；合计 1m15s
- regress --full：50/50（全量复用 PREFLIGHT 在 4fa14a88 上的实测；E16x --full 本次实跑通过）
- patch_census：| 合计 | 97 | 38 | 6 | 215 | 163 | 53 | 13 |
- impact_scan：可比 8849 个，预测外 0 处
- fuzz：种子 847416000，健全性缺陷 0/0
- fuzz_gc_fault：种子 847416001，健全性缺陷 0/0

## 任务告知与需留意事项

- 补丁普查新增覆盖 25 个文件后，单目录绝对基线升至 60 文件（S=97 F=38 T=6 R=215 W=163 K=53 G=13），双目录同口径差分全 0。
- E31 跨平台修复同步落在 specCorpus() 唯一生产点归一反斜杠为正斜杠，使全部语料消费方在 Windows 均受益且 Linux 零变化。
- 因修改敏感入口 state_scan.ts，已在导出副本加跑全量 spec_corpus --cross-check（3216×5+16 条差异 0），验收阶段将自动升档全量 regress --full。
- Windows 本地 50 项回归全绿目前为目标值（待实测），需合入后在用户 Windows 本机补测确认。
- Windows 本机 regress 50/50 仍是目标值（待实测），合入后需要用户在 Windows 本机补测 E12、E31、E37、E38、E49。
- 门禁覆盖面提醒：ref0_guards_test 对 E12、E31、E38、E49 的锁只检查源码文本，没有在 Windows 上实际执行，只有 E37 的路径归一有行为级单测。
- patch_census 默认普查从 35 个文件扩到 60 个，单目录合计从 79/29/5/211/122/47/12 上调到 97/38/6/215/163/53/13；双目录对照两侧口径可比，但不能直接和历史报告里的单目录绝对数比较。
- 架构图纸 §3 速查表对 W0302 到 W0308 的概括漏写了 W0302_NONCANONICAL_SHARED 的含义，码段范围本身正确，不阻塞，留给后续图纸维护顺手补。
- todo.md 第 27 行的“批 A”是整批 5 个单的汇总待办，不是本单专属，所以没有勾选，留到波次出口收口。
