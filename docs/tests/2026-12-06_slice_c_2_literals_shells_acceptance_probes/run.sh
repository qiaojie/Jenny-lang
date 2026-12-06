#!/usr/bin/env bash
# 用法：bash run.sh <仓库根> [探针...]；每个 *.jn（或含 case.jn 的目录；目录含 case.jni 时以 .jni 为入口检查配对 .jn）跑 jenny check，
# 比对 // expect:（REJECT 表示须报任一 E 码且无内部异常；排序后的诊断码集合，- 为零诊断；内部异常记 !CRASH）；有 // run: test=<want> 时再跑 jenny run，输出含 want 记 OK
ROOT="${1:?}"; shift
DIR="$(cd "$(dirname "$0")" && pwd)"
J="$ROOT/compiler/src/jenny.ts"
fail=0
targets=("$@"); [ ${#targets[@]} -eq 0 ] && targets=("$DIR"/local/H*.jn "$DIR"/mod/M* "$DIR"/regress/R*.jn "$DIR"/rework/S* "$DIR"/rework2/*.jn)
for f in "${targets[@]}"; do
  src="$f"; ent="$f"
  if [ -d "$f" ]; then src="$f/case.jn"; ent="$src"; [ -f "$f/case.jni" ] && ent="$f/case.jni"; fi
  name="$(basename "$f")"
  exp=$(grep -m1 -oE '^// expect: .*' "$src" | sed -E 's#^// expect: *##')
  out=$(node "$J" check "$ent" 2>&1)
  act=$(printf '%s\n' "$out" | grep -oE '\b[EW][0-9]{4}' | sort -u | paste -sd, -)
  [ -z "$act" ] && act="-"
  printf '%s' "$out" | grep -q -E 'TyCoverageError|内部错误' && act="$act!CRASH"
  st=OK
  if [ "$exp" = REJECT ]; then case "$act" in -|*CRASH*) st=MISMATCH; fail=1;; *) printf '%s' "$act" | grep -q E || { st=MISMATCH; fail=1; };; esac
  else [ "$act" = "$exp" ] || { st=MISMATCH; fail=1; }; fi
  printf '%-34s expect=%-12s actual=%-16s %s\n' "$name" "$exp" "$act" "$st"
  for spec in $(grep -m1 -oE '^// run: .*' "$src" | sed -E 's#^// run: *##'); do
    fn="${spec%%=*}"; want="${spec#*=}"
    if [ "$fn" = test ]; then out=$(node "$J" run "$ent" 2>&1); rc=$?; else out=$(node "$J" run "$ent" --fn "$fn" 2>&1); rc=$?; fi
    st=OK; printf '%s' "$out" | grep -q -- "$want" || { st=MISMATCH; fail=1; }
    printf '%-34s run %-6s want=%-8s rc=%s %s\n' "$name" "$fn" "$want" "$rc" "$st"
  done
done
exit $fail
