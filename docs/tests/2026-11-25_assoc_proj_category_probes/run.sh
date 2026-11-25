#!/bin/bash
# 用法（仓库根目录）：BASE=<merge-base 副本>/compiler/src/jenny.ts bash docs/tests/2026-11-25_assoc_proj_category_probes/run.sh <探针文件>
# 输出：<文件> | base: <诊断码或 OK> | new: <诊断码或 OK>
f=$1
N=${NEW:-compiler/src/jenny.ts}
B=${BASE:?需要 BASE=<基线副本>/compiler/src/jenny.ts}
nb=$(node $B check $f --allow-vnext 2>&1 | grep -oE 'E[0-9]{4}[A-Z_]*' | sort -u | tr '\n' ' ')
nn=$(node $N check $f --allow-vnext 2>&1 | grep -oE 'E[0-9]{4}[A-Z_]*' | sort -u | tr '\n' ' ')
echo "$(basename $f) | base: ${nb:-OK} | new: ${nn:-OK}"
