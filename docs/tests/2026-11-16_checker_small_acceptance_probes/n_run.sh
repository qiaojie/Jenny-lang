#!/bin/bash
# 用法：m_run.sh <cut>；在 df0cd83e 的导出副本上动刀，跑规范语料、规则矩阵、exec / diagnostics 单测
set -u
SP=/tmp/claude-1000/-home-ubuntu-workspace-jenny/7f8c4a35-a722-4937-8490-389d6b0c92dd/scratchpad
P=/home/ubuntu/workspace/jenny/docs/tests/2026-11-16_checker_small_acceptance_probes
cut=$1; W=$SP/mutS_$cut; rm -rf $W; mkdir -p $W
(cd /home/ubuntu/workspace/jenny && git archive df0cd83e | tar -x -C $W)
ln -s /home/ubuntu/workspace/jenny/compiler/node_modules $W/compiler/node_modules
python3 $P/n_mutate.py $W $cut || exit 9
cd $W/compiler
echo "### $cut"
echo "-- spec_corpus"; node tools/spec_corpus.ts 2>&1 | grep -E "❌|共 " | head -20
echo "-- soundness_matrix(rule)"; node tools/soundness_matrix.ts 2>&1 | grep -E "异常|anomal|FAIL|✗|❌" | head -8
for t in tests/runtime/exec_tests.ts tests/diagnostics/*.ts tests/predicates/*.ts; do
  [ -f "$t" ] || continue
  out=$(node $t 2>&1); rc=$?
  echo "-- $t rc=$rc $(echo "$out" | grep -cE "AssertionError|✗|❌|FAIL") fails"
done
