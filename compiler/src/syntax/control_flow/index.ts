// ============================================================================
// control_flow —— 控制流特性（A.5 的 guard/for/while/Label + A.6 的 if/match）
// if / match 是一等值表达式（§3.1），以 nud 钩子注册；guard/for/while 与
// 标签前缀 `:outer` 以 stmt 钩子注册。
// ============================================================================

import { mergeSpans } from "../../frontend/span.ts";
import type { Parser } from "../../frontend/rd_parser.ts";
import type { Block, Expr, IfExpr, MatchArm, Stmt, TypeExpr } from "../../frontend/surface_ast.ts";
import type { SyntaxFeature } from "../feature.ts";

function parseIfExpr(p: Parser): IfExpr {
  const kw = p.expect("if");
  const cond = p.consumeIfLet() ?? p.parseCondExpr();
  const then = p.parseBlock();
  let elseBranch: Block | IfExpr | null = null;
  let end = then.span;
  if (p.at("else")) {
    p.next();
    elseBranch = p.at("if") ? parseIfExpr(p) : p.parseBlock();
    end = elseBranch.span;
  }
  return { kind: "IfExpr", cond, then, elseBranch, span: mergeSpans(kw.span, end) };
}

function parseMatchExpr(p: Parser): Expr {
  const kw = p.expect("match");
  const scrutinee = p.parseCondExpr();
  p.skipSemis();
  p.expect("{");
  const arms: MatchArm[] = [];
  for (;;) {
    p.skipSemis();
    if (p.at("}")) break;
    const pattern = p.parsePattern();
    let guard = null;
    if (p.at("if")) {
      p.next();
      guard = p.parseExpr(0);
    }
    p.expect("->", "match 臂分隔符 `->`（§6 裁定，与闭包单行体 `=>` 区分）");
    const body = p.at("{") ? p.parseBlock() : p.parseExpr(0);
    arms.push({
      kind: "MatchArm",
      pattern,
      guard,
      body,
      span: mergeSpans(pattern.span, body.span),
    });
  }
  const close = p.expect("}");
  return { kind: "MatchExpr", scrutinee, arms, span: mergeSpans(kw.span, close.span) };
}

function parseFor(p: Parser, label: string | null, start: ReturnType<Parser["peek"]>["span"]): Stmt {
  p.expect("for");
  // ForStmt = [Label] "for" (ForBinding ["," ForBinding] | ["own"] TuplePattern) "in" ["own"] Expr Block（P-29）
  let itemMode: "own" | null = null;
  let item: string | null = null;
  let itemPattern: import("../../frontend/surface_ast.ts").PatternTuple | null = null;
  let itemType: TypeExpr | null = null;
  let second: { mode: "own" | null; name: string; type: TypeExpr | null } | null = null;

  if (p.at("(") || (p.at("own") && p.peek(1).value === "(")) {
    itemMode = p.at("own") ? (p.next(), "own" as const) : null;
    const pat = p.parsePattern();
    if (pat.kind === "PatternTuple") {
      itemPattern = pat;
    } else {
      // 单元素分组 `(a)` 或空 `()`（已报 E0105）：如果是单元素分组则按普通报错提示改写 `for a in ...`
      if (pat.kind === "PatternBinding") {
        p.noteParseError("`for` 的元组模式至少包含两项；单个迭代变量不要加圆括号", "去掉圆括号，改写为 `for x in ...`。", pat.span);
        item = pat.name;
      } else {
        itemPattern = { kind: "PatternTuple", items: [pat, { kind: "PatternWildcard", span: pat.span }], span: pat.span };
      }
    }
    if (p.at(":")) {
      const colon = p.next();
      p.noteParseError("`for` 元组模式不支持类型标注（P-29 附录 E #5）", "删去元组模式后的 `: 类型` 标注；类型由迭代源元素类型确定。", colon.span);
      p.parseTypeExpr();
    }
    if (p.at(",")) {
      const comma = p.next();
      p.noteParseError("`for` 元组模式不能再跟第二迭代变量", "删去多余的第二变量；二元 `enumerate()` 遍历请写 `for i, x in v.enumerate()`。", comma.span);
      p.parsePattern();
    }
  } else {
    // ForBinding = ["own"] Ident [":" TypeExpr]（S4：逐变量可选标注）
    const binding = (what: string): { mode: "own" | null; name: string; type: TypeExpr | null } => {
      const mode = p.at("own") ? (p.next(), "own" as const) : null;
      const name = p.expectIdent(what).value;
      const type = p.at(":") ? (p.next(), p.parseTypeExpr()) : null;
      return { mode, name, type };
    };
    const first = binding("迭代变量名");
    itemMode = first.mode;
    item = first.name;
    itemType = first.type;
    if (p.at(",")) {
      p.next();
      second = binding("第二迭代变量名");
    }
  }
  p.expect("in");
  const iterMode = p.at("own") ? (p.next(), "own" as const) : null;
  const iter = p.parseCondExpr();
  const { invariants, decreases } = p.parseLoopClauses();
  p.loopLabels.push(label);
  let body: Block;
  try {
    body = p.parseBlock();
  } finally {
    p.loopLabels.pop();
  }
  return {
    kind: "ForStmt",
    label,
    itemMode,
    item,
    itemPattern,
    itemType,
    secondMode: second?.mode ?? null,
    second: second?.name ?? null,
    secondType: second?.type ?? null,
    iterMode,
    iter,
    ...(invariants !== undefined ? { invariants } : {}),
    ...(decreases !== undefined ? { decreases } : {}),
    body,
    span: mergeSpans(start, body.span),
  };
}

function parseWhile(p: Parser, label: string | null, start: ReturnType<Parser["peek"]>["span"]): Stmt {
  p.expect("while");
  const cond = p.parseCondExpr();
  const { invariants, decreases } = p.parseLoopClauses();
  p.loopLabels.push(label);
  let body: Block;
  try {
    body = p.parseBlock();
  } finally {
    p.loopLabels.pop();
  }
  return {
    kind: "WhileStmt",
    label,
    cond,
    ...(invariants !== undefined ? { invariants } : {}),
    ...(decreases !== undefined ? { decreases } : {}),
    body,
    span: mergeSpans(start, body.span),
  };
}

export const feature: SyntaxFeature = {
  name: "control_flow",
  tier: "mvp",
  covers: ["GuardStmt", "ForStmt", "ForBinding", "WhileStmt", "IfExpr", "MatchExpr", "MatchArm"],
  prattHooks: {
    nud: {
      if: (p) => parseIfExpr(p),
      match: (p) => parseMatchExpr(p),
    },
  },
  stmtParser: {
    guard: (p): Stmt => {
      const kw = p.next();
      const cond = p.parseGuardCondExpr(); // S1-1：guard 位 `is T {…}` 无条件字段模式
      p.expect("else", "guard 的 `else` 发散块");
      const elseBlock = p.parseBlock();
      return { kind: "GuardStmt", cond, elseBlock, span: mergeSpans(kw.span, elseBlock.span) };
    },
    for: (p): Stmt => parseFor(p, null, p.peek().span),
    while: (p): Stmt => parseWhile(p, null, p.peek().span),
    // 标签前缀：`:outer for ...` / `:outer while ...`（Label = ":" Ident）
    ":": (p): Stmt => {
      const colon = p.next();
      const label = p.expectIdent("循环标签名");
      if (p.at("for")) return parseFor(p, label.value, colon.span);
      if (p.at("while")) return parseWhile(p, label.value, colon.span);
      return p.error(`标签 \`:${label.value}\` 后期望 \`for\` 或 \`while\``, p.peek().span);
    },
  },
  corpusDir: "tests/parser/corpus",
};
