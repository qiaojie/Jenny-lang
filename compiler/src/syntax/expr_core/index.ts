// ============================================================================
// expr_core —— 表达式主干特性（A.6）：字面量/标识符/分组/元组/数组/
// 构造表达式 ConstructExpr（记录 / 类型构造 / 数组构造，S4 合并原 StructInitExpr）/
// 一元前缀/§1.5 第 3~13 级中缀（is、??、|> 除外，各归其主）/
// 后缀链（调用/下标/字段/.as<T>()/.try_as<T>() 显式转换）。路径统一为 `.` 链，
// 由名字解析分类；`::` 报 E0110 并按 `.` 恢复。
// ============================================================================

import { makeSpan, mergeSpans } from "../../frontend/span.ts";
import type { Parser } from "../../frontend/rd_parser.ts";
import type { Token } from "../../frontend/lexer.ts";
import type { ConstructHead, Expr, TypeExpr, TypeName } from "../../frontend/surface_ast.ts";
import { E0110, E0116, E0223, FIX_E0105_NULLABLE_HEAD, FIX_E0110, FIX_E0116, FIX_E0223 } from "../../frontend/forbid.ts";
import { binaryLed, NUD_IDENT, NUD_INTERP, NUD_LITERAL, type SyntaxFeature } from "../feature.ts";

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

function interpNud(p: Parser, tok: Token): Expr {
  if (tok.kind === "interp_single") {
    p.next();
    return {
      kind: "InterpStringExpr",
      parts: [tok.value],
      slots: [],
      span: tok.span,
    };
  }
  p.next(); // interp_start
  const parts: string[] = [tok.value];
  const slots: Expr[] = [];
  let endSpan = tok.span;
  const savedSuppress = p.suppressStructInit;
  try {
    for (;;) {
      p.suppressStructInit = false; // 插值槽 `{ ... }` 内允许结构体/数组构造表达式
      slots.push(p.parseExpr(0));
      const cur = p.peek();
      if (cur.kind === "interp_mid") {
        p.next();
        parts.push(cur.value);
        continue;
      }
      if (cur.kind === "interp_end") {
        p.next();
        parts.push(cur.value);
        endSpan = cur.span;
        break;
      }
      p.error(`插值字符串期望闭合 \`}\`，得到 \`${cur.value}\``, cur.span);
    }
  } finally {
    p.suppressStructInit = savedSuppress;
  }
  return {
    kind: "InterpStringExpr",
    parts,
    slots,
    span: mergeSpans(tok.span, endSpan),
  };
}

/** ConstructableScalar（附录 A）：类型构造 `i64 { 42 }` 的构造头 */
const CONSTRUCTABLE_SCALARS: ReadonlySet<string> = new Set([
  "i8", "i16", "i32", "i64", "i128", "isize",
  "u8", "u16", "u32", "u64", "u128", "usize",
  "f16", "f32", "f64", "bool", "char",
]);

/** 构造头 `{` InitList `}` */
function finishConstruct(p: Parser, head: ConstructHead): Expr {
  const { init, close } = p.parseInitList(head.kind);
  return { kind: "ConstructExpr", head, init, span: mergeSpans(head.span, close.span) };
}

function headOf(type: TypeName): ConstructHead {
  if (type.path.length === 1 && type.segArgs[0].length === 0 && CONSTRUCTABLE_SCALARS.has(type.path[0])) {
    return { kind: "ScalarHead", name: type.path[0], span: type.span };
  }
  return { kind: "RecordHead", type, span: type.span };
}

/**
 * 标识符原子。非条件位置先试探构造头：完整的点分 TypePath（每段可带泛型实参）
 * 之后紧跟 `{` 才是 ConstructExpr，否则回溯为 IdentExpr，`.` 链交给后缀 led
 * （`a < b` 比较、`v.push(e)` 方法调用均不受影响）。
 */
function pathNud(p: Parser, tok: Token): Expr {
  if (!p.suppressStructInit && tok.kind === "ident") {
    const mark = p.mark();
    try {
      const type = p.parseTypeName();
      if (p.at("{")) return finishConstruct(p, headOf(type));
    } catch {
      // 不是构造头：回溯
    }
    p.reset(mark);
  }
  p.next();
  return { kind: "IdentExpr", name: tok.value, span: tok.span };
}

function unaryNud(op: "!" | "-" | "~" | "*") {
  return (p: Parser, tok: Token): Expr => {
    p.next();
    const operand = p.parseExpr(130); // §1.5 第 2 级 bp=(15-2)*10
    return { kind: "UnaryExpr", op, operand, span: mergeSpans(tok.span, operand.span) };
  };
}

function typeQueryNud(op: "sizeof" | "alignof" | "typeid") {
  return (p: Parser, tok: Token): Expr => {
    const mark = p.mark();
    try {
      p.next();
      p.expect("<");
      const ok = p.parseTypeExpr();
      let targetType: TypeExpr = ok;
      if (p.at("!")) {
        const error = p.parseErrorSpecAfterBang();
        targetType = { kind: "TypeResult", ok, error, span: mergeSpans(ok.span, error.span) };
      }
      p.splitShr();
      p.expect(">");
      p.expect("(");
      const close = p.expect(")");
      return { kind: "TypeQueryExpr", op, targetType, span: mergeSpans(tok.span, close.span) };
    } catch {
      p.reset(mark);
      return pathNud(p, tok);
    }
  };
}

export const feature: SyntaxFeature = {
  name: "expr_core",
  tier: "mvp",
  covers: [
    "Expr", "LogicOrExpr", "LogicAndExpr", "CompareExpr", "RangeExpr", "BitOrExpr",
    "BitAndExpr", "ShiftExpr", "AddExpr", "MulExpr", "UnaryExpr", "PostfixExpr",
    "PostfixOp", "ArgList", "Arg", "PrimaryExpr", "InterpStringExpr", "ConstBlockExpr", "TypeQueryExpr", "Literal", "ArrayLit",
    "ConstructExpr", "ConstructHead", "ConstructableScalar", "ArrayHead", "InitList", "FieldInit", "PosInit",
  ],
  prattHooks: {
    nud: {
      [NUD_LITERAL]: literalNud,
      [NUD_INTERP]: interpNud,
      [NUD_IDENT]: pathNud,
      // some/ok/err 在表达式位置按上下文关键字作构造调用（B.2 待裁定 3）
      some: pathNud,
      ok: pathNud,
      err: pathNud,
      sizeof: typeQueryNud("sizeof"),
      alignof: typeQueryNud("alignof"),
      typeid: typeQueryNud("typeid"),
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
      const: (p, tok) => {
        p.next();
        const body = p.parseBlock();
        return { kind: "ConstBlockExpr", body, span: mergeSpans(tok.span, body.span) };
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
        if (p.at(")")) {
          const close = p.next();
          const sp = mergeSpans(tok.span, close.span);
          p.noteParseError("`()` 不是类型也不是表达式；无值写 `void`", "无值请写 `void` 或省略返回表达式；元组至少需要两项，如 `(a, b)`。", sp);
          return { kind: "ErrorExpr", span: sp };
        }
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
        // 数组构造头试探：`[` Expr `]` TypeExpr `{`（非条件位置），否则为数组字面量
        if (!p.suppressStructInit) {
          const mark = p.mark();
          try {
            p.next();
            const lenTok = p.peek();
            const len = p.parseExpr(0);
            p.expect("]");
            // P-27 NS-6：构造头命名被构造的值，不接受 `?`；`[N]? T { … }` 不是构造头——针对性 E0105，按去掉 `?` 的构造头继续（不再级联 E0311 / E0314）
            const q = p.at("?") ? p.next() : null;
            const elem = p.parseTypeExpr();
            if (p.at("{")) {
              if (q !== null) p.noteParseError("构造头不能是可空类型：`[N]? T { … }` 不是构造头", FIX_E0105_NULLABLE_HEAD, q.span);
              else p.warnBareNullableElem(`[${len.kind === "LiteralExpr" ? len.value : len.kind === "IdentExpr" ? len.name : lenTok.value}]`, elem); // P-27 NS-4：构造头里的元素同报 W0304
              return finishConstruct(p, { kind: "ArrayHead", len, elem, span: mergeSpans(tok.span, elem.span) });
            }
          } catch {
            // 不是数组构造头：回溯
          }
          p.reset(mark);
        }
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
      // P-28：前缀 `*` 是显式顶层解引用（§1.5 第 2 级）；中缀位置的 `*` 仍走 MulExpr 的 led
      "*": unaryNud("*"),
      // own expr（core/02 §2.2）。调用实参上的 own 由 parseCallArgs 吃掉，不进这里。
      own: (p, tok) => {
        p.next();
        if (p.at("own")) p.note(E0223, "`own` 连续叠用。", FIX_E0223, p.peek().span);
        const inner = p.parseExpr(130);
        return { kind: "OwnExpr", inner, span: mergeSpans(tok.span, inner.span) };
      },
    },
    led: {
      ...Object.fromEntries(BINARY_OPS.map((op) => [op, binaryLed(op)])),
      // `f<A, 3>(x)` 显式泛型调用（next/00 §1.5.1 消歧）不在此 led 表内——
      // 它按后缀级优先级挂在 parseExpr 主循环（`left` 为 IdentExpr/FieldExpr 且 `<` 紧跟时试解析），
      // 使 `p.m<T>(x)` 在 `+` 等中缀右操作数内也能采纳；试解析失败由该处 reset 回落 `<` 中缀比较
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
      // `::` 已删除（E0110）：记诊断后按 `.` 恢复，继续报告后续错误
      "::": {
        bp: 140,
        fn: (p, left, tok) => {
          p.note(E0110, "路径分隔符 `::` 已删除。", FIX_E0110, tok.span);
          p.next();
          const t = p.expectIdent("路径段");
          return { kind: "FieldExpr", target: left, name: t.value, span: mergeSpans(left.span, t.span) };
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
          // .as<T>() / .try_as<T>() 显式标量转换（MVP，PostfixOp 备选支，C1.4 回填）
          if (t.value === "as") {
            // `as` 是 §1.2 保留字，不可作字段名：直接 commit，序列不干净即诊断
            p.next();
            p.expect("<", "`.as<` 类型实参起始 `<`");
            const toType = p.parseTypeExpr();
            p.splitShr();
            p.expect(">", "类型实参列表闭合 `>`");
            p.expect("(", "`.as<T>()` 的空实参列表 `()`");
            const close = p.expect(")");
            return { kind: "CastExpr", target: left, toType, checked: false, span: mergeSpans(left.span, close.span) };
          }
          if (t.value === "try_as") {
            // `try_as` 是 ident，`x.try_as < y`（字段访问 + 比较）合法：
            // 回溯尝试，仅当 `< TypeExpr > ( )` 干净解析才采纳 cast，否则回落 FieldExpr
            const mark = p.mark();
            try {
              p.next();
              p.expect("<");
              const toType = p.parseTypeExpr();
              p.splitShr();
              p.expect(">");
              p.expect("(");
              const close = p.expect(")");
              return { kind: "CastExpr", target: left, toType, checked: true, span: mergeSpans(left.span, close.span) };
            } catch {
              p.reset(mark); // 非 cast 形态：回落字段访问，`<` 交给中缀比较
            }
          }
          // P-29 FC-2：`.` 后接整数字面量（t.0、a.0、t.0 = 5）或 N.M 浮点记号（t.0.1、t.1.0）→ E0116 并按 .pN 链恢复
          if (
            (t.kind === "int" && /^[0-9][0-9_]*$/.test(t.value)) ||
            (t.kind === "float" && /^[0-9][0-9_]*(?:\.[0-9][0-9_]*)+$/.test(t.value))
          ) {
            const parts = t.value.split(".").map((s) => s.replace(/_/g, ""));
            const tupleHint = parts.map((n) => `p${n}`).join(".");
            const span = mergeSpans(tok.span, t.span);
            p.note(
              E0116,
              `不允许使用数字成员访问 \`.${t.value}\`：元组分量写 \`.${tupleHint}\`；数组 / 切片下标写 \`[${parts[0]}]\``,
              FIX_E0116,
              span,
            );
            p.next();
            let cur: Expr = left;
            for (const seg of parts) {
              cur = { kind: "FieldExpr", target: cur, name: `p${seg}`, span: mergeSpans(cur.span, t.span) };
            }
            return cur;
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
  gate: [],
  corpusDir: "tests/parser/corpus",
};

// makeSpan 保留给后续 postfix 扩展使用
void makeSpan;
