#!/bin/bash
# usage: vr.sh <file> <fn> [extra]
C=${JC:-/tmp/acc_spin2/compiler}
f=$1; fn=$2; shift 2
cd $C
echo "== check"; node src/jenny.ts check $f "$@" 2>&1 | grep -E '\[E|check：' | head -20
echo "== jrt"; node src/jenny.ts run $f --fn $fn "$@" 2>&1 | tail -4
echo "== c99"; node src/jenny.ts run $f --backend=c99 --fn $fn --sanitize=asan,ubsan,lsan "$@" 2>&1 | tail -4
