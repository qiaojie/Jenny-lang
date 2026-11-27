// ============================================================================
// op_method_parity —— 用户算符与同签名方法调用的成对同构矩阵（用户算符调用统一判定设计卡 §7.2，用户裁定 R3）
//
// 每格生成两个程序：算符写法（a + b、-a、a[i]、a[i] = v、a += b）与同签名的方法调用写法（a.m(b) 等），
// 检查器进程内各跑一次，比较诊断码集合：
//   同构格：两版的码集合必须相同，且等于格上写明的期望（期望由规范推出，不照抄当前行为）；
//   “仅比结论”格：两版都拒绝即可（op= 返回错实例：core/02 §3.1 第 7 条未指定码，算符写法沿用 E0339，
//     方法写法 a = a.m(b) 是赋值兼容 E0345）；
//   预期分歧格（规范规定算符与方法结论不同，每格引条文）：断言两版各自的码，且两版**不同**。
// 本类问题（算符路径漏掉方法调用的某项检查）已连续复发（台账 D175、D176、D180、D181、D185、D186），矩阵常驻 regress。
//
// 运行（compiler/ 下）：node tools/op_method_parity.ts [--verbose]
// 探针由本脚本现生成、写入系统临时目录，不入库。
// ============================================================================

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { frontendRun } from "../src/check_file.ts";
import { resetCompilerState } from "../src/state_reset.ts";

type Site = "bin" | "un" | "idx" | "idxset" | "opeq";

const PRELUDE = `trait Act { fn act(self) -> i64 }
impl Act for i64 { fn act(self) -> i64 { return self } }
struct W<T> { v: T }
struct P<A, B> { a: A, b: B }
type WB = W<bool>
type WI = W<i64>
`;

/** 一格的形态：impl 头、形参类型、返回类型、接收者类型、实参类型（"null" 表示传字面量 null） */
interface Form {
  readonly name: string;
  readonly sites: readonly Site[];
  readonly impl: string;
  readonly r: string;
  readonly ret?: string; // 缺省：bin / un / idx 为 i64，opeq 为形参类型 r
  readonly recv: string;
  readonly arg: string;
  readonly into?: string; // 结果写进的类型（bin / un / idx），缺省 = 返回类型
  readonly exp: string; // 期望码集合（"-" = 零诊断）
  readonly only?: "verdict"; // 仅比结论（两版都拒绝）
  readonly cellGen?: string; // cell 的类型形参（调用方类型形参）
}

const OPSTR: Record<Site, string> = { bin: "+", un: "-", idx: "[]", idxset: "[]=", opeq: "+" };
const OPNAME: Record<Site, string> = { bin: "add", un: "neg", idx: "get", idxset: "set", opeq: "add" };

function retOf(f: Form, s: Site): string {
  return f.ret ?? (s === "opeq" ? f.r : "i64");
}

function retBody(ret: string): string {
  if (ret === "i64") return "return 1";
  if (ret === "i64?") return "return null";
  if (ret === "bool") return "return true";
  if (ret === "W<i64>") return "return W<i64> { v: 5 }";
  return "return o";
}

function decl(s: Site, f: Form, op: boolean): string {
  const ret = retOf(f, s);
  const name = op ? OPNAME[s] : "m";
  const attr = op ? `@operator("${OPSTR[s]}") ` : "";
  if (s === "idxset") return `${attr}fn ${name}(mut self, i: i64, o: ${f.r}) {}`;
  if (s === "un") return `${attr}pub fn ${name}(self) -> ${ret} { ${ret === "i64?" ? "return null" : "return 1"} }`;
  if (s === "idx") return `${attr}pub fn ${name}(self, o: ${f.r}) -> ${ret} { ${ret === "i64?" ? "return null" : "return 1"} }`;
  return `${attr}pub fn ${name}(self, o: ${f.r}) -> ${ret} { ${retBody(ret)} }`;
}

function use(s: Site, f: Form, op: boolean): string {
  const into = f.into ?? retOf(f, s);
  const b = f.arg === "null" ? "null" : "b";
  if (s === "bin") return op ? `val c: ${into} = a + ${b}` : `val c: ${into} = a.m(${b})`;
  if (s === "un") return op ? `val c: ${into} = -a` : `val c: ${into} = a.m()`;
  if (s === "idx") return op ? `val c: ${into} = a[${b}]` : `val c: ${into} = a.m(${b})`;
  if (s === "idxset") return op ? `a[0] = ${b}` : `a.m(0, ${b})`;
  return op ? `a += ${b}` : `a = a.m(${b})`;
}

function program(s: Site, f: Form, op: boolean): string {
  const mutA = s === "idxset" || s === "opeq" ? "mut " : "";
  const params = s === "un" || f.arg === "null" ? `${mutA}a: ${f.recv}` : `${mutA}a: ${f.recv}, b: ${f.arg}`;
  const g = f.cellGen !== undefined ? `<${f.cellGen}>` : "";
  return `${PRELUDE}${f.impl} { ${decl(s, f, op)} }
fn cell${g}(${params}) -> i64 {
  ${use(s, f, op)}
  return 0
}
fn main() {}
`;
}

const ALL: readonly Site[] = ["bin", "un", "idx", "idxset", "opeq"];
const NOUN: readonly Site[] = ["bin", "idx", "idxset", "opeq"];
const EXPR: readonly Site[] = ["bin", "un", "idx"];
const FORMS: readonly Form[] = [
  { name: "同实例", sites: ALL, impl: "impl<T> W<T>", r: "W<T>", recv: "W<i64>", arg: "W<i64>", exp: "-" },
  { name: "错实例", sites: ALL, impl: "impl W<i64>", r: "W<i64>", ret: undefined, recv: "W<bool>", arg: "W<bool>", exp: "E0339" },
  { name: "约束不满足", sites: ALL, impl: "impl<T: Act> W<T>", r: "W<T>", recv: "W<bool>", arg: "W<bool>", exp: "E0515" },
  { name: "实参类型不符", sites: NOUN, impl: "impl<T> W<T>", r: "W<T>", recv: "W<i64>", arg: "W<bool>", exp: "E0345" },
  { name: "null 进可空形参", sites: ["bin", "idx", "idxset"], impl: "impl<T> W<T>", r: "W<T>?", recv: "W<i64>", arg: "null", exp: "-" },
  { name: "别名接收者·错实例", sites: ALL, impl: "impl W<i64>", r: "W<i64>", recv: "WB", arg: "WB", exp: "E0339" },
  { name: "别名接收者·同实例", sites: ALL, impl: "impl W<i64>", r: "W<i64>", recv: "WI", arg: "WI", exp: "-" },
  { name: "部分具体 impl·匹配", sites: EXPR, impl: "impl<T> P<T, i64>", r: "P<T, i64>", recv: "P<bool, i64>", arg: "P<bool, i64>", exp: "-" },
  { name: "部分具体 impl·不匹配", sites: EXPR, impl: "impl<T> P<T, i64>", r: "P<T, i64>", recv: "P<bool, bool>", arg: "P<bool, bool>", exp: "E0339" },
  { name: "形参名交叉·同实例", sites: EXPR, impl: "impl<A, B> P<B, A>", r: "P<B, A>", recv: "P<i64, bool>", arg: "P<i64, bool>", exp: "-" },
  { name: "形参名交叉·实参按代入判", sites: ["bin", "idx"], impl: "impl<A, B> P<B, A>", r: "P<B, A>", recv: "P<i64, bool>", arg: "P<bool, i64>", exp: "E0345" },
  { name: "嵌套泛型·匹配", sites: EXPR, impl: "impl<T> W<W<T>>", r: "W<W<T>>", recv: "W<W<i64>>", arg: "W<W<i64>>", exp: "-" },
  { name: "嵌套泛型·不匹配", sites: EXPR, impl: "impl<T> W<W<T>>", r: "W<W<T>>", recv: "W<i64>", arg: "W<i64>", exp: "E0339" },
  { name: "调用方类型形参", sites: EXPR, impl: "impl<T> W<T>", r: "W<T>", recv: "W<U>", arg: "W<U>", cellGen: "U", exp: "-" },
  { name: "结果进不兼容位置", sites: EXPR, impl: "impl<T> W<T>", r: "W<T>", recv: "W<i64>", arg: "W<i64>", into: "bool", exp: "E0345" },
  { name: "可空返回进非可空位置", sites: EXPR, impl: "impl<T> W<T>", r: "W<T>", ret: "i64?", recv: "W<i64>", arg: "W<i64>", into: "i64", exp: "E0345" },
  { name: "op= 返回别名写法的同实例", sites: ["opeq"], impl: "impl W<i64>", r: "W<i64>", ret: "WI", recv: "W<i64>", arg: "W<i64>", exp: "-" },
  { name: "op= 返回错实例", sites: ["opeq"], impl: "impl<T> W<T>", r: "W<T>", ret: "W<i64>", recv: "W<bool>", arg: "W<bool>", exp: "rejected", only: "verdict" },
];

/** 单独写成的成对格：trait 约束、trait 默认体、== */
interface Pair { readonly name: string; readonly op: string; readonly meth: string; readonly exp: string }
const PAIRS: readonly Pair[] = [
  {
    name: "trait 约束里的算符 / 方法（一元）",
    op: `trait Ng { @operator("-") fn neg(self) -> i64 }\nfn cell<T: Ng>(a: T) -> i64 { return -a }\nfn main() {}\n`,
    meth: `trait Ng { fn m(self) -> i64 }\nfn cell<T: Ng>(a: T) -> i64 { return a.m() }\nfn main() {}\n`,
    exp: "-",
  },
  {
    name: "trait 约束里没有该算符 / 方法",
    op: `trait Ng { fn other(self) -> i64 }\nfn cell<T: Ng>(a: T) -> i64 { return -a }\nfn main() {}\n`,
    meth: `trait Ng { fn other(self) -> i64 }\nfn cell<T: Ng>(a: T) -> i64 { return a.m() }\nfn main() {}\n`,
    exp: "E0339",
  },
  {
    name: "trait 默认体提供者（二元，R6）",
    op: `trait Dt { @operator("+") fn add(self, o: Self) -> i64 { return 7 } }\nstruct V { x: i64 }\nimpl Dt for V {}\nfn cell(a: V, b: V) -> i64 { return a + b }\nfn main() {}\n`,
    meth: `trait Dt { fn m(self, o: Self) -> i64 { return 7 } }\nstruct V { x: i64 }\nimpl Dt for V {}\nfn cell(a: V, b: V) -> i64 { return a.m(b) }\nfn main() {}\n`,
    exp: "-",
  },
  {
    name: "trait 默认体提供者（一元、下标，R6）",
    op: `trait Dt {\n  @operator("-") fn neg(self) -> i64 { return 9 }\n  @operator("[]") fn at(self, i: i64) -> i64 { return i }\n}\nstruct V { x: i64 }\nimpl Dt for V {}\nfn cell(a: V) -> i64 { return -a + a[1] }\nfn main() {}\n`,
    meth: `trait Dt {\n  fn m(self) -> i64 { return 9 }\n  fn n(self, i: i64) -> i64 { return i }\n}\nstruct V { x: i64 }\nimpl Dt for V {}\nfn cell(a: V) -> i64 { return a.m() + a.n(1) }\nfn main() {}\n`,
    exp: "-",
  },
  {
    name: "trait 默认体 + impl 约束不满足",
    op: `trait Act { fn act(self) -> i64 }\ntrait Dt { @operator("+") fn add(self, o: Self) -> i64 { return 7 } }\nstruct W<T> { v: T }\nimpl<T: Act> Dt for W<T> {}\nfn cell(a: W<bool>, b: W<bool>) -> i64 { return a + b }\nfn main() {}\n`,
    meth: `trait Act { fn act(self) -> i64 }\ntrait Dt { fn m(self, o: Self) -> i64 { return 7 } }\nstruct W<T> { v: T }\nimpl<T: Act> Dt for W<T> {}\nfn cell(a: W<bool>, b: W<bool>) -> i64 { return a.m(b) }\nfn main() {}\n`,
    exp: "E0515",
  },
  {
    name: "trait 不带体的算符 / 方法，impl 不写属性（D192，具体类型路径）",
    op: `trait Ad { @operator("+") fn add(self, o: Self) -> Self }\nstruct V { x: i64 }\nimpl Ad for V { fn add(self, o: V) -> V { return o } }\nfn cell(a: V, b: V) -> i64 {\n  val c: V = a + b\n  return 0\n}\nfn main() {}\n`,
    meth: `trait Ad { fn m(self, o: Self) -> Self }\nstruct V { x: i64 }\nimpl Ad for V { fn m(self, o: V) -> V { return o } }\nfn cell(a: V, b: V) -> i64 {\n  val c: V = a.m(b)\n  return 0\n}\nfn main() {}\n`,
    exp: "-",
  },
  {
    name: "trait 不带体的算符 / 方法，impl 不写属性（D192，约束路径）",
    op: `trait Ad { @operator("+") fn add(self, o: Self) -> Self }\nfn cell<T: Ad>(a: T, b: T) -> T { return a + b }\nfn main() {}\n`,
    meth: `trait Ad { fn m(self, o: Self) -> Self }\nfn cell<T: Ad>(a: T, b: T) -> T { return a.m(b) }\nfn main() {}\n`,
    exp: "-",
  },
  {
    name: "== 错实例（IT-8：任一实例显式 ==，全族不再自动合成）",
    op: `struct W<T> { v: T }\nimpl W<i64> { @operator("==") pub fn eq(self, o: W<i64>) -> bool { return true } }\nfn cell(a: W<bool>, b: W<bool>) -> bool { return a == b }\nfn main() {}\n`,
    meth: `struct W<T> { v: T }\nimpl W<i64> { pub fn m(self, o: W<i64>) -> bool { return true } }\nfn cell(a: W<bool>, b: W<bool>) -> bool { return a.m(b) }\nfn main() {}\n`,
    exp: "E0339",
  },
  {
    name: "G-41 窄整型数组字面量实参对侧定向",
    op: `struct V { x: i64 }\nimpl V { @operator("+") pub fn add(self, o: [2]u8) -> i64 { return self.x } }\nfn cell(a: V) -> i64 { return a + [1, 2] }\nfn main() {}\n`,
    meth: `struct V { x: i64 }\nimpl V { pub fn m(self, o: [2]u8) -> i64 { return self.x } }\nfn cell(a: V) -> i64 { return a.m([1, 2]) }\nfn main() {}\n`,
    exp: "-",
  },
  {
    name: "G-41 窄整型数组字面量越界只报 E0313",
    op: `struct V { x: i64 }\nimpl V { @operator("+") pub fn add(self, o: [2]u8) -> i64 { return self.x } }\nfn cell(a: V) -> i64 { return a + [1, 300] }\nfn main() {}\n`,
    meth: `struct V { x: i64 }\nimpl V { pub fn m(self, o: [2]u8) -> i64 { return self.x } }\nfn cell(a: V) -> i64 { return a.m([1, 300]) }\nfn main() {}\n`,
    exp: "E0313",
  },
];

/** 预期分歧表：规范规定算符与方法写法结论不同（断言“不同”，并断言各自的码） */
interface Div { readonly name: string; readonly spec: string; readonly op: string; readonly meth: string; readonly expOp: string; readonly expMeth: string }
const BX = "struct Bx { n: i64 }\nstruct V2 { x: i64, h: heap Bx }\n";
const V2 = "struct V2 { x: i64 }\n";
const DIVS: readonly Div[] = [
  {
    name: "own self 接收者、调用点不写 own",
    spec: "core/02 §2.5 第 3 条（方法接收者 own self 按值移入，调用点不写 own）；§2.1 第 46 行（实参位“漏写仍报 E0211”）；§3.1 第 7 条（须显式写 lv = (own lv) op rhs）",
    op: BX + `impl V2 { @operator("+") pub fn add(own self, o: V2) -> i64 { return self.x + o.x } }\nfn cell() -> i64 {\n  val a: V2 = V2 { x: 1, h: new heap Bx { n: 1 } }\n  val b: V2 = V2 { x: 2, h: new heap Bx { n: 2 } }\n  return a + b\n}\nfn main() {}\n`,
    meth: BX + `impl V2 { pub fn m(own self, o: V2) -> i64 { return self.x + o.x } }\nfn cell() -> i64 {\n  val a: V2 = V2 { x: 1, h: new heap Bx { n: 1 } }\n  val b: V2 = V2 { x: 2, h: new heap Bx { n: 2 } }\n  return a.m(b)\n}\nfn main() {}\n`,
    expOp: "E0211",
    expMeth: "-",
  },
  {
    name: "heap T 接收者",
    spec: "core/02 §2.3（第 107 行：唯一例外是方法接收者，p.method() 在调用点自动脱壳一层，普通参数无任何例外）；P-28 §1.1 实测 14a",
    op: V2 + `impl V2 { @operator("+") pub fn add(self, o: V2) -> i64 { return self.x + o.x } }\nfn cell(h: heap V2, b: V2) -> i64 { return h + b }\nfn main() {}\n`,
    meth: V2 + `impl V2 { pub fn m(self, o: V2) -> i64 { return self.x + o.x } }\nfn cell(h: heap V2, b: V2) -> i64 { return h.m(b) }\nfn main() {}\n`,
    expOp: "E0216",
    expMeth: "-",
  },
  {
    name: "borrow T 接收者",
    spec: "core/02 §2.5 第 7 条（第 132 行：borrow T 透明投射 T 的字段读取与 self 方法调用，只对方法）；P-28 §1.1 实测 14b",
    op: V2 + `impl V2 { @operator("+") pub fn add(self, o: V2) -> V2 { return V2 { x: self.x + o.x } } }\nfn cell(g: borrow V2, b: V2) -> i64 {\n  val c: V2 = g + b\n  return 0\n}\nfn main() {}\n`,
    meth: V2 + `impl V2 { pub fn m(self, o: V2) -> V2 { return V2 { x: self.x + o.x } } }\nfn cell(g: borrow V2, b: V2) -> i64 {\n  val c: V2 = g.m(b)\n  return 0\n}\nfn main() {}\n`,
    expOp: "E0339", // 台账 D204 已修：guard 左操作数的用户算符只报一条 E0339（此前叠报绑定初值 E0345）
    expMeth: "-",
  },
];

/**
 * 已登记的方法侧级联（不是本矩阵要守的“算符路径漏检”）：比较时从方法一侧剔除，计入“已登记差异”。
 * 当前为空（D191 已修：方法调用无匹配 impl 时 sigOf 报 E0339 后返回“签名不可见”，不再级联 E0346；矩阵 13 格已恢复同构）。
 * 以后再有登记在案的方法侧多报，按 `{ 码: 台账编号 }` 加在这里，修复后删掉。
 */
const KNOWN_METHOD_EXTRA: Readonly<Record<string, string>> = {};
function stripKnown(op: string, meth: string): { meth: string; known: string[] } {
  const opSet = new Set(op.split(","));
  const known: string[] = [];
  const kept = meth.split(",").filter((c) => {
    if (KNOWN_METHOD_EXTRA[c] !== undefined && !opSet.has(c)) { known.push(`${c}（${KNOWN_METHOD_EXTRA[c]}）`); return false; }
    return true;
  });
  return { meth: kept.join(",") || "-", known };
}
let knownCells = 0;

let dir = "";
let seq = 0;
function codesOf(src: string): string {
  const f = join(dir, `c${seq++}.jn`);
  writeFileSync(f, src);
  resetCompilerState();
  const r = frontendRun(f, true, false);
  const codes: string[] = [];
  for (const s of r.current.segs) for (const d of s.diagnostics) codes.push((d.code ?? "syn").split("_")[0]!);
  for (const d of r.paired) codes.push((d.diag.code ?? "syn").split("_")[0]!);
  for (const _ of r.current.fenceDiags) codes.push("fence");
  return [...new Set(codes)].sort().join(",") || "-";
}

const verbose = process.argv.includes("--verbose");
dir = mkdtempSync(join(tmpdir(), "op-method-parity-"));
let cells = 0;
let bad = 0;
const fail = (msg: string): void => {
  bad++;
  console.log(`不符 ${msg}`);
};
try {
  for (const f of FORMS) {
    for (const s of f.sites) {
      cells++;
      const a = codesOf(program(s, f, true));
      const m0 = codesOf(program(s, f, false));
      const { meth: m, known } = stripKnown(a, m0);
      if (known.length > 0) knownCells++;
      const label = `${s}/${f.name}：算符 ${a}，方法 ${m0}${known.length > 0 ? `（已登记差异 ${known.join("、")}）` : ""}`;
      if (verbose) console.log(`  ${label}`);
      if (f.only === "verdict") {
        if (a === "-" || m === "-") fail(`${label}（期望两版都拒绝）`);
      } else if (a !== m || a !== f.exp) fail(`${label}（期望两版都是 ${f.exp}）`);
    }
  }
  for (const p of PAIRS) {
    cells++;
    const a = codesOf(p.op);
    const m0 = codesOf(p.meth);
    const { meth: m, known } = stripKnown(a, m0);
    if (known.length > 0) knownCells++;
    const label = `${p.name}：算符 ${a}，方法 ${m0}${known.length > 0 ? `（已登记差异 ${known.join("、")}）` : ""}`;
    if (verbose) console.log(`  ${label}`);
    if (a !== m || a !== p.exp) fail(`${label}（期望两版都是 ${p.exp}）`);
  }
  for (const d of DIVS) {
    cells++;
    const a = codesOf(d.op);
    const m = codesOf(d.meth);
    const label = `预期分歧 ${d.name}：算符 ${a}，方法 ${m}`;
    if (verbose) console.log(`  ${label}（${d.spec}）`);
    if (a === m || a !== d.expOp || m !== d.expMeth) fail(`${label}（期望算符 ${d.expOp}、方法 ${d.expMeth}，且两版不同；依据：${d.spec}）`);
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
console.log(`算符 / 方法成对同构矩阵：${cells} 格（同构 ${cells - DIVS.length}、预期分歧 ${DIVS.length}）；已登记差异 ${knownCells} 格；不符 ${bad}`);
process.exit(bad > 0 ? 1 : 0);
