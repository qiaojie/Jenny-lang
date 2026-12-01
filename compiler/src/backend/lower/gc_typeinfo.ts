// ============================================================================
// backend/lower/gc_typeinfo —— 单一谓词消费、next/03 §7 全类型 GcTypeDesc 合成与范围外宿主分类
//
// 依据：docs/plan/s2_6_lower_layer_design.md v3 §3.3、§6 FC-2～FC-6；
//       docs/design/specs/next/03_gc_and_managed_heap.md §3.2、§7、§11 第 1 条。
//
// 铁律：
//   - 唯一调用 sema/predicates.ts 的 mayContainStrongGcType，严禁出现第二份手写 hasGc 递归（FC-2）；
//   - GcTypeDesc 14 种 kind 与字段名与设计卡 §3.3 B 逐字一致（与 S2.6-2b 运行时共享契约）；
//   - 零模块级可变状态（E37 安全）；仅导入 core/、sema 纯数据层与 frontend/{span,ast_printer}（E43 安全）。
// ============================================================================

import type {
  EnumDecl,
  ErrorDecl,
  Expr,
  FieldDecl,
  ImplDecl,
  ModuleFile,
  StaticDecl,
  StructDecl,
  TraitDecl,
  TypeAliasDecl,
  TypeExpr,
  TypeName,
  TypeParam,
} from "../../core/ast.ts";
import { isGcWeak, isStrongGc } from "../../core/gc_type.ts";
import { printType } from "../../frontend/ast_printer.ts";
import type { SourceSpan } from "../../frontend/span.ts";
import type { BoundAliasContext } from "../../sema/bound_alias.ts";
import {
  mayContainStrongGcType,
  STRUCTURAL_BUILTIN,
  WHITE_BOX,
  withTypeParams,
  type PredAnswer,
  type PredIndex,
} from "../../sema/predicates.ts";
import { nomName } from "../../sema/type_names.ts";
import {
  expandAliasWithMap,
  intLitValue,
  isAbstractAssocProj,
  isConcreteAssocProj,
  substTypeParamsStatic,
} from "../../sema/type_subst.ts";

/** 共用降级层失败关闭错误（设计卡 §3.3 C、§6 FC-3 / FC-4） */
export class LowerUnsupportedError extends Error {
  readonly code: string;
  readonly span?: SourceSpan;

  constructor(code: string, message: string, span?: SourceSpan) {
    super(message);
    this.name = "LowerUnsupportedError";
    this.code = code;
    this.span = span;
  }
}

/** 统一代数描述符（设计卡 §3.3 B，与 S2.6-2b RuntimeGcTypeDesc 共享 14 种 kind 逐字契约） */
export type GcTypeDesc =
  | { readonly kind: "none" }
  | { readonly kind: "gc_ref"; readonly nullable: boolean }
  | { readonly kind: "heap_box"; readonly innerIdx: number }
  | { readonly kind: "struct"; readonly typeKey: string; readonly fields: readonly { readonly name: string; readonly descIdx: number }[] }
  | { readonly kind: "tuple"; readonly items: readonly { readonly index: number; readonly descIdx: number }[] }
  | { readonly kind: "array"; readonly len: number | null; readonly elemIdx: number }
  | { readonly kind: "enum"; readonly typeKey: string; readonly variants: readonly { readonly name: string; readonly payloadKind: "tuple" | "record"; readonly fields: readonly { readonly key: string | number; readonly descIdx: number }[] }[] }
  | { readonly kind: "nullable"; readonly innerIdx: number }
  | { readonly kind: "result"; readonly okIdx: number }
  | { readonly kind: "whitebox"; readonly container: "Vec" | "SlotBuf" | "VecDeque" | "HashMap" | "LruCache"; readonly elemIdx: number; readonly valIdx?: number }
  | { readonly kind: "closure_env"; readonly closureId: string; readonly slots: readonly { readonly envIdx: number; readonly name: string; readonly descIdx: number }[] }
  | { readonly kind: "erased_heap_dyn"; readonly traitKey: string }
  | { readonly kind: "erased_heap_fn" }
  | { readonly kind: "type_param"; readonly paramName: string; readonly paramIdx: number };

export interface GcTypeTableEntry {
  readonly idx: number;
  readonly key: string;
  readonly desc: GcTypeDesc;
}

/** 范围外静态宿主记录（设计卡 §3.3 C 第 4 类：@tls static 含强 gc，供后端拒绝静默跳过） */
export interface UnsupportedGcHost {
  readonly hostKind: "tls_static";
  readonly name: string;
  readonly typeText: string;
  readonly span: SourceSpan;
  readonly reason: string;
}

export interface GcTypeInfoInput {
  readonly files: readonly ModuleFile[];
  readonly structs: ReadonlyMap<string, StructDecl>;
  readonly enums: ReadonlyMap<string, EnumDecl | ErrorDecl>;
  readonly typeAliases: ReadonlyMap<string, TypeAliasDecl>;
  readonly traits: ReadonlyMap<string, TraitDecl>;
  readonly boundAliasCtx: BoundAliasContext;
  readonly hasUserDrop: (typeName: string) => boolean;
  readonly resolveAssoc?: (t: TypeName) => TypeExpr | null;
}

export interface RegisterTypeOptions {
  /** 是否允许非拥有视图类型（[]T / dyn / fn）在栈槽位映射为 typeIdx=0；堆内字段位为 false（失败关闭） */
  readonly allowStackView?: boolean;
  /** 当前 impl Self 替换目标 */
  readonly selfTy?: TypeExpr | null;
}

export interface ClosureEnvSlotInput {
  readonly envIdx: number;
  readonly name: string;
  readonly type: TypeExpr | null;
}

export interface GcTypeInfoRegistry {
  readonly predIndex: PredIndex;
  readonly typeTable: readonly GcTypeTableEntry[];
  readonly typeIdxByKey: ReadonlyMap<string, number>;
  readonly closureEnvTypeIdx: ReadonlyMap<Extract<Expr, { kind: "ClosureExpr" }>, number>;
  /** 按 impl 展开的 trait 默认方法内闭包环境 typeIdx（多 impl 共享同一默认方法 AST 时互不串号） */
  readonly defaultMethodClosureEnvTypeIdx: ReadonlyMap<ImplDecl, ReadonlyMap<Extract<Expr, { kind: "ClosureExpr" }>, number>>;
  readonly handlePayloadTypeIdx: ReadonlyMap<Extract<Expr, { kind: "NewExpr" }>, number>;
  readonly allocTypeIdx: ReadonlyMap<Extract<Expr, { kind: "NewExpr" }>, number>;
  readonly unsupportedHosts: readonly UnsupportedGcHost[];
  mayContainStrongGc(ty: TypeExpr | null, typeParams?: readonly TypeParam[], selfTy?: TypeExpr | null): PredAnswer;
  lookupTypeIdx(ty: TypeExpr | null, typeParams?: readonly TypeParam[], opts?: RegisterTypeOptions): number;
  registerClosureEnv(
    closure: Extract<Expr, { kind: "ClosureExpr" }>,
    slots: readonly ClosureEnvSlotInput[],
    typeParams?: readonly TypeParam[],
    selfTy?: TypeExpr | null,
    ownerImpl?: ImplDecl | null,
    ownerPrefix?: string,
  ): number;
  recordHandlePayload(expr: Extract<Expr, { kind: "NewExpr" }>, payloadTy: TypeExpr | null, typeParams?: readonly TypeParam[], selfTy?: TypeExpr | null): number;
  recordAllocType(expr: Extract<Expr, { kind: "NewExpr" }>, concreteTy: TypeExpr | null, typeParams?: readonly TypeParam[], selfTy?: TypeExpr | null): number;
  scanStaticDecls(): void;
}

/** 穷尽构造白盒容器描述符（设计卡 FC-5：未知白盒容器名必须抛内部断言，防新增容器漏追踪） */
export function makeWhiteboxDesc(
  container: string,
  elemIdx: number,
  valIdx?: number,
): Extract<GcTypeDesc, { kind: "whitebox" }> {
  switch (container) {
    case "Vec":
    case "SlotBuf":
    case "VecDeque":
      return { kind: "whitebox", container, elemIdx };
    case "HashMap":
    case "LruCache":
      return { kind: "whitebox", container, elemIdx, valIdx: valIdx ?? 0 };
    default:
      throw new Error(`gc_typeinfo: 未知白盒容器 ${container}（FC-5 失败关闭）`);
  }
}

/** 将 Self 替换为当前 impl 目标类型 */
export function substSelfType(t: TypeExpr, selfTy: TypeExpr | null | undefined): TypeExpr {
  if (selfTy === null || selfTy === undefined) return t;
  switch (t.kind) {
    case "TypeName": {
      if (t.declKey === undefined && t.path.length === 1 && t.path[0] === "Self") {
        return selfTy;
      }
      if (t.declKey === undefined && t.path.length >= 2 && t.path[0] === "Self" && selfTy.kind === "TypeName") {
        const restArgs = t.segArgs.slice(1).map((sa) => sa.map((a) => substSelfType(a, selfTy)));
        return {
          ...t,
          path: [...selfTy.path, ...t.path.slice(1)],
          segArgs: [...selfTy.segArgs, ...restArgs],
          declKey: selfTy.declKey,
          declSegs: selfTy.declKey !== undefined ? (selfTy.declSegs ?? selfTy.path.length) : undefined,
        };
      }
      const nextArgs = t.segArgs.map((sa) => sa.map((a) => substSelfType(a, selfTy)));
      return { ...t, segArgs: nextArgs };
    }
    case "TypeNullable":
      return { ...t, inner: substSelfType(t.inner, selfTy) };
    case "TypeRef":
      return { ...t, inner: substSelfType(t.inner, selfTy) };
    case "TypeArray":
      return { ...t, elem: substSelfType(t.elem, selfTy) };
    case "TypeSlice":
      return { ...t, elem: substSelfType(t.elem, selfTy) };
    case "TypeTuple":
      return { ...t, items: t.items.map((x) => substSelfType(x, selfTy)) };
    case "TypeResult":
      return { ...t, ok: substSelfType(t.ok, selfTy) };
    case "TypeFn":
      return {
        ...t,
        params: t.params.map((p) => substSelfType(p, selfTy)),
        ret: { ...t.ret, type: substSelfType(t.ret.type, selfTy) },
      };
    case "TypeDyn": {
      const target = substSelfType(t.target, selfTy);
      return target.kind === "TypeName" ? { ...t, target } : t;
    }
    case "TypeConstArg":
      return t;
    default:
      throw new Error(`gc_typeinfo: 未知 TypeExpr ${(t as { kind?: string }).kind ?? "?"}（FC-2）`);
  }
}

/** 校验 TypeExpr.kind 合法性（用于 FC-2：即使在查询谓词前也拦截伪造/新增的未知节点） */
function assertKnownTypeExpr(t: TypeExpr): void {
  switch (t.kind) {
    case "TypeName":
    case "TypeNullable":
    case "TypeRef":
    case "TypeConstArg":
    case "TypeArray":
    case "TypeSlice":
    case "TypeDyn":
    case "TypeTuple":
    case "TypeFn":
    case "TypeResult":
      return;
    default:
      throw new Error(`gc_typeinfo: 未知 TypeExpr ${(t as { kind?: string }).kind ?? "?"}（FC-2）`);
  }
}

/** 解析数组定长字面量；非常量字面量返回 null */
function parseArrayLen(t: Extract<TypeExpr, { kind: "TypeArray" }>): number | null {
  const raw = t.lenExpr !== undefined && t.lenExpr.kind === "LiteralExpr" && t.lenExpr.litKind === "int"
    ? t.lenExpr.value
    : t.len;
  const v = intLitValue(raw);
  if (v === null) return null;
  const n = Number(v);
  return Number.isSafeInteger(n) && n >= 0 ? n : null;
}

/** 跳过常量泛型实参，取末段类型实参列表 */
function lastTypeArgs(t: TypeName): readonly TypeExpr[] {
  return (t.segArgs[t.segArgs.length - 1] ?? []).filter((a) => a.kind !== "TypeConstArg");
}

/** 结构化规范化类型键（基于 nomName 与递归结构，跳过 NON_CHILD_KEYS，绝不按 TypeExpr 对象身份建表） */
export function canonicalGcTypeKey(
  ty: TypeExpr,
  resolveType: (t: TypeExpr) => TypeExpr,
  typeParams: readonly TypeParam[] = [],
): string {
  const r = resolveType(ty);
  assertKnownTypeExpr(r);
  switch (r.kind) {
    case "TypeRef": {
      if (isStrongGc(r)) return "gc_ref(false)";
      if (isGcWeak(r)) return "<none>";
      if (r.ctor === "heap") {
        if (r.inner.kind === "TypeDyn") return `erased_heap_dyn(${nomName(r.inner.target)})`;
        if (r.inner.kind === "TypeFn") return "erased_heap_fn";
        return `heap(${canonicalGcTypeKey(r.inner, resolveType, typeParams)})`;
      }
      const p = r.params.length > 0 ? `(${r.params.join(",")})` : "";
      return `ref:${r.ctor}${p}(${canonicalGcTypeKey(r.inner, resolveType, typeParams)})`;
    }
    case "TypeNullable": {
      const inner = resolveType(r.inner);
      if (isStrongGc(inner)) return "gc_ref(true)";
      return `nullable(${canonicalGcTypeKey(inner, resolveType, typeParams)})`;
    }
    case "TypeTuple":
      return `tuple(${r.items.map((x) => canonicalGcTypeKey(x, resolveType, typeParams)).join(",")})`;
    case "TypeArray": {
      const len = parseArrayLen(r);
      return `array[${len !== null ? String(len) : r.len}](${canonicalGcTypeKey(r.elem, resolveType, typeParams)})`;
    }
    case "TypeSlice":
      return `slice(${canonicalGcTypeKey(r.elem, resolveType, typeParams)})`;
    case "TypeResult":
      return `result(${canonicalGcTypeKey(r.ok, resolveType, typeParams)})`;
    case "TypeDyn":
      return `dyn(${nomName(r.target)})`;
    case "TypeFn":
      return "fn_view";
    case "TypeConstArg":
      return `const(${r.expr.kind === "LiteralExpr" ? r.expr.value : "expr"})`;
    case "TypeName": {
      if (r.declKey === undefined && r.path.length === 1 && (r.segArgs[0]?.length ?? 0) === 0) {
        const tpIdx = typeParams.filter((p) => !p.isConst).findIndex((p) => p.name === r.path[0]);
        if (tpIdx >= 0) return `type_param(${r.path[0]}#${tpIdx})`;
      }
      const n = nomName(r);
      const args = lastTypeArgs(r);
      if (args.length === 0) return `nom(${n})`;
      return `nom(${n}<${args.map((a) => canonicalGcTypeKey(a, resolveType, typeParams)).join(",")}>)`;
    }
  }
}

/** 创建每次降级独立的 GcTypeInfo 注册表（零模块级可变状态，E37 安全） */
export function createGcTypeInfoRegistry(input: GcTypeInfoInput): GcTypeInfoRegistry {
  const typeTable: GcTypeTableEntry[] = [{ idx: 0, key: "<none>", desc: { kind: "none" } }];
  const typeIdxByKey = new Map<string, number>([["<none>", 0]]);
  const closureEnvTypeIdx = new Map<Extract<Expr, { kind: "ClosureExpr" }>, number>();
  const defaultMethodClosureEnvTypeIdx = new Map<ImplDecl, Map<Extract<Expr, { kind: "ClosureExpr" }>, number>>();
  const handlePayloadTypeIdx = new Map<Extract<Expr, { kind: "NewExpr" }>, number>();
  const allocTypeIdx = new Map<Extract<Expr, { kind: "NewExpr" }>, number>();
  const unsupportedHosts: UnsupportedGcHost[] = [];

  const predIndex: PredIndex = {
    struct: (n) => input.structs.get(n),
    enum: (n) => input.enums.get(n),
    typeAlias: (n) => input.typeAliases.get(n),
    traits: input.traits,
    resolveAssoc: input.resolveAssoc,
    hasUserDrop: input.hasUserDrop,
    typeParams: new Map(),
    boundAliasCtx: input.boundAliasCtx,
  };

  const resolveType = (t: TypeExpr, selfTy?: TypeExpr | null): TypeExpr => {
    assertKnownTypeExpr(t);
    const s = substSelfType(t, selfTy);
    const expanded = expandAliasWithMap(s, input.typeAliases);
    assertKnownTypeExpr(expanded);
    return expanded;
  };

  const scopedPredIndex = (typeParams?: readonly TypeParam[]): PredIndex =>
    typeParams !== undefined && typeParams.length > 0 ? withTypeParams(predIndex, typeParams) : predIndex;

  /** 唯一谓词入口（FC-2：绝不手写第二套递归 hasGc） */
  const mayContainStrongGc = (
    ty: TypeExpr | null,
    typeParams?: readonly TypeParam[],
    selfTy?: TypeExpr | null,
  ): PredAnswer => {
    if (ty === null) return "no";
    const r = resolveType(ty, selfTy);
    return mayContainStrongGcType(scopedPredIndex(typeParams), r);
  };

  /** 校验 TypeRef.ctor 穷尽性（FC-3：非穷尽构造器立即失败关闭） */
  const assertExhaustiveRefCtor = (r: Extract<TypeExpr, { kind: "TypeRef" }>): void => {
    switch (r.ctor) {
      case "gc":
      case "heap":
      case "shared":
      case "arena":
      case "handle":
      case "borrow":
      case "raw":
        return;
      default:
        throw new LowerUnsupportedError(
          "UNKNOWN_REF_CTOR",
          `gc_typeinfo: 非穷尽 TypeRef.ctor=${String((r as { ctor?: unknown }).ctor)}（FC-3 失败关闭）`,
          r.span,
        );
    }
  };

  /** 登记去重后的非占位描述符并返回其 typeIdx */
  const commitDesc = (key: string, desc: GcTypeDesc): number => {
    const existing = typeIdxByKey.get(key);
    if (existing !== undefined) return existing;
    const idx = typeTable.length;
    typeTable.push({ idx, key, desc });
    typeIdxByKey.set(key, idx);
    return idx;
  };

  /** 核心递归合成：按 next/03 §7 规则 1～7 将 TypeExpr 映射为 GcTypeDesc 索引 */
  const registerTypeDesc = (
    ty: TypeExpr | null,
    typeParams: readonly TypeParam[] = [],
    opts: RegisterTypeOptions = {},
  ): number => {
    if (ty === null) return 0;
    const allowStackView = opts.allowStackView ?? true;
    const selfTy = opts.selfTy ?? null;
    const r = resolveType(ty, selfTy);

    // 1) 提前拦截非穷尽 TypeRef.ctor（FC-3）与范围外宿主 FiberLocal（FC-4）
    if (r.kind === "TypeRef") {
      assertExhaustiveRefCtor(r);
    }
    if (r.kind === "TypeName") {
      // 检查器给 NullExpr 标注的空字面量哨兵类型：空指针恒不含托管引用
      if (r.declKey === undefined && r.path.length === 1 && r.path[0] === "null") {
        return 0;
      }
      if (nomName(r) === "FiberLocal") {
        throw new LowerUnsupportedError("FIBER_LOCAL_UNSUPPORTED", "FiberLocal 复合根属 v0.4（FC-4 失败关闭）", r.span);
      }
      // 先尝试具体关联投影归一；无法归一时立即按 FC-3 失败关闭
      if (isConcreteAssocProj(r)) {
        const resolved = input.resolveAssoc?.(r) ?? null;
        if (resolved === null) {
          throw new LowerUnsupportedError(
            "UNRESOLVED_ASSOC_PROJ",
            `gc_typeinfo: 未解析的具体关联类型投影 ${printType(r)}（FC-3 失败关闭）`,
            r.span,
          );
        }
        return registerTypeDesc(resolved, typeParams, opts);
      }
    }

    // 2) 非拥有视图类型（[]T / 栈 dyn / 借用 fn）：设计卡 §3.3 B（栈复合宿主透传 allowStackView；堆/白盒容器失败关闭）
    if (r.kind === "TypeSlice" || r.kind === "TypeDyn" || r.kind === "TypeFn") {
      if (allowStackView) return 0;
      throw new LowerUnsupportedError(
        "VIEW_IN_HEAP_HOST",
        `gc_typeinfo: 非拥有视图类型 ${printType(r)} 不得进入堆/容器复合宿主内部（设计卡 §3.3 B 失败关闭）`,
        r.span,
      );
    }

    // 3) 单一谓词裁决（FC-2）："no" 恒映射为 0；"yes" / "deferred" 继续合成或失败关闭
    const ans = mayContainStrongGcType(scopedPredIndex(typeParams), r);
    if (ans === "no") return 0;
    if (ans !== "yes" && ans !== "deferred") {
      throw new Error(`gc_typeinfo: mayContainStrongGcType 返回未识别答案 ${String(ans)}（FC-2）`);
    }

    const key = canonicalGcTypeKey(r, (x) => resolveType(x, selfTy), typeParams);
    const cached = typeIdxByKey.get(key);
    if (cached !== undefined) return cached;

    switch (r.kind) {
      case "TypeRef": {
        if (isStrongGc(r)) {
          return commitDesc("gc_ref(false)", { kind: "gc_ref", nullable: false });
        }
        if (r.ctor === "heap") {
          if (r.inner.kind === "TypeDyn") {
            const traitKey = nomName(r.inner.target);
            return commitDesc(`erased_heap_dyn(${traitKey})`, { kind: "erased_heap_dyn", traitKey });
          }
          if (r.inner.kind === "TypeFn") {
            return commitDesc("erased_heap_fn", { kind: "erased_heap_fn" });
          }
          const innerIdx = registerTypeDesc(r.inner, typeParams, { allowStackView: false, selfTy });
          if (innerIdx === 0) return 0;
          return commitDesc(key, { kind: "heap_box", innerIdx });
        }
        if (r.ctor === "shared") {
          return registerTypeDesc(r.inner, typeParams, { allowStackView: false, selfTy });
        }
        return 0;
      }

      case "TypeNullable": {
        const inner = resolveType(r.inner, selfTy);
        if (isStrongGc(inner)) {
          return commitDesc("gc_ref(true)", { kind: "gc_ref", nullable: true });
        }
        const innerIdx = registerTypeDesc(inner, typeParams, { allowStackView, selfTy });
        if (innerIdx === 0) return 0;
        return commitDesc(key, { kind: "nullable", innerIdx });
      }

      case "TypeResult": {
        // 错误载荷 TrivialCopy ∧ Send，永不含 gc，仅追踪 ok 侧
        const okIdx = registerTypeDesc(r.ok, typeParams, { allowStackView, selfTy });
        if (okIdx === 0) return 0;
        return commitDesc(key, { kind: "result", okIdx });
      }

      case "TypeTuple": {
        const items: { readonly index: number; readonly descIdx: number }[] = [];
        for (let i = 0; i < r.items.length; i++) {
          const descIdx = registerTypeDesc(r.items[i]!, typeParams, { allowStackView, selfTy });
          if (descIdx !== 0) items.push({ index: i, descIdx });
        }
        if (items.length === 0) return 0;
        return commitDesc(key, { kind: "tuple", items });
      }

      case "TypeArray": {
        const elemIdx = registerTypeDesc(r.elem, typeParams, { allowStackView, selfTy });
        if (elemIdx === 0) return 0;
        return commitDesc(key, { kind: "array", len: parseArrayLen(r), elemIdx });
      }

      case "TypeName": {
        // 抽象关联投影无法归约 → FC-3 失败关闭
        if (isAbstractAssocProj(r)) {
          throw new LowerUnsupportedError(
            "UNRESOLVED_ABSTRACT_PROJ",
            `gc_typeinfo: 未解析的抽象关联类型投影 ${printType(r)}（FC-3 失败关闭）`,
            r.span,
          );
        }

        // 裸泛型形参 T → { kind: "type_param", paramName, paramIdx }
        if (r.declKey === undefined && r.path.length === 1 && (r.segArgs[0]?.length ?? 0) === 0) {
          const nonConstParams = typeParams.filter((p) => !p.isConst);
          const tpIdx = nonConstParams.findIndex((p) => p.name === r.path[0]);
          if (tpIdx >= 0) {
            const paramName = r.path[0]!;
            return commitDesc(key, { kind: "type_param", paramName, paramIdx: tpIdx });
          }
        }

        const n = nomName(r);
        const args = lastTypeArgs(r);

        // 规则 5：白盒容器（switch 穷尽，FC-5）
        if (WHITE_BOX.has(n)) {
          if (n === "HashMap" || n === "LruCache") {
            const kIdx = registerTypeDesc(args[0] ?? null, typeParams, { allowStackView: false, selfTy });
            const vIdx = registerTypeDesc(args[1] ?? null, typeParams, { allowStackView: false, selfTy });
            if (kIdx === 0 && vIdx === 0) return 0;
            return commitDesc(key, makeWhiteboxDesc(n, kIdx, vIdx));
          }
          const elemIdx = registerTypeDesc(args[0] ?? null, typeParams, { allowStackView: false, selfTy });
          if (elemIdx === 0) return 0;
          return commitDesc(key, makeWhiteboxDesc(n, elemIdx));
        }

        // 结构化复合内建类型（Option / Result / SlotPut / Range / RangeInclusive）
        if (STRUCTURAL_BUILTIN.has(n)) {
          if (n === "Option") {
            const innerIdx = registerTypeDesc(args[0] ?? null, typeParams, { allowStackView, selfTy });
            if (innerIdx === 0) return 0;
            return commitDesc(key, { kind: "nullable", innerIdx });
          }
          if (n === "Result") {
            const okIdx = registerTypeDesc(args[0] ?? null, typeParams, { allowStackView, selfTy });
            if (okIdx === 0) return 0;
            return commitDesc(key, { kind: "result", okIdx });
          }
          if (n === "SlotPut") {
            const elemIdx = registerTypeDesc(args[0] ?? null, typeParams, { allowStackView, selfTy });
            if (elemIdx === 0) return 0;
            // library/builtin/slots.jni：SlotPut.Placed(isize) 无强 gc，仅 SlotPut.Full(T) 持载荷 T
            return commitDesc(key, {
              kind: "enum",
              typeKey: "SlotPut",
              variants: [{ name: "Full", payloadKind: "tuple", fields: [{ key: 0, descIdx: elemIdx }] }],
            });
          }
          if (n === "Range" || n === "RangeInclusive") {
            const elemIdx = registerTypeDesc(args[0] ?? null, typeParams, { allowStackView, selfTy });
            if (elemIdx === 0) return 0;
            return commitDesc(key, {
              kind: "struct",
              typeKey: n,
              fields: [
                { name: "start", descIdx: elemIdx },
                { name: "end", descIdx: elemIdx },
              ],
            });
          }
        }

        // 规则 3：用户 struct（预占槽防 heap? 自递归死循环；栈上仅含非拥有视图字段时退回 0 且不留空表项）
        const st = input.structs.get(n);
        if (st !== undefined) {
          const slotIdx = typeTable.length;
          typeTable.push({ idx: slotIdx, key, desc: { kind: "struct", typeKey: n, fields: [] } });
          typeIdxByKey.set(key, slotIdx);
          const fields: { readonly name: string; readonly descIdx: number }[] = [];
          const stFields = st.members.filter((m): m is FieldDecl => m.kind === "FieldDecl");
          for (const fd of stFields) {
            const ft = st.typeParams.length > 0 && args.length > 0
              ? substTypeParamsStatic(fd.type, st.typeParams, args)
              : fd.type;
            const descIdx = registerTypeDesc(ft, typeParams, { allowStackView, selfTy: null });
            if (descIdx !== 0) fields.push({ name: fd.name, descIdx });
          }
          if (fields.length === 0) {
            typeIdxByKey.delete(key);
            if (typeTable.length - 1 === slotIdx) typeTable.pop();
            return 0;
          }
          typeTable[slotIdx] = { idx: slotIdx, key, desc: { kind: "struct", typeKey: n, fields } };
          return slotIdx;
        }

        // 规则 4：用户 enum（仅列含 GcTrace 载荷的变体与字段；预占槽防自递归；栈上仅含非拥有视图载荷时退回 0）
        const en = input.enums.get(n);
        if (en !== undefined) {
          if (en.kind === "ErrorDecl") return 0;
          const slotIdx = typeTable.length;
          typeTable.push({ idx: slotIdx, key, desc: { kind: "enum", typeKey: n, variants: [] } });
          typeIdxByKey.set(key, slotIdx);
          const variants: {
            readonly name: string;
            readonly payloadKind: "tuple" | "record";
            readonly fields: readonly { readonly key: string | number; readonly descIdx: number }[];
          }[] = [];
          for (const v of en.variants) {
            if (v.tuplePayload !== null && v.tuplePayload.length > 0) {
              const fields: { readonly key: number; readonly descIdx: number }[] = [];
              for (let i = 0; i < v.tuplePayload.length; i++) {
                const pt = en.typeParams.length > 0 && args.length > 0
                  ? substTypeParamsStatic(v.tuplePayload[i]!, en.typeParams, args)
                  : v.tuplePayload[i]!;
                const descIdx = registerTypeDesc(pt, typeParams, { allowStackView, selfTy: null });
                if (descIdx !== 0) fields.push({ key: i, descIdx });
              }
              if (fields.length > 0) {
                variants.push({ name: v.name, payloadKind: "tuple", fields });
              }
            } else if (v.recordPayload !== null && v.recordPayload.length > 0) {
              const fields: { readonly key: string; readonly descIdx: number }[] = [];
              for (const f of v.recordPayload) {
                const ft = en.typeParams.length > 0 && args.length > 0
                  ? substTypeParamsStatic(f.type, en.typeParams, args)
                  : f.type;
                const descIdx = registerTypeDesc(ft, typeParams, { allowStackView, selfTy: null });
                if (descIdx !== 0) fields.push({ key: f.name, descIdx });
              }
              if (fields.length > 0) {
                variants.push({ name: v.name, payloadKind: "record", fields });
              }
            }
          }
          if (variants.length === 0) {
            typeIdxByKey.delete(key);
            if (typeTable.length - 1 === slotIdx) typeTable.pop();
            return 0;
          }
          typeTable[slotIdx] = { idx: slotIdx, key, desc: { kind: "enum", typeKey: n, variants } };
          return slotIdx;
        }

        // 未注册名义类型或无法归一的 deferred 类型 → FC-3 失败关闭（绝不静默返回 0）
        throw new LowerUnsupportedError(
          "UNREGISTERED_TYPE",
          `gc_typeinfo: 未注册或无法降级的类型 ${printType(r)}（谓词答案=${ans}，FC-3 失败关闭）`,
          r.span,
        );
      }

      case "TypeConstArg":
        return 0;
    }
  };

  /** 规则 6：合成并登记闭包环境描述符（覆盖栈闭包、heap fn、gc fn 及按 impl 展开的 trait 默认方法内闭包） */
  const registerClosureEnv = (
    closure: Extract<Expr, { kind: "ClosureExpr" }>,
    slots: readonly ClosureEnvSlotInput[],
    typeParams: readonly TypeParam[] = [],
    selfTy: TypeExpr | null = null,
    ownerImpl: ImplDecl | null = null,
    ownerPrefix?: string,
  ): number => {
    if (ownerImpl !== null) {
      const implMap = defaultMethodClosureEnvTypeIdx.get(ownerImpl);
      const existingImpl = implMap?.get(closure);
      if (existingImpl !== undefined) return existingImpl;
    } else {
      const existing = closureEnvTypeIdx.get(closure);
      if (existing !== undefined) return existing;
    }
    const descSlots: { readonly envIdx: number; readonly name: string; readonly descIdx: number }[] = [];
    for (const s of slots) {
      const descIdx = registerTypeDesc(s.type, typeParams, { allowStackView: true, selfTy });
      if (descIdx !== 0) {
        descSlots.push({ envIdx: s.envIdx, name: s.name, descIdx });
      }
    }
    const recordIdx = (idx: number): number => {
      if (ownerImpl !== null) {
        let implMap = defaultMethodClosureEnvTypeIdx.get(ownerImpl);
        if (implMap === undefined) {
          implMap = new Map();
          defaultMethodClosureEnvTypeIdx.set(ownerImpl, implMap);
        }
        implMap.set(closure, idx);
      } else {
        closureEnvTypeIdx.set(closure, idx);
      }
      return idx;
    };
    if (descSlots.length === 0) {
      return recordIdx(0);
    }
    const sp = closure.span;
    const prefix = ownerPrefix !== undefined && ownerPrefix !== "" ? `${ownerPrefix}@` : "";
    const closureId = `${prefix}closure@${sp.file}:${sp.startLine}:${sp.startCol}`;
    const key = `closure_env(${closureId}:${descSlots.map((x) => `${x.envIdx}=${x.name}@${x.descIdx}`).join(",")})`;
    const idx = commitDesc(key, { kind: "closure_env", closureId, slots: descSlots });
    return recordIdx(idx);
  };

  const recordHandlePayload = (
    expr: Extract<Expr, { kind: "NewExpr" }>,
    payloadTy: TypeExpr | null,
    typeParams: readonly TypeParam[] = [],
    selfTy: TypeExpr | null = null,
  ): number => {
    const idx = registerTypeDesc(payloadTy, typeParams, { allowStackView: false, selfTy });
    handlePayloadTypeIdx.set(expr, idx);
    return idx;
  };

  const recordAllocType = (
    expr: Extract<Expr, { kind: "NewExpr" }>,
    concreteTy: TypeExpr | null,
    typeParams: readonly TypeParam[] = [],
    selfTy: TypeExpr | null = null,
  ): number => {
    const idx = registerTypeDesc(concreteTy, typeParams, { allowStackView: false, selfTy });
    allocTypeIdx.set(expr, idx);
    return idx;
  };

  /** 扫描顶层 StaticDecl：第 4 类 @tls static 含强 gc 记录 unsupportedHosts（FC-4），遇 FiberLocal 直接抛错 */
  const scanStaticDecls = (): void => {
    for (const f of input.files) {
      for (const it of f.items) {
        if (it.kind !== "StaticDecl") continue;
        checkStaticDecl(it);
      }
    }
  };

  const checkStaticDecl = (d: StaticDecl): void => {
    const r = resolveType(d.type, null);
    if (r.kind === "TypeName" && nomName(r) === "FiberLocal") {
      throw new LowerUnsupportedError("FIBER_LOCAL_UNSUPPORTED", "FiberLocal 复合根属 v0.4（FC-4 失败关闭）", d.span);
    }
    const isTls = d.attrs.some((a) => a.name === "tls");
    if (!isTls) return;
    const ans = mayContainStrongGcType(predIndex, r);
    if (ans !== "no") {
      unsupportedHosts.push({
        hostKind: "tls_static",
        name: d.name,
        typeText: printType(d.type),
        span: d.span,
        reason: "@tls static 含强 gc 属 v0.4/D274 范围外宿主（FC-4 失败关闭）",
      });
    }
  };

  return {
    predIndex,
    typeTable,
    typeIdxByKey,
    closureEnvTypeIdx,
    defaultMethodClosureEnvTypeIdx,
    handlePayloadTypeIdx,
    allocTypeIdx,
    unsupportedHosts,
    mayContainStrongGc,
    lookupTypeIdx: (ty, typeParams = [], opts = {}) => registerTypeDesc(ty, typeParams, opts),
    registerClosureEnv,
    recordHandlePayload,
    recordAllocType,
    scanStaticDecls,
  };
}
