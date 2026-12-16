// 用法：node run_probes.mjs <compiler 目录> [文件名过滤正则]；期望值是规范要求的正确行为，不是首轮实测值。
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
const here = dirname(fileURLToPath(import.meta.url));
const J = join(process.argv[2] ?? join(here, "../../../compiler"), "src/jenny.ts");
const sh = (a) => spawnSync(process.execPath, [J, ...a], { cwd: here, encoding: "utf8" });
const neg = { // 期望拒绝：必含码；only=true 时不得有其他错误码
  "h11_warn_bypass_move.jn": ["E0201"], "h12_warn_bypass_view.jn": ["E0207"], "h13_warn_bypass_type.jn": ["E0345"],
  "h14_callee_position_bypass.jn": ["E0201"], "h25_e0521_private_method.jn": ["E0521"], "h26_e0521_private_assoc.jn": ["E0521"],
  "h27_unroll_257_no_cascade.jn": ["E0355", "only"], "h10_outer_call_lost.jn": "fault",
  "p07_break_label_neg.jn": ["E0355"], "p08_generic_forward_neg.jn": ["E0344"], "p09_trait_neg.jn": ["E0105"],
  "h30_related_template_line.jn": ["E0201", "line", 6],
  // 复核轮新增
  "h35_jni_contract_swapped/h35_jni_contract_swapped.jn": "fault", "h36_contract_wrong_impl.jn": "fault",
  "h41_e0521_missed_disjoint_impl.jn": ["E0521"], "p22_one_bad_instance_neg.jn": ["E0201"], "p23_nested_spin_error_neg.jn": ["E0356"],
  // 第 3 轮新增
  "h47_contract_generic_rename_swap/h47_contract_generic_rename_swap.jn": "fault", "p38_ensures_per_impl.jn": "fault",
  "h49_e0521_private_assoc_const/h49_e0521_private_assoc_const.jn": ["E0521"], "p32_e0521_stage2_cross_module_neg/p32_e0521_stage2_cross_module_neg.jn": ["E0521"], "p33_e0521_private_operator_neg.jn": ["E0521"], "p40_generic_method_forward_neg.jn": ["E0344"],
  // 第 4 轮新增
  "h50_contract_both_sides/h50_contract_both_sides.jn": "fault",
  "h51_contract_mixed_clauses/h51_contract_mixed_clauses.jn": "fault",
  "h52_contract_both_method/h52_contract_both_method.jn": "fault",
  "h53_unsafe_api_jni/h53_unsafe_api_jni.jn": ["E0611"],
  "h54_unsafe_api_cross_module/h54_unsafe_api_cross_module.jn": ["E0611"],
  "h55_unsafe_api_method/h55_unsafe_api_method.jn": ["E0611"],
  "h56_unsafe_api_fnvalue/h56_unsafe_api_fnvalue.jn": ["E0611"],
  "h57_unsafe_api_self_paired/h57_unsafe_api_self_paired.jn": ["E0611"],
  "h62_effect_drop_unimported/h62_effect_drop_unimported.jn": ["E0204"],
  "p42_contract_impl_fn_rename_neg/p42_contract_impl_fn_rename_neg.jn": "fault",
  "p44_contract_call_jni_import_neg/p44_contract_call_jni_import_neg.jn": "fault",
  "p48_contract_def_site_names_neg/p48_contract_def_site_names_neg.jn": "fault",
  "p49_contract_member_import_neg/p49_contract_member_import_neg.jn": "fault",
  "p51_contract_fnvalue_neg/p51_contract_fnvalue_neg.jn": "fault",
  "p52_nested_rename_neg/p52_nested_rename_neg.jn": "fault",
  "p54_contract_private_const_neg/p54_contract_private_const_neg.jn": ["E0521"],
  "p55_invariant_ctor_neg/p55_invariant_ctor_neg.jn": "fault",
  "h63_invariant_lost/h63_invariant_lost.jn": "fault",
  "h64_invariant_lost_local/h64_invariant_lost_local.jn": "fault",
  "p58_effect_cross_module_neg/p58_effect_cross_module_neg.jn": ["E0204"],
};
const pos = ["h01_two_nested_explicit.jn","h02_nested_meta_constarg.jn","h03_plain_for_constarg.jn","h04_nested_implicit.jn","h05_nested_in_if_block.jn","h06_nested_separate_stmts.jn","h07_caller_same_line.jn","h08_self_two_method.jn","h09_nested_fnvalue.jn","h15_callee_position_ok.jn","h16_nullable_ref_print.jn","h17_nullable_slice_print.jn","h18_type_param_assoc_call.jn","h19_type_param_assoc_const.jn","h20_min_check_destructure.jn","h21_min_check_guard_narrow.jn","h22_min_check_annotated.jn","h23_min_check_tuple_t.jn","h24_w0203_local_exempt.jn","h28_optional_chain_print.jn","h29_interp_if_slot.jn","h31_alpha_closure/h31_alpha_closure.jn","p01_generic_impl_method.jn","p02_static_assoc_alias.jn","p03_nested_spin_for.jn","p04_return_in_spin_for.jn","p05_call_positions.jn","p06_heap_string.jn","p10_modules/p10_modules.jn","p11_member_import/p11_member_import.jn",
  // 复核轮新增
  "h32_disjoint_impl_wrong_body.jn","h33_disjoint_impl_both_called.jn","h34_disjoint_const_generic_impl.jn","h37_generic_impl_no_own_param.jn","h38_generic_impl_nested_self_call.jn","h39_generic_impl_static_assoc.jn","h40_multi_level_projection.jn","h42_e0521_false_same_method_name/h42_e0521_false_same_method_name.jn",
  "p12_nested_fnvalue_three.jn","p13_spin_for_closure_nested.jn","p14_index_match_interp.jn","p15_method_chain.jn","p16_mutual_recursion.jn","p17_error_propagate.jn","p18_generic_impl_nested_method.jn","p19_same_name_modules/p19_same_name_modules.jn","p20_alpha_all_binders/p20_alpha_all_binders.jn","p21_def_site_names/p21_def_site_names.jn","p24_bounded_impl.jn","p25_fnvalue_fields_args.jn",
  // 第 3 轮新增
  "h43_generic_rename_swap_const/h43_generic_rename_swap_const.jn","h44_generic_rename_swap_type/h44_generic_rename_swap_type.jn","h45_generic_rename_impl_param/h45_generic_rename_impl_param.jn","h46_generic_rename_free_fn/h46_generic_rename_free_fn.jn","h48_nullable_slice_key_collision.jn",
  "p26_named_const_impl_target.jn","p27_partial_and_nested_impl.jn","p28_const_generic_impl.jn","p29_disjoint_recursive.jn","p30_same_name_impl_args/p30_same_name_impl_args.jn","p31_same_name_host_modules/p31_same_name_host_modules.jn","p34_caller_private_method/p34_caller_private_method.jn","p35_w0203_all_own_slots.jn","p36_nested_spin_for_matrix.jn","p37_trait_and_inherent_mix.jn","p39_const_name_collision.jn",
  // 第 4 轮新增
  "h58_is_binder_leak_stmt/h58_is_binder_leak_stmt.jn","h59_is_binder_leak_else/h59_is_binder_leak_else.jn","h60_ffi_alias_def_site/h60_ffi_alias_def_site.jn","h61_effect_generic_impl_false/h61_effect_generic_impl_false.jn","p41_contract_impl_fn_rename/p41_contract_impl_fn_rename.jn","p43_contract_call_jni_import/p43_contract_call_jni_import.jn","p45_reexport_same_name_type/p45_reexport_same_name_type.jn","p46_jni_import_both_sides/p46_jni_import_both_sides.jn","p47_jni_trait_predicate/p47_jni_trait_predicate.jn","p50_contract_else_map/p50_contract_else_map.jn","p53_caller_private_const/p53_caller_private_const.jn","p56_unsafe_api_masked/p56_unsafe_api_masked.jn","p57_slice_nullable_keys/p57_slice_nullable_keys.jn"];
const only = new RegExp(process.argv[3] ?? ".");
const codesOf = (r) => [...new Set([...(r.stdout + r.stderr).matchAll(/\[([EW]\d{4})[A-Z_0-9]*\]/g)].map((m) => m[1]))].sort();
let ok = 0, bad = 0;
const rep = (f, pass, d) => { pass ? ok++ : bad++; console.log(`${pass ? "ok  " : "FAIL"} ${f}  ${d}`); };
for (const f of pos.filter((x) => only.test(x))) {
  const c = sh(["check", f]); const cs = codesOf(c);
  if (c.status !== 0 || cs.length > 0) { rep(f, false, `期望零诊断，实得 rc=${c.status} ${cs}`); continue; }
  const js = sh(["run", f, "--fn", "main"]).status, c99 = sh(["run", f, "--fn", "main", "--backend=c99"]).status;
  rep(f, js === 0 && c99 === 0, `check 零诊断；jrt rc=${js} C99 rc=${c99}`);
}
for (const [f, e] of Object.entries(neg).filter(([x]) => only.test(x))) {
  const c = sh(["check", f]); const cs = codesOf(c);
  if (e === "fault") { // 必须是契约 / 断言故障本身；仅返回码非零（如 check 拒绝、不可执行）不算
    const a = sh(["run", f, "--fn", "main"]), b = sh(["run", f, "--fn", "main", "--backend=c99"]);
    const ja = /✗ .*：(?:fault|fail)\b/.test(a.stdout + a.stderr), cb = /\[jenny_rt FAULT\]/.test(b.stdout + b.stderr);
    rep(f, c.status === 0 && ja && cb, `期望契约或断言故障，实得 check rc=${c.status} jrt ${ja ? "故障" : "无故障 rc=" + a.status} C99 ${cb ? "故障" : "无故障 rc=" + b.status}`); continue; }
  let pass = c.status !== 0 && cs.includes(e[0]);
  if (e[1] === "only") pass &&= cs.filter((x) => x[0] === "E").length === 1;
  if (e[1] === "line") { const j = JSON.parse(sh(["check", f, "--ai-json"]).stdout); const d = [...j.pairedDiagnostics, ...j.segments.flatMap((s) => s.diagnostics)].find((x) => x.code?.startsWith(e[0])); const l = d?.related?.[0]?.span.startLine; pass &&= l === e[2]; cs.push(`模板行 期望 ${e[2]} 实得 ${l}`); }
  rep(f, pass, `期望 ${e[0]}，实得 rc=${c.status} ${cs}`);
}
console.log(`合计 ${ok + bad}：符合 ${ok}，不符 ${bad}`);
process.exit(bad ? 1 : 0);
