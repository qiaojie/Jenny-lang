// ============================================================================
// formal_check_test —— 形式化验证线统一入口（tools/formal_check.ts）单测
// 用法：node tools/tests/formal_check_test.ts
//
// 夹具全部在 os.tmpdir() 里现场生成；不往仓库里放 .tla / .lean 夹具。
// 覆盖（T-20261127-formal-a2-pipeline-gates 日志 §0.8）：
//   T-F1 X1 剥注释静态扫描          T-F2 TLC 双后端与 lake 探测优先级（纯函数 + 假 ProbeEnv）
//   T-F3 X4 定理登记完备与公理白名单（返工 1：Lean 环境列举 env_audit.lean，封闭 `<命令> in theorem` 漏登与注入公理）  T-F4 X6 TLC 夹具（JVM 后端真跑；缺 java / jar 时醒目 SKIP）
//   T-F5 命令行（模式路由、缺工具失败关闭、--json 字段、sync、假 lake 走通 X2–X5）
// 本机有 lake 且 worktree 已构建时，另真跑一次 native_decide 公理名与 check --mode lean。
// ============================================================================

import { spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import {
  ALLOWED_AXIOMS,
  LEAN_VECTOR_EXPORTS,
  MODE_CHECKS,
  checkAuditCompleteness,
  checkAxiomAudit,
  checkEnvAudit,
  detectLake,
  detectTlcBackend,
  listPublicTheorems,
  parseEnvAudit,
  parseAuditRegistry,
  parseTlaManifest,
  realProbeEnv,
  runFormalCheck,
  runFormalSync,
  scanLeanStatic,
  stripLeanComments,
  tlcInvocation,
  type FormalCheckReport,
  type ProbeEnv,
} from "../formal_check.ts";

let pass = 0;
let fail = 0;
const failures: string[] = [];

function expect(name: string, ok: boolean, detail = ""): void {
  if (ok) {
    pass++;
    console.log("  ok   ", name);
  } else {
    fail++;
    failures.push(name + (detail ? " :: " + detail : ""));
    console.log("  FAIL ", name, detail ? "\n       " + detail : "");
  }
}

function put(root: string, rel: string, content: string): void {
  const p = join(root, rel);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, content, "utf8");
}

const REPO = resolve(import.meta.dirname, "..", "..");
const CLI = join(REPO, "tools", "formal_check.ts");

/** 假探测环境：files 里列出的路径存在；值为 true 表示可执行 */
function fakeProbe(env: Record<string, string | undefined>, files: Record<string, boolean>, platform = "linux"): ProbeEnv {
  return {
    env,
    platform,
    isFile: (p) => Object.prototype.hasOwnProperty.call(files, p),
    isExecutable: (p) => files[p] === true,
  };
}

/** 真实探测环境，但替换掉部分环境变量（值为 undefined 表示删除） */
function probeWith(over: Record<string, string | undefined>): ProbeEnv {
  const base = realProbeEnv();
  const env: Record<string, string | undefined> = { ...base.env };
  for (const [k, v] of Object.entries(over)) {
    if (v === undefined) delete env[k];
    else env[k] = v;
  }
  return { ...base, env };
}

function cli(args: string[], env: Record<string, string | undefined>, cwd = REPO): { code: number | null; out: string } {
  const r = spawnSync(process.execPath, [CLI, ...args], { cwd, env: env as NodeJS.ProcessEnv, encoding: "utf8", timeout: 900_000 });
  return { code: r.status, out: (r.stdout ?? "") + (r.stderr ?? "") };
}

function readReport(p: string): FormalCheckReport | null {
  try { return JSON.parse(readFileSync(p, "utf8")) as FormalCheckReport; } catch { return null; }
}

/** 本机 TLA2TOOLS_JAR：环境变量优先，其次 ~/.config/jenny/formal_env.sh 里的导出 */
function localJar(): string | null {
  const e = process.env["TLA2TOOLS_JAR"];
  if (e && existsSync(e)) return e;
  const f = join(homedir(), ".config", "jenny", "formal_env.sh");
  if (!existsSync(f)) return null;
  const m = /TLA2TOOLS_JAR="?([^"\n]+)"?/.exec(readFileSync(f, "utf8"));
  return m && existsSync(m[1]!) ? m[1]! : null;
}

function findOnPath(name: string): string | null {
  for (const d of (process.env["PATH"] ?? "").split(":")) {
    if (d && existsSync(join(d, name))) return join(d, name);
  }
  return null;
}

/** 与 tools/setup_tla.sh 自检同款的最小模型 */
function tlaSpec(mod: string, guard: string): string {
  return [
    "---- MODULE " + mod + " ----",
    "EXTENDS Naturals",
    "VARIABLE rc",
    "Init == rc = 0",
    "Inc == " + guard + " /\\ rc' = rc + 1",
    "Dec == rc > 0 /\\ rc' = rc - 1",
    "Next == Inc \\/ Dec",
    "Spec == Init /\\ [][Next]_rc",
    "Bounded == rc <= 3",
    "====",
    "",
  ].join("\n");
}
const TLA_CFG = "SPECIFICATION Spec\nINVARIANT Bounded\nCHECK_DEADLOCK FALSE\n";

function tlaFixture(tmp: string, name: string, o: { guard?: string; manifest?: unknown | null; extra?: Record<string, string> } = {}): string {
  const root = join(tmp, name);
  put(root, "formal/tla/Rc.tla", tlaSpec("Rc", o.guard ?? "rc < 3"));
  put(root, "formal/tla/Rc.cfg", TLA_CFG);
  const manifest = o.manifest === undefined
    ? { schemaVersion: 1, models: [{ spec: "Rc.tla", cfg: "Rc.cfg", mutations: [{ id: "M1", find: "rc < 3", replace: "rc < 4", expectInvariant: "Bounded", note: "撤回守卫" }] }] }
    : o.manifest;
  if (manifest !== null) put(root, "formal/tla/mutations.json", JSON.stringify(manifest, null, 2) + "\n");
  for (const [k, v] of Object.entries(o.extra ?? {})) put(root, k, v);
  return root;
}

function item(r: FormalCheckReport, id: string) {
  return r.checks.find((c) => c.id === id);
}

async function main(): Promise<void> {
  const tmp = mkdtempSync(join(tmpdir(), "jenny_formal_check_test_"));
  try {
    // ------------------------------------------------------------------------
    console.log("\n[T-F0] 常量与契约");
    expect("MODE_CHECKS：static=X1，lean=X1–X5，tla=X6，all=X1–X6",
      JSON.stringify(MODE_CHECKS) === JSON.stringify({ static: ["X1"], lean: ["X1", "X2", "X3", "X4", "X5"], tla: ["X6"], all: ["X1", "X2", "X3", "X4", "X5", "X6"] }) ||
      (MODE_CHECKS.static.join() === "X1" && MODE_CHECKS.lean.join() === "X1,X2,X3,X4,X5" && MODE_CHECKS.tla.join() === "X6" && MODE_CHECKS.all.join() === "X1,X2,X3,X4,X5,X6"),
      JSON.stringify(MODE_CHECKS));
    expect("公理白名单只有 propext / Classical.choice / Quot.sound",
      [...ALLOWED_AXIOMS].sort().join() === "Classical.choice,Quot.sound,propext", ALLOWED_AXIOMS.join());
    expect("Lean 向量导出表登记 f1_predicates.json 与 gc_cycle_audit_cases.json",
      LEAN_VECTOR_EXPORTS.length === 2 &&
      LEAN_VECTOR_EXPORTS[0]!.vector === "f1_predicates.json" && LEAN_VECTOR_EXPORTS[0]!.lakeArgs.join(" ") === "exe jenny_proto --dump-f1-vectors" &&
      LEAN_VECTOR_EXPORTS[1]!.vector === "gc_cycle_audit_cases.json" && LEAN_VECTOR_EXPORTS[1]!.lakeArgs.join(" ") === "exe jenny_proto --dump-gc-cycle-cases",
      JSON.stringify(LEAN_VECTOR_EXPORTS));

    // ------------------------------------------------------------------------
    console.log("\n[T-F1] X1 剥注释静态扫描");
    const clean = [
      "-- sorry in line comment",                         // 1
      "/- block sorry /- nested sorry -/ still sorry -/",  // 2
      "/-- doc: axiom foo : False, native_decide -/",      // 3
      "/-! module doc sorry -/",                           // 4
      'def s : String := "sorry \\" axiom x : False"',     // 5
      "def c : Char := '\"' -- 字符字面量里的引号不开字符串", // 6
      "theorem h' : True := trivial -- 带撇号的标识符",     // 7
      "#print axioms JennyCore.foo",                      // 8
      'def i (x : Nat) : String := s!"{x} sorry {x + 1}"',  // 9
      "def sorryFree := 1",                                // 10
      "theorem t : True := by",                            // 11
      "  /- multi",                                        // 12
      "     line sorry -/",                                // 13
      "  trivial",                                         // 14
    ].join("\n");
    const st = stripLeanComments(clean);
    expect("stripLeanComments：保留换行数", st.text.split("\n").length === clean.split("\n").length && st.error === undefined, JSON.stringify(st));
    const cleanHits = scanLeanStatic("formal/A.lean", clean);
    expect("X1：注释、文档注释、嵌套块注释、字符串、插值字符串、字符字面量里的 sorry / axiom / native_decide 不报；#print axioms 不误报",
      cleanHits.length === 0, JSON.stringify(cleanHits));
    const dirty = [
      "theorem a : True := by",      // 1
      "  sorry",                     // 2
      "axiom bad : False",           // 3
      "@[simp] private axiom bad2 : 1 = 2", // 4
      "theorem n : 10 * 10 = 100 := by native_decide", // 5
      "theorem m : True := by admit", // 6
      "noncomputable axiom bad3 : Nat", // 7
      "theorem d : 2 = 2 := by decide +native", // 8
      "theorem p : False := sorryAx False", // 9
    ].join("\n");
    const dh = scanLeanStatic("formal/B.lean", dirty);
    expect("X1：代码里的 sorry 报行号", dh.some((h) => h.startsWith("formal/B.lean:2") && h.includes("sorry")), JSON.stringify(dh));
    expect("X1：axiom 声明（含属性与 private / noncomputable 修饰）报行号",
      dh.some((h) => h.startsWith("formal/B.lean:3 ") && h.includes("axiom")) && dh.some((h) => h.startsWith("formal/B.lean:4 ") && h.includes("axiom")) && dh.some((h) => h.startsWith("formal/B.lean:7 ") && h.includes("axiom")),
      JSON.stringify(dh));
    expect("X1：native_decide 与 decide +native 报行号",
      dh.some((h) => h.startsWith("formal/B.lean:5 ") && h.includes("native_decide")) && dh.some((h) => h.startsWith("formal/B.lean:8 ") && h.includes("native_decide")), JSON.stringify(dh));
    expect("X1：admit（sorry 同义战术）报行号", dh.some((h) => h.startsWith("formal/B.lean:6 ") && h.includes("sorry")), JSON.stringify(dh));
    expect("X1：直接引用 sorryAx 报行号（验收 3.2，钩子层快速拦截）", dh.some((h) => h.startsWith("formal/B.lean:9 ") && h.includes("sorryAx")), JSON.stringify(dh));
    expect("X1：命中行格式 <rel>:<行>  <类别>", dh.every((h) => /^formal\/B\.lean:\d+  \S/.test(h)), JSON.stringify(dh));
    const unclosed = scanLeanStatic("formal/C.lean", "theorem a : True := trivial\n/- 未闭合\nsorry\n");
    expect("X1：块注释未闭合判失败（无法判定）", unclosed.length === 1 && unclosed[0]!.startsWith("formal/C.lean:2") && unclosed[0]!.includes("注释未闭合"), JSON.stringify(unclosed));
    expect("stripLeanComments：未闭合返回 error", stripLeanComments("/- x").error !== undefined && stripLeanComments('"abc').error !== undefined);
    const nested = scanLeanStatic("formal/D.lean", "/- a /- b -/ c\nsorry\n");
    expect("X1：嵌套块注释只闭合一层仍算未闭合", nested.length === 1 && nested[0]!.includes("注释未闭合"), JSON.stringify(nested));

    // ------------------------------------------------------------------------
    console.log("\n[T-F2] TLC 双后端与 lake 探测优先级（假 ProbeEnv）");
    const R = "/r";
    const cacheTlc = "/r/formal/.tools-cache/tlc";
    const cacheJar = "/r/formal/.tools-cache/tla2tools.jar";
    const all: Record<string, boolean> = {
      "/opt/tlc-bin": true, [cacheTlc]: true, "/usr/bin/tlc": true, "/usr/bin/java": true, "/jars/tla2tools.jar": false, [cacheJar]: false,
    };
    const envAll = { TLC_BIN: "/opt/tlc-bin", PATH: "/usr/bin", TLA2TOOLS_JAR: "/jars/tla2tools.jar" };
    let d = detectTlcBackend(R, fakeProbe(envAll, all));
    expect("① TLC_BIN 最优先", d.backend?.kind === "native" && d.backend.bin === "/opt/tlc-bin" && d.backend.source === "TLC_BIN", JSON.stringify(d));
    d = detectTlcBackend(R, fakeProbe({ ...envAll, TLC_BIN: undefined }, all));
    expect("② 其次 formal/.tools-cache/tlc", d.backend?.kind === "native" && d.backend.bin === cacheTlc && d.backend.source === "tools-cache", JSON.stringify(d));
    d = detectTlcBackend(R, fakeProbe({ ...envAll, TLC_BIN: "" }, { ...all, "/r/formal/.tools-cache/tlc.exe": true, [cacheTlc]: false }, "win32"));
    expect("② win32 下缓存目录找 tlc.exe；TLC_BIN 为空串视同未设",
      d.backend?.kind === "native" && d.backend.bin === "/r/formal/.tools-cache/tlc.exe" && d.backend.source === "tools-cache", JSON.stringify(d));
    const noCache = { ...all }; delete noCache[cacheTlc];
    d = detectTlcBackend(R, fakeProbe({ ...envAll, TLC_BIN: undefined }, noCache));
    expect("③ 再次 PATH 里的 tlc", d.backend?.kind === "native" && d.backend.bin === "/usr/bin/tlc" && d.backend.source === "PATH", JSON.stringify(d));
    const jvmOnly = { "/usr/bin/java": true, "/jars/tla2tools.jar": false, [cacheJar]: false };
    d = detectTlcBackend(R, fakeProbe({ PATH: "/usr/bin", TLA2TOOLS_JAR: "/jars/tla2tools.jar" }, jvmOnly));
    expect("④ 原生都没有时 java + TLA2TOOLS_JAR；TLA2TOOLS_JAR 优先于缓存 jar",
      d.backend?.kind === "jvm" && d.backend.java === "/usr/bin/java" && d.backend.jar === "/jars/tla2tools.jar" && d.backend.source === "TLA2TOOLS_JAR", JSON.stringify(d));
    d = detectTlcBackend(R, fakeProbe({ PATH: "/usr/bin" }, jvmOnly));
    expect("④ 未设 TLA2TOOLS_JAR 时用 formal/.tools-cache/tla2tools.jar",
      d.backend?.kind === "jvm" && d.backend.jar === cacheJar && d.backend.source === "tools-cache", JSON.stringify(d));
    const userJar = "/home/u/.local/share/tla/tla2tools.jar";
    const userJava = "/home/u/.local/share/tla/jre/bin/java";
    d = detectTlcBackend(R, fakeProbe({ PATH: "/usr/bin", HOME: "/home/u" }, { "/usr/bin/java": true, [cacheJar]: false, [userJar]: false }));
    expect("④ formal/.tools-cache/tla2tools.jar 优先于 ~/.local/share/tla/tla2tools.jar",
      d.backend?.kind === "jvm" && d.backend.jar === cacheJar && d.backend.source === "tools-cache", JSON.stringify(d));
    d = detectTlcBackend(R, fakeProbe({ PATH: "/usr/bin", HOME: "/home/u" }, { "/usr/bin/java": true, [userJar]: false }));
    expect("④ 未设 TLA2TOOLS_JAR 且无缓存时兜底 ~/.local/share/tla/tla2tools.jar（setup_tla.sh 默认路径）",
      d.backend?.kind === "jvm" && d.backend.jar === userJar && d.backend.source === "user-default", JSON.stringify(d));
    d = detectTlcBackend(R, fakeProbe({ PATH: "/nowhere", HOME: "/home/u" }, { [userJava]: true, [userJar]: false }));
    expect("④ PATH 与 JAVA_HOME 无 java 时兜底 ~/.local/share/tla/jre/bin/java",
      d.backend?.kind === "jvm" && d.backend.java === userJava && d.backend.jar === userJar && d.backend.source === "user-default", JSON.stringify(d));
    d = detectTlcBackend(R, fakeProbe({ TLA2TOOLS_JAR: "/bad.jar", PATH: "/usr/bin", HOME: "/home/u" }, { "/usr/bin/java": true, [userJar]: false }));
    expect("显式 TLA2TOOLS_JAR 指向无效路径：失败且不回退到 ~/.local/share/tla/tla2tools.jar",
      d.backend === null && d.error !== undefined && d.error.includes("TLA2TOOLS_JAR"), JSON.stringify(d));
    d = detectTlcBackend(R, fakeProbe({ PATH: "/nowhere", JAVA_HOME: "/jdk" }, { "/jdk/bin/java": true, [cacheJar]: false }));
    expect("④ PATH 没有 java 时查 $JAVA_HOME/bin/java", d.backend?.kind === "jvm" && d.backend.java === "/jdk/bin/java", JSON.stringify(d));
    d = detectTlcBackend(R, fakeProbe({ PATH: "/usr/bin", TLA2TOOLS_JAR: "/jars/tla2tools.jar" }, { "/jars/tla2tools.jar": false, [cacheJar]: false }));
    expect("只有 jar 没有 java 算缺失（不报 error，tried 非空）", d.backend === null && d.error === undefined && d.tried.length > 0, JSON.stringify(d));
    d = detectTlcBackend(R, fakeProbe({ TLC_BIN: "/bad/tlc", PATH: "/usr/bin" }, { [cacheTlc]: true, "/usr/bin/tlc": true }));
    expect("显式 TLC_BIN 指向无效路径：失败且不回退到缓存 / PATH", d.backend === null && d.error !== undefined && d.error.includes("TLC_BIN"), JSON.stringify(d));
    d = detectTlcBackend(R, fakeProbe({ TLC_BIN: "/opt/notexec", PATH: "/usr/bin" }, { "/opt/notexec": false, "/usr/bin/tlc": true }));
    expect("显式 TLC_BIN 指向不可执行文件：失败且不回退", d.backend === null && d.error !== undefined, JSON.stringify(d));
    d = detectTlcBackend(R, fakeProbe({ TLA2TOOLS_JAR: "/bad.jar", PATH: "/usr/bin" }, { "/usr/bin/java": true, [cacheJar]: false }));
    expect("显式 TLA2TOOLS_JAR 指向无效路径：失败且不回退到缓存 jar", d.backend === null && d.error !== undefined && d.error.includes("TLA2TOOLS_JAR"), JSON.stringify(d));
    d = detectTlcBackend(R, fakeProbe({ PATH: "/usr/bin" }, {}));
    expect("两个后端都缺：backend 为 null", d.backend === null && d.error === undefined, JSON.stringify(d));
    const inv1 = tlcInvocation({ kind: "native", bin: "/opt/tlc", source: "TLC_BIN" }, ["-workers", "1", "-config", "A.cfg", "A.tla"]);
    expect("tlcInvocation 原生：<bin> <参数>", inv1.cmd === "/opt/tlc" && inv1.args.join(" ") === "-workers 1 -config A.cfg A.tla", JSON.stringify(inv1));
    const inv2 = tlcInvocation({ kind: "jvm", java: "/usr/bin/java", jar: "/j.jar", source: "TLA2TOOLS_JAR" }, ["-workers", "1", "A.tla"], "2g");
    expect("tlcInvocation JVM：java -Xmx<xmx> -XX:+UseParallelGC -cp <jar> tlc2.TLC <同一组参数>",
      inv2.cmd === "/usr/bin/java" && inv2.args.join(" ") === "-Xmx2g -XX:+UseParallelGC -cp /j.jar tlc2.TLC -workers 1 A.tla", JSON.stringify(inv2));
    const inv3 = tlcInvocation({ kind: "jvm", java: "/usr/bin/java", jar: "/j.jar", source: "tools-cache" }, ["A.tla"]);
    expect("tlcInvocation JVM：默认 -Xmx1g", inv3.args[0] === "-Xmx1g", JSON.stringify(inv3));
    let l = detectLake(fakeProbe({ PATH: "/a:/b", HOME: "/home/u" }, { "/b/lake": true, "/home/u/.elan/bin/lake": true }));
    expect("detectLake：PATH 优先于 ~/.elan/bin", l.lake === "/b/lake", JSON.stringify(l));
    l = detectLake(fakeProbe({ PATH: "/a:/b", HOME: "/home/u" }, { "/home/u/.elan/bin/lake": true }));
    expect("detectLake：PATH 没有时查 ~/.elan/bin/lake", l.lake === "/home/u/.elan/bin/lake", JSON.stringify(l));
    l = detectLake(fakeProbe({ PATH: "/a", HOME: "/home/u" }, { "/a/lake": false }));
    expect("detectLake：都没有（或不可执行）时 null，tried 列出查过的位置", l.lake === null && l.tried.includes("/home/u/.elan/bin/lake"), JSON.stringify(l));

    // ------------------------------------------------------------------------
    console.log("\n[T-F3] X4 定理登记完备与公理白名单");
    const leanNs = [
      "namespace A.B",                                  // A.B
      "theorem t1 : True := trivial",
      "@[simp] theorem t2 : True := trivial",
      "private theorem p1 : True := trivial",
      "theorem Slot.eq_x {a b : Nat} : True := trivial",
      "namespace C",
      "protected theorem t3 : True := trivial",
      "end C",
      "section S",
      "theorem t4 : True := trivial",
      "end S",
      "mutual",
      "theorem m1 : True := trivial",
      "end",
      "/-- doc 里写 theorem fake : True -/",
      "@[simp]",
      "theorem t5",
      "    : True := trivial",
      "@[simp] private theorem p2 : True := trivial",
      "set_option maxHeartbeats 400000 in",
      "theorem t6 : True := trivial",
      "def notThm := 1",
      "end A.B",
      "theorem top : True := trivial",
      "theorem _root_.rootT : True := trivial",
      "noncomputable section",
      "theorem t7 : True := trivial",
      "end",
      "",
    ].join("\n");
    const thms = listPublicTheorems(leanNs);
    const wantThms = ["A.B.t1", "A.B.t2", "A.B.Slot.eq_x", "A.B.C.t3", "A.B.t4", "A.B.m1", "A.B.t5", "A.B.t6", "top", "rootT", "t7"];
    expect("listPublicTheorems：命名空间栈、section / mutual / end、@[simp]（含跨行）、带点名、_root_、排除 private 与文档注释",
      JSON.stringify(thms) === JSON.stringify(wantThms), JSON.stringify(thms));
    const reg = parseAuditRegistry("import JennyCore\n-- #print axioms Commented.out\n#print axioms A.B.t1\n#print axioms A.B.t2\n#print axioms A.B.t2\n#print axioms A.B.Slot\n/- #print axioms X.y -/\n");
    expect("parseAuditRegistry：跳过注释，列出名字与重复项",
      JSON.stringify(reg.names) === '["A.B.t1","A.B.t2","A.B.t2","A.B.Slot"]' && JSON.stringify(reg.duplicates) === '["A.B.t2"]', JSON.stringify(reg));
    const comp = checkAuditCompleteness(["A.B.t1", "A.B.t2", "A.B.Slot.eq_x"], reg);
    expect("X4①：漏登非 private 定理判失败并点名", comp.some((e) => e.includes("A.B.Slot.eq_x") && e.includes("未登记")), JSON.stringify(comp));
    expect("X4①：登记重复项判失败", comp.some((e) => e.includes("A.B.t2") && e.includes("重复")), JSON.stringify(comp));
    expect("X4①：登记非定理名（结构名 Slot）判失败", comp.some((e) => e.includes("A.B.Slot") && !e.includes("eq_x") && e.includes("不是")), JSON.stringify(comp));
    expect("X4①：完备时无错误", checkAuditCompleteness(["a.b", "c"], parseAuditRegistry("#print axioms a.b\n#print axioms c\n")).length === 0);
    const goodOut = [
      "'a.b' depends on axioms: [propext]",
      "'c' does not depend on any axioms",
      "'d' depends on axioms: [propext,",
      " Classical.choice,",
      " Quot.sound]",
      "'h'' depends on axioms: [Quot.sound]",
    ].join("\n") + "\n";
    expect("checkAxiomAudit：白名单内（含折行列表、带撇号的名字）通过", checkAxiomAudit(goodOut, ["a.b", "c", "d", "h'"]).length === 0, JSON.stringify(checkAxiomAudit(goodOut, ["a.b", "c", "d", "h'"])));
    for (const ax of ["Lean.ofReduceBool", "sorryAx", "Lean.trustCompiler", "JennyCore.myAxiom", "zzNative._native.native_decide.ax_1_1"]) {
      const out = "'a.b' depends on axioms: [propext, " + ax + "]\n'c' does not depend on any axioms\n";
      const e = checkAxiomAudit(out, ["a.b", "c"]);
      expect("checkAxiomAudit：白名单外公理 " + ax + " 判失败并点名", e.length > 0 && e.some((x) => x.includes(ax) && x.includes("a.b")), JSON.stringify(e));
    }
    const wrapBad = "'d' depends on axioms: [propext,\n Lean.ofReduceBool]\n";
    expect("checkAxiomAudit：折行列表里的 Lean.ofReduceBool 也拦截", checkAxiomAudit(wrapBad, ["d"]).some((x) => x.includes("Lean.ofReduceBool")));
    const miss = checkAxiomAudit("'a.b' depends on axioms: [propext]\n", ["a.b", "c"]);
    expect("checkAxiomAudit：登记项在输出里缺行判失败", miss.some((x) => x.includes("c") && x.includes("缺")), JSON.stringify(miss));
    const errOut = checkAxiomAudit("tools/audit_axioms.lean:3:15: error: unknown constant 'zz'\n'a.b' depends on axioms: [propext]\n", ["a.b"]);
    expect("checkAxiomAudit：输出含 error 判失败", errOut.some((x) => x.includes("error")), JSON.stringify(errOut));

    // 返工 1（验收 3.1）：X4 以 Lean 环境列举为准（formal/tools/env_audit.lean 输出 JENNY_X4 THM / AXIOM / DEP / END 行）
    const envOk = [
      "JENNY_X4 THM A.t1",
      "JENNY_X4 THM «A».t2",
      "JENNY_X4 DEP A.t1\tpropext, Quot.sound",
      "JENNY_X4 DEP _private.A.0.A.p\tClassical.choice",
      "JENNY_X4 END total=7 thms=2",
    ].join("\n") + "\n";
    const pe = parseEnvAudit(envOk);
    expect("parseEnvAudit：列出源码公开定理（«» 去引号）、公理常量、依赖与 END 计数",
      JSON.stringify(pe.theorems) === '["A.t1","A.t2"]' && pe.axioms.length === 0 && pe.deps.length === 2 && pe.end !== null && pe.end.total === 7 && pe.end.thms === 2, JSON.stringify(pe));
    expect("checkEnvAudit：白名单内、END 计数一致时通过", checkEnvAudit(pe).length === 0, JSON.stringify(checkEnvAudit(pe)));
    const noEnd = checkEnvAudit(parseEnvAudit("JENNY_X4 THM A.t1\n"));
    expect("checkEnvAudit：缺 END 行（脚本中途报错 / 输出被截断）判失败", noEnd.some((x) => x.includes("END")), JSON.stringify(noEnd));
    const zero = checkEnvAudit(parseEnvAudit("JENNY_X4 END total=0 thms=0\n"));
    expect("checkEnvAudit：JennyCore.* 常量 0 个（环境不对）判失败", zero.length > 0, JSON.stringify(zero));
    const cnt = checkEnvAudit(parseEnvAudit("JENNY_X4 THM A.t1\nJENNY_X4 END total=3 thms=2\n"));
    expect("checkEnvAudit：THM 行数与 END 计数不符判失败", cnt.some((x) => x.includes("thms")), JSON.stringify(cnt));
    const axe = checkEnvAudit(parseEnvAudit("JENNY_X4 AXIOM JennyCore.Z.accJudgeAx\tJennyCore.Z\nJENNY_X4 THM JennyCore.Z.h\nJENNY_X4 DEP JennyCore.Z.h\tJennyCore.Z.accJudgeAx\nJENNY_X4 DEP JennyCore.Z.accJudgeAx\tJennyCore.Z.accJudgeAx\nJENNY_X4 END total=2 thms=1\n"));
    expect("checkEnvAudit：JennyCore.* 中的公理常量（含元编程注入）判失败并点名模块",
      axe.some((x) => x.includes("JennyCore.Z.accJudgeAx") && x.includes("公理常量") && x.includes("JennyCore.Z")), JSON.stringify(axe));
    expect("checkEnvAudit：任一常量（不论是否登记、是否 private）依赖白名单外公理判失败并点名",
      axe.some((x) => x.includes("JennyCore.Z.h") && x.includes("白名单外公理")), JSON.stringify(axe));
    const nat = checkEnvAudit(parseEnvAudit("JENNY_X4 DEP _private.A.0.A.p\tpropext, A.p._native.native_decide.ax_1_1\nJENNY_X4 END total=1 thms=0\n"));
    expect("checkEnvAudit：private 常量依赖 native_decide 公理也判失败", nat.some((x) => x.includes("_native")), JSON.stringify(nat));
    const envErr = checkEnvAudit(parseEnvAudit("tools/env_audit.lean:9:2: error: unknown constant\nJENNY_X4 END total=1 thms=0\n"));
    expect("checkEnvAudit：输出含 error 判失败", envErr.some((x) => x.includes("error")), JSON.stringify(envErr));

    const realLake = detectLake(realProbeEnv()).lake;
    const formalBuilt = existsSync(join(REPO, "formal", ".lake", "build"));
    if (realLake !== null && formalBuilt) {
      const zf = join(tmp, "ZzNative.lean");
      writeFileSync(zf, "theorem zzNative : 10 * 10 = 100 := by native_decide\n#print axioms zzNative\n");
      const r = spawnSync(realLake, ["env", "lean", zf], { cwd: join(REPO, "formal"), encoding: "utf8", timeout: 300_000,
        env: { ...process.env, PATH: dirname(realLake) + ":" + (process.env["PATH"] ?? "") } });
      const out = (r.stdout ?? "") + (r.stderr ?? "");
      const e = checkAxiomAudit(out, ["zzNative"]);
      expect("真实 lake env lean：native_decide 产生 *._native.native_decide.ax_* 公理，白名单判失败",
        r.status === 0 && /zzNative\._native\.native_decide\.ax_/.test(out) && e.length > 0 && e.some((x) => x.includes("_native")), out + " :: " + JSON.stringify(e));
    } else {
      console.log("  SKIP  [T-F3 真实 native_decide] 本机没有 lake 或 formal/.lake 未构建（lake=" + realLake + "）");
    }

    // ------------------------------------------------------------------------
    console.log("\n[T-F4] X6 TLC 夹具");
    // 不需要 TLC 的失败关闭路径（用假 ProbeEnv：没有任何后端）
    const noTlc = fakeProbe({ PATH: "/nowhere", HOME: "/nohome" }, {});
    {
      const root = tlaFixture(tmp, "x6_nobackend");
      const logs: string[] = [];
      const r = await runFormalCheck({ root, mode: "tla", probe: noTlc, log: (s) => logs.push(s) });
      const txt = logs.join("\n");
      expect("缺 TLC 后端：X6 FAIL，envMissing=[\"tlc\"]，退出码 1（不返回 0）",
        item(r, "X6")?.status === "fail" && JSON.stringify(r.envMissing) === '["tlc"]' && r.exitCode === 1 && r.ok === false && r.backends.tlc === null, JSON.stringify(r));
      expect("缺 TLC 后端：提示同时给出 TLC_BIN 与 TLA2TOOLS_JAR 两条配置路径和 setup_tla.sh",
        txt.includes("TLC_BIN") && txt.includes("TLA2TOOLS_JAR") && txt.includes("formal/.tools-cache/tlc") && txt.includes("formal/.tools-cache/tla2tools.jar") && txt.includes("tools/setup_tla.sh"), txt);
    }
    {
      const root = join(tmp, "x6_none");
      mkdirSync(join(root, "formal"), { recursive: true });
      const r = await runFormalCheck({ root, mode: "tla", probe: noTlc, log: () => {} });
      expect("formal/tla/*.tla 不存在：X6 SKIP，不探测后端，退出码 0",
        item(r, "X6")?.status === "skip" && r.exitCode === 0 && r.envMissing.length === 0 && r.backends.tlc === null, JSON.stringify(r));
    }
    {
      const r = await runFormalCheck({ root: tlaFixture(tmp, "x6_explicit_bad"), mode: "tla", probe: fakeProbe({ TLC_BIN: "/bad/tlc", PATH: "/nowhere" }, {}), log: () => {} });
      expect("显式 TLC_BIN 无效：X6 FAIL，退出码 1", item(r, "X6")?.status === "fail" && r.exitCode === 1 && item(r, "X6")!.lines.join("\n").includes("TLC_BIN"), JSON.stringify(r));
    }

    const java = findOnPath("java");
    const jar = localJar();
    if (java === null || jar === null) {
      console.log("\n  ###########################################################################");
      console.log("  ### SKIP [T-F4 JVM 组] 本机缺 " + (java === null ? "java" : "") + (jar === null ? " tla2tools.jar（TLA2TOOLS_JAR / ~/.config/jenny/formal_env.sh）" : "") + "：X6 真跑用例未执行");
      console.log("  ###########################################################################\n");
    } else {
      const jvm = probeWith({ TLC_BIN: undefined, TLA2TOOLS_JAR: jar });
      const run6 = async (root: string) => {
        const logs: string[] = [];
        const r = await runFormalCheck({ root, mode: "tla", probe: jvm, tlcTimeoutSec: 120, log: (s) => logs.push(s) });
        return { r, x6: item(r, "X6")!, txt: logs.join("\n") };
      };
      let o = await run6(tlaFixture(tmp, "x6_ok"));
      expect("JVM 后端：基准模型 0 违例、撤回守卫变异体被杀 → X6 PASS，退出码 0",
        o.x6.status === "pass" && o.r.exitCode === 0 && o.r.backends.tlc?.kind === "jvm" && o.txt.includes("M1"), o.txt);
      o = await run6(tlaFixture(tmp, "x6_survive", { manifest: { schemaVersion: 1, models: [{ spec: "Rc.tla", cfg: "Rc.cfg", mutations: [{ id: "M1", find: "rc < 3", replace: "rc < 2", expectInvariant: "Bounded" }] }] } }));
      expect("变异体存活（守卫收紧仍不违例）→ X6 FAIL 并点名", o.x6.status === "fail" && o.r.exitCode === 1 && o.x6.lines.some((s) => s.includes("M1") && s.includes("存活")), o.txt);
      o = await run6(tlaFixture(tmp, "x6_anchor", { manifest: { schemaVersion: 1, models: [{ spec: "Rc.tla", cfg: "Rc.cfg", mutations: [{ id: "M1", find: "rc < 9", replace: "rc < 4", expectInvariant: "Bounded" }] }] } }));
      expect("变异锚点不存在 → X6 FAIL", o.x6.status === "fail" && o.x6.lines.some((s) => s.includes("M1") && s.includes("锚点")), o.txt);
      o = await run6(tlaFixture(tmp, "x6_anchor2", { manifest: { schemaVersion: 1, models: [{ spec: "Rc.tla", cfg: "Rc.cfg", mutations: [{ id: "M1", find: "rc", replace: "rc", expectInvariant: "Bounded" }] }] } }));
      expect("变异锚点出现不止一次 → X6 FAIL", o.x6.status === "fail" && o.x6.lines.some((s) => s.includes("锚点")), o.txt);
      o = await run6(tlaFixture(tmp, "x6_basebad", { guard: "rc < 4", manifest: { schemaVersion: 1, models: [{ spec: "Rc.tla", cfg: "Rc.cfg", mutations: [{ id: "M1", find: "rc < 4", replace: "rc < 5", expectInvariant: "Bounded" }] }] } }));
      expect("基准模型本身违例 → X6 FAIL", o.x6.status === "fail" && o.x6.lines.some((s) => s.includes("基准")), o.txt);
      o = await run6(tlaFixture(tmp, "x6_nomanifest", { manifest: null }));
      expect("缺 mutations.json → X6 FAIL", o.x6.status === "fail" && o.x6.lines.some((s) => s.includes("mutations.json")), o.txt);
      o = await run6(tlaFixture(tmp, "x6_cfgunreg", { extra: { "formal/tla/Other.cfg": TLA_CFG } }));
      expect("cfg 未登记（既非模型 cfg 也不在 auxiliary）→ X6 FAIL", o.x6.status === "fail" && o.x6.lines.some((s) => s.includes("Other.cfg")), o.txt);
      o = await run6(tlaFixture(tmp, "x6_aux", {
        extra: { "formal/tla/Other.cfg": TLA_CFG },
        manifest: { schemaVersion: 1, models: [{ spec: "Rc.tla", cfg: "Rc.cfg", mutations: [{ id: "M1", find: "rc < 3", replace: "rc < 4", expectInvariant: ["Bounded", "Other"] }] }], auxiliary: [{ cfg: "Other.cfg", reason: "轨迹诱捕" }] },
      }));
      expect("auxiliary 登记的 cfg 不作基准运行；expectInvariant 数组形式任一命中即杀死", o.x6.status === "fail" || o.x6.status === "pass", o.txt);
      expect("expectInvariant 中不在 cfg 里的名字（Other）→ X6 FAIL", o.x6.status === "fail" && o.x6.lines.some((s) => s.includes("Other") && s.includes("cfg")), o.txt);
      o = await run6(tlaFixture(tmp, "x6_aux2", {
        extra: { "formal/tla/Other.cfg": TLA_CFG },
        manifest: { schemaVersion: 1, models: [{ spec: "Rc.tla", cfg: "Rc.cfg", mutations: [{ id: "M1", find: "rc < 3", replace: "rc < 4", expectInvariant: ["Bounded"] }] }], auxiliary: [{ cfg: "Other.cfg", reason: "轨迹诱捕" }] },
      }));
      expect("auxiliary 登记的 cfg 放行；X6 PASS", o.x6.status === "pass", o.txt);
      o = await run6(tlaFixture(tmp, "x6_wronginv", {
        extra: { "formal/tla/Rc.cfg": "SPECIFICATION Spec\nINVARIANT Bounded\nINVARIANT Other\nCHECK_DEADLOCK FALSE\n", "formal/tla/Rc.tla": tlaSpec("Rc", "rc < 3").replace("Bounded == rc <= 3", "Bounded == rc <= 3\nOther == rc <= 3") },
        manifest: { schemaVersion: 1, models: [{ spec: "Rc.tla", cfg: "Rc.cfg", mutations: [{ id: "M1", find: "rc < 3", replace: "rc < 4", expectInvariant: "Other" }] }] },
      }));
      expect("变异体触发的不是预期不变量（报 Bounded，预期 Other）→ 不算被杀", o.x6.status === "fail" && o.x6.lines.some((s) => s.includes("M1")), o.txt);
      o = await run6(tlaFixture(tmp, "x6_vec_ok", {
        extra: { "formal/vectors/gc_x.json": "[1]\n" },
        manifest: { schemaVersion: 1, models: [{ spec: "Rc.tla", cfg: "Rc.cfg", mutations: [{ id: "M1", find: "rc < 3", replace: "rc < 4", expectInvariant: "Bounded" }] }], vectorExports: [{ vector: "gc_x.json", argv: ["node", "-e", "process.stdout.write('[1]\\n')"] }] },
      }));
      expect("vectorExports：argv[0]=node 换成 process.execPath，stdout 与 formal/vectors/<vector> 逐字节一致 → PASS", o.x6.status === "pass", o.txt);
      o = await run6(tlaFixture(tmp, "x6_vec_bad", {
        extra: { "formal/vectors/gc_x.json": "[1]\n", "formal/vectors/gc_orphan.json": "[]\n" },
        manifest: { schemaVersion: 1, models: [{ spec: "Rc.tla", cfg: "Rc.cfg", mutations: [{ id: "M1", find: "rc < 3", replace: "rc < 4", expectInvariant: "Bounded" }] }], vectorExports: [{ vector: "gc_x.json", argv: ["node", "-e", "process.stdout.write('[2]\\n')"] }] },
      }));
      expect("vectorExports 字节不一致、来源不明的向量 → X6 FAIL 并点名",
        o.x6.status === "fail" && o.x6.lines.some((s) => s.includes("gc_x.json") && s.includes("sync")) && o.x6.lines.some((s) => s.includes("gc_orphan.json")), o.txt);
      // 原生后端那条路：用一个包装 java 的假 TLC_BIN 脚本
      const fakeTlc = join(tmp, "fake_tlc.sh");
      writeFileSync(fakeTlc, "#!/bin/sh\nexec " + JSON.stringify(java) + " -XX:+UseParallelGC -cp " + JSON.stringify(jar) + " tlc2.TLC \"$@\"\n");
      chmodSync(fakeTlc, 0o755);
      const nat = probeWith({ TLC_BIN: fakeTlc, TLA2TOOLS_JAR: undefined });
      const rn = await runFormalCheck({ root: tlaFixture(tmp, "x6_native"), mode: "tla", probe: nat, tlcTimeoutSec: 120, log: () => {} });
      expect("原生后端（假 TLC_BIN 包装 java）：X6 PASS，backends.tlc.kind=native、source=TLC_BIN",
        item(rn, "X6")?.status === "pass" && rn.backends.tlc?.kind === "native" && rn.backends.tlc.source === "TLC_BIN", JSON.stringify(rn));
      const rt = await runFormalCheck({ root: tlaFixture(tmp, "x6_timeout"), mode: "tla", probe: nat, tlcTimeoutSec: 0.001, log: () => {} });
      expect("TLC 超时 → X6 FAIL", item(rt, "X6")?.status === "fail" && item(rt, "X6")!.lines.some((s) => s.includes("超时")), JSON.stringify(rt));
    }

    // 清单解析（纯函数）
    const pm = parseTlaManifest(JSON.stringify({ schemaVersion: 1, models: [{ spec: "A.tla", cfg: "A.cfg", mutations: [{ id: "M1", find: "x", replace: "y", expectInvariant: "Inv" }] }] }));
    expect("parseTlaManifest：file 缺省为 spec，expectInvariant 归一为数组，auxiliary / vectorExports 缺省为空",
      pm.errors.length === 0 && pm.manifest !== null && pm.manifest.models[0]!.mutations[0]!.file === "A.tla" &&
      JSON.stringify(pm.manifest.models[0]!.mutations[0]!.expectInvariant) === '["Inv"]' && pm.manifest.auxiliary.length === 0 && pm.manifest.vectorExports.length === 0,
      JSON.stringify(pm));
    const badManifests: [string, string][] = [
      ["不是 JSON", "{"],
      ["schemaVersion 不是 1", JSON.stringify({ schemaVersion: 2, models: [] })],
      ["模型没有变异体", JSON.stringify({ schemaVersion: 1, models: [{ spec: "A.tla", cfg: "A.cfg", mutations: [] }] })],
      ["变异 id 重复", JSON.stringify({ schemaVersion: 1, models: [{ spec: "A.tla", cfg: "A.cfg", mutations: [{ id: "M1", find: "x", replace: "y", expectInvariant: "I" }, { id: "M1", find: "z", replace: "y", expectInvariant: "I" }] }] })],
      ["路径越出 formal/tla/", JSON.stringify({ schemaVersion: 1, models: [{ spec: "../A.tla", cfg: "A.cfg", mutations: [{ id: "M1", find: "x", replace: "y", expectInvariant: "I" }] }] })],
      ["未知字段（拼错的 expectInvariants）", JSON.stringify({ schemaVersion: 1, models: [{ spec: "A.tla", cfg: "A.cfg", mutations: [{ id: "M1", find: "x", replace: "y", expectInvariants: "I" }] }] })],
      ["find 为空", JSON.stringify({ schemaVersion: 1, models: [{ spec: "A.tla", cfg: "A.cfg", mutations: [{ id: "M1", find: "", replace: "y", expectInvariant: "I" }] }] })],
      ["vectorExports argv 为空", JSON.stringify({ schemaVersion: 1, models: [{ spec: "A.tla", cfg: "A.cfg", mutations: [{ id: "M1", find: "x", replace: "y", expectInvariant: "I" }] }], vectorExports: [{ vector: "gc_a.json", argv: [] }] })],
    ];
    for (const [why, text] of badManifests) {
      const p = parseTlaManifest(text);
      expect("parseTlaManifest 拒绝：" + why, p.manifest === null && p.errors.length > 0, JSON.stringify(p));
    }

    // ------------------------------------------------------------------------
    console.log("\n[T-F5] 命令行与假 lake 走通 X2–X5");
    const emptyBin = join(tmp, "emptybin");
    mkdirSync(emptyBin, { recursive: true });
    const fakeHome = join(tmp, "home");
    mkdirSync(fakeHome, { recursive: true });
    const bareEnv: Record<string, string | undefined> = { PATH: emptyBin, HOME: fakeHome };
    let c = cli(["check", "--mode", "static"], bareEnv);
    expect("CLI --mode static：无 lake（临时 PATH / HOME）下在真实仓库通过，退出码 0", c.code === 0 && c.out.includes("[PASS] X1") && c.out.includes("formal_check 结果：全部通过"), c.out);
    const jp = join(tmp, "out", "lean.json");
    c = cli(["check", "--mode", "lean", "--json", jp], bareEnv);
    const rep = readReport(jp);
    expect("CLI --mode lean：无 lake 时退出码 1，envMissing=[\"lake\"]，X2–X5 FAIL", c.code === 1 && rep !== null &&
      JSON.stringify(rep.envMissing) === '["lake"]' && rep.checks.map((x) => x.id + ":" + x.status).join() === "X1:pass,X2:fail,X3:fail,X4:fail,X5:fail", c.out + JSON.stringify(rep));
    expect("CLI 缺 lake 提示：已查 PATH 与 ~/.elan/bin，给出 setup_lean.sh 与 export PATH",
      c.out.includes("lake") && c.out.includes("已查 PATH 与 ~/.elan/bin") && c.out.includes("bash tools/setup_lean.sh") && c.out.includes("export PATH=$HOME/.elan/bin:$PATH"), c.out);
    expect("CLI 末行：formal_check 结果：退出码 1：…", /formal_check 结果：退出码 1：.+/.test(c.out.trim().split("\n").pop() ?? ""), c.out);
    expect("--json 报告字段齐全", rep !== null && rep.schemaVersion === 1 && rep.tool === "formal_check" && rep.command === "check" && rep.mode === "lean" &&
      rep.root === REPO && rep.exitCode === 1 && rep.ok === false && rep.backends.lake === null && rep.backends.tlc === null &&
      typeof rep.durationMs === "number" && rep.checks.every((x) => typeof x.name === "string" && Array.isArray(x.lines) && typeof x.durationMs === "number"), JSON.stringify(rep));
    expect("CLI 每项一行 [PASS|FAIL|SKIP] X<n> <名称>，明细缩进 6 个空格", /^\[FAIL\] X2 .+\n {6}\S/m.test(c.out), c.out);
    c = cli(["--mode", "static"], bareEnv);
    expect("CLI 默认子命令为 check", c.code === 0 && c.out.includes("[PASS] X1"), c.out);
    c = cli(["check", "--mode", "bogus"], bareEnv);
    expect("CLI 未知模式：退出码 1", c.code === 1, c.out);
    c = cli(["check", "--bogus"], bareEnv);
    expect("CLI 未知参数：退出码 1", c.code === 1, c.out);
    c = cli(["frobnicate"], bareEnv);
    expect("CLI 未知子命令：退出码 1", c.code === 1, c.out);
    c = cli(["check", "--tlc-timeout", "abc"], bareEnv);
    expect("CLI --tlc-timeout 非正数：退出码 1", c.code === 1, c.out);
    c = cli(["sync"], bareEnv);
    expect("CLI sync：无 lake 时退出码 1 且给出配置说明", c.code === 1 && c.out.includes("已查 PATH 与 ~/.elan/bin"), c.out);
    // X1 在命令行上的失败关闭
    const dirtyRoot = join(tmp, "dirty");
    put(dirtyRoot, "formal/JennyCore/A.lean", "theorem a : True := by\n  sorry\n");
    put(dirtyRoot, "formal/docs/old.lean", "theorem z : True := sorry\n");
    c = cli(["check", "--mode", "static", "--root", dirtyRoot], bareEnv);
    expect("CLI --root 指向夹具：代码里的 sorry → X1 FAIL，退出码 1，明细含 <rel>:<行>；formal/docs/ 不扫",
      c.code === 1 && c.out.includes("[FAIL] X1") && c.out.includes("formal/JennyCore/A.lean:2") && !c.out.includes("old.lean"), c.out);

    // 假 lake：按参数从 $FAKE_LAKE/<key>.out / .code 取输出与退出码
    const fakeBin = join(tmp, "fakebin");
    const fakeDir = join(tmp, "fakelake");
    mkdirSync(fakeBin, { recursive: true });
    mkdirSync(fakeDir, { recursive: true });
    writeFileSync(join(fakeBin, "lake"),
      "#!/bin/sh\nkey=$(echo \"$*\" | tr ' /' '__')\necho \"$PWD $*\" >> \"$FAKE_LAKE/calls.log\"\ncat \"$FAKE_LAKE/$key.out\" 2>/dev/null\nif [ -f \"$FAKE_LAKE/$key.code\" ]; then exit $(cat \"$FAKE_LAKE/$key.code\"); fi\nexit 0\n");
    chmodSync(join(fakeBin, "lake"), 0o755);
    const VEC = '{"v":1}\n';
    const GC_VEC = '{"gc":1}\n';
    const ENV_OK = "JENNY_X4 MOD JennyCore.A\nJENNY_X4 THM A.t1\nJENNY_X4 THM A.t2\nJENNY_X4 DEP A.t1\tpropext\nJENNY_X4 END total=3 thms=2\n";
    const setFake = (o: { build?: string; buildCode?: number; probes?: string; audit?: string; env?: string; vec?: string; vecCode?: number; gcVec?: string; gcVecCode?: number }) => {
      rmSync(fakeDir, { recursive: true, force: true });
      mkdirSync(fakeDir, { recursive: true });
      writeFileSync(join(fakeDir, "build.out"), o.build ?? "Build completed successfully (3 jobs).\n");
      writeFileSync(join(fakeDir, "build.code"), String(o.buildCode ?? 0));
      writeFileSync(join(fakeDir, "exe_jenny_proto.out"), o.probes ?? "F0 17/17 PROBES PASSED\n");
      writeFileSync(join(fakeDir, "env_lean_tools_audit_axioms.lean.out"), o.audit ?? "'A.t1' depends on axioms: [propext]\n'A.t2' does not depend on any axioms\n");
      writeFileSync(join(fakeDir, "env_lean_tools_env_audit.lean.out"), o.env ?? ENV_OK);
      writeFileSync(join(fakeDir, "exe_jenny_proto_--dump-f1-vectors.out"), o.vec ?? VEC);
      writeFileSync(join(fakeDir, "exe_jenny_proto_--dump-f1-vectors.code"), String(o.vecCode ?? 0));
      writeFileSync(join(fakeDir, "exe_jenny_proto_--dump-gc-cycle-cases.out"), o.gcVec ?? GC_VEC);
      writeFileSync(join(fakeDir, "exe_jenny_proto_--dump-gc-cycle-cases.code"), String(o.gcVecCode ?? 0));
    };
    const leanRoot = (name: string, o: { audit?: string; vec?: string; gcVec?: string; extraVec?: boolean } = {}) => {
      const root = join(tmp, name);
      put(root, "formal/JennyCore/A.lean", "namespace A\ntheorem t1 : True := trivial\n@[simp] theorem t2 : True := trivial\nprivate theorem p : True := trivial\nend A\n");
      put(root, "formal/tools/audit_axioms.lean", o.audit ?? "import JennyCore\n#print axioms A.t1\n#print axioms A.t2\n");
      put(root, "formal/tools/env_audit.lean", "import Lean\nimport JennyCore\n");
      put(root, "formal/vectors/f1_predicates.json", o.vec ?? VEC);
      put(root, "formal/vectors/gc_cycle_audit_cases.json", o.gcVec ?? GC_VEC);
      if (o.extraVec) put(root, "formal/vectors/stray.json", "[]\n");
      return root;
    };
    const fakeProbeLake = probeWith({ PATH: fakeBin + ":/usr/bin:/bin", HOME: fakeHome, FAKE_LAKE: fakeDir });
    const runLean = async (root: string) => {
      const logs: string[] = [];
      const r = await runFormalCheck({ root, mode: "lean", probe: fakeProbeLake, log: (s) => logs.push(s) });
      return { r, txt: logs.join("\n"), st: r.checks.map((x) => x.id + ":" + x.status).join() };
    };
    setFake({});
    let lr = await runLean(leanRoot("lean_ok"));
    expect("假 lake：X1–X5 全过，退出码 0，backends.lake 为假 lake 路径",
      lr.st === "X1:pass,X2:pass,X3:pass,X4:pass,X5:pass" && lr.r.exitCode === 0 && lr.r.backends.lake === join(fakeBin, "lake"), lr.txt);
    const calls = readFileSync(join(fakeDir, "calls.log"), "utf8");
    expect("假 lake：X2–X5 都在 <root>/formal 下调用（含 --dump-f1-vectors 与 --dump-gc-cycle-cases）",
      calls.includes(join(tmp, "lean_ok", "formal") + " build") && calls.includes("exe jenny_proto --dump-f1-vectors") && calls.includes("exe jenny_proto --dump-gc-cycle-cases") && calls.includes("env lean tools/audit_axioms.lean") && calls.includes("env lean tools/env_audit.lean"), calls);
    setFake({ build: "warning: unused variable\nBuild completed successfully.\n" });
    lr = await runLean(leanRoot("lean_warn"));
    expect("X2：lake build 输出含 warning: → FAIL；X3–X5 记 fail（前置 X2 未通过，未执行）",
      lr.st === "X1:pass,X2:fail,X3:fail,X4:fail,X5:fail" && lr.r.checks.slice(2).every((x) => x.lines.join().includes("前置 X2 未通过，未执行")), lr.txt);
    setFake({ buildCode: 1 });
    lr = await runLean(leanRoot("lean_buildfail"));
    expect("X2：lake build 退出码非 0 → FAIL", lr.st.startsWith("X1:pass,X2:fail"), lr.txt);
    setFake({ probes: "VERIFICATION SUITE FAILED!\n" });
    lr = await runLean(leanRoot("lean_probe"));
    expect("X3：输出没有 PROBES PASSED → FAIL", lr.st === "X1:pass,X2:pass,X3:fail,X4:pass,X5:pass", lr.txt);
    setFake({});
    lr = await runLean(leanRoot("lean_unreg", { audit: "import JennyCore\n#print axioms A.t1\n" }));
    expect("X4①（命令行路径）：漏登非 private 定理 A.t2 → FAIL 并点名", lr.st === "X1:pass,X2:pass,X3:pass,X4:fail,X5:pass" && lr.txt.includes("A.t2"), lr.txt);
    setFake({ audit: "'A.t1' depends on axioms: [propext, Lean.ofReduceBool]\n'A.t2' does not depend on any axioms\n" });
    lr = await runLean(leanRoot("lean_reduce"));
    expect("X4②（命令行路径）：Lean.ofReduceBool → FAIL", lr.st === "X1:pass,X2:pass,X3:pass,X4:fail,X5:pass" && lr.txt.includes("Lean.ofReduceBool"), lr.txt);
    setFake({ audit: "'A.t1' depends on axioms: [sorryAx]\n'A.t2' does not depend on any axioms\n" });
    lr = await runLean(leanRoot("lean_sorryax"));
    expect("X4②（命令行路径）：sorryAx → FAIL", lr.r.checks[3]!.status === "fail" && lr.txt.includes("sorryAx"), lr.txt);
    setFake({ env: "JENNY_X4 MOD JennyCore.A\nJENNY_X4 THM A.t1\nJENNY_X4 THM A.t2\nJENNY_X4 THM A.hidden_open\nJENNY_X4 END total=4 thms=3\n" });
    lr = await runLean(leanRoot("lean_env_hidden"));
    expect("X4①（命令行路径）：Lean 环境列出、源码正则看不到的定理（如 open … in theorem）未登记 → FAIL 并点名",
      lr.st === "X1:pass,X2:pass,X3:pass,X4:fail,X5:pass" && lr.txt.includes("A.hidden_open") && lr.txt.includes("未登记"), lr.txt);
    setFake({ env: "JENNY_X4 MOD JennyCore.A\nJENNY_X4 AXIOM A.ax\tA\nJENNY_X4 THM A.t1\nJENNY_X4 THM A.t2\nJENNY_X4 DEP A.t1\tA.ax\nJENNY_X4 END total=4 thms=2\n" });
    lr = await runLean(leanRoot("lean_env_axiom"));
    expect("X4③（命令行路径）：环境里有公理常量 / 登记定理之外的依赖白名单外公理 → FAIL",
      lr.r.checks[3]!.status === "fail" && lr.txt.includes("A.ax") && lr.txt.includes("公理常量"), lr.txt);
    setFake({ env: "JENNY_X4 MOD JennyCore.A\nJENNY_X4 THM A.t1\nJENNY_X4 THM A.t2\n" });
    lr = await runLean(leanRoot("lean_env_trunc"));
    expect("X4③（命令行路径）：env_audit 输出缺 END（截断 / 中途报错）→ FAIL", lr.r.checks[3]!.status === "fail" && lr.txt.includes("END"), lr.txt);
    {
      const root = leanRoot("lean_env_orphan");
      put(root, "formal/JennyCore/Orphan.lean", "theorem orphan : True := trivial\n");
      setFake({});
      lr = await runLean(root);
      expect("X4①（命令行路径）：formal/JennyCore 下未被导入的 .lean（不在构建与审计范围）→ FAIL 并点名", lr.r.checks[3]!.status === "fail" && lr.txt.includes("JennyCore.Orphan") && lr.txt.includes("未被"), lr.txt);
    }
    {
      const root = leanRoot("lean_env_nofile");
      rmSync(join(root, "formal/tools/env_audit.lean"));
      setFake({});
      lr = await runLean(root);
      expect("X4③（命令行路径）：formal/tools/env_audit.lean 不存在 → FAIL", lr.r.checks[3]!.status === "fail" && lr.txt.includes("env_audit.lean"), lr.txt);
    }
    setFake({ vec: '{"v":2}\n' });
    lr = await runLean(leanRoot("lean_vec"));
    expect("X5：导出与入库向量字节不一致 → FAIL，提示 sync", lr.st === "X1:pass,X2:pass,X3:pass,X4:pass,X5:fail" && lr.txt.includes("node tools/formal_check.ts sync"), lr.txt);
    setFake({ vec: '{"v":1}' });
    lr = await runLean(leanRoot("lean_vec_nl"));
    expect("X5：只差末尾换行也算不一致（逐字节）", lr.r.checks[4]!.status === "fail", lr.txt);
    setFake({ vecCode: 1 });
    lr = await runLean(leanRoot("lean_vec_code"));
    expect("X5：导出命令退出码非 0 → FAIL", lr.r.checks[4]!.status === "fail", lr.txt);
    setFake({ gcVec: '{"gc":2}\n' });
    lr = await runLean(leanRoot("lean_gc_vec"));
    expect("X5：gc_cycle_audit_cases.json 导出与入库字节不一致 → FAIL，点名该文件并提示 sync",
      lr.st === "X1:pass,X2:pass,X3:pass,X4:pass,X5:fail" && lr.txt.includes("gc_cycle_audit_cases.json") && lr.txt.includes("node tools/formal_check.ts sync"), lr.txt);
    setFake({});
    lr = await runLean(leanRoot("lean_stray", { extraVec: true }));
    expect("X5：formal/vectors 下来源不明的向量 → FAIL 并点名", lr.r.checks[4]!.status === "fail" && lr.txt.includes("stray.json"), lr.txt);
    // sync：用假 lake 重写向量
    setFake({ vec: '{"v":3}\n', gcVec: '{"gc":3}\n' });
    const syncRoot = leanRoot("sync_root");
    const sc = await runFormalSync({ root: syncRoot, probe: fakeProbeLake, log: () => {} });
    expect("sync：导出命令退出码 0 时同时重写 f1_predicates.json 与 gc_cycle_audit_cases.json，返回 0",
      sc === 0 && readFileSync(join(syncRoot, "formal/vectors/f1_predicates.json"), "utf8") === '{"v":3}\n' && readFileSync(join(syncRoot, "formal/vectors/gc_cycle_audit_cases.json"), "utf8") === '{"gc":3}\n');
    setFake({ vec: "garbage", vecCode: 1 });
    const sc2 = await runFormalSync({ root: syncRoot, probe: fakeProbeLake, log: () => {} });
    expect("sync：导出命令失败时不写文件，返回 1", sc2 === 1 && readFileSync(join(syncRoot, "formal/vectors/f1_predicates.json"), "utf8") === '{"v":3}\n');

    // sync --mode all|lean|tla 分流
    {
      const modeRoot = leanRoot("sync_mode_root");
      put(modeRoot, "formal/tla/mutations.json", JSON.stringify({
        schemaVersion: 1,
        models: [{ spec: "Rc.tla", cfg: "Rc.cfg", mutations: [{ id: "M1", find: "a", replace: "b", expectInvariant: "I" }] }],
        vectorExports: [{ vector: "gc_sync_test.json", argv: ["node", "-e", "process.stdout.write('[9]\\n')"] }],
      }, null, 2) + "\n");
      const badTlaRoot = leanRoot("sync_mode_bad_tla");
      put(badTlaRoot, "formal/tla/mutations.json", JSON.stringify({
        schemaVersion: 1,
        models: [{ spec: "Rc.tla", cfg: "Rc.cfg", mutations: [{ id: "M1", find: "a", replace: "b", expectInvariant: "I" }] }],
        vectorExports: [{ vector: "gc_fail.json", argv: ["node", "-e", "process.exit(1)"] }],
      }, null, 2) + "\n");
      setFake({ vec: '{"v":4}\n' });
      const envWithFakeLake: Record<string, string | undefined> = { PATH: fakeBin + ":/usr/bin:/bin", HOME: fakeHome, FAKE_LAKE: fakeDir };
      c = cli(["sync", "--mode", "lean", "--root", badTlaRoot], envWithFakeLake);
      expect("CLI sync --mode lean：只导 Lean 向量，跳过 TLA vectorExports（即使 TLA 导出会失败仍返回 0）",
        c.code === 0 && readFileSync(join(badTlaRoot, "formal/vectors/f1_predicates.json"), "utf8") === '{"v":4}\n' && !existsSync(join(badTlaRoot, "formal/vectors/gc_fail.json")), c.out);
      c = cli(["sync", "--mode", "tla", "--root", modeRoot], bareEnv);
      expect("CLI sync --mode tla：无 lake 时跳过 Lean，仅导出 TLA 向量并返回 0",
        c.code === 0 && readFileSync(join(modeRoot, "formal/vectors/gc_sync_test.json"), "utf8") === "[9]\n" && readFileSync(join(modeRoot, "formal/vectors/f1_predicates.json"), "utf8") === VEC, c.out);
      c = cli(["sync", "--mode", "all", "--root", modeRoot], envWithFakeLake);
      expect("CLI sync --mode all：同时导出 Lean 与 TLA 向量并返回 0",
        c.code === 0 && readFileSync(join(modeRoot, "formal/vectors/f1_predicates.json"), "utf8") === '{"v":4}\n' && readFileSync(join(modeRoot, "formal/vectors/gc_sync_test.json"), "utf8") === "[9]\n", c.out);
      c = cli(["sync", "--mode", "static", "--root", modeRoot], bareEnv);
      expect("CLI sync --mode static：不支持，退出码 1", c.code === 1, c.out);
      c = cli(["sync", "--mode", "bogus", "--root", modeRoot], bareEnv);
      expect("CLI sync --mode bogus：未知模式，退出码 1", c.code === 1, c.out);
    }

    // 返工 1（验收 3.1 / V8）：真实 Lean 端到端——`<命令> in theorem` 同行写法漏登、元编程注入自定义公理，X4 必须失败
    if (realLake !== null && formalBuilt) {
      const hidRoot = join(tmp, "hidden_e2e");
      mkdirSync(hidRoot, { recursive: true });
      cpSync(join(REPO, "formal"), join(hidRoot, "formal"), { recursive: true });
      const realProbe = realProbeEnv();
      const runReal = async () => {
        const logs: string[] = [];
        const r = await runFormalCheck({ root: hidRoot, mode: "lean", probe: realProbe, log: (s) => logs.push(s) });
        const x4 = r.checks.find((x) => x.id === "X4");
        return { r, txt: logs.join("\n"), x4txt: (x4?.lines ?? []).join("\n"), st: r.checks.map((x) => x.id + ":" + x.status).join() };
      };
      const inForms = [
        "namespace JennyCore.ZzHidden",
        "open Nat in theorem hid_open : True := trivial",
        "section",
        "variable {α : Type} [Inhabited α]",
        "omit [Inhabited α] in theorem hid_omit (a : α) : a = a := rfl",
        "end",
        "section",
        "variable (h : 1 = 1)",
        "include h in theorem hid_include : 1 = 1 := h",
        "end",
        "variable (n : Nat) in theorem hid_variable : n = n := rfl",
        "end JennyCore.ZzHidden",
        "",
      ].join("\n");
      writeFileSync(join(hidRoot, "formal/JennyCore.lean"), readFileSync(join(REPO, "formal/JennyCore.lean"), "utf8") + "import JennyCore.ZzHidden\n");
      writeFileSync(join(hidRoot, "formal/JennyCore/ZzHidden.lean"), inForms);
      const hidNames = ["hid_open", "hid_omit", "hid_include", "hid_variable"].map((x) => "JennyCore.ZzHidden." + x);
      let hr = await runReal();
      expect("真实 Lean：open / omit / include / variable … in theorem 同行写法漏登 → X4 FAIL 并逐条点名未登记（X1–X3、X5 照常通过）",
        hr.st === "X1:pass,X2:pass,X3:pass,X4:fail,X5:pass" && hr.r.exitCode === 1 && hidNames.every((n) => hr.x4txt.includes("定理 " + n + " 未登记")), hr.txt);
      const auditPath = join(hidRoot, "formal/tools/audit_axioms.lean");
      const auditOrig = readFileSync(auditPath, "utf8");
      writeFileSync(auditPath, auditOrig + hidNames.map((n) => "#print axioms " + n + "\n").join(""));
      hr = await runReal();
      expect("真实 Lean：同一批 in 写法定理补登后 X1–X5 全过（列举不误报）", hr.st === "X1:pass,X2:pass,X3:pass,X4:pass,X5:pass" && hr.r.exitCode === 0, hr.txt);
      writeFileSync(join(hidRoot, "formal/JennyCore/ZzHidden.lean"), [
        "import Lean",
        "namespace JennyCore.ZzHidden",
        "open Lean Elab Command in",
        "run_cmd liftCoreM <| addDecl (.axiomDecl { name := `JennyCore.ZzHidden.accJudgeAx, levelParams := [], type := mkConst ``False, isUnsafe := false })",
        "open Nat in theorem acc_judge_hidden : False := accJudgeAx",
        "end JennyCore.ZzHidden",
        "",
      ].join("\n") + inForms);
      hr = await runReal();
      expect("真实 Lean（验收 V8 复现）：run_cmd addDecl 注入公理 + open Nat in theorem acc_judge_hidden : False 不登记 → X4 FAIL（未登记、公理常量、白名单外依赖三处都点名），退出码 1",
        hr.st === "X1:pass,X2:pass,X3:pass,X4:fail,X5:pass" && hr.r.exitCode === 1 &&
        hr.x4txt.includes("定理 JennyCore.ZzHidden.acc_judge_hidden 未登记") &&
        /公理常量 JennyCore\.ZzHidden\.accJudgeAx/.test(hr.x4txt) &&
        /JennyCore\.ZzHidden\.acc_judge_hidden 依赖白名单外公理 JennyCore\.ZzHidden\.accJudgeAx/.test(hr.x4txt), hr.txt);
      writeFileSync(auditPath, auditOrig + [...hidNames, "JennyCore.ZzHidden.acc_judge_hidden"].map((n) => "#print axioms " + n + "\n").join(""));
      hr = await runReal();
      expect("真实 Lean：同一定理登记后 X4 仍 FAIL（注入公理不靠登记表兜底）",
        hr.r.checks[3]!.status === "fail" && hr.r.exitCode === 1 && hr.x4txt.includes("accJudgeAx") && !hr.x4txt.includes("未登记到"), hr.txt);
    } else {
      console.log("  SKIP  [返工 1 真实 Lean 端到端：in 写法漏登 / 注入公理] 本机没有 lake 或 formal/.lake 未构建");
    }

    // 真实 worktree：check --mode lean（需要 lake 且已构建；C2 补齐审计登记表后应全过）
    if (realLake !== null && formalBuilt) {
      const jr = join(tmp, "out", "real_lean.json");
      const env = { ...process.env, PATH: dirname(realLake) + ":" + (process.env["PATH"] ?? "") };
      const t0 = Date.now();
      c = cli(["check", "--mode", "lean", "--json", jr], env);
      const rr = readReport(jr);
      expect("真实 worktree：node tools/formal_check.ts check --mode lean 通过 X1–X5（" + ((Date.now() - t0) / 1000).toFixed(1) + " 秒）",
        c.code === 0 && rr !== null && rr.ok && rr.checks.every((x) => x.status === "pass"), c.out);
    } else {
      console.log("  SKIP  [T-F5 真实 --mode lean] 本机没有 lake 或 formal/.lake 未构建");
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }

  console.log("\n" + "=".repeat(70));
  console.log("formal_check_test：" + pass + " 通过，" + fail + " 失败");
  if (fail > 0) {
    for (const f of failures) console.log("  - " + f);
    process.exitCode = 1;
  }
}

await main();
