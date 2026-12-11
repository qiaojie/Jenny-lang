#!/usr/bin/env bash
# 用法：bash run_probes.sh <仓库根>；逐个 check 并比对首行 "// expect:"（OK 表示 0 诊断）
set -u
ROOT="${1:?repo root}"; DIR="$(cd "$(dirname "$0")" && pwd)"; fail=0; n=0
for f in "$DIR"/*.jn; do
  n=$((n+1)); exp=$(head -1 "$f" | sed -E 's#// expect: ##')
  out=$(node "$ROOT/compiler/src/jenny.ts" check "$f" 2>&1)
  if [ "$exp" = "OK" ]; then
    if echo "$out" | grep -qE '\[[EW][0-9]{4}'; then echo "FAIL $(basename "$f"): 期望 0 诊断"; fail=$((fail+1)); else echo "ok   $(basename "$f")"; fi
  else
    if echo "$out" | grep -q "\[$exp"; then echo "ok   $(basename "$f") ($exp)"; else echo "FAIL $(basename "$f"): 期望 $exp"; fail=$((fail+1)); fi
  fi
done
echo "$((n-fail))/$n"; [ "$fail" -eq 0 ]
