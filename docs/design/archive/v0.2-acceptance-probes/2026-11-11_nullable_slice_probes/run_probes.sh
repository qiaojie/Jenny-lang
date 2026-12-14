#!/usr/bin/env bash
# 对 cases/ 与 proto/ 下每个探针跑 `jenny check`，打印诊断码与首条报文（P-27 §1.2、§3.2）。
# 用法：bash run_probes.sh <编译器目录>   例：bash run_probes.sh ../../../compiler（现状）或 <导出副本>/compiler（原型）
set -u
here=$(cd "$(dirname "$0")" && pwd)
cc=$(cd "$1" && pwd)
for f in $(ls "$here"/cases/*.jn "$here"/proto/*.jn | sort -V); do
  r=$(cd "$cc" && node src/jenny.ts check "$f" 2>&1 | grep -o "\[[EW][0-9]*_[A-Z_]*\][^│]*\|零诊断通过" | head -3 | cut -c1-120 | tr '\n' ' ')
  echo "$(basename "$(dirname "$f")")/$(basename "$f" .jn)	$r"
done
