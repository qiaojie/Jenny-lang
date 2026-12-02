#!/usr/bin/env bash
# 用法：run_probes.sh <新树根> <基线树根> [探针文件...]
# 对每个探针分别用新树 / 基线树的 jenny check 列出诊断码（文件:行:列 码），含 `fn entry` 的再跑 run --fn entry
NEW=$1; BASE=$2; shift 2
codes() { node "$1/compiler/src/jenny.ts" check "$2" 2>&1 | grep -oE '^ --> [^ ]+|\[[EW][0-9]{4}[A-Z_]*\]' | paste -sd' ' | sed -E 's# --> [^ ]*/##g'; }
for f in "$@"; do
  echo "=== $f"
  echo "  NEW : $(codes "$NEW" "$f")"
  echo "  BASE: $(codes "$BASE" "$f")"
  if grep -q '^fn entry' "$f"; then
    echo "  RUN NEW : $(node "$NEW/compiler/src/jenny.ts" run "$f" --fn entry 2>&1 | tail -2 | paste -sd' ')"
    echo "  RUN BASE: $(node "$BASE/compiler/src/jenny.ts" run "$f" --fn entry --unchecked 2>&1 | tail -2 | paste -sd' ')"
  fi
done
