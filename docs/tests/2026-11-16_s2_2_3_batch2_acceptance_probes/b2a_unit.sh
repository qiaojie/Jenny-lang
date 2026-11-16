#!/bin/bash
# 用法：b2a_unit.sh <刀>…；每刀只跑 jrt / exec 单测，给出第一处失败的测试名与断言信息（单测遇到第一处失败即中止）
SP=/tmp/claude-1000/-home-ubuntu-workspace-jenny/7f8c4a35-a722-4937-8490-389d6b0c92dd/scratchpad
P=/home/ubuntu/workspace/jenny/docs/tests/2026-11-16_s2_2_3_batch2_acceptance_probes
for cut in "$@"; do
  W=$SP/mutU_$cut; rm -rf $W; mkdir -p $W
  (cd /home/ubuntu/workspace/jenny && git archive 0067a132 compiler | tar -x -C $W)
  ln -s /home/ubuntu/workspace/jenny/compiler/node_modules $W/compiler/node_modules
  python3 $P/b2a_mutate.py $W $cut >/dev/null || { echo "$cut 动刀失败"; continue; }
  cd $W/compiler; echo "### $cut"
  for t in tests/runtime/jrt_tests.ts tests/runtime/exec_tests.ts; do
    out=$(node $t 2>&1); rc=$?
    [ $rc -eq 0 ] && { echo "  $t 通过"; continue; }
    last=$(echo "$out" | grep -E "^ok [0-9]+" | tail -1 | sed -E 's/^ok ([0-9]+).*/\1/')
    nxt=$(grep -E '^test\("' $t | sed -n "$(( ${last:-0} + 1 ))p" | sed -E 's/^test\("([^"]*)".*/\1/' | cut -c1-90)
    msg=$(echo "$out" | grep -E "AssertionError|Error:|actual|expected" | head -2 | tr '\n' ' ' | cut -c1-200)
    echo "  $t 红：第 $(( ${last:-0} + 1 )) 项「$nxt」 $msg"
  done
  for pr in "z14_param_alias alias" "z02_deep_chain bad40"; do set -- $pr; printf "  %s:%s " $1 $2; node src/jenny.ts run $P/$1.jn --fn $2 --unchecked 2>&1 | grep -E "^[✓✗]" | sed 's/@.*//' | cut -c1-110; done
  cd /; rm -rf $W
done
