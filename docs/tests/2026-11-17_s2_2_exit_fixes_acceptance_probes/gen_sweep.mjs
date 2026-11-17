// 用法：node gen_sweep.mjs <输出目录>：按 next/01 §1.2 第 2 条的类型类别 × 比较 / 约束形态生成 378 格，期望写进 EXPECT.json（A 接受 / R 拒绝 / ? 规范没写）
import { mkdirSync, writeFileSync } from "node:fs";
const outDir = process.argv[2];
mkdirSync(outDir, { recursive: true });
const PRE = "struct N { v: i64 }\nstruct Sa { a: i64 }\nstruct Sf { a: f64 }\nstruct Si { a: i64 }\nimpl Eq for Si { pub fn eq(self, other: Si) -> bool { return self.a == other.a } }\nstruct Sio { a: i64 }\nimpl Eq for Sio { pub fn eq(self, other: Sio) -> bool { return self.a == other.a } }\nimpl Ord for Sio { pub fn cmp(self, other: Sio) -> Ordering { return Ordering.Equal } }\nstruct P { a: i64 }\nimpl P { @operator(\"==\") pub fn eq(self, other: P) -> bool { return self.a == other.a } }\nstruct Pd { a: i64 }\nimpl Pd { pub fn drop(own self) { } }\nenum En { A(i64), B }\nstruct W<T> { x: T }\nimpl W<i64> { @operator(\"==\") pub fn eq(self, other: W<i64>) -> bool { return true } }\nerror MyErr { Bad }\ntype Al = Sa\nfn needEq<K: Eq>(a: K) -> bool { return true }\nfn needOrd<K: Ord>(a: K) -> bool { return true }\nfn needHash<K: Hash>(a: K) -> bool { return true }\n";
const cats = [["i64","i64",1,1,1,1],["u8","u8",1,1,1,1],["bool","bool",1,1,1,1],["char","char",1,1,1,1],["str","str",1,1,1,1],["String","String",1,1,1,1],["f64","f64","S","S",0,1],["f32","f32","S","S",0,1],["Range","Range<i64>",1,0,1,1],["RangeInc","RangeInclusive<i64>",1,0,1,1],["Sa","Sa",1,0,1,1],["Sf","Sf",0,0,0,1],["Si","Si",1,0,0,1],["Sio","Sio",1,1,0,1],["P","P",1,0,0,1],["Pd","Pd",0,0,0,1],["En","En",1,0,1,1],["Wi64","W<i64>",1,0,0,1],["Wu8","W<u8>",0,0,0,1],["WSa","W<Sa>",0,0,0,1],["weak","handle N",1,0,0,0],["own","handle(own) N",0,0,0,0],["heap","heap N",0,0,0,0],["Vec","Vec<i64>",0,0,0,1],["SlotBuf","SlotBuf<i64>",0,0,0,1],["AnyError","AnyError",0,0,0,1],["MyErr","MyErr",0,0,0,1],["BoundsError","BoundsError",0,0,0,1],["HandleError","HandleError",0,0,0,1],["Ordering","Ordering","?","?","?",1],["Alias","Al",1,0,1,1],["TEq","T",1,0,0,1,"<T: Eq>"],["TOrd","T",1,1,0,1,"<T: Ord>"],["THash","T",0,0,1,1,"<T: Hash>"],["Tnone","T",0,0,0,1,"<T>"]];
const paren = (t) => (/\s/.test(t) ? `(${t})` : t);
const expect = {};
for (const [n, t, E, O, H, nOk, gp] of cats) {
  const g = gp ?? "";
  const ex = (b) => (b === 1 || b === "S" ? "A" : b === 0 ? "R" : "?");
  const comp = (b) => (b === 1 ? "A" : b === 0 || b === "S" ? "R" : "?");
  const add = (form, body, e) => { writeFileSync(`${outDir}/${n}__${form}.jn`, PRE + body); expect[`${n}__${form}`] = e; };
  add("eq", `fn f${g}(a: ${t}, b: ${t}) -> bool { return a == b }\n`, ex(E));
  add("lt", `fn f${g}(a: ${t}, b: ${t}) -> bool { return a < b }\n`, ex(O));
  add("arr_eq", `fn f${g}(a: [2]${paren(t)}, b: [2]${paren(t)}) -> bool { return a == b }\n`, comp(E));
  add("arr_lt", `fn f${g}(a: [2]${paren(t)}, b: [2]${paren(t)}) -> bool { return a < b }\n`, E === "?" ? "?" : comp(E === 1 && O === 1 ? 1 : 0));
  add("tup_eq", `fn f${g}(a: (${t}, i64), b: (${t}, i64)) -> bool { return a == b }\n`, comp(E));
  add("slice_eq", `fn f${g}(a: []${paren(t)}, b: []${paren(t)}) -> bool { return a == b }\n`, comp(E));
  if (nOk) add("null_eq", `fn f${g}(a: ${paren(t)}?, b: ${paren(t)}?) -> bool { return a == b }\n`, comp(E));
  if (!gp) add("field_eq", `struct Wr { x: ${t} }\nfn f(a: Wr, b: Wr) -> bool { return a == b }\n`, comp(E));
  add("bEq", `fn f${g}(a: ${t}) -> bool { return needEq(a) }\n`, comp(E));
  add("bOrd", `fn f${g}(a: ${t}) -> bool { return needOrd(a) }\n`, E === "?" ? "?" : comp(O === 1 ? 1 : 0));
  add("bHash", `fn f${g}(a: ${t}) -> bool { return needHash(a) }\n`, comp(H));
}
writeFileSync(`${outDir}/EXPECT.json`, JSON.stringify(expect, null, 1));
console.log(Object.keys(expect).length, "格");
