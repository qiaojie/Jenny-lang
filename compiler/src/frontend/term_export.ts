// ============================================================================
// term_export —— 单文件 → 规范化类型项导出（命名统一 N1）
// 围栏提取 → lex → parse（容错：带诊断的段照样导出恢复后的 AST，并记诊断数），
// 位点行号换算回原文件。不跑 feature_gate：deferred 构造正是迁移面主体。
// ============================================================================

import { extractSegments } from "./fence_extractor.ts";
import { lex } from "./lexer.ts";
import { parseTokens } from "./rd_parser.ts";
import { collectTermSites, type FileExport } from "./type_terms.ts";

export function exportFileTerms(src: string, file: string): FileExport {
  const { segments } = extractSegments(src, file);
  return {
    file,
    segments: segments.map((seg, index) => {
      const lexed = lex(seg.code, file);
      const parsed = parseTokens(lexed.tokens, file);
      const off = seg.fenceKind === "jn" ? 0 : seg.lineOffset - 1;
      return {
        index,
        fenceKind: seg.fenceKind,
        diagnostics: lexed.diagnostics.length + parsed.diagnostics.length,
        sites: collectTermSites(parsed.file).map((s) => ({ line: s.line + off, term: s.term })),
      };
    }),
  };
}
