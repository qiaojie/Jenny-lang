#!/usr/bin/env bash
# 用法：bash run_probes.sh [jenny.ts 路径]（默认仓库内 compiler/src/jenny.ts）
set -u
here=$(cd "$(dirname "$0")" && pwd)
J=${1:-"$here/../../../compiler/src/jenny.ts"}
for f in "$here"/*.jn; do
  printf '%-32s ' "$(basename "$f")"
  node "$J" check "$f" 2>&1 | grep -oE '\[E0[0-9]{3}|TyCoverageError' | sort | uniq -c | tr '\n' ' '
  echo
done
