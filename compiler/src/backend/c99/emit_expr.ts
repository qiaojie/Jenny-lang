// ============================================================================
// backend/c99/emit_expr —— C99 表达式、隐式转换、调用分派、闭包与构造事务代码生成
//
// 覆盖：全部 29 类 Core Expr、8 类 Coercion、6 类调用路径、ConstructTxnPlan 回滚、
//       零 UB 溢出检查、右值物化、栈/堆闭包与临时值帧槽零泄漏托管。
// 约束：零模块级可变状态（E37 安全）；严守 E43 规则 7；纯 ISO C11。
// ============================================================================

import {
  lastTypeArgs,
  parseTupleFieldIndex,
  type ArrayLitExpr,
  type BinaryExpr,
  type CallArg,
  type CallExpr,
  type CastExpr,
  type CatchExpr,
  type ClosureExpr,
  type Coercion,
  type ConstructExpr,
  type EnumDecl,
  type Expr,
  type FieldExpr,
  type FnDecl,
  type IdentExpr,
  type IfExpr,
  type IndexExpr,
  type MatchExpr,
  type NewExpr,
  type OptChainExpr,
  type PropagateExpr,
  type StructDecl,
  type TupleExpr,
  type TypeExpr,
  type TypeName,
  type TypeQueryExpr,
  type UnaryExpr,
} from "../../core/ast.ts";
import type { SourceSpan } from "../../frontend/span.ts";
import { collectUserTraitSupertraits } from "../../sema/bound_alias.ts";
import { nomName, unameOfKey } from "../../sema/type_names.ts";
import {
  lowerParamAbi,
  lowerReturnAbi,
  sanitizeCIdent,
  type CLayoutDesc,
  type CParamAbi,
  type MonoFnInst,
  type MonoVTableInst,
} from "../lower/index.ts";
import {
  C99CodegenCtx,
  cStringLiteral,
  FAULT_CODE_MAP,
  unquoteJennyChar,
  unquoteJennyString,
  type C99ParamInfo,
  type ClosureRecord,
  type ErrorVariantMeta,
} from "./context.ts";
import {
  ensureSlotBufHelperPrefix,
  ensureVecHelperPrefix,
  intBitWidth,
  isFloatTypeName,
  isIntTypeName,
  isSignedIntName,
  isUnsignedIntName,
  tryEmitBuiltinFreeCall,
  tryEmitBuiltinInstanceCall,
  tryEmitBuiltinStaticCall,
  type BuiltinCallArg,
} from "./emit_builtin.ts";
import {
  emitNullableIsSomeExpr,
  emitNullableNullExpr,
  emitNullableUnwrapExpr,
  emitNullableWrapExpr,
  emitResultErrExpr,
  emitResultExtractErrExpr,
  emitResultExtractOkExpr,
  emitResultIsOkExpr,
  emitResultOkExpr,
  ensureCloneFn,
  ensureDefaultFn,
  ensureDropFn,
  ensureEqFn,
  ensureOrdFn,
  lookupErrorVariantMeta,
  traitVTableStructName,
} from "./emit_decl.ts";
import {
  emitPatternTestAndBind,
  formatCIntConst,
  parseJennyIntLit,
  patternContainsOwn,
} from "./emit_pat.ts";
import {
  emitBlock,
  emitClosureBodyDef,
  emitDivergeJump,
  emitScopeExitDrops,
  emitTempDropsSince,
} from "./emit_stmt.ts";
import { C99CodegenError, C99UnsupportedError } from "./types.ts";

/** 表达式求值产物（携带临时帧槽与可寻址/源绑定元数据，保证零泄漏） */
export interface EmittedVal {
  readonly expr: string;
  readonly ty: TypeExpr;
  /** 若该值当前托管在临时帧槽中，记录其 aliveFlagExpr */
  readonly tempAliveFlag: string | null;
  /** 若该值对应可寻址内存位，记录指针表达式 */
  readonly addrExpr: string | null;
  /** 若该值直接来自某个具名拥有所有权的局部绑定，记录其 aliveFlagExpr */
  readonly sourceLocalAliveFlag: string | null;
}

const VOID_TY: TypeName = {
  kind: "TypeName",
  path: ["void"],
  segArgs: [[]],
  span: { file: "<builtin>", startLine: 0, startCol: 0, endLine: 0, endCol: 0 },
};

export function makeVoidVal(): EmittedVal {
  return { expr: "/*void*/0", ty: VOID_TY, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
}

/** 将新产生的值托管到临时帧槽（仅当需要析构时），以防后续子式故障或被丢弃时泄漏 */
export function ownTempVal(ctx: C99CodegenCtx, expr: string, rawTy: TypeExpr, hint = "tmp"): EmittedVal {
  const ty = ctx.substType(rawTy);
  if (ctx.isVoidOrNever(ty)) return makeVoidVal();
  const dropAct = ctx.classifyDrop(ty);
  if (dropAct !== "none") {
    const slot = ctx.allocFrameSlot(hint, ty, dropAct, true);
    ctx.emitLine(`${slot.accessExpr} = ${expr};`);
    ctx.emitLine(`${slot.aliveFlagExpr} = true;`);
    return {
      expr: slot.accessExpr,
      ty,
      tempAliveFlag: slot.aliveFlagExpr,
      addrExpr: `&(${slot.accessExpr})`,
      sourceLocalAliveFlag: null,
    };
  }
  const desc = ctx.lowerLayout(ty);
  const v = ctx.nextTmp(`__${sanitizeCIdent(hint)}_`);
  ctx.emitLine(`${desc.cTypeName} ${v} = ${expr};`);
  return {
    expr: v,
    ty,
    tempAliveFlag: null,
    addrExpr: `&(${v})`,
    sourceLocalAliveFlag: null,
  };
}

/** 消费者接管一个值的所有权（失活其临时帧槽；若是从借用拷贝来的 String 则按需 retain） */
export function consumeValOwnership(ctx: C99CodegenCtx, val: EmittedVal): string {
  if (val.tempAliveFlag !== null) {
    ctx.emitLine(`${val.tempAliveFlag} = false;`);
    return val.expr;
  }
  if (val.sourceLocalAliveFlag !== null) {
    // 裸读局部变量进入需要所有权的位置（如 String 传给拥有位或返回），若未被 own 失活则需看类型：
    // 注意：在 Jenny 中，显式 own 走 OwnExpr/CallArg.mode="own" 已失活；若是隐式 Copy/String 共享则 retain
    const t = ctx.substType(val.ty);
    if (t.kind === "TypeName" && nomName(t) === "String") {
      const tmp = ctx.nextTmp("__sret_");
      ctx.emitLine(`jn_str_t ${tmp} = ${val.expr}; __jn_str_retain(${tmp});`);
      return tmp;
    }
    return val.expr;
  }
  return val.expr;
}

/** 为只读/可变借用物化右值到具名临时变量并返回指针表达式 */
export function materializePtr(ctx: C99CodegenCtx, val: EmittedVal, isMut: boolean): string {
  if (val.addrExpr !== null) {
    return isMut ? val.addrExpr : `(const ${ctx.lowerLayout(val.ty).cTypeName}*)(${val.addrExpr})`;
  }
  const desc = ctx.lowerLayout(val.ty);
  const tmp = ctx.nextTmp("__mat_");
  ctx.emitLine(`${desc.cTypeName} ${tmp} = ${val.expr};`);
  return isMut ? `&${tmp}` : `(const ${desc.cTypeName}*)&${tmp}`;
}

/** 辅助：从 AST 节点读取具体化后的类型 */
export function exprTypeOf(ctx: C99CodegenCtx, e: Expr, fallback?: TypeExpr): TypeExpr {
  const raw = e.ty ?? fallback;
  if (raw === undefined) {
    throw new C99CodegenError("MISSING_EXPR_TYPE", `表达式 ${e.kind} 缺少类型标注`, e.span);
  }
  return ctx.substType(raw);
}

/** 辅助：从 AST 节点读取经隐式转换链后的最终类型 */
export function exprFinalTypeOf(ctx: C99CodegenCtx, e: Expr, fallback?: TypeExpr): TypeExpr {
  const raw = e.coerce !== undefined && e.coerce.length > 0 ? e.coerce[e.coerce.length - 1]!.to : (e.ty ?? fallback);
  if (raw === undefined) {
    throw new C99CodegenError("MISSING_EXPR_TYPE", `表达式 ${e.kind} 缺少最终类型标注`, e.span);
  }
  return ctx.substType(raw);
}

/** 发射带完整 Coercion 链的表达式 */
export function emitExpr(ctx: C99CodegenCtx, e: Expr, expectedTy?: TypeExpr): EmittedVal {
  // FC-5：严禁生成外部不透明节点代码
  if (e.ext !== undefined) {
    throw new C99UnsupportedError("EXT_OPAQUE_UNSUPPORTED", `ext(${e.ext})`, "v0.3", `C99-2a 不支持外部不透明表达式（${e.ext}）`, e.span);
  }
  const rawVal = emitExprRaw(ctx, e, expectedTy);
  if (e.coerce === undefined || e.coerce.length === 0) {
    return rawVal;
  }
  return applyCoercions(ctx, rawVal, e.coerce, e.span);
}

/** 按序应用全部 8 类隐式转换（FC-6：HeapUnbox / RcheckGuard / gc ToHeapDyn 失败关闭） */
export function applyCoercions(
  ctx: C99CodegenCtx,
  input: EmittedVal,
  coercions: readonly Coercion[],
  span: SourceSpan,
): EmittedVal {
  let cur = input;
  for (const c of coercions) {
    const toTy = ctx.substType(c.to);
    ctx.checkTypeSupported(toTy, span);
    switch (c.kind) {
      case "NumWiden":
      case "LitWiden": {
        const toDesc = ctx.lowerLayout(toTy);
        const fromName = cur.ty.kind === "TypeName" ? nomName(cur.ty) : "";
        const toName = toTy.kind === "TypeName" ? nomName(toTy) : "";
        if ((fromName === "literal" || fromName === "str") && toName === "String") {
          cur = ownTempVal(ctx, `__jn_str_from_view(${cur.expr})`, toTy, "wstr");
        } else if ((fromName === "String" || fromName === "literal") && toName === "str") {
          cur = { expr: `__jn_str_as_view(${cur.expr})`, ty: toTy, tempAliveFlag: cur.tempAliveFlag, addrExpr: null, sourceLocalAliveFlag: null };
        } else if (cur.ty.kind === "TypeArray" && toTy.kind === "TypeSlice") {
          const ptr = materializePtr(ctx, cur, Boolean(toTy.mutable));
          const arrDesc = ctx.lowerLayout(cur.ty);
          const elemDesc = ctx.lowerLayout(cur.ty.elem);
          const n = arrDesc.arrayLen ?? 0;
          const dPtr = arrDesc.isZst || n === 0 ? `(void*)(uintptr_t)${Math.max(elemDesc.align, 1)}u` : `(void*)((${ptr})->items)`;
          cur = { expr: `((jn_slice_t){ ${dPtr}, (uintptr_t)${n}u })`, ty: toTy, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
        } else if (toDesc.kind === "scalar") {
          cur = { expr: `((${toDesc.cTypeName})(${cur.expr}))`, ty: toTy, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
        } else {
          cur = { expr: cur.expr, ty: toTy, tempAliveFlag: cur.tempAliveFlag, addrExpr: cur.addrExpr, sourceLocalAliveFlag: cur.sourceLocalAliveFlag };
        }
        break;
      }

      case "NullLift": {
        if (cur.ty.kind === "TypeNullable") {
          // NullExpr 已按目标可空类型直接生成 null 值，禁止二次装箱
          break;
        }
        const toDesc = ctx.lowerLayout(toTy);
        const ownedInner = consumeValOwnership(ctx, cur);
        cur = ownTempVal(ctx, emitNullableWrapExpr(ownedInner, toDesc), toTy, "opt");
        break;
      }

      case "ResultLift": {
        const toDesc = ctx.lowerLayout(toTy);
        const ownedInner = ctx.isVoidOrNever(cur.ty) ? null : consumeValOwnership(ctx, cur);
        cur = ownTempVal(ctx, emitResultOkExpr(ownedInner, toDesc), toTy, "res");
        break;
      }

      case "ToDyn": {
        const eraseTy = ctx.substType(c.eraseTy);
        const vt = findVTable(ctx, nomName(c.trait), eraseTy, span);
        const ptr = materializePtr(ctx, cur, c.mut);
        const dExpr = `((jn_dyn_t){ (void*)(${ptr}), &(${vt.mangledName}.hdr) })`;
        cur = { expr: dExpr, ty: toTy, tempAliveFlag: cur.tempAliveFlag, addrExpr: null, sourceLocalAliveFlag: null };
        break;
      }

      case "ToHeapDyn": {
        if (toTy.kind === "TypeRef" && toTy.ctor === "gc") {
          throw new C99UnsupportedError("DOMAIN_DEFERRED_TO_C99_2B", "gc dyn", "C99-2b", "gc dyn 装箱留待 C99-2b 实现", span);
        }
        const rawErase = ctx.substType(c.eraseTy);
        const eraseTy = rawErase.kind === "TypeRef" && rawErase.ctor === "heap" ? ctx.substType(rawErase.inner) : rawErase;
        const vt = findVTable(ctx, nomName(c.trait), eraseTy, span);
        // 若原 heap T 来自局部绑定或临时帧槽，转入 heap dyn 后需转移所有权（原槽失活）
        let ptrExpr = cur.expr;
        if (cur.tempAliveFlag !== null) {
          ctx.emitLine(`${cur.tempAliveFlag} = false;`);
        } else if (cur.sourceLocalAliveFlag !== null) {
          ctx.emitLine(`${cur.sourceLocalAliveFlag} = false;`);
        }
        const dExpr = `((jn_dyn_t){ (void*)(${ptrExpr}), &(${vt.mangledName}.hdr) })`;
        cur = ownTempVal(ctx, dExpr, toTy, "hdyn");
        break;
      }

      case "HeapUnbox":
        throw new C99CodegenError("COERCE_HEAP_UNBOX", `非法 HeapUnbox 隐式转换不应到达代码生成阶段`, span);

      case "RcheckGuard":
        throw new C99UnsupportedError("DOMAIN_DEFERRED_TO_C99_2B", "rcheck guard", "C99-2b", "rcheck 运行期借用守卫留待 C99-2b 实现", span);
    }
  }
  return cur;
}

/** 查找 (traitKey, concreteType) 对应的单态化虚表（失败关闭） */
function findVTable(ctx: C99CodegenCtx, traitKey: string, concreteTy: TypeExpr, span: SourceSpan): MonoVTableInst {
  const cKey = ctx.serializeTypeKey(concreteTy);
  const direct = ctx.vtableByKey.get(`${traitKey}::${cKey}`);
  if (direct !== undefined) return direct;
  // 按具体类型布局键或 typeId 兜底匹配
  const tid = ctx.computeTypeId(concreteTy);
  for (const vt of ctx.mono.vtables) {
    if (vt.traitKey === traitKey && vt.typeId === tid) return vt;
  }
  throw new C99CodegenError("VTABLE_NOT_FOUND", `找不到 (${traitKey}, ${cKey}) 对应的虚表`, span);
}

/** 表达式核心分发（全部 29 种 Expr 节点穷尽） */
function emitExprRaw(ctx: C99CodegenCtx, e: Expr, expectedTy?: TypeExpr): EmittedVal {
  switch (e.kind) {
    case "LiteralExpr":
      return emitLiteralExpr(ctx, e, expectedTy);
    case "IdentExpr":
      return emitIdentExpr(ctx, e);
    case "SelfExpr":
      return emitSelfExpr(ctx, e);
    case "ResultExpr": {
      const ty = exprTypeOf(ctx, e, expectedTy);
      return { expr: "__result", ty, tempAliveFlag: null, addrExpr: "&__result", sourceLocalAliveFlag: null };
    }
    case "NullExpr": {
      let ty = exprFinalTypeOf(ctx, e, expectedTy);
      if (ty.kind === "TypeName" && nomName(ty) === "null" && expectedTy !== undefined) {
        ty = ctx.substType(expectedTy);
      }
      const desc = ctx.lowerLayout(ty);
      return { expr: emitNullableNullExpr(ctx, desc), ty, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
    }
    case "OldExpr": {
      const snap = ctx.activeFn?.oldSnapshots.get(e);
      if (snap === undefined) {
        throw new C99CodegenError("OLD_SNAPSHOT_MISSING", `未找到 ensures 中 old(...) 的入口快照`, e.span);
      }
      return { expr: snap.varName, ty: snap.ty, tempAliveFlag: null, addrExpr: `&${snap.varName}`, sourceLocalAliveFlag: null };
    }
    case "OwnExpr":
      return emitOwnExpr(ctx, e.inner, e.span);
    case "UnaryExpr":
      return emitUnaryExpr(ctx, e);
    case "BinaryExpr":
      return emitBinaryExpr(ctx, e);
    case "IsTestExpr": {
      const scrut = emitExpr(ctx, e.target);
      const mVar = ctx.nextTmp("__is_");
      ctx.emitLine(`bool ${mVar} = true;`);
      ctx.pushScope();
      emitPatternTestAndBind(ctx, e.pattern, scrut.expr, scrut.ty, mVar, { owning: false });
      ctx.popScope();
      const boolTy: TypeName = { kind: "TypeName", path: ["bool"], segArgs: [[]], span: e.span };
      return { expr: mVar, ty: boolTy, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
    }
    case "DivergeExpr": {
      emitDivergeJump(ctx, e.form, e.value, e.label, e.span);
      return makeVoidVal();
    }
    case "FieldExpr":
      return emitFieldExpr(ctx, e);
    case "OptChainExpr":
      return emitOptChainExpr(ctx, e);
    case "IndexExpr":
      return emitIndexExpr(ctx, e);
    case "CastExpr":
      return emitCastExpr(ctx, e);
    case "TypeQueryExpr":
      return emitTypeQueryExpr(ctx, e);
    case "PropagateExpr":
      return emitPropagateExpr(ctx, e);
    case "CatchExpr":
      return emitCatchExpr(ctx, e);
    case "IfExpr":
      return emitIfExpr(ctx, e, expectedTy);
    case "MatchExpr":
      return emitMatchExpr(ctx, e, expectedTy);
    case "ConstructExpr":
      return emitConstructExpr(ctx, e);
    case "ArrayLitExpr":
      return emitArrayLitExpr(ctx, e, expectedTy);
    case "TupleExpr":
      return emitTupleExpr(ctx, e, expectedTy);
    case "NewExpr":
      return emitNewExpr(ctx, e);
    case "ClosureExpr":
      return emitClosureExpr(ctx, e, false);
    case "CallExpr":
      return emitCallExpr(ctx, e);
    case "AwaitExpr":
      throw new C99UnsupportedError("DOMAIN_DEFERRED_TO_V0_4", "await", "v0.4", "异步 await 留待 v0.4 实现", e.span);
    case "SpinExpr":
      throw new C99UnsupportedError("C99_UNSUPPORTED_EXPR", "@spin", "v0.3", "编译期 @spin 表达式暂不支持 C99 生成", e.span);
    case "ErrorExpr":
      throw new C99CodegenError("AST_ERROR_NODE", `AST 含解析错误占位节点 ErrorExpr，拒绝生成代码`, e.span);
  }
}

function emitLiteralExpr(ctx: C99CodegenCtx, e: Extract<Expr, { kind: "LiteralExpr" }>, expectedTy?: TypeExpr): EmittedVal {
  const ty = exprTypeOf(ctx, e, expectedTy);
  if (e.litKind === "bool") {
    return { expr: e.value === "true" ? "true" : "false", ty, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
  }
  if (e.litKind === "char") {
    const cp = unquoteJennyChar(e.value);
    return { expr: `((uint32_t)${cp}u)`, ty, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
  }
  if (e.litKind === "string") {
    const text = unquoteJennyString(e.value);
    const litExpr = ctx.staticStringExpr(text);
    const tn = ty.kind === "TypeName" ? nomName(ty) : "";
    if (tn === "String") {
      return ownTempVal(ctx, `__jn_str_from_view(${litExpr})`, ty, "slit");
    }
    return { expr: litExpr, ty, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
  }
  if (e.litKind === "int") {
    const desc = ctx.lowerLayout(ty);
    const val = parseJennyIntLit(e.value);
    return { expr: formatCIntConst(val, desc.cTypeName), ty, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
  }
  // float
  const desc = ctx.lowerLayout(ty);
  const clean = e.value.replace(/_/g, "").replace(/f(?:32|64)$/, "");
  const suf = desc.cTypeName === "float" ? "f" : "";
  return { expr: `((${desc.cTypeName})${clean}${suf})`, ty, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
}

function emitIdentExpr(ctx: C99CodegenCtx, e: IdentExpr): EmittedVal {
  // 1. 局部作用域绑定
  const loc = ctx.lookupLocal(e.name);
  if (loc !== null) {
    if (loc.passKind === "const_ptr" || loc.passKind === "mut_ptr") {
      return {
        expr: `(*(${loc.accessExpr}))`,
        ty: loc.ty,
        tempAliveFlag: null,
        addrExpr: loc.accessExpr,
        sourceLocalAliveFlag: loc.aliveFlagExpr,
      };
    }
    return {
      expr: loc.accessExpr,
      ty: loc.ty,
      tempAliveFlag: null,
      addrExpr: `&(${loc.accessExpr})`,
      sourceLocalAliveFlag: loc.aliveFlagExpr,
    };
  }

  // 1.5. 单态化常量泛型形参（const N: isize 等）
  const constParamVal = ctx.activeFn?.typeEnv.get(e.name);
  if (constParamVal !== undefined && constParamVal.kind === "TypeConstArg") {
    return emitExpr(ctx, constParamVal.expr, exprTypeOf(ctx, e));
  }

  // 2. 顶层 const 常量
  const key = e.declKey !== undefined ? unameOfKey(e.declKey) : e.name;
  const cd = ctx.constDecls.get(key) ?? ctx.constDecls.get(e.name);
  if (cd !== undefined) {
    return emitExpr(ctx, cd.value, cd.type);
  }

  // 3. 顶层具名函数作为一等函数值（jn_fn_stack_t）
  const fnDecl = ctx.fns.get(key) ?? ctx.fns.get(e.name);
  if (fnDecl !== undefined && fnDecl.body !== null) {
    const targetMono = ctx.monoFnByDecl.get(fnDecl)?.[0];
    if (targetMono !== undefined) {
      const thunk = ensureFreeFnClosureThunk(ctx, targetMono);
      const fnTy = exprTypeOf(ctx, e);
      return {
        expr: `((jn_fn_stack_t){ NULL, (void*)${thunk} })`,
        ty: fnTy,
        tempAliveFlag: null,
        addrExpr: null,
        sourceLocalAliveFlag: null,
      };
    }
  }

  throw new C99CodegenError("UNRESOLVED_IDENT", `未解析标识符 \`${e.name}\``, e.span);
}

function emitSelfExpr(ctx: C99CodegenCtx, e: Extract<Expr, { kind: "SelfExpr" }>): EmittedVal {
  const loc = ctx.lookupLocal("self");
  if (loc === null) {
    throw new C99CodegenError("UNRESOLVED_SELF", `当前上下文中无 self 绑定`, e.span);
  }
  if (loc.passKind === "const_ptr" || loc.passKind === "mut_ptr") {
    return {
      expr: `(*(${loc.accessExpr}))`,
      ty: loc.ty,
      tempAliveFlag: null,
      addrExpr: loc.accessExpr,
      sourceLocalAliveFlag: loc.aliveFlagExpr,
    };
  }
  return {
    expr: loc.accessExpr,
    ty: loc.ty,
    tempAliveFlag: null,
    addrExpr: `&(${loc.accessExpr})`,
    sourceLocalAliveFlag: loc.aliveFlagExpr,
  };
}

/** 为顶层具名函数生成符合栈闭包调用约定 `(void* __env, ...)` 的薄包装 */
function ensureFreeFnClosureThunk(ctx: C99CodegenCtx, mono: MonoFnInst): string {
  const thunkName = `__jn_fnval_${mono.mangledName}`;
  const sig = ctx.lowerFnSignature(mono);
  const decl = `static ${sig.ret.cReturnType} ${thunkName}(${["void* __env", ...sig.params.map((p, i) => `${p.cParamType} __p${i}`)].join(", ")});`;
  if (!ctx.bufFwdDecls.includes(decl)) {
    ctx.bufFwdDecls.push(decl);
    const args = sig.params.map((_, i) => `__p${i}`).join(", ");
    const call = `${mono.mangledName}(${args})`;
    ctx.bufHelpers.push(
      `static ${sig.ret.cReturnType} ${thunkName}(${["void* __env", ...sig.params.map((p, i) => `${p.cParamType} __p${i}`)].join(", ")}) {`,
      `  (void)__env;`,
      sig.ret.isVoid ? `  ${call};` : `  return ${call};`,
      `}`,
    );
  }
  return thunkName;
}

/** `own expr` 表达式（支持局部绑定易主与 `own *p` 拆箱释放 heap 壳） */
function emitOwnExpr(ctx: C99CodegenCtx, inner: Expr, span: SourceSpan): EmittedVal {
  // 形态 1：`own *p`（消费 heap T，取出值 T 并立即释放 heap 壳）
  if (inner.kind === "UnaryExpr" && inner.op === "*") {
    const ptrVal = emitExpr(ctx, inner.operand);
    const ptrTy = ctx.substType(ptrVal.ty);
    if (ptrTy.kind !== "TypeRef" || ptrTy.ctor !== "heap") {
      throw new C99UnsupportedError("OWN_DEREF_NON_HEAP", `own *(${ptrTy.kind})`, "C99-2b", "C99-2a 仅支持 own *heap_ptr 拆箱", span);
    }
    const innerTy = ctx.substType(ptrTy.inner);
    const innerDesc = ctx.lowerLayout(innerTy);
    const rawPtr = ctx.nextTmp("__unboxp_");
    ctx.emitLine(`void* ${rawPtr} = ${ptrVal.expr};`);
    if (ptrVal.tempAliveFlag !== null) ctx.emitLine(`${ptrVal.tempAliveFlag} = false;`);
    if (ptrVal.sourceLocalAliveFlag !== null) ctx.emitLine(`${ptrVal.sourceLocalAliveFlag} = false;`);
    if (innerDesc.isZst) {
      ctx.emitLine(`__jn_free(${rawPtr}, (size_t)${innerDesc.cSize}u, (size_t)${innerDesc.align}u);`);
      return ownTempVal(ctx, `((${innerDesc.cTypeName}){ 0u })`, innerTy, "unbox");
    }
    const outVal = ownTempVal(ctx, `(*(${innerDesc.cTypeName}*)${rawPtr})`, innerTy, "unbox");
    ctx.emitLine(`__jn_free(${rawPtr}, (size_t)${innerDesc.cSize}u, (size_t)${innerDesc.align}u);`);
    return outVal;
  }

  // 形态 2：普通局部/表达式易主
  const val = emitExpr(ctx, inner);
  if (val.sourceLocalAliveFlag !== null) {
    ctx.emitLine(`${val.sourceLocalAliveFlag} = false;`);
    // 将接管的所有权托管进临时槽，避免如果外部未使用或中途故障而泄漏
    return ownTempVal(ctx, val.expr, val.ty, "own");
  }
  return val;
}

function intHelperTag(typeName: string, ptrBytes: 4 | 8): string {
  if (typeName === "isize") return ptrBytes === 4 ? "i32" : "i64";
  if (typeName === "usize") return ptrBytes === 4 ? "u32" : "u64";
  return typeName;
}

function emitUnaryExpr(ctx: C99CodegenCtx, e: UnaryExpr): EmittedVal {
  // 用户 @operator 一元重载（如 Neg）
  if (e.inst?.opCall !== undefined) {
    const opVal = emitExpr(ctx, e.operand);
    return emitUserOperatorCall(ctx, e.op === "-" ? "neg" : e.op, opVal, [], exprTypeOf(ctx, e), e.inst.opCall, e.span);
  }

  const ty = exprTypeOf(ctx, e);
  const site = ctx.siteLit(e.span);

  // 常量折叠：负整数字面量（如 `-128` / `-32768` / `-2147483648` / `-9223372036854775808`）直接生成最小负值常量，
  // 避免先按正字面量截断再对 MIN 求负触发误报 INTEGER_OVERFLOW
  if (e.op === "-" && e.operand.kind === "LiteralExpr" && !e.operand.grouped) {
    const n = ty.kind === "TypeName" ? nomName(ty) : "i64";
    if (e.operand.litKind === "int" && isSignedIntName(n)) {
      const desc = ctx.lowerLayout(ty);
      const negVal = -parseJennyIntLit(e.operand.value);
      return { expr: formatCIntConst(negVal, desc.cTypeName), ty, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
    }
    if (e.operand.litKind === "float" && isFloatTypeName(n)) {
      const desc = ctx.lowerLayout(ty);
      const clean = e.operand.value.replace(/_/g, "").replace(/f(?:32|64)$/, "");
      const suf = desc.cTypeName === "float" ? "f" : "";
      return { expr: `((${desc.cTypeName})-${clean}${suf})`, ty, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
    }
  }

  const opVal = emitExpr(ctx, e.operand);

  if (e.op === "!") {
    return { expr: `(!(${opVal.expr}))`, ty, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
  }
  if (e.op === "~") {
    const desc = ctx.lowerLayout(ty);
    const n = ty.kind === "TypeName" ? nomName(ty) : "i64";
    const uT = unsignedCTypeForWidth(intBitWidth(n, ctx.ptrBytes));
    return { expr: `((${desc.cTypeName})(~((${uT})(${opVal.expr}))))`, ty, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
  }
  if (e.op === "-") {
    const n = ty.kind === "TypeName" ? nomName(ty) : "i64";
    if (isFloatTypeName(n)) {
      return { expr: `(-(${opVal.expr}))`, ty, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
    }
    const desc = ctx.lowerLayout(ty);
    if (isSignedIntName(n)) {
      const tag = intHelperTag(n, ctx.ptrBytes);
      return { expr: `((${desc.cTypeName})__jn_neg_${tag}((${desc.cTypeName})(${opVal.expr}), ${site}))`, ty, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
    }
    const uT = unsignedCTypeForWidth(intBitWidth(n, ctx.ptrBytes));
    return { expr: `((${desc.cTypeName})((${uT})0 - (${uT})(${opVal.expr})))`, ty, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
  }
  if (e.op === "*") {
    const ptrTy = ctx.substType(opVal.ty);
    if (ptrTy.kind !== "TypeRef" || ptrTy.ctor !== "heap") {
      throw new C99UnsupportedError("DEREF_NON_HEAP", `*(${ptrTy.kind})`, "C99-2b", "C99-2a 仅支持 heap T 解引用", e.span);
    }
    const innerTy = ctx.substType(ptrTy.inner);
    const innerDesc = ctx.lowerLayout(innerTy);
    const p = ctx.nextTmp("__drf_");
    ctx.emitLine(`${innerDesc.cTypeName}* ${p} = (${innerDesc.cTypeName}*)(${opVal.expr});`);
    return { expr: `(*${p})`, ty: innerTy, tempAliveFlag: null, addrExpr: p, sourceLocalAliveFlag: null };
  }
  throw new C99CodegenError("UNKNOWN_UNARY_OP", `未知一元算符：${e.op}`, e.span);
}

function unsignedCTypeForWidth(bits: number): string {
  if (bits === 8) return "uint8_t";
  if (bits === 16) return "uint16_t";
  if (bits === 32) return "uint32_t";
  return "uint64_t";
}

function signedMinMacro(bits: number): string {
  if (bits === 8) return "INT8_MIN";
  if (bits === 16) return "INT16_MIN";
  if (bits === 32) return "INT32_MIN";
  return "INT64_MIN";
}

function signedMaxMacro(bits: number): string {
  if (bits === 8) return "INT8_MAX";
  if (bits === 16) return "INT16_MAX";
  if (bits === 32) return "INT32_MAX";
  return "INT64_MAX";
}

function unsignedMaxMacro(bits: number): string {
  if (bits === 8) return "UINT8_MAX";
  if (bits === 16) return "UINT16_MAX";
  if (bits === 32) return "UINT32_MAX";
  return "UINT64_MAX";
}

/** 二元表达式（严格短路 && / || / ??，检查溢出，支持区间、字符串拼接、结构/枚举比较与 @operator 重载） */
function emitBinaryExpr(ctx: C99CodegenCtx, e: BinaryExpr): EmittedVal {
  const resTy = exprTypeOf(ctx, e);
  const site = ctx.siteLit(e.span);

  // 1. 逻辑短路 && / ||（若 && 左侧是 IsTestExpr，将其模式绑定作用域延续至右侧求值！）
  if (e.op === "&&" || e.op === "||") {
    const out = ctx.nextTmp("__log_");
    if (e.op === "&&" && e.left.kind === "IsTestExpr") {
      const scrut = emitExpr(ctx, e.left.target);
      ctx.emitLine(`bool ${out} = true;`);
      ctx.pushScope();
      const patDepth = ctx.currentScopeDepth();
      emitPatternTestAndBind(ctx, e.left.pattern, scrut.expr, scrut.ty, out, { owning: false });
      ctx.emitLine(`if (${out}) {`);
      ctx.activeFn!.indent += 1;
      const mark = ctx.activeFn!.frameSlots.length;
      const rhs = emitExpr(ctx, e.right);
      ctx.emitLine(`${out} = (${rhs.expr});`);
      emitTempDropsSince(ctx, mark);
      ctx.activeFn!.indent -= 1;
      ctx.emitLine(`}`);
      emitScopeExitDrops(ctx, patDepth);
      ctx.popScope();
      return { expr: out, ty: resTy, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
    }
    const lhs = emitExpr(ctx, e.left);
    ctx.emitLine(`bool ${out} = (${lhs.expr});`);
    ctx.emitLine(e.op === "&&" ? `if (${out}) {` : `if (!${out}) {`);
    ctx.activeFn!.indent += 1;
    const mark = ctx.activeFn!.frameSlots.length;
    const rhs = emitExpr(ctx, e.right);
    ctx.emitLine(`${out} = (${rhs.expr});`);
    emitTempDropsSince(ctx, mark);
    ctx.activeFn!.indent -= 1;
    ctx.emitLine(`}`);
    return { expr: out, ty: resTy, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
  }

  // 2. 空合并 ??（右侧短路，可为 DivergeExpr）
  if (e.op === "??") {
    const lhs = emitExpr(ctx, e.left);
    const lDesc = ctx.lowerLayout(lhs.ty);
    const isVoid = ctx.isVoidOrNever(resTy);
    const dropAct = isVoid ? "none" : ctx.classifyDrop(resTy);
    let outExpr = "/*void*/0";
    let outAlive: string | null = null;
    if (!isVoid) {
      if (dropAct !== "none") {
        const slot = ctx.allocFrameSlot("coal", resTy, dropAct, true);
        outExpr = slot.accessExpr;
        outAlive = slot.aliveFlagExpr;
      } else {
        const rDesc = ctx.lowerLayout(resTy);
        outExpr = ctx.nextTmp("__coal_");
        ctx.emitLine(`${rDesc.cTypeName} ${outExpr}; memset(&${outExpr}, 0, sizeof(${outExpr}));`);
      }
    }
    const isSome = emitNullableIsSomeExpr(ctx, lhs.expr, lDesc);
    ctx.emitLine(`if (${isSome}) {`);
    ctx.activeFn!.indent += 1;
    if (!isVoid) {
      const inner = emitNullableUnwrapExpr(lhs.expr, lDesc);
      if (lhs.tempAliveFlag !== null) ctx.emitLine(`${lhs.tempAliveFlag} = false;`);
      ctx.emitLine(`${outExpr} = ${inner};`);
      if (outAlive !== null) ctx.emitLine(`${outAlive} = true;`);
    }
    ctx.activeFn!.indent -= 1;
    ctx.emitLine(`} else {`);
    ctx.activeFn!.indent += 1;
    const mark = ctx.activeFn!.frameSlots.length;
    const rhs = emitExpr(ctx, e.right, resTy);
    if (!isVoid && e.right.kind !== "DivergeExpr") {
      const ownedR = consumeValOwnership(ctx, rhs);
      ctx.emitLine(`${outExpr} = ${ownedR};`);
      if (outAlive !== null) ctx.emitLine(`${outAlive} = true;`);
    }
    emitTempDropsSince(ctx, mark);
    ctx.activeFn!.indent -= 1;
    ctx.emitLine(`}`);
    return { expr: outExpr, ty: resTy, tempAliveFlag: outAlive, addrExpr: isVoid ? null : `&(${outExpr})`, sourceLocalAliveFlag: null };
  }

  // 3. 区间 .. / ..=
  if (e.op === ".." || e.op === "..=") {
    const lhs = emitExpr(ctx, e.left);
    const rhs = emitExpr(ctx, e.right);
    const desc = ctx.lowerLayout(resTy);
    return ownTempVal(ctx, `((${desc.cTypeName}){ ${lhs.expr}, ${rhs.expr} })`, resTy, "rng");
  }

  // 4. 用户 @operator 二元重载
  if (e.inst?.opCall !== undefined) {
    const opName = binaryOpMethodName(e.op);
    if (opName !== null) {
      const lhs = emitExpr(ctx, e.left);
      const rhs = emitExpr(ctx, e.right);
      return emitUserOperatorCall(ctx, opName, lhs, [rhs], resTy, e.inst.opCall, e.span);
    }
  }

  // 4.5. 与 null 字面量的相等/不等比较（不向 NullExpr 查物理布局，直接按可空空位/标签判别）
  if ((e.op === "==" || e.op === "!=") && (e.left.kind === "NullExpr" || e.right.kind === "NullExpr")) {
    const nonNullExpr = e.left.kind === "NullExpr" ? e.right : e.left;
    const val = emitExpr(ctx, nonNullExpr);
    const desc = ctx.lowerLayout(val.ty);
    const isSome = emitNullableIsSomeExpr(ctx, val.expr, desc);
    return {
      expr: e.op === "==" ? `(!(${isSome}))` : `(${isSome})`,
      ty: resTy,
      tempAliveFlag: null,
      addrExpr: null,
      sourceLocalAliveFlag: null,
    };
  }

  const lhs = emitExpr(ctx, e.left);
  const rhs = emitExpr(ctx, e.right);

  // 5. 字符串拼接 + 与字符串比较
  const lName = lhs.ty.kind === "TypeName" ? nomName(lhs.ty) : "";
  const rName = rhs.ty.kind === "TypeName" ? nomName(rhs.ty) : "";
  if (e.op === "+" && (lName === "String" || lName === "str" || lName === "literal")) {
    return ownTempVal(ctx, `__jn_str_concat(${lhs.expr}, ${rhs.expr})`, resTy, "scat");
  }

  // 6. 比较运算 == != < <= > >=
  if (e.op === "==" || e.op === "!=" || e.op === "<" || e.op === "<=" || e.op === ">" || e.op === ">=") {
    return emitComparisonOp(ctx, e.op, lhs, rhs, resTy);
  }

  // 7. 数值算术 / 位运算 / 移位（支持 e.inst?.binop 指定运算宽及类型集泛型形参代换；R04 §5.3 算术溢出检查恒开）
  let instBinop = e.inst?.binop;
  if (instBinop !== undefined && ctx.activeFn?.typeEnv.has(instBinop)) {
    const subB = ctx.substType(ctx.activeFn.typeEnv.get(instBinop)!);
    if (subB.kind === "TypeName") instBinop = nomName(subB);
  }
  const opTypeName = instBinop ?? (isIntTypeName(lName) || isFloatTypeName(lName) ? lName : rName);
  const opTy: TypeName = { kind: "TypeName", path: [opTypeName], segArgs: [[]], span: e.span };
  const valExpr = emitCheckedBinaryOp(ctx, e.op, lhs.expr, rhs.expr, opTypeName, site);
  return { expr: valExpr, ty: opTy, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
}

/** 公共零 UB 数值二元运算发射（同时供 BinaryExpr 与复合赋值 `+=` 等复用；唯一真值源委派至 emit_decl.ts 预置原语） */
export function emitCheckedBinaryOp(
  ctx: C99CodegenCtx,
  op: string,
  lhsExpr: string,
  rhsExpr: string,
  typeName: string,
  site: string,
): string {
  const cT = ctx.lowerLayout({ kind: "TypeName", path: [typeName], segArgs: [[]], span: VOID_TY.span }).cTypeName;

  if (isFloatTypeName(typeName)) {
    const a = ctx.nextTmp("__fa_");
    const b = ctx.nextTmp("__fb_");
    ctx.emitLine(`${cT} ${a} = (${cT})(${lhsExpr}); ${cT} ${b} = (${cT})(${rhsExpr});`);
    if (op === "%") return typeName === "f32" ? `fmodf(${a}, ${b})` : `fmod(${a}, ${b})`;
    return `((${cT})(${a} ${op} ${b}))`;
  }

  const bits = intBitWidth(typeName, ctx.ptrBytes);
  const uT = unsignedCTypeForWidth(bits);
  const tag = intHelperTag(typeName, ctx.ptrBytes);
  const a = ctx.nextTmp("__ia_");
  const b = ctx.nextTmp("__ib_");
  ctx.emitLine(`${cT} ${a} = (${cT})(${lhsExpr});`);

  // 位运算 & | ^ 绝不溢出
  if (op === "&" || op === "|" || op === "^") {
    ctx.emitLine(`${cT} ${b} = (${cT})(${rhsExpr});`);
    return `((${cT})((${uT})${a} ${op} (${uT})${b}))`;
  }

  // 移位 << >>（委派单真值源 __jn_shl_* / __jn_shr_*）
  if (op === "<<" || op === ">>") {
    ctx.emitLine(`int64_t ${b} = (int64_t)(${rhsExpr});`);
    const fn = op === "<<" ? `__jn_shl_${tag}` : `__jn_shr_${tag}`;
    return `((${cT})${fn}(${a}, ${b}, ${site}))`;
  }

  ctx.emitLine(`${cT} ${b} = (${cT})(${rhsExpr});`);
  const helperPrefix =
    op === "+" ? "__jn_add_"
      : op === "-" ? "__jn_sub_"
        : op === "*" ? "__jn_mul_"
          : op === "/" ? "__jn_div_"
            : "__jn_rem_";
  return `((${cT})${helperPrefix}${tag}(${a}, ${b}, ${site}))`;
}

function emitComparisonOp(ctx: C99CodegenCtx, op: string, lhs: EmittedVal, rhs: EmittedVal, resTy: TypeExpr): EmittedVal {
  let lVal = lhs;
  let rVal = rhs;
  let lTy = ctx.substType(lVal.ty);
  let rTy = ctx.substType(rVal.ty);

  // 若一侧是可空 T? 而另一侧是内层 T（如 `cb == 120` 或 `fpos == 6`），自动将内层侧装箱成 T? 再比较
  if (lTy.kind === "TypeNullable" && rTy.kind !== "TypeNullable") {
    const optDesc = ctx.lowerLayout(lTy);
    const wrapped = emitNullableWrapExpr(rVal.expr, optDesc);
    rVal = { expr: wrapped, ty: lTy, tempAliveFlag: rVal.tempAliveFlag, addrExpr: null, sourceLocalAliveFlag: null };
    rTy = lTy;
  } else if (rTy.kind === "TypeNullable" && lTy.kind !== "TypeNullable") {
    const optDesc = ctx.lowerLayout(rTy);
    const wrapped = emitNullableWrapExpr(lVal.expr, optDesc);
    lVal = { expr: wrapped, ty: rTy, tempAliveFlag: lVal.tempAliveFlag, addrExpr: null, sourceLocalAliveFlag: null };
    lTy = rTy;
  }

  const lDesc = ctx.lowerLayout(lTy);

  // 标量与裸指针直接 C 比较
  if (lDesc.kind === "scalar" || lDesc.kind === "ptr") {
    return { expr: `((${lVal.expr}) ${op} (${rVal.expr}))`, ty: resTy, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
  }
  // 字符串比较
  if (lDesc.kind === "str") {
    if (op === "==") return { expr: `__jn_str_eq(${lVal.expr}, ${rVal.expr})`, ty: resTy, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
    if (op === "!=") return { expr: `(!__jn_str_eq(${lVal.expr}, ${rVal.expr}))`, ty: resTy, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
    const ordFn = ensureOrdFn(ctx, lTy);
    const pa = materializePtr(ctx, lVal, false);
    const pb = materializePtr(ctx, rVal, false);
    const ord = ctx.nextTmp("__scmp_");
    ctx.emitLine(`uint8_t ${ord} = ${ordFn}(${pa}, ${pb});`);
    return { expr: ordPredicateExpr(ord, op), ty: resTy, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
  }
  // 其他复合类型（结构体、枚举、元组、数组、可空、错误）统一走合成 Eq / Ord
  const pa = materializePtr(ctx, lVal, false);
  const pb = materializePtr(ctx, rTy.kind === lTy.kind ? rVal : { ...rVal, ty: lTy }, false);
  if (op === "==" || op === "!=") {
    const eqFn = ensureEqFn(ctx, lTy);
    const e = `${eqFn}(${pa}, ${pb})`;
    return { expr: op === "==" ? e : `(!(${e}))`, ty: resTy, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
  }
  const ordFn = ensureOrdFn(ctx, lTy);
  const ord = ctx.nextTmp("__cmp_");
  ctx.emitLine(`uint8_t ${ord} = ${ordFn}(${pa}, ${pb});`);
  return { expr: ordPredicateExpr(ord, op), ty: resTy, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
}

function ordPredicateExpr(ordVar: string, op: string): string {
  if (op === "<") return `(${ordVar} == 0u)`;
  if (op === "<=") return `(${ordVar} != 2u)`;
  if (op === ">") return `(${ordVar} == 2u)`;
  return `(${ordVar} != 0u)`;
}

function binaryOpMethodName(op: string): string | null {
  switch (op) {
    case "+": return "add";
    case "-": return "sub";
    case "*": return "mul";
    case "/": return "div";
    case "%": return "rem";
    case "&": return "bitand";
    case "|": return "bitor";
    case "^": return "bitxor";
    case "<<": return "shl";
    case ">>": return "shr";
    case "==": case "!=": return "eq";
    case "<": case "<=": case ">": case ">=": return "cmp";
    default: return null;
  }
}

function emitUserOperatorCall(
  ctx: C99CodegenCtx,
  methodName: string,
  recv: EmittedVal,
  argVals: readonly EmittedVal[],
  resTy: TypeExpr,
  opCall: NonNullable<NonNullable<Expr["inst"]>["opCall"]>,
  span: SourceSpan,
): EmittedVal {
  const recvTy = ctx.substType(opCall.recvTy ?? recv.ty);
  const target = findMonoMethod(ctx, recvTy, methodName, opCall.implArgs, opCall.dictArgs, span);
  return emitMonoFnCall(ctx, target, [recv, ...argVals], [null, ...argVals.map(() => null)], resTy, span);
}

/** 标量关联常量求值（按 32/64 位 ptrBytes 精确生成） */
function tryEmitScalarAssocConst(ctx: C99CodegenCtx, typeName: string, member: string, resTy: TypeExpr): string | null {
  const P = ctx.ptrBytes;
  if (isIntTypeName(typeName)) {
    const bits = intBitWidth(typeName, P);
    const signed = isSignedIntName(typeName);
    if (member === "BITS") {
      const cT = ctx.lowerLayout(resTy).cTypeName;
      return `((${cT})${bits}u)`;
    }
    if (member === "MIN") {
      if (!signed) return `((${ctx.lowerLayout({ kind: "TypeName", path: [typeName], segArgs: [[]], span: VOID_TY.span }).cTypeName})0)`;
      return `((${ctx.lowerLayout({ kind: "TypeName", path: [typeName], segArgs: [[]], span: VOID_TY.span }).cTypeName})${signedMinMacro(bits)})`;
    }
    if (member === "MAX") {
      return `((${ctx.lowerLayout({ kind: "TypeName", path: [typeName], segArgs: [[]], span: VOID_TY.span }).cTypeName})${signed ? signedMaxMacro(bits) : unsignedMaxMacro(bits)})`;
    }
  }
  if (typeName === "f32") {
    if (member === "MIN") return `(-FLT_MAX)`;
    if (member === "MAX") return `FLT_MAX`;
    if (member === "MIN_POSITIVE") return `FLT_MIN`;
    if (member === "EPSILON") return `FLT_EPSILON`;
    if (member === "INFINITY") return `((float)INFINITY)`;
    if (member === "NEG_INFINITY") return `((float)-INFINITY)`;
    if (member === "NAN") return `((float)NAN)`;
    if (member === "BITS") return `((${ctx.lowerLayout(resTy).cTypeName})32u)`;
  }
  if (typeName === "f64") {
    if (member === "MIN") return `(-DBL_MAX)`;
    if (member === "MAX") return `DBL_MAX`;
    if (member === "MIN_POSITIVE") return `DBL_MIN`;
    if (member === "EPSILON") return `DBL_EPSILON`;
    if (member === "INFINITY") return `((double)INFINITY)`;
    if (member === "NEG_INFINITY") return `((double)-INFINITY)`;
    if (member === "NAN") return `((double)NAN)`;
    if (member === "BITS") return `((${ctx.lowerLayout(resTy).cTypeName})64u)`;
  }
  if (typeName === "char") {
    if (member === "MIN") return `((uint32_t)0u)`;
    if (member === "MAX") return `((uint32_t)0x10FFFFu)`;
    if (member === "REPLACEMENT_CHAR") return `((uint32_t)0xFFFDu)`;
    if (member === "BITS") return `((${ctx.lowerLayout(resTy).cTypeName})32u)`;
  }
  return null;
}

function emitFieldExpr(ctx: C99CodegenCtx, e: FieldExpr): EmittedVal {
  const resTy = exprTypeOf(ctx, e);

  // 1. 模块限定常量 / 函数值（declKey）
  if (e.declKey !== undefined) {
    const un = unameOfKey(e.declKey);
    const cd = ctx.constDecls.get(un) ?? ctx.constDecls.get(e.name);
    if (cd !== undefined) return emitExpr(ctx, cd.value, cd.type);
    const fnDecl = ctx.fns.get(un) ?? ctx.fns.get(e.name);
    if (fnDecl !== undefined && fnDecl.body !== null) {
      const m = ctx.monoFnByDecl.get(fnDecl)?.[0];
      if (m !== undefined) {
        const thunk = ensureFreeFnClosureThunk(ctx, m);
        return { expr: `((jn_fn_stack_t){ NULL, (void*)${thunk} })`, ty: resTy, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
      }
    }
  }

  // 2. 类型名作为接收者的静态路径（标量常量、FaultCode、Ordering、无载荷枚举/错误变体、结构体关联常量）
  const staticPath = tryExtractStaticTypePath(e.target);
  if (staticPath !== null) {
    const headName = staticPath[staticPath.length - 1]!;
    const scalarC = tryEmitScalarAssocConst(ctx, headName, e.name, resTy);
    if (scalarC !== null) {
      return { expr: scalarC, ty: resTy, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
    }
    if (headName === "FaultCode" && FAULT_CODE_MAP[e.name] !== undefined) {
      return { expr: `((uint8_t)${FAULT_CODE_MAP[e.name]!})`, ty: resTy, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
    }
    if (headName === "Ordering") {
      const tag = e.name === "Less" ? 0 : e.name === "Equal" ? 1 : 2;
      return { expr: `((uint8_t)${tag}u)`, ty: resTy, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
    }
    // 关联常量 Struct.CONST
    const assocConst = (e.target.kind === "IdentExpr" && e.target.declKey !== undefined ? ctx.constDecls.get(`${unameOfKey(e.target.declKey)}.${e.name}`) : undefined)
      ?? ctx.constDecls.get(`${headName}.${e.name}`);
    if (assocConst !== undefined) {
      return emitExpr(ctx, assocConst.value, assocConst.type);
    }
    // 无载荷错误变体 ErrorType.Variant
    const errKey = e.target.kind === "IdentExpr" && e.target.declKey !== undefined ? unameOfKey(e.target.declKey) : headName;
    const errMeta = ctx.errorMetaByName.get(`${errKey}.${e.name}`) ?? ctx.errorMetaByName.get(`${headName}.${e.name}`);
    if (errMeta !== undefined) {
      return {
        expr: `((jn_error_t){ 0x${errMeta.code.toString(16).padStart(16, "0")}ULL, 0LL })`,
        ty: resTy,
        tempAliveFlag: null,
        addrExpr: null,
        sourceLocalAliveFlag: null,
      };
    }
    // 无载荷枚举变体 EnumType.Variant
    if (resTy.kind === "TypeName" && ctx.enums.has(nomName(resTy))) {
      const desc = ctx.lowerLayout(resTy);
      const vl = desc.enumVariants?.find((v) => v.name === e.name);
      if (vl !== undefined) {
        const isStructEnum = desc.enumHasNonZstPayload === true || (desc.cTypeDef !== null && desc.cTypeDef.includes("struct"));
        if (!isStructEnum) {
          return { expr: `((${desc.cTypeName})${vl.tagValue}u)`, ty: resTy, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
        }
        return ownTempVal(ctx, `((${desc.cTypeName}){ .tag = ${vl.tagValue}u })`, resTy, "ev");
      }
    }
  }

  // 3. 实例字段访问（支持 heap T 自动解引用、元组 .p0、Range .start/.end、结构体字段）
  let base = emitExpr(ctx, e.target);
  let baseTy = ctx.substType(base.ty);
  if (baseTy.kind === "TypeRef" && baseTy.ctor === "heap") {
    const innerTy = ctx.substType(baseTy.inner);
    const innerDesc = ctx.lowerLayout(innerTy);
    const p = ctx.nextTmp("__hd_");
    ctx.emitLine(`${innerDesc.cTypeName}* ${p} = (${innerDesc.cTypeName}*)(${base.expr});`);
    base = { expr: `(*${p})`, ty: innerTy, tempAliveFlag: null, addrExpr: p, sourceLocalAliveFlag: null };
    baseTy = innerTy;
  }

  const baseDesc = ctx.lowerLayout(baseTy);
  // 元组分量 .p0, .p1, ...
  if (baseTy.kind === "TypeTuple") {
    const idx = parseTupleFieldIndex(e.name);
    if (idx === null) throw new C99CodegenError("INVALID_TUPLE_FIELD", `非法元组字段：.${e.name}`, e.span);
    const cf = baseDesc.fields?.find((f) => f.declIndex === idx);
    if (cf === undefined || cf.omittedInC) {
      const fDesc = ctx.lowerLayout(resTy);
      return { expr: `((${fDesc.cTypeName}){ 0u })`, ty: resTy, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
    }
    const exprStr = base.addrExpr !== null ? `((${base.addrExpr})->${cf.cFieldName})` : `((${base.expr}).${cf.cFieldName})`;
    const addrStr = base.addrExpr !== null ? `(&((${base.addrExpr})->${cf.cFieldName}))` : null;
    return { expr: exprStr, ty: resTy, tempAliveFlag: null, addrExpr: addrStr, sourceLocalAliveFlag: null };
  }

  // Range / RangeInclusive .start / .end
  if (baseTy.kind === "TypeName" && (nomName(baseTy) === "Range" || nomName(baseTy) === "RangeInclusive") && (e.name === "start" || e.name === "end")) {
    const exprStr = base.addrExpr !== null ? `((${base.addrExpr})->${e.name})` : `((${base.expr}).${e.name})`;
    const addrStr = base.addrExpr !== null ? `(&((${base.addrExpr})->${e.name}))` : null;
    return { expr: exprStr, ty: resTy, tempAliveFlag: null, addrExpr: addrStr, sourceLocalAliveFlag: null };
  }

  // 普通结构体字段
  const cf = baseDesc.fields?.find((f) => f.name === e.name);
  if (cf === undefined || cf.omittedInC) {
    const fDesc = ctx.lowerLayout(resTy);
    return { expr: `((${fDesc.cTypeName}){ 0u })`, ty: resTy, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
  }
  const exprStr = base.addrExpr !== null ? `((${base.addrExpr})->${cf.cFieldName})` : `((${base.expr}).${cf.cFieldName})`;
  const addrStr = base.addrExpr !== null ? `(&((${base.addrExpr})->${cf.cFieldName}))` : null;
  return { expr: exprStr, ty: resTy, tempAliveFlag: null, addrExpr: addrStr, sourceLocalAliveFlag: null };
}

function tryExtractStaticTypePath(e: Expr): string[] | null {
  if (e.kind === "IdentExpr") {
    // 若局部作用域存在同名变量，则不是静态类型头
    return [e.name];
  }
  if (e.kind === "FieldExpr") {
    const p = tryExtractStaticTypePath(e.target);
    return p !== null ? [...p, e.name] : null;
  }
  return null;
}

function emitOptChainExpr(ctx: C99CodegenCtx, e: OptChainExpr): EmittedVal {
  const target = emitExpr(ctx, e.target);
  const resTy = exprTypeOf(ctx, e);
  const tDesc = ctx.lowerLayout(target.ty);
  const resDesc = ctx.lowerLayout(resTy);
  const out = ownTempVal(ctx, emitNullableNullExpr(ctx, resDesc), resTy, "och");
  const isSome = emitNullableIsSomeExpr(ctx, target.expr, tDesc);
  ctx.emitLine(`if (${isSome}) {`);
  ctx.activeFn!.indent += 1;
  const innerTy = target.ty.kind === "TypeNullable" ? ctx.substType(target.ty.inner) : target.ty;
  const innerDesc = ctx.lowerLayout(innerTy);
  const iv = ctx.nextTmp("__oci_");
  ctx.emitLine(`${innerDesc.cTypeName} ${iv} = ${emitNullableUnwrapExpr(target.expr, tDesc)};`);
  let fValExpr: string;
  if (innerTy.kind === "TypeRef" && innerTy.ctor === "heap") {
    const hInner = ctx.lowerLayout(innerTy.inner);
    const cf = hInner.fields?.find((f) => f.name === e.name);
    fValExpr = cf !== undefined && !cf.omittedInC ? `((const ${hInner.cTypeName}*)${iv})->${cf.cFieldName}` : `((${resDesc.nullableInnerCType ?? "uint8_t"}){ 0u })`;
  } else {
    const cf = innerDesc.fields?.find((f) => f.name === e.name);
    fValExpr = cf !== undefined && !cf.omittedInC ? `${iv}.${cf.cFieldName}` : `((${resDesc.nullableInnerCType ?? "uint8_t"}){ 0u })`;
  }
  const fTy = resTy.kind === "TypeNullable" ? ctx.substType(resTy.inner) : resTy;
  if (fTy.kind === "TypeName" && nomName(fTy) === "String") {
    ctx.emitLine(`__jn_str_retain(${fValExpr});`);
  }
  ctx.emitLine(`${out.expr} = ${emitNullableWrapExpr(fValExpr, resDesc)};`);
  ctx.activeFn!.indent -= 1;
  ctx.emitLine(`}`);
  return out;
}

function emitIndexExpr(ctx: C99CodegenCtx, e: IndexExpr): EmittedVal {
  const resTy = exprTypeOf(ctx, e);
  const site = ctx.siteLit(e.span);
  if (e.inst?.opCall !== undefined) {
    const target = emitExpr(ctx, e.target);
    const idx = emitExpr(ctx, e.index);
    return emitUserOperatorCall(ctx, "index", target, [idx], resTy, e.inst.opCall, e.span);
  }

  const target = emitExpr(ctx, e.target);
  const idx = emitExpr(ctx, e.index);
  const tTy = ctx.substType(target.ty);
  const iTy = ctx.substType(idx.ty);

  // 范围切片 target[a..b] / target[a..=b]
  if (iTy.kind === "TypeName" && (nomName(iTy) === "Range" || nomName(iTy) === "RangeInclusive")) {
    const isInc = nomName(iTy) === "RangeInclusive";
    const r = ctx.nextTmp("__ir_");
    const rDesc = ctx.lowerLayout(iTy);
    ctx.emitLine(`${rDesc.cTypeName} ${r} = ${idx.expr};`);
    const st = ctx.nextTmp("__ist_");
    const ed = ctx.nextTmp("__ied_");
    ctx.emitLine(`int64_t ${st} = (int64_t)${r}.start;`);
    if (isInc) {
      ctx.emitLine(`if ((int64_t)${r}.end == INT64_MAX) __jn_panic_oob((int64_t)${r}.end, 0, ${site});`);
      ctx.emitLine(`int64_t ${ed} = (int64_t)${r}.end + 1;`);
    } else {
      ctx.emitLine(`int64_t ${ed} = (int64_t)${r}.end;`);
    }
    if (tTy.kind === "TypeName" && (nomName(tTy) === "String" || nomName(tTy) === "str" || nomName(tTy) === "literal")) {
      const s = ctx.nextTmp("__iss_");
      ctx.emitLine(`jn_str_t ${s} = ${target.expr};`);
      ctx.emitLine(`__jn_check_slice_range(${st}, ${ed}, (int64_t)jn_str_len(${s}), ${site});`);
      ctx.emitLine(`if (!__jn_str_is_char_boundary(${s}, ${st}) || !__jn_str_is_char_boundary(${s}, ${ed})) __jn_panic_oob(${st}, (int64_t)jn_str_len(${s}), ${site});`);
      const out = ctx.nextTmp("__isso_");
      const slen = ctx.nextTmp("__slen_");
      const sasc = ctx.nextTmp("__sasc_");
      const kIdx = ctx.nextTmp("__sk_");
      ctx.emitLine(`size_t ${slen} = (size_t)(${ed} - ${st});`);
      ctx.emitLine(`bool ${sasc} = jn_str_is_ascii(${s});`);
      ctx.emitLine(`if (!${sasc}) { ${sasc} = true; for (size_t ${kIdx} = 0u; ${kIdx} < ${slen}; ${kIdx}++) { if (${s}.ptr[(size_t)${st} + ${kIdx}] >= 0x80u) { ${sasc} = false; break; } } }`);
      ctx.emitLine(`jn_str_t ${out} = { ${slen} > 0u ? (${s}.ptr + (size_t)${st}) : __jn_str_empty().ptr, (${sasc} ? JN_STR_IS_ASCII_MASK : (uintptr_t)0u) | (uintptr_t)${slen} };`);
      return { expr: out, ty: resTy, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
    }
    // 切片/Vec/数组范围切片
    let baseDataPtr = "";
    let baseLenExpr = "";
    let elemTy: TypeExpr;
    if (tTy.kind === "TypeSlice") {
      elemTy = ctx.substType(tTy.elem);
      baseDataPtr = `(${target.expr}).data`;
      baseLenExpr = `(int64_t)(${target.expr}).meta`;
    } else if (tTy.kind === "TypeName" && nomName(tTy) === "Vec") {
      elemTy = ctx.substType(lastTypeArgs(tTy)[0]!);
      baseDataPtr = `(${target.expr}).data`;
      baseLenExpr = `(int64_t)(${target.expr}).len`;
    } else if (tTy.kind === "TypeArray") {
      elemTy = ctx.substType(tTy.elem);
      const ad = ctx.lowerLayout(tTy);
      const ptr = materializePtr(ctx, target, false);
      baseDataPtr = ad.isZst || (ad.arrayLen ?? 0) === 0 ? "NULL" : `(void*)((${ptr})->items)`;
      baseLenExpr = `(int64_t)${ad.arrayLen ?? 0}`;
    } else {
      throw new C99CodegenError("INDEX_SLICE_TARGET", `不支持的范围切片目标类型`, e.span);
    }
    const eDesc = ctx.lowerLayout(elemTy);
    const stride = eDesc.isZst ? 0 : eDesc.cSize;
    ctx.emitLine(`__jn_check_slice_range(${st}, ${ed}, ${baseLenExpr}, ${site});`);
    const slicePtr = stride === 0
      ? `(void*)(uintptr_t)${Math.max(eDesc.align, 1)}u`
      : `((${ed} > ${st}) ? (void*)((uint8_t*)(${baseDataPtr}) + (size_t)${st} * (size_t)${stride}u) : (void*)(uintptr_t)${Math.max(eDesc.align, 1)}u)`;
    return {
      expr: `((jn_slice_t){ ${slicePtr}, (uintptr_t)(${ed} - ${st}) })`,
      ty: resTy,
      tempAliveFlag: null,
      addrExpr: null,
      sourceLocalAliveFlag: null,
    };
  }

  // 标量下标索引（若目标绑定位于 R04 §5.3 uncheck 围栏列出集合内，走免检下标访问）
  const isUncheckedSeq = e.target.kind === "IdentExpr" && ctx.activeFn!.uncheckSeqs.has(e.target.name);
  if (tTy.kind === "TypeArray") {
    const aDesc = ctx.lowerLayout(tTy);
    const eDesc = ctx.lowerLayout(tTy.elem);
    const n = aDesc.arrayLen ?? 0;
    const iVar = ctx.nextTmp("__idx_");
    ctx.emitLine(
      isUncheckedSeq
        ? `jn_isize_t ${iVar} = (jn_isize_t)(${idx.expr});`
        : `jn_isize_t ${iVar} = __jn_check_idx((int64_t)(${idx.expr}), (int64_t)${n}, ${site});`,
    );
    if (aDesc.isZst) return { expr: `((${eDesc.cTypeName}){ 0u })`, ty: resTy, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
    if (target.addrExpr !== null) {
      const p = `(&((${target.addrExpr})->items[${iVar}]))`;
      return { expr: `(*${p})`, ty: resTy, tempAliveFlag: null, addrExpr: p, sourceLocalAliveFlag: null };
    }
    return { expr: `((${target.expr}).items[${iVar}])`, ty: resTy, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
  }
  if (tTy.kind === "TypeSlice") {
    const eDesc = ctx.lowerLayout(tTy.elem);
    const sl = ctx.nextTmp("__isl_");
    const iVar = ctx.nextTmp("__idx_");
    ctx.emitLine(`jn_slice_t ${sl} = ${target.expr};`);
    ctx.emitLine(
      isUncheckedSeq
        ? `jn_isize_t ${iVar} = (jn_isize_t)(${idx.expr});`
        : `jn_isize_t ${iVar} = __jn_check_idx((int64_t)(${idx.expr}), (int64_t)${sl}.meta, ${site});`,
    );
    if (eDesc.isZst) return { expr: `((${eDesc.cTypeName}){ 0u })`, ty: resTy, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
    const p = `(&((${eDesc.cTypeName}*)${sl}.data)[${iVar}])`;
    return { expr: `(*${p})`, ty: resTy, tempAliveFlag: null, addrExpr: p, sourceLocalAliveFlag: null };
  }
  if (tTy.kind === "TypeName" && nomName(tTy) === "Vec") {
    const elemTy = lastTypeArgs(tTy)[0]!;
    const eDesc = ctx.lowerLayout(elemTy);
    const v = ctx.nextTmp("__ivc_");
    const iVar = ctx.nextTmp("__idx_");
    ctx.emitLine(`jn_vec_t ${v} = ${target.expr};`);
    ctx.emitLine(
      isUncheckedSeq
        ? `jn_isize_t ${iVar} = (jn_isize_t)(${idx.expr});`
        : `jn_isize_t ${iVar} = __jn_check_idx((int64_t)(${idx.expr}), (int64_t)${v}.len, ${site});`,
    );
    if (eDesc.isZst) return { expr: `((${eDesc.cTypeName}){ 0u })`, ty: resTy, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
    const p = `(&((${eDesc.cTypeName}*)${v}.data)[${iVar}])`;
    return { expr: `(*${p})`, ty: resTy, tempAliveFlag: null, addrExpr: p, sourceLocalAliveFlag: null };
  }
  if (tTy.kind === "TypeName" && nomName(tTy) === "SlotBuf") {
    const elemTy = lastTypeArgs(tTy)[0]!;
    const eDesc = ctx.lowerLayout(elemTy);
    const prefix = ensureSlotBufHelperPrefix(ctx, elemTy);
    const sbPtr = materializePtr(ctx, target, false);
    const p = ctx.nextTmp("__sbp_");
    ctx.emitLine(`${eDesc.cTypeName}* ${p} = ${prefix}_index_ptr(${sbPtr}, (int64_t)(${idx.expr}), ${site});`);
    return { expr: `(*${p})`, ty: resTy, tempAliveFlag: null, addrExpr: p, sourceLocalAliveFlag: null };
  }

  throw new C99CodegenError("INDEX_UNSUPPORTED_TARGET", `不支持的索引目标类型`, e.span);
}

/** 显式标量转换 as<T>() / try_as<T>()（零 C11 浮点转整数 UB） */
function emitCastExpr(ctx: C99CodegenCtx, e: CastExpr): EmittedVal {
  const src = emitExpr(ctx, e.target);
  const srcTy = ctx.substType(src.ty);
  const toTy = ctx.substType(e.toType);
  const resTy = exprTypeOf(ctx, e);
  const srcName = srcTy.kind === "TypeName" ? nomName(srcTy) : "";
  const dstName = toTy.kind === "TypeName" ? nomName(toTy) : "";
  const dstDesc = ctx.lowerLayout(toTy);

  if (!e.checked) {
    // x.as<T>()
    if (isFloatTypeName(srcName) && isIntTypeName(dstName)) {
      const f = ctx.nextTmp("__cf_");
      const out = ctx.nextTmp("__ci_");
      const bits = intBitWidth(dstName, ctx.ptrBytes);
      const signed = isSignedIntName(dstName);
      const minExpr = signed ? `(double)${signedMinMacro(bits)}` : "0.0";
      const maxExpr = signed ? `(double)${signedMaxMacro(bits)}` : `(double)${unsignedMaxMacro(bits)}`;
      ctx.emitLine(`double ${f} = (double)(${src.expr}); ${dstDesc.cTypeName} ${out} = 0;`);
      ctx.emitLine(`if (isnan(${f})) ${out} = 0; else if (${f} <= ${minExpr}) ${out} = ${signed ? signedMinMacro(bits) : "0"}; else if (${f} >= ${maxExpr}) ${out} = ${signed ? signedMaxMacro(bits) : unsignedMaxMacro(bits)}; else ${out} = (${dstDesc.cTypeName})${f};`);
      return { expr: out, ty: toTy, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
    }
    if (srcName === "bool" && isIntTypeName(dstName)) {
      return { expr: `((${dstDesc.cTypeName})((${src.expr}) ? 1 : 0))`, ty: toTy, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
    }
    return { expr: `((${dstDesc.cTypeName})(${src.expr}))`, ty: toTy, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
  }

  // x.try_as<T>() -> T ! CastError（失败返回 CastError.OutOfRange）
  const resDesc = ctx.lowerLayout(resTy);
  const out = ctx.nextTmp("__ta_");
  const errMeta = lookupErrorVariantMeta(ctx, "CastError", "OutOfRange");
  const errInit = `((jn_error_t){ 0x${errMeta.code.toString(16).padStart(16, "0")}ULL, 0LL })`;
  ctx.emitLine(`${resDesc.cTypeName} ${out} = ${emitResultErrExpr(errInit, resDesc)};`);
  const sv = ctx.nextTmp("__tas_");
  const srcDesc = ctx.lowerLayout(srcTy);
  ctx.emitLine(`${srcDesc.cTypeName} ${sv} = (${src.expr});`);

  if (dstName === "char") {
    if (isSignedIntName(srcName)) {
      ctx.emitLine(`if (${sv} >= 0 && (uint64_t)${sv} <= 0x10FFFFULL && !((uint64_t)${sv} >= 0xD800ULL && (uint64_t)${sv} <= 0xDFFFULL)) { uint32_t __c = (uint32_t)${sv}; ${out} = ${emitResultOkExpr("__c", resDesc)}; }`);
    } else if (isUnsignedIntName(srcName)) {
      ctx.emitLine(`if ((uint64_t)${sv} <= 0x10FFFFULL && !((uint64_t)${sv} >= 0xD800ULL && (uint64_t)${sv} <= 0xDFFFULL)) { uint32_t __c = (uint32_t)${sv}; ${out} = ${emitResultOkExpr("__c", resDesc)}; }`);
    }
    return { expr: out, ty: resTy, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
  }

  if (isIntTypeName(srcName) && isIntTypeName(dstName)) {
    const srcSigned = isSignedIntName(srcName);
    const dstSigned = isSignedIntName(dstName);
    const dstBits = intBitWidth(dstName, ctx.ptrBytes);
    if (srcSigned && dstSigned) {
      ctx.emitLine(`if ((int64_t)${sv} >= (int64_t)${signedMinMacro(dstBits)} && (int64_t)${sv} <= (int64_t)${signedMaxMacro(dstBits)}) { ${dstDesc.cTypeName} __v = (${dstDesc.cTypeName})${sv}; ${out} = ${emitResultOkExpr("__v", resDesc)}; }`);
    } else if (srcSigned && !dstSigned) {
      ctx.emitLine(`if (${sv} >= 0 && (uint64_t)${sv} <= (uint64_t)${unsignedMaxMacro(dstBits)}) { ${dstDesc.cTypeName} __v = (${dstDesc.cTypeName})${sv}; ${out} = ${emitResultOkExpr("__v", resDesc)}; }`);
    } else if (!srcSigned && dstSigned) {
      ctx.emitLine(`if ((uint64_t)${sv} <= (uint64_t)${signedMaxMacro(dstBits)}) { ${dstDesc.cTypeName} __v = (${dstDesc.cTypeName})${sv}; ${out} = ${emitResultOkExpr("__v", resDesc)}; }`);
    } else {
      ctx.emitLine(`if ((uint64_t)${sv} <= (uint64_t)${unsignedMaxMacro(dstBits)}) { ${dstDesc.cTypeName} __v = (${dstDesc.cTypeName})${sv}; ${out} = ${emitResultOkExpr("__v", resDesc)}; }`);
    }
    return { expr: out, ty: resTy, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
  }

  if (isFloatTypeName(srcName) && isIntTypeName(dstName)) {
    const dstBits = intBitWidth(dstName, ctx.ptrBytes);
    const dstSigned = isSignedIntName(dstName);
    const lo = dstSigned ? `(double)${signedMinMacro(dstBits)}` : "0.0";
    const hi = dstSigned ? `(double)${signedMaxMacro(dstBits)}` : `(double)${unsignedMaxMacro(dstBits)}`;
    ctx.emitLine(`if (isfinite((double)${sv}) && (double)${sv} >= ${lo} && (double)${sv} <= ${hi}) { ${dstDesc.cTypeName} __v = (${dstDesc.cTypeName})${sv}; ${out} = ${emitResultOkExpr("__v", resDesc)}; }`);
    return { expr: out, ty: resTy, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
  }

  // 其余标量 try_as 视为总是成功
  ctx.emitLine(`{ ${dstDesc.cTypeName} __v = (${dstDesc.cTypeName})${sv}; ${out} = ${emitResultOkExpr("__v", resDesc)}; }`);
  return { expr: out, ty: resTy, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
}

function emitTypeQueryExpr(ctx: C99CodegenCtx, e: TypeQueryExpr): EmittedVal {
  const resTy = exprTypeOf(ctx, e);
  if (e.op === "typeid") {
    const tid = ctx.computeTypeId(e.targetType);
    return { expr: `0x${tid.toString(16).padStart(16, "0")}ULL`, ty: resTy, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
  }
  const l = ctx.evalConcreteLayout(e.targetType);
  const num = e.op === "sizeof" ? l.size : l.align;
  return { expr: `((jn_usize_t)${num}u)`, ty: resTy, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
}

/** `expr?` 错误/可空早退传播（执行全部当前活跃帧槽的 LIFO 清理后返回错误/null） */
function emitPropagateExpr(ctx: C99CodegenCtx, e: PropagateExpr): EmittedVal {
  const inner = emitExpr(ctx, e.inner);
  const innerTy = ctx.substType(inner.ty);
  const resTy = exprTypeOf(ctx, e);
  const fn = ctx.activeFn!;

  if (innerTy.kind === "TypeResult") {
    const iDesc = ctx.lowerLayout(innerTy);
    const fnRetDesc = fn.retAbi.layout;
    ctx.emitLine(`if (!${emitResultIsOkExpr(inner.expr)}) {`);
    ctx.activeFn!.indent += 1;
    const errVar = ctx.nextTmp("__prop_err_");
    ctx.emitLine(`jn_error_t ${errVar} = ${emitResultExtractErrExpr(inner.expr, iDesc)};`);
    if (inner.tempAliveFlag !== null) ctx.emitLine(`${inner.tempAliveFlag} = false;`);
    emitScopeExitDrops(ctx, 0);
    ctx.emitLine(`/*__JN_CLEANUP_POP__*/`);
    ctx.emitLine(`return ${emitResultErrExpr(errVar, fnRetDesc!)};`);
    ctx.activeFn!.indent -= 1;
    ctx.emitLine(`}`);
    if (ctx.isVoidOrNever(resTy)) {
      if (inner.tempAliveFlag !== null) ctx.emitLine(`${inner.tempAliveFlag} = false;`);
      return makeVoidVal();
    }
    const okExpr = emitResultExtractOkExpr(inner.expr, iDesc);
    if (inner.tempAliveFlag !== null) ctx.emitLine(`${inner.tempAliveFlag} = false;`);
    return ownTempVal(ctx, okExpr, resTy, "prok");
  }

  if (innerTy.kind === "TypeNullable") {
    const iDesc = ctx.lowerLayout(innerTy);
    const fnRetDesc = fn.retAbi.layout!;
    ctx.emitLine(`if (!${emitNullableIsSomeExpr(ctx, inner.expr, iDesc)}) {`);
    ctx.activeFn!.indent += 1;
    if (inner.tempAliveFlag !== null) ctx.emitLine(`${inner.tempAliveFlag} = false;`);
    emitScopeExitDrops(ctx, 0);
    ctx.emitLine(`/*__JN_CLEANUP_POP__*/`);
    ctx.emitLine(`return ${emitNullableNullExpr(ctx, fnRetDesc)};`);
    ctx.activeFn!.indent -= 1;
    ctx.emitLine(`}`);
    const un = emitNullableUnwrapExpr(inner.expr, iDesc);
    if (inner.tempAliveFlag !== null) ctx.emitLine(`${inner.tempAliveFlag} = false;`);
    return ownTempVal(ctx, un, resTy, "prsm");
  }

  throw new C99CodegenError("PROPAGATE_BAD_TYPE", `\`?\` 操作数既非 Result 也非可空类型`, e.span);
}

/** `expr catch [err] body` */
function emitCatchExpr(ctx: C99CodegenCtx, e: CatchExpr): EmittedVal {
  const inner = emitExpr(ctx, e.inner);
  const iDesc = ctx.lowerLayout(inner.ty);
  const resTy = exprTypeOf(ctx, e);
  const isVoid = ctx.isVoidOrNever(resTy);
  const dropAct = isVoid ? "none" : ctx.classifyDrop(resTy);

  let outExpr = "/*void*/0";
  let outAlive: string | null = null;
  if (!isVoid) {
    if (dropAct !== "none") {
      const slot = ctx.allocFrameSlot("cat", resTy, dropAct, true);
      outExpr = slot.accessExpr;
      outAlive = slot.aliveFlagExpr;
    } else {
      const rDesc = ctx.lowerLayout(resTy);
      outExpr = ctx.nextTmp("__cat_");
      ctx.emitLine(`${rDesc.cTypeName} ${outExpr}; memset(&${outExpr}, 0, sizeof(${outExpr}));`);
    }
  }

  ctx.emitLine(`if (${emitResultIsOkExpr(inner.expr)}) {`);
  ctx.activeFn!.indent += 1;
  if (!isVoid) {
    const okVal = emitResultExtractOkExpr(inner.expr, iDesc);
    if (inner.tempAliveFlag !== null) ctx.emitLine(`${inner.tempAliveFlag} = false;`);
    ctx.emitLine(`${outExpr} = ${okVal};`);
    if (outAlive !== null) ctx.emitLine(`${outAlive} = true;`);
  } else if (inner.tempAliveFlag !== null) {
    ctx.emitLine(`${inner.tempAliveFlag} = false;`);
  }
  ctx.activeFn!.indent -= 1;
  ctx.emitLine(`} else {`);
  ctx.activeFn!.indent += 1;
  ctx.pushScope();
  const scopeDepth = ctx.currentScopeDepth();
  const errVal = emitResultExtractErrExpr(inner.expr, iDesc);
  if (inner.tempAliveFlag !== null) ctx.emitLine(`${inner.tempAliveFlag} = false;`);
  const errTy: TypeExpr = e.binderTy !== undefined ? ctx.substType(e.binderTy) : { kind: "TypeName", path: ["AnyError"], segArgs: [[]], span: e.span };
  const errSlot = ctx.allocFrameSlot(e.binder ?? "_cerr", errTy, "runtime_release", false);
  ctx.emitLine(`${errSlot.accessExpr} = ${errVal};`);
  ctx.emitLine(`${errSlot.aliveFlagExpr} = true;`);
  if (e.binder !== null) {
    ctx.registerLocal({
      name: e.binder,
      cName: errSlot.fieldName,
      accessExpr: errSlot.accessExpr,
      aliveFlagExpr: errSlot.aliveFlagExpr,
      ty: errTy,
      layout: errSlot.layout,
      passKind: "value",
      dropAction: "runtime_release",
      isBorrowBinding: false,
      scopeDepth,
    });
  }
  const bodyVal = e.body.kind === "Block" ? emitBlock(ctx, e.body, isVoid ? undefined : resTy) : emitExpr(ctx, e.body, isVoid ? undefined : resTy);
  if (!isVoid && !ctx.isVoidOrNever(bodyVal.ty)) {
    const owned = consumeValOwnership(ctx, bodyVal);
    ctx.emitLine(`${outExpr} = ${owned};`);
    if (outAlive !== null) ctx.emitLine(`${outAlive} = true;`);
  }
  emitScopeExitDrops(ctx, scopeDepth);
  ctx.popScope();
  ctx.activeFn!.indent -= 1;
  ctx.emitLine(`}`);

  return { expr: outExpr, ty: resTy, tempAliveFlag: outAlive, addrExpr: isVoid ? null : `&(${outExpr})`, sourceLocalAliveFlag: null };
}

/** `if cond { ... } [else ...]`（含 `if x is Pattern` 绑定窄化） */
function emitIfExpr(ctx: C99CodegenCtx, e: IfExpr, expectedTy?: TypeExpr): EmittedVal {
  const resTy = exprTypeOf(ctx, e, expectedTy);
  const isVoid = ctx.isVoidOrNever(resTy);
  const dropAct = isVoid ? "none" : ctx.classifyDrop(resTy);

  let outExpr = "/*void*/0";
  let outAlive: string | null = null;
  if (!isVoid) {
    if (dropAct !== "none") {
      const slot = ctx.allocFrameSlot("ifv", resTy, dropAct, true);
      outExpr = slot.accessExpr;
      outAlive = slot.aliveFlagExpr;
    } else {
      const rDesc = ctx.lowerLayout(resTy);
      outExpr = ctx.nextTmp("__ifv_");
      ctx.emitLine(`${rDesc.cTypeName} ${outExpr}; memset(&${outExpr}, 0, sizeof(${outExpr}));`);
    }
  }

  // 条件窄化：若 cond 是 `x is Pattern`，在 then 块作用域中保留模式绑定！
  if (e.cond.kind === "IsTestExpr") {
    const scrut = emitExpr(ctx, e.cond.target);
    const mVar = ctx.nextTmp("__ifis_");
    ctx.emitLine(`bool ${mVar} = true;`);
    ctx.pushScope();
    const patDepth = ctx.currentScopeDepth();
    emitPatternTestAndBind(ctx, e.cond.pattern, scrut.expr, scrut.ty, mVar, { owning: false });
    ctx.emitLine(`if (${mVar}) {`);
    ctx.activeFn!.indent += 1;
    const tv = emitBlock(ctx, e.then, isVoid ? undefined : resTy);
    if (!isVoid && !ctx.isVoidOrNever(tv.ty)) {
      const owned = consumeValOwnership(ctx, tv);
      ctx.emitLine(`${outExpr} = ${owned};`);
      if (outAlive !== null) ctx.emitLine(`${outAlive} = true;`);
    }
    ctx.activeFn!.indent -= 1;
    ctx.emitLine(`}`);
    emitScopeExitDrops(ctx, patDepth);
    ctx.popScope();

    if (e.elseBranch !== null) {
      ctx.emitLine(`if (!${mVar}) {`);
      ctx.activeFn!.indent += 1;
      const ev = e.elseBranch.kind === "Block"
        ? emitBlock(ctx, e.elseBranch, isVoid ? undefined : resTy)
        : emitIfExpr(ctx, e.elseBranch, isVoid ? undefined : resTy);
      if (!isVoid && !ctx.isVoidOrNever(ev.ty)) {
        const owned = consumeValOwnership(ctx, ev);
        ctx.emitLine(`${outExpr} = ${owned};`);
        if (outAlive !== null) ctx.emitLine(`${outAlive} = true;`);
      }
      ctx.activeFn!.indent -= 1;
      ctx.emitLine(`}`);
    }
    return { expr: outExpr, ty: resTy, tempAliveFlag: outAlive, addrExpr: isVoid ? null : `&(${outExpr})`, sourceLocalAliveFlag: null };
  }

  const cond = emitExpr(ctx, e.cond);
  ctx.emitLine(`if (${cond.expr}) {`);
  ctx.activeFn!.indent += 1;
  const tv = emitBlock(ctx, e.then, isVoid ? undefined : resTy);
  if (!isVoid && !ctx.isVoidOrNever(tv.ty)) {
    const owned = consumeValOwnership(ctx, tv);
    ctx.emitLine(`${outExpr} = ${owned};`);
    if (outAlive !== null) ctx.emitLine(`${outAlive} = true;`);
  }
  ctx.activeFn!.indent -= 1;
  if (e.elseBranch !== null) {
    ctx.emitLine(`} else {`);
    ctx.activeFn!.indent += 1;
    const ev = e.elseBranch.kind === "Block"
      ? emitBlock(ctx, e.elseBranch, isVoid ? undefined : resTy)
      : emitIfExpr(ctx, e.elseBranch, isVoid ? undefined : resTy);
    if (!isVoid && !ctx.isVoidOrNever(ev.ty)) {
      const owned = consumeValOwnership(ctx, ev);
      ctx.emitLine(`${outExpr} = ${owned};`);
      if (outAlive !== null) ctx.emitLine(`${outAlive} = true;`);
    }
    ctx.activeFn!.indent -= 1;
  }
  ctx.emitLine(`}`);
  return { expr: outExpr, ty: resTy, tempAliveFlag: outAlive, addrExpr: isVoid ? null : `&(${outExpr})`, sourceLocalAliveFlag: null };
}

/** `match scrut { pat [if guard] -> body, ... }` */
function emitMatchExpr(ctx: C99CodegenCtx, e: MatchExpr, expectedTy?: TypeExpr): EmittedVal {
  const scrut = emitExpr(ctx, e.scrutinee);
  const resTy = exprTypeOf(ctx, e, expectedTy);
  const isVoid = ctx.isVoidOrNever(resTy);
  const dropAct = isVoid ? "none" : ctx.classifyDrop(resTy);

  let outExpr = "/*void*/0";
  let outAlive: string | null = null;
  if (!isVoid) {
    if (dropAct !== "none") {
      const slot = ctx.allocFrameSlot("mres", resTy, dropAct, true);
      outExpr = slot.accessExpr;
      outAlive = slot.aliveFlagExpr;
    } else {
      const rDesc = ctx.lowerLayout(resTy);
      outExpr = ctx.nextTmp("__mres_");
      ctx.emitLine(`${rDesc.cTypeName} ${outExpr}; memset(&${outExpr}, 0, sizeof(${outExpr}));`);
    }
  }

  const doneLabel = ctx.nextLabel("__match_done");
  for (const arm of e.arms) {
    ctx.emitLine(`{`);
    ctx.activeFn!.indent += 1;
    ctx.pushScope();
    const armDepth = ctx.currentScopeDepth();
    const mVar = ctx.nextTmp("__marm_");
    ctx.emitLine(`bool ${mVar} = true;`);
    const armHasOwn = patternContainsOwn(arm.pattern);
    let wholeConsumed = false;
    emitPatternTestAndBind(ctx, arm.pattern, scrut.expr, scrut.ty, mVar, {
      owning: false,
      onConsumeWhole: () => { wholeConsumed = true; },
    });
    if (arm.guard !== null) {
      ctx.emitLine(`if (${mVar}) {`);
      ctx.activeFn!.indent += 1;
      const gMark = ctx.activeFn!.frameSlots.length;
      const gv = emitExpr(ctx, arm.guard);
      ctx.emitLine(`${mVar} = (${gv.expr});`);
      emitTempDropsSince(ctx, gMark);
      ctx.activeFn!.indent -= 1;
      ctx.emitLine(`}`);
    }
    ctx.emitLine(`if (${mVar}) {`);
    ctx.activeFn!.indent += 1;
    if (armHasOwn || wholeConsumed) {
      if (scrut.tempAliveFlag !== null) ctx.emitLine(`${scrut.tempAliveFlag} = false;`);
      if (scrut.sourceLocalAliveFlag !== null) ctx.emitLine(`${scrut.sourceLocalAliveFlag} = false;`);
    }
    const bv = arm.body.kind === "Block"
      ? emitBlock(ctx, arm.body, isVoid ? undefined : resTy)
      : emitExpr(ctx, arm.body, isVoid ? undefined : resTy);
    if (!isVoid && !ctx.isVoidOrNever(bv.ty)) {
      const owned = consumeValOwnership(ctx, bv);
      ctx.emitLine(`${outExpr} = ${owned};`);
      if (outAlive !== null) ctx.emitLine(`${outAlive} = true;`);
    }
    emitScopeExitDrops(ctx, armDepth);
    ctx.emitLine(`goto ${doneLabel};`);
    ctx.activeFn!.indent -= 1;
    ctx.emitLine(`}`);
    emitScopeExitDrops(ctx, armDepth);
    ctx.popScope();
    ctx.activeFn!.indent -= 1;
    ctx.emitLine(`}`);
  }
  ctx.emitLine(`__jn_fault_recoverable(JN_FAULT_CONTRACT_VIOLATION, "non-exhaustive match", ${ctx.siteLit(e.span)});`);
  ctx.emitLine(`${doneLabel}: ;`);
  return { expr: outExpr, ty: resTy, tempAliveFlag: outAlive, addrExpr: isVoid ? null : `&(${outExpr})`, sourceLocalAliveFlag: null };
}

/** 构造表达式（结构体、枚举记录变体、错误记录变体、标量、数组），内置部分构造事务回滚与结构体 invariant 检查 */
function emitConstructExpr(ctx: C99CodegenCtx, e: ConstructExpr): EmittedVal {
  const resTy = exprTypeOf(ctx, e);

  // 1. 标量构造 i64 { 1 }
  if (e.head.kind === "ScalarHead") {
    const desc = ctx.lowerLayout(resTy);
    if (e.init.kind === "PosInits" && e.init.items.length > 0) {
      const v = emitExpr(ctx, e.init.items[0]!, resTy);
      return { expr: `((${desc.cTypeName})(${v.expr}))`, ty: resTy, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
    }
    return { expr: `((${desc.cTypeName})0)`, ty: resTy, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
  }

  // 2. 数组构造 [N]T { fill } 或 [N]T { a, b, ... }
  if (e.head.kind === "ArrayHead") {
    const desc = ctx.lowerLayout(resTy);
    const n = desc.arrayLen ?? 0;
    const elemTy = resTy.kind === "TypeArray" ? ctx.substType(resTy.elem) : ctx.substType(e.head.elem);
    const out = ownTempVal(ctx, `((${desc.cTypeName}){ 0 })`, resTy, "arr");
    // 事务期间如果部分元素已构造成，后续元素可能触发故障/传播，逐项先存在临时槽（自动受帧清理保护！）
    if (e.init.kind === "FillInit") {
      if (n > 0 && !desc.isZst) {
        const fv = emitExpr(ctx, e.init.value, elemTy);
        const cloneFn = ctx.classifyDrop(elemTy) !== "none" ? ensureCloneFn(ctx, elemTy) : null;
        for (let i = 0; i < n; i += 1) {
          if (i === n - 1) {
            ctx.emitLine(`${out.expr}.items[${i}] = ${consumeValOwnership(ctx, fv)};`);
          } else if (cloneFn !== null) {
            const fp = materializePtr(ctx, fv, false);
            ctx.emitLine(`${out.expr}.items[${i}] = ${cloneFn}(${fp});`);
          } else {
            ctx.emitLine(`${out.expr}.items[${i}] = ${fv.expr};`);
          }
        }
      }
      return out;
    }
    if (e.init.kind === "PosInits") {
      // 先逐项求值进临时帧槽（中途失败/传播时已构槽自动逆序析构！），全部成功后再一次性搬入目标数组！
      const evaluated: EmittedVal[] = [];
      for (const it of e.init.items) {
        evaluated.push(emitExpr(ctx, it, elemTy));
      }
      if (!desc.isZst) {
        evaluated.forEach((ev, idx) => {
          ctx.emitLine(`${out.expr}.items[${idx}] = ${consumeValOwnership(ctx, ev)};`);
        });
      }
      return out;
    }
    return out;
  }

  // 3. RecordHead：可能是 错误记录变体 / 枚举记录变体 / 结构体
  const headPath = e.head.type.path;
  // 3a. 错误记录变体
  if (resTy.kind === "TypeName" && (ctx.errors.has(nomName(resTy)) || nomName(resTy) === "AnyError")) {
    const vName = headPath[headPath.length - 1]!;
    const ownerName = headPath.length >= 2 ? headPath[headPath.length - 2]! : nomName(resTy);
    const meta = ctx.errorMetaByName.get(`${nomName(resTy)}.${vName}`) ?? lookupErrorVariantMeta(ctx, ownerName, vName);
    return emitErrorRecordConstruct(ctx, meta, e.init, resTy, e.span);
  }

  // 3b. 枚举记录变体
  if (resTy.kind === "TypeName" && ctx.enums.has(nomName(resTy))) {
    const en = ctx.enums.get(nomName(resTy))!;
    const vName = headPath[headPath.length - 1]!;
    const vIdx = en.variants.findIndex((v) => v.name === vName);
    const desc = ctx.lowerLayout(resTy);
    const vl = desc.enumVariants?.[vIdx];
    if (vIdx < 0 || vl === undefined) {
      throw new C99CodegenError("ENUM_VARIANT_NOT_FOUND", `找不到枚举变体：${vName}`, e.span);
    }
    const vDecl = en.variants[vIdx]!;
    const env = new Map<string, TypeExpr>();
    const args = lastTypeArgs(resTy);
    en.typeParams.forEach((tp, i) => { if (args[i] !== undefined) env.set(tp.name, args[i]!); });
    const fieldVals = new Map<string, EmittedVal>();
    if (e.init.kind === "FieldInits") {
      for (const fi of e.init.items) {
        const rf = vDecl.recordPayload?.find((r) => r.name === fi.name);
        const ft = rf !== undefined ? ctx.substType(rf.type, env, null) : undefined;
        // 关键：所有字段先求值托管在临时帧槽，全部成功后再搬入结果结构体——实现零泄漏部分构造回滚！
        fieldVals.set(fi.name, emitExpr(ctx, fi.value, ft));
      }
    }
    const tmp = ctx.nextTmp("__evc_");
    ctx.emitLine(`${desc.cTypeName} ${tmp}; memset(&${tmp}, 0, sizeof(${tmp}));`);
    ctx.emitLine(`${tmp}.tag = ${vl.tagValue}u;`);
    for (const [fname, fval] of fieldVals) {
      const cf = vl.fields.find((f) => f.name === fname);
      const owned = consumeValOwnership(ctx, fval);
      if (cf !== undefined && !cf.omittedInC) {
        ctx.emitLine(`${tmp}.u.${vl.cVariantName}.${cf.cFieldName} = ${owned};`);
      }
    }
    return ownTempVal(ctx, tmp, resTy, "evr");
  }

  // 3c. 结构体构造（支持字段默认值、部分构造回滚、结构体 invariant 契约检查）
  if (resTy.kind === "TypeName" && ctx.structs.has(nomName(resTy))) {
    const st = ctx.structs.get(nomName(resTy))!;
    const desc = ctx.lowerLayout(resTy);
    const env = new Map<string, TypeExpr>();
    const args = lastTypeArgs(resTy);
    st.typeParams.forEach((tp, i) => { if (args[i] !== undefined) env.set(tp.name, args[i]!); });

    const provided = new Map<string, Expr>();
    if (e.init.kind === "FieldInits") {
      for (const fi of e.init.items) provided.set(fi.name, fi.value);
    }

    // 严格按求值序计算全部字段（显式给出按字面序，缺失字段按默认表达式）——所有中间结果托管在临时帧槽，
    // 任意字段触发 `?` 或故障时，之前已构造的临时槽按 LIFO 逆序自动析构，实现 ConstructTxnPlan 零泄漏回滚！
    const evaled = new Map<string, EmittedVal>();
    if (e.init.kind === "FieldInits") {
      for (const fi of e.init.items) {
        const declF = st.members.find((m) => m.kind === "FieldDecl" && m.name === fi.name);
        const ft = declF !== undefined && declF.kind === "FieldDecl" ? ctx.substType(declF.type, env, null) : undefined;
        evaled.set(fi.name, emitExpr(ctx, fi.value, ft));
      }
    }
    for (const m of st.members) {
      if (m.kind !== "FieldDecl") continue;
      if (evaled.has(m.name)) continue;
      const ft = ctx.substType(m.type, env, null);
      if (m.default !== null) {
        evaled.set(m.name, emitExpr(ctx, m.default, ft));
      } else {
        const defFn = ensureDefaultFn(ctx, ft);
        evaled.set(m.name, ownTempVal(ctx, `${defFn}()`, ft, `df_${m.name}`));
      }
    }

    // 全部字段求值成功后一次性组装，并将各字段临时槽移交给结果槽
    const tmp = ctx.nextTmp("__stc_");
    ctx.emitLine(`${desc.cTypeName} ${tmp}; memset(&${tmp}, 0, sizeof(${tmp}));`);
    for (const m of st.members) {
      if (m.kind !== "FieldDecl") continue;
      const fv = evaled.get(m.name)!;
      const owned = consumeValOwnership(ctx, fv);
      const cf = desc.fields?.find((f) => f.name === m.name);
      if (cf !== undefined && !cf.omittedInC) {
        ctx.emitLine(`${tmp}.${cf.cFieldName} = ${owned};`);
      }
    }
    const result = ownTempVal(ctx, tmp, resTy, "st");

    // 结构体 invariant 契约检查（如果失败，result 已托管在帧槽中，故障拆栈时自动释放！）
    const invExprs: Expr[] = [];
    for (const m of st.members) {
      if (m.kind === "InvariantClause") invExprs.push(m.expr);
      else if (m.kind === "InvariantBlock") invExprs.push(...m.exprs);
    }
    if (invExprs.length > 0) {
      ctx.pushScope();
      ctx.registerLocal({
        name: "self",
        cName: result.expr,
        accessExpr: result.expr,
        aliveFlagExpr: null,
        ty: resTy,
        layout: desc,
        passKind: "value",
        dropAction: "none",
        isBorrowBinding: true,
        scopeDepth: ctx.currentScopeDepth(),
      });
      for (const inv of invExprs) {
        const iv = emitExpr(ctx, inv);
        ctx.emitLine(`if (!(${iv.expr})) __jn_contract_fail("invariant", ${cStringLiteral(ctx.headKey)}, ${cStringLiteral(st.name)}, "invariant", ${ctx.siteLit(inv.span)}, "ensure struct invariant holds");`);
      }
      ctx.popScope();
    }
    return result;
  }

  throw new C99CodegenError("CONSTRUCT_UNRESOLVED", `无法解析构造表达式`, e.span);
}

/** 构造错误记录变体（节点分配或 <=8B 标量位打包） */
function emitErrorRecordConstruct(
  ctx: C99CodegenCtx,
  meta: ErrorVariantMeta,
  init: ConstructExpr["init"],
  resTy: TypeExpr,
  span: SourceSpan,
): EmittedVal {
  const vals = new Map<string, EmittedVal>();
  if (init.kind === "FieldInits") {
    for (const fi of init.items) {
      vals.set(fi.name, emitExpr(ctx, fi.value));
    }
  }
  const codeLit = `0x${meta.code.toString(16).padStart(16, "0")}ULL`;
  if (!meta.hasNode) {
    if (meta.scalarFields.length === 0) {
      return ownTempVal(ctx, `((jn_error_t){ ${codeLit}, 0LL })`, resTy, "err");
    }
    const buf = ctx.nextTmp("__epb_");
    const raw = ctx.nextTmp("__epr_");
    ctx.emitLine(`uint8_t ${buf}[8]; memset(${buf}, 0, 8u);`);
    let off = 0;
    for (const sf of meta.scalarFields) {
      const sz = ctx.lowerLayout(sf.ty).logicalSize;
      const fv = vals.get(sf.name);
      if (fv !== undefined) {
        const t = ctx.nextTmp("__eps_");
        ctx.emitLine(`${sf.cType} ${t} = ${fv.expr}; memcpy(${buf} + ${off}u, &${t}, (size_t)${sz}u);`);
      }
      off += sz;
    }
    ctx.emitLine(`int64_t ${raw} = 0LL; memcpy(&${raw}, ${buf}, 8u);`);
    return ownTempVal(ctx, `((jn_error_t){ ${codeLit}, ${raw} })`, resTy, "err");
  }

  // 节点堆分配
  const nodeName = meta.nodeStructName!;
  const np = ctx.nextTmp("__enp_");
  ctx.emitLine(`${nodeName}* ${np} = (${nodeName}*)__jn_alloc_at(sizeof(${nodeName}), _Alignof(${nodeName}), ${ctx.siteLit(span)});`);
  ctx.emitLine(`memset(${np}, 0, sizeof(${nodeName}));`);
  for (const sf of meta.scalarFields) {
    const fv = vals.get(sf.name);
    if (fv !== undefined) ctx.emitLine(`${np}->${sanitizeCIdent(sf.name)} = ${fv.expr};`);
  }
  for (const stf of meta.stringFields) {
    const fv = vals.get(stf.name);
    if (fv !== undefined) {
      const owned = consumeValOwnership(ctx, fv);
      ctx.emitLine(`${np}->${sanitizeCIdent(stf.name)} = ${owned};`);
    }
  }
  if (meta.hasParent && meta.parentFieldName !== null) {
    const pv = vals.get(meta.parentFieldName);
    if (pv !== undefined) {
      const owned = consumeValOwnership(ctx, pv);
      ctx.emitLine(`${np}->parent = ${owned};`);
    }
  }
  return ownTempVal(ctx, `((jn_error_t){ ${codeLit}, (int64_t)(intptr_t)${np} })`, resTy, "err");
}

function emitArrayLitExpr(ctx: C99CodegenCtx, e: ArrayLitExpr, expectedTy?: TypeExpr): EmittedVal {
  const resTy = exprTypeOf(ctx, e, expectedTy);
  const desc = ctx.lowerLayout(resTy);
  const elemTy = resTy.kind === "TypeArray" ? ctx.substType(resTy.elem) : (e.items[0]?.ty ?? VOID_TY);
  // 事务安全：全部元素先求值到临时槽，全部成功后再写入结果数组
  const evals: EmittedVal[] = [];
  for (const it of e.items) evals.push(coerceValIfNullableExpected(ctx, emitExpr(ctx, it, elemTy), elemTy));
  const tmp = ctx.nextTmp("__alit_");
  ctx.emitLine(`${desc.cTypeName} ${tmp}; memset(&${tmp}, 0, sizeof(${tmp}));`);
  if (!desc.isZst) {
    evals.forEach((ev, idx) => {
      ctx.emitLine(`${tmp}.items[${idx}] = ${consumeValOwnership(ctx, ev)};`);
    });
  }
  return ownTempVal(ctx, tmp, resTy, "arrl");
}

function coerceValIfNullableExpected(ctx: C99CodegenCtx, ev: EmittedVal, expectedTy?: TypeExpr): EmittedVal {
  if (expectedTy === undefined) return ev;
  const exp = ctx.substType(expectedTy);
  const curTy = ctx.substType(ev.ty);
  if (exp.kind === "TypeNullable" && curTy.kind !== "TypeNullable") {
    const optDesc = ctx.lowerLayout(exp);
    const ownedInner = consumeValOwnership(ctx, ev);
    return ownTempVal(ctx, emitNullableWrapExpr(ownedInner, optDesc), exp, "opt");
  }
  return ev;
}

function emitTupleExpr(ctx: C99CodegenCtx, e: TupleExpr, expectedTy?: TypeExpr): EmittedVal {
  const resTy = exprTypeOf(ctx, e, expectedTy);
  if (e.items.length === 0) return makeVoidVal();
  const desc = ctx.lowerLayout(resTy);
  const evals: EmittedVal[] = [];
  e.items.forEach((it, idx) => {
    const itTy = resTy.kind === "TypeTuple" ? resTy.items[idx] : undefined;
    evals.push(coerceValIfNullableExpected(ctx, emitExpr(ctx, it, itTy), itTy));
  });
  const tmp = ctx.nextTmp("__tup_");
  ctx.emitLine(`${desc.cTypeName} ${tmp}; memset(&${tmp}, 0, sizeof(${tmp}));`);
  evals.forEach((ev, idx) => {
    const owned = consumeValOwnership(ctx, ev);
    const cf = desc.fields?.find((f) => f.declIndex === idx);
    if (cf !== undefined && !cf.omittedInC) {
      ctx.emitLine(`${tmp}.${cf.cFieldName} = ${owned};`);
    }
  });
  return ownTempVal(ctx, tmp, resTy, "tup");
}

/** `new heap expr` 或 `new heap fn[...] ...`（FC-1：其余全部域拒绝） */
function emitNewExpr(ctx: C99CodegenCtx, e: NewExpr): EmittedVal {
  if (e.head.ctor !== "heap") {
    const target = e.head.ctor === "shared" ? "v0.4" : e.head.ctor === "raw" ? "v0.3" : "C99-2b";
    throw new C99UnsupportedError("DOMAIN_DEFERRED_TO_C99_2B", `new ${e.head.ctor}`, target, `new ${e.head.ctor} 留待 ${target} 实现`, e.span);
  }
  // 堆闭包 `new heap fn[...]`
  if (e.operand.kind === "ClosureExpr") {
    return emitClosureExpr(ctx, e.operand, true, exprTypeOf(ctx, e));
  }
  const resTy = exprTypeOf(ctx, e);
  // 先求值内层操作数（若中途故障/传播不会泄漏堆壳！）
  const inner = emitExpr(ctx, e.operand);
  const innerDesc = ctx.lowerLayout(inner.ty);
  const ptr = ctx.nextTmp("__hp_");
  ctx.emitLine(`void* ${ptr} = __jn_alloc_at((size_t)${innerDesc.cSize}u, (size_t)${innerDesc.align}u, ${ctx.siteLit(e.span)});`);
  const owned = consumeValOwnership(ctx, inner);
  if (!innerDesc.isZst) {
    ctx.emitLine(`*(${innerDesc.cTypeName}*)${ptr} = ${owned};`);
  } else {
    ctx.emitLine(`*(uint8_t*)${ptr} = 0u;`);
  }
  return ownTempVal(ctx, ptr, resTy, "heap");
}

/** 栈闭包 `fn[...]` 与堆闭包 `new heap fn[...]` */
function emitClosureExpr(ctx: C99CodegenCtx, e: ClosureExpr, isHeap: boolean, outerTy?: TypeExpr): EmittedVal {
  const fnTy = outerTy !== undefined ? ctx.substType(outerTy) : exprTypeOf(ctx, e);
  const innerFnTy = fnTy.kind === "TypeRef" && fnTy.ctor === "heap" ? ctx.substType(fnTy.inner) : fnTy;
  if (innerFnTy.kind !== "TypeFn") {
    throw new C99CodegenError("CLOSURE_BAD_TYPE", `闭包表达式类型非 TypeFn`, e.span);
  }

  const cid = ctx.nextClosureId();
  const envStructName = `__jn_clenv_${cid}_t`;
  const fnName = `__jn_clfn_${cid}`;
  const dropFnName = isHeap ? `__jn_cldrop_${cid}` : null;

  const captures: {
    readonly name: string;
    readonly fieldName: string;
    readonly mode: "mut" | "own" | "copy" | null;
    readonly ty: TypeExpr;
    readonly cFieldType: string;
    readonly dropAction: ReturnType<C99CodegenCtx["classifyDrop"]>;
    readonly initExpr: string;
  }[] = [];

  for (const cap of e.captures) {
    const fieldName = `c_${sanitizeCIdent(cap.name)}`;
    let capTy: TypeExpr;
    let initExpr: string;
    if (cap.init !== null) {
      const iv = emitExpr(ctx, cap.init);
      capTy = iv.ty;
      initExpr = cap.mode === "own" ? consumeValOwnership(ctx, iv) : iv.expr;
    } else {
      const loc = ctx.lookupLocal(cap.name);
      if (loc === null) throw new C99CodegenError("CLOSURE_CAP_MISSING", `未找到闭包捕获变量 \`${cap.name}\``, cap.span);
      capTy = loc.ty;
      if (cap.mode === "mut") {
        initExpr = loc.passKind === "mut_ptr" ? loc.accessExpr : `&(${loc.accessExpr})`;
      } else if (cap.mode === "own") {
        if (loc.aliveFlagExpr !== null) ctx.emitLine(`${loc.aliveFlagExpr} = false;`);
        initExpr = loc.passKind === "value" ? loc.accessExpr : `(*(${loc.accessExpr}))`;
      } else if (cap.mode === "copy") {
        const val = loc.passKind === "value" ? loc.accessExpr : `(*(${loc.accessExpr}))`;
        const cl = ensureCloneFn(ctx, capTy);
        const ptr = loc.passKind === "value" ? `&(${loc.accessExpr})` : loc.accessExpr;
        initExpr = ctx.classifyDrop(capTy) !== "none" ? `${cl}(${ptr})` : val;
      } else {
        // 默认只读捕获：按 const T*（堆闭包默认按值/拷贝）
        if (isHeap) {
          const ptr = loc.passKind === "value" ? `&(${loc.accessExpr})` : loc.accessExpr;
          const cl = ensureCloneFn(ctx, capTy);
          initExpr = ctx.classifyDrop(capTy) !== "none" ? `${cl}(${ptr})` : (loc.passKind === "value" ? loc.accessExpr : `(*(${loc.accessExpr}))`);
        } else {
          initExpr = loc.passKind === "value" ? `&(${loc.accessExpr})` : loc.accessExpr;
        }
      }
    }
    const cDesc = ctx.lowerLayout(capTy);
    const isPtrField = !isHeap && (cap.mode === "mut" || (cap.mode === null && cap.init === null));
    const cFieldType = isPtrField ? (cap.mode === "mut" ? `${cDesc.cTypeName}*` : `const ${cDesc.cTypeName}*`) : cDesc.cTypeName;
    const dropAct = isPtrField ? "none" : ctx.classifyDrop(capTy);
    captures.push({ name: cap.name, fieldName, mode: cap.mode, ty: capTy, cFieldType, dropAction: dropAct, initExpr });
  }

  // 环境结构体定义
  const structLines = [`typedef struct ${envStructName} {`];
  if (captures.length === 0) {
    structLines.push(`  uint8_t _empty;`);
  } else {
    for (const c of captures) structLines.push(`  ${c.cFieldType} ${c.fieldName};`);
  }
  structLines.push(`} ${envStructName};`);
  ctx.bufTypedefs.push(structLines.join("\n"));

  // 参数与返回 ABI
  const paramAbis: C99ParamInfo[] = innerFnTy.params.map((pt, idx) => {
    const concrete = ctx.substType(pt);
    const abi = lowerParamAbi(
      { name: e.params[idx]?.name ?? `p${idx}`, mode: innerFnTy.paramModes[idx] ?? null, concreteType: concrete },
      ctx.abiCtx,
    );
    return { ...abi, concreteType: concrete, layout: concrete.kind === "TypeDyn" ? null : ctx.lowerLayout(concrete) };
  });
  const retAbi = lowerReturnAbi(innerFnTy.ret, ctx.abiCtx);

  const cParams = ["void* __env_raw", ...paramAbis.map((p, i) => `${p.cParamType} __arg_${i}_${sanitizeCIdent(p.name)}`)];
  ctx.bufFwdDecls.push(`static ${retAbi.cReturnType} ${fnName}(${cParams.join(", ")});`);

  if (isHeap && dropFnName !== null) {
    ctx.bufFwdDecls.push(`static void ${dropFnName}(void* __env_raw);`);
    const dLines: string[] = [
      `static void ${dropFnName}(void* __env_raw) {`,
      `  ${envStructName}* __e = (${envStructName}*)__env_raw;`,
      `  if (__e == NULL) return;`,
    ];
    for (let i = captures.length - 1; i >= 0; i -= 1) {
      const c = captures[i]!;
      const df = ensureDropFn(ctx, c.ty);
      if (df !== null && c.dropAction !== "none") {
        dLines.push(`  ${df}(&__e->${c.fieldName});`);
      }
    }
    dLines.push(`  __jn_free(__e, sizeof(${envStructName}), _Alignof(${envStructName}));`, `}`);
    ctx.bufHelpers.push(dLines.join("\n"));
  }

  const record: ClosureRecord = {
    id: cid,
    expr: e,
    envStructName,
    fnName,
    dropFnName,
    isHeap,
    captures,
    paramAbis,
    retAbi,
    typeEnv: new Map(ctx.activeFn?.typeEnv ?? []),
    selfType: ctx.activeFn?.selfType ?? null,
  };
  ctx.emittedClosures.push(record);
  emitClosureBodyDef(ctx, record);

  if (isHeap) {
    const envPtr = ctx.nextTmp("__henv_");
    ctx.emitLine(`${envStructName}* ${envPtr} = (${envStructName}*)__jn_alloc_at(sizeof(${envStructName}), _Alignof(${envStructName}), ${ctx.siteLit(e.span)});`);
    ctx.emitLine(`memset(${envPtr}, 0, sizeof(${envStructName}));`);
    for (const c of captures) ctx.emitLine(`${envPtr}->${c.fieldName} = ${c.initExpr};`);
    return ownTempVal(ctx, `((jn_fn_heap_t){ (void*)${envPtr}, (void*)${fnName}, ${dropFnName!} })`, fnTy, "hfn");
  }

  // 栈闭包：若存在 own/copy 等需析构捕获，将 env 结构体托管至当前词法作用域清理帧（isTemp=false），
  // 确保正常出作用域、提前 return/break/continue、未使用闭包与故障拆栈全部释放且零泄漏！
  const needsStackEnvDrop = captures.some((c) => c.dropAction !== "none");
  if (needsStackEnvDrop) {
    const stackDropFn = `__jn_sclenv_drop_${cid}`;
    ctx.bufFwdDecls.push(`static void ${stackDropFn}(${envStructName}* __e);`);
    const sdLines: string[] = [
      `static void ${stackDropFn}(${envStructName}* __e) {`,
      `  if (__e == NULL) return;`,
    ];
    for (let i = captures.length - 1; i >= 0; i -= 1) {
      const c = captures[i]!;
      if (c.dropAction === "none") continue;
      const df = ensureDropFn(ctx, c.ty);
      if (df !== null) {
        sdLines.push(`  ${df}(&__e->${c.fieldName});`);
      }
    }
    sdLines.push(`}`);
    ctx.bufHelpers.push(sdLines.join("\n"));

    const slot = ctx.allocCustomFrameSlot("clenv", envStructName, stackDropFn, false);
    ctx.emitLine(`memset(&(${slot.accessExpr}), 0, sizeof(${slot.accessExpr}));`);
    for (const c of captures) ctx.emitLine(`${slot.accessExpr}.${c.fieldName} = ${c.initExpr};`);
    ctx.emitLine(`${slot.aliveFlagExpr} = true;`);
    return {
      expr: `((jn_fn_stack_t){ (void*)&(${slot.accessExpr}), (void*)${fnName} })`,
      ty: fnTy,
      tempAliveFlag: null,
      addrExpr: null,
      sourceLocalAliveFlag: null,
    };
  }

  const envVar = ctx.nextTmp("__senv_");
  ctx.emitLine(`${envStructName} ${envVar}; memset(&${envVar}, 0, sizeof(${envVar}));`);
  for (const c of captures) ctx.emitLine(`${envVar}.${c.fieldName} = ${c.initExpr};`);
  return {
    expr: `((jn_fn_stack_t){ (void*)&${envVar}, (void*)${fnName} })`,
    ty: fnTy,
    tempAliveFlag: null,
    addrExpr: null,
    sourceLocalAliveFlag: null,
  };
}

/** 6 路径统一调用分派 */
function emitCallExpr(ctx: C99CodegenCtx, e: CallExpr): EmittedVal {
  const resTy = exprTypeOf(ctx, e);
  const site = ctx.siteLit(e.span);

  // 路径 1：裸标识符调用（ok / err / 内建自由函数 / 用户顶层函数 / 局部函数值变量）
  if (e.callee.kind === "IdentExpr") {
    const name = e.callee.name;
    // 1a. ok(v) / err(e)
    if (name === "ok") {
      const rDesc = ctx.lowerLayout(resTy);
      if (e.args.length === 0) return ownTempVal(ctx, emitResultOkExpr(null, rDesc), resTy, "rok");
      const v = emitExpr(ctx, e.args[0]!.value);
      return ownTempVal(ctx, emitResultOkExpr(consumeValOwnership(ctx, v), rDesc), resTy, "rok");
    }
    if (name === "err") {
      const rDesc = ctx.lowerLayout(resTy);
      const ev = emitExpr(ctx, e.args[0]!.value);
      return ownTempVal(ctx, emitResultErrExpr(consumeValOwnership(ctx, ev), rDesc), resTy, "rerr");
    }

    // 1b. 先检查是否是局部函数值/闭包变量（遮蔽同名顶层函数）
    const loc = ctx.lookupLocal(name);
    if (loc !== null) {
      const fnVal = emitIdentExpr(ctx, e.callee);
      return emitIndirectFnCall(ctx, fnVal, e.args, resTy, e.span);
    }

    // 1c. 内建自由函数
    if (["print", "println", "assert", "dyn_type_id", "enable_dynamic_pool", "get_literal", "create_literal", "panic", "unreachable"].includes(name)) {
      const bArgs: BuiltinCallArg[] = e.args.map((a) => {
        const v = emitExpr(ctx, a.value);
        return { expr: a.mode === "own" ? consumeValOwnership(ctx, v) : v.expr, ty: v.ty, mode: a.mode };
      });
      const r = tryEmitBuiltinFreeCall(ctx, name, bArgs, resTy, e.span);
      if (r !== null) {
        if (ctx.isVoidOrNever(resTy)) return makeVoidVal();
        return ownTempVal(ctx, r, resTy, "bfn");
      }
    }

    // 1d. 用户顶层具名函数（含泛型实参）
    const fnKey = e.callee.declKey !== undefined ? unameOfKey(e.callee.declKey) : name;
    const fnDecl = ctx.fns.get(fnKey) ?? ctx.fns.get(name);
    if (fnDecl !== undefined) {
      const typeArgs = (e.inst?.call?.dictArgs ?? e.typeArgs ?? []).map((t) => ctx.substType(t));
      const mono = findMonoFreeFn(ctx, fnDecl, typeArgs, e.span);
      return emitCallWithNamedReorder(ctx, mono, null, e.args, resTy, e.span);
    }
  }

  // 路径 2/3/4/5：成员路径调用 `target.method(...)`
  if (e.callee.kind === "FieldExpr") {
    const fieldName = e.callee.name;
    const targetExpr = e.callee.target;

    // 2a. 模块限定自由函数 `mod.foo(...)`（declKey 在 FieldExpr 上）
    if (e.callee.declKey !== undefined) {
      const fnKey = unameOfKey(e.callee.declKey);
      const fnDecl = ctx.fns.get(fnKey);
      if (fnDecl !== undefined) {
        const typeArgs = (e.inst?.call?.dictArgs ?? e.typeArgs ?? []).map((t) => ctx.substType(t));
        const mono = findMonoFreeFn(ctx, fnDecl, typeArgs, e.span);
        return emitCallWithNamedReorder(ctx, mono, null, e.args, resTy, e.span);
      }
    }

    // 2b. 静态类型头调用（无局部同名绑定时）：错误/枚举元组变体构造、SlotPut.Placed/Full、内建静态方法、用户静态关联函数
    const staticPath = tryExtractStaticTypePath(targetExpr);
    const isLocalShadowed = staticPath !== null && ctx.lookupLocal(staticPath[0]!) !== null;
    if (staticPath !== null && !isLocalShadowed) {
      const headShort = staticPath[staticPath.length - 1]!;
      // SlotPut.Placed / SlotPut.Full
      if (headShort === "SlotPut" && (fieldName === "Placed" || fieldName === "Full")) {
        const desc = ctx.lowerLayout(resTy);
        const v0 = emitExpr(ctx, e.args[0]!.value);
        const tmp = ctx.nextTmp("__sp_");
        ctx.emitLine(`${desc.cTypeName} ${tmp}; memset(&${tmp}, 0, sizeof(${tmp}));`);
        if (fieldName === "Placed") {
          ctx.emitLine(`${tmp}.tag = 0u; ${tmp}.u.placed = (intptr_t)(${v0.expr});`);
        } else {
          ctx.emitLine(`${tmp}.tag = 1u;`);
          const elemTy = resTy.kind === "TypeName" ? lastTypeArgs(resTy)[0] : undefined;
          if (elemTy === undefined || !ctx.lowerLayout(elemTy).isZst) {
            ctx.emitLine(`${tmp}.u.full = ${consumeValOwnership(ctx, v0)};`);
          }
        }
        return ownTempVal(ctx, tmp, resTy, "sput");
      }

      // 错误元组变体构造 E.V(...)
      const errKey = targetExpr.kind === "IdentExpr" && targetExpr.declKey !== undefined ? unameOfKey(targetExpr.declKey) : headShort;
      const errMeta = ctx.errorMetaByName.get(`${errKey}.${fieldName}`) ?? ctx.errorMetaByName.get(`${headShort}.${fieldName}`);
      if (errMeta !== undefined) {
        return emitErrorTupleConstruct(ctx, errMeta, e.args, resTy, e.span);
      }

      // 枚举元组变体构造 Enum.V(...)
      if (resTy.kind === "TypeName" && ctx.enums.has(nomName(resTy))) {
        const en = ctx.enums.get(nomName(resTy))!;
        const vIdx = en.variants.findIndex((v) => v.name === fieldName);
        if (vIdx >= 0) {
          return emitEnumTupleConstruct(ctx, en, vIdx, resTy, e.args, e.span);
        }
      }

      // 静态关联函数（先试用户单态化方法，再试内建静态方法）
      const subImplArgs = (e.inst?.call?.implArgs ?? []).map((t) => ctx.substType(t));
      const hostTy: TypeExpr = e.inst?.call?.recvTy !== undefined && e.inst.call.recvTy !== null
        ? ctx.substType(e.inst.call.recvTy)
        : { kind: "TypeName", path: staticPath, segArgs: staticPath.map((_, i) => (i === staticPath.length - 1 ? subImplArgs : [])), declKey: targetExpr.kind === "IdentExpr" ? targetExpr.declKey : undefined, span: targetExpr.span };

      const userStatic = tryFindMonoMethod(ctx, hostTy, fieldName, subImplArgs, e.inst?.call?.dictArgs ?? e.typeArgs ?? []);
      if (userStatic !== null) {
        return emitCallWithNamedReorder(ctx, userStatic, null, e.args, resTy, e.span);
      }

      const bArgs: BuiltinCallArg[] = e.args.map((a) => {
        const v = emitExpr(ctx, a.value);
        return { expr: a.mode === "own" ? consumeValOwnership(ctx, v) : v.expr, ty: v.ty, mode: a.mode };
      });
      const bStatic = tryEmitBuiltinStaticCall(ctx, hostTy, fieldName, bArgs, resTy, e.span);
      if (bStatic !== null) {
        if (ctx.isVoidOrNever(resTy)) return makeVoidVal();
        return ownTempVal(ctx, bStatic, resTy, "bst");
      }
    }

    // 2c. 实例方法调用 `recv.method(...)`
    const recvVal = emitExpr(ctx, targetExpr);
    let recvTy = ctx.substType(recvVal.ty);

    // 2c-i. `dyn Trait` / `heap dyn Trait` 动态分派（含内建 d.dyn_type_id()）
    const isHeapDyn = recvTy.kind === "TypeRef" && recvTy.ctor === "heap" && recvTy.inner.kind === "TypeDyn";
    if (recvTy.kind === "TypeDyn" || isHeapDyn) {
      if (fieldName === "dyn_type_id") {
        return {
          expr: `((${recvVal.expr}).vtable != NULL ? ((const jn_vtable_hdr_t*)(${recvVal.expr}).vtable)->type_id : 0ULL)`,
          ty: resTy,
          tempAliveFlag: null,
          addrExpr: null,
          sourceLocalAliveFlag: null,
        };
      }
      const traitName = recvTy.kind === "TypeDyn"
        ? nomName(recvTy.target)
        : nomName(((recvTy as Extract<TypeExpr, { kind: "TypeRef" }>).inner as Extract<TypeExpr, { kind: "TypeDyn" }>).target);
      const vtStruct = traitVTableStructName(traitName);
      const traitDecl = ctx.traits.get(traitName);
      const traitMethod = findTraitMethodDecl(ctx, traitName, fieldName);
      const evalArgs = e.args.map((a) => emitExpr(ctx, a.value));
      const cArgs: string[] = [`(${recvVal.expr}).data_ptr`];
      evalArgs.forEach((av, idx) => {
        const tp = traitMethod?.params.filter((p) => !p.isSelf)[idx];
        const pAbi = tp !== undefined && tp.type !== null
          ? lowerParamAbi({ name: tp.name, mode: tp.mode, concreteType: ctx.substType(tp.type) }, ctx.abiCtx)
          : null;
        if (pAbi?.passKind === "by_mut_ptr") cArgs.push(materializePtr(ctx, av, true));
        else if (pAbi?.passKind === "by_const_ptr") cArgs.push(materializePtr(ctx, av, false));
        else cArgs.push(e.args[idx]!.mode === "own" ? consumeValOwnership(ctx, av) : av.expr);
      });
      // 若为 own self 消费方法，失活原 heap dyn 局部绑定或临时槽
      const selfIsOwn = traitMethod?.params[0]?.isSelf === true && traitMethod.params[0].mode === "own";
      if (isHeapDyn && selfIsOwn) {
        if (recvVal.tempAliveFlag !== null) ctx.emitLine(`${recvVal.tempAliveFlag} = false;`);
        if (recvVal.sourceLocalAliveFlag !== null) ctx.emitLine(`${recvVal.sourceLocalAliveFlag} = false;`);
      }
      const callStr = `((const ${vtStruct}*)((${recvVal.expr}).vtable))->m_${sanitizeCIdent(fieldName)}(${cArgs.join(", ")})`;
      if (ctx.isVoidOrNever(resTy)) {
        ctx.emitLine(`${callStr};`);
        return makeVoidVal();
      }
      return ownTempVal(ctx, callStr, resTy, "dyn");
    }

    // 2c-ii. 若接收者为 `heap T` 且调用的是内层 T 的方法，自动解引用
    let effRecv = recvVal;
    if (recvTy.kind === "TypeRef" && recvTy.ctor === "heap") {
      const innerTy = ctx.substType(recvTy.inner);
      const innerDesc = ctx.lowerLayout(innerTy);
      const p = ctx.nextTmp("__hrec_");
      ctx.emitLine(`${innerDesc.cTypeName}* ${p} = (${innerDesc.cTypeName}*)(${recvVal.expr});`);
      effRecv = { expr: `(*${p})`, ty: innerTy, tempAliveFlag: null, addrExpr: p, sourceLocalAliveFlag: null };
      recvTy = innerTy;
    }

    // 2c-iii. 查找用户单态化实例方法
    const userMethod = tryFindMonoMethod(ctx, recvTy, fieldName, e.inst?.call?.implArgs ?? [], e.inst?.call?.dictArgs ?? e.typeArgs ?? []);
    if (userMethod !== null) {
      return emitCallWithNamedReorder(ctx, userMethod, effRecv, e.args, resTy, e.span);
    }

    // 2c-iv. 查找内建实例方法（消费所有权实参的方法即使调用点省略 own 也必须接管临时/局部所有权，防二次释放！）
    const isOwnArgAt = (idx: number): boolean => {
      if (e.args[idx]?.mode === "own") return true;
      if (e.inst?.callParamModes?.[idx] === "own") return true;
      const hn = recvTy.kind === "TypeName" ? nomName(recvTy) : "";
      if (hn === "Vec" && ((fieldName === "push" && idx === 0) || (fieldName === "insert" && idx === 1))) return true;
      if (hn === "SlotBuf" && ((fieldName === "put" && idx === 0) || (fieldName === "set" && idx === 1))) return true;
      return false;
    };
    const isOwnSelfBuiltin =
      recvTy.kind === "TypeName" &&
      (fieldName === "into_parent" || fieldName === "to_any_error") &&
      (nomName(recvTy) === "AnyError" || ctx.errors.has(nomName(recvTy)) || ctx.errorCodeSetByOwner.has(nomName(recvTy)));
    if (isOwnSelfBuiltin) {
      if (effRecv.tempAliveFlag !== null) ctx.emitLine(`${effRecv.tempAliveFlag} = false;`);
      if (effRecv.sourceLocalAliveFlag !== null) ctx.emitLine(`${effRecv.sourceLocalAliveFlag} = false;`);
    }
    const bArgs: BuiltinCallArg[] = e.args.map((a, idx) => {
      const v = emitExpr(ctx, a.value);
      const takeOwn = isOwnArgAt(idx);
      if (takeOwn) {
        if (v.tempAliveFlag !== null) ctx.emitLine(`${v.tempAliveFlag} = false;`);
        if (v.sourceLocalAliveFlag !== null && a.mode === "own") ctx.emitLine(`${v.sourceLocalAliveFlag} = false;`);
      }
      return { expr: takeOwn ? v.expr : v.expr, ty: v.ty, mode: takeOwn ? "own" : a.mode };
    });
    const bInst = tryEmitBuiltinInstanceCall(ctx, effRecv.expr, effRecv.addrExpr, recvTy, fieldName, bArgs, resTy, e.span);
    if (bInst !== null) {
      if (ctx.isVoidOrNever(resTy)) return makeVoidVal();
      return ownTempVal(ctx, bInst, resTy, "bcall");
    }

    // 2c-v. 若是结构体字段存着闭包 `s.cb(x)`，当成间接函数调用！
    const fieldVal = emitFieldExpr(ctx, e.callee);
    if (fieldVal.ty.kind === "TypeFn" || (fieldVal.ty.kind === "TypeRef" && fieldVal.ty.inner.kind === "TypeFn")) {
      return emitIndirectFnCall(ctx, fieldVal, e.args, resTy, e.span);
    }

    // FC-8：未识别的宿主/方法失败关闭
    throw new C99UnsupportedError("BUILTIN_METHOD_UNSUPPORTED", `${ctx.serializeTypeKey(recvTy)}.${fieldName}`, "C99-2a", `未支持的实例方法调用：${fieldName}（${site}）`, e.span);
  }

  // 路径 6：任意闭包 / 函数值表达式调用 `(get_cb())(x)`
  const calleeVal = emitExpr(ctx, e.callee);
  return emitIndirectFnCall(ctx, calleeVal, e.args, resTy, e.span);
}

function findTraitMethodDecl(ctx: C99CodegenCtx, traitKey: string, methodName: string): FnDecl | null {
  const superMap = collectUserTraitSupertraits(ctx.traits);
  const seen = new Set<string>();
  const walk = (tk: string): FnDecl | null => {
    if (seen.has(tk)) return null;
    seen.add(tk);
    const td = ctx.traits.get(tk);
    if (td === undefined) return null;
    for (const m of td.members) {
      if (m.kind === "FnDecl" && m.name === methodName) return m;
    }
    for (const sup of superMap.get(tk) ?? []) {
      const hit = walk(sup);
      if (hit !== null) return hit;
    }
    return null;
  };
  return walk(traitKey);
}

function emitIndirectFnCall(
  ctx: C99CodegenCtx,
  fnVal: EmittedVal,
  args: readonly CallArg[],
  resTy: TypeExpr,
  span: SourceSpan,
): EmittedVal {
  const fTy = ctx.substType(fnVal.ty);
  const innerFnTy = fTy.kind === "TypeRef" && fTy.ctor === "heap" ? ctx.substType(fTy.inner) : fTy;
  if (innerFnTy.kind !== "TypeFn") {
    throw new C99CodegenError("INDIRECT_CALL_NON_FN", `间接调用目标非函数类型`, span);
  }
  const paramAbis = innerFnTy.params.map((pt, idx) =>
    lowerParamAbi({ name: `p${idx}`, mode: innerFnTy.paramModes[idx] ?? null, concreteType: ctx.substType(pt) }, ctx.abiCtx),
  );
  const retAbi = lowerReturnAbi(innerFnTy.ret, ctx.abiCtx);
  const fnPtrType = `${retAbi.cReturnType} (*)(${["void*", ...paramAbis.map((p) => p.cParamType)].join(", ")})`;

  const evalArgs = args.map((a) => emitExpr(ctx, a.value));
  const cArgs: string[] = [`(${fnVal.expr}).env`];
  evalArgs.forEach((av, idx) => {
    const pAbi = paramAbis[idx]!;
    if (pAbi.passKind === "by_mut_ptr") cArgs.push(materializePtr(ctx, av, true));
    else if (pAbi.passKind === "by_const_ptr") cArgs.push(materializePtr(ctx, av, false));
    else cArgs.push(args[idx]!.mode === "own" ? consumeValOwnership(ctx, av) : av.expr);
  });

  const callStr = `((${fnPtrType})((${fnVal.expr}).call))(${cArgs.join(", ")})`;
  if (retAbi.isVoid) {
    ctx.emitLine(`${callStr};`);
    return makeVoidVal();
  }
  return ownTempVal(ctx, callStr, resTy, "icall");
}

function emitEnumTupleConstruct(
  ctx: C99CodegenCtx,
  en: EnumDecl,
  vIdx: number,
  resTy: TypeName,
  args: readonly CallArg[],
  span: SourceSpan,
): EmittedVal {
  const desc = ctx.lowerLayout(resTy);
  const vl = desc.enumVariants?.[vIdx];
  if (vl === undefined) throw new C99CodegenError("ENUM_TUP_MISSING", `缺少枚举变体布局`, span);
  const vDecl = en.variants[vIdx]!;
  const env = new Map<string, TypeExpr>();
  const tArgs = lastTypeArgs(resTy);
  en.typeParams.forEach((tp, i) => { if (tArgs[i] !== undefined) env.set(tp.name, tArgs[i]!); });

  const evals: EmittedVal[] = args.map((a, idx) => {
    const pt = vDecl.tuplePayload?.[idx];
    return emitExpr(ctx, a.value, pt !== undefined ? ctx.substType(pt, env, null) : undefined);
  });
  const tmp = ctx.nextTmp("__evt_");
  ctx.emitLine(`${desc.cTypeName} ${tmp}; memset(&${tmp}, 0, sizeof(${tmp}));`);
  ctx.emitLine(`${tmp}.tag = ${vl.tagValue}u;`);
  evals.forEach((ev, idx) => {
    const owned = consumeValOwnership(ctx, ev);
    const cf = vl.fields.find((f) => f.declIndex === idx);
    if (cf !== undefined && !cf.omittedInC) {
      ctx.emitLine(`${tmp}.u.${vl.cVariantName}.${cf.cFieldName} = ${owned};`);
    }
  });
  return ownTempVal(ctx, tmp, resTy, "ev");
}

function emitErrorTupleConstruct(
  ctx: C99CodegenCtx,
  meta: ErrorVariantMeta,
  args: readonly CallArg[],
  resTy: TypeExpr,
  span: SourceSpan,
): EmittedVal {
  const evals = args.map((a) => emitExpr(ctx, a.value));
  const codeLit = `0x${meta.code.toString(16).padStart(16, "0")}ULL`;
  if (!meta.hasNode) {
    if (meta.tupleFields.length === 0) return ownTempVal(ctx, `((jn_error_t){ ${codeLit}, 0LL })`, resTy, "err");
    const buf = ctx.nextTmp("__etb_");
    const raw = ctx.nextTmp("__etr_");
    ctx.emitLine(`uint8_t ${buf}[8]; memset(${buf}, 0, 8u);`);
    let off = 0;
    meta.tupleFields.forEach((tf, idx) => {
      const sz = ctx.lowerLayout(tf.ty).logicalSize;
      const ev = evals[idx];
      if (ev !== undefined) {
        const t = ctx.nextTmp("__ets_");
        ctx.emitLine(`${tf.cType} ${t} = ${ev.expr}; memcpy(${buf} + ${off}u, &${t}, (size_t)${sz}u);`);
      }
      off += sz;
    });
    ctx.emitLine(`int64_t ${raw} = 0LL; memcpy(&${raw}, ${buf}, 8u);`);
    return ownTempVal(ctx, `((jn_error_t){ ${codeLit}, ${raw} })`, resTy, "err");
  }
  const nodeName = meta.nodeStructName!;
  const np = ctx.nextTmp("__etp_");
  ctx.emitLine(`${nodeName}* ${np} = (${nodeName}*)__jn_alloc_at(sizeof(${nodeName}), _Alignof(${nodeName}), ${ctx.siteLit(span)});`);
  ctx.emitLine(`memset(${np}, 0, sizeof(${nodeName}));`);
  meta.tupleFields.forEach((tf, idx) => {
    const ev = evals[idx];
    if (ev !== undefined) {
      const owned = tf.isString ? consumeValOwnership(ctx, ev) : ev.expr;
      ctx.emitLine(`${np}->p${idx} = ${owned};`);
    }
  });
  return ownTempVal(ctx, `((jn_error_t){ ${codeLit}, (int64_t)(intptr_t)${np} })`, resTy, "err");
}

function findMonoFreeFn(ctx: C99CodegenCtx, decl: FnDecl, typeArgs: readonly TypeExpr[], span: SourceSpan): MonoFnInst {
  const list = ctx.monoFnByDecl.get(decl) ?? [];
  if (list.length === 1 && typeArgs.length === 0) return list[0]!;
  const wantKeys = typeArgs.map((t) => ctx.serializeTypeKey(t));
  for (const m of list) {
    if (m.typeArgs.length === wantKeys.length && m.typeArgs.every((a, i) => ctx.serializeTypeKey(a) === wantKeys[i])) {
      return m;
    }
  }
  if (list.length > 0 && typeArgs.length === 0) return list[0]!;
  throw new C99CodegenError("MONO_FN_NOT_FOUND", `找不到函数 \`${decl.name}\` 的单态化实例（args=[${wantKeys.join(",")}]）`, span);
}

function tryFindMonoMethod(
  ctx: C99CodegenCtx,
  recvTy: TypeExpr,
  methodName: string,
  implArgs: readonly TypeExpr[],
  dictArgs: readonly TypeExpr[],
): MonoFnInst | null {
  const selfKey = ctx.serializeTypeKey(recvTy);
  const subDict = dictArgs.map((t) => ctx.serializeTypeKey(t));
  const subImpl = implArgs.map((t) => ctx.serializeTypeKey(t));
  const cands = ctx.mono.fns.filter(
    (f) =>
      f.decl.name === methodName &&
      ((f.selfType !== null && ctx.serializeTypeKey(f.selfType) === selfKey) ||
        (f.selfType === null && f.ownerTypeKey === selfKey)),
  );
  if (cands.length === 0) return null;
  for (const c of cands) {
    const allWant = [...subImpl, ...subDict];
    if (c.typeArgs.length === subDict.length && c.typeArgs.every((a, i) => ctx.serializeTypeKey(a) === subDict[i])) {
      if (cands.length === 1 || c.traitKey === null) return c;
    }
    if (allWant.length > 0 && c.typeArgs.length === allWant.length && c.typeArgs.every((a, i) => ctx.serializeTypeKey(a) === allWant[i])) {
      if (cands.length === 1 || c.traitKey === null) return c;
    }
  }
  for (const c of cands) {
    if (c.typeArgs.length === subDict.length && c.typeArgs.every((a, i) => ctx.serializeTypeKey(a) === subDict[i])) {
      return c;
    }
  }
  if (cands.length === 1 && subDict.length === 0) return cands[0]!;
  // 优先固有方法
  const inherent = cands.find((c) => c.traitKey === null && c.typeArgs.length === subDict.length);
  return inherent ?? (subDict.length === 0 ? cands[0]! : null);
}

function findMonoMethod(
  ctx: C99CodegenCtx,
  recvTy: TypeExpr,
  methodName: string,
  implArgs: readonly TypeExpr[],
  dictArgs: readonly TypeExpr[],
  span: SourceSpan,
): MonoFnInst {
  const hit = tryFindMonoMethod(ctx, recvTy, methodName, implArgs, dictArgs);
  if (hit === null) {
    throw new C99CodegenError("MONO_METHOD_NOT_FOUND", `找不到方法 \`${ctx.serializeTypeKey(recvTy)}.${methodName}\` 的单态化实例`, span);
  }
  return hit;
}

/** 按具名实参重排、补充形参默认值并按 ABI 三态调用单态化函数 */
function emitCallWithNamedReorder(
  ctx: C99CodegenCtx,
  mono: MonoFnInst,
  recv: EmittedVal | null,
  rawArgs: readonly CallArg[],
  resTy: TypeExpr,
  span: SourceSpan,
): EmittedVal {
  const params = mono.decl.params;
  const nonSelfParams = params.filter((p) => !p.isSelf);
  const orderedSlots: (EmittedVal | null)[] = new Array(nonSelfParams.length).fill(null);
  const orderedModes: ("mut" | "own" | null)[] = new Array(nonSelfParams.length).fill(null);

  // 按调用点源序求值实参（保副作用顺序），写入对应形参槽
  let posCursor = 0;
  for (const a of rawArgs) {
    let slotIdx: number;
    if (a.name !== null) {
      slotIdx = nonSelfParams.findIndex((p) => p.name === a.name);
      if (slotIdx < 0) throw new C99CodegenError("UNKNOWN_NAMED_ARG", `未知具名实参 \`${a.name}\``, a.span);
    } else {
      slotIdx = posCursor++;
    }
    const v = emitExpr(ctx, a.value);
    orderedSlots[slotIdx] = v;
    orderedModes[slotIdx] = a.mode;
  }

  // 缺失槽填充形参默认值
  for (let i = 0; i < nonSelfParams.length; i += 1) {
    if (orderedSlots[i] !== null) continue;
    const p = nonSelfParams[i]!;
    if (p.default === null) {
      throw new C99CodegenError("MISSING_CALL_ARG", `调用 \`${mono.decl.name}\` 缺少必需实参 \`${p.name}\``, span);
    }
    orderedSlots[i] = emitExpr(ctx, p.default);
  }

  const allVals: EmittedVal[] = [];
  const allModes: ("mut" | "own" | null)[] = [];
  if (params[0]?.isSelf) {
    if (recv === null) throw new C99CodegenError("MISSING_SELF_RECV", `实例方法 \`${mono.decl.name}\` 缺少接收者`, span);
    allVals.push(recv);
    allModes.push(params[0].mode);
  }
  for (let i = 0; i < orderedSlots.length; i += 1) {
    allVals.push(orderedSlots[i]!);
    allModes.push(orderedModes[i]!);
  }
  return emitMonoFnCall(ctx, mono, allVals, allModes, resTy, span);
}

function emitMonoFnCall(
  ctx: C99CodegenCtx,
  mono: MonoFnInst,
  argVals: readonly EmittedVal[],
  argModes: readonly ("mut" | "own" | null)[],
  resTy: TypeExpr,
  span: SourceSpan,
): EmittedVal {
  const sig = ctx.lowerFnSignature(mono);
  const cArgs: string[] = [];
  sig.params.forEach((pAbi, idx) => {
    const av = argVals[idx];
    if (av === undefined) throw new C99CodegenError("CALL_ARITY_MISMATCH", `调用 \`${mono.decl.name}\` 参数个数不匹配`, span);
    if (pAbi.passKind === "by_mut_ptr") {
      cArgs.push(materializePtr(ctx, av, true));
    } else if (pAbi.passKind === "by_const_ptr") {
      cArgs.push(materializePtr(ctx, av, false));
    } else {
      // by_value：若形参为 own，转移所有权（失活源/临时槽）
      const isOwn = pAbi.mode === "own" || argModes[idx] === "own";
      if (isOwn) {
        if (av.tempAliveFlag !== null) {
          ctx.emitLine(`${av.tempAliveFlag} = false;`);
          cArgs.push(av.expr);
        } else if (av.sourceLocalAliveFlag !== null) {
          ctx.emitLine(`${av.sourceLocalAliveFlag} = false;`);
          cArgs.push(av.expr);
        } else {
          cArgs.push(av.expr);
        }
      } else {
        cArgs.push(av.expr);
      }
    }
  });

  const callStr = `${mono.mangledName}(${cArgs.join(", ")})`;
  if (sig.ret.isVoid) {
    ctx.emitLine(`${callStr};`);
    return makeVoidVal();
  }
  return ownTempVal(ctx, callStr, resTy, "call");
}
