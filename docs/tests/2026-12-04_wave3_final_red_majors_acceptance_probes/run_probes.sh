#!/usr/bin/env bash
# 用法：bash run_probes.sh <compiler 目录绝对路径>
# T-20261204-wave3-final-red-majors 独立验收留出探针。期望见验收报告“五维留出探针”表。
set -u
C=${1:?compiler 目录}
H=$(cd "$(dirname "$0")" && pwd)
cd "$H"
f() { echo "== $1"; node "$C/src/jenny.ts" run "$@" --gc-audit=stress 2>&1 | grep -E "\[E0|✓|✗|run：" | cut -c1-220; }
f A1_gc_nullable_take.jn
f A2_while_is.jn
f A3_optchain_pos.jn
f A3_optchain_neg.jn
f A3_optchain_generic.jn
f A3_optchain_result.jn
f A4_closure_own_init.jn
f A4_closure_own_init_neg.jn
f A5_own_tmp_pos.jn
f A5_own_tmp_neg.jn
f A6_shared_proj_own.jn
echo "== A7_d377_unchecked.jn"; node "$C/src/jenny.ts" run A7_d377_unchecked.jn --unchecked --all --gc-audit=stress 2>&1 | grep -E "✓|✗|run：" | cut -c1-220
echo "== X_xmod/main.jn"; (cd X_xmod && node "$C/src/jenny.ts" run main.jn --gc-audit=stress 2>&1 | grep -E "\[E0|✓|✗|run：" | cut -c1-220)
echo "== X_xmod/neg.jn"; (cd X_xmod && node "$C/src/jenny.ts" check neg.jn 2>&1 | grep -E "\[E0|check：" | cut -c1-160)
