// ============================================================================
// backend/lower/gc_roots —— 影子帧槽位布局、安全点识别、6 类无名临时与死槽清零点位
//
// 依据：docs/plan/archive/s2_6_lower_layer_design.md v3 §3.2、§6 FC-4 / FC-7 / FC-8；
//       docs/handoff/T-20261201-s2-6-2a-lower-layer.md §2.1 第 3 条；
//       docs/design/specs/reference/13_gc_and_managed_heap.md §3.1 第 1～7 条、§3.2。
//
// 铁律：
//   - 零模块级可变状态（E37 安全）；
//   - 唯一通过 GcTypeInfoRegistry（底层调 mayContainStrongGcType）判定是否含强 gc（FC-2）；
//   - 覆盖全部 FnDecl（含 impl 方法）、ClosureExpr、BlueprintTestBlock、BlueprintAssert（FC-7）；
//   - 遇 async fn / AwaitExpr 立即抛 LowerUnsupportedError 失败关闭（FC-4）。
// ============================================================================

import type {
  Block,
  BlueprintAssert,
  BlueprintTestBlock,
  EnumDecl,
  ErrorDecl,
  Expr,
  FieldDecl,
  FnDecl,
  ImplDecl,
  ModuleFile,
  Param,
  Pattern,
  Stmt,
  StructDecl,
  TypeAliasDecl,
  TypeExpr,
  TypeParam,
} from "../../core/ast.ts";
import { isDropHook, hostOfImpl } from "../../core/drop_hook.ts";
import { isStrongGc } from "../../core/gc_type.ts";
import type { SourceSpan } from "../../frontend/span.ts";
import type { BoundAliasContext } from "../../sema/bound_alias.ts";
import { isViewType, needsDropType } from "../../sema/predicates.ts";
import {
  buildLowerDropEffEnv,
  hasTransitiveUserDrop as semaHasTransitiveUserDrop,
} from "../../sema/drop_eff.ts";
import { nomName } from "../../sema/type_names.ts";
import { expandAliasWithMap, resolveImplTargetType, substTypeParamsStatic } from "../../sema/type_subst.ts";
import {
  collectManualEqOrdTypes,
  extractPatternBindings,
  hasUserAssignOpInCtx,
  hasUserBinaryOperatorInCtx,
  hasUserIndexTargetInCtx,
  hasUserUnaryOperatorInCtx,
  inferIterElemType,
  isStaticPathInCtx,
  resolveExprGcTyInCtx,
  resolveTypeInCtx,
  type GcGuardCtx,
  type GcGuardSiteIndex,
  type LowerMethodInfo,
  type LowerVariantInfo,
} from "./gc_guards.ts";
import {
  LowerUnsupportedError,
  substSelfType,
  type ClosureEnvSlotInput,
  type GcTypeInfoRegistry,
} from "./gc_typeinfo.ts";

/** 8 类影子帧直接槽位种类（设计卡 §3.2 A） */
export type ShadowSlotKind =
  | "direct_param"
  | "direct_local"
  | "temp_arg"
  | "temp_recv"
  | "temp_ctor_field"
  | "temp_ret"
  | "temp_host"
  | "temp_ka_guard";

export interface ShadowSlotSpec {
  readonly slotIdx: number;
  readonly name: string;
  readonly kind: ShadowSlotKind;
  readonly astNode: object | null;
  readonly isBorrowedParam: boolean;
  readonly isMutParam: boolean;
  readonly span: SourceSpan;
}

export interface CompositeRootSpec {
  readonly rootSlotId: number;
  readonly name: string;
  readonly hostKind: "stack_local" | "stack_param" | "stack_temp" | "stack_closure_env";
  readonly typeIdx: number;
  readonly astNode: object;
  readonly span: SourceSpan;
}

export type RootSlotRef =
  | { readonly kind: "direct"; readonly slotIdx: number }
  | { readonly kind: "composite"; readonly rootSlotId: number };

export type SafepointReason =
  | "gc_alloc"
  | "call"
  | "user_op"
  | "for_iter"
  | "user_drop_hook";

export interface SafepointSite {
  readonly reason: SafepointReason;
  readonly astNode: object;
  readonly span: SourceSpan;
  readonly detail: string;
}

export type NullifyReason = "own_move" | "overwrite" | "explicit_drop";

export interface ShadowNullifyPoint {
  readonly reason: NullifyReason;
  readonly name: string;
  readonly target: RootSlotRef;
  readonly astNode: object;
  readonly span: SourceSpan;
}

export interface FnShadowPlan {
  readonly fnName: string;
  readonly needsShadowFrame: boolean;
  readonly directSlots: readonly ShadowSlotSpec[];
  readonly compositeRoots: readonly CompositeRootSpec[];
  readonly returnTransitRoot: RootSlotRef | null;
  readonly tempRootByExpr: ReadonlyMap<Expr, RootSlotRef>;
  /** 实参表达式落在 own 形参（含未显式写 own 关键字的纯右值实参，如 `take(new gc Node{…})`）的集合，供后端在进被调前原子移交并清零/摘根 */
  readonly ownConsumedArgExprs: ReadonlySet<Expr>;
  readonly safepoints: readonly SafepointSite[];
  /** 死槽置 NULL / 写穿刷新点位（设计卡 §3.2 B 规则 4，第 ⑲ 格计划层契约） */
  readonly nullifyPoints: readonly ShadowNullifyPoint[];
}

export type FnPlanKey = FnDecl | Extract<Expr, { kind: "ClosureExpr" }> | BlueprintTestBlock | BlueprintAssert;

export interface RootsLoweringInput {
  readonly files: readonly ModuleFile[];
  readonly structs: ReadonlyMap<string, StructDecl>;
  readonly enums: ReadonlyMap<string, EnumDecl | ErrorDecl>;
  readonly rawTypeAliases: ReadonlyMap<string, TypeAliasDecl>;
  readonly simpleTypeAliases: ReadonlyMap<string, TypeExpr>;
  readonly traits: ReadonlyMap<string, import("../../core/ast.ts").TraitDecl>;
  readonly methods: ReadonlyMap<string, ReadonlyMap<string, readonly LowerMethodInfo[]>>;
  readonly boundAliasCtx: BoundAliasContext;
  readonly userTraitSupertraits: ReadonlyMap<string, readonly string[]>;
  readonly constKeys: ReadonlySet<string>;
  readonly implConstKeys: ReadonlySet<string>;
  readonly implConstNames?: ReadonlySet<string>;
  readonly variants: ReadonlyMap<string, LowerVariantInfo>;
  readonly hasUserDrop: (typeName: string) => boolean;
  readonly typeInfo: GcTypeInfoRegistry;
  readonly guardSites: GcGuardSiteIndex;
}

export interface LoweredRootsResult {
  readonly fnPlans: Map<FnPlanKey, FnShadowPlan>;
  readonly defaultMethodPlans: Map<ImplDecl, Map<FnDecl, FnShadowPlan>>;
  readonly defaultMethodClosurePlans: Map<ImplDecl, Map<Extract<Expr, { kind: "ClosureExpr" }>, FnShadowPlan>>;
}

/** 内建零分配纯观测方法闭集（设计卡 §3.2 B 规则 3） */
const PURE_ZERO_ALLOC_METHODS: ReadonlySet<string> = new Set([
  "len", "is_empty", "weak", "is_alive", "eq", "hash", "as_slice", "capacity", "is_some", "is_none",
]);

/** 标量类型集（用于判断区间循环与纯算术运算符） */
const SCALAR_NAMES: ReadonlySet<string> = new Set([
  "i8", "i16", "i32", "i64", "u8", "u16", "u32", "u64", "isize", "usize", "f32", "f64", "bool", "char",
]);

/** 判定表达式是否为裸具名位置（非无名右值临时） */
function isNamedPlaceIdent(e: Expr): boolean {
  return e.kind === "IdentExpr" || e.kind === "SelfExpr";
}

/** 判定表达式是否为位置访问链（具名变量、字段、下标、解引用；其底层宿主由内层递归负责保根） */
function isPlaceAccessExpr(e: Expr): boolean {
  return (
    e.kind === "IdentExpr" ||
    e.kind === "SelfExpr" ||
    e.kind === "FieldExpr" ||
    e.kind === "IndexExpr" ||
    (e.kind === "UnaryExpr" && e.op === "*")
  );
}

/** 判定模式树中是否包含任意消费型 own 绑定（规范第 8 卷 §4.3） */
function patternHasOwnBinding(pat: Pattern): boolean {
  switch (pat.kind) {
    case "PatternWildcard":
    case "PatternLiteral":
      return false;
    case "PatternBinding":
      return pat.mode === "own";
    case "PatternSome":
    case "PatternOk":
    case "PatternErr":
      return patternHasOwnBinding(pat.inner);
    case "PatternTuple":
      return pat.items.some(patternHasOwnBinding);
    case "PatternVariant":
      if (pat.tuple !== null && pat.tuple.some(patternHasOwnBinding)) return true;
      if (pat.record !== null && pat.record.some((f) => f.mode === "own" || (f.pattern !== null && patternHasOwnBinding(f.pattern)))) return true;
      return false;
  }
}

/** 判定类型规范化后是否为直接强 gc（含 gc T / gc? T / gc dyn / gc fn；排除 gc(weak)） */
function isDirectStrongGc(
  ty: TypeExpr | null,
  rawAliases: ReadonlyMap<string, TypeAliasDecl>,
  selfTy: TypeExpr | null,
): boolean {
  if (ty === null) return false;
  const r = expandAliasWithMap(substSelfType(ty, selfTy), rawAliases);
  if (isStrongGc(r)) return true;
  if (r.kind === "TypeNullable") {
    const inner = expandAliasWithMap(r.inner, rawAliases);
    return isStrongGc(inner);
  }
  return false;
}

/** 判定类型是否直接或传递性带有用户定义 drop 钩子（委托 sema/drop_eff.ts 单一权威入口，关闭 D343） */
function hasTransitiveUserDrop(
  ty: TypeExpr | null,
  input: Pick<RootsLoweringInput, "structs" | "enums" | "rawTypeAliases" | "hasUserDrop">,
  selfTy: TypeExpr | null,
): boolean {
  if (ty === null) return false;
  return semaHasTransitiveUserDrop(ty, buildLowerDropEffEnv(input), selfTy);
}

/** 推导 NewExpr 分配的底层具体载荷类型（供 allocTypeIdx / handlePayloadTypeIdx 使用） */
function inferNewConcretePayloadType(
  ctx: GcGuardCtx,
  e: Extract<Expr, { kind: "NewExpr" }>,
): TypeExpr | null {
  if (e.operand.kind === "ClosureExpr") return null;
  if (e.operand.ty !== undefined) return e.operand.ty;
  if (e.operand.kind === "ConstructExpr" && e.operand.head.kind === "RecordHead") {
    return e.operand.head.type;
  }
  const opTy = resolveExprGcTyInCtx(ctx, e.operand);
  if (opTy !== null) return opTy;
  // 若 NewExpr 自身定型为 TypeRef(gc/heap/handle, inner)，提取 inner
  if (e.ty !== undefined) {
    const r = resolveTypeInCtx(ctx, e.ty);
    if (r !== null && r.kind === "TypeRef") return r.inner;
  }
  return null;
}

/** 为全模块所有可执行单元（含按 impl 展开的 trait 默认方法体）生成 FnShadowPlan 映射 */
export function lowerModuleRoots(input: RootsLoweringInput): LoweredRootsResult {
  const fnPlans = new Map<FnPlanKey, FnShadowPlan>();
  const defaultMethodPlans = new Map<ImplDecl, Map<FnDecl, FnShadowPlan>>();
  const defaultMethodClosurePlans = new Map<ImplDecl, Map<Extract<Expr, { kind: "ClosureExpr" }>, FnShadowPlan>>();
  const manualEqOrd = collectManualEqOrdTypes(input.files, input.traits, input.rawTypeAliases);

  type TypeScope = Map<string, TypeExpr | null>;
  type SlotScope = Map<string, RootSlotRef>;
  type DropScope = { readonly name: string; readonly type: TypeExpr | null; readonly span: SourceSpan }[];

  const makeGuardCtx = (
    typeScopes: readonly TypeScope[],
    curFnDecl: FnDecl | null,
    implTps: readonly TypeParam[],
    implSelf: TypeExpr | null,
    traitTps?: readonly TypeParam[],
    traitArgs?: readonly TypeExpr[],
  ): GcGuardCtx => {
    const fnTps = [...(curFnDecl?.typeParams ?? []), ...implTps].filter((tp) => !tp.isConst);
    return {
      structs: input.structs,
      enums: input.enums,
      rawTypeAliases: input.rawTypeAliases,
      simpleTypeAliases: input.simpleTypeAliases,
      traits: input.traits,
      methods: input.methods,
      boundAliasCtx: input.boundAliasCtx,
      userTraitSupertraits: input.userTraitSupertraits,
      constKeys: input.constKeys,
      implConstKeys: input.implConstKeys,
      implConstNames: input.implConstNames,
      variants: input.variants,
      curFnDecl,
      implTps,
      implSelf,
      ...(traitTps !== undefined && traitTps.length > 0 ? { traitTps, traitArgs } : {}),
      fnTypeParamNames: new Set(fnTps.map((tp) => tp.name)),
      fnTypeSetParamNames: new Set(),
      uncheckSeqs: new Set(),
      lookupLocalType: (name: string): TypeExpr | null => {
        for (let i = typeScopes.length - 1; i >= 0; i--) {
          if (typeScopes[i]!.has(name)) return typeScopes[i]!.get(name) ?? null;
        }
        return null;
      },
      hasLocal: (name: string): boolean => {
        for (let i = typeScopes.length - 1; i >= 0; i--) {
          if (typeScopes[i]!.has(name)) return true;
        }
        return false;
      },
    };
  };

  const lowerUnit = (
    planKey: FnPlanKey,
    fnName: string,
    params: readonly Param[],
    retTy: TypeExpr | null,
    body: Block | Expr,
    extraExpr: Expr | null,
    curFnDecl: FnDecl | null,
    implTps: readonly TypeParam[],
    implSelf: TypeExpr | null,
    outerTypeScopes: readonly TypeScope[],
    isHook: boolean,
    ownerImpl: ImplDecl | null = null,
    traitTps: readonly TypeParam[] = [],
    traitArgs: readonly TypeExpr[] = [],
  ): FnShadowPlan => {
    // FC-4：async fn 立即失败关闭
    if (curFnDecl !== null && curFnDecl.isAsync) {
      throw new LowerUnsupportedError(
        "ASYNC_FN_UNSUPPORTED",
        `async 帧复合根属 v0.4：${fnName}（FC-4 失败关闭）`,
        curFnDecl.span,
      );
    }

    const substUnitType = (ty: TypeExpr | null): TypeExpr | null => {
      if (ty === null) return null;
      const t0 = traitTps.length > 0 && traitArgs.length > 0
        ? substTypeParamsStatic(ty, traitTps, traitArgs)
        : ty;
      return implSelf !== null ? substSelfType(t0, implSelf) : t0;
    };

    const allTps: readonly TypeParam[] = [...(curFnDecl?.typeParams ?? []), ...implTps];
    const directSlots: ShadowSlotSpec[] = [];
    const compositeRoots: CompositeRootSpec[] = [];
    const tempRootByExpr = new Map<Expr, RootSlotRef>();
    const ownConsumedArgExprs = new Set<Expr>();
    const safepoints: SafepointSite[] = [];
    const nullifyPoints: ShadowNullifyPoint[] = [];

    const typeScopes: TypeScope[] = [...outerTypeScopes.map((s) => new Map(s)), new Map()];
    const slotScopes: SlotScope[] = [new Map()];
    const dropScopes: DropScope[] = [[]];

    const lookupSlot = (name: string): RootSlotRef | null => {
      for (let i = slotScopes.length - 1; i >= 0; i--) {
        const hit = slotScopes[i]!.get(name);
        if (hit !== undefined) return hit;
      }
      return null;
    };

    const allocDirect = (
      name: string,
      kind: ShadowSlotKind,
      astNode: object | null,
      span: SourceSpan,
      isBorrowedParam = false,
      isMutParam = false,
    ): RootSlotRef => {
      const slotIdx = directSlots.length;
      directSlots.push({ slotIdx, name, kind, astNode, isBorrowedParam, isMutParam, span });
      return { kind: "direct", slotIdx };
    };

    const allocComposite = (
      name: string,
      hostKind: CompositeRootSpec["hostKind"],
      typeIdx: number,
      astNode: object,
      span: SourceSpan,
    ): RootSlotRef => {
      const rootSlotId = compositeRoots.length;
      compositeRoots.push({ rootSlotId, name, hostKind, typeIdx, astNode, span });
      return { kind: "composite", rootSlotId };
    };

    /** 按类型分配直接槽或复合根（唯一通过 typeInfo / mayContainStrongGcType 判定） */
    const allocForType = (
      ty: TypeExpr | null,
      name: string,
      directKind: ShadowSlotKind,
      compHostKind: CompositeRootSpec["hostKind"],
      astNode: object,
      span: SourceSpan,
      isBorrowedParam = false,
      isMutParam = false,
    ): RootSlotRef | null => {
      const effTy = substUnitType(ty);
      if (effTy === null) return null;
      if (isDirectStrongGc(effTy, input.rawTypeAliases, implSelf)) {
        // 确保 gc_ref 描述符登记进 typeTable
        input.typeInfo.lookupTypeIdx(effTy, allTps, { allowStackView: true, selfTy: implSelf });
        return allocDirect(name, directKind, astNode, span, isBorrowedParam, isMutParam);
      }
      const typeIdx = input.typeInfo.lookupTypeIdx(effTy, allTps, { allowStackView: true, selfTy: implSelf });
      if (typeIdx === 0) return null;
      return allocComposite(name, compHostKind, typeIdx, astNode, span);
    };

    // 1) 形参入槽（规则 2：W2-4 所有强 gc / GcTrace 复合形参含 own / 只读 / mut / self 一律入槽）
    const topTypes = typeScopes[typeScopes.length - 1]!;
    const topSlots = slotScopes[slotScopes.length - 1]!;
    for (const p of params) {
      const pTy = p.isSelf ? implSelf : substUnitType(p.type);
      topTypes.set(p.name, pTy);
      const isBorrowed = p.mode !== "own" && !(isHook && p.isSelf);
      const isMut = p.mode === "mut";
      const ref = allocForType(pTy, p.name, "direct_param", "stack_param", p, p.span, isBorrowed, isMut);
      if (ref !== null) topSlots.set(p.name, ref);
      if (p.mode === "own" && !(isHook && p.isSelf) && hasTransitiveUserDrop(pTy, input, implSelf)) {
        dropScopes[dropScopes.length - 1]!.push({ name: p.name, type: pTy, span: p.span });
      }
    }

    // 2) 返回中值槽（规则 3 ④：temp_ret）
    let returnTransitRoot: RootSlotRef | null = null;
    if (retTy !== null) {
      const ref = allocForType(retTy, "__ret_slot", "temp_ret", "stack_temp", planKey, (planKey as { span: SourceSpan }).span);
      if (ref !== null) returnTransitRoot = ref;
    }

    const ctx = makeGuardCtx(typeScopes, curFnDecl, implTps, implSelf, traitTps, traitArgs);

    // 3) KA 隐式守卫根槽（规则 3 ⑥：temp_ka_guard，消费 gc_guards.ts 产出；默认方法按 ownerImpl 隔离）
    const fnGuards =
      ownerImpl !== null && (planKey.kind === "FnDecl" || planKey.kind === "ClosureExpr")
        ? (input.guardSites.byDefaultMethod.get(ownerImpl)?.get(planKey) ?? [])
        : (input.guardSites.byFn.get(planKey) ?? []);
    for (let gi = 0; gi < fnGuards.length; gi++) {
      const gs = fnGuards[gi]!;
      if (!gs.capabilities.includes("KA")) continue;
      const ref = allocDirect(`<ka_guard#${gi}:${gs.kind}>`, "temp_ka_guard", gs.astNode, gs.span);
      const node = gs.astNode as { kind?: unknown };
      if (typeof node.kind === "string" && node.kind.endsWith("Expr") && !tempRootByExpr.has(gs.astNode as Expr)) {
        tempRootByExpr.set(gs.astNode as Expr, ref);
      }
    }

    /** 判定一个表达式是否可能命中分配安全点（设计卡 §3.2 B 规则 3 保守口径） */
    const mayHitSafepoint = (e: Expr): boolean => {
      switch (e.kind) {
        case "NewExpr":
          if (e.head.ctor === "gc") return true;
          return e.options.some((o) => mayHitSafepoint(o.value)) || mayHitSafepoint(e.operand);
        case "CallExpr": {
          if (e.callee.kind === "FieldExpr" && !isStaticPathInCtx(ctx, e.callee)) {
            if (PURE_ZERO_ALLOC_METHODS.has(e.callee.name)) {
              const recvTy = resolveExprGcTyInCtx(ctx, e.callee.target);
              // 仅对内建类型或强/弱 gc 引用闭集放行零分配观测；用户自定义结构体同名方法保守视为安全点
              const isUserNominal = recvTy !== null && recvTy.kind === "TypeName" && (input.structs.has(nomName(recvTy)) || input.enums.has(nomName(recvTy)));
              if (!isUserNominal) {
                return mayHitSafepoint(e.callee.target) || e.args.some((a) => mayHitSafepoint(a.value));
              }
            }
          }
          return true;
        }
        case "BinaryExpr": {
          if (hasUserBinaryOperatorInCtx(ctx, e.left, e.right, e.op, manualEqOrd)) return true;
          return mayHitSafepoint(e.left) || mayHitSafepoint(e.right);
        }
        case "UnaryExpr": {
          const ot = resolveExprGcTyInCtx(ctx, e.operand);
          if (hasUserUnaryOperatorInCtx(ctx, ot, e.op)) return true;
          return mayHitSafepoint(e.operand);
        }
        case "ConstructExpr": {
          if (e.head.kind === "ArrayHead" && mayHitSafepoint(e.head.len)) return true;
          if (e.init.kind === "FieldInits") return e.init.items.some((f) => f.value !== null && mayHitSafepoint(f.value));
          if (e.init.kind === "PosInits") return e.init.items.some(mayHitSafepoint);
          if (e.init.kind === "FillInit") return mayHitSafepoint(e.init.value);
          return false;
        }
        case "ArrayLitExpr":
        case "TupleExpr":
          return e.items.some(mayHitSafepoint);
        case "FieldExpr":
        case "OptChainExpr":
        case "CastExpr":
          return mayHitSafepoint(e.target);
        case "IndexExpr": {
          const tt = resolveExprGcTyInCtx(ctx, e.target);
          if (hasUserIndexTargetInCtx(ctx, tt)) return true;
          return mayHitSafepoint(e.target) || mayHitSafepoint(e.index);
        }
        case "PropagateExpr":
        case "OwnExpr":
        case "OldExpr":
        case "AwaitExpr":
          return mayHitSafepoint(e.inner);
        case "IsTestExpr":
          return mayHitSafepoint(e.target);
        case "IfExpr":
          return mayHitSafepoint(e.cond) || blockMayHitSafepoint(e.then) ||
            (e.elseBranch !== null && (e.elseBranch.kind === "Block" ? blockMayHitSafepoint(e.elseBranch) : mayHitSafepoint(e.elseBranch)));
        case "MatchExpr":
          return mayHitSafepoint(e.scrutinee) || e.arms.some((a) =>
            (a.guard !== null && mayHitSafepoint(a.guard)) ||
            (a.body.kind === "Block" ? blockMayHitSafepoint(a.body) : mayHitSafepoint(a.body)),
          );
        case "CatchExpr":
          return mayHitSafepoint(e.inner) || (e.body.kind === "Block" ? blockMayHitSafepoint(e.body) : mayHitSafepoint(e.body));
        case "DivergeExpr":
          return e.value !== null && mayHitSafepoint(e.value);
        case "ClosureExpr":
        case "IdentExpr":
        case "SelfExpr":
        case "ResultExpr":
        case "LiteralExpr":
        case "NullExpr":
        case "TypeQueryExpr":
        case "SpinExpr":
        case "ErrorExpr":
          return false;
      }
    };

    const stmtMayHitSafepoint = (s: Stmt): boolean => {
      switch (s.kind) {
        case "AnnotatedStmt": return stmtMayHitSafepoint(s.stmt);
        case "ValStmt":
        case "VarStmt": return mayHitSafepoint(s.value);
        case "AssignStmt": {
          const ua = hasUserAssignOpInCtx(ctx, s);
          if (ua.hasUserAssignOp || ua.userIndexSegs.some(Boolean)) return true;
          if (s.target.path.some((seg) => seg.kind === "PlaceCall" || (seg.kind === "index" && mayHitSafepoint(seg.index)))) return true;
          return mayHitSafepoint(s.value);
        }
        case "ExprStmt": return mayHitSafepoint(s.expr);
        case "ReturnStmt": return s.value !== null && mayHitSafepoint(s.value);
        case "RaiseStmt":
        case "YieldStmt": return mayHitSafepoint(s.value);
        case "DropStmt": return true;
        case "GuardStmt": return mayHitSafepoint(s.cond) || blockMayHitSafepoint(s.elseBlock);
        case "WhileStmt": return mayHitSafepoint(s.cond) || blockMayHitSafepoint(s.body);
        case "ForStmt": return true;
        case "MaskStmt":
        case "UncheckStmt":
        case "RcheckStmt": return blockMayHitSafepoint(s.body);
        case "BreakStmt":
        case "ContinueStmt": return false;
      }
    };

    const blockMayHitSafepoint = (b: Block): boolean =>
      b.stmts.some(stmtMayHitSafepoint) || (b.tail !== null && mayHitSafepoint(b.tail));

    let tempSeq = 0;
    const ensureTempRoot = (expr: Expr, kind: ShadowSlotKind, ty: TypeExpr | null): RootSlotRef | null => {
      if (expr.kind === "NullExpr" || expr.kind === "LiteralExpr") return null;
      const existing = tempRootByExpr.get(expr);
      if (existing !== undefined) return existing;
      const effTy = ty ?? resolveExprGcTyInCtx(ctx, expr);
      if (effTy === null) return null;
      const ref = allocForType(effTy, `<${kind}#${tempSeq++}>`, kind, "stack_temp", expr, expr.span);
      if (ref !== null) tempRootByExpr.set(expr, ref);
      return ref;
    };

    /** 消费型 own 模式命中后，为具名宿主或无名临时宿主补发 own_move 死槽清零点（单一真值源） */
    const recordPatternHostOwnMove = (scrut: Expr, pat: Pattern, astNode: object, span: SourceSpan): void => {
      if (!patternHasOwnBinding(pat)) return;
      if (scrut.kind === "IdentExpr" || scrut.kind === "SelfExpr") {
        const nm = scrut.kind === "SelfExpr" ? "self" : scrut.name;
        const slot = lookupSlot(nm);
        if (slot !== null) {
          nullifyPoints.push({ reason: "own_move", name: nm, target: slot, astNode, span });
        }
        return;
      }
      const tempRef = tempRootByExpr.get(scrut);
      if (tempRef !== undefined) {
        const tempName =
          tempRef.kind === "direct"
            ? (directSlots[tempRef.slotIdx]?.name ?? `<temp_host#${tempRef.slotIdx}>`)
            : (compositeRoots[tempRef.rootSlotId]?.name ?? `<temp_host#${tempRef.rootSlotId}>`);
        nullifyPoints.push({ reason: "own_move", name: tempName, target: tempRef, astNode, span });
      }
    };

    const checkMemberListCtorFields = (members: readonly Expr[], outerHasSp: boolean): void => {
      for (let i = 0; i < members.length; i++) {
        const m = members[i]!;
        const laterHasSp = outerHasSp || members.slice(i + 1).some(mayHitSafepoint);
        if (laterHasSp) {
          ensureTempRoot(m, "temp_ctor_field", resolveExprGcTyInCtx(ctx, m));
        }
      }
    };

    const walkExpr = (
      e: Expr,
      outerNewKind: "gc" | "heap" | "handle" | null = null,
      hasLaterSafepoint = false,
    ): void => {
      switch (e.kind) {
        case "AwaitExpr":
          // FC-4：AwaitExpr 失败关闭
          throw new LowerUnsupportedError(
            "AWAIT_UNSUPPORTED",
            `async 帧复合根属 v0.4：${fnName} 含 AwaitExpr（FC-4 失败关闭）`,
            e.span,
          );

        case "NewExpr": {
          const refCtor = e.head.ctor;
          const opHasSp = hasLaterSafepoint || refCtor === "gc" || mayHitSafepoint(e.operand);
          for (let oi = 0; oi < e.options.length; oi++) {
            const optLaterSp = opHasSp || e.options.slice(oi + 1).some((o) => mayHitSafepoint(o.value));
            walkExpr(e.options[oi]!.value, null, optLaterSp);
          }
          if (refCtor === "gc") {
            safepoints.push({ reason: "gc_alloc", astNode: e, span: e.span, detail: "new gc" });
            if (e.operand.kind === "ClosureExpr") {
              walkExpr(e.operand, "gc", true);
              const envIdx =
                ownerImpl !== null
                  ? (input.typeInfo.defaultMethodClosureEnvTypeIdx.get(ownerImpl)?.get(e.operand) ?? 0)
                  : (input.typeInfo.closureEnvTypeIdx.get(e.operand) ?? 0);
              input.typeInfo.recordAllocType(e, null, allTps, implSelf);
              // 闭包分配载荷受 temp_ctor_field 保护（当闭包捕获含 gc 时）
              if (envIdx > 0) {
                const ref = allocComposite(`<temp_ctor_field#${tempSeq++}>`, "stack_temp", envIdx, e.operand, e.operand.span);
                tempRootByExpr.set(e.operand, ref);
              }
            } else {
              const concreteTy = substUnitType(inferNewConcretePayloadType(ctx, e));
              const payloadIdx = input.typeInfo.recordAllocType(e, concreteTy, allTps, implSelf);
              if (payloadIdx > 0) {
                ensureTempRoot(e.operand, "temp_ctor_field", concreteTy);
              }
              walkExpr(e.operand, "gc", true);
            }
          } else if (refCtor === "heap") {
            if (e.operand.kind === "ClosureExpr") {
              walkExpr(e.operand, "heap", hasLaterSafepoint);
            } else {
              const concreteTy = substUnitType(inferNewConcretePayloadType(ctx, e));
              input.typeInfo.recordAllocType(e, concreteTy, allTps, implSelf);
              walkExpr(e.operand, "heap", hasLaterSafepoint);
            }
          } else if (refCtor === "handle") {
            const payloadTy = substUnitType(inferNewConcretePayloadType(ctx, e));
            input.typeInfo.recordHandlePayload(e, payloadTy, allTps, implSelf);
            walkExpr(e.operand, "handle", hasLaterSafepoint);
          } else {
            walkExpr(e.operand, null, hasLaterSafepoint);
          }
          break;
        }

        case "CallExpr": {
          const isMethodCall = e.callee.kind === "FieldExpr" && !isStaticPathInCtx(ctx, e.callee);
          const isCallSafepoint = mayHitSafepoint(e);
          if (isCallSafepoint) {
            safepoints.push({ reason: "call", astNode: e, span: e.span, detail: "call" });
          }
          const anyArgHasSp = e.args.some((a) => mayHitSafepoint(a.value));
          const calleeLaterSp = hasLaterSafepoint || isCallSafepoint || anyArgHasSp;
          // ② 方法链临时接收者 temp_recv
          if (isMethodCall) {
            const recv = (e.callee as Extract<Expr, { kind: "FieldExpr" }>).target;
            if (!isNamedPlaceIdent(recv)) {
              ensureTempRoot(recv, "temp_recv", resolveExprGcTyInCtx(ctx, recv));
            }
            walkExpr(recv, null, calleeLaterSp);
          } else {
            walkExpr(e.callee, null, calleeLaterSp);
          }
          // ① 实参中间值 temp_arg（遵循 core/02 §2.1 从左到右求值序；own 具名实参经 held() 移出至临时槽后同样需保根）
          // 直接消费检查器在调用点写入的权威形参模态（e.inst.callParamModes），不在降级层重复解析被调者
          const callParamModes = e.inst?.callParamModes ?? null;
          for (let i = 0; i < e.args.length; i++) {
            const arg = e.args[i]!;
            const isOwnParam = arg.mode === "own" || callParamModes?.[i] === "own";
            const laterHasSp = hasLaterSafepoint || isCallSafepoint || e.args.slice(i + 1).some((a) => mayHitSafepoint(a.value));
            if (laterHasSp && (arg.mode === "own" || !isNamedPlaceIdent(arg.value))) {
              ensureTempRoot(arg.value, "temp_arg", resolveExprGcTyInCtx(ctx, arg.value));
            }
            // 规则 4：own 实参死槽清零点（覆盖具名 `own x` 与未显式写 `own` 的 own 形参右值临时）
            if (arg.mode === "own" && arg.value.kind === "IdentExpr") {
              const slot = lookupSlot(arg.value.name);
              if (slot !== null) {
                nullifyPoints.push({ reason: "own_move", name: arg.value.name, target: slot, astNode: arg, span: arg.span });
              }
            } else if (isOwnParam && !isNamedPlaceIdent(arg.value)) {
              const tempRef = tempRootByExpr.get(arg.value);
              if (tempRef !== undefined) {
                if (arg.mode === null) ownConsumedArgExprs.add(arg.value);
                const tempName =
                  tempRef.kind === "direct"
                    ? (directSlots[tempRef.slotIdx]?.name ?? `<temp_arg#${tempRef.slotIdx}>`)
                    : (compositeRoots[tempRef.rootSlotId]?.name ?? `<temp_arg#${tempRef.rootSlotId}>`);
                nullifyPoints.push({ reason: "own_move", name: tempName, target: tempRef, astNode: arg, span: arg.span });
              }
            }
            walkExpr(arg.value, null, laterHasSp);
          }
          break;
        }

        case "OwnExpr": {
          // D371 审计对齐：纯视图（isView ∧ ¬needsDrop）上的 `own` 属 W0203 空操作不移交；含 gc 字段的视图结构体（needsDrop=yes）照常移交并生成 own_move 死槽清零点
          const innerTy = resolveExprGcTyInCtx(ctx, e.inner);
          const isViewNoop =
            innerTy !== null &&
            isViewType(input.typeInfo.predIndex, innerTy) === "yes" &&
            needsDropType(input.typeInfo.predIndex, innerTy) === "no";
          if (!isViewNoop && (e.inner.kind === "IdentExpr" || e.inner.kind === "SelfExpr")) {
            const nm = e.inner.kind === "SelfExpr" ? "self" : e.inner.name;
            const slot = lookupSlot(nm);
            if (slot !== null) {
              nullifyPoints.push({ reason: "own_move", name: nm, target: slot, astNode: e, span: e.span });
            }
          }
          walkExpr(e.inner, null, hasLaterSafepoint);
          break;
        }

        case "ConstructExpr": {
          if (e.head.kind === "ArrayHead") walkExpr(e.head.len, null, hasLaterSafepoint || outerNewKind === "gc");
          const isOuterGc = outerNewKind === "gc";
          const outerSp = hasLaterSafepoint || isOuterGc;
          if (e.init.kind === "FieldInits") {
            const items = e.init.items;
            for (let i = 0; i < items.length; i++) {
              const f = items[i]!;
              const laterHasSp =
                outerSp || items.slice(i + 1).some((lf) => lf.value !== null && mayHitSafepoint(lf.value));
              if (laterHasSp) {
                if (f.value !== null) {
                  ensureTempRoot(f.value, "temp_ctor_field", resolveExprGcTyInCtx(ctx, f.value));
                } else {
                  const shTy = ctx.lookupLocalType(f.name);
                  if (shTy !== null) {
                    allocForType(shTy, `<temp_ctor_field#${tempSeq++}>`, "temp_ctor_field", "stack_temp", f, f.span);
                  }
                }
              }
            }
            for (let i = 0; i < items.length; i++) {
              const f = items[i]!;
              if (f.value !== null) {
                const laterHasSp =
                  outerSp || items.slice(i + 1).some((lf) => lf.value !== null && mayHitSafepoint(lf.value));
                walkExpr(f.value, null, laterHasSp);
              }
            }
          } else if (e.init.kind === "PosInits") {
            checkMemberListCtorFields(e.init.items, outerSp);
            for (let i = 0; i < e.init.items.length; i++) {
              const laterHasSp = outerSp || e.init.items.slice(i + 1).some(mayHitSafepoint);
              walkExpr(e.init.items[i]!, null, laterHasSp);
            }
          } else if (e.init.kind === "FillInit") {
            walkExpr(e.init.value, null, outerSp);
          }
          break;
        }

        case "ArrayLitExpr":
        case "TupleExpr": {
          const outerSp = hasLaterSafepoint || outerNewKind === "gc";
          checkMemberListCtorFields(e.items, outerSp);
          for (let i = 0; i < e.items.length; i++) {
            const laterHasSp = outerSp || e.items.slice(i + 1).some(mayHitSafepoint);
            walkExpr(e.items[i]!, null, laterHasSp);
          }
          break;
        }

        case "ClosureExpr": {
          const isBoxed = outerNewKind === "heap" || outerNewKind === "gc";
          const envSlots: ClosureEnvSlotInput[] = [];
          let envIdx = 0;
          const capTypeMap = new Map<string, TypeExpr | null>();
          for (let ci = 0; ci < e.captures.length; ci++) {
            const cap = e.captures[ci]!;
            const rawCTy = cap.init !== null ? resolveExprGcTyInCtx(ctx, cap.init) : ctx.lookupLocalType(cap.name);
            const cTy = substUnitType(rawCTy);
            capTypeMap.set(cap.name, cTy);
            if (isBoxed && (cap.mode === "own" || cap.mode === "copy")) {
              const laterCapHasSp =
                outerNewKind === "gc" || e.captures.slice(ci + 1).some((lc) => lc.init !== null && mayHitSafepoint(lc.init));
              if (laterCapHasSp && cTy !== null) {
                if (cap.init !== null) ensureTempRoot(cap.init, "temp_ctor_field", cTy);
                else allocForType(cTy, `<temp_ctor_field#${tempSeq++}>`, "temp_ctor_field", "stack_temp", cap, cap.span);
              }
              if (cap.mode === "own") {
                if (cap.init === null) {
                  const slot = lookupSlot(cap.name);
                  if (slot !== null) {
                    nullifyPoints.push({ reason: "own_move", name: cap.name, target: slot, astNode: cap, span: cap.span });
                  }
                } else if (cap.init.kind === "IdentExpr" || cap.init.kind === "SelfExpr") {
                  const isCapViewNoop =
                    cTy !== null &&
                    isViewType(input.typeInfo.predIndex, cTy) === "yes" &&
                    needsDropType(input.typeInfo.predIndex, cTy) === "no";
                  if (!isCapViewNoop) {
                    const nm = cap.init.kind === "SelfExpr" ? "self" : cap.init.name;
                    const slot = lookupSlot(nm);
                    if (slot !== null) {
                      nullifyPoints.push({ reason: "own_move", name: nm, target: slot, astNode: cap.init, span: cap.init.span });
                    }
                  }
                }
              }
            }
            const capLaterSp =
              hasLaterSafepoint ||
              outerNewKind === "gc" ||
              e.captures.slice(ci + 1).some((lc) => lc.init !== null && mayHitSafepoint(lc.init));
            if (cap.init !== null) walkExpr(cap.init, null, capLaterSp);
            // 对 boxed 闭包（heap fn / gc fn），所有捕获均进 env 数组；
            // 对栈闭包，copy/own 值捕获进栈闭包环境，借用捕获由 temp_ka_guard 承担
            const entersEnv = isBoxed || cap.mode === "copy" || cap.mode === "own";
            if (entersEnv) {
              envSlots.push({ envIdx, name: cap.name, type: cTy });
              envIdx++;
            }
          }
          const envTypeIdx = input.typeInfo.registerClosureEnv(
            e,
            envSlots,
            allTps,
            implSelf,
            ownerImpl,
            ownerImpl !== null ? fnName : undefined,
          );
          // 栈闭包环境含 gc 捕获 → 在外层帧登记第 1 类 stack_closure_env 复合根（next/03 §3.2 / §7 规则 6）
          if (!isBoxed && envTypeIdx > 0) {
            allocComposite(`<closure_env@${e.span.startLine}:${e.span.startCol}>`, "stack_closure_env", envTypeIdx, e, e.span);
          }
          // 递归为闭包体生成独立的 FnShadowPlan（FC-7；trait 默认方法内闭包按 ownerImpl 隔离）
          const clFnName = `${fnName}::closure@${e.span.startLine}:${e.span.startCol}`;
          const clPlan = lowerUnit(
            e,
            clFnName,
            e.params,
            e.ret?.type ?? null,
            e.body,
            null,
            curFnDecl,
            implTps,
            implSelf,
            [...typeScopes, capTypeMap],
            false,
            ownerImpl,
            traitTps,
            traitArgs,
          );
          if (ownerImpl !== null) {
            let clMap = defaultMethodClosurePlans.get(ownerImpl);
            if (clMap === undefined) {
              clMap = new Map();
              defaultMethodClosurePlans.set(ownerImpl, clMap);
            }
            clMap.set(e, clPlan);
          } else {
            fnPlans.set(e, clPlan);
          }
          break;
        }

        case "MatchExpr": {
          // ⑤ 无名宿主临时 temp_host
          if (!isNamedPlaceIdent(e.scrutinee)) {
            ensureTempRoot(e.scrutinee, "temp_host", resolveExprGcTyInCtx(ctx, e.scrutinee));
          }
          const scrutLaterSp =
            hasLaterSafepoint ||
            e.arms.some(
              (a) =>
                (a.guard !== null && mayHitSafepoint(a.guard)) ||
                (a.body.kind === "Block" ? blockMayHitSafepoint(a.body) : mayHitSafepoint(a.body)),
            );
          walkExpr(e.scrutinee, null, scrutLaterSp);
          const scrutTy = resolveExprGcTyInCtx(ctx, e.scrutinee);
          for (const arm of e.arms) {
            recordPatternHostOwnMove(e.scrutinee, arm.pattern, arm, arm.span);
            const binds = extractPatternBindings(ctx, arm.pattern, scrutTy);
            const armTypes: TypeScope = new Map();
            const armSlots: SlotScope = new Map();
            const armDrops: DropScope = [];
            for (const b of binds) {
              armTypes.set(b.name, b.ty);
              const ref = allocForType(b.ty, b.name, "direct_local", "stack_local", b.node, b.node.span);
              if (ref !== null) armSlots.set(b.name, ref);
              if (b.own && hasTransitiveUserDrop(b.ty, input, implSelf)) {
                armDrops.push({ name: b.name, type: b.ty, span: b.node.span });
              }
            }
            typeScopes.push(armTypes);
            slotScopes.push(armSlots);
            dropScopes.push(armDrops);
            if (arm.guard !== null) walkExpr(arm.guard);
            if (arm.body.kind === "Block") walkBlock(arm.body);
            else walkExpr(arm.body);
            emitScopeDropSafepoints(armDrops, arm.span);
            dropScopes.pop();
            slotScopes.pop();
            typeScopes.pop();
          }
          break;
        }

        case "IfExpr": {
          const condLaterSp =
            hasLaterSafepoint ||
            blockMayHitSafepoint(e.then) ||
            (e.elseBranch !== null &&
              (e.elseBranch.kind === "Block" ? blockMayHitSafepoint(e.elseBranch) : mayHitSafepoint(e.elseBranch)));
          walkExpr(e.cond, null, condLaterSp);
          const condTypes: TypeScope = new Map();
          const condSlots: SlotScope = new Map();
          const collectCondIs = (c: Expr): void => {
            if (c.kind === "BinaryExpr" && c.op === "&&") {
              collectCondIs(c.left);
              collectCondIs(c.right);
              return;
            }
            if (c.kind === "IsTestExpr") {
              if (!isNamedPlaceIdent(c.target)) {
                ensureTempRoot(c.target, "temp_host", resolveExprGcTyInCtx(ctx, c.target));
              }
              recordPatternHostOwnMove(c.target, c.pattern, c, c.span);
              const tTy = resolveExprGcTyInCtx(ctx, c.target);
              for (const b of extractPatternBindings(ctx, c.pattern, tTy)) {
                condTypes.set(b.name, b.ty);
                const ref = allocForType(b.ty, b.name, "direct_local", "stack_local", b.node, b.node.span);
                if (ref !== null) condSlots.set(b.name, ref);
              }
            }
          };
          collectCondIs(e.cond);
          typeScopes.push(condTypes);
          slotScopes.push(condSlots);
          dropScopes.push([]);
          walkBlock(e.then);
          emitScopeDropSafepoints(dropScopes[dropScopes.length - 1]!, e.then.span);
          dropScopes.pop();
          slotScopes.pop();
          typeScopes.pop();
          if (e.elseBranch !== null) {
            if (e.elseBranch.kind === "Block") {
              typeScopes.push(new Map());
              slotScopes.push(new Map());
              dropScopes.push([]);
              walkBlock(e.elseBranch);
              emitScopeDropSafepoints(dropScopes[dropScopes.length - 1]!, e.elseBranch.span);
              dropScopes.pop();
              slotScopes.pop();
              typeScopes.pop();
            } else {
              walkExpr(e.elseBranch);
            }
          }
          break;
        }

        case "IsTestExpr":
          if (!isNamedPlaceIdent(e.target)) {
            ensureTempRoot(e.target, "temp_host", resolveExprGcTyInCtx(ctx, e.target));
          }
          walkExpr(e.target, null, hasLaterSafepoint);
          break;

        case "BinaryExpr": {
          const lt = resolveExprGcTyInCtx(ctx, e.left);
          const isUserOp = hasUserBinaryOperatorInCtx(ctx, e.left, e.right, e.op, manualEqOrd);
          if (isUserOp) {
            safepoints.push({ reason: "user_op", astNode: e, span: e.span, detail: `op ${e.op}` });
          }
          const leftLaterSp = hasLaterSafepoint || isUserOp || mayHitSafepoint(e.right);
          const rightLaterSp = hasLaterSafepoint || isUserOp;
          if (leftLaterSp && !isNamedPlaceIdent(e.left)) {
            ensureTempRoot(e.left, "temp_arg", lt);
          }
          walkExpr(e.left, null, leftLaterSp);
          if (rightLaterSp && !isNamedPlaceIdent(e.right)) {
            ensureTempRoot(e.right, "temp_arg", resolveExprGcTyInCtx(ctx, e.right));
          }
          walkExpr(e.right, null, rightLaterSp);
          break;
        }

        case "UnaryExpr": {
          const ot = resolveExprGcTyInCtx(ctx, e.operand);
          const isUserOp = hasUserUnaryOperatorInCtx(ctx, ot, e.op);
          if (isUserOp) {
            safepoints.push({ reason: "user_op", astNode: e, span: e.span, detail: `unary ${e.op}` });
          }
          const opLaterSp = hasLaterSafepoint || isUserOp;
          if (opLaterSp && e.op === "*" && !isPlaceAccessExpr(e.operand)) {
            ensureTempRoot(e.operand, "temp_host", ot);
          } else if (isUserOp && !isNamedPlaceIdent(e.operand)) {
            ensureTempRoot(e.operand, "temp_arg", ot);
          }
          walkExpr(e.operand, null, opLaterSp);
          break;
        }

        case "FieldExpr":
        case "OptChainExpr":
          if (hasLaterSafepoint && !isPlaceAccessExpr(e.target)) {
            ensureTempRoot(e.target, "temp_host", resolveExprGcTyInCtx(ctx, e.target));
          }
          walkExpr(e.target, null, hasLaterSafepoint);
          break;
        case "CastExpr":
          walkExpr(e.target, null, hasLaterSafepoint);
          break;
        case "IndexExpr": {
          const tt = resolveExprGcTyInCtx(ctx, e.target);
          const isUserIdx = hasUserIndexTargetInCtx(ctx, tt);
          if (isUserIdx) {
            safepoints.push({ reason: "user_op", astNode: e, span: e.span, detail: "op []" });
          }
          const targetLaterSp = hasLaterSafepoint || isUserIdx || mayHitSafepoint(e.index);
          const indexLaterSp = hasLaterSafepoint || isUserIdx;
          if (targetLaterSp && !isPlaceAccessExpr(e.target)) {
            ensureTempRoot(e.target, "temp_host", tt);
          }
          walkExpr(e.target, null, targetLaterSp);
          if (indexLaterSp && !isNamedPlaceIdent(e.index)) {
            ensureTempRoot(e.index, "temp_arg", resolveExprGcTyInCtx(ctx, e.index));
          }
          walkExpr(e.index, null, indexLaterSp);
          break;
        }
        case "PropagateExpr":
        case "OldExpr":
          walkExpr(e.inner, null, hasLaterSafepoint);
          break;
        case "CatchExpr": {
          const innerLaterSp =
            hasLaterSafepoint ||
            (e.body.kind === "Block" ? blockMayHitSafepoint(e.body) : mayHitSafepoint(e.body));
          walkExpr(e.inner, null, innerLaterSp);
          const cTypes: TypeScope = new Map();
          if (e.binder !== null) cTypes.set(e.binder, e.binderTy ?? null);
          typeScopes.push(cTypes);
          slotScopes.push(new Map());
          dropScopes.push([]);
          if (e.body.kind === "Block") walkBlock(e.body);
          else walkExpr(e.body);
          emitScopeDropSafepoints(dropScopes[dropScopes.length - 1]!, e.span);
          dropScopes.pop();
          slotScopes.pop();
          typeScopes.pop();
          break;
        }
        case "DivergeExpr":
          if (e.value !== null) walkExpr(e.value);
          break;
        case "SpinExpr":
          if (e.cond !== null) walkExpr(e.cond);
          typeScopes.push(new Map());
          slotScopes.push(new Map());
          dropScopes.push([]);
          walkBlock(e.then);
          emitScopeDropSafepoints(dropScopes[dropScopes.length - 1]!, e.then.span);
          dropScopes.pop();
          slotScopes.pop();
          typeScopes.pop();
          if (e.elseBranch !== null) {
            typeScopes.push(new Map());
            slotScopes.push(new Map());
            dropScopes.push([]);
            walkBlock(e.elseBranch);
            emitScopeDropSafepoints(dropScopes[dropScopes.length - 1]!, e.elseBranch.span);
            dropScopes.pop();
            slotScopes.pop();
            typeScopes.pop();
          }
          break;
        case "IdentExpr":
        case "SelfExpr":
        case "ResultExpr":
        case "LiteralExpr":
        case "NullExpr":
        case "TypeQueryExpr":
        case "ErrorExpr":
          break;
      }
    };

    const emitScopeDropSafepoints = (scopeDrops: DropScope, span: SourceSpan): void => {
      // 按 LIFO 逆序登记作用域出口用户 drop 钩子安全点（矩阵第 ⑳ 格）
      for (let i = scopeDrops.length - 1; i >= 0; i--) {
        const d = scopeDrops[i]!;
        safepoints.push({
          reason: "user_drop_hook",
          astNode: d,
          span,
          detail: `scope_exit drop ${d.name}`,
        });
      }
    };

    const walkStmt = (s: Stmt): void => {
      switch (s.kind) {
        case "AnnotatedStmt":
          walkStmt(s.stmt);
          break;
        case "ValStmt": {
          walkExpr(s.value);
          recordPatternHostOwnMove(s.value, s.pattern, s, s.span);
          const valTy = s.typeAnn ?? resolveExprGcTyInCtx(ctx, s.value);
          const binds = extractPatternBindings(ctx, s.pattern, valTy);
          const curTypes = typeScopes[typeScopes.length - 1]!;
          const curSlots = slotScopes[slotScopes.length - 1]!;
          const curDrops = dropScopes[dropScopes.length - 1]!;
          for (const b of binds) {
            curTypes.set(b.name, b.ty);
            const ref = allocForType(b.ty, b.name, "direct_local", "stack_local", s, s.span);
            if (ref !== null) curSlots.set(b.name, ref);
            if (hasTransitiveUserDrop(b.ty, input, implSelf)) {
              curDrops.push({ name: b.name, type: b.ty, span: s.span });
            }
          }
          break;
        }
        case "VarStmt": {
          walkExpr(s.value);
          const valTy = s.typeAnn ?? resolveExprGcTyInCtx(ctx, s.value);
          typeScopes[typeScopes.length - 1]!.set(s.name, valTy);
          const ref = allocForType(valTy, s.name, "direct_local", "stack_local", s, s.span);
          if (ref !== null) slotScopes[slotScopes.length - 1]!.set(s.name, ref);
          if (hasTransitiveUserDrop(valTy, input, implSelf)) {
            dropScopes[dropScopes.length - 1]!.push({ name: s.name, type: valTy, span: s.span });
          }
          break;
        }
        case "AssignStmt": {
          const isGcWrite = (input.guardSites.byNode.get(s) ?? []).some(
            (gs) => gs.kind === "write_checkpoint" && (ownerImpl === null ? gs.ownerImpl === undefined : gs.ownerImpl === ownerImpl),
          );
          const ua = hasUserAssignOpInCtx(ctx, s);
          const hasUserSegIdx = ua.userIndexSegs.some(Boolean);
          if (ua.hasUserAssignOp || hasUserSegIdx) {
            safepoints.push({ reason: "user_op", astNode: s, span: s.span, detail: `assign ${s.op}` });
          }
          const hasPathSafepoint =
            isGcWrite ||
            ua.hasUserAssignOp ||
            hasUserSegIdx ||
            s.target.path.some((seg) => seg.kind === "PlaceCall" || (seg.kind === "index" && mayHitSafepoint(seg.index)));
          const targetOverwriteUserDrop =
            s.op === "=" &&
            s.target.path.length === 0 &&
            hasTransitiveUserDrop(ctx.lookupLocalType(s.target.base), input, implSelf);
          const valLaterSp = hasPathSafepoint || targetOverwriteUserDrop;
          if (hasPathSafepoint) {
            ensureTempRoot(s.value, "temp_arg", resolveExprGcTyInCtx(ctx, s.value));
          }
          walkExpr(s.value, null, valLaterSp);
          for (let si = 0; si < s.target.path.length; si++) {
            const seg = s.target.path[si]!;
            if (seg.kind === "index") {
              const laterSegSp =
                isGcWrite ||
                targetOverwriteUserDrop ||
                ua.hasUserAssignOp ||
                ua.userIndexSegs[si] === true ||
                s.target.path.slice(si + 1).some((ns, offset) =>
                  ns.kind === "PlaceCall" ||
                  ua.userIndexSegs[si + 1 + offset] === true ||
                  (ns.kind === "index" && mayHitSafepoint(ns.index)),
                );
              if (laterSegSp && !isNamedPlaceIdent(seg.index)) {
                ensureTempRoot(seg.index, "temp_arg", resolveExprGcTyInCtx(ctx, seg.index));
              }
              walkExpr(seg.index, null, laterSegSp);
            }
          }
          if (s.op === "=" && s.target.path.length === 0) {
            const slot = lookupSlot(s.target.base);
            if (slot !== null) {
              nullifyPoints.push({ reason: "overwrite", name: s.target.base, target: slot, astNode: s, span: s.span });
            }
            const baseTy = ctx.lookupLocalType(s.target.base);
            if (hasTransitiveUserDrop(baseTy, input, implSelf)) {
              safepoints.push({ reason: "user_drop_hook", astNode: s, span: s.span, detail: `overwrite drop ${s.target.base}` });
            }
          }
          break;
        }
        case "DropStmt": {
          walkExpr(s.target);
          const vTy = resolveExprGcTyInCtx(ctx, s.target);
          if (hasTransitiveUserDrop(vTy, input, implSelf)) {
            safepoints.push({ reason: "user_drop_hook", astNode: s, span: s.span, detail: "explicit drop" });
          }
          if (s.target.kind === "IdentExpr") {
            const slot = lookupSlot(s.target.name);
            if (slot !== null) {
              nullifyPoints.push({ reason: "explicit_drop", name: s.target.name, target: slot, astNode: s, span: s.span });
            }
          }
          break;
        }
        case "GuardStmt": {
          walkExpr(s.cond, null, blockMayHitSafepoint(s.elseBlock));
          const guardTypes: TypeScope = new Map();
          const guardSlots: SlotScope = new Map();
          const collectGuardIs = (c: Expr): void => {
            if (c.kind === "BinaryExpr" && c.op === "&&") {
              collectGuardIs(c.left);
              collectGuardIs(c.right);
              return;
            }
            if (c.kind === "IsTestExpr") {
              if (!isNamedPlaceIdent(c.target)) {
                ensureTempRoot(c.target, "temp_host", resolveExprGcTyInCtx(ctx, c.target));
              }
              recordPatternHostOwnMove(c.target, c.pattern, c, c.span);
              const tTy = resolveExprGcTyInCtx(ctx, c.target);
              for (const b of extractPatternBindings(ctx, c.pattern, tTy)) {
                guardTypes.set(b.name, b.ty);
                const ref = allocForType(b.ty, b.name, "direct_local", "stack_local", b.node, b.node.span);
                if (ref !== null) guardSlots.set(b.name, ref);
              }
            }
          };
          collectGuardIs(s.cond);
          typeScopes.push(new Map());
          slotScopes.push(new Map());
          dropScopes.push([]);
          walkBlock(s.elseBlock);
          emitScopeDropSafepoints(dropScopes[dropScopes.length - 1]!, s.elseBlock.span);
          dropScopes.pop();
          slotScopes.pop();
          typeScopes.pop();
          // guard 成功后绑定留在当前作用域
          const curTypes = typeScopes[typeScopes.length - 1]!;
          const curSlots = slotScopes[slotScopes.length - 1]!;
          for (const [k, v] of guardTypes) curTypes.set(k, v);
          for (const [k, v] of guardSlots) curSlots.set(k, v);
          break;
        }
        case "WhileStmt": {
          walkExpr(s.cond, null, blockMayHitSafepoint(s.body));
          const wTypes: TypeScope = new Map();
          const wSlots: SlotScope = new Map();
          const collectWhileIs = (c: Expr): void => {
            if (c.kind === "BinaryExpr" && c.op === "&&") {
              collectWhileIs(c.left);
              collectWhileIs(c.right);
              return;
            }
            if (c.kind === "IsTestExpr") {
              if (!isNamedPlaceIdent(c.target)) {
                ensureTempRoot(c.target, "temp_host", resolveExprGcTyInCtx(ctx, c.target));
              }
              recordPatternHostOwnMove(c.target, c.pattern, c, c.span);
              const tTy = resolveExprGcTyInCtx(ctx, c.target);
              for (const b of extractPatternBindings(ctx, c.pattern, tTy)) {
                wTypes.set(b.name, b.ty);
                const ref = allocForType(b.ty, b.name, "direct_local", "stack_local", b.node, b.node.span);
                if (ref !== null) wSlots.set(b.name, ref);
              }
            }
          };
          collectWhileIs(s.cond);
          typeScopes.push(wTypes);
          slotScopes.push(wSlots);
          dropScopes.push([]);
          walkBlock(s.body);
          emitScopeDropSafepoints(dropScopes[dropScopes.length - 1]!, s.body.span);
          dropScopes.pop();
          slotScopes.pop();
          typeScopes.pop();
          break;
        }
        case "ForStmt": {
          // ⑤ 遍历无名宿主临时 temp_host（含 for own 移入外围槽、.iterate()/.enumerate() 解包目标与 for §8.4 稳定根）
          const isForOwn = s.itemMode === "own" || s.iterMode === "own";
          if (isForOwn || !isNamedPlaceIdent(s.iter)) {
            ensureTempRoot(s.iter, "temp_host", resolveExprGcTyInCtx(ctx, s.iter));
          }
          if (isForOwn && s.iter.kind === "IdentExpr") {
            const slot = lookupSlot(s.iter.name);
            if (slot !== null) {
              nullifyPoints.push({ reason: "own_move", name: s.iter.name, target: slot, astNode: s, span: s.iter.span });
            }
          }
          if (
            s.iter.kind === "CallExpr" &&
            s.iter.callee.kind === "FieldExpr" &&
            s.iter.args.length === 0 &&
            (s.iter.callee.name === "iterate" || s.iter.callee.name === "enumerate") &&
            !isNamedPlaceIdent(s.iter.callee.target)
          ) {
            ensureTempRoot(s.iter.callee.target, "temp_host", resolveExprGcTyInCtx(ctx, s.iter.callee.target));
          }
          const forGcPlan = (input.guardSites.forGcIterByStmt?.get(s) ?? []).find((p) =>
            ownerImpl === null ? p.ownerImpl === undefined : p.ownerImpl === ownerImpl,
          );
          if (forGcPlan !== undefined && !isNamedPlaceIdent(forGcPlan.prefix.root)) {
            ensureTempRoot(forGcPlan.prefix.root, "temp_host", resolveExprGcTyInCtx(ctx, forGcPlan.prefix.root));
          }
          walkExpr(s.iter, null, true);
          safepoints.push({ reason: "for_iter", astNode: s, span: s.span, detail: "for_iter" });
          const itemTy = s.itemType ?? s.itemTy ?? inferIterElemType(ctx, s.iter);
          const secondTy = s.secondType ?? s.secondTy ?? null;
          if (isForOwn && s.itemPattern !== null && itemTy !== null) {
            allocForType(itemTy, `<for_own_elem#${tempSeq++}>`, "temp_host", "stack_temp", s.itemPattern, s.span);
          }
          const fTypes: TypeScope = new Map();
          const fSlots: SlotScope = new Map();
          const fDrops: DropScope = [];
          if (s.item !== null) {
            fTypes.set(s.item, itemTy);
            const ref = allocForType(itemTy, s.item, "direct_local", "stack_local", s, s.span);
            if (ref !== null) fSlots.set(s.item, ref);
          }
          if (s.second !== null) {
            fTypes.set(s.second, secondTy);
            const ref = allocForType(secondTy, s.second, "direct_local", "stack_local", s, s.span);
            if (ref !== null) fSlots.set(s.second, ref);
          }
          if (s.itemPattern !== null) {
            for (const b of extractPatternBindings(ctx, s.itemPattern, itemTy)) {
              fTypes.set(b.name, b.ty);
              const ref = allocForType(b.ty, b.name, "direct_local", "stack_local", b.node, b.node.span);
              if (ref !== null) fSlots.set(b.name, ref);
            }
          }
          typeScopes.push(fTypes);
          slotScopes.push(fSlots);
          dropScopes.push(fDrops);
          walkBlock(s.body);
          emitScopeDropSafepoints(fDrops, s.body.span);
          dropScopes.pop();
          slotScopes.pop();
          typeScopes.pop();
          break;
        }
        case "ReturnStmt": {
          const hasExitUserDrop = dropScopes.some((sc) => sc.length > 0);
          if (s.value !== null) walkExpr(s.value, null, hasExitUserDrop);
          break;
        }
        case "RaiseStmt":
        case "YieldStmt":
          walkExpr(s.value);
          break;
        case "ExprStmt":
          walkExpr(s.expr);
          break;
        case "MaskStmt":
        case "UncheckStmt":
          typeScopes.push(new Map());
          slotScopes.push(new Map());
          dropScopes.push([]);
          walkBlock(s.body);
          emitScopeDropSafepoints(dropScopes[dropScopes.length - 1]!, s.body.span);
          dropScopes.pop();
          slotScopes.pop();
          typeScopes.pop();
          break;
        case "RcheckStmt":
          typeScopes.push(new Map());
          slotScopes.push(new Map());
          dropScopes.push([]);
          walkBlock(s.body);
          emitScopeDropSafepoints(dropScopes[dropScopes.length - 1]!, s.body.span);
          dropScopes.pop();
          slotScopes.pop();
          typeScopes.pop();
          break;
        case "BreakStmt":
        case "ContinueStmt":
          break;
      }
    };

    const walkBlock = (b: Block): void => {
      for (const st of b.stmts) walkStmt(st);
      if (b.tail !== null) walkExpr(b.tail);
    };

    if (body.kind === "Block") walkBlock(body);
    else walkExpr(body);
    if (extraExpr !== null) walkExpr(extraExpr);

    emitScopeDropSafepoints(dropScopes[dropScopes.length - 1]!, (planKey as { span: SourceSpan }).span);

    const hasPolymorphicGcParam = compositeRoots.some(
      (r) => input.typeInfo.typeTable[r.typeIdx]?.desc.kind === "type_param",
    );
    const needsShadowFrame = directSlots.length > 0 || compositeRoots.length > 0 || hasPolymorphicGcParam;

    return {
      fnName,
      needsShadowFrame,
      directSlots,
      compositeRoots,
      returnTransitRoot,
      tempRootByExpr,
      ownConsumedArgExprs,
      safepoints,
      nullifyPoints,
    };
  };

  for (const f of input.files) {
    for (const it of f.items) {
      if (it.kind === "FnDecl" && it.body !== null) {
        const plan = lowerUnit(it, it.name, it.params, it.ret?.type ?? null, it.body, null, it, [], null, [], false);
        fnPlans.set(it, plan);
      } else if (it.kind === "ImplDecl") {
        const selfTy: TypeExpr = resolveImplTargetType(it, input.rawTypeAliases);
        const ownerName = selfTy.kind === "TypeName"
          ? nomName(selfTy)
          : selfTy.kind === "TypeSlice"
            ? "[]"
            : nomName(it.target);
        const host = hostOfImpl(it);
        const overridden = new Set<string>();
        for (const m of it.members) {
          if (m.kind !== "FnDecl") continue;
          overridden.add(m.name);
          if (m.body === null) continue;
          const hook = isDropHook(m, host);
          const plan = lowerUnit(
            m,
            `${ownerName}.${m.name}`,
            m.params,
            m.ret?.type ?? null,
            m.body,
            null,
            m,
            it.typeParams,
            selfTy,
            [],
            hook,
          );
          fnPlans.set(m, plan);
        }
        // 按每个 impl 展开未覆写的 trait 默认方法体（对齐 gen.ts:1523-1565 emitImplBody）
        const trait = it.forType !== null ? input.traits.get(nomName(it.target)) : undefined;
        if (trait !== undefined) {
          const traitTps = trait.typeParams;
          const traitArgs = it.target.segArgs[it.target.segArgs.length - 1] ?? [];
          for (const m of trait.members) {
            if (m.kind !== "FnDecl" || m.body === null || overridden.has(m.name)) continue;
            const hook = isDropHook(m, host);
            const plan = lowerUnit(
              m,
              `${ownerName}.${m.name}`,
              m.params,
              m.ret?.type ?? null,
              m.body,
              null,
              m,
              it.typeParams,
              selfTy,
              [],
              hook,
              it,
              traitTps,
              traitArgs,
            );
            let implMap = defaultMethodPlans.get(it);
            if (implMap === undefined) {
              implMap = new Map();
              defaultMethodPlans.set(it, implMap);
            }
            implMap.set(m, plan);
          }
        }
      } else if (it.kind === "BlueprintTestBlock") {
        const plan = lowerUnit(it, `test:${it.desc}`, [], null, it.body, null, null, [], null, [], false);
        fnPlans.set(it, plan);
      } else if (it.kind === "BlueprintAssert") {
        const plan = lowerUnit(
          it,
          `assert@${it.span.startLine}:${it.span.startCol}`,
          [],
          null,
          it.expr,
          it.expected,
          null,
          [],
          null,
          [],
          false,
        );
        fnPlans.set(it, plan);
      }
    }
  }

  return {
    fnPlans,
    defaultMethodPlans,
    defaultMethodClosurePlans,
  };
}
