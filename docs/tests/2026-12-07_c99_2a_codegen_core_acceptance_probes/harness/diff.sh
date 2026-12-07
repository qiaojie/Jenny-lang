#!/bin/bash
C=$1; F=$2; shift 2
H=$(cd "$(dirname "$0")" && pwd)
mkdir -p /tmp/acc_c99
fns=$(grep -oE '^fn (p_[a-z0-9_]+)\(\)' "$F" | sed -E 's/^fn (p_[a-z0-9_]+)\(\)/\1/')
cd $C
node src/jenny.ts check "$F" "$@" >/tmp/acc_c99/check.out 2>&1 || { echo "CHECK FAIL"; grep -E 'E[0-9]{4}' /tmp/acc_c99/check.out | head; exit 3; }
node "$H/jrt_vals.ts" $C "$F" $fns > /tmp/acc_c99/jrt.out 2>&1
: > /tmp/acc_c99/c99.out
for f in $fns; do
  out=$(node src/jenny.ts run "$F" --backend=c99 --fn $f --rt-audit=alloc --cache-dir=/tmp/acc_c99/cache "$@" 2>&1); ec=$?
  fault=$(echo "$out" | grep -oE 'FAULT\] [A-Z_]+' | head -1 | sed 's/FAULT\] //')
  live=$(echo "$out" | grep -oE 'LIVE_ALLOCS\([a-z0-9_]+\)=[0-9]+' | sed -E 's/.*=//')
  if echo "$out" | grep -qE "runtime error|AddressSanitizer|LeakSanitizer"; then line="$f => SANITIZER $(echo "$out" | grep -E "runtime error|Sanitizer" | head -1 | cut -c1-200)"
  elif [ -n "$fault" ]; then line="$f => fault $fault"
  elif [ $ec -eq 0 ] && [ "$live" = "0" ]; then line="$f => $(echo "$out" | head -1)"
  else line="$f => ?? exit=$ec live=$live $(echo "$out" | tr '\n' ' ' | cut -c1-400)"; fi
  echo "$line" >> /tmp/acc_c99/c99.out
done
sort /tmp/acc_c99/c99.out > /tmp/acc_c99/c99.n
sort /tmp/acc_c99/jrt.out > /tmp/acc_c99/jrt.n
diff /tmp/acc_c99/jrt.n /tmp/acc_c99/c99.n && echo "IDENTICAL ($(wc -l < /tmp/acc_c99/jrt.n) fns)"
