#!/usr/bin/env bash
# P-41 / FV MVP 联合评审只读探针。用法：bash run_probes.sh <仓库根>
# 每条探针只断言“现行编译器 / jrt 的实测行为”，不依赖 z3；落地后的期望写在评审附录 A 中。
set -u
ROOT="${1:-$(cd "$(dirname "$0")/../../.." && pwd)}"
DIR="$(cd "$(dirname "$0")" && pwd)"
J="node $ROOT/compiler/src/jenny.ts"
pass=0; fail=0
expect() { # 文件 命令(check|run) 期望退出码 期望出现的文本...
  local f="$1" cmd="$2" code="$3"; shift 3
  local out rc
  if [ "$cmd" = run ]; then out="$($J run "$DIR/$f" --all 2>&1)"; else out="$($J check "$DIR/$f" 2>&1)"; fi
  rc=$?
  local ok=1
  [ "$rc" = "$code" ] || ok=0
  for t in "$@"; do printf "%s" "$out" | grep -qF -- "$t" || ok=0; done
  if [ $ok = 1 ]; then pass=$((pass+1)); echo "PASS $f [$cmd] exit=$rc"; else fail=$((fail+1)); echo "FAIL $f [$cmd] exit=$rc"; printf "%s\n" "$out" | grep -E "\[E[0-9]|fault|run：" | head -8; fi
}
expect b1_binary_search_uncheck.jn check 1 E0711_UNPROVEN_BOUNDS_CONTAINMENT
expect b2_loop_invariant_newline.jn check 1 E0105_JN_PARSE_ERROR "期望表达式，得到"
expect b3_verify_attr.jn check 1 E0112_UNKNOWN_ATTRIBUTE
expect b4_bad_abs.jn check 0 "零诊断通过"
expect b4_bad_abs.jn run 1 "p_bad_abs_5：pass" "CONTRACT_VIOLATION: ensures 不成立"
expect x1_brace_on_own_line.jn check 1 E0105_JN_PARSE_ERROR
expect x2_decreases_as_ident_line_start.jn run 0 "p_decreases_ident：pass"
expect x3_trunc_div_rem.jn run 0 "通过 7，未通过 0"
expect x4_min_div_rem_neg1.jn run 1 "INTEGER_OVERFLOW: 9223372036854775808" "INTEGER_OVERFLOW: i64 MIN % -1" "DIVIDE_BY_ZERO"
expect x6_inclusive_range_at_max.jn run 0 "p_incl_range_at_max：pass"
expect x7_shift.jn run 1 "p_i8_shl_7：pass" "p_sar：pass" "移位量 64 不在" "移位量 -1 不在"
expect x8_labeled_continue.jn run 0 "p_labeled_continue：pass"
expect x9_narrowing_cast.jn run 0 "通过 4，未通过 0"
expect x10_slice_mut_write_through.jn run 1 "n_write_through_div_zero：fault  DIVIDE_BY_ZERO"
expect x11_private_fn_contract.jn run 1 "p_helper_1：pass" "CONTRACT_VIOLATION: requires 不成立"
expect x12_continue_in_for_skips_increment.jn run 0 "p_continue_then_five：pass"
expect x13_struct_invariant_private_method.jn run 0 "p_width_mid_break：pass"
expect x14_overlapping_mut_views_as_args.jn check 1 "同一调用中该位置已另有借用"
expect x15_default_mode_mut_slice_param_writes.jn run 0 "p_callee_writes_through_default_mode：pass"
expect x16_pub_field_breaks_invariant.jn run 1 "CONTRACT_VIOLATION: invariant 不成立"
expect x17_same_line_two_stmts_no_semi.jn check 0 "零诊断通过"
expect x18_mut_and_readonly_same_root_args.jn check 1 "同一调用中该位置已被 mut / 独占借用，不能再只读借用"
expect x19_slice_fault_classes.jn run 1 "n_start_plus_len_past_end：fault  INDEX_OUT_OF_BOUNDS: Slice.slice 区间 [3, 5)" "n_start_past_end：fault  INDEX_OUT_OF_BOUNDS" "n_negative_len：fault  BAD_LENGTH"
if node "$DIR/tdiv_semantics_check.ts" | grep -q '"mismatches":0'; then pass=$((pass+1)); echo "PASS tdiv_semantics_check.ts"; else fail=$((fail+1)); echo "FAIL tdiv_semantics_check.ts"; fi
echo "合计：PASS $pass / FAIL $fail"
[ $fail = 0 ]
