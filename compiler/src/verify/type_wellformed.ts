// ============================================================================
// type_wellformed —— 存储/引用构造器的结构良构检查（命名统一 N2.5）
// 依据：next/00 §1.7；docs/plan/archive/naming_n25_wellformed_plan.md。
// 引用构造器的直接内层为 `T?` 不在这里：它是错误 E0304 / E0305（next/00 §1.7.1 第 1 条，台账 D25），由 decl_check 报；
// 原 W0301 警告随之退役。
// 只看类型 AST 本身：不解析具名类型定义，不推导 Send / ContainsManaged
// （shared 前提与 heap gc T 的追踪限制归 C3 之后的类型检查器）。
// W 开头的码是结构化警告，CLI 不计入退出码。
// ============================================================================

import { NON_CHILD_KEYS } from "../core/ast.ts";
import type { SourceSpan } from "../frontend/span.ts";
import type { ErrorSpec, ModuleFile, TypeExpr } from "../core/ast.ts";
import type { SemaDiagnostic } from "./ownership_checker.ts";
import { DEFERRED_ERRORS, DEFERRED_HOSTS } from "./predicates.ts";

export const E0301 = "E0301_REDUNDANT_HANDLE_NULLABLE";
export const E0302 = "E0302_NULLABLE_DYN";
export const E0303 = "E0303_BRAND_OUTSIDE_BUMPARENA";
export const E0323 = "E0323_ARENA_MUT_NON_TRIVIAL";
export const E0331 = "E0331_REDUNDANT_ARENA_NULLABLE";
export const E0109 = "E0109_DEFERRED_FEATURE_NOT_IN_MVP";
export const W0302 = "W0302_NONCANONICAL_SHARED";

// 台账 D113：封闭表，`diag` 的码限定为表里的键（报了没登记的码是 tsc 错误），与 decl_check 的 FIX 同做法
const FIX = {
  [E0109]: "该延迟域属主类型随对应 vNext 卷回归；MVP 内的共享/同步需求暂以 heap T 与值语义表达。",
  [E0301]: "handle T 已内建 null（idx = -1），去掉 ?：写 handle T；要指向可空值经具名 struct 字段表达。",
  [E0302]: "trait 对象不定长，不能放进 Option。可空的堆上多态写 heap? dyn P（或 gc? dyn P）。",
  [E0303]: "品牌实参 'a 只能写在 BumpArena<'a> 与 arena('a) T 里；其余位置去掉品牌。",
  [E0323]: "arena str 恒为只读（next/04 §6.5）：去掉 mut 写 arena str；需要可变文本请用外部 String 或重新分配。",
  [E0331]: "不带品牌的 arena 指针（arena T / arena []T / arena(mut) []T / arena str）已内建 null（next/04 §4.1），去掉 ?；带品牌的可空指针才写 arena('a)? T。",
  [W0302]: "写规范形：shared(readonly) T 写成 shared T，shared Atomic<T> 写成 shared(atomic) T。",
} as const satisfies Record<string, string>;

const TYPE_KINDS: ReadonlySet<string> = new Set([
  "TypeName", "TypeNullable", "TypeRef", "TypeBrand", "TypeArray", "TypeSlice", "TypeDyn", "TypeTuple", "TypeFn", "TypeResult",
]);

function diag(out: SemaDiagnostic[], code: keyof typeof FIX, message: string, span: SourceSpan): void {
  out.push({ code, message, fixRecipe: FIX[code], span });
}

/** 错误规格里的类型名（`! E`、`! (E1 | E2)`）与类型位置同样检查 */
function checkErrorSpec(err: ErrorSpec | null, out: SemaDiagnostic[], localTypes: ReadonlySet<string>): void {
  if (err === null) return;
  if (err.kind === "ErrorSingle") checkType(err.target, out, false, localTypes);
  else if (err.kind === "ErrorUnion") for (const x of err.targets) checkType(x, out, false, localTypes);
}

/** 递归检查一棵类型树；brandOk = 当前节点处在 BumpArena<...> 的实参位；localTypes = 本模块声明的类型名（延迟属主名被本地声明遮蔽时不门禁） */
function checkType(t: TypeExpr, out: SemaDiagnostic[], brandOk: boolean, localTypes: ReadonlySet<string>): void {
  switch (t.kind) {
    case "TypeBrand":
      if (!brandOk) diag(out, E0303, `品牌实参 '${t.name} 不在 BumpArena<'a> 位置`, t.span);
      return;
    case "TypeNullable":
      // P20-R1：只有弱柄 `handle? T` 冗余（弱柄自身已含 null）；`handle(own)? T` 是合法的可空主柄（复用 idx = u32::MAX 空位）
      if (t.inner.kind === "TypeRef" && t.inner.ctor === "handle" && !t.inner.params.includes("own")) {
        diag(out, E0301, "handle? T 叠加了冗余的可空：弱柄自身已含 null", t.span);
      }
      // next/04 §4.1（S2.3-1a）：不带品牌的 `arena? T` / `arena? []T` / `arena(mut)? []T` / `arena? str` 冗余，报 E0331
      if (t.inner.kind === "TypeRef" && t.inner.ctor === "arena" && t.inner.brand === null) {
        diag(out, E0331, "不带品牌的 arena 指针已内建 null，再叠加 `?` 冗余（next/04 §4.1）", t.span);
      }
      if (t.inner.kind === "TypeDyn") diag(out, E0302, "dyn 对象不能作 Option 载荷", t.span);
      checkType(t.inner, out, false, localTypes);
      return;
    case "TypeRef":
      if (t.ctor === "arena" && t.params.includes("mut") && t.inner.kind === "TypeName" && t.inner.path.length === 1 && t.inner.path[0] === "str") {
        diag(out, E0323, "`arena(mut) str` 不合法：`arena str` 恒只读（next/04 §4.2、§6.5）", t.span);
      }
      if (t.ctor === "shared") {
        const atomicInner =
          t.params.length === 0 && t.inner.kind === "TypeName" && t.inner.path.length === 1 &&
          t.inner.path[0] === "Atomic" && t.inner.segArgs[0].length === 1;
        if (t.params.includes("readonly") || atomicInner) diag(out, W0302, "shared 类型未写成规范形", t.span);
      }
      checkType(t.inner, out, false, localTypes);
      return;
    case "TypeName": {
      // S2.1b-3 二次复验 R-M2：延迟域属主类型名（FiberLocal/ThreadLocal/锁族……）在类型位出现即门禁域——
      // 产生式门禁只能拦语法节点，拦不到具名类型，此处补发真实 E0109（本地声明的同名类型不拦）
      const head = t.path[t.path.length - 1] ?? "";
      // R3-M1：只有单段裸名才可能解析到内建延迟属主；`foo.bar.Channel` 是具名导入路径不归内建
      if (t.path.length === 1 && DEFERRED_HOSTS.has(head) && !localTypes.has(head)) {
        diag(out, E0109, `延迟域属主类型 \`${head}\` 未放开（随对应 vNext 卷回归）`, t.span);
      }
      // 延迟域内建错误名（HandleError / ArenaError / ChannelError / SyncError / TaskError）同口径（台账 T4-M1）：名字解析认识它们，
      // 所以不报未声明，那么类型位出现就必须由这里门禁，否则门禁内零诊断放行
      // 变体模式的头 `HandleError.Invalid` 是两段路径，属主在首段
      const errHead = t.path.length === 1 ? head : t.path.length === 2 ? t.path[0]! : "";
      if (DEFERRED_ERRORS.has(errHead) && !localTypes.has(errHead)) {
        diag(out, E0109, `延迟域内建错误类型 \`${errHead}\` 未放开（随对应 vNext 卷回归）`, t.span);
      }
      // 品牌实参只许出现在 BumpArena 段的实参位（每段各自判定）
      t.segArgs.forEach((args, i) => {
        for (const a of args) checkType(a, out, t.path[i] === "BumpArena", localTypes);
      });
      return;
    }
    case "TypeArray":
    case "TypeSlice":
      checkType(t.elem, out, false, localTypes);
      return;
    case "TypeTuple":
      for (const i of t.items) checkType(i, out, false, localTypes);
      return;
    case "TypeFn":
      for (const p of t.params) checkType(p, out, false, localTypes);
      checkType(t.ret.type, out, false, localTypes);
      checkErrorSpec(t.ret.error, out, localTypes);
      return;
    case "TypeResult":
      checkType(t.ok, out, false, localTypes);
      checkErrorSpec(t.error, out, localTypes);
      return;
    case "TypeDyn":
    case "TypeConstArg":
      return;
  }
}

/** 收集模块里每棵最外层类型树并检查（子类型由 checkType 递归，不重复收集）。allowVnext 与前端 --allow-vnext 同义：抑制 E0109 门禁码输出跑语义 */
export function checkTypeWellformed(file: ModuleFile, allowVnext = false): SemaDiagnostic[] {
  const out: SemaDiagnostic[] = [];
  // 本模块声明的类型名：用户类型若与延迟属主同名（`struct Fiber`、`struct Channel`），其使用归用户类型不门禁
  const localTypes = new Set<string>();
  for (const d of file.items) {
    if (
      d.kind === "StructDecl" || d.kind === "EnumDecl" || d.kind === "ErrorDecl" ||
      d.kind === "TraitDecl" || d.kind === "TypeAliasDecl"
    ) {
      localTypes.add(d.name);
    }
  }
  // R3-M1：导入名（`import foo.bar.{Channel}` / 模块别名 / `import c "..." as X`）同样遮蔽延迟属主名——
  // 只有既非本地声明、又未导入、也非类型形参的裸名才按内建延迟属主门禁
  const importedNames = new Set<string>();
  for (const d of file.items) {
    if (d.kind === "ImportDecl") {
      if (d.path.length > 0) importedNames.add(d.path[d.path.length - 1]!);
      for (const n of d.names ?? []) importedNames.add(n);
    }
    if (d.kind === "ImportCDecl") importedNames.add(d.alias);
  }
  // 顶层声明子树内的全部类型形参名（嵌套 fn/impl 的形参一并收进该声明的作用域豁免）
  const collectTypeParams = (v: unknown, into: Set<string>): void => {
    if (v === null || typeof v !== "object") return;
    if (Array.isArray(v)) {
      for (const item of v) collectTypeParams(item, into);
      return;
    }
    const rec = v as Record<string, unknown>;
    if (rec.kind === "TypeParam" && typeof rec.name === "string") {
      into.add(rec.name);
      return;
    }
    for (const [k, val] of Object.entries(rec)) {
      if (!NON_CHILD_KEYS.has(k)) collectTypeParams(val, into);
    }
  };
  const seen = new Set<object>();
  const walk = (v: unknown, exempt: ReadonlySet<string>): void => {
    if (v === null || typeof v !== "object" || seen.has(v)) return;
    seen.add(v);
    if (Array.isArray(v)) {
      for (const item of v) walk(item, exempt);
      return;
    }
    const rec = v as Record<string, unknown>;
    if (typeof rec.kind === "string" && TYPE_KINDS.has(rec.kind)) {
      checkType(v as TypeExpr, out, false, exempt);
      return;
    }
    for (const [k, val] of Object.entries(rec)) {
      if (!NON_CHILD_KEYS.has(k)) walk(val, exempt);
    }
  };
  for (const d of file.items) {
    const exempt = new Set([...localTypes, ...importedNames]);
    collectTypeParams(d, exempt);
    walk(d, exempt);
  }
  if (allowVnext) return out.filter((d) => d.code !== E0109);
  return out;
}

/** W 开头的码是结构化警告：打印但不计入退出码（next/00 §1.7） */
export function isWarningCode(code: string | null): boolean {
  return code !== null && code.startsWith("W");
}
