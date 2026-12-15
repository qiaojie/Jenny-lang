#!/usr/bin/env bash
# 用法：bash run_defects.sh <仓库根目录>；在待验树与 merge-base 基线树各跑一遍对照（范围外/基线既有缺陷探针，见报告 §5）
set -u; ROOT=${1:?需要仓库根目录}; J="node $ROOT/compiler/src/jenny.ts"; D=$(cd "$(dirname "$0")" && pwd)
pick() { grep -o '✓ main：pass\|✗ main：.*\|E0[0-9]*_[A-Z_]*\|^-\?[0-9]\+$\|LAYOUT_UNRESOLVED[^（]*' | head -1 | cut -c1-110; }
for f in "$D"/f1_*.jn; do echo "F1 $(basename $f) | jrt32: $($J run "$f" --fn main --target-bits=32 2>&1 | pick) | check64: $($J check "$f" 2>&1 | grep -o 'E0[0-9]*_[A-Z_]*\|零诊断通过' | head -1)"; done
for f in "$D"/f2_*.jn "$D"/f3_*.jn; do echo "$(basename $f) | check: $($J check "$f" 2>&1 | grep -o 'E0[0-9]*_[A-Z_]*\|零诊断通过' | head -1) | jrt: $($J run "$f" --fn main 2>&1 | pick) | c99: $($J run --backend=c99 "$f" --fn main 2>&1 | tail -1 | pick)"; done
