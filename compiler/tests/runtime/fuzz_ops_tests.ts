// ============================================================================
// fuzz_ops_tests —— T-20261202-fuzz-gc-fault-ops 单测（G2 先红 + G4 回归锁）
//
// 覆盖设计卡 FC-1～FC-8：
//   1. CLI 参数解析失败关闭（真实入口 node tools/fuzz.ts）；
//   2. unitOutcome 与 evaluate 级预期故障白名单及 rejected 隔离（FC-5）；
//   3. runOneInner 可恢复故障拆除后置泄漏与残留守卫默认校验（FC-4）；
//   4. checkerVerdict 透传 gcPolicy（cyclic / rc_only / forbid）；
//   5. 12 个新增 AST 算子（G1–G7、F1–F5）可生成性、R5b 零不可达语句与 FC-8 零臆造；
//   6. evaluate 内部断言捕获与 runGuarded 接线（FC-2）；
//   7. defects.json rc_only 策略元数据确定性单测（FC-7）；
//   8. 真实 CLI --gc-fault 端到端工具契约与 defects.json 结构校验。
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

await test("FC-5e: evaluate 级 rejected 隔离——accepted 放行白名单故障，rejected 恒不放行（防误拒率污染）", async () => {
  const { evaluate } = await import("../../tools/fuzz.ts");
  // rejected 单元：静态报 E0201（move 后使用），但运行期先触发白名单除零故障
  const rejSrc = `
fn take(own xs: Vec<i64>) -> i64 { return xs.len() }
fn f() -> i64 {
  var xs: Vec<i64> = Vec.new()
  xs.push(1)
  var z: i64 = 0
  val q: i64 = 1 / z
  val a: i64 = take(own xs)
  return a + xs.len() + q
}
`;
  const rejEv = evaluate(memUnit("fc5e_rej", rejSrc), { acceptExpectedFaults: true });
  assert.equal(rejEv.verdict, "rejected", `应被检查器拒绝，实得 ${rejEv.verdict}`);
  assert.equal(rejEv.memoryReject, true, `应属内存规则拒绝，实得 memCodes=${rejEv.memCodes.join(",")}`);
  assert.ok(rejEv.memCodes.includes("E0201"), `应含 E0201，实得 ${rejEv.memCodes.join(",")}`);
  assert.equal(rejEv.bad, null, `先发除零故障且干净拆除，不应报违例，实得 ${rejEv.bad?.detail}`);
  assert.equal(rejEv.unverified, true, "rejected 变异体绝不得受 acceptExpectedFaults 放行（否则会污染误拒率）");

  // 同构 accepted 单元：移除 move 后复读，保留同一除零故障
  const accSrc = `
fn take(own xs: Vec<i64>) -> i64 { return xs.len() }
fn f() -> i64 {
  var xs: Vec<i64> = Vec.new()
  xs.push(1)
  var z: i64 = 0
  val q: i64 = 1 / z
  val a: i64 = take(own xs)
  return a + q
}
`;
  const accEvAllow = evaluate(memUnit("fc5e_acc", accSrc), { acceptExpectedFaults: true });
  assert.equal(accEvAllow.verdict, "accepted", `同构正例应被接受，实得 ${accEvAllow.verdict}`);
  assert.equal(accEvAllow.bad, null, `干净除零拆除不应报违例，实得 ${accEvAllow.bad?.detail}`);
  assert.equal(accEvAllow.unverified, false, "accepted 变异体在 acceptExpectedFaults=true 下应判为已验证（clean）");

  // 反向对照：不传 acceptExpectedFaults 时，同构 accepted 单元仍为 unverified
  const accEvStrict = evaluate(memUnit("fc5e_acc_strict", accSrc), {});
  assert.equal(accEvStrict.verdict, "accepted");
  assert.equal(accEvStrict.unverified, true, "未启用 acceptExpectedFaults 时除零故障应保持 unverified");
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
  const ld = load(ps.inputs, 1_000_000, null);
  const o = runOne(ld, "f", () => ld.fns["f"]!());
  assert.equal(o.kind, "fault", `应为干净 fault，实得 ${o.kind}: ${o.detail}`);
  assert.equal(o.fault, "DIVIDE_BY_ZERO");
});

await test("FC-4b: 可恢复故障拆除后若残留未释放资源，默认 runOne 必须报 leak 而非 fault", () => {
  const src = `fn noop() -> i64 { return 0 }`;
  assertCheckClean(src, "fc4b");
  const ps = parseSource(src, "fc4b.jn");
  const ld = load(ps.inputs, 1_000_000, null);
  const o = runOne(ld, "leak_on_fault", () => {
    // 在 rt 中分配一个未绑定到任何作用域槽的堆盒（模拟故障拆除漏释资源），随后抛可恢复故障
    ld.rt.box("i64", ld.rt.int(1n, "i64"), "test:leak");
    throw new Fault("DIVIDE_BY_ZERO", "除数为 0", "test:div0");
  });
  assert.equal(o.kind, "leak", `故障拆除后仍有未释资源应报 leak，实得 ${o.kind}: ${o.detail}`);
});

await test("FC-4c: 可恢复故障拆除后若残留未释放 gc 隐式守卫，默认 runOne 必须报 leak 而非 fault", () => {
  const src = `
struct Node { v: i64 }
fn mk() -> gc Node {
  return new gc Node { v: 1 }
}
`;
  assertCheckClean(src, "fc4c");
  const ps = parseSource(src, "fc4c.jn");
  const ld = load(ps.inputs, 1_000_000, null);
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
  const ld = load(ps.inputs, 1_000_000, null);
  const o = runOne(ld, "f", () => ld.fns["f"]!());
  assert.equal(o.kind, "fault", `致命升格应报 fault 而非 leak，实得 ${o.kind}: ${o.detail}`);
  assert.equal(o.fault, "FAULT_DURING_TEARDOWN");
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
// 6. FC-2：未捕获内部断言异常不被吞为 skip（分类器 + evaluate runGuarded 接线）
// ---------------------------------------------------------------------------

await test("FC-2a: classifyUncaughtRuntimeError 将未归类内部断言归为 [INTERNAL_ASSERT] violation", async () => {
  const { classifyUncaughtRuntimeError } = await import("../../tools/fuzz.ts");
  const o = classifyUncaughtRuntimeError("f", new Error("jrt 内部断言：gcShadowPop：违反严格 LIFO 顺序，栈顶为 #3，尝试弹出 #2"));
  assert.equal(o.kind, "violation");
  assert.ok(o.detail.includes("[INTERNAL_ASSERT]"), `应标 [INTERNAL_ASSERT]，实得 ${o.detail}`);
});

await test("FC-2b: runGuarded 捕获驱动/运行期抛出的内部断言异常并返回 violation（不抛出崩溃）", async () => {
  const { runGuarded } = await import("../../tools/fuzz.ts");
  const oThrow = runGuarded("drive_target", () => {
    throw new Error("jrt 内部断言：gcShadowPop：违反严格 LIFO 顺序");
  });
  assert.equal(oThrow.name, "drive_target");
  assert.equal(oThrow.kind, "violation");
  assert.ok(oThrow.detail.includes("[INTERNAL_ASSERT]"), `应含 [INTERNAL_ASSERT]，实得 ${oThrow.detail}`);
  assert.ok(oThrow.detail.includes("gcShadowPop"), `应保留原始断言消息，实得 ${oThrow.detail}`);

  const oPass = runGuarded("ok_fn", () => ({ name: "ok_fn", kind: "pass", detail: "" }));
  assert.equal(oPass.kind, "pass");
});

// ---------------------------------------------------------------------------
// 7. FC-7：defects.json 策略元数据（rc_only vs 默认档）确定性校验
// ---------------------------------------------------------------------------

await test("FC-7: buildDefectRecord 与 buildDefectsManifest 对 rc_only 缺陷精确附带 gcPolicy / strictGcCycles，默认档不附带", async () => {
  const { buildDefectRecord, buildDefectsManifest } = await import("../../tools/fuzz.ts");
  const sampleFiles = [{ name: "m.jn", text: "fn f() -> i64 { return 0 }\n" }];
  const base = {
    desc: "gc 强环 / 跨界边构造",
    unit: "unit_rc",
    detail: "sample detail",
    src: sampleFiles[0]!.text,
    main: "m.jn",
    files: sampleFiles,
  };

  const memRc = buildDefectRecord(base, true);
  const memDefault = buildDefectRecord({ ...base, unit: "unit_def" }, false);
  const typeRc = buildDefectRecord({ ...base, unit: "unit_type_rc" }, true);
  const auditRc = buildDefectRecord({ ...base, unit: "unit_audit_rc" }, true);
  const auditDefault = buildDefectRecord({ ...base, unit: "unit_audit_def" }, false);

  const manifest = buildDefectsManifest(42, [memRc, memDefault], [typeRc], [auditRc, auditDefault]);
  assert.equal(manifest.schema, 1);
  assert.equal(manifest.seed, 42);
  assert.equal(manifest.defects.length, 3);
  assert.equal(manifest.auditDefects?.length, 2);

  // memory + rc_only
  assert.equal(manifest.defects[0]!.id, "defect_1");
  assert.equal(manifest.defects[0]!.kind, "memory");
  assert.equal(manifest.defects[0]!.gcPolicy, "rc_only");
  assert.equal(manifest.defects[0]!.strictGcCycles, true);

  // memory + 默认档（不得出现策略键）
  assert.equal(manifest.defects[1]!.id, "defect_2");
  assert.equal(manifest.defects[1]!.kind, "memory");
  assert.equal("gcPolicy" in manifest.defects[1]!, false, "默认档缺陷不应带 gcPolicy");
  assert.equal("strictGcCycles" in manifest.defects[1]!, false, "默认档缺陷不应带 strictGcCycles");

  // type + rc_only
  assert.equal(manifest.defects[2]!.id, "type_defect_1");
  assert.equal(manifest.defects[2]!.kind, "type");
  assert.equal(manifest.defects[2]!.gcPolicy, "rc_only");
  assert.equal(manifest.defects[2]!.strictGcCycles, true);

  // audit + rc_only vs 默认档
  assert.equal(manifest.auditDefects![0]!.id, "audit_defect_1");
  assert.equal(manifest.auditDefects![0]!.kind, "audit");
  assert.equal(manifest.auditDefects![0]!.gcPolicy, "rc_only");
  assert.equal(manifest.auditDefects![0]!.strictGcCycles, true);

  assert.equal(manifest.auditDefects![1]!.id, "audit_defect_2");
  assert.equal(manifest.auditDefects![1]!.kind, "audit");
  assert.equal("gcPolicy" in manifest.auditDefects![1]!, false, "默认档审计缺陷不应带 gcPolicy");
  assert.equal("strictGcCycles" in manifest.auditDefects![1]!, false, "默认档审计缺陷不应带 strictGcCycles");

  // 无 auditDefects 时省略该键
  const noAudit = buildDefectsManifest(99, [], [], []);
  assert.equal(noAudit.schema, 1);
  assert.deepEqual(noAudit.defects, []);
  assert.equal("auditDefects" in noAudit, false, "无审计缺陷时应省略 auditDefects 键");
});

// ---------------------------------------------------------------------------
// 8. 真实 CLI --gc-fault 端到端工具契约测试（与 develop 未修缺陷解耦）
// ---------------------------------------------------------------------------

await test("CLI: node tools/fuzz.ts --gc-fault --n 80 --seed 42 --show 0 --out <tmp> 满足工具契约与清单结构", () => {
  const dir = mkdtempSync(join(tmpdir(), "jenny_fuzz_gc_fault_"));
  try {
    const r = runFuzzCli(["--gc-fault", "--n", "80", "--seed", "42", "--show", "0", "--out", dir]);
    // 仅验证工具自身契约（不把 develop 上既有未修缺陷 D352～D358 绑成 E46 脆弱条件）：
    // 退出码只允许 0（零缺陷）或 1（检出缺陷），不得崩溃为其他退出码
    assert.ok(r.code === 0 || r.code === 1, `期望退出码 0 或 1，实得 ${r.code}\nstdout:\n${r.stdout}\nstderr:\n${r.stderr}`);
    assert.ok(r.stdout.includes("变异后不可达语句变多的变异体 0"), `R5b 须为 0：\n${r.stdout}`);
    assert.ok(r.stdout.includes("rc_only 策略评估"), `输出应包含 rc_only 策略统计：\n${r.stdout}`);
    assert.ok(r.stdout.includes("逐 GC / 故障算子统计"), `输出应包含 GC / 故障算子统计：\n${r.stdout}`);
    const manifestPath = join(dir, "defects.json");
    assert.ok(existsSync(manifestPath), "应写出 defects.json");
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as {
      schema: number;
      seed: number;
      defects: Array<Record<string, unknown>>;
      auditDefects?: Array<Record<string, unknown>>;
    };
    assert.equal(manifest.schema, 1);
    assert.equal(manifest.seed, 42);
    assert.ok(Array.isArray(manifest.defects), "defects 应为数组");
    const allEntries = [...manifest.defects, ...(manifest.auditDefects ?? [])];
    for (const item of allEntries) {
      for (const k of ["id", "kind", "unit", "desc", "detail", "main"] as const) {
        assert.equal(typeof item[k], "string", `清单条目缺字符串字段 ${k}`);
        assert.ok((item[k] as string).length > 0, `清单条目字段 ${k} 不能为空`);
      }
      assert.ok(Array.isArray(item["files"]) && (item["files"] as unknown[]).length > 0, "清单条目应含非空 files 数组");
      if ("gcPolicy" in item) {
        assert.equal(item["gcPolicy"], "rc_only", `选开档清单 gcPolicy 仅允许 rc_only，实得 ${String(item["gcPolicy"])}`);
        assert.equal(item["strictGcCycles"], true, "带 gcPolicy=rc_only 的清单条目必带 strictGcCycles=true");
      }
    }
    const hasDefect = allEntries.length > 0;
    assert.equal(
      r.code === 1,
      hasDefect,
      `退出码（${r.code}）与 defects.json 缺陷总数（${allEntries.length}）不一致`,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// 9. P-38 C-M2（M4 撤回变异靶标）：arena active_slice_muts 反向字节区间求交全入口矩阵
// ---------------------------------------------------------------------------

await test("P-38 C-M2：active_slice_muts 反向求交覆盖 get/get_opt/get_mut/for/at.get/at.set/subslice/@safe 及单字段读非对称（M4 靶标）", () => {
  const src = `
struct Pt { x: i64, y: i64 }

fn clash_get() -> i64 ! ArenaError {
  val a: BumpArena = BumpArena.new(256)
  val s: arena(mut) []i64 = a.alloc_slice_fill(4, 10)
  val m: mut []i64 = s.get_mut()?
  val r: []i64 = s.get() catch e {
    if e is ArenaError.Borrowed { return 100 + m[0] }
    return -1
  }
  return r[0] + m[0]
}

fn clash_get_opt() -> i64 ! ArenaError {
  val a: BumpArena = BumpArena.new(256)
  val s: arena(mut) []i64 = a.alloc_slice_fill(4, 10)
  val m: mut []i64 = s.get_mut()?
  val opt: []? i64 = s.get_opt()
  if opt == null { return 200 + m[0] }
  return -1
}

fn clash_get_mut() -> i64 ! ArenaError {
  val a: BumpArena = BumpArena.new(256)
  val s: arena(mut) []i64 = a.alloc_slice_fill(4, 10)
  val m: mut []i64 = s.get_mut()?
  val m2: mut []i64 = s.get_mut() catch e {
    if e is ArenaError.Borrowed { return 300 + m[0] }
    return -1
  }
  return m2[0] + m[0]
}

fn clash_for() -> i64 ! ArenaError {
  val a: BumpArena = BumpArena.new(256)
  val s: arena(mut) []i64 = a.alloc_slice_fill(4, 10)
  val m: mut []i64 = s.get_mut()?
  var acc: i64 = 0
  for x in s { acc = acc + x }
  return acc + m[0]
}

fn clash_at_get() -> i64 ! ArenaError {
  val a: BumpArena = BumpArena.new(256)
  val s: arena(mut) []i64 = a.alloc_slice_fill(4, 10)
  val m: mut []i64 = s.get_mut()?
  val v: i64 = s.at(0).get() catch e {
    if e is ArenaError.Borrowed { return 400 + m[0] }
    return -1
  }
  return v + m[0]
}

fn clash_at_set() -> i64 ! ArenaError {
  val a: BumpArena = BumpArena.new(256)
  val s: arena(mut) []i64 = a.alloc_slice_fill(4, 10)
  val m: mut []i64 = s.get_mut()?
  s.at(0).set(5) catch e {
    if e is ArenaError.Borrowed { return 500 + m[0] }
    return -1
  }
  return m[0]
}

fn clash_subslice_get() -> i64 ! ArenaError {
  val a: BumpArena = BumpArena.new(256)
  val s: arena(mut) []i64 = a.alloc_slice_fill(4, 10)
  val m: mut []i64 = s.get_mut()?
  val sub: arena(mut) []i64 = s[0..2]
  val r: []i64 = sub.get() catch e {
    if e is ArenaError.Borrowed { return 600 + m[0] }
    return -1
  }
  return r[0] + m[0]
}

@safe("测试 @safe s[0] = 1 撞 active_slice_muts")
fn clash_safe_index_write() -> i64 ! ArenaError {
  val a: BumpArena = BumpArena.new(256)
  val s: arena(mut) []i64 = a.alloc_slice_fill(4, 10)
  val m: mut []i64 = s.get_mut()?
  s[0] = 1
  return m[0]
}

@safe("测试 @safe *s 撞 active_slice_muts")
fn clash_safe_deref_slice() -> i64 ! ArenaError {
  val a: BumpArena = BumpArena.new(256)
  val s: arena(mut) []i64 = a.alloc_slice_fill(4, 10)
  val m: mut []i64 = s.get_mut()?
  val sv: []i64 = *s
  return sv[0] + m[0]
}

@safe("测试 @safe p.x 撞 active_slice_muts（next/04 §4.2 非对称规则）")
fn clash_safe_field_read_vs_slice_mut() -> i64 ! ArenaError {
  val a: BumpArena = BumpArena.new(256)
  val s: arena(mut) []Pt = a.alloc_slice_fill(2, Pt { x: 7, y: 8 })
  val m: mut []Pt = s.get_mut()?
  val p: arena(mut) Pt = s.at(0)
  return p.x + m[0].x
}

@safe("对照：@safe p.x 不撞 active_muts（保留单字段直读优化）")
fn ok_safe_field_read_vs_obj_mut() -> i64 ! ArenaError {
  val a: BumpArena = BumpArena.new(256)
  val p: arena(mut) Pt = new arena(a) Pt { x: 7, y: 8 }
  val g: Pt = p.get_mut()?
  return p.x + g.y
}

@safe("正例：不相交子切片 + 退出内层块后恢复全部读写")
fn ok_disjoint_and_after_drop() -> i64 ! ArenaError {
  val a: BumpArena = BumpArena.new(256)
  val s: arena(mut) []i64 = a.alloc_slice_fill(4, 10)
  var acc: i64 = 0
  if true {
    val lo: arena(mut) []i64 = s[0..2]
    val hi: arena(mut) []i64 = s[2..3]
    val m: mut []i64 = lo.get_mut()?
    m[0] = 33
    val r_hi: []i64 = hi.get()?
    acc = acc + m[0] + r_hi[0]
    s.at(3).set(44)?
  }
  val full: []i64 = s.get()?
  acc = acc + full[0] + full[3]
  return acc
}
`;
  const parsed = parseSource(src, "p38_c_m2_active_slice_muts.jn");
  assert.deepEqual(parsed.parseErrors, [], `解析失败：${parsed.parseErrors.join("; ")}`);
  const ld = load(parsed.inputs, 1_000_000, null, {}, { elideArenaChecks: false });
  assert.deepEqual(ld.unsupported, [], `不应有未支持构造：${ld.unsupported.join("; ")}`);

  const expectPassVal = (fnName: string, want: bigint) => {
    const out = runOne(ld, fnName, () => {
      const f = ld.fns[fnName];
      assert.ok(f !== undefined, `缺少函数 ${fnName}`);
      const r = f();
      const rv = r as { k?: string; v?: unknown };
      const inner = rv?.k === "res" ? (rv.v as { v?: unknown }) : rv;
      const got = inner?.v;
      assert.equal(got, want, `${fnName} 期望 ${want}，实得 ${String(got)}`);
      return r;
    });
    assert.equal(out.kind, "pass", `${fnName} 期望 pass，实得 ${out.kind}: ${out.detail}`);
  };
  const expectBorrowFault = (fnName: string) => {
    const out = runOne(ld, fnName, () => {
      const f = ld.fns[fnName];
      assert.ok(f !== undefined, `缺少函数 ${fnName}`);
      return f();
    });
    assert.equal(out.kind, "fault", `${fnName} 期望 fault，实得 ${out.kind}: ${out.detail}`);
    assert.equal(out.fault, "RUNTIME_BORROW_VIOLATION", `${fnName} 期望 RUNTIME_BORROW_VIOLATION，实得 ${out.fault}`);
  };

  expectPassVal("clash_get", 110n);
  expectPassVal("clash_get_opt", 210n);
  expectPassVal("clash_get_mut", 310n);
  expectBorrowFault("clash_for");
  expectPassVal("clash_at_get", 410n);
  expectPassVal("clash_at_set", 510n);
  expectPassVal("clash_subslice_get", 610n);
  expectBorrowFault("clash_safe_index_write");
  expectBorrowFault("clash_safe_deref_slice");
  expectBorrowFault("clash_safe_field_read_vs_slice_mut");
  expectPassVal("ok_safe_field_read_vs_obj_mut", 15n);
  expectPassVal("ok_disjoint_and_after_drop", 120n);
  assert.deepEqual(ld.rt.leaks(0), [], "P-38 C-M2 active_slice_muts 矩阵应 0 泄漏");
});

await test("P-38 Q16（E46）：EXCLUSIVE_VIOLATION 恒判 bad（不入预期故障白名单），绕检双独占写端到端触发且零泄漏", () => {
  const ev: TestOutcome = {
    name: "oracle_ev",
    kind: "fault",
    fault: "EXCLUSIVE_VIOLATION",
    detail: "EXCLUSIVE_VIOLATION: 模拟绕检双独占写",
  };
  assert.equal(unitOutcome([ev]), "bad", "默认 unitOutcome 必须把 EXCLUSIVE_VIOLATION 判为 bad");
  assert.equal(
    unitOutcome([ev], { acceptExpectedFaults: true }),
    "bad",
    "即使开启 acceptExpectedFaults 白名单，EXCLUSIVE_VIOLATION 仍必须判为 bad（绝不豁免）",
  );

  // 端到端 --unchecked 绕检 Q01d（双独占写）、只读降级期写入、for x in m 写入、故障拆除复借
  const src = `
fn bypass_q01d() -> i64 {
  var v: Vec<i64> = Vec.new()
  v.push(1)
  v.push(2)
  val m: mut []i64 = v.as_mut_slice()
  val m2: mut []i64 = m
  m[0] = 10
  m2[0] = 20
  return m[0] + m2[0]
}

fn bypass_ro_downgrade_write() -> i64 {
  var v: Vec<i64> = Vec.new()
  v.push(1)
  val m: mut []i64 = v.as_mut_slice()
  val r: []i64 = m
  m[0] = 99
  return r[0]
}

fn bypass_for_mut_slice_write() -> i64 {
  var v: Vec<i64> = Vec.new()
  v.push(1)
  v.push(2)
  val m: mut []i64 = v.as_mut_slice()
  var acc: i64 = 0
  for x in m {
    m[0] = 77
    acc = acc + x
  }
  return acc
}

fn ok_split_and_reborrow() -> i64 {
  var v: Vec<i64> = Vec.new()
  v.push(1)
  v.push(2)
  v.push(3)
  v.push(4)
  if true {
    val m: mut []i64 = v.as_mut_slice()
    val (l, r) = m.split_at_mut(2)
    l[0] = 10
    r[0] = 20
  }
  return v[0] + v[2]
}
`;
  const parsed = parseSource(src, "p38_q16_oracle_bypass.jn");
  assert.deepEqual(parsed.parseErrors, [], `解析失败：${parsed.parseErrors.join("; ")}`);
  const ld = load(parsed.inputs, 1_000_000, null, {});
  assert.deepEqual(ld.unsupported, [], `不应有未支持构造：${ld.unsupported.join("; ")}`);

  for (const fnName of ["bypass_q01d", "bypass_ro_downgrade_write", "bypass_for_mut_slice_write"]) {
    const out = runOne(ld, fnName, () => ld.fns[fnName]!());
    assert.equal(out.kind, "fault", `${fnName} 期望 fault，实得 ${out.kind}: ${out.detail}`);
    assert.equal(out.fault, "EXCLUSIVE_VIOLATION", `${fnName} 期望 EXCLUSIVE_VIOLATION，实得 ${out.fault}: ${out.detail}`);
    assert.equal(unitOutcome([out]), "bad", `${fnName} 触发 EXCLUSIVE_VIOLATION 必须被 unitOutcome 判为 bad`);
  }
  const okOut = runOne(ld, "ok_split_and_reborrow", () => {
    const r = ld.fns.ok_split_and_reborrow!();
    assert.equal((r as { v: bigint }).v, 30n);
    return r;
  });
  assert.equal(okOut.kind, "pass", `ok_split_and_reborrow 期望 pass，实得 ${okOut.kind}: ${okOut.detail}`);
  assert.equal(ld.rt.leakedExclusiveTags(0), 0, "端到端运行后独占标签须 0 泄漏");
});

console.log(`\n总计：${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
