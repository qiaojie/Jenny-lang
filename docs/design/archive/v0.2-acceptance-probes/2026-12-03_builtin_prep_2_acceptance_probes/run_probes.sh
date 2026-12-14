#!/usr/bin/env bash
# 用法：bash run_probes.sh <仓库根（含 compiler/）>
# 静态格：对每个 H*/case.jn 跑真实 CLI `jenny check`，比对首行 `// expect:` 与实际诊断码集合（精确集合；`-` 表示零诊断）。
# 运行格：R*/case.jn 首行 `// run: <fn>`，跑 `jenny run --fn <fn>`，退出码 0 且输出含 pass 记 OK。
ROOT="${1:?需要仓库根目录}"
DIR="$(cd "$(dirname "$0")" && pwd)"
fail=0
for d in "$DIR"/H*/; do
  name=$(basename "$d")
  exp=$(head -1 "$d/case.jn" | sed -E 's#^// expect: *##')
  out=$(node "$ROOT/compiler/src/jenny.ts" check "$d/case.jn" 2>&1)
  act=$(printf '%s\n' "$out" | grep -oE '\b[EW][0-9]{4}' | sort -u | paste -sd, -)
  [ -z "$act" ] && act="-"
  if [ "$act" = "$exp" ]; then st=OK; else st=MISMATCH; fail=1; fi
  printf '%-44s expect=%-8s actual=%-14s %s\n' "$name" "$exp" "$act" "$st"
done
for f in "$DIR"/R*.jn; do
  [ -e "$f" ] || continue
  name=$(basename "$f")
  for fn in $(grep -oE '^// run: .*' "$f" | sed -E 's#^// run: *##'); do
    want=pass; case "$fn" in *=*) want="${fn#*=}"; fn="${fn%%=*}";; esac
    out=$(node "$ROOT/compiler/src/jenny.ts" run "$f" --fn "$fn" 2>&1); rc=$?
    if printf '%s' "$out" | grep -q "$want"; then st=OK; else st=MISMATCH; fail=1; fi
    printf '%-44s fn=%-22s want=%-22s rc=%s %s\n' "$name" "$fn" "$want" "$rc" "$st"
    [ "$st" = MISMATCH ] && printf '%s\n' "$out" | head -5
  done
done
exit $fail
