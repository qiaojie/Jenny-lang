// ============================================================================
// surface_terms —— 表面语义项导出（语言表面统一 S3 基线 / S4 差分）
//
// 依据：docs/plan/archive/surface_unification_migration_plan.md §4。把迁移面上的位点投影
// 为与拼写无关的语义项，分五条流 + 文件级 ABI 串：
//   type  最外层类型表达式（沿用 N1 typeTerm，路径段一律以 `.` 连接）
//   path  模块 / 导入声明、`::` 路径、点分链、记录字面量头、模式变体
//   new   分配字面量、工厂函数、arena / 句柄 / 栈分配、heap / gc 闭包
//   drop  `x.drop()` → drop(x)；`h.release()` → invalidate(h)
//   decl  val / var / for 绑定是否带类型标注
//   abi   具名错误的哈希输入串与 fnv1a_32 码值（core/04 §1 第 2 条）
// S3 用旧解析器导出基线（tag pre-surface-unification，旧侧投影规则见该 tag 版本）；
// S4 起本模块投影新 AST，path 流按名字解析分类（resolver），compareSurface 的迁移
// 模式做非对称路径等价与 ABI 串改写校验（S4 细化计划 §5）。
// ============================================================================

import { NON_CHILD_KEYS } from "../core/ast.ts";
import type { CallExpr, ConstructExpr, Expr, InitList, ModuleFile, NewExpr, TypeExpr, TypeName } from "./surface_ast.ts";
import { typeTerm } from "./type_terms.ts";
import { resolveModule, type PathKind, type ResolveResult } from "../resolve/resolver.ts";
import { coreNodeOf, coreOf } from "../core/lower.ts";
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
  "TypeConstArg",
  "TypeArray",
  "TypeSlice",
  "TypeDyn",
  "TypeTuple",
  "TypeFn",
  "TypeResult",
]);

const dotted = (s: string): string => s.split("::").join(".");
const typeTermText = (t: TypeExpr): string => dotted(typeTerm(t));
const pathOf = (t: TypeName): string => typeTermText(t);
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

/** resolver 分类 → path 流项名：字段链 chain、首段不可解析 unresolved、其余 path */
function pathTerm(kind: PathKind | undefined, chain: string): string {
  if (kind === undefined || kind === "field-chain") return `chain(${chain})`;
  if (kind === "unresolved") return `unresolved(${chain})`;
  return `path(${chain})`;
}

/**
 * 新 AST → 表面语义项（S4 起）。与 S3 旧侧投影（tag pre-surface-unification 版本）
 * 同名同序：NewExpr 按类型头投影为 new(...)，记录操作数带类型名，标量 / 数组构造不带；
 * DropStmt → drop(x)，零实参 .invalidate() → invalidate(h)；点分链按 resolver 分类。
 */
export function collectSurfaceSites(root: ModuleFile, resolution: ResolveResult): Streams {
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
      if (!NON_CHILD_KEYS.has(k)) walk(val);
    }
  };

  const walkInit = (init: InitList): void => {
    if (init.kind === "FieldInits") for (const f of init.items) walk(f.value);
    else if (init.kind === "PosInits") walk(init.items);
    else walk(init.value);
  };

  /** 处理一个节点；返回 true 表示已自行遍历子节点 */
  const visit = (kind: string, node: unknown): boolean => {
    if (TYPE_KINDS.has(kind)) {
      push("type", node, typeTermText(node as TypeExpr));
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
      case "FieldExpr": {
        const c = chainOf(node as Expr);
        if (c === null) return false;
        push("path", node, pathTerm(resolution.chains.get(coreNodeOf(node as object) as object), c));
        return true;
      }
      case "ConstructExpr": {
        const e = node as ConstructExpr;
        if (e.head.kind === "RecordHead") push("path", node, `record(${pathOf(e.head.type)})`);
        else if (e.head.kind === "ArrayHead") walk(e.head.len);
        walkInit(e.init);
        return true;
      }
      case "PatternVariant": {
        const p = node as { type: TypeName; tuple: unknown; record: unknown };
        push("path", node, `variant(${pathOf(p.type)})`);
        walk(p.tuple);
        walk(p.record);
        return true;
      }
      case "NewExpr":
        return visitNew(node as NewExpr);
      case "DropStmt": {
        const c = chainOf((node as { target: Expr }).target);
        push("drop", node, `drop(${c ?? "?"})`);
        return true;
      }
      case "AnnotatedStmt": {
        return false; // 穿透递归子节点（s.stmt）
      }
      case "CallExpr": {
        const e = node as CallExpr;
        if (e.args.length === 0 && e.callee.kind === "FieldExpr" && e.callee.name === "invalidate") {
          const recv = chainOf(e.callee.target);
          if (recv !== null) {
            push("drop", node, `invalidate(${recv})`);
            return true;
          }
        }
        return false;
      }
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
        const s = node as { item: string | null; itemPattern: unknown; second: string | null; iter: unknown; body: unknown; itemType: unknown; secondType: unknown };
        const head = s.itemPattern !== null ? "<PatternTuple>" : `${s.item ?? "_"}${s.second === null ? "" : `, ${s.second}`}`;
        push("decl", node, `for ${head}`);
        walk(s.itemPattern);
        walk(s.itemType);
        walk(s.secondType);
        walk(s.iter);
        walk(s.body);
        return true;
      }
      default:
        return false;
    }
  };

  const visitNew = (e: NewExpr): boolean => {
    const op = e.operand;
    walk(e.options);
    const h = e.head;
    const record = op.kind === "ConstructExpr" && op.head.kind === "RecordHead" ? { head: op.head, init: op.init } : null;
    if (h.ctor === "stack" && op.kind === "ConstructExpr" && op.head.kind === "ArrayHead") {
      push("new", e, `new(stack, []${typeTermText(op.head.elem)})`);
      walk(op.head.len);
      walkInit(op.init);
      return true;
    }
    if ((h.ctor === "heap" || h.ctor === "gc" || h.ctor === "arena") && record !== null) {
      push("new", e, `new(${h.ctor}, ${pathOf(record.head.type)})`);
      walkInit(record.init);
      return true;
    }
    if ((h.ctor === "heap" || h.ctor === "gc") && op.kind === "ClosureExpr") {
      push("new", e, `new(${h.ctor}, closure)`);
      seen.add(op);
      for (const [k, val] of Object.entries(op)) if (!NON_CHILD_KEYS.has(k)) walk(val);
      return true;
    }
    const params = h.params.length > 0 ? `[${h.params.join(",")}]` : "";
    push("new", e, `new(${h.ctor}${params})`);
    walk(op);
    return true;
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
  alloc_literal: /(?<!new )\b(?:heap|gc) [A-Z]\w*(?:<[^>]*>)? ?\{/g, // 不计新写法 new heap T {
  factory: /\bshared\.new\w*\(|\bhandle\.alloc\(|\bstack\.alloc\b|\b[a-z_]\w*\.alloc\(/g,
  heap_gc_closure: /(?<!new )\b(?:heap|gc) fn\[/g,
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
/** 解析一个文件的全部代码段（容错） */
export function parseFileSegments(src: string, file: string): { ast: ModuleFile; diagnostics: number; off: number; fenceKind: string }[] {
  const { segments } = extractSegments(src, file);
  return segments.map((seg) => {
    const lexed = lex(seg.code, file);
    const parsed = parseTokens(lexed.tokens, file);
    return { ast: parsed.file, diagnostics: lexed.diagnostics.length + parsed.diagnostics.length, off: seg.fenceKind === "jn" ? 0 : seg.lineOffset - 1, fenceKind: seg.fenceKind };
  });
}

/**
 * 单文件 → 表面语义项。名字解析以“本文件全部代码段 + 配对文件（.jn ↔ .jni）”为模块声明
 * 来源：规范 .md 的类型常声明在同文档另一段，seed 的错误类型声明在配对 .jni。
 */
export function exportFileSurface(src: string, file: string, paired: readonly ModuleFile[] = []): SurfaceFile {
  const segs = parseFileSegments(src, file);
  const asts = segs.map((x) => x.ast);
  const out = segs.map((seg, index) => {
    const others = [...asts.filter((a) => a !== seg.ast), ...paired];
    // resolver 读 Core，chains 以 Core 节点为键；本模块走 Surface，查表时经 coreNodeOf 换成对应的 Core 节点
    const raw = collectSurfaceSites(seg.ast, resolveModule(coreOf(seg.ast), others.map(coreOf)));
    const streams = Object.fromEntries(
      STREAMS.map((s) => [s, raw[s].map((x) => ({ line: x.line + seg.off, term: x.term }))]),
    ) as Streams;
    return { index, fenceKind: seg.fenceKind, diagnostics: seg.diagnostics, streams };
  });
  return { file, segments: out, abi: collectAbi(asts, "."), outside: file.endsWith(".md") ? countOutsideForms(src) : {} };
}

/** 迁移差分的附带统计（不算差异，列入报告） */
export interface MigrationNotes {
  /** 旧 `.` 链在新侧因首段为类型 / 模块而改判为 path */
  readonly reclassified: string[];
  /** 首段在可见作用域中不可解析（规范片段缺声明等），旧侧为 path 或 chain */
  readonly unresolved: string[];
}

/**
 * path 流的非对称等价（S4 细化计划 §5 第 1 条）：旧 `path(…)`（`::` 写法）在新侧必须是非字段类，
 * 落为 `chain(…)` 即差异；旧 `chain(…)` 可保持字段链，或因首段是类型 / 模块改判为 path。
 */
function pathEquivalence(b: string, c: string): "eq" | "reclass" | "unresolved" | "diff" {
  if (b === c) return "eq";
  const m = (t: string): [string, string] | null => {
    const x = /^(path|chain|unresolved)\((.*)\)$/.exec(t);
    return x === null ? null : [x[1], x[2]];
  };
  const bm = m(b);
  const cm = m(c);
  if (bm === null || cm === null || bm[1] !== cm[1]) return "diff";
  if (cm[0] === "unresolved") return "unresolved";
  if (bm[0] === "chain" && cm[0] === "path") return "reclass";
  return "diff";
}

/** 旧哈希输入串 → 迁移后的期望 `新串=新码值`（core/04 §1 第 2 条） */
export function migratedAbi(oldKey: string): string {
  const key = oldKey.split("::").join(".");
  return `${key}=${fnv1a32(key)}`;
}

/**
 * 逐文件、逐段、逐流比较；返回不一致清单（空 = 结构等价）。
 * migration 非空时启用迁移模式：path 流按非对称等价比较，ABI 串校验“`::` → `.`、码值重算”。
 */
export function compareSurface(baseline: SurfaceExport, current: SurfaceExport, migration?: MigrationNotes): string[] {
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
            else if (b[j].term !== c[j].term) {
              const eqv = migration !== undefined && s === "path" ? pathEquivalence(b[j].term, c[j].term) : "diff";
              if (eqv === "reclass") {
                migration!.reclassified.push(`${at} L${c[j].line} ${b[j].term} → ${c[j].term}`);
                continue;
              }
              if (eqv === "unresolved") {
                migration!.unresolved.push(`${at} L${c[j].line} ${b[j].term} → ${c[j].term}`);
                continue;
              }
              out.push(`${at}[${s}]：L${b[j].line} ${b[j].term} ≠ L${c[j].line} ${c[j].term}`);
            } else continue;
            break; // 序列错位后余项无意义
          }
        }
      });
    }
    const ba = bf.abi.map((a) => (migration !== undefined ? migratedAbi(a.key) : `${a.key}=${a.code}`)).join(" ");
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

/**
 * 补标注差分（表面统一 S5）：相对 S4 后基线只允许补类型标注——decl 流 `val x` → `val x: T`、
 * type 流在原序列中插入项（标注本身的类型位点）；path / new / drop 流、诊断数、ABI 串、
 * 围栏外盘点逐项相等。返回差异清单与补标注计数。
 */
export function compareAnnotationOnly(baseline: SurfaceExport, current: SurfaceExport): { diffs: string[]; annotated: number } {
  const diffs: string[] = [];
  let annotated = 0;
  const cur = new Map(current.files.map((f) => [f.file, f]));
  for (const bf of baseline.files) {
    const cf = cur.get(bf.file);
    if (cf === undefined) {
      diffs.push(`${bf.file}：当前导出缺少该文件`);
      continue;
    }
    cur.delete(bf.file);
    if (bf.segments.length !== cf.segments.length) {
      diffs.push(`${bf.file}：段数 ${bf.segments.length} → ${cf.segments.length}`);
    } else {
      bf.segments.forEach((bs, i) => {
        const cs = cf.segments[i];
        const at = `${bf.file}#${bs.index}`;
        if (bs.diagnostics !== cs.diagnostics) diffs.push(`${at}：诊断数 ${bs.diagnostics} → ${cs.diagnostics}`);
        for (const s of ["path", "new", "drop"] as const) {
          const b = bs.streams[s].map((x) => x.term).join(" | ");
          const c = cs.streams[s].map((x) => x.term).join(" | ");
          if (b !== c) diffs.push(`${at}[${s}]：流不等`);
        }
        const bd = bs.streams.decl;
        const cd = cs.streams.decl;
        if (bd.length !== cd.length) diffs.push(`${at}[decl]：绑定数 ${bd.length} → ${cd.length}`);
        else {
          bd.forEach((b, j) => {
            if (b.term === cd[j].term) return;
            if (`${b.term}: T` === cd[j].term) annotated++;
            else diffs.push(`${at}[decl]：L${b.line} ${b.term} ≠ L${cd[j].line} ${cd[j].term}`);
          });
        }
        // type 流：基线须是当前序列的子序列（只许插入）
        let k = 0;
        for (const t of cs.streams.type) if (k < bs.streams.type.length && t.term === bs.streams.type[k].term) k++;
        if (k !== bs.streams.type.length) diffs.push(`${at}[type]：基线项 L${bs.streams.type[k].line} ${bs.streams.type[k].term} 在当前序列中缺失或乱序`);
      });
    }
    const ba = bf.abi.map((a) => `${a.key}=${a.code}`).join(" ");
    const ca = cf.abi.map((a) => `${a.key}=${a.code}`).join(" ");
    if (ba !== ca) diffs.push(`${bf.file}[abi]：${ba} ≠ ${ca}`);
    for (const k of new Set([...Object.keys(bf.outside), ...Object.keys(cf.outside)])) {
      const b = bf.outside[k] ?? 0;
      const c = cf.outside[k] ?? 0;
      if (b !== c) diffs.push(`${bf.file}[outside]：${k} ${b} → ${c}`);
    }
  }
  for (const f of cur.keys()) diffs.push(`${f}：基线中没有该文件`);
  return { diffs, annotated };
}
