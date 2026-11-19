// ============================================================================
// D207：`&&` 链里 `is` 借用绑定冻结被测值的成对同构网格（core/02 §4.1 / §4.3、next/00 §5）
//
// 每格构造两种同构形态：
//   A（参照，已知正确）：嵌套 `if L { if R { 体 } }`（`while` / `guard` 分别写对应嵌套；`val` 参照 `if`）
//   B（待测）：`&&` 链 `if L && R { 体 }`（或 `while` / `guard` / `val`）
// 断言 A 与 B 的诊断码集合完全一致（B 与 A 不同即红格）。
//
// 维度（4 × 4 × 3 × 3 + 4 × 4 × 2 = 176 核心格 + 4 组结构形态）：
//   1. 载荷类别（4）：unique（Vec<i64>）、trivial（i64，宿主仍为 UniqueMove 枚举）、string（String）、view（str 载荷，操作源 Holder）
//   2. 右侧对宿主/源的操作（4）：read、own、mut_arg、mut_method
//   3. 绑定后续使用（3；val 位 2）：rhs_use、body_use、no_use
//   4. 位置（4）：if、while、guard、val
//
// 运行：node tests/sema/and_chain_borrow_grid_tests.ts（也由 tests/sema/run_tests.ts 引入，进 E9 门禁）
// ============================================================================

import assert from "node:assert/strict";
import { lex } from "../../src/frontend/lexer.ts";
import { parseTokens } from "../../src/frontend/rd_parser.ts";
import { checkModule } from "../../src/sema/check.ts";

function diagCodes(src: string): string[] {
  const lx = lex(src, "grid.jn");
  assert.equal(lx.diagnostics.length, 0, `词法错误：${lx.diagnostics.map((d) => d.message).join("; ")}`);
  const pr = parseTokens(lx.tokens, "grid.jn");
  assert.equal(pr.diagnostics.length, 0, `语法错误：${pr.diagnostics.map((d) => d.message).join("; ")}`);
  assert.ok(pr.file !== null, "解析结果为空");
  const codes = checkModule(pr.file)
    .map((d) => d.code.slice(0, 5))
    .filter((c) => c !== "E0109");
  return [...new Set(codes)].sort();
}

const PRELUDE = `enum E { A(Vec<i64>, i64), C(i64), S(String), B }
impl E {
  fn touch(mut self) -> bool { return true }
}
fn mk(n: i64) -> Vec<i64> {
  var v: Vec<i64> = Vec.new()
  v.push(n)
  return v
}
fn read_e(e: E) -> bool { return true }
fn sink_e(own e: E) -> bool { return true }
fn mut_e(mut e: E) -> bool {
  e = E.B
  return true
}

struct Holder { s: String }
impl Holder {
  fn view(self) -> str { return self.s.as_str() }
  fn touch(mut self) -> bool { return true }
}
enum EV { V(str), B }
fn read_h(h: Holder) -> bool { return h.s.len() > 0 }
fn sink_h(own h: Holder) -> bool { return true }
fn mut_h(mut h: Holder) -> bool {
  h.s = String.from_str("gone")
  return true
}
`;

type Payload = "unique" | "trivial" | "string" | "view";
type Op = "read" | "own" | "mut_arg" | "mut_method";
type UseMode = "rhs_use" | "body_use" | "no_use";
type Pos = "if" | "while" | "guard" | "val";

interface PayloadSpec {
  readonly setup: string;
  readonly left: string;
  readonly useBool: string;
  readonly useInt: string;
  readonly ops: Record<Op, string>;
}

const PAYLOADS: Record<Payload, PayloadSpec> = {
  unique: {
    setup: "  var e: E = E.A(mk(4), 1)",
    left: "e is E.A(v, k)",
    useBool: "v.len() > 0",
    useInt: "v.len()",
    ops: {
      read: "read_e(e)",
      own: "sink_e(own e)",
      mut_arg: "mut_e(mut e)",
      mut_method: "e.touch()",
    },
  },
  trivial: {
    setup: "  var e: E = E.C(7)",
    left: "e is E.C(k)",
    useBool: "k > 0",
    useInt: "k",
    ops: {
      read: "read_e(e)",
      own: "sink_e(own e)",
      mut_arg: "mut_e(mut e)",
      mut_method: "e.touch()",
    },
  },
  string: {
    setup: `  var e: E = E.S(String.from_str("hi"))`,
    left: "e is E.S(s)",
    useBool: "s.len() > 0",
    useInt: "s.len()",
    ops: {
      read: "read_e(e)",
      own: "sink_e(own e)",
      mut_arg: "mut_e(mut e)",
      mut_method: "e.touch()",
    },
  },
  view: {
    setup: `  var h: Holder = Holder { s: String.from_str("hi") }`,
    left: "EV.V(h.view()) is EV.V(sv)",
    useBool: "sv.len() > 0",
    useInt: "sv.len()",
    ops: {
      read: "read_h(h)",
      own: "sink_h(own h)",
      mut_arg: "mut_h(mut h)",
      mut_method: "h.touch()",
    },
  },
};

function buildPair(payload: Payload, op: Op, use: UseMode, pos: Pos): { srcA: string; srcB: string } {
  const p = PAYLOADS[payload];
  const rOp = p.ops[op];
  const rCond = use === "rhs_use" ? `${rOp} && ${p.useBool}` : rOp;
  const bodyRet = use === "body_use" ? `return ${p.useInt}` : "return 1";

  let fnA: string;
  let fnB: string;

  if (pos === "if") {
    fnA = `fn f() -> i64 {\n${p.setup}\n  if ${p.left} {\n    if ${rCond} { ${bodyRet} }\n  }\n  return 0\n}`;
    fnB = `fn f() -> i64 {\n${p.setup}\n  if ${p.left} && ${rCond} { ${bodyRet} }\n  return 0\n}`;
  } else if (pos === "while") {
    // 两侧无条件 break，避免回边叠加 E0201，专注检验条件与体内的冻结规则
    fnA = `fn f() -> i64 {\n${p.setup}\n  while ${p.left} {\n    if ${rCond} { ${bodyRet} } else { break }\n  }\n  return 0\n}`;
    fnB = `fn f() -> i64 {\n${p.setup}\n  while ${p.left} && ${rCond} { ${bodyRet} }\n  return 0\n}`;
  } else if (pos === "guard") {
    fnA = `fn f() -> i64 {\n${p.setup}\n  guard ${p.left} else { return 0 }\n  guard ${rCond} else { return 0 }\n  ${bodyRet}\n}`;
    fnB = `fn f() -> i64 {\n${p.setup}\n  guard ${p.left} && ${rCond} else { return 0 }\n  ${bodyRet}\n}`;
  } else {
    // val 位置：以 if 条件位的 A 形态为参照（无 body_use）
    fnA = `fn f() -> i64 {\n${p.setup}\n  if ${p.left} {\n    if ${rCond} { return 1 }\n  }\n  return 0\n}`;
    fnB = `fn f() -> i64 {\n${p.setup}\n  val b: bool = ${p.left} && ${rCond}\n  if b { return 1 }\n  return 0\n}`;
  }

  return { srcA: `${PRELUDE}\n${fnA}\n`, srcB: `${PRELUDE}\n${fnB}\n` };
}

function runGrid(): void {
  const payloads: Payload[] = ["unique", "trivial", "string", "view"];
  const ops: Op[] = ["read", "own", "mut_arg", "mut_method"];
  const positions: Pos[] = ["if", "while", "guard", "val"];

  let total = 0;
  const mismatches: string[] = [];

  for (const pos of positions) {
    const uses: UseMode[] = pos === "val" ? ["rhs_use", "no_use"] : ["rhs_use", "body_use", "no_use"];
    for (const payload of payloads) {
      for (const op of ops) {
        for (const use of uses) {
          total++;
          const { srcA, srcB } = buildPair(payload, op, use, pos);
          const gotA = diagCodes(srcA);
          const gotB = diagCodes(srcB);
          const expectFreeze = (payload === "unique" || payload === "view") && op !== "read";
          const expected = expectFreeze ? ["E0202"] : [];
          if (JSON.stringify(gotA) !== JSON.stringify(expected)) {
            mismatches.push(`[A参照不符] ${pos}/${payload}/${op}/${use}: 期望=${JSON.stringify(expected)} 实际A=${JSON.stringify(gotA)}`);
          }
          if (JSON.stringify(gotA) !== JSON.stringify(gotB)) {
            mismatches.push(`[A/B不等] ${pos}/${payload}/${op}/${use}: A=${JSON.stringify(gotA)} B=${JSON.stringify(gotB)}`);
          }
        }
      }
    }
  }

  // 结构形态补充（4 组）：括号分组、多层左结合链、右结合嵌套、match 臂守卫 &&
  const shapes: { name: string; src: string; expect: string[] }[] = [
    {
      name: "paren_group",
      src: `${PRELUDE}\nfn f() -> i64 {\n  var e: E = E.A(mk(4), 1)\n  if (e is E.A(v, k)) && sink_e(own e) && v.len() > 0 { return 1 }\n  return 0\n}\n`,
      expect: ["E0202"],
    },
    {
      name: "multi_left_chain",
      src: `${PRELUDE}\nfn f() -> i64 {\n  var e1: E = E.A(mk(4), 1)\n  var e2: E = E.A(mk(5), 2)\n  if e1 is E.A(v1, k1) && e2 is E.A(v2, k2) && sink_e(own e1) && v1.len() + v2.len() > 0 { return 1 }\n  return 0\n}\n`,
      expect: ["E0202"],
    },
    {
      name: "right_nested_and",
      src: `${PRELUDE}\nfn f() -> i64 {\n  var e: E = E.A(mk(4), 1)\n  if e is E.A(v, k) && (true && sink_e(own e)) && v.len() > 0 { return 1 }\n  return 0\n}\n`,
      expect: ["E0202"],
    },
    {
      name: "match_guard_and",
      src: `${PRELUDE}\nfn f() -> i64 {\n  val x: i64 = 1\n  var e: E = E.A(mk(4), 1)\n  return match x {\n    _ if e is E.A(v, k) && sink_e(own e) && v.len() > 0 -> 1\n    _ -> 0\n  }\n}\n`,
      expect: ["E0202"],
    },
  ];
  for (const sh of shapes) {
    total++;
    const got = diagCodes(sh.src);
    if (JSON.stringify(got) !== JSON.stringify(sh.expect)) {
      mismatches.push(`[结构形态] ${sh.name}: 期望=${JSON.stringify(sh.expect)} 实际=${JSON.stringify(got)}`);
    }
  }

  if (mismatches.length > 0) {
    console.error(`FAIL D207 && 链借用冻结成对同构网格：${total} 格中红 ${mismatches.length} 格`);
    for (const m of mismatches.slice(0, 20)) console.error(`  ${m}`);
    if (mismatches.length > 20) console.error(`  ... 另有 ${mismatches.length - 20} 格`);
    process.exitCode = 1;
  } else {
    console.log(`ok - D207 && 链借用冻结成对同构网格：${total} / ${total} 格全部同构（核心 176 格 + 结构形态 4 格）`);
  }
}

runGrid();
