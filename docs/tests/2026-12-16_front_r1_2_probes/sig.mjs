import {execFileSync} from "node:child_process"; import {mkdirSync,writeFileSync} from "node:fs";
const [N,O]=process.argv.slice(2);
// [名, .jni 形参类型, .jn 形参类型, 期望]  E=E0114, 0=一致
const C=[
["s1","[]? i64","[](i64?)","E"],["s2","mut []? i64","mut [](i64?)","E"],["s3","[][]? i64","[]([]i64)?","?"],
["a1","[4]? i64","[4](i64?)","E"],["r1","heap [](i64?)","heap []? i64","E"],["r2","(heap P)?","heap (P?)","?"],
["f1","fn() -> i64?","(fn() -> i64)?","E"],["f2","fn(i64?) -> i64","fn(i64) -> i64","E"],
["f3","fn(mut i64) -> i64","fn(i64) -> i64","E"],["f4","fn() -> i64 ! Er","fn() -> i64","E"],
["f5","fn() -> fn() -> i64 ! Er","fn() -> (fn() -> i64) ! Er","E"],["f6","fn(fn(i64) -> i64, i64) -> i64","fn(fn(i64, i64) -> i64) -> i64","E"],
["t1","(i64, (i64, i64))","((i64, i64), i64)","E"],["t2","(i64, i64)?","(i64, i64?)","E"],
["g1","Vec<i64?>","Vec<i64>?","E"],["g2","Vec<[]? i64>","Vec<[](i64?)>","E"],["g3","Map<i64, Vec<i64>>","Map<i64, Vec<i64>>","0"],
["al1","NA","[](i64?)","0"],["al2","NA","[]? i64","E"],["al3","NB","[]? i64","0"],["al4","heap NB","heap []? i64","0"],
["al5","GN<i64>","[](i64?)","0"],["al6","GN<i64?>","[](i64?)","?"],["al7","[]NC","[](i64?)","0"],["al8","NC?","i64?","?"],
["d1","dyn Tr","mut dyn Tr","E"],["d2","(dyn Tr)?","dyn Tr","E"],["p1","(i64)","i64","0"],["p2","([]i64)?","[]? i64","0"],
["rr","Result<i64?, Er>","Result<i64, Er>?","?"],["b1","bool","Bool2","0"],
];
for(const [n,a,b,e] of C){const d=`SIG_${n}`;mkdirSync(d,{recursive:true});
const pre=`module case\npub error Er { X = "x" }\npub struct P { pub x: i64 }\npub trait Tr { fn m(self) -> i64 }\npub type NA = [](i64?)\npub type NB = []? i64\npub type NC = i64?\npub type GN<T> = [](T?)\npub type Bool2 = bool\n`;
writeFileSync(`${d}/case.jni`,"```jenny_decl\n"+pre+`pub fn f(x: ${a}) -> i64\n`+"```\n");
writeFileSync(`${d}/case.jn`,`module case\npub fn f(x: ${b}) -> i64 { return 1 }\n`);
const run=(T)=>{let o;try{o=execFileSync("node",[T,"check",`${d}/case.jn`],{encoding:"utf8",stdio:["ignore","pipe","pipe"]})}catch(x){o=(x.stdout||"")+(x.stderr||"")}return [...new Set(o.match(/\[[EW]\d{4}_[A-Z_]+/g)||[])].map(s=>s.slice(1,6)).join(",")||"-"};
console.log(n.padEnd(5),a.padEnd(32),b.padEnd(32),"期望",e,"待验",run(N).padEnd(18),"基线",run(O));}
