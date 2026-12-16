// ============================================================================
// tests/lower/gc_lower_tests —— S2.6-2a 共用降级层 backend/lower/ 单测（E44）
//
// 依据：docs/plan/archive/s2_6_lower_layer_design.md v3 §3.1～§3.3、§4.5、§6 FC-2～FC-7、§7.2；
//       docs/handoff/T-20261201-s2-6-2a-lower-layer.md §2.3。
//
// 覆盖：
//   1. 设计卡 §7.2 第 ①～⑲ 格（计划层断言）+ 第 ⑳ 格（用户 drop 钩子安全点断言）
//   2. 14 种 GcTypeDesc 描述符全覆盖、去重、确定性、视图栈槽映射、非 gc 类型 typeIdx=0
//   3. 失败关闭 FC-2～FC-7（未知 TypeExpr、未解析投影、未知类型、非穷尽 TypeRef.ctor、
//      async fn / AwaitExpr、FiberLocal、@tls static 记 unsupportedHosts、未知白盒容器、
//      FnDecl/impl/Closure/BlueprintTestBlock/BlueprintAssert 全覆盖）
//   4. 守卫点位调试审计报告：8 种 GcGuardSiteKind、5 种能力、elided=false、C9 零地址、
//      以及与 S2.5 既有 KA/KB 守卫语料点位逐条对照
//
// 运行（在 compiler/ 下）：node tests/lower/gc_lower_tests.ts
// ============================================================================

import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkerVerdict, type Unit } from "../../src/backend/js/corpus.ts";
import { installNameTable } from "../../src/sema/type_names.ts";
import {
  buildLowerGcInput,
  lowerModuleGc,
  LowerUnsupportedError,
  makeWhiteboxDesc,
  type FnShadowPlan,
  type GcGuardSiteKind,
  type GcTypeDesc,
  type LoweredGcProgram,
  type LowerGcInput,
} from "../../src/backend/lower/index.ts";
import type {
  BlueprintAssert,
  BlueprintTestBlock,
  Expr,
  FnDecl,
  ModuleFile,
  StaticDecl,
  TypeExpr,
  TypeName,
} from "../../src/core/ast.ts";
import { coreOf } from "../../src/core/lower.ts";
import { parseSource } from "../../src/backend/js/run.ts";

let passed = 0;
let failed = 0;

function test(name: string, fn: () => void): void {
  try {
    fn();
    passed += 1;
    console.log(`ok ${passed} - ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`not ok - ${name}`);
    console.error(err instanceof Error ? err.stack ?? err.message : String(err));
  }
}

/** 从真实 .jn / .jni 源码走前端与检查器（零诊断前置校验），再组装 LowerGcInput 并降级 */
function lowerChecked(
  files: readonly { readonly name: string; readonly text: string }[],
  opts?: { readonly allowWarnings?: boolean; readonly gcPolicy?: "cyclic" | "rc_only" | "forbid" },
): { readonly cores: readonly ModuleFile[]; readonly input: LowerGcInput; readonly program: LoweredGcProgram } {
  const u: Unit = { id: "lower_test", corpus: "spec_corpus", files: [...files], knownGap: false };
  const r = checkerVerdict(u);
  assert.equal(
    r.verdict,
    "accepted",
    `测试用例未通过 jenny check：codes=${r.codes.join(",")}\nfiles=${files.map((f) => f.name).join(",")}`,
  );
  if (opts?.allowWarnings !== true) {
    const errs = r.codes.filter((c) => c.startsWith("E"));
    assert.equal(errs.length, 0, `存在静态错误诊断：${errs.join(",")}`);
  }
  const cores = r.asts.map((a) => coreOf(a));
  const input = buildLowerGcInput(cores, opts?.gcPolicy !== undefined ? { gcPolicy: opts.gcPolicy } : undefined);
  const program = lowerModuleGc(input);
  return { cores, input, program };
}

function lowerOne(
  code: string,
  name = "case.jn",
  opts?: { readonly allowWarnings?: boolean; readonly gcPolicy?: "cyclic" | "rc_only" | "forbid" },
): { readonly core: ModuleFile; readonly input: LowerGcInput; readonly program: LoweredGcProgram } {
  const res = lowerChecked([{ name, text: code }], opts);
  return { core: res.cores[0]!, input: res.input, program: res.program };
}

/** 不经过检查器直接解析并构造 Core（专用于测试 vnext 门禁拦截的 async fn / FiberLocal 等 FC-4 失败关闭形态） */
function parseCoreRaw(code: string, name = "raw.jn"): ModuleFile {
  const parsed = parseSource(code, name);
  assert.ok(parsed.inputs.length > 0, `parseCoreRaw 未产出任何代码段：${parsed.parseErrors.join("; ")}`);
  return coreOf(parsed.inputs[0]!.ast);
}

function findFn(core: ModuleFile, name: string): FnDecl {
  for (const it of core.items) {
    if (it.kind === "FnDecl" && it.name === name) return it;
    if (it.kind === "ImplDecl") {
      for (const m of it.members) {
        if (m.kind === "FnDecl" && m.name === name) return m;
      }
    }
  }
  throw new Error(`找不到函数 ${name}`);
}

function planOf(program: LoweredGcProgram, core: ModuleFile, name: string): FnShadowPlan {
  const fn = findFn(core, name);
  const plan = program.fnPlans.get(fn);
  assert.ok(plan !== undefined, `函数 ${name} 缺少 FnShadowPlan`);
  return plan;
}

function descAt(program: LoweredGcProgram, idx: number): GcTypeDesc {
  const entry = program.typeTable[idx];
  assert.ok(entry !== undefined, `typeTable[${idx}] 不存在`);
  return entry.desc;
}

const seenDescKinds = new Set<GcTypeDesc["kind"]>();
function recordAllDescKinds(program: LoweredGcProgram): void {
  for (const entry of program.typeTable) {
    seenDescKinds.add(entry.desc.kind);
  }
}

// ============================================================================
// 第一部分：设计卡 §7.2 矩阵第 ①～⑲ 格（计划层断言）+ 第 ⑳ 格安全点断言
// ============================================================================

test("矩阵 ①：具名 val/var gc T 与 gc? T 进直接影子槽，gc(weak) 不入槽", () => {
  const { core, program } = lowerOne(`
struct Item { v: i64 }
fn f() -> i64 {
  val a: gc Item = new gc Item { v: 1 }
  var b: gc? Item = null
  val w: gc(weak) Item = a.weak()
  b = a
  val ok: bool = w.is_alive()
  if ok { return a.v }
  return 0
}
`);
  recordAllDescKinds(program);
  const plan = planOf(program, core, "f");
  assert.equal(plan.needsShadowFrame, true);
  const aSlot = plan.directSlots.find((s) => s.name === "a" && s.kind === "direct_local");
  const bSlot = plan.directSlots.find((s) => s.name === "b" && s.kind === "direct_local");
  const wSlot = plan.directSlots.find((s) => s.name === "w");
  assert.ok(aSlot !== undefined, "val a: gc Item 须分配 direct_local 槽");
  assert.ok(bSlot !== undefined, "var b: gc? Item 须分配 direct_local 槽");
  assert.equal(wSlot, undefined, "gc(weak) Item 不得分配直接根槽");
  assert.equal(plan.compositeRoots.length, 0);
});

test("矩阵 ②（W2-4）：默认只读借用形参、mut 形参、own 形参与 self 形参均进 direct_param 槽且标记准确", () => {
  const { core, program } = lowerOne(`
struct Node { v: i64 }
struct Holder { g: gc Node }
impl Holder {
  fn read_self(self) -> i64 { return self.g.v }
}
fn ro_and_mut(a: gc Node, mut b: gc Node, own c: gc Node) -> i64 {
  b = c
  return a.v + b.v
}
fn param_comp(h: Holder, mut h2: Holder) -> i64 {
  return h.g.v + h2.g.v
}
`);
  recordAllDescKinds(program);
  const p1 = planOf(program, core, "ro_and_mut");
  const sa = p1.directSlots.find((s) => s.name === "a" && s.kind === "direct_param");
  const sb = p1.directSlots.find((s) => s.name === "b" && s.kind === "direct_param");
  const sc = p1.directSlots.find((s) => s.name === "c" && s.kind === "direct_param");
  assert.ok(sa !== undefined && sa.isBorrowedParam === true && sa.isMutParam === false, "只读借用形参须进 direct_param 且 isBorrowedParam=true");
  assert.ok(sb !== undefined && sb.isBorrowedParam === true && sb.isMutParam === true, "mut 形参须进 direct_param 且 isMutParam=true");
  assert.ok(sc !== undefined && sc.isBorrowedParam === false && sc.isMutParam === false, "own 形参须进 direct_param 且 isBorrowedParam=false");

  const p2 = planOf(program, core, "param_comp");
  assert.ok(p2.compositeRoots.some((r) => r.name === "h" && r.hostKind === "stack_param"), "复合借用形参 h 须登记 stack_param");
  assert.ok(p2.compositeRoots.some((r) => r.name === "h2" && r.hostKind === "stack_param"), "复合 mut 形参 h2 须登记 stack_param");

  const pSelf = planOf(program, core, "read_self");
  assert.ok(pSelf.compositeRoots.some((r) => r.name === "self" && r.hostKind === "stack_param"), "含 gc 的 self 形参须登记 stack_param");
});

test("矩阵 ③：模式绑定（match / if is / guard is / val 元组解构）产生 direct_local 与 stack_local", () => {
  const { core, program } = lowerOne(`
struct N { v: i64 }
enum OptN { SomeN(gc N), NoneN }
fn pat_all(o: OptN, p: (gc N, i64)) -> i64 {
  val (g0, k) = p
  val r1: i64 = match o {
    OptN.SomeN(x) -> x.v
    OptN.NoneN -> 0
  }
  var r2: i64 = 0
  if o is OptN.SomeN(y) {
    r2 = y.v
  }
  guard o is OptN.SomeN(z) else {
    return r1 + r2 + g0.v + k
  }
  return r1 + r2 + z.v + g0.v + k
}
`);
  recordAllDescKinds(program);
  const plan = planOf(program, core, "pat_all");
  for (const name of ["g0", "x", "y", "z"]) {
    assert.ok(
      plan.directSlots.some((s) => s.name === name && s.kind === "direct_local"),
      `模式绑定 ${name} 须分配 direct_local 槽`,
    );
  }
  assert.equal(plan.directSlots.some((s) => s.name === "k"), false, "非 gc 解构绑定 k 不入直接槽");
});

test("矩阵 ④：KA 隐式守卫点分配 temp_ka_guard 槽并与 guardSites 对齐", () => {
  const { core, program } = lowerOne(`
struct Box2 { x: i64 }
impl Box2 {
  fn read_m(self) -> i64 { return self.x }
  fn bump(mut self) -> i64 {
    self.x += 1
    return self.x
  }
}
fn use_ka() -> i64 {
  val g: gc Box2 = new gc Box2 { x: 10 }
  val a: i64 = g.read_m()
  val b: i64 = g.bump()
  return a + b
}
`);
  recordAllDescKinds(program);
  const plan = planOf(program, core, "use_ka");
  const kaSlots = plan.directSlots.filter((s) => s.kind === "temp_ka_guard");
  assert.ok(kaSlots.length >= 2, `期望至少 2 个 temp_ka_guard 槽，实得 ${kaSlots.length}`);
  const fnEntries = program.guardAuditReport.entries.filter((e) => e.fnName === "use_ka" && e.kind === "method_recv");
  assert.equal(fnEntries.length, 2, "use_ka 须报告 2 处 method_recv 守卫点");
});

test("矩阵 ⑤⑥⑦：内联嵌套 struct、元组 (gc T, i64)、定长数组 [3]gc T 复合根与描述符", () => {
  const { core, program } = lowerOne(`
struct Item { v: i64 }
struct Inner { a: gc Item, b: i64 }
struct Outer { inn: Inner, tag: i64 }
fn comps() -> i64 {
  val g: gc Item = new gc Item { v: 1 }
  val o: Outer = Outer { inn: Inner { a: g, b: 2 }, tag: 3 }
  val tup: (gc Item, i64) = (g, 9)
  val arr: [3]gc Item = [g, g, g]
  return o.inn.a.v + tup.p0.v + arr[0].v
}
`);
  recordAllDescKinds(program);
  const plan = planOf(program, core, "comps");

  // ⑤ 嵌套 struct
  const oRoot = plan.compositeRoots.find((r) => r.name === "o" && r.hostKind === "stack_local");
  assert.ok(oRoot !== undefined, "Outer 局部须登记 stack_local 复合根");
  const oDesc = descAt(program, oRoot.typeIdx);
  assert.equal(oDesc.kind, "struct");
  assert.equal(oDesc.typeKey, "Outer");
  assert.deepEqual(oDesc.fields.map((f) => f.name), ["inn"], "Outer 仅列含 gc 的 inn 字段，不列 tag");
  const innDesc = descAt(program, oDesc.fields[0]!.descIdx);
  assert.equal(innDesc.kind, "struct");
  assert.equal(innDesc.typeKey, "Inner");
  assert.deepEqual(innDesc.fields.map((f) => f.name), ["a"], "Inner 仅列 a 字段，不列 b");
  assert.deepEqual(descAt(program, innDesc.fields[0]!.descIdx), { kind: "gc_ref", nullable: false });

  // ⑥ 元组
  const tRoot = plan.compositeRoots.find((r) => r.name === "tup" && r.hostKind === "stack_local");
  assert.ok(tRoot !== undefined, "元组 (gc Item, i64) 须登记 stack_local 复合根");
  const tDesc = descAt(program, tRoot.typeIdx);
  assert.equal(tDesc.kind, "tuple");
  assert.equal(tDesc.items.length, 1);
  assert.equal(tDesc.items[0]!.index, 0);
  assert.deepEqual(descAt(program, tDesc.items[0]!.descIdx), { kind: "gc_ref", nullable: false });

  // ⑦ 定长数组
  const aRoot = plan.compositeRoots.find((r) => r.name === "arr" && r.hostKind === "stack_local");
  assert.ok(aRoot !== undefined, "定长数组 [3]gc Item 须登记 stack_local 复合根");
  const aDesc = descAt(program, aRoot.typeIdx);
  assert.equal(aDesc.kind, "array");
  assert.equal(aDesc.len, 3);
  assert.deepEqual(descAt(program, aDesc.elemIdx), { kind: "gc_ref", nullable: false });
});

test("矩阵 ⑧⑨：白盒容器 Vec<gc T>、Vec<heap BoxWithGc> 与 SlotBuf<gc T> 复合根与描述符", () => {
  const { core, program } = lowerOne(`
struct Item { v: i64 }
struct BoxWithGc { g: gc Item, n: i64 }
fn containers() -> i64 {
  var v1: Vec<gc Item> = Vec.new()
  var v2: Vec<heap BoxWithGc> = Vec.new()
  var sb: SlotBuf<gc Item> = SlotBuf.new(4)
  val g: gc Item = new gc Item { v: 7 }
  val g1: gc Item = g
  val g2: gc Item = g
  v1.push(own g1)
  val hb: heap BoxWithGc = new heap BoxWithGc { g: g, n: 1 }
  v2.push(own hb)
  val _p: SlotPut<gc Item> = sb.put(own g2)
  return v1.len() + v2.len() + sb.len()
}
`);
  recordAllDescKinds(program);
  const plan = planOf(program, core, "containers");

  const r1 = plan.compositeRoots.find((r) => r.name === "v1" && r.hostKind === "stack_local");
  assert.ok(r1 !== undefined);
  const d1 = descAt(program, r1.typeIdx);
  assert.equal(d1.kind, "whitebox");
  assert.equal(d1.container, "Vec");
  assert.deepEqual(descAt(program, d1.elemIdx), { kind: "gc_ref", nullable: false });

  const r2 = plan.compositeRoots.find((r) => r.name === "v2" && r.hostKind === "stack_local");
  assert.ok(r2 !== undefined);
  const d2 = descAt(program, r2.typeIdx);
  assert.equal(d2.kind, "whitebox");
  assert.equal(d2.container, "Vec");
  const boxDesc = descAt(program, d2.elemIdx);
  assert.equal(boxDesc.kind, "heap_box");
  const innerStruct = descAt(program, boxDesc.innerIdx);
  assert.equal(innerStruct.kind, "struct");
  assert.equal(innerStruct.typeKey, "BoxWithGc");

  const r3 = plan.compositeRoots.find((r) => r.name === "sb" && r.hostKind === "stack_local");
  assert.ok(r3 !== undefined);
  const d3 = descAt(program, r3.typeIdx);
  assert.equal(d3.kind, "whitebox");
  assert.equal(d3.container, "SlotBuf");
  assert.deepEqual(descAt(program, d3.elemIdx), { kind: "gc_ref", nullable: false });
});

test("矩阵 ⑩⑪：带标签 enum（只列 GcTrace 载荷）、非 gc 复合 T? 与 T ! E（只追踪 ok 侧）", () => {
  const { core, program } = lowerOne(`
struct Item { v: i64 }
error MyErr { Bad(i64) }
enum Mixed {
  HasGc(gc Item, i64)
  RecGc { tag: i64, node: gc Item }
  OnlyInt(i64)
  Unit
}
fn mk_res(ok: bool) -> (gc Item, i64) ! MyErr {
  if !ok { raise MyErr.Bad(1) }
  val g: gc Item = new gc Item { v: 42 }
  return (g, 1)
}
fn enums_and_opt() -> i64 {
  val g: gc Item = new gc Item { v: 5 }
  val m: Mixed = Mixed.HasGc(g, 1)
  val opt: (gc Item, i64)? = (g, 2)
  val res: (gc Item, i64) ! MyErr = mk_res(true)
  val v1: i64 = match m {
    Mixed.HasGc(x, _) -> x.v
    Mixed.RecGc { tag: _, node } -> node.v
    _ -> 0
  }
  val v2: i64 = if opt is some(p) { p.p0.v } else { 0 }
  val v3: i64 = match res {
    ok(p) -> p.p0.v
    err(_) -> 0
  }
  return v1 + v2 + v3
}
`);
  recordAllDescKinds(program);
  const plan = planOf(program, core, "enums_and_opt");

  // ⑩ enum
  const mRoot = plan.compositeRoots.find((r) => r.name === "m" && r.hostKind === "stack_local");
  assert.ok(mRoot !== undefined);
  const mDesc = descAt(program, mRoot.typeIdx);
  assert.equal(mDesc.kind, "enum");
  assert.equal(mDesc.typeKey, "Mixed");
  assert.deepEqual(mDesc.variants.map((v) => v.name), ["HasGc", "RecGc"], "enum 只列含 GcTrace 的变体，排除 OnlyInt 与 Unit");
  assert.equal(mDesc.variants[0]!.payloadKind, "tuple");
  assert.deepEqual(mDesc.variants[0]!.fields.map((f) => f.key), [0], "HasGc 只列第 0 载荷");
  assert.equal(mDesc.variants[1]!.payloadKind, "record");
  assert.deepEqual(mDesc.variants[1]!.fields.map((f) => f.key), ["node"], "RecGc 只列 node 字段");

  // ⑪ nullable 复合体
  const optRoot = plan.compositeRoots.find((r) => r.name === "opt" && r.hostKind === "stack_local");
  assert.ok(optRoot !== undefined);
  const optDesc = descAt(program, optRoot.typeIdx);
  assert.equal(optDesc.kind, "nullable");
  assert.equal(descAt(program, optDesc.innerIdx).kind, "tuple");

  // ⑪ result 仅追踪 ok 侧
  const resRoot = plan.compositeRoots.find((r) => r.name === "res" && r.hostKind === "stack_local");
  assert.ok(resRoot !== undefined);
  const resDesc = descAt(program, resRoot.typeIdx);
  assert.equal(resDesc.kind, "result");
  assert.equal(descAt(program, resDesc.okIdx).kind, "tuple");

  // mk_res 返回中值槽
  const mkPlan = planOf(program, core, "mk_res");
  assert.ok(mkPlan.returnTransitRoot !== null && mkPlan.returnTransitRoot.kind === "composite");
});

test("矩阵 ⑫：多层独占盒 heap heap Node 与跨堆环 gc → heap → heap → gc 的 heap_box 穿透链", () => {
  const { core, program } = lowerOne(`
struct Node { next: gc? Node, v: i64 }
struct Box1 { n: heap Node }
struct Box2 { b: heap Box1 }
struct CycleNode { link: heap? Box2 }
fn deep_box() -> i64 {
  val n: gc Node = new gc Node { next: null, v: 9 }
  val c: gc CycleNode = new gc CycleNode {
    link: new heap Box2 {
      b: new heap Box1 {
        n: new heap Node { next: n, v: 1 }
      }
    }
  }
  val h: heap Box2 = new heap Box2 {
    b: new heap Box1 {
      n: new heap Node { next: n, v: 2 }
    }
  }
  val has_link: i64 = if c.link != null { 1 } else { 0 }
  return n.v + has_link + h.b.n.v
}
`, "deep_box.jn", { allowWarnings: true });
  recordAllDescKinds(program);
  const plan = planOf(program, core, "deep_box");
  const hRoot = plan.compositeRoots.find((r) => r.name === "h" && r.hostKind === "stack_local");
  assert.ok(hRoot !== undefined);
  // heap Box2 -> struct Box2 -> heap Box1 -> struct Box1 -> heap Node -> struct Node -> gc_ref(nullable=true)
  const d0 = descAt(program, hRoot.typeIdx);
  assert.equal(d0.kind, "heap_box");
  const d1 = descAt(program, d0.innerIdx);
  assert.equal(d1.kind, "struct");
  assert.equal(d1.typeKey, "Box2");
  const d2 = descAt(program, d1.fields[0]!.descIdx);
  assert.equal(d2.kind, "heap_box");
  const d3 = descAt(program, d2.innerIdx);
  assert.equal(d3.kind, "struct");
  assert.equal(d3.typeKey, "Box1");
  const d4 = descAt(program, d3.fields[0]!.descIdx);
  assert.equal(d4.kind, "heap_box");
  const d5 = descAt(program, d4.innerIdx);
  assert.equal(d5.kind, "struct");
  assert.equal(d5.typeKey, "Node");
  assert.deepEqual(descAt(program, d5.fields[0]!.descIdx), { kind: "gc_ref", nullable: true });
});

test("矩阵 ⑬⑭：栈闭包环境、heap fn[copy g] 与 gc fn[copy g] 的 closure_env / erased_heap_fn 描述符", () => {
  const { core, program } = lowerOne(`
struct Item { v: i64 }
struct Holder { f: i64 }
fn closures() -> i64 {
  val g: gc Item = new gc Item { v: 11 }
  val o: gc Holder = new gc Holder { f: 3 }
  val stack_cb = fn[copy g, x = o.f]() -> i64 { return g.v + x }
  val hfn: heap fn() -> i64 = new heap fn[copy g]() -> i64 { return g.v }
  val gfn: gc fn() -> i64 = new gc fn[copy g]() -> i64 { return g.v }
  val plain_hfn: heap fn() -> i64 = new heap fn() -> i64 { return 1 }
  return stack_cb() + hfn() + gfn() + plain_hfn()
}
`);
  recordAllDescKinds(program);
  const plan = planOf(program, core, "closures");

  // 栈闭包环境（第 1 类复合根 stack_closure_env + closure_capture KA 守卫）
  const envRoot = plan.compositeRoots.find((r) => r.hostKind === "stack_closure_env");
  assert.ok(envRoot !== undefined, "栈闭包含 gc 捕获须登记 stack_closure_env 复合根");
  const envDesc = descAt(program, envRoot.typeIdx);
  assert.equal(envDesc.kind, "closure_env");
  assert.ok(envDesc.slots.some((s) => s.name === "g" && descAt(program, s.descIdx).kind === "gc_ref"));

  // heap fn 局部走 erased_heap_fn
  const hfnRoot = plan.compositeRoots.find((r) => r.name === "hfn" && r.hostKind === "stack_local");
  assert.ok(hfnRoot !== undefined);
  assert.deepEqual(descAt(program, hfnRoot.typeIdx), { kind: "erased_heap_fn" });

  // gc fn 局部走 direct_local
  const gfnSlot = plan.directSlots.find((s) => s.name === "gfn" && s.kind === "direct_local");
  assert.ok(gfnSlot !== undefined, "gc fn 须走 direct_local 直接影子槽");

  // closureEnvTypeIdx 覆盖全部 4 个闭包（含无 gc 捕获的 plain_hfn 映射为 0）
  assert.equal(program.closureEnvTypeIdx.size, 4);
  const idxVals = [...program.closureEnvTypeIdx.values()];
  assert.ok(idxVals.includes(0), "不含 gc 捕获的闭包环境 typeIdx 须为 0");
  assert.equal(idxVals.filter((x) => x > 0).length, 3, "3 个含 gc 捕获的闭包均须登记非 0 closure_env");
});

test("矩阵 ⑮：heap dyn Trait 与 gc dyn Trait，含不含 gc 具体类型的 typeIdx=0 对照", () => {
  const { core, program } = lowerOne(`
trait Eval { fn eval(self) -> i64 }
struct Item { v: i64 }
struct WithGc { g: gc Item }
struct Plain { n: i64 }
impl Eval for WithGc { fn eval(self) -> i64 { return self.g.v } }
impl Eval for Plain { fn eval(self) -> i64 { return self.n } }

fn dyn_cases() -> i64 {
  val g: gc Item = new gc Item { v: 10 }
  val hd1: heap dyn Eval = new heap WithGc { g: g }
  val hd2: heap dyn Eval = new heap Plain { n: 20 }
  val gd1: gc dyn Eval = new gc WithGc { g: g }
  val gd2: gc dyn Eval = new gc Plain { n: 30 }
  return hd1.eval() + hd2.eval() + gd1.eval() + gd2.eval()
}
`);
  recordAllDescKinds(program);
  const plan = planOf(program, core, "dyn_cases");

  const hd1Root = plan.compositeRoots.find((r) => r.name === "hd1" && r.hostKind === "stack_local");
  assert.ok(hd1Root !== undefined);
  assert.deepEqual(descAt(program, hd1Root.typeIdx), { kind: "erased_heap_dyn", traitKey: "Eval" });

  const hd2Root = plan.compositeRoots.find((r) => r.name === "hd2" && r.hostKind === "stack_local");
  assert.ok(hd2Root !== undefined);
  assert.deepEqual(descAt(program, hd2Root.typeIdx), { kind: "erased_heap_dyn", traitKey: "Eval" });

  assert.ok(plan.directSlots.some((s) => s.name === "gd1" && s.kind === "direct_local"));
  assert.ok(plan.directSlots.some((s) => s.name === "gd2" && s.kind === "direct_local"));

  // 验证 allocTypeIdx 中：WithGc 具体类型非 0，Plain 具体类型为 0
  const allocTypes = [...program.allocTypeIdx.values()];
  assert.ok(allocTypes.includes(0), "不含 gc 的具体类型 new heap Plain / new gc Plain 对应 allocTypeIdx 须为 0");
  assert.ok(allocTypes.some((idx) => idx > 0 && descAt(program, idx).kind === "struct"), "WithGc 具体类型须登记为 struct 描述符");
});

test("矩阵 ⑯⑰：句柄表 Live 与 Deferred 载荷含 gc 的 payloadGcTypeIdx 与描述符，主柄自身 typeIdx=0", () => {
  const { core, program } = lowerOne(`
struct Item { v: i64 }
struct WrapGc { g: gc Item, k: i64 }
fn read_via_guard(h: handle(own) WrapGc) -> i64 ! HandleError {
  val g_ref: borrow WrapGc = h.get()?
  return g_ref.g.v
}
fn handle_cases() -> i64 ! HandleError {
  val item: gc Item = new gc Item { v: 8 }
  val h_live: handle(own) WrapGc = new handle WrapGc { g: item, k: 1 }
  val w_ref: handle WrapGc = h_live.weak()
  val h_def: handle(own) WrapGc = new handle WrapGc { g: item, k: 2 }
  val r2: i64 = read_via_guard(h_def)?
  drop h_def
  val r1: i64 = w_ref.get()?.g.v
  return r1 + r2
}
`);
  recordAllDescKinds(program);
  const plan = planOf(program, core, "handle_cases");

  // 主柄 handle(own) / 弱柄 handle / borrow guard 本身均不是 compositeRoots（由第 5 类域级句柄表根统一追踪）
  for (const nm of ["h_live", "w_ref", "h_def", "g_ref"]) {
    assert.equal(plan.compositeRoots.some((r) => r.name === nm), false, `${nm} 不得二次登记为栈复合根`);
    assert.equal(plan.directSlots.some((s) => s.name === nm), false, `${nm} 不得登记为直接影子槽`);
  }

  // 两处 new handle WrapGc 均须产出非 0 payloadGcTypeIdx 指向 WrapGc 的 struct 描述符
  assert.equal(program.handlePayloadTypeIdx.size, 2, "两处 new handle 均须记录 payloadGcTypeIdx");
  for (const idx of program.handlePayloadTypeIdx.values()) {
    const d = descAt(program, idx);
    assert.equal(d.kind, "struct");
    assert.equal(d.typeKey, "WrapGc");
    assert.deepEqual(d.fields.map((f) => f.name), ["g"]);
  }
});

test("矩阵 ⑱：6 类跨安全点无名临时（temp_arg / temp_recv / temp_ctor_field / temp_ret / temp_host / temp_ka_guard）", () => {
  const { core, program } = lowerOne(`
struct Item { v: i64 }
struct Pair { a: gc Item, b: gc Item }
impl Item {
  fn read_v(self, other: gc Item) -> i64 { return self.v + other.v }
}
fn mk(n: i64) -> gc Item { return new gc Item { v: n } }
fn take2(a: gc Item, b: gc Item) -> i64 { return a.v + b.v }

fn all_temps() -> gc Item {
  // 1) temp_arg：实参 mk(1) 跨越第二个实参 mk(2) 安全点
  val r1: i64 = take2(mk(1), mk(2))
  // 2) temp_recv：方法链临时接收者 mk(3) 跨越实参 mk(4) 与调用安全点
  val r2: i64 = mk(3).read_v(mk(4))
  // 3) temp_ctor_field：构造字段 a 已求值后跨越字段 b 的 mk(6) 安全点
  val p: Pair = Pair { a: mk(5), b: mk(6) }
  // 5) temp_host：match 无名宿主 mk(7) 跨越分支体
  val r3: i64 = match mk(7) {
    x -> x.v
  }
  // 6) temp_ka_guard：经 gc 路径调用产生 KA 守卫槽
  val r4: i64 = p.a.read_v(p.b)
  // 4) temp_ret：返回中值槽（returnTransitRoot）
  if r1 + r2 + r3 + r4 > 0 { return mk(99) }
  return p.a
}
`);
  recordAllDescKinds(program);
  const plan = planOf(program, core, "all_temps");
  const kinds = new Set(plan.directSlots.map((s) => s.kind));
  assert.ok(kinds.has("temp_arg"), "缺少 temp_arg 临时槽");
  assert.ok(kinds.has("temp_recv"), "缺少 temp_recv 临时槽");
  assert.ok(kinds.has("temp_ctor_field"), "缺少 temp_ctor_field 临时槽");
  assert.ok(kinds.has("temp_ret"), "缺少 temp_ret 返回中值槽");
  assert.ok(kinds.has("temp_host"), "缺少 temp_host 宿主临时槽");
  assert.ok(kinds.has("temp_ka_guard"), "缺少 temp_ka_guard 守卫临时槽");
  assert.ok(plan.returnTransitRoot !== null && plan.returnTransitRoot.kind === "direct", "returnTransitRoot 须指向 direct temp_ret 槽");
  assert.ok(plan.tempRootByExpr.size >= 4, `tempRootByExpr 映射数过少：${plan.tempRootByExpr.size}`);
  assert.ok(plan.safepoints.length >= 6, `safepoints 数量过少：${plan.safepoints.length}`);
});

test("矩阵 ⑲：死槽置 NULL 点位（own x 移交、覆写 x = new_gc、显式 drop x 后紧接分配安全点）", () => {
  const { core, program } = lowerOne(`
struct Item { v: i64 }
struct BoxGc { g: gc Item }
fn consume(own b: BoxGc) -> i64 { return b.g.v }
fn dead_slots() -> i64 {
  var g: gc Item = new gc Item { v: 1 }
  g = new gc Item { v: 2 }
  val b: BoxGc = BoxGc { g: g }
  val r1: i64 = consume(own b)
  drop g
  val fresh: gc Item = new gc Item { v: 3 }
  return r1 + fresh.v
}
`);
  recordAllDescKinds(program);
  const plan = planOf(program, core, "dead_slots");
  const np = plan.nullifyPoints;
  assert.ok(np.some((p) => p.reason === "overwrite" && p.name === "g"), "覆写 g = new gc 须记录 overwrite 刷新/清零点");
  assert.ok(np.some((p) => p.reason === "own_move" && p.name === "b"), "own b 移交须记录 own_move 清零点");
  assert.ok(np.some((p) => p.reason === "explicit_drop" && p.name === "g"), "drop g 须记录 explicit_drop 清零点");
});

test("矩阵 ⑳（计划层）：带用户 drop 钩子的析构点（显式 drop / 作用域退出 / 覆写）均被识别为安全点", () => {
  const { core, program } = lowerOne(`
struct NonGcRes { id: i64 }
impl NonGcRes {
  fn drop(own self) -> void {
    val _x: i64 = self.id
  }
}
struct Item { v: i64 }
struct Wrap { g: gc Item, res: NonGcRes }
fn drop_safepoints() -> i64 {
  val a: gc Item = new gc Item { v: 1 }
  var r: NonGcRes = NonGcRes { id: 1 }
  r = NonGcRes { id: 2 }
  drop r
  val w: Wrap = Wrap { g: a, res: NonGcRes { id: 3 } }
  return w.g.v
}
`);
  recordAllDescKinds(program);
  const plan = planOf(program, core, "drop_safepoints");
  const dropSps = plan.safepoints.filter((s) => s.reason === "user_drop_hook");
  assert.ok(dropSps.length >= 3, `期望至少 3 处 user_drop_hook 安全点（覆写/显式 drop/块退出），实得 ${dropSps.length}`);
});

// ============================================================================
// 第二部分：14 种 GcTypeDesc 全覆盖（补齐 type_param / 其余白盒容器）、去重与确定性
// ============================================================================

test("描述符：泛型 type_param 槽位、视图栈槽映射为 none、非 gc 类型 typeIdx=0、去重与确定性", () => {
  const code = `
struct Item { v: i64 }
trait Show { fn show(self) -> i64 }
impl Show for Item { fn show(self) -> i64 { return self.v } }

fn poly<T: Boxable>(x: T, v: Vec<T>) -> i64 {
  return v.len()
}

fn poly_trivial<T: TrivialCopy>(x: T) -> i64 {
  return 0
}

fn views_and_dedup(xs: []gc Item, d: dyn Show, cb: fn() -> i64) -> i64 {
  val g1: gc Item = new gc Item { v: 1 }
  val g2: gc Item = new gc Item { v: 2 }
  val s: String = "hello"
  return g1.v + g2.v + xs.len() + d.show() + cb() + s.len()
}
`;
  const r1 = lowerOne(code);
  const r2 = lowerOne(code);
  recordAllDescKinds(r1.program);

  // typeTable[0] 固定为 none
  assert.deepEqual(r1.program.typeTable[0]!.desc, { kind: "none" });

  // 两次运行逐字节一致（确定性）
  assert.equal(
    JSON.stringify(r1.program.typeTable),
    JSON.stringify(r2.program.typeTable),
    "两次运行 lowerModuleGc 的 typeTable 必须逐字节一致",
  );

  // 泛型无约束形参 T → type_param 走 compositeRoots
  const polyPlan = planOf(r1.program, r1.core, "poly");
  assert.equal(polyPlan.needsShadowFrame, true);
  const xRoot = polyPlan.compositeRoots.find((r) => r.name === "x" && r.hostKind === "stack_param");
  assert.ok(xRoot !== undefined, "泛型形参 x: T 须登记为 stack_param 复合根");
  assert.deepEqual(descAt(r1.program, xRoot.typeIdx), { kind: "type_param", paramName: "T", paramIdx: 0 });
  const vRoot = polyPlan.compositeRoots.find((r) => r.name === "v" && r.hostKind === "stack_param");
  assert.ok(vRoot !== undefined);
  const vDesc = descAt(r1.program, vRoot.typeIdx);
  assert.equal(vDesc.kind, "whitebox");
  assert.equal(vDesc.container, "Vec");
  assert.deepEqual(descAt(r1.program, vDesc.elemIdx), { kind: "type_param", paramName: "T", paramIdx: 0 });

  // T: TrivialCopy 经 mayContainStrongGcType 返回 "no" → 0 根
  const trivPlan = planOf(r1.program, r1.core, "poly_trivial");
  assert.equal(trivPlan.needsShadowFrame, false, "T: TrivialCopy 不含强 gc，不应生成影子帧");

  // 视图栈槽（[]gc Item, dyn Show, fn() -> i64）与 String 均映射为 0
  const vPlan = planOf(r1.program, r1.core, "views_and_dedup");
  for (const nm of ["xs", "d", "cb", "s"]) {
    assert.equal(vPlan.compositeRoots.some((r) => r.name === nm), false, `视图/String ${nm} 不得登记复合根`);
    assert.equal(vPlan.directSlots.some((s) => s.name === nm), false, `视图/String ${nm} 不得登记直接槽`);
  }

  // 去重：同一类型多处出现只登记一次
  const keys = r1.program.typeTable.map((e) => e.key);
  assert.equal(new Set(keys).size, keys.length, "typeTable 中不得存在重复 canonicalGcTypeKey");
});

test("描述符：14 种 GcTypeDesc kind 全数覆盖确认", () => {
  const expected14: readonly GcTypeDesc["kind"][] = [
    "none",
    "gc_ref",
    "heap_box",
    "struct",
    "tuple",
    "array",
    "enum",
    "nullable",
    "result",
    "whitebox",
    "closure_env",
    "erased_heap_dyn",
    "erased_heap_fn",
    "type_param",
  ];
  for (const k of expected14) {
    assert.ok(seenDescKinds.has(k), `缺少 GcTypeDesc kind: ${k}`);
  }
  assert.equal(seenDescKinds.size, 14, `期望恰好 14 种 GcTypeDesc kind，实得 ${seenDescKinds.size}`);
});

// ============================================================================
// 第三部分：失败关闭防线 FC-2 ～ FC-7
// ============================================================================

test("FC-2：未知 TypeExpr.kind 抛内部断言；全部 5 类白盒容器经单一谓词正确合成", () => {
  const { program } = lowerOne(`
struct Item { v: i64 }
fn f() -> i64 { return 0 }
`);
  const fakeTy = { kind: "BogusTypeExpr", span: { file: "t.jn", startLine: 1, startCol: 1, endLine: 1, endCol: 1 } } as unknown as TypeExpr;
  assert.throws(
    () => program.lookupTypeIdx(fakeTy),
    /未知 TypeExpr/,
    "FC-2：未知 TypeExpr.kind 必须抛内部断言",
  );

  // 验证 2 种内建白盒容器（Vec / SlotBuf）与 3 种纯 .jn 标准库容器（VecDeque / HashMap / LruCache）
  // 在 D339 收紧后分别走 whitebox 与普通 struct 字段归纳
  const { program: containerProg } = lowerOne(`
struct Item { v: i64 }
struct VecDeque<T: NonView> { buf: SlotBuf<T> }
struct HashMap<K: NonView, V: NonView> { slots: SlotBuf<(K, V)> }
struct LruCache<K: NonView, V: NonView> { slots: SlotBuf<(K, V)> }
fn f(x: gc Item) -> i64 { return x.v }
`);
  const fakeSpan = { file: "t.jn", startLine: 1, startCol: 1, endLine: 1, endCol: 1 };
  const gcItemTy: TypeExpr = {
    kind: "TypeRef",
    ctor: "gc",
    params: [],
    inner: { kind: "TypeName", path: ["Item"], segArgs: [[]], span: fakeSpan },
    span: fakeSpan,
  };
  const i64Ty: TypeExpr = { kind: "TypeName", path: ["i64"], segArgs: [[]], span: fakeSpan };
  for (const c of ["Vec", "SlotBuf"] as const) {
    const ty: TypeName = { kind: "TypeName", path: [c], segArgs: [[gcItemTy]], span: fakeSpan };
    const idx = containerProg.lookupTypeIdx(ty);
    assert.ok(idx > 0, `${c}<gc Item> 须登记非 0 typeIdx`);
    const d = descAt(containerProg, idx);
    assert.equal(d.kind, "whitebox");
    assert.equal(d.container, c);
    assert.deepEqual(descAt(containerProg, d.elemIdx), { kind: "gc_ref", nullable: false });
  }
  {
    const vdTy: TypeName = { kind: "TypeName", path: ["VecDeque"], segArgs: [[gcItemTy]], span: fakeSpan };
    const idx = containerProg.lookupTypeIdx(vdTy);
    assert.ok(idx > 0, "真实 struct VecDeque<gc Item> 须走 struct 字段归纳登记非 0 typeIdx");
    const d = descAt(containerProg, idx);
    assert.equal(d.kind, "struct");
    assert.equal(d.typeKey, "VecDeque");
    assert.equal(d.fields.length, 1);
    const inner = descAt(containerProg, d.fields[0]!.descIdx);
    assert.equal(inner.kind, "whitebox");
    assert.equal(inner.container, "SlotBuf");
  }
  for (const c of ["HashMap", "LruCache"] as const) {
    const ty: TypeName = { kind: "TypeName", path: [c], segArgs: [[i64Ty, gcItemTy]], span: fakeSpan };
    const idx = containerProg.lookupTypeIdx(ty);
    assert.ok(idx > 0, `真实 struct ${c}<i64, gc Item> 须走 struct 字段归纳登记非 0 typeIdx`);
    const d = descAt(containerProg, idx);
    assert.equal(d.kind, "struct");
    assert.equal(d.typeKey, c);
    assert.equal(d.fields.length, 1);
    const slotDesc = descAt(containerProg, d.fields[0]!.descIdx);
    assert.equal(slotDesc.kind, "whitebox");
    assert.equal(slotDesc.container, "SlotBuf");
    const tupDesc = descAt(containerProg, slotDesc.elemIdx);
    assert.equal(tupDesc.kind, "tuple");
    assert.equal(tupDesc.items.length, 1);
    assert.equal(tupDesc.items[0]!.index, 1);
  }
});

test("FC-3：未解析具体关联投影、未注册名义类型、非穷尽 TypeRef.ctor 均失败关闭（绝不静默返回 0）", () => {
  const { program } = lowerOne(`
struct Holder { x: i64 }
fn f() -> i64 { return 0 }
`);
  const fakeSpan = { file: "t.jn", startLine: 1, startCol: 1, endLine: 1, endCol: 1 };

  // 1) 未解析具体关联投影 Holder.Item（declKey 存在且 declSegs < path.length，且无 resolveAssoc）
  const concreteProj: TypeName = {
    kind: "TypeName",
    path: ["Holder", "Item"],
    segArgs: [[], []],
    declKey: "<main>:Holder",
    declSegs: 1,
    span: fakeSpan,
  };
  assert.throws(
    () => program.lookupTypeIdx(concreteProj),
    (err: unknown) => err instanceof LowerUnsupportedError,
    "FC-3：未解析具体关联投影必须抛 LowerUnsupportedError",
  );

  // 2) 未注册名义类型 GhostType
  const unknownNom: TypeName = {
    kind: "TypeName",
    path: ["GhostType"],
    segArgs: [[]],
    span: fakeSpan,
  };
  assert.throws(
    () => program.lookupTypeIdx(unknownNom),
    (err: unknown) => err instanceof LowerUnsupportedError,
    "FC-3：未注册名义类型必须抛 LowerUnsupportedError",
  );

  // 3) 非穷尽 TypeRef.ctor
  const badRef = {
    kind: "TypeRef",
    ctor: "phantom_domain",
    params: [],
    inner: { kind: "TypeName", path: ["i64"], segArgs: [[]], span: fakeSpan },
    span: fakeSpan,
  } as unknown as TypeExpr;
  assert.throws(
    () => program.lookupTypeIdx(badRef),
    (err: unknown) => err instanceof LowerUnsupportedError || err instanceof Error,
    "FC-3：非穷尽 TypeRef.ctor 必须失败关闭抛错",
  );
});

test("FC-4：范围外宿主失败关闭（async fn / AwaitExpr / FiberLocal 抛 LowerUnsupportedError；@tls static 含强 gc 记 unsupportedHosts）", () => {
  // 1) async fn
  const asyncCore = parseCoreRaw(`
async fn af() -> i64 { return 1 }
`, "async_case.jn");
  assert.throws(
    () => lowerModuleGc(buildLowerGcInput([asyncCore])),
    (err: unknown) => err instanceof LowerUnsupportedError && /async/.test(err.message),
    "FC-4：async fn 必须抛 LowerUnsupportedError",
  );

  // 2) AwaitExpr（即便写在非 async 函数体中，也不静默跳过）
  const awaitCore = parseCoreRaw(`
fn f(x: i64) -> i64 {
  val y: i64 = x.await
  return y
}
`, "await_case.jn");
  assert.throws(
    () => lowerModuleGc(buildLowerGcInput([awaitCore])),
    (err: unknown) => err instanceof LowerUnsupportedError && /async/.test(err.message),
    "FC-4：AwaitExpr 必须抛 LowerUnsupportedError",
  );

  // 3) FiberLocal
  const flCore = parseCoreRaw(`
struct Item { v: i64 }
fn f(fl: FiberLocal<gc Item>) -> i64 { return 0 }
`, "fl_case.jn");
  assert.throws(
    () => lowerModuleGc(buildLowerGcInput([flCore])),
    (err: unknown) => err instanceof LowerUnsupportedError && /FiberLocal/.test(err.message),
    "FC-4：FiberLocal 必须抛 LowerUnsupportedError",
  );

  // 4) @tls static 含强 gc 记入 unsupportedHosts；不含 gc 的 @tls static 不记入
  const tlsCore = parseCoreRaw(`
struct Item { v: i64 }
@tls static G_ITEM: gc? Item = null
@tls static G_PLAIN: i64 = 0
fn f() -> i64 { return G_PLAIN }
`, "tls_case.jn");
  const tlsProg = lowerModuleGc(buildLowerGcInput([tlsCore]));
  assert.equal(tlsProg.unsupportedHosts.length, 1, "仅含强 gc 的 @tls static 须记入 unsupportedHosts");
  assert.equal(tlsProg.unsupportedHosts[0]!.hostKind, "tls_static");
  assert.equal(tlsProg.unsupportedHosts[0]!.name, "G_ITEM");
});

test("FC-5：白盒容器 switch 穷尽（仅内建 Vec/SlotBuf），非内建容器名抛内部断言", () => {
  for (const c of ["Vec", "SlotBuf"] as const) {
    const d = makeWhiteboxDesc(c, 1);
    assert.equal(d.kind, "whitebox");
    assert.equal(d.container, c);
  }
  for (const bad of ["VecDeque", "HashMap", "LruCache", "UnknownContainer"] as const) {
    assert.throws(
      () => makeWhiteboxDesc(bad, 1),
      /未知白盒容器/,
      `FC-5：非内建白盒容器 ${bad} 必须抛内部断言`,
    );
  }
});

test("FC-7：FnDecl（自由函数 + impl 方法）、ClosureExpr、BlueprintTestBlock 与 BlueprintAssert 全覆盖生成 FnShadowPlan", () => {
  const jni = `
\`\`\`jenny_decl
pub struct Item { pub v: i64 }
impl Item {
  pub fn get_v(self) -> i64
}
pub fn make_item(v: i64) -> gc Item
\`\`\`

\`\`\`jenny_test
test "blueprint test block with gc" {
  val g: gc Item = make_item(7)
  val cb = fn[copy g]() -> i64 { return g.get_v() }
  assert(cb() == 7)
}

make_item(5).v => 5
\`\`\`
`;
  const jn = `
impl Item {
  pub fn get_v(self) -> i64 { return self.v }
}
pub fn make_item(v: i64) -> gc Item {
  return new gc Item { v: v }
}
`;
  const { cores, program } = lowerChecked([
    { name: "m.jni", text: jni },
    { name: "m.jn", text: jn },
  ]);

  let fnCount = 0;
  let methodCount = 0;
  let testBlockCount = 0;
  let assertCount = 0;
  for (const core of cores) {
    for (const it of core.items) {
      if (it.kind === "FnDecl" && it.body !== null) {
        fnCount++;
        assert.ok(program.fnPlans.has(it), `自由函数 ${it.name} 缺 FnShadowPlan`);
      } else if (it.kind === "ImplDecl") {
        for (const m of it.members) {
          if (m.kind === "FnDecl" && m.body !== null) {
            methodCount++;
            assert.ok(program.fnPlans.has(m), `impl 方法 ${m.name} 缺 FnShadowPlan`);
          }
        }
      } else if (it.kind === "BlueprintTestBlock") {
        testBlockCount++;
        const p = program.fnPlans.get(it as BlueprintTestBlock);
        assert.ok(p !== undefined, "BlueprintTestBlock 缺 FnShadowPlan");
        assert.equal(p.needsShadowFrame, true, "含 gc 局部的 BlueprintTestBlock 须开启影子帧");
      } else if (it.kind === "BlueprintAssert") {
        assertCount++;
        assert.ok(program.fnPlans.has(it as BlueprintAssert), "BlueprintAssert 缺 FnShadowPlan");
      }
    }
  }
  assert.equal(fnCount, 1);
  assert.equal(methodCount, 1);
  assert.equal(testBlockCount, 1);
  assert.equal(assertCount, 1);
  // 闭包也被覆盖
  for (const cl of program.closureEnvTypeIdx.keys()) {
    assert.ok(program.fnPlans.has(cl), "ClosureExpr 缺 FnShadowPlan");
  }
  assert.ok(program.closureEnvTypeIdx.size >= 1);
});

// ============================================================================
// 第四部分：守卫点位调试审计报告（8 种 GcGuardSiteKind + 与 S2.5 语料对照）
// ============================================================================

test("守卫审计报告：8 种 GcGuardSiteKind 全覆盖、能力集合、elided=false 与 C9 零地址格式", () => {
  const { program } = lowerOne(`
struct Payload { v: i64, p: heap i64 }
enum Boxed { Full(Payload), Copy(i64), Empty }
struct Holder {
  x: i64
  item: Boxed
  opt: heap? Payload
  items: Vec<Payload>
}
impl Holder {
  fn read_x(self) -> i64 { return self.x }
  fn bump_x(mut self) -> i64 {
    self.x += 1
    return self.x
  }
}
fn ro_use(p: Payload) -> i64 { return p.v }
fn mut_use(mut x: i64) -> i64 {
  x += 1
  return x
}

fn cover_all_8_kinds() -> i64 {
  val g: gc Holder = new gc Holder {
    x: 1,
    item: Boxed.Full(Payload { v: 10, p: new heap i64 { 1 } }),
    opt: new heap Payload { v: 20, p: new heap i64 { 2 } },
    items: Vec.new()
  }
  // 1) method_recv (Read & Reserve/Write)
  val a: i64 = g.read_x()
  val b: i64 = g.bump_x()
  // 2) call_arg_read
  val c: i64 = ro_use(g.items[0])
  // 3) call_arg_mut
  val d: i64 = mut_use(mut g.x)
  // 4) match_pat_borrow (UniqueMove 绑定)
  val e: i64 = match g.item {
    Boxed.Full(p) -> p.v
    Boxed.Copy(n) -> n
    Boxed.Empty -> 0
  }
  // 5) nullable_narrow
  val f: i64 = if g.opt != null { g.opt.v } else { 0 }
  // 6) closure_capture（独立辅助函数避免与后续 g.x = 99 静态借用重叠；同时覆盖只读与 mut 两种捕获）
  val h: i64 = capture_once(g) + capture_mut_once(g)
  // 7) for_unique_iter
  var s: i64 = 0
  for it in g.items {
    s += it.v
  }
  // 8) write_checkpoint
  g.x = 99
  return a + b + c + d + e + f + h + s + g.x
}
fn capture_once(g: gc Holder) -> i64 {
  val cb = fn[r = g.x]() -> i64 { return r }
  return cb()
}
fn capture_mut_once(g: gc Holder) -> i64 {
  var cb = fn[mut r = g.x]() -> i64 {
    r += 1
    return r
  }
  return cb()
}
`, "all8.jn");

  const rep = program.guardAuditReport;
  assert.equal(rep.schemaVersion, 1);
  assert.equal(rep.summary.total, rep.entries.length);
  assert.equal(rep.summary.elided, 0);
  assert.equal(rep.summary.active, rep.entries.length);

  const all8: readonly GcGuardSiteKind[] = [
    "method_recv",
    "call_arg_read",
    "call_arg_mut",
    "match_pat_borrow",
    "nullable_narrow",
    "closure_capture",
    "for_unique_iter",
    "write_checkpoint",
  ];
  for (const k of all8) {
    assert.ok(rep.entries.some((e) => e.kind === k), `守卫审计报告缺少 kind=${k}`);
  }

  for (const entry of rep.entries) {
    assert.equal(entry.elided, false, "v0.2 恒不消除");
    assert.match(entry.site, /^[^:]+:\d+:\d+$/, `site 须为逻辑位置 file:line:col，不含地址：${entry.site}`);
    assert.ok(entry.pathText.length > 0, "pathText 不得为空");
    assert.ok(entry.targetGcType.includes("gc"), `targetGcType 须为强 gc 类型：${entry.targetGcType}`);
    if (entry.kind === "write_checkpoint") {
      assert.equal(entry.elideReason, "e1_never_elided");
      assert.deepEqual(entry.capabilities, ["KB_WriteCheck"]);
    } else {
      assert.equal(entry.elideReason, "v0.2_no_elision");
      assert.ok(entry.capabilities.includes("KA"), `${entry.kind} 须含 KA 能力`);
    }
  }

  // F3：全部 8 种 GcGuardSiteKind 的能力集合逐项精确 deepEqual 断言（锁死 A5 / A15 / A18～A20）
  const recvEntries = rep.entries.filter((e) => e.fnName === "cover_all_8_kinds" && e.kind === "method_recv");
  assert.ok(recvEntries.some((e) => e.capabilities.length === 2 && e.capabilities[0] === "KA" && e.capabilities[1] === "KB_Read"), "g.read_x() 须为 [KA, KB_Read]");
  assert.ok(
    recvEntries.some((e) => e.capabilities.length === 3 && e.capabilities[0] === "KA" && e.capabilities[1] === "KB_Reserve" && e.capabilities[2] === "KB_Write"),
    "g.bump_x() 须为 [KA, KB_Reserve, KB_Write]",
  );
  const argReadEntries = rep.entries.filter((e) => e.fnName === "cover_all_8_kinds" && e.kind === "call_arg_read");
  assert.ok(argReadEntries.length >= 1);
  for (const e of argReadEntries) assert.deepEqual(e.capabilities, ["KA", "KB_Read"]);

  const argMutEntries = rep.entries.filter((e) => e.fnName === "cover_all_8_kinds" && e.kind === "call_arg_mut");
  assert.ok(argMutEntries.length >= 1);
  for (const e of argMutEntries) assert.deepEqual(e.capabilities, ["KA", "KB_Reserve", "KB_Write"]);

  const patEntries = rep.entries.filter((e) => e.fnName === "cover_all_8_kinds" && e.kind === "match_pat_borrow");
  assert.equal(patEntries.length, 1, "match_pat_borrow 须恰好命中 Boxed.Full(p)");
  assert.deepEqual(patEntries[0]!.capabilities, ["KA", "KB_Read"]);

  const narrowEntries = rep.entries.filter((e) => e.fnName === "cover_all_8_kinds" && e.kind === "nullable_narrow");
  assert.equal(narrowEntries.length, 1, "nullable_narrow 须恰好命中 g.opt != null");
  assert.deepEqual(narrowEntries[0]!.capabilities, ["KA", "KB_Read"]);

  const roCapEntries = rep.entries.filter((e) => e.fnName === "capture_once" && e.kind === "closure_capture");
  assert.equal(roCapEntries.length, 1, "capture_once 须报告 1 处只读 closure_capture");
  assert.deepEqual(roCapEntries[0]!.capabilities, ["KA", "KB_Read"]);

  const mutCapEntries = rep.entries.filter((e) => e.fnName === "capture_mut_once" && e.kind === "closure_capture");
  assert.equal(mutCapEntries.length, 1, "capture_mut_once 须报告 1 处 mut closure_capture");
  assert.deepEqual(mutCapEntries[0]!.capabilities, ["KA", "KB_Reserve", "KB_Write"]);

  const forEntries = rep.entries.filter((e) => e.fnName === "cover_all_8_kinds" && e.kind === "for_unique_iter");
  assert.equal(forEntries.length, 1, "for_unique_iter 须恰好命中 for it in g.items");
  assert.deepEqual(forEntries[0]!.capabilities, ["KA", "KB_Read"]);

  const writeEntries = rep.entries.filter((e) => e.fnName === "cover_all_8_kinds" && e.kind === "write_checkpoint");
  assert.equal(writeEntries.length, 1);
  assert.deepEqual(writeEntries[0]!.capabilities, ["KB_WriteCheck"]);
});

test("守卫审计报告：与 S2.5 既有 KA/KB 语料（exec_tests.ts pos_all 与 Copy/Full 模式）点位逐条对得上", () => {
  const { program } = lowerOne(`
trait Show {
  fn show_with(self, cb: fn() -> void) -> i64
}
struct Inner { v: i64 }
impl Inner {
  fn read_with(self, cb: fn() -> void) -> i64 {
    cb()
    return self.v
  }
}
struct Box2 {
  x: i64
  a: i64
  b: i64
  inner: Inner
}
impl Show for Box2 {
  fn show_with(self, cb: fn() -> void) -> i64 {
    cb()
    return self.x
  }
}
impl Box2 {
  fn read_m(self, cb: fn() -> void) -> i64 {
    cb()
    return self.x
  }
  fn mut_m(mut self, cb: fn() -> void) -> i64 {
    self.x += 1
    cb()
    return self.x
  }
}
fn read_box(b: Box2, cb: fn() -> void) -> i64 {
  cb()
  return b.x
}
fn read_inner(i: Inner, cb: fn() -> void) -> i64 {
  cb()
  return i.v
}
fn mut_box(mut b: Box2, cb: fn() -> void) -> i64 {
  b.x += 10
  cb()
  return b.x
}
fn noop() -> void {}

fn pos_all() -> i64 {
  val g: gc Box2 = new gc Box2 { x: 5, a: 1, b: 2, inner: Inner { v: 7 } }
  val r1: i64 = g.read_m(noop)
  val r2: i64 = g.mut_m(noop)
  val r3: i64 = g.inner.read_with(noop)
  val d: gc dyn Show = g
  val r4: i64 = d.show_with(noop)
  val r5: i64 = read_box(*g, noop)
  val r6: i64 = read_inner(g.inner, noop)
  val r7: i64 = mut_box(mut *g, noop)
  g.x = 100
  return r1 + r2 + r3 + r4 + r5 + r6 + r7 + g.x
}
`, "s25_pos_all.jn");

  const entries = program.guardAuditReport.entries.filter((e) => e.fnName === "pos_all");
  // pos_all 共 8 处守卫点：
  //   r1: g.read_m(noop)         -> method_recv (KA, KB_Read)
  //   r2: g.mut_m(noop)          -> method_recv (KA, KB_Reserve, KB_Write)
  //   r3: g.inner.read_with(noop)-> method_recv (KA, KB_Read)
  //   r4: d.show_with(noop)      -> method_recv (KA, KB_Read)
  //   r5: read_box(*g, noop)     -> call_arg_read (KA, KB_Read)
  //   r6: read_inner(g.inner,..) -> call_arg_read (KA, KB_Read)
  //   r7: mut_box(mut *g, noop)  -> call_arg_mut (KA, KB_Reserve, KB_Write)
  //   g.x = 100                  -> write_checkpoint (KB_WriteCheck)
  assert.equal(entries.length, 8, `pos_all 期望精确 8 处守卫点，实得 ${entries.length}：${JSON.stringify(entries)}`);
  const expectedKinds: readonly GcGuardSiteKind[] = [
    "method_recv",
    "method_recv",
    "method_recv",
    "method_recv",
    "call_arg_read",
    "call_arg_read",
    "call_arg_mut",
    "write_checkpoint",
  ];
  assert.deepEqual(entries.map((e) => e.kind), expectedKinds);
  assert.deepEqual(entries[0]!.capabilities, ["KA", "KB_Read"]);
  assert.deepEqual(entries[1]!.capabilities, ["KA", "KB_Reserve", "KB_Write"]);
  assert.deepEqual(entries[2]!.capabilities, ["KA", "KB_Read"]);
  assert.deepEqual(entries[3]!.capabilities, ["KA", "KB_Read"]);
  assert.deepEqual(entries[4]!.capabilities, ["KA", "KB_Read"]);
  assert.deepEqual(entries[5]!.capabilities, ["KA", "KB_Read"]);
  assert.deepEqual(entries[6]!.capabilities, ["KA", "KB_Reserve", "KB_Write"]);
  assert.deepEqual(entries[7]!.capabilities, ["KB_WriteCheck"]);
  // F4①：call_arg_mut 位置对齐 gen.ts:5016 的 arg.value.span（指向 "*g" 而非 "mut *g" 关键字列）
  const mutArgLine = entries[6]!.site.split(":");
  const mutArgCol = Number(mutArgLine[2]);
  const lineText = `  val r7: i64 = mut_box(mut *g, noop)`;
  assert.equal(mutArgCol, lineText.indexOf("*g") + 1, `call_arg_mut 位置应指向 arg.value (*g) 起始列，实得 ${entries[6]!.site}`);
});

test("守卫与描述符补充边界：heap? 自递归不死循环、T?.take()、*g 写检查点、Copy 变体与标量 for 不误挂守卫", () => {
  const { program } = lowerOne(`
struct Item { v: i64 }
struct Chain { next: heap? Chain, g: gc Item }
struct Payload { v: i64, p: heap i64 }
enum Boxed { Full(Payload), Copy(i64) }
struct Host {
  opt: heap? Payload
  nums: Vec<i64>
  items: Vec<Payload>
  bx: Boxed
  val_n: i64
}
fn edge_cases() -> i64 {
  val it: gc Item = new gc Item { v: 1 }
  val ch: Chain = Chain { next: null, g: it }
  val h: gc Host = new gc Host {
    opt: new heap Payload { v: 3, p: new heap i64 { 1 } },
    nums: Vec.new(),
    items: Vec.new(),
    bx: Boxed.Copy(5),
    val_n: 0
  }
  val taken: heap? Payload = h.opt.take()
  var acc: i64 = ch.g.v
  if taken != null { acc += taken.v }
  // 标量元素 Vec<i64> 遍历不产生 for_unique_iter
  for n in h.nums { acc += n }
  // Copy(i64) 模式不产生 match_pat_borrow
  if h.bx is Boxed.Copy(k) { acc += k }
  // 直接解引用写入 *g = ... 与复合赋值 +=
  val gn: gc i64 = new gc i64 { 10 }
  *gn = 20
  *gn += 5
  return acc + *gn
}
`, "edges.jn");

  // 1) Chain 通过 heap? 自递归安全闭合，不栈溢出
  const chainEntry = program.typeTable.find((e) => e.desc.kind === "struct" && e.desc.typeKey === "Chain");
  assert.ok(chainEntry !== undefined, "Chain 描述符须存在");
  assert.equal(chainEntry.desc.kind, "struct");
  assert.deepEqual(chainEntry.desc.fields.map((f) => f.name), ["next", "g"]);
  const nextDesc = descAt(program, chainEntry.desc.fields[0]!.descIdx);
  assert.equal(nextDesc.kind, "nullable");
  const boxDesc = descAt(program, nextDesc.innerIdx);
  assert.equal(boxDesc.kind, "heap_box");
  assert.equal(boxDesc.innerIdx, chainEntry.idx, "heap? Chain 须回指 Chain 自身 typeIdx");

  // 2) T?.take() 走 method_recv Reserve+Write
  const entries = program.guardAuditReport.entries.filter((e) => e.fnName === "edge_cases");
  assert.ok(
    entries.some((e) => e.kind === "method_recv" && e.pathText === "h.opt" && e.capabilities.includes("KB_Reserve") && e.capabilities.includes("KB_Write")),
    "h.opt.take() 须报告 method_recv + KB_Reserve + KB_Write",
  );
  // 3) 标量 for 不产生 for_unique_iter，Copy(i64) 不产生 match_pat_borrow
  assert.equal(entries.some((e) => e.kind === "for_unique_iter"), false, "Vec<i64> 遍历不得误报 for_unique_iter");
  assert.equal(entries.some((e) => e.kind === "match_pat_borrow"), false, "Boxed.Copy(k) 不得误报 match_pat_borrow");
  // 4) *gn = 20 与 *gn += 5 均报告 write_checkpoint
  const writes = entries.filter((e) => e.kind === "write_checkpoint");
  assert.equal(writes.length, 2, `*gn = 20 与 *gn += 5 须报告 2 处 write_checkpoint，实得 ${writes.length}`);
});

// ============================================================================
// 第五部分：返工补充格（F1 Trait 默认方法逐 impl 展开；F2 容器/泛型 drop 钩子传递安全点）
// ============================================================================

test("F1（Q1 选 A）：Trait 默认方法体按 impl 逐份展开（计划、Self/泛型实参替换、守卫与 KA 槽、闭包按 impl 隔离、无占位泄漏、覆写跳过与 viaDefault 双向 selfMode）", () => {
  const { core, program } = lowerOne(`
struct N { x: i64 }
impl N {
  fn rd(self) -> i64 { return self.x }
  fn wr(mut self) -> i64 {
    self.x += 1
    return self.x
  }
}
fn bump_n(mut n: N) -> i64 {
  n.x += 2
  return n.x
}
trait Bump {
  fn get(self) -> i64
  fn bump_via(self, g: gc N) -> i64 {
    val local: gc N = new gc N { x: 0 }
    g.x = 5
    val cb = fn[copy g]() -> i64 { return g.x }
    return self.get() + local.x + cb()
  }
  fn look(self) -> i64 {
    return self.get()
  }
  fn touch_mut(mut self) -> i64 {
    return self.get()
  }
  fn ka_ops(self, g: gc N) -> i64 {
    val a: i64 = g.wr()
    val b: i64 = bump_n(mut *g)
    val c: i64 = g.rd()
    return a + b + c + self.get()
  }
  fn cap_self(self, own a: Self) -> i64 {
    val cb = fn[own a]() -> i64 { return a.get() }
    return cb()
  }
}
trait Holder<U> {
  fn hold(self, own u: U) -> i64 {
    val local_u: U = own u
    val _d: i64 = self.tag()
    return _d
  }
  fn tag(self) -> i64
}
struct PlainS { v: i64 }
impl Bump for PlainS {
  fn get(self) -> i64 { return self.v }
}
impl Holder<gc N> for PlainS {
  fn tag(self) -> i64 { return self.v }
}
struct GcS { h: gc N, v: i64 }
impl Bump for GcS {
  fn get(self) -> i64 { return self.h.x + self.v }
}
struct OverrideS { v: i64 }
impl Bump for OverrideS {
  fn get(self) -> i64 { return self.v }
  fn bump_via(self, g: gc N) -> i64 { return self.v + g.x }
}
fn use_all() -> i64 {
  val g: gc N = new gc N { x: 1 }
  val g2: gc N = new gc N { x: 2 }
  val gp: gc PlainS = new gc PlainS { v: 9 }
  val s1: PlainS = PlainS { v: 2 }
  val s2: GcS = GcS { h: g, v: 3 }
  val s3: OverrideS = OverrideS { v: 4 }
  return s1.bump_via(g) + s2.bump_via(g) + s3.bump_via(g) + gp.look() + gp.touch_mut() + s1.ka_ops(g) + s2.ka_ops(g) + s1.hold(own g2)
}
`, "trait_default.jn");

  const traits = core.items.filter((it): it is Extract<typeof core.items[number], { kind: "TraitDecl" }> => it.kind === "TraitDecl");
  const traitBump = traits.find((t) => t.name === "Bump")!;
  const traitHolder = traits.find((t) => t.name === "Holder")!;
  const defaultFn = traitBump.members.find((m): m is FnDecl => m.kind === "FnDecl" && m.name === "bump_via" && m.body !== null)!;
  const kaOpsFn = traitBump.members.find((m): m is FnDecl => m.kind === "FnDecl" && m.name === "ka_ops" && m.body !== null)!;
  const capSelfFn = traitBump.members.find((m): m is FnDecl => m.kind === "FnDecl" && m.name === "cap_self" && m.body !== null)!;
  const holdDefaultFn = traitHolder.members.find((m): m is FnDecl => m.kind === "FnDecl" && m.name === "hold" && m.body !== null)!;

  const impls = core.items.filter((it): it is Extract<typeof core.items[number], { kind: "ImplDecl" }> => it.kind === "ImplDecl");
  const implPlain = impls.find((d) => d.target.path[0] === "Bump" && d.forType?.kind === "TypeName" && d.forType.path[0] === "PlainS")!;
  const implPlainHolder = impls.find((d) => d.target.path[0] === "Holder" && d.forType?.kind === "TypeName" && d.forType.path[0] === "PlainS")!;
  const implGc = impls.find((d) => d.forType?.kind === "TypeName" && d.forType.path[0] === "GcS")!;
  const implOverride = impls.find((d) => d.forType?.kind === "TypeName" && d.forType.path[0] === "OverrideS")!;

  // 1) 未覆写的 PlainS 与 GcS 均在 defaultMethodPlans 中拥有独立计划；覆写的 OverrideS 不展开默认方法
  const plainPlan = program.defaultMethodPlans.get(implPlain)?.get(defaultFn);
  const gcPlan = program.defaultMethodPlans.get(implGc)?.get(defaultFn);
  assert.ok(plainPlan !== undefined, "PlainS 须生成默认方法 bump_via 的 FnShadowPlan");
  assert.ok(gcPlan !== undefined, "GcS 须生成默认方法 bump_via 的 FnShadowPlan");
  assert.equal(program.defaultMethodPlans.get(implOverride)?.get(defaultFn), undefined, "已覆写 bump_via 的 OverrideS 不得展开默认方法");

  assert.equal(plainPlan.fnName, "PlainS.bump_via");
  assert.equal(gcPlan.fnName, "GcS.bump_via");

  // 2) Self 替换为各自 impl 的具体类型：PlainS 的 self 不入复合根，GcS 的 self 入 stack_param 复合根
  assert.equal(plainPlan.compositeRoots.some((r) => r.name === "self"), false, "PlainS 不含 gc，self 不得入复合根");
  const gcSelfRoot = gcPlan.compositeRoots.find((r) => r.name === "self" && r.hostKind === "stack_param");
  assert.ok(gcSelfRoot !== undefined, "GcS 含 gc 字段，默认方法展开后 self 须登记为 stack_param 复合根");
  const gcSelfDesc = descAt(program, gcSelfRoot.typeIdx);
  assert.equal(gcSelfDesc.kind, "struct");
  assert.equal(gcSelfDesc.typeKey, "GcS");

  // 2b) 泛型 trait 默认方法 U → gc N 替换：PlainS.hold 中 u 与 local_u 均入直接槽
  const holdPlan = program.defaultMethodPlans.get(implPlainHolder)?.get(holdDefaultFn);
  assert.ok(holdPlan !== undefined, "impl Holder<gc N> for PlainS 须展开 hold 默认方法");
  assert.equal(holdPlan.fnName, "PlainS.hold");
  assert.ok(holdPlan.directSlots.some((s) => s.name === "u" && s.kind === "direct_param"), "Holder<gc N>.hold 的 u: U 替换后须入 direct_param");
  assert.ok(holdPlan.directSlots.some((s) => s.name === "local_u" && s.kind === "direct_local"), "Holder<gc N>.hold 的 local_u: U 替换后须入 direct_local");

  // 两份计划均有 direct_param g 与 direct_local local 与 stack_closure_env
  for (const [label, p] of [["PlainS", plainPlan], ["GcS", gcPlan]] as const) {
    assert.ok(p.directSlots.some((s) => s.name === "g" && s.kind === "direct_param" && s.isBorrowedParam), `${label}.bump_via 缺 g direct_param`);
    assert.ok(p.directSlots.some((s) => s.name === "local" && s.kind === "direct_local"), `${label}.bump_via 缺 local direct_local`);
    const clEnv = p.compositeRoots.find((r) => r.hostKind === "stack_closure_env");
    assert.ok(clEnv !== undefined, `${label}.bump_via 内栈闭包须登记 stack_closure_env`);
    assert.equal(descAt(program, clEnv.typeIdx).kind, "closure_env");
  }

  // 3) 默认方法体内闭包按 impl 隔离（含 Self 决定闭包环境是否含 gc 的用例，锁住 B5）+ 严禁向 fnPlans/closureEnvTypeIdx 写首个 impl 占位条目（FC-7 失败关闭）
  const plainClPlans = program.defaultMethodClosurePlans.get(implPlain);
  const gcClPlans = program.defaultMethodClosurePlans.get(implGc);
  assert.ok(plainClPlans !== undefined && plainClPlans.size === 2, "PlainS 默认方法内 2 处闭包（bump_via + cap_self）均须有计划");
  assert.ok(gcClPlans !== undefined && gcClPlans.size === 2, "GcS 默认方法内 2 处闭包（bump_via + cap_self）均须有计划");
  const plainClEnv = program.defaultMethodClosureEnvTypeIdx.get(implPlain);
  const gcClEnv = program.defaultMethodClosureEnvTypeIdx.get(implGc);
  assert.ok(plainClEnv !== undefined && gcClEnv !== undefined);

  // 找出 cap_self 体内的 ClosureExpr（fn[own a] 捕获 a: Self）
  const capClosure = [...plainClPlans.keys()].find((cl) => cl.captures.some((c) => c.name === "a"));
  assert.ok(capClosure !== undefined, "应能定位 cap_self 内的 fn[own a] 闭包");
  const plainCapEnvIdx = plainClEnv.get(capClosure);
  const gcCapEnvIdx = gcClEnv.get(capClosure);
  assert.equal(plainCapEnvIdx, 0, "PlainS 不含 gc，cap_self 闭包的 defaultMethodClosureEnvTypeIdx 须为 0");
  assert.ok(gcCapEnvIdx !== undefined && gcCapEnvIdx > 0, "GcS 含 gc，cap_self 闭包的 defaultMethodClosureEnvTypeIdx 须非 0（防止沿用 PlainS 缓存）");
  const gcCapDesc = descAt(program, gcCapEnvIdx);
  assert.equal(gcCapDesc.kind, "closure_env");
  assert.equal(gcCapDesc.slots.length, 1);
  assert.equal(gcCapDesc.slots[0]!.name, "a");
  const gcCapSlotDesc = descAt(program, gcCapDesc.slots[0]!.descIdx);
  assert.equal(gcCapSlotDesc.kind, "struct");
  assert.equal(gcCapSlotDesc.typeKey, "GcS");

  const plainCapPlan = program.defaultMethodPlans.get(implPlain)?.get(capSelfFn);
  const gcCapPlan = program.defaultMethodPlans.get(implGc)?.get(capSelfFn);
  assert.ok(plainCapPlan !== undefined && gcCapPlan !== undefined);
  assert.equal(plainCapPlan.compositeRoots.some((r) => r.hostKind === "stack_closure_env"), false, "PlainS.cap_self 闭包不含 gc，不得登记 stack_closure_env");
  assert.ok(gcCapPlan.compositeRoots.some((r) => r.hostKind === "stack_closure_env" && r.typeIdx === gcCapEnvIdx), "GcS.cap_self 闭包须登记指向 GcS closure_env 的 stack_closure_env");

  // 默认方法内闭包不得写入顶层 fnPlans 或 closureEnvTypeIdx（FC-7 失败关闭：防止多 impl 误查到首个 impl 的占位）
  for (const cl of plainClPlans.keys()) {
    assert.equal(program.fnPlans.has(cl), false, "默认方法内闭包不得写入顶层 fnPlans 占位条目");
    assert.equal(program.closureEnvTypeIdx.has(cl), false, "默认方法内闭包不得写入顶层 closureEnvTypeIdx 占位条目");
  }

  // 4) 守卫点位、审计报告与默认方法计划内 temp_ka_guard 槽对应关系（锁住 B9）
  const plainGuards = program.guardSites.byDefaultMethod.get(implPlain)?.get(defaultFn) ?? [];
  const gcGuards = program.guardSites.byDefaultMethod.get(implGc)?.get(defaultFn) ?? [];
  assert.equal(plainGuards.length, 1, "PlainS.bump_via 须有 1 处 write_checkpoint");
  assert.equal(gcGuards.length, 1, "GcS.bump_via 须有 1 处 write_checkpoint");
  assert.equal(plainGuards[0]!.ownerImpl, implPlain);
  assert.equal(gcGuards[0]!.ownerImpl, implGc);
  assert.deepEqual(plainGuards[0]!.capabilities, ["KB_WriteCheck"]);
  assert.deepEqual(gcGuards[0]!.capabilities, ["KB_WriteCheck"]);

  const repPlain = program.guardAuditReport.entries.filter((e) => e.fnName === "PlainS.bump_via");
  const repGc = program.guardAuditReport.entries.filter((e) => e.fnName === "GcS.bump_via");
  assert.equal(repPlain.length, 1);
  assert.equal(repGc.length, 1);
  assert.equal(repPlain[0]!.kind, "write_checkpoint");
  assert.equal(repGc[0]!.kind, "write_checkpoint");

  for (const [label, implDecl] of [["PlainS", implPlain], ["GcS", implGc]] as const) {
    const kaPlan = program.defaultMethodPlans.get(implDecl)?.get(kaOpsFn);
    assert.ok(kaPlan !== undefined, `${label}.ka_ops 须生成默认方法计划`);
    const kaGuards = program.guardSites.byDefaultMethod.get(implDecl)?.get(kaOpsFn) ?? [];
    assert.equal(kaGuards.length, 3, `${label}.ka_ops 须有 3 处 KA 守卫（g.wr / bump_n(mut *g) / g.rd）`);
    assert.deepEqual(kaGuards.map((g) => g.kind), ["method_recv", "call_arg_mut", "method_recv"]);
    assert.deepEqual(kaGuards[0]!.capabilities, ["KA", "KB_Reserve", "KB_Write"]);
    assert.deepEqual(kaGuards[1]!.capabilities, ["KA", "KB_Reserve", "KB_Write"]);
    assert.deepEqual(kaGuards[2]!.capabilities, ["KA", "KB_Read"]);
    const kaSlots = kaPlan.directSlots.filter((s) => s.kind === "temp_ka_guard");
    assert.equal(kaSlots.length, 3, `${label}.ka_ops 计划须分配精确 3 个 temp_ka_guard 槽（不得为 0 或跨 impl 重复）`);
    assert.deepEqual(
      kaSlots.map((s) => s.astNode),
      kaGuards.map((g) => g.astNode),
      `${label}.ka_ops 的 temp_ka_guard 槽须与 byDefaultMethod 守卫点位逐一对应`,
    );
  }

  // 5) 调用侧 viaDefault selfMode（锁住 B7）：只读默认方法 gp.look() 得 KA+KB_Read，mut self 默认方法 gp.touch_mut() 得 KA+KB_Reserve+KB_Write
  const useAllRecv = program.guardAuditReport.entries.filter(
    (e) => e.fnName === "use_all" && e.kind === "method_recv" && e.pathText === "gp",
  );
  assert.equal(useAllRecv.length, 2, "gp.look() 与 gp.touch_mut() 须命中 2 处 method_recv");
  assert.deepEqual(useAllRecv[0]!.capabilities, ["KA", "KB_Read"], "gp.look() 调用只读默认方法须得 KA+KB_Read");
  assert.deepEqual(useAllRecv[1]!.capabilities, ["KA", "KB_Reserve", "KB_Write"], "gp.touch_mut() 调用 mut self 默认方法须得 KA+KB_Reserve+KB_Write");
});

test("F2：矩阵 ⑳ 补齐 Vec<Res>、SlotBuf<Res>、handle(own) Res、泛型 W<Res>、嵌套 W<W<Res>> 作用域退出与覆写的 user_drop_hook 安全点", () => {
  const { core, program } = lowerOne(`
struct Res { id: i64 }
impl Res {
  fn drop(own self) -> void {
    val _x: i64 = self.id
  }
}
struct W<T> { x: T }
enum OptWrap<T> { Full(T), Empty }

fn vec_res_exit() -> i64 {
  var xs: Vec<Res> = Vec.new()
  val r: Res = Res { id: 1 }
  xs.push(own r)
  return xs.len()
}
fn vec_res_overwrite() -> i64 {
  var xs: Vec<Res> = Vec.new()
  xs = Vec.new()
  return xs.len()
}
fn generic_wrap_exit() -> i64 {
  val w: W<Res> = W<Res> { x: Res { id: 2 } }
  return w.x.id
}
fn nested_generic_wrap_exit() -> i64 {
  val ww: W<W<Res>> = W<W<Res>> { x: W<Res> { x: Res { id: 3 } } }
  return ww.x.x.id
}
fn generic_enum_exit() -> i64 {
  val e: OptWrap<Res> = OptWrap.Full(Res { id: 4 })
  return match e {
    OptWrap.Full(r) -> r.id
    OptWrap.Empty -> 0
  }
}
fn slotbuf_res_exit() -> i64 {
  var sb: SlotBuf<Res> = SlotBuf.new(2)
  val r: Res = Res { id: 5 }
  val _p: SlotPut<Res> = sb.put(own r)
  return sb.len()
}
fn handle_own_res_exit() -> i64 {
  val hh: handle(own) Res = new handle Res { id: 6 }
  return 1
}
`, "drop_transitive.jn");

  const assertHasUserDrop = (fnName: string, minCount: number, detailSubstr?: string): void => {
    const plan = planOf(program, core, fnName);
    const drops = plan.safepoints.filter((s) => s.reason === "user_drop_hook");
    assert.ok(drops.length >= minCount, `${fnName} 期望至少 ${minCount} 处 user_drop_hook 安全点，实得 ${drops.length}`);
    if (detailSubstr !== undefined) {
      assert.ok(drops.some((s) => s.detail.includes(detailSubstr)), `${fnName} 缺含 "${detailSubstr}" 的 user_drop_hook 安全点`);
    }
  };

  assertHasUserDrop("vec_res_exit", 1, "scope_exit drop xs");
  assertHasUserDrop("vec_res_overwrite", 2, "overwrite drop xs");
  assertHasUserDrop("generic_wrap_exit", 1, "scope_exit drop w");
  assertHasUserDrop("nested_generic_wrap_exit", 1, "scope_exit drop ww");
  assertHasUserDrop("generic_enum_exit", 1, "scope_exit drop e");
  assertHasUserDrop("slotbuf_res_exit", 1, "scope_exit drop sb");
  assertHasUserDrop("handle_own_res_exit", 1, "scope_exit drop hh");
});

test("S2.6-3 U3 site 口径与 gc_typeinfo 修正锁（栈复合视图退回 0 + SlotPut 仅 Full 携 T）", () => {
  // 1) U3：guardAuditReport.entries[].site 必须为 <file>:<line>:<col> 且与表达式 span 精确对齐
  const { program } = lowerOne(`
struct Node { v: i64 }
impl Node { fn get(self) -> i64 { return self.v } }
struct Boxed { n: gc Node }
fn f() -> i64 {
  val b: Boxed = Boxed { n: new gc Node { v: 1 } }
  b.n.v = 2
  return b.n.get()
}
`, "u3_site.jn");
  assert.ok(program.guardAuditReport.entries.length >= 2, "应记录写检查点与方法接收者守卫");
  for (const e of program.guardAuditReport.entries) {
    assert.match(e.site, /^u3_site\.jn:\d+:\d+$/, `U3：site 格式须对齐 gen.ts 的 file:line:col，得到 ${e.site}`);
  }

  // 2) 栈结构体含非拥有视图字段（dyn Trait）且无强 gc 时，registerTypeDesc 须退回 0 而不报错；但堆宿主内仍失败关闭
  const { program: viewProg } = lowerOne(`
trait Show { fn show(self) -> i64 }
struct Leaf { v: i64 }
struct StackWithView { d: dyn Show, k: i64 }
fn g(s: StackWithView) -> i64 { return s.k }
`, "stack_view.jn");
  assert.equal(viewProg.typeTable.length, 1, "栈上仅含非拥有视图字段的结构体不得产生冗余类型表项");

  // 3) SlotPut<gc Node>：仅 Full(T) 变体携带元素描述符，Placed(isize) 不得被误标为携带 gc
  const { program: spProg } = lowerOne(`
struct Node { v: i64 }
fn h() -> i64 {
  var sb: SlotBuf<gc Node> = SlotBuf.new(2)
  val p: SlotPut<gc Node> = sb.put(own new gc Node { v: 7 })
  return match p {
    SlotPut.Placed(i) -> i
    SlotPut.Full(n) -> n.v
  }
}
`, "slot_put_desc.jn");
  const spDesc = spProg.typeTable.find((e) => e.desc.kind === "enum" && e.desc.typeKey === "SlotPut")?.desc;
  assert.ok(spDesc !== undefined && spDesc.kind === "enum", "应合成 SlotPut 枚举描述符");
  const vNames = spDesc.variants.map((v) => v.name);
  assert.deepEqual(vNames, ["Full"], "SlotPut 仅 Full 变体携带强 gc，Placed(isize) 不得列入");
});

test("S2.6-3 返工锁 A（降级层）：ownConsumedArgExprs 与 own_move nullifyPoints 覆盖未显式写 own 的 own 形参右值，不误伤只读借用", () => {
  const { core, program } = lowerOne(`
struct Node { v: i64 }
struct W { n: gc Node }
fn take_gc(own n: gc Node) -> i64 { return n.v }
fn id<T>(own x: T) -> T { return own x }
fn take_w(own w: W) -> i64 { return w.n.v }
fn rd<T>(x: T) -> i64 { return 1 }

fn call_w1() -> i64 { return take_gc(new gc Node { v: 4 }) }
fn call_w2() -> i64 {
  val r: gc Node = id(new gc Node { v: 4 })
  return r.v
}
fn call_w5() -> i64 { return take_w(W { n: new gc Node { v: 4 } }) }
fn call_push() -> i64 {
  var xs: Vec<gc Node> = Vec.new()
  xs.push(new gc Node { v: 4 })
  return xs.len()
}
fn call_w4_borrow() -> i64 { return rd(new gc Node { v: 4 }) }
`, "own_consumed_args.jn");

  for (const fnName of ["call_w1", "call_w2", "call_w5", "call_push"]) {
    const plan = planOf(program, core, fnName);
    assert.equal(plan.ownConsumedArgExprs.size, 1, `${fnName} 须在 ownConsumedArgExprs 登记 1 处无名右值消耗点`);
    assert.ok(
      plan.nullifyPoints.some((p) => p.reason === "own_move"),
      `${fnName} 须为无名 own 右值临时登记 own_move 死槽清零点`,
    );
  }
  const borrowPlan = planOf(program, core, "call_w4_borrow");
  assert.equal(borrowPlan.ownConsumedArgExprs.size, 0, "只读借用实参（w4）不得被误标为 ownConsumedArgExprs");
});

test("S2.6-3 返工锁 A2（Q1 选 A）：关联函数与同名异源调用完全消费检查器 inst.callParamModes，零裸名误判", () => {
  const { core, program } = lowerOne(`
struct Node { v: i64 }
struct SinkOwn { n: i64 }
impl SinkOwn {
  fn make(own x: gc Node) -> i64 { return x.v }
}
struct SinkBorrow { n: i64 }
impl SinkBorrow {
  fn make_b(x: gc Node) -> i64 { return x.v }
}
fn make(x: gc Node) -> i64 { return x.v }
fn make_b(own x: gc Node) -> i64 { return x.v }

fn test_r06() -> i64 { return SinkOwn.make(new gc Node { v: 3 }) }
fn test_r07() -> i64 { return SinkOwn.make(new gc Node { v: 3 }) + make(new gc Node { v: 1 }) }
fn test_r08() -> i64 { return SinkBorrow.make_b(new gc Node { v: 3 }) + make_b(new gc Node { v: 1 }) }
`, "assoc_samename_param_modes.jn");

  const collectCalls = (fn: FnDecl): Extract<Expr, { kind: "CallExpr" }>[] => {
    const out: Extract<Expr, { kind: "CallExpr" }>[] = [];
    const walk = (n: unknown): void => {
      if (n === null || n === undefined || typeof n !== "object") return;
      if (Array.isArray(n)) {
        for (const it of n) walk(it);
        return;
      }
      const o = n as Record<string, unknown>;
      if (o["kind"] === "CallExpr") out.push(o as unknown as Extract<Expr, { kind: "CallExpr" }>);
      for (const [k, v] of Object.entries(o)) {
        if (k === "span" || k === "ty" || k === "coerce" || k === "inst") continue;
        walk(v);
      }
    };
    walk(fn.body);
    return out;
  };

  // r06：关联函数 own 形参
  const r06Plan = planOf(program, core, "test_r06");
  const r06Calls = collectCalls(findFn(core, "test_r06"));
  assert.equal(r06Calls.length, 1);
  assert.deepEqual(r06Calls[0]!.inst?.callParamModes, ["own"], "关联函数 SinkOwn.make 须由检查器写入 callParamModes=['own']");
  assert.equal(r06Plan.ownConsumedArgExprs.size, 1);
  assert.equal(r06Plan.ownConsumedArgExprs.has(r06Calls[0]!.args[0]!.value), true);

  // r07：关联函数 own + 同名自由函数借用
  const r07Plan = planOf(program, core, "test_r07");
  const r07Calls = collectCalls(findFn(core, "test_r07"));
  assert.equal(r07Calls.length, 2);
  assert.deepEqual(r07Calls[0]!.inst?.callParamModes, ["own"]);
  assert.deepEqual(r07Calls[1]!.inst?.callParamModes, [null]);
  assert.equal(r07Plan.ownConsumedArgExprs.size, 1);
  assert.equal(r07Plan.ownConsumedArgExprs.has(r07Calls[0]!.args[0]!.value), true);
  assert.equal(r07Plan.ownConsumedArgExprs.has(r07Calls[1]!.args[0]!.value), false);

  // r08：关联函数借用 + 同名自由函数 own（绝不因同名自由函数误判关联函数为 own）
  const r08Plan = planOf(program, core, "test_r08");
  const r08Calls = collectCalls(findFn(core, "test_r08"));
  assert.equal(r08Calls.length, 2);
  assert.deepEqual(r08Calls[0]!.inst?.callParamModes, [null]);
  assert.deepEqual(r08Calls[1]!.inst?.callParamModes, ["own"]);
  assert.equal(r08Plan.ownConsumedArgExprs.size, 1);
  assert.equal(r08Plan.ownConsumedArgExprs.has(r08Calls[0]!.args[0]!.value), false, "关联借用函数 SinkBorrow.make_b 不得被同名自由 own 函数误判");
  assert.equal(r08Plan.ownConsumedArgExprs.has(r08Calls[1]!.args[0]!.value), true);
});

test("C99-2b D402 降级层锁：match / if is / guard is / while is 消费型 own 模式生成 own_move 死槽清零点，非 own 模式不误生成", () => {
  const src = `
struct Node { pub v: i64 }
fn mk(v: i64) -> gc Node { return new gc Node { v: v } }
fn sink(own g: gc Node) -> i64 { return g.v }

fn pat_match_own() -> i64 {
  val o: gc? Node = mk(1)
  return match o {
    some(own x) -> sink(own x)
    null -> 0
  }
}

fn pat_if_own() -> i64 {
  val o: gc? Node = mk(2)
  var r: i64 = 0
  if o is some(own x) {
    r = sink(own x)
  }
  return r
}

fn pat_guard_own() -> i64 {
  val o: gc? Node = mk(3)
  guard o is some(own x) else { return 0 }
  return sink(own x)
}

fn pat_while_own() -> i64 {
  var o: gc? Node = mk(4)
  var r: i64 = 0
  while o is some(own x) {
    r = r + sink(own x)
    o = null
  }
  return r
}

fn pat_if_shared_no_host_move() -> i64 {
  val o: gc? Node = mk(5)
  var r: i64 = 0
  if o is some(x) {
    r = sink(own x)
  }
  return r
}
`;
  const { cores, program } = lowerChecked([{ name: "pat_own_move.jn", text: src }]);
  const core = cores[0]!;
  for (const fnName of ["pat_match_own", "pat_if_own", "pat_guard_own", "pat_while_own"]) {
    const plan = planOf(program, core, fnName);
    const hostOwnMoves = plan.nullifyPoints.filter((pt) => pt.reason === "own_move" && pt.name === "o");
    assert.equal(hostOwnMoves.length, 1, `${fnName} 须为宿主 o 生成 1 条 own_move 死槽清零点`);
    assert.equal(hostOwnMoves[0]!.target.kind, "direct", `${fnName} 宿主 o 应命中 direct 槽位`);
  }
  const sharedPlan = planOf(program, core, "pat_if_shared_no_host_move");
  const sharedHostMoves = sharedPlan.nullifyPoints.filter((pt) => pt.reason === "own_move" && pt.name === "o");
  assert.equal(sharedHostMoves.length, 0, "非 own 的 some(x) 模式不得为宿主 o 生成 own_move 清零点");
});

test("C99-2b D403 降级层锁：跨越后续安全点的无名强 gc 临时宿主（二元操作数字段/方法链/条件）登记 tempRootByExpr，无后续安全点不误增槽", () => {
  const src = `
struct Node { pub id: i64, pub label: String }
fn mk(v: i64) -> gc Node { return new gc Node { id: v, label: String.from_str("x") } }
fn peek(g: gc Node) -> i64 { return g.id }

fn f_binop_field() -> i64 {
  val a: i64 = mk(3).id + mk(4).id
  return a
}

fn f_binop_call() -> i64 {
  val a: i64 = mk(3).id + peek(mk(4))
  return a
}

fn f_chain_binop() -> i64 {
  val a: i64 = mk(3).label.len() + mk(4).id
  return a
}

fn f_if_cond() -> i64 {
  var a: i64 = 0
  if mk(3).id > 0 {
    a = peek(mk(4))
  }
  return a
}

fn f_no_later_sp() -> i64 {
  val a: i64 = mk(3).id
  return a
}
`;
  const { cores, program } = lowerChecked([{ name: "d403_temp_host.jn", text: src }]);
  const core = cores[0]!;
  const collectCalls = (fn: FnDecl): Extract<Expr, { kind: "CallExpr" }>[] => {
    const out: Extract<Expr, { kind: "CallExpr" }>[] = [];
    const walk = (n: unknown): void => {
      if (n === null || n === undefined || typeof n !== "object") return;
      if (Array.isArray(n)) {
        for (const it of n) walk(it);
        return;
      }
      const o = n as Record<string, unknown>;
      if (o["kind"] === "CallExpr") out.push(o as unknown as Extract<Expr, { kind: "CallExpr" }>);
      for (const [k, v] of Object.entries(o)) {
        if (k === "span" || k === "ty" || k === "coerce" || k === "inst") continue;
        walk(v);
      }
    };
    walk(fn.body);
    return out;
  };

  // f_binop_field：左操作数 mk(3) 须登记 tempRootByExpr，右操作数 mk(4) 无后续安全点不误增槽
  const pBinField = planOf(program, core, "f_binop_field");
  const cBinField = collectCalls(findFn(core, "f_binop_field"));
  assert.equal(cBinField.length, 2);
  assert.equal(pBinField.tempRootByExpr.has(cBinField[0]!), true, "f_binop_field 左侧 mk(3) 须登记 tempRootByExpr");
  assert.equal(pBinField.tempRootByExpr.has(cBinField[1]!), false, "f_binop_field 右侧 mk(4) 无后续安全点不应多增槽");

  // f_binop_call：左侧 mk(3) 与右侧 peek 实参 mk(4) 均须登记 tempRootByExpr
  const pBinCall = planOf(program, core, "f_binop_call");
  const cBinCall = collectCalls(findFn(core, "f_binop_call")).filter(
    (c) => c.callee.kind === "IdentExpr" && c.callee.name === "mk",
  );
  assert.equal(cBinCall.length, 2);
  assert.equal(pBinCall.tempRootByExpr.has(cBinCall[0]!), true, "f_binop_call 左侧 mk(3) 须登记 tempRootByExpr");
  assert.equal(pBinCall.tempRootByExpr.has(cBinCall[1]!), true, "f_binop_call 右侧 mk(4) 须登记 tempRootByExpr");

  // f_chain_binop：mk(3).label.len() 中的 mk(3) 跨右侧 mk(4) 安全点，须登记 tempRootByExpr
  const pChain = planOf(program, core, "f_chain_binop");
  const cChain = collectCalls(findFn(core, "f_chain_binop")).filter(
    (c) => c.callee.kind === "IdentExpr" && c.callee.name === "mk",
  );
  assert.equal(cChain.length, 2);
  assert.equal(pChain.tempRootByExpr.has(cChain[0]!), true, "f_chain_binop 链内 mk(3) 须登记 tempRootByExpr");
  assert.equal(pChain.tempRootByExpr.has(cChain[1]!), false, "f_chain_binop 右侧 mk(4) 无后续安全点不应多增槽");

  // f_if_cond：条件中的 mk(3) 活跨 then 块安全点，须登记 tempRootByExpr
  const pIf = planOf(program, core, "f_if_cond");
  const cIf = collectCalls(findFn(core, "f_if_cond")).filter(
    (c) => c.callee.kind === "IdentExpr" && c.callee.name === "mk",
  );
  assert.equal(cIf.length, 2);
  assert.equal(pIf.tempRootByExpr.has(cIf[0]!), true, "f_if_cond 条件内 mk(3) 须登记 tempRootByExpr");
  assert.equal(pIf.tempRootByExpr.has(cIf[1]!), true, "f_if_cond then 块 peek(mk(4)) 须登记 tempRootByExpr");

  // f_no_later_sp：无后续安全点时零临时根
  const pNoSp = planOf(program, core, "f_no_later_sp");
  assert.equal(pNoSp.tempRootByExpr.size, 0, "无后续安全点的单字段读 mk(3).id 不应产生多余临时根");
});

test("D406 降级层锁：用户 ==/!=/[]/[]=/op= 与跨模块嵌套 Eq 登记安全点及 tempRootByExpr，无字段枚举 == 与 gc 指针判等不增冗余槽", () => {
  const src = `
struct Node { pub id: i64 }
fn mk(v: i64) -> gc Node { return new gc Node { id: v } }
struct Bag { pub n: i64 }
impl Bag {
  @operator("[]")
  pub fn at(self, i: isize) -> i64 { return self.n + i }
  @operator("[]=")
  fn put(mut self, i: isize, v: i64) -> void { self.n = v + i }
}
struct Key { pub k: i64 }
impl Key {
  @operator("==")
  pub fn same(self, o: Key) -> bool { return self.k == o.k }
}
struct Vec2 { pub x: i64 }
impl Vec2 {
  @operator("+")
  pub fn plus(self, o: Vec2) -> Vec2 { return Vec2 { x: self.x + o.x } }
}
enum Color { Red, Blue }
struct PlainPair { pub a: i64, pub b: bool }

fn f_q1_index(b: Bag) -> i64 {
  return mk(1).id + b[1] + 1
}
fn f_q2_eq(k1: Key, k2: Key) -> i64 {
  if mk(2).id >= 0 && k1 == k2 { return 1 }
  return 0
}
fn f_q2_ne(k1: Key, k2: Key) -> i64 {
  if mk(3).id >= 0 && k1 != k2 { return 1 }
  return 0
}
fn f_opt_eq(k1: Key?, k2: Key) -> i64 {
  if mk(4).id >= 0 && k1 == k2 { return 1 }
  return 0
}
fn f_index_assign(mut b: Bag) -> void {
  b[mk(5).id.as<isize>()] = 9
}
fn f_compound_assign(mut v: Vec2) -> void {
  v += Vec2 { x: mk(6).id }
}
fn f_unit_enum_eq(c1: Color, c2: Color) -> i64 {
  if mk(7).id >= 0 && c1 == c2 { return 1 }
  return 0
}
fn f_plain_struct_eq(p1: PlainPair, p2: PlainPair) -> i64 {
  if mk(8).id >= 0 && p1 == p2 { return 1 }
  return 0
}
fn f_gc_ptr_eq(a: gc Node, b: gc Node) -> i64 {
  if mk(9).id >= 0 && a == b { return 1 }
  return 0
}
`;
  const { cores, program } = lowerChecked([{ name: "d406_user_op_sp.jn", text: src }]);
  const core = cores[0]!;
  const mkCallsOf = (fnName: string): Extract<Expr, { kind: "CallExpr" }>[] => {
    const fn = findFn(core, fnName);
    const out: Extract<Expr, { kind: "CallExpr" }>[] = [];
    const walk = (n: unknown): void => {
      if (n === null || n === undefined || typeof n !== "object") return;
      if (Array.isArray(n)) { for (const it of n) walk(it); return; }
      const o = n as Record<string, unknown>;
      if (o["kind"] === "CallExpr" && (o["callee"] as { kind?: string; name?: string } | undefined)?.name === "mk") {
        out.push(o as unknown as Extract<Expr, { kind: "CallExpr" }>);
      }
      for (const [k, v] of Object.entries(o)) {
        if (k === "span" || k === "ty" || k === "coerce" || k === "inst") continue;
        walk(v);
      }
    };
    walk(fn.body);
    return out;
  };

  for (const fnName of ["f_q1_index", "f_q2_eq", "f_q2_ne", "f_opt_eq", "f_index_assign", "f_compound_assign"]) {
    const plan = planOf(program, core, fnName);
    const calls = mkCallsOf(fnName);
    assert.equal(calls.length, 1, `${fnName} 应含 1 处 mk 调用`);
    assert.equal(plan.tempRootByExpr.has(calls[0]!), true, `${fnName} 中 mk 临时宿主须登记 tempRootByExpr`);
    assert.ok(plan.safepoints.some((s) => s.reason === "user_op"), `${fnName} 须登记 user_op 安全点`);
  }

  // 收窄精度锁：无字段自动合成 Eq 枚举、纯标量结构体与 gc 指针身份判等不增冗余安全点与临时根
  for (const fnName of ["f_unit_enum_eq", "f_plain_struct_eq", "f_gc_ptr_eq"]) {
    const plan = planOf(program, core, fnName);
    assert.equal(plan.tempRootByExpr.size, 0, `${fnName} 不调用户 Eq，不应新增多余临时根`);
    assert.equal(plan.safepoints.some((s) => s.reason === "user_op"), false, `${fnName} 不应误记 user_op 安全点`);
  }

  // 跨模块闭世界锁：另一模块定义带 @operator("==") 的 Key，嵌在本模块 Outer 字段中，Outer == Outer 须登记安全点与临时根
  const tmpDir = mkdtempSync(join(tmpdir(), "jenny-d406-xmod-"));
  try {
    const manifest = `[package]\nname = "pk"\nversion = "0.1.0"\n`;
    const mKeyJni = `\`\`\`jenny_decl
module pk.mkey
pub struct Key { pub k: i64 }
impl Key {
  @operator("==")
  pub fn same(self, o: Key) -> bool
}
\`\`\`
`;
    const mKey = `
module pk.mkey
impl Key {
  @operator("==")
  pub fn same(self, o: Key) -> bool { return self.k == o.k }
}
`;
    const mMain = `
module pk.main
import pk.mkey.{Key}
struct Node { pub id: i64 }
fn mk(v: i64) -> gc Node { return new gc Node { id: v } }
struct Outer { pub key: Key }
fn f_xmod_outer_eq(a: Outer, b: Outer) -> i64 {
  if mk(10).id >= 0 && a == b { return 1 }
  return 0
}
`;
    writeFileSync(join(tmpDir, "Tapestry.toml"), manifest, "utf8");
    writeFileSync(join(tmpDir, "mkey.jni"), mKeyJni, "utf8");
    writeFileSync(join(tmpDir, "mkey.jn"), mKey, "utf8");
    writeFileSync(join(tmpDir, "main.jn"), mMain, "utf8");
    const u: Unit = {
      id: "d406_xmod",
      corpus: "spec_corpus",
      src: tmpDir,
      files: [
        { name: "mkey.jni", text: mKeyJni },
        { name: "mkey.jn", text: mKey },
        { name: "main.jn", text: mMain },
      ],
      knownGap: false,
    };
    const r = checkerVerdict(u);
    assert.equal(r.verdict, "accepted", `跨模块 D406 用例未通过 check：codes=${r.codes.join(",")}`);
    const cores = r.asts.map((a) => coreOf(a));
    installNameTable(cores);
    const xInput = buildLowerGcInput(cores);
    const xProg = lowerModuleGc(xInput);
    const mainCore = cores.find((c) => c.items.some((it) => it.kind === "FnDecl" && it.name === "f_xmod_outer_eq"))!;
    const xPlan = planOf(xProg, mainCore, "f_xmod_outer_eq");
    assert.ok(xPlan.tempRootByExpr.size >= 1, "跨模块嵌套用户 Eq 的 Outer == Outer 须为前置 mk(10) 登记 tempRootByExpr");
    assert.ok(xPlan.safepoints.some((s) => s.reason === "user_op"), "跨模块嵌套用户 Eq 的 Outer == Outer 须登记 user_op 安全点");
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

console.log(`\ngc_lower_tests：${passed} 通过，${failed} 失败`);
if (failed > 0) process.exit(1);
