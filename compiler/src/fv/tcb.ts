// ============================================================================
// fv/tcb —— 三档跨档组合 TCB 账本聚合与 `--tcb-report` 审计表渲染（FVM-3a）
//
// 仅依赖 fv/types.ts（纯类型导入），零模块级可变状态（E37 / E43 第 9 条合规）。
// ============================================================================

import type { InlineRecord, TcbEntry, TcbSummary } from "./types.ts";

/** 按类别聚合全部 TCB 假设与有界内联展开记录 */
export function buildTcbSummary(
  entries: readonly TcbEntry[],
  inlinedHelpers: readonly InlineRecord[],
): TcbSummary {
  let trustedFnCount = 0;
  let trustedStmtCount = 0;
  let unverifiedEnsuresCount = 0;
  let assumesTerminationCount = 0;

  for (const e of entries) {
    switch (e.kind) {
      case "trusted_fn":
        trustedFnCount += 1;
        break;
      case "trusted_stmt":
        trustedStmtCount += 1;
        break;
      case "unverified_ensures":
        unverifiedEnsuresCount += 1;
        break;
      case "assumes_termination":
        assumesTerminationCount += 1;
        break;
    }
  }

  return {
    total: entries.length,
    trustedFnCount,
    trustedStmtCount,
    unverifiedEnsuresCount,
    assumesTerminationCount,
    entries,
    inlinedHelpers,
  };
}

/** 渲染 `--tcb-report` 审计表（verbose=true 时展开全部明细与有界内联记录；false 时仅输出摘要提示） */
export function formatTcbReportLines(tcb: TcbSummary, showTcbReport: boolean): readonly string[] {
  const lines: string[] = [];

  if (!showTcbReport) {
    if (tcb.total > 0) {
      lines.push(
        `  提示：本次验证包含 ${tcb.total} 项 TCB 假设（trusted_fn=${tcb.trustedFnCount}, trusted_stmt=${tcb.trustedStmtCount}, unverified_ensures=${tcb.unverifiedEnsuresCount}, assumes_termination=${tcb.assumesTerminationCount}），使用 --tcb-report 查看完整审计表。`,
      );
    }
    return lines;
  }

  if (tcb.total === 0) {
    lines.push("\nTCB 可信基审计表（共 0 项，零外部信任假设）");
  } else {
    lines.push(
      `\nTCB 可信基审计表（共 ${tcb.total} 项：trusted_fn=${tcb.trustedFnCount}，trusted_stmt=${tcb.trustedStmtCount}，unverified_ensures=${tcb.unverifiedEnsuresCount}，assumes_termination=${tcb.assumesTerminationCount}）：`,
    );
    for (const t of tcb.entries) {
      const calleePart = t.calleeFnKey !== undefined ? ` -> ${t.calleeFnKey}` : "";
      lines.push(
        `  - [${t.kind}] ${t.fnKey}${calleePart} (${t.span.file}:${t.span.startLine}:${t.span.startCol}) — "${t.reason}"`,
      );
    }
  }

  if (tcb.inlinedHelpers.length > 0) {
    lines.push(`\n有界内联展开记录（共 ${tcb.inlinedHelpers.length} 处）：`);
    for (const r of tcb.inlinedHelpers) {
      lines.push(
        `  - depth=${r.depth} ${r.callerFnKey} -> ${r.calleeFnKey} (${r.callSite.file}:${r.callSite.startLine}:${r.callSite.startCol}) [链: ${r.chain.join(" -> ")}]`,
      );
    }
  }

  return lines;
}
