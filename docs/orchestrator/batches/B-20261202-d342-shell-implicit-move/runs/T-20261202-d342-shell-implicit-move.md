# T-20261202-d342-shell-implicit-move 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261202-d342-shell-implicit-move.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261202-d342-shell-implicit-move
- 工作分支：orch/T-20261202-d342-shell-implicit-move；最新提交：414c2b79
- 当前阶段：MERGED（已并入 develop）；返工 0 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 1h36m（Agent 1h23m + 测试 12m53s）；消耗：agy 803.7k · claude 12.35M ($6.21)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-12-03 01:56:24 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-12-03 01:56:26 +09:00 | PENDING | PREPARE | 依赖已进入 develop，交接单就位 |
| 2026-12-03 01:56:27 +09:00 | PREPARE | STEP0_IMPL | 建好 orch/T-20261202-d342-shell-implicit-move 与独立 worktree，先做第 0 步 |
| 2026-12-03 02:18:24 +09:00 | STEP0_IMPL | BLOCKED_HUMAN | Agent 上报 NEED_HUMAN（SCOPE_CHANGE）；决策单 docs/orchestrator/batches/B-20261202-d342-shell-implicit-move/decisions/T-20261202-d342-shell-implicit-move_Q1.md |
| 2026-12-03 02:19:37 +09:00 | BLOCKED_HUMAN | STEP0_IMPL | 决策 Q1：选 A，续跑（→ STEP0_IMPL）；按推荐 |
| 2026-12-03 02:21:03 +09:00 | STEP0_IMPL | STEP0_REVIEW | 第 0 步已提交 191bd91f 并推送 |
| 2026-12-03 02:25:22 +09:00 | STEP0_REVIEW | IMPLEMENTING | 第 0 步核对 PASS_WITH_NOTES，补充追加进交接单，直接进编码 |
| 2026-12-03 03:06:53 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 d21a71c7 |
| 2026-12-03 03:11:49 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261202-d342-shell-implicit-move |
| 2026-12-03 03:39:43 +09:00 | ACCEPTING | MERGED | 独立验收通过（PASS_WITH_NOTES），已合入本地 develop（6f66985f，未推送） |

## 主控实测

- 预检分步耗时：preflight 1m19s · regress 3m33s · regress --catalog 0s；合计 4m52s
- preflight：退出码 0；regress 45/45；catalog 一致
- formal：验收：未触及 formal/ 触发路径，跳过
- 验收事实分步耗时：导出待验树 0s · E16x 交叉校验（--full --with-cli） 6m33s · regress --catalog 0s · 导出基准树 1s · patch_census 0s · impact_scan 1m8s · fuzz 18s；合计 8m
- regress --full --with-cli：45/45（42 项复用 PREFLIGHT 在 dddfcf93 上的实测；E16x 本次实跑通过）
- patch_census：| 合计 | 69（+2） | 27 | 9 | 276（-1） | 125 | 41 | 10 |
- impact_scan：可比 7382 个，预测外 0 处
- fuzz：种子 684224001，健全性缺陷 0/0

## 任务告知与需留意事项

- 语句丢弃位 catch 对 UniqueMove 具名绑定缺 own 静态报 E0211（E0211-N105），补齐 (own r) catch _ { own r2 }; 后正常运行 0 违例（E0211-P21），void ! E 与 i64 ! NErr 不受影响。
- 同步更新了 compiler/tests/sema/run_tests.ts:825-875 中 2 条早期 M1 ?? return/break/continue 夹具（原夹具直接把只读 heap? Node 无 own 传入 ??，属 D342 漏洞形态），改用 own x / i64? 后保持原测试意图并恢复 E9 全绿。
- && / || 逻辑短路分支强制 effDest="discard" 后不再向 D133 tmps 登记布尔分支 fwd 项，不影响析构记账；?? 真短路分支同步修复 (own o) ?? (own r2) 的 D133 E0204 漏报与 return if 双边/臂内局部返还的 2 处 E0204 误报。
- 第 0 步外围审计新登记的 4 项基线独立 🔴 Major 台账 D359～D362（PropagateExpr、gen.ts 无分号嵌套丢弃块尾、val 解构临时、catch 栈 dyn 临时）未混入本单，请单独高优排期。
- 新登记台账 D363（🟡 Minor，基线既有，与本单根因独立）：控制流壳臂尾的 *p（p: heap fn）绕过附录 C R3，漏报 E0205；merge-base 基线同样漏报，参考执行未观测到违例。
- 实施方第 0 步登记的 D359～D362（🔴 Major ×4，基线既有）仍为开放，需另单高优排期。
- 门禁覆盖面提醒：&&/|| 强制丢弃（isLogicBin）只有 E9 的 multi_left_chain 一条单测锁住，R4 E0322 去重只由 ownership_tests 精确计数锁住；isLogicBin 用源节点 BinaryExpr 判别，以后 IR 给 branch 加判别字段时可以替换。
- 口径补记（Q1=A）：catch 成功边在任何位置都要显式 own（含 return r catch … 与语句位 r catch _ { r2 };），return 位的 catch 臂尾免写 own；void ! E 与 i64 ! E 的 catch 不受影响。
- 顺带收益：return 壳各路径都返回同一拥有绑定时，基线误报的 E0204 已消除（H33、E0204-P35），单边移出仍准确报 E0204。

## 流程摩擦

- 【流程摩擦·agy-code·第 0 步：写设计卡】交接单 T-20261202-d342-shell-implicit-move.md / §用户已定第 2 条要求 return 位 catch 成功边免写 own 且 §3 禁止修改 gen.ts / 实测 gen.ts:4212-4213 对 CatchExpr.inner 恒发 rt.use 复制导致两条要求互斥且放行必现 [UAF] / 已在第 0 步写明实测证据并挂 Q1 触发 NEED_HUMAN 请用户拍板。
- 【流程摩擦·claude-acceptance·独立验收与对齐基准】验收 SOP §3 五维探针表第 2 维要求构造 use pkg.{Item as Alias}，但现行文法 ImportDecl 没有 as 重命名，导入写法也是 import 而不是 use；第 4 维的局部遮蔽在 Jenny 里本身会报 E0316。验收线改用 type 别名承担重命名，遮蔽探针在带 E0316 的前提下比较遮蔽版和改名版结论是否一致。
