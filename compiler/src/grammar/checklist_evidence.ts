// ============================================================================
// checklist_evidence —— GRAMMAR_CHECKLIST 的证据列（手写，非生成物）
// T-20261117-grammar-checklist-evidence（台账 D163）。三类证据，全部按布尔值进清单
// （不写计数，避免每加一条语料清单就漂移）：
//   - 门禁：syntax/*/index.ts 的 gate 规则（feature_gate 的同一数据源）；tier 为 vnext 的产生式整个门禁，其余有规则的是部分分支门禁；
//   - 检查器：spec_corpus 里有 mode: run 的正例（P 号、期望码不含 E、不带 vnext: true）用到该产生式——E16 保证这些正例被检查器接受；
//   - jrt：上述正例里不带 // exec: 豁免的——E16 保证它们在 jrt 上执行干净。
// 产生式识别只用 production_probes.ts；本模块另做识别谓词自检（每条 nodes 产生式须在自己的 coverage_table 正例里命中）。
// 只由 ebnf_sync 动态导入（grammar-sync / grammar-check 时），不进编译热路径。
// ============================================================================

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { extractSegments } from "../frontend/fence_extractor.ts";
import { lex } from "../frontend/lexer.ts";
import { parseTokens } from "../frontend/rd_parser.ts";
import { collectProductions, PRODUCTION_PROBES } from "./production_probes.ts";

export interface GateInfo {
  /** 规则原因（去重，按出现序）。整个 / 部分门禁由产生式 tier 区分（vnext = 整个），规则粒度是节点种类，不是产生式 */
  readonly reasons: readonly string[];
}

export interface ChecklistEvidence {
  readonly gate: ReadonlyMap<string, GateInfo>;
  /** 有被检查器接受的 run 正例 */
  readonly checker: ReadonlySet<string>;
  /** 有在 jrt 上执行干净的 run 正例 */
  readonly jrt: ReadonlySet<string>;
  /** 产生式 → 识别类别（nodes / union / lexical），清单据此把选择产生式与词法元素记“—” */
  readonly probeKinds: ReadonlyMap<string, string>;
  /** 识别谓词自检与语料读取的问题（grammar-check 计为失败） */
  readonly problems: readonly string[];
}

const CORPUS_REL = "compiler/tests/spec_corpus";
const REGISTRY_REL = "compiler/src/syntax/index.gen.ts";
const COVERAGE_REL = "compiler/tests/parser/coverage_table.ts";

/** 解析一份源码（.jn 整文件 / .jni 围栏段），返回各段 AST 与是否有解析诊断 */
function parseAll(text: string, file: string): { asts: unknown[]; errors: number } {
  const { segments, diagnostics } = extractSegments(text, file);
  let errors = diagnostics.length;
  const asts: unknown[] = [];
  for (const seg of segments) {
    const lx = lex(seg.code, file);
    const pr = parseTokens(lx.tokens, file);
    errors += lx.diagnostics.length + pr.diagnostics.length;
    asts.push(pr.file);
  }
  return { asts, errors };
}

interface CorpusUnit {
  readonly id: string;
  readonly head: string;
  readonly files: readonly { name: string; text: string }[];
}

/** spec_corpus 单元：单文件，或含 case.jn 的目录（目录内全部 .jn / .jni），与 spec_corpus.ts / corpus.ts 同口径 */
function corpusUnits(root: string): CorpusUnit[] {
  const base = join(root, CORPUS_REL);
  const out: CorpusUnit[] = [];
  const walk = (dir: string): void => {
    for (const name of readdirSync(dir).sort()) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) {
        const main = join(p, "case.jn");
        if (existsSync(main)) {
          const files = readdirSync(p)
            .filter((f) => f.endsWith(".jn") || f.endsWith(".jni"))
            .sort()
            .map((f) => ({ name: f, text: readFileSync(join(p, f), "utf8") }));
          out.push({ id: name, head: readFileSync(main, "utf8"), files });
        } else walk(p);
      } else if (name.endsWith(".jn")) {
        const text = readFileSync(p, "utf8");
        out.push({ id: name, head: text, files: [{ name, text }] });
      }
    }
  };
  if (existsSync(base)) walk(base);
  return out;
}

function headerOf(src: string): Map<string, string> {
  const meta = new Map<string, string>();
  for (const line of src.split(/\r?\n/)) {
    const m = /^\/\/\s*(case|expect|mode|exec|vnext):\s*(.*?)\s*$/.exec(line);
    if (m !== null) meta.set(m[1] ?? "", m[2] ?? "");
    else if (line.trim() !== "" && !line.startsWith("//")) break;
  }
  return meta;
}

/** 门禁规则 → 产生式表（动态导入磁盘上的注册表，与 validateRegistry 同法） */
async function gateInfo(root: string, problems: string[]): Promise<Map<string, GateInfo>> {
  const out = new Map<string, { reasons: string[] }>();
  try {
    const mod = (await import(`${pathToFileURL(join(root, REGISTRY_REL)).href}?v=${Date.now()}`)) as {
      features: readonly { gate?: readonly { production: string; reason: string }[] }[];
    };
    for (const f of mod.features) {
      for (const r of f.gate ?? []) {
        const g = out.get(r.production) ?? { reasons: [] };
        if (!g.reasons.includes(r.reason)) g.reasons.push(r.reason);
        out.set(r.production, g);
      }
    }
  } catch (e) {
    problems.push(`证据列：门禁规则读取失败（index.gen.ts 或特性模块无法加载）：${e}`);
  }
  return out;
}

/** 识别谓词自检：每条 nodes 产生式须在自己的 coverage_table 正例片段里命中 */
async function probeSelfTest(root: string, problems: string[]): Promise<void> {
  let coverage: ReadonlyArray<readonly [string, string]>;
  try {
    const mod = (await import(pathToFileURL(join(root, COVERAGE_REL)).href)) as { COVERAGE: ReadonlyArray<readonly [string, string]> };
    coverage = mod.COVERAGE;
  } catch (e) {
    problems.push(`证据列：coverage_table 读取失败：${e}`);
    return;
  }
  const snippets = new Map<string, string[]>();
  for (const [name, src] of coverage) snippets.set(name, [...(snippets.get(name) ?? []), src]);
  for (const [prod, probe] of Object.entries(PRODUCTION_PROBES)) {
    if (probe.kind !== "nodes") continue;
    const srcs = snippets.get(prod);
    if (srcs === undefined) {
      problems.push(`证据列自检：产生式 ${prod} 在 coverage_table 没有正例片段，无法校验识别谓词`);
      continue;
    }
    const hit = srcs.some((src) => {
      const got = new Set<string>();
      for (const ast of parseAll(src, "coverage.jn").asts) collectProductions(ast, got);
      return got.has(prod);
    });
    if (!hit) problems.push(`证据列自检：产生式 ${prod} 的识别谓词在它自己的 coverage_table 正例里没有命中（production_probes.ts 登记有误）`);
  }
}

export async function loadChecklistEvidence(root: string): Promise<ChecklistEvidence> {
  const problems: string[] = [];
  const gate = await gateInfo(root, problems);
  await probeSelfTest(root, problems);
  const checker = new Set<string>();
  const jrt = new Set<string>();
  for (const u of corpusUnits(root)) {
    const meta = headerOf(u.head);
    const id = meta.get("case") ?? "";
    const expect = meta.get("expect") ?? "";
    const positive = /^[EW]\d{4}-P\d+$/.test(id) && !/E\d{4}/.test(expect);
    // vnext: true 的用例在 spec_corpus 里放开门禁检查（--allow-vnext），不算现行检查器接受，不计入证据
    if (!positive || meta.get("mode") !== "run" || meta.get("vnext") === "true") continue;
    const used = new Set<string>();
    for (const f of u.files) {
      const { asts, errors } = parseAll(f.text, f.name);
      if (errors > 0) {
        problems.push(`证据列：run 正例 ${u.id}/${f.name} 有解析诊断（E16 应已拦下）`);
        continue;
      }
      for (const ast of asts) collectProductions(ast, used);
    }
    for (const p of used) checker.add(p);
    if (!meta.has("exec")) for (const p of used) jrt.add(p);
  }
  const probeKinds = new Map(Object.entries(PRODUCTION_PROBES).map(([k, v]) => [k, v.kind] as const));
  return { gate, checker, jrt, probeKinds, problems };
}
