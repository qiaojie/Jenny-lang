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
    // async fn（上下文关键字，只在 fn 之前生效；next/02 §1.1，2026-10-25 1C G1）
    async: (p, vis) => {
      p.next(); // async
      return p.parseFnDecl(vis, false, true);
    },
  },
  stmtParser: {
    yield: (p): Stmt => {
      const kw = p.next();
      const value = p.parseExpr(0);
      return { kind: "YieldStmt", value, span: mergeSpans(kw.span, value.span) };
    },
  },
  gate: [
    {
      nodeKind: "YieldStmt",
      production: "YieldStmt",
      reason: "`yield` 仅 `iter fn` 体内合法，`iter fn` 为 vNext deferred（next/00 §7）",
      fixRecipe: "MVP 替代：普通 fn 返回数组（`[]T`）收集结果",
    },
    {
      nodeKind: "FnDecl",
      matches: (n) => (n as { isIter: boolean }).isIter,
      production: "FnHeader",
      reason: "`iter fn` 生成器为 vNext deferred（next/00 §7，S1-PATCH-10）",
      fixRecipe: "MVP 替代：普通 fn 返回数组（`[]T`）收集结果",
    },
    {
      nodeKind: "FnDecl",
      matches: (n) => (n as { isAsync: boolean }).isAsync,
      production: "FnHeader",
      reason: "`async fn` 为 vNext deferred（next/02 §1.1）",
      fixRecipe: "MVP 无纤程：改为同步函数",
    },
    {
      nodeKind: "AwaitExpr",
      production: "PostfixOp",
      reason: "`.await` 后缀 deferred（随 next/02 并发卷回归）",
      fixRecipe: "MVP 无纤程：改为同步调用",
    },
  ],
  corpusDir: "tests/parser/corpus",
};
