#!/usr/bin/env bash
# 验收留出探针一键复跑（claude-acceptance，T-20261214-p06-1-backtick-raw-multiline-string）
# 用法：在仓库根执行 bash docs/tests/2026-12-14_p06_1_backtick_raw_multiline_string_acceptance_probes/run_probes.sh
# pos/ 与 cross 正例：check 零诊断，另跑 jrt、C99 64 位、C99 32 位 `--fn t`（退出码 0 = 断言通过；本机无 32 位 C 头文件时 c99_32 记 1，属环境）
set -u
D="$(cd "$(dirname "$0")" && pwd)"
J="node compiler/src/jenny.ts"
codes() { $J check "$@" 2>&1 | grep -oE '\[[EW][0-9]{4}[A-Z_]*' | tr -d '[' | sort | uniq -c | tr -s ' ' | tr '\n' ' '; }
runall() {
  local f="$1" a c6 c3
  $J run --fn t "$f" >/dev/null 2>&1; a=$?
  $J run --backend=c99 --fn t "$f" >/dev/null 2>&1; c6=$?
  $J run --backend=c99 --target-bits=32 --fn t "$f" >/dev/null 2>&1; c3=$?
  echo "jrt=$a c99_64=$c6 c99_32=$c3"
}
for f in "$D"/pos/*.jn; do echo "pos/$(basename "$f") check:[$(codes "$f")] $(runall "$f")"; done
for f in "$D"/neg/*.jn; do echo "neg/$(basename "$f") check:[$(codes "$f")]"; done
for d in "$D"/cross/*/; do
  b=$(basename "$d")
  line="cross/$b check:[$(codes "$d/case.jn")]"
  grep -q '^pub fn t()' "$d/case.jn" && line="$line $(runall "$d/case.jn")"
  [ -f "$d/case.jni" ] && grep -q 'jenny_test' "$d/case.jni" && line="$line test(jrt): $($J test "$d/case.jni" 2>&1 | tail -1) test(c99): $($J test --backend=c99 "$d/case.jni" 2>&1 | tail -1)"
  echo "$line"
done
