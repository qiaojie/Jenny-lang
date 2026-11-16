// ============================================================================
// nullable_want_matrix —— 泛型调用在 `T?` 去向的矩阵（台账 D116，next/01 泛型实例化）
//
// 返回类型（`T?`、`T? ! E`、普通 `T`）× 实参（标识符、方法调用、字面量、嵌套泛型调用）× 去向（`return`、`val` 绑定、函数实参）逐格生成 .jn，
// 检查器进程内各跑一次。期望由裁定推出：实参类型与 `T?` 的内层类型相容 → 零诊断（先由实参推出 `T`，再经 NullLift 提升）；
// 实参类型与内层类型确实不符 → `E0345`。运行：node tools/nullable_want_matrix.ts [--json 文件]，与期望不符的格非零退出。
// ============================================================================

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { frontendRun } from "../src/check_file.ts";
import { resetCompilerState } from "../src/state_reset.ts";

const PRE = `error EA { X }
struct S { n: i64 }
impl S { fn num(self) -> i64 { return self.n } }
fn gid<T>(a: T) -> T { return a }
fn consume(x: i64?) -> i64? { return x }
fn consume_r(x: i64?) -> i64? ! EA { return x }
`;
// 去向类型 → 值怎样写
const DEST: readonly { id: string; ty: string }[] = [
  { id: "nul", ty: "i64?" },
  { id: "nulres", ty: "i64? ! EA" },
  { id: "plain", ty: "i64" },
];
// 实参：id、声明（前置语句）、表达式、值是否与 i64 相容
const ARGS: readonly { id: string; pre: string; expr: string; ok: boolean }[] = [
  { id: "ident", pre: "val v: i64 = 3", expr: "gid(v)", ok: true },
  { id: "method", pre: "val s: S = S { n: 3 }", expr: "gid(s.num())", ok: true },
  { id: "lit", pre: "", expr: "gid(3)", ok: true },
  { id: "nested", pre: "val v: i64 = 3", expr: "gid(gid(v))", ok: true },
  { id: "bad_bool", pre: "val b: bool = true", expr: "gid(b)", ok: false },
  { id: "bad_str", pre: "val t: str = \"a\"", expr: "gid(t)", ok: false },
];
const PLACE = ["return", "val", "arg"] as const;

interface Cell { name: string; body: string; expect: string }
function cells(): Cell[] {
  const out: Cell[] = [];
  for (const d of DEST) for (const a of ARGS) for (const p of PLACE) {
    // 位置：`return`；`val k: D = …`；函数实参（只有 i64? 去向有对应的消费函数）
    if (p === "arg" && d.id === "plain") continue;
    const fnRet = p === "return" ? d.ty : "i64? ! EA";
    let stmt: string;
    if (p === "return") stmt = `return ${a.expr}`;
    else if (p === "val") stmt = `val k: ${d.ty} = ${a.expr}\n  return k`;
    else stmt = d.id === "nulres" ? `return consume_r(${a.expr})` : `return consume(${a.expr})`;
    const retTy = p === "return" ? d.ty : p === "val" ? d.ty : (d.id === "nulres" ? "i64? ! EA" : "i64?");
    const body = `${PRE}fn f() -> ${retTy} {\n  ${a.pre}\n  ${stmt}\n}\nfn main() {}\n`;
    void fnRet;
    out.push({ name: `${d.id}__${a.id}__${p}`, body, expect: a.ok ? "-" : "E0345" });
  }
  return out;
}

const jsonOut = process.argv.includes("--json") ? process.argv[process.argv.indexOf("--json") + 1]! : null;
const dir = mkdtempSync(join(tmpdir(), "nullable-want-"));
const res: Record<string, string> = {};
let bad = 0;
const all = cells();
for (const c of all) {
  const f = join(dir, `${c.name}.jn`);
  writeFileSync(f, c.body);
  resetCompilerState();
  const r = frontendRun(f, true, false);
  const codes = new Set<string>();
  for (const s of r.current.segs) for (const d of s.diagnostics) codes.add((d.code ?? "syn").split("_")[0]!);
  for (const d of r.paired) codes.add((d.diag.code ?? "syn").split("_")[0]!);
  const got = [...codes].sort().join(",") || "-";
  res[c.name] = got;
  if (got !== c.expect) { bad++; console.log(`不符 ${c.name}：期望 ${c.expect}，实得 ${got}`); }
}
rmSync(dir, { recursive: true, force: true });
if (jsonOut !== null) writeFileSync(jsonOut, JSON.stringify(res, null, 1));
console.log(`T? 去向泛型调用矩阵：${all.length} 格；不符 ${bad}`);
process.exit(bad > 0 ? 1 : 0);
