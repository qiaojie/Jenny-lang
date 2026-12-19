// ============================================================================
// borrow_cfg/build —— 构造借用控制流表示（原 hir/desugar.ts，Surface → C2.1 Core 的集中 walker；S4 改名迁入）
// 特性模块的 desugar 钩子不启用：feature.ts 若 import 本目录，
// 而本目录再回到注册表，会成环。C2.2 的诊断不走这些钩子。
// 控制流体收成 branch / loop；`mask` / `uncheck` 降成 block、`rcheck` 降成 fence（都按词法块在当前栈上检查，台账 D111）。汇合在 ownership_checker，不在这里做。
// C2.5：&&/|| 收成 branch 短路模型，?? + Diverge 收成 coalesce，
// |> 收成 pipe，raise / 标号跳转各自成节点，enum/error 负载进 model。
// C3.1：闭包带捕获表成节点；if/match/guard/for 的载荷绑定脱糖为
// 带 borrow / sel 标记的 bind 语句（借用绑定产生点，core/02 §4.3）；
// IndexExpr / PropagateExpr / OptChainExpr 分别成 index / unwrap / optional field；
// 名字解析的 opaque 链保留路径供内建签名表与枚举变体定型。
// 两遍结构：先收齐声明（结构体 / 枚举变体 / 签名 / drop），再脱糖函数体。
// ============================================================================

import { lastTypeArgs } from "../../core/ast.ts";
import { type DropHost, hostOfImpl, isDropHook } from "../../core/drop_hook.ts";
import { operatorOf, traitMemberOf } from "../../core/operator_attr.ts";
import { downcastBindingType, dynDowncast } from "../dyn_downcast.ts";
import { BUILTIN_ERRORS_ACTIVE, FAULT_CODE_VARIANTS } from "../../sema/builtins.ts";
import { buildBoundAliasContextFromFiles, expandAssocTypeBounds, expandTraitSelfBounds, expandTypeParamConstraints, type BoundAliasContext } from "../../sema/bound_alias.ts";
import type { ImplVisibilityFilter } from "../../module/package.ts";
import { boundsExcludeView, extractSpinPredRefinements } from "../../sema/predicates.ts";
import { computeImplId, intLitValue, resolveImplTargetType } from "../../sema/type_subst.ts";
import { entryForImplDecl, type ImplProviderTable } from "../../sema/impl_providers.ts";
import { buildIndex, resolveAssocChain, type DeclIndex } from "../decl_check/decl_index.ts";
import { implIdOf, type ImplEntity } from "../../sema/impl_pat.ts";
import { assocProjName, SCALARS } from "./types.ts";
import { GC_DYN, GC_FN, GC_REF, GC_WEAK } from "../gc/gc_ownership.ts";
import type {
  Block,
  EnumDecl,
  ErrorDecl,
  Expr,
  FieldInit,
  FnDecl,
  BlueprintTestBlock,
  ImplDecl,
  InitList,
  ModuleFile,
  Param,
  Pattern,
  Stmt,
  StructDecl,
  TraitDecl,
  TypeAliasDecl,
  TypeExpr,
  TypeName,
  TypeParam,
} from "../../core/ast.ts";
import { declKeyOfDecl, identName, installNameTable, modKeyIn, nomName, unameOfKey, variantPathOf } from "../../sema/type_names.ts";
import { declKeyOf, moduleKeyOf, stdFmtSinkKindOf } from "../../core/ast.ts";
import type { DeclRef } from "../../resolve/module_paths.ts";
import type { SourceSpan } from "../../frontend/span.ts";
import type { CoreType, EnumInfo, FnSig, MethodSig, StructInfo, VariantInfo } from "../../core/types.ts";
import type { AssocBindingInfo, BindSel, BcArg, BcExpr, BcFn, BcParam, BcStmt, BcModule, BcTypeEnv } from "./ir.ts";
import { matchCorePattern } from "../../core/types.ts";
import { ARENA_MUT, ARENA_MUT_SLICE, ARENA_READ, ARENA_SLICE, ARENA_STR, RAW_MUT, RAW_READ, refSentinel } from "./types.ts";

const unknown = (): CoreType => ({ kind: "unknown" });

/** D386 + D395（设计卡 FC-13/FC-14）：常量泛型实参规范键（先保作用域常量形参遮蔽，再经统一 evalConstInt 归约具体常量，对齐 impl_pat） */
function constExprKey(
  e: Expr,
  evalConstInt?: (expr: Expr) => number | null,
  tpNames?: ReadonlySet<string>,
): string {
  if (e.kind === "IdentExpr" && tpNames?.has(e.name)) return e.name;
  if (evalConstInt !== undefined) {
    const ev = evalConstInt(e);
    if (ev !== null) return String(ev);
  }
  switch (e.kind) {
    case "LiteralExpr": {
      const iv = intLitValue(e.value);
      return iv !== null ? iv.toString() : e.value;
    }
    case "IdentExpr": return e.name;
    case "UnaryExpr": return `(${e.op}${constExprKey(e.operand, evalConstInt, tpNames)})`;
    case "BinaryExpr": return `(${constExprKey(e.left, evalConstInt, tpNames)}${e.op}${constExprKey(e.right, evalConstInt, tpNames)})`;
    default: return e.kind;
  }
}

const opaque = (span: SourceSpan, path: readonly string[] | null = null): BcExpr => ({
  kind: "opaque",
  path,
  span,
});

function substSurfaceType(t: TypeExpr, env: ReadonlyMap<string, TypeExpr>): TypeExpr {
  if (env.size === 0) return t;
  switch (t.kind) {
    case "TypeName": {
      if (t.path.length === 1 && (t.segArgs[0]?.length ?? 0) === 0) {
        const hit = env.get(t.path[0] ?? "");
        if (hit !== undefined) return hit;
      }
      return { ...t, segArgs: t.segArgs.map((as) => as.map((a) => substSurfaceType(a, env))) };
    }
    case "TypeNullable":
      return { ...t, inner: substSurfaceType(t.inner, env) };
    case "TypeRef":
      return { ...t, inner: substSurfaceType(t.inner, env) };
    case "TypeArray":
      return { ...t, elem: substSurfaceType(t.elem, env) };
    case "TypeSlice":
      return { ...t, elem: substSurfaceType(t.elem, env) };
    case "TypeTuple":
      return { ...t, items: t.items.map((i) => substSurfaceType(i, env)) };
    case "TypeFn":
      return {
        ...t,
        params: t.params.map((p) => substSurfaceType(p, env)),
        ret: { ...t.ret, type: substSurfaceType(t.ret.type, env) },
      };
    case "TypeResult":
      return { ...t, ok: substSurfaceType(t.ok, env) };
    default:
      return t;
  }
}

function coreType(
  bctx: CoreTypeLookupCtx,
  t: TypeExpr | null,
  seenAliases: Set<string> = new Set(),
  tpNames?: ReadonlySet<string>,
): CoreType | null {
  if (t === null) return null;
  switch (t.kind) {
    case "TypeName": {
      const selfAlias = bctx.selfAlias ?? null;
      // impl 体内 Self 解析为宿主目标模式（P-24：含 impl 形参实参位）
      if (t.path[0] === "Self" && selfAlias !== null && t.path.length === 1) return selfAlias.core;
      // 关联类型投影（impl 体内 Self.Name、具体宿主 Holder.Item / Foo<i64>.Item、抽象 T.Item / Self.Item / T.It.Item）：
      // 共用 decl_check/decl_index.ts 的 resolveAssocChain 唯一真值源归一；无法解析者编码为专用哨兵 <assoc:...> 由 isView 失败关闭
      if (t.declKey === undefined && t.path.length >= 2) {
        if (t.path[0] === "Self" && selfAlias !== null && selfAlias.ast !== null && bctx.declIdx !== null) {
          const resolved = resolveAssocChain(bctx.declIdx, selfAlias.ast, t.path.slice(1), t.projTrait ?? selfAlias.traitKey ?? undefined);
          if (resolved !== null) return coreType(bctx, resolved, seenAliases);
        } else if (t.path[0] !== "Self" && bctx.declIdx !== null) {
          const base: TypeExpr = { ...t, path: t.path.slice(0, 1), segArgs: t.segArgs.slice(0, 1), projTrait: undefined };
          const resolved = resolveAssocChain(bctx.declIdx, base, t.path.slice(1), t.projTrait);
          if (resolved !== null) return coreType(bctx, resolved, seenAliases);
        }
        const head = t.path[0] === "Self" && selfAlias !== null && selfAlias.core.kind === "name" ? selfAlias.core.name : t.path[0]!;
        const firstTrait = t.projTrait ?? (t.path[0] === "Self" ? (selfAlias?.traitKey ?? undefined) : undefined);
        return {
          kind: "name",
          name: assocProjName([head, ...t.path.slice(1)], firstTrait),
          args: lastTypeArgs(t).map((a) => coreType(bctx, a, seenAliases) ?? unknown()),
        };
      }
      if (t.declKey !== undefined && t.declSegs !== undefined && t.declSegs < t.path.length) {
        if (bctx.declIdx !== null) {
          const base: TypeExpr = {
            ...t,
            path: t.path.slice(0, t.declSegs),
            segArgs: t.segArgs.slice(0, t.declSegs),
            declSegs: t.declSegs,
            projTrait: undefined,
          };
          const resolved = resolveAssocChain(bctx.declIdx, base, t.path.slice(t.declSegs), t.projTrait);
          if (resolved !== null) return coreType(bctx, resolved, seenAliases);
        }
        return {
          kind: "name",
          name: assocProjName([unameOfKey(t.declKey), ...t.path.slice(t.declSegs)]),
          args: lastTypeArgs(t).map((a) => coreType(bctx, a, seenAliases) ?? unknown()),
        };
      }
      const name = nomName(t);
      const alias = bctx.typeAliases.get(name);
      if (alias !== undefined && alias.targets.length === 1 && !seenAliases.has(name)) {
        seenAliases.add(name);
        const args = lastTypeArgs(t);
        const tps = alias.typeParams;
        const env = new Map<string, TypeExpr>();
        tps.forEach((tp, i) => {
          if (args[i] !== undefined) env.set(tp.name, args[i]!);
        });
        const expanded = coreType(bctx, substSurfaceType(alias.targets[0]!, env), seenAliases);
        seenAliases.delete(name);
        return expanded;
      }
      // S5e：CoreType 没有 `literal`（字符串字面量的静态池类型，core/01 §3）：按 `str` 视图处理，与原表达式推导口径相同
      if (name === "literal" && t.path.length === 1) return { kind: "name", name: "str", args: [] };
      return {
        kind: "name",
        name,
        args: lastTypeArgs(t).map((a) => coreType(bctx, a, seenAliases, tpNames) ?? unknown()),
      };
    }
    case "TypeRef":
      // MVP 语义只认 heap（原 *T）；其余构造器 deferred，语义层按未知处理
      if (t.ctor === "heap" && t.inner.kind !== "TypeDyn" && t.inner.kind !== "TypeFn") {
        return { kind: "star", inner: coreType(bctx, t.inner, seenAliases) ?? unknown() };
      }
      // S1.3：heap dyn / heap fn 为堆上擦除载体——star 归 unique 存储类；
      // dyn 具体类型以 name("dyn", [trait]) 保留 trait 名供分发/检查使用
      if (t.ctor === "heap" && t.inner.kind === "TypeDyn") {
        const targs = lastTypeArgs(t.inner.target).map((a) => coreType(bctx, a, seenAliases) ?? unknown());
        return { kind: "star", inner: { kind: "name", name: "dyn", args: [{ kind: "name", name: nomName(t.inner.target), args: targs }] } };
      }
      if (t.ctor === "heap" && t.inner.kind === "TypeFn") {
        const f = t.inner;
        return { kind: "star", inner: { kind: "closure", params: f.params.map((p) => coreType(bctx, p, seenAliases) ?? unknown()), modes: f.paramModes, ret: coreType(bctx, f.ret.type, seenAliases) } };
      }
      // S2.2-1：句柄与 guard 有完整的核心类型；S2.3-1a/1b：arena 族有完整核心类型；
      // S2.4-1：gc 族（gc T / gc(weak) T / gc dyn / gc fn）有完整核心类型；shared / raw 仍 deferred
      if (t.ctor === "handle" || t.ctor === "borrow") {
        return { kind: "name", name: refSentinel(t.ctor, t.params), args: [coreType(bctx, t.inner, seenAliases) ?? unknown()] };
      }
      if (t.ctor === "arena") {
        const isMut = t.params.includes("mut");
        if (t.inner.kind === "TypeName" && t.inner.path.length === 1 && t.inner.path[0] === "str") {
          return { kind: "name", name: ARENA_STR, args: [] };
        }
        if (t.inner.kind === "TypeSlice" && !t.inner.mutable) {
          return { kind: "name", name: isMut ? ARENA_MUT_SLICE : ARENA_SLICE, args: [coreType(bctx, t.inner.elem, seenAliases) ?? unknown()] };
        }
        return { kind: "name", name: isMut ? ARENA_MUT : ARENA_READ, args: [coreType(bctx, t.inner, seenAliases) ?? unknown()] };
      }
      if (t.ctor === "gc") {
        if (t.params.includes("weak")) {
          return { kind: "name", name: GC_WEAK, args: [coreType(bctx, t.inner, seenAliases) ?? unknown()] };
        }
        if (t.inner.kind === "TypeDyn") {
          const targs = lastTypeArgs(t.inner.target).map((a) => coreType(bctx, a, seenAliases) ?? unknown());
          return { kind: "name", name: GC_DYN, args: [{ kind: "name", name: "dyn", args: [{ kind: "name", name: nomName(t.inner.target), args: targs }] }] };
        }
        if (t.inner.kind === "TypeFn") {
          const f = t.inner;
          return { kind: "name", name: GC_FN, args: [{ kind: "closure", params: f.params.map((p) => coreType(bctx, p, seenAliases) ?? unknown()), modes: f.paramModes, ret: coreType(bctx, f.ret.type, seenAliases) }] };
        }
        return { kind: "name", name: GC_REF, args: [coreType(bctx, t.inner, seenAliases) ?? unknown()] };
      }
      if (t.ctor === "raw") {
        return { kind: "name", name: t.params.includes("mut") ? RAW_MUT : RAW_READ, args: [coreType(bctx, t.inner, seenAliases) ?? unknown()] };
      }
      return unknown();
    case "TypeNullable":
      return { kind: "nullable", inner: coreType(bctx, t.inner, seenAliases) ?? unknown() };
    case "TypeSlice":
      return { kind: "slice", ...(t.mutable === true ? { mutable: true } : {}), elem: coreType(bctx, t.elem, seenAliases) ?? unknown() };
    case "TypeArray": {
      const evc = bctx.declIdx?.typeQueryContext.evalConstInt;
      const lenStr =
        t.lenExpr !== undefined
          ? constExprKey(t.lenExpr, evc, tpNames)
          : (() => {
              if (tpNames?.has(t.len)) return t.len;
              const iv = intLitValue(t.len);
              return iv !== null ? iv.toString() : t.len;
            })();
      return { kind: "array", elem: coreType(bctx, t.elem, seenAliases, tpNames) ?? unknown(), len: lenStr };
    }
    case "TypeTuple":
      // 单元素圆括号是分组，不是一元组（core/01 §7；附录 A“元组 / 分组”）
      if (t.items.length === 1) return coreType(bctx, t.items[0], seenAliases);
      return { kind: "tuple", items: t.items.map((i) => coreType(bctx, i, seenAliases) ?? unknown()) };
    case "TypeFn":
      return {
        kind: "closure",
        params: t.params.map((p) => coreType(bctx, p, seenAliases) ?? unknown()),
        modes: t.paramModes,
        ret: coreType(bctx, t.ret.type, seenAliases),
      };
    case "TypeResult":
      // 类型实参位置的 T ! E：值类型按 ok 侧取（错误侧不进签名）
      return coreType(bctx, t.ok, seenAliases);
    case "TypeConstArg":
      return { kind: "const", value: constExprKey(t.expr, bctx.declIdx?.typeQueryContext.evalConstInt, tpNames) };
    case "TypeDyn": {
      // S1.3：栈 dyn 胖指针=视图位（name 键 "dyn"/"mutdyn" 带 trait 名与泛型实参）；借用语义由检查侧承担
      const targs = lastTypeArgs(t.target).map((a) => coreType(bctx, a, seenAliases) ?? unknown());
      return { kind: "name", name: t.mode === "mut" ? "mutdyn" : "dyn", args: [{ kind: "name", name: nomName(t.target), args: targs }] };
    }
  }
}

function typeNameOf(t: TypeExpr): string | null {
  switch (t.kind) {
    case "TypeName":
      return nomName(t);
    case "TypeSlice":
      return t.mutable === true ? "mut []T" : "[]T";
    case "TypeArray":
      return "[N]T";
    case "TypeNullable":
      return typeNameOf(t.inner);
    default:
      return null;
  }
}

function seq(span: SourceSpan, exprs: readonly BcExpr[]): BcExpr {
  if (exprs.length === 1) return exprs[0];
  return { kind: "seq", exprs, span };
}

function initExprs(bctx: BorrowCfgBuildCtx, init: InitList): BcExpr[] {
  switch (init.kind) {
    case "FieldInits":
      return fieldExprs(bctx, init.items);
    case "PosInits":
      return init.items.map((x) => buildBcExpr(bctx, x));
    case "FillInit":
      return [buildBcExpr(bctx, init.value)];
  }
}

// 模块级脱糖上下文（buildBorrowCfg 每次调用时重置）：
//   opaquePaths：resolver 判定为非字段链的点分路径节点；
//   enumNames：枚举 / 错误名表（变体构造头的宿主名识别）；
//   selfAlias：impl 体内 Self 的宿主名。
interface SelfAliasInfo {
  readonly core: CoreType;
  readonly ast: TypeExpr | null;
  readonly traitKey: string | null;
}

/** 单次 buildBorrowCfg 构造期显式上下文（消除原 7 个模块级可变全局变量，E37 零状态） */
interface BorrowCfgBuildCtx {
  readonly opaquePaths: ReadonlySet<object>;
  readonly chainRefs: ReadonlyMap<object, DeclRef>;
  readonly enumNames: Set<string>;
  selfAlias: SelfAliasInfo | null;
  readonly typeAliases: Map<string, TypeAliasDecl>;
  readonly declIdx: DeclIndex | null;
  narrowSeq: number;
}

interface CoreTypeLookupCtx {
  readonly typeAliases: ReadonlyMap<string, TypeAliasDecl>;
  readonly declIdx: DeclIndex | null;
  readonly selfAlias?: SelfAliasInfo | null;
}

const EMPTY_TYPE_ALIASES: ReadonlyMap<string, TypeAliasDecl> = new Map();
const EMPTY_TYPE_ENV: BcTypeEnv = { typeAliases: EMPTY_TYPE_ALIASES, declIdx: null };

function isOpaquePath(bctx: BorrowCfgBuildCtx, e: Expr): boolean {
  return bctx.opaquePaths.has(e);
}

/**
 * opaque 点分链的路径段（`String.from_str` → ["String","from_str"]）。类型成员的宿主取声明的唯一名：首段是写过身份的类型名，
 * 或链里有节点被解析到类型（`io.IoError.BrokenPipe` → ["IoError","BrokenPipe"]，同名异源时是带模块的唯一名）
 */
function opaquePath(bctx: BorrowCfgBuildCtx, e: Expr & { kind: "FieldExpr" }): readonly string[] | null {
  const links: (Expr & { kind: "FieldExpr" })[] = [e];
  let cur = e.target;
  while (cur.kind === "FieldExpr" && isOpaquePath(bctx, cur)) {
    links.unshift(cur);
    cur = cur.target;
  }
  let head: string;
  if (cur.kind === "IdentExpr") head = identName(cur);
  else if (cur.kind === "SelfExpr") head = "self";
  else return null;
  // 链里解析到类型或函数的节点（模块限定的成员）：其前缀整体换成声明的唯一名（`a.mk()` 的 `mk` 按声明区分，不按调用处写的模块别名）
  for (let i = 0; i < links.length; i++) {
    const r = bctx.chainRefs.get(links[i]!);
    if (r !== undefined && (r.member.kind === "type" || r.member.kind === "fn") && r.rest.length === 0) {
      return [unameOfKey(declKeyOfDecl(r.member.modKey, r.member.name)), ...links.slice(i + 1).map((l) => l.name)];
    }
  }
  return [head, ...links.map((l) => l.name)];
}

/** 构造点的检查器实参（ctorInst）。Core 字面量带着它，后面的 IsView 不用再猜。 */
function ctorTypeArgs(bctx: BorrowCfgBuildCtx, e: Expr): CoreType[] | undefined {
  const args = e.inst?.ctor;
  if (args === undefined || args.length === 0) return undefined;
  return args.map((a) => coreType(bctx, a) ?? unknown());
}

function fieldExprs(bctx: BorrowCfgBuildCtx, fields: readonly FieldInit[]): BcExpr[] {
  const out: BcExpr[] = [];
  for (const f of fields) {
    out.push(f.value !== null ? buildBcExpr(bctx, f.value) : { kind: "ident", name: f.name, span: f.span });
  }
  return out;
}

function armStmts(bctx: BorrowCfgBuildCtx, body: Expr | Block): BcStmt[] {
  if (body.kind === "Block") return [desugarBlock(bctx, body)];
  return [{ kind: "expr", expr: buildBcExpr(bctx, body), span: body.span }];
}

function exprStmt(e: BcExpr): BcStmt {
  return { kind: "expr", expr: e, span: e.span };
}

// ---------------------------------------------------------------------------
// 借用绑定产生点（core/02 §4.3）：match / if is / guard is / for / val 解构
// ---------------------------------------------------------------------------

interface ProducedBind {
  readonly name: string;
  readonly borrow: "borrow" | "consume";
  readonly sel: readonly BindSel[];
  /** 绑定值的类型（dyn 向下转型还原后的类型，D85）；缺省按选择路径从宿主类型下钻 */
  readonly ty?: TypeExpr;
  /** 台账 D156 / D158：own 绑定移出之前的借用阶段（守卫 / && 右侧） */
  readonly deferredOwn?: boolean;
  readonly span: SourceSpan;
}

/** 收集模式的全部绑定，base 为从宿主到本模式的选择前缀 */
function patternBinds(bctx: BorrowCfgBuildCtx, p: Pattern, base: readonly BindSel[], out: ProducedBind[], hostTy: TypeExpr | null = null, inheritOwn = false): void {
  // D85（next/01 §2.3）：dyn 被匹配值上的 `Concrete(v)` 是向下转型——`v` 借用 / 接管整个宿主，类型是还原后的具体类型
  const dc = dynDowncast(p, hostTy);
  if (dc !== null && dc.inner.kind === "PatternBinding") {
    const own = dc.inner.mode === "own";
    out.push({
      name: dc.inner.name,
      borrow: own ? "consume" : "borrow",
      sel: base.length === 0 ? [{ kind: "whole" }] : base,
      ty: downcastBindingType(dc, own),
      span: dc.inner.span,
    });
    return;
  }
  if (dc !== null) return; // `Concrete(_)`：没有绑定
  switch (p.kind) {
    case "PatternBinding":
      out.push({
        name: p.name,
        borrow: p.mode === "own" || inheritOwn ? "consume" : "borrow",
        sel: base.length === 0 ? [{ kind: "whole" }] : base,
        span: p.span,
      });
      return;
    case "PatternVariant": {
      // 路径末段是变体时（declSegs < path.length，或无 declSegs 且 path.length > 1）按枚举/错误变体下钻；
      // 模块限定结构体（如 pkgb.Node，declSegs === path.length）或单段 record 按结构体字段下钻
      const last = p.type.path[p.type.path.length - 1] ?? "";
      const qualified = p.type.declSegs !== undefined ? p.type.declSegs < p.type.path.length : p.type.path.length > 1;
      let owner: string | undefined;
      if (qualified) {
        const segs = p.type.declSegs !== undefined && p.type.declSegs < p.type.path.length ? p.type.declSegs : p.type.path.length - 1;
        const headTy = coreType(bctx, {
          kind: "TypeName",
          path: p.type.path.slice(0, segs),
          segArgs: p.type.segArgs.slice(0, segs),
          span: p.type.span,
          ...(p.type.declKey !== undefined ? { declKey: p.type.declKey, declSegs: segs } : {}),
        });
        owner = headTy?.kind === "name" ? headTy.name : p.type.path[segs - 1];
      }
      if (p.tuple !== null) {
        p.tuple.forEach((sub, i) =>
          patternBinds(bctx, sub, [...base, { kind: "variantIndex", variant: last, index: i, ...(owner !== undefined ? { owner } : {}) }], out),
        );
      }
      if (p.record !== null) {
        for (const f of p.record) {
          const seg: BindSel = qualified
            ? { kind: "variantField", variant: last, field: f.name, ...(owner !== undefined ? { owner } : {}) }
            : { kind: "variantField", variant: "", field: f.name };
          if (f.pattern === null) {
            out.push({ name: f.name, borrow: f.mode === "own" ? "consume" : "borrow", sel: [...base, seg], span: f.span });
          } else {
            patternBinds(bctx, f.pattern, [...base, seg], out, null, f.mode === "own");
          }
        }
      }
      return;
    }
    case "PatternSome":
      patternBinds(bctx, p.inner, [...base, { kind: "some" }], out);
      return;
    case "PatternOk":
      patternBinds(bctx, p.inner, [...base, { kind: "ok" }], out);
      return;
    case "PatternErr":
      patternBinds(bctx, p.inner, [...base, { kind: "err" }], out);
      return;
    case "PatternTuple":
      p.items.forEach((sub, i) => patternBinds(bctx, sub, [...base, { kind: "tupleIndex", index: i }], out));
      return;
    case "PatternWildcard":
    case "PatternLiteral":
      return;
  }
}

function bindStmt(bctx: BorrowCfgBuildCtx, b: ProducedBind, host: BcExpr, hostConsumed = false, itemTy?: TypeExpr | null): BcStmt {
  // 析构点的类型来源（D133）：向下转型取还原后的类型；`for` 元组模式取元素类型、去掉打头的 `elem`；其余由检查器按宿主类型加 sel 推
  const dropSrc = b.ty !== undefined ? { ty: b.ty, sel: [] } : itemTy !== undefined ? { ty: itemTy, sel: b.sel.slice(1) } : undefined;
  const itemCore = itemTy !== undefined && itemTy !== null ? (coreType(bctx, itemTy) ?? toCoreType(itemTy, bctx)) : null;
  return {
    kind: "bind",
    name: b.name,
    mutable: false,
    consuming: false,
    borrow: b.borrow,
    ...(b.deferredOwn === true ? { deferredOwn: true } : {}),
    ...(hostConsumed ? { hostConsumed: true as const } : {}),
    host,
    sel: b.sel,
    ty: b.ty !== undefined ? toCoreType(b.ty, bctx) : null,
    ...(itemCore !== null ? { itemTy: itemCore } : {}),
    init: opaque(b.span),
    ...(dropSrc !== undefined ? { dropSrc } : {}),
    span: b.span,
  };
}

/** 含消费绑定时按 F3 前置一条 own 宿主语句（被匹配值整体置 Moved） */
function ownHostStmt(binds: readonly ProducedBind[], host: BcExpr, span: SourceSpan): BcStmt[] {
  // keep：own 绑定拿走的部分；宿主其余部分在这里析构（D133 设计卡 §10.6）
  const keep = binds.filter((b) => b.borrow === "consume").map((b) => b.sel);
  return keep.length > 0
    ? [{ kind: "expr", expr: { kind: "own", inner: host, keep, span }, span }]
    : [];
}

/**
 * 单一模式绑定产生点（ValStmt 与 MatchExpr 共用，P-29 / core/02 §4.1、§4.3、Q1=B）：
 * - 含消费绑定时：仅经 ownHostStmt 求值并消费宿主一次，其余兄弟绑定均标 hostConsumed=true；
 * - 无消费绑定时：按需先求值宿主（ValStmt），再发全部借用绑定。
 */
function patternBindStmts(
  bctx: BorrowCfgBuildCtx, binds: readonly ProducedBind[],
  host: BcExpr,
  patSpan: SourceSpan,
  evalHostIfNonConsuming: boolean,
): BcStmt[] {
  if (binds.some((b) => b.borrow === "consume")) {
    return [
      ...ownHostStmt(binds, host, patSpan),
      ...binds.map((b) => {
        const bs = bindStmt(bctx, b, host, true);
        return evalHostIfNonConsuming ? { ...bs, outlivesStmt: true as const } : bs;
      }),
    ];
  }
  const head: BcStmt[] = evalHostIfNonConsuming ? [{ kind: "expr", expr: host, produced: true, span: patSpan }] : [];
  return [
    ...head,
    ...binds.map((b) => {
      const bs = bindStmt(bctx, b, host, false);
      return evalHostIfNonConsuming ? { ...bs, outlivesStmt: true as const } : bs;
    }),
  ];
}

type ProducedBindWithHost = ProducedBind & { hostExpr: BcExpr };

/** 条件中的 `x is P`（含 `&&` 链与分组）：每条 IsTestExpr 的 target 即宿主 */
function collectCond(bctx: BorrowCfgBuildCtx, cond: Expr, out: ProducedBindWithHost[]): void {
  switch (cond.kind) {
    case "IsTestExpr": {
      const host = buildBcExpr(bctx, cond.target);
      const local: ProducedBind[] = [];
      patternBinds(bctx, cond.pattern, [], local, cond.target.ty ?? null);
      for (const b of local) out.push({ ...b, hostExpr: host });
      return;
    }
    case "BinaryExpr":
      if (cond.op === "&&") {
        collectCond(bctx, cond.left, out);
        collectCond(bctx, cond.right, out);
      }
      return;
    default:
      return;
  }
}

// ---------------------------------------------------------------------------
// 窄化锁（core/02 §4.3 F8）：`p != null` / `p == null` 在真 / 假侧锁住被窄化
// 位置。事实按条件真假分侧收集；&& 真侧并集 / 假侧交集，|| 反之。
// ---------------------------------------------------------------------------

function narrowPlace(e: Expr): Expr | null {
  switch (e.kind) {
    case "IdentExpr":
    case "FieldExpr":
    case "IndexExpr":
    case "OptChainExpr":
    case "SelfExpr":
      return e;
    default:
      return null;
  }
}

function narrowHosts(cond: Expr): { t: Expr[]; f: Expr[] } {
  const none = { t: [] as Expr[], f: [] as Expr[] };
  switch (cond.kind) {
    case "BinaryExpr": {
      if (cond.op === "&&" || cond.op === "||") {
        const l = narrowHosts(cond.left);
        const r = narrowHosts(cond.right);
        return cond.op === "&&"
          ? { t: [...l.t, ...r.t], f: [...l.f.filter((e) => r.f.includes(e))] }
          : { t: [...l.t.filter((e) => r.t.includes(e))], f: [...l.f, ...r.f] };
      }
      if (cond.op === "!=" || cond.op === "==") {
        const p =
          cond.left.kind === "NullExpr" ? narrowPlace(cond.right)
          : cond.right.kind === "NullExpr" ? narrowPlace(cond.left)
          : null;
        if (p === null) return none;
        return cond.op === "!=" ? { t: [p], f: [] } : { t: [], f: [p] };
      }
      return none;
    }
    case "UnaryExpr":
      if (cond.op === "!") {
        const inner = narrowHosts(cond.operand);
        return { t: inner.f, f: inner.t };
      }
      return none;
    default:
      return none;
  }
}
function narrowBind(bctx: BorrowCfgBuildCtx, e: Expr): ProducedBindWithHost {
  return {
    name: `__narrow_${bctx.narrowSeq++}`,
    borrow: "borrow",
    sel: [{ kind: "whole" }],
    span: e.span,
    hostExpr: buildBcExpr(bctx, e),
  };
}

function buildBindStmts(bctx: BorrowCfgBuildCtx, binds: readonly ProducedBindWithHost[]): BcStmt[] {
  const stmts: BcStmt[] = [];
  // 先扫出所有含 consume 绑定的宿主（避免 `(b, own a)` 顺序导致先绑 b 后消费），按 Q1=B 统一给同宿主兄弟标 hostConsumed=true
  const consumed = new Map<BcExpr, SourceSpan>();
  for (const b of binds) {
    if (b.borrow === "consume" && !consumed.has(b.hostExpr)) consumed.set(b.hostExpr, b.span);
  }
  const emittedOwn = new Set<BcExpr>();
  for (const b of binds) {
    if (consumed.has(b.hostExpr) && !emittedOwn.has(b.hostExpr)) {
      emittedOwn.add(b.hostExpr);
      const sp = consumed.get(b.hostExpr)!;
      stmts.push({ kind: "expr", expr: { kind: "own", inner: b.hostExpr, span: sp }, span: sp });
    }
    stmts.push(bindStmt(bctx, b, b.hostExpr, consumed.has(b.hostExpr)));
  }
  return stmts;
}

/** is 条件绑定 + 窄化锁：返回真侧 / 假侧绑定语句（借用绑定产生点，core/02 §4.3） */
function isBindStmts(bctx: BorrowCfgBuildCtx, cond: Expr): { trueStmts: BcStmt[]; falseStmts: BcStmt[] } {
  const binds: ProducedBindWithHost[] = [];
  collectCond(bctx, cond, binds);
  const { t, f } = narrowHosts(cond);
  for (const e of t) binds.push(narrowBind(bctx, e));
  const falseBinds = f.map((x) => narrowBind(bctx, x));
  return { trueStmts: buildBindStmts(bctx, binds), falseStmts: buildBindStmts(bctx, falseBinds) };
}

/** S5d-1：Core 节点构造 BcExpr，并把 Core 节点挂到 `src`（透明包装返回内层节点时保留内层的 `src`） */
function buildBcExpr(bctx: BorrowCfgBuildCtx, e: Expr): BcExpr {
  const b = buildBcExprNode(bctx, e);
  if (b.src === undefined) (b as { src?: Expr }).src = e;
  return b;
}

/**
 * `&&` 收成 branch：右臂只在条件满足时求值。
 * - 台账 D158（core/02 §4.3）：左侧 `is` 的 `own` 绑定在右侧只是只读借用（整条为真才移出，移出由 if / while / guard 的真侧绑定语句承担），
 *   按 `{ ...b, borrow: "borrow", deferredOwn: true }` 登记；
 * - 台账 D207（core/02 §4.1、next/00 §5）：左侧 `is` 的普通借用绑定同样传入右侧作用域，按 `bindStmt(b, b.hostExpr)` 原样登记，
 *   载荷四分流（UniqueMove 锁宿主、TrivialCopy / SharedValue 不锁、视图按 origin 锁源）复用 `checkBind` 同一口径。
 */
function andBranch(bctx: BorrowCfgBuildCtx, leftExpr: Expr, left: BcExpr, right: BcExpr, span: SourceSpan): BcExpr {
  const leftBinds: ProducedBindWithHost[] = [];
  collectCond(bctx, leftExpr, leftBinds);
  const asBorrow = leftBinds.map((b) =>
    b.borrow === "consume"
      ? bindStmt(bctx, { ...b, borrow: "borrow", deferredOwn: true }, b.hostExpr)
      : bindStmt(bctx, b, b.hostExpr),
  );
  return { kind: "branch", cond: left, arms: [[...asBorrow, exprStmt(right)]], fallthrough: true, span };
}

/**
 * 台账 D159（core/02 §4.3）：if / while / guard 语句条件的根。`is` 的绑定只在这里有作用域（由 `isBindStmts` 产生绑定语句）：
 * 条件本身是 `is`，或是只经 `&&` 连起来的 `is` 链（括号透明）。其余任何位置的 `is`（`||` / `!` 之内、值位置、调用实参、match 臂守卫）都经 `buildBcExpr`，
 * 带 own 绑定的建成 `unscopedOwn`。作用域由“从哪个入口构造”承载，没有旁注表。
 */
function buildCondBcExpr(bctx: BorrowCfgBuildCtx, c: Expr): BcExpr {
  if (c.kind === "IsTestExpr") return buildBcExpr(bctx, c.target);
  if (c.kind === "BinaryExpr" && c.op === "&&") {
    const b = andBranch(bctx, c.left, buildCondBcExpr(bctx, c.left), buildCondBcExpr(bctx, c.right), c.span);
    (b as { src?: Expr }).src = c;
    return b;
  }
  return buildBcExpr(bctx, c);
}

/** S5d-1：带类型 Core 的 `ty` 经纯函数派生 CoreType（S5 设计 §3.2 的 toCoreType：就是本文件的 coreType） */
export function toCoreType(t: TypeExpr | null, typeEnv?: BcTypeEnv): CoreType | null {
  return coreType(typeEnv ?? EMPTY_TYPE_ENV, t);
}

/** S2.3-2 R3 方案 (a)：沿当前模块的 `typeAliases` 展开表层 `TypeExpr` 别名，供 `core/arena_access.ts` 回调注入 */
export function expandSurfaceTypeAlias(
  t: TypeExpr | null,
  typeAliases: ReadonlyMap<string, TypeAliasDecl> = EMPTY_TYPE_ALIASES,
  seenAliases: Set<string> = new Set(),
): TypeExpr | null {
  if (t === null) return null;
  if (t.kind !== "TypeName") return t;
  const name = nomName(t);
  const alias = typeAliases.get(name);
  if (alias === undefined || alias.targets.length !== 1 || seenAliases.has(name)) return t;
  seenAliases.add(name);
  const args = lastTypeArgs(t);
  const tps = alias.typeParams;
  const env = new Map<string, TypeExpr>();
  tps.forEach((tp, i) => {
    if (args[i] !== undefined) env.set(tp.name, args[i]!);
  });
  const expanded = expandSurfaceTypeAlias(substSurfaceType(alias.targets[0]!, env), typeAliases, seenAliases);
  seenAliases.delete(name);
  return expanded;
}

function buildBcExprNode(bctx: BorrowCfgBuildCtx, e: Expr): BcExpr {
  switch (e.kind) {
    case "LiteralExpr":
      return { kind: "literal", lit: e.litKind, span: e.span };
    case "InterpStringExpr": {
      const isTempStr =
        e.slots.length > 0 &&
        e.ty !== undefined &&
        e.ty.kind === "TypeName" &&
        nomName(e.ty) === "str";
      return {
        kind: "interp",
        slots: e.slots.map((s) => buildBcExpr(bctx, s)),
        isTempStr,
        span: e.span,
      };
    }
    case "NullExpr":
      return { kind: "literal", lit: "null", span: e.span };
    case "ResultExpr":
      return { kind: "literal", lit: "other", span: e.span };
    case "IdentExpr":
      if (e.declKey !== undefined && bctx.declIdx !== null && bctx.declIdx.statics.has(unameOfKey(e.declKey))) {
        return { kind: "ident", name: e.declKey, span: e.span };
      }
      return { kind: "ident", name: e.name, span: e.span };
    case "SelfExpr":
      return { kind: "self", span: e.span };
    case "ErrorExpr":
      return opaque(e.span);
    case "OwnExpr":
      return { kind: "own", inner: buildBcExpr(bctx, e.inner), span: e.span };
    case "UnaryExpr":
      if (e.op === "-" || e.op === "~") {
        return { kind: "seq", exprs: [buildBcExpr(bctx, e.operand)], op: e.op, span: e.span };
      }
      // P-28：显式顶层解引用是位置投影，单列节点（`!` 仍透明）
      if (e.op === "*") return { kind: "deref", inner: buildBcExpr(bctx, e.operand), span: e.span };
      return buildBcExpr(bctx, e.operand);
    case "AwaitExpr":
      return { kind: "unwrap", inner: buildBcExpr(bctx, e.inner), await: true, span: e.span };
    case "OldExpr":
      return buildBcExpr(bctx, e.inner);
    case "PropagateExpr":
      return { kind: "unwrap", inner: buildBcExpr(bctx, e.inner), span: e.span };
    case "CastExpr":
      return buildBcExpr(bctx, e.target);
    case "TypeQueryExpr":
      return { kind: "literal", lit: "int", span: e.span };
    case "OptChainExpr":
      return { kind: "field", target: buildBcExpr(bctx, e.target), name: e.name, optional: true, span: e.span };
    case "FieldExpr": {
      // 台账 D245 ② 返工 F1（设计卡 FC-7）：模块限定静态（如 pkga.T_DOC / pkga.T_DOC.inc）按声明身份还原为静态根与字段/方法投影，不压成 opaque
      const ref = bctx.chainRefs.get(e);
      if (ref !== undefined && ref.member.kind === "static") {
        if (ref.rest.length === 0) {
          return { kind: "ident", name: declKeyOf(ref.member.modKey, ref.member.name), span: e.span };
        }
        return { kind: "field", target: buildBcExpr(bctx, e.target), name: e.name, optional: false, span: e.span };
      }
      // 名字解析判定为模块成员 / 变体 / 关联成员 / 值声明 / 外部路径的点分链去糖为 opaque 引用
      // （与原 PathExpr 一致），只有字段链才是对值根的字段访问（路径提案 §3.3）
      if (isOpaquePath(bctx, e)) return opaque(e.span, opaquePath(bctx, e));
      return { kind: "field", target: buildBcExpr(bctx, e.target), name: e.name, optional: false, span: e.span };
    }
    case "IndexExpr":
      return { kind: "index", target: buildBcExpr(bctx, e.target), index: buildBcExpr(bctx, e.index), span: e.span };
    case "BinaryExpr": {
      const left = buildBcExpr(bctx, e.left);
      // `x ?? return/break/continue`：失败边在检查器里单独走一遍再还原。
      if (e.op === "??" && e.right.kind === "DivergeExpr") {
        return {
          kind: "coalesce",
          left,
          form: e.right.form,
          value: e.right.form === "return" && e.right.value !== null ? buildBcExpr(bctx, e.right.value) : null,
          label: e.right.label,
          span: e.span,
        };
      }
      const right = buildBcExpr(bctx, e.right);
      // && / || 收成 branch：右臂只在条件满足时求值，复用 branch 的路径汇合。
      if (e.op === "&&") return andBranch(bctx, e.left, left, right, e.span);
      if (e.op === "||") {
        return { kind: "branch", cond: left, arms: [[], [exprStmt(right)]], fallthrough: false, span: e.span };
      }
      if (e.op === ".." || e.op === "..=") {
        return {
          kind: "struct",
          typeName: e.op === ".." ? "Range" : "RangeInclusive",
          fields: [left, right],
          span: e.span,
        };
      }
      return { kind: "seq", exprs: [left, right], op: e.op, span: e.span };
    }
    case "IsTestExpr": {
      // 台账 D159（core/02 §4.3）：走到这里的 is 都在没有作用域的位置（if / while / guard 语句条件的根与 && 链由 buildCondBcExpr 直接处理，不经这里）；
      // 带 own 绑定的，own 只会消费被测值，检查器报 E0211
      const ps: ProducedBind[] = [];
      patternBinds(bctx, e.pattern, [], ps, e.target.ty ?? null);
      const first = ps.find((b) => b.borrow === "consume");
      if (first !== undefined) return { kind: "unscopedOwn", inner: buildBcExpr(bctx, e.target), span: first.span };
      // 台账 D200：值位置的 `is` 取 bool 值，对被测值只做只读借用——带 op 的 seq 就是“算符操作数只读求值”（与二元算符同口径），
      // 不能返回被测值本身：`val b = e is …` 会把 e 当初始化器，UniqueMove 被当成隐式复制（E0211）
      return { kind: "seq", exprs: [buildBcExpr(bctx, e.target)], op: "is", span: e.span };
    }
    case "TupleExpr":
      return seq(e.span, e.items.map((x) => buildBcExpr(bctx, x)));
    case "ArrayLitExpr":
      return {
        kind: "arrlit",
        len: null,
        elem: null,
        fill: null,
        items: e.items.map((x) => buildBcExpr(bctx, x)),
        span: e.span,
      };
    case "CallExpr": {
      const implId = e.inst?.call?.implId;
      // S5d（台账 D11）：管道去糖后就是普通调用（next/00 §8.1），只记左端下标供 `mut` 合成
      return {
        kind: "call",
        callee: buildBcExpr(bctx, e.callee),
        args: e.args.map(
          (a): BcArg => ({ mode: a.mode, expr: buildBcExpr(bctx, a.value), span: a.span }),
        ),
        ...(e.pipe !== undefined ? { pipeAt: e.pipe.leftIndex } : {}),
        span: e.span,
        ...(implId !== undefined ? { implId } : {}),
      };
    }
    case "ConstructExpr": {
      if (e.head.kind === "RecordHead" && e.init.kind === "FieldInits") {
        const hv = variantPathOf(e.head.type);
        const isVariant = hv.owner !== null && bctx.enumNames.has(hv.owner);
        const tn = isVariant ? hv.owner! : nomName(e.head.type);
        const typeArgs = ctorTypeArgs(bctx, e);
        return {
          kind: "struct",
          typeName: tn,
          fields: fieldExprs(bctx, e.init.items),
          span: e.span,
          ...(typeArgs !== undefined ? { typeArgs } : {}),
        };
      }
      if (e.head.kind === "ArrayHead") {
        // S2.1b-2 N1：`[n]T { … }` 数组构造保型到 Core，定型为 array<elem>
        return {
          kind: "arrlit",
          len: buildBcExpr(bctx, e.head.len),
          elem: coreType(bctx, e.head.elem) ?? { kind: "unknown" },
          fill: e.init.kind === "FillInit" ? buildBcExpr(bctx, e.init.value) : null,
          items: e.init.kind === "FillInit" ? [] : initExprs(bctx, e.init),
          span: e.span,
        };
      }
      return seq(e.span, initExprs(bctx, e.init));
    }
    case "NewExpr": {
      const op = e.operand;
      // new heap 记录构造：沿用分配节点（原 heap T{...}）；其余为操作数求值（own 照常移交）
      if (e.head.ctor === "heap" && op.kind === "ConstructExpr" && op.head.kind === "RecordHead" && op.init.kind === "FieldInits") {
        const typeArgs = ctorTypeArgs(bctx, op);
        return {
          kind: "alloc",
          typeName: nomName(op.head.type),
          fields: fieldExprs(bctx, op.init.items),
          span: e.span,
          ...(typeArgs !== undefined ? { typeArgs } : {}),
        };
      }
      // S2.1：`new stack [n]T { fill: v }` 脱糖为帧栈分配节点（len / fill 求值次序同规范 §2.5）
      if (e.head.ctor === "stack" && op.kind === "ConstructExpr" && op.head.kind === "ArrayHead" && op.init.kind === "FillInit") {
        return {
          kind: "stackalloc",
          len: buildBcExpr(bctx, op.head.len),
          fill: buildBcExpr(bctx, op.init.value),
          elem: coreType(bctx, op.head.elem) ?? { kind: "unknown" },
          span: e.span,
        };
      }
      // 复验 Minor1：`new stack` 的非合法操作数已被 E0309 拦截——脱糖为 opaque
      // （不可证值），避免操作数的 seq 再连带出 E0207 噪声
      if (e.head.ctor === "stack") return { kind: "opaque", path: null, span: e.span };
      const parts = [
        ...(e.head.ctor === "arena" && e.head.arena !== null ? [{ kind: "ident" as const, name: e.head.arena, span: e.head.span }] : []),
        ...e.options.map((o) => buildBcExpr(bctx, o.value)),
        buildBcExpr(bctx, op),
      ];
      // 非 heap/stack 类型头（gc / handle / arena 已放开；shared / raw 仍 deferred）不折叠单元素 seq：
      // 结果是该构造器的引用，不是操作数的值；避免退化为裸操作数导致漏查消费或借用语义。
      if (e.head.ctor !== "heap") return { kind: "seq", exprs: parts, span: e.span };
      // R5-B10：`new heap` 的操作数是消费位——即便无选项也不折叠单元素 seq，
      // 否则 `return new heap h` 退化为裸 `h` 被当合法移出，漏掉隐式移动检查（jrt 实为 rt.box 复制→DOUBLE_DROP）
      return { kind: "seq", exprs: parts, span: e.span };
    }
    case "IfExpr": {
      const { trueStmts, falseStmts } = isBindStmts(bctx, e.cond);
      const arms: BcStmt[][] = [[...trueStmts, ...armStmts(bctx, e.then)]];
      if (e.elseBranch !== null) arms.push([...falseStmts, ...armStmts(bctx, e.elseBranch)]);
      return { kind: "branch", cond: buildCondBcExpr(bctx, e.cond), arms, fallthrough: e.elseBranch === null, span: e.span };
    }
    case "MatchExpr": {
      const scrut = buildBcExpr(bctx, e.scrutinee);
      return {
        kind: "branch",
        fallthrough: false,
        cond: scrut,
        arms: e.arms.map((arm) => {
          const binds: ProducedBind[] = [];
          patternBinds(bctx, arm.pattern, [], binds, e.scrutinee.ty ?? null);
          const head: BcStmt[] = patternBindStmts(bctx, binds, scrut, arm.pattern.span, false);
          const body = armStmts(bctx, arm.body);
          if (arm.guard === null) return [...head, ...body];
          const guardStmt: BcStmt = { kind: "expr", expr: buildBcExpr(bctx, arm.guard), span: arm.guard.span };
          // 台账 D156（core/02 §4.3）：带 own 绑定的臂，守卫求值期间 own 绑定是只读借用，选中该臂之后才移出（被匹配值这时才整体置 Moved）
          if (binds.some((b) => b.borrow === "consume")) {
            // 借用阶段放进自己的块：块出口借用结束，之后的 own 移出才不与它冲突
            const guardBlock: BcStmt = { kind: "block", stmts: [...binds.map((b) => bindStmt(bctx, { ...b, borrow: "borrow", ...(b.borrow === "consume" ? { deferredOwn: true } : {}) }, scrut)), guardStmt], span: arm.guard.span };
            return [guardBlock, ...head, ...body];
          }
          return [...head, guardStmt, ...body];
        }),
        span: e.span,
      };
    }
    case "CatchExpr": {
      const body = armStmts(bctx, e.body);
      if (e.binder !== null) {
        // catch 绑定持有错误值（owning 绑定，非借用）
        body.unshift({
          kind: "bind",
          name: e.binder,
          mutable: false,
          consuming: false,
          borrow: null,
          host: null,
          sel: null,
          ty: toCoreType(e.binderTy ?? null, bctx),
          init: opaque(e.span),
          dropSrc: { ty: e.binderTy ?? null, sel: [] },
          span: e.span,
        });
      }
      return {
        kind: "branch",
        cond: buildBcExpr(bctx, e.inner),
        arms: [body],
        fallthrough: true,
        valueFromCond: true,
        span: e.span,
      };
    }
    case "ClosureExpr": {
      const captures = e.captures.map((c) => {
        const ref = c.init === null ? bctx.chainRefs.get(c) : undefined;
        const srcName =
          ref !== undefined && ref.member.kind === "static"
            ? declKeyOf(ref.member.modKey, ref.member.name)
            : undefined;
        return {
          name: c.name,
          ...(srcName !== undefined ? { srcName } : {}),
          mode: c.mode,
          init: c.init !== null ? buildBcExpr(bctx, c.init) : null,
          span: c.span,
        };
      });
      const params: BcParam[] = e.params.map((p) => ({
        name: p.name,
        isSelf: p.isSelf,
        mode: p.mode,
        ty: coreType(bctx, p.type),
        srcTy: p.type,
        span: p.span,
      }));
      const cbody = armStmts(bctx, e.body);
      // S2.1b-2 O3：尾表达式脱糖为 `return e`，逃逸检查与显式 return 同口径
      // （箭头 `=> e` 与块尾值同规则：块尾 expr 语句改写为 return 语句）
      const clast = cbody[cbody.length - 1];
      if (clast !== undefined && clast.kind === "expr") {
        cbody[cbody.length - 1] = { kind: "return", value: clast.expr, span: clast.span };
      } else if (clast !== undefined && clast.kind === "block") {
        const inner = clast.stmts as BcStmt[];
        const l2 = inner[inner.length - 1];
        if (l2 !== undefined && l2.kind === "expr") {
          inner[inner.length - 1] = { kind: "return", value: l2.expr, span: l2.span };
        }
      }
      return {
        kind: "closure",
        captures,
        params,
        ret: coreType(bctx, e.ret !== null ? e.ret.type : null),
        body: cbody,
        span: e.span,
      };
    }
    case "SpinExpr": {
      if (e.form === "if" && e.cond !== null) {
        const ref = extractSpinPredRefinements(e.cond);
        const toRec = (m: Readonly<Record<string, readonly string[]>>): Readonly<Record<string, readonly string[]>> | null =>
          Object.keys(m).length === 0 ? null : m;
        const arms: BcStmt[][] = [armStmts(bctx, e.then)];
        const spinRefinements: (Readonly<Record<string, readonly string[]>> | null)[] = [toRec(ref.whenTrue)];
        if (e.elseBranch !== null) {
          arms.push(
            e.elseBranch.kind === "Block"
              ? armStmts(bctx, e.elseBranch)
              : [{ kind: "expr", expr: buildBcExpr(bctx, e.elseBranch), span: e.elseBranch.span }],
          );
          spinRefinements.push(toRec(ref.whenFalse));
        }
        // 泛型谓词条件不含运行期值读取或移交，用字面量占位避免把类型形参 T 当作局部绑定查找
        const cond: BcExpr = { kind: "literal", lit: "other", span: e.cond.span };
        return { kind: "branch", cond, arms, fallthrough: e.elseBranch === null, spinRefinements, span: e.span };
      }
      const arms: BcStmt[][] = [armStmts(bctx, e.then)];
      if (e.elseBranch !== null) {
        arms.push(
          e.elseBranch.kind === "Block"
            ? armStmts(bctx, e.elseBranch)
            : [{ kind: "expr", expr: buildBcExpr(bctx, e.elseBranch), span: e.elseBranch.span }],
        );
      }
      const cond = e.cond !== null ? buildBcExpr(bctx, e.cond) : { kind: "literal" as const, lit: "other" as const, span: e.span };
      return { kind: "branch", cond, arms, fallthrough: e.elseBranch === null, span: e.span };
    }
    case "ConstBlockExpr": {
      return { kind: "const_block", body: armStmts(bctx, e.body), span: e.span };
    }
    default:
      return opaque(e.span);
  }
}

function desugarBlock(bctx: BorrowCfgBuildCtx, b: Block): Extract<BcStmt, { kind: "block" }> {
  const stmts: BcStmt[] = [];
  for (const s of b.stmts) stmts.push(...desugarStmt(bctx, s));
  if (b.tail !== null) stmts.push({ kind: "expr", expr: buildBcExpr(bctx, b.tail), span: b.tail.span });
  return { kind: "block", stmts, span: b.span };
}

function desugarStmt(bctx: BorrowCfgBuildCtx, s: Stmt): BcStmt[] {
  switch (s.kind) {
    case "AnnotatedStmt":
      return desugarStmt(bctx, s.stmt);
    case "ValStmt": {
      const init = buildBcExpr(bctx, s.value);
      if (s.pattern.kind === "PatternBinding") {
        return [
          {
            kind: "bind",
            name: s.pattern.name,
            mutable: false,
            consuming: s.pattern.mode === "own",
            borrow: null,
            host: null,
            sel: null,
            ty: coreType(bctx, s.typeAnn),
            init,
            srcStmt: s,
            span: s.span,
          },
        ];
      }
      // 解构绑定（`val (a, b) = pair` / `val H { own v, n } = h`）：复用单一绑定产生点 patternBindStmts（关 D165/D276/D167）
      const binds: ProducedBind[] = [];
      patternBinds(bctx, s.pattern, [], binds, s.value.ty ?? null);
      if (binds.length === 0) return [{ kind: "expr", expr: init, produced: true, span: s.span }];
      return patternBindStmts(bctx, binds, init, s.span, true);
    }
    case "VarStmt":
      return [
        {
          kind: "bind",
          name: s.name,
          mutable: true,
          consuming: false,
          borrow: null,
          host: null,
          sel: null,
          ty: coreType(bctx, s.typeAnn),
          init: buildBcExpr(bctx, s.value),
          srcStmt: s,
          span: s.span,
        },
      ];
    case "AssignStmt": {
      const ref = bctx.chainRefs.get(s.target);
      let assignBase = s.target.base;
      let rawPath = s.target.path;
      if (ref !== undefined && ref.member.kind === "static") {
        let leadFields = 0;
        while (leadFields < s.target.path.length && s.target.path[leadFields]!.kind === "field") leadFields++;
        const consumed = Math.max(0, leadFields - ref.rest.length);
        assignBase = declKeyOf(ref.member.modKey, ref.member.name);
        rawPath = s.target.path.slice(consumed);
      }
      const fields: string[] = [];
      const indexes: BcExpr[] = [];
      let indexed = false;
      let throughDeref = false;
      // 位置调用前缀（core/02 §3.5）：第一个 PlaceCall 之前的路径是调用的接收者，之后的段是 guard 覆盖位置内的写入路径
      let recv: BcExpr | null = null;
      const path: ({ kind: "field"; name: string } | { kind: "index" })[] = [];
      const afterPath: ({ kind: "field"; name: string } | { kind: "index" })[] = [];
      let recvExpr: BcExpr = assignBase === "self"
        ? { kind: "self", span: s.span }
        : { kind: "ident", name: assignBase, span: s.span };
      for (const seg of rawPath) {
        if (seg.kind === "deref") {
          // P-28：`*` 在路径上透明（`p.f` 本就穿透 heap 壳 / guard）；只记“写穿”，让 checkAssign 不把 `*p = v` 当作重绑 p
          throughDeref = true;
          if (recv === null) recvExpr = { kind: "deref", inner: recvExpr, span: s.span };
        } else if (seg.kind === "PlaceCall") {
          if (recv === null) {
            recv = recvExpr;
            indexed = false;
            indexes.length = 0;
          }
        } else if (seg.kind === "field") {
          if (recv === null) {
            fields.push(seg.name);
            path.push({ kind: "field", name: seg.name });
            recvExpr = { kind: "field", target: recvExpr, name: seg.name, optional: false, span: s.span };
          } else {
            afterPath.push({ kind: "field", name: seg.name });
          }
        } else {
          const ix = buildBcExpr(bctx, seg.index);
          if (recv === null) {
            recvExpr = { kind: "index", target: recvExpr, index: ix, span: s.span };
            path.push({ kind: "index" });
          } else {
            afterPath.push({ kind: "index" });
          }
          indexed = true;
          indexes.push(ix);
        }
      }
      return [
        {
          kind: "assign",
          base: assignBase,
          fields,
          indexed,
          indexes,
          op: s.op,
          value: buildBcExpr(bctx, s.value),
          ...(recv !== null ? { placeCall: { recv, afterPath } } : {}),
          path,
          ...(throughDeref ? { deref: true } : {}),
          span: s.span,
        },
      ];
    }
    case "ReturnStmt":
      return [
        {
          kind: "return",
          value: s.value !== null ? buildBcExpr(bctx, s.value) : null,
          span: s.span,
        },
      ];
    case "RaiseStmt":
      return [{ kind: "raise", value: buildBcExpr(bctx, s.value), span: s.span }];
    case "DropStmt":
      // drop x ≡ 提前执行作用域出口动作：按 own 消费处理，σ → Moved，出口不再析构（drop 提案 §1）
      return [{ kind: "expr", expr: { kind: "own", inner: buildBcExpr(bctx, s.target), drop: true, span: s.span }, span: s.span }];
    case "YieldStmt":
      return [{ kind: "yield", value: buildBcExpr(bctx, s.value), span: s.span }];
    case "ExprStmt":
      return [{ kind: "expr", expr: buildBcExpr(bctx, s.expr), span: s.span }];
    case "GuardStmt": {
      const { trueStmts } = isBindStmts(bctx, s.cond);
      return [
        {
          kind: "expr",
          expr: {
            kind: "branch",
            cond: buildCondBcExpr(bctx, s.cond),
            arms: [[desugarBlock(bctx, s.elseBlock)]],
            fallthrough: true,
            span: s.span,
          },
          span: s.span,
        },
        ...trueStmts.map((st) => (st.kind === "bind" ? { ...st, outlivesStmt: true as const } : st)),
      ];
    }
    case "WhileStmt": {
      const { trueStmts } = isBindStmts(bctx, s.cond);
      const inner = desugarBlock(bctx, s.body);
      return [
        {
          kind: "expr",
          expr: {
            kind: "loop",
            cond: buildCondBcExpr(bctx, s.cond),
            body: [{ kind: "block", stmts: [...trueStmts, ...inner.stmts], span: inner.span }],
            label: s.label,
            iter: null,
            span: s.span,
          },
          span: s.span,
        },
      ];
    }
    case "ForStmt": {
      const meta = s.iterFn;
      const isUserIter = meta !== undefined && (meta.kind === "user_free" || meta.kind === "user_method");
      const isExplicitCall = meta !== undefined && meta.implicit !== true && s.iter.kind === "CallExpr";
      const isUserFreeCall = isExplicitCall && meta.kind === "user_free";
      const isMethodCall = isExplicitCall && !isUserFreeCall && s.iter.callee.kind === "FieldExpr";
      // B-α / P-23b v1.2：显式方法 iter fn 调用将宿主归一化为接收者；隐式协议与内建借用保留 s.iter；自由 iter fn 附加实参入 iterArgs
      let iterSrc: Expr | null = s.iter;
      let iterArgs: BcExpr[] = [];
      if (isMethodCall) {
        const call = s.iter as Extract<Expr, { kind: "CallExpr" }>;
        iterSrc = (call.callee as Extract<Expr, { kind: "FieldExpr" }>).target;
        iterArgs = call.args.map((a) => buildBcExpr(bctx, a.value));
      } else if (isUserFreeCall) {
        const call = s.iter as Extract<Expr, { kind: "CallExpr" }>;
        iterSrc = null;
        iterArgs = call.args.map((a) => buildBcExpr(bctx, a.value));
      }
      const iterExpr: BcExpr = iterSrc !== null ? buildBcExpr(bctx, iterSrc) : opaque(s.iter.span);
      // 查目标用户 iter fn 的 FlowImpl 键与非 self 形参名表，供 YieldOrigin 映射
      let iterFlowKey: string | undefined = undefined;
      let iterParamNames: string[] = [];
      if (isUserIter && meta !== undefined) {
        if (meta.kind === "user_free") {
          const fnDecl =
            (meta.declKey !== undefined ? bctx.declIdx?.fns.get(meta.declKey) : undefined) ??
            (meta.methodName !== undefined ? bctx.declIdx?.fns.get(meta.methodName) : undefined);
          iterFlowKey = meta.declKey ?? meta.methodName;
          if (fnDecl !== undefined) iterParamNames = fnDecl.params.map((p) => p.name);
        } else if (meta.kind === "user_method") {
          const mname = meta.methodName ?? "";
          const provs = bctx.declIdx?.memberAll.get(mname) ?? [];
          const hit =
            provs.find((pr) => meta.implId !== undefined && `${pr.entity.id}` === meta.implId) ??
            provs.find((pr) => pr.entity.trait === null && meta.ownerKey !== undefined && pr.entity.head === meta.ownerKey && pr.fn.isIter);
          if (hit !== undefined) {
            iterParamNames = hit.fn.params.filter((p) => !p.isSelf).map((p) => p.name);
          }
          iterFlowKey =
            meta.implId !== undefined && mname !== ""
              ? `${meta.implId}#${mname}`
              : meta.ownerKey !== undefined && mname !== ""
                ? `${meta.ownerKey}.${mname}`
                : undefined;
        }
      }
      const iterYield = isUserIter
        ? {
            ...(iterFlowKey !== undefined ? { flowKey: iterFlowKey } : {}),
            recv: iterSrc !== null ? iterExpr : null,
            args: iterArgs,
            consuming: meta?.consuming === true,
            paramNames: iterParamNames,
          }
        : undefined;
      const binds: BcStmt[] = [];
      const isRange = s.iter.kind === "BinaryExpr" && (s.iter.op === ".." || s.iter.op === "..=");
      if (s.itemPattern !== null) {
        // P-29 FC-10 / P39-2：for 元组模式遍历（借用遍历各分量按 elem + tupleIndex 借用；for own 消费遍历全部叶绑定为 consume）
        const pbinds: ProducedBind[] = [];
        patternBinds(bctx, s.itemPattern, [{ kind: "elem" }], pbinds);
        const forceConsume = s.itemMode === "own";
        for (const b of pbinds) {
          const stBind = bindStmt(bctx, forceConsume ? { ...b, borrow: "consume" } : b, iterExpr, false, s.itemType ?? s.itemTy ?? null);
          binds.push(iterYield !== undefined && stBind.kind === "bind" ? { ...stBind, iterYield } : stBind);
        }
      } else if (isRange && s.item !== null) {
        // 区间迭代：下标为 i64 按值绑定（非借用）
        binds.push({
          kind: "bind",
          name: s.item,
          mutable: false,
          consuming: false,
          borrow: null,
          host: null,
          sel: null,
          ty: { kind: "name", name: "i64", args: [] },
          init: opaque(s.span),
          span: s.span,
        });
      } else if (s.second === null && s.item !== null) {
        binds.push({
          kind: "bind",
          name: s.item,
          mutable: false,
          consuming: false,
          borrow: s.itemMode === "own" ? "consume" : "borrow",
          host: iterExpr,
          sel: [{ kind: "elem" }],
          ty: coreType(bctx, s.itemType) ?? toCoreType(s.itemTy ?? null, bctx),
          init: opaque(s.span),
          dropSrc: { ty: s.itemType ?? s.itemTy ?? null, sel: [] },
          ...(iterYield !== undefined ? { iterYield } : {}),
          span: s.span,
        });
      } else if (s.item !== null && s.second !== null) {
        // 内建 enumerate() 第一绑定恒为 isize 下标（borrow: null）；用户二元 iter fn 第一绑定同样为借出元素（支持视图/UniqueMove）
        const firstIsUserElem = isUserIter && meta?.binary === true;
        binds.push({
          kind: "bind",
          name: s.item,
          mutable: false,
          consuming: false,
          borrow: firstIsUserElem ? "borrow" : null,
          host: firstIsUserElem ? iterExpr : null,
          sel: firstIsUserElem ? [{ kind: "elem" }] : null,
          ty: coreType(bctx, s.itemType) ?? toCoreType(s.itemTy ?? null, bctx) ?? { kind: "name", name: "i64", args: [] },
          init: opaque(s.span),
          ...(firstIsUserElem ? { dropSrc: { ty: s.itemType ?? s.itemTy ?? null, sel: [] } } : {}),
          ...(firstIsUserElem && iterYield !== undefined ? { iterYield } : {}),
          span: s.span,
        });
        binds.push({
          kind: "bind",
          name: s.second,
          mutable: false,
          consuming: false,
          borrow: s.secondMode === "own" ? "consume" : "borrow",
          host: iterExpr,
          sel: [{ kind: "elem" }],
          ty: coreType(bctx, s.secondType) ?? toCoreType(s.secondTy ?? null, bctx),
          init: opaque(s.span),
          dropSrc: { ty: s.secondType ?? s.secondTy ?? null, sel: [] },
          ...(iterYield !== undefined ? { iterYield } : {}),
          span: s.span,
        });
      }
      const inner = desugarBlock(bctx, s.body);
      return [
        {
          kind: "expr",
          expr: {
            kind: "loop",
            cond:
              iterSrc === null
                ? null
                : s.iterMode === "own"
                  ? { kind: "own", inner: iterExpr, span: s.iter.span }
                  : iterExpr,
            body: [{ kind: "block", stmts: [...binds, ...inner.stmts], span: inner.span }],
            label: s.label,
            iter: iterExpr,
            ...(iterArgs.length > 0 ? { iterArgs } : {}),
            ...(iterFlowKey !== undefined ? { iterFlowKey } : {}),
            ...(isUserIter ? { isUserIter: true } : {}),
            ...(meta?.consuming === true ? { iterConsuming: true } : {}),
            span: s.span,
          },
          span: s.span,
        },
      ];
    }
    case "MaskStmt":
    case "UncheckStmt":
      // 词法块（next/00 §2.2 第 5 条“透明块”）：块内的移交、drop、break / continue、return 都对外层生效（台账 D111）
      return [desugarBlock(bctx, s.body)];
    case "RcheckStmt":
      return [{ kind: "fence", names: s.names, body: desugarBlock(bctx, s.body).stmts, span: s.span }];
    case "BreakStmt":
      return [{ kind: "break", label: s.label, span: s.span }];
    case "ContinueStmt":
      return [{ kind: "continue", label: s.label, span: s.span }];
    default:
      return [];
  }
}

function structInfo(bctx: BorrowCfgBuildCtx, d: StructDecl, uname: string = d.name): StructInfo {
  return {
    name: uname,
    typeParams: d.typeParams.map((tp) => tp.name),
    fields: d.members
      .filter((m) => m.kind === "FieldDecl")
      .map((m) => ({ name: m.name, ty: coreType(bctx, m.type) ?? unknown() })),
  };
}

/** 变体表：tuple 负载逐个类型，record 负载取字段类型并记录字段名 */
function variantInfos(bctx: BorrowCfgBuildCtx, d: EnumDecl | ErrorDecl): VariantInfo[] {
  return d.variants.map((v) => {
    if (v.tuplePayload !== null) {
      return { name: v.name, payload: v.tuplePayload.map((t) => coreType(bctx, t) ?? unknown()), fieldNames: null };
    }
    if (v.recordPayload !== null) {
      return {
        name: v.name,
        payload: v.recordPayload.map((f) => coreType(bctx, f.type) ?? unknown()),
        fieldNames: v.recordPayload.map((f) => f.name),
      };
    }
    return { name: v.name, payload: [], fieldNames: null };
  });
}

/** impl 目标模式（P-24 + D396 方案 A1）：经唯一入口 resolveImplTargetType 展开别名后的完整核心类型 */
function implTarget(bctx: BorrowCfgBuildCtx, d: ImplDecl): CoreType {
  const t = resolveImplTargetType(d, bctx.typeAliases);
  const tpNames = d.typeParams.length > 0 ? new Set(d.typeParams.map((tp) => tp.name)) : undefined;
  return coreType(bctx, t, new Set(), tpNames) ?? unknown();
}

/** 方法/算符分桶键（与 types.ts receiverKey 同口径；不能按头归一的形态进 "*" 桶） */
function implBucket(t: CoreType): string {
  switch (t.kind) {
    case "name": return t.name;
    case "slice": return t.mutable === true ? "mut []T" : "[]T";
    case "array": return "[N]T";
    case "closure": return "fn";
    case "nullable": case "star": return implBucket(t.inner);
    default: return "*";
  }
}

/** 结构性 impl 标识：`${trait ?? ""}|${serialize(target)}`（E0317 判重后唯一） */
function serCore(t: CoreType): string {
  switch (t.kind) {
    case "name": return t.args.length === 0 ? t.name : `${t.name}<${t.args.map(serCore).join(",")}>`;
    case "star": return `*${serCore(t.inner)}`;
    case "nullable": return `${serCore(t.inner)}?`;
    case "slice": return `${t.mutable === true ? "mut " : ""}[]${serCore(t.elem)}`;
    case "array": return `[${t.len ?? "_"}]${serCore(t.elem)}`;
    case "tuple": return `(${t.items.map(serCore).join(",")})`;
    case "closure": return `fn(${t.params.map(serCore).join(",")})->${t.ret !== null ? serCore(t.ret) : "void"}`;
    case "const": return `#${t.value}`;
    case "unknown": return "?";
  }
}

function implOwner(bctx: BorrowCfgBuildCtx, d: ImplDecl): string | null {
  return typeNameOf(resolveImplTargetType(d, bctx.typeAliases));
}

interface SigTables {
  readonly sigs: Map<string, FnSig>;
  readonly methodSigs: Map<string, MethodSig[]>;
  readonly operators: Map<string, MethodSig[]>;
  readonly userDrop: Map<string, MethodSig[]>;
}

function pushBucket(m: Map<string, MethodSig[]>, key: string, ms: MethodSig): void {
  let l = m.get(key);
  if (l === undefined) { l = []; m.set(key, l); }
  l.push(ms);
}

/** 第 1 遍：登记签名与 drop（不看函数体）；implCtx 非空=该成员属某 impl 实体 */
function registerSig(
  bctx: BorrowCfgBuildCtx, fn: FnDecl,
  owner: string | null,
  selfTy: CoreType | null,
  implCtx: { readonly implId: string; readonly target: CoreType; readonly implTps: readonly string[]; readonly modKey?: string } | null,
  viaDefault: boolean,
  tab: SigTables,
  freeKey: string | null = null,
  host: DropHost | null = null,
  /** impl 方法实现的 trait 成员（台账 D192：算符属性随 trait 声明，由 `core/operator_attr.ts` 一处读） */
  traitMember: FnDecl | null = null,
  ownerTypeParams: readonly TypeParam[] = [],
  selfAst: TypeExpr | null = null,
  selfTraitKey: string | null = null,
  modPkgId?: string,
): void {
  const prevAlias = bctx.selfAlias;
  bctx.selfAlias = selfTy !== null ? { core: selfTy, ast: selfAst, traitKey: selfTraitKey } : null;
  try {
    const params: BcParam[] = fn.params.map((p) => ({
      name: p.name,
      isSelf: p.isSelf,
      mode: p.mode,
      ty: p.isSelf && selfTy !== null ? selfTy : coreType(bctx, p.type),
      srcTy: paramSrcTy(p, selfAst),
      span: p.span,
    }));
    const ret = coreType(bctx, fn.ret !== null ? fn.ret.type : null);
    const sig: FnSig = {
      typeParams: [...ownerTypeParams, ...fn.typeParams].filter((tp) => !tp.isConst).map((tp) => tp.name),
      params,
      ret,
      ...(fn.isAsync === true ? { isAsync: true } : {}),
    };
    if (implCtx !== null && owner !== null) {
      const ms: MethodSig = {
        implId: implCtx.implId,
        owner,
        member: fn.name,
        target: implCtx.target,
        implTps: implCtx.implTps,
        sig,
        viaDefault,
        ...(implCtx.modKey !== undefined ? { modKey: implCtx.modKey } : {}),
      };
      pushBucket(tab.methodSigs, `${owner}.${fn.name}`, ms);
      const opSym = operatorOf(fn, traitMember);
      if (opSym !== null) pushBucket(tab.operators, `${owner}.${opSym}.${params.length}`, ms);
      // 钩子认定只此一处（core/drop_hook.ts）：固有 impl 上的 `fn drop(own self) -> void`；trait 里的、`impl Trait for X` 里的、形状不对的都不算（E0228 在 decl_check 报）
      if (isDropHook(fn, host)) pushBucket(tab.userDrop, owner, ms);
      return;
    }
    const sigKey = owner !== null ? `${owner}.${fn.name}` : (freeKey ?? fn.name);
    const prevSig = tab.sigs.get(sigKey);
    const sinkKind = stdFmtSinkKindOf(fn, null, modPkgId) ?? prevSig?.stdFmtSink ?? null;
    const finalSig: FnSig = sinkKind !== null ? { ...sig, stdFmtSink: sinkKind } : sig;
    tab.sigs.set(sigKey, finalSig);
  } finally {
    bctx.selfAlias = prevAlias;
  }
}

/** 将 `expandTypeParamConstraints` / `expandAssocTypeBounds` 产出的展开结果规整为借用层规范约束列表（形参与关联类型共用） */
function expandedBoundsList(exp: ReturnType<typeof expandTypeParamConstraints>): string[] {
  const bs = [...new Set([...exp.traitKeys, ...exp.markerNames])];
  // P-23 §2.3 第 7 条 / P-32 / P-33：类型集界全部候选均为标量（TrivialCopy: NonView / Boxable）时，借用/所有权层按 TrivialCopy + NonView + Boxable 归类
  if (
    exp.rawUnionTypes !== null &&
    exp.rawUnionTypes.length > 0 &&
    exp.rawUnionTypes.every((c) => c.kind === "TypeName" && c.path.length === 1 && SCALARS.has(c.path[0]!))
  ) {
    if (!bs.includes("TrivialCopy")) bs.push("TrivialCopy");
    if (!bs.includes("NonView")) bs.push("NonView");
    if (!bs.includes("Boxable")) bs.push("Boxable");
  }
  return bs;
}

/** 形参的 Core 类型（D133 析构点用）：`self` 取 impl 目标；trait 默认体没有目标，取 `Self`（推导器按该 trait 的全部 impl 目标展开） */
function paramSrcTy(p: Param, selfAst: TypeExpr | null): TypeExpr | null {
  if (!p.isSelf) return p.type;
  return selfAst ?? p.type ?? { kind: "TypeName", path: ["Self"], segArgs: [[]], span: p.span };
}

/** 第 2 遍：脱糖函数体；implKey = impl 实体方法的 FlowImpl 键 */
function pushFn(bctx: BorrowCfgBuildCtx, fn: FnDecl, owner: string | null, selfTy: CoreType | null, ownerTypeParams: readonly TypeParam[], fns: BcFn[], boundCtx: BoundAliasContext, implKey: string | null = null, host: DropHost | null = null, traitSelfBounds?: readonly string[], selfAst: TypeExpr | null = null, selfTraitKey: string | null = null): void {
  if (fn.body === null) return;
  const prevAlias = bctx.selfAlias;
  bctx.selfAlias = selfTy !== null ? { core: selfTy, ast: selfAst, traitKey: selfTraitKey } : null;
  try {
    const params: BcParam[] = fn.params.map((p) => ({
      name: p.name,
      isSelf: p.isSelf,
      mode: p.mode,
      ty: p.isSelf && selfTy !== null ? selfTy : coreType(bctx, p.type),
      srcTy: paramSrcTy(p, selfAst),
      span: p.span,
    }));
    const isDrop = owner !== null && isDropHook(fn, host);
    const allTps = [...ownerTypeParams, ...fn.typeParams].filter((tp) => !tp.isConst);
    const typeParamBounds: Record<string, string[]> = {};
    for (const tp of allTps) {
      const bs = expandedBoundsList(expandTypeParamConstraints(tp, boundCtx));
      if (bs.length > 0) typeParamBounds[tp.name] = bs;
    }
    const typeParams = allTps.map((tp) => tp.name);
    if (traitSelfBounds !== undefined) {
      if (!typeParams.includes("Self")) typeParams.push("Self");
      typeParamBounds["Self"] = [...traitSelfBounds];
    }
    const iterConsuming = fn.isIter === true && fn.params.some((p) => p.isSelf && p.mode === "own");
    const iterBinary =
      fn.isIter === true &&
      !iterConsuming &&
      fn.ret !== null &&
      fn.ret.type.kind === "TypeTuple" &&
      fn.ret.type.items.length === 2;
    fns.push({
      name: fn.name,
      owner,
      implKey,
      isDrop,
      ...(fn.isIter === true ? { isIter: true, iterConsuming, iterBinary } : {}),
      safe: fn.attrs.some((a) => a.name === "safe" && a.args.length === 1 && a.args[0]?.kind === "string" && a.args[0].text.length > 2),
      typeParams,
      typeParamBounds,
      params,
      ret: coreType(bctx, fn.ret !== null ? fn.ret.type : null),
      body: desugarBlock(bctx, fn.body),
      srcBody: fn.body,
      span: fn.span,
    });
  } finally {
    bctx.selfAlias = prevAlias;
  }
}

/**
 * @param opaque 名字解析判定为非字段链的点分路径节点（resolver 输出）；desugar 期间生效
 * @param externalDecls 同干 .jni 蓝图与跨模块导入的声明 AST（仅参与第 1 遍类型/签名收集，不脱糖其函数体）
 */
export function buildBorrowCfg(
  file: ModuleFile,
  opaque: ReadonlySet<object> = new Set(),
  externalDecls: readonly ModuleFile[] = [],
  declRefs: ReadonlyMap<object, DeclRef> = new Map(),
  nameFiles?: readonly ModuleFile[],
  pkgLabels?: ReadonlyMap<string, string>,
  sharedDeclIdx?: DeclIndex,
  implFilter?: ImplVisibilityFilter,
  providerTable?: ImplProviderTable,
): BcModule {
  const bctx: BorrowCfgBuildCtx = {
    opaquePaths: opaque,
    chainRefs: declRefs,
    enumNames: new Set(),
    selfAlias: null,
    typeAliases: new Map(),
    // 复用 decl_check/decl_index.ts 单源声明索引（含 assocCands 与 providerTable）；独立单测未传入时经同一 buildIndex 构造
    declIdx: sharedDeclIdx ?? buildIndex([file, ...externalDecls], pkgLabels, nameFiles, implFilter, 8, [], providerTable),
    // 窄化临时名按每次构造从 0 编号（S4 设计 §4.5）
    narrowSeq: 0,
  };
  // 类型表按声明的唯一名建（同名异源的类型各是一个条目，S2.1b-4 D56）；文件集与 decl_check 的索引相同则表相同。
  // 依赖模块的流摘要与被检单元用同一个文件集（`nameFiles`）建表，两处的唯一名一致，摘要的键才对得上（跨包同名函数 / 类型不串）
  installNameTable(nameFiles ?? [file, ...externalDecls], [], pkgLabels);
  const headKey = moduleKeyOf(file);
  const U = (mod: ModuleFile, name: string): string => unameOfKey(declKeyOfDecl(modKeyIn(mod, headKey), name));
  for (const mod of [...externalDecls, file]) {
    for (const item of mod.items) {
      if (item.kind === "TypeAliasDecl") bctx.typeAliases.set(U(mod, item.name), item);
    }
  }
  const structs = new Map<string, StructInfo>();
  const enums = new Map<string, EnumInfo>();
  const sigs = new Map<string, FnSig>();
  const methodSigs = new Map<string, MethodSig[]>();
  const operators = new Map<string, MethodSig[]>();
  const userDrop = new Map<string, MethodSig[]>();
  const tab: SigTables = { sigs, methodSigs, operators, userDrop };
  const fns: BcFn[] = [];
  // P-24：impl 实体表（trait impl 默认织入与固有覆盖判定用）
  const implDecls: { d: ImplDecl; owner: string; target: CoreType; implTps: string[]; implId: string; modKey: string }[] = [];
  const traitDecls = new Map<string, TraitDecl>();
  for (const mod of [...externalDecls, file]) {
    for (const item of mod.items) {
      if (item.kind === "TraitDecl" && !traitDecls.has(U(mod, item.name))) traitDecls.set(U(mod, item.name), item);
    }
  }
  const tParam: CoreType = { kind: "name", name: "T", args: [] };
  structs.set("Range", {
    name: "Range",
    typeParams: ["T"],
    fields: [{ name: "start", ty: tParam }, { name: "end", ty: tParam }],
  });
  structs.set("RangeInclusive", {
    name: "RangeInclusive",
    typeParams: ["T"],
    fields: [{ name: "start", ty: tParam }, { name: "end", ty: tParam }],
  });
  enums.set("Ordering", {
    name: "Ordering",
    typeParams: [],
    variants: [
      { name: "Less", payload: [], fieldNames: null },
      { name: "Equal", payload: [], fieldNames: null },
      { name: "Greater", payload: [], fieldNames: null },
    ],
  });
  bctx.enumNames.add("Ordering");
  enums.set("FaultCode", {
    name: "FaultCode",
    typeParams: [],
    variants: FAULT_CODE_VARIANTS.map((v) => ({ name: v, payload: [], fieldNames: null })),
  });
  bctx.enumNames.add("FaultCode");
  enums.set("SlotPut", {
    name: "SlotPut",
    typeParams: ["T"],
    variants: [
      { name: "Placed", payload: [{ kind: "name", name: "i64", args: [] }], fieldNames: null },
      { name: "Full", payload: [tParam], fieldNames: null },
    ],
  });
  bctx.enumNames.add("SlotPut");
  for (const err of BUILTIN_ERRORS_ACTIVE) {
    enums.set(err.name, {
      name: err.name,
      typeParams: [],
      variants: err.variants.map((v) => ({ name: v, payload: [], fieldNames: null })),
      isError: true,
    });
    bctx.enumNames.add(err.name);
  }
  // 提前构造 boundAliasCtx（台账 D340 #1）：固有 impl 实体 ID 统一复用中立层 computeImplId，并与 decl_check#implIdOf 逐条守卫一致
  const boundCtx = buildBoundAliasContextFromFiles([...externalDecls, file]);
  const implIdOpts = {
    typeAliases: bctx.declIdx?.typeAliases ?? bctx.typeAliases,
    boundAliasCtx: bctx.declIdx?.boundAliasCtx ?? boundCtx,
    targetPtrBytes: bctx.declIdx?.typeQueryContext.targetPtrBytes ?? 8,
    evalConstInt: bctx.declIdx?.typeQueryContext.evalConstInt,
  } as const;
  const declImplEntityByDecl = new Map<ImplDecl, ImplEntity>();
  if (bctx.declIdx !== null) {
    for (const ent of bctx.declIdx.implEntities) {
      if (ent.malformed === null && !declImplEntityByDecl.has(ent.decl)) {
        declImplEntityByDecl.set(ent.decl, ent);
      }
    }
  }
  const implIdFor = (item: ImplDecl): string => {
    const id = computeImplId(item, implIdOpts);
    const ent = declImplEntityByDecl.get(item);
    if (ent !== undefined) {
      const expectedId = implIdOf(ent);
      if (id !== expectedId) {
        throw new Error(
          `[borrow_cfg/build] computeImplId 与 decl_check#implIdOf 不一致（${item.span.file}:${item.span.startLine}）：computeImplId=${id} vs implIdOf=${expectedId}`,
        );
      }
    }
    return id;
  };
  // 第 1 遍：类型与签名（先扫外部/蓝图声明，再扫当前文件，使当前文件同名定义优先）
  for (const mod of [...externalDecls, file]) {
    const modPath = mod.module !== null ? mod.module.path.join(".") : null;
    const modShort =
      mod.module !== null
        ? (mod.module.path[mod.module.path.length - 1] ?? null)
        : (mod.span.file.replace(/.*[\\/]/, "").replace(/\.(jni|jn)$/, "") || null);
    for (const item of mod.items) {
      switch (item.kind) {
        case "StructDecl":
          structs.set(U(mod, item.name), structInfo(bctx, item, U(mod, item.name)));
          break;
        case "EnumDecl":
        case "ErrorDecl":
          enums.set(U(mod, item.name), {
            name: U(mod, item.name),
            typeParams: item.kind === "EnumDecl" ? item.typeParams.map((tp) => tp.name) : [],
            variants: variantInfos(bctx, item),
            isError: item.kind === "ErrorDecl",
          });
          bctx.enumNames.add(U(mod, item.name));
          break;
        case "FnDecl":
          registerSig(bctx, item, null, null, null, false, tab, U(mod, item.name), null, null, [], null, null, mod.pkgId);
          if (mod !== file && modShort !== null && modShort !== "") {
            registerSig(bctx, item, modShort, null, null, false, tab, null, null, null, [], null, null, mod.pkgId);
          }
          if (mod !== file && modPath !== null && modPath !== "" && modPath !== modShort) {
            registerSig(bctx, item, modPath, null, null, false, tab, null, null, null, [], null, null, mod.pkgId);
          }
          break;
        case "ImplDecl": {
          if (implFilter !== undefined && !implFilter(mod, item)) break;
          const target = implTarget(bctx, item);
          const owner = implBucket(target);
          const implTps = item.typeParams.map((tp) => tp.name);
          const traitName = item.forType !== null ? nomName(item.target) : null;
          const implId = implIdFor(item);
          const implModKey = modKeyIn(mod, headKey);
          implDecls.push({ d: item, owner, target, implTps, implId, modKey: implModKey });
          const implTrait = traitName !== null ? traitDecls.get(traitName) : undefined;
          const selfAst = resolveImplTargetType(item, bctx.typeAliases);
          const pEntry =
            item.forType !== null && bctx.declIdx?.providerTable !== undefined
              ? entryForImplDecl(bctx.declIdx.providerTable, item, implModKey)
              : undefined;
          for (const m of item.members) {
            if (m.kind !== "FnDecl") continue;
            if (m.body === null && item.forType !== null) {
              const pSlot = pEntry?.slots.get(m.name);
              if (pSlot?.kind === "inherent" || pSlot?.kind === "default") continue;
            }
            registerSig(bctx, m, owner, target, { implId, target, implTps, modKey: implModKey }, false, tab, null, hostOfImpl(item), traitMemberOf(implTrait, m), [], selfAst, traitName);
          }
          break;
        }
        case "TraitDecl":
          // D236（核对补充 N2）：Trait 成员签名中的 Self 位一律用独立哨兵名 "Self" 编码（不与 trait 名混用），
          // 防止 subst 深层代换时把签名里显式写的 `dyn Tr` / `heap dyn Tr` 误改写成畸形类型；同时纳入 trait 级 typeParams
          for (const m of item.members) {
            if (m.kind === "FnDecl") registerSig(bctx, m, U(mod, item.name), { kind: "name", name: "Self", args: [] }, null, false, tab, null, "trait", null, item.typeParams);
          }
          break;
        default:
          break;
      }
    }
  }
  // R2p（P-24 §10.8 / P1 / P4）：trait impl 槽位直接读取统一只读表 providerTable，消除重复覆盖判定：
  // 1) slot.kind === "inherent"：同包固有覆盖（含跨模块私有固有方法）登记真实固有方法签名与 P4 继承的算符；
  // 2) slot.kind === "default"：仅未被同包固有方法覆盖时织入 trait 默认体。
  const pTable = bctx.declIdx?.providerTable;
  const visibleImplDecls = new Set<ImplDecl>(implDecls.map((ie) => ie.d));
  for (const ie of implDecls) {
    if (pTable === undefined) break;
    const traitDecl = ie.d.forType !== null ? traitDecls.get(nomName(ie.d.target)) : undefined;
    if (traitDecl === undefined) continue;
    const entry = entryForImplDecl(pTable, ie.d, ie.modKey);
    if (entry === undefined || entry.status !== "ok") continue;
    for (const [mName, slot] of entry.slots) {
      if (slot.kind === "own" || slot.kind === "missing" || slot.providerFn === null) continue;
      const fn = pTable.runtime.fnByKey.get(slot.providerFn);
      if (fn === undefined) continue;
      if (slot.kind === "inherent" && slot.inherentImplKey !== undefined) {
        const inhDecl = pTable.runtime.implByKey.get(slot.inherentImplKey);
        const inhEntry = pTable.byImpl.get(slot.inherentImplKey);
        if (inhDecl === undefined || inhEntry === undefined) continue;
        const inhVisible = visibleImplDecls.has(inhDecl) && inhDecl.members.some((m) => m.kind === "FnDecl" && m.name === mName);
        const needsOpOnly = inhVisible && slot.op !== null && operatorOf(fn, null) === null;
        if (!inhVisible || needsOpOnly) {
          const tm = traitDecl.members.find((m): m is FnDecl => m.kind === "FnDecl" && m.name === mName) ?? null;
          registerSig(
            bctx,
            fn,
            ie.owner,
            ie.target,
            { implId: implIdFor(inhDecl), target: ie.target, implTps: ie.implTps, modKey: inhEntry.modKey },
            false,
            tab,
            null,
            hostOfImpl(inhDecl),
            tm,
            [],
            resolveImplTargetType(ie.d, bctx.typeAliases),
            nomName(ie.d.target),
          );
        }
        continue;
      }
      if (slot.kind === "default") {
        registerSig(bctx, fn, ie.owner, ie.target, { implId: ie.implId, target: ie.target, implTps: ie.implTps, modKey: ie.modKey }, true, tab, null, "traitImpl", null, [], resolveImplTargetType(ie.d, bctx.typeAliases), nomName(ie.d.target));
      }
    }
  }
  const assocBounds = new Map<string, readonly string[]>();
  for (const [trKey, td] of traitDecls) {
    for (const mem of td.members) {
      if (mem.kind !== "AssocTypeDecl") continue;
      const exp = expandAssocTypeBounds(mem, boundCtx);
      assocBounds.set(`${trKey}.${mem.name}`, expandedBoundsList(exp));
    }
  }
  // 收集全部 trait impl 的关联类型绑定（去重配对 .jni/.jn 的同一绑定），供 borrow_cfg/types.ts 归一具体投影 `<assoc:C.Item>`
  const assocBindings = new Map<string, AssocBindingInfo[]>();
  const seenAssocBind = new Set<string>();
  for (const ie of implDecls) {
    if (ie.d.forType === null) continue;
    const traitKey = nomName(ie.d.target);
    const selfAst = resolveImplTargetType(ie.d, bctx.typeAliases);
    const prevAlias: SelfAliasInfo | null = bctx.selfAlias;
    bctx.selfAlias = { core: ie.target, ast: selfAst, traitKey };
    try {
      for (const m of ie.d.members) {
        if (m.kind !== "AssocTypeBinding") continue;
        const bound = coreType(bctx, m.bound);
        if (bound === null) continue;
        const dedup = `${traitKey}|${serCore(ie.target)}|${m.name}|${serCore(bound)}`;
        if (seenAssocBind.has(dedup)) continue;
        seenAssocBind.add(dedup);
        const bucket =
          ie.target.kind === "name" && ie.implTps.includes(ie.target.name)
            ? `*`
            : ie.owner;
        const k = `${bucket}.${m.name}`;
        let list = assocBindings.get(k);
        if (list === undefined) {
          list = [];
          assocBindings.set(k, list);
        }
        list.push({ traitKey, target: ie.target, implTps: ie.implTps, assocName: m.name, bound });
      }
    } finally {
      bctx.selfAlias = prevAlias;
    }
  }
  // 第 2 遍：函数体
  for (const item of file.items) {
    switch (item.kind) {
      case "FnDecl":
        pushFn(bctx, item, null, null, [], fns, boundCtx, U(file, item.name));
        break;
      case "BlueprintTestBlock":
        // 台账 D262：surface/02 §2 规定测试块体按 `-> void!` 函数体处理，所有权检查同样要走一遍（此前不进 fns，块内移交、模态全部漏检）
        pushFn(bctx, testBlockAsFn(item), null, null, [], fns, boundCtx, null);
        break;
      case "ImplDecl": {
        const owner = implOwner(bctx, item);
        const target = implTarget(bctx, item);
        const traitName = item.forType !== null ? nomName(item.target) : null;
        const implId = implIdFor(item);
        const selfAst = resolveImplTargetType(item, bctx.typeAliases);
        for (const m of item.members) {
          if (m.kind === "FnDecl") pushFn(bctx, m, owner, target, item.typeParams, fns, boundCtx, `${implId}#${m.name}`, hostOfImpl(item), undefined, selfAst, traitName);
        }
        break;
      }
      case "TraitDecl": {
        const trKey = U(file, item.name);
        const selfBounds = [...expandTraitSelfBounds(trKey, item, boundCtx)];
        for (const m of item.members) {
          if (m.kind === "FnDecl") pushFn(bctx, m, trKey, { kind: "name", name: "Self", args: [] }, item.typeParams, fns, boundCtx, null, "trait", selfBounds, null, trKey);
        }
        break;
      }
      default:
        break;
    }
  }
  const statics = new Map<string, CoreType | null>();
  for (const f of [...externalDecls, file]) {
    for (const item of f.items) {
      if (item.kind === "StaticDecl") {
        statics.set(declKeyOf(modKeyIn(f, headKey), item.name), coreType(bctx, item.type));
      }
    }
  }
  return { structs, enums, sigs, methodSigs, operators, userDrop, assocBounds, assocBindings, statics, pkgId: file.pkgId, headKey, targetPtrBytes: bctx.declIdx?.typeQueryContext.targetPtrBytes ?? 8, typeEnv: { typeAliases: bctx.typeAliases, declIdx: bctx.declIdx }, fns };
}

/** 台账 D262：把 `test "…" { … }` 包成无形参、返回 `void!` 的函数交给借用层（surface/02 §2：块体按 `-> void!` 函数体处理） */
function testBlockAsFn(t: BlueprintTestBlock): FnDecl {
  const span = t.span;
  const voidTy: TypeExpr = { kind: "TypeName", span, path: ["void"], segArgs: [[]] } as unknown as TypeExpr;
  return {
    kind: "FnDecl", span, attrs: [], vis: null, isIter: false, isAsync: false,
    name: "test " + t.desc, typeParams: [], params: [], variadic: null,
    ret: { kind: "ReturnSpec", span, type: voidTy, error: { kind: "ErrorAny", span } },
    mask: null, contracts: [], body: t.body,
  };
}
