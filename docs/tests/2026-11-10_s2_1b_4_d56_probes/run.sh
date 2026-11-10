#!/bin/bash
# usage（compiler/ 下）：bash ../docs/tests/2026-11-10_s2_1b_4_d56_probes/run.sh "$PWD" "$PWD/../docs/tests/2026-11-10_s2_1b_4_d56_probes"
# 每行：单元  诊断码@行 | 放行记录
C=$1; D=$2
node "$D/chk.ts" "$C" "$D"/[ak][0-9]*/case.jn
