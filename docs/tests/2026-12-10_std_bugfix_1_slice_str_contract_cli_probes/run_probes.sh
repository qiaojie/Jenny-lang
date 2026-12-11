#!/bin/bash
# 用法：bash run_probes.sh <compilerRoot>   （默认 compiler/；在仓库根目录运行）
# 双后端对拍：每行 fn | check | jrt | c99；期望值见验收报告 2026-12-10_std_bugfix_1_slice_str_contract_cli_acceptance.md
C=${1:-compiler}
D=$(dirname "$0")
node $D/dual.ts $C $D/h01_str_generic.jn h01_id_str_direct,h01_id_string_direct,h01_generic_bound_str,h01_generic_bound_string,h01_generic_bound_lit,h01_vec_str,h01_vec_str_lit_get,h01_opt_str,h01_tuple_str,h01_arr_elem_str,h01_struct_field_str_view,h01_vec_string_push_lit,h01_opt_string_lit,h01_opt_lit_to_str,h01_id_infer_lit,h01_match_shell_str,h01_assign_field
node $D/dual.ts $C $D/h02_arr_slice.jn h02_field,h02_generic_struct_field,h02_ret,h02_gen_ret,h02_copy,h02_tuple,h02_nested_inner,h02_const,h02_vec_of_arr,h02_arr_impl_d341,h02_mut_param_drv,h02_default,h02_assign_reinit,h02_split_sub,h02_generic_id,h02_nullable,h02_result,h02_if_shell,h02_struct_elem,h02_struct_fill
node $D/dual.ts $C $D/h03_solo_pair/h03.jn h03_local_abs_no_leak,h03_std_abs_ok,h03_method_generic_bad,h03_trait_method_bad,h03_std_take_ok,h03_first_bad
node $D/dual.ts $C $D/h04_pkg/mod.jn h04_a_ok,h04_b_ok,h04_a_bad,h04_b_bad,h04_member_import_bad,h04_alias_bad,h04_alias_ok
node $D/dual.ts $C $D/h05_inv_pub/h05.jn h05_inv_ok,h05_inv_bad
for f in solo_shadow/s.jn solo_pair/p.jn pkg_nohdr/main.jn; do node $D/dual.ts $C $D/h06_orphan/$f main_check; done
for f in solo_bad_qual/q.jn solo_bad_alias/a.jn; do echo "h06 $f check: $(node $C/src/jenny.ts check $D/h06_orphan/$f 2>&1 | grep -o 'E0513_ORPHAN_IMPL' | head -1) run: $(node $C/src/jenny.ts run $D/h06_orphan/$f --fn main_check 2>&1 | grep -o 'E0513_ORPHAN_IMPL' | head -1)"; done
node $D/dual.ts $C $D/h07_two_traits_same_target/t.jn h07_a_ok
for f in solo.jn pkg/mod.jn; do echo "h08 $f: $(node $C/src/jenny.ts check $D/h08_d453_sig_bare_name/$f 2>&1 | grep -o 'E0106_[A-Z_]*' | head -1)"; done
