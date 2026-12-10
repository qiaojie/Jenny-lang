#!/usr/bin/env bash
# 验收线留出探针对拍：基线 vs 待验，各跑 check --ai-json、run --fn main（jrt）、run --fn main --backend=c99，
# 并用 emit_hash.ts 比较 5 种配置的 C99 产物哈希。用法：bash run_probes.sh <基线仓库根> <待验仓库根>
set -u
BASE=$1; CUR=$2
HERE=$(cd "$(dirname "$0")/.." && pwd)
PROBES="H01_local.jn H02_pkg/src/main.jn H02_pkg/src/qual.jn H04_samename/src/main.jn H04b_shadow/src/main.jn H05_adv_recursion.jn H06_invariant_fail.jn"
TMP=$(mktemp -d)
for p in $PROBES; do echo "$HERE/$p"; done > $TMP/list.txt
fail=0
for p in $PROBES; do
  for side in BASE CUR; do
    root=${!side}
    (cd $root/compiler && node src/jenny.ts check --ai-json $HERE/$p > $TMP/$side.check 2>&1; echo "exit=$?" >> $TMP/$side.check)
    (cd $root/compiler && node src/jenny.ts run $HERE/$p --fn main > $TMP/$side.jrt 2>&1; echo "exit=$?" >> $TMP/$side.jrt)
    (cd $root/compiler && node src/jenny.ts run $HERE/$p --fn main --backend=c99 > $TMP/$side.c99 2>&1; echo "exit=$?" >> $TMP/$side.c99)
  done
  r=""
  for k in check jrt c99; do
    if cmp -s $TMP/BASE.$k $TMP/CUR.$k; then r="$r $k=SAME"; else r="$r $k=DIFF"; fail=1; fi
  done
  echo "$p:$r | jrt: $(grep -E '✓|✗' $TMP/CUR.jrt | head -1 | cut -c1-60) | c99: $(head -1 $TMP/CUR.c99 | cut -c1-60) $(tail -1 $TMP/CUR.c99)"
done
node $HERE/scripts/emit_hash.ts $BASE $TMP/list.txt > $TMP/base.tsv
node $HERE/scripts/emit_hash.ts $CUR $TMP/list.txt > $TMP/cur.tsv
if cmp -s $TMP/base.tsv $TMP/cur.tsv; then echo "emit_hash: $(wc -l < $TMP/cur.tsv) 行全部一致（$(grep -c OK: $TMP/cur.tsv) 行 OK）"; else echo "emit_hash: DIFF"; diff $TMP/base.tsv $TMP/cur.tsv; fail=1; fi
rm -rf $TMP
exit $fail
