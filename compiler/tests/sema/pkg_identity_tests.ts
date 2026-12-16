// 跨包模块身份（S2.1c T3b，台账 D60，设计 docs/plan/archive/s2_1c_t3_pkg_identity_design.md v2.2）的黑盒探针：
//   每个探针在临时目录里搭一个多包工程，经 `jenny check` / `jenny run` 的真实入口跑，断言诊断码集合或运行结果。
//   覆盖设计 §1.2 的实测探针（P1a_bogus、P1b、P1d、P3a、P3c、P4a/b/c、P5）和 §6.2 的 8 组配对同构探针。
//   控制组（两依赖包内部 module 不同名）与碰撞组（同名 `module json`、同名类型 / 函数 / 错误）结论必须一致。

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { computeTypeId64, fnv1a32 } from "../../src/sema/type_id.ts";
import { runJennyInProcess } from "../cli_inproc.ts";
import { splitPairedFixture } from "../test_jni_stub.ts";

const COMPILER_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

function test(name: string, fn: () => void): void {
  try {
    fn();
    console.log(`ok ${name}`);
  } catch (err) {
    console.error(`FAIL ${name}`);
    console.error(err);
    process.exitCode = 1;
  }
}

/** 在临时目录里按 `{相对路径: 内容}` 搭工程（自动按 R05 §1 Q4/Q6 为未显式提供 .jni 的 .jn 拆分 .jni 存根），跑 fn，再删 */
function withProject(files: Record<string, string>, fn: (dir: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), "jenny-t3b-"));
  try {
    const fileSet = new Set(Object.keys(files));
    for (const [rel, text] of Object.entries(files)) {
      const p = join(dir, rel);
      mkdirSync(dirname(p), { recursive: true });
      if (rel.endsWith(".jn")) {
        const jniRel = rel.replace(/\.jn$/, ".jni");
        if (!fileSet.has(jniRel)) {
          const split = splitPairedFixture(text, rel);
          if (split.jni !== null) {
            writeFileSync(join(dir, jniRel), split.jni);
            writeFileSync(p, split.jn);
            continue;
          }
        }
      }
      writeFileSync(p, text);
    }
    fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function jenny(args: string[]): { status: number; out: string } {
  const r = runJennyInProcess(args, { cwd: COMPILER_DIR });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
}

/** `jenny check` 的错误码集合（去重、排序） */
function checkCodes(entry: string): { codes: string[]; out: string } {
  const r = jenny(["check", entry]);
  const codes = [...new Set([...r.out.matchAll(/\[(E\d{4})_/g)].map((m) => m[1]!))].sort();
  return { codes, out: r.out };
}

/** `jenny run --fn main` 是否通过（先 check，再执行） */
function runMain(entry: string): { ok: boolean; out: string } {
  const r = jenny(["run", entry, "--fn", "main"]);
  return { ok: r.status === 0 && /✓ main：pass/.test(r.out), out: r.out };
}

const ACME = `module json
pub struct Value { pub a: i64 }
pub fn parse() -> Value { return Value { a: 42 } }
pub fn consume(v: Value) -> i64 { return v.a }
`;
const SIMD = `module json
pub struct Value { pub b: bool }
pub fn parse() -> Value { return Value { b: true } }
pub fn consume(v: Value) -> i64 { if v.b { return 7 } return 0 }
`;
const toml = (name: string, deps: Record<string, string> = {}, extra = ""): string =>
  `[package]\nname = "${name}"\n${extra}\n[dependencies]\n${Object.entries(deps).map(([k, p]) => `${k} = { path = "${p}" }`).join("\n")}\n`;

// ---------------------------------------------------------------------------
// Batch 1：包目录隔离、局部别名、同包重名 / 别名冲突
// ---------------------------------------------------------------------------

test("P1a_bogus 已装载的路径依赖设了局部别名：调不存在的函数报 E0347，不再当成未装载外部包放行", () => {
  withProject({
    "Tapestry.toml": toml("@test/app", { acme_json: "./deps/acme" }),
    "deps/acme/Tapestry.toml": toml("@acme/json"),
    "deps/acme/mod.jn": ACME,
    "mod.jn": `module app\nimport acme_json\npub fn main() -> i64 {\n  val x: i64 = acme_json.nonexistent_fn(123, true)\n  return x\n}\n`,
  }, (d) => {
    assert.deepEqual(checkCodes(join(d, "mod.jn")).codes, ["E0347"]);
  });
});

test("P3a 传递依赖越权：app -> mid -> leaf，app 没声明 leaf，`import leaf` 报 E0347", () => {
  withProject({
    "Tapestry.toml": toml("app", { mid: "./deps/mid" }),
    "deps/mid/Tapestry.toml": toml("mid", { leaf: "../leaf" }),
    "deps/mid/mod.jn": `module mid\nimport leaf\npub fn m() -> i64 { return leaf.secret() }\n`,
    "deps/leaf/Tapestry.toml": toml("leaf"),
    "deps/leaf/mod.jn": `module leaf\npub fn secret() -> i64 { return 7 }\n`,
    "mod.jn": `module app\nimport mid\nimport leaf\npub fn main() -> i64 { return leaf.secret() + mid.m() }\n`,
  }, (d) => {
    const { codes, out } = checkCodes(join(d, "mod.jn"));
    assert.deepEqual(codes, ["E0347"], out);
  });
});

test("P3a 对照：app 自己声明 leaf 后同样的导入通过（控制组）", () => {
  withProject({
    "Tapestry.toml": toml("app", { mid: "./deps/mid", leaf: "./deps/leaf" }),
    "deps/mid/Tapestry.toml": toml("mid", { leaf: "../leaf" }),
    "deps/mid/mod.jn": `module mid\nimport leaf\npub fn m() -> i64 { return leaf.secret() }\n`,
    "deps/leaf/Tapestry.toml": toml("leaf"),
    "deps/leaf/mod.jn": `module leaf\npub fn secret() -> i64 { return 7 }\n`,
    "mod.jn": `module app\nimport mid\nimport leaf\npub fn main() -> i64 { return leaf.secret() + mid.m() }\n`,
  }, (d) => {
    assert.deepEqual(checkCodes(join(d, "mod.jn")).codes, []);
  });
});

test("P3c 绕过局部别名：只声明 acme_json，`import json` 报 E0347", () => {
  withProject({
    "Tapestry.toml": toml("app", { acme_json: "./deps/acme" }),
    "deps/acme/Tapestry.toml": toml("@acme/json"),
    "deps/acme/mod.jn": ACME,
    "mod.jn": `module app\nimport json\npub fn main() -> i64 {\n  val v: json.Value = json.parse()\n  return v.a\n}\n`,
  }, (d) => {
    assert.deepEqual(checkCodes(join(d, "mod.jn")).codes, ["E0347"]);
  });
});

test("P4a 同包两个文件声明同一 module 路径：E0501", () => {
  withProject({
    "Tapestry.toml": toml("app"),
    "a1.jn": `module app.dup\npub fn one() -> i64 { return 1 }\n`,
    "a2.jn": `module app.dup\npub fn two() -> i64 { return 2 }\n`,
    "mod.jn": `module app\nimport app.dup\npub fn main() -> i64 { return dup.one() }\n`,
  }, (d) => {
    const { codes, out } = checkCodes(join(d, "mod.jn"));
    assert.ok(codes.includes("E0501"), out);
  });
});

test("P4b [modules] 重复键：E0514", () => {
  withProject({
    "Tapestry.toml": `[package]\nname = "app"\n\n[modules]\n"dup" = "src_a"\n"dup" = "src_b"\n`,
    "src_a.jn": `module app.dup\npub fn one() -> i64 { return 1 }\n`,
    "src_b.jn": `module app.dup2\npub fn two() -> i64 { return 2 }\n`,
    "mod.jn": `module app\npub fn main() -> i64 { return 1 }\n`,
  }, (d) => {
    const { codes, out } = checkCodes(join(d, "mod.jn"));
    assert.ok(codes.includes("E0514"), out);
  });
});

test("P4c 配对的 .jni 与 .jn 顶部 module 不一致：E0501", () => {
  withProject({
    "Tapestry.toml": toml("app"),
    "sub.jni": "```jenny_decl\nmodule app.sub\npub fn f() -> i64\n```\n",
    "sub.jn": `module app.other\npub fn f() -> i64 { return 1 }\n`,
    "mod.jn": `module app\nimport app.sub\npub fn main() -> i64 { return sub.f() }\n`,
  }, (d) => {
    const { codes, out } = checkCodes(join(d, "mod.jn"));
    assert.ok(codes.includes("E0501"), out);
  });
});

test("[modules] 键与文件顶部 module 头不一致：E0501", () => {
  withProject({
    "Tapestry.toml": `[package]\nname = "app"\n\n[modules]\napi = { path = "api.jn", vis = "pub" }\n`,
    "api.jn": `module elsewhere.api\npub fn f() -> i64 { return 1 }\n`,
    "mod.jn": `module app\npub fn main() -> i64 { return 1 }\n`,
  }, (d) => {
    const { codes, out } = checkCodes(join(d, "mod.jn"));
    assert.ok(codes.includes("E0501"), out);
  });
});

test("依赖别名与本包模块首段同名：E0514（不靠分支顺序静默遮蔽）", () => {
  withProject({
    "Tapestry.toml": toml("app", { util: "./deps/u" }),
    "deps/u/Tapestry.toml": toml("u"),
    "deps/u/mod.jn": `module u\npub fn f() -> i64 { return 1 }\n`,
    "util.jn": `module app.util\npub fn g() -> i64 { return 2 }\n`,
    "mod.jn": `module app\npub fn main() -> i64 { return 1 }\n`,
  }, (d) => {
    const { codes, out } = checkCodes(join(d, "mod.jn"));
    assert.ok(codes.includes("E0514"), out);
  });
});

test("`std` 是保留名：绑到别的目录、或用户包声明 `module std.*`，都是 E0514", () => {
  withProject({
    "Tapestry.toml": toml("app", { std: "./deps/fakestd" }),
    "deps/fakestd/Tapestry.toml": toml("fakestd"),
    "deps/fakestd/mod.jn": `module fakestd\npub fn f() -> i64 { return 1 }\n`,
    "mod.jn": `module app\npub fn main() -> i64 { return 1 }\n`,
  }, (d) => {
    const { codes, out } = checkCodes(join(d, "mod.jn"));
    assert.ok(codes.includes("E0514"), out);
  });
  withProject({
    "Tapestry.toml": toml("app"),
    "mod.jn": `module std.fake\npub fn main() -> i64 { return 1 }\n`,
  }, (d) => {
    const { codes, out } = checkCodes(join(d, "mod.jn"));
    assert.ok(codes.includes("E0514"), out);
  });
});

test("FC-2 声明了本地 path 的依赖路径不存在：E0514，不降级成未装载外部包", () => {
  withProject({
    "Tapestry.toml": toml("app", { ghost: "./does_not_exist" }),
    "mod.jn": `module app\nimport ghost\npub fn main() -> i64 { return ghost.f() }\n`,
  }, (d) => {
    const { codes, out } = checkCodes(join(d, "mod.jn"));
    assert.ok(codes.includes("E0514"), out);
    assert.ok(codes.includes("E0347"), out);
    assert.ok(out.includes("path 无效"), `E0347 的文案应指出是依赖路径无效，而不是“没有声明”：${out}`);
    assert.ok(!out.includes("传递依赖不能直接导入"), out);
  });
});

test("P5 跨包同名 `module json` 绕不过孤儿规则：在别人包的 trait 上给 i64 实现，E0513", () => {
  withProject({
    "Tapestry.toml": toml("@evil/json", { victim_json: "./deps/victim" }),
    "deps/victim/Tapestry.toml": toml("@victim/json"),
    "deps/victim/mod.jn": `module json\npub trait Safe { fn ok(self) -> i64 }\n`,
    "mod.jn": `module json\nimport victim_json.{Safe}\nimpl Safe for i64 {\n  fn ok(self) -> i64 { return 1 }\n}\npub fn main() -> i64 { return 1 }\n`,
  }, (d) => {
    const { codes, out } = checkCodes(join(d, "mod.jn"));
    assert.ok(codes.includes("E0513"), out);
  });
});

// ---------------------------------------------------------------------------
// Batch 2：全管线收口与执行链（配对同构：控制组 acme_j / simd_j，碰撞组都叫 json）
// ---------------------------------------------------------------------------

/** 两个依赖包：内部 module 名可配（同名 json 是碰撞组，不同名是控制组） */
function twoDeps(accName: string, simName: string, appBody: string, extra: Record<string, string> = {}): Record<string, string> {
  return {
    "Tapestry.toml": toml("app", { acme_json: "./deps/acme", simd_json: "./deps/simd" }),
    "deps/acme/Tapestry.toml": toml("@acme/json"),
    "deps/acme/mod.jn": ACME.replace("module json", `module ${accName}`),
    "deps/simd/Tapestry.toml": toml("@simd/json"),
    "deps/simd/mod.jn": SIMD.replace("module json", `module ${simName}`),
    "mod.jn": `module app\nimport acme_json\nimport simd_json\n${appBody}`,
    ...extra,
  };
}

for (const [label, a, s] of [["控制组 acme_j / simd_j", "acme_j", "simd_j"], ["碰撞组 json / json", "json", "json"]] as const) {
  test(`组 1 正例（${label}）：同一函数里同时持有两个 Value，各调各的，check 零诊断、run 精确`, () => {
    withProject(twoDeps(a, s, `pub fn main() -> i64 {
  val av: acme_json.Value = acme_json.parse()
  val sv: simd_json.Value = simd_json.parse()
  assert(av.a == 42)
  assert(sv.b)
  return acme_json.consume(av) + simd_json.consume(sv)
}
`), (d) => {
      const entry = join(d, "mod.jn");
      assert.deepEqual(checkCodes(entry).codes, []);
      const r = runMain(entry);
      assert.ok(r.ok, r.out);
    });
  });

  test(`组 1 反例（${label}）：把 simd 的 Value 传给 acme 的形参，E0345，消息带包区分、不泄漏本机路径`, () => {
    withProject(twoDeps(a, s, `pub fn main() -> i64 {
  val sv: simd_json.Value = simd_json.parse()
  return acme_json.consume(sv)
}
`), (d) => {
      const { codes, out } = checkCodes(join(d, "mod.jn"));
      assert.deepEqual(codes, ["E0345"], out);
      const msg = out.split("\n").find((l) => l.includes("[E0345_")) ?? "";
      assert.ok(!msg.includes("path:") && !msg.includes(d), `诊断泄漏了本机绝对路径：${msg}`);
      if (a === s) {
        assert.ok(msg.includes("acme_json::json.Value") && msg.includes("simd_json::json.Value"), `同名模块的两个类型在消息里无法区分：${msg}`);
      } else {
        assert.ok(msg.includes("simd_j.Value") && msg.includes("acme_j.Value"), msg);
      }
    });
  });
}

test("P1d 菱形异源：app 依赖 mida（json->acme）与 midb（json->simd），跨包传 Value 报 E0345", () => {
  withProject({
    "Tapestry.toml": toml("app", { mida: "./deps/mida", midb: "./deps/midb" }),
    "deps/acme/Tapestry.toml": toml("@acme/json"),
    "deps/acme/mod.jn": ACME,
    "deps/simd/Tapestry.toml": toml("@simd/json"),
    "deps/simd/mod.jn": SIMD,
    "deps/mida/Tapestry.toml": toml("mida", { json: "../acme" }),
    "deps/mida/mod.jn": `module mida\nimport json\npub fn make_a() -> json.Value { return json.parse() }\n`,
    "deps/midb/Tapestry.toml": toml("midb", { json: "../simd" }),
    "deps/midb/mod.jn": `module midb\nimport json\npub fn take_b(v: json.Value) -> i64 { return json.consume(v) }\n`,
    "mod.jn": `module app\nimport mida\nimport midb\npub fn main() -> i64 { return midb.take_b(mida.make_a()) }\n`,
  }, (d) => {
    const { codes, out } = checkCodes(join(d, "mod.jn"));
    assert.deepEqual(codes, ["E0345"], out);
  });
});

test("组 5 同源菱形汇聚正例：两个中间包用不同的局部别名指向同一个物理包，check 零诊断、run 通过", () => {
  withProject({
    "Tapestry.toml": toml("app", { mida: "./deps/mida", midb: "./deps/midb" }),
    "deps/acme/Tapestry.toml": toml("@acme/json"),
    "deps/acme/mod.jn": ACME,
    "deps/mida/Tapestry.toml": toml("mida", { j_left: "../acme" }),
    "deps/mida/mod.jn": `module mida\nimport j_left\npub fn make() -> j_left.Value { return j_left.parse() }\n`,
    "deps/midb/Tapestry.toml": toml("midb", { j_right: "../acme" }),
    "deps/midb/mod.jn": `module midb\nimport j_right\npub fn take(v: j_right.Value) -> i64 { return j_right.consume(v) }\n`,
    "mod.jn": `module app\nimport mida\nimport midb\npub fn main() -> i64 {\n  val r: i64 = midb.take(mida.make())\n  assert(r == 42)\n  return r\n}\n`,
  }, (d) => {
    const entry = join(d, "mod.jn");
    assert.deepEqual(checkCodes(entry).codes, []);
    const r = runMain(entry);
    assert.ok(r.ok, r.out);
  });
});

test("组 8 菱形同局部别名异包：两个中间包都叫 util，各指向不同的包，调用不串（旧实现首包覆盖）", () => {
  withProject({
    "Tapestry.toml": toml("app", { mida: "./deps/mida", midb: "./deps/midb" }),
    "deps/ux/Tapestry.toml": toml("ux"),
    "deps/ux/mod.jn": `module ux\npub fn f() -> i64 { return 1 }\n`,
    "deps/uy/Tapestry.toml": toml("uy"),
    "deps/uy/mod.jn": `module uy\npub fn f() -> i64 { return 2 }\n`,
    "deps/mida/Tapestry.toml": toml("mida", { util: "../ux" }),
    "deps/mida/mod.jn": `module mida\nimport util\npub fn a() -> i64 { return util.f() }\n`,
    "deps/midb/Tapestry.toml": toml("midb", { util: "../uy" }),
    "deps/midb/mod.jn": `module midb\nimport util\npub fn b() -> i64 { return util.f() }\n`,
    "mod.jn": `module app\nimport mida\nimport midb\npub fn main() -> i64 {\n  assert(mida.a() == 1)\n  assert(midb.b() == 2)\n  return 0\n}\n`,
  }, (d) => {
    const entry = join(d, "mod.jn");
    assert.deepEqual(checkCodes(entry).codes, []);
    const r = runMain(entry);
    assert.ok(r.ok, r.out);
  });
});

// ---------------------------------------------------------------------------
// 组 2：typeid 静态求值与泛型字典动态求值一致，跨包同名模块同名类型互异
// ---------------------------------------------------------------------------

for (const [label, a, s] of [["控制组", "acme_j", "simd_j"], ["碰撞组", "json", "json"]] as const) {
  test(`组 2（${label}）：typeid 互异；泛型函数里的 typeid<T>() 与静态一致`, () => {
    withProject(twoDeps(a, s, `fn dyn_id<T>(x: T) -> u64 { return typeid<T>() }
pub fn main() -> i64 {
  val av: acme_json.Value = acme_json.parse()
  val sv: simd_json.Value = simd_json.parse()
  assert(typeid<acme_json.Value>() != typeid<simd_json.Value>())
  assert(dyn_id(av) == typeid<acme_json.Value>())
  assert(dyn_id(sv) == typeid<simd_json.Value>())
  return 0
}
`), (d) => {
      const entry = join(d, "mod.jn");
      assert.deepEqual(checkCodes(entry).codes, []);
      const r = runMain(entry);
      assert.ok(r.ok, r.out);
    });
  });
}

test("组 2 R3：typeid 散列里的本地路径包标识是相对入口包根的形式（入口包 path:.，依赖 path:deps/acme），不含本机绝对路径", () => {
  const expected = computeTypeId64("path:deps/acme::json", "Value");
  const expectedRoot = computeTypeId64("path:.::app", "Local");
  withProject(twoDeps("json", "json", `pub struct Local { pub n: i64 }
pub fn main() -> i64 {
  assert(typeid<acme_json.Value>() == ${expected})
  assert(typeid<Local>() == ${expectedRoot})
  return 0
}
`), (d) => {
    const r = runMain(join(d, "mod.jn"));
    assert.ok(r.ok, r.out);
  });
});

test("R3 错误码：core/04 §1.1 的错误码散列串里同名异源的错误类型用归一后的包标识，换检出目录不变", () => {
  // 同名异源时参考执行的限定名是 `名字~<归一后的 pkg_id>::模块`；不同名的错误类型照旧散列声明名
  const codeName = "Err~path:deps/acme::json";
  const expected = BigInt.asIntN(64, (fnv1a32(codeName) << 32n) | fnv1a32("Bad"));
  withProject(twoDeps("json", "json", `pub fn main() -> i64 {
  val ea: acme_json.Err = acme_json.mk_err()
  assert(ea.error_code() == ${expected < 0n ? `(${expected})` : expected})
  return 0
}
`, {
    "deps/acme/mod.jn": `${ACME}pub error Err { Bad }\npub fn mk_err() -> Err { return Err.Bad }\n`,
    "deps/simd/mod.jn": `${SIMD}pub error Err { Bad }\npub fn mk_err() -> Err { return Err.Bad }\n`,
  }), (d) => {
    const r = runMain(join(d, "mod.jn"));
    assert.ok(r.ok, r.out);
  });
});

// ---------------------------------------------------------------------------
// 组 3：效果推导与 E0204 按声明区分
// ---------------------------------------------------------------------------

for (const [label, a, s] of [["控制组", "acme_j", "simd_j"], ["碰撞组", "json", "json"]] as const) {
  test(`组 3（${label}）：纯计算的 acme 方法不误报 E0204；调用 simd 的同名方法（触及 IO，app 未授权）精确报 E0204`, () => {
    const mk = (callBoth: boolean): Record<string, string> => {
      const f = twoDeps(a, s, `pub fn main() -> i64 {
  val av: acme_json.Value = acme_json.parse()
  ${callBoth ? "val sv: simd_json.Value = simd_json.parse()\n  return av.enc() + sv.enc()" : "return av.enc()"}
}
`, {
        "deps/acme/mod.jn": `${ACME.replace("module json", `module ${a}`)}impl Value {\n  pub fn enc(self) -> i64 { return self.a }\n}\n`,
        "deps/simd/mod.jn": `${SIMD.replace("module json", `module ${s}`)}import std.io\nimpl Value {\n  pub fn enc(self) -> i64 {\n    io.println("x")\n    return 1\n  }\n}\n`,
        "deps/simd/Tapestry.toml": toml("@simd/json", {}, 'allow_effects = ["IO"]'),
      });
      return f;
    };
    withProject(mk(false), (d) => {
      const { codes, out } = checkCodes(join(d, "mod.jn"));
      assert.ok(!codes.includes("E0204"), `acme 方法是纯计算，不该报 E0204：${out}`);
    });
    withProject(mk(true), (d) => {
      const { codes, out } = checkCodes(join(d, "mod.jn"));
      assert.ok(codes.includes("E0204"), out);
    });
  });
}

// ---------------------------------------------------------------------------
// 组 4：跨包同名函数的借用流摘要（FlowImpl）互不覆盖
// ---------------------------------------------------------------------------

for (const [label, a, s] of [["控制组", "acme_j", "simd_j"], ["碰撞组", "json", "json"]] as const) {
  test(`组 4（${label}）：acme 的 pick 返回第 1 个参数、simd 的 pick 返回第 2 个参数；传局部视图作第 2 参，前者通过、后者 E0207`, () => {
    const dep = (ret: string): string => `pub fn pick(x: []u8, y: []u8) -> []u8 { return ${ret} }\n`;
    const mk = (body: string): Record<string, string> => twoDeps(a, s, body, {
      "deps/acme/mod.jn": ACME.replace("module json", `module ${a}`) + dep("x"),
      "deps/simd/mod.jn": SIMD.replace("module json", `module ${s}`) + dep("y"),
    });
    withProject(mk(`pub fn ok_a(p: []u8) -> []u8 {
  val s: []u8 = new stack [4]u8 { fill: 1 }
  return acme_json.pick(p, s)
}
`), (d) => {
      const { codes, out } = checkCodes(join(d, "mod.jn"));
      assert.deepEqual(codes, [], out);
    });
    withProject(mk(`pub fn bad_s(p: []u8) -> []u8 {
  val s: []u8 = new stack [4]u8 { fill: 1 }
  return simd_json.pick(p, s)
}
`), (d) => {
      const { codes, out } = checkCodes(join(d, "mod.jn"));
      assert.deepEqual(codes, ["E0207"], out);
    });
  });
}

// ---------------------------------------------------------------------------
// 组 6：同名 error 的运行期错误码与 is 匹配互不串台
// ---------------------------------------------------------------------------

for (const [label, a, s] of [["控制组", "acme_j", "simd_j"], ["碰撞组", "json", "json"]] as const) {
  test(`组 6（${label}）：两个包各有 pub error Err { Bad }，error_code() 不等，is 匹配互斥`, () => {
    withProject(twoDeps(a, s, `pub fn main() -> i64 {
  val ea: acme_json.Err = acme_json.mk_err()
  val es: simd_json.Err = simd_json.mk_err()
  assert(ea.error_code() != es.error_code())
  val xa: AnyError = ea.to_any_error()
  val xs: AnyError = es.to_any_error()
  assert(xa is acme_json.Err.Bad)
  assert(!(xa is simd_json.Err.Bad))
  assert(xs is simd_json.Err.Bad)
  assert(!(xs is acme_json.Err.Bad))
  return 0
}
`, {
      "deps/acme/mod.jn": `${ACME.replace("module json", `module ${a}`)}pub error Err { Bad }\npub fn mk_err() -> Err { return Err.Bad }\n`,
      "deps/simd/mod.jn": `${SIMD.replace("module json", `module ${s}`)}pub error Err { Bad }\npub fn mk_err() -> Err { return Err.Bad }\n`,
    }), (d) => {
      const entry = join(d, "mod.jn");
      assert.deepEqual(checkCodes(entry).codes, []);
      const r = runMain(entry);
      assert.ok(r.ok, r.out);
    });
  });
}

// ---------------------------------------------------------------------------
// 组 7：dyn Trait 擦除后的 dyn_type_id() 与 try_as<T>() 不串台
// ---------------------------------------------------------------------------

for (const [label, a, s] of [["控制组", "acme_j", "simd_j"], ["碰撞组", "json", "json"]] as const) {
  test(`组 7（${label}）：两个包的 Value 都实现 api.Item；擦除 acme 的 Value 后 dyn_type_id 对得上，try_as 另一个包的 Value 失败`, () => {
    withProject({
      "Tapestry.toml": toml("app", { acme_json: "./deps/acme", simd_json: "./deps/simd", api: "./deps/api" }),
      "deps/api/Tapestry.toml": toml("api"),
      "deps/api/mod.jn": `module api\npub trait Item { fn score(self) -> i64 }\n`,
      "deps/acme/Tapestry.toml": toml("@acme/json", { api: "../api" }),
      "deps/acme/mod.jn": `module ${a}\nimport api\npub struct Value { pub a: i64 }\nimpl api.Item for Value {\n  fn score(self) -> i64 { return self.a }\n}\n`,
      "deps/simd/Tapestry.toml": toml("@simd/json", { api: "../api" }),
      "deps/simd/mod.jn": `module ${s}\nimport api\npub struct Value { pub a: i64 }\nimpl api.Item for Value {\n  fn score(self) -> i64 { return self.a + 1 }\n}\n`,
      "mod.jn": `module app\nimport api\nimport acme_json\nimport simd_json\npub fn main() -> i64 {
  val v: acme_json.Value = acme_json.Value { a: 77 }
  val d: dyn api.Item = v
  assert(d.dyn_type_id() == typeid<acme_json.Value>())
  assert(d.dyn_type_id() != typeid<simd_json.Value>())
  val right: i64 = match d.try_as<acme_json.Value>() {
    ok(x) -> x.a
    err(_) -> -1
  }
  assert(right == 77)
  val wrong: i64 = match d.try_as<simd_json.Value>() {
    ok(_) -> 1
    err(_) -> 0
  }
  assert(wrong == 0)
  return 0
}
`,
    }, (d) => {
      const entry = join(d, "mod.jn");
      assert.deepEqual(checkCodes(entry).codes, []);
      const r = runMain(entry);
      assert.ok(r.ok, r.out);
    });
  });
}

// ---------------------------------------------------------------------------
// FC-8：JS 标识符单射；复合字典保留身份（dictTmpl）
// ---------------------------------------------------------------------------

test("FC-8 同包两个模块 `case.a` 与 `case_a` 各有同名函数 f：生成的 JS 名不撞，各调各的", () => {
  withProject({
    "Tapestry.toml": toml("app"),
    "a.jn": `module app.a\npub fn f() -> i64 { return 1 }\n`,
    "a_b.jn": `module app.a_b\npub fn f() -> i64 { return 2 }\n`,
    "a/b.jn": `module app.a.b\npub fn f() -> i64 { return 3 }\n`,
    "mod.jn": `module app\nimport app.a\nimport app.a_b\nimport app.a.b\npub fn main() -> i64 {\n  assert(a.f() == 1)\n  assert(a_b.f() == 2)\n  assert(b.f() == 3)\n  return 0\n}\n`,
  }, (d) => {
    const entry = join(d, "mod.jn");
    assert.deepEqual(checkCodes(entry).codes, []);
    const r = runMain(entry);
    assert.ok(r.ok, r.out);
  });
});

test("C4 复合字典保留身份：Vec<acme_json.Value> 的泛型 typeid<T>() 与静态一致，且不同于 Vec<simd_json.Value>", () => {
  withProject(twoDeps("json", "json", `fn dyn_id<T>(x: T) -> u64 { return typeid<T>() }
pub fn main() -> i64 {
  val va: Vec<acme_json.Value> = Vec.new()
  val vs: Vec<simd_json.Value> = Vec.new()
  assert(dyn_id(va) != dyn_id(vs))
  assert(dyn_id(va) == typeid<Vec<acme_json.Value>>())
  assert(dyn_id(vs) == typeid<Vec<simd_json.Value>>())
  return 0
}
`), (d) => {
    const entry = join(d, "mod.jn");
    assert.deepEqual(checkCodes(entry).codes, []);
    const r = runMain(entry);
    assert.ok(r.ok, r.out);
  });
});

// ---------------------------------------------------------------------------
// T3b 返工：身份矩阵——类型来源 × 写法 × 查询位置 × 构造形态，逐格断言
//   来源：入口包 / 依赖包根模块 / 依赖包子模块 / 依赖的依赖
//   写法：别名等于模块名 / 别名不等于模块名；依赖是单个 .jn / .jni + .jn 配对
//   查询：使用方静态 / 依赖内部静态 / 泛型字典（带标注绑定、显式实例化、实参推断）/ 错误码
//   构造：关联函数 / 元组变体 / 无载荷变体 / 记录变体
// ---------------------------------------------------------------------------

/** 依赖模块 `mod`（头路径 modName）里的一组声明：结构体 + 固有 impl、枚举（三种变体）、错误、依赖内部的 typeid / 错误码查询 */
function matrixDecls(): { jn: string; jnOnly: string; jni: string } {
  const decls = `pub struct Box { pub v: i64 }
pub enum Sh { Circle(i64), Rec { w: i64 }, Unit }
pub error Err { Bad }
`;
  const impls = `impl Box {\n  pub fn make(n: i64) -> Box { return Box { v: n } }\n}\npub fn tid() -> u64 { return typeid<Box>() }\npub fn ecode() -> i64 { return Err.Bad.error_code() }\n`;
  return {
    jn: `${decls}${impls}`,
    jnOnly: impls, // 配对时 .jn 只写实现，类型只在 .jni 里声明
    jni: `${decls}impl Box {\n  pub fn make(n: i64) -> Box\n}\npub fn tid() -> u64\npub fn ecode() -> i64\n`,
  };
}

function matrixBody(q: string): string {
  return `fn gid<T>(x: T) -> u64 { return typeid<T>() }
fn gid0<T>() -> u64 { return typeid<T>() }
fn main() -> i64 {
  assert(typeid<${q}.Box>() == ${q}.tid())
  val b: ${q}.Box = ${q}.Box.make(3)
  assert(b.v == 3)
  val b2: ${q}.Box = ${q}.Box { v: 7 }
  assert(b2.v == 7)
  assert(gid(b) == typeid<${q}.Box>())
  assert(gid0<${q}.Box>() == typeid<${q}.Box>())
  assert(gid(${q}.Box.make(1)) == ${q}.tid())
  val s1: ${q}.Sh = ${q}.Sh.Circle(4)
  val s2: ${q}.Sh = ${q}.Sh.Unit
  val s3: ${q}.Sh = ${q}.Sh.Rec { w: 4 }
  assert(${q}.Err.Bad.error_code() == ${q}.ecode())
  return 0
}
`;
}

for (const pair of [false, true]) {
  for (const aliasSame of [true, false]) {
    for (const src of ["根模块", "子模块"] as const) {
      test(`矩阵：依赖包${src}（${pair ? ".jni+.jn 配对" : "单个 .jn"}，别名${aliasSame ? "等于" : "不等于"}模块名）`, () => {
        const alias = "aj";
        const root = aliasSame ? alias : "json";
        const modName = src === "根模块" ? root : `${root}.inner`;
        const d = matrixDecls();
        const dep: Record<string, string> = {
          "Tapestry.toml": toml("app", { [alias]: "./deps/acme" }),
          "deps/acme/Tapestry.toml": `[package]\nname = "${root}"\n${src === "子模块" ? '\n[modules]\ninner = { path = "inner.jn", vis = "pub" }\n' : ""}`,
        };
        const file = src === "根模块" ? "deps/acme/mod" : "deps/acme/inner";
        if (src === "子模块") dep["deps/acme/mod.jn"] = `module ${root}\n`;
        dep[`${file}.jn`] = `module ${modName}\n${pair ? d.jnOnly : d.jn}`;
        if (pair) dep[`${file}.jni`] = "```jenny_decl\nmodule " + modName + "\n" + d.jni + "```\n";
        const q = src === "根模块" ? alias : "inner";
        dep["mod.jn"] = `module app\nimport ${src === "根模块" ? alias : `${alias}.inner`}\n${matrixBody(q)}`;
        withProject(dep, (dir) => {
          const entry = join(dir, "mod.jn");
          const c = checkCodes(entry);
          assert.deepEqual(c.codes, [], c.out);
          const r = runMain(entry);
          assert.ok(r.ok, r.out);
        });
      });
    }
  }
}

test("矩阵：依赖的依赖——app -> mid -> leaf，app 看不到 leaf 的名字，只经 mid 的函数拿到 leaf 的类型；mid 内部 typeid 与经字典的 typeid 一致", () => {
  withProject({
    "Tapestry.toml": toml("app", { mm: "./deps/mid" }),
    "deps/mid/Tapestry.toml": toml("mid", { lf: "../leaf" }),
    "deps/mid/mod.jn": `module mid\nimport lf\npub fn mk() -> lf.Box { return lf.Box.make(2) }\npub fn tid() -> u64 { return typeid<lf.Box>() }\n`,
    "deps/leaf/Tapestry.toml": toml("leaf"),
    "deps/leaf/mod.jn": `module leaf\npub struct Box { pub v: i64 }\nimpl Box {\n  pub fn make(n: i64) -> Box { return Box { v: n } }\n}\n`,
    "mod.jn": `module app\nimport mm\nfn gid<T>(x: T) -> u64 { return typeid<T>() }\npub fn main() -> i64 {\n  assert(gid(mm.mk()) == mm.tid())\n  return 0\n}\n`,
  }, (dir) => {
    const entry = join(dir, "mod.jn");
    assert.deepEqual(checkCodes(entry).codes, []);
    const r = runMain(entry);
    assert.ok(r.ok, r.out);
  });
});

test("矩阵：入口包自己的类型（泛型字典、静态、错误码）与依赖同名时互不串", () => {
  withProject({
    "Tapestry.toml": toml("app", { aj: "./deps/acme" }),
    "deps/acme/Tapestry.toml": toml("acme"),
    "deps/acme/mod.jn": `module json\n${matrixDecls().jn}`,
    "mod.jn": `module app\nimport aj\npub struct Box { pub v: i64 }\nfn gid<T>(x: T) -> u64 { return typeid<T>() }\npub fn main() -> i64 {\n  val mine: Box = Box { v: 1 }\n  val theirs: aj.Box = aj.Box.make(1)\n  assert(gid(mine) == typeid<Box>())\n  assert(gid(theirs) == typeid<aj.Box>())\n  assert(typeid<Box>() != typeid<aj.Box>())\n  return 0\n}\n`,
  }, (dir) => {
    const entry = join(dir, "mod.jn");
    assert.deepEqual(checkCodes(entry).codes, []);
    const r = runMain(entry);
    assert.ok(r.ok, r.out);
  });
});

// ---- S2.1c T6 返工：测试块的错误通道与可空传播（台账 D90、surface/02 §2：测试块体按 `-> void!` 处理）----
test("T6 D90：测试块里 `?` 作用于 T ! E 合法（AnyError 通道），作用于 T? 报 E0345（返回类型 void 不可空）", () => {
  const decl = (testBody: string): string =>
    "```jenny_decl\nmodule tb\n\npub error Bad { X }\npub fn may(n: i64) -> i64 ! Bad\npub fn opt(n: i64) -> i64?\n```\n\n" +
    "```jenny_test\ntest \"t\" {\n" + testBody + "}\n```\n";
  withProject({ "tb.jni": decl("    val a: i64 = may(1)?\n    assert(a == a)\n"), "tb.jn": "module tb\npub fn may(n: i64) -> i64 ! Bad { return n }\npub fn opt(n: i64) -> i64? { return n }\n" }, (dir) => {
    assert.deepEqual(checkCodes(join(dir, "tb.jni")).codes, []);
  });
  withProject({ "tb.jni": decl("    val b: i64 = opt(1)?\n    assert(b == b)\n"), "tb.jn": "module tb\npub fn may(n: i64) -> i64 ! Bad { return n }\npub fn opt(n: i64) -> i64? { return n }\n" }, (dir) => {
    assert.deepEqual(checkCodes(join(dir, "tb.jni")).codes, ["E0345"]);
  });
});

test("CLI 真实子进程冒烟：跨包 check 与 run --fn main 经 node src/jenny.ts 端到端通过", () => {
  withProject({
    "Tapestry.toml": toml("@test/smoke", { acme_json: "./deps/acme" }),
    "deps/acme/Tapestry.toml": toml("@acme/json"),
    "deps/acme/mod.jn": ACME,
    "mod.jn": `module app\nimport acme_json\npub fn main() -> i64 {\n  val v: acme_json.Value = acme_json.parse()\n  assert(acme_json.consume(v) == 42)\n  return 0\n}\n`,
  }, (dir) => {
    const entry = join(dir, "mod.jn");
    const r = spawnSync(process.execPath, ["src/jenny.ts", "run", entry, "--fn", "main"], { cwd: COMPILER_DIR, encoding: "utf8", timeout: 60_000 });
    assert.equal(r.status, 0, `${r.stdout}${r.stderr}`);
    assert.match(`${r.stdout}${r.stderr}`, /✓ main：pass/);
  });
});
