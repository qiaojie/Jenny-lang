#!/bin/bash
# formal_diff.ts 失败关闭边界留出探针（在导出副本上运行；参数：导出副本根目录）
R=$1; C=$R/compiler; V=$R/formal/vectors/f1_predicates.json; G=$C/tools/formal_diff.gaps.json; T=$(mktemp -d)
run() { local id=$1 want=$2; shift 2; out=$(cd "$C" && node tools/formal_diff.ts "$@" 2>&1); ec=$?; tag=$(echo "$out" | grep -oE "FC-[0-9]+|未知参数|用法" | head -1); ok=$([ "$ec" = "$want" ] && echo PASS || echo FAIL); printf "%s\t%s\texit=%s(want %s)\t%s\n" "$ok" "$id" "$ec" "$want" "${tag:-$(echo "$out"|tail -1|cut -c1-80)}"; }
jq_v() { node -e "const fs=require('fs');const v=JSON.parse(fs.readFileSync('$V'));($1)(v);fs.writeFileSync('$2',JSON.stringify(v))"; }
jq_g() { node -e "const fs=require('fs');const g=JSON.parse(fs.readFileSync('$G'));($1)(g);fs.writeFileSync('$2',JSON.stringify(g))"; }
run B01_baseline 0
run B02_vectors_missing 1 --vectors $T/nope.json
echo '{"schemaVersion":1,' > $T/bad.json; run B03_vectors_badjson 1 --vectors $T/bad.json
jq_v 'v=>{v.schemaVersion=2}' $T/v2.json; run B04_schema2 1 --vectors $T/v2.json
jq_v 'v=>{v.matrixCases=[]}' $T/em.json; run B05_empty_matrix 1 --vectors $T/em.json
jq_v 'v=>{v.matrixCases.push(v.predicateCases[0])}' $T/dupx.json; run B06_dup_id_cross_section 1 --vectors $T/dupx.json
jq_v 'v=>{delete v.predicateCases[3].predicates.boxableStrict}' $T/miss.json; run B07_missing_slot 1 --vectors $T/miss.json
jq_v 'v=>{v.predicateCases[3].predicates.extra="no"; delete v.predicateCases[3].predicates.sync}' $T/swap.json; run B08_slot_renamed_same_count 1 --vectors $T/swap.json
jq_v 'v=>{v.predicateCases[0].predicates.isView="maybe"}' $T/tri.json; run B09_bad_tristate 1 --vectors $T/tri.json
jq_v 'v=>{v.matrixCases[0].phase="post"}' $T/ph.json; run B10_bad_phase 1 --vectors $T/ph.json
jq_v 'v=>{v.matrixCases[0].expectedDiags=["E327"]}' $T/dg.json; run B11_bad_diag_format 1 --vectors $T/dg.json
jq_v 'v=>{v.matrixCases[0].jennyType="i64 ?? ("}' $T/px.json; run B12_parse_error_case 1 --vectors $T/px.json
jq_v 'v=>{v.predicateCases[0].typeParams=["T: Nope +"]}' $T/tpx.json; run B13_bad_typeparams 1 --vectors $T/tpx.json
jq_g 'g=>{g.gaps.push({...g.gaps[0],caseId:"mat.nope"})}' $T/g1.json; run B14_dangling_gap 1 --gaps $T/g1.json
jq_g 'g=>{g.gaps.push(g.gaps[0])}' $T/g2.json; run B15_dup_gap 1 --gaps $T/g2.json
jq_g 'g=>{g.gaps[0].owner="X12"}' $T/g3.json; run B16_owner_format 1 --gaps $T/g3.json
jq_g 'g=>{g.gaps[0].owner="D99999"}' $T/g4.json; run B17_owner_missing_ledger 1 --gaps $T/g4.json
jq_g 'g=>{g.gaps[20].direction="compiler_lags";g.gaps[20].owner="FM01"}' $T/g5.json; run B18_direction_owner_cross 1 --gaps $T/g5.json
jq_g 'g=>{g.gaps[0].observed=["stage4Raw"]}' $T/g6.json; run B19_observed_sentinel 1 --gaps $T/g6.json
jq_g 'g=>{delete g.gaps[0].observed}' $T/g7.json; run B20_observed_missing 1 --gaps $T/g7.json
jq_g 'g=>{g.gaps[0].reason="  "}' $T/g8.json; run B21_reason_blank 1 --gaps $T/g8.json
jq_g 'g=>{g.gaps.push({caseId:"pred.scalar.i64",direction:"compiler_lags",owner:"S2.4",observed:[],reason:"fake"})}' $T/g9.json; run B22_pred_gap_expired 1 --gaps $T/g9.json
jq_g 'g=>{g.gaps.push({caseId:"mat.heap.i64",direction:"formal_lags",owner:"FM01",observed:[],reason:"fake"})}' $T/g10.json; run B23_matrix_fake_formal_gap 1 --gaps $T/g10.json
run B24_vectors_no_value 2 --vectors
run B25_unknown_flag 2 --strict
out=$(cd "$R" && node compiler/tools/formal_diff.ts 2>&1); echo -e "$( [ $? = 0 ] && echo PASS || echo FAIL)\tB26_run_from_repo_root\t$out"
rm -rf $T
