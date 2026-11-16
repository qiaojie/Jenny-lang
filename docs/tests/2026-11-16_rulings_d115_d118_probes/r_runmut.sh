# 用法：S=<放导出副本的目录> bash r_runmut.sh A1 A2 ...；每刀从提交 cb2ece13 重新导出 compiler/src 与 compiler/runtime
S=${S:?设成放导出副本的目录}; P=$(cd $(dirname $0) && pwd)
for k in "$@"; do
  rm -rf $S/mut/compiler/runtime $S/mut/compiler/src; (cd /home/ubuntu/workspace/jenny && git archive cb2ece13 compiler/runtime compiler/src | tar -x -C $S/mut)
  python3 $P/r_mutate.py $S/mut $k || { echo "$k APPLY FAIL"; continue; }
  cd $S/mut/compiler
  echo "######## $k"
  node tools/spec_corpus.ts 2>&1 | grep -E "❌|共 " | cut -c1-170 | head -16
  echo "-- jrt_tests"; node tests/runtime/jrt_tests.ts 2>&1 | grep -E "not ok|passed|failed" | cut -c1-150 | head -4
  echo "-- exec_tests"; node tests/runtime/exec_tests.ts 2>&1 | grep -E "passed|Error|^ok " | tail -3 | cut -c1-200
  echo "-- matrix"; node tools/nullable_want_matrix.ts 2>&1 | tail -2 | cut -c1-150
  echo "-- probes"; for f in $P/r0[3-8]*.jn $P/r1*.jn $P/t01*.jn $P/u01*.jn $P/s01*.jn; do printf "%s: " $(basename $f); node src/jenny.ts check $f 2>&1 | grep -oE "\[[EW][0-9]{4}" | sort | uniq -c | tr '\n' ' '; echo; done
done
