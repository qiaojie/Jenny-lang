#!/usr/bin/env bash
# T-20261203-p38-mut-slice-redteam-review 只读实测探针（claude-acceptance，2026-12-03）
# 用法：bash run_probes.sh <仓库根（含 compiler/）>
# 每个 Q*.jn 跑真实 CLI `jenny check`，比对 `// expect:` 与实际诊断码集合（精确集合；`-` 表示零诊断）；
# 有 `// run: fn=want` 时再跑 `jenny run --fn fn`，输出含 want（STALE_REF / pass）记 OK。
# 这里记录的全部是**现行基线（develop @ 62df1396）的现状**，不是 P-38 落地后的期望；
# Q01/Q01c/Q01d/Q02/Q04/Q05/Q11 是 mut dyn 独占范式的基线既有漏洞（见提案附录 A B1/B2），修复后应改写期望。
ROOT="${1:?需要仓库根目录}"
DIR="$(cd "$(dirname "$0")" && pwd)"
J="$ROOT/compiler/src/jenny.ts"
fail=0
for f in "$DIR"/Q*.jn; do
  name="$(basename "$f")"
  exp=$(grep -m1 -oE '^// expect: .*' "$f" | sed -E 's#^// expect: *##')
  out=$(node "$J" check "$f" 2>&1)
  act=$(printf '%s\n' "$out" | grep -oE '\b[EW][0-9]{4}' | sort -u | paste -sd, -)
  [ -z "$act" ] && act="-"
  st=OK; [ "$act" = "$exp" ] || { st=MISMATCH; fail=1; }
  printf '%-40s expect=%-12s actual=%-12s %s\n' "$name" "$exp" "$act" "$st"
  for spec in $(grep -m1 -oE '^// run: .*' "$f" | sed -E 's#^// run: *##'); do
    fn="${spec%%=*}"; want="${spec#*=}"
    out=$(node "$J" run "$f" --fn "$fn" 2>&1); rc=$?
    st=OK; printf '%s' "$out" | grep -q -- "$want" || { st=MISMATCH; fail=1; }
    printf '%-40s run %-6s want=%-10s rc=%s %s\n' "$name" "$fn" "$want" "$rc" "$st"
  done
done
exit $fail
