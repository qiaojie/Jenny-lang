# T-20261202-slice-c-solver-design 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261202-slice-c-solver-design.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261202-slice-c-solver-design
- 工作分支：orch/T-20261202-slice-c-solver-design；最新提交：fd5c24f5
- 当前阶段：MERGED（已并入 develop）；返工 2 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 1h20m（Agent 1h8m + 测试 12m44s）；消耗：agy 1.66M · claude 14.30M ($8.85)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-12-02 15:21:26 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-12-02 15:21:28 +09:00 | PENDING | PREPARE | 依赖已进入 develop，交接单就位 |
| 2026-12-02 15:21:29 +09:00 | PREPARE | IMPLEMENTING | 建好 orch/T-20261202-slice-c-solver-design 与独立 worktree，本单不需要第 0 步 |
| 2026-12-02 15:42:13 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 420a8876 |
| 2026-12-02 15:42:24 +09:00 | PREFLIGHT | ACCEPTING | preflight 通过（按批次开关跳过全量 regress），已推送 orch/T-20261202-slice-c-solver-design |
| 2026-12-02 15:52:26 +09:00 | ACCEPTING | BLOCKED_HUMAN | Agent 上报 NEED_HUMAN（SPEC_RULING）；决策单 docs/orchestrator/batches/B-20261202-slice-c-solver-design/decisions/T-20261202-slice-c-solver-design_Q1.md |
| 2026-12-02 17:31:31 +09:00 | BLOCKED_HUMAN | IMPLEMENTING | 决策 Q1：选 A，续跑（→ IMPLEMENTING）；两处都按规范和一致性改正 |
| 2026-12-02 17:43:42 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 07979496 |
| 2026-12-02 17:50:03 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261202-slice-c-solver-design |
| 2026-12-02 17:54:17 +09:00 | ACCEPTING | BLOCKED_HUMAN | 返工熔断（验收线判定不宜自动续返工（doc_fix）：两轮问题都出在设计卡对“null 与）；决策单 docs/orchestrator/batches/B-20261202-slice-c-solver-design/decisions/T-20261202-slice-c-solver-design_Q2.md |
| 2026-12-02 18:05:16 +09:00 | BLOCKED_HUMAN | IMPLEMENTING | 决策 Q2：选 A，续跑（→ IMPLEMENTING）；按复核报告修好 ?null 与数值字面量合流规则并手推 r01-r10/s01-s04；删掉 S-4 保持现行 2 条 E0345，不扩大范围 |
| 2026-12-02 18:21:10 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 bb048bf8 |
| 2026-12-02 18:27:37 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261202-slice-c-solver-design |
| 2026-12-02 18:32:18 +09:00 | ACCEPTING | BLOCKED_HUMAN | Agent 上报 NEED_HUMAN（SPEC_RULING）；决策单 docs/orchestrator/batches/B-20261202-slice-c-solver-design/decisions/T-20261202-slice-c-solver-design_Q3.md |
| 2026-12-02 18:35:21 +09:00 | BLOCKED_HUMAN | ACCEPTING | 决策 Q3：选 A，续跑（→ ACCEPTING）；本单收尾并批准 D349 按规范改正 |
| 2026-12-02 18:36:32 +09:00 | ACCEPTING | MERGED | 独立验收通过（PASS_WITH_NOTES），已合入本地 develop（0c416d2d，未推送） |

## 主控实测

- 预检分步耗时：preflight 6s · regress 6m15s · regress --catalog 0s；合计 6m21s
- skip_regress：开关失效：skip_regress 已打开，但改动触及回归输入（19 个：docs/ledger/compiler.md、docs/design/archive/v0.2-acceptance-probes/2026-12-02_slice_c_solver_design_acceptance_probes/d347_generic_null_cmp.jn、docs/design/archive/v0.2-acceptance-probes/2026-12-02_slice_c_solver_design_acceptance_probes/d348_shell_cast_recv.jn、docs/design/archive/v0.2-acceptance-probes/2026-12-02_slice_c_solver_design_acceptance_probes/rework/r01_null_int_coal.jn、docs/design/archive/v0.2-acceptance-probes/2026-12-02_slice_c_solver_design_acceptance_probes/rework/r02_int_null_coal.jn…），照常跑全量
- preflight：退出码 0；regress 44/44；catalog 一致
- formal：preflight 第 9 项：未触及 formal/ 触发路径，跳过
- 验收事实分步耗时：导出待验树 1s · regress --catalog 0s · 导出基准树 1s；合计 2s
- regress --full --with-cli：（批次开关 skip_regress：改动 6 个文件都不在回归输入范围，主控未跑 42 项与 E16x）

## 任务告知与需留意事项

- r15-s4-accepted 标签在本仓库实测存在（9a19db58 → 3acaaf60，代码同 8b6fb48b），设计卡 A.3 已直接基于该标签实测 patch_census。
- SH/ 控制流矩阵在 B2b 补入 8 个浮点族接受格后实测为 88 格全绿（源码注释仍写 80 格）。
- 候选台账中 D295 已随 G-41 验收待归档；D250 在 HEAD 上跑原探针已全报预期 E0340（疑由 post_inst.ts 顺手根治），建议后续核实关账。
- A.5 实测确认 D282、D331、D327 三条 TyCoverageError 崩溃与本重构同根，建议随切片 C 一并关闭，避免另开小单重复修。
- 刚合入的 S2.8-0 盘点方案在 Q1–Q4 取推荐方案时零编译器前端改动，设计卡 D.3 推荐切片 C 与 S2.8 并行推进以缩短 C99-0 关键路径。
- 用户决策 Q1 选 A 两项改正已落入预期差异白名单：S-3（s03 壳内元组+浮点合流 E0345→E0313）归 C-2，S-5 / D347（比较位泛型 null 实参误收→E0345）归 C-3。
- A.5 同根关闭清单随 D347（C-3）与 D348（C-2，CastExpr 四壳接收者 TyCoverageError）加入由 6 条更新为 8 条（D41/D139/D308/D282/D331/D327/D347/D348），严禁为这 5 条衍生项另开小单重复修。
- 已在 C-3 预期差异白名单预先注记不同根 D318 的语句位预警：C-3 落地后 D318 语句位可能由 TyCoverageError 转为失败关闭 E0348，实施时须单独核对且不关闭 D318。
- 纯文档返工未修改台账（D347/D348 已由首轮验收 3f5c29e5 登记在 docs/ledger/compiler.md，待 C-2/C-3 代码实施后关闭）；D250 实测已修与 D295 待归档同首轮告知项。
- 按 Q2 选 A 已彻底删除未经批准的 S-4 条数收敛，C-2 白名单收口为 3 项（S-3、D327、D348），明确 s04 保持现行 2 条 E0345。
- C-1 求解器单元测试（tests/sema/solver_tests.ts）与撤回刀 M1-3 已明确要求覆盖 rework/r01～r10 与 s01～s04 全部 14 格约束模型，确保 ?opt_int/?opt_float 无自然型门控不退化。
- 已在 C-3 白名单第 4 项、§3.5 与任务日志修正 D318 描述为“类型集形参上的用户 impl 关联函数 T.mk(...)”，并在 C-2 白名单修正 d348 探针名为 d348_shell_cast_recv.jn。
- 纯文档返工未修改台账（D347/D348 轨迹已由验收线 fe95f45c 补记，本单零源码改动）。
- 切片 C 预期差异白名单按用户 Q1/Q3 共 3 项按规范改正（S-3 改报 E0313、D347 改报 E0345、D349 改报 E0313），起草 C-2 时须把 D349 补进设计卡封闭清单与白名单。
- HEAD 的级联条数细节（含 a3）由 C-2 的 solver_diff 零差异门禁兜底，C-2 第 0 步须复跑验收探针目录 rework/、rework2/。
- 切片 C 实施完成时应关闭 9 条台账：D41、D139、D308、D282、D331、D327、D347、D348、D349；本单是设计卡，对这些条目均未追加“已验收”。
- D349 状态轨迹已补记用户 Q3 裁定（随 C-2 关闭）；D347、D348 仍开放。
- 拆单（C-1～C-4）与实施窗口（与 S2.8 并行，还是排在 S2.8 之后）尚待用户确认，确认后再起草实施单。

## 流程摩擦

- 【流程摩擦·claude-acceptance·独立验收与对齐基准】交接单“验收线评审要点”要求报告写到 docs/tests/<日期>_slice_c_solver_design_review.md，验收提示词固定为 docs/tests/2026-12-02_slice_c_solver_design_acceptance.md，两处口径冲突；本线按提示词（编排器收单口径）落盘。
