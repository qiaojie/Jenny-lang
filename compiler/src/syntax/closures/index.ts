// ============================================================================
// closures —— 栈闭包特性（A.6 ClosureExpr/CaptureList/CaptureItem）。
// 堆闭包写 `new heap fn[...]`，由 new_expr 特性的 NewExpr 包裹（表面统一 S4
// 删除 `heap` / `gc` 构造前缀与分配字面量 AllocLiteral）。
// ============================================================================

import { mergeSpans, type SourceSpan } from "../../frontend/span.ts";
import type { Token } from "../../frontend/lexer.ts";
import type { Parser } from "../../frontend/rd_parser.ts";
import type { CaptureItem, Expr } from "../../frontend/surface_ast.ts";
import type { SyntaxFeature } from "../feature.ts";

/** ClosureExpr = 前缀 "fn" ["[" CaptureList "]"] "(" [ParamList] ")" ["->" ReturnSpec] ("=>" Expr | Block) */
function parseClosure(p: Parser, start: SourceSpan): Expr {
  p.expect("fn");
  const captures: CaptureItem[] = [];
  if (p.at("[")) {
    p.next();
    p.skipSemis();
    if (!p.at("]")) {
      for (;;) {
        const itemStart = p.peek().span;
        let mode: CaptureItem["mode"] = null;
        if (p.atAny(["mut", "own"])) {
          mode = p.next().value as "mut" | "own";
        } else if (p.peek().kind === "ident" && p.peek().value === "copy") {
          p.next();
          mode = "copy"; // 上下文关键字（B.2 待裁定 3）
        }
        const name = p.expectIdent("捕获变量名");
        let init = null;
        let end = name.span;
        if (p.at("=")) {
          p.next();
          init = p.parseExpr(0);
          end = init.span;
        }
        captures.push({ kind: "CaptureItem", mode, name: name.value, init, span: mergeSpans(itemStart, end) });
        if (!p.at(",")) break;
        p.next();
        p.skipSemis();
      }
    }
    p.expect("]");
  }
  p.expect("(");
  const { params, variadic } = p.parseParamList({ untyped: true }); // ClosureParam 可省略类型（1C G7，语义层判定）
  p.expect(")");
  let ret = null;
  if (p.at("->")) {
    p.next();
    ret = p.parseReturnSpec();
  }
  let body: Expr | import("../../frontend/surface_ast.ts").Block;
  if (p.at("=>")) {
    p.next();
    body = p.parseExpr(0);
  } else {
    body = p.parseBlock();
  }
  return {
    kind: "ClosureExpr",
    captures,
    params,
    variadic,
    ret,
    body,
    span: mergeSpans(start, body.span),
  };
}

export const feature: SyntaxFeature = {
  name: "closures",
  tier: "mvp",
  covers: ["ClosureExpr", "CaptureList", "CaptureItem", "ClosureParamList", "ClosureParam"],
  prattHooks: {
    nud: {
      fn: (p, tok) => parseClosure(p, tok.span),
    },
  },
  gate: [
    {
      nodeKind: "CaptureItem",
      matches: (n) => {
        const mode = (n as { mode: string | null }).mode;
        return mode === "own"; // copy 捕获属 MVP（core/02 §4.6；2026-10-25 所有权细则提案 D3）
      },
      production: "CaptureItem",
      reason: "`own` 捕获 deferred（随 `heap fn`，next/00 §6.1、附录 B.3）",
      fixRecipe: "MVP 替代：默认借用捕获（`fn[x]`）、`mut` 捕获或 `copy` 捕获",
    },
  ],
  corpusDir: "tests/parser/corpus",
};
