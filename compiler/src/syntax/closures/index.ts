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
  gate: [
    {
      nodeKind: "AllocLiteralExpr",
      matches: (n) => (n as { track: string }).track === "^",
      production: "AllocLiteral",
      reason: "`^T{...}` 托管堆分配 deferred（随 next/03 GC 卷回归）",
      fixRecipe: "MVP 替代：`*T{...}` 原生独占堆分配",
    },
    {
      nodeKind: "AllocLiteralExpr",
      matches: (n) => (n as { arena: string | null }).arena !== null,
      production: "AllocLiteral",
      reason: "`*in(arena)` 区域分配 deferred",
      fixRecipe: "MVP 替代：`*T{...}` 原生独占堆分配",
    },
    {
      nodeKind: "ClosureExpr",
      matches: (n) => {
        const c = n as { track: string | null; arena: string | null };
        return c.track !== null || c.arena !== null;
      },
      production: "ClosureExpr",
      reason: "`*fn` / `^fn` / `*in(arena) fn` 闭包轨道 deferred（§6.3 三轨 ABI 未推演）",
      fixRecipe: "MVP 替代：栈闭包 `fn[...](...) => ...`",
    },
    {
      nodeKind: "CaptureItem",
      matches: (n) => {
        const mode = (n as { mode: string | null }).mode;
        return mode === "own" || mode === "copy";
      },
      production: "CaptureItem",
      reason: "`own` / `copy` 捕获 deferred（§6.1 脚注，附录 B.3）",
      fixRecipe: "MVP 替代：默认借用捕获（`fn[x]`）或 `mut` 捕获",
    },
  ],
  corpusDir: "tests/parser/corpus",
};
