#!/bin/bash
# usage: run.sh <compiler-root>  → prints name, expect, codes, run
J=$1/compiler/src/jenny.ts
while IFS=$'\t' read -r k exp run; do
  codes=$(node $J check $k.jn 2>&1 | grep -o '\[E[0-9]*_' | tr -d '[_' | sort | uniq -c | awk '{printf "%s%s ", $2, ($1>1?"x"$1:"")}')
  crash=$(node $J check $k.jn 2>&1 | grep -c '内部错误\|at .*decl_check')
  r="-"
  if [ "$run" = run ] && [ -z "$codes" ]; then r=$(node $J run --fn go $k.jn 2>&1 | tail -1 | cut -c1-70); fi
  echo -e "$k\t$exp\t${codes:-none}\t$r\tcrash=$crash"
done < expect.tsv
