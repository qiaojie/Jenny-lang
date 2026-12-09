#!/usr/bin/env bash
# v0.2 出口核对留出探针（T-20261209-v0-2-exit-check）。用法：bash run_probes.sh <导出副本根目录>
# 每条打印 check 诊断码；零诊断的再跑 jrt（--fn）与 C99（--all），期望见同目录 README.md。
set -u
ROOT="${1:?用法: run_probes.sh <仓库或导出副本根目录>}"
J="node $ROOT/compiler/src/jenny.ts"
D="$(cd "$(dirname "$0")" && pwd)"
codes() { $J check "$@" 2>&1 | grep -oE "E[0-9]{4}" | sort -u | tr '\n' ',' ; }
for p in H01_generic_user_fn.jn:h01 H01b_user_replace_take.jn:h01b H01c_bare_take.jn:- H02/case.jn:h02 H02n_import_std_internal.jn:- \
         H03/case.jn:h03 H03n_qual_std_internal.jn:- H04a_shadow_param.jn:h04a H04b_renamed.jn:h04b H05/case.jn:h05 H06/case.jn:- \
         H07_std_mem_generic.jn:h07; do
  f="${p%%:*}"; fn="${p##*:}"; c="$(codes "$D/$f")"
  if [ -z "$c" ] && [ "$fn" != "-" ]; then
    jrt=$($J run "$D/$f" --fn "$fn" >/dev/null 2>&1 && echo pass || echo FAIL)
    c99=$($J run "$D/$f" --all --backend=c99 2>&1 | grep "=>" | tr -s ' ')
    echo "$f  check=-  jrt=$jrt  c99=$c99"
  else
    echo "$f  check=${c:--}"
  fi
done
for f in B01_lit_index_ok.jn B02_over32.jn B02b_max32.jn B03_str.jn B04_float.jn B05_var_i64.jn B06_var_isize.jn B07_neg_lit.jn B08_lit_suffix.jn; do
  echo "$f  bits32=$(codes "$D/$f" --target-bits=32)  bits64=$(codes "$D/$f")"
done
