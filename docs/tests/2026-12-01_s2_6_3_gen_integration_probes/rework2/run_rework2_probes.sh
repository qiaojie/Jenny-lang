#!/bin/bash
# 用法：run_rework2_probes.sh <待验树根> <基线树根>（第 2 轮复核新增格：own 消耗判定改读检查器 inst.callParamModes 后的调用形态对抗）
NEW=$1; BASE=$2; DIR=$(cd "$(dirname "$0")" && pwd); UP=$(dirname "$DIR"); cd "$DIR"
for m in default stress; do node "$UP/rv.ts" "$NEW" $m s0*.jn; done
node "$UP/rv.ts" "$BASE" off s0*.jn
for m in default stress; do node "$UP/pair.ts" "$NEW" $m pair4/pa.jni pair4/pa.jn | grep -v '^check\|^unsupported'; done
# --unchecked 路径（gen 就地跑检查器写注解）
for f in "$UP"/rework/r06_assoc_own_only.jn "$UP"/rework/r07_assoc_own_free_borrow_samename.jn "$UP"/w1_own_temp_nongeneric.jn s01_typeparam_assoc.jn s03_default_method_self_call.jn; do
  echo "unchecked $(basename $f): $(node "$NEW/compiler/src/jenny.ts" run $f --fn main --unchecked --gc-audit=stress 2>&1 | head -1)"
done
(cd "$UP/rework/pkg2" && for fn in assoc qual loc; do echo "unchecked pkg2 $fn: $(node "$NEW/compiler/src/jenny.ts" run main.jn --fn $fn --unchecked --gc-audit=stress 2>&1 | head -1)"; done)
