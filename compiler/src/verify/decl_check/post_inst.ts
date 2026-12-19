// decl_check/post_inst.ts —— 泛型实例化后复查唯一入口（台账 D127 + D232；next/00 §1.7.1、next/01 §3.1 第 4 条、§4.1 第 4 条）
//
// 结构约定：
//   1. 全仓所有泛型实例化后复查（类型实参位、泛型别名、构造/变体、自由函数、模块限定函数、impl 方法、关联函数、
//      泛型函数作值、泛型算符，以及函数体/闭包体/嵌套泛型传递实例化）统一汇入本文件唯一入口 `checkPostInstantiation`。
//   2. 谓词按三张只读规则表登记（`POST_INST_TYPE_RULES` / `POST_INST_EXPR_RULES` / `POST_INST_DECL_RULES`），
//      S2.4 落地 `gc` 规则（`MayContainStrongGc` 的 `E0213` 与 `gc` `E0335`）时只需往规则表追加行，不再改入口与遍历逻辑。
//   3. 零模块级可变状态（通过 E37 `state_guard`）；类型形参约束展开统一走 `expandTypeParamConstraints`（通过 E40 `bound_entry_guard`）。

import {
  type EnumDecl,
  type Expr,
  type FieldDecl,
  type FnDecl,
  type StructDecl,
  type TypeAliasDecl,
  type TypeExpr,
  type TypeName,
  type TypeParam,
  NON_CHILD_KEYS,
  lastTypeArgs,
  typeChildren,
} from "../../core/ast.ts";
import { type SourceSpan } from "../../frontend/span.ts";
import { identName, nomName } from "../../sema/type_names.ts";
import { domainBoundType, isViewType, mayContainStrongGcType, treeOnlyType } from "../../sema/predicates.ts";
import { expandTypeParamConstraints } from "../../sema/bound_alias.ts";
import { ALLOWED_OPERATORS, OPAQUE_SPAN, TYPE_KINDS, isRefCtor, keyOf, nullableInner, scalarOf, substSelf, substTypeParams } from "./type_utils.ts";
import { matchPat } from "../../sema/impl_pat.ts";
import { assocTraitLookup, dropProviderFor, findImplEntityForMethod, pickProvider } from "./decl_index.ts";
import { diag, expandTypeAlias, hostNameOf, modFnOf, resolveNominalHost, type DeclCheckCtx } from "./context.ts";
import { showType } from "./ctfe.ts";
import { E0213, E0305, E0335, E0340, E0713, type FixCode } from "./codes.ts";

/** 多态递归深度上限（设计卡 FC-5；触顶时记录于 state.depthLimitHits 而不无限递归，亦不自造新诊断码） */
export const POST_INST_MAX_DEPTH = 16;

export interface PostInstState {
  readonly visited: Set<string>;
  readonly reportedKeys: Set<string>;
  readonly rootSpan: SourceSpan;
  readonly isBoxable: ((ty: TypeExpr) => boolean) | null;
  readonly depth: number;
  readonly depthLimitHits: { readonly label: string; readonly span: SourceSpan }[];
  e0305Reported: boolean;
}

export type PostInstTarget =
  | {
      readonly kind: "type";
      readonly type: TypeName;
      readonly failedBoxableParams?: ReadonlySet<string>;
    }
  | {
      readonly kind: "fn";
      readonly fn: FnDecl;
      readonly label: string;
      readonly typeParams: readonly TypeParam[];
      readonly args: readonly TypeExpr[];
      readonly selfTy?: TypeExpr | null;
      readonly selfTraitKey?: string | null;
    };

export interface PostInstTypeCtx {
  readonly dc: DeclCheckCtx;
  readonly orig: TypeExpr;
  readonly subst: TypeExpr;
  readonly substMap: ReadonlyMap<string, TypeExpr>;
  readonly e0305SubstMap: ReadonlyMap<string, TypeExpr>;
  readonly isGenericValueAlias: boolean;
  readonly label: string;
}

export interface PostInstTypeRule {
  readonly id: string;
  readonly code: FixCode;
  readonly check: (ctx: PostInstTypeCtx) => string | null;
}

export interface PostInstExprCtx {
  readonly dc: DeclCheckCtx;
  readonly expr: Expr;
  readonly substType: (t: TypeExpr) => TypeExpr;
  readonly e0305SubstType: (t: TypeExpr) => TypeExpr;
  readonly envTypes: ReadonlyMap<string, TypeExpr>;
  readonly label: string;
}

export interface PostInstExprRule {
  readonly id: string;
  readonly code: FixCode;
  readonly check: (ctx: PostInstExprCtx) => string | null;
}

export interface PostInstDeclCtx {
  readonly dc: DeclCheckCtx;
  readonly decl: StructDecl | EnumDecl;
  readonly instType: TypeName;
  readonly substMap: ReadonlyMap<string, TypeExpr>;
  readonly label: string;
}

export interface PostInstDeclRule {
  readonly id: string;
  readonly code: FixCode;
  readonly check: (ctx: PostInstDeclCtx) => string | null;
}

// ---------------------------------------------------------------------------
// 辅助判定
// ---------------------------------------------------------------------------

/** 禁止外层 `?` 的类型（next/00 §1.7、§1.7.1；P-33 Q4-A1 / §9.5 / Wave 2 Q5；台账 D232） */
export function isForbiddenOuterNullable(t: TypeExpr): boolean {
  if (t.kind === "TypeDyn") return true;
  if (t.kind === "TypeRef") {
    if (t.ctor === "borrow") return true;
    if (t.ctor === "handle" && !t.params.includes("own")) return true;
    if (t.ctor === "arena") return true;
    if (t.ctor === "gc" && t.params.includes("weak")) return true;
  }
  return false;
}

function isBareParamInMap(t: TypeExpr, m: ReadonlyMap<string, TypeExpr>): boolean {
  return t.kind === "TypeName" && t.path.length === 1 && (t.segArgs[0]?.length ?? 0) === 0 && m.has(t.path[0]!);
}

function applySubstMap(
  dc: DeclCheckCtx,
  t: TypeExpr,
  m: ReadonlyMap<string, TypeExpr>,
  selfTy?: TypeExpr | null,
  selfTraitKey?: string | null,
): TypeExpr {
  let out = t;
  if (m.size > 0) {
    const tps: TypeParam[] = [];
    const args: TypeExpr[] = [];
    for (const [name, arg] of m) {
      tps.push({ kind: "TypeParam", name, bounds: null, span: OPAQUE_SPAN });
      args.push(arg);
    }
    out = substTypeParams(out, tps, args, assocTraitLookup(dc.in.idx));
  }
  if (selfTy !== undefined && selfTy !== null) {
    out = substSelf(out, selfTy, selfTraitKey ?? undefined) ?? out;
  }
  return out;
}

function resolveTypeResolved(dc: DeclCheckCtx, t: TypeExpr): TypeExpr {
  return expandTypeAlias(dc, t) ?? t;
}

/** 是否为内建延迟属主 `ThreadLocal`：优先凭 resolver 写入的 `TypeName.declKey` 区分内建与用户同名声明（设计卡 FC-6） */
function isBuiltinThreadLocalTypeName(t: TypeExpr): t is TypeName {
  return t.kind === "TypeName" && t.declKey === undefined && t.path.length === 1 && t.path[0] === "ThreadLocal";
}

/**
 * D301 单源判定入口（设计卡 FC-5）：检查 `handle` / `handle(own)` / `gc` / `gc(weak)` 载荷是否满足 `TreeOnly`（`E0335`）。
 * 具体类型位置（`bounds.ts:walkTypes`）与泛型实例化后（`POST_INST_TYPE_RULES`）共用本函数。
 */
export function checkRefCtorTreeOnlyHost(
  dc: DeclCheckCtx,
  t: TypeExpr,
  instLabel?: string,
): string | null {
  if (!isRefCtor(t)) return null;
  if (t.ctor !== "handle" && t.ctor !== "gc") return null;
  const inner = resolveTypeResolved(dc, t.inner);
  // 强 gc dyn / gc fn 是合法擦除载体；gc(weak) dyn/fn、handle dyn/fn、嵌套引用构造器及直接内层 T?（含 (dyn P)?）均已由 E0304/E0305/E0302/E0203 拦下，不叠报 E0335
  if (inner.kind === "TypeDyn" || inner.kind === "TypeFn") return null;
  if (isRefCtor(inner) || inner.kind === "TypeNullable") return null;
  if (treeOnlyType(dc.in.predIx, inner) !== "yes") return null;
  const hostDesc = t.ctor === "handle" ? "非树形句柄表" : "托管堆";
  const prefix = instLabel !== undefined ? `\`${instLabel}\` 实例化后 ` : "";
  return `${prefix}\`${t.ctor}\` 载荷 \`${showType(dc, inner)}\` 含 \`TreeOnly\` 值（guard 等），不能存入${hostDesc}（next/05 §5.3）`;
}

/**
 * D301 单源判定入口（设计卡 FC-5）：检查内建 `ThreadLocal<T>` 载荷是否满足 `DomainBound`（`E0713`）。
 * 具体类型位置（`bounds.ts:walkTypes`，含 `static` 与全部声明/表达式位）与泛型实例化后（`POST_INST_TYPE_RULES`）共用本函数。
 */
export function checkThreadLocalDomainBound(
  dc: DeclCheckCtx,
  t: TypeExpr,
  instLabel?: string,
): string | null {
  if (!isBuiltinThreadLocalTypeName(t)) return null;
  const arg = lastTypeArgs(t)[0];
  if (arg === undefined) return null;
  const argRes = resolveTypeResolved(dc, arg);
  if (domainBoundType(dc.in.predIx, argRes) !== "yes") return null;
  const prefix = instLabel !== undefined ? `\`${instLabel}\` 实例化后 ` : "";
  return `${prefix}\`ThreadLocal\` 载荷 \`${showType(dc, argRes)}\` 含 \`DomainBound\` 域绑定类型，禁止存入线程局部存储（next/02 §7.2）`;
}

/** 同位 / 同行诊断去重辅助（设计卡 FC-7） */
export function hasDiagAt(
  dc: DeclCheckCtx,
  code: FixCode,
  span: SourceSpan,
  sameLineOnly = false,
): boolean {
  return dc.ledger.out.some(
    (d) =>
      d.code === code &&
      d.span.file === span.file &&
      d.span.startLine === span.startLine &&
      (sameLineOnly || d.span.startCol === span.startCol),
  );
}

/** 递归检查跨模块展开后的类型树是否命中 D301 宿主禁令（设计卡 FC-4；独立函数防 E40 误判 walkTypes 嵌套边界） */
export function checkExpandedHostTree(dc: DeclCheckCtx, node: TypeExpr, span: SourceSpan): void {
  const m1 = checkRefCtorTreeOnlyHost(dc, node);
  if (m1 !== null && !hasDiagAt(dc, E0335, span)) diag(dc, E0335, m1, span);
  const m2 = checkThreadLocalDomainBound(dc, node);
  if (m2 !== null && !hasDiagAt(dc, E0713, span)) diag(dc, E0713, m2, span);
  for (const ch of typeChildren(node)) checkExpandedHostTree(dc, ch, span);
}

// ---------------------------------------------------------------------------
// 三张只读谓词登记表（S2.4 只需往表里加行，不改入口）
// ---------------------------------------------------------------------------

export const POST_INST_TYPE_RULES: readonly PostInstTypeRule[] = [
  {
    id: "ref_ctor_matrix",
    code: E0305,
    check: ({ dc, orig, e0305SubstMap, isGenericValueAlias, label }) => {
      if (!isRefCtor(orig)) return null;
      if (e0305SubstMap.size === 0) return null;
      const origInnerRes = resolveTypeResolved(dc, orig.inner);
      const subInnerRaw = applySubstMap(dc, orig.inner, e0305SubstMap);
      const inner = resolveTypeResolved(dc, subInnerRaw);
      const paramSubst = isBareParamInMap(orig.inner, e0305SubstMap);
      // 1) 非 raw 引用构造器直接嵌套（由实例化产生：定义处直接写出的由 E0304 报；raw 允许嵌套另一引用构造器）
      if (orig.ctor !== "raw" && isRefCtor(inner) && !isRefCtor(origInnerRes)) {
        return `\`${label}\` 实例化后出现引用构造器 \`${orig.ctor}\` 直接嵌套 \`${inner.ctor}\`（next/00 §1.7.1）`;
      }
      // 2) 引用构造器直接内层为 T?（由实例化产生）
      if (nullableInner(orig.ctor, inner) && !nullableInner(orig.ctor, origInnerRes)) {
        return `\`${label}\` 实例化后引用构造器 \`${orig.ctor}\` 的直接内层成为可空类型 \`${showType(dc, inner)}\`（next/00 §1.7.1）`;
      }
      // 3) 非 heap / 强 gc 引用构造器直接内层为 dyn / fn（由实例化产生）
      const allowsErasedInner = (orig.ctor === "heap" || orig.ctor === "gc") && !orig.params.includes("weak");
      if (
        !allowsErasedInner &&
        (inner.kind === "TypeDyn" || inner.kind === "TypeFn") &&
        origInnerRes.kind !== "TypeDyn" &&
        origInnerRes.kind !== "TypeFn"
      ) {
        return `\`${label}\` 实例化后引用构造器 \`${orig.ctor}\` 的直接内层成为 \`${inner.kind === "TypeDyn" ? "dyn" : "fn"}\`（next/00 §1.7.1）`;
      }
      // 4) 无约束泛型类型别名代入视图进非 shared 引用构造器（P-33 Q4-A1 / §9.3）
      if (
        isGenericValueAlias &&
        paramSubst &&
        orig.ctor !== "shared" &&
        !(allowsErasedInner && (inner.kind === "TypeDyn" || inner.kind === "TypeFn")) &&
        !(orig.ctor === "arena" && inner.kind === "TypeSlice" && !inner.mutable) &&
        isViewType(dc.in.predIx, inner) === "yes"
      ) {
        return `\`${label}\` 实例化后引用构造器 \`${orig.ctor}\` 的直接内层成为视图类型 \`${showType(dc, inner)}\`（next/00 §1.7.1）`;
      }
      return null;
    },
  },
  {
    id: "outer_nullable",
    code: E0305,
    check: ({ dc, orig, e0305SubstMap, label }) => {
      if (orig.kind !== "TypeNullable") return null;
      if (e0305SubstMap.size === 0) return null;
      const origInnerRes = resolveTypeResolved(dc, orig.inner);
      if (isForbiddenOuterNullable(origInnerRes)) return null; // 源码直接写出或非泛型别名已由 E0301/E0302/E0304/E0331/E0353 报
      const subInnerRaw = applySubstMap(dc, orig.inner, e0305SubstMap);
      const inner = resolveTypeResolved(dc, subInnerRaw);
      if (isForbiddenOuterNullable(inner)) {
        return `\`${label}\` 实例化后外层可空 \`?\` 撞上禁止外层可空的类型 \`${showType(dc, inner)}\`（next/00 §1.7.1，P-33 Q4-A1）`;
      }
      return null;
    },
  },
  {
    id: "handle_tree_only",
    code: E0335,
    check: ({ dc, orig, subst, label }) => {
      if (!isRefCtor(orig) || orig.ctor !== "handle") return null;
      if (!isRefCtor(subst) || subst.inner === orig.inner) return null;
      if (checkRefCtorTreeOnlyHost(dc, orig) !== null) return null;
      return checkRefCtorTreeOnlyHost(dc, subst, label);
    },
  },
  {
    id: "gc_tree_only",
    code: E0335,
    check: ({ dc, orig, subst, label }) => {
      if (!isRefCtor(orig) || orig.ctor !== "gc") return null;
      if (!isRefCtor(subst) || subst.inner === orig.inner) return null;
      if (checkRefCtorTreeOnlyHost(dc, orig) !== null) return null;
      return checkRefCtorTreeOnlyHost(dc, subst, label);
    },
  },
  {
    id: "thread_local_domain_bound",
    code: E0713,
    check: ({ dc, orig, subst, label }) => {
      if (!isBuiltinThreadLocalTypeName(orig) || subst.kind !== "TypeName") return null;
      const origArg = lastTypeArgs(orig)[0];
      const substArg = lastTypeArgs(subst)[0];
      if (origArg === undefined || substArg === undefined || substArg === origArg) return null;
      if (checkThreadLocalDomainBound(dc, orig) !== null) return null;
      return checkThreadLocalDomainBound(dc, subst, label);
    },
  },
];

export const POST_INST_EXPR_RULES: readonly PostInstExprRule[] = [
  {
    id: "type_query",
    code: E0340,
    check: ({ dc, expr, substType, label }) => {
      if (expr.kind !== "TypeQueryExpr") return null;
      const sub = substType(expr.targetType);
      if (sub === expr.targetType) return null;
      const st = resolveTypeResolved(dc, sub);
      const sc = scalarOf(st);
      if (expr.op === "typeid") {
        if (sc === "void" || sc === "never" || isViewType(dc.in.predIx, st) === "yes") {
          return `泛型 \`${label}\` 实例化后体内 \`typeid<${showType(dc, st)}>()\` 禁止作用于视图类型或 \`void\`/\`never\`（next/01 §2.2、§4.1）`;
        }
        return null;
      }
      // sizeof / alignof 判据严格对齐 next/01 §2.2 第 1 条与 next/08 E0340 封闭列表（void / never / 裸 dyn Trait）
      if (sc === "void" || sc === "never" || st.kind === "TypeDyn") {
        return `泛型 \`${label}\` 实例化后体内 \`${expr.op}<${showType(dc, st)}>()\` 的目标类型无编译期静态定长布局（禁止 \`void\`/\`never\`/裸 \`dyn\`，next/01 §2.2）`;
      }
      return null;
    },
  },
  {
    id: "new_expr_handle_tree_only",
    code: E0335,
    check: ({ dc, expr, substType, label }) => {
      if (expr.kind !== "NewExpr" || expr.head.ctor !== "handle" || expr.operand.kind === "ClosureExpr") return null;
      const opnd = expr.operand.kind === "OwnExpr" ? expr.operand.inner : expr.operand;
      const rawTy = opnd.ty ?? (expr.ty?.kind === "TypeRef" ? expr.ty.inner : undefined);
      if (rawTy === undefined) return null;
      const sub = substType(rawTy);
      if (sub === rawTy) return null;
      const st = resolveTypeResolved(dc, sub);
      if (treeOnlyType(dc.in.predIx, st) === "yes") {
        return `泛型 \`${label}\` 实例化后体内 \`new handle\` 载荷 \`${showType(dc, st)}\` 含 \`TreeOnly\` 值（guard 等），不能存入句柄表（next/05 §5.3）`;
      }
      return null;
    },
  },
  {
    id: "new_expr_heap_nested",
    code: E0305,
    check: ({ dc, expr, e0305SubstType, label }) => {
      if (expr.kind !== "NewExpr" || expr.head.ctor !== "heap" || expr.operand.kind === "ClosureExpr") return null;
      const opnd = expr.operand.kind === "OwnExpr" ? expr.operand.inner : expr.operand;
      const rawTy = opnd.ty;
      if (rawTy === undefined) return null;
      const origRes = resolveTypeResolved(dc, rawTy);
      const sub = e0305SubstType(rawTy);
      if (sub === rawTy) return null;
      const st = resolveTypeResolved(dc, sub);
      if ((isRefCtor(st) && !isRefCtor(origRes)) || (nullableInner("heap", st) && !nullableInner("heap", origRes))) {
        return `泛型 \`${label}\` 实例化后体内 \`new heap\` 出现引用构造器直接嵌套或直接内层为 \`T?\`（\`${showType(dc, st)}\`，next/00 §1.7.1）`;
      }
      return null;
    },
  },
  {
    id: "new_heap_fn_capture_tree_only",
    code: E0335,
    check: ({ dc, expr, substType, envTypes, label }) => {
      if (expr.kind !== "NewExpr" || expr.head.ctor !== "heap" || expr.operand.kind !== "ClosureExpr") return null;
      for (const cap of expr.operand.captures) {
        const capTy = cap.init?.ty ?? envTypes.get(cap.name);
        if (capTy === undefined) continue;
        const sub = substType(capTy);
        if (sub === capTy) continue;
        const st = resolveTypeResolved(dc, sub);
        if (treeOnlyType(dc.in.predIx, st) === "yes") {
          return `泛型 \`${label}\` 实例化后体内 \`new heap fn\` 捕获 \`${cap.name}: ${showType(dc, st)}\` 含 \`TreeOnly\` 值，禁止擦除进堆闭包（next/01 §4.3、next/05 §5.3）`;
        }
      }
      return null;
    },
  },
  {
    id: "new_expr_gc_tree_only",
    code: E0335,
    check: ({ dc, expr, substType, label }) => {
      if (expr.kind !== "NewExpr" || expr.head.ctor !== "gc" || expr.operand.kind === "ClosureExpr") return null;
      const opnd = expr.operand.kind === "OwnExpr" ? expr.operand.inner : expr.operand;
      const rawTy = opnd.ty ?? (expr.ty?.kind === "TypeRef" ? expr.ty.inner : undefined);
      if (rawTy === undefined) return null;
      const sub = substType(rawTy);
      if (sub === rawTy) return null;
      const st = resolveTypeResolved(dc, sub);
      if (treeOnlyType(dc.in.predIx, st) === "yes") {
        return `泛型 \`${label}\` 实例化后体内 \`new gc\` 载荷 \`${showType(dc, st)}\` 含 \`TreeOnly\` 值（guard 等），不能存入托管堆（next/05 §5.3）`;
      }
      return null;
    },
  },
  {
    id: "new_gc_fn_capture_tree_only",
    code: E0335,
    check: ({ dc, expr, substType, envTypes, label }) => {
      if (expr.kind !== "NewExpr" || expr.head.ctor !== "gc" || expr.operand.kind !== "ClosureExpr") return null;
      for (const cap of expr.operand.captures) {
        const capTy = cap.init?.ty ?? envTypes.get(cap.name);
        if (capTy === undefined) continue;
        const sub = substType(capTy);
        if (sub === capTy) continue;
        const st = resolveTypeResolved(dc, sub);
        if (treeOnlyType(dc.in.predIx, st) === "yes") {
          return `泛型 \`${label}\` 实例化后体内 \`new gc fn\` 捕获 \`${cap.name}: ${showType(dc, st)}\` 含 \`TreeOnly\` 值，禁止擦除进托管闭包（next/01 §4.3、next/05 §5.3）`;
        }
      }
      return null;
    },
  },
];

/** 声明级实例化后规则表（S2.4-1 接入 E0213：带 drop 钩子的泛型类型实例化后满足 MayContainStrongGc ∨ TreeOnly） */
export const POST_INST_DECL_RULES: readonly PostInstDeclRule[] = [
  {
    id: "drop_hook_gc_or_tree_only",
    code: E0213,
    check: ({ dc, decl, instType, label }) => {
      if (dropProviderFor(dc.in.idx, instType) === null) return null;
      // 若原泛型声明本身已因具体字段满足谓词，定义处 decl_rules 已报 E0213，不重复报
      const uninst: TypeName = {
        kind: "TypeName",
        path: [decl.name],
        segArgs: [decl.typeParams.map((tp) => ({ kind: "TypeName", path: [tp.name], segArgs: [[]], span: OPAQUE_SPAN } as TypeExpr))],
        span: OPAQUE_SPAN,
      };
      if (mayContainStrongGcType(dc.in.predIx, uninst) === "yes" || treeOnlyType(dc.in.predIx, uninst) === "yes") {
        return null;
      }
      if (mayContainStrongGcType(dc.in.predIx, instType) === "yes") {
        return `泛型 \`${label}\` 实例化为 \`${showType(dc, instType)}\` 后满足 \`MayContainStrongGc\`，不能持有用户 \`drop\` 钩子（next/03 §11 第 2、3 条）`;
      }
      if (treeOnlyType(dc.in.predIx, instType) === "yes") {
        return `泛型 \`${label}\` 实例化为 \`${showType(dc, instType)}\` 后满足 \`TreeOnly\`，不能持有用户 \`drop\` 钩子（next/03 §11 第 2、3 条）`;
      }
      return null;
    },
  },
];

// ---------------------------------------------------------------------------
// 核心入口与递归复查
// ---------------------------------------------------------------------------

function emitPostDiag(dc: DeclCheckCtx, state: PostInstState, code: FixCode, msg: string): void {
  const sp = state.rootSpan;
  const k = `${sp.file}:${sp.startLine}:${sp.startCol}:${code}`;
  if (state.reportedKeys.has(k)) return;
  state.reportedKeys.add(k);
  if (code === E0305) state.e0305Reported = true;
  diag(dc, code, msg, sp);
}

function buildSubstMaps(
  dc: DeclCheckCtx,
  typeParams: readonly TypeParam[],
  args: readonly TypeExpr[],
  explicitFailedBoxable: ReadonlySet<string> | undefined,
  isBoxable: ((ty: TypeExpr) => boolean) | null,
): { readonly substMap: Map<string, TypeExpr>; readonly e0305SubstMap: Map<string, TypeExpr> } | null {
  // P-29 参数包（如内建 `struct Tuple<...T>`）：跳过位置映射，不崩溃、不误报（设计卡 FC-7）
  if (typeParams.some((tp) => tp.isPack === true)) return null;
  if (typeParams.length === 0 || args.length !== typeParams.length) return null;
  const substMap = new Map<string, TypeExpr>();
  const e0305SubstMap = new Map<string, TypeExpr>();
  for (let i = 0; i < typeParams.length; i++) {
    const tp = typeParams[i]!;
    if (tp.isConst === true) continue;
    const rawArg = args[i];
    if (rawArg === undefined || rawArg.kind === "TypeConstArg") continue;
    const arg = resolveTypeResolved(dc, rawArg);
    substMap.set(tp.name, arg);
    let boxFailed = explicitFailedBoxable?.has(tp.name) ?? false;
    if (!boxFailed && isBoxable !== null) {
      const exp = expandTypeParamConstraints(tp, dc.in.idx.boundAliasCtx);
      if (exp.traits.some((tr) => tr.key === "Boxable") && !isBoxable(arg)) {
        boxFailed = true;
      }
    }
    if (!boxFailed) e0305SubstMap.set(tp.name, arg);
  }
  return { substMap, e0305SubstMap };
}

function checkSubstTypeTree(
  dc: DeclCheckCtx,
  orig: TypeExpr,
  substMap: ReadonlyMap<string, TypeExpr>,
  e0305SubstMap: ReadonlyMap<string, TypeExpr>,
  isGenericValueAlias: boolean,
  label: string,
  state: PostInstState,
  selfTy?: TypeExpr | null,
  selfTraitKey?: string | null,
): void {
  const subst = applySubstMap(dc, orig, substMap, selfTy, selfTraitKey);
  const ctx: PostInstTypeCtx = { dc, orig, subst, substMap, e0305SubstMap, isGenericValueAlias, label };
  for (const rule of POST_INST_TYPE_RULES) {
    const msg = rule.check(ctx);
    if (msg !== null) emitPostDiag(dc, state, rule.code, msg);
  }
  // 递归遍历 TypeExpr 子节点
  switch (orig.kind) {
    case "TypeRef":
      checkSubstTypeTree(dc, orig.inner, substMap, e0305SubstMap, isGenericValueAlias, label, state, selfTy, selfTraitKey);
      break;
    case "TypeNullable":
      checkSubstTypeTree(dc, orig.inner, substMap, e0305SubstMap, isGenericValueAlias, label, state, selfTy, selfTraitKey);
      break;
    case "TypeArray":
    case "TypeSlice":
      checkSubstTypeTree(dc, orig.elem, substMap, e0305SubstMap, isGenericValueAlias, label, state, selfTy, selfTraitKey);
      break;
    case "TypeResult":
      checkSubstTypeTree(dc, orig.ok, substMap, e0305SubstMap, isGenericValueAlias, label, state, selfTy, selfTraitKey);
      break;
    case "TypeTuple":
      for (const it of orig.items) {
        checkSubstTypeTree(dc, it, substMap, e0305SubstMap, isGenericValueAlias, label, state, selfTy, selfTraitKey);
      }
      break;
    case "TypeFn":
      for (const p of orig.params) {
        checkSubstTypeTree(dc, p, substMap, e0305SubstMap, isGenericValueAlias, label, state, selfTy, selfTraitKey);
      }
      checkSubstTypeTree(dc, orig.ret.type, substMap, e0305SubstMap, isGenericValueAlias, label, state, selfTy, selfTraitKey);
      break;
    case "TypeName": {
      for (const sa of orig.segArgs) {
        for (const a of sa) {
          checkSubstTypeTree(dc, a, substMap, e0305SubstMap, isGenericValueAlias, label, state, selfTy, selfTraitKey);
        }
      }
      // 代入后若是带类型实参的泛型具名类型（如 `N<T>` → `N<handle S>`、`Opt<T>` → `Opt<dyn Sh>`），递归重入唯一入口
      if (subst.kind === "TypeName" && lastTypeArgs(subst).length > 0 && subst !== orig) {
        checkPostInstantiation(dc, { kind: "type", type: subst }, state.rootSpan, { ...state, depth: state.depth + 1 });
      }
      break;
    }
    default:
      break;
  }
}

function resolveCallTargetForInst(
  dc: DeclCheckCtx,
  e: Expr,
  note: {
    readonly recvTy: TypeExpr | null;
    readonly implArgs: readonly TypeExpr[];
    readonly dictArgs: readonly TypeExpr[];
    readonly implId?: string;
  },
  substType: (t: TypeExpr) => TypeExpr,
): PostInstTarget | null {
  if (e.kind === "IdentExpr") {
    const fn = dc.in.idx.fns.get(identName(e));
    if (fn === undefined || fn.typeParams.length === 0 || note.dictArgs.length !== fn.typeParams.length) return null;
    return { kind: "fn", fn, label: e.name, typeParams: fn.typeParams, args: note.dictArgs.map(substType) };
  }
  if (e.kind === "FieldExpr") {
    const fn = modFnOf(dc, e);
    if (fn === null || fn.typeParams.length === 0 || note.dictArgs.length !== fn.typeParams.length) return null;
    return { kind: "fn", fn, label: e.name, typeParams: fn.typeParams, args: note.dictArgs.map(substType) };
  }
  if (e.kind !== "CallExpr") return null;
  const c = e.callee;
  if (c.kind === "IdentExpr") {
    const fn = dc.in.idx.fns.get(identName(c));
    if (fn === undefined || fn.typeParams.length === 0 || note.dictArgs.length !== fn.typeParams.length) return null;
    return { kind: "fn", fn, label: c.name, typeParams: fn.typeParams, args: note.dictArgs.map(substType) };
  }
  if (c.kind === "FieldExpr") {
    const mf = modFnOf(dc, c);
    if (mf !== null && mf.typeParams.length > 0 && note.dictArgs.length === mf.typeParams.length) {
      return { kind: "fn", fn: mf, label: c.name, typeParams: mf.typeParams, args: note.dictArgs.map(substType) };
    }
    if (note.implId !== undefined) {
      const hit = findImplEntityForMethod(dc.in.idx, note.implId, c.name);
      if (hit === null) return null;
      const { entity, fn } = hit;
      const implTps = entity.decl.typeParams;
      let implArgs: TypeExpr[] = [];
      const recvTySub = note.recvTy !== null ? substType(note.recvTy) : null;
      const recvCore = recvTySub !== null
        ? (() => {
            const r0 = resolveTypeResolved(dc, recvTySub);
            if (r0.kind === "TypeRef" && (r0.ctor === "heap" || r0.ctor === "borrow" || r0.ctor === "arena")) {
              return resolveTypeResolved(dc, r0.inner);
            }
            return r0;
          })()
        : null;
      if (implTps.length > 0) {
        if (note.implArgs.length === implTps.length) {
          implArgs = note.implArgs.map(substType);
        } else if (recvCore !== null) {
          const theta = new Map<string, TypeExpr>();
          const tpSet = new Set(entity.tps);
          if (matchPat(entity.target, recvCore, theta, tpSet, dc.in.idx.typeAliases, dc.in.idx.typeQueryContext.targetPtrBytes ?? 8, dc.in.idx.typeQueryContext.evalConstInt)) {
            implArgs = implTps.map(
              (tp) => theta.get(tp.name) ?? ({ kind: "TypeName", path: [tp.name], segArgs: [[]], span: e.span } as TypeExpr),
            );
          }
        }
      }
      const methodArgs = note.dictArgs.map(substType);
      const mergedTps: TypeParam[] = [];
      const mergedArgs: TypeExpr[] = [];
      const seenTp = new Set<string>();
      for (let i = 0; i < fn.typeParams.length && i < methodArgs.length; i++) {
        const tp = fn.typeParams[i]!;
        seenTp.add(tp.name);
        mergedTps.push(tp);
        mergedArgs.push(methodArgs[i]!);
      }
      for (let i = 0; i < implTps.length && i < implArgs.length; i++) {
        const tp = implTps[i]!;
        if (seenTp.has(tp.name)) continue;
        mergedTps.push(tp);
        mergedArgs.push(implArgs[i]!);
      }
      if (mergedTps.length === 0) return null;
      return {
        kind: "fn",
        fn,
        label: `${showType(dc, recvCore ?? entity.forType)}.${c.name}`,
        typeParams: mergedTps,
        args: mergedArgs,
        selfTy: recvCore ?? entity.forType,
        selfTraitKey: entity.trait,
      };
    }
    // 无 implId 的关联函数路径（call_sig soloProv）：按宿主唯一名查找方法与 impl
    const host0 = hostNameOf(dc, c.target);
    if (host0 !== null) {
      const host = resolveNominalHost(dc, host0);
      const am = dc.in.idx.methods.get(`${host}.${c.name}`);
      const impl = dc.in.idx.methodImpls.get(`${host}.${c.name}`);
      if (am !== undefined) {
        const implTps = impl !== undefined && impl.typeParams.length > 0 ? impl.typeParams : [];
        const implArgs = note.implArgs.map(substType);
        const dictArgs = note.dictArgs.map(substType);
        const mergedTps: TypeParam[] = [];
        const mergedArgs: TypeExpr[] = [];
        const seenTp = new Set<string>();
        for (let i = 0; i < am.typeParams.length && i < dictArgs.length; i++) {
          seenTp.add(am.typeParams[i]!.name);
          mergedTps.push(am.typeParams[i]!);
          mergedArgs.push(dictArgs[i]!);
        }
        for (let i = 0; i < implTps.length && i < implArgs.length; i++) {
          if (seenTp.has(implTps[i]!.name)) continue;
          mergedTps.push(implTps[i]!);
          mergedArgs.push(implArgs[i]!);
        }
        if (mergedTps.length > 0) {
          return {
            kind: "fn",
            fn: am,
            label: `${host}.${c.name}`,
            typeParams: mergedTps,
            args: mergedArgs,
            selfTy: impl?.forType ?? null,
            selfTraitKey: impl !== undefined && impl.forType !== null ? nomName(impl.target) : null,
          };
        }
      }
    }
  }
  return null;
}

function checkAstSubtree(
  dc: DeclCheckCtx,
  node: unknown,
  substMap: ReadonlyMap<string, TypeExpr>,
  e0305SubstMap: ReadonlyMap<string, TypeExpr>,
  label: string,
  state: PostInstState,
  envTypes: Map<string, TypeExpr>,
  selfTy?: TypeExpr | null,
  selfTraitKey?: string | null,
): void {
  const seen = new Set<object>();
  const substType = (t: TypeExpr): TypeExpr => applySubstMap(dc, t, substMap, selfTy, selfTraitKey);
  const e0305SubstType = (t: TypeExpr): TypeExpr => applySubstMap(dc, t, e0305SubstMap, selfTy, selfTraitKey);

  const walk = (v: unknown, curEnv: Map<string, TypeExpr>): void => {
    if (v === null || v === undefined || typeof v !== "object" || seen.has(v)) return;
    seen.add(v);
    if (Array.isArray(v)) {
      for (const item of v) walk(item, curEnv);
      return;
    }
    const rec = v as Record<string, unknown>;
    const kind = typeof rec.kind === "string" ? rec.kind : "";
    if (kind !== "" && TYPE_KINDS.has(kind)) {
      checkSubstTypeTree(dc, v as TypeExpr, substMap, e0305SubstMap, false, label, state, selfTy, selfTraitKey);
      return;
    }

    // 跟踪局部绑定类型（供 `new heap fn[own x]` 捕获项查 TreeOnly 使用）
    let nextEnv = curEnv;
    if (kind === "ValStmt") {
      const vs = v as Extract<import("../../core/ast.ts").Stmt, { kind: "ValStmt" }>;
      if (vs.pattern.kind === "PatternBinding") {
        const bt = vs.typeAnn ?? vs.value.ty;
        if (bt !== undefined) {
          nextEnv = new Map(curEnv);
          nextEnv.set(vs.pattern.name, bt);
        }
      }
    } else if (kind === "VarStmt") {
      const vs = v as Extract<import("../../core/ast.ts").Stmt, { kind: "VarStmt" }>;
      const bt = vs.typeAnn ?? vs.value.ty;
      if (bt !== undefined) {
        nextEnv = new Map(curEnv);
        nextEnv.set(vs.name, bt);
      }
    } else if (kind === "ClosureExpr") {
      const cl = v as Extract<Expr, { kind: "ClosureExpr" }>;
      nextEnv = new Map(curEnv);
      for (const p of cl.params) {
        if (p.type !== null) nextEnv.set(p.name, p.type);
      }
    }

    // 表达式级规则表（TypeQueryExpr / NewExpr 等）
    if (kind.endsWith("Expr")) {
      const expr = v as Expr;
      const ectx: PostInstExprCtx = { dc, expr, substType, e0305SubstType, envTypes: curEnv, label };
      for (const rule of POST_INST_EXPR_RULES) {
        const msg = rule.check(ectx);
        if (msg !== null) emitPostDiag(dc, state, rule.code, msg);
      }
      // 传递泛型调用重入（例如 `outer<T>` 体内调 `inner<T>()`）
      if (expr.inst?.call !== undefined) {
        const subTarget = resolveCallTargetForInst(dc, expr, expr.inst.call, substType);
        if (subTarget !== null) {
          checkPostInstantiation(dc, subTarget, state.rootSpan, { ...state, depth: state.depth + 1 });
        }
      }
      // 传递泛型构造重入（例如 `Box { v: own x }`）
      if (expr.inst?.ctor !== undefined && expr.inst.ctor.length > 0) {
        const ctorTy = resolveCtorInstType(dc, expr, expr.inst.ctor.map(substType));
        if (ctorTy !== null) {
          checkPostInstantiation(dc, { kind: "type", type: ctorTy }, state.rootSpan, { ...state, depth: state.depth + 1 });
        }
      }
    }

    // 遍历全部 AST 子节点（严格跳过 NON_CHILD_KEYS，防踩坑 1）
    for (const [k, val] of Object.entries(rec)) {
      if (NON_CHILD_KEYS.has(k)) continue;
      walk(val, nextEnv);
    }
  };

  walk(node, envTypes);
}

function resolveCtorInstType(dc: DeclCheckCtx, e: Expr, args: readonly TypeExpr[]): TypeName | null {
  if (e.kind === "ConstructExpr" && e.head.kind === "RecordHead") {
    const t = e.head.type;
    const segArgs = t.segArgs.map((sa, idx) => (idx === t.segArgs.length - 1 ? [...args] : sa));
    return { ...t, segArgs };
  }
  const ety = e.ty;
  if (ety?.kind === "TypeName" && lastTypeArgs(ety).length === args.length) {
    const segArgs = ety.segArgs.map((sa, idx) => (idx === ety.segArgs.length - 1 ? [...args] : sa));
    return { ...ety, segArgs };
  }
  void dc;
  return null;
}

/**
 * 泛型实例化后复查唯一入口（设计卡 FC-1）。
 * 返回本次调用是否触发了 `E0305`（供 `bounds.ts` 泛型类型别名展开去重）。
 */
export function checkPostInstantiation(
  dc: DeclCheckCtx,
  target: PostInstTarget,
  span: SourceSpan,
  parentState?: PostInstState,
  isBoxable?: (ty: TypeExpr) => boolean,
): boolean {
  const state: PostInstState = parentState ?? {
    visited: new Set(),
    reportedKeys: new Set(),
    rootSpan: span,
    isBoxable: isBoxable ?? null,
    depth: 0,
    depthLimitHits: [],
    e0305Reported: false,
  };
  const beforeE0305 = state.e0305Reported;

  if (state.depth > POST_INST_MAX_DEPTH) {
    // 设计卡 FC-5：多态递归触顶时记账并终止递归（不死循环、不崩溃、不自造新码）
    const lbl = target.kind === "type" ? showType(dc, target.type) : target.label;
    state.depthLimitHits.push({ label: lbl, span: state.rootSpan });
    return false;
  }

  if (target.kind === "type") {
    const t = target.type;
    const args = lastTypeArgs(t);
    if (args.length === 0) return false;
    // 设计卡 FC-2：统一按 DeclKey 唯一名从 dc.in.idx 查声明（覆盖本地、配对 .jni 与跨模块导入）
    const declKey = nomName(t);
    const decl: StructDecl | EnumDecl | TypeAliasDecl | undefined =
      dc.in.idx.structs.get(declKey) ??
      dc.in.idx.onlyEnums.get(declKey) ??
      dc.in.idx.typeAliases.get(declKey);
    if (decl === undefined || decl.typeParams.length === 0) return false;
    if (decl.kind === "TypeAliasDecl" && decl.targets.length !== 1) return false;

    const maps = buildSubstMaps(dc, decl.typeParams, args, target.failedBoxableParams, state.isBoxable);
    if (maps === null || maps.substMap.size === 0) return false;

    const visitKey = `T:${declKey}<${args.map((a) => keyOf(resolveTypeResolved(dc, a))).join(",")}>`;
    if (state.visited.has(visitKey)) return false;
    state.visited.add(visitKey);

    const label = `${t.path.join(".")}<…>`;
    const isGenericValueAlias = decl.kind === "TypeAliasDecl";

    // 声明级规则表（S2.4 将在此接入 E0213）
    if (decl.kind === "StructDecl" || decl.kind === "EnumDecl") {
      const dctx: PostInstDeclCtx = { dc, decl, instType: t, substMap: maps.substMap, label };
      for (const rule of POST_INST_DECL_RULES) {
        const msg = rule.check(dctx);
        if (msg !== null) emitPostDiag(dc, state, rule.code, msg);
      }
    }

    if (decl.kind === "StructDecl") {
      for (const m of decl.members) {
        if (m.kind === "FieldDecl") {
          if (m.isPack === true) continue;
          checkSubstTypeTree(dc, m.type, maps.substMap, maps.e0305SubstMap, false, label, state);
          if (m.default !== null) {
            checkAstSubtree(dc, m.default, maps.substMap, maps.e0305SubstMap, label, state, new Map());
          }
        } else if (m.kind === "ConstDecl") {
          checkSubstTypeTree(dc, m.type, maps.substMap, maps.e0305SubstMap, false, label, state);
        } else if (m.kind === "InvariantClause") {
          checkAstSubtree(dc, m.expr, maps.substMap, maps.e0305SubstMap, label, state, new Map());
        } else if (m.kind === "InvariantBlock") {
          checkAstSubtree(dc, m.exprs, maps.substMap, maps.e0305SubstMap, label, state, new Map());
        }
      }
    } else if (decl.kind === "EnumDecl") {
      for (const v of decl.variants) {
        for (const tp of v.tuplePayload ?? []) {
          checkSubstTypeTree(dc, tp, maps.substMap, maps.e0305SubstMap, false, label, state);
        }
        for (const f of v.recordPayload ?? []) {
          checkSubstTypeTree(dc, (f as FieldDecl).type, maps.substMap, maps.e0305SubstMap, false, label, state);
        }
      }
    } else {
      checkSubstTypeTree(dc, decl.targets[0]!, maps.substMap, maps.e0305SubstMap, isGenericValueAlias, label, state);
    }
    return state.e0305Reported && !beforeE0305;
  }

  // kind === "fn"：函数 / 方法 / 关联函数 / 算符（签名 + 契约 + 完整函数体）
  const { fn, label, typeParams, args, selfTy, selfTraitKey } = target;
  const maps = buildSubstMaps(dc, typeParams, args, undefined, state.isBoxable);
  if (maps === null || maps.substMap.size === 0) return false;

  const fnId = `${fn.span.file}:${fn.span.startLine}:${fn.span.startCol}:${fn.name}`;
  const visitKey = `F:${fnId}<${args.map((a) => keyOf(resolveTypeResolved(dc, a))).join(",")}>`;
  if (state.visited.has(visitKey)) return false;
  state.visited.add(visitKey);

  const envTypes = new Map<string, TypeExpr>();
  for (const p of fn.params) {
    if (p.type !== null) {
      envTypes.set(p.name, p.type);
      checkSubstTypeTree(dc, p.type, maps.substMap, maps.e0305SubstMap, false, label, state, selfTy, selfTraitKey);
    } else if (p.isSelf && selfTy !== undefined && selfTy !== null) {
      envTypes.set("self", selfTy);
    }
    if (p.default !== null) {
      checkAstSubtree(dc, p.default, maps.substMap, maps.e0305SubstMap, label, state, envTypes, selfTy, selfTraitKey);
    }
  }
  if (fn.variadic !== null) {
    envTypes.set(fn.variadic.name, fn.variadic.type);
    checkSubstTypeTree(dc, fn.variadic.type, maps.substMap, maps.e0305SubstMap, false, label, state, selfTy, selfTraitKey);
  }
  if (fn.ret !== null) {
    checkSubstTypeTree(dc, fn.ret.type, maps.substMap, maps.e0305SubstMap, false, label, state, selfTy, selfTraitKey);
  }
  for (const c of fn.contracts) {
    checkAstSubtree(dc, c, maps.substMap, maps.e0305SubstMap, label, state, envTypes, selfTy, selfTraitKey);
  }
  if (fn.body !== null) {
    checkAstSubtree(dc, fn.body, maps.substMap, maps.e0305SubstMap, label, state, envTypes, selfTy, selfTraitKey);
  }
  return state.e0305Reported && !beforeE0305;
}

/**
 * 模块结算阶段统一复查全部调用、构造与泛型算符实例化（由 `decl_rules.ts:settleModuleChecks` 调用）。
 * 设计卡 §3.4（退役 D41 四表）：单次 AST 遍历直接消费 Core 节点已落盘的 `e.inst?.call` / `e.inst?.ctor`。
 */
export function settlePostInstantiations(dc: DeclCheckCtx, isBoxable: (ty: TypeExpr) => boolean): void {
  const checkOpRecv = (recv0: TypeExpr | undefined, op: string, arity: 1 | 2, span: SourceSpan): void => {
    if (recv0 === undefined) return;
    const r1 = recv0.kind === "TypeRef" && recv0.ctor === "heap" ? recv0.inner : recv0;
    const recv = resolveTypeResolved(dc, r1);
    const lop = op === "!=" ? "==" : op;
    if (recv.kind !== "TypeName" || !ALLOWED_OPERATORS.has(lop)) return;
    const sel = pickProvider(dc.in.idx, { kind: "op", op: lop, arity }, recv);
    if (sel === null || sel.prov.entity.decl.typeParams.length === 0) return;
    const implTps = sel.prov.entity.decl.typeParams;
    const implArgs = implTps.map(
      (tp) => sel.theta.get(tp.name) ?? ({ kind: "TypeName", path: [tp.name], segArgs: [[]], span } as TypeExpr),
    );
    checkPostInstantiation(
      dc,
      {
        kind: "fn",
        fn: sel.prov.fn,
        label: `${showType(dc, recv)}.${sel.prov.fn.name}`,
        typeParams: implTps,
        args: implArgs,
        selfTy: recv,
        selfTraitKey: sel.prov.entity.trait,
      },
      span,
      undefined,
      isBoxable,
    );
  };
  // 设计卡 §3.6（D139）：显式堆工作栈前序遍历 AST，消除深层表达式树的 JS 栈溢出
  const walkInstAndOps = (root: unknown): void => {
    const stack: unknown[] = [root];
    while (stack.length > 0) {
      const node = stack.pop();
      if (node === null || node === undefined || typeof node !== "object") continue;
      if (Array.isArray(node)) {
        for (let i = node.length - 1; i >= 0; i--) stack.push(node[i]);
        continue;
      }
      const rec = node as Record<string, unknown>;
      if (typeof rec.kind === "string" && rec.kind.endsWith("Expr")) {
        const expr = node as Expr;
        // 1) 调用 / 泛型函数作值实例化（未定节点在单趟期已报 E0345 且不写入 e.inst，天然零占位）
        if (expr.inst?.call !== undefined) {
          const target = resolveCallTargetForInst(dc, expr, expr.inst.call, (t) => t);
          if (target !== null) {
            checkPostInstantiation(dc, target, expr.span, undefined, isBoxable);
          }
        }
        // 2) 推断实参的泛型构造 / 变体构造实例化
        if (expr.inst?.ctor !== undefined && expr.inst.ctor.length > 0) {
          const ctorTy = resolveCtorInstType(dc, expr, expr.inst.ctor);
          if (ctorTy !== null) {
            checkPostInstantiation(dc, { kind: "type", type: ctorTy }, expr.span, undefined, isBoxable);
          }
        }
        // 3) 泛型 impl 上的用户算符（BinaryExpr / UnaryExpr / IndexExpr，设计卡 FC-8）
        if (rec.kind === "BinaryExpr") {
          const be = node as Extract<Expr, { kind: "BinaryExpr" }>;
          checkOpRecv(be.left.ty, be.op, 2, be.span);
        } else if (rec.kind === "UnaryExpr") {
          const ue = node as Extract<Expr, { kind: "UnaryExpr" }>;
          if (ue.op === "-" || ue.op === "~") checkOpRecv(ue.operand.ty, ue.op, 1, ue.span);
        } else if (rec.kind === "IndexExpr") {
          const ie = node as Extract<Expr, { kind: "IndexExpr" }>;
          checkOpRecv(ie.target.ty, "[]", 2, ie.span);
        }
      }
      const entries = Object.entries(rec);
      for (let i = entries.length - 1; i >= 0; i--) {
        const [k, val] = entries[i]!;
        if (!NON_CHILD_KEYS.has(k)) stack.push(val);
      }
    }
  };
  walkInstAndOps(dc.in.file.items);
}
