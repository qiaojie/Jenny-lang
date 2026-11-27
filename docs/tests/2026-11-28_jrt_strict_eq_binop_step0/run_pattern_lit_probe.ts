// Step 0 Option A (Q1=A, D309) probe runner:
// Verifies FC-11 positive float literal patterns (5 required cells + <T: Float>),
// Ev.V(1) f64 payload expression construction, 13 D309 negative cases (E0345/E0313),
// and Runtime.valCmp cross-type guard (FC-4).
//
// Run on an Option A prototype tree (or after IMPLEMENTING):
//   node docs/tests/2026-11-28_jrt_strict_eq_binop_step0/run_pattern_lit_probe.ts

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { checkerVerdict, type Unit } from "../../../compiler/src/backend/js/corpus.ts";
import { collectDecls, driveRet, load, type Decls, type Loaded } from "../../../compiler/src/backend/js/run.ts";
import { Runtime } from "../../../compiler/runtime/jrt.ts";

const here = dirname(fileURLToPath(import.meta.url));
let bad = 0;

function checkAndRun(name: string, src: string, expectCodes: readonly string[], fnName = "main", expectRet?: string): void {
  const u: Unit = { id: name, corpus: "spec_corpus", files: [{ name: `${name}.jn`, text: src }], knownGap: false };
  const v = checkerVerdict(u);
  const okCheck =
    expectCodes.length === 0
      ? v.verdict === "accepted"
      : v.verdict === "rejected" && expectCodes.every((c) => v.codes.some((vc) => vc.startsWith(c)));
  if (!okCheck) {
    bad++;
    console.log(`❌ [CHECK] ${name}: verdict=${v.verdict} codes=${JSON.stringify(v.codes)} expect=${JSON.stringify(expectCodes)}`);
    return;
  }
  if (expectCodes.length > 0) return;
  const ld: Loaded = load(v.asts.map((ast) => ({ file: ast.span.file, ast })), 50_000);
  const d: Decls = collectDecls(v.asts);
  const r = driveRet(ld, d.fns.get(fnName)!, d, 0);
  if (r.outcome.kind !== "pass" || (expectRet !== undefined && r.value !== expectRet)) {
    bad++;
    console.log(`❌ [RUN]   ${name}: kind=${r.outcome.kind} val=${r.value} expect=${expectRet} detail=${r.outcome.detail}`);
  }
}

// 1. Positive FC-11 + Ev.V(1) construction
const posSrc = readFileSync(join(here, "pattern_lit_probes.jn"), "utf8");
checkAndRun("fc11_pos_all", posSrc, [], "test_fc11_all", "100");
checkAndRun("ev_ctor_f64", posSrc, [], "test_ev_ctor", "42");

// 2. D309 negatives (13 cases: E0345 family mismatch & E0313 float-in-int / OOB / precision loss)
const negCases: readonly [string, string, string][] = [
  ["d309_i64_bool", `fn f(x: i64) -> i64 { return match x { true -> { 1 } _ -> { 0 } } }`, "E0345"],
  ["d309_i64_str", `fn f(x: i64) -> i64 { return match x { "a" -> { 1 } _ -> { 0 } } }`, "E0345"],
  ["d309_i64_float", `fn f(x: i64) -> i64 { return match x { 2.5 -> { 1 } _ -> { 0 } } }`, "E0313"],
  ["d309_i64_char", `fn f(x: i64) -> i64 { return match x { 'c' -> { 1 } _ -> { 0 } } }`, "E0345"],
  ["d309_u8_300", `fn f(x: u8) -> i64 { return match x { 300 -> { 1 } _ -> { 0 } } }`, "E0313"],
  ["d309_f32_inexact", `fn f(x: f32) -> i64 { return match x { 16777217 -> { 1 } _ -> { 0 } } }`, "E0313"],
  ["d309_is_bool", `fn f(x: i64) -> bool { return x is true }`, "E0345"],
  ["d309_res_lit", `pub error E { A }\nfn g() -> i64 ! E { return 1 }\nfn f() -> i64 { return match g() { 1 -> { 1 } _ -> { 0 } } }`, "E0345"],
  ["d309_tup_mismatch", `fn f(t: (i64, bool)) -> i64 { return match t { (1, 2) -> { 1 } _ -> { 0 } } }`, "E0345"],
  ["d309_ev_mismatch", `enum E { V(f64) }\nfn f(e: E) -> i64 { return match e { E.V("a") -> { 1 } _ -> { 0 } } }`, "E0345"],
  ["d309_slice_str", `fn f(s: []u8) -> i64 { return match s { "abc" -> { 1 } _ -> { 0 } } }`, "E0345"],
  ["d309_opt_bool", `fn f(x: f64?) -> i64 { return match x { true -> { 1 } _ -> { 0 } } }`, "E0345"],
  ["d309_opt_u8_300", `fn f(x: u8?) -> i64 { return match x { 300 -> { 1 } _ -> { 0 } } }`, "E0313"],
];
for (const [id, src, code] of negCases) {
  checkAndRun(id, src, [code]);
}

// 3. Runtime.valCmp cross-type guard (FC-4)
const rt = new Runtime();
const valCmpCases: readonly [string, unknown, unknown][] = [
  ["rec A vs B", { k: "rec", t: "A", f: {}, res: null, mv: new Set() }, { k: "rec", t: "B", f: {}, res: null, mv: new Set() }],
  ["enum EA vs EB", rt.enumv("EA", "X", []), rt.enumv("EB", "X", [])],
  ["Ordering vs EB", rt.enumv("Ordering", "Less", []), rt.enumv("EB", "Less", [])],
];
for (const [label, a, b] of valCmpCases) {
  let threw = false;
  try {
    rt.valCmp(a as never, b as never, "probe");
  } catch {
    threw = true;
  }
  if (!threw) {
    bad++;
    console.log(`❌ [VALCMP] ${label}: did not throw TypeConfusion`);
  }
}

console.log(`PatternLiteral & valCmp step0 probe: ${2 + negCases.length + valCmpCases.length} checks, ${bad} mismatches.`);
process.exit(bad > 0 ? 1 : 0);
