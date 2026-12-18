// ============================================================================
// core/types —— 核心类型表示 CoreType 与签名（S4 设计 §4.5）
// 原在 hir/core_ast.ts。decl_check、sema、借用控制流（verify/borrow_cfg）共用，
// 放在 core/ 下，避免 sema 反过来依赖 verify/borrow_cfg。S5 将其定为唯一的类型表示。
// ============================================================================

export type ParamMode = "mut" | "own" | null;

export type CoreType =
  | { readonly kind: "name"; readonly name: string; readonly args: readonly CoreType[] }
  | { readonly kind: "const"; readonly value: string }
  | { readonly kind: "star"; readonly inner: CoreType }
  | { readonly kind: "nullable"; readonly inner: CoreType }
  | { readonly kind: "slice"; readonly mutable?: boolean; readonly elem: CoreType }
  | { readonly kind: "array"; readonly elem: CoreType; readonly len?: string }
  | { readonly kind: "tuple"; readonly items: readonly CoreType[] }
  // C3.1：栈闭包接口 fn(A) -> B（堆闭包经 TypeRef，deferred 仍归 unknown）
  | {
      readonly kind: "closure";
      readonly params: readonly CoreType[];
      readonly modes: readonly ParamMode[];
      readonly ret: CoreType | null;
    }
  | { readonly kind: "unknown" };

export interface StructInfo {
  readonly name: string;
  readonly typeParams: readonly string[];
  readonly fields: readonly { readonly name: string; readonly ty: CoreType }[];
}

export interface VariantInfo {
  readonly name: string;
  /** tuple 负载逐个类型；record 负载取字段类型；无负载为空表 */
  readonly payload: readonly CoreType[];
  /** record 负载的字段名（与 payload 等长对齐）；tuple / 无负载为 null */
  readonly fieldNames: readonly string[] | null;
}

export interface EnumInfo {
  readonly name: string;
  readonly typeParams: readonly string[];
  readonly variants: readonly VariantInfo[];
  readonly isError?: boolean;
}

export interface FnSig {
  readonly typeParams: readonly string[];
  readonly params: readonly {
    readonly name: string;
    readonly isSelf: boolean;
    readonly mode: ParamMode;
    readonly ty: CoreType | null;
  }[];
  readonly ret: CoreType | null;
  readonly err?: readonly string[] | null;
  readonly isAsync?: boolean;
  readonly stdFmtSink?: "write" | "writeln";
}

/**
 * impl 实体为一等公民（P-24/R8）：签名按 impl 目标模式分桶登记，
 * 调用点以接收者核心类型做目标匹配选出唯一提供者（声明期已排除重叠）。
 */
export interface MethodSig {
  /** 结构性 impl 标识：`${trait ?? ""}|${serialize(target)}`（E0317 去重后唯一） */
  readonly implId: string;
  /** 分桶键：name→name，slice→"[]T"，array→"[N]T"，closure→"fn"，其余→"*" */
  readonly owner: string;
  /** 方法名（算符/索引分派合成字段调用用） */
  readonly member: string;
  /** 完整目标模式（impl 形参名为变量位） */
  readonly target: CoreType;
  /** impl 层类型/常量形参名（target 中的变量位） */
  readonly implTps: readonly string[];
  /** 签名（self 位 = target；形参/返回里的 impl 形参名按匹配环境代换） */
  readonly sig: FnSig;
  /** true = trait 默认体织入的提供者（选择时让位给非默认提供者，P-24 §10.8） */
  readonly viaDefault: boolean;
  /** 该 impl 所在模块的包级模块键（供 FC-R2-7 判定未洁净收获依赖时回退保守 FlowContract） */
  readonly modKey?: string;
}

/** 头名归一（R02 §1：64 位 isize→i64/usize→u64；32 位 isize→i32/usize→u32 目标别名） */
export function coreNameEq(a: string, b: string, ptrBytes: 4 | 8 = 8): boolean {
  const iT = ptrBytes === 4 ? "i32" : "i64";
  const uT = ptrBytes === 4 ? "u32" : "u64";
  const n = (s: string): string => (s === "isize" ? iT : s === "usize" ? uT : s);
  return n(a) === n(b);
}

export function coreTypeEq(a: CoreType, b: CoreType, ptrBytes: 4 | 8 = 8): boolean {
  if (a.kind === "unknown" || b.kind === "unknown") return true;
  if (a.kind !== b.kind) return false;
  switch (a.kind) {
    case "name": {
      const t = b as { readonly kind: "name"; readonly name: string; readonly args: readonly CoreType[] };
      return coreNameEq(a.name, t.name, ptrBytes) && a.args.length === t.args.length && a.args.every((x, i) => coreTypeEq(x, t.args[i]!, ptrBytes));
    }
    case "const":
      return a.value === (b as { readonly kind: "const"; readonly value: string }).value;
    case "array": {
      const t = b as { readonly kind: "array"; readonly elem: CoreType; readonly len?: string };
      return (a.len === undefined || t.len === undefined || a.len === t.len) && coreTypeEq(a.elem, t.elem, ptrBytes);
    }
    case "slice": {
      const t = b as { readonly kind: "slice"; readonly mutable?: boolean; readonly elem: CoreType };
      return Boolean(a.mutable) === Boolean(t.mutable) && coreTypeEq(a.elem, t.elem, ptrBytes);
    }
    case "tuple": {
      const t = b as { readonly items: readonly CoreType[] };
      return a.items.length === t.items.length && a.items.every((x, i) => coreTypeEq(x, t.items[i]!, ptrBytes));
    }
    case "nullable": case "star": return coreTypeEq(a.inner, (b as { inner: CoreType }).inner, ptrBytes);
    case "closure": {
      const t = b as { readonly params: readonly CoreType[]; readonly ret: CoreType | null };
      return a.params.length === t.params.length && a.params.every((x, i) => coreTypeEq(x, t.params[i]!, ptrBytes)) &&
        (a.ret === null || t.ret === null || coreTypeEq(a.ret, t.ret, ptrBytes));
    }
    default: return true;
  }
}

/**
 * impl 目标模式匹配（P-24/R8 单一匹配算法的核心级实现）：
 * pat 中 vars 名是变量位（impl 形参），ty 是具体核心类型（或刚性模式——变量名按字面比较即刚性）。
 * 成功返回绑定表（形参名 → 核心类型），失败 null。unknown 两侧均放行（检查侧已定型的推导缺口不阻塞）。
 */
export function matchCorePattern(
  pat: CoreType,
  vars: ReadonlySet<string>,
  ty: CoreType,
  env: Map<string, CoreType> = new Map(),
  ptrBytes: 4 | 8 = 8,
): Map<string, CoreType> | null {
  if (pat.kind === "unknown" || ty.kind === "unknown") return env;
  if (pat.kind === "name" && pat.args.length === 0 && vars.has(pat.name)) {
    const prev = env.get(pat.name);
    if (prev !== undefined) return coreTypeEq(prev, ty, ptrBytes) ? env : null;
    env.set(pat.name, ty);
    return env;
  }
  if (pat.kind === "const" && vars.has(pat.value)) {
    const prev = env.get(pat.value);
    if (prev !== undefined) return coreTypeEq(prev, ty, ptrBytes) ? env : null;
    env.set(pat.value, ty);
    return env;
  }
  if (pat.kind !== ty.kind) return null;
  switch (pat.kind) {
    case "name": {
      const t = ty as { readonly kind: "name"; readonly name: string; readonly args: readonly CoreType[] };
      if (!coreNameEq(pat.name, t.name, ptrBytes) || pat.args.length !== t.args.length) return null;
      for (let i = 0; i < pat.args.length; i++) {
        if (matchCorePattern(pat.args[i]!, vars, t.args[i]!, env, ptrBytes) === null) return null;
      }
      return env;
    }
    case "const":
      return pat.value === (ty as { readonly kind: "const"; readonly value: string }).value ? env : null;
    case "array": {
      const t = ty as { readonly kind: "array"; readonly elem: CoreType; readonly len?: string };
      if (pat.len !== undefined && t.len !== undefined && pat.len !== t.len && !vars.has(pat.len)) {
        return null;
      }
      if (pat.len !== undefined && vars.has(pat.len)) env.set(pat.len, { kind: "name", name: `len:${t.len ?? ""}`, args: [] });
      return matchCorePattern(pat.elem, vars, t.elem, env, ptrBytes);
    }
    case "slice": {
      const t = ty as { readonly kind: "slice"; readonly mutable?: boolean; readonly elem: CoreType };
      if (Boolean(pat.mutable) !== Boolean(t.mutable)) return null;
      return matchCorePattern(pat.elem, vars, t.elem, env, ptrBytes);
    }
    case "tuple": {
      const t = ty as { readonly kind: "tuple"; readonly items: readonly CoreType[] };
      if (pat.items.length !== t.items.length) return null;
      for (let i = 0; i < pat.items.length; i++) {
        if (matchCorePattern(pat.items[i]!, vars, t.items[i]!, env, ptrBytes) === null) return null;
      }
      return env;
    }
    case "nullable": case "star": {
      const t = ty as { readonly inner: CoreType };
      return matchCorePattern(pat.inner, vars, t.inner, env, ptrBytes);
    }
    case "closure": {
      const t = ty as { readonly kind: "closure"; readonly params: readonly CoreType[]; readonly ret: CoreType | null };
      if (pat.params.length !== t.params.length) return null;
      for (let i = 0; i < pat.params.length; i++) {
        if (matchCorePattern(pat.params[i]!, vars, t.params[i]!, env, ptrBytes) === null) return null;
      }
      if (pat.ret !== null && t.ret !== null) return matchCorePattern(pat.ret, vars, t.ret, env, ptrBytes);
      return env;
    }
    default: return env;
  }
}

/** 模式对模式的覆盖判定（刚性匹配：pat 变量位可绑、ty 侧名字按字面比较） */
export function coversPattern(pat: CoreType, vars: ReadonlySet<string>, ty: CoreType): boolean {
  return matchCorePattern(pat, vars, ty) !== null;
}
