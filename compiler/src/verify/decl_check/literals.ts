// decl_check/literals.ts —— 自 verify/decl_check.ts 搬出（T-20261119-decl-check-split-impl；设计卡 docs/plan/archive/decl_check_split_design.md §3.2）。
import { type Expr, type TypeExpr, type Coercion, armValue } from "../../core/ast.ts";
import { type SourceSpan } from "../../frontend/span.ts";
import { nomName } from "../../sema/type_names.ts";
import { intLitValue } from "../../sema/type_subst.ts";
import { E0313 } from "./codes.ts";
import { nameTy, exprShellOf, scalarOf, INT_RANGES, intRangesOf, FLOATS, exactInFloat, candHeadsOpt, candTypes, typeHeadName, STR_NAMES } from "./type_utils.ts";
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

/** P-06 v2.2 §3.1.2 #3：插值字符串唯一目标定型入口（0 槽 → literal；≥1 槽剥 ! E / ? 后为 str 则 str〔Temp_stmt〕，其余默认 String） */
export const interpTargetType = (
  dc: DeclCheckCtx,
  e: Extract<Expr, { kind: "InterpStringExpr" }>,
  hint: TypeExpr | null,
): TypeExpr => {
  if (e.slots.length === 0) return nameTy("literal", e.span);
  let w: TypeExpr | null = hint !== null ? (expandTypeAlias(dc, hint) ?? hint) : null;
  if (w !== null && w.kind === "TypeResult") w = expandTypeAlias(dc, w.ok) ?? w.ok;
  if (w !== null && w.kind === "TypeNullable") w = expandTypeAlias(dc, w.inner) ?? w.inner;
  if (w !== null && w.kind === "TypeName" && nomName(w) === "str") {
    return nameTy("str", e.span);
  }
  return nameTy("String", e.span);
};

/** 值表达式的字面量族；null 表示不是字面量。 */
export function literalFamily(e: Expr): "int" | "float" | "string" | "char" | "bool" | "null" | null {
  if (e.kind === "OwnExpr") return literalFamily(e.inner);
  if (e.kind === "NullExpr") return "null";
  if (e.kind === "LiteralExpr") return e.litKind;
  if (e.kind === "InterpStringExpr" && e.slots.length === 0) return "string";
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
        if (want.ctor === "raw") return null;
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

const LIT_FLAG_ONLY = 1;
const LIT_FLAG_SCALAR = 2;
const LIT_FLAG_VALUED = 4;
const LIT_FAM_INT = 8;
const LIT_FAM_FLOAT = 16;
const LIT_FAM_STRING = 32;
const LIT_FAM_CHAR = 64;
const LIT_FAM_BOOL = 128;
const LIT_FAM_NULL = 256;
const LIT_FAM_MASK = LIT_FAM_INT | LIT_FAM_FLOAT | LIT_FAM_STRING | LIT_FAM_CHAR | LIT_FAM_BOOL | LIT_FAM_NULL;

function litKindBit(k: "int" | "float" | "string" | "char" | "bool" | "null"): number {
  switch (k) {
    case "int": return LIT_FAM_INT;
    case "float": return LIT_FAM_FLOAT;
    case "string": return LIT_FAM_STRING;
    case "char": return LIT_FAM_CHAR;
    case "bool": return LIT_FAM_BOOL;
    case "null": return LIT_FAM_NULL;
  }
}

/**
 * 显式后序栈计算表达式的 9 位字面量结构位掩码（设计卡 P4 / FC-R4A-7）：
 *   bit 0: literalOnly，bit 1: scalarLiteralOnly，bit 2: literalValued，bits 3–8: 标量叶子族掩码（供 litFits O(1) 判定）。
 * 在 inSettleExtent 内将沿途全部节点回填至 extentMemo.litFlags，消除深链逐层 O(N^2) 重扫。
 */
export function litFlagsOf(dc: DeclCheckCtx | undefined, root: Expr): number {
  const cache = dc?.state.extentMemo?.litFlags ?? null;
  if (cache !== null) {
    const hit = cache.get(root);
    if (hit !== undefined) return hit;
  }
  const local = cache ?? new Map<object, number>();
  type Frame = { readonly expr: Expr; readonly post: boolean };
  const stack: Frame[] = [{ expr: root, post: false }];
  while (stack.length > 0) {
    const { expr: x, post } = stack.pop()!;
    if (!post) {
      if (local.has(x)) continue;
      if (x.kind === "LiteralExpr") {
        local.set(x, LIT_FLAG_ONLY | LIT_FLAG_SCALAR | LIT_FLAG_VALUED | litKindBit(x.litKind));
        continue;
      }
      if (x.kind === "InterpStringExpr" && x.slots.length === 0) {
        local.set(x, LIT_FLAG_ONLY | LIT_FLAG_SCALAR | LIT_FLAG_VALUED | LIT_FAM_STRING);
        continue;
      }
      if (x.kind === "NullExpr") {
        local.set(x, LIT_FLAG_ONLY | LIT_FLAG_SCALAR | LIT_FLAG_VALUED | LIT_FAM_NULL);
        continue;
      }
      if (x.kind === "UnaryExpr") {
        stack.push({ expr: x, post: true }, { expr: x.operand, post: false });
        continue;
      }
      if (x.kind === "BinaryExpr") {
        stack.push({ expr: x, post: true }, { expr: x.right, post: false }, { expr: x.left, post: false });
        continue;
      }
      if (x.kind === "CastExpr") {
        stack.push({ expr: x, post: true }, { expr: x.target, post: false });
        continue;
      }
      if (x.kind === "TupleExpr" || x.kind === "ArrayLitExpr") {
        stack.push({ expr: x, post: true });
        for (let i = x.items.length - 1; i >= 0; i--) stack.push({ expr: x.items[i]!, post: false });
        continue;
      }
      const sh = exprShellOf(x);
      if (sh !== null && sh.form !== "catch" && sh.form !== "coalesce") {
        let allArmHaveVal = true;
        const armVals: Expr[] = [];
        for (let i = 0; i < sh.arms.length; i++) {
          const v = armValue(sh.arms[i]!);
          if (v === null) { allArmHaveVal = false; break; }
          armVals.push(v);
        }
        if (!allArmHaveVal) {
          local.set(x, 0);
          continue;
        }
        stack.push({ expr: x, post: true });
        for (let i = armVals.length - 1; i >= 0; i--) stack.push({ expr: armVals[i]!, post: false });
        continue;
      }
      // 未识别节点失败关闭返回 0（非字面量）
      local.set(x, 0);
      continue;
    }
    // post === true
    if (x.kind === "UnaryExpr") {
      local.set(x, local.get(x.operand) ?? 0);
    } else if (x.kind === "CastExpr") {
      local.set(x, local.get(x.target) ?? 0);
    } else if (x.kind === "BinaryExpr") {
      const lf = local.get(x.left) ?? 0;
      const rf = local.get(x.right) ?? 0;
      const flags = (lf & rf) & (LIT_FLAG_ONLY | LIT_FLAG_SCALAR | LIT_FLAG_VALUED);
      const mask = (flags & LIT_FLAG_SCALAR) !== 0 ? ((lf | rf) & LIT_FAM_MASK) : 0;
      local.set(x, flags | mask);
    } else if (x.kind === "TupleExpr" || x.kind === "ArrayLitExpr") {
      let ok = true;
      for (let i = 0; i < x.items.length; i++) {
        if (((local.get(x.items[i]!) ?? 0) & LIT_FLAG_ONLY) === 0) { ok = false; break; }
      }
      local.set(x, ok ? LIT_FLAG_ONLY : 0);
    } else {
      const sh = exprShellOf(x);
      if (sh !== null && sh.form !== "catch" && sh.form !== "coalesce") {
        let ok = true;
        for (let i = 0; i < sh.arms.length; i++) {
          const v = armValue(sh.arms[i]!);
          if (v === null || ((local.get(v) ?? 0) & LIT_FLAG_VALUED) === 0) { ok = false; break; }
        }
        local.set(x, ok ? LIT_FLAG_VALUED : 0);
      } else {
        local.set(x, 0);
      }
    }
  }
  return local.get(root) ?? 0;
}

/** O(1) 判定标量字面量表达式的全部字面量族是否兼容 other（与原逐叶遍历 litFits 100% 等价） */
export function litFitsScalar(dc: DeclCheckCtx, root: Expr, other: TypeExpr): boolean {
  const flags = litFlagsOf(dc, root);
  if ((flags & LIT_FLAG_SCALAR) === 0) return false;
  if ((flags & LIT_FAM_INT) !== 0 && !literalCompat(dc, other, "int")) return false;
  if ((flags & LIT_FAM_FLOAT) !== 0 && !literalCompat(dc, other, "float")) return false;
  if ((flags & LIT_FAM_STRING) !== 0 && !literalCompat(dc, other, "string")) return false;
  if ((flags & LIT_FAM_CHAR) !== 0 && !literalCompat(dc, other, "char")) return false;
  if ((flags & LIT_FAM_BOOL) !== 0 && !literalCompat(dc, other, "bool")) return false;
  if ((flags & LIT_FAM_NULL) !== 0 && !literalCompat(dc, other, "null")) return false;
  return true;
}

/** 整棵表达式全是字面量叶子（无 ident/field/call 等引用；设计卡 §3.6 显式栈迭代，接入 extentMemo.litFlags 摊还 O(1)） */
export const literalOnly = (root: Expr, dc?: DeclCheckCtx): boolean =>
  (litFlagsOf(dc, root) & LIT_FLAG_ONLY) !== 0;

/** 表达式值由字面量叶子决定（含全字面量臂的 if/match/复合式；接入 extentMemo.litFlags 摊还 O(1)） */
export const literalValued = (root: Expr, dc?: DeclCheckCtx): boolean =>
  (litFlagsOf(dc, root) & LIT_FLAG_VALUED) !== 0;

/** 标量字面量态：与 literalOnly 同构但不含容器字面量（接入 extentMemo.litFlags 摊还 O(1)） */
export const scalarLiteralOnly = (root: Expr, dc?: DeclCheckCtx): boolean =>
  (litFlagsOf(dc, root) & LIT_FLAG_SCALAR) !== 0;
