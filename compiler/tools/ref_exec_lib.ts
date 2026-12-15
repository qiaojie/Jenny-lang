// ============================================================================
// ref_exec_lib —— E23 参考执行差分统计纯逻辑模块（零顶层副作用）
//
// 供 `tools/ref_exec.ts` 独立 CLI 与 `tools/corpus_bundle.ts` 共享检查束共用同一真值实现。
// ============================================================================

import { statSync } from "node:fs";
import { join } from "node:path";
import {
  classifyRefExecUnit,
  isBad,
  isGcAuditViolation,
  type Unit,
  type Verdict,
} from "../src/backend/js/corpus.ts";
import { collectDecls, dependencyInputs, drive, load, runOne, type TestOutcome } from "../src/backend/js/run.ts";
import type { ModuleFile as CoreModuleFile } from "../src/core/ast.ts";
import type { ModuleFile } from "../src/frontend/surface_ast.ts";
import type { GcAuditMode } from "../runtime/gc_rt.ts";

export interface RefExecResult {
  readonly unit: Unit;
  readonly verdict: Verdict;
  readonly codes: readonly string[];
  readonly outcomes: readonly TestOutcome[];
}

export function executeRefExecUnit(
  u: Unit,
  asts: ModuleFile[],
  variants = 1,
  gcAuditMode?: GcAuditMode,
  wovenCores?: ReadonlyMap<ModuleFile, CoreModuleFile>,
): TestOutcome[] {
  const inputs = asts.map((ast) => {
    const wc = wovenCores?.get(ast);
    return wc !== undefined ? { file: ast.span.file, ast, coreAst: wc } : { file: ast.span.file, ast };
  });
  let ld;
  try {
    // 带依赖包的单元与 `jenny run` 同样装载依赖模块和包图（台账 D60）
    const dep = u.src !== undefined ? dependencyInputs(statSync(u.src).isDirectory() ? join(u.src, "case.jn") : u.src, inputs.map((i) => i.file)) : null;
    ld = load(
      [...inputs, ...(dep?.extra ?? [])],
      200_000,
      dep?.pkg ?? null,
      gcAuditMode !== undefined ? { gcAuditMode } : {},
    );
  } catch (e) {
    return [{ name: u.id, kind: "unrunnable", detail: `装载失败：${(e as Error).message}` }];
  }
  const d = collectDecls(asts);
  const out: TestOutcome[] = [];
  for (const decl of d.fns.values()) for (let k = 0; k < variants; k++) out.push(drive(ld, decl, d, k));
  for (const t of ld.tests) out.push(runOne(ld, t.name, t.fn));
  return out;
}

export interface RefExecSummary {
  readonly ok: boolean;
  readonly summary: string;
  readonly headerLine: string;
  readonly results: readonly RefExecResult[];
  readonly cell: {
    readonly auditDefects: RefExecResult[];
    readonly acceptedClean: number;
    readonly acceptedUnverified: RefExecResult[];
    readonly soundness: RefExecResult[];
    readonly typeSoundness: RefExecResult[];
    readonly knownGap: RefExecResult[];
    readonly rejectedBad: number;
    readonly rejectedIlltyped: number;
    readonly rejectedUnverified: RefExecResult[];
    readonly suspectedFalseReject: RefExecResult[];
    readonly nonMemoryReject: number;
  };
}

export function createRefExecAccumulator(gcAuditMode?: GcAuditMode) {
  const results: RefExecResult[] = [];
  const cell = {
    auditDefects: [] as RefExecResult[],
    acceptedClean: 0,
    acceptedUnverified: [] as RefExecResult[],
    soundness: [] as RefExecResult[],
    typeSoundness: [] as RefExecResult[],
    knownGap: [] as RefExecResult[],
    rejectedBad: 0,
    rejectedIlltyped: 0,
    rejectedUnverified: [] as RefExecResult[],
    suspectedFalseReject: [] as RefExecResult[],
    nonMemoryReject: 0,
  };
  const kinds = new Map<string, number>();
  let vnext = 0;
  let parse = 0;

  return {
    feed(unit: Unit, verdict: Verdict, codes: readonly string[], asts: ModuleFile[], wovenCores?: ReadonlyMap<ModuleFile, CoreModuleFile>): void {
      const outcomes = verdict === "accepted" || verdict === "rejected" ? executeRefExecUnit(unit, asts, 1, gcAuditMode, wovenCores) : [];
      const r: RefExecResult = { unit, verdict, codes, outcomes };
      results.push(r);
      const bucket = classifyRefExecUnit(r.verdict, r.unit.knownGap, r.codes, r.outcomes);
      if (bucket === "vnext") {
        vnext += 1;
        return;
      }
      if (bucket === "parse") {
        parse += 1;
        return;
      }
      for (const o of r.outcomes) kinds.set(o.kind, (kinds.get(o.kind) ?? 0) + 1);
      switch (bucket) {
        case "auditDefect":
          cell.auditDefects.push(r);
          break;
        case "acceptedClean":
          cell.acceptedClean += 1;
          break;
        case "typeSoundness":
          cell.typeSoundness.push(r);
          break;
        case "acceptedUnverified":
          cell.acceptedUnverified.push(r);
          break;
        case "knownGap":
          cell.knownGap.push(r);
          break;
        case "soundness":
          cell.soundness.push(r);
          break;
        case "rejectedBad":
          cell.rejectedBad += 1;
          break;
        case "rejectedIlltyped":
          cell.rejectedIlltyped += 1;
          break;
        case "nonMemoryReject":
          cell.nonMemoryReject += 1;
          break;
        case "rejectedUnverified":
          cell.rejectedUnverified.push(r);
          break;
        case "suspectedFalseReject":
          cell.suspectedFalseReject.push(r);
          break;
      }
    },
    finish(): RefExecSummary {
      const runs = [...kinds.entries()].map(([k, n]) => `${k} ${n}`).join("、");
      const headerLine = `单元 ${results.length}（vnext ${vnext}、解析阶段拒绝 ${parse}）；函数与测试运行：${runs}。`;
      const summary =
        `差分：接受且干净 ${cell.acceptedClean}；接受但未验证 ${cell.acceptedUnverified.length}；健全性缺陷 ${cell.soundness.length}（内存）/ ${cell.typeSoundness.length}（类型）；审计缺陷 ${cell.auditDefects.length}；已知缺口 ${cell.knownGap.length}；` +
        `拒绝且违例 ${cell.rejectedBad}；拒绝且 illtyped ${cell.rejectedIlltyped}（类型层，单列）；疑似误拒 ${cell.suspectedFalseReject.length}（内存规则）；内存规则拒绝但未验证 ${cell.rejectedUnverified.length}；非内存规则拒绝 ${cell.nonMemoryReject}（不参与差分）。`;
      const ok = cell.auditDefects.length === 0 && cell.soundness.length === 0 && cell.typeSoundness.length === 0;
      return { ok, summary, headerLine, results, cell };
    },
  };
}

export function printRefExecReport(res: RefExecSummary, opts: { verbose?: boolean; details?: boolean } = {}): void {
  const show = (r: RefExecResult): string => {
    const bad = r.outcomes.filter((o) => o.kind !== "pass").map((o) => `${o.name}:${o.kind}`).join(" ");
    const outStr = bad || (r.outcomes.length === 0 ? "无运行" : "全部通过");
    return `  - [${r.unit.corpus}] ${r.unit.id} 检查器=${r.verdict}${r.codes.length > 0 ? `(${r.codes.map((c) => c.slice(0, 5)).join(",")})` : ""} 参考执行=${outStr}`;
  };
  const { cell, results } = res;
  if (cell.auditDefects.length > 0) {
    console.log("❌ 编译器/运行时 GC 审计缺陷（GC_AUDIT_*，不豁免于 rejected/knownGap）：");
    for (const r of cell.auditDefects) {
      console.log(show(r));
      for (const o of r.outcomes) if (isGcAuditViolation(o)) console.log(`      ${o.detail}`);
    }
  }
  if (cell.soundness.length > 0) {
    console.log("❌ 内存健全性缺陷（检查器接受，参考执行报违例或泄漏）：");
    for (const r of cell.soundness) {
      console.log(show(r));
      for (const o of r.outcomes) if (isBad(o)) console.log(`      ${o.detail}`);
    }
  }
  if (cell.typeSoundness.length > 0) {
    console.log("❌ 类型健全性缺陷（检查器接受，参考执行 illtyped）：");
    for (const r of cell.typeSoundness) {
      console.log(show(r));
      for (const o of r.outcomes) if (o.kind === "illtyped") console.log(`      ${o.detail}`);
    }
  }
  if (opts.verbose) {
    console.log("已知缺口（规则尚未实现的反例，参考执行报出其后果）：");
    for (const r of cell.knownGap) console.log(show(r));
    console.log("疑似误拒（检查器拒绝，本次执行无违例）：");
    for (const r of cell.suspectedFalseReject) console.log(show(r));
    console.log("未验证（未全部执行完成，不参与差分结论）：");
    for (const r of [...cell.acceptedUnverified, ...cell.rejectedUnverified]) console.log(show(r));
  }
  if (opts.details) {
    console.log("非通过的运行明细：");
    for (const r of results) {
      for (const o of r.outcomes) {
        if (o.kind !== "pass") console.log(`  - [${r.unit.corpus}] ${r.unit.id} ${r.verdict} ${o.name}:${o.kind} ${o.detail.slice(0, 120)}`);
      }
      if (r.verdict === "parse") console.log(`  - [${r.unit.corpus}] ${r.unit.id} 解析阶段拒绝`);
    }
  }
  console.log(`\n${res.headerLine}`);
  console.log(res.summary);
}
