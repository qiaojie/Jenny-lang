// ============================================================================
// tools/std_test.ts —— 标准库正式版硬门禁与 jrt 旁路观测运行器（C1~C6 + R-Std-7）
//
// 依据：
//   - docs/plan/archive/2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md v3 (§2.1, §3.4-§3.5, §4)
//   - docs/plan/archive/2026-12-08_std_foundation_remediation_plan.md §3.4（Std-Found-3）
//   - docs/rules/std_production_bar.md（R-Std-3 / R-Std-6 / R-Std-7）
//   - tools/README.md（CLI 参数、StdStepReport Schema、蓝图元数据注释与 @N= 规模探针单一真值源）
//
// 退出码纪律：
//   - 0：C1~C4、C6（启用时）、显式声明的 C5 硬预算及 R-Std-7（启用时）全部硬门禁通过
//        （未声明硬预算时，任何 PERF_* 参考标签或规模探针超预算仍绝不阻断退出码）；
//   - 1：任一硬门禁失败、蓝图元数据格式非法、非法/冲突 CLI 参数或非 accepting 阶段传入 --holdout。
// ============================================================================

import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseStdTestCli, STD_TEST_USAGE } from "./std_test/cli.ts";
import { formatTerminalSummary, writeReportAtomic } from "./std_test/report.ts";
import { runStdTestPipeline } from "./std_test/runner.ts";

export function runStdTestCliMain(
  argv: readonly string[],
  cwd: string = process.cwd(),
  env: NodeJS.ProcessEnv = process.env,
): number {
  const parsed = parseStdTestCli(argv, cwd, env);
  if (!parsed.ok) {
    console.error(`std_test 参数错误：${parsed.error}`);
    console.error(STD_TEST_USAGE);
    return 1;
  }
  const report = runStdTestPipeline(parsed.options);
  if (parsed.options.reportOutPath !== null) {
    writeReportAtomic(parsed.options.reportOutPath, report);
  }
  console.log(formatTerminalSummary(report));
  return report.gate_passed ? 0 : 1;
}

const isDirect =
  process.argv[1] !== undefined &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirect) {
  process.exit(runStdTestCliMain(process.argv.slice(2)));
}
