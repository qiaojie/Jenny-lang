#!/usr/bin/env bash
# Holdout probes for T-20261210-std-found-5-skill-refresh (claude-acceptance).
# Usage: bash run_probes.sh [<tree root>]   (default: repo root containing this script)
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="${1:-$(cd "$HERE/../../.." && pwd)}"
J="$ROOT/compiler/src/jenny.ts"
pass=0; fail=0
ok()  { echo "PASS $1"; pass=$((pass+1)); }
bad() { echo "FAIL $1 :: $2"; fail=$((fail+1)); }
run_both() { # <dir> <file> <fn> <label>
  (cd "$HERE/$1" && node "$J" run --fn "$3" "$2" >/dev/null 2>&1) && ok "$4 jrt" || bad "$4 jrt" "run --fn $3"
  (cd "$HERE/$1" && node "$J" run --backend=c99 --fn "$3" "$2" >/dev/null 2>&1) && ok "$4 c99" || bad "$4 c99" "run --backend=c99 --fn $3"
}
expect_code() { # <file> <code>
  out=$(cd "$HERE/H02_negative" && node "$J" check "$1" 2>&1)
  echo "$out" | grep -q "\[$2" && ok "H02 $1 -> $2" || bad "H02 $1" "expected $2"
}
run_both H01_local_typeset h01.jn drive "H01 knowledge-pack sample instantiated"
run_both H01_local_typeset h01.jn p42_demo "H01 p42_demo"
run_both H01_local_typeset h01b_generic_claims.jn drive "H01b type-set idioms"
expect_code n1_widening_signed.jn E0339
expect_code n2_overflowing_abs_unsigned.jn E0339
expect_code n3_isize_swap_bytes.jn E0339
expect_code n4_u8_to_le_bytes.jn E0339
expect_code n6_jn_mem_outside_std.jn E0347
expect_code n7_gc_weak_nullable.jn E0353
expect_code n8_gc_inner_nullable.jn E0304
expect_code n9_signed_carrying.jn E0339
expect_code n10_weakhandle_default.jn E0347
# n5 (bare bool literal without label): R01 requires a label; compiler does not enforce (informational, no assertion)
run_both H03_member_import h03.jn drive "H03 member import std.cmp/mem/math"
run_both H04_qualified_samename h04.jn drive "H04 module-qualified + same-name local"
(cd "$HERE/H05_paired" && node "$J" test bitlen.jni >/dev/null 2>&1) && ok "H05 jenny test jrt" || bad "H05 jenny test jrt" "test"
(cd "$HERE/H05_paired" && node "$J" test --backend=c99 bitlen.jni >/dev/null 2>&1) && ok "H05 jenny test c99" || bad "H05 jenny test c99" "test --backend=c99"
run_both H06_domains h06_domains.jn drive "H06 gc/gc(weak)/SlotBuf/handle/arena rows"
(cd "$HERE/H06_domains" && node "$J" run --fn probe_err h06_err_variant_name.jn >/dev/null 2>&1) && ok "H06 error synth methods jrt" || bad "H06 error synth jrt" ""
(cd "$HERE/H06_domains" && node "$J" run --backend=c99 --fn probe_err h06_err_variant_name.jn >/dev/null 2>&1) && ok "H06 error synth methods c99" || bad "H06 error synth c99" ""
# Known baseline defects (D448 variant_name, D449 run --all) are reproduced manually; see report section 5.
echo "SUMMARY pass=$pass fail=$fail"
[ "$fail" -eq 0 ]
