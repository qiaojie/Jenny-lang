#!/bin/bash
# 用法：run_rework_probes.sh <待验树根> <基线树根>（复核轮新增格；首轮格仍用上级目录 run_probes.sh）
NEW=$1; BASE=$2; DIR=$(cd "$(dirname "$0")" && pwd); UP=$(dirname "$DIR"); cd "$DIR"
for m in default stress; do node "$UP/rv.ts" "$NEW" $m r0*.jn b01*.jn b02*.jn b03*.jn b04*.jn b06*.jn; done
node "$UP/rv.ts" "$BASE" off r0*.jn
for fn in qual assoc loc; do for m in normal stress; do echo "pkg2 $fn [$m] $(node "$NEW/compiler/src/jenny.ts" run pkg2/main.jn --fn $fn --gc-audit=$m 2>&1 | head -1 | cut -c1-200)"; done; echo "pkg2 $fn [base] $(node "$BASE/compiler/src/jenny.ts" run pkg2/main.jn --fn $fn 2>&1 | head -1)"; done
for m in default stress; do node "$UP/pair.ts" "$NEW" $m pair3/tc.jni pair3/tc.jn | grep -v '^check\|^unsupported'; done
for f in c0*.jn; do echo "$f new=[$(node "$NEW/compiler/src/jenny.ts" run $f --fn main 2>&1 | grep -m1 'Error:\|main：')] base=[$(node "$BASE/compiler/src/jenny.ts" run $f --fn main 2>&1 | grep -m1 'Error:\|main：')]"; done
echo "k01（D331，基线既有）new=[$(node "$NEW/compiler/src/jenny.ts" check k01_generic_struct_vecnew.jn 2>&1 | grep -m1 -oE 'TyCoverageError|零诊断通过')] base=[$(node "$BASE/compiler/src/jenny.ts" check k01_generic_struct_vecnew.jn 2>&1 | grep -m1 -oE 'TyCoverageError|零诊断通过')]"
node why.ts "$NEW" r06_assoc_own_only.jn
