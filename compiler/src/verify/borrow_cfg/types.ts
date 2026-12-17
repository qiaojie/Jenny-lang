// ============================================================================
// verify/borrow_cfg/types —— 所有权检查用的 CoreType 谓词与签名选取
// 存储归类（trivial / unique / shared）、视图谓词 IsView（core/03 §1.1、§1.2）、字段 / 元素 / 绑定下钻、
// 方法与内建签名选取。
// S5e（R15 S5 设计 §5.3）：由 sema/types.ts 迁来；自行推导表达式类型的函数删除——表达式的类型一律经 TypeEnv.exprType
// 读 decl_check 写在 Core 节点上的 `ty`，本模块不自己推。
// ============================================================================

import { declKeyOf, parseTupleFieldIndex, pkgModKeyOf, STD_PKG_ID, stdMemIntrinsicOf } from "../../core/ast.ts";
import { declKeyOfDecl, nomName, unameOfKey } from "../../sema/type_names.ts";
import { expandAliasWithMap } from "../../sema/type_subst.ts";
import type { CoreType, FnSig, MethodSig, ParamMode } from "../../core/types.ts";
import type { BindSel, BcExpr, BcFn, BcModule } from "./ir.ts";
import { matchCorePattern } from "../../core/types.ts";
import { armTailExpr } from "./ir.ts";
import { BUILTIN_CONST_MAP, BUILTIN_FUNCS, BUILTIN_METHODS, type BuiltinSig } from "../../sema/builtins.ts";
import { boundsExcludeView } from "../../sema/predicates.ts";
import { classifyParamPlacement } from "../../sema/param_placement.ts";
import { GC_DYN, GC_FN, GC_REF, GC_WEAK, gcBuiltinCoreSig, isGcSentinel, isStrongGcSentinel } from "../gc/gc_ownership.ts";

export type Storage = "trivial" | "unique" | "shared";

export const SCALARS = new Set([
  "i8", "i16", "i32", "i64", "u8", "u16", "u32", "u64", "isize", "usize",
  "f32", "f64", "bool", "char", "void", "never",
]);

const name = (n: string, args: readonly CoreType[] = []): CoreType => ({ kind: "name", name: n, args });
const nullable = (inner: CoreType): CoreType => ({ kind: "nullable", inner });

export function peelNullable(ty: CoreType): CoreType {
  return ty.kind === "nullable" ? peelNullable(ty.inner) : ty;
}

/** 方法接收者与字段访问脱一层壳（core/02 §2.5；台账 D246 根治：`arena T` / `arena(mut) T` 透明投射内层）。 */
export function autoDeref(ty: CoreType): CoreType {
  const t = peelNullable(ty);
  if (t.kind === "star") return peelNullable(t.inner);
  // `borrow T` / `borrow(mut) T`（guard）透明投射：成员与方法落到 `T`（next/05 §4.1）；句柄 `handle T` 不脱壳（P-20 裁定 4）
  if (t.kind === "name" && (t.name === GUARD_READ || t.name === GUARD_MUT) && t.args[0] !== undefined) return peelNullable(t.args[0]);
  if (t.kind === "name" && (t.name === ARENA_READ || t.name === ARENA_MUT) && t.args[0] !== undefined) return peelNullable(t.args[0]);
  // S2.4-1（core/02 §2.5、next/01 §2.1）：强 gc T 与 gc dyn 透明脱壳一层（gc(weak) 与 gc fn 不脱壳）
  if (t.kind === "name" && (t.name === GC_REF || t.name === GC_DYN) && t.args[0] !== undefined) return peelNullable(t.args[0]);
  return t;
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

/** CoreType 分桶键（与 build.ts implBucket 同口径，供 assocBindings 查表） */
function coreTypeBucket(t: CoreType): string {
  switch (t.kind) {
    case "name": return t.name;
    case "slice": return t.mutable === true ? "mut []T" : "[]T";
    case "array": return "[N]T";
    case "closure": return "fn";
    case "nullable":
    case "star":
      return coreTypeBucket(t.inner);
    default:
      return "*";
  }
}

function serCoreType(t: CoreType): string {
  switch (t.kind) {
    case "name": return t.args.length === 0 ? t.name : `${t.name}<${t.args.map(serCoreType).join(",")}>`;
    case "star": return `*${serCoreType(t.inner)}`;
    case "nullable": return `${serCoreType(t.inner)}?`;
    case "slice": return `${t.mutable === true ? "mut " : ""}[]${serCoreType(t.elem)}`;
    case "array": return `[${t.len ?? "_"}]${serCoreType(t.elem)}`;
    case "tuple": return `(${t.items.map(serCoreType).join(",")})`;
    case "closure": return `fn(${t.params.map(serCoreType).join(",")})->${t.ret !== null ? serCoreType(t.ret) : "void"}`;
    case "const": return `#${t.value}`;
    case "unknown": return "?";
  }
}

/**
 * 具体宿主关联类型投影归一唯一入口（next/01 §1.1 第 3 条；R1/R2 根本修复）：
 * 按 `model.assocBindings` 逐跳匹配 `impl Trait for Target` 的 `type X = Bound` 绑定，
 * 恰有 1 个候选（按 `(traitKey, bound)` 去重配对 `.jni`/`.jn`）时展开；0 命中或 ≥2 歧义一律返回 null（由调用方失败关闭）。
 */
export function resolveConcreteCoreAssoc(
  model: BcModule,
  hostTy: CoreType,
  segs: readonly string[],
  firstTrait?: string,
  depth = 0,
): CoreType | null {
  if (depth > 8 || segs.length === 0 || model.assocBindings === undefined) return null;
  let cur: CoreType = hostTy;
  for (let i = 0; i < segs.length; i++) {
    const seg = segs[i]!;
    const bucket = coreTypeBucket(cur);
    const cands = [
      ...(model.assocBindings.get(`${bucket}.${seg}`) ?? []),
      ...(bucket !== "*" ? (model.assocBindings.get(`*.${seg}`) ?? []) : []),
    ];
    const resolved: CoreType[] = [];
    const seen = new Set<string>();
    for (const c of cands) {
      if (i === 0 && firstTrait !== undefined && c.traitKey !== firstTrait) continue;
      const theta = matchCorePattern(c.target, new Set(c.implTps), cur, new Map(), model.targetPtrBytes ?? 8);
      if (theta === null) continue;
      const env = new Map<string, CoreType>(theta);
      env.set("Self", cur);
      const nextTy = subst(c.bound, env, model);
      const dedup = `${c.traitKey ?? ""}|${serCoreType(nextTy)}`;
      if (seen.has(dedup)) continue;
      seen.add(dedup);
      resolved.push(nextTy);
    }
    if (resolved.length !== 1) return null;
    cur = resolved[0]!;
    if (cur.kind === "name") {
      const nested = parseAssocProj(cur.name);
      if (nested !== null) {
        const sub = resolveConcreteCoreAssoc(model, { kind: "name", name: nested.root, args: cur.args }, nested.segs, nested.firstTrait, depth + 1);
        if (sub !== null) cur = sub;
      }
    }
  }
  return cur;
}

export function subst(ty: CoreType, env: ReadonlyMap<string, CoreType>, model?: BcModule): CoreType {
  switch (ty.kind) {
    case "name": {
      const hit = env.get(ty.name);
      if (hit !== undefined) return hit;
      const proj = parseAssocProj(ty.name);
      if (proj !== null) {
        const rootHit = env.get(proj.root);
        if (rootHit !== undefined) {
          if (rootHit.kind === "name") {
            const hitProj = parseAssocProj(rootHit.name);
            if (hitProj !== null) {
              const args = ty.args.length === 0 ? [] : ty.args.map((a) => subst(a, env, model));
              return {
                kind: "name",
                name: assocProjName([hitProj.root, ...hitProj.segs, ...proj.segs], hitProj.firstTrait),
                args,
              };
            }
          }
          if (model !== undefined) {
            const norm = resolveConcreteCoreAssoc(model, rootHit, proj.segs, proj.firstTrait);
            if (norm !== null) return norm;
          }
          if (rootHit.kind === "name") {
            const args = ty.args.length === 0 ? [] : ty.args.map((a) => subst(a, env, model));
            return { kind: "name", name: assocProjName([rootHit.name, ...proj.segs], proj.firstTrait), args };
          }
        }
      }
      if (ty.args.length === 0) return ty;
      return { kind: "name", name: ty.name, args: ty.args.map((a) => subst(a, env, model)) };
    }
    case "star":
      return { kind: "star", inner: subst(ty.inner, env, model) };
    case "nullable":
      return { kind: "nullable", inner: subst(ty.inner, env, model) };
    case "slice":
      return { kind: "slice", ...(ty.mutable === true ? { mutable: true } : {}), elem: subst(ty.elem, env, model) };
    case "array":
      return { kind: "array", elem: subst(ty.elem, env, model) };
    case "tuple":
      return { kind: "tuple", items: ty.items.map((i) => subst(i, env, model)) };
    case "closure":
      return {
        kind: "closure",
        params: ty.params.map((p) => subst(p, env, model)),
        modes: ty.modes,
        ret: ty.ret !== null ? subst(ty.ret, env, model) : null,
      };
    case "const":
    case "unknown":
      return ty;
  }
}

/** 字段类型：结构体字段查表（含泛型实参代换）；tuple 按 .0/.1 下标。 */
export function fieldType(model: BcModule, ty: CoreType, field: string): CoreType | null {
  const cur = autoDeref(ty);
  if (cur.kind === "name") {
    const st = model.structs.get(cur.name);
    if (st === undefined) return null;
    const f = st.fields.find((x) => x.name === field);
    if (f === undefined) return null;
    return st.typeParams.length > 0 ? subst(f.ty, argMap(st.typeParams, cur.args), model) : f.ty;
  }
  if (cur.kind === "tuple") {
    const i = parseTupleFieldIndex(field);
    return i !== null ? (cur.items[i] ?? null) : null;
  }
  return null;
}

/** 枚举变体负载类型：variantIndex 按下标、variantField 按字段名 */
function variantPayload(
  model: BcModule,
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
    return t === undefined ? null : subst(t, env, model);
  }
  if (v.fieldNames === null) return null;
  const i = v.fieldNames.indexOf(pick);
  if (i < 0) return null;
  const t = v.payload[i];
  return t === undefined ? null : subst(t, env, model);
}

/** 容器 / 序列元素类型（for 元素、下标）：Vec/SlotBuf/[]T/[N]T/arena []T → T；String/str/arena str → char */
export function elemType(ty: CoreType): CoreType | null {
  const t = autoDeref(ty);
  switch (t.kind) {
    case "slice":
    case "array":
      return t.elem;
    case "name":
      if (t.name === "Vec" || t.name === "SlotBuf" || t.name === "InlineBuf" || t.name === ARENA_SLICE || t.name === ARENA_MUT_SLICE) return t.args[0] ?? null;
      if (t.name === "String" || t.name === "str" || t.name === "literal" || t.name === ARENA_STR) return name("char");
      return null;
    default:
      return null;
  }
}

/** 绑定选择路径下钻：从宿主类型求被绑定部分类型 */
export function selType(model: BcModule, hostTy: CoreType, sel: readonly BindSel[]): CoreType | null {
  let ty: CoreType | null = hostTy;
  for (const s of sel) {
    if (ty === null && s.kind !== "variantIndex" && !(s.kind === "variantField" && s.variant !== "")) return null;
    switch (s.kind) {
      case "whole":
        break;
      case "elem":
        ty = elemType(ty!);
        break;
      case "index":
        ty = name("i64");
        break;
      case "variantIndex": {
        const next: CoreType | null = ty !== null ? variantPayload(model, ty, s.variant, s.index) : null;
        ty = next ?? (s.owner !== undefined ? variantPayload(model, name(s.owner), s.variant, s.index) : null);
        break;
      }
      case "variantField": {
        // 单段 / 模块限定结构体 record 模式（variant===""）按结构体字段下钻
        if (s.variant === "") {
          ty = fieldType(model, ty!, s.field);
        } else {
          const next: CoreType | null = ty !== null ? variantPayload(model, ty, s.variant, s.field) : null;
          ty = next ?? (s.owner !== undefined ? variantPayload(model, name(s.owner), s.variant, s.field) : null);
        }
        break;
      }
      case "tupleIndex":
        ty = autoDeref(ty!).kind === "tuple" ? ((autoDeref(ty!) as { items: readonly CoreType[] }).items[s.index] ?? null) : null;
        break;
      case "some":
        ty = peelNullable(ty!);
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

/**
 * 句柄与 guard 的核心类型哨兵名（S2.2-1，next/05 §1.1、§4.1）：`handle(own) T`、弱柄 `handle T`、`borrow T`、`borrow(mut) T`，
 * 内层类型放在 `args[0]`。主柄与 guard 是 UniqueMove ∧ NeedsDrop（拷贝报 E0211、`own` 移交由 σ 跟踪），弱柄是 TrivialCopy ∧ ¬NeedsDrop
 */
export const HANDLE_OWN = "<handle_own>";
export const HANDLE_WEAK = "<handle>";
export const GUARD_READ = "<borrow>";
export const GUARD_MUT = "<borrow_mut>";
/** S2.3-1a/1d（next/04 §1.2、§4.1、§6.5、§6.6）：Arena 胖指针核心类型哨兵（均为 TrivialCopy ∧ ¬IsView） */
export const ARENA_READ = "<arena>";
export const ARENA_MUT = "<arena_mut>";
export const ARENA_STR = "<arena_str>";
export const ARENA_SLICE = "<arena_slice>";
export const ARENA_MUT_SLICE = "<arena_mut_slice>";
/** FFI-1（P-02 §3.2）：原生指针核心类型哨兵（TrivialCopy ∧ ¬IsView ∧ ¬NeedsDrop） */
export const RAW_READ = "<raw>";
export const RAW_MUT = "<raw_mut>";
export function refSentinel(ctor: "handle" | "borrow", params: readonly string[]): string {
  return ctor === "handle" ? (params.includes("own") ? HANDLE_OWN : HANDLE_WEAK) : params.includes("mut") ? GUARD_MUT : GUARD_READ;
}
export function isArenaSentinel(name: string): boolean {
  return name === ARENA_READ || name === ARENA_MUT || name === ARENA_STR || name === ARENA_SLICE || name === ARENA_MUT_SLICE;
}
export function isRawSentinel(name: string): boolean {
  return name === RAW_READ || name === RAW_MUT;
}
export function isRefSentinel(name: string): boolean {
  return name === HANDLE_OWN || name === HANDLE_WEAK || name === GUARD_READ || name === GUARD_MUT || isArenaSentinel(name) || isGcSentinel(name) || isRawSentinel(name);
}

/** 存储归类：UniqueMove / SharedValue / TrivialCopy（原 ownership_checker classify，统一覆盖裸形参、Self、抽象关联类型投影及复合包装） */
export function storageClass(
  model: BcModule,
  ty: CoreType | null,
  scope?: ViewScope,
  seen: Set<string> = new Set(),
): Storage {
  if (ty === null) return "trivial";
  switch (ty.kind) {
    case "const":
    case "unknown":
    case "slice":
      // str / []T 在本片按描述符的平凡复制处理。E0207 归 C3。
      return "trivial";
    case "closure":
      return "trivial";
    case "star":
      return "unique";
    case "nullable":
      return storageClass(model, ty.inner, scope, seen);
    case "array":
      return storageClass(model, ty.elem, scope, seen);
    case "tuple":
      return combine(ty.items.map((t) => storageClass(model, t, scope, seen)));
    case "name": {
      const proj = parseAssocProj(ty.name);
      if (proj !== null) {
        if (scope !== undefined && scope.allTypeParams.has(proj.root)) {
          const absBs = resolveCoreAssocBounds(model, ty.name, scope.allTypeParams, scope.typeParamBounds) ?? [];
          if (absBs.includes("TrivialCopy")) return "trivial";
          if (absBs.includes("SharedValue")) return "shared";
          return "unique";
        }
        // R2（next/01 §1.1 第 3 条）：具体根投影 `<assoc:C.Item>` 先按 impl 绑定归一，归一不了时失败关闭为 unique
        const norm = resolveConcreteCoreAssoc(model, { kind: "name", name: proj.root, args: ty.args }, proj.segs, proj.firstTrait);
        if (norm !== null) return storageClass(model, norm, scope, seen);
        return "unique";
      }
      const absBs = abstractCoreBounds(model, ty, scope);
      if (absBs !== null) {
        if (absBs.includes("TrivialCopy")) return "trivial";
        if (absBs.includes("SharedValue")) return "shared";
        return "unique";
      }
      if (SCALARS.has(ty.name) || ty.name === "str" || ty.name === "literal" || ty.name === "ArenaError" || ty.name === "FmtError") return "trivial";
      if (ty.name === HANDLE_OWN || ty.name === GUARD_READ || ty.name === GUARD_MUT) return "unique";
      if (ty.name === HANDLE_WEAK || isArenaSentinel(ty.name) || ty.name === GC_WEAK || isRawSentinel(ty.name)) return "trivial";
      if (isStrongGcSentinel(ty.name)) return "shared";
      // FFI-1（P-39 §4）：内建 Phantom<T>（未被用户同名结构体遮蔽）所有权类别透传 T
      if (ty.name === "Phantom" && !model.structs.has("Phantom")) {
        return combine(ty.args.map((a) => storageClass(model, a, scope, seen)));
      }
      // 自定义 drop 优先于 String / 字段归类，避免复制后双析构。
      if (hasCustomDrop(model, ty)) return "unique";
      if (ty.name === "String") return "shared";
      if (ty.name === "Vec" || ty.name === "StringBuf" || ty.name === "SlotBuf" || ty.name === "InlineBuf" || ty.name === "AnyError" || ty.name === "BumpArena") return "unique";
      if (seen.has(ty.name)) return "trivial";
      const st = model.structs.get(ty.name);
      if (st !== undefined) {
        seen.add(ty.name);
        const env = st.typeParams.length > 0 ? argMap(st.typeParams, ty.args) : undefined;
        const parts = st.fields.map((f) => storageClass(model, env !== undefined ? subst(f.ty, env, model) : f.ty, scope, seen));
        seen.delete(ty.name);
        return combine(parts);
      }
      const en = model.enums.get(ty.name);
      if (en !== undefined) {
        seen.add(ty.name);
        const env = en.typeParams.length > 0 ? argMap(en.typeParams, ty.args) : undefined;
        const parts = en.variants.flatMap((v) =>
          v.payload.map((t) => storageClass(model, env !== undefined ? subst(t, env, model) : t, scope, seen)),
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

/**
 * 类型里是否含 guard（`borrow T` / `borrow(mut) T`，直接是、或经结构体字段 / 枚举载荷 / 类型实参 / 元组 / 数组 / 可空含有）：
 * 带着 guard 的值离开持有位置时要查逃逸（next/05 §5.2、§3.5）。句柄本身不算 guard
 */
export function containsGuard(model: BcModule, ty: CoreType | null, seen: Set<string> = new Set()): boolean {
  if (ty === null) return false;
  switch (ty.kind) {
    case "const":
    case "unknown":
    case "slice":
    case "closure":
      return false;
    case "star":
    case "nullable":
      return containsGuard(model, ty.inner, seen);
    case "array":
      return containsGuard(model, ty.elem, seen);
    case "tuple":
      return ty.items.some((t) => containsGuard(model, t, seen));
    case "name": {
      const proj = parseAssocProj(ty.name);
      if (proj !== null) {
        const norm = resolveConcreteCoreAssoc(model, { kind: "name", name: proj.root, args: ty.args }, proj.segs, proj.firstTrait);
        if (norm !== null) return containsGuard(model, norm, seen);
        return false;
      }
      if (ty.name === GUARD_READ || ty.name === GUARD_MUT) return true;
      if (isRefSentinel(ty.name)) return false;
      if (ty.args.some((a) => containsGuard(model, a, seen))) return true;
      if (seen.has(ty.name)) return false;
      const st = model.structs.get(ty.name);
      if (st !== undefined) {
        seen.add(ty.name);
        const env = st.typeParams.length > 0 ? argMap(st.typeParams, ty.args) : undefined;
        const r = st.fields.some((f) => containsGuard(model, env !== undefined ? subst(f.ty, env, model) : f.ty, seen));
        seen.delete(ty.name);
        return r;
      }
      const en = model.enums.get(ty.name);
      if (en !== undefined) {
        seen.add(ty.name);
        const env = en.typeParams.length > 0 ? argMap(en.typeParams, ty.args) : undefined;
        const r = en.variants.some((v) => v.payload.some((t) => containsGuard(model, env !== undefined ? subst(t, env, model) : t, seen)));
        seen.delete(ty.name);
        return r;
      }
      return false;
    }
  }
}

export function needsDrop(model: BcModule, ty: CoreType | null): boolean {
  return storageClass(model, ty) !== "trivial";
}

/**
 * Q4 免报口径（m2 §7）：类型树中含不可解析片段即未知——
 * unknown 词（borrow / arena 等 M5 词脱糖结果）、未声明名（BumpArena 等）、
 * 裸类型形参（可解的代换后仍裸名也计）。调用方对未知位置一律不报诊断。
 */
export function hasUnknown(
  model: BcModule,
  ty: CoreType | null,
  typeParams: ReadonlySet<string> = new Set(),
  seen: Set<string> = new Set(),
): boolean {
  if (ty === null) return true;
  switch (ty.kind) {
    case "const":
      return false;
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
      // FFI-1：raw T / raw(mut) T 恒为 TrivialCopy ∧ ¬IsView，哪怕内层为泛型形参 T 也不属未知
      if (isRawSentinel(ty.name)) return false;
      if (isRefSentinel(ty.name) || SCALARS.has(ty.name) || ty.name === "str" || ty.name === "literal" || ty.name === "String" || ty.name === "StringBuf" || ty.name === "FmtError" || ty.name === "AnyError" || ty.name === "BumpArena" || ty.name === "ArenaError") {
        return ty.args.some((a) => hasUnknown(model, a, typeParams, seen));
      }
      if (ty.name === "InlineBuf") {
        return ty.args[0] !== undefined ? hasUnknown(model, ty.args[0], typeParams, seen) : false;
      }
      if (ty.name === "Vec" || ty.name === "SlotBuf" || ty.name === "SlotPut" || ty.name === "Range" || ty.name === "RangeInclusive" || (ty.name === "Phantom" && !model.structs.has("Phantom"))) {
        return ty.args.some((a) => hasUnknown(model, a, typeParams, seen));
      }
      if (seen.has(ty.name)) return false;
      const st = model.structs.get(ty.name);
      if (st !== undefined) {
        seen.add(ty.name);
        const env = st.typeParams.length > 0 ? argMap(st.typeParams, ty.args) : undefined;
        const r = st.fields.some((f) => hasUnknown(model, env !== undefined ? subst(f.ty, env, model) : f.ty, typeParams, seen));
        seen.delete(ty.name);
        return r;
      }
      const en = model.enums.get(ty.name);
      if (en !== undefined) {
        seen.add(ty.name);
        const env = en.typeParams.length > 0 ? argMap(en.typeParams, ty.args) : undefined;
        const r = en.variants.some((v) =>
          v.payload.some((t) => hasUnknown(model, env !== undefined ? subst(t, env, model) : t, typeParams, seen)),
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
/** 未归一关联类型投影的专用哨兵编码（`<assoc:T.Item>` / `<assoc:Self.Item>` / `<assoc:T.It.Item>`）：
 * 与含点包标签的唯一名（如 `Node~my.lib::m`）及既有 `<...>` 哨兵均天然不相交 */
export const ASSOC_PROJ_PREFIX = "<assoc:";
export function assocProjName(segments: readonly string[], firstTrait?: string): string {
  const body = segments.join(".");
  return firstTrait !== undefined && firstTrait !== ""
    ? `${ASSOC_PROJ_PREFIX}${body}@${firstTrait}>`
    : `${ASSOC_PROJ_PREFIX}${body}>`;
}
export function isAssocProjName(name: string): boolean {
  return name.startsWith(ASSOC_PROJ_PREFIX) && name.endsWith(">");
}
export function parseAssocProj(
  name: string,
): { readonly root: string; readonly segs: readonly string[]; readonly firstTrait?: string } | null {
  if (!isAssocProjName(name)) return null;
  const raw = name.slice(ASSOC_PROJ_PREFIX.length, -1);
  const at = raw.indexOf("@");
  const body = at >= 0 ? raw.slice(0, at) : raw;
  const firstTrait = at >= 0 ? raw.slice(at + 1) : undefined;
  const parts = body.split(".");
  if (parts.length < 2 || parts.some((p) => p === "")) return null;
  return {
    root: parts[0]!,
    segs: parts.slice(1),
    ...(firstTrait !== undefined && firstTrait !== "" ? { firstTrait } : {}),
  };
}

/** 抽象类型视图/类别/约束判定作用域：统一表达类型形参、Self 与未归一关联类型投影（一处定义，各入口共用） */
export interface ViewScope {
  /** 未排除视图的裸类型形参集合（含 Self） */
  readonly viewParams: ReadonlySet<string>;
  /** 作用域内全部类型形参集合（含 Self 与带 NonView 约束的形参，用于识别抽象关联类型投影根） */
  readonly allTypeParams: ReadonlySet<string>;
  /** 可选：类型形参的 trait 约束表（用于按 model.assocBounds 逐跳解析单级与多级抽象投影） */
  readonly typeParamBounds?: (tp: string) => readonly string[] | undefined;
  /** R1 具体视图检查模式（checkViewContainer / drop 自检）：仅跳过根在 allTypeParams 内的抽象投影（交 decl_check 报 E0515），具体根投影仍归一并失败关闭 */
  readonly concreteOnly?: boolean;
}

/**
 * CoreType 抽象关联类型投影约束解析唯一入口（单级 `T.Item`/`Self.Item` 与多级 `T.It.Item` 同口径）：
 * 逐跳查 `model.assocBounds`，每跳恰 1 个 trait 声明该关联类型才展开；0 命中或 >=2 歧义一律失败关闭返回空表 `[]`。
 */
export function resolveCoreAssocBounds(
  model: BcModule,
  name: string,
  allTp: ReadonlySet<string> | undefined,
  tpBounds?: (tp: string) => readonly string[] | undefined,
): readonly string[] | null {
  const proj = parseAssocProj(name);
  if (proj === null) return null;
  if (model.assocBounds === undefined || tpBounds === undefined) return [];
  if (allTp !== undefined && !allTp.has(proj.root)) return [];
  if (proj.segs.length > 8) return [];
  let cur: readonly string[] | undefined = tpBounds(proj.root);
  if (cur === undefined) return [];
  for (let i = 0; i < proj.segs.length; i++) {
    const seg = proj.segs[i]!;
    const candidates: readonly string[] =
      i === 0 && proj.firstTrait !== undefined && model.assocBounds.has(`${proj.firstTrait}.${seg}`)
        ? [proj.firstTrait]
        : cur;
    const seenTr = new Set<string>();
    const hits: (readonly string[])[] = [];
    for (const tk of candidates) {
      if (seenTr.has(tk)) continue;
      seenTr.add(tk);
      const next = model.assocBounds.get(`${tk}.${seg}`);
      if (next !== undefined) hits.push(next);
    }
    if (hits.length !== 1) return [];
    cur = hits[0]!;
  }
  return cur;
}

/**
 * 抽象 CoreType（裸形参 `T` / `Self` / 抽象关联类型投影 `<assoc:...>`）的规范约束列表；非抽象返回 null。
 * 供 `storageClass` 与 `abstractNameMayBeView` 共享。
 */
function abstractCoreBounds(model: BcModule, ty: Extract<CoreType, { kind: "name" }>, scope?: ViewScope): readonly string[] | null {
  if (scope === undefined) return null;
  const proj = parseAssocProj(ty.name);
  if (proj !== null) {
    if (!scope.allTypeParams.has(proj.root)) return null;
    return resolveCoreAssocBounds(model, ty.name, scope.allTypeParams, scope.typeParamBounds) ?? [];
  }
  if (ty.args.length === 0 && scope.allTypeParams.has(ty.name)) {
    return scope.typeParamBounds?.(ty.name) ?? [];
  }
  return null;
}

function abstractNameMayBeView(model: BcModule, name: string, scope: ReadonlySet<string> | ViewScope): boolean {
  const proj = parseAssocProj(name);
  if ("has" in scope) {
    if (scope.has(name)) return true;
    // R1：集合作用域（含 EMPTY_PARAMS）不再盲放行未归一投影；所有未归一具体/未知投影一律失败关闭为可能视图
    if (proj !== null) return true;
    return false;
  }
  if (scope.viewParams.has(name)) return true;
  if (proj !== null) {
    // R1：concreteOnly 模式仅跳过根在当前函数 allTypeParams 中的抽象投影（交 decl_check 报 E0515）；具体根投影由 isView 先归一并失败关闭
    if (scope.concreteOnly === true && scope.allTypeParams.has(proj.root)) return false;
    const bs = resolveCoreAssocBounds(model, name, scope.allTypeParams, scope.typeParamBounds);
    return bs === null || !boundsExcludeView(bs);
  }
  return false;
}

export function isView(
  model: BcModule,
  ty: CoreType | null,
  typeParams: ReadonlySet<string> | ViewScope = new Set(),
  seen: Set<string> = new Set(),
): boolean {
  if (ty === null) return false;
  switch (ty.kind) {
    case "const":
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
      const proj = parseAssocProj(ty.name);
      if (proj !== null) {
        const isAbs = "has" in typeParams ? typeParams.has(proj.root) : typeParams.allTypeParams.has(proj.root);
        if (!isAbs) {
          // R1：具体根投影 `<assoc:C.Item>` 先按 impl 绑定归一，归一成功按结果递归，归一不了失败关闭为 true
          const norm = resolveConcreteCoreAssoc(model, { kind: "name", name: proj.root, args: ty.args }, proj.segs, proj.firstTrait);
          if (norm !== null) return isView(model, norm, typeParams, seen);
          return true;
        }
      }
      if (abstractNameMayBeView(model, ty.name, typeParams)) return true;
      if (ty.name === "str") return true;
      if (isRefSentinel(ty.name)) return false; // 句柄与 guard 是值，不是视图（载荷是视图已在类型层报 E0203）
      // S1.3 B1：栈 `dyn Trait` / `mut dyn Trait` 是借用胖指针（视图），按视图公理
      if (ty.name === "dyn" || ty.name === "mutdyn") return true;
      if (SCALARS.has(ty.name) || ty.name === "literal" || ty.name === "String" || ty.name === "StringBuf" || ty.name === "FmtError" || ty.name === "AnyError" || ty.name === "BumpArena" || ty.name === "ArenaError") return false;
      // FFI-1（P-39 §4）：内建 Phantom<T> 约束 T: NonView，自身不是视图
      if (ty.name === "Phantom" && !model.structs.has("Phantom")) return false;
      if (ty.name === "InlineBuf") {
        return ty.args[0] !== undefined ? isView(model, ty.args[0], typeParams, seen) : false;
      }
      if (ty.name === "Vec" || ty.name === "SlotBuf" || ty.name === "SlotPut" || ty.name === "Range" || ty.name === "RangeInclusive") {
        return ty.args.some((a) => isView(model, a, typeParams, seen));
      }
      if (seen.has(ty.name)) return false;
      const st = model.structs.get(ty.name);
      if (st !== undefined) {
        seen.add(ty.name);
        const env = st.typeParams.length > 0 ? argMap(st.typeParams, ty.args) : undefined;
        const r = st.fields.some((f) => isView(model, env !== undefined ? subst(f.ty, env, model) : f.ty, typeParams, seen));
        seen.delete(ty.name);
        return r;
      }
      const en = model.enums.get(ty.name);
      if (en !== undefined) {
        seen.add(ty.name);
        const env = en.typeParams.length > 0 ? argMap(en.typeParams, ty.args) : undefined;
        const r = en.variants.some((v) =>
          v.payload.some((t) => isView(model, env !== undefined ? subst(t, env, model) : t, typeParams, seen)),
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
  model: BcModule,
  p: { readonly mode: ParamMode; readonly ty: CoreType | null },
  typeParams: ReadonlySet<string> = new Set(),
): boolean {
  const pk = p.ty !== null ? peelNullable(p.ty) : null;
  const isMutDyn = pk !== null && pk.kind === "name" && pk.name === "mutdyn";
  const isTypeParamOrAssocProj =
    p.ty !== null && p.ty.kind === "name" && (typeParams.has(p.ty.name) || isAssocProjName(p.ty.name));
  const isHeapBox = pk !== null && pk.kind === "star";
  const st = p.ty === null || p.ty.kind === "unknown" ? "unknown" : storageClass(model, p.ty);
  return (
    classifyParamPlacement({
      mode: p.mode,
      isMutDyn,
      isTypeParamOrAssocProj,
      isHeapBox,
      storage: st,
    }) === "caller_place"
  );
}

export interface FlowContractEdge {
  readonly kind: "in" | "place" | "env" | "static";
  readonly paramIndex: number;
  readonly dest: string;
}

/**
 * FlowContract(sig) 唯一定义处（core/03 §3.6，D236 根本修复）：`ownership_checker` 与 `flow_summary` 共用。
 * - `Self`（未代换时）与 `sig.typeParams` 并入类型形参集；调用点传入 `substEnv` / `recvTy` 时先完成 `Self` 代换；
 * - `In(p)` 与 `Place(p)` 两条独立判定（非 `else if`），覆盖泛型 `T` 与复合视图+拥有结构；
 * - 栈 `dyn`/`mut dyn` 接收者经视图边解引用（core/03 §2 路径规则第 2 条），底层位置已由 `Origin(dyn(x))` 经 `In(self)` 承载，不叠加 `Place(recv)`。
 */
export function flowContractEdges(
  model: BcModule,
  sig: FnSig,
  opts?: {
    readonly substEnv?: ReadonlyMap<string, CoreType>;
    readonly recvTy?: CoreType | null;
    readonly callerTypeParams?: ReadonlySet<string>;
    readonly callerViewParams?: ReadonlySet<string>;
    readonly typeParamBounds?: (tp: string) => readonly string[] | undefined;
    readonly traitKey?: string;
    readonly hasEnv?: boolean;
  },
): FlowContractEdge[] {
  const sub = opts?.substEnv;
  const effTy = (p: FnSig["params"][number]): CoreType | null => {
    if (p.isSelf && opts?.recvTy !== undefined && opts.recvTy !== null) return opts.recvTy;
    if (p.ty === null) return null;
    return sub !== undefined && sub.size > 0 ? subst(p.ty, sub, model) : p.ty;
  };
  const allTp = new Set<string>(["Self", ...sig.typeParams]);
  if (opts?.callerTypeParams !== undefined) for (const t of opts.callerTypeParams) allTp.add(t);
  const viewTp = new Set<string>(["Self", ...sig.typeParams]);
  if (opts?.callerViewParams !== undefined) for (const t of opts.callerViewParams) viewTp.add(t);
  const effRet = sig.ret !== null && sub !== undefined && sub.size > 0 ? subst(sig.ret, sub, model) : sig.ret;
  const tpBounds = (tp: string): readonly string[] | undefined => {
    const fromCaller = opts?.typeParamBounds?.(tp);
    if (tp === "Self" && opts?.traitKey !== undefined) {
      return fromCaller !== undefined ? [...fromCaller, opts.traitKey] : [opts.traitKey];
    }
    return fromCaller;
  };
  const scope: ViewScope = { viewParams: viewTp, allTypeParams: allTp, typeParamBounds: tpBounds };
  const retMayBeView = effRet !== null && isView(model, effRet, scope);
  const mutViewDests: string[] = [];
  for (const p of sig.params) {
    const ty = effTy(p);
    const pk = ty !== null ? peelNullable(ty) : null;
    const isMutSliceOfView =
      pk !== null && pk.kind === "slice" && pk.mutable === true && isView(model, pk.elem, scope);
    const isMut = p.mode === "mut" || (pk !== null && pk.kind === "name" && pk.name === "mutdyn") || isMutSliceOfView;
    if (isMut && isView(model, ty, scope)) mutViewDests.push(p.name);
  }
  const edges: FlowContractEdge[] = [];
  if (retMayBeView) edges.push({ kind: "static", paramIndex: -1, dest: "ret" });
  sig.params.forEach((p, i) => {
    const ty = effTy(p);
    if (isView(model, ty, scope)) {
      if (retMayBeView) edges.push({ kind: "in", paramIndex: i, dest: "ret" });
      for (const d of mutViewDests) if (d !== p.name) edges.push({ kind: "in", paramIndex: i, dest: d });
    }
    const isStackDynSelf =
      p.isSelf && ty !== null && ty.kind === "name" && (ty.name === "dyn" || ty.name === "mutdyn");
    if (retMayBeView && !isStackDynSelf && placeCanEscape(model, { mode: p.mode, ty }, allTp)) {
      edges.push({ kind: "place", paramIndex: i, dest: "ret" });
    }
  });
  if (opts?.hasEnv === true) {
    if (retMayBeView) edges.push({ kind: "env", paramIndex: -1, dest: "ret" });
    for (const d of mutViewDests) edges.push({ kind: "env", paramIndex: -1, dest: d });
  }
  return edges;
}

// ---------------------------------------------------------------------------
// 表达式类型推导
// ---------------------------------------------------------------------------

/** 调用方绑定环境：类型推导只需按名取绑定类型 */
export interface TypeEnv {
  readonly bindingType: (name: string) => CoreType | null;
  /** S5e：表达式的类型——读 decl_check 写在 Core 节点上的 `ty`（S5 设计 §5.3），本模块不自己推 */
  readonly exprType: (e: BcExpr) => CoreType | null;
  readonly typeParamBounds?: (tpName: string) => readonly string[] | undefined;
}

const i64 = (): CoreType => name("i64");
const strTy = (): CoreType => name("str");

const STD_MEM_SWAP_KEY = declKeyOf(pkgModKeyOf(STD_PKG_ID, "std.mem"), "swap");
const STD_MEM_REPLACE_KEY = declKeyOf(pkgModKeyOf(STD_PKG_ID, "std.mem"), "replace");
const STD_MEM_TAKE_KEY = declKeyOf(pkgModKeyOf(STD_PKG_ID, "std.mem"), "take");

function stdMemKeyKind(declKey: string): "swap" | "replace" | "take" | null {
  if (declKey === STD_MEM_SWAP_KEY) return "swap";
  if (declKey === STD_MEM_REPLACE_KEY) return "replace";
  if (declKey === STD_MEM_TAKE_KEY) return "take";
  return null;
}

/** D453（设计卡 FC-8）：按声明唯一身份键判定 std.mem 原语，绝不凭裸名 swap/replace/take 劫持本地同名自由函数 */
function memIntrinsicKind(model: BcModule, c: BcExpr): "swap" | "replace" | "take" | null {
  if (c.kind === "opaque" && c.path !== null) {
    if (c.src?.kind === "FieldExpr" && c.src.declKey !== undefined) {
      return stdMemKeyKind(c.src.declKey);
    }
    if (c.path.length === 1) {
      const p0 = c.path[0]!;
      if (p0 === unameOfKey(STD_MEM_SWAP_KEY)) return "swap";
      if (p0 === unameOfKey(STD_MEM_REPLACE_KEY)) return "replace";
      if (p0 === unameOfKey(STD_MEM_TAKE_KEY)) return "take";
    }
    // 仅在无 declKey 的内存单文件检查（checkModule 未装载 std.mem 蓝图）保留精确模块限定路径 mem.* / std.mem.*；
    // 凡有 declKey 的已装载模块路径均已在上方按 STD_MEM_*_KEY 精确裁决，不会误劫持第三方同名 mem 模块
    const joined = c.path.join(".");
    if (joined === "mem.swap" || joined === "std.mem.swap") return "swap";
    if (joined === "mem.replace" || joined === "std.mem.replace") return "replace";
    if (joined === "mem.take" || joined === "std.mem.take") return "take";
    return null;
  }
  if (c.kind === "ident") {
    const intr = stdMemIntrinsicOf(c.name, model.pkgId);
    if (intr !== null) return intr;
    if (c.src?.kind === "IdentExpr") {
      return c.src.declKey !== undefined ? stdMemKeyKind(c.src.declKey) : null;
    }
    return null;
  }
  return null;
}

/** D453（设计卡 FC-9 / FC-10）：ident 节点的唯一声明键查找（严格优先 declKey，局部绑定不穿透至外部 sigs） */
export function resolveIdentSig(
  model: BcModule,
  c: Extract<BcExpr, { kind: "ident" }>,
  env: TypeEnv,
): FnSig | null {
  if (c.src?.kind === "IdentExpr" && c.src.declKey !== undefined) {
    return model.sigs.get(unameOfKey(c.src.declKey)) ?? null;
  }
  const ct = env.bindingType(c.name);
  if (ct !== null) {
    if (ct.kind === "closure") {
      return {
        typeParams: [],
        params: ct.params.map((ty, i) => ({ name: `p${i}`, isSelf: false, mode: ct.modes[i] ?? null, ty })),
        ret: ct.ret,
      };
    }
    return null;
  }
  // 无 resolver 直调单测：仅查本模块 headKey 下的声明，绝不跨模块回退裸名
  if (model.headKey !== undefined) {
    return model.sigs.get(unameOfKey(declKeyOfDecl(model.headKey, c.name))) ?? null;
  }
  return model.sigs.get(c.name) ?? null;
}

function memIntrinsicSig(
  model: BcModule,
  e: Extract<BcExpr, { kind: "call" }>,
  env: TypeEnv,
): FnSig | null {
  const kind = memIntrinsicKind(model, e.callee);
  if (kind === null) return null;
  const t0: CoreType =
    e.args[0] !== undefined
      ? (tyOf(model, e.args[0].expr, env) ?? { kind: "unknown" })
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
      ret: name("u32"),
    };
    return { sig, err: null, retView: null, typeParamBounds: {}, doc: "R03 §1.2", isIter: false };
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
 * 展开静态路径头中的值类型别名（单级 / 多级嵌套 / 泛型别名 / 跨模块别名 / 切片与数组别名；关闭 F1 / D502）。
 */
export function resolveBcAssocOwner(model: BcModule, rawOwner: string): string {
  const aliases = model.typeEnv?.typeAliases;
  if (aliases === undefined || aliases.size === 0) return rawOwner;
  const seen = new Set<string>();
  let cur = rawOwner;
  while (!seen.has(cur)) {
    seen.add(cur);
    const al = aliases.get(cur);
    if (al === undefined || al.targets.length !== 1) return cur;
    const expanded = expandAliasWithMap(al.targets[0]!, aliases, seen);
    if (expanded.kind === "TypeName") {
      cur = nomName(expanded);
      continue;
    }
    if (expanded.kind === "TypeSlice") return expanded.mutable ? "mut []T" : "[]T";
    if (expanded.kind === "TypeArray") return "[N]T";
    return cur;
  }
  return cur;
}

/**
 * 关联函数（无 self）的唯一或模态一致候选。
 * 先经 resolveBcAssocOwner 展开宿主别名（含嵌套、泛型、跨模块别名）；
 * 若检查器已写入 implId，则严格按 computeImplId 全等匹配（兜底全表按 implId 匹配非名义分桶），
 * 找不到对应签名时绝不退回其他 impl 候选，直接返回 null 交由调用方报错失败关闭。
 */
export function assocFnCandidate(
  model: BcModule,
  owner: string,
  member: string,
  implId: string | undefined,
): MethodSig | null {
  const resolvedOwner = resolveBcAssocOwner(model, owner);
  const cands = [
    ...(model.methodSigs.get(`${resolvedOwner}.${member}`) ?? []),
    ...(resolvedOwner !== owner ? (model.methodSigs.get(`${owner}.${member}`) ?? []) : []),
    ...(model.methodSigs.get(`*.${member}`) ?? []),
  ].filter((ms) => !ms.viaDefault && !ms.sig.params.some((p) => p.isSelf));
  if (implId !== undefined) {
    const hit = cands.find((ms) => ms.implId === implId && ms.member === member);
    if (hit !== undefined) return hit;
    for (const list of model.methodSigs.values()) {
      for (const ms of list) {
        if (!ms.viaDefault && !ms.sig.params.some((p) => p.isSelf) && ms.member === member && ms.implId === implId) {
          return ms;
        }
      }
    }
    return null;
  }
  if (cands.length === 0) return null;
  if (cands.length === 1) return cands[0]!;
  if (cands.every((ms) => modesEqual(ms.sig, cands[0]!.sig))) return cands[0]!;
  return null;
}

/** `dyn Tr` / `mut dyn Tr` 的方法签名在 trait 上（self 是首参）。`*.m` 不得先匹配到 dyn。 */
function dynMethodSig(model: BcModule, rt: CoreType, method: string): FnSig | null {
  const t = autoDeref(rt);
  if (t.kind !== "name" || (t.name !== "dyn" && t.name !== "mutdyn")) return null;
  const trait = t.args[0];
  if (trait === undefined || trait.kind !== "name") return null;
  return model.sigs.get(`${trait.name}.${method}`) ?? null;
}

/** 类型形参头 `T.f`：按 `T: Tr` 取 trait 成员签名（与字段路径的 bound 查找同一张表）。 */
function boundMethodSig(model: BcModule, env: TypeEnv, owner: string, member: string): FnSig | null {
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
  model: BcModule,
  e: Extract<BcExpr, { kind: "call" }>,
  env: TypeEnv,
): { sig: FnSig; substEnv: ReadonlyMap<string, CoreType> } | null {
  const memSig = memIntrinsicSig(model, e, env);
  if (memSig !== null) return { sig: memSig, substEnv: new Map() };
  const c = e.callee;
  if (c.kind === "ident") {
    const sig = resolveIdentSig(model, c, env);
    return sig !== null ? { sig, substEnv: new Map() } : null;
  }
  if (c.kind === "field") {
    const rt = tyOf(model, c.target, env);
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
      const resolvedOwner = resolveBcAssocOwner(model, owner);
      const en = model.enums.get(resolvedOwner) ?? model.enums.get(owner);
      if (en !== undefined && en.variants.some((v) => v.name === member)) {
        return { sig: { typeParams: [], params: [], ret: name(en.name) }, substEnv: new Map() };
      }
      const as = assocFnCandidate(model, owner, member, e.implId);
      if (as !== null) return { sig: as.sig, substEnv: new Map() };
      const bs = boundMethodSig(model, env, owner, member);
      if (bs !== null) return { sig: bs, substEnv: new Map() };
    }
    return null;
  }
  return null;
}

function lookupBuiltinMethod(model: BcModule, key: string, methodName: string): BuiltinSig | undefined {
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

/** 接收者类型的查表键：具名取其名，独占切片取 "mut []T"，只读切片取 "[]T"，数组取 "[N]T"（surface/03 §2 Q2、P-38） */
function receiverKey(ty: CoreType): string | null {
  const t = autoDeref(ty);
  if (t.kind === "name") return t.name;
  if (t.kind === "slice") return t.mutable === true ? "mut []T" : "[]T";
  if (t.kind === "array") return "[N]T";
  if (t.kind === "closure") return "fn";
  return null;
}

/**
 * P-38：独占视图判定（`mut []T` / `mut dyn Trait` 及含它们的元组/可空/定长数组）。
 * `[]T`、`str`、`dyn Trait`、`fn` 均为只读/非独占视图，返回 false。
 */
export function isExclusiveViewCore(ty: CoreType | null): boolean {
  if (ty === null) return false;
  switch (ty.kind) {
    case "slice":
      return ty.mutable === true;
    case "name":
      return ty.name === "mutdyn";
    case "nullable":
      return isExclusiveViewCore(ty.inner);
    case "tuple":
      return ty.items.some((x) => isExclusiveViewCore(x));
    case "array":
      return isExclusiveViewCore(ty.elem);
    default:
      return false;
  }
}

/**
 * P-24/R8 + P-38：按接收者类型在 impl 候选中做目标模式匹配，选出唯一提供者。
 * 非默认提供者（固有/impl 自带方法体）优先于 trait 默认织入（§10.8）。
 * `mut []T` 未直接命中时，仅回退 `impl Ext for []T` 的只读 `self` 方法（P38-Q4=A）。
 */
export function selectMethodSig(
  model: BcModule,
  rt: CoreType,
  name: string,
): { ms: MethodSig; substEnv: ReadonlyMap<string, CoreType> } | null {
  const key = receiverKey(rt);
  const t = autoDeref(rt);
  const matchIn = (
    cands: readonly MethodSig[],
    targetTy: CoreType,
    readonlySelfOnly: boolean,
  ): { ms: MethodSig; substEnv: ReadonlyMap<string, CoreType> } | null => {
    const hits: { ms: MethodSig; env: ReadonlyMap<string, CoreType> }[] = [];
    for (const ms of cands) {
      if (readonlySelfOnly && (ms.sig.params[0]?.isSelf !== true || ms.sig.params[0]?.mode !== null)) continue;
      const env = matchCorePattern(ms.target, new Set(ms.implTps), targetTy, new Map(), model.targetPtrBytes ?? 8);
      if (env !== null) hits.push({ ms, env });
    }
    if (hits.length === 0) return null;
    const pick = (hits.filter((h) => !h.ms.viaDefault)[0] ?? hits[0])!;
    return { ms: pick.ms, substEnv: pick.env };
  };
  const cands = [
    ...(key !== null ? (model.methodSigs.get(`${key}.${name}`) ?? []) : []),
    ...(model.methodSigs.get(`*.${name}`) ?? []),
  ];
  const direct = cands.length > 0 ? matchIn(cands, t, false) : null;
  if (direct !== null) return direct;
  if (t.kind === "slice" && t.mutable === true) {
    const roCands = model.methodSigs.get(`[]T.${name}`) ?? [];
    if (roCands.length > 0) {
      return matchIn(roCands, { kind: "slice", elem: t.elem }, true);
    }
  }
  return null;
}

/** 算符候选的同一选择（operands 基类型为接收者类型；`mut []T` 可只读回退 `[]T` 算符） */
export function selectOperator(
  model: BcModule,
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
      const env = matchCorePattern(ms.target, new Set(ms.implTps), t, new Map(), model.targetPtrBytes ?? 8);
      if (env !== null) return { ms, substEnv: env };
    }
  }
  if (t.kind === "slice" && t.mutable === true) {
    const roCands = model.operators?.get(`[]T.${op}.${arity}`) ?? [];
    const roTarget: CoreType = { kind: "slice", elem: t.elem };
    for (const pass of [roCands.filter((m) => !m.viaDefault), roCands]) {
      for (const ms of pass) {
        if (ms.sig.params[0]?.mode !== null) continue;
        const env = matchCorePattern(ms.target, new Set(ms.implTps), roTarget, new Map(), model.targetPtrBytes ?? 8);
        if (env !== null) return { ms, substEnv: env };
      }
    }
  }
  return null;
}

/** 类型是否有覆盖本实例的自定义 drop（实例级判定：impl 目标须匹配） */
export function hasCustomDrop(model: BcModule, ty: CoreType): boolean {
  const t = autoDeref(ty);
  const key = receiverKey(t);
  const cands = [
    ...(key !== null ? (model.userDrop.get(key) ?? []) : []),
    ...(model.userDrop.get("*") ?? []),
  ];
  return cands.some((ms) => matchCorePattern(ms.target, new Set(ms.implTps), t, new Map(), model.targetPtrBytes ?? 8) !== null);
}

/** 方法 / 调用的返回类型（实参代换后） */
function callRet(
  model: BcModule,
  e: Extract<BcExpr, { kind: "call" }>,
  env: TypeEnv,
): CoreType | null {
  const hit = callSig(model, e, env);
  if (hit === null) return null;
  return hit.sig.ret !== null ? subst(hit.sig.ret, hit.substEnv, model) : null;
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
function fnTypeOfExpr(model: BcModule, e: BcExpr, env: TypeEnv): CoreType | null {
  const raw = tyOf(model, e, env);
  const peeled = raw?.kind === "nullable" || raw?.kind === "star" ? raw.inner : raw;
  const direct = peeled?.kind === "nullable" || peeled?.kind === "star" ? peeled.inner : peeled;
  if (direct?.kind === "closure") return direct;
  switch (e.kind) {
    case "ident": {
      const sig = resolveIdentSig(model, e, env);
      return sig !== null ? closureFromSig(sig) : null;
    }
    case "own":
    case "unwrap":
    case "deref":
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
  model: BcModule,
  callee: BcExpr,
  env: TypeEnv,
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

/**
 * 抽象接收者（类型形参 / Self）经其声明 trait 约束解析到的成员签名（builtinSig 与 ownership_checker.calleeKey 共用，保证同口径）：
 * 命中时代表该调用走 trait 约束分派（不可被同名 blanket/固有 impl 劫持，须走 FlowContract）；未命中则可继续兜底 selectMethodSig。
 */
export function resolveBoundMethodSig(
  model: BcModule,
  rt: CoreType,
  name: string,
  typeParamBounds?: (tp: string) => readonly string[] | undefined,
): { readonly sig: FnSig; readonly traitKey: string } | null {
  const key = receiverKey(rt);
  if (key === null || typeParamBounds === undefined) return null;
  const tpBounds = isAssocProjName(key)
    ? resolveCoreAssocBounds(model, key, undefined, typeParamBounds)
    : typeParamBounds(key);
  if (tpBounds === null || tpBounds === undefined) return null;
  for (const b of tpBounds) {
    const bSig = model.sigs.get(`${b}.${name}`);
    if (bSig !== undefined) return { sig: bSig, traitKey: b };
  }
  return null;
}

/** 内建签名：供 view 检查复用（C3.2 起） */
export function builtinSig(
  model: BcModule,
  e: Extract<BcExpr, { kind: "call" }>,
  env: TypeEnv,
): { sig: FnSig; builtin: BuiltinSig | null; substEnv: ReadonlyMap<string, CoreType>; traitKey?: string } | null {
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
    const rt = tyOf(model, c.target, env);
    if (rt === null) return null;
    if (rt.kind === "nullable" && c.name === "take") {
      const bi = BUILTIN_METHODS.get("T?.take");
      if (bi !== undefined) return { sig: bi.sig, builtin: bi, substEnv: argMap(bi.sig.typeParams, [rt.inner]) };
    }
    // S2.4-1 Q6：在 autoDeref 与 selectMethodSig 之前优先匹配 gc / gc(weak) 封闭内建方法（防止 g.clone() 误落 T.clone(own self) 报 E0211）
    const gcHit = gcBuiltinCoreSig(rt, c.name);
    if (gcHit !== null) return { sig: gcHit.sig, builtin: gcHit.builtin, substEnv: gcHit.substEnv };
    const peeledRt = peelNullable(rt);
    if (peeledRt.kind === "name" && (peeledRt.name === GC_WEAK || peeledRt.name === GC_FN)) return null;
    const dynSig = dynMethodSig(model, rt, c.name);
    if (dynSig !== null) {
      const envMap = new Map<string, CoreType>([["Self", rt]]);
      const base = autoDeref(rt);
      const traitArgs = base.kind === "name" && base.args[0]?.kind === "name" ? base.args[0].args : [];
      const n = Math.min(traitArgs.length, dynSig.typeParams.length);
      for (let i = 0; i < n; i++) envMap.set(dynSig.typeParams[i]!, traitArgs[i]!);
      const tKey = base.kind === "name" && base.args[0]?.kind === "name" ? base.args[0].name : undefined;
      return { sig: dynSig, builtin: null, substEnv: envMap, traitKey: tKey };
    }
    const key = receiverKey(rt);
    // FC-D247-2：先查抽象接收者的 trait 约束表（与 calleeKey 共用 resolveBoundMethodSig），防同名 blanket impl 劫持 trait 分派
    const boundHit = resolveBoundMethodSig(model, rt, c.name, env.typeParamBounds);
    if (boundHit !== null) {
      return { sig: boundHit.sig, builtin: null, substEnv: new Map([["Self", autoDeref(rt)]]), traitKey: boundHit.traitKey };
    }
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
      if (e.implId !== undefined) {
        // 模块限定常量/单元变体接收者上的实例方法调用（如 lib.TAU.half()、lib.Mode.Fast.code()）在 borrow_cfg 中降为 opaque 路径；
        // 按检查器写入的精确 implId 命中对应 self 方法（仍严格全等匹配，绝不退回他 impl）
        let defaultHit: MethodSig | null = null;
        for (const list of model.methodSigs.values()) {
          for (const ms of list) {
            if (ms.member === member && ms.implId === e.implId && ms.sig.params[0]?.isSelf === true) {
              if (!ms.viaDefault) return { sig: ms.sig, builtin: null, substEnv: new Map() };
              if (defaultHit === null) defaultHit = ms;
            }
          }
        }
        if (defaultHit !== null) return { sig: defaultHit.sig, builtin: null, substEnv: new Map() };
      }
      const bs = boundMethodSig(model, env, owner, member);
      if (bs !== null) return { sig: bs, builtin: null, substEnv: new Map([["Self", name(owner)]]) };
    }
  }
  if (c.kind === "ident") {
    const sig = resolveIdentSig(model, c, env);
    if (sig !== null) return { sig, builtin: null, substEnv: new Map() };
  }
  return calleeClosureSig(model, c, env);
}

function normScalarName(n: string, ptrBytes: 4 | 8 = 8): string {
  if (n === "isize") return ptrBytes === 4 ? "i32" : "i64";
  if (n === "usize") return ptrBytes === 4 ? "u32" : "u64";
  return n;
}

export function typeEq(a: CoreType | null, b: CoreType | null, ptrBytes: 4 | 8 = 8): boolean {
  if (a === null || b === null) return a === b;
  if (a.kind !== b.kind) return false;
  switch (a.kind) {
    case "name":
      return normScalarName(a.name, ptrBytes) === normScalarName((b as { name: string }).name, ptrBytes) && a.args.length === (b as { args: readonly CoreType[] }).args.length &&
        a.args.every((x, i) => typeEq(x, (b as { args: readonly CoreType[] }).args[i], ptrBytes));
    case "star":
    case "nullable":
      return typeEq(a.inner, (b as { inner: CoreType }).inner, ptrBytes);
    case "slice":
      return Boolean(a.mutable) === Boolean((b as { mutable?: boolean }).mutable) && typeEq(a.elem, (b as { elem: CoreType }).elem, ptrBytes);
    case "array":
      return typeEq(a.elem, (b as { elem: CoreType }).elem, ptrBytes);
    case "tuple":
      return a.items.length === (b as { items: readonly CoreType[] }).items.length &&
        a.items.every((x, i) => typeEq(x, (b as { items: readonly CoreType[] }).items[i], ptrBytes));
    case "closure":
      return true; // 闭包类型一致性的精确判定留给需要处
    case "const":
      return a.value === (b as { readonly kind: "const"; readonly value: string }).value;
    case "unknown":
      return true;
  }
}

/** S5e：辅助函数取表达式类型的唯一入口——读环境注入的 `exprType`（decl_check 写在 Core 节点上的 `ty`） */
function tyOf(_model: BcModule, e: BcExpr, env: TypeEnv): CoreType | null {
  return env.exprType(e);
}
