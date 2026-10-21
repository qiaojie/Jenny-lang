// ============================================================================
// async_syntax —— 异步/生成器语法特性（deferred）
// `iter fn` 声明前缀、`yield` 语句；`.await` 后缀解析在 expr_core 的 `.` 钩子
// 内（PostfixOp 主干），语料归属本特性。
// ============================================================================

import { mergeSpans } from "../../frontend/span.ts";
import type { Stmt } from "../../frontend/surface_ast.ts";
import type { SyntaxFeature } from "../feature.ts";

export const feature: SyntaxFeature = {
  name: "async_syntax",
  tier: "vnext", // iter fn / yield / .await 全部 deferred（§7、next/02）
  covers: ["YieldStmt"],
  declParser: {
    iter: (p, vis) => {
      p.next(); // iter
      return p.parseFnDecl(vis, true);
    },
  },
  stmtParser: {
    yield: (p): Stmt => {
      const kw = p.next();
      const value = p.parseExpr(0);
      return { kind: "YieldStmt", value, span: mergeSpans(kw.span, value.span) };
    },
  },
  corpusDir: "tests/parser/corpus",
};
