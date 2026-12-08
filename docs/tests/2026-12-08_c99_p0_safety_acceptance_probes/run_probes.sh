#!/usr/bin/env bash
# 用法：runfns.sh <树根> <探针.jn> <函数...>（每个函数：jrt + C99 ASan/UBSan/LSan + 活块审计）
R="$1"; f="$2"; shift 2
node $R/compiler/src/jenny.ts check $f 2>&1 | grep "check：" | head -1
for fn in "$@"; do
  j=$(timeout 300 node $R/compiler/src/jenny.ts run $f --fn $fn 2>&1 | grep -E "✓|✗|错误|Error" | head -1 | cut -c1-120)
  c=$(timeout 600 node $R/compiler/src/jenny.ts run $f --fn $fn --backend=c99 --sanitize=address,undefined,leak --rt-audit=alloc $EXTRA 2>&1; echo "exit=$?")
  cs=$(echo "$c" | grep -E "=>|LIVE|ERROR|double|Sanitizer|错误|Error|exit=|FAULT|fault|panic" | grep -v "^\s*#" | head -3 | tr '\n' ' ' | cut -c1-260)
  echo "$fn | jrt: $j | c99: $cs"
done
