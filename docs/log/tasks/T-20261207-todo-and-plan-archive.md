# 任务日志：T-20261207-todo-and-plan-archive

> **任务**：按 [`archive_sop.md`](../../rules/archive_sop.md) §2 整理 `docs/plan/` 目录（归档 17 份已完成/已取代计划至 `docs/plan/archive/`）并重构精简 [`docs/plan/todo.md`](../../plan/todo.md)
> **分支与提交**：`develop`（`docs(archive)` 提交 `b2edd941`）
> **状态**：✅ 自检通过（纯文档归档与索引整理，零代码语义改动，`docs/design/archive/` 零触碰）

---

## 1. 归档清单（17 份 → `docs/plan/archive/`，经 `docs_links.ts --move` 同步改写全仓引用）

1. `2026-11-24_p35_landing_plan.md`（P-35 落地计划，Wave 1 已验收）
2. `2026-11-26_wave2_gc_readiness.md`（Wave 2 GC 排雷，Wave 2 已出口验收）
3. `2026-11-27_wave1_tail_hardening_plan.md`（Wave 1 尾部加固方案，全部验收或转切片 C 收官）
4. `2026-11-28_d301_tree_only_host_ruling.md`（`D301` 裁定单，已验收合入）
5. `2026-12-02_spec_archive_and_clean_rewrite_plan.md`（`v0.2` 规范归档与净版重排 4 步方案，全线验收）
6. `2026-12-05_regress_efficiency_batch1_plan.md`（回归提速 Batch 1，已验收）
7. `2026-12-06_regress_efficiency_batch2_plan.md`（回归提速 Batch 2，已验收 `2cb891ca`）
8. `2026-12-06_orch_verify_and_cache_plan.md`（编排器 `verify` RPC 与双树缓存方案，已验收 `50cbcd49`）
9. `dropeff_inference_design.md`（`D133` DropEff 推导设计卡，已验收 `6f53a97c`）
10. `m2b_reference_execution_semantics.md`（M2b 参考执行语义方案，R1–R5 已收官）
11. `s2_3_2_arena_jrt_design.md`（`S2.3-2` Arena `jrt` 结构设计卡，已验收）
12. `s2_6_lower_layer_design.md`（`S2.6` 共用降级层结构设计卡，已验收）
13. `s2_8_promotion_plan.md`（`S2.8` 升格计划，`S2.8-0`～`Z` 全线验收）
14. `s2_closure_execution_plan.md`（`S2` Wave 0～Wave 3 收官计划，全四波次已验收）
15. `slice_c_inference_engine_design.md`（切片 C 局部双向约束求解器设计卡，`C-1`～`C-4` 全线验收）
16. `spec_clean_outline_and_mapping.md`（正式规范净版大纲与映射表，`Spec-Clean-0`～`Cutover` 全线验收）
17. `stage2_proposal_integration_plan.md`（阶段 2 提案并入计划，已完成/由 `P-36` 承接）

### 留在 `docs/plan/` 顶层的 12 份活跃文档

`todo.md`、`next_full_implementation_plan.md`、`2026-12-07_m0_2_3_c99_backend_plan.md`、`2026-12-06_p02_p39_m0_3_1_landing_plan.md`、`2026-11-28_ai_model_training_master_plan.md`、`2026-11-28_phase1_std_construction_plan.md`、`2026-12-01_std_modules_and_interfaces_plan.md`、`2026-11-28_orchestrator_std_extension_plan.md`、`2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md`、`2026-11-28_ai_coding_skill_and_trial_plan.md`、`vnext_domain_maturation_plan.md`、`2026-11-20_compiler_stage_retrospective_and_risk_guide.md`。

---

## 2. `docs/plan/todo.md` 重构摘要

- 体积从 **90.8 KB** 精简至约 **13 KB**，重组为 5 节：
  1. **当前主线马上要做**（红牌清零单 → `P-40` 32 位哈希 → `M0.2.3` `C99-0`/`2a`/`2b`/`3` → `v0.3` `M0.3.1`）；
  2. **并行线：AI 编码、`std_factory` 与 `std` 第一阶段**（`Orch-Std-4` Pilot → `Wave 1A` → Skill 收口 → `jenny query` 评审 → 工具链增强 → `Orch-Pkg-5`）；
  3. **工具与规范小单**（`--gc-fault` 选开档、`Spec-Clean-Cutover` 后续 ①②）；
  4. **主线外清债池与远期待定**（核对 `compiler.md` 与 `spec_gap_ledger.md` 保留全部开放项，剔除已关闭/已排入主线项）；
  5. **已完成里程碑索引**（按时间倒序保留关键提交、报告与归档计划链接）。

---

## 3. 实测验证结果

| 检查项 | 命令 | 实测结果 |
| :--- | :--- | :--- |
| 核心文档体积、链接与待归档计划审计 | `node compiler/tools/docs_audit.ts` | **退出码 `0`**，失效链接 **0 个**（243 个文件），**可能待归档的计划：无** |
| `todo.md` 失效链接专项检查 | `node compiler/tools/docs_links.ts \| Select-String "todo\.md"` | **0 命中** |
| 只读归档区保护检查 | `git status -s -- docs/design/archive/` | **0 改动** |
| Git 钩子（含 `preflight` 第 3/7 项与提交标记校验） | `git commit` (`b2edd941`) | **一次通过** |
