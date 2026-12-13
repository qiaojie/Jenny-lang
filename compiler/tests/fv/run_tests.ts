// ============================================================================
// tests/fv/run_tests —— FVM-2 双层测试套件统一入口（纯 Node 单元 + 真实 Z3 健全性）
//
// 用法（在 compiler/ 下运行）：
//   node tests/fv/run_tests.ts [--unit-only | --z3-only]
// ============================================================================

import { runUnitTests } from "./unit_tests.ts";
import { runZ3SoundnessTests } from "./z3_soundness_tests.ts";

const args = new Set(process.argv.slice(2));
const unitOnly = args.has("--unit-only");
const z3Only = args.has("--z3-only");

let totalFailed = 0;

if (!z3Only) {
  const unit = await runUnitTests();
  totalFailed += unit.failed;
}

if (!unitOnly) {
  const z3 = runZ3SoundnessTests();
  totalFailed += z3.failed;
}

process.exit(totalFailed === 0 ? 0 : 1);
