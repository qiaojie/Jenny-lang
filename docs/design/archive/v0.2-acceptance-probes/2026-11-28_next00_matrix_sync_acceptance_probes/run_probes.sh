#!/bin/bash
# 用法：bash run_probes.sh <编译器仓根目录>（在验收 worktree 仓根执行；对基线副本与待验各跑一遍再 diff）
# 每个探针跑 check（默认门禁）与 check --allow-vnext，列诊断码
root=${1:-.}; P=docs/tests/2026-11-28_next00_matrix_sync_acceptance_probes
for f in $P/l*.jn $P/[mp]*/case.jn; do
  b=$(basename $f); [ "$b" = case.jn ] && b=$(basename $(dirname $f))
  o1=$(timeout 60 node $root/compiler/src/jenny.ts check $f 2>&1 | grep -oE '\[(E|W)[0-9]{4}' | sed 's/\[//' | paste -sd',' -); [ -z "$o1" ] && o1="0 诊断"
  o2=$(timeout 60 node $root/compiler/src/jenny.ts check --allow-vnext $f 2>&1 | grep -oE '\[(E|W)[0-9]{4}' | sed 's/\[//' | paste -sd',' -); [ -z "$o2" ] && o2="0 诊断"
  echo "$b	$o1	vnext:$o2"
done
