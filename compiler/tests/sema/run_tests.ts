// ============================================================================
// sema 层自检语料（C2.1 所有权，C2.2 起 checkModule 还会加 E0107/E0108）：
// node tests/sema/run_tests.ts
// 直线所有权正反例：E0106 / E0201 / E0211 / E0214。
// 分支汇合、循环回边、覆写三步、LIFO 析构在 C2.3。视图留 C3。
// seed_10 这里仍是未配对冒烟，诊断条数不要求为零。配对零误报在 m1_gate.ts。
// ============================================================================

import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { printModule, astEquivalent } from "../../src/frontend/ast_printer.ts";
import { extractSegments } from "../../src/frontend/fence_extractor.ts";
import { lex } from "../../src/frontend/lexer.ts";
import { parseTokens } from "../../src/frontend/rd_parser.ts";
import type { ModuleFile } from "../../src/frontend/surface_ast.ts";
import { checkModule } from "../../src/sema/check.ts";
import { runSpinIfTests } from "./spin_if_tests.ts";
import { runConstFnTests } from "./const_fn_tests.ts";
import { runCanonicalModuleTests } from "./canonical_module_tests.ts";
import { runImplProviderTableTests } from "./impl_provider_table_tests.ts";

const here = dirname(fileURLToPath(import.meta.url));
const seedRoot = join(here, "..", "..", "..", "benchmarks", "seed_10");

let passed = 0;
function test(name: string, fn: () => void): void {
  fn();
  passed += 1;
  console.log(`ok ${passed} - ${name}`);
}

function parseSrc(src: string): { ast: ModuleFile; diagnostics: { message: string }[] } {
  const lx = lex(src, "t.jn");
  const pr = parseTokens(lx.tokens, "t.jn");
  return {
    ast: pr.file,
    diagnostics: [
      ...lx.diagnostics.map((d) => ({ message: d.message })),
      ...pr.diagnostics.map((d) => ({ message: d.message })),
    ],
  };
}

function check(src: string): string[] {
  const { ast, diagnostics } = parseSrc(src);
  assert.deepEqual(
    diagnostics.map((d) => d.message),
    [],
    "语料本身应能解析",
  );
  const sema = checkModule(ast);
  for (const d of sema) {
    assert.ok(d.message.length > 0, d.code);
    assert.ok(d.fixRecipe.length > 0, `${d.code} 缺少 fixRecipe`);
  }
  return sema.map((d) => d.code);
}

function walk(v: unknown, fn: (node: { kind: string } & Record<string, unknown>) => void): void {
  if (v === null || typeof v !== "object") return;
  if (Array.isArray(v)) {
    for (const item of v) walk(item, fn);
    return;
  }
  const rec = v as { kind?: string } & Record<string, unknown>;
  if (typeof rec.kind === "string") fn(rec as { kind: string } & Record<string, unknown>);
  for (const val of Object.values(rec)) walk(val, fn);
}

const E0106 = "E0106_READONLY_PARAM_MUTATION";
const E0201 = "E0201_USE_AFTER_OWN";
const E0211 = "E0211_IMPLICIT_MOVE_FORBIDDEN";
const E0214 = "E0214_PARTIAL_MOVE_OUT_OF_CUSTOM_DROP";

test("正例：own 形参按 own 移交后不再使用", () => {
  assert.deepEqual(
    check(`
struct Node { v: i64 }
fn take(own p: heap Node) {}
fn good(own p: heap Node) {
  take(own p)
}
`),
    [],
  );
});

test("正例：String 赋值是 retain，源仍可用", () => {
  assert.deepEqual(
    check(`
fn use(s: String) {}
fn good(s: String) {
  val t: String = s
  use(t)
  use(s)
}
`),
    [],
  );
});

test("正例：平凡 i64 可以复制", () => {
  assert.deepEqual(
    check(`
fn use(x: i64) {}
fn good(x: i64) {
  val y: i64 = x
  use(y)
  use(x)
}
`),
    [],
  );
});

test("正例：平凡 own 是空操作（W0203），不把源标成 Moved；不写 own 零诊断（D114）", () => {
  assert.deepEqual(
    check(`
fn take(own x: i64) {}
fn use(x: i64) {}
fn good(own x: i64) {
  take(own x)
  use(x)
}
`),
    ["W0203_REDUNDANT_OWN"],
  );
  assert.deepEqual(
    check(`
fn take(own x: i64) {}
fn use(x: i64) {}
fn good(own x: i64) {
  take(x)
  use(x)
}
`),
    [],
  );
});

test("正例：drop 体内可以 own 字段", () => {
  assert.deepEqual(
    check(`
struct Buf { ptr: heap u8 }
fn free(own p: heap u8) {}
impl Buf {
  fn drop(own self) {
    free(own self.ptr)
  }
}
`),
    [],
  );
});

test("正例：mut 形参可以改字段和本地 var", () => {
  assert.deepEqual(
    check(`
struct S { n: i64 }
fn good(mut s: S) {
  s.n = 1
  var x: i64 = 0
  x = 1
}
`),
    [],
  );
});

test("正例：分组 (own x) 仍算移交；heap T 上的 mut self 要求可变绑定（var / mut / own 形参）", () => {
  assert.deepEqual(
    check(`
struct Node { v: i64 }
fn take(own p: heap Node) {}
impl Node {
  fn bump(mut self) {
    self.v = 1
  }
}
fn good(own p: heap Node) {
  take((own p))
}
fn ok_mut(mut p: heap Node) {
  p.bump()
}
fn ok_own(own p: heap Node) {
  p.bump()
}
fn ok_var() {
  var q: heap Node = new heap Node { v: 0 }
  q.bump()
  var s = Node { v: 0 }
  s.bump()
}
`),
    [],
  );
});

test("反例：只读形参与局部 val 上的 heap T 调 mut self 报 E0106（D99，P-28 Q2 = A；与同一绑定上写字段同判）", () => {
  assert.deepEqual(
    check(`
struct Node { v: i64 }
impl Node {
  fn bump(mut self) {
    self.v = 1
  }
}
fn bad_param(p: heap Node) {
  p.bump()
}
fn bad_val() {
  val q: heap Node = new heap Node { v: 0 }
  q.bump()
}
`),
    [E0106, E0106],
  );
});

test("反例：UniqueMove 的 val y = x 报 E0211，且不标 Moved", () => {
  assert.deepEqual(
    check(`
struct Node { v: i64 }
fn use(p: heap Node) {}
fn bad(p: heap Node) {
  val q: heap Node = p
  use(p)
}
`),
    [E0211],
  );
});

test("反例：own 形参的调用点缺 own", () => {
  assert.deepEqual(
    check(`
struct Node { v: i64 }
fn take(own p: heap Node) {}
fn bad(own p: heap Node) {
  take(p)
}
`),
    [E0211],
  );
});

test("反例：只读借用不能 own", () => {
  assert.deepEqual(
    check(`
struct Node { v: i64 }
fn take(own p: heap Node) {}
fn bad(p: heap Node) {
  take(own p)
}
`),
    [E0211],
  );
});

test("反例：own 实参不能传给非 own 形参", () => {
  assert.deepEqual(
    check(`
struct Node { v: i64 }
fn read(p: heap Node) {}
fn bad(own p: heap Node) {
  read(own p)
}
`),
    [E0211],
  );
});

test("反例：移交后再使用只报 E0201", () => {
  assert.deepEqual(
    check(`
struct Node { v: i64 }
fn take(own p: heap Node) {}
fn use(p: heap Node) {}
fn bad(own p: heap Node) {
  take(own p)
  use(p)
}
`),
    [E0201],
  );
});

test("反例：String 的 own 会移交", () => {
  assert.deepEqual(
    check(`
fn take(own s: String) {}
fn use(s: String) {}
fn bad(own s: String) {
  take(own s)
  use(s)
}
`),
    [E0201],
  );
});

test("反例：只读形参、val、只读 self 字段不能赋值", () => {
  assert.deepEqual(
    check(`
struct S { n: i64 }
fn bad(x: i64) {
  val y: i64 = 1
  x = 2
  y = 3
}
impl S {
  fn get(self) {
    self.n = 1
  }
}
`),
    [E0106, E0106, E0106],
  );
});

test("反例：mut 形参缺 mut、只读形参多写 mut", () => {
  assert.deepEqual(
    check(`
fn edit(mut x: i64) {}
fn read(x: i64) {}
fn bad(x: i64) {
  edit(x)
  read(mut x)
}
`),
    [E0106, E0106],
  );
});

test("反例：val 接收者调用 mut self", () => {
  assert.deepEqual(
    check(`
struct Node { v: i64 }
impl Node {
  fn bump(mut self) {
    self.v = 1
  }
}
fn bad() {
  val s = Node { v: 0 }
  s.bump()
}
`),
    [E0106],
  );
});

test("反例：自定义 drop 的结构不能在 drop 外拆字段", () => {
  assert.deepEqual(
    check(`
struct Buf { ptr: heap u8 }
fn free(own p: heap u8) {}
impl Buf {
  fn drop(own self) {
    free(own self.ptr)
  }
}
fn bad(own b: Buf) {
  val p: heap u8 = own b.ptr
}
`),
    [E0214],
  );
});

test("反例：自定义 drop 且字段平凡时，复制走 E0211", () => {
  assert.deepEqual(
    check(`
struct Buf { n: i64 }
impl Buf {
  fn drop(own self) {}
}
fn bad(own b: Buf) {
  val dup: Buf = b
}
`),
    [E0211],
  );
});

test("单分支 own 在汇合后是 Moved", () => {
  assert.deepEqual(
    check(`
struct Node { v: i64 }
fn take(own p: heap Node) {}
fn use(p: heap Node) {}
fn bad(flag: bool, own p: heap Node) {
  if flag {
    take(own p)
  }
  use(p)
}
`),
    [E0201],
  );
});

test("两分支都 own，汇合后使用报 E0201", () => {
  assert.deepEqual(
    check(`
struct Node { v: i64 }
fn take(own p: heap Node) {}
fn use(p: heap Node) {}
fn bad(flag: bool, own p: heap Node) {
  if flag {
    take(own p)
  } else {
    take(own p)
  }
  use(p)
}
`),
    [E0201],
  );
});

test("两分支都不 own，汇合后可以使用", () => {
  assert.deepEqual(
    check(`
struct Node { v: i64 }
fn use(p: heap Node) {}
fn good(flag: bool, own p: heap Node) {
  if flag {
    use(p)
  } else {
    use(p)
  }
  use(p)
}
`),
    [],
  );
});

test("单分支里 own 之后又赋回，汇合后可以使用", () => {
  assert.deepEqual(
    check(`
struct Node { v: i64 }
fn take(own p: heap Node) {}
fn make() -> heap Node { return new heap Node { v: 0 } }
fn use(p: heap Node) {}
fn good(flag: bool) {
  var p: heap Node = make()
  if flag {
    take(own p)
    p = make()
  }
  use(p)
}
`),
    [],
  );
});

test("一臂 return 把 own 带走，落空路径仍可用", () => {
  assert.deepEqual(
    check(`
struct Node { v: i64 }
fn use(p: heap Node) {}
fn good(flag: bool, own p: heap Node) {
  if flag {
    return p
  }
  use(p)
}
`),
    [],
  );
});

test("两臂都 return 时，后面的使用不再检查", () => {
  assert.deepEqual(
    check(`
struct Node { v: i64 }
fn use(p: heap Node) {}
fn good(flag: bool, own p: heap Node) {
  if flag {
    return p
  } else {
    return p
  }
  use(p)
}
`),
    [],
  );
});

test("guard 的 else 返回后，落空路径仍可用", () => {
  assert.deepEqual(
    check(`
struct Node { v: i64 }
fn take(own p: heap Node) {}
fn use(p: heap Node) {}
fn good(flag: bool, own p: heap Node) {
  guard flag else {
    take(own p)
    return
  }
  use(p)
}
`),
    [],
  );
});

test("match 一臂 own、另一臂不用，汇合后报 E0201", () => {
  assert.deepEqual(
    check(`
struct Node { v: i64 }
fn take(own p: heap Node) {}
fn use(p: heap Node) {}
fn bad(flag: bool, own p: heap Node) {
  match flag {
    true -> take(own p)
    _ -> use(p)
  }
  use(p)
}
`),
    [E0201],
  );
});

test("循环体内 own 且不赋回，回边报 E0201", () => {
  assert.deepEqual(
    check(`
struct Node { v: i64 }
fn take(own p: heap Node) {}
fn bad(flag: bool, own p: heap Node) {
  while flag {
    take(own p)
  }
}
`),
    [E0201],
  );
});

test("循环体内 own 后赋回，回边不报，循环后可用", () => {
  assert.deepEqual(
    check(`
struct Node { v: i64 }
fn take(own p: heap Node) {}
fn make() -> heap Node { return new heap Node { v: 0 } }
fn use(p: heap Node) {}
fn good(flag: bool) {
  var p: heap Node = make()
  while flag {
    take(own p)
    p = make()
  }
  use(p)
}
`),
    [],
  );
});

test("break 带走 own 不是回边，循环后使用报 E0201", () => {
  assert.deepEqual(
    check(`
struct Node { v: i64 }
fn take(own p: heap Node) {}
fn use(p: heap Node) {}
fn bad(flag: bool, own p: heap Node) {
  while flag {
    take(own p)
    break
  }
  use(p)
}
`),
    [E0201],
  );
});

test("continue 前 own，回边报 E0201", () => {
  assert.deepEqual(
    check(`
struct Node { v: i64 }
fn take(own p: heap Node) {}
fn bad(flag: bool, own p: heap Node) {
  while flag {
    take(own p)
    continue
  }
}
`),
    [E0201],
  );
});

test("覆写三步：s = f(own s) 之后仍可用", () => {
  assert.deepEqual(
    check(`
struct Node { v: i64 }
fn give(own p: heap Node) -> heap Node { return p }
fn make() -> heap Node { return new heap Node { v: 0 } }
fn use(p: heap Node) {}
fn good() {
  var p: heap Node = make()
  p = give(own p)
  use(p)
}
`),
    [],
  );
});

test("覆写三步：进入前已 Moved 的右值不复活", () => {
  assert.deepEqual(
    check(`
struct Node { v: i64 }
fn take(own p: heap Node) {}
fn give(own p: heap Node) -> heap Node { return p }
fn make() -> heap Node { return new heap Node { v: 0 } }
fn use(p: heap Node) {}
fn bad() {
  var p: heap Node = make()
  take(own p)
  p = give(own p)
  use(p)
}
`),
    [E0201, E0201],
  );
});

test("显式 drop 之后作用域出口不再报第二条", () => {
  assert.deepEqual(
    check(`
struct Node { v: i64 }
impl Node {
  fn drop(own self) {}
}
fn good(own p: Node) {
  drop p
}
`),
    [],
  );
});

test("drop x 语句使 x 置 Moved：之后使用报 E0201（S4，drop 提案 §1）", () => {
  const ds = check(`
struct Node { v: i64 }
fn use(p: heap Node) {}
fn bad(own p: heap Node) {
  drop p
  use(p)
}
`);
  assert.ok(ds.some((d) => d.startsWith("E0201")), ds.join("\n"));
});

test("for own 的容器在循环后是 Moved", () => {
  assert.deepEqual(
    check(`
fn usev(xs: Vec) {}
fn bad(own xs: Vec) {
  for own item in own xs {
  }
  usev(xs)
}
`),
    [E0201],
  );
});

test("循环能看见进入循环之前的移交", () => {
  assert.deepEqual(
    check(`
struct Node { v: i64 }
fn take(own p: heap Node) {}
fn use(p: heap Node) {}
fn bad(flag: bool, own p: heap Node) {
  take(own p)
  while flag {
    use(p)
  }
}
`),
    [E0201],
  );
});

test("f(own x) 的 own 记在 CallArg.mode 上，val y = own x 才是 OwnExpr", () => {
  const { ast, diagnostics } = parseSrc(`
fn take(own p: heap i64) {}
fn f(own p: heap i64) {
  take(own p)
  val y: heap i64 = own p
}
`);
  assert.equal(diagnostics.length, 0);
  const args: { mode: unknown; value: { kind: string } }[] = [];
  let ownExprs = 0;
  walk(ast, (node) => {
    if (node.kind === "CallArg") args.push(node as unknown as { mode: unknown; value: { kind: string } });
    if (node.kind === "OwnExpr") ownExprs += 1;
  });
  const owned = args.filter((a) => a.mode === "own");
  assert.equal(owned.length, 1);
  assert.equal(owned[0].value.kind, "IdentExpr");
  assert.equal(ownExprs, 1);
});

test("调用点三态与 own 表达式可以往返打印", () => {
  const src = `
fn take(own p: heap i64) {}
fn f(own p: heap i64) {
  take(own p)
  val y: heap i64 = own x
}
`;
  const first = parseSrc(src);
  assert.equal(first.diagnostics.length, 0);
  const printed = printModule(first.ast);
  const second = parseSrc(printed);
  assert.deepEqual(
    second.diagnostics.map((d) => d.message),
    [],
    printed,
  );
  assert.ok(astEquivalent(first.ast, second.ast), printed);
});

test("mut 不是表达式前缀", () => {
  const { diagnostics } = parseSrc(`
fn f() {
  val y = mut x
}
`);
  assert.ok(diagnostics.length > 0);
});

// ---------------------------------------------------------------------------
// C2.5 独立评审修复：B1 + M1–M7
// ---------------------------------------------------------------------------

// 台账 D111（围栏来源设计卡 R4 = A，用户 2026-11-14）：`mask` / `uncheck` 是词法块（next/00 §2.2 第 5 条“透明块”），块内移交对外层生效；
// C2.1～C2.5 时“克隆整栈、体内移交不外溢”是实现口径上的下近似（docs/log/2026-10-22_c2_1_ownership_slice.md），已随 Batch 1 退役。闭包体仍隔离（闭包在调用时才执行）
test("B1 块与闭包：mask / uncheck 块内移交外溢（D111），闭包内移交不外溢", () => {
  assert.deepEqual(
    check(`
struct Node { v: i64 }
fn take(own p: heap Node) {}
fn use(p: heap Node) {}
fn good(own p: heap Node) {
  mask [Sync] {
    take(own p)
  }
  use(p)
}
`),
    ["E0201_USE_AFTER_OWN"],
  );
  assert.deepEqual(
    check(`
struct Node { v: i64 }
fn take(own p: heap Node) {}
fn use(p: heap Node) {}
fn good(own p: heap Node) {
  uncheck (p) {
    take(own p)
  }
  use(p)
}
`),
    ["E0201_USE_AFTER_OWN"],
  );
  assert.deepEqual(
    check(`
struct Node { v: i64 }
fn take(own p: heap Node) {}
fn use(p: heap Node) {}
fn good(own p: heap Node) {
  val f: fn() -> void = fn[p]() {
    take(own p)
  }
  use(p)
}
`),
    [],
  );
});

test("B1 catch 汇合：catch 臂内 own 在汇合后是 Moved，不动则不报", () => {
  assert.deepEqual(
    check(`
struct Node { v: i64 }
fn take(own p: heap Node) {}
fn use(p: heap Node) {}
fn mayFail() -> i64! { return 0 }
fn bad(own p: heap Node) {
  mayFail() catch {
    take(own p)
  }
  use(p)
}
`),
    [E0201],
  );
  assert.deepEqual(
    check(`
struct Node { v: i64 }
fn use(p: heap Node) {}
fn mayFail() -> i64! { return 0 }
fn good(own p: heap Node) {
  mayFail() catch {
    use(p)
  }
  use(p)
}
`),
    [],
  );
});

test("M1 ?? return 的失败边消费不外溢，成功边一切照旧", () => {
  assert.deepEqual(
    check(`
struct Node { v: i64 }
fn use(p: heap Node) {}
fn good(own p: heap Node, own x: heap? Node) {
  val v: heap Node = (own x) ?? return p
  use(p)
}
`),
    [],
  );
  assert.deepEqual(
    check(`
struct Node { v: i64 }
fn bad(p: heap Node, x: i64?) {
  x ?? return p
}
`),
    [E0211],
  );
});

test("M1 ?? break/continue：成功边不消费，失败边快照进目标循环", () => {
  assert.deepEqual(
    check(`
struct Node { v: i64 }
fn use(p: heap Node) {}
fn good(flag: bool, own p: heap Node, x: i64?) {
  while flag {
    val v: i64 = x ?? break
    use(p)
  }
}
`),
    [],
  );
  assert.deepEqual(
    check(`
struct Node { v: i64 }
fn take(own p: heap Node) {}
fn bad(flag: bool, own p: heap Node, x: i64?) {
  while flag {
    take(own p)
    x ?? continue
  }
}
`),
    [E0201],
  );
});

test("M2 raise 是发散边：臂内 own 不污染落空路径；借用 raise 报 E0211", () => {
  assert.deepEqual(
    check(`
struct Node { v: i64 }
error Err { X }
fn take(own p: heap Node) {}
fn use(p: heap Node) {}
fn good(flag: bool, own p: heap Node) -> void ! Err {
  if flag {
    take(own p)
    raise Err.X
  }
  use(p)
}
`),
    [],
  );
  assert.deepEqual(
    check(`
struct Node { v: i64 }
fn bad(p: heap Node) {
  raise p
}
`),
    [E0211],
  );
});

test("M3 && / || 短路：右臂 own 走 branch 汇合，只读借用不报", () => {
  assert.deepEqual(
    check(`
struct Node { v: i64 }
fn take(own p: heap Node) -> bool { return true }
fn use(p: heap Node) {}
fn bad(flag: bool, own p: heap Node) {
  if flag && take(own p) {
  }
  use(p)
}
`),
    [E0201],
  );
  assert.deepEqual(
    check(`
struct Node { v: i64 }
fn take(own p: heap Node) -> bool { return true }
fn use(p: heap Node) {}
fn bad(flag: bool, own p: heap Node) {
  if flag && take(own p) {
    use(p)
  }
}
`),
    [E0201],
  );
  assert.deepEqual(
    check(`
struct Node { v: i64 }
fn pred(p: heap Node) -> bool { return true }
fn use(p: heap Node) {}
fn good(flag: bool, own p: heap Node) {
  if flag && pred(p) {
  }
  if flag || pred(p) {
  }
  use(p)
}
`),
    [],
  );
});

test("M4 调用返回类型进签名：val p = make() 之后可追踪移交", () => {
  assert.deepEqual(
    check(`
struct Node { v: i64 }
fn make() -> heap Node { return new heap Node { v: 0 } }
fn take(own p: heap Node) {}
fn use(p: heap Node) {}
fn bad() {
  val p: heap Node = make()
  take(own p)
  use(p)
}
`),
    [E0201],
  );
  assert.deepEqual(
    check(`
struct Node { v: i64 }
impl Node {
  fn next(self) -> heap Node { return new heap Node { v: 0 } }
}
fn take(own p: heap Node) {}
fn use(p: heap Node) {}
fn bad(own p: heap Node) {
  val q: heap Node = p.next()
  take(own q)
  use(q)
}
`),
    [E0201],
  );
  assert.deepEqual(
    check(`
import ext.{mystery, take2}
struct Node { v: i64 }
fn use(p: heap Node) {}
fn good() {
  val p: heap Node = mystery()
  take2(own p)
  use(p)
}
`),
    [],
  );
});

test("M5 标号跳转投递到目标循环：continue :outer 只报一条回边", () => {
  assert.deepEqual(
    check(`
struct Node { v: i64 }
fn take(own p: heap Node) {}
fn bad(flag2: bool, flag: bool, own p: heap Node) {
  :outer while flag {
    while flag2 {
      take(own p)
      continue :outer
    }
  }
}
`),
    [E0201],
  );
  assert.deepEqual(
    check(`
struct Node { v: i64 }
fn use(p: heap Node) {}
fn good(flag2: bool, flag: bool, own p: heap Node) {
  :outer while flag {
    if flag2 {
      break :outer
    }
    use(p)
  }
  use(p)
}
`),
    [],
  );
});

test("M6 |> 与调用同一套模态：own 要写出，mut 按形参合成", () => {
  assert.deepEqual(
    check(`
struct Node { v: i64 }
fn take(own p: heap Node) {}
fn use(p: heap Node) {}
fn bad(own p: heap Node) {
  p |> take()
  use(p)
}
`),
    [E0211],
  );
  assert.deepEqual(
    check(`
struct Node { v: i64 }
fn take(own p: heap Node) {}
fn use(p: heap Node) {}
fn bad(own p: heap Node) {
  own p |> take()
  use(p)
}
`),
    [E0201],
  );
  assert.deepEqual(
    check(`
struct Node { v: i64 }
fn read(p: heap Node) {}
fn use(p: heap Node) {}
fn good(own p: heap Node) {
  p |> read()
  use(p)
}
`),
    [],
  );
  assert.deepEqual(
    check(`
import ext.{mystery}
struct Node { v: i64 }
fn use(p: heap Node) {}
fn good(own p: heap Node) {
  p |> mystery()
  use(p)
}
`),
    [],
  );
  assert.deepEqual(
    check(`
struct Node { v: i64 }
fn edit(mut p: heap Node) {}
fn bad(p: heap Node) {
  p |> edit()
}
`),
    [E0106],
  );
  assert.deepEqual(
    check(`
struct Node { v: i64 }
fn make() -> heap Node { return new heap Node { v: 0 } }
fn edit(mut p: heap Node) {}
fn use(p: heap Node) {}
fn good() {
  var p: heap Node = make()
  p |> edit()
  use(p)
}
`),
    [],
  );
});

test("M7 enum / error 负载参与归类：UniqueMove 负载禁复制，平凡负载可复制，递归不死循环", () => {
  assert.deepEqual(
    check(`
struct Node { v: i64 }
enum Wrap { Box(heap Node), Empty }
fn bad(own w: Wrap) {
  val w2: Wrap = w
}
`),
    [E0211],
  );
  assert.deepEqual(
    check(`
enum E { A(i64), B }
fn use_e(e: E) {}
fn good(own e: E) {
  val e2: E = e
  use_e(e)
  use_e(e2)
}
`),
    [],
  );
  assert.deepEqual(
    check(`
enum A { Bx(B) }
struct B { a: A }
fn good(own x: A) {
  val y: A = x
}
`),
    [],
  );
});

test("seed_10 解析仍为零诊断，所有权检查不抛", () => {
  const files: string[] = [];
  const walkDir = (dir: string): void => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walkDir(p);
      else if (name.endsWith(".jn") || name.endsWith(".jni")) files.push(p);
    }
  };
  walkDir(seedRoot);
  assert.ok(files.length >= 20, `seed 文件过少：${files.length}`);
  let segments = 0;
  let semaCount = 0;
  const failures: string[] = [];
  for (const file of files) {
    const src = readFileSync(file, "utf8");
    const extracted = extractSegments(src, file);
    for (const seg of extracted.segments) {
      const lx = lex(seg.code, file);
      const pr = parseTokens(lx.tokens, file);
      const parseDiags = [...lx.diagnostics, ...pr.diagnostics];
      if (parseDiags.length > 0) {
        failures.push(`${file}#${seg.fenceKind}\n${parseDiags.map((d) => d.message).join("\n")}`);
        continue;
      }
      try {
        semaCount += checkModule(pr.file).length;
      } catch (e) {
        failures.push(`${file}#${seg.fenceKind} 检查器抛出 ${e instanceof Error ? e.message : String(e)}`);
      }
      segments += 1;
    }
  }
  assert.deepEqual(failures, [], failures.join("\n\n"));
  console.log(`  seed_10 冒烟：${segments} 段，语义诊断 ${semaCount} 条（本片不要求为零）`);
});

console.log(`\n${passed} passed`);

// C3.1 类型底座自检（节点类型 / isView / builtins / 借用绑定标记 / unknownSites）
await import("./type_tests.ts");

// C3.2 视图来源与逃逸自检（In / Place / local / temp 令牌、E0203 / E0205 / E0207）
await import("./view_tests.ts");

// C3.3 视图冻结与同根预约自检（E0202 / E0106 / E0201、for 冻结、窄化锁、两阶段预订）
await import("./freeze_tests.ts");

// D207：`&&` 链里 `is` 借用绑定冻结被测值的成对同构网格（core/02 §4.1 / §4.3）
await import("./and_chain_borrow_grid_tests.ts");

// C3.5 两层摘要产物化与 M2 剩余码自检（W0202 差分 / 契约注明 / E0212 / E0216 / E0219–E0221 / E0225 / E0226）
await import("./flow_summary_tests.ts");

// S2.1b-4 D56 类型身份按声明：效果推导按声明区分、typeid 随声明不随写法
await import("./type_identity_tests.ts");
await import("./pkg_identity_tests.ts");

// S2.2-2：`new handle` 产生 AllocHandle 推导事实（core/04 §5.1、next/05 §8）
await import("./handle_effect_tests.ts");

// S2.4-2：`gc_policy` CLI 覆盖、无清单单文件、入口无关性与多态递归截断保护（next/03 §13）
await import("./gc_policy_tests.ts");

// D133 析构点计入效果推导（T-20261112-dropeff-inference）：dropCalls / typeDropEff / MaybeMoved / 入口位置键 / FC-1
await import("./dropeff_tests.ts");

// S1.4c-1 内建类型、常量、方法与第四单一真值源自检（P-14 v5）
await import("../builtins/run_tests.ts");

// S1.4c-2 运算符重载、下标/区间切片与编译期类型反射算符自检（P-15 v3）
await import("../operators/run_tests.ts");

// S1.4c-3 std.mem 白盒内存原语、Eq/Ord/Hash 结构化自动合成与标量位/字节序自检（P-03 v3）
await import("../mem_and_traits/run_tests.ts");

// FFI-1 原生指针 raw/raw(mut)、块级 mask [Unsafe]/@unsafe_api、FfiSafe、Phantom<T> 与双后端探针
await import("../ffi/run_tests.ts");


test("32 位目标字长下全字面量下标表达式按 isize（i32）定向与越界/异类拦截", () => {
  const check32 = (src: string): string[] => {
    const { ast, diagnostics } = parseSrc(src);
    assert.deepEqual(diagnostics.map((d) => d.message), []);
    return [...new Set(checkModule(ast, [], null, null, false, undefined, 4).map((d) => d.code))];
  };
  assert.deepEqual(
    check32(`fn f() -> i64 {\n  val a: [4]i64 = [4]i64 { 1, 2, 3, 4 }\n  return a[0] + a[1 + 2]\n}\n`),
    [],
  );
  assert.deepEqual(
    check32(`fn f() -> i64 {\n  val a: [4]i64 = [4]i64 { 1, 2, 3, 4 }\n  return a[4294967296]\n}\n`),
    ["E0313_LITERAL_OUT_OF_RANGE"],
  );
  assert.deepEqual(
    check32(`fn f() -> i64 {\n  val a: [4]i64 = [4]i64 { 1, 2, 3, 4 }\n  return a[true && true]\n}\n`),
    ["E0345_TYPE_MISMATCH"],
  );
  assert.deepEqual(
    check32(`fn f() -> i64 {\n  val a: [4]i64 = [4]i64 { 1, 2, 3, 4 }\n  return a[1.5]\n}\n`),
    ["E0313_LITERAL_OUT_OF_RANGE", "E0345_TYPE_MISMATCH"],
  );
  assert.deepEqual(
    check32(`fn f() -> i64 {\n  val a: [4]i64 = [4]i64 { 1, 2, 3, 4 }\n  return a["hi"]\n}\n`),
    ["E0345_TYPE_MISMATCH"],
  );
});

// 结构设计卡 §5 FC-10：循环不动点重跑前要回滚检查器状态。OwnershipCtx（OwnershipFnCtx / OwnershipLedger / OwnershipState）与 FlowState
// 的每个可变成员字段必须在下面两张清单之一里，新增字段忘了归类（因而可能忘了回滚）或正则失配扫空时这条用例失败
test("FC-10 所有权检查器可变成员字段都已归入“回滚点覆盖 / 明确无需回滚”", () => {
  const ctxSrc = readFileSync(new URL("../../src/verify/ownership/context.ts", import.meta.url), "utf8");
  const flowSrc = readFileSync(new URL("../../src/verify/ownership/flow.ts", import.meta.url), "utf8");
  const extractInterfaceFields = (src: string, ifaceName: string): string[] => {
    const start = src.indexOf(`interface ${ifaceName} {`);
    assert.ok(start >= 0, `未找到 interface ${ifaceName}`);
    const open = src.indexOf("{", start);
    let depth = 0;
    let end = -1;
    for (let i = open; i < src.length; i++) {
      if (src[i] === "{") depth++;
      else if (src[i] === "}") {
        depth--;
        if (depth === 0) { end = i; break; }
      }
    }
    assert.ok(end > open, `未闭合 interface ${ifaceName}`);
    const body = src.slice(open + 1, end);
    const out: string[] = [];
    for (const m of body.matchAll(/^ {2}(?:readonly\s+)?([A-Za-z_]\w*)\s*:/gm)) out.push(m[1]!);
    return out;
  };
  const fields = new Set<string>([
    ...extractInterfaceFields(ctxSrc, "OwnershipFnCtx"),
    ...extractInterfaceFields(ctxSrc, "OwnershipLedger"),
    ...extractInterfaceFields(ctxSrc, "OwnershipState"),
    ...extractInterfaceFields(flowSrc, "FlowState"),
  ]);
  // 下限防静默假绿：fn 8 + ledger 7 + state 10 + FlowState 2 = 27
  assert.ok(fields.size >= 27, `扫描字段数异常偏少（预期 >= 27，实际 ${fields.size}）`);
  // loopRollbackPoint 记下并恢复的（含 dropLog / tmps；原 contractAccum 已消除为局部集）
  const covered = ["diagnostics", "unknownSites", "armOrg", "seqCounter", "stmtHooks", "stmtHookMarks", "frameScopeSeqs", "closureBoundary", "dropLog", "tmps"];
  // 明确无需回滚（理由见结构设计卡 §2.5 第 5 条）：栈与控制流由 checkLoop 自己还原；curImpl 只增并集；函数级字段（ctx.fn）只在 checkFn / 闭包出入口成对设定；
  // callReserve（withCallReserve）/ fences（围栏帧）/ refinedBoundsStack（@spin if 精化分支帧）进出成对保存恢复；impls 与 dropFacts 只在 checkFn 末尾写；gcViewReported 为跨度去重集（原 erasing 已消除为形参）
  const exempt = ["stack", "flow", "loops", "curImpl", "inDrop", "selfType", "curFn", "movedOutLocalArenas", "curRet", "curTypeParams", "viewParams",
    "legalRet", "callReserve", "fences", "refinedBoundsStack", "impls", "dropFacts", "gcViewReported"];
  const unclassified = [...fields].filter((f) => !covered.includes(f) && !exempt.includes(f));
  const stale = [...covered, ...exempt].filter((f) => !fields.has(f));
  assert.deepEqual(unclassified, []);
  assert.deepEqual(stale, []);
});

// P-30 切片 1/2（S3-Spin-1/2）：第一类静态/平台与普通泛型 @spin if 专项自检
passed += runSpinIfTests();
// P-30 切片 3（S3-Spin-3）：const fn / const {} 统一 ConstEval 引擎与 G-65 专项自检
passed += runConstFnTests();
// 前端重构 R2a：Phase 1/2 两阶段、CanonicalModule 唯一合并、Q5/Q8、R09、D513/D515 与 FC-6/FC-13 专项自检
passed += runCanonicalModuleTests();
// 前端重构前置单 R2p：ImplProviderTable 统一只读提供者解析表与 P1–P4 / 11 台账常驻回归锁
passed += runImplProviderTableTests();
