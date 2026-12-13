#!/usr/bin/env bash
# 用法：bash run_probes.sh <仓库根> [基线根] [文件 glob...]
# 对每个探针跑 check，打印诊断码摘要（新树 / 基线并列）
ROOT=${1:?repo root}; BASE=${2:-}; shift 2 || shift $#
here=$(cd "$(dirname "$0")" && pwd)
files=("$@"); [ ${#files[@]} -eq 0 ] && files=($(cd "$here" && ls *.jn */*.jn 2>/dev/null | grep -v '\.jni$'))
codes() { node "$1/compiler/src/jenny.ts" check "$here/$2" 2>&1 | grep -oE '\b[EW][0-9]{4}[A-Z_]*' | sed -E 's/^([EW][0-9]{4}).*/\1/' | sort | uniq -c | awk '{printf "%s×%s ",$2,$1}'; }
for f in "${files[@]}"; do
  n=$(codes "$ROOT" "$f"); line="$f | new: ${n:-∅}"
  [ -n "$BASE" ] && { b=$(codes "$BASE" "$f"); line="$line | base: ${b:-∅}"; }
  echo "$line"
done
