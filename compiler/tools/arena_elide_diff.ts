// ============================================================================
// tools/arena_elide_diff —— Arena 后端检查消除“开消除 vs 关消除”差分对抗测试（E41）
//
// 依据：next/04 §4.3、§4.5、§9.2；P-35 R2、Q3、§7 第 2.2 步；
//      设计卡 docs/plan/archive/s2_3_2_arena_jrt_design.md §11（含步骤 0 补充 #1～#4）。
//
// 覆盖：
//   A) 5 类核心对抗家族 × 4 种形态（原形 / 类型别名 / 括号透明 / 跨模块依赖包）：
//      cx01（只读方法内重建宿主）、cx03（别名写冲突，含 p==q 与 p!=q 对照及 @safe）、
//      T12b（ro.check(cb) 回调写同对象 vs 不同对象）、T1（D244 泛型 replace<T>）、
//      T3（fn[mut a] 闭包重绑 + 直接局部重绑 + drop a）。
//   B) 步骤 0 补充 #1 用户 fn drop 钩子对抗组（结构体仅含 arena(mut) 字段，无 BumpArena）：
//      内层块出口、显式 drop、同块 LIFO 出口、语句末临时值、赋值覆写旧值、第 ① 类 kill。
//   C) 直线段正例消除率验证 + 步骤 0 补充 #3 局部借用绑定逃逸对照 + Q1 B1-A 调用方借用交互。
//   D) 第 1 单全部可执行 Arena 正例（spec_corpus Arena 正例全集 + b01–b04 / P1–P11 / exit_matrix）。
//   E) 3 个显式故障注入变异（E-M1 / E-M2 / E-M3）自验必红 + CLI 开关端到端验证。
//
// 运行：
//   node tools/arena_elide_diff.ts
//   node tools/arena_elide_diff.ts --verbose
//   node tools/arena_elide_diff.ts --mutant=ignore_alias_write|ignore_unknown_call|ignore_mut_arg_and_rebind
// ============================================================================

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  Fault,
  Runtime,
  StepLimit,
  TestFail,
  TypeConfusion,
  Unrunnable,
  Violation,
  type Value,
} from "../runtime/jrt.ts";
import { createArenaElidePolicy, type ArenaElideMutantKind } from "../src/backend/js/arena_elide.ts";
import type { ArenaEmitterStats } from "../src/backend/js/arena_emit.ts";
import type { GenInput, GenOptions } from "../src/backend/js/gen.ts";
import { collectDecls, dependencyInputs, driveRet, load, parseSource, type Loaded } from "../src/backend/js/run.ts";
import { checkFile, loadFile, siblingPath } from "../src/check_file.ts";
import type { LoadedPackage } from "../src/module/package.ts";

const here = dirname(fileURLToPath(import.meta.url));
const compilerDir = join(here, "..");
const corpusDir = join(compilerDir, "tests", "spec_corpus");

// ---------------------------------------------------------------------------
// 1. 无损运行快照与差分对比
// ---------------------------------------------------------------------------

interface DiffSnapshot {
  readonly outcomeKind:
    | "ok"
    | "err"
    | "fault"
    | "violation"
    | "leak"
    | "test_fail"
    | "timeout"
    | "illtyped"
    | "unrunnable";
  readonly returnValue: string;
  readonly errorVariant: string;
  readonly faultCode: string;
  readonly violationKind: string;
  readonly minorCount: number;
}

function canonVal(rt: Runtime, v: Value, depth = 0): string {
  if (depth > 8) return "<deep>";
  if (v === null) return "null";
  if (v === undefined) return "void";
  if (typeof v === "boolean" || typeof v === "string" || typeof v === "number") return JSON.stringify(v);
  if (typeof v === "bigint") return `${v}n`;
  if (typeof v === "object" && "k" in v) {
    switch (v.k) {
      case "int":
        return `${v.v}:${v.w ?? "int"}`;
      case "res":
        return v.ok ? `ok(${canonVal(rt, v.v, depth + 1)})` : `err(${canonVal(rt, v.v, depth + 1)})`;
      case "enum":
        return `${v.t}.${v.v}(${v.p.map((x) => canonVal(rt, x, depth + 1)).join(",")})`;
      case "rec": {
        const keys = Object.keys(v.f).sort();
        return `${v.t}{${keys.map((k) => `${k}:${canonVal(rt, v.f[k], depth + 1)}`).join(",")}}`;
      }
      case "str":
        return `str(${JSON.stringify(v.sb.text)})`;
      case "vec":
        return `vec[${v.buf.cells.map((c) => canonVal(rt, c.value, depth + 1)).join(",")}]`;
      default:
        return `<${v.k}>`;
    }
  }
  return String(v);
}

function extractErrorVariant(v: Value): string {
  if (v !== null && typeof v === "object" && "k" in v && v.k === "enum") {
    return `${v.t}.${v.v}`;
  }
  return String(v);
}

function runSnapshot(ld: Loaded, fn: () => Value): DiffSnapshot {
  const rt = ld.rt;
  const mark = rt.mark();
  const minorBefore = rt.minorEvents.length;
  try {
    const r = fn();
    const minorCount = rt.minorEvents.length - minorBefore;
    if (r !== null && typeof r === "object" && "k" in r && r.k === "res" && !r.ok) {
      const errorVariant = extractErrorVariant(r.v);
      rt.discard(r, "<diff>");
      const leaks = rt.leaks(mark);
      if (leaks.length > 0) {
        return {
          outcomeKind: "leak",
          returnValue: leaks.map((l) => l.message).join("; "),
          errorVariant,
          faultCode: "",
          violationKind: "",
          minorCount,
        };
      }
      return { outcomeKind: "err", returnValue: "", errorVariant, faultCode: "", violationKind: "", minorCount };
    }
    const payload =
      r !== null && typeof r === "object" && "k" in r && r.k === "res" && r.ok ? r.v : r;
    const returnValue = canonVal(rt, payload);
    rt.discard(r, "<diff>");
    const leaks = rt.leaks(mark);
    if (leaks.length > 0) {
      return {
        outcomeKind: "leak",
        returnValue: leaks.map((l) => l.message).join("; "),
        errorVariant: "",
        faultCode: "",
        violationKind: "",
        minorCount,
      };
    }
    return { outcomeKind: "ok", returnValue, errorVariant: "", faultCode: "", violationKind: "", minorCount };
  } catch (e) {
    const minorCount = rt.minorEvents.length - minorBefore;
    if (e instanceof Violation) {
      return { outcomeKind: "violation", returnValue: "", errorVariant: "", faultCode: "", violationKind: e.kind, minorCount };
    }
    if (e instanceof Fault) {
      return { outcomeKind: "fault", returnValue: "", errorVariant: "", faultCode: e.fault, violationKind: "", minorCount };
    }
    if (e instanceof TestFail) {
      return { outcomeKind: "test_fail", returnValue: e.message, errorVariant: "", faultCode: "", violationKind: "", minorCount };
    }
    if (e instanceof StepLimit) {
      return { outcomeKind: "timeout", returnValue: "", errorVariant: "", faultCode: "", violationKind: "", minorCount };
    }
    if (e instanceof TypeConfusion) {
      return { outcomeKind: "illtyped", returnValue: e.message, errorVariant: "", faultCode: "", violationKind: "", minorCount };
    }
    if (e instanceof Unrunnable || (e instanceof Error && e.constructor.name === "Unrunnable")) {
      return { outcomeKind: "unrunnable", returnValue: (e as Error).message, errorVariant: "", faultCode: "", violationKind: "", minorCount };
    }
    throw e;
  }
}

function sameSnapshot(a: DiffSnapshot, b: DiffSnapshot): boolean {
  return (
    a.outcomeKind === b.outcomeKind &&
    a.returnValue === b.returnValue &&
    a.errorVariant === b.errorVariant &&
    a.faultCode === b.faultCode &&
    a.violationKind === b.violationKind &&
    a.minorCount === b.minorCount
  );
}

function fmtSnap(s: DiffSnapshot): string {
  switch (s.outcomeKind) {
    case "ok":
      return `ok(${s.returnValue})${s.minorCount > 0 ? ` minor=${s.minorCount}` : ""}`;
    case "err":
      return `err(${s.errorVariant})`;
    case "fault":
      return `fault(${s.faultCode})`;
    case "violation":
      return `violation(${s.violationKind})`;
    default:
      return `${s.outcomeKind}(${s.returnValue})`;
  }
}

interface DiffCaseSpec {
  readonly id: string;
  readonly group: "A" | "B" | "C" | "D";
  readonly source: string;
  readonly entry: string;
  /** 可选期望快照断言（只在 OFF 侧断言基准行为正确，防止测试写错空跑） */
  readonly expectOff?: Partial<DiffSnapshot>;
  /** 可选：断言 ON 侧（非变异）必须有非零消除计数 */
  readonly expectElideDomain?: boolean;
  readonly expectElideBorrow?: boolean;
  /** 可选：断言 ON 侧（非变异）必须 0 处消除（用于补充 #3 逃逸对照） */
  readonly expectNoBorrowElide?: boolean;
}

interface DiffOutcome {
  readonly id: string;
  readonly off: DiffSnapshot;
  readonly on: DiffSnapshot;
  readonly matched: boolean;
  readonly onStats: ArenaEmitterStats;
  readonly offStats: ArenaEmitterStats;
}

function runSourceDiff(
  id: string,
  inputs: readonly GenInput[],
  pkg: LoadedPackage | null,
  entry: string,
  onGenOpts: GenOptions,
): DiffOutcome {
  // 严格在默认 arenaBorrowCap 下运行（步骤 0 补充 #4）
  const offLd = load(inputs, 1_000_000, pkg, {}, { elideArenaChecks: false });
  assert.deepEqual(offLd.unsupported, [], `${id} (OFF) 不应有未支持构造：${offLd.unsupported.join(", ")}`);
  const onLd = load(inputs, 1_000_000, pkg, {}, onGenOpts);
  assert.deepEqual(onLd.unsupported, [], `${id} (ON) 不应有未支持构造：${onLd.unsupported.join(", ")}`);
  const offFn = offLd.fns[entry];
  const onFn = onLd.fns[entry];
  assert.ok(offFn !== undefined, `${id} 找不到入口函数 ${entry}`);
  assert.ok(onFn !== undefined, `${id} (ON) 找不到入口函数 ${entry}`);
  const off = runSnapshot(offLd, () => offFn());
  const on = runSnapshot(onLd, () => onFn());
  return {
    id,
    off,
    on,
    matched: sameSnapshot(off, on),
    onStats: onLd.arenaStats,
    offStats: offLd.arenaStats,
  };
}

function compileInline(id: string, source: string): readonly GenInput[] {
  const p = parseSource(source, `${id}.jn`);
  assert.deepEqual(p.parseErrors, [], `${id} 解析失败：${p.parseErrors.join("; ")}`);
  return p.inputs;
}

// ---------------------------------------------------------------------------
// 2. Group A：5 类核心对抗家族 × 4 种形态（原形 / 别名 / 括号 / 跨模块）
// ---------------------------------------------------------------------------

const GROUP_A_INLINE: readonly DiffCaseSpec[] = [
  // ---- cx01：只读方法 / 回调内重建宿主（原形 / 别名 / 括号）----
  {
    id: "cx01_base_ro_method_kill",
    group: "A",
    entry: "run",
    expectOff: { outcomeKind: "fault", faultCode: "ARENA_STALE_ACCESS" },
    source: `
struct Node { kind: i64 }
struct Doc { arena: BumpArena, root: arena(mut) Node }
struct Reader { tag: i64 }
impl Reader {
  fn trigger(self, cb: fn() -> void) -> i64 {
    cb()
    return self.tag
  }
}
@safe("cx01 原形：只读方法内经回调重建宿主")
fn run() -> i64 {
  val a: BumpArena = BumpArena.new(64)
  val p: arena(mut) Node = new arena(a) Node { kind: 11 }
  var d = Doc { arena: own a, root: p }
  val ro = Reader { tag: 1 }
  val cb = fn[mut d]() -> void { d.arena = BumpArena.new(64) }
  val pre: i64 = p.kind
  val _k: i64 = ro.trigger(cb)
  return pre + p.kind
}
`,
  },
  {
    id: "cx01_alias_ro_method_kill",
    group: "A",
    entry: "run",
    expectOff: { outcomeKind: "fault", faultCode: "ARENA_STALE_ACCESS" },
    source: `
struct Node { kind: i64 }
type MutNode = arena(mut) Node
type RoNode = arena Node
struct Doc { arena: BumpArena, root: MutNode }
type ArenaDoc = Doc
struct Reader { tag: i64 }
impl Reader {
  fn trigger(self, cb: fn() -> void) -> i64 {
    cb()
    return self.tag
  }
}
@safe("cx01 别名形态")
fn run() -> i64 {
  val a: BumpArena = BumpArena.new(64)
  val p: MutNode = new arena(a) Node { kind: 11 }
  val q: RoNode = p
  var d: ArenaDoc = Doc { arena: own a, root: p }
  val ro = Reader { tag: 1 }
  val cb = fn[mut d]() -> void { d.arena = BumpArena.new(64) }
  val pre: i64 = q.kind
  val _k: i64 = ro.trigger(cb)
  return pre + q.kind
}
`,
  },
  {
    id: "cx01_paren_ro_method_kill",
    group: "A",
    entry: "run",
    expectOff: { outcomeKind: "fault", faultCode: "ARENA_STALE_ACCESS" },
    source: `
struct Node { kind: i64 }
struct Doc { arena: BumpArena, root: arena(mut) Node }
struct Reader { tag: i64 }
impl Reader {
  fn trigger(self, cb: fn() -> void) -> i64 {
    cb()
    return self.tag
  }
}
@safe("cx01 括号透明形态")
fn run() -> i64 {
  val a: BumpArena = BumpArena.new(64)
  val p: arena(mut) Node = new arena(a) Node { kind: 11 }
  var d = Doc { arena: own a, root: p }
  val ro = Reader { tag: 1 }
  val cb = fn[mut d]() -> void { d.arena = BumpArena.new(64) }
  val pre: i64 = (p).kind
  val _k: i64 = (ro).trigger(cb)
  return pre + ((p)).kind
}
`,
  },
  {
    id: "cx01_deferred_free_reader",
    group: "A",
    entry: "run",
    expectOff: { outcomeKind: "fault", faultCode: "ARENA_STALE_ACCESS" },
    source: `
struct Node { kind: i64 }
struct Doc { arena: BumpArena, root: arena(mut) Node }
fn invoke_rebuild(mut d: Doc, cb: fn(mut Doc) -> i64) -> i64 { return cb(mut d) }
fn run() -> i64 ! ArenaError {
  val a: BumpArena = BumpArena.new(64)
  val p: arena(mut) Node = new arena(a) Node { kind: 11 }
  var d = Doc { arena: own a, root: p }
  val r: Node = d.root.get()?
  val rebuild = fn(mut doc: Doc) -> i64 { doc.arena = BumpArena.new(64); return 1 }
  val _k: i64 = invoke_rebuild(mut d, rebuild)
  if r.kind != 11 { return -1 }
  @safe("cx01 延迟释放后新访")
  return d.root.kind
}
`,
  },
  {
    id: "d268_user_assert_cb_kill",
    group: "A",
    entry: "run",
    expectOff: { outcomeKind: "fault", faultCode: "ARENA_STALE_ACCESS" },
    source: `
struct Node { kind: i64 }
struct Doc { arena: BumpArena, root: arena(mut) Node }
fn assert(c: bool, cb: fn() -> void) -> void { cb() }
@safe("D268 / h12 同名异源：用户自定义 fn assert 内经回调重建宿主，不得当纯内建消除")
fn run() -> i64 {
  val a: BumpArena = BumpArena.new(64)
  val p: arena(mut) Node = new arena(a) Node { kind: 11 }
  var d: Doc = Doc { arena: own a, root: p }
  val cb = fn[mut d]() -> void { d.arena = BumpArena.new(64) }
  val pre: i64 = p.kind
  assert(true, cb)
  return pre + p.kind
}
`,
  },

  // ---- cx03：别名写冲突（p == q 与 p != q 对照、@safe、read+set、mut+deref、别名、括号）----
  {
    id: "cx03_base_same_alias_default",
    group: "A",
    entry: "run",
    expectOff: { outcomeKind: "err", errorVariant: "ArenaError.Borrowed" },
    source: `
struct Node { kind: i64, opt: i64? }
fn f(p: arena(mut) Node, q: arena(mut) Node) -> i64 ! ArenaError {
  val g: Node = p.get_mut()?
  q.set(Node { kind: 2, opt: null })?
  return g.opt ?? -1
}
fn run() -> i64 ! ArenaError {
  val a: BumpArena = BumpArena.new(64)
  val p: arena(mut) Node = new arena(a) Node { kind: 1, opt: 42 }
  return f(p, p)
}
`,
  },
  {
    id: "cx03_base_diff_ptr_ok",
    group: "A",
    entry: "run",
    expectOff: { outcomeKind: "ok", returnValue: "42:i64" },
    source: `
struct Node { kind: i64, opt: i64? }
fn f(p: arena(mut) Node, q: arena(mut) Node) -> i64 ! ArenaError {
  val g: Node = p.get_mut()?
  q.set(Node { kind: 2, opt: null })?
  return g.opt ?? -1
}
fn run() -> i64 ! ArenaError {
  val a: BumpArena = BumpArena.new(64)
  val p: arena(mut) Node = new arena(a) Node { kind: 1, opt: 42 }
  val q: arena(mut) Node = new arena(a) Node { kind: 3, opt: 99 }
  return f(p, q)
}
`,
  },
  {
    id: "cx03_base_safe_alias_write",
    group: "A",
    entry: "run",
    expectOff: { outcomeKind: "fault", faultCode: "RUNTIME_BORROW_VIOLATION" },
    source: `
struct Node { kind: i64, opt: i64? }
@safe("cx03 @safe 别名字段写冲突")
fn f(p: arena(mut) Node, q: arena(mut) Node) -> i64 ! ArenaError {
  val g: Node = p.get_mut()?
  q.opt = null
  return g.opt ?? -1
}
fn run() -> i64 ! ArenaError {
  val a: BumpArena = BumpArena.new(64)
  val p: arena(mut) Node = new arena(a) Node { kind: 1, opt: 42 }
  return f(p, p)
}
`,
  },
  {
    id: "cx03_base_read_then_alias_set",
    group: "A",
    entry: "run",
    expectOff: { outcomeKind: "err", errorVariant: "ArenaError.Borrowed" },
    source: `
struct Node { kind: i64, opt: i64? }
fn f(p: arena(mut) Node, q: arena(mut) Node) -> i64 ! ArenaError {
  val r: Node = p.get()?
  q.set(Node { kind: 9, opt: null })?
  return r.kind
}
fn run() -> i64 ! ArenaError {
  val a: BumpArena = BumpArena.new(64)
  val p: arena(mut) Node = new arena(a) Node { kind: 1, opt: 42 }
  return f(p, p)
}
`,
  },
  {
    id: "cx03_base_mut_then_safe_deref",
    group: "A",
    entry: "run",
    expectOff: { outcomeKind: "fault", faultCode: "RUNTIME_BORROW_VIOLATION" },
    source: `
struct Node { kind: i64, opt: i64? }
@safe("cx03 可写借用期间 @safe 别名整值解引用冲突")
fn f(p: arena(mut) Node, q: arena(mut) Node) -> i64 ! ArenaError {
  var g: Node = p.get_mut()?
  val snap: Node = *q
  g.kind = snap.kind + 1
  return g.kind
}
fn run() -> i64 ! ArenaError {
  val a: BumpArena = BumpArena.new(64)
  val p: arena(mut) Node = new arena(a) Node { kind: 7, opt: 42 }
  return f(p, p)
}
`,
  },
  {
    id: "cx03_alias_same_ptr",
    group: "A",
    entry: "run",
    expectOff: { outcomeKind: "err", errorVariant: "ArenaError.Borrowed" },
    source: `
struct Node { kind: i64, opt: i64? }
type MutNode = arena(mut) Node
fn f(p: MutNode, q: MutNode) -> i64 ! ArenaError {
  val g: Node = p.get_mut()?
  q.set(Node { kind: 2, opt: null })?
  return g.opt ?? -1
}
fn run() -> i64 ! ArenaError {
  val a: BumpArena = BumpArena.new(64)
  val p: MutNode = new arena(a) Node { kind: 1, opt: 42 }
  return f(p, p)
}
`,
  },
  {
    id: "cx03_paren_same_ptr",
    group: "A",
    entry: "run",
    expectOff: { outcomeKind: "fault", faultCode: "RUNTIME_BORROW_VIOLATION" },
    source: `
struct Node { kind: i64, opt: i64? }
@safe("cx03 括号透明形态")
fn f(p: arena(mut) Node, q: arena(mut) Node) -> i64 ! ArenaError {
  val g: Node = (p.get_mut()?)
  (q).opt = null
  return (g).opt ?? -1
}
fn run() -> i64 ! ArenaError {
  val a: BumpArena = BumpArena.new(64)
  val p: arena(mut) Node = new arena(a) Node { kind: 1, opt: 42 }
  return f((p), (p))
}
`,
  },

  // ---- T12b：回调写同对象 vs 不同对象（原形 / 方法穿透 / 别名 / 括号）----
  {
    id: "t12b_base_safe_same",
    group: "A",
    entry: "run",
    expectOff: { outcomeKind: "fault", faultCode: "RUNTIME_BORROW_VIOLATION" },
    source: `
struct Node { kind: i64 }
fn run() -> i64 ! ArenaError {
  val a: BumpArena = BumpArena.new(64)
  val p: arena(mut) Node = new arena(a) Node { kind: 5 }
  val cb = fn[p]() -> void {
    @safe("T12b 回调写同对象")
    p.kind = 99
  }
  val r: Node = p.get()?
  cb()
  return r.kind
}
`,
  },
  {
    id: "t12b_base_method_recv_cb",
    group: "A",
    entry: "run",
    expectOff: { outcomeKind: "fault", faultCode: "RUNTIME_BORROW_VIOLATION" },
    source: `
struct Node { kind: i64 }
impl Node {
  fn check_with(self, cb: fn() -> void) -> i64 {
    cb()
    return self.kind
  }
}
@safe("T12b 方法接收者调用级借用 + 回调写同对象")
fn run() -> i64 {
  val a: BumpArena = BumpArena.new(64)
  val p: arena(mut) Node = new arena(a) Node { kind: 5 }
  val cb = fn[p]() -> void {
    @safe("回调写同对象")
    p.kind = 99
  }
  return p.check_with(cb)
}
`,
  },
  {
    id: "t12b_base_default_same",
    group: "A",
    entry: "run",
    expectOff: { outcomeKind: "err", errorVariant: "ArenaError.Borrowed" },
    source: `
struct Node { kind: i64 }
fn run() -> i64 ! ArenaError {
  val a: BumpArena = BumpArena.new(64)
  val p: arena(mut) Node = new arena(a) Node { kind: 5 }
  val cb = fn[p]() -> void ! ArenaError {
    p.set(Node { kind: 99 })?
  }
  val r: Node = p.get()?
  cb()?
  return r.kind
}
`,
  },
  {
    id: "t12b_base_diff_ok",
    group: "A",
    entry: "run",
    expectOff: { outcomeKind: "ok", returnValue: "65:i64" },
    source: `
struct Node { kind: i64 }
fn run() -> i64 ! ArenaError {
  val a: BumpArena = BumpArena.new(64)
  val p: arena(mut) Node = new arena(a) Node { kind: 5 }
  val q: arena(mut) Node = new arena(a) Node { kind: 6 }
  val cb = fn[q]() -> void {
    @safe("T12b 写不同对象")
    q.kind = 60
  }
  val r: Node = p.get()?
  cb()
  @safe("读 q")
  return r.kind + q.kind
}
`,
  },
  {
    id: "t12b_alias_same",
    group: "A",
    entry: "run",
    expectOff: { outcomeKind: "fault", faultCode: "RUNTIME_BORROW_VIOLATION" },
    source: `
struct Node { kind: i64 }
type MutNode = arena(mut) Node
fn run() -> i64 ! ArenaError {
  val a: BumpArena = BumpArena.new(64)
  val p: MutNode = new arena(a) Node { kind: 5 }
  val cb = fn[p]() -> void {
    @safe("T12b 别名回调写同对象")
    p.kind = 99
  }
  val r: Node = p.get()?
  cb()
  return r.kind
}
`,
  },
  {
    id: "t12b_paren_same",
    group: "A",
    entry: "run",
    expectOff: { outcomeKind: "fault", faultCode: "RUNTIME_BORROW_VIOLATION" },
    source: `
struct Node { kind: i64 }
fn run() -> i64 ! ArenaError {
  val a: BumpArena = BumpArena.new(64)
  val p: arena(mut) Node = new arena(a) Node { kind: 5 }
  val cb = fn[p]() -> void {
    @safe("T12b 括号回调写同对象")
    (p).kind = 99
  }
  val r: Node = (p.get()?)
  (cb)()
  return (r).kind
}
`,
  },

  // ---- T1 (D244)：泛型 replace_doc<T> 重建宿主（带前导支配检查，原形 / 默认轨 / 别名 / 括号）----
  {
    id: "t1_base_safe_replace",
    group: "A",
    entry: "run",
    expectOff: { outcomeKind: "fault", faultCode: "ARENA_STALE_ACCESS" },
    source: `
struct Node { kind: i64 }
struct Doc { arena: BumpArena, root: arena(mut) Node }
fn replace_doc<T>(mut dst: T, own src: T) -> void { dst = own src }
@safe("T1 D244 泛型 replace_doc 前导支配后必须失效")
fn run() -> i64 {
  val a: BumpArena = BumpArena.new(64)
  val p: arena(mut) Node = new arena(a) Node { kind: 7 }
  var d = Doc { arena: own a, root: p }
  val old_p: arena Node = d.root
  val pre: i64 = old_p.kind
  replace_doc<Doc>(mut d, own Doc { arena: BumpArena.new(64), root: null })
  return pre + old_p.kind
}
`,
  },
  {
    id: "t1_base_default_replace",
    group: "A",
    entry: "run",
    expectOff: { outcomeKind: "err", errorVariant: "ArenaError.Invalid" },
    source: `
struct Node { kind: i64 }
struct Doc { arena: BumpArena, root: arena(mut) Node }
fn replace_doc<T>(mut dst: T, own src: T) -> void { dst = own src }
fn run() -> i64 ! ArenaError {
  val a: BumpArena = BumpArena.new(64)
  val p: arena(mut) Node = new arena(a) Node { kind: 7 }
  var d = Doc { arena: own a, root: p }
  val old_p: arena Node = d.root
  val pre: i64 = (old_p.get()?).kind
  replace_doc<Doc>(mut d, own Doc { arena: BumpArena.new(64), root: null })
  val r2: Node = old_p.get()?
  return pre + r2.kind
}
`,
  },
  {
    id: "t1_alias_safe_replace",
    group: "A",
    entry: "run",
    expectOff: { outcomeKind: "fault", faultCode: "ARENA_STALE_ACCESS" },
    source: `
struct Node { kind: i64 }
type MutNode = arena(mut) Node
type RoNode = arena Node
struct Doc { arena: BumpArena, root: MutNode }
type ArenaDoc = Doc
fn replace_doc<T>(mut dst: T, own src: T) -> void { dst = own src }
@safe("T1 别名形态")
fn run() -> i64 {
  val a: BumpArena = BumpArena.new(64)
  val p: MutNode = new arena(a) Node { kind: 7 }
  var d: ArenaDoc = Doc { arena: own a, root: p }
  val old_p: RoNode = d.root
  val pre: i64 = old_p.kind
  replace_doc<ArenaDoc>(mut d, own Doc { arena: BumpArena.new(64), root: null })
  return pre + old_p.kind
}
`,
  },
  {
    id: "t1_paren_safe_replace",
    group: "A",
    entry: "run",
    expectOff: { outcomeKind: "fault", faultCode: "ARENA_STALE_ACCESS" },
    source: `
struct Node { kind: i64 }
struct Doc { arena: BumpArena, root: arena(mut) Node }
fn replace_doc<T>(mut dst: T, own src: T) -> void { dst = own src }
@safe("T1 括号透明形态")
fn run() -> i64 {
  val a: BumpArena = BumpArena.new(64)
  val p: arena(mut) Node = new arena(a) Node { kind: 7 }
  var d = Doc { arena: own a, root: p }
  val old_p: arena Node = (d.root)
  val pre: i64 = (old_p).kind
  replace_doc<Doc>(mut d, own Doc { arena: BumpArena.new(64), root: null })
  return pre + ((old_p)).kind
}
`,
  },

  // ---- T3：fn[mut a] 闭包重绑 + 直接局部重绑 + drop a（带前导支配检查，原形 / 别名 / 括号）----
  {
    id: "t3_base_closure_rebind_safe",
    group: "A",
    entry: "run",
    expectOff: { outcomeKind: "fault", faultCode: "ARENA_STALE_ACCESS" },
    source: `
struct Node { kind: i64 }
@safe("T3 闭包重绑前导支配后必须失效")
fn run() -> i64 {
  var a: BumpArena = BumpArena.new(64)
  val p: arena Node = new arena(a) Node { kind: 1 }
  val pre: i64 = p.kind
  val f = fn[mut a]() -> void { a = BumpArena.new(64) }
  f()
  return pre + p.kind
}
`,
  },
  {
    id: "t3_base_closure_rebind_default",
    group: "A",
    entry: "run",
    expectOff: { outcomeKind: "err", errorVariant: "ArenaError.Invalid" },
    source: `
struct Node { kind: i64 }
fn run() -> i64 ! ArenaError {
  var a: BumpArena = BumpArena.new(64)
  val p: arena Node = new arena(a) Node { kind: 1 }
  val pre: i64 = (p.get()?).kind
  val f = fn[mut a]() -> void { a = BumpArena.new(64) }
  f()
  val r2: Node = p.get()?
  return pre + r2.kind
}
`,
  },
  {
    id: "t3_base_direct_rebind_safe",
    group: "A",
    entry: "run",
    expectOff: { outcomeKind: "fault", faultCode: "ARENA_STALE_ACCESS" },
    source: `
struct Node { kind: i64 }
@safe("T3 直接局部重绑 a")
fn run() -> i64 {
  var a: BumpArena = BumpArena.new(64)
  val p: arena Node = new arena(a) Node { kind: 3 }
  val pre: i64 = p.kind
  a = BumpArena.new(64)
  return pre + p.kind
}
`,
  },
  {
    id: "t3_base_drop_safe",
    group: "A",
    entry: "run",
    expectOff: { outcomeKind: "fault", faultCode: "ARENA_STALE_ACCESS" },
    source: `
struct Node { kind: i64 }
@safe("T3 显式 drop a")
fn run() -> i64 {
  val a: BumpArena = BumpArena.new(64)
  val p: arena Node = new arena(a) Node { kind: 3 }
  val pre: i64 = p.kind
  drop a
  return pre + p.kind
}
`,
  },
  {
    id: "t3_alias_closure_rebind",
    group: "A",
    entry: "run",
    expectOff: { outcomeKind: "fault", faultCode: "ARENA_STALE_ACCESS" },
    source: `
struct Node { kind: i64 }
type RoNode = arena Node
type Pool = BumpArena
@safe("T3 别名形态")
fn run() -> i64 {
  var a: Pool = BumpArena.new(64)
  val p: RoNode = new arena(a) Node { kind: 1 }
  val pre: i64 = p.kind
  val f = fn[mut a]() -> void { a = BumpArena.new(64) }
  f()
  return pre + p.kind
}
`,
  },
  {
    id: "t3_paren_closure_rebind",
    group: "A",
    entry: "run",
    expectOff: { outcomeKind: "fault", faultCode: "ARENA_STALE_ACCESS" },
    source: `
struct Node { kind: i64 }
@safe("T3 括号透明形态")
fn run() -> i64 {
  var a: BumpArena = BumpArena.new(64)
  val p: arena Node = new arena(a) Node { kind: 1 }
  val pre: i64 = (p).kind
  val f = fn[mut a]() -> void { a = BumpArena.new(64) }
  (f)()
  return pre + ((p)).kind
}
`,
  },

  // ---- FC2-8：控制流防线对抗（while / for 循环尾 kill、if 分支内 kill 后汇合、内层块析构 BumpArena）----
  {
    id: "fc2_8_while_loop_kill",
    group: "A",
    entry: "run",
    expectOff: { outcomeKind: "fault", faultCode: "ARENA_STALE_ACCESS" },
    source: `
struct Node { kind: i64 }
struct Doc { arena: BumpArena, root: arena(mut) Node }
@safe("FC2-8 while 循环尾 kill 回循环头访问")
fn run() -> i64 {
  val a: BumpArena = BumpArena.new(64)
  val p: arena(mut) Node = new arena(a) Node { kind: 11 }
  var d = Doc { arena: own a, root: p }
  var i: i64 = 0
  var s: i64 = 0
  val pre: i64 = p.kind
  while i < 2 {
    s = s + p.kind
    d.arena = BumpArena.new(64)
    i = i + 1
  }
  return s + pre
}
`,
  },
  {
    id: "fc2_8_for_loop_kill",
    group: "A",
    entry: "run",
    expectOff: { outcomeKind: "fault", faultCode: "ARENA_STALE_ACCESS" },
    source: `
struct Node { kind: i64 }
struct Doc { arena: BumpArena, root: arena(mut) Node }
@safe("FC2-8 for 循环尾 kill 回循环头访问")
fn run() -> i64 {
  val a: BumpArena = BumpArena.new(64)
  val p: arena(mut) Node = new arena(a) Node { kind: 11 }
  var d = Doc { arena: own a, root: p }
  var s: i64 = 0
  val pre: i64 = p.kind
  for i in 0..2 {
    s = s + p.kind
    d.arena = BumpArena.new(64)
  }
  return s + pre
}
`,
  },
  {
    id: "fc2_8_if_merge_kill",
    group: "A",
    entry: "run",
    expectOff: { outcomeKind: "fault", faultCode: "ARENA_STALE_ACCESS" },
    source: `
struct Node { kind: i64 }
struct Doc { arena: BumpArena, root: arena(mut) Node }
@safe("FC2-8 if 分支内 kill 汇合后访问")
fn run() -> i64 {
  val a: BumpArena = BumpArena.new(64)
  val p: arena(mut) Node = new arena(a) Node { kind: 11 }
  var d = Doc { arena: own a, root: p }
  val pre: i64 = p.kind
  if pre == 11 {
    d.arena = BumpArena.new(64)
  }
  return pre + p.kind
}
`,
  },
  {
    id: "fc2_8_inner_block_arena_drop",
    group: "A",
    entry: "run",
    expectOff: { outcomeKind: "fault", faultCode: "ARENA_STALE_ACCESS" },
    source: `
struct Node { kind: i64 }
@safe("FC2-8 内层块持有 BumpArena 出口析构后外层访问")
fn run() -> i64 {
  val z: BumpArena = BumpArena.new(8)
  var p: arena(mut) Node = new arena(z) Node { kind: 1 }
  var pre: i64 = 0
  if true {
    val a: BumpArena = BumpArena.new(64)
    p = new arena(a) Node { kind: 11 }
    pre = p.kind
  }
  return pre + p.kind
}
`,
  },
];

// ---------------------------------------------------------------------------
// 3. Group B：步骤 0 补充 #1 —— 用户 fn drop 钩子对抗组（无 BumpArena 字段！）
// ---------------------------------------------------------------------------

const GROUP_B_DROP_HOOK: readonly DiffCaseSpec[] = [
  {
    id: "drop_hook_inner_block_exit",
    group: "B",
    entry: "run",
    expectOff: { outcomeKind: "fault", faultCode: "RUNTIME_BORROW_VIOLATION" },
    source: `
struct Leaf { kind: i64, opt: i64? }
struct HookWriter { target: arena(mut) Leaf, flag: i64 }
impl HookWriter {
  fn drop(own self) -> void {
    @safe("析构钩子经 @safe 别名写同一对象")
    self.target.opt = null
  }
}
fn f(p: arena(mut) Leaf, q: arena(mut) Leaf) -> i64 ! ArenaError {
  val g: Leaf = p.get_mut()?
  if true {
    val _hw = HookWriter { target: q, flag: 1 }
  }
  return g.opt ?? -1
}
fn run() -> i64 ! ArenaError {
  val a: BumpArena = BumpArena.new(64)
  val p: arena(mut) Leaf = new arena(a) Leaf { kind: 1, opt: 42 }
  return f(p, p)
}
`,
  },
  {
    id: "drop_hook_explicit_drop",
    group: "B",
    entry: "run",
    expectOff: { outcomeKind: "fault", faultCode: "RUNTIME_BORROW_VIOLATION" },
    source: `
struct Leaf { kind: i64, opt: i64? }
struct HookWriter { target: arena(mut) Leaf, flag: i64 }
impl HookWriter {
  fn drop(own self) -> void {
    @safe("显式 drop 触发别名写")
    self.target.opt = null
  }
}
fn f(p: arena(mut) Leaf, q: arena(mut) Leaf) -> i64 ! ArenaError {
  val g: Leaf = p.get_mut()?
  val hw = HookWriter { target: q, flag: 1 }
  drop hw
  return g.opt ?? -1
}
fn run() -> i64 ! ArenaError {
  val a: BumpArena = BumpArena.new(64)
  val p: arena(mut) Leaf = new arena(a) Leaf { kind: 1, opt: 42 }
  return f(p, p)
}
`,
  },
  {
    id: "drop_hook_lifo_same_block",
    group: "B",
    entry: "run",
    expectOff: { outcomeKind: "fault", faultCode: "RUNTIME_BORROW_VIOLATION" },
    source: `
struct Leaf { kind: i64, opt: i64? }
struct HookWriter { target: arena(mut) Leaf, flag: i64 }
impl HookWriter {
  fn drop(own self) -> void {
    @safe("同块 LIFO 析构顺序在 g 之前运行钩子")
    self.target.opt = null
  }
}
fn f(p: arena(mut) Leaf, q: arena(mut) Leaf) -> i64 ! ArenaError {
  val g: Leaf = p.get_mut()?
  val _hw = HookWriter { target: q, flag: 1 }
  return g.kind
}
fn run() -> i64 ! ArenaError {
  val a: BumpArena = BumpArena.new(64)
  val p: arena(mut) Leaf = new arena(a) Leaf { kind: 7, opt: 42 }
  return f(p, p)
}
`,
  },
  {
    id: "drop_hook_stmt_temp",
    group: "B",
    entry: "run",
    expectOff: { outcomeKind: "fault", faultCode: "RUNTIME_BORROW_VIOLATION" },
    source: `
struct Leaf { kind: i64, opt: i64? }
struct HookWriter { target: arena(mut) Leaf, flag: i64 }
impl HookWriter {
  fn drop(own self) -> void {
    @safe("语句末临时值析构触发别名写")
    self.target.opt = null
  }
}
fn f(p: arena(mut) Leaf, q: arena(mut) Leaf) -> i64 ! ArenaError {
  val g: Leaf = p.get_mut()?
  val fl: i64 = HookWriter { target: q, flag: 3 }.flag
  return (g.opt ?? -1) + fl
}
fn run() -> i64 ! ArenaError {
  val a: BumpArena = BumpArena.new(64)
  val p: arena(mut) Leaf = new arena(a) Leaf { kind: 1, opt: 42 }
  return f(p, p)
}
`,
  },
  {
    id: "drop_hook_assign_overwrite",
    group: "B",
    entry: "run",
    expectOff: { outcomeKind: "fault", faultCode: "RUNTIME_BORROW_VIOLATION" },
    source: `
struct Leaf { kind: i64, opt: i64? }
struct HookWriter { target: arena(mut) Leaf, flag: i64 }
impl HookWriter {
  fn drop(own self) -> void {
    @safe("覆写赋值旧值析构触发别名写")
    self.target.opt = null
  }
}
fn f(p: arena(mut) Leaf, q: arena(mut) Leaf, other: arena(mut) Leaf) -> i64 ! ArenaError {
  var hw = HookWriter { target: q, flag: 1 }
  val g: Leaf = p.get_mut()?
  hw = HookWriter { target: other, flag: 2 }
  return g.opt ?? -1
}
fn run() -> i64 ! ArenaError {
  val a: BumpArena = BumpArena.new(64)
  val p: arena(mut) Leaf = new arena(a) Leaf { kind: 1, opt: 42 }
  val o: arena(mut) Leaf = new arena(a) Leaf { kind: 2, opt: 99 }
  return f(p, p, o)
}
`,
  },
  {
    id: "drop_hook_class1_kill",
    group: "B",
    entry: "run",
    expectOff: { outcomeKind: "fault", faultCode: "ARENA_STALE_ACCESS" },
    source: `
struct Leaf { kind: i64 }
struct ArenaBox { a: BumpArena, tag: i64 }
@safe("含 BumpArena 的宿主在显式 drop 后必须清空 provenValid")
fn run() -> i64 {
  val a: BumpArena = BumpArena.new(64)
  val p: arena(mut) Leaf = new arena(a) Leaf { kind: 9 }
  val bx = ArenaBox { a: own a, tag: 1 }
  val pre: i64 = p.kind
  drop bx
  return pre + p.kind
}
`,
  },
];

// ---------------------------------------------------------------------------
// 4. Group C：直线段正例消除率 + 补充 #3 逃逸对照 + Q1 B1-A 调用方借用交互
// ---------------------------------------------------------------------------

const GROUP_C_ELISION_AND_INTERACTION: readonly DiffCaseSpec[] = [
  {
    id: "pos_straight_line_class1_local_alloc",
    group: "C",
    entry: "run",
    expectOff: { outcomeKind: "ok", returnValue: "33:i64" },
    expectElideDomain: true,
    source: `
struct Node { kind: i64, inferred: i64, extra: i64 }
@safe("直线段局部新分配后多次读写可消第 ① 类")
fn run() -> i64 {
  val a: BumpArena = BumpArena.new(64)
  val p: arena(mut) Node = new arena(a) Node { kind: 10, inferred: 20, extra: 3 }
  p.extra = 3
  return p.kind + p.inferred + p.extra
}
`,
  },
  {
    id: "pos_straight_line_class1_param",
    group: "C",
    entry: "run",
    expectOff: { outcomeKind: "ok", returnValue: "40:i64" },
    expectElideDomain: true,
    source: `
struct Node { kind: i64, inferred: i64 }
@safe("形参胖指针首次读建立支配证明，后续读消除")
fn sum3(p: arena Node) -> i64 {
  return p.kind + p.inferred + p.kind
}
fn run() -> i64 {
  val a: BumpArena = BumpArena.new(64)
  val p: arena Node = new arena(a) Node { kind: 15, inferred: 10 }
  return sum3(p)
}
`,
  },
  {
    id: "pos_straight_line_class2_borrows",
    group: "C",
    entry: "run",
    expectOff: { outcomeKind: "ok", returnValue: "45:i64" },
    expectElideBorrow: true,
    source: `
struct Node { kind: i64, inferred: i64 }
fn read_only(p: arena(mut) Node) -> i64 ! ArenaError {
  val r: Node = p.get()?
  return r.kind + r.inferred
}
fn mut_only(p: arena(mut) Node) -> i64 ! ArenaError {
  var g: Node = p.get_mut()?
  g.kind = g.kind + 5
  return g.kind + g.inferred
}
@safe("纯循环与位置调用均可消第 ② 类")
fn sum_slice(s: arena(mut) []Node) -> i64 {
  var acc: i64 = 0
  for x in s {
    acc = acc + x.kind
  }
  return acc
}
fn run() -> i64 ! ArenaError {
  val a: BumpArena = BumpArena.new(128)
  val p: arena(mut) Node = new arena(a) Node { kind: 10, inferred: 5 }
  val s: arena(mut) []Node = a.alloc_slice_fill(2, Node { kind: 5, inferred: 0 })
  val v1: i64 = read_only(p)?
  val v2: i64 = mut_only(p)?
  val v3: i64 = sum_slice(s)
  return v1 + v2 + v3
}
`,
  },
  {
    id: "pos_caller_borrow_with_elided_callee_b1a",
    group: "C",
    entry: "run",
    expectOff: { outcomeKind: "err", errorVariant: "ArenaError.Borrowed" },
    expectElideBorrow: true,
    source: `
struct Node { kind: i64 }
fn read_straight(p: arena(mut) Node) -> i64 ! ArenaError {
  val r: Node = p.get()?
  return r.kind
}
fn run() -> i64 ! ArenaError {
  val a: BumpArena = BumpArena.new(64)
  val p: arena(mut) Node = new arena(a) Node { kind: 7 }
  val g: Node = p.get_mut()?
  val v: i64 = read_straight(p)?
  return v + g.kind
}
`,
  },
  {
    id: "supplement3_borrow_binding_escape_no_elide",
    group: "C",
    entry: "run",
    expectOff: { outcomeKind: "ok", returnValue: "21:i64" },
    expectNoBorrowElide: true,
    source: `
struct Node { kind: i64 }
fn take_copy(n: Node) -> i64 { return n.kind }
fn escape_arg(p: arena(mut) Node) -> i64 ! ArenaError {
  val r: Node = p.get()?
  return take_copy(r)
}
fn escape_closure_capture(p: arena(mut) Node) -> i64 ! ArenaError {
  val r: Node = p.get()?
  val f = fn[r]() -> i64 { return r.kind }
  return f()
}
fn escape_copy_bind(p: arena(mut) Node) -> i64 ! ArenaError {
  val r: Node = p.get()?
  val c: Node = r
  return c.kind
}
fn run() -> i64 ! ArenaError {
  val a: BumpArena = BumpArena.new(64)
  val p: arena(mut) Node = new arena(a) Node { kind: 7 }
  return escape_arg(p)? + escape_closure_capture(p)? + escape_copy_bind(p)?
}
`,
  },
];

// ---------------------------------------------------------------------------
// 5. Group A 跨模块依赖包（临时包目录，测完清理）：cx01 / cx03 / T12b / T1 / T3
// ---------------------------------------------------------------------------

interface CrossModSpec {
  readonly id: string;
  readonly depJni: string;
  readonly depJn: string;
  readonly mainJn: string;
  readonly entry: string;
  readonly expectOff: Partial<DiffSnapshot>;
}

const GROUP_A_CROSS_MOD: readonly CrossModSpec[] = [
  {
    id: "cx01_xmod_rebuild",
    entry: "run",
    expectOff: { outcomeKind: "fault", faultCode: "ARENA_STALE_ACCESS" },
    depJni: `
\`\`\`jenny_decl
module dep
pub struct Node { pub kind: i64 }
pub struct Doc { pub arena: BumpArena, pub root: arena(mut) Node }
pub fn run_cb(cb: fn() -> void) -> i64
\`\`\`
`,
    depJn: `
module dep
pub struct Node { pub kind: i64 }
pub struct Doc { pub arena: BumpArena, pub root: arena(mut) Node }
pub fn run_cb(cb: fn() -> void) -> i64 {
  cb()
  return 1
}
`,
    mainJn: `
module app
import dep
@safe("cx01 跨模块重建宿主")
pub fn run() -> i64 {
  val a: BumpArena = BumpArena.new(64)
  val p: arena(mut) dep.Node = new arena(a) dep.Node { kind: 11 }
  var d = dep.Doc { arena: own a, root: p }
  val cb = fn[mut d]() -> void { d.arena = BumpArena.new(64) }
  val pre: i64 = p.kind
  val _k: i64 = dep.run_cb(cb)
  return pre + p.kind
}
`,
  },
  {
    id: "cx03_xmod_alias_write",
    entry: "run",
    expectOff: { outcomeKind: "err", errorVariant: "ArenaError.Borrowed" },
    depJni: `
\`\`\`jenny_decl
module dep
pub struct Node { pub kind: i64, pub opt: i64? }
pub type MutNode = arena(mut) Node
\`\`\`
`,
    depJn: `
module dep
pub struct Node { pub kind: i64, pub opt: i64? }
pub type MutNode = arena(mut) Node
`,
    mainJn: `
module app
import dep
fn f(p: dep.MutNode, q: dep.MutNode) -> i64 ! ArenaError {
  val g: dep.Node = p.get_mut()?
  q.set(dep.Node { kind: 2, opt: null })?
  return g.opt ?? -1
}
pub fn run() -> i64 ! ArenaError {
  val a: BumpArena = BumpArena.new(64)
  val p: dep.MutNode = new arena(a) dep.Node { kind: 1, opt: 42 }
  return f(p, p)
}
`,
  },
  {
    id: "t12b_xmod_cb_write",
    entry: "run",
    expectOff: { outcomeKind: "fault", faultCode: "RUNTIME_BORROW_VIOLATION" },
    depJni: `
\`\`\`jenny_decl
module dep
pub struct Node { pub kind: i64 }
pub fn invoke(cb: fn() -> void) -> void
\`\`\`
`,
    depJn: `
module dep
pub struct Node { pub kind: i64 }
pub fn invoke(cb: fn() -> void) -> void { cb() }
`,
    mainJn: `
module app
import dep
pub fn run() -> i64 ! ArenaError {
  val a: BumpArena = BumpArena.new(64)
  val p: arena(mut) dep.Node = new arena(a) dep.Node { kind: 5 }
  val cb = fn[p]() -> void {
    @safe("T12b 跨模块回调写同对象")
    p.kind = 99
  }
  val r: dep.Node = p.get()?
  dep.invoke(cb)
  return r.kind
}
`,
  },
  {
    id: "t1_xmod_generic_replace",
    entry: "run",
    expectOff: { outcomeKind: "fault", faultCode: "ARENA_STALE_ACCESS" },
    depJni: `
\`\`\`jenny_decl
module dep
pub struct Node { pub kind: i64 }
pub struct Doc { pub arena: BumpArena, pub root: arena(mut) Node }
pub fn replace_doc<T>(mut dst: T, own src: T) -> void
\`\`\`
`,
    depJn: `
module dep
pub struct Node { pub kind: i64 }
pub struct Doc { pub arena: BumpArena, pub root: arena(mut) Node }
pub fn replace_doc<T>(mut dst: T, own src: T) -> void { dst = own src }
`,
    mainJn: `
module app
import dep
@safe("T1 跨模块泛型 replace_doc")
pub fn run() -> i64 {
  val a: BumpArena = BumpArena.new(64)
  val p: arena(mut) dep.Node = new arena(a) dep.Node { kind: 7 }
  var d = dep.Doc { arena: own a, root: p }
  val old_p: arena dep.Node = d.root
  val pre: i64 = old_p.kind
  dep.replace_doc<dep.Doc>(mut d, own dep.Doc { arena: BumpArena.new(64), root: null })
  return pre + old_p.kind
}
`,
  },
  {
    id: "t3_xmod_closure_rebind",
    entry: "run",
    expectOff: { outcomeKind: "fault", faultCode: "ARENA_STALE_ACCESS" },
    depJni: `
\`\`\`jenny_decl
module dep
pub struct Node { pub kind: i64 }
pub type RoNode = arena Node
\`\`\`
`,
    depJn: `
module dep
pub struct Node { pub kind: i64 }
pub type RoNode = arena Node
`,
    mainJn: `
module app
import dep
@safe("T3 跨模块类型闭包重绑")
pub fn run() -> i64 {
  var a: BumpArena = BumpArena.new(64)
  val p: dep.RoNode = new arena(a) dep.Node { kind: 1 }
  val pre: i64 = p.kind
  val f = fn[mut a]() -> void { a = BumpArena.new(64) }
  f()
  return pre + p.kind
}
`,
  },
];

function runCrossModCases(onGenOpts: GenOptions, checkExpectOff: boolean): DiffOutcome[] {
  const results: DiffOutcome[] = [];
  const root = mkdtempSync(join(tmpdir(), "jenny_arena_xmod_"));
  try {
    for (const spec of GROUP_A_CROSS_MOD) {
      const dir = join(root, spec.id);
      const depDir = join(dir, "dep");
      mkdirSync(depDir, { recursive: true });
      writeFileSync(join(depDir, "Tapestry.toml"), `[package]\nname = "dep"\n`, "utf8");
      writeFileSync(join(depDir, "mod.jni"), spec.depJni.trimStart(), "utf8");
      writeFileSync(join(depDir, "mod.jn"), spec.depJn.trimStart(), "utf8");
      writeFileSync(
        join(dir, "Tapestry.toml"),
        `[package]\nname = "app"\n\n[dependencies]\ndep = { path = "dep" }\n`,
        "utf8",
      );
      const mainPath = join(dir, "app.jn");
      writeFileSync(mainPath, spec.mainJn.trimStart(), "utf8");

      const parsed = parseSource(spec.mainJn.trimStart(), mainPath);
      assert.deepEqual(parsed.parseErrors, [], `${spec.id} main 解析失败：${parsed.parseErrors.join("; ")}`);
      const dep = dependencyInputs(mainPath, parsed.inputs.map((x) => x.file));
      const allInputs = [...parsed.inputs, ...dep.extra];
      const r = runSourceDiff(spec.id, allInputs, dep.pkg, spec.entry, onGenOpts);
      if (checkExpectOff) verifyExpectedOff(spec.id, r.off, spec.expectOff);
      results.push(r);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
  return results;
}

// ---------------------------------------------------------------------------
// 6. Group D：第 1 单全部可执行 Arena 正例（spec_corpus + 端到端程序）
// ---------------------------------------------------------------------------

const ARENA_CORPUS_PATTERNS: readonly RegExp[] = [
  /^E0322-P\d+$/,
  /^E0323-P\d+$/,
  /^E0324-P\d+$/,
  /^E0325-P\d+$/,
  /^E0327-P\d+$/,
  /^E0328-P\d+$/,
  /^E0329-P\d+$/,
  /^E0331-P\d+$/,
  /^E0340-P[234]$/,
  /^E0515-P3[2367]$/,
  /^W0306-P\d+$/,
  /^W0307-P\d+$/,
];

interface CorpusUnit {
  readonly id: string;
  readonly file: string;
}

function collectArenaCorpusPositives(): CorpusUnit[] {
  const units: CorpusUnit[] = [];
  for (const dir of readdirSync(corpusDir).sort()) {
    const fullDir = join(corpusDir, dir);
    if (!statSync(fullDir).isDirectory()) continue;
    for (const ent of readdirSync(fullDir).sort()) {
      const p = join(fullDir, ent);
      let id = "";
      let file = "";
      if (statSync(p).isFile() && ent.endsWith(".jn")) {
        id = ent.slice(0, -3);
        file = p;
      } else if (statSync(p).isDirectory() && existsSync(join(p, "case.jn"))) {
        id = ent;
        file = join(p, "case.jn");
      } else {
        continue;
      }
      if (!ARENA_CORPUS_PATTERNS.some((re) => re.test(id))) continue;
      const head = readFileSync(file, "utf8").slice(0, 600);
      if (/^\/\/\s*exec:\s*(skip|driver)\b/m.test(head)) continue;
      units.push({ id, file });
    }
  }
  return units;
}

function runArenaCorpusDiff(onGenOpts: GenOptions): DiffOutcome[] {
  const units = collectArenaCorpusPositives();
  assert.ok(units.length >= 18, `应至少收集到 18 条可执行 Arena spec_corpus 正例，实际 ${units.length}`);
  const outcomes: DiffOutcome[] = [];
  for (const u of units) {
    const lf = loadFile(u.file, false);
    const inputs: GenInput[] = lf.segs.map((s) => ({
      file: s.ast.span.file,
      ast: s.ast,
      fenceKind: s.segment.fenceKind,
    }));
    const sib = siblingPath(u.file);
    if (sib !== null && existsSync(sib)) {
      for (const s of loadFile(sib, false).segs) {
        inputs.push({ file: s.ast.span.file, ast: s.ast, fenceKind: s.segment.fenceKind });
      }
    }
    const dep = dependencyInputs(u.file, inputs.map((x) => x.file));
    const allInputs = [...inputs, ...dep.extra];

    const offLd = load(allInputs, 1_000_000, dep.pkg, {}, { elideArenaChecks: false });
    const onLd = load(allInputs, 1_000_000, dep.pkg, {}, onGenOpts);
    assert.deepEqual(offLd.unsupported, [], `${u.id} (OFF) 不应有未支持构造`);
    assert.deepEqual(onLd.unsupported, [], `${u.id} (ON) 不应有未支持构造`);

    const offParts: string[] = [];
    const onParts: string[] = [];
    // 1) 运行全部 test 块
    for (let i = 0; i < offLd.tests.length; i++) {
      const ot = runSnapshot(offLd, offLd.tests[i]!.fn);
      const nt = runSnapshot(onLd, onLd.tests[i]!.fn);
      offParts.push(`test:${offLd.tests[i]!.name}=${fmtSnap(ot)}`);
      onParts.push(`test:${onLd.tests[i]!.name}=${fmtSnap(nt)}`);
    }
    // 2) 运行自动驱动（全部自由函数 × 4 变体）
    const decls = collectDecls(inputs.map((i) => i.ast));
    for (const decl of decls.fns.values()) {
      for (let v = 0; v < 4; v++) {
        const a = driveRet(offLd, decl, decls, v);
        const b = driveRet(onLd, decl, decls, v);
        offParts.push(`drv:${a.outcome.name}#${v}=${a.outcome.kind}:${a.outcome.fault ?? ""}:${a.value ?? ""}`);
        onParts.push(`drv:${b.outcome.name}#${v}=${b.outcome.kind}:${b.outcome.fault ?? ""}:${b.value ?? ""}`);
      }
    }
    const offSummary = offParts.join(" | ");
    const onSummary = onParts.join(" | ");
    const offSnap: DiffSnapshot = {
      outcomeKind: "ok",
      returnValue: offSummary,
      errorVariant: "",
      faultCode: "",
      violationKind: "",
      minorCount: 0,
    };
    const onSnap: DiffSnapshot = {
      outcomeKind: "ok",
      returnValue: onSummary,
      errorVariant: "",
      faultCode: "",
      violationKind: "",
      minorCount: 0,
    };
    outcomes.push({
      id: `corpus:${u.id}`,
      off: offSnap,
      on: onSnap,
      matched: offSummary === onSummary,
      offStats: offLd.arenaStats,
      onStats: onLd.arenaStats,
    });
  }
  return outcomes;
}

const GROUP_D_E2E: readonly DiffCaseSpec[] = [
  {
    id: "e2e_p1_p2_p5_p8_p10_p11",
    group: "D",
    entry: "run",
    expectOff: { outcomeKind: "ok", returnValue: "2072:i64" },
    source: `
struct Node { kind: i64, inferred: i64, opt: i64? }
impl Node {
  fn score(self) -> i64 { return self.kind + self.inferred }
  fn bump(mut self) -> void { self.inferred = self.inferred + 1 }
  fn eq(self, other: Node) -> bool { return self.kind == other.kind }
}
fn inc_i64(mut x: i64) -> void { x = x + 1 }
fn run() -> i64 ! ArenaError {
  val a: BumpArena = BumpArena.new(256)
  val p: arena(mut) Node = new arena(a) Node { kind: 10, inferred: 1, opt: 5 }
  val ro: arena Node = p
  if !(p == ro) { return -1 }
  val nums: arena(mut) []i64 = a.alloc_slice_fill(3, 4)
  var sum_m: i64 = 0
  if true {
    var m: mut []i64 = nums.get_mut()?
    m[1] = 20
    inc_i64(mut m[2])
    sum_m = m[0] + m[1] + m[2]
  }
  p.get_mut()?.kind = 15
  var r_val: i64 = 0
  if true {
    val v1: Node = p.get()?
    r_val = v1.kind + sum_m
  }
  // P10 (cx02) 冲突
  var e1: i64 = 0
  var orig1: i64 = 0
  if true {
    val r: Node = p.get()?
    p.set(Node { kind: 99, inferred: 0, opt: null }) catch e {
      if e is ArenaError.Borrowed { e1 = 1 } else { e1 = -1 }
    }
    orig1 = r.kind
  }
  var e2_kind: i64 = 0
  if true {
    val _g: Node = p.get_mut()?
    val e2: Node = p.get() catch e {
      if e is ArenaError.Borrowed { Node { kind: 2, inferred: 0, opt: null } } else { Node { kind: -2, inferred: 0, opt: null } }
    }
    e2_kind = e2.kind
  }
  val s: arena(mut) []i64 = a.alloc_slice_fill(4, 5)
  val sub: arena(mut) []i64 = s[0..2]
  var e3: i64 = 0
  var orig3: i64 = 0
  if true {
    val sv: []i64 = sub.get()?
    s.at(1).set(999) catch e {
      if e is ArenaError.Borrowed { e3 = 3 } else { e3 = -3 }
    }
    orig3 = sv[1]
  }
  return r_val + (e1 * 1000 + orig1 * 100 + e2_kind * 10 + e3 + orig3) - 500
}
`,
  },
  {
    id: "e2e_t2_rebuild_str",
    group: "D",
    entry: "run",
    expectOff: { outcomeKind: "fault", faultCode: "ARENA_STALE_ACCESS" },
    source: `
struct TextDoc { arena: BumpArena, text: arena str }
impl TextDoc {
  @safe("T2 重建宿主后访问旧 arena str")
  fn peek(mut self) -> isize {
    val old_s: arena str = self.text
    self.arena = BumpArena.new(64)
    val sv: str = *old_s
    return sv.len()
  }
}
fn run() -> isize {
  val a: BumpArena = BumpArena.new(64)
  val s: arena str = a.alloc_str("abc")
  var d = TextDoc { arena: own a, text: s }
  return d.peek()
}
`,
  },
  {
    id: "e2e_t4_closure_copy_stale",
    group: "D",
    entry: "run",
    expectOff: { outcomeKind: "fault", faultCode: "ARENA_STALE_ACCESS" },
    source: `
struct Node { kind: i64 }
@safe("T4 闭包 copy 捕获失效")
fn run() -> i64 {
  val a: BumpArena = BumpArena.new(64)
  val p: arena Node = new arena(a) Node { kind: 9 }
  val f = fn[p]() -> i64 {
    @safe("T4 内层")
    return p.kind
  }
  drop a
  return f()
}
`,
  },
  {
    id: "e2e_b04_neg_len",
    group: "D",
    entry: "run",
    expectOff: { outcomeKind: "fault", faultCode: "BAD_LENGTH" },
    source: `
fn run() -> isize {
  val a: BumpArena = BumpArena.new(64)
  val s: arena(mut) []i64 = a.alloc_slice_fill(-1, 0)
  return s.len()
}
`,
  },
  {
    id: "e2e_p38_slice_get_then_get_mut_borrowed",
    group: "D",
    entry: "run",
    expectOff: { outcomeKind: "err", errorVariant: "ArenaError.Borrowed" },
    source: `
fn f(s1: arena(mut) []i64, s2: arena(mut) []i64) -> i64 ! ArenaError {
  val r: []i64 = s1.get()?
  val m: mut []i64 = s2.get_mut()?
  return m[0] + r[0]
}
fn run() -> i64 ! ArenaError {
  val a: BumpArena = BumpArena.new(128)
  val s: arena(mut) []i64 = a.alloc_slice_fill(3, 5)
  return f(s, s)
}
`,
  },
  {
    id: "e2e_p38_slice_get_mut_then_get_borrowed",
    group: "D",
    entry: "run",
    expectOff: { outcomeKind: "err", errorVariant: "ArenaError.Borrowed" },
    source: `
fn f(s1: arena(mut) []i64, s2: arena(mut) []i64) -> i64 ! ArenaError {
  val m: mut []i64 = s1.get_mut()?
  val r: []i64 = s2.get()?
  return m[0] + r[0]
}
fn run() -> i64 ! ArenaError {
  val a: BumpArena = BumpArena.new(128)
  val s: arena(mut) []i64 = a.alloc_slice_fill(3, 5)
  return f(s, s)
}
`,
  },
];

// ---------------------------------------------------------------------------
// 7. 辅助断言与 CLI 端到端开关检查
// ---------------------------------------------------------------------------

function verifyExpectedOff(id: string, off: DiffSnapshot, exp?: Partial<DiffSnapshot>): void {
  if (exp === undefined) return;
  if (exp.outcomeKind !== undefined) {
    assert.equal(off.outcomeKind, exp.outcomeKind, `${id} OFF 基准 outcomeKind 应为 ${exp.outcomeKind}，实际 ${fmtSnap(off)}`);
  }
  if (exp.returnValue !== undefined) {
    assert.equal(off.returnValue, exp.returnValue, `${id} OFF 基准 returnValue 应为 ${exp.returnValue}，实际 ${fmtSnap(off)}`);
  }
  if (exp.errorVariant !== undefined) {
    assert.equal(off.errorVariant, exp.errorVariant, `${id} OFF 基准 errorVariant 应为 ${exp.errorVariant}，实际 ${fmtSnap(off)}`);
  }
  if (exp.faultCode !== undefined) {
    assert.equal(off.faultCode, exp.faultCode, `${id} OFF 基准 faultCode 应为 ${exp.faultCode}，实际 ${fmtSnap(off)}`);
  }
}

function runAllInline(
  specs: readonly DiffCaseSpec[],
  onGenOpts: GenOptions,
  checkExpectOff: boolean,
): DiffOutcome[] {
  const out: DiffOutcome[] = [];
  for (const sp of specs) {
    const inputs = compileInline(sp.id, sp.source);
    const r = runSourceDiff(sp.id, inputs, null, sp.entry, onGenOpts);
    if (checkExpectOff) {
      verifyExpectedOff(sp.id, r.off, sp.expectOff);
      if (sp.expectElideDomain) {
        assert.ok(r.onStats.elidedDomainChecks > 0, `${sp.id} 应消除至少 1 处第 ① 类域检查，实际 ${JSON.stringify(r.onStats)}`);
      }
      if (sp.expectElideBorrow) {
        assert.ok(r.onStats.elidedBorrowEntries > 0, `${sp.id} 应消除至少 1 处第 ② 类借用登记，实际 ${JSON.stringify(r.onStats)}`);
      }
      if (sp.expectNoBorrowElide) {
        assert.equal(r.onStats.elidedBorrowEntries, 0, `${sp.id} 逃逸/非白名单借用绑定不得消除第 ② 类，实际 ${JSON.stringify(r.onStats)}`);
      }
    }
    out.push(r);
  }
  return out;
}

function verifyCliSwitch(): void {
  const dir = mkdtempSync(join(tmpdir(), "jenny_elide_cli_"));
  try {
    const f = join(dir, "cli_smoke.jn");
    writeFileSync(
      f,
      `
struct Node { kind: i64, extra: i64 }
@safe("CLI 开关测试")
fn sum(p: arena Node) -> i64 { return p.kind + p.extra + p.kind }
test "cli arena elide switch" {
  val a: BumpArena = BumpArena.new(64)
  val p: arena(mut) Node = new arena(a) Node { kind: 7, extra: 3 }
  assert(sum(p) == 17)
  val r: Node = p.get()?
  assert(r.kind == 7)
}
`.trimStart(),
      "utf8",
    );
    const runCli = (args: readonly string[], extraEnv: Record<string, string> = {}) =>
      spawnSync(process.execPath, ["src/jenny.ts", ...args], {
        cwd: compilerDir,
        encoding: "utf8",
        env: { ...process.env, ...extraEnv },
      });
    const rOff = runCli(["run", f]);
    assert.equal(rOff.status, 0, `jenny run (OFF) 失败：${rOff.stdout}\n${rOff.stderr}`);
    const rFlag = runCli(["run", "--elide-arena-checks", f]);
    assert.equal(rFlag.status, 0, `jenny run --elide-arena-checks 失败：${rFlag.stdout}\n${rFlag.stderr}`);
    const rEnv = runCli(["run", f], { JENNY_ELIDE_ARENA_CHECKS: "1" });
    assert.equal(rEnv.status, 0, `JENNY_ELIDE_ARENA_CHECKS=1 失败：${rEnv.stdout}\n${rEnv.stderr}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// ---------------------------------------------------------------------------
// 7b. jenny check 过检守卫（仅允许确属检查器静态拒绝或基线 D267 阻挡的用例列为例外）
// ---------------------------------------------------------------------------

/** 显式过检例外名单：key = 用例 ID，value = 不可过检的精确原因（陈旧例外将被断言拒绝；D267 修好后已清空） */
const CHECK_EXEMPTIONS: ReadonlyMap<string, string> = new Map();

function verifyCheckGate(
  inlineSpecs: readonly DiffCaseSpec[],
  crossSpecs: readonly CrossModSpec[],
): { checked: number; exempt: number } {
  const root = mkdtempSync(join(tmpdir(), "jenny_e41_check_"));
  let checked = 0;
  let exempt = 0;
  const seenIds = new Set<string>();
  try {
    const verifyOne = (id: string, filePath: string): void => {
      seenIds.add(id);
      const reason = CHECK_EXEMPTIONS.get(id);
      let errors = 0;
      let diagSummary = "";
      let crashed = false;
      try {
        const res = checkFile(filePath, false);
        errors = res.errors;
        if (errors > 0) {
          const codes = [
            ...new Set([
              ...res.current.segs.flatMap((s) => s.diagnostics).filter((d) => !d.code?.startsWith("W")).map((d) => `${d.code}:${d.message}`),
              ...res.paired.filter((p) => !p.diag.code?.startsWith("W")).map((p) => `${p.diag.code}:${p.diag.message}`),
            ]),
          ];
          diagSummary = codes.slice(0, 4).join(" | ");
        }
      } catch (e) {
        crashed = true;
        diagSummary = `${(e as Error).constructor.name}: ${(e as Error).message}`;
      }
      if (reason !== undefined) {
        assert.ok(
          crashed || errors > 0,
          `${id} 已列入 CHECK_EXEMPTIONS（${reason}），但实际 check 零错误——请移出陈旧例外名单`,
        );
        exempt++;
      } else {
        assert.ok(
          !crashed && errors === 0,
          `${id} 不在 CHECK_EXEMPTIONS 内，但 check 未通过（errors=${errors}）：${diagSummary}`,
        );
        checked++;
      }
    };

    for (const sp of inlineSpecs) {
      const f = join(root, `${sp.id}.jn`);
      writeFileSync(f, sp.source.trimStart(), "utf8");
      verifyOne(sp.id, f);
    }
    for (const spec of crossSpecs) {
      const dir = join(root, spec.id);
      const depDir = join(dir, "dep");
      mkdirSync(depDir, { recursive: true });
      writeFileSync(join(depDir, "Tapestry.toml"), `[package]\nname = "dep"\n`, "utf8");
      writeFileSync(join(depDir, "mod.jni"), spec.depJni.trimStart(), "utf8");
      writeFileSync(join(depDir, "mod.jn"), spec.depJn.trimStart(), "utf8");
      writeFileSync(
        join(dir, "Tapestry.toml"),
        `[package]\nname = "app"\n\n[dependencies]\ndep = { path = "dep" }\n`,
        "utf8",
      );
      const mainPath = join(dir, "app.jn");
      writeFileSync(mainPath, spec.mainJn.trimStart(), "utf8");
      verifyOne(spec.id, mainPath);
    }
    for (const key of CHECK_EXEMPTIONS.keys()) {
      assert.ok(seenIds.has(key), `CHECK_EXEMPTIONS 含不存在的用例 ID：${key}`);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
  return { checked, exempt };
}

// ---------------------------------------------------------------------------
// 8. 4 个故障注入变异自验（E-M1 / E-M2 / E-M3 / E-M4）
// ---------------------------------------------------------------------------

interface MutantCheckSpec {
  readonly label: string;
  readonly mutant: ArenaElideMutantKind;
  readonly mustCatchIds: readonly string[];
}

const MUTANT_CHECKS: readonly MutantCheckSpec[] = [
  {
    label: "E-M1",
    mutant: "ignore_alias_write",
    mustCatchIds: [
      "cx03_base_same_alias_default",
      "cx03_base_safe_alias_write",
      "cx03_base_read_then_alias_set",
      "cx03_base_mut_then_safe_deref",
      "cx03_alias_same_ptr",
      "cx03_paren_same_ptr",
      "cx03_xmod_alias_write",
    ],
  },
  {
    label: "E-M2",
    mutant: "ignore_unknown_call",
    mustCatchIds: [
      "cx01_base_ro_method_kill",
      "cx01_alias_ro_method_kill",
      "cx01_paren_ro_method_kill",
      "cx01_xmod_rebuild",
      "d268_user_assert_cb_kill",
      "t12b_base_safe_same",
      "t12b_base_method_recv_cb",
      "t12b_base_default_same",
      "t12b_alias_same",
      "t12b_paren_same",
      "t12b_xmod_cb_write",
      "drop_hook_inner_block_exit",
      "drop_hook_explicit_drop",
      "drop_hook_lifo_same_block",
      "drop_hook_stmt_temp",
      "drop_hook_assign_overwrite",
    ],
  },
  {
    label: "E-M3",
    mutant: "ignore_mut_arg_and_rebind",
    mustCatchIds: [
      "t1_base_safe_replace",
      "t1_base_default_replace",
      "t1_alias_safe_replace",
      "t1_paren_safe_replace",
      "t1_xmod_generic_replace",
      "t3_base_closure_rebind_safe",
      "t3_base_closure_rebind_default",
      "t3_base_direct_rebind_safe",
      "t3_base_drop_safe",
      "t3_alias_closure_rebind",
      "t3_paren_closure_rebind",
      "t3_xmod_closure_rebind",
      "drop_hook_class1_kill",
    ],
  },
  {
    label: "E-M4",
    mutant: "ignore_cf_merge_and_loop_clear",
    mustCatchIds: [
      "fc2_8_while_loop_kill",
      "fc2_8_for_loop_kill",
      "fc2_8_if_merge_kill",
      "fc2_8_inner_block_arena_drop",
    ],
  },
];

// ---------------------------------------------------------------------------
// 9. 主入口
// ---------------------------------------------------------------------------

function main(): number {
  const argv = process.argv.slice(2);
  const verbose = argv.includes("--verbose");
  const mutantArg = argv.find((a) => a.startsWith("--mutant="));
  const cliMutant = mutantArg !== undefined ? (mutantArg.slice("--mutant=".length) as ArenaElideMutantKind) : null;

  const allInline = [...GROUP_A_INLINE, ...GROUP_B_DROP_HOOK, ...GROUP_C_ELISION_AND_INTERACTION, ...GROUP_D_E2E];

  // 单变异 CLI 模式（用于 G2 先红实测）
  if (cliMutant !== null) {
    if (
      cliMutant !== "ignore_alias_write" &&
      cliMutant !== "ignore_unknown_call" &&
      cliMutant !== "ignore_mut_arg_and_rebind" &&
      cliMutant !== "ignore_cf_merge_and_loop_clear"
    ) {
      console.error(`未知 --mutant 值：${cliMutant}`);
      return 2;
    }
    const genOpts: GenOptions = { arenaElidePolicy: createArenaElidePolicy({ mutant: cliMutant }) };
    const res = [
      ...runAllInline(allInline, genOpts, false),
      ...runCrossModCases(genOpts, false),
    ];
    const diffs = res.filter((r) => !r.matched);
    for (const d of diffs) {
      console.log(`RED [${cliMutant}] ${d.id}: OFF=${fmtSnap(d.off)} vs ON=${fmtSnap(d.on)}`);
    }
    console.log(`mutant=${cliMutant}：${res.length} 例，捕获分歧 ${diffs.length} 例`);
    return diffs.length > 0 ? 1 : 0;
  }

  // 默认 E41 门禁模式：0) 非例外用例 check 零错误；1) 健全模式全量零分歧；2) 4 变异全量必红；3) CLI 开关验证
  const checkSummary = verifyCheckGate(allInline, GROUP_A_CROSS_MOD);
  const soundOpts: GenOptions = { elideArenaChecks: true };
  const inlineRes = runAllInline(allInline, soundOpts, true);
  const xmodRes = runCrossModCases(soundOpts, true);
  const corpusRes = runArenaCorpusDiff(soundOpts);
  const allRes = [...inlineRes, ...xmodRes, ...corpusRes];

  let totalAccess = 0;
  let totalElidedDom = 0;
  let totalElidedBor = 0;
  let totalCollisions = 0;
  const divergences: DiffOutcome[] = [];

  for (const r of allRes) {
    totalAccess += r.onStats.totalChecks;
    totalElidedDom += r.onStats.elidedDomainChecks;
    totalElidedBor += r.onStats.elidedBorrowEntries;
    totalCollisions += r.onStats.siteCollisions;
    if (r.offStats.elidedDomainChecks !== 0 || r.offStats.elidedBorrowEntries !== 0) {
      throw new Error(`${r.id} 关消除态不应消除任何检查：${JSON.stringify(r.offStats)}`);
    }
    if (!r.matched) divergences.push(r);
    if (verbose) {
      console.log(
        `${r.matched ? "ok" : "FAIL"} ${r.id}  OFF=${fmtSnap(r.off)}  ON=${fmtSnap(r.on)}  dom=${r.onStats.elidedDomainChecks} bor=${r.onStats.elidedBorrowEntries} col=${r.onStats.siteCollisions}`,
      );
    }
  }

  if (divergences.length > 0) {
    for (const d of divergences) {
      console.error(`❌ 分歧 ${d.id}: OFF=${fmtSnap(d.off)} vs ON=${fmtSnap(d.on)}`);
    }
    console.error(`失败：健全模式发现 ${divergences.length} 处分歧`);
    return 1;
  }
  assert.equal(totalCollisions, 0, `全量套件站点键碰撞应为 0，实际 ${totalCollisions}`);
  assert.ok(totalElidedDom > 0, "全量套件第 ① 类消除计数应 > 0");
  assert.ok(totalElidedBor > 0, "全量套件第 ② 类消除计数应 > 0");

  // 2) 3 个故障注入变异自验
  const mutantSummaries: string[] = [];
  for (const mc of MUTANT_CHECKS) {
    const mOpts: GenOptions = { arenaElidePolicy: createArenaElidePolicy({ mutant: mc.mutant }) };
    const mRes = [
      ...runAllInline(allInline, mOpts, false),
      ...runCrossModCases(mOpts, false),
    ];
    const caught = new Set(mRes.filter((r) => !r.matched).map((r) => r.id));
    const missed = mc.mustCatchIds.filter((id) => !caught.has(id));
    if (missed.length > 0) {
      console.error(`❌ 变异 ${mc.label} (${mc.mutant}) 漏抓：${missed.join(", ")}`);
      return 1;
    }
    mutantSummaries.push(`${mc.label} 抓 ${caught.size} 例`);
  }

  // 3) CLI 开关验证
  verifyCliSwitch();

  console.log(
    `通过：${allRes.length} 例（对抗 ${inlineRes.length + xmodRes.length} [check 过检 ${checkSummary.checked} / 例外 ${checkSummary.exempt}] + 语料正例 ${corpusRes.length}）分歧 0，访问点 ${totalAccess}，消除 ① ${totalElidedDom} / ② ${totalElidedBor}，站点碰撞 ${totalCollisions}；变异自验 ${mutantSummaries.join("、")}；CLI 开关通过`,
  );
  return 0;
}

process.exit(main());
