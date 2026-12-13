#!/usr/bin/env bash
# 验收留出探针一键复跑（claude-acceptance，T-20261213-s3-spin-3-const-fn-eval-g65）
# 用法：在仓库根执行 bash docs/tests/2026-12-13_s3_spin_3_const_fn_eval_g65_acceptance_probes/run_probes.sh
# 输出每个探针的 check 诊断码集合；pos/ 与 cross 正例另跑 jrt、C99 64 位、C99 32 位 `--fn t`（退出码 0 = 断言通过）。
set -u
D="$(cd "$(dirname "$0")" && pwd)"
J="node compiler/src/jenny.ts"
codes() { $J check "$@" 2>&1 | grep -oE '\[E[0-9]{4}' | tr -d '[' | sort -u | tr '\n' ' '; }
runall() {
  local f="$1"; shift
  local a c6 c3
  $J run --fn t "$@" "$f" >/dev/null 2>&1; a=$?
  $J run --backend=c99 --fn t "$@" "$f" >/dev/null 2>&1; c6=$?
  $J run --backend=c99 --target-bits=32 --fn t "$@" "$f" >/dev/null 2>&1; c3=$?
  echo "jrt=$a c99_64=$c6 c99_32=$c3"
}
for f in "$D"/pos/*.jn; do
  b=$(basename "$f")
  case "$b" in
    g01_exp1.jn) echo "pos/$b [--target=i686-pc-windows-msvc] check: $(codes --target=i686-pc-windows-msvc "$f")"; continue;;
    g01_exp2.jn) echo "pos/$b [--target=armv7-unknown-linux-gnueabihf] check: $(codes --target=armv7-unknown-linux-gnueabihf "$f")"; continue;;
    g01_exp3.jn) echo "pos/$b [--target=x86_64-unknown-freebsd] check: $(codes --target=x86_64-unknown-freebsd "$f")"; continue;;
    g01_exp4.jn) echo "pos/$b [--target=aarch64-apple-darwin] check: $(codes --target=aarch64-apple-darwin "$f")"; continue;;
  esac
  echo "pos/$b check: $(codes "$f")  $(grep -q '^pub fn t()' "$f" && runall "$f")"
done
for f in "$D"/neg/*.jn; do
  b=$(basename "$f")
  if [ "$b" = "n17_usize_width_32.jn" ]; then
    echo "neg/$b check(64): $(codes "$f") check(32): $(codes --target-bits=32 "$f")"; continue
  fi
  echo "neg/$b check: $(codes "$f")"
done
for d in "$D"/cross/*/; do
  b=$(basename "$d")
  echo "cross/$b check: $(codes "$d/case.jn")  $(grep -q 'pub fn t()' "$d/case.jn" && runall "$d/case.jn")"
done
for f in "$D"/defect/*.jn; do
  b=$(basename "$f")
  echo "defect/$b check: $(codes "$f")  $(grep -q '^pub fn t()' "$f" && $J run --fn t "$f" 2>&1 | tail -1)"
done
# ---- 返工复核轮（2026-12-14）新增：rework/ ----
R="$D/rework"
if [ -d "$R" ]; then
  for f in "$R"/pos/*.jn; do echo "rework/pos/$(basename "$f") check: $(codes "$f")  $(grep -q '^pub fn t()' "$f" && runall "$f")"; done
  for f in "$R"/neg/*.jn; do echo "rework/neg/$(basename "$f") check: $(codes "$f")"; done
  for d in "$R"/cross/*/; do echo "rework/cross/$(basename "$d") check: $(codes "$d/case.jn")  $(grep -q 'pub fn t()' "$d/case.jn" && runall "$d/case.jn")"; done
  for f in "$R"/defect/*.jn; do echo "rework/defect/$(basename "$f") check: $(codes "$f")  $(grep -q '^pub fn t()' "$f" && runall "$f")"; done
fi
# ---- 返工复核轮 2（2026-12-14）新增：rework2/ ----
R2="$D/rework2"
if [ -d "$R2" ]; then
  for f in "$R2"/pos/*.jn; do echo "rework2/pos/$(basename "$f") check: $(codes "$f")  $(runall "$f")"; done
  for d in "$R2"/cross/*/; do echo "rework2/cross/$(basename "$d") check: $(codes "$d/case.jn")  $(runall "$d/case.jn")"; done
fi
