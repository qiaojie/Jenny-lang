#!/bin/bash
# 用法：bash run_probes.sh <编译器仓根目录>（在仓根执行；对基线副本与待验各跑一遍再 diff）
# h*/m*/p* 跑 check 列诊断码；r* 跑 jenny run 列结果
root=${1:-.}; P=docs/tests/2026-11-27_s2_4_prep_cleanup_acceptance_probes
for f in $P/h*.jn $P/[mp]*/case.jn $P/r*.jn; do
  b=$(basename $f); [ "$b" = case.jn ] && b=$(basename $(dirname $f))
  case $b in
    r*) out=$(timeout 60 node $root/compiler/src/jenny.ts run $f 2>&1 | grep -oE '^run：.*|\[(E|W)[0-9]{4}|未定义的方法 rec\.[a-z]+|\[LEAK\]' | sort -u | paste -sd' ' -);;
    *) out=$(timeout 60 node $root/compiler/src/jenny.ts check $f 2>&1 | grep -oE '\[(E|W)[0-9]{4}|TyCoverageError' | sed 's/\[//' | paste -sd',' -); [ -z "$out" ] && out="0 诊断";;
  esac
  echo "$b	$out"
done
