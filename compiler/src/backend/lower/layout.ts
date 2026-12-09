// ============================================================================
// backend/lower/layout —— C99 物理 ABI 布局引擎与 _Static_assert 生成器（C99-0）
//
// 依据：R02 §4-§7、R03 §2.2/§3.2、P-01 v2.2 §2-§3、docs/plan/2026-12-07_m0_2_3_c99_backend_plan.md §4.4/§5.1。
//
// 铁律：
//   - 严禁复制 evalLayout 公式：全部尺寸、对齐、字段重排、空位优化与结果联合公式
//     唯一复用 compiler/src/sema/type_id.ts 导出的结构化计算原语；
//   - 32 位与 64 位参数化（P ∈ {4, 8}），32 位下 align >= 8 字段强制发 _Alignas(align)；
//   - ZST 零 UB 策略：独立 ZST 发 `uint8_t _zst`，非空聚合省略 ZST 成员并保最大对齐；
//   - 零 verify/ 依赖、零 backend/js/ 依赖、零模块级可变状态（过 E37 / E43）。
// ============================================================================

import {
  lastTypeArgs,
  type TypeAliasDecl,
  type TypeExpr,
} from "../../core/ast.ts";
import {
  alignUp,
  canonicalTypeParts,
  evalArrayLen,
  evalEnumLayoutDetail,
  evalLayout,
  evalNullableLayoutDetail,
  evalResultLayoutDetail,
  evalStructLayoutDetail,
  evalTupleLayoutDetail,
  type FieldLayoutSlot,
  type NicheKind,
  type TypeQueryContext,
} from "../../sema/type_id.ts";
import { nomName } from "../../sema/type_names.ts";
import { AssocProjUnresolvedError, expandAliasWithMap } from "../../sema/type_subst.ts";
import { LowerUnsupportedError } from "./gc_typeinfo.ts";

/**
 * “指向只读 T 的指针”的唯一 C 拼写入口（D436）：一律写成 `T const*`。
 * T 本身是指针类型（如可空 `handle` 的 `void*`）时得到 `void* const*`（指向只读指针的指针），
 * 与函数声明一致；按字符串前缀拼 `const T*` 会得到 `const void**`，ISO C 下与 `void* const*` 不兼容（GCC ≥ 14 报错）。
 * `backend/lower/` 与 `backend/c99/` 不得再按字符串前缀拼 `const T*`，由 E49 T14 静态守卫。
 */
export function cConstPtr(cTypeName: string): string {
  return `${cTypeName} const*`;
}

export type CLayoutKind =
  | "scalar"
  | "ptr"
  | "slice"
  | "str"
  | "vec"
  | "bump_arena"
  | "arena_ref"
  | "arena_slice"
  | "handle"
  | "borrow_guard"
  | "gc_weak"
  | "error"
  | "dyn"
  | "fn_stack"
  | "fn_heap"
  | "fn_gc"
  | "array"
  | "tuple"
  | "struct"
  | "enum"
  | "nullable_niche"
  | "nullable_tagged"
  | "result"
  | "zst";

export interface CFieldLayout {
  readonly name: string;
  readonly cFieldName: string;
  readonly declIndex: number;
  readonly physIndex: number;
  readonly logicalOffset: number;
  readonly logicalSize: number;
  readonly align: number;
  readonly isDirectGc: boolean;
  readonly isZst: boolean;
  readonly omittedInC: boolean;
  readonly cTypeName: string;
  readonly needsAlignAttr: boolean;
}

export interface CEnumVariantLayout {
  readonly name: string;
  readonly cVariantName: string;
  readonly tagValue: number;
  readonly logicalSize: number;
  readonly align: number;
  readonly isZst: boolean;
  readonly fields: readonly CFieldLayout[];
  readonly cStructDef: string | null;
}

export interface CLayoutDesc {
  readonly key: string;
  readonly ptrBytes: 4 | 8;
  readonly kind: CLayoutKind;
  readonly cTypeName: string;
  /** 语言层逻辑尺寸（与 evalLayout 逐字节相等，空结构体为 0） */
  readonly logicalSize: number;
  /** C99 独立类型 sizeof（非 ZST 时恒等于 logicalSize；独立 ZST 为 max(1, align)） */
  readonly cSize: number;
  readonly align: number;
  readonly isZst: boolean;
  /** 32 位下需要 _Alignas(align) 防止 i686 降为 4B 对齐 */
  readonly needsAlignAttr: boolean;
  /** 是否跳过动态 memcpy（对接 rt_config.h JN_SAFE_MEMCPY） */
  readonly isZeroByteCopy: boolean;
  /** 该类型自身所需的 C typedef 声明（内建已由 jn_rt.h 提供或纯标量时为 null） */
  readonly cTypeDef: string | null;
  /** 本类型定义所依赖的前置类型键（用于拓扑排序输出 C typedef） */
  readonly deps: readonly string[];
  /** struct / tuple 的物理字段布局表 */
  readonly fields?: readonly CFieldLayout[];
  /** @repr(C) 标记 */
  readonly reprC?: boolean;
  /** array 元素布局信息 */
  readonly arrayLen?: number;
  readonly elemTypeName?: string;
  readonly elemLogicalSize?: number;
  readonly elemAlign?: number;
  /** nullable 空位策略与带外标签偏移 */
  readonly niche?: NicheKind | null;
  readonly nicheSentinel?: number;
  readonly nullableValOffset?: number;
  readonly nullableInnerCType?: string;
  readonly nullableInnerAlign?: number;
  readonly nullableInnerIsZst?: boolean;
  /** result 载荷偏移与成功类型信息 */
  readonly resultPayloadOffset?: number;
  readonly resultOkIsVoidOrZst?: boolean;
  readonly resultOkCType?: string;
  readonly resultOkAlign?: number;
  /** enum 判别式与变体布局 */
  readonly enumTagCType?: "uint8_t" | "uint16_t" | "uint32_t";
  readonly enumTagSize?: 1 | 2 | 4;
  readonly enumPayloadOffset?: number;
  readonly enumHasNonZstPayload?: boolean;
  readonly enumVariants?: readonly CEnumVariantLayout[];
}

export interface LayoutLoweringContext {
  readonly query: TypeQueryContext;
  readonly typeAliases?: ReadonlyMap<string, TypeAliasDecl>;
  readonly typeParams?: ReadonlySet<string>;
}

/** 固定标量 → C11 类型名映射 */
const SCALAR_C_TYPES: Readonly<Record<string, string>> = {
  bool: "bool",
  i8: "int8_t",
  u8: "uint8_t",
  i16: "int16_t",
  u16: "uint16_t",
  f16: "uint16_t",
  i32: "int32_t",
  u32: "uint32_t",
  f32: "float",
  char: "uint32_t",
  i64: "int64_t",
  u64: "uint64_t",
  f64: "double",
  Ordering: "uint8_t",
  FaultCode: "uint8_t",
};

const BUILTIN_ERROR_NAMES: ReadonlySet<string> = new Set([
  "AnyError",
  "BoundsError",
  "CastError",
  "StrError",
  "ArenaError",
  "HandleError",
]);

const C_RESERVED_WORDS: ReadonlySet<string> = new Set([
  "auto", "break", "case", "char", "const", "continue", "default", "do",
  "double", "else", "enum", "extern", "float", "for", "goto", "if",
  "inline", "int", "long", "register", "restrict", "return", "short",
  "signed", "sizeof", "static", "struct", "switch", "typedef", "union",
  "unsigned", "void", "volatile", "while", "_Alignas", "_Alignof",
  "_Atomic", "_Bool", "_Complex", "_Generic", "_Imaginary", "_Noreturn",
  "_Static_assert", "_Thread_local", "bool", "true", "false", "NULL",
]);

function fnv1a64Hex(input: string): string {
  let h = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  const mask = 0xffffffffffffffffn;
  for (const b of new TextEncoder().encode(input)) {
    h ^= BigInt(b);
    h = (h * prime) & mask;
  }
  return h.toString(16).padStart(16, "0");
}

/** 生成确定性、合法的 C 标识符片段 */
export function sanitizeCIdent(raw: string): string {
  const cleaned = raw.replace(/[^A-Za-z0-9_]/g, "_").replace(/^_+/, "");
  const base = cleaned === "" ? "f" : /^[0-9]/.test(cleaned) ? `f_${cleaned}` : cleaned;
  return C_RESERVED_WORDS.has(base) ? `jn_${base}` : base;
}

function layoutTypeKey(t: TypeExpr, ctx: TypeQueryContext): string {
  try {
    const { pkgModKey, canonicalKey } = canonicalTypeParts(t, ctx);
    return pkgModKey === "builtin" ? canonicalKey : `${pkgModKey}:${canonicalKey}`;
  } catch {
    // 含视图/特殊构造器时 fallback 确定性结构键
    return fallbackTypeKey(t, ctx);
  }
}

function fallbackTypeKey(t: TypeExpr, ctx: TypeQueryContext): string {
  switch (t.kind) {
    case "TypeName": {
      const args = lastTypeArgs(t);
      const n = nomName(t);
      return args.length === 0 ? n : `${n}<${args.map((a) => fallbackTypeKey(a, ctx)).join(",")}>`;
    }
    case "TypeNullable": return `opt<${fallbackTypeKey(t.inner, ctx)}>`;
    case "TypeRef": return `${t.ctor}(${t.params.join(",")})<${fallbackTypeKey(t.inner, ctx)}>`;
    case "TypeArray": {
      const len = evalArrayLen(t, ctx) ?? t.len;
      return `[${len}]${fallbackTypeKey(t.elem, ctx)}`;
    }
    case "TypeSlice": return `${t.mutable ? "mut_" : ""}slice<${fallbackTypeKey(t.elem, ctx)}>`;
    case "TypeTuple": return `tuple<${t.items.map((x) => fallbackTypeKey(x, ctx)).join(",")}>`;
    case "TypeDyn": return `${t.mode === "mut" ? "mut_" : ""}dyn<${nomName(t.target)}>`;
    case "TypeFn": return `fn<(${t.params.map((p) => fallbackTypeKey(p, ctx)).join(",")})->${fallbackTypeKey(t.ret.type, ctx)}>`;
    case "TypeResult": return `res<${fallbackTypeKey(t.ok, ctx)}>`;
    case "TypeConstArg": return `#const`;
  }
}

function makeCTypeName(prefix: string, rawKey: string): string {
  const readable = rawKey.replace(/[^A-Za-z0-9]/g, "_").replace(/_+/g, "_").replace(/^_|_$/g, "").slice(0, 24);
  const hash = fnv1a64Hex(`${prefix}|${rawKey}`);
  return `jn_${prefix}_${readable || "t"}_${hash}_t`;
}

function alignAttr(align: number): string {
  return align >= 8 ? `_Alignas(${align}) ` : "";
}

function buildCFieldLayouts(
  slots: readonly FieldLayoutSlot[],
  registry: LayoutRegistry,
  activeValueStack: Set<string>,
): { readonly fields: CFieldLayout[]; readonly deps: string[] } {
  const fields: CFieldLayout[] = [];
  const deps: string[] = [];
  const usedNames = new Set<string>();
  for (const s of slots) {
    const fDesc = registry.lowerInternal(s.type, activeValueStack, true);
    if (!s.isZst && fDesc.cTypeDef !== null && !deps.includes(fDesc.key)) {
      deps.push(fDesc.key);
    }
    let cField = sanitizeCIdent(s.name);
    if (usedNames.has(cField)) cField = `${cField}_${s.declIndex}`;
    usedNames.add(cField);
    fields.push({
      name: s.name,
      cFieldName: cField,
      declIndex: s.declIndex,
      physIndex: s.physIndex,
      logicalOffset: s.offset,
      logicalSize: s.size,
      align: s.align,
      isDirectGc: s.isDirectGc,
      isZst: s.isZst,
      omittedInC: s.isZst,
      cTypeName: fDesc.cTypeName,
      needsAlignAttr: s.align >= 8,
    });
  }
  return { fields, deps };
}

function renderCStructDef(
  cTypeName: string,
  totalAlign: number,
  fields: readonly CFieldLayout[],
): string {
  const active = fields.filter((f) => !f.omittedInC);
  if (active.length === 0) {
    const attr = totalAlign > 1 ? `_Alignas(${totalAlign}) ` : "";
    return `typedef struct { ${attr}uint8_t _zst; } ${cTypeName};`;
  }
  const maxActiveAlign = active.reduce((acc, f) => Math.max(acc, f.align), 1);
  const needsStructAlignBoost = totalAlign > maxActiveAlign;
  const lines: string[] = [`typedef struct {`];
  active.forEach((f, idx) => {
    const reqAlign = idx === 0 && needsStructAlignBoost ? Math.max(totalAlign, f.align) : f.align;
    const attr = reqAlign >= 8 || (idx === 0 && needsStructAlignBoost && reqAlign > 1) ? `_Alignas(${reqAlign}) ` : "";
    lines.push(`    ${attr}${f.cTypeName} ${f.cFieldName};`);
  });
  lines.push(`} ${cTypeName};`);
  return lines.join("\n");
}

/** 栈 dyn / mut dyn 的 2P 胖指针 CLayoutDesc 单一真值构造函数（供 layout.ts TEMP(T20) 与 c99/context.ts 共用） */
export function makeStackDynLayoutDesc(ptrBytes: 4 | 8, key: string): CLayoutDesc {
  return {
    key,
    ptrBytes,
    kind: "dyn",
    cTypeName: "jn_dyn_t",
    logicalSize: 2 * ptrBytes,
    cSize: 2 * ptrBytes,
    align: ptrBytes,
    isZst: false,
    needsAlignAttr: ptrBytes >= 8,
    isZeroByteCopy: false,
    cTypeDef: null,
    deps: [],
  };
}

/**
 * 布局注册表（按单次编译上下文显式实例化，零模块级可变状态，符合 E37）。
 * 缓存同一类型键的 CLayoutDesc 并保留依赖拓扑顺序，供 C99 代码生成与 E49 _Static_assert 直接消费。
 */
export class LayoutRegistry {
  readonly ctx: LayoutLoweringContext;
  readonly ptrBytes: 4 | 8;
  private readonly cache = new Map<string, CLayoutDesc>();
  private readonly order: string[] = [];

  constructor(ctx: LayoutLoweringContext) {
    this.ctx = ctx;
    this.ptrBytes = ctx.query.targetPtrBytes ?? 8;
  }

  /** 对外主入口：计算并缓存具体类型 T 的 C99 物理布局描述符 */
  lower(raw: TypeExpr): CLayoutDesc {
    return this.lowerInternal(raw, new Set());
  }

  /** 按依赖拓扑顺序返回所有已收集的布局描述符 */
  allInTopoOrder(): readonly CLayoutDesc[] {
    return this.order.map((k) => this.cache.get(k)!);
  }

  private resolve(raw: TypeExpr): TypeExpr {
    let cur = raw;
    if (this.ctx.typeAliases !== undefined && this.ctx.typeAliases.size > 0) {
      cur = expandAliasWithMap(cur, this.ctx.typeAliases);
    }
    if (this.ctx.query.resolveType !== undefined) {
      cur = this.ctx.query.resolveType(cur);
    }
    return cur;
  }

  private register(desc: CLayoutDesc): CLayoutDesc {
    if (!this.cache.has(desc.key)) {
      this.cache.set(desc.key, desc);
      this.order.push(desc.key);
    }
    return this.cache.get(desc.key)!;
  }

  /** 内部递归入口（携带直接值递归栈 activeValueStack 实现 FC-3 失败关闭） */
  lowerInternal(raw: TypeExpr, activeValueStack: Set<string>, inAggregate = false): CLayoutDesc {
    let t: TypeExpr;
    try {
      t = this.resolve(raw);
    } catch (err) {
      if (err instanceof AssocProjUnresolvedError) {
        throw new LowerUnsupportedError("ASSOC_PROJ_UNRESOLVED", err.message, raw.span);
      }
      throw err;
    }
    const P = this.ptrBytes;
    const tp = this.ctx.typeParams ?? new Set<string>();

    // FC-1：禁止无物理尺寸类型与常量实参
    if (t.kind === "TypeConstArg") {
      throw new LowerUnsupportedError("LAYOUT_UNRESOLVED", "常量泛型实参不是值类型，无物理布局", t.span);
    }
    if (t.kind === "TypeDyn") {
      // TEMP(T20)：聚合字段内栈 dyn 视图按 2P 胖指针 jn_dyn_t 布局（仅后端置 allowStackDynInAggregate，台账 D413）
      if (inAggregate && this.ctx.query.allowStackDynInAggregate === true) {
        const dynKey = `${P}:${layoutTypeKey(t, this.ctx.query)}`;
        const cachedDyn = this.cache.get(dynKey);
        if (cachedDyn !== undefined) return cachedDyn;
        return this.register(makeStackDynLayoutDesc(P, dynKey));
      }
      throw new LowerUnsupportedError("LAYOUT_UNRESOLVED", `裸 \`dyn\` 类型没有固定物理尺寸，请使用 \`heap dyn\` / \`gc dyn\` 或参数 fat pointer`, t.span);
    }

    const key = `${P}:${layoutTypeKey(t, this.ctx.query)}`;
    const cached = this.cache.get(key);
    if (cached !== undefined) return cached;

    switch (t.kind) {
      case "TypeSlice": {
        const elemLayout = evalLayout(t.elem, this.ctx.query, tp);
        if (elemLayout === null) {
          throw new LowerUnsupportedError("LAYOUT_UNRESOLVED", "切片元素类型无确定物理布局", t.span);
        }
        const sz = evalLayout(t, this.ctx.query, tp)!;
        const cTypeName = "jn_slice_t";
        return this.register({
          key,
          ptrBytes: P,
          kind: "slice",
          cTypeName,
          logicalSize: sz.size,
          cSize: sz.size,
          align: sz.align,
          isZst: false,
          needsAlignAttr: sz.align >= 8,
          isZeroByteCopy: false,
          cTypeDef: `typedef struct { void* data; uintptr_t meta; } ${cTypeName};`,
          deps: [],
        });
      }

      case "TypeFn": {
        const sz = evalLayout(t, this.ctx.query, tp)!;
        const cTypeName = "jn_fn_stack_t";
        return this.register({
          key,
          ptrBytes: P,
          kind: "fn_stack",
          cTypeName,
          logicalSize: sz.size,
          cSize: sz.size,
          align: sz.align,
          isZst: false,
          needsAlignAttr: sz.align >= 8,
          isZeroByteCopy: false,
          cTypeDef: `typedef struct { void* env; void* call; } ${cTypeName};`,
          deps: [],
        });
      }

      case "TypeRef": {
        const inner = this.resolve(t.inner);
        const sz = evalLayout(t, this.ctx.query, tp);
        if (sz === null) {
          throw new LowerUnsupportedError("LAYOUT_UNRESOLVED", `引用类型 \`${t.ctor}\` 内部类型无确定物理布局`, t.span);
        }
        if (t.ctor === "heap" && inner.kind === "TypeFn") {
          const cTypeName = "jn_fn_heap_t";
          return this.register({
            key,
            ptrBytes: P,
            kind: "fn_heap",
            cTypeName,
            logicalSize: sz.size,
            cSize: sz.size,
            align: sz.align,
            isZst: false,
            needsAlignAttr: sz.align >= 8,
            isZeroByteCopy: false,
            cTypeDef: `typedef struct { void* env; void* call; void (*drop_fn)(void*); } ${cTypeName};`,
            deps: [],
          });
        }
        if (t.ctor === "gc" && !t.params.includes("weak") && inner.kind === "TypeFn") {
          const cTypeName = "jn_fn_gc_t";
          return this.register({
            key,
            ptrBytes: P,
            kind: "fn_gc",
            cTypeName,
            logicalSize: sz.size,
            cSize: sz.size,
            align: sz.align,
            isZst: false,
            needsAlignAttr: sz.align >= 8,
            isZeroByteCopy: false,
            cTypeDef: `typedef struct { void* gc_env; void* call; } ${cTypeName};`,
            deps: [],
          });
        }
        if (inner.kind === "TypeDyn") {
          if (t.ctor === "arena") {
            return this.register({
              key,
              ptrBytes: P,
              kind: "arena_slice",
              cTypeName: "jn_arena_slice_ref_t",
              logicalSize: sz.size,
              cSize: sz.size,
              align: sz.align,
              isZst: false,
              needsAlignAttr: sz.align >= 8,
              isZeroByteCopy: false,
              cTypeDef: null,
              deps: [],
            });
          }
          return this.register({
            key,
            ptrBytes: P,
            kind: "dyn",
            cTypeName: "jn_dyn_t",
            logicalSize: sz.size,
            cSize: sz.size,
            align: sz.align,
            isZst: false,
            needsAlignAttr: sz.align >= 8,
            isZeroByteCopy: false,
            cTypeDef: null,
            deps: [],
          });
        }
        if (t.ctor === "arena") {
          const isSlice =
            (inner.kind === "TypeName" && inner.path.length === 1 && inner.path[0] === "str") ||
            (inner.kind === "TypeSlice" && !inner.mutable);
          return this.register({
            key,
            ptrBytes: P,
            kind: isSlice ? "arena_slice" : "arena_ref",
            cTypeName: isSlice ? "jn_arena_slice_ref_t" : "jn_arena_ref_t",
            logicalSize: sz.size,
            cSize: sz.size,
            align: sz.align,
            isZst: false,
            needsAlignAttr: sz.align >= 8,
            isZeroByteCopy: false,
            cTypeDef: null,
            deps: [],
          });
        }
        if (t.ctor === "gc" && t.params.includes("weak")) {
          return this.register({
            key,
            ptrBytes: P,
            kind: "gc_weak",
            cTypeName: "jn_gc_weak_ref_t",
            logicalSize: sz.size,
            cSize: sz.size,
            align: sz.align,
            isZst: false,
            needsAlignAttr: false,
            isZeroByteCopy: false,
            cTypeDef: null,
            deps: [],
          });
        }
        if (t.ctor === "handle") {
          return this.register({
            key,
            ptrBytes: P,
            kind: "handle",
            cTypeName: "jn_handle_t",
            logicalSize: sz.size,
            cSize: sz.size,
            align: sz.align,
            isZst: false,
            needsAlignAttr: false,
            isZeroByteCopy: false,
            cTypeDef: null,
            deps: [],
          });
        }
        if (t.ctor === "borrow") {
          return this.register({
            key,
            ptrBytes: P,
            kind: "borrow_guard",
            cTypeName: "jn_borrow_guard_t",
            logicalSize: sz.size,
            cSize: sz.size,
            align: sz.align,
            isZst: false,
            needsAlignAttr: sz.align >= 8,
            isZeroByteCopy: false,
            cTypeDef: null,
            deps: [],
          });
        }
        return this.register({
          key,
          ptrBytes: P,
          kind: "ptr",
          cTypeName: "void*",
          logicalSize: sz.size,
          cSize: sz.size,
          align: sz.align,
          isZst: false,
          needsAlignAttr: sz.align >= 8,
          isZeroByteCopy: false,
          cTypeDef: null,
          deps: [],
        });
      }

      case "TypeArray": {
        const n = evalArrayLen(t, this.ctx.query, tp);
        if (n === null || n < 0) {
          throw new LowerUnsupportedError("LAYOUT_INVALID_ARRAY_LEN", `定长数组长度无法求值或非法：\`${t.len}\``, t.span);
        }
        const elemDesc = this.lowerInternal(t.elem, activeValueStack, true);
        const sz = evalLayout(t, this.ctx.query, tp);
        if (sz === null) {
          throw new LowerUnsupportedError("LAYOUT_UNRESOLVED", "定长数组元素类型无确定物理布局", t.span);
        }
        const isZst = sz.size === 0;
        const cTypeName = makeCTypeName("arr", key);
        if (isZst) {
          const attr = sz.align > 1 ? `_Alignas(${sz.align}) ` : "";
          const cSize = Math.max(1, sz.align);
          return this.register({
            key,
            ptrBytes: P,
            kind: "zst",
            cTypeName,
            logicalSize: 0,
            cSize,
            align: sz.align,
            isZst: true,
            needsAlignAttr: sz.align >= 8,
            isZeroByteCopy: true,
            cTypeDef: `typedef struct { ${attr}uint8_t _zst; } ${cTypeName};`,
            deps: [],
            arrayLen: n,
            elemTypeName: elemDesc.cTypeName,
            elemLogicalSize: elemDesc.logicalSize,
            elemAlign: elemDesc.align,
          });
        }
        const deps = elemDesc.cTypeDef !== null ? [elemDesc.key] : [];
        const attr = alignAttr(elemDesc.align);
        return this.register({
          key,
          ptrBytes: P,
          kind: "array",
          cTypeName,
          logicalSize: sz.size,
          cSize: sz.size,
          align: sz.align,
          isZst: false,
          needsAlignAttr: sz.align >= 8,
          isZeroByteCopy: false,
          cTypeDef: `typedef struct { ${attr}${elemDesc.cTypeName} items[${n}]; } ${cTypeName};`,
          deps,
          arrayLen: n,
          elemTypeName: elemDesc.cTypeName,
          elemLogicalSize: elemDesc.logicalSize,
          elemAlign: elemDesc.align,
        });
      }

      case "TypeTuple": {
        const detail = evalTupleLayoutDetail(t.items, this.ctx.query, tp);
        if (detail === null) {
          throw new LowerUnsupportedError("LAYOUT_UNRESOLVED", "元组分量含无确定布局类型", t.span);
        }
        const { fields, deps } = buildCFieldLayouts(detail.fields, this, activeValueStack);
        const isZst = detail.size === 0;
        const cTypeName = makeCTypeName("tup", key);
        const cTypeDef = renderCStructDef(cTypeName, detail.align, fields);
        return this.register({
          key,
          ptrBytes: P,
          kind: isZst ? "zst" : "tuple",
          cTypeName,
          logicalSize: detail.size,
          cSize: isZst ? Math.max(1, detail.align) : detail.size,
          align: detail.align,
          isZst,
          needsAlignAttr: detail.align >= 8,
          isZeroByteCopy: isZst,
          cTypeDef,
          deps,
          fields,
          reprC: false,
        });
      }

      case "TypeNullable": {
        const innerResolved = this.resolve(t.inner);
        const innerDesc = this.lowerInternal(innerResolved, activeValueStack);
        const detail = evalNullableLayoutDetail(innerResolved, { size: innerDesc.logicalSize, align: innerDesc.align }, this.ctx.query);
        if (detail.niche !== null) {
          // 空位优化：与内层类型零膨胀同宽；其中 bool? 哨兵值为 2，C11 _Bool 仅允许 0/1，
          // 故改用 1 字节等价无符号整型 uint8_t（0=false, 1=true, 2=null）承载以消除 clang -O2 / UBSan UB
          const carrierCType = detail.niche === "bool_2" ? "uint8_t" : innerDesc.cTypeName;
          return this.register({
            key,
            ptrBytes: P,
            kind: "nullable_niche",
            cTypeName: carrierCType,
            logicalSize: detail.size,
            cSize: innerDesc.cSize,
            align: detail.align,
            isZst: false,
            needsAlignAttr: detail.align >= 8,
            isZeroByteCopy: false,
            cTypeDef: null,
            deps: innerDesc.cTypeDef !== null ? [innerDesc.key] : [],
            niche: detail.niche,
            nicheSentinel: detail.nicheSentinel,
            nullableInnerCType: innerDesc.cTypeName,
            nullableInnerAlign: innerDesc.align,
            nullableInnerIsZst: innerDesc.isZst,
          });
        }
        // 带外标签：{ uint8_t has_val; [T val;] }
        const cTypeName = makeCTypeName("opt", key);
        const deps = !innerDesc.isZst && innerDesc.cTypeDef !== null ? [innerDesc.key] : [];
        let cTypeDef: string;
        if (innerDesc.isZst) {
          const attr = detail.align > 1 ? `_Alignas(${detail.align}) ` : "";
          cTypeDef = `typedef struct { ${attr}uint8_t has_val; } ${cTypeName};`;
        } else {
          const attr = alignAttr(innerDesc.align);
          cTypeDef = `typedef struct { uint8_t has_val; ${attr}${innerDesc.cTypeName} val; } ${cTypeName};`;
        }
        return this.register({
          key,
          ptrBytes: P,
          kind: "nullable_tagged",
          cTypeName,
          logicalSize: detail.size,
          cSize: detail.size,
          align: detail.align,
          isZst: false,
          needsAlignAttr: detail.align >= 8,
          isZeroByteCopy: false,
          cTypeDef,
          deps,
          niche: null,
          nullableValOffset: detail.valOffset,
          nullableInnerCType: innerDesc.cTypeName,
          nullableInnerAlign: innerDesc.align,
          nullableInnerIsZst: innerDesc.isZst,
        });
      }

      case "TypeResult": {
        const okResolved = this.resolve(t.ok);
        const isVoidOk = okResolved.kind === "TypeName" && okResolved.path.length === 1 && okResolved.path[0] === "void";
        const okDesc = isVoidOk ? null : this.lowerInternal(okResolved, activeValueStack);
        const okSizeAlign = okDesc === null ? { size: 0, align: 1 } : { size: okDesc.logicalSize, align: okDesc.align };
        const detail = evalResultLayoutDetail(okSizeAlign);
        const isVoidOrZst = okDesc === null || okDesc.isZst;
        if (isVoidOrZst && detail.align === 8) {
          return this.register({
            key,
            ptrBytes: P,
            kind: "result",
            cTypeName: "jn_error_t",
            logicalSize: detail.size,
            cSize: detail.size,
            align: detail.align,
            isZst: false,
            needsAlignAttr: true,
            isZeroByteCopy: false,
            cTypeDef: null,
            deps: [],
            resultPayloadOffset: detail.payloadOffset,
            resultOkIsVoidOrZst: true,
          });
        }
        const cTypeName = makeCTypeName("res", key);
        const deps = okDesc !== null && !okDesc.isZst && okDesc.cTypeDef !== null ? [okDesc.key] : [];
        const cTypeDef = isVoidOrZst
          ? `typedef struct { _Alignas(${detail.align}) uint64_t code; _Alignas(8) int64_t err_payload; } ${cTypeName};`
          : [
              `typedef struct {`,
              `    _Alignas(8) uint64_t code;`,
              `    union {`,
              `        ${alignAttr(okDesc!.align)}${okDesc!.cTypeName} ok;`,
              `        _Alignas(8) int64_t err_payload;`,
              `    } u;`,
              `} ${cTypeName};`,
            ].join("\n");
        return this.register({
          key,
          ptrBytes: P,
          kind: "result",
          cTypeName,
          logicalSize: detail.size,
          cSize: detail.size,
          align: detail.align,
          isZst: false,
          needsAlignAttr: true,
          isZeroByteCopy: false,
          cTypeDef,
          deps,
          resultPayloadOffset: detail.payloadOffset,
          resultOkIsVoidOrZst: isVoidOrZst,
          resultOkCType: okDesc?.cTypeName,
          resultOkAlign: okDesc?.align,
        });
      }

      case "TypeName": {
        const declName = nomName(t);
        if (declName === "void" || declName === "never") {
          throw new LowerUnsupportedError("LAYOUT_UNRESOLVED", `\`${declName}\` 无物理布局`, t.span);
        }
        if (tp.has(declName)) {
          throw new LowerUnsupportedError("LAYOUT_UNRESOLVED", `未单态化类型形参 \`${declName}\` 无具体物理布局`, t.span);
        }
        if (declName === "isize" || declName === "usize") {
          const cTypeName = declName === "isize" ? (P === 4 ? "int32_t" : "int64_t") : (P === 4 ? "uint32_t" : "uint64_t");
          return this.register({
            key,
            ptrBytes: P,
            kind: "scalar",
            cTypeName,
            logicalSize: P,
            cSize: P,
            align: P,
            isZst: false,
            needsAlignAttr: P >= 8,
            isZeroByteCopy: false,
            cTypeDef: null,
            deps: [],
          });
        }
        const scalarC = SCALAR_C_TYPES[declName];
        if (scalarC !== undefined) {
          const sz = evalLayout(t, this.ctx.query, tp)!;
          return this.register({
            key,
            ptrBytes: P,
            kind: "scalar",
            cTypeName: scalarC,
            logicalSize: sz.size,
            cSize: sz.size,
            align: sz.align,
            isZst: false,
            needsAlignAttr: sz.align >= 8,
            isZeroByteCopy: false,
            cTypeDef: null,
            deps: [],
          });
        }
        if (declName === "ptr") {
          return this.register({
            key,
            ptrBytes: P,
            kind: "ptr",
            cTypeName: "void*",
            logicalSize: P,
            cSize: P,
            align: P,
            isZst: false,
            needsAlignAttr: P >= 8,
            isZeroByteCopy: false,
            cTypeDef: null,
            deps: [],
          });
        }
        if (BUILTIN_ERROR_NAMES.has(declName) || this.ctx.query.errors.has(declName)) {
          return this.register({
            key,
            ptrBytes: P,
            kind: "error",
            cTypeName: "jn_error_t",
            logicalSize: 16,
            cSize: 16,
            align: 8,
            isZst: false,
            needsAlignAttr: true,
            isZeroByteCopy: false,
            cTypeDef: null,
            deps: [],
          });
        }
        if (declName === "String" || declName === "str" || declName === "literal") {
          return this.register({
            key,
            ptrBytes: P,
            kind: "str",
            cTypeName: "jn_str_t",
            logicalSize: 2 * P,
            cSize: 2 * P,
            align: P,
            isZst: false,
            needsAlignAttr: P >= 8,
            isZeroByteCopy: false,
            cTypeDef: null,
            deps: [],
          });
        }
        if (declName === "BumpArena") {
          return this.register({
            key,
            ptrBytes: P,
            kind: "bump_arena",
            cTypeName: "jn_bump_arena_t",
            logicalSize: 8 + P,
            cSize: 8 + P,
            align: P,
            isZst: false,
            needsAlignAttr: P >= 8,
            isZeroByteCopy: false,
            cTypeDef: null,
            deps: [],
          });
        }
        if (declName === "Vec" || declName === "SlotBuf") {
          // 校验类型实参可布局
          for (const a of lastTypeArgs(t)) {
            if (evalLayout(a, this.ctx.query, tp) === null) {
              throw new LowerUnsupportedError("LAYOUT_UNRESOLVED", `\`${declName}\` 元素类型无确定物理布局`, t.span);
            }
          }
          const cTypeName = declName === "Vec" ? "jn_vec_t" : "jn_slotbuf_t";
          return this.register({
            key,
            ptrBytes: P,
            kind: "vec",
            cTypeName,
            logicalSize: 3 * P,
            cSize: 3 * P,
            align: P,
            isZst: false,
            needsAlignAttr: P >= 8,
            isZeroByteCopy: false,
            cTypeDef: `typedef struct { void* data; intptr_t len; intptr_t cap; } ${cTypeName};`,
            deps: [],
          });
        }
        if (declName === "Range" || declName === "RangeInclusive") {
          const arg0 = lastTypeArgs(t)[0];
          const elDesc = arg0 !== undefined
            ? this.lowerInternal(arg0, activeValueStack)
            : this.lowerInternal({ kind: "TypeName", path: ["isize"], segArgs: [[]], span: t.span }, activeValueStack);
          const sz = evalLayout(t, this.ctx.query, tp);
          if (sz === null) throw new LowerUnsupportedError("LAYOUT_UNRESOLVED", `\`${declName}\` 布局失败`, t.span);
          const cTypeName = makeCTypeName("range", key);
          const attr = alignAttr(elDesc.align);
          return this.register({
            key,
            ptrBytes: P,
            kind: "struct",
            cTypeName,
            logicalSize: sz.size,
            cSize: sz.size,
            align: sz.align,
            isZst: false,
            needsAlignAttr: sz.align >= 8,
            isZeroByteCopy: false,
            cTypeDef: `typedef struct { ${attr}${elDesc.cTypeName} start; ${attr}${elDesc.cTypeName} end; } ${cTypeName};`,
            deps: elDesc.cTypeDef !== null ? [elDesc.key] : [],
          });
        }
        if (declName === "SlotPut") {
          const arg0 = lastTypeArgs(t)[0];
          const elDesc = arg0 !== undefined
            ? this.lowerInternal(arg0, activeValueStack)
            : this.lowerInternal({ kind: "TypeName", path: ["isize"], segArgs: [[]], span: t.span }, activeValueStack);
          const sz = evalLayout(t, this.ctx.query, tp);
          if (sz === null) throw new LowerUnsupportedError("LAYOUT_UNRESOLVED", "SlotPut 布局失败", t.span);
          const cTypeName = makeCTypeName("slotput", key);
          const payloadAlign = Math.max(P, elDesc.align);
          const payloadOffset = alignUp(1, payloadAlign);
          const lines = [
            `typedef struct {`,
            `    uint8_t tag;`,
            `    union {`,
            `        ${alignAttr(P)}intptr_t placed;`,
            ...(elDesc.isZst ? [] : [`        ${alignAttr(elDesc.align)}${elDesc.cTypeName} full;`]),
            `    } u;`,
            `} ${cTypeName};`,
          ];
          return this.register({
            key,
            ptrBytes: P,
            kind: "enum",
            cTypeName,
            logicalSize: sz.size,
            cSize: sz.size,
            align: sz.align,
            isZst: false,
            needsAlignAttr: sz.align >= 8,
            isZeroByteCopy: false,
            cTypeDef: lines.join("\n"),
            deps: !elDesc.isZst && elDesc.cTypeDef !== null ? [elDesc.key] : [],
            enumTagCType: "uint8_t",
            enumTagSize: 1,
            enumPayloadOffset: payloadOffset,
            enumHasNonZstPayload: true,
          });
        }

        // FC-3：直接值递归检测（在进入用户 struct/enum 值成员展开前检查）
        if (activeValueStack.has(key)) {
          throw new LowerUnsupportedError("LAYOUT_CYCLIC_VALUE", `检测到非法直接值递归类型环：\`${declName}\``, t.span);
        }

        const st = this.ctx.query.structs.get(declName);
        if (st !== undefined) {
          const args = lastTypeArgs(t);
          activeValueStack.add(key);
          try {
            const detail = evalStructLayoutDetail(declName, args, this.ctx.query, tp);
            if (detail === null) {
              throw new LowerUnsupportedError("LAYOUT_UNRESOLVED", `结构体 \`${declName}\` 含未解析字段布局`, t.span);
            }
            const { fields, deps } = buildCFieldLayouts(detail.fields, this, activeValueStack);
            const isZst = detail.size === 0;
            const cTypeName = makeCTypeName("st", key);
            const cTypeDef = renderCStructDef(cTypeName, detail.align, fields);
            return this.register({
              key,
              ptrBytes: P,
              kind: isZst ? "zst" : "struct",
              cTypeName,
              logicalSize: detail.size,
              cSize: isZst ? Math.max(1, detail.align) : detail.size,
              align: detail.align,
              isZst,
              needsAlignAttr: detail.align >= 8,
              isZeroByteCopy: isZst,
              cTypeDef,
              deps,
              fields,
              reprC: detail.reprC,
            });
          } finally {
            activeValueStack.delete(key);
          }
        }

        const en = this.ctx.query.enums.get(declName);
        if (en !== undefined) {
          const args = lastTypeArgs(t);
          activeValueStack.add(key);
          try {
            const detail = evalEnumLayoutDetail(declName, args, this.ctx.query, tp);
            if (detail === null) {
              throw new LowerUnsupportedError("LAYOUT_UNRESOLVED", `枚举 \`${declName}\` 含未解析载荷布局`, t.span);
            }
            const cTypeName = makeCTypeName("en", key);
            const deps: string[] = [];
            const variantDefs: string[] = [];
            const variants: CEnumVariantLayout[] = [];
            let hasNonZstPayload = false;

            for (const v of detail.variants) {
              const cVariantName = sanitizeCIdent(v.name);
              const built = buildCFieldLayouts(v.fields, this, activeValueStack);
              for (const d of built.deps) {
                if (!deps.includes(d)) deps.push(d);
              }
              const isZst = v.size === 0;
              let cStructDef: string | null = null;
              if (!isZst) {
                hasNonZstPayload = true;
                const vTypeName = `${cTypeName}_v_${cVariantName}`;
                cStructDef = renderCStructDef(vTypeName, v.align, built.fields);
                variantDefs.push(cStructDef);
              }
              variants.push({
                name: v.name,
                cVariantName,
                tagValue: v.tagValue,
                logicalSize: v.size,
                align: v.align,
                isZst,
                fields: built.fields,
                cStructDef,
              });
            }

            let cTypeDef: string;
            if (!hasNonZstPayload) {
              const attr = detail.align > detail.tagAlign ? `_Alignas(${detail.align}) ` : "";
              cTypeDef = detail.align > detail.tagAlign
                ? `typedef struct { ${attr}${detail.tagCType} tag; } ${cTypeName};`
                : `typedef ${detail.tagCType} ${cTypeName};`;
            } else {
              const unionMembers: string[] = [];
              for (const v of variants) {
                if (v.isZst) continue;
                const vTypeName = `${cTypeName}_v_${v.cVariantName}`;
                const attr = alignAttr(v.align);
                unionMembers.push(`        ${attr}${vTypeName} ${v.cVariantName};`);
              }
              const unionAlignBoost = detail.maxPayloadAlign > detail.variants.reduce((acc, v) => (v.size > 0 ? Math.max(acc, v.align) : acc), 1);
              const tagAttr = unionAlignBoost && detail.align > detail.tagAlign ? `_Alignas(${detail.align}) ` : "";
              cTypeDef = [
                ...variantDefs,
                `typedef struct {`,
                `    ${tagAttr}${detail.tagCType} tag;`,
                `    union {`,
                ...unionMembers,
                `    } u;`,
                `} ${cTypeName};`,
              ].join("\n");
            }

            return this.register({
              key,
              ptrBytes: P,
              kind: "enum",
              cTypeName,
              logicalSize: detail.size,
              cSize: detail.size,
              align: detail.align,
              isZst: false,
              needsAlignAttr: detail.align >= 8,
              isZeroByteCopy: false,
              cTypeDef,
              deps,
              enumTagCType: detail.tagCType,
              enumTagSize: detail.tagSize,
              enumPayloadOffset: detail.payloadOffset,
              enumHasNonZstPayload: hasNonZstPayload,
              enumVariants: variants,
            });
          } finally {
            activeValueStack.delete(key);
          }
        }

        throw new LowerUnsupportedError("LAYOUT_UNRESOLVED", `无法解析类型 \`${declName}\` 的物理布局`, t.span);
      }
    }
  }
}

/** 便捷入口：一次性计算单个具体类型的 C99 布局描述符 */
export function lowerTypeLayout(raw: TypeExpr, ctx: LayoutLoweringContext): CLayoutDesc {
  return new LayoutRegistry(ctx).lower(raw);
}

export interface StaticAssertEmitOptions {
  /** 是否同时包含 runtime/c99/jn_rt.h 全部 13 个公共 ABI 结构体核验 */
  readonly includeRuntimeAbiChecks?: boolean;
  /** 是否输出最小 main() 以便直接链接运行（默认 true） */
  readonly emitMain?: boolean;
}

/**
 * 生成 C11 `_Static_assert` 布局核验源程序（供 E49 用真 Clang/GCC 在 64 位与 32 位编译校验）。
 * 覆盖：sizeof、_Alignof 与全部非 ZST 字段 offsetof，0 字节偏差即编译通过。
 */
export function emitLayoutStaticAssertUnit(
  descs: readonly CLayoutDesc[],
  ptrBytes: 4 | 8,
  opts: StaticAssertEmitOptions = {},
): string {
  const includeRt = opts.includeRuntimeAbiChecks ?? true;
  const emitMain = opts.emitMain ?? true;
  const P = ptrBytes;
  const lines: string[] = [
    `/* Auto-generated by compiler/src/backend/lower/layout.ts (C99-0 E49) */`,
    `#define JENNY_RT_ENABLE_FRAME_STACK 1`,
    `#define JENNY_RT_ENABLE_ARENA 1`,
    `#define JENNY_RT_ENABLE_HANDLE 1`,
    `#define JENNY_RT_GC_MODE 3`,
    `#include "jn_rt.h"`,
    ``,
    `_Static_assert(sizeof(void*) == ${P}, "target pointer width mismatch");`,
    ``,
  ];

  if (includeRt) {
    const vtableSz = P === 8 ? 48 : 40;
    const dictSz = P === 8 ? 80 : 56;
    const vtOff = P === 8 ? [0, 8, 16, 24, 32, 40] : [0, 8, 16, 24, 32, 36];
    const tdOff = P === 8 ? [0, 8, 16, 24, 32, 40, 48, 56, 64, 72] : [0, 8, 16, 24, 28, 32, 36, 40, 44, 48];
    lines.push(
      `/* ---- runtime/c99 headers 公共 ABI 结构体 32/64 位全量核验 ---- */`,
      `_Static_assert(sizeof(jn_vtable_hdr_t) == ${vtableSz}, "jn_vtable_hdr_t sizeof");`,
      `_Static_assert(_Alignof(jn_vtable_hdr_t) == 8, "jn_vtable_hdr_t alignof");`,
      `_Static_assert(offsetof(jn_vtable_hdr_t, type_id) == ${vtOff[0]}, "vtable.type_id");`,
      `_Static_assert(offsetof(jn_vtable_hdr_t, drop_fn) == ${vtOff[1]}, "vtable.drop_fn");`,
      `_Static_assert(offsetof(jn_vtable_hdr_t, size) == ${vtOff[2]}, "vtable.size");`,
      `_Static_assert(offsetof(jn_vtable_hdr_t, align) == ${vtOff[3]}, "vtable.align");`,
      `_Static_assert(offsetof(jn_vtable_hdr_t, trace_fn) == ${vtOff[4]}, "vtable.trace_fn");`,
      `_Static_assert(offsetof(jn_vtable_hdr_t, detach_fn) == ${vtOff[5]}, "vtable.detach_fn");`,
      ``,
      `_Static_assert(sizeof(jn_type_dict_t) == ${dictSz}, "jn_type_dict_t sizeof");`,
      `_Static_assert(_Alignof(jn_type_dict_t) == 8, "jn_type_dict_t alignof");`,
      `_Static_assert(offsetof(jn_type_dict_t, type_id) == ${tdOff[0]}, "dict.type_id");`,
      `_Static_assert(offsetof(jn_type_dict_t, size) == ${tdOff[1]}, "dict.size");`,
      `_Static_assert(offsetof(jn_type_dict_t, align) == ${tdOff[2]}, "dict.align");`,
      `_Static_assert(offsetof(jn_type_dict_t, copy_fn) == ${tdOff[3]}, "dict.copy_fn");`,
      `_Static_assert(offsetof(jn_type_dict_t, drop_fn) == ${tdOff[4]}, "dict.drop_fn");`,
      `_Static_assert(offsetof(jn_type_dict_t, retain_fn) == ${tdOff[5]}, "dict.retain_fn");`,
      `_Static_assert(offsetof(jn_type_dict_t, release_fn) == ${tdOff[6]}, "dict.release_fn");`,
      `_Static_assert(offsetof(jn_type_dict_t, trace_fn) == ${tdOff[7]}, "dict.trace_fn");`,
      `_Static_assert(offsetof(jn_type_dict_t, detach_fn) == ${tdOff[8]}, "dict.detach_fn");`,
      `_Static_assert(offsetof(jn_type_dict_t, is_direct_gc) == ${tdOff[9]}, "dict.is_direct_gc");`,
      ``,
      `_Static_assert(sizeof(jn_dyn_t) == ${2 * P}, "jn_dyn_t sizeof");`,
      `_Static_assert(_Alignof(jn_dyn_t) == ${P}, "jn_dyn_t alignof");`,
      `_Static_assert(sizeof(jn_error_t) == 16, "jn_error_t sizeof");`,
      `_Static_assert(_Alignof(jn_error_t) == 8, "jn_error_t alignof");`,
      `_Static_assert(sizeof(jn_str_t) == ${2 * P}, "jn_str_t sizeof");`,
      `_Static_assert(_Alignof(jn_str_t) == ${P}, "jn_str_t alignof");`,
      `_Static_assert(sizeof(jn_str_hdr_t) == 8, "jn_str_hdr_t sizeof");`,
      `_Static_assert(_Alignof(jn_str_hdr_t) == 8, "jn_str_hdr_t alignof");`,
      `_Static_assert(sizeof(jn_arena_ref_t) == ${8 + P}, "jn_arena_ref_t sizeof");`,
      `_Static_assert(_Alignof(jn_arena_ref_t) == ${P}, "jn_arena_ref_t alignof");`,
      `_Static_assert(sizeof(jn_arena_slice_ref_t) == ${8 + 2 * P}, "jn_arena_slice_ref_t sizeof");`,
      `_Static_assert(_Alignof(jn_arena_slice_ref_t) == ${P}, "jn_arena_slice_ref_t alignof");`,
      `_Static_assert(sizeof(jn_bump_arena_t) == ${8 + P}, "jn_bump_arena_t sizeof");`,
      `_Static_assert(_Alignof(jn_bump_arena_t) == ${P}, "jn_bump_arena_t alignof");`,
      `_Static_assert(sizeof(jn_handle_t) == 8, "jn_handle_t sizeof");`,
      `_Static_assert(_Alignof(jn_handle_t) == 4, "jn_handle_t alignof");`,
      `_Static_assert(sizeof(jn_borrow_guard_t) == ${2 * P}, "jn_borrow_guard_t sizeof");`,
      `_Static_assert(_Alignof(jn_borrow_guard_t) == ${P}, "jn_borrow_guard_t alignof");`,
      `_Static_assert(_Alignof(jn_gc_hdr_t) == 8, "jn_gc_hdr_t alignof");`,
      `_Static_assert((sizeof(jn_gc_hdr_t) % 8u) == 0u, "jn_gc_hdr_t multiple of 8");`,
      `_Static_assert(sizeof(jn_gc_weak_ref_t) == 8, "jn_gc_weak_ref_t sizeof");`,
      `_Static_assert(_Alignof(jn_gc_weak_ref_t) == 4, "jn_gc_weak_ref_t alignof");`,
      ``,
    );
  }

  // 去重输出全部所需 typedef
  const emittedTypeNames = new Set<string>();
  lines.push(`/* ---- lower/layout.ts 生成复合类型定义与逐字节校验 ---- */`);
  for (const d of descs) {
    if (d.cTypeDef !== null && !emittedTypeNames.has(d.cTypeName)) {
      emittedTypeNames.add(d.cTypeName);
      lines.push(d.cTypeDef);
      lines.push(``);
    }
  }

  for (const d of descs) {
    // 跳过裸标量 8B 类型的独立 _Alignof（i686 上裸 int64_t 的 _Alignof 在结构体外可能为 4/8，结构体内由 _Alignas(8) 保证）
    const isBare64ScalarOn32 = P === 4 && d.kind === "scalar" && d.align === 8;
    lines.push(`_Static_assert(sizeof(${d.cTypeName}) == ${d.cSize}, "sizeof(${d.cTypeName}) == ${d.cSize}");`);
    if (!isBare64ScalarOn32) {
      lines.push(`_Static_assert(_Alignof(${d.cTypeName}) == ${d.align}, "alignof(${d.cTypeName}) == ${d.align}");`);
    }
    if ((d.kind === "struct" || d.kind === "tuple") && d.fields !== undefined && !d.isZst) {
      for (const f of d.fields) {
        if (f.omittedInC) continue;
        lines.push(`_Static_assert(offsetof(${d.cTypeName}, ${f.cFieldName}) == ${f.logicalOffset}, "offsetof(${d.cTypeName}.${f.cFieldName})");`);
      }
    }
    if (d.kind === "nullable_tagged") {
      lines.push(`_Static_assert(offsetof(${d.cTypeName}, has_val) == 0, "offsetof(${d.cTypeName}.has_val)");`);
      if (d.nullableInnerIsZst !== true && d.nullableValOffset !== undefined) {
        lines.push(`_Static_assert(offsetof(${d.cTypeName}, val) == ${d.nullableValOffset}, "offsetof(${d.cTypeName}.val)");`);
      }
    }
    if (d.kind === "result" && d.cTypeDef !== null) {
      lines.push(`_Static_assert(offsetof(${d.cTypeName}, code) == 0, "offsetof(${d.cTypeName}.code)");`);
      if (d.resultOkIsVoidOrZst !== true && d.resultPayloadOffset !== undefined) {
        lines.push(`_Static_assert(offsetof(${d.cTypeName}, u) == ${d.resultPayloadOffset}, "offsetof(${d.cTypeName}.u)");`);
      }
    }
    if (d.kind === "enum" && d.enumHasNonZstPayload === true && d.enumPayloadOffset !== undefined) {
      lines.push(`_Static_assert(offsetof(${d.cTypeName}, tag) == 0, "offsetof(${d.cTypeName}.tag)");`);
      lines.push(`_Static_assert(offsetof(${d.cTypeName}, u) == ${d.enumPayloadOffset}, "offsetof(${d.cTypeName}.u)");`);
      for (const v of d.enumVariants ?? []) {
        if (v.isZst) continue;
        const vType = `${d.cTypeName}_v_${v.cVariantName}`;
        for (const f of v.fields) {
          if (f.omittedInC) continue;
          lines.push(`_Static_assert(offsetof(${vType}, ${f.cFieldName}) == ${f.logicalOffset}, "offsetof(${vType}.${f.cFieldName})");`);
        }
      }
    }
  }

  if (emitMain) {
    lines.push(``, `int main(void) { return 0; }`, ``);
  }
  return lines.join("\n");
}
