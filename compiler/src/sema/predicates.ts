// ============================================================================
// predicates —— 组件 K-2 谓词封闭表（S1.2，独立模块，供后续阶段调用）
//
// 作用于 surface TypeExpr + 声明索引。条文出处：
//   - next/01 §4.1 五特征推导表与 §4.3 谓词封闭表（F/R/D/P/V/E 六策略、
//     heap dyn / heap fn / gc dyn / gc fn / 冷 Fiber 五载体行）
//   - next/02 §5.1 Send / Sync 封闭判定表（17 行）与 DomainBound 归纳定义
//   - next/04 §6.2 ArenaStorable 结构归纳（视图非基例，literal 除外）
//   - next/05 §5.3 TreeOnly 归纳与非树宿主禁令
//   - core/00 §11 A12 受限宿主表
//
// 答案三态：
//   yes      类型层为真（含封闭表 D/V 策略的类型层保守答案——保守方向即规范答案，
//            构造点收窄属调用方语境，本模块只给类型层结论）
//   no       类型层为假（含 R/P/E 策略——构造点拒绝或须构造点证明的类型层结论）
//   deferred 判定推迟：裸类型形参按良构谓词归实例化（next/01 §4.1 K1 第 4 条），
//            未解析名与自递归类型按未知处理（不出结论，Q4 口径）
//
// 谓词按归纳方向分两族：OR 族（含……即为真：IsView / TreeOnly / DomainBound /
// MayContainStrongGc / NeedsDrop）取 orAny；AND 族（全体成员满足：ArenaStorable /
// Send / Sync）取 andAll。
// ============================================================================

import { nomName } from "./type_names.ts";
import { canonicalErrorSpecKey, formatFnErrorSuffix, formatFnParamKey } from "./type_subst.ts";
import { AUTO_MARKER_TRAITS, BUILTIN_TRAITS } from "./builtins.ts";
import {
  expandTypeParamConstraints,
  resolveAbstractTypeBounds,
  type BoundAliasContext,
} from "./bound_alias.ts";

// 缺省回退上下文（无用户 trait 与用户别名）：缺 userTraitSupertraits 时按失败关闭处理（只会多拒、不会放过）
const FALLBACK_BOUND_ALIAS_CTX: BoundAliasContext = {
  typeSets: new Map(),
  boundAliases: new Map(),
  valueAliases: new Map(),
  isTraitKey: (k) => BUILTIN_TRAITS.has(k) || AUTO_MARKER_TRAITS.has(k),
};
import type {
  EnumDecl, ErrorDecl, ErrorSpec, Expr, FieldDecl, Pattern, StructDecl, TraitDecl, TypeAliasDecl, TypeExpr, TypeName, TypeParam,
} from "../core/ast.ts";

export type PredAnswer = "yes" | "no" | "deferred";
const YES: PredAnswer = "yes";
const NO: PredAnswer = "no";
const DEF: PredAnswer = "deferred";

/** 声明索引：谓词只需结构访问；由调用方（decl_check / 测试夹具）供给 */
export interface PredIndex {
  /** 具名 struct（含泛型形参声明，用于实例化代换） */
  struct(name: string): StructDecl | undefined;
  /** 具名 enum 或具名 error（变体载荷归纳） */
  enum(name: string): EnumDecl | ErrorDecl | undefined;
  /** 可选：具名值类型别名（单目标 TypeAliasDecl），展开后归纳谓词 */
  typeAlias?(name: string): TypeAliasDecl | undefined;
  /** 可选：具名 trait 声明表（供关联类型投影按唯一入口展开 AssocTypeDecl 约束） */
  readonly traits?: ReadonlyMap<string, TraitDecl>;
  /** 可选：具体关联类型投影（如 `Own.Item` / `Foo<i64>.Item`）归一入口，由调用方接入 resolveAssocChain 单源 */
  readonly resolveAssoc?: (t: TypeName) => TypeExpr | null;
  /** 可选：查询结构体是否带指定声明属性（含配对 .jni 继承；FFI-1 `@safe_send`/`@safe_sync`） */
  hasStructAttr?(name: string, attr: string): boolean;
  /** 该类型是否定义了 `fn drop(own self)`（含 impl 内） */
  hasUserDrop(name: string): boolean;
  /** 当前泛型作用域的形参约束：`T` -> 约束名集合（`T: TrivialCopy + Send`） */
  typeParams: ReadonlyMap<string, ReadonlySet<string>>;
  /** P-32：约束别名展开上下文（由 decl_index 或调用方提供） */
  readonly boundAliasCtx?: BoundAliasContext;
}

export const EMPTY_INDEX: PredIndex = {
  struct: () => undefined,
  enum: () => undefined,
  hasUserDrop: () => false,
  typeParams: new Map(),
};

/** decl_check 声明索引的结构视图（`methods` 键为 `"Type.name"`） */
export interface DeclIndexLike {
  readonly structs: ReadonlyMap<string, StructDecl>;
  readonly enums: ReadonlyMap<string, EnumDecl | ErrorDecl>;
  readonly typeAliases?: ReadonlyMap<string, TypeAliasDecl>;
  readonly traits?: ReadonlyMap<string, TraitDecl>;
  readonly resolveAssoc?: (t: TypeName) => TypeExpr | null;
  readonly boundAliasCtx?: BoundAliasContext;
  readonly hasStructAttr?: (name: string, attr: string) => boolean;
  readonly methods: ReadonlyMap<string, { readonly kind: "FnDecl"; readonly params: readonly { readonly isSelf: boolean; readonly mode: "mut" | "own" | null }[] }>;
}

/** 由声明索引组装基础 PredIndex；`hasUserDrop` 与 desugar 同口径：`impl T { fn drop(own self) }` */
export function baseIndex(idx: DeclIndexLike): PredIndex {
  return {
    struct: (n) => idx.structs.get(n),
    enum: (n) => idx.enums.get(n),
    typeAlias: (n) => idx.typeAliases?.get(n),
    traits: idx.traits,
    resolveAssoc: idx.resolveAssoc,
    hasStructAttr: idx.hasStructAttr,
    hasUserDrop: (n) => {
      const m = idx.methods.get(`${n}.drop`);
      return m !== undefined && m.params[0]?.isSelf === true && m.params[0]?.mode === "own";
    },
    typeParams: new Map(),
    boundAliasCtx: idx.boundAliasCtx,
  };
}

/** 叠加当前泛型作用域：`fn f<T: Send>(…)` / `struct S<T>` 的形参 → 约束名集合 */
export function withTypeParams(ix: PredIndex, params: readonly TypeParam[]): PredIndex {
  if (params.length === 0) return ix;
  const typeParams = new Map<string, ReadonlySet<string>>(ix.typeParams);
  const bctx = ix.boundAliasCtx ?? FALLBACK_BOUND_ALIAS_CTX;
  for (const p of params) {
    const exp = expandTypeParamConstraints(p, bctx);
    const merged = new Set<string>(exp.traitKeys);
    for (const m of exp.markerNames) merged.add(m);
    for (const tr of exp.traits) merged.add(tr.node.path.join("."));
    typeParams.set(p.name, merged);
  }
  return { ...ix, typeParams };
}

// ---------------- 名表 ----------------

const SCALARS = new Set([
  "i8", "u8", "bool", "i16", "u16", "i32", "u32", "f32", "char",
  "i64", "u64", "f64", "isize", "usize", "Ordering", "FaultCode",
]);
/** P-02 §6.1（R-4 = A）：全位模式合法的 FfiSafe 数值标量（明确排除 bool / char / Ordering / FaultCode） */
const FFI_SAFE_SCALARS = new Set([
  "i8", "i16", "i32", "i64", "u8", "u16", "u32", "u64", "f32", "f64", "isize", "usize",
]);
/** next/02 §5.1 第 8 行（P-36 Q9 = A / P-39 Q3 = A，台账 D339）：内建白盒容器仅限 Vec / SlotBuf / InlineBuf，纯 .jn 标准库容器（VecDeque / HashMap / LruCache）按第 6 行普通 struct 字段归纳 */
export const WHITE_BOX: ReadonlySet<string> = new Set(["Vec", "SlotBuf", "InlineBuf"]);
/** 设计卡 FC-1：仅未被用户同名声明遮蔽且非带模块 declKey 的内建白盒容器才走白盒规则 */
function isBuiltinWhiteBox(ix: PredIndex, t: TypeName, n: string): boolean {
  return WHITE_BOX.has(n)
    && (t.declKey === undefined || !t.declKey.includes(":"))
    && ix.struct(n) === undefined
    && ix.enum(n) === undefined
    && ix.typeAlias?.(n) === undefined;
}
/** 内建白盒容器的类型实参（InlineBuf<T, const N> 仅取元素类型实参 T，忽略第 2 位常量泛型实参 N/K） */
function whiteBoxArgs(t: TypeName, n: string): readonly TypeExpr[] {
  if (n === "InlineBuf") {
    const raw = t.segArgs[t.segArgs.length - 1] ?? [];
    return raw.length > 0 && raw[0]!.kind !== "TypeConstArg" ? [raw[0]!] : [];
  }
  return lastArgs(t);
}
/** P-39-3（FFI-1）：仅未被用户同名声明遮蔽的内建零尺寸标记 Phantom<T> 走全谓词穿透（允许 idx.structs 装入带 @builtin 的内建声明） */
function isBuiltinPhantom(ix: PredIndex, t: TypeName, n: string): boolean {
  if (n !== "Phantom" || (t.declKey !== undefined && t.declKey.includes(":"))) return false;
  const st = ix.struct(n);
  if (st !== undefined && !(st.attrs?.some((a) => a.name === "builtin") ?? false)) return false;
  return ix.enum(n) === undefined && ix.typeAlias?.(n) === undefined;
}
function structHasAttr(ix: PredIndex, name: string, attr: string): boolean {
  if (ix.hasStructAttr !== undefined) return ix.hasStructAttr(name, attr);
  const st = ix.struct(name);
  return st?.attrs?.some((a) => a.name === attr) ?? false;
}
function expandSingleAlias(ix: PredIndex, t: TypeExpr): TypeExpr {
  let cur = t;
  const seen = new Set<string>();
  while (cur.kind === "TypeName") {
    const assoc = resolveConcreteAssoc(ix, cur);
    if (assoc !== null) { cur = assoc; continue; }
    const n = nomName(cur);
    if (seen.has(n)) break;
    const ta = ix.typeAlias?.(n);
    if (ta === undefined || ta.targets.length !== 1) break;
    seen.add(n);
    cur = subst(ta.targets[0]!, declEnv(ta.typeParams, lastArgs(cur)));
  }
  return cur;
}
/** P-02 §4.4：仅结构体直接字段（展开单目标别名后）为 raw / raw(mut) / raw? / raw(mut)? 时才受 @safe_send / @safe_sync 豁免 */
function isDirectRawFieldType(ix: PredIndex, t: TypeExpr): boolean {
  const exp = expandSingleAlias(ix, t);
  if (exp.kind === "TypeRef" && exp.ctor === "raw") return true;
  if (exp.kind === "TypeNullable") {
    const inner = expandSingleAlias(ix, exp.inner);
    return inner.kind === "TypeRef" && inner.ctor === "raw";
  }
  return false;
}
/** 结构化复合内建类型（Structural(T)）：所有权、NeedsDrop 与 G_S 边穿透按类型实参递归归纳 */
export const STRUCTURAL_BUILTIN: ReadonlySet<string> = new Set(["Option", "Result", "SlotPut", "Range", "RangeInclusive"]);
/** 第 16‴ 行：锁守卫族（运行期守卫值；TreeOnly 基例只含 borrow / 冷 Fiber） */
const LOCK_GUARDS = new Set([
  "AsyncMutexGuard", "SpinLockGuard", "OsMutexGuard", "OsRwLockReadGuard", "OsRwLockWriteGuard",
]);
/** 第 16′ 行互斥锁（Send/Sync ⇔ Send(T)）与 16″ 行读写锁（⇔ Send(T)∧Sync(T)） */
const MUTEX_TYPES = new Set(["AsyncMutex", "OsMutex", "SpinLock"]);
/** 第 14′ 行：LocalChannel 两端为域绑定基例 */
const LOCAL_CHANNEL_ENDS = new Set(["LocalSender", "LocalReceiver", "LocalChannel"]);
/** 第 14 行：跨域端点，Send ⇔ Send(T) ∧ Send(E) */
const CHANNEL_ENDS = new Set(["Sender", "Receiver", "CompletionSender", "CompletionFuture", "Channel"]);
/** 第 15 行路由句柄与第 16 行同步原语：Send ∧ Sync */
const SEND_SYNC_BUILTINS = new Set(["SyncContext", "WorkPool", "Atomic", "WaitGroup", "StringBuf"]);
/** resolver 认识但特性未放开的延迟域属主名（next/02–06 各卷的域属主与同步原语）；类型位出现即 E0109 域 */
export const DEFERRED_HOSTS: ReadonlySet<string> = new Set([
  "FiberScope", "Fiber", "ThreadLocal", "FiberLocal",
  "AsyncMutex", "OsMutex", "SpinLock",
  "AsyncMutexGuard", "SpinLockGuard", "OsMutexGuard", "OsRwLockReadGuard", "OsRwLockWriteGuard",
  "LocalSender", "LocalReceiver", "LocalChannel",
  "Sender", "Receiver", "CompletionSender", "CompletionFuture", "Channel",
  "SyncContext", "WorkPool", "Atomic", "WaitGroup",
]);
/** 判定某类型名是否为内建 v0.4 延迟宿主：带模块声明键（含 `:`）的用户同名声明按普通用户类型放行（D301） */
export function isBuiltinDeferredHost(t: TypeName): boolean {
  if (t.declKey !== undefined && t.declKey.includes(":")) return false;
  return DEFERRED_HOSTS.has(nomName(t));
}
/** resolver 认识但特性未放开的延迟域内建错误名（next/02–05 各卷）；类型位置（`! HandleError`、`err(HandleError)`）出现不报未声明，特性回归时进 next/10 */
export const DEFERRED_ERRORS: ReadonlySet<string> = new Set(["ChannelError", "SyncError", "TaskError"]);
/** 内建错误枚举：与具名 error 同规则（Send 恒真，载荷平凡） */
const BUILTIN_ERRORS = new Set(["BoundsError", "CastError", "StrError", "FmtError", "HandleError", "ArenaError", ...DEFERRED_ERRORS]); // HandleError(S2.2-1) / ArenaError(S2.3-1a) / FmtError(P06-2) 放开
/** 域槽描述符：槽内值不属槽本身成员，按类型实参归纳（E0713 由载荷检查另行承担） */
const SLOT_TYPES = new Set(["FiberLocal", "ThreadLocal"]);

// ---------------- 三态代数 ----------------

function andAll(xs: readonly PredAnswer[]): PredAnswer {
  if (xs.includes(NO)) return NO;
  if (xs.includes(DEF)) return DEF;
  return YES;
}
function orAny(xs: readonly PredAnswer[]): PredAnswer {
  if (xs.includes(YES)) return YES;
  if (xs.includes(DEF)) return DEF;
  return NO;
}

// ---------------- 小工具 ----------------

/** 末段泛型实参，跳过常量泛型实参（TypeConstArg 非类型） */
function lastArgs(t: TypeName): readonly TypeExpr[] {
  return (t.segArgs[t.segArgs.length - 1] ?? []).filter((a) => a.kind !== "TypeConstArg");
}
const EMPTY_BOUND_SET: ReadonlySet<string> = new Set();
/**
 * 抽象类型（裸类型形参 `T`、`Self`、抽象关联类型投影 `T.Item`/`Self.Item`/`T.It.Item`）与未归一具体投影的唯一约束判定入口：
 * - 命中作用域内形参或以其为根的抽象投影：复用 `bound_alias.ts#resolveAbstractTypeBounds` 返回规范约束集（含联合候选推导出的自动标记）；
 * - 作用域外未归一投影（`declKey === undefined && path.length >= 2` 或 `declSegs < path.length`）：一律不落入 `nomName(t)` / `foldNamed`（防止与同名 `struct Item` 或宿主结构体碰撞），按 `"unresolved_proj"` 失败关闭。
 */
function abstractParamBounds(ix: PredIndex, t: TypeName): ReadonlySet<string> | "unresolved_proj" | null {
  if (t.declKey !== undefined && t.declSegs !== undefined && t.declSegs < t.path.length) {
    return "unresolved_proj";
  }
  if (t.declKey !== undefined) return null;
  const res = resolveAbstractTypeBounds(t, ix.typeParams, ix.traits, ix.boundAliasCtx ?? FALLBACK_BOUND_ALIAS_CTX);
  if (res !== null) {
    if (!res.isProj) return res.traitKeys;
    const merged = new Set<string>(res.traitKeys);
    for (const m of res.markerNames) merged.add(m);
    if (res.rawUnionTypes !== null && res.rawUnionTypes.length > 0) {
      const emptyIx: PredIndex = { ...ix, typeParams: new Map() };
      const allNonView = res.rawUnionTypes.every((c) => nonViewType(emptyIx, c, true) === YES);
      const allBoxable = res.rawUnionTypes.every((c) => boxableType(emptyIx, c, true) === YES);
      const allTrivial = res.rawUnionTypes.every((c) => trivialCopyType(emptyIx, c) === YES);
      const allShared = res.rawUnionTypes.every((c) => sharedValueType(emptyIx, c) === YES);
      const allUnique = res.rawUnionTypes.every((c) => uniqueMoveType(emptyIx, c) === YES);
      const allSend = res.rawUnionTypes.every((c) => sendType(emptyIx, c) === YES);
      const allSync = res.rawUnionTypes.every((c) => syncType(emptyIx, c) === YES);
      const allArena = res.rawUnionTypes.every((c) => arenaStorableType(emptyIx, c) === YES);
      const allFfiSafe = res.rawUnionTypes.every((c) => ffiSafeType(emptyIx, c) === YES);
      if (allNonView) merged.add("NonView");
      if (allBoxable) merged.add("Boxable");
      if (allTrivial) merged.add("TrivialCopy");
      if (allShared) merged.add("SharedValue");
      if (allUnique) merged.add("UniqueMove");
      if (allSend) merged.add("Send");
      if (allSync) merged.add("Sync");
      if (allArena) merged.add("ArenaStorable");
      if (allFfiSafe) merged.add("FfiSafe");
    }
    return merged;
  }
  if (t.path.length >= 2) return "unresolved_proj";
  return null;
}
function resolveConcreteAssoc(ix: PredIndex, t: TypeName): TypeExpr | null {
  if (t.declKey !== undefined && t.declSegs !== undefined && t.declSegs < t.path.length && ix.resolveAssoc !== undefined) {
    return ix.resolveAssoc(t);
  }
  return null;
}
function isParam(ix: PredIndex, t: TypeName): ReadonlySet<string> | null {
  const r = abstractParamBounds(ix, t);
  if (r === "unresolved_proj") return EMPTY_BOUND_SET;
  return r;
}
function isErased(t: TypeExpr): boolean {
  return t.kind === "TypeRef" && (t.inner.kind === "TypeDyn" || t.inner.kind === "TypeFn");
}
/** shared(m) 的模态；裸 `shared T` 为规范形 readonly（W0302） */
function sharedMode(params: readonly string[]): string {
  return params.find((p) => p === "mutex" || p === "rwlock" || p === "atomic") ?? "readonly";
}

// ---------------- 类型实参代换（实例化归纳用） ----------------

function subst(t: TypeExpr, env: ReadonlyMap<string, TypeExpr>): TypeExpr {
  switch (t.kind) {
    case "TypeName": {
      if (t.declKey === undefined && t.path.length === 1) {
        const hit = env.get(t.path[0]);
        if (hit !== undefined) return hit;
      }
      if (t.declKey === undefined && t.path.length >= 2) {
        const hit = env.get(t.path[0]);
        if (hit !== undefined && hit.kind === "TypeName") {
          const restSegArgs = t.segArgs.map((as) => as.map((a) => subst(a, env)));
          return {
            ...t,
            path: [...hit.path, ...t.path.slice(1)],
            segArgs: [...hit.segArgs, ...restSegArgs.slice(1)],
            declKey: hit.declKey,
            declSegs: hit.declKey !== undefined ? (hit.declSegs ?? hit.path.length) : undefined,
          };
        }
      }
      return { ...t, segArgs: t.segArgs.map((as) => as.map((a) => subst(a, env))) };
    }
    case "TypeNullable": return { ...t, inner: subst(t.inner, env) };
    case "TypeRef": return { ...t, inner: subst(t.inner, env) };
    case "TypeArray": return { ...t, elem: subst(t.elem, env) };
    case "TypeSlice": return { ...t, elem: subst(t.elem, env) };
    case "TypeTuple": return { ...t, items: t.items.map((i) => subst(i, env)) };
    case "TypeFn": return { ...t, params: t.params.map((p) => subst(p, env)), ret: { ...t.ret, type: subst(t.ret.type, env) } };
    case "TypeDyn": return { ...t, target: subst(t.target, env) as TypeName };
    case "TypeResult": return { ...t, ok: subst(t.ok, env) };
    case "TypeConstArg":
      return t;
  }
}

/** 具名声明的形参 → 实参代换表（按位置对齐，常量形参除外） */
function declEnv(params: readonly TypeParam[], args: readonly TypeExpr[]): Map<string, TypeExpr> {
  const typeParamsOnly = params.filter((p) => !p.isConst);
  const env = new Map<string, TypeExpr>();
  for (let i = 0; i < typeParamsOnly.length && i < args.length; i++) {
    env.set(typeParamsOnly[i].name, args[i]);
  }
  return env;
}

/** 具名声明的一个组成部分及其在声明里的称呼（`TrivialCopy` 点名位置用，D124） */
interface NamedPart { readonly label: string; readonly type: TypeExpr }

function structMemberParts(s: StructDecl): NamedPart[] {
  return s.members.filter((m): m is FieldDecl => m.kind === "FieldDecl")
    .map((f) => ({ label: `字段 \`${f.name}\``, type: f.type }));
}
function enumPayloadParts(e: EnumDecl | ErrorDecl): NamedPart[] {
  return e.variants.flatMap((v) => [
    ...(v.tuplePayload ?? []).map((t, i) => ({ label: `变体 \`${v.name}\` 的第 ${i + 1} 个载荷`, type: t })),
    ...(v.recordPayload ?? []).map((f) => ({ label: `变体 \`${v.name}\` 的字段 \`${f.name}\``, type: f.type })),
  ]);
}

/** TypeResult `T ! E` 合取部分：ok 类型 + 各错误目标（`!`/`! AnyError` 为 AnyError） */
function resultParts(t: Extract<TypeExpr, { kind: "TypeResult" }>): TypeExpr[] {
  const e: ErrorSpec = t.error;
  if (e.kind === "ErrorSingle") return [t.ok, e.target];
  if (e.kind === "ErrorUnion") return [t.ok, ...e.targets];
  const anyErr: TypeName = { kind: "TypeName", path: ["AnyError"], segArgs: [[]], span: e.span };
  return [t.ok, anyErr];
}

/** 具名声明各部分类型（实参代换后）：未知名 null；自递归或超深命中 CYCLIC */
const CYCLIC: unique symbol = Symbol("cyclic");
const MAX_PRED_DEPTH = 16;

function predInstKey(t: TypeExpr): string {
  switch (t.kind) {
    case "TypeName": {
      const args = lastArgs(t);
      const base = nomName(t);
      return args.length === 0 ? base : `${base}<${args.map((a) => predInstKey(a)).join(",")}>`;
    }
    case "TypeNullable": return `(${predInstKey(t.inner)})?`;
    case "TypeRef": return `${t.ctor}(${t.params.join(",")}) ${predInstKey(t.inner)}`;
    case "TypeArray": return `[${t.len}]${predInstKey(t.elem)}`;
    case "TypeSlice": return `${t.mutable ? "mut " : ""}[]${predInstKey(t.elem)}`;
    case "TypeTuple": return `(${t.items.map((x) => predInstKey(x)).join(",")})`;
    case "TypeDyn": return `${t.mode === "mut" ? "mut " : ""}dyn ${predInstKey(t.target)}`;
    case "TypeResult": return `${predInstKey(t.ok)}${formatFnErrorSuffix(canonicalErrorSpecKey(t.error))}`;
    case "TypeFn": {
      const ps = t.params.map((p, i) => formatFnParamKey(t.paramModes[i], predInstKey(p))).join(",");
      const retStr = t.ret.type.kind === "TypeFn" ? `(${predInstKey(t.ret.type)})` : predInstKey(t.ret.type);
      return `fn(${ps})->${retStr}${formatFnErrorSuffix(canonicalErrorSpecKey(t.ret.error))}`;
    }
    case "TypeConstArg": return t.expr.kind === "LiteralExpr" ? `#${t.expr.value}` : `#${t.expr.kind}`;
  }
}

function namedPartsLabeled(
  ix: PredIndex, t: TypeName, seen: Set<string>,
): NamedPart[] | null | typeof CYCLIC {
  const name = nomName(t);
  const instKey = predInstKey(t);
  if (seen.has(instKey) || seen.size >= MAX_PRED_DEPTH) return CYCLIC;
  const sub = (parts: NamedPart[], env: ReadonlyMap<string, TypeExpr>): NamedPart[] =>
    parts.map((p) => ({ label: p.label, type: subst(p.type, env) }));
  const st = ix.struct(name);
  if (st !== undefined) {
    seen.add(instKey);
    return sub(structMemberParts(st), declEnv(st.typeParams, lastArgs(t)));
  }
  const en = ix.enum(name);
  if (en !== undefined) {
    seen.add(instKey);
    return sub(enumPayloadParts(en), en.kind === "EnumDecl" ? declEnv(en.typeParams, lastArgs(t)) : new Map());
  }
  const ta = ix.typeAlias?.(name);
  if (ta !== undefined && ta.targets.length === 1) {
    seen.add(instKey);
    const env = declEnv(ta.typeParams, lastArgs(t));
    return [{ label: "别名目标", type: subst(ta.targets[0]!, env) }];
  }
  return null;
}
/** 只要类型的版本：全部谓词折叠走这个，与点名走同一份枚举 */
function namedParts(
  ix: PredIndex, t: TypeName, seen: Set<string>,
): TypeExpr[] | null | typeof CYCLIC {
  const parts = namedPartsLabeled(ix, t, seen);
  return parts === null || parts === CYCLIC ? parts : parts.map((p) => p.type);
}

type PredCtx = { ix: PredIndex; seen: Set<string>; strictParams?: boolean };
type P = (ctx: PredCtx, t: TypeExpr) => PredAnswer;

/**
 * 具名声明折叠：代换出各部分类型后对每部分递归求值再合并。
 * `seen` 记当前祖先链（按结构实例化键，限深 16）——成员求值期间保持，求值完释放，供兄弟位置复用；
 * 自递归命中 CYCLIC 与未知名一样给 DEF（不出结论）。
 */
function foldNamed(ctx: PredCtx, t: TypeName, pred: P, comb: (xs: readonly PredAnswer[]) => PredAnswer): PredAnswer {
  const parts = namedParts(ctx.ix, t, ctx.seen);
  if (parts === null || parts === CYCLIC) return DEF;
  const ans = parts.map((p) => pred(ctx, p));
  ctx.seen.delete(predInstKey(t));
  return comb(ans);
}

// ---------------- 形参抽象答案（next/01 §4.1 K1） ----------------

/**
 * 类型形参 T 的谓词答案。无约束形参：良构谓词推迟实例化（DEF）；
 * NeedsDrop 按 K1 保守 UniqueMove∧NeedsDrop 取 YES；Send / Sync 只有
 * 声明对应约束才放行（§5.1 第 12 行）。多约束取合取。
 */
/**
 * 约束集合是否排除视图（单源判定，供 `predicates.paramAnswer("isView")` 与 `ownership_checker.viewParams` 共用）：
 * `Boxable` / `Send` / `Sync` / `SharedValue` / `TrivialCopy` 在 `marker.jni` 均声明 `: NonView`，
 * 经 `bound_alias.ts` 传递闭包（含用户 `trait Tr: NonView`）后，凡排除视图的约束必含 `NonView`。
 */
export function boundsExcludeView(bounds: ReadonlySet<string> | readonly string[]): boolean {
  if ("has" in bounds) return (bounds as ReadonlySet<string>).has("NonView");
  return (bounds as readonly string[]).includes("NonView");
}

function paramAnswer(pred: PredName, bounds: ReadonlySet<string>): PredAnswer {
  switch (pred) {
    case "isView":
      return boundsExcludeView(bounds) ? NO : DEF;
    case "treeOnly":
      // guard / 冷 Fiber 均 ¬Send∧¬Sync∧¬TrivialCopy
      return bounds.has("Send") || bounds.has("Sync") || bounds.has("TrivialCopy") ? NO : DEF;
    case "domainBound":
      return bounds.has("Send") || bounds.has("Sync") ? NO : DEF;
    case "arenaStorable":
      // P-33 §9.2（2026-11-23 拍板，S2.3-1a 落地）：约束闭包含 ArenaStorable 答 yes，否则答 no（TrivialCopy 不蕴含 ArenaStorable）
      return bounds.has("ArenaStorable") ? YES : NO;
    case "mayContainStrongGc":
      return bounds.has("TrivialCopy") || bounds.has("Send") || bounds.has("Sync") ? NO : DEF;
    case "needsDrop":
      return bounds.has("TrivialCopy") ? NO : YES; // K1：默认 UniqueMove∧NeedsDrop
    case "send":
      return bounds.has("Send") ? YES : NO;
    case "sync":
      return bounds.has("Sync") ? YES : NO;
    case "ffiSafe":
      return bounds.has("FfiSafe") ? YES : NO;
  }
}

// ---------------- 谓词本体 ----------------

export type PredName =
  | "isView" | "treeOnly" | "domainBound" | "arenaStorable"
  | "mayContainStrongGc" | "needsDrop" | "send" | "sync" | "ffiSafe";

const isView: P = (ctx, t) => {
  switch (t.kind) {
    case "TypeSlice": case "TypeFn": case "TypeDyn": return YES;
    case "TypeNullable": return isView(ctx, t.inner);
    case "TypeArray": return isView(ctx, t.elem);
    case "TypeTuple": return orAny(t.items.map((i) => isView(ctx, i)));
    case "TypeResult": return orAny(resultParts(t).map((p) => isView(ctx, p)));
    case "TypeConstArg": return NO;
    case "TypeRef": return NO; // 全部引用构造器都不是视图（borrow 是 guard 值；arena 2026-10-23 起非视图）
    case "TypeName": {
      const assoc = resolveConcreteAssoc(ctx.ix, t);
      if (assoc !== null) return isView(ctx, assoc);
      const b = isParam(ctx.ix, t);
      if (b !== null) {
        const ans = paramAnswer("isView", b);
        return ctx.strictParams && ans === DEF ? YES : ans;
      }
      const n = nomName(t);
      if (n === "str") return YES;
      if (n === "Fiber") return YES; // §4.3 V：有借用时为视图，类型层保守真
      if (SCALARS.has(n) || n === "literal" || n === "String" || n === "void" || n === "never") return NO;
      if (n === "AnyError" || BUILTIN_ERRORS.has(n)) return NO;
      // 封闭族（§1.1：str / []T / fn + 结构传染）之外的不透明内建名义型不是视图：
      // 锁守卫是临界区借用值但不在视图族（逃逸另有 E0709 承担）；域属主 / 锁 / 同步原语
      // 与通道端点 / 域槽均为拥有句柄（载荷经缓冲流动，非端点成员）
      if (n === "BumpArena" || n === "FiberScope" || MUTEX_TYPES.has(n) || SEND_SYNC_BUILTINS.has(n)
        || LOCK_GUARDS.has(n) || LOCAL_CHANNEL_ENDS.has(n) || CHANNEL_ENDS.has(n) || SLOT_TYPES.has(n)) return NO;
      if (isBuiltinPhantom(ctx.ix, t, n)) return NO; // Phantom<T: NonView> 恒非视图
      if (isBuiltinWhiteBox(ctx.ix, t, n)) {
        return orAny(whiteBoxArgs(t, n).map((a) => isView(ctx, a)));
      }
      if (STRUCTURAL_BUILTIN.has(n)) {
        return orAny(lastArgs(t).map((a) => isView(ctx, a)));
      }
      return foldNamed(ctx, t, isView, orAny);
    }
  }
};

const treeOnly: P = (ctx, t) => {
  switch (t.kind) {
    case "TypeSlice": return treeOnly(ctx, t.elem);
    case "TypeFn": case "TypeDyn": return YES; // 捕获 / 具体类型不可见，guard 可进入 → 保守真
    case "TypeNullable": return treeOnly(ctx, t.inner);
    case "TypeArray": return treeOnly(ctx, t.elem);
    case "TypeTuple": return orAny(t.items.map((i) => treeOnly(ctx, i)));
    case "TypeResult": return orAny(resultParts(t).map((p) => treeOnly(ctx, p)));
    case "TypeConstArg": return NO;
    case "TypeRef": {
      if (t.ctor === "borrow") return YES; // §5.3 基例：guard
      if (t.ctor === "handle" || t.ctor === "raw") return NO; // handle(own)/handle/raw 均非 TreeOnly（P-02 §3.2 #4）
      if (isErased(t)) return NO; // §4.3 R：擦除点拒绝 TreeOnly 内容
      return treeOnly(ctx, t.inner); // heap U / gc U / shared U 等按实参归纳
    }
    case "TypeName": {
      const assoc = resolveConcreteAssoc(ctx.ix, t);
      if (assoc !== null) return treeOnly(ctx, assoc);
      const b = isParam(ctx.ix, t); if (b !== null) return paramAnswer("treeOnly", b);
      const n = nomName(t);
      if (n === "Fiber") return YES; // §4.3 F：冷 Fiber 恒为树形
      if (SCALARS.has(n) || n === "str" || n === "literal" || n === "String" || n === "void" || n === "never") return NO;
      if (n === "AnyError" || BUILTIN_ERRORS.has(n)) return NO;
      if (n === "BumpArena" || LOCK_GUARDS.has(n)) return NO; // BumpArena 是域属主而非守卫；锁守卫未列入基例
      if (isBuiltinWhiteBox(ctx.ix, t, n)) {
        return orAny(whiteBoxArgs(t, n).map((a) => treeOnly(ctx, a)));
      }
      if (isBuiltinPhantom(ctx.ix, t, n) || CHANNEL_ENDS.has(n) || LOCAL_CHANNEL_ENDS.has(n) || SLOT_TYPES.has(n) || MUTEX_TYPES.has(n)
        || SEND_SYNC_BUILTINS.has(n) || STRUCTURAL_BUILTIN.has(n) || n === "FiberScope") {
        return orAny(lastArgs(t).map((a) => treeOnly(ctx, a)));
      }
      return foldNamed(ctx, t, treeOnly, orAny);
    }
  }
};

const domainBound: P = (ctx, t) => {
  switch (t.kind) {
    case "TypeSlice": return domainBound(ctx, t.elem);
    case "TypeFn": case "TypeDyn": return YES; // 栈闭包捕获 / dyn 具体类型可含域绑定
    case "TypeNullable": return domainBound(ctx, t.inner);
    case "TypeArray": return domainBound(ctx, t.elem);
    case "TypeTuple": return orAny(t.items.map((i) => domainBound(ctx, i)));
    case "TypeResult": return orAny(resultParts(t).map((p) => domainBound(ctx, p)));
    case "TypeConstArg": return NO;
    case "TypeRef": {
      switch (t.ctor) {
        case "gc": case "arena": case "handle": case "borrow": return YES; // §5.1 定义基例
        case "shared": return NO; // 跨域通道本身不绑定域（载荷经 Send/Sync 另行约束）
        case "raw": return NO; // 外来指针非域绑定（第 3 行未列）
        case "heap": return isErased(t) ? YES : domainBound(ctx, t.inner); // §4.3 D：heap dyn/fn 保守真
      }
    }
    case "TypeName": {
      const assoc = resolveConcreteAssoc(ctx.ix, t);
      if (assoc !== null) return domainBound(ctx, assoc);
      const b = isParam(ctx.ix, t); if (b !== null) return paramAnswer("domainBound", b);
      const n = nomName(t);
      if (n === "Fiber") return YES; // §4.3 D：保守真
      if (n === "BumpArena") return YES; // §5.1 定义基例
      if (LOCAL_CHANNEL_ENDS.has(n)) return YES; // §5.1 定义基例
      if (SCALARS.has(n) || n === "str" || n === "literal" || n === "String" || n === "void" || n === "never") return NO;
      if (n === "AnyError" || BUILTIN_ERRORS.has(n)) return NO;
      if (isBuiltinWhiteBox(ctx.ix, t, n)) {
        return orAny(whiteBoxArgs(t, n).map((a) => domainBound(ctx, a)));
      }
      if (isBuiltinPhantom(ctx.ix, t, n) || CHANNEL_ENDS.has(n) || SLOT_TYPES.has(n) || MUTEX_TYPES.has(n)
        || SEND_SYNC_BUILTINS.has(n) || STRUCTURAL_BUILTIN.has(n) || n === "FiberScope" || LOCK_GUARDS.has(n)) {
        return orAny(lastArgs(t).map((a) => domainBound(ctx, a)));
      }
      return foldNamed(ctx, t, domainBound, orAny);
    }
  }
};

const mayContainStrongGc: P = (ctx, t) => {
  switch (t.kind) {
    case "TypeSlice": return mayContainStrongGc(ctx, t.elem);
    case "TypeFn": case "TypeDyn": return YES; // 捕获 / 具体类型可含 gc
    case "TypeNullable": return mayContainStrongGc(ctx, t.inner);
    case "TypeArray": return mayContainStrongGc(ctx, t.elem);
    case "TypeTuple": return orAny(t.items.map((i) => mayContainStrongGc(ctx, i)));
    case "TypeResult": return orAny(resultParts(t).map((p) => mayContainStrongGc(ctx, p)));
    case "TypeConstArg": return NO;
    case "TypeRef": {
      switch (t.ctor) {
        case "gc": return t.params.includes("weak") ? NO : YES; // 弱引用不持强边；gc dyn/fn F：真
        case "heap": return isErased(t) ? YES : mayContainStrongGc(ctx, t.inner); // §4.3 D
        case "shared": return mayContainStrongGc(ctx, t.inner);
        case "arena": case "handle": case "borrow": case "raw": return NO; // 值本身不持强 gc 边
      }
    }
    case "TypeName": {
      const assoc = resolveConcreteAssoc(ctx.ix, t);
      if (assoc !== null) return mayContainStrongGc(ctx, assoc);
      const b = isParam(ctx.ix, t); if (b !== null) return paramAnswer("mayContainStrongGc", b);
      const n = nomName(t);
      if (n === "Fiber") return NO; // §4.3 F：帧创建时自登记根
      if (SCALARS.has(n) || n === "str" || n === "literal" || n === "String" || n === "void" || n === "never") return NO;
      if (n === "AnyError" || BUILTIN_ERRORS.has(n) || n === "BumpArena" || LOCAL_CHANNEL_ENDS.has(n) || LOCK_GUARDS.has(n)) return NO;
      if (isBuiltinWhiteBox(ctx.ix, t, n)) {
        return orAny(whiteBoxArgs(t, n).map((a) => mayContainStrongGc(ctx, a)));
      }
      if (isBuiltinPhantom(ctx.ix, t, n) || CHANNEL_ENDS.has(n) || SLOT_TYPES.has(n) || MUTEX_TYPES.has(n)
        || SEND_SYNC_BUILTINS.has(n) || STRUCTURAL_BUILTIN.has(n) || n === "FiberScope") {
        return orAny(lastArgs(t).map((a) => mayContainStrongGc(ctx, a)));
      }
      return foldNamed(ctx, t, mayContainStrongGc, orAny);
    }
  }
};

const needsDrop: P = (ctx, t) => {
  switch (t.kind) {
    case "TypeSlice": case "TypeDyn": return NO; // 视图与借用无析构义务
    case "TypeFn": return YES; // 环境盒可持 own 捕获，类型层保守真
    case "TypeNullable": return needsDrop(ctx, t.inner);
    case "TypeArray": return needsDrop(ctx, t.elem);
    case "TypeTuple": return orAny(t.items.map((i) => needsDrop(ctx, i)));
    case "TypeResult": return orAny(resultParts(t).map((p) => needsDrop(ctx, p)));
    case "TypeConstArg": return NO;
    case "TypeRef": {
      switch (t.ctor) {
        case "heap": case "shared": return YES; // 释放堆壳 / RC
        case "gc": return t.params.includes("weak") ? NO : YES; // gc(weak) 是 TrivialCopy（8B entry_idx+gen，0 RC）；强 gc 需 RC 释放
        case "borrow": return YES; // guard 解锁义务视同合成析构
        case "handle": return t.params.includes("own") ? YES : NO; // P-20：主柄 UniqueMove ∧ NeedsDrop（析构即槽位失效 + 销毁 T）；弱柄 TrivialCopy
        case "arena": case "raw": return NO; // TrivialCopy
      }
    }
    case "TypeName": {
      const assoc = resolveConcreteAssoc(ctx.ix, t);
      if (assoc !== null) return needsDrop(ctx, assoc);
      const b = isParam(ctx.ix, t); if (b !== null) return paramAnswer("needsDrop", b);
      const n = nomName(t);
      if (n === "Fiber" || n === "FiberScope") return YES; // §4.3 F：帧为资源
      if (SCALARS.has(n) || n === "str" || n === "literal" || n === "void" || n === "never") return NO;
      if (n === "String" || n === "AnyError") return YES; // RC / 错误节点链
      if (n === "BumpArena") return YES; // 域属主析构即域结束
      if (BUILTIN_ERRORS.has(n)) return NO; // 平凡载荷错误枚举
      if (isBuiltinWhiteBox(ctx.ix, t, n) || CHANNEL_ENDS.has(n) || LOCAL_CHANNEL_ENDS.has(n) || MUTEX_TYPES.has(n)
        || SEND_SYNC_BUILTINS.has(n) || LOCK_GUARDS.has(n) || SLOT_TYPES.has(n)) return YES; // 拥有缓冲 / 端点 / 锁状态
      if (STRUCTURAL_BUILTIN.has(n) || isBuiltinPhantom(ctx.ix, t, n)) return orAny(lastArgs(t).map((a) => needsDrop(ctx, a)));
      if (ctx.ix.hasUserDrop(n)) return YES; // 自定义 drop 优先于字段归纳
      return foldNamed(ctx, t, needsDrop, orAny);
    }
  }
};

const arenaStorable: P = (ctx, t) => {
  switch (t.kind) {
    case "TypeSlice": case "TypeFn": case "TypeDyn": return NO; // §6.2：视图非基例（literal 除外）
    case "TypeNullable": return arenaStorable(ctx, t.inner);
    case "TypeArray": return arenaStorable(ctx, t.elem);
    case "TypeTuple": return andAll(t.items.map((i) => arenaStorable(ctx, i)));
    case "TypeResult": return andAll(resultParts(t).map((p) => arenaStorable(ctx, p)));
    case "TypeConstArg": return NO;
    case "TypeRef": {
      switch (t.ctor) {
        case "arena": return isErased(t) ? NO : YES; // §6.2 基例；`arena dyn`/`arena fn` 为 E0304 禁用形态
        case "handle": return t.params.includes("own") ? NO : YES; // §6.2 基例：弱柄 TrivialCopy 可入 arena；主柄 NeedsDrop，arena 整块释放不逐个析构（P-20 §4，E0327）
        case "gc": return isErased(t) ? NO : t.params.includes("weak") ? YES : NO; // §6.2 基例含 gc(weak)；gc(weak) dyn 禁用；强 gc E0327
        case "raw": return isErased(t) ? NO : YES; // P-02 §3.2 #4：raw / raw(mut) 为 TrivialCopy 且无域绑定，满足 ArenaStorable
        case "heap": case "borrow": case "shared": return NO; // NeedsDrop / GcTrace / 阶段 4
      }
    }
    case "TypeName": {
      const assoc = resolveConcreteAssoc(ctx.ix, t);
      if (assoc !== null) return arenaStorable(ctx, assoc);
      const b = isParam(ctx.ix, t); if (b !== null) return paramAnswer("arenaStorable", b);
      const n = nomName(t);
      if (SCALARS.has(n) || n === "literal") return YES; // §6.2 基例
      if (n === "str" || n === "String" || n === "void" || n === "never") return NO;
      if (n === "AnyError" || n === "Fiber" || n === "FiberScope" || n === "BumpArena") return NO;
      if (BUILTIN_ERRORS.has(n)) return YES;
      if (isBuiltinWhiteBox(ctx.ix, t, n) || CHANNEL_ENDS.has(n) || LOCAL_CHANNEL_ENDS.has(n) || MUTEX_TYPES.has(n)
        || SEND_SYNC_BUILTINS.has(n) || LOCK_GUARDS.has(n) || SLOT_TYPES.has(n)) return NO;
      if (STRUCTURAL_BUILTIN.has(n) || isBuiltinPhantom(ctx.ix, t, n)) return andAll(lastArgs(t).map((a) => arenaStorable(ctx, a)));
      if (ctx.ix.hasUserDrop(n)) return NO; // 自定义 drop → NeedsDrop → 不可存
      return foldNamed(ctx, t, arenaStorable, andAll);
    }
  }
};

const send: P = (ctx, t) => {
  switch (t.kind) {
    case "TypeSlice": case "TypeFn": case "TypeDyn": return NO; // 第 2 行：视图族
    case "TypeNullable": return send(ctx, t.inner);
    case "TypeArray": return send(ctx, t.elem);
    case "TypeTuple": return andAll(t.items.map((i) => send(ctx, i)));
    case "TypeResult": return andAll(resultParts(t).map((p) => send(ctx, p)));
    case "TypeConstArg": return NO;
    case "TypeRef": {
      switch (t.ctor) {
        case "heap": return isErased(t) ? NO : send(ctx, t.inner); // §4.3 P：擦除载体类型层否
        case "gc": case "arena": case "handle": case "borrow": case "raw": return NO; // 第 3 / 4 行
        case "shared": { // 第 7–7″ 行：模态决定载荷条件；weak 同判
          const m = sharedMode(t.params);
          if (m === "atomic") return YES;
          return m === "mutex" ? send(ctx, t.inner) : andAll([send(ctx, t.inner), sync(ctx, t.inner)]);
        }
      }
    }
    case "TypeName": {
      const assoc = resolveConcreteAssoc(ctx.ix, t);
      if (assoc !== null) return send(ctx, assoc);
      const b = isParam(ctx.ix, t); if (b !== null) return paramAnswer("send", b);
      const n = nomName(t);
      if (SCALARS.has(n) || n === "literal" || n === "String" || n === "void" || n === "never") return YES; // 第 1 行
      if (n === "str") return NO; // 第 2 行
      if (n === "AnyError" || BUILTIN_ERRORS.has(n)) return YES; // 第 11 行：错误恒 Send
      if (n === "Fiber" || n === "FiberScope") return NO; // 第 10 / 13 行（Fiber 豁免只在构造点）
      if (n === "BumpArena" || LOCAL_CHANNEL_ENDS.has(n) || LOCK_GUARDS.has(n)) return NO;
      if (CHANNEL_ENDS.has(n)) return andAll(lastArgs(t).map((a) => send(ctx, a))); // 第 14 行
      if (SEND_SYNC_BUILTINS.has(n)) return YES; // 第 15 / 16 行
      if (MUTEX_TYPES.has(n)) return andAll(lastArgs(t).map((a) => send(ctx, a))); // 第 16′ 行
      if (n === "OsRwLock") return andAll(lastArgs(t).flatMap((a) => [send(ctx, a), sync(ctx, a)])); // 第 16″ 行
      if (isBuiltinWhiteBox(ctx.ix, t, n)) {
        return andAll(whiteBoxArgs(t, n).map((a) => send(ctx, a))); // 第 8 行白盒按元素类型实参
      }
      if (isBuiltinPhantom(ctx.ix, t, n) || SLOT_TYPES.has(n) || STRUCTURAL_BUILTIN.has(n)) {
        return andAll(lastArgs(t).map((a) => send(ctx, a))); // Phantom / Slot / 结构化内建按实参
      }
      const en = ctx.ix.enum(n);
      if (en !== undefined && en.kind === "ErrorDecl") return YES; // 具名错误恒 Send（§1.5）
      // P-02 §4.4：@safe_send 仅豁免名义结构体声明时直接为 raw / raw? 的字段，非 raw 字段（含 Phantom<T> 与泛型字段 T）仍递归检查
      if (structHasAttr(ctx.ix, n, "safe_send")) {
        const st = ctx.ix.struct(n);
        if (st !== undefined) {
          const instKey = predInstKey(t);
          if (ctx.seen.has(instKey) || ctx.seen.size >= MAX_PRED_DEPTH) return DEF;
          ctx.seen.add(instKey);
          const env = declEnv(st.typeParams, lastArgs(t));
          const ans: PredAnswer[] = [];
          for (const m of st.members) {
            if (m.kind !== "FieldDecl") continue;
            if (isDirectRawFieldType(ctx.ix, m.type)) continue;
            ans.push(send(ctx, subst(m.type, env)));
          }
          ctx.seen.delete(instKey);
          return andAll(ans);
        }
      }
      return foldNamed(ctx, t, send, andAll);
    }
  }
};

const sync: P = (ctx, t) => {
  switch (t.kind) {
    case "TypeSlice": case "TypeFn": case "TypeDyn": return NO;
    case "TypeNullable": return sync(ctx, t.inner);
    case "TypeArray": return sync(ctx, t.elem);
    case "TypeTuple": return andAll(t.items.map((i) => sync(ctx, i)));
    case "TypeResult": return andAll(resultParts(t).map((p) => sync(ctx, p)));
    case "TypeConstArg": return NO;
    case "TypeRef": {
      switch (t.ctor) {
        case "heap": return isErased(t) ? NO : sync(ctx, t.inner); // §4.3 F：擦除载体 Sync 恒假
        case "gc": case "arena": case "handle": case "borrow": case "raw": return NO;
        case "shared": { // 第 7–7″ 行「同左」：Sync 与 Send 同条件
          const m = sharedMode(t.params);
          if (m === "atomic") return YES;
          return m === "mutex" ? send(ctx, t.inner) : andAll([send(ctx, t.inner), sync(ctx, t.inner)]);
        }
      }
    }
    case "TypeName": {
      const assoc = resolveConcreteAssoc(ctx.ix, t);
      if (assoc !== null) return sync(ctx, assoc);
      const b = isParam(ctx.ix, t); if (b !== null) return paramAnswer("sync", b);
      const n = nomName(t);
      if (SCALARS.has(n) || n === "literal" || n === "String" || n === "void" || n === "never") return YES;
      if (n === "str") return NO;
      if (n === "AnyError" || BUILTIN_ERRORS.has(n)) return YES; // 载荷平凡 ∧ Send ⟹ 只读共享安全
      if (n === "Fiber" || n === "FiberScope") return NO;
      if (n === "BumpArena" || LOCAL_CHANNEL_ENDS.has(n) || LOCK_GUARDS.has(n)) return NO;
      if (CHANNEL_ENDS.has(n)) return NO; // 第 14 行：独占端点
      if (SEND_SYNC_BUILTINS.has(n)) return YES;
      if (MUTEX_TYPES.has(n)) return andAll(lastArgs(t).map((a) => send(ctx, a))); // 第 16′ 行「⇔ Send(T)」
      if (n === "OsRwLock") return andAll(lastArgs(t).flatMap((a) => [send(ctx, a), sync(ctx, a)]));
      if (isBuiltinWhiteBox(ctx.ix, t, n)) {
        return andAll(whiteBoxArgs(t, n).map((a) => sync(ctx, a)));
      }
      if (isBuiltinPhantom(ctx.ix, t, n) || SLOT_TYPES.has(n) || STRUCTURAL_BUILTIN.has(n)) {
        return andAll(lastArgs(t).map((a) => sync(ctx, a)));
      }
      // P-02 §4.4：@safe_sync 仅豁免名义结构体声明时直接为 raw / raw? 的字段，非 raw 字段（含 Phantom<T> 与泛型字段 T）仍递归检查
      if (structHasAttr(ctx.ix, n, "safe_sync")) {
        const st = ctx.ix.struct(n);
        if (st !== undefined) {
          const instKey = predInstKey(t);
          if (ctx.seen.has(instKey) || ctx.seen.size >= MAX_PRED_DEPTH) return DEF;
          ctx.seen.add(instKey);
          const env = declEnv(st.typeParams, lastArgs(t));
          const ans: PredAnswer[] = [];
          for (const m of st.members) {
            if (m.kind !== "FieldDecl") continue;
            if (isDirectRawFieldType(ctx.ix, m.type)) continue;
            ans.push(sync(ctx, subst(m.type, env)));
          }
          ctx.seen.delete(instKey);
          return andAll(ans);
        }
      }
      return foldNamed(ctx, t, sync, andAll);
    }
  }
};

/**
 * 存储分类五态 + 未定形参态（`param_unknown`）：
 * `combineStorage` 优先级：`deferred > unique > param_unknown > view > shared > trivial`
 * - `deferred`：未知/自递归类型，不出结论；
 * - `unique`：存在具体唯一所有权字段或自定义 `drop`，整体必为 `UniqueMove`；
 * - `param_unknown`：含无 `TrivialCopy`/`SharedValue`/`UniqueMove` 约束的类型形参 `T`，
 *   不能证明 `TrivialCopy`、`SharedValue` 或 `UniqueMove`（防 `W<T>` 误满足 `UniqueMove`）；
 * - `view` / `shared` / `trivial`：全字段确定时的常规归纳。
 */
type StorageKind = "trivial" | "view" | "shared" | "unique" | "param_unknown" | "deferred";

function combineStorage(xs: readonly StorageKind[]): StorageKind {
  if (xs.some((x) => x === "deferred")) return "deferred";
  if (xs.some((x) => x === "unique")) return "unique";
  if (xs.some((x) => x === "param_unknown")) return "param_unknown";
  if (xs.some((x) => x === "view")) return "view";
  if (xs.some((x) => x === "shared")) return "shared";
  return "trivial";
}

function classifyStorage(ctx: PredCtx, t: TypeExpr): StorageKind {
  switch (t.kind) {
    case "TypeSlice": case "TypeFn": case "TypeDyn": return "view";
    case "TypeConstArg": return "trivial";
    case "TypeNullable": return classifyStorage(ctx, t.inner);
    case "TypeArray": return classifyStorage(ctx, t.elem);
    case "TypeTuple": return combineStorage(t.items.map((i) => classifyStorage(ctx, i)));
    case "TypeResult": return combineStorage(resultParts(t).map((p) => classifyStorage(ctx, p)));
    case "TypeRef": {
      switch (t.ctor) {
        case "heap": case "borrow": return "unique";
        case "shared": return "shared";
        case "gc": return t.params.includes("weak") ? "trivial" : "shared";
        case "handle": return t.params.includes("own") ? "unique" : "trivial"; // P-20：主柄 UniqueMove，弱柄 TrivialCopy
        case "arena": case "raw": return "trivial";
      }
    }
    case "TypeName": {
      const assoc = resolveConcreteAssoc(ctx.ix, t);
      if (assoc !== null) return classifyStorage(ctx, assoc);
      const b = isParam(ctx.ix, t);
      if (b !== null) {
        if (b.has("TrivialCopy")) return "trivial";
        if (b.has("SharedValue")) return "shared";
        if (b.has("UniqueMove")) return "unique";
        return "param_unknown";
      }
      const n = nomName(t);
      if (n === "str") return "view";
      if (SCALARS.has(n) || n === "literal" || n === "void" || n === "never" || BUILTIN_ERRORS.has(n)) return "trivial";
      if (n === "String") return "shared";
      if (n === "AnyError" || n === "Fiber" || n === "FiberScope" || n === "BumpArena"
        || isBuiltinWhiteBox(ctx.ix, t, n) || CHANNEL_ENDS.has(n) || LOCAL_CHANNEL_ENDS.has(n) || MUTEX_TYPES.has(n)
        || SEND_SYNC_BUILTINS.has(n) || LOCK_GUARDS.has(n) || SLOT_TYPES.has(n)) return "unique";
      if (STRUCTURAL_BUILTIN.has(n) || isBuiltinPhantom(ctx.ix, t, n)) {
        return combineStorage(lastArgs(t).map((a) => classifyStorage(ctx, a)));
      }
      if (ctx.ix.hasUserDrop(n)) return "unique";
      const en = ctx.ix.enum(n);
      const parts = namedParts(ctx.ix, t, ctx.seen);
      if (parts === null || parts === CYCLIC) return "deferred";
      const ans = combineStorage(parts.map((p) => classifyStorage(ctx, p)));
      ctx.seen.delete(predInstKey(t));
      if (en !== undefined && en.kind === "ErrorDecl" && ans !== "trivial" && ans !== "deferred" && ans !== "param_unknown") {
        return "unique";
      }
      return ans;
    }
  }
}

/**
 * P-02 §6.1（R-4 = A）：全位模式合法的 FfiSafe 纯类型谓词。
 * - 12 数值标量 + isize/usize → yes（明确排除 bool / char / enum / Phantom<T> / 普通 struct）
 * - raw U / raw(mut) U → U == void ∨ FfiSafe(U)
 * - raw? U / raw(mut)? U → 同 raw U（其余 T? 一律 no）
 * - [N]U → FfiSafe(U)（FFI 函数参数/返回位禁按值传返 [N]U 由 verify/ffi/ffi_safe.ts 独立检查）
 */
const ffiSafe: P = (ctx, t) => {
  switch (t.kind) {
    case "TypeSlice": case "TypeFn": case "TypeDyn": case "TypeTuple": case "TypeResult": case "TypeConstArg":
      return NO;
    case "TypeArray":
      return ffiSafe(ctx, t.elem);
    case "TypeNullable": {
      const inner = expandSingleAlias(ctx.ix, t.inner);
      if (inner.kind === "TypeRef" && inner.ctor === "raw") return ffiSafe(ctx, inner);
      return NO;
    }
    case "TypeRef": {
      if (t.ctor !== "raw") return NO;
      const inner = expandSingleAlias(ctx.ix, t.inner);
      if (inner.kind === "TypeName" && inner.path.length === 1 && inner.path[0] === "void" && lastArgs(inner).length === 0) {
        return YES;
      }
      return ffiSafe(ctx, inner);
    }
    case "TypeName": {
      const assoc = resolveConcreteAssoc(ctx.ix, t);
      if (assoc !== null) return ffiSafe(ctx, assoc);
      const b = isParam(ctx.ix, t);
      if (b !== null) return paramAnswer("ffiSafe", b);
      const n = nomName(t);
      if (FFI_SAFE_SCALARS.has(n)) return YES;
      if (isBuiltinPhantom(ctx.ix, t, n)) return NO;
      // 单目标值类型别名展开（带环保护）
      const ta = ctx.ix.typeAlias?.(n);
      if (ta !== undefined && ta.targets.length === 1) {
        const instKey = predInstKey(t);
        if (ctx.seen.has(instKey) || ctx.seen.size >= MAX_PRED_DEPTH) return DEF;
        ctx.seen.add(instKey);
        const ans = ffiSafe(ctx, subst(ta.targets[0]!, declEnv(ta.typeParams, lastArgs(t))));
        ctx.seen.delete(instKey);
        return ans;
      }
      return NO;
    }
  }
};

// ---------------- 出口 ----------------

const PREDS: Record<PredName, P> = {
  isView, treeOnly, domainBound, arenaStorable, mayContainStrongGc, needsDrop, send, sync, ffiSafe,
};

/** 统一入口：谓词名 + TypeExpr → 三态答案 */
export function predicate(ix: PredIndex, name: PredName, t: TypeExpr): PredAnswer {
  return PREDS[name]({ ix, seen: new Set() }, t);
}

export function isViewType(ix: PredIndex, t: TypeExpr): PredAnswer { return predicate(ix, "isView", t); }
/** P-33：`NonView`（¬IsView），与 `isView` 共用唯一结构递归；`strictParams=true` 时无排除视图约束的形参判 `no`（未知名/自递归仍 `deferred`） */
export function nonViewType(ix: PredIndex, t: TypeExpr, strictParams = false): PredAnswer {
  const v = isView({ ix, seen: new Set(), strictParams }, t);
  if (v === DEF) return DEF;
  return v === NO ? YES : NO;
}
/** P-33：`Boxable`（¬IsView ∧ ¬IsRefCtor ∧ ¬IsNullable ∧ ¬TypeResult），与 `isView` 共用唯一结构递归 */
export function boxableType(ix: PredIndex, t: TypeExpr, strictParams = false): PredAnswer {
  let cur = t;
  const seenAlias = new Set<string>();
  while (cur.kind === "TypeName") {
    const assoc = resolveConcreteAssoc(ix, cur);
    if (assoc !== null) { cur = assoc; continue; }
    const n = nomName(cur);
    if (seenAlias.has(n)) return DEF;
    const ta = ix.typeAlias?.(n);
    if (ta === undefined || ta.targets.length !== 1) break;
    seenAlias.add(n);
    cur = subst(ta.targets[0]!, declEnv(ta.typeParams, lastArgs(cur)));
  }
  if (cur.kind === "TypeRef" || cur.kind === "TypeNullable" || cur.kind === "TypeResult") return NO;
  if (cur.kind === "TypeName") {
    const b = isParam(ix, cur);
    if (b !== null) {
      if (b.has("Boxable")) return YES;
      return strictParams ? NO : DEF;
    }
  }
  return nonViewType(ix, cur, strictParams);
}
export function treeOnlyType(ix: PredIndex, t: TypeExpr): PredAnswer { return predicate(ix, "treeOnly", t); }
export function domainBoundType(ix: PredIndex, t: TypeExpr): PredAnswer { return predicate(ix, "domainBound", t); }
export function arenaStorableType(ix: PredIndex, t: TypeExpr): PredAnswer { return predicate(ix, "arenaStorable", t); }
export function mayContainStrongGcType(ix: PredIndex, t: TypeExpr): PredAnswer { return predicate(ix, "mayContainStrongGc", t); }
export function needsDropType(ix: PredIndex, t: TypeExpr): PredAnswer { return predicate(ix, "needsDrop", t); }
export function sendType(ix: PredIndex, t: TypeExpr): PredAnswer { return predicate(ix, "send", t); }
export function syncType(ix: PredIndex, t: TypeExpr): PredAnswer { return predicate(ix, "sync", t); }
export function ffiSafeType(ix: PredIndex, t: TypeExpr): PredAnswer { return predicate(ix, "ffiSafe", t); }

/**
 * P-38 独占视图谓词 `IsExclusiveView`（与既有 15 槽谓词独立，不破坏 E42 向量对齐）：
 * 基础：`mut []T`、`mut dyn Trait`；对元组 / 可空 / 结果 / 数组 / 具名别名与结构递归传染。
 * 泛型类型形参隐式携带 `¬IsExclusiveView`（Q10），答 `no`。
 */
const isExclusiveView: P = (ctx, t) => {
  switch (t.kind) {
    case "TypeSlice": return t.mutable ? YES : NO;
    case "TypeDyn": return t.mode === "mut" ? YES : NO;
    case "TypeFn": return NO;
    case "TypeNullable": return isExclusiveView(ctx, t.inner);
    case "TypeArray": return isExclusiveView(ctx, t.elem);
    case "TypeTuple": return orAny(t.items.map((i) => isExclusiveView(ctx, i)));
    case "TypeResult": return orAny(resultParts(t).map((p) => isExclusiveView(ctx, p)));
    case "TypeConstArg": case "TypeRef": return NO;
    case "TypeName": {
      const assoc = resolveConcreteAssoc(ctx.ix, t);
      if (assoc !== null) return isExclusiveView(ctx, assoc);
      if (isParam(ctx.ix, t) !== null) return NO;
      const n = nomName(t);
      if (n === "str" || n === "Fiber" || SCALARS.has(n) || n === "literal" || n === "String" || n === "void" || n === "never") return NO;
      if (n === "AnyError" || BUILTIN_ERRORS.has(n)) return NO;
      if (n === "BumpArena" || n === "FiberScope" || MUTEX_TYPES.has(n) || SEND_SYNC_BUILTINS.has(n)
        || LOCK_GUARDS.has(n) || LOCAL_CHANNEL_ENDS.has(n) || CHANNEL_ENDS.has(n) || SLOT_TYPES.has(n)) return NO;
      if (isBuiltinPhantom(ctx.ix, t, n)) return NO;
      if (isBuiltinWhiteBox(ctx.ix, t, n)) {
        return orAny(whiteBoxArgs(t, n).map((a) => isExclusiveView(ctx, a)));
      }
      if (STRUCTURAL_BUILTIN.has(n)) {
        return orAny(lastArgs(t).map((a) => isExclusiveView(ctx, a)));
      }
      return foldNamed(ctx, t, isExclusiveView, orAny);
    }
  }
};
export function isExclusiveViewType(ix: PredIndex, t: TypeExpr): PredAnswer {
  return isExclusiveView({ ix, seen: new Set() }, t);
}

export function trivialCopyType(ix: PredIndex, t: TypeExpr): PredAnswer {
  const s = classifyStorage({ ix, seen: new Set() }, t);
  if (s === "deferred") return DEF;
  return s === "trivial" ? YES : NO;
}

export function sharedValueType(ix: PredIndex, t: TypeExpr): PredAnswer {
  const s = classifyStorage({ ix, seen: new Set() }, t);
  if (s === "deferred") return DEF;
  return s === "shared" ? YES : NO;
}

export function uniqueMoveType(ix: PredIndex, t: TypeExpr): PredAnswer {
  const s = classifyStorage({ ix, seen: new Set() }, t);
  if (s === "deferred") return DEF;
  return s === "unique" ? YES : NO;
}

// ---------------- TrivialCopy 点名（台账 D124，E0352） ----------------

/**
 * `TrivialCopy` 不成立的首个原因：判定与 `trivialCopyType` 共用 `classifyStorage`，
 * 这里只负责“下钻定位”——逐层展开组成部分，在叶子上问 `classifyStorage`：
 * unique / shared 必是原因；视图默认也是原因，`allowViews` 时放过（视图按位复制得到同源新视图，
 * core/02 §1，`fill` 用它：`[2][]u8 { fill: p }` 合法）。没有第二份“需要析构”的规则。
 *
 * reason：
 *   param      无 `TrivialCopy` 约束的类型形参（next/01 §4.1 K1，按保守假设）
 *   drop-hook  类型定义了 `drop` 钩子
 *   shared     共享值（`String`、`gc`、`shared`）：复制要 `retain`，按位复制不增计数
 *   view       视图（切片、`str`、`fn`、`dyn`）：与四特征正交，不属于 `TrivialCopy`
 *   owned      拥有存储 / 句柄（`Vec`、`heap T`、主柄、…），出口要析构
 */
export type NonTrivialReason = "param" | "drop-hook" | "shared" | "view" | "owned";

export interface TrivialCopyBlame {
  /** 从元素类型逐层下钻到原因所在处：每步是“某类型的某个组成部分”；空 = 元素类型本身就是原因 */
  readonly path: readonly { readonly owner: TypeExpr; readonly label: string }[];
  readonly leaf: TypeExpr;
  readonly reason: NonTrivialReason;
}

export function trivialCopyBlame(ix: PredIndex, t: TypeExpr, allowViews = false): TrivialCopyBlame | null {
  const cls = (x: TypeExpr): StorageKind => classifyStorage({ ix, seen: new Set() }, x);
  const find = (cur: TypeExpr, path: { owner: TypeExpr; label: string }[], depth: number): TrivialCopyBlame | null => {
    const kids = depth < 32 ? blameChildren(ix, cur) : [];
    if (kids.length === 0) {
      const c = cls(cur);
      const bad = c === "unique" || c === "param_unknown" || c === "shared" || (c === "view" && !allowViews);
      return bad ? { path, leaf: cur, reason: blameReason(ix, cur) } : null;
    }
    for (const k of kids) {
      const hit = find(k.type, k.label === "" ? path : [...path, { owner: cur, label: k.label }], depth + 1);
      if (hit !== null) return hit;
    }
    return null;
  };
  return find(t, [], 0);
}

/** 组成部分（带称呼）；叶子类型返回空表。可空 `T?` 对存储分类透明，label 为空表示不入路径 */
function blameChildren(ix: PredIndex, t: TypeExpr): NamedPart[] {
  switch (t.kind) {
    case "TypeNullable": return [{ label: "", type: t.inner }];
    case "TypeArray": return [{ label: "元素", type: t.elem }];
    case "TypeTuple": return t.items.map((type, i) => ({ label: `第 ${i + 1} 个分量`, type }));
    case "TypeResult": return resultParts(t).map((type, i) => ({ label: i === 0 ? "成功类型" : "错误类型", type }));
    case "TypeName": {
      const assoc = resolveConcreteAssoc(ix, t);
      if (assoc !== null) return [{ label: "", type: assoc }];
      const n = nomName(t);
      if (isParam(ix, t) !== null || ix.hasUserDrop(n)) return [];
      if (STRUCTURAL_BUILTIN.has(n) || isBuiltinPhantom(ix, t, n)) return lastArgs(t).map((type, i) => ({ label: `第 ${i + 1} 个类型实参`, type }));
      const parts = namedPartsLabeled(ix, t, new Set());
      return parts === null || parts === CYCLIC ? [] : parts;
    }
    default: return [];
  }
}

function blameReason(ix: PredIndex, t: TypeExpr): NonTrivialReason {
  switch (t.kind) {
    case "TypeSlice": case "TypeFn": case "TypeDyn": return "view";
    case "TypeRef": return t.ctor === "shared" || t.ctor === "gc" ? "shared" : "owned";
    case "TypeName": {
      if (isParam(ix, t) !== null) return "param";
      const n = nomName(t);
      if (n === "str") return "view";
      if (n === "String") return "shared";
      if (ix.hasUserDrop(n)) return "drop-hook";
      return "owned";
    }
    default: return "owned";
  }
}

// ---------------- P-30 S3-Spin-2：10 项闭合内建谓词与 JnTypeDict.pred_mask 单一真值源 ----------------

/** P-30 §3.2.1 / §3.2.3 / 附录 F.3：普通泛型 @spin if 固定 10 项闭合内建谓词 */
export type SpinGenericPred =
  | "TrivialCopy"
  | "UniqueMove"
  | "SharedValue"
  | "NeedsDrop"
  | "GcTrace"
  | "Send"
  | "Sync"
  | "ArenaStorable"
  | "TreeOnly"
  | "DomainBound";

/** 与 runtime/c99/rt_core.h JN_PRED_MASK_* 一一对应的固定 10 位掩码常量 */
export const PRED_MASK_BITS = {
  TrivialCopy: 1 << 0,
  UniqueMove: 1 << 1,
  SharedValue: 1 << 2,
  NeedsDrop: 1 << 3,
  GcTrace: 1 << 4,
  Send: 1 << 5,
  Sync: 1 << 6,
  ArenaStorable: 1 << 7,
  TreeOnly: 1 << 8,
  DomainBound: 1 << 9,
} as const;

export const SPIN_GENERIC_PREDICATES: readonly SpinGenericPred[] = [
  "TrivialCopy",
  "UniqueMove",
  "SharedValue",
  "NeedsDrop",
  "GcTrace",
  "Send",
  "Sync",
  "ArenaStorable",
  "TreeOnly",
  "DomainBound",
];

export const SPIN_GENERIC_PREDICATE_BIT: ReadonlyMap<string, number> = new Map<string, number>([
  ["TrivialCopy", 0],
  ["UniqueMove", 1],
  ["SharedValue", 2],
  ["NeedsDrop", 3],
  ["GcTrace", 4],
  ["Send", 5],
  ["Sync", 6],
  ["ArenaStorable", 7],
  ["TreeOnly", 8],
  ["DomainBound", 9],
]);

/**
 * 唯一真值源：计算具体类型 `ty` 的 10 位 `JnTypeDict.pred_mask`（槽 10，高 22 位预留恒 0）。
 * 失败关闭（设计卡 FC-10/FC-11，核对补充 #6）：任何谓词答 `deferred` 或存储分类答 `deferred`/`param_unknown`
 * 时一律返回 `null`，绝不静默落成 0 或 1；视图（`view`）使 bit 0/1/2 均为 0；擦除载体直接沿用本文件既有 R03 §4.2 保守结论。
 */
export function computePredMask(ix: PredIndex, ty: TypeExpr): number | null {
  const s = classifyStorage({ ix, seen: new Set() }, ty);
  if (s === "deferred" || s === "param_unknown") return null;

  const nd = needsDropType(ix, ty);
  const gc = mayContainStrongGcType(ix, ty);
  const sn = sendType(ix, ty);
  const sy = syncType(ix, ty);
  const ar = arenaStorableType(ix, ty);
  const tr = treeOnlyType(ix, ty);
  const db = domainBoundType(ix, ty);
  if (
    nd === DEF ||
    gc === DEF ||
    sn === DEF ||
    sy === DEF ||
    ar === DEF ||
    tr === DEF ||
    db === DEF
  ) {
    return null;
  }

  let mask = 0;
  if (s === "trivial") mask |= PRED_MASK_BITS.TrivialCopy;
  else if (s === "unique") mask |= PRED_MASK_BITS.UniqueMove;
  else if (s === "shared") mask |= PRED_MASK_BITS.SharedValue;
  if (nd === YES) mask |= PRED_MASK_BITS.NeedsDrop;
  if (gc === YES) mask |= PRED_MASK_BITS.GcTrace;
  if (sn === YES) mask |= PRED_MASK_BITS.Send;
  if (sy === YES) mask |= PRED_MASK_BITS.Sync;
  if (ar === YES) mask |= PRED_MASK_BITS.ArenaStorable;
  if (tr === YES) mask |= PRED_MASK_BITS.TreeOnly;
  if (db === YES) mask |= PRED_MASK_BITS.DomainBound;
  return mask >>> 0;
}

/**
 * 判定表达式是否为经过部分求值后合法保留的泛型 `@spin if` 条件树（含至少一个 `IsTestExpr`，
 * 仅由 `IsTestExpr` / `!` / `&&` / `||` / `GroupExpr` / `LiteralExpr(bool)` 构成）。
 * 供 `spin_prune` FC-1 零残留断言及全部降级遍历器（mono / cleanup / gc_roots / gc_guards）共用唯一判定。
 */
export function isGenericSpinCond(cond: unknown): boolean {
  let hasIsTest = false;
  const ok = (node: unknown): boolean => {
    if (node === null || node === undefined || typeof node !== "object") return false;
    const rec = node as Record<string, unknown>;
    switch (rec.kind) {
      case "GroupExpr":
        return ok(rec.inner);
      case "IsTestExpr":
        hasIsTest = true;
        return true;
      case "LiteralExpr":
        return rec.litKind === "bool";
      case "UnaryExpr":
        return rec.op === "!" && ok(rec.operand);
      case "BinaryExpr":
        return (rec.op === "&&" || rec.op === "||") && ok(rec.left) && ok(rec.right);
      default:
        return false;
    }
  };
  return ok(cond) && hasIsTest;
}

/**
 * S3-Spin-2：从 `@spin if T is <Pred>` 的 `IsTestExpr.pattern` 提取闭合谓词名。
 * `rd_parser.ts` 在块起始 `{` 前将无载荷裸标识符解析为 `PatternVariant(tuple: null, record: null)`，
 * 而在 `&&` / `||` / `)` 前解析为 `PatternBinding(mode: null)`；此处统一归一化两者并拒绝多段路径、泛型实参与载荷。
 */
export function spinPredNameOfPattern(pat: Pattern): string | null {
  if (pat.kind === "PatternBinding") {
    return pat.mode === null ? pat.name : null;
  }
  if (
    pat.kind === "PatternVariant" &&
    pat.tuple === null &&
    pat.record === null &&
    pat.type.path.length === 1 &&
    (pat.type.segArgs[0]?.length ?? 0) === 0
  ) {
    return pat.type.path[0] ?? null;
  }
  return null;
}

/** 唯一判定：AST 节点是否为保留进入语义/降级阶段的泛型 `@spin if`（降级遍历器据此跳过 `e.cond` 防把类型名当值遍历） */
export function isRetainedGenericSpinIf(e: Expr): boolean {
  return e.kind === "SpinExpr" && e.form === "if" && e.cond !== null;
}

/**
 * 在具体单态化类型环境 `typeEnv` 下求值泛型 `@spin if` 条件（`mono.ts` 与 `c99/emit_expr.ts` 唯一共用入口）。
 * 任一 `IsTestExpr` 无法定位具体类型、`computePredMask` 失败关闭或遇非法节点时返回 `null`。
 */
export function evalSpinGenericCond(
  cond: Expr,
  typeEnv: ReadonlyMap<string, TypeExpr>,
  predIx: PredIndex,
): boolean | null {
  switch (cond.kind) {
    case "LiteralExpr":
      return cond.litKind === "bool" ? cond.value === "true" : null;
    case "UnaryExpr": {
      if (cond.op !== "!") return null;
      const inner = evalSpinGenericCond(cond.operand, typeEnv, predIx);
      return inner === null ? null : !inner;
    }
    case "BinaryExpr": {
      if (cond.op === "&&") {
        const lv = evalSpinGenericCond(cond.left, typeEnv, predIx);
        if (lv === null) return null;
        if (!lv) return false;
        return evalSpinGenericCond(cond.right, typeEnv, predIx);
      }
      if (cond.op === "||") {
        const lv = evalSpinGenericCond(cond.left, typeEnv, predIx);
        if (lv === null) return null;
        if (lv) return true;
        return evalSpinGenericCond(cond.right, typeEnv, predIx);
      }
      return null;
    }
    case "IsTestExpr": {
      if (cond.target.kind !== "IdentExpr") return null;
      const predName = spinPredNameOfPattern(cond.pattern);
      if (predName === null) return null;
      const bit = SPIN_GENERIC_PREDICATE_BIT.get(predName);
      if (bit === undefined) return null;
      const concreteTy = typeEnv.get(cond.target.name);
      if (concreteTy === undefined) return null;
      const mask = computePredMask(predIx, concreteTy);
      if (mask === null) return null;
      return (mask & (1 << bit)) !== 0;
    }
    default:
      return null;
  }
}

function unionPredMaps(
  a: ReadonlyMap<string, ReadonlySet<string>>,
  b: ReadonlyMap<string, ReadonlySet<string>>,
): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const [k, s] of a) out.set(k, new Set(s));
  for (const [k, s] of b) {
    let dst = out.get(k);
    if (dst === undefined) {
      dst = new Set();
      out.set(k, dst);
    }
    for (const p of s) dst.add(p);
  }
  return out;
}

function intersectPredMaps(
  a: ReadonlyMap<string, ReadonlySet<string>>,
  b: ReadonlyMap<string, ReadonlySet<string>>,
): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const [k, sa] of a) {
    const sb = b.get(k);
    if (sb === undefined) continue;
    const inter = new Set<string>();
    for (const p of sa) if (sb.has(p)) inter.add(p);
    if (inter.size > 0) out.set(k, inter);
  }
  return out;
}

function toOwnershipRefinementRecord(m: ReadonlyMap<string, ReadonlySet<string>>): Readonly<Record<string, readonly string[]>> {
  const rec: Record<string, readonly string[]> = {};
  for (const [tp, preds] of m) {
    const added: string[] = [];
    if (preds.has("TrivialCopy")) {
      added.push("TrivialCopy", "NonView");
    } else if (preds.has("SharedValue")) {
      added.push("SharedValue", "NonView");
    }
    if (added.length > 0) rec[tp] = added;
  }
  return rec;
}

/**
 * 声音的德摩根分支所有权精化提取器（供 `verify/borrow_cfg/build.ts` 调用）：
 * 分别返回 `cond === true`（then 臂）与 `cond === false`（else 臂）时必然成立的类型形参精化约束。
 * - `a && b`：真取并集，假取交集；
 * - `a || b`：真取交集（`A || T is TrivialCopy` 绝不误精化），假取并集；
 * - `!x`：真假互换（`!(T is TrivialCopy)` 的 else 臂获 `TrivialCopy`）。
 */
export function extractSpinPredRefinements(cond: Expr): {
  readonly whenTrue: Readonly<Record<string, readonly string[]>>;
  readonly whenFalse: Readonly<Record<string, readonly string[]>>;
} {
  const mustHold = (node: Expr, wantTrue: boolean): Map<string, Set<string>> => {
    switch (node.kind) {
      case "IsTestExpr": {
        if (!wantTrue) return new Map();
        if (node.target.kind !== "IdentExpr") return new Map();
        const predName = spinPredNameOfPattern(node.pattern);
        if (predName === null || !SPIN_GENERIC_PREDICATE_BIT.has(predName)) return new Map();
        return new Map([[node.target.name, new Set([predName])]]);
      }
      case "UnaryExpr":
        return node.op === "!" ? mustHold(node.operand, !wantTrue) : new Map();
      case "BinaryExpr": {
        if (node.op === "&&") {
          const l = mustHold(node.left, wantTrue);
          const r = mustHold(node.right, wantTrue);
          return wantTrue ? unionPredMaps(l, r) : intersectPredMaps(l, r);
        }
        if (node.op === "||") {
          const l = mustHold(node.left, wantTrue);
          const r = mustHold(node.right, wantTrue);
          return wantTrue ? intersectPredMaps(l, r) : unionPredMaps(l, r);
        }
        return new Map();
      }
      default:
        return new Map();
    }
  };
  return {
    whenTrue: toOwnershipRefinementRecord(mustHold(cond, true)),
    whenFalse: toOwnershipRefinementRecord(mustHold(cond, false)),
  };
}
