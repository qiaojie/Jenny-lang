// 验收线留出探针（claude-acceptance，T-20261206-std-lightweight-runner）
// 用法：node probes.ts <仓库根>
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

const repo = resolve(process.argv[2] ?? ".");
const entry = join(repo, "tools", "std_test.ts");
const results: { id: string; ok: boolean; note: string }[] = [];

function cli(args: string[], env: Record<string, string> = {}, cwd = repo) {
  const e: NodeJS.ProcessEnv = { ...process.env };
  delete e.JENNY_STD_STAGE; delete e.JENNY_STD_TARGET_MODULE;
  Object.assign(e, env);
  const r = spawnSync(process.execPath, [entry, ...args], { cwd, env: e, encoding: "utf8", timeout: 300_000 });
  return { code: r.status ?? 1, out: (r.stdout ?? "") + (r.stderr ?? "") };
}
function w(base: string, files: Record<string, string>) {
  for (const [rel, c] of Object.entries(files)) { const p = join(base, rel); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, c); }
}
function rep(p: string): any { return existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : null; }
function check(id: string, cond: boolean, note: string) { results.push({ id, ok: cond, note }); console.log(`${cond ? "ok  " : "FAIL"} ${id} ${note}`); }
const F = "```";
const toml = (name: string, mods: string[], eff = `allow_effects = ["IO"]`) =>
  `[package]\nname = "${name}"\nversion = "0.1.0"\nedition = "2026"\n${eff}\n\n[modules]\n${mods.map((m) => `${m} = { vis = "pub" }`).join("\n")}\n`;

const root = mkdtempSync(join(tmpdir(), "acc-stdtest-h-"));
try {
  // H01 维度1：私有辅助函数里的 IO（只在 .jn），pub 函数间接调用
  {
    const d = join(root, "h01");
    w(d, {
      "Tapestry.toml": toml("p1", ["m"]),
      "m/mod.jni": `${F}jenny_decl\nmodule p1.m\npub fn say() -> i64\n${F}\n${F}jenny_test\ntest "say" { assert(say() == 1) }\n${F}\n`,
      "m/mod.jn": `module p1.m\nimport std.io\nfn helper() {\n  io.println("x")\n}\npub fn say() -> i64 {\n  helper()\n  return 1\n}\n`,
    });
    const r = cli([join(d, "m/mod"), "--stage", "preflight", "--no-revdeps", "--report-out", join(d, "r.json")]);
    const j = rep(join(d, "r.json"));
    check("H01", r.code === 1 && j?.c1_static.disallowed_effects.includes("IO"), `私有辅助函数间接 IO：exit=${r.code} disallowed=${JSON.stringify(j?.c1_static.disallowed_effects)}`);
  }
  // H02 维度3：跨模块限定调用（同包 n 做 IO，m 调 n.log）
  {
    const d = join(root, "h02");
    w(d, {
      "Tapestry.toml": toml("p2", ["m", "n"]),
      "n/mod.jni": `${F}jenny_decl\nmodule p2.n\npub fn log()\n${F}\n`,
      "n/mod.jn": `module p2.n\nimport std.io\npub fn log() {\n  io.println("x")\n}\n`,
      "m/mod.jni": `${F}jenny_decl\nmodule p2.m\npub fn say() -> i64\n${F}\n${F}jenny_test\ntest "say" { assert(say() == 1) }\n${F}\n`,
      "m/mod.jn": `module p2.m\nimport p2.n\npub fn say() -> i64 {\n  n.log()\n  return 1\n}\n`,
    });
    const r = cli([join(d, "m/mod"), "--stage", "preflight", "--no-revdeps", "--report-out", join(d, "r.json")]);
    const j = rep(join(d, "r.json"));
    check("H02", r.code === 1 && j?.c1_static.disallowed_effects.includes("IO"), `跨模块限定调用传导 IO：exit=${r.code} inferred=${JSON.stringify(j?.c1_static.inferred_effects)} diag=${JSON.stringify(j?.c1_static.diag_codes)}`);
  }
  // H03 维度2：成员导入 import std.io.{println}
  {
    const d = join(root, "h03");
    w(d, {
      "Tapestry.toml": toml("p3", ["m"]),
      "m/mod.jni": `${F}jenny_decl\nmodule p3.m\npub fn say() -> i64\n${F}\n${F}jenny_test\ntest "say" { assert(say() == 1) }\n${F}\n`,
      "m/mod.jn": `module p3.m\nimport std.io.{println}\npub fn say() -> i64 {\n  println("x")\n  return 1\n}\n`,
    });
    const r = cli([join(d, "m/mod"), "--stage", "preflight", "--no-revdeps", "--report-out", join(d, "r.json")]);
    const j = rep(join(d, "r.json"));
    check("H03", r.code === 1 && j?.c1_static.disallowed_effects.includes("IO"), `成员导入 IO：exit=${r.code} inferred=${JSON.stringify(j?.c1_static.inferred_effects)} diag=${JSON.stringify(j?.c1_static.diag_codes)}`);
  }
  // H04 维度5：.jni 声明 struct + .jn impl 方法里 IO
  {
    const d = join(root, "h04");
    w(d, {
      "Tapestry.toml": toml("p4", ["m"]),
      "m/mod.jni": `${F}jenny_decl\nmodule p4.m\npub struct C {\n  v: i64\n}\nimpl C {\n  pub fn get(self) -> i64\n}\n${F}\n${F}jenny_test\ntest "get" {\n  val c = C { v: 3 }\n  assert(c.get() == 3)\n}\n${F}\n`,
      "m/mod.jn": `module p4.m\nimport std.io\npub struct C {\n  v: i64\n}\nimpl C {\n  pub fn get(self) -> i64 {\n    io.println("x")\n    return self.v\n  }\n}\n`,
    });
    const r = cli([join(d, "m/mod"), "--stage", "preflight", "--no-revdeps", "--report-out", join(d, "r.json")]);
    const j = rep(join(d, "r.json"));
    check("H04", r.code === 1 && j?.c1_static.disallowed_effects.includes("IO"), `impl 方法 IO：exit=${r.code} inferred=${JSON.stringify(j?.c1_static.inferred_effects)} diag=${JSON.stringify(j?.c1_static.diag_codes)} fails=${JSON.stringify(j?.gate_failures)}`);
  }
  // 公共纯净迷你包（供 H05~H10）
  const base = join(root, "pure");
  const writePure = (aBody: string) => w(base, {
    "Tapestry.toml": toml("q", ["a", "b", "c"]),
    "a/mod.jni": `${F}jenny_decl\nmodule q.a\npub fn dbl(x: i64) -> i64\n${F}\n${F}jenny_test\ntest "a dbl" { assert(dbl(3) == 6) }\n${F}\n`,
    "a/mod.jn": `module q.a\npub fn dbl(x: i64) -> i64 {\n${aBody}\n}\n`,
    "b/mod.jni": `${F}jenny_decl\nmodule q.b\nimport q.a\npub fn quad(x: i64) -> i64\n${F}\n${F}jenny_test\ntest "b quad" { assert(quad(2) == 8) }\n${F}\n`,
    "b/mod.jn": `module q.b\nimport q.a\npub fn quad(x: i64) -> i64 {\n  return a.dbl(a.dbl(x))\n}\n`,
    "c/mod.jni": `${F}jenny_decl\nmodule q.c\nimport q.b\npub fn oct(x: i64) -> i64\n${F}\n${F}jenny_test\ntest "c oct big" { assert(oct(1000) == 8000) }\n${F}\n`,
    "c/mod.jn": `module q.c\nimport q.b\npub fn oct(x: i64) -> i64 {\n  return q.b.quad(x) * 2\n}\n`,
  });
  writePure("  return x * 2");
  // H05 维度4（环境边界）：环境变量阶段 + --holdout、--holdout= 空值、--stage=coding 等号写法
  {
    const hp = join(root, "hp.jni");
    w(root, { "hp.jni": `${F}jenny_decl\nimport q.a\n${F}\n${F}jenny_test\ntest "hp" { assert(a.dbl(-4) == -8) }\n${F}\n` });
    const r1 = cli([join(base, "a/mod"), "--holdout", hp], { JENNY_STD_STAGE: "preflight" });
    const r2 = cli([join(base, "a/mod"), "--stage", "coding", "--holdout="]);
    const r3 = cli([join(base, "a/mod"), "--stage=coding", `--holdout=${hp}`]);
    const r4 = cli(["--holdout", hp], { JENNY_STD_STAGE: "coding", JENNY_STD_TARGET_MODULE: join(base, "a/mod") });
    check("H05", [r1, r2, r3, r4].every((r) => r.code === 1 && /防泄题/.test(r.out)), `env/等号/空值/全 env 四种 holdout 泄题写法：exit=${[r1, r2, r3, r4].map((r) => r.code)}`);
  }
  // H06：accepting + 包外 holdout，目标以 .jn 路径给出；holdout_total 只计探针文件
  {
    const hp = join(root, "hp.jni");
    const rp = join(root, "h06.json");
    const r = cli([join(base, "a/mod.jn"), "--stage", "accepting", "--holdout", hp, "--report-out", rp]);
    const j = rep(rp);
    check("H06", r.code === 0 && j?.c2_correctness.holdout_total === 1 && j?.c2_correctness.blueprint_total === 1 && j?.c2_correctness.overfit_gap === 0 && j?.c4_revdeps.checked === 2,
      `.jn 路径目标 + 包外 holdout：exit=${r.code} ho=${j?.c2_correctness.holdout_total} bp=${j?.c2_correctness.blueprint_total} gap=${j?.c2_correctness.overfit_gap} c4=${JSON.stringify(j?.c4_revdeps.checked_modules)}`);
  }
  // H07：包内（有清单目录下、未在 [modules] 登记）的 holdout 探针
  {
    w(base, { "probes/ho.jni": `${F}jenny_decl\nimport q.a\n${F}\n${F}jenny_test\ntest "in-pkg ho" { assert(a.dbl(5) == 10) }\n${F}\n` });
    const rp = join(root, "h07.json");
    const r = cli([join(base, "a/mod"), "--stage", "accepting", "--holdout", join(base, "probes/ho.jni"), "--no-revdeps", "--report-out", rp]);
    const j = rep(rp);
    check("H07", r.code === 0 && j?.c2_correctness.holdout_total === 1 && j?.c2_correctness.holdout_passed === 1, `包内未登记 holdout：exit=${r.code} ho=${j?.c2_correctness.holdout_total}/${j?.c2_correctness.holdout_passed} fails=${JSON.stringify(j?.gate_failures)}`);
    rmSync(join(base, "probes"), { recursive: true, force: true });
  }
  // H08：C4 传递闭包——a 改坏只在大值上错，b 小值测试仍过，仅传递下游 c 失败
  {
    writePure("  if x > 100 {\n    return x\n  }\n  return x * 2");
    const rp = join(root, "h08.json");
    const r = cli([join(base, "a/mod"), "--stage", "preflight", "--report-out", rp]);
    const j = rep(rp);
    check("H08", r.code === 1 && j?.c4_revdeps.checked === 2 && j?.c4_revdeps.failed === 1 && JSON.stringify(j?.c4_revdeps.failed_modules).includes("c/mod"),
      `传递下游 c 失败：exit=${r.code} c4=${JSON.stringify({ checked: j?.c4_revdeps.checked_modules, failed: j?.c4_revdeps.failed_modules?.map((x: any) => x.module_path) })}`);
    // 同场景 --no-revdeps 应放行（跳过 C4），coding 阶段默认不跑 C4
    const r2 = cli([join(base, "a/mod"), "--stage", "coding"]);
    check("H08b", r2.code === 0, `coding 默认不跑 C4：exit=${r2.code}`);
    writePure("  return x * 2");
  }
  // H09：holdout 内死循环超时不连坐后续留出用例，且结果为失败退出 1
  {
    w(root, { "hto.jni": `${F}jenny_decl\nimport q.a\n${F}\n${F}jenny_test\ntest "loop" {\n  var i: i64 = 0\n  while true {\n    i = i + 1\n  }\n}\ntest "after" { assert(a.dbl(1) == 2) }\n${F}\n` });
    const rp = join(root, "h09.json");
    const r = cli([join(base, "a/mod"), "--stage", "accepting", "--holdout", join(root, "hto.jni"), "--no-revdeps", "--report-out", rp]);
    const j = rep(rp);
    const ks = j?.c2_correctness.tests.filter((t: any) => t.source === "holdout").map((t: any) => t.kind);
    check("H09", r.code === 1 && JSON.stringify(ks) === JSON.stringify(["timeout", "pass"]), `holdout 超时后重建：exit=${r.code} kinds=${JSON.stringify(ks)}`);
  }
  // H10：--report-out 写入不存在的嵌套目录（原子写）
  {
    const rp = join(root, "deep/x/y/r.json");
    const r = cli([join(base, "a/mod"), "--stage", "coding", "--report-out", rp]);
    check("H10", existsSync(rp) && r.code === 0, `嵌套不存在目录：exit=${r.code} exists=${existsSync(rp)} out=${r.out.slice(0, 200).replace(/\n/g, " | ")}`);
  }
  // H11：真实仓库 std.math + 包外 holdout（accepting），coding 阶段终端不泄规模/留出
  {
    w(root, { "math_ho.jni": `${F}jenny_decl\nimport std.math\n${F}\n${F}jenny_test\ntest "abs" { assert(math.abs_i64(-5) == 5) }\n${F}\n` });
    const rp = join(root, "h11.json");
    const r = cli(["library/std/math/mod", "--stage", "accepting", "--holdout", join(root, "math_ho.jni"), "--report-out", rp]);
    const j = rep(rp);
    const rc = cli(["library/std/math/mod", "--stage", "coding"]);
    check("H11", r.code === 0 && j?.c2_correctness.holdout_total === 1 && j?.c2_correctness.holdout_passed === 1 && !/scale|holdout|留出|规模/i.test(rc.out),
      `std.math accepting holdout + coding 输出洁净：exit=${r.code}/${rc.code} ho=${j?.c2_correctness.holdout_total} bp=${j?.c2_correctness.blueprint_total} groups=${j?.c5_profile.scaling_groups.map((g: any) => g.scale_class)} coding_out=${JSON.stringify(rc.out.slice(0, 300))}`);
  }
  // H12：效果只出现在 jenny_test 体内（非目标函数）——记录行为
  {
    const d = join(root, "h12");
    w(d, {
      "Tapestry.toml": toml("p12", ["m"]),
      "m/mod.jni": `${F}jenny_decl\nmodule p12.m\npub fn one() -> i64\n${F}\n${F}jenny_test\nimport std.io\ntest "one" {\n  io.println("t")\n  assert(one() == 1)\n}\n${F}\n`,
      "m/mod.jn": `module p12.m\npub fn one() -> i64 {\n  return 1\n}\n`,
    });
    const rp = join(d, "r.json");
    const r = cli([join(d, "m/mod"), "--stage", "preflight", "--no-revdeps", "--report-out", rp]);
    const j = rep(rp);
    check("H12(记录)", true, `测试体内 IO：exit=${r.code} inferred=${JSON.stringify(j?.c1_static.inferred_effects)} diag=${JSON.stringify(j?.c1_static.diag_codes)}`);
  }
} finally {
  rmSync(root, { recursive: true, force: true });
}
const bad = results.filter((r) => !r.ok);
console.log(`\n探针：${results.length - bad.length}/${results.length} 符合`);
process.exit(bad.length === 0 ? 0 : 1);
