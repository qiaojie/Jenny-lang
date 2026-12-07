// decl_check/literals.ts —— 自 verify/decl_check.ts 搬出（T-20261119-decl-check-split-impl；设计卡 docs/plan/archive/decl_check_split_design.md §3.2）。
import { type Expr, type TypeExpr, type Coercion, armValue, shellOf } from "../../core/ast.ts";
import { type SourceSpan } from "../../frontend/span.ts";
import { nomName } from "../../sema/type_names.ts";
import { intLitValue } from "../../sema/type_subst.ts";
import { E0313 } from "./codes.ts";
import { nameTy, scalarOf, INT_RANGES, intRangesOf, FLOATS, exactInFloat, candHeadsOpt, candTypes, typeHeadName, STR_NAMES } from "./type_utils.ts";
import { expandTypeAlias, diag, knownName, type DeclCheckCtx } from "./context.ts";
import { satisfiesTrait } from "./bounds.ts";

export const inferLiteralTargetType = (e: Expr): TypeExpr | null => {
  const inner = e;
  if (inner.kind !== "LiteralExpr") return null;
  if (inner.litKind === "float") return { kind: "TypeName", path: ["f64"], segArgs: [[]], span: inner.span };
  if (inner.litKind === "int") return { kind: "TypeName", path: ["i64"], segArgs: [[]], span: inner.span };
  if (inner.litKind === "string") return { kind: "TypeName", path: ["literal"], segArgs: [[]], span: inner.span };
  if (inner.litKind === "bool") return { kind: "TypeName", path: ["bool"], segArgs: [[]], span: inner.span };
  if (inner.litKind === "char") return { kind: "TypeName", path: ["char"], segArgs: [[]], span: inner.span };
  return null;
};

/** 字面量的定向结果：数值字面量取期望类型剥掉 `! E`、`?` 后的数值标量，没有就取自然型；字符串字面量定型为 `literal`（core/01 §1.4 第 3 条） */
export const literalTyOf = (dc: DeclCheckCtx, lit: Extract<Expr, { kind: "LiteralExpr" }>, expected: TypeExpr | null, span: SourceSpan): TypeExpr | null => {
  switch (lit.litKind) {
    case "string": return nameTy("literal", span);
    case "bool": return nameTy("bool", span);
    case "char": return nameTy("char", span);
    default: {
      if (expected === null) return null; // 无上下文：E0312
      let w: TypeExpr | null = expandTypeAlias(dc, expected) ?? expected;
      if (w.kind === "TypeResult") w = expandTypeAlias(dc, w.ok) ?? w.ok;
      if (w !== null && w.kind === "TypeNullable") w = expandTypeAlias(dc, w.inner) ?? w.inner;
      const sn = scalarOf(w);
      if (sn !== null && (lit.litKind === "int" ? (sn in INT_RANGES || FLOATS.has(sn)) : FLOATS.has(sn))) return nameTy(sn, span);
      // 设计卡 §3.4（台账 D308 / TypeSetLit）：类型集约束形参 T 在全部候选兼容该字面量时定型为 T 本身（不再误落 i64 / f64）
      if (
        sn !== null &&
        dc.state.ctx.typeParams.has(sn) &&
        (dc.state.ctx.typeParamSets.get(sn)?.size ?? 0) > 0 &&
        literalCompatCo(dc, nameTy(sn, span), lit.litKind) !== null
      ) {
        return nameTy(sn, span);
      }
      return nameTy(lit.litKind === "int" ? "i64" : "f64", span);
    }
  }
};

/** E0107 禁用的类型头：已有专码，不再叠报 E0345。 */
export const FORBIDDEN_HEADS: ReadonlySet<string> = new Set(["Option", "Result"]);

/** 值表达式的字面量族；null 表示不是字面量。 */
export function literalFamily(e: Expr): "int" | "float" | "string" | "char" | "bool" | "null" | null {
  if (e.kind === "OwnExpr") return literalFamily(e.inner);
  if (e.kind === "NullExpr") return "null";
  if (e.kind === "LiteralExpr") return e.litKind;
  if (e.kind === "UnaryExpr" && e.op === "-") {
    const f = literalFamily(e.operand);
    return f === "int" || f === "float" ? f : null;
  }
  return null;
}

/** 字面量兼容判定（布尔视图）：`literalCompatCo` 不为 null 即兼容。 */
export function literalCompat(dc: DeclCheckCtx, want0: TypeExpr, fam: NonNullable<ReturnType<typeof literalFamily>>): boolean {
  return literalCompatCo(dc, want0, fam) !== null;
}

/**
 * S5b1-7（台账 T6）：字面量位的兼容判定与转换链是同一个判定——不兼容返回 `null`，
 * 兼容返回转换链（`null → T?`、`"s" → str`、字面量 → `dyn` …）。
 */
/**
 * 字面量位置上“不比较”的名字：不透明的外部成员、已报错的禁用头、空候选集占位（非空类型集约束形参已由 D86 / D189 / D260 在 literalCompatCo 统一逐候选判定）、
 * 以及当前函数看不到的别处的类型形参（调用点上未代换的被调函数的形参）。**当前函数自己的类型形参（含 trait 默认方法里的 `Self`）
 * 是刚性的，字面量不是它的值**——放行等于接受 `fn id<T>(x: T) -> T { return true }`（台账 D83）
 */
/**
 * 数值字面量的范围 / 精度检查（E0313）。台账 D86（next/01 §2.4、core/01 §1.1，用户 2026-11-16 裁定 ①）：类型集约束形参上的字面量
 * 对每个候选逐个按普通规则判，有一个不成立就报该候选下本来的码并点名候选；单一类型走同一段，via 为空。
 * **独立成函数而不是写在 `checkRulesAt` 的 case 里：** `checkRulesAt` 沿左深二元树递归，帧上的局部变量每多一个，
 * 500 项加法（E38 `add500`）就离栈溢出近一步——在 case 里直接写这段循环曾让它溢出。
 */
/** 剥去外层 ! E / ? 取底层期望标量类型（与 literalTyOf 同口径，覆盖可空整数位 D349） */
function unwrapLitTarget(dc: DeclCheckCtx, expected: TypeExpr): TypeExpr | null {
  let w: TypeExpr | null = expandTypeAlias(dc, expected) ?? expected;
  if (w !== null && w.kind === "TypeResult") w = expandTypeAlias(dc, w.ok) ?? w.ok;
  if (w !== null && w.kind === "TypeNullable") w = expandTypeAlias(dc, w.inner) ?? w.inner;
  return w;
}

export function litRangeCheck(dc: DeclCheckCtx, e: Extract<Expr, { kind: "LiteralExpr" }>, expected: TypeExpr): void {
  const sn0 = scalarOf(unwrapLitTarget(dc, expected));
  if (sn0 === null) return;
  for (const [sn, via] of litTargets(dc, sn0)) {
      if (e.litKind === "float") {
      if (!FLOATS.has(sn) && !dc.state.ctx.typeParams.has(sn)) diag(dc, E0313, `浮点字面量 \`${e.value}\` 不能定型为 \`${sn}\`${via}`, e.span);
      continue;
    }
    const v = intLitValue(e.value);
    if (v === null) continue;
    if (sn in INT_RANGES) {
      const [lo, hi] = intRangesOf(sn, dc.in.idx.typeQueryContext.targetPtrBytes ?? 8)!;
      if (v < lo || v > hi) diag(dc, E0313, `整数字面量 \`${e.value}\` 超出 \`${sn}\` 范围${via}`, e.span);
    } else if (FLOATS.has(sn) && !exactInFloat(v, sn)) {
        diag(dc, E0313, `整数字面量 \`${e.value}\` 不能被 \`${sn}\` 精确表示${via}`, e.span);
    }
  }
}

/** 负整数字面量 `-N` 的同一检查（`span` 取整个一元表达式） */
export function negLitRangeCheck(dc: DeclCheckCtx, e: Expr, digits: string, expected: TypeExpr): void {
  const sn0 = scalarOf(unwrapLitTarget(dc, expected));
  const v0 = intLitValue(digits);
  if (sn0 === null || v0 === null) return;
  const v = -v0;
  for (const [sn, via] of litTargets(dc, sn0)) {
    if (sn in INT_RANGES) {
      const [lo, hi] = intRangesOf(sn, dc.in.idx.typeQueryContext.targetPtrBytes ?? 8)!;
      if (v < lo || v > hi) diag(dc, E0313, `整数字面量 \`-${digits}\` 超出 \`${sn}\` 范围${via}`, e.span);
    } else if (FLOATS.has(sn) && !exactInFloat(v, sn)) {
        diag(dc, E0313, `整数字面量 \`-${digits}\` 不能被 \`${sn}\` 精确表示${via}`, e.span);
    }
  }
}

/** D86：字面量的定型目标——类型集约束形参 `T` 展开成各候选（附“候选”点名后缀），其余原样一个（后缀为空） */
export function litTargets(dc: DeclCheckCtx, sn: string): readonly (readonly [string, string])[] {
  const cs = dc.state.ctx.typeParams.has(sn) ? candHeadsOpt(dc.state.ctx.typeParamSets.get(sn)) : undefined;
  if (cs === undefined || cs.size === 0) return [[sn, ""]];
  return [...cs].map((c) => [c, `（类型集约束 \`${sn}\` 的候选 \`${c}\`）`] as const);
}

/** D137 ②：类型集约束形参上字面量被拒时，第一个不接受它的候选（与 `literalCompatCo` 对候选逐个判是同一份判定）；不是类型集形参时 null */
export function badLitCandidate(dc: DeclCheckCtx, want: TypeExpr, fam: NonNullable<ReturnType<typeof literalFamily>>): string | null {
    if (want.kind !== "TypeName" || !dc.state.ctx.typeParams.has(nomName(want))) return null;
  // 台账 D189：逐候选按完整类型判（用户名义候选对字面量恒不兼容，结论不受实参影响）；点名用头名
  const cs = dc.state.ctx.typeParamSets.get(nomName(want));
  for (const c of cs === undefined ? [] : candTypes(cs)) {
    if (literalCompatCo(dc, c, fam) === null) return typeHeadName(c);
  }
  return null;
}

export function litOpenName(dc: DeclCheckCtx, n: string): boolean {
  if (n === "<opaque>" || FORBIDDEN_HEADS.has(n)) return true;
  if (dc.state.ctx.typeParams.has(n)) return dc.state.ctx.typeParamSets.has(n);
  return n === "Self" || dc.in.anyTypeParamNames.has(n);
}

export function literalCompatCo(dc: DeclCheckCtx, want0: TypeExpr, fam: NonNullable<ReturnType<typeof literalFamily>>): readonly Coercion[] | null {
  const OK: readonly Coercion[] = [];
  const yes = (b: boolean): readonly Coercion[] | null => (b ? OK : null);
  const lift = (cs: readonly Coercion[] | null, c: Coercion): readonly Coercion[] | null =>
    cs === null ? null : [...cs, c];
  const want = expandTypeAlias(dc, want0);
  if (want === null) return OK;
    if (want.kind === "TypeResult") return lift(literalCompatCo(dc, want.ok, fam), { kind: "ResultLift", to: want });
  // D86 / D189 / D260：类型集约束形参——全部字面量族（含 null）统一对每个完整候选类型调用本函数，有一个不兼容即拒
  if (want.kind === "TypeName") {
    const nSet = nomName(want);
    if (dc.state.ctx.typeParams.has(nSet) && (dc.state.ctx.typeParamSets.get(nSet)?.size ?? 0) > 0) {
      for (const c of candTypes(dc.state.ctx.typeParamSets.get(nSet)!)) {
        if (literalCompatCo(dc, c, fam) === null) return null;
      }
      return OK;
    }
  }
  if (fam === "null") {
    // null 只进可空位（`T?`、`heap? T` 都是 TypeNullable）；类型形参与未知名字不比较
      if (want.kind === "TypeNullable") return [{ kind: "NullLift", to: want }];
    // 弱柄与 gc(weak) 与 arena 内建 null（C15）；主柄只有 `handle(own)? T` 可空，强 gc 只有 `gc? T` 可空，guard 没有空位
      if (want.kind === "TypeRef") {
        if (want.ctor === "handle") return yes(!want.params.includes("own"));
        if (want.ctor === "arena") return yes(true);
        if (want.ctor === "gc") return yes(want.params.includes("weak"));
        return yes(want.ctor !== "heap" && want.ctor !== "borrow");
      }
      if (want.kind !== "TypeName") return null;
    const n0 = nomName(want);
    if (n0 === "Self" && dc.state.ctx.selfImpl != null) return literalCompatCo(dc, dc.state.ctx.selfImpl, fam);
    return yes(!knownName(dc, n0) && litOpenName(dc, n0));
    }
  if (want.kind === "TypeNullable") return lift(literalCompatCo(dc, want.inner, fam), { kind: "NullLift", to: want });
  if (want.kind === "TypeSlice" || want.kind === "TypeArray" || want.kind === "TypeTuple" || want.kind === "TypeRef") {
    return yes(fam === "string" && want.kind === "TypeSlice" && !want.mutable);
  }
  if (want.kind === "TypeFn") return null;
  if (want.kind === "TypeDyn") {
    // 字面量擦除到 dyn：其可定型的标量须实现该 Trait（core/01 §1.4 第 3 条）；eraseTy 取首个满足的候选
    const cands: readonly string[] =
      fam === "bool" ? ["bool"] : fam === "char" ? ["char"] : fam === "string" ? ["str", "String", "literal"]
      : fam === "float" ? [...FLOATS] : [...Object.keys(INT_RANGES), ...FLOATS];
    const trait = nomName(want.target);
    const picked = cands.find((c) =>
        satisfiesTrait(dc, { kind: "TypeName", path: [c], segArgs: [[]], span: want.span } as TypeExpr, trait, dc.state.ctx.typeParams));
    if (picked === undefined) return null;
    return [{ kind: "ToDyn", trait: want.target, mut: want.mode === "mut", eraseTy: { kind: "TypeName", path: [picked], segArgs: [[]], span: want.span } as TypeExpr, to: want }];
  }
  if (want.kind !== "TypeName") return OK;
  const n = nomName(want);
  if (!knownName(dc, n)) {
    // 不在索引里的名字（索引已含包内外部声明，别名已展开）：除类型形参外都是名义类型，字面量确知不兼容
    if (n === "Self" && dc.state.ctx.selfImpl != null) return literalCompatCo(dc, dc.state.ctx.selfImpl, fam);
    return yes(litOpenName(dc, n));
  }
  const isInt = n in INT_RANGES;
  const isFloat = FLOATS.has(n);
  switch (fam) {
    case "int": return yes(isInt || isFloat);
    case "float": return yes(isInt || isFloat); // 浮点进整数归 E0313，进 bool / char / str / String / 结构体归 E0345
    case "bool": return yes(n === "bool");
    case "char": return yes(n === "char");
    case "string": return STR_NAMES.has(n) ? (n === "str" || n === "String" ? [{ kind: "LitWiden", to: want }] : OK) : null;
  }
}

/** 整棵表达式全是字面量叶子（无 ident/field/call 等引用；设计卡 §3.6 显式栈迭代，避免深树 d > 24 截断） */
export const literalOnly = (root: Expr): boolean => {
  const stack: Expr[] = [root];
  while (stack.length > 0) {
    const x = stack.pop()!;
    if (x.kind === "LiteralExpr" || x.kind === "NullExpr") continue;
    if (x.kind === "UnaryExpr") { stack.push(x.operand); continue; }
    if (x.kind === "BinaryExpr") { stack.push(x.right, x.left); continue; }
    if (x.kind === "TupleExpr" || x.kind === "ArrayLitExpr") {
      for (let i = x.items.length - 1; i >= 0; i--) stack.push(x.items[i]!);
      continue;
    }
    if (x.kind === "CastExpr") { stack.push(x.target); continue; }
    return false;
  }
  return true;
};

/** 表达式值由字面量叶子决定（含全字面量臂的 if/match/复合式；设计卡 §3.6 显式栈迭代，避免深树 d > 24 截断） */
export const literalValued = (root: Expr): boolean => {
  const stack: Expr[] = [root];
  while (stack.length > 0) {
    const x = stack.pop()!;
    if (x.kind === "LiteralExpr" || x.kind === "NullExpr") continue;
    if (x.kind === "UnaryExpr") { stack.push(x.operand); continue; }
    if (x.kind === "BinaryExpr") { stack.push(x.right, x.left); continue; }
    if (x.kind === "CastExpr") { stack.push(x.target); continue; }
    // if / match 经通用壳拆解，各臂值都是字面量值才算；catch、`??` 的成功侧不是字面量
    const sh = shellOf(x);
    if (sh === null || sh.form === "catch" || sh.form === "coalesce") return false;
    for (let i = sh.arms.length - 1; i >= 0; i--) {
      const v = armValue(sh.arms[i]!);
      if (v === null) return false;
      stack.push(v);
    }
  }
  return true;
};

/** 标量字面量态：与 literalOnly 同构但不含容器字面量（设计卡 §3.6 显式栈迭代） */
export const scalarLiteralOnly = (root: Expr): boolean => {
  const stack: Expr[] = [root];
  while (stack.length > 0) {
    const x = stack.pop()!;
    if (x.kind === "LiteralExpr" || x.kind === "NullExpr") continue;
    if (x.kind === "UnaryExpr") { stack.push(x.operand); continue; }
    if (x.kind === "BinaryExpr") { stack.push(x.right, x.left); continue; }
    if (x.kind === "CastExpr") { stack.push(x.target); continue; }
    return false;
  }
  return true;
};
