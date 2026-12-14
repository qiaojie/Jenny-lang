#!/usr/bin/env bash
# B2a 验收留出探针（claude-acceptance，2026-11-28）复跑脚本。
# 用法：bash run.sh <compiler 目录>   例：bash run.sh /tmp/jenny_accept_xxx/compiler
# 每格打印 “符合 / 不符”；末行汇总不符数，不符 > 0 时退出码 1。只读运行，不改任何文件。
set -u
C=${1:?需要 compiler 目录}
H=$(cd "$(dirname "$0")" && pwd)
bad=0; n=0
run_fn() { # $1 文件 $2 函数 $3 期望（pass / illtyped） [$4 额外参数]
  n=$((n+1))
  local out; out=$(cd "$C" && node src/jenny.ts run "$1" --fn "$2" ${4:-} 2>&1 | grep -E '^[✓✗]' | head -1)
  if [[ "$3" == pass && "$out" == ✓* ]] || [[ "$3" == illtyped && "$out" == *illtyped* ]]; then echo "符合 $(basename "$1"):$2 → $3"; else echo "不符 $(basename "$1"):$2 期望 $3，实得 ${out:-<无>}"; bad=$((bad+1)); fi
}
check_code() { # $1 文件 $2 期望码（空串 = 零诊断）
  n=$((n+1))
  local codes; codes=$(cd "$C" && node src/jenny.ts check "$1" 2>&1 | grep -oE '\[E[0-9]{4}' | tr -d '[' | sort -u | tr '\n' ' ')
  if [[ -z "$2" && -z "$codes" ]] || [[ -n "$2" && "$codes" == *"$2"* ]]; then echo "符合 ${1#$H/} → ${2:-零诊断}"; else echo "不符 ${1#$H/} 期望 ${2:-零诊断}，实得 ${codes:-零诊断}"; bad=$((bad+1)); fi
}
# 维度 1 本地直接声明：正例（精确值断言）
for f in t_pat t_expr t_cmp_tc; do run_fn "$H/h01_local_pos.jn" $f pass; done
for f in t_lit_lit t_const t_ret t_generic t_gstruct t_tuple_int_eq t_nullable_tuple t_if_expr_cmp t_unary; do run_fn "$H/h02_adv.jn" $f pass; done
for f in t_alias_set_pat t_alias_set_eq t_alias_set_add; do run_fn "$H/h03_alias_set.jn" $f pass; done
run_fn "$H/h04_dyn.jn" t_dyn pass
for f in t_var t_lit_arg; do run_fn "$H/h05_dyn_int.jn" $f pass; done
for f in if_noexp if_noexp_typed if_exp match_noexp match_cont catch_noexp catch_cont coal_noexp nested_shell; do run_fn "$H/h06_shell_float.jn" $f pass; done
run_fn "$H/h07_text.jn" t_text pass
# 维度 1 本地直接声明：反例（D309 族 / 范围）
for f in "$H"/neg/*.jn; do
  case $(basename "$f") in
    n01*|n02*|n09*|n10*|n11*|n13*|n16*|n18*) check_code "$f" E0313 ;;
    *) check_code "$f" E0345 ;;
  esac
done
# 维度 2/3/4 成员导入、模块限定、同名异源（units.Meters = f64 vs units2.Meters = u8）
run_fn "$H/mod/case.jn" main pass
run_fn "$H/mod/case.jn" same_name pass
for d in "$H"/modneg/m*; do
  case $(basename "$d") in
    m01*|m03*|m04*) check_code "$d/case.jn" E0345 ;;
    m09*) check_code "$d/case.jn" "" ;;
    *) check_code "$d/case.jn" E0313 ;;
  esac
done
# 维度 5 .jni / .jn 配对（蓝图 jenny_test 精确值 10 条）
n=$((n+1)); out=$(cd "$C" && node src/jenny.ts run "$H/pair/case.jn" 2>&1 | tail -1)
if [[ "$out" == *"10 项，通过 10"* ]]; then echo "符合 pair → 10/10"; else echo "不符 pair：$out"; bad=$((bad+1)); fi
# 运行期哨兵（--unchecked 绕过检查器）：跨族比较 / 混算 / 跨类型必报 illtyped
for f in "$H"/unchk/*.jn; do run_fn "$f" main illtyped --unchecked; done
echo "合计 $n 格，不符 $bad"
[[ $bad -eq 0 ]]
