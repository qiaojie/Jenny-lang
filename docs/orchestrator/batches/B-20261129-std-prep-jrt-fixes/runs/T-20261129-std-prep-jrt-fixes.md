# T-20261129-std-prep-jrt-fixes 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261129-std-prep-jrt-fixes.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261129-std-prep-jrt-fixes
- 工作分支：orch/T-20261129-std-prep-jrt-fixes；最新提交：01e8972e
- 当前阶段：MERGED（已并入 develop）；返工 1 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 1h29m（Agent 55m19s + 测试 34m5s）；消耗：agy 932.9k · claude 8.16M ($4.67)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-11-29 03:22:34 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-11-29 03:22:36 +09:00 | PENDING | PREPARE | 依赖已进入 origin/develop，交接单就位 |
| 2026-11-29 03:22:37 +09:00 | PREPARE | STEP0_IMPL | 建好 orch/T-20261129-std-prep-jrt-fixes 与独立 worktree，先做第 0 步 |
| 2026-11-29 03:37:32 +09:00 | STEP0_IMPL | STEP0_REVIEW | 第 0 步已提交 d52a1dd0 并推送 |
| 2026-11-29 03:39:05 +09:00 | STEP0_REVIEW | IMPLEMENTING | 第 0 步核对 PASS_WITH_NOTES，补充追加进交接单，直接进编码 |
| 2026-11-29 04:01:02 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 6b39af75 |
| 2026-11-29 04:07:07 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261129-std-prep-jrt-fixes |
| 2026-11-29 04:26:11 +09:00 | ACCEPTING | IMPLEMENTING | 验收要求返工（第 1 轮）：验收线退回 |
| 2026-11-29 04:35:01 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 30fb1d90 |
| 2026-11-29 04:39:37 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261129-std-prep-jrt-fixes |
| 2026-11-29 04:52:28 +09:00 | ACCEPTING | READY_TO_MERGE | 独立验收通过（PASS_WITH_NOTES），终态已推送 orch/T-20261129-std-prep-jrt-fixes |
| 2026-11-29 11:45:33 +09:00 | READY_TO_MERGE | MERGED | status 核对已合入 origin/develop，已自动清理 worktree 与锁 |

## 主控实测

- preflight：退出码 0；regress 42/42；catalog 一致
- formal：验收：未触及 formal/ 触发路径，跳过
- regress --full --with-cli：42/42
- patch_census：| 合计 | 57 | 23 | 7 | 281 | 114 | 39 | 9 |
- impact_scan：可比 6617 个，预测外 0 处
- fuzz：种子 1018516002，健全性缺陷 0/0

## 任务告知与需留意事项

- 新登记规范缺口台账 G-47（.jni jenny_test 单行断言 => err(...) 操作数的静态校验规则与诊断码未定，本单不新增静态诊断，仅对多余路径段在运行期失败关闭判 fail）
- D323 实测补充并根治了基线的用户错误变体假阳性（如 => err(MyErr.Other) / => err(MyErr.Nope) 此前因 nomName 丢弃变体名被误放行，修复后均正确判 fail）
- D323 同触点连带修复（SOP §4.3，第 0 步核对已同意）：emitAssert 改用 gplace 并将 unwindTo/stackRestore 提前至 TestFail 抛出之前，消除含拥有载荷错误与拥有期望值在通过和失败两条路径上的 LEAK
- D322 对照确认 handle 族与 gc 族 10 格全部已 pass、无遗留字典缺陷；jrt.ts 中 layoutOfName/typeId 的 arena 分支仅为无 typeQuery 时的兜底，以 sema/type_id.ts 为唯一真值
- D324（🔴 Major，基线既有、范围外，首轮已登记）仍开放：以 .jni 为入口的 check/run 不检查配对 .jn 的函数体，需排期修复。
- D323 修复纠正了基线上 => err(E.其他变体) 的假阳性，历史上误 pass 的同类蓝图断言在新口径下会变 fail，属纠正。
- G-47（err(...) 操作数的静态校验规则未定）仍开放，多余路径段目前只在运行期判 fail。
