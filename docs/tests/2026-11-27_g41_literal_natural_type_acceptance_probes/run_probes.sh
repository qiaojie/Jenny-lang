#!/usr/bin/env bash
# G-41 独立验收留出探针（H01–H09）。用法（仓库根）：bash docs/tests/2026-11-27_g41_literal_natural_type_acceptance_probes/run_probes.sh [基线副本根目录]
# 对每个 run 用例打印“待验 / 基线”的 check 结论与 run 结果；对每个反例文件打印诊断码序列。
set -u
ROOT=$(cd "$(dirname "$0")/../../.." && pwd)
D="$ROOT/docs/tests/2026-11-27_g41_literal_natural_type_acceptance_probes"
J="$ROOT/compiler/src/jenny.ts"
B="${1:-}"
[ -n "$B" ] && B="$B/compiler/src/jenny.ts"
runone() { # compiler file fn
  node "$1" run "$2" --fn "$3" --json 2>/dev/null | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{const j=JSON.parse(s);const o=(j.outcomes||[])[0]||{};console.log(j.check==="failed"?"check-failed":(o.kind+(o.fault?":"+o.fault:"")+(o.kind==="violation"?":"+(o.detail||"").slice(1,13):"")))}catch(e){console.log("check-failed")}})'
}
codes() { node "$1" check "$2" 2>&1 | grep -oE '\[E[0-9]{4}|内部错误' | tr -d '[' | sort | uniq -c | awk '{printf "%s×%s ",$2,$1}'; echo; }
row() { # id file fn expect
  local cur base="-"; cur=$(runone "$J" "$2" "$3"); [ -n "$B" ] && base=$(runone "$B" "$2" "$3")
  local mark="✅"; [ "$cur" = "$4" ] || mark="❌"
  printf '| %s | %s | %s | %s | %s | %s |\n' "$1" "$3" "$4" "$cur" "$base" "$mark"
}
echo "| 探针 | 函数 | 期望 | 待验 | 基线 | 判 |"
echo "| :-- | :-- | :-- | :-- | :-- | :-: |"
F="$D/H01_local.jn"
row H01 "$F" good pass
for f in drv_a drv_b drv_c drv_d; do row H01 "$F" $f fault:INTEGER_OVERFLOW; done
row H01 "$F" drv_peer pass
F="$D/H02_pkg/case.jn"
for f in imp_nat drv_alias const_peer qual_nat qual_method; do row H02/H03 "$F" $f pass; done
for f in drv_imp_a drv_imp_b drv_qual drv_qual_m; do row H02/H03 "$F" $f fault:INTEGER_OVERFLOW; done
F="$D/H04_shadow.jn"
for f in drv_blk_s drv_blk_r; do row H04 "$F" $f fault:INTEGER_OVERFLOW; done
for f in gp_s gp_r drv_arm_s drv_arm_r drv_for_s drv_for_r; do row H04 "$F" $f pass; done
F="$D/H05_paired/case.jn"
row H05 "$F" good pass
for f in ovf_m ovf_clo; do row H05 "$F" $f fault:INTEGER_OVERFLOW; done
# H06：整数 / 浮点字面量混合且都无约束，成对 *_l / *_r 结论须一致（一函数一文件，避免同文件其他函数的诊断拒绝执行）
for f in cmp_l cmp_r if_l if_r ar_l ar_r nest_l nest_r gen_l gen_r con_l con_r; do row H06 "$D/H06_mixed_int_float_order/$f.jn" $f pass; done
F="$D/H07_generic_partial_tuple_order.jn"
for f in drv_l drv_r; do row H07 "$F" $f pass; done
row H08 "$D/H08_d304_arena_guard_rebind.jn" good pass
row H09 "$D/H09_d305_fnvalue_call_arity.jn" bad check-failed
# 复核轮 2 新增：H10 / H11 期望被拒（check-failed，且应为 E0345）；H12 期望被拒且无内部错误
for f in s1a s1b s1c s1d s1e; do row H10 "$D/H10_shell_arm_family/$f.jn" $f check-failed; done
for f in s2a s2b s2c; do row H11 "$D/H11_tuple_i64_to_f64/$f.jn" $f check-failed; done
# 复核轮 3 新增：H13 期望被拒（check-failed）。s3a～s3c 附运行驱动 drv 展示放行后的后果；s3d～s3g 只看下方诊断码（应非空）
for f in s3a_tuple_float_into_i64 s3b_tuple_int_into_bool s3c_array_300_into_u8; do row H13 "$D/H13_shell_container_arm/$f.jn" drv check-failed; done
# 复核轮 4 新增：H14 语句位 if / match 各臂块尾异型（值被丢弃），期望零诊断、运行通过
for n in 1 2 3; do row H14 "$D/H14_stmt_shell_discard/stmt_$n.jn" f pass; done
echo
echo "反例诊断码（待验 / 基线）："
for F in H01n_local_neg.jn H03n_pkg_neg/case.jn H05n_paired_neg/case.jn H10_shell_arm_family/s1a.jn H11_tuple_i64_to_f64/s2a.jn H12_mixed_family_array_crash/c1a.jn H12_mixed_family_array_crash/c1b.jn H13_shell_container_arm/s3a_tuple_float_into_i64.jn H13_shell_container_arm/s3b_tuple_int_into_bool.jn H13_shell_container_arm/s3c_array_300_into_u8.jn H13_shell_container_arm/s3d_tuple_300_into_u8.jn H13_shell_container_arm/s3e_match_float_into_i64.jn H13_shell_container_arm/s3f_reversed_arms.jn H13_shell_container_arm/s3g_array_float_into_i64.jn; do
  printf -- "- %s 待验：%s" "$F" "$(codes "$J" "$D/$F")"
  [ -n "$B" ] && printf -- "  基线：%s" "$(codes "$B" "$D/$F")"
  echo
done
