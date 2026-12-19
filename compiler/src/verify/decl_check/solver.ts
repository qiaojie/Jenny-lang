// ============================================================================
// decl_check/solver.ts —— 切片 C-1 局部双向约束求解器底座
//
// 依据：docs/plan/archive/slice_c_inference_engine_design.md v3 §3.1–§3.2、§4（FC-1～FC-5、FC-10、FC-12）。
// 约束：
//   - 严格零模块级可变状态（FC-12 / E37）；SolveSession 仅存于单条语句的调用栈上，语句末即销毁；
//   - 绝不向 Core AST 泄露任何 InferVar / 内部推断构造器（FC-1：assertNoInferVar）；
//   - 节点映射采用紧凑线性数组 slots（按收集顺序 O(N) 回写、零类可变侧信道字段 K = 0；见设计卡 §2.2 & §5.3）。
// ============================================================================

import {
  type Block,
  type CallInst,
  type Coercion,
  type ErrorSpec,
  type Expr,
  type Inst,
  type Shell,
  type ShellArm,
  type TypeExpr,
  type TypeName,
  type TypeParam,
  lastTypeArgs,
  tyEquals,
} from "../../core/ast.ts";
import { type SourceSpan } from "../../frontend/span.ts";
import { nomName } from "../../sema/type_names.ts";
import { intLitValue } from "../../sema/type_subst.ts";
import { probeBegin, probeEnd, probing } from "../skip_audit.ts";
import { E0312, E0313, E0345, E0518, NULL_ARG_FIX } from "./codes.ts";
import { joinCompatTy, compatCo } from "./compat.ts";
import {
  diag,
  effect,
  errReportedAt,
  expandTypeAlias,
  tyNoteKey,
  type BinInferCacheEntry,
  type BinInferSummary,
  type DeclCheckCtx,
  type IntClassSummary,
  type IntLitSpec,
} from "./context.ts";
import { lenValOf, normalizeTy, showType } from "./ctfe.ts";
import { type ImplPat, type ImplPatArg, matchPat, patOfType, unifyPat } from "../../sema/impl_pat.ts";
import { literalCompat, literalCompatCo, literalFamily, literalOnly, litRangeCheck, negLitRangeCheck } from "./literals.ts";
import {
  BINARY_ARITH_BIT_OPS,
  type CandSet,
  candTypes,
  exactInFloat,
  exprShellOf,
  FLOATS,
  INT_BYTES,
  INT_RANGES,
  intBytesOf,
  intRangesOf,
  nameTy,
  OPAQUE,
  scalarOf,
  STR_NAMES,
  substTypeParams,
  typeHeadName,
} from "./type_utils.ts";

// ---------------------------------------------------------------------------
// §3.1.1 内部类型表示、推断变量种类与会话结构
// ---------------------------------------------------------------------------

export type VarId = number;

export type InferVarOrigin =
  | "empty_array_elem"
  | "generic_param"
  | "shell_result"
  | "container_elem"
  | "call_ret";

export interface GenericParamMeta {
  readonly label: string;
  readonly tp: TypeParam;
  readonly span: SourceSpan;
}

/** 不可变 O(1) 拼接树：消除 unifyTwoFreeVars 反复拷贝 dedupVarIds 的 O(N^2) 退化，显式栈展平保持左到右去重序 */
type VarIdList =
  | { readonly kind: "empty" }
  | { readonly kind: "one"; readonly id: VarId }
  | { readonly kind: "cat"; readonly left: VarIdList; readonly right: VarIdList };

const EMPTY_VAR_LIST: VarIdList = { kind: "empty" };
const oneVarList = (id: VarId): VarIdList => ({ kind: "one", id });
const catVarIds = (a: VarIdList, b: VarIdList): VarIdList =>
  a.kind === "empty" ? b : b.kind === "empty" ? a : { kind: "cat", left: a, right: b };

function varListFromArray(ids: readonly VarId[]): VarIdList {
  let acc: VarIdList = EMPTY_VAR_LIST;
  for (let i = 0; i < ids.length; i++) acc = catVarIds(acc, oneVarList(ids[i]!));
  return acc;
}

function flattenVarIds(xs: VarIdList): VarId[] {
  if (xs.kind === "empty") return [];
  if (xs.kind === "one") return [xs.id];
  const seen = new Set<VarId>();
  const out: VarId[] = [];
  const stack: VarIdList[] = [xs];
  while (stack.length > 0) {
    const cur = stack.pop()!;
    if (cur.kind === "one") {
      if (!seen.has(cur.id)) {
        seen.add(cur.id);
        out.push(cur.id);
      }
    } else if (cur.kind === "cat") {
      stack.push(cur.right, cur.left);
    }
  }
  return out;
}

export type InferVarKind =
  | {
      readonly tag: "int";
      readonly litExpr: Expr;
      readonly negLit?: { readonly negExpr: Expr; readonly digits: string };
      readonly numVarList?: VarIdList;
    }
  | { readonly tag: "float"; readonly litExpr: Expr; readonly numVarList?: VarIdList }
  | { readonly tag: "null"; readonly firstNullLeaf: Expr; readonly nullVarList?: VarIdList }
  | {
      readonly tag: "opt_int" | "opt_float";
      readonly firstNullLeaf: Expr;
      readonly numVarList: VarIdList;
      readonly nullVarList?: VarIdList;
    }
  | {
      readonly tag: "general";
      readonly expr: Expr;
      readonly origin: InferVarOrigin;
      readonly paramMeta?: GenericParamMeta;
    };

export type InferTy =
  | TypeExpr
  | { readonly kind: "InferVar"; readonly id: VarId }
  | { readonly kind: "InferTuple"; readonly items: readonly InferTy[]; readonly span: SourceSpan }
  | { readonly kind: "InferArray"; readonly len: string; readonly elem: InferTy; readonly span: SourceSpan }
  | { readonly kind: "InferNullable"; readonly inner: InferTy; readonly span: SourceSpan }
  | { readonly kind: "InferResult"; readonly ok: InferTy; readonly error: ErrorSpec; readonly span: SourceSpan }
  | { readonly kind: "InferNominal"; readonly base: TypeName; readonly args: readonly InferTy[] };

export interface AssocCandidateSpec {
  readonly implId: string;
  readonly retPat: TypeExpr | null;
  readonly targetPat: ImplPat;
  readonly typeParams: readonly TypeParam[];
  readonly paramPats: readonly (TypeExpr | null)[];
}

export interface CallInstSpec {
  readonly label: string;
  readonly span: SourceSpan;
  readonly typeParams: readonly TypeParam[];
  readonly explicitArgs?: readonly TypeExpr[];
  readonly paramPats: readonly (TypeExpr | null)[];
  readonly retPat: TypeExpr | null;
  readonly paramVars: readonly VarId[];
  readonly retVar?: VarId;
  readonly assocCandidates?: readonly AssocCandidateSpec[];
  readonly ambigSpan?: SourceSpan;
  readonly argExprs?: readonly Expr[];
  readonly paramModes?: readonly ("mut" | "own" | null)[];
}

export interface CtorInstSpec {
  readonly label: string;
  readonly span: SourceSpan;
  readonly base: TypeName;
  readonly typeParams: readonly TypeParam[];
  readonly explicitArgs?: readonly TypeExpr[];
  readonly fieldPats: readonly (readonly [string, TypeExpr])[];
  readonly paramVars: readonly VarId[];
  readonly resVar?: VarId;
  readonly fieldExprs?: readonly (readonly [string, Expr])[];
}

// ---------------------------------------------------------------------------
// §3.1.2 封闭约束集
// ---------------------------------------------------------------------------

export type Constraint =
  | { readonly kind: "Equal"; readonly a: InferTy; readonly b: InferTy; readonly span: SourceSpan; readonly where: string }
  | { readonly kind: "Compat"; readonly want: InferTy; readonly act: InferTy; readonly leaf: Expr; readonly where: string }
  | {
      readonly kind: "Join";
      readonly res: VarId;
      readonly members: readonly InferTy[];
      readonly shellForm?: "if" | "match";
      readonly hasOuterWant: boolean;
      readonly span: SourceSpan;
      readonly where: string;
    }
  | { readonly kind: "PeerEq"; readonly lhs: InferTy; readonly rhs: InferTy; readonly lhsExpr: Expr; readonly rhsExpr: Expr; readonly span: SourceSpan }
  | {
      readonly kind: "Coalesce";
      readonly res: VarId;
      readonly left: InferTy;
      readonly right: InferTy;
      readonly leftExpr: Expr;
      readonly rightExpr: Expr;
      readonly span: SourceSpan;
    }
  | { readonly kind: "Shift"; readonly res: VarId; readonly lhs: InferTy; readonly rhs: InferTy; readonly optWant: InferTy | null; readonly span: SourceSpan }
  | { readonly kind: "InstCall"; readonly call: Expr; readonly spec: CallInstSpec; readonly argTys: readonly InferTy[]; readonly expected: InferTy | null }
  | {
      readonly kind: "InstCtor";
      readonly ctor: Expr;
      readonly spec: CtorInstSpec;
      readonly fieldTys: readonly (readonly [string, InferTy])[];
      readonly expected: InferTy | null;
    }
  | { readonly kind: "TypeSetLit"; readonly tpName: string; readonly candSet: CandSet; readonly litVar: VarId; readonly span: SourceSpan }
  | { readonly kind: "LiteralCheck"; readonly varId: VarId };

export type VarState =
  | { readonly tag: "link"; readonly target: VarId }
  | { readonly tag: "solved"; readonly ty: InferTy }
  | { readonly tag: "free"; readonly kind: InferVarKind };

export interface VarNode {
  readonly id: VarId;
  state: VarState;
  errored: boolean;
  /** 原始分配的 kind，确保合流或链接后仍可对源字面量叶子执行 LiteralCheck 与精准归责 */
  readonly initialKind: InferVarKind;
  /** 数值字面量进可空位时保留内层标量定型（如 1 进 i64? 时叶子定型为 i64 + NullLift） */
  leafTy?: TypeExpr;
  leafCoerce?: readonly Coercion[];
  /** 当数值等价类经 InferNullable 合一并解耦到内层时，记录外层可空目标以便提交时补挂 NullLift */
  pendingNullLiftTo?: InferTy;
  /** 是否已完成过字面量范围/精度校验，防重复报 E0313 */
  litChecked: boolean;
}

export interface ExprSlot {
  readonly expr: Expr;
  ty: InferTy;
  coerce?: readonly Coercion[];
  inst?: Inst;
}

export interface JoinCtx {
  readonly span: SourceSpan;
  readonly where: string;
  readonly shellForm?: "if" | "match";
  readonly hasOuterWant?: boolean;
  readonly mismatchSpan?: SourceSpan;
}

export interface SolveSession {
  readonly dc: DeclCheckCtx;
  readonly vars: VarNode[];
  readonly constraints: Constraint[];
  /** 按收集序存放本语句表达式节点及其 InferTy，顺序回写 O(N) */
  readonly slots: ExprSlot[];
  /** 已完成的约束索引标记（与 constraints 平行） */
  readonly done: boolean[];
  /** 调用/构造点求解出的实例化注解，随 commitSession 一次写入 */
  readonly pendingInsts: { readonly expr: Expr; readonly inst: Inst }[];
  /** 叶子级待写入的转换链（如 NullLift、LitWiden、NumWiden） */
  readonly pendingCoerces: { readonly expr: Expr; readonly coerce: readonly Coercion[] }[];
  /** 是否在探阶段消费过 BinInferSummary 压缩摘要（FC-R4A-1：置真后严禁逃逸出 withProbe 或进入 commitSession） */
  summaryUsed: boolean;
}

// ---------------------------------------------------------------------------
// 构造器与会话管理
// ---------------------------------------------------------------------------

export function inferVar(id: VarId): InferTy {
  return { kind: "InferVar", id };
}

export function inferTuple(items: readonly InferTy[], span: SourceSpan): InferTy {
  return { kind: "InferTuple", items, span };
}

export function inferArray(len: string, elem: InferTy, span: SourceSpan): InferTy {
  return { kind: "InferArray", len, elem, span };
}

export function inferNullable(inner: InferTy, span: SourceSpan): InferTy {
  return { kind: "InferNullable", inner, span };
}

export function inferResult(ok: InferTy, error: ErrorSpec, span: SourceSpan): InferTy {
  return { kind: "InferResult", ok, error, span };
}

export function inferNominal(base: TypeName, args: readonly InferTy[]): InferTy {
  return { kind: "InferNominal", base, args };
}

export function createSolveSession(dc: DeclCheckCtx): SolveSession {
  return {
    dc,
    vars: [],
    constraints: [],
    slots: [],
    done: [],
    pendingInsts: [],
    pendingCoerces: [],
    summaryUsed: false,
  };
}

function allocVar(s: SolveSession, kind: InferVarKind): VarId {
  const id = s.vars.length;
  let fullKind: InferVarKind = kind;
  if (kind.tag === "null" && kind.nullVarList === undefined) {
    fullKind = { tag: "null", firstNullLeaf: kind.firstNullLeaf, nullVarList: oneVarList(id) };
  } else if (kind.tag === "int" && kind.numVarList === undefined) {
    fullKind = kind.negLit !== undefined
      ? { tag: "int", litExpr: kind.litExpr, negLit: kind.negLit, numVarList: oneVarList(id) }
      : { tag: "int", litExpr: kind.litExpr, numVarList: oneVarList(id) };
  } else if (kind.tag === "float" && kind.numVarList === undefined) {
    fullKind = { tag: "float", litExpr: kind.litExpr, numVarList: oneVarList(id) };
  }
  s.vars.push({ id, state: { tag: "free", kind: fullKind }, errored: false, initialKind: fullKind, litChecked: false });
  return id;
}

export function freshIntVar(
  s: SolveSession,
  litExpr: Expr,
  negLit?: { readonly negExpr: Expr; readonly digits: string },
): VarId {
  // 设计卡 §3.1.1：-(128) 带括号时不视作直接负整数字面量，仅未加括号的 -N 携带 negLit
  const effNeg = negLit !== undefined && !litExpr.grouped ? negLit : undefined;
  return allocVar(s, effNeg !== undefined ? { tag: "int", litExpr, negLit: effNeg } : { tag: "int", litExpr });
}

export function freshFloatVar(s: SolveSession, litExpr: Expr): VarId {
  return allocVar(s, { tag: "float", litExpr });
}

export function freshNullVar(s: SolveSession, nullExpr: Expr): VarId {
  return allocVar(s, { tag: "null", firstNullLeaf: nullExpr });
}

export function freshGeneralVar(
  s: SolveSession,
  expr: Expr,
  origin: InferVarOrigin,
  paramMeta?: GenericParamMeta,
): VarId {
  return allocVar(
    s,
    paramMeta !== undefined ? { tag: "general", expr, origin, paramMeta } : { tag: "general", expr, origin },
  );
}

export function recordExprSlot(s: SolveSession, expr: Expr, ty: InferTy): number {
  const idx = s.slots.length;
  s.slots.push({ expr, ty });
  return idx;
}

export function addConstraint(s: SolveSession, c: Constraint): void {
  s.constraints.push(c);
  s.done.push(false);
}

// ---------------------------------------------------------------------------
// 并查集与内部工具
// ---------------------------------------------------------------------------

/** 并查集找根 + 完整路径压缩 */
export function findRoot(s: SolveSession, id: VarId): VarId {
  let cur = id;
  const trail: VarId[] = [];
  for (;;) {
    const node = s.vars[cur]!;
    if (node.state.tag !== "link") break;
    trail.push(cur);
    cur = node.state.target;
  }
  for (const v of trail) {
    s.vars[v]!.state = { tag: "link", target: cur };
  }
  return cur;
}

/** 将 InferTy 沿等价类与已解变量前向展开一层至规范代表 */
export function resolveTy(s: SolveSession, t: InferTy): InferTy {
  let cur = t;
  while (cur.kind === "InferVar") {
    const r = findRoot(s, cur.id);
    const st = s.vars[r]!.state;
    if (st.tag === "solved") {
      cur = st.ty;
    } else {
      return r === cur.id ? cur : inferVar(r);
    }
  }
  return cur;
}

function isInferWrapper(t: InferTy): t is Exclude<InferTy, TypeExpr> {
  return (
    t.kind === "InferVar" ||
    t.kind === "InferTuple" ||
    t.kind === "InferArray" ||
    t.kind === "InferNullable" ||
    t.kind === "InferResult" ||
    t.kind === "InferNominal"
  );
}

/** 检查 InferTy 是否完全不含未消解 InferVar */
function isFullyConcrete(s: SolveSession, t: InferTy): boolean {
  const r = resolveTy(s, t);
  if (r.kind === "InferVar") return false;
  if (r.kind === "InferTuple") return r.items.every((x) => isFullyConcrete(s, x));
  if (r.kind === "InferArray") return isFullyConcrete(s, r.elem);
  if (r.kind === "InferNullable") return isFullyConcrete(s, r.inner);
  if (r.kind === "InferResult") return isFullyConcrete(s, r.ok);
  if (r.kind === "InferNominal") return r.args.every((x) => isFullyConcrete(s, x));
  return true;
}

/** occurs check：防止把变量 v 绑定到包含自身的结构类型 */
function occursIn(s: SolveSession, varRoot: VarId, t: InferTy): boolean {
  const r = resolveTy(s, t);
  if (r.kind === "InferVar") return findRoot(s, r.id) === varRoot;
  if (r.kind === "InferTuple") return r.items.some((x) => occursIn(s, varRoot, x));
  if (r.kind === "InferArray") return occursIn(s, varRoot, r.elem);
  if (r.kind === "InferNullable") return occursIn(s, varRoot, r.inner);
  if (r.kind === "InferResult") return occursIn(s, varRoot, r.ok);
  if (r.kind === "InferNominal") return r.args.some((x) => occursIn(s, varRoot, x));
  return false;
}

function nullVarListOf(rootId: VarId, kind: InferVarKind): VarIdList {
  if (kind.tag === "null") return kind.nullVarList ?? oneVarList(rootId);
  if (kind.tag === "opt_int" || kind.tag === "opt_float") return kind.nullVarList ?? EMPTY_VAR_LIST;
  return EMPTY_VAR_LIST;
}

function numVarListOf(rootId: VarId, kind: InferVarKind): VarIdList {
  if (kind.tag === "int" || kind.tag === "float") return kind.numVarList ?? oneVarList(rootId);
  if (kind.tag === "opt_int" || kind.tag === "opt_float") return kind.numVarList;
  return EMPTY_VAR_LIST;
}

function nullVarsOf(_s: SolveSession, rootId: VarId, kind: InferVarKind): readonly VarId[] {
  return flattenVarIds(nullVarListOf(rootId, kind));
}

function numVarsOf(rootId: VarId, kind: InferVarKind): readonly VarId[] {
  return flattenVarIds(numVarListOf(rootId, kind));
}

function markErrored(s: SolveSession, ids: readonly VarId[]): void {
  for (const id of ids) {
    s.vars[id]!.errored = true;
    const r = findRoot(s, id);
    s.vars[r]!.errored = true;
  }
}

function litExprOfVar(s: SolveSession, id: VarId): Expr | null {
  const ik = s.vars[id]!.initialKind;
  if (ik.tag === "int") return ik.negLit !== undefined ? ik.negLit.negExpr : ik.litExpr;
  if (ik.tag === "float") return ik.litExpr;
  if (ik.tag === "null") return ik.firstNullLeaf;
  if (ik.tag === "general") return ik.expr;
  return null;
}

function litTextOfVar(s: SolveSession, id: VarId): string {
  const ik = s.vars[id]!.initialKind;
  if (ik.tag === "int") {
    if (ik.negLit !== undefined) return `-${ik.negLit.digits}`;
    return ik.litExpr.kind === "LiteralExpr" ? ik.litExpr.value : "字面量";
  }
  if (ik.tag === "float") {
    return ik.litExpr.kind === "LiteralExpr" ? ik.litExpr.value : "字面量";
  }
  return "字面量";
}

function spanOfVar(s: SolveSession, id: VarId, fallback: SourceSpan): SourceSpan {
  const e = litExprOfVar(s, id);
  return e !== null ? e.span : fallback;
}

function expandIfConcrete(dc: DeclCheckCtx, t: InferTy): InferTy {
  if (isInferWrapper(t)) return t;
  return expandTypeAlias(dc, t) ?? t;
}

function isNeverTy(t: InferTy): boolean {
  return t.kind === "TypeName" && nomName(t) === "never";
}

function isTypeSetParam(dc: DeclCheckCtx, t: TypeExpr): { readonly name: string; readonly candSet: CandSet } | null {
  if (t.kind !== "TypeName") return null;
  const n = nomName(t);
  if (!dc.state.ctx.typeParams.has(n)) return null;
  const cs = dc.state.ctx.typeParamSets.get(n);
  if (cs === undefined || cs.size === 0) return null;
  return { name: n, candSet: cs };
}

function generalPriority(origin: InferVarOrigin): number {
  if (origin === "generic_param") return 4;
  if (origin === "empty_array_elem") return 3;
  if (origin === "container_elem") return 2;
  if (origin === "call_ret") return 1;
  return 0;
}

// ---------------------------------------------------------------------------
// §3.1.1 递归门控谓词 hasNaturalType
// ---------------------------------------------------------------------------

export function hasNaturalType(s: SolveSession, t: InferTy): boolean {
  const r = resolveTy(s, t);
  if (r.kind === "InferVar") {
    const st = s.vars[findRoot(s, r.id)]!.state;
    if (st.tag !== "free") return true;
    return st.kind.tag === "int" || st.kind.tag === "float";
  }
  if (r.kind === "InferTuple") return r.items.every((x) => hasNaturalType(s, x));
  if (r.kind === "InferArray") return hasNaturalType(s, r.elem);
  if (r.kind === "InferNullable") return hasNaturalType(s, r.inner);
  if (r.kind === "InferResult") return hasNaturalType(s, r.ok);
  if (r.kind === "InferNominal") return r.args.every((x) => hasNaturalType(s, x));
  return true;
}

// ---------------------------------------------------------------------------
// LiteralCheck 与 TypeSetLit（D86 / D308 / core/01 §1.1 #3–#4）
// ---------------------------------------------------------------------------

/** 对单个源字面量变量执行 E0313 范围 / 精度校验 */
export function runLiteralCheck(s: SolveSession, varId: VarId, targetOverride?: TypeExpr): void {
  const node = s.vars[varId]!;
  if (node.litChecked) return;
  const ik = node.initialKind;
  if (ik.tag !== "int" && ik.tag !== "float") return;
  let target: TypeExpr | null = targetOverride ?? node.leafTy ?? null;
  if (target === null) {
    const r = resolveTy(s, inferVar(varId));
    if (isInferWrapper(r)) return;
    target = r;
  }
  // 剥去外层 ! E / ? 取底层标量目标
  let inner: TypeExpr = expandTypeAlias(s.dc, target) ?? target;
  if (inner.kind === "TypeResult") inner = expandTypeAlias(s.dc, inner.ok) ?? inner.ok;
  if (inner.kind === "TypeNullable") inner = expandTypeAlias(s.dc, inner.inner) ?? inner.inner;
  node.litChecked = true;
  if (ik.tag === "int") {
    if (ik.negLit !== undefined) {
      negLitRangeCheck(s.dc, ik.negLit.negExpr, ik.negLit.digits, inner);
    } else if (ik.litExpr.kind === "LiteralExpr") {
      litRangeCheck(s.dc, ik.litExpr, inner);
    }
    return;
  }
  if (ik.litExpr.kind === "LiteralExpr") {
    litRangeCheck(s.dc, ik.litExpr, inner);
  }
}

/** 校验字面量变量是否满足类型集全部候选；全通过返回 true 并绑定为类型集形参 T（关闭 D308） */
function checkTypeSetLit(
  s: SolveSession,
  tpName: string,
  candSet: CandSet,
  litVar: VarId,
  span: SourceSpan,
  outerNullable?: TypeExpr,
): boolean {
  const root = findRoot(s, litVar);
  const node = s.vars[litVar]!;
  const ik = node.initialKind;
  if (ik.tag !== "int" && ik.tag !== "float") return false;
  const tpTy = nameTy(tpName, span);
  let ok = true;
  for (const c of candTypes(candSet)) {
    const via = `（类型集约束 \`${tpName}\` 的候选 \`${typeHeadName(c)}\`）`;
    const ce = expandTypeAlias(s.dc, c) ?? c;
    const sn = scalarOf(ce);
    if (ik.tag === "float") {
      if (sn !== null && sn in INT_RANGES) {
        diag(s.dc, E0313, `浮点字面量 \`${litTextOfVar(s, litVar)}\` 不能定型为 \`${sn}\`${via}`, spanOfVar(s, litVar, span));
        ok = false;
      } else if (sn === null || !FLOATS.has(sn)) {
        if (literalCompatCo(s.dc, ce, "float") === null) {
          diag(s.dc, E0345, `浮点字面量 \`${litTextOfVar(s, litVar)}\` 与 \`${showType(s.dc, ce)}\` 不兼容${via}`, spanOfVar(s, litVar, span));
          ok = false;
        }
      }
      continue;
    }
    // ik.tag === "int"
    if (sn !== null && sn in INT_RANGES) {
      const raw = ik.negLit !== undefined ? ik.negLit.digits : ik.litExpr.kind === "LiteralExpr" ? ik.litExpr.value : null;
      const v0 = raw !== null ? intLitValue(raw) : null;
      if (v0 !== null) {
        const v = ik.negLit !== undefined ? -v0 : v0;
        const [lo, hi] = intRangesOf(sn, s.dc.in.idx.typeQueryContext.targetPtrBytes ?? 8)!;
        if (v < lo || v > hi) {
          diag(s.dc, E0313, `整数字面量 \`${litTextOfVar(s, litVar)}\` 超出 \`${sn}\` 范围${via}`, spanOfVar(s, litVar, span));
          ok = false;
        }
      }
    } else if (sn !== null && FLOATS.has(sn)) {
      const raw = ik.negLit !== undefined ? ik.negLit.digits : ik.litExpr.kind === "LiteralExpr" ? ik.litExpr.value : null;
      const v0 = raw !== null ? intLitValue(raw) : null;
      if (v0 !== null) {
        const v = ik.negLit !== undefined ? -v0 : v0;
        if (!exactInFloat(v, sn)) {
          diag(s.dc, E0313, `整数字面量 \`${litTextOfVar(s, litVar)}\` 不能被 \`${sn}\` 精确表示${via}`, spanOfVar(s, litVar, span));
          ok = false;
        }
      }
    } else if (literalCompatCo(s.dc, ce, "int") === null) {
      diag(s.dc, E0345, `整数字面量 \`${litTextOfVar(s, litVar)}\` 与 \`${showType(s.dc, ce)}\` 不兼容${via}`, spanOfVar(s, litVar, span));
      ok = false;
    }
  }
  node.litChecked = true;
  if (!ok) {
    markErrored(s, [litVar, root]);
    return false;
  }
  // 全候选通过：绑定为类型集形参 T 本身（而非 i64），根治 D308
  if (outerNullable !== undefined) {
    node.leafTy = tpTy;
    node.leafCoerce = [{ kind: "NullLift", to: outerNullable }];
    const e = litExprOfVar(s, litVar);
    if (e !== null) s.pendingCoerces.push({ expr: e, coerce: node.leafCoerce });
    s.vars[root]!.state = { tag: "solved", ty: outerNullable };
  } else {
    node.leafTy = tpTy;
    s.vars[root]!.state = { tag: "solved", ty: tpTy };
  }
  return true;
}

// ---------------------------------------------------------------------------
// 数值字面量叶子绑定到具体类型（含 FC-3 与可空 NullLift）
// ---------------------------------------------------------------------------

/** 将单个数值字面量变量（?int / ?float）绑定到具体目标类型 fixedS（支持非可空与 TypeNullable） */
function bindNumericVarToFixed(
  s: SolveSession,
  numVarId: VarId,
  fixedS0: TypeExpr,
  ctx: JoinCtx,
  bindRoot: boolean,
): boolean {
  const dc = s.dc;
  const fixedS = expandTypeAlias(dc, fixedS0) ?? fixedS0;
  const node = s.vars[numVarId]!;
  const root = findRoot(s, numVarId);
  const ik = node.initialKind;
  if (ik.tag !== "int" && ik.tag !== "float") return false;
  const isFloat = ik.tag === "float";

  const checkInner = (inner0: TypeExpr, outerOpt?: TypeExpr): boolean => {
    const inner = expandTypeAlias(dc, inner0) ?? inner0;
    const ts = isTypeSetParam(dc, inner);
    if (ts !== null) {
      const ok = checkTypeSetLit(s, ts.name, ts.candSet, numVarId, inner.span, outerOpt);
      if (ok && !bindRoot && outerOpt !== undefined) {
        // 仅写叶子，不覆盖合流根
        s.vars[root]!.state = { tag: "free", kind: s.vars[root]!.initialKind };
      }
      return ok;
    }
    const sn = scalarOf(inner);
    if (isFloat) {
      // 设计卡 FC-3：Fixed(Int) 遇 Free(?float) 直接报 E0313，绝不宽化为 f64
      if (sn !== null && sn in INT_RANGES) {
        diag(dc, E0313, `浮点字面量 \`${litTextOfVar(s, numVarId)}\` 不能定型为 \`${sn}\``, spanOfVar(s, numVarId, ctx.span));
        node.litChecked = true;
        markErrored(s, [numVarId]);
        return false;
      }
      if (sn !== null && FLOATS.has(sn)) {
        node.leafTy = inner;
        if (outerOpt !== undefined) {
          const co: readonly Coercion[] = [{ kind: "NullLift", to: outerOpt }];
          node.leafCoerce = co;
          const e = litExprOfVar(s, numVarId);
          if (e !== null) s.pendingCoerces.push({ expr: e, coerce: co });
        }
        if (bindRoot) s.vars[root]!.state = { tag: "solved", ty: outerOpt ?? inner };
        runLiteralCheck(s, numVarId, inner);
        return true;
      }
      const co = literalCompatCo(dc, inner, "float");
      if (co !== null) {
        node.leafTy = inner;
        const fullCo = outerOpt !== undefined ? [...co, { kind: "NullLift" as const, to: outerOpt }] : co;
        if (fullCo.length > 0) {
          node.leafCoerce = fullCo;
          const e = litExprOfVar(s, numVarId);
          if (e !== null) s.pendingCoerces.push({ expr: e, coerce: fullCo });
        }
        if (bindRoot) s.vars[root]!.state = { tag: "solved", ty: outerOpt ?? inner };
        runLiteralCheck(s, numVarId, inner);
        return true;
      }
      diag(dc, E0345, `${ctx.where}：浮点字面量不能进入 \`${showType(dc, outerOpt ?? inner)}\` 位置`, ctx.mismatchSpan ?? spanOfVar(s, numVarId, ctx.span));
      node.litChecked = true;
      markErrored(s, [numVarId]);
      return false;
    }
    // isInt
    if (sn !== null && (sn in INT_RANGES || FLOATS.has(sn))) {
      node.leafTy = inner;
      if (outerOpt !== undefined) {
        const co: readonly Coercion[] = [{ kind: "NullLift", to: outerOpt }];
        node.leafCoerce = co;
        const e = litExprOfVar(s, numVarId);
        if (e !== null) s.pendingCoerces.push({ expr: e, coerce: co });
      }
      if (bindRoot) s.vars[root]!.state = { tag: "solved", ty: outerOpt ?? inner };
      runLiteralCheck(s, numVarId, inner);
      return true;
    }
    const co = literalCompatCo(dc, inner, "int");
    if (co !== null) {
      node.leafTy = inner;
      const fullCo = outerOpt !== undefined ? [...co, { kind: "NullLift" as const, to: outerOpt }] : co;
      if (fullCo.length > 0) {
        node.leafCoerce = fullCo;
        const e = litExprOfVar(s, numVarId);
        if (e !== null) s.pendingCoerces.push({ expr: e, coerce: fullCo });
      }
      if (bindRoot) s.vars[root]!.state = { tag: "solved", ty: outerOpt ?? inner };
      runLiteralCheck(s, numVarId, inner);
      return true;
    }
    diag(dc, E0345, `${ctx.where}：整数字面量不能进入 \`${showType(dc, outerOpt ?? inner)}\` 位置`, ctx.mismatchSpan ?? spanOfVar(s, numVarId, ctx.span));
    node.litChecked = true;
    markErrored(s, [numVarId]);
    return false;
  };

  if (fixedS.kind === "TypeResult") {
    return checkInner(fixedS.ok, fixedS);
  }
  if (fixedS.kind === "TypeNullable") {
    return checkInner(fixedS.inner, fixedS);
  }
  return checkInner(fixedS);
}

/** 规则 N：Free(?null | ?opt_int | ?opt_float) 遇具体类型 Fixed(S) */
function bindNullOrOptToFixed(
  s: SolveSession,
  varRoot: VarId,
  kind: Extract<InferVarKind, { tag: "null" | "opt_int" | "opt_float" }>,
  fixedS0: TypeExpr,
  ctx: JoinCtx,
): InferTy | null {
  const dc = s.dc;
  const fixedS = expandTypeAlias(dc, fixedS0) ?? fixedS0;
  const nVars = nullVarsOf(s, varRoot, kind);
  const mVars = numVarsOf(varRoot, kind);

  // 规则 N.1：S 可空（TypeNullable / 弱柄 / arena / gc(weak) 等）
  if (literalCompat(dc, fixedS, "null")) {
    if (kind.tag === "null") {
      s.vars[varRoot]!.state = { tag: "solved", ty: fixedS };
      return fixedS;
    }
    // ?opt_int / ?opt_float 仅与 TypeNullable(U) 的内层数值 U 兼容
    if (fixedS.kind !== "TypeNullable") {
      markErrored(s, [...nVars, ...mVars, varRoot]);
      diag(dc, E0345, `${ctx.where}：数值字面量不能进入 \`${showType(dc, fixedS)}\` 位置`, ctx.span);
      return null;
    }
    let allOk = true;
    for (const mv of mVars) {
      const ok = bindNumericVarToFixed(s, mv, fixedS, ctx, false);
      if (!ok) allOk = false;
    }
    if (!allOk) {
      // 已在浮点/数值叶子上精准报出 E0313 或 E0345（含 D349），置 null 叶子 errored 防叠报 E0312
      markErrored(s, [...nVars, ...mVars, varRoot]);
      return null;
    }
    s.vars[varRoot]!.state = { tag: "solved", ty: fixedS };
    return fixedS;
  }

  // 规则 N.2：S 非可空
  if (ctx.shellForm === "if" && ctx.hasOuterWant === false) {
    // 无外层 want 的 if 壳内部臂合流（设计卡 §3.1.3 规则 N.2，保持 s04 现行 2 条 E0345）：
    // 先在壳 span 报 E0345，不置 null 叶子 errored，保留未定 null 变量继续接受外层约束
    diag(dc, E0345, `if 两臂类型 \`${showType(dc, fixedS)}\` 与 \`null\` 不相同`, ctx.span);
    return inferVar(varRoot);
  }
  // 来自外部约束（Compat / PeerEq / 有外层 want 的壳等）：每个 null 叶子报 E0345 并置 errored = true
  for (const nv of nVars) {
    if (!s.vars[nv]!.errored) {
      diag(dc, E0345, `${ctx.where}：null 不能进入 \`${showType(dc, fixedS)}\` 位置`, spanOfVar(s, nv, ctx.span));
      s.vars[nv]!.errored = true;
    }
  }
  s.vars[varRoot]!.errored = true;
  // 若还含数值叶子，同步按 Fixed(S) 检查（如 1.5 进 i64 另报 E0313）
  for (const mv of mVars) {
    bindNumericVarToFixed(s, mv, fixedS, ctx, false);
  }
  return null;
}

// ---------------------------------------------------------------------------
// §3.1.3 表 1：严格满足交换律与结合律的对称 unifyJoin
// ---------------------------------------------------------------------------

/** 合并两个自由变量等价类（严格对称，满足交换律与结合律） */
function unifyTwoFreeVars(s: SolveSession, rA: VarId, rB: VarId, ctx: JoinCtx): InferTy | null {
  if (rA === rB) return inferVar(rA);
  const stA = s.vars[rA]!.state;
  const stB = s.vars[rB]!.state;
  if (stA.tag !== "free" || stB.tag !== "free") return null;
  const kA = stA.kind;
  const kB = stB.kind;

  // 对称序：按种类权重把较低权重放前、较高权重放后，保证任意两序逻辑同一路径
  const rank = (k: InferVarKind): number => {
    if (k.tag === "int") return 0;
    if (k.tag === "float") return 1;
    if (k.tag === "null") return 2;
    if (k.tag === "opt_int") return 3;
    if (k.tag === "opt_float") return 4;
    return 5; // general
  };
  if (rank(kA) > rank(kB)) return unifyTwoFreeVars(s, rB, rA, ctx);

  // 现在保证 rank(kA) <= rank(kB)
  // 1) general 遇任意自由变量
  if (kB.tag === "general") {
    if (kA.tag === "general") {
      const keepA = generalPriority(kA.origin) >= generalPriority(kB.origin);
      const keep = keepA ? rA : rB;
      const drop = keepA ? rB : rA;
      s.vars[drop]!.state = { tag: "link", target: keep };
      return inferVar(keep);
    }
    // 设计卡 FC-5（D122 / D347）：?null / ?opt_int / ?opt_float 遇 generic_param 绝不绑定 ?T
    if (kB.origin === "generic_param" && (kA.tag === "null" || kA.tag === "opt_int" || kA.tag === "opt_float")) {
      const nVars = nullVarsOf(s, rA, kA);
      const mVars = numVarsOf(rA, kA);
      markErrored(s, [...nVars, ...mVars, rA]);
      const meta = kB.paramMeta;
      const lbl = meta !== undefined ? `\`${meta.label}\` 的泛型形参 \`${meta.tp.name}\`` : ctx.where;
      diag(s.dc, E0345, `${lbl}：null 不参与类型实参推断`, spanOfVar(s, nVars[0] ?? rA, ctx.span), NULL_ARG_FIX);
      return null;
    }
    // 非 generic_param（或 generic_param 遇 ?int / ?float）：general 链接到另一方
    s.vars[rB]!.state = { tag: "link", target: rA };
    return inferVar(rA);
  }

  // 2) int ⊔ int → O(1) 拼接全部数值叶子的 ?int 等价类（保证顺序无关的逐叶子记账）
  if (kA.tag === "int" && kB.tag === "int") {
    const merged = allocVar(s, {
      tag: "int",
      litExpr: kA.litExpr,
      numVarList: catVarIds(numVarListOf(rA, kA), numVarListOf(rB, kB)),
    });
    s.vars[rA]!.state = { tag: "link", target: merged };
    s.vars[rB]!.state = { tag: "link", target: merged };
    return inferVar(merged);
  }
  // 3) int ⊔ float → O(1) 拼接全部数值叶子的 ?float 等价类（整数无损进浮点）
  if (kA.tag === "int" && kB.tag === "float") {
    const merged = allocVar(s, {
      tag: "float",
      litExpr: kB.litExpr,
      numVarList: catVarIds(numVarListOf(rA, kA), numVarListOf(rB, kB)),
    });
    s.vars[rA]!.state = { tag: "link", target: merged };
    s.vars[rB]!.state = { tag: "link", target: merged };
    return inferVar(merged);
  }
  // 4) float ⊔ float → O(1) 拼接全部数值叶子的 ?float 等价类
  if (kA.tag === "float" && kB.tag === "float") {
    const merged = allocVar(s, {
      tag: "float",
      litExpr: kA.litExpr,
      numVarList: catVarIds(numVarListOf(rA, kA), numVarListOf(rB, kB)),
    });
    s.vars[rA]!.state = { tag: "link", target: merged };
    s.vars[rB]!.state = { tag: "link", target: merged };
    return inferVar(merged);
  }
  // 5) null ⊔ null → O(1) 拼接 nullVarList 的新 ?null
  if (kA.tag === "null" && kB.tag === "null") {
    const merged = allocVar(s, {
      tag: "null",
      firstNullLeaf: kA.firstNullLeaf,
      nullVarList: catVarIds(nullVarListOf(rA, kA), nullVarListOf(rB, kB)),
    });
    s.vars[rA]!.state = { tag: "link", target: merged };
    s.vars[rB]!.state = { tag: "link", target: merged };
    return inferVar(merged);
  }
  // 6) 任何 (int|float|null|opt_int|opt_float) 跨族含 null 组合 → ?opt_int 或 ?opt_float（无自然型！）
  const hasFloat = kA.tag === "float" || kB.tag === "float" || kA.tag === "opt_float" || kB.tag === "opt_float";
  const firstNullLeaf =
    kA.tag === "null" || kA.tag === "opt_int" || kA.tag === "opt_float"
      ? kA.firstNullLeaf
      : (kB as Extract<InferVarKind, { tag: "null" | "opt_int" | "opt_float" }>).firstNullLeaf;
  const merged = allocVar(s, {
    tag: hasFloat ? "opt_float" : "opt_int",
    firstNullLeaf,
    nullVarList: catVarIds(nullVarListOf(rA, kA), nullVarListOf(rB, kB)),
    numVarList: catVarIds(numVarListOf(rA, kA), numVarListOf(rB, kB)),
  });
  s.vars[rA]!.state = { tag: "link", target: merged };
  s.vars[rB]!.state = { tag: "link", target: merged };
  return inferVar(merged);
}

/** 将整个数值等价类（?int / ?float，可能包含多个合并后的源数值叶子）统一绑定到具体类型 fixedS */
function bindNumericClassToFixed(
  s: SolveSession,
  varRoot: VarId,
  kind: Extract<InferVarKind, { tag: "int" | "float" }>,
  fixedS0: TypeExpr,
  ctx: JoinCtx,
): InferTy | null {
  const fixedS = expandTypeAlias(s.dc, fixedS0) ?? fixedS0;
  const mVars = numVarsOf(varRoot, kind);
  let allOk = true;
  for (const mv of mVars) {
    if (!bindNumericVarToFixed(s, mv, fixedS, ctx, false)) allOk = false;
  }
  if (!allOk) {
    markErrored(s, [...mVars, varRoot]);
    return null;
  }
  s.vars[varRoot]!.state = { tag: "solved", ty: fixedS };
  return fixedS;
}

/** 将一个自由变量 r 与非自由 InferTy（可能含内层 InferVar 的结构或具体 Fixed）合一 */
function unifyFreeWithOther(s: SolveSession, r: VarId, other: InferTy, ctx: JoinCtx): InferTy | null {
  const st = s.vars[r]!.state;
  if (st.tag !== "free") return unifyJoin(s, resolveTy(s, inferVar(r)), other, ctx);
  const k = st.kind;

  if (k.tag === "general") {
    // 设计卡 FC-5：generic_param 若遇到纯可空未知形态不绑定，常规先做 occurs check
    if (occursIn(s, r, other)) {
      diag(s.dc, E0345, `${ctx.where}：出现循环类型约束`, ctx.span);
      markErrored(s, [r]);
      return null;
    }
    s.vars[r]!.state = { tag: "solved", ty: other };
    return other;
  }

  // 若 other 本身是 InferNullable(inner)（非纯 TypeExpr）
  if (other.kind === "InferNullable") {
    if (occursIn(s, r, other)) {
      diag(s.dc, E0345, `${ctx.where}：出现循环类型约束`, ctx.span);
      markErrored(s, [...nullVarsOf(s, r, k), ...numVarsOf(r, k), r]);
      return null;
    }
    if (k.tag === "null") {
      s.vars[r]!.state = { tag: "solved", ty: other };
      return other;
    }
    if (k.tag === "int" || k.tag === "float" || k.tag === "opt_int" || k.tag === "opt_float") {
      // 为等价类内的全部数值叶子新建独立的内层数值等价类（绝不拿已链接到 r 的叶子作种子，防止自引用成环与覆盖链接）
      const mVars = numVarsOf(r, k);
      const hasFloat = k.tag === "float" || k.tag === "opt_float";
      const seedLit = litExprOfVar(s, mVars[0] ?? r) ?? ({ kind: "NullExpr", span: ctx.span } as Expr);
      const innerNumVar = allocVar(
        s,
        hasFloat
          ? { tag: "float", litExpr: seedLit, numVarList: varListFromArray(mVars) }
          : { tag: "int", litExpr: seedLit, numVarList: varListFromArray(mVars) },
      );
      const innerJ = unifyJoin(s, inferVar(innerNumVar), other.inner, ctx);
      if (innerJ === null) {
        markErrored(s, [...nullVarsOf(s, r, k), ...mVars, innerNumVar, r]);
        return null;
      }
      const wrapped = inferNullable(innerJ, other.span);
      if (occursIn(s, r, wrapped)) {
        diag(s.dc, E0345, `${ctx.where}：出现循环类型约束`, ctx.span);
        markErrored(s, [...nullVarsOf(s, r, k), ...mVars, innerNumVar, r]);
        return null;
      }
      // 仅当 r 仍处于原自由根（未被内层合一改写链接）时置为 solved(wrapped)
      const curRoot = findRoot(s, r);
      s.vars[curRoot]!.state = { tag: "solved", ty: wrapped };
      // 将全部源数值叶子重挂到内层数值等价类，并登记外层可空目标供 commitSession 挂 NullLift
      for (const mv of mVars) {
        s.vars[mv]!.state = { tag: "link", target: innerNumVar };
        s.vars[mv]!.pendingNullLiftTo = wrapped;
      }
      return wrapped;
    }
  }

  // 若 other 是其他容器包装（InferTuple / InferArray / InferResult / InferNominal）：字面量与容器直接不兼容
  if (isInferWrapper(other)) {
    markErrored(s, [...nullVarsOf(s, r, k), ...numVarsOf(r, k), r]);
    diag(s.dc, E0345, `${ctx.where}：字面量与复合类型不兼容`, ctx.span);
    return null;
  }

  // other 是具体 TypeExpr（Fixed(S)）
  if (k.tag === "int" || k.tag === "float") {
    return bindNumericClassToFixed(s, r, k, other, ctx);
  }
  return bindNullOrOptToFixed(s, r, k, other, ctx);
}

/** 对称合流（设计卡 §3.1.3 表 1 + 规则 N） */
export function unifyJoin(s: SolveSession, a0: InferTy, b0: InferTy, ctx: JoinCtx): InferTy | null {
  const a = expandIfConcrete(s.dc, resolveTy(s, a0));
  const b = expandIfConcrete(s.dc, resolveTy(s, b0));

  if (isNeverTy(a)) return b;
  if (isNeverTy(b)) return a;

  // 双方皆自由 InferVar
  if (a.kind === "InferVar" && b.kind === "InferVar") {
    return unifyTwoFreeVars(s, findRoot(s, a.id), findRoot(s, b.id), ctx);
  }
  if (a.kind === "InferVar") {
    return unifyFreeWithOther(s, findRoot(s, a.id), b, ctx);
  }
  if (b.kind === "InferVar") {
    return unifyFreeWithOther(s, findRoot(s, b.id), a, ctx);
  }

  // 结构容器递归合流：元组（InferTuple / TypeTuple 任意搭配）
  if ((a.kind === "InferTuple" || a.kind === "TypeTuple") && (b.kind === "InferTuple" || b.kind === "TypeTuple")) {
    if (a.items.length !== b.items.length) {
      diag(s.dc, E0345, `${ctx.where}：元组长度不匹配（${a.items.length} 与 ${b.items.length}）`, ctx.span);
      return null;
    }
    const items: InferTy[] = [];
    for (let i = 0; i < a.items.length; i++) {
      const ji = unifyJoin(s, a.items[i]!, b.items[i]!, ctx);
      if (ji === null) return null;
      items.push(ji);
    }
    return items.every((x) => !isInferWrapper(x))
      ? ({ kind: "TypeTuple", items: items as TypeExpr[], span: a.span } as TypeExpr)
      : inferTuple(items, a.span);
  }

  // 结构容器递归合流：定长数组（InferArray / TypeArray 任意搭配）
  if ((a.kind === "InferArray" || a.kind === "TypeArray") && (b.kind === "InferArray" || b.kind === "TypeArray")) {
    const la0 = a.kind === "TypeArray" ? lenValOf(s.dc, a) : a.len !== "" ? a.len : null;
    const lb0 = b.kind === "TypeArray" ? lenValOf(s.dc, b) : b.len !== "" ? b.len : null;
    const la = la0 !== null ? String(la0) : null;
    const lb = lb0 !== null ? String(lb0) : null;
    if (la !== null && lb !== null && la !== lb) {
      diag(s.dc, E0345, `${ctx.where}：定长数组长度不匹配（[${la}] 与 [${lb}]）`, ctx.span);
      return null;
    }
    const ej = unifyJoin(s, a.elem, b.elem, ctx);
    if (ej === null) return null;
    const len = la ?? lb ?? a.len ?? b.len;
    return !isInferWrapper(ej)
      ? ({ kind: "TypeArray", len, elem: ej as TypeExpr, span: a.span } as TypeExpr)
      : inferArray(len, ej, a.span);
  }

  // 结构容器递归合流：可空（InferNullable / TypeNullable）
  if ((a.kind === "InferNullable" || a.kind === "TypeNullable") && (b.kind === "InferNullable" || b.kind === "TypeNullable")) {
    const ij = unifyJoin(s, a.inner, b.inner, ctx);
    if (ij === null) return null;
    return !isInferWrapper(ij)
      ? ({ kind: "TypeNullable", inner: ij as TypeExpr, span: a.span } as TypeExpr)
      : inferNullable(ij, a.span);
  }

  // 名义泛型容器递归合流（InferNominal 与 TypeName / InferNominal）
  if ((a.kind === "InferNominal" || a.kind === "TypeName") && (b.kind === "InferNominal" || b.kind === "TypeName")) {
    const baseA = a.kind === "InferNominal" ? a.base : a;
    const baseB = b.kind === "InferNominal" ? b.base : b;
    const argsA: readonly InferTy[] = a.kind === "InferNominal" ? a.args : lastTypeArgs(a);
    const argsB: readonly InferTy[] = b.kind === "InferNominal" ? b.args : lastTypeArgs(b);
    if ((a.kind === "InferNominal" || b.kind === "InferNominal") && nomName(baseA) === nomName(baseB) && argsA.length === argsB.length) {
      const merged: InferTy[] = [];
      for (let i = 0; i < argsA.length; i++) {
        const aj = unifyJoin(s, argsA[i]!, argsB[i]!, ctx);
        if (aj === null) return null;
        merged.push(aj);
      }
      if (merged.every((x) => !isInferWrapper(x))) {
        const segArgs = [...baseA.segArgs.slice(0, -1), merged as TypeExpr[]];
        return { ...baseA, segArgs } as TypeName;
      }
      return inferNominal(baseA, merged);
    }
  }

  // 双方皆具体 TypeExpr：委托现行无损拓宽合并 joinCompatTy
  if (!isInferWrapper(a) && !isInferWrapper(b)) {
    const joined = joinCompatTy(s.dc, a, b);
    if (joined !== null) return joined;
    diag(s.dc, E0345, `${ctx.where}：类型 \`${showType(s.dc, a)}\` 与 \`${showType(s.dc, b)}\` 不兼容`, ctx.span);
    return null;
  }

  diag(s.dc, E0345, `${ctx.where}：复合类型结构不兼容`, ctx.span);
  return null;
}

// ---------------------------------------------------------------------------
// 单向兼容约束 Compat(want, act)（外部期望下推，非对称）
// ---------------------------------------------------------------------------

/** 返回 true 表示该 Compat 已完全消解，false 表示依赖未定变量需留待后续迭代 */
function applyCompat(s: SolveSession, want0: InferTy, act0: InferTy, leaf: Expr, where: string): boolean {
  const want = expandIfConcrete(s.dc, resolveTy(s, want0));
  const act = expandIfConcrete(s.dc, resolveTy(s, act0));
  if (isNeverTy(act)) return true;

  // 若 want 仍是自由 InferVar：先检测 want 侧 occurs check（防循环约束），再仅当 act 已具体时推进
  if (want.kind === "InferVar") {
    const rW = findRoot(s, want.id);
    if (act.kind === "InferVar" && findRoot(s, act.id) === rW) return true;
    const stW = s.vars[rW]!.state;
    if (stW.tag === "free" && stW.kind.tag === "general") {
      if (occursIn(s, rW, act)) {
        diag(s.dc, E0345, `${where}：出现循环类型约束`, leaf.span);
        markErrored(s, [rW]);
        return true;
      }
      if (isFullyConcrete(s, act)) {
        s.vars[rW]!.state = { tag: "solved", ty: act };
        return true;
      }
    }
    return false;
  }

  // 若 act 是自由 InferVar：把具体 want 下推给 act（外部约束，不走 if 壳双报）
  if (act.kind === "InferVar") {
    const rA = findRoot(s, act.id);
    const stA = s.vars[rA]!.state;
    if (stA.tag !== "free") return applyCompat(s, want, resolveTy(s, act), leaf, where);
    if (stA.kind.tag === "general") {
      if (occursIn(s, rA, want)) {
        diag(s.dc, E0345, `${where}：出现循环类型约束`, leaf.span);
        markErrored(s, [rA]);
        return true;
      }
      s.vars[rA]!.state = { tag: "solved", ty: want };
      return true;
    }
    // want 含未定内层 InferVar 时先等 want 进一步收敛（但若 want 是 InferNullable 或具体 TypeExpr 可立即下推）
    if (isInferWrapper(want)) {
      if (want.kind === "InferNullable" && !isFullyConcrete(s, want)) return false;
      unifyFreeWithOther(s, rA, want, { span: leaf.span, where });
      return true;
    }
    // want 是具体 TypeExpr：执行外部下推（规则 N / FC-3）
    if (stA.kind.tag === "int" || stA.kind.tag === "float") {
      bindNumericClassToFixed(s, rA, stA.kind, want, { span: leaf.span, where });
      return true;
    }
    bindNullOrOptToFixed(s, rA, stA.kind, want, { span: leaf.span, where });
    return true;
  }

  // 容器结构递归下推
  if ((want.kind === "TypeTuple" || want.kind === "InferTuple") && (act.kind === "TypeTuple" || act.kind === "InferTuple")) {
    if (want.items.length !== act.items.length) {
      diag(s.dc, E0345, `${where}：元组长度不匹配`, leaf.span);
      return true;
    }
    let allDone = true;
    for (let i = 0; i < want.items.length; i++) {
      if (!applyCompat(s, want.items[i]!, act.items[i]!, leaf, where)) allDone = false;
    }
    return allDone;
  }
  if ((want.kind === "TypeArray" || want.kind === "InferArray") && (act.kind === "TypeArray" || act.kind === "InferArray")) {
    const lw0 = want.kind === "TypeArray" ? lenValOf(s.dc, want) : want.len !== "" ? want.len : null;
    const la0 = act.kind === "TypeArray" ? lenValOf(s.dc, act) : act.len !== "" ? act.len : null;
    const lw = lw0 !== null ? String(lw0) : null;
    const la = la0 !== null ? String(la0) : null;
    if (lw !== null && la !== null && lw !== la) {
      diag(s.dc, E0345, `${where}：定长数组长度不匹配`, leaf.span);
      return true;
    }
    return applyCompat(s, want.elem, act.elem, leaf, where);
  }
  if ((want.kind === "TypeName" || want.kind === "InferNominal") && (act.kind === "TypeName" || act.kind === "InferNominal")) {
    if (want.kind === "InferNominal" || act.kind === "InferNominal") {
      const baseW = want.kind === "InferNominal" ? want.base : want;
      const baseA = act.kind === "InferNominal" ? act.base : act;
      const argsW: readonly InferTy[] = want.kind === "InferNominal" ? want.args : lastTypeArgs(want);
      const argsA: readonly InferTy[] = act.kind === "InferNominal" ? act.args : lastTypeArgs(act);
      if (nomName(baseW) === nomName(baseA) && argsW.length === argsA.length) {
        let allDone = true;
        for (let i = 0; i < argsW.length; i++) {
          if (!applyCompat(s, argsW[i]!, argsA[i]!, leaf, where)) allDone = false;
        }
        return allDone;
      }
      diag(s.dc, E0345, `${where}：类型不兼容`, leaf.span);
      return true;
    }
  }
  if ((want.kind === "TypeNullable" || want.kind === "InferNullable") && (act.kind === "TypeNullable" || act.kind === "InferNullable")) {
    if (want.kind === "InferNullable" || act.kind === "InferNullable") {
      return applyCompat(s, want.inner, act.inner, leaf, where);
    }
  }
  // 非可空 act 进可空 want（NullLift 壳内下推）
  if ((want.kind === "TypeNullable" || want.kind === "InferNullable") && act.kind !== "TypeNullable" && act.kind !== "InferNullable") {
    if (isInferWrapper(want) || isInferWrapper(act)) {
      return applyCompat(s, want.inner, act, leaf, where);
    }
  }

  // 双方皆具体 TypeExpr：委托 compatCo 校验并收集转换链
  if (!isInferWrapper(want) && !isInferWrapper(act)) {
    const co = compatCo(s.dc, want, act);
    if (co === null) {
      diag(s.dc, E0345, `${where}：期望 \`${showType(s.dc, want)}\`，实际为 \`${showType(s.dc, act)}\``, leaf.span);
    } else if (co.length > 0) {
      s.pendingCoerces.push({ expr: leaf, coerce: co });
    }
    return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// 泛型参数结构合一辅助（InstCall / InstCtor 共用，守住 FC-5 / D122 / D116）
// ---------------------------------------------------------------------------

function bareParamName(t: TypeExpr): string | null {
  return t.kind === "TypeName" && t.path.length === 1 && (t.segArgs[0]?.length ?? 0) === 0 ? t.path[0]! : null;
}

/** 将模板 TypeExpr 里的泛型形参替换为对应的 InferVar(paramVars) */
function substParamsToInfer(
  t: TypeExpr,
  tpMap: ReadonlyMap<string, VarId>,
  dc: DeclCheckCtx,
): InferTy {
  const te = expandTypeAlias(dc, t) ?? t;
  if (te.kind === "TypeName") {
    const bn = bareParamName(te);
    if (bn !== null && tpMap.has(bn)) return inferVar(tpMap.get(bn)!);
    const args = lastTypeArgs(te);
    if (args.length > 0) {
      const sub = args.map((a) => substParamsToInfer(a, tpMap, dc));
      if (sub.some(isInferWrapper)) return inferNominal(te, sub);
    }
    return te;
  }
  if (te.kind === "TypeNullable") {
    const inner = substParamsToInfer(te.inner, tpMap, dc);
    return isInferWrapper(inner) ? inferNullable(inner, te.span) : te;
  }
  if (te.kind === "TypeTuple") {
    const items = te.items.map((x) => substParamsToInfer(x, tpMap, dc));
    return items.some(isInferWrapper) ? inferTuple(items, te.span) : te;
  }
  if (te.kind === "TypeArray") {
    const elem = substParamsToInfer(te.elem, tpMap, dc);
    return isInferWrapper(elem) ? inferArray(te.len, elem, te.span) : te;
  }
  if (te.kind === "TypeResult") {
    const ok = substParamsToInfer(te.ok, tpMap, dc);
    return isInferWrapper(ok) ? inferResult(ok, te.error, te.span) : te;
  }
  return te;
}

/** 在实参位置按形参模式 pt 与实参类型 at 抽取 tpName 对应的 InferTy */
function extractParamBinding(
  s: SolveSession,
  pt0: TypeExpr,
  at0: InferTy,
  tpName: string,
): InferTy | null {
  const pt = expandTypeAlias(s.dc, pt0) ?? pt0;
  const at = expandIfConcrete(s.dc, resolveTy(s, at0));
  if (bareParamName(pt) === tpName) return at;
  if (pt.kind === "TypeNullable" && (at.kind === "TypeNullable" || at.kind === "InferNullable")) {
    return extractParamBinding(s, pt.inner, at.inner, tpName);
  }
  if (pt.kind === "TypeArray" && (at.kind === "TypeArray" || at.kind === "InferArray")) {
    return extractParamBinding(s, pt.elem, at.elem, tpName);
  }
  if (pt.kind === "TypeSlice" && at.kind === "TypeSlice") {
    return extractParamBinding(s, pt.elem, at.elem, tpName);
  }
  if (pt.kind === "TypeResult" && (at.kind === "TypeResult" || at.kind === "InferResult")) {
    return extractParamBinding(s, pt.ok, at.ok, tpName);
  }
  if (pt.kind === "TypeTuple" && (at.kind === "TypeTuple" || at.kind === "InferTuple")) {
    for (let i = 0; i < pt.items.length && i < at.items.length; i++) {
      const r = extractParamBinding(s, pt.items[i]!, at.items[i]!, tpName);
      if (r !== null) return r;
    }
  }
  if (pt.kind === "TypeName" && (at.kind === "TypeName" || at.kind === "InferNominal")) {
    const pa = lastTypeArgs(pt);
    const aa: readonly InferTy[] = at.kind === "InferNominal" ? at.args : lastTypeArgs(at);
    for (let i = 0; i < pa.length && i < aa.length; i++) {
      const r = extractParamBinding(s, pa[i]!, aa[i]!, tpName);
      if (r !== null) return r;
    }
  }
  return null;
}

function isNullishFreeVar(s: SolveSession, t: InferTy): VarId | null {
  const r = resolveTy(s, t);
  if (r.kind !== "InferVar") return null;
  const root = findRoot(s, r.id);
  const st = s.vars[root]!.state;
  if (st.tag === "free" && (st.kind.tag === "null" || st.kind.tag === "opt_int" || st.kind.tag === "opt_float")) {
    return root;
  }
  return null;
}

function isFreeVarOf(s: SolveSession, id: VarId): boolean {
  return s.vars[findRoot(s, id)]!.state.tag === "free";
}

/** 求解单条 InstCall 约束（设计卡 §3.1.4 五级序 + FC-5 + FC-10）；finalPass 为 true 时落盘失败关闭诊断 */
function stepInstCall(
  s: SolveSession,
  c: Extract<Constraint, { kind: "InstCall" }>,
  finalPass: boolean,
): boolean {
  const dc = s.dc;
  const { spec, call, argTys } = c;
  const exp = c.expected !== null ? expandIfConcrete(dc, resolveTy(s, c.expected)) : null;

  // 0) 多候选关联函数（W.mk()）筛选（设计卡 FC-10）
  let typeParams = spec.typeParams;
  let paramPats = spec.paramPats;
  let retPat = spec.retPat;
  let chosenImplId: string | undefined;

  if (spec.assocCandidates !== undefined && spec.assocCandidates.length > 0) {
    const cands = spec.assocCandidates;
    if (cands.length === 1) {
      chosenImplId = cands[0]!.implId;
      typeParams = cands[0]!.typeParams;
      paramPats = cands[0]!.paramPats;
      retPat = cands[0]!.retPat;
    } else {
      const expConcrete = exp !== null && isFullyConcrete(s, exp) ? zonkInternal(s, exp, false) : null;
      let matched = cands;
      if (expConcrete !== null) {
        const hits = cands.filter((cand) => {
          if (cand.retPat === null) return false;
          const tpSet = new Set(cand.typeParams.map((tp) => tp.name));
          const pb = dc.in.idx.typeQueryContext.targetPtrBytes ?? 8;
          const evc = dc.in.idx.typeQueryContext.evalConstInt;
          const rPat = patOfType(cand.retPat, tpSet, dc.in.idx.typeAliases, undefined, undefined, pb, evc);
          return matchPat(rPat, expConcrete, new Map<string, TypeExpr>(), tpSet, dc.in.idx.typeAliases, pb, evc);
        });
        if (hits.length === 1) matched = hits;
      }
      if (matched.length === 1) {
        chosenImplId = matched[0]!.implId;
        typeParams = matched[0]!.typeParams;
        paramPats = matched[0]!.paramPats;
        retPat = matched[0]!.retPat;
      } else {
        if (!finalPass) return false;
        // 最终结算仍不唯一：检查是否两两重叠（已报 E0317 时不叠报 E0518）
        let anyOverlap = false;
        for (let i = 0; i < cands.length && !anyOverlap; i++) {
          for (let j = i + 1; j < cands.length; j++) {
            if (unifyPat(cands[i]!.targetPat, cands[j]!.targetPat, new Map<string, ImplPatArg>())) {
              anyOverlap = true;
              break;
            }
          }
        }
        if (!anyOverlap) {
          diag(dc, E0518, `\`${spec.label}\` 存在多个不相交的 impl 候选，无法按上下文唯一确定提供者`, spec.ambigSpan ?? spec.span);
        }
        if (spec.retVar !== undefined) markErrored(s, [spec.retVar]);
        return true;
      }
    }
  }

  // 1) 显式类型实参
  if (spec.explicitArgs !== undefined) {
    for (let i = 0; i < Math.min(spec.explicitArgs.length, spec.paramVars.length); i++) {
      const r = findRoot(s, spec.paramVars[i]!);
      if (s.vars[r]!.state.tag === "free") {
        s.vars[r]!.state = { tag: "solved", ty: spec.explicitArgs[i]! };
      }
    }
  }

  // 2) 非可空期望对返回模式合一（D116：去向为 T? 而返回模式非 T? 时留到步骤 4 后备）
  const retN = retPat !== null ? (expandTypeAlias(dc, retPat) ?? retPat) : null;
  const expIsOptLift =
    exp !== null &&
    (exp.kind === "TypeNullable" || exp.kind === "InferNullable") &&
    retN !== null &&
    retN.kind !== "TypeNullable";
  const liftedWant: InferTy | null = expIsOptLift ? (exp as { readonly inner: InferTy }).inner : null;

  if (retPat !== null && exp !== null && !expIsOptLift && isFullyConcrete(s, exp)) {
    for (let i = 0; i < typeParams.length; i++) {
      const pv = spec.paramVars[i];
      if (pv === undefined || !isFreeVarOf(s, pv)) continue;
      const b = extractParamBinding(s, retPat, exp, typeParams[i]!.name);
      if (b !== null && isFullyConcrete(s, b)) {
        s.vars[findRoot(s, pv)]!.state = { tag: "solved", ty: b };
      }
    }
  }

  // 3) 实参合一（硬类型优先；设计卡 FC-5 / D122：?null / ?opt_* 禁绑 generic_param）
  let blockedByNullArg = false;
  for (let i = 0; i < typeParams.length; i++) {
    const pv = spec.paramVars[i];
    if (pv === undefined) continue;
    const tp = typeParams[i]!;
    for (let pi = 0; pi < paramPats.length && pi < argTys.length; pi++) {
      const pt = paramPats[pi];
      const at = argTys[pi];
      if (pt === null || pt === undefined || at === undefined) continue;
      const b = extractParamBinding(s, pt, at, tp.name);
      if (b === null) continue;
      // 设计卡 FC-5：?null / ?opt_int / ?opt_float 实参落在泛型形参位 → 禁绑、报 E0345 + NULL_ARG_FIX、置 errored = true
      const nullRoot = isNullishFreeVar(s, b);
      if (nullRoot !== null) {
        const nSt = s.vars[nullRoot]!.state;
        if (nSt.tag === "free") {
          const nVars = nullVarsOf(s, nullRoot, nSt.kind);
          const mVars = numVarsOf(nullRoot, nSt.kind);
          markErrored(s, [...nVars, ...mVars, nullRoot, pv]);
          const argSpan = spec.argExprs?.[pi]?.span ?? spanOfVar(s, nVars[0] ?? nullRoot, spec.span);
          diag(dc, E0345, `\`${spec.label}\` 的第 ${pi + 1} 个实参：null 不参与类型实参推断`, argSpan, NULL_ARG_FIX);
        }
        blockedByNullArg = true;
        continue;
      }
      // 严禁把 ?T 自绑定到自己（关闭 D347 根因）
      if (b.kind === "InferVar" && findRoot(s, b.id) === findRoot(s, pv)) continue;
      if (isFullyConcrete(s, b)) {
        const pr = findRoot(s, pv);
        const cur = s.vars[pr]!.state;
        if (cur.tag === "free") {
          s.vars[pr]!.state = { tag: "solved", ty: b };
        } else if (cur.tag === "solved" && isFullyConcrete(s, cur.ty)) {
          const prevT = zonkInternal(s, cur.ty, false);
          const nextT = zonkInternal(s, b, false);
          if (prevT !== null && nextT !== null && showType(dc, prevT) !== showType(dc, nextT)) {
            diag(dc, E0345, `\`${spec.label}\` 的泛型形参 \`${tp.name}\` 绑定冲突：\`${showType(dc, prevT)}\` 与 \`${showType(dc, nextT)}\``, spec.span);
          }
        }
      }
    }
  }

  // 4) D116 剥 ? 后期望后备（仅补步骤 3 仍未绑定的形参）
  if (retPat !== null && liftedWant !== null && isFullyConcrete(s, liftedWant)) {
    for (let i = 0; i < typeParams.length; i++) {
      const pv = spec.paramVars[i];
      if (pv === undefined || !isFreeVarOf(s, pv)) continue;
      const b = extractParamBinding(s, retPat, liftedWant, typeParams[i]!.name);
      if (b !== null && isFullyConcrete(s, b)) {
        s.vars[findRoot(s, pv)]!.state = { tag: "solved", ty: b };
      }
    }
  }

  // 检查是否所有泛型形参均已解决
  const allSolved = spec.paramVars.every((pv) => {
    const r = resolveTy(s, inferVar(pv));
    return isFullyConcrete(s, r);
  });

  if (!allSolved && !blockedByNullArg && !finalPass) return false;

  if (!allSolved) {
    // 最终结算：未定形参报 E0345（若已因 D122 标记 errored 则不再重复报）
    for (let i = 0; i < typeParams.length && i < spec.paramVars.length; i++) {
      const pv = spec.paramVars[i]!;
      const pr = findRoot(s, pv);
      if (s.vars[pr]!.state.tag === "free" && !s.vars[pr]!.errored) {
        diag(dc, E0345, `\`${spec.label}\` 的泛型形参 \`${typeParams[i]!.name}\` 无法从实参或上下文推断`, spec.span);
        markErrored(s, [pr]);
      }
    }
    if (spec.retVar !== undefined) markErrored(s, [spec.retVar]);
    return true;
  }

  // 全部形参已解出：反向把形参类型通过 Compat 下推给各实参，并绑定 retVar 与记录 e.inst.call
  const tpMap = new Map<string, VarId>();
  const resolvedArgs: TypeExpr[] = [];
  for (let i = 0; i < typeParams.length && i < spec.paramVars.length; i++) {
    tpMap.set(typeParams[i]!.name, spec.paramVars[i]!);
    const t = zonkInternal(s, inferVar(spec.paramVars[i]!), false);
    if (t !== null) resolvedArgs.push(t);
  }
  for (let pi = 0; pi < paramPats.length && pi < argTys.length; pi++) {
    const pt = paramPats[pi];
    if (pt === null || pt === undefined) continue;
    const expectedArg = substParamsToInfer(pt, tpMap, dc);
    const leaf = spec.argExprs?.[pi] ?? call;
    applyCompat(s, expectedArg, argTys[pi]!, leaf, `${spec.label} 第 ${pi + 1} 个实参`);
  }
  if (spec.retVar !== undefined && retPat !== null) {
    const retTy = substParamsToInfer(retPat, tpMap, dc);
    unifyJoin(s, inferVar(spec.retVar), retTy, { span: spec.span, where: spec.label });
  } else if (spec.retVar !== undefined && chosenImplId !== undefined && exp !== null) {
    unifyJoin(s, inferVar(spec.retVar), exp, { span: spec.span, where: spec.label });
  }

  const ci: CallInst = {
    recvTy: null,
    implArgs: [],
    dictArgs: resolvedArgs,
    recvDicts: false,
    ...(chosenImplId !== undefined ? { implId: chosenImplId } : {}),
  };
  s.pendingInsts.push({
    expr: call,
    inst: {
      call: ci,
      ...(spec.paramModes !== undefined ? { callParamModes: spec.paramModes } : {}),
    },
  });
  return true;
}

/** 求解单条 InstCtor 约束（关闭 D282 / D331 双向推导） */
function stepInstCtor(
  s: SolveSession,
  c: Extract<Constraint, { kind: "InstCtor" }>,
  finalPass: boolean,
): boolean {
  const dc = s.dc;
  const { spec, ctor, fieldTys } = c;
  const exp = c.expected !== null ? expandIfConcrete(dc, resolveTy(s, c.expected)) : null;

  // 1) 显式实参
  if (spec.explicitArgs !== undefined) {
    for (let i = 0; i < Math.min(spec.explicitArgs.length, spec.paramVars.length); i++) {
      const r = findRoot(s, spec.paramVars[i]!);
      if (s.vars[r]!.state.tag === "free") {
        s.vars[r]!.state = { tag: "solved", ty: spec.explicitArgs[i]! };
      }
    }
  }

  // 2) 期望类型剥壳（支持 Bag<i64>、Bag<i64>?）合一绑定形参
  const peelExp = (t: InferTy | null): InferTy | null => {
    if (t === null) return null;
    if (t.kind === "TypeNullable" || t.kind === "InferNullable") return peelExp(t.inner);
    if (t.kind === "TypeResult" || t.kind === "InferResult") return peelExp(t.ok);
    return t;
  };
  const baseExp = peelExp(exp);
  if (baseExp !== null && (baseExp.kind === "TypeName" || baseExp.kind === "InferNominal")) {
    const expArgs: readonly InferTy[] = baseExp.kind === "InferNominal" ? baseExp.args : lastTypeArgs(baseExp);
    for (let i = 0; i < expArgs.length && i < spec.paramVars.length; i++) {
      const pv = spec.paramVars[i]!;
      if (!isFreeVarOf(s, pv)) continue;
      if (isFullyConcrete(s, expArgs[i]!)) {
        s.vars[findRoot(s, pv)]!.state = { tag: "solved", ty: expArgs[i]! };
      }
    }
  }

  // 3) 按字段类型合一绑定未定形参（同样守住 FC-5）
  const fieldPatMap = new Map(spec.fieldPats);
  const fieldExprMap = new Map(spec.fieldExprs ?? []);
  for (let i = 0; i < spec.typeParams.length && i < spec.paramVars.length; i++) {
    const pv = spec.paramVars[i]!;
    if (!isFreeVarOf(s, pv)) continue;
    const tp = spec.typeParams[i]!;
    for (const [fname, fty] of fieldTys) {
      const fpat = fieldPatMap.get(fname);
      if (fpat === undefined) continue;
      const b = extractParamBinding(s, fpat, fty, tp.name);
      if (b === null) continue;
      const nullRoot = isNullishFreeVar(s, b);
      if (nullRoot !== null) {
        const nSt = s.vars[nullRoot]!.state;
        if (nSt.tag === "free") {
          const nVars = nullVarsOf(s, nullRoot, nSt.kind);
          markErrored(s, [...nVars, nullRoot, pv]);
          diag(dc, E0345, `\`${spec.label}\` 字段 \`${fname}\`：null 不参与类型实参推断`, fieldExprMap.get(fname)?.span ?? spec.span, NULL_ARG_FIX);
        }
        continue;
      }
      if (isFullyConcrete(s, b)) {
        s.vars[findRoot(s, pv)]!.state = { tag: "solved", ty: b };
        break;
      }
    }
  }

  const allSolved = spec.paramVars.every((pv) => isFullyConcrete(s, resolveTy(s, inferVar(pv))));
  if (!allSolved && !finalPass) return false;

  if (!allSolved) {
    for (let i = 0; i < spec.typeParams.length && i < spec.paramVars.length; i++) {
      const pr = findRoot(s, spec.paramVars[i]!);
      if (s.vars[pr]!.state.tag === "free" && !s.vars[pr]!.errored) {
        diag(dc, E0345, `\`${spec.label}\` 的泛型形参 \`${spec.typeParams[i]!.name}\` 无法推断`, spec.span);
        markErrored(s, [pr]);
      }
    }
    if (spec.resVar !== undefined) markErrored(s, [spec.resVar]);
    return true;
  }

  // 全部形参已解出：反向把字段期望类型下推给每个字段值，并提交构造结果与 e.inst.ctor
  const resolvedArgs: TypeExpr[] = [];
  const tpMap = new Map<string, VarId>();
  for (let i = 0; i < spec.typeParams.length && i < spec.paramVars.length; i++) {
    tpMap.set(spec.typeParams[i]!.name, spec.paramVars[i]!);
    resolvedArgs.push(zonkInternal(s, inferVar(spec.paramVars[i]!), false)!);
  }
  for (const [fname, fty] of fieldTys) {
    const fpat = fieldPatMap.get(fname);
    if (fpat === undefined) continue;
    const expectedField = substParamsToInfer(fpat, tpMap, dc);
    const leaf = fieldExprMap.get(fname) ?? ctor;
    applyCompat(s, expectedField, fty, leaf, `${spec.label}.${fname}`);
  }
  const instTy: TypeName = {
    ...spec.base,
    segArgs: [...spec.base.segArgs.slice(0, -1), resolvedArgs],
  };
  if (spec.resVar !== undefined) {
    unifyJoin(s, inferVar(spec.resVar), instTy, { span: spec.span, where: spec.label });
  }
  s.pendingInsts.push({ expr: ctor, inst: { ctor: resolvedArgs } });
  return true;
}

// ---------------------------------------------------------------------------
// Phase 2a / 2b / 2c 求解主循环（设计卡 §3.2）
// ---------------------------------------------------------------------------

/** 将不含无自然型自由变量的 InferTy 内的 ?int → i64、?float → f64 默认化；返回是否有变量发生变更 */
function defaultNaturalVarsIn(s: SolveSession, t: InferTy): boolean {
  const r = resolveTy(s, t);
  if (r.kind === "InferVar") {
    const root = findRoot(s, r.id);
    const st = s.vars[root]!.state;
    if (st.tag !== "free") return false;
    if (st.kind.tag === "int") {
      const def = nameTy("i64", spanOfVar(s, root, s.vars[root]!.initialKind.tag === "int" ? s.vars[root]!.initialKind.litExpr.span : { file: "", startLine: 0, startCol: 0, endLine: 0, endCol: 0 }));
      s.vars[root]!.state = { tag: "solved", ty: def };
      return true;
    }
    if (st.kind.tag === "float") {
      const def = nameTy("f64", spanOfVar(s, root, { file: "", startLine: 0, startCol: 0, endLine: 0, endCol: 0 }));
      s.vars[root]!.state = { tag: "solved", ty: def };
      return true;
    }
    return false;
  }
  let changed = false;
  if (r.kind === "InferTuple") {
    for (const it of r.items) if (defaultNaturalVarsIn(s, it)) changed = true;
  } else if (r.kind === "InferArray") {
    if (defaultNaturalVarsIn(s, r.elem)) changed = true;
  } else if (r.kind === "InferNullable") {
    if (defaultNaturalVarsIn(s, r.inner)) changed = true;
  } else if (r.kind === "InferResult") {
    if (defaultNaturalVarsIn(s, r.ok)) changed = true;
  } else if (r.kind === "InferNominal") {
    for (const a of r.args) if (defaultNaturalVarsIn(s, a)) changed = true;
  }
  return changed;
}

/** Phase 2a：单轮约束定点消解（支持从 startIdx 起局部定点，避免重扫已消解前缀） */
function runPhase2aRange(s: SolveSession, startIdx: number): void {
  const len = s.constraints.length;
  if (startIdx >= len) return;
  const MAX_ROUNDS = Math.max(8, (len - startIdx) * 4 + 8);
  for (let round = 0; round < MAX_ROUNDS; round++) {
    let progressed = false;
    const beforeSolved = countSolvedVars(s);

    for (let i = startIdx; i < s.constraints.length; i++) {
      if (s.done[i]) continue;
      const c = s.constraints[i]!;
      if (c.kind === "Equal") {
        unifyJoin(s, c.a, c.b, { span: c.span, where: c.where });
        s.done[i] = true;
        progressed = true;
      } else if (c.kind === "Join") {
        const ctx: JoinCtx = {
          span: c.span,
          where: c.where,
          ...(c.shellForm !== undefined ? { shellForm: c.shellForm } : {}),
          hasOuterWant: c.hasOuterWant,
        };
        let acc: InferTy | null = null;
        let failed = false;
        for (const m of c.members) {
          if (acc === null) {
            acc = resolveTy(s, m);
          } else {
            const j = unifyJoin(s, acc, m, ctx);
            if (j === null) {
              failed = true;
              break;
            }
            acc = j;
          }
        }
        if (!failed && acc !== null) {
          unifyJoin(s, inferVar(c.res), acc, ctx);
        } else if (failed) {
          markErrored(s, [c.res]);
        }
        s.done[i] = true;
        progressed = true;
      } else if (c.kind === "Compat") {
        if (applyCompat(s, c.want, c.act, c.leaf, c.where)) {
          s.done[i] = true;
          progressed = true;
        }
      } else if (c.kind === "PeerEq") {
        const L = resolveTy(s, c.lhs);
        const R = resolveTy(s, c.rhs);
        const lConc = isFullyConcrete(s, L);
        const rConc = isFullyConcrete(s, R);
        if (lConc && !rConc) {
          applyCompat(s, L, R, c.rhsExpr, "比较运算");
          s.done[i] = true;
          progressed = true;
        } else if (rConc && !lConc) {
          applyCompat(s, R, L, c.lhsExpr, "比较运算");
          s.done[i] = true;
          progressed = true;
        } else if (lConc && rConc) {
          s.done[i] = true;
          progressed = true;
        } else if (hasNaturalType(s, L) && hasNaturalType(s, R)) {
          unifyJoin(s, L, R, { span: c.span, where: "比较运算" });
          s.done[i] = true;
          progressed = true;
        }
        // 否则至少一侧 hasNaturalType === false 且另一侧未具体化：暂不合并，留待 Phase 2b 门控处理
      } else if (c.kind === "Coalesce") {
        const resT = resolveTy(s, inferVar(c.res));
        if (isFullyConcrete(s, resT)) {
          // 规则 P.2：外层已下推具体期望 T → 向 left 推 T?，向 right 推 T
          const resConcrete = zonkInternal(s, resT, false)!;
          const optT: TypeExpr = { kind: "TypeNullable", inner: resConcrete, span: c.span } as TypeExpr;
          applyCompat(s, optT, c.left, c.leftExpr, "?? 左侧");
          applyCompat(s, resConcrete, c.right, c.rightExpr, "?? 右侧");
          s.done[i] = true;
          progressed = true;
        } else if (literalOnly(c.leftExpr, s.dc) && isNullishFreeVar(s, c.left) !== null) {
          // 规则 P.2（r10）：left 为纯字面量 null → res 复用 right（等 res 定型后再回推 T? 给 left）
          const rRight = resolveTy(s, c.right);
          if (resT.kind === "InferVar" && (rRight.kind !== "InferVar" || findRoot(s, resT.id) !== findRoot(s, rRight.id))) {
            unifyJoin(s, inferVar(c.res), rRight, { span: c.span, where: "??" });
            progressed = true;
          }
        } else {
          // 若左侧已自主定型为具体 TypeNullable(U)，向右侧推 U 并绑定 res := U
          const lT = expandIfConcrete(s.dc, resolveTy(s, c.left));
          if (lT.kind === "TypeNullable" && isFullyConcrete(s, lT.inner)) {
            applyCompat(s, lT.inner, c.right, c.rightExpr, "?? 右侧");
            unifyJoin(s, inferVar(c.res), lT.inner, { span: c.span, where: "??" });
            s.done[i] = true;
            progressed = true;
          }
        }
      } else if (c.kind === "Shift") {
        // 设计卡 §3.1.4：数值期望（含整型与浮点标量）下推至 lhs；若为浮点标量，使 lhs 定型为 f64/f32 由 check.ts 按规范 03 §1.2 第三类报 E0339
        if (c.optWant !== null) {
          const w = expandIfConcrete(s.dc, resolveTy(s, c.optWant));
          if (!isInferWrapper(w)) {
            const sn = scalarOf(w);
            if (sn !== null && (sn in INT_RANGES || FLOATS.has(sn))) {
              applyCompat(s, w, c.lhs, { kind: "IdentExpr", name: "lhs", span: c.span } as Expr, "移位运算");
            }
          }
        }
        const lT = expandIfConcrete(s.dc, resolveTy(s, c.lhs));
        if (!isInferWrapper(lT)) {
          const sn = scalarOf(lT);
          if (sn !== null && sn in INT_RANGES) {
            applyCompat(s, lT, c.rhs, { kind: "IdentExpr", name: "rhs", span: c.span } as Expr, "移位量");
            unifyJoin(s, inferVar(c.res), lT, { span: c.span, where: "移位运算" });
            // 静态检查常量移位量 0 <= b < bitwidth(T)
            const rVar = c.rhs.kind === "InferVar" ? c.rhs.id : null;
            if (rVar !== null) {
              const ik = s.vars[rVar]!.initialKind;
              if (ik.tag === "int") {
                const raw = ik.negLit !== undefined ? ik.negLit.digits : ik.litExpr.kind === "LiteralExpr" ? ik.litExpr.value : null;
                const v0 = raw !== null ? intLitValue(raw) : null;
                if (v0 !== null) {
                  const v = ik.negLit !== undefined ? -v0 : v0;
                  const bits = BigInt((intBytesOf(sn, s.dc.in.idx.typeQueryContext.targetPtrBytes ?? 8) ?? 8) * 8);
                  if (v < 0n || v >= bits) {
                    diag(s.dc, E0313, `移位量 \`${v}\` 超出 \`${sn}\` 位宽范围 [0, ${bits - 1n}]`, spanOfVar(s, rVar, c.span));
                  }
                }
              }
            }
            s.done[i] = true;
            progressed = true;
          } else if (sn !== null && FLOATS.has(sn)) {
            unifyJoin(s, inferVar(c.res), lT, { span: c.span, where: "移位运算" });
            s.done[i] = true;
            progressed = true;
          }
        }
      } else if (c.kind === "TypeSetLit") {
        checkTypeSetLit(s, c.tpName, c.candSet, c.litVar, c.span);
        s.done[i] = true;
        progressed = true;
      } else if (c.kind === "InstCall") {
        if (stepInstCall(s, c, false)) {
          s.done[i] = true;
          progressed = true;
        }
      } else if (c.kind === "InstCtor") {
        if (stepInstCtor(s, c, false)) {
          s.done[i] = true;
          progressed = true;
        }
      } else if (c.kind === "LiteralCheck") {
        const r = resolveTy(s, inferVar(c.varId));
        if (!isInferWrapper(r)) {
          runLiteralCheck(s, c.varId);
          s.done[i] = true;
          progressed = true;
        }
      }
    }

    if (!progressed && countSolvedVars(s) === beforeSolved) break;
  }
}

function runPhase2a(s: SolveSession): void {
  runPhase2aRange(s, 0);
}

function countSolvedVars(s: SolveSession): number {
  let n = 0;
  for (const v of s.vars) if (v.state.tag === "solved") n += 1;
  return n;
}

/** 完整两阶段求解：Phase 2a 定点 → Phase 2b 整侧 hasNaturalType 门控兜底 → Phase 2c 失败关闭与校验 */
export function solveSession(s: SolveSession): void {
  if (s.summaryUsed && !probing()) {
    throw new Error("内部错误（FC-R4A-1）：使用 BinInferSummary 压缩摘要的 SolveSession 严禁逃逸出 withProbe 进入 solveSession");
  }
  // Phase 2a：硬类型与结构约束定点求解
  runPhase2a(s);

  // Phase 2b-1：整侧 hasNaturalType 门控自然型默认化（优先处理未决 PeerEq，绝不对 hasNaturalType === false 的侧默认化）
  let defaulted = false;
  for (let i = 0; i < s.constraints.length; i++) {
    if (s.done[i]) continue;
    const c = s.constraints[i]!;
    if (c.kind === "PeerEq") {
      if (hasNaturalType(s, c.lhs) && !isFullyConcrete(s, c.lhs)) {
        if (defaultNaturalVarsIn(s, c.lhs)) defaulted = true;
      }
      if (hasNaturalType(s, c.rhs) && !isFullyConcrete(s, c.rhs)) {
        if (defaultNaturalVarsIn(s, c.rhs)) defaulted = true;
      }
    }
  }
  if (defaulted) runPhase2a(s);

  // Phase 2b-2：对剩余独立且有自然型的自由 ?int / ?float 根默认化
  // （合入 ?opt_int / ?opt_float 的源数值叶子均已处于 link 态，首行 state.tag !== "free" 自然跳过）
  let defaultedRest = false;
  for (const v of s.vars) {
    if (v.state.tag !== "free" || v.errored) continue;
    if (v.state.kind.tag === "int" || v.state.kind.tag === "float") {
      if (defaultNaturalVarsIn(s, inferVar(v.id))) defaultedRest = true;
    }
  }
  if (defaultedRest) runPhase2a(s);

  // Phase 2c：未解约束与残余变量失败关闭
  // 1) 先结算未完成的 InstCall / InstCtor（触发 FC-5 / E0345 / FC-10 E0518，置涉事 null errored 防叠报 E0312）
  for (let i = 0; i < s.constraints.length; i++) {
    if (s.done[i]) continue;
    const c = s.constraints[i]!;
    if (c.kind === "InstCall") {
      stepInstCall(s, c, true);
      s.done[i] = true;
    } else if (c.kind === "InstCtor") {
      stepInstCtor(s, c, true);
      s.done[i] = true;
    }
  }
  // 结算后再跑一轮 2a（若 InstCall/InstCtor 刚解出实参期望）
  runPhase2a(s);

  // 2) 结算剩余 LiteralCheck 与所有已定型源字面量的范围校验
  for (const v of s.vars) {
    if ((v.initialKind.tag === "int" || v.initialKind.tag === "float") && !v.litChecked && !v.errored) {
      const r = resolveTy(s, inferVar(v.id));
      if (!isInferWrapper(r)) runLiteralCheck(s, v.id);
    }
  }

  // 3) 设计卡 FC-4：残余未置 errored 的无自然型变量报 E0312（且绝不与 E0345 叠报）
  for (const v of s.vars) {
    if (v.state.tag !== "free") continue;
    const k = v.state.kind;
    if (k.tag === "null" || k.tag === "opt_int" || k.tag === "opt_float") {
      const nVars = nullVarsOf(s, v.id, k);
      for (const nv of nVars) {
        if (!s.vars[nv]!.errored) {
          diag(s.dc, E0312, "null 字面量没有任何类型约束，无法确定类型", spanOfVar(s, nv, k.firstNullLeaf.span));
          s.vars[nv]!.errored = true;
        }
      }
      v.errored = true;
    } else if (k.tag === "general" && k.origin === "empty_array_elem" && !v.errored) {
      diag(s.dc, E0312, "空数组字面量没有任何类型约束，无法确定元素类型", k.expr.span);
      v.errored = true;
    } else if (k.tag === "general" && k.origin === "generic_param" && !v.errored) {
      const meta = k.paramMeta;
      const msg = meta !== undefined
        ? `\`${meta.label}\` 的泛型形参 \`${meta.tp.name}\` 无法推断`
        : "泛型类型实参无法推断";
      diag(s.dc, E0345, msg, meta?.span ?? k.expr.span);
      v.errored = true;
    }
  }
}

// ---------------------------------------------------------------------------
// Phase 2d：zonk 消解、FC-1 零泄露断言与 FC-2 / FC-12 一次性回写
// ---------------------------------------------------------------------------

const INFER_INTERNAL_KINDS: ReadonlySet<string> = new Set([
  "InferVar",
  "InferTuple",
  "InferArray",
  "InferNullable",
  "InferResult",
  "InferNominal",
]);

/** 设计卡 FC-1：深度断言绝无任何 InferVar / 内部推断构造器泄露到 Core AST */
export function assertNoInferVar(ty: unknown): void {
  if (ty === null || ty === undefined || typeof ty !== "object") return;
  if (Array.isArray(ty)) {
    for (const x of ty) assertNoInferVar(x);
    return;
  }
  const rec = ty as Record<string, unknown>;
  if (typeof rec.kind === "string" && INFER_INTERNAL_KINDS.has(rec.kind)) {
    throw new Error(`内部错误：未消解的 InferVar 泄露到 Core AST（kind=${rec.kind}）`);
  }
  for (const [k, v] of Object.entries(rec)) {
    if (k === "span") continue;
    assertNoInferVar(v);
  }
}

function zonkInternal(s: SolveSession, t: InferTy, strict: boolean): TypeExpr | null {
  const r = resolveTy(s, t);
  if (r.kind === "InferVar") {
    const root = findRoot(s, r.id);
    if (s.vars[root]!.errored && !strict) return OPAQUE;
    if (strict) {
      throw new Error(`内部错误：未消解的 InferVar 泄露到 Core AST（var#${root}）`);
    }
    return null;
  }
  if (r.kind === "InferTuple") {
    const items: TypeExpr[] = [];
    for (const x of r.items) {
      const z = zonkInternal(s, x, strict);
      if (z === null) return null;
      items.push(z);
    }
    return { kind: "TypeTuple", items, span: r.span } as TypeExpr;
  }
  if (r.kind === "InferArray") {
    const elem = zonkInternal(s, r.elem, strict);
    if (elem === null) return null;
    return { kind: "TypeArray", len: r.len, elem, span: r.span } as TypeExpr;
  }
  if (r.kind === "InferNullable") {
    const inner = zonkInternal(s, r.inner, strict);
    if (inner === null) return null;
    return { kind: "TypeNullable", inner, span: r.span } as TypeExpr;
  }
  if (r.kind === "InferResult") {
    const ok = zonkInternal(s, r.ok, strict);
    if (ok === null) return null;
    return { kind: "TypeResult", ok, error: r.error, span: r.span } as TypeExpr;
  }
  if (r.kind === "InferNominal") {
    const args: TypeExpr[] = [];
    for (const a of r.args) {
      const z = zonkInternal(s, a, strict);
      if (z === null) return null;
      args.push(z);
    }
    return { ...r.base, segArgs: [...r.base.segArgs.slice(0, -1), args] } as TypeName;
  }
  return r;
}

/** 严格消解 InferTy → 规范化 TypeExpr；若含任何未解 InferVar 立即抛 FC-1 内部错误 */
export function zonk(s: SolveSession, t: InferTy): TypeExpr {
  const res = zonkInternal(s, t, true)!;
  assertNoInferVar(res);
  return normalizeTy(s.dc, res) ?? res;
}

/** 合并同一叶子上的转换链（保持内→外顺序，去重重复尾随 NullLift） */
function combineCoerces(
  base: readonly Coercion[] | undefined,
  extra: readonly Coercion[] | undefined,
): readonly Coercion[] | undefined {
  if (base === undefined || base.length === 0) return extra !== undefined && extra.length > 0 ? extra : undefined;
  if (extra === undefined || extra.length === 0) return base;
  const out: Coercion[] = [...base];
  for (const c of extra) {
    if (c.kind === "NullLift" && out.some((x) => x.kind === "NullLift")) continue;
    out.push(c);
  }
  return out;
}

/**
 * 一次性提交本语句全部注解到 Core AST（经唯一效应出口 effect()，满足 FC-1 / FC-2 / FC-12）：
 * - 对每个 slot 解析最终 TypeExpr（若节点源变量带 leafTy 如数值进可空位，优先取其精确叶子类型）；
 * - 写入前执行 assertNoInferVar（FC-1）与同节点非空类型冲突检查（FC-2）；
 * - 合并 slot.coerce / extraCoerce 与 pendingCoerces 为每节点单次写入，杜绝二次覆写（C-2 确认项 3）；
 * - 所有写入受 effect() 包装，探阶段 probeBegin() 期间零副作用（FC-12）。
 */
export function commitSession(s: SolveSession): void {
  if (s.summaryUsed && !probing()) {
    throw new Error("内部错误（FC-R4A-1）：使用 BinInferSummary 压缩摘要的 SolveSession 严禁逃逸出 withProbe 或执行提交");
  }
  const resolvedSlots: { readonly expr: Expr; readonly ty: TypeExpr; coerce?: readonly Coercion[]; inst?: Inst }[] = [];

  for (const slot of s.slots) {
    let rawTy: TypeExpr | null = null;
    let extraCoerce: readonly Coercion[] | undefined;
    if (slot.ty.kind === "InferVar") {
      const orig = s.vars[slot.ty.id]!;
      if (orig.leafTy !== undefined) {
        rawTy = orig.leafTy;
      }
      if (orig.pendingNullLiftTo !== undefined && !(orig.leafCoerce?.some((c) => c.kind === "NullLift") ?? false)) {
        const optRaw = zonkInternal(s, orig.pendingNullLiftTo, false);
        if (optRaw !== null) {
          const optNorm = normalizeTy(s.dc, optRaw) ?? optRaw;
          assertNoInferVar(optNorm);
          extraCoerce = [...(orig.leafCoerce ?? []), { kind: "NullLift", to: optNorm }];
        }
      }
    }
    if (rawTy === null) {
      const strict = !isSlotErrored(s, slot.ty);
      rawTy = zonkInternal(s, slot.ty, strict);
    }
    if (rawTy === null) continue;
    const norm = normalizeTy(s.dc, rawTy) ?? rawTy;
    assertNoInferVar(norm);
    const mergedCoerce = combineCoerces(slot.coerce, extraCoerce);
    if (mergedCoerce !== undefined) assertNoInferVar(mergedCoerce);
    if (slot.inst !== undefined) assertNoInferVar(slot.inst);
    const existing = resolvedSlots.find((r) => r.expr === slot.expr);
    if (existing !== undefined) {
      if (!tyEquals(existing.ty, norm)) {
        throw new Error(
          `内部错误（FC-2）：节点 ${slot.expr.kind} 在 ${slot.expr.span.file}:${slot.expr.span.startLine}:${slot.expr.span.startCol} 发生重复提交冲突（${showType(s.dc, existing.ty)} vs ${showType(s.dc, norm)}）`,
        );
      }
      existing.coerce = combineCoerces(existing.coerce, mergedCoerce);
      if (slot.inst !== undefined) existing.inst = { ...(existing.inst ?? {}), ...slot.inst };
    } else {
      resolvedSlots.push({
        expr: slot.expr,
        ty: norm,
        ...(mergedCoerce !== undefined ? { coerce: mergedCoerce } : {}),
        ...(slot.inst !== undefined ? { inst: slot.inst } : {}),
      });
    }
  }

  // 合并 pendingCoerces 到对应节点（若节点在 resolvedSlots 中则并入单次写入；否则合并到 standaloneCoerces 单次写入）
  const standaloneCoerces: { readonly expr: Expr; coerce: readonly Coercion[] }[] = [];
  for (const c of s.pendingCoerces) {
    assertNoInferVar(c.coerce);
    if (c.coerce.length === 0) continue;
    const slotItem = resolvedSlots.find((r) => r.expr === c.expr);
    if (slotItem !== undefined) {
      // 内层叶子级转换（如 ToDyn）在前，外层可空提升（如 InferNullable 补挂的 NullLift）在后
      slotItem.coerce = combineCoerces(c.coerce, slotItem.coerce);
      continue;
    }
    const prev = standaloneCoerces.find((x) => x.expr === c.expr);
    if (prev !== undefined) {
      prev.coerce = combineCoerces(prev.coerce, c.coerce) ?? prev.coerce;
    } else {
      standaloneCoerces.push({ expr: c.expr, coerce: c.coerce });
    }
  }
  for (const p of s.pendingInsts) assertNoInferVar(p.inst);

  effect(() => {
    for (const item of resolvedSlots) {
      const prev = item.expr.ty;
      if (prev !== undefined && !tyEquals(prev, item.ty)) {
        throw new Error(
          `内部错误（FC-2）：节点 ${item.expr.kind} 在 ${item.expr.span.file}:${item.expr.span.startLine}:${item.expr.span.startCol} 发生重复提交冲突（${showType(s.dc, prev)} vs ${showType(s.dc, item.ty)}）`,
        );
      }
      (item.expr as { ty?: TypeExpr }).ty = item.ty;
      if (item.coerce !== undefined && item.coerce.length > 0) {
        (item.expr as { coerce?: readonly Coercion[] }).coerce = item.coerce;
      }
      if (item.inst !== undefined) {
        (item.expr as { inst?: Inst }).inst = { ...(item.expr.inst ?? {}), ...item.inst };
      }
    }
    for (const c of standaloneCoerces) {
      if (c.coerce.length > 0) {
        (c.expr as { coerce?: readonly Coercion[] }).coerce = c.coerce;
      }
    }
    for (const p of s.pendingInsts) {
      (p.expr as { inst?: Inst }).inst = { ...(p.expr.inst ?? {}), ...p.inst };
    }
  });
}

// ---------------------------------------------------------------------------
// 切片 C-2：统一 ShellContext、表达式收集与只读/生产求解入口
// ---------------------------------------------------------------------------

function isSlotErrored(s: SolveSession, t: InferTy): boolean {
  const r = resolveTy(s, t);
  if (r.kind === "InferVar") {
    const root = findRoot(s, r.id);
    return s.vars[r.id]!.errored || s.vars[root]!.errored;
  }
  if (r.kind === "InferTuple") return r.items.some((x) => isSlotErrored(s, x));
  if (r.kind === "InferArray") return isSlotErrored(s, r.elem);
  if (r.kind === "InferNullable") return isSlotErrored(s, r.inner);
  if (r.kind === "InferResult") return isSlotErrored(s, r.ok);
  if (r.kind === "InferNominal") return r.args.some((x) => isSlotErrored(s, x));
  return false;
}

/** 设计卡 §3.3：控制流四壳统一三态上下文（取代分散的 where/discarded/unified 标志） */
export type ShellContext =
  | { readonly kind: "expected"; readonly want: TypeExpr; readonly where?: string }
  | { readonly kind: "value"; readonly where?: string }
  | { readonly kind: "discard" };

/** 供 solver.ts 在保持 decl_check 无环分层的前提下委托非 C-2 叶子与壳臂作用域查询 */
export interface SolverExprHooks {
  readonly synthLeaf: (dc: DeclCheckCtx, e: Expr, env: ReadonlyMap<string, TypeExpr>) => TypeExpr | null;
  readonly shellArmEnv: (dc: DeclCheckCtx, arm: ShellArm, env: ReadonlyMap<string, TypeExpr>, span: SourceSpan) => ReadonlyMap<string, TypeExpr>;
  readonly blockDiverges: (dc: DeclCheckCtx, block: Block, env: ReadonlyMap<string, TypeExpr>) => boolean;
  readonly isNeverTy: (t: TypeExpr | null | undefined) => boolean;
  readonly builtinLacksOp: (t: TypeExpr, op: string) => boolean;
  readonly wrapCastChecked: (toType: TypeExpr, span: SourceSpan) => TypeExpr | null;
}

export interface SolveExprOpts {
  readonly hint?: TypeExpr | null;
  readonly peer?: Expr | null;
  readonly allowFallback: boolean;
  readonly depth?: number;
}

/** 探阶段批量实参/字段 InferTy 收集包（C-2 确认项 2：过渡至 C-3 单趟实例化） */
export interface ProbeInferPack {
  readonly session: SolveSession;
  readonly tys: readonly (InferTy | null)[];
}

function withProbe<T>(dc: DeclCheckCtx, fn: () => T): T {
  const wasProbing = probing();
  const ownSpineMemo = dc.state.probeSpineMemo === null;
  if (ownSpineMemo) dc.state.probeSpineMemo = new Map();
  if (!wasProbing) probeBegin();
  try {
    return fn();
  } finally {
    if (!wasProbing) probeEnd();
    if (ownSpineMemo) dc.state.probeSpineMemo = null;
  }
}

function summarizeIntVarIds(s: SolveSession, ids: readonly VarId[]): IntClassSummary | null {
  let hasAny = false;
  let minVal = 0n;
  let minSpec: IntLitSpec | null = null;
  let maxVal = 0n;
  let maxSpec: IntLitSpec | null = null;
  let inexactF32Spec: IntLitSpec | null = null;
  let inexactF64Spec: IntLitSpec | null = null;
  for (let i = 0; i < ids.length; i++) {
    const ik = s.vars[ids[i]!]!.initialKind;
    if (ik.tag !== "int") continue;
    const raw = ik.negLit !== undefined ? ik.negLit.digits : ik.litExpr.kind === "LiteralExpr" ? ik.litExpr.value : null;
    const v0 = raw !== null ? intLitValue(raw) : null;
    if (v0 === null) return null;
    const v = ik.negLit !== undefined ? -v0 : v0;
    const spec: IntLitSpec = ik.negLit !== undefined ? { litExpr: ik.litExpr, negLit: ik.negLit } : { litExpr: ik.litExpr };
    if (!hasAny) {
      hasAny = true;
      minVal = v;
      minSpec = spec;
      maxVal = v;
      maxSpec = spec;
    } else {
      if (v < minVal) { minVal = v; minSpec = spec; }
      if (v > maxVal) { maxVal = v; maxSpec = spec; }
    }
    if (inexactF32Spec === null && !exactInFloat(v, "f32")) inexactF32Spec = spec;
    if (inexactF64Spec === null && !exactInFloat(v, "f64")) inexactF64Spec = spec;
  }
  if (!hasAny || minSpec === null || maxSpec === null) return null;
  return { minVal, minSpec, maxVal, maxSpec, inexactF32Spec, inexactF64Spec };
}

function summarizeFloatInexactInts(
  s: SolveSession,
  ids: readonly VarId[],
): { readonly inexactF32Spec: IntLitSpec | null; readonly inexactF64Spec: IntLitSpec | null } | null {
  let inexactF32Spec: IntLitSpec | null = null;
  let inexactF64Spec: IntLitSpec | null = null;
  for (let i = 0; i < ids.length; i++) {
    const ik = s.vars[ids[i]!]!.initialKind;
    if (ik.tag !== "int") continue;
    const raw = ik.negLit !== undefined ? ik.negLit.digits : ik.litExpr.kind === "LiteralExpr" ? ik.litExpr.value : null;
    const v0 = raw !== null ? intLitValue(raw) : null;
    if (v0 === null) return null;
    const v = ik.negLit !== undefined ? -v0 : v0;
    const spec: IntLitSpec = ik.negLit !== undefined ? { litExpr: ik.litExpr, negLit: ik.negLit } : { litExpr: ik.litExpr };
    if (inexactF32Spec === null && !exactInFloat(v, "f32")) inexactF32Spec = spec;
    if (inexactF64Spec === null && !exactInFloat(v, "f64")) inexactF64Spec = spec;
  }
  return { inexactF32Spec, inexactF64Spec };
}

/** 从探阶段单子树的最终 InferTy 提取封闭 8 态压缩摘要（任一未识别或复合结构失败关闭返回 uncacheable） */
function summarizeInferTy(s: SolveSession, t: InferTy | null): BinInferSummary {
  if (t === null) return { tag: "null_res" };
  if (isSlotErrored(s, t)) return { tag: "errored" };
  const r = resolveTy(s, t);
  if (!isInferWrapper(r)) return { tag: "concrete", ty: r };
  if (r.kind !== "InferVar") return { tag: "uncacheable" };
  const root = findRoot(s, r.id);
  const st = s.vars[root]!.state;
  if (st.tag !== "free") return { tag: "uncacheable" };
  const k = st.kind;
  if (k.tag === "int") {
    const cls = summarizeIntVarIds(s, numVarsOf(root, k));
    return cls !== null ? { tag: "free_int", cls } : { tag: "uncacheable" };
  }
  if (k.tag === "float") {
    const inx = summarizeFloatInexactInts(s, numVarsOf(root, k));
    return inx !== null
      ? { tag: "free_float", repFloatExpr: k.litExpr, inexactF32Spec: inx.inexactF32Spec, inexactF64Spec: inx.inexactF64Spec }
      : { tag: "uncacheable" };
  }
  if (k.tag === "null") {
    return { tag: "free_null", firstNullLeaf: k.firstNullLeaf };
  }
  if (k.tag === "opt_int") {
    const cls = summarizeIntVarIds(s, numVarsOf(root, k));
    return cls !== null ? { tag: "free_opt_int", firstNullLeaf: k.firstNullLeaf, cls } : { tag: "uncacheable" };
  }
  if (k.tag === "opt_float") {
    const ids = numVarsOf(root, k);
    let repFloatExpr: Expr | null = null;
    for (let i = 0; i < ids.length; i++) {
      const ik = s.vars[ids[i]!]!.initialKind;
      if (ik.tag === "float") { repFloatExpr = ik.litExpr; break; }
    }
    if (repFloatExpr === null) return { tag: "uncacheable" };
    const inx = summarizeFloatInexactInts(s, ids);
    return inx !== null
      ? { tag: "free_opt_float", firstNullLeaf: k.firstNullLeaf, repFloatExpr, inexactF32Spec: inx.inexactF32Spec, inexactF64Spec: inx.inexactF64Spec }
      : { tag: "uncacheable" };
  }
  return { tag: "uncacheable" };
}

function materializeIntClass(s: SolveSession, cls: IntClassSummary, span: SourceSpan): InferTy {
  const specs: IntLitSpec[] = [cls.minSpec];
  const addUnique = (sp: IntLitSpec | null): void => {
    if (sp === null) return;
    if (specs.some((x) => x.litExpr === sp.litExpr && x.negLit?.negExpr === sp.negLit?.negExpr)) return;
    specs.push(sp);
  };
  addUnique(cls.maxSpec);
  addUnique(cls.inexactF32Spec);
  addUnique(cls.inexactF64Spec);
  let acc: InferTy = inferVar(freshIntVar(s, specs[0]!.litExpr, specs[0]!.negLit));
  for (let i = 1; i < specs.length; i++) {
    const nxt = inferVar(freshIntVar(s, specs[i]!.litExpr, specs[i]!.negLit));
    acc = unifyJoin(s, acc, nxt, { span, where: "合流" }) ?? acc;
  }
  return acc;
}

function materializeFloatClass(
  s: SolveSession,
  repFloatExpr: Expr,
  inexactF32Spec: IntLitSpec | null,
  inexactF64Spec: IntLitSpec | null,
  span: SourceSpan,
): InferTy {
  let acc: InferTy = inferVar(freshFloatVar(s, repFloatExpr));
  if (inexactF32Spec !== null) {
    const v = inferVar(freshIntVar(s, inexactF32Spec.litExpr, inexactF32Spec.negLit));
    acc = unifyJoin(s, acc, v, { span, where: "合流" }) ?? acc;
  }
  if (
    inexactF64Spec !== null &&
    (inexactF32Spec === null ||
      inexactF64Spec.litExpr !== inexactF32Spec.litExpr ||
      inexactF64Spec.negLit?.negExpr !== inexactF32Spec.negLit?.negExpr)
  ) {
    const v = inferVar(freshIntVar(s, inexactF64Spec.litExpr, inexactF64Spec.negLit));
    acc = unifyJoin(s, acc, v, { span, where: "合流" }) ?? acc;
  }
  return acc;
}

/** 将压缩摘要在目标探阶段会话 s 内以 O(1) 物化为等价 InferTy（至多 1–5 个 VarId） */
function materializeBinSummary(s: SolveSession, summary: BinInferSummary, spanExpr: Expr): InferTy | null {
  switch (summary.tag) {
    case "null_res":
      return null;
    case "errored": {
      const v = freshGeneralVar(s, spanExpr, "container_elem");
      markErrored(s, [v]);
      return inferVar(v);
    }
    case "concrete":
      return summary.ty;
    case "free_int":
      return materializeIntClass(s, summary.cls, spanExpr.span);
    case "free_float":
      return materializeFloatClass(s, summary.repFloatExpr, summary.inexactF32Spec, summary.inexactF64Spec, spanExpr.span);
    case "free_null":
      return inferVar(freshNullVar(s, summary.firstNullLeaf));
    case "free_opt_int": {
      const nv = inferVar(freshNullVar(s, summary.firstNullLeaf));
      const iv = materializeIntClass(s, summary.cls, spanExpr.span);
      return unifyJoin(s, nv, iv, { span: spanExpr.span, where: "合流" }) ?? nv;
    }
    case "free_opt_float": {
      const nv = inferVar(freshNullVar(s, summary.firstNullLeaf));
      const fv = materializeFloatClass(s, summary.repFloatExpr, summary.inexactF32Spec, summary.inexactF64Spec, spanExpr.span);
      return unifyJoin(s, nv, fv, { span: spanExpr.span, where: "合流" }) ?? nv;
    }
    case "uncacheable":
      return null;
  }
}

function lookupBinInfer(
  binMap: Map<object, BinInferCacheEntry[]>,
  e: Expr,
  env: ReadonlyMap<string, TypeExpr>,
  hasOuterWant: boolean,
  constrainedOnly: boolean,
  hint: TypeExpr | null,
): BinInferCacheEntry | null {
  const entries = binMap.get(e);
  if (entries === undefined) return null;
  let computedHintKey: string | null = null;
  for (let i = 0; i < entries.length; i++) {
    const ent = entries[i]!;
    if (ent.env !== env || ent.envSize !== env.size) continue;
    if (!ent.hintDep) return ent;
    if (ent.hasOuterWant !== hasOuterWant || ent.constrainedOnly !== constrainedOnly) continue;
    if (ent.hint === hint) return ent;
    if (ent.hint === null || hint === null) continue;
    if (computedHintKey === null) computedHintKey = tyNoteKey(hint);
    if (ent.hintKey === computedHintKey) return ent;
  }
  return null;
}

function storeBinInfer(
  binMap: Map<object, BinInferCacheEntry[]>,
  e: Expr,
  env: ReadonlyMap<string, TypeExpr>,
  hintDep: boolean,
  hasOuterWant: boolean,
  constrainedOnly: boolean,
  hint: TypeExpr | null,
  summary: BinInferSummary,
): void {
  const hintKey = hintDep && hint !== null ? tyNoteKey(hint) : "";
  const entry: BinInferCacheEntry = { env, envSize: env.size, hintDep, hasOuterWant, constrainedOnly, hint, hintKey, summary };
  const entries = binMap.get(e);
  if (entries === undefined) {
    binMap.set(e, [entry]);
    return;
  }
  for (let i = 0; i < entries.length; i++) {
    const old = entries[i]!;
    if (
      old.env === env &&
      old.envSize === env.size &&
      (!old.hintDep && !hintDep ||
        (old.hintDep === hintDep &&
          old.hasOuterWant === hasOuterWant &&
          old.constrainedOnly === constrainedOnly &&
          (old.hint === hint || (old.hint !== null && hint !== null && old.hintKey === hintKey))))
    ) {
      entries[i] = entry;
      return;
    }
  }
  if (entries.length < 4) entries.push(entry);
}

interface CollectOpts {
  readonly hint?: TypeExpr | null;
  readonly hasOuterWant?: boolean;
  readonly depth?: number;
  readonly constrainedOnly?: boolean;
  /** 仅限 withProbe 只读会话（solveInferExpr / solveBinaryOperandsInfer / solveRangeEndpointsInfer）开启 */
  readonly allowSummary?: boolean;
}

type CollectFrame =
  | { readonly tag: "catch"; readonly span: SourceSpan }
  | { readonly tag: "coalesce_left"; readonly e: Expr; readonly rightExpr: Expr; readonly env: ReadonlyMap<string, TypeExpr>; readonly hint: TypeExpr | null; readonly hasOuterWant: boolean }
  | { readonly tag: "coalesce_right"; readonly e: Expr; readonly leftExpr: Expr; readonly rightExpr: Expr; readonly lInf: InferTy }
  | {
      readonly tag: "shell_arm";
      readonly e: Expr;
      readonly sh: ReturnType<typeof exprShellOf> & object;
      readonly shellForm: "if" | "match";
      readonly env: ReadonlyMap<string, TypeExpr>;
      readonly hint: TypeExpr | null;
      readonly hasOuterWant: boolean;
      readonly members: InferTy[];
      armIdx: number;
    }
  | { readonly tag: "unary_bang"; readonly e: Extract<Expr, { kind: "UnaryExpr" }> }
  | { readonly tag: "unary_arith"; readonly e: Extract<Expr, { kind: "UnaryExpr" }>; readonly env: ReadonlyMap<string, TypeExpr> }
  | { readonly tag: "cast"; readonly e: Extract<Expr, { kind: "CastExpr" }> }
  | {
      readonly tag: "tuple_item";
      readonly e: Extract<Expr, { kind: "TupleExpr" }>;
      readonly env: ReadonlyMap<string, TypeExpr>;
      readonly hTup: Extract<TypeExpr, { kind: "TypeTuple" }> | null;
      readonly items: InferTy[];
      itemIdx: number;
    }
  | {
      readonly tag: "array_item";
      readonly e: Extract<Expr, { kind: "ArrayLitExpr" }>;
      readonly env: ReadonlyMap<string, TypeExpr>;
      readonly hElem: TypeExpr | null;
      readonly hasOuterWant: boolean;
      readonly itemTys: InferTy[];
      itemIdx: number;
    }
  | { readonly tag: "range_left"; readonly e: Extract<Expr, { kind: "BinaryExpr" }>; readonly env: ReadonlyMap<string, TypeExpr>; readonly hEp: TypeExpr | null }
  | { readonly tag: "range_right"; readonly e: Extract<Expr, { kind: "BinaryExpr" }>; readonly hEp: TypeExpr | null; readonly l: InferTy | null }
  | {
      readonly tag: "binary_shift";
      readonly e: Extract<Expr, { kind: "BinaryExpr" }>;
      readonly env: ReadonlyMap<string, TypeExpr>;
      readonly hint: TypeExpr | null;
      readonly hasOuterWant: boolean;
      readonly constrainedOnly: boolean;
      readonly constraintStart: number;
    }
  | {
      readonly tag: "binary_left";
      readonly e: Extract<Expr, { kind: "BinaryExpr" }>;
      readonly env: ReadonlyMap<string, TypeExpr>;
      readonly hint: TypeExpr | null;
      readonly hasOuterWant: boolean;
      readonly constrainedOnly: boolean;
      readonly constraintStart: number;
    }
  | {
      readonly tag: "binary_right";
      readonly e: Extract<Expr, { kind: "BinaryExpr" }>;
      readonly env: ReadonlyMap<string, TypeExpr>;
      readonly hint: TypeExpr | null;
      readonly hasOuterWant: boolean;
      readonly constrainedOnly: boolean;
      readonly constraintStart: number;
      readonly leftHintDep: boolean;
      readonly l: InferTy | null;
    };

/**
 * 设计卡 §3.6（D139）+ Ref-4a（D393）：显式堆工作栈迭代版表达式收集器，JS 调用栈深度恒为 O(1)。
 * 在探阶段 allowSummary=true 时对二元链做自底向上 O(1) 摘要压缩与缓存，消除左深链 O(N^3) 重复收集。
 * 严禁提前对未约束数值字面量自然型兜底；固定部分（如 `(x: i64, 1)` 的 `x`）保持具体 TypeExpr。
 */
export function collectIter(
  s: SolveSession,
  rootExpr: Expr,
  rootEnv: ReadonlyMap<string, TypeExpr>,
  hooks: SolverExprHooks,
  rootOpts?: CollectOpts,
): InferTy | null {
  const dc = s.dc;
  const allowSummary = rootOpts?.allowSummary === true;
  if (allowSummary && !probing()) {
    throw new Error("内部错误（FC-R4A-1）：allowSummary 仅允许在 withProbe 探阶段会话内启用");
  }
  const binMap = allowSummary ? (dc.state.extentMemo?.binInfer ?? null) : null;
  const work: CollectFrame[] = [];
  let curExpr: Expr = rootExpr;
  let curEnv: ReadonlyMap<string, TypeExpr> = rootEnv;
  let curHint: TypeExpr | null = rootOpts?.hint ?? null;
  let curHasOuterWant = rootOpts?.hasOuterWant ?? false;
  let curConstrainedOnly = rootOpts?.constrainedOnly ?? false;
  let mode: "enter" | "return" = "enter";
  let retVal: InferTy | null = null;
  let retHintDep = false;

  const unwrapOk = (t: InferTy | null): InferTy | null => {
    if (t === null) return null;
    const r = expandIfConcrete(dc, resolveTy(s, t));
    if (r.kind === "TypeResult") return r.ok;
    if (r.kind === "InferResult") return r.ok;
    if (r.kind === "TypeNullable") return r.inner;
    if (r.kind === "InferNullable") return r.inner;
    return r;
  };

  const allConstraintsDoneFrom = (start: number): boolean => {
    for (let i = start; i < s.constraints.length; i++) {
      if (!s.done[i]) return false;
    }
    return true;
  };

  const finishBinaryNode = (
    e: Extract<Expr, { kind: "BinaryExpr" }>,
    env: ReadonlyMap<string, TypeExpr>,
    hint: TypeExpr | null,
    hasOuterWant: boolean,
    constrainedOnly: boolean,
    constraintStart: number,
    hintDep: boolean,
    val: InferTy | null,
  ): InferTy | null => {
    if (binMap === null) return val;
    if (s.constraints.length > constraintStart) runPhase2aRange(s, constraintStart);
    if (!allConstraintsDoneFrom(constraintStart)) {
      storeBinInfer(binMap, e, env, hintDep, hasOuterWant, constrainedOnly, hint, { tag: "uncacheable" });
      return val;
    }
    const summary = summarizeInferTy(s, val);
    storeBinInfer(binMap, e, env, hintDep, hasOuterWant, constrainedOnly, hint, summary);
    if (summary.tag === "uncacheable") return val;
    s.summaryUsed = true;
    return materializeBinSummary(s, summary, e);
  };

  for (;;) {
    if (mode === "enter") {
      // 剥离透明包装（尾迭代，不增帧）
      while (curExpr.kind === "OwnExpr") curExpr = curExpr.inner;
      const e = curExpr;
      const env = curEnv;

      const sh = exprShellOf(e);
      if (sh !== null) {
        const NEVERTY: TypeExpr = nameTy("never", e.span);
        const VOIDTY: TypeExpr = nameTy("void", e.span);
        if (sh.form === "catch") {
          const inner = sh.arms[0];
          if (inner === undefined || inner.kind !== "unwrap") {
            retVal = null;
            retHintDep = true;
            mode = "return";
            continue;
          }
          work.push({ tag: "catch", span: e.span });
          curExpr = inner.expr;
          curConstrainedOnly = false;
          continue;
        }
        if (sh.form === "coalesce") {
          const leftExpr = (sh.arms[0] as Extract<ShellArm, { kind: "unwrap" }>).expr;
          const rightExpr = (sh.arms[1] as Extract<ShellArm, { kind: "expr" }>).expr;
          const lSyn = hooks.synthLeaf(dc, leftExpr, env);
          if (lSyn !== null) {
            const lExp = expandTypeAlias(dc, lSyn) ?? lSyn;
            retVal = lExp.kind === "TypeNullable" ? lExp.inner : lExp;
            retHintDep = true;
            mode = "return";
            continue;
          }
          work.push({ tag: "coalesce_left", e, rightExpr, env, hint: curHint, hasOuterWant: curHasOuterWant });
          curExpr = leftExpr;
          curHint = null;
          curHasOuterWant = false;
          curConstrainedOnly = false;
          continue;
        }
        // if / match 壳：被匹配式须可定型（无自然型如 `match null` 返回 null）
        if (sh.scrutinee !== null) {
          const scTy = solveInferExpr(dc, sh.scrutinee, env, hooks, { allowFallback: true });
          if (scTy === null) {
            retVal = null;
            retHintDep = true;
            mode = "return";
            continue;
          }
        }
        const frame: Extract<CollectFrame, { tag: "shell_arm" }> = {
          tag: "shell_arm",
          e,
          sh,
          shellForm: sh.form === "if" ? "if" : "match",
          env,
          hint: curHint,
          hasOuterWant: curHasOuterWant,
          members: [],
          armIdx: 0,
        };
        // 推进至首个需要求值的臂，或直接结算
        let enteredArm = false;
        let failed = false;
        while (frame.armIdx < sh.arms.length) {
          const a = sh.arms[frame.armIdx]!;
          if (a.kind === "missing") { failed = true; break; }
          if (a.kind === "block") {
            const benv = hooks.shellArmEnv(dc, a, env, e.span);
            if (a.block.tail !== null) {
              work.push(frame);
              curExpr = a.block.tail;
              curEnv = benv;
              curHint = frame.hint;
              curHasOuterWant = frame.hasOuterWant;
              curConstrainedOnly = false;
              enteredArm = true;
              break;
            }
            if (hooks.blockDiverges(dc, a.block, benv)) {
              frame.armIdx++;
              continue;
            }
            if (sh.form === "match") {
              if (!hooks.isNeverTy(VOIDTY)) frame.members.push(VOIDTY);
              frame.armIdx++;
              continue;
            }
            failed = true;
            break;
          }
          if (a.kind === "expr") {
            work.push(frame);
            curExpr = a.expr;
            curEnv = hooks.shellArmEnv(dc, a, env, e.span);
            curHint = frame.hint;
            curHasOuterWant = frame.hasOuterWant;
            curConstrainedOnly = false;
            enteredArm = true;
            break;
          }
          failed = true;
          break;
        }
        if (enteredArm) continue;
        if (failed) {
          retVal = null;
        } else if (frame.members.length === 0) {
          retVal = NEVERTY;
        } else if (frame.members.length === 1) {
          retVal = frame.members[0]!;
        } else {
          const resVar = freshGeneralVar(s, e, "shell_result");
          addConstraint(s, {
            kind: "Join",
            res: resVar,
            members: frame.members,
            shellForm: sh.form,
            hasOuterWant: frame.hasOuterWant,
            span: e.span,
            where: `${sh.form} 分支`,
          });
          retVal = inferVar(resVar);
        }
        retHintDep = true;
        mode = "return";
        continue;
      }

      if (e.kind === "LiteralExpr") {
        if (e.litKind === "int") { retVal = inferVar(freshIntVar(s, e)); retHintDep = false; mode = "return"; continue; }
        if (e.litKind === "float") { retVal = inferVar(freshFloatVar(s, e)); retHintDep = false; mode = "return"; continue; }
        retHintDep = true;
        const h0 = curHint !== null ? (expandTypeAlias(dc, curHint) ?? curHint) : null;
        const h1 = h0?.kind === "TypeResult" ? (expandTypeAlias(dc, h0.ok) ?? h0.ok) : h0;
        const h2 = h1?.kind === "TypeNullable" ? (expandTypeAlias(dc, h1.inner) ?? h1.inner) : h1;
        if (curConstrainedOnly) {
          retVal = h2 !== null && literalCompat(dc, h2, e.litKind) ? h2 : null;
          mode = "return";
          continue;
        }
        if (e.litKind === "bool") { retVal = nameTy("bool", e.span); mode = "return"; continue; }
        if (e.litKind === "char") { retVal = nameTy("char", e.span); mode = "return"; continue; }
        if (e.litKind === "string") {
          retVal = h2 !== null && h2.kind === "TypeName" && STR_NAMES.has(nomName(h2)) ? h2 : nameTy("literal", e.span);
          mode = "return";
          continue;
        }
        retVal = null;
        mode = "return";
        continue;
      }

      if (e.kind === "InterpStringExpr") {
        retHintDep = true;
        const h0 = curHint !== null ? (expandTypeAlias(dc, curHint) ?? curHint) : null;
        const h1 = h0?.kind === "TypeResult" ? (expandTypeAlias(dc, h0.ok) ?? h0.ok) : h0;
        const h2 = h1?.kind === "TypeNullable" ? (expandTypeAlias(dc, h1.inner) ?? h1.inner) : h1;
        if (e.slots.length === 0) {
          if (curConstrainedOnly) {
            retVal = h2 !== null && literalCompat(dc, h2, "string") ? h2 : null;
          } else {
            retVal = h2 !== null && h2.kind === "TypeName" && STR_NAMES.has(nomName(h2)) ? h2 : nameTy("literal", e.span);
          }
          mode = "return";
          continue;
        }
        const innerN = h2 !== null && h2.kind === "TypeName" ? nomName(h2) : null;
        if (curConstrainedOnly) {
          retVal = innerN === "str" || innerN === "String" ? h2 : null;
        } else {
          retVal = innerN === "str" ? nameTy("str", e.span) : nameTy("String", e.span);
        }
        mode = "return";
        continue;
      }

      if (e.kind === "NullExpr") {
        retVal = inferVar(freshNullVar(s, e));
        retHintDep = false;
        mode = "return";
        continue;
      }

      if (e.kind === "UnaryExpr") {
        if (e.op === "-" && e.operand.kind === "LiteralExpr" && e.operand.litKind === "int") {
          retVal = inferVar(freshIntVar(s, e.operand, { negExpr: e, digits: e.operand.value }));
          retHintDep = false;
          mode = "return";
          continue;
        }
        if (e.op === "-" && e.operand.kind === "LiteralExpr" && e.operand.litKind === "float") {
          retVal = inferVar(freshFloatVar(s, e.operand));
          retHintDep = false;
          mode = "return";
          continue;
        }
        if (e.op === "!") {
          work.push({ tag: "unary_bang", e });
          curExpr = e.operand;
          curHint = null;
          curHasOuterWant = false;
          curConstrainedOnly = false;
          continue;
        }
        if (e.op === "-" || e.op === "~") {
          const syn = hooks.synthLeaf(dc, e, env);
          if (syn !== null) { retVal = syn; retHintDep = false; mode = "return"; continue; }
          work.push({ tag: "unary_arith", e, env });
          curExpr = e.operand;
          curConstrainedOnly = false;
          continue;
        }
        retVal = hooks.synthLeaf(dc, e, env);
        retHintDep = false;
        mode = "return";
        continue;
      }

      if (e.kind === "CastExpr") {
        work.push({ tag: "cast", e });
        curExpr = e.target;
        curHint = null;
        curHasOuterWant = false;
        curConstrainedOnly = false;
        continue;
      }

      if (e.kind === "TupleExpr") {
        const h0 = curHint !== null ? (expandTypeAlias(dc, curHint) ?? curHint) : null;
        const h1 = h0?.kind === "TypeResult" ? (expandTypeAlias(dc, h0.ok) ?? h0.ok) : h0;
        const h2 = h1?.kind === "TypeNullable" ? (expandTypeAlias(dc, h1.inner) ?? h1.inner) : h1;
        const hTup = h2 !== null && h2.kind === "TypeTuple" && h2.items.length === e.items.length ? h2 : null;
        if (e.items.length === 0) {
          retVal = { kind: "TypeTuple", items: [], span: e.span } as TypeExpr;
          retHintDep = true;
          mode = "return";
          continue;
        }
        work.push({ tag: "tuple_item", e, env, hTup, items: [], itemIdx: 0 });
        curExpr = e.items[0]!;
        curHint = hTup !== null ? hTup.items[0]! : null;
        curHasOuterWant = hTup !== null;
        curConstrainedOnly = false;
        continue;
      }

      if (e.kind === "ArrayLitExpr") {
        if (e.items.length === 0) {
          retVal = inferArray("0", inferVar(freshGeneralVar(s, e, "empty_array_elem")), e.span);
          retHintDep = true;
          mode = "return";
          continue;
        }
        const h0 = curHint !== null ? (expandTypeAlias(dc, curHint) ?? curHint) : null;
        const h1 = h0?.kind === "TypeResult" ? (expandTypeAlias(dc, h0.ok) ?? h0.ok) : h0;
        const h2 = h1?.kind === "TypeNullable" ? (expandTypeAlias(dc, h1.inner) ?? h1.inner) : h1;
        const hElem = h2 !== null && h2.kind === "TypeArray" ? h2.elem : null;
        work.push({ tag: "array_item", e, env, hElem, hasOuterWant: curHasOuterWant, itemTys: [], itemIdx: 0 });
        curExpr = e.items[0]!;
        curHint = hElem;
        curHasOuterWant = hElem !== null;
        curConstrainedOnly = false;
        continue;
      }

      if (e.kind === "BinaryExpr") {
        if (e.op === "==" || e.op === "!=" || e.op === "<" || e.op === "<=" || e.op === ">" || e.op === ">=" || e.op === "&&" || e.op === "||") {
          retVal = nameTy("bool", e.span);
          retHintDep = false;
          mode = "return";
          continue;
        }
        if (e.op === ".." || e.op === "..=") {
          const h0 = curHint !== null ? (expandTypeAlias(dc, curHint) ?? curHint) : null;
          const hEp = h0 !== null && h0.kind === "TypeName" && (nomName(h0) === "Range" || nomName(h0) === "RangeInclusive")
            ? (lastTypeArgs(h0)[0] ?? null)
            : null;
          work.push({ tag: "range_left", e, env, hEp });
          curExpr = e.left;
          curHint = hEp;
          curHasOuterWant = hEp !== null;
          curConstrainedOnly = false;
          continue;
        }
        // 设计卡 P3 / FC-R4A-1：探阶段只读会话先查 extentMemo.binInfer，命中直接 O(1) 物化返回
        if (binMap !== null) {
          const hit = lookupBinInfer(binMap, e, env, curHasOuterWant, curConstrainedOnly, curHint);
          if (hit !== null && hit.summary.tag !== "uncacheable") {
            s.summaryUsed = true;
            retVal = materializeBinSummary(s, hit.summary, e);
            retHintDep = hit.hintDep;
            mode = "return";
            continue;
          }
        }
        // 优先检查用户算符或内建禁算符（保持 D179 / D204 语义）
        const lSyn = hooks.synthLeaf(dc, e.left, env);
        if (lSyn !== null) {
          const synBin = hooks.synthLeaf(dc, e, env);
          if (synBin !== null) { retVal = synBin; retHintDep = false; mode = "return"; continue; }
          const lx = expandTypeAlias(dc, lSyn) ?? lSyn;
          if (BINARY_ARITH_BIT_OPS.has(e.op) && hooks.builtinLacksOp(lx, e.op)) {
            retVal = OPAQUE;
            retHintDep = false;
            mode = "return";
            continue;
          }
        }
        if (e.op === "<<" || e.op === ">>") {
          // 设计卡 §3.1.4 / Ref-4a：移位结果类型即左操作数类型；探阶段压 binary_shift 帧回填沿途摘要防纯字面量移位链 O(N^3)
          if (binMap !== null) {
            work.push({
              tag: "binary_shift",
              e,
              env,
              hint: curHint,
              hasOuterWant: curHasOuterWant,
              constrainedOnly: curConstrainedOnly,
              constraintStart: s.constraints.length,
            });
          }
          curExpr = e.left;
          continue;
        }
        // 算术/位运算：先沿左操作数压入显式栈，再收集右操作数并通过 Join 合流
        work.push({
          tag: "binary_left",
          e,
          env,
          hint: curHint,
          hasOuterWant: curHasOuterWant,
          constrainedOnly: curConstrainedOnly,
          constraintStart: s.constraints.length,
        });
        curExpr = e.left;
        curConstrainedOnly = false;
        continue;
      }

      retVal = hooks.synthLeaf(dc, e, env);
      retHintDep = false;
      mode = "return";
      continue;
    }

    // mode === "return"：把 retVal 回传给栈顶续体帧
    if (work.length === 0) return retVal;
    const frame = work.pop()!;

    if (frame.tag === "catch") {
      retVal = unwrapOk(retVal);
      retHintDep = true;
      continue;
    }

    if (frame.tag === "coalesce_left") {
      if (retVal === null) { retHintDep = true; continue; }
      work.push({
        tag: "coalesce_right",
        e: frame.e,
        leftExpr: (exprShellOf(frame.e)!.arms[0] as Extract<ShellArm, { kind: "unwrap" }>).expr,
        rightExpr: frame.rightExpr,
        lInf: retVal,
      });
      curExpr = frame.rightExpr;
      curEnv = frame.env;
      curHint = frame.hint;
      curHasOuterWant = frame.hasOuterWant;
      curConstrainedOnly = false;
      mode = "enter";
      continue;
    }

    if (frame.tag === "coalesce_right") {
      retHintDep = true;
      if (retVal === null) continue;
      const resVar = freshGeneralVar(s, frame.e, "shell_result");
      addConstraint(s, { kind: "Coalesce", res: resVar, left: frame.lInf, right: retVal, leftExpr: frame.leftExpr, rightExpr: frame.rightExpr, span: frame.e.span });
      retVal = inferVar(resVar);
      continue;
    }

    if (frame.tag === "shell_arm") {
      if (retVal === null) { retHintDep = true; continue; }
      if (!isInferWrapper(retVal) && hooks.isNeverTy(retVal)) {
        // never 吸收
      } else {
        frame.members.push(retVal);
      }
      frame.armIdx++;
      const sh = frame.sh;
      const NEVERTY: TypeExpr = nameTy("never", frame.e.span);
      const VOIDTY: TypeExpr = nameTy("void", frame.e.span);
      let enteredNext = false;
      let failed = false;
      while (frame.armIdx < sh.arms.length) {
        const a = sh.arms[frame.armIdx]!;
        if (a.kind === "missing") { failed = true; break; }
        if (a.kind === "block") {
          const benv = hooks.shellArmEnv(dc, a, frame.env, frame.e.span);
          if (a.block.tail !== null) {
            work.push(frame);
            curExpr = a.block.tail;
            curEnv = benv;
            curHint = frame.hint;
            curHasOuterWant = frame.hasOuterWant;
            curConstrainedOnly = false;
            mode = "enter";
            enteredNext = true;
            break;
          }
          if (hooks.blockDiverges(dc, a.block, benv)) {
            frame.armIdx++;
            continue;
          }
          if (sh.form === "match") {
            if (!hooks.isNeverTy(VOIDTY)) frame.members.push(VOIDTY);
            frame.armIdx++;
            continue;
          }
          failed = true;
          break;
        }
        if (a.kind === "expr") {
          work.push(frame);
          curExpr = a.expr;
          curEnv = hooks.shellArmEnv(dc, a, frame.env, frame.e.span);
          curHint = frame.hint;
          curHasOuterWant = frame.hasOuterWant;
          curConstrainedOnly = false;
          mode = "enter";
          enteredNext = true;
          break;
        }
        failed = true;
        break;
      }
      if (enteredNext) continue;
      if (failed) {
        retVal = null;
      } else if (frame.members.length === 0) {
        retVal = NEVERTY;
      } else if (frame.members.length === 1) {
        retVal = frame.members[0]!;
      } else {
        const resVar = freshGeneralVar(s, frame.e, "shell_result");
        addConstraint(s, {
          kind: "Join",
          res: resVar,
          members: frame.members,
          shellForm: frame.shellForm,
          hasOuterWant: frame.hasOuterWant,
          span: frame.e.span,
          where: `${sh.form} 分支`,
        });
        retVal = inferVar(resVar);
      }
      retHintDep = true;
      continue;
    }

    if (frame.tag === "unary_bang") {
      retVal = retVal === null && !literalOnly(frame.e.operand, dc) ? null : nameTy("bool", frame.e.span);
      retHintDep = false;
      continue;
    }

    if (frame.tag === "unary_arith") {
      if (retVal === null) continue;
      if (!isInferWrapper(retVal)) retVal = hooks.synthLeaf(dc, frame.e, frame.env);
      continue;
    }

    if (frame.tag === "cast") {
      retHintDep = false;
      if (retVal === null && !literalOnly(frame.e.target, dc)) { retVal = null; continue; }
      const toResolved = expandTypeAlias(dc, frame.e.toType) ?? frame.e.toType;
      retVal = frame.e.checked ? hooks.wrapCastChecked(toResolved, frame.e.span) : toResolved;
      continue;
    }

    if (frame.tag === "tuple_item") {
      if (retVal === null) { retHintDep = true; continue; }
      frame.items.push(retVal);
      frame.itemIdx++;
      if (frame.itemIdx < frame.e.items.length) {
        work.push(frame);
        curExpr = frame.e.items[frame.itemIdx]!;
        curEnv = frame.env;
        curHint = frame.hTup !== null ? frame.hTup.items[frame.itemIdx]! : null;
        curHasOuterWant = frame.hTup !== null;
        curConstrainedOnly = false;
        mode = "enter";
        continue;
      }
      retVal = frame.items.every((x) => !isInferWrapper(x))
        ? ({ kind: "TypeTuple", items: frame.items as TypeExpr[], span: frame.e.span } as TypeExpr)
        : inferTuple(frame.items, frame.e.span);
      retHintDep = true;
      continue;
    }

    if (frame.tag === "array_item") {
      if (retVal === null) { retHintDep = true; continue; }
      frame.itemTys.push(retVal);
      frame.itemIdx++;
      if (frame.itemIdx < frame.e.items.length) {
        work.push(frame);
        curExpr = frame.e.items[frame.itemIdx]!;
        curEnv = frame.env;
        curHint = frame.hElem;
        curHasOuterWant = frame.hElem !== null;
        curConstrainedOnly = false;
        mode = "enter";
        continue;
      }
      const elemVar = freshGeneralVar(s, frame.e, "container_elem");
      if (frame.itemTys.length === 1) {
        addConstraint(s, { kind: "Equal", a: inferVar(elemVar), b: frame.itemTys[0]!, span: frame.e.span, where: "数组字面量元素" });
      } else {
        addConstraint(s, {
          kind: "Join",
          res: elemVar,
          members: frame.itemTys,
          hasOuterWant: frame.hasOuterWant,
          span: frame.e.span,
          where: "数组字面量元素",
        });
      }
      retVal = inferArray(String(frame.e.items.length), inferVar(elemVar), frame.e.span);
      retHintDep = true;
      continue;
    }

    if (frame.tag === "range_left") {
      work.push({ tag: "range_right", e: frame.e, hEp: frame.hEp, l: retVal });
      curExpr = frame.e.right;
      curEnv = frame.env;
      curHint = frame.hEp;
      curHasOuterWant = frame.hEp !== null;
      curConstrainedOnly = false;
      mode = "enter";
      continue;
    }

    if (frame.tag === "range_right") {
      retHintDep = true;
      const eps: InferTy[] = [];
      if (frame.l !== null) eps.push(frame.l);
      if (retVal !== null) eps.push(retVal);
      if (eps.length === 0) { retVal = null; continue; }
      const epVar = freshGeneralVar(s, frame.e, "container_elem");
      if (eps.length === 1) {
        addConstraint(s, { kind: "Equal", a: inferVar(epVar), b: eps[0]!, span: frame.e.span, where: "区间端点" });
      } else {
        addConstraint(s, { kind: "Join", res: epVar, members: eps, hasOuterWant: frame.hEp !== null, span: frame.e.span, where: "区间端点" });
      }
      const base: TypeName = { kind: "TypeName", path: [frame.e.op === "..=" ? "RangeInclusive" : "Range"], segArgs: [[]], span: frame.e.span };
      retVal = inferNominal(base, [inferVar(epVar)]);
      continue;
    }

    if (frame.tag === "binary_shift") {
      retVal = finishBinaryNode(
        frame.e,
        frame.env,
        frame.hint,
        frame.hasOuterWant,
        frame.constrainedOnly,
        frame.constraintStart,
        retHintDep,
        retVal,
      );
      continue;
    }

    if (frame.tag === "binary_left") {
      work.push({
        tag: "binary_right",
        e: frame.e,
        env: frame.env,
        hint: frame.hint,
        hasOuterWant: frame.hasOuterWant,
        constrainedOnly: frame.constrainedOnly,
        constraintStart: frame.constraintStart,
        leftHintDep: retHintDep,
        l: retVal,
      });
      curExpr = frame.e.right;
      curEnv = frame.env;
      curHint = frame.hint;
      curHasOuterWant = frame.hasOuterWant;
      curConstrainedOnly = false;
      mode = "enter";
      continue;
    }

    // frame.tag === "binary_right"
    const nodeHintDep: boolean = frame.leftHintDep || retHintDep;
    const l: InferTy | null = frame.l;
    const r: InferTy | null = retVal;
    retHintDep = nodeHintDep;
    if (l === null && r === null) {
      retVal = finishBinaryNode(frame.e, frame.env, frame.hint, frame.hasOuterWant, frame.constrainedOnly, frame.constraintStart, nodeHintDep, null);
      continue;
    }
    if (l === null) {
      retVal = finishBinaryNode(frame.e, frame.env, frame.hint, frame.hasOuterWant, frame.constrainedOnly, frame.constraintStart, nodeHintDep, r);
      continue;
    }
    if (r === null) {
      retVal = finishBinaryNode(frame.e, frame.env, frame.hint, frame.hasOuterWant, frame.constrainedOnly, frame.constraintStart, nodeHintDep, l);
      continue;
    }
    if (BINARY_ARITH_BIT_OPS.has(frame.e.op)) {
      if (l.kind === "InferTuple" || l.kind === "InferArray" || l.kind === "InferNullable") {
        retVal = finishBinaryNode(frame.e, frame.env, frame.hint, frame.hasOuterWant, frame.constrainedOnly, frame.constraintStart, nodeHintDep, OPAQUE);
        continue;
      }
      if (!isInferWrapper(l) && hooks.builtinLacksOp(expandTypeAlias(dc, l) ?? l, frame.e.op)) {
        retVal = finishBinaryNode(frame.e, frame.env, frame.hint, frame.hasOuterWant, frame.constrainedOnly, frame.constraintStart, nodeHintDep, OPAQUE);
        continue;
      }
    }
    if (binMap !== null) {
      if (s.constraints.length > frame.constraintStart) runPhase2aRange(s, frame.constraintStart);
      const j = unifyJoin(s, l, r, {
        span: frame.e.span,
        where: `运算符 \`${frame.e.op}\``,
        hasOuterWant: frame.hasOuterWant,
      });
      let joined: InferTy;
      if (j === null) {
        const errVar = freshGeneralVar(s, frame.e, "container_elem");
        markErrored(s, [errVar]);
        joined = inferVar(errVar);
      } else {
        joined = j;
      }
      retVal = finishBinaryNode(frame.e, frame.env, frame.hint, frame.hasOuterWant, frame.constrainedOnly, frame.constraintStart, nodeHintDep, joined);
      continue;
    }
    const resVar = freshGeneralVar(s, frame.e, "container_elem");
    addConstraint(s, {
      kind: "Join",
      res: resVar,
      members: [l, r],
      hasOuterWant: frame.hasOuterWant,
      span: frame.e.span,
      where: `运算符 \`${frame.e.op}\``,
    });
    retVal = inferVar(resVar);
  }
}

/**
 * 将表达式树单趟收集为 SolveSession 内的 InferTy（薄委托至显式堆工作栈 collectIter）。
 */
export function collectExprInfer(
  s: SolveSession,
  e: Expr,
  env: ReadonlyMap<string, TypeExpr>,
  hooks: SolverExprHooks,
  opts?: CollectOpts,
): InferTy | null {
  return collectIter(s, e, env, hooks, opts);
}

/** 剥除 hint 外层 Result/Nullable 用于标量提示判定 */
function numericHintOf(dc: DeclCheckCtx, hint: TypeExpr | null | undefined): TypeExpr | null {
  if (hint === null || hint === undefined) return null;
  const h0 = expandTypeAlias(dc, hint) ?? hint;
  const h1 = h0.kind === "TypeResult" ? (expandTypeAlias(dc, h0.ok) ?? h0.ok) : h0;
  const h2 = h1.kind === "TypeNullable" ? (expandTypeAlias(dc, h1.inner) ?? h1.inner) : h1;
  const sn = scalarOf(h2);
  if (sn !== null && (sn in INT_RANGES || FLOATS.has(sn))) return h2;
  return null;
}

/**
 * 唯一只读表达式类型查询入口（由 solver.ts 统一驱动）。
 * 始终在 probeBegin/probeEnd 保护下运行（零诊断、零 AST 写入，FC-12）。
 */
export function solveInferExpr(
  dc: DeclCheckCtx,
  e: Expr,
  env: ReadonlyMap<string, TypeExpr>,
  hooks: SolverExprHooks,
  opts: SolveExprOpts,
): TypeExpr | null {
  return withProbe(dc, () => {
    // 快速路径：非容器/非壳/非字面量的常规表达式已可由 synthLeaf 直接定型时立即返回
    if (
      e.kind !== "LiteralExpr" &&
      e.kind !== "InterpStringExpr" &&
      e.kind !== "NullExpr" &&
      e.kind !== "TupleExpr" &&
      e.kind !== "ArrayLitExpr" &&
      e.kind !== "BinaryExpr" &&
      e.kind !== "UnaryExpr" &&
      e.kind !== "CastExpr" &&
      e.kind !== "OwnExpr" &&
      exprShellOf(e) === null
    ) {
      return hooks.synthLeaf(dc, e, env);
    }
    const s = createSolveSession(dc);
    const rawHint = opts.hint !== undefined && opts.hint !== null ? (expandTypeAlias(dc, opts.hint) ?? opts.hint) : null;
    const unwrappedHint = rawHint?.kind === "TypeResult" ? (expandTypeAlias(dc, rawHint.ok) ?? rawHint.ok) : rawHint;
    const ty = collectExprInfer(s, e, env, hooks, {
      hint: unwrappedHint,
      hasOuterWant: unwrappedHint !== null,
      depth: opts.depth ?? 0,
      constrainedOnly: !opts.allowFallback,
      allowSummary: true,
    });
    if (ty === null) return null;
    if (unwrappedHint !== null) {
      // 仅在 hint 与结构相容或数值标量时下推（防把非数值 hint 如 String 误推入字面量算术）
      const effHint = e.kind === "BinaryExpr" && BINARY_ARITH_BIT_OPS.has(e.op) ? numericHintOf(dc, unwrappedHint) : unwrappedHint;
      if (effHint !== null) addConstraint(s, { kind: "Compat", want: effHint, act: ty, leaf: e, where: "期望" });
    }
    if (opts.peer !== undefined && opts.peer !== null) {
      const peerTy = collectExprInfer(s, opts.peer, env, hooks, { depth: (opts.depth ?? 0) + 1, allowSummary: true });
      if (peerTy !== null) {
        addConstraint(s, { kind: "PeerEq", lhs: ty, rhs: peerTy, lhsExpr: e, rhsExpr: opts.peer, span: e.span });
      }
    }
    runPhase2a(s);
    if (isSlotErrored(s, ty)) return null;
    if (opts.allowFallback) {
      // Phase 2b：仅对 hasNaturalType === true 的整式兜底；先看 PeerEq 另一侧是否可提供自然型
      let defaulted = false;
      for (let i = 0; i < s.constraints.length; i++) {
        if (s.done[i]) continue;
        const c = s.constraints[i]!;
        if (c.kind === "PeerEq") {
          if (hasNaturalType(s, c.lhs) && !isFullyConcrete(s, c.lhs) && defaultNaturalVarsIn(s, c.lhs)) defaulted = true;
          if (hasNaturalType(s, c.rhs) && !isFullyConcrete(s, c.rhs) && defaultNaturalVarsIn(s, c.rhs)) defaulted = true;
        }
      }
      if (defaulted) runPhase2a(s);
      if (isSlotErrored(s, ty)) return null;
      if (hasNaturalType(s, ty) && !isFullyConcrete(s, ty)) {
        if (defaultNaturalVarsIn(s, ty)) runPhase2a(s);
      }
      if (isSlotErrored(s, ty)) return null;
    }
    const z = zonkInternal(s, ty, false);
    if (z === null) return null;
    return z;
  });
}

/** C-2 确认项 2：探阶段批量收集实参 / 字段的 InferTy（仅跑 Phase 2a，不提前默认化） */
export function collectProbeInfers(
  dc: DeclCheckCtx,
  exprs: readonly (Expr | null)[],
  env: ReadonlyMap<string, TypeExpr>,
  hooks: SolverExprHooks,
): ProbeInferPack {
  return withProbe(dc, () => {
    const s = createSolveSession(dc);
    const tys = exprs.map((e) => (e === null ? null : collectExprInfer(s, e, env, hooks)));
    runPhase2a(s);
    if (s.summaryUsed) {
      throw new Error("内部错误（FC-R4A-1）：collectProbeInfers 会话将外泄出 withProbe，严禁启用摘要压缩");
    }
    const clean = tys.map((t) => (t !== null && !isSlotErrored(s, t) ? resolveTy(s, t) : null));
    return { session: s, tys: clean };
  });
}

/** 递归将泛型形参模式 pt 与 InferTy 合一，提取形参 tp 对应的子 InferTy */
export function unifyInferForParam(
  s: SolveSession,
  pt: TypeExpr,
  act0: InferTy | null,
  tp: TypeParam,
  span: SourceSpan,
): InferTy | null {
  if (act0 === null) return null;
  const dc = s.dc;
  const pe = expandTypeAlias(dc, pt) ?? pt;
  const ae = expandIfConcrete(dc, resolveTy(s, act0));
  if (tp.isConst) {
    if (pe.kind === "TypeArray" && pe.lenExpr?.kind === "IdentExpr" && pe.lenExpr.name === tp.name) {
      if (ae.kind === "TypeArray") {
        const lenE = ae.lenExpr ?? (ae.len !== "" ? ({ kind: "LiteralExpr", litKind: "int", value: ae.len, span } as unknown as Expr) : null);
        return lenE !== null ? ({ kind: "TypeConstArg", expr: lenE, span } as TypeExpr) : null;
      }
      if (ae.kind === "InferArray" && ae.len !== "") {
        const lenE = { kind: "LiteralExpr", litKind: "int", value: ae.len, span } as unknown as Expr;
        return { kind: "TypeConstArg", expr: lenE, span } as TypeExpr;
      }
    }
    return null;
  }
  if (pe.kind === "TypeName" && pe.path.length === 1 && (pe.segArgs[0]?.length ?? 0) === 0 && pe.path[0] === tp.name) {
    // 设计卡 FC-5（D122）：null / ?opt_* 绝不参与泛型形参推断
    if (isNullishFreeVar(s, ae) !== null) return null;
    return ae;
  }
  if ((pe.kind === "TypeArray") && (ae.kind === "TypeArray" || ae.kind === "InferArray")) {
    return unifyInferForParam(s, pe.elem, ae.elem, tp, span);
  }
  if (pe.kind === "TypeSlice" && ae.kind === "TypeSlice") {
    return unifyInferForParam(s, pe.elem, ae.elem, tp, span);
  }
  if (pe.kind === "TypeNullable" && (ae.kind === "TypeNullable" || ae.kind === "InferNullable")) {
    return unifyInferForParam(s, pe.inner, ae.inner, tp, span);
  }
  if (pe.kind === "TypeResult" && (ae.kind === "TypeResult" || ae.kind === "InferResult")) {
    return unifyInferForParam(s, pe.ok, ae.ok, tp, span);
  }
  if (pe.kind === "TypeTuple" && (ae.kind === "TypeTuple" || ae.kind === "InferTuple")) {
    for (let i = 0; i < pe.items.length && i < ae.items.length; i++) {
      const r = unifyInferForParam(s, pe.items[i]!, ae.items[i]!, tp, span);
      if (r !== null) return r;
    }
    return null;
  }
  if (pe.kind === "TypeName" && (ae.kind === "TypeName" || ae.kind === "InferNominal")) {
    const baseA = ae.kind === "InferNominal" ? ae.base : ae;
    if (nomName(pe) !== nomName(baseA)) return null;
    const pArgs = lastTypeArgs(pe);
    const aArgs: readonly InferTy[] = ae.kind === "InferNominal" ? ae.args : lastTypeArgs(ae);
    for (let i = 0; i < pArgs.length && i < aArgs.length; i++) {
      const r = unifyInferForParam(s, pArgs[i]!, aArgs[i]!, tp, span);
      if (r !== null) return r;
    }
    return null;
  }
  if (pe.kind === "TypeFn" && ae.kind === "TypeFn") {
    for (let i = 0; i < pe.params.length && i < ae.params.length; i++) {
      const r = unifyInferForParam(s, pe.params[i]!, ae.params[i]!, tp, span);
      if (r !== null) return r;
    }
    if (pe.ret !== null && ae.ret !== null) return unifyInferForParam(s, pe.ret.type, ae.ret.type, tp, span);
  }
  return null;
}

/** 探阶段克隆子 InferTy 到独立临时会话，确保某对合流失败不污染其他形参槽 */
function cloneInferInto(src: SolveSession, dst: SolveSession, t: InferTy, varMap: { from: VarId; to: VarId }[]): InferTy {
  const r = resolveTy(src, t);
  if (r.kind === "InferVar") {
    const root = findRoot(src, r.id);
    const hit = varMap.find((x) => x.from === root);
    if (hit !== undefined) return inferVar(hit.to);
    const st = src.vars[root]!.state;
    if (st.tag === "free") {
      const k = st.kind;
      let nid: VarId;
      if (k.tag === "int") nid = freshIntVar(dst, k.litExpr, k.negLit);
      else if (k.tag === "float") nid = freshFloatVar(dst, k.litExpr);
      else if (k.tag === "null") nid = freshNullVar(dst, k.firstNullLeaf);
      else if (k.tag === "opt_int" || k.tag === "opt_float") {
        // 保留无自然型可空待定语义
        const nv = freshNullVar(dst, k.firstNullLeaf);
        const mv = k.tag === "opt_float"
          ? freshFloatVar(dst, k.firstNullLeaf)
          : freshIntVar(dst, k.firstNullLeaf);
        const merged = unifyJoin(dst, inferVar(nv), inferVar(mv), { span: k.firstNullLeaf.span, where: "合流" });
        nid = merged !== null && merged.kind === "InferVar" ? merged.id : nv;
      } else {
        const gk = k as Extract<InferVarKind, { tag: "general" }>;
        nid = freshGeneralVar(dst, gk.expr, gk.origin, gk.paramMeta);
      }
      varMap.push({ from: root, to: nid });
      return inferVar(nid);
    }
    return cloneInferInto(src, dst, resolveTy(src, inferVar(root)), varMap);
  }
  if (r.kind === "InferTuple") return inferTuple(r.items.map((x) => cloneInferInto(src, dst, x, varMap)), r.span);
  if (r.kind === "InferArray") return inferArray(r.len, cloneInferInto(src, dst, r.elem, varMap), r.span);
  if (r.kind === "InferNullable") return inferNullable(cloneInferInto(src, dst, r.inner, varMap), r.span);
  if (r.kind === "InferResult") return inferResult(cloneInferInto(src, dst, r.ok, varMap), r.error, r.span);
  if (r.kind === "InferNominal") return inferNominal(r.base, r.args.map((x) => cloneInferInto(src, dst, x, varMap)));
  return r;
}

/**
 * C-2 确认项 2：合并同一泛型形参来自多个实参/字段的 InferTy 兜底候选。
 * 严格运行在 probeBegin/probeEnd 下：零诊断、零 AST 写入、零 Map 旁注表。
 */
export function solveParamFallbackInfer(
  pack: ProbeInferPack,
  candidates: readonly InferTy[],
  span: SourceSpan,
): TypeExpr | null {
  if (candidates.length === 0) return null;
  return withProbe(pack.session.dc, () => {
    const tmp = createSolveSession(pack.session.dc);
    const varMap: { from: VarId; to: VarId }[] = [];
    const cloned = candidates.map((c) => cloneInferInto(pack.session, tmp, c, varMap));
    let chosen: InferTy = cloned[0]!;
    for (let i = 1; i < cloned.length; i++) {
      // 在独立尝试会话里测试合流是否兼容，兼容则应用到 tmp；不兼容（如 Fixed(i64) ⊔ ?float）保留原 chosen（与原 3b 语义一致）
      const probe = createSolveSession(pack.session.dc);
      const pm: { from: VarId; to: VarId }[] = [];
      const aTest = cloneInferInto(tmp, probe, chosen, pm);
      const bTest = cloneInferInto(tmp, probe, cloned[i]!, pm);
      const ok = unifyJoin(probe, aTest, bTest, { span, where: "泛型实参" });
      if (ok !== null) {
        const j = unifyJoin(tmp, chosen, cloned[i]!, { span, where: "泛型实参" });
        if (j !== null) chosen = j;
      }
    }
    if (!hasNaturalType(tmp, chosen)) return null;
    defaultNaturalVarsIn(tmp, chosen);
    runPhase2a(tmp);
    const z = zonkInternal(tmp, chosen, false);
    return z;
  });
}

/**
 * 切片 C-2：二元运算操作数统一约束求解。
 * 在单一 SolveSession 内完成约束传播与 hasNaturalType 整侧门控兜底。
 */
export function solveBinaryOperandsInfer(
  dc: DeclCheckCtx,
  e: Extract<Expr, { kind: "BinaryExpr" }>,
  expected: TypeExpr | null,
  env: ReadonlyMap<string, TypeExpr>,
  hooks: SolverExprHooks,
): { lt0: TypeExpr | null; ltC: TypeExpr | null; rtC: TypeExpr | null; lt1: TypeExpr | null; rt1: TypeExpr | null } {
  const isCmpOp = e.op === "==" || e.op === "!=" || e.op === "<" || e.op === "<=" || e.op === ">" || e.op === ">=";
  const isShiftOp = e.op === "<<" || e.op === ">>";
  const lt0 = hooks.synthLeaf(dc, e.left, env);
  const rt0 = hooks.synthLeaf(dc, e.right, env);
  const expSn = expected !== null ? scalarOf(expected) : null;
  const expHint = !isCmpOp && expSn !== null && (expSn in INT_RANGES || FLOATS.has(expSn)) ? expected : null;

  return withProbe(dc, () => {
    const s = createSolveSession(dc);
    const ltC = lt0 ?? solveInferExpr(dc, e.left, env, hooks, { allowFallback: false });
    const rtC = rt0 ?? solveInferExpr(dc, e.right, env, hooks, { allowFallback: false });
    const lHint = isCmpOp ? rtC : expHint;
    const rHint = isShiftOp ? null : isCmpOp ? ltC : expHint;
    const lInf = collectExprInfer(s, e.left, env, hooks, { hint: lHint, hasOuterWant: lHint !== null, allowSummary: true });
    const rInf = collectExprInfer(s, e.right, env, hooks, { hint: rHint, hasOuterWant: rHint !== null, allowSummary: true });

    if (isShiftOp) {
      if (lInf !== null) {
        const resVar = freshGeneralVar(s, e, "container_elem");
        addConstraint(s, {
          kind: "Shift",
          res: resVar,
          lhs: lInf,
          rhs: rInf ?? inferVar(freshIntVar(s, e.right)),
          optWant: expHint,
          span: e.span,
        });
        runPhase2a(s);
        if (hasNaturalType(s, lInf) && !isFullyConcrete(s, lInf)) {
          defaultNaturalVarsIn(s, lInf);
          runPhase2a(s);
        }
        if (rInf !== null && hasNaturalType(s, rInf) && !isFullyConcrete(s, rInf)) {
          defaultNaturalVarsIn(s, rInf);
          runPhase2a(s);
        }
      }
      const lt1 = (lInf !== null && !isSlotErrored(s, lInf) ? zonkInternal(s, lInf, false) : null) ?? ltC;
      const ltSn = lt1 !== null ? scalarOf(lt1) : null;
      // 规范 02 §1.1 第 4 条：左操作数已定为整型且右操作数为浮点字面量（如 `1 << 2.5`）时，保持 rt1 = null，由 check.ts 将整型期望下推给右操作数报 E0313
      const rt1 =
        rtC !== null
          ? rtC
          : ltSn !== null && ltSn in INT_RANGES && literalFamily(e.right) === "float"
            ? null
            : solveInferExpr(dc, e.right, env, hooks, { hint: lt1 ?? expHint, allowFallback: true }) ??
              (rInf !== null && !isSlotErrored(s, rInf) ? zonkInternal(s, rInf, false) : null);
      return { lt0, ltC, rtC, lt1, rt1 };
    }

    if (isCmpOp) {
      if (lInf !== null && rInf !== null) {
        addConstraint(s, { kind: "PeerEq", lhs: lInf, rhs: rInf, lhsExpr: e.left, rhsExpr: e.right, span: e.span });
      }
      runPhase2a(s);
      // Phase 2b-1：仅对 hasNaturalType === true 的侧默认化，绝不对 ?null / ?opt_* 侧默认化（r04～r09 / s01～s02）
      let defaulted = false;
      if (lInf !== null && !isSlotErrored(s, lInf) && hasNaturalType(s, lInf) && !isFullyConcrete(s, lInf)) {
        if (defaultNaturalVarsIn(s, lInf)) defaulted = true;
      }
      if (rInf !== null && !isSlotErrored(s, rInf) && hasNaturalType(s, rInf) && !isFullyConcrete(s, rInf)) {
        if (defaultNaturalVarsIn(s, rInf)) defaulted = true;
      }
      if (defaulted) runPhase2a(s);
      const ltZ = lInf !== null && !isSlotErrored(s, lInf) ? zonkInternal(s, lInf, false) : null;
      const rtZ = rInf !== null && !isSlotErrored(s, rInf) ? zonkInternal(s, rInf, false) : null;
      // 若一侧因对侧不兼容（如 `p != 1` 中 `p: heap i64`）而 errored，但自身有自然型，回退为自身自然型，避免把对侧类型错复制到字面量
      const lt1 =
        ltZ ??
        ltC ??
        (lInf !== null && isSlotErrored(s, lInf) && hasNaturalType(s, lInf)
          ? solveInferExpr(dc, e.left, env, hooks, { allowFallback: true })
          : null);
      const rt1 =
        rtZ ??
        rtC ??
        (rInf !== null && isSlotErrored(s, rInf) && hasNaturalType(s, rInf)
          ? solveInferExpr(dc, e.right, env, hooks, { allowFallback: true })
          : null);
      return { lt0, ltC, rtC, lt1, rt1 };
    }

    // 算术/位运算：先尝试两侧按 PeerEq / Join 合并，再施加数值 expHint 与自然型兜底
    if (lInf !== null && rInf !== null) {
      const resVar = freshGeneralVar(s, e, "container_elem");
      addConstraint(s, { kind: "Join", res: resVar, members: [lInf, rInf], hasOuterWant: expHint !== null, span: e.span, where: `运算符 \`${e.op}\`` });
      if (expHint !== null && ltC === null && rtC === null) {
        addConstraint(s, { kind: "Compat", want: expHint, act: inferVar(resVar), leaf: e, where: `运算符 \`${e.op}\`` });
      }
      runPhase2a(s);
      if (!isSlotErrored(s, inferVar(resVar)) && hasNaturalType(s, inferVar(resVar)) && !isFullyConcrete(s, inferVar(resVar))) {
        defaultNaturalVarsIn(s, inferVar(resVar));
        runPhase2a(s);
      }
      const resZ = !isSlotErrored(s, inferVar(resVar)) ? zonkInternal(s, inferVar(resVar), false) : null;
      const resExp = resZ !== null ? (expandTypeAlias(dc, resZ) ?? resZ) : null;
      // 算术/位运算不允许把字面量隐式提升到 TypeNullable / TypeResult（如 `1 + a` 中 `a: i64?` 不得将 `1` 提升为 `i64?`）
      if (resZ !== null && resExp !== null && resExp.kind !== "TypeNullable" && resExp.kind !== "TypeResult") {
        return { lt0, ltC, rtC, lt1: ltC ?? resZ, rt1: rtC ?? resZ };
      }
    }
    const arithPeer = (t: TypeExpr | null): TypeExpr | null => {
      const e0 = t !== null ? (expandTypeAlias(dc, t) ?? t) : null;
      return e0 !== null && (e0.kind === "TypeNullable" || e0.kind === "TypeResult") ? null : t;
    };
    // 两侧不兼容或一侧缺失时，各自在剩余约束下独立求解（优先对侧无回退定型，不兼容时退回自身 expHint 与自然型）
    const ltIndep =
      ltC ??
      solveInferExpr(dc, e.left, env, hooks, { hint: arithPeer(rtC) ?? expHint, allowFallback: false }) ??
      solveInferExpr(dc, e.left, env, hooks, { hint: expHint, allowFallback: true });
    const rtIndep =
      rtC ??
      solveInferExpr(dc, e.right, env, hooks, { hint: arithPeer(ltIndep) ?? expHint, allowFallback: false }) ??
      solveInferExpr(dc, e.right, env, hooks, { hint: expHint, allowFallback: true });
    return { lt0, ltC, rtC, lt1: ltIndep, rt1: rtIndep };
  });
}

/**
 * 切片 C-2：区间端点统一合流（BinaryExpr(".."/"..=") 与 ForStmt 区间共用）。
 */
export function solveRangeEndpointsInfer(
  dc: DeclCheckCtx,
  left: Expr,
  right: Expr,
  elemExpected: TypeExpr | null,
  env: ReadonlyMap<string, TypeExpr>,
  hooks: SolverExprHooks,
): TypeExpr | null {
  return withProbe(dc, () => {
    const s = createSolveSession(dc);
    const l = collectExprInfer(s, left, env, hooks, { hint: elemExpected, hasOuterWant: elemExpected !== null, allowSummary: true });
    const r = collectExprInfer(s, right, env, hooks, { hint: elemExpected, hasOuterWant: elemExpected !== null, allowSummary: true });
    const eps: InferTy[] = [];
    if (l !== null) eps.push(l);
    if (r !== null) eps.push(r);
    if (eps.length === 0) return elemExpected;
    const epVar = freshGeneralVar(s, left, "container_elem");
    if (eps.length === 1) {
      addConstraint(s, { kind: "Equal", a: inferVar(epVar), b: eps[0]!, span: left.span, where: "区间端点" });
    } else {
      addConstraint(s, { kind: "Join", res: epVar, members: eps, hasOuterWant: elemExpected !== null, span: left.span, where: "区间端点" });
    }
    runPhase2a(s);
    if (!isSlotErrored(s, inferVar(epVar))) {
      const z0 = zonkInternal(s, inferVar(epVar), false);
      if (z0 !== null) return z0;
      if (elemExpected !== null) {
        addConstraint(s, { kind: "Compat", want: elemExpected, act: inferVar(epVar), leaf: left, where: "区间端点" });
        runPhase2a(s);
        const zE = !isSlotErrored(s, inferVar(epVar)) ? zonkInternal(s, inferVar(epVar), false) : null;
        if (zE !== null) return zE;
      }
      if (hasNaturalType(s, inferVar(epVar))) {
        defaultNaturalVarsIn(s, inferVar(epVar));
        runPhase2a(s);
        const z1 = !isSlotErrored(s, inferVar(epVar)) ? zonkInternal(s, inferVar(epVar), false) : null;
        if (z1 !== null) return z1;
      }
    }
    const concreteL = l !== null && !isInferWrapper(l) ? l : null;
    const concreteR = r !== null && !isInferWrapper(r) ? r : null;
    return concreteL ?? concreteR ?? elemExpected ?? solveInferExpr(dc, left, env, hooks, { allowFallback: true }) ?? solveInferExpr(dc, right, env, hooks, { allowFallback: true });
  });
}

/**
 * 切片 C-2：数组字面量元素统一合流与 FC-3 失败关闭。
 * 正常合流返回完整 TypeArray；合流失败时在真实会话中按 FC-3 精准归责（Fixed(Int) ⊔ ?float 报 E0313，异族报 E0345）。
 */
export function solveArrayLitInfer(
  dc: DeclCheckCtx,
  e: Extract<Expr, { kind: "ArrayLitExpr" }>,
  expected: TypeExpr | null,
  env: ReadonlyMap<string, TypeExpr>,
  hooks: SolverExprHooks,
): TypeExpr | null {
  if (e.items.length === 0) return null;
  const s = createSolveSession(dc);
  const h0 = expected !== null ? (expandTypeAlias(dc, expected) ?? expected) : null;
  const hElem = h0 !== null && h0.kind === "TypeArray" ? h0.elem : null;
  const itemTys: InferTy[] = [];
  for (const it of e.items) {
    // 收集子表达式在探阶段进行，避免收集过程中产生副作用（保持 allowSummary=false 保留各叶 span）
    const t = withProbe(dc, () => collectExprInfer(s, it, env, hooks, { hint: hElem, hasOuterWant: hElem !== null }));
    if (t === null) return null;
    itemTys.push(t);
  }
  const elemVar = freshGeneralVar(s, e, "container_elem");
  if (itemTys.length === 1) {
    addConstraint(s, { kind: "Equal", a: inferVar(elemVar), b: itemTys[0]!, span: e.span, where: "数组字面量元素" });
    runPhase2a(s);
  } else {
    // 逐元素折叠合流：FC-3（Fixed(Int) ⊔ ?float）在浮点叶报 E0313，异族不兼容在冲突元素 span 报 E0345
    let acc: InferTy = itemTys[0]!;
    let failed = false;
    for (let i = 1; i < itemTys.length; i++) {
      const j = unifyJoin(s, acc, itemTys[i]!, {
        span: e.span,
        mismatchSpan: e.items[i]!.span,
        where: "数组字面量元素",
        hasOuterWant: expected !== null,
      });
      if (j === null) {
        failed = true;
        break;
      }
      acc = j;
    }
    if (failed) {
      markErrored(s, [elemVar]);
      return null;
    }
    addConstraint(s, { kind: "Equal", a: inferVar(elemVar), b: acc, span: e.span, where: "数组字面量元素" });
    runPhase2a(s);
  }
  if (isSlotErrored(s, inferVar(elemVar))) return null;
  if (hElem !== null) {
    addConstraint(s, { kind: "Compat", want: hElem, act: inferVar(elemVar), leaf: e, where: "数组字面量元素" });
    runPhase2a(s);
    if (isSlotErrored(s, inferVar(elemVar))) return null;
  }
  if (!hasNaturalType(s, inferVar(elemVar))) return null;
  if (!isFullyConcrete(s, inferVar(elemVar))) {
    defaultNaturalVarsIn(s, inferVar(elemVar));
    runPhase2a(s);
  }
  if (isSlotErrored(s, inferVar(elemVar))) return null;
  const elemTy = zonkInternal(s, inferVar(elemVar), false);
  if (elemTy === null) return null;
  return { kind: "TypeArray", len: String(e.items.length), elem: elemTy, span: e.span } as TypeExpr;
}

/**
 * 切片 C-2：无外层期望且非丢弃位的 if / match 壳统一合流求解。
 * - 成功合流且具备自然型 → 返回规范化合流类型（供下推各臂 checkNode 校验范围与转换链）；
 * - 含 Fixed(Int) ⊔ ?float → 按 FC-3 精准报 E0313（s03 / E0313-N33 / N34 / N35 / H11 s2b）；
 * - 无外层期望的 if 壳遇 Fixed(non-Opt) ⊔ ?null → 按规则 N.2 在壳 span 报 E0345 且保留 null 叶子（保 s04 2 条与 a3 1 条）；
 * - 含无自然型自由合流（如 ?opt_int / ?null）→ 不报错、返回 null，由各臂后续检查按 E0312 收口。
 */
export function solveShellValueJoin(
  dc: DeclCheckCtx,
  e: Expr,
  sh: Shell,
  env: ReadonlyMap<string, TypeExpr>,
  hooks: SolverExprHooks,
): TypeExpr | null {
  if (sh.form !== "if" && sh.form !== "match") return null;
  if (sh.arms.some((a) => a.kind === "missing")) return null;
  const syn = withProbe(dc, () => hooks.synthLeaf(dc, e, env));
  if (syn !== null) return syn;
  if (errReportedAt(dc, e.span)) return null;
  const NEVERTY: TypeExpr = nameTy("never", e.span);
  const VOIDTY: TypeExpr = nameTy("void", e.span);
  const s = createSolveSession(dc);
  const members: InferTy[] = [];
  for (const a of sh.arms) {
    if (a.kind !== "block" && a.kind !== "expr") return null;
    const armTy = withProbe(dc, () => {
      const aenv = hooks.shellArmEnv(dc, a, env, e.span);
      if (a.kind === "block") {
        if (a.block.tail !== null) return collectExprInfer(s, a.block.tail, aenv, hooks);
        if (hooks.blockDiverges(dc, a.block, aenv)) return NEVERTY;
        return sh.form === "match" ? VOIDTY : null;
      }
      return collectExprInfer(s, a.expr, aenv, hooks);
    });
    if (armTy === null) return null;
    if (!isInferWrapper(armTy) && hooks.isNeverTy(armTy)) continue;
    members.push(armTy);
  }
  if (members.length === 0) return NEVERTY;
  const resVar = freshGeneralVar(s, e, "shell_result");
  if (members.length === 1) {
    addConstraint(s, { kind: "Equal", a: inferVar(resVar), b: members[0]!, span: e.span, where: `${sh.form} 分支` });
  } else {
    addConstraint(s, {
      kind: "Join",
      res: resVar,
      members,
      shellForm: sh.form,
      hasOuterWant: false,
      span: e.span,
      where: `${sh.form} 分支`,
    });
  }
  runPhase2a(s);
  if (isSlotErrored(s, inferVar(resVar))) return null;
  if (!hasNaturalType(s, inferVar(resVar))) return null;
  if (!isFullyConcrete(s, inferVar(resVar))) {
    defaultNaturalVarsIn(s, inferVar(resVar));
    runPhase2a(s);
  }
  if (isSlotErrored(s, inferVar(resVar))) return null;
  const z = zonkInternal(s, inferVar(resVar), false);
  return z;
}

// 供未来 C-2/C-3 直接复用的类型代换透传导出
export { substTypeParams };
