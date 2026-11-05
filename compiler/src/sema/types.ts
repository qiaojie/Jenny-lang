// ============================================================================
// sema/types —— C3.1 类型底座
// 存储归类（trivial / unique / shared）、视图谓词 IsView（core/03 §1.1、§1.2）、
// 表达式类型推导（局部声明、形参、字段、用户与内建签名返回、T? / T ! E 解包）。
// 推不出的类型一律 null：按 M2 §7 Q4“未知类型不报”口径跳过并计数，不当作视图。
// ============================================================================

import type {
  BindSel,
  CoreExpr,
  CoreFn,
  CoreType,
  DesugarResult,
  FnSig,
  MethodSig,
  ParamMode,
} from "../hir/core_ast.ts";
import { armTailExpr, matchCorePattern } from "../hir/core_ast.ts";
import { BUILTIN_CONST_MAP, BUILTIN_FUNCS, BUILTIN_METHODS, type BuiltinSig } from "./builtins.ts";

export type Storage = "trivial" | "unique" | "shared";

const SCALARS = new Set([
  "i8", "i16", "i32", "i64", "u8", "u16", "u32", "u64", "isize", "usize",
  "f32", "f64", "bool", "char", "void", "never",
]);

const name = (n: string, args: readonly CoreType[] = []): CoreType => ({ kind: "name", name: n, args });
const nullable = (inner: CoreType): CoreType => ({ kind: "nullable", inner });

export function peelNullable(ty: CoreType): CoreType {
  return ty.kind === "nullable" ? peelNullable(ty.inner) : ty;
}

/** 方法接收者与字段访问脱一层壳（core/02 §2.5）。 */
export function autoDeref(ty: CoreType): CoreType {
  const t = peelNullable(ty);
  return t.kind === "star" ? peelNullable(t.inner) : t;
}

export function named(ty: CoreType): string | null {
  if (ty.kind === "name") return ty.name;
  if (ty.kind === "nullable") return named(ty.inner);
  return null;
}

/** 具名类型的类型形参 → 实参映射（泛型结构体 / 枚举实例化） */
function argMap(typeParams: readonly string[], args: readonly CoreType[]): ReadonlyMap<string, CoreType> {
  const m = new Map<string, CoreType>();
  typeParams.forEach((tp, i) => {
    const a = args[i];
    if (a !== undefined) m.set(tp, a);
  });
  return m;
}

export function subst(ty: CoreType, env: ReadonlyMap<string, CoreType>): CoreType {
  switch (ty.kind) {
    case "name": {
      const hit = env.get(ty.name);
      if (hit !== undefined) return hit;
      if (ty.args.length === 0) return ty;
      return { kind: "name", name: ty.name, args: ty.args.map((a) => subst(a, env)) };
    }
    case "star":
      return { kind: "star", inner: subst(ty.inner, env) };
    case "nullable":
      return { kind: "nullable", inner: subst(ty.inner, env) };
    case "slice":
      return { kind: "slice", elem: subst(ty.elem, env) };
    case "array":
      return { kind: "array", elem: subst(ty.elem, env) };
    case "tuple":
      return { kind: "tuple", items: ty.items.map((i) => subst(i, env)) };
    case "closure":
      return {
        kind: "closure",
        params: ty.params.map((p) => subst(p, env)),
        modes: ty.modes,
        ret: ty.ret !== null ? subst(ty.ret, env) : null,
      };
    case "unknown":
      return ty;
  }
}

/** 字段类型：结构体字段查表（含泛型实参代换）；tuple 按 .0/.1 下标。 */
export function fieldType(model: DesugarResult, ty: CoreType, field: string): CoreType | null {
  const cur = autoDeref(ty);
  if (cur.kind === "name") {
    const st = model.structs.get(cur.name);
    if (st === undefined) return null;
    const f = st.fields.find((x) => x.name === field);
    if (f === undefined) return null;
    return st.typeParams.length > 0 ? subst(f.ty, argMap(st.typeParams, cur.args)) : f.ty;
  }
  if (cur.kind === "tuple") {
    const i = Number(field);
    return Number.isInteger(i) ? (cur.items[i] ?? null) : null;
  }
  return null;
}

/** 枚举变体负载类型：variantIndex 按下标、variantField 按字段名 */
function variantPayload(
  model: DesugarResult,
  hostTy: CoreType,
  variant: string,
  pick: number | string,
): CoreType | null {
  const cur = autoDeref(hostTy);
  if (cur.kind !== "name") return null;
  const en = model.enums.get(cur.name);
  if (en === undefined) return null;
  const v = en.variants.find((x) => x.name === variant);
  if (v === undefined) return null;
  const env = en.typeParams.length > 0 ? argMap(en.typeParams, cur.args) : new Map<string, CoreType>();
  if (typeof pick === "number") {
    const t = v.payload[pick];
    return t === undefined ? null : subst(t, env);
  }
  if (v.fieldNames === null) return null;
  const i = v.fieldNames.indexOf(pick);
  if (i < 0) return null;
  const t = v.payload[i];
  return t === undefined ? null : subst(t, env);
}

/** 容器 / 序列元素类型（for 元素、下标）：Vec/SlotBuf/[]T/[N]T → T；String/str → char */
export function elemType(ty: CoreType): CoreType | null {
  const t = autoDeref(ty);
  switch (t.kind) {
    case "slice":
    case "array":
      return t.elem;
    case "name":
      if (t.name === "Vec" || t.name === "SlotBuf") return t.args[0] ?? null;
      if (t.name === "String" || t.name === "str" || t.name === "literal") return name("char");
      return null;
    default:
      return null;
  }
}

/** 绑定选择路径下钻：从宿主类型求被绑定部分类型 */
export function selType(model: DesugarResult, hostTy: CoreType, sel: readonly BindSel[]): CoreType | null {
  let ty: CoreType | null = hostTy;
  for (const s of sel) {
    if (ty === null) return null;
    switch (s.kind) {
      case "whole":
        break;
      case "elem":
        ty = elemType(ty);
        break;
      case "index":
        ty = name("i64");
        break;
      case "variantIndex":
        ty = variantPayload(model, ty, s.variant, s.index);
        break;
      case "variantField":
        // 单段 record 模式（variant===""）按结构体字段下钻
        ty = s.variant === "" ? fieldType(model, ty, s.field) : variantPayload(model, ty, s.variant, s.field);
        break;
      case "tupleIndex":
        ty = autoDeref(ty).kind === "tuple" ? ((autoDeref(ty) as { items: readonly CoreType[] }).items[s.index] ?? null) : null;
        break;
      case "some":
        ty = peelNullable(ty);
        break;
      case "ok":
      case "err":
        // T ! E 的值侧类型不进签名（MVP 未定形），跳过
        ty = null;
        break;
    }
  }
  return ty;
}

function combine(parts: readonly Storage[]): Storage {
  if (parts.includes("unique")) return "unique";
  if (parts.includes("shared")) return "shared";
  return "trivial";
}

/** 存储归类：UniqueMove / SharedValue / TrivialCopy（原 ownership_checker classify） */
export function storageClass(model: DesugarResult, ty: CoreType | null, seen: Set<string> = new Set()): Storage {
  if (ty === null) return "trivial";
  switch (ty.kind) {
    case "unknown":
    case "slice":
      // str / []T 在本片按描述符的平凡复制处理。E0207 归 C3。
      return "trivial";
    case "closure":
      return "trivial";
    case "star":
      return "unique";
    case "nullable":
      return storageClass(model, ty.inner, seen);
    case "array":
      return storageClass(model, ty.elem, seen);
    case "tuple":
      return combine(ty.items.map((t) => storageClass(model, t, seen)));
    case "name": {
      if (SCALARS.has(ty.name) || ty.name === "str" || ty.name === "literal") return "trivial";
      // 自定义 drop 优先于 String / 字段归类，避免复制后双析构。
      if (hasCustomDrop(model, ty)) return "unique";
      if (ty.name === "String") return "shared";
      if (ty.name === "Vec" || ty.name === "SlotBuf" || ty.name === "AnyError") return "unique";
      if (seen.has(ty.name)) return "trivial";
      const st = model.structs.get(ty.name);
      if (st !== undefined) {
        seen.add(ty.name);
        const env = st.typeParams.length > 0 ? argMap(st.typeParams, ty.args) : undefined;
        const parts = st.fields.map((f) => storageClass(model, env !== undefined ? subst(f.ty, env) : f.ty, seen));
        seen.delete(ty.name);
        return combine(parts);
      }
      const en = model.enums.get(ty.name);
      if (en !== undefined) {
        seen.add(ty.name);
        const env = en.typeParams.length > 0 ? argMap(en.typeParams, ty.args) : undefined;
        const parts = en.variants.flatMap((v) =>
          v.payload.map((t) => storageClass(model, env !== undefined ? subst(t, env) : t, seen)),
        );
        seen.delete(ty.name);
        const comb = combine(parts);
        // core/04 §2.3：含 parent 或 String 节点载荷的具名错误类型为 UniqueMove ∧ NeedsDrop
        if (en.isError === true) return comb === "trivial" ? "trivial" : "unique";
        return comb;
      }
      return "trivial";
    }
  }
}

export function needsDrop(model: DesugarResult, ty: CoreType | null): boolean {
  return storageClass(model, ty) !== "trivial";
}

/**
 * Q4 免报口径（m2 §7）：类型树中含不可解析片段即未知——
 * unknown 词（borrow / arena 等 M5 词脱糖结果）、未声明名（BumpArena 等）、
 * 裸类型形参（可解的代换后仍裸名也计）。调用方对未知位置一律不报诊断。
 */
export function hasUnknown(
  model: DesugarResult,
  ty: CoreType | null,
  typeParams: ReadonlySet<string> = new Set(),
  seen: Set<string> = new Set(),
): boolean {
  if (ty === null) return true;
  switch (ty.kind) {
    case "unknown":
      return true;
    case "slice":
    case "array":
      return hasUnknown(model, ty.elem, typeParams, seen);
    case "star":
    case "nullable":
      return hasUnknown(model, ty.inner, typeParams, seen);
    case "tuple":
      return ty.items.some((t) => hasUnknown(model, t, typeParams, seen));
    case "closure":
      return [ty.ret, ...ty.params].some((t) => hasUnknown(model, t, typeParams, seen));
    case "name": {
      if (typeParams.has(ty.name)) return true;
      if (SCALARS.has(ty.name) || ty.name === "str" || ty.name === "literal" || ty.name === "String" || ty.name === "AnyError") {
        return ty.args.some((a) => hasUnknown(model, a, typeParams, seen));
      }
      if (ty.name === "Vec" || ty.name === "SlotBuf" || ty.name === "SlotPut" || ty.name === "Range" || ty.name === "RangeInclusive") {
        return ty.args.some((a) => hasUnknown(model, a, typeParams, seen));
      }
      if (seen.has(ty.name)) return false;
      const st = model.structs.get(ty.name);
      if (st !== undefined) {
        seen.add(ty.name);
        const env = st.typeParams.length > 0 ? argMap(st.typeParams, ty.args) : undefined;
        const r = st.fields.some((f) => hasUnknown(model, env !== undefined ? subst(f.ty, env) : f.ty, typeParams, seen));
        seen.delete(ty.name);
        return r;
      }
      const en = model.enums.get(ty.name);
      if (en !== undefined) {
        seen.add(ty.name);
        const env = en.typeParams.length > 0 ? argMap(en.typeParams, ty.args) : undefined;
        const r = en.variants.some((v) =>
          v.payload.some((t) => hasUnknown(model, env !== undefined ? subst(t, env) : t, typeParams, seen)),
        );
        seen.delete(ty.name);
        return r;
      }
      return true;
    }
  }
}

/**
 * IsView（core/03 §1.1、§1.2）：str / []T / fn(A)->B / 栈 dyn 与 mut dyn（name 键
 * "dyn" / "mutdyn"，S1.3 起有 AST 入口），结构体与枚举按字段 / 负载传染；
 * 泛型实参代换后递归。裸类型形参（typeParams 内）按“可能含视图”取真（core/03 §3.3a 第 4 条）。
 */
export function isView(
  model: DesugarResult,
  ty: CoreType | null,
  typeParams: ReadonlySet<string> = new Set(),
  seen: Set<string> = new Set(),
): boolean {
  if (ty === null) return false;
  switch (ty.kind) {
    case "unknown":
      return false; // Q4：未知类型不报
    case "slice":
    case "closure":
      return true;
    case "star":
      return false;
    case "nullable":
      return isView(model, ty.inner, typeParams, seen);
    case "array":
      return isView(model, ty.elem, typeParams, seen);
    case "tuple":
      return ty.items.some((t) => isView(model, t, typeParams, seen));
    case "name": {
      if (typeParams.has(ty.name)) return true;
      if (ty.name === "str") return true;
      // S1.3 B1：栈 `dyn Trait` / `mut dyn Trait` 是借用胖指针（视图），按视图公理
      if (ty.name === "dyn" || ty.name === "mutdyn") return true;
      if (SCALARS.has(ty.name) || ty.name === "literal" || ty.name === "String" || ty.name === "AnyError") return false;
      if (ty.name === "Vec" || ty.name === "SlotBuf" || ty.name === "SlotPut" || ty.name === "Range" || ty.name === "RangeInclusive") {
        return ty.args.some((a) => isView(model, a, typeParams, seen));
      }
      if (seen.has(ty.name)) return false;
      const st = model.structs.get(ty.name);
      if (st !== undefined) {
        seen.add(ty.name);
        const env = st.typeParams.length > 0 ? argMap(st.typeParams, ty.args) : undefined;
        const r = st.fields.some((f) => isView(model, env !== undefined ? subst(f.ty, env) : f.ty, typeParams, seen));
        seen.delete(ty.name);
        return r;
      }
      const en = model.enums.get(ty.name);
      if (en !== undefined) {
        seen.add(ty.name);
        const env = en.typeParams.length > 0 ? argMap(en.typeParams, ty.args) : undefined;
        const r = en.variants.some((v) =>
          v.payload.some((t) => isView(model, env !== undefined ? subst(t, env) : t, typeParams, seen)),
        );
        seen.delete(ty.name);
        return r;
      }
      return false;
    }
  }
}

/**
 * 形参落点：仅“调用方位置”的 Place(p) 能流出函数（core/02 §2.6 落点表，MVP 同步函数）。
 * 默认只读的 UniqueMove / SharedValue / heap 形参与泛型只读形参按地址传（调用方位置）；
 * TrivialCopy 按值复制（被调方副本，core/03 §3.3 N1）；own 形参为被调方所有。
 */
export function placeCanEscape(
  model: DesugarResult,
  p: { readonly mode: ParamMode; readonly ty: CoreType | null },
  typeParams: ReadonlySet<string> = new Set(),
): boolean {
  if (p.mode === "own") return false;
  if (p.mode === "mut") return true;
  // S1.3 B1：`mut dyn` 形参（mut 写在类型里）是调用方位置的独占借用
  const pk = p.ty !== null ? peelNullable(p.ty) : null;
  if (pk !== null && pk.kind === "name" && pk.name === "mutdyn") return true;
  if (p.ty !== null && p.ty.kind === "name" && typeParams.has(p.ty.name)) return true; // 泛型只读形参按地址
  return storageClass(model, p.ty) !== "trivial" || (p.ty !== null && peelNullable(p.ty).kind === "star");
}

// ---------------------------------------------------------------------------
// 表达式类型推导
// ---------------------------------------------------------------------------

/** 调用方绑定环境：类型推导只需按名取绑定类型 */
export interface InferEnv {
  readonly bindingType: (name: string) => CoreType | null;
  readonly typeParamBounds?: (tpName: string) => readonly string[] | undefined;
}

const i64 = (): CoreType => name("i64");
const strTy = (): CoreType => name("str");

function memIntrinsicKind(model: DesugarResult, c: CoreExpr): "swap" | "replace" | "take" | null {
  if (c.kind === "opaque" && c.path !== null) {
    const joined = c.path.join(".");
    if (joined === "mem.swap" || joined === "std.mem.swap") return "swap";
    if (joined === "mem.replace" || joined === "std.mem.replace") return "replace";
    if (joined === "mem.take" || joined === "std.mem.take") return "take";
  }
  if (c.kind === "ident") {
    if (c.name === "__jn_mem_swap") return "swap";
    if (c.name === "__jn_mem_replace") return "replace";
    if (c.name === "__jn_mem_take") return "take";
    if (c.name === "swap" || c.name === "replace" || c.name === "take") {
      const userSig = model.sigs.get(c.name);
      if (userSig === undefined || userSig.typeParams.length === 1) {
        return c.name;
      }
    }
  }
  return null;
}

function memIntrinsicSig(
  model: DesugarResult,
  e: Extract<CoreExpr, { kind: "call" }>,
  env: InferEnv,
): FnSig | null {
  const kind = memIntrinsicKind(model, e.callee);
  if (kind === null) return null;
  const t0: CoreType =
    e.args[0] !== undefined
      ? (inferType(model, e.args[0].expr, env) ?? { kind: "unknown" })
      : { kind: "unknown" };
  if (kind === "swap") {
    return {
      typeParams: [],
      params: [
        { name: "a", isSelf: false, mode: "mut", ty: t0 },
        { name: "b", isSelf: false, mode: "mut", ty: t0 },
      ],
      ret: null,
    };
  }
  if (kind === "replace") {
    return {
      typeParams: [],
      params: [
        { name: "dest", isSelf: false, mode: "mut", ty: t0 },
        { name: "src", isSelf: false, mode: "own", ty: t0 },
      ],
      ret: t0,
    };
  }
  return {
    typeParams: [],
    params: [{ name: "dest", isSelf: false, mode: "mut", ty: t0 }],
    ret: t0,
  };
}

function traitMethodFallbackSig(rt: CoreType, methodName: string): BuiltinSig | null {
  const selfTy = autoDeref(rt);
  if (methodName === "eq") {
    const sig: FnSig = {
      typeParams: [],
      params: [
        { name: "self", isSelf: true, mode: null, ty: selfTy },
        { name: "other", isSelf: false, mode: null, ty: selfTy },
      ],
      ret: name("bool"),
    };
    return { sig, err: null, retView: null, typeParamBounds: {}, doc: "next/01 §1.2", isIter: false };
  }
  if (methodName === "cmp") {
    const sig: FnSig = {
      typeParams: [],
      params: [
        { name: "self", isSelf: true, mode: null, ty: selfTy },
        { name: "other", isSelf: false, mode: null, ty: selfTy },
      ],
      ret: name("Ordering"),
    };
    return { sig, err: null, retView: null, typeParamBounds: {}, doc: "next/01 §1.2", isIter: false };
  }
  if (methodName === "hash") {
    const sig: FnSig = {
      typeParams: [],
      params: [{ name: "self", isSelf: true, mode: null, ty: selfTy }],
      ret: name("u64"),
    };
    return { sig, err: null, retView: null, typeParamBounds: {}, doc: "next/01 §1.2", isIter: false };
  }
  return null;
}

/** 形参模态序列相同即可共用一份签名做模态检查（具体类型仍由声明期 IT-5 选定）。 */
function modesEqual(a: FnSig, b: FnSig): boolean {
  if (a.params.length !== b.params.length) return false;
  for (let i = 0; i < a.params.length; i++) {
    if ((a.params[i]!.mode ?? null) !== (b.params[i]!.mode ?? null)) return false;
    if (a.params[i]!.isSelf !== b.params[i]!.isSelf) return false;
  }
  return true;
}

/**
 * 关联函数（无 self）的唯一或模态一致候选。
 * implId 对得上用它；对不上再退回唯一候选或模态序列相同的任一候选。
 * 模态不一致且没有 implId 时返回 null——调用点已经是 E0518，不再编一份空签名。
 */
export function assocFnCandidate(
  model: DesugarResult,
  owner: string,
  member: string,
  implId: string | undefined,
): MethodSig | null {
  const cands = [
    ...(model.methodSigs.get(`${owner}.${member}`) ?? []),
    ...(model.methodSigs.get(`*.${member}`) ?? []),
  ].filter((ms) => !ms.viaDefault && !ms.sig.params.some((p) => p.isSelf));
  if (cands.length === 0) return null;
  if (implId !== undefined) {
    const hit = cands.find((ms) => ms.implId === implId && ms.member === member);
    if (hit !== undefined) return hit;
  }
  if (cands.length === 1) return cands[0]!;
  if (cands.every((ms) => modesEqual(ms.sig, cands[0]!.sig))) return cands[0]!;
  return null;
}

/** `dyn Tr` / `mut dyn Tr` 的方法签名在 trait 上（self 是首参）。`*.m` 不得先匹配到 dyn。 */
function dynMethodSig(model: DesugarResult, rt: CoreType, method: string): FnSig | null {
  const t = autoDeref(rt);
  if (t.kind !== "name" || (t.name !== "dyn" && t.name !== "mutdyn")) return null;
  const trait = t.args[0];
  if (trait === undefined || trait.kind !== "name") return null;
  return model.sigs.get(`${trait.name}.${method}`) ?? null;
}

/** 类型形参头 `T.f`：按 `T: Tr` 取 trait 成员签名（与字段路径的 bound 查找同一张表）。 */
function boundMethodSig(model: DesugarResult, env: InferEnv, owner: string, member: string): FnSig | null {
  const bounds = env.typeParamBounds?.(owner);
  if (bounds === undefined) return null;
  for (const b of bounds) {
    const sig = model.sigs.get(`${b}.${member}`);
    if (sig !== undefined) return sig;
  }
  return null;
}

/** 被调签名：用户签名优先，内建方法 / 关联函数查表，返回签名与实参代换环境 */
function callSig(
  model: DesugarResult,
  e: Extract<CoreExpr, { kind: "call" }>,
  env: InferEnv,
): { sig: FnSig; substEnv: ReadonlyMap<string, CoreType> } | null {
  const memSig = memIntrinsicSig(model, e, env);
  if (memSig !== null) return { sig: memSig, substEnv: new Map() };
  const c = e.callee;
  if (c.kind === "ident") {
    const sig = model.sigs.get(c.name);
    if (sig !== undefined) return { sig, substEnv: new Map() };
    // 闭包值 / fn 形参被调：按绑定类型造签名（K-1 FlowContract 路径的返回类型来源，C3.5）
    const ct = env.bindingType(c.name);
    if (ct !== null && ct.kind === "closure") {
      return {
        sig: {
          typeParams: [],
          params: ct.params.map((ty, i) => ({ name: `p${i}`, isSelf: false, mode: ct.modes[i] ?? null, ty })),
          ret: ct.ret,
        },
        substEnv: new Map(),
      };
    }
    return null;
  }
  if (c.kind === "field") {
    const rt = inferType(model, c.target, env);
    if (rt === null) return null;
    if (rt.kind === "nullable" && c.name === "take") {
      const bi = BUILTIN_METHODS.get("T?.take");
      if (bi !== undefined) return { sig: bi.sig, substEnv: argMap(bi.sig.typeParams, [rt.inner]) };
    }
    const dynSig = dynMethodSig(model, rt, c.name);
    if (dynSig !== null) return { sig: dynSig, substEnv: new Map() };
    const key = receiverKey(rt);
    {
      const hit = selectMethodSig(model, rt, c.name);
      if (hit !== null) return { sig: hit.ms.sig, substEnv: hit.substEnv };
    }
    if (key !== null) {
      const bi = lookupBuiltinMethod(model, key, c.name);
      if (bi !== undefined) {
        const base = autoDeref(rt);
        const args = base.kind === "name" ? base.args : base.kind === "slice" || base.kind === "array" ? [base.elem] : [];
        return { sig: bi.sig, substEnv: argMap(bi.sig.typeParams, args) };
      }
      const tpBounds = env.typeParamBounds?.(key);
      if (tpBounds !== undefined) {
        for (const b of tpBounds) {
          const bSig = model.sigs.get(`${b}.${c.name}`);
          if (bSig !== undefined) {
            return { sig: bSig, substEnv: new Map([[b, autoDeref(rt)]]) };
          }
        }
      }
    }
    const tf = traitMethodFallbackSig(rt, c.name);
    if (tf !== null) return { sig: tf.sig, substEnv: new Map() };
    return null;
  }
  if (c.kind === "opaque" && c.path !== null) {
    const joined = c.path.join(".");
    const userFull = model.sigs.get(joined);
    if (userFull !== undefined) return { sig: userFull, substEnv: new Map() };
    const bi = BUILTIN_FUNCS.get(joined);
    if (bi !== undefined) return { sig: bi.sig, substEnv: new Map() };
    // 枚举变体构造 Packet.Data(...) → 枚举名
    if (c.path.length >= 2) {
      const owner = c.path[c.path.length - 2]!;
      const member = c.path[c.path.length - 1]!;
      const en = model.enums.get(owner);
      if (en !== undefined && en.variants.some((v) => v.name === member)) {
        return { sig: { typeParams: [], params: [], ret: name(en.name) }, substEnv: new Map() };
      }
      const as = assocFnCandidate(model, owner, member, e.implId);
      if (as !== null) return { sig: as.sig, substEnv: new Map() };
      const bs = boundMethodSig(model, env, owner, member);
      if (bs !== null) return { sig: bs, substEnv: new Map() };
    }
    const last = c.path[c.path.length - 1];
    if (last !== undefined) {
      const userLast = model.sigs.get(last);
      if (userLast !== undefined) return { sig: userLast, substEnv: new Map() };
    }
    return null;
  }
  return null;
}

function lookupBuiltinMethod(model: DesugarResult, key: string, methodName: string): BuiltinSig | undefined {
  const direct = BUILTIN_METHODS.get(`${key}.${methodName}`);
  if (direct !== undefined) return direct;
  if (key === "dyn" || key === "mutdyn") {
    return BUILTIN_METHODS.get(`dyn.${methodName}`);
  }
  const en = model.enums.get(key);
  if (en !== undefined && en.isError === true) {
    const errMethod = BUILTIN_METHODS.get(`<error>.${methodName}`);
    if (errMethod !== undefined) return errMethod;
    if (en.variants.some((v) => v.fieldNames !== null && v.fieldNames.includes("parent"))) {
      return BUILTIN_METHODS.get(`<error_parent>.${methodName}`);
    }
  }
  return undefined;
}

/** 接收者类型的查表键：具名取其名，切片取 "[]T"，数组取 "[N]T"（surface/03 §2 Q2 裁定） */
function receiverKey(ty: CoreType): string | null {
  const t = autoDeref(ty);
  if (t.kind === "name") return t.name;
  if (t.kind === "slice") return "[]T";
  if (t.kind === "array") return "[N]T";
  if (t.kind === "closure") return "fn";
  return null;
}

/**
 * P-24/R8：按接收者类型在 impl 候选中做目标模式匹配，选出唯一提供者。
 * 非默认提供者（固有/impl 自带方法体）优先于 trait 默认织入（§10.8）。
 * substEnv = impl 形参 → 实参绑定表（签名里的 impl 形参名经它代换）。
 */
export function selectMethodSig(
  model: DesugarResult,
  rt: CoreType,
  name: string,
): { ms: MethodSig; substEnv: ReadonlyMap<string, CoreType> } | null {
  const key = receiverKey(rt);
  const t = autoDeref(rt);
  const cands = [
    ...(key !== null ? (model.methodSigs.get(`${key}.${name}`) ?? []) : []),
    ...(model.methodSigs.get(`*.${name}`) ?? []),
  ];
  if (cands.length === 0) return null;
  const hits: { ms: MethodSig; env: ReadonlyMap<string, CoreType> }[] = [];
  for (const ms of cands) {
    const env = matchCorePattern(ms.target, new Set(ms.implTps), t);
    if (env !== null) hits.push({ ms, env });
  }
  if (hits.length === 0) return null;
  const pick = (hits.filter((h) => !h.ms.viaDefault)[0] ?? hits[0])!;
  return { ms: pick.ms, substEnv: pick.env };
}

/** 算符候选的同一选择（operands 基类型为接收者类型） */
export function selectOperator(
  model: DesugarResult,
  rt: CoreType,
  op: string,
  arity: number,
): { ms: MethodSig; substEnv: ReadonlyMap<string, CoreType> } | null {
  const key = receiverKey(rt);
  const t = autoDeref(rt);
  const cands = [
    ...(key !== null ? (model.operators?.get(`${key}.${op}.${arity}`) ?? []) : []),
    ...(model.operators?.get(`*.${op}.${arity}`) ?? []),
  ];
  for (const pass of [cands.filter((m) => !m.viaDefault), cands]) {
    for (const ms of pass) {
      const env = matchCorePattern(ms.target, new Set(ms.implTps), t);
      if (env !== null) return { ms, substEnv: env };
    }
  }
  return null;
}

/** 类型是否有覆盖本实例的自定义 drop（实例级判定：impl 目标须匹配） */
export function hasCustomDrop(model: DesugarResult, ty: CoreType): boolean {
  const t = autoDeref(ty);
  const key = receiverKey(t);
  const cands = [
    ...(key !== null ? (model.userDrop.get(key) ?? []) : []),
    ...(model.userDrop.get("*") ?? []),
  ];
  return cands.some((ms) => matchCorePattern(ms.target, new Set(ms.implTps), t) !== null);
}

/** 方法 / 调用的返回类型（实参代换后） */
function callRet(
  model: DesugarResult,
  e: Extract<CoreExpr, { kind: "call" }>,
  env: InferEnv,
): CoreType | null {
  const hit = callSig(model, e, env);
  if (hit === null) return null;
  return hit.sig.ret !== null ? subst(hit.sig.ret, hit.substEnv) : null;
}

/**
 * 变异点 (b1)：被调表达式按类型取 fn 签名，不限 ident。
 * 清空函数体则字段、下标、条件表达式上的函数值不再查模态。
 */
function closureFromSig(sig: FnSig): CoreType {
  return {
    kind: "closure",
    params: sig.params.map((p) => p.ty ?? { kind: "unknown" }),
    modes: sig.params.map((p) => p.mode),
    ret: sig.ret,
  };
}

function closureModesEqual(a: CoreType, b: CoreType): boolean {
  if (a.kind !== "closure" || b.kind !== "closure" || a.modes.length !== b.modes.length) return false;
  return a.modes.every((m, i) => (m ?? null) === (b.modes[i] ?? null));
}

/** 被调表达式的 fn 类型：绑定、函数名、`??` 和 `if` 臂都算。各臂模式必须相同。 */
function fnTypeOfExpr(model: DesugarResult, e: CoreExpr, env: InferEnv): CoreType | null {
  const raw = inferType(model, e, env);
  const peeled = raw?.kind === "nullable" || raw?.kind === "star" ? raw.inner : raw;
  const direct = peeled?.kind === "nullable" || peeled?.kind === "star" ? peeled.inner : peeled;
  if (direct?.kind === "closure") return direct;
  switch (e.kind) {
    case "ident": {
      const sig = model.sigs.get(e.name);
      return sig !== undefined ? closureFromSig(sig) : null;
    }
    case "own":
    case "unwrap":
      return fnTypeOfExpr(model, e.inner, env);
    case "coalesce":
      return fnTypeOfExpr(model, e.left, env);
    case "seq": {
      if (e.op !== "??" || e.exprs.length !== 2) return direct;
      const l = fnTypeOfExpr(model, e.exprs[0]!, env);
      const r = fnTypeOfExpr(model, e.exprs[1]!, env);
      if (l === null || r === null || !closureModesEqual(l, r)) return null;
      return l;
    }
    case "branch": {
      if (e.fallthrough) return null;
      let found: CoreType | null = null;
      for (const arm of e.arms) {
        const tail = armTailExpr(arm);
        if (tail === null) return null;
        const at = fnTypeOfExpr(model, tail, env);
        if (at === null || at.kind !== "closure") return null;
        if (found !== null && !closureModesEqual(found, at)) return null;
        found = at;
      }
      return found;
    }
    default:
      return direct;
  }
}

export function calleeClosureSig(
  model: DesugarResult,
  callee: CoreExpr,
  env: InferEnv,
): { sig: FnSig; builtin: null; substEnv: ReadonlyMap<string, CoreType> } | null {
  const ct = fnTypeOfExpr(model, callee, env);
  if (ct === null || ct.kind !== "closure") return null;
  return {
    sig: {
      typeParams: [],
      params: ct.params.map((ty, i) => ({ name: `p${i}`, isSelf: false, mode: ct.modes[i] ?? null, ty })),
      ret: ct.ret,
    },
    builtin: null,
    substEnv: new Map(),
  };
}

/** 内建签名：供 view 检查复用（C3.2 起） */
export function builtinSig(
  model: DesugarResult,
  e: Extract<CoreExpr, { kind: "call" }>,
  env: InferEnv,
): { sig: FnSig; builtin: BuiltinSig | null; substEnv: ReadonlyMap<string, CoreType> } | null {
  const memSig = memIntrinsicSig(model, e, env);
  if (memSig !== null) {
    return {
      sig: memSig,
      builtin: { sig: memSig, err: null, retView: null, typeParamBounds: {}, doc: "surface/03 §6.1", isIter: false },
      substEnv: new Map(),
    };
  }
  const c = e.callee;
  if (c.kind === "field") {
    const rt = inferType(model, c.target, env);
    if (rt === null) return null;
    if (rt.kind === "nullable" && c.name === "take") {
      const bi = BUILTIN_METHODS.get("T?.take");
      if (bi !== undefined) return { sig: bi.sig, builtin: bi, substEnv: argMap(bi.sig.typeParams, [rt.inner]) };
    }
    const dynSig = dynMethodSig(model, rt, c.name);
    if (dynSig !== null) return { sig: dynSig, builtin: null, substEnv: new Map() };
    const key = receiverKey(rt);
    {
      const hit = selectMethodSig(model, rt, c.name);
      if (hit !== null) return { sig: hit.ms.sig, builtin: null, substEnv: hit.substEnv };
    }
    if (key !== null) {
      const bi = lookupBuiltinMethod(model, key, c.name);
      if (bi !== undefined) {
        const base = autoDeref(rt);
        const args = base.kind === "name" ? base.args : base.kind === "slice" || base.kind === "array" ? [base.elem] : [];
        return { sig: bi.sig, builtin: bi, substEnv: argMap(bi.sig.typeParams, args) };
      }
      const tpBounds = env.typeParamBounds?.(key);
      if (tpBounds !== undefined) {
        for (const b of tpBounds) {
          const bSig = model.sigs.get(`${b}.${c.name}`);
          if (bSig !== undefined) {
            return { sig: bSig, builtin: null, substEnv: new Map([[b, autoDeref(rt)]]) };
          }
        }
      }
    }
    const tf = traitMethodFallbackSig(rt, c.name);
    if (tf !== null) return { sig: tf.sig, builtin: tf, substEnv: new Map() };
    const asFn = calleeClosureSig(model, c, env);
    if (asFn !== null) return asFn;
    return null;
  }
  if (c.kind === "opaque" && c.path !== null) {
    const joined = c.path.join(".");
    const userFull = model.sigs.get(joined);
    if (userFull !== undefined) return { sig: userFull, builtin: null, substEnv: new Map() };
    const bi = BUILTIN_FUNCS.get(joined);
    if (bi !== undefined) return { sig: bi.sig, builtin: bi, substEnv: new Map() };
    if (c.path.length >= 2) {
      const owner = c.path[c.path.length - 2]!;
      const member = c.path[c.path.length - 1]!;
      const as = assocFnCandidate(model, owner, member, e.implId);
      if (as !== null) return { sig: as.sig, builtin: null, substEnv: new Map() };
      const bs = boundMethodSig(model, env, owner, member);
      if (bs !== null) return { sig: bs, builtin: null, substEnv: new Map() };
    }
    const last = c.path[c.path.length - 1];
    if (last !== undefined) {
      const userLast = model.sigs.get(last);
      if (userLast !== undefined) return { sig: userLast, builtin: null, substEnv: new Map() };
    }
  }
  if (c.kind === "ident") {
    const sig = model.sigs.get(c.name);
    if (sig !== undefined) return { sig, builtin: null, substEnv: new Map() };
    // 与 callSig 同一回退：函数值 / 泛型函数值的模态在绑定的 fn 类型上
    const ct = env.bindingType(c.name);
    if (ct !== null && ct.kind === "closure") {
      return {
        sig: {
          typeParams: [],
          params: ct.params.map((ty, i) => ({ name: `p${i}`, isSelf: false, mode: ct.modes[i] ?? null, ty })),
          ret: ct.ret,
        },
        builtin: null,
        substEnv: new Map(),
      };
    }
  }
  return calleeClosureSig(model, c, env);
}

function branchValue(model: DesugarResult, e: Extract<CoreExpr, { kind: "branch" }>, env: InferEnv): CoreType | null {
  // 值位置的 branch（if/match 表达式）：各臂末尾 expr 语句类型一致才算得出；
  // S2.1b-3：发散臂（return/raise/break/continue 收尾）定型 never，不约束合流。
  // S2.1b-3 复验 B4：while/for 都脱糖成 loop、且能正常完成——loop/island 一律不算发散。
  const armDiverges = (stmts: readonly import("../hir/core_ast.js").CoreStmt[]): boolean => {
    const last = stmts[stmts.length - 1];
    if (last === undefined) return false;
    if (last.kind === "return" || last.kind === "raise" || last.kind === "break" || last.kind === "continue") return true;
    if (last.kind === "block") return armDiverges(last.stmts);
    return false;
  };
  let ty: CoreType | null = null;
  let decided = false;
  for (const arm of e.arms) {
    if (armDiverges(arm)) continue;
    const tail = armTailExpr(arm);
    const t = tail !== null ? inferType(model, tail, env) : null;
    if (t === null) return null;
    if (t.kind === "name" && t.name === "never") continue;
    if (!decided) {
      ty = t;
      decided = true;
    } else if (!typeEq(ty, t)) {
      return null;
    }
  }
  return decided ? ty : { kind: "name", name: "never", args: [] };
}

function normScalarName(n: string): string {
  if (n === "isize") return "i64";
  if (n === "usize") return "u64";
  return n;
}

export function typeEq(a: CoreType | null, b: CoreType | null): boolean {
  if (a === null || b === null) return a === b;
  if (a.kind !== b.kind) return false;
  switch (a.kind) {
    case "name":
      return normScalarName(a.name) === normScalarName((b as { name: string }).name) && a.args.length === (b as { args: readonly CoreType[] }).args.length &&
        a.args.every((x, i) => typeEq(x, (b as { args: readonly CoreType[] }).args[i]));
    case "star":
    case "nullable":
      return typeEq(a.inner, (b as { inner: CoreType }).inner);
    case "slice":
    case "array":
      return typeEq(a.elem, (b as { elem: CoreType }).elem);
    case "tuple":
      return a.items.length === (b as { items: readonly CoreType[] }).items.length &&
        a.items.every((x, i) => typeEq(x, (b as { items: readonly CoreType[] }).items[i]));
    case "closure":
      return true; // 闭包类型一致性的精确判定留给需要处
    case "unknown":
      return true;
  }
}

export function inferType(model: DesugarResult, e: CoreExpr, env: InferEnv): CoreType | null {
  switch (e.kind) {
    case "ident":
      return env.bindingType(e.name);
    case "self":
      return env.bindingType("self");
    case "literal":
      switch (e.lit) {
        case "string":
          return strTy();
        case "char":
          return name("char");
        case "bool":
          return name("bool");
        case "int":
          return i64();
        case "float":
          return name("f64");
        case "null":
          return nullable({ kind: "unknown" });
        default:
          return null;
      }
    case "own":
      return inferType(model, e.inner, env);
    case "unwrap": {
      const t = inferType(model, e.inner, env);
      return t !== null ? peelNullable(t) : null;
    }
    case "coalesce": {
      const t = inferType(model, e.left, env);
      return t !== null ? peelNullable(t) : null;
    }
    case "field": {
      const t = inferType(model, e.target, env);
      if (t === null) return null;
      const f = fieldType(model, t, e.name);
      return e.optional && f !== null ? nullable(f) : f;
    }
    case "index": {
      const t = inferType(model, e.target, env);
      if (t === null) return null;
      const base = autoDeref(t);
      {
        const opHit = selectOperator(model, base, "[]", 2);
        if (opHit !== null && opHit.ms.sig.ret != null) return subst(opHit.ms.sig.ret, opHit.substEnv);
      }
      if (e.index.kind === "struct" && (e.index.typeName === "Range" || e.index.typeName === "RangeInclusive")) {
        if (base.kind === "name" && (base.name === "String" || base.name === "str" || base.name === "literal")) {
          return strTy();
        }
        const el = elemType(t);
        if (el !== null) return { kind: "slice", elem: el };
      }
      return elemType(t);
    }
    case "struct": {
      if ((e.typeName === "Range" || e.typeName === "RangeInclusive") && e.fields.length > 0) {
        const elem = inferType(model, e.fields[0], env);
        return name(e.typeName, elem !== null ? [elem] : []);
      }
      return name(e.typeName, e.typeArgs ?? []);
    }
    case "alloc":
      return { kind: "star", inner: name(e.typeName, e.typeArgs ?? []) };
    case "stackalloc":
      // S2.1：`new stack [n]T { fill: v }` 定型为 []T 视图（next/07 §2 第 1 条）
      return { kind: "slice", elem: e.elem };
    case "arrlit": {
      // S2.1b-2 N1：数组构造定型为 array<elem>；无标注时取首元素类型
      const el =
        e.elem ??
        (e.items.length > 0
          ? inferType(model, e.items[0]!, env)
          : e.fill !== null
            ? inferType(model, e.fill, env)
            : null);
      return { kind: "array", elem: el ?? { kind: "unknown" } };
    }
    case "call":
      return callRet(model, e, env);
    case "pipe": {
      // |> 的返回类型即被调返回类型（left 占首参位）
      const fake: Extract<CoreExpr, { kind: "call" }> = { kind: "call", callee: e.callee, args: e.args, span: e.span };
      return callRet(model, fake, env);
    }
    case "closure":
      return {
        kind: "closure",
        params: e.params.map((p) => p.ty ?? { kind: "unknown" as const }),
        modes: e.params.map((p) => p.mode),
        ret: e.ret,
      };
    case "branch":
      return branchValue(model, e, env);
    case "opaque": {
      if (e.path !== null && e.path.length === 2) {
        const constTy = BUILTIN_CONST_MAP[`${e.path[0]}.${e.path[1]}`];
        if (constTy !== undefined) return name(constTy);
        const en = model.enums.get(e.path[0]);
        if (en !== undefined && en.variants.some((v) => v.name === e.path![1])) {
          return name(en.name);
        }
      }
      return null;
    }
    case "seq": {
      if (e.op !== undefined) {
        if (e.exprs.length === 1) {
          if (e.op === "!") return name("bool");
          const ot = inferType(model, e.exprs[0]!, env);
          if (ot === null) return null;
          const base = autoDeref(ot);
          {
            const opHit = selectOperator(model, base, e.op, 1);
            if (opHit !== null && opHit.ms.sig.ret != null) return subst(opHit.ms.sig.ret, opHit.substEnv);
          }
          return ot;
        }
        if (e.exprs.length === 2) {
          if (e.op === "==" || e.op === "!=" || e.op === "<" || e.op === "<=" || e.op === ">" || e.op === ">=") {
            return name("bool");
          }
          if (e.op === "??") {
            // S2.1b-2：`x ?? y` 定型为剥空的左操作数（core/01：结果与 T 同型）；
            // 左侧为 null 字面量（T? 元素未知）时取右操作数类型
            const nl = inferType(model, e.exprs[0]!, env);
            if (nl === null) return null;
            const pl = peelNullable(nl);
            return pl.kind === "unknown" ? inferType(model, e.exprs[1]!, env) : pl;
          }
          const lt = inferType(model, e.exprs[0]!, env);
          if (lt === null) return null;
          const base = autoDeref(lt);
          {
            const opHit = selectOperator(model, base, e.op, 2);
            if (opHit !== null && opHit.ms.sig.ret != null) return subst(opHit.ms.sig.ret, opHit.substEnv);
          }
          if (base.kind === "name") {
            if (e.op === "+" && (base.name === "String" || base.name === "str" || base.name === "literal")) {
              return name("String");
            }
          }
          return lt;
        }
      }
      return null;
    }
    case "loop":
    case "island":
      return null;
    default: {
      // S2.1b-3 复验 M4：穷尽断言——新增 CoreExpr 形态在此处编译失败，杜绝静默 fallthrough
      const _exhaustive: never = e;
      return _exhaustive;
    }
  }
}

/** 函数级推导环境：形参表 + 逐语句更新的绑定表 */
export function fnInferEnv(fn: CoreFn): { env: InferEnv; bind: (name: string, ty: CoreType | null) => void } {
  const table = new Map<string, CoreType | null>();
  for (const p of fn.params) table.set(p.name, p.ty);
  return {
    env: {
      bindingType: (n) => table.get(n) ?? null,
      typeParamBounds: (tp) => fn.typeParamBounds?.[tp],
    },
    bind: (n, ty) => table.set(n, ty),
  };
}
