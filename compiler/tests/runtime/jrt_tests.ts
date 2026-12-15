// ============================================================================
// jrt 审计运行时自检（M2b-1 R1）：node tests/runtime/jrt_tests.ts
// 计划 §6 R1 验收：每类违例至少一条“必报”与一条“不报”。
// 这里直接调用 jrt 接口，模拟生成代码将要发出的调用序列；语义依据见 R0 对照表各节。
// ============================================================================

import assert from "node:assert/strict";
import {
  Fault,
  Runtime,
  StepLimit,
  TypeConfusion,
  Violation,
  type ViolationKind,
  type Box,
  type EnumV,
  type Rec,
  type SlotBufV,
  type GcRefV,
  type GcWeakV,
  type GcGuardV,
  type GcObj,
  type RuntimeGcTypeDesc,
  type GcTraceFilter,
  JN_GC_FATAL_FAULT_CODES,
  JN_GC_FLAG_ACCESSED,
  JN_GC_FLAG_DEAD,
  JN_GC_FLAG_MARKED,
  assertTraceableLiveCountConsistent,
  builtinHostOf,
  checkBuiltinPreconditions,
  normalizeSlotTy,
  resolveRecKey,
  wrap,
} from "../../runtime/jrt.ts";
import {
  defineGcType,
  detachByDesc,
  gcMarkFromRoots,
  shouldTriggerFallbackCollect,
  validateGcTypeTable,
  visitGcObj,
} from "../../runtime/gc_rt.ts";
import { PANIC_LEVELS } from "../../src/diagnostics/registry.gen.ts";
import {
  jrtExtractTrueGcSlots,
  verifyGcTruthConservation,
} from "../../runtime/gc_audit.ts";
import {
  GOLDEN_STREAM_SCHEMA_VERSION,
  serializeGoldenStream,
  validateGoldenEvent,
  validateGoldenHeader,
  type GoldenStreamEvent,
  type GoldenStreamHeader,
} from "../../runtime/golden_stream.ts";
import { load, runOne } from "../../src/backend/js/run.ts";
import { checkerVerdict } from "../../src/backend/js/corpus.ts";
import {
  BUILTIN_PRECOND_HOSTS,
  NEXT10_HOST_TO_PRECOND_HOST,
  lookupBuiltinPrecondHost,
  type BuiltinPrecondHost,
} from "../../src/core/builtin_precond_hosts.ts";
import { builtinPreconditionEntries } from "../../src/sema/builtin_sync.ts";
import { BUILTIN_PRECONDITIONS, BUILTIN_METHODS_RAW, BUILTIN_TARGET_ALIASES } from "../../src/sema/builtins.gen.ts";
import { BUILTIN_METHODS } from "../../src/sema/builtins.ts";
import { BASE_BUILTIN_INDEX } from "../../src/sema/builtin_index.ts";
import { expandTargetAliasMethodSig } from "../../src/sema/builtin_target_alias.ts";
import { printType } from "../../src/frontend/ast_printer.ts";

let passed = 0;
function test(name: string, fn: () => void): void {
  fn();
  passed += 1;
  console.log(`ok ${passed} - ${name}`);
}

function expectViolation(kind: ViolationKind, fn: () => void): void {
  try {
    fn();
  } catch (e) {
    if (e instanceof Violation) {
      assert.equal(e.kind, kind, e.message);
      return;
    }
    throw e;
  }
  assert.fail(`应报 ${kind}，实际无违例`);
}

function expectFault(name: string, fn: () => void): void {
  try {
    fn();
  } catch (e) {
    if (e instanceof Fault) {
      assert.equal(e.fault, name, e.message);
      return;
    }
    throw e;
  }
  assert.fail(`应报故障 ${name}`);
}

const S = "t";

// ---- 槽：READ_MOVED / READ_UNINIT / 出口析构 -------------------------------------

test("READ_MOVED 必报：own 之后再读", () => {
  const rt = new Runtime();
  rt.enter();
  const p = rt.decl("p", rt.box("Node", 1n, S), true, S);
  const q = rt.move(p, S);
  expectViolation("READ_MOVED", () => rt.read(p, S));
  rt.dropValue(q, S);
  rt.exit(S);
});

test("READ_MOVED 不报：own 之后重新赋值再读（覆写三步对 Moved 跳过旧值）", () => {
  const rt = new Runtime();
  rt.enter();
  const p = rt.decl("p", rt.box("Node", 1n, S), true, S);
  rt.dropValue(rt.move(p, S), S);
  rt.assign(p, rt.box("Node", 2n, S), S);
  assert.equal(rt.deref(rt.read(p, S), S), 2n);
  rt.exit(S);
  assert.deepEqual(rt.leaks(), []);
});

test("READ_UNINIT 必报 / 不报", () => {
  const rt = new Runtime();
  rt.enter();
  const x = rt.decl("x", undefined, true, S);
  expectViolation("READ_UNINIT", () => rt.read(x, S));
  rt.assign(x, 5n, S);
  assert.equal(rt.read(x, S), 5n);
  rt.exit(S);
});

// ---- 资源：DOUBLE_DROP / LEAK ---------------------------------------------------

test("DOUBLE_DROP 必报：重复的 heap 句柄各自析构", () => {
  const rt = new Runtime();
  rt.enter();
  const b = rt.box("Node", 1n, S);
  rt.decl("a", b, true, S);
  rt.decl("c", rt.copy(b), true, S); // UniqueMove 被复制（检查器会拒绝的写法）
  expectViolation("DOUBLE_DROP", () => rt.exit(S));
});

test("DOUBLE_DROP 不报：own 移交后只有新主析构", () => {
  const rt = new Runtime();
  rt.enter();
  const a = rt.decl("a", rt.box("Node", 1n, S), true, S);
  rt.decl("c", rt.move(a, S), true, S);
  rt.exit(S);
  assert.deepEqual(rt.leaks(), []);
});

test("DOUBLE_DROP 必报：带钩子的实例被析构两次，钩子只运行一次", () => {
  const rt = new Runtime();
  let hooks = 0;
  rt.defineType("Res", { fields: ["fd"], hook: () => (hooks += 1) });
  const r = rt.rec("Res", { fd: 3n }, S);
  rt.dropValue(r, S);
  expectViolation("DOUBLE_DROP", () => rt.dropValue(r, S));
  assert.equal(hooks, 1);
});

test("LEAK 必报 / 不报", () => {
  const rt = new Runtime();
  rt.enter();
  const p = rt.decl("p", rt.box("Node", 1n, S), true, S);
  rt.move(p, S); // 移出后无人接手
  rt.exit(S);
  assert.deepEqual(rt.leaks().map((v) => v.kind), ["LEAK"]);
  const ok = new Runtime();
  ok.enter();
  ok.decl("p", ok.box("Node", 1n, S), true, S);
  ok.exit(S);
  assert.deepEqual(ok.leaks(), []);
});

test("LEAK 不报：非拥有槽（只读形参、借用绑定）出口不析构，也不计入", () => {
  const rt = new Runtime();
  rt.enter();
  const owner = rt.decl("owner", rt.box("Node", 1n, S), true, S);
  rt.enter();
  rt.decl("borrowed", rt.read(owner, S), false, S);
  rt.exit(S);
  assert.equal(rt.events.length, 0);
  rt.exit(S);
  assert.deepEqual(rt.leaks(), []);
  assert.equal(rt.events.length, 1);
});

// ---- 位置引用：UAF / STALE_REF ---------------------------------------------------

test("UAF 必报：堆块释放后经位置引用读", () => {
  const rt = new Runtime();
  const b = rt.box("Node", 7n, S);
  const l = rt.boxLoc(b, S);
  rt.dropValue(b, S);
  expectViolation("UAF", () => rt.lread(l, S));
});

test("UAF 必报：作用域结束后经位置引用读内层槽", () => {
  const rt = new Runtime();
  rt.enter();
  const x = rt.decl("x", 1n, true, S);
  const l = rt.loc(x, [], S);
  rt.exit(S);
  expectViolation("UAF", () => rt.lread(l, S));
});

test("STALE_REF 必报：内联值被 own 移走后经旧位置引用读（值对象仍存活）", () => {
  const rt = new Runtime();
  rt.defineType("Pair", { fields: ["a", "b"], hook: null });
  rt.enter();
  const p = rt.decl("p", rt.rec("Pair", { a: 1n, b: 2n }, S), true, S);
  const l = rt.loc(p, ["a"], S);
  rt.decl("q", rt.move(p, S), true, S);
  expectViolation("STALE_REF", () => rt.lread(l, S));
  rt.exit(S);
});

test("STALE_REF 必报：槽被覆写后经旧位置引用读；不报：覆写前读", () => {
  const rt = new Runtime();
  rt.enter();
  const x = rt.decl("x", 1n, true, S);
  const l = rt.loc(x, [], S);
  assert.equal(rt.lread(l, S), 1n);
  rt.assign(x, 2n, S);
  expectViolation("STALE_REF", () => rt.lread(l, S));
  rt.exit(S);
});

// ---- 视图：Vec 重新分配、pop、String 释放 ---------------------------------------

test("STALE_REF 必报：as_slice 之后 push（最坏情况：每次 push 都重新分配）", () => {
  const rt = new Runtime();
  const v = rt.vec("i64", S);
  rt.push(v, 1n, S);
  const s = rt.asSlice(v, S);
  rt.push(v, 2n, S);
  expectViolation("STALE_REF", () => rt.elemLoc(s, 0n, S));
  rt.dropValue(v, S);
  assert.deepEqual(rt.leaks(), []);
});

test("视图不报：as_slice 之后只读访问；push 之前视图已用完", () => {
  const rt = new Runtime();
  const v = rt.vec("i64", S);
  rt.push(v, 1n, S);
  rt.push(v, 2n, S);
  const s = rt.asSlice(v, S);
  assert.equal(rt.lread(rt.elemLoc(s, 1n, S), S), 2n);
  assert.equal(rt.len(s, S), 2n);
  rt.push(v, 3n, S);
  rt.dropValue(v, S);
  assert.deepEqual(rt.leaks(), []);
});

test("STALE_REF 必报：缓冲区释放或重新分配后读切片长度（空切片与非空切片）", () => {
  const rt = new Runtime();
  const e = rt.vec("i64", S);
  const se = rt.asSlice(e, S);
  rt.dropValue(e, S);
  expectViolation("STALE_REF", () => rt.len(se, S));
  const v = rt.vec("i64", S);
  rt.push(v, 1n, S);
  const s = rt.asSlice(v, S);
  rt.dropValue(v, S);
  expectViolation("STALE_REF", () => rt.len(s, S));
  const w = rt.vec("i64", S);
  rt.push(w, 1n, S);
  const sw = rt.asSlice(w, S);
  rt.push(w, 2n, S);
  expectViolation("STALE_REF", () => rt.len(sw, S));
  rt.dropValue(w, S);
  assert.deepEqual(rt.leaks(), []);
});

test("UAF 必报：元素被 pop 后经切片视图读", () => {
  const rt = new Runtime();
  const v = rt.vec("i64", S);
  rt.push(v, 1n, S);
  const s = rt.asSlice(v, S);
  rt.pop(v, S);
  expectViolation("UAF", () => rt.lread(rt.elemLoc(s, 0n, S), S));
  rt.dropValue(v, S);
});

test("UAF 必报：String 最后一份持有释放后经 str 视图读；不报：另一份持有仍在", () => {
  const rt = new Runtime();
  const a = rt.string("hello", S);
  const b = rt.copy(a); // SharedValue：计数加一，共享缓冲
  const w = rt.asStr(a, S);
  rt.dropValue(a, S);
  assert.equal(rt.text(w, S), "hello"); // b 仍持有
  rt.dropValue(b, S);
  expectViolation("UAF", () => rt.text(w, S));
  assert.deepEqual(rt.leaks(), []);
});

test("push_str（R0 G2）：self 改指新缓冲区，旧视图在最后持有释放后失效", () => {
  const rt = new Runtime();
  rt.enter();
  const s = rt.decl("s", rt.string("ab", S), true, S);
  const w = rt.asStr(rt.read(s, S), S);
  rt.pushStr(rt.loc(s, [], S), rt.literal("c"), S);
  assert.equal(rt.text(rt.read(s, S), S), "abc");
  expectViolation("UAF", () => rt.text(w, S));
  rt.exit(S);
  assert.deepEqual(rt.leaks(), []);
});

test("literal 视图永不失效、不计泄漏", () => {
  const rt = new Runtime();
  const w = rt.asStr(rt.literal("k"), S);
  assert.equal(rt.text(w, S), "k");
  assert.deepEqual(rt.leaks(), []);
});

// ---- 析构次序与两阶段（core/02 §3.2） -------------------------------------------

test("出口按声明逆序析构；Vec 先收缩再逐元素析构", () => {
  const rt = new Runtime();
  rt.enter();
  rt.decl("a", rt.box("A", 0n, S), true, S);
  const v = rt.vec("heap B", S);
  rt.push(v, rt.box("B", 0n, S), S);
  rt.decl("v", v, true, S);
  rt.decl("c", rt.box("C", 0n, S), true, S);
  rt.events.length = 0;
  rt.exit(S);
  assert.deepEqual(
    rt.events.map((e) => `${e.what}:${e.type}`),
    ["box:C", "box:B", "buf:Vec<heap B>", "box:A"],
  );
});

test("两阶段：钩子先运行，钩子内移出的字段第 2 阶段跳过，其余字段逆序析构", () => {
  const rt = new Runtime();
  const order: string[] = [];
  rt.defineType("Conn", {
    fields: ["buf", "log", "fd"],
    hook: (self) => {
      order.push("hook");
      rt.dropValue(rt.moveField(self, "log", S), S); // 钩子内 own self.log
    },
  });
  const c = rt.rec("Conn", { buf: rt.box("Buf", 0n, S), log: rt.box("Log", 0n, S), fd: 3n }, S);
  rt.dropValue(c, S);
  assert.deepEqual(order, ["hook"]);
  assert.deepEqual(rt.events.map((e) => `${e.what}:${e.type}`), ["box:Log", "inst:Conn", "box:Buf"]);
  assert.deepEqual(rt.leaks(), []);
});

test("覆写三步：先写入新值、后析构旧值；旧值钩子运行时位置已持有新值", () => {
  const rt = new Runtime();
  rt.enter();
  let seen: unknown = null;
  const x = rt.decl("x", undefined, true, S);
  rt.defineType("T", { fields: ["n"], hook: () => (seen = rt.field(rt.read(x, S), "n", S)) });
  rt.assign(x, rt.rec("T", { n: 1n }, S), S);
  rt.assign(x, rt.rec("T", { n: 2n }, S), S);
  assert.equal(seen, 2n);
  rt.exit(S);
  assert.deepEqual(rt.leaks(), []);
});

test("P-28：*p = rhs 经 derefPlace 写盒内容——先写入新值、后析构旧值（钩子运行时盒里已是新值），盒本身不变；own *p 拆盒释放堆壳、p 置 Moved", () => {
  const rt = new Runtime();
  rt.enter();
  let seen: unknown = null;
  let b: ReturnType<typeof rt.box> | null = null;
  rt.defineType("T", { fields: ["n"], hook: () => (seen = rt.field(rt.deref(b as ReturnType<typeof rt.box>, S), "n", S)) });
  b = rt.box("T", rt.rec("T", { n: 1n }, S), S);
  const p = rt.decl("p", b, true, S);
  rt.lwrite(rt.derefPlace(rt.place(p, S), S), rt.rec("T", { n: 2n }, S), S);
  assert.equal(seen, 2n, "旧值钩子运行时，盒内必须已是新值（先写后析构）");
  assert.equal(rt.read(p, S), b, "盒本身（地址）不变");
  const out = rt.takeDeref(rt.place(p, S), S);
  assert.equal(rt.field(out, "n", S), 2n);
  expectViolation("UAF", () => rt.deref(b, S));
  expectViolation("READ_MOVED", () => rt.read(p, S));
  rt.exit(S);
});

test("drop x 提前析构，出口不再重复", () => {
  const rt = new Runtime();
  rt.enter();
  const p = rt.decl("p", rt.box("Node", 1n, S), true, S);
  rt.dropCell(p, S);
  expectViolation("READ_MOVED", () => rt.read(p, S));
  rt.exit(S);
  assert.equal(rt.events.length, 1);
});

// ---- 故障与整数（core/01 §1.3、§2） ---------------------------------------------

test("INDEX_OUT_OF_BOUNDS 先于访问", () => {
  const rt = new Runtime();
  const v = rt.vec("i64", S);
  rt.push(v, 1n, S);
  expectFault("INDEX_OUT_OF_BOUNDS", () => rt.elemLoc(v, 1n, S));
  expectFault("INDEX_OUT_OF_BOUNDS", () => rt.elemLoc(v, -1n, S));
  expectFault("INDEX_OUT_OF_BOUNDS", () => rt.subSlice(rt.asSlice(v, S), 0n, 2n, S));
  assert.equal(rt.lread(rt.elemLoc(v, 0n, S), S), 1n);
  rt.dropValue(v, S);
});

test("整数：溢出、除零、MIN / -1、移位量越界为故障；边界值不报", () => {
  const rt = new Runtime();
  expectFault("INTEGER_OVERFLOW", () => rt.add(127n, 1n, "i8", S));
  expectFault("INTEGER_OVERFLOW", () => rt.sub(0n, 1n, "u8", S));
  expectFault("INTEGER_OVERFLOW", () => rt.neg(-128n, "i8", S));
  expectFault("DIVIDE_BY_ZERO", () => rt.div(1n, 0n, "i64", S));
  expectFault("DIVIDE_BY_ZERO", () => rt.rem(1n, 0n, "i64", S));
  expectFault("INTEGER_OVERFLOW", () => rt.div(-(1n << 63n), -1n, "i64", S));
  expectFault("INTEGER_OVERFLOW", () => rt.rem(-128n, -1n, "i8", S));
  expectFault("INTEGER_OVERFLOW", () => rt.shl(1n, 8n, "u8", S));
  expectFault("INTEGER_OVERFLOW", () => rt.shr(1n, -1n, "i32", S));
  assert.equal(rt.add(126n, 1n, "i8", S), 127n);
  assert.equal(rt.div(-7n, 2n, "i64", S), -3n); // 向零取整
  assert.equal(rt.rem(-7n, 2n, "i64", S), -1n);
  assert.equal(rt.shl(0xffn, 4n, "u8", S), 0xf0n); // 移出的位丢弃，不算溢出
  assert.equal(rt.shr(-8n, 1n, "i32", S), -4n); // 算术右移
});

test(".as<T>() 截断不故障；浮点转整饱和、NaN 得 0；try_as 越界为 null", () => {
  const rt = new Runtime();
  assert.equal(rt.asInt(300n, "u8"), 44n);
  assert.equal(rt.asInt(255n, "i8"), -1n);
  assert.equal(wrap(-1n, "u16"), 65535n);
  assert.equal(rt.floatToInt(1e30, "i32"), 2147483647n);
  assert.equal(rt.floatToInt(-2.9, "i32"), -2n);
  assert.equal(rt.floatToInt(Number.NaN, "i64"), 0n);
  assert.equal(rt.tryAsInt(300n, "u8"), null);
  assert.equal(rt.tryAsInt(200n, "u8"), 200n);
});

test("计步：超出预算抛 StepLimit（计划 §3.1 T 类），不是违例", () => {
  const rt = new Runtime(10);
  assert.throws(() => {
    for (;;) rt.tick();
  }, StepLimit);
});

test("subLoc：字段子路径读写，与整数 sub 不冲突（防同名方法覆盖）", () => {
  const rt = new Runtime();
  rt.defineType("P", { fields: ["x", "y"], hook: null });
  rt.enter();
  const p = rt.decl("p", rt.rec("P", { x: 1n, y: 2n }, S), true, S);
  const ly = rt.subLoc(rt.loc(p, [], S), "y");
  assert.equal(rt.lread(ly, S), 2n);
  rt.lwrite(ly, 5n, S);
  assert.equal(rt.field(rt.read(p, S), "y", S), 5n);
  assert.equal(rt.sub(5n, 2n, "i64", S), 3n);
  rt.exit(S);
});

test("复制：TrivialCopy 记录按值，改副本不影响原值", () => {
  const rt = new Runtime();
  rt.defineType("P", { fields: ["x"], hook: null });
  const a = rt.rec("P", { x: 1n }, S);
  const b = rt.copy(a);
  if (b === null || typeof b !== "object" || !("k" in b) || b.k !== "rec") assert.fail();
  b.f.x = 9n;
  assert.equal(rt.field(a, "x", S), 1n);
});

// ---- S2.1：new stack 帧栈动态分配（next/07 §2–§4） --------------------------------

test("new stack：allocStack 产出定长切片视图，fill 逐元素复制，下标读写正常", () => {
  const rt = new Runtime();
  rt.enter();
  const m = rt.stackMark();
  const w = rt.allocStack(rt.int(3n, "i64"), rt.int(7n, "i64"), S);
  assert.equal(rt.len(w, S), 3n);
  rt.lwrite(rt.index(w, rt.int(0n, "i64"), S), rt.int(9n, "i64"), S);
  const e1 = rt.lread(rt.index(w, rt.int(1n, "i64"), S), S);
  assert.ok(e1 !== null && typeof e1 === "object" && "k" in e1 && e1.k === "int" && e1.v === 7n);
  rt.stackRestore(m, S);
  assert.deepEqual(rt.leaks(), []);
  rt.exit(S);
});

test("new stack：fill 记录值逐元素深复制——改一个元素不影响其余", () => {
  const rt = new Runtime();
  rt.defineType("P", { fields: ["x"], hook: null });
  rt.enter();
  const m = rt.stackMark();
  const w = rt.allocStack(rt.int(2n, "i64"), rt.rec("P", { x: 7n }, S), S);
  const a = rt.lread(rt.index(w, rt.int(0n, "i64"), S), S);
  rt.lwrite(rt.index(w, rt.int(0n, "i64"), S), rt.rec("P", { x: 9n }, S), S);
  const b = rt.lread(rt.index(w, rt.int(1n, "i64"), S), S);
  assert.ok(b !== null && typeof b === "object" && "k" in b && b.k === "rec");
  assert.equal(rt.field(b, "x", S), 7n);
  void a;
  rt.stackRestore(m, S);
  rt.exit(S);
});

test("new stack：BAD_LENGTH——负长度与超单次上限为可恢复故障（G-37 统一故障）", () => {
  const rt = new Runtime();
  rt.enter();
  expectFault("BAD_LENGTH", () => rt.allocStack(rt.int(-1n, "i64"), 0n, S));
  expectFault("BAD_LENGTH", () => rt.allocStack(rt.int(BigInt(1 << 23), "i64"), 0n, S));
  rt.exit(S);
});

test("new stack：非整数长度按类型混淆判（验收 B1；实参错误才报 BAD_LENGTH）", () => {
  const rt = new Runtime();
  rt.enter();
  assert.throws(() => rt.allocStack(true, 0n, S), TypeConfusion);
  assert.throws(() => rt.allocStack(rt.literal("x"), 0n, S), TypeConfusion);
  rt.exit(S);
});

test("new stack：stackRestore 后视图访问报 STALE_REF，元素位置报 UAF", () => {
  const rt = new Runtime();
  rt.enter();
  const m = rt.stackMark();
  const w = rt.allocStack(rt.int(2n, "i64"), rt.int(1n, "i64"), S);
  const loc = rt.index(w, rt.int(0n, "i64"), S);
  rt.stackRestore(m, S);
  expectViolation("STALE_REF", () => rt.len(w, S));
  expectViolation("UAF", () => rt.lread(loc, S));
  rt.exit(S);
});

test("new stack：水位恢复只折叠 mark 之后的分配；内层恢复不动外层缓冲", () => {
  const rt = new Runtime();
  rt.enter();
  const outer = rt.stackMark();
  const w0 = rt.allocStack(rt.int(1n, "i64"), rt.int(1n, "i64"), S);
  const inner = rt.stackMark();
  const w1 = rt.allocStack(rt.int(1n, "i64"), rt.int(2n, "i64"), S);
  rt.stackRestore(inner, S);
  expectViolation("STALE_REF", () => rt.len(w1, S));
  assert.equal(rt.len(w0, S), 1n); // 外层视图仍有效
  rt.stackRestore(outer, S);
  expectViolation("STALE_REF", () => rt.len(w0, S));
  rt.stackRestore(outer, S); // 幂等：重复恢复到同一水位不重复析构
  assert.deepEqual(rt.leaks(), []);
  rt.exit(S);
});

// ---- J1/J2：[N]T→[]T 整体降级与右值实参稳定化（总计划 §8.8） ----------------------

test("demote：数组位置降级为指向宿主存储的视图；宿主释放后访问报 UAF（J1）", () => {
  const rt = new Runtime();
  rt.enter();
  const a = rt.decl("a", rt.arr([rt.int(7n, "u8"), rt.int(8n, "u8")]), true, S);
  const v = rt.demote(rt.place(a, S), S);
  assert.ok(v !== null && typeof v === "object" && v.k === "view", "降级应产出切片视图");
  // 宿主存活期间视图可读
  const e = rt.lread(rt.index(v, rt.int(0n, "i64"), S), S);
  assert.ok(e !== null && typeof e === "object" && e.k === "int" && e.v === 7n);
  rt.exit(S); // 宿主帧出边
  expectViolation("UAF", () => rt.index(v, rt.int(0n, "i64"), S));
});

test("demote：宿主被覆写后降级视图访问报 STALE_REF（J1 代际校验）", () => {
  const rt = new Runtime();
  rt.enter();
  const a = rt.decl("a", rt.arr([rt.int(7n, "u8")]), true, S);
  const v = rt.demote(rt.place(a, S), S);
  rt.store(a, rt.arr([rt.int(0n, "u8")]), S); // 覆写宿主 → 代际翻转
  expectViolation("STALE_REF", () => rt.index(v, rt.int(0n, "i64"), S));
  rt.exit(S);
});

test("demote：非数组目标原样读值通过（视图位置取副本、纯值直通）", () => {
  const rt = new Runtime();
  rt.enter();
  const v = rt.decl("v", rt.vec("u8", S), true, S);
  const s = rt.decl("s", rt.asSlice(rt.place(v, S), S), true, S);
  const sv = rt.demote(rt.place(s, S), S); // 切片视图不是数组记录：按位取副本
  assert.ok(sv !== null && typeof sv === "object" && sv.k === "view");
  const n = rt.demote(9n, S);
  assert.equal(n, 9n);
  rt.exit(S);
});

test("stabilize：右值临时槽移出值入形参槽，普通位置保持借用（J2）", () => {
  const rt = new Runtime();
  rt.enter();
  const rv = rt.tmpRval(rt.arr([rt.int(1n, "u8")]), S);
  const v = rt.stabilize(rv, S); // 移出右值槽：返回值本体
  assert.ok(v !== null && typeof v === "object" && v.k === "rec" && v.t === "[]");
  const b = rt.decl("b", rt.int(1n, "i64"), true, S);
  const bp = rt.place(b, S);
  assert.equal(rt.stabilize(bp, S), bp, "普通位置应原样返回（保持借用）");
  rt.exit(S);
});

test("stabilize：右值切片实参入槽后可重复读取与覆写，不误报 STALE_REF（J2）", () => {
  const rt = new Runtime();
  rt.enter();
  const b = rt.decl("b", rt.arr([rt.int(1n, "u8"), rt.int(2n, "u8"), rt.int(3n, "u8")]), true, S);
  const range = rt.rec("Range", { start: rt.int(0n, "isize"), end: rt.int(2n, "isize") }, S);
  const arg = rt.index(rt.place(b, S), range, S); // b[0..2] → 右值临时视图
  const p = rt.decl("p", rt.stabilize(arg, S), true, S);
  // 被调内重复读取与覆写：第二次读不再把已物化的值当移出
  const h = rt.decl("h", rt.use(rt.place(p, S), S), true, S);
  rt.lwrite(rt.place(h, S), rt.use(rt.place(p, S), S), S);
  const e = rt.lread(rt.index(rt.place(h, S), rt.int(0n, "i64"), S), S);
  assert.ok(e !== null && typeof e === "object" && e.k === "int" && e.v === 1n);
  rt.exit(S);
});

// ---- 栈 dyn 擦除来源（P-25 §3 第 2 条，v2.2）：一律取被擦除源的位置；字面量源取静态头 ----

/** dynOf 的结果是位置引用（指向被擦除的源槽），不是值副本 */
function assertLocTo(out: unknown, name: string): void {
  assert.ok(out !== null && typeof out === "object" && "k" in out && out.k === "loc", `应返回 Loc，实得 ${JSON.stringify((out as { k?: string })?.k)}`);
  assert.equal((out as unknown as { cell: { name: string } }).cell.name, name);
}

test("dyn 来源：普通记录取 Loc——覆写宿主 STALE_REF，出作用域 UAF", () => {
  const rt = new Runtime();
  rt.defineType("A", { fields: ["n"], hook: null });
  rt.enter();
  const r = rt.decl("r", rt.rec("A", { n: 3n }, S), true, S);
  const d = rt.dynOf(rt.place(r, S), S);
  assertLocTo(d, "r");
  rt.val(d, S); // 宿主存活且未覆写：可读
  rt.store(r, rt.rec("A", { n: 4n }, S), S);
  expectViolation("STALE_REF", () => rt.val(d, S));
  const d2 = rt.dynOf(rt.place(r, S), S);
  rt.exit(S);
  expectViolation("UAF", () => rt.val(d2, S));
});

test("dyn 来源：有存储的记录（视图字段 + Vec 字段）取 Loc，覆写宿主 STALE_REF", () => {
  const rt = new Runtime();
  rt.defineType("Bv", { fields: ["s", "o"], hook: null });
  rt.enter();
  const v = rt.decl("v", rt.vec("i64", S), true, S);
  rt.push(rt.place(v, S), rt.int(7n, "i64"), S);
  const r = rt.decl("r", rt.rec("Bv", { s: rt.asSlice(rt.place(v, S), S), o: rt.vec("i64", S) }, S), true, S);
  const d = rt.dynOf(rt.place(r, S), S);
  assertLocTo(d, "r");
  rt.store(r, rt.rec("Bv", { s: rt.asSlice(rt.place(v, S), S), o: rt.vec("i64", S) }, S), S);
  expectViolation("STALE_REF", () => rt.val(d, S));
  rt.exit(S);
});

test("dyn 来源：只含视图的记录不再复制，取 Loc——覆写宿主 STALE_REF（P25-G2-N2）", () => {
  const rt = new Runtime();
  rt.defineType("Vo", { fields: ["s"], hook: null });
  rt.enter();
  const v = rt.decl("v", rt.vec("i64", S), true, S);
  rt.push(rt.place(v, S), rt.int(7n, "i64"), S);
  const r = rt.decl("r", rt.rec("Vo", { s: rt.asSlice(rt.place(v, S), S) }, S), true, S);
  const d = rt.dynOf(rt.place(r, S), S);
  assertLocTo(d, "r");
  rt.store(r, rt.rec("Vo", { s: rt.asSlice(rt.place(v, S), S) }, S), S);
  expectViolation("STALE_REF", () => rt.val(d, S));
  rt.exit(S);
});

test("dyn 来源：切片变量不再拆包，取 Loc——覆写切片变量 STALE_REF（P25-G2-N5）", () => {
  const rt = new Runtime();
  rt.enter();
  const v = rt.decl("v", rt.vec("i64", S), true, S);
  rt.push(rt.place(v, S), rt.int(7n, "i64"), S);
  const s = rt.decl("s", rt.asSlice(rt.place(v, S), S), true, S);
  const d = rt.dynOf(rt.place(s, S), S);
  assertLocTo(d, "s");
  rt.store(s, rt.asSlice(rt.place(v, S), S), S);
  expectViolation("STALE_REF", () => rt.val(d, S));
  rt.exit(S);
});

test("dyn 来源：str 视图变量取 Loc；具名槽里的静态串就地规范化为视图、仍取 Loc——覆写 STALE_REF（P25-G2-N9）", () => {
  const rt = new Runtime();
  rt.enter();
  const t = rt.decl("t", rt.string("abc", S), true, S);
  const w = rt.decl("w", rt.asStr(rt.place(t, S), S), true, S);
  const d1 = rt.dynOf(rt.place(w, S), S);
  assertLocTo(d1, "w");
  const s = rt.decl("s", rt.literal("abc"), true, S);
  const d2 = rt.dynOf(rt.place(s, S), S);
  assertLocTo(d2, "s");
  const inSlot = rt.val(d2, S);
  assert.ok(inSlot !== null && typeof inSlot === "object" && "k" in inSlot && inSlot.k === "view", "具名槽内的静态串应规范化为视图");
  assert.equal(rt.text(inSlot, S), "abc");
  rt.store(s, rt.literal("wxyz"), S);
  expectViolation("STALE_REF", () => rt.val(d2, S));
  rt.exit(S);
  expectViolation("UAF", () => rt.val(d1, S));
});

test("dyn 来源：枚举取 Loc，出作用域 UAF", () => {
  const rt = new Runtime();
  rt.enter();
  const e = rt.decl("e", rt.enumv("Ed", "A", [3n]), true, S);
  const d = rt.dynOf(rt.place(e, S), S);
  assertLocTo(d, "e");
  rt.val(d, S);
  rt.exit(S);
  expectViolation("UAF", () => rt.val(d, S));
});

test("dyn 来源：字面量直接擦除——绑定位（语句临时槽）与实参位（非位置右值）都取静态头，临时析构后仍可读", () => {
  const rt = new Runtime();
  rt.enter();
  const m = rt.tmark();
  const bind = rt.dynOf(rt.tmp(rt.literal("abc"), S), S); // val d: dyn Tq = "abc"
  const arg = rt.dynOf(rt.literal("abcd"), S); // td("abcd")
  rt.tend(m, S);
  for (const [out, text] of [[bind, "abc"], [arg, "abcd"]] as const) {
    assert.ok(out !== null && typeof out === "object" && "k" in out && out.k === "view", "字面量源应产出静态视图");
    assert.equal(rt.text(out, S), text);
  }
  rt.exit(S);
  assert.deepEqual(rt.leaks(), []);
});

test("dyn 来源：非字面量右值临时取语句临时槽的 Loc——语句结束后访问 UAF（P25-G2-N6）", () => {
  const rt = new Runtime();
  rt.enter();
  const v = rt.decl("v", rt.vec("i64", S), true, S);
  rt.push(rt.place(v, S), rt.int(7n, "i64"), S);
  const m = rt.tmark();
  const d = rt.dynOf(rt.asSlice(rt.place(v, S), S), S); // val d: dyn Tq = v.as_slice()
  rt.val(d, S);
  rt.tend(m, S);
  expectViolation("UAF", () => rt.val(d, S));
  rt.exit(S);
});

test("optChain：两级 ?. 链——中间物化值不再误当位置（J4），null 逐级短路", () => {
  const rt = new Runtime();
  rt.defineType("Nb", { fields: ["x"], hook: null });
  rt.defineType("Na", { fields: ["b"], hook: null });
  rt.enter();
  // a?.b?.x：第一级宿主是位置（subLoc+use），第二级宿主是物化 Nb（field）
  const a = rt.decl("a", rt.rec("Na", { b: rt.rec("Nb", { x: rt.int(7n, "i64") }, S) }, S), true, S);
  const mid = rt.optChain(rt.place(a, S), "b", S);
  assert.ok(mid !== null && typeof mid === "object" && mid.k === "rec", "a?.b 应得物化 Nb 右值");
  const x = rt.optChain(mid, "x", S);
  assert.ok(x !== null && typeof x === "object" && x.k === "int" && x.v === 7n);
  // 第一级宿主 null → null；中间字段 null → null
  const aNull = rt.decl("aNull", null, true, S);
  assert.equal(rt.optChain(rt.place(aNull, S), "b", S), null);
  const aNb = rt.decl("aNb", rt.rec("Na", { b: null }, S), true, S);
  assert.equal(rt.optChain(rt.optChain(rt.place(aNb, S), "b", S), "x", S), null);
  rt.exit(S);
});

test("optChain：位置宿主保持字段级活性检查——宿主移出后读报 STALE_REF/UAF", () => {
  const rt = new Runtime();
  rt.defineType("Nb", { fields: ["x"], hook: null });
  rt.defineType("Na", { fields: ["b"], hook: null });
  rt.enter();
  const a = rt.decl("a", rt.rec("Na", { b: rt.rec("Nb", { x: rt.int(7n, "i64") }, S) }, S), true, S);
  const p = rt.place(a, S);
  rt.assign(a, rt.rec("Na", { b: null }, S), S); // 覆写 → gen 递增
  expectViolation("STALE_REF", () => rt.optChain(p, "b", S));
  rt.exit(S);
});

test("R15 D35：标量位只收标量值——coerce 与字段写入核对抽象机类型", () => {
  const rt = new Runtime();
  rt.defineType("P", { fields: ["x", "f", "b", "n", "o"], hook: null });
  rt.enter();
  // 类型边界：String、记录等非标量对象定型为标量一律类型混淆；标量照常定型（含整数字面量进浮点）
  assert.throws(() => rt.coerce(rt.literal("x"), "i64", S), TypeConfusion);
  assert.throws(() => rt.coerce(rt.literal("x"), "f64", S), TypeConfusion);
  assert.throws(() => rt.coerce(rt.literal("x"), "bool", S), TypeConfusion);
  assert.throws(() => rt.coerce(rt.rec("P", {}, S), "i64", S), TypeConfusion);
  assert.throws(() => rt.coerce(true, "i64", S), TypeConfusion, "bool 进数值位（S1.6 B2）仍报");
  assert.equal(rt.coerce(rt.lit("7"), "u8", S) !== null, true);
  assert.equal(rt.coerce(rt.lit("7"), "f64", S), 7);
  assert.equal(rt.coerce(rt.literal("x"), "String", S) !== null, true, "非标量目标不核对");
  // 字段写入：现值是标量时，写入非标量对象、bool 与数值互写都是类型混淆
  const p = rt.decl("p", rt.rec("P", { x: rt.int(1n, "i64"), f: 1.5, b: true, n: null, o: rt.literal("a") }, S), true, S);
  const lx = rt.subLoc(rt.loc(p, [], S), "x");
  const lf = rt.subLoc(rt.loc(p, [], S), "f");
  const lb = rt.subLoc(rt.loc(p, [], S), "b");
  const ln = rt.subLoc(rt.loc(p, [], S), "n");
  const lo = rt.subLoc(rt.loc(p, [], S), "o");
  assert.throws(() => rt.lwrite(lx, rt.literal("s"), S), TypeConfusion, "String 写进整数字段");
  assert.throws(() => rt.lwrite(lx, true, S), TypeConfusion, "bool 写进整数字段");
  assert.throws(() => rt.lwrite(lf, rt.rec("P", {}, S), S), TypeConfusion, "记录写进浮点字段");
  assert.throws(() => rt.lwrite(lb, rt.int(1n, "i64"), S), TypeConfusion, "整数写进 bool 字段");
  rt.lwrite(lx, rt.int(2n, "i64"), S);
  rt.lwrite(lf, rt.lit("2"), S); // 整数字面量进浮点字段是定型，不算混淆
  rt.lwrite(lb, false, S);
  rt.lwrite(ln, rt.literal("s"), S); // 现值 null（可空字段）不核对
  rt.lwrite(lo, rt.literal("b"), S); // 现值是对象不核对
  rt.exit(S);
});

// ---- S2.2-3 Batch 1：句柄表、guard、轻微事件（设计卡 §2.3～§2.6、§7.1） ------------------------

import { type GuardV, type HandleV, type Loc, type ResV, type Value } from "../../runtime/jrt.ts";

const OBJ = (rt: Runtime): Value => rt.rec("S", { v: rt.int(1n, "i64") }, S);

/** 新建一个主柄并放进绑定单元，返回 { h, loc }；`loc` 是槽位引用（观测方法的接收者） */
function mkHandle(rt: Runtime): { h: HandleV; loc: Loc } {
  const h = rt.newHandle("S", OBJ(rt), S);
  const c = rt.decl("o", h, true, S);
  return { h, loc: rt.loc(c, [], S) };
}

/** 对接收者位置调句柄方法，返回结果值（ok / err） */
function callH(rt: Runtime, recv: Value, name: string): ResV {
  return rt.call(recv, name, [], S) as ResV;
}
function isOk(r: ResV): boolean {
  return r.ok;
}
function errVariant(r: ResV): string {
  assert.ok(!r.ok);
  return (r.v as { v: string }).v;
}
/** 取出 guard 放进绑定单元（出口自动解锁） */
function hold(rt: Runtime, r: ResV, name: string): GuardV {
  assert.ok(r.ok, "应取得 guard");
  rt.decl(name, r.v, true, S);
  return r.v as GuardV;
}

test("句柄 7.1：主柄无 guard——get 读计数 +1、get_mut 置写者、weak 复制、出口立即析构且无泄漏", () => {
  const rt = new Runtime();
  const mark = rt.mark();
  rt.enter();
  const { h, loc } = mkHandle(rt);
  const first = callH(rt, loc, "get");
  assert.ok(isOk(first));
  rt.discard(first, S); // 丢弃的 Result 立即析构，guard 解锁
  rt.enter();
  const g = hold(rt, callH(rt, loc, "get"), "g");
  assert.equal(callH(rt, loc, "is_borrowed"), true as never);
  assert.equal(g.mode, "read");
  rt.exit(S);
  assert.equal(callH(rt, loc, "is_borrowed"), false as never);
  const w = callH(rt, loc, "weak") as unknown as HandleV;
  assert.equal(w.own, false);
  assert.equal(w.idx, h.idx);
  const k = hold(rt, callH(rt, loc, "get_mut"), "k");
  assert.equal(k.mode, "mut");
  rt.exit(S); // k 与 o 一起析构（k 后声明、先析构）
  assert.deepEqual(rt.leaks(mark), []);
});

test("句柄 7.1：主柄有读 guard——get 成功、get_mut 得 Borrowed、weak 成功；有写 guard——get / get_mut 都得 Borrowed；失败不加计数、不产生 guard", () => {
  const rt = new Runtime();
  const mark = rt.mark();
  rt.enter();
  const { loc } = mkHandle(rt);
  rt.enter();
  hold(rt, callH(rt, loc, "get"), "g1");
  hold(rt, callH(rt, loc, "get"), "g2");
  assert.equal(errVariant(callH(rt, loc, "get_mut")), "Borrowed");
  assert.equal(callH(rt, loc, "is_borrowed"), true as never);
  rt.exit(S); // 两个读 guard 归还
  assert.equal(callH(rt, loc, "is_borrowed"), false as never, "失败的 get_mut 没有加计数，读 guard 归还后计数回 0");
  rt.enter();
  hold(rt, callH(rt, loc, "get_mut"), "k");
  assert.equal(errVariant(callH(rt, loc, "get")), "Borrowed");
  assert.equal(errVariant(callH(rt, loc, "get_mut")), "Borrowed");
  rt.exit(S);
  rt.exit(S);
  assert.deepEqual(rt.leaks(mark), []);
});

test("句柄 7.1：主柄析构撞存活 guard → Deferred、记 1 条轻微事件，guard 仍读到完好原值，归还时补做析构（无泄漏、对象恰好析构一次）；严格模式开则抛故障", () => {
  for (const strict of [false, true]) {
    const rt = new Runtime(1_000_000, { strict });
    const mark = rt.mark();
    rt.enter();
    const { loc } = mkHandle(rt);
    rt.enter();
    const g = hold(rt, callH(rt, loc, "get"), "g");
    if (strict) {
      expectFault("HANDLE_DESTROY_WITH_LIVE_GUARD", () => rt.dropCell(loc.cell, S));
      continue;
    }
    rt.dropCell(loc.cell, S); // drop o
    assert.equal(rt.minorEvents.length, 1);
    assert.equal(rt.minorEvents[0]?.kind, "HANDLE_DESTROY_WITH_LIVE_GUARD");
    assert.equal(rt.minorEvents[0]?.lockSites.length, 1, "事件带 guard 的取得点位（逻辑点位）");
    // guard 读到完好的对象
    assert.equal((rt.field(g, "v", S) as { v: bigint }).v, 1n);
    rt.exit(S); // g 归还 → 补做析构
    rt.exit(S);
    assert.deepEqual(rt.leaks(mark), []);
    assert.equal(rt.events.filter((e) => e.what === "hobj").length, 1, "对象恰好析构一次");
  }
});

test("句柄 7.1：弱柄——有效可观测；主柄析构后得 Invalid 且槽位规范化为 null（C15，B1-M7 的内部状态断言）；表项 Deferred 后同样 Invalid；空弱柄 Invalid", () => {
  const rt = new Runtime();
  rt.enter();
  const { loc } = mkHandle(rt);
  const w = callH(rt, loc, "weak") as unknown as HandleV;
  const wc = rt.decl("w", w, true, S);
  const wloc = rt.loc(wc, [], S);
  const okRes = callH(rt, wloc, "get");
  assert.equal(isOk(okRes), true);
  rt.discard(okRes, S);
  rt.enter();
  hold(rt, callH(rt, wloc, "get"), "g");
  rt.dropCell(loc.cell, S); // Deferred：gen 已递增，弱柄失效
  assert.equal(errVariant(callH(rt, wloc, "get")), "Invalid");
  assert.equal(rt.lread(wloc, S), null, "观测发现失效 → 槽位写回 null（规范化）");
  rt.exit(S);
  // 空弱柄（null）直接 Invalid
  const nc = rt.decl("n", null, true, S);
  assert.equal(errVariant(callH(rt, rt.loc(nc, [], S), "get_mut")), "Invalid");
  assert.equal(callH(rt, rt.loc(nc, [], S), "is_borrowed"), false as never);
  rt.exit(S);
});

test("句柄 7.1：C15 写回对只读形参槽——形参槽存的是调用方槽位的位置引用，写回落在被观测的调用方槽位上；is_borrowed 同样规范化；== 不写回", () => {
  const rt = new Runtime();
  rt.enter();
  const { h, loc } = mkHandle(rt);
  const wc = rt.decl("w", rt.call(loc, "weak", [], S), true, S);
  rt.dropCell(loc.cell, S);
  const param = rt.decl("p", rt.loc(wc, [], S), false, S); // 只读形参：槽里是调用方槽位的位置引用
  assert.equal(callH(rt, rt.loc(param, [], S), "is_borrowed"), false as never);
  assert.equal(rt.lread(rt.loc(wc, [], S), S), null, "写回落在调用方槽位，不是形参自己的槽");
  // == 对失效弱柄按空判，且不写回
  const stale: HandleV = { k: "handle", own: false, idx: h.idx, gen: h.gen, tid: h.tid };
  const sc = rt.decl("s", stale, true, S);
  assert.equal(rt.eq(rt.loc(sc, [], S), null, S), true);
  assert.deepEqual(rt.lread(rt.loc(sc, [], S), S), stale, "== 不写回");
  rt.exit(S);
});

test("句柄 B1-M3：表项被新对象复用后，旧弱柄（代际失配）得 Invalid，不解析到新对象", () => {
  const rt = new Runtime();
  rt.enter();
  const o = rt.newHandle("S", OBJ(rt), S);
  const old: HandleV = { k: "handle", own: false, idx: o.idx, gen: o.gen, tid: o.tid };
  rt.dropValue(o, S);
  const o2 = rt.newHandle("S", OBJ(rt), S);
  assert.equal(o2.idx, o.idx, "表项被复用");
  assert.notEqual(o2.gen, old.gen);
  const c = rt.decl("w", old, true, S);
  assert.equal(errVariant(callH(rt, rt.loc(c, [], S), "get")), "Invalid");
  rt.dropValue(o2, S);
  rt.exit(S);
});

test("句柄 FC-10 / B1-M8：伪造跨类型句柄（type_id 失配）得 Invalid，不返回 guard", () => {
  const rt = new Runtime();
  rt.enter();
  const { h } = mkHandle(rt);
  const forged: HandleV = { k: "handle", own: false, idx: h.idx, gen: h.gen, tid: h.tid + 1n };
  const c = rt.decl("f", forged, true, S);
  assert.equal(errVariant(callH(rt, rt.loc(c, [], S), "get")), "Invalid");
  rt.exit(S);
});

test("句柄 FC-7 / FC-15：主柄校验失败而表是 Open → UAF（复制的主柄经另一份观测）；复制的主柄析构两次 → DOUBLE_DROP；伪造弱柄 idx 越界按失效处理（FC-11）", () => {
  const rt = new Runtime();
  rt.enter();
  const { h, loc } = mkHandle(rt);
  const out: HandleV = { k: "handle", own: false, idx: 999, gen: 0, tid: h.tid };
  assert.equal(errVariant(callH(rt, rt.loc(rt.decl("o2", out, true, S), [], S), "get")), "Invalid");
  const copy: HandleV = { ...h };
  rt.dropCell(loc.cell, S);
  // 主柄被复制、其中一份先析构后再经另一份观测：经已析构对象的主柄访问，UAF（不是内部断言：差分 / 模糊的变异体会走到这里，不能中止工具）
  expectViolation("UAF", () => callH(rt, rt.loc(rt.decl("c", copy, true, S), [], S), "get"));
  expectViolation("DOUBLE_DROP", () => rt.dropValue(copy, S));
});

test("句柄 B1-M9 / J3：genCap 调小——gen 到上限的表项退役、永不复用；未到上限的表项按序号升序复用", () => {
  const rt = new Runtime(1_000_000, { genCap: 2 });
  rt.enter();
  const a = rt.newHandle("S", OBJ(rt), S);
  rt.dropValue(a, S);
  const b = rt.newHandle("S", OBJ(rt), S);
  assert.equal(b.idx, a.idx, "gen 1 < 上限 2：复用同一表项");
  assert.equal(b.gen, 1);
  rt.dropValue(b, S);
  const c = rt.newHandle("S", OBJ(rt), S);
  assert.notEqual(c.idx, a.idx, "gen 到上限 2：表项退役、永不复用");
  rt.dropValue(c, S);
  rt.exit(S);
});

test("句柄 FC-12 / J3：borrowCap 调小——读者数已达上限再取为 BORROW_COUNT_OVERFLOW，计数不变", () => {
  const rt = new Runtime(1_000_000, { borrowCap: 2 });
  rt.enter();
  const { loc } = mkHandle(rt);
  rt.enter();
  hold(rt, callH(rt, loc, "get"), "g1");
  hold(rt, callH(rt, loc, "get"), "g2");
  expectFault("BORROW_COUNT_OVERFLOW", () => callH(rt, loc, "get"));
  rt.exit(S); // 两个 guard 归还，计数回 0（上限判定没有改计数）
  assert.equal(callH(rt, loc, "is_borrowed"), false as never);
  rt.exit(S);
});

test("句柄 FC-2 / FC-3 / FC-9：未知值种类的 dropValue / storage 抛内部断言；borrow 位置收到非 guard 抛类型混淆", () => {
  const rt = new Runtime();
  const bogus = { k: "nope" } as unknown as Value;
  assert.throws(() => rt.dropValue(bogus, S), /jrt 内部断言/);
  assert.throws(() => rt.storage(bogus), /jrt 内部断言/);
  assert.throws(() => rt.coerce(rt.int(1n, "i64"), "guard", S), TypeConfusion);
  rt.enter();
  const { loc } = mkHandle(rt);
  rt.enter();
  const g = hold(rt, callH(rt, loc, "get"), "g");
  assert.equal(rt.coerce(g, "guard", S), g);
  rt.exit(S);
  rt.exit(S);
});

// ---- S2.2-3 Batch 2 第 0 步：D119 / D120 / D121 --------------------------------------------
test("D119：观测处按静态句柄类型校验 type_id——类型不符的弱柄得 Invalid 并规范化，符合的照常；主柄类型不符是类型混淆", () => {
  const rt = new Runtime();
  rt.enter();
  const first = mkHandle(rt); // 对象类型名 "S"
  const weak = rt.call(first.loc, "weak", [], S) as HandleV;
  const wc = rt.decl("w", weak, true, S);
  // 观测处声明的静态类型也是 S：通过
  assert.equal(isOk(rt.callHandle(rt.loc(wc, [], S), "get", [], S, "S") as ResV), true);
  rt.exit(S);
  rt.enter();
  const m = mkHandle(rt);
  const w2 = rt.call(m.loc, "weak", [], S) as HandleV;
  const w2c = rt.decl("w2", w2, true, S);
  // 观测处声明的静态类型是 T（句柄值里装的是 S）：Invalid，槽位规范化为 null
  const bad = rt.callHandle(rt.loc(w2c, [], S), "get", [], S, "T") as ResV;
  assert.equal(errVariant(bad), "Invalid");
  assert.equal(w2c.value, null, "弱柄观测发现类型失配后槽位规范化为 null（C15）");
  // is_borrowed 同口径：失配得 false
  const w3c = rt.decl("w3", rt.call(m.loc, "weak", [], S), true, S);
  assert.equal(rt.callHandle(rt.loc(w3c, [], S), "is_borrowed", [], S, "T"), false);
  // 主柄：静态类型与对象类型不符是类型混淆，不是 Invalid
  assert.throws(() => rt.callHandle(m.loc, "get", [], S, "T"), TypeConfusion);
  rt.exit(S);
});

test("D120 ①：句柄值上闭集外的方法名直接是类型混淆，不落进通用 builtin；eq 与句柄闭集方法不受影响", () => {
  const rt = new Runtime();
  rt.enter();
  const { h, loc } = mkHandle(rt);
  assert.throws(() => rt.call(loc, "frobnicate", [], S), TypeConfusion);
  assert.throws(() => rt.call(loc, "len", [], S), TypeConfusion);
  // 起点上落进通用 builtin、静默返回一个 u64 的名字（区分格，D120 ① 撤回变异的红格）
  assert.throws(() => rt.call(loc, "dyn_type_id", [], S), TypeConfusion);
  const wk = rt.call(loc, "weak", [], S) as HandleV;
  assert.equal(rt.call(loc, "eq", [wk], S), true, "eq 走通用判等（主柄与自己的弱柄指向同一对象）");
  assert.equal(isOk(callH(rt, loc, "get")), true);
  void h;
  rt.exit(S);
});

test("D120 ③ / FC-7：主柄被复制、其中一份先析构，经另一份调 is_borrowed → UAF（不是内部断言）", () => {
  const rt = new Runtime();
  rt.enter();
  const h = rt.newHandle("S", OBJ(rt), S);
  const copy: HandleV = { ...h };
  rt.dropValue(h, S);
  const c = rt.decl("dup", copy, false, S);
  expectViolation("UAF", () => callH(rt, rt.loc(c, [], S), "is_borrowed"));
  rt.exit(S);
});

test("D121 ①：枚举登记了钩子时，dropValue 先跑钩子再析构载荷；同一值再次析构是 DOUBLE_DROP", () => {
  const rt = new Runtime();
  let runs = 0;
  rt.defineEnum("E", { variants: ["A", "B"], hook: () => { runs += 1; } });
  rt.enter();
  const c = rt.decl("e", rt.enumv("E", "A", [rt.int(1n, "i64")]), true, S);
  assert.equal(rt.storage(c.value as Value), "unique", "带钩子的枚举是 unique（要析构）");
  rt.dropCell(c, S);
  assert.equal(runs, 1);
  const v = rt.enumv("E", "B", []);
  rt.dropValue(v, S);
  assert.equal(runs, 2);
  expectViolation("DOUBLE_DROP", () => rt.dropValue(v, S));
  rt.exit(S);
});

// ---- S2.2-3 Batch 2：rcheck 普通对象通道（设计卡 §2.7；FC-16～FC-18、§7.3） ------------------------------

import { Cell } from "../../runtime/jrt.ts";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const T1 = (rt: Runtime): Value => rt.rec("T", { v: rt.int(1n, "i64") }, S);

/** 围栏里的根：一个装着 2 个元素的 Vec 单元，已入围栏并取了一个读 guard（`at` 是第 0 个元素位置，root 回指根单元） */
function fenced(rt: Runtime, opts?: { rootValue?: Value; at?: (vloc: Loc) => Loc }): { root: Cell; vloc: Loc; g: GuardV } {
  const v = opts?.rootValue ?? rt.vec("T", S);
  if (opts?.rootValue === undefined) {
    rt.push(v, T1(rt), S);
    rt.push(v, T1(rt), S);
  }
  const root = rt.decl("v", v, true, S);
  rt.fenceEnter([root], S);
  const vloc = rt.loc(root, [], S);
  const g = rt.fenceBorrow(opts?.at !== undefined ? opts.at(vloc) : rt.index(vloc, rt.int(0n, "i64"), S), root, S);
  return { root, vloc, g };
}

test("FC-16 结构测试：每个接入 writeGate 的原语，对被围栏借用的根都抛 RUNTIME_BORROW_VIOLATION，先于破坏", () => {
  const cases: [string, (rt: Runtime, f: ReturnType<typeof fenced>) => void][] = [
    ["dropCell", (rt, f) => rt.dropCell(f.root, S)],
    ["move", (rt, f) => rt.move(f.root, S)],
    ["take", (rt, f) => rt.take(f.vloc, S)],
    ["drainAt", (rt, f) => rt.drainAt(f.vloc, 0n, S)],
    ["assign", (rt, f) => rt.assign(f.root, rt.vec("T", S), S)],
    ["lwrite", (rt, f) => rt.lwrite(f.vloc, rt.vec("T", S), S)],
    ["lwrite（下标位置，RF-6）", (rt, f) => rt.lwrite(rt.index(f.vloc, rt.int(1n, "i64"), S), T1(rt), S)],
    ["indexSet", (rt, f) => rt.indexSet(f.vloc, rt.int(1n, "i64"), T1(rt), false, S)],
    ["memReplace（swapWriteLoc）", (rt, f) => rt.memReplace(f.vloc, rt.vec("T", S), S)],
    ["push", (rt, f) => rt.push(f.vloc, T1(rt), S)],
    ["pop", (rt, f) => rt.pop(f.vloc, S)],
    ["clearVec", (rt, f) => rt.clearVec(f.vloc, S)],
    ["reserveVec", (rt, f) => rt.reserveVec(f.vloc, rt.int(4n, "i64"), S)],
    ["truncateVec", (rt, f) => rt.truncateVec(f.vloc, rt.int(1n, "i64"), S)],
    ["insertVec", (rt, f) => rt.insertVec(f.vloc, rt.int(0n, "i64"), T1(rt), S)],
    ["extendVecFromSlice", (rt, f) => {
      const src = rt.loc(rt.decl("src", rt.vec("T", S), true, S), [], S);
      rt.push(src, T1(rt), S);
      rt.extendVecFromSlice(f.vloc, rt.call(src, "as_slice", [], S), S);
    }],
    ["removeVec", (rt, f) => rt.removeVec(f.vloc, rt.int(0n, "i64"), S)],
    ["mutPlace（mut 实参）", (rt, f) => rt.mutPlace(f.vloc, S)],
    ["call：mut self 方法", (rt, f) => rt.call(f.vloc, "clear", [], S)],
    ["exit（根所在作用域出口）", (rt) => {
      // 围栏 guard 放在外层作用域的拥有单元里，根在内层作用域：内层出口析构根时计数仍为 1
      rt.enter();
      const holder = rt.decl("holder", undefined, true, S);
      rt.enter();
      const f = fenced(rt);
      rt.assign(holder, f.g, S);
      rt.exit(S);
    }],
    ["tend（语句临时）", (rt) => {
      const m = rt.tmark();
      const t = rt.tmp(rt.vec("T", S), S);
      rt.push(t, T1(rt), S);
      // 根是临时单元本身：围栏借用后语句出口析构
      const g = rt.fenceBorrow(rt.index(t, rt.int(0n, "i64"), S), t.cell, S);
      void g;
      rt.tend(m, S);
    }],
    ["use（右值临时）", (rt) => {
      const t = rt.tmpRval(T1(rt), S);
      rt.fenceBorrow(t, t.cell, S);
      rt.use(t, S);
    }],
  ];
  for (const [name, act] of cases) {
    const rt = new Runtime();
    rt.enter();
    let f: ReturnType<typeof fenced> | null = null;
    try {
      expectFault("RUNTIME_BORROW_VIOLATION", () => {
        if (name.startsWith("exit") || name.startsWith("tend") || name.startsWith("use")) act(rt, null as never);
        else {
          f = fenced(rt);
          act(rt, f);
        }
      });
    } catch (e) {
      throw new Error(`${name}：${(e as Error).message}`);
    }
    // 先于破坏：关口抛出时根对象的存储原样（前两个元素都在、计数未被改）
    if (f !== null) {
      const fx = f as ReturnType<typeof fenced>;
      assert.equal(fx.root.rbc, 1, `${name}：计数不变`);
      assert.equal(fx.root.state, "alive", `${name}：根未被移交`);
    }
  }
});

test("FC-16 源码扫描：Runtime 里凡写存储的方法都登记在“接入 writeGate”或“不接入”清单；新增不登记即红", () => {
  const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "..", "runtime", "jrt.ts"), "utf8");
  const body = src.slice(src.indexOf("export class Runtime"));
  const pat = /^ {2}(?:(?:private|public|protected|static)\s+)*([A-Za-z_][A-Za-z0-9_]*)\s*(?:<[^>]*>)?\(/gm;
  const starts: { name: string; at: number }[] = [];
  for (let m = pat.exec(body); m !== null; m = pat.exec(body)) starts.push({ name: m[1]!, at: m.index });
  const write = /\.sb = |\.value = |cells\.splice\(|cells\.push\(|cells\.pop\(|\.f\[[^\]]*\] = |\.p\[[^\]]*\] = |state = "moved"|\.buf = |\.cells = |cells\[[^\]]*\] = |\.mv\.add\(/;
  const found = new Map<string, boolean>(); // 方法名 → 方法体里有 writeGate
  starts.forEach((st, i) => {
    const text = body.slice(st.at, i + 1 < starts.length ? starts[i + 1]!.at : body.length);
    if (write.test(text)) found.set(st.name, text.includes("writeGate("));
  });
  // 接入：方法体里必须有 writeGate 调用（设计卡 §2.7.2 表“接入”各行；store / indexSet / lwriteDyn 经 lwrite / assign 过关口，本身无直接写）
  const GATED = ["exit", "move", "dropCell", "assign", "lwrite", "swapWriteLoc", "push", "pop", "clearVec", "reserveVec", "truncateVec", "insertVec", "extendVecFromSlice", "removeVec", "pushInlineBuf", "tryPushInlineBuf", "popInlineBuf", "clearInlineBuf", "truncateInlineBuf", "insertInlineBuf", "tryInsertInlineBuf", "removeInlineBuf", "swapInlineBuf", "tend", "drainAt", "use", "take", "consumeMatchHost", "compoundAssign", "slotPut", "slotTake", "slotSet", "slotSwapSlots", "slotClear", "swapVec", "swapSlice", "swapArray", "pushStr", "clearStr"];
  // 不接入：新建存储、帧栈恢复、内部规范化、只读定位、运行期内部状态；理由写在设计卡 §2.7.2 “不接入”两行与 Batch 2 日志
  const UNGATED: Record<string, string> = {
    normalizeWeakSlot: "C15 写回是内部规范化，不是用户的 mut 改写（S-7 第 5、7 条）；过关口会让围栏根里失效弱柄被只读观测时误报 RBV",
    commitHandleEntry: "句柄表项的合成析构提交与归还（主柄协议，next/05 §2.2 / next/03 §12 第 2.1 步），不是围栏根",
    domainTeardownS2_3DropTls: "域结束第 2.3 步 @tls 槽封闭与析构（next/03 §12 #2.3），第 1 步已结束，不是围栏根",
    discardScopesAndTempsTo: "非可恢复异常出口或 Fatal 中止后的静默栈/临时水位复位（FC-S272-6），不运行用户代码",
    decl: "新建槽",
    allocStack: "新建帧栈缓冲区",
    stackRestore: "帧栈水位恢复",
    moveField: "钩子内 own self.f 的字段移出；调用方 take / drainAt 已过关口",
    buildValueTeardownSteps: "单一析构步骤生成器（dropValue 与 S2.7-1 后备追踪清扫共用）；外层原语（exit / dropCell / tend / gcSweep …）已查过",
    dropDetachedCells: "批量脱离容器单元的统一析构入口（JRT-INV-1 机制 2）；调用方 dropValue / clearVec / truncateVec 已过关口",
    dynOf: "栈 dyn 擦除位的静态串规范化（P-25 DO-3），不是用户改写",
    unbox: "heap 壳移出内容；调用方 take 已过关口",
  };
  for (const [name, gated] of found) {
    if (GATED.includes(name)) assert.equal(gated, true, `${name} 应调用 writeGate`);
    else assert.ok(name in UNGATED, `Runtime.${name} 写存储但没有登记到 writeGate 接入 / 不接入清单（FC-16）：接入则调 writeGate，不接入则登记理由`);
  }
  for (const n of GATED) assert.ok(found.has(n), `清单里的 ${n} 在 jrt.ts 里没有写存储的语句（清单陈旧）`);
  for (const n of Object.keys(UNGATED)) assert.ok(found.has(n), `不接入清单里的 ${n} 在 jrt.ts 里没有写存储的语句（清单陈旧）`);
});

test("B2-M8 / F-C15 反向：围栏根对象里的失效弱柄被只读观测——Invalid / false，槽位规范化为 null，没有 RBV（normalizeWeakSlot 不过写入关口）", () => {
  const rt = new Runtime();
  rt.enter();
  const { h, loc } = mkHandle(rt);
  const w = rt.call(loc, "weak", [], S) as HandleV;
  const items = rt.vec("T", S);
  rt.push(items, T1(rt), S);
  const holder = rt.rec("Obj", { h: w, items }, S);
  rt.dropValue(h, S); // 主柄析构：holder.h 失效
  const f = fenced(rt, { rootValue: holder, at: (vloc) => rt.index(rt.subLoc(vloc, "items"), rt.int(0n, "i64"), S) });
  const hloc = rt.subLoc(f.vloc, "h");
  assert.equal(rt.call(hloc, "is_borrowed", [], S), false);
  assert.equal(errVariant(rt.call(hloc, "get", [], S) as ResV), "Invalid");
  assert.equal((holder as unknown as { f: Record<string, Value> }).f.h, null, "弱柄槽位被规范化为 null");
  assert.equal(f.root.rbc, 1, "围栏计数不受影响");
  rt.dropValue(f.g, S);
  assert.equal(f.root.rbc, 0);
});

test("B2-M7：borrowCap 调小后，围栏读者数达上限再取 guard → BORROW_COUNT_OVERFLOW，计数不变；guard 析构后计数回落", () => {
  const rt = new Runtime(1_000_000, { borrowCap: 2 });
  rt.enter();
  const f = fenced(rt);
  const g2 = rt.fenceBorrow(rt.index(f.vloc, rt.int(1n, "i64"), S), f.root, S);
  assert.equal(f.root.rbc, 2);
  expectFault("BORROW_COUNT_OVERFLOW", () => rt.fenceBorrow(rt.index(f.vloc, rt.int(0n, "i64"), S), f.root, S));
  assert.equal(f.root.rbc, 2, "溢出时计数不变");
  rt.dropValue(g2, S);
  rt.dropValue(f.g, S);
  assert.equal(f.root.rbc, 0, "B2-M2：guard 析构减计数");
});

test("FC-17 / J4 / B2-M9：围栏出口审计在本层析构之后——局部 guard 正常出口不算逃逸；guard 被带出围栏才报 FENCE_ESCAPE", () => {
  const rt = new Runtime();
  rt.enter();
  const root = rt.decl("v", rt.vec("T", S), true, S);
  rt.push(rt.loc(root, [], S), T1(rt), S);
  // 正常：围栏内局部 guard，块出口先析构（解锁）再审计
  rt.enter();
  rt.fenceEnter([root], S);
  const g = rt.fenceBorrow(rt.index(rt.loc(root, [], S), rt.int(0n, "i64"), S), root, S);
  rt.decl("g", g, true, S);
  rt.exit(S);
  assert.equal(root.rbc, 0);
  // 逃逸：guard 放进围栏外的单元，出口审计时计数回不到入口值
  const outer = rt.decl("keep", undefined, true, S);
  rt.enter();
  rt.fenceEnter([root], S);
  const g2 = rt.fenceBorrow(rt.index(rt.loc(root, [], S), rt.int(0n, "i64"), S), root, S);
  rt.assign(outer, g2, S);
  expectViolation("FENCE_ESCAPE", () => rt.exit(S));
});

test("FC-18：fenceBorrow 的位置失效（元素所在缓冲区已重分配）→ STALE_REF / UAF，不跳过加计数；操作数不是位置 → 类型混淆", () => {
  const rt = new Runtime();
  rt.enter();
  const f0 = fenced(rt);
  const old = rt.index(f0.vloc, rt.int(0n, "i64"), S);
  rt.dropValue(f0.g, S);
  rt.push(f0.vloc, T1(rt), S); // push 重分配缓冲区，旧元素位置失效
  assert.throws(() => rt.fenceBorrow(old, f0.root, S), (e: unknown) => e instanceof Violation);
  assert.equal(f0.root.rbc, 0, "失败的取值不加计数");
  assert.throws(() => rt.fenceBorrow(rt.int(1n, "i64"), f0.root, S), TypeConfusion);
});

test("D141：String 的 push_str / clear 过写入关口（z01 三格：根字段 pushStr、clearStr、另一个字段 fieldPush），先于破坏——字符串内容不变", () => {
  const text = (rt: Runtime, v: Value): string => rt.text(v, S);
  // pushStr：根 Q { s: String }，guard 取 q.s
  {
    const rt = new Runtime();
    rt.enter();
    const q = rt.rec("Q", { s: rt.string("ab", S) }, S);
    const f = fenced(rt, { rootValue: q, at: (vloc) => rt.subLoc(vloc, "s") });
    expectFault("RUNTIME_BORROW_VIOLATION", () => rt.pushStr(rt.subLoc(f.vloc, "s"), rt.literal("x"), S));
    assert.equal(text(rt, (q as unknown as { f: Record<string, Value> }).f.s), "ab", "pushStr 先于破坏：内容不变");
  }
  // clearStr
  {
    const rt = new Runtime();
    rt.enter();
    const q = rt.rec("Q", { s: rt.string("ab", S) }, S);
    const f = fenced(rt, { rootValue: q, at: (vloc) => rt.subLoc(vloc, "s") });
    expectFault("RUNTIME_BORROW_VIOLATION", () => rt.clearStr(rt.subLoc(f.vloc, "s"), S));
    assert.equal(text(rt, (q as unknown as { f: Record<string, Value> }).f.s), "ab", "clearStr 先于破坏：内容不变");
  }
  // fieldPush：根 P { name: String, items: Vec<T> }，guard 取 items[0]，改写的是同一根里的另一个 String 字段
  {
    const rt = new Runtime();
    rt.enter();
    const items = rt.vec("T", S);
    rt.push(items, T1(rt), S);
    const p = rt.rec("P", { name: rt.string("ab", S), items }, S);
    const f = fenced(rt, { rootValue: p, at: (vloc) => rt.index(rt.subLoc(vloc, "items"), rt.int(0n, "i64"), S) });
    expectFault("RUNTIME_BORROW_VIOLATION", () => rt.pushStr(rt.subLoc(f.vloc, "name"), rt.literal("x"), S));
    assert.equal(text(rt, (p as unknown as { f: Record<string, Value> }).f.name), "ab", "fieldPush 先于破坏：内容不变");
  }
});

// ---- S2.2-3 Batch 3：句柄表销毁期协议（next/05 §2.2.1 第 1～6 条 = S-18；设计卡 §2.8、§9 Batch 3；J5：只在测试里调用） ----------------

/** 带钩子的对象类型 `H { id, next }`：钩子里记录析构顺序，`extra` 可挂测试专用动作 */
function destroyRt(opts?: { strict?: boolean }): { rt: Runtime; order: number[]; extra: Map<number, () => void> } {
  const rt = new Runtime(1_000_000, opts ?? {});
  const order: number[] = [];
  const extra = new Map<number, () => void>();
  rt.defineType("H", {
    fields: ["id", "next"],
    hook: (self) => {
      const id = Number(((self as { f: Record<string, { v: bigint }> }).f.id as { v: bigint }).v);
      order.push(id);
      extra.get(id)?.();
    },
  });
  return { rt, order, extra };
}
const mkH = (rt: Runtime, id: number, next: Value = null): HandleV => rt.newHandle("H", rt.rec("H", { id: rt.int(BigInt(id), "i64"), next }, S), S);
const slotOf = (rt: Runtime, name: string, v: Value): Loc => rt.loc(rt.decl(name, v, true, S), [], S);

test("S-18 第 2 条 / B3-M1：工作集按表项序号升序处理（不按创建序）；每个对象恰好析构一次，表进入 Drained", () => {
  const { rt, order } = destroyRt();
  rt.enter();
  const a = mkH(rt, 10); // idx 0
  const b = mkH(rt, 11); // idx 1
  const c = mkH(rt, 12); // idx 2
  rt.decl("a", a, true, S);
  rt.decl("c", c, true, S);
  rt.dropValue(b, S); // idx 1 空出，钩子立即跑一次（11）
  assert.deepEqual(order, [11]);
  const d = mkH(rt, 13); // 复用 idx 1
  assert.equal(d.idx, 1, "freelist 升序复用");
  rt.decl("d", d, true, S);
  order.length = 0;
  rt.destroyHandleTable(S);
  assert.deepEqual(order, [10, 13, 12], "按表项序号 0、1、2：a、d、c，不是创建序 a、c、d");
  assert.equal(rt.leaks().length, 0, "全部对象都释放了");
  rt.exit(S); // 主柄随作用域析构：已处理，静默忽略
  assert.deepEqual(order, [10, 13, 12], "出口再析构主柄不重复跑钩子");
});

test("S-18 第 2 条 / B3-M2：借用计数非零的表项跳过——记轻微事件、不析构不释放，之后 guard 归还也不补做析构；其余表项照常", () => {
  const { rt, order } = destroyRt();
  rt.enter();
  const a = mkH(rt, 10);
  const b = mkH(rt, 11);
  const cc = rt.decl("a", a, true, S);
  const bloc = slotOf(rt, "b", b);
  const g = hold(rt, rt.call(bloc, "get", [], S) as ResV, "g"); // b 上有存活的读 guard
  rt.destroyHandleTable(S);
  assert.deepEqual(order, [10], "只有 a 被析构");
  assert.equal(rt.minorEvents.length, 1);
  assert.equal(rt.minorEvents[0]!.kind, "HANDLE_DESTROY_WITH_LIVE_GUARD");
  assert.equal(rt.minorEvents[0]!.idx, b.idx);
  assert.ok(rt.leaks().some((l) => l.message.includes("hobj")), "被跳过的对象没有释放（代价是泄漏，轻微级）");
  void cc;
  rt.exit(S); // guard 归还只减计数；主柄 b 已处理、静默忽略
  assert.deepEqual(order, [10], "被跳过的表项之后也不补做析构");
  assert.equal(g.k, "guard");
});

test("S-5 / S-18：严格模式下，销毁期遇到存活 guard 抛可恢复级故障 HANDLE_DESTROY_WITH_LIVE_GUARD（同主柄析构的严格口径）", () => {
  const { rt } = destroyRt({ strict: true });
  rt.enter();
  const b = mkH(rt, 11);
  const bloc = slotOf(rt, "b", b);
  hold(rt, rt.call(bloc, "get", [], S) as ResV, "g");
  expectFault("HANDLE_DESTROY_WITH_LIVE_GUARD", () => rt.destroyHandleTable(S));
});

test("S-18 第 1 条 / FC-8 / B3-M3：Destroying 期间（钩子里）new handle 是致命故障 HANDLE_POOL_DESTROYING；Drained 之后同样", () => {
  const { rt, extra } = destroyRt();
  rt.enter();
  rt.decl("a", mkH(rt, 10), true, S);
  extra.set(10, () => {
    mkH(rt, 99);
  });
  expectFault("HANDLE_POOL_DESTROYING", () => rt.destroyHandleTable(S));
  // 另起一张表：正常销毁完（Drained）后 new handle 同样致命
  const r2 = destroyRt();
  r2.rt.enter();
  r2.rt.decl("a", mkH(r2.rt, 10), true, S);
  r2.rt.destroyHandleTable(S);
  expectFault("HANDLE_POOL_DESTROYING", () => mkH(r2.rt, 11));
});

test("S-18 第 4 条 / B3-M6：钩子里级联析构——目标仍在工作集里就立即析构并移出（不再按序号处理第二次），已处理的静默忽略（不报 DOUBLE_DROP）", () => {
  const { rt, order } = destroyRt();
  rt.enter();
  // a(idx0).next = main b(idx1)；b.next = main a 的副本不可能（唯一主柄），所以另用 c(idx2).next = main d(idx3)、d 在 c 之后才到序号
  const d = mkH(rt, 13);
  const c = mkH(rt, 12, d);
  const b = mkH(rt, 11);
  const a = mkH(rt, 10, b);
  // 表项序号：d 0、c 1、b 2、a 3（创建序反过来）；a 的钩子之后字段 next（主柄 b）随 a 的对象级联析构
  rt.decl("a", a, true, S);
  rt.decl("c", c, true, S);
  rt.destroyHandleTable(S);
  // 序号升序：d(0) → c(1) 的钩子，c.next 是 d 的主柄：d 已处理，静默忽略 → b(2) → a(3)：a.next 是 b 的主柄：b 已处理，静默忽略
  assert.deepEqual(order, [13, 12, 11, 10], "每个钩子恰好一次，顺序按序号");
  assert.equal(rt.leaks().length, 0);
  // 反向：先处理的对象持有后处理对象的主柄 → 级联立即析构并移出工作集
  const r2 = destroyRt();
  r2.rt.enter();
  const y = mkH(r2.rt, 21); // idx 0
  const x = mkH(r2.rt, 20, y); // idx 1：x.next = main y；y 的序号更小，先处理 → x 的级联目标 y 已处理
  const z = mkH(r2.rt, 31); // idx 2
  const w = mkH(r2.rt, 30, z); // idx 3
  void w;
  r2.rt.decl("x", x, true, S);
  r2.rt.decl("w", w, true, S);
  r2.rt.decl("z", z, false, S); // z 的主柄由 w 持有，这里只是占位（不拥有）
  r2.rt.destroyHandleTable(S);
  assert.deepEqual(r2.order, [21, 20, 31, 30], "y(0)、x(1)、z(2)、w(3)；w 的级联目标 z 已处理，静默忽略");
});

test("S-18 第 4 条（级联到未处理项）：序号小的对象持有序号大的对象的主柄——级联时立即析构并移出工作集，之后不再处理第二次", () => {
  const { rt, order } = destroyRt();
  rt.enter();
  const a = mkH(rt, 10); // idx 0，先创建，稍后把 next 指向 b
  const b = mkH(rt, 11); // idx 1
  // a.next = b：从 a 的对象里写入主柄字段（序号小的持有序号大的）
  const aObj = (rt as unknown as { htab: { entries: { cell: Cell }[] } }).htab.entries[0]!.cell;
  (aObj.value as unknown as { f: Record<string, Value> }).f.next = b;
  rt.decl("a", a, true, S);
  rt.destroyHandleTable(S);
  assert.deepEqual(order, [10, 11], "a 的钩子 → a 的字段级联析构 b（立即）→ 序号 1 已移出工作集，不再处理");
  assert.equal(rt.leaks().length, 0);
});

test("S-18 第 5 条：钩子里 get / get_mut——已处理表项得 Invalid，未处理表项照常返回 guard", () => {
  const { rt, extra } = destroyRt();
  rt.enter();
  const a = mkH(rt, 10); // idx 0
  const b = mkH(rt, 11); // idx 1
  rt.decl("a", a, true, S);
  rt.decl("b", b, true, S);
  const wa = rt.call(slotOf(rt, "ta", a), "weak", [], S) as HandleV;
  const wb = rt.call(slotOf(rt, "tb", b), "weak", [], S) as HandleV;
  const seen: string[] = [];
  extra.set(10, () => {
    const r = rt.call(slotOf(rt, "wb1", wb), "get", [], S) as ResV; // b 未处理
    seen.push(r.ok ? "ok" : "err");
    if (r.ok) rt.dropValue(r.v, S);
  });
  extra.set(11, () => {
    const r = rt.call(slotOf(rt, "wa1", wa), "get", [], S) as ResV; // a 已处理
    seen.push(r.ok ? "ok" : errVariant(r));
  });
  rt.destroyHandleTable(S);
  assert.deepEqual(seen, ["ok", "Invalid"]);
});

test("S-18 第 3 条 / B3-M5 / FC-14：Deferred 表项计入工作集；Destroying 期间 guard 归还只减计数、不触发补做析构，由工作集推进恰好析构一次", () => {
  const { rt, order, extra } = destroyRt();
  rt.enter();
  const x = mkH(rt, 10); // idx 0
  const d = mkH(rt, 11); // idx 1
  rt.decl("x", x, true, S);
  const dloc = slotOf(rt, "dloc", d);
  const gcell = rt.decl("g", (rt.call(dloc, "get", [], S) as ResV).v, true, S);
  rt.dropValue(d, S); // 主柄先析构：Deferred（gen 已递增，对象保留），记轻微事件
  assert.equal(rt.minorEvents.length, 1);
  assert.deepEqual(order, [], "Deferred：钩子还没跑");
  extra.set(10, () => {
    const before = order.length;
    rt.dropCell(gcell, S); // 销毁期 guard 归还：只减计数
    assert.equal(order.length, before, "归还 guard 没有触发对象的析构");
  });
  rt.destroyHandleTable(S);
  assert.deepEqual(order, [10, 11], "d（Deferred，计数已归零）按序号 1 处理，恰好一次");
  assert.equal(rt.leaks().length, 0);
  rt.exit(S);
  assert.deepEqual(order, [10, 11], "之后不再补做第二次");
});

test("S-18 第 6 条 / FC-11 / B3-M4：Drained 之后 get / get_mut 得 Invalid（主柄也不再 UAF）、is_borrowed 为 false、.weak() 只复制、== 把全部弱柄视为相等，都不访问已释放的存储；越界 idx 按失效处理", () => {
  const { rt } = destroyRt();
  rt.enter();
  const a = mkH(rt, 10);
  const b = mkH(rt, 11);
  const wa = rt.call(slotOf(rt, "ta", a), "weak", [], S) as HandleV;
  const wb = rt.call(slotOf(rt, "tb", b), "weak", [], S) as HandleV;
  rt.decl("a", a, true, S);
  rt.decl("b", b, true, S);
  rt.destroyHandleTable(S);
  const w = (h: HandleV, name: string): Loc => slotOf(rt, name, h);
  assert.equal(errVariant(rt.call(w(wa, "x1"), "get", [], S) as ResV), "Invalid");
  assert.equal(errVariant(rt.call(w(wa, "x2"), "get_mut", [], S) as ResV), "Invalid");
  assert.equal(rt.call(w(wb, "x3"), "is_borrowed", [], S), false);
  // 主柄（所属作用域尚未出口，对象已在销毁中析构）：不再是 UAF，同样得 Invalid
  assert.equal(errVariant(rt.call(rt.loc(rt.decl("m", a, false, S), [], S), "get", [], S) as ResV), "Invalid");
  assert.equal(rt.call(rt.loc(rt.decl("m2", a, false, S), [], S), "is_borrowed", [], S), false);
  // .weak() 只复制 { idx, gen }
  const w2 = rt.call(rt.loc(rt.decl("m3", a, false, S), [], S), "weak", [], S) as HandleV;
  assert.deepEqual([w2.idx, w2.gen, w2.own], [a.idx, a.gen, false]);
  // 全部弱柄相等（两个指向不同对象的弱柄、以及与空弱柄）
  assert.equal(rt.call(w(wa, "x4"), "eq", [wb], S), true);
  // 越界 idx：失效
  const bogus: HandleV = { k: "handle", own: false, idx: 999, gen: 0, tid: a.tid };
  assert.equal(errVariant(rt.call(w(bogus, "x5"), "get", [], S) as ResV), "Invalid");
  rt.exit(S);
});

test("D145 / R1：销毁期遇到写 guard（计数 -1）的表项同样跳过——记一条轻微事件、不析构、guard 归还也不补做；其余表项照常", () => {
  const { rt, order } = destroyRt();
  rt.enter();
  const a = mkH(rt, 10);
  const b = mkH(rt, 11);
  const c = mkH(rt, 12);
  rt.decl("a", a, true, S);
  const bloc = slotOf(rt, "b", b);
  rt.decl("c", c, true, S);
  hold(rt, rt.call(bloc, "get_mut", [], S) as ResV, "gm"); // b 上有存活的写 guard：计数 -1
  assert.equal((rt as unknown as { htab: { entries: { borrow: number }[] } }).htab.entries[b.idx]!.borrow, -1);
  rt.destroyHandleTable(S);
  assert.deepEqual(order, [10, 12], "a、c 照常析构，b（写 guard）被跳过");
  assert.equal(rt.minorEvents.length, 1);
  assert.equal(rt.minorEvents[0]!.idx, b.idx);
  assert.ok(rt.leaks().some((l) => l.message.includes("hobj")), "被跳过的对象没有释放");
  rt.exit(S); // 写 guard 归还只把 -1 回到 0；主柄已处理
  assert.deepEqual(order, [10, 12], "之后不补做析构");
});

// ============================================================================
// S2.3-2 Arena jrt 运行期语义自检（矩阵 §6.1 / §6.2、R1/R2/M1–M12 隔离、FC-1–FC-11、独立性守卫、R3 一致性）
// ============================================================================

import type { ArenaGuardV, ArenaPtrV, GlobalArenaTable } from "../../runtime/arena_rt.ts";
import { parseSource } from "../../src/backend/js/run.ts";
import { generateJs } from "../../src/backend/js/gen.ts";
import { coreOf } from "../../src/core/lower.ts";
import { checkDeclRules } from "../../src/verify/decl_check.ts";
import { buildBorrowCfg } from "../../src/verify/borrow_cfg/build.ts";
import { checkOwnership } from "../../src/verify/ownership_checker.ts";
import { classifyArenaGetRole } from "../../src/core/arena_access.ts";
import { expandSurfaceTypeAlias } from "../../src/verify/borrow_cfg/build.ts";
import type { Block as CoreBlock, Expr as CoreExpr, Stmt as CoreStmt, TypeExpr as CoreTypeExpr } from "../../src/core/ast.ts";
import { readdirSync, statSync } from "node:fs";

function atabOf(rt: Runtime): GlobalArenaTable {
  return (rt as unknown as { atab: GlobalArenaTable }).atab;
}

function dropCallsOf(rt: Runtime): { dropValueCalls: number; userDropHookCalls: number } {
  const r = rt as unknown as { dropValueCallsCount: number; userDropHookCallsCount: number };
  return { dropValueCalls: r.dropValueCallsCount, userDropHookCalls: r.userDropHookCallsCount };
}

function arenaErrVariant(v: Value): string {
  if (!(v !== null && typeof v === "object" && "k" in v && v.k === "res" && !v.ok)) {
    assert.fail(`应返回 Err，实际：${String(v !== null && typeof v === "object" && "k" in v ? v.k : v)}`);
  }
  assert.ok(v.v !== null && typeof v.v === "object" && "k" in v.v && v.v.k === "enum" && v.v.t === "ArenaError");
  return v.v.v;
}

function arenaOkVal(v: Value): Value {
  if (!(v !== null && typeof v === "object" && "k" in v && v.k === "res" && v.ok)) {
    assert.fail(`应返回 Ok，实际：${String(v !== null && typeof v === "object" && "k" in v ? v.k : v)}`);
  }
  return v.v;
}

function mkNodeVal(rt: Runtime, kind: bigint, inferred = 0n): Value {
  return rt.rec("Node", { kind: rt.int(kind, "i64"), inferred: rt.int(inferred, "i64") }, S);
}

test("Arena §6.1 矩阵：5 种胖指针形态 × 6 种域状态（Live/Free/Pending/Reused/Retired/null）与 C15 规范化判等", () => {
  const rt = new Runtime(1_000_000, { arenaGenCap: 2 });
  rt.enter();

  // 1) Live 状态：分配 5 种胖指针
  const a1 = rt.arenaNew(rt.int(128n, "isize"), S);
  const a1Cell = rt.decl("a1", a1, true, S);
  const a1Loc = rt.loc(a1Cell, [], S);

  const pMut = rt.arenaAllocObj(a1Loc, "Node", mkNodeVal(rt, 10n, 1n), S);
  const pRo: ArenaPtrV = { ...pMut, mut: false };
  const sStr = rt.call(a1Loc, "alloc_str", [rt.literal("hello")], S) as ArenaPtrV;
  const vSrc = rt.vec("Node", S);
  rt.push(vSrc, mkNodeVal(rt, 20n, 2n), S);
  rt.push(vSrc, mkNodeVal(rt, 30n, 3n), S);
  const sRo = rt.call(a1Loc, "alloc_slice", [rt.asSlice(vSrc, S)], S) as ArenaPtrV;
  const sMut = rt.call(a1Loc, "alloc_slice_mut", [rt.asSlice(vSrc, S)], S) as ArenaPtrV;
  const sEmpty = rt.call(a1Loc, "empty_slice", [], S) as ArenaPtrV;
  rt.dropValue(vSrc, S);

  // Live 态访问全部成功
  const g1 = arenaOkVal(rt.arenaAccess("borrow_read_obj", "default_err", pRo, {}, S)) as ArenaGuardV;
  assert.equal((rt.field(rt.deref(g1, S), "kind", S) as { v: bigint }).v, 10n);
  rt.dropValue(g1, S);

  const g2 = arenaOkVal(rt.arenaAccess("borrow_mut_obj", "default_err", pMut, {}, S)) as ArenaGuardV;
  rt.lwrite(rt.subLoc(g2.at, "kind"), rt.int(11n, "i64"), S);
  rt.dropValue(g2, S);
  assert.equal((rt.arenaAccess("read_field", "safe_direct", pRo, { fieldPath: ["kind"], safeSite: "t:1:1", safeReason: "ok" }, S) as { v: bigint }).v, 11n);

  const gStr = arenaOkVal(rt.arenaAccess("borrow_read_slice", "default_err", sStr, {}, S)) as ArenaGuardV;
  assert.equal((rt.len(rt.deref(gStr, S), S)), 5n);
  rt.dropValue(gStr, S);
  assert.equal((rt.arenaLen(sStr, S) as { v: bigint }).v, 5n);
  assert.equal((rt.arenaLen(sEmpty, S) as { v: bigint }).v, 0n);
  assert.equal(rt.eq(sEmpty, null, S), false, "非空零长切片存活时不等于 null");

  const gSlice = arenaOkVal(rt.arenaAccess("borrow_read_slice", "default_err", sRo, {}, S)) as ArenaGuardV;
  assert.equal(rt.len(rt.deref(gSlice, S), S), 2n);
  rt.dropValue(gSlice, S);

  // Live 态 C15 判等：不同对象不等，同对象相等，与 null 不等
  assert.equal(rt.eq(pMut, pRo, S), true);
  assert.equal(rt.eq(pRo, null, S), false);
  const p2 = rt.arenaAllocObj(a1Loc, "Node", mkNodeVal(rt, 99n), S);
  assert.equal(rt.eq(pMut, p2, S), false);

  // 2) Pending 状态：持有旧读者 gHold 时 drop a1
  const gHold = arenaOkVal(rt.arenaAccess("borrow_read_obj", "default_err", pRo, {}, S)) as ArenaGuardV;
  rt.dropCell(a1Cell, S);
  assert.equal(atabOf(rt).getEntryForTest(a1.idx)?.state, "Pending");
  // 旧读者仍可读完好块
  assert.equal((rt.field(rt.deref(gHold, S), "kind", S) as { v: bigint }).v, 11n);
  // 5 种形态在 Pending 下新访问全部失效，C15 均等于 null
  for (const ptr of [pRo, pMut, sStr, sRo, sMut, sEmpty]) {
    assert.equal(arenaErrVariant(rt.arenaAccess(ptr.sub === "obj" ? "borrow_read_obj" : "borrow_read_slice", "default_err", ptr, {}, S)), "Invalid");
    assert.equal(rt.arenaAccess(ptr.sub === "obj" ? "read_copy" : "borrow_read_slice", "default_opt", ptr, {}, S), null);
    expectFault("ARENA_STALE_ACCESS", () =>
      rt.arenaAccess(ptr.sub === "obj" ? "read_copy" : "borrow_read_slice", "safe_direct", ptr, { safeSite: "t:2:1", safeReason: "pending" }, S),
    );
    assert.equal(rt.eq(ptr, null, S), true);
  }
  assert.equal(rt.eq(pRo, p2, S), true, "C15：两个已失效指针规范化后互等");
  assert.equal((rt.arenaLen(sStr, S) as { v: bigint }).v, 5n, "len() 只读胖指针字段，不查表项");

  // 3) Free 状态：释放 gHold → 补释块，表项 gen=1 (< genCap=2) 归还 LIFO 栈
  rt.dropValue(gHold, S);
  assert.equal(atabOf(rt).getEntryForTest(a1.idx)?.state, "Free");
  for (const ptr of [pRo, pMut, sStr, sRo, sMut]) {
    assert.equal(arenaErrVariant(rt.arenaAccess(ptr.sub === "obj" ? "borrow_read_obj" : "borrow_read_slice", "default_err", ptr, {}, S)), "Invalid");
    assert.equal(rt.eq(ptr, null, S), true);
  }

  // 4) Reused 状态：LIFO 复用 idx=0，gen=1
  const a2 = rt.arenaNew(rt.int(64n, "isize"), S);
  assert.equal(a2.idx, a1.idx, "LIFO 复用刚归还的表项");
  assert.equal(a2.gen, 1);
  const a2Cell = rt.decl("a2", a2, true, S);
  for (const ptr of [pRo, pMut, sStr, sRo, sMut]) {
    assert.equal(arenaErrVariant(rt.arenaAccess(ptr.sub === "obj" ? "borrow_read_obj" : "borrow_read_slice", "default_err", ptr, {}, S)), "Invalid");
    expectFault("ARENA_STALE_ACCESS", () =>
      rt.arenaAccess(ptr.sub === "obj" ? "read_copy" : "borrow_read_slice", "safe_direct", ptr, { safeSite: "t:3:1", safeReason: "reused" }, S),
    );
  }

  // 5) Retired 状态：再销毁 a2，gen++ 变为 2 === arenaGenCap → 永久退役
  rt.dropCell(a2Cell, S);
  assert.equal(atabOf(rt).getEntryForTest(a1.idx)?.state, "Retired");
  const a3 = rt.arenaNew(rt.int(64n, "isize"), S);
  assert.notEqual(a3.idx, a1.idx, "饱和退役表项绝不再分配");
  const a3Cell = rt.decl("a3", a3, true, S);
  for (const ptr of [pRo, pMut, sStr, sRo, sMut]) {
    assert.equal(arenaErrVariant(rt.arenaAccess(ptr.sub === "obj" ? "borrow_read_obj" : "borrow_read_slice", "default_err", ptr, {}, S)), "Invalid");
  }

  // 6) null 胖指针
  assert.equal(arenaErrVariant(rt.arenaAccess("borrow_read_obj", "default_err", null, {}, S)), "Invalid");
  assert.equal(rt.arenaAccess("read_copy", "default_opt", null, {}, S), null);
  expectFault("ARENA_STALE_ACCESS", () =>
    rt.arenaAccess("read_copy", "safe_direct", null, { safeSite: "t:4:1", safeReason: "null" }, S),
  );
  assert.equal(rt.arenaFaultEvents[rt.arenaFaultEvents.length - 1]!.idx, "null");
  assert.equal((rt.arenaLen(null, S) as { v: bigint }).v, 0n);
  expectFault("INDEX_OUT_OF_BOUNDS", () => rt.arenaAt(null, rt.int(0n, "isize"), S));
  expectFault("INDEX_OUT_OF_BOUNDS", () => rt.arenaSubSlice(null, 0n, 1n, S));

  rt.dropCell(a3Cell, S);
  rt.exit(S);
  assert.deepEqual(rt.leaks(), []);
});

test("Arena §6.2 矩阵：全部入口 × 6 种冲突状态、s.at(i) vs s[a..b] 求交/不相交、单字段读不查侧表、M9/M10 分流", () => {
  const rt = new Runtime();
  rt.enter();
  const a = rt.arenaNew(rt.int(128n, "isize"), S);
  const aLoc = rt.loc(rt.decl("a", a, true, S), [], S);
  const p = rt.arenaAllocObj(aLoc, "Node", mkNodeVal(rt, 10n, 1n), S);
  const q = rt.arenaAllocObj(aLoc, "Node", mkNodeVal(rt, 20n, 2n), S);
  const v = rt.vec("Node", S);
  for (let i = 0n; i < 4n; i++) rt.push(v, mkNodeVal(rt, 100n + i, i), S);
  const s = rt.call(aLoc, "alloc_slice_mut", [rt.asSlice(v, S)], S) as ArenaPtrV;
  rt.dropValue(v, S);

  // 状态 A：同对象活跃读 (active_reads)
  const r1 = arenaOkVal(rt.arenaAccess("borrow_read_obj", "default_err", p, {}, S)) as ArenaGuardV;
  // 读-读不冲突
  const r2 = arenaOkVal(rt.arenaAccess("borrow_read_obj", "default_err", p, {}, S)) as ArenaGuardV;
  assert.equal((rt.field(rt.deref(r2, S), "kind", S) as { v: bigint }).v, 10n);
  rt.dropValue(r2, S);
  // get_opt 读-读不冲突
  assert.notEqual(rt.arenaAccess("read_copy", "default_opt", p, {}, S), null);
  // 默认轨写全部返回 ArenaError.Borrowed，原值未改（M7 / M9）
  assert.equal(arenaErrVariant(rt.arenaAccess("borrow_mut_obj", "default_err", p, {}, S)), "Borrowed");
  assert.equal(arenaErrVariant(rt.arenaAccess("write_single", "default_err", p, { rhs: mkNodeVal(rt, 999n) }, S)), "Borrowed");
  assert.equal((rt.field(rt.deref(r1, S), "kind", S) as { v: bigint }).v, 10n, "冲突时原值未改");
  // @safe 写全部抛 RUNTIME_BORROW_VIOLATION（M7 / M9）
  expectFault("RUNTIME_BORROW_VIOLATION", () =>
    rt.arenaAccess("write_single", "safe_direct", p, { fieldPath: ["kind"], rhs: rt.int(999n, "i64") }, S),
  );
  expectFault("RUNTIME_BORROW_VIOLATION", () =>
    rt.arenaAccess("borrow_mut_obj", "safe_direct", p, {}, S),
  );
  // 不同对象 q 写不冲突
  arenaOkVal(rt.arenaAccess("write_single", "default_err", q, { rhs: mkNodeVal(rt, 21n) }, S));
  rt.dropValue(r1, S);

  // 状态 B：同对象活跃写 (active_muts)
  const w1 = arenaOkVal(rt.arenaAccess("borrow_mut_obj", "default_err", p, {}, S)) as ArenaGuardV;
  // 默认轨读/写/set 全部 Borrowed（M6）
  assert.equal(arenaErrVariant(rt.arenaAccess("borrow_read_obj", "default_err", p, {}, S)), "Borrowed");
  assert.equal(arenaErrVariant(rt.arenaAccess("read_copy", "default_err", p, {}, S)), "Borrowed");
  assert.equal(arenaErrVariant(rt.arenaAccess("borrow_mut_obj", "default_err", p, {}, S)), "Borrowed");
  assert.equal(arenaErrVariant(rt.arenaAccess("write_single", "default_err", p, { rhs: mkNodeVal(rt, 888n) }, S)), "Borrowed");
  // 可选轨 get_opt 冲突返回 null 且不抛故障（M10）
  assert.equal(rt.arenaAccess("read_copy", "default_opt", p, {}, S), null);
  // @safe 读借 / 整值复制 / 写 均报 RUNTIME_BORROW_VIOLATION
  expectFault("RUNTIME_BORROW_VIOLATION", () => rt.arenaAccess("borrow_read_obj", "safe_direct", p, {}, S));
  expectFault("RUNTIME_BORROW_VIOLATION", () => rt.arenaAccess("read_copy", "safe_direct", p, {}, S));
  expectFault("RUNTIME_BORROW_VIOLATION", () => rt.arenaAccess("write_single", "safe_direct", p, { fieldPath: ["kind"], rhs: rt.int(1n, "i64") }, S));
  // @safe 单字段读不查侧表（next/04 §4.2 D-m2）
  assert.equal((rt.arenaAccess("read_field", "safe_direct", p, { fieldPath: ["kind"] }, S) as { v: bigint }).v, 10n);
  // 同域不同对象 q 写不冲突
  const wq = arenaOkVal(rt.arenaAccess("borrow_mut_obj", "default_err", q, {}, S)) as ArenaGuardV;
  rt.dropValue(wq, S);
  rt.dropValue(w1, S);

  // 状态 C：切片区间 [1, 3) 活跃只读 (active_slice_reads) — M8 区分格
  const sub13 = rt.arenaSubSlice(s, 1n, 3n, S);
  const gSliceRead = arenaOkVal(rt.arenaAccess("borrow_read_slice", "default_err", sub13, {}, S)) as ArenaGuardV;
  // s.at(2) 落在 [1, 3) 内：相交冲突！
  const at2 = rt.arenaAt(s, rt.int(2n, "isize"), S);
  assert.equal(arenaErrVariant(rt.arenaAccess("write_single", "default_err", at2, { rhs: mkNodeVal(rt, 777n) }, S)), "Borrowed");
  assert.equal(arenaErrVariant(rt.arenaAccess("borrow_mut_obj", "default_err", at2, {}, S)), "Borrowed");
  expectFault("RUNTIME_BORROW_VIOLATION", () =>
    rt.arenaAccess("write_single", "safe_direct", s, { index: rt.int(2n, "isize"), fieldPath: ["kind"], rhs: rt.int(777n, "i64") }, S),
  );
  // 整段 s.get_mut() 与 [1, 3) 相交：Borrowed
  assert.equal(arenaErrVariant(rt.arenaAccess("borrow_mut_slice", "default_err", s, {}, S)), "Borrowed");
  // 不相交子切片 s[0..1].get_mut() 与 s.at(0) / s.at(3) 写入均合法放行！
  const sub01 = rt.arenaSubSlice(s, 0n, 1n, S);
  const gSub01Mut = arenaOkVal(rt.arenaAccess("borrow_mut_slice", "default_err", sub01, {}, S)) as ArenaGuardV;
  rt.dropValue(gSub01Mut, S);
  const at0 = rt.arenaAt(s, rt.int(0n, "isize"), S);
  const at3 = rt.arenaAt(s, rt.int(3n, "isize"), S);
  arenaOkVal(rt.arenaAccess("write_single", "default_err", at0, { rhs: mkNodeVal(rt, 500n) }, S));
  arenaOkVal(rt.arenaAccess("write_single", "default_err", at3, { rhs: mkNodeVal(rt, 503n) }, S));
  rt.dropValue(gSliceRead, S);

  // 状态 D：s.at(1) 活跃写 vs 切片只读（相交冲突，不相交放行）
  const at1 = rt.arenaAt(s, rt.int(1n, "isize"), S);
  const wAt1 = arenaOkVal(rt.arenaAccess("borrow_mut_obj", "default_err", at1, {}, S)) as ArenaGuardV;
  assert.equal(arenaErrVariant(rt.arenaAccess("borrow_read_slice", "default_err", sub13, {}, S)), "Borrowed");
  assert.equal(rt.arenaAccess("borrow_read_slice", "default_opt", sub13, {}, S), null);
  expectFault("RUNTIME_BORROW_VIOLATION", () => rt.arenaAccess("borrow_read_slice", "safe_direct", sub13, {}, S));
  const gDisjoint = arenaOkVal(rt.arenaAccess("borrow_read_slice", "default_err", sub01, {}, S)) as ArenaGuardV;
  rt.dropValue(gDisjoint, S);
  rt.dropValue(wAt1, S);

  rt.exit(S);
  assert.deepEqual(rt.leaks(), []);
});

test("Arena R1/R2/M1/M2/M5 隔离格：复用 gen 失配(M1)、Live+gen 匹配异域注入(M2)、先增后判饱和退役(M5)", () => {
  // M1 隔离：同一 idx=0 经 LIFO 复用，state="Live" 且 ownerDomain 相同，仅 gen=1 !== ptr.gen=0
  {
    const rt = new Runtime();
    rt.enter();
    const a1 = rt.arenaNew(rt.int(64n, "isize"), S);
    const c1 = rt.decl("a1", a1, true, S);
    const p1 = rt.arenaAllocObj(rt.loc(c1, [], S), "Node", mkNodeVal(rt, 42n), S);
    rt.dropCell(c1, S);
    const a2 = rt.arenaNew(rt.int(64n, "isize"), S);
    assert.equal(a2.idx, 0);
    assert.equal(a2.gen, 1);
    rt.decl("a2", a2, true, S);
    assert.equal(atabOf(rt).getEntryForTest(0)?.state, "Live");
    assert.equal(atabOf(rt).getEntryForTest(0)?.ownerDomain, atabOf(rt).currentDomainId);
    assert.equal(arenaErrVariant(rt.arenaAccess("read_copy", "default_err", p1, {}, S)), "Invalid");
    expectFault("ARENA_STALE_ACCESS", () =>
      rt.arenaAccess("read_copy", "safe_direct", p1, { safeSite: "m1:1:1", safeReason: "m1" }, S),
    );
    const ev = rt.arenaFaultEvents[rt.arenaFaultEvents.length - 1]!;
    assert.equal(ev.reason, "stale_gen");
    assert.equal(ev.idx, 0);
    assert.equal(ev.gen, 0);
    assert.equal(ev.tableGen, 1);
    rt.exit(S);
    assert.deepEqual(rt.leaks(), []);
  }

  // M2 隔离：域 Live 且 entry.gen === p.gen === 0 完全相同，仅注入异域 ownerDomain=999n
  {
    const rt = new Runtime();
    rt.enter();
    const a = rt.arenaNew(rt.int(64n, "isize"), S);
    const c = rt.decl("a", a, true, S);
    const p = rt.arenaAllocObj(rt.loc(c, [], S), "Node", mkNodeVal(rt, 77n), S);
    atabOf(rt).setEntryOwnerForTest(a.idx, 999n);
    assert.equal(arenaErrVariant(rt.arenaAccess("read_copy", "default_err", p, {}, S)), "Invalid");
    expectFault("ARENA_STALE_ACCESS", () =>
      rt.arenaAccess("read_copy", "safe_direct", p, { safeSite: "m2:1:1", safeReason: "m2" }, S),
    );
    assert.equal(rt.arenaFaultEvents[rt.arenaFaultEvents.length - 1]!.reason, "domain_mismatch");
    // 恢复属主以便正常退出不泄
    atabOf(rt).setEntryOwnerForTest(a.idx, atabOf(rt).currentDomainId);
    rt.exit(S);
    assert.deepEqual(rt.leaks(), []);
  }

  // M5 隔离（R1 先增后判）：arenaGenCap=2，idx=0 销毁 2 次后 gen===2 永久退役，第 3 次必须给 idx=1
  {
    const rt = new Runtime(1_000_000, { arenaGenCap: 2 });
    rt.enter();
    const a0 = rt.arenaNew(rt.int(64n, "isize"), S);
    assert.equal(a0.idx, 0);
    assert.equal(a0.gen, 0);
    rt.dropValue(a0, S); // gen: 0 -> 1 (< 2)，回 free 栈
    const a1 = rt.arenaNew(rt.int(64n, "isize"), S);
    assert.equal(a1.idx, 0);
    assert.equal(a1.gen, 1);
    rt.dropValue(a1, S); // gen: 1 -> 2 (>= 2)，永久退役不入 free 栈
    assert.equal(atabOf(rt).getEntryForTest(0)?.state, "Retired");
    const a2 = rt.arenaNew(rt.int(64n, "isize"), S);
    assert.equal(a2.idx, 1, "已饱和退役的 idx=0 绝不可再次分配");
    assert.equal(a2.gen, 0);
    rt.dropValue(a2, S);
    rt.exit(S);
    assert.deepEqual(rt.leaks(), []);
  }
});

test("Arena M11/FC-4 与 M12/FC-8 隔离格：elideCheck 绕过校验触已释块报 UAF；域销毁零钩子零 dropValue", () => {
  const rt = new Runtime();
  rt.enter();
  const a = rt.arenaNew(rt.int(64n, "isize"), S);
  const aLoc = rt.loc(rt.decl("a", a, true, S), [], S);
  const p = rt.arenaAllocObj(aLoc, "Node", mkNodeVal(rt, 55n), S);
  const s = rt.call(aLoc, "alloc_str", [rt.literal("abc")], S) as ArenaPtrV;

  // M12 / FC-8：销毁域时绝不触发用户 drop 钩子、绝不对块内对象递归 dropValue
  const before = dropCallsOf(rt);
  rt.exit(S);
  const after = dropCallsOf(rt);
  assert.equal(after.userDropHookCalls, before.userDropHookCalls, "域销毁零用户 drop 钩子");
  // 只有 BumpArena 自身进了一次 dropValue
  assert.equal(after.dropValueCalls - before.dropValueCalls, 1, "块内对象不进 dropValue");
  assert.deepEqual(rt.leaks(), []);

  // M11 / FC-4：即使第 2 单错误消除跳过代际校验（且原表项已被 LIFO 新域复用使 entry.head 非空），
  // 触达已释放对象或字符串块仍必由 chunk.freed/cell.dead/strBuf.freed 抓出 Violation("UAF")
  rt.enter();
  const aReuse = rt.arenaNew(rt.int(64n, "isize"), S);
  assert.equal(aReuse.idx, a.idx, "LIFO 复用 idx，使 entry.head 非空以隔离 chunk.freed/cell.dead");
  rt.decl("aReuse", aReuse, true, S);
  expectViolation("UAF", () => rt.arenaAccess("read_copy", "safe_direct", p, { elideCheck: true }, S));
  expectViolation("UAF", () => rt.arenaAccess("read_field", "safe_direct", p, { fieldPath: ["kind"], elideCheck: true }, S));
  expectViolation("UAF", () => rt.arenaAccess("borrow_read_slice", "safe_direct", s, { elideCheck: true }, S));
  rt.exit(S);
  assert.deepEqual(rt.leaks(), []);
});

test("Arena 故障与失败关闭（FC-1/2/3/9/10/11 + T14 负 cap 内部测试 + 跨 await 乱序摘除 API）", () => {
  // BORROW_COUNT_OVERFLOW (arenaBorrowCap = 2)
  {
    const rt = new Runtime(1_000_000, { arenaBorrowCap: 2 });
    rt.enter();
    const a = rt.arenaNew(rt.int(64n, "isize"), S);
    const aLoc = rt.loc(rt.decl("a", a, true, S), [], S);
    const p = rt.arenaAllocObj(aLoc, "Node", mkNodeVal(rt, 1n), S);
    const g1 = arenaOkVal(rt.arenaAccess("borrow_read_obj", "default_err", p, {}, S)) as ArenaGuardV;
    const g2 = arenaOkVal(rt.arenaAccess("borrow_read_obj", "default_err", p, {}, S)) as ArenaGuardV;
    expectFault("BORROW_COUNT_OVERFLOW", () => rt.arenaAccess("borrow_read_obj", "default_err", p, {}, S));
    assert.equal(atabOf(rt).getEntryForTest(a.idx)?.borrow, 2, "溢出前不修改 KR");
    assert.equal(a.head.activeReads.length, 2, "溢出前不修改侧表");
    // 乱序摘除（模拟跨 .await：先放 g1 再放 g2）
    rt.dropValue(g1, S);
    assert.equal(a.head.activeReads.length, 1);
    rt.dropValue(g2, S);
    assert.equal(a.head.activeReads.length, 0);
    assert.equal(atabOf(rt).getEntryForTest(a.idx)?.borrow, 0);
    rt.exit(S);
    assert.deepEqual(rt.leaks(), []);
  }

  // OUT_OF_MEMORY (arenaAllocCap = 2) + G-37 统一 BAD_LENGTH（退役 T14）
  {
    const rt = new Runtime(1_000_000, { arenaAllocCap: 2 });
    rt.enter();
    expectFault("BAD_LENGTH", () => rt.arenaNew(rt.int(-1n, "isize"), S));
    const a = rt.arenaNew(rt.int(64n, "isize"), S); // 消耗 1
    const aLoc = rt.loc(rt.decl("a", a, true, S), [], S);
    rt.arenaAllocObj(aLoc, "Node", mkNodeVal(rt, 1n), S); // 消耗 2
    expectFault("OUT_OF_MEMORY", () => rt.arenaAllocObj(aLoc, "Node", mkNodeVal(rt, 2n), S)); // 超限
    expectFault("BAD_LENGTH", () => rt.call(aLoc, "alloc_slice_fill", [rt.int(-1n, "isize"), rt.int(0n, "i64")], S));
    rt.exit(S);
    assert.deepEqual(rt.leaks(), []);
  }

  // FC-1 / FC-2 / FC-3 / FC-10 / FC-11
  {
    const rt = new Runtime();
    rt.enter();
    const a = rt.arenaNew(rt.int(64n, "isize"), S);
    const aLoc = rt.loc(rt.decl("a", a, true, S), [], S);
    const p = rt.arenaAllocObj(aLoc, "Node", mkNodeVal(rt, 1n), S);
    // FC-1: 未知 op → 内部断言；未知 BumpArena 方法 → TypeConfusion
    assert.throws(() => rt.arenaAccess("bogus_op" as never, "default_err", p, {}, S), /内部断言/);
    assert.throws(() => rt.call(aLoc, "unknown_method", [], S), TypeConfusion);
    // FC-10: 非 Arena 值传给 Arena 原语 → TypeConfusion
    assert.throws(() => rt.arenaAllocObj(rt.int(1n, "i64"), "Node", mkNodeVal(rt, 1n), S), TypeConfusion);
    assert.throws(() => rt.arenaAccess("read_copy", "default_err", rt.int(1n, "i64"), {}, S), TypeConfusion);
    // FC-11: BumpArena 重复析构 → DOUBLE_DROP
    const a2 = rt.arenaNew(rt.int(64n, "isize"), S);
    rt.dropValue(a2, S);
    expectViolation("DOUBLE_DROP", () => rt.dropValue(a2, S));
    // FC-3: 侧表条目缺失 → 内部断言
    const gMiss = arenaOkVal(rt.arenaAccess("borrow_read_obj", "default_err", p, {}, S)) as ArenaGuardV;
    a.head.activeReads.pop();
    assert.throws(() => rt.dropValue(gMiss, S), /摘除未命中/);
    // 补回使退出干净（前面 dropValue 已 release res，恢复 borrow 到 0）
    atabOf(rt).getEntryForTest(a.idx)!.borrow = 0;
    // FC-2: KR 下溢 → 内部断言
    const gUnder = arenaOkVal(rt.arenaAccess("borrow_read_obj", "default_err", p, {}, S)) as ArenaGuardV;
    atabOf(rt).getEntryForTest(a.idx)!.borrow = 0;
    assert.throws(() => rt.dropValue(gUnder, S), /KR 下溢/);
    rt.exit(S);
    assert.deepEqual(rt.leaks(), []);
  }
});

test("Arena 架构独立性导入守卫：core/ 零 sema/verify、runtime/ 与 backend/js/ 零 verify/ 依赖", () => {
  const compilerRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
  const coreFiles = ["src/core/safe_scope.ts", "src/core/arena_access.ts", "src/core/builtin_assert.ts"];
  for (const rel of coreFiles) {
    const src = readFileSync(join(compilerRoot, rel), "utf8");
    const imports = [...src.matchAll(/^\s*import\b[^;]*from\s+["']([^"']+)["']/gm)].map((m) => m[1]!);
    for (const imp of imports) {
      assert.ok(!imp.includes("verify/"), `${rel} 禁止导入 verify/：${imp}`);
      assert.ok(!imp.includes("sema/"), `${rel} 禁止导入 sema/：${imp}`);
    }
  }
  const rtAndBackend = [
    "runtime/arena_rt.ts",
    "runtime/gc_rt.ts",
    "runtime/jrt.ts",
    "src/backend/js/arena_emit.ts",
    "src/backend/js/arena_elide.ts",
    "src/backend/js/gen.ts",
  ];
  for (const rel of rtAndBackend) {
    const src = readFileSync(join(compilerRoot, rel), "utf8");
    const imports = [...src.matchAll(/^\s*import\b[^;]*from\s+["']([^"']+)["']/gm)].map((m) => m[1]!);
    for (const imp of imports) {
      assert.ok(
        !imp.includes("verify/safe_attr") &&
          !imp.includes("verify/arena") &&
          !imp.includes("verify/ownership") &&
          !imp.includes("verify/borrow_cfg") &&
          !imp.includes("verify/gc/gc_runtime_guard"),
        `${rel} 禁止导入检查器内部模块或已退役的 T15 守卫：${imp}`,
      );
      if (rel === "src/backend/js/arena_elide.ts" || rel === "runtime/gc_rt.ts") {
        assert.ok(!imp.includes("verify/"), `${rel} 禁止导入 verify/：${imp}`);
        assert.ok(!imp.includes("sema/"), `${rel} 禁止导入 sema/：${imp}`);
      }
      if (rel === "runtime/gc_rt.ts") {
        assert.ok(!imp.includes("backend/"), `${rel} 禁止导入 backend/：${imp}`);
      }
    }
  }
});

test("Arena 设计卡 R3 借用位 vs 复制位全量语料与五种边界形态一致性守卫（D261 已修复，零非对称）", () => {
  const compilerRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
  const spanKey = (sp: { file: string; startLine: number; startCol: number }): string =>
    `${sp.file}:${sp.startLine}:${sp.startCol}`;

  // 1) 五种边界形态显式核对（同时实跑 checkOwnership 与 generateJs）
  const boundarySrc = `
struct Node { kind: i64 }
impl Node { fn score(self) -> i64 { return self.kind } }
fn read_node(n: Node) -> i64 { return n.kind }

fn b1_val_ann() -> i64 ! ArenaError {
  val a = BumpArena.new(64)
  val p: arena(mut) Node = new arena(a) Node { kind: 1 }
  val r: Node = p.get()?
  return r.kind
}
fn b2_var_copy() -> i64 ! ArenaError {
  val a = BumpArena.new(64)
  val p: arena(mut) Node = new arena(a) Node { kind: 2 }
  var r = p.get()?
  r.kind = 9
  return r.kind
}
fn b3_val_own() -> i64 ! ArenaError {
  val a = BumpArena.new(64)
  val p: arena(mut) Node = new arena(a) Node { kind: 3 }
  val r = own p.get()?
  return r.kind
}
fn b4_grouped() -> i64 ! ArenaError {
  val a = BumpArena.new(64)
  val p: arena(mut) Node = new arena(a) Node { kind: 4 }
  val r = (p.get()?)
  val x = read_node((p.get()?))
  val y = (p.get()?).score()
  return r.kind + x + y
}
fn b5_coalesce(opt: Node?) -> i64 ! ArenaError {
  val a = BumpArena.new(64)
  val p: arena(mut) Node = new arena(a) Node { kind: 5 }
  val r = opt ?? p.get()?
  return r.kind
}
`;
  const bp = parseSource(boundarySrc, "r3_boundary.jn");
  assert.deepEqual(bp.parseErrors, []);
  const bGenSpans = new Set<string>();
  generateJs(bp.inputs, null, {
    onArenaBorrowGet: (sp) => bGenSpans.add(spanKey(sp)),
  });
  // 检查各边界函数里的 p.get() 是否按 R3 表归类：
  // b1(L9): local_bind_read; b2(L15): copy_slot(不在 gen borrow 集); b3(L22): local_bind_read;
  // b4(L28,L29,L30): local_bind_read / ro_arg / method_recv; b5(L36): copy_slot(不在 gen borrow 集)
  const bLines = [...bGenSpans].map((k) => Number(k.split(":")[1])).sort((x, y) => x - y);
  assert.deepEqual(bLines, [9, 22, 28, 29, 30], `五种边界形态的生成器借用位行号应精确为 [9, 22, 28, 29, 30]，实际：${JSON.stringify(bLines)}`);

  // 验证 D261 已根治：检查器对 `var r = p.get()?; drop a` 与 `val r = opt ?? p.get()?; drop a` 均按复制位不挂域锁（与 jrt 零非对称）
  const d259Probe = `
struct Node { kind: i64 }
fn var_drop() -> i64 ! ArenaError {
  val a = BumpArena.new(64)
  val p: arena(mut) Node = new arena(a) Node { kind: 2 }
  var r = p.get()?
  drop a
  return r.kind
}
fn coalesce_drop(opt: Node?) -> i64 ! ArenaError {
  val a = BumpArena.new(64)
  val p: arena(mut) Node = new arena(a) Node { kind: 5 }
  val r = opt ?? p.get()?
  drop a
  return r.kind
}
`;
  const dp = parseSource(d259Probe, "d259_probe.jn");
  const dCore = coreOf(dp.inputs[0]!.ast);
  checkDeclRules(dCore, []);
  const dRep = checkOwnership(buildBorrowCfg(dCore));
  const dLines = dRep.diagnostics.filter((d) => d.code === "E0202_VIEW_INVALIDATION").map((d) => d.span.startLine);
  assert.ok(!dLines.includes(7), `D261 已修复：检查器对 var r = p.get()? 后 drop a 不应再报 E0202，实际：${JSON.stringify(dLines)}`);
  assert.ok(!dLines.includes(14), `设计卡 R3：opt ?? p.get()? 后 drop a 不挂域锁，实际：${JSON.stringify(dLines)}`);

  // 2) 全量 Arena spec_corpus 语料一致性核对：共享分类器 (AST + Core ty) vs generateJs onArenaBorrowGet
  const corpusRoot = join(compilerRoot, "tests", "spec_corpus");
  const arenaDirs = ["E0202", "E0322", "E0323", "E0324", "E0325", "E0327", "E0328", "E0329", "E0331", "W0306", "W0307"];
  let checkedFiles = 0;
  let totalMatchedBorrowGets = 0;
  for (const dir of arenaDirs) {
    const full = join(corpusRoot, dir);
    for (const ent of readdirSync(full)) {
      const p = join(full, ent);
      if (!statSync(p).isFile() || !ent.endsWith(".jn")) continue;
      const src = readFileSync(p, "utf8");
      const parsed = parseSource(src, p);
      if (parsed.parseErrors.length > 0) continue;
      const genSpans = new Set<string>();
      generateJs(parsed.inputs, null, { onArenaBorrowGet: (sp) => genSpans.add(spanKey(sp)) });
      // 同时跑独立 decl_check + Core AST 扫描 classifyArenaGetRole 核对两路一致
      const core = coreOf(parsed.inputs[0]!.ast);
      checkDeclRules(core, []);
      const clsSpans = new Set<string>();
      const resTy = (e: CoreExpr): CoreTypeExpr | null => e.ty ?? null;
      const visitBlock = (b: CoreBlock | null | undefined): void => {
        if (!b) return;
        for (const st of b.stmts) visitStmt(st);
        visitExpr(b.tail);
      };
      const visitExprOrBlock = (x: CoreExpr | CoreBlock | null | undefined): void => {
        if (!x) return;
        if (x.kind === "Block") visitBlock(x);
        else visitExpr(x);
      };
      const visitExpr = (e: CoreExpr | null | undefined): void => {
        if (!e) return;
        const otherCls = classifyArenaGetRole({ kind: "Other" }, e, resTy, expandSurfaceTypeAlias);
        if (otherCls && otherCls.call.method === "get" && otherCls.role !== "copy_slot") {
          clsSpans.add(spanKey(otherCls.call.callExpr.span));
        }
        switch (e.kind) {
          case "CallExpr": {
            if (e.callee.kind === "FieldExpr") {
              const cls = classifyArenaGetRole({ kind: "MethodRecv" }, e.callee.target, resTy, expandSurfaceTypeAlias);
              if (cls && cls.call.method === "get" && cls.role !== "copy_slot") clsSpans.add(spanKey(cls.call.callExpr.span));
            }
            visitExpr(e.callee);
            for (const a of e.args) {
              const cls = classifyArenaGetRole({ kind: "CallArg", mode: a.mode }, a.value, resTy, expandSurfaceTypeAlias);
              if (cls && cls.call.method === "get" && cls.role !== "copy_slot") clsSpans.add(spanKey(cls.call.callExpr.span));
              visitExpr(a.value);
            }
            return;
          }
          case "FieldExpr": visitExpr(e.target); return;
          case "IndexExpr": visitExpr(e.target); visitExpr(e.index); return;
          case "UnaryExpr": visitExpr(e.operand); return;
          case "PropagateExpr":
          case "OwnExpr": visitExpr(e.inner); return;
          case "BinaryExpr": visitExpr(e.left); visitExpr(e.right); return;
          case "IfExpr":
            visitExpr(e.cond); visitBlock(e.then); visitExprOrBlock(e.elseBranch); return;
          case "MatchExpr":
            visitExpr(e.scrutinee);
            for (const arm of e.arms) { visitExpr(arm.guard); visitExprOrBlock(arm.body); }
            return;
          case "ClosureExpr":
            for (const c of e.captures) visitExpr(c.init);
            visitExprOrBlock(e.body);
            return;
          case "CatchExpr": visitExpr(e.inner); visitExprOrBlock(e.body); return;
          case "IsTestExpr": visitExpr(e.target); return;
          case "ConstructExpr":
            if (e.init.kind === "FieldInits") for (const f of e.init.items) visitExpr(f.value);
            else if (e.init.kind === "PosInits") for (const it of e.init.items) visitExpr(it);
            else if (e.init.kind === "FillInit") visitExpr(e.init.value);
            return;
          case "ArrayLitExpr":
          case "TupleExpr":
            for (const it of e.items) visitExpr(it);
            return;
          case "NewExpr": visitExpr(e.operand); return;
          default: return;
        }
      };
      const visitStmt = (st: CoreStmt): void => {
        switch (st.kind) {
          case "ValStmt": {
            const cls = classifyArenaGetRole({ kind: "ValStmt", stmt: st }, st.value, resTy, expandSurfaceTypeAlias);
            if (cls && cls.call.method === "get" && cls.role !== "copy_slot") clsSpans.add(spanKey(cls.call.callExpr.span));
            visitExpr(st.value);
            return;
          }
          case "VarStmt": {
            const cls = classifyArenaGetRole({ kind: "VarStmt", stmt: st }, st.value, resTy, expandSurfaceTypeAlias);
            if (cls && cls.call.method === "get" && cls.role !== "copy_slot") clsSpans.add(spanKey(cls.call.callExpr.span));
            visitExpr(st.value);
            return;
          }
          case "ExprStmt": visitExpr(st.expr); return;
          case "AssignStmt": visitExpr(st.value); return;
          case "ReturnStmt": visitExpr(st.value); return;
          case "WhileStmt": visitExpr(st.cond); visitBlock(st.body); return;
          case "ForStmt": visitExpr(st.iter); visitBlock(st.body); return;
          case "GuardStmt": visitExpr(st.cond); visitBlock(st.elseBlock); return;
          case "AnnotatedStmt": visitStmt(st.stmt); return;
          default: return;
        }
      };
      for (const it of core.items) {
        if (it.kind === "FnDecl" && it.body) visitBlock(it.body);
        if (it.kind === "ImplDecl") for (const m of it.members) if (m.kind === "FnDecl" && m.body) visitBlock(m.body);
        if (it.kind === "BlueprintTestBlock") visitBlock(it.body);
      }
      assert.deepEqual([...genSpans].sort(), [...clsSpans].sort(), `R3 一致性失配：${p}`);
      checkedFiles++;
      totalMatchedBorrowGets += genSpans.size;
    }
  }
  assert.ok(checkedFiles >= 10, `应至少核对 10 个 Arena 正例文件，实际：${checkedFiles}`);
  assert.ok(totalMatchedBorrowGets >= 5, `应至少命中 5 处 Arena 借用位 get()，实际：${totalMatchedBorrowGets}`);
});

import { ArenaEmitter, arenaSiteKey, type ArenaAccessRequest, type ArenaElidePolicy } from "../../src/backend/js/arena_emit.ts";
import { createArenaElidePolicy } from "../../src/backend/js/arena_elide.ts";

test("Arena 补充 #4：elideBorrow=true 覆盖全部 6 原语冲突仍拒，dropArenaGuard(elidedBorrow=true) 不动侧表与 KR 且零泄漏", () => {
  const rt = new Runtime();
  rt.enter();
  const a = rt.arenaNew(rt.int(256n, "isize"), S);
  const aCell = rt.decl("a", a, true, S);
  const aLoc = rt.loc(aCell, [], S);
  const p = rt.arenaAllocObj(aLoc, "Node", mkNodeVal(rt, 10n), S);
  const s = rt.call(aLoc, "alloc_slice_fill", [rt.int(4n, "isize"), rt.int(5n, "i64")], S) as ArenaPtrV;
  const sAt1 = rt.call(s, "at", [rt.int(1n, "isize")], S) as ArenaPtrV;

  // 1) 持有对象写借用（p 与 s.at(1)）时，6 种原语在 elideBorrow=true 下均必须继续拒冲突
  const gMutObj = arenaOkVal(rt.arenaAccess("borrow_mut_obj", "default_err", p, {}, S)) as ArenaGuardV;
  const gMutElem = arenaOkVal(rt.arenaAccess("borrow_mut_obj", "default_err", sAt1, {}, S)) as ArenaGuardV;
  assert.equal(atabOf(rt).getEntryForTest(a.idx)?.borrow, 2);

  // read_copy（对象）
  assert.equal(arenaErrVariant(rt.arenaAccess("read_copy", "default_err", p, { elideBorrow: true }, S)), "Borrowed");
  expectFault("RUNTIME_BORROW_VIOLATION", () =>
    rt.arenaAccess("read_copy", "safe_direct", p, { elideBorrow: true, safeSite: "t:1:1" }, S),
  );
  // borrow_read_obj
  assert.equal(arenaErrVariant(rt.arenaAccess("borrow_read_obj", "default_err", p, { elideBorrow: true }, S)), "Borrowed");
  expectFault("RUNTIME_BORROW_VIOLATION", () =>
    rt.arenaAccess("borrow_read_obj", "safe_direct", p, { elideBorrow: true, safeSite: "t:1:2" }, S),
  );
  // borrow_mut_obj
  assert.equal(arenaErrVariant(rt.arenaAccess("borrow_mut_obj", "default_err", p, { elideBorrow: true }, S)), "Borrowed");
  expectFault("RUNTIME_BORROW_VIOLATION", () =>
    rt.arenaAccess("borrow_mut_obj", "safe_direct", p, { elideBorrow: true, safeSite: "t:1:3" }, S),
  );
  // write_single（对象）
  assert.equal(
    arenaErrVariant(rt.arenaAccess("write_single", "default_err", p, { elideBorrow: true, rhs: mkNodeVal(rt, 99n) }, S)),
    "Borrowed",
  );
  expectFault("RUNTIME_BORROW_VIOLATION", () =>
    rt.arenaAccess("write_single", "safe_direct", p, { elideBorrow: true, rhs: mkNodeVal(rt, 99n), safeSite: "t:1:4" }, S),
  );
  // borrow_read_slice
  assert.equal(arenaErrVariant(rt.arenaAccess("borrow_read_slice", "default_err", s, { elideBorrow: true }, S)), "Borrowed");
  expectFault("RUNTIME_BORROW_VIOLATION", () =>
    rt.arenaAccess("borrow_read_slice", "safe_direct", s, { elideBorrow: true, safeSite: "t:1:5" }, S),
  );
  // borrow_mut_slice
  assert.equal(arenaErrVariant(rt.arenaAccess("borrow_mut_slice", "default_err", s, { elideBorrow: true }, S)), "Borrowed");
  expectFault("RUNTIME_BORROW_VIOLATION", () =>
    rt.arenaAccess("borrow_mut_slice", "safe_direct", s, { elideBorrow: true, safeSite: "t:1:6" }, S),
  );

  // 2) 释放上述两个真实守卫，验证无冲突时 elideBorrow=true 产出的守卫不入侧表、不增 KR，析构不动侧表与 KR 且零泄漏
  rt.dropValue(gMutObj, S);
  rt.dropValue(gMutElem, S);
  assert.equal(atabOf(rt).getEntryForTest(a.idx)?.borrow, 0);
  assert.equal(a.head.activeReads.length, 0);
  assert.equal(a.head.activeMuts.length, 0);
  assert.equal(a.head.activeSliceReads.length, 0);

  // 同时挂一个无关真实只读借用（验证 elidedBorrow=true 析构不误减其 KR 或误摘其侧表条目）
  const pOther = rt.arenaAllocObj(aLoc, "Node", mkNodeVal(rt, 20n), S);
  const gReal = arenaOkVal(rt.arenaAccess("borrow_read_obj", "default_err", pOther, {}, S)) as ArenaGuardV;
  assert.equal(atabOf(rt).getEntryForTest(a.idx)?.borrow, 1);
  assert.equal(a.head.activeReads.length, 1);

  for (const [op, ptr] of [
    ["borrow_read_obj", p],
    ["borrow_mut_obj", p],
    ["borrow_read_slice", s],
    ["borrow_mut_slice", s],
  ] as const) {
    const gElided = arenaOkVal(rt.arenaAccess(op, "default_err", ptr, { elideBorrow: true }, S)) as ArenaGuardV;
    assert.equal(gElided.elidedBorrow, true, `${op} 消除态守卫应标 elidedBorrow=true`);
    assert.equal(atabOf(rt).getEntryForTest(a.idx)?.borrow, 1, `${op} 消除态不应增加 KR`);
    assert.equal(a.head.activeReads.length, 1);
    assert.equal(a.head.activeMuts.length, 0);
    assert.equal(a.head.activeSliceReads.length, 0);
    rt.dropValue(gElided, S);
    assert.equal(atabOf(rt).getEntryForTest(a.idx)?.borrow, 1, `${op} 消除态析构不应减少 KR`);
    assert.equal(a.head.activeReads.length, 1, `${op} 消除态析构不应摘除真实侧表条目`);
  }

  rt.dropValue(gReal, S);
  assert.equal(atabOf(rt).getEntryForTest(a.idx)?.borrow, 0);
  rt.exit(S);
  assert.deepEqual(rt.leaks(), []);
});

test("Arena 补充 #2：站点键碰撞在 prepare 与 emitAccess 两处均失败关闭并计入 siteCollisions", () => {
  // 1) prepare 阶段碰撞：手工构造同一 (span, op) 映射到两个 AST 节点且决策不同（第一次 elideDomain=false，第二次 true）
  const src = `
struct Node { kind: i64 }
@safe("碰撞测试")
fn f(p: arena Node) -> i64 {
  val x: i64 = p.kind
  val y: i64 = p.kind
  return x + y
}
`;
  const parsed = parseSource(src, "collide.jn");
  assert.deepEqual(parsed.parseErrors, []);
  const core = coreOf(parsed.inputs[0]!.ast);
  checkDeclRules(core, []);
  const fnDecl = core.items.find((it) => it.kind === "FnDecl" && it.name === "f");
  assert.ok(fnDecl !== undefined && fnDecl.kind === "FnDecl" && fnDecl.body !== null);
  // 把第二句 `p.kind` 的 span 改成与第一句完全相同，构造合成碰撞
  const st0 = fnDecl.body.stmts[0]!;
  const st1 = fnDecl.body.stmts[1]!;
  assert.ok(st0.kind === "ValStmt" && st1.kind === "ValStmt");
  (st1.value as { span: typeof st0.value.span }).span = { ...st0.value.span };

  const policy = createArenaElidePolicy();
  policy.prepare([core], expandSurfaceTypeAlias);
  assert.ok(policy.siteCollisions >= 1, `prepare 阶段碰撞应计数 >= 1，实际 ${policy.siteCollisions}`);
  const probeReq: ArenaAccessRequest = {
    op: "read_field",
    track: "safe_direct",
    ptrCode: "p",
    fieldPath: ["kind"],
    span: st0.value.span,
    astNode: st1.value,
  };
  assert.equal(policy.elideDomainCheck(probeReq), false, "prepare 碰撞站点必须退回 elideDomainCheck=false");
  assert.equal(policy.elideBorrowEntry(probeReq), false, "prepare 碰撞站点必须退回 elideBorrowEntry=false");

  // 2) emitAccess 阶段碰撞：即使策略返回 true，同一 (span, op) 对不同 astNode 发射二次时强制不消除并计数
  const alwaysTrue: ArenaElidePolicy = {
    elideDomainCheck: () => true,
    elideBorrowEntry: () => true,
  };
  const emitter = new ArenaEmitter(alwaysTrue);
  const fakeSpan = { file: "emit_col.jn", startLine: 10, startCol: 5, endLine: 10, endCol: 12 };
  const nodeA = st0.value;
  const nodeB = st1.value;
  const keyA = arenaSiteKey(fakeSpan, "borrow_read_obj");
  assert.equal(keyA, "emit_col.jn:10:5:10:12#borrow_read_obj");

  const code1 = emitter.emitAccess(
    {
      op: "borrow_read_obj",
      track: "default_err",
      ptrCode: "p",
      span: fakeSpan,
      astNode: nodeA,
    },
    '"emit_col.jn:10:5"',
  );
  assert.ok(code1.includes("elideCheck: true") && code1.includes("elideBorrow: true"), `首次发射应允许消除：${code1}`);
  assert.equal(emitter.stats.siteCollisions, 0);

  const code2 = emitter.emitAccess(
    {
      op: "borrow_read_obj",
      track: "default_err",
      ptrCode: "p",
      span: fakeSpan,
      astNode: nodeB,
    },
    '"emit_col.jn:10:5"',
  );
  assert.ok(!code2.includes("elideCheck: true") && !code2.includes("elideBorrow: true"), `碰撞发射必须强制退回不消除：${code2}`);
  assert.equal(emitter.stats.siteCollisions, 1, "emitAccess 碰撞应计入 stats.siteCollisions");
});

test("Arena 补充 #1 & #3：用户 drop 钩子阻断消除 + 局部借用绑定逃逸禁消单元测试", () => {
  const checkElideCounts = (src: string, file: string) => {
    const p = parseSource(src, file);
    assert.deepEqual(p.parseErrors, [], p.parseErrors.join("; "));
    const res = generateJs(p.inputs, null, { elideArenaChecks: true });
    return res.arenaStats;
  };

  // 补充 #1：带用户 fn drop 的类型在借用区间内（同块 LIFO / 内层块 / 显式 drop / 临时值）均阻断第 ② 类消除
  const hookStats = checkElideCounts(
    `
struct Leaf { kind: i64, opt: i64? }
struct HookWriter { target: arena(mut) Leaf, flag: i64 }
impl HookWriter {
  fn drop(own self) -> void {
    @safe("钩子写")
    self.target.opt = null
  }
}
fn c1(p: arena(mut) Leaf, q: arena(mut) Leaf) -> i64 ! ArenaError {
  val g = p.get_mut()?
  val _hw = HookWriter { target: q, flag: 1 }
  return g.kind
}
fn c2(p: arena(mut) Leaf, q: arena(mut) Leaf) -> i64 ! ArenaError {
  val g = p.get_mut()?
  val fl: i64 = HookWriter { target: q, flag: 2 }.flag
  return g.kind + fl
}
`,
    "hook_unit.jn",
  );
  assert.equal(hookStats.elidedBorrowEntries, 0, `带用户 drop 钩子的区间不得消除第 ② 类：${JSON.stringify(hookStats)}`);

  // 补充 #3：局部借用绑定仅读写字段时允许第 ② 类消除；传参/复制/捕获/drop 时禁消
  const pureStats = checkElideCounts(
    `
struct Leaf { kind: i64 }
fn ok_use(p: arena(mut) Leaf) -> i64 ! ArenaError {
  val g = p.get_mut()?
  g.kind = g.kind + 1
  return g.kind
}
`,
    "pure_use.jn",
  );
  assert.equal(pureStats.elidedBorrowEntries, 1, `仅读写自身字段应消除 1 处第 ② 类：${JSON.stringify(pureStats)}`);

  const escapeStats = checkElideCounts(
    `
struct Leaf { kind: i64 }
fn take(x: Leaf) -> i64 { return x.kind }
fn esc1(p: arena(mut) Leaf) -> i64 ! ArenaError {
  val r = p.get()?
  return take(r)
}
fn esc2(p: arena(mut) Leaf) -> i64 ! ArenaError {
  val r = p.get()?
  val c: Leaf = r
  return c.kind
}
fn esc3(p: arena(mut) Leaf) -> i64 ! ArenaError {
  val r = p.get()?
  val k: i64 = r.kind
  drop r
  return k
}
`,
    "esc_use.jn",
  );
  assert.equal(escapeStats.elidedBorrowEntries, 0, `逃逸或非白名单使用局部借用绑定不得消除第 ② 类：${JSON.stringify(escapeStats)}`);
});

test("G-37 返工 R1 守卫：BUILTIN_PRECONDITIONS 全部键均经统一入口在运行期生效（新增键不接即红，含 own 实参防泄漏）", () => {
  type Probe = {
    readonly fault: "BAD_LENGTH" | "INDEX_OUT_OF_BOUNDS" | "CONTRACT_VIOLATION";
    readonly run: (rt: Runtime) => void;
  };
  const PROBES: Record<string, Probe> = {
    "Vec.with_capacity": {
      fault: "BAD_LENGTH",
      run: (rt) => { rt.callStatic("Vec", "with_capacity", [rt.int(-1n, "isize")], S); },
    },
    "Vec.reserve": {
      fault: "BAD_LENGTH",
      run: (rt) => {
        const v = rt.loc(rt.decl("v", rt.vec("i64", S), true, S), [], S);
        rt.call(v, "reserve", [rt.int(-1n, "isize")], S);
      },
    },
    "Vec.truncate": {
      fault: "BAD_LENGTH",
      run: (rt) => {
        const v = rt.loc(rt.decl("v", rt.vec("i64", S), true, S), [], S);
        rt.call(v, "truncate", [rt.int(-1n, "isize")], S);
      },
    },
    "Vec.insert": {
      fault: "INDEX_OUT_OF_BOUNDS",
      run: (rt) => {
        const v = rt.loc(rt.decl("v", rt.vec("String", S), true, S), [], S);
        const s = rt.string("leak_check", S);
        rt.call(v, "insert", [rt.int(1n, "isize"), s], S);
      },
    },
    "Vec.remove": {
      fault: "INDEX_OUT_OF_BOUNDS",
      run: (rt) => {
        const v = rt.loc(rt.decl("v", rt.vec("i64", S), true, S), [], S);
        rt.call(v, "remove", [rt.int(0n, "isize")], S);
      },
    },
    "Vec.swap": {
      fault: "INDEX_OUT_OF_BOUNDS",
      run: (rt) => {
        const v = rt.loc(rt.decl("v", rt.vec("i64", S), true, S), [], S);
        rt.call(v, "push", [rt.int(1n, "i64")], S);
        rt.call(v, "swap", [rt.int(0n, "isize"), rt.int(1n, "isize")], S);
      },
    },
    "Slice.slice": {
      fault: "BAD_LENGTH",
      run: (rt) => {
        const v = rt.loc(rt.decl("v", rt.vec("i64", S), true, S), [], S);
        const sl = rt.call(v, "as_slice", [], S);
        rt.call(sl, "slice", [rt.int(0n, "isize"), rt.int(-1n, "isize")], S);
      },
    },
    "MutSlice.slice": {
      fault: "BAD_LENGTH",
      run: (rt) => {
        const v = rt.loc(rt.decl("v", rt.vec("i64", S), true, S), [], S);
        const sl = rt.call(v, "as_mut_slice", [], S);
        rt.call(sl, "slice", [rt.int(0n, "isize"), rt.int(-1n, "isize")], S);
      },
    },
    "MutSlice.slice_mut": {
      fault: "BAD_LENGTH",
      run: (rt) => {
        const v = rt.loc(rt.decl("v", rt.vec("i64", S), true, S), [], S);
        const sl = rt.call(v, "as_mut_slice", [], S);
        rt.call(sl, "slice_mut", [rt.int(0n, "isize"), rt.int(-1n, "isize")], S);
      },
    },
    "MutSlice.split_at_mut": {
      fault: "INDEX_OUT_OF_BOUNDS",
      run: (rt) => {
        const v = rt.loc(rt.decl("v", rt.vec("i64", S), true, S), [], S);
        rt.call(v, "push", [rt.int(1n, "i64")], S);
        const sl = rt.call(v, "as_mut_slice", [], S);
        rt.call(sl, "split_at_mut", [rt.int(2n, "isize")], S);
      },
    },
    "MutSlice.swap": {
      fault: "INDEX_OUT_OF_BOUNDS",
      run: (rt) => {
        const v = rt.loc(rt.decl("v", rt.vec("i64", S), true, S), [], S);
        rt.call(v, "push", [rt.int(1n, "i64")], S);
        const sl = rt.loc(rt.decl("sl", rt.call(v, "as_mut_slice", [], S), true, S), [], S);
        rt.call(sl, "swap", [rt.int(0n, "isize"), rt.int(2n, "isize")], S);
      },
    },
    "Array.swap": {
      fault: "INDEX_OUT_OF_BOUNDS",
      run: (rt) => {
        const a = rt.loc(rt.decl("a", rt.rec("[]", { "0": rt.int(1n, "i64"), "1": rt.int(2n, "i64") }, S), true, S), [], S);
        rt.call(a, "swap", [rt.int(0n, "isize"), rt.int(2n, "isize")], S);
      },
    },
    "SlotBuf.new": {
      fault: "BAD_LENGTH",
      run: (rt) => { rt.callStatic("SlotBuf", "new", [rt.int(-1n, "isize")], S); },
    },
    "SlotBuf.set": {
      fault: "INDEX_OUT_OF_BOUNDS",
      run: (rt) => {
        const sb = rt.loc(rt.decl("sb", rt.callStatic("SlotBuf", "new", [rt.int(2n, "isize")], S), true, S), [], S);
        const s = rt.string("leak_check_slot_set", S);
        rt.call(sb, "set", [rt.int(2n, "isize"), s], S);
      },
    },
    "SlotBuf.swap_slots": {
      fault: "INDEX_OUT_OF_BOUNDS",
      run: (rt) => {
        const sb = rt.loc(rt.decl("sb", rt.callStatic("SlotBuf", "new", [rt.int(2n, "isize")], S), true, S), [], S);
        rt.call(sb, "swap_slots", [rt.int(0n, "isize"), rt.int(2n, "isize")], S);
      },
    },
    "InlineBuf.insert": {
      fault: "INDEX_OUT_OF_BOUNDS",
      run: (rt) => {
        const b = rt.loc(rt.decl("b", rt.inlineBuf("i64", 4, S), true, S), [], S);
        rt.call(b, "insert", [rt.int(1n, "isize"), rt.int(7n, "i64")], S);
      },
    },
    "InlineBuf.try_insert": {
      fault: "INDEX_OUT_OF_BOUNDS",
      run: (rt) => {
        const b = rt.loc(rt.decl("b", rt.inlineBuf("i64", 4, S), true, S), [], S);
        rt.call(b, "try_insert", [rt.int(-1n, "isize"), rt.int(7n, "i64")], S);
      },
    },
    "InlineBuf.remove": {
      fault: "INDEX_OUT_OF_BOUNDS",
      run: (rt) => {
        const b = rt.loc(rt.decl("b", rt.inlineBuf("i64", 4, S), true, S), [], S);
        rt.call(b, "remove", [rt.int(0n, "isize")], S);
      },
    },
    "InlineBuf.swap": {
      fault: "INDEX_OUT_OF_BOUNDS",
      run: (rt) => {
        const b = rt.loc(rt.decl("b", rt.inlineBuf("i64", 4, S), true, S), [], S);
        rt.call(b, "push", [rt.int(1n, "i64")], S);
        rt.call(b, "swap", [rt.int(0n, "isize"), rt.int(1n, "isize")], S);
      },
    },
    "InlineBuf.truncate": {
      fault: "BAD_LENGTH",
      run: (rt) => {
        const b = rt.loc(rt.decl("b", rt.inlineBuf("i64", 4, S), true, S), [], S);
        rt.call(b, "truncate", [rt.int(-1n, "isize")], S);
      },
    },
    "BumpArena.new": {
      fault: "BAD_LENGTH",
      run: (rt) => { rt.callStatic("BumpArena", "new", [rt.int(-1n, "isize")], S); },
    },
    "BumpArena.alloc_slice_fill": {
      fault: "BAD_LENGTH",
      run: (rt) => {
        const a = rt.loc(rt.decl("a", rt.arenaNew(rt.int(64n, "isize"), S), true, S), [], S);
        rt.call(a, "alloc_slice_fill", [rt.int(-1n, "isize"), rt.int(0n, "i64")], S);
      },
    },
    "ArenaSlice.at": {
      fault: "INDEX_OUT_OF_BOUNDS",
      run: (rt) => {
        const a = rt.loc(rt.decl("a", rt.arenaNew(rt.int(64n, "isize"), S), true, S), [], S);
        const v = rt.loc(rt.decl("v", rt.vec("i64", S), true, S), [], S);
        const ro = rt.call(a, "alloc_slice", [rt.call(v, "as_slice", [], S)], S);
        rt.call(ro, "at", [rt.int(0n, "isize")], S);
      },
    },
    "ArenaMutSlice.at": {
      fault: "INDEX_OUT_OF_BOUNDS",
      run: (rt) => {
        const a = rt.loc(rt.decl("a", rt.arenaNew(rt.int(64n, "isize"), S), true, S), [], S);
        const ms = rt.call(a, "empty_slice", [], S);
        rt.call(ms, "at", [rt.int(0n, "isize")], S);
      },
    },
    "f32.clamp": {
      fault: "CONTRACT_VIOLATION",
      run: (rt) => {
        rt.call(0.5, "clamp", [NaN, 1.0], S, "f32");
      },
    },
    "f64.clamp": {
      fault: "CONTRACT_VIOLATION",
      run: (rt) => {
        rt.call(0.5, "clamp", [2.0, 1.0], S);
      },
    },
    "String.byte_at": {
      fault: "INDEX_OUT_OF_BOUNDS",
      run: (rt) => {
        const s = rt.loc(rt.decl("s", rt.string("éa", S), true, S), [], S);
        rt.call(s, "byte_at", [rt.int(3n, "isize")], S);
      },
    },
    "StringBuf.byte_at": {
      fault: "INDEX_OUT_OF_BOUNDS",
      run: (rt) => {
        const sb = rt.loc(rt.decl("sb", rt.stringBufFromStr(rt.literal("éa"), S), true, S), [], S);
        rt.call(sb, "byte_at", [rt.int(3n, "isize")], S);
      },
    },
    "str.byte_at": {
      fault: "INDEX_OUT_OF_BOUNDS",
      run: (rt) => {
        const s = rt.loc(rt.decl("s", rt.string("éa", S), true, S), [], S);
        const sv = rt.asStr(s, S);
        rt.call(sv, "byte_at", [rt.int(-1n, "isize")], S);
      },
    },
    "literal.byte_at": {
      fault: "INDEX_OUT_OF_BOUNDS",
      run: (rt) => {
        const lit = rt.literal("🦀");
        rt.call(lit, "byte_at", [rt.int(4n, "isize")], S);
      },
    },
    "char.encode_utf8": {
      fault: "INDEX_OUT_OF_BOUNDS",
      run: (rt) => {
        const v = rt.loc(rt.decl("v", rt.vec("u8", S), true, S), [], S);
        rt.call(v, "push", [rt.int(0n, "u8")], S);
        rt.call(v, "push", [rt.int(0n, "u8")], S);
        const dst = rt.call(v, "as_slice", [], S);
        rt.call(rt.char("🦀"), "encode_utf8", [dst], S);
      },
    },
  };

  const actualKeys = Object.keys(BUILTIN_PRECONDITIONS).sort();
  const probeKeys = Object.keys(PROBES).sort();
  assert.deepEqual(actualKeys, probeKeys, `BUILTIN_PRECONDITIONS 与守卫探针键清单不一致（新增 requires 键须入守卫并验证生效）`);

  for (const key of actualKeys) {
    const p = PROBES[key]!;
    const rt = new Runtime();
    rt.enter();
    expectFault(p.fault, () => p.run(rt));
    rt.exit(S);
    assert.deepEqual(rt.leaks(), [], `${key} 前置条件故障退出后不应泄漏资源`);
  }

  // R3：校验 new stack 故障文案不再重复“长度”
  const rtMsg = new Runtime();
  rtMsg.enter();
  try {
    rtMsg.allocStack(rtMsg.int(BigInt(1 << 23), "i64"), 0n, S);
    assert.fail("应抛 BAD_LENGTH");
  } catch (e) {
    assert.ok(e instanceof Fault && e.fault === "BAD_LENGTH");
    assert.ok(!e.message.includes("长度 长度"), `故障文案不应重复“长度”：${e.message}`);
  }
  rtMsg.exit(S);
});

test("D283 守卫：next/10 宿主列映射与 jrt builtinHostOf 全量 1:1 对齐，且未登记宿主与缺失 selfLen 均失败关闭", () => {
  // 1. 静态核对：BUILTIN_PRECONDITIONS 每个键的宿主名都必须落在规范宿主闭集内
  for (const key of Object.keys(BUILTIN_PRECONDITIONS)) {
    const dot = key.indexOf(".");
    assert.ok(dot > 0, `前置条件键格式非法：${key}`);
    const host = key.slice(0, dot);
    assert.ok(
      BUILTIN_PRECOND_HOSTS.has(host as BuiltinPrecondHost),
      `BUILTIN_PRECONDITIONS 键 ${key} 的宿主 ${host} 不在 BUILTIN_PRECOND_HOSTS 闭集中`,
    );
  }

  // 2. 逐个核对全部 13 类宿主（含 D283 原先失配的 5 类：[N]T、arena T、arena(mut) T、arena str、literal）
  const rt = new Runtime();
  rt.enter();
  const vLoc = rt.loc(rt.decl("v", rt.vec("i64", S), true, S), [], S);
  rt.call(vLoc, "push", [rt.int(10n, "i64")], S);
  const sl = rt.call(vLoc, "as_slice", [], S);
  const mutSl = rt.call(vLoc, "as_mut_slice", [], S);
  const arr = rt.arr([rt.int(1n, "i64"), rt.int(2n, "i64")]);
  const sbLoc = rt.loc(rt.decl("sb", rt.callStatic("SlotBuf", "new", [rt.int(2n, "isize")], S), true, S), [], S);
  const ibLoc = rt.loc(rt.decl("ib", rt.inlineBuf("i64", 4, S), true, S), [], S);
  const aLoc = rt.loc(rt.decl("a", rt.arenaNew(rt.int(128n, "isize"), S), true, S), [], S);
  const roSlice = rt.call(aLoc, "alloc_slice", [sl], S);
  const mutSlice = rt.call(aLoc, "alloc_slice_fill", [rt.int(1n, "isize"), rt.int(7n, "i64")], S);
  const arenaRef = rt.arenaAt(roSlice, rt.int(0n, "isize"), S);
  const arenaMutRef = rt.arenaAt(mutSlice, rt.int(0n, "isize"), S);
  const arenaStr = rt.call(aLoc, "alloc_str", [rt.literal("hi")], S);
  const sLoc = rt.loc(rt.decl("s", rt.string("hi", S), true, S), [], S);
  const sbufLoc = rt.loc(rt.decl("sbuf", rt.stringBufFromStr(rt.literal("hi"), S), true, S), [], S);
  const strView = rt.asStr(sLoc, S);
  const lit = rt.literal("hi");

  const samples: Record<string, { readonly val: unknown; readonly hint?: string }> = {
    "Vec<T>": { val: rt.val(vLoc, S) },
    "SlotBuf<T>": { val: rt.val(sbLoc, S) },
    "InlineBuf<T, N>": { val: rt.val(ibLoc, S) },
    "[]T": { val: sl },
    "mut []T": { val: mutSl },
    "[N]T": { val: arr },
    "BumpArena": { val: rt.val(aLoc, S) },
    "arena T": { val: arenaRef },
    "arena(mut) T": { val: arenaMutRef },
    "arena str": { val: arenaStr },
    "arena []T": { val: roSlice },
    "arena(mut) []T": { val: mutSlice },
    "String": { val: rt.val(sLoc, S) },
    "StringBuf": { val: rt.val(sbufLoc, S) },
    "str": { val: strView },
    "literal": { val: lit },
    "f32": { val: 1.5, hint: "f32" },
    "f64": { val: 1.5 },
    "char": { val: rt.char("a") },
  };

  assert.deepEqual(
    Object.keys(samples).sort(),
    Object.keys(NEXT10_HOST_TO_PRECOND_HOST).sort(),
    "样例宿主清单须与 NEXT10_HOST_TO_PRECOND_HOST 完全一致",
  );

  const observedHosts = new Set<string>();
  for (const [rawHost, sample] of Object.entries(samples)) {
    const mapped = lookupBuiltinPrecondHost(`\`${rawHost}\``);
    assert.ok(mapped !== undefined, `NEXT10_HOST_TO_PRECOND_HOST 缺少 ${rawHost}`);
    const runtimeHost = builtinHostOf(sample.val as Parameters<typeof builtinHostOf>[0], sample.hint);
    assert.equal(runtimeHost, mapped, `宿主 ${rawHost}：映射得 ${mapped}，但 builtinHostOf(样例值) 得 ${runtimeHost}`);
    observedHosts.add(runtimeHost);
  }
  assert.deepEqual(
    [...observedHosts].sort(),
    [...BUILTIN_PRECOND_HOSTS].sort(),
    "builtinHostOf 实测宿主集合须与 BUILTIN_PRECOND_HOSTS 闭集 1:1 一致",
  );

  // 3. 失败关闭（生成器侧）：带 requires 但宿主不在映射表里时直接报错
  assert.equal(lookupBuiltinPrecondHost("`i64`"), undefined);
  assert.throws(
    () =>
      builtinPreconditionEntries({
        types: [],
        errors: [],
        consts: [],
        constRows: [],
        methods: [],
        methodRows: [
          {
            rawHost: "`i64`",
            rawMethods: ["fake_op"],
            status: "`现行`",
            stageText: "阶段 1",
            stage: 1,
            jniFile: "scalars.jni",
            rawTypeParams: "—",
            rawParams: "`(self, n: isize)`",
            rawRet: "`i64`",
            retView: null,
            rawKind: "method",
            rawContracts: "`requires n >= 0`",
            contracts: ["requires n >= 0"],
            specRef: "test",
          },
        ],
        violations: [],
      }),
    /不在 NEXT10_HOST_TO_PRECOND_HOST 映射中/,
  );

  // 4. 失败关闭（运行期侧）：依赖 self.len() 的前置条件若求不出 selfLen（如待 D170 按字节对齐的 String/str/literal），
  // 报内部 Error 而非按码点/0 静默检查，且仍释放 own 实参不泄漏
  for (const [host, method, args] of [
    ["Vec", "remove", [rt.int(0n, "isize")]],
    ["Vec", "reserve", [rt.int(1n, "isize")]],
    ["Slice", "slice", [rt.int(0n, "isize"), rt.int(0n, "isize")]],
  ] as const) {
    assert.throws(
      () => checkBuiltinPreconditions(host, method, args, null, (v, site) => rt.val(v, site), S),
      (e: unknown) => e instanceof Error && !(e instanceof Fault) && e.message.includes("尚未提供对齐的运行期长度"),
      `${host}.${method} 在 selfLen === null 时应抛内部错误失败关闭`,
    );
  }
  const ownStr = rt.string("must_drop_on_internal_err", S);
  assert.throws(
    () =>
      checkBuiltinPreconditions(
        "Vec",
        "insert",
        [rt.int(0n, "isize"), ownStr],
        null,
        (v, site) => rt.val(v, site),
        S,
        (arg, site) => rt.dropValue(arg, site),
      ),
    (e: unknown) => e instanceof Error && !(e instanceof Fault) && e.message.includes("尚未提供对齐的运行期长度"),
  );

  rt.exit(S);
  assert.deepEqual(rt.leaks(), [], "D283 守卫测试退出后不应泄漏资源");
});

test("P-29 jrt：Pat tuple / record 匹配、失败关闭与 consumeMatchHost（置 moved + 析构未移出字段 + 零泄漏零双析构）", () => {
  const rt = new Runtime();
  rt.enter();
  const v1 = rt.vec("i64", S);
  rt.push(v1, rt.int(1n, "i64"), S);
  const v2 = rt.vec("i64", S);
  rt.push(v2, rt.int(2n, "i64"), S);
  const tup = rt.rec("tuple", { "0": v1, "1": v2 }, S);
  const cTup = rt.decl("t", tup, true, S);
  const locTup = rt.loc(cTup, [], S);

  // 元数不符返回 null（失败关闭）
  assert.equal(
    rt.match(locTup, { k: "tuple", ps: [{ k: "_" }, { k: "_" }, { k: "_" }] }, S),
    null,
  );
  // 正常元组匹配并按 own 移出第 0 分量、第 1 分量丢弃
  const m = rt.match(
    locTup,
    { k: "tuple", ps: [{ k: "bind", name: "a", own: true }, { k: "_" }] },
    S,
  );
  assert.notEqual(m, null);
  assert.equal(m!.length, 1);
  rt.bindPayload("a", m![0]!.place, true, S);
  // consumeMatchHost 应析构未移出的 v2 并将 cTup 置 moved（不双析构已移出的 v1）
  rt.consumeMatchHost(locTup, S);
  assert.equal(cTup.state, "moved");
  expectViolation("STALE_REF", () => rt.val(locTup, S));
  expectViolation("READ_MOVED", () => rt.val(rt.loc(cTup, [], S), S));

  // record 模式匹配结构体
  const rv1 = rt.vec("i64", S);
  rt.push(rv1, rt.int(3n, "i64"), S);
  const rv2 = rt.vec("i64", S);
  rt.push(rv2, rt.int(4n, "i64"), S);
  const rec = rt.rec("Hold", { a: rv1, b: rv2 }, S);
  const cRec = rt.decl("h", rec, true, S);
  const locRec = rt.loc(cRec, [], S);
  assert.equal(
    rt.match(locRec, { k: "record", t: "Other", fields: [{ name: "a", p: { k: "_" } }] }, S),
    null,
  );
  const mr = rt.match(
    locRec,
    { k: "record", t: "Hold", fields: [{ name: "a", p: { k: "bind", name: "x", own: true } }] },
    S,
  );
  assert.notEqual(mr, null);
  assert.equal(mr!.length, 1);
  rt.bindPayload("x", mr![0]!.place, true, S);
  rt.consumeMatchHost(locRec, S);
  assert.equal(cRec.state, "moved");
  expectViolation("STALE_REF", () => rt.val(locRec, S));
  expectViolation("READ_MOVED", () => rt.val(rt.loc(cRec, [], S), S));

  rt.exit(S);
  assert.deepEqual(rt.leaks(), [], "consumeMatchHost 应释放全部未移出字段且零双析构");
});

function expectTypeConfusion(fn: () => void, label: string): void {
  try {
    fn();
  } catch (e) {
    if (e instanceof TypeConfusion) return;
    throw e;
  }
  assert.fail(`应报 TypeConfusion（${label}），实际未抛`);
}

test("B2a 严格跨族哨兵：eq() 禁止 Int/number/bool/char/text/Rec/Enum/Handle/Arena 跨族强转与兜底", () => {
  const rt = new Runtime();
  rt.enter();
  const i1 = rt.int(1n, "i64");
  const i0 = rt.int(0n, "i64");
  const s1 = rt.literal("1");
  const c1 = rt.char("1");
  const rA = rt.rec("A", { x: i1 }, S);
  const rB = rt.rec("B", { x: i1 }, S);
  const eA = rt.enumv("EA", "V", [i1]);
  const eB = rt.enumv("EB", "V", [i1]);
  const h = rt.newHandle("A", rt.rec("A", { x: i1 }, S), S);
  const ar = rt.arenaNew(rt.int(64n, "isize"), S);
  const ap = rt.arenaAllocObj(ar, "A", rt.rec("A", { x: i1 }, S), S);

  // 同族正常判等
  assert.equal(rt.eq(i1, rt.int(1n, "i64"), S), true);
  assert.equal(rt.eq(1.0, 1.0, S), true);
  assert.equal(rt.eq(true, true, S), true);
  assert.equal(rt.eq(c1, rt.char("1"), S), true);
  assert.equal(rt.eq(s1, rt.literal("1"), S), true);
  assert.equal(rt.eq(rA, rt.rec("A", { x: i1 }, S), S), true);
  assert.equal(rt.eq(eA, rt.enumv("EA", "V", [i1]), S), true);
  assert.equal(rt.eq(h, null, S), false);
  assert.equal(rt.eq(ap, null, S), false);
  assert.equal(rt.eq(null, i1, S), false);
  assert.equal(rt.eq(null, null, S), true);

  // 跨族 / 跨类型全部必抛 TypeConfusion（设计卡 FC-1 / FC-2 / FC-3 / FC-4）
  expectTypeConfusion(() => rt.eq(i1, true, S), "Int == bool");
  expectTypeConfusion(() => rt.eq(true, i1, S), "bool == Int");
  expectTypeConfusion(() => rt.eq(i1, 1.0, S), "Int == number");
  expectTypeConfusion(() => rt.eq(1.0, i1, S), "number == Int");
  expectTypeConfusion(() => rt.eq(i1, s1, S), "Int == str");
  expectTypeConfusion(() => rt.eq(i1, c1, S), "Int == char");
  expectTypeConfusion(() => rt.eq(i0, false, S), "0 == false");
  expectTypeConfusion(() => rt.eq(1.0, true, S), "number == bool");
  expectTypeConfusion(() => rt.eq(true, s1, S), "bool == str");
  expectTypeConfusion(() => rt.eq(c1, s1, S), "char == str");
  expectTypeConfusion(() => rt.eq(rA, rB, S), "Rec(A) == Rec(B)");
  expectTypeConfusion(() => rt.eq(eA, eB, S), "Enum(EA) == Enum(EB)");
  expectTypeConfusion(() => rt.eq(rA, eA, S), "Rec == Enum");
  expectTypeConfusion(() => rt.eq(h, i1, S), "Handle == Int");
  expectTypeConfusion(() => rt.eq(h, undefined, S), "Handle == undefined");
  expectTypeConfusion(() => rt.eq(ap, i1, S), "ArenaPtr == Int");
  expectTypeConfusion(() => rt.eq(ap, undefined, S), "ArenaPtr == undefined");
  expectTypeConfusion(() => rt.call(ap, "eq", [i1], S), "arena_ptr.eq(Int)");

  rt.dropValue(h, S);
  rt.dropValue(ar, S);
  rt.exit(S);
});

test("B2a 严格跨族哨兵：binop() / valCmp() / 内建方法 / cast 与 defaultOfType(tup)", () => {
  const rt = new Runtime();
  const i1 = rt.int(1n, "i64");
  const lit1 = rt.lit("1");

  // binop 跨族必抛 TypeConfusion（设计卡 FC-5）
  for (const op of ["+", "-", "*", "/", "%", "<", "<=", ">", ">=", "&", "|", "^", "<<", ">>"]) {
    expectTypeConfusion(() => rt.binop(op, i1, 2.5, S), `Int ${op} number`);
    expectTypeConfusion(() => rt.binop(op, 2.5, i1, S), `number ${op} Int`);
  }
  expectTypeConfusion(() => rt.binop("+", i1, true, S), "Int + bool");
  expectTypeConfusion(() => rt.binop("<", rt.char("a"), i1, S), "char < Int");

  // binopForType / coerceFloatLitForType：仅无位宽 w===null 字面量定型为浮点，已定宽 IntV 必抛（设计卡 FC-6）
  assert.equal(rt.binopForType("f64", "+", 2.5, lit1, S), 3.5);
  assert.equal(rt.binopForType("f64", "==", 1.0, lit1, S), true);
  assert.equal(rt.unopForType("f64", "-", lit1, S), -1);
  expectTypeConfusion(() => rt.binopForType("f64", "+", 2.5, i1, S), "f64 + fixed i64");
  expectTypeConfusion(() => rt.binopForType("f64", "==", 1.0, i1, S), "f64 == fixed i64");

  // valCmp 跨类型 Rec / Enum / Ordering 必抛 TypeConfusion（设计卡 FC-4）
  const rA = rt.rec("A", {}, S);
  const rB = rt.rec("B", {}, S);
  const eA = rt.enumv("EA", "X", []);
  const eB = rt.enumv("EB", "X", []);
  const ordLess = rt.enumv("Ordering", "Less", []);
  expectTypeConfusion(() => rt.valCmp(rA, rB, S), "valCmp Rec(A) vs Rec(B)");
  expectTypeConfusion(() => rt.valCmp(eA, eB, S), "valCmp Enum(EA) vs Enum(EB)");
  expectTypeConfusion(() => rt.valCmp(ordLess, eB, S), "valCmp Ordering vs Enum(EB)");
  assert.equal(rt.valCmp(ordLess, rt.enumv("Ordering", "Greater", []), S), "Less");

  // 浮点/整数内建与 from_bits / cast 严格校验（设计卡 FC-7 / FC-8 / FC-9）
  expectTypeConfusion(() => rt.call(1.5, "min", [true], S), "f64.min(bool)");
  expectTypeConfusion(() => rt.call(1.5, "max", [i1], S), "f64.max(i64)");
  expectTypeConfusion(() => rt.call(1.5, "clamp", [i1, 2.0], S), "f64.clamp(i64, f64)");
  expectTypeConfusion(() => rt.call(1.5, "total_cmp", [i1], S), "f64.total_cmp(fixed i64)");
  assert.equal((rt.call(1.5, "total_cmp", [lit1], S) as { v: string }).v, "Greater");
  expectTypeConfusion(() => rt.call(i1, "min", [1.5], S), "i64.min(f64)");
  expectTypeConfusion(() => rt.call(i1, "clamp", [i1, true], S), "i64.clamp(i64, bool)");
  expectTypeConfusion(() => rt.callStatic("f64", "from_bits", [true], S), "f64.from_bits(bool)");
  expectTypeConfusion(() => rt.cast(true, "f64", false, S), "cast(bool -> f64)");
  expectTypeConfusion(() => rt.cast(rt.literal("1"), "f64", false, S), "cast(str -> f64)");

  // defaultOfType("tup") 返回 t:"[]" 与 TupleExpr 对齐
  const dI64 = { k: "tdict" as const, name: "i64", head: "i64", id: 1n, size: 8n, align: 8n, trivialCopy: true, needsDrop: false, allowedMethods: null };
  const defTup = rt.callStatic(
    { k: "tdict", name: "(i64, i64)", head: "tup", id: 2n, size: 16n, align: 8n, trivialCopy: true, needsDrop: false, allowedMethods: null, instanceDicts: [dI64, dI64] },
    "default",
    [],
    S,
  );
  assert.equal(rt.eq(defTup, rt.arr([rt.int(0n, "i64"), rt.int(0n, "i64")]), S), true);
});

test("B2b：coerce 统一判定表、槽位族标签、元组重挂与 TypeDict.name 拼写锁定", () => {
  const rt = new Runtime();
  rt.defineType("Pt", { fields: ["x", "f", "c", "t"], hook: null, fieldTypes: { x: "i64", f: "f64", c: "char", t: "(i64, i64)" } } as Parameters<Runtime["defineType"]>[1]);
  rt.enter();
  const i8v = rt.int(5n, "i8");
  const i32v = rt.int(5n, "i32");
  const i64v = rt.int(5n, "i64");
  const u8v = rt.int(5n, "u8");
  const u64v = rt.int(5n, "u64");
  const lit7 = rt.lit("7");
  const chA = rt.char("a");
  const expectTC = (fn: () => unknown, label: string): void => {
    assert.throws(fn, TypeConfusion, `${label} 必抛 TypeConfusion`);
  };

  // 1) 整数槽：拒 JS number / bool / char / null / 非标量；同符号无损拓宽放行定宽，窄化与跨符号 TC（设计卡 FC-1）
  expectTC(() => rt.coerce(2.5, "i64", S), "number -> i64");
  expectTC(() => rt.coerce(2.5, "u8", S), "number -> u8");
  expectTC(() => rt.coerce(true, "i64", S), "bool -> i64");
  expectTC(() => rt.coerce(chA, "i64", S), "char -> i64");
  expectTC(() => rt.coerce(null, "i64", S), "null -> i64");
  expectTC(() => rt.coerce(rt.rec("Pt", {}, S), "i64", S), "rec -> i64");
  expectTC(() => rt.coerce(rt.ok(i64v), "i64", S), "res -> i64");
  expectTC(() => rt.coerce(i64v, "i32", S), "i64 -> i32 窄化");
  expectTC(() => rt.coerce(i64v, "u8", S), "i64 -> u8 跨符号");
  expectTC(() => rt.coerce(u8v, "i64", S), "u8 -> i64 跨符号");
  expectTC(() => rt.coerce(i8v, "u16", S), "i8 -> u16 跨符号");
  const wI64 = rt.coerce(i8v, "i64", S) as { w: string | null; v: bigint };
  assert.equal(wI64.w, "i64");
  assert.equal(wI64.v, 5n);
  const wU64 = rt.coerce(u8v, "u64", S) as { w: string | null; v: bigint };
  assert.equal(wU64.w, "u64");
  assert.equal(wU64.v, 5n);
  assert.equal((rt.coerce(i32v, "isize", S) as { w: string | null }).w, "isize");
  assert.equal((rt.coerce(u8v, "usize", S) as { w: string | null }).w, "usize");
  assert.equal((rt.coerce(lit7, "u8", S) as { w: string | null }).w, "u8");
  assert.throws(() => rt.coerce(rt.lit("300"), "u8", S), Fault, "w===null 越界报 INTEGER_OVERFLOW");

  // 2) 浮点槽：复用 coerceFloatLitForType，仅放行 number 与 w===null，已定宽 IntV 必 TC（设计卡 FC-2）
  assert.equal(rt.coerce(lit7, "f64", S), 7);
  assert.equal(rt.coerce(lit7, "f32", S), 7);
  assert.equal(rt.coerce(1.5, "f64", S), 1.5);
  expectTC(() => rt.coerce(i64v, "f64", S), "fixed i64 -> f64");
  expectTC(() => rt.coerce(u8v, "f32", S), "fixed u8 -> f32");
  expectTC(() => rt.coerce(true, "f64", S), "bool -> f64");
  expectTC(() => rt.coerce(chA, "f64", S), "char -> f64");

  // 3) char / bool / 可空标量 "T?"（设计卡 FC-3）
  assert.equal(rt.coerce(chA, "char", S), chA);
  expectTC(() => rt.coerce(i64v, "char", S), "i64 -> char");
  expectTC(() => rt.coerce(1.5, "char", S), "f64 -> char");
  expectTC(() => rt.coerce(true, "char", S), "bool -> char");
  assert.equal(rt.coerce(null, "i64?", S), null);
  assert.equal(rt.coerce(null, "f64?", S), null);
  assert.equal(rt.coerce(null, "char?", S), null);
  expectTC(() => rt.coerce(2.5, "i64?", S), "number -> i64?");
  expectTC(() => rt.coerce(i64v, "f64?", S), "fixed i64 -> f64?");
  expectTC(() => rt.coerce(i64v, "char?", S), "i64 -> char?");

  // 4) 槽位声明与写入（decl / assign / lwrite 顶层与字段 / swapWriteLoc / Vec.push / retOk）（设计卡 FC-4..FC-7, FC-9）
  const cInt = (rt.decl as (...a: unknown[]) => Cell)("xi", i64v, true, S, "i64");
  expectTC(() => rt.assign(cInt, 2.5, S), "assign number -> i64 cell");
  expectTC(() => rt.assign(cInt, u8v, S), "assign u8 -> i64 cell");
  rt.assign(cInt, i32v, S); // 同符号拓宽合法
  assert.equal((cInt.value as { w: string | null }).w, "i64");
  const cFlt = (rt.decl as (...a: unknown[]) => Cell)("xf", 1.5, true, S, "f64");
  expectTC(() => rt.lwrite(rt.loc(cFlt, [], S), i64v, S), "top lwrite fixed i64 -> f64 cell");
  rt.lwrite(rt.loc(cFlt, [], S), lit7, S);
  assert.equal(cFlt.value, 7);
  expectTC(() => rt.swapWriteLoc(rt.loc(cInt, [], S), 2.5, S), "swapWriteLoc number -> i64");

  const pt = rt.decl("pt", rt.rec("Pt", { x: i64v, f: 1.5, c: chA, t: rt.arr([i64v, i64v]) }, S), true, S);
  expectTC(() => rt.lwrite(rt.subLoc(rt.loc(pt, [], S), "x"), 2.5, S), "field write number -> i64");
  expectTC(() => rt.lwrite(rt.subLoc(rt.loc(pt, [], S), "f"), i64v, S), "field write fixed i64 -> f64");
  expectTC(() => rt.lwrite(rt.subLoc(rt.loc(pt, [], S), "c"), i64v, S), "field write i64 -> char");

  // retOk 拆箱 ResV(ok=true) 后按声明返回类型核对
  expectTC(() => (rt.retOk as (...a: unknown[]) => unknown)(rt.ok(2.5), "i64", S), "retOk(ok(2.5), i64)");
  expectTC(() => (rt.retOk as (...a: unknown[]) => unknown)(rt.ok(i64v), "f64", S), "retOk(ok(i64), f64)");
  const okW = (rt.retOk as (...a: unknown[]) => ResV)(rt.ok(i8v), "i64", S);
  assert.equal(okW.ok, true);
  assert.equal((okW.v as { w: string | null }).w, "i64");

  // 5) 元组同符号拓宽重挂 fieldTys、快路径不分配、源元组不污染、借用 Loc 原样返回与 TypeDict.name 拼写一致（设计卡 FC-13）
  const srcTup = (rt.arr as (...a: unknown[]) => Rec)([rt.int(1n, "i32"), rt.int(2n, "i32")], { fieldTys: ["i32", "i32"] });
  const wideTup = rt.coerce(srcTup, "(i64, i64)", S) as Rec;
  assert.notEqual(wideTup, srcTup, "拓宽重挂必须复制新 Rec，不原地改写源元组");
  assert.equal((wideTup.f["0"] as { w: string | null }).w, "i64");
  assert.equal((srcTup.f["0"] as { w: string | null }).w, "i32", "源元组分量与标签不受污染");
  // 快路径：标签与分量已匹配时返回同一 Rec
  assert.equal(rt.coerce(wideTup, "(i64, i64)", S), wideTup, "元组标签已一致时走快路径直接返回原 Rec");
  // 借用 Loc 进只读元组形参：解引用核对后原样返回同一 Loc
  const cSrcTup = (rt.decl as (...a: unknown[]) => Cell)("srcTup", srcTup, true, S, "(i32, i32)");
  const srcLoc = rt.loc(cSrcTup, [], S);
  assert.equal(rt.coerce(srcLoc, "(i64, i64)", S), srcLoc, "只读借用 Loc 核对后原样返回");
  expectTC(() => rt.coerce(srcLoc, "(u8, u8)", S), "借用 Loc 跨符号元组仍抛 TC");
  // 窄化、跨符号、元数不符均 TC
  expectTC(() => rt.coerce(wideTup, "(i32, i32)", S), "tuple (i64,i64) -> (i32,i32) 窄化");
  expectTC(() => rt.coerce(srcTup, "(u64, u64)", S), "tuple (i32,i32) -> (u64,u64) 跨符号");
  expectTC(() => rt.coerce(srcTup, "(i64, i64, i64)", S), "tuple arity mismatch");
  // TypeDict.name 真实产出拼写归一锁定（F2：直接取 rt.dictOfInst("tup"/"T?", ...) 的运行期产出，绝不用手写字典）
  const tdI64 = rt.dictOfType("i64", S);
  const tdU8 = rt.dictOfType("u8", S);
  const tdU16 = rt.dictOfType("u16", S);
  const tdI32 = rt.dictOfType("i32", S);
  const tdStr = rt.dictOfType("String", S);
  const tdOpaqueTy = rt.dictOfType("MyOpaqueStruct", S);
  const tdTup2 = rt.dictOfInst("tup", [tdI64, tdI64], S);
  const tdNested = rt.dictOfInst("tup", [rt.dictOfInst("tup", [tdI64, tdU16], S), tdI64], S);
  const tdNulTup = rt.dictOfInst("T?", [tdTup2], S);
  const tdNulI64 = rt.dictOfInst("T?", [tdI64], S);
  const tdMix = rt.dictOfInst("tup", [tdI64, tdOpaqueTy], S);
  const tdStrTup = rt.dictOfInst("tup", [tdI64, tdStr], S);
  const tdOpaque = rt.dictOfInst("tup", [tdOpaqueTy, tdOpaqueTy], S);
  const tdNestedI32 = rt.dictOfInst("tup", [tdI64, rt.dictOfInst("tup", [tdU8, tdI32], S)], S);
  assert.equal(tdTup2.name, "tup<i64,i64>");
  assert.equal(tdNested.name, "tup<tup<i64,u16>,i64>");
  assert.equal(tdNestedI32.name, "tup<i64,tup<u8,i32>>");
  assert.equal(tdNulTup.name, "T?<tup<i64,i64>>");
  assert.equal(normalizeSlotTy(tdTup2.name), "(i64, i64)");
  assert.equal(normalizeSlotTy(tdNested.name), "((i64, u16), i64)");
  assert.equal(normalizeSlotTy(tdNestedI32.name), "(i64, (u8, i32))");
  assert.equal(normalizeSlotTy(tdNulTup.name), "(i64, i64)?");
  assert.equal(normalizeSlotTy(tdNulI64.name), "i64?");
  assert.equal(normalizeSlotTy(tdMix.name), "(i64, _)");
  assert.equal(normalizeSlotTy(tdStrTup.name), "(i64, String)");
  assert.equal(normalizeSlotTy(tdOpaque.name), null);

  const nestedSrc = (rt.arr as (...a: unknown[]) => Rec)([
    (rt.arr as (...a: unknown[]) => Rec)([rt.int(1n, "i32"), rt.int(2n, "u8")], { fieldTys: ["i32", "u8"] }),
    rt.int(3n, "i8"),
  ], { fieldTys: ["(i32, u8)", "i8"] });
  for (const spelling of [tdNested.name!, "((i64, u16), i64)", "((i64,u16),i64)", "( ( i64 , u16 ) , isize )", "((i64, usize), isize)?"]) {
    const out = rt.coerce(nestedSrc, spelling, S) as Rec;
    assert.equal((out.f["1"] as { w: string | null }).w, spelling.includes("isize") ? "isize" : "i64", `拼写 ${spelling} 归一`);
  }
  assert.equal(rt.coerce(null, tdNulTup.name!, S), null);
  assert.equal(rt.coerce(null, "((i64, u16), i64)?", S), null);
  expectTC(() => rt.coerce(null, tdNested.name!, S), "null -> non-nullable nested tuple (real TypeDict)");

  // Vec<(i64, i64)> 真实字典推入拓宽后写大数；Vec<(u8, u8)> 推入窄化必抛 TC（返工 F2）
  const vecWide = rt.vec("tup<i64,i64>", S, [tdTup2]);
  rt.push(vecWide, srcTup, S);
  const elem0 = vecWide.buf.cells[0]!;
  assert.equal(elem0.ty, "(i64, i64)");
  assert.deepEqual((elem0.value as Rec).fieldTys, ["i64", "i64"]);
  const vecU8Tup = rt.vec("tup<u8,u8>", S, [rt.dictOfInst("tup", [tdU8, tdU8], S)]);
  expectTC(() => rt.push(vecU8Tup, wideTup, S), "Vec<(u8, u8)> push (i64, i64)");
  rt.dropValue(vecWide, S);
  rt.dropValue(vecU8Tup, S);

  // 6) 无标签槽 F3：只核对标量族不猜位宽；写入无标签位剥离元组源 fieldTys
  const untagged = rt.decl("ut", rt.int(3n, "i32"), true, S);
  rt.assign(untagged, rt.int(5000000000n, "i64"), S);
  rt.assign(untagged, rt.lit("5000000000"), S);
  expectTC(() => rt.assign(untagged, 2.5, S), "untagged int cell rejects float");
  expectTC(() => rt.assign(untagged, true, S), "untagged int cell rejects bool");
  const untaggedRec = rt.decl("utr", rt.arr([rt.int(0n, "i64"), rt.int(0n, "i64")]), true, S);
  rt.assign(untaggedRec, srcTup, S);
  assert.equal((untaggedRec.value as Rec).fieldTys, undefined, "元组进无标签槽须剥离源 fieldTys");
  // "_" 未核对分量不继承源 prevTys[i] 窄标签
  const partialWide = rt.coerce(srcTup, "(_, i64)", S) as Rec;
  assert.deepEqual(partialWide.fieldTys, [null, "i64"]);

  // 7) resolveRecKey 复用 core/ast.ts parseTupleFieldIndex（N1：拒前导零 p00/p01）
  assert.equal(resolveRecKey(srcTup, "p0"), "0");
  assert.equal(resolveRecKey(srcTup, "p1"), "1");
  assert.equal(resolveRecKey(srcTup, "p00"), "p00");
  assert.equal(resolveRecKey(srcTup, "p01"), "p01");

  rt.exit(S);
});

// ============================================================================
// S2.4-3：GC 托管堆运行时单元测试与 10 条形式化轨迹回放
// ============================================================================

test("S2.5 形式化轨迹回放：formal/vectors/gc_rc_guard_traces.json 全部 20 条轨迹（S2.4 + S2.5）逐拍核对（0 跳过）", () => {
  interface TraceStep {
    readonly step: number;
    readonly action: string;
    readonly args: Record<string, number | string>;
    readonly expectOutcome: string;
    readonly expectReturn: Record<string, unknown>;
    readonly expectObserve: {
      readonly aliveObjs: number[];
      readonly deadObjs: number[];
      readonly weakAlive: Record<string, boolean>;
      readonly weakIsNull: Record<string, boolean>;
      readonly activeGuardCount: number;
    };
  }
  interface TraceFile {
    readonly smallWorld: {
      readonly objIds: number[];
      readonly slots: number[];
      readonly weakEntries: number[];
      readonly weakSlots: number[];
      readonly genMax: number;
      readonly maxGuards: number;
      readonly rcMax: number;
      readonly kbReadMax: number;
    };
    readonly traces: {
      readonly id: string;
      readonly targetSlice: string;
      readonly description: string;
      readonly steps: TraceStep[];
    }[];
  }
  const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
  const vecPath = join(repoRoot, "formal", "vectors", "gc_rc_guard_traces.json");
  const vec = JSON.parse(readFileSync(vecPath, "utf8")) as TraceFile;

  let replayed = 0;
  let replayedS24 = 0;
  let replayedS25 = 0;
  for (const tr of vec.traces) {
    assert.ok(tr.targetSlice === "S2.4" || tr.targetSlice === "S2.5", `未知 targetSlice：${tr.id} -> ${tr.targetSlice}`);
    replayed += 1;
    if (tr.targetSlice === "S2.4") replayedS24 += 1;
    else replayedS25 += 1;

    const rt = new Runtime(100_000, {
      gcRcMax: vec.smallWorld.rcMax,
      gcGenMax: vec.smallWorld.genMax,
      gcKbReadMax: vec.smallWorld.kbReadMax,
      gcAuditMode: "off", // 早期 S2.4/S2.5 底层原语轨迹回放不建影子帧，显式关闭审计
    });
    rt.enter();
    const strongSlots = new Map<number, GcRefV | null>();
    for (const s of vec.smallWorld.slots) strongSlots.set(s, null);
    const weakSlots = new Map<number, GcWeakV | null>();
    for (const ws of vec.smallWorld.weakSlots) weakSlots.set(ws, null);
    const guardStack: GcGuardV[] = [];

    const releaseStrongSlot = (slot: number, site: string): void => {
      const old = strongSlots.get(slot) ?? null;
      strongSlots.set(slot, null);
      if (old !== null) rt.gcRelease(old, site);
    };

    for (const st of tr.steps) {
      const site = `${tr.id}#${st.step}`;
      const ret: Record<string, unknown> = {};
      let caughtFault: string | null = null;
      try {
        switch (st.action) {
          case "Alloc": {
            const slot = st.args.slot as number;
            const initVal = st.args.initVal as number;
            const rec = rt.rec("Node", { val: rt.int(BigInt(initVal), "i64"), child: null }, site);
            const g = rt.gcAlloc("Node", rec, site);
            releaseStrongSlot(slot, site);
            strongSlots.set(slot, g);
            ret.obj = g.obj.id;
            break;
          }
          case "ReleaseSlot": {
            releaseStrongSlot(st.args.slot as number, site);
            break;
          }
          case "Retain": {
            const src = strongSlots.get(st.args.srcSlot as number) ?? null;
            assert.ok(src !== null, `${site}: Retain srcSlot 为空`);
            const dup = rt.gcRetain(src, site);
            releaseStrongSlot(st.args.dstSlot as number, site);
            strongSlots.set(st.args.dstSlot as number, dup);
            break;
          }
          case "MoveOwn": {
            const srcSlot = st.args.srcSlot as number;
            const dstSlot = st.args.dstSlot as number;
            const src = strongSlots.get(srcSlot) ?? null;
            assert.ok(src !== null, `${site}: MoveOwn srcSlot 为空`);
            strongSlots.set(srcSlot, null);
            releaseStrongSlot(dstSlot, site);
            strongSlots.set(dstSlot, src);
            break;
          }
          case "OverwriteChild": {
            const owner = strongSlots.get(st.args.ownerSlot as number) ?? null;
            const src = strongSlots.get(st.args.srcSlot as number) ?? null;
            assert.ok(owner !== null && src !== null, `${site}: OverwriteChild 槽位为空`);
            // GC-D5：① retain 新子边 → ①′ 宿主 KB 写检查点（失败则同步回滚第 ① 步）→ ② 写入 → ③ release 旧子边
            const dup = rt.gcRetain(src, site);
            try {
              rt.gcWriteCheck(owner, site);
            } catch (err) {
              rt.gcRelease(dup, site);
              throw err;
            }
            const rec = owner.obj.cell.value as Rec;
            const oldChild = rec.f.child;
            rec.f.child = dup;
            if (oldChild !== null && oldChild !== undefined) rt.dropValue(oldChild, site);
            break;
          }
          case "OverwriteChildNull": {
            const owner = strongSlots.get(st.args.ownerSlot as number) ?? null;
            assert.ok(owner !== null, `${site}: OverwriteChildNull 槽位为空`);
            rt.gcWriteCheck(owner, site);
            const rec = owner.obj.cell.value as Rec;
            const oldChild = rec.f.child;
            rec.f.child = null;
            if (oldChild !== null && oldChild !== undefined) rt.dropValue(oldChild, site);
            break;
          }
          case "WeakCreate": {
            const src = strongSlots.get(st.args.srcSlot as number) ?? null;
            assert.ok(src !== null, `${site}: WeakCreate srcSlot 为空`);
            weakSlots.set(st.args.wSlot as number, rt.gcWeakCreate(src, site));
            break;
          }
          case "WeakUpgrade": {
            const wSlot = st.args.wSlot as number;
            const dstSlot = st.args.dstSlot as number;
            const w = weakSlots.get(wSlot) ?? null;
            const up = rt.gcWeakUpgrade(w, site);
            if (up === null) {
              weakSlots.set(wSlot, null); // C15 规范化回写 null
              ret.obj = null;
            } else {
              releaseStrongSlot(dstSlot, site);
              strongSlots.set(dstSlot, up);
              ret.obj = up.obj.id;
            }
            break;
          }
          case "WeakIsAlive": {
            const wSlot = st.args.wSlot as number;
            const w = weakSlots.get(wSlot) ?? null;
            const alive = rt.gcWeakIsAlive(w, site);
            if (!alive) weakSlots.set(wSlot, null); // C15 规范化回写 null
            ret.alive = alive;
            break;
          }
          case "WeakEq": {
            const ws1 = st.args.wSlot1 as number;
            const ws2 = st.args.wSlot2 as number;
            const w1 = weakSlots.get(ws1) ?? null;
            const w2 = weakSlots.get(ws2) ?? null;
            const eq = rt.gcWeakEq(w1, w2, site);
            if (w1 !== null && !rt.gcWeakLiveReadOnly(w1)) weakSlots.set(ws1, null);
            if (w2 !== null && !rt.gcWeakLiveReadOnly(w2)) weakSlots.set(ws2, null);
            ret.equal = eq;
            break;
          }
          case "WriteInPlace": {
            const owner = strongSlots.get(st.args.ownerSlot as number) ?? null;
            assert.ok(owner !== null, `${site}: WriteInPlace ownerSlot 为空`);
            const newVal = st.args.newVal as number;
            const oldRec = owner.obj.cell.value as Rec;
            const keepChild = oldRec.f.child !== null && oldRec.f.child !== undefined ? rt.copy(oldRec.f.child, site) : null;
            const nextRec = rt.rec("Node", { val: rt.int(BigInt(newVal), "i64"), child: keepChild }, site);
            try {
              rt.gcOverwriteInPlace(owner, nextRec, site);
            } catch (err) {
              rt.dropValue(nextRec, site);
              throw err;
            }
            ret.newVal = newVal;
            break;
          }
          case "EnterGuardFromSlot": {
            const src = strongSlots.get(st.args.slot as number) ?? null;
            assert.ok(src !== null, `${site}: EnterGuardFromSlot slot 为空`);
            const mode = st.args.mode === "Write" ? "Write" : "Read";
            const g = rt.gcEnterGuard(src, mode, site);
            guardStack.push(g);
            ret.guardDepth = guardStack.length;
            break;
          }
          case "EnterGuardViaChild": {
            const owner = strongSlots.get(st.args.ownerSlot as number) ?? null;
            assert.ok(owner !== null, `${site}: EnterGuardViaChild ownerSlot 为空`);
            const rec = owner.obj.cell.value as Rec;
            const child = rec.f.child as GcRefV | null;
            assert.ok(child !== null, `${site}: EnterGuardViaChild child 为空`);
            // Narrow 映射到 Read（next/03 §8.6 #1，M-K3-06 / W2-3）
            const mode = st.args.mode === "Write" ? "Write" : "Read";
            const g = rt.gcEnterGuard(child, mode, site);
            guardStack.push(g);
            ret.guardDepth = guardStack.length;
            break;
          }
          case "ExitGuard": {
            const top = guardStack.pop();
            assert.ok(top !== undefined, `${site}: ExitGuard 守卫栈为空`);
            rt.gcExitGuard(top, site);
            ret.guardDepth = guardStack.length;
            break;
          }
          case "WriteThroughMutGuard": {
            const gIdx = st.args.guardIdx as number;
            const newVal = st.args.newVal as number;
            const g = guardStack[gIdx - 1];
            assert.ok(g !== undefined && g.mode === "Write" && !g.released, `${site}: WriteThroughMutGuard 需有效 Write 守卫`);
            // 持写守卫自身写入不经过 gcWriteCheck（T19 / next/03 §8.6 #2）
            const rec = g.obj.cell.value as Rec;
            rec.f.val = rt.int(BigInt(newVal), "i64");
            ret.newVal = newVal;
            break;
          }
          default:
            assert.fail(`${site}: 未注册的轨迹动作 ${st.action}`);
        }
      } catch (err) {
        if (err instanceof Fault) {
          caughtFault = err.fault;
        } else {
          throw err;
        }
      }

      if (st.expectOutcome === "OK") {
        assert.equal(caughtFault, null, `${site} (${st.action}) 期望 OK，实得故障 ${caughtFault}`);
      } else {
        assert.equal(caughtFault, st.expectOutcome, `${site} (${st.action}) 故障名不符`);
      }

      assert.deepEqual(ret, st.expectReturn, `${site} (${st.action}) 返回值不符`);
      const snap = rt.gcSnapshot();
      assert.deepEqual(snap.aliveIds, st.expectObserve.aliveObjs, `${site} aliveObjs 不符`);
      assert.deepEqual(snap.deadIds, st.expectObserve.deadObjs, `${site} deadObjs 不符`);
      assert.equal(snap.activeGuardCount, st.expectObserve.activeGuardCount, `${site} activeGuardCount 不符`);
      assert.ok(snap.activeGuardCount <= vec.smallWorld.maxGuards, `${site} activeGuardCount 超过模型边界`);
      for (const ws of vec.smallWorld.weakSlots) {
        const k = String(ws);
        const w = weakSlots.get(ws) ?? null;
        const live = rt.gcWeakLiveReadOnly(w);
        assert.equal(live, st.expectObserve.weakAlive[k], `${site} weakAlive[${k}] 不符`);
        assert.equal(!live, st.expectObserve.weakIsNull[k], `${site} weakIsNull[${k}] 不符`);
      }

      // T12 额外断言：步骤 5 复用槽位 0（gen===2），步骤 7 触顶 GenMax=2 永久退役
      if (tr.id === "T12" && st.step === 5) {
        const w2 = weakSlots.get(2)!;
        assert.equal(w2.entryIdx, 0, "T12 步骤 5 应复用空闲弱项槽位 0");
        assert.equal(w2.gen, 2, "T12 步骤 5 复用后代际号应推进为 2");
      }
      if (tr.id === "T12" && st.step === 7) {
        const dom = rt.getGcDomainForTest();
        assert.equal(dom.weakTable.entries[0]!.retired, true, "T12 步骤 7 触顶 GenMax=2 须永久退役");
        assert.equal(dom.weakTable.free.length, 0, "退役槽位不得再放回 free 列表");
        const g3 = rt.gcAlloc("Node", rt.int(3n, "i64"), "T12#extra");
        const w3 = rt.gcWeakCreate(g3, "T12#extra");
        assert.equal(w3.entryIdx, 1, "退役后新弱项须分配新槽位 1");
        rt.gcRelease(g3, "T12#extra");
      }
    }

    // 按 LIFO 清理残余守卫 → 拆自环 child（T05/T06/T07/T14）→ 释放残余强槽 → 验证零残留/零泄漏
    while (guardStack.length > 0) {
      rt.gcExitGuard(guardStack.pop()!, `${tr.id}#cleanup_guard`);
    }
    for (const s of vec.smallWorld.slots) {
      const cur = strongSlots.get(s) ?? null;
      if (cur !== null && (cur.obj.flags & JN_GC_FLAG_DEAD) === 0) {
        const rec = cur.obj.cell.value as Rec;
        const oldChild = rec.f.child;
        if (oldChild !== null && oldChild !== undefined) {
          rec.f.child = null;
          rt.dropValue(oldChild, `${tr.id}#cleanup_cycle`);
        }
      }
    }
    for (const s of vec.smallWorld.slots) releaseStrongSlot(s, `${tr.id}#cleanup`);
    const endRep = rt.endGcDomain();
    assert.equal(endRep.leakedGuards.length, 0, `${tr.id} 清理后不得有残留守卫`);
    assert.equal(endRep.residualAccessCount, 0, `${tr.id} 清理后不得有残留访问登记`);
    assert.equal(endRep.residual.length, 0, `${tr.id} 清理后不得有残余对象`);
    rt.exit(S);
    assert.deepEqual(rt.leaks(), [], `${tr.id} 清理后不得有资源泄漏`);
  }
  assert.equal(replayed, 20, "必须精确回放全部 20 条轨迹");
  assert.equal(replayedS24, 10, "必须包含 10 条 S2.4 轨迹");
  assert.equal(replayedS25, 10, "必须包含 10 条 S2.5 轨迹");
});

test("S2.4-3 无守卫 REFCOUNT_OVERFLOW（retain / upgrade / overwrite 三路 + 复合结构体中途溢出原子回滚）", () => {
  // 1) retain 触顶撤回
  {
    const rt = new Runtime(50_000, { gcRcMax: 3, gcAuditMode: "off" });
    rt.enter();
    const g1 = rt.gcAlloc("Node", rt.int(1n, "i64"), S);
    const g2 = rt.gcRetain(g1, S); // rc=2
    const g3 = rt.gcRetain(g1, S); // rc=3 == rcMax
    assert.equal(g1.obj.rc, 3);
    expectFault("REFCOUNT_OVERFLOW", () => rt.gcRetain(g1, S));
    assert.equal(g1.obj.rc, 3, "retain 溢出后 rc 须保持上限 3");
    assert.equal(rt.gcLastOverflow?.rc, 3);
    assert.equal(rt.gcLastOverflow?.rcMax, 3);
    rt.gcRelease(g3, S);
    rt.gcRelease(g2, S);
    rt.gcRelease(g1, S);
    assert.equal(rt.endGcDomain().residual.length, 0);
    rt.exit(S);
  }
  // 2) weak.upgrade 触顶撤回（弱引用本身仍有效，目标对象不受损）
  {
    const rt = new Runtime(50_000, { gcRcMax: 2, gcAuditMode: "off" });
    rt.enter();
    const g1 = rt.gcAlloc("Node", rt.int(2n, "i64"), S);
    const w = rt.gcWeakCreate(g1, S);
    const g2 = rt.gcRetain(g1, S); // rc=2 == rcMax
    expectFault("REFCOUNT_OVERFLOW", () => rt.gcWeakUpgrade(w, S));
    assert.equal(g1.obj.rc, 2, "upgrade 溢出后 rc 须保持上限 2");
    assert.equal(rt.gcWeakIsAlive(w, S), true, "upgrade 溢出后弱引用仍有效");
    rt.gcRelease(g2, S);
    rt.gcRelease(g1, S);
    assert.equal(rt.endGcDomain().residual.length, 0);
    rt.exit(S);
  }
  // 3) overwrite 第 1 步 retain 触顶：旧目标槽保持原值不被释放
  {
    const rt = new Runtime(50_000, { gcRcMax: 2, gcAuditMode: "off" });
    rt.enter();
    const oldG = rt.gcAlloc("Node", rt.int(10n, "i64"), S);
    const hotG = rt.gcAlloc("Node", rt.int(20n, "i64"), S);
    const hotDup = rt.gcRetain(hotG, S); // hotG.rc == 2 == rcMax
    const dst = rt.decl("dst", oldG, true, S);
    const src = rt.decl("src", hotG, true, S);
    expectFault("REFCOUNT_OVERFLOW", () => rt.store(dst, rt.use(rt.place(src, S), S), S));
    assert.equal((rt.val(rt.place(dst, S), S) as GcRefV).obj.id, oldG.obj.id, "覆写第 1 步溢出后目标槽须保持原对象");
    assert.equal((oldG.obj.flags & JN_GC_FLAG_DEAD) === 0, true, "旧目标对象不得提前释放");
    assert.equal(hotG.obj.rc, 2, "源对象 rc 须保持上限 2");
    rt.gcRelease(hotDup, S);
    rt.exit(S);
    assert.equal(rt.endGcDomain().residual.length, 0);
  }
  // 4) 复合结构体中途拷贝溢出原子回滚：Pair { a: gc Node, b: gc Node } 拷 a 成功、拷 b 溢出 → 回滚 a.rc 归位
  {
    const rt = new Runtime(50_000, { gcRcMax: 2, gcAuditMode: "off" });
    rt.enter();
    const a = rt.gcAlloc("Node", rt.int(1n, "i64"), S); // rc=1
    const b = rt.gcAlloc("Node", rt.int(2n, "i64"), S); // rc=1
    const bExtra = rt.gcRetain(b, S); // b.rc=2 == rcMax
    const pair = rt.rec("Pair", { a, b }, S);
    assert.equal(a.obj.rc, 1);
    assert.equal(b.obj.rc, 2);
    expectFault("REFCOUNT_OVERFLOW", () => rt.copy(pair, S));
    assert.equal(a.obj.rc, 1, "复合结构体中途溢出必须回滚已递增的 a.rc，不得残留幽灵计数");
    assert.equal(b.obj.rc, 2, "b.rc 保持上限 2");
    rt.dropValue(pair, S);
    rt.gcRelease(bExtra, S);
    assert.equal((a.obj.flags & JN_GC_FLAG_DEAD) !== 0, true);
    assert.equal((b.obj.flags & JN_GC_FLAG_DEAD) !== 0, true);
    assert.equal(rt.endGcDomain().residual.length, 0);
    rt.exit(S);
  }
});

test("S2.4-3 按需弱侧表、1:1 复用、C15 规范化与 DEAD 对象护栏（DOUBLE_DROP / UAF）", () => {
  const rt = new Runtime(50_000, { gcAuditMode: "off" });
  rt.enter();
  const g1 = rt.gcAlloc("Node", rt.int(1n, "i64"), S);
  const g2 = rt.gcAlloc("Node", rt.int(2n, "i64"), S);
  // 按需创建：未调 weak() 前无弱侧表项
  assert.equal(g1.obj.weakEntryIdx, -1, "新建 gc 对象不得预分配弱项");
  assert.equal(rt.getGcDomainForTest().weakTable.entries.length, 0);
  // 1:1 复用
  const w1a = rt.gcWeakCreate(g1, S);
  const w1b = rt.gcWeakCreate(g1, S);
  assert.equal(w1a.entryIdx, w1b.entryIdx);
  assert.equal(w1a.gen, w1b.gen);
  assert.equal(rt.getGcDomainForTest().weakTable.entries.length, 1);
  // gc fn 禁止 weak()
  const gf = rt.gcFn(() => rt.int(1n, "i64"), [], S);
  assert.throws(() => rt.gcWeakCreate(gf, S), TypeConfusion);
  rt.gcRelease(gf, S);
  // 存活期 C15 判等
  const w2 = rt.gcWeakCreate(g2, S);
  assert.equal(rt.gcWeakEq(w1a, w1b, S), true);
  assert.equal(rt.gcWeakEq(w1a, w2, S), false);
  assert.equal(rt.gcWeakEq(w1a, null, S), false);
  assert.equal(rt.gcWeakEq(null, null, S), true);
  // g1 死亡后：C15 规范化 + DEAD 护栏
  rt.gcRelease(g1, S);
  assert.equal(rt.gcWeakIsAlive(w1a, S), false);
  assert.equal(rt.gcWeakEq(w1a, null, S), true);
  assert.equal(rt.gcWeakEq(null, w1b, S), true);
  assert.equal(rt.gcWeakEq(w1a, w1b, S), true);
  assert.equal(rt.gcWeakEq(w1a, w2, S), false);
  // 核对补充 #8：DEAD 对象 gcRefEq 报 UAF，重复 gcRelease 报 DOUBLE_DROP
  expectViolation("UAF", () => rt.eq(g1, g2, S));
  expectViolation("DOUBLE_DROP", () => rt.gcRelease(g1, S));
  rt.gcRelease(g2, S);
  assert.equal(rt.endGcDomain().residual.length, 0);
  rt.exit(S);
});

test("S2.4-3 迭代式级联销毁（万级深链零栈溢出）、钩子前弱项失效与 4 步故障清理/二次故障升级", () => {
  // 1) 10,000 层深链零栈溢出
  {
    const rt = new Runtime(5_000_000, { gcAuditMode: "off" });
    rt.enter();
    let cur: GcRefV | null = null;
    const N = 10_000;
    for (let i = 0; i < N; i++) {
      const rec = rt.rec("Link", { v: rt.int(BigInt(i), "i64"), next: cur }, S);
      cur = rt.gcAlloc("Link", rec, S);
    }
    const beforeEv = rt.events.length;
    rt.gcRelease(cur!, S);
    const gcDrops = rt.events.slice(beforeEv).filter((e) => e.what === "gc" && e.type === "Link");
    assert.equal(gcDrops.length, N, `10,000 节点深链须精确析构 ${N} 次`);
    assert.equal(rt.endGcDomain().residual.length, 0);
    rt.exit(S);
  }
  // 2) @drop 钩子中弱引用必须已经失效（先失效后跑钩子），钩子返回后子边照常释放
  {
    const rt = new Runtime(100_000, { gcAuditMode: "off" });
    rt.enter();
    let weakRefForHook: GcWeakV | null = null;
    let weakIdxForHook = -1;
    let upgradeInHook: unknown = "unset";
    let aliveInHook: boolean | null = null;
    let entryObjInHook: unknown = "unset";
    let parentWeakIdxInHook = 999;
    let parentRef: GcRefV | null = null;
    rt.defineType("HookParent", {
      fields: ["c"],
      hook: () => {
        const dom = rt.getGcDomainForTest();
        entryObjInHook = dom.weakTable.entries[weakIdxForHook]?.obj ?? null;
        parentWeakIdxInHook = parentRef!.obj.weakEntryIdx;
        aliveInHook = rt.gcWeakIsAlive(weakRefForHook, S);
        upgradeInHook = rt.gcWeakUpgrade(weakRefForHook, S);
      },
    });
    const child = rt.gcAlloc("Child", rt.int(9n, "i64"), S);
    const parent = rt.gcAlloc("HookParent", rt.rec("HookParent", { c: child }, S), S);
    parentRef = parent;
    weakRefForHook = rt.gcWeakCreate(parent, S);
    weakIdxForHook = weakRefForHook.entryIdx;
    rt.gcRelease(parent, S);
    assert.equal(entryObjInHook, null, "钩子运行前弱侧表项 entry.obj 必须已清空并完成失效");
    assert.equal(parentWeakIdxInHook, -1, "钩子运行前对象 weakEntryIdx 必须已清为 -1");
    assert.equal(aliveInHook, false, "钩子运行前弱引用必须已失效");
    assert.equal(upgradeInHook, null, "钩子内 upgrade() 必须返回 null，严禁复活");
    assert.equal((child.obj.flags & JN_GC_FLAG_DEAD) !== 0, true, "钩子返回后子边须照常级联释放");
    assert.equal(rt.endGcDomain().residual.length, 0);
    rt.exit(S);
  }
  // 3) 4 步钩子故障清理：主故障保留且子边仍被释放（零级联泄漏）
  {
    const rt = new Runtime(100_000, { gcAuditMode: "off" });
    rt.enter();
    rt.defineType("BoomParent", {
      fields: ["c"],
      hook: () => {
        throw new Fault("HOOK_BOOM", "模拟析构钩子故障", S);
      },
    });
    const child = rt.gcAlloc("SafeChild", rt.int(42n, "i64"), S);
    const parent = rt.gcAlloc("BoomParent", rt.rec("BoomParent", { c: child }, S), S);
    const wParent = rt.gcWeakCreate(parent, S);
    const wParentIdx = wParent.entryIdx;
    expectFault("HOOK_BOOM", () => rt.gcRelease(parent, S));
    assert.equal(rt.getGcDomainForTest().weakTable.entries[wParentIdx]!.obj, null, "钩子故障后弱侧表项 entry.obj 必须已清空");
    assert.equal(rt.gcWeakIsAlive(wParent, S), false, "故障对象弱项已失效");
    assert.equal((child.obj.flags & JN_GC_FLAG_DEAD) !== 0, true, "父钩子抛故障后子边仍须完成释放");
    assert.equal(rt.endGcDomain().residual.length, 0);
    rt.exit(S);
  }
  // 4) D332：清理中二次钩子故障 → 立即升格 FAULT_DURING_TEARDOWN 并中止（不再析构当前对象剩余字段与队列其余对象）
  for (const auditMode of ["off", "stress"] as const) {
    const rt = new Runtime(100_000, { gcAuditMode: auditMode, goldenStream: true });
    rt.enter();
    const ranHooks: string[] = [];
    rt.defineType("LeafWatch", {
      fields: ["v"],
      hook: () => {
        ranHooks.push("leaf");
      },
    });
    rt.defineType("SibWatch", {
      fields: ["v"],
      hook: () => {
        ranHooks.push("sib");
      },
    });
    rt.defineType("BoomA", {
      // 固定声明顺序 ["sib", "b"]：buildValueTeardownSteps 逆序析构，先 release b 入队[0]，再 release sib 入队[1]
      fields: ["sib", "b"],
      hook: () => {
        ranHooks.push("a");
        throw new Fault("FIRST_FAULT", "首故障", S);
      },
    });
    rt.defineType("BoomB", {
      fields: ["leaf"],
      hook: () => {
        ranHooks.push("b");
        throw new Fault("SECOND_FAULT", "清理期次故障", S);
      },
    });
    rt.defineGcType(1, { kind: "gc_ref", nullable: true });
    rt.defineGcType(2, { kind: "struct", typeKey: "BoomB", fields: [{ name: "leaf", descIdx: 1 }] });
    rt.defineGcType(3, {
      kind: "struct",
      typeKey: "BoomA",
      fields: [
        { name: "sib", descIdx: 1 },
        { name: "b", descIdx: 1 },
      ],
    });
    const sf = rt.gcShadowPush("d332_g4", 4, ["leaf", "sib", "b", "a"], S);
    const leaf = rt.gcAlloc("LeafWatch", rt.rec("LeafWatch", { v: rt.int(7n, "i64") }, S), S);
    const leafCell = rt.decl("leaf", leaf, true, S);
    rt.gcShadowSet(sf, 0, leaf, S);
    rt.gcShadowBindCell(sf, 0, leafCell, S);

    const sib = rt.gcAlloc("SibWatch", rt.rec("SibWatch", { v: rt.int(9n, "i64") }, S), S);
    const sibCell = rt.decl("sib", sib, true, S);
    rt.gcShadowSet(sf, 1, sib, S);
    rt.gcShadowBindCell(sf, 1, sibCell, S);
    const wSib = rt.gcWeakCreate(sib, S);

    const b = rt.gcAlloc("BoomB", rt.rec("BoomB", { leaf: rt.gcRetain(leaf, S) }, S), S, null, 2);
    const bCell = rt.decl("b", b, true, S);
    rt.gcShadowSet(sf, 2, b, S);
    rt.gcShadowBindCell(sf, 2, bCell, S);
    rt.dropCell(leafCell, S);

    const a = rt.gcAlloc(
      "BoomA",
      rt.rec("BoomA", { sib: rt.gcRetain(sib, S), b: rt.gcRetain(b, S) }, S),
      S,
      null,
      3,
    );
    const aCell = rt.decl("a", a, true, S);
    rt.gcShadowSet(sf, 3, a, S);
    rt.gcShadowBindCell(sf, 3, aCell, S);
    rt.dropCell(sibCell, S);
    rt.dropCell(bCell, S);

    const dom = rt.getGcDomainForTest();
    const auditChecksBeforeRelease = dom.auditStats.safepointChecks;
    const movedA = rt.move(aCell, S) as GcRefV;
    rt.gcShadowPop(sf, S);

    let caught: Fault | null = null;
    try {
      rt.gcRelease(movedA, S);
    } catch (e) {
      assert.ok(e instanceof Fault, `期望抛出 Fault，实得 ${String(e)}`);
      caught = e;
    }
    assert.ok(caught !== null, "gcRelease 二次可恢复故障必须抛出 FAULT_DURING_TEARDOWN");
    assert.equal(caught.fault, "FAULT_DURING_TEARDOWN");
    assert.ok(
      caught.message.includes("SECOND_FAULT"),
      `core/04 §7.6 C-45：升格报错消息须包含原故障名 SECOND_FAULT，实得：${caught.message}`,
    );

    assert.deepEqual(ranHooks, ["a", "b"], `D332(${auditMode})：b 二次故障立即中止，leaf 与 sib 钩子绝不得运行`);
    assert.equal((a.obj.flags & JN_GC_FLAG_DEAD) !== 0, true, "前序已完成对象 a 须置 DEAD");
    assert.equal(dom.pendingFree.includes(a.obj), true, "前序已完成对象 a 须进入 pendingFree");
    assert.equal((b.obj.flags & JN_GC_FLAG_DEAD) !== 0, true, "正在析构对象 b 按 next/03 §4.3 析构开始即置 DEAD");
    assert.equal(dom.pendingFree.includes(b.obj), false, "D332：未完成析构的 b 不得推入 pendingFree");
    assert.equal((leaf.obj.flags & JN_GC_FLAG_DEAD) !== 0, false, "D332：b 剩余字段 leaf 不得被析构置 DEAD");
    assert.equal(leaf.obj.rc, 1, "D332：b 剩余字段 leaf 强边未释放，rc 仍为 1");
    assert.equal((sib.obj.flags & JN_GC_FLAG_DEAD) !== 0, false, "D332：队列未出队兄弟对象 sib 不得置 DEAD");
    assert.equal(sib.obj.rc, 0, "D332：sib 归零入队，rc 为 0");
    assert.equal(rt.gcWeakIsAlive(wSib, S), false, "D332：sib 入队时弱项已失效，不可复活");
    assert.equal(dom.destroyQueue.includes(sib.obj), true, "D332：未处理队列对象 sib 保留在 destroyQueue");
    assert.equal(dom.destroying, false, "FC-D332-5 / V4：致命中止后 destroying 必须复位为 false");
    assert.equal(dom.inFinalizer, false, "FC-D332-5：致命中止后 inFinalizer 必须复位为 false");
    assert.equal(dom.teardownFaulting, false, "致命中止后外层原非拆除态须恢复 teardownFaulting=false");
    assert.equal(dom.inFlightTeardownFault, null, "致命中止后外层原无在途故障须恢复 inFlightTeardownFault=null");

    // 致命关域路径：0 审计报告、0 UAF/DOUBLE_DROP、不宣称已清理、residual 含 leaf 与 sib
    const rep = rt.endGcDomain();
    assert.equal(rep.terminalPhase, "Fatal");
    assert.equal(rep.fatalCode, "FAULT_DURING_TEARDOWN");
    assert.equal(rep.claimedFullCleanup, false, "D332：致命中止不得宣称全部清理完成");
    assert.ok(rep.diagnostics.includes("FAULT_DURING_TEARDOWN"));
    assert.equal(rep.residual.includes(leaf.obj), true, "D332：未析构子对象 leaf 须计入 residual");
    assert.equal(rep.residual.includes(sib.obj), true, "D332：滞留 destroyQueue 的 sib 须计入 residual");
    assert.equal(rep.residual.includes(b.obj), false, "next/03 §4.3 #1：已置 DEAD 的 b 不计入 residual");
    assert.equal((leaf.obj.flags & JN_GC_FLAG_DEAD) !== 0, false, "致命关域绝不得补跑 leaf 析构");
    assert.equal((sib.obj.flags & JN_GC_FLAG_DEAD) !== 0, false, "致命关域绝不得补跑 sib 析构");
    assert.deepEqual(ranHooks, ["a", "b"], "致命关域后仍不得运行任何后续用户钩子");
    assert.equal(
      dom.auditStats.safepointChecks,
      auditChecksBeforeRelease,
      `D332(${auditMode})：Fatal 终态关域必须跳过静止安全点审计（不新增安全点检查）`,
    );
    assert.equal(dom.closed, true);
    rt.exit(S);
  }
});

test("S2.4-3 A16-P1 逐步 rc 守恒快照（核对补充 #9）+ 域结束强环残余/异常关域跨 test UAF（核对补充 #4）", () => {
  // 1) A16-P1 逐步 rc 守恒
  {
    const rt = new Runtime(50_000, { gcAuditMode: "off" });
    rt.enter();
    const a = rt.gcAlloc("DomNode", rt.rec("DomNode", { tag: rt.int(1n, "i64"), next: null }, S), S);
    assert.equal(rt.gcSnapshot().rcById[a.obj.id], 1, "分配后 rc=1");
    const b = rt.gcRetain(a, S);
    assert.equal(rt.gcSnapshot().rcById[a.obj.id], 2, "复制强引用后 rc=2");
    const w = rt.gcWeakCreate(a, S);
    assert.equal(rt.gcSnapshot().rcById[a.obj.id], 2, "派生弱引用不改强计数 rc=2");
    rt.gcRelease(b, S);
    assert.equal(rt.gcSnapshot().rcById[a.obj.id], 1, "释放副本后 rc=1");
    assert.equal(rt.gcWeakIsAlive(w, S), true);
    rt.gcRelease(a, S);
    assert.deepEqual(rt.gcSnapshot().aliveIds, []);
    assert.deepEqual(rt.gcSnapshot().deadIds, [a.obj.id]);
    assert.equal(rt.gcWeakIsAlive(w, S), false);
    assert.equal(rt.endGcDomain().residual.length, 0);
    rt.exit(S);
  }
  // 2) S2.7-2 退役 T17：强环在 cyclic 域结束自动回收（两对象均 DEAD）、rc_only Debug 报 GC_CYCLE_LEAK_DETECTED 后清理 + 关域跨 test UAF
  {
    const rt = new Runtime(50_000, { gcAuditMode: "off", gcPolicy: "cyclic" });
    rt.defineGcType(1, { kind: "gc_ref", nullable: true });
    rt.defineGcType(2, { kind: "struct", typeKey: "Ring", fields: [{ name: "next", descIdx: 1 }] });
    rt.enter();
    const a = rt.gcAlloc("Ring", rt.rec("Ring", { next: null }, S), S, null, 2);
    const b = rt.gcAlloc("Ring", rt.rec("Ring", { next: null }, S), S, null, 2);
    (a.obj.cell.value as Rec).f.next = rt.gcRetain(b, S);
    (b.obj.cell.value as Rec).f.next = rt.gcRetain(a, S);
    rt.gcRelease(a, S);
    rt.gcRelease(b, S);
    const rep = rt.endGcDomain();
    assert.equal(rep.residual.length, 0, "T17 退役后 cyclic 2 节点强环须在域结束自动回收");
    assert.equal(rep.claimedFullCleanup, true);
    assert.deepEqual(rt.gcSnapshot().deadIds, [a.obj.id, b.obj.id]);
    // 域已关闭：再访问已析构引用必须报 UAF
    expectViolation("UAF", () => rt.deref(a, S));
    // 开启新域模拟下一个 test，旧域残留引用访问仍必报 UAF
    rt.beginGcDomain();
    expectViolation("UAF", () => rt.gcRetain(b, S));
    rt.closeGcDomain();
    rt.exit(S);

    // rc_only Debug 对照：域结束第 5 步报 GC_CYCLE_LEAK_DETECTED 后拆边清理
    const rtRc = new Runtime(50_000, { gcAuditMode: "off", gcPolicy: "rc_only" });
    rtRc.defineGcType(1, { kind: "gc_ref", nullable: true });
    rtRc.defineGcType(2, { kind: "struct", typeKey: "Ring", fields: [{ name: "next", descIdx: 1 }] });
    rtRc.enter();
    const c = rtRc.gcAlloc("Ring", rtRc.rec("Ring", { next: null }, S), S, null, 2);
    const d = rtRc.gcAlloc("Ring", rtRc.rec("Ring", { next: null }, S), S, null, 2);
    (c.obj.cell.value as Rec).f.next = rtRc.gcRetain(d, S);
    (d.obj.cell.value as Rec).f.next = rtRc.gcRetain(c, S);
    rtRc.gcRelease(c, S);
    rtRc.gcRelease(d, S);
    const repRc = rtRc.endGcDomain();
    assert.equal(repRc.residual.length, 0, "rc_only Debug 域结束须拆边清理残余强环");
    assert.equal(repRc.cycleLeakDetected, true);
    assert.ok(rtRc.minorEvents.some((e) => e.kind === "GC_CYCLE_LEAK_DETECTED"));
    rtRc.exit(S);
  }
});

test("S2.4-3 ownArg 对 shared 值（String / gc）连带根本修复回归（FC-10，核对补充 #10，SOP §4.3）", () => {
  // 1) String 具名位置传给 own 形参：必须返回独立 StrV 副本（非 Loc）且底层计数加一，被调重赋不改写调用方
  {
    const rt = new Runtime(50_000);
    rt.enter();
    const raw = rt.string("hello", S);
    assert.ok(raw.sb.res !== null, "String 应持有底层 StrBuf 资源");
    assert.equal(raw.sb.res.rc, 1, "初始 String 底层计数应为 1");
    const s = rt.decl("s", raw, true, S);
    const ownedCopy = rt.ownArg(rt.place(s, S), S);
    assert.notEqual((ownedCopy as { k?: string })?.k, "loc", "FC-10：ownArg 对 shared String 具名位置不得原样返回 Loc");
    assert.equal((ownedCopy as { k?: string })?.k, "str", "FC-10：ownArg 对 shared String 应返回 StrV 副本");
    assert.equal(raw.sb.res.rc, 2, "FC-10：ownArg 复制后 String 底层计数须增至 2");
    // 模拟被调方将副本入 own 形参槽并重赋新值：释放副本（rc 2→1），调用方原绑定不受影响仍为 "hello"
    const calleeSlot = rt.decl("param_s", ownedCopy, true, S);
    rt.assign(calleeSlot, rt.string("zz", S), S);
    assert.equal(raw.sb.res.rc, 1, "被调方重赋 own 形参后应释放旧副本，调用方 String 计数回到 1");
    const callerVal = rt.val(rt.place(s, S), S) as { k?: string; sb?: { text: string } };
    assert.equal(callerVal.k, "str");
    assert.equal(callerVal.sb?.text, "hello", "被调方重赋 own 形参不得改写调用方绑定");
    // 作用域退出：calleeSlot("zz") 与 s("hello") 各释一次，零泄漏、零 DOUBLE_DROP
    rt.exit(S);
    assert.deepEqual(rt.leaks(), []);
  }
  // 2) gc 具名位置传给 own 形参：同样返回 GcRefV 副本（非 Loc）且 obj.rc 递增 1→2
  {
    const rt = new Runtime(50_000, { gcAuditMode: "off" });
    rt.enter();
    const g = rt.gcAlloc("Node", rt.int(7n, "i64"), S);
    assert.equal(g.obj.rc, 1);
    const gCell = rt.decl("g", g, true, S);
    const ownedGc = rt.ownArg(rt.place(gCell, S), S);
    assert.notEqual((ownedGc as { k?: string })?.k, "loc", "FC-10：ownArg 对 shared gc 具名位置不得原样返回 Loc");
    assert.equal((ownedGc as { k?: string })?.k, "gc", "FC-10：ownArg 对 shared gc 应返回 GcRefV 副本");
    assert.equal(g.obj.rc, 2, "FC-10：ownArg 复制后 gc rc 须增至 2");
    rt.gcRelease(ownedGc, S);
    assert.equal(g.obj.rc, 1, "释放副本后 gc rc 回到 1");
    rt.exit(S);
    assert.equal(rt.endGcDomain().residual.length, 0);
    assert.deepEqual(rt.leaks(), []);
  }
});

test("S2.5 gc_rt 隐式守卫原语单测（KA/KB/Reserve+gcUpgradeGuard/LIFO/回滚/gcKbReadMax/域结束残留断言）", () => {
  // 1) Reserve → gcUpgradeGuard 成功（单预订升级为独占写）与冲突（双读/预订升级失败不动状态、LIFO 释放零残留）
  {
    const rt = new Runtime(50_000, { gcKbReadMax: 2, gcAuditMode: "off" });
    rt.enter();
    const g = rt.gcAlloc("Box", rt.int(1n, "i64"), S);
    assert.equal((g.obj.flags & JN_GC_FLAG_ACCESSED) !== 0, false);

    // 单 Reserve：允许内层 Read（对应 g.items.push(g.items.len())），禁止内层 Write/写检查点
    const rsv = rt.gcEnterGuard(g, "Reserve", "rsv@1");
    assert.equal(g.obj.rc, 2);
    assert.equal((g.obj.flags & JN_GC_FLAG_ACCESSED) !== 0, true);
    assert.equal(rt.gcSnapshot().activeGuardCount, 1);
    assert.equal(rt.gcSnapshot().accessTableSize, 1);
    expectFault("RUNTIME_BORROW_VIOLATION", () => rt.gcWriteCheck(g, "w@1"));

    // 内层 Read 叠加并释放
    const innerR = rt.gcEnterGuard(g, "Read", "r@2");
    assert.equal(g.obj.rc, 3);
    assert.equal(rt.gcSnapshot().activeGuardCount, 2);
    // 此时 reads === 2，升级 Reserve 必报 RUNTIME_BORROW_VIOLATION 且不改状态
    const rsvLoc = rt.tmp(rsv, "rsvLoc");
    expectFault("RUNTIME_BORROW_VIOLATION", () => rt.gcUpgradeGuard(rsvLoc, "up_fail@2"));
    assert.equal(rsv.mode, "Reserve", "升级失败不得改写 guard.mode");
    assert.equal(g.obj.rc, 3, "升级失败不得改写 obj.rc");

    // 触顶 gcKbReadMax=2：第 3 个读守卫报 BORROW_COUNT_OVERFLOW 且回滚 KA
    expectFault("BORROW_COUNT_OVERFLOW", () => rt.gcEnterGuard(g, "Read", "r_ov@3"));
    assert.equal(g.obj.rc, 3, "BORROW_COUNT_OVERFLOW 必须同步回滚 KA");

    // 退出内层 Read → reads 回到 1 → 升级 Reserve 为 Write 成功
    rt.gcExitGuard(innerR, "r_exit@2");
    assert.equal(g.obj.rc, 2);
    rt.gcUpgradeGuard(rsvLoc, "up_ok@3");
    assert.equal(rsv.mode, "Write");
    expectFault("RUNTIME_BORROW_VIOLATION", () => rt.gcEnterGuard(g, "Read", "r_after_w"));
    assert.equal(g.obj.rc, 2, "写期间读冲突须同步回滚 KA");

    // 经 dropTempCell 释放 rsvLoc → 自动调用 gcExitGuard
    rt.dropTempCell(rsvLoc, "rsv_exit");
    assert.equal(rsv.released, true);
    assert.equal(g.obj.rc, 1);
    assert.equal((g.obj.flags & JN_GC_FLAG_ACCESSED) !== 0, false);
    assert.equal(rt.gcSnapshot().activeGuardCount, 0);
    assert.equal(rt.gcSnapshot().accessTableSize, 0);

    rt.gcRelease(g, S);
    const rep = rt.endGcDomain();
    assert.equal(rep.leakedGuards.length, 0);
    assert.equal(rep.residualAccessCount, 0);
    assert.equal(rep.residual.length, 0);
    rt.exit(S);
    assert.deepEqual(rt.leaks(), []);
  }

  // 2) Fail-Closed：非 LIFO 释放触发内部断言、重复释放报 DOUBLE_DROP、复制 gc_guard 触发内部断言、域结束残留守卫检出
  {
    const rt = new Runtime(50_000, { gcAuditMode: "off" });
    rt.enter();
    const g = rt.gcAlloc("Node", rt.int(9n, "i64"), S);
    const g1 = rt.gcEnterGuard(g, "Read", "g1");
    const g2 = rt.gcEnterGuard(g, "Read", "g2");
    assert.throws(() => rt.copy(g1, S), /隐式 gc 守卫不可复制/);
    assert.throws(() => rt.gcExitGuard(g1, "bad_order"), /LIFO/);
    rt.gcExitGuard(g2, "ok_g2");
    expectViolation("DOUBLE_DROP", () => rt.gcExitGuard(g2, "double_g2"));
    // 故意留 g1 不释放，验证 endGcDomain 检出 leakedGuards 与 residualAccessCount 且 closeGcDomain 清位
    const rep = rt.endGcDomain();
    assert.equal(rep.leakedGuards.length, 1, "域结束须报告 1 个未释放守卫");
    assert.equal(rep.residualAccessCount, 1, "域结束须报告 1 条残留访问登记");
    assert.equal((g.obj.flags & JN_GC_FLAG_ACCESSED) !== 0, false, "closeGcDomain 后须清除 ACCESSED 位");
    expectViolation("UAF", () => rt.gcExitGuard(g1, "after_close"));
    rt.exit(S);
  }
});

test("D321：ArenaGuardV 唯一解包入口（存活校验、KR 持有/释放、延迟释放与非 Arena 守卫隔离）", () => {
  const rt = new Runtime(50_000);
  rt.enter();

  const a = rt.arenaNew(rt.int(128n, "isize"), S);
  const aCell = rt.decl("a", a, true, S);
  const aLoc = rt.loc(aCell, [], S);
  const sStr = rt.call(aLoc, "alloc_str", [rt.literal("item")], S) as ArenaPtrV;
  const sStrCell = rt.decl("s", sStr, true, S);
  const sStrLoc = rt.loc(sStrCell, [], S);

  // 内层作用域持 arena str 读守卫
  rt.enter();
  const gStr = arenaOkVal(rt.arenaAccess("borrow_read_slice", "default_err", sStrLoc, {}, S)) as ArenaGuardV;
  const gCell = rt.decl("g", gStr, true, S);
  const gLoc = rt.loc(gCell, [], S);

  // 1) 同族判等：arena str 读守卫解包为 str 视图并判等
  assert.equal(rt.eq(gLoc, rt.literal("item"), S), true, "arena str 读守卫应等于同名字符串字面量");
  assert.equal(rt.eq(gLoc, rt.literal("other"), S), false, "arena str 读守卫应不等于异名字符串字面量");
  assert.equal(rt.eq(gLoc, gLoc, S), true, "双侧 arena str 读守卫判等应为 true");

  // 2) 判等后 KR 与 active_slice_reads 仍保持持有（未提前释放）
  const entry = atabOf(rt).entries[sStr.idx]!;
  assert.equal(entry.borrow, 1, "eq 之后 KR 必须仍为 1");
  assert.equal(gStr.header.activeSliceReads.length, 1, "eq 之后 active_slice_reads 必须仍为 1");

  // 3) FC-1：跨族比较与非 Arena 守卫（HandleGuardV）严禁放行
  assert.throws(() => rt.eq(gLoc, rt.int(1n, "i64"), S), TypeConfusion, "arena str 读守卫与 i64 比较仍须报 TypeConfusion");
  const arrCell = rt.decl("arr", rt.arr([rt.int(1n, "i64")]), true, S);
  const sliceView = rt.demote(rt.loc(arrCell, [], S), S);
  assert.throws(() => rt.eq(gLoc, sliceView, S), TypeConfusion, "arena str 读守卫与 []i64 视图比较仍须报 TypeConfusion");
  const hOwn = rt.newHandle("Node", mkNodeVal(rt, 1n), S);
  const hOwnCell = rt.decl("ho", hOwn, true, S);
  const hWeak = rt.call(rt.loc(hOwnCell, [], S), "weak", [], S);
  const hWeakCell = rt.decl("hw", hWeak, true, S);
  const hGuardRes = rt.call(rt.loc(hWeakCell, [], S), "get", [], S);
  assert.ok(hGuardRes !== null && typeof hGuardRes === "object" && "k" in hGuardRes && hGuardRes.k === "res" && hGuardRes.ok);
  const hGuardCell = rt.decl("hg", hGuardRes.v, true, S);
  assert.throws(() => rt.eq(rt.loc(hGuardCell, [], S), mkNodeVal(rt, 1n), S), TypeConfusion, "HandleGuardV 不得经 unwrapArenaGuard 隐式解包");

  // 4) 延迟释放与退出作用域释放 KR + 守卫释放后再读触发 UAF（FC-2 / FC-3）
  rt.dropCell(aCell, S);
  assert.equal(entry.pending, true, "有存活读者时 drop arena 应进入 pending 延迟释放");
  assert.equal(rt.eq(gLoc, rt.literal("item"), S), true, "pendingFree 期间存活守卫仍可正常判等");

  rt.exit(S); // 释放 gCell（以及 hGuardCell、hOwnCell、arrCell）
  assert.equal(entry.borrow, 0, "作用域退出后 KR 必须归 0");
  assert.equal(gStr.header.activeSliceReads.length, 0, "作用域退出后 active_slice_reads 必须清空");
  assert.equal(gStr.res.live, false, "作用域退出后守卫资源应释放");
  expectViolation("UAF", () => rt.eq(gStr, rt.literal("item"), S));

  rt.exit(S);
  assert.deepEqual(rt.leaks(), [], "退出后零资源泄漏");
});

test("D321（FC-2）：arena 存活、守卫释放后 rt.eq 必触发 !v.res.live UAF（视图守卫与单对象守卫）", () => {
  const rt = new Runtime(50_000);
  rt.enter();

  const a = rt.arenaNew(rt.int(256n, "isize"), S);
  const aCell = rt.decl("a", a, true, S);
  const aLoc = rt.loc(aCell, [], S);

  // 1) 视图守卫（arena str，view !== null）：守卫退出作用域而 arena 与底层块仍存活
  const sStr = rt.call(aLoc, "alloc_str", [rt.literal("item")], S) as ArenaPtrV;
  const sStrCell = rt.decl("s", sStr, true, S);
  const sStrLoc = rt.loc(sStrCell, [], S);
  rt.enter();
  const gStr = arenaOkVal(rt.arenaAccess("borrow_read_slice", "default_err", sStrLoc, {}, S)) as ArenaGuardV;
  rt.decl("gs", gStr, true, S);
  assert.ok(gStr.view !== null, "arena str 读守卫应带 view");
  assert.equal(rt.eq(gStr, rt.literal("item"), S), true, "存活期内 arena str 读守卫判等应为 true");
  rt.exit(S); // 仅释放守卫，arena 保持存活

  const entry = atabOf(rt).entries[sStr.idx]!;
  assert.equal(entry.pending, false, "arena 未析构，不应进入 pending");
  assert.equal(entry.borrow, 0, "守卫释放后 KR 应归 0");
  assert.equal(gStr.res.live, false, "视图守卫资源应已释放");
  assert.equal(gStr.view.arenaChunk?.freed, false, "底层块必须仍存活，确保由 !v.res.live 而非 freed 触发");
  assert.throws(
    () => rt.eq(gStr, rt.literal("item"), S),
    (e: unknown) => e instanceof Violation && e.kind === "UAF" && e.message.includes("读/写守卫"),
    "视图守卫释放后调 rt.eq 须由 !v.res.live 抛 Violation(UAF) 且消息含“读/写守卫”",
  );

  // 2) 单对象守卫（arena Node，view === null）：守卫退出作用域而 arena 仍存活
  const pObj = rt.arenaAllocObj(aLoc, "Node", mkNodeVal(rt, 42n), S) as ArenaPtrV;
  const pObjCell = rt.decl("p", pObj, true, S);
  const pObjLoc = rt.loc(pObjCell, [], S);
  rt.enter();
  const gObj = arenaOkVal(rt.arenaAccess("borrow_read_obj", "default_err", pObjLoc, {}, S)) as ArenaGuardV;
  rt.decl("go", gObj, true, S);
  assert.equal(gObj.view, null, "单对象读守卫的 view 应为 null");
  assert.equal(rt.eq(gObj, mkNodeVal(rt, 42n), S), true, "存活期内单对象读守卫判等应为 true");
  rt.exit(S); // 仅释放守卫，arena 保持存活

  assert.equal(entry.pending, false, "arena 仍存活，不应进入 pending");
  assert.equal(entry.borrow, 0, "单对象守卫释放后 KR 应归 0");
  assert.equal(gObj.res.live, false, "单对象守卫资源应已释放");
  assert.throws(
    () => rt.eq(gObj, mkNodeVal(rt, 42n), S),
    (e: unknown) => e instanceof Violation && e.kind === "UAF" && e.message.includes("读/写守卫"),
    "单对象守卫释放后调 rt.eq 须由 !v.res.live 抛 Violation(UAF) 且消息含“读/写守卫”",
  );

  rt.exit(S);
  assert.deepEqual(rt.leaks(), [], "退出后零资源泄漏");
});

test("D322：arena 族字典无 typeQuery 兜底布局与存储类（与 type_id.ts 对齐，绝不误当拥有者）", () => {
  const rt = new Runtime(50_000);
  rt.enter();

  const dNode = rt.dictOfType("Node", S);
  const dI64 = rt.dictOfType("i64", S);
  const dStr = rt.dictOfType("str", S);
  const dSlice = rt.dictOfInst("[]", [dI64], S);

  const cases = [
    { d: rt.dictOfInst("arena", [dNode], S), name: "arena<Node>", size: 16n },
    { d: rt.dictOfInst("arena(mut)", [dNode], S), name: "arena(mut)<Node>", size: 16n },
    { d: rt.dictOfInst("arena", [dStr], S), name: "arena<str>", size: 24n },
    { d: rt.dictOfInst("arena", [dSlice], S), name: "arena<[]<i64>>", size: 24n },
    { d: rt.dictOfInst("arena(mut)", [dSlice], S), name: "arena(mut)<[]<i64>>", size: 24n },
  ];
  for (const c of cases) {
    assert.equal(c.d.name, c.name);
    assert.equal(c.d.size, c.size, `${c.name} 兜底 size 须与 evalLayout 一致`);
    assert.equal(c.d.align, 8n, `${c.name} 兜底 align 须为 8`);
    assert.equal(c.d.trivialCopy, true, `${c.name} 须为 trivialCopy`);
    assert.equal(c.d.needsDrop, false, `${c.name} 须为 !needsDrop`);
  }

  // valueStorage 路径：从 ArenaPtrV 实例构造字典亦须 trivialCopy=true, needsDrop=false
  const a = rt.arenaNew(rt.int(128n, "isize"), S);
  const aCell = rt.decl("a", a, true, S);
  const p = rt.arenaAllocObj(rt.loc(aCell, [], S), "Node", mkNodeVal(rt, 7n), S);
  const dv = rt.dictOf(p, S, null, "arena<Node>");
  assert.equal(dv.trivialCopy, true, "ArenaPtrV 值字典须为 trivialCopy");
  assert.equal(dv.needsDrop, false, "ArenaPtrV 值字典须为 !needsDrop");

  rt.exit(S);
  assert.deepEqual(rt.leaks(), []);
});

// ============================================================================
// S2.6-2b：jrt 审计模式、JRT-INV-1 重构、共用标记/拆边引擎、黄金事件流 v1 与 B2 24 向量回放
// ============================================================================

test("S2.6 形式化审计向量回放：gc_cycle_audit_cases.json 全部 24 条（GCA-01～GCA-24，0 跳过）", () => {
  interface VecGcObj {
    readonly id: string;
    readonly rc: number;
    readonly gcEdges: readonly string[];
  }
  interface VecBox {
    readonly id: string;
    readonly owner: { readonly kind: "gcObj" | "box" | "stackComp" | "handle"; readonly id: string };
    readonly gcEdges: readonly string[];
  }
  interface VecHandle {
    readonly id: string;
    readonly state: "live" | "deferred";
    readonly owner: { readonly kind: "gcObj" | "stackComp"; readonly id: string } | null;
    readonly guardCount: number;
    readonly gcEdges: readonly string[];
  }
  interface VecShadow {
    readonly id: string;
    readonly target: string | null;
    readonly rooted: boolean;
  }
  interface VecComp {
    readonly id: string;
    readonly rooted: boolean;
    readonly gcEdges: readonly string[];
  }
  type VecVariant =
    | { readonly kind: "full" }
    | { readonly kind: "omit_shadow_root"; readonly targetId: string }
    | { readonly kind: "omit_composite_root"; readonly targetId: string }
    | { readonly kind: "omit_deferred_handles" }
    | { readonly kind: "omit_all_handles" }
    | { readonly kind: "omit_box_penetration" }
    | { readonly kind: "overmark"; readonly extraMarked: readonly string[] };
  type VecExitItem =
    | { readonly kind: "res_hook"; readonly triggersSweep: boolean; readonly readTarget: string | null }
    | { readonly kind: "shadow_var"; readonly slotId: string }
    | {
        readonly kind: "comp_var";
        readonly compId: string;
        readonly fields: readonly (
          | { readonly kind: "hook_field"; readonly triggersSweep: boolean; readonly readTarget: string | null }
          | { readonly kind: "gc_field"; readonly target: string }
        )[];
      };
  interface VecCase {
    readonly id: string;
    readonly category: string;
    readonly description: string;
    readonly graph: {
      readonly gcObjs: readonly VecGcObj[];
      readonly uniqueBoxes: readonly VecBox[];
      readonly handleSlots: readonly VecHandle[];
      readonly shadowRoots: readonly VecShadow[];
      readonly compositeRoots: readonly VecComp[];
    };
    readonly auditorVariant: VecVariant;
    readonly exitOrder: "none" | "dropThenUnroot" | "bulkUnrootThenDrop" | "unrootBeforeDrop";
    readonly exitPlan: readonly VecExitItem[];
    readonly expected: {
      readonly marked: readonly string[];
      readonly unmarked: readonly string[];
      readonly objects: readonly {
        readonly id: string;
        readonly marked: boolean;
        readonly rc: number;
        readonly internalInDeg: number;
        readonly balanced: boolean;
      }[];
      readonly allBalanced: boolean;
      readonly unreachableClean: boolean;
      readonly uEmpty: boolean;
      readonly allMarkedReachable: boolean;
      readonly verdict: string;
      readonly imbalanced: readonly string[];
      readonly survivingMinRcAfterDetach: number;
      readonly scopeFaults: readonly string[];
      readonly noPrematureWhiteSweep: boolean;
    };
  }
  interface VecFile {
    readonly schemaVersion: number;
    readonly caseCount: number;
    readonly cases: readonly VecCase[];
  }

  const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
  const vecPath = join(repoRoot, "formal", "vectors", "gc_cycle_audit_cases.json");
  const vec = JSON.parse(readFileSync(vecPath, "utf8")) as VecFile;
  assert.equal(vec.schemaVersion, 1, "gc_cycle_audit_cases.json schemaVersion 须为 1");
  assert.equal(vec.caseCount, 24, "gc_cycle_audit_cases.json caseCount 须为 24");
  assert.equal(vec.cases.length, 24, "gc_cycle_audit_cases.json cases.length 须为 24");

  const buildGraph = (vc: VecCase) => {
    const rt = new Runtime(100_000, { gcAuditMode: "off" });
    rt.enter();
    const site = vc.id;

    // 1: gc_ref(nullable=true), 2: Vec<gc_ref>, 3: BoxPayload(rec { edges: Vec<gc_ref>, boxes: Vec<heap BoxPayload> })
    // 4: heap_box(3), 5: Vec<heap_box(3)>, 6: GcNode(rec { edges: Vec<gc_ref>, boxes: Vec<heap_box(3)> })
    rt.defineGcType(1, { kind: "gc_ref", nullable: true });
    rt.defineGcType(2, { kind: "whitebox", container: "Vec", elemIdx: 1 });
    rt.defineGcType(3, {
      kind: "struct",
      typeKey: "VecBoxPayload",
      fields: [
        { name: "edges", descIdx: 2 },
        { name: "boxes", descIdx: 5 },
      ],
    });
    rt.defineGcType(4, { kind: "heap_box", innerIdx: 3 });
    rt.defineGcType(5, { kind: "whitebox", container: "Vec", elemIdx: 4 });
    rt.defineGcType(6, {
      kind: "struct",
      typeKey: "VecNode",
      fields: [
        { name: "edges", descIdx: 2 },
        { name: "boxes", descIdx: 5 },
      ],
    });

    const mkHolderRec = (typeName: string): Rec =>
      rt.rec(typeName, { edges: rt.vec("GcNode", site), boxes: rt.vec("BoxPayload", site) }, site);

    // 1) 创建所有 GcObj（初始各持 1 份临时强引用，连边结束后统一释放临时句柄）
    const gcRefs = new Map<string, GcRefV>();
    const idByObj = new Map<GcObj, string>();
    const tempInitRefs: GcRefV[] = [];
    for (const g of vc.graph.gcObjs) {
      const ref = rt.gcAlloc("VecNode", mkHolderRec("VecNode"), site, null, 6);
      gcRefs.set(g.id, ref);
      idByObj.set(ref.obj, g.id);
      tempInitRefs.push(ref);
    }

    // 2) 创建所有 Box（含嵌套 box -> box，先造 Rec 再按归属挂载）
    const boxMap = new Map<string, Box>();
    for (const b of vc.graph.uniqueBoxes) {
      const payload = mkHolderRec("VecBoxPayload");
      for (const dstId of b.gcEdges) {
        const dst = gcRefs.get(dstId)!;
        rt.push(payload.f.edges, rt.gcRetain(dst, site), site);
      }
      boxMap.set(b.id, rt.box("VecBoxPayload", payload, site, null, 3));
    }

    // 挂载 box -> box（从子向父先连好内部容器）
    for (const b of vc.graph.uniqueBoxes) {
      if (b.owner.kind === "box") {
        const parentBox = boxMap.get(b.owner.id)!;
        const parentRec = parentBox.cell.value as Rec;
        rt.push(parentRec.f.boxes, boxMap.get(b.id)!, site);
      }
    }

    // 3) 写入 GcObj 的直接出边与所拥有 Box
    for (const g of vc.graph.gcObjs) {
      const obj = gcRefs.get(g.id)!.obj;
      const rec = obj.cell.value as Rec;
      for (const dstId of g.gcEdges) {
        rt.push(rec.f.edges, rt.gcRetain(gcRefs.get(dstId)!, site), site);
      }
    }
    for (const b of vc.graph.uniqueBoxes) {
      if (b.owner.kind === "gcObj") {
        const rec = gcRefs.get(b.owner.id)!.obj.cell.value as Rec;
        rt.push(rec.f.boxes, boxMap.get(b.id)!, site);
      }
    }

    // 4) 构造影子帧与 rt.scopes 中同步的 owned=true Cell（绑定 boundCells）
    const shadowCount = vc.graph.shadowRoots.length;
    const shadowNames = vc.graph.shadowRoots.map((s) => s.id);
    const sf = shadowCount > 0 ? rt.gcShadowPush(`vec_${vc.id}`, shadowCount, shadowNames, site) : null;
    const shadowSlotIdxById = new Map<string, number>();
    const shadowCellById = new Map<string, Cell>();
    for (let i = 0; i < vc.graph.shadowRoots.length; i++) {
      const sr = vc.graph.shadowRoots[i]!;
      shadowSlotIdxById.set(sr.id, i);
      const val: Value = sr.target !== null ? rt.gcRetain(gcRefs.get(sr.target)!, site) : null;
      const cell = rt.decl(sr.id, val, true, site);
      shadowCellById.set(sr.id, cell);
      if (sf !== null && sr.rooted && val !== null) {
        rt.gcShadowSet(sf, i, val, site);
        rt.gcShadowBindCell(sf, i, cell, site);
      }
    }

    // 5) 构造栈复合根与 rt.scopes 中同步的 owned=true Cell
    const compRootById = new Map<string, ReturnType<Runtime["gcCompLink"]>>();
    const compCellById = new Map<string, Cell>();
    for (const cr of vc.graph.compositeRoots) {
      const rec = mkHolderRec("VecNode");
      for (const dstId of cr.gcEdges) {
        rt.push(rec.f.edges, rt.gcRetain(gcRefs.get(dstId)!, site), site);
      }
      for (const b of vc.graph.uniqueBoxes) {
        if (b.owner.kind === "stackComp" && b.owner.id === cr.id) {
          rt.push(rec.f.boxes, boxMap.get(b.id)!, site);
        }
      }
      const cell = rt.decl(cr.id, rec, true, site);
      compCellById.set(cr.id, cell);
      if (cr.rooted) {
        compRootById.set(cr.id, rt.gcCompLink(cell, 6, "stack_local", cr.id, site));
      }
    }

    // 6) 构造句柄表项（Live / Deferred），载荷登记 gcTypeIdx = 6
    const deferredGuards: Cell[] = [];
    for (const hs of vc.graph.handleSlots) {
      const rec = mkHolderRec("VecNode");
      for (const dstId of hs.gcEdges) {
        rt.push(rec.f.edges, rt.gcRetain(gcRefs.get(dstId)!, site), site);
      }
      for (const b of vc.graph.uniqueBoxes) {
        if (b.owner.kind === "handle" && b.owner.id === hs.id) {
          rt.push(rec.f.boxes, boxMap.get(b.id)!, site);
        }
      }
      const h = rt.newHandle("VecNode", rec, site, null, 6);
      if (hs.state === "deferred") {
        // 借出 guardCount 个读 guard，再析构主柄进入 Deferred
        const hCell = rt.decl(`__tmp_${hs.id}`, h, true, site);
        const hLoc = rt.loc(hCell, [], site);
        const gCount = Math.max(1, hs.guardCount);
        for (let k = 0; k < gCount; k++) {
          const gRes = rt.call(hLoc, "get", [], site);
          assert.ok(gRes !== null && typeof gRes === "object" && "k" in gRes && gRes.k === "res" && gRes.ok);
          const gCell = rt.decl(`__guard_${hs.id}_${k}`, gRes.v, true, site);
          deferredGuards.push(gCell);
        }
        rt.dropCell(hCell, site);
      } else if (hs.owner?.kind === "gcObj") {
        // 主柄存放在 GcObj 内（不进栈）
        const ownerRec = gcRefs.get(hs.owner.id)!.obj.cell.value as Rec;
        ownerRec.f[`__h_${hs.id}`] = h;
      } else {
        rt.decl(`__h_${hs.id}`, h, true, site);
      }
    }

    // 7) 释放构图期临时强引用（全部边已就位，rc 此时严格等于向量预期 rc）
    for (const ref of tempInitRefs) {
      rt.gcRelease(ref, site);
    }

    // 验证每个 GcObj.rc 与向量声明完全一致
    for (const g of vc.graph.gcObjs) {
      assert.equal(gcRefs.get(g.id)!.obj.rc, g.rc, `${vc.id}: 构图后 ${g.id}.rc 须等于 ${g.rc}`);
    }

    return { rt, gcRefs, idByObj, sf, shadowSlotIdxById, shadowCellById, compRootById, compCellById, deferredGuards };
  };

  let replayed = 0;
  for (const vc of vec.cases) {
    replayed += 1;
    const g = buildGraph(vc);
    const { rt, gcRefs, idByObj, sf, shadowSlotIdxById, compRootById } = g;

    // 构造变体注入过滤器
    let filter: GcTraceFilter | undefined;
    switch (vc.auditorVariant.kind) {
      case "full":
        filter = undefined;
        break;
      case "omit_shadow_root": {
        const omitIdx = shadowSlotIdxById.get(vc.auditorVariant.targetId)!;
        filter = { omitShadowSlot: (frame, idx) => frame === sf && idx === omitIdx };
        break;
      }
      case "omit_composite_root": {
        const omitRoot = compRootById.get(vc.auditorVariant.targetId)!;
        filter = { omitCompositeRoot: (r) => r === omitRoot };
        break;
      }
      case "omit_deferred_handles":
        filter = { omitDeferredHandles: true };
        break;
      case "omit_all_handles":
        filter = { omitAllHandles: true };
        break;
      case "omit_box_penetration":
        filter = { omitBoxPenetration: true };
        break;
      case "overmark": {
        const extras = vc.auditorVariant.extraMarked.map((id) => gcRefs.get(id)!.obj);
        filter = { extraMarked: extras };
        break;
      }
    }

    const snap = rt.gcAuditSnapshot(vc.id, filter);
    const toIds = (objs: readonly GcObj[]): string[] => objs.map((o) => idByObj.get(o)!);

    assert.deepEqual(toIds(snap.marked), vc.expected.marked, `${vc.id}: marked 不符`);
    assert.deepEqual(toIds(snap.unmarked), vc.expected.unmarked, `${vc.id}: unmarked 不符`);
    assert.deepEqual(
      snap.objects.map((o) => ({
        id: idByObj.get(o.obj)!,
        marked: o.marked,
        rc: o.rc,
        internalInDeg: o.internalInDeg,
        balanced: o.balanced,
      })),
      vc.expected.objects,
      `${vc.id}: objects 不符`,
    );
    assert.equal(snap.allBalanced, vc.expected.allBalanced, `${vc.id}: allBalanced 不符`);
    assert.equal(snap.unreachableClean, vc.expected.unreachableClean, `${vc.id}: unreachableClean 不符`);
    assert.equal(snap.uEmpty, vc.expected.uEmpty, `${vc.id}: uEmpty 不符`);
    assert.equal(snap.allMarkedReachable, vc.expected.allMarkedReachable, `${vc.id}: allMarkedReachable 不符`);
    assert.equal(snap.verdict, vc.expected.verdict, `${vc.id}: verdict 不符`);
    assert.deepEqual(toIds(snap.imbalanced), vc.expected.imbalanced, `${vc.id}: imbalanced 不符`);
    assert.equal(
      snap.survivingMinRcAfterDetach,
      vc.expected.survivingMinRcAfterDetach,
      `${vc.id}: survivingMinRcAfterDetach 不符`,
    );

    // 退出序向量（GCA-21～GCA-23）
    if (vc.exitOrder !== "none") {
      const faults: string[] = [];
      let noPrematureWhiteSweep = true;
      const runHookSweepCheck = (readTargetId: string | null) => {
        const dom = rt.getGcDomainForTest();
        const { marked } = gcMarkFromRoots(rt.getGcHostForTest(), dom, { clearMarksAfter: true, site: `${vc.id}#hook` });
        // 检查哪些活对象未被标记（将落入白集被清扫）
        for (const o of [...dom.liveObjs]) {
          if (!marked.has(o)) {
            noPrematureWhiteSweep = false;
            // 模拟提前白集清扫：将 o 置 DEAD 并移出 liveObjs
            o.flags |= JN_GC_FLAG_DEAD;
            dom.liveObjs.delete(o);
          }
        }
        if (readTargetId !== null) {
          const targetObj = gcRefs.get(readTargetId)!.obj;
          if ((targetObj.flags & JN_GC_FLAG_DEAD) !== 0 || !dom.liveObjs.has(targetObj)) {
            faults.push(`use_after_free:${readTargetId}`);
          }
        }
      };

      if (vc.exitOrder === "dropThenUnroot") {
        // GCA-21：真实走 rt.exit(site)，挂载带钩子的 Res 作为后声明变量（先析构），s0 仍在作用域中
        rt.defineType("ExitHookRes", {
          fields: [],
          hook: () => {
            const hookItem = vc.exitPlan.find((x) => x.kind === "res_hook");
            if (hookItem !== undefined && hookItem.kind === "res_hook" && hookItem.triggersSweep) {
              runHookSweepCheck(hookItem.readTarget);
            }
          },
        });
        rt.decl("r", rt.rec("ExitHookRes", {}, `${vc.id}#r`), true, `${vc.id}#r`);
        try {
          rt.exit(`${vc.id}#exit`);
        } catch (err) {
          if (err instanceof Violation && err.kind === "DOUBLE_DROP") {
            const targetId = vc.graph.gcObjs[0]?.id ?? "gc0";
            faults.push(`double_free:${targetId}`);
          } else {
            throw err;
          }
        }
      } else if (vc.exitOrder === "bulkUnrootThenDrop") {
        // GCA-22：先批量摘除全部根，再执行退出计划
        if (sf !== null) {
          for (let i = 0; i < sf.count; i++) sf.slots[i] = null;
        }
        for (const r of compRootById.values()) rt.gcCompUnlink(r, `${vc.id}#bulk`);
        for (const item of vc.exitPlan) {
          if (item.kind === "res_hook" && item.triggersSweep) {
            runHookSweepCheck(item.readTarget);
          } else if (item.kind === "shadow_var") {
            const cell = g.shadowCellById.get(item.slotId)!;
            try {
              rt.dropCell(cell, `${vc.id}#drop`);
            } catch (err) {
              if (err instanceof Violation && err.kind === "DOUBLE_DROP") {
                const targetId = vc.graph.shadowRoots.find((s) => s.id === item.slotId)?.target ?? "gc0";
                faults.push(`double_free:${targetId}`);
              } else {
                throw err;
              }
            }
          }
        }
      } else if (vc.exitOrder === "unrootBeforeDrop") {
        // GCA-23：单复合变量先摘复合根，再按逆序先跑钩子字段后析构 gc 字段
        for (const item of vc.exitPlan) {
          if (item.kind === "comp_var") {
            const r = compRootById.get(item.compId);
            if (r !== undefined) rt.gcCompUnlink(r, `${vc.id}#unroot`);
            const cCell = g.compCellById.get(item.compId)!;
            for (const f of item.fields) {
              if (f.kind === "hook_field" && f.triggersSweep) {
                runHookSweepCheck(f.readTarget);
              } else if (f.kind === "gc_field") {
                try {
                  rt.dropCell(cCell, `${vc.id}#drop`);
                } catch (err) {
                  if (err instanceof Violation && err.kind === "DOUBLE_DROP") {
                    faults.push(`double_free:${f.target}`);
                  } else {
                    throw err;
                  }
                }
              }
            }
          }
        }
      }
      assert.deepEqual(faults, vc.expected.scopeFaults, `${vc.id}: scopeFaults 不符`);
      assert.equal(noPrematureWhiteSweep, vc.expected.noPrematureWhiteSweep, `${vc.id}: noPrematureWhiteSweep 不符`);
    }

    rt.closeGcDomain();
  }
  assert.equal(replayed, 24, "必须回放全部 24 条 B2 审计向量（0 跳过）");
});

test("S2.6 设计卡 §7.2 第 ⑳ 格：四类析构钩子静止安全点正例（stress 模式 0 报告，JRT-INV-1 零误报）", () => {
  // 公共辅助：在钩子内部触发一次 gc 分配（stress 模式下立即执行 FC-17 + 四项独立审计）
  const setupCommonTypes = (rt: Runtime) => {
    rt.defineGcType(1, { kind: "gc_ref", nullable: true });
    rt.defineGcType(2, { kind: "struct", typeKey: "Holder", fields: [{ name: "g", descIdx: 1 }] });
    rt.defineGcType(3, { kind: "struct", typeKey: "Inner", fields: [{ name: "h", descIdx: 1 }] });
    rt.defineGcType(4, { kind: "struct", typeKey: "Outer", fields: [{ name: "inner", descIdx: 3 }] });
  };

  // 正例 ①：作用域退出时前序变量 a: gc Node 与本复合变量 g: gc Node 均仍在根中，钩子内分配 0 报告
  {
    const rt = new Runtime(100_000, { gcAuditMode: "stress" });
    setupCommonTypes(rt);
    let hookRan = 0;
    rt.defineType("HookRes", {
      fields: [],
      hook: () => {
        hookRan++;
        rt.enter();
        const tmp = rt.gcAlloc("Node", rt.int(99n, "i64"), "hook1", null, 0);
        rt.dropValue(tmp, "hook1");
        rt.exit("hook1");
      },
    });
    rt.defineType("Holder", { fields: ["g", "f"], hook: null });
    rt.enter();
    const sf = rt.gcShadowPush("pos1", 1, ["a"], S);
    const aRef = rt.gcAlloc("Node", rt.int(1n, "i64"), S, null, 0);
    const aCell = rt.decl("a", aRef, true, S);
    rt.gcShadowSet(sf, 0, aRef, S);
    rt.gcShadowBindCell(sf, 0, aCell, S);

    const gRef = rt.gcAlloc("Node", rt.int(2n, "i64"), S, null, 0);
    const holder = rt.rec("Holder", { g: gRef, f: rt.rec("HookRes", {}, S) }, S);
    const hCell = rt.decl("h", holder, true, S);
    rt.gcCompLink(hCell, 2, "stack_local", "h", S);

    rt.exit(S);
    rt.gcShadowPop(sf, S);
    assert.equal(hookRan, 1);
    assert.ok(rt.getGcDomainForTest().auditStats.safepointChecks >= 1, "正例 ① 须触发安全点审计");
    const rep = rt.endGcDomain();
    assert.equal(rep.residual.length, 0);
    assert.deepEqual(rt.leaks(), []);
  }

  // 正例 ②：tend 语句临时析构钩子内分配 gc（前序临时 gc 仍在 temps 与影子槽中，0 报告）
  {
    const rt = new Runtime(100_000, { gcAuditMode: "stress" });
    setupCommonTypes(rt);
    let hookRan = 0;
    rt.defineType("HookRes", {
      fields: [],
      hook: () => {
        hookRan++;
        const tmp = rt.gcAlloc("Node", rt.int(88n, "i64"), "hook2", null, 0);
        rt.dropValue(tmp, "hook2");
      },
    });
    rt.enter();
    const sf = rt.gcShadowPush("pos2", 1, ["t0"], S);
    const mark = rt.tmark();
    const gRef = rt.gcAlloc("Node", rt.int(10n, "i64"), S, null, 0);
    const t0Loc = rt.tmp(gRef, S);
    rt.gcShadowSet(sf, 0, gRef, S);
    rt.gcShadowBindCell(sf, 0, t0Loc.cell, S);
    rt.tmp(rt.rec("HookRes", {}, S), S);

    rt.tend(mark, S);
    rt.exit(S);
    rt.gcShadowPop(sf, S);
    assert.equal(hookRan, 1);
    assert.ok(rt.getGcDomainForTest().auditStats.safepointChecks >= 1, "正例 ② 须触发安全点审计");
    assert.equal(rt.endGcDomain().residual.length, 0);
    assert.deepEqual(rt.leaks(), []);
  }

  // 正例 ③：assign 覆写含 gc 复合旧值，旧值钩子内分配 gc（inFlightOwners + 瞬态复合根双轨保活，0 报告）
  {
    const rt = new Runtime(100_000, { gcAuditMode: "stress" });
    setupCommonTypes(rt);
    let hookRan = 0;
    rt.defineType("HookRes", {
      fields: [],
      hook: () => {
        hookRan++;
        const tmp = rt.gcAlloc("Node", rt.int(77n, "i64"), "hook3", null, 0);
        rt.dropValue(tmp, "hook3");
      },
    });
    rt.defineType("Holder", { fields: ["g", "f"], hook: null });
    rt.enter();
    const g1 = rt.gcAlloc("Node", rt.int(1n, "i64"), S, null, 0);
    const hCell = rt.decl("h", rt.rec("Holder", { g: g1, f: rt.rec("HookRes", {}, S) }, S), true, S);
    rt.gcCompLink(hCell, 2, "stack_local", "h", S);

    const g2 = rt.gcAlloc("Node", rt.int(2n, "i64"), S, null, 0);
    const nextHolder = rt.rec("Holder", { g: g2, f: rt.rec("HookRes", {}, S) }, S);
    rt.assign(hCell, nextHolder, S);
    assert.equal(hookRan, 1, "assign 覆写旧值时钩子须运行");
    rt.exit(S);
    assert.equal(hookRan, 2, "退出时新值钩子须运行");
    assert.ok(rt.getGcDomainForTest().auditStats.safepointChecks >= 2, "正例 ③ 须触发安全点审计");
    assert.equal(rt.endGcDomain().residual.length, 0);
    assert.deepEqual(rt.leaks(), []);
  }

  // 正例 ④：嵌套复合结构体 Outer { inner: Inner { h: gc Node, f2: HookRes }, f1: HookRes } 部分析构（机制 4）
  {
    const rt = new Runtime(100_000, { gcAuditMode: "stress" });
    setupCommonTypes(rt);
    let hookRan = 0;
    rt.defineType("HookRes", {
      fields: [],
      hook: () => {
        hookRan++;
        const tmp = rt.gcAlloc("Node", rt.int(66n, "i64"), "hook4", null, 0);
        rt.dropValue(tmp, "hook4");
      },
    });
    rt.defineType("Inner", { fields: ["h", "f2"], hook: null });
    rt.defineType("Outer", { fields: ["inner", "f1"], hook: null });
    rt.enter();
    const hRef = rt.gcAlloc("Node", rt.int(42n, "i64"), S, null, 0);
    const inner = rt.rec("Inner", { h: hRef, f2: rt.rec("HookRes", {}, S) }, S);
    const outer = rt.rec("Outer", { inner, f1: rt.rec("HookRes", {}, S) }, S);
    const oCell = rt.decl("o", outer, true, S);
    rt.gcCompLink(oCell, 4, "stack_local", "o", S);

    rt.exit(S);
    assert.equal(hookRan, 2, "f1 与 f2 两个钩子都须按逆序运行");
    assert.ok(rt.getGcDomainForTest().auditStats.safepointChecks >= 2, "正例 ④ 须触发安全点审计");
    assert.equal(rt.endGcDomain().residual.length, 0);
    assert.deepEqual(rt.leaks(), []);
  }
});

test("S2.6 真实 .jn 程序守恒校验（gcTruthCheckOnly：S2.4-3 / S2.5 语料全静止安全点 FC-17 零失配）", () => {
  const runCheckedTruth = (src: string, file: string, fnName: string, expectKind: "pass" | "fault" = "pass") => {
    const verdict = checkerVerdict({
      id: file,
      corpus: "spec_corpus",
      files: [{ name: file, text: src }],
      knownGap: false,
    });
    assert.equal(
      verdict.verdict,
      "accepted",
      `${file} 须通过 jenny check 零诊断前置校验，实得 ${verdict.verdict} [${verdict.codes.join(", ")}]`,
    );
    const ld = load(verdict.asts.map((ast) => ({ file: ast.span.file, ast })), 1_000_000, null, { gcTruthCheckOnly: true });
    assert.deepEqual(ld.unsupported, [], `${file} 不应含不支持的构造`);
    const f = ld.fns[fnName];
    assert.ok(f !== undefined, `${file} 找不到函数 ${fnName}`);
    const out = runOne(ld, fnName, () => f());
    assert.equal(out.kind, expectKind, `${file}.${fnName} 期望 ${expectKind}，实得 ${out.kind}: ${out.detail}`);
    assert.ok(ld.rt.getGcDomainForTest().auditStats.safepointChecks > 0, `${file}.${fnName} 须至少触发 1 次 FC-17 守恒校验`);
  };

  // 1) S2.4-3 基础分配与复合宿主传参
  runCheckedTruth(
    `
struct Node { x: i64 }
struct Holder { g: gc Node }
fn touch(h: Holder) -> i64 { return h.g.x }
fn main() -> i64 {
  val a: gc Node = new gc Node { x: 10 }
  val h: Holder = Holder { g: new gc Node { x: 42 } }
  return a.x + touch(h)
}
`,
    "truth_s24_nominal.jn",
    "main",
  );

  // 2) S2.4-3 原位覆写 *g = rhs + weak C15
  runCheckedTruth(
    `
struct Cell2 { v: i64 }
fn main() -> i64 {
  val g1: gc Cell2 = new gc Cell2 { v: 10 }
  val g2: gc Cell2 = g1
  val w: gc(weak) Cell2 = g1.weak()
  *g1 = Cell2 { v: 99 }
  val g3: gc Cell2 = new gc Cell2 { v: 1 }
  if w.is_alive() { return g2.v + g3.v }
  return 0
}
`,
    "truth_s24_overwrite_weak.jn",
    "main",
  );

  // 3) S2.4-3 gc fn 捕获与 gc dyn 擦除
  runCheckedTruth(
    `
trait Show { fn show(self) -> i64 }
struct Btn { v: i64 }
impl Show for Btn { fn show(self) -> i64 { return self.v } }
fn main() -> i64 {
  val b: gc Btn = new gc Btn { v: 41 }
  val cb: gc fn(i64) -> i64 = new gc fn[copy b](k: i64) -> i64 { return b.v + k }
  val d: gc dyn Show = b
  val b2: gc Btn = new gc Btn { v: 2 }
  return cb(1) + d.show() + b2.v
}
`,
    "truth_s24_fn_dyn.jn",
    "main",
  );

  // 4) S2.4-3 Vec<gc Node> for 脱糖 + clearVec + truncateVec
  runCheckedTruth(
    `
struct Node { v: i64 }
struct Holder { nodes: Vec<gc Node> }
fn main() -> i64 {
  var nds: Vec<gc Node> = Vec.new()
  nds.push(new gc Node { v: 10 })
  nds.push(new gc Node { v: 20 })
  nds.push(new gc Node { v: 30 })
  nds.truncate(2)
  val h1: gc Holder = new gc Holder { nodes: own nds }
  val h2: gc Holder = h1
  var sum: i64 = 0
  for n in h1.nodes {
    h2.nodes.clear()
    val extra: gc Node = new gc Node { v: 5 }
    sum += n.v + extra.v
  }
  return sum
}
`,
    "truth_s24_vec_for_clear.jn",
    "main",
  );

  // 5) S2.5 KA/KB 守卫与别名写冲突
  runCheckedTruth(
    `
struct Child { v: i64 }
struct Holder { child: heap? Child }
impl Child {
  fn read_after(self, killer: fn() -> void) -> i64 {
    killer()
    return self.v
  }
}
fn main() -> i64 {
  val h1: gc Holder = new gc Holder { child: new heap Child { v: 77 } }
  val h2: gc Holder = h1
  val h3: gc Holder = new gc Holder { child: null }
  val kill = fn[copy h2]() -> void { h2.child = null }
  if h1.child is some(c) {
    return c.read_after(kill) + (if h3.child is some(_) { 1 } else { 0 })
  }
  return 0
}
`,
    "truth_s25_ka_kb_conflict.jn",
    "main",
    "fault",
  );

  // 6) JRT-INV-1 析构钩子内分配 gc（覆盖作用域退出、assign 覆写、Vec.clear、SlotBuf、handle 载荷析构）
  runCheckedTruth(
    `
struct Node { v: i64 }
struct HookRes { tag: i64 }
impl HookRes {
  fn drop(own self) -> void {
    val tmp: gc Node = new gc Node { v: self.tag }
    val _x: i64 = tmp.v
  }
}
struct Wrap { g: gc Node, r: HookRes }
fn main() -> i64 {
  val a: gc Node = new gc Node { v: 1 }
  var w: Wrap = Wrap { g: new gc Node { v: 2 }, r: HookRes { tag: 10 } }
  w = Wrap { g: new gc Node { v: 3 }, r: HookRes { tag: 20 } }
  var xs: Vec<Wrap> = Vec.new()
  xs.push(Wrap { g: new gc Node { v: 4 }, r: HookRes { tag: 30 } })
  xs.push(Wrap { g: new gc Node { v: 5 }, r: HookRes { tag: 40 } })
  xs.clear()
  var sb: SlotBuf<Wrap> = SlotBuf.new(2)
  val _p: SlotPut<Wrap> = sb.put(own Wrap { g: new gc Node { v: 6 }, r: HookRes { tag: 50 } })
  val h: handle(own) Wrap = new handle Wrap { g: new gc Node { v: 7 }, r: HookRes { tag: 60 } }
  drop h
  return a.v + w.g.v
}
`,
    "truth_jrt_inv1_hooks.jn",
    "main",
  );
});

test("S2.6 gcMarkFromRoots、detachByDesc 真拆演练（GCA-03）、深 heap 链迭代（FC-11）与擦除/泛型断言（FC-6）", () => {
  // 1) clearMarksAfter: true 复原全部 MARKED 位；false 保留 MARKED 位供 S2.7
  {
    const rt = new Runtime(100_000, { gcAuditMode: "off" });
    rt.enter();
    rt.defineGcType(1, { kind: "gc_ref", nullable: true });
    rt.defineGcType(2, { kind: "struct", typeKey: "Link", fields: [{ name: "next", descIdx: 1 }] });
    const n1 = rt.gcAlloc("Link", rt.rec("Link", { next: null }, S), S, null, 2);
    const n2 = rt.gcAlloc("Link", rt.rec("Link", { next: n1 }, S), S, null, 2);
    const c2 = rt.decl("n2", n2, true, S);
    const sf = rt.gcShadowPush("mark_test", 1, ["n2"], S);
    rt.gcShadowSet(sf, 0, n2, S);
    rt.gcShadowBindCell(sf, 0, c2, S);

    const dom = rt.getGcDomainForTest();
    const resTrue = gcMarkFromRoots(rt.getGcHostForTest(), dom, { clearMarksAfter: true, site: S });
    assert.equal(resTrue.marked.size, 2);
    assert.equal(n1.obj.flags & JN_GC_FLAG_MARKED, 0, "clearMarksAfter=true 须复原 n1 MARKED 位");
    assert.equal(n2.obj.flags & JN_GC_FLAG_MARKED, 0, "clearMarksAfter=true 须复原 n2 MARKED 位");
    assert.equal(dom.markStack.length, 0);

    const resFalse = gcMarkFromRoots(rt.getGcHostForTest(), dom, { clearMarksAfter: false, site: S });
    assert.equal(resFalse.marked.size, 2);
    assert.notEqual(n1.obj.flags & JN_GC_FLAG_MARKED, 0, "clearMarksAfter=false 须保留 MARKED 位");
    assert.notEqual(n2.obj.flags & JN_GC_FLAG_MARKED, 0, "clearMarksAfter=false 须保留 MARKED 位");
    n1.obj.flags &= ~JN_GC_FLAG_MARKED;
    n2.obj.flags &= ~JN_GC_FLAG_MARKED;

    rt.exit(S);
    rt.gcShadowPop(sf, S);
    rt.closeGcDomain();
  }

  // 2) GCA-03 真拆演练：不可达环 gc0 <-> gc1（含 heap Box 与 Vec 原生壳）+ W->M 边 gc1 -> gc2
  {
    const rt = new Runtime(100_000, { gcAuditMode: "off" });
    rt.enter();
    rt.defineGcType(1, { kind: "gc_ref", nullable: true });
    rt.defineGcType(2, { kind: "heap_box", innerIdx: 1 });
    rt.defineGcType(3, { kind: "whitebox", container: "Vec", elemIdx: 1 });
    rt.defineGcType(4, {
      kind: "struct",
      typeKey: "CycNode",
      fields: [
        { name: "b", descIdx: 2 },
        { name: "xs", descIdx: 3 },
      ],
    });
    const gc2 = rt.gcAlloc("CycNode", rt.rec("CycNode", { b: null, xs: rt.vec("CycNode", S) }, S), S, null, 4);
    const s0Cell = rt.decl("s0", gc2, true, S);
    const sf = rt.gcShadowPush("detach_drill", 1, ["s0"], S);
    rt.gcShadowSet(sf, 0, gc2, S);
    rt.gcShadowBindCell(sf, 0, s0Cell, S);

    const gc0Vec = rt.vec("CycNode", S);
    const gc0Box = rt.box("gc?", null, S, null, 1);
    const gc0 = rt.gcAlloc("CycNode", rt.rec("CycNode", { b: gc0Box, xs: gc0Vec }, S), S, null, 4);

    const gc1Vec = rt.vec("CycNode", S);
    const gc1Box = rt.box("gc?", rt.gcRetain(gc0, S), S, null, 1);
    rt.push(gc1Vec, rt.gcRetain(gc2, S), S); // W -> M 边
    const gc1 = rt.gcAlloc("CycNode", rt.rec("CycNode", { b: gc1Box, xs: gc1Vec }, S), S, null, 4);

    gc0Box.cell.value = rt.gcRetain(gc1, S); // W -> W 边经 Box
    rt.gcRelease(gc0, S);
    rt.gcRelease(gc1, S);
    assert.equal(gc2.obj.rc, 2, "拆边前 gc2.rc 应为 2");

    const dom = rt.getGcDomainForTest();
    const host = rt.getGcHostForTest();
    const { marked } = gcMarkFromRoots(host, dom, { clearMarksAfter: true, site: S });
    assert.equal(marked.has(gc2.obj), true);
    assert.equal(marked.has(gc0.obj), false);
    assert.equal(marked.has(gc1.obj), false);

    // 对白集对象真实拆边：指向黑集 M 则 rc-- 并置 null；指向白集 W 只置 null 不动 rc
    const white = [gc0.obj, gc1.obj];
    for (const wo of white) {
      const desc = dom.typeTable[wo.typeIdx]!;
      detachByDesc(host, dom, wo, desc, (slot) => {
        if (marked.has(slot.target)) {
          slot.target.rc -= 1;
        }
        slot.clearSlot();
      }, S);
    }

    assert.deepEqual(jrtExtractTrueGcSlots(host, gc0.obj.cell.value, "gc0", gc0.obj.cell, "value", S), [], "拆边后 gc0 强边应为 0");
    assert.deepEqual(jrtExtractTrueGcSlots(host, gc1.obj.cell.value, "gc1", gc1.obj.cell, "value", S), [], "拆边后 gc1 强边应为 0");
    assert.equal(gc0Box.res.live, true, "detachByDesc 不得释放原生 Box");
    assert.equal(gc1Box.res.live, true, "detachByDesc 不得释放原生 Box");
    assert.equal(gc0Vec.buf.res.live, true, "detachByDesc 不得释放原生 Vec");
    assert.equal(gc1Vec.buf.res.live, true, "detachByDesc 不得释放原生 Vec");
    assert.equal(gc2.obj.rc, 1, "拆完白集后黑集 gc2.rc 应降为 1 > 0");

    rt.closeGcDomain();
  }

  // 3) FC-11：深 heap 链（2000 层）零 JS 栈溢出 + visitGcObj 拒绝传入 Box
  {
    const rt = new Runtime(100_000, { gcAuditMode: "off" });
    rt.enter();
    rt.defineGcType(1, { kind: "gc_ref", nullable: true });
    rt.defineGcType(2, { kind: "struct", typeKey: "DeepLink", fields: [{ name: "next", descIdx: 3 }, { name: "leaf", descIdx: 1 }] });
    rt.defineGcType(3, { kind: "heap_box", innerIdx: 2 });

    const leaf = rt.gcAlloc("Leaf", rt.int(7n, "i64"), S, null, 0);
    let cur: Value = rt.box("DeepLink", rt.rec("DeepLink", { next: null, leaf }, S), S, null, 2);
    for (let i = 0; i < 2000; i++) {
      cur = rt.box("DeepLink", rt.rec("DeepLink", { next: cur, leaf: null }, S), S, null, 2);
    }
    const c = rt.decl("deep", cur, true, S);
    rt.gcCompLink(c, 3, "stack_local", "deep", S);

    const dom = rt.getGcDomainForTest();
    const { marked } = gcMarkFromRoots(rt.getGcHostForTest(), dom, { clearMarksAfter: true, site: S });
    assert.equal(marked.has(leaf.obj), true, "2000 层深 heap 链须经显式 MarkStack 迭代标出叶子 gc 对象");

    // FC-11：对 Box 本体调用 visitGcObj 必抛内部断言
    const fakeBox = rt.box("Leaf", rt.int(1n, "i64"), S);
    assert.throws(
      () => visitGcObj(rt.getGcHostForTest(), dom, fakeBox as unknown as GcObj, new Set(), S),
      /FC-11|GcObj/,
      "FC-11：visit 入口传入 Box 必须抛断言",
    );
    rt.dropValue(fakeBox, S);
    rt.closeGcDomain();
  }

  // 4) FC-6：erased_heap_dyn 缺 gcTypeIdx、erased_heap_fn 缺 envTypeIdx、type_param 缺 gcDesc 均抛断言
  {
    const rt = new Runtime(100_000, { gcAuditMode: "off" });
    rt.enter();
    rt.defineGcType(1, { kind: "erased_heap_dyn", traitKey: "Show" });
    rt.defineGcType(2, { kind: "erased_heap_fn" });
    rt.defineGcType(3, { kind: "type_param", paramName: "T", paramIdx: 0 });
    const dom = rt.getGcDomainForTest();
    const host = rt.getGcHostForTest();

    // 缺失 gcTypeIdx 的 Box
    const rawBox = rt.box("Show", rt.int(1n, "i64"), S);
    const boxMissingIdx: Box = { k: "box", res: rawBox.res, cell: rawBox.cell };
    const objDyn = rt.gcAlloc("WrapDyn", boxMissingIdx, S, null, 1);
    assert.throws(
      () => detachByDesc(host, dom, objDyn.obj, dom.typeTable[1]!, () => {}, S),
      /FC-6|gcTypeIdx/,
      "FC-6：heap dyn Box 缺少 gcTypeIdx 须抛断言",
    );

    // 缺失 envTypeIdx 的 heap fn
    const rawHfn = rt.boxFn(() => null, [], S);
    const hfnInner = rawHfn.cell.value as { k: "hfn"; fn: (...a: Value[]) => Value; env: Cell[] };
    rawHfn.cell.value = { k: "hfn", fn: hfnInner.fn, env: hfnInner.env };
    const objFn = rt.gcAlloc("WrapFn", rawHfn, S, null, 2);
    assert.throws(
      () => detachByDesc(host, dom, objFn.obj, dom.typeTable[2]!, () => {}, S),
      /FC-6|envTypeIdx/,
      "FC-6：heap fn 缺少 envTypeIdx 须抛断言",
    );

    // 缺失 gcDesc 的 type_param
    const objTp = rt.gcAlloc("WrapTp", rt.int(1n, "i64"), S, null, 3);
    assert.throws(
      () => detachByDesc(host, dom, objTp.obj, dom.typeTable[3]!, () => {}, S),
      /FC-6|gcDesc/,
      "FC-6：type_param 缺少 __td.gcDesc 须抛断言",
    );

    rt.closeGcDomain();
  }
});

test("S2.6 defineGcType 严格校验：14 种 kind 合法登记，未知 kind、缺字段、越界 idx/descIdx 一律抛错", () => {
  const rt = new Runtime(100_000, { gcAuditMode: "off" });
  const dom = rt.getGcDomainForTest();

  // 全部 14 种 kind 合法登记
  const validDescs: RuntimeGcTypeDesc[] = [
    { kind: "none" },
    { kind: "gc_ref", nullable: false },
    { kind: "heap_box", innerIdx: 1 },
    { kind: "struct", typeKey: "S", fields: [{ name: "a", descIdx: 1 }] },
    { kind: "tuple", items: [{ index: 0, descIdx: 1 }] },
    { kind: "array", len: 3, elemIdx: 1 },
    { kind: "enum", typeKey: "E", variants: [{ name: "A", payloadKind: "tuple", fields: [{ key: 0, descIdx: 1 }] }] },
    { kind: "nullable", innerIdx: 3 },
    { kind: "result", okIdx: 3 },
    { kind: "whitebox", container: "Vec", elemIdx: 1 },
    { kind: "closure_env", closureId: "c0", slots: [{ envIdx: 0, name: "g", descIdx: 1 }] },
    { kind: "erased_heap_dyn", traitKey: "Show" },
    { kind: "erased_heap_fn" },
    { kind: "type_param", paramName: "T", paramIdx: 0 },
  ];
  for (let i = 0; i < validDescs.length; i++) {
    rt.defineGcType(i, validDescs[i]!);
  }
  validateGcTypeTable(rt.getGcHostForTest(), dom, S);

  // 非法用例均抛错
  assert.throws(() => defineGcType(dom, 0, { kind: "gc_ref", nullable: false }), /idx=0|none/);
  assert.throws(() => defineGcType(dom, -1, { kind: "none" }), /越界|非法/);
  assert.throws(() => defineGcType(dom, 999, { kind: "none" }), /越界/);
  assert.throws(() => defineGcType(dom, 14, { kind: "bogus_kind" } as unknown as RuntimeGcTypeDesc), /未知|kind/);
  assert.throws(() => defineGcType(dom, 14, { kind: "gc_ref" } as unknown as RuntimeGcTypeDesc), /nullable/);
  assert.throws(() => defineGcType(dom, 14, { kind: "heap_box", innerIdx: -1 }), /innerIdx|越界|非法/);
  assert.throws(() => defineGcType(dom, 14, { kind: "whitebox", container: "Bogus", elemIdx: 1 } as unknown as RuntimeGcTypeDesc), /container/);
  assert.throws(() => defineGcType(dom, 14, { kind: "struct", typeKey: "Bad" } as unknown as RuntimeGcTypeDesc), /fields/);
  // 前向引用指向不存在的 descIdx：validateGcTypeTable 必拦
  defineGcType(dom, 14, { kind: "heap_box", innerIdx: 777 });
  assert.throws(() => validateGcTypeTable(rt.getGcHostForTest(), dom, S), /越界|777/);
});

test("S2.6 四项审计各子码触发例 + FC-17 漏记/重记诊断隔离 + FC-13 未知标签失败关闭", () => {
  // 1) GC_AUDIT_MISSED_ROOT（漏根）
  {
    const rt = new Runtime(100_000, { gcAuditMode: "off" });
    rt.enter();
    const g = rt.gcAlloc("Node", rt.int(1n, "i64"), S, null, 0);
    rt.decl("g", g, true, S); // 在 rt.scopes 但未写影子帧
    expectViolation("GC_AUDIT_MISSED_ROOT", () => rt.gcAuditNow(S));
    rt.exit(S);
    rt.closeGcDomain();
  }

  // 2) GC_AUDIT_DANGLING_ROOT 六个子码全部精准命中
  // 2a) DEAD_TARGET
  {
    const rt = new Runtime(100_000, { gcAuditMode: "off" });
    rt.enter();
    const g = rt.gcAlloc("Node", rt.int(1n, "i64"), S, null, 0);
    const sf = rt.gcShadowPush("dead_t", 1, ["g"], S);
    rt.gcShadowSet(sf, 0, g, S);
    rt.gcRelease(g, S); // 对象变 DEAD，影子槽仍残留
    assert.throws(
      () => rt.gcAuditNow(S),
      (e: unknown) => e instanceof Violation && e.kind === "GC_AUDIT_DANGLING_ROOT" && e.message.includes("DEAD_TARGET"),
    );
    rt.closeGcDomain();
  }
  // 2b) UNREACHABLE_TARGET（活对象在不可达环中，但影子槽过标记它）
  {
    const rt = new Runtime(100_000, { gcAuditMode: "off" });
    rt.enter();
    rt.defineGcType(1, { kind: "gc_ref", nullable: true });
    rt.defineGcType(2, { kind: "struct", typeKey: "SelfLoop", fields: [{ name: "self", descIdx: 1 }] });
    const g = rt.gcAlloc("SelfLoop", rt.rec("SelfLoop", { self: null }, S), S, null, 2);
    (g.obj.cell.value as Rec).f.self = rt.gcRetain(g, S);
    const sf = rt.gcShadowPush("unreach_t", 1, ["stale"], S);
    rt.gcShadowSet(sf, 0, g, S);
    rt.gcRelease(g, S); // rc=1 仅剩自环，不在 TrueReachable，但影子槽未清
    assert.throws(
      () => rt.gcAuditNow(S),
      (e: unknown) => e instanceof Violation && e.kind === "GC_AUDIT_DANGLING_ROOT" && e.message.includes("UNREACHABLE_TARGET"),
    );
    rt.closeGcDomain();
  }
  // 2c) STALE_SLOT_NOT_NULLED（own 移交后对象仍借他处可达，但旧槽未置 NULL，由 boundCells 抓出）
  {
    const rt = new Runtime(100_000, { gcAuditMode: "off" });
    rt.enter();
    const g = rt.gcAlloc("Node", rt.int(1n, "i64"), S, null, 0);
    const c1 = rt.decl("x", g, true, S);
    const sf = rt.gcShadowPush("stale_not_nulled", 2, ["x", "y"], S);
    rt.gcShadowSet(sf, 0, g, S);
    rt.gcShadowBindCell(sf, 0, c1, S);
    const moved = rt.move(c1, S);
    const c2 = rt.decl("y", moved, true, S);
    rt.gcShadowSet(sf, 1, moved, S);
    rt.gcShadowBindCell(sf, 1, c2, S);
    // 故意不清 sf.slots[0]
    assert.throws(
      () => rt.gcAuditNow(S),
      (e: unknown) => e instanceof Violation && e.kind === "GC_AUDIT_DANGLING_ROOT" && e.message.includes("STALE_SLOT_NOT_NULLED"),
    );
    rt.exit(S);
    rt.closeGcDomain();
  }
  // 2d) STALE_SLOT_MISMATCH（mut/覆写后对象仍借他处可达，但槽仍指旧对象，由 boundCells 抓出）
  {
    const rt = new Runtime(100_000, { gcAuditMode: "off" });
    rt.enter();
    const g1 = rt.gcAlloc("Node", rt.int(1n, "i64"), S, null, 0);
    const g2 = rt.gcAlloc("Node", rt.int(2n, "i64"), S, null, 0);
    const keep1 = rt.decl("keep1", rt.gcRetain(g1, S), true, S);
    const c = rt.decl("p", g1, true, S);
    const sf = rt.gcShadowPush("stale_mismatch", 2, ["keep1", "p"], S);
    rt.gcShadowSet(sf, 0, g1, S);
    rt.gcShadowBindCell(sf, 0, keep1, S);
    rt.gcShadowSet(sf, 1, g1, S);
    rt.gcShadowBindCell(sf, 1, c, S);
    rt.assign(c, g2, S); // p 现在指 g2，故意不刷新 sf.slots[1]
    assert.throws(
      () => rt.gcAuditNow(S),
      (e: unknown) => e instanceof Violation && e.kind === "GC_AUDIT_DANGLING_ROOT" && e.message.includes("STALE_SLOT_MISMATCH"),
    );
    rt.exit(S);
    rt.closeGcDomain();
  }
  // 2e) DEAD_COMPOSITE_HOST
  {
    const rt = new Runtime(100_000, { gcAuditMode: "off" });
    rt.enter();
    rt.defineGcType(1, { kind: "gc_ref", nullable: true });
    rt.defineGcType(2, { kind: "struct", typeKey: "Boxed", fields: [{ name: "g", descIdx: 1 }] });
    const g = rt.gcAlloc("Node", rt.int(1n, "i64"), S, null, 0);
    const keep = rt.decl("keep", rt.gcRetain(g, S), true, S);
    const sf = rt.gcShadowPush("dead_comp", 1, ["keep"], S);
    rt.gcShadowSet(sf, 0, g, S);
    rt.gcShadowBindCell(sf, 0, keep, S);
    rt.enter();
    const hc = rt.decl("h", rt.rec("Boxed", { g }, S), true, S);
    const r = rt.gcCompLink(hc, 2, "stack_local", "h", S);
    // 解除 cell 自动摘根引用以模拟忘记 unlink 的死复合宿主
    (hc as unknown as { gcCompRoot: unknown }).gcCompRoot = null;
    rt.exit(S); // hc.dead = true，但 r 仍挂在链表上
    assert.throws(
      () => rt.gcAuditNow(S),
      (e: unknown) => e instanceof Violation && e.kind === "GC_AUDIT_DANGLING_ROOT" && e.message.includes("DEAD_COMPOSITE_HOST"),
    );
    rt.gcCompUnlink(r, S);
    rt.exit(S);
    rt.closeGcDomain();
  }
  // 2f) STALE_COMPOSITE_NOT_CLEARED
  {
    const rt = new Runtime(100_000, { gcAuditMode: "off" });
    rt.enter();
    rt.defineGcType(1, { kind: "gc_ref", nullable: true });
    rt.defineGcType(2, { kind: "struct", typeKey: "Boxed", fields: [{ name: "g", descIdx: 1 }] });
    const g = rt.gcAlloc("Node", rt.int(1n, "i64"), S, null, 0);
    const hc1 = rt.decl("h1", rt.rec("Boxed", { g }, S), true, S);
    rt.gcCompLink(hc1, 2, "stack_local", "h1", S);
    const moved = rt.move(hc1, S); // hc1.state = "moved"，但其 value 里的 g 未清空且仍挂在复合根链
    const hc2 = rt.decl("h2", moved, true, S);
    rt.gcCompLink(hc2, 2, "stack_local", "h2", S);
    assert.throws(
      () => rt.gcAuditNow(S),
      (e: unknown) => e instanceof Violation && e.kind === "GC_AUDIT_DANGLING_ROOT" && e.message.includes("STALE_COMPOSITE_NOT_CLEARED"),
    );
    rt.exit(S);
    rt.closeGcDomain();
  }

  // 3) GC_AUDIT_MISSED_TRACE（漏边 + 多余伪边）
  {
    const rt = new Runtime(100_000, { gcAuditMode: "off" });
    rt.enter();
    rt.defineGcType(1, { kind: "gc_ref", nullable: true });
    // 故意漏掉字段 b
    rt.defineGcType(2, { kind: "struct", typeKey: "Pair", fields: [{ name: "a", descIdx: 1 }] });
    const leaf1 = rt.gcAlloc("Leaf", rt.int(1n, "i64"), S, null, 0);
    const leaf2 = rt.gcAlloc("Leaf", rt.int(2n, "i64"), S, null, 0);
    const pair = rt.gcAlloc("Pair", rt.rec("Pair", { a: leaf1, b: leaf2 }, S), S, null, 2);
    const c = rt.decl("p", pair, true, S);
    const sf = rt.gcShadowPush("miss_trace", 1, ["p"], S);
    rt.gcShadowSet(sf, 0, pair, S);
    rt.gcShadowBindCell(sf, 0, c, S);
    expectViolation("GC_AUDIT_MISSED_TRACE", () => rt.gcAuditNow(S));
    rt.exit(S);
    rt.closeGcDomain();
  }
  {
    // 多余伪边（重复列出同一字段 a）
    const rt = new Runtime(100_000, { gcAuditMode: "off" });
    rt.enter();
    rt.defineGcType(1, { kind: "gc_ref", nullable: true });
    rt.defineGcType(2, { kind: "struct", typeKey: "DupPair", fields: [{ name: "a", descIdx: 1 }, { name: "a", descIdx: 1 }] });
    const leaf = rt.gcAlloc("Leaf", rt.int(1n, "i64"), S, null, 0);
    const dup = rt.gcAlloc("DupPair", rt.rec("DupPair", { a: leaf }, S), S, null, 2);
    const c = rt.decl("p", dup, true, S);
    const sf = rt.gcShadowPush("dup_trace", 1, ["p"], S);
    rt.gcShadowSet(sf, 0, dup, S);
    rt.gcShadowBindCell(sf, 0, c, S);
    assert.throws(
      () => rt.gcAuditNow(S),
      (e: unknown) => e instanceof Violation && e.kind === "GC_AUDIT_MISSED_TRACE" && e.message.includes("多余伪边"),
    );
    rt.exit(S);
    rt.closeGcDomain();
  }

  // 4) GC_AUDIT_MISSED_DETACH（漏拆边 / 重复槽位访问）
  {
    const rt = new Runtime(100_000, { gcAuditMode: "off" });
    rt.enter();
    rt.defineGcType(1, { kind: "gc_ref", nullable: true });
    rt.defineGcType(2, { kind: "struct", typeKey: "Node2", fields: [{ name: "a", descIdx: 1 }] });
    const leaf = rt.gcAlloc("Leaf", rt.int(1n, "i64"), S, null, 0);
    const node = rt.gcAlloc("Node2", rt.rec("Node2", { a: leaf }, S), S, null, 2);
    const c = rt.decl("n", node, true, S);
    const sf = rt.gcShadowPush("miss_detach", 1, ["n"], S);
    rt.gcShadowSet(sf, 0, node, S);
    rt.gcShadowBindCell(sf, 0, c, S);
    // 正常通过
    rt.gcAuditNow(S);
    // 注入仅影响 detachByDesc 的跳过故障：应精准报 GC_AUDIT_MISSED_DETACH
    expectViolation("GC_AUDIT_MISSED_DETACH", () => rt.gcAuditNow(S, { omitDetachField: "a" }));
    rt.exit(S);
    rt.closeGcDomain();
  }

  // 5) FC-17 诊断隔离：漏记（TrueTotalInDeg < rc）与重记（TrueTotalInDeg > rc）必须报 GC_AUDIT_TRUTH_INCONSISTENT，严禁报 GC_AUDIT_*
  {
    // 漏记方向：分配一个 gc 对象不放入任何五处登记处（也不入影子帧，测试守恒校验必须优先于漏根！）
    const rt = new Runtime(100_000, { gcAuditMode: "off" });
    rt.enter();
    const g = rt.gcAlloc("Node", rt.int(1n, "i64"), S, null, 0);
    assert.throws(
      () => rt.gcAuditNow(S),
      (e: unknown) =>
        !(e instanceof Violation) &&
        e instanceof Error &&
        e.message.includes("GC_AUDIT_TRUTH_INCONSISTENT") &&
        e.message.includes("漏记"),
      "FC-17 漏记方向必须报 GC_AUDIT_TRUTH_INCONSISTENT 且不得报 GC_AUDIT_*",
    );
    rt.gcRelease(g, S);
    rt.exit(S);
    rt.closeGcDomain();
  }
  {
    // 重记方向：同一 GcRefV 同时存在于 scopes 与 inFlightOwners（TrueTotalInDeg = 2 > rc = 1）
    const rt = new Runtime(100_000, { gcAuditMode: "off" });
    rt.enter();
    const g = rt.gcAlloc("Node", rt.int(1n, "i64"), S, null, 0);
    const c = rt.decl("g", g, true, S);
    const sf = rt.gcShadowPush("overcount", 1, ["g"], S);
    rt.gcShadowSet(sf, 0, g, S);
    rt.gcShadowBindCell(sf, 0, c, S);
    rt.pushReturnTransit(g, S); // 人为制造重记
    assert.throws(
      () => rt.gcAuditNow(S),
      (e: unknown) =>
        !(e instanceof Violation) &&
        e instanceof Error &&
        e.message.includes("GC_AUDIT_TRUTH_INCONSISTENT") &&
        e.message.includes("重记"),
      "FC-17 重记方向必须报 GC_AUDIT_TRUTH_INCONSISTENT 且不得报 GC_AUDIT_*",
    );
    rt.popReturnTransit(S);
    rt.exit(S);
    rt.closeGcDomain();
  }

  // 6) FC-13：jrtExtractTrueGcSlots 遇未知 Value.k 立即抛断言
  {
    const rt = new Runtime(100_000, { gcAuditMode: "off" });
    assert.throws(
      () =>
        jrtExtractTrueGcSlots(
          rt.getGcHostForTest(),
          { k: "unknown_future_tag" } as unknown as Value,
          "test",
          {},
          "v",
          S,
        ),
      /FC-13|未识别/,
      "FC-13：未知 Value.k 必须立即抛断言",
    );
  }
});

test("S2.6 golden_stream v1 黄金事件流：默认关闭、13 类事件、固定键序与 FC-16 无地址严格校验", () => {
  assert.equal(GOLDEN_STREAM_SCHEMA_VERSION, 1);

  // 1) 默认 goldenStream=false 零记录
  {
    const rt = new Runtime(100_000);
    rt.enter();
    const g = rt.gcAlloc("Node", rt.int(1n, "i64"), S, null, 0);
    rt.decl("g", g, true, S);
    rt.exit(S);
    rt.endGcDomain();
    assert.equal(rt.getGoldenEvents().length, 0, "默认 goldenStream=false 不得记录任何事件");
  }

  // 2) 开启 goldenStream=true，运行时记录生命周期事件并可序列化为合法 NDJSON
  {
    const rt = new Runtime(100_000, { goldenStream: true, gcAuditMode: "normal" });
    rt.enter();
    const sf = rt.gcShadowPush("golden_fn", 3, ["g", "g2", "up"], S);
    const g = rt.gcAlloc("Node", rt.int(1n, "i64"), S, null, 0);
    const c = rt.decl("g", g, true, S);
    rt.gcShadowSet(sf, 0, g, S);
    rt.gcShadowBindCell(sf, 0, c, S);
    const g2 = rt.gcRetain(g, S);
    const c2 = rt.decl("g2", g2, true, S);
    rt.gcShadowSet(sf, 1, g2, S);
    rt.gcShadowBindCell(sf, 1, c2, S);
    const w = rt.gcWeakCreate(g, S);
    const up = rt.gcWeakUpgrade(w, S);
    assert.ok(up !== null);
    const cUp = rt.decl("up", up, true, S);
    rt.gcShadowSet(sf, 2, up, S);
    rt.gcShadowBindCell(sf, 2, cUp, S);
    const gd = rt.gcEnterGuard(g, "Reserve", S);
    const gdLoc = rt.tmp(gd, S);
    rt.gcUpgradeGuard(gdLoc, S);
    rt.gcAuditNow(S);
    rt.dropTempCell(gdLoc, S);
    rt.exit(S);
    rt.gcShadowPop(sf, S);
    rt.endGcDomain();

    const evs = rt.getGoldenEvents();
    const kinds = new Set(evs.map((e) => e.kind));
    for (const k of ["gc_alloc", "gc_retain", "gc_release", "gc_dead", "gc_weak", "gc_guard", "gc_shadow", "gc_safepoint_audit", "drop_event", "domain_end"]) {
      assert.ok(kinds.has(k as GoldenStreamEvent["kind"]), `golden stream 应记录 ${k} 事件`);
    }
    const header: GoldenStreamHeader = {
      schema_version: 1,
      kind: "stream_header",
      backend: "jrt",
      unit: "golden_test",
      gc_policy: "cyclic",
    };
    const ndjson = serializeGoldenStream(header, evs);
    const lines = ndjson.trim().split("\n");
    assert.equal(lines.length, evs.length + 1);
    const parsedHeader = JSON.parse(lines[0]!) as Record<string, unknown>;
    assert.deepEqual(Object.keys(parsedHeader), ["schema_version", "kind", "backend", "unit", "gc_policy"]);
    validateGoldenHeader(parsedHeader);
    for (let i = 1; i < lines.length; i++) {
      const ev = JSON.parse(lines[i]!) as GoldenStreamEvent;
      assert.equal(ev.seq, i, "seq 必须自 1 单调递增");
      validateGoldenEvent(ev);
    }
  }

  // 3) 校验全部 13 类事件（含 gc_comp_root、gc_sweep、diag_event）与 FC-16 拦截
  const all13: GoldenStreamEvent[] = [
    { seq: 1, kind: "gc_alloc", objId: 1, typeName: "Node", typeIdx: 0, rc: 1, site: "a:1:1" },
    { seq: 2, kind: "gc_retain", objId: 1, rcAfter: 2, reason: "copy", site: "a:2:1" },
    { seq: 3, kind: "gc_release", objId: 1, rcAfter: 1, site: "a:3:1" },
    { seq: 4, kind: "gc_dead", objId: 1, typeName: "Node", cause: "rc_zero", site: "a:4:1" },
    { seq: 5, kind: "gc_weak", op: "create", objId: 1, entryIdx: 0, gen: 1, site: "a:5:1" },
    { seq: 6, kind: "gc_guard", op: "enter", guardId: 1, objId: 1, mode: "Read", site: "a:6:1" },
    { seq: 7, kind: "gc_shadow", op: "set", frameId: 1, slotIdx: 0, objId: null, site: "a:7:1" },
    { seq: 8, kind: "gc_comp_root", op: "link", rootId: 1, hostKind: "stack_local", hostName: "h", typeIdx: 2, site: "a:8:1" },
    { seq: 9, kind: "gc_safepoint_audit", liveCount: 1, markedCount: 1, unmarkedCount: 0, missedRoots: 0, danglingRoots: 0, missedTraces: 0, missedDetaches: 0, site: "a:9:1" },
    { seq: 10, kind: "gc_sweep", phase: "detach", whiteCount: 1, objId: 1, targetId: 2, site: "a:10:1" },
    { seq: 11, kind: "drop_event", what: "gc", type: "Node", site: "a:11:1" },
    { seq: 12, kind: "diag_event", level: "minor", code: "HANDLE_DESTROY_WITH_LIVE_GUARD", site: "a:12:1" },
    { seq: 13, kind: "domain_end", residualCount: 0, leakedGuardCount: 0, outcome: "pass" },
  ];
  for (const ev of all13) validateGoldenEvent(ev);
  const nd13 = serializeGoldenStream({ schema_version: 1, kind: "stream_header", backend: "jrt", unit: "all13", gc_policy: "cyclic" }, all13);
  assert.equal(nd13.trim().split("\n").length, 14);

  // FC-16 负例：未知 kind、地址类字段、十六进制指针值一律抛错
  assert.throws(() => validateGoldenEvent({ seq: 1, kind: "unknown_event", site: "a:1:1" }), /未知|kind/);
  assert.throws(
    () => validateGoldenEvent({ seq: 1, kind: "gc_alloc", objId: 1, typeName: "Node", typeIdx: 0, rc: 1, site: "a:1:1", ptr: "0x1234" }),
    /地址|FC-16|ptr|多余/,
  );
  assert.throws(
    () => validateGoldenEvent({ seq: 1, kind: "gc_alloc", objId: 1, typeName: "Node", typeIdx: 0, rc: 1, site: "a:1:1", addr: 123 }),
    /地址|FC-16|addr|多余/,
  );
  assert.throws(
    () => validateGoldenEvent({ seq: 1, kind: "gc_alloc", objId: 1, typeName: "0x7fff1234abcd", typeIdx: 0, rc: 1, site: "a:1:1" }),
    /地址|FC-16/,
  );
});

test("S2.6 运行时原语单测：gcAllocFromLoc / gcFnFromLoc / pushReturnTransit / popReturnTransit（stress 0 报告）", () => {
  const rt = new Runtime(100_000, { gcAuditMode: "stress" });
  rt.defineGcType(1, { kind: "gc_ref", nullable: true });
  rt.defineGcType(2, { kind: "struct", typeKey: "BoxNode", fields: [{ name: "child", descIdx: 1 }] });
  rt.defineGcType(3, { kind: "closure_env", closureId: "cl0", slots: [{ envIdx: 0, name: "g", descIdx: 1 }] });

  rt.enter();
  const sf = rt.gcShadowPush("prim_test", 3, ["child", "parent", "ret"], S);
  const child = rt.gcAlloc("Node", rt.int(5n, "i64"), S, null, 0);
  const childCell = rt.decl("child", child, true, S);
  rt.gcShadowSet(sf, 0, child, S);
  rt.gcShadowBindCell(sf, 0, childCell, S);

  // gcAllocFromLoc：载荷先入 temps + 复合根，审计后原子 take
  const mk = rt.tmark();
  const payloadLoc = rt.tmp(rt.rec("BoxNode", { child: rt.gcRetain(child, S) }, S), S);
  const tmpCompRoot = rt.gcCompLink(payloadLoc.cell, 2, "stack_temp", "ctor_payload", S);
  const parent = rt.gcAllocFromLoc("BoxNode", payloadLoc, S, null, 2);
  rt.gcCompUnlink(tmpCompRoot, S);
  rt.tend(mk, S);
  const parentCell = rt.decl("parent", parent, true, S);
  rt.gcShadowSet(sf, 1, parent, S);
  rt.gcShadowBindCell(sf, 1, parentCell, S);

  // gcFnFromLoc：闭包环境先入 temps + 复合根，审计后原子 take
  const mk2 = rt.tmark();
  const envCell = rt.envCell("g", rt.gcRetain(child, S), true, S);
  const hfnLoc = rt.tmp({ k: "hfn", fn: () => null, env: [envCell] }, S);
  const fnCompRoot = rt.gcCompLink(hfnLoc.cell, 3, "stack_temp", "fn_env", S);
  const gfn = rt.gcFnFromLoc(hfnLoc, S, 3);
  rt.gcCompUnlink(fnCompRoot, S);
  rt.tend(mk2, S);
  rt.dropValue(gfn, S);

  // pushReturnTransit / popReturnTransit 模拟返回中值跨越局部析构
  const retVal = rt.gcRetain(parent, S);
  rt.pushReturnTransit(retVal, S);
  rt.gcShadowSet(sf, 2, retVal, S);
  rt.gcAuditNow(S);
  rt.exit(S);
  rt.gcShadowPop(sf, S);
  const got = rt.popReturnTransit(S);
  assert.equal((got as GcRefV).obj, parent.obj);
  rt.gcRelease(got, S);

  assert.ok(rt.getGcDomainForTest().auditStats.safepointChecks >= 3);
  assert.equal(rt.endGcDomain().residual.length, 0);
  assert.deepEqual(rt.leaks(), []);
});

test("S2.6 审计三档模式与静止安全点门控：默认 off 零开销、normal 抽样+域结束、非 gc 快路径、inFinalizer 跳过（FC-14）", () => {
  // 1) S2.6-3 默认 gcAuditMode === "normal"；显式 "off" 不跑自动审计（锁 S11）
  {
    const rtDef = new Runtime(100_000);
    assert.equal(rtDef.getGcDomainForTest().auditMode, "normal", "S2.6-3 起 Runtime 默认 gcAuditMode 须为 normal");
    const rt = new Runtime(100_000, { gcAuditMode: "off" });
    assert.equal(rt.getGcDomainForTest().auditMode, "off");
    rt.enter();
    const g = rt.gcAlloc("Node", rt.int(1n, "i64"), S, null, 0);
    rt.decl("g", g, true, S);
    rt.exit(S);
    rt.endGcDomain();
    assert.equal(rt.getGcDomainForTest().auditStats.safepointChecks, 0);
  }
  // 2) normal 模式非 gc 程序零开销快路径
  {
    const rt = new Runtime(100_000, { gcAuditMode: "normal" });
    rt.enter();
    rt.decl("x", rt.int(42n, "i64"), true, S);
    rt.exit(S);
    rt.endGcDomain();
    assert.equal(rt.getGcDomainForTest().auditStats.safepointChecks, 0);
  }
  // 3) normal 模式 2^k 抽样 + endGcDomain 前审计
  {
    const rt = new Runtime(100_000, { gcAuditMode: "normal" });
    rt.enter();
    const sf = rt.gcShadowPush("normal_sample", 4, ["g0", "g1", "g2", "g3"], S);
    for (let i = 0; i < 4; i++) {
      const g = rt.gcAlloc("Node", rt.int(BigInt(i), "i64"), S, null, 0);
      const c = rt.decl(`g${i}`, g, true, S);
      rt.gcShadowSet(sf, i, g, S);
      rt.gcShadowBindCell(sf, i, c, S);
    }
    // alloc #2(allocCount=1), #3(allocCount=2), #5... -> 在 alloc 2 与 3 处已触发 >= 2 次抽样
    const beforeEnd = rt.getGcDomainForTest().auditStats.safepointChecks;
    assert.ok(beforeEnd >= 2, `normal 模式 4 次分配应触发抽样审计，实得 ${beforeEnd}`);
    rt.exit(S);
    rt.gcShadowPop(sf, S);
    rt.endGcDomain();
    assert.equal(rt.getGcDomainForTest().auditStats.safepointChecks, beforeEnd + 1, "endGcDomain 前须再触发 1 次审计");
  }
  // 4) FC-14：inFinalizer=true 非静止态期间跳过安全点审计（不产出假阳性）
  {
    const rt = new Runtime(100_000, { gcAuditMode: "stress" });
    let hookRan = 0;
    rt.defineType("GcHook", {
      fields: [],
      hook: () => {
        hookRan++;
        // 在 gc 对象归零析构（inFinalizer=true）期间分配新 gc 对象：非静止态应跳过审计
        const tmp = rt.gcAlloc("Inner", rt.int(1n, "i64"), "in_finalizer", null, 0);
        rt.gcRelease(tmp, "in_finalizer");
      },
    });
    rt.enter();
    const g = rt.gcAlloc("GcHook", rt.rec("GcHook", {}, S), S, null, 0);
    const c = rt.decl("g", g, true, S);
    const sf = rt.gcShadowPush("fin_skip", 1, ["g"], S);
    rt.gcShadowSet(sf, 0, g, S);
    rt.gcShadowBindCell(sf, 0, c, S);
    const checksBefore = rt.getGcDomainForTest().auditStats.safepointChecks;
    rt.exit(S);
    rt.gcShadowPop(sf, S);
    assert.equal(hookRan, 1);
    assert.equal(rt.getGcDomainForTest().auditStats.safepointChecks, checksBefore, "inFinalizer 期间不得触发安全点审计");
    rt.endGcDomain();
  }
});

test("D329 回归：Result（T ! E）copy 产出独立包装并复制载荷、storage 按载荷判定（p02/p04/p07/p08/p09/p10/p11/p13 全部 pass 且返回值一致）", () => {
  const cases: readonly { id: string; src: string; want: bigint; expectGcCheck?: boolean }[] = [
    {
      id: "p02_res_share",
      want: 33n,
      src: `error E { Bad(i64), Other }
fn mk(n: i64) -> i64 ! E {
  return n
}
fn main() -> i64 {
  val r: i64 ! E = mk(3)
  var s: i64 = 0
  if s == 0 {
    val q: i64 ! E = r
    if q is ok(v) { s = s + v }
  }
  if r is ok(w) { s = s + w * 10 }
  return s
}
`,
    },
    {
      id: "p04_res_err_read",
      want: 33n,
      src: `error E { Bad(i64), Other }
fn mk(n: i64) -> i64 ! E {
  raise E.Bad(n)
}
fn main() -> i64 {
  val r: i64 ! E = mk(3)
  var s: i64 = 0
  if s == 0 {
    val q: i64 ! E = r
    if q is err(E.Bad(k)) { s = s + k }
  }
  if r is err(E.Bad(k2)) { s = s + k2 * 10 }
  return s
}
`,
    },
    {
      id: "p07_res_vec",
      want: 6n,
      src: `error E { Bad(i64), Other }
fn mk(n: i64) -> i64 ! E {
  return n
}
fn main() -> i64 {
  val r: i64 ! E = mk(6)
  var xs: Vec<i64 ! E> = Vec.new()
  xs.push(r)
  xs.clear()
  if r is ok(w) { return w }
  return 0
}
`,
    },
    {
      id: "p08_res_enum_share",
      want: 33n,
      src: `error Er { Bad(i64), Other }
enum E { A(i64), B }
fn mk(n: i64) -> E ! Er {
  return E.A(n)
}
fn main() -> i64 {
  val r: E ! Er = mk(3)
  var s: i64 = 0
  if s == 0 {
    val q: E ! Er = r
    if q is ok(E.A(v)) { s = s + v }
  }
  if r is ok(E.A(w)) { s = s + w * 10 }
  return s
}
`,
    },
    {
      id: "p09_res_rec_share",
      want: 33n,
      src: `error Er { Bad(i64), Other }
struct P { x: i64, y: i64 }
fn mk(n: i64) -> P ! Er {
  return P { x: n, y: 1 }
}
fn main() -> i64 {
  val r: P ! Er = mk(3)
  var s: i64 = 0
  if s == 0 {
    val q: P ! Er = r
    if q is ok(p) { s = s + p.x }
  }
  if r is ok(p2) { s = s + p2.x * 10 }
  return s
}
`,
    },
    {
      id: "p10_res_tmp_discard",
      want: 7n,
      src: `error Er { Bad(i64), Other }
fn mk(n: i64) -> i64 ! Er {
  return n
}
fn main() -> i64 {
  val r: i64 ! Er = mk(7)
  var s: i64 = 0
  var xs: Vec<i64 ! Er> = Vec.new()
  xs.push(r)
  xs.push(r)
  xs.truncate(1)
  if r is ok(w) { s = s + w }
  return s
}
`,
    },
    {
      id: "p11_res_gc_share",
      want: 33n,
      expectGcCheck: true,
      src: `error Er { Bad(i64), Other }
struct Node { v: i64 }
fn mk(n: i64) -> gc Node ! Er {
  return new gc Node { v: n }
}
fn main() -> i64 {
  val r: gc Node ! Er = mk(3)
  var s: i64 = 0
  if s == 0 {
    val q: gc Node ! Er = r
    if q is ok(g) { s = s + g.v }
  }
  if r is ok(g2) { s = s + g2.v * 10 }
  return s
}
`,
    },
    {
      id: "p13_res_box_own",
      want: 3n,
      src: `error Er { Bad(i64), Other }
struct Node { v: i64 }
fn mk(n: i64) -> heap Node ! Er {
  return new heap Node { v: n }
}
fn main() -> i64 {
  val r: heap Node ! Er = mk(3)
  var s: i64 = 0
  if s == 0 {
    val q: heap Node ! Er = own r
    if q is ok(g) { s = s + g.v }
  }
  return s
}
`,
    },
  ];

  const red: string[] = [];
  for (const c of cases) {
    try {
      const verdict = checkerVerdict({
        id: c.id,
        corpus: "spec_corpus",
        files: [{ name: `${c.id}.jn`, text: c.src }],
        knownGap: false,
      });
      assert.equal(
        verdict.verdict,
        "accepted",
        `${c.id} 须通过 jenny check 零诊断前置，实得 ${verdict.verdict} [${verdict.codes.join(", ")}]`,
      );
      const ld = load(
        verdict.asts.map((ast) => ({ file: ast.span.file, ast })),
        1_000_000,
        null,
        { gcTruthCheckOnly: true },
      );
      assert.deepEqual(ld.unsupported, [], `${c.id} 不应含不支持构造`);
      const fn = ld.fns["main"];
      assert.ok(fn !== undefined, `${c.id} 缺少 main`);
      const retBox: { value: Value } = { value: undefined };
      const out = runOne(ld, "main", () => {
        retBox.value = fn();
        return retBox.value;
      });
      assert.equal(out.kind, "pass", `${c.id} 期望 pass，实得 ${out.kind}: ${out.detail}`);
      const rv = retBox.value;
      const got = rv !== null && typeof rv === "object" && "k" in rv && rv.k === "int" ? rv.v : rv;
      assert.equal(got, c.want, `${c.id} 返回值应为 ${c.want}，实得 ${String(got)}`);
      if (c.expectGcCheck === true) {
        assert.ok(
          ld.rt.getGcDomainForTest().auditStats.safepointChecks > 0,
          `${c.id} 须至少触发 1 次 FC-17 守恒校验`,
        );
      }
    } catch (e) {
      red.push(`${c.id}: ${(e as Error).message.split("\n")[0]}`);
    }
  }
  assert.deepEqual(red, [], `D329 探针红格 ${red.length}/${cases.length}:\n${red.join("\n")}`);

  // 补充 Runtime API 级断言：storage() 按载荷判定（已移出时 trivial）、copy() 产出独立 ResV 包装
  {
    const rt = new Runtime(100_000, { gcTruthCheckOnly: true });
    rt.enter();
    const ri = rt.ok(rt.int(1n, "i64"));
    assert.equal(rt.storage(ri), "trivial");
    const riCopy = rt.copy(ri, S);
    assert.notEqual(riCopy, ri, "copy(ResV) 须产出独立包装对象");

    const g = rt.gcAlloc("Node", rt.int(2n, "i64"), S, null, 0);
    const rg = rt.ok(g);
    assert.equal(rt.storage(rg), "shared");
    const rgCopy = rt.copy(rg, S);
    assert.notEqual(rgCopy, rg);
    assert.equal(g.obj.rc, 2, "copy(ResV<gc>) 须 retain 载荷");
    rt.dropValue(rgCopy, S);
    assert.equal(g.obj.rc, 1);
    assert.equal(rg.mv, undefined, "析构副本不得改写原 ResV 移出标记");
    rt.dropValue(rg, S);
    assert.equal(rg.mv, true);
    assert.equal(rt.storage(rg), "trivial", "已移出 ResV 的 storage 须返回 trivial");

    const b = rt.box("Node", rt.int(3n, "i64"), S);
    const rb = rt.ok(b);
    assert.equal(rt.storage(rb), "unique");
    rt.dropValue(rb, S);
    assert.equal(rt.storage(rb), "trivial");

    rt.exit(S);
    assert.equal(rt.endGcDomain().residual.length, 0);
    assert.deepEqual(rt.leaks(), []);
  }
});

test("S2.6 机制 4 锁死单测：enum 多载荷交错与 res 移出标记（h03/h04 钩子安全点 + FC-17 守恒抗 MUT-B / MUT-C）", () => {
  // 1) h03_enum_multi：4 载荷交错（gc 与 HookRes 交错），作用域退出与 assign 覆写钩子内分配 gc，FC-17 0 失配（抗 MUT-B）
  {
    const src = `struct Node { v: i64 }
struct HookRes { tag: i64 }
impl HookRes {
  fn drop(own self) -> void {
    val tmp: gc Node = new gc Node { v: self.tag }
    val _x: i64 = tmp.v
  }
}
enum E { Two(gc Node, HookRes, gc Node, HookRes), Nil }
fn main() -> i64 {
  val keep: gc Node = new gc Node { v: 1 }
  val e: E = E.Two(keep, HookRes { tag: 1 }, new gc Node { v: 5 }, HookRes { tag: 2 })
  var e2: E = E.Two(new gc Node { v: 6 }, HookRes { tag: 3 }, keep, HookRes { tag: 4 })
  e2 = E.Nil
  return keep.v
}
`;
    const verdict = checkerVerdict({
      id: "h03_enum_multi",
      corpus: "spec_corpus",
      files: [{ name: "h03_enum_multi.jn", text: src }],
      knownGap: false,
    });
    assert.equal(verdict.verdict, "accepted", `h03 零诊断前置失败: [${verdict.codes.join(", ")}]`);
    const ld = load(verdict.asts.map((ast) => ({ file: ast.span.file, ast })), 1_000_000, null, { gcTruthCheckOnly: true });
    assert.deepEqual(ld.unsupported, []);
    const retBox: { value: Value } = { value: undefined };
    const out = runOne(ld, "main", () => {
      retBox.value = ld.fns["main"]!();
      return retBox.value;
    });
    assert.equal(out.kind, "pass", `h03 期望 pass，实得 ${out.kind}: ${out.detail}`);
    const rv = retBox.value;
    const got = rv !== null && typeof rv === "object" && "k" in rv && rv.k === "int" ? rv.v : rv;
    assert.equal(got, 1n, "h03 返回值应为 1");
    assert.ok(ld.rt.getGcDomainForTest().auditStats.safepointChecks > 0, "h03 须触发 FC-17 守恒校验");
  }

  // 2) h04_res_hook：Result 载荷为含 gc + HookRes + gc 的复合值，钩子内分配 gc，FC-17 0 失配
  {
    const src = `error Er { Bad(i64), Other }
struct Node { v: i64 }
struct HookRes { tag: i64 }
impl HookRes {
  fn drop(own self) -> void {
    val tmp: gc Node = new gc Node { v: self.tag }
    val _x: i64 = tmp.v
  }
}
struct Wrap { g: gc Node, r: HookRes, g2: gc Node }
fn mk(k: gc Node) -> Wrap ! Er {
  return Wrap { g: k, r: HookRes { tag: 1 }, g2: new gc Node { v: 2 } }
}
fn main() -> i64 {
  val keep: gc Node = new gc Node { v: 1 }
  val r: Wrap ! Er = mk(keep)
  if r is ok(w) { return w.g.v + keep.v }
  return 0
}
`;
    const verdict = checkerVerdict({
      id: "h04_res_hook",
      corpus: "spec_corpus",
      files: [{ name: "h04_res_hook.jn", text: src }],
      knownGap: false,
    });
    assert.equal(verdict.verdict, "accepted", `h04 零诊断前置失败: [${verdict.codes.join(", ")}]`);
    const ld = load(verdict.asts.map((ast) => ({ file: ast.span.file, ast })), 1_000_000, null, { gcTruthCheckOnly: true });
    assert.deepEqual(ld.unsupported, []);
    const retBox: { value: Value } = { value: undefined };
    const out = runOne(ld, "main", () => {
      retBox.value = ld.fns["main"]!();
      return retBox.value;
    });
    assert.equal(out.kind, "pass", `h04 期望 pass，实得 ${out.kind}: ${out.detail}`);
    const rv = retBox.value;
    const got = rv !== null && typeof rv === "object" && "k" in rv && rv.k === "int" ? rv.v : rv;
    assert.equal(got, 2n, "h04 返回值应为 2");
    assert.ok(ld.rt.getGcDomainForTest().auditStats.safepointChecks > 0, "h04 须触发 FC-17 守恒校验");
  }

  // 3) 锁死 res 分支 finally { v.mv = true }（抗 MUT-C）：
  //    宿主 Cell 仍存活时对 ResV 执行 dropValue(..., true) 后，FC-17 守恒校验必 0 失配（不再计入已析构载荷），
  //    且再读报 READ_MOVED、重复 dropValue 幂等不双减 rc；载荷钩子抛 Fault 时 finally 仍须置 mv = true。
  {
    const rt = new Runtime(100_000, { gcTruthCheckOnly: true });
    rt.enter();
    const keep = rt.gcAlloc("Node", rt.int(9n, "i64"), S, null, 0);
    rt.decl("keep", keep, true, S);
    const resVal = rt.ok(rt.gcRetain(keep, S));
    rt.decl("r", resVal, true, S);
    assert.equal(keep.obj.rc, 2);

    // 模拟在宿主尚未退栈/移出前已析构该 ResV（例如嵌套/异常退栈/部分析构）
    rt.dropValue(resVal, S, true);
    assert.equal(keep.obj.rc, 1, "析构 ResV 载荷后 keep.rc 应降为 1");

    // 关键：此时 Cell `r` 仍存活在作用域中；若撤回 MUT-C（不置 v.mv = true），
    // jrtExtractTrueGcSlots 会重复计入 resVal.v 致 TrueTotalInDeg=2 !== rc=1，立即报 GC_AUDIT_TRUTH_INCONSISTENT
    rt.gcAuditNow(S);
    assert.equal(resVal.mv, true, "res 分支 finally 须置 v.mv = true");

    // 再读载荷必报 READ_MOVED；再次 dropValue 幂等不扣 rc
    assert.throws(
      () => rt.field(resVal, "0", S),
      (e: unknown) => e instanceof Violation && e.kind === "READ_MOVED",
      "已析构 ResV 再读载荷须报 READ_MOVED",
    );
    rt.dropValue(resVal, S, true);
    assert.equal(keep.obj.rc, 1, "重复 dropValue(resVal) 须跳过已移出载荷，不双减 rc");

    // 异常退栈路径：载荷析构钩子抛 Fault 后，finally 仍须置 v.mv = true
    rt.defineType("FailDrop", {
      fields: [],
      hook: () => {
        throw new Fault("ASSERT_FAILED", "drop hook fault", S);
      },
    });
    const resFault = rt.ok(rt.rec("FailDrop", {}, S));
    assert.throws(
      () => rt.dropValue(resFault, S, true),
      (e: unknown) => e instanceof Fault && e.fault === "ASSERT_FAILED",
    );
    assert.equal(resFault.mv, true, "载荷析构抛 Fault 时 res 分支 finally 仍须置 v.mv = true");

    rt.exit(S);
    assert.equal(rt.endGcDomain().residual.length, 0);
    assert.deepEqual(rt.leaks(), []);
  }
});

test("S2.6-3 jrt 接入锁：dropValue(hfn) 原位摘除 env 绑定影子槽 + lwrite(path=[]) 同步宿主直绑影子槽（不碰 assign 与被调槽）", () => {
  // 1) hfn envCell 绑定 temp_ka_guard 影子槽后，stackFn 退出析构须在 finally 原位清零影子槽（FC-10）
  {
    const rt = new Runtime(100_000, { gcAuditMode: "stress" });
    rt.enter();
    const g = rt.gcAlloc("Node", rt.int(1n, "i64"), S, null, 0);
    const gcCell = rt.decl("g", g, true, S);
    const sf = rt.gcShadowPush("hfn_unlink", 2, ["g", "<ka_cap>"], S);
    rt.gcShadowSet(sf, 0, g, S);
    rt.gcShadowBindCell(sf, 0, gcCell, S);

    rt.enter();
    const guard = rt.gcEnterGuard(g, "Read", S);
    const gEnvCell = rt.envCell("<gc cap guard>", guard, true, S);
    rt.gcShadowSet(sf, 1, guard, S);
    rt.gcShadowBindCell(sf, 1, gEnvCell, S);
    rt.decl("cl", rt.stackFn(() => rt.int(0n, "i64"), [gEnvCell]), true, S);
    rt.gcAuditNow(S);
    rt.exit(S); // 析构 stackFn → dropValue("hfn") 须同步摘除 gEnvCell 绑定的 sf.slots[1]
    assert.equal(sf.slots[1], null, "dropValue(hfn) 须在 finally 原位将 envCell 绑定的影子槽置 null");
    rt.gcAuditNow(S); // 若未摘除，此处必报 STALE_SLOT_NOT_NULLED
    rt.exit(S);
    rt.gcShadowPop(sf, S);
    assert.equal(rt.endGcDomain().residual.length, 0);
  }

  // 2) lwrite(path=[]) 写穿调用方宿主槽时同步刷新宿主直绑影子槽；但被调方 mut 形参槽（绑在 cell_p）仍须由调用者显式刷新
  {
    const rt = new Runtime(100_000, { gcAuditMode: "off" });
    rt.enter();
    const g1 = rt.gcAlloc("Node", rt.int(1n, "i64"), S, null, 0);
    const g2 = rt.gcAlloc("Node", rt.int(2n, "i64"), S, null, 0);
    const callerCell = rt.decl("x", g1, true, S);
    const callerSf = rt.gcShadowPush("caller", 1, ["x"], S);
    rt.gcShadowSet(callerSf, 0, g1, S);
    rt.gcShadowBindCell(callerSf, 0, callerCell, S);

    rt.enter();
    const paramCell = rt.decl("p", rt.loc(callerCell, [], S), false, S);
    const calleeSf = rt.gcShadowPush("callee", 1, ["p"], S);
    rt.gcShadowSet(calleeSf, 0, g1, S);
    rt.gcShadowBindCell(calleeSf, 0, paramCell, S);

    // 经 paramCell 写穿 callerCell
    rt.store(paramCell, g2, S);
    assert.equal(callerSf.slots[0], g2.obj, "lwrite(path=[]) 须同步刷新调用方宿主槽直绑的影子槽");
    assert.equal(calleeSf.slots[0], g1.obj, "lwrite 不得绕过刷新被调方 mut 形参槽（保留 FC-8 STALE_SLOT_MISMATCH 检出能力）");
    // 显式刷新被调方槽后审计通过
    rt.gcShadowSet(calleeSf, 0, rt.val(rt.place(paramCell, S), S), S);
    rt.gcAuditNow(S);

    rt.exit(S);
    rt.gcShadowPop(calleeSf, S);
    rt.exit(S);
    rt.gcShadowPop(callerSf, S);
    assert.equal(rt.endGcDomain().residual.length, 0);
  }
});

test("S2.6-3 泛型宿主 typeDicts 传播锁（HfnV.dicts / GcObj.typeDicts / Box.typeDicts / HandleEntry.typeDicts）", () => {
  const S = "t:generic_dicts";
  const rt = new Runtime(100_000, { gcAuditMode: "stress" });
  rt.defineGcType(1, { kind: "gc_ref", nullable: false });
  rt.defineGcType(2, { kind: "type_param", paramName: "T", paramIdx: 0 });
  rt.defineGcType(3, { kind: "closure_env", closureId: "c_gen", slots: [{ envIdx: 0, name: "x", descIdx: 2 }] });
  rt.enter();

  const tdGc = { ...rt.dictOfType("gc Node", S), gcDesc: 1 };
  const g1 = rt.gcAlloc("Node", rt.int(11n, "i64"), S, null, 0);
  const g1Cell = rt.decl("g1", g1, true, S);
  const sf = rt.gcShadowPush("generic_fn", 2, ["g1", "gf"], S);
  rt.gcShadowSet(sf, 0, g1, S);
  rt.gcShadowBindCell(sf, 0, g1Cell, S);

  // 1) gc fn 携带泛型 dicts：在 stress 审计下通过 closure_env -> type_param T#0 正确追踪 g1
  const envC = rt.envCell("x", rt.gcRetain(g1, S), true, S);
  const gf = rt.gcFn(() => rt.int(0n, "i64"), [envC], S, 3, [tdGc]);
  const gfCell = rt.decl("gf", gf, true, S);
  rt.gcShadowSet(sf, 1, gf, S);
  rt.gcShadowBindCell(sf, 1, gfCell, S);
  rt.gcAuditNow(S);

  // 2) heap Box 与 handle 携带泛型 typeDicts
  const bx = rt.box("T", rt.gcRetain(g1, S), S, null, 2, [tdGc]);
  const bxCell = rt.decl("bx", bx, true, S);
  rt.defineGcType(4, { kind: "heap_box", innerIdx: 2 });
  rt.gcCompLink(bxCell, 4, "stack_local", "bx", S, [tdGc]);
  const hd = rt.newHandle("T", rt.gcRetain(g1, S), S, null, 2, [tdGc]);
  rt.decl("hd", hd, true, S);
  rt.gcAuditNow(S);

  rt.exit(S);
  rt.gcShadowPop(sf, S);
  assert.equal(rt.endGcDomain().residual.length, 0);
});

test("S2.6-3 返工锁 B（jrt 单元）：dropDetachedCells（truncateVec / clearVec / dropValue(vec)）在 stress 下挂接瞬态复合根并按 FC-10 摘根", () => {
  const S = "t:vec_detached_mirror";
  const rt = new Runtime(100_000, { gcAuditMode: "stress" });
  rt.defineGcType(1, { kind: "gc_ref", nullable: false });
  rt.defineGcType(2, { kind: "struct", typeKey: "Wrap", fields: [{ name: "g", descIdx: 1 }] });
  rt.defineGcType(3, { kind: "whitebox", container: "Vec", elemIdx: 2 });
  rt.defineGcType(4, { kind: "struct", typeKey: "Holder", fields: [{ name: "xs", descIdx: 3 }] });

  let hookRuns = 0;
  rt.defineType("HookRes", {
    fields: ["tag"],
    hook: () => {
      hookRuns++;
      // 钩子内触发 gc 分配安全点（stress 模式下立即跑全根审计），此时同批次剩余脱离单元与当前 Wrap.g 均须已被镜像复合根保活
      const sf = rt.gcShadowPush("HookRes.drop", 1, ["tmp"], S);
      rt.enter();
      try {
        const tmp = rt.gcAlloc("Node", rt.int(99n, "i64"), S, null, 0);
        const c = rt.decl("tmp", tmp, true, S);
        rt.gcShadowSet(sf, 0, tmp, S);
        rt.gcShadowBindCell(sf, 0, c, S);
      } finally {
        rt.exit(S);
        rt.gcShadowPop(sf, S);
      }
    },
  });
  rt.defineType("Wrap", { fields: ["g", "h"], hook: null });
  rt.defineType("Holder", { fields: ["xs"], hook: null });

  const mkWrap = (n: bigint): Value => {
    const mk = rt.tmark();
    const g = rt.gcAlloc("Node", rt.int(n, "i64"), S, null, 0);
    const gLoc = rt.tmp(g, S);
    const gRoot = rt.gcCompLink(gLoc.cell, 1, "stack_temp", "mk_g", S);
    const h = rt.rec("HookRes", { tag: rt.int(n, "i64") }, S);
    const gTaken = rt.take(gLoc, S);
    rt.gcCompUnlink(gRoot, S);
    rt.tend(mk, S);
    return rt.rec("Wrap", { g: gTaken, h }, S);
  };

  rt.enter();
  const tdWrap = { ...rt.dictOfType("Wrap", S), gcDesc: 2 };

  // 1) 栈 Vec（不带 dicts，验证 resolveVecElemDesc 经宿主 gcCompRoot whitebox(Vec) 路径回退）truncate + scope exit
  const vStack = rt.vec("Wrap", S);
  const vStackCell = rt.decl("vStack", vStack, true, S);
  rt.gcCompLink(vStackCell, 3, "stack_local", "vStack", S);
  rt.push(rt.place(vStackCell, S), mkWrap(1n), S);
  rt.push(rt.place(vStackCell, S), mkWrap(2n), S);
  rt.push(rt.place(vStackCell, S), mkWrap(3n), S);
  rt.truncateVec(rt.place(vStackCell, S), rt.int(1n, "isize"), S);
  assert.equal(hookRuns, 2, "truncateVec 须析构 2 个脱离元素并在 stress 下 0 误报");

  // 2) gc Holder 内的 Vec（带 dicts）clearVec + 宿主 gcObj 经 cell.gcOwnerObj 解析
  const holderVal = rt.rec("Holder", { xs: rt.vec("Wrap", S, [tdWrap]) }, S);
  const hGc = rt.gcAlloc("Holder", holderVal, S, null, 4);
  const hCell = rt.decl("h", hGc, true, S);
  const sfMain = rt.gcShadowPush("main", 1, ["h"], S);
  rt.gcShadowSet(sfMain, 0, hGc, S);
  rt.gcShadowBindCell(sfMain, 0, hCell, S);
  const hXsLoc = rt.subLoc(rt.gcPlaceLoc(hGc, S), "xs");
  rt.push(hXsLoc, mkWrap(10n), S);
  rt.push(hXsLoc, mkWrap(11n), S);
  rt.clearVec(hXsLoc, S);
  assert.equal(hookRuns, 4, "clearVec 须析构 2 个脱离元素并在 stress 下 0 误报");

  // 3) 退出作用域触发 dropValue("vec") 析构 vStack 剩余 1 个元素（同时走 dicts 与 cell.gcElemTypeIdx）
  rt.exit(S);
  rt.gcShadowPop(sfMain, S);
  assert.equal(hookRuns, 5, "dropValue(vec) 须析构剩余 1 个元素并在 stress 下 0 误报");
  const remHead = rt.getGcDomainForTest().compositeRootsHead;
  assert.ok(
    remHead === null || (remHead.hostKind === "handle_table" && remHead.next === null),
    "所有瞬态复合根镜像须已完全摘除（仅允许保留域级 handle_table 节点）",
  );
  assert.ok(rt.getGcDomainForTest().auditStats.safepointChecks >= 5, "stress 下须实际执行多次安全点审计");
  assert.equal(rt.endGcDomain().residual.length, 0);
  assert.deepEqual(rt.leaks(), []);
});

// ============================================================================
// S2.7-1：后备追踪 gcCollectCycles、两遍清扫状态机、6 个 K7 驱动原语与 G-48 单测
// ============================================================================

test("S2.7-1 补充 1：致命故障码镜像常量与 registry.gen.ts PANIC_LEVELS 漂移守卫", () => {
  const expectedFatal = Object.entries(PANIC_LEVELS)
    .filter(([, level]) => level === "致命")
    .map(([code]) => code)
    .sort();
  const actualFatal = [...JN_GC_FATAL_FAULT_CODES].sort();
  assert.deepEqual(
    actualFatal,
    expectedFatal,
    `JN_GC_FATAL_FAULT_CODES 必须与 PANIC_LEVELS 中全部致命级故障完全一致：actual=${JSON.stringify(actualFatal)} vs expected=${JSON.stringify(expectedFatal)}`,
  );
  assert.equal(actualFatal.length, 6, "现行注册表致命级故障应恰好为 6 个（含 FFI_BOUNDARY_FAULT）");
});

test("S2.7-1 K7 驱动原语逐拍验证：K7-D7 / K7-D8 / G-48 提交前不置 DEAD / 拆边注入故障不重复 release", () => {
  const S = "s271_k7_step:1:1";
  const rt = new Runtime(200_000, { gcAuditMode: "stress", gcCollectThreshold: Number.POSITIVE_INFINITY });
  rt.enter();

  const hookOrder: string[] = [];
  rt.defineType("HookF", {
    fields: ["label"],
    hook: (selfVal) => {
      const r = selfVal as Rec;
      const lbl = (r.f.label as { sb?: { text: string } })?.sb?.text ?? "?";
      hookOrder.push(lbl);
    },
  });
  rt.defineType("K7Node", { fields: ["h1", "h2", "e1", "e2"], hook: null });
  rt.defineGcType(1, { kind: "gc_ref", nullable: true });
  rt.defineGcType(2, {
    kind: "struct",
    typeKey: "K7Node",
    fields: [
      { name: "e1", descIdx: 1 },
      { name: "e2", descIdx: 1 },
    ],
  });

  // 存活节点 live（另有栈根），环节点 w1 <-> w2，且 w1.e2 -> live
  const live = rt.gcAlloc(
    "K7Node",
    rt.rec("K7Node", { h1: rt.rec("HookF", { label: rt.literal("live_1") }, S), h2: rt.int(0n, "i64"), e1: null, e2: null }, S),
    S,
    null,
    2,
  );
  const liveCell = rt.decl("live", live, true, S);
  const sf = rt.gcShadowPush("k7_driver", 1, ["live"], S);
  rt.gcShadowSet(sf, 0, live, S);
  rt.gcShadowBindCell(sf, 0, liveCell, S);

  rt.enter();
  const sfSetup = rt.gcShadowPush("k7_setup", 2, ["w1", "w2"], S);
  const w1 = rt.gcAlloc(
    "K7Node",
    rt.rec(
      "K7Node",
      {
        h1: rt.rec("HookF", { label: rt.literal("w1_h1") }, S),
        h2: rt.rec("HookF", { label: rt.literal("w1_h2") }, S),
        e1: null,
        e2: rt.gcRetain(live, S),
      },
      S,
    ),
    S,
    null,
    2,
  );
  const w1Cell = rt.decl("w1", w1, true, S);
  rt.gcShadowSet(sfSetup, 0, w1, S);
  rt.gcShadowBindCell(sfSetup, 0, w1Cell, S);
  const w2 = rt.gcAlloc(
    "K7Node",
    rt.rec(
      "K7Node",
      {
        h1: rt.rec("HookF", { label: rt.literal("w2_h1") }, S),
        h2: rt.int(0n, "i64"),
        e1: rt.gcRetain(w1, S),
        e2: null,
      },
      S,
    ),
    S,
    null,
    2,
  );
  const w2Cell = rt.decl("w2", w2, true, S);
  rt.gcShadowSet(sfSetup, 1, w2, S);
  rt.gcShadowBindCell(sfSetup, 1, w2Cell, S);
  (w1.obj.cell.value as Rec).f.e1 = rt.gcRetain(w2, S);
  const wk1 = rt.gcWeakCreate(w1, S);
  const wk2 = rt.gcWeakCreate(w2, S);
  // 退出内层作用域释放外部引用，使 w1 <-> w2 成为不可达强环
  rt.gcShadowPop(sfSetup, S);
  rt.exit(S);

  const dom = rt.getGcDomainForTest();
  assert.equal(live.obj.rc, 2, "拆边前 live.rc 须为 2");
  assert.equal(w1.obj.rc, 1, "拆边前 w1.rc 须为 1");
  assert.equal(w2.obj.rc, 1, "拆边前 w2.rc 须为 1");
  assert.equal(rt.gcWeakIsAlive(wk1, S), true);

  // Step 1: 标记并冻结 W（不置 DEAD，G-48）
  const st = rt.gcSweepBegin(S);
  assert.equal(st.subStep, "WeakInval");
  assert.equal(dom.inFinalizer, true);
  assert.notEqual(live.obj.flags & JN_GC_FLAG_MARKED, 0, "live 须被标记");
  assert.equal(w1.obj.flags & JN_GC_FLAG_DEAD, 0, "G-48：冻结 W 时 w1 不得置 DEAD");
  assert.equal(w2.obj.flags & JN_GC_FLAG_DEAD, 0, "G-48：冻结 W 时 w2 不得置 DEAD");

  // 拆边前未调 sweepInvalidateWeak 必失败关闭（FC-S271-4 / FC-S271-8）
  assert.throws(() => rt.sweepDetachEdge(w1.obj.id, 1, { site: S }), /FC-S271-8|Detach/);

  // Step 2: 失效 W 全部弱项（仍不置 DEAD，G-48）
  rt.sweepInvalidateWeak(S);
  assert.equal(st.subStep, "Detach");
  assert.equal(w1.obj.flags & JN_GC_FLAG_DEAD, 0, "G-48：弱项失效后 w1 仍不得置 DEAD");
  assert.equal(w2.obj.flags & JN_GC_FLAG_DEAD, 0, "G-48：弱项失效后 w2 仍不得置 DEAD");
  assert.equal(rt.gcWeakIsAlive(wk1, S), false, "K7-D7：拆边前弱项必须已失效");
  assert.equal(rt.gcWeakUpgrade(wk1, S), null, "K7-D7：拆边前 upgrade() 必得 null");
  assert.equal(rt.gcWeakUpgrade(wk2, S), null, "K7-D7：w2 弱项同样已失效");

  // Step 3: Pass 1 拆边遍（逐对象逐边）
  assert.equal(rt.sweepSkipNonWhiteDetach(live.obj.id, S).outcome, "OK");
  assert.throws(() => rt.sweepSkipNonWhiteDetach(w1.obj.id, S), /FC-S271-8/, "禁止跳过白对象");
  // w1.e1 -> w2（W 内边：只清槽不动 rc）
  assert.equal(rt.sweepDetachEdge(w1.obj.id, 1, { site: S }).outcome, "OK");
  assert.equal(w2.obj.rc, 1, "K7-D7：W 内边拆边绝不得修改 w2.rc");
  assert.equal(live.obj.rc, 2);
  // w1.e2 -> live（存活出边：rc-- 恰好一次 + 立即清槽，且注入首次可恢复故障）
  const detFault = rt.sweepDetachEdge(w1.obj.id, 2, { injectFault: true, site: S });
  assert.equal(detFault.outcome, "RECOVERABLE_FAULT", "拆边中途可注入首次可恢复故障");
  assert.equal(live.obj.rc, 1, "存活出边须精确 rc-- 一次");
  assert.equal((w1.obj.cell.value as Rec).f.e2, null, "清槽先于故障返回");
  assert.equal(w1.obj.flags & JN_GC_FLAG_DEAD, 0, "G-48：拆边中途 w1 仍不得置 DEAD");
  // 重访已拆边必失败关闭（防重复 release）
  assert.throws(() => rt.sweepDetachEdge(w1.obj.id, 2, { site: S }), /FC-S271-8/, "已拆边绝不得重做");
  assert.equal(live.obj.rc, 1, "拦截重访后 live.rc 保持 1");
  // w2.e1 -> w1（W 内边）与 w2.e2 空槽
  assert.equal(rt.sweepDetachEdge(w2.obj.id, 1, { site: S }).outcome, "OK");
  assert.equal(w1.obj.rc, 1, "K7-D7：W 内边绝不动 w1.rc");
  assert.equal(rt.sweepDetachEdge(w2.obj.id, 2, { site: S }).outcome, "OK");
  assert.equal(rt.sweepFinishDetachPass(S).outcome, "OK");
  assert.equal(st.subStep, "Teardown");
  assert.equal(w1.obj.flags & JN_GC_FLAG_DEAD, 0, "G-48：拆边遍结束时 w1 仍不得置 DEAD");
  assert.equal(w2.obj.flags & JN_GC_FLAG_DEAD, 0, "G-48：拆边遍结束时 w2 仍不得置 DEAD");

  // Step 4: Pass 2 原生 teardown 遍（K7Node 4 字段逆声明序：e2, e1, h2, h1）
  assert.equal(rt.sweepSkipNonWhiteTeardown(live.obj.id, S).outcome, "OK");
  for (let f = 1; f <= 3; f++) {
    const r = rt.sweepTeardownField(w1.obj.id, f, { site: S });
    assert.equal(r.outcome, "OK");
    assert.equal(r.committed, false, `G-48：w1 字段 ${f}/4 未完不得提交`);
    assert.equal(w1.obj.flags & JN_GC_FLAG_DEAD, 0, `G-48：w1 字段 ${f}/4 未完不得置 DEAD`);
  }
  const rW1Last = rt.sweepTeardownField(w1.obj.id, 4, { site: S });
  assert.equal(rW1Last.outcome, "OK");
  assert.equal(rW1Last.committed, true, "G-48：w1 末字段完成即提交");
  assert.notEqual(w1.obj.flags & JN_GC_FLAG_DEAD, 0, "G-48：w1 提交时置 DEAD");
  assert.equal(w2.obj.flags & JN_GC_FLAG_DEAD, 0, "G-48：w2 尚未 teardown，仍不得置 DEAD");
  assert.throws(() => rt.sweepTeardownField(w1.obj.id, 1, { site: S }), /FC-S271-8/, "已提交对象不得重做");

  for (let f = 1; f <= 3; f++) {
    assert.equal(rt.sweepTeardownField(w2.obj.id, f, { site: S }).committed, false);
  }
  assert.equal(rt.sweepTeardownField(w2.obj.id, 4, { site: S }).committed, true);
  assert.notEqual(w2.obj.flags & JN_GC_FLAG_DEAD, 0);
  assert.equal(rt.sweepFinishTeardownPass(S).outcome, "OK");
  assert.deepEqual(hookOrder, ["w1_h2", "w1_h1", "w2_h1"], "非 gc 字段钩子须按声明逆序各执行 1 次");

  // Step 5: Reset 复位（K7-D8）
  const summary = rt.sweepResetFlags(S);
  assert.equal(summary.whiteCount, 2);
  assert.equal(summary.collectedCount, 2);
  assert.equal(live.obj.flags & JN_GC_FLAG_MARKED, 0, "K7-D8：结束后存活对象 MARKED 须清零");
  assert.equal(dom.inFinalizer, false, "K7-D8：结束后 inFinalizer 须复位");
  assert.equal(dom.sweepState, null);
  assert.equal(dom.liveObjs.size, 1);
  assert.equal(dom.traceableLiveCount, 1);
  assert.equal(live.obj.rc, 1);

  // 正常退出清理 live，确认无泄漏、traceableLiveCount 归 0
  rt.exit(S);
  rt.gcShadowPop(sf, S);
  assert.equal(dom.traceableLiveCount, 0, "补充 6：全部可追踪对象死后 traceableLiveCount 归 0");
  assert.equal(rt.endGcDomain().residual.length, 0);
  assert.deepEqual(rt.leaks(), []);
});

test("S2.7-1 补充 3：rc_zero 与 sweep 原生 teardown 等价探针（钩子顺序、次数、res.live 与 FC-17 一致）", () => {
  const S = "s271_equiv:1:1";
  const runScenario = (mode: "rc_zero" | "sweep") => {
    const rt = new Runtime(200_000, { gcAuditMode: "stress", gcCollectThreshold: Number.POSITIVE_INFINITY });
    rt.enter();
    const order: string[] = [];
    rt.defineType("SubHook", {
      fields: ["name"],
      hook: (v) => {
        order.push(((v as Rec).f.name as { sb: { text: string } }).sb.text);
      },
    });
    rt.defineEnum("PayEnum", {
      variants: ["One"],
      hook: (v) => {
        order.push(`enum:${(v as EnumV).v}`);
      },
    });
    rt.defineType("Payload", { fields: ["a", "b", "bx", "xs", "en", "next"], hook: null });
    rt.defineGcType(1, { kind: "gc_ref", nullable: true });
    rt.defineGcType(2, { kind: "struct", typeKey: "Payload", fields: [{ name: "next", descIdx: 1 }] });

    const bx = rt.box("SubHook", rt.rec("SubHook", { name: rt.literal("in_box") }, S), S);
    const xs = rt.vec("SubHook", S);
    rt.push(xs, rt.rec("SubHook", { name: rt.literal("v0") }, S), S);
    rt.push(xs, rt.rec("SubHook", { name: rt.literal("v1") }, S), S);
    const en = rt.enumv("PayEnum", "One", [rt.rec("SubHook", { name: rt.literal("in_enum") }, S)]);
    const rec = rt.rec(
      "Payload",
      {
        a: rt.rec("SubHook", { name: rt.literal("f_a") }, S),
        b: rt.rec("SubHook", { name: rt.literal("f_b") }, S),
        bx,
        xs,
        en,
        next: null,
      },
      S,
    );
    const g = rt.gcAlloc("Payload", rec, S, null, 2);
    if (mode === "sweep") {
      (g.obj.cell.value as Rec).f.next = rt.gcRetain(g, S);
      rt.gcRelease(g, S);
      const res = rt.gcCollectNowForTest(S);
      assert.equal(res.collectedCount, 1);
    } else {
      rt.gcRelease(g, S);
    }
    rt.gcAuditNow(S);
    assert.equal(bx.res.live, false, `${mode}: Box 原生壳须释放`);
    assert.equal(xs.buf.res.live, false, `${mode}: Vec 缓冲须释放`);
    const hooks = rt.getUserDropHookCallsForTest();
    const leaks = rt.leaks();
    assert.deepEqual(leaks, [], `${mode}: 零泄漏`);
    assert.equal(rt.endGcDomain().residual.length, 0);
    rt.exit(S);
    return { order, hooks };
  };

  const rcRes = runScenario("rc_zero");
  const swRes = runScenario("sweep");
  assert.deepEqual(swRes.order, rcRes.order, "sweep 与 rc_zero 钩子调用顺序须完全一致");
  assert.equal(swRes.hooks, rcRes.hooks, "sweep 与 rc_zero 用户钩子调用次数须完全一致");
  assert.equal(swRes.hooks, 7, "应精确运行 7 次用户钩子（enum + 6 个 SubHook）");
});

test("S2.7-1 补充 4：先拆边后原生 teardown 全 9 类容器/宿主覆盖（零 TypeConfusion / DOUBLE_DROP / 泄漏）", () => {
  const S = "s271_9hosts:1:1";
  const rt = new Runtime(300_000, { gcAuditMode: "stress", gcCollectThreshold: Number.POSITIVE_INFINITY });
  rt.enter();

  let hookCount = 0;
  rt.defineType("Tag", {
    fields: ["k"],
    hook: () => {
      hookCount += 1;
    },
  });
  rt.defineType("DynImpl", { fields: ["g", "t"], hook: null });
  rt.defineType("AllHosts", {
    fields: ["st", "bx", "vc", "sb", "enTup", "enRec", "rs", "hDyn", "hFn", "tag"],
    hook: null,
  });
  rt.defineEnum("MyEn", { variants: ["TupV", "RecV"], recordFields: { RecV: ["t", "g"] } });

  // 描述符表覆盖全部 9 类宿主
  rt.defineGcType(1, { kind: "gc_ref", nullable: true });
  rt.defineGcType(2, { kind: "struct", typeKey: "DynImpl", fields: [{ name: "g", descIdx: 1 }] });
  rt.defineGcType(3, { kind: "heap_box", innerIdx: 1 });
  rt.defineGcType(4, { kind: "whitebox", container: "Vec", elemIdx: 1 });
  rt.defineGcType(5, { kind: "whitebox", container: "SlotBuf", elemIdx: 1 });
  rt.defineGcType(6, {
    kind: "enum",
    typeKey: "MyEn",
    variants: [
      { name: "TupV", payloadKind: "tuple", fields: [{ key: 0, descIdx: 1 }] },
      { name: "RecV", payloadKind: "record", fields: [{ key: "g", descIdx: 1 }] },
    ],
  });
  rt.defineGcType(7, { kind: "result", okIdx: 1 });
  rt.defineGcType(8, { kind: "erased_heap_dyn", traitKey: "Tr" });
  rt.defineGcType(9, { kind: "erased_heap_fn" });
  rt.defineGcType(10, { kind: "closure_env", closureId: "c1", slots: [{ envIdx: 0, name: "cap", descIdx: 1 }] });
  rt.defineGcType(11, {
    kind: "struct",
    typeKey: "AllHosts",
    fields: [
      { name: "st", descIdx: 2 },
      { name: "bx", descIdx: 3 },
      { name: "vc", descIdx: 4 },
      { name: "sb", descIdx: 5 },
      { name: "enTup", descIdx: 6 },
      { name: "enRec", descIdx: 6 },
      { name: "rs", descIdx: 7 },
      { name: "hDyn", descIdx: 8 },
      { name: "hFn", descIdx: 9 },
    ],
  });

  // 构造自环宿主 AllHosts（含全部 9 类容器）+ 独立 gc fn 环
  const bx = rt.box("gc?", null, S, null, 1);
  const vc = rt.vec("gc?", S);
  const sb = rt.callStatic("SlotBuf", "new", [rt.int(4n, "isize")], S) as SlotBufV;
  const dynBox = rt.box("DynImpl", rt.rec("DynImpl", { g: null, t: rt.rec("Tag", { k: rt.int(1n, "i64") }, S) }, S), S, null, 2);
  const hfnCapCell = rt.decl("cap", null, true, S);
  // 从 scope 取出独占给 hfn/SlotBuf 环境（避免 scope 重复释放）
  const CellCtor = hfnCapCell.constructor as new (
    id: number,
    name: string,
    v: unknown,
    st: "alive",
    owned: boolean,
    site: string,
    ty: null,
  ) => typeof hfnCapCell;
  const capCell = new CellCtor(999_001, "cap", null, "alive", true, S, null);
  const hFnBox = rt.boxFn(() => rt.int(0n, "i64"), [capCell], S, 10);

  const stRec = rt.rec("DynImpl", { g: null, t: rt.rec("Tag", { k: rt.int(2n, "i64") }, S) }, S);
  const enTup = rt.enumv("MyEn", "TupV", [null, rt.rec("Tag", { k: rt.int(3n, "i64") }, S)]);
  const enRec = rt.enumv("MyEn", "RecV", [rt.rec("Tag", { k: rt.int(4n, "i64") }, S), null]);
  const rsOk = rt.ok(null);

  const hostVal = rt.rec(
    "AllHosts",
    {
      st: stRec,
      bx,
      vc,
      sb,
      enTup,
      enRec,
      rs: rsOk,
      hDyn: dynBox,
      hFn: hFnBox,
      tag: rt.rec("Tag", { k: rt.int(5n, "i64") }, S),
    },
    S,
  );
  rt.enter();
  const sf9 = rt.gcShadowPush("all_hosts_setup", 2, ["gHost", "gFn"], S);
  const gHost = rt.gcAlloc("AllHosts", hostVal, S, null, 11);
  const gHostCell = rt.decl("gHost", gHost, true, S);
  rt.gcShadowSet(sf9, 0, gHost, S);
  rt.gcShadowBindCell(sf9, 0, gHostCell, S);

  // 往全部 9 类容器填入指向 gHost 自身的强边
  stRec.f.g = rt.gcRetain(gHost, S);
  bx.cell.value = rt.gcRetain(gHost, S);
  rt.push(vc, rt.gcRetain(gHost, S), S);
  sb.cells[0] = new CellCtor(999_003, "SlotBuf[0]", rt.gcRetain(gHost, S), "alive", true, S, null);
  enTup.p[0] = rt.gcRetain(gHost, S);
  enRec.p[1] = rt.gcRetain(gHost, S);
  (rsOk as { v: unknown }).v = rt.gcRetain(gHost, S);
  (dynBox.cell.value as Rec).f.g = rt.gcRetain(gHost, S);
  capCell.value = rt.gcRetain(gHost, S);

  // 另建一个 gc fn 自环覆盖裸 hfn 宿主
  const gcFnCap = new CellCtor(999_002, "gc_fn_cap", null, "alive", true, S, null);
  const gFn = rt.gcFn(() => rt.int(0n, "i64"), [gcFnCap], S, 10);
  const gFnCell = rt.decl("gFn", gFn, true, S);
  rt.gcShadowSet(sf9, 1, gFn, S);
  rt.gcShadowBindCell(sf9, 1, gFnCell, S);
  gcFnCap.value = rt.gcRetain(gFn, S);

  // 退出内层作用域释放外部强引用，两个环均不可达
  rt.gcShadowPop(sf9, S);
  rt.exit(S);
  assert.equal(gHost.obj.rc, 9, "9 类容器各持 1 条自环强边");
  assert.equal(gFn.obj.rc, 1, "gc fn 环境持 1 条自环强边");

  const res = rt.gcCollectNowForTest(S);
  assert.equal(res.whiteCount, 2);
  assert.equal(res.collectedCount, 2);
  assert.equal(hookCount, 5, "AllHosts 内全部 5 个非 gc Tag 钩子须精确运行 1 次");
  assert.equal(bx.res.live, false, "heap_box 须释放");
  assert.equal(vc.buf.res.live, false, "Vec 缓冲须释放");
  assert.equal(sb.res.live, false, "SlotBuf 缓冲须释放");
  assert.equal(dynBox.res.live, false, "heap dyn 盒须释放");
  assert.equal(hFnBox.res.live, false, "heap fn 盒须释放");
  assert.equal(capCell.dead, true, "heap fn 环境单元须已析构");
  assert.equal(gcFnCap.dead, true, "gc fn 环境单元须已析构");

  rt.exit(S);
  assert.equal(rt.endGcDomain().residual.length, 0);
  assert.deepEqual(rt.leaks(), []);
});

test("S2.7-1 补充 6 / 补充 7 / 失败关闭：traceableLiveCount 守卫、Fatal 出口干净关域、非 Fault 即抛与触发门控", () => {
  const S = "s271_fc:1:1";

  // 1) 补充 6：rc_zero 全部死掉后 traceableLiveCount 归 0 + 篡改触发断言
  {
    const rt = new Runtime(100_000, { gcAuditMode: "stress", gcCollectThreshold: Number.POSITIVE_INFINITY });
    rt.enter();
    rt.defineGcType(1, { kind: "gc_ref", nullable: true });
    rt.defineGcType(2, { kind: "struct", typeKey: "L", fields: [{ name: "n", descIdx: 1 }] });
    const sfL = rt.gcShadowPush("traceable_cnt", 2, ["a", "b"], S);
    const a = rt.gcAlloc("L", rt.rec("L", { n: null }, S), S, null, 2);
    const aCell = rt.decl("a", a, true, S);
    rt.gcShadowSet(sfL, 0, a, S);
    rt.gcShadowBindCell(sfL, 0, aCell, S);
    const b = rt.gcAlloc("Plain", rt.int(1n, "i64"), S, null, 0);
    const bCell = rt.decl("b", b, true, S);
    rt.gcShadowSet(sfL, 1, b, S);
    rt.gcShadowBindCell(sfL, 1, bCell, S);
    const dom = rt.getGcDomainForTest();
    assert.equal(dom.traceableLiveCount, 1);
    rt.dropCell(aCell, S);
    assert.equal(dom.traceableLiveCount, 0, "所有 typeIdx > 0 对象经 rc_zero 死后 traceableLiveCount 必归 0");
    assert.equal(shouldTriggerFallbackCollect(dom), false, "无 typeIdx > 0 活对象时不触发自动收集");
    // 人为篡改计数 → assertTraceableLiveCountConsistent 必抛内部断言
    dom.traceableLiveCount = 99;
    assert.throws(() => assertTraceableLiveCountConsistent(rt.getGcHostForTest(), dom, S), /traceableLiveCount/);
    dom.traceableLiveCount = 0;
    rt.gcShadowPop(sfL, S);
    rt.exit(S);
    assert.equal(rt.endGcDomain().residual.length, 0);
  }

  // 2) 补充 7：Fatal 出口（二次故障与自身致命 OUT_OF_MEMORY）经 runOneInner 返回 fault、closeGcDomain 无二次断言
  {
    const ld = load([], 100_000, null, { gcAuditMode: "stress", gcCollectThreshold: Number.POSITIVE_INFINITY });
    const rt = ld.rt;
    rt.defineType("BoomOom", {
      fields: ["x"],
      hook: () => {
        throw new Fault("OUT_OF_MEMORY", "模拟钩子致命 OOM", S);
      },
    });
    rt.defineType("CycOom", { fields: ["h", "next"], hook: null });
    rt.defineGcType(1, { kind: "gc_ref", nullable: true });
    rt.defineGcType(2, { kind: "struct", typeKey: "CycOom", fields: [{ name: "next", descIdx: 1 }] });

    const out = runOne(ld, "fatal_oom_sweep", () => {
      const a = rt.gcAlloc("CycOom", rt.rec("CycOom", { h: rt.rec("BoomOom", { x: rt.int(1n, "i64") }, S), next: null }, S), S, null, 2);
      (a.obj.cell.value as Rec).f.next = rt.gcRetain(a, S);
      rt.gcRelease(a, S);
      rt.gcCollectNowForTest(S);
      return rt.int(0n, "i64");
    });
    assert.equal(out.kind, "fault", `致命 OOM 须归 fault，实得 ${out.kind}: ${out.detail}`);
    assert.equal(out.fault, "OUT_OF_MEMORY", "自身致命故障照报原名，不得改写为 FAULT_DURING_TEARDOWN");
    assert.equal(rt.getGcDomainForTest().closed, true, "runOneInner 异常出口须无二次断言干净关闭域");
    assert.equal(rt.getGcDomainForTest().sweepState, null, "closeGcDomain 须清空残留 sweepState");
  }

  // 3) 补充 7：非 Fault 异常（Violation）原样抛出、不续做后续对象
  {
    const rt = new Runtime(100_000, { gcAuditMode: "off", gcCollectThreshold: Number.POSITIVE_INFINITY });
    rt.enter();
    let secondRan = false;
    rt.defineType("ViolHook", {
      fields: ["kind"],
      hook: (v) => {
        const k = ((v as Rec).f.kind as { sb: { text: string } }).sb.text;
        if (k === "viol") throw new Violation("UAF", "模拟非 Fault 违例", S);
        secondRan = true;
      },
    });
    rt.defineType("CycV", { fields: ["h", "next"], hook: null });
    rt.defineGcType(1, { kind: "gc_ref", nullable: true });
    rt.defineGcType(2, { kind: "struct", typeKey: "CycV", fields: [{ name: "next", descIdx: 1 }] });
    const a = rt.gcAlloc("CycV", rt.rec("CycV", { h: rt.rec("ViolHook", { kind: rt.literal("viol") }, S), next: null }, S), S, null, 2);
    const b = rt.gcAlloc("CycV", rt.rec("CycV", { h: rt.rec("ViolHook", { kind: rt.literal("ok") }, S), next: rt.gcRetain(a, S) }, S), S, null, 2);
    (a.obj.cell.value as Rec).f.next = rt.gcRetain(b, S);
    rt.gcRelease(a, S);
    rt.gcRelease(b, S);
    expectViolation("UAF", () => rt.gcCollectNowForTest(S));
    assert.equal(secondRan, false, "非 Fault 异常必须立即抛出，绝不续做后续白对象");
    rt.closeGcDomain();
    rt.exit(S);
  }

  // 4) FC-S271-1 门控：inFinalizer 期间不触发收集 + rc_only 不触发 + 非法构造选项失败关闭
  {
    const rt = new Runtime(100_000, { gcAuditMode: "off", gcCollectThreshold: 1, gcCollectGrowthFactor: 1 });
    rt.enter();
    rt.defineGcType(1, { kind: "gc_ref", nullable: true });
    rt.defineGcType(2, { kind: "struct", typeKey: "N", fields: [{ name: "n", descIdx: 1 }] });
    let allocInsideHookOk = false;
    rt.defineType("HookAlloc", {
      fields: ["x"],
      hook: () => {
        // 归零析构钩子内（inFinalizer = true）分配新可追踪对象，绝不得重入触发收集
        const dom = rt.getGcDomainForTest();
        assert.equal(dom.inFinalizer, true);
        assert.equal(shouldTriggerFallbackCollect(dom), false);
        const tmp = rt.gcAlloc("N", rt.rec("N", { n: null }, S), S, null, 2);
        rt.gcRelease(tmp, S);
        allocInsideHookOk = true;
      },
    });
    const host = rt.gcAlloc("Host", rt.rec("Host", { h: rt.rec("HookAlloc", { x: rt.int(1n, "i64") }, S) }, S), S, null, 0);
    const beforeCols = rt.getGcDomainForTest().sweepStats.collections;
    rt.gcRelease(host, S);
    assert.equal(allocInsideHookOk, true);
    assert.equal(rt.getGcDomainForTest().sweepStats.collections, beforeCols, "inFinalizer 期间分配绝不得触发收集");

    // 独立锁死 V6：仅置 inFinalizer=true（destroying=false、sweepState=null、traceableLiveCount=1、allocs>=threshold）
    const liveN = rt.gcAlloc("N", rt.rec("N", { n: null }, S), S, null, 2);
    const dom = rt.getGcDomainForTest();
    dom.allocsSinceCollect = dom.collectThreshold;
    dom.inFinalizer = true;
    assert.equal(dom.destroying, false);
    assert.equal(dom.sweepState, null);
    assert.equal(dom.traceableLiveCount, 1);
    assert.equal(
      shouldTriggerFallbackCollect(dom),
      false,
      "FC-S271-1 / V6：仅 inFinalizer=true 时也绝不得触发自动收集",
    );
    assert.throws(() => rt.gcSweepBegin(S), /FC-S271-1|inFinalizer/, "FC-S271-1：inFinalizer 期间手动 gcSweepBegin 必须失败关闭");
    dom.inFinalizer = false;
    rt.gcRelease(liveN, S);
    assert.equal(rt.endGcDomain().residual.length, 0);
    rt.exit(S);

    const rtRcOnly = new Runtime(100_000, { gcPolicy: "rc_only", gcCollectThreshold: 1, gcCollectGrowthFactor: 1 });
    const g = rtRcOnly.gcAlloc("N", rtRcOnly.rec("N", { n: null }, S), S, null, 0);
    assert.equal(shouldTriggerFallbackCollect(rtRcOnly.getGcDomainForTest()), false, "rc_only 永不触发自动收集");
    rtRcOnly.gcRelease(g, S);
    rtRcOnly.closeGcDomain();

    assert.throws(() => new Runtime(10_000, { gcCollectThreshold: 0 }), /gcCollectThreshold/);
    assert.throws(() => new Runtime(10_000, { gcCollectGrowthFactor: 0.5 }), /gcCollectGrowthFactor/);
  }

  // 5) FC-S271-5：拆边遇存活对象 rc 归零（人为制造 rc 不足 1）必抛内部断言，绝不静默调 gcRelease
  {
    const rt = new Runtime(100_000, { gcAuditMode: "off", gcCollectThreshold: Number.POSITIVE_INFINITY });
    rt.enter();
    rt.defineGcType(1, { kind: "gc_ref", nullable: true });
    rt.defineGcType(2, {
      kind: "struct",
      typeKey: "Bad2",
      fields: [
        { name: "selfRef", descIdx: 1 },
        { name: "toLive", descIdx: 1 },
      ],
    });
    const live = rt.gcAlloc("Bad2", rt.rec("Bad2", { selfRef: null, toLive: null }, S), S, null, 2);
    const sf = rt.gcShadowPush("bad_rc2", 1, ["live"], S);
    rt.gcShadowSet(sf, 0, live, S);
    const w = rt.gcAlloc("Bad2", rt.rec("Bad2", { selfRef: null, toLive: rt.gcRetain(live, S) }, S), S, null, 2);
    (w.obj.cell.value as Rec).f.selfRef = rt.gcRetain(w, S);
    rt.gcRelease(w, S);
    // 人为制造计数缺陷：live 有外部根 + w->live 两条边，故意将 live.rc 改成 1
    live.obj.rc = 1;
    rt.gcSweepBegin(S);
    rt.sweepInvalidateWeak(S);
    rt.sweepDetachEdge(w.obj.id, 1, { site: S }); // W->W selfRef
    assert.throws(
      () => rt.sweepDetachEdge(w.obj.id, 2, { site: S }),
      /FC-S271-5|rc 归零/,
      "FC-S271-5：存活已标记对象拆边后 rc 归零必须抛内部断言",
    );
    rt.closeGcDomain();
    rt.exit(S);
  }
});

test("S2.7-1 返工 1（FC-S271-2 回归锁）：gcAlloc 与 gcFn 在途操作数保根 + 首次收集故障清理（4 路径）", () => {
  const S = "s271_fc2:1:1";

  // 1) gcAlloc 在途操作数 v 内的 gc 子对象无栈根时必须保活（对应撤回刀 M-FC2-1）
  {
    const rt = new Runtime(200_000, { gcAuditMode: "off", gcCollectThreshold: 1, gcCollectGrowthFactor: 1 });
    rt.enter();
    rt.defineType("Nd", { fields: ["a"], hook: null });
    rt.defineGcType(1, { kind: "gc_ref", nullable: true });
    rt.defineGcType(2, { kind: "struct", typeKey: "Nd", fields: [{ name: "a", descIdx: 1 }] });
    const sf = rt.gcShadowPush("fc2_alloc_root", 1, ["anchor"], S);
    const anchor = rt.gcAlloc("Nd", rt.rec("Nd", { a: null }, S), S, null, 2);
    const ac = rt.decl("anchor", anchor, true, S);
    rt.gcShadowSet(sf, 0, anchor, S);
    rt.gcShadowBindCell(sf, 0, ac, S);
    // child 仅由即将传入 gcAlloc 的在途操作数持有（无任何栈根）
    const child = rt.gcAlloc("Nd", rt.rec("Nd", { a: null }, S), S, null, 2);
    const parent = rt.gcAlloc("Nd", rt.rec("Nd", { a: child }, S), S, null, 2);
    const st = rt.getGcDomainForTest().sweepStats;
    assert.ok(st.collections >= 1, `gcAlloc 应触发过自动收集，实得 ${st.collections}`);
    assert.equal(child.obj.flags & JN_GC_FLAG_DEAD, 0, "FC-S271-2：gcAlloc 在途操作数内的 child 不得被清扫置 DEAD");
    assert.equal((parent.obj.cell.value as Rec).f.a, child);
    rt.gcRelease(parent, S);
    rt.gcShadowPop(sf, S);
    rt.exit(S);
    assert.equal(rt.endGcDomain().residual.length, 0);
  }

  // 2) gcAlloc 触发收集抛首次可恢复故障时，在途操作数 v 必须被析构且归还所持 gc 引用（对应撤回刀 M-FC2-2）
  {
    const rt = new Runtime(200_000, { gcAuditMode: "off", gcCollectThreshold: Number.POSITIVE_INFINITY });
    rt.enter();
    const hooks: string[] = [];
    rt.defineType("Hk", {
      fields: ["label"],
      hook: (sv) => {
        const l = ((sv as Rec).f.label as { sb: { text: string } }).sb.text;
        hooks.push(l);
        if (l === "boom") throw new Fault("DIVIDE_BY_ZERO", "fc2_gcAlloc_fault", S);
      },
    });
    rt.defineType("Nd", { fields: ["h", "a"], hook: null });
    rt.defineGcType(1, { kind: "gc_ref", nullable: true });
    rt.defineGcType(2, { kind: "struct", typeKey: "Nd", fields: [{ name: "a", descIdx: 1 }] });
    const mk = (lbl: string, a: GcRefV | null) =>
      rt.gcAlloc("Nd", rt.rec("Nd", { h: rt.rec("Hk", { label: rt.literal(lbl) }, S), a }, S), S, null, 2);

    const sf = rt.gcShadowPush("fc2_alloc_fault", 1, ["anchor"], S);
    const anchor = mk("anchor", null);
    const ac = rt.decl("anchor", anchor, true, S);
    rt.gcShadowSet(sf, 0, anchor, S);
    rt.gcShadowBindCell(sf, 0, ac, S);

    rt.enter();
    const sf2 = rt.gcShadowPush("fc2_mk_cycle", 1, ["c"], S);
    const c = mk("boom", null);
    const cc = rt.decl("c", c, true, S);
    rt.gcShadowSet(sf2, 0, c, S);
    rt.gcShadowBindCell(sf2, 0, cc, S);
    (c.obj.cell.value as Rec).f.a = rt.gcRetain(c, S);
    rt.gcShadowPop(sf2, S);
    rt.exit(S);

    rt.getGcDomainForTest().collectThreshold = 1;
    const rcBefore = anchor.obj.rc;
    let caught: unknown = null;
    try {
      mk("inflight", rt.gcRetain(anchor, S));
    } catch (e) {
      caught = e;
    }
    assert.ok(caught instanceof Fault && caught.fault === "DIVIDE_BY_ZERO", `应抛首次故障，实得 ${String(caught)}`);
    assert.ok(hooks.includes("inflight"), `FC-S271-2：gcAlloc 在途操作数的钩子须运行，hooks=${hooks.join(",")}`);
    assert.equal(anchor.obj.rc, rcBefore, "FC-S271-2：gcAlloc 在途操作数持有的 anchor 引用须归还");
    rt.gcShadowPop(sf, S);
    rt.exit(S);
    assert.equal(rt.endGcDomain().residual.length, 0);
    assert.deepEqual(rt.leaks(), []);
  }

  // 3) gcFn 在途环境盒 env 内的 gc 子对象无栈根时必须保活（对应撤回刀 M-FC2-3）
  {
    const rt = new Runtime(200_000, { gcAuditMode: "off", gcCollectThreshold: 1, gcCollectGrowthFactor: 1 });
    rt.enter();
    rt.defineType("Nd", { fields: ["a"], hook: null });
    rt.defineGcType(1, { kind: "gc_ref", nullable: true });
    rt.defineGcType(2, { kind: "struct", typeKey: "Nd", fields: [{ name: "a", descIdx: 1 }] });
    rt.defineGcType(3, { kind: "closure_env", closureId: "fc2_env", slots: [{ envIdx: 0, name: "cap", descIdx: 1 }] });

    const sampleCell = rt.decl("_ctor_probe", null, true, S);
    const CellCtor = sampleCell.constructor as new (
      id: number,
      name: string,
      v: unknown,
      st: "alive",
      owned: boolean,
      site: string,
      ty: null,
    ) => typeof sampleCell;

    const sf = rt.gcShadowPush("fc2_fn_root", 1, ["anchor"], S);
    const anchor = rt.gcAlloc("Nd", rt.rec("Nd", { a: null }, S), S, null, 2);
    const ac = rt.decl("anchor", anchor, true, S);
    rt.gcShadowSet(sf, 0, anchor, S);
    rt.gcShadowBindCell(sf, 0, ac, S);

    // child 仅被即将传入 gcFn 的环境盒 env 持有（无栈根）
    const child = rt.gcAlloc("Nd", rt.rec("Nd", { a: null }, S), S, null, 2);
    const envCell = new CellCtor(999_101, "cap", child, "alive", true, S, null);
    const fnObj = rt.gcFn(() => rt.int(0n, "i64"), [envCell], S, 3);
    const st = rt.getGcDomainForTest().sweepStats;
    assert.ok(st.collections >= 1, `gcFn 应触发过自动收集，实得 ${st.collections}`);
    assert.equal(child.obj.flags & JN_GC_FLAG_DEAD, 0, "FC-S271-2：gcFn 在途环境盒内的 child 不得被清扫置 DEAD");
    assert.equal(envCell.value, child);
    rt.gcRelease(fnObj, S);
    rt.gcShadowPop(sf, S);
    rt.exit(S);
    assert.equal(rt.endGcDomain().residual.length, 0);
  }

  // 4) gcFn 触发收集抛首次可恢复故障时，在途环境盒 env 必须被析构且归还所持 gc 引用（对应撤回刀 M-FC2-4）
  {
    const rt = new Runtime(200_000, { gcAuditMode: "off", gcCollectThreshold: Number.POSITIVE_INFINITY });
    rt.enter();
    const hooks: string[] = [];
    rt.defineType("Hk", {
      fields: ["label"],
      hook: (sv) => {
        const l = ((sv as Rec).f.label as { sb: { text: string } }).sb.text;
        hooks.push(l);
        if (l === "boom") throw new Fault("DIVIDE_BY_ZERO", "fc2_gcFn_fault", S);
      },
    });
    rt.defineType("Nd", { fields: ["h", "a"], hook: null });
    rt.defineGcType(1, { kind: "gc_ref", nullable: true });
    rt.defineGcType(2, { kind: "struct", typeKey: "Nd", fields: [{ name: "a", descIdx: 1 }] });
    rt.defineGcType(3, { kind: "closure_env", closureId: "fc2_env_fault", slots: [{ envIdx: 0, name: "cap", descIdx: 2 }] });

    const sampleCell = rt.decl("_ctor_probe2", null, true, S);
    const CellCtor = sampleCell.constructor as new (
      id: number,
      name: string,
      v: unknown,
      st: "alive",
      owned: boolean,
      site: string,
      ty: null,
    ) => typeof sampleCell;

    const mk = (lbl: string, a: GcRefV | null) =>
      rt.gcAlloc("Nd", rt.rec("Nd", { h: rt.rec("Hk", { label: rt.literal(lbl) }, S), a }, S), S, null, 2);

    const sf = rt.gcShadowPush("fc2_fn_fault", 1, ["anchor"], S);
    const anchor = mk("anchor", null);
    const ac = rt.decl("anchor", anchor, true, S);
    rt.gcShadowSet(sf, 0, anchor, S);
    rt.gcShadowBindCell(sf, 0, ac, S);

    rt.enter();
    const sf2 = rt.gcShadowPush("fc2_fn_mk_cycle", 1, ["c"], S);
    const c = mk("boom", null);
    const cc = rt.decl("c", c, true, S);
    rt.gcShadowSet(sf2, 0, c, S);
    rt.gcShadowBindCell(sf2, 0, cc, S);
    (c.obj.cell.value as Rec).f.a = rt.gcRetain(c, S);
    rt.gcShadowPop(sf2, S);
    rt.exit(S);

    rt.getGcDomainForTest().collectThreshold = 1;
    const rcBefore = anchor.obj.rc;
    const envPayload = rt.rec("Nd", { h: rt.rec("Hk", { label: rt.literal("inflight_fn") }, S), a: rt.gcRetain(anchor, S) }, S);
    const envCell = new CellCtor(999_102, "cap", envPayload, "alive", true, S, null);
    let caught: unknown = null;
    try {
      rt.gcFn(() => rt.int(0n, "i64"), [envCell], S, 3);
    } catch (e) {
      caught = e;
    }
    assert.ok(caught instanceof Fault && caught.fault === "DIVIDE_BY_ZERO", `应抛首次故障，实得 ${String(caught)}`);
    assert.ok(hooks.includes("inflight_fn"), `FC-S271-2：gcFn 在途环境盒的钩子须运行，hooks=${hooks.join(",")}`);
    assert.equal(envCell.dead, true, "FC-S271-2：gcFn 在途环境盒单元须已析构");
    assert.equal(anchor.obj.rc, rcBefore, "FC-S271-2：gcFn 在途环境盒持有的 anchor 引用须归还");
    rt.gcShadowPop(sf, S);
    rt.exit(S);
    assert.equal(rt.endGcDomain().residual.length, 0);
    assert.deepEqual(rt.leaks(), []);
  }
});

test("D353 / D355（替代原 S2.7-1 基线泄漏锁）：Vec / SlotBuf 首元素钩子抛可恢复故障后继续清理剩余元素并释放 buf，二次故障立即升格中止", () => {
  const S = "s271_vec_slotbuf_fault:1:1";

  // 1) Vec<Boom>：第 2 个元素钩子除零 → 继续析构第 3 个元素并释放 buf.res，0 泄漏
  {
    const rt = new Runtime(100_000, { gcAuditMode: "off" });
    rt.enter();
    rt.defineType("Boom", {
      fields: ["id"],
      hook: (v) => {
        const id = ((v as Rec).f.id as { v: bigint }).v;
        if (id === 2n) throw new Fault("DIVIDE_BY_ZERO", "vec elem #2 boom", S);
      },
    });
    const v = rt.vec("Boom", S);
    rt.push(v, rt.rec("Boom", { id: rt.int(1n, "i64") }, S), S);
    rt.push(v, rt.rec("Boom", { id: rt.int(2n, "i64") }, S), S);
    rt.push(v, rt.rec("Boom", { id: rt.int(3n, "i64") }, S), S);
    rt.decl("v", v, true, S);
    const evBeforeExit = rt.events.length;
    let caught: unknown = null;
    try {
      rt.exit(S);
    } catch (e) {
      caught = e;
    }
    assert.ok(caught instanceof Fault && caught.fault === "DIVIDE_BY_ZERO");
    assert.equal(v.buf.res.live, false, "D355：Vec 首次可恢复故障清理完剩余元素后须释放底层缓冲区");
    const exitEvs = rt.events.slice(evBeforeExit).map((e) => `${e.what}:${e.type}`);
    assert.deepEqual(
      exitEvs,
      ["inst:Boom", "inst:Boom", "inst:Boom", "buf:Vec<Boom>"],
      `D353/D355：3 个元素全部析构后释放 Vec<Boom> 缓冲，实得 ${exitEvs.join(",")}`,
    );
    assert.deepEqual(rt.leaks(), [], "D353/D355：Vec 首次可恢复故障拆除后应 0 泄漏");
    rt.closeGcDomain();
  }

  // 2) SlotBuf<Boom>：元素钩子首次可恢复故障继续清理剩余元素并释放 buf，0 泄漏
  {
    const rt = new Runtime(100_000, { gcAuditMode: "off" });
    rt.enter();
    rt.defineType("Boom", {
      fields: ["id"],
      hook: (v) => {
        const id = ((v as Rec).f.id as { v: bigint }).v;
        if (id === 2n) throw new Fault("DIVIDE_BY_ZERO", "slotbuf elem #2 boom", S);
      },
    });
    const sb = rt.callStatic("SlotBuf", "new", [rt.int(3n, "isize")], S) as SlotBufV;
    const probeCell = rt.decl("_sb_ctor", null, true, S);
    const CellCtor = probeCell.constructor as new (
      id: number,
      name: string,
      v: unknown,
      st: "alive",
      owned: boolean,
      site: string,
      ty: null,
    ) => typeof probeCell;
    sb.cells[0] = new CellCtor(999_201, "SlotBuf[0]", rt.rec("Boom", { id: rt.int(1n, "i64") }, S), "alive", true, S, null);
    sb.cells[1] = new CellCtor(999_202, "SlotBuf[1]", rt.rec("Boom", { id: rt.int(2n, "i64") }, S), "alive", true, S, null);
    sb.cells[2] = new CellCtor(999_203, "SlotBuf[2]", rt.rec("Boom", { id: rt.int(3n, "i64") }, S), "alive", true, S, null);
    rt.decl("sb", sb, true, S);
    const evBeforeExit = rt.events.length;
    let caught: unknown = null;
    try {
      rt.exit(S);
    } catch (e) {
      caught = e;
    }
    assert.ok(caught instanceof Fault && caught.fault === "DIVIDE_BY_ZERO");
    assert.equal(sb.res.live, false, "D355：SlotBuf 首次可恢复故障清理完剩余元素后须释放底层缓冲区");
    const exitEvs = rt.events.slice(evBeforeExit).map((e) => `${e.what}:${e.type}`);
    assert.deepEqual(
      exitEvs,
      ["inst:Boom", "inst:Boom", "inst:Boom", "buf:SlotBuf<?>"],
      `D353/D355：SlotBuf 3 个元素全部析构后释放 buf，实得 ${exitEvs.join(",")}`,
    );
    assert.deepEqual(rt.leaks(), [], "D353/D355：SlotBuf 首次可恢复故障拆除后应 0 泄漏");
    rt.closeGcDomain();
  }

  // 3) Vec<Boom> 二次故障立即升格 FAULT_DURING_TEARDOWN 中止，不再析构第 3 元素亦不继续释放 buf（D332 + D355）
  {
    const rt = new Runtime(100_000, { gcAuditMode: "off" });
    rt.enter();
    rt.defineType("Boom", {
      fields: ["id"],
      hook: (v) => {
        const id = ((v as Rec).f.id as { v: bigint }).v;
        if (id === 1n) throw new Fault("DIVIDE_BY_ZERO", "vec elem #1 boom", S);
        if (id === 2n) throw new Fault("INDEX_OUT_OF_BOUNDS", "vec elem #2 boom", S);
      },
    });
    const v = rt.vec("Boom", S);
    rt.push(v, rt.rec("Boom", { id: rt.int(1n, "i64") }, S), S);
    rt.push(v, rt.rec("Boom", { id: rt.int(2n, "i64") }, S), S);
    rt.push(v, rt.rec("Boom", { id: rt.int(3n, "i64") }, S), S);
    rt.decl("v", v, true, S);
    const evBeforeExit = rt.events.length;
    let caught: unknown = null;
    try {
      rt.exit(S);
    } catch (e) {
      caught = e;
    }
    assert.ok(caught instanceof Fault && caught.fault === "FAULT_DURING_TEARDOWN");
    assert.equal(v.buf.res.live, true, "D332+D355：二次故障致命中止时不得继续释放 buf");
    const exitEvs = rt.events.slice(evBeforeExit).map((e) => `${e.what}:${e.type}`);
    assert.deepEqual(exitEvs, ["inst:Boom", "inst:Boom"], `二次故障应即停，第 3 个 Boom 不得执行，实得 ${exitEvs.join(",")}`);
    rt.closeGcDomain();
  }
});

// ============================================================================
// S2.7-2：形式化域结束向量回放（K7 16/16，0 跳过）与 A13-R M5 / 核对补充 #2 专项锁
// ============================================================================

test("S2.7 形式化域结束向量回放：gc_teardown_k7_vectors.json 全部 16 条（K7-V01～K7-V16，0 跳过）", () => {
  interface K7Step {
    readonly step: number;
    readonly action: string;
    readonly args: Record<string, unknown>;
    readonly expectOutcome: string;
    readonly expectObserve: {
      readonly phase: string;
      readonly handleTableState: string;
      readonly domainSealed: boolean;
      readonly inFinalizer: boolean;
      readonly faultCount: number;
      readonly fatalCode: string;
      readonly diagnostics: readonly string[];
      readonly handleStates: Readonly<Record<string, string>>;
      readonly gcAlive: readonly number[];
      readonly gcCommitted: readonly number[];
      readonly gcMarked: readonly number[];
      readonly gcLiveRc: Readonly<Record<string, number>>;
      readonly liveEdgeReleaseCounts: Readonly<Record<string, number>>;
      readonly handleOpResult: string;
      readonly sweepCleanDeadObjs?: readonly number[];
    };
  }
  interface K7Vector {
    readonly id: string;
    readonly policy: "cyclic" | "rc_only_debug" | "rc_only_release";
    readonly initTopo: "standard" | "deferred_guard" | "retained_cross_live";
    readonly steps: readonly K7Step[];
    readonly finalExpect: {
      readonly terminalPhase: string;
      readonly fatalCode: string;
      readonly claimedFullCleanup: boolean;
      readonly diagnostics: readonly string[];
      readonly handleTableMeta: string;
      readonly arenaTableMeta: string;
      readonly handleDestroyCounts: Readonly<Record<string, number>>;
      readonly handleGenBumps: Readonly<Record<string, number>>;
      readonly gcTeardownCounts: Readonly<Record<string, number>>;
      readonly gcCommitted: readonly number[];
      readonly gcDead: readonly number[] | null;
      readonly gcMarked: readonly number[];
      readonly gcLiveRc: Readonly<Record<string, number>>;
      readonly liveEdgeReleaseCounts: Readonly<Record<string, number>>;
      readonly inFinalizer: boolean;
    };
  }
  interface K7File {
    readonly schemaVersion: number;
    readonly sentinelStepSemantics: Record<string, unknown>;
    readonly vectors: readonly K7Vector[];
  }

  const vecPath = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "formal", "vectors", "gc_teardown_k7_vectors.json");
  const data = JSON.parse(readFileSync(vecPath, "utf8")) as K7File;
  assert.equal(data.schemaVersion, 1, "K7 向量文件 schemaVersion 须为 1");
  assert.equal(data.vectors.length, 16, "K7 向量文件须含全部 16 条向量");

  // FC-S272-5：前置校验 4 个哨兵键完整存在，驱动按零值硬路由、绝不二次推断
  for (const key of [
    "Sweep_DetachEdge(obj=0, edgeIdx=0)",
    "Sweep_DetachEdge(obj>0, edgeIdx=0)",
    "Sweep_TeardownField(obj=0, field=0)",
    "Sweep_TeardownField(obj>0, field=0)",
  ]) {
    assert.ok(key in data.sentinelStepSemantics, `FC-S272-5：sentinelStepSemantics 缺少哨兵键 ${key}`);
  }

  let replayed = 0;
  for (const vec of data.vectors) {
    const S = `k7_${vec.id}:1:1`;
    const rtOpts =
      vec.policy === "cyclic"
        ? { gcPolicy: "cyclic" as const, gcAuditMode: "off" as const, gcCollectThreshold: Number.POSITIVE_INFINITY }
        : vec.policy === "rc_only_debug"
          ? { gcPolicy: "rc_only" as const, gcAuditMode: "off" as const, gcCollectThreshold: Number.POSITIVE_INFINITY }
          : {
              gcPolicy: "rc_only" as const,
              gcAuditMode: "off" as const,
              gcCollectThreshold: Number.POSITIVE_INFINITY,
              rcOnlyReleaseSimForTest: true,
            };
    const rt = new Runtime(200_000, rtOpts);
    rt.enter();

    // 注册非 gc 钩子与按 K7 小世界字段数对齐的宿主类型（fields 决定原生 teardown 步数：g1/g3 2 步，g2/g4 1 步，h1/h2 2 步，h3 1 步）
    rt.defineType("K7Hook", { fields: ["tag"], hook: () => {} });
    rt.defineType("K7Gc2", { fields: ["f2", "f1"], hook: null });
    rt.defineType("K7Gc1", { fields: ["f1"], hook: null });
    rt.defineType("K7H1", { fields: ["f2", "f1"], hook: null });
    rt.defineType("K7H2", { fields: ["f2", "g"], hook: null });
    rt.defineType("K7H3", { fields: ["f1"], hook: null });

    // 注册真实 GC 类型描述符（idx 1: gc_ref; idx 2: K7Gc2/K7Gc1 含 e1/e2; idx 3: K7H2 含 g）
    rt.defineGcType(1, { kind: "gc_ref", nullable: true });
    rt.defineGcType(2, {
      kind: "struct",
      typeKey: "K7GcNode",
      fields: [
        { name: "e1", descIdx: 1 },
        { name: "e2", descIdx: 1 },
      ],
    });
    rt.defineGcType(3, {
      kind: "struct",
      typeKey: "K7H2",
      fields: [{ name: "g", descIdx: 1 }],
    });

    const mkHook = (tag: string) => rt.rec("K7Hook", { tag: rt.literal(tag) }, S);
    const g1 = rt.gcAlloc("K7Gc2", rt.rec("K7Gc2", { e1: null, e2: null, f1: mkHook("g1_f1"), f2: mkHook("g1_f2") }, `${vec.id}:g1`), `${vec.id}:g1`, null, 2);
    const g2 = rt.gcAlloc("K7Gc1", rt.rec("K7Gc1", { e1: null, e2: null, f1: mkHook("g2_f1") }, `${vec.id}:g2`), `${vec.id}:g2`, null, 2);
    const g3 = rt.gcAlloc("K7Gc2", rt.rec("K7Gc2", { e1: null, e2: null, f1: mkHook("g3_f1"), f2: mkHook("g3_f2") }, `${vec.id}:g3`), `${vec.id}:g3`, null, 2);
    const g4 = rt.gcAlloc("K7Gc1", rt.rec("K7Gc1", { e1: null, e2: null, f1: mkHook("g4_f1") }, `${vec.id}:g4`), `${vec.id}:g4`, null, 2);
    assert.deepEqual([g1.obj.id, g2.obj.id, g3.obj.id, g4.obj.id], [1, 2, 3, 4], `${vec.id}：gc 对象 ID 须为 1..4`);

    // 建边：g1 <-> g2，g3 <-> g4；retained_cross_live 增加 g3.e2 -> g1
    (g1.obj.cell.value as Rec).f.e1 = rt.gcRetain(g2, S);
    (g2.obj.cell.value as Rec).f.e1 = rt.gcRetain(g1, S);
    (g3.obj.cell.value as Rec).f.e1 = rt.gcRetain(g4, S);
    (g4.obj.cell.value as Rec).f.e1 = rt.gcRetain(g3, S);
    if (vec.initTopo === "retained_cross_live") {
      (g3.obj.cell.value as Rec).f.e2 = rt.gcRetain(g1, S);
    }

    // 为全部 4 对象创建真实弱引用
    const weaks = [
      rt.gcWeakCreate(g1, S),
      rt.gcWeakCreate(g2, S),
      rt.gcWeakCreate(g3, S),
      rt.gcWeakCreate(g4, S),
    ];

    // 句柄 h1..h3（表项 idx = 0, 1, 2 对应模型 1, 2, 3）
    const h1 = rt.newHandle("K7H1", rt.rec("K7H1", { f1: mkHook("h1_f1"), f2: mkHook("h1_f2") }, S), S);
    const h2Fields: Record<string, Value> = { g: rt.gcRetain(g1, S), f2: mkHook("h2_f2") };
    if (vec.initTopo === "retained_cross_live") {
      // h2ReachesArena = true：保留句柄 h2 可达真实 BumpArena
      h2Fields.arena = rt.arenaNew(rt.int(64n, "isize"), S);
    }
    const h2 = rt.newHandle("K7H2", rt.rec("K7H2", h2Fields, S), S, null, 3);
    const h3 = rt.newHandle("K7H3", rt.rec("K7H3", { f1: mkHook("h3_f1") }, S), S);
    const handles = [h1, h2, h3];
    assert.deepEqual([h1.idx, h2.idx, h3.idx], [0, 1, 2], `${vec.id}：句柄表项序号须为 0..2`);

    // 活跃 guard 记录（供 S2_1_GuardRelease 按模型句柄号释放）
    const activeGuards = new Map<number, Value>();
    if (vec.initTopo === "deferred_guard" || vec.initTopo === "retained_cross_live") {
      const h2Loc = slotOf(rt, "init_h2", h2);
      const gr = rt.call(h2Loc, "get", [], S) as ResV;
      assert.equal(gr.ok, true, `${vec.id}：构图期对 h2 取 guard 须成功`);
      activeGuards.set(2, gr.v);
      // 析构 h2 主柄使其真实进入 Deferred（genBumps = 1）
      rt.dropValue(h2, S);
      // 清空构图期预置 minor 事件（K7 Init 从已处于 Deferred 的状态起跑，diags = []）
      rt.minorEvents.length = 0;
    }

    // 登记 @tls t1, t2（t2 持强边 -> g3 并挂进域复合根链表供第 2.2 步真实标记）
    rt.registerTlsSlotForTest({ id: 1, hook: () => {}, site: S });
    rt.registerTlsSlotForTest({ id: 2, gcRef: rt.gcRetain(g3, S), gcRefTypeIdx: 1, hook: () => {}, site: S });

    // 释放构图临时局部引用，断言初始 rc 与 GcTeardownK7.tla InitGcObj 精确一致
    rt.gcRelease(g1, S);
    rt.gcRelease(g2, S);
    rt.gcRelease(g3, S);
    rt.gcRelease(g4, S);
    const expectedInitRc =
      vec.initTopo === "retained_cross_live" ? { 1: 3, 2: 1, 3: 2, 4: 1 } : { 1: 2, 2: 1, 3: 2, 4: 1 };
    assert.deepEqual(rt.gcSnapshot().rcById, expectedInitRc, `${vec.id}：构图初始 rc 须与 TLA InitGcObj 一致`);

    let firstCycleLeakStep = -1;
    let firstS5DetachStep = -1;
    const gcIds = [1, 2, 3, 4] as const;

    for (const st of vec.steps) {
      let actualOutcome = "OK";
      switch (st.action) {
        case "EnterS2_1":
          actualOutcome = rt.domainTeardownEnterS2_1(S).outcome;
          break;
        case "S2_1_StartItem":
          actualOutcome = rt.domainTeardownS2_1StartItem(Number(st.args.handle) - 1, S).outcome;
          break;
        case "S2_1_DropField":
          actualOutcome = rt.domainTeardownS2_1DropField(Number(st.args.handle) - 1, Number(st.args.field), {
            injectFault: st.args.injectFault === true,
            site: S,
          }).outcome;
          break;
        case "S2_1_CommitItem":
          actualOutcome = rt.domainTeardownS2_1CommitItem(Number(st.args.handle) - 1, S).outcome;
          break;
        case "S2_1_HookTempGuardGet": {
          const hid = Number(st.args.handle);
          const hLoc = slotOf(rt, `tmp_g_${st.step}`, handles[hid - 1]!);
          const res = rt.call(hLoc, "get", [], S) as ResV;
          assert.equal(res.ok, true, `${vec.id} step ${st.step}: HookTempGuardGet 须成功`);
          activeGuards.set(hid, res.v);
          actualOutcome = "OK";
          break;
        }
        case "S2_1_GuardRelease": {
          const hid = Number(st.args.handle);
          const gv = activeGuards.get(hid);
          assert.ok(gv !== undefined, `${vec.id} step ${st.step}: 缺少句柄 ${hid} 的活跃 guard`);
          activeGuards.delete(hid);
          rt.dropValue(gv, S);
          actualOutcome = "OK";
          break;
        }
        case "S2_1_CascadeDropHandle": {
          const target = Number(st.args.target);
          rt.dropValue(handles[target - 1]!, S);
          actualOutcome = "OK";
          break;
        }
        case "S2_1_FinishToDrained":
          actualOutcome = rt.domainTeardownS2_1FinishToDrained(S).outcome;
          break;
        case "S2_2_MarkAndFreeze":
          actualOutcome = rt.domainTeardownS2_2MarkAndFreeze(S).outcome;
          break;
        case "Sweep_InvalidateWeak":
          actualOutcome = rt.domainTeardownSweepInvalidateWeak(S).outcome;
          break;
        case "Sweep_DetachEdge": {
          const obj = Number(st.args.obj);
          const edgeIdx = Number(st.args.edgeIdx);
          const injectFault = st.args.injectFault === true;
          if (rt.getGcDomainForTest().teardownCursor.phase === "S5" && obj > 0 && edgeIdx > 0 && firstS5DetachStep === -1) {
            firstS5DetachStep = st.step;
          }
          // 严格按 sentinelStepSemantics 零值硬路由，绝不二次推断
          if (obj === 0 && edgeIdx === 0) {
            actualOutcome = rt.domainTeardownSweepFinishDetachPass(S).outcome;
          } else if (obj > 0 && edgeIdx === 0) {
            actualOutcome = rt.domainTeardownSweepSkipNonWhiteDetach(obj, S).outcome;
          } else {
            actualOutcome = rt.domainTeardownSweepDetachEdge(obj, edgeIdx, { injectFault, site: S }).outcome;
          }
          break;
        }
        case "Sweep_TeardownField": {
          const obj = Number(st.args.obj);
          const field = Number(st.args.field);
          const injectFault = st.args.injectFault === true;
          // 严格按 sentinelStepSemantics 零值硬路由，绝不二次推断
          if (obj === 0 && field === 0) {
            actualOutcome = rt.domainTeardownSweepFinishTeardownPass(S).outcome;
          } else if (obj > 0 && field === 0) {
            actualOutcome = rt.domainTeardownSweepSkipNonWhiteTeardown(obj, S).outcome;
          } else {
            actualOutcome = rt.domainTeardownSweepTeardownField(obj, field, { injectFault, site: S }).outcome;
          }
          break;
        }
        case "Sweep_ResetFlags":
          actualOutcome = rt.domainTeardownSweepResetFlags(S).outcome;
          break;
        case "S2_3_SealAndDropTls":
          actualOutcome = rt.domainTeardownS2_3DropTls(Number(st.args.tlsId), {
            injectFault: st.args.injectFault === true,
            site: S,
          }).outcome;
          break;
        case "S3_UnregisterRoots":
          actualOutcome = rt.domainTeardownS3UnregisterRoots(S).outcome;
          break;
        case "S4_SealDomain":
          actualOutcome = rt.domainTeardownS4SealDomain(S).outcome;
          break;
        case "S5_Dispatch":
          actualOutcome = rt.domainTeardownS5Dispatch(S).outcome;
          break;
        case "S6_DrainPendingFree":
          actualOutcome = rt.domainTeardownS6DrainPendingFree(S).outcome;
          break;
        case "S7_ReleaseMetadata":
          actualOutcome = rt.domainTeardownS7ReleaseMetadata(S).outcome;
          break;
        case "ProbeHandleOp":
          actualOutcome = rt.domainTeardownProbeHandleOp(handles[Number(st.args.handle) - 1]!, S).outcome;
          break;
        default:
          assert.fail(`${vec.id} step ${st.step}: 未知动作 ${st.action}`);
      }

      if (firstCycleLeakStep === -1 && rt.minorEvents.some((e) => e.kind === "GC_CYCLE_LEAK_DETECTED")) {
        firstCycleLeakStep = st.step;
      }

      assert.equal(actualOutcome, st.expectOutcome, `${vec.id} step ${st.step} (${st.action}) outcome 失配`);
      const obs = rt.getDomainTeardownObservationForTest(3, gcIds);
      const exp = st.expectObserve;
      assert.equal(obs.phase, exp.phase, `${vec.id} step ${st.step}: phase 失配`);
      assert.equal(obs.handleTableState, exp.handleTableState, `${vec.id} step ${st.step}: handleTableState 失配`);
      assert.equal(obs.domainSealed, exp.domainSealed, `${vec.id} step ${st.step}: domainSealed 失配`);
      assert.equal(obs.inFinalizer, exp.inFinalizer, `${vec.id} step ${st.step}: inFinalizer 失配`);
      assert.equal(obs.faultCount, exp.faultCount, `${vec.id} step ${st.step}: faultCount 失配`);
      assert.equal(obs.fatalCode, exp.fatalCode, `${vec.id} step ${st.step}: fatalCode 失配`);
      assert.deepEqual(obs.diagnostics, [...exp.diagnostics], `${vec.id} step ${st.step}: diagnostics 失配`);
      assert.deepEqual(obs.handleStates, exp.handleStates, `${vec.id} step ${st.step}: handleStates 失配`);
      assert.deepEqual(obs.gcAlive, [...exp.gcAlive], `${vec.id} step ${st.step}: gcAlive 失配`);
      assert.deepEqual(obs.gcCommitted, [...exp.gcCommitted], `${vec.id} step ${st.step}: gcCommitted 失配`);
      assert.deepEqual(obs.gcMarked, [...exp.gcMarked], `${vec.id} step ${st.step}: gcMarked 失配`);
      assert.deepEqual(obs.gcLiveRc, exp.gcLiveRc, `${vec.id} step ${st.step}: gcLiveRc 失配`);
      assert.deepEqual(obs.liveEdgeReleaseCounts, exp.liveEdgeReleaseCounts, `${vec.id} step ${st.step}: liveEdgeReleaseCounts 失配`);
      assert.equal(obs.handleOpResult, exp.handleOpResult, `${vec.id} step ${st.step}: handleOpResult 失配`);
      if (exp.sweepCleanDeadObjs !== undefined) {
        assert.deepEqual(obs.gcDead, [...exp.sweepCleanDeadObjs], `${vec.id} step ${st.step}: sweepCleanDeadObjs 失配`);
      }
      // 拆边与 teardown 阶段白对象弱引用必须已失效（A13-R9 / K7-D7）
      if (st.action === "Sweep_InvalidateWeak") {
        for (const wid of [1, 2, 3, 4]) {
          const isWhite = !exp.gcMarked.includes(wid) && !exp.gcCommitted.includes(wid);
          if (isWhite) {
            assert.equal(rt.gcWeakLiveReadOnly(weaks[wid - 1]!), false, `${vec.id} step ${st.step}: 白对象 #${wid} 弱引用须已失效`);
          }
        }
      }
    }

    // 终态全 15 字段逐项比对
    const finalObs = rt.getDomainTeardownObservationForTest(3, gcIds);
    const fe = vec.finalExpect;
    assert.equal(finalObs.phase, fe.terminalPhase, `${vec.id} finalExpect.terminalPhase`);
    assert.equal(finalObs.fatalCode, fe.fatalCode, `${vec.id} finalExpect.fatalCode`);
    assert.equal(finalObs.claimedFullCleanup, fe.claimedFullCleanup, `${vec.id} finalExpect.claimedFullCleanup`);
    assert.deepEqual(finalObs.diagnostics, [...fe.diagnostics], `${vec.id} finalExpect.diagnostics`);
    assert.equal(finalObs.handleTableState, fe.handleTableMeta, `${vec.id} finalExpect.handleTableMeta`);
    assert.equal(finalObs.arenaTableMeta, fe.arenaTableMeta, `${vec.id} finalExpect.arenaTableMeta`);
    assert.deepEqual(finalObs.handleDestroyCounts, fe.handleDestroyCounts, `${vec.id} finalExpect.handleDestroyCounts`);
    assert.deepEqual(finalObs.handleGenBumps, fe.handleGenBumps, `${vec.id} finalExpect.handleGenBumps`);
    assert.deepEqual(finalObs.gcTeardownCounts, fe.gcTeardownCounts, `${vec.id} finalExpect.gcTeardownCounts`);
    assert.deepEqual(finalObs.gcCommitted, [...fe.gcCommitted], `${vec.id} finalExpect.gcCommitted`);
    if (fe.gcDead !== null) {
      assert.deepEqual(finalObs.gcDead, [...fe.gcDead], `${vec.id} finalExpect.gcDead`);
    }
    assert.deepEqual(finalObs.gcMarked, [...fe.gcMarked], `${vec.id} finalExpect.gcMarked`);
    assert.deepEqual(finalObs.gcLiveRc, fe.gcLiveRc, `${vec.id} finalExpect.gcLiveRc`);
    assert.deepEqual(finalObs.liveEdgeReleaseCounts, fe.liveEdgeReleaseCounts, `${vec.id} finalExpect.liveEdgeReleaseCounts`);
    assert.equal(finalObs.inFinalizer, fe.inFinalizer, `${vec.id} finalExpect.inFinalizer`);

    // B3 日志第 3 条：GC_CYCLE_LEAK_DETECTED 断言至少出现 1 次且早于第 5 步拆边
    if (fe.diagnostics.includes("GC_CYCLE_LEAK_DETECTED")) {
      const cycCount = rt.minorEvents.filter((e) => e.kind === "GC_CYCLE_LEAK_DETECTED").length;
      assert.ok(cycCount >= 1, `${vec.id}：GC_CYCLE_LEAK_DETECTED 须至少出现 1 次`);
      assert.ok(
        firstCycleLeakStep > 0 && (firstS5DetachStep === -1 || firstCycleLeakStep < firstS5DetachStep),
        `${vec.id}：GC_CYCLE_LEAK_DETECTED（step ${firstCycleLeakStep}）必须早于第 5 步拆边（step ${firstS5DetachStep}）`,
      );
    }

    rt.closeGcDomain();
    replayed += 1;
  }
  assert.equal(replayed, 16, "FC-S272-5：必须完整回放全部 16 条 K7 向量（0 跳过）");
});

test("S2.7-2 专项防线锁：核对补充 #2 第 2.1 步钩子 new gc（stress 0 审计 0 UAF）、K7-D6 表级 Drained 优先、D333 同作用域双局部故障与 DOMAIN_SEALED_ACCESS", () => {
  const S = "s272_guards:1:1";

  // 1) 核对补充 #2 必做探针：第 2.1 步句柄析构钩子里执行 new gc（gcAuditMode: "stress", collectThreshold: 1）→ 0 审计报告、0 UAF、新分配 gc 干净回收
  {
    const rt = new Runtime(100_000, { gcPolicy: "cyclic", gcAuditMode: "stress", gcCollectThreshold: 1, gcCollectGrowthFactor: 1 });
    rt.defineGcType(1, { kind: "gc_ref", nullable: true });
    rt.defineGcType(2, { kind: "struct", typeKey: "Ring", fields: [{ name: "next", descIdx: 1 }] });
    let spawnedInHook = false;
    rt.defineType("Spawner", {
      fields: ["id"],
      hook: () => {
        // 第 2.1 步钩子内 new gc 构造一个孤立强环：在 stress + threshold=1 下不得触发安全点审计或半途后备收集，不得 UAF
        const a = rt.gcAlloc("Ring", rt.rec("Ring", { next: null }, S), S, null, 2);
        const b = rt.gcAlloc("Ring", rt.rec("Ring", { next: null }, S), S, null, 2);
        (a.obj.cell.value as Rec).f.next = rt.gcRetain(b, S);
        (b.obj.cell.value as Rec).f.next = rt.gcRetain(a, S);
        rt.gcRelease(a, S);
        rt.gcRelease(b, S);
        spawnedInHook = true;
      },
    });
    rt.enter();
    rt.newHandle("Spawner", rt.rec("Spawner", { id: rt.int(1n, "i64") }, S), S);
    const safepointsBefore = rt.getGcDomainForTest().auditStats.safepointChecks;
    const rep = rt.endGcDomain();
    assert.equal(spawnedInHook, true, "第 2.1 步句柄钩子须运行并分配 gc 对象");
    assert.equal(rep.terminalPhase, "Done");
    assert.equal(rep.residual.length, 0, "钩子内新建的强环须在第 2.2/5 步被干净回收");
    assert.equal(rt.getGcDomainForTest().auditStats.safepointChecks, safepointsBefore, "核对补充 #2：第 2.1 步钩子内 new gc 不得触发安全点审计");
    assert.equal(rt.getGcDomainForTest().auditStats.missedRoots, 0);
    assert.equal(rt.getGcDomainForTest().auditStats.danglingRoots, 0);
    assert.equal(rt.getGcDomainForTest().auditStats.missedTraces, 0);
    assert.equal(rt.getGcDomainForTest().auditStats.missedDetaches, 0);
    rt.exit(S);
  }

  // 2) K7-D6 表级 Drained 优先（独立杀 W4）：表置 Drained 后即使表项仍处于 Live 形态，get / get_mut / is_borrowed / == 均须先判表级状态返回 Invalid / false / true
  {
    const rt = new Runtime(50_000, { gcAuditMode: "off" });
    rt.enter();
    const h = rt.newHandle("Box", rt.rec("Box", { v: rt.int(9n, "i64") }, S), S);
    const w = rt.call(slotOf(rt, "h_w", h), "weak", [], S) as HandleV;
    // 白盒强制置表为 Drained 而表项保留 Live，锁死 handleValid / handleGet 首行必检表级状态（防 W4 撤回）
    (rt as unknown as { htab: { state: string } }).htab.state = "Drained";
    assert.equal(errVariant(rt.call(slotOf(rt, "q1", w), "get", [], S) as ResV), "Invalid", "K7-D6：Drained 表上 get 必得 Invalid");
    assert.equal(errVariant(rt.call(slotOf(rt, "q2", w), "get_mut", [], S) as ResV), "Invalid", "K7-D6：Drained 表上 get_mut 必得 Invalid");
    assert.equal(rt.call(slotOf(rt, "q3", w), "is_borrowed", [], S), false, "K7-D6：Drained 表上 is_borrowed 必得 false");
    assert.equal(rt.call(slotOf(rt, "q4", w), "eq", [null], S), true, "K7-D6：Drained 表上失效弱柄必等于 null");
    rt.closeGcDomain();
    rt.exit(S);
  }

  // 3) D333 同作用域双局部故障升格：局部 a 析构抛首次可恢复故障后继续展开同层局部 b，局部 b 再抛可恢复故障立即升格 FAULT_DURING_TEARDOWN
  {
    const rt = new Runtime(50_000, { gcAuditMode: "off" });
    const seen: string[] = [];
    rt.defineType("D333Bomb", {
      fields: ["name"],
      hook: (v) => {
        const name = ((v as Rec).f.name as { sb: { text: string } }).sb.text;
        seen.push(name);
        throw new Fault("DIVIDE_BY_ZERO", `${name} boom`, S);
      },
    });
    rt.enter();
    rt.decl("b", rt.rec("D333Bomb", { name: rt.literal("b") }, S), true, S);
    rt.decl("a", rt.rec("D333Bomb", { name: rt.literal("a") }, S), true, S);
    expectFault("FAULT_DURING_TEARDOWN", () => rt.exit(S));
    assert.deepEqual(seen, ["a", "b"], "D333：LIFO 先析构 a（首次故障）再展开 b（二次故障升格 FAULT_DURING_TEARDOWN）");
    rt.closeGcDomain();
  }

  // 4) 第 2.3 步 @tls 封闭后访问报致命 DOMAIN_SEALED_ACCESS
  {
    const rt = new Runtime(50_000, { gcAuditMode: "off" });
    rt.enter();
    rt.registerTlsSlotForTest({ id: 1, hook: () => {}, site: S });
    rt.domainTeardownEnterS2_1(S);
    rt.domainTeardownS2_1FinishToDrained(S);
    if (rt.getGcDomainForTest().teardownCursor.phase === "S2_2") {
      rt.domainTeardownS2_2MarkAndFreeze(S);
      rt.domainTeardownSweepResetFlags(S);
    }
    rt.domainTeardownS2_3DropTls(1, { site: S });
    expectFault("DOMAIN_SEALED_ACCESS", () => rt.accessTlsSlotForTest(1, S));
    rt.closeGcDomain();
    rt.exit(S);
  }

  // 5) K7-D4 / recordTeardownFault 独立锁（杀 W2）：第 2.1 步句柄表内双字段/双表项二次故障 & 第 2.3 步 @tls 二次故障均须立即升格 FAULT_DURING_TEARDOWN
  {
    const rt = new Runtime(50_000, { gcAuditMode: "off" });
    rt.defineType("K7Bomb", {
      fields: ["tag"],
      hook: () => {
        throw new Fault("DIVIDE_BY_ZERO", "handle drop boom", S);
      },
    });
    rt.enter();
    rt.newHandle("K7Bomb", rt.rec("K7Bomb", { tag: rt.literal("h1") }, S), S);
    rt.newHandle("K7Bomb", rt.rec("K7Bomb", { tag: rt.literal("h2") }, S), S);
    const rep = rt.endGcDomain();
    assert.equal(rep.terminalPhase, "Fatal", "第 2.1 步连续两次可恢复故障须立即进入 Fatal 终态");
    assert.equal(rep.fatalCode, "FAULT_DURING_TEARDOWN", "recordTeardownFault 须升格为 FAULT_DURING_TEARDOWN");
    assert.equal(rep.claimedFullCleanup, false);
    assert.ok(rep.diagnostics.includes("FAULT_DURING_TEARDOWN"));
    rt.exit(S);

    // 第 2.3 步 @tls 逆序两项均抛可恢复故障 → 第二项停在 Sealed 并升格 FAULT_DURING_TEARDOWN
    const rtTls = new Runtime(50_000, { gcAuditMode: "off" });
    rtTls.enter();
    rtTls.registerTlsSlotForTest({ id: 1, hook: () => { throw new Fault("DIVIDE_BY_ZERO", "tls1 boom", S); }, site: S });
    rtTls.registerTlsSlotForTest({ id: 2, hook: () => { throw new Fault("DIVIDE_BY_ZERO", "tls2 boom", S); }, site: S });
    const repTls = rtTls.endGcDomain();
    assert.equal(repTls.terminalPhase, "Fatal");
    assert.equal(repTls.fatalCode, "FAULT_DURING_TEARDOWN");
    assert.equal(repTls.claimedFullCleanup, false);
    rtTls.exit(S);
  }
});

test("D332：gcRelease/dropValue(rec) 二次故障即停、自身致命照报原名、MR4 外层态保存恢复与 prevInFinalizer 锁", () => {
  const S = "d332_unit:1:1";

  // 1) 同对象多字段二次故障立即中止（合并 dropValue("rec") 分叉锁）
  {
    const rt = new Runtime(100_000, { gcAuditMode: "off" });
    rt.enter();
    const seen: string[] = [];
    rt.defineType("FieldAfter", { fields: ["x"], hook: () => { seen.push("after"); } });
    rt.defineType("FieldBoom1", {
      fields: ["x"],
      hook: () => {
        seen.push("f1");
        throw new Fault("FIELD_FAULT_1", "首字段故障", S);
      },
    });
    rt.defineType("FieldBoom2", {
      fields: ["x"],
      hook: () => {
        seen.push("f2");
        throw new Fault("FIELD_FAULT_2", "次字段故障", S);
      },
    });
    // 逆序析构：f1 -> f2 -> after
    rt.defineType("MultiHost", { fields: ["after", "f2", "f1"], hook: null });
    const host = rt.gcAlloc(
      "MultiHost",
      rt.rec(
        "MultiHost",
        {
          after: rt.rec("FieldAfter", { x: rt.int(0n, "i64") }, S),
          f2: rt.rec("FieldBoom2", { x: rt.int(2n, "i64") }, S),
          f1: rt.rec("FieldBoom1", { x: rt.int(1n, "i64") }, S),
        },
        S,
      ),
      S,
    );
    let caught: Fault | null = null;
    try {
      rt.gcRelease(host, S);
    } catch (e) {
      assert.ok(e instanceof Fault);
      caught = e;
    }
    assert.ok(caught !== null);
    assert.equal(caught.fault, "FAULT_DURING_TEARDOWN");
    assert.ok(caught.message.includes("FIELD_FAULT_2"), `应带原故障名 FIELD_FAULT_2，实得：${caught.message}`);
    assert.deepEqual(seen, ["f1", "f2"], "同对象第二个字段抛二次故障后必须立即中止，after 不得运行");
    assert.equal(rt.getGcDomainForTest().destroying, false);
    assert.equal(rt.endGcDomain().terminalPhase, "Fatal");
    rt.exit(S);
  }

  // 2) 自身致命故障（OUT_OF_MEMORY）照报原名立即中止，不改写为 FAULT_DURING_TEARDOWN、不续排队列
  {
    const rt = new Runtime(100_000, { gcAuditMode: "off" });
    rt.enter();
    let childRan = false;
    rt.defineType("OomChild", { fields: ["x"], hook: () => { childRan = true; } });
    rt.defineType("OomParent", {
      fields: ["c"],
      hook: () => {
        throw new Fault("OUT_OF_MEMORY", "析构中 OOM", S);
      },
    });
    const child = rt.gcAlloc("OomChild", rt.rec("OomChild", { x: rt.int(1n, "i64") }, S), S);
    const parent = rt.gcAlloc("OomParent", rt.rec("OomParent", { c: child }, S), S);
    expectFault("OUT_OF_MEMORY", () => rt.gcRelease(parent, S));
    assert.equal(childRan, false, "自身致命故障必须立即中止，子对象钩子不得运行");
    assert.equal((child.obj.flags & JN_GC_FLAG_DEAD) !== 0, false, "自身致命故障不得释放剩余字段 child");
    assert.equal(rt.getGcDomainForTest().destroying, false);
    const rep = rt.endGcDomain();
    assert.equal(rep.terminalPhase, "Fatal");
    assert.equal(rep.fatalCode, "OUT_OF_MEMORY");
    assert.equal(rep.claimedFullCleanup, false);
    rt.exit(S);
  }

  // 3) 在途故障续抛不误升格：嵌套作用域退栈上抛同一首故障实例经 gcRelease，保留原故障名且完成剩余排空
  {
    const rt = new Runtime(100_000, { gcAuditMode: "off" });
    rt.enter();
    const seen: string[] = [];
    rt.defineType("InnerBomb", {
      fields: ["x"],
      hook: () => {
        seen.push("inner_bomb");
        throw new Fault("SAME_IN_FLIGHT", "嵌套内层唯一首故障", S);
      },
    });
    rt.defineType("InnerSafe", {
      fields: ["x"],
      hook: () => {
        seen.push("inner_safe");
      },
    });
    rt.defineType("OuterSafeChild", {
      fields: ["x"],
      hook: () => {
        seen.push("outer_child");
      },
    });
    rt.defineType("OuterHost", {
      fields: ["child"],
      hook: () => {
        seen.push("outer_host");
        rt.enter();
        rt.decl("s", rt.rec("InnerSafe", { x: rt.int(1n, "i64") }, S), true, S);
        rt.decl("b", rt.rec("InnerBomb", { x: rt.int(2n, "i64") }, S), true, S);
        // 内层 exit 先析构 b 抛 SAME_IN_FLIGHT，标记在途故障后继续析构 s，再重抛同一 Fault 实例给外层 gcRelease
        rt.exit(S);
      },
    });
    const child = rt.gcAlloc("OuterSafeChild", rt.rec("OuterSafeChild", { x: rt.int(3n, "i64") }, S), S);
    const host = rt.gcAlloc("OuterHost", rt.rec("OuterHost", { child }, S), S);
    expectFault("SAME_IN_FLIGHT", () => rt.gcRelease(host, S));
    assert.deepEqual(
      seen,
      ["outer_host", "inner_bomb", "inner_safe", "outer_child"],
      "同一在途故障续抛绝不得误升格，且外层首故障队列须完成排空",
    );
    assert.equal((child.obj.flags & JN_GC_FLAG_DEAD) !== 0, true);
    assert.equal(rt.endGcDomain().residual.length, 0);
    rt.exit(S);
  }

  // 4) MR4 方向 A（杀 V3a）：外层已在故障拆除态时，gcRelease 本层遇新故障必须立即升格中止，不得析构剩余字段 leaf
  {
    const rt = new Runtime(100_000, { gcAuditMode: "off" });
    rt.enter();
    const seen: string[] = [];
    rt.defineType("LeafV3a", { fields: ["x"], hook: () => { seen.push("leaf"); } });
    rt.defineType("BombV3a", {
      fields: ["leaf"],
      hook: () => {
        seen.push("bomb2");
        throw new Fault("NEW_SECOND_FAULT", "外层拆除态内新故障", S);
      },
    });
    rt.defineType("FirstLocalV3a", {
      fields: ["x"],
      hook: () => {
        seen.push("first_local");
        throw new Fault("OUTER_FIRST_FAULT", "外层首故障", S);
      },
    });
    const leaf = rt.gcAlloc("LeafV3a", rt.rec("LeafV3a", { x: rt.int(1n, "i64") }, S), S);
    const gBomb = rt.gcAlloc("BombV3a", rt.rec("BombV3a", { leaf }, S), S);
    // LIFO：先析构 first 抛 OUTER_FIRST_FAULT（进入域级故障拆除态），再析构 gBomb → gcRelease 本层立即升格中止
    rt.decl("gBomb", gBomb, true, S);
    rt.decl("first", rt.rec("FirstLocalV3a", { x: rt.int(0n, "i64") }, S), true, S);
    expectFault("FAULT_DURING_TEARDOWN", () => rt.exit(S));
    assert.deepEqual(seen, ["first_local", "bomb2"], "V3a：gcRelease 须感知外层拆除态在本层升格中止，leaf 钩子绝不得运行");
    assert.equal((leaf.obj.flags & JN_GC_FLAG_DEAD) !== 0, false, "V3a：leaf 不得置 DEAD");
    assert.equal(leaf.obj.rc, 1, "V3a：leaf 强边未释放，rc 仍为 1");
    assert.equal(rt.endGcDomain().terminalPhase, "Fatal");
  }

  // 5) MR4 方向 B（杀 V3b）：外层故障拆除态下释放无故障 gc 对象后，必须恢复外层拆除态
  // （后续外层作用域析构 outerBomb 抛新故障时须在 exit 本层立即升格中止，outerAfter 绝不得运行）
  {
    const rt = new Runtime(100_000, { gcAuditMode: "off" });
    const depth0 = 0;
    const tmp0 = rt.tmark();
    rt.enter();
    const seen: string[] = [];
    rt.defineType("OuterAfterV3b", {
      fields: ["x"],
      hook: () => {
        seen.push("outer_after");
      },
    });
    rt.defineType("OuterBombV3b", {
      fields: ["x"],
      hook: () => {
        seen.push("outer_bomb");
        throw new Fault("OUTER_SECOND_FAULT", "外层局部二次故障", S);
      },
    });
    rt.defineType("SafeGcV3b", {
      fields: ["x"],
      hook: () => {
        seen.push("safe_gc");
      },
    });
    rt.decl("outerAfter", rt.rec("OuterAfterV3b", { x: rt.int(0n, "i64") }, S), true, S);
    rt.decl("outerBomb", rt.rec("OuterBombV3b", { x: rt.int(1n, "i64") }, S), true, S);
    rt.enter();
    const safeGc = rt.gcAlloc("SafeGcV3b", rt.rec("SafeGcV3b", { x: rt.int(2n, "i64") }, S), S);
    rt.decl("safeGc", safeGc, true, S);
    // 第 1 步故障退栈：先退出内层作用域释放无故障 safeGc，再退出外层作用域析构 outerBomb；
    // 若 gcRelease 退出误清 teardownFaulting，外层 exit 会把 outerBomb 当首故障并继续运行 outerAfter！
    const out = rt.unwindForFaultTeardown(depth0, tmp0, new Fault("INITIAL_FAULT", "主代码首故障", S), S);
    assert.equal(out.fault, "FAULT_DURING_TEARDOWN");
    assert.deepEqual(
      seen,
      ["safe_gc", "outer_bomb"],
      "V3b：无故障 gcRelease 退出须恢复外层拆除态，outerBomb 在 exit 本层即升格中止，outerAfter 绝不得运行",
    );
    rt.closeGcDomain();
  }

  // 6) 首次可恢复故障正向对照（首故障处置口径不变：完成 cur 剩余字段与全部队列排空）
  {
    const rt = new Runtime(100_000, { gcAuditMode: "off" });
    rt.enter();
    const seen: string[] = [];
    rt.defineType("OkChild", { fields: ["tag"], hook: (v) => { seen.push(((v as Rec).f.tag as { sb: { text: string } }).sb.text); } });
    rt.defineType("FirstOnlyHost", {
      fields: ["sib", "b"],
      hook: () => {
        seen.push("host");
        throw new Fault("ONLY_FIRST", "单次可恢复故障", S);
      },
    });
    const sib = rt.gcAlloc("OkChild", rt.rec("OkChild", { tag: rt.literal("sib") }, S), S);
    const b = rt.gcAlloc("OkChild", rt.rec("OkChild", { tag: rt.literal("b") }, S), S);
    const a = rt.gcAlloc("FirstOnlyHost", rt.rec("FirstOnlyHost", { sib, b }, S), S);
    expectFault("ONLY_FIRST", () => rt.gcRelease(a, S));
    assert.deepEqual(seen, ["host", "b", "sib"], "首次故障后须完成剩余字段与全部队列排空");
    assert.equal((b.obj.flags & JN_GC_FLAG_DEAD) !== 0, true);
    assert.equal((sib.obj.flags & JN_GC_FLAG_DEAD) !== 0, true);
    const dom = rt.getGcDomainForTest();
    assert.equal(dom.destroying, false);
    assert.equal(dom.inFinalizer, false);
    assert.equal(dom.teardownFaulting, false);
    assert.equal(dom.inFlightTeardownFault, null);
    assert.equal(rt.endGcDomain().residual.length, 0);
    rt.exit(S);
  }

  // 7) prevInFinalizer 锁（核对补充 #6 / 杀 V5）：清扫期钩子内释放临时 gc 对象后，inFinalizer 必须保持 true，
  // 同一对象后续字段遇两次故障仍按拆除故障升格中止
  {
    const rt = new Runtime(100_000, { gcAuditMode: "off", gcCollectThreshold: Number.POSITIVE_INFINITY });
    rt.enter();
    const seen: string[] = [];
    let inFinalizerAfterTempRelease: boolean | null = null;
    rt.defineType("DropTempGcV5", {
      fields: ["x"],
      hook: () => {
        seen.push("tmp_drop");
        const tmp = rt.gcAlloc("PlainTmp", rt.int(42n, "i64"), S);
        rt.gcRelease(tmp, S);
        inFinalizerAfterTempRelease = rt.getGcDomainForTest().inFinalizer;
      },
    });
    rt.defineType("V5Boom1", {
      fields: ["x"],
      hook: () => {
        seen.push("b1");
        throw new Fault("V5_FAULT_1", "清扫字段首故障", S);
      },
    });
    rt.defineType("V5Boom2", {
      fields: ["x"],
      hook: () => {
        seen.push("b2");
        throw new Fault("V5_FAULT_2", "清扫字段次故障", S);
      },
    });
    rt.defineType("V5After", { fields: ["x"], hook: () => { seen.push("after"); } });
    // 逆序析构：tmpDrop -> b1 -> b2 -> after
    rt.defineType("V5Holder", { fields: ["after", "b2", "b1", "tmpDrop"], hook: null });
    rt.defineType("V5Ring", { fields: ["h", "next"], hook: null });
    rt.defineGcType(1, { kind: "gc_ref", nullable: true });
    rt.defineGcType(2, { kind: "struct", typeKey: "V5Ring", fields: [{ name: "next", descIdx: 1 }] });

    const holder = rt.rec(
      "V5Holder",
      {
        after: rt.rec("V5After", { x: rt.int(0n, "i64") }, S),
        b2: rt.rec("V5Boom2", { x: rt.int(2n, "i64") }, S),
        b1: rt.rec("V5Boom1", { x: rt.int(1n, "i64") }, S),
        tmpDrop: rt.rec("DropTempGcV5", { x: rt.int(3n, "i64") }, S),
      },
      S,
    );
    const ring = rt.gcAlloc("V5Ring", rt.rec("V5Ring", { h: holder, next: null }, S), S, null, 2);
    (ring.obj.cell.value as Rec).f.next = rt.gcRetain(ring, S);
    rt.gcRelease(ring, S);

    expectFault("FAULT_DURING_TEARDOWN", () => rt.gcCollectNowForTest(S));
    assert.equal(inFinalizerAfterTempRelease, true, "V5：清扫期钩子内 gcRelease 退出后必须保持外层 inFinalizer=true");
    assert.deepEqual(
      seen,
      ["tmp_drop", "b1", "b2"],
      "V5：inFinalizer 保持为 true 时 b1 首故障续做 b2、b2 二次故障立即升格中止（after 不得运行）",
    );
    rt.closeGcDomain();
    rt.exit(S);
  }
});

test("D332 核对补充 #1：三路径 gcRelease 中止时 fault 级 diag_event 恰好 1 条（零重复记录）", () => {
  const S = "d332_diag_dedup:1:1";
  const countFaultDiags = (rt: Runtime): readonly GoldenStreamEvent[] =>
    rt.getGoldenEvents().filter((ev) => ev.kind === "diag_event" && ev.level === "fault");

  // (a) 第 1 步退栈（unwindForFaultTeardown）时 gc 局部连锁析构遇二次故障
  {
    const rt = new Runtime(100_000, { gcAuditMode: "off", goldenStream: true });
    const depth0 = 0;
    const tmp0 = rt.tmark();
    rt.enter();
    rt.defineType("DiagLeafA", { fields: ["x"], hook: null });
    rt.defineType("DiagBombA", {
      fields: ["leaf"],
      hook: () => {
        throw new Fault("STEP1_SECOND", "第 1 步退栈 gc 级联新故障", S);
      },
    });
    const leaf = rt.gcAlloc("DiagLeafA", rt.rec("DiagLeafA", { x: rt.int(1n, "i64") }, S), S);
    const g = rt.gcAlloc("DiagBombA", rt.rec("DiagBombA", { leaf }, S), S);
    rt.decl("g", g, true, S);
    const out = rt.unwindForFaultTeardown(depth0, tmp0, new Fault("STEP1_FIRST", "主代码首故障", S), S);
    assert.equal(out.fault, "FAULT_DURING_TEARDOWN");
    assert.equal((leaf.obj.flags & JN_GC_FLAG_DEAD) !== 0, false, "(a)：leaf 未析构");
    const faultDiags = countFaultDiags(rt);
    assert.equal(faultDiags.length, 1, `(a)：第 1 步退栈 gcRelease 中止时 fault 级 diag_event 须恰好 1 条，实得 ${faultDiags.length}`);
    assert.equal(faultDiags[0]!.kind === "diag_event" ? faultDiags[0]!.code : "", "FAULT_DURING_TEARDOWN");
    rt.closeGcDomain();
  }

  // (b) 域结束第 2.2 步清扫中，非 gc 字段的钩子释放了一个临时 gc 对象，连锁析构遇二次故障
  {
    const rt = new Runtime(100_000, { gcAuditMode: "off", gcCollectThreshold: Number.POSITIVE_INFINITY, goldenStream: true });
    rt.enter();
    rt.defineType("TmpLeafB", { fields: ["x"], hook: null });
    rt.defineType("TmpBoomB2", {
      fields: ["leaf"],
      hook: () => {
        throw new Fault("S22_TMP_SECOND", "第 2.2 步临时 gc 次故障", S);
      },
    });
    rt.defineType("TmpBoomB1", {
      fields: ["b"],
      hook: () => {
        throw new Fault("S22_TMP_FIRST", "第 2.2 步临时 gc 首故障", S);
      },
    });
    rt.defineType("S22Trigger", {
      fields: ["x"],
      hook: () => {
        const tLeaf = rt.gcAlloc("TmpLeafB", rt.rec("TmpLeafB", { x: rt.int(1n, "i64") }, S), S);
        const tB = rt.gcAlloc("TmpBoomB2", rt.rec("TmpBoomB2", { leaf: tLeaf }, S), S);
        const tA = rt.gcAlloc("TmpBoomB1", rt.rec("TmpBoomB1", { b: tB }, S), S);
        rt.gcRelease(tA, S);
      },
    });
    rt.defineType("S22Ring", { fields: ["trig", "next"], hook: null });
    rt.defineGcType(1, { kind: "gc_ref", nullable: true });
    rt.defineGcType(2, { kind: "struct", typeKey: "S22Ring", fields: [{ name: "next", descIdx: 1 }] });

    const ring = rt.gcAlloc(
      "S22Ring",
      rt.rec("S22Ring", { trig: rt.rec("S22Trigger", { x: rt.int(0n, "i64") }, S), next: null }, S),
      S,
      null,
      2,
    );
    (ring.obj.cell.value as Rec).f.next = rt.gcRetain(ring, S);
    rt.gcRelease(ring, S);

    const rep = rt.endGcDomain();
    assert.equal(rep.terminalPhase, "Fatal");
    assert.equal(rep.fatalCode, "FAULT_DURING_TEARDOWN");
    assert.equal(rep.claimedFullCleanup, false);
    const faultDiags = countFaultDiags(rt);
    assert.equal(faultDiags.length, 1, `(b)：第 2.2 步清扫内 gcRelease 中止时 fault 级 diag_event 须恰好 1 条，实得 ${faultDiags.length}`);
    assert.equal(faultDiags[0]!.kind === "diag_event" ? faultDiags[0]!.code : "", "FAULT_DURING_TEARDOWN");
    rt.exit(S);
  }

  // (c) 第 2.1 步句柄载荷中的 gc 连锁析构遇二次故障
  {
    const rt = new Runtime(100_000, { gcAuditMode: "off", goldenStream: true });
    rt.enter();
    rt.defineType("HLeafC", { fields: ["x"], hook: null });
    rt.defineType("HBoomC2", {
      fields: ["leaf"],
      hook: () => {
        throw new Fault("S21_GC_SECOND", "第 2.1 步句柄载荷 gc 次故障", S);
      },
    });
    rt.defineType("HBoomC1", {
      fields: ["b"],
      hook: () => {
        throw new Fault("S21_GC_FIRST", "第 2.1 步句柄载荷 gc 首故障", S);
      },
    });
    rt.defineType("HPayloadC", { fields: ["g"], hook: null });
    const leaf = rt.gcAlloc("HLeafC", rt.rec("HLeafC", { x: rt.int(1n, "i64") }, S), S);
    const b = rt.gcAlloc("HBoomC2", rt.rec("HBoomC2", { leaf }, S), S);
    const a = rt.gcAlloc("HBoomC1", rt.rec("HBoomC1", { b }, S), S);
    rt.newHandle("HPayloadC", rt.rec("HPayloadC", { g: a }, S), S);

    const rep = rt.endGcDomain();
    assert.equal(rep.terminalPhase, "Fatal");
    assert.equal(rep.fatalCode, "FAULT_DURING_TEARDOWN");
    assert.equal(rep.claimedFullCleanup, false);
    assert.equal((leaf.obj.flags & JN_GC_FLAG_DEAD) !== 0, false, "(c)：leaf 未析构");
    const faultDiags = countFaultDiags(rt);
    assert.equal(faultDiags.length, 1, `(c)：第 2.1 步句柄载荷 gcRelease 中止时 fault 级 diag_event 须恰好 1 条，实得 ${faultDiags.length}`);
    assert.equal(faultDiags[0]!.kind === "diag_event" ? faultDiags[0]!.code : "", "FAULT_DURING_TEARDOWN");
    rt.exit(S);
  }
});

test("D332 返工锁：带 drop 钩子的 gc 枚举载荷直达 gcRelease 本层二次故障分支（精准杀伤 M1 / M7）", () => {
  const S = "d332_enum_gc_release:1:1";
  const countFaultDiags = (rt: Runtime): readonly GoldenStreamEvent[] =>
    rt.getGoldenEvents().filter((ev) => ev.kind === "diag_event" && ev.level === "fault");

  // 1) 级联中出队对象为带 drop 钩子的 enum 载荷：不经 dropValue("rec")，直达 gcRelease catch 本层 isSecondRecoverableTeardownFault
  for (const auditMode of ["off", "stress"] as const) {
    const rt = new Runtime(100_000, { gcAuditMode: auditMode, goldenStream: true });
    rt.enter();
    const ranHooks: string[] = [];
    rt.defineType("EnumSibWatch", {
      fields: ["v"],
      hook: () => {
        ranHooks.push("sib");
      },
    });
    rt.defineEnum("EnumBoom", {
      variants: ["A"],
      hook: () => {
        ranHooks.push("enum_boom");
        throw new Fault("ENUM_SECOND_FAULT", "枚举钩子二次故障", S);
      },
    });
    rt.defineType("EnumTop", {
      // 固定声明顺序 ["sib", "e"]：逆序析构先 release e 入队[0]，再 release sib 入队[1]
      fields: ["sib", "e"],
      hook: () => {
        ranHooks.push("top");
        throw new Fault("ENUM_FIRST_FAULT", "顶层首故障", S);
      },
    });
    rt.defineGcType(1, { kind: "gc_ref", nullable: true });
    rt.defineGcType(2, {
      kind: "struct",
      typeKey: "EnumTop",
      fields: [
        { name: "sib", descIdx: 1 },
        { name: "e", descIdx: 1 },
      ],
    });

    const sf = rt.gcShadowPush("d332_enum_g", 3, ["sib", "e", "top"], S);
    const sib = rt.gcAlloc("EnumSibWatch", rt.rec("EnumSibWatch", { v: rt.int(2n, "i64") }, S), S);
    const sibCell = rt.decl("sib", sib, true, S);
    rt.gcShadowSet(sf, 0, sib, S);
    rt.gcShadowBindCell(sf, 0, sibCell, S);
    const wSib = rt.gcWeakCreate(sib, S);

    const eObj = rt.gcAlloc("EnumBoom", rt.enumv("EnumBoom", "A", [rt.int(1n, "i64")]), S);
    const eCell = rt.decl("e", eObj, true, S);
    rt.gcShadowSet(sf, 1, eObj, S);
    rt.gcShadowBindCell(sf, 1, eCell, S);

    const top = rt.gcAlloc(
      "EnumTop",
      rt.rec("EnumTop", { sib: rt.gcRetain(sib, S), e: rt.gcRetain(eObj, S) }, S),
      S,
      null,
      2,
    );
    const topCell = rt.decl("top", top, true, S);
    rt.gcShadowSet(sf, 2, top, S);
    rt.gcShadowBindCell(sf, 2, topCell, S);
    rt.dropCell(sibCell, S);
    rt.dropCell(eCell, S);

    const dom = rt.getGcDomainForTest();
    const auditChecksBefore = dom.auditStats.safepointChecks;
    const movedTop = rt.move(topCell, S) as GcRefV;
    rt.gcShadowPop(sf, S);

    let caught: Fault | null = null;
    try {
      rt.gcRelease(movedTop, S);
    } catch (err) {
      assert.ok(err instanceof Fault, `期望抛出 Fault，实得 ${String(err)}`);
      caught = err;
    }
    assert.ok(caught !== null, "gcRelease 本层二次故障必须抛出 FAULT_DURING_TEARDOWN");
    assert.equal(caught.fault, "FAULT_DURING_TEARDOWN");
    assert.ok(
      caught.message.includes("析构队列故障拆除期间再次触发故障") && caught.message.includes("原故障 ENUM_SECOND_FAULT"),
      `须由 gcRelease 本层升格并带原故障名 ENUM_SECOND_FAULT，实得：${caught.message}`,
    );

    assert.deepEqual(ranHooks, ["top", "enum_boom"], `M1(${auditMode})：gcRelease 本层升格中止，队列中 sib 钩子绝不得运行`);
    assert.equal((top.obj.flags & JN_GC_FLAG_DEAD) !== 0, true);
    assert.equal(dom.pendingFree.includes(top.obj), true);
    assert.equal((eObj.obj.flags & JN_GC_FLAG_DEAD) !== 0, true, "正在析构的枚举对象 cur 须置 DEAD");
    assert.equal(dom.pendingFree.includes(eObj.obj), false, "未完成析构的 cur 不得进入 pendingFree");
    assert.equal((sib.obj.flags & JN_GC_FLAG_DEAD) !== 0, false, "队列其余对象 sib 不得置 DEAD");
    assert.equal(sib.obj.rc, 0, "sib 已归零入队，rc 为 0");
    assert.equal(rt.gcWeakIsAlive(wSib, S), false, "sib 弱项已失效");
    assert.equal(dom.destroyQueue.includes(sib.obj), true, "sib 保留在 destroyQueue");
    assert.equal(dom.destroying, false);
    assert.equal(dom.inFinalizer, false);
    assert.equal(dom.teardownFaulting, false);
    assert.equal(dom.inFlightTeardownFault, null);
    assert.equal(dom.teardownCursor.phase, "Fatal", "M7：gcRelease 本层升格必须经 commitTeardownFatal 写入 Fatal 终态");
    assert.equal(dom.teardownCursor.claimedFullCleanup, false, "M7：claimedFullCleanup 必须为 false");
    const faultDiagsBeforeEnd = countFaultDiags(rt);
    assert.equal(faultDiagsBeforeEnd.length, 1, `M7：gcRelease 本层升格必须发射恰好 1 条 fault 级 diag_event，实得 ${faultDiagsBeforeEnd.length}`);
    assert.equal(faultDiagsBeforeEnd[0]!.kind === "diag_event" ? faultDiagsBeforeEnd[0]!.code : "", "FAULT_DURING_TEARDOWN");

    const rep = rt.endGcDomain();
    assert.equal(rep.terminalPhase, "Fatal");
    assert.equal(rep.fatalCode, "FAULT_DURING_TEARDOWN");
    assert.equal(rep.claimedFullCleanup, false);
    assert.equal(rep.residual.includes(sib.obj), true, "Fatal 终态 residual 须含滞留队列对象 sib");
    assert.equal((sib.obj.flags & JN_GC_FLAG_DEAD) !== 0, false);
    assert.equal(dom.auditStats.safepointChecks, auditChecksBefore, `(${auditMode}) Fatal 关域必须跳过静止安全点审计`);
    assert.equal(countFaultDiags(rt).length, 1, "Fatal 关域不得重复发射 fault 级 diag_event");
    rt.exit(S);
  }

  // 2) 外层已处于故障拆除态，释放带 drop 钩子的 gc 枚举载荷 → 直接在 gcRelease 本层升格并写入 Fatal + 1 条诊断
  {
    const rt = new Runtime(100_000, { gcAuditMode: "off", goldenStream: true });
    rt.enter();
    rt.defineEnum("OuterEnumBoom", {
      variants: ["A"],
      hook: () => {
        throw new Fault("OUTER_ENUM_SECOND", "外层拆除态枚举新故障", S);
      },
    });
    rt.defineType("OuterFirstRec", {
      fields: ["x"],
      hook: () => {
        throw new Fault("OUTER_FIRST_REC", "外层局部首故障", S);
      },
    });
    const eObj = rt.gcAlloc("OuterEnumBoom", rt.enumv("OuterEnumBoom", "A", [rt.int(1n, "i64")]), S);
    rt.decl("eObj", eObj, true, S);
    rt.decl("first", rt.rec("OuterFirstRec", { x: rt.int(0n, "i64") }, S), true, S);

    let caught: Fault | null = null;
    try {
      rt.exit(S);
    } catch (err) {
      assert.ok(err instanceof Fault);
      caught = err;
    }
    assert.ok(caught !== null);
    assert.equal(caught.fault, "FAULT_DURING_TEARDOWN");
    assert.ok(
      caught.message.includes("析构队列故障拆除期间再次触发故障") && caught.message.includes("原故障 OUTER_ENUM_SECOND"),
      `外层拆除态下带钩子枚举须在 gcRelease 本层升格，实得：${caught.message}`,
    );
    const dom = rt.getGcDomainForTest();
    assert.equal(dom.teardownCursor.phase, "Fatal");
    assert.equal(dom.teardownCursor.claimedFullCleanup, false);
    assert.equal(countFaultDiags(rt).length, 1);
    rt.closeGcDomain();
  }
});

test("P-37 设计卡 FC-5（M4 靶标）：isize.unsigned_abs -> usize 双视图零漂移 + 32/64 位 isize/usize 64 位锚定展开", () => {
  // 1) 两套内建消费视图逐字断言为 usize
  const rawM = BUILTIN_METHODS_RAW.find((m) => m.host === "isize" && m.name === "unsigned_abs");
  assert.ok(rawM !== undefined, "BUILTIN_METHODS_RAW 必须含 isize.unsigned_abs");
  assert.equal(rawM.retOk, "usize", "BUILTIN_METHODS_RAW isize.unsigned_abs.retOk 必须为 usize");

  const sigM = BUILTIN_METHODS.get("isize.unsigned_abs");
  assert.ok(sigM !== undefined, "BUILTIN_METHODS 必须含 isize.unsigned_abs");
  assert.deepEqual(sigM.sig.ret, { kind: "name", name: "usize", args: [] }, "BUILTIN_METHODS isize.unsigned_abs 返回类型必须为 usize");

  const idxM = BASE_BUILTIN_INDEX.methods["isize"]?.find((m) => m.name === "unsigned_abs");
  assert.ok(idxM !== undefined && idxM.decl.ret !== null, "BASE_BUILTIN_INDEX.methods.isize 必须含 unsigned_abs");
  assert.equal(printType(idxM.decl.ret.type), "usize", "BASE_BUILTIN_INDEX isize.unsigned_abs decl 返回类型必须为 usize");

  // 2) 32 位 / 64 位纯函数对称展开（覆盖 isize 与 usize；usize 32 位移位/旋转形参 u32 绝不误换为 usize）
  const aliases = BUILTIN_TARGET_ALIASES;
  const i64Abs = { params: [] as readonly { readonly name: string; readonly ty: string }[], retOk: "u64" };
  const i32Abs = { params: [] as readonly { readonly name: string; readonly ty: string }[], retOk: "u32" };
  assert.equal(expandTargetAliasMethodSig(i64Abs, i64Abs, "isize", aliases, 64).retOk, "usize");
  assert.equal(expandTargetAliasMethodSig(i32Abs, i64Abs, "isize", aliases, 32).retOk, "usize");

  const i64ChkAbs = { params: [] as readonly { readonly name: string; readonly ty: string }[], retOk: "i64?" };
  const i32ChkAbs = { params: [] as readonly { readonly name: string; readonly ty: string }[], retOk: "i32?" };
  assert.equal(expandTargetAliasMethodSig(i32ChkAbs, i64ChkAbs, "isize", aliases, 32).retOk, "isize?");

  for (const methodName of ["rotate_left", "rotate_right", "wrapping_shl", "wrapping_shr", "checked_shl", "checked_shr"]) {
    const isChecked = methodName.startsWith("checked_");
    const u64Src = { params: [{ name: "n", ty: "u32" }], retOk: isChecked ? "u64?" : "u64" };
    const u32Src = { params: [{ name: "n", ty: "u32" }], retOk: isChecked ? "u32?" : "u32" };
    const uRes32 = expandTargetAliasMethodSig(u32Src, u64Src, "usize", aliases, 32);
    assert.equal(uRes32.params[0]!.ty, "u32", `32 位 usize.${methodName} 的位移形参必须保持 u32`);
    assert.equal(uRes32.retOk, isChecked ? "usize?" : "usize", `32 位 usize.${methodName} 返回类型必须为 usize(?)`);
    const uRes64 = expandTargetAliasMethodSig(u64Src, u64Src, "usize", aliases, 64);
    assert.equal(uRes64.params[0]!.ty, "u32", `64 位 usize.${methodName} 的位移形参必须保持 u32`);
    assert.equal(uRes64.retOk, isChecked ? "usize?" : "usize", `64 位 usize.${methodName} 返回类型必须为 usize(?)`);

    const i64Src = { params: [{ name: "n", ty: "u32" }], retOk: isChecked ? "i64?" : "i64" };
    const i32Src = { params: [{ name: "n", ty: "u32" }], retOk: isChecked ? "i32?" : "i32" };
    const iRes32 = expandTargetAliasMethodSig(i32Src, i64Src, "isize", aliases, 32);
    assert.equal(iRes32.params[0]!.ty, "u32", `32 位 isize.${methodName} 的位移形参必须保持 u32`);
    assert.equal(iRes32.retOk, isChecked ? "isize?" : "isize", `32 位 isize.${methodName} 返回类型必须为 isize(?)`);
  }
});

test("P-37 设计卡 FC-6/FC-7/FC-8/FC-9/FC-10：float_le 宿主失败关闭、IEEE 754 边界、无符号 abs 拦截、Vec 自别名扩展与 gc_rt 死分支清理", () => {
  // FC-6：非浮点宿主写 `ident <= ident` 必须抛错失败关闭，不得误分类为 float_le
  assert.throws(
    () =>
      builtinPreconditionEntries({
        types: [],
        errors: [],
        consts: [],
        constRows: [],
        methods: [],
        methodRows: [
          {
            rawHost: "`Vec<T>`",
            rawMethods: ["fake_range"],
            status: "`现行`",
            stageText: "阶段 1",
            stage: 1,
            jniFile: "vec.jni",
            rawTypeParams: "`T`",
            rawParams: "`(self, lo: isize, hi: isize)`",
            rawRet: "`void`",
            retView: null,
            rawKind: "—",
            rawContracts: "`requires lo <= hi`",
            contracts: ["requires lo <= hi"],
            specRef: "test",
          },
        ],
        violations: [],
        typeSetAliases: {},
        faultCodeNameMap: {},
        faultCodeVariants: [],
        parsedAstByFile: {},
      }),
    /未识别的内建 requires 形态/,
  );

  const rt = new Runtime();
  rt.enter();

  // FC-7：roundTiesToAway / minNum / maxNum / clamp / is_sign_* / copysign / powi
  assert.equal(rt.call(-2.5, "round", [], S), -3.0);
  assert.equal(rt.call(2.5, "round", [], S), 3.0);
  assert.ok(Object.is(rt.call(-0.2, "round", [], S), -0));
  assert.ok(Object.is(rt.call(-0.0, "round", [], S), -0));
  assert.equal(rt.call(0.49999999999999994, "round", [], S), 0);
  assert.equal(rt.call(NaN, "min", [1.0], S), 1.0);
  assert.equal(rt.call(1.0, "min", [NaN], S), 1.0);
  assert.ok(Number.isNaN(rt.call(NaN, "min", [NaN], S) as number));
  assert.ok(Object.is(rt.call(-0.0, "min", [0.0], S), -0));
  assert.ok(Object.is(rt.call(-0.0, "max", [0.0], S), 0));
  assert.equal(rt.call(NaN, "max", [-5.0], S), -5.0);
  assert.ok(Number.isNaN(rt.call(NaN, "clamp", [0.0, 1.0], S) as number));
  expectFault("CONTRACT_VIOLATION", () => rt.call(0.5, "clamp", [2.0, 1.0], S));
  expectFault("CONTRACT_VIOLATION", () => rt.call(0.5, "clamp", [NaN, 1.0], S));
  expectFault("CONTRACT_VIOLATION", () => rt.call(0.5, "clamp", [0.0, NaN], S));
  assert.equal(rt.call(0.0, "is_sign_positive", [], S), true);
  assert.equal(rt.call(-0.0, "is_sign_positive", [], S), false);
  assert.equal(rt.call(-0.0, "is_sign_negative", [], S), true);
  assert.ok(Object.is(rt.call(0.0, "copysign", [-1.0], S), -0));
  assert.equal(rt.call(-3.5, "copysign", [0.0], S), 3.5);
  expectTypeConfusion(() => rt.call(2.0, "powi", [2.0], S), "f64.powi(f64)");
  // f32 binary32 窄化验证
  const f32Sqrt = rt.call(2.0, "sqrt", [], S, "f32") as number;
  assert.equal(f32Sqrt, Math.fround(Math.sqrt(2.0)));

  // FC-8：无符号安全 abs 抛 TypeConfusion；rotate 非整数抛 TypeConfusion；isize.unsigned_abs 返回 usize
  const u8v = rt.int(5n, "u8");
  expectTypeConfusion(() => rt.call(u8v, "checked_abs", [], S), "u8.checked_abs");
  expectTypeConfusion(() => rt.call(u8v, "wrapping_abs", [], S), "u8.wrapping_abs");
  expectTypeConfusion(() => rt.call(u8v, "saturating_abs", [], S), "u8.saturating_abs");
  expectTypeConfusion(() => rt.call(u8v, "unsigned_abs", [], S), "u8.unsigned_abs");
  expectTypeConfusion(() => rt.call(u8v, "rotate_left", [true], S), "u8.rotate_left(bool)");
  const isizeMin = rt.int(-(1n << 63n), "isize");
  const uAbs = rt.call(isizeMin, "unsigned_abs", [], S) as { k: string; v: bigint; w: string };
  assert.equal(uAbs.w, "usize");
  assert.equal(uAbs.v, 1n << 63n);

  // FC-9：Vec.extend_from_slice 底层自别名扩展结果翻倍且 0 泄漏 + 非切片抛 TypeConfusion
  const vLoc = rt.loc(rt.decl("v", rt.vec("i64", S), true, S), [], S);
  rt.call(vLoc, "push", [rt.int(10n, "i64")], S);
  rt.call(vLoc, "push", [rt.int(20n, "i64")], S);
  expectTypeConfusion(() => rt.call(vLoc, "extend_from_slice", [rt.int(1n, "i64")], S), "Vec.extend_from_slice(i64)");
  const selfSl = rt.call(vLoc, "as_slice", [], S);
  rt.call(vLoc, "extend_from_slice", [selfSl], S);
  assert.equal((rt.call(vLoc, "len", [], S) as { v: bigint }).v, 4n);
  assert.equal((rt.lread(rt.index(vLoc, rt.int(2n, "isize"), S), S) as { v: bigint }).v, 10n);
  assert.equal((rt.lread(rt.index(vLoc, rt.int(3n, "isize"), S), S) as { v: bigint }).v, 20n);
  rt.exit(S);
  assert.deepEqual(rt.leaks(0), [], "Vec.extend_from_slice 自别名后退出应 0 泄漏");

  // FC-10：gc_rt whitebox 闭集拒绝已清理的 VecDeque / HashMap / LruCache
  const rtGc = new Runtime();
  rtGc.defineGcType(1, { kind: "gc_ref", nullable: false });
  for (const dead of ["VecDeque", "HashMap", "LruCache"]) {
    assert.throws(
      () => rtGc.defineGcType(2, { kind: "whitebox", container: dead, elemIdx: 1 } as unknown as RuntimeGcTypeDesc),
      /container/,
      `gc_rt.defineGcType 必须拒绝已移除的 whitebox 容器 ${dead}`,
    );
  }
});

test("Builtin-Prep-2（FC-1/FC-5/FC-6/FC-7/FC-8/FC-9/FC-10）：StrError 真值派生、UTF-8 边界与 UAF/STALE_REF、char 前置失败关闭、旧字符串整数下标拒放", () => {
  const rt = new Runtime();
  rt.enter();

  // FC-6：StrError 4 变体全由 BUILTIN_ERRORS_ALL 派生，declared_message / variant_name / error_code 准确
  const expectedStrMsgs: Record<string, string> = {
    InvalidUtf8: "byte sequence is not valid UTF-8",
    InvalidUtf8Boundary: "byte range does not land on UTF-8 char boundary",
    OutOfBounds: "byte slice range out of bounds",
    DynamicLiteralPoolDisabled: "dynamic literal pool is not enabled",
  };
  for (const [vName, msg] of Object.entries(expectedStrMsgs)) {
    const ev = rt.enumv("StrError", vName, []);
    assert.equal(rt.text(rt.call(ev, "variant_name", [], S), S), vName);
    assert.equal(rt.text(rt.call(ev, "declared_message", [], S), S), msg);
    const code = rt.call(ev, "error_code", [], S) as { k: string; v: bigint };
    assert.equal(code.k, "int");
    assert.notEqual(code.v, 0n);
  }

  // FC-8：as_bytes() / trim() 保留宿主缓冲与 ArenaChunk 追踪，宿主失效后访问必抛 STALE_REF / UAF
  const sLoc = rt.loc(rt.decl("s", rt.string(" é🦀a ", S), true, S), [], S);
  const bView = rt.call(sLoc, "as_bytes", [], S);
  const tView = rt.call(sLoc, "trim", [], S);
  assert.equal((rt.call(bView, "len", [], S) as { v: bigint }).v, 9n);
  assert.equal(rt.text(tView, S), "é🦀a");
  assert.equal((rt.call(tView, "len", [], S) as { v: bigint }).v, 7n);
  rt.call(sLoc, "clear", [], S);
  expectViolation("STALE_REF", () => rt.call(bView, "len", [], S));
  expectViolation("UAF", () => rt.text(tView, S));

  rt.enter();
  const aLoc = rt.loc(rt.decl("a", rt.arenaNew(rt.int(128n, "isize"), S), true, S), [], S);
  const aStr = rt.call(aLoc, "alloc_str", [rt.literal(" 🦀 ")], S);
  assert.equal((rt.call(aStr, "len", [], S) as { v: bigint }).v, 6n);
  const aStrRes = rt.call(aStr, "get", [], S) as { ok: boolean; v: unknown };
  assert.equal(aStrRes.ok, true);
  const aGuard = rt.decl("ag", aStrRes.v as never, true, S);
  const aStrView = rt.loc(aGuard, [], S);
  const aBytes = rt.call(aStrView, "as_bytes", [], S);
  const aTrim = rt.call(aStrView, "trim", [], S);
  assert.equal((rt.call(aBytes, "len", [], S) as { v: bigint }).v, 6n);
  assert.equal((rt.call(aTrim, "len", [], S) as { v: bigint }).v, 4n);
  // 退出内层作用域 LIFO 释放 guard 与 arena，再读逃逸出的 aBytes / aTrim 须触发 UAF
  rt.exit(S);
  expectViolation("UAF", () => rt.call(aBytes, "len", [], S));
  expectViolation("UAF", () => rt.text(aTrim, S));

  // FC-9（核对补充）：字符串旧整数下标路径直接抛 TypeConfusion，严禁并存码点坐标
  expectTypeConfusion(() => rt.index(rt.literal("é🦀a"), rt.int(0n, "isize"), S), "str[0]");

  // FC-5：char.encode_utf8 对非切片 dst 抛 TypeConfusion，对不足缓冲抛 INDEX_OUT_OF_BOUNDS
  expectTypeConfusion(() => rt.call(rt.char("🦀"), "encode_utf8", [rt.int(1n, "i64")], S), "char.encode_utf8(i64)");
  // builtinPreconditionEntries 对非 char 宿主使用 dst.len() >= self.len_utf8() 须失败关闭
  assert.throws(
    () =>
      builtinPreconditionEntries({
        types: [],
        errors: [],
        consts: [],
        constRows: [],
        methods: [],
        methodRows: [
          {
            rawHost: "`String`",
            rawMethods: ["fake_enc"],
            status: "`现行`",
            stageText: "阶段 1",
            stage: 1,
            jniFile: "string.jni",
            rawTypeParams: "—",
            rawParams: "`(self, mut dst: []u8)`",
            rawRet: "`isize`",
            retView: null,
            rawKind: "—",
            rawContracts: "`requires dst.len() >= self.len_utf8()`",
            contracts: ["requires dst.len() >= self.len_utf8()"],
            specRef: "test",
          },
        ],
        violations: [],
      }),
    /未识别的内建 requires 形态/,
  );

  // FC-7：String.from_utf8 对非切片抛 TypeConfusion
  expectTypeConfusion(() => rt.callStatic("String", "from_utf8", [rt.int(1n, "i64")], S), "String.from_utf8(i64)");

  rt.exit(S);
  assert.deepEqual(rt.leaks(0), [], "Builtin-Prep-2 jrt 单测退出应 0 泄漏");
});

test("Builtin-Prep-3（P-37 收官 jrt 靶标 M3/M4）：Vec.swap 外部切片观察、D336 数组双向同步与 SlotBuf 空槽故障", () => {
  const rt = new Runtime();
  rt.enter();

  // M3 锚点：Vec.swap 必须交换 Cell.value 而非替换 Cell 引用，外部已取切片应实时看到交换后的值
  const v = rt.loc(rt.decl("v", rt.vec("i64", S), true, S), [], S);
  rt.call(v, "push", [rt.int(10n, "i64")], S);
  rt.call(v, "push", [rt.int(20n, "i64")], S);
  const extView = rt.call(v, "as_slice", [], S);
  rt.call(v, "swap", [rt.int(0n, "isize"), rt.int(1n, "isize")], S);
  const obs0 = rt.val(rt.index(extView, rt.int(0n, "isize"), S), S) as { k: "int"; v: bigint };
  const obs1 = rt.val(rt.index(extView, rt.int(1n, "isize"), S), S) as { k: "int"; v: bigint };
  assert.equal(obs0.v, 20n, "Vec.swap 后外部切片 [0] 应同步观察到 20");
  assert.equal(obs1.v, 10n, "Vec.swap 后外部切片 [1] 应同步观察到 10");

  // D336：定长数组与切片视图双向实时同步（P-38 Q16：独占视图 sa 置入内层作用域后释放再直访宿主 a，避免触发 EXCLUSIVE_VIOLATION）
  const a = rt.loc(rt.decl("a", rt.rec("[]", { "0": rt.int(1n, "i64"), "1": rt.int(2n, "i64") }, S), true, S), [], S);
  rt.enter();
  const sa = rt.loc(rt.decl("sa", rt.call(a, "as_mut_slice", [], S), true, S), [], S);
  rt.indexSet(sa, rt.int(0n, "isize"), rt.int(99n, "i64"), false, S);
  rt.exit(S);
  assert.equal((rt.val(rt.index(a, rt.int(0n, "isize"), S), S) as { k: "int"; v: bigint }).v, 99n);
  rt.indexSet(a, rt.int(1n, "isize"), rt.int(88n, "i64"), false, S);
  const sRo = rt.call(a, "as_slice", [], S);
  assert.equal((rt.val(rt.index(sRo, rt.int(1n, "isize"), S), S) as { k: "int"; v: bigint }).v, 88n);

  // M4 锚点：SlotBuf 空槽下标必须抛 INDEX_OUT_OF_BOUNDS
  const sb = rt.loc(rt.decl("sb", rt.callStatic("SlotBuf", "new", [rt.int(3n, "isize")], S), true, S), [], S);
  rt.call(sb, "set", [rt.int(1n, "isize"), rt.int(42n, "i64")], S);
  assert.equal((rt.val(rt.index(sb, rt.int(1n, "isize"), S), S) as { k: "int"; v: bigint }).v, 42n);
  assert.throws(
    () => rt.index(sb, rt.int(0n, "isize"), S),
    (e: unknown) => e instanceof Fault && e.fault === "INDEX_OUT_OF_BOUNDS",
    "SlotBuf 空槽下标须抛 INDEX_OUT_OF_BOUNDS",
  );

  rt.exit(S);
  assert.deepEqual(rt.leaks(0), [], "Builtin-Prep-3 jrt 单测退出应 0 泄漏");
});

test("D354 / D355 / D356 / D357 / D358：jrt 故障拆除单一入口契约（stackbuf/SlotBuf/memSwap+memReplace/insertVec/gc fn take）", () => {
  // 1) D354：unwindForFaultTeardown 回收 stackbuf 并使残余视图报 STALE_REF
  {
    const rt = new Runtime();
    rt.beginGcDomain();
    rt.enter();
    const depth0 = rt.depth;
    const tmark0 = rt.tmark();
    const smark0 = rt.stackMark();
    rt.enter();
    const view = rt.allocStack(rt.int(2n, "isize"), rt.int(7n, "i64"), S, "i64");
    const fault = rt.unwindForFaultTeardown(depth0, tmark0, new Fault("DIVIDE_BY_ZERO", "除零", S), S, smark0);
    assert.equal(fault.fault, "DIVIDE_BY_ZERO");
    assert.deepEqual(rt.leaks(0), [], "D354：unwindForFaultTeardown 应释放 stackbuf");
    assert.throws(
      () => rt.index(view, rt.int(0n, "isize"), S),
      (e: unknown) => e instanceof Violation && e.kind === "STALE_REF",
      "D354：回收后的 stackbuf 视图访问应报 STALE_REF",
    );
    rt.endGcDomain({ initialFault: fault, site: S });
    rt.exit(S);
  }

  // 2) D358：memReplace 遇 writeGate 冲突释放新值，memSwap 遇 writeGate 冲突绝不误释任一活槽
  {
    const rt = new Runtime();
    rt.beginGcDomain();
    rt.enter();
    const aCell = rt.decl("a", rt.box("i64", rt.int(1n, "i64"), S), true, S);
    const bCell = rt.decl("b", rt.box("i64", rt.int(2n, "i64"), S), true, S);
    const aLoc = rt.loc(aCell, [], S);
    const bLoc = rt.loc(bCell, [], S);
    // 模拟 b 上存在围栏读借用
    bCell.rbc = 1;
    assert.throws(
      () => rt.memReplace(bLoc, rt.box("i64", rt.int(99n, "i64"), S), S),
      (e: unknown) => e instanceof Fault && e.fault === "RUNTIME_BORROW_VIOLATION",
      "D358：memReplace 遇借用冲突应报 RUNTIME_BORROW_VIOLATION",
    );
    assert.throws(
      () => rt.memSwap(aLoc, bLoc, S),
      (e: unknown) => e instanceof Fault && e.fault === "RUNTIME_BORROW_VIOLATION",
      "D358：memSwap 任一端借用冲突应报 RUNTIME_BORROW_VIOLATION",
    );
    bCell.rbc = 0;
    // 验证 a、b 仍完好且未互换
    assert.equal((rt.val(rt.deref(rt.read(aCell, S), S), S) as { k: "int"; v: bigint }).v, 1n);
    assert.equal((rt.val(rt.deref(rt.read(bCell, S), S), S) as { k: "int"; v: bigint }).v, 2n);
    // 验证 SlotBuf.put / SlotBuf.set 遇 writeGate 冲突也释放已接管右值
    const sbCell = rt.decl("sb", rt.callStatic("SlotBuf", "new", [rt.int(2n, "isize")], S), true, S);
    const sbLoc = rt.loc(sbCell, [], S);
    sbCell.rbc = 1;
    assert.throws(
      () => rt.call(sbLoc, "put", [rt.box("i64", rt.int(10n, "i64"), S)], S),
      (e: unknown) => e instanceof Fault && e.fault === "RUNTIME_BORROW_VIOLATION",
    );
    assert.throws(
      () => rt.call(sbLoc, "set", [rt.int(0n, "isize"), rt.box("i64", rt.int(11n, "i64"), S)], S),
      (e: unknown) => e instanceof Fault && e.fault === "RUNTIME_BORROW_VIOLATION",
    );
    sbCell.rbc = 0;
    rt.exit(S);
    rt.endGcDomain();
    assert.deepEqual(rt.leaks(0), [], "D358：memReplace/memSwap/SlotBuf.put+set 冲突后应 0 泄漏且 0 DOUBLE_DROP");
  }

  // 3) D357：gcEnterMethodGuard 对 gc fn 的 take 返回 Reserve 守卫，未知方法仍抛 TypeConfusion
  {
    const rt = new Runtime(100_000, { gcAuditMode: "off" });
    rt.beginGcDomain();
    rt.enter();
    const gFn = rt.gcFn(() => rt.int(1n, "i64"), [], S);
    const holder = rt.gcAlloc("Ctrl", rt.rec("Ctrl", { cb: gFn }, S), S);
    const holderCell = rt.decl("c", holder, true, S);
    const cbLoc = rt.subLoc(rt.gcPlaceLoc(holder, S), "cb");
    const guard = rt.gcEnterMethodGuard(holder, cbLoc, "take", S);
    assert.equal(guard.mode, "Reserve");
    rt.gcExitGuard(guard, S);
    expectTypeConfusion(() => rt.gcEnterMethodGuard(holder, cbLoc, "bogus", S), "gcEnterMethodGuard gc fn bogus");
    rt.dropCell(holderCell, S);
    rt.exit(S);
    rt.endGcDomain();
    assert.deepEqual(rt.leaks(0), [], "D357 jrt 单测应 0 泄漏");
  }
});

// ============================================================================
// P-38 Q16 / P38-2：jrt 独占借用标签栈（仙人掌栈）预言机单测（M1/M2/M3 靶标）
// ============================================================================

test("P-38 Q16：jrt 独占标签树预言机（Q01d 绕检双独占写、父滞留写、只读降级、split_at_mut 并发写、mut dyn 与故障拆除复借）", () => {
  // 1) Q01d 绕检双独占写 + 父标签滞留写 → EXCLUSIVE_VIOLATION，0 标签泄漏（M1 靶标）
  {
    const rt = new Runtime(100_000, { gcAuditMode: "off" });
    rt.beginGcDomain();
    rt.enter();
    const v = rt.vec("i64", S);
    rt.push(v, rt.int(10n, "i64"), S);
    rt.push(v, rt.int(20n, "i64"), S);
    const vCell = rt.decl("v", v, true, S);
    const vLoc = rt.loc(vCell, [], S);

    const m1 = rt.asSlice(vLoc, S, true);
    const m1Cell = rt.decl("m1", m1, true, S);
    const m1Loc = rt.loc(m1Cell, [], S);

    // 绕过静态检查：同源第二次 as_mut_slice 撞活跃根标签 → EXCLUSIVE_VIOLATION
    assert.throws(
      () => rt.asSlice(vLoc, S, true),
      (e: unknown) => e instanceof Fault && e.fault === "EXCLUSIVE_VIOLATION",
      "同源第二次 as_mut_slice 应抛 EXCLUSIVE_VIOLATION",
    );
    // 宿主直接写/push 撞活跃独占标签 → EXCLUSIVE_VIOLATION
    assert.throws(
      () => rt.push(vLoc, rt.int(30n, "i64"), S),
      (e: unknown) => e instanceof Fault && e.fault === "EXCLUSIVE_VIOLATION",
      "独占视图存活期间 Vec.push 应抛 EXCLUSIVE_VIOLATION",
    );
    assert.throws(
      () => rt.lread(rt.elemLoc(rt.val(vLoc, S), 0n, S), S),
      (e: unknown) => e instanceof Fault && e.fault === "EXCLUSIVE_VIOLATION",
      "独占视图存活期间宿主直接读 v[0] 应抛 EXCLUSIVE_VIOLATION",
    );

    // 重借 m2 = use(m1) → 压入子标签；写 m2[0] 合法，绕检写/读父 m1[0] 必报 EXCLUSIVE_VIOLATION（Q01d / M1）
    rt.enter();
    const m2 = rt.use(m1Loc, S);
    const m2Cell = rt.decl("m2", m2, true, S);
    const m2Loc = rt.loc(m2Cell, [], S);
    rt.lwrite(rt.elemLoc(rt.val(m2Loc, S), 0n, S), rt.int(111n, "i64"), S);
    assert.throws(
      () => rt.lwrite(rt.elemLoc(rt.val(m1Loc, S), 0n, S), rt.int(222n, "i64"), S),
      (e: unknown) => e instanceof Fault && e.fault === "EXCLUSIVE_VIOLATION",
      "子独占视图 m2 存活期间父 m1 写入应抛 EXCLUSIVE_VIOLATION（Q01d）",
    );
    assert.throws(
      () => rt.lread(rt.elemLoc(rt.val(m1Loc, S), 0n, S), S),
      (e: unknown) => e instanceof Fault && e.fault === "EXCLUSIVE_VIOLATION",
      "子独占视图 m2 存活期间父 m1 读取应抛 EXCLUSIVE_VIOLATION",
    );
    rt.exit(S);

    // m2 退出后父 m1 恢复可写
    rt.lwrite(rt.elemLoc(rt.val(m1Loc, S), 0n, S), rt.int(333n, "i64"), S);
    assert.equal((rt.lread(rt.elemLoc(rt.val(m1Loc, S), 0n, S), S) as { v: bigint }).v, 333n);

    rt.exit(S);
    rt.endGcDomain();
    assert.equal(rt.leakedExclusiveTags(0), 0, "场景 1 退出后应 0 标签泄漏");
    assert.deepEqual(rt.leaks(0), []);
  }

  // 2) 只读降级（r1, r2 多重并发只读不误报；降级存活期写父 m1 报 EXCLUSIVE_VIOLATION）
  {
    const rt = new Runtime(100_000, { gcAuditMode: "off" });
    rt.beginGcDomain();
    rt.enter();
    const v = rt.vec("i64", S);
    rt.push(v, rt.int(7n, "i64"), S);
    rt.push(v, rt.int(8n, "i64"), S);
    const vCell = rt.decl("v", v, true, S);
    const m1Cell = rt.decl("m1", rt.asSlice(rt.loc(vCell, [], S), S, true), true, S);
    const m1Loc = rt.loc(m1Cell, [], S);

    rt.enter();
    const r1 = rt.demote(m1Loc, S, false);
    const r2 = rt.demote(m1Loc, S, false);
    rt.decl("r1", r1, true, S);
    rt.decl("r2", r2, true, S);
    // 多重只读降级读 r1/r2/m1 均合法
    assert.equal((rt.lread(rt.elemLoc(r1, 0n, S), S) as { v: bigint }).v, 7n);
    assert.equal((rt.lread(rt.elemLoc(r2, 1n, S), S) as { v: bigint }).v, 8n);
    assert.equal((rt.lread(rt.elemLoc(rt.val(m1Loc, S), 0n, S), S) as { v: bigint }).v, 7n);
    // 降级存活期间写父 m1 或绕检写 r1 均报 EXCLUSIVE_VIOLATION
    assert.throws(
      () => rt.lwrite(rt.elemLoc(rt.val(m1Loc, S), 0n, S), rt.int(99n, "i64"), S),
      (e: unknown) => e instanceof Fault && e.fault === "EXCLUSIVE_VIOLATION",
      "只读降级存活期间写父 m1 应抛 EXCLUSIVE_VIOLATION",
    );
    assert.throws(
      () => rt.lwrite(rt.elemLoc(r1, 0n, S), rt.int(99n, "i64"), S),
      (e: unknown) => e instanceof Fault && e.fault === "EXCLUSIVE_VIOLATION",
      "绕检写只读降级视图 r1 应抛 EXCLUSIVE_VIOLATION",
    );
    rt.exit(S);

    // 降级退出后 m1 恢复可写
    rt.lwrite(rt.elemLoc(rt.val(m1Loc, S), 0n, S), rt.int(55n, "i64"), S);
    assert.equal((rt.lread(rt.elemLoc(rt.val(m1Loc, S), 0n, S), S) as { v: bigint }).v, 55n);
    rt.exit(S);
    rt.endGcDomain();
    assert.equal(rt.leakedExclusiveTags(0), 0, "场景 2 退出后应 0 标签泄漏");
  }

  // 3) split_at_mut 互不相交子标签并发写不误报 + 父滞留写报 EXCLUSIVE_VIOLATION（M3 靶标）
  {
    const rt = new Runtime(100_000, { gcAuditMode: "off" });
    rt.beginGcDomain();
    rt.enter();
    const v = rt.vec("i64", S);
    for (let i = 0n; i < 4n; i++) rt.push(v, rt.int(i, "i64"), S);
    const vCell = rt.decl("v", v, true, S);
    const mCell = rt.decl("m", rt.asSlice(rt.loc(vCell, [], S), S, true), true, S);
    const mLoc = rt.loc(mCell, [], S);

    rt.enter();
    const pair = rt.call(mLoc, "split_at_mut", [rt.int(2n, "isize")], S) as Rec;
    const lCell = rt.decl("l", pair.f["0"]!, true, S);
    const rCell = rt.decl("r", pair.f["1"]!, true, S);
    const lLoc = rt.loc(lCell, [], S);
    const rLoc = rt.loc(rCell, [], S);
    // 左右互不相交并发读写不误报（M3 靶标）
    rt.lwrite(rt.elemLoc(rt.val(lLoc, S), 0n, S), rt.int(10n, "i64"), S);
    rt.lwrite(rt.elemLoc(rt.val(rLoc, S), 0n, S), rt.int(20n, "i64"), S);
    assert.equal((rt.lread(rt.elemLoc(rt.val(lLoc, S), 0n, S), S) as { v: bigint }).v, 10n);
    assert.equal((rt.lread(rt.elemLoc(rt.val(rLoc, S), 0n, S), S) as { v: bigint }).v, 20n);
    // 父 m 滞留读写仍报 EXCLUSIVE_VIOLATION
    assert.throws(
      () => rt.lwrite(rt.elemLoc(rt.val(mLoc, S), 0n, S), rt.int(99n, "i64"), S),
      (e: unknown) => e instanceof Fault && e.fault === "EXCLUSIVE_VIOLATION",
      "split_at_mut 存活期间父 m 写应抛 EXCLUSIVE_VIOLATION",
    );
    rt.exit(S);

    // 退出后父 m 与原 Vec 均见写回结果
    assert.equal((rt.lread(rt.elemLoc(rt.val(mLoc, S), 0n, S), S) as { v: bigint }).v, 10n);
    assert.equal((rt.lread(rt.elemLoc(rt.val(mLoc, S), 2n, S), S) as { v: bigint }).v, 20n);
    rt.exit(S);
    rt.endGcDomain();
    assert.equal(rt.leakedExclusiveTags(0), 0, "场景 3 退出后应 0 标签泄漏");
  }

  // 4) mut dyn 宿主 Cell 独占标签与释放恢复
  {
    const rt = new Runtime(100_000, { gcAuditMode: "off" });
    rt.beginGcDomain();
    rt.enter();
    const xCell = rt.decl("x", rt.rec("Boxed", { a: rt.int(1n, "i64") }, S), true, S);
    const xLoc = rt.loc(xCell, [], S);

    rt.enter();
    const d = rt.dynOf(xLoc, S, undefined, true);
    const dCell = rt.decl("d", d, false, S);
    // 经 d 改写字段合法
    rt.lwrite(rt.subLoc(d as Loc, "a"), rt.int(42n, "i64"), S);
    // d 存活期间直接读/写宿主 x 报 EXCLUSIVE_VIOLATION
    assert.throws(
      () => rt.lread(rt.subLoc(xLoc, "a"), S),
      (e: unknown) => e instanceof Fault && e.fault === "EXCLUSIVE_VIOLATION",
      "mut dyn 存活期间直接读宿主 x 应抛 EXCLUSIVE_VIOLATION",
    );
    assert.throws(
      () => rt.lwrite(rt.subLoc(xLoc, "a"), rt.int(99n, "i64"), S),
      (e: unknown) => e instanceof Fault && e.fault === "EXCLUSIVE_VIOLATION",
      "mut dyn 存活期间直接写宿主 x 应抛 EXCLUSIVE_VIOLATION",
    );
    // 重借 d2 冻结 d
    rt.enter();
    const d2 = rt.dynOf(rt.loc(dCell, [], S), S, undefined, true);
    rt.decl("d2", d2, false, S);
    rt.lwrite(rt.subLoc(d2 as Loc, "a"), rt.int(77n, "i64"), S);
    assert.throws(
      () => rt.lwrite(rt.subLoc(d as Loc, "a"), rt.int(88n, "i64"), S),
      (e: unknown) => e instanceof Fault && e.fault === "EXCLUSIVE_VIOLATION",
      "子 mut dyn d2 存活期间父 d 写应抛 EXCLUSIVE_VIOLATION",
    );
    rt.exit(S);
    rt.exit(S);

    assert.equal((rt.lread(rt.subLoc(xLoc, "a"), S) as { v: bigint }).v, 77n);
    rt.exit(S);
    rt.endGcDomain();
    assert.equal(rt.leakedExclusiveTags(0), 0, "场景 4 退出后应 0 标签泄漏");
  }

  // 5) 可恢复故障拆除后全部标签确定性弹栈 + 后续复借不误报（M2 靶标）
  {
    const rt = new Runtime(100_000, { gcAuditMode: "off" });
    rt.beginGcDomain();
    rt.enter();
    const v = rt.vec("i64", S);
    rt.push(v, rt.int(1n, "i64"), S);
    rt.push(v, rt.int(2n, "i64"), S);
    const vCell = rt.decl("v", v, true, S);
    const vLoc = rt.loc(vCell, [], S);

    const depth0 = rt.depth;
    const tmark0 = rt.tmark();
    const excl0 = rt.exclWatermark();
    rt.enter();
    const mCell = rt.decl("m", rt.asSlice(vLoc, S, true), true, S);
    const rCell = rt.decl("r", rt.demote(rt.loc(mCell, [], S), S, false), true, S);
    void rCell;
    // 内层作用域遭遇可恢复故障（越界），执行故障退栈展开
    const fault = new Fault("INDEX_OUT_OF_BOUNDS", "simulated inner fault", S);
    const after = rt.unwindForFaultTeardown(depth0, tmark0, fault, S);
    assert.equal(after.fault, "INDEX_OUT_OF_BOUNDS", "故障拆除不得二次触发 FAULT_DURING_TEARDOWN");
    // 解除域级 faulting 标记以模拟外层恢复后继续使用 v（M2 靶标：若标签未弹栈此处必报泄漏或复借失败）
    assert.equal(rt.leakedExclusiveTags(excl0), 0, "M2：故障拆除后内层标签必须 100% 弹栈零泄漏");

    // 复借宿主 v 必须成功不误报 EXCLUSIVE_VIOLATION
    rt.enter();
    const m2Cell = rt.decl("m2", rt.asSlice(vLoc, S, true), true, S);
    rt.lwrite(rt.elemLoc(rt.val(rt.loc(m2Cell, [], S), S), 0n, S), rt.int(888n, "i64"), S);
    assert.equal((rt.lread(rt.elemLoc(rt.val(rt.loc(m2Cell, [], S), S), 0n, S), S) as { v: bigint }).v, 888n);
    rt.exit(S);

    rt.exit(S);
    rt.endGcDomain();
    assert.equal(rt.leakedExclusiveTags(0), 0, "场景 5 退出后应 0 标签泄漏");
    assert.deepEqual(rt.leaks(0), []);
  }
});

test("P-38 Q16 返工 V1 靶标：经只读降级标签直接写入立报 EXCLUSIVE_VIOLATION，且 releaseTempExclCells 重挂活跃子标签", () => {
  // 1) 经只读降级视图 r = demote(m, false) 直接写入（V1 撤回变异靶标，直达 jrt.ts:1934 分支）
  {
    const rt = new Runtime(100_000, { gcAuditMode: "off" });
    rt.beginGcDomain();
    rt.enter();
    const v = rt.vec("i64", S);
    rt.push(v, rt.int(1n, "i64"), S);
    const vCell = rt.decl("v", v, true, S);
    const vLoc = rt.loc(vCell, [], S);
    const mCell = rt.decl("m", rt.asSlice(vLoc, S, true), true, S);
    const rCell = rt.decl("r", rt.demote(rt.loc(mCell, [], S), S, false), true, S);
    const rLoc = rt.loc(rCell, [], S);

    assert.throws(
      () => rt.indexSet(rLoc, rt.int(0n, "isize"), rt.int(5n, "i64"), false, S),
      (e: unknown) => e instanceof Fault && e.fault === "EXCLUSIVE_VIOLATION" && /经只读降级标签/.test(e.message),
      "V1：经只读降级标签 indexSet 必须命中 jrt.ts:1934 抛 EXCLUSIVE_VIOLATION",
    );
    assert.throws(
      () => rt.lwrite(rt.elemLoc(rt.val(rLoc, S), 0n, S), rt.int(6n, "i64"), S),
      (e: unknown) => e instanceof Fault && e.fault === "EXCLUSIVE_VIOLATION" && /经只读降级标签/.test(e.message),
      "V1：经只读降级标签 lwrite 必须命中 jrt.ts:1934 抛 EXCLUSIVE_VIOLATION",
    );
    assert.equal((rt.lread(rt.elemLoc(rt.val(rLoc, S), 0n, S), S) as { v: bigint }).v, 1n, "只读降级视图读访问正常");

    rt.exit(S);
    rt.endGcDomain();
    assert.equal(rt.leakedExclusiveTags(0), 0, "V1 场景退出后应 0 标签泄漏");
    assert.deepEqual(rt.leaks(0), []);
  }

  // 2) releaseTempExclCells：无子标签立即解锁宿主，有子标签（重借返回）重挂子标签持续护住宿主
  {
    const rt = new Runtime(100_000, { gcAuditMode: "off" });
    rt.beginGcDomain();
    rt.enter();
    const m0 = rt.tmark();
    const v = rt.vec("i64", S);
    rt.push(v, rt.int(10n, "i64"), S);
    const vCell = rt.decl("v", v, true, S);
    const vLoc = rt.loc(vCell, [], S);

    // 2a) 无子标签：释放临时槽标签后宿主立即可写
    const t0 = rt.tmp(rt.asSlice(vLoc, S, true), S);
    const v0 = rt.evalOperand(rt.index(t0, rt.int(0n, "isize"), S), m0, S);
    assert.equal((v0 as { v: bigint }).v, 10n);
    rt.releaseTempExclCells([t0], v0);
    rt.push(vLoc, rt.int(20n, "i64"), S);

    // 2b) 有子标签（模拟 keep(v.as_mut_slice()) 返回重借）：释放 t1 后子标签重挂到 v.buf，宿主仍受保护
    const t1 = rt.tmp(rt.asSlice(vLoc, S, true), S);
    rt.enter();
    const child = rt.demote(t1, S, true);
    rt.decl("s", child, true, S);
    rt.releaseTempExclCells([t1]);
    assert.throws(
      () => rt.push(vLoc, rt.int(30n, "i64"), S),
      (e: unknown) => e instanceof Fault && e.fault === "EXCLUSIVE_VIOLATION",
      "重借子标签重挂后仍须保护宿主",
    );
    rt.exit(S);
    rt.push(vLoc, rt.int(30n, "i64"), S);

    rt.tend(m0, S);
    rt.exit(S);
    rt.endGcDomain();
    assert.equal(rt.leakedExclusiveTags(0), 0, "releaseTempExclCells 退出后应 0 标签泄漏");
    assert.deepEqual(rt.leaks(0), []);
  }
});

test("D372（M1b 靶标）：gcEnterMethodGuard 三处 take→Reserve 分支（v0===null / gc fn / 通用 Node 兜底）全锁死", () => {
  const rt = new Runtime(100_000, { gcAuditMode: "off" });
  rt.beginGcDomain();
  rt.enter();
  const gFn = rt.gcFn(() => rt.int(1n, "i64"), [], S);
  const gNode = rt.gcAlloc("Node", rt.rec("Node", { v: rt.int(7n, "i64") }, S), S);
  const holder = rt.gcAlloc(
    "TriBox",
    rt.rec("TriBox", { a: null, b: gFn, c: gNode }, S),
    S,
  );
  const holderCell = rt.decl("h", holder, true, S);
  const baseLoc = rt.gcPlaceLoc(holder, S);
  for (const field of ["a", "b", "c"] as const) {
    const loc = rt.subLoc(baseLoc, field);
    const guard = rt.gcEnterMethodGuard(holder, loc, "take", S);
    assert.equal(guard.mode, "Reserve", `TriBox.${field}.take() 必须返回 Reserve 守卫`);
    rt.gcExitGuard(guard, S);
    expectTypeConfusion(() => rt.gcEnterMethodGuard(holder, loc, "bogus", S), `TriBox.${field}.bogus 须失败关闭`);
  }
  rt.dropCell(holderCell, S);
  rt.exit(S);
  rt.endGcDomain();
  assert.deepEqual(rt.leaks(0), [], "D372 gcEnterMethodGuard 三分支单测应 0 泄漏");
});

test("D387：decl preserveExcl=true 退出作用域保活独占标签，preserveExcl=false 正常释放，abortReturnOnFault 精确清理零泄漏", () => {
  const rt = new Runtime(100_000, { gcAuditMode: "off" });
  rt.beginGcDomain();
  rt.enter();
  const vCell = rt.decl("v", rt.vec("i64", S), true, S);
  const vLoc = rt.place(vCell, S);
  rt.push(vLoc, rt.int(10n, "i64"), S);
  rt.push(vLoc, rt.int(20n, "i64"), S);

  // 1) preserveExcl=true（模拟 ensures 的 result 观察槽）：退出 ensures 作用域不释放返回切片标签
  const sl = rt.asSlice(vLoc, S, true);
  rt.enter();
  rt.decl("result", sl, false, S, null, true);
  rt.exit(S);
  assert.equal(rt.leakedExclusiveTags(0), 1, "preserveExcl=true 退出作用域后返回切片标签须仍存活");
  // 标签仍有效，可经该切片写入，且直接经原 Vec 写入仍触发 EXCLUSIVE_VIOLATION
  rt.lwrite(rt.index(sl, rt.int(0n, "isize"), S), rt.int(99n, "i64"), S);
  assert.throws(
    () => rt.push(vLoc, rt.int(30n, "i64"), S),
    (e: unknown) => e instanceof Fault && e.fault === "EXCLUSIVE_VIOLATION",
    "返回切片活跃期间写入宿主须仍触发 EXCLUSIVE_VIOLATION",
  );

  // 2) preserveExcl=false（默认，模拟普通借用/接收槽）：退出作用域后精确释放标签
  rt.enter();
  rt.decl("ms", sl, false, S);
  rt.exit(S);
  assert.equal(rt.leakedExclusiveTags(0), 0, "preserveExcl=false 退出作用域后标签须精确释放");
  rt.push(vLoc, rt.int(30n, "i64"), S);

  // 3) ensures 失败走 abortReturnOnFault：标签零残留
  const sl2 = rt.asSlice(vLoc, S, true);
  assert.throws(
    () => rt.abortReturnOnFault(new Fault("CONTRACT_VIOLATION", "ensures 不成立", S), sl2, false, null, null, -1, S),
    (e: unknown) => e instanceof Fault && e.fault === "CONTRACT_VIOLATION",
  );
  assert.equal(rt.leakedExclusiveTags(0), 0, "abortReturnOnFault 后须 0 独占标签泄漏");

  rt.exit(S);
  rt.endGcDomain();
  assert.deepEqual(rt.leaks(0), [], "D387 单测退出后须 0 资源泄漏");
});

test("D396 arena_elide：经类型别名写 mut self 与 drop 钩子不得被错误消除 Arena 检查（FC-19）", () => {
  const checkElideCounts = (src: string, file: string) => {
    const p = parseSource(src, file);
    assert.deepEqual(p.parseErrors, [], p.parseErrors.join("; "));
    const res = generateJs(p.inputs, null, { elideArenaChecks: true });
    return res.arenaStats;
  };

  // 1) 经多级别名写 fn drop 钩子在借用区间内必须阻断第 ② 类消除（直接锁死 M5 撤回变异）
  const aliasDropStats = checkElideCounts(
    `
struct Leaf { kind: i64, opt: i64? }
struct HookWriter { target: arena(mut) Leaf, flag: i64 }
type HookWriterA1 = HookWriter
type HookWriterA2 = HookWriterA1
impl HookWriterA2 {
  fn drop(own self) -> void {
    @safe("别名钩子写")
    self.target.opt = null
  }
}
fn c1(p: arena(mut) Leaf, q: arena(mut) Leaf) -> i64 ! ArenaError {
  val g = p.get_mut()?
  val _hw = HookWriter { target: q, flag: 1 }
  return g.kind
}
fn c2(p: arena(mut) Leaf, q: arena(mut) Leaf) -> i64 ! ArenaError {
  val g = p.get_mut()?
  val fl: i64 = HookWriter { target: q, flag: 2 }.flag
  return g.kind + fl
}
`,
    "d396_alias_drop_elide.jn",
  );
  assert.equal(aliasDropStats.elidedBorrowEntries, 0, `经别名写用户 drop 钩子的区间不得消除第 ② 类：${JSON.stringify(aliasDropStats)}`);

  // 2) 经别名写 mut self 方法：不得被误判为无副作用只读调用（且运行期结果与关闭消除一致）
  const mutAliasSrc = `
struct Leaf { pub kind: i64 }
type LeafAlias = Leaf
impl LeafAlias {
  fn bump(mut self) -> void { self.kind = self.kind + 1 }
}
fn alias_mut_self_ok() -> i64 ! ArenaError {
  var a = BumpArena.new(4096)
  val p: arena(mut) Leaf = new arena(a) Leaf { kind: 10 }
  val g = p.get_mut()?
  g.bump()
  return g.kind
}
`;
  const mutAliasStats = checkElideCounts(mutAliasSrc, "d396_alias_mut_elide.jn");
  assert.equal(mutAliasStats.elidedBorrowEntries, 0, `经别名写 mut self 方法调用不得消除第 ② 类：${JSON.stringify(mutAliasStats)}`);
  const pMut = parseSource(mutAliasSrc, "d396_alias_mut_elide.jn");
  assert.deepEqual(pMut.parseErrors, [], pMut.parseErrors.join("; "));
  const modOff = load(pMut.inputs, 1_000_000, null, {}, { elideArenaChecks: false });
  const modOn = load(pMut.inputs, 1_000_000, null, {}, { elideArenaChecks: true });
  const rOff = runOne(modOff, "alias_mut_self_ok", () => modOff.fns["alias_mut_self_ok"]!());
  const rOn = runOne(modOn, "alias_mut_self_ok", () => modOn.fns["alias_mut_self_ok"]!());
  assert.equal(rOff.kind, "pass", `关闭消除应通过：${JSON.stringify(rOff)}`);
  assert.equal(rOn.kind, "pass", `开启消除应通过：${JSON.stringify(rOn)}`);
});

test("Std-Found-2b（P-42 v1.1）：jrt IEEE 754 单舍入 mul_add / round_ties_even、多字/位反转/overflowing 原语与 FC-7 TypeConfusion", () => {
  const rt = new Runtime();
  const f64Bits = (v: number): bigint => {
    const b = new ArrayBuffer(8);
    new DataView(b).setFloat64(0, v, true);
    return new DataView(b).getBigUint64(0, true);
  };
  const f32Bits = (v: number): number => {
    const b = new ArrayBuffer(4);
    new DataView(b).setFloat32(0, v, true);
    return new DataView(b).getUint32(0, true);
  };
  const callF64 = (a: number, m: string, args: number[]): number => {
    const res = rt.call(a, m, args, S, "f64");
    assert.equal(typeof res, "number");
    return res as number;
  };
  const callF32 = (a: number, m: string, args: number[]): number => {
    const res = rt.call(Math.fround(a), m, args.map((x) => Math.fround(x)), S, "f32");
    assert.equal(typeof res, "number");
    return res as number;
  };
  const pairInt = (v: unknown): [bigint, bigint] => {
    const p0 = rt.field(v as Rec, "p0", S) as { v: bigint };
    const p1 = rt.field(v as Rec, "p1", S) as { v: bigint };
    return [p0.v, p1.v];
  };
  const pairIntBool = (v: unknown): [bigint, boolean] => {
    const p0 = rt.field(v as Rec, "p0", S) as { v: bigint };
    const p1 = rt.field(v as Rec, "p1", S) as boolean;
    return [p0.v, p1];
  };

  // 1) f64 / f32 mul_add 单舍入探针（彻底区分 (a*b)+c 双舍入）
  const eps64 = 2 ** -52;
  const fma64 = callF64(1 + eps64, "mul_add", [1 - eps64, -1.0]);
  assert.equal(f64Bits(fma64), f64Bits(-(2 ** -104)), "f64 (1+eps).mul_add(1-eps, -1) 必须得精确 -2^-104");
  const fma64Cancel = callF64(Number.MAX_VALUE, "mul_add", [2.0, -Number.MAX_VALUE]);
  assert.equal(f64Bits(fma64Cancel), f64Bits(Number.MAX_VALUE), "f64 MAX.mul_add(2, -MAX) 不得中间溢出成 Inf");
  // 零符号律
  assert.equal(f64Bits(callF64(-0.0, "mul_add", [0.0, -0.0])), 0x8000_0000_0000_0000n, "(-0)*0 + (-0) = -0");
  assert.equal(f64Bits(callF64(0.0, "mul_add", [0.0, -0.0])), 0n, "(+0)*(+0) + (-0) = +0");
  assert.equal(f64Bits(callF64(-0.0, "mul_add", [-0.0, -0.0])), 0n, "(-0)*(-0) + (-0) = +0");
  assert.equal(f64Bits(callF64(1e-308, "mul_add", [-1e-308, 0.0])), 0x8000_0000_0000_0000n, "负乘积下溢 + 0 = -0");
  assert.ok(Number.isNaN(callF64(0.0, "mul_add", [Infinity, 1.0])), "0 * Inf + 1 = NaN");
  assert.ok(Number.isNaN(callF64(Infinity, "mul_add", [1.0, -Infinity])), "Inf * 1 + (-Inf) = NaN");
  assert.equal(callF64(Infinity, "mul_add", [2.0, -1.0]), Infinity);

  const eps32 = 2 ** -23;
  const fma32 = callF32(1 + eps32, "mul_add", [1 - eps32, -1.0]);
  assert.equal(f32Bits(fma32), f32Bits(-(2 ** -46)), "f32 (1+eps32).mul_add(1-eps32, -1) 必须得精确 -2^-46");
  const f32Max = Math.fround(3.4028234663852886e38);
  assert.equal(f32Bits(callF32(f32Max, "mul_add", [2.0, -f32Max])), f32Bits(f32Max), "f32 MAX.mul_add(2, -MAX) 不得溢出");

  // 2) f64 / f32 round_ties_even（银行家舍入 + -0.0 保留）
  assert.equal(callF64(2.5, "round_ties_even", []), 2.0);
  assert.equal(callF64(3.5, "round_ties_even", []), 4.0);
  assert.equal(callF64(-2.5, "round_ties_even", []), -2.0);
  assert.equal(callF64(-3.5, "round_ties_even", []), -4.0);
  assert.equal(f64Bits(callF64(0.5, "round_ties_even", [])), 0n);
  assert.equal(f64Bits(callF64(-0.5, "round_ties_even", [])), 0x8000_0000_0000_0000n);
  assert.equal(f64Bits(callF64(-0.4, "round_ties_even", [])), 0x8000_0000_0000_0000n);
  assert.equal(callF64(0.5 - 2 ** -54, "round_ties_even", []), 0.0);
  assert.equal(callF64(Infinity, "round_ties_even", []), Infinity);
  assert.ok(Number.isNaN(callF64(NaN, "round_ties_even", [])));
  assert.equal(callF32(2.5, "round_ties_even", []), 2.0);
  assert.equal(callF32(3.5, "round_ties_even", []), 4.0);
  assert.equal(f32Bits(callF32(-0.5, "round_ties_even", [])), 0x8000_0000);

  // 3) 整数多字原语 / reverse_bits / overflowing_* + (low, high) 序（P42-Q1=A）
  const [wmLo, wmHi] = pairInt(rt.call(rt.int(0xFFFF_FFFF_FFFF_FFFFn, "u64"), "widening_mul", [rt.int(0xFFFF_FFFF_FFFF_FFFFn, "u64")], S));
  assert.equal(wmLo, 1n, "widening_mul p0 应为 low=1");
  assert.equal(wmHi, 0xFFFF_FFFF_FFFF_FFFEn, "widening_mul p1 应为 high=MAX-1");

  const [caVal, caFlag] = pairIntBool(rt.call(rt.int(255n, "u8"), "carrying_add", [rt.int(255n, "u8"), true], S));
  assert.equal(caVal, 255n);
  assert.equal(caFlag, true);

  const [bsVal, bsFlag] = pairIntBool(rt.call(rt.int(0n, "u8"), "borrowing_sub", [rt.int(0n, "u8"), true], S));
  assert.equal(bsVal, 255n);
  assert.equal(bsFlag, true);

  const rb8 = rt.call(rt.int(0b1011_0001n, "u8"), "reverse_bits", [], S) as { v: bigint };
  assert.equal(rb8.v, 0b1000_1101n);
  const rbI8 = rt.call(rt.int(-128n, "i8"), "reverse_bits", [], S) as { v: bigint };
  assert.equal(rbI8.v, 1n);

  const [oaVal, oaFlag] = pairIntBool(rt.call(rt.int(-128n, "i8"), "overflowing_abs", [], S));
  assert.equal(oaVal, -128n);
  assert.equal(oaFlag, true);

  const [onVal, onFlag] = pairIntBool(rt.call(rt.int(1n, "u8"), "overflowing_neg", [], S));
  assert.equal(onVal, 255n);
  assert.equal(onFlag, true);
  const [onZVal, onZFlag] = pairIntBool(rt.call(rt.int(0n, "u8"), "overflowing_neg", [], S));
  assert.equal(onZVal, 0n);
  assert.equal(onZFlag, false);

  const [osVal, osFlag] = pairIntBool(rt.call(rt.int(-128n, "i8"), "overflowing_shr", [rt.int(9n, "u32")], S));
  assert.equal(osVal, -64n);
  assert.equal(osFlag, true);

  // 4) FC-7 失败关闭：异构接收者/非布尔进位/跨族实参必须抛 TypeConfusion
  const expectTypeConfusion = (fn: () => void, label: string) => {
    assert.throws(fn, (e: unknown) => e instanceof TypeConfusion, label);
  };
  expectTypeConfusion(() => rt.call(rt.int(1n, "i64"), "widening_mul", [rt.int(2n, "i64")], S), "有符号 widening_mul");
  expectTypeConfusion(() => rt.call(rt.int(1n, "i64"), "carrying_add", [rt.int(2n, "i64"), false], S), "有符号 carrying_add");
  expectTypeConfusion(() => rt.call(rt.int(1n, "i64"), "borrowing_sub", [rt.int(2n, "i64"), false], S), "有符号 borrowing_sub");
  expectTypeConfusion(() => rt.call(rt.int(1n, "u64"), "overflowing_abs", [], S), "无符号 overflowing_abs");
  expectTypeConfusion(() => rt.call(rt.int(1n, "u64"), "carrying_add", [rt.int(2n, "u64"), rt.int(1n, "u64")], S), "非 bool carry");
  expectTypeConfusion(() => rt.call(rt.int(1n, "u64"), "widening_mul", [true], S), "非整数 widening_mul");
  expectTypeConfusion(() => rt.call(1.0, "mul_add", [rt.int(2n, "i64"), 3.0], S, "f64"), "非浮点 mul_add");
});

function runCheckedP39(
  src: string,
  file: string,
  fnName: string,
  expectKind: "pass" | "fault" = "pass",
  opts: { readonly expectFaultSubstr?: string; readonly gcStress?: boolean } = {},
) {
  const verdict = checkerVerdict({
    id: file,
    corpus: "spec_corpus",
    files: [{ name: file, text: src }],
    knownGap: false,
  });
  assert.equal(
    verdict.verdict,
    "accepted",
    `${file} 须通过 jenny check 零诊断前置校验，实得 ${verdict.verdict} [${verdict.codes.join(", ")}]`,
  );
  const ld = load(
    verdict.asts.map((ast) => ({ file: ast.span.file, ast })),
    1_000_000,
    null,
    opts.gcStress ? { gcAuditMode: "stress" } : undefined,
  );
  assert.deepEqual(ld.unsupported, [], `${file} 不应含不支持的构造`);
  const f = ld.fns[fnName];
  assert.ok(f !== undefined, `${file} 找不到函数 ${fnName}`);
  const out = runOne(ld, fnName, () => f());
  assert.equal(out.kind, expectKind, `${file}.${fnName} 期望 ${expectKind}，实得 ${out.kind}: ${out.detail}`);
  if (opts.expectFaultSubstr !== undefined) {
    assert.ok(
      (out.detail ?? "").includes(opts.expectFaultSubstr),
      `${file}.${fnName} 期望故障包含 ${opts.expectFaultSubstr}，实得 ${out.detail}`,
    );
  }
  if (opts.gcStress) {
    assert.ok(ld.rt.getGcDomainForTest().auditStats.safepointChecks > 0, `${file}.${fnName} 须至少触发 1 次 GC 审计安全点`);
  }
}

test("P39-1 InlineBuf<T, const N> 全栈语义：20 方法 + LIFO 逆序析构 + insert 越界先于满容 + 4 种宿主 GC stress 审计", () => {
  // 1) LIFO 析构序（truncate / clear / 作用域出口 dropValue）+ 零堆分配验证
  {
    const order: number[] = [];
    const rt = new Runtime(1_000_000, { gcAuditMode: "off" });
    rt.defineType("DropLog", {
      fields: ["id"],
      hook: (self) => {
        if (self !== null && typeof self === "object" && "k" in self && self.k === "rec") {
          const id = self.f.id;
          if (id !== null && typeof id === "object" && "k" in id && id.k === "int") order.push(Number(id.v));
        }
      },
    });
    const mk = (id: bigint) => rt.rec("DropLog", { id: rt.int(id, "i64") }, S);
    rt.enter();
    const cell = rt.decl("b", rt.inlineBuf("DropLog", 4, S), true, S);
    const bLoc = rt.loc(cell, [], S);
    rt.pushInlineBuf(bLoc, mk(1n), S);
    rt.pushInlineBuf(bLoc, mk(2n), S);
    rt.pushInlineBuf(bLoc, mk(3n), S);
    rt.call(bLoc, "truncate", [rt.int(1n, "isize")], S);
    assert.deepEqual(order, [3, 2], "truncate 须按 [len-1..new_len] 逆序析构");
    rt.pushInlineBuf(bLoc, mk(4n), S);
    rt.call(bLoc, "clear", [], S);
    assert.deepEqual(order, [3, 2, 4, 1], "clear 须按 [len-1..0] 逆序析构");
    rt.pushInlineBuf(bLoc, mk(5n), S);
    rt.pushInlineBuf(bLoc, mk(6n), S);
    rt.exit(S);
    assert.deepEqual(order, [3, 2, 4, 1, 6, 5], "作用域出口 dropValue 须按 [len-1..0] 逆序析构");
    assert.deepEqual(rt.leaks(), [], "InlineBuf 作用域退出后零资源泄漏");
  }

  // 2) insert / try_insert 越界先于满容（满容时 idx > len 必须抛 INDEX_OUT_OF_BOUNDS 而非 BAD_LENGTH / SlotPut.Full）
  runCheckedP39(
    `
fn main() -> i64 {
  var b: InlineBuf<i64, 1> = InlineBuf.new()
  b.push(10)
  val _r: SlotPut<i64> = b.try_insert(5, 20)
  return 0
}
`,
    "p39_try_insert_oob_before_full.jn",
    "main",
    "fault",
    { expectFaultSubstr: "INDEX_OUT_OF_BOUNDS" },
  );
  runCheckedP39(
    `
fn main() -> i64 {
  var b: InlineBuf<i64, 1> = InlineBuf.new()
  b.push(10)
  b.push(20)
  return 0
}
`,
    "p39_push_full_fault.jn",
    "main",
    "fault",
    { expectFaultSubstr: "BAD_LENGTH" },
  );
  runCheckedP39(
    `
fn main() -> i64 {
  var b: InlineBuf<i64, 2> = InlineBuf.new()
  b.push(10)
  b.truncate(2)
  assert(b.len() == 1 && b[0] == 10)
  return b[0]
}
`,
    "p39_truncate_gt_len_noop.jn",
    "main",
    "pass",
  );
  runCheckedP39(
    `
fn main() -> i64 {
  var b: InlineBuf<i64, 2> = InlineBuf.new()
  b.push(10)
  b.truncate(-1)
  return 0
}
`,
    "p39_truncate_neg_fault.jn",
    "main",
    "fault",
    { expectFaultSubstr: "BAD_LENGTH" },
  );

  // 3) 4 类宿主 GC 活前缀复合根 stress 审计：栈局部、struct 字段、heap 装箱、嵌套 InlineBuf<InlineBuf<gc Node, 2>, 2>
  runCheckedP39(
    `
struct GNode {
  v: i64
  next: gc? GNode
}
struct Holder {
  buf: InlineBuf<gc GNode, 3>
}
fn main() -> i64 {
  var stack_b: InlineBuf<gc GNode, 4> = InlineBuf.new()
  val n1: gc GNode = new gc GNode { v: 10, next: null }
  val n2: gc GNode = new gc GNode { v: 20, next: n1 }
  stack_b.push(own n1)
  stack_b.push(own n2)
  val popped: gc? GNode = stack_b.pop()
  val pv: i64 = match popped {
    null -> 0
    some(x) -> x.v
  }

  var hb: InlineBuf<gc GNode, 3> = InlineBuf.new()
  hb.push(new gc GNode { v: 30, next: null })
  var holder: Holder = Holder { buf: own hb }

  var hxb: InlineBuf<gc GNode, 2> = InlineBuf.new()
  hxb.push(new gc GNode { v: 40, next: null })
  val boxed: heap InlineBuf<gc GNode, 2> = new heap own hxb

  var nested: InlineBuf<InlineBuf<gc GNode, 2>, 2> = InlineBuf.new()
  var inner: InlineBuf<gc GNode, 2> = InlineBuf.new()
  inner.push(new gc GNode { v: 50, next: null })
  nested.push(own inner)

  holder.buf.clear()
  return pv + (*boxed)[0].v + nested[0][0].v
}
`,
    "p39_gc_4_hosts_stress.jn",
    "main",
    "pass",
    { gcStress: true },
  );
});

test("D394 出口契约纯只读观察豁免：ensures + 局部活 mut 视图 + raiseExit invariant + 负例(契约写/失效标签/异常恢复)", () => {
  // 1) 方法 ensures、自由函数 ensures、局部活 mut 视图退出、raiseExit invariant 正例
  runCheckedP39(
    `
pub error Bad { Boom }
struct InvHost {
  v: Vec<i64>
  invariant self.v.len() >= 1
}
impl InvHost {
  pub fn ms(mut self) -> mut []i64
    ensures result.len() == self.v.len()
  {
    return self.v.as_mut_slice()
  }
  pub fn local_mut_then_return(mut self) -> i64
    ensures result == self.v.len().as<i64>()
  {
    val m: mut []i64 = self.v.as_mut_slice()
    m[0] = m[0] + 1
    return m.len().as<i64>()
  }
  pub fn fail_with_live_mut(mut self) -> i64 ! Bad {
    val m: mut []i64 = self.v.as_mut_slice()
    m[0] = m[0] + 2
    raise Bad.Boom
  }
}
fn main() -> i64 {
  var v1: Vec<i64> = Vec.new()
  v1.push(10)
  var h: InvHost = InvHost { v: own v1 }
  val s: mut []i64 = h.ms()
  assert(s[0] == 10)
  var v2: Vec<i64> = Vec.new()
  v2.push(20)
  var h2: InvHost = InvHost { v: own v2 }
  val r1: i64 = h2.local_mut_then_return()
  assert(r1 == 1 && h2.v[0] == 21)
  val r2: i64 = h2.fail_with_live_mut() catch { 99 }
  assert(r2 == 99 && h2.v[0] == 23)
  return r1 + r2
}
`,
    "d394_ensures_and_raise_inv.jn",
    "main",
  );

  // 1b) D394 jrt 标签分支（checkExclAccess accessTag !== null 路径，d03_tag_path 形态）：split_at_mut 返回子视图、ensures 经父视图形参只读观察
  runCheckedP39(
    `
fn first_half(s: mut []i64) -> mut []i64
  ensures result.len() <= s.len()
{
  val (a, b) = s.split_at_mut(1)
  return a
}
fn main() -> i64 {
  var v: Vec<i64> = Vec.new()
  v.push(1)
  v.push(2)
  val h: mut []i64 = first_half(v.as_mut_slice())
  h[0] = 5
  assert(h.len() == 1 && h[0] == 5)
  return h[0]
}
`,
    "d394_d03_tag_path.jn",
    "main",
  );

  // 2) 运行期底线：contractReadDepth > 0 时仅豁免活跃独占读冲突，严禁豁免写访问与 !alive 失效标签读，且下溢抛错
  {
    const rt = new Runtime(100_000, { gcAuditMode: "off" });
    rt.enter();
    const v = rt.vec("i64", S);
    rt.push(v, rt.int(1n, "i64"), S);
    const mv = rt.asSlice(v, S, true);
    // 活跃独占标签期间：正常读报错，contractReadDepth > 0 读放行，写仍然报错
    assert.throws(() => rt.len(v, S), (e: unknown) => e instanceof Fault && e.fault === "EXCLUSIVE_VIOLATION", "非契约读须报 EXCLUSIVE_VIOLATION");
    rt.enterContractRead();
    try {
      assert.equal(rt.len(v, S), 1n, "契约只读观察须放行");
      assert.throws(() => rt.push(v, rt.int(2n, "i64"), S), (e: unknown) => e instanceof Fault && e.fault === "EXCLUSIVE_VIOLATION", "契约期写冲突绝不豁免");
    } finally {
      rt.exitContractRead();
    }
    // 退出后恢复严格检查，下溢必须抛错
    assert.throws(() => rt.len(v, S), (e: unknown) => e instanceof Fault && e.fault === "EXCLUSIVE_VIOLATION", "退出契约后读恢复报错");
    assert.throws(() => rt.exitContractRead(), /contractReadDepth 下溢/, "未配对 exitContractRead 须抛内部断言");

    // 失效标签 (!alive) 即使在 contractReadDepth > 0 下也绝不豁免
    if (mv.exclTag !== undefined) mv.exclTag.alive = false;
    rt.enterContractRead();
    try {
      assert.throws(() => rt.len(mv, S), (e: unknown) => e instanceof Fault && e.fault === "EXCLUSIVE_VIOLATION", "失效标签 (!alive) 读绝不豁免");
    } finally {
      rt.exitContractRead();
    }
    rt.exit(S);
  }
});

console.log(`\n${passed} passed`);
