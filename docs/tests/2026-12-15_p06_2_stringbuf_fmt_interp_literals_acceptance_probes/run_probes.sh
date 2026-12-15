#!/usr/bin/env bash
# 验收留出探针一键复跑（claude-acceptance，T-20261215-p06-2-stringbuf-fmt-interp-literals）
# 用法：在仓库根执行 bash docs/tests/2026-12-15_p06_2_stringbuf_fmt_interp_literals_acceptance_probes/run_probes.sh
# pos/：check 零诊断后逐个 pub fn 跑 jrt、jrt --target-bits=32、C99 64 位（--rt-audit=alloc）；名字含 fault/bad 的函数期望可恢复故障（退出码 1）
# neg/：只打印诊断码分布；sound/：打印诊断码并跑 jrt（期望修复后 check 拒绝）
# rework/（复核轮新增）：只打印诊断码分布，期望见 README
set -u
D="$(cd "$(dirname "$0")" && pwd)"
J="node compiler/src/jenny.ts"
codes() { $J check "$@" 2>&1 | grep -oE '\[[EW][0-9]{4}[A-Z_]*' | tr -d '[' | sort | uniq -c | tr -s ' ' | tr '\n' ' '; }
fns() { grep -oE '^pub fn [a-z0-9_]+' "$1" | awk '{print $3}'; }
for f in "$D"/pos/*.jn; do
  echo "pos/$(basename "$f") check:[$(codes "$f")]"
  for fn in $(fns "$f"); do
    $J run --fn "$fn" "$f" >/dev/null 2>&1; a=$?
    $J run --target-bits=32 --fn "$fn" "$f" >/dev/null 2>&1; b=$?
    $J run --backend=c99 --rt-audit=alloc --fn "$fn" "$f" >/dev/null 2>&1; c=$?
    echo "  $fn jrt=$a jrt32=$b c99_64_audit=$c"
  done
done
for f in "$D"/neg/*.jn; do echo "neg/$(basename "$f") check:[$(codes "$f")]"; done
for f in "$D"/rework/*.jn; do echo "rework/$(basename "$f") check:[$(codes "$f")]"; done
for f in "$D"/sound/*.jn; do
  echo "sound/$(basename "$f") check:[$(codes "$f")]"
  for fn in $(fns "$f"); do echo "  $fn jrt(--unchecked): $($J run --unchecked --fn "$fn" "$f" 2>&1 | grep -m1 -E '✓|✗')"; done
done
for d in "$D"/cross/*/; do
  echo "cross/$(basename "$d") check:[$(codes "$d/case.jn")] jrt=$($J run --fn t "$d/case.jn" >/dev/null 2>&1; echo $?) c99_64=$($J run --backend=c99 --fn t "$d/case.jn" >/dev/null 2>&1; echo $?)"
done
