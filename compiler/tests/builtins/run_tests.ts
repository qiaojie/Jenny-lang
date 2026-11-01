// ============================================================================
// S1.4c-1（P-14 v5）内建类型、常量、方法与第四单一真值源自检：
// node tests/builtins/run_tests.ts
// ============================================================================

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { repoRoot } from "../../src/grammar/ebnf_sync.ts";
import { checkBuiltins } from "../../src/sema/builtin_sync.ts";
import { extractSegments } from "../../src/frontend/fence_extractor.ts";
import { lex } from "../../src/frontend/lexer.ts";
import { parseTokens } from "../../src/frontend/rd_parser.ts";
import { checkModule } from "../../src/sema/check.ts";
import { baseIndex, predicate, sharedValueType, trivialCopyType, uniqueMoveType } from "../../src/verify/predicates.ts";
import type { TypeExpr } from "../../src/frontend/surface_ast.ts";
import { load, parseSource, runOne } from "../../src/backend/js/run.ts";

const root = repoRoot();
let passed = 0;
function test(name: string, fn: () => void): void {
  fn();
  passed += 1;
  console.log(`ok ${passed} - ${name}`);
}

const emptyIx = () => baseIndex({ structs: new Map(), enums: new Map(), methods: new Map() });

function checkCodes(src: string): string[] {
  const { tokens, diagnostics: lexD } = lex(src, "test.jn");
  const { file, diagnostics: parseD } = parseTokens(tokens, "test.jn");
  if (lexD.length > 0 || parseD.length > 0) {
    return parseD.map((d) => d.code ?? "");
  }
  const semD = checkModule(file);
  return semD.map((d) => d.code);
}

function parseType(typeSrc: string): TypeExpr {
  const { tokens } = lex(`struct W { f: ${typeSrc} }`, "t.jn");
  const { file, diagnostics } = parseTokens(tokens, "t.jn");
  assert.equal(diagnostics.length, 0);
  const st = file.items[0];
  assert.equal(st?.kind, "StructDecl");
  const fld = st.members[0];
  assert.equal(fld?.kind, "FieldDecl");
  return fld.type;
}

function runCode(src: string, fnName: string): bigint {
  const { inputs, parseErrors } = parseSource(src, "t.jn");
  assert.deepEqual(parseErrors, []);
  const ld = load(inputs);
  assert.deepEqual(ld.unsupported, []);
  let v: unknown = null;
  const out = runOne(ld, fnName, () => {
    const res = ld.fns[fnName]!();
    v = res;
    return res;
  });
  assert.equal(out.kind, "pass", `expected clean run for ${fnName}, got ${JSON.stringify(out)}`);
  assert.ok(v !== null && typeof v === "object" && "k" in v && (v as { k: string }).k === "int");
  return (v as unknown as { v: bigint }).v;
}

// 1. builtin-check 与展示蓝图零错误解析
test("T1 builtin-check 双路一致性与 library/builtin/*.jni 零错误解析", () => {
  const r = checkBuiltins(root);
  assert.deepEqual(r.problems, []);
  for (const name of ["marker.jni", "scalars.jni", "string.jni", "vec.jni", "slots.jni"]) {
    const text = readFileSync(join(root, "library", "builtin", name), "utf8");
    const ex = extractSegments(text, name);
    assert.deepEqual(ex.diagnostics, []);
    for (const seg of ex.segments) {
      const { tokens, diagnostics: lexD } = lex(seg.code, name);
      const { diagnostics: parseD } = parseTokens(tokens, name, { allowBuiltinAttr: true });
      assert.deepEqual([...lexD, ...parseD], [], `${name} 应零错误解析`);
      const { diagnostics: userParseD } = parseTokens(tokens, `library/builtin/${name}`);
      assert.ok(
        userParseD.some((d) => d.code === "E0112_UNKNOWN_ATTRIBUTE"),
        `未传 allowBuiltinAttr 时即使路径含 library/builtin/ 也应拦截 @builtin 并报 E0112`,
      );
    }
  }
});

// 2. 预导入内建类型重名拦截 E0317
test("T2 用户顶层声明与预导入内建类型重名报 E0317_DUPLICATE_NAME", () => {
  assert.ok(checkCodes(`struct Vec { x: i64 }`).includes("E0317_DUPLICATE_NAME"));
  assert.ok(checkCodes(`enum Ordering { A }`).includes("E0317_DUPLICATE_NAME"));
  assert.ok(checkCodes(`trait Eq { fn eq(self) -> bool }`).includes("E0317_DUPLICATE_NAME"));
  assert.ok(checkCodes(`error BoundsError { X }`).includes("E0317_DUPLICATE_NAME"));
});

// 3. 不透明内建结构体禁止字面量构造 E0315
test("T3 不透明内建结构体 Vec/String/SlotBuf/AnyError 禁止 T{...} 字面量构造报 E0315", () => {
  assert.ok(checkCodes(`fn f() { val v: Vec<i64> = Vec { len: 0 } }`).includes("E0315_CONSTRUCT_HEAD_NOT_CONSTRUCTIBLE"));
  assert.ok(checkCodes(`fn f() { val s: String = String { len: 0 } }`).includes("E0315_CONSTRUCT_HEAD_NOT_CONSTRUCTIBLE"));
  assert.ok(checkCodes(`fn f() { val b: SlotBuf<i64> = SlotBuf { len: 0 } }`).includes("E0315_CONSTRUCT_HEAD_NOT_CONSTRUCTIBLE"));
  assert.ok(checkCodes(`fn f() { val e: AnyError = AnyError { code: 0 } }`).includes("E0315_CONSTRUCT_HEAD_NOT_CONSTRUCTIBLE"));
});

// 4. 孤儿规则 E0513 与原始标量固有 impl E0105
test("T4 孤儿规则：标量固有 impl 报 E0105；内建名义固有 impl、自动标记 trait、内建×内建报 E0513；本地 trait×内建类型放行", () => {
  assert.ok(checkCodes(`impl i64 { fn f(self) -> i64 { return self } }`).includes("E0105_JN_PARSE_ERROR"));
  assert.ok(checkCodes(`impl Vec<i64> { fn f(self) -> i64 { return 0 } }`).includes("E0513_ORPHAN_IMPL"));
  assert.ok(checkCodes(`struct S { x: i64 }\nimpl TrivialCopy for S {}`).includes("E0513_ORPHAN_IMPL"));
  assert.ok(checkCodes(`impl Eq for i64 { fn eq(self, other: i64) -> bool { return true } }`).includes("E0513_ORPHAN_IMPL"));
  assert.deepEqual(
    checkCodes(`trait MyShow { fn show(self) -> i64 }\nimpl MyShow for Vec<i64> { fn show(self) -> i64 { return self.len() } }\nimpl MyShow for i64 { fn show(self) -> i64 { return self } }`),
    [],
  );
});

// 5. AnyError 唯一移动语义与 to_any_error(own self)
test("T5 AnyError 为 UniqueMove ∧ NeedsDrop，to_any_error(own self) 消费原错误且运行期零泄漏/零双重释放", () => {
  const ix = emptyIx();
  const anyErrTy = parseType("AnyError");
  assert.equal(trivialCopyType(ix, anyErrTy), "no");
  assert.equal(sharedValueType(ix, anyErrTy), "no");
  assert.equal(uniqueMoveType(ix, anyErrTy), "yes");
  assert.equal(predicate(ix, "needsDrop", anyErrTy), "yes");

  assert.ok(
    checkCodes(`
error AppErr { Bad(String) = "bad" }
fn f() -> AnyError {
  val e: AppErr = AppErr.Bad(String.from_str("boom"))
  val a: AnyError = e.to_any_error()
  val b: AnyError = e.to_any_error()
  return a
}
`).includes("E0201_USE_AFTER_OWN"),
  );

  const res = runCode(
    `
error AppErr { Bad(String) = "bad error" }
fn test_any_error() -> i64 {
  val e: AppErr = AppErr.Bad(String.from_str("payload"))
  val code0: i64 = e.error_code()
  val a: AnyError = e.to_any_error()
  val msg: String = a.message()
  val fmt: String = a.format()
  if a.error_code() == code0 && msg.len() == 9 && fmt.len() > 0 {
    return 1
  }
  return 0
}
`,
    "test_any_error",
  );
  assert.equal(res, 1n);
});

// 6. 内建错误通道 BoundsError / CastError / StrError 与 FNV-1a 错误码
test("T6 内建错误通道定型、match 穷尽检查与 builtin.<ErrorName> FNV-1a 错误码一致", () => {
  const matchCodes = checkCodes(`
fn f(v: Vec<i64>) -> i64 {
  return match v.get(0) {
    ok(x) -> x
  }
}
`);
  assert.ok(matchCodes.includes("E0337_NON_EXHAUSTIVE_MATCH"), `got: ${JSON.stringify(matchCodes)}`);

  const fnv1a32 = (s: string): bigint => {
    let h = 0x811c9dc5;
    for (const c of new TextEncoder().encode(s)) {
      h ^= c;
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return BigInt(h);
  };
  const expectedBoundsCode = BigInt.asIntN(64, (fnv1a32("builtin.BoundsError") << 32n) | fnv1a32("OutOfBounds"));

  const actualCode = runCode(
    `
fn check_err_channels() -> i64 {
  var v: Vec<i64> = Vec.new()
  v.push(own 42)
  val c1: i64 = match v.get(5) {
    ok(x) -> x
    err(BoundsError.OutOfBounds) -> BoundsError.OutOfBounds.error_code()
  }
  val big: i64 = 300
  val c2: i64 = match big.try_as<u8>() {
    ok(_) -> 0
    err(CastError.OutOfRange) -> 1
  }
  val s: str = "hi"
  val c3: i64 = match s.slice(0, 10) {
    ok(_) -> 0
    err(StrError.OutOfBounds) -> 1
    err(_) -> 0
  }
  if c2 == 1 && c3 == 1 {
    return c1
  }
  return 0
}
`,
    "check_err_channels",
  );
  assert.equal(actualCode, expectedBoundsCode);
});

// 7. Range<T> / RangeInclusive<T> 的 T: Ord 约束与 Structural(T) 推导
test("T7 Range<T>/RangeInclusive<T> 校验 T: Ord（E0515）并按 Structural(T) 归纳谓词", () => {
  assert.ok(checkCodes(`fn f() { val r: Range<f64> = 0.0..1.0 }`).includes("E0515_TRAIT_BOUND_UNSATISFIED"));
  assert.ok(checkCodes(`struct U { x: i64 }\nfn f(a: U, b: U) { val r: Range<U> = Range { start: a, end: b } }`).includes("E0515_TRAIT_BOUND_UNSATISFIED"));

  const ix = emptyIx();
  assert.equal(trivialCopyType(ix, parseType("Range<i64>")), "yes");
  assert.equal(sharedValueType(ix, parseType("Range<String>")), "yes");
  assert.equal(predicate(ix, "needsDrop", parseType("Range<String>")), "yes");
  assert.equal(predicate(ix, "isView", parseType("Range<str>")), "yes");

  const r = runCode(
    `
fn range_methods() -> i64 {
  val r1: Range<i64> = 2..6
  val r2: Range<i64> = 6..2
  val ri: RangeInclusive<i64> = 2..=6
  if !r1.is_empty() && r2.is_empty() && r1.contains(5) && !r1.contains(6) && ri.contains(6) {
    return r1.start + ri.end
  }
  return 0
}
`,
    "range_methods",
  );
  assert.equal(r, 8n);
});

// 8. 标量关联常量求值与未知常量拦截 E0339
test("T8 标量关联常量（MIN/MAX/BITS/INFINITY/NAN/EPSILON/REPLACEMENT_CHAR）与未知常量 E0339", () => {
  assert.ok(checkCodes(`fn f() -> i64 { return i64.UNKNOWN_CONST }`).includes("E0339_UNKNOWN_MEMBER_OR_METHOD"));
  const r = runCode(
    `
fn scalar_consts() -> i64 {
  val a: i8 = i8.MIN
  val b: u8 = u8.MAX
  val bits: u32 = i64.BITS
  val inf: f64 = f64.INFINITY
  val ninf: f64 = f64.NEG_INFINITY
  val nan: f64 = f64.NAN
  val eps: f64 = f64.EPSILON
  val minp: f64 = f64.MIN_POSITIVE
  val rc: char = char.REPLACEMENT_CHAR
  if a == -128 && b == 255 && bits == 64 && inf.is_infinite() && ninf.is_infinite() && nan.is_nan() && eps > 0.0 && minp > 0.0 && rc.as<u32>() == 65533 {
    return 1
  }
  return 0
}
`,
    "scalar_consts",
  );
  assert.equal(r, 1n);
});

// 9. 整数 wrapping/checked 负号与移位 + literal 动态池方法
test("T9 整数 wrapping_neg/shl/shr、checked_neg/shl/shr 与 literal.enable_dynamic_pool / String.create_literal", () => {
  const r = runCode(
    `
fn int_and_literal_ops() -> i64 {
  val min8: i8 = i8.MIN
  val wn: i8 = min8.wrapping_neg()
  val cn_none: i64 = if min8.checked_neg() is some(_) { 0 } else { 1 }
  val x: i32 = 1
  val ws: i32 = x.wrapping_shl(33)
  val cs_none: i64 = if x.checked_shl(32) is some(_) { 0 } else { 1 }
  val cshr_ok: i32 = x.wrapping_shl(4).wrapping_shr(2)
  val s: String = String.from_str("hello")
  val lit_err: i64 = match s.create_literal() {
    ok(_) -> 0
    err(StrError.DynamicLiteralPoolDisabled) -> 1
    err(_) -> 0
  }
  literal.enable_dynamic_pool()
  val lit_ok: i64 = match s.create_literal() {
    ok(l) -> l.len()
    err(_) -> 0
  }
  if wn == -128 && cn_none == 1 && ws == 2 && cs_none == 1 && cshr_ok == 4 && lit_err == 1 && lit_ok == 5 {
    return 1
  }
  return 0
}
`,
    "int_and_literal_ops",
  );
  assert.equal(r, 1n);
});

// 10. SlotBuf<T> / SlotPut<T> 结构化谓词与方法定型
test("T10 SlotBuf<T> / SlotPut<T> 结构化谓词与 put/take/is_occupied/len/cap 方法及错误建议", () => {
  const ix = emptyIx();
  assert.equal(uniqueMoveType(ix, parseType("SlotBuf<i64>")), "yes");
  assert.equal(predicate(ix, "needsDrop", parseType("SlotBuf<i64>")), "yes");
  assert.equal(trivialCopyType(ix, parseType("SlotPut<i64>")), "yes");
  assert.equal(sharedValueType(ix, parseType("SlotPut<String>")), "yes");
  assert.equal(uniqueMoveType(ix, parseType("SlotPut<Vec<i64>>")), "yes");

  assert.deepEqual(
    checkCodes(`
fn slot_ops() -> i64 {
  var b: SlotBuf<i64> = SlotBuf.new(2)
  val i0: i64 = match b.put(own 10) {
    SlotPut.Placed { index } -> index
    SlotPut.Full { index, evicted } -> -1
  }
  val occ0: bool = b.is_occupied(i0)
  val t0: i64 = if b.take(i0) is some(v) { v } else { 0 }
  if b.cap() == 2 && b.len() == 0 && occ0 {
    return t0
  }
  return 0
}
`),
    [],
  );
  assert.ok(
    checkCodes(`
fn bad_slot() {
  var b: SlotBuf<i64> = SlotBuf.new(2)
  b.unknown_op()
}
`).includes("E0339_UNKNOWN_MEMBER_OR_METHOD"),
  );
});

console.log(`\n${passed} passed (builtins)`);
