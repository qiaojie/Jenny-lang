#!/usr/bin/env bash
# 用法：bash run_probes.sh <待验树根> <基线树根> [文件或目录…]（目录按 .jni/.jn 配对单元 check）
# 每个探针分别在两棵树上跑 check（输出诊断码集合 + 总条数，含 RangeError；长行渲染会截断下划线行里的码，故不按行计数）；首三行注释含“实跑”的再跑 `run --fn run`
CUR=${1:?}; BASE=${2:?}; shift 2
DIR=$(cd "$(dirname "$0")" && pwd)
FILES=("$@"); [ ${#FILES[@]} -eq 0 ] && FILES=("$DIR"/*.jn "$DIR"/p_*/*.jn)
codes() { local o; o=$(node "$1/compiler/src/jenny.ts" check "$2" 2>&1); echo "$(echo "$o" | grep -oE '\[[EW][0-9]{4}|TyCoverageError|内部错误|RangeError' | tr -d '[' | sort -u | tr '\n' ' ')$(echo "$o" | grep -oE '共 [0-9]+ 条诊断' | tr -d ' ')"; }
runres() { local o; o=$(node "$1/compiler/src/jenny.ts" run "$2" --fn run 2>&1); echo "$o" | grep -E '^(✓|✗)|run：|不可执行|Unrunnable' | tr '\n' ' ' | cut -c1-160; }
for f in "${FILES[@]}"; do
  b=${f#$DIR/}
  c1=$(codes "$CUR" "$f"); c0=$(codes "$BASE" "$f")
  line="$b | cur: ${c1:-0诊断} | base: ${c0:-0诊断}"
  if head -3 "$f" | grep -q '实跑'; then
    line="$line | run cur: $(runres "$CUR" "$f") | run base: $(runres "$BASE" "$f")"
  fi
  echo "$line"
done
