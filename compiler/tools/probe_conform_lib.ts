// ============================================================================
// probe_conform_lib —— E33 R15 探针按期望列打分纯逻辑模块（零顶层副作用）
//
// 供 `tools/probe_conform.ts` 独立 CLI 与 `tools/corpus_bundle.ts` 共享检查束共用同一真值实现。
// ============================================================================

import { extractSegments } from "../src/frontend/fence_extractor.ts";
import { lex } from "../src/frontend/lexer.ts";
import { parseTokens } from "../src/frontend/rd_parser.ts";
import type { ModuleFile } from "../src/frontend/surface_ast.ts";
import { collectDecls, driveRet, load } from "../src/backend/js/run.ts";
import type { Verdict } from "../src/backend/js/corpus.ts";

export interface ProbeFileSpec {
  readonly file: string;
  readonly stripModule?: boolean;
  readonly skip?: Readonly<Record<string, string>>;
  readonly waive?: Readonly<Record<string, { readonly got: string; readonly why: string }>>;
}

/** 回归内置集：验收线的 R15 探针与留出，加实施方的探针（S5b、S6）。文件名相对 docs/tests/。 */
export const PROBE_FILES: readonly ProbeFileSpec[] = [
  { file: "2026-11-05_r13_probes.cases" },
  { file: "2026-11-05_r14_probes.cases" },
  { file: "2026-11-05_r15_probes.cases", waive: { ND1: { got: "接受", why: "D114：被 dyn 借着的可平凡复制记录上的 own 是复制（空操作），不动被借源，接受；期望由验收线改文件时撤掉本豁免" }, ND2: { got: "接受", why: "D114：被 dyn 借着的可平凡复制记录上的 own 是复制（空操作），不动被借源，接受；期望由验收线改文件时撤掉本豁免" }, ND3: { got: "接受", why: "D114：被 dyn 借着的可平凡复制记录上的 own 是复制（空操作），不动被借源，接受；期望由验收线改文件时撤掉本豁免" }, ND5: { got: "接受", why: "D114：被 dyn 借着的可平凡复制记录上的 own 是复制（空操作），不动被借源，接受；期望由验收线改文件时撤掉本豁免" }, ND8: { got: "接受", why: "D114：被 dyn 借着的可平凡复制记录上的 own 是复制（空操作），不动被借源，接受；期望由验收线改文件时撤掉本豁免" }, NDa1: { got: "接受", why: "D114：被 dyn 借着的可平凡复制记录上的 own 是复制（空操作），不动被借源，接受；期望由验收线改文件时撤掉本豁免" }, NDt2: { got: "接受", why: "D114：被 dyn 借着的可平凡复制记录上的 own 是复制（空操作），不动被借源，接受；期望由验收线改文件时撤掉本豁免" }, NM1: { got: "拒绝 E0106", why: "D233 / S4(a)：结构体视图字段 `h.s` 默认只读，不得作 `mut` 交出（core/02 §3.5）；期望由验收线改文件时撤掉本豁免" }, NM5: { got: "拒绝 E0106", why: "D233：只读形参 `s: []i64` 经 `var t = s` 转存后不得作 `mut` 交出（core/02 §3.5）；期望由验收线改文件时撤掉本豁免" }, NRb6: { got: "拒绝 E0106", why: "D233：由只读 `val s: []i64` 擦除得到的 `var d: dyn Tq` 不得作 `mut d` 交出（core/02 §3.5）；期望由验收线改文件时撤掉本豁免" }, NE1: { got: "拒绝 E0106", why: "P-38：[]T 恒只读禁写元素，impl Tk for []i64 内写 self[0] = 9 报 E0106（core/01 §2、core/02 §3.5）；期望由验收线改文件时撤掉本豁免" } } },
  { file: "2026-11-09_r15_d16_rewrite.cases" },
  { file: "2026-11-06_r15_s0_holdout.cases", skip: { H2: "按计划不计（R15 计划 S0 行，验收线判定）" }, waive: { J8p: { got: "接受", why: "D114：被 dyn 借着的可平凡复制记录上的 own 是复制（空操作），不动被借源，接受；期望由验收线改文件时撤掉本豁免" }, J15p: { got: "接受", why: "D114：被 dyn 借着的可平凡复制记录上的 own 是复制（空操作），不动被借源，接受；期望由验收线改文件时撤掉本豁免" }, J20p: { got: "接受", why: "D114：被 dyn 借着的可平凡复制记录上的 own 是复制（空操作），不动被借源，接受；期望由验收线改文件时撤掉本豁免" }, J9p: { got: "接受", why: "D114：被 dyn 借着的可平凡复制记录上的 own 是复制（空操作），不动被借源，接受；期望由验收线改文件时撤掉本豁免" }, H4p: { got: "接受", why: "D114：被 dyn 借着的可平凡复制记录上的 own 是复制（空操作），不动被借源，接受；期望由验收线改文件时撤掉本豁免" } } },
  { file: "2026-11-06_r15_s2_holdout.cases" },
  { file: "2026-11-06_r15_s3_holdout.cases" },
  { file: "2026-11-08_r15_s5a_holdout.cases", stripModule: true, waive: { X0: { got: "拒绝 E0611", why: "FFI-1（P-02 v3.2 R-2=A）：外部 C 调用 m.sqrt(x) 须位于块级 mask [Unsafe] 内，未包裹报 E0611（R04 §5.2）；期望由验收线改文件时撤掉本豁免" } } },
  { file: "2026-11-09_r15_s5b_mid_holdout.cases" },
  { file: "2026-11-09_r15_s5_mid2_holdout.cases", waive: { L2: { got: "接受", why: "D114：管道左端是可平凡复制的结构体时不写 own 是对的（core/02 §2.1），不再报 E0211；期望由验收线改文件时撤掉本豁免" } } },
  { file: "2026-11-09_r15_s5_final_holdout.cases" },
  { file: "2026-11-06_r15_s4_sugar.cases" },
  { file: "2026-11-09_r15_s5b_impl_probes.cases", waive: { Q20: { got: "拒绝 E0611", why: "FFI-1（P-02 v3.2 R-2=A）：外部 C 调用 m.sqrt(x) 须位于块级 mask [Unsafe] 内，未包裹报 E0611（R04 §5.2）；期望由验收线改文件时撤掉本豁免" } } },
  { file: "2026-11-09_r15_s6_impl_probes.cases" },
];

export type ProbeExpect =
  | { readonly kind: "accept"; readonly value: string | null }
  | { readonly kind: "reject"; readonly codes: readonly string[]; readonly not: readonly string[] }
  | { readonly kind: "none"; readonly why: string };

const CODE_RE = /E\d{4}/g;

function fromText(t0: string): ProbeExpect | null {
  const t = t0.trim();
  const acc = /^接受(?:\s+(-?\d+)(?![\w.]))?/.exec(t);
  if (acc !== null) return { kind: "accept", value: acc[1] ?? null };
  if (t.startsWith("拒绝") || t.startsWith("拒")) {
    const lead = /^拒绝?\s*((?:E\d{4}(?:\s*,\s*)?)+)/.exec(t);
    const codes = lead !== null ? [...lead[1]!.matchAll(CODE_RE)].map((m) => m[0]) : [];
    return { kind: "reject", codes, not: [] };
  }
  return null;
}

function fromShould(body: string): ProbeExpect | null {
  const m = /应(只)?\s*(接受(?:\s*(-?\d+)(?![\w.]))?|拒绝?|E\d{4})([^）]*)/.exec(body);
  if (m === null) return null;
  const rest = m[4] ?? "";
  if (m[2]!.startsWith("接受")) return { kind: "accept", value: m[3] ?? null };
  if (m[2]!.startsWith("拒")) return { kind: "reject", codes: [], not: [] };
  const not = /不叠\s*(E\d{4})/.exec(rest);
  return { kind: "reject", codes: [m[2]!], not: not !== null ? [not[1]!] : [] };
}

function parseExpect(head: string): ProbeExpect {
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

export interface ProbeCase {
  readonly id: string;
  readonly n: number;
  readonly head: string;
  readonly text: string;
  readonly expect: ProbeExpect;
}

export function parseProbeCases(text: string, stripModule: boolean): ProbeCase[] {
  const out: ProbeCase[] = [];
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

export function judgeProbeVerdict(
  p: ProbeCase,
  r: { readonly verdict: Verdict; readonly codes: readonly string[]; readonly asts: readonly ModuleFile[] },
): { readonly ok: boolean; readonly got: string } {
  let codes = [...new Set(r.codes.map((c) => c.split("_")[0]!))];
  if (r.verdict === "parse") {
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
    const asts = r.asts as ModuleFile[];
    const ld = load(asts.map((a) => ({ file: a.span.file, ast: a })), 50_000);
    const d = collectDecls(asts);
    const fn = d.fns.get("f");
    if (fn === undefined) return { ok: true, got: "" };
    for (let v = 0; v < 4; v++) {
      const o = driveRet(ld, fn, d, v);
      if (o.outcome.kind !== "pass") return { ok: false, got: `接受，jrt ${o.outcome.kind}（驱动 ${v}）${String(o.outcome.detail ?? "").slice(0, 60)}` };
      if (e.value !== null && String(o.value) !== e.value) return { ok: false, got: `接受，返回 ${String(o.value)}（驱动 ${v}）` };
    }
  } catch (err) {
    return { ok: false, got: `接受，jrt 抛异常 ${(err as Error).message.slice(0, 60)}` };
  }
  return { ok: true, got: "" };
}

export function formatProbeExpectWant(e: ProbeExpect): string {
  return e.kind === "accept"
    ? `接受${e.value !== null ? " " + e.value : ""}`
    : `拒绝${e.kind === "reject" && e.codes.length > 0 ? " " + e.codes.join(",") : ""}${e.kind === "reject" && e.not.length > 0 ? `（不叠 ${e.not.join(",")}）` : ""}`;
}

export function formatProbeConformSummary(fileCount: number, scored: number, good: number, waived: number, badCount: number, unscored: number): string {
  return `探针 ${fileCount} 个文件，计分 ${scored} 条：符合 ${good}（含豁免 ${waived}），不符 ${badCount}；未计 ${unscored} 条`;
}
