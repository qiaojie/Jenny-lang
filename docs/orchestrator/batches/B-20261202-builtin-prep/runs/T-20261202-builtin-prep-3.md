# T-20261202-builtin-prep-3 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261202-builtin-prep-3.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261202-builtin-prep
- 工作分支：orch/T-20261202-builtin-prep-3；最新提交：f046c305
- 当前阶段：MERGED（已并入 develop）；返工 1 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 2h20m（Agent 2h1m + 测试 19m）；消耗：agy 2.46M · claude 24.30M ($10.85)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-12-03 02:02:01 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-12-03 14:13:22 +09:00 | PENDING | PREPARE | 依赖已进入 develop，交接单就位 |
| 2026-12-03 14:13:23 +09:00 | PREPARE | STEP0_IMPL | 建好 orch/T-20261202-builtin-prep-3 与独立 worktree，先做第 0 步 |
| 2026-12-03 14:31:41 +09:00 | STEP0_IMPL | STEP0_REVIEW | 第 0 步已提交 937c9cc5 并推送 |
| 2026-12-03 14:36:23 +09:00 | STEP0_REVIEW | IMPLEMENTING | 第 0 步核对 PASS_WITH_NOTES，补充追加进交接单，直接进编码 |
| 2026-12-03 15:43:49 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 12cccee5 |
| 2026-12-03 15:48:00 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261202-builtin-prep-3 |
| 2026-12-03 16:11:46 +09:00 | ACCEPTING | IMPLEMENTING | 验收要求返工（第 1 轮，→ IMPLEMENTING）：验收线退回 |
| 2026-12-03 16:22:08 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 9fe2039a |
| 2026-12-03 16:26:16 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261202-builtin-prep-3 |
| 2026-12-03 16:33:56 +09:00 | ACCEPTING | MERGED | 独立验收通过（PASS_WITH_NOTES），已合入本地 develop（c30b331a，未推送） |

## 主控实测

- 预检分步耗时：preflight 55s · regress 3m9s · regress --catalog 0s；合计 4m4s
- preflight：退出码 0；regress 45/45；catalog 一致
- formal：验收：未触及 formal/ 触发路径，跳过
- 验收事实分步耗时：导出待验树 0s · E16x 交叉校验（--full --with-cli） 4m20s · regress --catalog 0s · 导出基准树 0s · patch_census 0s · impact_scan 51s · fuzz 11s；合计 5m24s
- regress --full --with-cli：45/45（42 项复用 PREFLIGHT 在 d2146618 上的实测；E16x 本次实跑通过）
- patch_census：| 合计 | 69 | 27 | 9 | 275（-1） | 125 | 41 | 11（+1） |
- impact_scan：可比 7653 个，预测外 0 处
- fuzz：种子 598707007，健全性缺陷 0/0

## 任务告知与需留意事项

- 全仓 impact_scan 实测 expected_new_reject 9/9 与 expected_new_accept 5/5 与第 0 步完全一致，另在 other_change 检出 4 份原本即含错误的历史只读探针/v2.0 归档文件（widen_closure.jn、b13_closure_mut_capture.jn、u19_trait_default_self.jn、library/archive/v2.0_std/slice/sort.jn），均精确对应本单设计卡项，已透明补列至 impact-predict expected_other_change；library/builtin、library/std、benchmarks 与存量 spec_corpus 为 0 预测外变化。
- 按核对补充 #2c：因 for 元素借用统一对源根打 !ef（core/02 §4.4 & core/03 §3.2），var s = v.as_slice(); for x in v { s[0] = x }（含 i64 元素）现统一报 E0202，已固化为 E0202-N128.jn 与 exec_tests #180，全仓活跃代码与存量语料 0 新增拒绝。
- 按核对补充 #8：.jnsum（flow_summary.ts）目前不序列化 FlowImpl 的 ro/ef 标记，且当前无消费方，未来接通跨包 .jnsum 消费时须补齐序列化。
- 纳入两项满足 SOP §4.3 门槛的同触点连带修复（均为根本解决）：decl_check/{check,post_inst,unprovable}.ts 支持泛型 mod.fn 作函数值（next/01 §3.4）；ownership_checker.ts fn[mut] 捕获补 checkFrozen（core/02 §4.6）。
- AF1 保持观察中（已落地 as_mut_slice 与 E0106 fixRecipe，待 Orch-Std-4/Wave 1A 遥测复盘）；BI1 保持开放（待 Wave 1A 落地扩展 Trait）；D351 不在本单交接范围内保持开放。
- 首轮任务日志 FC-4 与 D335 台账轨迹中“跨函数覆盖”表述已按实补正（D335 仅追加返工更正子项，不改既有轨迹），现由 E0202-N132/N133/N134、E0207-P37 及撤回变异 M6(V2)/M7(V2b) 锁死。
- 基线既有缺陷 D367、D368 与 D351 均不在本单返工范围内，保持开放留待后续单。
- D367（🔴 Major，基线既有，仍开放）：同源只读切片与 mut 切片作两个形参传入同一调用可致 [STALE_REF]，需用户裁定调用点规则（与 D233 Q1=A 多切片口径相关）后排期，不计本单。
- D368（🟡 Minor，基线既有，仍开放）：用户下标算符宿主上复合赋值 s[i] op= v 运行期不回写。
- 台账 D351 的排期写的是随 Builtin-Prep-3，但本单交接单没有点名，实施方也未处理，仍开放，需要重新排期。
- 本单让“从只读切片形参返回 r[0].as_slice()”这种写法由基线误拒 E0207 变为合法，已由 E0207-P37 锁住；surface/03 里 SlotBuf 迭代那一句已改为与 P-23 既有裁定一致。
- 按交接单要求，AF1 维持“观察中”、BI1 维持开放，本轮都没有改状态。

## 流程摩擦

- 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单完成标准第 5 条要求跑 `preflight --base origin/develop`，但编排提示词写的对照基准和 acceptance_sop §2.3 用的都是 `--base develop`，口径不一致；核对线未改动，交实施方按编排器实际基准执行。
