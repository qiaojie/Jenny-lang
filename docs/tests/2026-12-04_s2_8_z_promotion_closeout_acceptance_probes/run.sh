#!/usr/bin/env bash
# 用法：bash run.sh <仓库根> [探针...]
# 每个探针（*.jn 或含 case.jn 的目录）头部：
#   // expect: <码,码|->            jenny check 去重后的诊断码集合须完全相等
#   // expect(<flags>): ...           带 CLI 选项的 check 期望（如 --gc-policy=rc_only）
#   // run: test=pass | <fn>=<pass|故障名> ...     jenny run（--fn）结果
#   // run(<flags>): <fn>=<故障名>      带 CLI 选项的 run 期望
#   // byp: <fn> ...                  jenny run --unchecked --fn，输出须含 EXCLUSIVE_VIOLATION
#   // defect: <台账号> spec-expect=<码> actual-check=<码|-> run: <fn>=<违例> ...
#                                    已登记开放缺陷的复现锁：实测与“actual”一致记 DEFECT-OPEN（不计失败）；
#                                    若检查器已按 spec-expect 报码记 DEFECT-FIXED（提示回写台账），其余记 MISMATCH
ROOT="${1:?}"; shift
DIR="$(cd "$(dirname "$0")" && pwd)"
J="$ROOT/compiler/src/jenny.ts"
fail=0
targets=("$@"); [ ${#targets[@]} -eq 0 ] && targets=("$DIR"/ok/* "$DIR"/neg/* "$DIR"/rt/* "$DIR"/byp/* "$DIR"/defect/*)
codes() { printf '%s\n' "$1" | grep -oE '\b[EW][0-9]{4}' | sort -u | paste -sd, -; }
runfn() { # $1 src $2 fn $3 want $4 flags
  local out; out=$(node "$J" run "$1" --fn "$2" $4 2>&1)
  if [ "$3" = pass ]; then printf '%s' "$out" | grep -qE "^✓ $2：pass"; else printf '%s' "$out" | grep -q "$3"; fi
}
for f in "${targets[@]}"; do
  src="$f"; [ -d "$f" ] && src="$f/case.jn"
  name="$(basename "$f")"
  # 静态期望（无选项 / 带选项）
  while IFS= read -r line; do
    flags=$(printf '%s' "$line" | sed -nE 's#^// expect\(([^)]*)\):.*#\1#p')
    exp=$(printf '%s' "$line" | sed -E 's#^// expect(\([^)]*\))?: *##')
    act=$(codes "$(node "$J" check "$src" $flags 2>&1)"); [ -z "$act" ] && act="-"
    st=OK; [ "$act" = "$exp" ] || { st=MISMATCH; fail=1; }
    printf '%-26s check%-22s expect=%-16s actual=%-16s %s\n' "$name" "${flags:+($flags)}" "$exp" "$act" "$st"
  done < <(grep -E '^// expect(\([^)]*\))?:' "$src")
  # 运行期望
  while IFS= read -r line; do
    flags=$(printf '%s' "$line" | sed -nE 's#^// run\(([^)]*)\):.*#\1#p')
    spec=$(printf '%s' "$line" | sed -E 's#^// run(\([^)]*\))?: *##')
    for kv in $spec; do
      fn="${kv%%=*}"; want="${kv#*=}"
      if [ "$fn" = test ]; then
        out=$(node "$J" run "$src" $flags 2>&1)
        st=OK; printf '%s' "$out" | grep -qE '^✓ .*：pass' && ! printf '%s' "$out" | grep -qE '^✗' || { st=MISMATCH; fail=1; }
      else st=OK; runfn "$src" "$fn" "$want" "$flags" || { st=MISMATCH; fail=1; }; fi
      printf '%-26s run%-24s %-26s want=%-34s %s\n' "$name" "${flags:+($flags)}" "$fn" "$want" "$st"
    done
  done < <(grep -E '^// run(\([^)]*\))?:' "$src")
  # 绕检
  for fn in $(grep -m1 -E '^// byp:' "$src" | sed -E 's#^// byp: *##'); do
    out=$(node "$J" run "$src" --unchecked --fn "$fn" 2>&1)
    st=OK; printf '%s' "$out" | grep -q EXCLUSIVE_VIOLATION || { st=MISMATCH; fail=1; }
    printf '%-26s byp %-24s %-26s want=%-34s %s\n' "$name" "" "$fn" EXCLUSIVE_VIOLATION "$st"
  done
  # 已登记缺陷复现锁
  dl=$(grep -m1 -E '^// defect:' "$src")
  if [ -n "$dl" ]; then
    id=$(printf '%s' "$dl" | sed -E 's#^// defect: *([^ ]+).*#\1#')
    sexp=$(printf '%s' "$dl" | sed -E 's#.*spec-expect=([^ ]+).*#\1#')
    aexp=$(printf '%s' "$dl" | sed -E 's#.*actual-check=([^ ]+).*#\1#')
    act=$(codes "$(node "$J" check "$src" 2>&1)"); [ -z "$act" ] && act="-"
    if [ "$act" = "$aexp" ]; then st=DEFECT-OPEN; elif [ "$act" = "$sexp" ]; then st=DEFECT-FIXED; else st=MISMATCH; fail=1; fi
    printf '%-26s check %-22s %s spec=%s actual=%s %s\n' "$name" "" "$id" "$sexp" "$act" "$st"
    if [ "$st" = DEFECT-OPEN ]; then
      for kv in $(printf '%s' "$dl" | sed -E 's#.* run: *##'); do
        fn="${kv%%=*}"; want="${kv#*=}"
        out=$(node "$J" run "$src" --fn "$fn" --unchecked 2>&1)
        st=DEFECT-OPEN; printf '%s' "$out" | grep -q "$want" || st=MISMATCH
        [ "$st" = MISMATCH ] && fail=1
        printf '%-26s run %-24s %-26s want=%-34s %s\n' "$name" "" "$fn" "$want" "$st"
      done
    fi
  fi
done
exit $fail
