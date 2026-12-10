#!/bin/bash
# 用法：bash run_probes.sh <compiler 目录>（默认取仓库内 compiler/）
# 对每个探针包跑 jenny check，按“位置 + 诊断码”逐行打印；H34 另跑 jrt 与 C99 64 位蓝图测试。
HERE=$(cd "$(dirname "$0")" && pwd)
C=${1:-$HERE/../../../compiler}
for d in "$HERE"/H*/; do
  n=$(basename "$d"); f="$d/case.jn"; [ -f "$f" ] || f="$d/case.jni"
  echo "===== $n"
  (cd "$C" && node src/jenny.ts check "$f" 2>&1 | grep -E '^ *--> |\[(E|W)[0-9]{4}|^check' \
    | sed -E "s#$HERE/##; s/\] .*/]/; s/^ *\| *\^+ *//" | paste -sd' ' | sed 's/ -->/\n  -->/g')
done
echo "===== H34 run (jrt / C99 64 位)"
(cd "$C" && node src/jenny.ts test "$HERE/H34/case.jni" 2>&1 | tail -1 && node src/jenny.ts test --backend=c99 "$HERE/H34/case.jni" 2>&1 | tail -1)
