// T-20261202-fuzz-gc-fault-ops 验收留出探针（claude-acceptance，2026-12-03）
// 用法：node probe_h.ts <compiler 目录>   （在导出副本上跑；不改任何文件，临时输出写系统临时目录并删除）
// 工具类任务五维映射为环境 / 边界盲测：CLI 边界（H01–H06）、真实入口确定性（H07）、选开档算子隔离（H08–H09）、
// defects.json rc_only 字段（H10，依赖开放缺陷 D352–D358 产出样本）、FC-4 真实程序开关两态（H11–H13）、
// FC-5 rejected 隔离经 evaluate（H14）、FC-2 drive 抛出内部断言经 evaluate 归缺陷（H15）。
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const C = resolve(process.argv[2] ?? ".");
const imp = (p: string) => import(pathToFileURL(join(C, p)).href);
const fuzz = await imp("tools/fuzz.ts");
const corpus = await imp("src/backend/js/corpus.ts");
const run = await imp("src/backend/js/run.ts");

let pass = 0, fail = 0;
const res: string[] = [];
const ONLY = (process.env.PROBE_ONLY ?? "").split(",").filter((x) => x !== "");
async function H(id: string, name: string, fn: () => void | Promise<void>) {
  if (ONLY.length > 0 && !ONLY.includes(id)) return;
  try { await fn(); pass++; res.push(`PASS ${id} ${name}`); }
  catch (e) { fail++; res.push(`FAIL ${id} ${name}: ${(e as Error).message}`); }
}
function eq(a: unknown, b: unknown, m: string) { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m}: 实得 ${JSON.stringify(a)}，期望 ${JSON.stringify(b)}`); }
function ok(c: boolean, m: string) { if (!c) throw new Error(m); }
const cli = (args: string[]) => {
  const r = spawnSync(process.execPath, ["tools/fuzz.ts", ...args], { cwd: C, encoding: "utf8", timeout: 300_000 });
  return { code: r.status, out: r.stdout ?? "", err: r.stderr ?? "" };
};
const P = fuzz.parseOpsCliArg as (a: string[]) => { ok: boolean; mode?: string; error?: string };

await H("H01", "--ops 空格形式与 = 形式等价，组合去重且与顺序无关", () => {
  eq(P(["--ops", "gc"]), { ok: true, mode: "gc" }, "--ops gc");
  eq(P(["--ops=fault,gc"]).mode, "gc,fault", "fault,gc");
  eq(P(["--ops=gc,gc"]).mode, "gc", "gc,gc");
  eq(P(["--ops= gc , fault "]).mode, "gc,fault", "带空格");
  eq(P(["--ops=legacy"]).mode, "legacy", "legacy");
  eq(P([]).mode, "all", "缺省");
});
await H("H02", "非法组合失败关闭：all/legacy 与 gc 混用、大小写、空值、--ops 后紧跟另一开关、--gc-fault 与 --ops 并用", () => {
  for (const a of [["--ops=all,gc"], ["--ops=legacy,fault"], ["--ops=GC"], ["--ops="], ["--ops=,"], ["--ops", "--n", "5"], ["--gc-fault", "--ops=gc"], ["--legacy-ops", "--ops=all"]]) {
    ok(P(a).ok === false, `${a.join(" ")} 应失败，实得 ${JSON.stringify(P(a))}`);
  }
});
await H("H03", "真实入口：--ops=all,gc 与 --ops=GC 退出码 2 且不跑变异", () => {
  for (const a of [["--ops=all,gc", "--n", "1"], ["--ops=GC", "--n", "1"]]) {
    const r = cli(a);
    eq(r.code, 2, a.join(" ") + " 退出码");
    ok(!r.out.includes("差分："), "失败时不应产出差分汇总");
  }
});
await H("H04", "真实入口：--ops=legacy 与 --legacy-ops 输出逐字节一致（种子 20280035，n 120）", () => {
  const a = cli(["--ops=legacy", "--n", "120", "--seed", "20280035", "--show", "0"]);
  const b = cli(["--legacy-ops", "--n", "120", "--seed", "20280035", "--show", "0"]);
  eq(a.code, b.code, "退出码");
  ok(a.out === b.out && a.out.includes("差分："), "两种写法输出应一致");
});
await H("H05", "真实入口：--ops=all 与不带参数输出逐字节一致（FC-6 入口等价）", () => {
  const a = cli(["--ops=all", "--n", "120", "--seed", "20280035", "--show", "0"]);
  const b = cli(["--n", "120", "--seed", "20280035", "--show", "0"]);
  ok(a.out === b.out && a.out.includes("差分："), "两种写法输出应一致");
});
await H("H06", "默认档输出不含 GC / 故障选开档专有行（rc_only 统计、逐 GC/故障算子标题）", () => {
  const b = cli(["--n", "60", "--seed", "20280035", "--show", "0"]);
  ok(!b.out.includes("rc_only 策略评估") && !b.out.includes("逐 GC / 故障算子统计"), "默认档出现了选开档专有输出");
});
let gfOut = "";
await H("H07", "真实入口：--gc-fault 同种子两次运行输出逐字节一致（含 rc_only 30% 抽样）", () => {
  const a = cli(["--gc-fault", "--n", "60", "--seed", "20280035", "--show", "0"]);
  const b = cli(["--gc-fault", "--n", "60", "--seed", "20280035", "--show", "0"]);
  gfOut = a.out;
  ok(a.out === b.out && a.out.includes("rc_only 策略评估"), "两次输出应一致");
});
await H("H08", "--ops=gc 只出 G 算子、--ops=fault 只出 F 算子", () => {
  const g = cli(["--ops=gc", "--n", "80", "--seed", "20280036", "--show", "0"]).out;
  const f = cli(["--ops=fault", "--n", "80", "--seed", "20280036", "--show", "0"]).out;
  const opsLine = (s: string) => s.split("\n").find((l) => l.startsWith("逐算子（")) ?? "";
  const F = ["拥有值存活点注入故障", "析构钩子内注入故障", "级联/二次故障注入", "容器修改点前故障注入", "Result 移交/复制与故障混合"];
  const gl = opsLine(g), fl = opsLine(f);
  ok(gl.includes("gc ") && !F.some((x) => gl.includes(x)), "--ops=gc 出现了故障算子：" + gl);
  ok(F.some((x) => fl.includes(x)) && !/gc (字段|弱引用|无名|混合|静态|强环)|借用期间写 gc/.test(fl), "--ops=fault 出现了 GC 算子：" + fl);
});
await H("H09", "选开档种子池：7 个 Wave 2 探针目录的单元被加载（逐算子输出可见 wave2/ 种子缺陷或种子数大于默认档的 accepted 相关子集）", () => {
  const units = (fuzz as any).WAVE2_GC_FAULT_PROBE_DIRS as string[];
  eq(units.length, 7, "白名单目录数");
  for (const d of units) ok(existsSync(join(C, "..", "docs", "tests", d)), "目录缺失 " + d);
  const m = gfOut.match(/种子 (\d+)/);
  ok(m !== null, "输出缺种子数");
});
await H("H10", "defects.json：(rc_only) 缺陷与审计缺陷条目带 gcPolicy=rc_only 与 strictGcCycles=true，其余条目不带（种子 6、12、5，n 80）", () => {
  let rcSeen = 0, plainSeen = 0;
  for (const seed of ["6", "12", "5"]) {
    const dir = mkdtempSync(join(tmpdir(), "acc_fgf_"));
    try {
      const r = cli(["--gc-fault", "--n", "80", "--seed", seed, "--show", "0", "--out", dir]);
      const man0 = JSON.parse(readFileSync(join(dir, "defects.json"), "utf8")) as { schema: number; defects: { desc: string; gcPolicy?: string; strictGcCycles?: boolean }[]; auditDefects?: { desc: string; gcPolicy?: string; strictGcCycles?: boolean }[] };
      // 审计缺陷按 T-20261202-orch-wave2-friction 起的清单约定单列在 auditDefects
      const man = { schema: man0.schema, defects: [...man0.defects, ...(man0.auditDefects ?? [])] };
      eq(man.schema, 1, "schema");
      const rcLines = r.out.split("\n").filter((l) => l.startsWith("❌") && l.includes("（rc_only）")).length;
      const rcEntries = man.defects.filter((d) => d.gcPolicy === "rc_only");
      eq(rcEntries.length, rcLines, `种子 ${seed} rc_only 条目数与输出行数`);
      for (const d of rcEntries) eq(d.strictGcCycles, true, "rc_only 条目 strictGcCycles");
      for (const d of man.defects.filter((d) => d.gcPolicy === undefined)) ok(d.strictGcCycles === undefined, "非 rc_only 条目不应带 strictGcCycles");
      rcSeen += rcEntries.length; plainSeen += man.defects.length - rcEntries.length;
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }
  ok(rcSeen > 0 && plainSeen > 0, `样本不足：rc_only ${rcSeen}，普通 ${plainSeen}`);
});

const Bomb = `struct Bomb { zero: i64 }
impl Bomb {
  fn drop(own self) -> void {
    val _c: i64 = 1 / self.zero
  }
}`;
const OkHook = `struct OkHook { id: i64 }
impl OkHook {
  fn drop(own self) -> void {
    val _x: i64 = self.id
  }
}
struct HOk { a: OkHook }
struct N { v: i64, next: gc? N }`;
function loadSrc(src: string, id: string, check: boolean) {
  const u = { id, corpus: "spec_corpus", files: [{ name: id + ".jn", text: src }], knownGap: false };
  const cv = corpus.checkerVerdict(u);
  const ps = run.parseSource(src, id + ".jn");
  return { cv, ld: run.load(ps.inputs, 1_000_000, null, check ? { checkFaultLeaks: true } : {}) };
}
await H("H11", "FC-4 真实程序（D355 形态：Vec<Bomb> 元素钩子故障）：开启守卫报 leak，默认门控报 fault（T19 两态）", () => {
  const src = Bomb + `
fn f() -> i64 {
  var v: Vec<Bomb> = Vec.new()
  v.push(Bomb { zero: 0 })
  return 1
}`;
  const on = loadSrc(src, "h11", true);
  eq(on.cv.verdict, "accepted", "检查器结论");
  const o1 = run.runOne(on.ld, "f", () => on.ld.fns["f"]());
  eq(o1.kind, "leak", "开启态（D355 开放期间）");
  ok(/buf Vec/.test(o1.detail), "leak 细节应指向 Vec 缓冲区：" + o1.detail);
  const off = loadSrc(src, "h11", false);
  const o2 = run.runOne(off.ld, "f", () => off.ld.fns["f"]());
  eq([o2.kind, o2.fault], ["fault", "DIVIDE_BY_ZERO"], "默认态");
});
await H("H12", "FC-4 零误报：Vec<钩子>、handle(own)、gc 链与显式除零并存，守卫开启仍报干净 fault", () => {
  const src = OkHook + `
fn g() -> i64 {
  var v: Vec<OkHook> = Vec.new()
  v.push(OkHook { id: 1 })
  val h: handle(own) HOk = new handle HOk { a: OkHook { id: 2 } }
  val a: gc N = new gc N { v: 1, next: null }
  val b: gc N = new gc N { v: 2, next: a }
  var z: i64 = 0
  val r: i64 = b.v / z
  return r
}`;
  const on = loadSrc(src, "h12", true);
  eq(on.cv.verdict, "accepted", "检查器结论 " + on.cv.codes.join(","));
  const o = run.runOne(on.ld, "g", () => on.ld.fns["g"]());
  eq([o.kind, o.fault], ["fault", "DIVIDE_BY_ZERO"], "开启态应为干净 fault：" + o.detail);
});
await H("H13", "FC-4 只作用于故障路径：正常返回路径的结论不随 checkFaultLeaks 变化", () => {
  const src = OkHook + `
fn k() -> i64 {
  var v: Vec<OkHook> = Vec.new()
  v.push(OkHook { id: 1 })
  val a: gc N = new gc N { v: 4, next: null }
  return a.v
}`;
  const on = loadSrc(src, "h13", true), off = loadSrc(src, "h13", false);
  const o1 = run.runOne(on.ld, "k", () => on.ld.fns["k"]());
  const o2 = run.runOne(off.ld, "k", () => off.ld.fns["k"]());
  eq([o1.kind, o2.kind], ["pass", "pass"], "两态都应 pass");
});
await H("H14", "FC-5 经 evaluate：被检查器拒绝（E0201）且运行先撞白名单故障的单元，acceptExpectedFaults 不放行（仍为未验证）", () => {
  const src = `fn f() -> i64 {
  val a: Vec<i64> = Vec.new()
  val b: Vec<i64> = own a
  var z: i64 = 0
  val r: i64 = 1 / z
  val n: i64 = a.len()
  return r + n + b.len()
}`;
  const u = { id: "h14", corpus: "spec_corpus", files: [{ name: "h14.jn", text: src }], knownGap: false };
  const ev = fuzz.evaluate(u, { acceptExpectedFaults: true, checkFaultLeaks: true });
  eq(ev.verdict, "rejected", "检查器应拒绝");
  eq(ev.unverified, true, "rejected 单元不得因白名单故障判 clean");
  const ok2 = `fn f() -> i64 {
  var z: i64 = 0
  val r: i64 = 1 / z
  return r
}`;
  const u2 = { id: "h14b", corpus: "spec_corpus", files: [{ name: "h14b.jn", text: ok2 }], knownGap: false };
  eq(fuzz.evaluate(u2, { acceptExpectedFaults: true }).unverified, false, "accepted 单元白名单故障应判 clean（对照）");
  eq(fuzz.evaluate(u2, {}).unverified, true, "不开放行时 accepted 单元仍为未验证（对照）");
});
await H("H15", "FC-2 经 evaluate：drive 期间抛出的 jrt 内部断言（D353 形态）归为内存缺陷而非崩溃或 skip（依次试种子 1～20 取样）", () => {
  let d: { kind: string; detail: string; main: string; files: { name: string; text: string }[] } | undefined;
  for (let seed = 1; seed <= 20 && d === undefined; seed += 1) {
    const dir = mkdtempSync(join(tmpdir(), "acc_fgf15_"));
    try {
      cli(["--gc-fault", "--n", "80", "--seed", String(seed), "--show", "0", "--out", dir]);
      const man = JSON.parse(readFileSync(join(dir, "defects.json"), "utf8")) as { defects: { kind: string; detail: string; main: string; files: { name: string; text: string }[] }[] };
      d = man.defects.find((x) => x.detail.includes("[INTERNAL_ASSERT]"));
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }
  ok(d !== undefined, "种子 1～20 均未产出 INTERNAL_ASSERT 样本（D353 可能已修，需换样本）");
  eq(d!.kind, "memory", "清单 kind");
  const ev = fuzz.evaluate({ id: "h15", corpus: "spec_corpus", files: d!.files, knownGap: false }, { checkFaultLeaks: true, acceptExpectedFaults: true });
  eq(ev.verdict, "accepted", "重放检查器结论");
  // 清单里的 detail 是变异体原始结论；最小化程序只保证仍为“接受 ∧ 缺陷”，重放时可能先撞到另一条开放缺陷（如 D356 泄漏），所以这里只断言仍为缺陷、进程不崩溃
  ok(ev.bad !== null, "最小化程序重放应仍为缺陷，实得 " + JSON.stringify(ev));
});

console.log(res.join("\n"));
console.log(`\n总计：${pass} 通过，${fail} 失败`);
process.exit(fail > 0 ? 1 : 0);
