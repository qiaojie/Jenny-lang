#!/bin/bash
# 构造器组合矩阵（next/00 §1.7.1）逐格探针：外层 × 内层，打印每格的诊断码。
# 用法：bash matrix.sh   （在任意目录；临时文件写 $TMPDIR/mx）
J="node $(git rev-parse --show-toplevel)/compiler/src/jenny.ts"
T=${TMPDIR:-/tmp}/mx; mkdir -p $T; cd $T
outers=("heap" "heap?" "gc" "gc?" "gc(weak)" "raw" "arena" "arena(mut)" "handle" "handle(own)" "borrow" "borrow(mut)" "shared(mutex)" "shared(mutex, weak)")
inners=("Node" "Vec<i64>" "str" "dyn Tq" "fn() -> void" "heap Node" "i64?")
pre='struct Node { v: i64 }
trait Tq { fn q(self) -> i64 }
'
i=0
echo "外层 | ${inners[*]// /_}"
for o in "${outers[@]}"; do
  line="$o"
  for n in "${inners[@]}"; do
    i=$((i+1)); f=c$i.jn
    printf '%s\nfn bad(p: %s %s) {}\n' "$pre" "$o" "$n" > $f
    codes=$($J check --allow-vnext $f 2>&1 | grep -o "\[[EW][0-9]*" | tr -d '[' | sort -u | tr '\n' ',')
    line="$line | ${codes:-ok}"
  done
  echo "$line"
done
