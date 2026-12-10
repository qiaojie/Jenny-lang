# T-20261211-plan-archive-and-revision 任务日志

- **任务 ID**：`T-20261211-plan-archive-and-revision`
- **执行方**：`agy-code`（用户当面派发手动单）
- **日期**：2026-12-11
- **依据**：[`docs/rules/archive_sop.md`](../../rules/archive_sop.md) §2

## 1. 归档动作（共 10 份）

经 `node compiler/tools/docs_links.ts --move` 移入 `docs/plan/archive/` 并改写全仓引用（`docs/design/archive/` 零触碰）：
1. `2026-12-07_m0_2_3_c99_backend_plan.md`（`M0.2.3` 与 `v0.2.0` 已发布）
2. `2026-12-08_c99_3_remediation_plan.md`（`C99-P0/P1a/P1b → C99-3` 已验收）
3. `2026-12-09_compiler_refactoring_and_v0_3_mine_clearing_plan.md`（`Ref-0`～`Ref-4b` 8/8 已验收）
4. `2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md`（`A1/A2/B` 已验收，门禁已由 `Std-Found-3` 升级）
5. `2026-11-28_orchestrator_std_extension_plan.md`（`Orch-Std-1`～`4` 已验收，真值同步至 `agent_orchestrator_design.md`）
6. `2026-11-28_phase1_std_construction_plan.md`（已被 `2026-12-08_std_foundation_remediation_plan.md` 接管取代）
7. `2026-11-20_compiler_stage_retrospective_and_risk_guide.md`（历史阶段复盘，对应阶段已全线收官）
8. `2026-11-28_ai_coding_skill_and_trial_plan.md`（先导短计划，已由 G4a 与 `Std-Found-5` 后续验收吸收）
9. `vnext_domain_maturation_plan.md`（同步域已闭环，阶段 4 已由 `P-02 v3.2`/`M0.3.1` 接管，余留 4 项远期事项移交 `next_full_implementation_plan.md` `v3` §5.2）
10. `next_full_implementation_plan_v2.md`（原 `v2` 总计划快照归档）

## 2. 现行计划修订（6 份）

- `docs/plan/next_full_implementation_plan.md`：升格 `v3`（更新 2026-12-11 真值源实测基线、§4 切换为 `v0.3` 双主线、§5.2 承接原 `vnext_domain_maturation_plan.md` 全部 4 项远期事项）
- `docs/plan/2026-12-01_std_modules_and_interfaces_plan.md`：升格 `v4`（按第一批组 A～D / 第二批 `M0.3.1` 后两批重排，对齐 `P-40`/`P-42`/`P-06 v2`、泛型 `std.math`、`dedup_in_place` 与 `R-Std-1`～`7`）
- `docs/plan/2026-12-06_p02_p39_m0_3_1_landing_plan.md`：刷新阶段 I 前置 100% 清零，直抵 `FFI-1` 起跑线
- `docs/plan/archive/2026-12-08_std_foundation_remediation_plan.md`：第一阶段 `Std-Found-1`～`5` 6/6 收官，切入第二阶段组 A `.jni` 人工共创冻结
- `docs/plan/2026-11-28_ai_model_training_master_plan.md`：升级 `v3.1`，阶段 1A 对齐人工冻结 `.jni` + `frozen_jni` 盲写 `.jn`
- `docs/plan/todo.md` + `MEMORY.md` §1：同步波次 2、`v0.2.0` 与现行双轨焦点

## 3. 实测验证

- `node compiler/src/jenny.ts grammar-check` / `diag-check`（144 码 / 28 别名 / 27 panic 名）/ `attr-check`（11 属性）/ `builtin-check`（57 类 / 3 错误 / 50 常量 / 658 方法）：均退出码 0，零漂移
- `node compiler/tools/docs_audit.ts`：退出码 0（`AGENTS.md` 5.7 KB、`MEMORY.md` 18.9 KB、`MEMORY.md` §1 4.3 KB、核心文档失效链接 0/272、待归档计划无）
- `docs/design/archive/`：零改动
