#!/bin/bash
# S2.1b-4 验收线 D48 探针运行器：逐目录 jenny check --ai-json，打印 码@行 或 ACCEPT；编译器崩溃打印 CRASH
# usage: runpkg.sh <compiler-dir> <probe-root>
cd "$1"
for d in $(cd "$2" && ls -d */ | tr -d / | sort -V); do
  out=$(node src/jenny.ts check "$2/$d/case.jn" --ai-json 2>/dev/null | node -e 'let s="";process.stdin.on("data",c=>s+=c).on("end",()=>{try{const j=JSON.parse(s);const ds=[...(j.fenceDiagnostics||[]),...j.segments.flatMap(x=>x.diagnostics),...(j.pairedDiagnostics||[])];console.log(ds.length?ds.map(x=>x.code.split("_")[0]+"@"+x.span.startLine+" "+x.message.replace(/^\[[^\]]*\] /,"").slice(0,70)).join(" | "):"ACCEPT")}catch(e){console.log("CRASH（无 JSON 输出）")}})')
  echo "$d: $out"
done
