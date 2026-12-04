// ============================================================================
// probe_conform —— 探针按期望列打分（R15 S6-2，台账 D42）
//
// 用法（compiler/ 下）：
//   node tools/probe_conform.ts                 内置文件集（FILES），逐文件摘要
//   node tools/probe_conform.ts --show 20       不符的最多列 20 条（默认 50）
//   node tools/probe_conform.ts --list          只列每个文件的计分 / 未计条数
//   node tools/probe_conform.ts a.cases b.cases 指定文件（路径相对 docs/tests/ 或绝对）
// 退出码：有不符为 1；文件缺失或解析不出任何探针为 2。
//
// 探针文件由验收线维护，本工具只读，不改它们。每条探针 `//# ID … | … ` 头部的期望有三种写法：
//   ① 列：`//# ID 名字 | 期望 接受 7 | 说明`、`//# ID | 拒绝 E0202 | 说明`
//   ② 说明里的“（应 …）”：`//# ID | 说明（应 E0207；S5a 接受）`、`（应接受，jrt pass）`、`（应只 E0339，不叠 E0348）`
//   ③ 没有期望、写“待判”“对照”或别的 → 只记录，不计分
// 判定（入口 `fn f() -> i64`）：
//   接受：检查通过（verdict = accepted），且 `fn f` 的 jrt 4 组驱动全部 pass；给了返回值的还要相等；
//   拒绝：检查不通过（含解析拒绝）；给了码的，结果码（取 `_` 之前的 E 码）要含其一；“不叠 Exxxx”的码不得出现。
//   要求更强的写法（只一个实体级诊断等）不判，按未计处理并注明原因。
//   没有 `fn f` 的探针（如 `import c` 的 `root`）没有可驱动的入口，接受只断言检查结论。
//   解析拒绝取解析器自己的码（checkerVerdict 对解析失败统一给 E0105，会盖掉 E0113 一类）。
// 单文件特例写在 FILES：`stripModule` 去掉 `module` 行（这些探针原本是多文件夹具里的一段，单文件跑会报 E0501）；
// `skip` 列出按计划不计的条目及原因；`waive` 列出文件里的期望与验收报告的后续判定不一致的条目——只在实得结论恰好等于
// 记录值时豁免（行为一变就重新计为不符），期望本身由验收线改文件时一并撤掉豁免。
// ============================================================================

import { existsSync, readFileSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { extractSegments } from "../src/frontend/fence_extractor.ts";
import { lex } from "../src/frontend/lexer.ts";
import { parseTokens } from "../src/frontend/rd_parser.ts";

const here = dirname(fileURLToPath(import.meta.url));
const compilerDir = resolve(here, "..");
const testsDir = resolve(compilerDir, "../docs/tests");

interface FileSpec {
  readonly file: string;
  readonly stripModule?: boolean;
  readonly skip?: Readonly<Record<string, string>>;
  readonly waive?: Readonly<Record<string, { readonly got: string; readonly why: string }>>;
}

/** 回归内置集：验收线的 R15 探针与留出，加实施方的探针（S5b、S6）。文件名相对 docs/tests/。 */
const FILES: readonly FileSpec[] = [
  { file: "2026-11-05_r13_probes.cases" },
  { file: "2026-11-05_r14_probes.cases" },
  { file: "2026-11-05_r15_probes.cases", waive: { ND1: { got: "接受", why: "D114：被 dyn 借着的可平凡复制记录上的 own 是复制（空操作），不动被借源，接受；期望由验收线改文件时撤掉本豁免" }, ND2: { got: "接受", why: "D114：被 dyn 借着的可平凡复制记录上的 own 是复制（空操作），不动被借源，接受；期望由验收线改文件时撤掉本豁免" }, ND3: { got: "接受", why: "D114：被 dyn 借着的可平凡复制记录上的 own 是复制（空操作），不动被借源，接受；期望由验收线改文件时撤掉本豁免" }, ND5: { got: "接受", why: "D114：被 dyn 借着的可平凡复制记录上的 own 是复制（空操作），不动被借源，接受；期望由验收线改文件时撤掉本豁免" }, ND8: { got: "接受", why: "D114：被 dyn 借着的可平凡复制记录上的 own 是复制（空操作），不动被借源，接受；期望由验收线改文件时撤掉本豁免" }, NDa1: { got: "接受", why: "D114：被 dyn 借着的可平凡复制记录上的 own 是复制（空操作），不动被借源，接受；期望由验收线改文件时撤掉本豁免" }, NDt2: { got: "接受", why: "D114：被 dyn 借着的可平凡复制记录上的 own 是复制（空操作），不动被借源，接受；期望由验收线改文件时撤掉本豁免" }, NM1: { got: "拒绝 E0106", why: "D233 / S4(a)：结构体视图字段 `h.s` 默认只读，不得作 `mut` 交出（core/02 §3.5）；期望由验收线改文件时撤掉本豁免" }, NM5: { got: "拒绝 E0106", why: "D233：只读形参 `s: []i64` 经 `var t = s` 转存后不得作 `mut` 交出（core/02 §3.5）；期望由验收线改文件时撤掉本豁免" }, NRb6: { got: "拒绝 E0106", why: "D233：由只读 `val s: []i64` 擦除得到的 `var d: dyn Tq` 不得作 `mut d` 交出（core/02 §3.5）；期望由验收线改文件时撤掉本豁免" }, NE1: { got: "拒绝 E0106", why: "P-38：[]T 恒只读禁写元素，impl Tk for []i64 内写 self[0] = 9 报 E0106（core/01 §2、core/02 §3.5）；期望由验收线改文件时撤掉本豁免" } } },
  { file: "2026-11-09_r15_d16_rewrite.cases" },
  { file: "2026-11-06_r15_s0_holdout.cases", skip: { H2: "按计划不计（R15 计划 S0 行，验收线判定）" }, waive: { J8p: { got: "接受", why: "D114：被 dyn 借着的可平凡复制记录上的 own 是复制（空操作），不动被借源，接受；期望由验收线改文件时撤掉本豁免" }, J15p: { got: "接受", why: "D114：被 dyn 借着的可平凡复制记录上的 own 是复制（空操作），不动被借源，接受；期望由验收线改文件时撤掉本豁免" }, J20p: { got: "接受", why: "D114：被 dyn 借着的可平凡复制记录上的 own 是复制（空操作），不动被借源，接受；期望由验收线改文件时撤掉本豁免" }, J9p: { got: "接受", why: "D114：被 dyn 借着的可平凡复制记录上的 own 是复制（空操作），不动被借源，接受；期望由验收线改文件时撤掉本豁免" }, H4p: { got: "接受", why: "D114：被 dyn 借着的可平凡复制记录上的 own 是复制（空操作），不动被借源，接受；期望由验收线改文件时撤掉本豁免" } } },
  { file: "2026-11-06_r15_s2_holdout.cases" },
  { file: "2026-11-06_r15_s3_holdout.cases" },
  { file: "2026-11-08_r15_s5a_holdout.cases", stripModule: true },
  { file: "2026-11-09_r15_s5b_mid_holdout.cases" },
  // U1～U3（可见宿主未知字段 / 方法）：S2.1b-4 第 3 步起报 E0339（core/01 §1.4 第 5 条“过渡期可归 E0348”已删）；
  // 文件里 U1 的期望还写着 E0348，由验收线改（实施方不改探针文件），改之前 U1 计 1 条不符，属预期变化
  { file: "2026-11-09_r15_s5_mid2_holdout.cases", waive: { L2: { got: "接受", why: "D114：管道左端是可平凡复制的结构体时不写 own 是对的（core/02 §2.1），不再报 E0211；期望由验收线改文件时撤掉本豁免" } } },
  { file: "2026-11-09_r15_s5_final_holdout.cases" },
  { file: "2026-11-06_r15_s4_sugar.cases" },
  { file: "2026-11-09_r15_s5b_impl_probes.cases" },
  { file: "2026-11-09_r15_s6_impl_probes.cases" },
];

type Expect =
  | { readonly kind: "accept"; readonly value: string | null }
  | { readonly kind: "reject"; readonly codes: readonly string[]; readonly not: readonly string[] }
  | { readonly kind: "none"; readonly why: string };

const CODE_RE = /E\d{4}/g;

/** 一段期望文字（已去掉“期望”前缀 / “应”前缀）→ Expect */
function fromText(t0: string): Expect | null {
  const t = t0.trim();
  const acc = /^接受(?:\s+(-?\d+)(?![\w.]))?/.exec(t);
  if (acc !== null) return { kind: "accept", value: acc[1] ?? null };
  if (t.startsWith("拒绝") || t.startsWith("拒")) {
    // 拒绝后面紧跟的码才是期望码；括号里的补记（原期望、改判依据）不读
    const lead = /^拒绝?\s*((?:E\d{4}(?:\s*,\s*)?)+)/.exec(t);
    const codes = lead !== null ? [...lead[1]!.matchAll(CODE_RE)].map((m) => m[0]) : [];
    return { kind: "reject", codes, not: [] };
  }
  return null;
}

/** 说明里的“应 …”：应接受 / 应拒 / 应 E0345 / 应只 E0339，不叠 E0348 */
function fromShould(body: string): Expect | null {
  const m = /应(只)?\s*(接受(?:\s*(-?\d+)(?![\w.]))?|拒绝?|E\d{4})([^）]*)/.exec(body);
  if (m === null) return null;
  const rest = m[4] ?? "";
  if (m[2]!.startsWith("接受")) return { kind: "accept", value: m[3] ?? null };
  if (m[2]!.startsWith("拒")) return { kind: "reject", codes: [], not: [] };
  const not = /不叠\s*(E\d{4})/.exec(rest);
  return { kind: "reject", codes: [m[2]!], not: not !== null ? [not[1]!] : [] };
}

function parseExpect(head: string): Expect {
  const parts = head.split("|").map((s) => s.trim());
  for (const p of parts.slice(1)) {
    const t = p.startsWith("期望") ? p.slice(2) : p;
    const e = fromText(t);
    if (e !== null && (p.startsWith("期望") || /^(接受|拒绝)/.test(p))) return e;
  }
  const s = fromShould(head);
  if (s !== null) return s;
  const col = parts[1] ?? "";
  return { kind: "none", why: /^(待判|对照)/.test(col) ? col.split(/[：:（(]/)[0]! : "没有期望" };
}

interface Probe {
  readonly id: string;
  readonly n: number;
  readonly head: string;
  readonly text: string;
  readonly expect: Expect;
}

function parseCases(text: string, stripModule: boolean): Probe[] {
  const out: Probe[] = [];
  const seen = new Map<string, number>();
  for (const part of text.split(/\n(?=\/\/# )/)) {
    const m = /^\/\/# (\S+)([^\n]*)/.exec(part);
    if (m === null) continue;
    const id = m[1]!;
    const n = (seen.get(id) ?? 0) + 1;
    seen.set(id, n);
    const head = `${id}${m[2]!}`;
    let src = part.slice(part.indexOf("\n") + 1);
    if (stripModule) src = src.split("\n").filter((l) => !/^module\s/.test(l)).join("\n");
    out.push({ id, n, head, text: src, expect: parseExpect(head) });
  }
  return out;
}

async function main(): Promise<number> {
  const argv = process.argv.slice(2);
  let show = 50;
  let listOnly = false;
  const files: FileSpec[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "--show") show = Number(argv[++i]);
    else if (a === "--list") listOnly = true;
    else if (a.startsWith("--")) {
      console.error(`未知参数 ${a}`);
      return 2;
    } else files.push({ file: a });
  }
  const specs = files.length > 0 ? files : FILES;

  const corpus = await import(join(compilerDir, "src/backend/js/corpus.ts"));
  const run = await import(join(compilerDir, "src/backend/js/run.ts"));

  const judge = (p: Probe): { ok: boolean; got: string } => {
    const u = { id: `p/${p.id}`, corpus: "spec_corpus", files: [{ name: "p.jn", text: p.text }], knownGap: false };
    const r = corpus.checkerVerdict(u) as { verdict: string; codes: string[]; asts: { span: { file: string } }[] };
    let codes = [...new Set(r.codes.map((c) => c.split("_")[0]!))];
    if (r.verdict === "parse") {
      // 与 run.parseSource 同一条路径，但保留诊断自带的码
      const { segments, diagnostics } = extractSegments(p.text, "p.jn");
      type Dg = { code?: string | null };
      const ds: Dg[] = [...(diagnostics as readonly object[] as readonly Dg[])];
      for (const seg of segments) {
        const lx = lex("\n".repeat(Math.max(0, seg.lineOffset - 1)) + seg.code, "p.jn");
        ds.push(...(lx.diagnostics as readonly object[] as readonly Dg[]), ...(parseTokens(lx.tokens, "p.jn").diagnostics as readonly object[] as readonly Dg[]));
      }
      const own = [...new Set(ds.map((d) => (d.code ?? "").split("_")[0]!).filter((c) => /^E\d{4}$/.test(c)))];
      if (own.length > 0) codes = own;
    }
    const e = p.expect;
    if (e.kind === "reject") {
      if (r.verdict === "accepted") return { ok: false, got: "接受" };
      const got = `拒绝 ${codes.join(",")}`;
      const hasCode = e.codes.length === 0 || e.codes.some((c) => codes.includes(c));
      const stacked = e.not.filter((c) => codes.includes(c));
      return { ok: hasCode && stacked.length === 0, got };
    }
    if (e.kind === "none") return { ok: true, got: "" };
    if (r.verdict !== "accepted") return { ok: false, got: `拒绝 ${codes.join(",")}` };
    try {
      const ld = run.load(r.asts.map((a) => ({ file: a.span.file, ast: a })), 50_000);
      const d = run.collectDecls(r.asts);
      if (d.fns.get("f") === undefined) return { ok: true, got: "" };
      for (let v = 0; v < 4; v++) {
        const o = run.driveRet(ld, d.fns.get("f"), d, v) as { outcome: { kind: string; detail?: unknown }; value: unknown };
        if (o.outcome.kind !== "pass") return { ok: false, got: `接受，jrt ${o.outcome.kind}（驱动 ${v}）${String(o.outcome.detail ?? "").slice(0, 60)}` };
        if (e.value !== null && String(o.value) !== e.value) return { ok: false, got: `接受，返回 ${String(o.value)}（驱动 ${v}）` };
      }
    } catch (err) {
      return { ok: false, got: `接受，jrt 抛异常 ${(err as Error).message.slice(0, 60)}` };
    }
    return { ok: true, got: "" };
  };

  let scored = 0;
  let good = 0;
  let unscored = 0;
  let waived = 0;
  const bad: string[] = [];
  for (const spec of specs) {
    const path = isAbsolute(spec.file) ? spec.file : join(testsDir, spec.file);
    if (!existsSync(path)) {
      console.error(`找不到 ${path}`);
      return 2;
    }
    const probes = parseCases(readFileSync(path, "utf8"), spec.stripModule === true);
    if (probes.length === 0) {
      console.error(`${spec.file}：解析不出任何探针`);
      return 2;
    }
    let fScored = 0;
    let fGood = 0;
    const fSkipped: string[] = [];
    const fWaived: string[] = [];
    let fNone = 0;
    for (const p of probes) {
      const skipWhy = spec.skip?.[p.id];
      if (skipWhy !== undefined) {
        fSkipped.push(`${p.id}（${skipWhy}）`);
        continue;
      }
      if (p.expect.kind === "none") {
        fNone++;
        continue;
      }
      fScored++;
      if (listOnly) continue;
      const r = judge(p);
      const w = spec.waive?.[p.id];
      if (r.ok) fGood++;
      else if (w !== undefined && r.got === w.got) {
        fGood++;
        fWaived.push(`${p.id}（${w.why}）`);
      } else {
        const e = p.expect;
        const want = e.kind === "accept" ? `接受${e.value !== null ? " " + e.value : ""}` : `拒绝${e.kind === "reject" && e.codes.length > 0 ? " " + e.codes.join(",") : ""}${e.kind === "reject" && e.not.length > 0 ? `（不叠 ${e.not.join(",")}）` : ""}`;
        bad.push(`${spec.file} ${p.id}${p.n > 1 ? `#${p.n}` : ""}：期望 ${want}，实得 ${r.got}`);
      }
    }
    scored += fScored;
    good += listOnly ? 0 : fGood;
    unscored += fNone + fSkipped.length;
    console.log(
      `${listOnly || fGood === fScored ? "✅" : "❌"} ${spec.file}：${probes.length} 条，计分 ${fScored}${listOnly ? "" : `、符合 ${fGood}`}，` +
        `未计 ${fNone + fSkipped.length}${fSkipped.length > 0 ? `（${fSkipped.join("；")}）` : ""}` +
        (fWaived.length > 0 ? `；豁免 ${fWaived.length}：${fWaived.join("；")}` : ""),
    );
    waived += fWaived.length;
  }
  if (listOnly) {
    console.log(`\n探针 ${specs.length} 个文件，计分 ${scored} 条，未计 ${unscored} 条`);
    return 0;
  }
  for (const b of bad.slice(0, show)) console.log(`  不符：${b}`);
  if (bad.length > show) console.log(`  …另有 ${bad.length - show} 条不符`);
  console.log(`\n探针 ${specs.length} 个文件，计分 ${scored} 条：符合 ${good}（含豁免 ${waived}），不符 ${bad.length}；未计 ${unscored} 条`);
  return bad.length === 0 ? 0 : 1;
}

process.exit(await main());
