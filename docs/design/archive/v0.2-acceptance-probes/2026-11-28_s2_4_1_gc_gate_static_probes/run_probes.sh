#!/bin/bash
# S2.4-1 独立验收留出探针回放。用法：bash run_probes.sh <编译器仓库根> [--allow-vnext]
# check/*.jn 与 pkg/*/case.jn 首个 `// expect:` 行给期望码集合（`-` 零诊断，`nonzero` 至少一条错误）；
# run/ 下用 `jenny run --fn entry`（R1 驱动 entry/size_ok），期望 gc 程序 unrunnable、sizeof<gc fn> pass。
ROOT=${1:?需要编译器仓库根}; shift
HERE=$(cd "$(dirname "$0")" && pwd); J="$ROOT/compiler/src/jenny.ts"; bad=0
codes(){ node "$J" check "$1" "$@" 2>&1 | grep -oE '\[[EW][0-9]{4}' | tr -d '[' | sort -u | tr '\n' ' ' | sed 's/ $//'; }
for f in "$HERE"/check/*.jn "$HERE"/pkg/*/case.jn; do
  exp=$(grep -m1 '// expect:' "$f" | sed -E 's|.*// expect: ([-a-z]+\|E[0-9]{4}( E[0-9]{4})*).*|\1|')
  got=$(node "$J" check "$f" "$@" 2>&1 | grep -oE '\[[EW][0-9]{4}' | tr -d '[' | grep -v '^W' | sort -u | tr '\n' ' ' | sed 's/ $//')
  ok=0
  case "$exp" in
    -) [ -z "$got" ] && ok=1 ;;
    nonzero) [ -n "$got" ] && ok=1 ;;
    *) ok=1; for c in $exp; do echo " $got " | grep -q " $c " || ok=0; done ;;
  esac
  [ $ok = 1 ] && r=PASS || { r=FAIL; bad=$((bad+1)); }
  printf '%-4s %-48s exp=[%s] got=[%s]\n' "$r" "${f#$HERE/}" "$exp" "$got"
done
run1(){ node "$J" run "$1" --fn "$2" 2>&1 | grep -E '^[✓✗] ' | head -1; }
for spec in "R1.jn entry unrunnable" "R1.jn size_ok pass" "R2.jn entry unrunnable" "R3.jn entry unrunnable" "R4/case.jn entry unrunnable"; do
  set -- $spec; line=$(run1 "$HERE/run/$1" "$2")
  echo "$line" | grep -q "：$3" && r=PASS || { r=FAIL; bad=$((bad+1)); }
  printf '%-4s run/%-44s exp=%s got=%s\n' "$r" "$1 --fn $2" "$3" "$line"
done
echo "失败 $bad 项"; [ $bad = 0 ]
