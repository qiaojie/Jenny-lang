// ============================================================================
// S1.4c-1（P-14 v5）内建类型、常量、方法与第四单一真值源自检：
// node tests/builtins/run_tests.ts
// ============================================================================

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { repoRoot } from "../../src/grammar/ebnf_sync.ts";
import { checkBuiltins, handleMethodEntries, parseBuiltinRegistry } from "../../src/sema/builtin_sync.ts";
import { BUILTIN_AST_MODULES } from "../../src/sema/builtins_ast.gen.ts";
import { mapTargetAliasType } from "../../src/sema/builtin_target_alias.ts";
import {
  BASE_BUILTIN_INDEX,
  getBuiltinSupertraits,
  hasBuiltinIeeeCmp,
  lookupBuiltinConst,
  lookupBuiltinMethod,
  lookupBuiltinOp,
  lookupBuiltinOperator,
  lookupBuiltinTraitImpl,
} from "../../src/sema/builtin_index.ts";
import { extractSegments } from "../../src/frontend/fence_extractor.ts";
import { lex } from "../../src/frontend/lexer.ts";
import { parseTokens } from "../../src/frontend/rd_parser.ts";
import { checkModule } from "../../src/sema/check.ts";
import { evalLayout, evalStructOffsets, type TypeQueryContext } from "../../src/sema/type_id.ts";
import { OWNER_HANDLE_METHODS, WEAK_HANDLE_METHODS } from "../../src/verify/handle_builtins.ts";
import { BUILTIN_ERRORS_ACTIVE, STAGE2_OPENED_ERRORS } from "../../src/sema/builtins.ts";
import { runJennyInProcess } from "../cli_inproc.ts";
import { BUILTIN_ERRORS_ALL, BUILTIN_TARGET_ALIASES, FAULT_CODE_VARIANTS } from "../../src/sema/builtins.gen.ts";
import { baseIndex, predicate, sharedValueType, trivialCopyType, uniqueMoveType, withTypeParams } from "../../src/sema/predicates.ts";
import { inferEffects, NO_SIGMA } from "../../src/verify/effect_inferencer.ts";
import { buildBoundAliasContextFromFiles, expandTypeParamConstraints } from "../../src/sema/bound_alias.ts";
import { buildIndex } from "../../src/verify/decl_check/decl_index.ts";
import { loadPackage } from "../../src/module/package.ts";
import type { EnumDecl, ErrorDecl, StructDecl, TypeExpr } from "../../src/core/ast.ts";
import { coreOf } from "../../src/core/lower.ts";
import { generateJs } from "../../src/backend/js/gen.ts";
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
  const { file: sfile, diagnostics } = parseTokens(tokens, "t.jn");
  assert.equal(diagnostics.length, 0);
  const file = coreOf(sfile);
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
  v.push(42)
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
  val bits: usize = i64.BITS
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
  val i0: isize = match b.put(10) {
    SlotPut.Placed(index) -> index
    SlotPut.Full(evicted) -> -1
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
  const slotRes = runCode(
    `
fn slot_ops_exec() -> i64 {
  var b: SlotBuf<i64> = SlotBuf.new(1)
  val i0: isize = match b.put(10) {
    SlotPut.Placed(index) -> index
    SlotPut.Full(_) -> -1
  }
  val full_ev: i64 = match b.put(99) {
    SlotPut.Placed(_) -> 0
    SlotPut.Full(evicted) -> evicted
  }
  val occ0: bool = b.is_occupied(i0)
  val t0: i64 = if b.take(i0) is some(v) { v } else { 0 }
  if b.cap() == 1 && b.len() == 0 && occ0 && full_ev == 99 {
    return t0
  }
  return 0
}
`,
    "slot_ops_exec",
  );
  assert.equal(slotRes, 10n);
  assert.ok(
    checkCodes(`
fn bad_slot() {
  var b: SlotBuf<i64> = SlotBuf.new(2)
  b.unknown_op()
}
`).includes("E0339_UNKNOWN_MEMBER_OR_METHOD"),
  );
});

// 11. P-17 Gate 2：const 声明、CTFE 算术/位运算/.as<T>()、E0342 循环依赖、E0344 求值失败与 static E0704/E0713
test("T11 P-17 const 声明、CTFE 求值、E0342 循环依赖、E0344 除零/移位越界与 static E0704/E0713", () => {
  // 用户源码写 @builtin 报 E0112_UNKNOWN_ATTRIBUTE
  assert.ok(checkCodes(`@builtin(opaque_struct) struct UserOpaque {}`).includes("E0112_UNKNOWN_ATTRIBUTE"));

  // E0342 const 循环依赖
  assert.ok(
    checkCodes(`
const A: i64 = B + 1
const B: i64 = A + 1
`).includes("E0342_CYCLIC_TYPE_OR_CONST"),
  );

  // E0344 除零、MIN / -1、移位越界、.try_as<T>()、运行期函数调用
  assert.ok(checkCodes(`const Z: i64 = 10 / 0`).includes("E0344_NON_CONST_EXPR"));
  assert.ok(checkCodes(`const M: i8 = i8.MIN / -1`).includes("E0344_NON_CONST_EXPR"));
  assert.ok(checkCodes(`const S: u64 = 1 << 64`).includes("E0344_NON_CONST_EXPR"));
  assert.ok(checkCodes(`const T: i32 = (100).try_as<i32>()`).includes("E0344_NON_CONST_EXPR"));
  assert.ok(
    checkCodes(`
fn rt_fn() -> i64 { return 1 }
const C: i64 = rt_fn()
`).includes("E0344_NON_CONST_EXPR"),
  );

  // static E0704 与 E0713
  assert.ok(checkCodes(`static BAD_VAL: i64 = 42`).includes("E0704_CROSS_DOMAIN_SEND"));
  assert.ok(
    checkCodes(`
struct Node { v: i64 }
static BAD_H: ThreadLocal<handle(own) Node> = ThreadLocal.define(fn() -> handle(own) Node {
  return new handle Node { v: 0 }
})
`).includes("E0713_DOMAIN_BOUND_IN_THREAD_LOCAL"),
  );

  // const + CTFE + [Expr]T 端到端运行
  const r = runCode(
    `
const PAGE: usize = 1 << 4
const HALF: usize = PAGE / 2
struct BufCfg {
  const HEADER: usize = sizeof<u64>()
  const TOTAL: usize = HALF + BufCfg.HEADER
}
fn ctfe_exec() -> usize {
  val arr: [BufCfg.TOTAL]u8 = [BufCfg.TOTAL]u8 { fill: 3 }
  return arr.len().as<usize>() + (arr[0]).as<usize>()
}
`,
    "ctfe_exec",
  );
  assert.equal(r, 19n);
});

// 12. P-17 Gate 3：type 透明别名、候选类型集并集、泛型 <T: Set> 交集校验与 <T, const N: usize>
test("T12 P-17 type 别名/类型集（E0342/E0343/E0515）、候选集交集校验与 const N 泛型参数", () => {
  // E0342 type 别名循环
  assert.ok(
    checkCodes(`
type T1 = T2
type T2 = T1
`).includes("E0342_CYCLIC_TYPE_OR_CONST"),
  );

  // E0343 类型集直接作值类型 / 内联并集作值类型 / 参数化并集
  assert.ok(
    checkCodes(`
type Signed = i32 | i64
fn f(x: Signed) {}
`).includes("E0343_TYPE_SET_IN_VALUE_POSITION"),
  );
  assert.ok(checkCodes(`fn f(x: i32 | i64) {}`).includes("E0343_TYPE_SET_IN_VALUE_POSITION"));
  assert.ok(checkCodes(`type Bad<T> = T | i32`).includes("E0343_TYPE_SET_IN_VALUE_POSITION"));

  // E0515 候选集外实参被拒
  assert.ok(
    checkCodes(`
type Signed = i32 | i64
fn dbl<T: Signed>(x: T) -> T { return x + x }
fn caller() -> u32 { return dbl(10.as<u32>()) }
`).includes("E0515_TRAIT_BOUND_UNSATISFIED"),
  );

  // E0339 仅部分候选支持的方法/算符在泛型体内被拒（例如 f64 不支持按位与 &）
  assert.ok(
    checkCodes(`
type Num = i64 | f64
fn bad_bit<T: Num>(a: T, b: T) -> T { return a & b }
`).includes("E0339_UNKNOWN_MEMBER_OR_METHOD"),
  );

  // E0344 非离散标量 const 泛型形参被拒
  assert.ok(checkCodes(`struct BadConst<const F: f64> { v: i64 }`).includes("E0344_NON_CONST_EXPR"));

  // 透明别名 + 候选类型集 + const N 泛型端到端运行
  const r = runCode(
    `
type Word = i64
type Signed = i32 | i64
fn add_both<T: Signed>(a: T, b: T) -> T {
  return a + b
}
fn arr_cap<const N: isize>(a: [N]Word) -> isize {
  return N + a[0].as<isize>()
}
fn alias_and_const_generic() -> isize {
  val s32: i32 = add_both(i32 { 10 }, i32 { 20 })
  val s64: i64 = add_both(100, 200)
  val a: [4]Word = [5, 6, 7, 8]
  return s32.as<isize>() + s64.as<isize>() + arr_cap(a)
}
`,
    "alias_and_const_generic",
  );
  assert.equal(r, 339n);
});

// 13. P-17 Gate 4：EffectSummary.setCalls 候选集效果并集推导（E0204）与 evalLayout 64/32 位布局全解
test("T13 P-17 EffectSummary.setCalls 候选集效果推导与 evalLayout 64/32 位复合布局", () => {
  const dir = mkdtempSync(join(tmpdir(), "jenny-p17-setcalls-"));
  try {
    writeFileSync(
      join(dir, "Tapestry.toml"),
      `[package]\nname = "app"\nallow_effects = []\n`,
    );
    const entry = join(dir, "main.jn");
    writeFileSync(
      entry,
      `module app
import std.io
pub struct PureWorker { v: i64 }
impl PureWorker {
  pub fn run(self) -> i64 { return self.v }
}
pub struct IoWorker { v: i64 }
impl IoWorker {
  pub fn run(self) -> i64 {
    io.println("io work")
    return self.v
  }
}
pub type AnyWorker = PureWorker | IoWorker
pub fn dispatch<T: AnyWorker>(w: T) -> i64 {
  return w.run()
}
pub fn entry_pure(p: PureWorker) -> i64 {
  return dispatch(p)
}
pub fn entry_io(w: IoWorker) -> i64 {
  return dispatch(w)
}
`,
    );
    const pkg = loadPackage(entry);
    const rep = inferEffects(pkg, NO_SIGMA);
    const byName = new Map<string, Set<string>>();
    for (const [fn, set] of rep.sets) byName.set(fn.name, set);
    assert.deepEqual([...(byName.get("entry_pure") ?? [])], []);
    assert.deepEqual([...(byName.get("entry_io") ?? [])], ["IO"]);
    assert.ok((rep.setCalls?.get([...rep.sets.keys()].find((f) => f.name === "dispatch")!) ?? []).some((sc) => sc.tpName === "T" && sc.method === "run"));
    assert.ok(rep.diags.some((d) => d.code === "E0204_EFFECT_GRANT_VIOLATION"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }

  // evalLayout 64 位与 32 位复合布局核验
  const src = `
struct Pair { a: u8, b: u64 }
enum Choice { Empty, Val(u64), PairV(u64, u8) }
error MyErr { Bad }
`;
  const { tokens } = lex(src, "layout.jn");
  const file = coreOf(parseTokens(tokens, "layout.jn").file);
  const structs = new Map<string, StructDecl>();
  const enums = new Map<string, EnumDecl>();
  const errors = new Map<string, ErrorDecl>();
  for (const it of file.items) {
    if (it.kind === "StructDecl") structs.set(it.name, it);
    if (it.kind === "EnumDecl") enums.set(it.name, it);
    if (it.kind === "ErrorDecl") errors.set(it.name, it);
  }
  const ctx64: TypeQueryContext = { structs, enums, errors, targetPtrBytes: 8 };
  const ctx32: TypeQueryContext = { structs, enums, errors, targetPtrBytes: 4 };

  assert.deepEqual(evalLayout(parseType("usize"), ctx64), { size: 8, align: 8 });
  assert.deepEqual(evalLayout(parseType("usize"), ctx32), { size: 4, align: 4 });
  assert.deepEqual(evalLayout(parseType("str"), ctx64), { size: 16, align: 8 });
  assert.deepEqual(evalLayout(parseType("str"), ctx32), { size: 8, align: 4 });
  assert.deepEqual(evalLayout(parseType("String"), ctx64), { size: 16, align: 8 });
  assert.deepEqual(evalLayout(parseType("String"), ctx32), { size: 8, align: 4 });
  assert.deepEqual(evalLayout(parseType("Pair"), ctx64), { size: 16, align: 8 });
  assert.deepEqual(evalLayout(parseType("(u8, u32)"), ctx64), { size: 8, align: 4 });
  assert.deepEqual(evalLayout(parseType("[4]u16"), ctx64), { size: 8, align: 2 });
  // T? 指针类零开销空位优化 vs 值类型外置标签
  assert.deepEqual(evalLayout(parseType("heap? u64"), ctx64), { size: 8, align: 8 });
  assert.deepEqual(evalLayout(parseType("u64?"), ctx64), { size: 16, align: 8 });
  // enum 带载荷标签 + 最大变体对齐
  assert.deepEqual(evalLayout(parseType("Choice"), ctx64), { size: 24, align: 8 });
  // T ! E 遵循 core/04 §6.1 max(8, alignof(T)) + alignUp(alignUp(8, align) + max(sizeof(T), 8), align)
  const u8Res = (parseType("Vec<u8 ! MyErr>") as Extract<TypeExpr, { kind: "TypeName" }>).segArgs[0]![0]!;
  assert.deepEqual(evalLayout(u8Res, ctx64), { size: 16, align: 8 });
  assert.deepEqual(evalLayout(u8Res, ctx32), { size: 16, align: 8 });
  const vecRes = (parseType("Vec<Vec<u8> ! MyErr>") as Extract<TypeExpr, { kind: "TypeName" }>).segArgs[0]![0]!;
  assert.deepEqual(evalLayout(vecRes, ctx64), { size: 32, align: 8 });
  assert.deepEqual(evalLayout(vecRes, ctx32), { size: 24, align: 8 });
  // 台账 D243 ②：arena []T / arena(mut) []T 64 位 24B/align 8、32 位 16B/align 4；无定长元素返回 null
  assert.deepEqual(evalLayout(parseType("arena []i64"), ctx64), { size: 24, align: 8 });
  assert.deepEqual(evalLayout(parseType("arena(mut) []i64"), ctx64), { size: 24, align: 8 });
  assert.deepEqual(evalLayout(parseType("arena []i64"), ctx32), { size: 16, align: 4 });
  assert.deepEqual(evalLayout(parseType("arena(mut) []i64"), ctx32), { size: 16, align: 4 });
  assert.deepEqual(evalLayout(parseType("arena str"), ctx64), { size: 24, align: 8 });
  assert.deepEqual(evalLayout(parseType("arena str"), ctx32), { size: 16, align: 4 });
  assert.deepEqual(evalLayout(parseType("arena i64"), ctx64), { size: 16, align: 8 });
  assert.deepEqual(evalLayout(parseType("arena i64"), ctx32), { size: 12, align: 4 });
  assert.equal(evalLayout(parseType("arena []void"), ctx64), null);
  assert.equal(evalLayout(parseType("arena []dyn Show"), ctx64), null);
  assert.equal(evalLayout(parseType("arena []T"), ctx64, new Set(["T"])), null);
});

// 14. P-17 独立验收 B1–B4 专项回归：Result 布局、三轨闭包布局、普通 enum 最小判别式与 sizeof<T ! E>() 端到端
test("T14 P-17 B1–B4 Result/三轨闭包/普通枚举最小判别式与 sizeof<T ! E>() 端到端", () => {
  const v2 = Array.from({ length: 2 }, (_, i) => `V${i}`).join(", ");
  const v256 = Array.from({ length: 256 }, (_, i) => `V${i}`).join(", ");
  const v257 = Array.from({ length: 257 }, (_, i) => `V${i}`).join(", ");
  const src = `
enum E2 { ${v2} }
enum E256 { ${v256} }
enum E257 { ${v257} }
error MyErr { Bad }
`;
  const { tokens } = lex(src, "b1_b4.jn");
  const file = coreOf(parseTokens(tokens, "b1_b4.jn").file);
  const structs = new Map<string, StructDecl>();
  const enums = new Map<string, EnumDecl>();
  const errors = new Map<string, ErrorDecl>();
  for (const it of file.items) {
    if (it.kind === "StructDecl") structs.set(it.name, it);
    if (it.kind === "EnumDecl") enums.set(it.name, it);
    if (it.kind === "ErrorDecl") errors.set(it.name, it);
  }
  const e2Decl = enums.get("E2")!;
  const makeSyntheticEnum = (name: string, count: number): EnumDecl => ({
    ...e2Decl,
    name,
    variants: Array.from({ length: count }, (_, i) => ({
      ...e2Decl.variants[0]!,
      name: `V${i}`,
    })),
  });
  enums.set("E65536", makeSyntheticEnum("E65536", 65536));
  enums.set("E65537", makeSyntheticEnum("E65537", 65537));
  const ctx64: TypeQueryContext = { structs, enums, errors, targetPtrBytes: 8 };
  const ctx32: TypeQueryContext = { structs, enums, errors, targetPtrBytes: 4 };

  // B1: result(T, E) 布局核验
  const parseRes = (t: string): TypeExpr =>
    (parseType(`Vec<${t}>`) as Extract<TypeExpr, { kind: "TypeName" }>).segArgs[0]![0]!;
  assert.deepEqual(evalLayout(parseRes("void ! BoundsError"), ctx64), { size: 16, align: 8 });
  assert.deepEqual(evalLayout(parseRes("i32 ! BoundsError"), ctx64), { size: 16, align: 8 });
  assert.deepEqual(evalLayout(parseRes("i64 ! BoundsError"), ctx64), { size: 16, align: 8 });
  assert.deepEqual(evalLayout(parseRes("String ! StrError"), ctx64), { size: 24, align: 8 });
  assert.deepEqual(evalLayout(parseRes("String ! StrError"), ctx32), { size: 16, align: 8 });
  assert.deepEqual(evalLayout(parseRes("[3]i64 ! AnyError"), ctx64), { size: 32, align: 8 });

  // B2: 三轨闭包布局：fn / gc fn = 2*P，仅独占 heap fn = 3*P
  assert.deepEqual(evalLayout(parseType("fn(i64) -> i64"), ctx64), { size: 16, align: 8 });
  assert.deepEqual(evalLayout(parseType("gc fn(i64) -> i64"), ctx64), { size: 16, align: 8 });
  assert.deepEqual(evalLayout(parseType("heap fn(i64) -> i64"), ctx64), { size: 24, align: 8 });
  assert.deepEqual(evalLayout(parseType("fn(i64) -> i64"), ctx32), { size: 8, align: 4 });
  assert.deepEqual(evalLayout(parseType("gc fn(i64) -> i64"), ctx32), { size: 8, align: 4 });
  assert.deepEqual(evalLayout(parseType("heap fn(i64) -> i64"), ctx32), { size: 12, align: 4 });

  // B3: 普通无载荷 enum 最小无符号整数判别式（V <= 256 -> u8(1,1), 256 < V <= 65536 -> u16(2,2), V > 65536 -> u32(4,4)）
  assert.deepEqual(evalLayout(parseType("E2"), ctx64), { size: 1, align: 1 });
  assert.deepEqual(evalLayout(parseType("E256"), ctx64), { size: 1, align: 1 });
  assert.deepEqual(evalLayout(parseType("E257"), ctx64), { size: 2, align: 2 });
  assert.deepEqual(evalLayout(parseType("E65536"), ctx64), { size: 2, align: 2 });
  assert.deepEqual(evalLayout(parseType("E65537"), ctx64), { size: 4, align: 4 });
  assert.deepEqual(evalLayout(parseType("SlotPut<i64>"), ctx64), { size: 16, align: 8 });

  // B4: 源码级 sizeof<T ! E>() / alignof<T ! E>() / typeid<T ! E>() 端到端解析、语义与运行
  const querySrc = `
enum Color { Red, Green, Blue }
fn query_all() -> isize {
  val s_void = sizeof<void ! BoundsError>()
  val s_i32 = sizeof<i32 ! BoundsError>()
  val s_i64 = sizeof<i64 ! BoundsError>()
  val s_str = sizeof<String ! StrError>()
  val s_arr = sizeof<[3]i64 ! AnyError>()
  val a_i32 = alignof<i32 ! BoundsError>()
  val tid1 = typeid<i32 ! BoundsError>()
  val tid2 = typeid<i32 ! BoundsError>()
  val s_fn = sizeof<fn(i64) -> i64>()
  val s_gc_fn = sizeof<gc fn(i64) -> i64>()
  val s_heap_fn = sizeof<heap fn(i64) -> i64>()
  val s_color = sizeof<Color>()
  if tid1 != tid2 { return -1 }
  return (s_void + s_i32 + s_i64 + s_str + s_arr + a_i32 + s_fn + s_gc_fn + s_heap_fn + s_color).as<isize>()
}
`;
  assert.deepEqual(checkCodes(querySrc), []);
  const r = runCode(querySrc, "query_all");
  // 16 + 16 + 16 + 24 + 32 + 8 + 16 + 16 + 24 + 1 = 169
  assert.equal(r, 169n);
});

// 15. P-17 独立验收 Major 1 专项回归：__ts_<Param> 见证索引、典范序、多参数、子集转发 __map[__ts_U] 与 .jni/.jn 独立编译
test("T15 P-17 Major 1 封闭类型集 __ts_<Param> 见证索引、switch 静态分派与 __map[__ts_U] 子集转发", () => {
  const src = `
type OrderA = i64 | i32
type OrderB = i32 | i64
type Small = i32 | i64
type Big = i16 | i32 | i64
type FloatSet = f32 | f64

fn f_a<T: OrderA>(x: T) -> usize { return sizeof<T>() }
fn f_b<T: OrderB>(x: T) -> usize { return sizeof<T>() }

fn leaf<T: Big>(x: T) -> T {
  return x + i64 { 1 }.as<T>()
}

fn mid<U: Small>(x: U) -> U {
  return leaf(x)
}

fn pair_size<T: Small, W: FloatSet>(a: T, b: W) -> usize {
  return sizeof<T>() + sizeof<W>()
}

fn run_major1() -> isize {
  val a: usize = f_a(i32 { 7 }) + f_b(10)
  val m32: i32 = mid(i32 { 41 })
  val m64: i64 = mid(99)
  val ps: usize = pair_size(i32 { 1 }, 2.5)
  return a.as<isize>() + m32.as<isize>() + m64.as<isize>() + ps.as<isize>()
}
`;
  assert.deepEqual(checkCodes(src), []);
  const { inputs, parseErrors } = parseSource(src, "major1.jn");
  assert.deepEqual(parseErrors, []);
  const gen = generateJs(inputs);
  assert.deepEqual(gen.unsupported, []);

  // 1. 验证生成 JS 含有 __ts_T / __ts_U / __ts_W 见证索引形参与 switch (__ts_...) 静态分派
  assert.ok(gen.code.includes("function F_f__a(__td0, __ts_T, a0)"));
  assert.ok(gen.code.includes("function F_f__b(__td0, __ts_T, a0)"));
  assert.ok(gen.code.includes("switch (__ts_T)"));
  // 2. 验证 OrderA (i64 | i32) 与 OrderB (i32 | i64) 按典范序归一化后 0 -> i32 (4n), 1 -> i64 (8n) 完全一致
  assert.ok(gen.code.includes("function F_pair__size(__td0, __td1, __ts_T, __ts_W, a0, a1)"));
  // 3. 验证 mid<U: Small> -> leaf<T: Big> 生成静态重映射表 const __map_U_T = [1, 2]; 并传递 __map_U_T[__ts_U]
  assert.ok(gen.code.includes("const __map_U_T = [1, 2];"));
  assert.ok(gen.code.includes("__map_U_T[__ts_U]"));

  // 4. 端到端运行结果验证：a = (4 + 8) = 12, m32 = 42, m64 = 100, ps = (4 + 8) = 12 => 166
  assert.equal(runCode(src, "run_major1"), 166n);

  // 5. .jni 蓝图带 <T: SignedInt> + .jn 实现省写约束的跨文件联合编译与运行验证
  const jni = "```jenny\npub type Signed = i32 | i64\npub fn bump<T: Signed>(x: T) -> T\n```\n";
  const jn = `
pub fn bump<T>(x: T) -> T {
  return x + 5.as<T>()
}
pub fn entry() -> isize {
  val a: i32 = bump(i32 { 10 })
  val b: i64 = bump(20)
  return a.as<isize>() + b.as<isize>()
}
`;
  const pJni = parseSource(jni, "mod.jni");
  const pJn = parseSource(jn, "mod.jn");
  assert.deepEqual(pJni.parseErrors, []);
  assert.deepEqual(pJn.parseErrors, []);
  const combined = [...pJni.inputs, ...pJn.inputs];
  const genPair = generateJs(combined);
  assert.deepEqual(genPair.unsupported, []);
  assert.ok(genPair.code.includes("function F_bump(__td0, __ts_T, a0)"));
  assert.ok(genPair.code.includes("switch (__ts_T)"));
  const ld = load(combined);
  let v: unknown = null;
  const out = runOne(ld, "entry", () => {
    const res = ld.fns["entry"]!();
    v = res;
    return res;
  });
  assert.equal(out.kind, "pass");
  assert.equal((v as { v: bigint }).v, 40n);
});

// 16. P17-5 内建运行期故障码枚举 FaultCode 布局、19 变体 .name()、Eq/Hash 与 match 穷尽检查（2026-12-15 P-06 v2.2 P06-2：增 FormatErrorInMemory；2026-12-04 P-38 Q16 / P38-2：增 ExclusiveViolation；2026-11-27 S2.4-0：增 GcCycleLeakDetected；2026-11-26 G-37：两项长度故障并入 BadLength）
test("T16 P17-5 FaultCode 内建运行期故障码枚举 1B 布局、19 变体 .name()、Eq/Hash 与 E0337 穷尽性", () => {
  const src = `
fn describe_fault(code: FaultCode) -> str {
  return code.name()
}

fn check_fault_code() -> isize {
  val s1 = sizeof<FaultCode>()
  val a1 = alignof<FaultCode>()
  val s_opt = sizeof<FaultCode?>()
  if s1 != 1 || a1 != 1 || s_opt != 1 { return -1 }

  val c1 = FaultCode.DivideByZero
  val c2 = FaultCode.DomainSealedAccess
  if c1 == c2 { return -2 }
  if c1 != FaultCode.DivideByZero { return -3 }
  if c1.hash() == c2.hash() { return -4 }

  val n1: str = describe_fault(c1)
  val n2: str = c2.name()
  val n3: str = FaultCode.HandleDestroyWithLiveGuard.name()
  val n4: str = FaultCode.BadLength.name()
  val n5: str = FaultCode.ArenaStaleAccess.name()
  val n6: str = FaultCode.GcCycleLeakDetected.name()
  val n7: str = FaultCode.ExclusiveViolation.name()
  val n8: str = FaultCode.FfiBoundaryFault.name()
  val n9: str = FaultCode.FormatErrorInMemory.name()
  if n1 != "DIVIDE_BY_ZERO" { return -5 }
  if n2 != "DOMAIN_SEALED_ACCESS" { return -6 }
  if n3 != "HANDLE_DESTROY_WITH_LIVE_GUARD" { return -7 }
  if n4 != "BAD_LENGTH" { return -8 }
  if n5 != "ARENA_STALE_ACCESS" { return -9 }
  if n6 != "GC_CYCLE_LEAK_DETECTED" { return -10 }
  if n7 != "EXCLUSIVE_VIOLATION" { return -11 }
  if n8 != "FFI_BOUNDARY_FAULT" { return -12 }
  if n9 != "FORMAT_ERROR_IN_MEMORY" { return -13 }

  val tag: isize = match c1 {
    FaultCode.IntegerOverflow -> 0
    FaultCode.DivideByZero -> 1
    FaultCode.IndexOutOfBounds -> 2
    FaultCode.BadLength -> 3
    FaultCode.ContractViolation -> 4
    FaultCode.RefcountOverflow -> 5
    FaultCode.OutOfMemory -> 6
    FaultCode.StackOverflow -> 7
    FaultCode.RuntimeBorrowViolation -> 8
    FaultCode.BorrowCountOverflow -> 9
    FaultCode.HandlePoolDestroying -> 10
    FaultCode.HandleDestroyWithLiveGuard -> 11
    FaultCode.FaultDuringTeardown -> 12
    FaultCode.DomainSealedAccess -> 13
    FaultCode.ArenaStaleAccess -> 14
    FaultCode.GcCycleLeakDetected -> 15
    FaultCode.ExclusiveViolation -> 16
    FaultCode.FfiBoundaryFault -> 17
    FaultCode.FormatErrorInMemory -> 18
  }
  return tag + 100
}
`;
  assert.deepEqual(checkCodes(src), []);
  assert.equal(runCode(src, "check_fault_code"), 101n);

  // 非穷尽 match 报 E0337
  const nonExhaustiveSrc = `
fn bad_match(c: FaultCode) -> isize {
  return match c {
    FaultCode.IntegerOverflow -> 0
    FaultCode.DivideByZero -> 1
  }
}
`;
  assert.ok(checkCodes(nonExhaustiveSrc).includes("E0337_NON_EXHAUSTIVE_MATCH"));
});

test("T17 P-01 §3.1 默认布局：对齐降序 → 直接 gc 指针相邻 → 声明序；@repr(C) 保持声明序", () => {
  const src = `
trait Tr { fn m(self) -> i64 }
struct Other { v: i64 }
struct Wide { a: u8, b: u64, c: u8 }
@repr(C)
struct WideC { a: u8, b: u64, c: u8 }
struct Mix { n: i64, a: gc Other, s: String, b: gc? Other, w: gc(weak) Other, f: u8 }
struct Fat { n: i64, d: gc dyn Tr, g: gc fn() -> void, a: gc Other }
struct Arr { x: [5]u8, y: u32, z: u16 }
struct Sample { a: gc Other, b: i64, c: i32 }
struct G<T> { n: i64, inner: T }
enum E { P(u8, u64, u8), Q }
`;
  const lx = lex(src, "t17.jn");
  const pr = parseTokens(lx.tokens, "t17.jn");
  assert.deepEqual(pr.diagnostics.map((d) => d.message), []);
  const structs = new Map<string, StructDecl>();
  const enums = new Map<string, EnumDecl>();
  for (const it of coreOf(pr.file).items) {
    if (it.kind === "StructDecl") structs.set(it.name, it);
    if (it.kind === "EnumDecl") enums.set(it.name, it);
  }
  const ctx64: TypeQueryContext = { structs, enums, errors: new Map(), targetPtrBytes: 8 };
  const ctx32: TypeQueryContext = { structs, enums, errors: new Map(), targetPtrBytes: 4 };
  const off = (name: string, ctx: TypeQueryContext, args: readonly TypeExpr[] = []): string =>
    (evalStructOffsets(name, args, ctx) ?? []).map((f) => `${f.name}@${f.offset}`).join(" ");
  const ty = (t: string): TypeExpr => {
    const f = coreOf(parseTokens(lex(`fn f(x: ${t}) {}`, "t.jn").tokens, "t.jn").file).items[0];
    return (f as { params: readonly { type: TypeExpr }[] }).params[0]!.type;
  };

  // 重排消除空洞；@repr(C) 不重排
  assert.deepEqual(evalLayout(ty("Wide"), ctx64), { size: 16, align: 8 });
  assert.equal(off("Wide", ctx64), "b@0 a@8 c@9");
  assert.deepEqual(evalLayout(ty("WideC"), ctx64), { size: 24, align: 8 });
  assert.equal(off("WideC", ctx64), "a@0 b@8 c@16");
  // 按对齐而不是按大小：[5]u8 排在 u16 之后
  assert.deepEqual(evalLayout(ty("Arr"), ctx64), { size: 12, align: 4 });
  assert.equal(off("Arr", ctx64), "y@0 z@4 x@6");
  // 直接强 gc 指针在同对齐组内相邻（gc? 算，gc(weak) 与胖指针不算）
  assert.equal(off("Mix", ctx64), "a@0 b@8 n@16 s@24 w@40 f@48");
  assert.equal(off("Fat", ctx64), "a@0 n@8 d@16 g@32");
  // 32 位：对齐优先，gc 不抢在 i64 之前，没有额外空洞
  assert.deepEqual(evalLayout(ty("Sample"), ctx32), { size: 16, align: 8 });
  assert.equal(off("Sample", ctx32), "b@0 a@8 c@12");
  // 泛型按实例化后的类型排序
  assert.equal(off("G", ctx64, [ty("gc Other")]), "inner@0 n@8");
  assert.equal(off("G", ctx64, [ty("i64")]), "n@0 inner@8");
  // 可空空位：字符串族与切片 2P 零膨胀，char 4B 零膨胀（core/01 §6）
  // 可空切片写 `[]? i64`（P-27；原先这里写的 `[]i64?` 是元素可空的切片，测的不是可空切片的空位）；元素可空的切片另列，同样 16B
  for (const t of ["String?", "str?", "literal?", "[]? i64", "[](i64?)"]) assert.deepEqual(evalLayout(ty(t), ctx64), { size: 16, align: 8 }, t);
  assert.deepEqual(evalLayout(ty("String?"), ctx32), { size: 8, align: 4 });
  assert.deepEqual(evalLayout(ty("char?"), ctx64), { size: 4, align: 4 });
  assert.deepEqual(evalLayout(ty("i64?"), ctx64), { size: 16, align: 8 });
  // 元组与枚举载荷同规则
  assert.deepEqual(evalLayout(ty("(u8, u64, u8)"), ctx64), { size: 16, align: 8 });
  assert.deepEqual(evalLayout(ty("E"), ctx64), { size: 24, align: 8 });
});

test("P-20 §3.4 drops 契约标记：Vec<T> / SlotBuf<T> / T? 的每个 mut self 方法必须恰有一个 drops(T) 或 drops(—)，漏写、写错、重复都被拒绝", () => {
  const md = readFileSync(join(root, "docs", "design", "specs", "reference", "17_builtins_registry.md"), "utf8");
  assert.deepEqual(parseBuiltinRegistry(md).violations, [], "现行登记表应零违例");
  const clearRow = "| `Vec<T>` | `clear` |";
  assert.ok(md.includes(clearRow));
  const lineOf = (m: string, key: string): string => m.split("\n").find((l) => l.startsWith(key))!;
  const clear = lineOf(md, clearRow);
  const mutate = (line: string): string => md.replace(clear, line);
  // 漏写
  const noMark = parseBuiltinRegistry(mutate(clear.replace("<br>`drops(T)`", ""))).violations;
  assert.equal(noMark.length, 1, noMark.join("\n"));
  assert.match(noMark[0]!, /Vec<T>\.clear/);
  // 写错形态
  const badMark = parseBuiltinRegistry(mutate(clear.replace("`drops(T)`", "`drops(U)`"))).violations;
  assert.equal(badMark.length, 1, badMark.join("\n"));
  // 重复
  const dup = parseBuiltinRegistry(mutate(clear.replace("`drops(T)`", "`drops(T)`<br>`drops(—)`"))).violations;
  assert.equal(dup.length, 1, dup.join("\n"));
  // 非 mut self 的方法不要求标记
  assert.equal(parseBuiltinRegistry(md).methodRows.filter((r) => r.rawHost.includes("Vec<T>") && /\(self\b/.test(r.rawParams)).length > 0, true);
});

test("S2.2-1 返工 m1：句柄内建方法闭集由 builtin-sync 从 next/10 表 4 阶段 2 行导出（生成物 STAGE2_HANDLE_METHODS），检查器不手写；已放开的阶段 2 内建错误 HandleError 的变体与表 2 一致", () => {
  const md = readFileSync(join(root, "docs/design/specs/reference/17_builtins_registry.md"), "utf8");
  const reg = parseBuiltinRegistry(md);
  // 表里每个阶段 2 句柄方法都在两张分桶表里（名字、返回形态、实参），反过来也一样
  const fromReg = handleMethodEntries(reg).map((m) => `${m.host}.${m.name}:${m.ret}:${m.otherArg}`).sort();
  const fromTables = [
    ...OWNER_HANDLE_METHODS.map((m) => `handle(own) T.${m.name}:${m.ret}:${m.otherArg}`),
    ...WEAK_HANDLE_METHODS.map((m) => `handle T.${m.name}:${m.ret}:${m.otherArg}`),
  ].sort();
  assert.deepEqual(fromTables, fromReg);
  assert.deepEqual(OWNER_HANDLE_METHODS.map((m) => m.name).sort(), ["get", "get_mut", "is_borrowed", "weak"]);
  assert.deepEqual(WEAK_HANDLE_METHODS.map((m) => m.name).sort(), ["eq", "get", "get_mut", "is_borrowed"]);
  assert.equal(OWNER_HANDLE_METHODS.find((m) => m.name === "get")?.ret, "guard");
  assert.equal(WEAK_HANDLE_METHODS.find((m) => m.name === "eq")?.otherArg, true);
  // 登记里出现认不出的返回形态时，生成器抛错而不是静默漏行
  const bad = md.replace("| `handle T` | `get` |", "| `handle T` | `get` |").replace(/(\| `handle T` \| `is_borrowed` \|[^\n]*?\| `)bool(` \|)/, "$1u8$2");
  assert.notEqual(bad, md);
  assert.throws(() => handleMethodEntries(parseBuiltinRegistry(bad)), /不在已知形态里/);
  const he = BUILTIN_ERRORS_ACTIVE.find((e) => e.name === "HandleError");
  assert.ok(he !== undefined && STAGE2_OPENED_ERRORS.has("HandleError"));
  assert.deepEqual([...he.variants], ["Invalid", "Borrowed"]);
});

test("P31-1 T20：BASE_BUILTIN_INDEX 查询覆盖 §5 第 1～24 行全部类型与拍板裁定（#3A/#5A/#6A/#7A/#9A/#10A/#11A/#12A/#14A）", () => {
  // 超特征 Ord: Eq 与浮点 ieee_cmp
  assert.deepEqual(getBuiltinSupertraits("Ord"), ["Eq"]);
  assert.equal(hasBuiltinIeeeCmp("f32"), true);
  assert.equal(hasBuiltinIeeeCmp("f64"), true);
  assert.equal(hasBuiltinIeeeCmp("i64"), false);

  // 有符号/无符号整数与目标别名（isize/usize）
  for (const t of ["i64", "isize", "u64", "usize"]) {
    assert.ok(lookupBuiltinConst(t, "MAX"), `${t}.MAX 应可查`);
    for (const tr of ["Eq", "Ord", "Hash", "Default", "Clone"]) {
      assert.ok(lookupBuiltinTraitImpl(t, tr), `${t} 应实现 ${tr}`);
    }
    assert.ok(lookupBuiltinOperator(t, "+", 2), `${t} 应有二元 +`);
    assert.ok(lookupBuiltinOperator(t, "<<", 2)?.typeParams.includes("S"), `${t} 移位应带 <S: Int>`);
    // #3A：@operator 不进点号方法表
    assert.equal(lookupBuiltinMethod(t, "add"), undefined, `#3A：${t}.add 不应注册为点号方法`);
  }
  // #14A：有符号有一元 -，无符号无一元 -
  assert.ok(lookupBuiltinOperator("i64", "-", 1));
  assert.equal(lookupBuiltinOperator("u64", "-", 1), undefined);
  assert.equal(lookupBuiltinOperator("usize", "-", 1), undefined);

  // 浮点：Default/Clone + 算符，无 Eq/Ord/Hash
  assert.ok(lookupBuiltinTraitImpl("f64", "Default"));
  assert.ok(lookupBuiltinTraitImpl("f64", "Clone"));
  assert.equal(lookupBuiltinTraitImpl("f64", "Eq"), undefined);
  assert.equal(lookupBuiltinTraitImpl("f64", "Ord"), undefined);
  assert.ok(lookupBuiltinOperator("f64", "+", 2));
  assert.ok(lookupBuiltinOperator("f64", "-", 1));

  // bool / char
  assert.ok(lookupBuiltinOperator("bool", "&", 2));
  assert.equal(lookupBuiltinOperator("bool", "+", 2), undefined);
  assert.equal(lookupBuiltinOperator("char", "+", 2), undefined);
  assert.ok(lookupBuiltinTraitImpl("char", "Ord"));

  // 字符串族（#5A 无 index_place；#9A str 无 Clone、literal 有 Clone）
  assert.ok(lookupBuiltinOperator("String", "+", 2));
  assert.equal(lookupBuiltinOperator("String", "-", 2), undefined);
  for (const [host, wantRv, hasClone] of [["String", "selfPlace", true], ["str", "selfIn", false], ["literal", "static", true]] as const) {
    assert.equal(lookupBuiltinOp(host, "index_place"), undefined, `#5A：${host} 无单点下标`);
    const sr = lookupBuiltinOp(host, "slice_range");
    assert.equal(sr?.retView, wantRv);
    assert.equal(sr?.utf8BoundaryFault, "INDEX_OUT_OF_BOUNDS");
    assert.equal(lookupBuiltinMethod(host, "slice_range"), undefined, `#3A：${host}.slice_range 不进点号方法`);
    assert.equal(Boolean(lookupBuiltinTraitImpl(host, "Clone")), hasClone);
    assert.ok(lookupBuiltinTraitImpl(host, "Default"));
  }

  // 切片 []T（#9A 无 Default/Clone；有 index_place + slice_range，无 index_mut_place）
  assert.ok(lookupBuiltinTraitImpl("[]T", "Eq"));
  assert.ok(lookupBuiltinTraitImpl("[]T", "Ord"));
  assert.ok(lookupBuiltinTraitImpl("[]T", "Hash"));
  assert.equal(lookupBuiltinTraitImpl("[]T", "Default"), undefined);
  assert.equal(lookupBuiltinTraitImpl("[]T", "Clone"), undefined);
  assert.equal(lookupBuiltinOp("[]T", "index_place")?.elemMode, "trifurcate");
  assert.equal(lookupBuiltinOp("[]T", "index_mut_place"), undefined);
  assert.equal(lookupBuiltinOp("[]T", "slice_range")?.retView, "selfIn");

  // 定长数组 [N]T、可空 T?、Result T ! E、Range<T>（#10A）
  assert.ok(lookupBuiltinOp("[N]T", "index_mut_place")?.drops === "T");
  assert.ok(lookupBuiltinTraitImpl("T?", "Default"));
  assert.equal(lookupBuiltinTraitImpl("T?", "Ord"), undefined);
  assert.ok(lookupBuiltinTraitImpl("T ! E", "Clone"));
  assert.ok(lookupBuiltinTraitImpl("Range", "Clone"));
  assert.deepEqual(lookupBuiltinMethod("Range", "iterate")?.typeParamBounds["T"], ["Int"]);

  // Vec / SlotBuf / SlotPut（#6A）/ heap T（#7A）；P-33 起 Vec<T: NonView>
  assert.ok(lookupBuiltinTraitImpl("Vec", "Default"));
  assert.deepEqual(lookupBuiltinTraitImpl("Vec", "Clone")?.typeParamBounds["T"], ["NonView", "Clone"]);
  assert.equal(lookupBuiltinTraitImpl("Vec", "Eq"), undefined);
  assert.equal(lookupBuiltinOp("Vec", "index_mut_place")?.drops, "T");
  assert.equal(lookupBuiltinMethod("Vec", "index"), undefined, "#3A：Vec.index 不进点号方法");
  assert.equal(lookupBuiltinOp("SlotBuf", "index_place")?.elemMode, "trifurcate");
  assert.equal(lookupBuiltinOp("SlotBuf", "index_mut_place")?.drops, "T");
  assert.equal(lookupBuiltinOp("SlotBuf", "slice_range"), undefined);
  assert.equal(lookupBuiltinOp("arena str", "slice_range")?.retView, "none");
  assert.equal(lookupBuiltinOp("arena []T", "slice_range")?.retView, "none");
  assert.equal(lookupBuiltinOp("arena(mut) []T", "slice_range")?.retView, "none");
  assert.ok(lookupBuiltinTraitImpl("SlotPut", "Eq"));
  assert.ok(lookupBuiltinTraitImpl("SlotPut", "Hash"));
  assert.ok(lookupBuiltinTraitImpl("SlotPut", "Clone"));
  assert.deepEqual(lookupBuiltinTraitImpl("heap T", "Clone")?.typeParamBounds["T"], ["Clone"]);

  // Ordering / FaultCode / Tier-1 error（#11A）/ AnyError / handle 族（#12A）
  assert.ok(lookupBuiltinTraitImpl("Ordering", "Ord"));
  assert.ok(lookupBuiltinTraitImpl("FaultCode", "Eq"));
  assert.ok(lookupBuiltinTraitImpl("BoundsError", "Clone"));
  assert.equal(lookupBuiltinTraitImpl("BoundsError", "Eq"), undefined);
  assert.equal(lookupBuiltinTraitImpl("AnyError", "Clone"), undefined);
  assert.equal(lookupBuiltinTraitImpl("handle(own) T", "Eq"), undefined);
  assert.ok(lookupBuiltinTraitImpl("handle T", "Eq"));
  assert.ok(lookupBuiltinTraitImpl("handle T", "Default"));
  assert.ok(lookupBuiltinTraitImpl("handle T", "Clone"));
  assert.equal(lookupBuiltinTraitImpl("borrow T", "Eq"), undefined);
});

test("P31-1 T21：BASE_BUILTIN_INDEX 与 BUILTIN_AST_MODULES 整树冻结，写入均抛 TypeError", () => {
  assert.throws(() => { (BASE_BUILTIN_INDEX as unknown as { queryFns: string[] }).queryFns = []; }, TypeError);
  assert.throws(() => { (BASE_BUILTIN_INDEX.methods as Record<string, unknown>)["__bad__"] = []; }, TypeError);
  assert.throws(() => { (BASE_BUILTIN_INDEX.methods["Vec"] as unknown[]).push({}); }, TypeError);
  assert.throws(() => { (BUILTIN_AST_MODULES as Record<string, unknown>)["bad.jni"] = []; }, TypeError);
  assert.throws(() => {
    const firstMod = BUILTIN_AST_MODULES["vec.jni"]![0]!;
    (firstMod.items[0] as { name: string }).name = "Hacked";
  }, TypeError);
});

test("P31-1 T22（2A 隔离）：builtin_index 与 builtins_ast.gen 不导入 node:fs，且隔离目录下 check 不依赖 library/builtin", () => {
  const idxSrc = readFileSync(join(root, "compiler/src/sema/builtin_index.ts"), "utf8");
  const astSrc = readFileSync(join(root, "compiler/src/sema/builtins_ast.gen.ts"), "utf8");
  assert.ok(!idxSrc.includes("node:fs"), "builtin_index.ts 运行时不得依赖 node:fs");
  assert.ok(!astSrc.includes("node:fs"), "builtins_ast.gen.ts 不得依赖 node:fs");
  const tmpDir = mkdtempSync(join(tmpdir(), "jenny-p31-iso-"));
  const origCwd = process.cwd();
  try {
    process.chdir(tmpDir);
    const code = "fn ok(v: Vec<i64>) -> isize { return v.len() }\n";
    const parsed = parseTokens(lex(code, "iso.jn").tokens, "iso.jn");
    assert.deepEqual(parsed.diagnostics, []);
    const diags = checkModule(parsed.file);
    assert.deepEqual(diags, []);
  } finally {
    process.chdir(origCwd);
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("P31-1 T23（第 3 步 E26 三类完整性校验 + 2A AST 篡改检测）：故意写错均被 checkBuiltins 拦下", () => {
  const mkSandbox = (): string => {
    const dir = mkdtempSync(join(tmpdir(), "jenny-p31-e26-"));
    cpSync(join(root, "library/builtin"), join(dir, "library/builtin"), { recursive: true });
    cpSync(join(root, "compiler/src/sema/builtins.gen.ts"), join(dir, "compiler/src/sema/builtins.gen.ts"));
    cpSync(join(root, "compiler/src/sema/builtins_ast.gen.ts"), join(dir, "compiler/src/sema/builtins_ast.gen.ts"));
    cpSync(join(root, "docs/design/specs/reference/17_builtins_registry.md"), join(dir, "docs/design/specs/reference/17_builtins_registry.md"));
    return dir;
  };
  // 1) builtin_op 必填键缺失 + View 互斥
  {
    const dir = mkSandbox();
    try {
      const p = join(dir, "library/builtin/scalars.jni");
      const orig = readFileSync(p, "utf8");
      const bad = orig.replace(
        `@builtin(builtin_op, op = "index_place", elem_mode = "trifurcate", fault = "INDEX_OUT_OF_BOUNDS")`,
        `@builtin(builtin_op, op = "index_place", fault = "INDEX_OUT_OF_BOUNDS")`,
      ).replace(
        `@builtin(builtin_op, op = "slice_range", ret_view = "selfIn", fault = "INDEX_OUT_OF_BOUNDS")`,
        `@builtin(builtin_op, op = "slice_range", ret_view = "selfPlace", fault = "INDEX_OUT_OF_BOUNDS")`,
      );
      writeFileSync(p, bad);
      const r = checkBuiltins(dir);
      assert.ok(r.problems.some((x) => x.includes("缺少必填键 elem_mode")), r.problems.join("\n"));
      assert.ok(r.problems.some((x) => x.includes("不得标 ret_view = \"selfPlace\"")), r.problems.join("\n"));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  // 2) fault 值不在 FaultCode / next/08 §4 表中
  {
    const dir = mkSandbox();
    try {
      const p = join(dir, "library/builtin/vec.jni");
      const bad = readFileSync(p, "utf8").replace(`fault = "INDEX_OUT_OF_BOUNDS"`, `fault = "BOGUS_FAULT"`);
      writeFileSync(p, bad);
      const r = checkBuiltins(dir);
      assert.ok(r.problems.some((x) => x.includes("BOGUS_FAULT")), r.problems.join("\n"));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  // 3) 泛型容器 mut self 方法缺 drops
  {
    const dir = mkSandbox();
    try {
      const p = join(dir, "library/builtin/vec.jni");
      const bad = readFileSync(p, "utf8").replace(`@builtin(method_meta, drops = "T")`, "");
      writeFileSync(p, bad);
      const r = checkBuiltins(dir);
      assert.ok(r.problems.some((x) => x.includes("显式标注析构责任")), r.problems.join("\n"));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  // 4) builtins_ast.gen.ts 篡改检出
  {
    const dir = mkSandbox();
    try {
      const p = join(dir, "compiler/src/sema/builtins_ast.gen.ts");
      writeFileSync(p, readFileSync(p, "utf8") + "\n// tampered\n");
      const r = checkBuiltins(dir);
      assert.ok(r.problems.some((x) => x.includes("builtins_ast.gen.ts")), r.problems.join("\n"));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

test("T24: P-31 #17 — .jni 文档表 1:1 校验、状态与 stage 一致、禁止语义列及撤回文档类键", () => {
  const mkSandbox = (): string => {
    const dir = mkdtempSync(join(tmpdir(), "jenny-p31-r3-"));
    cpSync(join(root, "library/builtin"), join(dir, "library/builtin"), { recursive: true });
    cpSync(join(root, "compiler/src/sema/builtins.gen.ts"), join(dir, "compiler/src/sema/builtins.gen.ts"));
    cpSync(join(root, "compiler/src/sema/builtins_ast.gen.ts"), join(dir, "compiler/src/sema/builtins_ast.gen.ts"));
    cpSync(join(root, "docs/design/specs/reference/17_builtins_registry.md"), join(dir, "docs/design/specs/reference/17_builtins_registry.md"));
    return dir;
  };
  // 1) 缺行：删去 Vec<T>.push 文档表行
  {
    const dir = mkSandbox();
    try {
      const p = join(dir, "library/builtin/vec.jni");
      const bad = readFileSync(p, "utf8").replace(/^\| `Vec<T>\.push` \|.*$/m, "");
      writeFileSync(p, bad);
      const r = checkBuiltins(dir);
      assert.ok(r.problems.some((x) => x.includes("Vec<T>.push") && x.includes("缺少对应行")), r.problems.join("\n"));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  // 2) 多行 / 键写错：在 vec.jni 方法表新增不存在的键
  {
    const dir = mkSandbox();
    try {
      const p = join(dir, "library/builtin/vec.jni");
      const bad = readFileSync(p, "utf8").replace(
        /^(\| `Vec<T>\.push` \|.*)$/m,
        "$1\n| `Vec<T>.ghost_method` | `现行` | 阶段 1 (MVP) | — | `surface/03 §2` |",
      );
      writeFileSync(p, bad);
      const r = checkBuiltins(dir);
      assert.ok(r.problems.some((x) => x.includes("Vec<T>.ghost_method") && x.includes("未对应任何代码块声明")), r.problems.join("\n"));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  // 3) 表格状态列与 @builtin stage 不一致
  {
    const dir = mkSandbox();
    try {
      const p = join(dir, "library/builtin/domains.jni");
      const bad = readFileSync(p, "utf8").replace("| `HandleError` | `现行` |", "| `HandleError` | `vnext` |");
      writeFileSync(p, bad);
      const r = checkBuiltins(dir);
      assert.ok(r.problems.some((x) => x.includes("HandleError") && x.includes("不一致")), r.problems.join("\n"));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  // 4) 文档表出现被删掉的语义列（如 所有权 / 形参 / drops）
  {
    const dir = mkSandbox();
    try {
      const p = join(dir, "library/builtin/vec.jni");
      const bad = readFileSync(p, "utf8").replace(
        "| 类型名 | 状态 | 实施阶段 / 依赖提案 | 编译器内建约束 / 说明 | 定义处 |",
        "| 类型名 | 状态 | 所有权 | 实施阶段 / 依赖提案 | 编译器内建约束 / 说明 | 定义处 |",
      ).replace(
        "| :--- | :---: | :--- | :--- | :--- |",
        "| :--- | :---: | :--- | :--- | :--- | :--- |",
      );
      writeFileSync(p, bad);
      const r = checkBuiltins(dir);
      assert.ok(r.problems.some((x) => x.includes("文档表不得包含语义列") && x.includes("所有权")), r.problems.join("\n"));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  // 5) 撤回的文档类键（spec / since / doc / layout_note）不再被 @builtin Schema 接受
  for (const withdrawnKey of ["spec", "since", "doc", "layout_note"]) {
    const dir = mkSandbox();
    try {
      const p = join(dir, "library/builtin/vec.jni");
      const bad = readFileSync(p, "utf8").replace(
        `@builtin(opaque_struct, ownership = "UniqueMove", drop = "NeedsDrop", layout = "fields")`,
        `@builtin(opaque_struct, ownership = "UniqueMove", drop = "NeedsDrop", layout = "fields", ${withdrawnKey} = "x")`,
      );
      writeFileSync(p, bad);
      const r = checkBuiltins(dir);
      assert.ok(r.problems.some((x) => x.includes(withdrawnKey) && x.includes("未知")), r.problems.join("\n"));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

test("P31-2 T25：Default / Clone 执行表与 BASE_BUILTIN_INDEX.traitImpls 一致性单测（正例全覆盖 jrt 执行 + 反例检查器拒绝）", () => {
  // 1) 枚举 BASE_BUILTIN_INDEX.traitImpls 中所有 Default 与 Clone 宿主，验证集合完整覆盖
  // 从冻结内建声明中自动识别仍处于 stage = "vnext" 门禁内的宿主（如 S2.3-0 的 arena 族），不纳入 MVP jrt 执行测试
  const vnextGatedHosts = new Set<string>();
  for (const s of Object.values(BASE_BUILTIN_INDEX.decls.structs)) {
    const ba = s.attrs?.find((a) => a.name === "builtin");
    const stageArg = ba?.args.find((a) => a.key === "stage")?.text;
    if (stageArg === '"vnext"') {
      vnextGatedHosts.add(s.name);
      const syn = ba?.args.find((a) => a.key === "syntax")?.text;
      if (syn && syn.startsWith('"') && syn.endsWith('"')) vnextGatedHosts.add(syn.slice(1, -1));
    }
  }
  const defaultHosts = Object.entries(BASE_BUILTIN_INDEX.traitImpls)
    .filter(([h, impls]) => !vnextGatedHosts.has(h) && impls.some((ti) => ti.traitName === "Default"))
    .map(([h]) => h)
    .sort();
  const cloneHosts = Object.entries(BASE_BUILTIN_INDEX.traitImpls)
    .filter(([h, impls]) => !vnextGatedHosts.has(h) && h !== "raw T" && h !== "raw(mut) T" && impls.some((ti) => ti.traitName === "Clone"))
    .map(([h]) => h)
    .sort();

  // 每个 Default 宿主的 jrt 执行表达式（断言等于预期默认值）
  const defaultExprs: Record<string, string> = {
    i8: `assert(mk_def<i8>() == 0)`,
    i16: `assert(mk_def<i16>() == 0)`,
    i32: `assert(mk_def<i32>() == 0)`,
    i64: `assert(mk_def<i64>() == 0)`,
    isize: `assert(mk_def<isize>() == 0)`,
    u8: `assert(mk_def<u8>() == 0)`,
    u16: `assert(mk_def<u16>() == 0)`,
    u32: `assert(mk_def<u32>() == 0)`,
    u64: `assert(mk_def<u64>() == 0)`,
    usize: `assert(mk_def<usize>() == 0)`,
    f32: `assert(mk_def<f32>() == 0.0)`,
    f64: `assert(mk_def<f64>() == 0.0)`,
    bool: `assert(mk_def<bool>() == false)`,
    char: `assert(mk_def<char>() == char.MIN)`,
    String: `assert(mk_def<String>().len() == 0)`,
    StringBuf: `val dsb: StringBuf = mk_def<StringBuf>(); assert(dsb.len() == 0 && dsb.is_empty())`,
    str: `assert(mk_def<str>().len() == 0)`,
    literal: `assert(mk_def<literal>().len() == 0)`,
    Vec: `val dv: Vec<i64> = mk_def<Vec<i64>>(); assert(dv.len() == 0)`,
    InlineBuf: `val dib: InlineBuf<i64, 4> = mk_def<InlineBuf<i64, 4>>(); assert(dib.len() == 0 && dib.cap() == 4)`,
    "T?": `assert(mk_def<i64?>() == null)`,
    "[N]T": `val da: [2]i64 = mk_def<[2]i64>(); assert(da[0] == 0 && da[1] == 0)`,
    "handle T": `val dw: handle Node = mk_def<handle Node>(); assert(dw == null)`,
  };
  for (const h of defaultHosts) {
    assert.ok(h in defaultExprs, `Default 一致性单测漏覆盖内建宿主 \`${h}\``);
  }

  // 每个 Clone 宿主的 jrt 执行表达式（含 Vec / heap 深拷贝隔离）
  const cloneExprs: Record<string, string> = {
    i8: `val x_i8: i8 = 5; assert(do_clone<i8>(x_i8) == 5)`,
    i16: `val x_i16: i16 = 5; assert(do_clone<i16>(x_i16) == 5)`,
    i32: `val x_i32: i32 = 5; assert(do_clone<i32>(x_i32) == 5)`,
    i64: `val x_i64: i64 = 5; assert(do_clone<i64>(x_i64) == 5)`,
    isize: `val x_isize: isize = 5; assert(do_clone<isize>(x_isize) == 5)`,
    u8: `val x_u8: u8 = 5; assert(do_clone<u8>(x_u8) == 5)`,
    u16: `val x_u16: u16 = 5; assert(do_clone<u16>(x_u16) == 5)`,
    u32: `val x_u32: u32 = 5; assert(do_clone<u32>(x_u32) == 5)`,
    u64: `val x_u64: u64 = 5; assert(do_clone<u64>(x_u64) == 5)`,
    usize: `val x_usize: usize = 5; assert(do_clone<usize>(x_usize) == 5)`,
    f32: `val x_f32: f32 = 1.5; assert(do_clone<f32>(x_f32) == 1.5)`,
    f64: `val x_f64: f64 = 1.5; assert(do_clone<f64>(x_f64) == 1.5)`,
    bool: `assert(do_clone<bool>(true) == true)`,
    char: `assert(do_clone<char>('a') == 'a')`,
    String: `val x_s: String = String.from_str("hi"); val x_s2: String = do_clone<String>(x_s); assert(x_s == x_s2)`,
    StringBuf: `var x_sb: StringBuf = StringBuf.from_str("hi"); val x_sb2: StringBuf = do_clone<StringBuf>(x_sb); x_sb.push_str("!"); assert(x_sb2.as_str() == "hi")`,
    literal: `val x_l: literal = "lit"; assert(do_clone<literal>(x_l) == "lit")`,
    Vec: `var x_v: Vec<i64> = Vec.new(); x_v.push(7); val x_v2: Vec<i64> = do_clone<Vec<i64>>(x_v); x_v[0] = 99; assert(x_v2[0] == 7)`,
    InlineBuf: `var x_ib: InlineBuf<i64, 4> = InlineBuf.new(); x_ib.push(7); val x_ib2: InlineBuf<i64, 4> = do_clone<InlineBuf<i64, 4>>(x_ib); x_ib[0] = 99; assert(x_ib2[0] == 7)`,
    "T?": `val x_opt: i64? = 42; assert(do_clone<i64?>(x_opt) == 42)`,
    "[N]T": `var x_arr: [2]i64 = [1, 2]; val x_arr2: [2]i64 = do_clone<[2]i64>(x_arr); x_arr[0] = 9; assert(x_arr2[0] == 1)`,
    "T ! E": `val x_res: i64 ! BoundsError = mk_ok(); val x_res2: i64 ! BoundsError = do_clone<i64 ! BoundsError>(x_res); assert(x_res2 is ok(11))`,
    "heap T": `var x_h: heap i64 = new heap 12; val x_h2: heap i64 = do_clone<heap i64>(x_h); *x_h = 88; assert(*x_h2 == 12)`,
    Range: `val x_r: Range<i64> = 1..5; assert(do_clone<Range<i64>>(x_r) == x_r)`,
    RangeInclusive: `val x_ri: RangeInclusive<i64> = 1..=5; assert(do_clone<RangeInclusive<i64>>(x_ri) == x_ri)`,
    SlotPut: `val x_sp: SlotPut<i64> = SlotPut.Full(3); assert(do_clone<SlotPut<i64>>(x_sp) == x_sp)`,
    Ordering: `val x_ord: Ordering = Ordering.Less; assert(do_clone<Ordering>(x_ord) == Ordering.Less)`,
    FaultCode: `val x_fc: FaultCode = FaultCode.DivideByZero; assert(do_clone<FaultCode>(x_fc) == FaultCode.DivideByZero)`,
    BoundsError: `val x_be: BoundsError = BoundsError.OutOfBounds; val x_be2: BoundsError = do_clone<BoundsError>(x_be); assert(x_be2 is BoundsError.OutOfBounds)`,
    CastError: `val x_ce: CastError = CastError.OutOfRange; val x_ce2: CastError = do_clone<CastError>(x_ce); assert(x_ce2 is CastError.OutOfRange)`,
    StrError: `val x_se: StrError = StrError.InvalidUtf8Boundary; val x_se2: StrError = do_clone<StrError>(x_se); assert(x_se2 is StrError.InvalidUtf8Boundary)`,
    HandleError: `val x_he: HandleError = HandleError.Invalid; val x_he2: HandleError = do_clone<HandleError>(x_he); assert(x_he2 is HandleError.Invalid)`,
    ArenaError: `val x_ae: ArenaError = ArenaError.Invalid; val x_ae2: ArenaError = do_clone<ArenaError>(x_ae); assert(x_ae2 is ArenaError.Invalid)`,
    FmtError: `val x_fe: FmtError = FmtError.CapacityExceeded; val x_fe2: FmtError = do_clone<FmtError>(x_fe); assert(x_fe2 is FmtError.CapacityExceeded)`,
    "handle T": `val x_wh: handle Node = null; assert(do_clone<handle Node>(x_wh) == null)`,
    Phantom: `val x_ph: Phantom<i64> = Phantom {}; assert(do_clone<Phantom<i64>>(x_ph) == x_ph)`,
  };
  for (const h of cloneHosts) {
    assert.ok(h in cloneExprs, `Clone 一致性单测漏覆盖内建宿主 \`${h}\``);
  }

  const prog = [
    `struct Node { v: i64 }`,
    `fn mk_ok() -> i64 ! BoundsError { return 11 }`,
    `fn mk_def<T: Default>() -> T { return T.default() }`,
    `fn do_clone<T: Clone>(x: T) -> T { return x.clone() }`,
    `fn check_raw_clone(p: raw i64, q: raw(mut) i64) -> (raw i64, raw(mut) i64) { return (do_clone<raw i64>(p), do_clone<raw(mut) i64>(q)) }`,
    `fn main() -> i64 {`,
    ...defaultHosts.map((h) => `  ${defaultExprs[h]!}`),
    ...cloneHosts.map((h) => `  ${cloneExprs[h]!}`),
    `  return 1`,
    `}`,
  ].join("\n");
  const tmpFile = join(tmpdir(), `jenny-p31-t25-${Date.now()}.jn`);
  try {
    writeFileSync(tmpFile, prog);
    const res = runJennyInProcess(["run", "--fn", "main", tmpFile]);
    assert.equal(res.status, 0, `T25 执行失败：\n${res.stdout}\n${res.stderr}`);
  } finally {
    rmSync(tmpFile, { force: true });
  }

  // 2) 未声明 Default / Clone 的内建类型必须被检查器拒绝（E0515）
  const negCases: { readonly label: string; readonly code: string }[] = [
    { label: "[]i64 Default", code: `fn f<T: Default>() -> T { return T.default() }\nfn main() -> i64 { val _ = f<[]i64>(); return 0 }` },
    { label: "[]i64 Clone", code: `fn f<T: Clone>(x: T) -> T { return x.clone() }\nfn bad(s: []i64) -> i64 { val _ = f<[]i64>(s); return 0 }` },
    { label: "str Clone", code: `fn f<T: Clone>(x: T) -> T { return x.clone() }\nfn bad(s: str) -> i64 { val _ = f<str>(s); return 0 }` },
    { label: "SlotBuf<i64> Default", code: `fn f<T: Default>() -> T { return T.default() }\nfn bad() -> i64 { val _ = f<SlotBuf<i64>>(); return 0 }` },
    { label: "SlotBuf<i64> Clone", code: `fn f<T: Clone>(x: T) -> T { return x.clone() }\nfn bad(s: SlotBuf<i64>) -> i64 { val _ = f<SlotBuf<i64>>(s); return 0 }` },
    { label: "handle(own) Node Default", code: `struct Node { v: i64 }\nfn f<T: Default>() -> T { return T.default() }\nfn bad() -> i64 { val _ = f<handle(own) Node>(); return 0 }` },
    { label: "handle(own) Node Clone", code: `struct Node { v: i64 }\nfn f<T: Clone>(x: T) -> T { return x.clone() }\nfn bad(h: handle(own) Node) -> i64 { val _ = f<handle(own) Node>(h); return 0 }` },
    { label: "borrow Node Clone", code: `struct Node { v: i64 }\nfn f<T: Clone>(x: T) -> T { return x.clone() }\nfn bad(g: borrow Node) -> i64 { val _ = f<borrow Node>(g); return 0 }` },
  ];
  for (const nc of negCases) {
    const f = join(tmpdir(), `jenny-p31-t25-neg-${Date.now()}-${Math.random().toString(36).slice(2)}.jn`);
    try {
      writeFileSync(f, nc.code);
      const r = runJennyInProcess(["check", f]);
      assert.notEqual(r.status, 0, `${nc.label} 应被检查器拒绝`);
      assert.ok((r.stdout + r.stderr).includes("E0515"), `${nc.label} 应报 E0515，实得：${r.stdout}\n${r.stderr}`);
    } finally {
      rmSync(f, { force: true });
    }
  }
});

test("P31-2 T26（2A 常驻守卫）：主路径切换后改名 library/builtin，check 与 run 走 BASE_BUILTIN_INDEX 照常通过", () => {
  const dir = mkdtempSync(join(tmpdir(), "jenny-p31-2a-main-"));
  try {
    cpSync(join(root, "compiler/src"), join(dir, "compiler/src"), { recursive: true });
    cpSync(join(root, "compiler/runtime"), join(dir, "compiler/runtime"), { recursive: true });
    // 不复制 library/builtin，模拟运行时磁盘上完全不存在 library/builtin/
    const sample = join(dir, "main.jn");
    writeFileSync(
      sample,
      [
        `fn mk<T: Default>() -> T { return T.default() }`,
        `fn cmp_eq<T: Ord>(a: T, b: T) -> bool { return a == b && a.eq(b) }`,
        `fn good() -> i64 {`,
        `  var v: Vec<i64> = Vec.default()`,
        `  v.push(mk<i64>() + 7)`,
        `  val v2: Vec<i64> = v.clone()`,
        `  v[0] = 99`,
        `  assert(v2[0] == 7 && cmp_eq<i64>(v2[0], 7))`,
        `  val sp: SlotPut<i64> = SlotPut.Placed(0)`,
        `  assert(sp == SlotPut.Placed(0))`,
        `  return 1`,
        `}`,
      ].join("\n"),
    );
    const rCheck = spawnSync("node", [join(dir, "compiler/src/jenny.ts"), "check", sample], { cwd: dir, encoding: "utf8" });
    assert.equal(rCheck.status, 0, `隔离目录 check 失败：${rCheck.stdout}\n${rCheck.stderr}`);
    const rRun = spawnSync("node", [join(dir, "compiler/src/jenny.ts"), "run", "--fn", "good", sample], { cwd: dir, encoding: "utf8" });
    assert.equal(rRun.status, 0, `隔离目录 run 失败：${rRun.stdout}\n${rRun.stderr}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("P31-2 T27（#19 + D227）：内建 @operator / builtin_op 无名化、按 (host, op, arity) 索引、用户代码省略函数名报 E0105", () => {
  // 1) BASE_BUILTIN_INDEX.operators / builtinOps 中全部条目无名，且一元/二元 `-` 并存
  const sub2 = lookupBuiltinOperator("i64", "-", 2);
  const neg1 = lookupBuiltinOperator("i64", "-", 1);
  assert.ok(sub2 !== undefined && sub2.decl.name === "");
  assert.ok(neg1 !== undefined && neg1.decl.name === "");
  for (const ops of Object.values(BASE_BUILTIN_INDEX.operators)) {
    for (const o of ops) assert.equal(o.decl.name, "", `内建 @operator(${o.op}) 应无函数名`);
  }
  for (const bops of Object.values(BASE_BUILTIN_INDEX.builtinOps)) {
    for (const b of bops) assert.equal(b.decl.name, "", `内建 builtin_op(${b.op}) 应无函数名`);
  }
  for (const ms of Object.values(BASE_BUILTIN_INDEX.methods)) {
    for (const m of ms) assert.notEqual(m.name, "", "普通内建方法表 methods 不得出现空名方法");
  }

  // 2) (1).add(2)、(1).neg()、v.index(0) 均报 E0339；用户写无名 @operator fn 报 E0105
  const checks: { readonly label: string; readonly code: string; readonly expectCode: string }[] = [
    { label: "(1).add(2)", code: `fn f() -> i64 { return (1).add(2) }`, expectCode: "E0339" },
    { label: "(1).neg()", code: `fn f() -> i64 { return (1).neg() }`, expectCode: "E0339" },
    { label: "v.index(0)", code: `fn f(v: Vec<i64>) -> i64 { return v.index(0) }`, expectCode: "E0339" },
    {
      label: "user unnamed @operator fn",
      code: `struct V { x: i64 }\nimpl V { @operator("+") pub fn (self, rhs: V) -> V { return self } }`,
      expectCode: "E0105",
    },
    {
      label: "user unnamed plain fn",
      code: `pub fn (x: i64) -> i64 { return x }`,
      expectCode: "E0105",
    },
  ];
  for (const c of checks) {
    const f = join(tmpdir(), `jenny-p31-t27-${Date.now()}-${Math.random().toString(36).slice(2)}.jn`);
    try {
      writeFileSync(f, c.code);
      const r = runJennyInProcess(["check", f]);
      assert.notEqual(r.status, 0, `${c.label} 应被拒绝`);
      assert.ok((r.stdout + r.stderr).includes(c.expectCode), `${c.label} 应报 ${c.expectCode}，实得：${r.stdout}\n${r.stderr}`);
    } finally {
      rmSync(f, { force: true });
    }
  }
});

test("P32-1 T28（跨子系统集成 + r2_05 segArgs 保留）：type CopyHash = TrivialCopy + Hash + Eq 穿透 predicates / borrow_cfg / decl_check / gen+jrt / effect_inferencer", () => {
  // 1) predicates + borrow_cfg + decl_check + gen + jrt：type CopyHash = TrivialCopy + Hash + Eq
  const src = [
    `type CopyHash = TrivialCopy + Hash + Eq`,
    `fn dup_hash<T: CopyHash>(x: T) -> bool {`,
    `  val y: T = x`,
    `  val z: T = x`,
    `  return y == z && y.hash() == z.hash()`,
    `}`,
    `fn good() -> i64 {`,
    `  assert(dup_hash<i64>(42))`,
    `  return 1`,
    `}`,
  ].join("\n");
  const { tokens } = lex(src, "p32_t28.jn");
  const parsed = coreOf(parseTokens(tokens, "p32_t28.jn").file);
  const idx = buildIndex([parsed]);
  const dupFn = parsed.items.find((it) => it.kind === "FnDecl" && it.name === "dup_hash")!;
  assert.equal(dupFn.kind, "FnDecl");
  const predIx = withTypeParams(baseIndex(idx), dupFn.typeParams);
  assert.equal(
    trivialCopyType(predIx, { kind: "TypeName", path: ["T"], segArgs: [[]], span: dupFn.span }),
    "yes",
    "predicates 必须识别经约束别名展开后的 TrivialCopy",
  );

  // 端到端 check（含 borrow_cfg / ownership_checker）与 jrt run
  const tmpFile = join(tmpdir(), `jenny-p32-t28-${Date.now()}.jn`);
  try {
    writeFileSync(tmpFile, src);
    const rCheck = runJennyInProcess(["check", tmpFile]);
    assert.equal(rCheck.status, 0, `T28 check 失败：${rCheck.stdout}\n${rCheck.stderr}`);
    const rRun = runJennyInProcess(["run", "--fn", "good", tmpFile]);
    assert.equal(rRun.status, 0, `T28 run 失败：${rRun.stdout}\n${rRun.stderr}`);
  } finally {
    rmSync(tmpFile, { force: true });
  }

  // 2) effect_inferencer：经约束别名传入的 trait 方法与类型集候选均能正确传播 IO 效果
  const dir = mkdtempSync(join(tmpdir(), "jenny-p32-t28-eff-"));
  try {
    writeFileSync(join(dir, "Tapestry.toml"), `[package]\nname = "eff_p32"\nallow_effects = []\n`);
    const entry = join(dir, "main.jn");
    writeFileSync(
      entry,
      [
        `import std.io`,
        `pub trait Worker { fn work(self) -> i64 }`,
        `pub type WorkEq = Worker + Eq`,
        `pub struct IoW { v: i64 }`,
        `impl Worker for IoW {`,
        `  pub fn work(self) -> i64 { io.println("hi"); return self.v }`,
        `}`,
        `pub fn run_work<T: WorkEq>(w: T) -> i64 { return w.work() }`,
        `pub fn entry_io(w: IoW) -> i64 { return run_work(w) }`,
      ].join("\n"),
    );
    const pkg = loadPackage(entry);
    const rep = inferEffects(pkg, NO_SIGMA);
    const byName = new Map<string, Set<string>>();
    for (const [fn, set] of rep.sets) byName.set(fn.name, set);
    assert.deepEqual([...(byName.get("entry_io") ?? [])], ["IO"], "effect_inferencer 应经约束别名传播 IO 效果");
    assert.ok(rep.diags.some((d) => d.code === "E0204_EFFECT_GRANT_VIOLATION"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }

  // 3) r2_05 segArgs 保留断言（核对第 5 条）：展开泛型 trait 约束别名时不丢 segArgs
  const segSrc = [
    `trait Tag<U> { fn tag(self) -> U }`,
    `type TaggedEq = Tag<i64> + Eq`,
    `fn use_tag<T: TaggedEq>(x: T) -> i64 { return 0 }`,
  ].join("\n");
  const segCore = coreOf(parseTokens(lex(segSrc, "p32_seg.jn").tokens, "p32_seg.jn").file);
  const segCtx = buildBoundAliasContextFromFiles([segCore]);
  const useFn = segCore.items.find((it) => it.kind === "FnDecl" && it.name === "use_tag")!;
  assert.equal(useFn.kind, "FnDecl");
  const exp = expandTypeParamConstraints(useFn.typeParams[0]!, segCtx);
  const tagBound = exp.traits.find((tr) => tr.node.path[tr.node.path.length - 1] === "Tag");
  assert.ok(tagBound !== undefined, "展开结果应包含 Tag");
  const tagArgs = tagBound.node.segArgs[tagBound.node.path.length - 1] ?? [];
  assert.equal(tagArgs.length, 1, "展开泛型 trait 约束别名不得丢弃 segArgs");
  assert.equal(tagArgs[0]?.kind, "TypeName");
  assert.equal((tagArgs[0] as { path: readonly string[] }).path[0], "i64");
});

// ============================================================================
// T29：P-32 9A 诊断来源别名消息锁定（E0515 调用处缺项 + E0339 定义处缺方法/运算符）
// ============================================================================
test("P32-1 T29（9A 来源别名消息锁定）：E0515 与 E0339 诊断消息必须同时给出缺项与来源约束别名", () => {
  const checkDiags = (src: string, file: string) => {
    const { tokens, diagnostics: lexD } = lex(src, file);
    assert.deepEqual(lexD, []);
    const { file: sf, diagnostics: parseD } = parseTokens(tokens, file);
    assert.deepEqual(parseD, []);
    return checkModule(sf);
  };
  // 1) 调用处缺项 E0515（r9_01 写法）
  const src1 = [
    `type Key = Eq + Hash`,
    `struct OnlyEq { x: i64 }`,
    `impl Eq for OnlyEq { fn eq(self, other: OnlyEq) -> bool { return self.x == other.x } }`,
    `fn put<T: Key>(a: T, b: T) -> bool { return a == b && a.hash() == b.hash() }`,
    `fn bad(a: OnlyEq, b: OnlyEq) -> bool { return put(a, b) }`,
  ].join("\n");
  const d1 = checkDiags(src1, "p32_9a_e0515.jn").filter((d) => d.code === "E0515_TRAIT_BOUND_UNSATISFIED");
  assert.ok(d1.length >= 1, "应报 E0515_TRAIT_BOUND_UNSATISFIED");
  assert.ok(
    d1.some((d) => d.message.includes("Hash") && d.message.includes("来自约束别名") && d.message.includes("Key = Eq + Hash")),
    `E0515 消息应同时含缺项 Hash 与来源约束别名 Key = Eq + Hash，实际：${d1.map((d) => d.message).join(" | ")}`,
  );

  // 2) 定义处缺方法/运算符 E0339（r9_02 写法）
  const src2 = [
    `type EH = Eq + Hash`,
    `fn cmp<T: EH>(a: T, b: T) -> bool { return a < b }`,
  ].join("\n");
  const d2 = checkDiags(src2, "p32_9a_e0339.jn").filter((d) => d.code === "E0339_UNKNOWN_MEMBER_OR_METHOD");
  assert.ok(d2.length >= 1, "应报 E0339_UNKNOWN_MEMBER_OR_METHOD");
  assert.ok(
    d2.some((d) => d.message.includes("Ord") && d.message.includes("来自约束别名") && d.message.includes("EH = Eq + Hash")),
    `E0339 消息应同时含缺失约束 Ord 与来源约束别名 EH = Eq + Hash，实际：${d2.map((d) => d.message).join(" | ")}`,
  );
});

// ============================================================================
// T30：S2.3-1d 单一真值源防漂移锁定（FaultCode 变体数 / ArenaError 变体清单由 builtins.gen.ts 驱动）
// ============================================================================
test("S2.3-1d T30：FaultCode 变体布局与 gen.ts 内建错误表全部由 builtins.gen.ts 驱动，ArenaError.Borrowed 端到端可用", () => {
  // 1) FaultCode 变体清单与 ArenaError 变体清单均由 builtins.gen.ts 导出（2026-12-15 P06-2 新增 FormatErrorInMemory，共 19 项）
  assert.equal(FAULT_CODE_VARIANTS.length, 19);
  assert.ok(FAULT_CODE_VARIANTS.includes("BadLength"));
  assert.ok(FAULT_CODE_VARIANTS.includes("ArenaStaleAccess"));
  assert.ok(FAULT_CODE_VARIANTS.includes("GcCycleLeakDetected"));
  assert.ok(FAULT_CODE_VARIANTS.includes("ExclusiveViolation"));
  assert.ok(FAULT_CODE_VARIANTS.includes("FfiBoundaryFault"));
  assert.ok(FAULT_CODE_VARIANTS.includes("FormatErrorInMemory"));
  const ae = BUILTIN_ERRORS_ALL.find((e) => e.name === "ArenaError");
  assert.ok(ae !== undefined);
  assert.deepEqual([...ae.variants], ["Invalid", "Borrowed"]);
  const aeActive = BUILTIN_ERRORS_ACTIVE.find((e) => e.name === "ArenaError");
  assert.ok(aeActive !== undefined);
  assert.deepEqual([...aeActive.variants], ["Invalid", "Borrowed"]);

  // 2) type_id.ts 与 gen.ts 源码不再手写变体数或 ArenaError 变体字面量清单
  const typeIdSrc = readFileSync(join(root, "compiler/src/sema/type_id.ts"), "utf8");
  assert.ok(typeIdSrc.includes("FAULT_CODE_VARIANTS.length"), "type_id.ts 应从 FAULT_CODE_VARIANTS.length 推导 FaultCode 判别式");
  const genSrc = readFileSync(join(root, "compiler/src/backend/js/gen.ts"), "utf8");
  assert.ok(genSrc.includes("BUILTIN_ERRORS_ALL"), "gen.ts 应从 BUILTIN_ERRORS_ALL 循环生成内建错误枚举");

  // 3) ArenaError.Borrowed 端到端静态检查 + JS 生成（含 Borrowed 变体）+ jrt 运行（完整合成方法见下方 T31）
  const src = `
fn check_arena_err() -> i64 {
  val e1: ArenaError = ArenaError.Invalid
  val e2: ArenaError = ArenaError.Borrowed
  val ok1: bool = e1 is ArenaError.Invalid
  val ok2: bool = e2 is ArenaError.Borrowed
  val ok3: bool = !(e1 is ArenaError.Borrowed)
  if ok1 && ok2 && ok3 { return 1 }
  return 0
}
`;
  assert.deepEqual(checkCodes(src), []);
  const { inputs, parseErrors } = parseSource(src, "t30_arena_err.jn");
  assert.deepEqual(parseErrors, []);
  const gen = generateJs(inputs);
  assert.deepEqual(gen.unsupported, []);
  assert.ok(gen.code.includes('"ArenaError"') && gen.code.includes('"Borrowed"'), "gen.ts 应为 ArenaError.Borrowed 生成代码");
  assert.equal(runCode(src, "check_arena_err"), 1n);
});

// ============================================================================
// T31：S2.3-2 ArenaError 运行期合成方法（error_code / variant_name / message / declared_message / format / to_any_error）
// ============================================================================
test("S2.3-2 T31：ArenaError.Invalid 与 ArenaError.Borrowed 的合成方法与 to_any_error 端到端实测", () => {
  const src = `
fn check_arena_err_methods() -> i64 {
  val e1: ArenaError = ArenaError.Invalid
  val e2: ArenaError = ArenaError.Borrowed
  val c1: i64 = e1.error_code()
  val c2: i64 = e2.error_code()
  if c1 == 0 || c2 == 0 || c1 == c2 { return -1 }
  val v1: str = e1.variant_name()
  val v2: str = e2.variant_name()
  if v1 != "Invalid" || v2 != "Borrowed" { return -2 }
  val m1: String = e1.message()
  val m2: String = e2.message()
  if m1.len() == 0 || m2.len() == 0 { return -3 }
  val d1: String = e1.declared_message()
  val d2: String = e2.declared_message()
  if d1.len() == 0 || d2.len() == 0 { return -4 }
  val f1: String = e1.format()
  val f2: String = e2.format()
  if f1.len() == 0 || f2.len() == 0 { return -5 }
  val a1: AnyError = e1.to_any_error()
  val a2: AnyError = e2.to_any_error()
  if a1.error_code() != c1 || a2.error_code() != c2 { return -6 }
  if a1.message().len() == 0 || a2.format().len() == 0 { return -7 }
  return 1
}
`;
  assert.deepEqual(checkCodes(src), []);
  assert.equal(runCode(src, "check_arena_err_methods"), 1n);
});

// ============================================================================
// T32：Builtin-Prep-2 FC-1（@builtin(builtin_fn, ret_view = "static") 仅限 builtin_fn，非法值/method_meta 失败关闭）
// ============================================================================
test("Builtin-Prep-2 T32（FC-1）：ret_view = \"static\" 仅放开 builtin_fn，method_meta 与未知值解析失败关闭", () => {
  const parseBuiltin = (code: string, name: string) => {
    const { tokens, diagnostics: lexD } = lex(code, name);
    assert.deepEqual(lexD, []);
    const { diagnostics: parseD } = parseTokens(tokens, name, { allowBuiltinAttr: true });
    return parseD;
  };
  // 1) builtin_fn + ret_view = "static" 合法
  assert.deepEqual(
    parseBuiltin(`@builtin(builtin_fn, ret_view = "static")\npub fn demo_static(self) -> []u8\n`, "t32_ok.jni"),
    [],
    'builtin_fn 允许 ret_view = "static"',
  );

  // 2) method_meta + ret_view = "static" 必须被 rd_parser 拒绝（核对补充 #6）
  const badMeta = parseBuiltin(`@builtin(method_meta, ret_view = "static")\npub fn demo_meta(self) -> []u8\n`, "t32_bad_meta.jni");
  assert.ok(badMeta.some((d) => d.code === "E0112_UNKNOWN_ATTRIBUTE"), 'method_meta 不得接受 ret_view = "static"');

  // 3) 未知 ret_view 枚举值必须被 rd_parser 拒绝
  const badVal = parseBuiltin(`@builtin(builtin_fn, ret_view = "bogus")\npub fn demo_bogus(self) -> []u8\n`, "t32_bad_val.jni");
  assert.ok(badVal.some((d) => d.code === "E0112_UNKNOWN_ATTRIBUTE"), "未知 ret_view 值须被拒绝");

  // 4) BASE_BUILTIN_INDEX 中 literal.as_bytes / literal.trim 精确注册为 retView = "static"，String/str 对应 selfPlace/selfIn
  assert.equal(lookupBuiltinMethod("literal", "as_bytes")?.retView, "static");
  assert.equal(lookupBuiltinMethod("literal", "trim")?.retView, "static");
  assert.equal(lookupBuiltinMethod("str", "as_bytes")?.retView, "selfIn");
  assert.equal(lookupBuiltinMethod("String", "as_bytes")?.retView, "selfPlace");
});

// ============================================================================
// T33：Std-Found-2b（P-42 v1.1）target_alias 元组映射（FC-1）、BASE_BUILTIN_INDEX 76+18 方法与异构边界（FC-2）
// ============================================================================
test("Std-Found-2b T33（P-42 v1.1）：target_alias 元组对称映射（FC-1）与 76+18 硬件算术方法索引（FC-2）", () => {
  // 1) FC-1：32/64 位元组返回对称映射 + 移位参数保持 u32
  assert.equal(mapTargetAliasType("(u64, u64)", "(u64, u64)", "usize", BUILTIN_TARGET_ALIASES, true, 64), "(usize, usize)");
  assert.equal(mapTargetAliasType("(u32, u32)", "(u64, u64)", "usize", BUILTIN_TARGET_ALIASES, true, 32), "(usize, usize)");
  assert.equal(mapTargetAliasType("(u64, bool)", "(u64, bool)", "usize", BUILTIN_TARGET_ALIASES, true, 64), "(usize, bool)");
  assert.equal(mapTargetAliasType("(u32, bool)", "(u64, bool)", "usize", BUILTIN_TARGET_ALIASES, true, 32), "(usize, bool)");
  assert.equal(mapTargetAliasType("(i64, bool)", "(i64, bool)", "isize", BUILTIN_TARGET_ALIASES, true, 64), "(isize, bool)");
  assert.equal(mapTargetAliasType("(i32, bool)", "(i64, bool)", "isize", BUILTIN_TARGET_ALIASES, true, 32), "(isize, bool)");
  assert.equal(mapTargetAliasType("u32", "u32", "usize", BUILTIN_TARGET_ALIASES, false, 32), "u32");
  assert.equal(mapTargetAliasType("(i32, u32)?", "(i64, u32)?", "isize", BUILTIN_TARGET_ALIASES, true, 32), "(isize, u32)?");
  // FC-1 失败关闭：元组元数/形状不一致必须抛错
  assert.throws(
    () => mapTargetAliasType("(u32, u32, u32)", "(u64, u64)", "usize", BUILTIN_TARGET_ALIASES, true, 32),
    /元组形态与 64 位锚定失配/,
  );
  assert.throws(
    () => mapTargetAliasType("u32", "(u64, bool)", "usize", BUILTIN_TARGET_ALIASES, true, 32),
    /元组形态与 64 位锚定失配/,
  );

  // 2) 4 组方法精确注册在 BASE_BUILTIN_INDEX 且无越界注册
  for (const ft of ["f32", "f64"]) {
    assert.ok(lookupBuiltinMethod(ft, "mul_add") !== undefined, `${ft}.mul_add 缺失`);
    assert.ok(lookupBuiltinMethod(ft, "round_ties_even") !== undefined, `${ft}.round_ties_even 缺失`);
  }
  const unsignedAll = ["u8", "u16", "u32", "u64", "usize"] as const;
  const signedAll = ["i8", "i16", "i32", "i64", "isize"] as const;
  for (const ut of unsignedAll) {
    for (const m of ["widening_mul", "carrying_add", "borrowing_sub", "reverse_bits", "overflowing_add", "overflowing_sub", "overflowing_mul", "overflowing_neg", "overflowing_shl", "overflowing_shr"]) {
      const info = lookupBuiltinMethod(ut, m);
      assert.ok(info !== undefined, `${ut}.${m} 缺失`);
      if (m !== "reverse_bits") {
        const retTy = info.decl.ret?.type;
        assert.equal(retTy?.kind, "TypeTuple", `${ut}.${m} 返回类型应为 TypeTuple`);
        assert.equal(retTy.items.length, 2);
        const f0 = retTy.items[0]!;
        assert.equal(f0.kind, "TypeName");
        assert.equal(f0.path[0], ut, `${ut}.${m} 返回元组首分量应精确回写为 ${ut}（FC-2）`);
        const f1 = retTy.items[1]!;
        assert.equal(f1.kind, "TypeName");
        assert.equal(f1.path[0], m === "widening_mul" ? ut : "bool");
      }
    }
    assert.equal(lookupBuiltinMethod(ut, "overflowing_abs"), undefined, `${ut} 不得有 overflowing_abs`);
  }
  for (const st of signedAll) {
    for (const m of ["reverse_bits", "overflowing_add", "overflowing_sub", "overflowing_mul", "overflowing_neg", "overflowing_abs", "overflowing_shl", "overflowing_shr"]) {
      const info = lookupBuiltinMethod(st, m);
      assert.ok(info !== undefined, `${st}.${m} 缺失`);
      if (m !== "reverse_bits") {
        const retTy = info.decl.ret?.type;
        assert.equal(retTy?.kind, "TypeTuple", `${st}.${m} 返回类型应为 TypeTuple`);
        assert.equal(retTy.items.length, 2);
        const f0 = retTy.items[0]!;
        assert.equal(f0.kind, "TypeName");
        assert.equal(f0.path[0], st, `${st}.${m} 返回元组首分量应精确回写为 ${st}（FC-2）`);
        const f1 = retTy.items[1]!;
        assert.equal(f1.kind, "TypeName");
        assert.equal(f1.path[0], "bool");
      }
    }
    for (const forbidden of ["widening_mul", "carrying_add", "borrowing_sub"]) {
      assert.equal(lookupBuiltinMethod(st, forbidden), undefined, `有符号 ${st} 不得有 ${forbidden}`);
    }
  }
});

test("S3-Spin-3：标量原语 const 资格索引（isConst）与非 const 数学/文本方法隔离", () => {
  for (const t of ["i8", "i16", "i32", "i64", "isize", "u8", "u16", "u32", "u64", "usize"]) {
    assert.equal(lookupBuiltinMethod(t, "wrapping_add")?.isConst, true, `${t}.wrapping_add 应为 const`);
    assert.equal(lookupBuiltinMethod(t, "leading_zeros")?.isConst, true, `${t}.leading_zeros 应为 const`);
    if (t === "i16" || t === "i32" || t === "i64" || t === "u16" || t === "u32" || t === "u64") {
      assert.equal(lookupBuiltinMethod(t, "to_le_bytes")?.isConst, true, `${t}.to_le_bytes 应为 const`);
      assert.equal(lookupBuiltinMethod(t, "from_le_bytes")?.isConst, true, `${t}.from_le_bytes 应为 const`);
    }
    assert.equal(lookupBuiltinMethod(t, "to_string")?.isConst, false, `${t}.to_string 不得为 const`);
  }
  for (const ft of ["f32", "f64"]) {
    for (const m of ["is_nan", "abs", "copysign", "floor", "ceil", "trunc", "round", "round_ties_even", "sqrt", "mul_add", "to_bits", "from_bits", "total_cmp"]) {
      assert.equal(lookupBuiltinMethod(ft, m)?.isConst, true, `${ft}.${m} 应为 const`);
    }
    for (const m of ["sin", "cos", "tan", "exp", "ln", "powf", "to_string"]) {
      assert.equal(lookupBuiltinMethod(ft, m)?.isConst, false, `${ft}.${m} 不得为 const`);
    }
  }
  assert.equal(lookupBuiltinMethod("char", "from_u32")?.isConst, true);
  assert.equal(lookupBuiltinMethod("char", "len_utf8")?.isConst, true);
  assert.equal(lookupBuiltinMethod("char", "to_string")?.isConst, false);
  assert.equal(lookupBuiltinMethod("[N]T", "as_slice")?.isConst, true);
  assert.equal(lookupBuiltinMethod("[N]T", "swap")?.isConst, true);
  assert.equal(lookupBuiltinMethod("mut []T", "split_at_mut")?.isConst, true);
  assert.equal(lookupBuiltinMethod("String", "len")?.isConst, false);
  assert.equal(lookupBuiltinMethod("str", "len")?.isConst, false);
});

console.log(`\n${passed} passed (builtins)`);
