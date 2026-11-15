// ============================================================================
// own_callsite_matrix —— `own` 调用点同形矩阵（台账 D114，core/02 §2.1，R3-B）
//
// 实参形态 × 类型类别 × 形参（具体类型 / 泛型 own U）× 写法（own / 不写）× 调用后再读，每格生成一个 .jn，检查器进程内各跑一次。
// 期望由规范推出，不照抄当前行为：
//   具名位置（局部、只读形参、mut 形参、字段、元素、管道左端）× NeedsDrop（带钩子的类型、Vec、heap、含 heap 的结构体、handle(own)、String）
//     → 不写 own 报 E0211；写 own 的结果不变（局部拥有的位置零诊断，借用位置 E0211，字段 / 元素 E0214，调用后再读 E0201）；
//   其余（TrivialCopy 的具名位置、视图的具名位置、全部临时值）→ 不写 own 零诊断；写 own 只报 W0203（调用后再读照常可用）。
// 前一类的“写 own”格没有从规范直接推出的单一码，期望取 `--base` 给出的基线结果（该类行为 D114 不改）。
//
// 运行（compiler/ 下）：
//   node tools/own_callsite_matrix.ts                 列出每格的结果，与期望不符的格非零退出
//   node tools/own_callsite_matrix.ts --json 文件     把 {格名: 诊断码集合} 写到文件（取基线树的结果用）
//   node tools/own_callsite_matrix.ts --base 文件     读基线 JSON：NeedsDrop 的“写 own”格期望 = 基线结果，并统计相对基线变化的格数
// 探针由本脚本现生成、写入系统临时目录，不入库。
// ============================================================================

import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { frontendRun } from "../src/check_file.ts";
import { resetCompilerState } from "../src/state_reset.ts";

type Cls = "trivial" | "drop" | "unique" | "shared" | "view";
interface Ty { id: string; ty: string; cls: Cls; lit?: string; ctor?: string; call?: string; viewOf?: true }
const TYPES: readonly Ty[] = [
  { id: "i64", ty: "i64", cls: "trivial", lit: "3" },
  { id: "arr", ty: "[3]i64", cls: "trivial", lit: "[1, 2, 3]" },
  { id: "sc", ty: "Sc", cls: "trivial", ctor: "Sc { a: 1 }" },
  { id: "hk", ty: "Hk", cls: "drop", ctor: "Hk { a: 1 }" },
  { id: "vec", ty: "Vec<i64>", cls: "unique", call: "Vec.new()" },
  { id: "heap", ty: "heap P", cls: "unique", ctor: "new heap P { v: 1 }" },
  { id: "hv", ty: "Hv", cls: "unique", ctor: "Hv { h: new heap P { v: 1 } }" },
  { id: "hown", ty: "handle(own) P", cls: "unique", ctor: "new handle P { v: 1 }" },
  { id: "strg", ty: "String", cls: "shared", lit: "\"a\"" },
  { id: "view", ty: "str", cls: "view", lit: "\"a\"" },
  { id: "slice", ty: "[]i64", cls: "view", viewOf: true },
];
const FORMS = ["local", "ro", "mut", "field", "elem", "lit", "ctor", "ret", "pipe"] as const;
const NAMED = new Set<string>(["local", "ro", "mut", "field", "elem", "pipe"]);
const PRELUDE = `struct P { v: i64 }
struct Sc { a: i64 }
struct Hk { a: i64 }
impl Hk { fn drop(own self) -> void {} }
struct Hv { h: heap P }
`;

interface Cell { name: string; body: string; ty: Ty; form: string; w: string }

function build(t: Ty, form: string, pk: string, w: string, after: string): Cell | null {
  const init = t.viewOf ? "a3[0..3]" : (t.lit ?? t.ctor ?? t.call)!;
  const a3 = t.viewOf ? "val a3: [3]i64 = [1, 2, 3]\n" : "";
  let pre = "", setup = "", argExpr = "a", params = "", canAfter = true;
  if (form === "lit") { if (!t.lit) return null; argExpr = t.lit; canAfter = false; }
  else if (form === "ctor") { if (!t.ctor && !t.call) return null; argExpr = (t.ctor ?? t.call)!; canAfter = false; }
  else if (form === "ret") { if (t.viewOf) return null; argExpr = "mk()"; canAfter = false; pre = `fn mk() -> ${t.ty} { return ${init} }\n`; }
  else if (form === "local") setup = `${a3}${t.cls === "unique" || t.cls === "drop" ? "var" : "val"} a: ${t.ty} = ${init}\n`;
  else if (form === "ro") params = `a: ${t.ty}`;
  else if (form === "mut") params = `mut a: ${t.ty}`;
  else if (form === "field") { pre = `struct W { f: ${t.ty} }\n`; setup = `${a3}var a: W = W { f: ${init} }\n`; argExpr = "a.f"; }
  else if (form === "elem") { setup = `${a3}var a: [2]${t.ty} = [${init}, ${init}]\n`; argExpr = "a[0]"; }
  else if (form === "pipe") setup = `${a3}var a: ${t.ty} = ${init}\n`;
  if (after === "after" && !canAfter) return null;
  const fnm = pk === "conc" ? "sink" : "sinkg";
  const decl = pk === "conc" ? `fn sink(own x: ${t.ty}) -> i64 { return 0 }\n` : `fn sinkg<U>(own x: U) -> i64 { return 0 }\n`;
  const touch = `fn touch(x: ${t.ty}) -> i64 { return 0 }\n`;
  const arg = w === "own" ? `own ${argExpr}` : argExpr;
  const call = form === "pipe" ? `${w === "own" ? "own " : ""}a |> ${fnm}()` : `${fnm}(${arg})`;
  const afterUse = after === "after" ? `touch(${form === "elem" ? "a[0]" : argExpr})\n` : "";
  const body = `${PRELUDE}${pre}${decl}${touch}fn cell(${params}) {\n${setup}${call}\n${afterUse}}\nfn main() {}\n`;
  return { name: `${t.id}__${form}__${pk}__${w}__${after}`, body, ty: t, form, w };
}

export function cells(): Cell[] {
  const out: Cell[] = [];
  for (const t of TYPES) for (const f of FORMS) for (const pk of ["conc", "gen"]) for (const w of ["own", "bare"]) for (const a of ["noafter", "after"]) {
    const c = build(t, f, pk, w, a);
    if (c !== null) out.push(c);
  }
  return out;
}

function codesOf(file: string): string {
  resetCompilerState();
  const r = frontendRun(file, true, false);
  const codes: string[] = [];
  for (const s of r.current.segs) for (const d of s.diagnostics) codes.push((d.code ?? "syn").split("_")[0]!);
  for (const d of r.paired) codes.push((d.diag.code ?? "syn").split("_")[0]!);
  for (const _ of r.current.fenceDiags) codes.push("fence");
  return [...new Set(codes)].sort().join(",") || "-";
}

const args = process.argv.slice(2);
const jsonOut = args.includes("--json") ? args[args.indexOf("--json") + 1]! : null;
const baseFile = args.includes("--base") ? args[args.indexOf("--base") + 1]! : null;
const base: Record<string, string> | null = baseFile !== null ? JSON.parse(readFileSync(baseFile, "utf8")) : null;
const dir = mkdtempSync(join(tmpdir(), "own-matrix-"));
mkdirSync(dir, { recursive: true });
const all = cells();
const res: Record<string, string> = {};
let bad = 0, changed = 0;
const tally: Record<string, number> = {};
for (const c of all) {
  const f = join(dir, `${c.name}.jn`);
  writeFileSync(f, c.body);
  res[c.name] = codesOf(f);
  const named = NAMED.has(c.form);
  const move = named && (c.ty.cls === "drop" || c.ty.cls === "unique" || c.ty.cls === "shared");
  let exp: string | null;
  if (!move) exp = c.w === "bare" ? "-" : "W0203";
  else if (c.w === "bare") exp = "E0211";
  else exp = base !== null ? (base[c.name] ?? null) : null; // 写 own 的 NeedsDrop 格：D114 不改，取基线
  // 经泛型形参且实参是 `Vec.new()` 的格推不出类型（E0348），与 D114 无关，不计
  const inferGap = c.ty.id === "vec" && c.form === "ctor" && c.name.includes("__gen__");
  if (exp !== null && res[c.name] !== exp && !inferGap) { bad++; console.log(`不符 ${c.name}：期望 ${exp}，实得 ${res[c.name]}`); }
  if (base !== null && base[c.name] !== res[c.name]) changed++;
  const key = `${c.ty.cls}/${named ? "具名" : "临时"}/${c.w}：${base?.[c.name] ?? "?"} → ${res[c.name]}`;
  tally[key] = (tally[key] ?? 0) + 1;
}
rmSync(dir, { recursive: true, force: true });
if (jsonOut !== null) writeFileSync(jsonOut, JSON.stringify(res, null, 1));
for (const [k, v] of Object.entries(tally).sort()) console.log(`${String(v).padStart(4)}  ${k}`);
console.log(`own 调用点矩阵：${all.length} 格；不符 ${bad}${base !== null ? `；相对基线变化 ${changed}` : ""}`);
process.exit(bad > 0 ? 1 : 0);
