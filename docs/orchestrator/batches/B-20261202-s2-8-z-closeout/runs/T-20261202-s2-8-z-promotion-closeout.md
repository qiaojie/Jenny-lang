# T-20261202-s2-8-z-promotion-closeout 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261202-s2-8-z-promotion-closeout.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261202-s2-8-z-closeout
- 工作分支：orch/T-20261202-s2-8-z-promotion-closeout；最新提交：f38c84e1
- 当前阶段：MERGED（已并入 develop）；返工 0 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 49m32s（Agent 39m23s + 测试 10m8s）；消耗：agy 533.9k · claude 17.87M ($8.25)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-12-04 20:11:42 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-12-04 20:11:44 +09:00 | PENDING | PREPARE | 依赖已进入 develop，交接单就位 |
| 2026-12-04 20:11:45 +09:00 | PREPARE | STEP0_IMPL | 建好 orch/T-20261202-s2-8-z-promotion-closeout 与独立 worktree，先做第 0 步 |
| 2026-12-04 20:17:38 +09:00 | STEP0_IMPL | STEP0_REVIEW | 第 0 步已提交 f6bc9fa9 并推送 |
| 2026-12-04 20:20:43 +09:00 | STEP0_REVIEW | IMPLEMENTING | 第 0 步核对 PASS_WITH_NOTES，补充追加进交接单，直接进编码 |
| 2026-12-04 20:38:19 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 d7fe0801 |
| 2026-12-04 20:42:48 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261202-s2-8-z-promotion-closeout |
| 2026-12-04 21:01:34 +09:00 | ACCEPTING | MERGED | 独立验收通过（PASS_WITH_NOTES），已合入本地 develop（30396c27，未推送） |

## 主控实测

- 预检分步耗时：preflight 57s · regress 3m28s · regress --catalog 0s；合计 4m25s
- preflight：退出码 0；regress 46/46；catalog 一致
- formal：验收：未触及 formal/ 触发路径，跳过
- 验收事实分步耗时：导出待验树 0s · E16x 交叉校验（--full --with-cli） 4m38s · regress --catalog 0s · 导出基准树 0s · patch_census 0s · impact_scan 53s · fuzz 12s；合计 5m44s
- regress --full --with-cli：46/46（42 项复用 PREFLIGHT 在 01dfaa10 上的实测；E16x 本次实跑通过）
- patch_census：| 合计 | 78 | 28 | 9 | 264 | 128 | 45 | 11 |
- impact_scan：可比 8079 个，预测外 0 处
- fuzz：种子 1038332003，健全性缺陷 0/0

## 任务告知与需留意事项

- G-36/G-46/G-49～G-52 均已整条验收，G-05 的 S2.8 目标四卷子项已验收并由 ZERO_DEBT_VOLUMES 锁死五维全 0，但四卷外旧卷仍存 5 处混写块（D3=13, D3f=26）留待后续专题清收。
- registry.gen.ts 不生成运行期故障名的 status 列，已在 diagnostics/run_tests.ts 新增 #3 测试直接断言 reg.panics 状态列，并通过导出副本撤回变异刀 2 实证拦截 ARENA_STALE_ACCESS 回退有效。
- 代码仓内 TEMP(Txx) 已清零（0 处），全仓仅余 1 处早期历史注释 TEMP(D78 待验收线登记) 属阶段 4 外部函数桩（非在用 Txx）。
- 按第 0 步核对补充范围护栏，本单未改 next/10 与内建蓝图 @builtin stage，next/10 中 Arena 族条目仍标 vnext 一事留待另开后续单统一处理。
- 新登记 🔴 D381（基线既有，范围外，不计入本单）：`new gc` 构造以及函数体内局部 `gc`/`gc?` 类型标注的内层为视图结构体时漏报 E0203；`Vec` 切片和 `new stack` 切片都能经 gc 对象逃逸，运行期报 STALE_REF。它归属 gc 域（next/03），不影响三卷升格，但合入后“全仓开放 🔴 Major = 0”不再成立，Wave 3 出口文书和 MEMORY.md §1 需要更正，建议在 M0.2.3 C99 开工前清零。
- 新登记 G-55：next/07 §2 第 4 条仍写“结果 []T、arena 内 Vec（next/04 §8.2）”，与同卷 mut []T 和已废止的 §8.2 不一致；建议随 v0.2 净版重排一并改正。
- s2_closure_execution_plan.md §6.1 和 s2_8_promotion_plan.md 的状态行应改为“✅ 已验收”，MEMORY.md §1 也要同步，但这两处不在验收线可写范围，需由 Wave 3 出口核对或主控收口时补改。
- 门禁覆盖面提醒：三卷卷首成熟度和 specs/README.md §2 状态栏回退为“候选”时，没有任何门禁会变红（M5）；如需锁死，可另开工具单，让 spec_audit 核对“码状态现行 ⇒ 归属卷现行”。
- next/10 中 Arena 族条目仍标 vnext，按范围护栏本单未改，需另开后续单处理 @builtin stage 和 builtin-sync。
- 三卷码的大量 spec_corpus 语料头仍带 `// vnext: true`；升格后这些特性已无 E0109 门禁，这个标记无害但已名不副实，可在语料整理时清理。
- 交接单点名的 G-05/G-36/G-46/G-49～G-52 与 D335/D337/D338/D339/D342 只做了核验，它们已由各自报告标为已验收，本次不重复追加状态轨迹；本单没有落地提案。

## 流程摩擦

- 【流程摩擦·claude-acceptance·独立验收与对齐基准】交接单“验收线核查要点”第 3 条要求验收线把 s2_closure_execution_plan.md §6 和 s2_8_promotion_plan.md 的状态改为“✅ 已验收”，但验收线可写范围（accept_rules.ts 与编排提示词）不含 docs/plan/；实际未改这两处，已在报告 §7 和交接单验收结论中写明，交给波次出口或主控收口补改。
