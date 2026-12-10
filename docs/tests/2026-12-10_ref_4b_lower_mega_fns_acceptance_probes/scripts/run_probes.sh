#!/usr/bin/env bash
# 验收线留出探针对拍：基线 vs 待验，各跑 check --ai-json、run --fn main（jrt）、run --fn main --backend=c99，
# 再用 lower_hash.ts 比较 --dump-lower、C99 产物（main / tests 入口 × 64/32 位 × cyclic/rc_only）与 lowerModuleGc 快照哈希。
# 用法：bash run_probes.sh <基线仓库根> <待验仓库根>
set -u
BASE=$1; CUR=$2
HERE=$(cd "$(dirname "$0")/.." && pwd)
REF3=$(cd "$HERE/../2026-12-10_ref_3_c99_emit_expr_split_acceptance_probes" && pwd)
PROBES="$HERE/H07_local.jn $HERE/H08_pkg/src/main.jn $HERE/H08_pkg/src/qual.jn $HERE/H09_samename/src/main.jn $HERE/H09b_shadow/src/main.jn"
for p in H01_local.jn H02_pkg/src/main.jn H02_pkg/src/qual.jn H04_samename/src/main.jn H04b_shadow/src/main.jn H05_adv_recursion.jn H06_invariant_fail.jn; do PROBES="$PROBES $REF3/$p"; done
TMP=$(mktemp -d)
for p in $PROBES; do echo "$p"; done > $TMP/list.txt
fail=0
for p in $PROBES; do
  for side in BASE CUR; do
    root=${!side}
    (cd $root/compiler && node src/jenny.ts check --ai-json $p > $TMP/$side.check 2>&1; echo "exit=$?" >> $TMP/$side.check)
    (cd $root/compiler && node src/jenny.ts run $p --fn main > $TMP/$side.jrt 2>&1; echo "exit=$?" >> $TMP/$side.jrt)
    (cd $root/compiler && node src/jenny.ts run $p --fn main --backend=c99 > $TMP/$side.c99 2>&1; echo "exit=$?" >> $TMP/$side.c99)
  done
  r=""
  for k in check jrt c99; do
    if cmp -s $TMP/BASE.$k $TMP/CUR.$k; then r="$r $k=SAME"; else r="$r $k=DIFF"; fail=1; fi
  done
  echo "${p#$(dirname "$HERE")/}:$r | jrt: $(grep -E '✓|✗|拒绝' $TMP/CUR.jrt | head -1 | cut -c1-40) | c99: $(head -1 $TMP/CUR.c99 | cut -c1-40) $(tail -1 $TMP/CUR.c99)"
done
node $HERE/scripts/lower_hash.ts $BASE $TMP/list.txt $TMP/base.jsonl $CUR
node $HERE/scripts/lower_hash.ts $CUR $TMP/list.txt $TMP/cur.jsonl $BASE
if cmp -s $TMP/base.jsonl $TMP/cur.jsonl; then echo "lower_hash: $(wc -l < $TMP/cur.jsonl) 个入口全部一致（OK 字段 $(grep -o '"OK:' $TMP/cur.jsonl | wc -l) 个）"; else echo "lower_hash: DIFF"; diff $TMP/base.jsonl $TMP/cur.jsonl; fail=1; fi
rm -rf $TMP
exit $fail
