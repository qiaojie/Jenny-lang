#!/usr/bin/env bash
# 用法：bash run_probes.sh <仓库根（含 compiler/）>
# 对每个 H*/case.jn 跑真实 CLI `jenny check`，比对首行 `// expect:` 与实际诊断码集合（精确集合比对；`-` 表示零诊断）。
ROOT="${1:?需要仓库根目录}"
DIR="$(cd "$(dirname "$0")" && pwd)"
fail=0
for d in "$DIR"/H*/; do
  name=$(basename "$d")
  exp=$(head -1 "$d/case.jn" | sed -E 's#^// expect: *##')
  out=$(node "$ROOT/compiler/src/jenny.ts" check "$d/case.jn" 2>&1)
  act=$(printf '%s\n' "$out" | grep -oE '\b[EW][0-9]{4}' | sort -u | paste -sd, -)
  [ -z "$act" ] && act="-"
  if [ "$act" = "$exp" ]; then st=OK; else st=MISMATCH; fail=1; fi
  printf '%-48s expect=%-8s actual=%-12s %s\n' "$name" "$exp" "$act" "$st"
done
exit $fail
