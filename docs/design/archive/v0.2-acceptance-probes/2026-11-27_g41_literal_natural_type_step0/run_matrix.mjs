#!/usr/bin/env node
// G-41 Step 0 现状矩阵重测脚本（32 起草探针 + 7×10 正交矩阵 + 25 边界/顺序无关探针）
// 用法（仓库根）：node docs/tests/2026-11-27_g41_literal_natural_type_step0/run_matrix.mjs

import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const root = resolve(process.cwd());
const { frontendRun } = await import(pathToFileURL(join(root, "compiler/src/check_file.ts")).href);
const { resetCompilerState } = await import(pathToFileURL(join(root, "compiler/src/state_reset.ts")).href);

function checkFileOnce(filePath) {
  resetCompilerState();
  try {
    const r = frontendRun(filePath, true, false);
    const codes = [];
    for (const s of r.current.segs) {
      for (const d of s.diagnostics) codes.push((d.code ?? "syn").split("_")[0]);
    }
    for (const d of r.paired) codes.push((d.diag.code ?? "syn").split("_")[0]);
    return [...new Set(codes)].sort().join(",") || "OK";
  } catch (e) {
    return `CRASH:${e.constructor.name}`;
  }
}

const dir = mkdtempSync(join(tmpdir(), "g41-step0-"));
let seq = 0;
function checkSrc(src) {
  const f = join(dir, `c${seq++}.jn`);
  writeFileSync(f, src);
  return checkFileOnce(f);
}

try {
  console.log("=== Part A: 32 起草探针复测 (docs/tests/2026-11-26_g41_drafting_probes/) ===");
  const draftDir = join(root, "docs/tests/2026-11-26_g41_drafting_probes");
  const draftFiles = readdirSync(draftDir).filter((f) => f.endsWith(".jn")).sort();
  for (const f of draftFiles) {
    console.log(`${f.padEnd(22)} ${checkFileOnce(join(draftDir, f))}`);
  }

  console.log("\n=== Part B: 7×10 字面量形态 × 位置矩阵 ===");
  const forms = [
    { id: "int",    expr: "1",        peerDecl: "p: u8",           retTy: "u8",           argTy: "u8" },
    { id: "float",  expr: "1.5",      peerDecl: "p: f32",          retTy: "f32",          argTy: "f32" },
    { id: "null",   expr: "null",     peerDecl: "p: i64?",         retTy: "i64?",         argTy: "i64?" },
    { id: "empty",  expr: "[]",       peerDecl: "p: [0]u8",        retTy: "[0]u8",        argTy: "[0]u8" },
    { id: "tuple",  expr: "(1, 2)",   peerDecl: "p: (u8, u16)",    retTy: "(u8, u16)",    argTy: "(u8, u16)" },
    { id: "array",  expr: "[1, 2]",   peerDecl: "p: [2]u8",        retTy: "[2]u8",        argTy: "[2]u8" },
    { id: "nested", expr: "[(1, 2)]", peerDecl: "p: [1](u8, i16)", retTy: "[1](u8, i16)", argTy: "[1](u8, i16)" },
  ];
  const positions = [
    { id: "cmp_both",  mk: (f) => `fn t() -> bool { return ${f.expr} == ${f.expr} }` },
    { id: "cmp_peer",  mk: (f) => `fn t(${f.peerDecl}) -> bool { return p == ${f.expr} }` },
    { id: "arith",     mk: (f) => `fn t() -> bool { return (${f.expr} + ${f.expr}) == ${f.expr} }` },
    { id: "if_merge",  mk: (f) => `fn t(c: bool) -> bool { return (if c { ${f.expr} } else { ${f.expr} }) == ${f.expr} }` },
    { id: "match_scr", mk: (f) => `fn t() -> i64 { match ${f.expr} { _ -> { return 0 } } }` },
    { id: "for_src",   mk: (f) => `fn t() -> i64 { for x in ${f.expr} { return 1 }\n return 0 }` },
    { id: "range_ep",  mk: (f) => `fn t() -> i64 { for i in ${f.expr}..${f.expr} { return 1 }\n return 0 }` },
    { id: "gen_arg",   mk: (f) => `fn eqq<T: Eq>(a: T, b: T) -> bool { return a == b }\nfn t() -> bool { return eqq(${f.expr}, ${f.expr}) }` },
    { id: "typed_arg", mk: (f) => `fn take(a: ${f.argTy}) -> i64 { return 0 }\nfn t() -> i64 { return take(${f.expr}) }` },
    { id: "ret_val",   mk: (f) => `fn t() -> ${f.retTy} { return ${f.expr} }` },
  ];
  const hdr = ["form".padEnd(8), ...positions.map((p) => p.id.padEnd(14))].join(" | ");
  console.log(hdr);
  console.log("-".repeat(hdr.length));
  for (const f of forms) {
    const row = [f.id.padEnd(8)];
    for (const p of positions) {
      row.push(checkSrc(p.mk(f)).replace("CRASH:TyCoverageError", "CRASH:TyCov").padEnd(14));
    }
    console.log(row.join(" | "));
  }

  console.log("\n=== Part C: 25 项嵌套 / 顺序无关 / 边界探针 ===");
  const extras = [
    ["nested_ta_cmp_both",  `fn t() -> bool { return ([1, 2], 3) == ([1, 2], 3) }`],
    ["nested_ta_cmp_peer",  `fn t(p: ([2]u8, i16)) -> bool { return p == ([1, 2], 3) }`],
    ["nested_ta_gen_arg",   `fn eqq<T: Eq>(a: T, b: T) -> bool { return a == b }\nfn t() -> bool { return eqq(([1, 2], 3), ([1, 2], 3)) }`],
    ["nested_ta_match",     `fn t() -> i64 { match ([1, 2], 3) { _ -> { return 0 } } }`],
    ["nested_at_for_p0",    `fn t() -> i64 { for x in [(1, 2)] { return x.p0 }\n return 0 }`],
    ["nested_at_peer_rev",  `fn t(p: [1](u8, i16)) -> bool { return [(1, 2)] == p }`],
    ["tup_null_cmp",        `fn t() -> bool { return (null, 1) == (null, 1) }`],
    ["arr_null_cmp",        `fn t() -> bool { return [null] == [null] }`],
    ["arr_empty_nest_cmp",  `fn t() -> bool { return [[]] == [[]] }`],
    ["tup_empty_nest_cmp",  `fn t() -> bool { return ([], 1) == ([], 1) }`],
    ["flt_tup_cmp",         `fn t() -> bool { return (1.0, 2.0) == (1.0, 2.0) }`],
    ["flt_arr_cmp",         `fn t() -> bool { return [1.0, 2.0] == [1.0, 2.0] }`],
    ["flt_gen_id",          `fn id<T>(x: T) -> T { return x }\nfn t() -> bool { return id(1.5) == 1.5 }`],
    ["arr_peer_oob",        `fn t(a: [2]u8) -> bool { return a == [1, 300] }`],
    ["nest_peer_oob",       `fn t(a: [1](u8, i16)) -> bool { return a == [(300, 1)] }`],
    ["if_lit_u8_lr",        `fn t(c: bool, x: u8) -> bool { return (if c { 1 } else { x }) == x }`],
    ["if_lit_u8_rl",        `fn t(c: bool, x: u8) -> bool { return (if c { x } else { 1 }) == x }`],
    ["range_0_to_u8",       `fn t(n: u8) -> u8 { var s: u8 = 0\n for i in 0..n { s = i }\n return s }`],
    ["range_u8_to_10",      `fn t(n: u8) -> u8 { var s: u8 = 0\n for i in n..10 { s = i }\n return s }`],
    ["arr_lit_u8_lr",       `fn t(x: u8) -> bool { return [1, x] == [1, x] }`],
    ["arr_lit_u8_rl",       `fn t(x: u8) -> bool { return [x, 1] == [x, 1] }`],
    ["meth_gen_lit_u8_lr",  `struct S {}\nimpl S { fn eqq<T: Eq>(self, a: T, b: T) -> bool { return a == b } }\nfn t(s: S, x: u8) -> bool { return s.eqq(1, x) }`],
    ["meth_gen_lit_u8_rl",  `struct S {}\nimpl S { fn eqq<T: Eq>(self, a: T, b: T) -> bool { return a == b } }\nfn t(s: S, x: u8) -> bool { return s.eqq(x, 1) }`],
    ["gen_arr_u8_lr",       `fn eqq<T: Eq>(a: T, b: T) -> bool { return a == b }\nfn t(a: [2]u8) -> bool { return eqq([1, 2], a) }`],
    ["gen_neg_int",         `fn eqq<T: Eq>(a: T, b: T) -> bool { return a == b }\nfn t() -> bool { return eqq(-1, -1) }`],
  ];
  for (const [name, src] of extras) {
    console.log(`${name.padEnd(22)} ${checkSrc(src)}`);
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
