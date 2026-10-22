// ============================================================================
// errors_propagation —— 错误与可空操作符特性（§3.4；A.5 MaskStmt/UncheckStmt
// 归 core_stmt，A.6 的 ? / ?. / ?? / catch 在此）。
// ============================================================================

import { mergeSpans } from "../../frontend/span.ts";
import type { Block, Expr } from "../../frontend/surface_ast.ts";
import type { SyntaxFeature } from "../feature.ts";

export const feature: SyntaxFeature = {
  name: "errors_propagation",
  tier: "mvp",
  covers: ["CatchExpr", "NullCoalesceExpr", "CoalesceRhs"],
  prattHooks: {
    led: {
      // 错误/可空传播后缀 `expr?`（bp 由 §1.5 表查得，第 1 级 = 140）
      "?": {
        fn: (p, left) => {
          const q = p.next();
          return { kind: "PropagateExpr", inner: left, span: mergeSpans(left.span, q.span) };
        },
      },
      // 可空链式访问 `p?.field`（§1.5 第 1 级）
      "?.": {
        fn: (p, left, tok) => {
          p.next();
          const name = p.expectIdent("可空链字段名");
          return { kind: "OptChainExpr", target: left, name: name.value, span: mergeSpans(left.span, name.span) };
          void tok;
        },
      },
      // 空值合并 `opt ?? fallback`（§1.5 第 12 级 = 30，左结合）；
      // 右操作数可为 return/break/continue 提前中断（S2-PATCH-7）
      "??": {
        fn: (p, left, tok, bp) => {
          p.next();
          if (p.atAny(["return", "break", "continue"])) {
            const kw = p.next();
            if (kw.value === "return") {
              const atEnd = p.peek().kind === "semi" || p.at("}") || p.atEof();
              const value = atEnd ? null : p.parseExpr(0);
              const diverge: Expr = {
                kind: "DivergeExpr",
                form: "return",
                value,
                label: null,
                span: mergeSpans(kw.span, value?.span ?? kw.span),
              };
              return { kind: "BinaryExpr", op: "??", left, right: diverge, span: mergeSpans(left.span, diverge.span) };
            }
            const label = p.at(":") ? (p.next(), p.expectIdent("跳转标签").value) : null;
            if (label !== null && !p.loopLabels.includes(label)) {
              p.error(`跳转标签 \`:${label}\` 未匹配任何外层循环`, kw.span);
            }
            const diverge: Expr = {
              kind: "DivergeExpr",
              form: kw.value as "break" | "continue",
              value: null,
              label,
              span: mergeSpans(kw.span, p.spanOfLast()),
            };
            return { kind: "BinaryExpr", op: "??", left, right: diverge, span: mergeSpans(left.span, diverge.span) };
          }
          const right = p.parseExpr(bp + 1);
          return { kind: "BinaryExpr", op: tok.value, left, right, span: mergeSpans(left.span, right.span) };
        },
      },
      // `expr catch [err] (Block | Expr)`：低优先级后缀，作用于左侧完整表达式
      catch: {
        bp: 5, // 表外 token：低于 |>（20），高于语句终结
        fn: (p, left, tok) => {
          p.next();
          let binder: string | null = null;
          if (p.peek().kind === "ident" && p.peek(1).value === "{") {
            binder = p.next().value;
          }
          let body: Expr | Block;
          if (p.at("{")) {
            body = p.parseBlock();
          } else {
            body = p.parseExpr(6); // 简写 `catch 8080`：右操作数紧于 catch 自身
          }
          return { kind: "CatchExpr", inner: left, binder, body, span: mergeSpans(left.span, body.span) };
          void tok;
        },
      },
    },
  },
  corpusDir: "tests/parser/corpus",
};
