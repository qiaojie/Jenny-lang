#!/usr/bin/env bash
# T-20261127-wave1-tail-mines 独立验收留出探针。用法（仓库根）：
#   bash docs/tests/2026-11-27_wave1_tail_mines_acceptance_probes/run_probes.sh [基线副本根目录]
# 每行打印：探针 | 期望 | 待验 check 码 | 基线 check 码 | 待验 run | 基线 run（run 只对带 drv / drv_ok 的探针跑；check 未通过、拒绝执行时 run 列为空）
set -u
ROOT=$(cd "$(dirname "$0")/../../.." && pwd)
D="$ROOT/docs/tests/2026-11-27_wave1_tail_mines_acceptance_probes"
J="$ROOT/compiler/src/jenny.ts"
B="${1:-}"; [ -n "$B" ] && B="$B/compiler/src/jenny.ts"
codes() { node "$1" check "$2" 2>&1 | grep -oE '\[[EW][0-9]{4}|内部错误' | tr -d '[' | sort | uniq -c | awk '{printf "%s×%s ",$2,$1}'; }
runr() { node "$1" run "$2" --fn "$3" 2>&1 | grep -oE '✓ [a-z_]+：pass|violation +\[[A-Z_]+\]|fault [A-Z_]+' | head -1; }
row() { # 探针 期望 [run 函数]
  local f="$D/$1" c b="-" rc="" rb=""
  c=$(codes "$J" "$f"); [ -n "$B" ] && b=$(codes "$B" "$f")
  if [ -n "${3:-}" ]; then rc=$(runr "$J" "$f" "$3"); [ -n "$B" ] && rb=$(runr "$B" "$f" "$3"); fi
  printf '| %s | %s | %s | %s | %s | %s |\n' "$1" "$2" "${c:--}" "${b:--}" "${rc}" "${rb}"
}
echo "| 探针 | 期望 | 待验 check | 基线 check | 待验 run | 基线 run |"
echo "| :-- | :-- | :-- | :-- | :-- | :-- |"
row A_arena/a01_ret_local_guard.jn E0328
row A_arena/a02_match_bind_escape.jn E0203
row A_arena/a03_while_escape.jn E0203
row A_arena/a04_str_escape.jn E0203
row A_arena/a05_var_reassign_lock.jn E0202
row A_arena/a06_var_reassign_unlock.jn "-（无派生存活，重赋值后放行）" drv
row A_arena/a07_field_assign_lock.jn E0202
row A_arena/a08_branch_struct_lock.jn "E0202（实施方称已补 branch 域锁）" drv
row A_arena/a09_shadow_inner.jn E0203
row A_arena/a10_copy_then_outer_assign_ok.jn "-，run pass" drv
row A_arena/a11_tuple_seq_lock.jn E0202
row A_arena/a12_coalesce_lock.jn "观察（实施方称已补 coalesce 域锁）" drv
row A_arena/b01_root_overwrite_view_alive.jn "E0202（覆写守卫根而派生视图存活）" drv
row A_arena/b05_overwrite_mut_guard.jn "E0202（同上，可写）" drv
row A_arena/b06_arr_root_overwrite.jn "E0202（普通局部根对照）"
row A_arena/b09_reassign_root_call_copy_drop.jn "E0202（不得 UAF）" drv
row A_arena/b11_call_copy_struct_drop.jn "E0202（不得 UAF）" drv
row F_fnval/f1_local.jn "E0345×8（6 处可空/类型不符 + 2 处 null 赋值）E0339×1(D300) E0202×2 E0211×1"
row F_fnval/f4_shadow_alias.jn "E0109 E0316×2 E0345×5"
row F_fnval/f2f3_pkg_neg/case.jn "E0346×5 E0345×9（含 s2n 值位）"
row F_fnval/f2f3_pkg_ok/case.jn "-，run pass" drv_ok
row F_fnval/f5_paired_neg/case.jn "E0345×1 E0346×2"
row F_fnval/f5_paired_ok/case.jn "-，run pass" drv
row S_discard/s_pos.jn "-，run pass" drv
row S_discard/n_neg.jn "E0345×8（值位与 FC-8 复位）"
# 复核轮新增（C_rework）：守卫根冻结的其余覆写路径与正例
row C_rework/c01_mut_arg_overwrite.jn "E0106 E0202（只读视图不能 mut 出借，路径另被封）"
row C_rework/c02_loop_carried.jn "E0202（循环携带副本后覆写守卫根）"
row C_rework/c03_field_host_overwrite.jn "E0202（字段宿主覆写）" drv
row C_rework/c04_struct_host_whole_overwrite.jn "E0202（整结构体宿主覆写）" drv
row C_rework/c05_indexed_write_ok.jn "-，run pass（单元素写不冻结）" drv
row C_rework/c06a_guard_dead_after_use.jn "E0202（与 c06b 同口径）"
row C_rework/c06b_array_dead_after_use.jn "E0202（普通局部根对照）"
row C_rework/c07_get_opt_plain.jn "W0304 E0202 E0345（基线同，get_opt 绑定持锁的既有口径）"
row C_rework/c08_inner_scope_ok.jn "-，run pass（派生已出作用域后覆写放行）" drv
