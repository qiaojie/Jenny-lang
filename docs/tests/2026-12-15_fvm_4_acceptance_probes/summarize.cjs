const j=JSON.parse(require("fs").readFileSync(0,"utf8"));
const out=[];for(const f of j.functions){const bad=(f.goals||[]).filter(g=>g.status!=="verified").map(g=>g.kind+":"+g.status);out.push(`${f.name}=${f.status}${bad.length?"["+[...new Set(bad)].join(",")+"]":""}`)}
if(!j.functions.length) out.push("status="+j.status+" "+(j.errors||[]).map(e=>e.code).join(","));
console.log(out.join("; "));
