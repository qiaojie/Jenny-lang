// ============================================================================
// closures —— 闭包与堆分配字面量特性（A.6 ClosureExpr/CaptureList/
// CaptureItem/AllocLiteral）。`*`/`^` 前缀在 nud 单键上必须同时消歧
// `*fn[...]` 闭包与 `*T{...}` 分配（以及 deferred 的 `^fn`/`^T`/`*in(arena)`），
// 故两类构造同居一个特性模块（前缀 nud 唯一注册点）。
// ============================================================================

import { mergeSpans, type SourceSpan } from "../../frontend/span.ts";
import type { Token } from "../../frontend/lexer.ts";
import type { Parser } from "../../frontend/rd_parser.ts";
import type { CaptureItem, Expr } from "../../frontend/surface_ast.ts";
import type { SyntaxFeature } from "../feature.ts";

/** ClosureExpr = 前缀 "fn" ["[" CaptureList "]"] "(" [ParamList] ")" ["->" ReturnSpec] ("=>" Expr | Block) */
function parseClosure(p: Parser, track: "*" | "^" | null, arena: string | null, start: SourceSpan): Expr {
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
  const { params, variadic } = p.parseParamList();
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
    track,
    arena,
    captures,
    params,
    variadic,
    ret,
    body,
    span: mergeSpans(start, body.span),
  };
}

/** `*` nud：`*fn` / `*in(arena) fn` 闭包 与 `*T{...}` / `*in(arena) T{...}` 分配的消歧点 */
function starNud(p: Parser, tok: Token): Expr {
  p.next();
  let arena: string | null = null;
  if (p.at("in") && p.peek(1).value === "(") {
    p.next();
    p.next();
    arena = p.expectIdent("区域名（或 local）").value; // deferred
    p.expect(")");
  }
  if (p.at("fn")) return parseClosure(p, "*", arena, tok.span);
  const type = p.parseTypeName();
  const { fields, close } = p.parseFieldInitList();
  return {
    kind: "AllocLiteralExpr",
    track: "*",
    arena,
    type,
    fields,
    span: mergeSpans(tok.span, close.span),
  };
}

/** `^` nud：`^fn` 闭包（deferred）与 `^T{...}` 托管堆分配（deferred）的消歧点 */
function caretNud(p: Parser, tok: Token): Expr {
  p.next();
  if (p.at("fn")) return parseClosure(p, "^", null, tok.span);
  const type = p.parseTypeName();
  const { fields, close } = p.parseFieldInitList();
  return {
    kind: "AllocLiteralExpr",
    track: "^",
    arena: null,
    type,
    fields,
    span: mergeSpans(tok.span, close.span),
  };
}

export const feature: SyntaxFeature = {
  name: "closures",
  tier: "mvp", // 栈轨道 fn[...] 为 MVP；* / ^ / in(...) 轨道 deferred（门禁归 C1.4）
  covers: ["ClosureExpr", "CaptureList", "CaptureItem", "AllocLiteral"],
  prattHooks: {
    nud: {
      fn: (p, tok) => parseClosure(p, null, null, tok.span),
      "*": starNud,
      "^": caretNud,
    },
  },
  corpusDir: "tests/parser/corpus",
};
