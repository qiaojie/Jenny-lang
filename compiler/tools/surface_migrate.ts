// ============================================================================
// surface_migrate —— 语言表面统一 S4 一次性迁移脚本（旧写法 → 新写法）
//
// 依据：docs/plan/archive/surface_unification_s4_plan.md §3。必须在解析器切换之前、以
// tag pre-surface-unification 的旧解析器运行：用旧 AST 的 span 定位位点并替换
// 原文子串。解析器切换后本脚本不能重跑，仅留档。
//
// 运行：node tools/surface_migrate.ts [--dry] <file...>
//   代码段：.jn 整文件、.jni / .md 的 jenny 围栏；
//   行内代码：.md 围栏外的 `...`，逐段按类型、语句、形参、顶层声明尝试完整解析；
//   人工：需要类型信息或上下文判断的位点（字面量实参的 new_atomic、非数值元素的
//   stack.alloc、非语句位置的 .drop() 等）输出到“人工”清单，不改写；
//   残留：改写后仍含旧写法的代码语境行输出到“残留”清单。
//
// 编辑可嵌套：区间替换（如工厂调用整体改写）的模板引用原文子区间，子区间内的
// 编辑（`::`、分配字面量前插 new 等）递归渲染后再拼回。
// ============================================================================

import { readFileSync, writeFileSync } from "node:fs";
import { extractSegments } from "../src/frontend/fence_extractor.ts";
import { lex } from "../src/frontend/lexer.ts";
import { parseTokens } from "../src/frontend/rd_parser.ts";
import type { CallExpr, Expr, ModuleFile } from "../src/frontend/surface_ast.ts";
import type { SourceSpan } from "../src/frontend/span.ts";

// ---------------------------------------------------------------------------
// 嵌套编辑
// ---------------------------------------------------------------------------

type Part = string | { readonly start: number; readonly end: number };

interface Edit {
  readonly start: number; // 段内偏移（含）
  readonly end: number; // 段内偏移（不含）；start === end 为插入
  readonly parts: readonly Part[];
}

function render(code: string, edits: readonly Edit[], start: number, end: number): string {
  const inside = edits.filter((e) => e.start >= start && e.end <= end).sort((a, b) => a.start - b.start || a.end - b.end);
  // 取最外层：被已选编辑包含的跳过（零宽插入与区间同起点时视为在区间之前）
  const top: Edit[] = [];
  for (const e of inside) {
    const last = top[top.length - 1];
    if (last !== undefined && e.start < last.end && !(last.start === last.end)) continue;
    top.push(e);
  }
  let out = "";
  let at = start;
  for (const e of top) {
    out += code.slice(at, e.start);
    for (const p of e.parts) out += typeof p === "string" ? p : render(code, edits.filter((x) => x !== e), p.start, p.end);
    at = e.end;
  }
  return out + code.slice(at, end);
}

function lineStarts(code: string): number[] {
  const starts = [0];
  for (let i = 0; i < code.length; i++) if (code[i] === "\n") starts.push(i + 1);
  return starts;
}

function offsets(span: SourceSpan, starts: readonly number[]): [number, number] {
  return [starts[span.startLine - 1] + span.startCol - 1, starts[span.endLine - 1] + span.endCol];
}

// ---------------------------------------------------------------------------
// 位点收集（输入旧 AST）
// ---------------------------------------------------------------------------

export interface Manual {
  readonly line: number; // 段内行号
  readonly what: string;
}

const SHARED_MODE: Readonly<Record<string, string>> = { new: "", new_mutex: "(mutex)", new_rwlock: "(rwlock)", new_rw: "(rwlock)" };
const NUMERIC = /^(i8|i16|i32|i64|isize|u8|u16|u32|u64|usize)$/;
const FLOAT = /^(f32|f64)$/;

function chainOf(e: Expr): string | null {
  if (e.kind === "IdentExpr") return e.name;
  if (e.kind === "SelfExpr") return "self";
  if (e.kind === "FieldExpr") {
    const h = chainOf(e.target);
    return h === null ? null : `${h}.${e.name}`;
  }
  return null;
}

/** 表达式会被放进 `new …` 一元前缀之后：非原子操作数加括号 */
function needsOwn(e: Expr): boolean {
  return e.kind === "IdentExpr" || e.kind === "FieldExpr" || e.kind === "SelfExpr";
}

function collect(root: ModuleFile, code: string, tokens: readonly { kind: string; value: string; span: SourceSpan }[]): { edits: Edit[]; manual: Manual[] } {
  const starts = lineStarts(code);
  const edits: Edit[] = [];
  const manual: Manual[] = [];
  const off = (n: { span: SourceSpan }): [number, number] => offsets(n.span, starts);
  const range = (n: { span: SourceSpan }): Part => {
    const [s, e] = off(n);
    return { start: s, end: e };
  };

  // 1) `::` 记号：Jenny 代码中只作路径分隔
  for (const t of tokens) {
    if (t.value === "::") {
      const [s, e] = offsets(t.span, starts);
      edits.push({ start: s, end: e, parts: ["."] });
    }
  }

  // 2) AST 位点；parent 用于判断改写后是否需要括号（后缀操作的目标）
  const seen = new Set<object>();
  const walk = (v: unknown, parentIsPostfixTarget: boolean, stmtLevel: boolean): void => {
    if (v === null || typeof v !== "object" || seen.has(v)) return;
    seen.add(v);
    if (Array.isArray(v)) {
      for (const item of v) walk(item, false, false);
      return;
    }
    const rec = v as Record<string, unknown>;
    const kind = rec.kind as string | undefined;
    if (kind !== undefined && rec.span !== undefined) {
      const node = v as { span: SourceSpan };
      const wrap = (parts: Part[]): Part[] => (parentIsPostfixTarget ? ["(", ...parts, ")"] : parts);
      switch (kind) {
        case "AllocLiteralExpr":
        case "ClosureExpr": {
          const track = (v as { track: string | null }).track;
          if (track !== null) {
            const [s] = off(node);
            edits.push({ start: s, end: s, parts: [parentIsPostfixTarget ? "(new " : "new "] });
            if (parentIsPostfixTarget) {
              const [, e] = off(node);
              edits.push({ start: e, end: e, parts: [")"] });
            }
          }
          break;
        }
        case "ExprStmt": {
          const ex = (v as { expr: Expr }).expr;
          if (ex.kind === "CallExpr" && ex.args.length === 0 && ex.callee.kind === "FieldExpr" && ex.callee.name === "drop") {
            const recv = chainOf(ex.callee.target);
            if (recv !== null && !recv.includes(".")) {
              const [s, e] = off(ex);
              edits.push({ start: s, end: e, parts: ["drop ", range(ex.callee.target as { span: SourceSpan })] });
              return;
            }
          }
          walk(ex, false, true);
          return;
        }
        case "CallExpr": {
          if (rewriteCall(v as CallExpr, wrap, stmtLevel)) return;
          break;
        }
        case "BinaryExpr": {
          const b = v as Expr & { kind: "BinaryExpr" };
          const l = b.left;
          if (b.op === ">" && l.kind === "BinaryExpr" && l.op === "<" && l.left.kind === "FieldExpr" && chainOf(l.left) === "stack.alloc") {
            const elem = l.right.kind === "IdentExpr" ? l.right.name : "?";
            const len = b.right.kind === "GroupExpr" ? (b.right as { inner: Expr }).inner : b.right;
            const fill = NUMERIC.test(elem) ? "0" : FLOAT.test(elem) ? "0.0" : null;
            if (fill === null) {
              manual.push({ line: node.span.startLine, what: `stack.alloc<${elem}>：元素非数值标量，填充值须人工确定` });
            } else {
              const [s, e] = off(node);
              edits.push({ start: s, end: e, parts: wrap(["new stack [", range(len as { span: SourceSpan }), `]${elem} { fill: ${fill} }`]) });
              walk(len, false, false);
            }
            return;
          }
          break;
        }
        default:
          break;
      }
      // 后缀操作的目标：FieldExpr.target / CallExpr.callee / IndexExpr.target
      for (const [k, val] of Object.entries(rec)) {
        if (k === "span") continue;
        const postfixTarget = (kind === "FieldExpr" || kind === "IndexExpr" || kind === "OptChainExpr") && k === "target" || kind === "CallExpr" && k === "callee";
        walk(val, postfixTarget, false);
      }
      return;
    }
    for (const [k, val] of Object.entries(rec)) if (k !== "span") walk(val, false, false);
  };

  const rewriteCall = (c: CallExpr, wrap: (p: Part[]) => Part[], _stmt: boolean): boolean => {
    if (c.callee.kind !== "FieldExpr") return false;
    const recv = chainOf(c.callee.target);
    const name = c.callee.name;
    const [s, e] = off(c);
    const argPart = (i: number): Part => range(c.args[i].value as { span: SourceSpan });
    if (recv === "shared" && name === "new_atomic") {
      manual.push({ line: c.span.startLine, what: "shared.new_atomic(…)：须写成 new shared(atomic) <标量类型> { v }，类型取声明标注" });
      return true;
    }
    if ((recv === "shared" && name in SHARED_MODE || recv === "handle" && name === "alloc") && c.args.length === 1 && c.args[0].value.kind === "LiteralExpr") {
      manual.push({ line: c.span.startLine, what: `${recv}.${name}(字面量)：裸字面量不能作 new 操作数，须写类型构造（如 i64 { 1 }），类型取声明标注` });
      return true;
    }
    if (recv === "shared" && name in SHARED_MODE && c.args.length === 1) {
      const a = c.args[0];
      const own = a.mode === "own" || needsOwn(a.value) ? "own " : "";
      edits.push({ start: s, end: e, parts: wrap([`new shared${SHARED_MODE[name]} ${own}`, argPart(0)]) });
      walk(a.value, false, false);
      return true;
    }
    if (recv === "handle" && name === "alloc" && c.args.length === 1) {
      const a = c.args[0];
      const own = a.mode === "own" || needsOwn(a.value) ? "own " : "";
      edits.push({ start: s, end: e, parts: wrap([`new handle ${own}`, argPart(0)]) });
      walk(a.value, false, false);
      return true;
    }
    if (name === "alloc" && recv !== null && !recv.includes(".") && recv !== "stack" && c.args.length === 1 && c.args[0].value.kind === "StructInitExpr") {
      edits.push({ start: s, end: e, parts: wrap([`new arena(mut ${recv}) `, argPart(0)]) });
      walk(c.args[0].value, false, false);
      return true;
    }
    if (name === "drop" && c.args.length === 0) {
      manual.push({ line: c.span.startLine, what: "非语句位置或非局部绑定的 .drop()，须人工改写为 drop 语句" });
      return true;
    }
    if (name === "release" && c.args.length === 0) {
      const [, ce] = off(c.callee);
      edits.push({ start: ce - "release".length, end: ce, parts: ["invalidate"] });
      walk(c.callee.target, true, false);
      return true;
    }
    if (recv === "shared" && (name === "lock_pair" || name === "lock_all")) {
      manual.push({ line: c.span.startLine, what: `shared.${name}：迁 sync.${name} 并补 import std.sync` });
    }
    return false;
  };

  walk(root, false, false);
  return { edits, manual };
}

function parse(code: string): { ast: ModuleFile; tokens: ReturnType<typeof lex>["tokens"]; diags: number } {
  const l = lex(code, "<migrate>");
  const p = parseTokens(l.tokens, "<migrate>");
  return { ast: p.file, tokens: l.tokens, diags: l.diagnostics.length + p.diagnostics.length };
}

/** 代码段改写：容错解析，带诊断的段照样改写已恢复的部分 */
export function migrateCode(code: string): { code: string; edits: number; manual: Manual[] } {
  const { ast, tokens } = parse(code);
  const { edits, manual } = collect(ast, code, tokens);
  return { code: render(code, edits, 0, code.length), edits: edits.length, manual };
}

// ---------------------------------------------------------------------------
// 行内代码
// ---------------------------------------------------------------------------

const OLD_MARK = /::|(?<!new )\b(?:heap|gc) (?:[A-Z]\w*(?:<[^>]*>)? ?\{|fn\[)|\bshared\.new|\bhandle\.alloc\(|\.alloc\(|\bstack\.alloc\b|\.drop\(\)|\.release\(\)/;

/** 他语言 / 史证写法：不改 */
const FOREIGN = /\bas\s+\w+>::|^<|&|\bstd::(?:mem|ptr|sync|rc|cell|boxed|ops)::|::\*|\bArc::|\bRc::|\bBox::|\bVec::new|::<|\bimpl\s+Drop\b|\bfn drop\(&mut/;

/** 行内代码前的他语言语境（“Rust 的 `…`”“C++ `…`”） */
const FOREIGN_CONTEXT = /(Rust|C\+\+|C#|Kotlin|Swift|Go)[^`，。；]{0,8}$/;

function wrapped(pre: string, post: string, s: string): string | null {
  const src = `${pre}${s}${post}`;
  const { diags } = parse(src);
  if (diags !== 0) return null;
  const out = migrateCode(src);
  if (out.manual.length > 0) return null;
  if (!out.code.startsWith(pre) || !out.code.endsWith(post)) return null;
  const body = out.code.slice(pre.length, out.code.length - post.length);
  return body === s ? null : body;
}

export function migrateInline(s: string): string | null {
  if (!OLD_MARK.test(s) || FOREIGN.test(s)) return null;
  return (
    wrapped("fn __f(x: ", ") -> void {\n}\n", s) ?? // 类型
    wrapped("fn __f() -> void {\n", "\n}\n", s) ?? // 表达式 / 语句
    wrapped("fn __f(", ") -> void {\n}\n", s) ?? // 形参
    wrapped("", "\n", s) // 顶层声明（module / import 等）
  );
}

/** 叙述历史/旧名的语境：保留旧写法 */
const HISTORY_CONTEXT = /(更名自|原(?![生子])|旧|旧卷|旧设计|旧写法|旧记号|原设计|曾为|取代|废止|不再|删除|代替|C1\.4)[^`，。；]{0,6}$/;

/**
 * 正则兜底：AST 定位失败的代码语境（解析失败的围栏行、不可解析的行内片段）。
 * 只换原子形态：`标识符::标识符`、分配字面量 / 堆闭包前插 new、语句级 `x.drop()`、
 * `.release()`；结果须人工过目 diff。
 */
export function regexMigrate(t: string): string {
  return t
    .replace(/([A-Za-z_]\w*)::(?=[A-Za-z_{])/g, "$1.")
    .replace(/(?<![\w.])(?<!new )(?<!impl )\b(heap|gc) ([A-Z]\w*(?:<[^<>]*>)? ?\{)/g, "new $1 $2")
    .replace(/(?<![\w.])(?<!new )\b(heap|gc) fn\[/g, "new $1 fn[")
    .replace(/^(\s*)([a-z_]\w*)\.drop\(\)(\s*(?:\/\/.*)?)$/, "$1drop $2$3")
    .replace(/^([a-z_]\w*)\.drop\(\)$/, "drop $1")
    .replace(/\.release\(\)/g, ".invalidate()");
}

function inlineFallback(s: string): string | null {
  if (!OLD_MARK.test(s) || FOREIGN.test(s)) return null;
  const r = regexMigrate(s);
  return r === s ? null : r;
}

function migrateProse(line: string): { text: string; ast: number; regex: number } {
  let ast = 0;
  let regex = 0;
  const text = line.replace(/(?<!`)`([^`\n]+)`(?!`)/g, (whole, inner: string, offset: number) => {
    const before = line.slice(0, offset);
    if (HISTORY_CONTEXT.test(before) || FOREIGN_CONTEXT.test(before)) return whole;
    const a = migrateInline(inner);
    if (a !== null) {
      ast++;
      return `\`${a}\``;
    }
    const r = inlineFallback(inner);
    if (r !== null) {
      regex++;
      return `\`${r}\``;
    }
    return whole;
  });
  return { text, ast, regex };
}

// ---------------------------------------------------------------------------
// 文件级
// ---------------------------------------------------------------------------

export interface FileResult {
  readonly out: string;
  readonly codeEdits: number;
  readonly codeRegex: number;
  readonly inlineAst: number;
  readonly inlineRegex: number;
  readonly manual: readonly { line: number; what: string }[];
  readonly residuals: readonly { line: number; text: string }[];
}

export function migrateFile(src: string, file: string): FileResult {
  if (src.includes("\r")) throw new Error(`${file}：含 CR，迁移脚本只处理 LF`);
  const lines = src.split("\n");
  const { segments } = extractSegments(src, file);
  let codeEdits = 0;
  let codeRegex = 0;
  const manual: { line: number; what: string }[] = [];
  const replaced = new Map<number, string[]>();
  const segLines = new Set<number>();
  for (const seg of segments) {
    const first = seg.fenceKind === "jn" ? 0 : seg.lineOffset - 1;
    const r = migrateCode(seg.code);
    codeEdits += r.edits;
    for (const m of r.manual) manual.push({ line: first + m.line, what: m.what });
    const oldCount = seg.code.split("\n").length;
    const newLines = r.code.split("\n").map((l) => {
      if (!OLD_MARK.test(l)) return l;
      const x = regexMigrate(l);
      if (x !== l) codeRegex++;
      return x;
    });
    if (newLines.length !== oldCount) throw new Error(`${file}：段 L${first + 1} 行数变化`);
    for (let i = 0; i < oldCount; i++) segLines.add(first + i);
    replaced.set(first, newLines);
  }
  let inlineAst = 0;
  let inlineRegex = 0;
  const out: string[] = [];
  let inFence = false;
  for (let i = 0; i < lines.length; i++) {
    if (replaced.has(i)) {
      const nl = replaced.get(i)!;
      out.push(...nl);
      i += nl.length - 1;
      continue;
    }
    if (segLines.has(i)) continue;
    let line = lines[i];
    if (file.endsWith(".md") || file.endsWith(".jni")) {
      if (/^\s*(```|~~~)/.test(line)) inFence = !inFence;
      else if (!inFence) {
        const r = migrateProse(line);
        line = r.text;
        inlineAst += r.ast;
        inlineRegex += r.regex;
      }
    }
    out.push(line);
  }
  const outText = out.join("\n");
  const residuals: { line: number; text: string }[] = [];
  let fence: string | null = null;
  outText.split("\n").forEach((l, idx) => {
    const fm = /^\s*(```|~~~)(\w*)/.exec(l);
    if (fm !== null) {
      fence = fence === null ? fm[2] || "plain" : null;
      return;
    }
    const codeish = file.endsWith(".md") || file.endsWith(".jni")
      ? fence !== null
        ? [l]
        : [...l.matchAll(/(?<!`)`([^`\n]+)`(?!`)/g)].map((m) => m[1]).concat(l.includes("\\texttt") ? [l] : [])
      : [l.replace(/\/\/.*$/, "")];
    if (codeish.some((c) => OLD_MARK.test(c))) residuals.push({ line: idx + 1, text: l.trim().slice(0, 160) });
  });
  return { out: outText, codeEdits, codeRegex, inlineAst, inlineRegex, manual, residuals };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const dry = args.includes("--dry");
  const tot = { code: 0, codeRegex: 0, ast: 0, regex: 0, manual: 0, residual: 0 };
  for (const file of args.filter((a) => !a.startsWith("--"))) {
    const src = readFileSync(file, "utf8");
    const r = migrateFile(src, file);
    if (r.out.split("\n").length !== src.split("\n").length) throw new Error(`${file}：行数变化`);
    if (!dry && r.out !== src) writeFileSync(file, r.out);
    if (r.codeEdits + r.codeRegex + r.inlineAst + r.inlineRegex + r.manual.length + r.residuals.length === 0) continue;
    console.log(`# ${file}：代码段 AST ${r.codeEdits} / 正则 ${r.codeRegex}，行内 AST ${r.inlineAst} / 正则 ${r.inlineRegex}，人工 ${r.manual.length}，残留 ${r.residuals.length}`);
    for (const m of r.manual) console.log(`  人工 L${m.line}: ${m.what}`);
    for (const x of r.residuals) console.log(`  残留 L${x.line}: ${x.text}`);
    tot.code += r.codeEdits;
    tot.codeRegex += r.codeRegex;
    tot.ast += r.inlineAst;
    tot.regex += r.inlineRegex;
    tot.manual += r.manual.length;
    tot.residual += r.residuals.length;
  }
  console.log(`合计：代码段 AST ${tot.code} / 正则 ${tot.codeRegex}，行内 AST ${tot.ast} / 正则 ${tot.regex}，人工 ${tot.manual}，残留 ${tot.residual}`);
}
