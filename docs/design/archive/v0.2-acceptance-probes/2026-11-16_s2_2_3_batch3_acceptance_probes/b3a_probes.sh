#!/bin/bash
# 用法：b2a_probes.sh <编译器目录>；逐个探针给出 check 的诊断码与每个函数的 run 结果（检查器拒绝的文件用 --unchecked 跑）
P=/home/ubuntu/workspace/jenny/docs/tests/2026-11-16_s2_2_3_batch3_acceptance_probes
cd $1
for f in $P/c*.jn; do
  b=$(basename $f .jn)
  codes=$(node src/jenny.ts check $f 2>&1 | grep -oE "\[E[0-9]{4}_[A-Z_]+\]" | sort | uniq -c | tr -s ' ' | tr '\n' ' ')
  echo "## $b  check: ${codes:-零诊断}"
  flag=""; [ -n "$codes" ] && flag="--unchecked"
  for fn in $(grep -oE "^fn [a-zA-Z0-9]+\(\) -> i64" $f | awk '{print $2}' | tr -d '()'); do
    printf "   %-28s " $fn; node src/jenny.ts run $f --fn $fn $flag 2>&1 | grep -E "^[✓✗]" | sed 's/ @.*//; s/^[✓✗] [^：]*：//' | cut -c1-120
  done
done
