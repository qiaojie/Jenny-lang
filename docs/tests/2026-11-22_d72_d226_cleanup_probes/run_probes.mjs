// T-20261122-d72-d226-cleanup 独立验收留出探针（claude-acceptance，2026-11-22）
// 用法：node docs/tests/2026-11-22_d72_d226_cleanup_probes/run_probes.mjs <仓库根（导出副本）>
// 每个探针在系统临时目录里落成一个独立包目录，跑 `jenny check`（必要时加 `jenny run`），按期望核对退出码 / 诊断码 / 落点文件与行号。
// 不写仓库任何文件；跑完删除临时目录。`K*` 探针记录验收中发现的既有缺口（非本单引入），只报告现状、不计入失败。
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { spawnSync } from "node:child_process";

const root = resolve(process.argv[2] ?? ".");
const jenny = join(root, "compiler", "src", "jenny.ts");
const FENCE = "```";
const jni = (body) => `${FENCE}jenny_decl\n${body}\n${FENCE}\n`;
const TOML = (name, extra = "") => `[package]\nname = "${name}"\n${extra}`;

// 公共依赖夹具（单独 check 零诊断，是合法程序）：wrap 经方法调用 h.get() 返回借用视图，摘要须依赖已定型的 inst 才能求准
const HOLD_DEP = (mod) => `module ${mod}
pub struct Holder { pub s: str }
impl Holder { pub fn get(self) -> str { return self.s } }
pub fn wrap(h: Holder) -> str { return h.get() }
`;
const HOLD_BP = (mod) => `module ${mod}
pub struct Holder { pub s: str }
impl Holder { pub fn get(self) -> str }
pub fn wrap(h: Holder) -> str`;
const BAD_USE = (mod, imp, call, ty) => `module ${mod}
${imp}
fn bad() -> i64 {
  var buf: String = String.from_str("hello")
  val v: str = ${call}(${ty} { s: buf.as_str() })
  buf = String.from_str("x")
  return v.len()
}
`;
const GOOD_USE = (mod, imp, call, ty) => `module ${mod}
${imp}
fn good() -> i64 {
  var buf: String = String.from_str("hello")
  val v: str = ${call}(${ty} { s: buf.as_str() })
  val n: i64 = v.len()
  assert(n == 5)
  return n
}
`;

const probes = [
  // ---------------- D72：依赖实现定型后推导流摘要 ----------------
  {
    id: "H01", dim: "1 本地·D72", desc: "模块整体导入 + 模块限定调用 dep.wrap / 限定类型 dep.Holder：返回视图后改宿主须 E0202（bad.jn:6），恰 1 条",
    files: { "Tapestry.toml": TOML("demo"), "dep.jn": HOLD_DEP("demo.dep"), "bad.jn": BAD_USE("demo.bad", "import demo.dep", "dep.wrap", "dep.Holder") },
    entry: "bad.jn", expect: { exit: 1, codes: ["E0202_VIEW_INVALIDATION"], exactCount: 1, lines: [{ file: "bad.jn", line: 6 }] },
    unchecked: { fn: "bad", exit: 1 },
  },
  {
    id: "H02", dim: "1 本地·D72 正例", desc: "同上合法用法（不改宿主）：check 零诊断，run --fn good 通过（断言 len == 5）",
    files: { "Tapestry.toml": TOML("demo"), "dep.jn": HOLD_DEP("demo.dep"), "good.jn": GOOD_USE("demo.good", "import demo.dep", "dep.wrap", "dep.Holder") },
    entry: "good.jn", expect: { exit: 0 }, run: { fn: "good", exit: 0 },
  },
  {
    id: "H03", dim: "2 成员重导出·D72", desc: "外部包门面 mod.jni `pub import lib.inner.{Holder, wrap}` 成员重导出，调用方 import lib.{Holder, wrap} 后裸名调用：须 E0202，恰 1 条",
    files: { "Tapestry.toml": TOML("app", `\n[dependencies]\nlib = { path = "lib" }\n`),
      "lib/Tapestry.toml": TOML("lib"), "lib/mod.jni": jni(`module lib\n\npub import lib.inner.{Holder, wrap}`),
      "lib/inner.jn": HOLD_DEP("lib.inner"), "app.jn": BAD_USE("app", "import lib.{Holder, wrap}", "wrap", "Holder") },
    entry: "app.jn", expect: { exit: 1, codes: ["E0202_VIEW_INVALIDATION"], exactCount: 1, lines: [{ file: "app.jn", line: 6 }] },
  },
  {
    id: "H04", dim: "3 跨包模块限定·D72", desc: "[dependencies] 外部包 lib（配对 mod.jni / mod.jn）的 lib.wrap(lib.Holder{..})：须 E0202，恰 1 条",
    files: { "Tapestry.toml": TOML("app", `\n[dependencies]\nlib = { path = "lib" }\n`),
      "lib/Tapestry.toml": TOML("lib"), "lib/mod.jni": jni(HOLD_BP("lib")), "lib/mod.jn": HOLD_DEP("lib"),
      "app.jn": BAD_USE("app", "import lib", "lib.wrap", "lib.Holder") },
    entry: "app.jn", expect: { exit: 1, codes: ["E0202_VIEW_INVALIDATION"], exactCount: 1, lines: [{ file: "app.jn", line: 6 }] },
    unchecked: { fn: "bad", exit: 1 },
  },
  {
    id: "H04p", dim: "3 跨包模块限定·D72 正例", desc: "H04 同构正例（不改宿主）：check 零诊断，run --fn good 通过",
    files: { "Tapestry.toml": TOML("app", `\n[dependencies]\nlib = { path = "lib" }\n`),
      "lib/Tapestry.toml": TOML("lib"), "lib/mod.jni": jni(HOLD_BP("lib")), "lib/mod.jn": HOLD_DEP("lib"),
      "app.jn": GOOD_USE("app", "import lib", "lib.wrap", "lib.Holder") },
    entry: "app.jn", expect: { exit: 0 }, run: { fn: "good", exit: 0 },
  },
  {
    id: "H05", dim: "4 同名异源·D72", desc: "入口自有 struct Holder + fn wrap(h: Holder) -> i64（不返回视图）与依赖 dep.Holder / dep.wrap 同名：本地版改宿主合法、依赖版须 E0202，恰 1 条（pair.jn:14）",
    files: { "Tapestry.toml": TOML("demo"), "dep.jn": HOLD_DEP("demo.dep"),
      "pair.jn": `module demo.pair
import demo.dep
pub struct Holder { pub s: str }
fn wrap(h: Holder) -> i64 { return h.s.len() }
fn local_ok() -> i64 {
  var buf: String = String.from_str("hello")
  val n: i64 = wrap(Holder { s: buf.as_str() })
  buf = String.from_str("x")
  return n
}
fn dep_bad() -> i64 {
  var buf: String = String.from_str("hello")
  val v: str = dep.wrap(dep.Holder { s: buf.as_str() })
  buf = String.from_str("x")
  return v.len()
}
` },
    entry: "pair.jn", expect: { exit: 1, codes: ["E0202_VIEW_INVALIDATION"], exactCount: 1, lines: [{ file: "pair.jn", line: 14 }] },
  },
  {
    id: "H06", dim: "5 配对 .jni/.jn·D72", desc: "依赖为同包配对模块（dep.jni 声明、dep.jn 函数体），成员导入 {Holder, wrap}：须 E0202，恰 1 条",
    files: { "Tapestry.toml": TOML("demo"), "dep.jni": jni(HOLD_BP("demo.dep")), "dep.jn": HOLD_DEP("demo.dep"),
      "bad.jn": BAD_USE("demo.bad", "import demo.dep.{Holder, wrap}", "wrap", "Holder") },
    entry: "bad.jn", expect: { exit: 1, codes: ["E0202_VIEW_INVALIDATION"], exactCount: 1, lines: [{ file: "bad.jn", line: 6 }] },
  },
  {
    id: "H07", dim: "5 方法链·D72", desc: "依赖 wrap2 → h.get2() → self.get() 两级方法调用返回视图（依赖 inst 定型）：须 E0202，恰 1 条",
    files: { "Tapestry.toml": TOML("demo"),
      "dep.jn": HOLD_DEP("demo.dep") + `impl Holder { pub fn get2(self) -> str { return self.get() } }\npub fn wrap2(h: Holder) -> str { return h.get2() }\n`,
      "bad.jn": BAD_USE("demo.bad", "import demo.dep", "dep.wrap2", "dep.Holder") },
    entry: "bad.jn", expect: { exit: 1, codes: ["E0202_VIEW_INVALIDATION"], exactCount: 1, lines: [{ file: "bad.jn", line: 6 }] },
  },

  // ---------------- D226：导入闭包解析错透传 + 阻断级联 ----------------
  {
    id: "H08", dim: "2 成员导入 + 整体导入并存·D226", desc: "入口同时写 import case.a.{f} 与 import case.a，a.jni 语法错：恰 1 条 E0105 指向 a.jni:4，零级联",
    files: { "Tapestry.toml": TOML("case"),
      "a.jni": jni(`module case.a\n\npub fn f( -> i64\npub fn g() -> i64`),
      "a.jn": `module case.a\npub fn f() -> i64 { return 1 }\npub fn g() -> i64 { return 2 }\n`,
      "case.jn": `module case\nimport case.a.{f}\nimport case.a\nfn run() -> i64 { return f() + a.g() }\n` },
    entry: "case.jn", expect: { exit: 1, codes: ["E0105_JNI_PARSE_ERROR"], onlyCodes: true, exactCount: 1, lines: [{ file: "a.jni", line: 4 }] },
  },
  {
    id: "H09", dim: "3 门面 pub import 重导出·D226", desc: "app 只 import lib（门面 mod.jni pub import lib.inner），lib/inner.jn 语法错：须报 E0105 指向 inner.jn 并阻断",
    files: { "Tapestry.toml": TOML("app", `\n[dependencies]\nlib = { path = "lib" }\n`),
      "lib/Tapestry.toml": TOML("lib"),
      "lib/mod.jni": jni(`module lib\n\npub import lib.inner`),
      "lib/inner.jn": `module lib.inner\npub fn h() -> i64 {\n  return 1 +\n}\n`,
      "app.jn": `module app\nimport lib\nfn run() -> i64 { return lib.h() }\n` },
    entry: "app.jn", expect: { exit: 1, codes: ["E0105_JN_PARSE_ERROR"], onlyCodes: true, lines: [{ file: "lib/inner.jn", line: 4 }] },
  },
  {
    id: "H10", dim: "4 同名异源·D226 正例", desc: "本包 case.a 干净、依赖包 lib.a 破损但未被导入：import case.a 须零诊断",
    files: { "Tapestry.toml": TOML("case", `\n[dependencies]\nlib = { path = "lib" }\n`),
      "a.jn": `module case.a\npub fn ok() -> i64 { return 7 }\n`,
      "lib/Tapestry.toml": TOML("lib"), "lib/a.jni": jni(`module lib.a\npub fn ok( -> i64`),
      "case.jn": `module case\nimport case.a\nfn run() -> i64 { return a.ok() }\n` },
    entry: "case.jn", expect: { exit: 0 },
  },
  {
    id: "H11", dim: "4 同名异源·D226 反例", desc: "同构反向：import lib.a（破损）而本包 case.a 干净：须报 E0105 指向 lib/a.jni:3",
    files: { "Tapestry.toml": TOML("case", `\n[dependencies]\nlib = { path = "lib" }\n`),
      "a.jn": `module case.a\npub fn ok() -> i64 { return 7 }\n`,
      "lib/Tapestry.toml": TOML("lib"), "lib/a.jni": jni(`module lib.a\npub fn ok( -> i64`),
      "case.jn": `module case\nimport lib.a\nfn run() -> i64 { return a.ok() }\n` },
    entry: "case.jn", expect: { exit: 1, codes: ["E0105_JNI_PARSE_ERROR"], onlyCodes: true, lines: [{ file: "lib/a.jni", line: 3 }] },
  },
  {
    id: "H12", dim: "1 隔离·D226", desc: "破损模块只被未导入的兄弟模块 unused.jn 导入（unused -> bad），入口只导入 good：须零诊断",
    files: { "Tapestry.toml": TOML("case"),
      "good.jn": `module case.good\npub fn ok() -> i64 { return 5 }\n`,
      "unused.jn": `module case.unused\nimport case.bad\npub fn u() -> i64 { return bad.x() }\n`,
      "bad.jni": jni(`module case.bad\npub fn x( -> i64`),
      "case.jn": `module case\nimport case.good\nfn run() -> i64 { return good.ok() }\n` },
    entry: "case.jn", expect: { exit: 0 },
  },
  {
    id: "H13", dim: "5 module 头盲区 + 成员导入·D226", desc: "sub/a.jni 的 module 行损坏，入口用成员导入 import case.sub.a.{f}：须 E0105 指向 sub/a.jni，无 E0347 级联",
    files: { "Tapestry.toml": TOML("case"),
      "sub/a.jni": jni(`module case.sub.\npub fn f() -> i64`),
      "case.jn": `module case\nimport case.sub.a.{f}\nfn run() -> i64 { return f() }\n` },
    entry: "case.jn", expect: { exit: 1, codes: ["E0105_JNI_PARSE_ERROR"], onlyCodes: true, lines: [{ file: "sub/a.jni", line: 2 }] },
  },
  {
    id: "H14", dim: "5 词法错·D226", desc: "被导入 a.jn 有未闭合字符串（词法错，a.jni 干净）：须 E0105_JN_PARSE_ERROR 指向 a.jn:3",
    files: { "Tapestry.toml": TOML("case"),
      "a.jni": jni(`module case.a\npub fn s() -> str`),
      "a.jn": `module case.a\npub fn s() -> str {\n  return "oops\n}\n`,
      "case.jn": `module case\nimport case.a\nfn run() -> i64 { return a.s().len() }\n` },
    entry: "case.jn", expect: { exit: 1, codes: ["E0105_JN_PARSE_ERROR"], noCodes: ["E0347", "E0339", "E0515"], lines: [{ file: "a.jn", line: 3 }] },
  },
  {
    id: "H15", dim: "5 入口为 .jni·D226", desc: "直接 check 入口蓝图 case.jni（其 import case.b，b.jni 语法错）：须报 E0105 指向 b.jni:3",
    files: { "Tapestry.toml": TOML("case"),
      "b.jni": jni(`module case.b\npub fn y( -> i64`),
      "case.jni": jni(`module case\nimport case.b\npub fn run() -> i64`),
      "case.jn": `module case\nimport case.b\npub fn run() -> i64 { return b.y() }\n` },
    entry: "case.jni", expect: { exit: 1, codes: ["E0105_JNI_PARSE_ERROR"], lines: [{ file: "b.jni", line: 3 }] },
  },
  {
    id: "H16", dim: "3 多级传递·D226 跨包", desc: "app -> lib.a -> lib.b（依赖包内传递），lib/b.jn 语法错：须报 E0105 指向 lib/b.jn 并阻断",
    files: { "Tapestry.toml": TOML("app", `\n[dependencies]\nlib = { path = "lib" }\n`),
      "lib/Tapestry.toml": TOML("lib", `\n[modules]\na = { path = "a.jn", vis = "pub" }\n`),
      "lib/a.jn": `module lib.a\nimport lib.b\npub fn fa() -> i64 { return b.fb() }\n`,
      "lib/b.jn": `module lib.b\npub fn fb( -> i64 { return 1 }\n`,
      "app.jn": `module app\nimport lib.a\nfn run() -> i64 { return a.fa() }\n` },
    entry: "app.jn", expect: { exit: 1, codes: ["E0105_JN_PARSE_ERROR"], onlyCodes: true, lines: [{ file: "lib/b.jn", line: 2 }] },
  },

  // ---------------- 验收中发现的既有缺口（非本单引入，同文件即可复现） ----------------
  {
    id: "K01", dim: "既有缺口", known: true,
    desc: "临时结构体字面量经 ToDyn 擦除作实参、被调函数经 dyn 分派返回视图（via_dyn(Holder { s: buf.as_str() }) 后改 buf）：本应 E0202，现 check 放行，run --unchecked 报 UAF",
    files: { "Tapestry.toml": TOML("demo"),
      "local.jn": `module demo.local
pub struct Holder { pub s: str }
pub trait Tr { fn name(self) -> str }
impl Tr for Holder { pub fn name(self) -> str { return self.s } }
fn via_dyn(t: dyn Tr) -> str { return t.name() }
fn temp_dyn() -> i64 {
  var buf: String = String.from_str("hello")
  val v: str = via_dyn(Holder { s: buf.as_str() })
  buf = String.from_str("x")
  return v.len()
}
` },
    entry: "local.jn", expect: { exit: 1, codes: ["E0202_VIEW_INVALIDATION"] }, unchecked: { fn: "temp_dyn", exit: 1 },
  },
];

function runJenny(dir, args) {
  const r = spawnSync(process.execPath, [jenny, ...args], { cwd: dir, encoding: "utf8", timeout: 120_000 });
  return { exit: r.status, out: `${r.stdout ?? ""}${r.stderr ?? ""}` };
}

const codeRe = /\[(E\d{4}[A-Z0-9_]*|W\d{4}[A-Z0-9_]*)\]/g;
let failed = 0;
let known = 0;
const base = mkdtempSync(join(tmpdir(), "d72d226_probe_"));
try {
  for (const p of probes) {
    const dir = join(base, p.id);
    for (const [rel, content] of Object.entries(p.files)) {
      const fp = join(dir, rel);
      mkdirSync(dirname(fp), { recursive: true });
      writeFileSync(fp, content);
    }
    const chk = runJenny(dir, ["check", join(dir, p.entry)]);
    const codes = [...chk.out.matchAll(codeRe)].map((m) => m[1]);
    const problems = [];
    if (chk.exit !== p.expect.exit) problems.push(`check 退出码 ${chk.exit} ≠ ${p.expect.exit}`);
    for (const c of p.expect.codes ?? []) if (!codes.some((x) => x.startsWith(c))) problems.push(`缺 ${c}`);
    for (const c of p.expect.noCodes ?? []) if (codes.some((x) => x.startsWith(c))) problems.push(`多出 ${c}`);
    if (p.expect.onlyCodes) {
      const extra = codes.filter((x) => !(p.expect.codes ?? []).some((c) => x.startsWith(c)));
      if (extra.length > 0) problems.push(`多出级联码 ${extra.join(",")}`);
    }
    if (p.expect.exactCount !== undefined && codes.length !== p.expect.exactCount) problems.push(`诊断条数 ${codes.length} ≠ ${p.expect.exactCount}`);
    for (const l of p.expect.lines ?? []) {
      const needle = `${join(dir, l.file)}:${l.line}:`;
      if (!chk.out.includes(needle)) problems.push(`未见落点 ${l.file}:${l.line}`);
    }
    let runNote = "";
    if (p.run !== undefined) {
      const rr = runJenny(dir, ["run", join(dir, p.entry), "--fn", p.run.fn]);
      runNote += ` | run --fn ${p.run.fn} 退出码 ${rr.exit}`;
      if (rr.exit !== p.run.exit) problems.push(`run 退出码 ${rr.exit} ≠ ${p.run.exit}：${rr.out.trim().split("\n").slice(-2).join(" / ")}`);
    }
    if (p.unchecked !== undefined) {
      // 反例真实性：绕过检查器送进 jrt，确认运行期确有违例（被拒的程序不是误报）
      const rr = runJenny(dir, ["run", join(dir, p.entry), "--fn", p.unchecked.fn, "--unchecked"]);
      runNote += ` | run --unchecked --fn ${p.unchecked.fn} 退出码 ${rr.exit}（${rr.out.trim().split("\n")[0]}）`;
      if (rr.exit !== p.unchecked.exit) problems.push(`run --unchecked 退出码 ${rr.exit} ≠ ${p.unchecked.exit}`);
    }
    // D226 一致性：check 拒绝的破损依赖，run 也必须拒绝
    if (/^H(0[89]|1\d)$/.test(p.id) && p.expect.exit === 1) {
      const rr = runJenny(dir, ["run", join(dir, p.entry)]);
      runNote += ` | run 退出码 ${rr.exit}`;
      if (rr.exit !== 1) problems.push(`run 未拒绝（退出码 ${rr.exit}）`);
    }
    const ok = problems.length === 0;
    if (p.known) known++;
    else if (!ok) failed++;
    const tag = p.known ? (ok ? "FIXED?" : "KNOWN-GAP") : ok ? "PASS" : "FAIL";
    console.log(`${tag} ${p.id} [${p.dim}] ${p.desc}`);
    console.log(`     check 退出码 ${chk.exit}，诊断码 [${codes.join(", ")}]${runNote}`);
    if (!ok) {
      console.log(`     与期望不符：${problems.join("；")}`);
      if (!p.known) console.log(chk.out.trim().split("\n").map((s) => `       | ${s}`).join("\n"));
    }
  }
} finally {
  rmSync(base, { recursive: true, force: true });
}
console.log(`\n合计 ${probes.length} 个探针（其中既有缺口记录 ${known} 个，不计入失败），失败 ${failed} 个`);
process.exit(failed === 0 ? 0 : 1);
