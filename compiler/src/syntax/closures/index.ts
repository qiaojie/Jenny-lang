// ============================================================================
// closures —— 闭包与堆分配字面量特性（A.6 ClosureExpr/CaptureList/
// CaptureItem/AllocLiteral）。`heap`/`gc` 前缀在 nud 单键上必须同时消歧
// `heap fn[...]` 闭包、`heap T{...}` 分配与同名普通标识符（命名统一提案 P1：
// 类型上下文关键字，值命名空间不保留），故两类构造同居一个特性模块。
// ============================================================================

import { mergeSpans, type SourceSpan } from "../../frontend/span.ts";
import type { Token } from "../../frontend/lexer.ts";
import type { Parser } from "../../frontend/rd_parser.ts";
import type { CaptureItem, Expr } from "../../frontend/surface_ast.ts";
import type { SyntaxFeature } from "../feature.ts";

/** ClosureExpr = 前缀 "fn" ["[" CaptureList "]"] "(" [ParamList] ")" ["->" ReturnSpec] ("=>" Expr | Block) */
function parseClosure(p: Parser, track: "heap" | "gc" | null, start: SourceSpan): Expr {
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
    captures,
    params,
    variadic,
    ret,
    body,
    span: mergeSpans(start, body.span),
  };
}

/**
 * `heap` / `gc` nud：其后紧跟 `fn` → 轨道闭包；紧跟类型名（大写首字母标识符或
 * `ident ::` 路径）→ 分配字面量；否则是普通标识符（如 `val heap = PriorityQueue.new()`
 * 后的 `heap.push(x)`）。ASI 已在换行处注入 `;`，跨行不会误连。
 */
function ctorNud(p: Parser, tok: Token): Expr {
  const track = tok.value as "heap" | "gc";
  const n1 = p.peek(1);
  if (n1.value === "fn") {
    p.next();
    return parseClosure(p, track, tok.span);
  }
  const typeStart = n1.kind === "ident" && (/^[A-Z]/.test(n1.value) || p.peek(2).value === "::");
  if (!typeStart) return p.parseIdentNud(tok);
  p.next();
  const type = p.parseTypeName();
  const { fields, close } = p.parseFieldInitList();
  return {
    kind: "AllocLiteralExpr",
    track,
    type,
    fields,
    span: mergeSpans(tok.span, close.span),
  };
}

export const feature: SyntaxFeature = {
  name: "closures",
  tier: "mvp", // 栈轨道 fn[...] 与 heap T{...} 为 MVP；heap fn / gc 轨道与 gc 分配 deferred
  covers: ["ClosureExpr", "CaptureList", "CaptureItem", "AllocLiteral"],
  prattHooks: {
    nud: {
      fn: (p, tok) => parseClosure(p, null, tok.span),
      heap: ctorNud,
      gc: ctorNud,
    },
  },
  gate: [
    {
      nodeKind: "AllocLiteralExpr",
      matches: (n) => (n as { track: string }).track === "gc",
      production: "AllocLiteral",
      reason: "`gc T{...}` 托管堆分配 deferred（随 next/03 GC 卷回归）",
      fixRecipe: "MVP 替代：`heap T{...}` 原生独占堆分配",
    },
    {
      nodeKind: "ClosureExpr",
      matches: (n) => (n as { track: string | null }).track !== null,
      production: "ClosureExpr",
      reason: "`heap fn` / `gc fn` 闭包轨道 deferred（§6.3 三轨 ABI 未推演）",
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
