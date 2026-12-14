#!/usr/bin/env bash
# Builtin-Prep-1 验收留出探针（claude-acceptance，2026-12-03）
# 用法：bash docs/tests/2026-12-02_builtin_prep_1_probes/run_probes.sh <仓库根（导出副本或 worktree）>
# 只读：不改写任何文件。
set -u
ROOT=${1:?需要仓库根}
C=$ROOT/compiler
D=$(cd "$(dirname "$0")" && pwd)
codes() { (cd "$C" && node src/jenny.ts check "$D/$1" 2>&1) | grep -oE '\[[EW][0-9]{4}' | tr -d '[' | sort | uniq -c | awk '{printf "%s×%s ", $2, $1}'; }
chk() { # file expect（如 "E0515×1 " 或 "" 表示零诊断）
  local got; got=$(codes "$1")
  [ "$got" = "$2" ] && echo "ok   check $1 => ${got:-0 诊断}" || echo "FAIL check $1 => '${got}' want '$2'"
}
run() { # file fn expect(pass|CONTRACT_VIOLATION) [extra]
  local out; out=$(cd "$C" && node src/jenny.ts run "$D/$1" --fn "$2" ${4:-} 2>&1)
  if [ "$3" = pass ]; then echo "$out" | grep -q "✓ $2：pass" && echo "ok   run $1 --fn $2 ${4:-} pass" || echo "FAIL run $1 --fn $2: $(echo "$out" | tail -2 | head -1)"
  else echo "$out" | grep -q "$3" && echo "ok   run $1 --fn $2 => $3" || echo "FAIL run $1 --fn $2 want $3: $(echo "$out" | tail -2 | head -1)"; fi
}
chk h01.jn "E0515×1 "
chk h01p.jn ""
run h01p.jn good pass
run h01p.jn good pass --gc-audit=stress
chk h02/case.jn "E0515×1 "
chk h02p/case.jn ""
run h02p/case.jn good pass
chk h03/case.jn "E0515×1 "
chk h03b/case.jn "E0515×1 "
chk h03p/case.jn ""
run h03p/case.jn good pass
chk h04a.jn ""
run h04a.jn good pass
chk h04b.jn "E0316×1 "
chk h04c.jn ""
chk h04d.jn "E0515×1 "
chk h05/case.jn ""
run h05/case.jn good pass
chk h05n/case.jn "E0515×1 "
chk h06a.jn "E0515×1 "
chk h06b.jn "E0515×1 "
chk h06c.jn ""
run h06c.jn good pass
chk h07.jn "E0515×2 "
chk h08.jn ""
run h08.jn ints pass
chk h09.jn ""
run h09.jn floats pass
for f in clamp_rev clamp_nan_lo clamp_f32_nan_hi clamp_f32_field; do run h09c.jn $f CONTRACT_VIOLATION; done
chk h10a.jn "E0345×1 "
chk h10b.jn "E0345×1 "
chk h10c.jn "E0339×1 "
chk h10d.jn "E0345×1 "
chk h11.jn "E0106×1 "
