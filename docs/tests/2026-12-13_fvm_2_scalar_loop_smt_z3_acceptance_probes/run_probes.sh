#!/bin/bash
# 用法：bash run_probes.sh [仓库根]（默认本目录上溯三级）。需 z3（PATH / JENNY_SMT_BIN）。
DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT="${1:-$(cd "$DIR/../../.." && pwd)}"
J="node $ROOT/compiler/src/jenny.ts"
pass=0; fail=0
while IFS=$'\t' read -r path args exp note; do
  case "$path" in ''|\#*) continue;; esac
  [ "$args" = "-" ] && args=""
  out="$($J verify "$DIR/$path" --json $args 2>/dev/null)"
  st="$(printf '%s' "$out" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{console.log(JSON.parse(s).status)}catch{console.log("NOJSON")}})')"
  ok=0
  if [ "$exp" = "!verified" ]; then [ "$st" != "verified" ] && [ "$st" != "NOJSON" ] && ok=1; else [ "$st" = "$exp" ] && ok=1; fi
  if [ $ok = 1 ]; then pass=$((pass+1)); echo "PASS $path $args => $st"; else fail=$((fail+1)); echo "FAIL $path $args => $st（期望 $exp）$note"; fi
done < "$DIR/expect.tsv"
echo "合计：通过 $pass，失败 $fail"
[ $fail = 0 ]
