// ============================================================================
// type_terms —— 规范化类型项投影（命名统一 N1）
//
// 依据：docs/plan/naming_unification_proposal.md §4/§6.3（已拍板映射）与
// docs/plan/naming_n1_type_term_baseline.md §3。把迁移面上的存储/引用构造
// 位点投影为与拼写无关的语义项：`*T` 与 N2 后的 `heap T` 投到同一个
// `heap(T)`。N1 只识别现行旧拼写；N2 在同一模块补新拼写，N3 用
// compareExports 对照 pre-naming-unification 基线。
//
// 构造器统一写 `ctor[params](inner)`；单元素圆括号视为分组（承接
// `*(T?)` ≡ heap(?(T))，现行 parser 把 `(T)` 产成单元素 TypeTuple）。
// ============================================================================

import type {
  ErrorSpec,
  Expr,
  ModuleFile,
  ReturnSpec,
  TypeExpr,
  TypeName,
} from "./surface_ast.ts";

const TYPE_KINDS: ReadonlySet<string> = new Set([
  "TypeName",
  "TypeNullable",
  "TypeStar",
  "TypeCaret",
  "TypeArray",
  "TypeSlice",
  "TypeDyn",
  "TypeTuple",
  "TypeFn",
]);

/** Shared 的 Mode 实参 → 构造器参数；ReadOnly 是默认，规范形省略（提案 §4.2） */
const SHARED_MODES: Readonly<Record<string, string | null>> = {
  ReadOnly: null,
  Mutex: "mutex",
  RwLock: "rwlock",
  Atomic: "atomic",
};

/** Shared 工厂：现行名 → 已确认的迁移后名（提案 §6.3 A） */
const SHARED_FACTORIES: Readonly<Record<string, string>> = {
  new: "new",
  new_mutex: "new_mutex",
  new_rw: "new_rwlock",
  new_atomic: "new_atomic",
  lock_pair: "lock_pair",
  lock_all: "lock_all",
};

function ctor(name: string, params: readonly string[], inner: string): string {
  return params.length > 0 ? `${name}[${params.join(",")}](${inner})` : `${name}(${inner})`;
}

/** 单段、无投影的具名类型名；用于识别 Handle / Shared 等内建构造器 */
function bareName(t: TypeExpr): string | null {
  if (t.kind !== "TypeName" || t.path.length !== 1 || t.projection !== null) return null;
  return t.path[0];
}

function sharedTerm(name: string, args: readonly TypeExpr[]): string | null {
  const weak = name === "WeakShared";
  if (args.length < 1 || args.length > 2) return null;
  let inner = args[0];
  let mode: string | null = null;
  if (args.length === 2) {
    const m = bareName(args[1]);
    if (m === null || !(m in SHARED_MODES)) return null;
    mode = SHARED_MODES[m];
  } else if (inner.kind === "TypeName" && bareName(inner) === "Atomic" && inner.typeArgs.length === 1) {
    // Shared<Atomic<T>> ≡ Shared<T, Atomic>，规范形 shared[atomic](T)
    mode = "atomic";
    inner = inner.typeArgs[0];
  }
  const params = [...(mode !== null ? [mode] : []), ...(weak ? ["weak"] : [])];
  return ctor("shared", params, typeTerm(inner));
}

function nameTerm(t: TypeName): string {
  const name = bareName(t);
  if (name !== null && t.typeArgs.length === 1) {
    if (name === "Handle") return ctor("handle", [], typeTerm(t.typeArgs[0]));
    if (name === "BorrowGuard") return ctor("borrow", [], typeTerm(t.typeArgs[0]));
    if (name === "MutBorrowGuard") return ctor("borrow", ["mut"], typeTerm(t.typeArgs[0]));
  }
  if (name === "Shared" || name === "WeakShared") {
    const s = sharedTerm(name, t.typeArgs);
    if (s !== null) return s;
  }
  let s = t.path.join("::");
  if (t.typeArgs.length > 0) s += `<${t.typeArgs.map(typeTerm).join(", ")}>`;
  if (t.projection !== null) s += `.${t.projection}`;
  return s;
}

function errorTerm(e: ErrorSpec): string {
  switch (e.kind) {
    case "ErrorAny":
      return "AnyError";
    case "ErrorSingle":
      return nameTerm(e.target);
    case "ErrorUnion":
      return `(${e.targets.map(nameTerm).join(" | ")})`;
  }
}

export function returnTerm(r: ReturnSpec): string {
  return r.error === null ? typeTerm(r.type) : `${typeTerm(r.type)} ! ${errorTerm(r.error)}`;
}

/** 类型表达式 → 规范语义项（结构递归，与拼写无关） */
export function typeTerm(t: TypeExpr): string {
  switch (t.kind) {
    case "TypeName":
      return nameTerm(t);
    case "TypeNullable":
      return `?(${typeTerm(t.inner)})`;
    case "TypeStar":
      // 区域名不进语义项：*in(x) T 与新记号 arena T 对齐
      return ctor(t.arena !== null ? "arena" : "heap", [], typeTerm(t.inner));
    case "TypeCaret":
      return ctor("gc", t.weak ? ["weak"] : [], typeTerm(t.inner));
    case "TypeArray":
      return `[${t.len}]${typeTerm(t.elem)}`;
    case "TypeSlice":
      return `[]${typeTerm(t.elem)}`;
    case "TypeDyn": {
      const dyn = `dyn${t.mode === "mut" ? "[mut]" : ""} ${nameTerm(t.target)}`;
      if (t.mode === "*") return ctor("heap", [], dyn);
      if (t.mode === "^") return ctor("gc", [], dyn);
      return dyn;
    }
    case "TypeTuple":
      if (t.items.length === 1) return typeTerm(t.items[0]);
      return `(${t.items.map(typeTerm).join(", ")})`;
    case "TypeFn": {
      const fn = `fn(${t.params.map(typeTerm).join(", ")}) -> ${returnTerm(t.ret)}`;
      if (t.track === "*") return ctor("heap", [], fn);
      if (t.track === "^") return ctor("gc", [], fn);
      return fn;
    }
  }
}

// ---------------------------------------------------------------------------
// 位点收集
// ---------------------------------------------------------------------------

export interface TermSite {
  readonly line: number; // 段内行号（1-based）
  readonly term: string;
}

function trackName(track: "*" | "^" | null, arena: string | null): string {
  if (arena !== null) return "arena";
  if (track === "*") return "heap";
  if (track === "^") return "gc";
  return "stack";
}

function factoryName(e: Expr): string | null {
  if (e.kind !== "CallExpr" || e.callee.kind !== "FieldExpr") return null;
  const target = e.callee.target;
  if (target.kind !== "IdentExpr" || target.name !== "Shared") return null;
  const mapped = SHARED_FACTORIES[e.callee.name];
  return mapped === undefined ? null : `shared.${mapped}`;
}

/**
 * 按源序收集位点：每个最外层类型表达式（不重复收其子类型）、分配字面量、
 * 闭包轨道、Shared 工厂调用。遍历顺序 = AST 字段构造顺序，新旧两侧同形即同序。
 */
export function collectTermSites(root: ModuleFile): TermSite[] {
  const sites: TermSite[] = [];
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
      const line = (rec.span as { startLine: number }).startLine;
      if (TYPE_KINDS.has(kind)) {
        sites.push({ line, term: typeTerm(v as TypeExpr) });
        return;
      }
      if (kind === "AllocLiteralExpr") {
        const e = v as { track: "*" | "^"; arena: string | null; type: TypeName; fields: unknown };
        sites.push({ line, term: `alloc ${trackName(e.track, e.arena)} ${nameTerm(e.type)}` });
        walk(e.fields);
        return;
      }
      if (kind === "ClosureExpr") {
        const e = v as { track: "*" | "^" | null; arena: string | null };
        sites.push({ line, term: `closure ${trackName(e.track, e.arena)}` });
      }
      const f = factoryName(v as Expr);
      if (f !== null) sites.push({ line, term: `factory ${f}` });
    }
    for (const [k, val] of Object.entries(rec)) {
      if (k === "span") continue;
      walk(val);
    }
  };
  walk(root);
  return sites;
}

// ---------------------------------------------------------------------------
// 导出与比较
// ---------------------------------------------------------------------------

export interface SegmentExport {
  readonly index: number;
  readonly fenceKind: string;
  readonly diagnostics: number;
  readonly sites: readonly { readonly line: number; readonly term: string }[]; // line = 原文件行号
}

export interface FileExport {
  readonly file: string; // 相对仓库根
  readonly segments: readonly SegmentExport[];
}

export interface TermExport {
  readonly files: readonly FileExport[];
}

/** 逐文件、逐段比较诊断数与项序列；返回不一致清单（空 = 结构等价） */
export function compareExports(baseline: TermExport, current: TermExport): string[] {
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
      continue;
    }
    bf.segments.forEach((bs, i) => {
      const cs = cf.segments[i];
      const at = `${bf.file}#${bs.index}`;
      if (bs.diagnostics !== cs.diagnostics) out.push(`${at}：诊断数 ${bs.diagnostics} → ${cs.diagnostics}`);
      const n = Math.max(bs.sites.length, cs.sites.length);
      for (let j = 0; j < n; j++) {
        const b = bs.sites[j];
        const c = cs.sites[j];
        if (b === undefined) out.push(`${at}：多出位点 L${c.line} ${c.term}`);
        else if (c === undefined) out.push(`${at}：缺少位点 L${b.line} ${b.term}`);
        else if (b.term !== c.term) out.push(`${at}：L${b.line} ${b.term} ≠ L${c.line} ${c.term}`);
        if (b === undefined || c === undefined || b.term !== c.term) break; // 序列错位后余项无意义
      }
    });
  }
  for (const f of cur.keys()) out.push(`${f}：基线中没有该文件`);
  return out;
}
