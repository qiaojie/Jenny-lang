// ============================================================================
// fuzz_ops_tests —— T-20261202-fuzz-gc-fault-ops 单测（G2 先红 + G4 回归锁）
//
// 覆盖设计卡 FC-1～FC-8：
//   1. CLI 参数解析失败关闭（真实入口 node tools/fuzz.ts）；
//   2. unitOutcome 预期故障白名单与 rejected 隔离；
//   3. runOneInner 可恢复故障拆除后置泄漏与残留守卫校验；
//   4. checkerVerdict 透传 gcPolicy（cyclic / rc_only / forbid）；
//   5. 12 个新增 AST 算子（G1–G7、F1–F5）可生成性、R5b 零不可达语句与 FC-8 零臆造；
//   6. evaluate 内部断言捕获（FC-2）；
//   7. 真实 CLI --gc-fault 端到端输出与 defects.json 清单校验。
// ============================================================================

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { checkerVerdict, unitOutcome, type Unit } from "../../src/backend/js/corpus.ts";
import { load, parseSource, runOne, type TestOutcome } from "../../src/backend/js/run.ts";
import { Fault } from "../../runtime/jrt.ts";
import { printModule } from "../../src/frontend/ast_printer.ts";

const compilerDir = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

let passed = 0;
let failed = 0;

async function test(name: string, fn: () => void | Promise<void>): Promise<void> {
  try {
    await fn();
    passed += 1;
    console.log(`ok ${passed} - ${name}`);
  } catch (e) {
    failed += 1;
    console.error(`FAIL - ${name}: ${(e as Error).message}`);
  }
}

function runFuzzCli(args: readonly string[]): { code: number | null; stdout: string; stderr: string } {
  const r = spawnSync(process.execPath, ["tools/fuzz.ts", ...args], {
    cwd: compilerDir,
    encoding: "utf8",
    timeout: 60_000,
  });
  return { code: r.status, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
}

function memUnit(id: string, text: string): Unit {
  return { id, corpus: "spec_corpus", files: [{ name: `${id}.jn`, text }], knownGap: false };
}

function assertCheckClean(src: string, id = "probe"): void {
  const cv = checkerVerdict(memUnit(id, src));
  assert.equal(cv.verdict, "accepted", `${id} 应通过 jenny check 零诊断，实得 ${cv.verdict}: ${cv.codes.join(",")}`);
}

// ---------------------------------------------------------------------------
// 1. FC-1：CLI 参数严格校验（真实入口）
// ---------------------------------------------------------------------------

await test("FC-1a: --ops 未知取值返回退出码 2", () => {
  const r = runFuzzCli(["--ops=bogus", "--n", "1"]);
  assert.equal(r.code, 2, `期望退出码 2，实得 ${r.code}，stderr=${r.stderr}`);
});

await test("FC-1b: --ops 缺取值返回退出码 2", () => {
  const r = runFuzzCli(["--ops"]);
  assert.equal(r.code, 2, `期望退出码 2，实得 ${r.code}`);
});

await test("FC-1c: --legacy-ops 与 --gc-fault 互斥返回退出码 2", () => {
  const r = runFuzzCli(["--legacy-ops", "--gc-fault", "--n", "1"]);
  assert.equal(r.code, 2, `期望退出码 2，实得 ${r.code}`);
});

await test("FC-1d: --legacy-ops 与 --ops=gc 互斥返回退出码 2", () => {
  const r = runFuzzCli(["--legacy-ops", "--ops=gc", "--n", "1"]);
  assert.equal(r.code, 2, `期望退出码 2，实得 ${r.code}`);
});

// ---------------------------------------------------------------------------
// 2. FC-5：unitOutcome 预期故障白名单与拒绝态隔离
// ---------------------------------------------------------------------------

await test("FC-5a: 默认无参 unitOutcome 仍把纯 fault 判为 unverified（零破坏）", () => {
  const f: TestOutcome = { name: "f", kind: "fault", detail: "DIVIDE_BY_ZERO", fault: "DIVIDE_BY_ZERO" };
  assert.equal(unitOutcome([f]), "unverified");
});

await test("FC-5b: acceptExpectedFaults=true 放行白名单可恢复/预期故障并判 clean", () => {
  const allowed = [
    "DIVIDE_BY_ZERO",
    "INDEX_OUT_OF_BOUNDS",
    "INTEGER_OVERFLOW",
    "BAD_LENGTH",
    "CONTRACT_VIOLATION",
    "FAULT_DURING_TEARDOWN",
    "RUNTIME_BORROW_VIOLATION",
  ];
  const fn = unitOutcome as (
    outcomes: readonly TestOutcome[],
    opts?: { acceptExpectedFaults?: boolean; acceptCycleLeak?: boolean },
  ) => string;
  for (const code of allowed) {
    const o: TestOutcome = { name: "f", kind: "fault", detail: code, fault: code };
    assert.equal(fn([o], { acceptExpectedFaults: true }), "clean", `白名单故障 ${code} 应判 clean`);
  }
});

await test("FC-5c: acceptExpectedFaults=true 仍拦截非白名单致命故障、leak、violation、illtyped、viaExtern", () => {
  const fn = unitOutcome as (
    outcomes: readonly TestOutcome[],
    opts?: { acceptExpectedFaults?: boolean; acceptCycleLeak?: boolean },
  ) => string;
  assert.equal(
    fn([{ name: "f", kind: "fault", detail: "OUT_OF_MEMORY", fault: "OUT_OF_MEMORY" }], { acceptExpectedFaults: true }),
    "unverified",
  );
  assert.equal(
    fn([{ name: "f", kind: "leak", detail: "LEAK" }], { acceptExpectedFaults: true }),
    "bad",
  );
  assert.equal(
    fn([{ name: "f", kind: "violation", detail: "[UAF] ..." }], { acceptExpectedFaults: true }),
    "bad",
  );
  assert.equal(
    fn([{ name: "f", kind: "illtyped", detail: "type" }], { acceptExpectedFaults: true }),
    "illtyped",
  );
  assert.equal(
    fn([{ name: "f", kind: "violation", detail: "[READ_UNINIT]", viaExtern: true }], { acceptExpectedFaults: true }),
    "unverified",
  );
});

await test("FC-5d: acceptCycleLeak=true 仅放行 GC_CYCLE_LEAK_DETECTED 失败结果", () => {
  const fn = unitOutcome as (
    outcomes: readonly TestOutcome[],
    opts?: { acceptExpectedFaults?: boolean; acceptCycleLeak?: boolean },
  ) => string;
  const cyc: TestOutcome = {
    name: "f",
    kind: "fail",
    detail: "GC_CYCLE_LEAK_DETECTED: rc_only 域结束检出残余强引用环（--strict-gc-cycles）",
  };
  const otherFail: TestOutcome = { name: "f", kind: "fail", detail: "? 传出错误值" };
  assert.equal(fn([cyc]), "unverified");
  assert.equal(fn([cyc], { acceptCycleLeak: true }), "clean");
  assert.equal(fn([otherFail], { acceptCycleLeak: true }), "unverified");
});

// ---------------------------------------------------------------------------
// 3. FC-4：runOneInner 故障路径后置泄漏与残留守卫检查
// ---------------------------------------------------------------------------

await test("FC-4a: 正常可恢复故障完成容器/拥有值退栈拆除且无泄漏时返回 fault", () => {
  const src = `
struct Node { v: i64 }
fn f() -> i64 {
  var xs: Vec<i64> = Vec.new()
  xs.push(1)
  val g: gc Node = new gc Node { v: 2 }
  var z: i64 = 0
  val r: i64 = g.v / z
  return r
}
`;
  assertCheckClean(src, "fc4a");
  const ps = parseSource(src, "fc4a.jn");
  const ld = load(ps.inputs, 1_000_000, null, { checkFaultLeaks: true });
  const o = runOne(ld, "f", () => ld.fns["f"]!());
  assert.equal(o.kind, "fault", `应为干净 fault，实得 ${o.kind}: ${o.detail}`);
  assert.equal(o.fault, "DIVIDE_BY_ZERO");
});

await test("FC-4b: 可恢复故障拆除后若残留未释放资源，checkFaultLeaks=true 下 runOne 必须报 leak 而非 fault", () => {
  const src = `fn noop() -> i64 { return 0 }`;
  assertCheckClean(src, "fc4b");
  const ps = parseSource(src, "fc4b.jn");
  const ld = load(ps.inputs, 1_000_000, null, { checkFaultLeaks: true });
  const o = runOne(ld, "leak_on_fault", () => {
    // 在 rt 中分配一个未绑定到任何作用域槽的堆盒（模拟故障拆除漏释资源），随后抛可恢复故障
    ld.rt.box("i64", ld.rt.int(1n, "i64"), "test:leak");
    throw new Fault("DIVIDE_BY_ZERO", "除数为 0", "test:div0");
  });
  assert.equal(o.kind, "leak", `故障拆除后仍有未释资源应报 leak，实得 ${o.kind}: ${o.detail}`);
});

await test("FC-4c: 可恢复故障拆除后若残留未释放 gc 隐式守卫，checkFaultLeaks=true 下 runOne 必须报 leak 而非 fault", () => {
  const src = `
struct Node { v: i64 }
fn mk() -> gc Node {
  return new gc Node { v: 1 }
}
`;
  assertCheckClean(src, "fc4c");
  const ps = parseSource(src, "fc4c.jn");
  const ld = load(ps.inputs, 1_000_000, null, { checkFaultLeaks: true });
  const o = runOne(ld, "leaked_guard_on_fault", () => {
    const ref = ld.fns["mk"]!();
    // 故意挂一个未释放的读守卫（KA+KB），然后触发可恢复故障
    ld.rt.gcEnterGuard(ref, "Read", "test:guard");
    throw new Fault("INDEX_OUT_OF_BOUNDS", "下标越界", "test:oob");
  });
  assert.equal(o.kind, "leak", `故障拆除后残留未释守卫应报 leak，实得 ${o.kind}: ${o.detail}`);
});

await test("FC-4d: 二次故障升格 FAULT_DURING_TEARDOWN 致命中止不误报 leak", () => {
  const src = `
struct Bomb { zero: i64 }
impl Bomb {
  fn drop(own self) -> void {
    val _c: i64 = 1 / self.zero
  }
}
fn f() -> i64 {
  val b1: Bomb = Bomb { zero: 0 }
  val b2: Bomb = Bomb { zero: 0 }
  val _x: i64 = b1.zero + b2.zero
  return 0
}
`;
  assertCheckClean(src, "fc4d");
  const ps = parseSource(src, "fc4d.jn");
  const ld = load(ps.inputs, 1_000_000, null, { checkFaultLeaks: true });
  const o = runOne(ld, "f", () => ld.fns["f"]!());
  assert.equal(o.kind, "fault", `致命升格应报 fault 而非 leak，实得 ${o.kind}: ${o.detail}`);
  assert.equal(o.fault, "FAULT_DURING_TEARDOWN");
});

await test("FC-4e (T19): 默认未开 checkFaultLeaks 时保持既有 fault 口径（防 D354/D358 阻断常规回归；T19 退役时删除）", () => {
  const src = `fn noop() -> i64 { return 0 }`;
  assertCheckClean(src, "fc4e");
  const ps = parseSource(src, "fc4e.jn");
  const ld = load(ps.inputs);
  const o = runOne(ld, "default_gate", () => {
    ld.rt.box("i64", ld.rt.int(1n, "i64"), "test:t19");
    throw new Fault("DIVIDE_BY_ZERO", "除数为 0", "test:div0");
  });
  assert.equal(o.kind, "fault", `T19 默认门控关闭态应返回 fault，实得 ${o.kind}: ${o.detail}`);
});

// ---------------------------------------------------------------------------
// 4. checkerVerdict 透传 gcPolicy（cyclic / rc_only / forbid）
// ---------------------------------------------------------------------------

await test("Q3: checkerVerdict 透传 gcPolicy（cyclic 无 W0308，rc_only 报 W0308，forbid 报 E0520）", () => {
  const src = `
struct Node {
  v: i64
  next: gc? Node
}
fn f() -> i64 {
  val a: gc Node = new gc Node { v: 1, next: null }
  return a.v
}
`;
  const u = memUnit("gc_policy_probe", src);
  const cvFn = checkerVerdict as (unit: Unit, opts?: { gcPolicy?: "cyclic" | "rc_only" | "forbid" }) => {
    verdict: string;
    codes: string[];
    warnings: string[];
  };
  const cyc = cvFn(u);
  assert.equal(cyc.verdict, "accepted");
  assert.ok(!cyc.warnings.some((w) => w.startsWith("W0308")), `cyclic 下自递归不应报 W0308，实得 ${cyc.warnings.join(",")}`);
  const rc = cvFn(u, { gcPolicy: "rc_only" });
  assert.equal(rc.verdict, "accepted");
  assert.ok(rc.warnings.some((w) => w.startsWith("W0308")), `rc_only 下应报 W0308，实得 ${rc.warnings.join(",")}`);
  const fbd = cvFn(u, { gcPolicy: "forbid" });
  assert.equal(fbd.verdict, "rejected");
  assert.ok(fbd.codes.some((c) => c.startsWith("E0520")), `forbid 下应报 E0520，实得 ${fbd.codes.join(",")}`);
});

// ---------------------------------------------------------------------------
// 5. 12 个新增 AST 算子（G1–G7、F1–F5）+ R5b 零不可达 + FC-2 内部断言捕获
// ---------------------------------------------------------------------------

await test("G1–G7 & F1–F5: fuzz.ts 导出算子入口、覆盖全部 12 算子且遵守 R5b 与 FC-8", async () => {
  const mod = (await import("../../tools/fuzz.ts")) as Record<string, unknown>;
  assert.equal(typeof mod["parseOpsCliArg"], "function", "fuzz.ts 应导出 parseOpsCliArg");
  assert.equal(typeof mod["mutateWithMode"], "function", "fuzz.ts 应导出 mutateWithMode");
  assert.equal(typeof mod["deadStmtCount"], "function", "fuzz.ts 应导出 deadStmtCount");
  assert.equal(typeof mod["evaluate"], "function", "fuzz.ts 应导出 evaluate");

  const mutateWithMode = mod["mutateWithMode"] as (
    ast: unknown,
    rng: () => number,
    mode: "all" | "legacy" | "gc" | "fault" | "gc,fault",
  ) => string | null;
  const deadStmtCount = mod["deadStmtCount"] as (ast: unknown) => number;

  const gcSeedSrc = `
struct Node {
  v: i64
  next: gc? Node
  items: Vec<i64>
}
struct HookRes { tag: i64 }
impl HookRes {
  fn drop(own self) -> void {
    val _x: i64 = self.tag
  }
}
struct Wrap { g: gc Node, r: HookRes }
fn take_node(own x: gc Node) -> gc Node {
  val t: gc Node = new gc Node { v: 0, next: null, items: Vec.new() }
  val _y: i64 = t.v
  return x
}
fn read_node(x: gc Node) -> i64 {
  return x.v
}
fn work() -> i64 {
  var a: gc Node = new gc Node { v: 1, next: null, items: Vec.new() }
  var b: gc Node = new gc Node { v: 2, next: null, items: Vec.new() }
  val w: gc(weak) Node = a.weak()
  var xs: Vec<Wrap> = Vec.new()
  xs.push(Wrap { g: new gc Node { v: 3, next: null, items: Vec.new() }, r: HookRes { tag: 1 } })
  val c: gc Node = take_node(own b)
  val r: i64 = read_node(c)
  val _alive: bool = w.is_alive()
  return a.v + r
}
`;
  assertCheckClean(gcSeedSrc, "gc_ops_seed");

  const faultSeedSrc = `
error E { Boom }
struct Node { v: i64 }
struct Hook { tag: i64 }
impl Hook {
  fn drop(own self) -> void {
    val _x: i64 = self.tag
  }
}
struct Hook2 { tag: i64 }
impl Hook2 {
  fn drop(own self) -> void {
    val _x: i64 = self.tag
  }
}
fn mk_res() -> Node ! E {
  return Node { v: 7 }
}
fn work() -> i64 ! E {
  val h1: Hook = Hook { tag: 1 }
  val h2: Hook2 = Hook2 { tag: 2 }
  var xs: Vec<i64> = Vec.new()
  xs.push(10)
  val res: Node ! E = mk_res()
  val n: Node = res?
  val _sum: i64 = h1.tag + h2.tag + n.v
  return xs.len()
}
`;
  assertCheckClean(faultSeedSrc, "fault_ops_seed");

  const makeRng = (seed: number) => {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };

  const gcHits = new Set<string>();
  const gcAst0 = parseSource(gcSeedSrc, "gc_ops_seed.jn").inputs[0]!.ast;
  const rng1 = makeRng(101);
  for (let i = 0; i < 400; i += 1) {
    const clone = structuredClone(gcAst0);
    const d = mutateWithMode(clone, rng1, "gc");
    if (d === null) continue;
    gcHits.add(d);
    assert.equal(deadStmtCount(clone), deadStmtCount(gcAst0), `GC 算子「${d}」违反 R5b`);
    const printed = printModule(clone);
    const reparsed = parseSource(printed, "gc_ops_seed.jn");
    assert.deepEqual(reparsed.parseErrors, [], `GC 算子「${d}」打印后不可解析：\n${printed}`);
  }
  const wantGcOps = [
    "gc 字段重赋值（改边/置空）",
    "借用期间写 gc 字段（KA/KB）",
    "gc 弱引用生命周期序列",
    "gc 无名临时 own 移交",
    "gc 混合容器批量拆除",
    "gc 静态安全边界探针",
    "gc 强环 / 跨界边构造",
  ];
  for (const name of wantGcOps) {
    assert.ok(gcHits.has(name), `GC 算子「${name}」400 次尝试未命中；已命中：${[...gcHits].join("、")}`);
  }

  const faultHits = new Set<string>();
  const faultAst0 = parseSource(faultSeedSrc, "fault_ops_seed.jn").inputs[0]!.ast;
  const rng2 = makeRng(202);
  let faultAcceptedCount = 0;
  for (let i = 0; i < 400; i += 1) {
    const clone = structuredClone(faultAst0);
    const d = mutateWithMode(clone, rng2, "fault");
    if (d === null) continue;
    faultHits.add(d);
    assert.equal(deadStmtCount(clone), deadStmtCount(faultAst0), `故障算子「${d}」违反 R5b`);
    const printed = printModule(clone);
    const reparsed = parseSource(printed, "fault_ops_seed.jn");
    assert.deepEqual(reparsed.parseErrors, [], `故障算子「${d}」打印后不可解析：\n${printed}`);
    if (checkerVerdict(memUnit("m", printed)).verdict === "accepted") faultAcceptedCount += 1;
  }
  const wantFaultOps = [
    "拥有值存活点注入故障",
    "析构钩子内注入故障",
    "级联/二次故障注入",
    "容器修改点前故障注入",
    "Result 移交/复制与故障混合",
  ];
  for (const name of wantFaultOps) {
    assert.ok(faultHits.has(name), `故障算子「${name}」400 次尝试未命中；已命中：${[...faultHits].join("、")}`);
  }
  assert.ok(faultAcceptedCount > 50, `故障算子变异体应有充足 accepted 样本（FC-8），实得 ${faultAcceptedCount}`);
});

// ---------------------------------------------------------------------------
// 6. FC-2：未捕获内部断言异常不被吞为 skip
// ---------------------------------------------------------------------------

await test("FC-2: runOne 或驱动路径抛未归类内部断言时，fuzz wrapInternalAssert 归为 violation 缺陷", async () => {
  const mod = (await import("../../tools/fuzz.ts")) as Record<string, unknown>;
  assert.equal(typeof mod["classifyUncaughtRuntimeError"], "function", "fuzz.ts 应导出 classifyUncaughtRuntimeError");
  const fn = mod["classifyUncaughtRuntimeError"] as (name: string, e: unknown) => TestOutcome;
  const o = fn("f", new Error("jrt 内部断言：gcShadowPop：违反严格 LIFO 顺序，栈顶为 #3，尝试弹出 #2"));
  assert.equal(o.kind, "violation");
  assert.ok(o.detail.includes("[INTERNAL_ASSERT]"), `应标 [INTERNAL_ASSERT]，实得 ${o.detail}`);
});

// ---------------------------------------------------------------------------
// 7. 真实 CLI --gc-fault 端到端 smoke 测试
// ---------------------------------------------------------------------------

await test("CLI: node tools/fuzz.ts --gc-fault --n 80 --seed 42 --show 0 --out <tmp> 端到端通过", () => {
  const dir = mkdtempSync(join(tmpdir(), "jenny_fuzz_gc_fault_"));
  try {
    const r = runFuzzCli(["--gc-fault", "--n", "80", "--seed", "42", "--show", "0", "--out", dir]);
    assert.equal(r.code, 0, `期望退出码 0，实得 ${r.code}\nstdout:\n${r.stdout}\nstderr:\n${r.stderr}`);
    assert.ok(r.stdout.includes("变异后不可达语句变多的变异体 0"), `R5b 须为 0：\n${r.stdout}`);
    assert.ok(r.stdout.includes("rc_only 策略评估"), `输出应包含 rc_only 策略统计：\n${r.stdout}`);
    const manifestPath = join(dir, "defects.json");
    assert.ok(existsSync(manifestPath), "应写出 defects.json");
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as { schema: number; defects: unknown[] };
    assert.equal(manifest.schema, 1);
    assert.deepEqual(manifest.defects, []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

console.log(`\n总计：${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
