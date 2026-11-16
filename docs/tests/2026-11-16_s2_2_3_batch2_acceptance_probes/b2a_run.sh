#!/bin/bash
# 用法：b2a_run.sh <刀>；在 0067a132 的导出副本上动刀，跑规范语料、规则矩阵、jrt / exec / diagnostics 单测与留出探针
set -u
SP=/tmp/claude-1000/-home-ubuntu-workspace-jenny/7f8c4a35-a722-4937-8490-389d6b0c92dd/scratchpad
P=/home/ubuntu/workspace/jenny/docs/tests/2026-11-16_s2_2_3_batch2_acceptance_probes
cut=$1; W=$SP/mutB_$cut; rm -rf $W; mkdir -p $W
(cd /home/ubuntu/workspace/jenny && git archive 0067a132 | tar -x -C $W)
ln -s /home/ubuntu/workspace/jenny/compiler/node_modules $W/compiler/node_modules
python3 $P/b2a_mutate.py $W $cut || exit 9
cd $W/compiler
echo "### $cut"
echo "-- spec_corpus"; node tools/spec_corpus.ts 2>&1 | grep -E "❌|共 " | head -20
echo "-- soundness_matrix"; node tools/soundness_matrix.ts 2>&1 | grep -E "异常|FAIL|✗|❌" | head -6
for t in tests/runtime/jrt_tests.ts tests/runtime/exec_tests.ts tests/diagnostics/*.ts; do
  [ -f "$t" ] || continue
  out=$(node $t 2>&1); rc=$?
  echo "-- $t rc=$rc"; echo "$out" | grep -E "^not ok|✖ " | head -8
done
echo "-- probes"
for pr in "z03_exits_legal loopBreak tryExit nested passGuard ifBoth manyIter twoRoots" "z05_alias_legal elemRoot" "z07_d121_enum_hook checkAll" "z06_d119_sources eVec eRet eUntyped" "z09_nested_drop_outer dropOuterInInner" "z14_param_alias alias" "z02_deep_chain bad40 good40"; do
  set -- $pr; f=$1; shift
  for fn in "$@"; do printf "   %s:%s " $f $fn; node src/jenny.ts run $P/$f.jn --fn $fn --unchecked 2>&1 | grep -E "^[✓✗]" | sed 's/@.*//' | cut -c1-110; done
done
for fn in mutSelf ownSelf compound dropRoot guardWrite; do printf "   z04:%s " $fn; node src/jenny.ts run $P/z04_bypass_forms.jn --fn $fn --unchecked 2>&1 | grep -E "^[✓✗]" | sed 's/@.*//' | cut -c1-110; done
