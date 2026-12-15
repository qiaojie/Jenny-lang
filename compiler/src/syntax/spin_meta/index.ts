// ============================================================================
// spin_meta —— @spin 元编程与 .jni 验收测试特性（A.7）
// `@spin` 词法上是 `@` + 上下文关键字 spin（B.2 待裁定 3）。
// ============================================================================

import { mergeSpans } from "../../frontend/span.ts";
import type { Parser } from "../../frontend/rd_parser.ts";
import type { Attribute, Block, Expr, SpinExpr, SpinIfDecl, TopDecl, Visibility } from "../../frontend/surface_ast.ts";
import type { SyntaxFeature } from "../feature.ts";

/** 消费并校验 `@` 后的 `spin` 上下文关键字 */
function expectSpin(p: Parser, at: ReturnType<Parser["peek"]>): void {
  const t = p.expectIdent("`@` 后期望 `spin`（@spin 元编程标记）");
  if (t.value !== "spin") p.error(`\`@\` 后期望 \`spin\`，得到 \`${t.value}\``, t.span);
  void at;
}

/**
 * 顶层 `@`：`@spin` 走元编程声明；其余为属性列表（R01 §2.4），
 * 解析后经骨架注册表分发其后的声明并挂上属性（特性间不互相 import）。
 * 保留 `vis`：修复 `pub @spin fn` 丢弃可见性的问题（设计卡 p14a）。
 */
function parseAtDecl(p: Parser, vis: Visibility | null): TopDecl {
  if (p.peek(1).value === "spin") return parseSpinDecl(p, vis, []);
  const attrs = p.parseAttributeList();
  const decl = p.dispatchDecl(vis);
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

function parseTopSpinIf(p: Parser, at: ReturnType<Parser["peek"]>, vis: Visibility | null): SpinIfDecl {
  if (vis !== null) {
    p.noteParseError(
      `顶层 \`@spin if\` 不能带可见性修饰符 \`${vis}\`（R19 §2.2）`,
      `去掉 \`@spin if\` 前的 \`${vis}\`，将可见性写在分支内部的各个声明上。`,
      at.span,
    );
  }
  p.expect("if");
  const cond = p.parseCondExpr();
  const thenBlock = p.parseTopDeclBlock();
  let elseBranch: readonly TopDecl[] | SpinIfDecl | null = null;
  let endSpan = thenBlock.span;
  if (p.at("else")) {
    p.next();
    if (p.at("@") && p.peek(1).value === "spin" && p.peek(2).value === "if") {
      const nextAt = p.next();
      expectSpin(p, nextAt);
      const chained = parseTopSpinIf(p, nextAt, null);
      elseBranch = chained;
      endSpan = chained.span;
    } else if (p.at("if")) {
      const badIf = p.peek();
      p.noteParseError(
        "`@spin if` 的 `else` 分支链必须写成 `else @spin if`，不能省略 `@spin`（R19 §2.3）",
        "将 `else if` 改为 `else @spin if`。",
        badIf.span,
      );
      const chained = parseTopSpinIf(p, badIf, null);
      elseBranch = chained;
      endSpan = chained.span;
    } else {
      const elseBlock = p.parseTopDeclBlock();
      elseBranch = elseBlock.items;
      endSpan = elseBlock.span;
    }
  }
  return {
    kind: "SpinIfDecl",
    cond,
    thenItems: thenBlock.items,
    elseBranch,
    span: mergeSpans(at.span, endSpan),
  };
}

function parseSpinDecl(p: Parser, vis: Visibility | null, attrs: readonly Attribute[]): TopDecl {
  const at = p.next(); // @
  expectSpin(p, at);
  if (p.at("if")) {
    return parseTopSpinIf(p, at, vis);
  }
  if (p.at("fn")) {
    return p.parseFnDecl(vis, false, false, attrs, false, true, at.span);
  }
  if (p.at("dsl")) {
    const dslTok = p.next();
    p.noteParseError(
      "`@spin dsl` 已取消，不再受支持（P-30 / R19）",
      "移除 `@spin dsl` 声明。",
      mergeSpans(at.span, dslTok.span),
    );
    if (p.at("{")) p.parseBlock();
    return { kind: "SpinIfDecl", cond: { kind: "LiteralExpr", litKind: "bool", value: "false", span: at.span }, thenItems: [], elseBranch: null, span: mergeSpans(at.span, p.spanOfLast()) };
  }
  p.error("`@spin` 顶层声明后期望 `if` 或 `fn`", p.peek().span);
}

function parseSpinIfExpr(p: Parser, at: ReturnType<Parser["peek"]>): SpinExpr {
  p.expect("if");
  const cond = p.parseCondExpr(); // 抑制 StructInit：then 块 `{` 归属 @spin if
  const then = p.parseBlock();
  let elseBranch: Block | SpinExpr | null = null;
  if (p.at("else")) {
    p.next();
    if (p.at("@") && p.peek(1).value === "spin" && p.peek(2).value === "if") {
      const nextAt = p.next();
      expectSpin(p, nextAt);
      elseBranch = parseSpinIfExpr(p, nextAt);
    } else if (p.at("if")) {
      const badIf = p.peek();
      p.noteParseError(
        "`@spin if` 的 `else` 分支链必须写成 `else @spin if`，不能省略 `@spin`（R19 §2.3）",
        "将 `else if` 改为 `else @spin if`。",
        badIf.span,
      );
      elseBranch = parseSpinIfExpr(p, badIf);
    } else {
      elseBranch = p.parseBlock();
    }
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

function parseSpinExpr(p: Parser, at: ReturnType<Parser["peek"]>): Expr {
  p.next(); // `@`（nud 钩子自行消费触发 token）
  expectSpin(p, at);
  if (p.at("if")) {
    return parseSpinIfExpr(p, at);
  }
  if (p.at("for")) {
    p.next();
    let varName: string;
    const varTok = p.peek();
    if (varTok.kind === "meta_ident") {
      p.next();
      varName = varTok.value.slice(1);
    } else if (varTok.kind === "ident") {
      p.next();
      varName = varTok.value;
      p.noteParseError(
        `\`@spin for\` 的迭代变量必须以 \`$\` 前缀标识（例如 \`@spin for $${varName} in 0..3\`），得到 \`${varName}\`（R19 §5.3）`,
        `在循环变量 \`${varName}\` 前添加 \`$\` 前缀（\`$${varName}\`）。`,
        varTok.span,
      );
    } else {
      p.error("`@spin for` 后期望带 `$` 前缀的编译期元变量名（如 `$k`）", varTok.span);
    }
    if (p.at(",")) {
      const comma = p.next();
      const extra = p.peek();
      if (extra.kind === "meta_ident" || extra.kind === "ident") p.next();
      p.noteParseError(
        "`@spin for` 仅支持单绑定 `$k`，不支持双绑定或模式解构（R19 §5.3）",
        "将 `@spin for` 改为单绑定形式 `@spin for $k in lo..hi { ... }`。",
        mergeSpans(comma.span, extra.span),
      );
    }
    p.expect("in");
    const forIter = p.parseCondExpr();
    const then = p.parseBlock();
    return {
      kind: "SpinExpr",
      form: "for",
      cond: null,
      forVar: varName,
      forIter,
      then,
      elseBranch: null,
      span: mergeSpans(at.span, then.span),
    };
  }
  if (p.at("error")) {
    const kw = p.next();
    let end = kw.span;
    if (p.at("(")) {
      p.next();
      if (!p.at(")") && !p.atEof()) p.next();
      if (p.at(")")) end = p.next().span;
    }
    const sp = mergeSpans(at.span, end);
    p.noteParseError(
      "`@spin error(\"...\")` 只能作为语句使用，不能出现在表达式求值位置（R19 §5.4）",
      "将 `@spin error(\"...\")` 写成独立语句（例如置于 `@spin if` 语句分支内）。",
      sp,
    );
    return { kind: "ErrorExpr", span: sp };
  }
  if (p.at("expr")) {
    const kw = p.next();
    const body = p.at("{") ? p.parseBlock() : null;
    const sp = mergeSpans(at.span, body?.span ?? kw.span);
    p.noteParseError(
      "`@spin expr { ... }` 语法已退役（R19 §1 / D241）",
      "请改用 `const { ... }`（或当前版本中提取为模块级 `const` 声明）。",
      sp,
    );
    return { kind: "ErrorExpr", span: sp };
  }
  if (p.at("dsl")) {
    const kw = p.next();
    const body = p.at("{") ? p.parseBlock() : null;
    const sp = mergeSpans(at.span, body?.span ?? kw.span);
    p.noteParseError(
      "`@spin dsl` 已取消，不再受支持（P-30 / R19）",
      "移除 `@spin dsl`。",
      sp,
    );
    return { kind: "ErrorExpr", span: sp };
  }
  p.error("`@spin` 表达式后期望 `if` 或 `for`", p.peek().span);
}

export const feature: SyntaxFeature = {
  name: "spin_meta",
  tier: "mvp",
  covers: ["SpinDecl", "SpinFnDecl", "TopSpinIf", "TopDeclBlock", "SpinExpr", "SpinIfExpr", "SpinErrorStmt", "BlueprintTest"],
  declParser: {
    "@": (p, vis) => parseAtDecl(p, vis),
    test: (p): TopDecl => {
      const kw = p.next();
      const desc = p.peek();
      if (desc.kind !== "string") p.error(`\`test\` 后期望描述字符串，得到 \`${desc.value}\``, desc.span);
      else if (desc.rawString === true) p.noteParseError("`test` 块描述须使用普通双引号字符串字面量 `\"...\"`（R14 附录 A `BlueprintTest`）", "将反引号字符串改写为双引号字符串字面量。", desc.span);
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
  gate: [],
  corpusDir: "tests/parser/corpus",
};
