// D287 + D164 验收留出探针（claude-acceptance，2026-11-26）
// 用法：node run_probes.mjs <仓库根（含 compiler/src/jenny.ts）> [--base=<基线仓库根>] [--only=H01,H02] [--quiet]
// 每格在 /tmp 生成一个目录单元（Tapestry.toml + 模块 a / b + 本格文件），对入口跑 `jenny.ts check`，
// 比对诊断码集合（去重）与期望；期望零诊断且标 run 的格再跑 `jenny.ts run`，要求 test 断言全过。
// 给 --base 时同时记录基线结论（只记录、不计分）。不改仓库任何文件。
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";

const root = process.argv[2];
if (!root) { console.error("需要仓库根路径"); process.exit(2); }
const base = (process.argv.find((a) => a.startsWith("--base=")) ?? "").slice(7);
const only = (process.argv.find((a) => a.startsWith("--only=")) ?? "").slice(7).split(",").filter(Boolean);
const quiet = process.argv.includes("--quiet");

const LIB_A = `module case.a

pub type Cb = heap fn(i64) -> i64
pub type P = (u8, u8)
pub const K: u8 = 1

pub struct Rn {
  pub pub_cb: heap fn(i64) -> i64,
  pub v: i64,
}

pub fn twice(x: i64) -> i64 { return x * 2 }
pub fn take(own f: heap fn() -> i64) -> i64 { return f() }
pub fn mk(k: i64) -> heap fn() -> i64 { return new heap fn[copy k]() -> i64 { return k + 1 } }
pub fn mkp() -> P { return (1, 2) }
`;
const LIB_B = `module case.b

pub type P = (u16, u16)
`;
const TOML = `[package]\nname = "case"\n`;

const C = [];
/** id、对应条目、维度、期望码（空=零诊断）、case.jn 正文、是否 run、额外文件、文件头、入口 */
const add = (id, item, dim, expect, body, run = false, extra = {}, head = "module case\nimport case.a\nimport case.b\n", entry = "case.jn") =>
  C.push({ id, item, dim, expect, body, run, extra, head, entry });

// ======================= D287：调用已 drop / 已移交的可调用值 =======================
add("H01", "D287", "1 本地·括号包裹被调 (cb)()", ["E0201"], `
fn f(k: i64) -> i64 {
  val cb: heap fn() -> i64 = new heap fn[copy k]() -> i64 { return k }
  drop cb
  return (cb)()
}`);
add("H02", "D287", "1 本地·泛型 own 形参 drop 后调用", ["E0201"], `
fn apply<T>(own g: heap fn(T) -> T, x: T) -> T {
  drop g
  return g(x)
}`);
add("H03", "D287", "1 本地·闭包体内 own 捕获后 drop 再调", ["E0201"], `
fn f(k: i64) -> i64 {
  val cb: heap fn() -> i64 = new heap fn[copy k]() -> i64 { return k }
  val outer: heap fn() -> i64 = new heap fn[own cb]() -> i64 {
    drop cb
    return cb()
  }
  return outer()
}`);
add("H04", "D287", "1 本地·正例（循环内调用后 drop 返回、先调后 own 交出、三层嵌套只读调用）", [], `
fn eat(own g: heap fn(i64) -> i64) -> i64 { return 100 }
fn loop_then_drop(k: i64, n: i64) -> i64 {
  val cb: heap fn() -> i64 = new heap fn[copy k]() -> i64 { return k }
  var i: i64 = 0
  var s: i64 = 0
  while i < n {
    s += cb()
    if i == 3 {
      drop cb
      return s
    }
    i += 1
  }
  return s
}
fn call_then_give(k: i64) -> i64 {
  val cb: heap fn(i64) -> i64 = new heap fn[copy k](x: i64) -> i64 { return x + k }
  return cb(1) + eat(own cb)
}
fn nested(k: i64) -> i64 {
  val cb: heap fn(i64) -> i64 = new heap fn[copy k](x: i64) -> i64 { return x + k }
  return cb(cb(cb(1)))
}
test "d287 positive" {
  assert(loop_then_drop(5, 10) == 20)
  assert(loop_then_drop(5, 2) == 10)
  assert(call_then_give(3) == 104)
  assert(nested(2) == 7)
}`, true);
add("H05", "D287", "1 本地·先 own 交出再调（同一表达式先后顺序）", ["E0201"], `
fn eat(own g: heap fn(i64) -> i64) -> i64 { return 0 }
fn f(k: i64) -> i64 {
  val cb: heap fn(i64) -> i64 = new heap fn[copy k](x: i64) -> i64 { return x + k }
  return eat(own cb) + cb(1)
}`);
add("H06", "D287", "1 本地·字段被调者同调用 mut 宿主", ["E0106"], `
struct H { f: heap fn(i64) -> i64, v: i64 }
fn bump(mut h: H) -> i64 {
  h.v += 1
  return h.v
}
fn g(mut h: H) -> i64 { return h.f(bump(mut h)) }`);
add("H07", "D287", "2 类型别名标注的 heap fn drop 后调用", ["E0201"], `
type Lc = heap fn() -> i64
fn f(k: i64) -> i64 {
  val cb: Lc = new heap fn[copy k]() -> i64 { return k }
  drop cb
  return cb()
}`);
add("H08", "D287", "2 成员导入的 heap fn 别名作 own 形参类型，drop 后调用", ["E0201"], `
fn f(own cb: Cb) -> i64 {
  drop cb
  return cb(1)
}`, false, {}, "module case\nimport case.a.{Cb}\n");
add("H09", "D287", "2 成员导入的顶层函数被调（嵌套）不误报", [], `
fn f() -> i64 { return twice(twice(twice(1))) }
test "import call" { assert(f() == 8) }`, true, {}, "module case\nimport case.a.{twice}\n");
add("H10", "D287", "3 模块限定函数 own 交出后再调", ["E0201"], `
fn f(k: i64) -> i64 {
  val cb: heap fn() -> i64 = new heap fn[copy k]() -> i64 { return k }
  val r: i64 = a.take(own cb)
  return r + cb()
}`);
add("H11", "D287", "3 模块限定工厂返回值绑定后调用与限定函数嵌套调用（正例）", [], `
fn f(k: i64) -> i64 {
  val c: heap fn() -> i64 = a.mk(k)
  return c() + a.twice(a.twice(1))
}
test "qualified call" { assert(f(3) == 8) }`, true);
add("H12", "D287", "3 模块限定结构体宿主 drop 后调字段闭包（基线已报，锁回归）", ["E0201"], `
fn f(own h: a.Rn) -> i64 {
  drop h
  return h.pub_cb(1)
}`);
add("H13", "D287", "4 同名异源：局部 twice drop 后调用模块限定 a.twice（零诊断）", [], `
fn f(k: i64) -> i64 {
  val twice: heap fn(i64) -> i64 = new heap fn[copy k](x: i64) -> i64 { return x + k }
  drop twice
  return a.twice(k)
}
test "same name" { assert(f(4) == 8) }`, true);
add("H14", "D287", "4 同名异源：局部 twice drop 后直接调 twice()", ["E0201"], `
fn f(k: i64) -> i64 {
  val twice: heap fn(i64) -> i64 = new heap fn[copy k](x: i64) -> i64 { return x + k }
  drop twice
  return twice(k) + a.twice(k)
}`);
add("H15", "D287", "4 改名对照（结论须与 H14 一致）", ["E0201"], `
fn f(k: i64) -> i64 {
  val tw2: heap fn(i64) -> i64 = new heap fn[copy k](x: i64) -> i64 { return x + k }
  drop tw2
  return tw2(k) + a.twice(k)
}`);
add("H16", "D287", "4 兄弟分支各自同名局部：一侧 drop，另一侧调用（零诊断）", [], `
fn f(k: i64, c: bool) -> i64 {
  if c {
    val cb: heap fn() -> i64 = new heap fn[copy k]() -> i64 { return k }
    drop cb
    return 0
  } else {
    val cb: heap fn() -> i64 = new heap fn[copy k]() -> i64 { return k + 1 }
    return cb()
  }
}
test "sibling" {
  assert(f(1, true) == 0)
  assert(f(1, false) == 2)
}`, true);
add("H17", "D287", "5 .jni 声明 own heap fn 形参、.jn 实现 drop 后调用", ["E0201"], `
pub fn run(own cb: heap fn() -> i64) -> i64 {
  drop cb
  return cb()
}`, false, { "case.jni": "```jenny_decl\nmodule case\n\npub fn run(own cb: heap fn() -> i64) -> i64\n```\n" }, "module case\n");
add("H18", "D287", "5 .jni/.jn 配对 impl 方法：own 形参 heap fn 移交后再调", ["E0201"], `
pub struct W { pub v: i64 }
fn sink(own g: heap fn() -> i64) {}
impl W {
  pub fn go(self, own cb: heap fn() -> i64) -> i64 {
    sink(own cb)
    return cb() + self.v
  }
}`, false, { "case.jni": "```jenny_decl\nmodule case\n\npub struct W { pub v: i64 }\nimpl W {\n  pub fn go(self, own cb: heap fn() -> i64) -> i64\n}\n```\n" }, "module case\n");

// ======================= D164：字面量元组（及同根因字面量）作比较操作数 =======================
add("H20", "D164", "1 本地·同根因扩面：标量 / 数组字面量有序比较（jrt 断言真值）", [], `
fn f1() -> bool { return false < true }
fn f2() -> bool { return "a" < "b" }
fn f3() -> bool { return 'b' < 'a' }
fn f4() -> bool { return [1, 2] < [1, 3] }
test "scalar lit ord" {
  assert(f1())
  assert(f2())
  assert(!f3())
  assert(f4())
}`, true);
add("H21", "D164", "1 本地·负数 / 极值 / 算术分量 / 括号分量 / 可空对侧 / 调用返回值对侧（jrt 断言真值）", [], `
fn mk() -> (i64, i64) { return (1, 2) }
fn g1() -> bool { return (-1, 2) < (0, 0) }
fn g2() -> bool { return (9223372036854775807, 0) > (-9223372036854775807, 1) }
fn g3() -> bool { return (1 + 1, 2) == (2, 2) }
fn g4(x: u8) -> bool { return (x + 1, 2) == (2, 2) }
fn g5() -> bool { return (1, (2)) == (1, 2) }
fn g6(t: (i64, i64)?) -> bool { return t == (1, 2) }
fn g7() -> bool { return mk() < (1, 3) }
fn g8() -> bool { return (true, "b") >= (true, "a") }
fn g9(x: u8) -> bool { return (x, 255) > (x, 254) }
test "lit tuple values" {
  assert(g1())
  assert(g2())
  assert(g3())
  assert(g4(1))
  assert(!g4(2))
  assert(g5())
  assert(g6((1, 2)))
  assert(!g6(null))
  assert(!g6((1, 3)))
  assert(g7())
  assert(g8())
  assert(g9(3))
}`, true);
add("H22", "D164", "1 本地·标量无约束字面量仍报 E0312（Q1 只放宽元组）", ["E0312"], `
fn f() -> bool { return 1 < 2 }`);
add("H23", "D164", "1 本地·嵌套元组分量无约束 null 失败关闭", ["E0312"], `
fn f() -> bool { return ((null, 1), 2) == ((null, 1), 2) }`);
add("H24", "D164", "1 本地·泛型 T: Eq 分量：字面量元组与带类型绑定同结论（只有各 2 处既有 E0211 隐式移入元组，无 E0339/E0348）", ["E0211"], `
fn f<T: Eq>(own x: T, own y: T) -> bool { return (x, 1) == (y, 1) }
fn g<T: Eq>(own x: T, own y: T) -> bool {
  val p: (T, i64) = (x, 1)
  val q: (T, i64) = (y, 1)
  return p == q
}`);
add("H25", "D164", "1 本地·泛型 T 无约束分量：字面量元组与带类型绑定都报 E0339（另有同 H24 的既有 E0211）", ["E0211", "E0339"], `
fn f<T>(own x: T, own y: T) -> bool { return (x, 1) == (y, 1) }
fn g<T>(own x: T, own y: T) -> bool {
  val p: (T, i64) = (x, 1)
  val q: (T, i64) = (y, 1)
  return p == q
}`);
add("H26", "D164", "2 本地类型别名对侧：窄整型按别名定型（jrt）", [], `
type Pr = (u8, u16)
fn f(p: Pr) -> bool { return p < (1, 300) }
fn g(p: Pr) -> bool { return (1, 300) == p }
test "alias" {
  assert(f((1, 2)))
  assert(g((1, 300)))
}`, true);
add("H27", "D164", "2 本地类型别名对侧：分量越界 E0313", ["E0313"], `
type Pr = (u8, u16)
fn f(p: Pr) -> bool { return p == (1, 70000) }`);
add("H28", "D164", "2 成员导入别名对侧：按 a.P=(u8,u8) 越界 E0313", ["E0313"], `
fn f(x: P) -> bool { return x == (1, 300) }`, false, {}, "module case\nimport case.a.{P}\n");
add("H28b", "D164", "2 成员导入别名与常量对侧（jrt）", [], `
fn f(x: P) -> bool { return (K, 2) < x }
test "member import" { assert(f((1, 3))) }`, true, {}, "module case\nimport case.a.{P, K}\n");
add("H29", "D164", "3 模块限定类型 / 调用返回对侧（jrt）", [], `
fn f(x: a.P) -> bool { return (1, 2) < x }
fn g() -> bool { return a.mkp() == (1, 2) }
test "qualified" {
  assert(f((1, 3)))
  assert(g())
}`, true);
add("H29b", "D164", "3 模块限定常量分量 (a.K, 1) 按 u8 定型（只 check；jrt 不支持 a.K 属基线既有，另登台账）", [], `
fn h() -> bool { return (a.K, 1) == (1, 1) }`);
add("H30", "D164", "3 模块限定类型对侧越界 E0313", ["E0313"], `
fn f(x: a.P) -> bool { return x == (256, 0) }`);
add("H31", "D164", "4 同名异源：b.P=(u16,u16) 对侧 (300, 1) 零诊断", [], `
fn f(x: b.P) -> bool { return x == (300, 1) }
test "b.P" { assert(f((300, 1))) }`, true);
add("H32", "D164", "4 同名异源：a.P=(u8,u8) 对侧 (300, 1) 报 E0313（与 H31 区分来源）", ["E0313"], `
fn f(x: a.P) -> bool { return x == (300, 1) }`);
add("H33", "D164", "4 局部同名别名 P 遮蔽导入名之外的本地定义（本地 P=(u16,u16)）零诊断", [], `
type P = (u16, u16)
fn f(x: P) -> bool { return x == (300, 1) }
test "local P" { assert(f((300, 1))) }`, true);
add("H34", "D164", "5 .jni requires 契约与 jenny_test 围栏中的字面量元组有序比较（入口 .jni，run）", [], `
fn run(x: u8) -> bool { return (x, 1) < (10, 1) }`, true, {
  "case.jni": "```jenny_decl\nmodule case\n\npub fn run(x: u8) -> bool\n  requires (x, 1) < (10, 1)\n```\n\n```jenny_test\nrun(3) => true\n(1, 2) < (1, 3) => true\n((1, true), \"a\") == ((1, true), \"a\") => true\n```\n",
}, "module case\n", "case.jni");
add("H35", "D164", "5 .jni/.jn 配对 impl 方法与闭包体内字面量元组比较（jrt）", [], `
pub struct S { pub a: u8 }
impl S {
  pub fn lt(self, o: S) -> bool { return (self.a, 1) < (o.a, 1) }
}
fn clo(k: u8) -> bool {
  val c: heap fn() -> bool = new heap fn[copy k]() -> bool { return (k, 2) >= (1, 2) }
  return c()
}
test "impl closure" {
  assert(S { a: 1 }.lt(S { a: 2 }))
  assert(clo(1))
  assert(!clo(0))
}`, true, { "case.jni": "```jenny_decl\nmodule case\n\npub struct S { pub a: u8 }\nimpl S {\n  pub fn lt(self, o: S) -> bool\n}\n```\n" }, "module case\n");

function runOne(r, c) {
  const dir = mkdtempSync(join(tmpdir(), `d287probe_${c.id}_`));
  const files = { "Tapestry.toml": TOML, "a.jn": LIB_A, "b.jn": LIB_B, "case.jn": `${c.head}${c.body}\n`, ...c.extra };
  for (const [p, txt] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, p)), { recursive: true });
    writeFileSync(join(dir, p), txt);
  }
  const ck = spawnSync("node", [join(r, "compiler/src/jenny.ts"), "check", join(dir, c.entry)], { encoding: "utf8" });
  const out = (ck.stdout ?? "") + (ck.stderr ?? "");
  const crash = /内部错误|TyCoverageError|at .*\.ts:\d+/.test(out);
  const codes = [...new Set([...out.matchAll(/\[([EW]\d{4})_[A-Z0-9_]+\]/g)].map((m) => m[1]))].sort();
  let runRes = "";
  if (c.run && codes.length === 0 && !crash) {
    const rr = spawnSync("node", [join(r, "compiler/src/jenny.ts"), "run", join(dir, c.entry)], { encoding: "utf8" });
    const ro = (rr.stdout ?? "") + (rr.stderr ?? "");
    const m = ro.match(/run：(\d+) 项，通过 (\d+)，未通过 (\d+)/);
    runRes = m && m[3] === "0" && Number(m[2]) > 0 ? `run ${m[2]}/${m[1]}` : `run 失败：${(ro.split("\n").filter((l) => /✗|未通过|violation|illtyped|Error/.test(l)).slice(0, 3).join(" | ")) || ro.slice(-200)}`;
  }
  rmSync(dir, { recursive: true, force: true });
  return { out, crash, codes, runRes };
}

let pass = 0, fail = 0;
const rows = [];
for (const c of C) {
  if (only.length && !only.includes(c.id)) continue;
  const cur = runOne(root, c);
  const exp = [...c.expect].sort();
  const ok = !cur.crash && cur.codes.join(",") === exp.join(",") && (!c.run || exp.length > 0 || /^run \d/.test(cur.runRes));
  ok ? pass++ : fail++;
  const curS = cur.crash ? "崩溃" : `{${cur.codes.join(",") || "-"}}${cur.runRes ? " " + cur.runRes : ""}`;
  let baseS = "";
  if (base) { const b = runOne(base, c); baseS = ` ｜ 基线 ${b.crash ? "崩溃" : `{${b.codes.join(",") || "-"}}${b.runRes ? " " + b.runRes : ""}`}`; }
  rows.push(`${ok ? "✅" : "❌"} ${c.id} [${c.item} · ${c.dim}] 期望 {${exp.join(",") || "-"}} 实测 ${curS}${baseS}`);
  if (!ok && !quiet) rows.push(cur.out.split("\n").filter((l) => /\[[EW]\d{4}|error|Error|内部/.test(l)).slice(0, 6).map((l) => "     " + l).join("\n"));
}
console.log(rows.join("\n"));
console.log(`合计：符合 ${pass}，不符 ${fail}`);
process.exit(fail ? 1 : 0);
