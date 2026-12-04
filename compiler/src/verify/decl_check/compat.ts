// decl_check/compat.ts —— 自 verify/decl_check.ts 搬出（T-20261119-decl-check-split-impl；设计卡 docs/plan/archive/decl_check_split_design.md §3.2）。
import { type ErrorSpec, type Expr, type TypeDyn, type TypeExpr, type Coercion, lastTypeArgs } from "../../core/ast.ts";
import { GATED_CTOR_OWNER, skip } from "../skip_audit.ts";
import { displayName, nomName } from "../../sema/type_names.ts";
import { isGcRef, isGcWeak, isStrongGc } from "../../core/gc_type.ts";
import { type SourceSpan } from "../../frontend/span.ts";
import { E0345, E0215, E0216 } from "./codes.ts";
import { errorNamesOf, isUnresolvedConcreteProj, STR_NAMES, SCALARS, scalarOf, INT_RANGES, FLOATS } from "./type_utils.ts";
import {
  isRigidAssocProj,
  isUnresolvedImplSelfProj,
  unknownTypeName,
  unkCat,
  knownName,
  provablyDistinct,
  resolveTypeName,
  expandTypeAlias,
  diag,
  effect,
  type DeclCheckCtx,
} from "./context.ts";
import { normalizeTy, showType, lenValOf, evalArrayLenExpr } from "./ctfe.ts";
import { isArenaMut, isArenaRef, noteArenaCompat, reportArenaDirectDeref } from "../arena/index.ts";
import { derefGcRef, isGcFn } from "../gc/index.ts";

// --- S1.6 B2：类型兼容（core/01 §1.4）。只在两侧都确知时报，未知不报（Q4） ---
export const WIDEN: Readonly<Record<string, readonly string[]>> = {
  i8: ["i16", "i32", "i64"], i16: ["i32", "i64"], i32: ["i64"], i64: [],
  u8: ["u16", "u32", "u64"], u16: ["u32", "u64"], u32: ["u64"], u64: [],
  f32: ["f64"], f64: [],
};

export const normScalar = (n: string): string => (n === "isize" ? "i64" : n === "usize" ? "u64" : n);

// --- R5-B6（§10.7 第 1 项）：compat 改肯定式默认拒绝表——两侧已知且未命中放行规则即拒（core/01 §1.4 第 2 条） ---
/**
 * 隐式脱壳的位置形态（core/02 §2.3，台账 D97）：`heap T`（含 `heap? T`）进入非引用位置。dyn 位（栈 dyn 擦除、`heap dyn → dyn`）是现行擦除入口，
 * 维持现状；未知名位（被调泛型函数尚未实例化的形参名、外部成员类型）按能力域放行；当前函数自己的类型形参是已知的刚性类型，照常判。内层 `T` 是否相容另判（相容 E0216，不相容 E0345）。
 * `compatCo` 的 heap 分支与 `noteCompat` 的不相容分支共用这一处，两处对“哪些位置算隐式脱壳”不会各说各话
 */
export function heapUnboxSite(dc: DeclCheckCtx, want0: TypeExpr, act0: TypeExpr): boolean {
  const peel = (t: TypeExpr): TypeExpr => (t.kind === "TypeNullable" ? peel(t.inner) : t);
  const want = peel(want0);
  const act = peel(act0);
  if (act.kind !== "TypeRef" || (act.ctor !== "heap" && act.ctor !== "arena" && !isStrongGc(act)) || want.kind === "TypeRef" || want.kind === "TypeDyn") return false;
  return !unknownTypeName(dc, want);
}

/** 公共无损拓宽合并：相容时取更宽一侧，不相容返回 null */
export function joinCompatTy(dc: DeclCheckCtx, a: TypeExpr, b: TypeExpr): TypeExpr | null {
  if (compat(dc, a, b)) return a;
  if (compat(dc, b, a)) return b;
  return null;
}

/**
 * G-41（Q3 结构方案）：字面量兜底来源掩码——区分无约束数值字面量自然型与已定型值类型，
 * 递归对应标量 / 元组 / 定长数组结构，杜绝已定型 i64 分量在容器兜底合并中被静默并成 f64（S2）。
 */
export type FlexMask =
  | "flexInt"
  | "flexFloat"
  | "fixed"
  | { readonly kind: "tuple"; readonly items: readonly FlexMask[] }
  | { readonly kind: "array"; readonly elem: FlexMask };

export interface FlexType {
  readonly ty: TypeExpr;
  readonly mask: FlexMask;
}

export const fixedFlex = (ty: TypeExpr): FlexType => ({ ty, mask: "fixed" });

/**
 * G-41（core/01 §1.1 第 2、4 条，Q3 结构方案）：来源感知对称兜底合并（严格交换律、结合律）。
 * - `"flexInt"` 可适配任意数值标量（整型或浮点型）；
 * - `"flexFloat"` 仅可适配浮点标量（绝不与 `"fixed"` 整型合并，杜绝 S2）；
 * - 同长元组 / 同长定长数组逐位递归合并；
 * - 双侧均为 `"fixed"` 或其余类型仅走常规无损拓宽 `joinCompatTy`。
 */
export function joinFlexFallbackTy(dc: DeclCheckCtx, a: FlexType, b: FlexType): FlexType | null {
  if (a.mask === "flexInt") {
    if (b.mask === "flexInt") return a;
    const sb = scalarOf(expandTypeAlias(dc, b.ty) ?? b.ty);
    if (sb !== null && (sb in INT_RANGES || FLOATS.has(sb))) return b;
    return null;
  }
  if (b.mask === "flexInt") {
    const sa = scalarOf(expandTypeAlias(dc, a.ty) ?? a.ty);
    if (sa !== null && (sa in INT_RANGES || FLOATS.has(sa))) return a;
    return null;
  }
  if (a.mask === "flexFloat") {
    if (b.mask === "flexFloat") return a;
    const sb = scalarOf(expandTypeAlias(dc, b.ty) ?? b.ty);
    if (sb !== null && FLOATS.has(sb)) return b;
    return null;
  }
  if (b.mask === "flexFloat") {
    const sa = scalarOf(expandTypeAlias(dc, a.ty) ?? a.ty);
    if (sa !== null && FLOATS.has(sa)) return a;
    return null;
  }
  const ae = expandTypeAlias(dc, a.ty) ?? a.ty;
  const be = expandTypeAlias(dc, b.ty) ?? b.ty;
  if (ae.kind === "TypeTuple" && be.kind === "TypeTuple" && ae.items.length === be.items.length) {
    const items: TypeExpr[] = [];
    const masks: FlexMask[] = [];
    for (let i = 0; i < ae.items.length; i++) {
      const ma: FlexMask = typeof a.mask === "object" && a.mask.kind === "tuple" ? (a.mask.items[i] ?? "fixed") : "fixed";
      const mb: FlexMask = typeof b.mask === "object" && b.mask.kind === "tuple" ? (b.mask.items[i] ?? "fixed") : "fixed";
      const j = joinFlexFallbackTy(dc, { ty: ae.items[i]!, mask: ma }, { ty: be.items[i]!, mask: mb });
      if (j === null) return null;
      items.push(j.ty);
      masks.push(j.mask);
    }
    return { ty: { kind: "TypeTuple", items, span: ae.span } as TypeExpr, mask: { kind: "tuple", items: masks } };
  }
  if (ae.kind === "TypeArray" && be.kind === "TypeArray") {
    const la = lenValOf(dc, ae);
    const lb = lenValOf(dc, be);
    if (la !== null && lb !== null && la !== lb) return null;
    const ma: FlexMask = typeof a.mask === "object" && a.mask.kind === "array" ? a.mask.elem : "fixed";
    const mb: FlexMask = typeof b.mask === "object" && b.mask.kind === "array" ? b.mask.elem : "fixed";
    const elem = joinFlexFallbackTy(dc, { ty: ae.elem, mask: ma }, { ty: be.elem, mask: mb });
    if (elem === null) return null;
    return { ty: { kind: "TypeArray", len: ae.len || be.len, elem: elem.ty, span: ae.span } as TypeExpr, mask: { kind: "array", elem: elem.mask } };
  }
  const direct = joinCompatTy(dc, a.ty, b.ty);
  return direct !== null ? { ty: direct, mask: "fixed" } : null;
}

/** 兼容判定（布尔视图）：`compatCo` 不为 null 即兼容。 */
export function compat(dc: DeclCheckCtx, want0: TypeExpr | null, act0: TypeExpr | null): boolean {
  return compatCo(dc, want0, act0) !== null;
}

/**
 * S5b1-7（台账 T6）：兼容判定与隐式转换链是同一个判定——不兼容返回 `null`，兼容返回
 * `act → want` 实际发生的转换链（从内向外，`at(-1).to` 即到达去向的类型；没有转换为空数组）。
 * 不记入链的（S5 设计 §3.1）：`never → T`、元组/数组逐分量（落在各自子叶子）、同名实例
 * 实参比对、能力域放行（推不出不写链）。`heap T → heap dyn Trait` 在叶子上写入 `ToHeapDyn`（与 `gc T → gc dyn Trait` 的 `ToDyn` 对称，供 $G_S$ 单源消费擦除点）。
 */
export function compatCo(dc: DeclCheckCtx, want0: TypeExpr | null, act0: TypeExpr | null): readonly Coercion[] | null {
  // R5-M5：比较前规范化——展开用户别名与透明目标别名（isize/usize，含递归位）
  const want = normalizeTy(dc, want0);
  const act = normalizeTy(dc, act0);
  const OK: readonly Coercion[] = [];
  const yes = (b: boolean): readonly Coercion[] | null => (b ? OK : null);
  if (want === null || act === null) { skip("compat", "capability", `${want0 === null ? "want" : "act"}=null`); return OK; }
    if (act.kind === "TypeName" && nomName(act) === "never") return OK;
  // 壳内映射：act 已坐在同样的壳里（S? → T?、S!E → T!E）——内层转换发生在壳内，`to` 记外层 want
  const liftIn = (cs: readonly Coercion[] | null, outer: TypeExpr): readonly Coercion[] | null =>
    cs === null ? null : cs.map((c) => ({ ...c, to: outer }));
  const lift = (cs: readonly Coercion[] | null, c: Coercion): readonly Coercion[] | null =>
    cs === null ? null : [...cs, c];
    if (want.kind === "TypeResult") {
    // T ! E → T ! E'：值部分按壳内兼容，错误部分须相容（转发入口，D91；与 raise / expr? 同一判定）
      if (act.kind === "TypeResult" && errorChannelRejects(want.error, errorNamesOf(act.error)).length > 0) return null;
    return act.kind === "TypeResult"
      ? liftIn(compatCo(dc, want.ok, act.ok), want)
      : lift(compatCo(dc, want.ok, act), { kind: "ResultLift", to: want });
    }
    if (act.kind === "TypeResult") return null;
    if (want.kind === "TypeNullable") {
      return act.kind === "TypeNullable"
      ? liftIn(compatCo(dc, want.inner, act.inner), want)
      : lift(compatCo(dc, want.inner, act), { kind: "NullLift", to: want });
    }
  if (act.kind === "TypeNullable") {
    // 位置非空：T? 不兼容 T（fn 位同判——R5-M3 交叉表发现 i64?→fn 误放行）；dyn 擦除归 dyn 位规则；位置类型未知（形参等）不比较
    if (unknownTypeName(dc, want)) return OK;
    return want.kind === "TypeDyn" ? [{ kind: "ToDyn", trait: want.target, mut: want.mode === "mut", eraseTy: act, to: want }] : null;
  }
  if (want.kind === "TypeRef") {
    if (act.kind === "TypeRef") {
      // S2.2-1（next/05 §1.4、§4.1）：句柄与 guard 的放行规则写成肯定式——同构造器、同模式（主柄 / 弱柄；只读 / 写 guard）、内层兼容才放行，
      // 其余（主柄 ↔ 弱柄无隐式退化、只读 ↔ 写 guard、句柄 / guard 与其他引用构造器互入）一律不兼容（E0345）
      if (want.ctor === "handle" || want.ctor === "borrow" || act.ctor === "handle" || act.ctor === "borrow") {
        if (want.ctor !== act.ctor) return null;
          const flag = want.ctor === "handle" ? "own" : "mut";
        return want.params.includes(flag) === act.params.includes(flag) ? yes(compat(dc, want.inner, act.inner)) : null;
      }
      // S2.3-1a/1b（next/04 §4.2、§6.6；P-35 移除品牌）：arena 族肯定式兼容——跨构造器（如 heap↔arena）一律 E0345；
      // 同为 arena 时允许同形态与 arena(mut)→arena 降级（切片降级由 noteArenaCompat 发 W0306），反向只读→可写由 noteArenaCompat 报 E0324
      if (isArenaRef(want) || isArenaRef(act)) {
        if (want.ctor !== act.ctor) return null;
        if (!compat(dc, want.inner, act.inner)) return null;
        if (want.params.includes("mut") && !act.params.includes("mut")) return null;
        return OK;
      }
      // S2.4-1（next/03 §1/§5、next/01 §2.1）：gc 族肯定式兼容——跨构造器（heap↔gc / gc↔gc(weak)）一律 E0345；
      // 强 gc T 可向上擦除为 gc dyn Trait；gc dyn 之间按同一 trait 判定
      if (isGcRef(want) || isGcRef(act)) {
        if (want.ctor !== act.ctor) return null;
        if (isGcWeak(want) !== isGcWeak(act)) return null;
        if (isStrongGc(want) && want.inner.kind === "TypeDyn") {
          if (act.inner.kind === "TypeDyn") return yes(dynTraitSame(dc, want.inner, act.inner));
          return [{ kind: "ToDyn", trait: want.inner.target, mut: want.inner.mode === "mut", eraseTy: act, to: want }];
        }
        return yes(compat(dc, want.inner, act.inner));
      }
      if (want.ctor === "heap" && act.ctor === "heap" && want.inner.kind === "TypeDyn") {
        if (act.inner.kind === "TypeDyn") return yes(dynTraitSame(dc, want.inner, act.inner));
        return [{ kind: "ToHeapDyn", trait: want.inner.target, eraseTy: act, to: want }];
      }
      if (want.ctor !== act.ctor) return OK; // 其余未放开存储域（raw/shared）归各卷规则
      return yes(compat(dc, want.inner, act.inner));
    }
    // 裸值进句柄 / guard / arena / gc 位置不成立；未知名按能力域放行
    if (want.ctor === "handle" || want.ctor === "borrow" || isArenaRef(want) || isGcRef(want)) {
      if (unknownTypeName(dc, act)) { skip("compat/ref", unkCat(dc, want, act), `${showType(dc, act)}→${want.ctor}`); return OK; }
      return null;
    }
    if (want.ctor !== "heap") { skip("compat/ref", "gated", `${showType(dc, act)}→${want.ctor} [${GATED_CTOR_OWNER[want.ctor] ?? "S3.3–S4.1"}]`); return OK; }
      if (unknownTypeName(dc, act)) { skip("compat/ref", unkCat(dc, want, act), `${showType(dc, act)}→heap`); return OK; }
      return null;
  }
  if (act.kind === "TypeRef") {
    // 句柄 / guard 不会脱壳成裸值（`val g: i64 = h.get()?` 是 E0345）；其余引用构造器 `heap T → T` 归 E0216
      if (act.ctor === "handle" || act.ctor === "borrow") {
        if (unknownTypeName(dc, want)) { skip("compat/ref", unkCat(dc, want, act), `${act.ctor}→${showType(dc, want)}`); return OK; }
      return null;
    }
    // S2.3-1a/1d（next/04 §4.1、§6.5）：`arena X` 进入非引用位 `want`：
    // dyn 位按 trait 擦除放行；未知名按能力域放行；若内层 `X` 兼容 `want`（含 `arena str → str`、`arena []T → []T`、`arena T → T`），
    // 打 `HeapUnbox` 链由 `reportHeapUnbox` 报 E0216（提示 `p.get()?`），内层不兼容则返回 null 报 E0345
    if (isArenaRef(act)) {
      if (want.kind === "TypeDyn") return [{ kind: "ToDyn", trait: want.target, mut: want.mode === "mut", eraseTy: act, to: want }];
      if (unknownTypeName(dc, want)) { skip("compat/ref", unkCat(dc, want, act), `arena→${showType(dc, want)}`); return OK; }
      const inner = compatCo(dc, want, act.inner);
      return inner === null ? null : [{ kind: "HeapUnbox", to: act.inner }, ...inner];
    }
    // S2.4-1（next/03 §1/§9、next/01 §2.1）：gc 族进入非引用位：
    // - 强 gc T / gc dyn 进栈 dyn 位打 ToDyn（由所有权检查器报 E0215，不叠 E0345）；
    // - gc fn 进栈 fn 位返回 null（由 noteCompat 专报 E0215）；
    // - gc(weak) 不脱壳（返回 null 报 E0345）；强 gc T 进兼容的 T 位打 HeapUnbox 报 E0216
    if (isGcRef(act)) {
      if (want.kind === "TypeDyn") return [{ kind: "ToDyn", trait: want.target, mut: want.mode === "mut", eraseTy: act, to: want }];
      if (want.kind === "TypeFn" && isGcFn(dc, act)) return null;
      if (unknownTypeName(dc, want)) { skip("compat/ref", unkCat(dc, want, act), `gc→${showType(dc, want)}`); return OK; }
      if (isGcWeak(act)) return null;
      const inner = compatCo(dc, want, act.inner);
      return inner === null ? null : [{ kind: "HeapUnbox", to: act.inner }, ...inner];
    }
    // 其余存储域（raw / shared）：门禁内域，兼容规则随各域放开
    if (act.ctor !== "heap") return OK;
    // D97（core/02 §2.3）：`heap T → T` 位不脱壳。dyn 位（栈 dyn 擦除、`heap dyn → dyn`）是现行擦除入口，维持现状；
    // 未知名 / 类型形参位（被调泛型函数的形参）按能力域放行；其余先问内层 `T` 能否进这个位置——不相容是类型不符（E0345），
    // 相容才是隐式脱壳（E0216，由叶子上的 `HeapUnbox` 报）
    // 台账 D182：`heap dyn Tr` → `dyn Tr2` 与栈 dyn 同一条 trait 身份判定（不是脱壳，不走 HeapUnbox）
    if (want.kind === "TypeDyn" && act.inner.kind === "TypeDyn") return yes(dynTraitSame(dc, want, act.inner));
    if (!heapUnboxSite(dc, want, act)) return OK;
    const inner = compatCo(dc, want, act.inner);
    return inner === null ? null : [{ kind: "HeapUnbox", to: act.inner }, ...inner];
  }
  // dyn 擦除维持现状（P-22 §5）：dyn 位收任意值；dyn 值之间只认同一 trait、同泛型实参（台账 D182，用户 2026-11-18 裁定：
  // 不做跨 trait / 超 trait 的 dyn 转换；mut dyn → 只读 dyn 的降级由调用点按权限判，这里不看 mode）
  if (want.kind === "TypeDyn") {
    return act.kind === "TypeDyn" ? yes(dynTraitSame(dc, want, act)) : [{ kind: "ToDyn", trait: want.target, mut: want.mode === "mut", eraseTy: act, to: want }];
  }
  // D174（next/01 §2.1）：栈 `dyn` / `mut dyn` 值只进 `dyn` 位（上面的分支）；进其他位置不再无条件放行——
  // 与其他 act 形态一样落到下面按 want 类别的分支（fn / 元组 / 切片 / 数组 / 具名类型各自判，want 是未知名才按能力域放行）
  // 2026-11-05：fn↔fn 比元数、形参、模式、返回、错误规格（P-22 §4 第 12 项“维持现状”已废止）
    if (want.kind === "TypeFn") {
    if (act.kind === "TypeFn") return yes(typeSame(dc, want, act));
    if (unknownTypeName(dc, act)) { skip("compat/fn", unkCat(dc, want, act), `${showType(dc, act)}→fn`); return OK; }
    return null;
  }
  if (act.kind === "TypeFn") {
    if (unknownTypeName(dc, want)) { skip("compat/fn", unkCat(dc, want, act), `fn→${showType(dc, want)}`); return OK; }
    return null;
  }
    // 常量实参占位不是兼容位——能力域放行
  if (want.kind === "TypeConstArg" || act.kind === "TypeConstArg") {
    skip("compat/const_arg", "capability", `${want.kind}~${act.kind}`); return OK;
    }
    if (want.kind === "TypeTuple") {
    if (act.kind === "TypeTuple") {
      return yes(want.items.length === act.items.length && want.items.every((x, i) => compat(dc, x, act.items[i] ?? null)));
    }
      // 元组位只收元组值；未知名按能力域放行
    if (unknownTypeName(dc, act)) { skip("compat/tuple", unkCat(dc, want, act), `${showType(dc, act)}→tuple`); return OK; }
    return null;
  }
  if (act.kind === "TypeTuple") {
    if (unknownTypeName(dc, want)) { skip("compat/tuple", unkCat(dc, want, act), `tuple→${showType(dc, want)}`); return OK; }
    return null;
  }
  if (want.kind === "TypeSlice") {
    // R4-B4（P-22 §4 第 10 项裁定）：切片元素位不变式——`[]i32` 与 `[]i64` 不互通
    // core/01 §1.4 第 2 条（P-25 VC-1）：`[N]T`、`Vec<T>` 不隐式兼容 `[]T`，须写 `.as_slice()`
    // P-38 Q2/Q7：单向只读降级 `mut []T ⪯ []T`（反向 `[]T → mut []T` 拒报 E0345）
    if (act.kind === "TypeSlice") return yes((!want.mutable || Boolean(act.mutable)) && typeSame(dc, want.elem, act.elem));
    if (unknownTypeName(dc, act)) { skip("compat/slice", unkCat(dc, want, act), `${showType(dc, act)}→[]`); return OK; }
    return null;
    }
  if (want.kind === "TypeArray") {
    if (act.kind === "TypeArray") {
      // core/01 §1.4 第 2 条（S2.1b-3）：两侧长度都已写定时按值比较（`0x3` = `3`、`[sizeof<T>()]` 走 CTFE），未写定侧不约束
      if (want.len !== "" && act.len !== "") {
        const wl = lenValOf(dc, want);
        const al = lenValOf(dc, act);
        if (wl !== null && al !== null) { if (wl !== al) return null; }
        else if (want.len !== act.len) return null;
      }
      // R4-B4（同上裁定）：定长数组元素位不变式——`[3]i32` 与 `[3]i64` 不互通
      return yes(typeSame(dc, want.elem, act.elem));
    }
    if (unknownTypeName(dc, act)) { skip("compat/array", unkCat(dc, want, act), `${showType(dc, act)}→[N]`); return OK; }
      return null;
  }
  if (act.kind === "TypeSlice" || act.kind === "TypeArray") {
    if (unknownTypeName(dc, want)) { skip("compat/slice", unkCat(dc, want, act), `[]→${showType(dc, want)}`); return OK; }
      return null;
  }
  if (want.kind !== "TypeName" || act.kind !== "TypeName") {
    // 兜底默认拒绝：两侧已知且互异的剩余形态（理论上已穷尽）拒；任一侧未知名能力域放行
      if (unknownTypeName(dc, want) || unknownTypeName(dc, act)) { skip("compat/kind", unkCat(dc, want, act), `${want.kind}~${act.kind}`); return OK; }
    return null;
  }
  // 刚性抽象关联类型投影（T.Item / Self.Item / T.It.Item）：按完整路径逐段比较，不落入末段裸名（防撞 struct Item 与 capability skip）
  if (isRigidAssocProj(dc, want) || isRigidAssocProj(dc, act)) {
    if (isRigidAssocProj(dc, want) && isRigidAssocProj(dc, act)) {
      return yes(want.path.length === act.path.length && want.path.every((s, i) => s === act.path[i]));
    }
    return null;
  }
  // 仍未归一的具体宿主投影（D257）：绝不退化成宿主名义类型，失败关闭
  if (isUnresolvedConcreteProj(want) || isUnresolvedConcreteProj(act) || isUnresolvedImplSelfProj(dc, want) || isUnresolvedImplSelfProj(dc, act)) {
    return null;
  }
  const w = nomName(want);
  const a = nomName(act);
  if (dc.state.ctx.typeParams.has(w) || dc.state.ctx.typeParams.has(a)) {
    if (w === a) return OK;
    // 类型形参只与自身兼容；另一侧名字未知时不比较
    return yes(!((dc.state.ctx.typeParams.has(w) || knownName(dc, w)) && (dc.state.ctx.typeParams.has(a) || knownName(dc, a))));
  }
  if (w !== a && provablyDistinct(dc, w, a)) return null;
  {
    const wr = resolveTypeName(dc, w), ar = resolveTypeName(dc, a);
    if (wr !== "declared" || ar !== "declared") {
      // 两侧都是导入的外部成员：同名是同一个导入（唯一性由 E0317 / E0350 保证），兼容；不同名，外部类型之间的关系不在本单元的证明义务内
      if (wr === "external" && ar === "external") {
          if (w === a) return OK;
        skip("compat/external", "external", `${w}~${a}`);
        return OK;
        }
      // 一侧外部、一侧本地声明或未解析：外部成员种类未知（可能是任何类型），不判
        if (wr === "external" || ar === "external") { skip("compat/external", "external", `${w}~${a}`); return OK; }
      skip("compat/knownName", "capability", `${w}~${a}`);
      return OK;
    }
  }
  // core/01 §3（P-25 VC-2）：退化半格 `literal <: String`、`literal <: str`；`String` 与 `str` 互不兼容
  if (STR_NAMES.has(w) && STR_NAMES.has(a)) {
    if (w === a) return OK;
      return a === "literal" && (w === "str" || w === "String") ? [{ kind: "LitWiden", to: want }] : null;
  }
  const nw = normScalar(w);
  const na = normScalar(a);
  if (nw !== na) return (WIDEN[na] ?? []).includes(nw) ? [{ kind: "NumWiden", to: want }] : null;
  // S2.1b-3 三次复验 R3-B3：同名名义类型的实例实参逐个比较（`B<bool>` ≠ `B<i64>`、`A<3>` ≠ `A<4>`、enum 同规）
  // 写法的路径段数不是类型的一部分（`io.IoError` / `IoError`）：只比末段的实参
  const wa = lastTypeArgs(want), aa = lastTypeArgs(act);
  // 实参全空=未实例化（`Vec.new()` 的裸 `Vec`、断言位回填前的裸构造头、`A<M,>` 部分位）——按能力域放行
  if (aa.length === 0) return OK;
  if (wa.length !== aa.length) return null;
  for (let j = 0; j < wa.length; j++) {
    if (!typeArgCompat(dc, wa[j]!, aa[j]!)) return null;
  }
  return OK;
}

/** 实例实参逐位比较：常量实参（由 resolver.ts 统一归一为 TypeConstArg，台账 D214 N1）按 CTFE 值/名比较，类型实参走 typeSame */
export function typeArgCompat(dc: DeclCheckCtx, w: TypeExpr, a: TypeExpr): boolean {
  if (w.kind === "TypeConstArg" || a.kind === "TypeConstArg") {
    if (w.kind !== "TypeConstArg" || a.kind !== "TypeConstArg") return false;
    const wv = evalArrayLenExpr(dc, w.expr);
    const av = evalArrayLenExpr(dc, a.expr);
    if (wv !== null && av !== null) return wv === av;
    const wi = w.expr.kind === "IdentExpr" ? w.expr.name : null;
    const ai = a.expr.kind === "IdentExpr" ? a.expr.name : null;
    return wi !== null && wi === ai;
  }
  // R3-B2：常量形参名在实参位是 TypeName（`A<M>`）——按名比较身份，不同常量形参名不兼容
  if (w.kind === "TypeName" && a.kind === "TypeName"
    && w.path.length === 1 && a.path.length === 1
    && (dc.state.ctx.constParams.has(w.path[0]!) || dc.state.ctx.constParams.has(a.path[0]!))) {
    return w.path[0] === a.path[0];
  }
  return typeSame(dc, w, a);
}

/**
 * 变异点：清空函数体（return true）则 fn 接口类型的模式不参与比较。
 * 模式是类型的一部分，必须完全一致。
 */
export function fnModesMatch(w: readonly ("mut" | "own" | null)[], a: readonly ("mut" | "own" | null)[]): boolean {
  const n = Math.min(w.length, a.length);
  for (let i = 0; i < n; i++) if ((w[i] ?? null) !== (a[i] ?? null)) return false;
  return true;
}

/** R4-B4（P-22 §4 第 10 项裁定）：递归位的「相同」判定——切片/定长数组元素、名义类型与枚举实例实参
    不变式（`[3]i32`↛`[3]i64`、`Vec<i32>`↛`Vec<i64>`）。两侧任一名字不可证为已知名时归能力域放行，
    与 compat 的「未知不比较」口径一致；元组元素与 `T?` 内层仍走 compat 拓宽。 */
export function typeSame(dc: DeclCheckCtx, w0: TypeExpr | null, a0: TypeExpr | null): boolean {
  // R5-M5：规范化后再比较——`isize`/`usize` 与用户 `type` 别名在递归位展开为定义类型
  const w = normalizeTy(dc, w0);
  const a = normalizeTy(dc, a0);
  if (w === null || a === null) { skip("typeSame", "capability", `${w0 === null ? "want" : "act"}=null`); return true; }
  if (w.kind === "TypeConstArg" || a.kind === "TypeConstArg") {
    if (w.kind !== "TypeConstArg" || a.kind !== "TypeConstArg") return false;
    const wv = evalArrayLenExpr(dc, w.expr);
    const av = evalArrayLenExpr(dc, a.expr);
    if (wv !== null && av !== null) return wv === av;
    const wi = w.expr.kind === "IdentExpr" ? w.expr.name : null;
    const ai = a.expr.kind === "IdentExpr" ? a.expr.name : null;
    return wi !== null && wi === ai;
  }
    if (w.kind === "TypeName" && a.kind === "TypeName"
    && w.path.length === 1 && a.path.length === 1
    && (dc.state.ctx.constParams.has(w.path[0]!) || dc.state.ctx.constParams.has(a.path[0]!))) {
    // 常量形参名按身份比较（`A<M>` vs `A<K>` 不同形参名）
    return w.path[0] === a.path[0];
  }
  // 未实例化/未知名一侧（`Vec.new()` 的 `T` 占位名、`<opaque>` 等）按能力域放行——与「未知不比较」同口径；
  // 已声明类型形参仍走严格分支（`Vec<T>` ↛ `Vec<gc DomNode>`）
  if (unknownTypeName(dc, w) || unknownTypeName(dc, a)) { skip("typeSame/unbound", unkCat(dc, w, a), `${showType(dc, w)}~${showType(dc, a)}`); return true; }
    if (w.kind === "TypeName" && a.kind === "TypeName") {
    if (isRigidAssocProj(dc, w) || isRigidAssocProj(dc, a)) {
      return isRigidAssocProj(dc, w) && isRigidAssocProj(dc, a) && w.path.length === a.path.length && w.path.every((s, i) => s === a.path[i]);
    }
    if (isUnresolvedConcreteProj(w) || isUnresolvedConcreteProj(a) || isUnresolvedImplSelfProj(dc, w) || isUnresolvedImplSelfProj(dc, a)) {
      return false;
    }
    const wn = nomName(w);
    const an = nomName(a);
    if (wn !== an) {
      if (provablyDistinct(dc, wn, an)) return false;
      // 名字不同：两侧都确知→确证不同；任一未知→能力域放行
      const wKnown = dc.state.ctx.typeParams.has(wn) || dc.state.ctx.constParams.has(wn) || knownName(dc, wn);
      const aKnown = dc.state.ctx.typeParams.has(an) || dc.state.ctx.constParams.has(an) || knownName(dc, an);
      if (wKnown && aKnown) return false;
        skip("typeSame/name", unkCat(dc, w, a), `${wn}~${an}`);
      return true;
    }
    // 同一个类型的不同写法（`io.IoError`、`std.io.IoError`、成员导入的 `IoError`）路径段数不同，段数不是类型的一部分：只比末段的泛型实参
    const wa = lastTypeArgs(w), aa = lastTypeArgs(a);
    if (aa.length === 0) return true; // 实参位未实例化（裸 `Vec` 头）——能力域放行
    if (wa.length !== aa.length) return false;
    for (let j = 0; j < wa.length; j++) if (!typeSame(dc, wa[j]!, aa[j]!)) return false;
    return true;
  }
  if (w.kind !== a.kind) return false;
  switch (w.kind) {
    case "TypeSlice": {
      const aa = a as Extract<TypeExpr, { kind: "TypeSlice" }>;
      return Boolean(w.mutable) === Boolean(aa.mutable) && typeSame(dc, w.elem, aa.elem);
    }
    case "TypeArray": {
      const aa = a as Extract<TypeExpr, { kind: "TypeArray" }>;
      if (w.len !== "" && aa.len !== "") {
        const wl = lenValOf(dc, w), al = lenValOf(dc, aa);
        if (wl !== null && al !== null) { if (wl !== al) return false; }
        else if (w.len !== aa.len) return false;
      }
      return typeSame(dc, w.elem, aa.elem);
    }
    case "TypeNullable":
      return typeSame(dc, w.inner, (a as Extract<TypeExpr, { kind: "TypeNullable" }>).inner);
    case "TypeTuple": {
      const aa = a as Extract<TypeExpr, { kind: "TypeTuple" }>;
      return w.items.length === aa.items.length && w.items.every((x, i) => typeSame(dc, x, aa.items[i] ?? null));
    }
    case "TypeRef": {
      const aa = a as Extract<TypeExpr, { kind: "TypeRef" }>;
      if (w.ctor !== aa.ctor) return false;
      if (w.ctor === "gc" && w.params.includes("weak") !== aa.params.includes("weak")) return false;
      if (w.ctor === "handle" && w.params.includes("own") !== aa.params.includes("own")) return false;
      if ((w.ctor === "borrow" || w.ctor === "arena") && w.params.includes("mut") !== aa.params.includes("mut")) return false;
      return typeSame(dc, w.inner, aa.inner);
    }
    case "TypeFn": {
      const aa = a as Extract<TypeExpr, { kind: "TypeFn" }>;
      const retSame = typeSame(dc, w.ret.type, aa.ret.type) && errorSpecSame(w.ret.error, aa.ret.error);
      return w.params.length === aa.params.length && retSame && fnModesMatch(w.paramModes, aa.paramModes) &&
        w.params.every((p, i) => typeSame(dc, p, aa.params[i]!));
    }
    case "TypeResult": {
        const aa = a as Extract<TypeExpr, { kind: "TypeResult" }>;
      return typeSame(dc, w.ok, aa.ok) && errorSpecSame(w.error, aa.error);
    }
    case "TypeDyn": {
      const aa = a as Extract<TypeExpr, { kind: "TypeDyn" }>;
        return dynTraitSame(dc, w, aa);
    }
    default:
      return true;
  }
}

/**
 * 两个 dyn 类型指向同一个 trait（按身份名 `nomName`，不按裸名）且泛型实参逐个相同（台账 D182）。`mode`（mut / 只读）不在此判。
 * dyn 值之间兼容与 `typeSame` 的 `TypeDyn` 比较共用这一处。
 */
export function dynTraitSame(dc: DeclCheckCtx, w: TypeDyn, a: TypeDyn): boolean {
  if (nomName(w.target) !== nomName(a.target)) return false;
  const wa = w.target.segArgs[w.target.segArgs.length - 1] ?? [];
  const aa = a.target.segArgs[a.target.segArgs.length - 1] ?? [];
  return wa.length === aa.length && wa.every((x, i) => typeSame(dc, x, aa[i]!));
}

/** ErrorSpec 相同：ErrorAny≡ErrorAny；单一/联合按成员名集合比较（联合无序） */
export function errorSpecSame(w: ErrorSpec | null, a: ErrorSpec | null): boolean {
  if (w === null || a === null) return w === a;
  if (w.kind !== a.kind) return false;
  if (w.kind === "ErrorAny") return true;
  const wn = (e: ErrorSpec): readonly string[] =>
    e.kind === "ErrorSingle" ? [nomName(e.target)]
    : e.kind === "ErrorUnion" ? e.targets.map((b) => nomName(b)) : [];
  const wl = wn(w), al = wn(a);
  return wl.length === al.length && [...wl].sort().join(",") === [...al].sort().join(",");
}

/** 返回类型是否可空（别名展开后是 `T?`；未写返回类型 = `void`，不可空） */
export const nullableRetOf = (dc: DeclCheckCtx, t: TypeExpr | null): "yes" | "no" => {
  const x = t === null ? null : expandTypeAlias(dc, t) ?? t;
    return x?.kind === "TypeNullable" ? "yes" : "no";
};

/**
 * 错误通道相容的唯一判定（core/04 §4，决策 `R5a`，台账 D64 ② / D91）：源错误（名字集合；`"any"` = 擦除的 `AnyError`）
 * 进入目标错误规格 `dst`，返回不被接受的源错误名（空 = 相容）。`raise`、`expr?`（`checkErrorChannel`）和 `T ! E` 值的转发
 * （`return g()`、块尾值、控制流壳各臂、箭头闭包体——经 `compatCo` 的 `T ! E → T ! E'`）都走这一处。
 */
export function errorChannelRejects(dst: ErrorSpec, src: readonly string[] | "any"): readonly string[] {
  const names = errorNamesOf(dst);
  if (names === "any" || names.includes("AnyError")) return [];
  return src === "any" ? ["AnyError"] : src.filter((n) => !names.includes(n));
}

/**
 * 错误通道相容（core/04 §4，决策 `R5a`）：`raise` 与作用于 `T ! E` 的 `expr?` 只能出现在声明了错误通道的函数 / 闭包里，
 * 源错误类型须与当前错误规格相容——单一错误须同型，联合错误须属于成员，`! AnyError` 接受任意错误类型，
 * 源是 `AnyError`（擦除值）则目标也须是 `AnyError`。规则只在这里定义；`raise` 与 `?` 两个入口共用。
 * 作用于 `T?` 的 `expr?` 不经过这里。
 */
export const checkErrorChannel = (dc: DeclCheckCtx, what: string, src: readonly string[] | "any", span: SourceSpan): void => {
  if (dc.state.ctx.retError === undefined || dc.state.ctx.retError === null) {
      diag(dc, E0345, `${what}只能出现在声明了错误通道 \`! E\` 的函数或闭包里，当前函数没有`, span);
    return;
  }
  const bad = errorChannelRejects(dc.state.ctx.retError, src);
  if (bad.length === 0) return;
  const dst = errorNamesOf(dc.state.ctx.retError);
    diag(dc, E0345, `${what}的源错误类型 \`${bad.map(displayName).join(" | ")}\` 与当前函数的错误规格 \`${dst === "any" ? "AnyError" : dst.map(displayName).join(" | ")}\` 不相容（单一错误须同型，联合错误须属于成员；只有 \`! AnyError\` 接受任意错误类型）`, span);
};

/** `raise` 值的源错误类型名；推不出或不是错误类型（另有诊断）返回 null */
export const raiseSourceNames = (dc: DeclCheckCtx, t: TypeExpr | null): readonly string[] | "any" | null => {
  const x = t === null ? null : expandTypeAlias(dc, t) ?? t;
  if (x === null || x.kind !== "TypeName") return null;
  const n = nomName(x);
    return n === "AnyError" ? "any" : dc.in.idx.enums.get(n)?.kind === "ErrorDecl" ? [n] : null;
};

export function isScalarLike(t: TypeExpr): boolean {
  return t.kind === "TypeName" && (SCALARS.has(nomName(t)) || STR_NAMES.has(nomName(t)));
}

/** 硬约束位置的兼容检查（core/01 §1.4 第 1 条）。 */
/**
 * S5e（S5 设计 §4.1，单趟 check）：叶子上的兼容判定——控制流壳、`own`、元组 / 数组字面量的下推都在 checkNode 里，
 * 这里只判叶子：写 `coerce`、校验擦除（E0203、E0512、E0515）、按期望类型细化 `ty`。
 */
/**
 * 叶子兼容判定结果的唯一落点（叶子与壳的成功侧共用）：不相容报 E0345；`heap T → T` 的隐式脱壳（`HeapUnbox`，台账 D97）报 E0216——
 * 实参三态、绑定初值、赋值右侧、return、字段 / 载荷 / 元素初值都经叶子，一处封死（core/02 §2.3 第 2 条）；转换链写回节点。
 * 返回 false 表示已报错（调用方不再写别的注解）
 */
export function noteCompat(dc: DeclCheckCtx, cs: readonly Coercion[] | null, e: Expr, want: TypeExpr, act: TypeExpr, where: string): boolean {
  if (noteArenaCompat(dc, cs, e, want, act, where, (w, a) => compat(dc, w, a))) {
    return false;
  }
  if (cs === null) {
    const wn = normalizeTy(dc, want), an = normalizeTy(dc, act);
    if (wn !== null && an !== null && wn.kind === "TypeFn" && isGcFn(dc, an)) {
      diag(dc, E0215, `${where}：不能将托管闭包 \`${showType(dc, act)}\` 转为栈闭包视图 \`${showType(dc, want)}\`（禁止跨 \`gc\` 产出栈视图载体，next/00 §6.3）`, e.span);
      return false;
    }
    diag(dc, E0345, `${where}：\`${showType(dc, act)}\` 不能进入 \`${showType(dc, want)}\` 位置`, e.span);
    // 内层不相容的隐式脱壳：类型错已报，同样打上 HeapUnbox 标记，让所有权检查器不再追加 E0211 / E0216（一个错一条诊断）
    if (wn !== null && an !== null && heapUnboxSite(dc, wn, an)) effect(() => { (e as { coerce?: readonly Coercion[] }).coerce = [{ kind: "HeapUnbox", to: wn }]; });
    return false;
  }
  reportHeapUnbox(dc, cs, e, want, act, where);
  if (cs.length > 0) effect(() => { (e as { coerce?: readonly Coercion[] }).coerce = cs; });
  return true;
}

/** 转换链里有 `HeapUnbox` 就报 E0216（叶子 `noteCompat` 与下标位置的 isize 判定共用这一处文案与码） */
export function reportHeapUnbox(dc: DeclCheckCtx, cs: readonly Coercion[], e: Expr, want: TypeExpr, act: TypeExpr, where: string): void {
  if (cs.some((c) => c.kind === "HeapUnbox")) {
    const an = normalizeTy(dc, act);
    if (isArenaRef(an)) {
      diag(
        dc,
        E0216,
        `${where}：\`${showType(dc, act)}\` 不能隐式脱壳进入 \`${showType(dc, want)}\` 位置；请显式写 \`p.get()?\` / \`p.get_opt()\` 或在 \`@safe\` 下写 \`*p\`（next/04 §4.1、§6.5）`,
        e.span,
      );
      return;
    }
      diag(dc, E0216, `${where}：\`${showType(dc, act)}\` 不能隐式脱壳进入 \`${showType(dc, want)}\` 位置；存储跨越永远显式（写 *p / mut *p / own *p，或按堆签名传）${/运算符 `(==|!=|<|<=|>|>=)`/.test(where) ? "；比较内容写 *a == *b" : ""}`, e.span);
  }
}

/**
 * 算符操作数的存储判定（core/02 §2.3 第 2 条，台账 D101；原 `T8` 的 `noteHeapUnboxOperand` 在此退役）。
 * 算符定型按“`heap T` 透明到 `T`”取操作数类型（恢复定型，免得一个错级联成一串），但操作数仍是 `T` 位置：
 * 这里把“剥壳”与“判定”放在同一个函数里，内建与用户算符、一元与二元、左右操作数都从这一处过，没有不判就剥的路径。
 * `declared`：用户算符声明的形参类型——声明成 `heap T` 的形参收 `heap T` 实参（兼容判定自然放行）；内建算符与接收者位没有声明，
 * 按操作数自身的值类型判（`heap i64` 进 `i64` 位 → E0216）。返回剥壳后的类型，供算符定型继续用
 */
export function valueOperand(dc: DeclCheckCtx, x: Expr, t0: TypeExpr | null, where: string, declared: TypeExpr | null = null): TypeExpr | null {
  if (t0 === null || t0.kind !== "TypeRef" || t0.ctor !== "heap") return t0;
  const want = declared ?? t0.inner;
  const wn = normalizeTy(dc, want), an = normalizeTy(dc, t0);
  if (wn !== null && an !== null) noteCompat(dc, compatCo(dc, wn, an), x, wn, an, where);
  return t0.inner;
}

/**
 * P-28：`*e` 的操作数分流（附录 C `Q3`、`Q4`；提案 §4.2）——整个检查器里“哪些类型能解引用”只在这一处判。
 * `heap T`、`borrow T`、`borrow(mut) T`（含 `heap fn`）→ 内层类型；其余（未窄化 `T?`、`handle` / `handle(own)`、`shared(mode)`、
 * 弱引用、`heap dyn P`、非指针类型）→ `E0345`，按操作数种类给定制修复提示（`report` 为假时只取类型，synth 用），返回 null。
 * 类型推不出（OPAQUE / null）不报：由调用处按“推不出”的通用路径处理。
 */
export function derefOf(dc: DeclCheckCtx, t0: TypeExpr | null, span: SourceSpan, report: boolean): { inner: TypeExpr; ctor: "heap" | "borrow" | "arena" | "gc"; mut: boolean } | null {
  if (t0 === null) return null;
  const t = expandTypeAlias(dc, t0) ?? t0;
  const bad = (msg: string): null => {
    if (report) diag(dc, E0345, msg, span);
    return null;
  };
    if (t.kind === "TypeName" && nomName(t) === "<opaque>") return null;
    if (t.kind === "TypeRef") {
    const inner = expandTypeAlias(dc, t.inner) ?? t.inner;
      if (t.ctor === "heap") {
      if (inner.kind === "TypeDyn") return bad(`擦除特征对象 \`${showType(dc, t)}\` 无静态大小，不支持 \`*\`；传给 dyn P / mut dyn P 请直接写 p / mut p，替换对象请重绑 p = new heap …`);
      return { inner, ctor: "heap", mut: false };
    }
      if (t.ctor === "borrow") return { inner, ctor: "borrow", mut: t.params.includes("mut") };
      if (isArenaRef(t)) {
        if (report) reportArenaDirectDeref(dc, t, span);
        return { inner, ctor: "arena", mut: isArenaMut(t) };
      }
      if (isGcRef(t)) return derefGcRef(dc, t, span, report);
      if (t.ctor === "handle") return bad(`句柄不直接指向内存槽，不能写 \`*h\`；请先取借用卫兵写 \`*(h.get()?)\` 或 \`*(h.get_mut()?)\``);
      if (t.ctor === "shared") return bad(`并发共享容器 \`${showType(dc, t)}\` 不能直接解引用；请通过 s.lock(fn(x) { … }) 访问`);
      return bad(`\`${showType(dc, t)}\` 不是可解引用的堆盒或借用卫兵，不能使用前缀 \`*\``);
  }
    if (t.kind === "TypeNullable") return bad(`可空类型 \`${showType(dc, t)}\` 不能直接解引用；请先用 guard p != null else … 或 if p is some(q) 窄化后再写 *p`);
    return bad(`类型 \`${showType(dc, t)}\` 不是可解引用的堆盒或借用卫兵，不能使用前缀 \`*\``);
}
