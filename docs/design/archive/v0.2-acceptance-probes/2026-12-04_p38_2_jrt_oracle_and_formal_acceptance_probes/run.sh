#!/usr/bin/env bash
# 用法：bash run.sh <仓库根> [探针...]
# ok/、fp/：每个 *.jn（或含 case.jn 的目录）先 jenny check 比对 // expect:，再按 // run: test=pass 跑 jenny run，输出含 pass 记 OK；
#           ok/ 为五维合法正例（值可区分），fp/ 为验收发现的 EXCLUSIVE_VIOLATION 误报最小复现（期望 pass）。
# byp/：逐个 pub fn b_* 跑 jenny run --unchecked --fn，输出须含 EXCLUSIVE_VIOLATION（绕检反例，jrt 须独立检出）。
ROOT="${1:?}"; shift
DIR="$(cd "$(dirname "$0")" && pwd)"
J="$ROOT/compiler/src/jenny.ts"
fail=0
targets=("$@"); [ ${#targets[@]} -eq 0 ] && targets=("$DIR"/ok/K* "$DIR"/fp/F*.jn "$DIR"/byp/B*.jn "$DIR"/rework/ok/R*.jn "$DIR"/rework/byp/C*.jn)
for f in "${targets[@]}"; do
  src="$f"; [ -d "$f" ] && src="$f/case.jn"
  name="$(basename "$f")"
  if [[ "$f" == */byp/* ]]; then
    for fn in $(grep -oE '^pub fn b_[a-z0-9_]+' "$src" | sed 's/^pub fn //'); do
      out=$(node "$J" run "$src" --unchecked --fn "$fn" 2>&1)
      st=OK; printf '%s' "$out" | grep -q "EXCLUSIVE_VIOLATION" || { st=MISMATCH; fail=1; }
      printf '%-34s %-32s want=EXCLUSIVE_VIOLATION %s\n' "$name" "$fn" "$st"
    done
    continue
  fi
  exp=$(grep -m1 -oE '^// expect: .*' "$src" | sed -E 's#^// expect: *##')
  out=$(node "$J" check "$src" 2>&1)
  act=$(printf '%s\n' "$out" | grep -oE '\b[EW][0-9]{4}' | sort -u | paste -sd, -)
  [ -z "$act" ] && act="-"
  st=OK; [ "$act" = "$exp" ] || { st=MISMATCH; fail=1; }
  printf '%-34s check expect=%-6s actual=%-10s %s\n' "$name" "$exp" "$act" "$st"
  out=$(node "$J" run "$src" 2>&1)
  st=OK; printf '%s' "$out" | grep -qE '^✓ .*：pass' && ! printf '%s' "$out" | grep -qE '^✗' || { st=MISMATCH; fail=1; }
  printf '%-34s run   want=pass %s %s\n' "$name" "$st" "$(printf '%s' "$out" | grep -oE 'EXCLUSIVE_VIOLATION' | head -1)"
done
exit $fail
