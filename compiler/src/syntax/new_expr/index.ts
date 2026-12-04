// ============================================================================
// new_expr —— 对象创建特性（A.6 NewExpr/NewOption/NewHead/NewHeadRecovery/
// NewOperand，表面统一 S4）。`new` 是上下文关键字：其后紧跟 NewHead 首词，或紧跟
// `(` 且配对 `)` 之后紧跟 NewHead 首词时才生效，前瞻不跨语句终结（ASI 注入的 `;`）；
// 否则按普通标识符回落（`val new = 1` 等）。操作数为 UnaryExpr（§1.5 第 2 级）。
// 门禁：`new heap` / `new stack` 与 `new(...)` 选项括注放行（S2.1，next/07；
// 选项白名单归 E0308）；其余类型头与错误恢复形态报 E0109（new 提案 §6）。
// ============================================================================

import { mergeSpans } from "../../frontend/span.ts";
import type { Token } from "../../frontend/lexer.ts";
import type { Parser } from "../../frontend/rd_parser.ts";
import type { Expr, NewHead, NewOption } from "../../frontend/surface_ast.ts";
import type { SyntaxFeature } from "../feature.ts";

const HEAD_WORDS: ReadonlySet<string> = new Set(["heap", "gc", "shared", "handle", "arena", "stack", "borrow", "raw"]);
const SHARED_MODES: ReadonlySet<string> = new Set(["readonly", "mutex", "rwlock", "atomic"]);

/** `new` 是否处于创建语境（只看记号，不消费） */
function atNewContext(p: Parser): boolean {
  const n1 = p.peek(1);
  if (n1.kind === "ident" && HEAD_WORDS.has(n1.value)) return true;
  if (n1.value === "mut" && p.peek(2).value === "[" && p.peek(3).value === "]") return true;
  if (n1.value !== "(") return false;
  let depth = 0;
  for (let i = 1; ; i++) {
    const t = p.peek(i);
    if (t.kind === "eof" || t.kind === "semi") return false;
    if (t.value === "(") depth++;
    else if (t.value === ")" && --depth === 0) {
      const after = p.peek(i + 1);
      return after.kind === "ident" && HEAD_WORDS.has(after.value);
    }
  }
}

function parseOptions(p: Parser): NewOption[] {
  const options: NewOption[] = [];
  if (!p.at("(")) return options;
  p.next();
  p.skipSemis();
  for (;;) {
    const name = p.expectIdent("new 选项名");
    p.expect(":", "new 选项 `名: 值`");
    const value = p.parseExpr(0);
    options.push({ kind: "NewOption", name: name.value, value, span: mergeSpans(name.span, value.span) });
    if (!p.at(",")) break;
    p.next();
    p.skipSemis();
  }
  p.expect(")", "new 选项列表闭合 `)`");
  return options;
}

/** NewHead | NewHeadRecovery。`heap` / `gc` / `handle` / `stack` 后的 `(` 属于操作数 */
function parseHead(p: Parser): NewHead {
  const tok = p.expectIdent("new 类型头");
  if (!HEAD_WORDS.has(tok.value)) p.error(`期望 new 类型头（heap / gc / shared / handle / arena / stack），得到 \`${tok.value}\``, tok.span);
  const ctor = tok.value as NewHead["ctor"];
  const params: string[] = [];
  let arena: string | null = null;
  let recovery = ctor === "borrow" || ctor === "raw";
  const head = (): NewHead => ({ kind: "NewHead", ctor, params, arena, recovery, span: mergeSpans(tok.span, p.spanOfLast()) });
  if (ctor === "gc" && p.at("(") && p.peek(1).value === "weak") {
    p.next();
    params.push(p.next().value);
    p.expect(")");
    recovery = true;
  } else if (ctor === "shared" && p.at("(") && (SHARED_MODES.has(p.peek(1).value) || p.peek(1).value === "weak")) {
    p.next();
    params.push(p.next().value);
    if (p.at(",")) {
      p.next();
      const w = p.expect("weak", "`shared(mode, weak)` 尾置 `weak`");
      params.push(w.value);
    }
    if (params.includes("weak")) recovery = true;
    p.expect(")", "`shared(...)` 参数表闭合 `)`");
  } else if (ctor === "borrow" && p.at("(") && p.peek(1).value === "mut") {
    p.next();
    params.push(p.next().value);
    p.expect(")");
  } else if (ctor === "arena") {
    p.expect("(", "`new arena(a)` 的 arena 参数");
    // M-F2-01（2026-10-28）：分配是对 arena 绑定的只读借用。旧写法 `new arena(mut a)` 报错后跳过 mut 继续解析
    if (p.at("mut")) {
      const m = p.next();
      p.noteParseError("`new arena(mut a)` 是旧写法：分配是对 arena 绑定的只读借用（M-F2-01）", "删去 `mut`，写 `new arena(a)`", m.span);
    }
    arena = p.expectIdent("arena 绑定名（须为命名绑定）").value;
    p.expect(")", "arena 参数闭合 `)`");
  }
  return head();
}

function newNud(p: Parser, tok: Token): Expr {
  if (!atNewContext(p)) return p.parseIdentNud(tok);
  p.next(); // new
  const options = parseOptions(p);
  if (p.at("mut") && p.peek(1).value === "[" && p.peek(2).value === "]") {
    p.error("`new mut []T` 语法非法：`new stack [n]T { fill: v }` 本身即返回 `mut []T`，无需在 `new` 后加 `mut`", p.peek().span);
  }
  const head = parseHead(p);
  if (head.ctor === "stack" && p.at("mut") && p.peek(1).value === "[" && p.peek(2).value === "]") {
    p.error("`new stack mut []T` 语法非法：`new stack [n]T { fill: v }` 本身即返回 `mut []T`，无需加 `mut`", p.peek().span);
  }
  const operand = p.parseExpr(130); // NewOperand = UnaryExpr（§1.5 第 2 级 bp）
  return { kind: "NewExpr", options, head, operand, span: mergeSpans(tok.span, operand.span) };
}

export const feature: SyntaxFeature = {
  name: "new_expr",
  tier: "mvp", // new heap / new stack / new(...) 选项为实现；gc/shared/handle/arena 头、恢复形态 deferred
  covers: ["NewExpr", "NewOption", "NewHead", "NewHeadRecovery", "NewOperand"],
  prattHooks: {
    nud: { new: newNud },
  },
  gate: [
    {
      nodeKind: "NewHead",
      matches: (n) => (n as { recovery: boolean }).recovery,
      production: "NewHeadRecovery",
      reason: "弱引用 / guard / 外来指针不能经 new 创建（new 提案 §2.3）",
      fixRecipe: "弱引用经 `.weak()` 降级；guard 经 `h.get()` / 运行期借用围栏；外来指针只来自 FFI",
    },
    {
      nodeKind: "NewHead",
      matches: (n) =>
        !(n as { recovery: boolean }).recovery &&
        (n as { ctor: string }).ctor !== "heap" &&
        (n as { ctor: string }).ctor !== "stack" &&
        (n as { ctor: string }).ctor !== "handle" && // S2.2-1（2026-11-12）：`new handle T { … }` 放开
        (n as { ctor: string }).ctor !== "arena" && // S2.3-1a/1b：`new arena(a) T { … }` 已全部放开（P-35 已移除品牌）
        (n as { ctor: string }).ctor !== "gc", // S2.4-1（2026-11-28）：`new gc …` / `new gc fn[…]` 全族放开
      production: "NewHead",
      reason: "`new` 的 shared 类型头 deferred（随 next/02 卷回归）",
      fixRecipe: "MVP 替代：`new heap T { ... }` 原生独占堆；帧栈动态分配写 `new stack [n]T { fill: v }`",
    },
    // S1.3：`new heap fn[...]` 放开（堆闭包装箱，own 捕获随 CaptureItem 放开）
    // S2.1：`new stack` 与 `new(...)` 选项括注放开（next/07；未知选项归 E0308）
  ],
  corpusDir: "tests/parser/corpus",
};
