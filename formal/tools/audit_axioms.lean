/-
  formal/tools/audit_axioms.lean — 全量公开定理公理依赖审计脚本

  遍历 `formal/JennyCore/*.lean` 中全部非 `private` `theorem`，逐条执行 `#print axioms`。
  准出红线：每条定理的公理依赖集合必须为 `{propext, Classical.choice, Quot.sound}` 的子集
  （严禁 `sorryAx`、`Lean.ofReduceBool`、`Lean.trustCompiler` 或任何自定义 `axiom`）。

  门禁：`node tools/formal_check.ts check --mode lean` 的 X4 先核对本表与 `formal/JennyCore/*.lean` 全部非 `private`
  `theorem` 一一对应（漏登、重复、登记非定理名都判失败），再按白名单判定本文件的 `#print axioms` 输出。
  新增或改名公开定理时同批更新本表（按所在文件分组，组注释写条数）。
-/
import JennyCore

-- Examples.lean (21 theorems)
#print axioms JennyCore.Examples.exPos1_compiles
#print axioms JennyCore.Examples.exPos1_safe
#print axioms JennyCore.Examples.exPos2_compiles
#print axioms JennyCore.Examples.exPos3_compiles
#print axioms JennyCore.Examples.exPos4_then_compiles
#print axioms JennyCore.Examples.exPos4_else_compiles
#print axioms JennyCore.Examples.exPos5_compiles
#print axioms JennyCore.Examples.exPos6_compiles
#print axioms JennyCore.Examples.exPos7_compiles
#print axioms JennyCore.Examples.exNeg1_rejected
#print axioms JennyCore.Examples.exNeg2_rejected
#print axioms JennyCore.Examples.rawNeg2_faults
#print axioms JennyCore.Examples.exNeg3_rejected
#print axioms JennyCore.Examples.rawNeg3_faults
#print axioms JennyCore.Examples.exNeg4_rejected
#print axioms JennyCore.Examples.rawNeg4_caller_faults
#print axioms JennyCore.Examples.exNeg5a_rejected
#print axioms JennyCore.Examples.exNeg5b_rejected
#print axioms JennyCore.Examples.exNeg6a_rejected
#print axioms JennyCore.Examples.exNeg6b_rejected
#print axioms JennyCore.Examples.exNeg6c_rejected

-- GcCycleAudit.lean (32 theorems)
#print axioms JennyCore.GcCycleAudit.instLawfulBEqBoxOwner
#print axioms JennyCore.GcCycleAudit.instLawfulBEqHandleState
#print axioms JennyCore.GcCycleAudit.instLawfulBEqHandleOwner
#print axioms JennyCore.GcCycleAudit.instLawfulBEqUltimateHost
#print axioms JennyCore.GcCycleAudit.computeMarkSet_sound
#print axioms JennyCore.GcCycleAudit.computeMarkSet_complete
#print axioms JennyCore.GcCycleAudit.computeMarkSet_sub_reachable
#print axioms JennyCore.GcCycleAudit.step_preserves_heapInv
#print axioms JennyCore.GcCycleAudit.heapInv_empty
#print axioms JennyCore.GcCycleAudit.reachableState_heapInv
#print axioms JennyCore.GcCycleAudit.rc_step_preserves_cross_domain_indegree
#print axioms JennyCore.GcCycleAudit.audit_equation_characterizes_unreachable_cycles
#print axioms JennyCore.GcCycleAudit.audit_imbalance_of_missed_reachable
#print axioms JennyCore.GcCycleAudit.missed_root_implies_strict_imbalance
#print axioms JennyCore.GcCycleAudit.missed_deferred_handle_implies_strict_imbalance
#print axioms JennyCore.GcCycleAudit.missed_box_penetration_implies_strict_imbalance
#print axioms JennyCore.GcCycleAudit.fallback_sweep_surviving_rc_pos
#print axioms JennyCore.GcCycleAudit.unroot_after_drop_sound
#print axioms JennyCore.GcCycleAudit.scopeBulkWitness_reachable
#print axioms JennyCore.GcCycleAudit.unroot_after_drop_necessary_bulk
#print axioms JennyCore.GcCycleAudit.scopeSingleCompWitness_reachable
#print axioms JennyCore.GcCycleAudit.unroot_after_drop_necessary_single
#print axioms JennyCore.GcCycleAudit.unroot_after_drop_necessary_and_sound
#print axioms JennyCore.GcCycleAudit.deferredHandleWitness_reachable
#print axioms JennyCore.GcCycleAudit.counterexample_omit_deferred_handle_imbalance
#print axioms JennyCore.GcCycleAudit.boxPenetrationWitness_reachable
#print axioms JennyCore.GcCycleAudit.counterexample_omit_box_penetration_imbalance
#print axioms JennyCore.GcCycleAudit.counterexample_omit_root_imbalance
#print axioms JennyCore.GcCycleAudit.unreachableTwoCycle_reachable
#print axioms JennyCore.GcCycleAudit.counterexample_overmark_breaks_audit_iff
#print axioms JennyCore.GcCycleAudit.all_vector_states_reachable
#print axioms JennyCore.GcCycleAudit.gcCycleProbes_ok

-- HandleBorrow.lean (66 theorems)
#print axioms JennyCore.HandleBorrow.not_eq_true
#print axioms JennyCore.HandleBorrow.not_eq_false
#print axioms JennyCore.HandleBorrow.and2_true
#print axioms JennyCore.HandleBorrow.and3_true
#print axioms JennyCore.HandleBorrow.or3_false
#print axioms JennyCore.HandleBorrow.or2_false
#print axioms JennyCore.HandleBorrow.Slot.eq_of_beq
#print axioms JennyCore.HandleBorrow.Slot.beq_of_eq
#print axioms JennyCore.HandleBorrow.slot_eq_of_ne_false
#print axioms JennyCore.HandleBorrow.nat_eq_of_beq
#print axioms JennyCore.HandleBorrow.nat_pos_of_beq_false
#print axioms JennyCore.HandleBorrow.nat_beq_zero_false
#print axioms JennyCore.HandleBorrow.bne_zero_iff
#print axioms JennyCore.HandleBorrow.not_quiet
#print axioms JennyCore.HandleBorrow.bool_not_true
#print axioms JennyCore.HandleBorrow.satInc_le
#print axioms JennyCore.HandleBorrow.empty_inv
#print axioms JennyCore.HandleBorrow.init_inv
#print axioms JennyCore.HandleBorrow.owner_live
#print axioms JennyCore.HandleBorrow.doDrop_run
#print axioms JennyCore.HandleBorrow.finishDrop_eq
#print axioms JennyCore.HandleBorrow.finishDrop_slot
#print axioms JennyCore.HandleBorrow.droppedEntry_inv
#print axioms JennyCore.HandleBorrow.finishDrop_inv
#print axioms JennyCore.HandleBorrow.releaseSlot_inv
#print axioms JennyCore.HandleBorrow.enterDeferred_inv
#print axioms JennyCore.HandleBorrow.alloc_inv
#print axioms JennyCore.HandleBorrow.grantRead_inv
#print axioms JennyCore.HandleBorrow.grantWrite_inv
#print axioms JennyCore.HandleBorrow.decr_inv
#print axioms JennyCore.HandleBorrow.releaseRead_live_eq
#print axioms JennyCore.HandleBorrow.releaseRead_inv
#print axioms JennyCore.HandleBorrow.releaseWrite_inv
#print axioms JennyCore.HandleBorrow.silence_live_inv
#print axioms JennyCore.HandleBorrow.silence_quiet_inv
#print axioms JennyCore.HandleBorrow.clearGuards_inv
#print axioms JennyCore.HandleBorrow.entry_inv
#print axioms JennyCore.HandleBorrow.setEntry_inv
#print axioms JennyCore.HandleBorrow.setLocal_inv
#print axioms JennyCore.HandleBorrow.place_inv
#print axioms JennyCore.HandleBorrow.observeGet_inv
#print axioms JennyCore.HandleBorrow.observeNull_inv
#print axioms JennyCore.HandleBorrow.stepAlloc_inv
#print axioms JennyCore.HandleBorrow.stepDropOwner_inv
#print axioms JennyCore.HandleBorrow.stepReleaseRead_inv
#print axioms JennyCore.HandleBorrow.stepReleaseWrite_inv
#print axioms JennyCore.HandleBorrow.stepLexBind_inv
#print axioms JennyCore.HandleBorrow.stepLexRelease_inv
#print axioms JennyCore.HandleBorrow.stepUnlock_inv
#print axioms JennyCore.HandleBorrow.step_preserves
#print axioms JennyCore.HandleBorrow.run_preserves
#print axioms JennyCore.HandleBorrow.einv_guard
#print axioms JennyCore.HandleBorrow.handle_guard_never_dangles
#print axioms JennyCore.HandleBorrow.dropCount_le
#print axioms JennyCore.HandleBorrow.handle_payload_dropped_at_most_once
#print axioms JennyCore.HandleBorrow.einv_closed_once
#print axioms JennyCore.HandleBorrow.handle_closed_run_exact_once_drop
#print axioms JennyCore.HandleBorrow.dropOwner_requires_live_token
#print axioms JennyCore.HandleBorrow.handle_aba_generation_safe
#print axioms JennyCore.HandleBorrow.locks_down
#print axioms JennyCore.HandleBorrow.lex_step
#print axioms JennyCore.HandleBorrow.run_lex
#print axioms JennyCore.HandleBorrow.owner_path_lock_eliminates_deferred
#print axioms JennyCore.HandleBorrow.c15_writeback_observational_equiv
#print axioms JennyCore.HandleBorrow.requiredF2_present
#print axioms JennyCore.HandleBorrow.f2Probes_ok

-- Predicates.lean (53 theorems)
#print axioms JennyCore.Predicates.view_not_arena
#print axioms JennyCore.Predicates.treeOnly_not_scalar
#print axioms JennyCore.Predicates.tree_not_send
#print axioms JennyCore.Predicates.arena_not_gc
#print axioms JennyCore.Predicates.domain_not_send
#print axioms JennyCore.Predicates.needsDrop_not_arena
#print axioms JennyCore.Predicates.arenaStorable_implies_trivialCopy
#print axioms JennyCore.Predicates.handleOwn_row
#print axioms JennyCore.Predicates.handle_row
#print axioms JennyCore.Predicates.mutSlice_row
#print axioms JennyCore.Predicates.mutDyn_row
#print axioms JennyCore.Predicates.exclusiveView_not_arena
#print axioms JennyCore.Predicates.k2_implications_sound
#print axioms JennyCore.Predicates.vec_i64_not_arenaStorable
#print axioms JennyCore.Predicates.ownership_disjoint
#print axioms JennyCore.Predicates.boxable_implies_nonView
#print axioms JennyCore.Predicates.subst_subst_closed
#print axioms JennyCore.Predicates.subst_id_paramFree
#print axioms JennyCore.Predicates.subst_agree
#print axioms JennyCore.Predicates.unfold_subst_comm
#print axioms JennyCore.Predicates.alias_subst_commutes_combination_check
#print axioms JennyCore.Predicates.refCtorTy_iff_isRefCtor
#print axioms JennyCore.Predicates.innerKind_eq_ref_iff
#print axioms JennyCore.Predicates.innerKind_eq_view_iff
#print axioms JennyCore.Predicates.innerKind_eq_value_iff
#print axioms JennyCore.Predicates.innerKind_eq_dyn_iff
#print axioms JennyCore.Predicates.innerKind_eq_fn_iff
#print axioms JennyCore.Predicates.innerKind_eq_nullable_iff
#print axioms JennyCore.Predicates.innerKind_eq_container_iff
#print axioms JennyCore.Predicates.forbiddenAt_phase_transfer
#print axioms JennyCore.Predicates.checkNF_complete_no_forbidden
#print axioms JennyCore.Predicates.checkNF_nf_complete
#print axioms JennyCore.Predicates.check_subst_unfold_complete
#print axioms JennyCore.Predicates.checkNF_diag_exact
#print axioms JennyCore.Predicates.checkNF_some_has_forbidden
#print axioms JennyCore.Predicates.checkNF_eq_none_iff_no_forbidden
#print axioms JennyCore.Predicates.val_dropEff_sound
#print axioms JennyCore.Predicates.carrier_drop_empty
#print axioms JennyCore.Predicates.erased_construct_dropEff_sound
#print axioms JennyCore.Predicates.erased_construct_uncharged_unsound
#print axioms JennyCore.Predicates.moveAt_preserves_typed
#print axioms JennyCore.Predicates.frameLifo_dropEff_sound
#print axioms JennyCore.Predicates.slotAt_dropEff_sound
#print axioms JennyCore.Predicates.ctrl_exit_dropEff_sound
#print axioms JennyCore.Predicates.explicitDrop_then_blockEnd_sound
#print axioms JennyCore.Predicates.dropEff_monotone_sound
#print axioms JennyCore.Predicates.requiredF1_present
#print axioms JennyCore.Predicates.f1Probes_ok
#print axioms JennyCore.Predicates.bare_param_polarity_contract
#print axioms JennyCore.Predicates.slot3_ground_exact
#print axioms JennyCore.Predicates.must_slot_subst_sound
#print axioms JennyCore.Predicates.may_slot_subst_sound
#print axioms JennyCore.Predicates.exact3_slot_subst_sound

-- Runtime.lean (4 theorems)
#print axioms JennyCore.setHeap_eq
#print axioms JennyCore.setHeap_ne
#print axioms JennyCore.setSlot_eq
#print axioms JennyCore.setSlot_ne

-- Soundness.lean (44 theorems)
#print axioms JennyCore.countShared_pos_of_holder
#print axioms JennyCore.countShared_congr
#print axioms JennyCore.countShared_activate
#print axioms JennyCore.countShared_deactivate
#print axioms JennyCore.not_frozen_no_live_view
#print axioms JennyCore.not_frozen_preserved_nonview_or_clear
#print axioms JennyCore.slotActiveWF_transfer
#print axioms JennyCore.tokenAnchors_implies_live
#print axioms JennyCore.setSlot_idem
#print axioms JennyCore.setCtx_idem
#print axioms JennyCore.bne_moved_true
#print axioms JennyCore.tokenAnchors_preserved_other_slot
#print axioms JennyCore.storeInv_change_nonmoved_state
#print axioms JennyCore.alloc_unique_step
#print axioms JennyCore.alloc_shared_step
#print axioms JennyCore.retain_shared_step
#print axioms JennyCore.extract_unique_slot
#print axioms JennyCore.extract_shared_slot
#print axioms JennyCore.extract_and_drop_slot
#print axioms JennyCore.clear_non_drop_slot
#print axioms JennyCore.store_slot_step
#print axioms JennyCore.storeInv_subsumes
#print axioms JennyCore.verifyExpr_ctx_shape
#print axioms JennyCore.verifyExpr_sound
#print axioms JennyCore.dropValue_slots_swap
#print axioms JennyCore.exprValWF_after_clear_non_drop
#print axioms JennyCore.exprValWF_after_drop_old
#print axioms JennyCore.ctxCompatibleUpTo_spec
#print axioms JennyCore.ctxCompatible_subsumes_left
#print axioms JennyCore.ctxCompatible_subsumes_right
#print axioms JennyCore.verifyStmt_sound
#print axioms JennyCore.ctxSameMeta_refl
#print axioms JennyCore.ctxSameMeta_trans
#print axioms JennyCore.ctxSameMeta_setCtx
#print axioms JennyCore.verifyExpr_same_meta
#print axioms JennyCore.verifyStmt_same_meta
#print axioms JennyCore.verifyCleanup_sound
#print axioms JennyCore.storeInv_bump_extRC
#print axioms JennyCore.find_param_of_nodup
#print axioms JennyCore.allOwnedDroppedUpTo_spec
#print axioms JennyCore.verifyCoreFn_sound
#print axioms JennyCore.compileFn_sound
#print axioms JennyCore.empty_state_satisfies_init
#print axioms JennyCore.closed_compileFn_sound

-- Static.lean (2 theorems)
#print axioms JennyCore.setCtx_eq
#print axioms JennyCore.setCtx_ne

-- Types.lean (4 theorems)
#print axioms JennyCore.uniqueMove_disjoint_sharedValue
#print axioms JennyCore.needsDrop_iff_unique_or_shared
#print axioms JennyCore.plainTrivialCopy_disjoint
#print axioms JennyCore.box_wf_seals_view
