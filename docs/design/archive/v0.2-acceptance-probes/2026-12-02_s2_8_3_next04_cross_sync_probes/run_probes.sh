#!/usr/bin/env bash
# 用法：bash run_probes.sh <仓库根>；每个探针目录 case.jn 首行 `// expect: <码,码|->`，
# 用真实 CLI `jenny check` 跑并按错误/警告码集合精确比对（--ai-json 取码）。
set -u
ROOT=${1:?仓库根}
DIR=$(cd "$(dirname "$0")" && pwd)
pass=0; fail=0
for d in "$DIR"/*/; do
  n=$(basename "$d")
  exp=$(head -1 "$d/case.jn" | sed -n 's#^// expect: *##p')
  out=$(cd "$d" && node "$ROOT/compiler/src/jenny.ts" check case.jn --ai-json 2>/dev/null)
  got=$(printf '%s' "$out" | grep -oE '"code" *: *"[EW][0-9]{4}' | grep -oE '[EW][0-9]{4}' | sort -u | paste -sd, -)
  [ -z "$got" ] && got="-"
  want=$(printf '%s' "$exp" | tr ',' '\n' | sort -u | paste -sd, -)
  if [ "$got" = "$want" ]; then pass=$((pass+1)); echo "ok   $n  ($got)"; else fail=$((fail+1)); echo "FAIL $n  want=$want got=$got"; fi
done
echo "合计：通过 $pass，不符 $fail"
[ $fail -eq 0 ]
