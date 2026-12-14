#!/usr/bin/env bash
# T-20261202-builtin-prep-3 验收留出探针（claude-acceptance，2026-12-03）
# 用法：bash run_probes.sh <仓库根（含 compiler/）> [--gc-audit=stress]
# 静态格：每个 H*.jn / H*/case.jn / baseline_gap/*.jn 跑真实 CLI `jenny check`，比对 `// expect:` 与实际诊断码集合（精确集合；`-` 表示零诊断）；
#         有 `// grep: <文本>` 时另要求 check 输出含该文本。
# 运行格：文件里的 `// run: fn=want ...` 逐个跑 `jenny run --fn fn`，输出含 want 记 OK（R02 自动加 --gc-audit=stress）。
# baseline_gap/ 下的格记录的是基线既有缺陷的**现状**（台账 D367 / D368），修复后应改写期望。
ROOT="${1:?需要仓库根目录}"
DIR="$(cd "$(dirname "$0")" && pwd)"
J="$ROOT/compiler/src/jenny.ts"
fail=0
files=()
for f in "$DIR"/H*.jn "$DIR"/H*/case.jn "$DIR"/R*.jn "$DIR"/baseline_gap/*.jn; do [ -e "$f" ] && files+=("$f"); done
for f in "${files[@]}"; do
  name="${f#$DIR/}"
  exp=$(grep -m1 -oE '^// expect: .*' "$f" | sed -E 's#^// expect: *##')
  if [ -n "$exp" ]; then
    out=$(node "$J" check "$f" 2>&1)
    act=$(printf '%s\n' "$out" | grep -oE '\b[EW][0-9]{4}' | sort -u | paste -sd, -)
    [ -z "$act" ] && act="-"
    st=OK; [ "$act" = "$exp" ] || { st=MISMATCH; fail=1; }
    g=$(grep -m1 -oE '^// grep: .*' "$f" | sed -E 's#^// grep: *##')
    if [ -n "$g" ] && ! printf '%s' "$out" | grep -qF "$g"; then st="MISMATCH(grep)"; fail=1; fi
    printf '%-58s expect=%-12s actual=%-14s %s\n' "$name" "$exp" "$act" "$st"
  fi
  for spec in $(grep -m1 -oE '^// run: .*' "$f" | sed -E 's#^// run: *##'); do
    fn="${spec%%=*}"; want="${spec#*=}"
    extra=""; case "$name" in R02*) extra="--gc-audit=stress";; esac
    [ "${2:-}" = "--gc-audit=stress" ] && extra="--gc-audit=stress"
    out=$(node "$J" run "$f" --fn "$fn" $extra 2>&1); rc=$?
    st=OK; printf '%s' "$out" | grep -q -- "$want" || { st=MISMATCH; fail=1; }
    printf '%-58s run %-22s want=%-20s rc=%s %s\n' "$name" "$fn" "$want" "$rc" "$st"
    [ "$st" = MISMATCH ] && printf '%s\n' "$out" | tail -3
  done
done
exit $fail
