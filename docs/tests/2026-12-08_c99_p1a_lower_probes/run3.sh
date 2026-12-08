#!/bin/bash
NEW=${NEW:-$(git rev-parse --show-toplevel)/compiler/src/jenny.ts}
BASE=${BASE:-/tmp/jenny_orch_export_xaSLMa/compiler/src/jenny.ts}
e=$1; f=$2
r() { out=$(timeout 120 node "$@" 2>&1); ec=$?; echo "ec=$ec | $(echo "$out" | grep -E '✓|✗|\[[A-Z0-9_]{5,}\]|失败|未通过' | head -3 | tr '\n' ' ' | cut -c1-300) | last=$(echo "$out" | tail -1 | cut -c1-120)"; }
echo "[$e::$f] NEW-jrt : $(r $NEW run $e --fn $f)"
echo "[$e::$f] NEW-c99 : $(r $NEW run $e --fn $f --backend=c99)"
[ -z "$NOBASE" ] && echo "[$e::$f] BASE-c99: $(r $BASE run $e --fn $f --backend=c99)"
true
