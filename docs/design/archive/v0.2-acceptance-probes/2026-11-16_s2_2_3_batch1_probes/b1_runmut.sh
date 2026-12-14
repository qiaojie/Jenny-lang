S=${S:?设成放导出副本的目录}
for k in M1 M2 M3 M4 M5 M6 M7 M8 M9; do
  rm -rf $S/mut/compiler/runtime $S/mut/compiler/src; (cd /home/ubuntu/workspace/jenny && git archive 130d22a6 compiler/runtime compiler/src | tar -x -C $S/mut)
  python3 $S/mutate.py $S/mut $k || { echo "$k APPLY FAIL"; continue; }
  cd $S/mut/compiler
  echo "######## $k"
  node tools/spec_corpus.ts 2>&1 | grep -E "✗|误|共 " | head -12
  echo "-- jrt_tests"; node tests/runtime/jrt_tests.ts 2>&1 | grep -E "not ok|passed|failed|Error" | head -8
  echo "-- exec_tests"; node tests/runtime/exec_tests.ts 2>&1 | grep -E "not ok|passed|failed" | head -8
done
