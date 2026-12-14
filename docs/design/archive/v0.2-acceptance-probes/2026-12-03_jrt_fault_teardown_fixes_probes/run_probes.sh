#!/usr/bin/env bash
# 用法：bash run_probes.sh <compiler 目录绝对路径>
# 留出探针 H01～H06（T-20261203-jrt-fault-teardown-fixes 独立验收）。期望见验收报告“五维留出探针”表。
set -u
C=${1:?compiler 目录}
H=$(cd "$(dirname "$0")" && pwd)
cd "$H"
node harness.ts "$C" H01_d358_variants.jn --unchecked h_replace_rcheck h_swap_rcheck h_two_own_args h_readonly_arg_kept h_temp_rhs_oob h_field_path_oob
node harness.ts "$C" H02_slotbuf_put_set.jn --unchecked h_slot_set_rcheck h_slot_put_rcheck
(cd H03_xmod && node "$C/src/jenny.ts" run main.jn | tail -4)
node harness.ts "$C" H04_return_paths.jn --stress r_own_param r_gc_param r_heap_fn r_fallible r_unwind_fault r_prop_fault r_raise_fault
node harness.ts "$C" H05_gc_fn_take.jn --stress t_local t_plain_field t_gc_field t_null_take
node harness.ts "$C" H05b_nullable_take_cmp.jn --stress t_gc_t_local t_heap_fn_local t_gc_fn_null_local
node harness.ts "$C" H05c_gc_t_take_paths.jn --stress t_gc_t_gc_field t_gc_t_plain_field
node harness.ts "$C" H06_reuse_stack.jn --stress r_deep_fault r_clean r_closure_stack_fault r_clean r_deep_fault r_clean
