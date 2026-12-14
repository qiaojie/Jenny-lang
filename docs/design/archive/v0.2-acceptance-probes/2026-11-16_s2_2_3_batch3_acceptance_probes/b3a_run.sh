#!/bin/bash
# 用法：b3a_run.sh <刀>…；在 9fff3189 的导出副本上动刀，跑规范语料、jrt / exec / diagnostics 单测（给出第一处失败的测试名）与留出探针
SP=/tmp/claude-1000/-home-ubuntu-workspace-jenny/7f8c4a35-a722-4937-8490-389d6b0c92dd/scratchpad
P=/home/ubuntu/workspace/jenny/docs/tests/2026-11-16_s2_2_3_batch3_acceptance_probes
for cut in "$@"; do
  W=$SP/mutC_$cut; rm -rf $W; mkdir -p $W
  (cd /home/ubuntu/workspace/jenny && git archive 9fff3189 | tar -x -C $W)
  ln -s /home/ubuntu/workspace/jenny/compiler/node_modules $W/compiler/node_modules
  python3 $P/b3a_mutate.py $W $cut >/dev/null || { echo "$cut 动刀失败"; continue; }
  cd $W/compiler; echo "### $cut"
  echo "-- spec_corpus: $(node tools/spec_corpus.ts 2>&1 | grep -E '❌|共 ' | tr '\n' ' ' | cut -c1-400)"
  for t in tests/runtime/jrt_tests.ts tests/runtime/exec_tests.ts tests/diagnostics/run_tests.ts; do
    out=$(node $t 2>&1); rc=$?
    [ $rc -eq 0 ] && { echo "-- $t 通过"; continue; }
    last=$(echo "$out" | grep -E "^ok [0-9]+" | tail -1 | sed -E 's/^ok ([0-9]+).*/\1/')
    nxt=$(grep -E '^test\("' $t | sed -n "$(( ${last:-0} + 1 ))p" | sed -E 's/^test\("([^"]*)".*/\1/' | cut -c1-80)
    echo "-- $t 红：第 $(( ${last:-0} + 1 )) 项「$nxt」"
  done
  # 探针：c03 改为引用本副本的 jrt
  sed "s#../../../compiler/runtime/jrt.ts#$W/compiler/runtime/jrt.ts#" $P/c03_destroy.ts > $W/c03.ts
  echo "-- c03: $(node $W/c03.ts 2>&1 | grep -E 'NOT OK|passed' | cut -c1-120 | tr '\n' ' ')"
  echo "-- c01 check: $(node src/jenny.ts check $P/c01_d142_more.jn 2>&1 | grep -oE '^ *[0-9]+ \|' | tr -d ' |' | tr '\n' ',')"
  for pr in "c02_d142_run good" "c04_d140_more loopDrop" "c05_d140_bypass outer"; do set -- $pr; printf -- "-- %s:%s " $1 $2; node src/jenny.ts run $P/$1.jn --fn $2 --unchecked 2>&1 | grep -E "^[✓✗]" | sed 's/ @.*//' | cut -c1-110; done
  cd /; rm -rf $W
done
