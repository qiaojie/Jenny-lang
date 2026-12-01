#!/bin/bash
# 用法：run_probes.sh <待验树根> <基线树根>
# 对每个探针分别在两棵树上 `jenny run --fn main --json`，打印 SAME / DIFF；
# h0* 探针另在待验树上以 JENNY_JRT_TRUTH_CHECK_ONLY=1（FC-17 守恒校验入口）再跑一次。
NEW=$1; BASE=$2; DIR=$(cd "$(dirname "$0")" && pwd)
summ() { node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{const j=JSON.parse(s);console.log(j.check, j.outcomes.map(o=>o.kind+" "+(o.detail??"").replace(/@\S+/,"")).join("|"))}catch(e){console.log("ERR",s.slice(0,160).replace(/\n/g," "))}})'; }
cd "$DIR"
for f in p*.jn h*.jn; do
  b=$(node "$BASE/compiler/src/jenny.ts" run "$f" --fn main --json 2>&1 | summ)
  n=$(node "$NEW/compiler/src/jenny.ts" run "$f" --fn main --json 2>&1 | summ)
  if [ "$b" == "$n" ]; then echo "SAME $f :: $b"; else echo "DIFF $f :: base=[$b] new=[$n]"; fi
done
for f in h*.jn; do
  t=$(JENNY_JRT_TRUTH_CHECK_ONLY=1 node "$NEW/compiler/src/jenny.ts" run "$f" --fn main 2>&1 | grep -o "GC_AUDIT_[A-Z_]*\|main：[a-z]*" | head -1)
  echo "TRUTH $f :: $t"
done
