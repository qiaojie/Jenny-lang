// decl_check/synth.ts —— 自 verify/decl_check.ts 搬出（T-20261119-decl-check-split-impl；设计卡 docs/plan/archive/decl_check_split_design.md §3.2）。
import { lookupBuiltinOp } from "../../sema/builtin_index.ts";
import {
  type Block,
  type Expr,
  type MatchExpr,
  type Pattern,
  type Stmt,
  type TypeExpr,
  type TypeName,
  type TypeParam,
  NON_CHILD_KEYS,
  shellOf,
  type Shell,
  type ShellArm,
  type ShellScope,
} from "../../core/ast.ts";
import { type SourceSpan } from "../../frontend/span.ts";
import { probeBegin, probeEnd, probing } from "../skip_audit.ts";
import { identName, nomName, variantPathOf } from "../../sema/type_names.ts";
import { BUILTIN_CONST_MAP } from "../../sema/builtins.ts";
import { downcastBindingType, dynDowncast } from "../dyn_downcast.ts";
import { E0345, E0518, E0336 } from "./codes.ts";
import {
  OPAQUE,
  EXPR_KINDS,
  nameTy,
  isNeverTy,
  U64,
  USIZE,
  wrapBuiltinRet,
  placeKey,
  candTypes,
  typeHeadName,
  substTypeParams,
  scalarOf,
  BINARY_ARITH_BIT_OPS,
  builtinLacksOperator,
  BUILTIN_HOSTS,
  INT_RANGES,
  FLOATS,
  STR_NAMES,
} from "./type_utils.ts";
import { normHead, implIdOf } from "./impl_pat.ts";
import { assocTraitLookup } from "./decl_index.ts";
import { expandTypeAlias, effect, diag, typeHostNameOf, resolveNominalHost, noteCall, variantOf, patHeadName, type DeclCheckCtx } from "./context.ts";
import { tyHasOpaque, normalizeTy, commitTy, showType, evalArrayLenExpr, lenValOf } from "./ctfe.ts";
import { literalOnly, literalCompat, literalFamily, scalarLiteralOnly, inferLiteralTargetType } from "./literals.ts";
import { compat, derefOf, type FlexMask, type FlexType, fixedFlex, joinCompatTy, joinFlexFallbackTy } from "./compat.ts";
import { unaryOp, opCallOf, unifyForParam, unifyFlexForParam } from "./operators.ts";
import { candConstDecl, memberTyOf, sigOf, elemOf, indexElemOf } from "./call_sig.ts";
import { hasArenaPrefixInExpr, isArenaRef } from "../arena/index.ts";
import { isStrongGc } from "../../core/gc_type.ts";

/**
 * S5a 审计钩子（tools/ty_audit 用；不设时不影响任何行为）：每次 `synth` 求值后回调（含推不出的 `null`），
 * `prev` 是此前写在该节点上的 `ty`（同一节点被多次求值、结果不同，就是两阶段写入要消除的分歧）。
 */
export const tyWriteAudit: { cb: ((e: Expr, prev: TypeExpr | undefined, next: TypeExpr | null) => void) | null } = { cb: null };

/** S2.1b-3：返回应用条件窄化后的新 env（synth 合流定型用） */
export const bindCondEnv = (dc: DeclCheckCtx, e: Expr, env: ReadonlyMap<string, TypeExpr>): ReadonlyMap<string, TypeExpr> => {
  const m = new Map(env);
  bindCond(dc, e, m);
  return m;
};

/** S2.1b-3：返回应用模式绑定后的新 env */
export const bindPatternEnv = (dc: DeclCheckCtx, p: Pattern, ty: TypeExpr | null, env: ReadonlyMap<string, TypeExpr>): ReadonlyMap<string, TypeExpr> => {
  const m = new Map(env);
  bindPattern(dc, p, ty ?? OPAQUE, m);
  return m;
};

/**
 * S5b2：`catch` 绑定名的类型——被捕获调用的错误规格：单一错误是它的类型，`T!` 是 `AnyError`；
 * 联合错误没有对应的类型表达式，按不透明处理（`raise err` 原样再抛不做通道比较，`is` 模式不判属主）
 */
export const catchBinderTy = (dc: DeclCheckCtx, inner: Expr, env: ReadonlyMap<string, TypeExpr>, span: SourceSpan): TypeExpr => {
  const it = expandTypeAlias(dc, synth(dc, inner, env));
  const es = it !== null && it !== undefined && it.kind === "TypeResult" ? it.error : null;
    if (es?.kind === "ErrorSingle") return es.target;
    if (es?.kind === "ErrorUnion") return OPAQUE;
    return { kind: "TypeName", path: ["AnyError"], segArgs: [[]], span } as TypeName;
};

/** S5b2：壳臂的作用域 env（`shellOf` 的 `scope`）：条件窄化、模式绑定、catch 绑定名。块臂的块内绑定由调用方另加。 */
export const armScopeEnv = (dc: DeclCheckCtx, sc: ShellScope, env: ReadonlyMap<string, TypeExpr>, span: SourceSpan): ReadonlyMap<string, TypeExpr> => {
  switch (sc.kind) {
    case "outer": return env;
    case "cond": return bindCondEnv(dc, sc.cond, env);
    case "pattern": return bindPatternEnv(dc, sc.pattern, synth(dc, sc.scrutinee, env) ?? resolveExprType(dc, sc.scrutinee, env, { allowFallback: true }), env);
    case "catch": return sc.binder === null ? env : new Map(env).set(sc.binder, catchBinderTy(dc, sc.inner, env, span));
  }
};

/**
 * D105（surface/02 §3 第 3 条，跨作用域遮蔽合法）：闭包体的绑定环境，**唯一构造处**——`synth`（未标返回类型的箭头体定型）与
 * `checkRules`（闭包体检查）共用。返回的是外层 `env` 的副本：捕获名（`k = init` 取 init 在**外层**的类型，`fn[k]` 简写取外层同名类型）
 * 和形参（无标注的占位 OPAQUE，同 blockTailEnv 的约定）写进副本，所以闭包里的一切绑定只在闭包体内可见，外层 `env` 不变。
 */
export const closureBodyEnv = (dc: DeclCheckCtx, e: Extract<Expr, { kind: "ClosureExpr" }>, env: ReadonlyMap<string, TypeExpr>): Map<string, TypeExpr> => {
  const m = new Map(env);
  for (const c of e.captures) {
    const init = c.init !== null && c.init !== undefined ? c.init : null;
    const ct = init !== null ? synth(dc, init, env) : synth(dc, { ...e, kind: "IdentExpr", name: c.name } as Expr, env);
    if (ct !== null) m.set(c.name, ct);
  }
  for (const p of e.params) if (!p.isSelf) m.set(p.name, p.type ?? OPAQUE);
  return m;
};

/**
 * S2.1b-3：块内 `val/var` 绑定顺序收进 env，返回用于尾表达式定型的新 env。
 * 只做顺序收集（无控制流），类型以标注或值推导为准；推不出的绑定跳过。
 */
export const blockTailEnv = (dc: DeclCheckCtx, b: Block | null, env: ReadonlyMap<string, TypeExpr>): ReadonlyMap<string, TypeExpr> => {
  if (b === null) return env;
  const m = new Map(env);
  for (const rawStmt of b.stmts) {
    const s = rawStmt.kind === "AnnotatedStmt" ? rawStmt.stmt : rawStmt;
    if (s.kind === "ValStmt") {
      // S2.1b-3 复验 B1 + P-29：支持 val 解构模式绑定进入块尾表达式定型环境
      const rhsTy = s.typeAnn ?? synth(dc, s.value, m) ?? OPAQUE;
      bindPattern(dc, s.pattern, rhsTy, m);
    } else if (s.kind === "VarStmt") {
      m.set(s.name, s.typeAnn ?? synth(dc, s.value, m) ?? OPAQUE);
    }
  }
  return m;
};

/** 壳的一个臂里的值表达式（块尾 / 表达式臂）所处的 env：臂的作用域（条件窄化、模式绑定、catch 绑定名），块臂再加块内绑定；成功侧、缺席臂用外层 env */
export const shellArmEnv = (dc: DeclCheckCtx, a: ShellArm, env: ReadonlyMap<string, TypeExpr>, span: SourceSpan): ReadonlyMap<string, TypeExpr> =>
  a.kind === "block" ? blockTailEnv(dc, a.block, armScopeEnv(dc, a.scope, env, span))
  : a.kind === "expr" ? armScopeEnv(dc, a.scope, env, span)
  : env;

/**
 * S5a：`synth` 的结果同时写到 Core 节点的 `ty`（S5 设计 §3、§7）。
 * S5e：`synth`（S5 设计 §4.1）由原先的自下而上推导改名而来——推出 `e` 本身的类型并写 `e.ty`，与 probeType 共用同一实现，
 * 由 probing() 区分探 / 提交；规则检查改名 `checkRules`。只写不读：推不出不写，
 * 同一节点多次求值时后写的覆盖先写的；缺口与分歧由 tools/ty_audit.ts 统计。
 */
/**
 * D96（next/00 §3.4，用户 2026-11-12 裁定选项 ①；`T? ! E` 左侧用户 2026-11-14 裁定）：`?.` 按左侧静态类型分派。
 *
 * 规则只有一处：左侧静态类型是 `T ! E` 时，`x?.f` / `x?.m(…)` 就是“先 `?` 传播、再访问成员”，节点原地改成
 * `FieldExpr(PropagateExpr(x), f)`（调用时 `CallExpr` 的 callee 随之是 `FieldExpr`）；左侧是 `T? ! E` 时先传播得到 `T?`，
 * 之后仍是可空链：节点保持 `OptChainExpr`，只把 `x` 换成 `PropagateExpr(x)`。左侧是 `T?` 时就是可空链（R5c，`?.` 不接调用 E0351）。
 * 此后通道相容（R5a）、成员查找、方法调用、所有权与生成全部走既有的 `expr?` 与字段 / 方法路径，没有第二套规则。
 *
 * 不变式：提交阶段，任何一个 `OptChainExpr`，在它被定型（`synth`）、检查（`check`、`checkRules`）之前，左侧是 `T ! E` / `T? ! E` 的
 * 都已按上面改写。做法是 `settleOptChains`：两个入口（`synth`、`checkRules`；`check` 经 `checkNode` 一定落到这两处之一，撤回变异证明它自己的入口去糖没有观察效果，不设）
 * 一进来就对整棵操作数子树（不跨绑定构造）改写完；改写由类型决定、幂等（改写后左侧不再是 `T ! E`）；先后顺序由 `classifyOptChain` →
 * `synth(左侧)` → 入口去糖的递归保证由内向外；入口先于任何对子节点 `kind` 的读取（成员调用、迭代源、接收者形态等）。
 * 兜底：提交阶段走到 `OptChainExpr` 的检查分支时左侧仍是 `T ! E`，`assertSettled` 抛内部错误，不静默当可空链。跨绑定构造（闭包、`if` / `match` / `catch` 壳）的子树由壳自己的入口
 * 再进入时处理，那时 `env` 已经带上绑定。去糖由类型决定，解析器不猜。写节点经 `effect`：探阶段（`probeType`）不执行，
 * 探阶段的结果只作提示。
 */
export function classifyOptChain(dc: DeclCheckCtx, o: Extract<Expr, { kind: "OptChainExpr" }>, env: ReadonlyMap<string, TypeExpr>): "result" | "result-nullable" | "other" {
  const t = expandTypeAlias(dc, synth(dc, o.target, env));
  if (t === null || t === undefined || t.kind !== "TypeResult") return "other";
  return expandTypeAlias(dc, t.ok)?.kind === "TypeNullable" ? "result-nullable" : "result";
}

export function rewriteOptChain(dc: DeclCheckCtx, o: Extract<Expr, { kind: "OptChainExpr" }>, env: ReadonlyMap<string, TypeExpr>): void {
  const k = classifyOptChain(dc, o, env);
  if (k === "other") return;
  const target = o.target;
  effect(() => {
    const m = o as unknown as { kind: string; target: Expr };
    if (k === "result") m.kind = "FieldExpr";
      m.target = { kind: "PropagateExpr", inner: target, span: target.span } as Expr;
  });
}

/** 不变式的断言：提交阶段走到这里的 `?.` 左侧不能还是 `T ! E`（入口去糖漏了就是内部错误，不静默当可空链放行） */
export function assertSettled(dc: DeclCheckCtx, o: Extract<Expr, { kind: "OptChainExpr" }>, env: ReadonlyMap<string, TypeExpr>): void {
  if (probing()) return;
  if (classifyOptChain(dc, o, env) !== "other") {
      throw new Error(`内部错误：\`?.\` 左侧是 \`T ! E\` 却未去糖就进入检查（${o.span.file}:${o.span.startLine}）`);
  }
}

/** 另起绑定域的表达式：子树的 `env` 与外层不同，不在这里改写（由壳的入口再进入时处理） */
export const bindsOwnScope = (x: Expr): boolean => x.kind === "ClosureExpr" || x.kind === "SpinExpr" || shellOf(x) !== null;

export function inSettleExtent<R>(dc: DeclCheckCtx, f: () => R): R {
  if (dc.state.settleCover !== null) return f();
  dc.state.settleCover = new Set();
  try { return f(); } finally { dc.state.settleCover = null; }
}

export function settleOptChains(dc: DeclCheckCtx, root: Expr, env: ReadonlyMap<string, TypeExpr>): void {
  if (probing()) return;
  const cover = dc.state.settleCover;
  if (cover === null) throw new Error("内部错误：settleOptChains 必须在 inSettleExtent 内调用");
  const visit = (x: unknown): void => {
    if (x === null || typeof x !== "object") return;
    if (Array.isArray(x)) { for (const y of x) visit(y); return; }
    const o = x as { kind?: unknown };
    if (typeof o.kind === "string") {
      if (!EXPR_KINDS.has(o.kind)) return; // 类型、模式、语句：不是操作数
      const ex = x as Expr;
      if (bindsOwnScope(ex) || cover.has(ex)) return;
      cover.add(ex);
      for (const k in ex) if (!NON_CHILD_KEYS.has(k)) visit((ex as unknown as Record<string, unknown>)[k]);
        if (ex.kind === "OptChainExpr") rewriteOptChain(dc, ex, env);
      return;
    }
    // 没有 kind 的容器（实参项 `{ value }`、字段初值 `{ name, value }` 等）：继续往里找
    for (const k in x as Record<string, unknown>) if (!NON_CHILD_KEYS.has(k)) visit((x as Record<string, unknown>)[k]);
  };
  visit(root);
}

export function synth(dc: DeclCheckCtx, e: Expr, env: ReadonlyMap<string, TypeExpr>): TypeExpr | null {
  if (dc.state.settleCover !== null) return synthSettled(dc, e, env);
  return inSettleExtent(dc, () => synthSettled(dc, e, env));
}

export function synthSettled(dc: DeclCheckCtx, e: Expr, env: ReadonlyMap<string, TypeExpr>): TypeExpr | null {
  // D96：入口先去糖（见 settleOptChains 的不变式）
  settleOptChains(dc, e, env);
  const t = synthRaw(dc, e, env);
  effect(() => {
    tyWriteAudit.cb?.(e, e.ty, t);
    // S5b0：节点上写规范化后的 `Ty`（S5 设计 §3.2）；返回值仍是原样，诊断文案不变
    // S5e（台账 D37）：已由期望类型定下的类型实参不被含 OPAQUE 的自下而上结果覆盖回去
    if (t !== null && !(tyHasOpaque(t) && e.ty !== undefined && !tyHasOpaque(e.ty))) {
      (e as { ty?: TypeExpr }).ty = normalizeTy(dc, t) ?? t;
    }
  });
  return t;
}

/**
 * 壳与容器字面量的 `ty`：有期望类型时就是期望类型（各臂、各元素的转换记在它们自己的叶子上，S5 设计 §4）；
 * 没有期望类型时探出公共类型；探不出的壳只会出现在值被丢弃的位置或已经报错的程序里，记 `void`。
 */
export const commitValueTy = (dc: DeclCheckCtx, e: Expr, expected: TypeExpr | null, env: ReadonlyMap<string, TypeExpr>): void => {
  if (expected !== null && expected !== OPAQUE && !(expected.kind === "TypeName" && nomName(expected) === "<opaque>")) {
    commitTy(dc, e, expected);
    return;
  }
  const t = probeType(dc, e, env);
  commitTy(dc, e, t ?? (shellOf(e) !== null ? nameTy("void", e.span) : null));
};

/**
 * S5b1-1：探阶段入口（S5 设计 §4.1）。与 synth 走同一推导路径，但所有效应
 * 被 probing() 屏蔽：不写 ty/coerce/inst，不报诊断，不写五张注解表，不动
 * instUndet/assocAmbig/assocOverlap/typeIdEntries/gatedPending/reportedConstCycles，
 * 不计 skip。用于 check() 需要先知道结果类型再决定期望类型下传的两阶段场景。
 */
export function probeType(dc: DeclCheckCtx, e: Expr, env: ReadonlyMap<string, TypeExpr>): TypeExpr | null {
  probeBegin();
  try {
    return synth(dc, e, env);
  } finally {
    probeEnd();
  }
}

export interface ResolveExprOpts {
  readonly hint?: TypeExpr | null;
  readonly peer?: Expr | null;
  readonly allowFallback: boolean;
  readonly depth?: number;
}

/**
 * G-41（core/01 §1.1 第 2、4 条，Q3 来源感知格）：泛型构造（结构体 / 记录变体）字段形参两阶段合一。
 * 先收集全部有约束字段（allowFallback=false）按 joinCompatTy 合并；
 * 仍未定时再按带来源掩码的 resolveExprTypeFlex 统一收集兜底候选并经 joinFlexFallbackTy 合并，
 * 既保持字段顺序无关，又阻止已定型 i64 字段被静默并入 f64。
 */
export function inferCtorFieldArg(
  dc: DeclCheckCtx,
  fields: readonly { readonly name: string; readonly type: TypeExpr }[],
  inits: readonly { readonly name: string; readonly value: Expr | null }[],
  tp: TypeParam,
  env: ReadonlyMap<string, TypeExpr>,
): TypeExpr | null {
  const matchConstArr = (fTy: TypeExpr, valExpr: Expr, vt: TypeExpr): TypeExpr | null => {
    if (tp.isConst && fTy.kind === "TypeArray" && fTy.lenExpr?.kind === "IdentExpr" && fTy.lenExpr.name === tp.name && vt.kind === "TypeArray") {
      const lenE = vt.lenExpr
        ?? (vt.len !== "" ? ({ kind: "LiteralExpr", litKind: "int", value: vt.len, span: valExpr.span } as unknown as Expr) : null);
      if (lenE !== null) return { kind: "TypeConstArg", expr: lenE, span: valExpr.span } as TypeExpr;
    }
    return null;
  };
  let constrained: TypeExpr | null = null;
  for (const f of fields) {
    const fi = inits.find((x) => x.name === f.name);
    if (!fi?.value) continue;
    const vt = expandTypeAlias(dc, resolveExprType(dc, fi.value, env, { allowFallback: false }));
    if (vt === null) continue;
    const m = unifyForParam(dc, f.type, vt, tp, fi.value.span) ?? matchConstArr(f.type, fi.value, vt);
    if (m === null) continue;
    if (constrained === null) {
      constrained = m;
    } else {
      const joined = joinCompatTy(dc, constrained, m);
      if (joined !== null) constrained = joined;
    }
  }
  if (constrained !== null) return constrained;
  let chosen: FlexType | null = null;
  for (const f of fields) {
    const fi = inits.find((x) => x.name === f.name);
    if (!fi?.value) continue;
    const vf = resolveExprTypeFlex(dc, fi.value, env, { allowFallback: true });
    if (vf === null) continue;
    const vt = expandTypeAlias(dc, vf.ty) ?? vf.ty;
    const af: FlexType = { ty: vt, mask: vf.mask };
    const m = unifyFlexForParam(dc, f.type, af, tp, fi.value.span)
      ?? (() => { const ca = matchConstArr(f.type, fi.value, vt); return ca !== null ? fixedFlex(ca) : null; })();
    if (m === null) continue;
    if (chosen === null) {
      chosen = m;
    } else {
      const joined = joinFlexFallbackTy(dc, chosen, m);
      if (joined !== null) chosen = joined;
    }
  }
  return chosen?.ty ?? null;
}

/** 表达式是否可作为未约束字面量延迟到对侧/回退定型（排除未声明名、坏字段访问等不可证非字面量） */
const isDeferrableLitExpr = (e: Expr, d = 0): boolean => {
  if (d > 24) return false;
  if (e.kind === "OwnExpr") return isDeferrableLitExpr(e.inner, d + 1);
  if (literalOnly(e)) return true;
  if (e.kind === "TupleExpr") return e.items.some((x) => isDeferrableLitExpr(x, d + 1));
  if (e.kind === "ArrayLitExpr") return e.items.length === 0 || e.items.some((x) => isDeferrableLitExpr(x, d + 1));
  const sh = shellOf(e);
  if (sh !== null) {
    return sh.arms.some((a) =>
      a.kind === "block" ? (a.block.tail !== null && isDeferrableLitExpr(a.block.tail, d + 1))
      : a.kind === "expr" ? isDeferrableLitExpr(a.expr, d + 1)
      : false,
    );
  }
  return false;
};

/**
 * G-41（core/01 §1.1 / §1.4，设计卡 §3.1 + Q3 来源感知格）：唯一字面量/表达式定型与自然型回退入口。
 * 纯只读（顶层入口包在 probeBegin/probeEnd 内，不写 ty、不报诊断、不改 ledger）。
 * `resolveExprTypeFlex` 同步返回类型与递归来源掩码 `FlexMask`；`resolveExprType` 为其薄包装。
 */
export function resolveExprTypeFlex(
  dc: DeclCheckCtx,
  e: Expr,
  env: ReadonlyMap<string, TypeExpr>,
  opts: ResolveExprOpts,
): FlexType | null {
  const depth = opts.depth ?? 0;
  if (depth === 0 && !probing()) {
    probeBegin();
    try {
      return resolveExprTypeFlexInner(dc, e, env, opts, 0);
    } finally {
      probeEnd();
    }
  }
  return resolveExprTypeFlexInner(dc, e, env, opts, depth);
}

export function resolveExprType(
  dc: DeclCheckCtx,
  e: Expr,
  env: ReadonlyMap<string, TypeExpr>,
  opts: ResolveExprOpts,
): TypeExpr | null {
  return resolveExprTypeFlex(dc, e, env, opts)?.ty ?? null;
}

function resolveExprTypeFlexInner(
  dc: DeclCheckCtx,
  e: Expr,
  env: ReadonlyMap<string, TypeExpr>,
  opts: ResolveExprOpts,
  depth: number,
): FlexType | null {
  if (depth > 24) return null;
  if (e.kind === "OwnExpr") return resolveExprTypeFlexInner(dc, e.inner, env, opts, depth + 1);
  // 1) 已有约束静态类型（synth 严格不含数值自然型回退），始终优先于 hint / peer / 回退且来源为 fixed
  const syn = synth(dc, e, env);
  if (syn !== null) return fixedFlex(syn);

  const { allowFallback } = opts;
  const rawHint = opts.hint !== undefined && opts.hint !== null ? (expandTypeAlias(dc, opts.hint) ?? opts.hint) : null;
  const unwrappedHint =
    rawHint?.kind === "TypeResult" ? (expandTypeAlias(dc, rawHint.ok) ?? rawHint.ok)
    : rawHint;
  const hintNoNull =
    unwrappedHint?.kind === "TypeNullable" ? (expandTypeAlias(dc, unwrappedHint.inner) ?? unwrappedHint.inner)
    : unwrappedHint;
  const peer = opts.peer ?? null;

  // 2) 控制流壳（if / match / catch / ??）
  const sh = shellOf(e);
  if (sh !== null) {
    const NEVERTY: TypeExpr = { kind: "TypeName", path: ["never"], segArgs: [[]], span: e.span } as TypeName;
    const VOIDTY: TypeExpr = { kind: "TypeName", path: ["void"], segArgs: [[]], span: e.span } as TypeName;
    const okOf = (t: TypeExpr | null | undefined): TypeExpr | null =>
      t === null || t === undefined ? null : t.kind === "TypeResult" ? t.ok : t.kind === "TypeNullable" ? t.inner : t;
    if (sh.form === "catch") {
      const inner = sh.arms[0]!;
      const r = inner.kind === "unwrap"
        ? okOf(resolveExprTypeFlexInner(dc, inner.expr, env, { hint: opts.hint, allowFallback }, depth + 1)?.ty)
        : null;
      return r !== null ? fixedFlex(r) : null;
    }
    if (sh.form === "coalesce") {
      const left = (sh.arms[0] as Extract<ShellArm, { kind: "unwrap" }>).expr;
      const right = (sh.arms[1] as Extract<ShellArm, { kind: "expr" }>).expr;
      const lt0 = synth(dc, left, env);
      const lt2 = expandTypeAlias(dc, lt0);
      const unwrapped = lt2?.kind === "TypeNullable" ? lt2.inner : lt2;
      if (unwrapped !== null && unwrapped !== undefined) return fixedFlex(unwrapped);
      if (lt0 === null && !literalOnly(left)) return null;
      return resolveExprTypeFlexInner(dc, right, env, { hint: opts.hint, allowFallback }, depth + 1);
    }
    // if / match：match 的被匹配式无外层期望，始终按自身（含自然型回退）定型
    if (sh.scrutinee !== null && resolveExprTypeFlexInner(dc, sh.scrutinee, env, { allowFallback: true }, depth + 1) === null) return null;
    // 先尝试各臂约束合流（或按 hint 定向）
    const armExprs: { expr: Expr | null; aenv: ReadonlyMap<string, TypeExpr>; fixed: TypeExpr | null }[] = [];
    for (const a of sh.arms) {
      if (a.kind === "missing") return null;
      if (a.kind === "block") {
        const benv = shellArmEnv(dc, a, env, e.span);
        if (a.block.tail !== null) armExprs.push({ expr: a.block.tail, aenv: benv, fixed: null });
        else if (blockDiverges(dc, a.block, benv)) armExprs.push({ expr: null, aenv: benv, fixed: NEVERTY });
        else if (sh.form === "match") armExprs.push({ expr: null, aenv: benv, fixed: VOIDTY });
        else return null;
      } else if (a.kind === "expr") {
        armExprs.push({ expr: a.expr, aenv: shellArmEnv(dc, a, env, e.span), fixed: null });
      } else {
        return null;
      }
    }
    // Pass 1：仅合并已约束臂（或带 hint 时的定向臂）
    let ty: TypeExpr | null = null;
    let hasUnconstrained = false;
    for (const arm of armExprs) {
      const t = arm.expr !== null
        ? (resolveExprTypeFlexInner(dc, arm.expr, arm.aenv, { hint: opts.hint, allowFallback: false }, depth + 1)?.ty ?? null)
        : arm.fixed;
      if (isNeverTy(t)) continue;
      if (t === null) {
        if (arm.expr !== null && isDeferrableLitExpr(arm.expr)) { hasUnconstrained = true; continue; }
        return null;
      }
      if (ty === null) { ty = t; continue; }
      const joined = joinCompatTy(dc, ty, t);
      if (joined === null) return null;
      ty = joined;
    }
    if (ty !== null) {
      if (hasUnconstrained) {
        for (const arm of armExprs) {
          if (arm.expr === null) continue;
          const t = resolveExprTypeFlexInner(dc, arm.expr, arm.aenv, { hint: ty, allowFallback: false }, depth + 1);
          if (t === null && !isNeverTy(t)) return null;
        }
      }
      return fixedFlex(ty);
    }
    if (!hasUnconstrained) return fixedFlex(NEVERTY);
    if (!allowFallback) return null;
    // Pass 2：无任何约束臂时才回退自然型；按来源感知格 joinFlexFallbackTy 合并，任一臂无自然型或不相容 → 返回 null
    let fbTy: FlexType | null = null;
    for (const arm of armExprs) {
      const r = arm.expr !== null
        ? resolveExprTypeFlexInner(dc, arm.expr, arm.aenv, { hint: opts.hint, allowFallback: true }, depth + 1)
        : (arm.fixed !== null ? fixedFlex(arm.fixed) : null);
      if (r !== null && isNeverTy(r.ty)) continue;
      if (r === null) return null;
      if (fbTy === null) { fbTy = r; continue; }
      const joined = joinFlexFallbackTy(dc, fbTy, r);
      if (joined === null) return null;
      fbTy = joined;
    }
    return fbTy ?? fixedFlex(NEVERTY);
  }

  switch (e.kind) {
    case "LiteralExpr": {
      if (hintNoNull !== null) {
        const sn = scalarOf(hintNoNull);
        if (e.litKind === "int" && sn !== null && (sn in INT_RANGES || FLOATS.has(sn))) return fixedFlex(nameTy(sn, e.span));
        if (e.litKind === "float" && sn !== null && (FLOATS.has(sn) || sn in INT_RANGES)) return fixedFlex(nameTy(sn, e.span));
        if (e.litKind === "bool" && sn === "bool") return fixedFlex(nameTy("bool", e.span));
        if (e.litKind === "char" && sn === "char") return fixedFlex(nameTy("char", e.span));
        if (e.litKind === "string" && hintNoNull.kind === "TypeName" && STR_NAMES.has(nomName(hintNoNull))) return fixedFlex(hintNoNull);
      }
      if (!allowFallback) return null;
      const nat = inferLiteralTargetType(e);
      if (nat === null) return null;
      const mask: FlexMask = e.litKind === "int" ? "flexInt" : e.litKind === "float" ? "flexFloat" : "fixed";
      return { ty: nat, mask };
    }
    case "NullExpr": {
      if (unwrappedHint !== null && literalCompat(dc, unwrappedHint, "null")) return fixedFlex(unwrappedHint);
      // null 无自然型（core/01 §1.4 第 3 条）
      return null;
    }
    case "UnaryExpr": {
      if (e.op === "!") return fixedFlex({ kind: "TypeName", path: ["bool"], segArgs: [[]], span: e.span } as TypeName);
      if (e.op === "-") {
        return resolveExprTypeFlexInner(dc, e.operand, env, { hint: opts.hint, allowFallback }, depth + 1);
      }
      if (e.op === "~") {
        const opR = resolveExprTypeFlexInner(dc, e.operand, env, { hint: opts.hint, allowFallback }, depth + 1);
        return opR !== null ? fixedFlex(opR.ty) : null;
      }
      return null;
    }
    case "BinaryExpr": {
      if (e.op === ".." || e.op === "..=") {
        const epHint =
          hintNoNull !== null && hintNoNull.kind === "TypeName" && (nomName(hintNoNull) === "Range" || nomName(hintNoNull) === "RangeInclusive")
            ? (hintNoNull.segArgs[hintNoNull.segArgs.length - 1]?.[0] ?? null)
            : null;
        const epC =
          (resolveExprTypeFlexInner(dc, e.left, env, { allowFallback: false }, depth + 1)?.ty ?? null) ??
          (resolveExprTypeFlexInner(dc, e.right, env, { allowFallback: false }, depth + 1)?.ty ?? null) ??
          epHint;
        let ep = epC;
        if (ep === null && allowFallback) {
          const lFb = resolveExprTypeFlexInner(dc, e.left, env, { allowFallback: true }, depth + 1);
          const rFb = resolveExprTypeFlexInner(dc, e.right, env, { allowFallback: true }, depth + 1);
          ep = lFb !== null && rFb !== null ? (joinFlexFallbackTy(dc, lFb, rFb)?.ty ?? lFb.ty) : (lFb?.ty ?? rFb?.ty ?? null);
        }
        if (ep === null) return null;
        return fixedFlex({
          kind: "TypeName",
          path: [e.op === "..=" ? "RangeInclusive" : "Range"],
          segArgs: [[ep]],
          span: e.span,
        } as TypeName);
      }
      if (e.op === "<<" || e.op === ">>") {
        const r = resolveExprTypeFlexInner(dc, e.left, env, { hint: opts.hint, allowFallback }, depth + 1);
        return r !== null ? fixedFlex(r.ty) : null;
      }
      if (e.op === "+" || e.op === "-" || e.op === "*" || e.op === "/" || e.op === "%" || e.op === "&" || e.op === "|" || e.op === "^") {
        const isBitOp = e.op === "&" || e.op === "|" || e.op === "^";
        const lC = resolveExprTypeFlexInner(dc, e.left, env, { allowFallback: false }, depth + 1)?.ty ?? null;
        const rC = resolveExprTypeFlexInner(dc, e.right, env, { allowFallback: false }, depth + 1)?.ty ?? null;
        const l0 = lC ?? (resolveExprTypeFlexInner(dc, e.left, env, { hint: rC ?? opts.hint, allowFallback: false }, depth + 1)?.ty ?? null);
        const r0 = rC ?? (resolveExprTypeFlexInner(dc, e.right, env, { hint: l0 ?? opts.hint, allowFallback: false }, depth + 1)?.ty ?? null);
        let l: TypeExpr | null = l0;
        let r: TypeExpr | null = r0;
        let resMask: FlexMask = "fixed";
        if (allowFallback) {
          if (l0 === null && r0 === null) {
            const lFb = resolveExprTypeFlexInner(dc, e.left, env, { hint: opts.hint, allowFallback: true }, depth + 1);
            const rFb = resolveExprTypeFlexInner(dc, e.right, env, { hint: opts.hint, allowFallback: true }, depth + 1);
            const common = lFb !== null && rFb !== null ? joinFlexFallbackTy(dc, lFb, rFb) : null;
            if (common !== null) {
              l = common.ty;
              r = common.ty;
              resMask = isBitOp ? "fixed" : common.mask;
            } else {
              l = lFb?.ty ?? null;
              r = rFb?.ty ?? null;
            }
          } else {
            l = l0 ?? (resolveExprTypeFlexInner(dc, e.left, env, { hint: r0 ?? opts.hint, allowFallback: true }, depth + 1)?.ty ?? null);
            r = r0 ?? (resolveExprTypeFlexInner(dc, e.right, env, { hint: l ?? opts.hint, allowFallback: true }, depth + 1)?.ty ?? null);
          }
        }
        if (l === null || r === null) {
          // 约束侧存在但另一侧是 null 等无自然型字面量时不伪造结果型
          if (lC === null && rC === null) return null;
          if (e.left.kind === "NullExpr" || e.right.kind === "NullExpr") return null;
          const one = l ?? r;
          return one !== null ? fixedFlex(one) : null;
        }
        const lx = expandTypeAlias(dc, l) ?? l;
        // D204：容器等内建不支持该算符时失败关闭返回 OPAQUE，避免外层比较叠报 E0345/E0312
        if (BINARY_ARITH_BIT_OPS.has(e.op) && builtinLacksOperator(lx, e.op)) return fixedFlex(OPAQUE);
        const joined = joinCompatTy(dc, l, r);
        if (joined !== null) return { ty: joined, mask: resMask };
        if (literalOnly(e.left) && scalarLiteralOnly(e.left)) {
          const fam = literalFamily(e.left);
          if (fam !== null && literalCompat(dc, r, fam)) return fixedFlex(r);
        }
        return { ty: l, mask: resMask };
      }
      return null;
    }
    case "TupleExpr": {
      const hintTuple = hintNoNull?.kind === "TypeTuple" && hintNoNull.items.length === e.items.length ? hintNoNull : null;
      const peerTuple = peer?.kind === "TupleExpr" && peer.items.length === e.items.length ? peer : null;
      const items: TypeExpr[] = [];
      const masks: FlexMask[] = [];
      for (let i = 0; i < e.items.length; i++) {
        const it = e.items[i]!;
        const pHint = hintTuple !== null ? hintTuple.items[i]! : null;
        const pPeer = peerTuple !== null ? peerTuple.items[i]! : null;
        const pPeerTy = pHint ?? (pPeer !== null ? (resolveExprTypeFlexInner(dc, pPeer, env, { allowFallback: false }, depth + 1)?.ty ?? null) : null);
        let r = resolveExprTypeFlexInner(dc, it, env, { hint: pPeerTy, peer: pPeer, allowFallback: false }, depth + 1);
        if (r === null && allowFallback) {
          r = resolveExprTypeFlexInner(dc, it, env, { hint: pPeerTy, peer: pPeer, allowFallback: true }, depth + 1);
        }
        if (r === null) return null;
        items.push(r.ty);
        masks.push(r.mask);
      }
      return { ty: { kind: "TypeTuple", items, span: e.span } as TypeExpr, mask: { kind: "tuple", items: masks } };
    }
    case "ArrayLitExpr": {
      let hintElem: TypeExpr | null = null;
      if (hintNoNull?.kind === "TypeArray") {
        const hLen = lenValOf(dc, hintNoNull);
        if (hLen === null || hLen === BigInt(e.items.length)) hintElem = hintNoNull.elem;
      }
      if (e.items.length === 0) {
        // 空数组 [] 无自然型，仅在有定长 [0]T 上下文时定型（P-25：不隐式兼容 []T）
        return hintElem !== null ? fixedFlex({ kind: "TypeArray", len: "0", elem: hintElem, span: e.span } as TypeExpr) : null;
      }
      // Pass 1：先从同数组内已约束元素合并元素类型（顺序无关）
      let elem: TypeExpr | null = null;
      for (const it of e.items) {
        const t = resolveExprTypeFlexInner(dc, it, env, { allowFallback: false }, depth + 1)?.ty ?? null;
        if (t === null) continue;
        if (elem === null) { elem = t; continue; }
        const joined = joinCompatTy(dc, elem, t);
        if (joined === null) return null;
        elem = joined;
      }
      if (elem !== null) {
        return fixedFlex({ kind: "TypeArray", len: String(e.items.length), elem, span: e.span } as TypeExpr);
      }
      // Pass 1.5：无已约束元素时按对侧 / 期望 hint 定向（D288：`a == [1, 2]`、`a == [(1, 2)]`）
      if (hintElem !== null) {
        return fixedFlex({ kind: "TypeArray", len: String(e.items.length), elem: hintElem, span: e.span } as TypeExpr);
      }
      // Pass 1.6：若对侧是同形数组字面量，先探对侧约束元素
      if (peer?.kind === "ArrayLitExpr" && peer.items.length === e.items.length) {
        const pt = resolveExprTypeFlexInner(dc, peer, env, { allowFallback: false }, depth + 1)?.ty ?? null;
        if (pt?.kind === "TypeArray") {
          return fixedFlex({ kind: "TypeArray", len: String(e.items.length), elem: pt.elem, span: e.span } as TypeExpr);
        }
      }
      if (!allowFallback) return null;
      // Pass 2：无任何约束时按来源感知格 joinFlexFallbackTy 递归合并元素；任一元素无自然型或不相容 → 返回 null
      let fbElem: FlexType | null = null;
      for (const it of e.items) {
        const r = resolveExprTypeFlexInner(dc, it, env, { allowFallback: true }, depth + 1);
        if (r === null) return null;
        if (fbElem === null) { fbElem = r; continue; }
        const joined = joinFlexFallbackTy(dc, fbElem, r);
        if (joined === null) return null;
        fbElem = joined;
      }
      return fbElem !== null
        ? { ty: { kind: "TypeArray", len: String(e.items.length), elem: fbElem.ty, span: e.span } as TypeExpr, mask: { kind: "array", elem: fbElem.mask } }
        : null;
    }
    case "CastExpr": {
      const ct = e.checked
        ? wrapBuiltinRet(expandTypeAlias(dc, e.toType) ?? e.toType, "CastError", e.span)
        : (expandTypeAlias(dc, e.toType) ?? e.toType);
      return ct !== null ? fixedFlex(ct) : null;
    }
    default:
      return null;
  }
}

/**
 * S5b2-2 + G-41：壳的约束定型——仅合并有约束的臂，不抢先对无约束字面量取自然型 i64 / f64
 * （`if c { 1 } else { x }` 在 `x: i32` 时定为 `i32` 而非 `i64`；全无约束字面量臂返回 null，交外层或 resolveExprType 回退）。
 */
export function synthShell(dc: DeclCheckCtx, e: Expr, sh: Shell, env: ReadonlyMap<string, TypeExpr>): TypeExpr | null {
  const NEVERTY: TypeExpr = { kind: "TypeName", path: ["never"], segArgs: [[]], span: e.span } as TypeName;
  const VOIDTY: TypeExpr = { kind: "TypeName", path: ["void"], segArgs: [[]], span: e.span } as TypeName;
  const okOf = (t: TypeExpr | null | undefined): TypeExpr | null =>
    t === null || t === undefined ? null : t.kind === "TypeResult" ? t.ok : t.kind === "TypeNullable" ? t.inner : t;
  if (sh.form === "catch") {
    const inner = sh.arms[0]!;
      return inner.kind === "unwrap" ? okOf(synth(dc, inner.expr, env)) : null;
    }
  if (sh.form === "coalesce") {
    const left = (sh.arms[0] as Extract<ShellArm, { kind: "unwrap" }>).expr;
    const right = (sh.arms[1] as Extract<ShellArm, { kind: "expr" }>).expr;
    const lt0 = synth(dc, left, env);
    const lt2 = expandTypeAlias(dc, lt0);
    const unwrapped = lt2?.kind === "TypeNullable" ? lt2.inner : lt2;
    const rt = synth(dc, right, env);
    if (unwrapped !== null && unwrapped !== undefined) {
      if (rt !== null && rt !== undefined && !compat(dc, unwrapped, rt) && !compat(dc, rt, unwrapped)) {
        diag(dc, E0345, `?? 两侧类型 \`${showType(dc, unwrapped)}\` 与 \`${showType(dc, rt)}\` 不相同`, e.span);
        return null;
      }
      if (rt === null && right.kind === "LiteralExpr" && !literalCompat(dc, unwrapped, right.litKind)) {
        diag(dc, E0345, `?? 两侧类型 \`${showType(dc, unwrapped)}\` 与 \`${right.litKind} 字面量\` 不相同`, e.span);
        return null;
      }
      return unwrapped;
    }
    // S2.1b-3 复验 B1：左侧是非字面量且推不出 → null 收口（`v.foo ?? n` 不能白拿右侧类型）
    if (lt0 === null && !literalOnly(left)) return null;
    return rt;
  }
  // if / match
  if (sh.scrutinee !== null && resolveExprType(dc, sh.scrutinee, env, { allowFallback: true }) === null) return null;
  let ty: TypeExpr | null = null;
  const deferred: Expr[] = [];
  for (const a of sh.arms) {
    let t: TypeExpr | null;
    let armExpr: Expr | null = null;
    if (a.kind === "missing") t = null;
    else if (a.kind === "block") {
      const benv = shellArmEnv(dc, a, env, e.span);
      if (a.block.tail !== null) {
        armExpr = a.block.tail;
        t = synth(dc, a.block.tail, benv);
      } else {
        t = blockDiverges(dc, a.block, benv) ? NEVERTY : sh.form === "match" ? VOIDTY : null;
      }
    } else if (a.kind === "expr") {
      armExpr = a.expr;
      t = synth(dc, a.expr, shellArmEnv(dc, a, env, e.span));
    } else t = null;
    if (isNeverTy(t)) continue;
    if (t === null) {
      if (armExpr !== null && isDeferrableLitExpr(armExpr)) {
        deferred.push(armExpr);
        continue;
      }
      return null;
    }
    if (ty === null) { ty = t; continue; }
    if (compat(dc, ty, t)) continue;
    if (compat(dc, t, ty)) { ty = t; continue; }
      if (sh.form === "if") diag(dc, E0345, `if 两臂类型 \`${showType(dc, ty)}\` 与 \`${showType(dc, t)}\` 不相同`, e.span);
    return null;
  }
  if (ty === null) return deferred.length > 0 ? null : NEVERTY;
  for (const d of deferred) {
    const fam = literalFamily(d);
    if (fam !== null && !literalCompat(dc, ty, fam)) {
      if (sh.form === "if") diag(dc, E0345, `if 两臂类型 \`${showType(dc, ty)}\` 与 \`${fam === "null" ? "null" : `${fam} 字面量`}\` 不相同`, e.span);
      return null;
    }
  }
  return ty;
}

/** 轻量类型推导（只覆盖约束来源需要的形态；推不出 → null） */
export function synthRaw(dc: DeclCheckCtx, e: Expr, env: ReadonlyMap<string, TypeExpr>): TypeExpr | null {
  // S5b2-2：控制流壳经通用拆解合流定型（synthShell），本函数不再按壳的节点种类分派
  {
    const sh = shellOf(e);
    if (sh !== null) return synthShell(dc, e, sh, env);
  }
  switch (e.kind) {
    case "IdentExpr": {
      const local = env.get(e.name);
      if (local !== undefined) return expandTypeAlias(dc, local);
      const cp = dc.state.ctx.constParams.get(e.name);
      if (cp !== undefined) return expandTypeAlias(dc, cp);
      const cd = dc.in.idx.constDecls.get(identName(e));
      if (cd !== undefined) return expandTypeAlias(dc, cd.type);
      // S2.1b-3 复验 M3：顶层 static 名字按声明类型定型（`COUNTER.read(...)` 等）
      const sd = dc.in.idx.statics.get(identName(e));
      if (sd !== undefined && sd.type !== null) return expandTypeAlias(dc, sd.type) ?? sd.type;
      // S2.1b-3：顶层函数名作值（`val g = helper`）定型为 fn 类型
      const fd = dc.in.idx.fns.get(identName(e));
      if (fd !== undefined) {
        return {
          kind: "TypeFn",
          params: fd.params.map((p) => p.type ?? OPAQUE),
          paramModes: fd.params.map((p) => p.mode),
          ret: fd.ret ?? ({ type: { kind: "TypeName", path: ["void"], segArgs: [[]], span: e.span } as TypeExpr, error: null }),
          span: e.span,
        } as TypeExpr;
      }
      return null;
      }
    case "SelfExpr": return expandTypeAlias(dc, env.get("self") ?? null);
    case "OwnExpr": return synth(dc, e.inner, env);
    case "NullExpr": return null;
    case "TupleExpr": {
      // S2.1b-3：元组逐元定型（任一元推不出 → null）
      const items: TypeExpr[] = [];
      for (const x of e.items) { const t = synth(dc, x, env); if (t === null) return null; items.push(t); }
      return { kind: "TypeTuple", items, span: e.span } as TypeExpr;
    }
    case "TypeQueryExpr":
      return e.op === "typeid" ? U64 : USIZE;
    case "UnaryExpr": {
      if (e.op === "!") {
        const ot0 = synth(dc, e.operand, env);
        // 二次复验 R-B3：`!` 的操作数须可证——`!v.foo` 不能凭返回 bool 蒙混
        if (ot0 === null && !literalOnly(e.operand)) return null;
        // `!` 不在 @operator 白名单（声明处 E0112），恒为内建 bool（设计卡 §3.5）
        return { kind: "TypeName", path: ["bool"], segArgs: [[]], span: e.span } as TypeName;
      }
      if (e.op === "-" || e.op === "~") {
        const ot0 = synth(dc, e.operand, env);
        // 设计卡 §3.5（M2）：与 checkRulesAt 共用 unaryOp，失败关闭时给 null，不回退成操作数类型
        return ot0 === null ? null : unaryOp(dc, ot0, e.op, e.span, e).ty;
      }
      if (e.op === "*") {
        // P-28：`*e` 的类型是 `heap T` / `borrow T` 的内层 `T`；操作数不可解引用时失败关闭（诊断在 checkRules 报一次）
        return derefOf(dc, synth(dc, e.operand, env), e.span, false)?.inner ?? null;
      }
        return null;
    }
      case "BinaryExpr": {
      if (e.op === ".." || e.op === "..=") {
        // G-41：区间端点只从已约束端点推导；全字面量区间留由期望类型或 resolveExprType 自然型回退
        const ep = synth(dc, e.left, env) ?? synth(dc, e.right, env);
        if (ep === null) return null;
        return {
          kind: "TypeName",
            path: [e.op === "..=" ? "RangeInclusive" : "Range"],
          segArgs: [[ep]],
          span: e.span,
        } as TypeName;
      }
      const lt0 = synth(dc, e.left, env);
        const lt = lt0?.kind === "TypeRef" && lt0.ctor === "heap" ? lt0.inner : lt0;
      if (lt?.kind === "TypeName") {
        // 设计卡 §3.5：用户算符经唯一入口 opCallOf；失败关闭时给 null
        const r = opCallOf(dc, lt, e.op, 2, e.span, { node: e });
        if (r.k === "user") return r.ret;
        if (r.k === "declBad") return OPAQUE;
        if (r.k === "missing") return null;
      }
      // 台账 D204：左操作数是内建不开放该算符的类型（guard `borrow T`、`Vec`、元组、`T?` 等，`builtinLacksOperator`）时，checkRules 已按同一判定报过一次 E0339（唯一报点），
      // 结果定型为 OPAQUE（失败关闭、与 declBad 同口径）：绑定初值 / 实参位不再按“左操作数类型进不了目标位置”叠报 E0345
      if (BINARY_ARITH_BIT_OPS.has(e.op) && lt !== null && builtinLacksOperator(expandTypeAlias(dc, lt) ?? lt, e.op)) return OPAQUE;
      if (e.op === "+" || e.op === "-" || e.op === "*" || e.op === "/" || e.op === "%" || e.op === "&" || e.op === "|" || e.op === "^") {
        const rt0 = synth(dc, e.right, env);
          const rt = rt0?.kind === "TypeRef" && rt0.ctor === "heap" ? rt0.inner : rt0;
        return lt ?? rt;
      }
      if (e.op === "<<" || e.op === ">>") {
        return lt;
      }
      if (e.op === "==" || e.op === "!=" || e.op === "<" || e.op === "<=" || e.op === ">" || e.op === ">=" || e.op === "&&" || e.op === "||") {
        return { kind: "TypeName", path: ["bool"], segArgs: [[]], span: e.span } as TypeName;
      }
      return null;
    }
    case "CastExpr": {
      // 二次复验 R-B3：`as` 的操作数须可证——`v.foo.as<i64>()` 不能凭目标型蒙混
      const tt = synth(dc, e.target, env);
      if (tt === null && !literalOnly(e.target)) return null;
      return e.checked ? wrapBuiltinRet(expandTypeAlias(dc, e.toType) ?? e.toType, "CastError", e.span) : (expandTypeAlias(dc, e.toType) ?? e.toType);
    }
      case "OldExpr": return synth(dc, e.inner, env);
    case "PropagateExpr": {
        const t = synth(dc, e.inner, env);
        if (t?.kind === "TypeResult") return t.ok;
      if (t?.kind === "TypeNullable") return t.inner;
      return t;
      }
    case "ResultExpr": return dc.state.ctx.ret;
    case "FieldExpr": {
      // 模块限定路径（D48）：成员那一节点——常量 / 静态按声明类型，函数按 fn 类型，类型不是值；类型成员之后的一段与本地 `T.X` 同判
      const mr = dc.in.declRefs.get(e);
      if (mr !== undefined) {
        if (mr.rest.length === 0) {
          const d = mr.member.decl;
            if (d !== null && (d.kind === "ConstDecl" || d.kind === "StaticDecl")) return d.type !== null ? expandTypeAlias(dc, d.type) ?? d.type : null;
          if (d !== null && d.kind === "FnDecl") {
            return {
              kind: "TypeFn",
              params: d.params.map((p) => p.type ?? OPAQUE),
              paramModes: d.params.map((p) => p.mode),
              ret: d.ret ?? ({ type: { kind: "TypeName", path: ["void"], segArgs: [[]], span: e.span } as TypeExpr, error: null }),
              span: e.span,
            } as TypeExpr;
          }
          return null;
        }
      }
        const narrowed = e.target.kind === "IdentExpr" || e.target.kind === "SelfExpr" || e.target.kind === "FieldExpr" ? placeKey(e) : null;
      if (narrowed !== null && env.has(narrowed)) return expandTypeAlias(dc, env.get(narrowed)!);
      const hostName1 = typeHostNameOf(dc, e.target, env);
      if (hostName1 !== null) {
        const host = resolveNominalHost(dc, hostName1);
        if (dc.state.ctx.typeParams.has(host)) {
          const cands = dc.state.ctx.typeParamSets.get(host);
          if (cands !== undefined && cands.size > 0) {
            const candList = candTypes(cands);
            const allSelfConst = candList.every((c) => {
              const ch = typeHeadName(c);
              const bt = BUILTIN_CONST_MAP[`${ch}.${e.name}`];
              if (bt !== undefined) return bt === ch;
              const cd = candConstDecl(dc, c, e.name);
              return cd !== null && cd.type.kind === "TypeName" && nomName(cd.type) === ch;
            });
            if (allSelfConst) {
              return { kind: "TypeName", path: [host], segArgs: [[]], span: e.span } as TypeName;
              }
              const firstBt = BUILTIN_CONST_MAP[`${typeHeadName(candList[0]!)}.${e.name}`];
            if (firstBt !== undefined && candList.every((c) => BUILTIN_CONST_MAP[`${typeHeadName(c)}.${e.name}`] === firstBt)) {
              return { kind: "TypeName", path: [firstBt], segArgs: [[]], span: e.span } as TypeName;
            }
            }
        }
        const cTy = BUILTIN_CONST_MAP[`${host}.${e.name}`];
        if (cTy !== undefined) return { kind: "TypeName", path: [cTy], segArgs: [[]], span: e.span } as TypeName;
        // P-24 IT-5：`W.K` 不写类型实参。同一类型头下多个 impl 提供同名常量 → E0518；
        // 唯一候选且目标具体（`impl W<i32> { const K }`）时直选实体（implId 记注解给 gen）
        {
          const kc = (dc.in.idx.implConsts.get(e.name) ?? []).filter((cp) => cp.entity.head === normHead(host) && cp.entity.trait === null);
            if (kc.length > 1) {
              diag(dc, E0518, `经类型头 \`${host}\` 访问关联常量 \`${e.name}\` 时有 ${kc.length} 个 impl 目标提供，无法唯一选定`, e.span);
            return expandTypeAlias(dc, kc[0]!.decl.type);
          }
          if (kc.length === 1 && kc[0]!.entity.tps.length === 0) {
            const cp = kc[0]!;
            noteCall(dc, e, { recvTy: null, implArgs: [], dictArgs: [], recvDicts: false, implId: implIdOf(cp.entity) }, [], null);
            return expandTypeAlias(dc, cp.decl.type);
            }
          }
        const assocCd = dc.in.idx.constDecls.get(`${host}.${e.name}`);
        if (assocCd !== undefined) return expandTypeAlias(dc, assocCd.type);
        const vi = dc.in.idx.variants.get(`${host}.${e.name}`);
        if (vi !== undefined && vi.variant.tuplePayload === null && vi.variant.recordPayload === null) {
          return { kind: "TypeName", path: [vi.ownerName], segArgs: [[]], span: e.span } as TypeName;
        }
      }
      const bt = expandTypeAlias(dc, synth(dc, e.target, env) ?? resolveExprType(dc, e.target, env, { allowFallback: true }));
      if (isArenaRef(bt) || isStrongGc(bt)) {
        return memberTyOf(dc, expandTypeAlias(dc, bt.inner) ?? bt.inner, e.name);
      }
      return memberTyOf(dc, bt, e.name);
    }
    case "CallExpr":
      // S5d（台账 T5）：管道去糖后的调用与直接调用同一条定型规则
        return expandTypeAlias(dc, sigOf(dc, e, env)?.ret ?? null);
    case "OptChainExpr": {
      // S2.1b-3：`a?.m` 定型为成员类型的可空包（`T?` 上字段访问 → `M?`）
      // 三次复验 R3-B4：成员本身可空时压平——`a?.b`（`b: B?`）是 `B?` 不是 `B??`（core/01 `p == null` 整体 null）
      const t0 = expandTypeAlias(dc, synth(dc, e.target, env));
      const inn = t0?.kind === "TypeNullable" ? t0.inner : t0;
      const bt0 = inn?.kind === "TypeRef" && (inn.ctor === "heap" || isStrongGc(inn)) ? inn.inner : inn;
      const m = memberTyOf(dc, bt0 ?? null, e.name);
        if (m === null) return null;
      return m.kind === "TypeNullable" ? m : ({ kind: "TypeNullable", inner: m, span: e.span } as TypeExpr);
    }
    case "IndexExpr": {
      // G-41：下标目标经统一入口定型（`"abcdef"[0..1]`、`[(1, 2)][0]`、`([1, x])[0]`）
      const bt0 = synth(dc, e.target, env) ?? resolveExprType(dc, e.target, env, { allowFallback: true });
      const bt = bt0?.kind === "TypeRef" && (bt0.ctor === "heap" || isStrongGc(bt0)) ? (expandTypeAlias(dc, bt0.inner) ?? bt0.inner) : bt0;
      if (bt?.kind === "TypeName") {
        // 设计卡 §3.5：用户 `[]` 经唯一入口 opCallOf
        const r = opCallOf(dc, bt, "[]", 2, e.span, { node: e });
        if (r.k === "user") return r.ret;
        if (r.k === "declBad") return OPAQUE;
        if (r.k === "missing") return null;
        }
      const idxTy = synth(dc, e.index, env);
      const isRangeIdx =
        (e.index.kind === "BinaryExpr" && (e.index.op === ".." || e.index.op === "..=")) ||
        (idxTy?.kind === "TypeName" && (nomName(idxTy) === "Range" || nomName(idxTy) === "RangeInclusive"));
      if (isArenaRef(bt0)) {
        const inner = expandTypeAlias(dc, bt0.inner) ?? bt0.inner;
        if (isRangeIdx) return bt0; // 子串/子切片 s[i..j] 保持同域同可变性 arena 胖指针（next/04 §6.5/§6.6）
        if (inner.kind === "TypeSlice") return inner.elem; // 单元素下标恢复定型（checkRules 报 E0329，不叠报 E0348）
        return OPAQUE;
      }
      // P-31 + P-37 Q8=A：单点与区间下标均查 BASE_BUILTIN_INDEX.builtinOps（无对应 builtin_op 则 checkRules 已报 E0339，此处返回 OPAQUE 防叠报 E0348/E0345）
      if (bt?.kind === "TypeName") {
        const tn = nomName(bt);
        if (BUILTIN_HOSTS.has(tn) && lookupBuiltinOp(tn, isRangeIdx ? "slice_range" : "index_place") === undefined) return OPAQUE;
      }
      if (isRangeIdx) {
        if (bt?.kind === "TypeName" && (nomName(bt) === "String" || nomName(bt) === "str" || nomName(bt) === "literal")) {
          return { kind: "TypeName", path: ["str"], segArgs: [[]], span: e.span } as TypeName;
        }
        const elem = elemOf(dc, bt ?? null);
        if (elem !== null) return { kind: "TypeSlice", elem, span: e.span } as TypeExpr;
      }
      return indexElemOf(dc, bt ?? null);
    }
    case "NewExpr": {
      // S2.1 + P-38 Q1：`new stack [n]T { fill: v }` 定型为独占可变切片 mut []T（next/07 §2 第 1 条）
      if (e.head.ctor === "stack") {
        const op = e.operand;
        if (op.kind === "ConstructExpr" && op.head.kind === "ArrayHead") {
          return { kind: "TypeSlice", mutable: true, elem: op.head.elem, span: e.span } as TypeExpr;
        }
        return null;
      }
      const inner = synth(dc, e.operand, env);
      // S2.1b-3：保留真实域头（gc/arena/…）——probeRef 的门禁归因依赖宿主 ctor
      if (inner !== null) {
        // S5b0（S5 设计 §3.2“还要一起修的三处”第 1 条）：保留 `shared(mutex)` 等模式参数
        // next/05 §1.1：`new handle T { … }` 返回主柄 `handle(own) T`；next/04 §4.2：`new arena(a) T { … }` 一律产出 `arena(mut) T`
        const hp =
          e.head.ctor === "handle" && !e.head.params.includes("own")
            ? [...e.head.params, "own"]
            : e.head.ctor === "arena" && !e.head.params.includes("mut")
              ? [...e.head.params, "mut"]
              : e.head.params;
        return { kind: "TypeRef", ctor: e.head.ctor, params: hp, inner, span: e.span } as TypeExpr;
      }
      // 操作数是纯字面量族时定型依赖上下文（`new heap 1` 进 `heap i64`）——内层按 <opaque>，内容由 checkRules 裁定
      if (literalOnly(e.operand)) {
        return { kind: "TypeRef", ctor: e.head.ctor, params: e.head.params, inner: OPAQUE, span: e.span } as TypeExpr;
        }
      return null;
      }
    case "ConstructExpr": {
      const h = e.head;
      if (h.kind === "ScalarHead") return { kind: "TypeName", path: [h.name], segArgs: [[]], span: h.span } as TypeName;
      if (h.kind === "RecordHead") {
          const hv = variantPathOf(h.type);
        const vi = hv.owner !== null ? dc.in.idx.variants.get(`${hv.owner}.${hv.member}`) : undefined;
        if (vi) {
          // R4-B1：记录变体同规——`O.S { v: n }` 按字段与初值合一（`O<i64>`；期望类型覆盖见 assertCompat）
          const rp = vi.variant.recordPayload ?? [];
          const oTps = vi.owner.kind === "EnumDecl" ? vi.owner.typeParams : [];
          if (oTps.length > 0 && e.init.kind === "FieldInits") {
            const inferred: TypeExpr[] = [];
            for (const tp of oTps) {
              const found = inferCtorFieldArg(dc, rp, e.init.items, tp, env);
              if (found === null) { inferred.length = 0; break; }
              inferred.push(found);
            }
            if (inferred.length === oTps.length) {
              return { kind: "TypeName", path: [vi.ownerName], segArgs: [inferred], span: h.type.span } as TypeName;
            }
          }
          return { kind: "TypeName", path: [vi.ownerName], segArgs: [[]], span: h.type.span } as TypeName;
          }
        const resolvedHead = expandTypeAlias(dc, h.type);
        const headTy = resolvedHead?.kind === "TypeName" ? resolvedHead : h.type;
        const st = dc.in.idx.structs.get(nomName(headTy));
        const curArgs = headTy.segArgs[headTy.segArgs.length - 1] ?? [];
        if (st !== undefined && st.typeParams.length > 0 && curArgs.length === 0 && e.init.kind === "FieldInits") {
          // 构造结果实参两阶段合一：先消费全部有约束字段，未定形参再回退字面量自然型（顺序无关）
          const stFields = st.members.filter((m): m is Extract<typeof m, { kind: "FieldDecl" }> => m.kind === "FieldDecl");
          const inferred: TypeExpr[] = [];
          for (const tp of st.typeParams) {
            const found = inferCtorFieldArg(dc, stFields, e.init.items, tp, env);
            if (found !== null) inferred.push(found);
          }
          if (inferred.length === st.typeParams.length) {
            return {
              ...headTy,
              segArgs: [...headTy.segArgs.slice(0, -1), inferred],
            };
          }
        }
        return headTy;
      }
      if (h.kind === "ArrayHead") {
        // S1.6：数组构造式的类型是 [N]T，不是元素类型（core/01 §1.4）
        // S2.1b-3 复验 B3：写实长——可求值的按值归一（`0x3` → `3`），求不出的留原文
        const lv = evalArrayLenExpr(dc, h.len);
        return { kind: "TypeArray", len: lv ?? "", elem: h.elem, span: h.span } as TypeExpr;
      }
      return null;
      }
    case "DivergeExpr":
      // S2.1b-3：发散表达式定型 never——合流处被剔除（core/01 §1.4 never 吸收）
      return { kind: "TypeName", path: ["never"], segArgs: [[]], span: e.span } as TypeName;
    case "ClosureExpr": {
      // S2.1b-3：闭包定型为 fn(...) -> Ret；未标注返回时块体按 void、表达式体按体定型
      const retTy = e.ret !== null ? e.ret.type : (
        e.body.kind === "Block" ? ({ kind: "TypeName", path: ["void"], segArgs: [[]], span: e.span } as TypeExpr)
          : synth(dc, e.body, closureBodyEnv(dc, e, env)));
      if (retTy === null) return null;
      return {
        kind: "TypeFn",
        params: e.params.map((p) => p.type ?? OPAQUE),
        paramModes: e.params.map((p) => p.mode),
          ret: e.ret !== null ? e.ret : { type: retTy, error: null },
        span: e.span,
      } as TypeExpr;
    }
    case "ArrayLitExpr": {
      // G-41 / D288：仅合并已约束元素（顺序无关），不对全无约束字面量抢先定型为 i64
      if (e.items.length === 0) return null;
      let elem: TypeExpr | null = null;
      for (const it of e.items) {
        const t = synth(dc, it, env);
        if (t === null) continue;
        if (elem === null) { elem = t; continue; }
        const joined = joinCompatTy(dc, elem, t);
        if (joined === null) return null;
        elem = joined;
      }
      if (elem === null) return null;
      return { kind: "TypeArray", len: String(e.items.length), elem, span: e.span } as TypeExpr;
    }
    case "IsTestExpr": return { kind: "TypeName", path: ["bool"], segArgs: [[]], span: e.span } as TypeName;
    // S2.1b-3 复验 M4：以下形态刻意不定型——LiteralExpr 由 checkRules 上下文定向；
      // AwaitExpr/SpinExpr 属 deferred（async 卷），ErrorExpr 是错误声明占位不是值
    case "LiteralExpr": case "AwaitExpr": case "SpinExpr": case "ErrorExpr": return null;
    // 控制流壳已在入口经 shellOf → synthShell 定型
    case "IfExpr": case "MatchExpr": case "CatchExpr": return null;
    default: {
      // M4：穷尽断言——新增 Expr 形态在此处编译失败，杜绝静默 return null
      const _exhaustive: never = e;
      return _exhaustive;
    }
  }
}

/** 模式绑定名入 env：绑定继承被匹配值类型，子位推不出按 OPAQUE（验收 B6） */
export const bindPattern = (dc: DeclCheckCtx, p: Pattern, ty0: TypeExpr, env: Map<string, TypeExpr>): void => {
  const ty = expandTypeAlias(dc, ty0) ?? ty0;
  // D85：dyn 被匹配值上的 `Concrete(v)` 向下转型，绑定的类型按存储形态还原（next/01 §2.3 第 2 条）
  const dcast = dynDowncast(p, ty);
  if (dcast !== null) {
    bindPattern(dc, dcast.inner, downcastBindingType(dcast, dcast.inner.kind === "PatternBinding" && dcast.inner.mode === "own"), env);
    return;
  }
  switch (p.kind) {
    case "PatternBinding": env.set(p.name, ty); return;
    case "PatternVariant": {
      const vi = variantOf(dc, p.type);
      // S5e（台账 D13、D29）：类型头无法解析（类型位置的未声明名，D29 待裁定、按外部不透明处理）时，解构出的绑定
      // 定为 `<ext_opaque>`，与其他外部不透明节点同一口径；变体已知、元数不符等已报错的情形仍记 OPAQUE
      const unresolvedHead = (vi === null || vi === undefined) && !dc.in.idx.structs.has(patHeadName(dc, p.type));
      const missTy: TypeExpr = unresolvedHead ? ({ kind: "TypeName", path: ["<ext_opaque>"], segArgs: [[]], span: p.span } as TypeExpr) : OPAQUE;
      const st = vi === null ? dc.in.idx.structs.get(patHeadName(dc, p.type)) : undefined;
      const ownerTps = vi?.owner.kind === "EnumDecl" ? vi.owner.typeParams : (st?.typeParams ?? []);
      const ownerTargs = ty.kind === "TypeName" ? (ty.segArgs[ty.segArgs.length - 1] ?? []) : [];
      const projLookup = assocTraitLookup(dc.in.idx);
      if (p.tuple !== null) {
        for (const [i, sub] of p.tuple.entries()) {
          const rawPay = vi?.variant.tuplePayload?.[i];
          const subTy = rawPay && ownerTps.length
            ? substTypeParams(rawPay, ownerTps, ownerTargs, projLookup)
            : (rawPay ?? missTy);
          bindPattern(dc, sub, subTy, env);
        }
      }
      if (p.record !== null) {
        for (const f of p.record) {
          const sf = st?.members.find((m) => m.kind === "FieldDecl" && m.name === f.name);
          const rawFt = vi?.variant.recordPayload?.find((d) => d.name === f.name)?.type
            ?? (sf && sf.kind === "FieldDecl" ? sf.type : missTy);
          const ft = ownerTps.length
            ? substTypeParams(rawFt, ownerTps, ownerTargs, projLookup)
            : rawFt;
          if (f.pattern) bindPattern(dc, f.pattern, ft, env); else env.set(f.name, ft);
        }
      }
        return;
    }
    case "PatternSome": bindPattern(dc, p.inner, ty.kind === "TypeNullable" ? ty.inner : OPAQUE, env); return;
    case "PatternOk": bindPattern(dc, p.inner, ty.kind === "TypeResult" ? ty.ok : OPAQUE, env); return;
    case "PatternErr": bindPattern(dc, p.inner, OPAQUE, env); return;
    case "PatternTuple": {
      for (const [i, sub] of p.items.entries()) {
        bindPattern(dc, sub, ty.kind === "TypeTuple" ? (ty.items[i] ?? OPAQUE) : OPAQUE, env);
      }
      return;
    }
    case "PatternWildcard":
    case "PatternLiteral":
      return;
  }
};

/** `&&` 链上的 is 测试绑定入 env：if/while/guard 条件成立位可见（`||` 不保证成立不绑） */
export const bindCond = (dc: DeclCheckCtx, e: Expr, env: Map<string, TypeExpr>): void => {
    if (e.kind === "IsTestExpr") bindPattern(dc, e.pattern, resolveExprType(dc, e.target, env, { allowFallback: true }) ?? OPAQUE, env);
    else if (e.kind === "BinaryExpr" && e.op === "&&") { bindCond(dc, e.left, env); bindCond(dc, e.right, env); }
  else if (e.kind === "BinaryExpr" && e.op === "!=" && (e.right.kind === "NullExpr" || (e.right.kind === "LiteralExpr" && (e.right.litKind as string) === "null"))) {
    // S1.6 B2：可空窄化（core/02 §2.2、§4.3）：`p != null` 成立的区域内 p 取非空类型；next/04 §4.2：经 arena 胖指针字段路径不窄化
    const key = placeKey(e.left);
    if (key !== null && !hasArenaPrefixInExpr(dc, e.left, (x) => synth(dc, x, env))) {
      const t = synth(dc, e.left, env);
      if (t?.kind === "TypeNullable") env.set(key, t.inner);
    }
  }
};

// --- E0336 控制流出口（R6-F1 + S1-6 语法级终止性六条） ---
/** match 是否可证穷尽（终止性口径，与 checkExhaustive 肯定条件镜像） */
export const matchExhaustive = (dc: DeclCheckCtx, m: MatchExpr, env: ReadonlyMap<string, TypeExpr>): boolean => {
  if (m.arms.some((a) => a.guard === null &&
    (a.pattern.kind === "PatternWildcard" || a.pattern.kind === "PatternBinding"))) return true;
  const st = synth(dc, m.scrutinee, env) ?? resolveExprType(dc, m.scrutinee, env, { allowFallback: true });
  if (st === null) return false;
    if (st.kind === "TypeNullable") {
    return m.arms.some((a) => a.guard === null && a.pattern.kind === "PatternSome") &&
      m.arms.some((a) => a.guard === null && a.pattern.kind === "PatternLiteral" && a.pattern.litKind === "null");
    }
    if (st.kind === "TypeResult") {
    return m.arms.some((a) => a.guard === null && a.pattern.kind === "PatternOk") &&
      m.arms.some((a) => a.guard === null && a.pattern.kind === "PatternErr");
    }
    if (st.kind === "TypeTuple") {
      // P-29 FC-9：与 checkExhaustive 同源——全不可反驳子模式的无守卫元组臂算穷尽
      const isIrref = (p: Pattern): boolean => {
        if (p.kind === "PatternWildcard" || p.kind === "PatternBinding") return true;
        if (p.kind === "PatternTuple") return p.items.every(isIrref);
        if (p.kind === "PatternVariant") return variantOf(dc, p.type) === null && dc.in.idx.structs.has(patHeadName(dc, p.type));
        return false;
      };
      return m.arms.some(
        (a) => a.guard === null && a.pattern.kind === "PatternTuple" && a.pattern.items.length === st.items.length && isIrref(a.pattern),
      );
    }
    if (st.kind !== "TypeName") return false;
  const en = dc.in.idx.enums.get(nomName(st));
  if (en === undefined) {
      if (scalarOf(st) === "bool") {
      const t = m.arms.some((a) => a.guard === null && a.pattern.kind === "PatternLiteral" && a.pattern.value === "true");
      const f = m.arms.some((a) => a.guard === null && a.pattern.kind === "PatternLiteral" && a.pattern.value === "false");
      return t && f;
    }
    return dc.in.idx.structs.has(nomName(st)) &&
      m.arms.some((a) => a.guard === null && a.pattern.kind === "PatternVariant" && patHeadName(dc, a.pattern.type) === nomName(st));
  }
  const covered = new Set<string>();
  for (const a of m.arms) {
    if (a.guard !== null || a.pattern.kind !== "PatternVariant") continue;
    const vi = variantOf(dc, a.pattern.type);
    if (vi !== null && vi.owner === en) covered.add(vi.variant.name);
  }
  return en.variants.every((v) => covered.has(v.name));
};

/** 块内是否存在指向本循环（label 为 null 指无标号循环）的 break；nested=true 时无标号 break 归属内层循环不计。
    含块尾表达式：语句位 `if`/`match` 落在 `b.tail`（验收 B5） */
export const loopHasBreak = (b: Block, label: string | null, nested: boolean): boolean => {
  // S5b2：块尾 / 语句位的壳经通用拆解，扫各臂（成功侧与缺席的 else 没有语句）
  const scanExpr = (e: Expr): boolean =>
    shellOf(e)?.arms.some((a) =>
      a.kind === "block" ? loopHasBreak(a.block, label, nested) : a.kind === "expr" ? scanExpr(a.expr) : false) ?? false;
  return b.stmts.some((s) => {
    if (s.kind === "BreakStmt") return s.label === null ? !nested : s.label === label;
    if ((s.kind === "WhileStmt" || s.kind === "ForStmt") && loopHasBreak(s.body, label, true)) return true;
    if (s.kind === "GuardStmt" && loopHasBreak(s.elseBlock, label, nested)) return true;
    if ((s.kind === "RcheckStmt" || s.kind === "MaskStmt" || s.kind === "UncheckStmt") && loopHasBreak(s.body, label, nested)) return true;
    if (s.kind === "ExprStmt" && scanExpr(s.expr)) return true;
    return false;
  }) || (b.tail !== null && scanExpr(b.tail));
};

export const exprDiverges = (dc: DeclCheckCtx, e: Expr, env: ReadonlyMap<string, TypeExpr>): boolean => {
  // S5b2：壳经通用拆解——各臂都发散才发散。`??` 的成功侧总有值，不发散；非穷尽 match 的缺席分支是逃逸出口；
  // `catch` 只看处理臂（块尾隐式返回判定保留这一种，S5 设计 §4.1 附录 T S5-T4）；无 else 的 if 不发散
  const sh = shellOf(e);
  if (sh !== null) {
      if (sh.form === "coalesce") return false;
      if (sh.form === "match" && (sh.arms.length === 0 || !matchExhaustive(dc, e as MatchExpr, env))) return false;
    // 各臂在自己的作用域里求值（条件窄化、模式绑定、catch 绑定名），与定型、核对用同一个 `armScopeEnv`（台账 D69）；块内绑定由 blockDiverges 加
    return sh.arms.every((a) =>
      a.kind === "unwrap" ? true : a.kind === "missing" ? false
      : a.kind === "block" ? blockDiverges(dc, a.block, armScopeEnv(dc, a.scope, env, e.span)) : exprDiverges(dc, a.expr, armScopeEnv(dc, a.scope, env, e.span)));
    }
    // never 返回的调用
  if (e.kind === "CallExpr") {
    const t = synth(dc, e, env);
      return t !== null && scalarOf(t) === "never";
  }
  return false;
};

export const diverges = (dc: DeclCheckCtx, stmts: readonly Stmt[], env: ReadonlyMap<string, TypeExpr>): boolean => {
  for (const rawStmt of stmts) {
    const s = rawStmt.kind === "AnnotatedStmt" ? rawStmt.stmt : rawStmt;
    if (s.kind === "ReturnStmt" || s.kind === "RaiseStmt" || s.kind === "BreakStmt" || s.kind === "ContinueStmt") return true;
    // while true { B }：B 无指向本循环的 break → 无落出出口
    // `while (true)` 与 `while true` 同样发散（D12：括号只决定优先级，不改变判定，next/00 §2 括号在核心树里本就透明）
      if (s.kind === "WhileStmt" && s.cond.kind === "LiteralExpr" && s.cond.value === "true" &&
        !loopHasBreak(s.body, s.label, false)) return true;
      if (s.kind === "ExprStmt" && exprDiverges(dc, s.expr, env)) return true;
      if ((s.kind === "RcheckStmt" || s.kind === "MaskStmt" || s.kind === "UncheckStmt") && blockDiverges(dc, s.body, env)) return true;
  }
  return false;
};

export const blockDiverges = (dc: DeclCheckCtx, b: Block, env: ReadonlyMap<string, TypeExpr>): boolean =>
  // 尾表达式在块内绑定之后求值（blockTailEnv，与 shellArmEnv 的块臂同一规则，台账 D69）
  (b.tail !== null && exprDiverges(dc, b.tail, blockTailEnv(dc, b, env))) || diverges(dc, b.stmts, env);

export const checkReturnExits = (dc: DeclCheckCtx, name: string, ret: TypeExpr | null, body: Block, span: SourceSpan,
                          env: ReadonlyMap<string, TypeExpr>, isIter: boolean): void => {
  if (ret === null || scalarOf(ret) === "void") return;
  if (isIter) return; // iter fn 自然落出 = 迭代结束，豁免（S1-6）
  if (body.tail !== null && !exprDiverges(dc, body.tail, env)) {
    // 尾位为普通值 → 隐式出口；尾位 if/match 且全分支显式 return → 出口仍属显式
      diag(dc, E0336, `\`${name}\` 的函数体块尾值不是显式 return（非 void 出口必须写 return expr）`, body.tail.span);
    return;
  }
  if (body.tail === null && !diverges(dc, body.stmts, env)) diag(dc, E0336, `\`${name}\` 存在未显式 return 的控制流出口`, span);
};
