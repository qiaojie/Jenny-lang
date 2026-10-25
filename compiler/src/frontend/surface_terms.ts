// ============================================================================
// surface_terms —— 表面语义项导出（语言表面统一 S3 基线）
//
// 依据：docs/plan/surface_unification_migration_plan.md §4。把迁移面上的位点投影
// 为与拼写无关的语义项，分五条流 + 文件级 ABI 串：
//   type  最外层类型表达式（沿用 N1 typeTerm，路径段一律以 `.` 连接）
//   path  模块 / 导入声明、`::` 路径、点分链、记录字面量头、模式变体
//   new   分配字面量、工厂函数、arena / 句柄 / 栈分配、heap / gc 闭包
//   drop  `x.drop()` → drop(x)；`h.release()` → invalidate(h)
//   decl  val / var / for 绑定是否带类型标注
//   abi   具名错误的哈希输入串与 fnv1a_32 码值（core/04 §1 第 2 条）
// S3 用旧解析器导出基线（tag pre-surface-unification）；S4 切换后由新文法投出
// 同一组项，再做结构差分。旧写法 `stack.alloc<T>(n)` 在旧文法中被解析为比较式
// `(stack.alloc < T) > (n)`（附录 B.2 第 6 条缺口），按该形状识别。
// ============================================================================

import type { CallExpr, Expr, ModuleFile, TypeExpr, TypeName } from "./surface_ast.ts";
import { typeTerm } from "./type_terms.ts";
import { extractSegments } from "./fence_extractor.ts";
import { lex } from "./lexer.ts";
import { parseTokens } from "./rd_parser.ts";

export const STREAMS = ["type", "path", "new", "drop", "decl"] as const;
export type StreamName = (typeof STREAMS)[number];

export interface Site {
  readonly line: number;
  readonly term: string;
}

export type Streams = Record<StreamName, Site[]>;

const TYPE_KINDS: ReadonlySet<string> = new Set([
  "TypeName",
  "TypeNullable",
  "TypeRef",
  "TypeBrand",
  "TypeArray",
  "TypeSlice",
  "TypeDyn",
  "TypeTuple",
  "TypeFn",
]);

/** 旧 Shared 工厂 → new 类型头参数（new_rw 为 N2 前旧名） */
const SHARED_FACTORY_MODE: Readonly<Record<string, string>> = {
  new: "",
  new_mutex: "mutex",
  new_rwlock: "rwlock",
  new_rw: "rwlock",
  new_atomic: "atomic",
};

const dotted = (s: string): string => s.split("::").join(".");
const typeOf = (t: TypeExpr): string => dotted(typeTerm(t));
const pathOf = (t: TypeName): string => typeOf(t);
const lineOf = (n: unknown): number => (n as { span: { startLine: number } }).span.startLine;

/** 以标识符或 self 为根的纯点分链 → `a.b.c`；否则 null */
function chainOf(e: Expr): string | null {
  if (e.kind === "IdentExpr") return e.name;
  if (e.kind === "SelfExpr") return "self";
  if (e.kind === "FieldExpr") {
    const head = chainOf(e.target);
    return head === null ? null : `${head}.${e.name}`;
  }
  return null;
}

/** 方法调用 `<ident>.<name>(args)` 的接收者名与方法名 */
function methodCall(e: CallExpr): { recv: string; name: string } | null {
  if (e.callee.kind !== "FieldExpr") return null;
  const recv = chainOf(e.callee.target);
  return recv === null ? null : { recv, name: e.callee.name };
}

/** 旧文法把 `stack.alloc<T>(n)` 解析成 `(stack.alloc < T) > (n)` */
function oldStackAlloc(e: Expr): string | null {
  if (e.kind !== "BinaryExpr" || e.op !== ">") return null;
  const l = e.left;
  if (l.kind !== "BinaryExpr" || l.op !== "<") return null;
  if (l.left.kind !== "FieldExpr" || chainOf(l.left) !== "stack.alloc") return null;
  return l.right.kind === "IdentExpr" ? l.right.name : "?";
}

export function collectSurfaceSites(root: ModuleFile): Streams {
  const streams: Streams = { type: [], path: [], new: [], drop: [], decl: [] };
  const push = (s: StreamName, node: unknown, term: string): void => {
    streams[s].push({ line: lineOf(node), term });
  };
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
    if (typeof kind === "string" && rec.span !== undefined && visit(kind, v)) return;
    for (const [k, val] of Object.entries(rec)) {
      if (k !== "span") walk(val);
    }
  };

  /** 处理一个节点；返回 true 表示已自行遍历子节点 */
  const visit = (kind: string, node: unknown): boolean => {
    if (TYPE_KINDS.has(kind)) {
      push("type", node, typeOf(node as TypeExpr));
      return true;
    }
    switch (kind) {
      case "ModuleDecl": {
        push("path", node, `module(${(node as { path: string[] }).path.join(".")})`);
        return true;
      }
      case "ImportDecl": {
        const d = node as { path: string[]; names: string[] | null };
        push("path", node, `import(${d.path.join(".")}${d.names === null ? "" : `.{${d.names.join(",")}}`})`);
        return true;
      }
      case "PathExpr": {
        push("path", node, `path(${(node as { path: string[] }).path.join(".")})`);
        return true;
      }
      case "FieldExpr": {
        const c = chainOf(node as Expr);
        if (c === null) return false;
        push("path", node, `chain(${c})`);
        return true;
      }
      case "StructInitExpr": {
        const e = node as { type: TypeName; fields: unknown };
        push("path", node, `record(${pathOf(e.type)})`);
        walk(e.fields);
        return true;
      }
      case "PatternVariant": {
        const p = node as { type: TypeName; tuple: unknown; record: unknown };
        push("path", node, `variant(${pathOf(p.type)})`);
        walk(p.tuple);
        walk(p.record);
        return true;
      }
      case "AllocLiteralExpr": {
        const e = node as { track: string; type: TypeName; fields: unknown };
        push("new", node, `new(${e.track}, ${pathOf(e.type)})`);
        walk(e.fields);
        return true;
      }
      case "ClosureExpr": {
        const e = node as { track: string | null };
        if (e.track !== null) push("new", node, `new(${e.track}, closure)`);
        return false;
      }
      case "BinaryExpr": {
        const elem = oldStackAlloc(node as Expr);
        if (elem === null) return false;
        push("new", node, `new(stack, []${elem})`);
        walk(((node as { right: unknown }).right));
        return true;
      }
      case "CallExpr":
        return visitCall(node as CallExpr);
      case "ValStmt": {
        const s = node as { pattern: { kind: string; name?: string }; typeAnn: unknown; value: unknown };
        const name = s.pattern.kind === "PatternBinding" ? s.pattern.name : `<${s.pattern.kind}>`;
        push("decl", node, `val ${name}${s.typeAnn === null ? "" : ": T"}`);
        walk(s.typeAnn);
        walk(s.value);
        return true;
      }
      case "VarStmt": {
        const s = node as { name: string; typeAnn: unknown; value: unknown };
        push("decl", node, `var ${s.name}${s.typeAnn === null ? "" : ": T"}`);
        walk(s.typeAnn);
        walk(s.value);
        return true;
      }
      case "ForStmt": {
        const s = node as { item: string; second: string | null };
        push("decl", node, `for ${s.item}${s.second === null ? "" : `, ${s.second}`}`);
        return false;
      }
      default:
        return false;
    }
  };

  const visitCall = (e: CallExpr): boolean => {
    const m = methodCall(e);
    if (m === null) return false;
    const args = e.args;
    if (m.recv === "shared" && m.name in SHARED_FACTORY_MODE) {
      const mode = SHARED_FACTORY_MODE[m.name];
      push("new", e, `new(shared${mode === "" ? "" : `[${mode}]`})`);
      walk(args);
      return true;
    }
    if (m.recv === "handle" && m.name === "alloc") {
      push("new", e, "new(handle)");
      walk(args);
      return true;
    }
    if (m.name === "alloc" && args.length === 1 && args[0].value.kind === "StructInitExpr") {
      const init = args[0].value as { type: TypeName; fields: unknown };
      push("new", e, `new(arena, ${pathOf(init.type)})`);
      walk(init.fields);
      return true;
    }
    if (args.length === 0 && (m.name === "drop" || m.name === "release")) {
      push("drop", e, `${m.name === "drop" ? "drop" : "invalidate"}(${m.recv})`);
      return true;
    }
    return false;
  };

  walk(root);
  return streams;
}

// ---------------------------------------------------------------------------
// ABI 串
// ---------------------------------------------------------------------------

/** FNV-1a 32 位（UTF-8 字节），返回 8 位小写十六进制 */
export function fnv1a32(s: string): string {
  let h = 0x811c9dc5;
  for (const b of new TextEncoder().encode(s)) {
    h ^= b;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

export interface AbiEntry {
  readonly key: string; // 哈希输入串，如 "net::http::NetError"
  readonly code: string; // fnv1a32(key)
}

/** 文件级：模块路径取首个 ModuleDecl（无则 `?`），按给定分隔符拼接具名错误 */
export function collectAbi(files: readonly ModuleFile[], sep: "::" | "."): AbiEntry[] {
  const mod = files.find((f) => f.module !== null)?.module?.path ?? ["?"];
  const out: AbiEntry[] = [];
  for (const f of files) {
    for (const d of f.items) {
      if (d.kind !== "ErrorDecl") continue;
      const key = [...mod, d.name].join(sep);
      out.push({ key, code: fnv1a32(key) });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// 围栏外旧写法盘点（.md 正文、表格、行内代码与非 jenny 围栏）
// 结构差分只覆盖 jenny 围栏；规范中多数旧写法写在正文行内代码里，S4 以本盘点
// 对账：迁移后各类计数归零，或逐条登记理由（史证语境、他语言写法等）。
// ---------------------------------------------------------------------------

export const OLD_FORMS: Readonly<Record<string, RegExp>> = {
  coloncolon: /::/g,
  alloc_literal: /\b(?:heap|gc) [A-Z]\w*(?:<[^>]*>)? ?\{/g,
  factory: /\bshared\.new\w*\(|\bhandle\.alloc\(|\bstack\.alloc\b|\b[a-z_]\w*\.alloc\(/g,
  heap_gc_closure: /\b(?:heap|gc) fn\[/g,
  drop_call: /\.drop\(\)/g,
  release_call: /\.release\(\)/g,
  repeat_init: /\[[^\]\[;]+; *\w+\]/g,
};

/** 统计 jenny 围栏之外各类旧写法出现次数（只计非零类别） */
export function countOutsideForms(src: string): Record<string, number> {
  const counts: Record<string, number> = {};
  let fence: string | null = null;
  for (const line of src.split("\n")) {
    const m = /^\s*```(\w*)/.exec(line);
    if (m) {
      fence = fence === null ? m[1] || "plain" : null;
      continue;
    }
    if (fence !== null && fence.startsWith("jenny")) continue;
    for (const [k, re] of Object.entries(OLD_FORMS)) {
      const n = line.match(re)?.length ?? 0;
      if (n > 0) counts[k] = (counts[k] ?? 0) + n;
    }
  }
  return counts;
}

// ---------------------------------------------------------------------------
// 导出与比较
// ---------------------------------------------------------------------------

export interface SurfaceSegment {
  readonly index: number;
  readonly fenceKind: string;
  readonly diagnostics: number;
  readonly streams: Streams; // line = 原文件行号
}

export interface SurfaceFile {
  readonly file: string;
  readonly segments: readonly SurfaceSegment[];
  readonly abi: readonly AbiEntry[];
  readonly outside: Readonly<Record<string, number>>; // 仅 .md；其余为空
}

export interface SurfaceExport {
  readonly files: readonly SurfaceFile[];
}

/** 单文件 → 表面语义项（容错：带诊断的段照样导出恢复后的 AST，并记诊断数） */
export function exportFileSurface(src: string, file: string): SurfaceFile {
  const { segments } = extractSegments(src, file);
  const asts: ModuleFile[] = [];
  const out = segments.map((seg, index) => {
    const lexed = lex(seg.code, file);
    const parsed = parseTokens(lexed.tokens, file);
    asts.push(parsed.file);
    const off = seg.fenceKind === "jn" ? 0 : seg.lineOffset - 1;
    const raw = collectSurfaceSites(parsed.file);
    const streams = Object.fromEntries(
      STREAMS.map((s) => [s, raw[s].map((x) => ({ line: x.line + off, term: x.term }))]),
    ) as Streams;
    return { index, fenceKind: seg.fenceKind, diagnostics: lexed.diagnostics.length + parsed.diagnostics.length, streams };
  });
  return { file, segments: out, abi: collectAbi(asts, "::"), outside: file.endsWith(".md") ? countOutsideForms(src) : {} };
}

/** 逐文件、逐段、逐流比较；返回不一致清单（空 = 结构等价） */
export function compareSurface(baseline: SurfaceExport, current: SurfaceExport): string[] {
  const out: string[] = [];
  const cur = new Map(current.files.map((f) => [f.file, f]));
  for (const bf of baseline.files) {
    const cf = cur.get(bf.file);
    if (cf === undefined) {
      out.push(`${bf.file}：当前导出缺少该文件`);
      continue;
    }
    cur.delete(bf.file);
    if (bf.segments.length !== cf.segments.length) {
      out.push(`${bf.file}：段数 ${bf.segments.length} → ${cf.segments.length}（迁移不得增删代码块）`);
    } else {
      bf.segments.forEach((bs, i) => {
        const cs = cf.segments[i];
        const at = `${bf.file}#${bs.index}`;
        if (bs.diagnostics !== cs.diagnostics) out.push(`${at}：诊断数 ${bs.diagnostics} → ${cs.diagnostics}`);
        for (const s of STREAMS) {
          const b = bs.streams[s];
          const c = cs.streams[s];
          for (let j = 0; j < Math.max(b.length, c.length); j++) {
            if (b[j] === undefined) out.push(`${at}[${s}]：多出 L${c[j].line} ${c[j].term}`);
            else if (c[j] === undefined) out.push(`${at}[${s}]：缺少 L${b[j].line} ${b[j].term}`);
            else if (b[j].term !== c[j].term) out.push(`${at}[${s}]：L${b[j].line} ${b[j].term} ≠ L${c[j].line} ${c[j].term}`);
            else continue;
            break; // 序列错位后余项无意义
          }
        }
      });
    }
    const ba = bf.abi.map((a) => `${a.key}=${a.code}`).join(" ");
    const ca = cf.abi.map((a) => `${a.key}=${a.code}`).join(" ");
    if (ba !== ca) out.push(`${bf.file}[abi]：${ba} ≠ ${ca}`);
    for (const k of new Set([...Object.keys(bf.outside), ...Object.keys(cf.outside)])) {
      const b = bf.outside[k] ?? 0;
      const c = cf.outside[k] ?? 0;
      if (b !== c) out.push(`${bf.file}[outside]：${k} ${b} → ${c}`);
    }
  }
  for (const f of cur.keys()) out.push(`${f}：基线中没有该文件`);
  return out;
}
