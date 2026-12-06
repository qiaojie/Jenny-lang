// ============================================================================
// tools/std_test.ts —— 标准库针对性轻量级测试与 jrt 旁路观测运行器（轨 B 切片 B）
//
// 依据：
//   - docs/plan/2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md v3 (§2.1, §3.4-§3.5, §4)
//   - docs/plan/2026-11-28_orchestrator_std_extension_plan.md (§2.4 std_test_cmd & FC-3)
//   - tools/README.md（CLI 参数、StdStepReport Schema 与 @N= 规模探针命名单一真值源）
//
// 退出码纪律（Q2 / P2）：
//   - 0：C1~C4 全部功能/安全硬门禁通过（任何 PERF_* 标签或规模探针超预算绝不阻断退出码）；
//   - 1：C1~C4 任一硬门禁失败、非法 CLI 参数或非 accepting 阶段传入 --holdout。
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
