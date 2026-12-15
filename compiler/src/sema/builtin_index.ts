// ============================================================================
// sema/builtin_index —— 只读冻结内建声明索引底座（P-31 2A）
//
// 从预生成的冻结 AST（`builtins_ast.gen.ts`）在模块加载期一次性构建 `BASE_BUILTIN_INDEX`，
// 编译器运行时不读取 `library/builtin/` 下的任何磁盘文件。
// 遵循 P-31 裁定 #19：内建 `@operator` 与 `@builtin(builtin_op)` 函数省略函数名（`name === ""`），
// 按 `(host, op, arity)` / `(host, op)` 进入 `operators` / `builtinOps`，自然不进入点号方法表 `methods`。
// ============================================================================

import { decodeJennyStringLit } from "../core/string_lit.ts";
import { printExpr, printType } from "../frontend/ast_printer.ts";
import type {
  Attribute,
  ConstDecl,
  EnumDecl,
  FnDecl,
  ImplDecl,
  ModuleFile,
  StructDecl,
  TraitDecl,
  TypeExpr,
  TypeName,
  TypeParam,
} from "../frontend/surface_ast.ts";
import { BUILTIN_AST_MODULES } from "./builtins_ast.gen.ts";
import { mapTargetAliasType, type TargetAliasSpec } from "./builtin_target_alias.ts";

export interface BuiltinMethodInfo {
  readonly host: string;
  readonly name: string;
  readonly isAssocFn: boolean;
  readonly recvMode: "mut" | "own" | null;
  readonly isIter: boolean;
  readonly isConst: boolean;
  readonly retView: "selfIn" | "selfPlace" | "static" | "none" | null;
  readonly drops: "T" | "none" | null;
  readonly disjointPair?: boolean;
  readonly hasBuiltinDefault?: boolean;
  readonly typeParams: readonly string[];
  readonly typeParamBounds: Readonly<Record<string, readonly string[]>>;
  readonly decl: FnDecl;
}

export interface BuiltinConstInfo {
  readonly host: string;
  readonly name: string;
  readonly ty: string;
  readonly initExpr: string;
  readonly isTargetAlias: boolean;
  readonly decl: ConstDecl;
}

export interface BuiltinTraitImplInfo {
  readonly host: string;
  readonly traitName: string;
  readonly typeParams: readonly string[];
  readonly typeParamBounds: Readonly<Record<string, readonly string[]>>;
  readonly isTargetAlias: boolean;
  readonly decl: ImplDecl;
}

export interface BuiltinOperatorInfo {
  readonly host: string;
  readonly op: string;
  readonly arity: 1 | 2;
  readonly typeParams: readonly string[];
  readonly isTargetAlias: boolean;
  readonly decl: FnDecl;
}

export interface BuiltinOpInfo {
  readonly host: string;
  readonly op: "index_place" | "index_mut_place" | "slice_range";
  readonly elemMode: "trifurcate" | "value" | null;
  readonly retView: "selfIn" | "selfPlace" | "static" | "none" | null;
  readonly fault: string | null;
  readonly utf8BoundaryFault: string | null;
  readonly drops: "T" | "none" | null;
  readonly decl: FnDecl;
}

export interface BuiltinIndex {
  /** 普通点号可调用方法（内建 `@operator` 与 `builtin_op` 函数按 #19 无函数名，自然不进入本表），按宿主名分组 */
  readonly methods: Readonly<Record<string, readonly BuiltinMethodInfo[]>>;
  /** 标量关联常量（含 `isize`/`usize` 目标别名继承），按宿主名分组 */
  readonly consts: Readonly<Record<string, readonly BuiltinConstInfo[]>>;
  /** 内建 Trait 实现块（含条件约束与 `isize`/`usize` 继承），按宿主名分组 */
  readonly traitImpls: Readonly<Record<string, readonly BuiltinTraitImplInfo[]>>;
  /** 内建 `@operator` 声明（含 `isize`/`usize` 继承），按宿主名分组 */
  readonly operators: Readonly<Record<string, readonly BuiltinOperatorInfo[]>>;
  /** 内建 `@builtin(builtin_op)` 声明（`index_place` / `index_mut_place` / `slice_range`），按宿主名分组 */
  readonly builtinOps: Readonly<Record<string, readonly BuiltinOpInfo[]>>;
  /** 标量表达式层 IEEE 754 比较类型（`@builtin(scalar, ieee_cmp = "true")`） */
  readonly ieeeCmpTypes: readonly string[];
  /** 内建特征超特征表（如 `Ord -> ["Eq"]`） */
  readonly traitSupertraits: Readonly<Record<string, readonly string[]>>;
  /** 内建类型查询算符名（`sizeof` / `alignof` / `typeid`） */
  readonly queryFns: readonly string[];
  /** 冻结的顶层内建声明（供 `decl_index` 装入 `Range`/`Ordering`/`FaultCode`/`SlotPut`/`Eq` 等，严禁原地写脏） */
  readonly decls: Readonly<{
    readonly structs: Readonly<Record<string, StructDecl>>;
    readonly enums: Readonly<Record<string, EnumDecl>>;
    readonly traits: Readonly<Record<string, TraitDecl>>;
  }>;
}

/** 非 syntax 属性承载的内部宿主名映射（其余 type_ctor / ref_ctor 统一从 `@builtin(syntax = ...)` 推导，消除平行表） */
const NON_SYNTAX_HOST_REMAP: Readonly<Record<string, string>> = {
  DynObject: "dyn",
  ErrorValue: "<error>",
  ChainedError: "<error_parent>",
};

const FIXED_WIDTH_ONLY_METHODS: ReadonlySet<string> = new Set([
  "to_le_bytes",
  "to_be_bytes",
  "from_le_bytes",
  "from_be_bytes",
  "swap_bytes",
]);

function attrOf(attrs: readonly Attribute[] | undefined, name: string): Attribute | undefined {
  return attrs?.find((a) => a.name === name);
}

function attrKv(attr: Attribute | undefined, key: string): string | null {
  if (!attr) return null;
  const found = attr.args.find((a) => a.key === key);
  if (!found) return null;
  if (found.kind === "string") {
    return decodeJennyStringLit(found.text);
  }
  return found.text;
}

function extractBounds(tps: readonly TypeParam[]): {
  readonly typeParams: readonly string[];
  readonly typeParamBounds: Readonly<Record<string, readonly string[]>>;
} {
  const names: string[] = [];
  const bounds: Record<string, readonly string[]> = {};
  for (const tp of tps) {
    names.push(tp.name);
    if (tp.bounds && tp.bounds.length > 0) {
      bounds[tp.name] = Object.freeze(tp.bounds.map((b) => b.path.join(".")));
    }
  }
  return { typeParams: Object.freeze(names), typeParamBounds: Object.freeze(bounds) };
}

function deepFreezeRecord<T>(rec: Record<string, T[]>): Readonly<Record<string, readonly T[]>> {
  const out: Record<string, readonly T[]> = {};
  for (const [k, arr] of Object.entries(rec)) {
    out[k] = Object.freeze(arr.map((x) => Object.freeze(x)));
  }
  return Object.freeze(out);
}

function buildBaseBuiltinIndex(astByFile: Readonly<Record<string, readonly ModuleFile[]>>): BuiltinIndex {
  const methods: Record<string, BuiltinMethodInfo[]> = {};
  const consts: Record<string, BuiltinConstInfo[]> = {};
  const traitImpls: Record<string, BuiltinTraitImplInfo[]> = {};
  const operators: Record<string, BuiltinOperatorInfo[]> = {};
  const builtinOps: Record<string, BuiltinOpInfo[]> = {};
  const ieeeCmpTypes: string[] = [];
  const traitSupertraits: Record<string, readonly string[]> = {};
  const queryFns: string[] = [];
  const targetAliases: Record<string, TargetAliasSpec> = {};
  const declStructs: Record<string, StructDecl> = {};
  const declEnums: Record<string, EnumDecl> = {};
  const declTraits: Record<string, TraitDecl> = {};

  const push = <T>(rec: Record<string, T[]>, key: string, item: T): void => {
    (rec[key] ??= []).push(item);
  };

  // 从冻结 AST 的 `@builtin(..., syntax = "...")` 推导宿主名映射（单一真值源，消除与 builtin_sync 的平行表）
  const syntaxByDecl = new Map<string, string>();
  for (const mods of Object.values(astByFile)) {
    for (const mod of mods) {
      for (const item of mod.items) {
        if (item.kind === "StructDecl" || item.kind === "EnumDecl" || item.kind === "TraitDecl") {
          const syn = attrKv(attrOf(item.attrs, "builtin"), "syntax");
          if (syn) syntaxByDecl.set(item.name, syn);
        }
      }
    }
  }
  const remapHost = (raw: string): string => NON_SYNTAX_HOST_REMAP[raw] ?? syntaxByDecl.get(raw) ?? raw;

  for (const mods of Object.values(astByFile)) {
    for (const mod of mods) {
      for (const item of mod.items) {
        if (item.kind === "StructDecl") {
          declStructs[item.name] = item;
          const bAttr = attrOf(item.attrs, "builtin");
          if (attrKv(bAttr, "ieee_cmp") === "true") {
            ieeeCmpTypes.push(item.name);
          }
          for (const m of item.members) {
            if (m.kind === "ConstDecl") {
              push(consts, item.name, {
                host: item.name,
                name: m.name,
                ty: printType(m.type),
                initExpr: printExpr(m.value),
                isTargetAlias: false,
                decl: m,
              });
            }
          }
        } else if (item.kind === "EnumDecl") {
          declEnums[item.name] = item;
        } else if (item.kind === "TypeAliasDecl") {
          const bAttr = attrOf(item.attrs, "builtin");
          if (bAttr?.args[0]?.text === "target_alias") {
            const target32 = attrKv(bAttr, "target_32");
            const target64 = attrKv(bAttr, "target_64");
            if (target32 && target64) targetAliases[item.name] = { target32, target64 };
          }
        } else if (item.kind === "TraitDecl") {
          declTraits[item.name] = item;
          if (item.supertraits && item.supertraits.length > 0) {
            traitSupertraits[item.name] = Object.freeze(item.supertraits.map((st) => st.path.join(".")));
          }
          const host = remapHost(item.name);
          for (const m of item.members) {
            if (m.kind !== "FnDecl") continue;
            const first = m.params[0];
            const isAssocFn = !(first?.isSelf === true);
            const recvMode = isAssocFn ? null : (first.mode ?? null);
            const bAttr = attrOf(m.attrs, "builtin");
            const hasBuiltinDefault = bAttr?.args[0]?.text === "builtin_default";
            const { typeParams, typeParamBounds } = extractBounds(m.typeParams);
            push(methods, host, {
              host,
              name: m.name,
              isAssocFn,
              recvMode,
              isIter: m.isIter,
              isConst: m.isConst === true,
              retView: null,
              drops: null,
              ...(hasBuiltinDefault ? { hasBuiltinDefault: true } : {}),
              typeParams,
              typeParamBounds,
              decl: m,
            });
          }
        } else if (item.kind === "FnDecl") {
          const bAttr = attrOf(item.attrs, "builtin");
          if (bAttr?.args[0]?.text === "type_query") {
            queryFns.push(item.name);
          }
        } else if (item.kind === "ImplDecl") {
          if (item.forType !== null) {
            // Trait impl: `impl<...> Trait for Type`
            const traitName = item.target.path[item.target.path.length - 1]!;
            const rawTarget = item.forType.kind === "TypeName" ? item.forType.path[item.forType.path.length - 1]! : printType(item.forType);
            const host = remapHost(rawTarget);
            const { typeParams, typeParamBounds } = extractBounds(item.typeParams);
            push(traitImpls, host, {
              host,
              traitName,
              typeParams,
              typeParamBounds,
              isTargetAlias: false,
              decl: item,
            });
            continue;
          }
          const rawHost = item.target.path[item.target.path.length - 1]!;
          const host = remapHost(rawHost);
          for (const m of item.members) {
            if (m.kind !== "FnDecl") continue;
            const opAttr = attrOf(m.attrs, "operator");
            const bAttr = attrOf(m.attrs, "builtin");
            const bKind = bAttr?.args[0]?.text ?? null;
            if (opAttr !== undefined) {
              const rawOp = opAttr.args[0]?.text ?? "";
              const op = decodeJennyStringLit(rawOp);
              const arity: 1 | 2 = m.params.length <= 1 ? 1 : 2;
              push(operators, host, {
                host,
                op,
                arity,
                typeParams: Object.freeze(m.typeParams.map((tp) => tp.name)),
                isTargetAlias: false,
                decl: m,
              });
            }
            if (bKind === "builtin_op" && bAttr !== undefined) {
              const op = attrKv(bAttr, "op") as "index_place" | "index_mut_place" | "slice_range";
              const elemMode = attrKv(bAttr, "elem_mode") as "trifurcate" | "value" | null;
              const retView = attrKv(bAttr, "ret_view") as "selfIn" | "selfPlace" | "static" | "none" | null;
              const fault = attrKv(bAttr, "fault");
              const utf8BoundaryFault = attrKv(bAttr, "utf8_boundary_fault");
              const drops = attrKv(bAttr, "drops") as "T" | "none" | null;
              push(builtinOps, host, {
                host,
                op,
                elemMode,
                retView,
                fault,
                utf8BoundaryFault,
                drops,
                decl: m,
              });
            }
            if (m.name === "") continue; // P-31 #19：无名函数（内建 @operator / builtin_op）自然不进入点号方法表
            const first = m.params[0];
            const isAssocFn = !(first?.isSelf === true);
            const recvMode = isAssocFn ? null : (first.mode ?? null);
            const rv = attrKv(bAttr, "ret_view");
            let retView: "selfIn" | "selfPlace" | "static" | null = null;
            if (rv !== null) {
              if (rv === "selfIn" || rv === "selfPlace" || rv === "static") {
                retView = rv;
              } else {
                throw new Error(`builtin_index：方法 ${host}.${m.name} 含非法 ret_view = "${rv}"`);
              }
            }
            const drops = attrKv(bAttr, "drops") as "T" | "none" | null;
            const disjointPair = attrKv(bAttr, "disjoint_pair") === "true";
            const { typeParams, typeParamBounds } = extractBounds([...item.typeParams, ...m.typeParams]);
            push(methods, host, {
              host,
              name: m.name,
              isAssocFn,
              recvMode,
              isIter: m.isIter,
              isConst: m.isConst === true,
              retView,
              drops,
              ...(disjointPair ? { disjointPair: true } : {}),
              typeParams,
              typeParamBounds,
              decl: m,
            });
          }
        }
      }
    }
  }

  // 平台字长透明别名（isize / usize）继承 target64 的常量、非定宽字节序方法、Trait 实现与运算符（设计卡 FC-2 结构递归同步至 decl）
  const rewriteAliasTypeExpr = (
    te: TypeExpr,
    aliasName: string,
    allowCompanion: boolean,
  ): TypeExpr => {
    if (te.kind === "TypeTuple") {
      let changed = false;
      const nextItems = te.items.map((item) => {
        const mappedItem = rewriteAliasTypeExpr(item, aliasName, allowCompanion);
        if (mappedItem !== item) changed = true;
        return mappedItem;
      });
      return changed ? Object.freeze({ ...te, items: Object.freeze(nextItems) }) : te;
    }
    if (te.kind === "TypeNullable") {
      const nextInner = rewriteAliasTypeExpr(te.inner, aliasName, allowCompanion);
      return nextInner !== te.inner ? Object.freeze({ ...te, inner: nextInner }) : te;
    }
    if (te.kind === "TypeName" && te.path.length === 1 && (te.segArgs[0]?.length ?? 0) === 0) {
      const printed = te.path[0]!;
      const mapped = mapTargetAliasType(printed, printed, aliasName, targetAliases, allowCompanion, 64);
      if (mapped === printed) return te;
      return Object.freeze({ kind: "TypeName", path: [mapped], segArgs: [[]], span: te.span } as TypeName);
    }
    // 设计卡 FC-2：若对未覆盖 AST 节点调用 mapTargetAliasType 发生改写则抛错失败关闭
    const printed = printType(te);
    const mapped = mapTargetAliasType(printed, printed, aliasName, targetAliases, allowCompanion, 64);
    if (mapped !== printed) {
      throw new Error(`builtin_index：rewriteAliasTypeExpr 未覆盖可重写节点 ${te.kind}（${printed} -> ${mapped}）`);
    }
    return te;
  };
  const rewriteAliasFnDecl = (decl: FnDecl, aliasName: string): FnDecl => {
    const newParams = decl.params.map((p) =>
      p.isSelf || p.type === null ? p : Object.freeze({ ...p, type: rewriteAliasTypeExpr(p.type, aliasName, false) }),
    );
    const newRet =
      decl.ret === null
        ? null
        : Object.freeze({ ...decl.ret, type: rewriteAliasTypeExpr(decl.ret.type, aliasName, true) });
    return Object.freeze({ ...decl, params: Object.freeze(newParams), ret: newRet });
  };

  for (const [alias, spec] of Object.entries(targetAliases)) {
    const target64 = spec.target64;
    for (const c of consts[target64] ?? []) {
      push(consts, alias, { ...c, host: alias, ty: c.ty === target64 ? alias : c.ty, isTargetAlias: true });
    }
    for (const m of methods[target64] ?? []) {
      if (FIXED_WIDTH_ONLY_METHODS.has(m.name)) continue;
      push(methods, alias, { ...m, host: alias, decl: rewriteAliasFnDecl(m.decl, alias) });
    }
    for (const ti of traitImpls[target64] ?? []) {
      push(traitImpls, alias, { ...ti, host: alias, isTargetAlias: true });
    }
    for (const op of operators[target64] ?? []) {
      push(operators, alias, { ...op, host: alias, isTargetAlias: true });
    }
  }

  return Object.freeze({
    methods: deepFreezeRecord(methods),
    consts: deepFreezeRecord(consts),
    traitImpls: deepFreezeRecord(traitImpls),
    operators: deepFreezeRecord(operators),
    builtinOps: deepFreezeRecord(builtinOps),
    ieeeCmpTypes: Object.freeze(ieeeCmpTypes),
    traitSupertraits: Object.freeze(traitSupertraits),
    queryFns: Object.freeze(queryFns),
    decls: Object.freeze({
      structs: Object.freeze(declStructs),
      enums: Object.freeze(declEnums),
      traits: Object.freeze(declTraits),
    }),
  });
}

export const BASE_BUILTIN_INDEX: BuiltinIndex = buildBaseBuiltinIndex(BUILTIN_AST_MODULES);

/**
 * 将任意已展开别名的 `TypeExpr` 规范化为 `BASE_BUILTIN_INDEX` 宿主键与泛型实参列表：
 * - 语法构造器映射到蓝图哨兵键（`[]T`、`[N]T`、`T?`、`T ! E`、`heap T`、`handle(own) T`、`handle T`、`borrow T`、`borrow(mut) T`、`dyn`）；
 * - `TypeName` 直接取末段名与末段实参；
 * - 无对应内建哨兵的构造器（`TypeTuple`、`TypeFn` 等）返回 `null`。
 */
export function builtinHostKeyAndArgs(t: TypeExpr): { readonly host: string; readonly args: readonly TypeExpr[] } | null {
  switch (t.kind) {
    case "TypeName": {
      const host = t.path[t.path.length - 1] ?? "";
      const args = t.segArgs[t.segArgs.length - 1] ?? [];
      return { host, args };
    }
    case "TypeSlice":
      return { host: t.mutable ? "mut []T" : "[]T", args: [t.elem] };
    case "TypeArray":
      return { host: "[N]T", args: [t.elem] };
    case "TypeNullable":
      return { host: "T?", args: [t.inner] };
    case "TypeResult": {
      const errTy: TypeName =
        t.error.kind === "ErrorSingle"
          ? t.error.target
          : { kind: "TypeName", path: ["AnyError"], segArgs: [[]], span: t.span };
      return { host: "T ! E", args: [t.ok, errTy] };
    }
    case "TypeRef": {
      if (t.ctor === "heap") return { host: "heap T", args: [t.inner] };
      if (t.ctor === "handle") {
        return { host: t.params.includes("own") ? "handle(own) T" : "handle T", args: [t.inner] };
      }
      if (t.ctor === "borrow") {
        return { host: t.params.includes("mut") ? "borrow(mut) T" : "borrow T", args: [t.inner] };
      }
      if (t.ctor === "arena") {
        const isMut = t.params.includes("mut");
        if (t.inner.kind === "TypeName" && t.inner.path.length === 1 && t.inner.path[0] === "str") {
          return isMut ? null : { host: "arena str", args: [] };
        }
        if (t.inner.kind === "TypeSlice" && !t.inner.mutable) {
          return { host: isMut ? "arena(mut) []T" : "arena []T", args: [t.inner.elem] };
        }
        return { host: isMut ? "arena(mut) T" : "arena T", args: [t.inner] };
      }
      if (t.ctor === "gc") {
        return { host: t.params.includes("weak") ? "gc(weak) T" : "gc T", args: [t.inner] };
      }
      if (t.ctor === "raw") {
        return { host: t.params.includes("mut") ? "raw(mut) T" : "raw T", args: [t.inner] };
      }
      return null;
    }
    case "TypeDyn":
      return { host: "dyn", args: [] };
    default:
      return null;
  }
}

export function lookupBuiltinMethod(host: string, name: string): BuiltinMethodInfo | undefined {
  return BASE_BUILTIN_INDEX.methods[host]?.find((m) => m.name === name);
}

export function lookupBuiltinConst(host: string, name: string): BuiltinConstInfo | undefined {
  return BASE_BUILTIN_INDEX.consts[host]?.find((c) => c.name === name);
}

export function lookupBuiltinTraitImpl(host: string, traitName: string): BuiltinTraitImplInfo | undefined {
  return BASE_BUILTIN_INDEX.traitImpls[host]?.find((ti) => ti.traitName === traitName);
}

export function lookupBuiltinOperator(host: string, op: string, arity: 1 | 2): BuiltinOperatorInfo | undefined {
  return BASE_BUILTIN_INDEX.operators[host]?.find((o) => o.op === op && o.arity === arity);
}

export function lookupBuiltinOp(
  host: string,
  op: "index_place" | "index_mut_place" | "slice_range",
): BuiltinOpInfo | undefined {
  return BASE_BUILTIN_INDEX.builtinOps[host]?.find((o) => o.op === op);
}

export function hasBuiltinIeeeCmp(host: string): boolean {
  return BASE_BUILTIN_INDEX.ieeeCmpTypes.includes(host);
}

export function getBuiltinSupertraits(traitName: string): readonly string[] {
  return BASE_BUILTIN_INDEX.traitSupertraits[traitName] ?? [];
}
