#!/bin/bash
# 用法：run_cuts.sh <刀>…；在 HEAD 导出副本上动刀，跑规范语料、E28/E29 矩阵与 d144 探针
SP=/tmp/claude-1000/-home-ubuntu-workspace-jenny/74015c59-f46a-498f-a940-9ebf392f29aa/scratchpad
P=/home/ubuntu/workspace/jenny/docs/tests/2026-11-17_s2_2_4_acceptance_probes
for cut in "$@"; do
  W=$SP/mut_$cut; rm -rf $W; mkdir -p $W
  (cd /home/ubuntu/workspace/jenny && git archive HEAD compiler library docs/design/specs | tar -x -C $W)
  ln -s /home/ubuntu/workspace/jenny/compiler/node_modules $W/compiler/node_modules
  python3 $P/mutate.py $W $cut || { echo "### $cut 动刀失败"; continue; }
  cd $W/compiler; echo "### $cut"
  echo "-- spec_corpus: $(node tools/spec_corpus.ts 2>&1 | grep -E '❌|共 ' | tr '\n' ' ' | cut -c1-600)"
  echo "-- E28: $(node tools/soundness_matrix.ts --matrix=type 2>&1 | grep -E 'E28|❌' | tr '\n' ' ' | cut -c1-400)"
  $P/run_check.sh $W/compiler $P/d144 > $SP/cut_$cut.txt; diff <(sed 's/^[✗ ] //' $SP/d144_head.txt | awk '{print $1,$3}') <(sed 's/^[✗ ] //' $SP/cut_$cut.txt | awk '{print $1,$3}') | grep '^>' | tr '\n' ' ' | sed 's/^/-- d144 探针变化: /'; echo
  cd /; rm -rf $W
done
