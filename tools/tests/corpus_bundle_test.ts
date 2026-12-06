// ============================================================================
// corpus_bundle_test —— T-20261206-regress-efficiency-batch2 返工单测（R1 + N4）
//
// 通过纯函数 `runSharedCorpusPass` 注入自定义 `checkFn`（生产代码零测试开关），锁死：
//   R1a（X1 同构）：35 号单元抛异常时，E23 / E34 必须判红并报告“检查器抛异常”
//   R1b（无 E31 组合）：--only E23,E34 下规范语料抛异常，E23 / E34 均判红
//   R1c（含 E31 检查器真崩）：关闭 D33 重试仍抛错时，E23 / E34 / E31 全判红且 E31 报“检查器抛异常”（不误标为 D33 失败）
//   N4（D33 重试不重复计数）：仅在 probeInvariantCheck.on=true 时抛错，关闭重试后通过；E31 报“D33 失败”，E23/E34 照常通过，E36 单元数与写入数均不重复计
// ============================================================================

import assert from "node:assert/strict";
import type { Unit } from "../../compiler/src/backend/js/corpus.ts";
import { tyWriteAudit } from "../../compiler/src/verify/decl_check/synth.ts";
import { probeInvariantCheck } from "../../compiler/src/verify/decl_check/probe_guard.ts";
import type { Expr, TypeExpr } from "../../compiler/src/core/ast.ts";
import { runSharedCorpusPass, type CheckerVerdictFn, type SharedCorpusBatch } from "../../compiler/tools/corpus_bundle_lib.ts";
import { createTyGateAccumulator } from "../../compiler/tools/ty_audit_lib.ts";

function makeUnit(id: string, corpus: Unit["corpus"]): Unit {
  return { id, corpus, files: [{ name: "p.jn", text: "fn f() -> i64 { return 0 }\n" }], knownGap: false };
}

const okResult = () => ({ verdict: "rejected" as const, codes: ["E0345_TYPE_MISMATCH"], asts: [] });

export function runCorpusBundleUnitTests(): { readonly passed: number } {
  let passed = 0;
  const check = (name: string, fn: () => void): void => {
    fn();
    passed += 1;
    console.log(`  ✔ ${name}`);
  };

  check("R1a（X1 同构）：35 号单元抛异常时，共享束令 E23 / E34 判红且报检查器抛异常", () => {
    const batches: SharedCorpusBatch[] = [
      { units: [makeUnit("S1", "spec_corpus")], isSpecCorpus: true },
      { units: [makeUnit("A1-P1", "35 号"), makeUnit("A2-P1", "35 号")], isSpecCorpus: false },
    ];
    const tyGate = createTyGateAccumulator();
    const fn: CheckerVerdictFn = (u) => {
      if (u.id === "A1-P1") throw new Error("boom A1-P1");
      return okResult();
    };
    const res = runSharedCorpusPass(new Set(["E23", "E31", "E34", "E36"]), batches, tyGate, fn, 0);
    assert.equal(res.E23?.ok, false, `E23 应判红：${JSON.stringify(res.E23)}`);
    assert.equal(res.E34?.ok, false, `E34 应判红：${JSON.stringify(res.E34)}`);
    assert.match(res.E23!.summary, /检查器抛异常 1 个单元：A1-P1/);
    assert.match(res.E34!.summary, /检查器抛异常 1 个单元：A1-P1/);
    assert.equal(res.E31?.ok, true, `仅 35 号崩溃时 E31 应通过：${JSON.stringify(res.E31)}`);
    assert.equal(tyGate.finish().unitsTotal, 3, "E36 单元数应恰好为 3");
  });

  check("R1b（无 E31 组合）：仅选 E23,E34 时规范语料抛异常，E23 / E34 均判红", () => {
    const batches: SharedCorpusBatch[] = [
      { units: [makeUnit("S1", "spec_corpus"), makeUnit("S2", "spec_corpus")], isSpecCorpus: true },
    ];
    const fn: CheckerVerdictFn = (u) => {
      if (u.id === "S1") throw new Error("boom S1");
      return okResult();
    };
    const res = runSharedCorpusPass(new Set(["E23", "E34"]), batches, null, fn, 0);
    assert.equal(res.E23?.ok, false);
    assert.equal(res.E34?.ok, false);
    assert.match(res.E23!.summary, /检查器抛异常 1 个单元：S1/);
    assert.match(res.E34!.summary, /检查器抛异常 1 个单元：S1/);
  });

  check("R1c（含 E31 检查器真崩）：关闭 D33 重试仍抛错时 E23/E34/E31 全判红且 E31 报检查器抛异常（不误报 D33 失败）", () => {
    const batches: SharedCorpusBatch[] = [
      { units: [makeUnit("S1", "spec_corpus"), makeUnit("S2", "spec_corpus")], isSpecCorpus: true },
    ];
    const tyGate = createTyGateAccumulator();
    const fn: CheckerVerdictFn = (u) => {
      if (u.id === "S1") throw new Error("real checker crash");
      return okResult();
    };
    const res = runSharedCorpusPass(new Set(["E23", "E31", "E34", "E36"]), batches, tyGate, fn, 0);
    assert.equal(res.E23?.ok, false);
    assert.equal(res.E34?.ok, false);
    assert.equal(res.E31?.ok, false);
    assert.match(res.E31!.summary, /检查器抛异常 1 个单元：S1/, `E31 不得误标为 D33 失败：${res.E31!.summary}`);
    assert.equal(tyGate.finish().unitsTotal, 2, "N4：重试后仍崩溃时 E36 单元数不得重复计数");
  });

  check("N4（D33 探阶段独有抛错）：关闭探针重试通过时 E31 报 D33 失败，E23/E34 通过且 E36 单元数与写入数均不重复计", () => {
    const batches: SharedCorpusBatch[] = [
      { units: [makeUnit("S1", "spec_corpus"), makeUnit("S2", "spec_corpus")], isSpecCorpus: true },
    ];
    const tyGate = createTyGateAccumulator();
    const fakeExpr = { kind: "IdentExpr", name: "x", span: { file: "p.jn", startLine: 1, startCol: 1, endLine: 1, endCol: 2 } } as unknown as Expr;
    const fakeTy = { kind: "TypeName", path: ["i64"], segArgs: [[]], span: fakeExpr.span } as unknown as TypeExpr;
    const fn: CheckerVerdictFn = (u) => {
      if (u.id === "S1" && probeInvariantCheck.on) {
        tyWriteAudit.cb?.(fakeExpr, undefined, fakeTy);
        throw new Error("probe invariant violated");
      }
      if (u.id === "S1") {
        tyWriteAudit.cb?.(fakeExpr, undefined, fakeTy);
      }
      return okResult();
    };
    const res = runSharedCorpusPass(new Set(["E23", "E31", "E34", "E36"]), batches, tyGate, fn, 0);
    assert.equal(res.E31?.ok, false);
    assert.match(res.E31!.summary, /^D33 失败：S1: probe invariant violated/);
    assert.equal(res.E23?.ok, true, `D33 独有失败时 E23 应通过：${JSON.stringify(res.E23)}`);
    assert.equal(res.E34?.ok, true, `D33 独有失败时 E34 应通过：${JSON.stringify(res.E34)}`);
    const gate = tyGate.finish();
    assert.equal(gate.unitsTotal, 2, `N4：unitsTotal 应为 2，实得 ${gate.unitsTotal}`);
    assert.equal(gate.writesTotal, 1, `N4：writesTotal 应为 1（撤回首次抛错写入），实得 ${gate.writesTotal}`);
    assert.equal(probeInvariantCheck.on, false, "probeInvariantCheck.on 须复位为 false");
    assert.equal(tyWriteAudit.cb, null, "tyWriteAudit.cb 须复位为 null");
  });

  return { passed };
}

// 仅当直接运行本单测脚本时输出汇总（避免被 regress_efficiency_test.ts 导入时重复跑）
if (process.argv[1]?.endsWith("corpus_bundle_test.ts")) {
  console.log("[corpus_bundle_test] R1 异常传播与 N4 重试去重单测");
  const { passed } = runCorpusBundleUnitTests();
  console.log(`\n全部通过：${passed} / ${passed}`);
}
