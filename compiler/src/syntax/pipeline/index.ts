// ============================================================================
// pipeline —— 管道操作符特性（A.6 PipeExpr/PipeRhs/PipeArg，§8）
// `x |> f(a, _)`；EBNF 规定右侧 callee 仅 PrimaryExpr、必须带实参列表。
// ============================================================================

import { mergeSpans } from "../../frontend/span.ts";
import type { PipeArg } from "../../frontend/surface_ast.ts";
import type { SyntaxFeature } from "../feature.ts";

export const feature: SyntaxFeature = {
  name: "pipeline",
  tier: "mvp",
  covers: ["PipeExpr", "PipeRhs", "PipeArg"],
  prattHooks: {
    led: {
      "|>": {
        // bp 由 §1.5 表查得（第 13 级 = 20）
        fn: (p, left, tok) => {
          p.next();
          // PipeRhs = PrimaryExpr "(" [PipeArg {"," PipeArg}] ")"：callee 仅原子
          const callee = p.parseExpr(141); // 高于后缀级(140)，只吃 PrimaryExpr
          p.expect("(", "管道右侧必须是带实参列表的调用 `f(...)`（§8.1）");
          const args: PipeArg[] = [];
          p.skipSemis();
          if (!p.at(")")) {
            for (;;) {
              const start = p.peek().span;
              let name: string | null = null;
              if (p.peek().kind === "ident" && p.peek().value !== "_" && p.peek(1).value === ":") {
                name = p.next().value;
                p.next();
              }
              if (p.at("_")) {
                const under = p.next();
                args.push({ kind: "PipeArg", name, value: null, span: mergeSpans(start, under.span) });
              } else {
                const value = p.parseExpr(0);
                args.push({ kind: "PipeArg", name, value, span: mergeSpans(start, value.span) });
              }
              if (!p.at(",")) break;
              p.next();
              p.skipSemis();
            }
          }
          const close = p.expect(")");
          return {
            kind: "PipeExpr",
            left,
            callee,
            args,
            span: mergeSpans(left.span, close.span),
          };
          void tok;
        },
      },
    },
  },
  corpusDir: "tests/parser/corpus",
};
