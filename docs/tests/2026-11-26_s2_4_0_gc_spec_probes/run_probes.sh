#!/usr/bin/env bash
# 用法：bash run_probes.sh <基线 jenny.ts> <待验 jenny.ts>
# 每个探针分别在基线与待验编译器上跑，打印诊断码计数与 run 汇总，用于逐格对照验收报告 §3 的期望。
set -u
BASE="$1"; CUR="$2"; cd "$(dirname "$0")"
one() { local mode="$1"; shift; for side in BASE CUR; do local J; eval J=\$$side
  echo "[$side] $(node "$J" $mode "$@" 2>&1 | grep -oE '(E|W)[0-9]{4}[A-Z_]*|run：.*|check：.*' | sort | uniq -c | tr '\n' ' ')"; done; }
for f in H01_fault_name.jn H03_shadow_faultcode.jn H04_user_gcref.jn H10_alias_faultcode.jn H09_paired/fc.jn; do echo "== run $f"; one run "$f"; done
echo "== check H02_match15.jn"; one check H02_match15.jn
echo "== check H05_gc_default_gate.jn（默认门禁）"; one check H05_gc_default_gate.jn
for f in H05_gc_default_gate.jn H06_vnext_weak_ops.jn H07_vnext_redundant_nullable.jn H08_vnext_unknown_method.jn; do echo "== check --allow-vnext $f"; one check --allow-vnext "$f"; done
