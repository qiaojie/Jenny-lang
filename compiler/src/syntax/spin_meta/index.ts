// ============================================================================
// spin_meta —— @spin 元编程与 .jni 验收测试特性（A.7）
// `@spin` 词法上是 `@` + 上下文关键字 spin（B.2 待裁定 3）。
// DslRule 产生式规范未定义（缺口）：dsl 体保守按原文捕获，不发明语法。
// ============================================================================

import { mergeSpans } from "../../frontend/span.ts";
import type { Parser } from "../../frontend/rd_parser.ts";
import type { Expr, TopDecl } from "../../frontend/surface_ast.ts";
import type { SyntaxFeature } from "../feature.ts";

/** 消费并校验 `@` 后的 `spin` 上下文关键字 */
function expectSpin(p: Parser, at: ReturnType<Parser["peek"]>): void {
  const t = p.expectIdent("`@` 后期望 `spin`（@spin 元编程标记）");
  if (t.value !== "spin") p.error(`\`@\` 后期望 \`spin\`，得到 \`${t.value}\``, t.span);
  void at;
}

/** DslRule 无产生式（规范缺口）：配对花括号内原文捕获。
 *  ASI 注入的 semi 是词法噪声而非 dsl 内容，过滤之（否则 Printer 往返
 *  每轮多出一圈边界分号，rulesRaw 不稳定）。 */
function captureRawBlock(p: Parser): string {
  p.expect("{");
  let depth = 1;
  const raw: string[] = [];
  for (;;) {
    const t = p.next();
    if (t.kind === "eof") p.error("未闭合的 @spin dsl 块", t.span);
    if (t.kind === "semi") continue;
    if (t.value === "{") depth += 1;
    if (t.value === "}") {
      depth -= 1;
      if (depth === 0) break;
    }
    raw.push(t.value);
  }
  return raw.join(" ");
}

/**
 * 顶层 `@`：`@spin` 走元编程声明；其余为属性列表（next/00 §2.4，2026-10-25 1C G4），
 * 解析后经骨架注册表分发其后的声明并挂上属性（特性间不互相 import）。
 */
function parseAtDecl(p: Parser): TopDecl {
  if (p.peek(1).value === "spin") return parseSpinDecl(p);
  const attrs = p.parseAttributeList();
  const decl = p.dispatchDecl(null);
  if (
    decl.kind === "FnDecl" ||
    decl.kind === "StructDecl" ||
    decl.kind === "EnumDecl" ||
    decl.kind === "ErrorDecl" ||
    decl.kind === "TraitDecl" ||
    decl.kind === "TypeAliasDecl" ||
    decl.kind === "ConstDecl" ||
    decl.kind === "StaticDecl"
  ) {
    p.checkAttributes(attrs, decl.kind);
    return { ...decl, attrs: [...attrs, ...(decl.attrs ?? [])], span: mergeSpans(attrs[0].span, decl.span) };
  }
  p.checkAttributes(attrs, null);
  return decl;
}

function parseSpinDecl(p: Parser): TopDecl {
  const at = p.next(); // @
  expectSpin(p, at);
  if (p.at("fn")) {
    p.next();
    const name = p.expectIdent("@spin fn 名");
    p.expect("(");
    const { params } = p.parseParamList();
    p.expect(")");
    p.expect("->");
    const ret = p.parseTypeExpr();
    const body = p.parseBlock();
    return { kind: "SpinFnDecl", name: name.value, params, ret, body, span: mergeSpans(at.span, body.span) };
  }
  if (p.at("dsl")) {
    p.next();
    const name = p.expectIdent("@spin dsl 名");
    const rulesRaw = captureRawBlock(p);
    return { kind: "SpinDslDecl", name: name.value, rulesRaw, span: mergeSpans(at.span, p.spanOfLast()) };
  }
  p.error("`@spin` 后期望 `fn` 或 `dsl`", p.peek().span);
}

function parseSpinExpr(p: Parser, at: ReturnType<Parser["peek"]>): Expr {
  p.next(); // `@`（nud 钩子自行消费触发 token）
  expectSpin(p, at);
  if (p.at("if")) {
    p.next();
    const cond = p.parseCondExpr(); // 抑制 StructInit：then 块 `{` 归属 @spin if
    const then = p.parseBlock();
    let elseBranch = null;
    if (p.at("else")) {
      p.next();
      elseBranch = p.parseBlock();
    }
    return {
      kind: "SpinExpr",
      form: "if",
      cond,
      then,
      elseBranch,
      span: mergeSpans(at.span, (elseBranch ?? then).span),
    };
  }
  if (p.at("expr")) {
    p.next();
    const then = p.parseBlock();
    return { kind: "SpinExpr", form: "expr", cond: null, then, elseBranch: null, span: mergeSpans(at.span, then.span) };
  }
  p.error("`@spin` 表达式后期望 `if` 或 `expr`", p.peek().span);
}

export const feature: SyntaxFeature = {
  name: "spin_meta",
  tier: "mvp",
  covers: ["SpinDecl", "SpinExpr", "BlueprintTest"],
  declParser: {
    "@": (p) => parseAtDecl(p),
    test: (p): TopDecl => {
      const kw = p.next();
      const desc = p.peek();
      if (desc.kind !== "string") p.error(`\`test\` 后期望描述字符串，得到 \`${desc.value}\``, desc.span);
      p.next();
      const body = p.parseBlock();
      return { kind: "BlueprintTestBlock", desc: desc.value, body, span: mergeSpans(kw.span, body.span) };
    },
  },
  prattHooks: {
    nud: {
      "@": (p, tok) => parseSpinExpr(p, tok),
    },
  },
  corpusDir: "tests/parser/corpus",
};
