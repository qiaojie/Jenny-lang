#!/usr/bin/env bash
# 用法：bash run.sh <仓库根> [探针...]；每个 H*.jn（或含 case.jn 的 H* 目录）跑 jenny check，比对 // expect:；
# 有 // run: fn=want 时再跑 jenny run --fn fn（fn 为 test 时跑蓝图 test 块，断言计算值），输出含 want 记 OK
ROOT="${1:?}"; shift
DIR="$(cd "$(dirname "$0")" && pwd)"
J="$ROOT/compiler/src/jenny.ts"
fail=0
targets=("$@"); [ ${#targets[@]} -eq 0 ] && targets=("$DIR"/local/H*.jn "$DIR"/mod/H* "$DIR"/arena/H*.jn "$DIR"/d371/H*.jn "$DIR"/rework/H*.jn "$DIR"/rework/H73_mod_pred)
for f in "${targets[@]}"; do
  src="$f"; [ -d "$f" ] && src="$f/case.jn"
  name="$(basename "$f")"
  exp=$(grep -m1 -oE '^// expect: .*' "$src" | sed -E 's#^// expect: *##')
  out=$(node "$J" check "$src" 2>&1)
  act=$(printf '%s\n' "$out" | grep -oE '\b[EW][0-9]{4}' | sort -u | paste -sd, -)
  [ -z "$act" ] && act="-"
  st=OK; [ "$act" = "$exp" ] || { st=MISMATCH; fail=1; }
  printf '%-34s expect=%-10s actual=%-14s %s\n' "$name" "$exp" "$act" "$st"
  [ "$st" = MISMATCH ] && [ -n "$VERBOSE" ] && printf '%s\n' "$out" | grep -E '[EW][0-9]{4}' | head -4 | sed 's/^/    /'
  for spec in $(grep -m1 -oE '^// run: .*' "$src" | sed -E 's#^// run: *##'); do
    fn="${spec%%=*}"; want="${spec#*=}"
    if [ "$fn" = test ]; then out=$(node "$J" run "$src" 2>&1); rc=$?; else out=$(node "$J" run "$src" --fn "$fn" 2>&1); rc=$?; fi
    st=OK; printf '%s' "$out" | grep -q -- "$want" || { st=MISMATCH; fail=1; }
    printf '%-34s run %-6s want=%-8s rc=%s %s\n' "$name" "$fn" "$want" "$rc" "$st"
    [ "$st" = MISMATCH ] && [ -n "$VERBOSE" ] && printf '%s\n' "$out" | tail -4 | sed 's/^/    /'
  done
done
exit $fail
