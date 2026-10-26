// ============================================================================
// naming_migrate —— 命名统一 N2 一次性迁移脚本（旧拼写 → 新拼写）
//
// 依据：docs/plan/archive/naming_n2_migration_plan.md §4。必须在解析器切换之前、
// 以 tag pre-naming-unification 的旧解析器运行：用旧 AST 的 span 定位位点，
// 按新拼写打印器替换原文子串。解析器切换后本脚本不能重跑，仅留档。
//
// 运行：node tools/naming_migrate.ts [--dry] <file...>
//   代码段：.jn 整文件、.jni / .md 的 jenny 围栏；
//   行内代码：.md 中围栏外的 `...`，逐段按类型、再按表达式尝试完整解析；
//   残留：替换后仍含旧标记的位置输出到 stdout，交人工处置。
// ============================================================================

import { readFileSync, writeFileSync } from "node:fs";
import { extractSegments } from "../src/frontend/fence_extractor.ts";
import { lex } from "../src/frontend/lexer.ts";
import { parseTokens } from "../src/frontend/rd_parser.ts";
import type { ErrorSpec, Expr, ModuleFile, ReturnSpec, TypeExpr, TypeName } from "../src/frontend/surface_ast.ts";
import type { SourceSpan } from "../src/frontend/span.ts";

// ---------------------------------------------------------------------------
// 新拼写打印（输入旧 AST）
// ---------------------------------------------------------------------------

const SHARED_MODES: Readonly<Record<string, string | null>> = {
  ReadOnly: null,
  Mutex: "mutex",
  RwLock: "rwlock",
  Atomic: "atomic",
};

function bareName(t: TypeExpr): string | null {
  if (t.kind !== "TypeName" || t.path.length !== 1 || t.projection !== null) return null;
  return t.path[0];
}

/** 旧 AST 中可改写为“构造器 + 内层”的节点：返回 [构造器头, 内层文本]；否则 null */
function refParts(t: TypeExpr): [string, string] | null {
  switch (t.kind) {
    case "TypeStar":
      return [t.arena !== null ? "arena" : "heap", innerText(t.inner)];
    case "TypeCaret":
      return [t.weak ? "gc(weak)" : "gc", innerText(t.inner)];
    case "TypeDyn":
      if (t.mode === "*") return ["heap", `dyn ${printName(t.target)}`];
      if (t.mode === "^") return ["gc", `dyn ${printName(t.target)}`];
      return null;
    case "TypeFn":
      if (t.track === null) return null;
      return [t.track === "*" ? "heap" : "gc", `fn(${t.params.map(printNew).join(", ")}) -> ${printRet(t.ret)}`];
    case "TypeName": {
      const name = bareName(t);
      if (name !== null && t.typeArgs.length === 1) {
        if (name === "Handle") return ["handle", innerText(t.typeArgs[0])];
        if (name === "BorrowGuard") return ["borrow", innerText(t.typeArgs[0])];
        if (name === "MutBorrowGuard") return ["borrow(mut)", innerText(t.typeArgs[0])];
      }
      if (name === "Shared" || name === "WeakShared") {
        const args = t.typeArgs;
        if (args.length < 1 || args.length > 2) return null;
        let inner = args[0];
        let mode: string | null = null;
        if (args.length === 2) {
          const m = bareName(args[1]);
          if (m === null || !(m in SHARED_MODES)) return null;
          mode = SHARED_MODES[m];
        } else if (inner.kind === "TypeName" && bareName(inner) === "Atomic" && inner.typeArgs.length === 1) {
          mode = "atomic";
          inner = inner.typeArgs[0];
        }
        const params = [...(mode !== null ? [mode] : []), ...(name === "WeakShared" ? ["weak"] : [])];
        return [params.length > 0 ? `shared(${params.join(", ")})` : "shared", innerText(inner)];
      }
      return null;
    }
    default:
      return null;
  }
}

/** 构造器内层：单元素圆括号是分组，去掉（`*(T?)` → `heap T?`） */
function innerText(t: TypeExpr): string {
  if (t.kind === "TypeTuple" && t.items.length === 1) return printNew(t.items[0]);
  return printNew(t);
}

function printName(t: TypeName): string {
  let s = t.path.join("::");
  if (t.typeArgs.length > 0) s += `<${t.typeArgs.map(printNew).join(", ")}>`;
  if (t.projection !== null) s += `.${t.projection}`;
  return s;
}

function printErr(e: ErrorSpec): string {
  switch (e.kind) {
    case "ErrorAny":
      return "!";
    case "ErrorSingle":
      return `! ${printName(e.target)}`;
    case "ErrorUnion":
      return `! (${e.targets.map(printName).join(" | ")})`;
  }
}

function printRet(r: ReturnSpec): string {
  return r.error === null ? printNew(r.type) : `${printNew(r.type)} ${printErr(r.error)}`;
}

export function printNew(t: TypeExpr): string {
  const ref = refParts(t);
  if (ref !== null) return `${ref[0]} ${ref[1]}`;
  switch (t.kind) {
    case "TypeName":
      return printName(t);
    case "TypeNullable": {
      // (ctor X)? → ctor? X（P3：? 挂到紧邻的完整引用构造器）
      const base = t.inner.kind === "TypeTuple" && t.inner.items.length === 1 ? t.inner.items[0] : t.inner;
      const inner = refParts(base);
      if (inner !== null) return `${inner[0]}? ${inner[1]}`;
      return `${printNew(t.inner)}?`;
    }
    case "TypeArray":
      return `[${t.len}]${printNew(t.elem)}`;
    case "TypeSlice":
      return `[]${printNew(t.elem)}`;
    case "TypeDyn":
      return `${t.mode === "mut" ? "mut " : ""}dyn ${printName(t.target)}`;
    case "TypeTuple":
      return `(${t.items.map(printNew).join(", ")})`;
    case "TypeFn":
      return `fn(${t.params.map(printNew).join(", ")}) -> ${printRet(t.ret)}`;
    case "TypeStar":
    case "TypeCaret":
      throw new Error("unreachable: refParts 已覆盖");
  }
}

/** 类型树中是否含旧构造（需要改写） */
function hasOld(t: TypeExpr): boolean {
  if (refParts(t) !== null) return true;
  switch (t.kind) {
    case "TypeName":
      return t.typeArgs.some(hasOld);
    case "TypeNullable":
      return hasOld(t.inner);
    case "TypeArray":
    case "TypeSlice":
      return hasOld(t.elem);
    case "TypeTuple":
      return t.items.some(hasOld);
    case "TypeFn":
      return t.params.some(hasOld) || hasOld(t.ret.type);
    default:
      return false;
  }
}

// ---------------------------------------------------------------------------
// 位点 → 编辑
// ---------------------------------------------------------------------------

interface Edit {
  readonly start: number; // 段内偏移（含）
  readonly end: number; // 段内偏移（不含）
  readonly text: string;
}

const TYPE_KINDS = new Set(["TypeName", "TypeNullable", "TypeStar", "TypeCaret", "TypeArray", "TypeSlice", "TypeDyn", "TypeTuple", "TypeFn"]);

function lineStarts(code: string): number[] {
  const starts = [0];
  for (let i = 0; i < code.length; i++) if (code[i] === "\n") starts.push(i + 1);
  return starts;
}

function offsets(span: SourceSpan, starts: readonly number[]): [number, number] {
  return [starts[span.startLine - 1] + span.startCol - 1, starts[span.endLine - 1] + span.endCol];
}

function collectEdits(root: ModuleFile, code: string): Edit[] {
  const starts = lineStarts(code);
  const edits: Edit[] = [];
  const seen = new Set<object>();
  const walk = (v: unknown): void => {
    if (v === null || typeof v !== "object" || seen.has(v)) return;
    seen.add(v);
    if (Array.isArray(v)) {
      for (const item of v) walk(item);
      return;
    }
    const rec = v as Record<string, unknown>;
    const kind = rec.kind;
    if (typeof kind === "string" && rec.span !== undefined) {
      const span = rec.span as SourceSpan;
      if (TYPE_KINDS.has(kind)) {
        const t = v as TypeExpr;
        if (hasOld(t)) {
          let [s, e] = offsets(span, starts);
          // 旧 parser 的 weak ^T span 起于 `^`，不含前导 `weak`
          if (leftmostWeak(t)) {
            const m = /weak\s+$/.exec(code.slice(0, s));
            if (m !== null) s -= m[0].length;
          }
          edits.push({ start: s, end: e, text: printNew(t) });
        }
        return;
      }
      if (kind === "AllocLiteralExpr" || kind === "ClosureExpr") {
        const e = v as { track: "*" | "^" | null; arena: string | null; type?: TypeName };
        // Arena 无分配字面量、*in(arena) fn 暂不映射（提案 §4.3 / §6.2）：不自动改写，留给残留清单
        if (e.track !== null && e.arena === null) {
          const [s] = offsets(span, starts);
          // 前缀 `*` / `^` / `*in(x) ` 直到类型名或 `fn` 关键字
          const anchor = kind === "AllocLiteralExpr" ? offsets(e.type!.span, starts)[0] : code.indexOf("fn", s);
          const head = e.track === "*" ? "heap " : "gc ";
          edits.push({ start: s, end: anchor, text: head });
        }
      }
      if (kind === "CallExpr") {
        const c = v as unknown as Expr & { kind: "CallExpr" };
        if (c.callee.kind === "FieldExpr" && c.callee.target.kind === "IdentExpr" && c.callee.target.name === "Shared") {
          const [s, e] = offsets(c.callee.target.span, starts);
          edits.push({ start: s, end: e, text: "shared" });
          if (c.callee.name === "new_rw") {
            const nameAt = code.indexOf("new_rw", e);
            edits.push({ start: nameAt, end: nameAt + "new_rw".length, text: "new_rwlock" });
          }
        }
      }
    }
    for (const [k, val] of Object.entries(rec)) {
      if (k === "span") continue;
      walk(val);
    }
  };
  walk(root);
  return edits;
}

function leftmostWeak(t: TypeExpr): boolean {
  if (t.kind === "TypeCaret") return t.weak;
  if (t.kind === "TypeNullable") return leftmostWeak(t.inner);
  return false;
}

function applyEdits(code: string, edits: Edit[]): string {
  const sorted = [...edits].sort((a, b) => b.start - a.start);
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].end > sorted[i - 1].start) throw new Error(`编辑重叠：${JSON.stringify(sorted[i])} / ${JSON.stringify(sorted[i - 1])}`);
  }
  let out = code;
  for (const e of sorted) out = out.slice(0, e.start) + e.text + out.slice(e.end);
  return out;
}

function parse(code: string): { ast: ModuleFile; diags: number } {
  const l = lex(code, "<migrate>");
  const p = parseTokens(l.tokens, "<migrate>");
  return { ast: p.file, diags: l.diagnostics.length + p.diagnostics.length };
}

/** 代码段改写：容错解析，带诊断的段照样改写已恢复的部分 */
export function migrateCode(code: string): { code: string; edits: number } {
  const { ast } = parse(code);
  const edits = collectEdits(ast, code);
  return { code: applyEdits(code, edits), edits: edits.length };
}

// ---------------------------------------------------------------------------
// 行内代码
// ---------------------------------------------------------------------------

const OLD_MARK = /(^|[^\w)\].'"])[*^](in\(|fn\b|dyn\b|[A-Za-z_(\[])|\bweak \^|\b(Handle|Shared|WeakShared|BorrowGuard|MutBorrowGuard)\s*<|\bShared\./;

/** 单个行内代码片段：完整解析为类型或表达式才改写 */
export function migrateInline(s: string): string | null {
  if (!OLD_MARK.test(s)) return null;
  // 1) 类型
  {
    const pre = "fn __f(x: ";
    const src = `${pre}${s}) -> void {\n}\n`;
    const { ast, diags } = parse(src);
    const fn = ast.items[0];
    if (diags === 0 && fn !== undefined && fn.kind === "FnDecl") {
      const t = fn.params[0]?.type;
      const lead = t !== null && t !== undefined && leftmostWeak(t) ? /^weak\s+/.exec(s)?.[0].length ?? 0 : 0;
      if (t !== null && t !== undefined && t.span.startCol === pre.length + 1 + lead && t.span.endCol === pre.length + s.length && t.span.startLine === 1) {
        return printNew(t);
      }
    }
  }
  // 2) 表达式 / 语句片段
  {
    const pre = "fn __f() -> void {\n";
    const src = `${pre}${s}\n}\n`;
    const { ast, diags } = parse(src);
    if (diags === 0 && ast.items.length === 1) {
      const out = migrateCode(src).code;
      if (out.startsWith(pre) && out.endsWith("\n}\n")) {
        const body = out.slice(pre.length, out.length - 3);
        if (body !== s) return body;
      }
    }
  }
  // 3) 形参片段：`mut x: *T` / `own node: ^Node`
  {
    const pre = "fn __f(";
    const src = `${pre}${s}) -> void {\n}\n`;
    const { ast, diags } = parse(src);
    if (diags === 0 && ast.items.length === 1) {
      const out = migrateCode(src).code;
      const tail = ") -> void {\n}\n";
      if (out.startsWith(pre) && out.endsWith(tail)) {
        const body = out.slice(pre.length, out.length - tail.length);
        if (body !== s) return body;
      }
    }
  }
  // 4) 现行文法无分支的旧写法：`*raw T`（FFI）与裸轨道词 `*fn` / `^fn` / `*fn[...]`
  if (/^\*raw\b/.test(s)) return `raw${s.slice(4)}`;
  if (/^[*^]fn(\b|\[)/.test(s)) return `${s[0] === "*" ? "heap" : "gc"} ${s.slice(1)}`;
  // 5) 带省略体的分配字面量示意：`*T { ... }` / `^T{...}` / `*in(arena) T{...}`
  const alloc = /^(\*|\^)(?!in\()(?=[A-Z]\w*(<[^`]*>)?\s*\{.*\}$)/.exec(s);
  if (alloc !== null) {
    const head = alloc[1] === "*" ? "heap " : "gc ";
    return head + s.slice(alloc[1].length);
  }
  return null;
}

/** 叙述历史/旧名的语境：保留旧记号（如“记号更名自 `*in(arena) T`”“原 `*in(local) T`”） */
const HISTORY_CONTEXT = /(更名自|原(?![生子])|旧|旧卷|旧设计|旧写法|旧记号|旧符号|原设计|曾为|蒸发自|源自)[^`，。；]{0,4}$/;

// ---------------------------------------------------------------------------
// 正则兜底：AST 定位失败的代码语境（不可解析的行内片段、围栏残缺行与注释、
// LaTeX \texttt{}）。只替换“原子”记号，结果须人工过目 diff。
// ---------------------------------------------------------------------------

function sharedMode(m: string | undefined): string | null {
  if (m === undefined) return null;
  const t = m.trim();
  const known: Record<string, string | null> = { ReadOnly: null, Mutex: "mutex", RwLock: "rwlock", Atomic: "atomic" };
  if (t in known) return known[t];
  if (/^[A-Z][A-Za-z]*(\/[A-Z][A-Za-z]*)+$/.test(t)) return t.split("/").map((x) => known[x] ?? x.toLowerCase()).join("/");
  return "mode"; // 泛型占位（Mode / M）
}

export function regexMigrate(text: string): string {
  let t = text;
  const q = (x: string | undefined) => (x === "?" ? "?" : "");
  t = t.replace(/\bMutBorrowGuard<([^<>]+)>(\?)?/g, (_m, a, n) => `borrow(mut)${q(n)} ${a}`);
  t = t.replace(/\bBorrowGuard<([^<>]+)>(\?)?/g, (_m, a, n) => `borrow${q(n)} ${a}`);
  t = t.replace(/\bHandle<([^<>]+)>(\?)?/g, (_m, a, n) => `handle${q(n)} ${a}`);
  t = t.replace(/\bShared<Atomic<([^<>]+)>\s*>(\?)?/g, (_m, a, n) => `shared(atomic)${q(n)} ${a}`);
  t = t.replace(/\b(Weak)?Shared<([^<>,]+)(?:,\s*([^<>]+))?>(\?)?/g, (_m, weak, a, mode, n) => {
    const params = [sharedMode(mode), weak !== undefined ? "weak" : null].filter((x): x is string => x !== null);
    return `${params.length > 0 ? `shared(${params.join(", ")})` : "shared"}${q(n)} ${a.trim()}`;
  });
  t = t.replace(/\bweak \^([A-Za-z_]\w*(?:<[^<>]*>)?)(\?)?/g, (_m, a, n) => `gc(weak)${q(n)} ${a}`);
  t = t.replace(/\bShared\.(new_rw)\b/g, "shared.new_rwlock");
  t = t.replace(/\bShared\.(?=new|lock_)/g, "shared.");
  t = t.replace(/\*raw\s+/g, "raw ");
  t = t.replace(/(?<![\w)*&"'\[])\*in\(arena\)\s*/g, "arena ");
  t = t.replace(/(?<![\w)*&"'\[\\])([*^])(?!in\()(dyn\b|fn\b|[A-Za-z_]\w*(?:<[^<>]*>)?)(\?)?/g, (_m, sig, atom, n) => `${sig === "*" ? "heap" : "gc"}${q(n)} ${atom}`);
  return t;
}

/** 行内片段：AST 改写失败时的兜底（历史语境、& 禁用语法示例、*in(local) 不动） */
function inlineFallback(s: string): string | null {
  if (!OLD_MARK.test(s) || /^&/.test(s) || s.includes("in(local)")) return null;
  const r = regexMigrate(s);
  return r === s ? null : r;
}

function migrateMarkdownProse(text: string): { text: string; edits: number } {
  // 只处理单反引号行内代码；双反引号段与围栏由调用方排除
  let edits = 0;
  const out = text.replace(/(?<!`)`([^`\n]+)`(?!`)/g, (whole, inner: string, offset: number) => {
    if (HISTORY_CONTEXT.test(text.slice(0, offset))) return whole;
    const a = migrateInline(inner);
    const r = a !== null && a !== inner ? a : inlineFallback(inner);
    if (r === null || r === inner) return whole;
    edits++;
    return `\`${r}\``;
  });
  return { text: out, edits };
}

// ---------------------------------------------------------------------------
// 文件级
// ---------------------------------------------------------------------------

interface Residual {
  readonly line: number;
  readonly text: string;
}

export function migrateFile(src: string, file: string): { out: string; codeEdits: number; inlineEdits: number; residuals: Residual[] } {
  if (src.includes("\r")) throw new Error(`${file}：含 CR，迁移脚本只处理 LF`);
  const lines = src.split("\n");
  const { segments } = extractSegments(src, file);
  let codeEdits = 0;
  // 段替换：按行区间回写
  const replaced = new Map<number, string[]>(); // 段首行号（0-based）→ 新行
  const segLines = new Set<number>();
  for (const seg of segments) {
    const first = seg.fenceKind === "jn" ? 0 : seg.lineOffset - 1;
    const r = migrateCode(seg.code);
    codeEdits += r.edits;
    // 残缺行 / 注释兜底；next/06 跨域迁移 `.from(` 表面暂不迁移（提案 §6.3），整行保留
    const newLines = r.code.split("\n").map((l) => {
      if (!OLD_MARK.test(l) || /[*^]\w+\.from\(/.test(l)) return l;
      const x = regexMigrate(l);
      if (x !== l) codeEdits++;
      return x;
    });
    const oldCount = seg.code.split("\n").length;
    for (let i = 0; i < oldCount; i++) segLines.add(first + i);
    replaced.set(first, newLines);
  }
  let inlineEdits = 0;
  const out: string[] = [];
  let inFence = false;
  for (let i = 0; i < lines.length; i++) {
    if (replaced.has(i)) {
      const nl = replaced.get(i)!;
      out.push(...nl);
      i += nl.length - 1; // 迁移不改行数（替换均为行内）
      continue;
    }
    if (segLines.has(i)) continue;
    let line = lines[i];
    if (file.endsWith(".md")) {
      if (/^\s*(```|~~~)/.test(line)) inFence = !inFence;
      else if (!inFence) {
        const r = migrateMarkdownProse(line);
        line = r.text.replace(/\\texttt\{([^}]*)\}/g, (m, inner: string) => {
          const x = regexMigrate(inner);
          if (x === inner) return m;
          inlineEdits++;
          return `\\texttt{${x}}`;
        });
        inlineEdits += r.edits;
      }
    }
    out.push(line);
  }
  const outText = out.join("\n");
  const residuals: Residual[] = [];
  let fence: string | null = null;
  outText.split("\n").forEach((l, idx) => {
    const fm = /^\s*(```|~~~)(\w*)/.exec(l);
    if (fm !== null) {
      fence = fence === null ? fm[2] : null;
      return;
    }
    // 代码语境：.jn 全文、jenny 围栏、行内代码、LaTeX \texttt{}；散文中的 ** 粗体与 C 围栏不算
    const codeish = file.endsWith(".md")
      ? fence !== null
        ? fence.startsWith("jenny") ? [l] : []
        : [...[...l.matchAll(/(?<!`)`([^`\n]+)`(?!`)/g)].map((m) => m[1]), ...[...l.matchAll(/\\texttt\{([^}]*)\}/g)].map((m) => m[1])]
      : [l.replace(/\/\/.*$/, "")];
    if (codeish.some((c) => OLD_MARK.test(c))) residuals.push({ line: idx + 1, text: l.trim().slice(0, 160) });
  });
  return { out: outText, codeEdits, inlineEdits, residuals };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const dry = args.includes("--dry");
  let total = 0;
  for (const file of args.filter((a) => !a.startsWith("--"))) {
    const src = readFileSync(file, "utf8");
    const r = migrateFile(src, file);
    if (r.out.split("\n").length !== src.split("\n").length) throw new Error(`${file}：行数变化`);
    if (!dry && r.out !== src) writeFileSync(file, r.out);
    console.log(`# ${file}：代码段 ${r.codeEdits} 处，行内 ${r.inlineEdits} 处，残留 ${r.residuals.length} 行`);
    for (const x of r.residuals) console.log(`  L${x.line}: ${x.text}`);
    total += r.residuals.length;
  }
  console.log(`残留合计 ${total} 行`);
}
