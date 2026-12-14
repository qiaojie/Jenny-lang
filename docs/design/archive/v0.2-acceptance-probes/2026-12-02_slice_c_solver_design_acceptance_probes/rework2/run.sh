#!/usr/bin/env bash
# 用法：bash run.sh [jenny.ts 路径]；逐文件打印诊断码与条数（空 = 零诊断），对照各文件第 2 行注释的 HEAD 实测
set -u
here=$(cd "$(dirname "$0")" && pwd)
J=${1:-"$here/../../../../compiler/src/jenny.ts"}
for f in "$here"/*.jn; do
  printf '%-34s ' "$(basename "$f")"
  node "$J" check "$f" 2>&1 | grep -oE '\[E0[0-9]{3}|TyCoverageError' | sort | uniq -c | tr '\n' ' '
  echo
done
