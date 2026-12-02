#!/bin/bash
# usage: runpkg.sh <root> ; 逐函数跑 pkg/case.jn（stress 审计 + 黄金事件流），打印 kind/fault/用户钩子序列/fault 级 diag
R=$1; P=${2:-$(cd "$(dirname "$0")" && pwd)/pkg}
for f in d2_alias_second d3_qualified_second d4_shadow_second d4_noshadow_second d5_paired_factory_second d5_paired_factory_first; do
  EV=$(mktemp /tmp/d332_ev_XXXX.ndjson)
  (cd $R/compiler && node src/jenny.ts run $P/case.jn --fn $f --json --gc-audit=stress --golden-events=$EV 2>/dev/null > $EV.out)
  node -e '
const fs=require("fs");const o=JSON.parse(fs.readFileSync(process.argv[1]+".out","utf8"));const oc=o.outcomes[0]||{};
const ev=fs.existsSync(process.argv[1])?fs.readFileSync(process.argv[1],"utf8").trim().split("\n").filter(Boolean).map(JSON.parse):[];
const hooks=ev.filter(e=>e.kind==="drop_event"&&e.what==="inst").map(e=>e.type);
const fd=ev.filter(e=>e.kind==="diag_event"&&e.level==="fault").map(e=>e.code);
console.log(process.argv[2],"check="+o.check,(o.checkCodes||[]).join(","),"kind="+oc.kind,"fault="+(oc.fault||""),"hooks="+hooks.length,"["+hooks.join(",")+"]","faultDiag=["+fd+"]",/原故障/.test(oc.detail||"")?"带原故障名":"");
' $EV $f
  rm -f $EV $EV.out
done
