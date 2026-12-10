// ============================================================================
// backend/c99/emit_pat —— C99 模式匹配、解构、错误载荷解包与 dyn 向下转型
//
// 覆盖全部 8 类 Pattern：
//   Wildcard / Literal / Binding / Variant(enum/error/struct/dyn) / Some / Ok / Err / Tuple
// 全部生成纯 ISO C11 语句块（零 GNU 语句表达式扩展）。
// ============================================================================

import {
  lastTypeArgs,
  type EnumDecl,
  type Expr,
  type Pattern,
  type PatternVariant,
  type StructDecl,
  type TypeExpr,
  type TypeName,
} from "../../core/ast.ts";
import type { SourceSpan } from "../../frontend/span.ts";
import { sharedValueType } from "../../sema/predicates.ts";
import { nomName } from "../../sema/type_names.ts";
import { resolveStaticTypePathHead } from "../../sema/type_subst.ts";
import { sanitizeCIdent } from "../lower/index.ts";
import {
  cConstPtr,
  C99CodegenCtx,
  FAULT_CODE_MAP,
  unquoteJennyChar,
  unquoteJennyString,
  type ErrorVariantMeta,
} from "./context.ts";
import {
  emitNullableIsSomeExpr,
  emitNullableUnwrapExpr,
  ensureCloneFn,
} from "./emit_decl.ts";
import {
  bindLocalGcRoot,
  extractGcRawPtrExpr,
} from "./emit_gc.ts";
import { C99CodegenError } from "./types.ts";

export interface DeferredOwnBind {
  readonly name: string;
  readonly valExpr: string;
  readonly ty: TypeExpr;
  readonly patNode: object | null;
  readonly span: SourceSpan;
}

export interface PatBindOptions {
  /** 是否将绑定所有权移交给新变量（val 解构 / for own / mode=own 时为 true） */
  readonly owning: boolean;
  /** 若源 scrutinee 本身带有 aliveFlag 且本次模式用 own 消费了整个值，记录消费标志 */
  readonly onConsumeWhole?: () => void;
  /** 处于 match 守卫或 && 链前序合取项求值期：own 绑定先按只读借用声明，整条条件通过后再升级为拥有绑定 */
  readonly deferOwn?: boolean;
  readonly deferredOwnBinds?: DeferredOwnBind[];
  /** 不可反驳解构的外层语句 AST 节点（ValStmt / ForStmt），用于按 FnShadowPlan.localSlotByNode 绑定根槽 */
  readonly ownerStmtNode?: object | null;
}

export interface BindLocalOptions {
  /** 可反驳模式匹配标志变量：非 null 时，拥有槽初始化/retain/_alive/GC 影子槽绑定全部包裹在 if (matchVar) 内（FC-16） */
  readonly matchVar?: string | null;
  /** 对应的 AST 节点（PatternBinding / FieldPattern / ValStmt / VarStmt / ForStmt），用于按 FnShadowPlan 精确绑定根槽 */
  readonly patNode?: object | null;
  readonly span?: SourceSpan;
  readonly deferOwn?: boolean;
  readonly deferredOwnBinds?: DeferredOwnBind[];
}

/** 构造用于错误/标量比较的整数字面量解析 */
export function parseJennyIntLit(raw: string): bigint {
  const clean = raw.replace(/_/g, "").replace(/[iu](?:8|16|32|64|size)$/, "");
  if (clean.startsWith("0x") || clean.startsWith("0X")) return BigInt(clean);
  if (clean.startsWith("0b") || clean.startsWith("0B")) return BigInt(clean);
  if (clean.startsWith("0o") || clean.startsWith("0O")) return BigInt(clean);
  return BigInt(clean);
}

/** 将整数字面量格式化为对应 C 标量类型的安全常量表达式（防 i64/isize MIN 溢出警告） */
export function formatCIntConst(val: bigint, cType: string): string {
  if (cType === "int64_t") {
    if (val === -9223372036854775808n) return "INT64_MIN";
    return `((int64_t)${val.toString()}LL)`;
  }
  if (cType === "uint64_t") {
    const u = BigInt.asUintN(64, val);
    return `((uint64_t)${u.toString()}ULL)`;
  }
  if (cType === "jn_isize_t") {
    if (val === -9223372036854775808n) return "((jn_isize_t)INT64_MIN)";
    if (val === -2147483648n) return "((jn_isize_t)INT32_MIN)";
    return `((jn_isize_t)${val.toString()}LL)`;
  }
  if (cType === "jn_usize_t") {
    const u = BigInt.asUintN(64, val);
    return `((jn_usize_t)${u.toString()}ULL)`;
  }
  if (cType === "int32_t" && val === -2147483648n) return "INT32_MIN";
  if (cType === "int16_t" && val === -32768n) return "INT16_MIN";
  if (cType === "int8_t" && val === -128n) return "INT8_MIN";
  if (cType.startsWith("uint")) {
    const u = val < 0n ? 0n : val;
    return `((${cType})${u.toString()}u)`;
  }
  return `((${cType})${val.toString()})`;
}

/** 根据模式变体头解析其对应枚举声明与变体名 */
function resolveEnumVariantFromPattern(
  ctx: C99CodegenCtx,
  pat: PatternVariant,
  scrutTy: TypeExpr,
): { readonly enumDecl: EnumDecl; readonly variantName: string; readonly variantIdx: number } | null {
  if (scrutTy.kind !== "TypeName") return null;
  const enName = nomName(scrutTy);
  const en = ctx.enums.get(enName);
  if (en === undefined) return null;
  const vName = pat.type.path[pat.type.path.length - 1] ?? "";
  const idx = en.variants.findIndex((v) => v.name === vName);
  if (idx < 0) return null;
  return { enumDecl: en, variantName: vName, variantIdx: idx };
}

/** 尝试将 PatternVariant 解析为错误变体或错误族 */
function resolveErrorPattern(
  ctx: C99CodegenCtx,
  pat: PatternVariant,
  scrutTy: TypeExpr,
): { readonly kind: "variant"; readonly meta: ErrorVariantMeta } | { readonly kind: "family"; readonly codes: readonly bigint[] } | null {
  const isErrorScrut =
    scrutTy.kind === "TypeName" &&
    (nomName(scrutTy) === "AnyError" || ctx.errors.has(nomName(scrutTy)) || ctx.errorCodeSetByOwner.has(nomName(scrutTy)));
  if (!isErrorScrut) return null;

  const p = pat.type.path;
  // 形态 1：E.V 或 mod.E.V（含类型别名路径头 EA.V / mod.EA.V，关闭 D407 / 设计卡 FC-5）
  if (p.length >= 2) {
    const vName = p[p.length - 1]!;
    const ownerPath = p.slice(0, -1);
    const ownerShort = ownerPath[ownerPath.length - 1]!;
    const ownerDeclKey =
      pat.type.declKey !== undefined && (pat.type.declSegs === undefined || pat.type.declSegs === ownerPath.length)
        ? pat.type.declKey
        : undefined;
    const resolvedOwner = resolveStaticTypePathHead(
      ownerPath,
      ownerDeclKey,
      [],
      pat.type.span,
      ctx.typeAliases,
      (t) => ctx.resolveType(t),
    );
    const resolvedOwnerKey = resolvedOwner.kind === "TypeName" ? nomName(resolvedOwner) : ownerShort;
    const resolvedOwnerShort =
      resolvedOwner.kind === "TypeName" && resolvedOwner.path.length > 0
        ? resolvedOwner.path[resolvedOwner.path.length - 1]!
        : ownerShort;
    const ownerKey = pat.type.declKey !== undefined ? nomName({ ...pat.type, path: ownerPath, segArgs: pat.type.segArgs.slice(0, -1) }) : ownerShort;
    const hit =
      ctx.errorMetaByName.get(`${resolvedOwnerKey}.${vName}`) ??
      ctx.errorMetaByName.get(`${ownerKey}.${vName}`) ??
      ctx.errorMetaByName.get(`${resolvedOwnerShort}.${vName}`) ??
      ctx.errorMetaByName.get(`${ownerShort}.${vName}`);
    if (hit !== undefined) return { kind: "variant", meta: hit };
  }
  // 形态 2：单段变体名（已知 scrutTy 是具体 ErrorDecl）
  if (p.length === 1 && scrutTy.kind === "TypeName") {
    const owner = nomName(scrutTy);
    const hit = ctx.errorMetaByName.get(`${owner}.${p[0]!}`);
    if (hit !== undefined) return { kind: "variant", meta: hit };
  }
  // 形态 3：整个错误族名（如 `IoError` 或其类型别名 `EA`）
  const resolvedFam = ctx.resolveType(pat.type);
  const famKey = resolvedFam.kind === "TypeName" ? nomName(resolvedFam) : nomName(pat.type);
  const famShort =
    resolvedFam.kind === "TypeName" && resolvedFam.path.length > 0
      ? resolvedFam.path[resolvedFam.path.length - 1]!
      : (p[p.length - 1] ?? "");
  const famCodes =
    ctx.errorCodeSetByOwner.get(famKey) ??
    ctx.errorCodeSetByOwner.get(nomName(pat.type)) ??
    ctx.errorCodeSetByOwner.get(famShort);
  if (famCodes !== undefined && famCodes.length > 0) {
    return { kind: "family", codes: famCodes };
  }
  return null;
}

/** 尝试将 PatternVariant 解析为结构体解构（支持类型别名路径头 `A { v }`，关闭 D407 / 设计卡 FC-5） */
function resolveStructPattern(
  ctx: C99CodegenCtx,
  pat: PatternVariant,
  scrutTy: TypeExpr,
): StructDecl | null {
  if (scrutTy.kind !== "TypeName") return null;
  const stName = nomName(scrutTy);
  const st = ctx.structs.get(stName);
  if (st === undefined) return null;
  const resolvedPat = ctx.resolveType(pat.type);
  if (resolvedPat.kind === "TypeName") {
    const resolvedKey = nomName(resolvedPat);
    const resolvedLast = resolvedPat.path[resolvedPat.path.length - 1] ?? "";
    if (resolvedKey === stName || (resolvedPat.declKey === undefined && resolvedLast === st.name)) return st;
  }
  const patLast = pat.type.path[pat.type.path.length - 1] ?? "";
  if (patLast === st.name || nomName(pat.type) === stName) return st;
  return null;
}

/** 按 R08 §4.1 对 SharedValue 模式载荷执行 retain/clone，产出独立拥有副本 */
function emitSharedValueRetain(ctx: C99CodegenCtx, valExpr: string, ty: TypeExpr, siteLit: string): string {
  const t = ctx.substType(ty);
  if (t.kind === "TypeName" && nomName(t) === "String") {
    const tmp = ctx.nextTmp("__psret_");
    ctx.emitLine(`jn_str_t ${tmp} = ${valExpr}; __jn_str_retain(${tmp});`);
    return tmp;
  }
  if (t.kind === "TypeRef" && t.ctor === "gc" && !t.params.includes("weak")) {
    const desc = ctx.lowerLayout(t);
    const tmp = ctx.nextTmp("__pgret_");
    ctx.emitLine(`${desc.cTypeName} ${tmp} = ${valExpr};`);
    const rp = extractGcRawPtrExpr(ctx, tmp, t);
    ctx.emitLine(`if (${rp} != NULL) (void)__jn_gc_retain_reason(${rp}, JN_GOLDEN_RETAIN_COPY, ${siteLit});`);
    return tmp;
  }
  const desc = ctx.lowerLayout(t);
  const srcTmp = ctx.nextTmp("__psrc_");
  ctx.emitLine(`${desc.cTypeName} ${srcTmp} = ${valExpr};`);
  const clFn = ensureCloneFn(ctx, t);
  const tmp = ctx.nextTmp("__pcret_");
  ctx.emitLine(`${desc.cTypeName} ${tmp} = ${clFn}(&${srcTmp});`);
  return tmp;
}

/** 向当前作用域登记一个模式绑定变量并初始化（严格实现 R08 §4.1 四分流与 FC-16 matchVar 守卫） */
export function bindPatternLocal(
  ctx: C99CodegenCtx,
  name: string,
  valExpr: string,
  rawTy: TypeExpr,
  owning: boolean,
  opts?: BindLocalOptions,
): void {
  const ty = ctx.substType(rawTy);
  if (ctx.isVoidOrNever(ty)) return;
  const matchVar = opts?.matchVar ?? null;
  const patNode = opts?.patNode ?? null;
  const siteLit = opts?.span !== undefined ? ctx.siteLit(opts.span) : ctx.siteLit(ty.span);

  if (ty.kind === "TypeDyn") {
    const cName = ctx.nextTmp(`__v_${sanitizeCIdent(name)}_`);
    ctx.emitLine(`jn_dyn_t ${cName} = ${valExpr};`);
    ctx.registerLocal({
      name,
      cName,
      accessExpr: cName,
      aliveFlagExpr: null,
      ty,
      layout: null,
      passKind: "value",
      dropAction: "none",
      isBorrowBinding: true,
      scopeDepth: ctx.currentScopeDepth(),
    });
    return;
  }

  const desc = ctx.lowerLayout(ty);

  // R08 §4.3 第 4 条：match 守卫或 && 链前序合取项期间，own 绑定先按只读借用声明，整条条件通过后再升级为拥有绑定
  if (owning && opts?.deferOwn === true && opts.deferredOwnBinds !== undefined) {
    const cName = ctx.nextTmp(`__v_${sanitizeCIdent(name)}_`);
    ctx.emitLine(`${desc.cTypeName} ${cName} = ${valExpr};`);
    ctx.registerLocal({
      name,
      cName,
      accessExpr: cName,
      aliveFlagExpr: null,
      ty,
      layout: desc,
      passKind: "value",
      dropAction: "none",
      isBorrowBinding: true,
      scopeDepth: ctx.currentScopeDepth(),
    });
    opts.deferredOwnBinds.push({
      name,
      valExpr: cName,
      ty,
      patNode,
      span: opts.span ?? ty.span,
    });
    return;
  }

  const fullDropAction = ctx.classifyDrop(ty);
  const isOwnMove = owning && fullDropAction !== "none";
  // R08 §4.1：非 own 模式的 SharedValue（String / gc T / 复合 SharedValue）按 retain 产出独立拥有值，宿主保持 Alive！
  const isSharedRetain = !owning && fullDropAction !== "none" && sharedValueType(ctx.predIndex, ty) === "yes";

  if (isOwnMove || isSharedRetain) {
    const slot = ctx.allocFrameSlot(name, ty, fullDropAction);
    if (matchVar !== null) {
      ctx.emitLine(`if (${matchVar}) {`);
      ctx.activeFn!.indent += 1;
    }
    const initExpr = isSharedRetain ? emitSharedValueRetain(ctx, valExpr, ty, siteLit) : valExpr;
    ctx.emitLine(`${slot.accessExpr} = ${initExpr};`);
    ctx.emitLine(`${slot.aliveFlagExpr} = true;`);
    const gcRootRef = bindLocalGcRoot(ctx, patNode, name, slot.accessExpr, `&(${slot.accessExpr})`, ty, slot.fieldName, siteLit);
    if (matchVar !== null) {
      ctx.activeFn!.indent -= 1;
      ctx.emitLine(`}`);
    }
    ctx.registerLocal({
      name,
      cName: slot.fieldName,
      accessExpr: slot.accessExpr,
      aliveFlagExpr: slot.aliveFlagExpr,
      ty,
      layout: desc,
      passKind: "value",
      dropAction: fullDropAction,
      isBorrowBinding: false,
      scopeDepth: ctx.currentScopeDepth(),
      gcRootRef,
    });
  } else {
    const cName = ctx.nextTmp(`__v_${sanitizeCIdent(name)}_`);
    ctx.emitLine(`${desc.cTypeName} ${cName} = ${valExpr};`);
    ctx.registerLocal({
      name,
      cName,
      accessExpr: cName,
      aliveFlagExpr: null,
      ty,
      layout: desc,
      passKind: "value",
      dropAction: "none",
      isBorrowBinding: !owning,
      scopeDepth: ctx.currentScopeDepth(),
    });
  }
}

/** 将守卫 / && 链期间延迟的 own 绑定在整条条件命中后正式升级为拥有帧槽并绑定 GC 影子根 */
export function promoteDeferredOwnBinds(ctx: C99CodegenCtx, deferred: readonly DeferredOwnBind[]): void {
  for (const d of deferred) {
    bindPatternLocal(ctx, d.name, d.valExpr, d.ty, true, {
      matchVar: null,
      patNode: d.patNode,
      span: d.span,
    });
  }
}

/** 发射不可反驳模式绑定（供 `val pat = expr` 和 `for (a, b)` 使用） */
export function emitIrrefutablePatternBind(
  ctx: C99CodegenCtx,
  pat: Pattern,
  valExpr: string,
  rawTy: TypeExpr,
  owning: boolean,
  ownerStmtNode?: object | null,
): void {
  const ty = ctx.substType(rawTy);
  switch (pat.kind) {
    case "PatternWildcard":
      if (!ctx.isVoidOrNever(ty)) {
        ctx.emitLine(`(void)(${valExpr});`);
      }
      return;
    case "PatternBinding":
      bindPatternLocal(ctx, pat.name, valExpr, ty, owning || pat.mode === "own", {
        matchVar: null,
        patNode: ownerStmtNode ?? pat,
        span: pat.span,
      });
      return;
    case "PatternTuple": {
      if (ty.kind !== "TypeTuple") {
        throw new C99CodegenError("PAT_TUPLE_MISMATCH", `元组解构期望元组类型`, pat.span);
      }
      const desc = ctx.lowerLayout(ty);
      const tmp = ctx.nextTmp("__ptup_");
      ctx.emitLine(`${desc.cTypeName} ${tmp} = ${valExpr};`);
      pat.items.forEach((subPat, idx) => {
        const itTy = ty.items[idx]!;
        const cf = desc.fields?.find((f) => f.declIndex === idx);
        const subExpr = cf === undefined || cf.omittedInC
          ? `((${ctx.lowerLayout(itTy).cTypeName}){ 0u })`
          : `${tmp}.${cf.cFieldName}`;
        emitIrrefutablePatternBind(ctx, subPat, subExpr, itTy, owning, ownerStmtNode);
      });
      return;
    }
    case "PatternVariant": {
      const st = resolveStructPattern(ctx, pat, ty);
      if (st !== null && ty.kind === "TypeName" && pat.record !== null) {
        const desc = ctx.lowerLayout(ty);
        const tmp = ctx.nextTmp("__pst_");
        ctx.emitLine(`${desc.cTypeName} ${tmp} = ${valExpr};`);
        const env = new Map<string, TypeExpr>();
        const args = lastTypeArgs(ty);
        st.typeParams.forEach((tp, i) => {
          if (args[i] !== undefined) env.set(tp.name, args[i]!);
        });
        for (const fp of pat.record) {
          const declField = st.members.find((m) => m.kind === "FieldDecl" && m.name === fp.name);
          if (declField === undefined || declField.kind !== "FieldDecl") continue;
          const ft = ctx.substType(declField.type, env, ty, st.typeParams);
          const cf = desc.fields?.find((f) => f.name === fp.name);
          const fExpr = cf === undefined || cf.omittedInC
            ? `((${ctx.cTypeOf(ft)}){ 0u })`
            : `${tmp}.${cf.cFieldName}`;
          if (fp.pattern !== null) {
            emitIrrefutablePatternBind(ctx, fp.pattern, fExpr, ft, owning || fp.mode === "own", ownerStmtNode);
          } else {
            bindPatternLocal(ctx, fp.name, fExpr, ft, owning || fp.mode === "own", {
              matchVar: null,
              patNode: ownerStmtNode ?? fp,
              span: fp.span,
            });
          }
        }
        return;
      }
      throw new C99CodegenError("PAT_IRREFUTABLE_UNSUPPORTED", `不支持的不可反驳模式解构`, pat.span);
    }
    default:
      throw new C99CodegenError("PAT_IRREFUTABLE_UNSUPPORTED", `不可反驳位置出现可反驳模式：${pat.kind}`, pat.span);
  }
}

/**
 * 发射可反驳模式匹配与绑定：
 * 生成对 `matchVar`（已求值为 `bool` 初始 `true`）的逐层判定与绑定，
 * 只有在 `matchVar` 为 `true` 时才会执行绑定与内层检查。
 * 调用者负责在外部 `pushScope()` / `popScope()` 并将匹配体包裹在 `if (matchVar) { ... }` 中。
 */
export function emitPatternTestAndBind(
  ctx: C99CodegenCtx,
  pat: Pattern,
  scrutExpr: string,
  rawScrutTy: TypeExpr,
  matchVar: string,
  opts: PatBindOptions,
): void {
  const scrutTy = ctx.substType(rawScrutTy);
  switch (pat.kind) {
    case "PatternWildcard":
      return;

    case "PatternBinding": {
      const own = opts.owning || pat.mode === "own";
      if (pat.mode === "own" && opts.onConsumeWhole !== undefined) {
        opts.onConsumeWhole();
      }
      bindPatternLocal(ctx, pat.name, scrutExpr, scrutTy, own, {
        matchVar,
        patNode: pat,
        span: pat.span,
        deferOwn: opts.deferOwn,
        deferredOwnBinds: opts.deferredOwnBinds,
      });
      return;
    }

    case "PatternLiteral": {
      if (pat.litKind === "null") {
        let isSome: string;
        if (scrutTy.kind === "TypeRef" && scrutTy.ctor === "arena") {
          const aTmp = ctx.nextTmp("__panl_");
          const ad = ctx.lowerLayout(scrutTy);
          ctx.emitLine(`${ad.cTypeName} ${aTmp} = ${scrutExpr};`);
          isSome = `__jn_arena_ref_is_live(${aTmp}.idx, ${aTmp}.gen)`;
        } else if (scrutTy.kind === "TypeRef" && scrutTy.ctor === "handle") {
          const hTmp = ctx.nextTmp("__phnl_");
          const nTmp = ctx.nextTmp("__phnz_");
          const tid = Number(ctx.computeTypeId(scrutTy.inner) & 0xffffffffn);
          ctx.emitLine(`jn_handle_t ${hTmp} = ${scrutExpr}; jn_handle_t ${nTmp} = JN_HANDLE_NULL;`);
          isSome = `(!__jn_handle_eq_weak(&${hTmp}, &${nTmp}, (uint32_t)${tid}u))`;
        } else if (scrutTy.kind === "TypeRef" && scrutTy.ctor === "gc" && scrutTy.params.includes("weak")) {
          const wTmp = ctx.nextTmp("__pwnl_");
          ctx.emitLine(`jn_gc_weak_ref_t ${wTmp} = ${scrutExpr};`);
          isSome = `__jn_gc_weak_is_alive(&${wTmp}, ${ctx.siteLit(pat.span)})`;
        } else {
          const desc = ctx.lowerLayout(scrutTy);
          isSome = emitNullableIsSomeExpr(ctx, scrutExpr, desc);
        }
        ctx.emitLine(`if (${matchVar}) { ${matchVar} = !(${isSome}); }`);
        return;
      }
      // 设计卡 FC-6：对 TypeNullable 匹配非 null 字面量模式前先判非空并解包内层值
      let effExpr = scrutExpr;
      let effTy = scrutTy;
      if (scrutTy.kind === "TypeNullable") {
        const optDesc = ctx.lowerLayout(scrutTy);
        const isSome = emitNullableIsSomeExpr(ctx, scrutExpr, optDesc);
        ctx.emitLine(`if (${matchVar}) { ${matchVar} = (${isSome}); }`);
        effTy = ctx.substType(scrutTy.inner);
        const innerDesc = ctx.lowerLayout(effTy);
        const unVar = ctx.nextTmp("__plit_");
        ctx.emitLine(`${innerDesc.cTypeName} ${unVar}; memset(&${unVar}, 0, sizeof(${unVar}));`);
        ctx.emitLine(`if (${matchVar}) { ${unVar} = ${emitNullableUnwrapExpr(scrutExpr, optDesc)}; }`);
        effExpr = unVar;
      }
      if (pat.litKind === "bool") {
        const b = pat.value === "true" ? "true" : "false";
        ctx.emitLine(`if (${matchVar}) { ${matchVar} = ((${effExpr}) == ${b}); }`);
        return;
      }
      if (pat.litKind === "char") {
        const cp = unquoteJennyChar(pat.value);
        ctx.emitLine(`if (${matchVar}) { ${matchVar} = ((${effExpr}) == (uint32_t)${cp}u); }`);
        return;
      }
      if (pat.litKind === "string") {
        const s = unquoteJennyString(pat.value);
        const lit = ctx.staticStringExpr(s);
        ctx.emitLine(`if (${matchVar}) { ${matchVar} = __jn_str_eq(${effExpr}, ${lit}); }`);
        return;
      }
      if (pat.litKind === "int") {
        const desc = ctx.lowerLayout(effTy);
        const val = parseJennyIntLit(pat.value);
        const cLit = formatCIntConst(val, desc.cTypeName);
        ctx.emitLine(`if (${matchVar}) { ${matchVar} = ((${effExpr}) == ${cLit}); }`);
        return;
      }
      if (pat.litKind === "float") {
        const desc = ctx.lowerLayout(effTy);
        const clean = pat.value.replace(/_/g, "").replace(/f(?:32|64)$/, "");
        const suf = desc.cTypeName === "float" ? "f" : "";
        ctx.emitLine(`if (${matchVar}) { ${matchVar} = ((${effExpr}) == (${desc.cTypeName})${clean}${suf}); }`);
        return;
      }
      return;
    }

    case "PatternSome": {
      if (scrutTy.kind !== "TypeNullable") {
        throw new C99CodegenError("PAT_SOME_NOT_NULLABLE", `Some(...) 模式要求可空类型`, pat.span);
      }
      const desc = ctx.lowerLayout(scrutTy);
      const isSome = emitNullableIsSomeExpr(ctx, scrutExpr, desc);
      ctx.emitLine(`if (${matchVar}) { ${matchVar} = (${isSome}); }`);
      const innerTy = ctx.substType(scrutTy.inner);
      const innerDesc = ctx.lowerLayout(innerTy);
      const innerVar = ctx.nextTmp("__psome_");
      ctx.emitLine(`${innerDesc.cTypeName} ${innerVar}; memset(&${innerVar}, 0, sizeof(${innerVar}));`);
      ctx.emitLine(`if (${matchVar}) { ${innerVar} = ${emitNullableUnwrapExpr(scrutExpr, desc)}; }`);
      emitPatternTestAndBind(ctx, pat.inner, innerVar, innerTy, matchVar, opts);
      return;
    }

    case "PatternOk": {
      if (scrutTy.kind !== "TypeResult") {
        throw new C99CodegenError("PAT_OK_NOT_RESULT", `ok(...) 模式要求结果联合类型`, pat.span);
      }
      const desc = ctx.lowerLayout(scrutTy);
      ctx.emitLine(`if (${matchVar}) { ${matchVar} = ((${scrutExpr}).code == 0ULL); }`);
      const okTy = ctx.substType(scrutTy.ok);
      if (!ctx.isVoidOrNever(okTy)) {
        const okDesc = ctx.lowerLayout(okTy);
        const okVar = ctx.nextTmp("__pok_");
        ctx.emitLine(`${okDesc.cTypeName} ${okVar}; memset(&${okVar}, 0, sizeof(${okVar}));`);
        if (!desc.resultOkIsVoidOrZst) {
          ctx.emitLine(`if (${matchVar}) { ${okVar} = (${scrutExpr}).u.ok; }`);
        }
        emitPatternTestAndBind(ctx, pat.inner, okVar, okTy, matchVar, opts);
      }
      return;
    }

    case "PatternErr": {
      if (scrutTy.kind !== "TypeResult") {
        throw new C99CodegenError("PAT_ERR_NOT_RESULT", `err(...) 模式要求结果联合类型`, pat.span);
      }
      const desc = ctx.lowerLayout(scrutTy);
      ctx.emitLine(`if (${matchVar}) { ${matchVar} = ((${scrutExpr}).code != 0ULL); }`);
      const errVar = ctx.nextTmp("__perr_");
      ctx.emitLine(`jn_error_t ${errVar} = { 0ULL, 0LL };`);
      if (desc.cTypeName === "jn_error_t") {
        ctx.emitLine(`if (${matchVar}) { ${errVar} = (${scrutExpr}); }`);
      } else if (desc.resultOkIsVoidOrZst) {
        ctx.emitLine(`if (${matchVar}) { ${errVar} = (jn_error_t){ (${scrutExpr}).code, (${scrutExpr}).err_payload }; }`);
      } else {
        ctx.emitLine(`if (${matchVar}) { ${errVar} = (jn_error_t){ (${scrutExpr}).code, (${scrutExpr}).u.err_payload }; }`);
      }
      const errTy: TypeName = {
        kind: "TypeName",
        path: [scrutTy.error.kind === "ErrorSingle" ? nomName(scrutTy.error.target) : "AnyError"],
        segArgs: [[]],
        span: pat.span,
      };
      emitPatternTestAndBind(ctx, pat.inner, errVar, errTy, matchVar, opts);
      return;
    }

    case "PatternTuple": {
      if (scrutTy.kind !== "TypeTuple") {
        throw new C99CodegenError("PAT_TUPLE_MISMATCH", `元组模式要求元组类型`, pat.span);
      }
      const desc = ctx.lowerLayout(scrutTy);
      pat.items.forEach((subPat, idx) => {
        const itTy = scrutTy.items[idx]!;
        const cf = desc.fields?.find((f) => f.declIndex === idx);
        const subExpr = cf === undefined || cf.omittedInC
          ? `((${ctx.lowerLayout(itTy).cTypeName}){ 0u })`
          : `(${scrutExpr}).${cf.cFieldName}`;
        emitPatternTestAndBind(ctx, subPat, subExpr, itTy, matchVar, opts);
      });
      return;
    }

    case "PatternVariant": {
      // 1. dyn Trait / heap dyn Trait / gc dyn Trait 向下转型（`is ConcreteType(v)` 规范元组形态）
      const isDyn =
        scrutTy.kind === "TypeDyn" ||
        (scrutTy.kind === "TypeRef" &&
          (scrutTy.ctor === "heap" || (scrutTy.ctor === "gc" && !scrutTy.params.includes("weak"))) &&
          scrutTy.inner.kind === "TypeDyn");
      if (isDyn) {
        const targetTy = ctx.substType(pat.type);
        const tid = ctx.computeTypeId(targetTy);
        ctx.emitLine(
          `if (${matchVar}) { ${matchVar} = ((${scrutExpr}).vtable != NULL && ((const jn_vtable_hdr_t*)(${scrutExpr}).vtable)->type_id == 0x${tid.toString(16).padStart(16, "0")}ULL); }`,
        );
        if (pat.tuple !== null && pat.tuple.length === 1) {
          if (scrutTy.kind === "TypeRef" && (scrutTy.ctor === "gc" || scrutTy.ctor === "heap")) {
            const wrappedTy = {
              kind: "TypeRef" as const,
              ctor: scrutTy.ctor,
              params: [] as readonly string[],
              inner: targetTy,
              span: pat.span,
            } as TypeExpr;
            const pVar = ctx.nextTmp("__pdynp_");
            ctx.emitLine(`void* ${pVar} = NULL;`);
            ctx.emitLine(`if (${matchVar}) { ${pVar} = (${scrutExpr}).data_ptr; }`);
            emitPatternTestAndBind(ctx, pat.tuple[0]!, pVar, wrappedTy, matchVar, opts);
          } else {
            const cDesc = ctx.lowerLayout(targetTy);
            const vVar = ctx.nextTmp("__pdynv_");
            ctx.emitLine(`${cDesc.cTypeName} ${vVar}; memset(&${vVar}, 0, sizeof(${vVar}));`);
            if (!cDesc.isZst) {
              ctx.emitLine(`if (${matchVar}) { ${vVar} = *(${cConstPtr(cDesc.cTypeName)})(${scrutExpr}).data_ptr; }`);
            }
            emitPatternTestAndBind(ctx, pat.tuple[0]!, vVar, targetTy, matchVar, opts);
          }
        } else if (pat.record !== null && pat.record.length > 0 && targetTy.kind === "TypeName") {
          const st = ctx.structs.get(nomName(targetTy));
          if (st !== undefined) {
            const cDesc = ctx.lowerLayout(targetTy);
            const ptrVar = ctx.nextTmp("__pdyn_");
            ctx.emitLine(`${cConstPtr(cDesc.cTypeName)} ${ptrVar} = NULL;`);
            ctx.emitLine(`if (${matchVar}) { ${ptrVar} = (${cConstPtr(cDesc.cTypeName)})(${scrutExpr}).data_ptr; }`);
            const env = new Map<string, TypeExpr>();
            const args = lastTypeArgs(targetTy);
            st.typeParams.forEach((tp, i) => {
              if (args[i] !== undefined) env.set(tp.name, args[i]!);
            });
            for (const fp of pat.record) {
              const df = st.members.find((m) => m.kind === "FieldDecl" && m.name === fp.name);
              if (df === undefined || df.kind !== "FieldDecl") continue;
              const ft = ctx.substType(df.type, env, targetTy, st.typeParams);
              const cf = cDesc.fields?.find((f) => f.name === fp.name);
              const fCType = ctx.cTypeOf(ft);
              const fVar = ctx.nextTmp("__pdynf_");
              ctx.emitLine(`${fCType} ${fVar}; memset(&${fVar}, 0, sizeof(${fVar}));`);
              if (cf !== undefined && !cf.omittedInC) {
                ctx.emitLine(`if (${matchVar}) { ${fVar} = ${ptrVar}->${cf.cFieldName}; }`);
              }
              if (fp.pattern !== null) {
                emitPatternTestAndBind(ctx, fp.pattern, fVar, ft, matchVar, { owning: false });
              } else {
                bindPatternLocal(ctx, fp.name, fVar, ft, false, { matchVar, patNode: fp, span: fp.span });
              }
            }
          }
        }
        return;
      }

      // 2. 错误变体 / 错误族模式
      const errHit = resolveErrorPattern(ctx, pat, scrutTy);
      if (errHit !== null) {
        if (errHit.kind === "family") {
          const cond = errHit.codes
            .map((c) => `((${scrutExpr}).code == 0x${c.toString(16).padStart(16, "0")}ULL)`)
            .join(" || ");
          ctx.emitLine(`if (${matchVar}) { ${matchVar} = (${cond}); }`);
          return;
        }
        const meta = errHit.meta;
        ctx.emitLine(`if (${matchVar}) { ${matchVar} = ((${scrutExpr}).code == 0x${meta.code.toString(16).padStart(16, "0")}ULL); }`);
        // 解包错误变体负载
        if (pat.record !== null && pat.record.length > 0) {
          if (meta.hasNode && meta.nodeStructName !== null) {
            const np = ctx.nextTmp("__pen_");
            ctx.emitLine(`${cConstPtr(meta.nodeStructName)} ${np} = NULL;`);
            ctx.emitLine(`if (${matchVar}) { ${np} = (${cConstPtr(meta.nodeStructName)})(intptr_t)(${scrutExpr}).payload; }`);
            for (const fp of pat.record) {
              if (fp.name === meta.parentFieldName && meta.hasParent) {
                const pVar = ctx.nextTmp("__pepar_");
                ctx.emitLine(`jn_error_t ${pVar} = { 0ULL, 0LL };`);
                ctx.emitLine(`if (${matchVar} && ${np} != NULL) { ${pVar} = ${np}->parent; }`);
                const pTy: TypeName = { kind: "TypeName", path: ["AnyError"], segArgs: [[]], span: fp.span };
                if (fp.pattern !== null) emitPatternTestAndBind(ctx, fp.pattern, pVar, pTy, matchVar, { owning: false });
                else bindPatternLocal(ctx, fp.name, pVar, pTy, false, { matchVar, patNode: fp, span: fp.span });
                continue;
              }
              const sf = meta.scalarFields.find((x) => x.name === fp.name);
              if (sf !== undefined) {
                const fVar = ctx.nextTmp("__pesf_");
                ctx.emitLine(`${sf.cType} ${fVar}; memset(&${fVar}, 0, sizeof(${fVar}));`);
                ctx.emitLine(`if (${matchVar} && ${np} != NULL) { ${fVar} = ${np}->${sanitizeCIdent(sf.name)}; }`);
                if (fp.pattern !== null) emitPatternTestAndBind(ctx, fp.pattern, fVar, sf.ty, matchVar, { owning: false });
                else bindPatternLocal(ctx, fp.name, fVar, sf.ty, false, { matchVar, patNode: fp, span: fp.span });
                continue;
              }
              const stf = meta.stringFields.find((x) => x.name === fp.name);
              if (stf !== undefined) {
                const fVar = ctx.nextTmp("__pest_");
                ctx.emitLine(`jn_str_t ${fVar} = __jn_str_empty();`);
                ctx.emitLine(`if (${matchVar} && ${np} != NULL) { ${fVar} = ${np}->${sanitizeCIdent(stf.name)}; }`);
                if (fp.pattern !== null) emitPatternTestAndBind(ctx, fp.pattern, fVar, stf.ty, matchVar, { owning: false });
                else bindPatternLocal(ctx, fp.name, fVar, stf.ty, false, { matchVar, patNode: fp, span: fp.span });
                continue;
              }
            }
          } else if (meta.scalarFields.length > 0) {
            // 直存标量负载（总宽 <= 8B 按顺序位打包进 int64_t payload）
            const buf = ctx.nextTmp("__pebuf_");
            ctx.emitLine(`uint8_t ${buf}[8]; memset(${buf}, 0, 8u);`);
            ctx.emitLine(`if (${matchVar}) { int64_t __rawp = (${scrutExpr}).payload; memcpy(${buf}, &__rawp, 8u); }`);
            let byteOff = 0;
            const fieldOffsets = new Map<string, { off: number; cType: string; size: number; ty: TypeExpr }>();
            for (const sf of meta.scalarFields) {
              const sz = ctx.lowerLayout(sf.ty).logicalSize;
              fieldOffsets.set(sf.name, { off: byteOff, cType: sf.cType, size: sz, ty: sf.ty });
              byteOff += sz;
            }
            for (const fp of pat.record) {
              const info = fieldOffsets.get(fp.name);
              if (info === undefined) continue;
              const fVar = ctx.nextTmp("__pesi_");
              ctx.emitLine(`${info.cType} ${fVar}; memset(&${fVar}, 0, sizeof(${fVar}));`);
              ctx.emitLine(`if (${matchVar}) { memcpy(&${fVar}, ${buf} + ${info.off}u, (size_t)${info.size}u); }`);
              if (fp.pattern !== null) emitPatternTestAndBind(ctx, fp.pattern, fVar, info.ty, matchVar, { owning: false });
              else bindPatternLocal(ctx, fp.name, fVar, info.ty, false, { matchVar, patNode: fp, span: fp.span });
            }
          }
        } else if (pat.tuple !== null && pat.tuple.length > 0) {
          if (meta.hasNode && meta.nodeStructName !== null) {
            const np = ctx.nextTmp("__pen_");
            ctx.emitLine(`${cConstPtr(meta.nodeStructName)} ${np} = NULL;`);
            ctx.emitLine(`if (${matchVar}) { ${np} = (${cConstPtr(meta.nodeStructName)})(intptr_t)(${scrutExpr}).payload; }`);
            pat.tuple.forEach((subPat, idx) => {
              const tf = meta.tupleFields[idx];
              if (tf === undefined) return;
              const fVar = ctx.nextTmp("__petf_");
              ctx.emitLine(`${tf.cType} ${fVar}; memset(&${fVar}, 0, sizeof(${fVar}));`);
              ctx.emitLine(`if (${matchVar} && ${np} != NULL) { ${fVar} = ${np}->p${idx}; }`);
              emitPatternTestAndBind(ctx, subPat, fVar, tf.ty, matchVar, { owning: false });
            });
          } else if (meta.tupleFields.length > 0) {
            const buf = ctx.nextTmp("__pebuf_");
            ctx.emitLine(`uint8_t ${buf}[8]; memset(${buf}, 0, 8u);`);
            ctx.emitLine(`if (${matchVar}) { int64_t __rawp = (${scrutExpr}).payload; memcpy(${buf}, &__rawp, 8u); }`);
            let byteOff = 0;
            pat.tuple.forEach((subPat, idx) => {
              const tf = meta.tupleFields[idx];
              if (tf === undefined) return;
              const sz = ctx.lowerLayout(tf.ty).logicalSize;
              const fVar = ctx.nextTmp("__peti_");
              ctx.emitLine(`${tf.cType} ${fVar}; memset(&${fVar}, 0, sizeof(${fVar}));`);
              ctx.emitLine(`if (${matchVar}) { memcpy(&${fVar}, ${buf} + ${byteOff}u, (size_t)${sz}u); }`);
              byteOff += sz;
              emitPatternTestAndBind(ctx, subPat, fVar, tf.ty, matchVar, { owning: false });
            });
          }
        }
        return;
      }

      // 2.4. 内建无载荷枚举（Ordering / FaultCode）
      if (scrutTy.kind === "TypeName" && nomName(scrutTy) === "Ordering") {
        const vName = pat.type.path[pat.type.path.length - 1] ?? "";
        const tag = vName === "Less" ? 0 : vName === "Equal" ? 1 : vName === "Greater" ? 2 : -1;
        if (tag >= 0) {
          ctx.emitLine(`if (${matchVar}) { ${matchVar} = ((${scrutExpr}) == (uint8_t)${tag}u); }`);
          return;
        }
      }
      if (scrutTy.kind === "TypeName" && nomName(scrutTy) === "FaultCode") {
        const vName = pat.type.path[pat.type.path.length - 1] ?? "";
        const cMacro = FAULT_CODE_MAP[vName];
        if (cMacro !== undefined) {
          ctx.emitLine(`if (${matchVar}) { ${matchVar} = ((${scrutExpr}) == (uint8_t)${cMacro}); }`);
          return;
        }
      }

      // 2.5. 内建 SlotPut<T> 枚举变体（Placed(isize) / Full(T)）
      if (scrutTy.kind === "TypeName" && nomName(scrutTy) === "SlotPut") {
        const vName = pat.type.path[pat.type.path.length - 1] ?? "";
        const elemTy = lastTypeArgs(scrutTy)[0] ?? { kind: "TypeName", path: ["isize"], segArgs: [[]], span: pat.span };
        if (vName === "Placed") {
          ctx.emitLine(`if (${matchVar}) { ${matchVar} = ((${scrutExpr}).tag == 0u); }`);
          if (pat.tuple !== null && pat.tuple[0] !== undefined) {
            const iVar = ctx.nextTmp("__pspp_");
            const iTy: TypeName = { kind: "TypeName", path: ["isize"], segArgs: [[]], span: pat.span };
            ctx.emitLine(`jn_isize_t ${iVar} = 0;`);
            ctx.emitLine(`if (${matchVar}) { ${iVar} = (jn_isize_t)(${scrutExpr}).u.placed; }`);
            emitPatternTestAndBind(ctx, pat.tuple[0], iVar, iTy, matchVar, { owning: false });
          }
          return;
        }
        if (vName === "Full") {
          ctx.emitLine(`if (${matchVar}) { ${matchVar} = ((${scrutExpr}).tag == 1u); }`);
          if (pat.tuple !== null && pat.tuple[0] !== undefined) {
            const elemDesc = ctx.lowerLayout(elemTy);
            const fVar = ctx.nextTmp("__pspf_");
            ctx.emitLine(`${elemDesc.cTypeName} ${fVar}; memset(&${fVar}, 0, sizeof(${fVar}));`);
            if (!elemDesc.isZst) {
              ctx.emitLine(`if (${matchVar}) { ${fVar} = (${scrutExpr}).u.full; }`);
            }
            emitPatternTestAndBind(ctx, pat.tuple[0], fVar, elemTy, matchVar, opts);
          }
          return;
        }
      }

      // 3. 枚举变体模式
      const enumHit = resolveEnumVariantFromPattern(ctx, pat, scrutTy);
      if (enumHit !== null && scrutTy.kind === "TypeName") {
        const desc = ctx.lowerLayout(scrutTy);
        const vl = desc.enumVariants?.[enumHit.variantIdx];
        if (vl === undefined) {
          throw new C99CodegenError("PAT_ENUM_LAYOUT_MISSING", `缺少枚举变体布局：${enumHit.variantName}`, pat.span);
        }
        const isStructEnum = desc.enumHasNonZstPayload === true || (desc.cTypeDef !== null && desc.cTypeDef.includes("struct"));
        if (!isStructEnum) {
          ctx.emitLine(`if (${matchVar}) { ${matchVar} = ((${scrutExpr}) == (${desc.cTypeName})${vl.tagValue}u); }`);
          return;
        }
        ctx.emitLine(`if (${matchVar}) { ${matchVar} = ((${scrutExpr}).tag == ${vl.tagValue}u); }`);
        const vDecl = enumHit.enumDecl.variants[enumHit.variantIdx]!;
        const env = new Map<string, TypeExpr>();
        const args = lastTypeArgs(scrutTy);
        enumHit.enumDecl.typeParams.forEach((tp, i) => {
          if (args[i] !== undefined) env.set(tp.name, args[i]!);
        });
        if (pat.tuple !== null && vDecl.tuplePayload !== null) {
          pat.tuple.forEach((subPat, idx) => {
            const ft = ctx.substType(vDecl.tuplePayload![idx]!, env, scrutTy, enumHit.enumDecl.typeParams);
            const fCType = ctx.cTypeOf(ft);
            const cf = vl.fields.find((f) => f.declIndex === idx);
            const fVar = ctx.nextTmp("__pevt_");
            ctx.emitLine(`${fCType} ${fVar}; memset(&${fVar}, 0, sizeof(${fVar}));`);
            if (cf !== undefined && !cf.omittedInC) {
              ctx.emitLine(`if (${matchVar}) { ${fVar} = (${scrutExpr}).u.${vl.cVariantName}.${cf.cFieldName}; }`);
            }
            emitPatternTestAndBind(ctx, subPat, fVar, ft, matchVar, opts);
          });
        } else if (pat.record !== null && vDecl.recordPayload !== null) {
          for (const fp of pat.record) {
            const rf = vDecl.recordPayload.find((r) => r.name === fp.name);
            if (rf === undefined) {
              throw new C99CodegenError("PAT_FIELD_MISSING", `枚举变体 \`${vDecl.name}\` 模式引用了不存在的字段 \`${fp.name}\``, fp.span);
            }
            const ft = ctx.substType(rf.type, env, scrutTy, enumHit.enumDecl.typeParams);
            const fCType = ctx.cTypeOf(ft);
            const cf = vl.fields.find((f) => f.name === fp.name);
            const fVar = ctx.nextTmp("__pevr_");
            ctx.emitLine(`${fCType} ${fVar}; memset(&${fVar}, 0, sizeof(${fVar}));`);
            if (cf !== undefined && !cf.omittedInC) {
              ctx.emitLine(`if (${matchVar}) { ${fVar} = (${scrutExpr}).u.${vl.cVariantName}.${cf.cFieldName}; }`);
            }
            const fieldOwning = opts.owning || fp.mode === "own";
            if (fp.mode === "own" && opts.onConsumeWhole !== undefined) {
              opts.onConsumeWhole();
            }
            if (fp.pattern !== null) {
              emitPatternTestAndBind(ctx, fp.pattern, fVar, ft, matchVar, {
                owning: fieldOwning,
                onConsumeWhole: opts.onConsumeWhole,
                deferOwn: opts.deferOwn,
                deferredOwnBinds: opts.deferredOwnBinds,
              });
            } else {
              bindPatternLocal(ctx, fp.name, fVar, ft, fieldOwning, {
                matchVar,
                patNode: fp,
                span: fp.span,
                deferOwn: opts.deferOwn,
                deferredOwnBinds: opts.deferredOwnBinds,
              });
            }
          }
        }
        return;
      }

      // 4. 结构体记录解构模式
      const st = resolveStructPattern(ctx, pat, scrutTy);
      if (st !== null && scrutTy.kind === "TypeName" && pat.record !== null) {
        const desc = ctx.lowerLayout(scrutTy);
        const env = new Map<string, TypeExpr>();
        const args = lastTypeArgs(scrutTy);
        st.typeParams.forEach((tp, i) => {
          if (args[i] !== undefined) env.set(tp.name, args[i]!);
        });
        for (const fp of pat.record) {
          const df = st.members.find((m) => m.kind === "FieldDecl" && m.name === fp.name);
          if (df === undefined || df.kind !== "FieldDecl") {
            throw new C99CodegenError("PAT_FIELD_MISSING", `结构体 \`${st.name}\` 模式引用了不存在的字段 \`${fp.name}\``, fp.span);
          }
          const ft = ctx.substType(df.type, env, scrutTy, st.typeParams);
          const fCType = ctx.cTypeOf(ft);
          const cf = desc.fields?.find((f) => f.name === fp.name);
          const fVar = ctx.nextTmp("__pstr_");
          ctx.emitLine(`${fCType} ${fVar}; memset(&${fVar}, 0, sizeof(${fVar}));`);
          if (cf !== undefined && !cf.omittedInC) {
            ctx.emitLine(`if (${matchVar}) { ${fVar} = (${scrutExpr}).${cf.cFieldName}; }`);
          }
          const fieldOwning = opts.owning || fp.mode === "own";
          if (fp.mode === "own" && opts.onConsumeWhole !== undefined) {
            opts.onConsumeWhole();
          }
          if (fp.pattern !== null) {
            emitPatternTestAndBind(ctx, fp.pattern, fVar, ft, matchVar, {
              owning: fieldOwning,
              onConsumeWhole: opts.onConsumeWhole,
              deferOwn: opts.deferOwn,
              deferredOwnBinds: opts.deferredOwnBinds,
            });
          } else {
            bindPatternLocal(ctx, fp.name, fVar, ft, fieldOwning, {
              matchVar,
              patNode: fp,
              span: fp.span,
              deferOwn: opts.deferOwn,
              deferredOwnBinds: opts.deferredOwnBinds,
            });
          }
        }
        return;
      }

      throw new C99CodegenError("PAT_VARIANT_UNRESOLVED", `无法解析模式变体：${pat.type.path.join(".")}`, pat.span);
    }
  }
}

/** 快捷判断某模式是否包含 `own` 绑定（用于 match 臂消费 scrutinee 失活） */
export function patternContainsOwn(pat: Pattern): boolean {
  switch (pat.kind) {
    case "PatternWildcard":
    case "PatternLiteral":
      return false;
    case "PatternBinding":
      return pat.mode === "own";
    case "PatternSome":
    case "PatternOk":
    case "PatternErr":
      return patternContainsOwn(pat.inner);
    case "PatternTuple":
      return pat.items.some(patternContainsOwn);
    case "PatternVariant":
      if (pat.tuple !== null && pat.tuple.some(patternContainsOwn)) return true;
      if (pat.record !== null && pat.record.some((f) => f.mode === "own" || (f.pattern !== null && patternContainsOwn(f.pattern)))) return true;
      return false;
  }
}
