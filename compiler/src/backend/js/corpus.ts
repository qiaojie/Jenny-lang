// ============================================================================
// backend/js/corpus —— 参考执行的语料单元与检查器结论（R5 / R6 共用）
//
// 语料：规范语料（compiler/tests/spec_corpus）、35 号、seed_10。检查器结论在进程内按
// jenny check 同序计算：解析、门禁、语义。
// ============================================================================

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { featureGate } from "../../frontend/feature_gate.ts";
import type { ModuleFile } from "../../frontend/surface_ast.ts";
import { blocksSema, checkMissingImpls, checkModule, isWarningCode } from "../../sema/check.ts";
import { parseSource, type TestOutcome } from "./run.ts";

const here = dirname(fileURLToPath(import.meta.url));
const compilerDir = join(here, "..", "..", "..");
const repo = join(compilerDir, "..");

export interface Unit {
  readonly id: string;
  readonly corpus: "spec_corpus" | "35 号" | "seed_10";
  readonly files: readonly { name: string; text: string }[];
  /** 单元是否为“规则尚未实现”的反例（现行检查器放行属预期） */
  readonly knownGap: boolean;
}

export type Verdict = "accepted" | "rejected" | "vnext" | "parse";


// ---- 语料收集 --------------------------------------------------------------------

export function specCorpus(): Unit[] {
  const root = join(compilerDir, "tests", "spec_corpus");
  const out: Unit[] = [];
  const walk = (dir: string): void => {
    for (const name of readdirSync(dir).sort()) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) {
        const main = join(p, "case.jn");
        if (existsSync(main)) {
          const files = readdirSync(p)
            .filter((f) => f.endsWith(".jn") || f.endsWith(".jni"))
            .map((f) => ({ name: f, text: readFileSync(join(p, f), "utf8") }));
          out.push(unitOf(relative(root, p), files));
        } else walk(p);
      } else if (name.endsWith(".jn")) {
        out.push(unitOf(relative(root, p), [{ name, text: readFileSync(p, "utf8") }]));
      }
    }
  };
  walk(root);
  return out;
}

function unitOf(id: string, files: { name: string; text: string }[]): Unit {
  const main = files.find((f) => f.name === "case.jn") ?? files[0];
  const head = main?.text ?? "";
  const mode = /^\/\/\s*mode:\s*(\S+)/m.exec(head)?.[1] ?? "";
  const isNeg = /^\/\/\s*case:\s*[EW]\d{4}-N/m.test(head);
  return { id, corpus: "spec_corpus", files, knownGap: isNeg && (mode === "gap" || mode === "known") };
}

export function corpus35(): Unit[] {
  const text = readFileSync(join(repo, "docs", "design", "specs", "tests", "35_k0_axiom_examples.md"), "utf8");
  const out: Unit[] = [];
  for (const m of text.matchAll(/^```jenny k0 (\S+) mode=(\S+) expect=(\S+)\n([\s\S]*?)^```/gm)) {
    const [, id = "", mode = "", expect = "", body = ""] = m;
    out.push({
      id,
      corpus: "35 号",
      files: [{ name: `${id}.jn`, text: body }],
      knownGap: mode !== "run" && expect !== "-",
    });
  }
  return out;
}

export function seed10(): Unit[] {
  const root = join(repo, "benchmarks", "seed_10");
  return readdirSync(root)
    .sort()
    .map((d) => ({
      id: d,
      corpus: "seed_10" as const,
      files: readdirSync(join(root, d))
        .filter((f) => f.endsWith(".jn") || f.endsWith(".jni"))
        .map((f) => ({ name: f, text: readFileSync(join(root, d, f), "utf8") })),
      knownGap: false,
    }));
}

// ---- 检查器结论（与 jenny check 同序：解析、门禁、语义；进程内） -------------------

export function checkerVerdict(u: Unit): { verdict: Verdict; codes: string[]; asts: ModuleFile[] } {
  const codes: string[] = [];
  const asts: ModuleFile[] = [];
  let parseFail = false;
  let gated = false;
  const blueprints: ModuleFile[] = [];
  const impls: ModuleFile[] = [];
  for (const f of u.files) {
    const p = parseSource(f.text, f.name);
    if (p.parseErrors.length > 0) parseFail = true;
    for (const inp of p.inputs) {
      asts.push(inp.ast);
      if (featureGate(inp.ast).length > 0) gated = true;
      (f.name.endsWith(".jni") ? blueprints : impls).push(inp.ast);
    }
  }
  if (parseFail) return { verdict: "parse", codes: ["E0105"], asts };
  if (gated) return { verdict: "vnext", codes: ["E0109"], asts };
  for (const ast of impls) for (const d of checkModule(ast, blueprints)) codes.push(d.code);
  for (const ast of blueprints) for (const d of checkModule(ast)) codes.push(d.code);
  if (blueprints.length > 0 && impls.length > 0) for (const d of checkMissingImpls(blueprints, impls)) codes.push(d.code);
  const errors = codes.filter((c) => !isWarningCode(c) && !blocksSema(c));
  return { verdict: errors.length > 0 ? "rejected" : "accepted", codes: [...new Set(errors)], asts };
}

/** 内存安全规则：其拒绝才参与差分（其余为语法、名字、契约、类型良构等，参考执行不判） */
export const MEMORY_CODES = new Set([
  "E0106", "E0201", "E0202", "E0203", "E0205", "E0207", "E0211", "E0214", "E0219", "E0220", "E0225", "E0226",
]);

// ---- 执行结论 --------------------------------------------------------------------

/** 内存违例类结果（健全性判定所用） */
export const BAD: ReadonlySet<string> = new Set(["violation", "leak"]);

/**
 * 单元的执行结论（2026-10-29 独立复验 M1）：任一运行违例或泄漏为 "bad"；否则每个函数与
 * 测试至少有一次运行为 pass 才为 "clean"；其余（含无任何运行）为 "unverified"
 */
export function unitOutcome(outcomes: readonly TestOutcome[]): "bad" | "clean" | "unverified" {
  if (outcomes.some((o) => BAD.has(o.kind))) return "bad";
  if (outcomes.length === 0) return "unverified";
  const passed = new Map<string, boolean>();
  for (const o of outcomes) passed.set(o.name, (passed.get(o.name) ?? false) || o.kind === "pass");
  return [...passed.values()].every((p) => p) ? "clean" : "unverified";
}
