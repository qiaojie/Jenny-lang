// ============================================================================
// backend/lower/abi —— Jenny 内部 C99 调用约定映射与确定性符号编码器（C99-0）
//
// 依据：P-01 v2.2 §4.1、R08 §2.6、第 0 步核对补充（确认项 1/2 与共享落点必守条款）。
//
// 铁律：
//   - 形参逻辑落点唯一经 sema/param_placement.ts 计算，与 verify/borrow_cfg/types.ts:placeCanEscape 1:1；
//   - ABI 降级层遇到 unknown / deferred / 未归一投影时直接抛 LowerUnsupportedError，不翻转共享谓词；
//   - 裸 heap fn / heap? fn 按 P-01 §4.1 三项直接例外按值传参，传值宽度取 CLayoutDesc 实测尺寸；
//   - Mangler 零模块级可变状态（E37 安全），纯 ASCII [A-Za-z0-9_]，固定 jn_ 前缀，64 位 FNV-1a 防碰撞。
// ============================================================================

import type { ReturnSpec, TypeAliasDecl, TypeExpr } from "../../core/ast.ts";
import type { ParamMode } from "../../core/types.ts";
import {
  classifyTypeExprPlacement,
  type ParamPlacement,
  type PlacementStorage,
} from "../../sema/param_placement.ts";
import type { PredIndex } from "../../sema/predicates.ts";
import { nomName } from "../../sema/type_names.ts";
import { expandAliasWithMap } from "../../sema/type_subst.ts";
import { LowerUnsupportedError } from "./gc_typeinfo.ts";
import { cConstPtr, LayoutRegistry, type CLayoutDesc } from "./layout.ts";

export type CParamPassKind = "by_value" | "by_const_ptr" | "by_mut_ptr";

export interface LowerParamAbiInput {
  readonly name: string;
  readonly mode: ParamMode;
  /** 单态化后的具体形参类型 */
  readonly concreteType: TypeExpr;
  /** 原签名声明位是否为裸类型形参 / Self / 关联类型投影（泛型默认只读形参不论尺寸传 const T*） */
  readonly declaredAsTypeParamOrAssoc?: boolean;
}

export interface CParamAbi {
  readonly name: string;
  readonly mode: ParamMode;
  readonly placement: ParamPlacement;
  readonly storage: PlacementStorage;
  readonly passKind: CParamPassKind;
  /** C99 形参类型文本（如 `int64_t`, `const jn_st_..._t*`, `jn_st_..._t*`） */
  readonly cParamType: string;
  /** 底层值布局（栈 `dyn` / `mut dyn` 走 `jn_dyn_t` 2P 胖指针描述） */
  readonly valueCType: string;
  /** 实测传值宽度（来自 CLayoutDesc.logicalSize 或 2P 栈 dyn，不在本模块硬编码 1P/2P） */
  readonly passByteWidth: number;
  readonly isDirectPointerOrFatException: boolean;
  readonly isZst: boolean;
}

export interface CReturnAbi {
  readonly isVoid: boolean;
  readonly isResult: boolean;
  readonly cReturnType: string;
  readonly layout: CLayoutDesc | null;
}

export interface AbiLoweringContext {
  readonly layoutRegistry: LayoutRegistry;
  readonly predIndex: PredIndex;
  readonly typeAliases?: ReadonlyMap<string, TypeAliasDecl>;
}

function peelNullableWithAlias(raw: TypeExpr, aliases?: ReadonlyMap<string, TypeAliasDecl>): TypeExpr {
  let cur = aliases !== undefined && aliases.size > 0 ? expandAliasWithMap(raw, aliases) : raw;
  while (cur.kind === "TypeNullable") {
    cur = aliases !== undefined && aliases.size > 0 ? expandAliasWithMap(cur.inner, aliases) : cur.inner;
  }
  return cur;
}

/**
 * 判定非泛型声明位默认只读形参是否命中直接指针例外（仅真正指向堆/GC 对象的单/双字句柄）：
 *   1. 裸 `heap U` / `heap? U`（含 `heap dyn` / `heap fn`）
 *   2. 裸 `gc U` / `gc? U`（强引用，含 `gc dyn` / `gc fn`）
 * 注：经用户 Q2=A 裁定（D425），裸 `String` / `String?` 统一遵循 `caller_place` → `by_const_ptr`
 * （`const jn_str_t*`），消除 `String -> dyn Trait` 退栈悬垂（ASan stack-use-after-return，E0207-P5）。
 */
function isDirectPtrOrFatException(
  raw: TypeExpr,
  aliases: ReadonlyMap<string, TypeAliasDecl> | undefined,
): boolean {
  const peeled = peelNullableWithAlias(raw, aliases);
  if (peeled.kind === "TypeRef") {
    if (peeled.ctor === "heap") return true;
    if (peeled.ctor === "gc" && !peeled.params.includes("weak")) return true;
  }
  return false;
}

/**
 * 计算单态化后单个形参的 C99 内部 ABI 传递方式（P-01 v2.2 §4.1 + R08 §2.6）。
 */
export function lowerParamAbi(param: LowerParamAbiInput, ctx: AbiLoweringContext): CParamAbi {
  const P = ctx.layoutRegistry.ptrBytes;
  const resolved = ctx.typeAliases !== undefined && ctx.typeAliases.size > 0
    ? expandAliasWithMap(param.concreteType, ctx.typeAliases)
    : param.concreteType;
  const peeled = peelNullableWithAlias(resolved, ctx.typeAliases);

  const pl = classifyTypeExprPlacement(resolved, param.mode, {
    predIndex: ctx.predIndex,
    typeAliases: ctx.typeAliases,
    declaredAsTypeParamOrAssoc: param.declaredAsTypeParamOrAssoc,
  });

  // 必守：ABI 降级层遇到 unknown / deferred / 未归一投影时显式失败关闭（不翻转共享谓词）
  if (pl.unresolved) {
    throw new LowerUnsupportedError(
      "ABI_UNRESOLVED_TYPE",
      `形参 \`${param.name}\` 类型无法在单态化 ABI 阶段确定（storage=${pl.storage}）`,
      param.concreteType.span,
    );
  }

  // 栈 dyn / mut dyn 是 2P 借用胖指针（无独立 sizeof<dyn>()，C99 映射为 jn_dyn_t）
  const isStackDyn = peeled.kind === "TypeDyn";
  let valueCType: string;
  let valueLogicalSize: number;
  let isZst = false;
  if (isStackDyn) {
    valueCType = "jn_dyn_t";
    valueLogicalSize = 2 * P;
  } else {
    const desc = ctx.layoutRegistry.lower(resolved);
    valueCType = desc.cTypeName;
    valueLogicalSize = desc.logicalSize;
    isZst = desc.isZst;
  }

  const declaredGeneric = param.declaredAsTypeParamOrAssoc === true;
  const directException =
    !declaredGeneric &&
    param.mode === null &&
    isDirectPtrOrFatException(resolved, ctx.typeAliases);

  let passKind: CParamPassKind;
  if (pl.placement === "callee_owned") {
    // 落点三：own 形参按值移交
    passKind = "by_value";
  } else if (param.mode === "mut") {
    // 落点一：mut 形参统一传 T*
    passKind = "by_mut_ptr";
  } else if (pl.isMutDyn) {
    // 落点一例外：mut dyn Trait 的 mut 在类型内部，按 2P 胖指针按值传
    passKind = "by_value";
  } else if (pl.placement === "caller_place") {
    // 落点一默认只读：仅三项直接例外（非泛型声明位）按值传；其余非平凡聚合及泛型只读形参不论尺寸传 const T*
    passKind = directException ? "by_value" : "by_const_ptr";
  } else {
    // 落点二（callee_copy）：<= 2P 按值，> 2P 传 const T*
    passKind = valueLogicalSize <= 2 * P ? "by_value" : "by_const_ptr";
  }

  const cParamType =
    passKind === "by_mut_ptr"
      ? `${valueCType}*`
      : passKind === "by_const_ptr"
        ? cConstPtr(valueCType)
        : valueCType;

  const passByteWidth = passKind === "by_value" ? valueLogicalSize : P;

  return {
    name: param.name,
    mode: param.mode,
    placement: pl.placement,
    storage: pl.storage,
    passKind,
    cParamType,
    valueCType,
    passByteWidth,
    isDirectPointerOrFatException: directException,
    isZst,
  };
}

/**
 * 计算单态化函数返回值的 C99 内部 ABI（P-01 v2.2 §4.1 第 4 条）。
 */
export function lowerReturnAbi(ret: ReturnSpec | null, ctx: AbiLoweringContext): CReturnAbi {
  if (ret === null) {
    return { isVoid: true, isResult: false, cReturnType: "void", layout: null };
  }
  const resolved = ctx.typeAliases !== undefined && ctx.typeAliases.size > 0
    ? expandAliasWithMap(ret.type, ctx.typeAliases)
    : ret.type;
  if (ret.error !== null) {
    const resTy: TypeExpr = { kind: "TypeResult", ok: resolved, error: ret.error, span: ret.span };
    const layout = ctx.layoutRegistry.lower(resTy);
    return { isVoid: false, isResult: true, cReturnType: layout.cTypeName, layout };
  }
  if (resolved.kind === "TypeName" && resolved.path.length === 1 && (resolved.path[0] === "void" || resolved.path[0] === "never")) {
    return { isVoid: true, isResult: false, cReturnType: "void", layout: null };
  }
  // 栈 dyn / mut dyn 返回值按 2P 借用胖指针 jn_dyn_t 传递（与 lowerParamAbi 对称，不触发顶层 LayoutRegistry.lower(TypeDyn)）
  if (resolved.kind === "TypeDyn") {
    return { isVoid: false, isResult: false, cReturnType: "jn_dyn_t", layout: null };
  }
  const layout = ctx.layoutRegistry.lower(resolved);
  return { isVoid: false, isResult: false, cReturnType: layout.cTypeName, layout };
}

// ---------------------------------------------------------------------------
// 确定性 C99 符号名编码器（Mangler）
// ---------------------------------------------------------------------------

export type MangleDeclKind =
  | "fn"
  | "method"
  | "trait_method"
  | "thunk"
  | "struct"
  | "enum"
  | "vtable"
  | "type_dict"
  | "drop"
  | "trace"
  | "detach"
  | "derived"
  | "static"
  | "const"
  | "error_var";

const KIND_TAG: Readonly<Record<MangleDeclKind, string>> = {
  fn: "fn",
  method: "m",
  trait_method: "tm",
  thunk: "tk",
  struct: "st",
  enum: "en",
  vtable: "vt",
  type_dict: "td",
  drop: "dp",
  trace: "tr",
  detach: "dt",
  derived: "dv",
  static: "g",
  const: "c",
  error_var: "ev",
};

export interface MangleRequest {
  readonly pkgModKey: string;
  readonly declKind: MangleDeclKind;
  readonly name: string;
  readonly monoTypeArgs?: readonly string[];
  readonly ownerTypeKey?: string;
  readonly traitKey?: string;
  readonly implId?: string;
}

const VALID_C_IDENT_RE = /^jn_[A-Za-z0-9_]+$/;

function fnv1a64(s: string): string {
  let h = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  const mask = 0xffffffffffffffffn;
  for (const b of new TextEncoder().encode(s)) {
    h ^= BigInt(b);
    h = (h * prime) & mask;
  }
  return h.toString(16).padStart(16, "0");
}

function buildCanonicalProto(req: MangleRequest): string {
  const args = (req.monoTypeArgs ?? []).join(",");
  return [
    req.declKind,
    req.pkgModKey,
    req.ownerTypeKey ?? "",
    req.traitKey ?? "",
    req.implId ?? "",
    req.name,
    `<${args}>`,
  ].join("\x1f");
}

function readableAsciiSlug(name: string, maxLen = 28): string {
  let out = "";
  for (const ch of name) {
    if (/[A-Za-z0-9]/.test(ch)) {
      out += ch;
    } else if (ch === "_" || ch === "." || ch === "-") {
      if (!out.endsWith("_")) out += "_";
    } else {
      // Unicode 字符转短 uHEX，避免整串退化成空串
      const cp = ch.codePointAt(0)!.toString(16);
      out += `u${cp}_`;
    }
    if (out.length >= maxLen) break;
  }
  const trimmed = out.slice(0, maxLen).replace(/^_+|_+$/g, "");
  return trimmed === "" ? "sym" : trimmed;
}

/**
 * 确定性 C99 符号名编码器（纯函数，零模块级状态）：
 * - 全 ASCII `[A-Za-z0-9_]`，固定 `jn_<kind>_` 前缀（彻底避开全部 C99 关键字与 `__`/`_[A-Z]` 保留空间）；
 * - 末尾附 16 位十六进制 64 位 FNV-1a 全量指纹，确保任意 Unicode 名称与深层嵌套泛型实参碰撞率为 0。
 */
export function mangleSymbol(req: MangleRequest): string {
  const tag = KIND_TAG[req.declKind];
  const proto = buildCanonicalProto(req);
  const slug = readableAsciiSlug(req.name);
  const hash = fnv1a64(proto);
  const ident = `jn_${tag}_${slug}_${hash}`;
  if (!VALID_C_IDENT_RE.test(ident)) {
    throw new LowerUnsupportedError("MANGLE_INVALID_IDENT", `符号编码产生非法 C 标识符：\`${ident}\``);
  }
  return ident;
}

export interface MangleTable {
  readonly mangle: (req: MangleRequest) => string;
  readonly entries: () => ReadonlyMap<string, string>;
  /** 仅用于测试碰撞失败关闭路径：手动注入预占符号 */
  readonly registerRawForTest: (ident: string, proto: string) => void;
}

/**
 * 会话级符号编码与碰撞失败关闭表（每编译单元显式实例化，零模块级可变状态）。
 */
export function createMangleTable(): MangleTable {
  const seen = new Map<string, string>();
  return {
    mangle(req: MangleRequest): string {
      const proto = buildCanonicalProto(req);
      const ident = mangleSymbol(req);
      const prev = seen.get(ident);
      if (prev !== undefined && prev !== proto) {
        throw new LowerUnsupportedError(
          "MANGLE_COLLISION",
          `C99 符号名碰撞：\`${ident}\` 同时命中两不同原型`,
        );
      }
      seen.set(ident, proto);
      return ident;
    },
    entries(): ReadonlyMap<string, string> {
      return seen;
    },
    registerRawForTest(ident: string, proto: string): void {
      seen.set(ident, proto);
    },
  };
}
