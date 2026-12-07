// T-20261207-spec-gaps-g38-g47-g53-g54 返工复核补充探针（claude-acceptance，2026-12-07，待验提交 197d6587）：F1 回退的正例误报面、其余非可失败左式、左式自带错误时不叠报
// 期望值按 R05 §2.1 第 3 条设定；复核时 197d6587 符合 14 / 不符 0 / 观察 6，返工父提交 57d8bad1 符合 8 / 不符 6 / 观察 6
// 用法：node run_probes.mjs <副本根目录> [--only=<前缀>]
// 每个探针写进 os.tmpdir() 临时目录，跑 jenny check <entry> 取诊断码（按出现次数计，检查无叠报）；带 runFn 的再跑 jenny run。
// expect 写法："-" 零诊断；"E0511" 恰好 1 条 E0511 且无其他码；"E0511*2" 恰好 2 条；"OBS" 只记录不计分。
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
const args = process.argv.slice(2);
const root = resolve(args[0]);
const only = args.find((a) => a.startsWith("--only="))?.slice(7);
const jenny = join(root, "compiler/src/jenny.ts");
const TOML = '[package]\nname = "case"\nversion = "0.1.0"\n';
const J = (decl, test = null) => "```jenny_decl\n" + decl + "```\n" + (test === null ? "" : "\n```jenny_test\n" + test + "```\n");
const P = [];
const add = (id, desc, expect, files, entry = "case.jn", run = null) => P.push({ id, desc, expect, files, entry, run });

const DECL = "module case\npub error MyErr { Bad, Other }\npub error OtherErr { X }\npub struct NotErr { pub x: i64 }\npub enum Color { Red }\npub type MyErrAlias = MyErr\npub type A2 = MyErrAlias\npub type NA = NotErr\npub fn fail_one() -> i64 ! MyErr\npub fn fail_void() -> void ! MyErr\npub fn fail_any() -> i64!\npub fn fail_union(f: bool) -> i64 ! (MyErr | ArenaError)\npub fn fail_ua(f: bool) -> i64 ! (MyErr | AnyError)\npub fn ok_only() -> i64\npub fn gen<T: NonView>(x: T) -> T ! MyErr\n";
const IMPL = "module case\npub fn fail_one() -> i64 ! MyErr { raise MyErr.Bad }\npub fn fail_void() -> void ! MyErr { raise MyErr.Other }\npub fn fail_any() -> i64! { raise OtherErr.X }\npub fn fail_union(f: bool) -> i64 ! (MyErr | ArenaError) {\n  if f { raise MyErr.Bad }\n  raise ArenaError.Invalid\n}\npub fn fail_ua(f: bool) -> i64 ! (MyErr | AnyError) {\n  if f { raise MyErr.Bad }\n  raise OtherErr.X\n}\npub fn ok_only() -> i64 { return 1 }\npub fn gen<T: NonView>(x: T) -> T ! MyErr { raise MyErr.Bad }\n";
const t47 = (id, desc, expect, line, run = null) => add(id, desc, expect, { "case.jni": J(DECL, line + "\n"), "case.jn": IMPL }, "case.jni", run);

const t = t47;
// 正例：synth 可能返回 null 的合法可失败左式，回退不得误报
t("R01_paren_ok", "(fail_one()) => err(MyErr.Bad)", "-", "(fail_one()) => err(MyErr.Bad)", "pass");
t("R02_gen_bool_ok", "gen(true) => err(MyErr.Bad)", "-", "gen(true) => err(MyErr.Bad)", "pass");
t("R03_gen_arith_ok", "gen(1 + 2) => err(MyErr.Bad)", "-", "gen(1 + 2) => err(MyErr.Bad)", "pass");
t("R04_union_cmp_arg_ok", "fail_union(1 > 0) => err(MyErr.Bad)", "-", "fail_union(1 > 0) => err(MyErr.Bad)", "pass");
t("R05_if_shell_ok", "if true { fail_one() } else { fail_one() } => err(MyErr.Bad)", "-", "if true { fail_one() } else { fail_one() } => err(MyErr.Bad)", "pass");
t("R06_gen_float_ok", "gen(1.5) => err(MyErr.Bad)", "-", "gen(1.5) => err(MyErr.Bad)", "pass");
t("R07_gen_nested_ok", "两行：gen(1) 与 gen(ok_only()) 均 => err(MyErr.Bad)", "OBS", "gen(1) => err(MyErr.Bad)\ngen(ok_only()) => err(MyErr.Bad)", "pass");
// 反例：其余非可失败字面量/复合左式
t("R10_neg_unary", "-5 => err(MyErr)", "E0345", "-5 => err(MyErr)");
t("R11_float_lit", "1.5 => err(MyErr)", "E0345", "1.5 => err(MyErr)");
t("R12_array_lit", "[1, 2] => err(MyErr)", "E0345", "[1, 2] => err(MyErr)");
t("R13_tuple_lit", "(1, 2) => err(MyErr)", "E0345", "(1, 2) => err(MyErr)");
t("R14_null_lit", "null => err(MyErr)", "OBS", "null => err(MyErr)");
t("R15_ok_only", "ok_only() => err(MyErr)", "E0345", "ok_only() => err(MyErr)");
t("R16_if_shell_lit", "if true { 1 } else { 2 } => err(MyErr)", "E0345", "if true { 1 } else { 2 } => err(MyErr)");
t("R17_cmp", "1 < 2 => err(MyErr)", "E0345", "1 < 2 => err(MyErr)");
t("R18_lit_ood", "5 => err(OtherErr.X)（字面量左式 + 错误域外，只报一条）", "E0345", "5 => err(OtherErr.X)");
// 不叠报：左式本身已有错误
t("R20_undeclared_fn", "nope() => err(MyErr)（只报未声明，不叠 E0345）", "OBS", "nope() => err(MyErr)");
t("R21_arity", "fail_one(1) => err(MyErr.Bad)", "OBS", "fail_one(1) => err(MyErr.Bad)");
t("R22_arg_type", "fail_union(5) => err(MyErr.Bad)", "OBS", "fail_union(5) => err(MyErr.Bad)");
t("R23_undeclared_ident", "zz => err(MyErr)", "OBS", "zz => err(MyErr)");
let pass = 0, fail = 0, obs = 0;
for (const p of P) {
  if (only && !p.id.startsWith(only)) continue;
  const dir = mkdtempSync(join(tmpdir(), "g38p-"));
  for (const [n, c] of Object.entries(p.files)) { mkdirSync(dirname(join(dir, n)), { recursive: true }); writeFileSync(join(dir, n), c); }
  const r = spawnSync("node", [jenny, "check", p.entry], { cwd: dir, encoding: "utf8" });
  const out = (r.stdout ?? "") + (r.stderr ?? "");
  const all = [...out.matchAll(/\b(E\d{4})_[A-Z_]+/g)].map((m) => m[1]);
  const cnt = {}; for (const c of all) cnt[c] = (cnt[c] ?? 0) + 1;
  const got = Object.keys(cnt).length ? Object.entries(cnt).sort().map(([c, n]) => n > 1 ? c + "*" + n : c).join(",") : (r.status === 0 ? "-" : "exit" + r.status);
  let runRes = "";
  let runOk = true;
  if (p.run) {
    const rr = spawnSync("node", [jenny, "run", p.entry, ...(p.run === "pass" ? [] : ["--fn", p.run])], { cwd: dir, encoding: "utf8" });
    const ro = (rr.stdout ?? "") + (rr.stderr ?? "");
    if (p.run === "pass") { runOk = rr.status === 0 && /\bpass\b/.test(ro) && !/\bfail\b/.test(ro); runRes = " run=" + rr.status + (runOk ? " pass" : " " + ro.trim().split("\n").slice(0, 3).join(" | ").slice(0, 200)); }
    else { runOk = rr.status === 0; runRes = " run=" + rr.status + " " + ro.trim().split("\n").slice(-1)[0]?.slice(0, 80); }
  }
  const want = p.expect.split(",").sort().join(",");
  let tag;
  if (p.expect === "OBS") { tag = "OBS "; obs++; }
  else { const ok = got === want && runOk; tag = ok ? "OK  " : "MISS"; ok ? pass++ : fail++; }
  console.log(tag + " " + p.id + " expect=" + p.expect + " got=" + got + runRes);
  if (tag !== "OK  " || process.env.V) console.log("     " + p.desc + "\n     " + out.split("\n").filter((l) => /E\d{4}/.test(l)).slice(0, 4).join("\n     "));
  rmSync(dir, { recursive: true, force: true });
}
console.log("符合 " + pass + " / 不符 " + fail + " / 观察 " + obs);
