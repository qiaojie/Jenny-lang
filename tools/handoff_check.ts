// ============================================================================
// handoff_check —— 交接单机械自查 CLI（T-20261209-v0-2-friction；规则见 tools/lib/handoff_check.ts）
//
// 用法（仓库根目录）：
//   node tools/handoff_check.ts <交接单.md>... [--json]
// 退出码：0 无发现；1 有发现（逐条打印“文件:行号 [类别] 说明”）；2 参数错误或文件不存在。
// 起草交接单派发前跑一次（docs/rules/agent_collaboration.md §4 起草自查清单第 10 条）；
// 编排器 validate 对批次里每张交接单调用同一规则，结果作为 [WARN] 预警。
// ============================================================================

import { existsSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { checkHandoffFile, type HandoffFinding } from "./lib/handoff_check.ts";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

export function main(argv: readonly string[]): number {
  const asJson = argv.includes("--json");
  const files = argv.filter((a) => a !== "--json");
  if (files.length === 0 || files.some((f) => f.startsWith("--"))) {
    console.error("用法：node tools/handoff_check.ts <交接单.md>... [--json]");
    return 2;
  }
  const report: { file: string; findings: HandoffFinding[] }[] = [];
  for (const f of files) {
    const abs = resolve(f);
    if (!existsSync(abs)) { console.error("文件不存在：" + f); return 2; }
    report.push({ file: relative(ROOT, abs), findings: checkHandoffFile(ROOT, relative(ROOT, abs)) });
  }
  const total = report.reduce((n, r) => n + r.findings.length, 0);
  if (asJson) console.log(JSON.stringify(report, null, 2));
  else {
    for (const r of report) for (const x of r.findings) console.log(r.file + ":" + x.line + " [" + x.kind + "] " + x.message);
    console.log("handoff_check：" + report.length + " 份交接单，发现 " + total + " 条");
  }
  return total === 0 ? 0 : 1;
}

const isEntry = process.argv[1] !== undefined && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (isEntry) process.exit(main(process.argv.slice(2)));
