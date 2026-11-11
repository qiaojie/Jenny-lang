#!/usr/bin/env bash
# P-26 v2：P20-R12 类比两行（覆写 pub heap 字段、pub heap? 字段 .take()）在 jrt 上跑，确认旧主指针被析构 / 取走后无泄漏。
# 用法：bash run_jrt.sh <编译器目录>
set -u
here=$(cd "$(dirname "$0")" && pwd); A=$here/fx/app/app.jn
printf 'module app\nimport lib.a\nfn f() -> i64 { var h: a.Hb = a.mkhb(); h.o = new heap a.Node { v: 9 }; return h.o.v }\nfn g() -> i64 { var h: a.Hq = a.mkhq(); val t: heap? a.Node = h.o.take(); if t is some(n) { return n.v } return 0 }\n' > "$A"
(cd "$1" && node src/jenny.ts run "$A" --fn f; node src/jenny.ts run "$A" --fn g)
printf 'module app\n' > "$A"
