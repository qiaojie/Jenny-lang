// ============================================================================
// K-2 谓词封闭表单元测试（S1.2 验收物）：
// node tests/predicates/run_tests.ts
//
// 对 [core/00 §11 A12 受限宿主表] 与 [next/01 §4.3 封闭表]、
// [next/02 §5.1 Send/Sync 判定表]、next/04 §6.2、next/05 §5.3 逐行出正反例：
//   - 六个类型良构谓词 IsView / TreeOnly / DomainBound / ArenaStorable /
//     MayContainStrongGc / NeedsDrop 的基例与结构归纳；
//   - Send / Sync 判定表 17 行逐行正反；
//   - §4.3 五个擦除载体行（heap dyn / heap fn / gc dyn / gc fn / 冷 Fiber）
//     在全部谓词上的封闭答案（含 D/P/V/R/F 各策略的类型层结论）；
//   - 泛型形参抽象判定（裸形参默认保守 vs T: TrivialCopy / SharedValue /
//     Send / Sync 约束放行）；
//   - 具名声明实例化（泛型实参代换、自定义 drop、具名错误恒 Send）。
// 依赖谓词的诊断码（E0213 / E0327 / E0335 等）不在本片翻转，随宿主卷落地。
// ============================================================================

import assert from "node:assert/strict";
import { lex } from "../../src/frontend/lexer.ts";
import { parseTokens } from "../../src/frontend/rd_parser.ts";
import type { EnumDecl, ErrorDecl, FnDecl, StructDecl, TypeExpr, TypeName } from "../../src/core/ast.ts";
import { coreOf } from "../../src/core/lower.ts";
import {
  baseIndex,
  boundsExcludeView,
  boxableType,
  nonViewType,
  predicate,
  sharedValueType,
  trivialCopyBlame,
  trivialCopyType,
  uniqueMoveType,
  withTypeParams,
  type PredIndex,
  type PredName,
} from "../../src/sema/predicates.ts";

let passed = 0;
function test(name: string, fn: () => void): void {
  fn();
  passed += 1;
  console.log(`ok ${passed} - ${name}`);
}

// ---------------- 夹具：声明索引 ----------------

const FIXTURE_SRC = `
pub struct Vec3 { x: f64, y: f64, z: f64 }
pub struct Link { name: str }
pub struct Node { next: heap Node }
pub struct Box<T> { v: T }
pub struct WithVec<T> { v: T, buf: Vec<i64> }
pub struct Pair<A, B> { a: A, b: B }
pub struct Holder { n: i64, link: Link }
pub struct GcCell { ptr: gc Vec3 }
pub struct WeakRef { p: gc(weak) Vec3 }
pub struct WithDrop { fd: i64 }
pub struct HashMap<K, V> { slots: SlotBuf<(K, V)> }
pub struct LruNode<K, V> { key: K, val_v: V, prev: handle LruNode<K, V> }
pub struct LruCache<K, V> { nodes: Vec<handle(own) LruNode<K, V>> }
pub enum Opt<T> { some(T), none }
pub enum Shape { Pt(Vec3), Seg(i64, i64) }
pub enum Viewy { Text(str), Num(i64) }
pub error E1 { Timeout(i64), Denied(i32) }
pub error E2 { Inner { parent: AnyError, note: i64 } }
impl WithDrop { fn drop(own self) { } }
impl Node { fn release(self) { } }
`;

function buildFixture(): { ix: PredIndex; parseType: (src: string) => TypeExpr } {
  const res = parseTokens(lex(FIXTURE_SRC, "fixture.jn").tokens, "fixture.jn");
  assert.equal(res.diagnostics.length, 0, res.diagnostics.map((e) => e.message).join(";"));
  const structs = new Map<string, StructDecl>();
  const enums = new Map<string, EnumDecl | ErrorDecl>();
  const methods = new Map<string, FnDecl>();
  for (const d of coreOf(res.file).items) {
    if (d.kind === "StructDecl") structs.set(d.name, d);
    else if (d.kind === "EnumDecl" || d.kind === "ErrorDecl") enums.set(d.name, d);
    else if (d.kind === "ImplDecl") {
      const owner = d.target.path.join(".");
      for (const m of d.members) if (m.kind === "FnDecl") methods.set(`${owner}.${m.name}`, m);
    }
  }
  // 走真实适配器：drop 判定与 desugar 同口径（own self 才是钩子；
  // `fn release(self)` 不是钩子，Node 仍按字段归纳 → needsDrop(heap Node)=yes）
  const ix = baseIndex({ structs, enums, methods });
  const parseType = (src: string): TypeExpr => {
    // `T ! E` 仅在 TypeArg 位合法（S1-5）：包进 `Box<…>` 取实参节点
    const wrapped = src.includes("!") ? `Box<${src}>` : src;
    const r = parseTokens(lex(`fn probe(x: ${wrapped}) -> void { }`, "t.jn").tokens, "t.jn");
    assert.equal(r.diagnostics.length, 0, `${src}: ${r.diagnostics.map((e) => e.message).join(";")}`);
    const f = coreOf(r.file).items.find((d) => d.kind === "FnDecl");
    assert.ok(f !== undefined && f.kind === "FnDecl");
    const ty = f.params[0].type;
    assert.ok(ty !== null);
    if (wrapped === src) return ty;
    if (ty.kind !== "TypeName") assert.fail(`${src} 包装解析结果非 TypeName`);
    const args = ty.segArgs[ty.segArgs.length - 1];
    return args[0] ?? assert.fail(`${src} 无实参`);
  };
  return { ix, parseType };
}

const { ix, parseType } = buildFixture();

/** 便捷断言：谓词 P 对源码类型 `src` 的答案 */
function P(pred: PredName, src: string): ReturnType<typeof predicate> {
  return predicate(ix, pred, parseType(src));
}
function expect(pred: PredName, src: string, want: ReturnType<typeof predicate>): void {
  assert.equal(P(pred, src), want, `${pred}(${src}) = ${P(pred, src)}，期望 ${want}`);
}

const SPAN = { file: "t.jn", startLine: 0, startCol: 0, endLine: 0, endCol: 0 };
/** 带形参约束的索引变体——走真实 `withTypeParams`（TypeParam.bounds: TypeName[]） */
function ixWith(params: Record<string, string[]>): PredIndex {
  const tps = Object.entries(params).map(([name, bounds]) => ({
    kind: "TypeParam" as const, name, span: SPAN,
    bounds: bounds.length === 0 ? null
      : bounds.map((b): TypeName => ({ kind: "TypeName", path: [b], segArgs: [[]], span: SPAN })),
  }));
  return withTypeParams(ix, tps);
}
const P_UNIQUE = (src: string): ReturnType<typeof predicate> => uniqueMoveType(ix, parseType(src));
const P_TRIVIAL = (src: string): ReturnType<typeof predicate> => trivialCopyType(ix, parseType(src));
function expectIn(ix2: PredIndex, pred: PredName, src: string, want: ReturnType<typeof predicate>): void {
  assert.equal(predicate(ix2, pred, parseType(src)), want, `${pred}(${src}) = ${predicate(ix2, pred, parseType(src))}，期望 ${want}`);
}

// ---------------- §4.3 封闭表：五个载体 × 八谓词 ----------------

const CARRIERS: Record<string, Record<PredName, ReturnType<typeof predicate>>> = {
  "heap dyn Drawable": {
    isView: "no", treeOnly: "no", domainBound: "yes", arenaStorable: "no",
    mayContainStrongGc: "yes", needsDrop: "yes", send: "no", sync: "no", ffiSafe: "no",
  },
  "heap fn() -> void": {
    isView: "no", treeOnly: "no", domainBound: "yes", arenaStorable: "no",
    mayContainStrongGc: "yes", needsDrop: "yes", send: "no", sync: "no", ffiSafe: "no",
  },
  "gc dyn Drawable": {
    isView: "no", treeOnly: "no", domainBound: "yes", arenaStorable: "no",
    mayContainStrongGc: "yes", needsDrop: "yes", send: "no", sync: "no", ffiSafe: "no",
  },
  "gc fn() -> void": {
    isView: "no", treeOnly: "no", domainBound: "yes", arenaStorable: "no",
    mayContainStrongGc: "yes", needsDrop: "yes", send: "no", sync: "no", ffiSafe: "no",
  },
  "Fiber<i64 ! E1>": {
    isView: "yes", treeOnly: "yes", domainBound: "yes", arenaStorable: "no",
    mayContainStrongGc: "no", needsDrop: "yes", send: "no", sync: "no", ffiSafe: "no",
  },
};

test("§4.3 封闭表：五载体全谓词行", () => {
  for (const [ty, row] of Object.entries(CARRIERS)) {
    for (const [pred, want] of Object.entries(row)) {
      expect(pred as PredName, ty, want as ReturnType<typeof predicate>);
    }
  }
});

// ---------------- IsView ----------------

test("IsView 基例与归纳（core/03 §1.1）", () => {
  expect("isView", "str", "yes");
  expect("isView", "[]i64", "yes");
  expect("isView", "fn(i64) -> void", "yes");
  expect("isView", "dyn Drawable", "yes");
  expect("isView", "i64", "no");
  expect("isView", "literal", "no");
  expect("isView", "String", "no");
  expect("isView", "heap Vec3", "no");
  expect("isView", "Vec<str>", "yes"); // 元素为视图的白盒容器
  expect("isView", "(i64, str)", "yes");
  expect("isView", "str?", "yes");
  expect("isView", "Link", "yes"); // str 字段传染
  expect("isView", "Holder", "yes");
  expect("isView", "Vec3", "no");
  expect("isView", "Viewy", "yes"); // 枚举载荷传染
  expect("isView", "Opt<str>", "yes");
  expect("isView", "Opt<i64>", "no");
  expect("isView", "Box<str>", "yes"); // 实例化代换
  expect("isView", "Box<i64>", "no");
  expect("isView", "i64 ! E1", "no");
  expect("isView", "str ! E1", "yes");
  expect("isView", "str !", "yes"); // 裸 `!` = AnyError，参与结果归纳
  // 封闭族之外的不透明内建名义型不是视图（§1.1 族外延不出结论为正）
  expect("isView", "BumpArena", "no");
  expect("isView", "Sender<str>", "no"); // 端点是句柄，str 载荷经通道缓冲流动
  expect("isView", "FiberLocal<str>", "no"); // 槽内值不属槽成员
  expect("isView", "AsyncMutexGuard<Vec3>", "no"); // 临界区借用值，逃逸另有 E0709
  expect("isView", "OsMutex<str>", "no");
});

// ---------------- TreeOnly ----------------

test("TreeOnly 基例与归纳（next/05 §5.3）", () => {
  expect("treeOnly", "borrow Vec3", "yes");
  expect("treeOnly", "borrow(mut) Vec3", "yes");
  expect("treeOnly", "Fiber<i64>", "yes");
  expect("treeOnly", "i64", "no");
  expect("treeOnly", "str", "no");
  expect("treeOnly", "heap borrow Vec3", "yes"); // 带实参类型按实参归纳
  expect("treeOnly", "Vec<borrow Vec3>", "yes");
  expect("treeOnly", "Box<borrow i64>", "yes");
  expect("treeOnly", "(i64, borrow Vec3)", "yes");
  expect("treeOnly", "Opt<borrow i64>", "yes");
  expect("treeOnly", "i64 ! E1", "no");
  expect("treeOnly", "heap dyn Drawable", "no"); // §4.3 R
  expect("treeOnly", "gc fn() -> void", "no"); // §4.3 R
});

// ---------------- DomainBound ----------------

test("DomainBound 基例与归纳（next/02 §5.1 定义）", () => {
  for (const t of ["gc Vec3", "gc? Vec3", "gc(weak) Vec3", "handle Vec3", "borrow Vec3", "borrow(mut) Vec3",
    "arena Vec3", "arena(mut) Vec3", "arena str", "arena []Vec3", "arena(mut) []Vec3",
    "BumpArena", "LocalSender<i64>", "LocalReceiver<i64>"]) {
    expect("domainBound", t, "yes");
  }
  expect("domainBound", "GcCell", "yes"); // struct 按成员归纳
  expect("domainBound", "heap gc Vec3", "yes");
  expect("domainBound", "heap dyn Drawable", "yes"); // D：保守真
  expect("domainBound", "Fiber<i64>", "yes"); // D：保守真
  expect("domainBound", "i64", "no");
  expect("domainBound", "String", "no");
  expect("domainBound", "str", "no");
  expect("domainBound", "shared i64", "no"); // 跨域通道不绑定域
  expect("domainBound", "shared(mutex) i64", "no");
  expect("domainBound", "raw Vec3", "no");
  expect("domainBound", "Vec<gc Vec3>", "yes");
  expect("domainBound", "Box<i64>", "no");
});

// ---------------- ArenaStorable ----------------

test("ArenaStorable 基例与归纳（next/04 §6.2；P-07 §3.3.3 裁撤冻结 Vec；P-33 §9）", () => {
  for (const t of ["i64", "bool", "char", "f64", "literal", "arena Vec3", "arena(mut) Vec3", "arena str",
    "arena []i64", "arena(mut) []i64", "handle Vec3", "gc(weak) Vec3", "raw Vec3", "raw(mut) Vec3"]) {
    expect("arenaStorable", t, "yes");
  }
  expect("arenaStorable", "Vec3", "yes"); // 纯标量 struct
  expect("arenaStorable", "(i64, bool)", "yes");
  expect("arenaStorable", "[4]i64", "yes");
  expect("arenaStorable", "i64?", "yes");
  expect("arenaStorable", "Vec<i64>", "no"); // P-07 §3.3.3 裁撤冻结 Vec
  expect("arenaStorable", "Vec<str>", "no");
  expect("arenaStorable", "Opt<i64>", "yes");
  expect("arenaStorable", "E1", "yes"); // 平凡错误载荷
  for (const t of ["str", "[]i64", "String", "heap Vec3", "borrow Vec3", "shared i64", "gc Vec3",
    "BumpArena", "Fiber<i64>", "WithDrop", "dyn Drawable"]) {
    expect("arenaStorable", t, "no");
  }
  expect("arenaStorable", "Link", "no"); // 视图字段非基例
  expect("arenaStorable", "GcCell", "no");
  // E0304 禁用形态不出 yes（gc(weak) dyn / arena dyn / arena fn）
  expect("arenaStorable", "gc(weak) dyn Drawable", "no");
  expect("arenaStorable", "arena dyn Drawable", "no");
  expect("arenaStorable", "arena fn() -> void", "no");
});

// ---------------- MayContainStrongGc ----------------

test("MayContainStrongGc（GcTrace）基例与归纳", () => {
  expect("mayContainStrongGc", "gc Vec3", "yes");
  expect("mayContainStrongGc", "gc? Vec3", "yes");
  expect("mayContainStrongGc", "gc dyn Drawable", "yes"); // F
  expect("mayContainStrongGc", "gc fn() -> void", "yes"); // F
  expect("mayContainStrongGc", "gc(weak) Vec3", "no"); // 弱边不持强
  expect("mayContainStrongGc", "heap gc Vec3", "yes");
  expect("mayContainStrongGc", "heap dyn Drawable", "yes"); // D
  expect("mayContainStrongGc", "heap fn() -> void", "yes"); // D
  expect("mayContainStrongGc", "Vec<gc Vec3>", "yes");
  expect("mayContainStrongGc", "GcCell", "yes");
  expect("mayContainStrongGc", "Box<gc i64>", "yes");
  expect("mayContainStrongGc", "Fiber<i64>", "no"); // F
  for (const t of ["i64", "str", "String", "arena Vec3", "handle Vec3", "borrow Vec3", "raw Vec3", "Vec3", "Opt<i64>"]) {
    expect("mayContainStrongGc", t, "no");
  }
});

// ---------------- NeedsDrop ----------------

test("NeedsDrop 基例与归纳（next/01 §4.1）", () => {
  for (const t of ["heap Vec3", "gc Vec3", "gc? Vec3", "shared i64", "borrow Vec3", "String", "AnyError",
    "Vec<i64>", "Fiber<i64>", "FiberScope", "BumpArena", "WithDrop", "fn() -> void", "heap dyn Drawable"]) {
    expect("needsDrop", t, "yes");
  }
  for (const t of ["i64", "bool", "str", "literal", "[]i64", "dyn Drawable", "arena Vec3", "handle Vec3",
    "gc(weak) Vec3", "gc(weak)? Vec3", "WeakRef",
    "raw Vec3", "Vec3", "E1", "(i64, bool)", "i64?"]) {
    expect("needsDrop", t, "no"); // gc(weak) / handle / arena 同为 TrivialCopy（验收 M1）；WeakRef 字段归纳
  }
  expect("needsDrop", "Box<String>", "yes");
  expect("needsDrop", "Box<i64>", "no");
  expect("needsDrop", "E2", "yes"); // parent 链节点
  expect("needsDrop", "i64 !", "yes"); // 裸 `!` 携带 AnyError 链
  expect("needsDrop", "i64 ! AnyError", "yes");
});

// ---------------- Send / Sync 判定表逐行 ----------------

test("Send/Sync 第 1–4 行：标量、视图、域绑定、raw", () => {
  for (const t of ["i64", "bool", "char", "literal", "String"]) {
    expect("send", t, "yes"); expect("sync", t, "yes");
  }
  for (const t of ["str", "[]i64", "fn() -> void", "dyn Drawable", "Link"]) {
    expect("send", t, "no"); expect("sync", t, "no"); // 视图
  }
  for (const t of ["gc Vec3", "handle Vec3", "borrow Vec3", "arena Vec3", "BumpArena"]) {
    expect("send", t, "no"); expect("sync", t, "no"); // 域绑定
  }
  expect("send", "raw Vec3", "no"); expect("sync", "raw Vec3", "no");
});

test("Send/Sync 第 5–8 行：heap、聚合、shared、白盒", () => {
  expect("send", "heap i64", "yes");
  expect("send", "heap gc Vec3", "no"); // heap U ⇔ Send(U)
  expect("sync", "heap Vec3", "yes");
  expect("send", "Vec3", "yes"); expect("sync", "Vec3", "yes"); // 第 6 行聚合
  expect("send", "GcCell", "no");
  expect("send", "Opt<i64>", "yes"); expect("send", "Opt<gc Vec3>", "no");
  expect("send", "i64 ! E1", "yes");
  expect("send", "shared i64", "yes"); // 裸 shared = readonly：Send∧Sync
  expect("send", "shared String", "yes");
  expect("send", "shared(readonly) str", "no");
  expect("send", "shared(mutex) String", "yes"); // mutex 只要 Send(U)
  expect("send", "shared(mutex) str", "no");
  expect("send", "shared(rwlock) Vec3", "yes");
  expect("send", "shared(atomic) i64", "yes"); expect("sync", "shared(atomic) i64", "yes");
  expect("send", "shared(mutex, weak) i64", "yes");
  expect("send", "Vec<i64>", "yes"); expect("send", "Vec<gc Vec3>", "no"); // 第 8 行白盒
  expect("send", "SlotBuf<i64>", "yes"); expect("send", "SlotBuf<gc Vec3>", "no"); // 第 8 行白盒
  expect("send", "HashMap<String, i64>", "yes"); expect("send", "HashMap<String, gc Vec3>", "no"); // 第 6 行聚合归纳
  expect("send", "LruCache<i64, i64>", "no"); // 第 6 行聚合归纳：含 handle(own) 必为 !Send（D339）
  expect("sync", "Vec<i64>", "yes"); expect("sync", "Vec<str>", "no");
});

test("Send/Sync 第 9–16‴ 行：擦除、Fiber、错误、端点、锁", () => {
  expect("send", "heap fn() -> void", "no"); // 第 9 行 P
  expect("send", "heap dyn Drawable", "no");
  expect("send", "Fiber<i64>", "no"); // 第 10 行：豁免只在构造点
  expect("send", "AnyError", "yes"); expect("sync", "AnyError", "yes"); // 第 11 行
  expect("send", "i64 !", "yes"); // `!` 结果合取：i64∧AnyError 均 Send
  expect("send", "E1", "yes"); expect("sync", "E1", "yes"); // 具名错误恒 Send、载荷平凡
  expect("send", "FiberScope", "no"); // 第 13 行
  expect("send", "Sender<i64>", "yes"); expect("sync", "Sender<i64>", "no"); // 第 14 行独占端点
  expect("send", "CompletionFuture<i64, E1>", "yes");
  expect("send", "CompletionFuture<gc Vec3, E1>", "no");
  expect("send", "LocalSender<i64>", "no"); expect("send", "LocalReceiver<i64>", "no"); // 第 14′ 行
  expect("send", "SyncContext", "yes"); expect("sync", "WorkPool", "yes"); // 第 15 行
  expect("send", "Atomic<i64>", "yes"); expect("sync", "WaitGroup", "yes"); // 第 16 行
  expect("send", "AsyncMutex<String>", "yes"); expect("send", "AsyncMutex<gc Vec3>", "no"); // 16′
  expect("sync", "OsMutex<String>", "yes");
  expect("send", "OsRwLock<str>", "no"); // 16″ 要 Send∧Sync
  expect("send", "OsRwLock<Vec3>", "yes");
  expect("send", "AsyncMutexGuard<Vec3>", "no"); expect("sync", "OsRwLockReadGuard<Vec3>", "no"); // 16‴
});

// ---------------- 泛型形参抽象判定（next/01 §4.1 K1） ----------------

test("泛型形参：裸形参保守默认", () => {
  const bare = ixWith({ T: [] });
  expectIn(bare, "isView", "T", "deferred");
  expectIn(bare, "treeOnly", "T", "deferred");
  expectIn(bare, "domainBound", "T", "deferred");
  expectIn(bare, "arenaStorable", "T", "no"); // P-33 §9：无 ArenaStorable 约束的泛型形参抽象判 no
  expectIn(bare, "mayContainStrongGc", "T", "deferred");
  expectIn(bare, "needsDrop", "T", "yes"); // K1：UniqueMove∧NeedsDrop
  expectIn(bare, "send", "T", "no"); // §5.1 第 12 行
  expectIn(bare, "sync", "T", "no");
  // 推迟传播：Box<T> 内 T 未定 → 良构谓词 deferred，Send 依第 8 行归 T
  expectIn(bare, "isView", "Box<T>", "deferred");
  expectIn(bare, "send", "Box<T>", "no");
});

test("泛型形参：内建特征约束放行", () => {
  const tc = ixWith({ T: ["TrivialCopy"] });
  expectIn(tc, "needsDrop", "T", "no");
  expectIn(tc, "treeOnly", "T", "no");
  expectIn(tc, "mayContainStrongGc", "T", "no");
  expectIn(tc, "isView", "T", "no"); // G-32 裁定 A：core/02 §1 视图不属于 TrivialCopy，TrivialCopy: NonView 排除视图
  expectIn(tc, "send", "T", "no");
  const sv = ixWith({ T: ["SharedValue"] });
  expectIn(sv, "needsDrop", "T", "yes");
  expectIn(sv, "isView", "T", "no");
  expectIn(sv, "arenaStorable", "T", "no");
  expectIn(sv, "mayContainStrongGc", "T", "deferred"); // gc 仍可能
  const se = ixWith({ T: ["Send"] });
  expectIn(se, "send", "T", "yes");
  expectIn(se, "sync", "T", "no");
  expectIn(se, "isView", "T", "no");
  expectIn(se, "treeOnly", "T", "no");
  expectIn(se, "domainBound", "T", "no");
  expectIn(se, "mayContainStrongGc", "T", "no");
  const sy = ixWith({ T: ["Sync"], U: ["Send", "Sync", "TrivialCopy"] });
  expectIn(sy, "sync", "T", "yes");
  expectIn(sy, "send", "U", "yes");
  expectIn(sy, "sync", "U", "yes");
  expectIn(sy, "needsDrop", "U", "no");
});

// ---------------- 实例化与具名声明 ----------------

test("具名声明：实例化代换、自定义 drop、递归 DEF", () => {
  expect("needsDrop", "Pair<String, i64>", "yes");
  expect("needsDrop", "Pair<i64, bool>", "no");
  expect("send", "Box<gc Vec3>", "no");
  expect("send", "Box<i64>", "yes");
  expect("isView", "Node", "no"); // heap 引用不透视视图，递归在 TypeRef 终止（非 CYCLIC）
  expect("send", "Node", "deferred");
  expect("needsDrop", "Node", "yes"); // heap 字段
  expect("arenaStorable", "Node", "no");
  expect("treeOnly", "Box<borrow i64>", "yes");
});

test("未知名按 Q4 不出结论", () => {
  expect("send", "Undeclared", "deferred");
  expect("isView", "Undeclared", "deferred");
  expect("needsDrop", "Undeclared", "deferred");
});

// ---------------- P-20：handle(own) T 主柄 与 handle T 弱柄（S2.2-0，P20-R7；core/00 §3.2 表示矩阵拆两行） ----------------

test("主柄 handle(own) T：UniqueMove ∧ NeedsDrop、¬ArenaStorable、¬TreeOnly、¬Send ∧ ¬Sync、DomainBound", () => {
  for (const t of ["handle(own) Vec3", "handle(own)? Vec3"]) {
    expect("needsDrop", t, "yes"); // 析构即槽位失效 + 销毁 T
    expect("arenaStorable", t, "no"); // arena 整块释放不逐个析构（E0327）
    expect("treeOnly", t, "no"); // 非 TreeOnly：可作 handle / gc 载荷字段与容器元素
    expect("domainBound", t, "yes");
    expect("send", t, "no"); expect("sync", t, "no");
    expect("isView", t, "no");
    expect("mayContainStrongGc", t, "no"); // 句柄表自身是第 5 类复合根
    assert.equal(P_UNIQUE(t), "yes", `uniqueMove(${t})`);
    assert.equal(P_TRIVIAL(t), "no", `trivialCopy(${t})`);
  }
});

test("弱柄 handle T：TrivialCopy ∧ ¬NeedsDrop、ArenaStorable、¬TreeOnly、¬Send ∧ ¬Sync、DomainBound", () => {
  expect("needsDrop", "handle Vec3", "no");
  expect("arenaStorable", "handle Vec3", "yes");
  expect("treeOnly", "handle Vec3", "no");
  expect("domainBound", "handle Vec3", "yes");
  expect("send", "handle Vec3", "no"); expect("sync", "handle Vec3", "no");
  assert.equal(P_TRIVIAL("handle Vec3"), "yes");
  assert.equal(P_UNIQUE("handle Vec3"), "no");
});

test("handle 一族不随内层 TreeOnly 传染：句柄表项不进词法树（P20-R7，next/05 §5.3）", () => {
  expect("treeOnly", "Box<borrow i64>", "yes"); // 对照：内层含 guard 的 struct 是 TreeOnly
  expect("treeOnly", "handle(own) Box<borrow i64>", "no");
  expect("treeOnly", "handle Box<borrow i64>", "no");
  expect("treeOnly", "borrow i64", "yes"); // guard 本身保持 TreeOnly
});

test("主柄经结构传染：struct / Vec / 元组含主柄即 NeedsDrop、¬ArenaStorable；含弱柄不传染", () => {
  expect("needsDrop", "Vec<handle(own) Vec3>", "yes");
  expect("needsDrop", "(i64, handle(own) Vec3)", "yes");
  expect("needsDrop", "Box<handle(own) Vec3>", "yes");
  expect("arenaStorable", "Box<handle(own) Vec3>", "no");
  expect("needsDrop", "Box<handle Vec3>", "no");
  expect("arenaStorable", "Box<handle Vec3>", "yes");
  expect("send", "Box<handle(own) Vec3>", "no");
});

// 台账 D124（E0352）：TrivialCopy 点名与判定同源
test("D124：trivialCopyBlame 与 trivialCopyType 同源——凡判 no 必能点名到叶子，判 yes 必无点名（含视图）", () => {
  const all = [
    "i64", "bool", "f64", "Vec3", "[4]u8", "(i64, bool)", "i64?", "handle Vec3", "gc(weak) Vec3", "WeakRef", // 平凡
    "str", "[]u8", "Link", "Holder", "Viewy",                                                           // 视图（含聚合）
    "Vec<i64>", "String", "heap i64", "handle(own) Vec3", "gc Vec3", "Node", "WithDrop",
    "Box<Vec<i64>>", "Box<i64>", "Opt<String>", "Opt<i64>", "Shape", "(i64, Vec<i64>)", "[2][2]Vec<i64>", "Vec<i64>?",
  ];
  for (const src of all) {
    const t = parseType(src);
    const ans = trivialCopyType(ix, t);
    const b = trivialCopyBlame(ix, t);
    assert.equal(b !== null, ans === "no", `${src}: trivialCopyType=${ans}，blame=${b === null ? "null" : b.reason}`);
  }
  // allowViews：纯视图元素放行，但视图和 Vec 同在一个聚合里时仍点到 Vec
  for (const src of ["str", "[]u8", "Link", "Viewy"]) assert.equal(trivialCopyBlame(ix, parseType(src), true), null, `${src} allowViews`);
  assert.notEqual(trivialCopyBlame(ix, parseType("(str, Vec<i64>)"), true), null);
});

test("P-33 / D231：nonViewType / boxableType / boundsExcludeView 与 W<T> 存储分类三态", () => {
  // 1. 具体类型 NonView 与 Boxable
  for (const ok of ["i64", "String", "literal", "Vec3", "Vec<i64>", "[4]i64", "(i64, String)", "Box<i64?>"]) {
    assert.equal(nonViewType(ix, parseType(ok), true), "yes", `nonView(${ok})`);
    assert.equal(boxableType(ix, parseType(ok), true), "yes", `boxable(${ok})`);
  }
  for (const nvNotBox of ["i64?", "heap i64", "handle(own) Vec3", "handle Vec3", "borrow Vec3", "heap dyn Drawable", "heap fn() -> void"]) {
    assert.equal(nonViewType(ix, parseType(nvNotBox), true), "yes", `nonView(${nvNotBox})`);
    assert.equal(boxableType(ix, parseType(nvNotBox), true), "no", `boxable(${nvNotBox})`);
  }
  for (const v of ["str", "[]u8", "Link", "Holder", "Viewy", "str?", "[2]str", "dyn Drawable", "fn() -> void", "Fiber<i64 ! E1>"]) {
    assert.equal(nonViewType(ix, parseType(v), true), "no", `nonView(${v})`);
    assert.equal(boxableType(ix, parseType(v), true), "no", `boxable(${v})`);
  }
  // 2. 形参约束闭包与 boundsExcludeView 单源判定
  const bare = ixWith({ T: [] });
  assert.equal(boundsExcludeView(bare.typeParams.get("T")!), false);
  assert.equal(nonViewType(bare, parseType("T"), false), "deferred");
  assert.equal(nonViewType(bare, parseType("T"), true), "no");
  assert.equal(nonViewType(bare, parseType("Box<T>"), true), "no");
  assert.equal(boxableType(bare, parseType("T"), true), "no");
  assert.equal(boxableType(bare, parseType("Box<T>"), true), "no");
  // 未知名仍为 deferred（不因 strictParams 误报）
  assert.equal(nonViewType(bare, parseType("Undeclared"), true), "deferred");
  assert.equal(boxableType(bare, parseType("Undeclared"), true), "deferred");

  for (const m of ["NonView", "Boxable", "TrivialCopy", "SharedValue", "Send", "Sync", "ArenaStorable"]) {
    const mx = ixWith({ T: [m] });
    assert.equal(boundsExcludeView(mx.typeParams.get("T")!), true, `boundsExcludeView(${m})`);
    assert.equal(nonViewType(mx, parseType("T"), true), "yes", `nonView(T: ${m})`);
    assert.equal(nonViewType(mx, parseType("Box<T>"), true), "yes", `nonView(Box<T>: ${m})`);
    assert.equal(boxableType(mx, parseType("T"), true), m === "Boxable" ? "yes" : "no", `boxable(T: ${m})`);
    // 具名包装 Box<T>（非 RefCtor / 非 Nullable）只要 T: NonView 即满足 Boxable
    assert.equal(boxableType(mx, parseType("Box<T>"), true), "yes", `boxable(Box<T>: ${m})`);
    // P-33 §9：ArenaStorable 仅由 ArenaStorable 约束满足，TrivialCopy 不可隐式升格为 ArenaStorable
    expectIn(mx, "arenaStorable", "T", m === "ArenaStorable" ? "yes" : "no");
  }

  // 3. 第 0 步核对补充 #5：W<T>（不含 / 含具体 unique 字段）的 UniqueMove / TrivialCopy / SharedValue 三态与 trivialCopyBlame
  assert.equal(uniqueMoveType(bare, parseType("T")), "no");
  assert.equal(trivialCopyType(bare, parseType("T")), "no");
  assert.equal(sharedValueType(bare, parseType("T")), "no");
  assert.equal(uniqueMoveType(bare, parseType("Box<T>")), "no");
  assert.equal(trivialCopyType(bare, parseType("Box<T>")), "no");
  assert.equal(sharedValueType(bare, parseType("Box<T>")), "no");
  assert.equal(uniqueMoveType(bare, parseType("WithVec<T>")), "yes");
  assert.equal(trivialCopyType(bare, parseType("WithVec<T>")), "no");
  assert.equal(sharedValueType(bare, parseType("WithVec<T>")), "no");
  const um = ixWith({ T: ["UniqueMove"] });
  assert.equal(uniqueMoveType(um, parseType("T")), "yes");
  assert.equal(uniqueMoveType(um, parseType("Box<T>")), "yes");
  assert.equal(trivialCopyType(um, parseType("Box<T>")), "no");
  assert.equal(sharedValueType(um, parseType("Box<T>")), "no");
  const sv = ixWith({ T: ["SharedValue"] });
  assert.equal(sharedValueType(sv, parseType("Box<T>")), "yes");
  assert.equal(uniqueMoveType(sv, parseType("Box<T>")), "no");
  assert.equal(uniqueMoveType(sv, parseType("WithVec<T>")), "yes");
  // trivialCopyBlame 对无约束 T 仍点名 reason="param"
  const bl = trivialCopyBlame(bare, parseType("Box<T>"));
  assert.ok(bl !== null && bl.reason === "param" && bl.path.length === 1);
});

test("D124：点名的位置链与原因", () => {
  const show = (t: TypeExpr): string => (t.kind === "TypeName" ? t.path.join(".") : t.kind);
  const b1 = trivialCopyBlame(ix, parseType("Vec<i64>"))!;
  assert.deepEqual([b1.path.length, b1.reason, show(b1.leaf)], [0, "owned", "Vec"]);
  const b2 = trivialCopyBlame(ix, parseType("Holder"))!; // n: i64, link: Link（str 视图）
  assert.deepEqual([b2.path.map((p) => `${show(p.owner)}:${p.label}`), b2.reason], [["Holder:字段 `link`", "Link:字段 `name`"], "view"]);
  assert.equal(trivialCopyBlame(ix, parseType("Holder"), true), null);
  const b3 = trivialCopyBlame(ix, parseType("WithDrop"))!;
  assert.deepEqual([b3.path.length, b3.reason], [0, "drop-hook"]);
  const b4 = trivialCopyBlame(ix, parseType("(i64, Vec<i64>)"))!;
  assert.deepEqual([b4.path.map((p) => p.label), b4.reason], [["第 2 个分量"], "owned"]);
  const b5 = trivialCopyBlame(ix, parseType("Opt<String>"))!;
  assert.deepEqual([b5.path.map((p) => p.label), b5.reason], [["变体 `some` 的第 1 个载荷"], "shared"]);
  const b6 = trivialCopyBlame(ix, parseType("[2][2]Vec<i64>"))!;
  assert.deepEqual([b6.path.map((p) => p.label), b6.reason], [["元素", "元素"], "owned"]);
  const pix = ixWith({ T: [] });
  assert.deepEqual([trivialCopyBlame(pix, parseType("T"))!.reason], ["param"]);
  assert.equal(trivialCopyBlame(ixWith({ T: ["TrivialCopy"] }), parseType("T")), null);
});

test("D255：抽象关联类型投影（T.Link / T.It.Link）不撞同名视图结构体 Link，按 AssocTypeDecl 约束与裸形参同口径", () => {
  const trSrc = `
pub trait GtBox { type Link: Boxable }
pub trait GtRaw { type Link }
pub trait GtTc { type Link: TrivialCopy + Send }
pub trait OuterTc { type It: GtTc }
pub trait OuterRaw { type It: GtRaw }
`;
  const pr = parseTokens(lex(trSrc, "tr.jn").tokens, "tr.jn");
  assert.equal(pr.diagnostics.length, 0);
  const traits = new Map<string, import("../../src/core/ast.ts").TraitDecl>();
  for (const d of coreOf(pr.file).items) {
    if (d.kind === "TraitDecl") traits.set(d.name, d);
  }
  const ixTr: PredIndex = { ...ix, traits };
  const mk = (b: string[]): PredIndex => ({
    ...ixTr,
    typeParams: new Map([["T", new Set(b)]]),
  });

  // 1) 同名视图结构体 `struct Link { name: str }` 存在时，`T.Link` 绝不碰撞 `Link`
  const ixBox = mk(["GtBox"]);
  assert.equal(predicate(ixBox, "isView", parseType("T.Link")), "no");
  assert.equal(boxableType(ixBox, parseType("T.Link"), true), "yes");
  assert.equal(nonViewType(ixBox, parseType("T.Link"), true), "yes");

  // 2) 无约束 `T.Link`：isView=deferred（strict=yes）、boxable(strict)=no、needsDrop=yes、send=no、trivialCopyBlame=param
  const ixRaw = mk(["GtRaw"]);
  assert.equal(predicate(ixRaw, "isView", parseType("T.Link")), "deferred");
  assert.equal(nonViewType(ixRaw, parseType("T.Link"), true), "no");
  assert.equal(boxableType(ixRaw, parseType("T.Link"), true), "no");
  assert.equal(boxableType(ixRaw, parseType("Box<T.Link>"), true), "no");
  assert.equal(predicate(ixRaw, "needsDrop", parseType("T.Link")), "yes");
  assert.equal(predicate(ixRaw, "send", parseType("T.Link")), "no");
  assert.equal(trivialCopyType(ixRaw, parseType("T.Link")), "no");
  assert.equal(trivialCopyBlame(ixRaw, parseType("T.Link"))?.reason, "param");

  // 3) 多级投影 `T.It.Link` 逐跳解析：OuterTc → GtTc (TrivialCopy + Send) vs OuterRaw → GtRaw (无界)
  const ixMultiTc = mk(["OuterTc"]);
  assert.equal(trivialCopyType(ixMultiTc, parseType("T.It.Link")), "yes");
  assert.equal(predicate(ixMultiTc, "send", parseType("T.It.Link")), "yes");
  assert.equal(nonViewType(ixMultiTc, parseType("T.It.Link"), true), "yes");
  assert.equal(trivialCopyBlame(ixMultiTc, parseType("T.It.Link")), null);

  const ixMultiRaw = mk(["OuterRaw"]);
  assert.equal(nonViewType(ixMultiRaw, parseType("T.It.Link"), true), "no");
  assert.equal(trivialCopyType(ixMultiRaw, parseType("T.It.Link")), "no");
  assert.equal(trivialCopyBlame(ixMultiRaw, parseType("T.It.Link"))?.reason, "param");
});

test("D339 WHITE_BOX 仅限内建 Vec/SlotBuf 且防用户同名遮蔽（P-36 Q9 = A）", () => {
  // 1) 未声明裸名 VecDeque / HashMap / LruCache 不再命中 WHITE_BOX（按未知类型推迟为 deferred）
  const emptyIx: PredIndex = { struct: () => undefined, enum: () => undefined, hasUserDrop: () => false, typeParams: new Map() };
  assert.equal(predicate(emptyIx, "send", parseType("VecDeque<i64>")), "deferred");
  assert.equal(predicate(emptyIx, "send", parseType("HashMap<i64, i64>")), "deferred");
  assert.equal(predicate(emptyIx, "send", parseType("LruCache<i64, i64>")), "deferred");
  assert.equal(predicate(emptyIx, "send", parseType("Vec<i64>")), "yes");
  assert.equal(predicate(emptyIx, "send", parseType("SlotBuf<i64>")), "yes");

  // 2) 用户同名伪造 struct Vec<T> { h: handle(own) T } / struct SlotBuf<T> { h: handle(own) T }
  //    必须走普通 struct 字段归纳，Send = no、DomainBound = yes（isBuiltinWhiteBox 遮蔽防线）
  const fakeSrc = `
pub struct Vec<T> { h: handle(own) T }
pub struct SlotBuf<T> { h: handle(own) T }
`;
  const r = parseTokens(lex(fakeSrc, "shadow.jn").tokens, "shadow.jn");
  assert.equal(r.diagnostics.length, 0);
  const fakeStructs = new Map<string, StructDecl>();
  for (const d of coreOf(r.file).items) {
    if (d.kind === "StructDecl") fakeStructs.set(d.name, d);
  }
  const shadowIx = baseIndex({ structs: fakeStructs, enums: new Map(), methods: new Map() });
  assert.equal(predicate(shadowIx, "send", parseType("Vec<i64>")), "no");
  assert.equal(predicate(shadowIx, "domainBound", parseType("Vec<i64>")), "yes");
  assert.equal(predicate(shadowIx, "send", parseType("SlotBuf<i64>")), "no");
  assert.equal(predicate(shadowIx, "domainBound", parseType("SlotBuf<i64>")), "yes");
});

console.log(`\n${passed} 个测试全部通过`);
