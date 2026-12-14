// ============================================================================
// k0_axiom_examples —— K0 公理正反例语料（35 号）实跑脚本，只读
//
// 依据：docs/plan/k0_c5_landing_plan.md §5、§8.4。不改编译器、不改规范。
// 语料围栏的信息串：```jenny k0 <ID> mode=<run|gap|parse> expect=<码,码|-> [rt=<驱动名>]
//   run   ：现行编译器须给出且只给出 expect 中的诊断码（"-" 表示零诊断）；不符即失败。
//           expect 里不是诊断码的项（`HandleError.Invalid` 之类运行期结果）归运行级断言：围栏带 `rt=<驱动名>`，
//           工具在示例后追加该驱动的 Jenny 函数（HARNESS 表），整体经主流水线检查须被接受，再在 jrt 上逐个运行驱动函数，
//           返回值须等于表里写的值（S2.2-4：A9-P1 / A10-P1 / A11-N2 / A15-P1 的运行级断言）
//   gap   ：expect 是目标码，现行编译器尚未实现；报告实际码，意外码记误报，命中则提示升为 run
//   parse ：vNext 待验证语料；只报告词法 / 语法 / 门禁 / 语义的实际码，不断言
//
// 运行：node tools/k0_axiom_examples.ts [语料.md]
// 输出：逐条结果表（Markdown）与汇总；有 run 失败或 gap 误报时退出码 1。
// ============================================================================

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseErrorCode } from "../src/frontend/forbid.ts";
import { featureGate } from "../src/frontend/feature_gate.ts";
import { lex } from "../src/frontend/lexer.ts";
import { parseTokens } from "../src/frontend/rd_parser.ts";
import { blocksSema, checkModule } from "../src/sema/check.ts";
import { checkerVerdict, corpus35, type Unit } from "../src/backend/js/corpus.ts";
import { collectDecls, driveRet, load, type Loaded } from "../src/backend/js/run.ts";
import type { RuntimeOptions } from "../runtime/jrt.ts";

type Mode = "run" | "gap" | "parse";

interface Example {
  readonly id: string;
  readonly mode: Mode;
  readonly expect: readonly string[];
  readonly code: string;
  readonly line: number;
  /** 运行级驱动名（HARNESS 的键）；没有则只判检查器诊断码 */
  readonly rt: string | null;
}

const here = dirname(fileURLToPath(import.meta.url));
const defaultCorpus = join(here, "..", "..", "docs", "design", "specs", "tests", "35_k0_axiom_examples.md");

function readExamples(path: string): Example[] {
  const lines = readFileSync(path, "utf8").split(/\r?\n/);
  const out: Example[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    const m = /^```jenny k0 (\S+)(.*)$/.exec(lines[i] ?? "");
    if (m === null) continue;
    const id = m[1] ?? "";
    const attrs = new Map<string, string>();
    for (const kv of (m[2] ?? "").trim().split(/\s+/)) {
      const eq = kv.indexOf("=");
      if (eq > 0) attrs.set(kv.slice(0, eq), kv.slice(eq + 1));
    }
    const mode = attrs.get("mode");
    if (mode !== "run" && mode !== "gap" && mode !== "parse") throw new Error(`${id}：mode 缺失或非法`);
    const rawExpect = attrs.get("expect") ?? "-";
    const expect = rawExpect === "-" ? [] : rawExpect.split(",");
    const body: string[] = [];
    let j = i + 1;
    for (; j < lines.length && !(lines[j] ?? "").startsWith("```"); j += 1) body.push(lines[j] ?? "");
    out.push({ id, mode, expect, code: body.join("\n") + "\n", line: i + 1, rt: attrs.get("rt") ?? null });
    i = j;
  }
  return out;
}

/** 短码：E0105_JN_PARSE_ERROR → E0105；运行期名与待登记名原样。 */
function short(code: string): string {
  const m = /^(E\d{4}|W\d{4})/.exec(code);
  return m === null ? code : (m[1] ?? code);
}

/** 与 CLI 相同的顺序：词法、语法、门禁、语义；带 E0105 的段不跑语义。 */
function codesOf(src: string): { parse: string[]; sema: string[] } {
  const file = "k0.jn";
  const lx = lex(src, file);
  const pr = parseTokens(lx.tokens, file);
  const parse: string[] = [];
  for (const ld of lx.diagnostics) parse.push(ld.code ?? parseErrorCode(file));
  for (const d of pr.diagnostics) parse.push(d.code ?? parseErrorCode(file));
  if (parse.some((c) => blocksSema(c))) return { parse, sema: [] };
  const sema: string[] = [];
  for (const g of featureGate(pr.file)) sema.push(g.code);
  for (const s of checkModule(pr.file)) sema.push(s.code);
  return { parse, sema };
}


// ---- 运行级驱动（rt=<名>） ---------------------------------------------------------
//
// 每个驱动：追加到示例之后的 Jenny 源码，加上要逐个运行的无参函数及其期望返回值（rt.val 压平后的串）。
// 驱动函数自己造主柄 / 弱柄、调示例里的函数，再用“能否取到写 guard”观察表项计数——`get_mut()` 在计数非 0 时得 `HandleError.Borrowed`，
// 取到即计数为 0（next/05 §2.2）。驱动里的 `catch` 返回负数码表示驱动自己的前置失败，期望值里不会出现。

interface HarnessRun {
  readonly fn: string;
  readonly value?: string;
  readonly expectFault?: string;
  readonly why: string;
  readonly postCheck?: (ld: Loaded) => string | null;
}

interface Harness {
  readonly src: string;
  readonly opts?: RuntimeOptions;
  readonly runs: readonly HarnessRun[];
}

const HARNESS: Readonly<Record<string, Harness>> = {
  // A9-P1：弱柄 `get()` 的读 guard 持有表项读锁（句柄卡片第 6 行）；返回后计数归零，存活期间 get_mut() 得 Borrowed
  "A9-P1": {
    src: `
fn __rt_a9_released() -> i64 {
  val owner: handle(own) Session = new handle Session { user_id: 7 }
  val w: handle Session = owner.weak()
  val r: i64 = read_id(w) catch e { return -1 }
  val m: borrow(mut) Session = owner.get_mut() catch e { return -2 }
  return r
}
fn __rt_a9_held() -> i64 {
  val owner: handle(own) Session = new handle Session { user_id: 7 }
  val w: handle Session = owner.weak()
  val g: borrow Session = w.get() catch e { return -1 }
  val m: borrow(mut) Session = owner.get_mut() catch e {
    match e {
      HandleError.Borrowed -> { return 2 }
      HandleError.Invalid -> { return 3 }
    }
  }
  return g.user_id
}
`,
    runs: [
      { fn: "__rt_a9_released", value: "7", why: "read_id 返回后表项读计数归零（随后取得写 guard）" },
      { fn: "__rt_a9_held", value: "2", why: "g 存活期间同一表项上的 get_mut() 得 HandleError.Borrowed" },
    ],
  },
  // A10-P1：三个出口各恰好解锁一次（catch 出口没取到 guard；flag 分支返回；own 易主后返回），表项计数均为 0
  "A10-P1": {
    src: `
fn __rt_a10_flag_true() -> i64 {
  val owner: handle(own) Session = new handle Session { user_id: 7, quota: 9 }
  val w: handle Session = owner.weak()
  val r: i64 = all_exits(w, true) catch e { return -1 }
  val m: borrow(mut) Session = owner.get_mut() catch e { return -2 }
  return r
}
fn __rt_a10_flag_false() -> i64 {
  val owner: handle(own) Session = new handle Session { user_id: 7, quota: 9 }
  val w: handle Session = owner.weak()
  val r: i64 = all_exits(w, false) catch e { return -1 }
  val m: borrow(mut) Session = owner.get_mut() catch e { return -2 }
  return r
}
fn __rt_a10_state(o: handle(own) Session) -> i64 {
  val g: borrow Session = o.get() catch e { return 1 }
  return 0
}
fn __rt_a10_catch() -> i64 {
  val owner: handle(own) Session = new handle Session { user_id: 5, quota: 6 }
  val w: handle Session = owner.weak()
  val m: borrow(mut) Session = owner.get_mut() catch e { return -2 }
  val r: i64 = all_exits(w, true) catch e { return -1 }
  val held: i64 = __rt_a10_state(owner)
  drop m
  val free: i64 = __rt_a10_state(owner)
  return r * 100 + held * 10 + free
}
`,
    runs: [
      { fn: "__rt_a10_flag_true", value: "7", why: "flag 分支返回后计数为 0（随后取得写 guard）" },
      { fn: "__rt_a10_flag_false", value: "9", why: "own 易主后返回，解锁义务随 g2，计数为 0" },
      // 同一表项上观察：写 guard m 持锁期间 all_exits 的 get() 撞 Borrowed 走 catch 出口（返回 0）——出口不得替 m 解锁（held = 1），也不得多加计数（m 释放后 free = 0）
      { fn: "__rt_a10_catch", value: "10", why: "catch 出口在被占用的表项上：返回 0，写锁仍在（held = 1），m 释放后计数为 0（free = 0）；出口多减 → held = 0，少减 / 泄漏 → free = 1" },
    ],
  },
  // A11-P1：有效 arena 节点链按 `get()`/`get_opt()` 读出目标值；域 `drop a` 后再 `title_of(stale)` 得 `ArenaError.Invalid`
  "A11-P1": {
    src: `
fn __rt_a11_p1_live() -> i64 {
  var a: BumpArena = BumpArena.new(256)
  val tail: arena Node = new arena(a) Node { kind: 42, next: null }
  val head: arena Node = new arena(a) Node { kind: 7, next: tail }
  val solo: arena Node = new arena(a) Node { kind: 7, next: null }
  val r1: i64 = title_of(head) catch e { return -1 }
  val r2: i64 = title_of(solo) catch e { return -2 }
  return r1 * 10 + r2
}
fn __rt_a11_p1_stale() -> i64 {
  var a: BumpArena = BumpArena.new(256)
  val n: arena Node = new arena(a) Node { kind: 9, next: null }
  drop a
  val r: i64 = title_of(n) catch e {
    match e {
      ArenaError.Invalid -> { return 1 }
      ArenaError.Borrowed -> { return 2 }
    }
  }
  return r
}
`,
    runs: [
      { fn: "__rt_a11_p1_live", value: "427", why: "head 经 n.next.get_opt() 命中 tail.kind=42，tail 自身 next=null 返回 7 → 427" },
      { fn: "__rt_a11_p1_stale", value: "1", why: "drop a 后陈旧 arena 指针调用 title_of 得 ArenaError.Invalid（而非访问已释放块）" },
    ],
  },
  // A11-N2：主柄 drop 后弱柄再解析得 HandleError.Invalid（运行期检出先于访问）
  "A11-N2": {
    src: `
fn __rt_a11_invalid() -> i64 {
  val r: i64 = stale() catch e {
    match e {
      HandleError.Invalid -> { return 1 }
      HandleError.Borrowed -> { return 2 }
    }
  }
  return r
}
`,
    runs: [{ fn: "__rt_a11_invalid", value: "1", why: "stale() 得 HandleError.Invalid（不是 Borrowed，也没有成功读到对象）" }],
  },
  // A15-P1：围栏内动态下标读，下标合法时区间干净通过（驱动随机下标的越界另得 INDEX_OUT_OF_BOUNDS，是运行期边界检查，不是借用违例）
  "A15-P1": {
    src: `
fn __rt_a15_in_range() -> i64 {
  var v: Vec<Session> = Vec.new()
  v.push(Session { user_id: 3 })
  coherence(v, 0)
  v.clear()
  return 1
}
`,
    runs: [{ fn: "__rt_a15_in_range", value: "1", why: "围栏出口 guard 级联析构，随后 v.clear() 不冲突" }],
  },
  // A16-P1：own 移交零计数易主、弱回指不计数，出口后两 DomNode 对象各析构 1 次且域内零残余
  "A16-P1": {
    src: `
fn __rt_a16_p1() -> i64 {
  return build_and_drop_dom()
}
`,
    runs: [
      {
        fn: "__rt_a16_p1",
        value: "1",
        why: "build_and_drop_dom 返回 1，出口后两 DomNode 对象各精确析构 1 次且零残余",
        postCheck: (ld) => {
          const drops = ld.rt.events.filter((e) => e.what === "gc" && e.type === "DomNode");
          if (drops.length !== 2) return `期望 DomNode 精确析构 2 次，实得 ${drops.length} 次`;
          return null;
        },
      },
    ],
  },
  // A16-N1：测试域注入 gcRcMax = 8，无限 push 触达上限撤回递增并报 REFCOUNT_OVERFLOW，故障瞬间 rc 仍为上限 8
  "A16-N1": {
    src: `
fn __rt_a16_n1() -> void {
  val n: gc Node = new gc Node { v: 7 }
  many(n)
}
`,
    opts: { gcRcMax: 8 },
    runs: [
      {
        fn: "__rt_a16_n1",
        expectFault: "REFCOUNT_OVERFLOW",
        why: "计数触达注入上限 8 撤回递增报 REFCOUNT_OVERFLOW，故障后 rc 仍为 8（不回绕、不归零）",
        postCheck: (ld) => {
          const snap = ld.rt.gcLastOverflow;
          if (snap === null) return "缺少溢出瞬间观测快照 gcLastOverflow";
          if (snap.rc !== 8 || snap.rcMax !== 8) return `故障瞬间期望 rc === 8 (rcMax=8)，实得 rc=${snap.rc} rcMax=${snap.rcMax}`;
          return null;
        },
      },
    ],
  },
};

/** 运行级断言：返回失败说明；通过返回 null */
function runHarness(ex: Example): string | null {
  const h = HARNESS[ex.rt ?? ""];
  if (h === undefined) return `rt=${ex.rt} 没有对应驱动`;
  const unit: Unit = { id: `${ex.id}.rt`, corpus: "35 号", files: [{ name: `${ex.id}.rt.jn`, text: ex.code + h.src }], knownGap: false };
  const v = checkerVerdict(unit);
  if (v.verdict !== "accepted") return `示例加驱动未被检查器接受（${v.verdict} ${v.codes.join(",")}）`;
  const ld = load(v.asts.map((a) => ({ file: a.span.file, ast: a })), 50_000, null, h.opts ?? {});
  const d = collectDecls(v.asts);
  for (const r of h.runs) {
    const decl = d.fns.get(r.fn);
    if (decl === undefined) return `驱动函数 ${r.fn} 不存在`;
    const o = driveRet(ld, decl, d, 0);
    if (r.expectFault !== undefined) {
      if (o.outcome.kind !== "fault" || o.outcome.fault !== r.expectFault) {
        return `${r.fn} 期望故障 ${r.expectFault}，实得 ${o.outcome.kind} ${o.outcome.fault ?? ""} ${o.outcome.detail}`;
      }
    } else {
      if (o.outcome.kind !== "pass") return `${r.fn} 未跑到 pass（${o.outcome.kind} ${o.outcome.detail}）`;
      if (r.value !== undefined && o.value !== r.value) return `${r.fn} 返回 ${o.value}，期望 ${r.value}（${r.why}）`;
    }
    if (r.postCheck !== undefined) {
      const err = r.postCheck(ld);
      if (err !== null) return `${r.fn} 观测断言失败：${err}`;
    }
  }
  return null;
}

const isDiagCode = (c: string): boolean => /^[EW]\d{4}$/.test(c);

function sameSet(a: readonly string[], b: readonly string[]): boolean {
  const sa = new Set(a);
  const sb = new Set(b);
  return sa.size === sb.size && [...sa].every((x) => sb.has(x));
}

const corpus = process.argv[2] ?? defaultCorpus;
const examples = readExamples(corpus);
let runPass = 0;
let runFail = 0;
let gapMissed = 0;
let gapHit = 0;
let gapFalse = 0;
let parseClean = 0;
const rows: string[] = ["| ID | 模式 | 期望 | 实际 | 结果 |", "| :--- | :-: | :--- | :--- | :--- |"];
for (const ex of examples) {
  const r = codesOf(ex.code);
  const actual = [...new Set([...r.parse, ...r.sema].map(short))];
  const shown = actual.length === 0 ? "-" : actual.join(", ");
  const want = ex.expect.length === 0 ? "-" : ex.expect.join(", ");
  let verdict: string;
  if (ex.mode === "run") {
    const wantCodes = ex.expect.filter(isDiagCode);
    const rtFail = ex.rt !== null ? runHarness(ex) : ex.expect.some((c) => !isDiagCode(c)) ? `expect 含运行期结果 ${ex.expect.filter((c) => !isDiagCode(c)).join(",")} 但没有 rt=` : null;
    if (sameSet(actual, wantCodes) && rtFail === null) {
      runPass += 1;
      verdict = ex.rt !== null ? `✅ 通过（含运行级 ${HARNESS[ex.rt]!.runs.length} 项）` : "✅ 通过";
    } else {
      runFail += 1;
      verdict = rtFail !== null ? `❌ 失败（运行级：${rtFail}）` : "❌ 失败";
    }
  } else if (ex.mode === "gap") {
    // 正例零诊断不构成验证（组件未实现时本来就不报）；只有反例命中才算已实现。
    // 缺失码与意外码分开查：意外码即现行误报，不能被“漏报”掩盖
    const unexpected = actual.filter((c) => !ex.expect.includes(c));
    const missing = ex.expect.filter((c) => !actual.includes(c));
    if (unexpected.length > 0) {
      gapFalse += 1;
      verdict = `⚠️ 现行误报（意外码 ${unexpected.join(", ")}）`;
    } else if (ex.expect.length === 0) {
      gapMissed += 1;
      verdict = "◐ 零诊断（组件未实现，不构成验证）";
    } else if (missing.length === 0) {
      gapHit += 1;
      verdict = "⚠️ 已命中，可升为 run";
    } else {
      gapMissed += 1;
      verdict = "◐ 漏报（组件未实现）";
    }
  } else {
    const parseOnly = [...new Set(r.parse.map(short))];
    if (parseOnly.length === 0) parseClean += 1;
    const gated = r.sema.map(short).includes("E0109") ? "（门禁 E0109）" : "";
    verdict = parseOnly.length === 0 ? `解析通过${gated}` : `解析诊断：${parseOnly.join(", ")}`;
  }
  rows.push(`| ${ex.id} | ${ex.mode} | ${want} | ${shown} | ${verdict} |`);
}
console.log(rows.join("\n"));
const nParse = examples.filter((e) => e.mode === "parse").length;
console.log(
  `\n共 ${examples.length} 条：run ${runPass}/${runPass + runFail} 通过；` +
    `gap ${gapMissed + gapHit + gapFalse} 条（待组件 ${gapMissed}，已命中 ${gapHit}，误报 ${gapFalse}）；` +
    `parse ${nParse} 条（解析通过 ${parseClean}）。`,
);
// 守卫（S2.2-4）：差分工具读的 `corpus35()` 与本脚本解析的条数必须一致——围栏信息串多一个属性就被正则漏掉的事发生过一次（`rt=`）
const nUnits = corpus35().length;
const defaultRun = corpus === defaultCorpus;
if (defaultRun && nUnits !== examples.length) console.log(`❌ corpus35() 只读到 ${nUnits} 条，本脚本解析到 ${examples.length} 条：有围栏信息串没被差分工具的正则认出`);
process.exit(runFail > 0 || gapFalse > 0 || (defaultRun && nUnits !== examples.length) ? 1 : 0);
