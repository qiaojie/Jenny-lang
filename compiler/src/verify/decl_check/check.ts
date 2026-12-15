// decl_check/check.ts —— 自 verify/decl_check.ts 搬出（T-20261119-decl-check-split-impl；设计卡 docs/plan/archive/decl_check_split_design.md §3.2）。
import { BUILTIN_FUNCS, BUILTIN_METHODS, BUILTIN_TYPE_SET_ALIASES } from "../../sema/builtins.ts";
import { hasBuiltinIeeeCmp, lookupBuiltinOp } from "../../sema/builtin_index.ts";
import { pickProvider, variantOwnerTypeName } from "./decl_index.ts";
import { hasDiagAt } from "./post_inst.ts";
import { expandTypeParamConstraints, type ResolvedTraitBound } from "../../sema/bound_alias.ts";
import {
  type Block,
  type Expr,
  type ForIterMeta,
  type MatchExpr,
  type Param,
  type Pattern,
  type Stmt,
  type TypeExpr,
  type TypeName,
  NON_CHILD_KEYS,
  parseTupleFieldIndex,
  type Shell,
  type Coercion,
  type Inst,
  typeChildren,
} from "../../core/ast.ts";
import { identName, nomName, variantPathOf } from "../../sema/type_names.ts";
import { intLitValue, isAbstractAssocProj, isConcreteAssocProj } from "../../sema/type_subst.ts";
import { isStrongGc } from "../../core/gc_type.ts";
import { isBuiltinAssertCall } from "../../core/builtin_assert.ts";
import { canonicalTypeParts, evalConstTypeQuery, evalLayout, UnresolvedConstArgError } from "../../sema/type_id.ts";
import { isExclusiveViewType, isViewType, SPIN_GENERIC_PREDICATE_BIT, spinPredNameOfPattern, treeOnlyType, trivialCopyType } from "../../sema/predicates.ts";
import { probing, skip } from "../skip_audit.ts";
import { type SourceSpan } from "../../frontend/span.ts";
import {
  E0120,
  E0229,
  W0305,
  E0345,
  E0326,
  NULL_ARG_FIX,
  E0340,
  E0344,
  E0312,
  E0211,
  E0339,
  E0515,
  E0313,
  E0109,
  E0348,
  E0351,
  E0349,
  E0346,
  E0307,
  E0308,
  E0309,
  E0310,
  W0303,
  E0205,
  E0335,
  E0306,
  E0320,
  E0311,
  E0338,
  E0347,
  E0355,
  E0106,
} from "./codes.ts";
import {
  type CandSet,
  OPAQUE_SPAN,
  OPAQUE,
  NUMERIC_WANTS,
  BINARY_ARITH_BIT_OPS,
  builtinLacksOperator,
  ISIZE,
  typeHeadName,
  scalarOf,
  containsTypeParam,
  nameTy,
  BOOL,
  FLOATS,
  INT_RANGES,
  candHeadsOpt,
  INT_BYTES,
  intBytesOf,
  substTypeParams,
  BUILTIN_HOSTS,
  errorNamesOf,
  EXPR_KINDS,
  siteOf,
  lastSeg,
  I64,
  exprShellOf,
  isNeverTy,
} from "./type_utils.ts";
import { assocTraitLookup } from "./decl_index.ts";
import {
  diag,
  type Fence,
  effect,
  expandTypeAlias,
  okWant,
  hostNameOf,
  typeHostNameOf,
  resolveAssignTarget,
  knownName,
  modFnOf,
  variantOf,
  errReportedAt,
  spanWithin,
  checkFieldVisible,
  writeCtorInst,
  reportUndetInst,
  undetMaskOf,
  putCallParamModes,
  putCallCallee,
  writeCallInst,
  resolveTypeName,
  unknownTypeName,
  type DeclCheckCtx,
} from "./context.ts";
import { showType, lenValOf, tyHasOpaque, fillOpaque, stripOpaque, normalizeTy, commitTy, evalConstVal, evalConstBlockForCheck, checkConstPurity, isLiftableConstType } from "./ctfe.ts";
import {
  abstractBoundsOf,
  checkBuiltinSigBounds,
  checkErasureLeaf,
  checkRefCtorInnerBoxable,
  satisfiesOrd,
  hasUnresolvedTraitBound,
  hasUnresolvedTraitBoundInSet,
  satisfiesTrait,
  extractCandidateSets,
  satisfiesCandidateSet,
} from "./bounds.ts";
import {
  literalFamily,
  literalCompatCo,
  badLitCandidate,
  literalCompat,
  literalOnly,
  scalarLiteralOnly,
  literalValued,
  litFitsScalar,
  literalTyOf,
  interpTargetType,
  litRangeCheck,
  negLitRangeCheck,
} from "./literals.ts";
import {
  compatCo,
  noteCompat,
  compat,
  reportHeapUnbox,
  derefOf,
  valueOperand,
  nullableRetOf,
  checkErrorChannel,
  raiseSourceNames,
} from "./compat.ts";
import {
  type ShellContext,
  solveArrayLitInfer,
  solveBinaryOperandsInfer,
  solveRangeEndpointsInfer,
  solveShellValueJoin,
} from "./solver.ts";
import { instantiateSig, unaryOp, opCallOf, missingOpMsg, candOk } from "./operators.ts";
import {
  containsIterCall,
  sigOf,
  type SigResult,
  iterCallInfo,
  resolveImplicitIterMethod,
  nullArgTypeParamHint,
  memberTyOf,
  errorCmpHint,
  memCallKind,
  genericArityOf,
  resolveCalleeFnValue,
  typeNameCallee,
  userCallee,
  elemOf,
  placeCallType,
  lvalueType,
  mayBeIterable,
} from "./call_sig.ts";
import {
  synth,
  resolveExprType,
  collectArgInfers,
  SOLVER_EXPR_HOOKS,
  inferCtorFieldArg,
  inSettleExtent,
  settleOptChains,
  bindCond,
  assertSettled,
  probeType,
  closureBodyEnv,
  checkReturnExits,
  commitValueTy,
  bindPattern,
  catchBinderTy,
  blockDiverges,
} from "./synth.ts";
import { noteGenericFnValue, reportUnprovable, assertProvableOperand, fillExtOpaque, commitDiscardedTy } from "./unprovable.ts";
import {
  arenaBuiltinMethodSig,
  checkArenaComparison,
  checkArenaMutPlaceUse,
  isArenaRef,
  reportArenaDirectDeref,
  reportArenaDirectDerefWrite,
  reportArenaDirectFieldRead,
  reportArenaDirectFieldWrite,
  reportArenaDirectFor,
  reportArenaDirectIndex,
  reportArenaMutSliceDirectRead,
} from "../arena/index.ts";
import {
  checkGcComparison,
  checkGcNewExpr,
  checkNewRefOwnPayloadBoxable,
  gcShadowHintOfCall,
} from "../gc/index.ts";
import { probeInvariantCheck, probeGuard } from "./probe_guard.ts";
import { checkMethodOrAssocCall, checkFieldAccess } from "./member_access.ts";
import { checkPattern, checkPatternShape, checkConstruct, checkExhaustive, isRefutable, isNominal } from "./patterns.ts";

/** P-23 §2.3 第 5 条：区间「迭代」的 T: Int 约束（isize/usize 经 expandTypeAlias 展开入集） */
export const INT_SET: CandSet = new Map((BUILTIN_TYPE_SET_ALIASES["Int"] ?? []).map((n) => [n, { kind: "TypeName", path: [n], segArgs: [[]], span: OPAQUE_SPAN } as TypeExpr] as const));

/**
 * P-35 Q13（用户 Q1 裁定 A）：检测 `p.m(...)` 命中 `arena` 内建闭集且目标类型 `T` 存在同名方法，
 * 供 `E0346` / `E0345` 附加 `(*p).m(...)` 提示。
 */
const arenaShadowHintOfCall = (dc: DeclCheckCtx, e: Extract<Expr, { kind: "CallExpr" }>, env: ReadonlyMap<string, TypeExpr>): string => {
  if (e.callee.kind !== "FieldExpr") return "";
  const recvTy = expandTypeAlias(dc, synth(dc, e.callee.target, env));
  const hasInner = (innerTy: TypeExpr, mName: string): boolean =>
    pickProvider(dc.in.idx, { kind: "member", name: mName }, innerTy) !== null ||
    (innerTy.kind === "TypeName" && (dc.in.idx.methods.has(`${nomName(innerTy)}.${mName}`) || BUILTIN_METHODS.has(`${nomName(innerTy)}.${mName}`))) ||
    (innerTy.kind === "TypeSlice" && BUILTIN_METHODS.has(`${innerTy.mutable ? "mut []T" : "[]T"}.${mName}`));
  if (isArenaRef(recvTy) && arenaBuiltinMethodSig(dc, recvTy, e.callee.name, e.span) !== null) {
    const innerTy = expandTypeAlias(dc, recvTy.inner) ?? recvTy.inner;
    return hasInner(innerTy, e.callee.name)
      ? `；当前解析为 \`arena\` 内建方法，若需调用目标类型同名方法请写 \`(*p).${e.callee.name}(...)\``
      : "";
  }
  return gcShadowHintOfCall(dc, recvTy, e.callee.name, hasInner);
};

/**
 * P-28 附录 C `R1`：被丢弃的 `*e`（表达式语句、没有期望类型的块尾——函数体尾部、语句位 if / match 各臂的块尾）报 W0305：
 * 自动分号常把上一行被换行截断的乘法变成独立的前缀解引用语句。取值位置（初值、实参、有期望类型的块尾）的 `*e` 不是丢弃型，调用处不调这里
 */
export function warnDiscardedDeref(dc: DeclCheckCtx, x: Expr): void {
    if (x.kind === "UnaryExpr" && x.op === "*") {
      diag(dc, W0305, "丢弃型 `*e` 没有任何效果：多半是上一行末尾的二元乘法 `*` 被换行截断，或漏写了 `= rhs`", x.span);
  }
}

/**
 * 表达式是不是“围栏清单里对象的取值路径”（`v[i]`、`v.f`、`v.f[i].g`，括号在核心树里本就透明）：根是某个正在检查的围栏清单里的标识符，
 * 且它的绑定还是进入围栏时的那个（围栏内同名重绑定是另一个对象，不算）。是则返回该围栏、清单根名与 guard 锁住的路径
 * （根名之后、第一个下标之前的字段段：`s.f[i]` 锁 `s.f`，`v[i]` 锁 `v` 整体）。
 * 只认下标与字段路径；清单对象上的只读方法调用（next/05 §5.1 也提到）规范没有给出它的返回类型怎样变成 guard，不在此认，
 * 落到普通兼容判定（`borrow T` 位置收到裸值 → E0345，失败关闭），登记待裁定
 */
export function fenceRootInfo(dc: DeclCheckCtx, e0: Expr, env: ReadonlyMap<string, TypeExpr>): { fence: Fence; root: string; fields: string[] } | null {
  const fences = dc.state.ctx.fences;
  if (fences === undefined || fences.length === 0) return null;
  let e: Expr = e0;
  const chain: Expr[] = [];
  for (;;) {
      if (e.kind === "IndexExpr" || e.kind === "FieldExpr") { chain.push(e); e = e.target; }
    else break;
  }
  if (chain.length === 0 || e.kind !== "IdentExpr") return null;
  for (let i = fences.length - 1; i >= 0; i--) {
    const f = fences[i]!;
    if (!f.roots.has(e.name) || f.roots.get(e.name) !== env.get(e.name)) continue;
    const fields: string[] = [];
    for (let k = chain.length - 1; k >= 0; k--) {
      const n = chain[k]!;
        if (n.kind !== "FieldExpr") break;
      fields.push(n.name);
    }
    return { fence: f, root: e.name, fields };
  }
  return null;
}

/**
 * D338 后半段（设计卡 FC-9，变异锚点 M5）：检查下标宿主类型是否支持可写下标（`@operator("[]=")` 或内建可写宿主）。
 * 显式排除 `[]T`（`Slice` 仅声明 `index_place`）、`[N]T`、`Vec<T>`、`SlotBuf<T>` 与 `arena` 切片，防止误杀合法内建可写下标。
 */
function checkWritableIndexHost(dc: DeclCheckCtx, hostTy0: TypeExpr | null, span: SourceSpan): void {
  if (hostTy0 === null || hostTy0 === OPAQUE) return;
  const exp0 = expandTypeAlias(dc, hostTy0) ?? hostTy0;
  if (isArenaRef(exp0)) return;
  const bt =
    exp0.kind === "TypeRef" && (exp0.ctor === "heap" || exp0.ctor === "borrow" || isStrongGc(exp0))
      ? (expandTypeAlias(dc, exp0.inner) ?? exp0.inner)
      : exp0;
  if (bt.kind === "TypeSlice" || bt.kind === "TypeArray") return;
  if (bt.kind !== "TypeName") return;
  const tname = nomName(bt);
  if (tname === "<opaque>" || tname === "Self" || tname === "Vec" || tname === "SlotBuf" || tname === "InlineBuf") return;
  const sr = opCallOf(dc, bt, "[]=", 3, span);
  if (sr.k === "user" || sr.k === "declBad") return;
  if (sr.k === "missing") {
    diag(dc, E0339, missingOpMsg(dc, sr, "[]=", `类型 \`${tname}\` 未实现下标写入运算符 \`@operator("[]=")\`，不能经下标形成可写位置`), span);
    return;
  }
  if (sr.k === "builtin" && BUILTIN_HOSTS.has(tname) && lookupBuiltinOp(tname, "index_mut_place") === undefined) {
    diag(dc, E0339, `类型 \`${tname}\` 未实现下标写入运算符 \`@operator("[]=")\`，不能经下标形成可写位置`, span);
  }
}

/** 沿表达式投影链向上检查所有单元素下标宿主的可写下标资格（覆盖 `f(mut x[0])`、`x[0].mut_m()`、`mut dyn`、`fn[mut x[0]]` 等） */
function checkWritableIndexChain(dc: DeclCheckCtx, expr: Expr, env: ReadonlyMap<string, TypeExpr>, span: SourceSpan): void {
  let cur: Expr = expr;
  for (;;) {
    if (cur.kind === "FieldExpr" || cur.kind === "OptChainExpr") {
      cur = cur.target;
    } else if (cur.kind === "UnaryExpr" && cur.op === "*") {
      cur = cur.operand;
    } else if (cur.kind === "PropagateExpr") {
      cur = cur.inner;
    } else if (cur.kind === "IndexExpr") {
      const idxTy = synth(dc, cur.index, env);
      const isRangeIdx =
        (cur.index.kind === "BinaryExpr" && (cur.index.op === ".." || cur.index.op === "..=")) ||
        (idxTy?.kind === "TypeName" && (nomName(idxTy) === "Range" || nomName(idxTy) === "RangeInclusive"));
      if (!isRangeIdx) {
        const targetTy = synth(dc, cur.target, env) ?? resolveExprType(dc, cur.target, env, { allowFallback: true });
        checkWritableIndexHost(dc, targetTy, span);
      }
      cur = cur.target;
    } else {
      break;
    }
  }
}

/** 判定方法调用 `<target>.<name>(...)` 是否解析到 `mut self` 接收者 */
function methodIsMutSelf(dc: DeclCheckCtx, c: Extract<Expr, { kind: "FieldExpr" }>, env: ReadonlyMap<string, TypeExpr>): boolean {
  const bt0 = expandTypeAlias(dc, synth(dc, c.target, env) ?? resolveExprType(dc, c.target, env, { allowFallback: true }));
  if (bt0 === null) return false;
  const bt =
    bt0.kind === "TypeRef" && (bt0.ctor === "heap" || bt0.ctor === "borrow" || bt0.ctor === "arena" || isStrongGc(bt0))
      ? (expandTypeAlias(dc, bt0.inner) ?? bt0.inner)
      : bt0;
  if (bt.kind === "TypeDyn") {
    const tm = dc.in.idx.traits.get(nomName(bt.target))?.members.find((m) => m.kind === "FnDecl" && m.name === c.name);
    return tm !== undefined && tm.kind === "FnDecl" && tm.params[0]?.isSelf === true && tm.params[0]?.mode === "mut";
  }
  const sel = pickProvider(dc.in.idx, { kind: "member", name: c.name }, bt);
  if (sel !== null) {
    const sp = sel.prov.fn.params[0];
    return sp?.isSelf === true && sp.mode === "mut";
  }
  const rk =
    bt.kind === "TypeName"
      ? nomName(bt)
      : bt.kind === "TypeSlice"
        ? (bt.mutable ? "mut []T" : "[]T")
        : bt.kind === "TypeArray"
          ? "[N]T"
          : bt.kind === "TypeNullable"
            ? "T?"
            : null;
  if (rk === null) return false;
  const bm = BUILTIN_METHODS.get(`${rk}.${c.name}`);
  if (bm !== undefined) {
    const sp = bm.sig.params[0];
    return sp?.isSelf === true && sp.mode === "mut";
  }
  const m = dc.in.idx.methods.get(`${rk}.${c.name}`);
  if (m !== undefined) {
    const sp = m.params[0];
    return sp?.isSelf === true && sp.mode === "mut";
  }
  if (c.name === "write_str" || c.name === "write_char") {
    return satisfiesTrait(dc, bt0, "FmtWrite", dc.state.ctx.typeParams);
  }
  return false;
}

export function leafCompat(
  dc: DeclCheckCtx,
  want: TypeExpr | null,
  e: Expr,
  env: ReadonlyMap<string, TypeExpr>,
  where: string,
  preSig?: SigResult | null,
): void {
  if (want === null || want === OPAQUE) return;
  // P-23：含 iter fn 调用的值 E0349 已报（不是值），不再做兼容判定（S5b3-1：原来是各调用点的开关）
  if (containsIterCall(dc, e, env)) return;
    if (want.kind === "TypeName" && nomName(want) === "<opaque>") return;
    if (e.kind === "OwnExpr") { leafCompat(dc, want, e.inner, env, where); return; }
  // 壳不是叶子：经 check 进来的壳在 checkNode 里逐臂判；这里只会是调用实参循环里的壳（实参另由 check 判）
  if (exprShellOf(e) !== null) return;
  // R9-M5（next/01 §3.4）+ D341：泛型函数名（含模块限定 `mod.fn`）作值——按期望 fn 类型绑定类型实参并写注解（gen 据此补前导）
  if (e.kind === "IdentExpr" && !env.has(e.name)) {
    const gfd = dc.in.idx.fns.get(identName(e));
    if (gfd !== undefined && gfd.typeParams.length > 0) { noteGenericFnValue(dc, e, gfd, want, where); return; }
  }
  if (e.kind === "FieldExpr") {
    const gfd = modFnOf(dc, e);
    if (gfd !== null && gfd.typeParams.length > 0) { noteGenericFnValue(dc, e, gfd, want, where); return; }
  }
  // D338 后半段（设计卡 FC-9）：擦除为 `mut dyn Trait` 时，源位置链中只读下标宿主持 E0339 校验
  {
    const wExp = expandTypeAlias(dc, want);
    if (wExp !== null && wExp.kind === "TypeDyn" && wExp.mode === "mut") {
      checkWritableIndexChain(dc, e, env, e.span);
    }
  }
  const fam = literalFamily(e);
  if (fam !== null) {
    // S5b1-7：字面量位的兼容判定与转换链同一次判定（literalCompatCo，台账 T6）
    const cs = literalCompatCo(dc, want, fam);
    if (cs === null) {
      const shown = fam === "null" ? "null" : `${fam} 字面量`;
      // 台账 D86 / D137 ②：类型集约束形参 `T` 上，哪个候选不接受这个字面量要点名
      const bad = badLitCandidate(dc, want, fam);
        diag(dc, E0345, `${where}：\`${shown}\` 不能进入 \`${showType(dc, want)}\` 位置${bad !== null ? `（类型集约束 \`${showType(dc, want)}\` 的候选 \`${bad}\` 不接受）` : ""}`, e.span);
    } else if (cs.length > 0) {
      effect(() => { (e as { coerce?: readonly Coercion[] }).coerce = cs; });
    }
    return;
  }
  let act =
    e.kind === "CallExpr"
      ? null
      : e.kind === "InterpStringExpr" && e.slots.length > 0
        ? interpTargetType(dc, e, want)
        : synth(dc, e, env);
  if (act === null && e.kind === "BinaryExpr" && (e.op === ".." || e.op === "..=")) {
    act = resolveExprType(dc, e, env, { hint: okWant(dc, want), allowFallback: true });
  }
  // `rcheck` 围栏内取 guard（next/05 §5.1）：清单对象的下标 / 字段路径进 `borrow T` 位，产生运行期读借用——这是一条值到 guard 的转换，
  // 不是 `T` 与 `borrow T` 的类型相容（裸值进 guard 仍是 E0345）。围栏只产生读借用，写成 `borrow(mut) T` 报 E0326
  {
    const wg = expandTypeAlias(dc, want);
    const fr = wg?.kind === "TypeRef" && wg.ctor === "borrow" ? fenceRootInfo(dc, e, env) : null;
    if (wg?.kind === "TypeRef" && wg.ctor === "borrow" && fr !== null) {
        if (wg.params.includes("mut")) {
          diag(dc, E0326, `${where}：\`rcheck\` 围栏只产生读借用，不能写成 \`borrow(mut) ${showType(dc, wg.inner)}\`（普通对象的修改走静态 \`mut\`，next/05 §5.1）`, e.span);
        return;
      }
      if (act !== null) {
        const inner = expandTypeAlias(dc, wg.inner) ?? wg.inner;
        const cs = compatCo(dc, inner, act);
        if (noteCompat(dc, cs, e, inner, act, `${where}（围栏内取 guard）`)) {
          effect(() => { (e as { coerce?: readonly Coercion[] }).coerce = [...(cs ?? []), { kind: "RcheckGuard", to: wg, root: fr.root, fields: fr.fields }]; });
        }
        return;
      }
    }
  }
  // R5-M1：字面量容器按期望类型逐项下放——`[(1,true)]` 进 `[N](i32,bool)` 时 `1` 按 i32 定向，
  // 不再让未定向的 `(i64,bool)` 与期望元组做值级相容（字面量收窄仍由 checkRules 在各位校验）
  // D106：元组 / 数组字面量逐项下放按 `T ! E` 的 `T` 判；逐项各自记自己的转换，错误通道的提升（ResultLift）记在字面量节点自己身上
  const wantE1 = okWant(dc, want);
  const liftResult = (): void => {
    const top = expandTypeAlias(dc, want);
      if (top?.kind === "TypeResult") {
      effect(() => { (e as { coerce?: readonly Coercion[] }).coerce = [...((e as { coerce?: readonly Coercion[] }).coerce ?? []), { kind: "ResultLift", to: top }]; });
    }
    };
    if (wantE1?.kind === "TypeTuple" && e.kind === "TupleExpr" && e.items.length === wantE1.items.length) {
    for (const [i, it] of e.items.entries()) leafCompat(dc, wantE1.items[i]!, it, env, where);
    liftResult();
    return;
    }
  if (wantE1?.kind === "TypeArray" && e.kind === "ArrayLitExpr") {
    // S5b0：长度按编译期常量求值后比较（`[0x3]T`、`[N]T` 与 `[3]T` 同规，core/01 §1.4 第 2 条）
    const wantLen = lenValOf(dc, wantE1);
    if (wantLen !== null && BigInt(e.items.length) !== wantLen) {
        diag(dc, E0345, `${where}：\`[${e.items.length}]${showType(dc, wantE1.elem)}\` 不能进入 \`${showType(dc, wantE1)}\` 位置（元素个数不符）`, e.span);
      return;
    }
    for (const it of e.items) leafCompat(dc, wantE1.elem, it, env, where);
    liftResult();
    return;
  }
  // 泛型枚举的单元变体单趟按期望类型定型——`O.N` 在 `O<i32>`/`O<T>` 位取属主实参并直写 e.inst.ctor
  if (e.kind === "FieldExpr" && hostNameOf(dc, e.target) !== null) {
      const vi = dc.in.idx.variants.get(`${hostNameOf(dc, e.target)}.${e.name}`);
    const vTps = vi !== undefined && vi.owner.kind === "EnumDecl" ? vi.owner.typeParams : [];
    if (vi !== undefined && vTps.length > 0 && vi.variant.tuplePayload === null && vi.variant.recordPayload === null) {
      const ownerPat: TypeExpr = variantOwnerTypeName(
        vi,
        vTps.map((tp) => ({ kind: "TypeName", path: [tp.name], segArgs: [[]], span: e.span } as TypeExpr)),
        e.span,
      );
      const vInst = instantiateSig(dc, e.span, `${vi.ownerName}.${e.name}`, vTps, undefined, [], [], ownerPat, okWant(dc, want));
      const resolved = vInst.args;
      if (!reportUndetInst(dc, e, vInst.undet)) {
        writeCtorInst(e, resolved);
      }
      act = variantOwnerTypeName(vi, resolved, e.span);
    }
  }
  // 单趟调用表达式按期望类型定型——复用 checkNode 传入的 preSig，不再二次调用 sigOf；
  // 若直接从 leafCompat 实参循环进入（preSig === undefined），先执行 settleOptChains（D96）避免 ?. 未去糖
  if (e.kind === "CallExpr") {
    const computeSig = (): SigResult | null => {
      if (preSig !== undefined) return preSig;
      if (dc.state.settleCover !== null) {
        settleOptChains(dc, e, env);
        return sigOf(dc, e, env, okWant(dc, want), true);
      }
      return inSettleExtent(dc, () => {
        settleOptChains(dc, e, env);
        return sigOf(dc, e, env, okWant(dc, want), true);
      });
    };
    const sigE = computeSig();
    if (sigE?.overlappingProviders === true) return;
    if (sigE?.paramModes !== undefined) putCallParamModes(e, sigE.paramModes);
    if (sigE?.ret !== null && sigE?.ret !== undefined) {
      const retExp = expandTypeAlias(dc, sigE.ret) ?? sigE.ret;
      if (sigE.retHasUndet === true) {
        return;
      }
      act = retExp;
      if (!tyHasOpaque(act) && (e.ty === undefined || tyHasOpaque(e.ty))) {
        commitTy(dc, e, act);
      }
      // 期望优先推导下实参仍须按实例化形参校验（同 span 诊断经去重不级联）
      const arenaShadowHint = arenaShadowHintOfCall(dc, e, env);
      const diagLenBefore = dc.ledger.out.length;
      for (const [i, a] of e.args.entries()) {
        const p = sigE.params[i];
        if (p !== null && p !== undefined && iterCallInfo(dc, a.value, env) === null) {
          const nh = nullArgTypeParamHint(dc, e, a, i, p, env);
          if (nh !== null) {
              diag(dc, E0345, `${where} 的第 ${i + 1} 个实参：${nh}`, a.value.span, NULL_ARG_FIX);
            continue;
          }
            leafCompat(dc, p, a.value, env, `${where} 的第 ${i + 1} 个实参`);
        }
      }
      if (arenaShadowHint !== "") {
        for (let di = diagLenBefore; di < dc.ledger.out.length; di++) {
          const d = dc.ledger.out[di]!;
          if (d.code === E0345 && !d.message.includes(arenaShadowHint)) {
            dc.ledger.out[di] = { ...d, message: `${d.message}${arenaShadowHint}` };
          }
        }
      }
    }
  }
  // S2.1b-3：推不出默认拒绝（E0348）；外部成员归 external、门禁内归 gated、有真实错误诊断归 reported
  if (act === null) {
    // 设计卡 D299 + D305：不可调用与未窄化可空函数值统一由 checkRulesAt CallExpr 唯一入口报 E0345，此处不再重复判定或级联 E0348
    if (e.kind === "CallExpr") {
      const cf = resolveCalleeFnValue(dc, e.callee, env);
      if (cf.kind === "nullable_fn" || cf.kind === "not_callable") return;
      // P-23：iter fn 调用作被调宿主——E0349 已报，整链不再级联 E0348
      if (e.callee.kind === "FieldExpr" && iterCallInfo(dc, e.callee.target, env) !== null) return;
    }
    reportUnprovable(dc, want, e, env, where);
    return;
  }
  // R4-B1：枚举构造对期望类型——裸 `O`（`O.N`、未推出实参的构造）在 `O<i64>` 位按 `O<i64>` 定型
  const wantE = okWant(dc, want); // D106：枚举构造按 `T ! E` 的 `T` 补属主实参，错误通道的提升由下面的 compatCo(want, …) 记
  if (act.kind === "TypeName" && wantE?.kind === "TypeName"
    && nomName(act) === nomName(wantE) && wantE.segArgs.some((s) => s.length > 0)) {
    if (dc.in.idx.enums.has(nomName(act)) && act.segArgs.every((s) => s.length === 0)) {
      act = wantE;
      } else if (
      e.kind === "ConstructExpr" && e.head.kind === "RecordHead" &&
      e.head.type.segArgs.every((s) => s.length === 0)
    ) {
      // R4-B2：构造头实参推导优先期望类型——裸头 `B { v: 1 }`/`O.S { … }` 进实例化位按期望实参定型
      // （字段初值另经 checkRules 按 want 代换验证；头显式写出的实参不覆盖）
      const hp = e.head.type;
      const hvp = variantPathOf(hp);
      const headOwner = hvp.owner ?? nomName(hp);
      const declOk = hvp.owner !== null ? variantOf(dc, hp) !== null : dc.in.idx.structs.has(nomName(hp));
      if (headOwner === nomName(wantE) && declOk) act = wantE;
    }
  }
  // S2.1b-4 第 2 步（台账 D44）：占位（OPAQUE）在进入兼容判定之前按期望类型实例化完——`Vec.new()` 进 `Vec<Elem>` 位就是
  // `Vec<Elem>`，不带着占位走到 `typeSame`；期望类型本身也含占位的（`nv(Vec.new())`）留到下面的 `reportUnprovable`
  const actInst = tyHasOpaque(act) && !tyHasOpaque(want) ? fillOpaque(dc, act, want) : act;
  // 实例化后仍含占位（期望类型也定不下，如 `nv(Vec.new())`、`Vec.new()` 进 `[]Elem` 位）：占位名不再走到 `compat` / `typeSame`。
  // 先按“占位处留空的类型头”判外形：外形已不兼容仍报 E0345（`val s: i64 = Vec.new()`）；外形兼容、只差占位未定，
  // 类型推不出一律拒绝（core/01 §1.4 第 5 条）
  if (tyHasOpaque(actInst)) {
    const bare = stripOpaque(actInst);
    if (bare !== null && compatCo(dc, want, bare) === null) diag(dc, E0345, `${where}：\`${showType(dc, actInst)}\` 不能进入 \`${showType(dc, want)}\` 位置`, e.span);
    else reportUnprovable(dc, want, e, env, where);
    return;
  }
  // S5b1-9：擦除校验（E0203、E0512、E0515）在叶子上做
  checkErasureLeaf(dc, want, e, actInst);
  // S5b1-7：叶子的兼容判定与转换链是同一次判定（compatCo，台账 T6）
  if (!noteCompat(dc, compatCo(dc, want, actInst), e, want, act, where)) return;
  // S5e（台账 D37）：期望类型下传到泛型构造的类型实参，叶子的 `ty` 不含 OPAQUE（占位在上面已实例化完，此处 `actInst` 不含 OPAQUE）
  if (tyHasOpaque(act)) commitTy(dc, e, actInst);
}

/** 切片 C-2：二元运算操作数统一由 solver.ts 单一会话求解 */
function resolveBinaryOperands(
  dc: DeclCheckCtx,
  e: Extract<Expr, { kind: "BinaryExpr" }>,
  expected: TypeExpr | null,
  env: ReadonlyMap<string, TypeExpr>,
): { lt0: TypeExpr | null; ltC: TypeExpr | null; rtC: TypeExpr | null; lt1: TypeExpr | null; rt1: TypeExpr | null } {
  return solveBinaryOperandsInfer(dc, e, expected, env, SOLVER_EXPR_HOOKS);
}

/** G-41（Q3 结构方案）：判断同一精确 span 上是否已有非警告级错误，避免重复叠报 */
function errAtExactSpan(dc: DeclCheckCtx, span: SourceSpan): boolean {
  return dc.ledger.out.some(
    (d) =>
      !d.code.startsWith("W") &&
      d.span.file === span.file &&
      d.span.startLine === span.startLine &&
      d.span.startCol === span.startCol &&
      d.span.endLine === span.endLine &&
      d.span.endCol === span.endCol,
  );
}

/** G-41（设计卡 §3.1 + Q3 失败关闭归责 C1/S2）：元组 / 数组字面量规则检查（独立成函，保持 checkRulesAt 栈帧紧凑） */
function checkLitContainer(
  dc: DeclCheckCtx,
  e: Extract<Expr, { kind: "TupleExpr" | "ArrayLitExpr" }>,
  expected: TypeExpr | null,
  env: Map<string, TypeExpr>,
): void {
  const shaped = expected !== null &&
    ((e.kind === "TupleExpr" && expected.kind === "TypeTuple" && expected.items.length === e.items.length) ||
      (e.kind === "ArrayLitExpr" && expected.kind === "TypeArray"));
  if (e.kind === "ArrayLitExpr" && e.items.length === 0) {
    if (expected === null) {
      diag(dc, E0312, `空数组字面量 \`[]\` 没有任何类型约束`, e.span);
      return;
    }
    const emptyEff = shaped ? expected : resolveExprType(dc, e, env, { hint: expected, allowFallback: true });
    commitValueTy(dc, e, emptyEff, env);
    return;
  }
  const eff = shaped
    ? expected
    : e.kind === "ArrayLitExpr"
      ? solveArrayLitInfer(dc, e, expected, env, SOLVER_EXPR_HOOKS)
      : resolveExprType(dc, e, env, { hint: expected, allowFallback: true });
  commitValueTy(dc, e, eff, env);
  if (
    expected !== null &&
    expected !== OPAQUE &&
    !(expected.kind === "TypeName" && nomName(expected) === "<opaque>") &&
    eff !== null &&
    !shaped &&
    !compat(dc, expected, eff) &&
    !errAtExactSpan(dc, e.span)
  ) {
    diag(dc, E0345, `\`${showType(dc, eff)}\` 不能进入 \`${showType(dc, expected)}\` 位置`, e.span);
  }
  const wants: readonly (TypeExpr | null)[] = eff !== null
    ? (eff.kind === "TypeTuple" ? eff.items.map((t) => t as TypeExpr | null) : e.items.map(() => elemOf(dc, eff)))
    : expected === null
      ? e.items.map(() => null)
      : expected.kind === "TypeTuple"
        ? expected.items.map((t) => t as TypeExpr | null)
        : e.items.map(() => elemOf(dc, expected) ?? OPAQUE);
  for (const [i, it] of e.items.entries()) {
    const w = expected === null ? (wants[i] ?? null) : (wants[i] ?? OPAQUE);
    if (w !== null && w !== OPAQUE && !(w.kind === "TypeName" && nomName(w) === "<opaque>")) {
      checkNode(dc, it, w, env, e.kind === "TupleExpr" ? "元组分量" : "数组元素");
    } else {
      checkRules(dc, it, w, env);
    }
    if (!probing() && it.ty === undefined) fillExtOpaque(dc, it, env);
  }
}

export const BIN_ARITH: ReadonlySet<string> = new Set(["+", "-", "*", "/", "%", "&", "|", "^", "==", "!=", "<", "<=", ">", ">="]);

/** 设计卡 FC-5：基于 instantiateSig 返回的 undet 掩码判定调用返回类型是否引用未定形参（不按名字猜测，同名形参安全） */
const isUndetCall = (dc: DeclCheckCtx, x: Expr, env: ReadonlyMap<string, TypeExpr>): boolean =>
  x.kind === "CallExpr" && sigOf(dc, x, env)?.retHasUndet === true;

export function checkBinaryCompat(dc: DeclCheckCtx, 
  e: Extract<Expr, { kind: "BinaryExpr" }>,
  lt: TypeExpr | null,
  rt: TypeExpr | null,
  env: ReadonlyMap<string, TypeExpr>,
): "badLit" | "badNull" | null {
  // `&&` / `||` 的操作数是条件位，在 checkRules 里经 check（去向 bool）判，这里不再重复
  if (e.op === "&&" || e.op === "||") return null;
  if (!BIN_ARITH.has(e.op)) return null;
  // 台账 D204 + G-41（next/01 §1.2 第 1 条第三类）：容器字面量（元组/数组/嵌套）左操作数
  // 不支持内建算术/位运算时，交由 BinaryExpr 的 builtinLacksOperator 唯一报 E0339，不再按 badLitOperand 报 E0345
  const ltExp0 = lt === null ? null : (expandTypeAlias(dc, lt) ?? lt);
  if (BINARY_ARITH_BIT_OPS.has(e.op) && ltExp0 !== null && (ltExp0.kind === "TypeTuple" || ltExp0.kind === "TypeArray") && builtinLacksOperator(ltExp0, e.op)) return null;
  const opSupportedBy = (t: TypeExpr): boolean => {
      if (t.kind !== "TypeName") return false;
    const nm = nomName(t);
    return NUMERIC_WANTS.has(nm) || (nm === "bool" && (e.op === "&" || e.op === "|" || e.op === "^")) || (nm === "String" && e.op === "+");
  };
  const typedByOther = (x: Expr): boolean => {
      if (x.kind !== "LiteralExpr") return false;
    const o = expandTypeAlias(dc, x === e.left ? rt : lt);
    return o !== null && o !== undefined && opSupportedBy(o) && literalCompat(dc, o, x.litKind);
  };
  const badLitOperand = (x: Expr): TypeExpr | null => {
    if (e.op === "==" || e.op === "!=") return null;
    if (!literalOnly(x, dc)) return null;
    if (typedByOther(x)) return null;
      if (x.kind === "NullExpr") return { kind: "TypeName", path: ["null"], segArgs: [[]], span: x.span } as TypeName;
    // 台账 D164（next/01 §1.2）：有序比较（< / <= / > / >=）由 satisfiesTrait(..., "Ord") 统一判定，不限于数值类型
    if (!BINARY_ARITH_BIT_OPS.has(e.op)) return null;
    const nt = resolveExprType(dc, x, env, { allowFallback: true });
    if (nt === null) return null;
    // 复验：容器字面量（数组/元组）与 bool/str/char 都不是数值操作数
      if (nt.kind !== "TypeName") return nt;
    const nm = nomName(nt);
    if (NUMERIC_WANTS.has(nm)) return null;
    if (nm === "bool" && (e.op === "&" || e.op === "|" || e.op === "^")) return null;
    return nt;
  };
  const bad = badLitOperand(e.left) ?? badLitOperand(e.right);
  if (bad !== null) {
      diag(dc, E0345, `\`${e.op}\` 的操作数须为数值类型，实得 \`${showType(dc, bad)}\``, e.span);
    return bad.kind === "TypeName" && nomName(bad) === "null" ? "badNull" : "badLit";
  }
  // 字面量侧经统一入口补位（`s & 3`、`1 + true` 不能再静默）；另一侧已有确定类型时，未定泛型调用侧借对侧作期望试探（如 `sp == SlotPut.Placed(0)`）
  const leftUndetCall = isUndetCall(dc, e.left, env);
  const rightUndetCall = isUndetCall(dc, e.right, env);
  const peerCallTy = (x: Expr, cur: TypeExpr | null, peer: TypeExpr | null, isUndet: boolean, peerUndet: boolean): TypeExpr | null => {
    if (x.kind !== "CallExpr" || peer === null || peerUndet || tyHasOpaque(peer)) return isUndet ? null : cur;
    if (cur !== null && !isUndet && !tyHasOpaque(cur)) return cur;
    const sg = sigOf(dc, x, env, peer);
    if (sg === null || sg.ret === null || sg.retHasUndet === true) return null;
    return expandTypeAlias(dc, sg.ret) ?? sg.ret;
  };
  const ltBase = leftUndetCall ? null : (lt ?? resolveExprType(dc, e.left, env, { allowFallback: true }));
  const rtBase = rightUndetCall ? null : (rt ?? resolveExprType(dc, e.right, env, { allowFallback: true }));
  const ltF = peerCallTy(e.left, ltBase, rtBase, leftUndetCall, rightUndetCall);
  const rtF = peerCallTy(e.right, rtBase, ltBase, rightUndetCall, leftUndetCall);
  // 二次复验 R-B3/R-B4：两侧操作数都须可证——`v.foo + n`、`if c { } else { 1 }` 不能取已知一侧放行；
  // 未定泛型调用由后续 checkRules 经 reportUndetInst 精准报 E0345，此处不抢先报 E0348
  if (ltF === null && !leftUndetCall) assertProvableOperand(dc, e.left, env, `\`${e.op}\` 左操作数`);
  if (rtF === null && !rightUndetCall) assertProvableOperand(dc, e.right, env, `\`${e.op}\` 右操作数`);
  if (ltF === null || rtF === null) return null;
  // R5-B7（P-22 §4 第 12 项收窄）：fn 值不是可运算/可比较操作数——函数名参与算术或比较一律拒（基线 illtyped `fn cmp int`）
    if (ltF.kind === "TypeFn" || rtF.kind === "TypeFn") {
    const fnSide = ltF.kind === "TypeFn" ? ltF : rtF;
      diag(dc, E0345, `\`${e.op}\` 的操作数不能是函数值（实得 \`${showType(dc, fnSide)}\`）`, e.span);
    return null;
  }
  // 用户算符已在调用本函数之前由 opCallOf 分流（设计卡 §3.5），这里只判内建算符
    if (ltF.kind === "TypeName" && dc.state.ctx.typeParams.has(nomName(ltF))) return null; // T 的算符按 bound 签名（E0339 路径）
  // 台账 D204：左操作数是内建不开放该算符的类型时，E0339 是唯一报点（BinaryExpr 的 builtinLacksOperator 分支），不再叠报“两侧类型没有公共拓宽类型”；
  // 结果类型的失败关闭定型见 synth 的 BinaryExpr（同一判定，OPAQUE）
  if (BINARY_ARITH_BIT_OPS.has(e.op) && builtinLacksOperator(expandTypeAlias(dc, ltF) ?? ltF, e.op)) return null;
  // P-31（退役 T11）：算术 / 位算符的右操作数是内建非数值类型或类型构造器（`i64 + i64?`、`i64 + dyn Tr`）：`compat` 会把 `i64` 拓宽进 `i64?` 放行，算符不接受。
  // 左操作数已被 E0339 拦下的（`Vec + Vec`）不叠报
  const rtFx = expandTypeAlias(dc, rtF) ?? rtF;
  if (BINARY_ARITH_BIT_OPS.has(e.op) && !builtinLacksOperator(expandTypeAlias(dc, ltF) ?? ltF, e.op) && builtinLacksOperator(rtFx, e.op) && rtFx.kind !== "TypeName") {
      diag(dc, E0345, `\`${e.op}\` 的右操作数须为数值类型，实得 \`${showType(dc, rtFx)}\``, e.span);
    return null;
  }
  if (compat(dc, ltF, rtF) || compat(dc, rtF, ltF)) return null;
  // 标量字面量侧按对方类型定向（设计卡 P4 / FC-R4A-7：复用 extentMemo.litFlags 位掩码 O(1) 判定）
  if (literalOnly(e.left, dc) && litFitsScalar(dc, e.left, rtF)) return null;
  if (literalOnly(e.right, dc) && litFitsScalar(dc, e.right, ltF)) return null;
    diag(dc, E0345, `\`${e.op}\` 两侧类型 \`${showType(dc, ltF)}\` 与 \`${showType(dc, rtF)}\` 没有公共无损拓宽类型`, e.span);
  return null;
}

/** S2.1b-3 复验 B2 + 二次复验 R-M1：下标位置的统一检查——P-22 §4 裁定 3 选 A（2026-11-03 补充裁定）：按兼容位判定，值须兼容 `isize`（64 位放行 i64、i8–i32；无符号整型写 `.as<isize>()`）；字面量按 isize 定向 */
export function checkIndexExpr(dc: DeclCheckCtx, ix: Expr, env: Map<string, TypeExpr>): void {
  // S5b1-5（第 12 类值位置）：分支形下标走 check——壳下推 compat + checkRules（S5b2：经通用壳拆解判定，含 `??`）
  if (exprShellOf(ix) !== null) {
    check(dc, ix, ISIZE, env, "下标表达式");
    return;
  }
  checkRules(dc, ix, ISIZE, env);
  const ixU = ix;
  // `a[x..y]` 字面区间：逐端点判兼容 isize；纯字面量端点已由 checkRules 定向到 isize，不重复判
    if (ixU.kind === "BinaryExpr" && (ixU.op === ".." || ixU.op === "..=")) {
    for (const ep of [ixU.left, ixU.right]) {
      if (literalOnly(ep)) continue;
      const et = expandTypeAlias(dc, synth(dc, ep, env));
      if (et === null || et === undefined) { reportUnprovable(dc, ISIZE, ep, env, "区间下标端点"); continue; }
      const cs = compatCo(dc, ISIZE, et);
      if (cs === null) {
          diag(dc, E0345, `区间下标端点：\`${showType(dc, et)}\` 不能作为下标端点（须兼容 \`isize\`，无符号整型写 \`.as<isize>()\`）`, ep.span);
      } else reportHeapUnbox(dc, cs, ep, ISIZE, et, "区间下标端点");
    }
    return;
  }
  if (literalValued(ixU)) {
    // 全字面量式：checkRules 定向为权威（含 32 位 isize == i32 定型），结果形须兼容 isize（`a[true && true]` → bool 拒——二次复验 R-B3）
    const nt = ixU.ty ?? resolveExprType(dc, ixU, env, { allowFallback: true });
    if (nt !== null && nt.kind === "TypeName" && (nomName(nt) === "Range" || nomName(nt) === "RangeInclusive")) return;
    if (nt !== null && !compat(dc, ISIZE, nt)) {
        diag(dc, E0345, `下标表达式：\`${showType(dc, nt)}\` 不能作为下标（须兼容 \`isize\`，无符号整型写 \`.as<isize>()\`）`, ix.span);
    }
    return;
  }
  const ixTy = expandTypeAlias(dc, synth(dc, ix, env));
  // 二次复验 R-B3：下标推不出不能静默，走归因/E0348 收口
  if (ixTy === null || ixTy === undefined) { reportUnprovable(dc, ISIZE, ix, env, "下标表达式"); return; }
  if (ixTy.kind === "TypeName" && (nomName(ixTy) === "Range" || nomName(ixTy) === "RangeInclusive")) {
    const ep0 = ixTy.segArgs[ixTy.segArgs.length - 1]?.[0];
    const ep = ep0 !== undefined ? expandTypeAlias(dc, ep0) : null;
    if (ep !== null && ep !== undefined && !compat(dc, ISIZE, ep)) {
        diag(dc, E0345, `区间下标端点：\`${showType(dc, ep)}\` 不能作为下标端点（须兼容 \`isize\`）`, ix.span);
    }
    return;
  }
  // 下标是 `isize` 位置的值：`heap T` 下标与其他值位置同判（E0216，台账 D101；用户 `[]` 算符的下标走 check，同一规则）
  const ics = compatCo(dc, ISIZE, ixTy);
  if (ics === null) {
      diag(dc, E0345, `下标表达式：\`${showType(dc, ixTy)}\` 不能作为下标（须兼容 \`isize\`，无符号整型写 \`.as<isize>()\`）`, ix.span);
  } else {
    reportHeapUnbox(dc, ics, ix, ISIZE, ixTy, "下标表达式");
    if (ics.some((c) => c.kind === "HeapUnbox")) effect(() => { (ix as { coerce?: readonly Coercion[] }).coerce = ics; });
  }
}

function checkNewExprRules(
  dc: DeclCheckCtx,
  e: Extract<Expr, { kind: "NewExpr" }>,
  expected: TypeExpr | null,
  env: Map<string, TypeExpr>,
): void {
  if (e.head.recovery || e.head.ctor === "borrow" || e.head.ctor === "raw") {
    diag(dc, E0307, `\`new ${e.head.ctor}\` 不是可构造头`, e.head.span);
  }
  // S2.1：`new(...)` 选项白名单（E0308）——当前只有 shared 头接受 level: u16（next/02 §6.4）
  for (const o of e.options) {
    if (e.head.ctor === "shared" && o.name === "level") {
      // S5b1-5（第 9 类值位置）：new 选项值走 check——u16 位
      check(dc, o.value, { kind: "TypeName", path: ["u16"], segArgs: [[]], span: o.span } as TypeName, env, "`new` 选项 level");
    } else {
      diag(dc, E0308, `\`new(...)\` 的选项 \`${o.name}\` 不被 \`${e.head.ctor}\` 头接受（当前只有 shared 接受 \`level\`）`, o.span);
    }
  }
  // S2.1：`new stack` 契约（next/07 §2 第 5 条）：操作数形态 E0309、元素平凡性 E0310、定长警告 W0303
  if (e.head.ctor === "stack") {
    const op = e.operand;
    if (op.kind !== "ConstructExpr" || op.head.kind !== "ArrayHead" || op.init.kind !== "FillInit") {
      diag(dc, E0309, `\`new stack\` 的唯一合法操作数是 \`[n]T { fill: v }\``, op.span);
    } else {
      const elem = op.head.elem;
      const plainIx = { ...dc.in.predIx, typeParams: dc.state.ctx.typeParams };
      if (!(trivialCopyType(plainIx, elem) === "yes" && isViewType(plainIx, elem) === "no")) {
        diag(dc, E0310, `\`new stack\` 元素类型 \`${showType(dc, elem)}\` 需要析构或含视图`, op.head.span);
      }
      // 验收 B1：长度须为 isize（用户裁定 2026-11-02；64 位上 i64 等价放行，
      // u8 / u64 / f64 / bool / str 均报 E0345）
      leafCompat(dc, ISIZE, op.head.len, env, "`new stack` 的长度");
      const lenIsConst =
        (op.head.len.kind === "LiteralExpr" && op.head.len.litKind === "int") ||
        (op.head.len.kind === "TypeQueryExpr" &&
          evalConstTypeQuery(op.head.len, dc.in.idx.typeQueryContext, new Set(dc.state.ctx.typeParams.keys())) !== null) ||
        // 验收 Minor4：`const N: isize` 泛型形参是编译期常量
        (op.head.len.kind === "IdentExpr" && dc.state.ctx.constParams.has(op.head.len.name)) ||
        ((): boolean => {
          const cv = evalConstVal(dc, op.head.len, ISIZE, new Set(), dc.state.ctx.constParams, false);
          return cv !== null && cv.kind === "int";
        })();
      if (lenIsConst) {
        diag(dc, W0303, `\`new stack\` 的长度是编译期常量，改写 \`var buf = [n]T { fill: v }\``, op.head.len.span);
      }
    }
  }
  // S1.3：heap fn 擦除入口——借用/mut 捕获不得进入堆闭包（§4.3 heap fn 行 R）
  // `new heap (fn[k]() => k)` 与不加括号同样检查捕获（D12：括号只决定优先级，不改变判定，next/00 §2 括号透明）
  if (e.head.ctor === "heap" && e.operand.kind === "ClosureExpr") {
    for (const c of e.operand.captures) {
      if (c.mode !== "own" && c.mode !== "copy") {
        diag(dc, E0205, `\`new heap fn\` 的捕获 \`${c.name}\` 是借用捕获；堆闭包只允许 own/copy 捕获`, c.span);
      }
    }
  }
  // 设计卡 FC-11（关闭 D282）：先将外层剥去 ! E / ? 后的同域非 dyn 内层期望下推给操作数并单趟提交操作数 ty 与 inst
  const expRef: TypeExpr | null = (() => {
    if (expected === null || expected === OPAQUE) return null;
    let w: TypeExpr | null = expandTypeAlias(dc, expected) ?? expected;
    if (w.kind === "TypeResult") w = expandTypeAlias(dc, w.ok) ?? w.ok;
    if (w !== null && w.kind === "TypeNullable") w = expandTypeAlias(dc, w.inner) ?? w.inner;
    return w;
  })();
  const innerWant =
    e.head.ctor !== "stack" && expRef?.kind === "TypeRef" && expRef.ctor === e.head.ctor && expRef.inner.kind !== "TypeDyn"
      ? expRef.inner
      : null;
  const prevInNew = dc.state.newStackOperand;
  // B5：仅 `new stack` 的最外层数组头允许动态长度（next/07 §2 第 5 条）
  dc.state.newStackOperand = e.head.ctor === "stack" ? e.operand : null;
  // 覆盖不变式：`new stack` 的操作数 `[n]T { fill: v }` 定型为长度由 `n` 给出的 `[n]T`
  if (e.head.ctor === "stack" && e.operand.kind === "ConstructExpr" && e.operand.head.kind === "ArrayHead") {
    const h = e.operand.head;
    commitTy(dc, e.operand, { kind: "TypeArray", len: "", lenExpr: h.len, elem: h.elem, span: e.operand.span } as TypeExpr);
  }
  // 兼容判定在 `new` 节点上对 `heap T` 等做；操作数按 `innerWant` 单趟定型并落盘 ty / inst
  const opnd = e.operand.kind === "OwnExpr" ? e.operand.inner : e.operand;
  const hadConcreteOpndTy = opnd.ty !== undefined && !tyHasOpaque(opnd.ty);
  if (e.operand.kind === "OwnExpr") {
    const ownInner = e.operand.inner;
    checkRules(dc, ownInner, innerWant, env);
    effect(() => { const t = ownInner.ty; if (t !== undefined) (e.operand as { ty?: TypeExpr }).ty = t; });
  } else {
    checkRules(dc, e.operand, innerWant, env);
  }
  dc.state.newStackOperand = prevInNew;

  // 设计卡 FC-R4A-5：NewExpr 是 synthRaw 唯一读取子节点 .ty 的位置；操作数由未定/占位转为具体时，清空旧记忆防读陈旧占位
  if (!hadConcreteOpndTy && opnd.ty !== undefined && !tyHasOpaque(opnd.ty)) {
    dc.state.synthMemo?.clear();
    dc.state.extentMemo?.binInfer.clear();
    dc.state.extentMemo?.probeRef.clear();
  }

  const opTy = opnd.ty !== undefined && !tyHasOpaque(opnd.ty) ? opnd.ty : synth(dc, opnd, env);
  if (e.operand.kind === "OwnExpr" && opTy !== null && !tyHasOpaque(opTy) && (e.operand.ty === undefined || tyHasOpaque(e.operand.ty))) {
    commitTy(dc, e.operand, opTy);
  }

  // next/05 §5.3（非树宿主）：句柄载荷须 ¬TreeOnly，报 E0335
  if (e.head.ctor === "handle") {
    if (opTy !== null && treeOnlyType(dc.in.predIx, opTy) === "yes" && !hasDiagAt(dc, E0335, e.span, true)) {
      diag(dc, E0335, `\`${showType(dc, opTy)}\` 含 \`TreeOnly\` 值（guard 等），不能作句柄载荷（句柄表不是树形存储，next/05 §5.3）`, e.span);
    }
  }
  if (e.head.ctor === "arena" && e.head.arena !== null) {
    const aTy = expandTypeAlias(dc, env.get(e.head.arena) ?? null);
    if (aTy !== null && !(aTy.kind === "TypeName" && nomName(aTy) === "BumpArena")) {
      diag(dc, E0345, `\`new arena(${e.head.arena})\` 的域参数须为 \`BumpArena\`，实得 \`${showType(dc, aTy)}\``, e.head.span);
    }
  }
  if (e.head.ctor === "heap") {
    if (opTy !== null && opTy.kind === "TypeRef" && opTy.ctor === "heap") {
      diag(dc, E0306, `\`new heap${e.operand.kind === "OwnExpr" ? " own" : ""}\` 的操作数已是 \`heap T\`（冗余装箱）`, e.span);
    }
  }
  // S2.4-1 Q10 + E0335：`new gc` 载荷 TreeOnly 与 `new gc fn[...]` 捕获检查
  if (e.head.ctor === "gc") {
    const ptGc = e.operand.kind === "ClosureExpr" ? null : opTy;
    checkGcNewExpr(dc, e, ptGc, env, (x) => (x === opnd && opTy !== null ? opTy : synth(dc, x, env)));
  }
  // P-33 + Q11：`new heap / handle / gc / arena` Boxable 检查
  if (
    (e.head.ctor === "heap" || e.head.ctor === "handle" || e.head.ctor === "gc" || e.head.ctor === "arena") &&
    e.operand.kind !== "ClosureExpr"
  ) {
    if (opTy !== null) {
      if (!checkNewRefOwnPayloadBoxable(dc, e.head.ctor, e.operand.kind === "OwnExpr", opTy, e.span)) {
        if (!(expRef?.kind === "TypeRef" && expRef.inner.kind === "TypeDyn")) {
          checkRefCtorInnerBoxable(dc, e.head.ctor, opTy, e.span, dc.state.ctx.typeParams, dc.state.ctx.typeParamSets, true);
        }
      }
    }
  }
}

/**
 * 逐点规则检查的入口，本体是 `checkRulesAt`。调用 / 下标 / 可选链节点一定是值（不会是被调者或模块路径宿主），所以不论从哪里
 * 进来都在这里补覆盖；标识符和字段访问可能是静态被调者或模块路径的前缀，只在 `check`（值位的唯一入口）补。
 */
type CheckWorkItem =
  | {
      readonly kind: "rules";
      readonly e: Expr;
      readonly expected0: TypeExpr | null;
      readonly env: Map<string, TypeExpr>;
      readonly discarded: boolean;
      readonly preSig?: SigResult | null;
    }
  | {
      readonly kind: "check";
      readonly e: Expr;
      readonly want: TypeExpr | null;
      readonly env: Map<string, TypeExpr>;
      readonly where: string;
      readonly discarded: boolean;
      readonly wrapPending: boolean;
    }
  | { readonly kind: "post"; readonly run: () => void };

function runCheckStack(dc: DeclCheckCtx, initial: CheckWorkItem[]): void {
  const stack = initial;
  const savedPendings: (({ msg: string; span: SourceSpan }[]) | null)[] = [];
  try {
    while (stack.length > 0) {
      const item = stack.pop()!;
      if (item.kind === "post") {
        item.run();
        continue;
      }
      if (item.kind === "check") {
        const { e, want, env, where, discarded, wrapPending } = item;
        if (wrapPending) {
          if (probeInvariantCheck.on && !probing()) {
            probeGuard(dc, e, () => checkNode(dc, e, want, new Map(env), where, discarded));
          }
          savedPendings.push(dc.state.pendingUnprovable);
          const pending: { msg: string; span: SourceSpan }[] = [];
          dc.state.pendingUnprovable = pending;
          stack.push({
            kind: "post",
            run: () => {
              dc.state.pendingUnprovable = savedPendings.pop()!;
              fillExtOpaque(dc, e, env);
              for (const p of pending) {
                if (errReportedAt(dc, p.span)) skip("E0348", "reported", siteOf(p.span));
                else diag(dc, E0348, p.msg, p.span);
              }
            },
          });
        }
        checkNodeStep(dc, e, want, env, where, discarded, stack);
        continue;
      }
      const { e, expected0, env, discarded, preSig } = item;
      settleOptChains(dc, e, env); // D96：规则检查入口（表达式语句等不经 check 的位置从这里进）
      if (e.kind === "CallExpr" || e.kind === "IndexExpr" || e.kind === "OptChainExpr") {
        stack.push({ kind: "post", run: () => fillExtOpaque(dc, e, env) });
      }
      if (e.kind === "BinaryExpr" && exprShellOf(e) === null) {
        checkBinaryExprRules(dc, e, okWant(dc, expected0), env, stack);
      } else {
        checkRulesAt(dc, e, expected0, env, discarded, preSig, stack);
      }
    }
  } finally {
    if (savedPendings.length > 0) dc.state.pendingUnprovable = savedPendings[0]!;
  }
}

function scheduleRules(
  dc: DeclCheckCtx,
  stack: CheckWorkItem[] | undefined,
  e: Expr,
  expected0: TypeExpr | null,
  env: Map<string, TypeExpr>,
  discarded = false,
  preSig?: SigResult | null,
): void {
  if (stack !== undefined) {
    stack.push({ kind: "rules", e, expected0, env, discarded, preSig });
  } else {
    checkRules(dc, e, expected0, env, discarded, preSig);
  }
}

/** 二元表达式规则检查（设计卡 §3.6 D139：通过显式堆工作栈压入左右操作数与后置校验，JS 调用栈深度恒为 O(1)） */
function checkBinaryExprRules(
  dc: DeclCheckCtx,
  e: Extract<Expr, { kind: "BinaryExpr" }>,
  expected: TypeExpr | null,
  env: Map<string, TypeExpr>,
  workStack?: CheckWorkItem[],
): void {
  if (e.op === ".." || e.op === "..=") {
    const elemExpected = expected !== null && expected.kind === "TypeName" && (nomName(expected) === "Range" || nomName(expected) === "RangeInclusive")
      ? (expected.segArgs[expected.segArgs.length - 1]?.[0] ?? null)
      : expected;
    const epWant = solveRangeEndpointsInfer(dc, e.left, e.right, elemExpected, env, SOLVER_EXPR_HOOKS);
    if (epWant !== null) {
      commitTy(dc, e, { kind: "TypeName", path: [e.op === "..=" ? "RangeInclusive" : "Range"], segArgs: [[epWant]], span: e.span } as TypeExpr);
    }
    const postRange = (): void => {
      if (epWant !== null && !satisfiesOrd(dc, epWant, dc.state.ctx.typeParams)) {
        diag(dc, E0515, `区间端点类型 \`${showType(dc, epWant)}\` 不满足 \`Ord\` 约束`, e.span);
      } else if (
        epWant === null &&
        ((e.left.kind === "LiteralExpr" && e.left.litKind === "float") ||
          (e.right.kind === "LiteralExpr" && e.right.litKind === "float"))
      ) {
        diag(dc, E0515, `浮点类型不满足 \`Ord\` 约束，不能构造区间`, e.span);
      }
    };
    if (workStack !== undefined) {
      workStack.push({ kind: "post", run: postRange });
      workStack.push({ kind: "rules", e: e.right, expected0: epWant, env, discarded: false });
      workStack.push({ kind: "rules", e: e.left, expected0: epWant, env, discarded: false });
    } else {
      checkRules(dc, e.left, epWant, env);
      checkRules(dc, e.right, epWant, env);
      postRange();
    }
    return;
  }
  if (e.op === "&&" || e.op === "||") {
    // S1.6 B2：`p != null && g(p)` 右侧处于窄化区域
    // S5b1-5、S5e（第 11 类值位置）：`&&` / `||` 的操作数是条件位，去向 bool
    if (workStack !== undefined) {
      workStack.push({
        kind: "post",
        run: () => {
          const renv = new Map(env);
          if (e.op === "&&") bindCond(dc, e.left, renv);
          workStack.push({ kind: "post", run: () => commitTy(dc, e, BOOL) });
          workStack.push({ kind: "check", e: e.right, want: BOOL, env: renv, where: `\`${e.op}\` 右操作数`, discarded: false, wrapPending: true });
        },
      });
      workStack.push({ kind: "check", e: e.left, want: BOOL, env, where: `\`${e.op}\` 左操作数`, discarded: false, wrapPending: true });
    } else {
      check(dc, e.left, BOOL, env, `\`${e.op}\` 左操作数`);
      const renv = new Map(env);
      if (e.op === "&&") bindCond(dc, e.left, renv);
      check(dc, e.right, BOOL, renv, `\`${e.op}\` 右操作数`);
      commitTy(dc, e, BOOL);
    }
    return;
  }
  const { lt0, ltC, rtC, lt1, rt1 } = resolveBinaryOperands(dc, e, expected, env);
  // 设计卡 FC-5：返回类型引用未定形参的调用绝不作为二元/比较操作数类型参与 Eq/Ord 或对侧期望传递（防同名形参自绑定）
  const leftUndetCall = isUndetCall(dc, e.left, env);
  const rightUndetCall = isUndetCall(dc, e.right, env);
  const lt = valueOperand(dc, e.left, leftUndetCall ? null : lt1, `运算符 \`${e.op}\` 左操作数`);
  // 设计卡 §3.3 / §3.5：用户算符经唯一入口 opCallOf，**先于**一切内建拦截（切片拼接、公共类型判定、内建算符表判定、比较判定）——关闭 D179
  const opr = opCallOf(dc, lt, e.op, 2, e.span, { node: e });
  const rt = valueOperand(dc, e.right, rightUndetCall ? null : rt1, `运算符 \`${e.op}\` 右操作数`, opr.k === "user" ? (opr.params[0] ?? null) : null);
  if (opr.k === "user") {
    const lw = lt === null ? null : (expandTypeAlias(dc, lt) ?? lt);
    if (workStack !== undefined) {
      workStack.push({ kind: "post", run: () => checkArgs(dc, null, opr.params, [e.right], env, () => "算符右操作数") });
      workStack.push({ kind: "rules", e: e.left, expected0: lw, env, discarded: false });
    } else {
      checkRules(dc, e.left, lw, env);
      // 台账 D175：右操作数是算符调用的实参位（core/01 §1.4 第 1 条），按形参类型走与普通实参、复合赋值 `op=` 右值同一条兼容判定（`check`）；
      // 台账 D177：不再进公共类型判定。命中用户算符的 BinaryExpr 不写 `inst.binop`（防线 8）
      checkArgs(dc, null, opr.params, [e.right], env, () => "算符右操作数");
    }
    return;
  }
  if (opr.k === "declBad") {
    // 提供者签名形态非法，声明处已报 E0112，调用点不叠报
    if (workStack !== undefined) {
      workStack.push({ kind: "rules", e: e.right, expected0: null, env, discarded: false });
      workStack.push({ kind: "rules", e: e.left, expected0: null, env, discarded: false });
    } else {
      checkRules(dc, e.left, null, env);
      checkRules(dc, e.right, null, env);
    }
    return;
  }
  if (e.op === "==" || e.op === "!=" || e.op === "<" || e.op === "<=" || e.op === ">" || e.op === ">=") {
    const arenaCmp = checkArenaComparison(dc, e.op, e.left, e.right, lt, rt, e.span, (w, a) => compat(dc, w, a));
    if (arenaCmp !== false) {
      putCallCallee(e, { kind: "builtin", recvMode: null, label: e.op });
      const isNullCmp = e.left.kind === "NullExpr" || e.right.kind === "NullExpr";
      const lw = isNullCmp ? (lt ?? rt) : arenaCmp === "ok" ? lt : null;
      const rw = isNullCmp ? (rt ?? lt) : arenaCmp === "ok" ? rt : null;
      if (workStack !== undefined) {
        workStack.push({ kind: "rules", e: e.right, expected0: rw, env, discarded: false });
        workStack.push({ kind: "rules", e: e.left, expected0: lw, env, discarded: false });
      } else {
        checkRules(dc, e.left, lw, env);
        checkRules(dc, e.right, rw, env);
      }
      return;
    }
    if (checkGcComparison(dc, e.op, lt, rt, e.left, e.right, e.span)) {
      putCallCallee(e, { kind: "builtin", recvMode: null, label: e.op });
      const isNullCmp = e.left.kind === "NullExpr" || e.right.kind === "NullExpr";
      const lw = isNullCmp ? (lt ?? rt) : null;
      const rw = isNullCmp ? (rt ?? lt) : null;
      if (workStack !== undefined) {
        workStack.push({ kind: "rules", e: e.right, expected0: rw, env, discarded: false });
        workStack.push({ kind: "rules", e: e.left, expected0: lw, env, discarded: false });
      } else {
        checkRules(dc, e.left, lw, env);
        checkRules(dc, e.right, rw, env);
      }
      return;
    }
  }
  const binBad = checkBinaryCompat(dc, e, lt, rt, env);
  if (e.op === "+" && (lt?.kind === "TypeSlice" || rt?.kind === "TypeSlice")) {
    diag(dc, E0339, `切片类型 \`[]T\` 不支持 \`+\` 拼接运算符`, e.span);
    if (workStack !== undefined) {
      workStack.push({ kind: "rules", e: e.right, expected0: null, env, discarded: false });
      workStack.push({ kind: "rules", e: e.left, expected0: null, env, discarded: false });
    } else {
      checkRules(dc, e.left, null, env);
      checkRules(dc, e.right, null, env);
    }
    return;
  }
  // 台账 D144（next/01 §1.2 第 1、2 条；退役 T9 / T10）：比较运算符 `==` / `!=` / `<` / `<=` / `>` / `>=` 的可用性统一判
  // `satisfiesTrait(操作数类型, "Eq" / "Ord")`，与泛型约束 `<K: Eq>` / `<K: Ord>` 同一处规则：具名类型、数组 / 切片 / 元组（按元素递归）、
  // 可空 `T?`（`Eq` 按内层、`Ord` 一律不满足，台账 D142）都走它。规范明文的例外只有浮点**标量**（`f32` / `f64` 表达式层支持 IEEE 754 比较，
  // next/01 §1.2 第 2 条“浮点数”一行），所以 `f64 < f64` 照常接受，`[2]f64 == [2]f64` 与含 `f64` 字段的结构体判等一样被拒。
  // `x == null` 的一侧是 NullExpr，不进这里（core/01 §6 第 3a 条）；用户 `@operator("==")`、类型集约束形参的逐候选判定（`allCandsSupportBinOp`）、
  // 弱柄 / 主柄的 `Eq` 各有自己的路径，保持不变
  const ltx = lt === null ? null : (expandTypeAlias(dc, lt) ?? lt);
  const rtx = rt === null ? null : (expandTypeAlias(dc, rt) ?? rt);
  const cmpNeed: "Eq" | "Ord" | null = e.op === "==" || e.op === "!=" ? "Eq" : e.op === "<" || e.op === "<=" || e.op === ">" || e.op === ">=" ? "Ord" : null;
  const cmpOperands = cmpNeed !== null && e.left.kind !== "NullExpr" && e.right.kind !== "NullExpr";
  const ltName = ltx?.kind === "TypeName" ? nomName(ltx) : null;
  let leftBad = binBad === "badLit"; // 左操作数已报 E0339 或 badLit 已报 E0345：不再叠报 E0339 / 移位整数要求
  if (ltx?.kind === "TypeName") {
    const tname = ltName!;
    // 失败关闭（防线 1、5）：用户名义类型无匹配提供者、类型形参的约束与候选集都不支持，由 opCallOf 判为 missing
    if (opr.k === "missing") {
      diag(dc, E0339, missingOpMsg(dc, opr, e.op, `类型 \`${tname}\` 未实现二元运算符 \`@operator("${e.op}")\``), e.span);
      leftBad = true;
    }
  }
  // P-31（退役 T11）：内建类型与类型构造器做左操作数时，统一查 BASE_BUILTIN_INDEX.operators；用户 `@operator` 已在上面返回
  if (!leftBad && BINARY_ARITH_BIT_OPS.has(e.op) && ltx !== null && builtinLacksOperator(ltx, e.op)) {
    diag(dc, E0339, `类型 \`${showType(dc, ltx)}\` 不支持内建二元运算符 \`${e.op}\`（只对数值标量、\`bool\` 的 \`& | ^\`、\`String + String\` 和用户 \`@operator\` 开放，next/01 §1.2 第 1 条第三类）${ltx.kind === "TypeRef" && (ltx.ctor === "borrow" || ltx.ctor === "heap") ? `；内层类型有该算符时显式解引用，写 \`*a ${e.op} *b\`（P-28）` : ""}`, e.span);
    leftBad = true;
  }
  if (cmpOperands) {
    // 具名左操作数先判；左侧满足或不是具名类型时再判右侧的组合类型（右侧是具名类型的写法历来不单独判，类型不符归 E0345）
    const typeSetOk = (t: TypeExpr): boolean => {
      if (t.kind !== "TypeName") return false;
      const abs = abstractBoundsOf(dc, t);
      if (abs !== null && abs.isProj) {
        return abs.rawUnionTypes !== null && abs.rawUnionTypes.length > 0 && abs.rawUnionTypes.every((c) => candOk(dc, c, e.op, 2, e.span));
      }
      const cs = dc.state.ctx.typeParams.has(nomName(t)) ? dc.state.ctx.typeParamSets.get(nomName(t)) : undefined;
      return cs !== undefined && cs.size > 0 && [...cs.values()].every((c) => candOk(dc, c, e.op, 2, e.span));
    };
    const mentionsUnresolved = (t: TypeExpr): boolean => {
      if (t.kind === "TypeName") {
        const abs = abstractBoundsOf(dc, t);
        if (abs !== null && hasUnresolvedTraitBoundInSet(dc, abs.traitKeys)) return true;
      }
      return typeChildren(t).some(mentionsUnresolved);
    };
    const judge = (t: TypeExpr, named: boolean): boolean => {
      if (t.kind === "TypeName") {
        if (!named) return false;
        const abs = abstractBoundsOf(dc, t);
        const tname = abs !== null && abs.isProj ? showType(dc, t) : nomName(t);
        if (tname === "<opaque>" || (tname === "Self" && !(abs !== null && abs.isProj)) || typeSetOk(t)) return false;
        // P-31：浮点标量表达式层 IEEE 754 比较例外由蓝图 `@builtin(scalar, ieee_cmp = "true")` 给出（BASE_BUILTIN_INDEX.ieeeCmpTypes）
        if (abs === null && hasBuiltinIeeeCmp(tname)) return false;
        // 其余具名类型（含内建名义类型 Vec / SlotBuf / Range / String 等）一律走 satisfiesTrait；未解析约束的类型形参不判（Q4）
        if (abs !== null && hasUnresolvedTraitBoundInSet(dc, abs.traitKeys)) return false;
        if (satisfiesTrait(dc, t, cmpNeed!, dc.state.ctx.typeParams)) return false;
        const aliasList = abs !== null && !abs.isProj ? dc.state.ctx.typeParamAliases?.get(tname) : undefined;
        const aliasNote = aliasList && aliasList.length > 0 ? `（来自约束别名 ${aliasList.map((a) => `\`${a}\``).join(" + ")}）` : "";
        diag(dc,
          E0339,
          cmpNeed === "Eq"
            ? `类型 \`${tname}\`${aliasNote} 不满足 \`Eq\` 约束且未实现 \`impl Eq\` 或 \`@operator("==")\`${errorCmpHint(dc, e, tname)}`
            : `类型 \`${tname}\`${aliasNote} 未实现 \`impl Ord\`，不支持有序比较运算符 \`${e.op}\`${errorCmpHint(dc, e, tname)}`,
          e.span,
        );
        return true;
      }
      // D174（next/01 §2.1、P-07 附录 B.6，用户 2026-11-18 裁定）：栈 `dyn Trait` / `mut dyn Trait` 是借用胖指针，按指针 `==` 总则不提供比较（含有序比较）；
      // 两侧操作数同判（`named` 不限）。`heap dyn` / `gc dyn` 是 `TypeRef`，不在这里
      if (t.kind === "TypeDyn") {
        diag(dc, E0339, `类型 \`${showType(dc, t)}\` 是借用胖指针，不提供比较运算符 \`${e.op}\`（next/01 §2.1、P-07 附录 B.6 指针 \`==\` 总则）；改为比较方法返回值，例如 \`a.id() == b.id()\``, e.span);
        return true;
      }
      if (t.kind !== "TypeNullable" && t.kind !== "TypeArray" && t.kind !== "TypeSlice" && t.kind !== "TypeTuple") return false;
      if (mentionsUnresolved(t)) return false;
      // P-38 Q10：mut []T 不声明泛型 Eq/Ord/Hash，但直接比较运算符（m1 == m2 等）经单向只读降级 mut []T ⪯ []T 走 []T 比较
      const degradeMutSliceForCmp = (ty: TypeExpr): TypeExpr => {
        if (ty.kind === "TypeSlice" && ty.mutable) return { ...ty, mutable: false };
        if (ty.kind === "TypeNullable") return { ...ty, inner: degradeMutSliceForCmp(ty.inner) };
        if (ty.kind === "TypeTuple") return { ...ty, items: ty.items.map(degradeMutSliceForCmp) };
        return ty;
      };
      if (satisfiesTrait(dc, degradeMutSliceForCmp(t), cmpNeed!, dc.state.ctx.typeParams)) return false;
      const inner = t.kind === "TypeNullable" && t.inner.kind === "TypeName" ? nomName(t.inner) : "";
      const hint = inner !== "" ? errorCmpHint(dc, e, inner) : "";
      const why =
        t.kind === "TypeNullable" && cmpNeed === "Ord"
          ? `可空类型 \`${showType(dc, t)}\` 不满足 \`Ord\`，不支持有序比较运算符 \`${e.op}\`（next/01 §1.2 第 2 条，台账 D142：\`T?\` 一律不满足 \`Ord\`）；先判空（\`x != null\`、\`is some(v)\`）再比较内层值`
          : `类型 \`${showType(dc, t)}\` 不满足 \`${cmpNeed}\`${t.kind === "TypeNullable" ? "（可空类型按内层 `T` 判，next/01 §1.2 第 2 条）" : "（数组 / 切片 / 元组按元素递归判，next/01 §1.2 第 2 条；浮点只有标量例外）"}，不支持运算符 \`${e.op}\`${hint}`;
      diag(dc, E0339, why, e.span);
      return true;
    };
    // D174：左操作数是还没定型的字面量（`1 == c`）时 `ltx` 为 null，右操作数照样要判（此前整段跳过）
    if ((ltx === null || !judge(ltx, true)) && rtx !== null) judge(rtx, false);
  }
  // 台账 D168（P-28，next/01 §1.2 总则：存储 / 引用构造器类型的 == 只比较指针，比较内容要显式解引用）：guard `borrow T` / `borrow(mut) T` 不提供 == / < 等，
  // 内容比较写 `*g == *h`（`heap T` 的 == 走 valueOperand 的 E0216，修复建议同样指向 `*a == *b`）
  if (
    (e.op === "==" || e.op === "!=" || e.op === "<" || e.op === "<=" || e.op === ">" || e.op === ">=") &&
    e.left.kind !== "NullExpr" &&
    e.right.kind !== "NullExpr" &&
    lt0 !== null &&
    lt0.kind === "TypeRef" &&
    lt0.ctor === "borrow"
  ) {
    diag(dc, E0339, `guard \`${showType(dc, lt0)}\` 不提供比较运算符 \`${e.op}\`（指针 == 总则：存储 / 引用构造器类型只比较指针，比较内容要显式解引用）；内容比较写 \`*g ${e.op} *h\``, e.span);
  }
  if (
    (e.op === "==" || e.op === "!=" || e.op === "<" || e.op === "<=" || e.op === ">" || e.op === ">=") &&
    e.left.kind !== "NullExpr" &&
    e.right.kind !== "NullExpr" &&
    lt0 !== null &&
    lt0.kind === "TypeRef" &&
    (lt0.ctor === "handle" || lt0.ctor === "raw") &&
    // 弱柄 `handle T` 实现 C15 规范化 `Eq`；原生指针 `raw T` / `raw(mut) T` 按地址实现 `Eq`（P-02 §3.2 #4），仍禁有序比较 `<`/`<=`/`>`/`>=`
    !(lt0.ctor === "handle" && !lt0.params.includes("own") && (e.op === "==" || e.op === "!=")) &&
    !(lt0.ctor === "raw" && (e.op === "==" || e.op === "!="))
  ) {
    diag(dc, E0339, `类型 \`${showType(dc, lt0)}\` 不支持比较运算符 \`${e.op}\`${lt0.ctor === "handle" && lt0.params.includes("own") ? "（主柄不实现 Eq；与弱柄判等写 owner.weak() == w）" : lt0.ctor === "raw" ? "（原生指针仅支持按地址判等 == / !=，有序比较请用 .addr()）" : ""}`, e.span);
  }
  if (e.op === "+" || e.op === "-" || e.op === "*" || e.op === "/" || e.op === "%" || e.op === "&" || e.op === "|" || e.op === "^") {
    // core/01 §1.1 第 2 条：已定型操作数窄于数值期望类型时拓宽到期望类型（`small + 200` 进 i16）
    const peer = lt ?? rt;
    const numericScalar = (t: TypeExpr | null): boolean => {
      const n = t === null ? null : scalarOf(t);
      return n !== null && (n in INT_RANGES || FLOATS.has(n));
    };
    const operand0 = numericScalar(peer) && numericScalar(expected) && compat(dc, expected, peer) ? expected : peer ?? expected;
    // 一侧操作数的类型因已报的诊断（未声明名 E0347 等）定不出来时，字面量对侧不再报 E0312（级联，台账 D34）
    const operand = operand0 ?? (errReportedAt(dc, e.left.span) || errReportedAt(dc, e.right.span) ? OPAQUE : null);
    // B-α：运算定型宽记入注解——`a(i8) + 200` 在 i16 位按 i16 运算，gen 不再按操作数值标签猜宽
    const opScalar = scalarOf(operand);
    if (opScalar !== null) {
      effect(() => {
        (e as { inst?: Inst }).inst = {
          ...e.inst,
          binop: opScalar,
          ...(e.inst?.callee === undefined ? { callee: { kind: "builtin", recvMode: null, label: e.op } } : {}),
        };
      });
    }
    if (e.ty === undefined && opScalar !== null) commitTy(dc, e, operand); // S5b1-12：字面量算术按运算定型宽
    const badLitNoExp = binBad === "badLit" && (expected === null || expected === OPAQUE);
    const childWant = badLitNoExp ? OPAQUE : operand;
    if (workStack !== undefined) {
      workStack.push({ kind: "rules", e: e.right, expected0: childWant, env, discarded: false });
      workStack.push({ kind: "rules", e: e.left, expected0: childWant, env, discarded: false });
    } else {
      checkRules(dc, e.left, childWant, env);
      checkRules(dc, e.right, childWant, env);
    }
    return;
  }
  if (e.op === "<<" || e.op === ">>") {
    // 二次复验 R-B3：移位两侧操作数同样须可证（`v.foo << 2` 不能静默）
    if (lt === null) assertProvableOperand(dc, e.left, env, `\`${e.op}\` 左操作数`);
    if (rt === null) assertProvableOperand(dc, e.right, env, `\`${e.op}\` 右操作数`);
    // P-31：移位右操作数须满足内建 shl<S: Int>/shr<S: Int> 的整数约束（core/01 第 39 行）；左操作数已报 E0339 时不叠报
    if (!leftBad && rt !== null) {
      const rtS = expandTypeAlias(dc, rt) ?? rt;
      const rtName = rtS.kind === "TypeName" ? nomName(rtS) : null;
      const tpCands = rtName !== null && dc.state.ctx.typeParams.has(rtName) ? candHeadsOpt(dc.state.ctx.typeParamSets.get(rtName)) : undefined;
      const intOperand =
        rtName !== null &&
        (rtName in INT_RANGES ||
          rtName === "<opaque>" ||
          rtName === "Self" ||
          (dc.state.ctx.typeParams.has(rtName) && (hasUnresolvedTraitBound(dc, rtName) || (tpCands !== undefined && tpCands.size > 0 && [...tpCands].every((c) => c in INT_RANGES)))));
      if (!intOperand) diag(dc, E0345, `移位运算符 \`${e.op}\` 的右操作数须为整数类型，实得 \`${showType(dc, rtS)}\`（core/01 §1.1）`, e.right.span);
    }
    const lhsWant = lt ?? expected;
    const rhsWant = rt ?? lhsWant;
    // B-α：移位结果宽随左操作数定型
    const lhsScalar = scalarOf(lhsWant);
    if (lhsScalar !== null) {
      effect(() => {
        (e as { inst?: Inst }).inst = {
          ...e.inst,
          binop: lhsScalar,
          ...(e.inst?.callee === undefined ? { callee: { kind: "builtin", recvMode: null, label: e.op } } : {}),
        };
      });
    }
    if (e.ty === undefined && lhsScalar !== null) commitTy(dc, e, lhsWant); // S5b1-12：移位结果随左操作数
    const postShift = (): void => {
      const sn = lhsWant !== null ? scalarOf(lhsWant) : null;
      if (sn !== null && sn in INT_RANGES) {
        const bw = BigInt((intBytesOf(sn, dc.in.idx.typeQueryContext.targetPtrBytes ?? 8) ?? 8) * 8);
        let shiftVal: bigint | null = null;
        if (e.right.kind === "LiteralExpr" && e.right.litKind === "int") {
          shiftVal = intLitValue(e.right.value);
        } else if (
          // `1 << (-1)` 与 `1 << -1` 同样是负移位量（D12：括号只决定优先级，不改变判定，next/00 §2 括号透明）；`-(1)` 不是负号字面量（core/01 §1.1，保持）
          e.right.kind === "UnaryExpr" && e.right.op === "-" &&
          e.right.operand.kind === "LiteralExpr" && !e.right.operand.grouped && e.right.operand.litKind === "int"
        ) {
          const v0 = intLitValue(e.right.operand.value);
          if (v0 !== null) shiftVal = -v0;
        }
        if (shiftVal !== null && (shiftVal < 0n || shiftVal >= bw)) {
          diag(dc, E0313, `移位位数 \`${shiftVal}\` 超出 \`${sn}\` 位宽范围 [0, ${bw})`, e.right.span);
        }
      }
    };
    if (workStack !== undefined) {
      workStack.push({ kind: "post", run: postShift });
      workStack.push({ kind: "rules", e: e.right, expected0: rhsWant, env, discarded: false });
      workStack.push({ kind: "rules", e: e.left, expected0: lhsWant, env, discarded: false });
    } else {
      checkRules(dc, e.left, lhsWant, env);
      checkRules(dc, e.right, rhsWant, env);
      postShift();
    }
    return;
  }
  // 同上：一侧已报错或为未定泛型调用时，字面量对侧对称免报 E0312（台账 D34 / 设计卡 FC-4 / FC-5）
  const operand = lt ?? rt ?? (errReportedAt(dc, e.left.span) || errReportedAt(dc, e.right.span) ? OPAQUE : null);
  // B-α：比较/其余运算同样按检查器定型宽记账（非标量 operand 记 null 不注解）
  const defScalar = scalarOf(operand);
  if (defScalar !== null) {
    effect(() => {
      (e as { inst?: Inst }).inst = {
        ...e.inst,
        binop: defScalar,
        ...(e.inst?.callee === undefined ? { callee: { kind: "builtin", recvMode: null, label: e.op } } : {}),
      };
    });
  } else if (
    e.inst?.callee === undefined &&
    lt === null &&
    (e.left.kind === "NullExpr" ||
      e.right.kind === "NullExpr" ||
      ((e.left.kind === "LiteralExpr" || scalarLiteralOnly(e.left, dc)) &&
        (rt === null
          ? e.right.kind === "LiteralExpr" || scalarLiteralOnly(e.right, dc)
          : opCallOf(dc, rt, e.op, 2, e.span, { probe: true }).k === "builtin")))
  ) {
    putCallCallee(e, { kind: "builtin", recvMode: null, label: e.op });
  }
  const lOperand = operand ?? (rightUndetCall ? OPAQUE : null);
  const leftWant = ltC === null && rtC !== null && (scalarLiteralOnly(e.left, dc) || e.left.kind === "InterpStringExpr") ? rtC : (lt ?? lOperand);
  const runRight = (): void => {
    // 若左操作数本身为未定泛型调用或在单趟规则检查中报了非 E0312 的实体级错误，右侧字面量（如 null）不再级联 E0312；
    // 若左侧自身报的是 E0312（如 null == null），右侧仍照常独立报 E0312
    const rOperand =
      operand ??
      (leftUndetCall || dc.ledger.out.some((d) => !d.code.startsWith("W") && d.code !== E0312 && spanWithin(d.span, e.left.span))
        ? OPAQUE
        : null);
    const rightWant = rtC === null && ltC !== null && (scalarLiteralOnly(e.right, dc) || e.right.kind === "InterpStringExpr") ? ltC : (rt ?? rOperand);
    scheduleRules(dc, workStack, e.right, rightWant, env);
  };
  if (workStack !== undefined) {
    workStack.push({ kind: "post", run: runRight });
    workStack.push({ kind: "rules", e: e.left, expected0: leftWant, env, discarded: false });
  } else {
    checkRules(dc, e.left, leftWant, env);
    runRight();
  }
}

export function checkRules(
  dc: DeclCheckCtx,
  e: Expr,
  expected0: TypeExpr | null,
  env: Map<string, TypeExpr>,
  discarded = false,
  preSig?: SigResult | null,
): void {
  const run = (): void => {
    runCheckStack(dc, [{ kind: "rules", e, expected0, env, discarded, preSig }]);
  };
  if (dc.state.settleCover !== null) run();
  else inSettleExtent(dc, run);
}

/**
 * 调用实参的唯一判定处（用户算符调用统一判定设计卡 §3.9）：每个实参按形参类型走 `check`。
 * `CallExpr` 传调用节点（`null` 进类型形参位的提示需要它）；用户算符的实参位（二元右操作数、`[]` 下标、`[]=` 下标与值、`op=` 右值）
 * 传 `call === null` 与各自的标签。`params === null`：签名不可见，实参按 OPAQUE 判（不报 E0312）。
 */
export function checkArgs(dc: DeclCheckCtx, 
  call: Extract<Expr, { kind: "CallExpr" }> | null,
  params: readonly (TypeExpr | null)[] | null,
  values: readonly Expr[],
  env: Map<string, TypeExpr>,
  labelOf: (i: number) => string = (i) => `第 ${i + 1} 个实参`,
): void {
  for (const [i, value] of values.entries()) {
    const want = params === null ? OPAQUE : params[i] ?? OPAQUE;
    // P-23：实参为 iter fn 调用时 E0349 已报——跳过相容级联
    // S5b1-5（第 5 类值位置）：实参走 check——iter 闸与 OPAQUE 自退同旧
    const nh = call !== null ? nullArgTypeParamHint(dc, call, call.args[i]!, i, want, env) : null;
    if (nh !== null) {
      // 台账 D122：同码 E0345，文案与修复建议指向显式类型实参；实参仍走一次不带期望的 check 以便定型
        diag(dc, E0345, `第 ${i + 1} 个实参：${nh}`, value.span, NULL_ARG_FIX);
      check(dc, value, OPAQUE, env, labelOf(i));
      continue;
    }
    check(dc, value, want, env, labelOf(i));
  }
}

export function checkRulesAt(
  dc: DeclCheckCtx,
  e: Expr,
  expected0: TypeExpr | null,
  env: Map<string, TypeExpr>,
  discarded = false,
  preSig?: SigResult | null,
  workStack?: CheckWorkItem[],
): void {
  // S5b3-1：值进 `T ! E` 去向时按 `T` 定型（ResultLift 记在叶子的 coerce 上）
  const expected = okWant(dc, expected0);
  // S5b3-2 + D306：控制流壳经 shellOf 统一处理，透传显式丢弃位标志 `discarded`；进入其他值位子表达式时默认复位为 false（FC-8）
  {
    const sh = exprShellOf(e);
    if (sh !== null) { checkShellRules(dc, e, sh, expected, env, undefined, discarded); return; }
  }
  switch (e.kind) {
    case "TypeQueryExpr": {
      const tpNames = new Set(dc.state.ctx.typeParams.keys());
      const isBareTp =
        e.targetType.kind === "TypeName" &&
        e.targetType.path.length === 1 &&
        (e.targetType.segArgs[0]?.length ?? 0) === 0 &&
        tpNames.has(e.targetType.path[0]);
        if (e.op === "sizeof" || e.op === "alignof") {
        // 查询范围内名字解析已经报过错（目标里有未声明的名字，E0347，台账 D63）就不再级联“无静态布局”：
        // 与其他位置同一条规则 `errReportedAt`（含 resolver 的诊断），不按具体名字或形状特判（台账 T4-m1）
        // S3-Spin-3（R19 §3.2）：const { ... } 块内不允许对未实例化泛型形参 T 执行 sizeof/alignof（立即报 E0340）
        if ((!isBareTp || dc.state.ctx.inConstBlock === true) && evalLayout(e.targetType, dc.in.idx.typeQueryContext, tpNames) === null && !errReportedAt(dc, e.span)) {
          diag(dc, 
            E0340,
              `\`${e.op}<${showType(dc, e.targetType)}>()\` 的目标类型无编译期静态定长布局（禁止 void/never/dyn 或含泛型形参的复合类型）`,
            e.span,
          );
        }
        return;
      }
      // typeid<T>()
      if (isBareTp && dc.state.ctx.inConstBlock !== true) return;
      // 关闭 D414 / 退役 T21 / FC-10：先按中立 resolveType 归约具体关联投影，再校验未归约投影/视图类型/void/never/泛型形参
      const resolvedTarget = dc.in.idx.typeQueryContext.resolveType !== undefined
        ? dc.in.idx.typeQueryContext.resolveType(e.targetType)
        : e.targetType;
      const sc = scalarOf(resolvedTarget);
      if (
        isConcreteAssocProj(resolvedTarget) ||
        isAbstractAssocProj(resolvedTarget) ||
        sc === "void" ||
        sc === "never" ||
        isViewType(dc.in.predIx, resolvedTarget) === "yes" ||
        containsTypeParam(resolvedTarget, tpNames)
      ) {
        if (!errReportedAt(dc, e.span)) {
          diag(dc,
            E0340,
            `\`typeid<${showType(dc, e.targetType)}>()\` 禁止作用于视图类型、void/never、未归约关联投影或含泛型形参的复合类型`,
            e.span,
          );
        }
        return;
      }
      try {
        const { pkgModKey, canonicalKey } = canonicalTypeParts(resolvedTarget, dc.in.idx.typeQueryContext);
        effect(() => dc.ledger.typeIdEntries.push({ pkgModKey, canonicalKey, span: e.span }));
      } catch (err) {
        if (!(err instanceof UnresolvedConstArgError)) throw err;
        // 台账 D217：若 checkConstGenericArg 尚未在同一表达式上报错，则在此报 E0344 失败关闭
        if (!dc.ledger.out.some((d) => d.code === E0344 && d.span.file === e.span.file && d.span.startLine === e.span.startLine)) {
          diag(dc, E0344, `\`typeid<${showType(dc, e.targetType)}>()\` 含无法在编译期求值的常量泛型实参`, e.span);
        }
      }
      return;
      }
    case "LiteralExpr": {
      // G-41（core/01 §1.1 / §1.4 第 3 条）：无约束的数值字面量最后回退自然型 i64 / f64 并校验范围（E0313）
      const eff = expected ?? (e.litKind === "int" || e.litKind === "float" ? resolveExprType(dc, e, env, { allowFallback: true }) : null);
      commitTy(dc, e, literalTyOf(dc, e, eff, e.span));
      if (e.litKind !== "int" && e.litKind !== "float") {
        // S2.1b-3 复验 B6：非数值字面量也须合位置族（箭头体 / 参数位等 assertCompat 不到的落点）；
        // 与 assertCompat 已报同 span 的不重复报
        if (expected !== null && !literalCompat(dc, expected, e.litKind) && !errAtExactSpan(dc, e.span)) {
          diag(dc, E0345, `\`${e.litKind === "bool" ? "bool" : e.litKind === "string" ? "str" : e.litKind} 字面量\` 不能进入 \`${showType(dc, expected)}\` 位置`, e.span);
        }
        return;
      }
      if (expected !== null && !literalCompat(dc, expected, e.litKind)) return;
      if (eff !== null) litRangeCheck(dc, e, eff);
      return;
    }
    case "InterpStringExpr": {
      const targetTy = interpTargetType(dc, e, expected);
      commitTy(dc, e, targetTy);
      if (e.slots.length === 0) {
        if (expected !== null && !literalCompat(dc, expected, "string") && !errAtExactSpan(dc, e.span)) {
          diag(dc, E0345, `\`str 字面量\` 不能进入 \`${showType(dc, expected)}\` 位置`, e.span);
        }
        return;
      }
      for (const slot of e.slots) {
        check(dc, slot, null, env, "插值槽表达式");
        const rawSlotTy = slot.ty ?? synth(dc, slot, env) ?? resolveExprType(dc, slot, env, { allowFallback: true });
        const slotTy = rawSlotTy !== null ? (expandTypeAlias(dc, rawSlotTy) ?? rawSlotTy) : null;
        if (slotTy === null || errReportedAt(dc, slot.span)) continue;
        if (slotTy.kind === "TypeName" && nomName(slotTy) === "never") continue;
        if (!satisfiesTrait(dc, slotTy, "Display", dc.state.ctx.typeParams, dc.state.ctx.typeParamSets)) {
          const hasDebug = satisfiesTrait(dc, slotTy, "Debug", dc.state.ctx.typeParams, dc.state.ctx.typeParamSets);
          const fix = hasDebug
            ? "若需调试输出请改为 `{fmt.debug(expr)}`，或为该类型显式实现 `impl Display`。"
            : "请为该类型显式实现 `impl Display`。";
          diag(dc, E0515, `插值槽表达式类型 \`${showType(dc, slotTy)}\` 未实现 \`Display\` 约束`, slot.span, fix);
        }
      }
      if (expected !== null && !compat(dc, expected, targetTy) && !errAtExactSpan(dc, e.span)) {
        diag(dc, E0345, `插值字符串 \`${showType(dc, targetTy)}\` 不能进入 \`${showType(dc, expected)}\` 位置`, e.span);
      }
      return;
    }
    case "NullExpr": {
      commitTy(dc, e, nameTy("null", e.span));
      // G-41（core/01 §1.4 第 3 条）：null 无自然型，无上下文约束时报 E0312
      if (expected === null) {
        if (!errReportedAt(dc, e.span)) diag(dc, E0312, `\`null\` 没有任何类型约束`, e.span);
        return;
      }
      // S2.1b-3 复验 B6：null 只进可空位——assertCompat 覆盖不到的落点（箭头体等）在此收口
      if (
        !literalCompat(dc, expected, "null") &&
        !dc.ledger.out.some(
          (d) =>
            !d.code.startsWith("W") &&
            d.span.file === e.span.file &&
            d.span.startLine === e.span.startLine &&
            d.span.startCol === e.span.startCol &&
            d.span.endLine === e.span.endLine &&
            d.span.endCol === e.span.endCol,
        )
      ) {
          diag(dc, E0345, `\`null\` 不能进入 \`${showType(dc, expected)}\` 位置`, e.span);
      }
      return;
      }
    case "UnaryExpr": {
      // 负号直接作用于整数字面量才按负数定型；`-(128)` 的操作数加了括号，按正数 128 判越界（S4 设计 §2 表第 4 处，core/01 §1.1）
      if (e.op === "-" && e.operand.kind === "LiteralExpr" && !e.operand.grouped && e.operand.litKind === "int") {
        const eff = expected ?? resolveExprType(dc, e.operand, env, { allowFallback: true });
        {
          const lt = literalTyOf(dc, e.operand, eff, e.span);
          commitTy(dc, e.operand, lt);
          commitTy(dc, e, lt);
          putCallCallee(e, { kind: "builtin", recvMode: null, label: "-" });
        }
        if (expected !== null && !literalCompat(dc, expected, "int")) return;
        if (eff !== null) negLitRangeCheck(dc, e, e.operand.value, eff);
        return;
      }
      if (e.op === "*") {
        // 设计卡 FC-9（关闭 D327）：显式顶层解引用。移除 literalOnly 早退，非引用标量（含 *2）统一经 derefOf 稳定报 E0345 并落哨兵
        const ot0 = synth(dc, e.operand, env);
        const ot = ot0 ?? resolveExprType(dc, e.operand, env, { allowFallback: true });
        const postDeref = (): void => {
          // `*own p` 解析为 `*(own p)`：`own p` 是消费右值而不是位置，拆盒写 `own *p`（提案 §3.1）
          if (e.operand.kind === "OwnExpr") {
            diag(dc, E0211, "`*own p` 的操作数 `own p` 是消费右值，不是位置；拆盒写 `own *p`", e.span);
            return;
          }
          if (ot === null) {
            if (!literalOnly(e.operand)) {
              reportUnprovable(dc, null, e.operand, env, "`*` 操作数");
            } else {
              // 无自然型字面量（如 *null）强制经 derefOf 报 E0345，绝不静默跳过
              derefOf(dc, nameTy("null", e.operand.span), e.span, true);
            }
            return;
          }
          const dr = derefOf(dc, ot, e.span, true);
          const otExp = expandTypeAlias(dc, ot);
          if (isArenaRef(otExp)) {
            reportArenaMutSliceDirectRead(dc, otExp, "显式解引用 `*s`", e.span);
          }
          effect(() => { if (e.ty === undefined && dr !== null) (e as { ty?: TypeExpr }).ty = dr.inner; });
        };
        if (workStack !== undefined) {
          workStack.push({ kind: "post", run: postDeref });
          workStack.push({ kind: "rules", e: e.operand, expected0: ot0 !== null ? null : ot, env, discarded: false });
        } else {
          checkRules(dc, e.operand, ot0 !== null ? null : ot, env);
          postDeref();
        }
        return;
      }
      if (e.op === "!") {
        // 台账 D183（core/01 §1.4 第 1 条：`&&` / `||` / `!` 操作数须为 bool）：与 `&&` / `||` 同一条条件位判定（`check(…, BOOL)`）；
        // `!` 不在 @operator 白名单（声明处 E0112），没有用户算符分支
        if (workStack !== undefined) {
          workStack.push({ kind: "post", run: () => commitTy(dc, e, BOOL) });
          workStack.push({ kind: "check", e: e.operand, want: BOOL, env, where: "`!` 操作数", discarded: false, wrapPending: true });
        } else {
          check(dc, e.operand, BOOL, env, "`!` 操作数");
          commitTy(dc, e, BOOL);
        }
        return;
      }
      const ot = valueOperand(dc, e.operand, synth(dc, e.operand, env), `运算符 \`${e.op}\` 操作数`);
      // 设计卡 §3.5（M2）：一元 `-` / `~` 的报码与 synth 共用 unaryOp（同一次 opCallOf 分类），按展开别名后的接收者判
      const ures = ot !== null && (e.op === "-" || e.op === "~") ? unaryOp(dc, ot, e.op, e.span, e) : null;
      if (ures !== null && ures.err !== null) diag(dc, E0339, ures.err, e.span);
      const postUnary = (): void => {
        // S5e（覆盖不变式）：`-x`、`~x` 命中用户算符时取其返回类型，内建时与操作数同型（`-0.0` 等浮点字面量取反）；
        // 失败关闭（已报 E0339）时不回填（提交阶段，没写过才写）
        effect(() => {
          if (e.ty === undefined) {
            const t = ures === null ? e.operand.ty
              : ures.res.k === "user" ? (ures.ty ?? undefined)
              : ures.res.k === "missing" ? undefined
              : e.operand.ty;
            if (t !== undefined) (e as { ty?: TypeExpr }).ty = t;
          }
          if (
            ures === null &&
            (e.op === "-" || e.op === "~") &&
            e.inst?.callee === undefined &&
            e.operand.ty !== undefined &&
            scalarOf(e.operand.ty) !== null
          ) {
            (e as { inst?: Inst }).inst = { ...e.inst, callee: { kind: "builtin", recvMode: null, label: e.op } };
          }
        });
      };
      if (workStack !== undefined) {
        workStack.push({ kind: "post", run: postUnary });
        workStack.push({ kind: "rules", e: e.operand, expected0: expected, env, discarded: false });
      } else {
        checkRules(dc, e.operand, expected, env);
        postUnary();
      }
      return;
    }
    case "OwnExpr": {
      const postOwn = (): void => {
        // S5e（覆盖不变式）：`own x` 不改变类型，节点的 `ty` 取内层的（提交阶段）
        effect(() => { const t = e.inner.ty; if (t !== undefined) (e as { ty?: TypeExpr }).ty = t; });
      };
      if (workStack !== undefined) {
        workStack.push({ kind: "post", run: postOwn });
        workStack.push({ kind: "rules", e: e.inner, expected0: expected, env, discarded: false });
      } else {
        checkRules(dc, e.inner, expected, env);
        postOwn();
      }
      return;
    }
    case "IsTestExpr":
      commitTy(dc, e, BOOL);
      {
        // G-41：is 测试对象经统一入口定型（`(1, 2) is (1, 2)` 合法；`null is some(x)` 报 E0312）
        const ttSyn = synth(dc, e.target, env);
        const tt = ttSyn ?? resolveExprType(dc, e.target, env, { allowFallback: true });
        checkRules(dc, e.target, ttSyn !== null ? null : tt, env);
        checkPattern(dc, e.pattern, tt);
        if (tt === null && !literalOnly(e.target)) reportUnprovable(dc, null, e.target, env, "is 测试对象");
        checkPatternShape(dc, e.pattern, tt ?? OPAQUE);
        }
      return;
      case "BinaryExpr":
        checkBinaryExprRules(dc, e, expected, env, workStack);
        return;
    case "CallExpr": {
      // next/00 §8.1：管道去糖后的调用与直接调用同一套检查（S5d，台账 T5）。唯一按管道区分的条文：
      // P-23 §2.3 第 2 条——左端未加括号的 iter fn 调用 = 惰性流源，管道解禁前报 E0109（先于 E0349）；
      // 加了括号的流源按普通实参走，报 E0349（S4 设计 §2 表第 2 处，读 grouped）
      const pipe = e.pipe;
      if (pipe !== undefined) {
        const left = e.args[pipe.leftIndex]!.value;
          if (!left.grouped && iterCallInfo(dc, left, env) !== null) {
          diag(dc, E0109, `\`iter fn\` 调用作 \`|>\` 惰性管道左端流源尚未解禁（deferred）`, left.span);
          const isStaticFnCallee =
            (e.callee.kind === "IdentExpr" && !env.has(e.callee.name) && dc.in.idx.fns.has(identName(e.callee))) ||
            (e.callee.kind === "FieldExpr" && modFnOf(dc, e.callee) !== null);
          if (!isStaticFnCallee) checkRules(dc, e.callee, null, env);
          for (const [i, a] of e.args.entries()) if (i !== pipe.leftIndex) checkRules(dc, a.value, null, env);
          return;
        }
      }
      // R5c（next/00 §3.4）：`?.` 只支持字段访问，`p?.m(...)` / `p?.f(x)` 报专用码，不再落入 E0348；宿主照常检查
      // D96：左侧是 `T ! E` 的 `?.` 在入口已去糖成字段 / 方法调用（`T? ! E` 先传播成 `T?`）；走到这里的左侧是 `T?`（E0351）或类型推不出
      // （失败关闭 E0348，不猜）。左侧仍是 `T ! E` 说明入口去糖有漏——内部错误，不静默放行
      if (e.callee.kind === "OptChainExpr") {
        assertSettled(dc, e.callee, env);
        const tt = expandTypeAlias(dc, synth(dc, e.callee.target, env));
        if (tt === null || tt === undefined) {
            // 直接报 E0348，不经 reportUnprovable：外部成员那条路径会按“外部例外”跳过，而这里的 `?.` 调用本身没有定型，放行会让覆盖不变式断言
          diag(dc, E0348, `\`?.\` 的左侧类型在本位置推不出（检查器能力缺口）：给左侧加显式标注，或先判空 / 先传播再访问；检查器不猜 \`?.\` 是可空链还是传播`, e.callee.span);
        } else {
          diag(dc, E0351, `\`?.\` 只支持字段访问，不能接调用 \`${e.callee.name}(...)\`：先判空再调`, e.callee.span);
        }
        // 宿主照常检查；实参没有形参类型可对（调用本身已拒），不另做定型，免得字面量实参级联 E0312
        scheduleRules(dc, workStack, e.callee.target, null, env);
        return;
      }
      // S5e（覆盖不变式）：被调者本身是值（fn 类型字段、闭包绑定、函数值）时写它的 `ty`，所有权检查按 fn 类型取模态；
      // 方法名、静态路径探不出 fn 类型，不写（S5 设计 §3.3“非值语法位置”）
      if (!probing() && e.callee.ty === undefined) {
        const ct = expandTypeAlias(dc, probeType(dc, e.callee, env));
        if (ct !== null && (ct.kind === "TypeFn" || (ct.kind === "TypeRef" && ct.inner.kind === "TypeFn"))) commitTy(dc, e.callee, ct);
      }
      const postCallTail = (): void => {
        if (e.callee.kind === "FieldExpr") {
          checkMethodOrAssocCall(dc, e.callee, env, e.typeArgs);
        }
        // P-23 / P-23b v1.2：iter fn 调用（内建与用户自由/固有方法）非值——for 迭代源位由 ForStmt 直接处理不落此处，
        // 其余一切位置（赋值/实参/链式/裸语句/if·match 分支/括号包裹）统一 E0349
        const badIterCall = iterCallInfo(dc, e, env);
        if (badIterCall !== null) {
          diag(dc, E0349, `\`iter fn ${badIterCall.name}\` 调用不是值，只能直接作 \`for ... in <iter-call>\` / \`for own ... in own <iter-call>\` 迭代源（或 \`|>\` 左端流源）`, e.span);
          return;
        }
        const mk = memCallKind(dc, e);
        if (mk === "take" && e.args[0]?.value !== undefined) {
          const at = synth(dc, e.args[0].value, env);
          if (
            at !== null &&
            at.kind !== "TypeNullable" &&
            !(at.kind === "TypeName" && (nomName(at) === "<opaque>" || nomName(at) === "Self" || dc.state.ctx.typeParams.has(nomName(at))))
          ) {
            diag(dc, E0339, `\`std.mem.take\` 仅适用于可空类型 \`T?\`，当前实参类型为 \`${showType(dc, at)}\``, e.args[0].value.span);
          }
        }
        const instWant = expected !== null && expected !== OPAQUE ? okWant(dc, expected) : null;
        const sig = preSig !== undefined ? preSig : sigOf(dc, e, env, instWant, true);
        if (sig?.overlappingProviders === true) return;
        if (sig?.paramModes !== undefined) putCallParamModes(e, sig.paramModes);
        if (sig?.callee !== undefined) putCallCallee(e, sig.callee);
        // R19 §5.1：普通泛型函数内禁止向 `@spin fn` 转发未具体化的外层类型/常量形参（报 E0344）
        if (
          sig?.callee?.kind === "fn" &&
          sig.callee.fn.isSpin === true &&
          (dc.state.ctx.typeParams.size > 0 || dc.state.ctx.constParams.size > 0)
        ) {
          const usesOuterGeneric = (t: TypeExpr): boolean => {
            if (t.kind === "TypeName") {
              const n = nomName(t);
              if (t.path.length === 1 && (t.segArgs[0]?.length ?? 0) === 0 && (dc.state.ctx.typeParams.has(n) || dc.state.ctx.constParams.has(n))) {
                return true;
              }
              return t.segArgs.some((seg) => seg.some(usesOuterGeneric));
            }
            if (t.kind === "TypeNullable" || t.kind === "TypeRef") return usesOuterGeneric(t.inner);
            if (t.kind === "TypeArray" || t.kind === "TypeSlice") return usesOuterGeneric(t.elem);
            if (t.kind === "TypeTuple") return t.items.some(usesOuterGeneric);
            if (t.kind === "TypeFn") return t.params.some(usesOuterGeneric) || usesOuterGeneric(t.ret.type);
            if (t.kind === "TypeResult") return usesOuterGeneric(t.ok);
            if (t.kind === "TypeConstArg") {
              const hasConstP = (node: unknown): boolean => {
                if (node === null || typeof node !== "object") return false;
                if (Array.isArray(node)) return node.some(hasConstP);
                const rec = node as Record<string, unknown>;
                if (rec.kind === "IdentExpr" && typeof rec.name === "string" && dc.state.ctx.constParams.has(rec.name)) return true;
                return Object.entries(rec).some(([k, v]) => !NON_CHILD_KEYS.has(k) && hasConstP(v));
              };
              return hasConstP(t.expr);
            }
            return false;
          };
          const ci = e.inst?.call;
          const allArgs: TypeExpr[] = [
            ...(ci?.dictArgs ?? []),
            ...(ci?.implArgs ?? []),
            ...(ci?.recvTy != null ? [ci.recvTy] : []),
            ...(e.typeArgs ?? []),
          ];
          if (allArgs.some(usesOuterGeneric)) {
            diag(
              dc,
              E0344,
              `普通泛型函数内不能将未具体化的类型或常量形参转发给 \`@spin fn ${sig.callee.fn.name}\`（请将外层函数也声明为 \`@spin fn\`，R19 §5.1）`,
              e.span,
            );
          }
        }
        if (sig !== null && sig.ret !== null && !tyHasOpaque(sig.ret) && sig.retHasUndet !== true && (e.ty === undefined || tyHasOpaque(e.ty))) {
          commitTy(dc, e, sig.ret);
        }
        if (e.callee.kind === "IdentExpr") {
          const fnDecl = dc.in.idx.fns.get(identName(e.callee));
          if (fnDecl !== undefined && fnDecl.typeParams.length > 0) {
            const tpBoundsMap = new Map<string, readonly ResolvedTraitBound[]>();
            for (const tp of fnDecl.typeParams) {
              const exp = expandTypeParamConstraints(tp, dc.in.idx.boundAliasCtx);
              if (exp.traits.length > 0) tpBoundsMap.set(tp.name, exp.traits);
            }
            const tpCandSets = extractCandidateSets(dc, fnDecl.typeParams, undefined, false);
            for (const [i, a] of e.args.entries()) {
              const pt = fnDecl.params[i]?.type ?? null;
              if (pt?.kind === "TypeName" && pt.path.length === 1) {
                const tpName = pt.path[0];
                const reqSet = tpCandSets.get(tpName);
                const reqBounds = tpBoundsMap.get(tpName);
                if (reqSet !== undefined || reqBounds !== undefined) {
                  // 设计卡 §2.2 #8：优先取实参约束类型，无约束字面量取实例化后的 sig.params[i]（排除未定占位名），避免对被约束成窄整型的字面量误按 i64 查约束
                  const instParam = sig?.params[i] ?? null;
                  const instConcrete = instParam !== null && !(instParam.kind === "TypeName" && instParam.path.length === 1 && instParam.path[0] === tpName) ? instParam : null;
                  const at = synth(dc, a.value, env) ?? instConcrete;
                  if (at !== null) {
                    if (reqSet !== undefined && !satisfiesCandidateSet(dc, at, reqSet, dc.state.ctx.typeParamSets)) {
                      diag(dc,
                        E0515,
                        `泛型调用 \`${e.callee.name}\` 的实参类型 \`${showType(dc, at)}\` 不在形参 \`${tpName}\` 的候选类型集内`,
                        a.value.span,
                      );
                    }
                    if (reqBounds !== undefined) {
                      for (const tr of reqBounds) {
                        if (!satisfiesTrait(dc, at, tr.key, dc.state.ctx.typeParams)) {
                          const srcNote = tr.sourceAlias !== null ? `（来自约束别名 \`${tr.sourceAlias}\`）` : "";
                          diag(dc, E0515, `泛型调用 \`${e.callee.name}\` 的实参类型 \`${showType(dc, at)}\` 不满足形参 \`${tpName}: ${tr.displayName}\` 约束${srcNote}`, a.value.span);
                        }
                      }
                    }
                  }
                }
              }
            }
          }
        }
        // next/00 §1.5.1：显式实参个数须等于被调自身声明的类型形参与常量形参总数，
        // 非泛型被调（普通函数/方法、闭包值）按形参 0 个处理；诊断提示两个比较的括号写法
        if ((e.typeArgs?.length ?? 0) > 0) {
          const arity = genericArityOf(dc, e, env);
          if (arity !== null && arity !== e.typeArgs!.length && !errReportedAt(dc, e.span)) {
            diag(dc, E0346, `显式泛型实参 ${e.typeArgs!.length} 个，被调声明的类型形参与常量形参共 ${arity} 个；` +
              `若本意是两个比较，给任一个比较加括号：\`t((a < b), c > (d))\``, e.span);
          }
        }
        // 设计卡 D299 + D305（Q1 选 A）：函数值可调用性唯一入口——仅当调用未解析为合法函数/方法签名（sig === null）时，
        // 对未窄化可空函数值与确定非函数值在值位与语句位统一报 E0345（避免抢占 @builtin 蓝图同时含字段与同名方法的 self.len()）
        const calleeFn = sig === null ? resolveCalleeFnValue(dc, e.callee, env) : { kind: "other" as const };
        if (calleeFn.kind === "nullable_fn" && !errReportedAt(dc, e.span)) {
          diag(
            dc,
            E0345,
            `可空函数值 \`${showType(dc, calleeFn.ty)}\` 未窄化，不能直接调用：请先经 \`if ... != null\` / \`guard ... != null else\` / \`match\` / \`??\` 窄化`,
            e.callee.span,
          );
        } else if (calleeFn.kind === "not_callable" && !errReportedAt(dc, e.span)) {
          const parenHint = (e.typeArgs?.length ?? 0) > 0
            ? `；若本意是两个比较，给任一个比较加括号：\`t((a < b), c > (d))\``
            : "";
          diag(dc, E0345, `\`${showType(dc, calleeFn.ty)}\` 值不可调用${parenHint}`, e.callee.span);
        } else if (
          e.callee.kind === "IdentExpr" && !env.has(e.callee.name) && !dc.in.idx.fns.has(identName(e.callee)) &&
          !BUILTIN_FUNCS.has(e.callee.name) && typeNameCallee(dc, e.callee.name) && !errReportedAt(dc, e.span)
        ) {
          // 语句位调用类型名（`u64(x);`）同样判类型错误——类型不在值命名空间
          diag(dc, E0345, `\`${e.callee.name}\` 是类型名不是函数，类型构造写 \`${e.callee.name} { … }\`、标量转换写 \`.as<${e.callee.name}>()\``, e.span);
        }
        // P-35 Q13（用户 Q1 裁定 A）：检测 `p.m(...)` 命中 arena 内建闭集且目标类型 T 存在同名方法，供 E0346 / E0345 附 (*p).m(...) 提示
        const arenaShadowHint = arenaShadowHintOfCall(dc, e, env);
        // 未解析被调：实参位置有形式类型约束（不可见），不报 E0312
        if (sig !== null && (userCallee(dc, e, env) || isBuiltinAssertCall(e, e.callee.kind === "IdentExpr" && env.has(e.callee.name))) && e.args.length !== sig.params.length) {
          diag(dc, E0346, `调用实参 ${e.args.length} 个，签名要求 ${sig.params.length} 个${arenaShadowHint}`, e.span);
        }
        const diagLenBeforeArgs = dc.ledger.out.length;
        checkArgs(dc, e, sig === null ? null : sig.params, e.args.map((a) => a.value), env);
        if (arenaShadowHint !== "") {
          for (let di = diagLenBeforeArgs; di < dc.ledger.out.length; di++) {
            const d = dc.ledger.out[di]!;
            if (d.code === E0345 && !d.message.includes(arenaShadowHint)) {
              dc.ledger.out[di] = { ...d, message: `${d.message}${arenaShadowHint}` };
            }
          }
        }
        // P-35 FC-6：`mut` 实参经只读 arena 路径（`f(mut *p)`、`f(mut p.f)`、`f(mut s[i])`）报唯一 E0324
        // D338 后半段（设计卡 FC-9，变异锚点 M5）：`mut` 实参、管道 `mut` 与 `mut self` 接收者经只读下标宿主报 E0339
        for (let ai = 0; ai < e.args.length; ai++) {
          const a = e.args[ai]!;
          const isPipeMut = e.pipe !== undefined && ai === e.pipe.leftIndex && sig?.paramModes?.[ai] === "mut";
          if (a.mode === "mut" || isPipeMut) {
            checkArenaMutPlaceUse(dc, a.value, (x) => synth(dc, x, env), a.value.span, "mut 实参");
            checkWritableIndexChain(dc, a.value, env, a.value.span);
          }
        }
        if (e.callee.kind === "FieldExpr" && typeHostNameOf(dc, e.callee.target, env) === null && methodIsMutSelf(dc, e.callee, env)) {
          checkWritableIndexChain(dc, e.callee.target, env, e.callee.target.span);
        }
      };
      if (e.callee.kind === "FieldExpr") {
        const isHost = typeHostNameOf(dc, e.callee.target, env) !== null;
        const recvSyn = isHost ? null : synth(dc, e.callee.target, env);
        const recvWant = isHost || recvSyn !== null ? null : resolveExprType(dc, e.callee.target, env, { allowFallback: true });
        if (workStack !== undefined) {
          workStack.push({ kind: "post", run: postCallTail });
          workStack.push({ kind: "rules", e: e.callee.target, expected0: recvWant, env, discarded: false });
        } else {
          checkRules(dc, e.callee.target, recvWant, env);
          postCallTail();
        }
      } else {
        // 静态函数名被调（`f(...)`）不是函数名作值，跳过将其送入 IdentExpr 泛型作值检查
        const isStaticFnCallee = e.callee.kind === "IdentExpr" && !env.has(e.callee.name) && dc.in.idx.fns.has(identName(e.callee));
        if (!isStaticFnCallee) {
          if (workStack !== undefined) {
            workStack.push({ kind: "post", run: postCallTail });
            workStack.push({ kind: "rules", e: e.callee, expected0: null, env, discarded: false });
          } else {
            checkRules(dc, e.callee, null, env);
            postCallTail();
          }
        } else {
          postCallTail();
        }
      }
      return;
    }
    case "ConstructExpr": {
      checkConstruct(dc, e, env, dc.state.newStackOperand === e);
      const h = e.head;
      // B5：长度表达式内的构造（如 [n]u8 字面量）同样走完整检查——
      // 嵌套构造的 newStackOperand !== e，动态长度按 E0344 拦。
      // 数组长度是常量求值位（E0344；`const N: usize` 作长度合法，语料 E0344-P1），不是兼容位：只按 isize 给字面量定型
      if (h.kind === "ArrayHead") checkRules(dc, h.len, ISIZE, env);
      if (e.init.kind === "PosInits") {
        const want = h.kind === "ScalarHead"
          ? { kind: "TypeName", path: [h.name], segArgs: [[]], span: h.span } as TypeName
          : h.kind === "ArrayHead" ? h.elem : OPAQUE;
        for (const a of e.init.items) {
          // S5b1-5（第 8 类值位置）：位置初始化项走 check（OPAQUE 自退同旧闸）
          check(dc, a, want, env, "构造初始化项");
        }
      } else if (e.init.kind === "FieldInits") {
          const resolvedHead = h.kind === "RecordHead" ? expandTypeAlias(dc, h.type) : null;
        const headTy = resolvedHead?.kind === "TypeName" ? resolvedHead : (h.kind === "RecordHead" ? h.type : null);
        const st = headTy !== null ? dc.in.idx.structs.get(nomName(headTy)) : undefined;
        const stBoundsMap = new Map<string, readonly ResolvedTraitBound[]>();
        for (const tp of st?.typeParams ?? []) {
          const exp = expandTypeParamConstraints(tp, dc.in.idx.boundAliasCtx);
          if (exp.traits.length > 0) stBoundsMap.set(tp.name, exp.traits);
        }
        const stCandSets = st ? extractCandidateSets(dc, st.typeParams, undefined, false) : new Map<string, CandSet>();
        // R3-B2：构造头实参逐形参求解——头写出的实参 → 标注位实参 → 按字段声明类型与初值类型统一推导（`A { d: b }` 推 `N:=3`）
        const expForCtor: TypeExpr | null = (() => {
          if (expected === null || expected === OPAQUE) return null;
          let w: TypeExpr | null = expandTypeAlias(dc, expected) ?? expected;
          if (w.kind === "TypeResult") w = expandTypeAlias(dc, w.ok) ?? w.ok;
          if (w !== null && w.kind === "TypeNullable") w = expandTypeAlias(dc, w.inner) ?? w.inner;
          return w;
        })();
        const ctorArgs: (TypeExpr | undefined)[] | null = (() => {
          if (!st || st.typeParams.length === 0) return null;
          const headArgs = headTy?.segArgs[headTy.segArgs.length - 1] ?? [];
          const expArgs = (expForCtor?.kind === "TypeName" && headTy !== null && nomName(expForCtor) === nomName(headTy))
            ? (expForCtor.segArgs[expForCtor.segArgs.length - 1] ?? [])
            : [];
          const out: (TypeExpr | undefined)[] = st.typeParams.map((_, i) => headArgs[i] ?? expArgs[i]);
          if (e.init.kind !== "FieldInits") return out;
          const stFields = st.members.filter((m): m is Extract<typeof m, { kind: "FieldDecl" }> => m.kind === "FieldDecl");
          for (let ti = 0; ti < st.typeParams.length; ti++) {
            if (out[ti] !== undefined) continue;
            const inferred = inferCtorFieldArg(dc, stFields, e.init.items, st.typeParams[ti]!, env);
            if (inferred !== null && !tyHasOpaque(inferred)) out[ti] = inferred;
          }
          return out;
        })();
        // 记录变体字段类型单趟按统一实例化求解
        const vInfo = st === undefined && h.kind === "RecordHead" && headTy !== null ? variantOf(dc, headTy) : null;
        const vOwnerTps = vInfo?.owner.kind === "EnumDecl" ? vInfo.owner.typeParams : [];
        const variantInst = (() => {
          if (vInfo === null || vInfo === undefined || vOwnerTps.length === 0) return null;
          const payload = vInfo.variant.recordPayload ?? [];
          const ownerPat: TypeExpr = variantOwnerTypeName(
            vInfo,
            vOwnerTps.map((tp) => ({ kind: "TypeName", path: [tp.name], segArgs: [[]], span: e.span } as TypeExpr)),
            e.span,
          );
          const headArgs = headTy?.segArgs[headTy.segArgs.length - 1] ?? [];
          const fieldExprs = e.init.kind === "FieldInits" ? e.init.items : [];
          return instantiateSig(dc, 
            e.span, `${vInfo.ownerName}.${vInfo.variant.name}`, vOwnerTps,
            headArgs.length > 0 ? headArgs : undefined,
            payload.map((f) => f.type),
            fieldExprs.map((fi) => fi.value !== null
              ? (expandTypeAlias(dc, resolveExprType(dc, fi.value!, env, { allowFallback: false })) ?? null)
              : null),
            ownerPat, expForCtor,
            undefined, undefined,
            collectArgInfers(dc, fieldExprs.map((fi) => fi.value), env),
          );
        })();
        const variantArgs: readonly TypeExpr[] | null = variantInst?.args ?? null;
        // 设计卡 FC-11（关闭 D331）：单趟提交泛型构造 e.inst.ctor，并在 e.ty 缺失或含 <opaque> 时同步提交自身 e.ty（避免覆写已有非占位 e.ty）
        if (st !== undefined && st.typeParams.length > 0 && ctorArgs !== null && headTy !== null) {
          const stUndet = ctorArgs.map((a) => a === undefined);
          if (!reportUndetInst(dc, e, stUndet)) {
            const resolved = ctorArgs as TypeExpr[];
            writeCtorInst(e, resolved);
            const eMissingTyArgs =
              e.ty !== undefined &&
              e.ty.kind === "TypeName" &&
              nomName(e.ty) === nomName(headTy) &&
              (e.ty.segArgs[e.ty.segArgs.length - 1]?.length ?? 0) < resolved.length;
            if (e.ty === undefined || tyHasOpaque(e.ty) || eMissingTyArgs) {
              commitTy(dc, e, { ...headTy, segArgs: [...headTy.segArgs.slice(0, -1), resolved] });
            }
          }
        }
        if (variantInst !== null && vInfo !== null && vInfo !== undefined) {
          const vUndet = variantInst.undet.map((u, i) => u || undetMaskOf(dc, variantInst.args, vOwnerTps)[i]!);
          if (!reportUndetInst(dc, e, vUndet)) {
            writeCtorInst(e, variantInst.args);
            if (e.ty === undefined || tyHasOpaque(e.ty)) {
              commitTy(dc, e, variantOwnerTypeName(vInfo, variantInst.args, h.span));
            }
          }
        }
        const fieldType = (name: string): TypeExpr | null => {
          if (h.kind !== "RecordHead" || headTy === null) return null;
            if (st) {
            const f = st.members.find((m) => m.kind === "FieldDecl" && m.name === name);
            if (f?.kind === "FieldDecl") {
              const rawFt = f.type;
              if (rawFt.kind === "TypeName" && rawFt.path.length === 1) {
                const ti = st.typeParams.findIndex((tp) => tp.name === rawFt.path[0]);
                if (ti >= 0) {
                  // 推不出实参时回落形参自身类型（`d: T` 仍为 `T`），保持 fail-closed 而非 OPAQUE 放行
                  return ctorArgs?.[ti]
                    ?? ({ kind: "TypeName", path: [st.typeParams[ti]!.name], segArgs: [[]], span: rawFt.span } as TypeExpr);
                }
              }
              // 二次复验 R-B2：非裸名字段类型（`[N]u8` 等）也要按实例实参替换——const 形参经 lenExpr 换名
              // R3-B2：省略实参的构造头按 ctorArgs 推导结果替换（`A { d: b }` 的 `d` 期望 `[3]u8`）
              const subst = ctorArgs?.map((a, i) => a ?? ({ kind: "TypeName", path: [st.typeParams[i]!.name], segArgs: [[]], span: f.type.span } as TypeExpr));
              return st.typeParams.length > 0 && subst !== null && subst !== undefined
                ? substTypeParams(rawFt, st.typeParams, subst, assocTraitLookup(dc.in.idx))
                : rawFt;
            }
            return null;
          }
          const f = vInfo?.variant.recordPayload?.find((x) => x.name === name);
          return variantArgs !== null && f !== undefined && vOwnerTps.length > 0
            ? substTypeParams(f.type, vOwnerTps, variantArgs, assocTraitLookup(dc.in.idx))
            : f?.type ?? null;
        };
        // 字段类型不可见（头未解析或字段未知，E0315/E0314 已按其码报出）→ OPAQUE 不连坐 E0312
        const checkedBounds = new Set<string>();
        for (const fi of e.init.items) {
          if (!fi.value) continue;
          const ft = fieldType(fi.name);
          if (st && st.typeParams.length > 0) {
            const fDecl = st.members.find((m) => m.kind === "FieldDecl" && m.name === fi.name);
            // R3：仅对裸类型形参字段（`v: T`）用初值类型核对形参约束，投影字段（`v: T.Item`）不误按 `T` 的约束核对
            if (fDecl?.kind === "FieldDecl" && fDecl.type.kind === "TypeName" && fDecl.type.path.length === 1 && (fDecl.type.segArgs[0]?.length ?? 0) === 0) {
              const tpName = fDecl.type.path[0];
              const isTp = st.typeParams.some((tp) => !tp.isConst && tp.name === tpName);
              const reqSet = stCandSets.get(tpName);
              const reqBounds = stBoundsMap.get(tpName);
              if (isTp && !checkedBounds.has(tpName)) {
                const valTy = synth(dc, fi.value, env) ?? ft;
                if (valTy !== null) {
                  const valResolved = expandTypeAlias(dc, valTy) ?? valTy;
                  if (isExclusiveViewType(dc.in.predIx, valResolved) === "yes") {
                    diag(dc, E0515, `\`${st.name}\` 构造字段 \`${fi.name}\` 的类型 \`${showType(dc, valResolved)}\` 是独占视图，违反泛型形参 \`${tpName}\` 的隐式 \`¬IsExclusiveView\` 约束（P-38 Q10）`, fi.value.span);
                    checkedBounds.add(tpName);
                  } else if (reqSet !== undefined || reqBounds !== undefined) {
                    if (reqSet !== undefined && !satisfiesCandidateSet(dc, valTy, reqSet, dc.state.ctx.typeParamSets)) {
                      diag(dc, E0515, `\`${st.name}\` 构造字段 \`${fi.name}\` 的类型 \`${showType(dc, valTy)}\` 不在形参 \`${tpName}\` 的候选类型集内`, fi.value.span);
                      checkedBounds.add(tpName);
                    }
                    for (const tr of reqBounds ?? []) {
                      if (!satisfiesTrait(dc, valTy, tr.key, dc.state.ctx.typeParams)) {
                        const srcNote = tr.sourceAlias !== null ? `（来自约束别名 \`${tr.sourceAlias}\`）` : "";
                        diag(dc, E0515, `\`${st.name}\` 构造字段 \`${fi.name}\` 的类型 \`${showType(dc, valTy)}\` 不满足 \`${tr.displayName}\` 约束${srcNote}`, fi.value.span);
                        checkedBounds.add(tpName);
                      }
                    }
                  }
                }
              }
            }
          }
          // S5b1-5（第 8 类值位置）：构造字段初值走 check（OPAQUE 自退同旧闸）
          check(dc, fi.value, ft ?? OPAQUE, env, `字段 ${fi.name}`);
          }
      } else if (e.init.kind === "FillInit") {
        const want = h.kind === "ArrayHead" ? h.elem
            : h.kind === "RecordHead"
            ? (dc.in.idx.structs.get(nomName(h.type))?.members.find((m) => m.kind === "FieldDecl" && m.name === "fill") as { type: TypeExpr } | undefined)?.type
              ?? variantOf(dc, h.type)?.variant.recordPayload?.find((x) => x.name === "fill")?.type
              ?? OPAQUE
            : OPAQUE;
        // S5b1-5（第 8 类值位置）：填充值走 check——fill 与初始化项同权（S2.1 验收 B4）
        check(dc, e.init.value, want, env, "填充值");
      }
      return;
      }
      case "NewExpr":
      checkNewExprRules(dc, e, expected, env);
      return;
    case "ClosureExpr": {
      for (const c of e.captures) {
        if (c.init) {
          checkRules(dc, c.init, null, env);
          if (c.mode === "mut") {
            checkArenaMutPlaceUse(dc, c.init, (x) => synth(dc, x, env), c.span, "mut 捕获");
            checkWritableIndexChain(dc, c.init, env, c.span);
          }
        }
      }
      // D105：闭包体的环境是外层 env 的副本（closureBodyEnv），闭包里的一切绑定不泄漏到外层
      const cenv = closureBodyEnv(dc, e, env);
      checkGuardParamModes(dc, e.params);
      const saved = dc.state.ctx;
        dc.state.ctx = {
        ret: e.ret?.type ?? null,
        retError: e.ret?.error ?? undefined,
        nullableRet: e.ret === null || e.ret === undefined ? "unknown" : nullableRetOf(dc, e.ret.type),
        typeParams: saved.typeParams,
        typeParamSets: saved.typeParamSets,
        constParams: saved.constParams,
      };
      if (e.body.kind === "Block") {
        // R6-F1：块体即多行闭包，全出口须显式 return；单行简写为 `=> expr` 表达式体（S1.1 验收 B3，撤销尾值块豁免）
        // 台账 D267：多行闭包块体与具名函数（decl_rules.ts visitFn）走同一丢弃块尾入口（tailExpected = null）
        if (e.ret !== null && scalarOf(e.ret.type) !== "void") checkReturnExits(dc, "闭包", e.ret.type, e.body, e.span, cenv, false);
        blockLits(dc, e.body, null, cenv);
      } else {
          // S5b1-5（第 6 类值位置）：箭头体，去向是闭包返回类型
        check(dc, 
          e.body,
          e.ret !== null && e.ret !== undefined && e.ret.error !== null
            ? ({ kind: "TypeResult", ok: e.ret.type, error: e.ret.error, span: e.span } as TypeExpr)
            : e.ret?.type ?? null,
            cenv,
          "闭包返回值",
        );
      }
      dc.state.ctx = saved;
      return;
      }
    case "IndexExpr": {
      const btSyn = synth(dc, e.target, env);
      const bt0 = btSyn ?? resolveExprType(dc, e.target, env, { allowFallback: true });
      const postIndex = (): void => {
        if (isArenaRef(bt0)) {
          putCallCallee(e, { kind: "builtin", recvMode: null, label: "[]" });
          const idxTy = synth(dc, e.index, env);
          const isRangeIdx =
            (e.index.kind === "BinaryExpr" && (e.index.op === ".." || e.index.op === "..=")) ||
            (idxTy?.kind === "TypeName" && (nomName(idxTy) === "Range" || nomName(idxTy) === "RangeInclusive"));
          if (!isRangeIdx) {
            reportArenaDirectIndex(dc, bt0, false, e.span);
          }
          checkIndexExpr(dc, e.index, env);
          return;
        }
        const bt = bt0?.kind === "TypeRef" && (bt0.ctor === "heap" || isStrongGc(bt0)) ? (expandTypeAlias(dc, bt0.inner) ?? bt0.inner) : bt0;
        if (bt?.kind === "TypeName") {
          const tname = nomName(bt);
          // 设计卡 §3.5：用户 `[]` 经唯一入口 opCallOf
          const ir = opCallOf(dc, bt, "[]", 2, e.span, { node: e });
          if (ir.k === "user") {
            // S5e：用户 `[]` 算符的下标是算符调用的实参（S5 设计 §4 表第 5 类，core/01 §1.4 第 1 条），与 `[]=`（D32）同样
            // 走 check：兼容判定、定型都在这里
            checkArgs(dc, null, ir.params, [e.index], env, () => "下标算符的实参");
            return;
          }
          if (ir.k === "declBad") {
            scheduleRules(dc, workStack, e.index, null, env);
            return;
          }
          const idxTy = synth(dc, e.index, env);
          const isRangeIdx =
            (e.index.kind === "BinaryExpr" && (e.index.op === ".." || e.index.op === "..=")) ||
            (idxTy?.kind === "TypeName" && (nomName(idxTy) === "Range" || nomName(idxTy) === "RangeInclusive"));
          // 失败关闭（防线 1）：用户名义类型 / 类型形参无提供者由 opCallOf 判为 missing；其余内建宿主查 BASE_BUILTIN_INDEX.builtinOps
          if (ir.k === "missing") {
            // 失败关闭（防线 1）：只报 E0339，下标不再按内建容器的 isize 规则判（不是内建容器，不叠报）
            diag(dc, E0339, missingOpMsg(dc, ir, "[]", `类型 \`${tname}\` 未实现下标读取运算符 \`@operator("[]")\``), e.span);
            scheduleRules(dc, workStack, e.index, null, env);
            return;
          }
          const hasBuiltinIndex =
            tname === "<opaque>" ||
            tname === "Self" ||
            lookupBuiltinOp(tname, isRangeIdx ? "slice_range" : "index_place") !== undefined;
          if (ir.k === "builtin" && !hasBuiltinIndex && BUILTIN_HOSTS.has(tname)) {
            if (!isRangeIdx && (tname === "String" || tname === "str" || tname === "literal")) {
              diag(dc, E0339, `字符串类型 \`${tname}\` 不提供单点下标 \`s[i]\`（P-31 #5A）；请改用区间切片 \`s[i..j]\`、\`.slice(...)\` 或 \`for ch in s\``, e.span);
            } else {
              diag(dc, E0339, `类型 \`${tname}\` 未实现下标读取运算符 \`@operator("[]")\``, e.span);
            }
            scheduleRules(dc, workStack, e.index, OPAQUE, env);
            return;
          }
        } else if (
          bt?.kind === "TypeSlice" ||
          bt?.kind === "TypeArray" ||
          (bt?.kind === "TypeRef" && bt.ctor === "borrow")
        ) {
          putCallCallee(e, { kind: "builtin", recvMode: null, label: "[]" });
        }
        // 下标位置按 isize 域（P-22 §4 裁定 3——u8/u32 等要写 `.as<isize>()`）
        checkIndexExpr(dc, e.index, env);
      };
      if (workStack !== undefined) {
        workStack.push({ kind: "post", run: postIndex });
        workStack.push({ kind: "rules", e: e.target, expected0: btSyn !== null ? null : bt0, env, discarded: false });
      } else {
        checkRules(dc, e.target, btSyn !== null ? null : bt0, env);
        postIndex();
      }
      return;
    }
    case "FieldExpr": {
      const isHost = typeHostNameOf(dc, e.target, env) !== null;
      const targetSyn = isHost ? null : synth(dc, e.target, env);
      const targetWant = isHost || targetSyn !== null ? null : resolveExprType(dc, e.target, env, { allowFallback: true });
      const postField = (): void => {
        checkFieldAccess(dc, e, env);
        // 模块限定泛型函数名作值（`mod.fn`）若无 fn 期望（未在 leafCompat 实例化）则当场报 E0345；iter fn 名不是值报 E0349
        const modGfd = modFnOf(dc, e);
        if (modGfd !== null && modGfd.isIter && !errReportedAt(dc, e.span)) {
          diag(dc, E0349, `\`iter fn ${modGfd.name}\` 不是普通函数值，不能脱离 \`for ... in <iter-call>\` 直接作值使用`, e.span);
          return;
        }
        if (modGfd !== null && modGfd.typeParams.length > 0 && e.inst?.call === undefined && !errReportedAt(dc, e.span)) {
          diag(dc, E0345, `泛型函数 \`${e.name}\` 作值须进入 fn 类型位置，由期望类型确定类型实参`, e.span);
          return;
        }
        if (modGfd !== null && modGfd.isSpin === true && modGfd.typeParams.length === 0 && e.inst?.call === undefined) {
          writeCallInst(e, { recvTy: null, implArgs: [], dictArgs: [], recvDicts: false });
          putCallCallee(e, { kind: "fn", fn: modGfd });
        }
        // 泛型枚举的单元变体 `O.N` 单趟按期望类型直写 e.inst.ctor 与 e.ty（已在 leafCompat 写入则不重复）
        const ceHost = e.kind === "FieldExpr" ? hostNameOf(dc, e.target) : null;
        const v = ceHost !== null && dc.in.idx.enums.has(ceHost)
          ? dc.in.idx.variants.get(`${ceHost}.${e.name}`)
          : undefined;
        const vTps = v !== undefined && v.owner.kind === "EnumDecl" ? v.owner.typeParams : [];
        if (v !== undefined && vTps.length > 0 && v.variant.tuplePayload === null && v.variant.recordPayload === null && e.inst?.ctor === undefined) {
          const exp = expected !== null && expected !== OPAQUE ? okWant(dc, expected) : null;
          if (exp !== null && exp.kind === "TypeName") {
            const eargs = exp.segArgs[exp.segArgs.length - 1] ?? [];
            if (eargs.length === vTps.length && !reportUndetInst(dc, e, undetMaskOf(dc, eargs, vTps))) {
              writeCtorInst(e, eargs);
              commitTy(dc, e, variantOwnerTypeName(v, eargs, e.span));
            }
          }
        }
      };
      if (workStack !== undefined) {
        workStack.push({ kind: "post", run: postField });
        workStack.push({ kind: "rules", e: e.target, expected0: targetWant, env, discarded: false });
      } else {
        checkRules(dc, e.target, targetWant, env);
        postField();
      }
      return;
    }
    case "IdentExpr": {
      // 设计卡 §3.4（R03 §3.4）：泛型函数名作值若未经 fn 期望实例化，单趟当场报 E0345（取代 decl_rules 整文件补扫）
      if (!env.has(e.name)) {
        const gfd = dc.in.idx.fns.get(identName(e));
        if (gfd !== undefined && gfd.isIter && !errReportedAt(dc, e.span)) {
          diag(dc, E0349, `\`iter fn ${gfd.name}\` 不是普通函数值，不能脱离 \`for ... in <iter-call>\` 直接作值使用`, e.span);
          return;
        }
        if (gfd !== undefined && gfd.typeParams.length > 0 && e.inst?.call === undefined && !errReportedAt(dc, e.span)) {
          diag(dc, E0345, `泛型函数 \`${e.name}\` 作值须进入 fn 类型位置，由期望类型确定类型实参`, e.span);
        }
        if (gfd !== undefined && gfd.isSpin === true && gfd.typeParams.length === 0 && e.inst?.call === undefined) {
          writeCallInst(e, { recvTy: null, implArgs: [], dictArgs: [], recvDicts: false });
          putCallCallee(e, { kind: "fn", fn: gfd });
        }
      }
      return;
    }
    case "OptChainExpr": {
      assertSettled(dc, e, env);
      if (workStack !== undefined) {
        workStack.push({ kind: "post", run: () => checkFieldAccess(dc, e, env) });
        workStack.push({ kind: "rules", e: e.target, expected0: null, env, discarded: false });
      } else {
        checkRules(dc, e.target, null, env);
        checkFieldAccess(dc, e, env);
      }
      return;
    }
    case "DivergeExpr":
      // S5e（S5 设计 §4 表第 6 类，覆盖不变式）：`x ?? return e` 的 `e` 与 `return` 语句同一去向——函数的返回类型 `T ! E`
      if (e.form === "return" && e.value !== null) {
        if (dc.state.ctx.isIterFn === true) {
          diag(dc, E0345, `\`iter fn\` 体内提前结束只能写裸 \`return\`，不能携带返回值（产出元素请写 \`yield expr\`）`, e.span);
          checkRules(dc, e.value, null, env);
          return;
        }
        check(dc, 
          e.value,
          dc.state.ctx.ret !== null && dc.state.ctx.retError !== undefined
            ? ({ kind: "TypeResult", ok: dc.state.ctx.ret, error: dc.state.ctx.retError, span: e.span } as TypeExpr)
            : dc.state.ctx.ret,
          env,
          "返回值",
        );
      }
      commitTy(dc, e, { kind: "TypeName", path: ["never"], segArgs: [[]], span: e.span } as TypeExpr);
      return;
    case "PropagateExpr": {
      const postPropagate = (): void => {
        const it = synth(dc, e.inner, env);
        const ix = it === null ? null : expandTypeAlias(dc, it) ?? it;
        if (ix?.kind === "TypeResult") checkErrorChannel(dc, "`expr?`", errorNamesOf(ix.error), e.span);
        // D90（core/04 §4）：作用于 `T?` 的 `expr?` 在 null 时以 null 提前返回，当前函数 / 闭包的返回类型须可空
        if (ix?.kind === "TypeNullable" && dc.state.ctx.nullableRet === "no") {
          diag(dc, E0345, `\`expr?\` 作用于可空值，null 时以 null 提前返回，但当前函数的返回类型不可空（返回类型须是 \`T?\`）`, e.span);
        }
      };
      if (workStack !== undefined) {
        workStack.push({ kind: "post", run: postPropagate });
        workStack.push({ kind: "rules", e: e.inner, expected0: expected, env, discarded: false });
      } else {
        checkRules(dc, e.inner, expected, env);
        postPropagate();
      }
      return;
    }
    case "TupleExpr": case "ArrayLitExpr":
      checkLitContainer(dc, e, expected, env);
      return;
    case "CastExpr": {
      // 设计卡 FC-11（关闭 D348）与 FC-6：.as<T>() 接收者恒为值位（强制复位 discard），经求解器收集任意接收者（含四壳）并提交 ty
      const ttSyn = synth(dc, e.target, env);
      const tt = ttSyn ?? resolveExprType(dc, e.target, env, { allowFallback: true });
      const postCast = (): void => {
        if (tt !== null) {
          const toResolved = expandTypeAlias(dc, e.toType) ?? e.toType;
          commitTy(dc, e, e.checked ? SOLVER_EXPR_HOOKS.wrapCastChecked(toResolved, e.span) : toResolved);
        }
      };
      if (exprShellOf(e.target) !== null) {
        checkNode(dc, e.target, null, env, "as 转换接收者", false);
        postCast();
      } else if (workStack !== undefined) {
        workStack.push({ kind: "post", run: postCast });
        workStack.push({ kind: "rules", e: e.target, expected0: ttSyn !== null ? null : tt, env, discarded: false });
      } else {
        checkRules(dc, e.target, ttSyn !== null ? null : tt, env, false);
        postCast();
      }
      return;
    }
    case "AwaitExpr": scheduleRules(dc, workStack, e.inner, null, env); return;
    case "ConstBlockExpr": checkConstBlockNode(dc, e, expected, env, "const 块", discarded); return;
    default: {
      for (const [key, val] of Object.entries(e as unknown as Record<string, unknown>)) {
        if (NON_CHILD_KEYS.has(key)) continue;
        if (val === null || typeof val !== "object") continue;
        for (const item of Array.isArray(val) ? val : [val]) {
          if (typeof (item as { kind?: string }).kind === "string" && EXPR_KINDS.has((item as { kind: string }).kind)) {
            checkRules(dc, item as Expr, null, env);
          }
        }
      }
      return;
    }
  }
}

/**
 * 壳的成功侧（`catch` 的被检式剥 `! E` 或 `?`，`??` 左侧只剥 `?`）进同一个去向：与其他叶子同一套——擦除校验在叶子上，
 * 转换链记在成功侧表达式上（链作用于剥出来的值，下游按它计算擦除边，P-25 DO-1）
 */
export function unwrapCompat(dc: DeclCheckCtx, x: Expr, form: Shell["form"], want: TypeExpr, env: ReadonlyMap<string, TypeExpr>, where: string): void {
  const it = expandTypeAlias(dc, synth(dc, x, env));
  const ok = it?.kind === "TypeNullable" ? it.inner : form === "catch" && it?.kind === "TypeResult" ? it.ok : it;
  if (ok === null || ok === undefined) {
      if (form === "catch" || !literalOnly(x)) reportUnprovable(dc, want, x, env, where);
    return;
  }
  checkErasureLeaf(dc, want, x, ok);
  noteCompat(dc, compatCo(dc, want, ok), x, want, ok, where);
}

/**
 * 设计卡 §3.3：控制流四壳统一收口入口 `collectShell`，按三态 `ShellContext`（expected / value / discard）驱动：
 * - 守住 FC-6（discard 仅沿壳值臂透传，条件/被测式/守卫/值操作数强制复位为 value）；
 * - 守住 FC-7（coerce 仅挂各臂叶子，绝不挂在壳节点自身）；
 * - 守住 FC-8（MatchExpr 穷尽与 never 分离；CatchExpr 值类型恒取成功侧解包型）。
 */
/**
 * S3-Spin-2（R19 §2.7 / 设计卡 FC-2）：校验普通泛型 `@spin if` 谓词条件树，并为条件节点提交 `bool` 类型。
 * - `IsTestExpr.target` 必须是当前词法作用域声明的普通泛型类型形参（排除 `Self`、局部值遮蔽、常量形参、具体类型/Trait）；
 *   该目标节点是类型形参占位，不写入值 `ty`（由 `ty_coverage.ts` 结构性豁免）。
 * - `IsTestExpr.pattern` 必须是 10 项闭合内建谓词之一的无修饰 `PatternBinding`。
 */
function checkSpinPredCond(dc: DeclCheckCtx, cond: Expr, env: ReadonlyMap<string, TypeExpr>): void {
  switch (cond.kind) {
    case "LiteralExpr":
      if (cond.litKind === "bool") {
        commitTy(dc, cond, BOOL);
        return;
      }
      commitTy(dc, cond, BOOL);
      diag(dc, E0344, "`@spin if` 泛型谓词条件仅允许 `bool` 常量与 `T is <Pred>` 的逻辑组合", cond.span);
      return;
    case "UnaryExpr":
      commitTy(dc, cond, BOOL);
      if (cond.op === "!") {
        checkSpinPredCond(dc, cond.operand, env);
        return;
      }
      diag(dc, E0344, `\`@spin if\` 泛型谓词条件不支持一元运算符 \`${cond.op}\``, cond.span);
      return;
    case "BinaryExpr":
      commitTy(dc, cond, BOOL);
      if (cond.op === "&&" || cond.op === "||") {
        checkSpinPredCond(dc, cond.left, env);
        checkSpinPredCond(dc, cond.right, env);
        return;
      }
      diag(dc, E0344, `\`@spin if\` 泛型谓词条件不支持二元运算符 \`${cond.op}\`（仅允许 \`&&\` / \`||\`）`, cond.span);
      return;
    case "IsTestExpr": {
      commitTy(dc, cond, BOOL);
      if (cond.target.kind !== "IdentExpr") {
        diag(dc, E0344, "`@spin if` 泛型谓词目标必须是当前作用域内的普通类型形参名", cond.target.span);
      } else {
        const tname = cond.target.name;
        if (tname === "Self") {
          diag(dc, E0344, "`@spin if` 普通泛型谓词不允许对 `Self` 求值（S3-Spin-2 仅支持显式声明的类型形参）", cond.target.span);
        } else if (env.has(tname)) {
          diag(dc, E0344, `\`@spin if\` 谓词目标 \`${tname}\` 已被局部值绑定遮蔽，不是泛型类型形参`, cond.target.span);
        } else if (dc.state.ctx.constParams.has(tname)) {
          diag(dc, E0344, `\`@spin if\` 谓词目标 \`${tname}\` 是常量泛型参数，不能用于类型谓词查询`, cond.target.span);
        } else if (!dc.state.ctx.typeParams.has(tname)) {
          if (!errReportedAt(dc, cond.target.span)) {
            diag(dc, E0344, `\`@spin if\` 谓词目标 \`${tname}\` 必须是当前词法作用域声明的普通泛型类型形参`, cond.target.span);
          }
        }
      }
      const predName = spinPredNameOfPattern(cond.pattern);
      if (predName === null || !SPIN_GENERIC_PREDICATE_BIT.has(predName)) {
        diag(
          dc,
          E0344,
          "`@spin if` 泛型谓词仅允许 10 项闭合内建谓词（TrivialCopy / UniqueMove / SharedValue / NeedsDrop / GcTrace / Send / Sync / ArenaStorable / TreeOnly / DomainBound）",
          cond.pattern.span,
        );
      }
      return;
    }
    default:
      commitTy(dc, cond, BOOL);
      if (!errReportedAt(dc, cond.span)) {
        diag(dc, E0344, "`@spin if` 泛型谓词条件仅允许 `T is <Pred>` 及其 `!` / `&&` / `||` 逻辑组合", cond.span);
      }
      return;
  }
}

export function collectShell(dc: DeclCheckCtx, e: Expr, sh: Shell, ctx: ShellContext, env: Map<string, TypeExpr>): void {
  const discarded = ctx.kind === "discard";
  const want = ctx.kind === "expected" ? ctx.want : null;
  const where = ctx.kind === "expected" ? ctx.where : ctx.kind === "value" ? ctx.where : undefined;
  const expected = want !== null ? okWant(dc, want) : null;
  const unified = ctx.kind === "expected" && where !== undefined && compatOn(dc, want, e, env);
  const voidOk = (w: TypeExpr | null): boolean => {
    const x = expandTypeAlias(dc, w);
    return x !== null && x.kind === "TypeName" && (nomName(x) === "void" || nomName(x) === "<opaque>");
  };
  commitValueTy(dc, e, expected, env);
  if (e.kind === "SpinExpr" && e.form === "if" && e.cond !== null) {
    checkSpinPredCond(dc, e.cond, env);
  }
  let st: TypeExpr = OPAQUE;
  let armWant: TypeExpr | null = expected;
  if (sh.scrutinee !== null) {
    // 设计卡 FC-6：match 被匹配值强制复位为值位（非丢弃）
    const stSyn = synth(dc, sh.scrutinee, env);
    const st0 = stSyn ?? resolveExprType(dc, sh.scrutinee, env, { allowFallback: true });
    checkRules(dc, sh.scrutinee, stSyn !== null ? null : st0, env, false);
    checkExhaustive(dc, e as MatchExpr, env);
    if (st0 === null && !literalOnly(sh.scrutinee)) reportUnprovable(dc, null, sh.scrutinee, env, "match 被匹配值");
    st = st0 ?? OPAQUE;
  }
  if (!unified && !discarded && expected === null && (sh.form === "if" || sh.form === "match")) {
    const merged = solveShellValueJoin(dc, e, sh, env, SOLVER_EXPR_HOOKS);
    if (merged !== null && !isNeverTy(merged) && !voidOk(merged)) {
      armWant = merged;
      commitValueTy(dc, e, merged, env);
    }
  }
  for (const a of sh.arms) {
    if (a.kind === "missing") {
      if (unified && !voidOk(want) && !(e.kind === "SpinExpr" && errReportedAt(dc, e.span))) {
          diag(dc, E0345, `${where}：值位 \`${e.kind === "SpinExpr" ? "@spin if" : "if"}\` 缺少 else 分支，false 侧按 void 进入 \`${showType(dc, want!)}\` 位置`, e.span);
      }
      continue;
      }
    if (a.kind === "unwrap") {
      if (unified) unwrapCompat(dc, a.expr, sh.form, want!, env, where!);
      if (sh.form === "catch") {
        // 设计卡 FC-6：catch 被检式恒为值位（非丢弃）
        checkRules(dc, a.expr, expected, env, false);
        if (expected === null) {
          if (!discarded) {
            const lt = expandTypeAlias(dc, synth(dc, a.expr, env));
            const okTy = lt?.kind === "TypeResult" ? lt.ok : lt?.kind === "TypeNullable" ? lt.inner : lt;
            if (okTy !== null && okTy !== undefined && !isNeverTy(okTy) && !voidOk(okTy)) armWant = okTy;
          }
          if (!probing()) commitDiscardedTy(dc, a.expr, env);
        }
      } else {
        // ?? 左侧恒为值位（非丢弃），右侧在值位取 want 或左侧解包型、丢弃位不下推
        const lt = synth(dc, a.expr, env);
        const nullWant: TypeExpr | null =
          expected !== null
            ? ({ kind: "TypeNullable", inner: expected, span: a.expr.span } as TypeExpr)
            : (lt !== null && lt !== undefined ? lt : null);
        checkRules(dc, a.expr, nullWant, env, false);
        armWant = discarded ? null : (expected ?? (lt?.kind === "TypeNullable" ? lt.inner : lt));
      }
      continue;
    }
    const aenv = new Map(env);
    if (a.scope.kind === "cond") {
      // 设计卡 FC-6：if 条件恒复位为值位（bool）
      check(dc, a.scope.cond, BOOL, env, "if 条件");
      bindCond(dc, a.scope.cond, aenv);
    } else if (a.scope.kind === "pattern") {
      checkPattern(dc, a.scope.pattern, st);
      checkPatternShape(dc, a.scope.pattern, st, 0, sh.form === "match");
      bindPattern(dc, a.scope.pattern, st, aenv);
    } else if (a.scope.kind === "catch" && a.scope.binder !== null) {
      const bt = catchBinderTy(dc, a.scope.inner, env, e.span);
      aenv.set(a.scope.binder, bt);
      const catchNode = a.scope.node;
      effect(() => { (catchNode as { binderTy?: TypeExpr }).binderTy = normalizeTy(dc, bt) ?? bt; });
    }
    // 设计卡 FC-6：match 守卫恒复位为值位（bool）
    if (a.scope.kind === "pattern" && a.scope.guard !== null) check(dc, a.scope.guard, BOOL, aenv, "match 守卫");
    const useEnv0 = a.scope.kind === "outer" || (a.scope.kind === "catch" && a.scope.binder === null) ? env : aenv;
    const useEnv = a.kind === "block" ? new Map(useEnv0) : useEnv0;
    if (unified) {
      if (a.kind === "block") {
        for (const st of a.block.stmts) stmtCheck(dc, st, useEnv);
        if (a.block.tail !== null) checkNode(dc, a.block.tail, want, useEnv, where!);
        else if (!blockDiverges(dc, a.block, useEnv) && !voidOk(want)) {
            diag(dc, E0345, `${where}：分支块没有尾值，void 不能进入 \`${showType(dc, want!)}\` 位置`, a.block.span);
        }
      } else checkNode(dc, a.expr, want, useEnv, where!);
      continue;
    }
    if (!unified && !discarded && armWant !== null && armWant !== OPAQUE && !voidOk(armWant) && (sh.form === "if" || sh.form === "match" || sh.form === "catch")) {
      if (a.kind === "block") {
        for (const st of a.block.stmts) stmtCheck(dc, st, useEnv);
        if (a.block.tail !== null) {
          checkNode(dc, a.block.tail, armWant, useEnv, `${sh.form} 分支`);
        }
      } else {
        checkNode(dc, a.expr, armWant, useEnv, `${sh.form} 分支`);
      }
      continue;
    }
    if (a.kind === "block") blockLits(dc, a.block, armWant, useEnv, discarded);
    else {
      checkRules(dc, a.expr, armWant, useEnv, discarded);
      if (!probing()) {
        if (discarded || armWant === null) commitDiscardedTy(dc, a.expr, useEnv);
        if (discarded) warnDiscardedDeref(dc, a.expr);
      }
    }
  }
}

/** 薄兼容桥接：将既有 checkShellRules 调用统一转换为三态 ShellContext 交由 collectShell */
export function checkShellRules(dc: DeclCheckCtx, e: Expr, sh: Shell, expected0: TypeExpr | null, env: Map<string, TypeExpr>, where?: string, discarded = false): void {
  const ctx: ShellContext = discarded
    ? { kind: "discard" }
    : expected0 !== null
      ? { kind: "expected", want: expected0, ...(where !== undefined ? { where } : {}) }
      : { kind: "value", ...(where !== undefined ? { where } : {}) };
  collectShell(dc, e, sh, ctx, env);
}

export const blockLits = (dc: DeclCheckCtx, b: Block, tailExpected: TypeExpr | null, env0: Map<string, TypeExpr>, discarded = tailExpected === null): void => {
  // D105：块有自己的作用域，块内绑定写进副本，不写进调用方给的 env（else 块、guard 的 else 块、无绑定名的 catch 体、mask / uncheck 块
  // 此前直接用外层 env）。调用方想让块外可见的绑定（guard 条件的绑定）在块之外自己写
  const env = new Map(env0);
  for (const s of b.stmts) stmtCheck(dc, s, env);
  if (b.tail) {
    checkRules(dc, b.tail, tailExpected, env, discarded);
    if (discarded || tailExpected === null) commitDiscardedTy(dc, b.tail, env);
    if (discarded) warnDiscardedDeref(dc, b.tail);
  }
};

function checkWithDiscard(dc: DeclCheckCtx, e: Expr, want: TypeExpr | null, env: Map<string, TypeExpr>, where: string, discarded: boolean): void {
  // S5b1-8（台账 D33）：自检模式下，同一趟检查先在探阶段以真实 env 的副本跑一遍，断言零效应
  if (probeInvariantCheck.on && !probing()) {
    probeGuard(dc, e, () => checkNode(dc, e, want, new Map(env), where, discarded));
  }
  const savedPending = dc.state.pendingUnprovable;
  const pending: { msg: string; span: SourceSpan }[] = [];
  dc.state.pendingUnprovable = pending;
  try {
    checkNode(dc, e, want, env, where, discarded);
  } finally {
    dc.state.pendingUnprovable = savedPending;
  }
  // S5e（覆盖不变式，S5 设计 §3.3）：check 处理的值节点都要带 `ty`——兼容判定与规则检查没写到的（期望为空的位置，
  // 如 `drop` 目标、表达式语句里的标识符），按自下而上推出的类型补写（synth 递归经过的子节点一并写上）
  fillExtOpaque(dc, e, env);
  // S5b3-3（台账 D17）：兼容判定推不出类型的位置，规则检查若已报出实体级诊断（E0339、E0515 等）就不再级联 E0348
  for (const p of pending) {
    if (errReportedAt(dc, p.span)) skip("E0348", "reported", siteOf(p.span));
    else diag(dc, E0348, p.msg, p.span);
  }
}

/**
 * S5b1-3：`check`（S5 设计 §4.1 的 checkExprWithWant）——带期望类型的唯一检查入口（对外 5 参签名不变）。
 * S5e 起是单趟（checkNode）：控制流壳、`own`、同形的元组 / 数组字面量在这里下推，到叶子先兼容判定（leafCompat）、
 * 后规则检查（checkRules）。推不出类型的 E0348 挂起到整趟结束再结算（台账 D17）。
 */
export function check(dc: DeclCheckCtx, e: Expr, want: TypeExpr | null, env: Map<string, TypeExpr>, where: string): void {
  checkWithDiscard(dc, e, want, env, where, false);
}

/** 兼容判定是否适用：有期望类型、不是 OPAQUE，且值里没有 iter fn 调用（E0349 已报，不是值） */
export function compatOn(dc: DeclCheckCtx, want: TypeExpr | null, e: Expr, env: ReadonlyMap<string, TypeExpr>): want is TypeExpr {
  if (want === null || want === OPAQUE) return false;
    if (want.kind === "TypeName" && nomName(want) === "<opaque>") return false;
  return !containsIterCall(dc, e, env);
}

function findConstBlockOuterCaptures(
  dc: DeclCheckCtx,
  block: Block,
  outerEnv: ReadonlyMap<string, TypeExpr>,
): { readonly name: string; readonly span: SourceSpan }[] {
  const captures: { readonly name: string; readonly span: SourceSpan }[] = [];
  const collectPat = (p: unknown, out: Set<string>): void => {
    if (p === null || typeof p !== "object") return;
    const pr = p as Record<string, unknown>;
    if (pr.kind === "PatternBinding" && typeof pr.name === "string") out.add(pr.name);
    for (const k of Object.keys(pr)) if (!NON_CHILD_KEYS.has(k)) collectPat(pr[k], out);
  };
  const isOuterRuntime = (name: string): boolean =>
    outerEnv.has(name) && !dc.state.ctx.constParams.has(name);
  const walk = (node: unknown, locals: ReadonlySet<string>): void => {
    if (node === null || node === undefined || typeof node !== "object") return;
    if (Array.isArray(node)) {
      for (const it of node) walk(it, locals);
      return;
    }
    const rec = node as Record<string, unknown>;
    const kind = typeof rec.kind === "string" ? rec.kind : "";
    if (kind === "Block") {
      const b = node as Block;
      const inner = new Set(locals);
      for (const st of b.stmts) {
        walk(st, inner);
        let cur: Stmt = st;
        while (cur.kind === "AnnotatedStmt") cur = cur.stmt;
        if (cur.kind === "VarStmt") inner.add(cur.name);
        else if (cur.kind === "ValStmt") collectPat(cur.pattern, inner);
        else if (cur.kind === "GuardStmt") walk(cur.cond, inner);
      }
      if (b.tail !== null) walk(b.tail, inner);
      return;
    }
    if (kind === "ForStmt") {
      const fs = node as Extract<Stmt, { kind: "ForStmt" }>;
      walk(fs.iter, locals);
      const inner = new Set(locals);
      if (fs.item !== null) inner.add(fs.item);
      if (fs.second !== null) inner.add(fs.second);
      if (fs.itemPattern !== null) collectPat(fs.itemPattern, inner);
      walk(fs.body, inner);
      return;
    }
    if (kind === "MatchArm") {
      const ma = node as MatchExpr["arms"][number];
      const inner = new Set(locals);
      collectPat(ma.pattern, inner);
      if (ma.guard !== null) walk(ma.guard, inner);
      walk(ma.body, inner);
      return;
    }
    if (kind === "SelfExpr") {
      if (!locals.has("self") && outerEnv.has("self")) {
        captures.push({ name: "self", span: (node as Expr).span });
      }
      return;
    }
    if (kind === "IdentExpr") {
      const ie = node as Extract<Expr, { kind: "IdentExpr" }>;
      if (!locals.has(ie.name) && isOuterRuntime(ie.name)) {
        captures.push({ name: ie.name, span: ie.span });
      }
      return;
    }
    if (kind === "AssignStmt") {
      const as = node as Extract<Stmt, { kind: "AssignStmt" }>;
      if (!locals.has(as.target.base) && isOuterRuntime(as.target.base)) {
        captures.push({ name: as.target.base, span: as.target.span });
      }
      for (const seg of as.target.path) if (seg.kind === "index") walk(seg.index, locals);
      walk(as.value, locals);
      return;
    }
    if (kind === "FieldExpr") {
      walk((node as Extract<Expr, { kind: "FieldExpr" }>).target, locals);
      return;
    }
    if (kind === "TypeName" || kind === "TypeArray" || kind === "TypeSlice" || kind === "TypeTuple" || kind === "TypeNullable" || kind === "TypeRef" || kind === "TypeResult" || kind === "TypeFn" || kind === "TypeDyn") {
      return;
    }
    for (const k of Object.keys(rec)) {
      if (NON_CHILD_KEYS.has(k)) continue;
      walk(rec[k], locals);
    }
  };
  walk(block, new Set());
  return captures;
}

function checkConstBlockNode(
  dc: DeclCheckCtx,
  e: Extract<Expr, { kind: "ConstBlockExpr" }>,
  want: TypeExpr | null,
  env: Map<string, TypeExpr>,
  where: string,
  discarded: boolean,
): void {
  const captures = findConstBlockOuterCaptures(dc, e.body, env);
  if (captures.length > 0) {
    for (const cap of captures) {
      if (!errReportedAt(dc, cap.span)) {
        diag(
          dc,
          E0344,
          `\`const { ... }\` 块禁止捕获外层运行期局部变量或形参 \`${cap.name}\`（R19 §3.2）`,
          cap.span,
        );
      }
    }
    if (want !== null) commitTy(dc, e, want);
    return;
  }

  const isoEnv = new Map<string, TypeExpr>(dc.state.ctx.constParams);
  const savedCtx = dc.state.ctx;
  dc.state.ctx = {
    ...savedCtx,
    ret: null,
    retError: undefined,
    nullableRet: "no",
    inConstBlock: true,
  };
  try {
    for (const s of e.body.stmts) stmtCheck(dc, s, isoEnv);
    if (e.body.tail !== null) {
      checkNode(dc, e.body.tail, want, isoEnv, where, discarded);
      if (discarded || want === null) commitDiscardedTy(dc, e.body.tail, isoEnv);
    }
  } finally {
    dc.state.ctx = savedCtx;
  }

  const voidTy: TypeExpr = { kind: "TypeName", path: ["void"], segArgs: [[]], span: e.span } as TypeName;
  const resTy = e.body.tail?.ty ?? want ?? voidTy;
  commitTy(dc, e, resTy);

  checkConstPurity(dc, e, "const_block");
  if (!errReportedAt(dc, e.span) && !isLiftableConstType(dc, resTy)) {
    diag(
      dc,
      E0355,
      `\`const { ... }\` 块的求值结果类型 \`${showType(dc, resTy)}\` 不在编译期可回填值域 \`(TrivialCopy ∧ ¬IsView) ∨ literal\` 内（R19 §3.2）`,
      e.span,
    );
    return;
  }
  if (!errReportedAt(dc, e.span) && !probing()) {
    evalConstBlockForCheck(dc, e, resTy, true);
  }
}

function checkNodeStep(
  dc: DeclCheckCtx,
  e: Expr,
  want: TypeExpr | null,
  env: Map<string, TypeExpr>,
  where: string,
  discarded: boolean,
  workStack?: CheckWorkItem[],
): void {
  if (e.kind === "ConstBlockExpr") {
    checkConstBlockNode(dc, e, want, env, where, discarded);
    return;
  }
  const sh = exprShellOf(e);
  if (sh !== null) { checkShellRules(dc, e, sh, want, env, where, discarded); return; }
  if (e.kind === "OwnExpr") {
    const postOwn = (): void => {
      // `own x` 不改变类型，节点的 `ty` 取内层的（提交阶段）
      effect(() => { const t = e.inner.ty; if (t !== undefined) (e as { ty?: TypeExpr }).ty = t; });
    };
    if (workStack !== undefined) {
      workStack.push({ kind: "post", run: postOwn });
      workStack.push({ kind: "check", e: e.inner, want, env, where, discarded, wrapPending: false });
    } else {
      checkNode(dc, e.inner, want, env, where, discarded);
      postOwn();
    }
    return;
  }
  if ((e.kind === "TupleExpr" || e.kind === "ArrayLitExpr") && compatOn(dc, want, e, env)) {
    const w = expandTypeAlias(dc, want) ?? want;
    const shaped = (t: TypeExpr): boolean =>
      (e.kind === "TupleExpr" && t.kind === "TypeTuple" && t.items.length === e.items.length) ||
      (e.kind === "ArrayLitExpr" && t.kind === "TypeArray");
    // 可空位里的元组 / 数组字面量：期望类型剥掉 `?` 逐位下放（S5 设计 §4 表第 9 类），字面量整体记 NullLift
    const wi = w.kind === "TypeNullable" ? expandTypeAlias(dc, w.inner) : null;
    if (wi !== null && wi !== undefined && shaped(wi)) {
      checkNode(dc, e, wi, env, where);
      effect(() => { (e as { coerce?: readonly Coercion[] }).coerce = [{ kind: "NullLift", to: w }]; });
      return;
    }
    if (shaped(w)) {
      commitValueTy(dc, e, w, env);
      if (w.kind === "TypeArray") {
        // 定长位置的长度按值比较（`[2]i64 = [1, 2, 3]` 拒；`[sizeof<T>()]` 经 CTFE 求值后比）
        const wl = w.len !== "" ? lenValOf(dc, w) : null;
        if (wl !== null && wl !== BigInt(e.items.length)) {
          diag(dc, E0345, `${where}：位置数组长度 ${e.items.length} 不能进入 \`[${w.len}]\` 位置`, e.span);
        }
        for (const x of e.items) checkNode(dc, x, w.elem, env, where);
      } else if (w.kind === "TypeTuple") {
        for (const [i, x] of e.items.entries()) checkNode(dc, x, w.items[i]!, env, where);
      }
      return;
    }
  }
  // 设计卡 FC-11（关闭 D282）：非 stack 的 NewExpr 先下推内层期望完成操作数单趟定型，再在 NewExpr 自身做外层 compat
  if (e.kind === "NewExpr" && e.head.ctor !== "stack") {
    checkRules(dc, e, want, env, discarded);
    if (compatOn(dc, want, e, env)) leafCompat(dc, want, e, env, where);
    return;
  }
  // 单趟 CallExpr：先完成 ?. 去糖（D96），再仅计算一次 sigOf（commit = true）并在 leafCompat 与 checkRules 间复用
  if (e.kind === "CallExpr" && compatOn(dc, want, e, env)) {
    const runCall = (): void => {
      settleOptChains(dc, e, env);
      const preSig = sigOf(dc, e, env, okWant(dc, want), true);
      leafCompat(dc, want, e, env, where, preSig);
      scheduleRules(dc, workStack, e, want, env, discarded, preSig);
    };
    if (dc.state.settleCover !== null) runCall();
    else inSettleExtent(dc, runCall);
    return;
  }
  // 叶子：先兼容判定、后规则检查（与原两趟的先后一致——兼容判定的诊断带位置前缀，同位的规则检查不再重复报）
  if (compatOn(dc, want, e, env)) leafCompat(dc, want, e, env, where);
  scheduleRules(dc, workStack, e, want, env, discarded);
}

/**
 * S5e（S5 设计 §4、§4.1）：单趟检查。结构下推只在这里：控制流壳逐臂（checkShellRules）、`own` 透明、与期望类型同形的
 * 元组 / 数组字面量逐位（可空位剥 `?`，整体记 NullLift）；到叶子先兼容判定、后规则检查。
 */
export function checkNode(dc: DeclCheckCtx, e: Expr, want: TypeExpr | null, env: Map<string, TypeExpr>, where: string, discarded = false): void {
  const run = (): void => {
    runCheckStack(dc, [{ kind: "check", e, want, env, where, discarded, wrapPending: false }]);
  };
  if (dc.state.settleCover !== null) run();
  else inSettleExtent(dc, run);
}

export function stmtCheck(dc: DeclCheckCtx, s: Stmt, env: Map<string, TypeExpr>): void {
  switch (s.kind) {
    case "AnnotatedStmt":
      stmtCheck(dc, s.stmt, env);
      return;
    case "ValStmt": case "VarStmt": {
      const pat = s.kind === "ValStmt" ? s.pattern : null;
      const name = s.kind === "ValStmt" ? (s.pattern.kind === "PatternBinding" ? s.pattern.name : null) : s.name;
      if (pat !== null) {
        checkPattern(dc, pat);
        if (isRefutable(dc, pat)) diag(dc, E0320, `\`val\` 中使用了可反驳模式`, pat.span);
      }
      const simpleBind = pat === null || pat.kind === "PatternBinding" || pat.kind === "PatternWildcard";
      // P-23：初值含 iter fn 调用时 E0349 已报（含剥壳/链式/分支值位）——跳过 E0311/相容级联
      const iterInit = containsIterCall(dc, s.value, env);
      if (simpleBind && s.typeAnn === null && !isNominal(dc, s.value) && !iterInit && !errReportedAt(dc, s.value.span)) diag(dc, E0311, `绑定的结果类型在本行不可见`, s.span);
      // S5b1-3（第 1 类值位置）：绑定初值改走唯一 check 入口——兼容+规则在绑定前完成
      // （初值表达式的作用域本就不含本绑定名，check 先于 env.set 是作用域修正而非行为变更；
      //   含 iter 调用时 E0349 已报，assertCompat 入口不再做兼容判定）
      check(dc, s.value, s.typeAnn, env, "绑定初值");
      if (name !== null) {
        const t = s.typeAnn ?? synth(dc, s.value, env);
        // S2.1b-3 复验：推不出的绑定仍记 OPAQUE——名字已声明，后续使用不应按未知名走 E0347/E0348（未标注者已吃 E0311）
        env.set(name, t ?? OPAQUE);
      } else if (pat !== null) {
        // 二次复验 R-B3：解构模式形态按被匹配值类型判（`val some(x) = n` 于 `n: i64` 报 E0345）；
        // 字面量右值（如 `val Hold { own slot } = true`、`val (a, b) = 1` / `null`）用自然型失败关闭，不落 OPAQUE 放行；
        // 无标注且右值含未定型字面量（如 `val (a, b) = (1, 2)`）且模式形态相容时补报 E0311，避免漏定型触发 TyCoverageError
        if (s.typeAnn === null && s.value.kind === "NullExpr" && (pat.kind === "PatternVariant" || pat.kind === "PatternTuple")) {
          diag(dc, E0345, `\`null\` 不能匹配非可空解构模式`, pat.span);
        }
        const syn = synth(dc, s.value, env);
        const bt = s.typeAnn ?? syn ?? resolveExprType(dc, s.value, env, { allowFallback: true }) ?? OPAQUE;
        const diagsBefore = dc.ledger.out.length;
        checkPatternShape(dc, pat, bt);
        if (
          s.typeAnn === null &&
          syn === null &&
          dc.ledger.out.length === diagsBefore &&
          !iterInit &&
          !errReportedAt(dc, s.span) &&
          !errReportedAt(dc, s.value.span) &&
          !errReportedAt(dc, pat.span)
        ) {
          diag(dc, E0311, `解构绑定的结果类型在本行不可见（右值含未定型字面量，请补类型标注或先绑定具体类型）`, s.span);
        }
        bindPattern(dc, pat, bt, env);
      }
      return;
      }
    case "AssignStmt": {
      const assignBody = (): void => {
      {
        const resolvedAssign = resolveAssignTarget(dc, s.target, env);
        // P-35 FC-2：预扫赋值路径，定位末级 arena 间接索引——前段 arena 仅属读间接（报 E0329），末级 arena 才检查只读写权限（唯一 E0324），且不因 E0329 提前 break
        let lastArenaIdx = -1;
        {
          let probe = resolvedAssign.rootTy;
          let probeAfterPc = false;
          for (let i = 0; i < resolvedAssign.path.length; i++) {
            const seg = resolvedAssign.path[i]!;
            if (probe === null) break;
            if (seg.kind === "PlaceCall") {
              probe = lvalueType(dc, { ...s.target, path: [seg] }, new Map([[s.target.base, probe]]));
              probeAfterPc = true;
              continue;
            }
            if (seg.kind === "deref") {
              if (probeAfterPc) { probeAfterPc = false; continue; }
              if (isArenaRef(probe)) lastArenaIdx = i;
              probe = derefOf(dc, probe, seg.span, false)?.inner ?? null;
              continue;
            }
            probeAfterPc = false;
            const bareProbe = probe.kind === "TypeRef" && (probe.ctor === "heap" || isStrongGc(probe)) ? probe.inner : probe;
            if (isArenaRef(bareProbe)) lastArenaIdx = i;
            probe = lvalueType(dc, { ...s.target, path: [seg] }, new Map([[s.target.base, probe]]));
          }
        }
        let cur = resolvedAssign.rootTy;
        let afterPlaceCall = false;
        for (let idx = 0; idx < resolvedAssign.path.length; idx++) {
          const seg = resolvedAssign.path[idx]!;
          if (seg.kind === "PlaceCall") {
            cur = placeCallType(dc, cur, seg);
            if (cur === null) break;
            afterPlaceCall = true;
            continue;
          }
          if (seg.kind === "deref") {
            // P-28：赋值目标里的前缀 `*`——可解引用性与表达式位置同一个判定（derefOf）。紧跟 PlaceCall 的 `*` 是对 guard 解引用，
            // PlaceCall 一段已给出 guard 覆盖位置的类型 T，这里不再变
            if (afterPlaceCall) { afterPlaceCall = false; continue; }
            if (isArenaRef(cur)) {
              if (idx === lastArenaIdx) reportArenaDirectDerefWrite(dc, cur, seg.span);
              else reportArenaDirectDeref(dc, cur, seg.span);
              cur = expandTypeAlias(dc, cur.inner) ?? cur.inner;
              continue;
            }
            cur = derefOf(dc, cur, seg.span, true)?.inner ?? null;
            if (cur === null) break;
            continue;
          }
          afterPlaceCall = false;
          if (cur === null) break;
          const bareCur = cur.kind === "TypeRef" && (cur.ctor === "heap" || isStrongGc(cur)) ? (expandTypeAlias(dc, cur.inner) ?? cur.inner) : cur;
          if (isArenaRef(bareCur)) {
            if (seg.kind === "field") {
              const innerHost = expandTypeAlias(dc, bareCur.inner) ?? bareCur.inner;
              if (innerHost.kind === "TypeTuple") {
                const tupIdx = parseTupleFieldIndex(seg.name);
                if (tupIdx === null || tupIdx >= innerHost.items.length) {
                  diag(dc, E0339, `类型 \`${showType(dc, innerHost)}\` 没有字段或成员 \`${seg.name}\``, s.span);
                  break;
                }
              } else {
                const innerName = innerHost.kind === "TypeName" ? nomName(innerHost) : null;
                const hst = innerName !== null ? dc.in.idx.structs.get(innerName) : undefined;
                if (hst !== undefined && !hst.members.some((m) => m.kind === "FieldDecl" && m.name === seg.name)) {
                  diag(dc, E0339, `类型 \`${innerName}\` 没有字段 \`${seg.name}\``, s.span);
                  break;
                }
                // P-26 站点 2（FV-3 #2）：先判存在再判可见；仍触发 arena 直访登记以防 @safe 函数误报 W0307
                if (innerName !== null && hst !== undefined) checkFieldVisible(dc, innerName, seg.name, seg.span);
              }
              if (idx === lastArenaIdx) reportArenaDirectFieldWrite(dc, bareCur, seg.name, seg.span);
              else reportArenaDirectFieldRead(dc, bareCur, seg.name, seg.span);
              cur = lvalueType(dc, { ...s.target, path: [seg] }, new Map([[s.target.base, cur]]));
              continue;
            }
            if (seg.kind === "index") {
              reportArenaDirectIndex(dc, bareCur, idx === lastArenaIdx, seg.span);
              cur = lvalueType(dc, { ...s.target, path: [seg] }, new Map([[s.target.base, cur]]));
              continue;
            }
          }
          // R3-B1：赋值/复合赋值目标与字段读同一条可空判定——`o.x =`/`o.x +=`/`o[i] =` 于 `o: T?`/`heap? T` 未窄化拒绝
          if (bareCur.kind === "TypeNullable") {
            diag(dc, E0345, `可空值未窄化不能作为赋值目标（先用 \`guard\`/\`if … is some(v)\` 窄化，只读访问可用 \`?.\`）`, s.span);
            break;
          }
          // 已知结构体或元组（经 guard 透明投射后）没有该字段：E0339（原先落进笼统的 E0348“类型推不出”，文案误导）
          {
            const host = bareCur.kind === "TypeRef" && bareCur.ctor === "borrow" ? expandTypeAlias(dc, bareCur.inner) ?? bareCur.inner : bareCur;
            if (seg.kind === "field" && host.kind === "TypeTuple") {
              const tupIdx = parseTupleFieldIndex(seg.name);
              if (tupIdx === null || tupIdx >= host.items.length) {
                diag(dc, E0339, `类型 \`${showType(dc, host)}\` 没有字段或成员 \`${seg.name}\``, s.span);
                break;
              }
            }
            const hostName = seg.kind === "field" && host.kind === "TypeName" ? nomName(host) : null;
            const hst = hostName !== null ? dc.in.idx.structs.get(hostName) : undefined;
            if (seg.kind === "field" && hst !== undefined && !hst.members.some((m) => m.kind === "FieldDecl" && m.name === seg.name)) {
              diag(dc, E0339, `类型 \`${hostName}\` 没有字段 \`${seg.name}\``, s.span);
              break;
            }
            // P-26 站点 2（FV-3 #2 / E-N2）：在 AssignStmt 单趟段循环判可见，lvalueType 保持纯定型
            if (seg.kind === "field" && hostName !== null && hst !== undefined) {
              checkFieldVisible(dc, hostName, seg.name, seg.span);
            }
          }
          if (seg.kind === "field" && bareCur.kind === "TypeName" && dc.state.ctx.typeParams.has(nomName(bareCur))) {
            diag(dc, E0339, `类型形参 \`${lastSeg(bareCur)}\` 不支持直接访问或赋值字段 \`${seg.name}\`（Trait 约束仅提供方法）`, s.span);
            break;
          }
          // D338 后半段（设计卡 FC-9）：非末段下标（`s[0].x = v`）与复合赋值末段下标（`s[0] += 1`）均校验宿主是否可写下标
          if (seg.kind === "index" && !(s.op === "=" && idx === s.target.path.length - 1)) {
            checkWritableIndexHost(dc, bareCur, seg.span);
          }
          cur = lvalueType(dc, { ...s.target, path: [seg] }, new Map([[s.target.base, cur]]));
        }
      }
      if (s.op === "=" && s.target.path.length > 0 && s.target.path[s.target.path.length - 1].kind === "index") {
        const prefixPath = s.target.path.slice(0, -1);
        const ct0 = lvalueType(dc, s.target, env, true);
        const ct = ct0?.kind === "TypeRef" && ct0.ctor === "heap" ? ct0.inner : ct0;
        const lastIdxSeg = s.target.path[s.target.path.length - 1] as Extract<typeof s.target.path[number], { kind: "index" }>;
        const idxTy = synth(dc, lastIdxSeg.index, env);
        const isRangeIdx =
          (lastIdxSeg.index.kind === "BinaryExpr" && (lastIdxSeg.index.op === ".." || lastIdxSeg.index.op === "..=")) ||
          (idxTy?.kind === "TypeName" && (nomName(idxTy) === "Range" || nomName(idxTy) === "RangeInclusive"));
          if (ct?.kind === "TypeName") {
          const tname = nomName(ct);
          // 设计卡 §3.5：用户 `[]=` 经唯一入口 opCallOf
          const sr = opCallOf(dc, ct, "[]=", 3, s.span, { node: s });
            if (sr.k === "user" || sr.k === "declBad") {
            for (const seg of prefixPath) if (seg.kind === "index") checkIndexExpr(dc, seg.index, env);
            // S5b1-9（台账 D32）：[]= 重载的下标与赋值值是算符调用的实参位（core/01 §1.4 第 1 条
            // “赋值、实参”），按形参类型做兼容检查；`[]=` 返回 void，不读 ret
            checkArgs(dc, null, sr.k === "user" ? sr.params : null, [lastIdxSeg.index, s.value], env, (i) => (i === 0 ? "[]= 下标实参" : "[]= 赋值"));
            return;
          }
          const hasBuiltinIndexMut =
            tname === "<opaque>" ||
            tname === "Self" ||
            lookupBuiltinOp(tname, "index_mut_place") !== undefined;
          if (sr.k === "missing" || (sr.k === "builtin" && !hasBuiltinIndexMut && BUILTIN_HOSTS.has(tname))) {
            diag(dc, E0339, sr.k === "missing" ? missingOpMsg(dc, sr, "[]=", `类型 \`${tname}\` 未实现下标写入运算符 \`@operator("[]=")\``) : `类型 \`${tname}\` 未实现下标写入运算符 \`@operator("[]=")\``, s.span);
          } else if (isRangeIdx) {
              diag(dc, E0339, `内建容器的区间切片返回只读右值视图，不支持作为赋值左值（未实现 \`@operator("[]=")\`）`, s.span);
          }
        } else if (isRangeIdx) {
            diag(dc, E0339, `内建容器的区间切片返回只读右值视图，不支持作为赋值左值`, s.span);
        }
      }
      const lt = lvalueType(dc, s.target, env);
      let compoundLeftBad = false;
      if (s.op !== "=") {
        const binOp = s.op.slice(0, -1);
          if (lt?.kind === "TypeName") {
          const tname = nomName(lt);
          // 设计卡 §3.5：用户 `op` 经唯一入口 opCallOf
          const cr = opCallOf(dc, lt, binOp, 2, s.span, { node: s });
          if (cr.k === "user") {
            if (cr.fn.params[0]?.mode === "own") {
              diag(dc, 
                E0211,
                  `复合赋值 \`${s.op}\` 要求 \`@operator("${binOp}")\` 的接收者为只读 \`self\`（当前为 \`own self\`，触发隐式移动）`,
                s.span,
              );
            }
            // 台账 D185（设计卡 §3.5，M4）：core/02 §3.1 第 7 条把 `lv op= rhs` 脱糖为 `val __new: T = (*p).<op_method>(rhs)`，
            // 返回按与左值类型的兼容判定（完整实例、别名展开），不再只比头名
            const retOk = cr.ret !== null && compat(dc, lt, cr.ret);
            if (!retOk) {
              diag(dc, 
                E0339,
                  `复合赋值 \`${s.op}\` 要求 \`@operator("${binOp}")\` 返回非可失败的 \`Self\`（即 \`${showType(dc, lt)}\`）`,
                s.span,
              );
            }
            // S5b1-9（台账 D32）：op= 重载的右值是算符调用的实参位，按形参类型做兼容检查
            checkArgs(dc, null, cr.params, [s.value], env, () => "op= 右值");
            for (const seg of s.target.path) if (seg.kind === "index") checkIndexExpr(dc, seg.index, env);
            return;
            }
          if (cr.k === "declBad") {
              check(dc, s.value, OPAQUE, env, "op= 右值");
            for (const seg of s.target.path) if (seg.kind === "index") checkIndexExpr(dc, seg.index, env);
            return;
          }
          if (cr.k === "missing") {
            diag(dc, E0339, missingOpMsg(dc, cr, binOp, `类型 \`${tname}\` 未实现二元运算符 \`@operator("${binOp}")\`，不能使用 \`${s.op}\``), s.span);
          } else {
            // P-31（退役 T11）：内建类型经 BASE_BUILTIN_INDEX.operators 判定
            const ltc = expandTypeAlias(dc, lt) ?? lt;
            if (builtinLacksOperator(ltc, binOp)) {
              diag(dc, E0339, `类型 \`${showType(dc, ltc)}\` 不支持内建二元运算符 \`${binOp}\`，不能使用 \`${s.op}\``, s.span);
              compoundLeftBad = true;
            }
          }
        } else if (lt !== null) {
          // P-31（退役 T11）：类型构造器做复合赋值目标
          if (builtinLacksOperator(lt, binOp)) {
            diag(dc, E0339, `类型 \`${showType(dc, lt)}\` 不支持内建二元运算符 \`${binOp}\`，不能使用 \`${s.op}\``, s.span);
            compoundLeftBad = true;
          }
        }
      }
      // 目标类型推不出（S2.1b-4 第 5 步，core/01 §1.4 第 5 条）：已有实体级诊断（E0347 / E0339）→ 已报；
      // 目标是导入的外部成员（根名是导入名，或沿途的类型是外部类型）→ 外部；其余 E0348，不再放行。右值仍按 OPAQUE 判（不叠报）
      if (lt === null) {
        const baseTy = expandTypeAlias(dc, env.get(s.target.base) ?? null);
        const extRoot = dc.in.importedNames.has(s.target.base) || dc.in.importPathSegs.has(s.target.base) ||
          (baseTy?.kind === "TypeName" && resolveTypeName(dc, nomName(baseTy)) === "external");
          if (errReportedAt(dc, s.span)) skip("assign", "reported", siteOf(s.span));
          else if (extRoot) skip("assign", "external", siteOf(s.span));
          else diag(dc, E0348, `赋值目标 \`${s.target.base}\` 的类型在本位置推不出（检查器能力缺口）`, s.span);
      }
      // S5b1-3（第 4 类值位置）：`=`/`op=` 右值走 check——want 为 OPAQUE 时兼容位自退（旧闸同效）；
      // 台账 D208：复合赋值左操作数满足 builtinLacksOperator 已报 E0339 时，右值仍检查但不再叠报 E0345
      check(dc, s.value, compoundLeftBad ? OPAQUE : (lt ?? OPAQUE), env, s.op === "=" ? "赋值" : "复合赋值");
      for (const seg of s.target.path) if (seg.kind === "index") checkIndexExpr(dc, seg.index, env);
      };
        assignBody();
      return;
    }
    case "ReturnStmt":
      if (s.value) {
        if (dc.state.ctx.isIterFn === true) {
          diag(dc, E0345, `\`iter fn\` 体内提前结束只能写裸 \`return\`，不能携带返回值（产出元素请写 \`yield expr\`）`, s.span);
          checkRules(dc, s.value, null, env);
          return;
        }
        // S5b3-1（台账 T7）：返回值的去向就是函数的返回类型 `T ! E`（可失败调用可直接转发）；
        // 字面量定型时 check 剥掉 `! E`；iter 调用（E0349 已报）在 assertCompat 入口跳过
        check(dc, 
          s.value,
          dc.state.ctx.ret !== null && dc.state.ctx.retError !== undefined
            ? ({ kind: "TypeResult", ok: dc.state.ctx.ret, error: dc.state.ctx.retError, span: s.span } as TypeExpr)
              : dc.state.ctx.ret,
          env,
          "返回值",
        );
      }
      return;
    case "YieldStmt": {
      if (dc.state.ctx.isIterFn !== true) {
        diag(dc, E0120, `\`yield\` 语句仅允许出现在 \`iter fn\` 函数体内（禁止出现在普通函数、闭包体或规约表达式中）`, s.span);
        checkRules(dc, s.value, null, env);
        return;
      }
      if ((dc.state.ctx.restrictedDepth ?? 0) > 0) {
        diag(dc, E0229, `\`yield\` 语句禁止出现在 \`mask [...]\` / \`uncheck(...)\` / \`rcheck(...)\` 受限块内部（R04 §5.3 / P-23b v1.2）`, s.span);
      }
      if (dc.state.ctx.iterYieldBinary === true) {
        const retTuple = dc.state.ctx.ret;
        const innerVal = s.value.kind === "OwnExpr" ? s.value.inner : s.value;
        if (innerVal.kind === "TupleExpr" && innerVal.items.length === 2 && retTuple?.kind === "TypeTuple" && retTuple.items.length === 2) {
          check(dc, innerVal.items[0]!, retTuple.items[0]!, env, "yield 第一分量");
          check(dc, innerVal.items[1]!, retTuple.items[1]!, env, "yield 第二分量");
          const t0 = innerVal.items[0]!.ty ?? retTuple.items[0]!;
          const t1 = innerVal.items[1]!.ty ?? retTuple.items[1]!;
          const tupTy: TypeExpr = { kind: "TypeTuple", items: [t0, t1], span: innerVal.span };
          commitTy(dc, innerVal, tupTy);
          if (s.value.kind === "OwnExpr") commitTy(dc, s.value, tupTy);
        } else {
          diag(dc, E0345, `借用二元 \`iter fn\`（\`-> (A, B)\`）必须写作二元形态 \`yield (e1, e2)\``, s.span);
          check(dc, s.value, dc.state.ctx.ret, env, "yield 产出值");
        }
      } else {
        check(dc, s.value, dc.state.ctx.ret, env, "yield 产出值");
      }
      return;
    }
      case "RaiseStmt": {
      check(dc, s.value, null, env, "raise 值");
      const src = raiseSourceNames(dc, synth(dc, s.value, env));
      if (src !== null) checkErrorChannel(dc, "`raise`", src, s.span);
      return;
    }
    case "DropStmt": check(dc, s.target, null, env, "drop 目标"); return;
    case "SpinErrorStmt": return;
    case "ExprStmt": {
      checkWithDiscard(dc, s.expr, null, env, "表达式语句", true);
      commitDiscardedTy(dc, s.expr, env);
      // P-28 附录 C `R1`：丢弃型 `*e` 报 W0305（语句位 if / match 各臂的块尾由 blockLits 与臂的表达式分支各自判）
      warnDiscardedDeref(dc, s.expr);
      return;
    }
    case "GuardStmt":
      // S5b1-5（第 11 类值位置）：guard 条件走 check（assertBool 同效）
      check(dc, s.cond, BOOL, env, "guard 条件");
      bindCond(dc, s.cond, env); // guard 成立后绑定在后续语句可见
        if (!blockDiverges(dc, s.elseBlock, env)) diag(dc, E0338, `guard 的 else 块不发散`, s.elseBlock.span);
      blockLits(dc, s.elseBlock, null, env);
      return;
    case "ForStmt": {
      const iter = s.iter;
      // elemTy：迭代源产出的元素/负载类型（不含绑定注解；双绑定时为二元负载整体）
      let elemTy: TypeExpr | null = null;
      // next/00 §7.2：iter fn 调用只能直接作迭代源，加了括号就不是（`for x in (v.iterate())` 报 E0349，S4 设计 §2 表第 1 处）
      const iterInfo = iter.grouped ? null : iterCallInfo(dc, iter, env, true);
      const anyOwn = s.itemMode === "own" || s.secondMode === "own" || s.iterMode === "own";
      let resolvedIterMeta: ForIterMeta | undefined = undefined;
      // `for i in (0..3)` 与不加括号同样是语法区间（D12：括号只决定优先级，不改变判定，next/00 §2 括号透明）
      if (iter.kind === "BinaryExpr" && (iter.op === ".." || iter.op === "..=")) {
        // 切片 C-2：区间端点经 solver.ts 统一合流（顺序无关，全无约束回退自然型）
        const other = solveRangeEndpointsInfer(dc, iter.left, iter.right, null, env, SOLVER_EXPR_HOOKS);
        // 双绑定时 s.itemType 注解的是下标分量，不驱动端点推导
        const want = (s.second === null ? s.itemType : null) ?? other;
        // S5b1-6：for 区间端点走 check——现行无 compat（gate=false，Int 约束由下方 P-23 判）
        // 区间端点不是 core/01 §1.4 第 1 条的检查位置；§1.1 约束 ⑬ 只给字面量定型
        checkRules(dc, iter.left, want, env);
        checkRules(dc, iter.right, want, env);
        // P-23 §2.3 第 5 条：区间「迭代」（与 `(a..b).iterate()` 同规）要求 T: Int；
        // 端点同为可判字面量种类（char/bool 等非 Int）同样 fail-closed
        // 台账 D38：两个端点同为 `Range<T>` 的 `T`（next/10 第 42、210 行），非字面量端点的类型同样须满足 `Int`
          const badEnd = [iter.left, iter.right]
          .map((x) => (x.kind === "LiteralExpr" ? null : synth(dc, x, env)))
          .find((t) => t !== null && !satisfiesCandidateSet(dc, t, INT_SET, dc.state.ctx.typeParamSets));
        if (want !== null && !satisfiesCandidateSet(dc, want, INT_SET, dc.state.ctx.typeParamSets)) {
          diag(dc, E0515, `区间端点类型 \`${showType(dc, want)}\` 不满足 \`Int\` 约束`, iter.span);
          } else if (badEnd !== undefined && badEnd !== null) {
          diag(dc, E0515, `区间端点类型 \`${showType(dc, badEnd)}\` 不满足 \`Int\` 约束`, iter.span);
          } else if (
          want === null &&
          ((iter.left.kind === "LiteralExpr" && iter.left.litKind !== "int") ||
            (iter.right.kind === "LiteralExpr" && iter.right.litKind !== "int"))
        ) {
          diag(dc, E0515, `区间端点类型不满足 \`Int\` 约束（区间迭代仅支持整数端点）`, iter.span);
        }
        elemTy = want;
        // S5e（覆盖不变式）：端点与区间节点定型——两端点同为 `Range<T>` 的 `T`（next/10 表 1），顶层 for 区间无约束时
        // 按现行取 i64（S5 设计 §4 表第 12 类、附录 T S5-T3）
        {
          const rt = want ?? I64;
          for (const ep of [iter.left, iter.right]) {
              if (probing() || ep.ty !== undefined) continue;
            if (ep.kind === "LiteralExpr") commitTy(dc, ep, literalTyOf(dc, ep, rt, ep.span));
              else synth(dc, ep, env);
            }
            commitTy(dc, iter, { kind: "TypeName", path: [iter.op === ".." ? "Range" : "RangeInclusive"], segArgs: [[rt]], span: iter.span } as TypeExpr);
        }
      } else if (iterInfo !== null) {
        // B-α / P-23b v1.2：iter fn 显式调用作 for 源记入注解——下游共用降级层与两后端单源消费
        resolvedIterMeta = iterInfo.meta;
        effect(() => { (s as { iterFn?: ForIterMeta }).iterFn = iterInfo.meta; });
        const callExpr = iter as Extract<Expr, { kind: "CallExpr" }>;
        if (!iterInfo.consuming && anyOwn) {
          diag(dc, E0211, `借用 \`iter fn\` 调用（\`${iterInfo.name}\`）不能作消费式遍历的迭代源`, iter.span);
        } else if (iterInfo.consuming && !(s.itemMode === "own" && s.second === null && s.iterMode === "own")) {
          diag(dc, E0211, `消费式 \`iter fn\` 调用（\`${iterInfo.name}\`）须配合消费式遍历 \`for own x in own <iter-call>\` 或 \`for own (k, v) in own <iter-call>\``, s.span);
        }
        if (iterInfo.kind === "builtin") {
          const callee = callExpr.callee as Extract<Expr, { kind: "FieldExpr" }>;
          // §2.3 第 7 条：`for x: IntType in (a..b).iterate()` 注解穿透 iterate 向区间字面量传期望类型
          const hint =
            (iterInfo.hostKey === "Range" || iterInfo.hostKey === "RangeInclusive") && s.second === null
              ? s.itemType
              : null;
          checkRules(dc, callee.target, hint, env);
          if (iterInfo.builtinSig !== undefined && iterInfo.hostKey !== undefined) {
            checkBuiltinSigBounds(dc, iterInfo.builtinSig, iterInfo.hostKey, iterInfo.hostKey, callee.name, iterInfo.targs ?? [], iter.span, true);
          }
        } else if (iterInfo.kind === "user_free") {
          const fnDecl = iterInfo.fnDecl!;
          if (callExpr.args.length !== fnDecl.params.length) {
            diag(dc, E0346, `\`iter fn ${fnDecl.name}\` 期望 ${fnDecl.params.length} 个实参，实际传入 ${callExpr.args.length} 个`, callExpr.span);
          }
          checkArgs(dc, callExpr, iterInfo.sig?.params ?? null, callExpr.args.map((a) => a.value), env);
        } else {
          // user_method
          const callee = callExpr.callee as Extract<Expr, { kind: "FieldExpr" }>;
          const fnDecl = iterInfo.fnDecl!;
          checkMethodOrAssocCall(dc, callee, env, callExpr.typeArgs);
          checkRules(dc, callee.target, null, env);
          const nonSelfCount = fnDecl.params.filter((p) => !p.isSelf).length;
          if (callExpr.args.length !== nonSelfCount) {
            diag(dc, E0346, `\`iter fn ${fnDecl.name}\` 期望 ${nonSelfCount} 个实参，实际传入 ${callExpr.args.length} 个`, callExpr.span);
          }
          checkArgs(dc, callExpr, iterInfo.sig?.params ?? null, callExpr.args.map((a) => a.value), env);
        }
        // 负载元数配对（§2.3 第 3 条 / P-23b §3.2.2 #1）：借用二元 ↔ 双绑定；一元 / 消费 ↔ 单绑定或元组模式
        if (iterInfo.binary && s.second === null) {
          diag(dc, E0345, `\`iter fn ${iterInfo.name}\` 声明为二元负载，须双绑定（\`for k, v in ...\`）`, iter.span);
        } else if (!iterInfo.binary && s.second !== null && !anyOwn) {
          diag(dc, E0345, `\`iter fn ${iterInfo.name}\` 声明为一元负载，只能单绑定或元组模式解构`, iter.span);
        }
        elemTy = iterInfo.payloadTy;
      } else {
        const itSyn = synth(dc, iter, env);
        const it0 = itSyn ?? resolveExprType(dc, iter, env, { allowFallback: true });
        check(dc, iter, itSyn !== null ? null : it0, env, "for 迭代源");
        if (it0 === null && !literalOnly(iter)) reportUnprovable(dc, null, iter, env, "for 迭代源");
        // P-23 §2.3 第 5 条：迭代源类型因未声明类型名等原因未解析 → E0348（fail-closed）
        const rt = expandTypeAlias(dc, it0);
        if (isArenaRef(rt)) {
          reportArenaDirectFor(dc, rt, iter.span);
          reportArenaMutSliceDirectRead(dc, rt, "`for` 迭代", iter.span);
        }
        const ru = rt?.kind === "TypeRef" ? (expandTypeAlias(dc, rt.inner) ?? rt.inner) : rt;
        const unresolvedSrc = ru !== null && ru !== undefined && unknownTypeName(dc, ru);
        if (unresolvedSrc) {
          diag(dc, E0348, `for 迭代源类型 \`${showType(dc, ru)}\` 无法解析（未声明的类型名）`, iter.span);
        }
        if (anyOwn) {
          if (!(s.itemMode === "own" && s.second === null && s.iterMode === "own")) {
            diag(dc, E0211, `消费式遍历须写 \`for own x in own c\` 或 \`for own (k, v) in own c\`（own 须同时出现在绑定与迭代源两处，且不支持双绑定）`, s.span);
            elemTy = elemOf(dc, it0);
          } else {
            const intoInfo = resolveImplicitIterMethod(dc, it0, "into_iterate", iter.span, true);
            if (intoInfo !== null) {
              resolvedIterMeta = intoInfo.meta;
              effect(() => { (s as { iterFn?: ForIterMeta }).iterFn = intoInfo.meta; });
              elemTy = intoInfo.payloadTy;
              if (intoInfo.builtinSig !== undefined && intoInfo.hostKey !== undefined) {
                checkBuiltinSigBounds(dc, intoInfo.builtinSig, intoInfo.hostKey, showType(dc, ru ?? it0!), "into_iterate", intoInfo.targs ?? [], iter.span, true);
              }
            } else {
              const ct = expandTypeAlias(dc, it0);
              const unwrapped = ct?.kind === "TypeRef" && ct.ctor === "heap" ? (expandTypeAlias(dc, ct.inner) ?? ct.inner) : ct;
              const isViewSrc =
                unwrapped?.kind === "TypeSlice" ||
                (unwrapped?.kind === "TypeName" && (nomName(unwrapped) === "str" || nomName(unwrapped) === "literal"));
              if (unwrapped !== null && unwrapped !== undefined && !unresolvedSrc && !containsIterCall(dc, iter, env)) {
                if (isViewSrc) {
                  diag(dc, E0211, `借用视图（\`${showType(dc, unwrapped)}\`）不能作消费式遍历迭代源`, iter.span);
                } else {
                  diag(dc, E0345, `消费式遍历的迭代源须为 \`Vec<T>\`、\`[N]T\`、\`InlineBuf<T, N>\` 或定义了零附加参数 \`iter fn into_iterate(own self) -> T\` 的用户类型（含 heap 包装），实际为 \`${showType(dc, unwrapped)}\``, iter.span);
                }
              }
              elemTy = elemOf(dc, it0);
            }
          }
        } else {
          const builtinElem = elemOf(dc, it0);
          if (builtinElem !== null) {
            elemTy = builtinElem;
            // 设计卡 FC-4（台账 D338）：隐式遍历 `for x in r` 与 `r.iterate()` 同走 checkBuiltinSigBounds 统一约束入口，报错 span 保持 iter.span
            if (ru?.kind === "TypeName") {
              const rn = nomName(ru);
              const iterB = BUILTIN_METHODS.get(`${rn}.iterate`);
              if (iterB !== undefined && iterB.isIter) {
                const ruArgs = ru.segArgs[ru.segArgs.length - 1] ?? [];
                checkBuiltinSigBounds(dc, iterB, rn, showType(dc, ru), "iterate", ruArgs, iter.span, true);
              }
            }
          } else {
            const impIter = resolveImplicitIterMethod(dc, it0, "iterate", iter.span, true);
            if (impIter !== null) {
              resolvedIterMeta = impIter.meta;
              effect(() => { (s as { iterFn?: ForIterMeta }).iterFn = impIter.meta; });
              if (impIter.binary && s.second === null) {
                diag(dc, E0345, `\`iter fn iterate\` 声明为二元负载，须双绑定（\`for k, v in c\`）`, iter.span);
              } else if (!impIter.binary && s.second !== null) {
                diag(dc, E0345, `\`iter fn iterate\` 声明为一元负载，只能单绑定或元组模式解构`, iter.span);
              }
              elemTy = impIter.payloadTy;
            } else {
              // R3-M2：可迭代性是肯定条件——已知不可迭代的类型按 E0345 拦
              if (it0 !== null && !unresolvedSrc && !mayBeIterable(dc, it0) && !containsIterCall(dc, iter, env)) {
                diag(dc, E0345, `类型 \`${showType(dc, expandTypeAlias(dc, it0) ?? it0)}\` 不可迭代（for 迭代源须为区间、数组/切片、Vec、InlineBuf、str 或拥有 \`iter fn iterate\` 的容器）`, iter.span);
              }
              elemTy = null;
            }
          }
        }
      }
      // P-23 §2.3 第 3 条：双绑定只许配二元 `iter fn` 负载——非二元 iter 源（含元组元素容器）一律拒
      if (s.second !== null && iterInfo === null && resolvedIterMeta === undefined && !anyOwn) {
        diag(dc, E0345, `for 双绑定要求迭代源为二元 \`iter fn\` 调用（如 \`c.enumerate()\`）`, s.span);
      }
      const inner = new Map(env);
      if (s.itemPattern !== null) {
        // P-29 FC-10：for 元组模式（不可反驳性 E0320、借用遍历内嵌 own 报 E0211、形状 E0319/E0345、分量绑定）
        const patHasOwn = (p: Pattern): boolean => {
          switch (p.kind) {
            case "PatternBinding": return p.mode === "own";
            case "PatternTuple": return p.items.some(patHasOwn);
            case "PatternVariant":
              return (p.tuple ?? []).some(patHasOwn) || (p.record ?? []).some((f) => f.mode === "own" || (f.pattern !== null && patHasOwn(f.pattern)));
            case "PatternSome": case "PatternOk": case "PatternErr": return patHasOwn(p.inner);
            default: return false;
          }
        };
        if (s.itemMode === null && s.iterMode === null && patHasOwn(s.itemPattern)) {
          diag(dc, E0211, `借用遍历的元组模式内不能写 \`own\` 绑定；消费式遍历须写 \`for own (a, b) in own c\``, s.itemPattern.span);
        }
        checkPattern(dc, s.itemPattern, elemTy);
        if (isRefutable(dc, s.itemPattern)) {
          diag(dc, E0320, `for 元组模式只接受不可反驳模式（请改用变量绑定或 \`_\`）`, s.itemPattern.span);
        }
        if (resolvedIterMeta?.binary !== true) {
          checkPatternShape(dc, s.itemPattern, elemTy ?? OPAQUE);
        }
        bindPattern(dc, s.itemPattern, elemTy ?? OPAQUE, inner);
        effect(() => {
          const w = s as { itemTy?: TypeExpr; secondTy?: TypeExpr };
          w.itemTy = elemTy !== null && !tyHasOpaque(elemTy) ? (normalizeTy(dc, elemTy) ?? elemTy) : undefined;
          w.secondTy = undefined;
        });
        checkLoopSpecs(dc, s.invariants, s.decreases, inner);
        blockLits(dc, s.body, null, inner);
        return;
      }
      if (s.second !== null) {
        // §7.4：双绑定解构 iter fn（如 `c.enumerate()`）产出的二元负载 (index, item)；
        // 绑定注解标注解构后分量，不与负载整体比较
        const el = elemTy !== null ? (expandTypeAlias(dc, elemTy) ?? elemTy) : null;
        if (el !== null && el.kind === "TypeTuple" && el.items.length === 2) {
          const [idxT, valT] = el.items as [TypeExpr, TypeExpr];
            if (s.itemType !== null && !compat(dc, s.itemType, idxT)) {
              diag(dc, E0345, `for 第一绑定注解 \`${showType(dc, s.itemType)}\` 与负载下标类型 \`${showType(dc, idxT)}\` 不相容`, s.span);
          }
          if (s.secondType !== null && !compat(dc, s.secondType, valT)) {
              diag(dc, E0345, `for 第二绑定注解 \`${showType(dc, s.secondType)}\` 与负载元素类型 \`${showType(dc, valT)}\` 不相容`, s.span);
          }
          if (s.item !== null) inner.set(s.item, s.itemType ?? idxT);
          inner.set(s.second, s.secondType ?? valT);
        } else if (el === null) {
          if (s.item !== null) inner.set(s.item, s.itemType ?? OPAQUE);
          inner.set(s.second, s.secondType ?? OPAQUE);
        } else {
          // 已知非二元负载配双绑定的诊断已在上方配对检查处发出——不再级联，绑 OPAQUE
          if (s.item !== null) inner.set(s.item, OPAQUE);
          inner.set(s.second, OPAQUE);
        }
      } else {
        // 单绑定：注解标注元素本身——R5-B8/Q2：与 `val` 标注同规则，元素类型须相容
        if (s.itemType !== null && elemTy !== null && !compat(dc, s.itemType, elemTy)) {
            diag(dc, E0345, `for 绑定注解 \`${showType(dc, s.itemType)}\` 与迭代元素类型 \`${showType(dc, expandTypeAlias(dc, elemTy) ?? elemTy)}\` 不相容`, s.itemType.span ?? s.span);
        }
        if (s.item !== null) inner.set(s.item, s.itemType ?? elemTy ?? OPAQUE); // 元素类型推不出按 OPAQUE，避免对绑定名下报 E0312
      }
      // S2.1b-4 第 2 步（台账 D44）：循环绑定类型写到 Core 节点，借用检查读它，不再自己下钻宿主类型
      effect(() => {
        const tyOfBind = (n: string): TypeExpr | undefined => {
          const t = inner.get(n);
          return t === undefined || tyHasOpaque(t) ? undefined : (normalizeTy(dc, t) ?? t);
        };
        const w = s as { itemTy?: TypeExpr; secondTy?: TypeExpr };
        w.itemTy = s.item !== null ? tyOfBind(s.item) : undefined;
        w.secondTy = s.second !== null ? tyOfBind(s.second) : undefined;
      });
      checkLoopSpecs(dc, s.invariants, s.decreases, inner);
      blockLits(dc, s.body, null, inner);
      return;
    }
    case "WhileStmt": {
      // S5b1-5（第 11 类值位置）：while 条件走 check（assertBool 同效）
      check(dc, s.cond, BOOL, env, "while 条件");
      const bodyEnv = new Map(env);
      bindCond(dc, s.cond, bodyEnv); // `while x is P` 绑定在循环体可见
      checkLoopSpecs(dc, s.invariants, s.decreases, bodyEnv);
      blockLits(dc, s.body, null, bodyEnv);
      return;
    }
    case "RcheckStmt": {
      // next/05 §5.1：围栏清单里的名字是被借的根对象，必须是已声明的绑定；围栏内由它们取出的 guard 只读（E0326），不得出围栏（E0227）
      const roots = new Map<string, TypeExpr | undefined>();
      for (const n of s.names) {
        if (!env.has(n)) diag(dc, E0347, `\`rcheck\` 围栏清单里的 \`${n}\` 没有声明`, s.span);
        else roots.set(n, env.get(n));
      }
      const fence: Fence = { roots };
      const saved = dc.state.ctx;
      dc.state.ctx = { ...dc.state.ctx, fences: [...(dc.state.ctx.fences ?? []), fence], restrictedDepth: (dc.state.ctx.restrictedDepth ?? 0) + 1 };
      try { blockLits(dc, s.body, null, env); } finally { dc.state.ctx = saved; }
      return;
    }
    case "MaskStmt": case "UncheckStmt": {
      const saved = dc.state.ctx;
      dc.state.ctx = { ...dc.state.ctx, restrictedDepth: (dc.state.ctx.restrictedDepth ?? 0) + 1 };
      try { blockLits(dc, s.body, null, env); } finally { dc.state.ctx = saved; }
      return;
    }
    default: return;
  }
}

/** 校验循环 / 函数 decreases 表达式列表：每项须定型为整型（R01 §3.1、R05 §2.2，违者报 E0345） */
export function checkDecreasesExprs(
  dc: DeclCheckCtx,
  exprs: readonly Expr[] | undefined,
  env: Map<string, TypeExpr>,
  where: string,
): void {
  if (exprs === undefined || exprs.length === 0) return;
  for (const e of exprs) {
    check(dc, e, null, env, where);
    const rawTy = e.ty ?? synth(dc, e, env);
    if (rawTy === null) continue;
    const ty = expandTypeAlias(dc, rawTy) ?? rawTy;
    if (tyHasOpaque(ty)) continue;
    if (!satisfiesCandidateSet(dc, ty, INT_SET, dc.state.ctx.typeParamSets)) {
      diag(
        dc,
        E0345,
        `${where} 表达式必须为整型（i8..i64 / u8..u64 / isize / usize），得到 \`${showType(dc, ty)}\``,
        e.span,
      );
    }
  }
}

/** 校验循环头 invariant（bool）与 decreases（整型） */
function checkLoopSpecs(
  dc: DeclCheckCtx,
  invariants: readonly Expr[] | undefined,
  decreases: readonly Expr[] | undefined,
  env: Map<string, TypeExpr>,
): void {
  for (const inv of invariants ?? []) {
    check(dc, inv, BOOL, env, "循环 invariant");
  }
  checkDecreasesExprs(dc, decreases, env, "循环 decreases");
}

/**
 * 只读 guard 形参不接受 `mut` 授权（next/05 §4.1，P20-R8）：`mut g: borrow T` 无意义（`borrow T` 不能经 `mut` 授权写），报 E0106；
 * `borrow T` 形参只允许默认只读借入或 `own` 易主。`borrow(mut) T` 的 `mut` / `own` 授权照常。函数与闭包形参共用这一处
 */
export const checkGuardParamModes = (dc: DeclCheckCtx, params: readonly Param[]): void => {
  for (const p of params) {
      if (p.mode !== "mut" || p.type === null) continue;
    const t = expandTypeAlias(dc, p.type);
      if (t?.kind === "TypeRef" && t.ctor === "borrow" && !t.params.includes("mut")) {
        diag(dc, E0106, `形参 \`${p.name}\`：只读 guard \`borrow T\` 不能经 \`mut\` 授权写——写权限随 \`borrow(mut) T\`；\`borrow T\` 形参只允许默认只读借入或 \`own\` 易主（next/05 §4.1，P20-R8）`, p.span);
    }
  }
};
