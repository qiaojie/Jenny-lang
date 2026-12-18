// ============================================================================
// sema/drop_eff —— DropEff(T) 单一权威分解入口（R04 §5.4，关闭结构债 D343）
//
// 职责：
//   1. 全仓唯一的“传递带用户析构钩子 + 内建运行期释放”类型分解状态机；
//   2. 统一收敛原三处平行递归实现：
//      - verify/effect_inferencer.ts（dropEffOf）
//      - verify/ownership_checker.ts（containsUserDrop → structuralUserDrop 投影）
//      - backend/lower/gc_roots.ts（hasTransitiveUserDrop）
//      及新增降级层 backend/lower/cleanup.ts；
//   3. 零 verify/ 依赖、零 backend/ 依赖、零模块级可变状态（过 E37 与 E43 反向约束）。
// ============================================================================

import {
  keyOf,
  lastTypeArgs,
  type EnumDecl,
  type ErrorDecl,
  type StructDecl,
  type TraitDecl,
  type TypeAliasDecl,
  type TypeExpr,
  type TypeName,
  type TypeParam,
} from "../core/ast.ts";
import type { CoreType, EnumInfo, MethodSig, StructInfo } from "../core/types.ts";
import type { SourceSpan } from "../frontend/span.ts";
import {
  expandAssocTypeBounds,
  expandTypeParamConstraints,
  type BoundAliasContext,
} from "./bound_alias.ts";
import { BASE_BUILTIN_INDEX } from "./builtin_index.ts";
import { BUILTIN_TYPE_SET_ALIASES, PRELUDE_BUILTIN_NAMES } from "./builtins.ts";
import { nomName } from "./type_names.ts";
import { concreteAssocProjDeclSegs } from "./type_subst.ts";

/** 多态递归展开上限（防止无界展开，超限记 capability 缺口） */
export const DROP_DEPTH_CAP = 64;

/** 保守展开占位类型名：trait 默认体 Self 的 impl 形参等推不出的位置（见到即置 any = true） */
export const ANY_DROP_TYPE_NAME = "<any>";

/** 哨兵空 span（仅用于 CoreType → TypeExpr 无状态适配查询，不外泄到诊断） */
const SYNTH_SPAN: SourceSpan = { file: "<drop_eff>", startLine: 0, startCol: 0, endLine: 0, endCol: 0 };

/** 内建类型全集（不含用户声明遮蔽时有效） */
export const DROP_BUILTIN_TYPE_NAMES: ReadonlySet<string> = new Set([
  ...PRELUDE_BUILTIN_NAMES,
  ...Object.keys(BASE_BUILTIN_INDEX.decls.structs),
  ...Object.keys(BASE_BUILTIN_INDEX.decls.enums),
  ...Object.keys(BUILTIN_TYPE_SET_ALIASES),
  "void",
  "never",
  "isize",
  "usize",
  "unit",
]);

/** 标量/无释放内建名集（用于区分 needsRuntimeRelease） */
const RUNTIME_RELEASE_FREE_BUILTINS: ReadonlySet<string> = new Set([
  "bool",
  "i8",
  "u8",
  "i16",
  "u16",
  "f16",
  "i32",
  "u32",
  "f32",
  "char",
  "i64",
  "u64",
  "f64",
  "i128",
  "u128",
  "isize",
  "usize",
  "void",
  "never",
  "unit",
  "str",
  "literal",
  "Ordering",
  "FaultCode",
  "BoundsError",
  "CastError",
  "StrError",
  "FmtError",
  "ArenaError",
  "HandleError",
  "ChannelError",
  "SyncError",
  "TaskError",
]);

/** 自身持有需运行期释放资源的内建名集 */
const RUNTIME_RELEASE_OWNED_BUILTINS: ReadonlySet<string> = new Set([
  "String",
  "StringBuf",
  "Vec",
  "SlotBuf",
  "InlineBuf",
  "BumpArena",
  "AnyError",
  "Fiber",
  "FiberScope",
  "AsyncMutex",
  "OsMutex",
  "SpinLock",
  "OsRwLock",
  "AsyncMutexGuard",
  "SpinLockGuard",
  "OsMutexGuard",
  "OsRwLockReadGuard",
  "OsRwLockWriteGuard",
  "LocalSender",
  "LocalReceiver",
  "LocalChannel",
  "Sender",
  "Receiver",
  "CompletionSender",
  "CompletionFuture",
  "Channel",
  "SyncContext",
  "WorkPool",
  "Atomic",
  "WaitGroup",
  "FiberLocal",
  "ThreadLocal",
]);

export interface DropHookEntry<THook> {
  readonly hook: THook;
  readonly target: TypeExpr;
  readonly tps: ReadonlySet<string>;
  readonly packageId?: string;
}

export interface DropAssocBinding {
  readonly target: TypeExpr;
  readonly tps: ReadonlySet<string>;
  readonly name: string;
  readonly bound: TypeExpr;
}

export interface DropHookHit<THook> {
  readonly hook: THook;
  readonly tyMapping: ReadonlyMap<string, TypeExpr>;
  readonly via?: ReadonlySet<string>;
}

/** 一次 `decomposeDropEff` 的结构化结果（单一递归同时服务四方消费方） */
export interface DropEffResult<THook> {
  readonly hooks: DropHookHit<THook>[];
  readonly params: string[];
  readonly gaps: ("external" | "capability")[];
  any: boolean;
  /** 严格按 R04 §5.4：是否直接或传递触发用户 `fn drop(own self)` 钩子 */
  hasUserDrop: boolean;
  /**
   * 结构性投影（专供 ownership_checker.ts:noteStmtHook，对应 R08 §3.4 第 9 条）：
   * 除 R04 §5.4 DropEff 路径外，同步穿透 `[]T`、非 `heap`/`handle(own)` 的引用壳与泛型类型实参，
   * 保持现行 E0202 语句临时值触发集逐例不变，且不引入第二套成员递归循环。
   */
  structuralUserDrop: boolean;
  /** 除用户钩子外是否需要运行期资源释放（String/Vec/SlotBuf/heap/handle(own)/gc强/BumpArena/borrow/AnyError 等） */
  needsRuntimeRelease: boolean;
}

export function newDropEffResult<THook>(): DropEffResult<THook> {
  return {
    hooks: [],
    params: [],
    gaps: [],
    any: false,
    hasUserDrop: false,
    structuralUserDrop: false,
    needsRuntimeRelease: false,
  };
}

/** `decomposeDropEff` 的只读环境契约（由各消费方按自身声明索引构造，零模块级状态） */
export interface DropEffEnv<THook> {
  readonly getDecl: (key: string) => StructDecl | EnumDecl | ErrorDecl | undefined;
  readonly getAlias?: (key: string) => TypeAliasDecl | undefined;
  readonly hasTrait?: (key: string) => boolean;
  readonly getHooks: (key: string) => readonly DropHookEntry<THook>[];
  /** 可选：通配宿主钩子（如 `impl<T> ...` 挂在 `*` 桶时） */
  readonly getWildcardHooks?: () => readonly DropHookEntry<THook>[];
  readonly getDeclPkg?: (key: string) => string | undefined;
  readonly assocBindings?: readonly DropAssocBinding[];
  readonly boundCtx?: BoundAliasContext;
  readonly getTraitDecl?: (traitKey: string) => TraitDecl | undefined;
  /**
   * 声明键模式：
   * - `"declKey"`（effect_inferencer 口径：无 declKey 仅认形参/Self/内建，带 `?` 记 external 缺口）
   * - `"nomName"`（降级层与 CoreType 适配口径：经 `nomName(t)` 查已建好的唯一名表）
   */
  readonly keyMode?: "declKey" | "nomName";
  /** 可选：仅查已知类型结构，遇到无声明且非内建名时按外部泛型实参保守检查 structural 投影 */
  readonly structuralUnknownArgs?: boolean;
}

export interface DropEffCx {
  readonly tps: ReadonlySet<string>;
  readonly typeParamDecls?: readonly TypeParam[];
  readonly isTraitDefault?: boolean;
  readonly selfTypes?: readonly TypeExpr[] | null;
  readonly depth: number;
  readonly seen: readonly string[];
  readonly via: readonly string[];
  /** 开启时同步计算 `structuralUserDrop`（仅 ownership_checker:noteStmtHook 开启） */
  readonly includeStructural?: boolean;
  /** 内部传播标记：当前已处于纯结构性投影分支，只写 structuralUserDrop，不写 DropEff hooks/params/gaps/needsRuntimeRelease */
  readonly inStructuralOnly?: boolean;
}

export function dropTyKeyOf(t: TypeExpr): string {
  if (t.kind === "TypeName") {
    return keyOf(t) + t.path.slice(1).join(".") + "<" + t.segArgs.map((as) => as.map(dropTyKeyOf).join(",")).join(";") + ">";
  }
  if (t.kind === "TypeNullable") return dropTyKeyOf(t.inner) + "?";
  if (t.kind === "TypeRef") return t.ctor + "(" + t.params.join(",") + ")" + dropTyKeyOf(t.inner);
  if (t.kind === "TypeArray") return "[" + t.len + "]" + dropTyKeyOf(t.elem);
  if (t.kind === "TypeSlice") return (t.mutable ? "mut []" : "[]") + dropTyKeyOf(t.elem);
  if (t.kind === "TypeTuple") return "(" + t.items.map(dropTyKeyOf).join(",") + ")";
  if (t.kind === "TypeResult") return dropTyKeyOf(t.ok) + "!";
  return t.kind;
}

/** 关联类型投影：具体类型 `C<args>` 后接成员段 `Item` */
export function dropProjOf(base: TypeExpr, rest: readonly string[]): TypeExpr {
  if (base.kind !== "TypeName") return { kind: "TypeName", path: [ANY_DROP_TYPE_NAME], segArgs: [[]], span: base.span };
  return {
    ...base,
    path: [...base.path, ...rest],
    segArgs: [...base.segArgs, ...rest.map(() => [])],
    ...(base.declKey !== undefined ? { declSegs: base.declSegs ?? base.path.length } : {}),
  };
}

/** 类型形参代换（闭合类型）；投影 `T.Item` 的头代换后成为 `C<args>.Item` */
export function substDropTy(t: TypeExpr, map: ReadonlyMap<string, TypeExpr>): TypeExpr {
  if (map.size === 0) return t;
  if (t.kind === "TypeName") {
    const head = t.path[0] ?? "";
    const hit = t.declKey === undefined && (t.segArgs[0]?.length ?? 0) === 0 ? map.get(head) : undefined;
    if (hit !== undefined) return t.path.length === 1 ? hit : dropProjOf(hit, t.path.slice(1));
    return { ...t, segArgs: t.segArgs.map((as) => as.map((a) => substDropTy(a, map))) };
  }
  if (t.kind === "TypeNullable" || t.kind === "TypeRef") return { ...t, inner: substDropTy(t.inner, map) };
  if (t.kind === "TypeArray" || t.kind === "TypeSlice") return { ...t, elem: substDropTy(t.elem, map) };
  if (t.kind === "TypeTuple") return { ...t, items: t.items.map((x) => substDropTy(x, map)) };
  if (t.kind === "TypeResult") return { ...t, ok: substDropTy(t.ok, map) };
  return t;
}

/** 声明形参 → 类型实参（按位置；常量形参位跳过） */
export function dropDeclArgMap(tps: readonly TypeParam[], args: readonly TypeExpr[]): Map<string, TypeExpr> {
  const m = new Map<string, TypeExpr>();
  tps.forEach((tp, i) => {
    const a = args[i];
    if (tp.isConst !== true && a !== undefined) m.set(tp.name, a);
  });
  return m;
}

/**
 * impl 目标模式与实例类型的结构匹配，绑定 impl 形参。
 * 实参是调用方类型形参或推不出时保守视为匹配（宁多勿缺）；结构确定不同返回 false。
 */
export function unifyDropImplTarget(
  p: TypeExpr,
  a: TypeExpr,
  tps: ReadonlySet<string>,
  callerTps: ReadonlySet<string>,
  out: Map<string, TypeExpr>,
  keyMode: "declKey" | "nomName" = "declKey",
): boolean {
  if (p.kind === "TypeName" && p.declKey === undefined && p.path.length === 1 && tps.has(p.path[0]!) && (p.segArgs[0]?.length ?? 0) === 0) {
    const prev = out.get(p.path[0]!);
    if (prev === undefined) {
      out.set(p.path[0]!, a);
      return true;
    }
    return dropTyKeyOf(prev) === dropTyKeyOf(a);
  }
  if (a.kind === "TypeName" && a.declKey === undefined && a.path.length === 1 && (callerTps.has(a.path[0]!) || a.path[0] === ANY_DROP_TYPE_NAME)) {
    return true;
  }
  if (p.kind === "TypeName" && a.kind === "TypeName") {
    const pk = keyMode === "nomName" ? nomName(p) : keyOf(p);
    const ak = keyMode === "nomName" ? nomName(a) : keyOf(a);
    if (pk !== ak) return false;
    const pa = lastTypeArgs(p);
    const aa = lastTypeArgs(a);
    return pa.length !== aa.length || pa.every((x, i) => unifyDropImplTarget(x, aa[i]!, tps, callerTps, out, keyMode));
  }
  if (p.kind === "TypeNullable" && a.kind === "TypeNullable") return unifyDropImplTarget(p.inner, a.inner, tps, callerTps, out, keyMode);
  if (p.kind === "TypeRef" && a.kind === "TypeRef") {
    return p.ctor === a.ctor && p.params.join(",") === a.params.join(",") && unifyDropImplTarget(p.inner, a.inner, tps, callerTps, out, keyMode);
  }
  if (p.kind === "TypeArray" && a.kind === "TypeArray") return unifyDropImplTarget(p.elem, a.elem, tps, callerTps, out, keyMode);
  if (p.kind === "TypeSlice" && a.kind === "TypeSlice") return (!p.mutable || Boolean(a.mutable)) && unifyDropImplTarget(p.elem, a.elem, tps, callerTps, out, keyMode);
  if (p.kind === "TypeTuple" && a.kind === "TypeTuple") return p.items.length === a.items.length && p.items.every((x, i) => unifyDropImplTarget(x, a.items[i]!, tps, callerTps, out, keyMode));
  if (p.kind === "TypeConstArg" || a.kind === "TypeConstArg") return true;
  return p.kind === a.kind || p.kind === "TypeDyn" || a.kind === "TypeDyn";
}

/** 类型形参的约束含 `TrivialCopy`（含全标量类型集）：析构为空 */
export function isTrivialDropBound(tp: TypeParam | undefined, boundCtx: BoundAliasContext | undefined): boolean {
  if (tp === undefined || boundCtx === undefined) return false;
  const exp = expandTypeParamConstraints(tp, boundCtx);
  if (exp.markerNames.has("TrivialCopy") || exp.traitKeys.has("TrivialCopy")) return true;
  return (
    exp.rawUnionTypes !== null &&
    exp.rawUnionTypes.length > 0 &&
    exp.rawUnionTypes.every(
      (c) => c.kind === "TypeName" && c.declKey === undefined && c.path.length === 1 && DROP_BUILTIN_TYPE_NAMES.has(c.path[0]!) && lastTypeArgs(c).length === 0,
    )
  );
}

/** `T.Item` 的声明约束含 `TrivialCopy` */
export function isTrivialDropAssoc<THook>(tp: TypeParam | undefined, assoc: string, env: DropEffEnv<THook>): boolean {
  if (tp === undefined || env.boundCtx === undefined || env.getTraitDecl === undefined) return false;
  for (const tr of expandTypeParamConstraints(tp, env.boundCtx).traits) {
    const td = env.getTraitDecl(tr.key);
    for (const mem of td?.members ?? []) {
      if (mem.kind !== "AssocTypeDecl" || mem.name !== assoc) continue;
      const exp = expandAssocTypeBounds(mem, env.boundCtx);
      if (exp.markerNames.has("TrivialCopy") || exp.traitKeys.has("TrivialCopy")) return true;
    }
  }
  return false;
}

export function dropDeclMemberTypes(d: StructDecl | EnumDecl): TypeExpr[] {
  if (d.kind === "StructDecl") return d.members.flatMap((m) => (m.kind === "FieldDecl" ? [m.type] : []));
  return d.variants.flatMap((v) => [...(v.tuplePayload ?? []), ...(v.recordPayload ?? []).map((f) => f.type)]);
}

function deeperCx(cx: DropEffCx, seenKey?: string, structuralOnly?: boolean): DropEffCx {
  return {
    ...cx,
    depth: cx.depth + 1,
    ...(seenKey !== undefined ? { seen: [...cx.seen, seenKey] } : {}),
    ...(structuralOnly === true ? { inStructuralOnly: true } : {}),
  };
}

function viaDeclCx<THook>(cx: DropEffCx, key: string, env: DropEffEnv<THook>): DropEffCx {
  const p = env.getDeclPkg?.(key);
  return p === undefined || cx.via.includes(p) ? cx : { ...cx, via: [...cx.via, p] };
}

function pushParam<THook>(out: DropEffResult<THook>, p: string): void {
  if (!out.params.includes(p)) out.params.push(p);
}

function errorDeclHasNodePayload(d: ErrorDecl): boolean {
  for (const v of d.variants) {
    const pts = [...(v.tuplePayload ?? []), ...(v.recordPayload ?? []).map((f) => f.type)];
    for (const pt of pts) {
      if (pt.kind === "TypeName") {
        const n = pt.path[pt.path.length - 1] ?? "";
        if (n === "String" || n === "StringBuf" || n === "AnyError" || n === d.name) return true;
      }
      if (pt.kind === "TypeRef" && pt.ctor === "heap") return true;
    }
  }
  return false;
}

/**
 * DropEff(t) 的全仓唯一定义处（R04 §5.4）。
 * 四方消费方（effect_inferencer、ownership_checker、lower/gc_roots、lower/cleanup）全部经本入口展开。
 */
export function decomposeDropEff<THook>(
  t: TypeExpr,
  env: DropEffEnv<THook>,
  cx: DropEffCx,
  out: DropEffResult<THook> = newDropEffResult<THook>(),
): DropEffResult<THook> {
  const structOnly = cx.inStructuralOnly === true;
  if (cx.depth > DROP_DEPTH_CAP) {
    if (!structOnly) out.gaps.push("capability");
    return out;
  }
  if (t.kind === "TypeNullable") {
    decomposeDropEff(t.inner, env, deeperCx(cx), out);
    return out;
  }
  if (t.kind === "TypeRef") {
    if (t.ctor === "heap" || (t.ctor === "handle" && t.params.includes("own"))) {
      if (!structOnly) out.needsRuntimeRelease = true;
      decomposeDropEff(t.inner, env, deeperCx(cx), out);
      return out;
    }
    if (!structOnly) {
      if (
        (t.ctor === "gc" && !t.params.includes("weak")) ||
        t.ctor === "shared" ||
        t.ctor === "borrow"
      ) {
        out.needsRuntimeRelease = true;
      }
    }
    // 非 heap / handle(own) 的引用构造器按 R04 §5.4 DropEff 为空；
    // 仅当调用方显式请求结构性投影（ownership_checker:noteStmtHook）时沿 inner 检查 structuralUserDrop
    if (cx.includeStructural === true) {
      decomposeDropEff(t.inner, env, deeperCx(cx, undefined, true), out);
    }
    return out;
  }
  if (t.kind === "TypeArray") {
    decomposeDropEff(t.elem, env, deeperCx(cx), out);
    return out;
  }
  if (t.kind === "TypeSlice") {
    // 切片是视图：按 R04 §5.4 DropEff 为空；仅结构性投影穿透 elem
    if (cx.includeStructural === true) {
      decomposeDropEff(t.elem, env, deeperCx(cx, undefined, true), out);
    }
    return out;
  }
  if (t.kind === "TypeTuple") {
    for (const x of t.items) decomposeDropEff(x, env, deeperCx(cx), out);
    return out;
  }
  if (t.kind === "TypeResult") {
    // R04 §5.4：T 侧递归；E 侧可能携带 AnyError/节点错误需运行期释放，但无用户 drop 钩子
    if (!structOnly) out.needsRuntimeRelease = true;
    decomposeDropEff(t.ok, env, deeperCx(cx), out);
    return out;
  }
  if (t.kind === "TypeName") {
    decomposeDropEffName(t, env, cx, out);
  }
  return out;
}

function decomposeDropEffName<THook>(
  t: TypeName,
  env: DropEffEnv<THook>,
  cx: DropEffCx,
  out: DropEffResult<THook>,
): void {
  const structOnly = cx.inStructuralOnly === true;
  const keyMode = env.keyMode ?? "declKey";
  const head = t.path[0] ?? "";
  if (head === ANY_DROP_TYPE_NAME) {
    if (!structOnly) {
      out.any = true;
      out.hasUserDrop = true;
      out.needsRuntimeRelease = true;
    }
    out.structuralUserDrop = true;
    return;
  }

  // 无 declKey 分支（declKey 模式下为形参/Self/内建/未解析；nomName 模式下仍先认形参/Self/内建，再查用户声明）
  const isUnkeyed = keyMode === "declKey" ? t.declKey === undefined : true;
  if (isUnkeyed) {
    const tpDecl = cx.typeParamDecls?.find((tp) => tp.name === head);
    if (cx.tps.has(head)) {
      if (!structOnly) {
        if (t.path.length >= 2) {
          if (!isTrivialDropAssoc(tpDecl, t.path[1]!, env)) pushParam(out, t.path.join("."));
        } else if (!isTrivialDropBound(tpDecl, env.boundCtx)) {
          pushParam(out, head);
        }
      }
      return;
    }
    if (head === "Self") {
      if (cx.isTraitDefault === true) {
        if (!structOnly) pushParam(out, t.path.join("."));
        return;
      }
      if (cx.selfTypes === undefined || cx.selfTypes === null) {
        if (!structOnly) out.gaps.push("capability");
        return;
      }
      for (const st of cx.selfTypes) {
        decomposeDropEff(t.path.length >= 2 ? dropProjOf(st, t.path.slice(1)) : st, env, deeperCx(cx), out);
      }
      return;
    }
  }

  // 解析声明键
  if (keyMode === "declKey" && t.declKey === undefined) {
    if (t.path.length === 1 && DROP_BUILTIN_TYPE_NAMES.has(head)) {
      if (!structOnly && RUNTIME_RELEASE_OWNED_BUILTINS.has(head)) out.needsRuntimeRelease = true;
      const argsToWalk = head === "InlineBuf" ? lastTypeArgs(t).slice(0, 1) : lastTypeArgs(t);
      for (const a of argsToWalk) {
        if (a.kind !== "TypeConstArg") decomposeDropEff(a, env, deeperCx(cx), out);
      }
      return;
    }
    if (!structOnly) out.gaps.push("capability");
    return;
  }

  const key = keyMode === "nomName" ? nomName(t) : t.declKey!;
  if (key.startsWith("?")) {
    if (!structOnly) out.gaps.push("external");
    return;
  }

  const projSegs = concreteAssocProjDeclSegs(t);
  if (projSegs !== null) {
    // 具体类型上的关联类型投影 C<args>.Item / i64.Unsigned
    const base: TypeName = { ...t, path: t.path.slice(0, projSegs), segArgs: t.segArgs.slice(0, projSegs), declSegs: projSegs };
    const member = t.path[projSegs]!;
    let hit = false;
    for (const ab of env.assocBindings ?? []) {
      if (ab.name !== member) continue;
      const m = new Map<string, TypeExpr>();
      if (!unifyDropImplTarget(ab.target, base, ab.tps, cx.tps, m, keyMode)) continue;
      hit = true;
      decomposeDropEff(substDropTy(ab.bound, m), env, deeperCx(cx), out);
    }
    if (!hit && !structOnly) out.gaps.push("capability");
    return;
  }

  // 别名展开（带环保护）
  const alias = env.getAlias?.(key);
  if (alias !== undefined) {
    if (alias.targets.length !== 1) return;
    if (cx.seen.includes("alias:" + key)) {
      if (!structOnly) out.gaps.push("capability");
      return;
    }
    decomposeDropEff(
      substDropTy(alias.targets[0]!, dropDeclArgMap(alias.typeParams, lastTypeArgs(t))),
      env,
      deeperCx(cx, "alias:" + key),
      out,
    );
    return;
  }

  // 内建名（在 nomName 模式下用户未遮蔽声明时走内建容器/标量规则）
  const decl = env.getDecl(key);
  if (decl === undefined && keyMode === "nomName" && DROP_BUILTIN_TYPE_NAMES.has(key)) {
    if (!structOnly && RUNTIME_RELEASE_OWNED_BUILTINS.has(key)) out.needsRuntimeRelease = true;
    const rawArgs = lastTypeArgs(t);
    for (const a of rawArgs) {
      if (a.kind !== "TypeConstArg") decomposeDropEff(a, env, deeperCx(cx), out);
    }
    return;
  }

  // 先检查用户自定义 drop 钩子（含宿主键与通配桶）
  const candidateHooks = [
    ...env.getHooks(key),
    ...(env.getWildcardHooks !== undefined ? env.getWildcardHooks() : []),
  ];
  const args = lastTypeArgs(t);
  const visit = key + "<" + args.map(dropTyKeyOf).join(",") + ">";
  if (cx.seen.includes(visit)) return;

  const cx2 = viaDeclCx(deeperCx(cx, visit), key, env);
  for (const h of candidateHooks) {
    const m = new Map<string, TypeExpr>();
    if (unifyDropImplTarget(h.target, t, h.tps, cx.tps, m, keyMode)) {
      out.structuralUserDrop = true;
      if (!structOnly) {
        out.hasUserDrop = true;
        out.needsRuntimeRelease = true;
        const viaSet = h.packageId !== undefined ? new Set([...cx2.via, h.packageId]) : new Set(cx2.via);
        out.hooks.push({ hook: h.hook, tyMapping: m, via: viaSet });
      }
    }
  }

  if (decl === undefined) {
    if (!structOnly && !env.hasTrait?.(key) && keyMode === "declKey") {
      out.gaps.push("capability");
    }
    // nomName / CoreType 模式下：对未在本地声明表中的外部泛型或内建类型，
    // 仅在显式开启 structuralUnknownArgs / includeStructural 时扫描类型实参
    if (cx.includeStructural === true || env.structuralUnknownArgs === true) {
      for (const a of args) {
        if (a.kind !== "TypeConstArg") {
          decomposeDropEff(a, env, deeperCx(cx2, undefined, true), out);
        }
      }
    }
    return;
  }

  if (decl.kind === "ErrorDecl") {
    // R04 §2.3 / §5.4：错误类型无用户 drop 钩子；含节点载荷时需运行期释放
    if (!structOnly && errorDeclHasNodePayload(decl)) out.needsRuntimeRelease = true;
    return;
  }

  // 结构性投影（ownership_checker:noteStmtHook 现状保持）：同时扫描用户泛型类型实参（如 Phantom<Res>）
  if (cx.includeStructural === true) {
    for (const a of args) {
      if (a.kind !== "TypeConstArg") {
        decomposeDropEff(a, env, deeperCx(cx2, undefined, true), out);
      }
    }
  }

  const sub = dropDeclArgMap(decl.typeParams, args);
  for (const mt of dropDeclMemberTypes(decl)) {
    decomposeDropEff(substDropTy(mt, sub), env, cx2, out);
  }
}

/** 便捷查询：按 R04 §5.4 判定类型是否直接或传递带有用户 drop 钩子（供 lower/gc_roots 与 lower/cleanup 共用） */
export function hasTransitiveUserDrop<THook>(
  ty: TypeExpr | null,
  env: DropEffEnv<THook>,
  selfTy?: TypeExpr | null,
): boolean {
  if (ty === null) return false;
  const res = decomposeDropEff(ty, env, {
    tps: new Set(),
    selfTypes: selfTy !== undefined && selfTy !== null ? [selfTy] : null,
    depth: 0,
    seen: [],
    via: [],
  });
  return res.hasUserDrop;
}

/** 便捷查询：按 R08 §3.4 第 9 条结构性投影判定类型结构是否含用户 drop 钩子（供 ownership_checker:noteStmtHook 共用） */
export function hasStructuralUserDrop<THook>(
  ty: TypeExpr | null,
  env: DropEffEnv<THook>,
): boolean {
  if (ty === null) return false;
  const res = decomposeDropEff(ty, env, {
    tps: new Set(),
    depth: 0,
    seen: [],
    via: [],
    includeStructural: true,
  });
  return res.structuralUserDrop;
}

/** 便捷查询：同时返回 R04 §5.4 传递用户钩子、结构性用户钩子与运行期资源释放判定 */
export function queryDropFlags<THook>(
  ty: TypeExpr | null,
  env: DropEffEnv<THook>,
  selfTy?: TypeExpr | null,
): { readonly hasUserDrop: boolean; readonly structuralUserDrop: boolean; readonly needsRuntimeRelease: boolean } {
  if (ty === null) return { hasUserDrop: false, structuralUserDrop: false, needsRuntimeRelease: false };
  const res = decomposeDropEff(ty, env, {
    tps: new Set(),
    selfTypes: selfTy !== undefined && selfTy !== null ? [selfTy] : null,
    depth: 0,
    seen: [],
    via: [],
    includeStructural: true,
  });
  return {
    hasUserDrop: res.hasUserDrop,
    structuralUserDrop: res.structuralUserDrop,
    needsRuntimeRelease: res.needsRuntimeRelease,
  };
}

// ---------------------------------------------------------------------------
// CoreType → TypeExpr 无状态适配器（专供 ownership_checker.ts 零第二套递归收口 D343）
// ---------------------------------------------------------------------------

/**
 * 将 borrow_cfg 的 CoreType 哨兵 1:1 无状态映射为 TypeExpr，送入唯一入口 decomposeDropEff：
 * - `star` → `heap <inner>`（穿透 DropEff 与 structuralUserDrop）
 * - `<handle_own>` → `handle(own) <inner>`（穿透 DropEff 与 structuralUserDrop）
 * - `<handle>` / `<borrow>` / `<borrow_mut>` / `<arena>` / `<arena_mut>` / `<arena_str>` / `<arena_slice>` / `<arena_mut_slice>` / `<gc>` / `<gc_weak>` / `<gc_dyn>` / `<gc_fn>` → 对应 TypeRef（DropEff 不穿透；includeStructural=true 时穿透 structuralUserDrop）
 * - `slice` → `TypeSlice`（DropEff 不穿透；includeStructural=true 时穿透 structuralUserDrop）
 * - 其余具名类型保留 BcModule 已有唯一名，不新建裸名索引表。
 */
export function coreTypeToDropQuery(ty: CoreType): TypeExpr {
  const unit: TypeExpr = { kind: "TypeName", path: ["void"], segArgs: [[]], span: SYNTH_SPAN };
  switch (ty.kind) {
    case "const":
      return { kind: "TypeConstArg", expr: { kind: "LiteralExpr", litKind: "int", value: ty.value, span: SYNTH_SPAN }, span: SYNTH_SPAN };
    case "unknown":
      return { kind: "TypeName", path: ["<unknown>"], segArgs: [[]], span: SYNTH_SPAN };
    case "star":
      return { kind: "TypeRef", ctor: "heap", params: [], inner: coreTypeToDropQuery(ty.inner), span: SYNTH_SPAN };
    case "nullable":
      return { kind: "TypeNullable", inner: coreTypeToDropQuery(ty.inner), span: SYNTH_SPAN };
    case "slice":
      return { kind: "TypeSlice", elem: coreTypeToDropQuery(ty.elem), mutable: ty.mutable === true, span: SYNTH_SPAN };
    case "array":
      return { kind: "TypeArray", elem: coreTypeToDropQuery(ty.elem), len: ty.len ?? "0", span: SYNTH_SPAN };
    case "tuple":
      return { kind: "TypeTuple", items: ty.items.map(coreTypeToDropQuery), span: SYNTH_SPAN };
    case "closure":
      return {
        kind: "TypeFn",
        params: ty.params.map(coreTypeToDropQuery),
        paramModes: [...ty.modes],
        ret: { kind: "ReturnSpec", type: ty.ret !== null ? coreTypeToDropQuery(ty.ret) : unit, error: null, span: SYNTH_SPAN },
        span: SYNTH_SPAN,
      };
    case "name": {
      const inner0 = ty.args[0] !== undefined ? coreTypeToDropQuery(ty.args[0]) : unit;
      switch (ty.name) {
        case "<handle_own>":
          return { kind: "TypeRef", ctor: "handle", params: ["own"], inner: inner0, span: SYNTH_SPAN };
        case "<handle>":
          return { kind: "TypeRef", ctor: "handle", params: [], inner: inner0, span: SYNTH_SPAN };
        case "<borrow>":
          return { kind: "TypeRef", ctor: "borrow", params: [], inner: inner0, span: SYNTH_SPAN };
        case "<borrow_mut>":
          return { kind: "TypeRef", ctor: "borrow", params: ["mut"], inner: inner0, span: SYNTH_SPAN };
        case "<arena>":
          return { kind: "TypeRef", ctor: "arena", params: [], inner: inner0, span: SYNTH_SPAN };
        case "<arena_mut>":
          return { kind: "TypeRef", ctor: "arena", params: ["mut"], inner: inner0, span: SYNTH_SPAN };
        case "<arena_str>":
          return { kind: "TypeRef", ctor: "arena", params: [], inner: { kind: "TypeName", path: ["str"], segArgs: [[]], span: SYNTH_SPAN }, span: SYNTH_SPAN };
        case "<arena_slice>":
          return { kind: "TypeRef", ctor: "arena", params: [], inner: { kind: "TypeSlice", elem: inner0, mutable: false, span: SYNTH_SPAN }, span: SYNTH_SPAN };
        case "<arena_mut_slice>":
          return { kind: "TypeRef", ctor: "arena", params: ["mut"], inner: { kind: "TypeSlice", elem: inner0, mutable: false, span: SYNTH_SPAN }, span: SYNTH_SPAN };
        case "<gc>":
          return { kind: "TypeRef", ctor: "gc", params: [], inner: inner0, span: SYNTH_SPAN };
        case "<gc_weak>":
          return { kind: "TypeRef", ctor: "gc", params: ["weak"], inner: inner0, span: SYNTH_SPAN };
        case "<raw>":
          return { kind: "TypeRef", ctor: "raw", params: [], inner: inner0, span: SYNTH_SPAN };
        case "<raw_mut>":
          return { kind: "TypeRef", ctor: "raw", params: ["mut"], inner: inner0, span: SYNTH_SPAN };
        case "<gc_dyn>":
          return {
            kind: "TypeRef",
            ctor: "gc",
            params: [],
            inner: { kind: "TypeDyn", mode: null, target: inner0.kind === "TypeName" ? inner0 : { kind: "TypeName", path: ["<dyn>"], segArgs: [[]], span: SYNTH_SPAN }, span: SYNTH_SPAN },
            span: SYNTH_SPAN,
          };
        case "<gc_fn>":
          return {
            kind: "TypeRef",
            ctor: "gc",
            params: [],
            inner: inner0.kind === "TypeFn" ? inner0 : { kind: "TypeFn", params: [], paramModes: [], ret: { kind: "ReturnSpec", type: unit, error: null, span: SYNTH_SPAN }, span: SYNTH_SPAN },
            span: SYNTH_SPAN,
          };
        case "dyn":
        case "mutdyn":
          return {
            kind: "TypeDyn",
            mode: ty.name === "mutdyn" ? "mut" : null,
            target: inner0.kind === "TypeName" ? inner0 : { kind: "TypeName", path: ["<dyn>"], segArgs: [[]], span: SYNTH_SPAN },
            span: SYNTH_SPAN,
          };
        default:
          return {
            kind: "TypeName",
            path: [ty.name],
            segArgs: [ty.args.map(coreTypeToDropQuery)],
            span: SYNTH_SPAN,
          };
      }
    }
  }
}

export interface CoreDropModelLike {
  readonly structs: ReadonlyMap<string, StructInfo>;
  readonly enums: ReadonlyMap<string, EnumInfo>;
  readonly userDrop: ReadonlyMap<string, readonly MethodSig[]>;
}

/**
 * 从 BcModule 的既有唯一名表构造 DropEffEnv<MethodSig>（不新建裸名表、零模块级状态），
 * 供 ownership_checker.ts 直接消费唯一入口 decomposeDropEff。
 */
export function buildCoreDropEffEnv(model: CoreDropModelLike): DropEffEnv<MethodSig> {
  const declCache = new Map<string, StructDecl | EnumDecl | ErrorDecl>();
  const hookCache = new Map<string, readonly DropHookEntry<MethodSig>[]>();

  const toDecl = (key: string): StructDecl | EnumDecl | ErrorDecl | undefined => {
    const cached = declCache.get(key);
    if (cached !== undefined) return cached;
    const st = model.structs.get(key);
    if (st !== undefined) {
      const d: StructDecl = {
        kind: "StructDecl",
        attrs: [],
        vis: null,
        name: st.name,
        typeParams: st.typeParams.map((n) => ({ kind: "TypeParam", name: n, bounds: [], isConst: false, constType: null, span: SYNTH_SPAN })),
        members: st.fields.map((f) => ({
          kind: "FieldDecl",
          vis: null,
          name: f.name,
          type: coreTypeToDropQuery(f.ty),
          default: null,
          span: SYNTH_SPAN,
        })),
        span: SYNTH_SPAN,
      };
      declCache.set(key, d);
      return d;
    }
    const en = model.enums.get(key);
    if (en !== undefined) {
      if (en.isError === true) {
        const d: ErrorDecl = {
          kind: "ErrorDecl",
          attrs: [],
          vis: null,
          name: en.name,
          variants: en.variants.map((v) => ({
            kind: "VariantDecl",
            name: v.name,
            tuplePayload: v.payload.length > 0 ? v.payload.map(coreTypeToDropQuery) : null,
            recordPayload: null,
            message: null,
            span: SYNTH_SPAN,
          })),
          span: SYNTH_SPAN,
        };
        declCache.set(key, d);
        return d;
      }
      const d: EnumDecl = {
        kind: "EnumDecl",
        attrs: [],
        vis: null,
        name: en.name,
        typeParams: en.typeParams.map((n) => ({ kind: "TypeParam", name: n, bounds: [], isConst: false, constType: null, span: SYNTH_SPAN })),
        variants: en.variants.map((v) => ({
          kind: "VariantDecl",
          name: v.name,
          tuplePayload: v.payload.length > 0 ? v.payload.map(coreTypeToDropQuery) : null,
          recordPayload: null,
          message: null,
          span: SYNTH_SPAN,
        })),
        span: SYNTH_SPAN,
      };
      declCache.set(key, d);
      return d;
    }
    return undefined;
  };

  const toHooks = (bucketKey: string): readonly DropHookEntry<MethodSig>[] => {
    const cached = hookCache.get(bucketKey);
    if (cached !== undefined) return cached;
    const raw = model.userDrop.get(bucketKey) ?? [];
    const entries: DropHookEntry<MethodSig>[] = raw.map((ms) => ({
      hook: ms,
      target: coreTypeToDropQuery(ms.target),
      tps: new Set(ms.implTps),
    }));
    hookCache.set(bucketKey, entries);
    return entries;
  };

  return {
    getDecl: toDecl,
    getHooks: toHooks,
    getWildcardHooks: () => toHooks("*"),
    keyMode: "nomName",
    structuralUnknownArgs: true,
  };
}

/** 从简单声明索引构造 DropEffEnv（供 lower/gc_roots 与 lower/cleanup 复用，零重复循环） */
export function buildLowerDropEffEnv(input: {
  readonly structs: ReadonlyMap<string, StructDecl>;
  readonly enums: ReadonlyMap<string, EnumDecl | ErrorDecl>;
  readonly rawTypeAliases?: ReadonlyMap<string, TypeAliasDecl>;
  readonly hasUserDrop: (typeName: string) => boolean;
}): DropEffEnv<string> {
  return {
    getDecl: (k) => input.structs.get(k) ?? input.enums.get(k),
    getAlias: (k) => input.rawTypeAliases?.get(k),
    getHooks: (k) => {
      if (!input.hasUserDrop(k)) return [];
      return [
        {
          hook: k,
          target: { kind: "TypeName", path: [k], segArgs: [[]], span: SYNTH_SPAN },
          tps: new Set(),
        },
      ];
    },
    keyMode: "nomName",
  };
}

export function isBuiltinRuntimeReleaseFree(name: string): boolean {
  return RUNTIME_RELEASE_FREE_BUILTINS.has(name);
}
