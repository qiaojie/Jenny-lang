// ============================================================================
// expr_core —— 表达式主干特性（A.6）：字面量/标识符/路径/分组/元组/数组/
// 结构体字面量/一元前缀/§1.5 第 3~13 级中缀（is、??、|> 除外，各归其主）/
// 后缀链（调用/下标/字段）。
// ============================================================================

import { makeSpan, mergeSpans } from "../../frontend/span.ts";
import type { Parser } from "../../frontend/rd_parser.ts";
import type { Token } from "../../frontend/lexer.ts";
import type { Expr, TypeExpr } from "../../frontend/surface_ast.ts";
import { binaryLed, NUD_IDENT, NUD_LITERAL, type SyntaxFeature } from "../feature.ts";

/** §1.5 第 3~13 级中缀（is→patterns、??→errors_propagation、|>→pipeline） */
const BINARY_OPS = [
  "*", "/", "%", "+", "-", "<<", ">>", "&", "^", "|",
  "..", "..=", "==", "!=", "<", "<=", ">", ">=", "&&", "||",
];

function literalNud(p: Parser, tok: Token): Expr {
  p.next();
  return {
    kind: "LiteralExpr",
    litKind: tok.kind as "int" | "float" | "string" | "char",
    value: tok.value,
    span: tok.span,
  };
}

/**
 * 标识符/路径原子：Ident {"::" Ident}，可带泛型结构体字面量 `T<U>{...}`
 * （`<` 与小于号歧义 → 回溯尝试，仅当干净解析且紧跟 `{` 才采纳）。
 */
function pathNud(p: Parser, tok: Token): Expr {
  const first = p.next();
  const path = [first.value];
  while (p.at("::") && p.peek(1).kind === "ident") {
    p.next();
    path.push(p.next().value);
  }
  let typeArgs: TypeExpr[] = [];
  if (p.at("<") && !p.suppressStructInit) {
    const mark = p.mark();
    try {
      p.next(); // <
      p.skipSemis();
      const args: TypeExpr[] = [];
      for (;;) {
        args.push(p.parseTypeExpr());
        if (!p.at(",")) break;
        p.next();
        p.skipSemis();
      }
      p.expect(">");
      if (p.at("{")) {
        typeArgs = args;
      } else {
        p.reset(mark); // `a < b` 比较：回溯，交给中缀 `<`
      }
    } catch {
      p.reset(mark);
    }
  }
  if (p.at("{") && !p.suppressStructInit) {
    const { fields, close } = p.parseFieldInitList();
    return {
      kind: "StructInitExpr",
      type: {
        kind: "TypeName",
        path,
        typeArgs,
        projection: null,
        span: mergeSpans(first.span, p.spanOfLast()),
      },
      fields,
      span: mergeSpans(first.span, close.span),
    };
  }
  if (path.length === 1) {
    return { kind: "IdentExpr", name: path[0], span: first.span };
  }
  return { kind: "PathExpr", path, span: mergeSpans(first.span, p.spanOfLast()) };
}

function unaryNud(op: "!" | "-" | "~") {
  return (p: Parser, tok: Token): Expr => {
    p.next();
    const operand = p.parseExpr(130); // §1.5 第 2 级 bp=(15-2)*10
    return { kind: "UnaryExpr", op, operand, span: mergeSpans(tok.span, operand.span) };
  };
}

export const feature: SyntaxFeature = {
  name: "expr_core",
  tier: "mvp",
  covers: [
    "Expr", "LogicOrExpr", "LogicAndExpr", "CompareExpr", "RangeExpr", "BitOrExpr",
    "BitAndExpr", "ShiftExpr", "AddExpr", "MulExpr", "UnaryExpr", "PostfixExpr",
    "PostfixOp", "ArgList", "Arg", "CallExpr", "PrimaryExpr", "Literal", "ArrayLit",
    "StructInitExpr", "FieldInitList", "FieldInit",
  ],
  prattHooks: {
    nud: {
      [NUD_LITERAL]: literalNud,
      [NUD_IDENT]: pathNud,
      // some/ok/err 在表达式位置按上下文关键字作构造调用（B.2 待裁定 3）
      some: pathNud,
      ok: pathNud,
      err: pathNud,
      true: (p, tok) => {
        p.next();
        return { kind: "LiteralExpr", litKind: "bool", value: tok.value, span: tok.span };
      },
      false: (p, tok) => {
        p.next();
        return { kind: "LiteralExpr", litKind: "bool", value: tok.value, span: tok.span };
      },
      null: (p, tok) => {
        p.next();
        return { kind: "NullExpr", span: tok.span };
      },
      self: (p, tok) => {
        p.next();
        return { kind: "SelfExpr", span: tok.span };
      },
      result: (p, tok) => {
        p.next();
        return { kind: "ResultExpr", span: tok.span };
      },
      old: (p, tok) => {
        p.next();
        p.expect("(");
        const inner = p.parseExpr(0);
        const close = p.expect(")");
        return { kind: "OldExpr", inner, span: mergeSpans(tok.span, close.span) };
      },
      "(": (p, tok) => {
        p.next();
        p.skipSemis();
        if (p.at(")")) p.error("空分组 `()` 不是表达式（元组至少一个元素）", p.peek().span);
        const items = [p.parseExpr(0)];
        while (p.at(",")) {
          p.next();
          p.skipSemis();
          items.push(p.parseExpr(0));
        }
        const close = p.expect(")");
        if (items.length === 1) {
          return { kind: "GroupExpr", inner: items[0], span: mergeSpans(tok.span, close.span) };
        }
        return { kind: "TupleExpr", items, span: mergeSpans(tok.span, close.span) };
      },
      "[": (p, tok) => {
        p.next();
        const items: Expr[] = [];
        p.skipSemis();
        if (!p.at("]")) {
          for (;;) {
            items.push(p.parseExpr(0));
            if (!p.at(",")) break;
            p.next();
            p.skipSemis();
          }
        }
        const close = p.expect("]");
        return { kind: "ArrayLitExpr", items, span: mergeSpans(tok.span, close.span) };
      },
      "!": unaryNud("!"),
      "-": unaryNud("-"),
      "~": unaryNud("~"),
    },
    led: {
      ...Object.fromEntries(BINARY_OPS.map((op) => [op, binaryLed(op)])),
      "(": {
        bp: 140, // §1.5 第 1 级（表中为复合 token `()`，此处按 `(` 显式登记）
        fn: (p, left) => {
          const open = p.next();
          const args = p.parseCallArgs();
          const close = p.expect(")");
          void open;
          return { kind: "CallExpr", callee: left, args, span: mergeSpans(left.span, close.span) };
        },
      },
      "[": {
        bp: 140,
        fn: (p, left) => {
          p.next();
          const index = p.parseExpr(0);
          const close = p.expect("]");
          return { kind: "IndexExpr", target: left, index, span: mergeSpans(left.span, close.span) };
        },
      },
      ".": {
        fn: (p, left, tok) => {
          p.next();
          const t = p.peek();
          if (t.value === "await") {
            // .await（deferred，async_syntax 语料归属；解析本身在 PostfixOp 主干）
            p.next();
            return { kind: "AwaitExpr", inner: left, span: mergeSpans(left.span, t.span) };
          }
          if (t.kind !== "ident") {
            p.error(`\`.\` 后期望字段/方法名，得到 \`${t.value}\``, t.span);
          }
          p.next();
          return { kind: "FieldExpr", target: left, name: t.value, span: mergeSpans(left.span, t.span) };
          void tok;
        },
      },
    },
  },
  corpusDir: "tests/parser/corpus",
};

// makeSpan 保留给后续 postfix 扩展使用
void makeSpan;
