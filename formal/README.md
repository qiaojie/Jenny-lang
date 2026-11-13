# `formal/` —— Jenny 核心内存模型 Lean 4 形式化验证原型

本目录是 Jenny 语言核心内存安全公理（[`core/00`](../docs/design/specs/core/00_memory_model.md) ～ [`core/03`](../docs/design/specs/core/03_views_and_origin.md)）的 **Lean 4（`v4.35.0`）机器检查健全性证明与可执行测试原型**，遵循**零 `sorry`、零自定义 `axiom`** 铁律。

## 1. 模块布局

| 文件 | 对应规范 | 内容摘要 |
| :--- | :--- | :--- |
| [`JennyCore/Types.lean`](./JennyCore/Types.lean) | [`core/01`](../docs/design/specs/core/01_types.md) §2、`A12` | 核心类型族 `Ty`、四谓词（`IsView` / `NeedsDrop` / `UniqueMove` / `SharedValue`）正交引理、参数三态落点 `paramLanding`、视图禁上堆封堵定理 `box_wf_seals_view` |
| [`JennyCore/Runtime.lean`](./JennyCore/Runtime.lean) | [`core/00`](../docs/design/specs/core/00_memory_model.md) §10.2 | 堆块状态 `BlockState`、五类物理内存故障 `MemoryFault`（`useAfterMove` / `useAfterFree` / `doubleFree` / `danglingViewRead` / `typeConfusion`）、核语言 `evalExpr` 与 `execStmt` |
| [`JennyCore/Static.lean`](./JennyCore/Static.lean) | [`core/02`](../docs/design/specs/core/02_ownership_and_borrowing.md)、[`core/03`](../docs/design/specs/core/03_views_and_origin.md) | 诊断码 `DiagCode`、`σ` 五态自动机、`OriginToken` 演算、核验证器 `verifyCoreFn`、前端自动织入器 `compileFn`（`ReservedMut`、覆写三步、`φ-Join` 补齐 `dropSlot`、LIFO 两阶段出口） |
| [`JennyCore/Soundness.lean`](./JennyCore/Soundness.lean) | $\Omega_1 \land \Omega_2 \land \Omega_3$ | 全局存储不变式 `StoreInv`、9 步微转移守恒引理、`verifyExpr_sound`、`verifyStmt_sound`、`verifyCoreFn_sound`、`compileFn_sound` 与无参推论 `closed_compileFn_sound` |
| [`JennyCore/Examples.lean`](./JennyCore/Examples.lean) | 正反例语料对照 | 8 组正例（`VerifiedFn` + 安全定理实例化 + 堆快照零泄漏验证）与 9 组反例（静态诊断拦截 + 绕过检查器的裸 Core 故障对照） |
| [`JennyCore/Predicates.lean`](./JennyCore/Predicates.lean) | [`next/00`](../docs/design/specs/next/00_syntax_and_control_flow.md) §1.7.1、[`next/02`](../docs/design/specs/next/02_concurrency_and_fiber.md) §5.1、P-20 §3.4 / 附录 F | 阶段 2 类型构造器（含 `T ! E`）、K-2 八谓词、独立规约谓词 `ForbiddenAt`/`Forbidden` 与组合矩阵完备性/诊断精确性、擦除载体与六类受控出口值级 `DropEff`、投影权限与嵌套可空 `E0302`；定理 `k2_implications_sound`、`alias_subst_commutes_combination_check`、`checkNF_complete_no_forbidden`、`check_subst_unfold_complete`、`checkNF_diag_exact`、`val_dropEff_sound`、`ctrl_exit_dropEff_sound`、`dropEff_monotone_sound`、`erased_construct_dropEff_sound`、`erased_construct_uncharged_unsound` |
| [`JennyCore/HandleBorrow.lean`](./JennyCore/HandleBorrow.lean) | [`next/05`](../docs/design/specs/next/05_handle_and_runtime_borrow.md)、P-20 附录 F | 两槽句柄表 `Free`/`Live`/`Deferred`/`Retired`、`(idx, gen, tyTag)`、代际饱和退役、C15 只写回当前 `idx`、词法路径锁、`rcheck` 围栏、`?`/`raise` 解锁；定理 `handle_guard_never_dangles`、`handle_payload_dropped_at_most_once`、`handle_aba_generation_safe`、`handle_closed_run_exact_once_drop`、`c15_writeback_observational_equiv`、`owner_path_lock_eliminates_deferred` |
| [`JennyCore/ArenaBrand.lean`](./JennyCore/ArenaBrand.lean) | [`next/04`](../docs/design/specs/next/04_arena.md)、P-07 §3.3（待合入） | 两槽 `ArenaTable`（`Active`/`DeferredFree`/`Freed`/`Retired` 与 `birthGen`）、`Option SlotId` 胖指针、逐指针 `(slot, birthGen)` `KR` 绑定与 `ptrAccessAuth`、`Fault.staleAccess` / `Fault.typeConfusion` 可达裸故障出口、`arenaAccessAllowed` / `wfOps` 先按位复制表层判定、品牌 `(mintSite, ssaVersion)` 与 `brandTarget`；定理 `brand_check_elision_sound`、`arena_kr_deferred_free_sound`、`arena_mut_alias_type_safe`、`ptrAccessAuth_implies_domMatch`、`raw_stale_alias_write_run_fault`、`surface_stale_alias_write_rejected`、`raw_opt_in_place_run_type_confusion`、`raw_sum_in_place_run_type_confusion`、`unfiltered_ops_not_type_safe`、`arenaStorableP07_implies_trivialCopy`、`join_unequal_clears_elision`、`loop_back_clears_elision` |
| [`Main.lean`](./Main.lean) | CLI 验证入口 | 执行 F0 的 17 项正反检查，再执行 F1 76 条、F2 29 条与 F3 74 条可执行探针 |

## 2. 构建与验证命令

前置环境：已通过 `elan` 安装 [`lean-toolchain`](./lean-toolchain) 指定的 `leanprover/lean4:v4.35.0`。

```bash
cd formal

# 1. 全量机器检查编译（验证全部定理 0 sorry）
#    2026-11-13 F1 诊断码修正自检：退出码 0；23 个作业；日志无 warning 行
lake build

# 2. 运行正反双向可执行验证套件
#    2026-11-13 F1 诊断码修正自检：退出码 0；F0 17/17，F1 76/76，F2 29/29，F3 74/74
lake exe jenny_proto
```

## 3. 公理依赖审计

可通过以下命令核验核心定理不依赖 `sorryAx` 或任何自定义公理（仅依赖 Lean 4 标准基础公理 `propext`、`Classical.choice`、`Quot.sound`）：

```lean
import JennyCore
#print axioms JennyCore.box_wf_seals_view
#print axioms JennyCore.verifyExpr_sound
#print axioms JennyCore.verifyStmt_sound
#print axioms JennyCore.verifyCoreFn_sound
#print axioms JennyCore.compileFn_sound
#print axioms JennyCore.closed_compileFn_sound
#print axioms JennyCore.Predicates.k2_implications_sound
#print axioms JennyCore.Predicates.alias_subst_commutes_combination_check
#print axioms JennyCore.Predicates.checkNF_complete_no_forbidden
#print axioms JennyCore.Predicates.check_subst_unfold_complete
#print axioms JennyCore.Predicates.checkNF_diag_exact
#print axioms JennyCore.Predicates.checkNF_eq_none_iff_no_forbidden
#print axioms JennyCore.Predicates.val_dropEff_sound
#print axioms JennyCore.Predicates.ctrl_exit_dropEff_sound
#print axioms JennyCore.Predicates.dropEff_monotone_sound
#print axioms JennyCore.Predicates.erased_construct_dropEff_sound
#print axioms JennyCore.Predicates.erased_construct_uncharged_unsound
#print axioms JennyCore.Predicates.f1Probes_ok
#print axioms JennyCore.HandleBorrow.handle_guard_never_dangles
#print axioms JennyCore.HandleBorrow.handle_payload_dropped_at_most_once
#print axioms JennyCore.HandleBorrow.handle_aba_generation_safe
#print axioms JennyCore.HandleBorrow.handle_closed_run_exact_once_drop
#print axioms JennyCore.HandleBorrow.c15_writeback_observational_equiv
#print axioms JennyCore.HandleBorrow.owner_path_lock_eliminates_deferred
#print axioms JennyCore.HandleBorrow.f2Probes_ok
#print axioms JennyCore.ArenaBrand.brand_check_elision_sound
#print axioms JennyCore.ArenaBrand.arena_kr_deferred_free_sound
#print axioms JennyCore.ArenaBrand.arena_mut_alias_type_safe
#print axioms JennyCore.ArenaBrand.ptrAccessAuth_implies_domMatch
#print axioms JennyCore.ArenaBrand.raw_stale_alias_write_run_fault
#print axioms JennyCore.ArenaBrand.surface_stale_alias_write_rejected
#print axioms JennyCore.ArenaBrand.raw_opt_in_place_run_type_confusion
#print axioms JennyCore.ArenaBrand.raw_sum_in_place_run_type_confusion
#print axioms JennyCore.ArenaBrand.unfiltered_ops_not_type_safe
#print axioms JennyCore.ArenaBrand.unfiltered_raw_write_not_safe
#print axioms JennyCore.ArenaBrand.arenaStorableP07_implies_trivialCopy
#print axioms JennyCore.ArenaBrand.join_unequal_clears_elision
#print axioms JennyCore.ArenaBrand.loop_back_clears_elision
#print axioms JennyCore.ArenaBrand.f3Probes_ok
```

2026-11-13 F1 二次补强自检：`Predicates` 全部 43 条公开 `theorem` 的公理集合均落在标准基础公理 `{propext, Classical.choice, Quot.sound}` 之内（无 `sorryAx`、无 `ofReduceBool`）；`ArenaBrand` 全部 190 条显式 `theorem` 的公理集合只有 `propext` 与 `Quot.sound`。

## 4. 伴随计划与任务交接（物理隔离约定）

为避免与主线分支顶层 `docs/` 发生合并冲突，`formal` 分支上的形式化规划、交接文档与任务日志统一存放在 [`formal/docs/`](./docs/handoff/README.md) 下：

- **总体计划（`F1` ～ `F5`，服务阶段 2 `handle` / `borrow` / `arena` / `gc`）**：[`docs/plan/formal_spec_verification_plan.md`](./docs/plan/formal_spec_verification_plan.md)
- **任务交接索引**：[`docs/handoff/README.md`](./docs/handoff/README.md)
  - [`T-20261111-formal-f1-f2.md`](./docs/handoff/T-20261111-formal-f1-f2.md)、[`T-20261112-formal-f1-f2-fix.md`](./docs/handoff/T-20261112-formal-f1-f2-fix.md)、[`T-20261112-formal-f1-fix2.md`](./docs/handoff/T-20261112-formal-f1-fix2.md)（✅ 已验收）与诊断码修正 [`T-20261112-formal-f1-fix3.md`](./docs/handoff/T-20261112-formal-f1-fix3.md)（🔎 自检通过，待独立验收；`F2` 后续分层对齐见 [`T-20261112-formal-f2-layered.md`](./docs/handoff/T-20261112-formal-f2-layered.md)）
  - [`T-20261111-formal-f3.md`](./docs/handoff/T-20261111-formal-f3.md)、[`T-20261112-formal-f3-fix.md`](./docs/handoff/T-20261112-formal-f3-fix.md) 与二次返工 [`T-20261112-formal-f3-fix2.md`](./docs/handoff/T-20261112-formal-f3-fix2.md)（`F3` Blocker 修复 ✅ 已验收；后续分层对齐见 [`T-20261112-formal-f3-layered.md`](./docs/handoff/T-20261112-formal-f3-layered.md)）
  - [`T-20261111-formal-f4-f5.md`](./docs/handoff/T-20261111-formal-f4-f5.md)（`F4` + `F5`：助攻 `S2.4`～`S2.7` GC 引用计数 / `KA`·`KB` / 根枚举 / 环回收 / `K7`）
