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
  tier: "mvp", // iter fn / yield 已放开（P-23b v1.2）；仅 mut self / 非接收者 mut/own 与 async / .await 受门禁
  covers: ["IterFnDecl", "IterReturnSpec", "YieldStmt"],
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
      nodeKind: "FnDecl",
      matches: (n) => {
        const fn = n as { isIter: boolean; params: readonly { name: string; mode: string | null }[] };
        if (!fn.isIter) return false;
        return fn.params.some((param) =>
          param.name === "self"
            ? param.mode === "mut"
            : param.mode === "mut" || param.mode === "own",
        );
      },
      production: "IterFnDecl",
      reason: "`iter fn` 的 `mut self` 及非接收者 `mut` / `own` 形参为 vNext deferred（R01 §6.2 / P-23b v1.2）",
      fixRecipe: "借用迭代器使用只读 `self` 与只读形参，消费迭代器使用 `own self` 与只读附加形参",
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
