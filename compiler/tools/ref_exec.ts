// ============================================================================
// ref_exec —— M2b-1 参考执行差分统计（R5），只读
//
// 依据：docs/plan/m2b_reference_execution_plan.md §3.2。对规范语料、35 号语料与 seed_10
// 逐单元取现行检查器的结论（有无错误级诊断），逐函数用参考执行运行（零参函数直接调用，
// 其余自动驱动；另跑蓝图测试），按差分矩阵归类：
//   接受 ∧ 无违例         一致
//   接受 ∧ 违例 / 泄漏    健全性缺陷（须为 0）；若单元是“规则尚未实现”的反例（gap N），记为已知缺口
//   拒绝 ∧ 违例 / 泄漏    一致（拒绝有据）
//   拒绝 ∧ 无违例         疑似误拒（一次执行只覆盖一条路径）
// 另记：vnext（门禁拦下，不执行）、不可执行、ill-typed、超时、故障。
//
// 运行：node tools/ref_exec.ts [--verbose]
// 退出码：健全性缺陷非 0 即为 1。
// ============================================================================

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { collectDecls, drive, load, parseSource, runOne, type TestOutcome } from "../src/backend/js/run.ts";
import { featureGate } from "../src/frontend/feature_gate.ts";
import type { ModuleFile } from "../src/frontend/surface_ast.ts";
import { blocksSema, checkMissingImpls, checkModule, isWarningCode } from "../src/sema/check.ts";

const here = dirname(fileURLToPath(import.meta.url));
const compilerDir = join(here, "..");
const repo = join(compilerDir, "..");

interface Unit {
  readonly id: string;
  readonly corpus: "spec_corpus" | "35 号" | "seed_10";
  readonly files: readonly { name: string; text: string }[];
  /** 单元是否为“规则尚未实现”的反例（现行检查器放行属预期） */
  readonly knownGap: boolean;
}

type Verdict = "accepted" | "rejected" | "vnext" | "parse";

interface Result {
  readonly unit: Unit;
  readonly verdict: Verdict;
  readonly codes: readonly string[];
  readonly outcomes: readonly TestOutcome[];
}

// ---- 语料收集 --------------------------------------------------------------------

function specCorpus(): Unit[] {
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

function corpus35(): Unit[] {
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

function seed10(): Unit[] {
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

function checkerVerdict(u: Unit): { verdict: Verdict; codes: string[]; asts: ModuleFile[] } {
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

// ---- 参考执行 --------------------------------------------------------------------

function execute(u: Unit, asts: ModuleFile[]): TestOutcome[] {
  const inputs = asts.map((ast) => ({ file: ast.span.file, ast }));
  let ld;
  try {
    ld = load(inputs, 200_000);
  } catch (e) {
    return [{ name: u.id, kind: "unrunnable", detail: `装载失败：${(e as Error).message}` }];
  }
  const d = collectDecls(asts);
  const out: TestOutcome[] = [];
  for (const decl of d.fns.values()) out.push(drive(ld, decl, d));
  for (const t of ld.tests) out.push(runOne(ld, t.name, t.fn));
  return out;
}

const BAD = new Set(["violation", "leak"]);

/** 内存安全规则：其拒绝才参与差分（其余为语法、名字、契约、类型良构等，参考执行不判） */
const MEMORY_CODES = new Set([
  "E0106", "E0201", "E0202", "E0203", "E0205", "E0207", "E0211", "E0214", "E0219", "E0220", "E0225", "E0226",
]);

function main(argv: readonly string[]): number {
  const verbose = argv.includes("--verbose");
  const units = [...specCorpus(), ...corpus35(), ...seed10()];
  const results: Result[] = [];
  for (const u of units) {
    const { verdict, codes, asts } = checkerVerdict(u);
    const outcomes = verdict === "accepted" || verdict === "rejected" ? execute(u, asts) : [];
    results.push({ unit: u, verdict, codes, outcomes });
  }

  const cell = {
    acceptedClean: 0,
    soundness: [] as Result[],
    knownGap: [] as Result[],
    rejectedBad: 0,
    suspectedFalseReject: [] as Result[],
    nonMemoryReject: 0,
  };
  const kinds = new Map<string, number>();
  let vnext = 0;
  let parse = 0;
  for (const r of results) {
    if (r.verdict === "vnext") {
      vnext += 1;
      continue;
    }
    if (r.verdict === "parse") {
      parse += 1;
      continue;
    }
    for (const o of r.outcomes) kinds.set(o.kind, (kinds.get(o.kind) ?? 0) + 1);
    const bad = r.outcomes.some((o) => BAD.has(o.kind));
    if (r.verdict === "accepted") {
      if (!bad) cell.acceptedClean += 1;
      else if (r.unit.knownGap) cell.knownGap.push(r);
      else cell.soundness.push(r);
    } else if (bad) cell.rejectedBad += 1;
    else if (!r.codes.some((c) => MEMORY_CODES.has(c.slice(0, 5)))) cell.nonMemoryReject += 1;
    else cell.suspectedFalseReject.push(r);
  }

  const show = (r: Result): string => {
    const bad = r.outcomes.filter((o) => o.kind !== "pass").map((o) => `${o.name}:${o.kind}`).join(" ");
    return `  - [${r.unit.corpus}] ${r.unit.id} 检查器=${r.verdict}${r.codes.length > 0 ? `(${r.codes.map((c) => c.slice(0, 5)).join(",")})` : ""} 参考执行=${bad || "全部通过"}`;
  };
  if (cell.soundness.length > 0) {
    console.log("❌ 健全性缺陷（检查器接受，参考执行报违例或泄漏）：");
    for (const r of cell.soundness) {
      console.log(show(r));
      for (const o of r.outcomes) if (BAD.has(o.kind)) console.log(`      ${o.detail}`);
    }
  }
  if (verbose) {
    console.log("已知缺口（规则尚未实现的反例，参考执行报出其后果）：");
    for (const r of cell.knownGap) console.log(show(r));
    console.log("疑似误拒（检查器拒绝，本次执行无违例）：");
    for (const r of cell.suspectedFalseReject) console.log(show(r));
  }
  if (argv.includes("--details")) {
    console.log("非通过的运行明细：");
    for (const r of results) {
      for (const o of r.outcomes) {
        if (o.kind !== "pass") console.log(`  - [${r.unit.corpus}] ${r.unit.id} ${r.verdict} ${o.name}:${o.kind} ${o.detail.slice(0, 120)}`);
      }
      if (r.verdict === "parse") console.log(`  - [${r.unit.corpus}] ${r.unit.id} 解析阶段拒绝`);
    }
  }
  const runs = [...kinds.entries()].map(([k, n]) => `${k} ${n}`).join("、");
  console.log(
    `\n单元 ${results.length}（vnext ${vnext}、解析阶段拒绝 ${parse}）；函数与测试运行：${runs}。`,
  );
  console.log(
    `差分：接受且干净 ${cell.acceptedClean}；健全性缺陷 ${cell.soundness.length}；已知缺口 ${cell.knownGap.length}；` +
      `拒绝且违例 ${cell.rejectedBad}；疑似误拒 ${cell.suspectedFalseReject.length}（内存规则）；非内存规则拒绝 ${cell.nonMemoryReject}（不参与差分）。`,
  );
  return cell.soundness.length > 0 ? 1 : 0;
}

process.exit(main(process.argv.slice(2)));
