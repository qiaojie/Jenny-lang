// ============================================================================
// type_terms —— 规范化类型项投影（命名统一 N1）
//
// 依据：docs/plan/naming_unification_proposal.md §4/§6.3（已拍板映射）与
// docs/plan/naming_n1_type_term_baseline.md §3。把迁移面上的存储/引用构造
// 位点投影为与拼写无关的语义项：N1 基线由旧拼写 `*T` 投出 `heap(T)`，N2 起
// 由新拼写 `heap T` 投出同一项；N3 用 compareExports 对照 pre-naming-unification
// 基线。旧名 Handle<T> / Shared<T, M> 等不再特判——漏迁的旧写法按普通泛型
// 输出，在差分中暴露。旧拼写投影规则见 tag pre-naming-unification 版本。
//
// 构造器统一写 `ctor[params](inner)`；单元素圆括号视为分组（`(T)` 产成单元素
// TypeTuple，附录 A 注释“元组 / 分组”）。
// ============================================================================

import type {
  ErrorSpec,
  Expr,
  ModuleFile,
  ReturnSpec,
  TypeExpr,
  TypeName,
  TypeRef,
} from "./surface_ast.ts";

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

/** Shared 工厂（提案 §6.3 定稿名） */
const SHARED_FACTORIES: ReadonlySet<string> = new Set(["new", "new_mutex", "new_rwlock", "new_atomic", "lock_pair", "lock_all"]);

function ctor(name: string, params: readonly string[], inner: string): string {
  return params.length > 0 ? `${name}[${params.join(",")}](${inner})` : `${name}(${inner})`;
}

function refTerm(t: TypeRef): string {
  if (t.brand !== null) return ctor(t.ctor, [`'${t.brand}`], typeTerm(t.inner));
  const params = t.params.filter((p) => p !== "readonly"); // readonly 是默认（提案 §4.2 规范形）
  let inner = t.inner;
  // shared Atomic<T> ≡ shared(atomic) T（规范形）
  if (t.ctor === "shared" && params.length === 0 && inner.kind === "TypeName" && inner.path.length === 1 && inner.path[0] === "Atomic" && inner.typeArgs.length === 1) {
    params.push("atomic");
    inner = inner.typeArgs[0];
  }
  return ctor(t.ctor, params, typeTerm(inner));
}

function nameTerm(t: TypeName): string {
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
    case "TypeRef":
      return refTerm(t);
    case "TypeBrand":
      return `'${t.name}`;
    case "TypeArray":
      return `[${t.len}]${typeTerm(t.elem)}`;
    case "TypeSlice":
      return `[]${typeTerm(t.elem)}`;
    case "TypeDyn":
      return `dyn${t.mode === "mut" ? "[mut]" : ""} ${nameTerm(t.target)}`;
    case "TypeTuple":
      if (t.items.length === 1) return typeTerm(t.items[0]);
      return `(${t.items.map(typeTerm).join(", ")})`;
    case "TypeFn":
      return `fn(${t.params.map(typeTerm).join(", ")}) -> ${returnTerm(t.ret)}`;
  }
}

// ---------------------------------------------------------------------------
// 位点收集
// ---------------------------------------------------------------------------

export interface TermSite {
  readonly line: number; // 段内行号（1-based）
  readonly term: string;
}

function trackName(track: "heap" | "gc" | null): string {
  return track ?? "stack";
}

function factoryName(e: Expr): string | null {
  if (e.kind !== "CallExpr" || e.callee.kind !== "FieldExpr") return null;
  const target = e.callee.target;
  if (target.kind !== "IdentExpr" || target.name !== "shared") return null;
  return SHARED_FACTORIES.has(e.callee.name) ? `shared.${e.callee.name}` : null;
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
        const e = v as { track: "heap" | "gc"; type: TypeName; fields: unknown };
        sites.push({ line, term: `alloc ${trackName(e.track)} ${nameTerm(e.type)}` });
        walk(e.fields);
        return;
      }
      if (kind === "ClosureExpr") {
        const e = v as { track: "heap" | "gc" | null };
        sites.push({ line, term: `closure ${trackName(e.track)}` });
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
