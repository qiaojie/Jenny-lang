// ============================================================================
// core_stmt —— 基础语句特性（附录 A.5 主体）
// val / var / return / raise / break / continue / mask / uncheck / drop
// ============================================================================

import { mergeSpans } from "../../frontend/span.ts";
import type { Parser } from "../../frontend/rd_parser.ts";
import type { Stmt } from "../../frontend/surface_ast.ts";
import type { SyntaxFeature } from "../feature.ts";

function parseIdentList(p: Parser, open: string, close: string): string[] {
  p.expect(open);
  const names = [p.expectIdent("名称").value];
  while (p.at(",")) {
    p.next();
    names.push(p.expectIdent("名称").value);
  }
  p.expect(close);
  return names;
}

function atStmtEnd(p: Parser): boolean {
  return p.peek().kind === "semi" || p.at("}") || p.atEof();
}

/** 跳转标签必须匹配某个正在解析的外层循环（含本层，循环体入栈于 control_flow） */
function checkJumpLabel(p: Parser, label: string | null, span: ReturnType<Parser["peek"]>["span"]): void {
  if (label !== null && !p.loopLabels.includes(label)) {
    p.error(`跳转标签 \`:${label}\` 未匹配任何外层循环`, span);
  }
}

export const feature: SyntaxFeature = {
  name: "core_stmt",
  tier: "mvp",
  covers: [
    "Block", "Stmt", "ValStmt", "VarStmt", "AssignStmt", "AssignOp", "LValue", "PlaceCall", "Label",
    "ReturnStmt", "RaiseStmt", "BreakStmt", "ContinueStmt", "MaskStmt", "UncheckStmt", "RcheckStmt", "DropStmt", "AnnotatedStmt", "ExprStmt",
  ],
  stmtParser: {
    // AnnotatedStmt = Attribute ( ValStmt | VarStmt | AssignStmt | ReturnStmt | DropStmt | ExprStmt )（P-07 §3.4）
    // 语句开头 `@spin` 仍回退表达式语句，由 spin_meta 处理。
    "@": (p): Stmt => {
      if (p.peek(1).value === "spin") return p.parseExprOrAssignStmt();
      const attr = p.parseAttribute();
      p.checkAttributes([attr], "Stmt");
      const inner = p.parseStmt();
      // 白名单（P-07 §3.4.3 / next/00 附录 A）：只允许 6 类简单语句，其余（含 if/match、while/for/guard、mask/uncheck/rcheck、raise/break/continue/yield、嵌套属性）一律失败关闭报 E0112
      const allowedInnerStmt =
        inner.kind === "ValStmt" ||
        inner.kind === "VarStmt" ||
        inner.kind === "AssignStmt" ||
        inner.kind === "ReturnStmt" ||
        inner.kind === "DropStmt" ||
        (inner.kind === "ExprStmt" && inner.expr.kind !== "IfExpr" && inner.expr.kind !== "MatchExpr");
      if (!allowedInnerStmt) {
        const msg = inner.kind === "AnnotatedStmt"
          ? `属性 \`@${attr.name}\` 不能连写两个属性在同一条语句上（P-07 §3.4.3）。`
          : `属性 \`@${attr.name}\` 只能附着在单条简单语句（val/var/赋值/return/drop/非 if/match 表达式语句）上（P-07 §3.4.3）。`;
        p.noteAttrError(msg, attr.span);
      }
      return { kind: "AnnotatedStmt", attr, stmt: inner, span: mergeSpans(attr.span, inner.span) };
    },
    // DropStmt = "drop" PostfixExpr（S4）。`drop` 是上下文关键字：仅在语句开头、后随标识符或
    // self 时生效；`drop(x)`、`drop = 1`、`drop.x` 等回落为普通表达式 / 赋值语句。
    drop: (p): Stmt => {
      const n1 = p.peek(1);
      // P-28 Q5：`drop *p` 不是合法写法（DropStmt 只吃 PostfixExpr，语义只接受局部绑定名与 self）：提前销毁盒子写 `drop p`，提前归还卫兵锁写 `drop g`。
      // 同一行里 `drop` 后紧跟前缀 `*` 时按 DropStmt 给针对性 E0105，不当成乘法 `drop * p`
      if (n1.value === "*" && !n1.newlineBefore) {
        const kw = p.next();
        p.noteParseError("`drop *e` 不是合法写法：drop 只接受局部绑定名或 self", "提前销毁 heap 盒子写 `drop p`，提前归还 guard 的借用锁写 `drop g`；要销毁盒内的值请 `own *p` 拆盒后让它离开作用域", n1.span);
        p.next();
        const operand = p.parseExpr(130);
        return { kind: "DropStmt", target: operand, span: mergeSpans(kw.span, operand.span) };
      }
      if (!(n1.kind === "ident" || n1.value === "self") || n1.newlineBefore) return p.parseExprOrAssignStmt();
      const kw = p.next();
      const target = p.parseExpr(140); // PostfixExpr：只吃后缀链，不吃中缀
      return { kind: "DropStmt", target, span: mergeSpans(kw.span, target.span) };
    },
    val: (p): Stmt => {
      const kw = p.next();
      const pattern = p.parsePattern();
      let typeAnn = null;
      if (p.at(":")) {
        p.next();
        const ok = p.parseTypeExpr();
        // S1-5：绑定注解位允许 `T ! E` 结果类型（如 `val r: i32 ! E1 = f()`）
        typeAnn = p.at("!")
          ? { kind: "TypeResult" as const, ok, error: p.parseErrorSpecAfterBang(), span: mergeSpans(ok.span, p.peek(-1).span) }
          : ok;
      }
      p.expect("=", "`val` 绑定必须初始化（`=`）");
      const value = p.parseExpr(0);
      return { kind: "ValStmt", pattern, typeAnn, value, span: mergeSpans(kw.span, value.span) };
    },
    var: (p): Stmt => {
      const kw = p.next();
      const name = p.expectIdent("变量名");
      let typeAnn = null;
      if (p.at(":")) {
        p.next();
        const ok = p.parseTypeExpr();
        typeAnn = p.at("!")
          ? { kind: "TypeResult" as const, ok, error: p.parseErrorSpecAfterBang(), span: mergeSpans(ok.span, p.peek(-1).span) }
          : ok;
      }
      p.expect("=", "`var` 绑定必须初始化（`=`）");
      const value = p.parseExpr(0);
      return { kind: "VarStmt", name: name.value, typeAnn, value, span: mergeSpans(kw.span, value.span) };
    },
    return: (p): Stmt => {
      const kw = p.next();
      const value = atStmtEnd(p) ? null : p.parseExpr(0);
      return { kind: "ReturnStmt", value, span: mergeSpans(kw.span, value?.span ?? kw.span) };
    },
    raise: (p): Stmt => {
      const kw = p.next();
      const value = p.parseExpr(0);
      return { kind: "RaiseStmt", value, span: mergeSpans(kw.span, value.span) };
    },
    break: (p): Stmt => {
      const kw = p.next();
      const label = p.at(":") ? (p.next(), p.expectIdent("跳转标签").value) : null;
      checkJumpLabel(p, label, kw.span);
      return { kind: "BreakStmt", label, span: mergeSpans(kw.span, p.spanOfLast()) };
    },
    continue: (p): Stmt => {
      const kw = p.next();
      const label = p.at(":") ? (p.next(), p.expectIdent("跳转标签").value) : null;
      checkJumpLabel(p, label, kw.span);
      return { kind: "ContinueStmt", label, span: mergeSpans(kw.span, p.spanOfLast()) };
    },
    mask: (p): Stmt => {
      const kw = p.next();
      const capabilities = parseIdentList(p, "[", "]");
      const body = p.parseBlock();
      return { kind: "MaskStmt", capabilities, body, span: mergeSpans(kw.span, body.span) };
    },
    uncheck: (p): Stmt => {
      const kw = p.next();
      const names = parseIdentList(p, "(", ")");
      const body = p.parseBlock();
      return { kind: "UncheckStmt", names, body, span: mergeSpans(kw.span, body.span) };
    },
    // rcheck：上下文关键字，只在语句开头且其后紧跟 `(` 时是运行期借用围栏（next/05 §5.1）
    rcheck: (p): Stmt => {
      if (p.peek(1).value !== "(") return p.parseExprOrAssignStmt();
      const kw = p.next();
      const names = parseIdentList(p, "(", ")");
      const body = p.parseBlock();
      return { kind: "RcheckStmt", names, body, span: mergeSpans(kw.span, body.span) };
    },
  },
  // 2026-11-12 S2.2-1：`rcheck` 围栏与 `PlaceCall` 位置调用前缀放开门禁；2026-11-23 S2.3-0：AnnotatedStmt 语句级 @safe 维持 E0109 门禁
  gate: [
    {
      nodeKind: "AnnotatedStmt",
      production: "AnnotatedStmt",
      reason: "语句级属性标注（如语句级 `@safe`）deferred（随 S2.3 放开）",
      fixRecipe: "暂改用函数级 `@safe(\"...\")` 或等待 S2.3 放开语句级标注",
    },
  ],
  corpusDir: "tests/parser/corpus",
};
