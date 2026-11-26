#!/bin/bash
# 用法：T=<待验导出副本根> B=<merge-base 基线副本根> ./run.sh cases
# 每个用例目录的 ENTRIES 每行一条“子命令 文件 [参数]”；输出每条命令在待验(T)/基线(B)上的退出码与诊断码
T=${T:?set T=<待验导出副本根>}; B=${B:?set B=<merge-base 基线副本根>}
root=$1
for d in $(ls -d $root/*/ | sort); do
  n=$(basename $d)
  while read -r cmd f rest; do
    [ -z "$cmd" ] && continue
    for side in T B; do
      C=$([ $side = T ] && echo $T || echo $B)
      out=$(cd $d && timeout 60 node $C/compiler/src/jenny.ts $cmd $f $rest 2>&1); ec=$?
      codes=$(echo "$out" | grep -oE '\[(E|W)[0-9]{4}[A-Z_]*\]' | sed 's/_[A-Z_]*//' | tr -d '[]' | sort | uniq -c | awk '{printf "%s%s ",$2,($1>1?"x"$1:"")}')
      extra=""; echo "$out" | grep -qE 'Error|TyCoverage|illtyped|pass' && extra=$(echo "$out" | grep -oE 'TyCoverageError|illtyped|: pass|PASS|失败' | sort -u | tr '\n' ' ')
      printf "%-40s %-4s %-22s %s ec=%s %s %s\n" "$n" "$cmd" "$f" "$side" "$ec" "$codes" "$extra"
    done
  done < $d/ENTRIES
done
