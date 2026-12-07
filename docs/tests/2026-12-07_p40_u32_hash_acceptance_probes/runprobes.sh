#!/bin/bash
# 在 $W 内跑全部探针，输出每项结果摘要
cd $1; P=docs/tests/2026-12-07_p40_u32_hash_acceptance_probes
r() { out=$(node compiler/src/jenny.ts run "$1" --fn "$2" 2>&1 | tail -2 | head -1); echo "$3: $out" | cut -c1-160; }
r $P/L01_exact_values_local.jn main L01
r $P/L02_crosswidth_congruence.jn main L02
r $P/L02_crosswidth_congruence.jn n2 L02n2
for d in M02_member_import M03_module_qualified M04_same_name M05_paired; do r $P/$d/case.jn main $d; done
for f in C06_reject.jn M05n_paired_u64/case.jn M05m_paired_mismatch/case.jn; do echo "$f: $(node compiler/src/jenny.ts check $P/$f 2>&1 | grep -o '\[E[0-9]*' | sort | uniq -c | tr '\n' ' ')"; done
