// ============================================================================
// type_terms —— 规范化类型项投影（命名统一 N1）
//
// 依据：docs/plan/backlog/naming_unification_proposal.md §4/§6.3（已拍板映射）与
// docs/plan/archive/naming_n1_type_term_baseline.md §3。把迁移面上的存储/引用构造
// 位点投影为与拼写无关的语义项：N1 基线由旧拼写 `*T` 投出 `heap(T)`，N2 起
// 由新拼写 `heap T` 投出同一项；N3 用 compareExports 对照 pre-naming-unification
// 基线。旧名 Handle<T> / Shared<T, M> 等不再特判——漏迁的旧写法按普通泛型
// 输出，在差分中暴露。旧拼写投影规则见 tag pre-naming-unification 版本。
//
// 构造器统一写 `ctor[params](inner)`；单元素圆括号视为分组（`(T)` 产成单元素
// TypeTuple，附录 A 注释“元组 / 分组”）。
// ============================================================================

import { NON_CHILD_KEYS } from "../core/ast.ts";
import type {
  ErrorSpec,
  ModuleFile,
  NewExpr,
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
  "TypeConstArg",
  "TypeArray",
  "TypeSlice",
  "TypeDyn",
  "TypeTuple",
  "TypeFn",
  "TypeResult",
]);


function ctor(name: string, params: readonly string[], inner: string): string {
  return params.length > 0 ? `${name}[${params.join(",")}](${inner})` : `${name}(${inner})`;
}

function refTerm(t: TypeRef): string {
  if (t.brand !== null) return ctor(t.ctor, [...t.params, `'${t.brand}`], typeTerm(t.inner));
  const params = t.params.filter((p) => p !== "readonly"); // readonly 是默认（提案 §4.2 规范形）
  let inner = t.inner;
  // shared Atomic<T> ≡ shared(atomic) T（规范形）
  if (t.ctor === "shared" && params.length === 0 && inner.kind === "TypeName" && inner.path.length === 1 && inner.path[0] === "Atomic" && inner.segArgs[0].length === 1) {
    params.push("atomic");
    inner = inner.segArgs[0][0];
  }
  return ctor(t.ctor, params, typeTerm(inner));
}

/** 段以 `::` 连接（N1 基线口径，冻结；表面统一以 `.` 连接的投影见 surface_terms） */
function nameTerm(t: TypeName): string {
  return t.path.map((seg, i) => (t.segArgs[i].length > 0 ? `${seg}<${t.segArgs[i].map(typeTerm).join(", ")}>` : seg)).join("::");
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
    case "TypeConstArg":
      return t.expr.kind === "LiteralExpr" ? t.expr.value : `const_expr`;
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
      return `fn(${t.params.map((p, i) => `${t.paramModes[i] !== null ? `${t.paramModes[i]} ` : ""}${typeTerm(p)}`).join(", ")}) -> ${returnTerm(t.ret)}`;
    case "TypeResult":
      return `${typeTerm(t.ok)} ! ${errorTerm(t.error)}`;
  }
}

// ---------------------------------------------------------------------------
// 位点收集
// ---------------------------------------------------------------------------

export interface TermSite {
  readonly line: number; // 段内行号（1-based）
  readonly term: string;
}

/**
 * 按源序收集位点：每个最外层类型表达式（不重复收其子类型）、堆分配（S4 起为
 * `new heap|gc` + 记录操作数，项名沿用 N1 的 `alloc`）、闭包轨道（`new heap fn` 为
 * heap 轨）。S4 后旧 Shared 工厂调用已不存在，不再收集。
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
      if (kind === "NewExpr") {
        const e = v as NewExpr;
        if ((e.head.ctor === "heap" || e.head.ctor === "gc") && e.operand.kind === "ConstructExpr" && e.operand.head.kind === "RecordHead") {
          sites.push({ line, term: `alloc ${e.head.ctor} ${nameTerm(e.operand.head.type)}` });
          walk(e.operand.init);
          return;
        }
        if ((e.head.ctor === "heap" || e.head.ctor === "gc") && e.operand.kind === "ClosureExpr") {
          sites.push({ line, term: `closure ${e.head.ctor}` });
          seen.add(e.operand);
          for (const [k, val] of Object.entries(e.operand)) if (!NON_CHILD_KEYS.has(k)) walk(val);
          return;
        }
      }
      if (kind === "ClosureExpr") sites.push({ line, term: "closure stack" });
    }
    for (const [k, val] of Object.entries(rec)) {
      if (NON_CHILD_KEYS.has(k)) continue;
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
