#!/usr/bin/env bash
# 用法：run_probes.sh <树根> <探针文件...>
# 对每个探针跑：check、jrt 压力档、C99 默认（alloc 审计）、C99 压力档、C99 ASan+UBSan（alloc 审计），每档打印最后一行
ROOT="$1"; shift
for f in "$@"; do
  echo "== $f"
  out=$(timeout 300 node "$ROOT/compiler/src/jenny.ts" check "$f" 2>&1 | grep -oE 'E[0-9]{4}' | sort | uniq -c | tr '\n' ' ')
  echo "  check: ${out:-0诊断}"
  for m in "--gc-audit=stress" "--backend=c99 --rt-audit=alloc" "--backend=c99 --gc-audit=stress" "--backend=c99 --sanitize=address,undefined --rt-audit=alloc"; do
    r=$(timeout 300 node "$ROOT/compiler/src/jenny.ts" run "$f" --all $m 2>&1 | grep -E 'SUMMARY|LIVE_ALLOCS|通过|ERROR|Error|error|GC_AUDIT|AddressSanitizer|double|UAF|illtyped|FAIL|失败' | head -3 | tr '\n' ' ' | cut -c1-260)
    echo "  [$m] $r"
  done
done
