// ============================================================================
// core_ast —— C2.1 的 Core 子集
// 控制流收成 branch / loop / island。branch 的 fallthrough 表示
// 还有一条不进入任何臂的路径（无 else 的 if、guard、catch）。
// 本文件不 import 语法注册表，避免和 syntax/feature.ts 成环。
// ============================================================================

import type { SourceSpan } from "../frontend/span.ts";

export type ParamMode = "mut" | "own" | null;

export type CoreType =
  | { readonly kind: "name"; readonly name: string; readonly args: readonly CoreType[] }
  | { readonly kind: "star"; readonly inner: CoreType }
  | { readonly kind: "nullable"; readonly inner: CoreType }
  | { readonly kind: "slice"; readonly elem: CoreType }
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

export interface CoreArg {
  readonly mode: ParamMode;
  readonly expr: CoreExpr;
  readonly span: SourceSpan;
}

export type CoreExpr =
  | { readonly kind: "ident"; readonly name: string; readonly span: SourceSpan }
  | { readonly kind: "self"; readonly span: SourceSpan }
  | { readonly kind: "literal"; readonly lit: "int" | "float" | "string" | "char" | "bool" | "null" | "other"; readonly span: SourceSpan }
  /** `drop x` 脱糖为带 drop 标记的 own：E0221 依此与显式 own 区分 */
  | { readonly kind: "own"; readonly inner: CoreExpr; readonly drop?: boolean; readonly span: SourceSpan }
  | { readonly kind: "call"; readonly callee: CoreExpr; readonly args: readonly CoreArg[]; readonly span: SourceSpan; readonly implId?: string }
  | { readonly kind: "field"; readonly target: CoreExpr; readonly name: string; readonly optional: boolean; readonly span: SourceSpan }
  | { readonly kind: "index"; readonly target: CoreExpr; readonly index: CoreExpr; readonly span: SourceSpan }
  /** `expr?`：T!E / T? 解包为 T（PropagateExpr） */
  | { readonly kind: "unwrap"; readonly inner: CoreExpr; readonly span: SourceSpan }
  /** 栈闭包字面量 fn[...](...)：捕获表随节点携带（零捕获豁免在构造点判定） */
  | {
      readonly kind: "closure";
      readonly captures: readonly CoreCapture[];
      readonly params: readonly CoreParam[];
      readonly ret: CoreType | null;
      readonly body: readonly CoreStmt[];
      readonly span: SourceSpan;
    }
  | { readonly kind: "seq"; readonly exprs: readonly CoreExpr[]; readonly op?: string; readonly span: SourceSpan }
  /**
   * 结构 / 记录变体字面量。`fields` 按书写顺序（即求值顺序）；`fieldNames` 与之对齐，
   * 位型按名字查（书写顺序可以和声明顺序不同）。记录变体的 `typeName` 是枚举名，`variant` 是变体名。
   */
  | { readonly kind: "struct"; readonly typeName: string; readonly typeArgs?: readonly CoreType[]; readonly fields: readonly CoreExpr[]; readonly fieldNames?: readonly string[]; readonly variant?: string; readonly span: SourceSpan }
  | { readonly kind: "alloc"; readonly typeName: string; readonly typeArgs?: readonly CoreType[]; readonly fields: readonly CoreExpr[]; readonly fieldNames?: readonly string[]; readonly span: SourceSpan }
  /** `new stack [n]T { fill: v }`（S2.1，next/07）：帧栈动态分配，类型为 []T 视图，Origin = {LocalFrame} */
  | {
      readonly kind: "stackalloc";
      readonly len: CoreExpr;
      readonly fill: CoreExpr;
      readonly elem: CoreType;
      readonly span: SourceSpan;
    }
  | {
      readonly kind: "branch";
      readonly cond: CoreExpr;
      readonly arms: readonly (readonly CoreStmt[])[];
      /** 真：还有一条保持进入时状态的落空路径 */
      readonly fallthrough: boolean;
      readonly span: SourceSpan;
    }
  | {
      readonly kind: "loop";
      readonly cond: CoreExpr | null;
      readonly body: readonly CoreStmt[];
      readonly label: string | null;
      /** `for` 的宿主容器表达式（迭代冻结的锚点，core/02 §4.4）；while 为 null */
      readonly iter: CoreExpr | null;
      readonly span: SourceSpan;
    }
  | { readonly kind: "island"; readonly body: readonly CoreStmt[]; readonly span: SourceSpan }
  | {
      /** `left ?? return/break/continue`：失败边投递到目标，成功边还原现场 */
      readonly kind: "coalesce";
      readonly left: CoreExpr;
      readonly form: "return" | "break" | "continue";
      readonly value: CoreExpr | null;
      readonly label: string | null;
      readonly span: SourceSpan;
    }
  | {
      /** `left |> callee(args)`：left 依被调首参的模式消费 */
      readonly kind: "pipe";
      readonly left: CoreExpr;
      /** left 在最终实参表中的下标（`_` 占位位；无占位为 0） */
      readonly at: number;
      readonly callee: CoreExpr;
      /** 显式实参（不含 left） */
      readonly args: readonly CoreArg[];
      readonly span: SourceSpan;
      /** 检查器按 IT-5 选定的 impl；模态有歧义时用它，对不上再退回唯一候选 */
      readonly implId?: string;
    }
  | {
      /** 数组构造（S2.1b-2 N1）：`[a, b, …]` 与 `[n]T { fill: v }` / `[n]T { a, b }` */
      readonly kind: "arrlit";
      readonly len: CoreExpr | null;
      readonly elem: CoreType | null;
      readonly fill: CoreExpr | null;
      readonly items: readonly CoreExpr[];
      readonly span: SourceSpan;
    }
  | { readonly kind: "opaque"; readonly path: readonly string[] | null; readonly span: SourceSpan };

export interface CoreCapture {
  readonly name: string;
  readonly mode: "mut" | "own" | "copy" | null;
  readonly init: CoreExpr | null;
  readonly span: SourceSpan;
}

/** 借用/消费绑定的选择路径：从宿主类型下钻到被绑定部分（core/02 §4.1、§4.3） */
export type BindSel =
  | { readonly kind: "whole" }
  | { readonly kind: "elem" }                                        // for 元素
  | { readonly kind: "index" }                                       // for 下标（for i, x 的 i）
  | { readonly kind: "variantIndex"; readonly variant: string; readonly index: number }
  | { readonly kind: "variantField"; readonly variant: string; readonly field: string }
  | { readonly kind: "tupleIndex"; readonly index: number }
  | { readonly kind: "some" } | { readonly kind: "ok" } | { readonly kind: "err" };

export type CoreStmt =
  | {
      readonly kind: "bind";
      readonly name: string;
      readonly mutable: boolean;
      /** 模式上的 own（`val own x = ...`），与 init 里的 OwnExpr 一样是移交 */
      readonly consuming: boolean;
      /**
       * 借用绑定产生点标记（core/02 §4.3）："borrow" = 候选借用绑定
       * （载荷是否真借用由类型判定），"consume" = 消费型模式 / for own 元素。
       * 普通 val/var 为 null。
       */
      readonly borrow: "borrow" | "consume" | null;
      /** 借用绑定的宿主表达式（scrutinee / 容器）；普通绑定为 null */
      readonly host: CoreExpr | null;
      /** 从宿主类型下钻到绑定类型的选择路径（普通绑定为 null） */
      readonly sel: readonly BindSel[] | null;
      readonly ty: CoreType | null;
      readonly init: CoreExpr;
      readonly span: SourceSpan;
    }
  | {
      readonly kind: "assign";
      readonly base: string;
      readonly fields: readonly string[];
      readonly indexed: boolean;
      readonly indexes: readonly CoreExpr[];
      readonly op?: string;
      readonly value: CoreExpr;
      readonly span: SourceSpan;
    }
  | { readonly kind: "return"; readonly value: CoreExpr | null; readonly span: SourceSpan }
  | { readonly kind: "raise"; readonly value: CoreExpr | null; readonly span: SourceSpan }
  | { readonly kind: "break"; readonly label: string | null; readonly span: SourceSpan }
  | { readonly kind: "continue"; readonly label: string | null; readonly span: SourceSpan }
  | { readonly kind: "expr"; readonly expr: CoreExpr; readonly span: SourceSpan }
  | { readonly kind: "block"; readonly stmts: readonly CoreStmt[]; readonly span: SourceSpan };

/** 值位置臂的产出表达式：末条 expr 语句；块形态臂（`{ … }`）递归取其块尾（S2.1 验收 B2）。 */
export function armTailExpr(stmts: readonly CoreStmt[]): CoreExpr | null {
  const last = stmts[stmts.length - 1];
  if (last === undefined) return null;
  if (last.kind === "expr") return last.expr;
  if (last.kind === "block") return armTailExpr(last.stmts);
  return null;
}

export interface CoreParam {
  readonly name: string;
  readonly isSelf: boolean;
  readonly mode: ParamMode;
  readonly ty: CoreType | null;
  readonly span: SourceSpan;
}

export interface CoreFn {
  readonly name: string;
  readonly owner: string | null;
  /** impl 实体方法的 FlowImpl 键 `${implId}#${name}`；自由函数/trait 成员为 null（回退 owner.name/name） */
  readonly implKey: string | null;
  readonly isDrop: boolean;
  readonly typeParams: readonly string[];
  readonly typeParamBounds?: Readonly<Record<string, readonly string[]>>;
  readonly params: readonly CoreParam[];
  readonly ret: CoreType | null;
  readonly body: CoreStmt;
  readonly span: SourceSpan;
}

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
}

/** 头名归一（P-23：isize→i64、usize→u64 目标别名） */
export function coreNameEq(a: string, b: string): boolean {
  const n = (s: string): string => (s === "isize" ? "i64" : s === "usize" ? "u64" : s);
  return n(a) === n(b);
}

export function coreTypeEq(a: CoreType, b: CoreType): boolean {
  if (a.kind === "unknown" || b.kind === "unknown") return true;
  if (a.kind !== b.kind) return false;
  switch (a.kind) {
    case "name": {
      const t = b as { readonly kind: "name"; readonly name: string; readonly args: readonly CoreType[] };
      return coreNameEq(a.name, t.name) && a.args.length === t.args.length && a.args.every((x, i) => coreTypeEq(x, t.args[i]!));
    }
    case "array": {
      const t = b as { readonly kind: "array"; readonly elem: CoreType; readonly len?: string };
      return (a.len === undefined || t.len === undefined || a.len === t.len) && coreTypeEq(a.elem, t.elem);
    }
    case "slice": return coreTypeEq(a.elem, (b as { elem: CoreType }).elem);
    case "tuple": {
      const t = b as { readonly items: readonly CoreType[] };
      return a.items.length === t.items.length && a.items.every((x, i) => coreTypeEq(x, t.items[i]!));
    }
    case "nullable": case "star": return coreTypeEq(a.inner, (b as { inner: CoreType }).inner);
    case "closure": {
      const t = b as { readonly params: readonly CoreType[]; readonly ret: CoreType | null };
      return a.params.length === t.params.length && a.params.every((x, i) => coreTypeEq(x, t.params[i]!)) &&
        (a.ret === null || t.ret === null || coreTypeEq(a.ret, t.ret));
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
): Map<string, CoreType> | null {
  if (pat.kind === "unknown" || ty.kind === "unknown") return env;
  if (pat.kind === "name" && pat.args.length === 0 && vars.has(pat.name)) {
    const prev = env.get(pat.name);
    if (prev !== undefined) return coreTypeEq(prev, ty) ? env : null;
    env.set(pat.name, ty);
    return env;
  }
  if (pat.kind !== ty.kind) return null;
  switch (pat.kind) {
    case "name": {
      const t = ty as { readonly kind: "name"; readonly name: string; readonly args: readonly CoreType[] };
      if (!coreNameEq(pat.name, t.name) || pat.args.length !== t.args.length) return null;
      for (let i = 0; i < pat.args.length; i++) {
        if (matchCorePattern(pat.args[i]!, vars, t.args[i]!, env) === null) return null;
      }
      return env;
    }
    case "array": {
      const t = ty as { readonly kind: "array"; readonly elem: CoreType; readonly len?: string };
      if (pat.len !== undefined && t.len !== undefined && pat.len !== t.len && !vars.has(pat.len)) {
        return null;
      }
      if (pat.len !== undefined && vars.has(pat.len)) env.set(pat.len, { kind: "name", name: `len:${t.len ?? ""}`, args: [] });
      return matchCorePattern(pat.elem, vars, t.elem, env);
    }
    case "slice": {
      const t = ty as { readonly kind: "slice"; readonly elem: CoreType };
      return matchCorePattern(pat.elem, vars, t.elem, env);
    }
    case "tuple": {
      const t = ty as { readonly kind: "tuple"; readonly items: readonly CoreType[] };
      if (pat.items.length !== t.items.length) return null;
      for (let i = 0; i < pat.items.length; i++) {
        if (matchCorePattern(pat.items[i]!, vars, t.items[i]!, env) === null) return null;
      }
      return env;
    }
    case "nullable": case "star": {
      const t = ty as { readonly inner: CoreType };
      return matchCorePattern(pat.inner, vars, t.inner, env);
    }
    case "closure": {
      const t = ty as { readonly kind: "closure"; readonly params: readonly CoreType[]; readonly ret: CoreType | null };
      if (pat.params.length !== t.params.length) return null;
      for (let i = 0; i < pat.params.length; i++) {
        if (matchCorePattern(pat.params[i]!, vars, t.params[i]!, env) === null) return null;
      }
      if (pat.ret !== null && t.ret !== null) return matchCorePattern(pat.ret, vars, t.ret, env);
      return env;
    }
    default: return env;
  }
}

/** 模式对模式的覆盖判定（刚性匹配：pat 变量位可绑、ty 侧名字按字面比较） */
export function coversPattern(pat: CoreType, vars: ReadonlySet<string>, ty: CoreType): boolean {
  return matchCorePattern(pat, vars, ty) !== null;
}

export interface DesugarResult {
  readonly structs: ReadonlyMap<string, StructInfo>;
  /** enum / error 名 → 变体表（名、负载类型、record 字段名） */
  readonly enums: ReadonlyMap<string, EnumInfo>;
  readonly sigs: ReadonlyMap<string, FnSig>;
  /** 方法候选：`${bucket}.${member}` → 各 impl 提供的方法签名 */
  readonly methodSigs: ReadonlyMap<string, readonly MethodSig[]>;
  readonly operators?: ReadonlyMap<string, readonly MethodSig[]>;
  /** 自定义 drop：`owner bucket` → 提供 drop 的 impl 目标模式列表 */
  readonly userDrop: ReadonlyMap<string, readonly MethodSig[]>;
  readonly fns: readonly CoreFn[];
}
