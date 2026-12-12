// ============================================================================
// backend/c99/emit_gc —— RT-08 单线程双模式 GC 代码生成（唯一消费 lowerModuleGc()）
//
// 硬性约束：
//   - 严守 E43 规则 7（零 verify/、backend/js/、runtime/ 导入）与 E37（零模块级可变状态）；
//   - 绝不重写第二套 mayContainStrongGc / 根 / 守卫分析，唯一消费 ctx.loweredGc；
//   - MODE == 0：零代码、零符号；
//   - MODE == 1 (rc_only Release)：仅 rc/weak/KA-KB/teardown，物理不生成影子帧/复合根/trace/detach；
//   - MODE == 2 (rc_only Debug)：+ trace_fn/detach_fn（供第 5 步 Tarjan SCC 检环），不生成影子帧/常规复合根；
//   - MODE == 3 (cyclic)：完整影子帧、五类复合根、死槽清零、__ret_slot、安全点审计。
// ============================================================================

import {
  lastTypeArgs,
  type BlueprintAssert,
  type BlueprintTestBlock,
  type ClosureExpr,
  type Expr,
  type FnDecl,
  type ImplDecl,
  type TypeExpr,
} from "../../core/ast.ts";
import type { SourceSpan } from "../../frontend/span.ts";
import { nomName } from "../../sema/type_names.ts";
import {
  sanitizeCIdent,
  type CompositeRootSpec,
  type FnShadowPlan,
  type GcGuardSiteInfo,
  type NullifyReason,
  type RootSlotRef,
  type SafepointReason,
  type SafepointSite,
  type ShadowNullifyPoint,
  type ShadowSlotKind,
  type ShadowSlotSpec,
} from "../lower/index.ts";
import {
  cStringLiteral,
  C99CodegenCtx,
  type ActiveFnState,
  type C99CompRootBinding,
  type C99ShadowPlanIndex,
  type ClosureRecord,
  type GcC99TypeEntry,
} from "./context.ts";
import {
  emitNullableIsSomeExpr,
  ensureDropFn,
} from "./emit_decl.ts";
import { C99CodegenError } from "./types.ts";

/** 查询当前执行单元对应的 FnShadowPlan（仅在 MODE == 3 下有效；其余模式恒返回 null，物理裁剪） */
export function lookupFnShadowPlan(
  ctx: C99CodegenCtx,
  decl: FnDecl | ClosureExpr | BlueprintTestBlock | BlueprintAssert | null,
  implDecl: ImplDecl | null,
): FnShadowPlan | null {
  if (ctx.buildCfgMacros.JENNY_RT_GC_MODE !== 3 || ctx.loweredGc === null || decl === null) {
    return null;
  }
  if (implDecl !== null) {
    if (decl.kind === "FnDecl") {
      const dm = ctx.loweredGc.defaultMethodPlans.get(implDecl)?.get(decl);
      if (dm !== undefined) return dm;
    } else if (decl.kind === "ClosureExpr") {
      const dmc = ctx.loweredGc.defaultMethodClosurePlans.get(implDecl)?.get(decl);
      if (dmc !== undefined) return dmc;
    }
  }
  return ctx.loweredGc.fnPlans.get(decl) ?? null;
}

/** 查询当前执行单元对应的守卫站点索引（MODE >= 1 生效） */
export function buildActiveGcGuardMap(
  ctx: C99CodegenCtx,
  decl: FnDecl | ClosureExpr | BlueprintTestBlock | BlueprintAssert | null,
  implDecl: ImplDecl | null,
): ReadonlyMap<object, readonly GcGuardSiteInfo[]> {
  if (ctx.buildCfgMacros.JENNY_RT_GC_MODE < 1 || ctx.loweredGc === null || decl === null) {
    return new Map();
  }
  let sites: readonly GcGuardSiteInfo[] | undefined;
  if (implDecl !== null && (decl.kind === "FnDecl" || decl.kind === "ClosureExpr")) {
    sites = ctx.loweredGc.guardSites.byDefaultMethod.get(implDecl)?.get(decl);
  }
  if (sites === undefined) {
    sites = ctx.loweredGc.guardSites.byFn.get(decl);
  }
  const out = new Map<object, GcGuardSiteInfo[]>();
  for (const s of sites ?? []) {
    const arr = out.get(s.astNode) ?? [];
    arr.push(s);
    out.set(s.astNode, arr);
  }
  return out;
}

/** 判断具体类型是否可能含强 GC（唯一经 ctx.loweredGc.mayContainStrongGc 查询，绝不重写第二套分析） */
export function typeMayContainStrongGc(ctx: C99CodegenCtx, rawTy: TypeExpr): boolean {
  if (ctx.loweredGc === null) return false;
  const ty = ctx.substType(rawTy);
  return ctx.loweredGc.mayContainStrongGc(ty) !== "no";
}

/**
 * 为具体单态化类型生成 trace_fn 与 detach_fn（仅 MODE >= 2 生成；MODE <= 1 返回 null）。
 * 严格遵循 lowerModuleGc() 判定，并把函数名登记至 ctx.gcTraceFnByKey / ctx.gcDetachFnByKey 供 6 槽虚表消费。
 */
export function ensureGcTraceAndDetachFns(
  ctx: C99CodegenCtx,
  rawTy: TypeExpr,
): { readonly traceFn: string | null; readonly detachFn: string | null } {
  if (ctx.buildCfgMacros.JENNY_RT_GC_MODE < 2 || ctx.loweredGc === null) {
    return { traceFn: null, detachFn: null };
  }
  const ty = ctx.substType(rawTy);
  if (!typeMayContainStrongGc(ctx, ty)) {
    return { traceFn: null, detachFn: null };
  }
  // 校验共用降级层已登记，防残留未替换 type_param（设计卡 FC-12）
  const lowerIdx = ctx.loweredGc.lookupTypeIdx(ty);
  const lowerEnt = ctx.loweredGc.typeTable[lowerIdx];
  if (lowerEnt !== undefined && lowerEnt.desc.kind === "type_param") {
    throw new C99CodegenError("GC_UNRESOLVED_TYPE_PARAM", `单态化 GC 描述符残留未替换类型形参 \`${lowerEnt.desc.paramName}\``, ty.span);
  }

  const desc = ctx.lowerLayout(ty);
  const key = desc.key;
  if (ctx.gcTraceFnByKey.has(key)) {
    return {
      traceFn: ctx.gcTraceFnByKey.get(key) ?? null,
      detachFn: ctx.gcDetachFnByKey.get(key) ?? null,
    };
  }

  const traceName = ctx.mangler.mangle({
    pkgModKey: ctx.headKey,
    declKind: "derived",
    name: `gctrace_${desc.cTypeName}`,
    monoTypeArgs: [key],
  });
  const detachName = ctx.mangler.mangle({
    pkgModKey: ctx.headKey,
    declKind: "derived",
    name: `gcdetach_${desc.cTypeName}`,
    monoTypeArgs: [key],
  });

  // 先占位防止自递归结构无限展开
  ctx.gcTraceFnByKey.set(key, traceName);
  ctx.gcDetachFnByKey.set(key, detachName);

  ctx.bufCommonExterns.push(
    `extern void ${traceName}(void* __raw, jn_gc_visit_fn __visit);`,
    `extern void ${detachName}(void* __raw, jn_gc_detach_slot_fn __detach);`,
  );

  const tLines: string[] = [
    `void ${traceName}(void* __raw, jn_gc_visit_fn __visit) {`,
    `  if (__raw == NULL) return;`,
    `  ${desc.cTypeName}* p = (${desc.cTypeName}*)__raw;`,
    `  (void)p; (void)__visit;`,
  ];
  const dLines: string[] = [
    `void ${detachName}(void* __raw, jn_gc_detach_slot_fn __detach) {`,
    `  if (__raw == NULL) return;`,
    `  ${desc.cTypeName}* p = (${desc.cTypeName}*)__raw;`,
    `  (void)p; (void)__detach;`,
  ];

  const emitChild = (childTy: TypeExpr, ptrExpr: string, indent = "  "): void => {
    const ct = ctx.substType(childTy);
    if (!typeMayContainStrongGc(ctx, ct)) return;
    if (ct.kind === "TypeRef" && ct.ctor === "gc" && !ct.params.includes("weak")) {
      const inner = ctx.resolveType(ct.inner);
      if (inner.kind === "TypeDyn") {
        tLines.push(`${indent}if ((${ptrExpr})->data_ptr != NULL) __visit((${ptrExpr})->data_ptr);`);
        dLines.push(`${indent}if ((${ptrExpr})->data_ptr != NULL) { __detach(&(${ptrExpr})->data_ptr); (${ptrExpr})->vtable = NULL; }`);
      } else if (inner.kind === "TypeFn") {
        tLines.push(`${indent}if ((${ptrExpr})->gc_env != NULL) __visit((${ptrExpr})->gc_env);`);
        dLines.push(`${indent}if ((${ptrExpr})->gc_env != NULL) { __detach(&(${ptrExpr})->gc_env); (${ptrExpr})->call = NULL; }`);
      } else {
        tLines.push(`${indent}if (*(${ptrExpr}) != NULL) __visit(*(${ptrExpr}));`);
        dLines.push(`${indent}if (*(${ptrExpr}) != NULL) __detach(${ptrExpr});`);
      }
      return;
    }
    const sub = ensureGcTraceAndDetachFns(ctx, ct);
    if (sub.traceFn !== null) tLines.push(`${indent}${sub.traceFn}((void*)(${ptrExpr}), __visit);`);
    if (sub.detachFn !== null) dLines.push(`${indent}${sub.detachFn}((void*)(${ptrExpr}), __detach);`);
  };

  switch (ty.kind) {
    case "TypeRef": {
      if (ty.ctor === "gc" && !ty.params.includes("weak")) {
        emitChild(ty, "p");
      } else if (ty.ctor === "heap") {
        const inner = ctx.resolveType(ty.inner);
        if (inner.kind === "TypeDyn") {
          tLines.push(`  if (p->data_ptr != NULL && p->vtable != NULL && p->vtable->trace_fn != NULL) p->vtable->trace_fn(p->data_ptr, __visit);`);
          dLines.push(`  if (p->data_ptr != NULL && p->vtable != NULL && p->vtable->detach_fn != NULL) p->vtable->detach_fn(p->data_ptr, __detach);`);
        } else if (inner.kind === "TypeFn") {
          // 堆闭包若含强 GC 捕获由其环境描述符负责；v0.2 erased_heap_fn 在此处保守保留钩子
        } else {
          const innerDesc = ctx.lowerLayout(inner);
          tLines.push(`  if (*p != NULL) {`);
          dLines.push(`  if (*p != NULL) {`);
          emitChild(inner, `(${innerDesc.cTypeName}*)(*p)`, "    ");
          tLines.push(`  }`);
          dLines.push(`  }`);
        }
      }
      break;
    }

    case "TypeName": {
      const n = nomName(ty);
      if (n === "Vec") {
        const elemTy = lastTypeArgs(ty)[0]!;
        const ed = ctx.lowerLayout(elemTy);
        if (!ed.isZst && typeMayContainStrongGc(ctx, elemTy)) {
          tLines.push(`  for (intptr_t i = 0; i < p->len; i++) {`);
          dLines.push(`  for (intptr_t i = 0; i < p->len; i++) {`);
          emitChild(elemTy, `&((${ed.cTypeName}*)p->data)[i]`, "    ");
          tLines.push(`  }`);
          dLines.push(`  }`);
        }
      } else if (n === "InlineBuf") {
        const elemTy = lastTypeArgs(ty)[0]!;
        const ed = ctx.lowerLayout(elemTy);
        if (desc.inlineBufHasDataField === true && !ed.isZst && typeMayContainStrongGc(ctx, elemTy)) {
          // 变异锚点 M5（P39-1）：InlineBuf GC 仅扫描 [0, p->len) 活前缀，绝不扫描未初始化尾部
          tLines.push(`  for (intptr_t i = 0; i < (intptr_t)p->len; i++) {`);
          dLines.push(`  for (intptr_t i = 0; i < (intptr_t)p->len; i++) {`);
          emitChild(elemTy, `&p->data[i]`, "    ");
          tLines.push(`  }`);
          dLines.push(`  }`);
        }
      } else if (n === "SlotBuf") {
        const elemTy = lastTypeArgs(ty)[0]!;
        const ed = ctx.lowerLayout(elemTy);
        const stride = ed.isZst ? 0 : ed.cSize;
        if (!ed.isZst && typeMayContainStrongGc(ctx, elemTy)) {
          const loopHead = [
            `  if (p->data != NULL && p->cap > 0) {`,
            `    uint8_t* __occ = (uint8_t*)p->data + (size_t)p->cap * (size_t)${stride}u;`,
            `    for (intptr_t i = 0; i < p->cap; i++) {`,
            `      if (__occ[i]) {`,
          ];
          tLines.push(...loopHead);
          dLines.push(...loopHead);
          emitChild(elemTy, `&((${ed.cTypeName}*)p->data)[i]`, "        ");
          tLines.push(`      }`, `    }`, `  }`);
          dLines.push(`      }`, `    }`, `  }`);
        }
      } else if (ctx.structs.has(n)) {
        const st = ctx.structs.get(n)!;
        const env = new Map<string, TypeExpr>();
        const args = lastTypeArgs(ty);
        st.typeParams.forEach((tp, i) => {
          if (args[i] !== undefined) env.set(tp.name, args[i]!);
        });
        for (const m of st.members) {
          if (m.kind !== "FieldDecl") continue;
          const ft = ctx.substType(m.type, env, null);
          const cf = desc.fields?.find((f) => f.name === m.name);
          if (cf !== undefined && !cf.omittedInC) {
            emitChild(ft, `&p->${cf.cFieldName}`);
          }
        }
      } else if (ctx.enums.has(n)) {
        const en = ctx.enums.get(n)!;
        if (desc.enumHasNonZstPayload && desc.enumVariants !== undefined) {
          const env = new Map<string, TypeExpr>();
          const args = lastTypeArgs(ty);
          en.typeParams.forEach((tp, i) => {
            if (args[i] !== undefined) env.set(tp.name, args[i]!);
          });
          tLines.push(`  switch (p->tag) {`);
          dLines.push(`  switch (p->tag) {`);
          en.variants.forEach((v, vIdx) => {
            const vl = desc.enumVariants![vIdx]!;
            const tStart = tLines.length;
            const dStart = dLines.length;
            tLines.push(`    case ${vl.tagValue}u:`);
            dLines.push(`    case ${vl.tagValue}u:`);
            let hasAny = false;
            if (v.tuplePayload !== null) {
              v.tuplePayload.forEach((pt, fi) => {
                const ft = ctx.substType(pt, env, null);
                const cf = vl.fields.find((f) => f.declIndex === fi);
                if (cf !== undefined && !cf.omittedInC && typeMayContainStrongGc(ctx, ft)) {
                  hasAny = true;
                  emitChild(ft, `&p->u.${vl.cVariantName}.${cf.cFieldName}`, "      ");
                }
              });
            } else if (v.recordPayload !== null) {
              for (const rf of v.recordPayload) {
                const ft = ctx.substType(rf.type, env, null);
                const cf = vl.fields.find((f) => f.name === rf.name);
                if (cf !== undefined && !cf.omittedInC && typeMayContainStrongGc(ctx, ft)) {
                  hasAny = true;
                  emitChild(ft, `&p->u.${vl.cVariantName}.${cf.cFieldName}`, "      ");
                }
              }
            }
            if (hasAny) {
              tLines.push(`      break;`);
              dLines.push(`      break;`);
            } else {
              tLines.length = tStart;
              dLines.length = dStart;
            }
          });
          tLines.push(`    default: break;`, `  }`);
          dLines.push(`    default: break;`, `  }`);
        }
      }
      break;
    }

    case "TypeTuple": {
      ty.items.forEach((it, idx) => {
        const cf = desc.fields?.find((f) => f.declIndex === idx);
        if (cf !== undefined && !cf.omittedInC) {
          emitChild(it, `&p->${cf.cFieldName}`);
        }
      });
      break;
    }

    case "TypeArray": {
      const n = desc.arrayLen ?? 0;
      if (!desc.isZst && n > 0 && typeMayContainStrongGc(ctx, ty.elem)) {
        tLines.push(`  for (size_t i = 0u; i < (size_t)${n}u; i++) {`);
        dLines.push(`  for (size_t i = 0u; i < (size_t)${n}u; i++) {`);
        emitChild(ty.elem, `&p->items[i]`, "    ");
        tLines.push(`  }`);
        dLines.push(`  }`);
      }
      break;
    }

    case "TypeNullable": {
      const inner = ctx.resolveType(ty.inner);
      if (typeMayContainStrongGc(ctx, inner)) {
        const cond = emitNullableIsSomeExpr(ctx, "*p", desc);
        tLines.push(`  if (${cond}) {`);
        dLines.push(`  if (${cond}) {`);
        if (desc.kind === "nullable_tagged") {
          if (!desc.nullableInnerIsZst) emitChild(inner, `&p->val`, "    ");
        } else {
          emitChild(inner, "p", "    ");
        }
        tLines.push(`  }`);
        dLines.push(`  }`);
      }
      break;
    }

    case "TypeResult": {
      if (!ctx.isVoidOrNever(ty.ok) && !desc.resultOkIsVoidOrZst && typeMayContainStrongGc(ctx, ty.ok)) {
        tLines.push(`  if (p->code == 0ULL) {`);
        dLines.push(`  if (p->code == 0ULL) {`);
        emitChild(ty.ok, `&p->u.ok`, "    ");
        tLines.push(`  }`);
        dLines.push(`  }`);
      }
      break;
    }

    default:
      break;
  }

  tLines.push(`}`);
  dLines.push(`}`);
  ctx.bufHelpers.push(tLines.join("\n"));
  ctx.bufHelpers.push(dLines.join("\n"));
  return { traceFn: traceName, detachFn: detachName };
}

/**
 * 为具体单态化托管对象或复合根宿主在 g_jn_gc_type_table[] 中登记并返回规范 typeIdx。
 * 严格遵循 rt_gc.c 两阶段拆解协议：
 *   - drop_fn：仅调用用户自定义 drop(mut self) 钩子（无用户钩子为 NULL）；
 *   - teardown_field_count / teardown_field_fn：结构体的逆序逐字段析构（支持 B3 K7 故障续做）；
 *   - native_teardown_fn：非结构体或补充容器/枚举原生析构；
 *   - trace_fn / detach_fn：仅 MODE >= 2 发射。
 */
export function ensureGcTypeIdx(ctx: C99CodegenCtx, rawTy: TypeExpr, span?: SourceSpan): number {
  if (ctx.buildCfgMacros.JENNY_RT_GC_MODE < 1 || ctx.loweredGc === null) {
    return 0;
  }
  const ty = ctx.substType(rawTy);
  // 校验共用降级层，禁止残留未替换 type_param（设计卡 FC-12）
  const lowerIdx = ctx.loweredGc.lookupTypeIdx(ty);
  const lowerEnt = ctx.loweredGc.typeTable[lowerIdx];
  if (lowerEnt !== undefined && lowerEnt.desc.kind === "type_param") {
    throw new C99CodegenError(
      "GC_UNRESOLVED_TYPE_PARAM",
      `GC 类型表注册遇到未替换类型形参 \`${lowerEnt.desc.paramName}\``,
      span ?? ty.span,
    );
  }

  const desc = ctx.lowerLayout(ty);
  const key = desc.key;
  const cached = ctx.gcTypeIdxByKey.get(key);
  if (cached !== undefined) return cached;

  const idx = ctx.gcTypeEntries.length;
  const typeName = ctx.serializeTypeKey(ty);
  // 占位防递归重复分配索引
  ctx.gcTypeIdxByKey.set(key, idx);
  ctx.gcTypeEntries.push({
    idx,
    key,
    typeName,
    dropFnName: null,
    nativeTeardownFnName: null,
    teardownFieldCount: 0,
    teardownFieldFnName: null,
    traceFnName: null,
    detachFnName: null,
  });

  // 1. 解析用户自定义 drop(mut self) 钩子与逐字段 teardown
  let userDropWrap: string | null = null;
  let nativeTeardownWrap: string | null = null;
  let teardownFieldCount = 0;
  let teardownFieldFnName: string | null = null;

  if (ty.kind === "TypeName" && ctx.structs.has(nomName(ty))) {
    const n = nomName(ty);
    const st = ctx.structs.get(n)!;
    const selfKey = ctx.serializeTypeKey(ty);
    const userDropMono = ctx.mono.fns.find(
      (f) => f.decl.name === "drop" && f.traitKey === null && f.selfType !== null && ctx.serializeTypeKey(f.selfType) === selfKey,
    );
    if (userDropMono !== undefined) {
      const sig = ctx.lowerFnSignature(userDropMono);
      const wrapName = `__jn_gc_udrop_${idx}_${sanitizeCIdent(desc.cTypeName)}`;
      const selfArg = sig.params[0]?.passKind === "by_value"
        ? `*(${desc.cTypeName}*)__raw`
        : `(${desc.cTypeName}*)__raw`;
      ctx.bufHelpers.push(
        `static void ${wrapName}(void* __raw) {`,
        `  if (__raw == NULL) return;`,
        `  ${userDropMono.mangledName}(${selfArg});`,
        `}`,
      );
      userDropWrap = wrapName;
    }

    // 按声明逆序收集全部需析构字段，生成逐字段续做 teardown_field_fn（B3 K7）
    const env = new Map<string, TypeExpr>();
    const args = lastTypeArgs(ty);
    st.typeParams.forEach((tp, i) => {
      if (args[i] !== undefined) env.set(tp.name, args[i]!);
    });
    const dropFields: { readonly cField: string | null; readonly ft: TypeExpr; readonly dropFn: string }[] = [];
    for (let i = st.members.length - 1; i >= 0; i -= 1) {
      const m = st.members[i]!;
      if (m.kind !== "FieldDecl") continue;
      const ft = ctx.substType(m.type, env, null);
      const fDrop = ensureDropFn(ctx, ft);
      if (fDrop === null) continue;
      const cf = desc.fields?.find((f) => f.name === m.name);
      dropFields.push({ cField: cf !== undefined && !cf.omittedInC ? cf.cFieldName : null, ft, dropFn: fDrop });
    }
    if (dropFields.length > 0) {
      teardownFieldCount = dropFields.length;
      const ffn = `__jn_gc_fdrop_${idx}_${sanitizeCIdent(desc.cTypeName)}`;
      ctx.bufCommonExterns.push(`extern void ${ffn}(void* __raw, uint32_t __fi);`);
      const flines: string[] = [
        `void ${ffn}(void* __raw, uint32_t __fi) {`,
        `  if (__raw == NULL) return;`,
        `  ${desc.cTypeName}* p = (${desc.cTypeName}*)__raw;`,
        `  (void)p;`,
        `  switch (__fi) {`,
      ];
      dropFields.forEach((df, fi) => {
        if (df.cField !== null) {
          flines.push(`    case ${fi}u: ${df.dropFn}(&p->${df.cField}); break;`);
        } else {
          const fd = ctx.lowerLayout(df.ft);
          flines.push(`    case ${fi}u: { ${fd.cTypeName} __z = { 0u }; ${df.dropFn}(&__z); } break;`);
        }
      });
      flines.push(`    default: break;`, `  }`, `}`);
      ctx.bufHelpers.push(flines.join("\n"));
      teardownFieldFnName = ffn;
    }
  } else {
    const df = ensureDropFn(ctx, ty);
    if (df !== null) {
      const wrapName = `__jn_gc_ndrop_${idx}_${sanitizeCIdent(desc.cTypeName)}`;
      ctx.bufHelpers.push(
        `static void ${wrapName}(void* __raw) {`,
        `  if (__raw == NULL) return;`,
        `  ${df}((${desc.cTypeName}*)__raw);`,
        `}`,
      );
      nativeTeardownWrap = wrapName;
    }
  }

  // 2. 生成 trace_fn 与 detach_fn（MODE >= 2）
  const { traceFn, detachFn } = ensureGcTraceAndDetachFns(ctx, ty);

  ctx.gcTypeEntries[idx] = {
    idx,
    key,
    typeName,
    dropFnName: userDropWrap ?? nativeTeardownWrap,
    nativeTeardownFnName: nativeTeardownWrap,
    teardownFieldCount,
    teardownFieldFnName,
    traceFnName: traceFn,
    detachFnName: detachFn,
  };
  return idx;
}

/** 为 gc fn(...) 装箱闭包环境注册 GC 类型表条目（含析构与 MODE>=2 追踪/拆边） */
export function registerGcClosureEnvType(ctx: C99CodegenCtx, rec: ClosureRecord): number {
  if (ctx.buildCfgMacros.JENNY_RT_GC_MODE < 1) return 0;
  const key = `closure_env:${rec.envStructName}`;
  const cached = ctx.gcTypeIdxByKey.get(key);
  if (cached !== undefined) return cached;

  const idx = ctx.gcTypeEntries.length;
  ctx.gcTypeIdxByKey.set(key, idx);

  let nativeTeardownWrap: string | null = null;
  const dropCaps = rec.captures.filter((c) => c.dropAction !== "none");
  if (dropCaps.length > 0) {
    const dName = `__jn_gc_cltd_${rec.id}`;
    const dLines: string[] = [
      `static void ${dName}(void* __raw) {`,
      `  if (__raw == NULL) return;`,
      `  ${rec.envStructName}* __e = (${rec.envStructName}*)__raw;`,
    ];
    for (let i = dropCaps.length - 1; i >= 0; i -= 1) {
      const c = dropCaps[i]!;
      const df = ensureDropFn(ctx, c.ty);
      if (df !== null) dLines.push(`  ${df}(&__e->${c.fieldName});`);
    }
    dLines.push(`}`);
    ctx.bufHelpers.push(dLines.join("\n"));
    nativeTeardownWrap = dName;
  }

  let traceFnName: string | null = null;
  let detachFnName: string | null = null;
  if (ctx.buildCfgMacros.JENNY_RT_GC_MODE >= 2) {
    const gcCaps = rec.captures.filter((c) => typeMayContainStrongGc(ctx, c.ty));
    if (gcCaps.length > 0) {
      const tName = `__jn_gc_cltr_${rec.id}`;
      const detName = `__jn_gc_cldt_${rec.id}`;
      const tLines: string[] = [
        `static void ${tName}(void* __raw, jn_gc_visit_fn __visit) {`,
        `  if (__raw == NULL) return;`,
        `  ${rec.envStructName}* __e = (${rec.envStructName}*)__raw;`,
        `  (void)__e; (void)__visit;`,
      ];
      const dtLines: string[] = [
        `static void ${detName}(void* __raw, jn_gc_detach_slot_fn __detach) {`,
        `  if (__raw == NULL) return;`,
        `  ${rec.envStructName}* __e = (${rec.envStructName}*)__raw;`,
        `  (void)__e; (void)__detach;`,
      ];
      for (const c of gcCaps) {
        const ct = ctx.substType(c.ty);
        if (ct.kind === "TypeRef" && ct.ctor === "gc" && !ct.params.includes("weak")) {
          const inn = ctx.resolveType(ct.inner);
          if (inn.kind === "TypeDyn") {
            tLines.push(`  if (__e->${c.fieldName}.data_ptr != NULL) __visit(__e->${c.fieldName}.data_ptr);`);
            dtLines.push(`  if (__e->${c.fieldName}.data_ptr != NULL) { __detach(&__e->${c.fieldName}.data_ptr); __e->${c.fieldName}.vtable = NULL; }`);
          } else if (inn.kind === "TypeFn") {
            tLines.push(`  if (__e->${c.fieldName}.gc_env != NULL) __visit(__e->${c.fieldName}.gc_env);`);
            dtLines.push(`  if (__e->${c.fieldName}.gc_env != NULL) { __detach(&__e->${c.fieldName}.gc_env); __e->${c.fieldName}.call = NULL; }`);
          } else {
            tLines.push(`  if (__e->${c.fieldName} != NULL) __visit(__e->${c.fieldName});`);
            dtLines.push(`  if (__e->${c.fieldName} != NULL) __detach(&__e->${c.fieldName});`);
          }
        } else {
          const sub = ensureGcTraceAndDetachFns(ctx, ct);
          if (sub.traceFn !== null) tLines.push(`  ${sub.traceFn}((void*)&__e->${c.fieldName}, __visit);`);
          if (sub.detachFn !== null) dtLines.push(`  ${sub.detachFn}((void*)&__e->${c.fieldName}, __detach);`);
        }
      }
      tLines.push(`}`);
      dtLines.push(`}`);
      ctx.bufHelpers.push(tLines.join("\n"));
      ctx.bufHelpers.push(dtLines.join("\n"));
      traceFnName = tName;
      detachFnName = detName;
    }
  }

  ctx.gcTypeEntries.push({
    idx,
    key,
    typeName: `gc_fn_env#${rec.id}`,
    dropFnName: nativeTeardownWrap,
    nativeTeardownFnName: nativeTeardownWrap,
    teardownFieldCount: 0,
    teardownFieldFnName: null,
    traceFnName,
    detachFnName,
  });
  return idx;
}

/**
 * 发射 g_jn_gc_type_table[] 与 g_jn_gc_type_table_len（MODE == 0 物理不生成）。
 * 严格遵循 rt_gc.h:68：trace_fn / detach_fn 初始化器包在 #if JENNY_RT_GC_MODE >= JN_GC_MODE_RC_ONLY_DEBUG 内。
 */
export function emitGcTypeTableDef(ctx: C99CodegenCtx): void {
  if (ctx.buildCfgMacros.JENNY_RT_GC_MODE < 1) return;

  // 确保所有需追踪虚表的具体类型都已提前生成 trace_fn / detach_fn（供 emitAllVTables 填充 6 槽头）
  if (ctx.buildCfgMacros.JENNY_RT_GC_MODE >= 2) {
    for (const vt of ctx.mono.vtables) {
      if ((vt.needsTraceFn || vt.needsDetachFn) && vt.concreteType !== undefined) {
        ensureGcTraceAndDetachFns(ctx, vt.concreteType);
      }
    }
  }

  ctx.bufCommonExterns.push(
    `extern const jn_gc_type_desc_t g_jn_gc_type_table[];`,
    `extern const uint32_t g_jn_gc_type_table_len;`,
  );

  const lines: string[] = [
    `const jn_gc_type_desc_t g_jn_gc_type_table[] = {`,
  ];
  for (const ent of ctx.gcTypeEntries) {
    const tName = cStringLiteral(ent.typeName);
    const dFn = ent.dropFnName ?? "NULL";
    const nFn = ent.nativeTeardownFnName ?? "NULL";
    const fCnt = `${ent.teardownFieldCount}u`;
    const fFn = ent.teardownFieldFnName ?? "NULL";
    lines.push(`  {`);
    lines.push(`    .type_name = ${tName},`);
    lines.push(`    .drop_fn = ${dFn},`);
    lines.push(`    .native_teardown_fn = ${nFn},`);
    lines.push(`    .teardown_field_count = ${fCnt},`);
    lines.push(`    .teardown_field_fn = ${fFn},`);
    lines.push(`#if JENNY_RT_GC_MODE >= JN_GC_MODE_RC_ONLY_DEBUG`);
    lines.push(`    .trace_fn = ${ent.traceFnName ?? "NULL"},`);
    lines.push(`    .detach_fn = ${ent.detachFnName ?? "NULL"},`);
    lines.push(`#endif`);
    lines.push(`  },`);
  }
  lines.push(`};`);
  lines.push(`const uint32_t g_jn_gc_type_table_len = ${ctx.gcTypeEntries.length}u;`);
  ctx.bufVtables.push(lines.join("\n"));
}

/** 编译期字段穷尽守卫（FC-13）：FnShadowPlan 增删任意字段立即令 tsc (E19) 编译失败 */
export const FN_SHADOW_PLAN_CONSUMED_KEYS: Readonly<Record<keyof FnShadowPlan, true>> = {
  fnName: true,
  needsShadowFrame: true,
  directSlots: true,
  compositeRoots: true,
  returnTransitRoot: true,
  tempRootByExpr: true,
  ownConsumedArgExprs: true,
  safepoints: true,
  nullifyPoints: true,
};

function assertNeverShadow(x: never, label: string): never {
  throw new C99CodegenError("GC_SHADOW_PLAN_UNSUPPORTED_VARIANT", `未覆盖的 ${label} 枚举变体：${String(x)}`);
}

/** 校验 RootSlotRef 下标不越界（FC-14 失败关闭） */
function validateRootSlotRef(plan: FnShadowPlan, ref: RootSlotRef, label: string, span?: SourceSpan): void {
  switch (ref.kind) {
    case "direct":
      if (ref.slotIdx < 0 || ref.slotIdx >= plan.directSlots.length) {
        throw new C99CodegenError(
          "GC_SHADOW_PLAN_INVALID_REF",
          `${plan.fnName} 的 ${label} direct 槽索引越界：${ref.slotIdx} >= ${plan.directSlots.length}`,
          span,
        );
      }
      return;
    case "composite":
      if (ref.rootSlotId < 0 || ref.rootSlotId >= plan.compositeRoots.length) {
        throw new C99CodegenError(
          "GC_SHADOW_PLAN_INVALID_REF",
          `${plan.fnName} 的 ${label} composite 根索引越界：${ref.rootSlotId} >= ${plan.compositeRoots.length}`,
          span,
        );
      }
      return;
    default:
      assertNeverShadow(ref, "RootSlotRef.kind");
  }
}

/**
 * 统一编译 FnShadowPlan 全部 9 个字段、8 类 ShadowSlotKind、4 类 CompositeRoot.hostKind、
 * 5 类 SafepointReason、3 类 NullifyReason 为单一消费索引（FC-13/FC-14）。
 */
export function compileShadowPlanIndex(plan: FnShadowPlan | null): C99ShadowPlanIndex | null {
  if (plan === null) return null;
  // 锚定 FN_SHADOW_PLAN_CONSUMED_KEYS，确保编译期与运行期键集一致
  void FN_SHADOW_PLAN_CONSUMED_KEYS;

  const paramSlotByNode = new Map<object, RootSlotRef>();
  const paramSlotByName = new Map<string, RootSlotRef>();
  const localSlotByNode = new Map<object, Map<string, RootSlotRef>>();
  const tempSlotByNode = new Map<object, RootSlotRef>();
  const kaSlotsByNode = new Map<object, ShadowSlotSpec[]>();
  const closureRootByNode = new Map<object, CompositeRootSpec>();
  const safepointByNode = new Map<object, SafepointSite[]>();
  const safepointsByReason = new Map<SafepointReason, SafepointSite[]>();
  const nullifyByNode = new Map<object, ShadowNullifyPoint[]>();

  const addLocalSlot = (node: object, name: string, ref: RootSlotRef): void => {
    let inner = localSlotByNode.get(node);
    if (inner === undefined) {
      inner = new Map<string, RootSlotRef>();
      localSlotByNode.set(node, inner);
    }
    inner.set(name, ref);
  };

  // 1) directSlots：穷尽分发全部 8 类 ShadowSlotKind
  for (const s of plan.directSlots) {
    const ref: RootSlotRef = { kind: "direct", slotIdx: s.slotIdx };
    validateRootSlotRef(plan, ref, `directSlots[${s.slotIdx}]`, s.span);
    const kind: ShadowSlotKind = s.kind;
    switch (kind) {
      case "direct_param":
        if (s.astNode !== null) paramSlotByNode.set(s.astNode, ref);
        paramSlotByName.set(s.name, ref);
        break;
      case "direct_local":
        if (s.astNode !== null) addLocalSlot(s.astNode, s.name, ref);
        break;
      case "temp_arg":
      case "temp_recv":
      case "temp_ctor_field":
      case "temp_host":
        if (s.astNode !== null) tempSlotByNode.set(s.astNode, ref);
        break;
      case "temp_ret":
        // 由 returnTransitRoot 统一消费
        break;
      case "temp_ka_guard":
        if (s.astNode !== null) {
          const arr = kaSlotsByNode.get(s.astNode) ?? [];
          arr.push(s);
          kaSlotsByNode.set(s.astNode, arr);
        }
        break;
      default:
        assertNeverShadow(kind, "ShadowSlotKind");
    }
  }

  // 2) compositeRoots：穷尽分发全部 4 类 hostKind
  for (const c of plan.compositeRoots) {
    const ref: RootSlotRef = { kind: "composite", rootSlotId: c.rootSlotId };
    validateRootSlotRef(plan, ref, `compositeRoots[${c.rootSlotId}]`, c.span);
    const hk: CompositeRootSpec["hostKind"] = c.hostKind;
    switch (hk) {
      case "stack_param":
        paramSlotByNode.set(c.astNode, ref);
        paramSlotByName.set(c.name, ref);
        break;
      case "stack_local":
        addLocalSlot(c.astNode, c.name, ref);
        break;
      case "stack_temp":
        if (c.name !== "__ret_slot") {
          tempSlotByNode.set(c.astNode, ref);
        }
        break;
      case "stack_closure_env":
        closureRootByNode.set(c.astNode, c);
        break;
      default:
        assertNeverShadow(hk, "CompositeRootSpec.hostKind");
    }
  }

  // 3) returnTransitRoot
  if (plan.returnTransitRoot !== null) {
    validateRootSlotRef(plan, plan.returnTransitRoot, "returnTransitRoot");
  }

  // 4) tempRootByExpr（排除由 kaSlotsByNode 专管的 temp_ka_guard）
  for (const [expr, ref] of plan.tempRootByExpr) {
    validateRootSlotRef(plan, ref, "tempRootByExpr", expr.span);
    if (ref.kind === "direct" && plan.directSlots[ref.slotIdx]?.kind === "temp_ka_guard") continue;
    if (!tempSlotByNode.has(expr)) {
      tempSlotByNode.set(expr, ref);
    }
  }

  // 5) safepoints：穷尽分发全部 5 类 SafepointReason
  for (const sp of plan.safepoints) {
    const r: SafepointReason = sp.reason;
    switch (r) {
      case "gc_alloc":
      case "call":
      case "user_op":
      case "for_iter":
      case "user_drop_hook":
        break;
      default:
        assertNeverShadow(r, "SafepointReason");
    }
    const byNode = safepointByNode.get(sp.astNode) ?? [];
    byNode.push(sp);
    safepointByNode.set(sp.astNode, byNode);
    const byReason = safepointsByReason.get(sp.reason) ?? [];
    byReason.push(sp);
    safepointsByReason.set(sp.reason, byReason);
  }

  // 6) nullifyPoints：穷尽分发全部 3 类 NullifyReason
  for (const pt of plan.nullifyPoints) {
    validateRootSlotRef(plan, pt.target, `nullifyPoints(${pt.reason}:${pt.name})`, pt.span);
    const nr: NullifyReason = pt.reason;
    switch (nr) {
      case "own_move":
      case "overwrite":
      case "explicit_drop":
        break;
      default:
        assertNeverShadow(nr, "NullifyReason");
    }
    const list = nullifyByNode.get(pt.astNode) ?? [];
    list.push(pt);
    nullifyByNode.set(pt.astNode, list);
  }

  return {
    plan,
    fnName: plan.fnName,
    needsShadowFrame: plan.needsShadowFrame,
    paramSlotByNode,
    paramSlotByName,
    localSlotByNode,
    tempSlotByNode,
    kaSlotsByNode,
    closureRootByNode,
    returnTransitRoot: plan.returnTransitRoot,
    ownConsumedArgExprs: plan.ownConsumedArgExprs,
    safepointByNode,
    safepointsByReason,
    nullifyByNode,
    emittedExprs: new Set<Expr>(),
    anchoredTempNodes: new Set<object>(),
    consumedDirectSlotIndices: new Set<number>(),
    consumedCompositeRootIds: new Set<number>(),
    consumedSafepointSites: new Set<SafepointSite>(),
    consumedNullifyPoints: new Set<ShadowNullifyPoint>(),
    returnTransitConsumed: false,
  };
}

/** 函数体发射完成后执行运行期记账闭环校验（含全 GC 模式下的重复 emitExpr 失败关闭守卫，防 RR1/RR3/RR4） */
export function verifyShadowPlanClosure(ctx: C99CodegenCtx, fnState: ActiveFnState): void {
  if (fnState.duplicateEmittedExprs.length > 0) {
    const first = fnState.duplicateEmittedExprs[0]!;
    throw new C99CodegenError(
      "GC_EXPR_DUPLICATE_EMIT",
      `函数 \`${fnState.fnName}\` 对同一函数体表达式节点（${first.kind}）重复调用了 emitExpr（共 ${fnState.duplicateEmittedExprs.length} 次），严禁重求值`,
      first.span,
    );
  }
  const idx = fnState.gcShadowIndex;
  if (ctx.buildCfgMacros.JENNY_RT_GC_MODE !== 3 || idx === null) return;

  for (const [node, ref] of idx.tempSlotByNode) {
    if (idx.emittedExprs.has(node as Expr) && !idx.anchoredTempNodes.has(node)) {
      const sp = (node as { span?: SourceSpan }).span;
      throw new C99CodegenError(
        "GC_SHADOW_PLAN_UNCONSUMED",
        `函数 \`${fnState.fnName}\` 的 FnShadowPlan 临时根（${ref.kind === "direct" ? `direct#${ref.slotIdx}` : `composite#${ref.rootSlotId}`}）已被 emitExpr 发射却未锚定到影子槽或复合根`,
        sp,
      );
    }
  }

  ctx.shadowPlanCoverages.push({
    fnName: idx.fnName,
    directSlotCount: idx.plan.directSlots.length,
    consumedDirectSlots: idx.consumedDirectSlotIndices.size,
    compositeRootCount: idx.plan.compositeRoots.length,
    consumedCompositeRoots: idx.consumedCompositeRootIds.size,
    tempRootCount: idx.tempSlotByNode.size,
    anchoredTempRoots: idx.anchoredTempNodes.size,
    safepointCount: idx.plan.safepoints.length,
    consumedSafepoints: idx.consumedSafepointSites.size,
    nullifyCount: idx.plan.nullifyPoints.length,
    consumedNullifies: idx.consumedNullifyPoints.size,
    hasReturnTransit: idx.returnTransitRoot !== null,
    returnTransitConsumed: idx.returnTransitConsumed,
  });
}

/** 仅在 MODE == 3 且开启 --gc-audit=stress (JENNY_RT_AUDIT_GC == 1) 时在安全点触发四项真值审计 */
export function emitGcSafepointAuditIfEnabled(ctx: C99CodegenCtx, siteLit: string): void {
  if (ctx.buildCfgMacros.JENNY_RT_GC_MODE !== 3 || ctx.buildCfgMacros.JENNY_RT_AUDIT_GC !== 1) return;
  const r = ctx.nextTmp("__gcaud_");
  ctx.emitLine(`{ jn_gc_audit_report_t ${r} = __jn_gc_safepoint_audit(${siteLit}); if (!${r}.ok) __jn_fault_fatal(JN_FAULT_CONTRACT_VIOLATION, ${r}.first_violation_code != NULL ? ${r}.first_violation_code : "gc safepoint audit failed", ${siteLit}); }`);
}

/** 按 FnShadowPlan.safepoints 在指定 AST 节点与原因处登记消费并按需触发压力档安全点审计 */
export function emitGcSafepointAuditForNode(
  ctx: C99CodegenCtx,
  astNode: object | null,
  reason: SafepointReason,
  siteLit: string,
  alwaysAuditWhenStress = false,
): void {
  if (ctx.buildCfgMacros.JENNY_RT_GC_MODE !== 3) return;
  const idx = ctx.activeFn?.gcShadowIndex ?? null;
  let matched = false;
  if (idx !== null && astNode !== null) {
    const sites = idx.safepointByNode.get(astNode);
    if (sites !== undefined) {
      for (const sp of sites) {
        if (sp.reason === reason) {
          idx.consumedSafepointSites.add(sp);
          matched = true;
        }
      }
    }
  }
  if (matched || alwaysAuditWhenStress) {
    emitGcSafepointAuditIfEnabled(ctx, siteLit);
  }
}

/** 标记指定 reason 下的用户 drop 钩子安全点（作用域出口按词法名登记，astNode 为 DropScope 记录） */
export function emitGcUserDropSafepointAudit(
  ctx: C99CodegenCtx,
  astNode: object | null,
  siteLit: string,
): void {
  if (ctx.buildCfgMacros.JENNY_RT_GC_MODE !== 3) return;
  const idx = ctx.activeFn?.gcShadowIndex ?? null;
  if (idx !== null) {
    if (astNode !== null) {
      const sites = idx.safepointByNode.get(astNode);
      if (sites !== undefined) {
        for (const sp of sites) {
          if (sp.reason === "user_drop_hook") idx.consumedSafepointSites.add(sp);
        }
      }
    } else {
      for (const sp of idx.safepointsByReason.get("user_drop_hook") ?? []) {
        if (sp.detail.startsWith("scope_exit drop ")) idx.consumedSafepointSites.add(sp);
      }
    }
  }
  emitGcSafepointAuditIfEnabled(ctx, siteLit);
}

/** 查询表达式实参是否位于 FnShadowPlan.ownConsumedArgExprs（未显式写 own 的 own 形参右值） */
export function isOwnConsumedArgExpr(ctx: C99CodegenCtx, expr: Expr): boolean {
  return ctx.activeFn?.gcShadowIndex?.ownConsumedArgExprs.has(expr) === true;
}

/** 在 MODE == 3 下按精确槽位索引写入影子帧槽并记账 */
export function emitGcShadowSetSlot(ctx: C99CodegenCtx, slotIdx: number, ptrExpr: string, siteLit: string): void {
  if (ctx.buildCfgMacros.JENNY_RT_GC_MODE !== 3) return;
  const fn = ctx.activeFn;
  if (fn === null || fn.gcShadowIndex === null || !fn.gcShadowIndex.needsShadowFrame) return;
  fn.gcShadowIndex.consumedDirectSlotIndices.add(slotIdx);
  ctx.emitLine(`if (__fr.__gc_sf_active) __jn_gc_shadow_set(&__fr.__gc_sf, ${slotIdx}u, (void*)(${ptrExpr}), ${siteLit});`);
}

/** 在 MODE == 3 下为形参绑定 FnShadowPlan 指定的 direct_param 槽或 stack_param 复合根 */
export function bindParamGcRoot(
  ctx: C99CodegenCtx,
  paramDecl: object | undefined,
  name: string,
  valExpr: string,
  addrExpr: string,
  ty: TypeExpr,
  frameFieldName: string | null,
  siteLit: string,
): RootSlotRef | null {
  if (ctx.buildCfgMacros.JENNY_RT_GC_MODE !== 3) return null;
  const fn = ctx.activeFn;
  const idx = fn?.gcShadowIndex ?? null;
  if (fn === null || idx === null) return null;
  const ref = (paramDecl !== undefined ? idx.paramSlotByNode.get(paramDecl) : undefined) ?? idx.paramSlotByName.get(name);
  if (ref === undefined) return null;

  switch (ref.kind) {
    case "direct": {
      emitGcShadowSetSlot(ctx, ref.slotIdx, extractGcRawPtrExpr(ctx, valExpr, ty), siteLit);
      if (frameFieldName !== null) {
        const fs = fn.frameSlots.find((f) => f.fieldName === frameFieldName);
        if (fs !== undefined) fs.gcShadowSlotIdx = ref.slotIdx;
      }
      return ref;
    }
    case "composite": {
      const cr = emitGcCompRootLinkWithId(ctx, ref.rootSlotId, name, addrExpr, ty, "JN_GC_HOST_STACK_PARAM", siteLit);
      if (cr !== null && frameFieldName !== null) {
        const fs = fn.frameSlots.find((f) => f.fieldName === frameFieldName);
        if (fs !== undefined) {
          fs.gcCompRootAccessExpr = cr.accessExpr;
          fs.gcCompRootAliveFlagExpr = cr.aliveFlagExpr;
        }
      }
      return ref;
    }
    default:
      assertNeverShadow(ref, "RootSlotRef.kind");
  }
}

/** 在 MODE == 3 下为局部变量或模式绑定挂接 FnShadowPlan 指定的 direct_local 槽或 stack_local 复合根 */
export function bindLocalGcRoot(
  ctx: C99CodegenCtx,
  astNode: object | null,
  name: string,
  valExpr: string,
  addrExpr: string,
  ty: TypeExpr,
  frameFieldName: string | null,
  siteLit: string,
): RootSlotRef | null {
  if (ctx.buildCfgMacros.JENNY_RT_GC_MODE !== 3) return null;
  const fn = ctx.activeFn;
  const idx = fn?.gcShadowIndex ?? null;
  if (fn === null || idx === null || astNode === null) return null;
  const ref = idx.localSlotByNode.get(astNode)?.get(name);
  if (ref === undefined) return null;

  switch (ref.kind) {
    case "direct": {
      emitGcShadowSetSlot(ctx, ref.slotIdx, extractGcRawPtrExpr(ctx, valExpr, ty), siteLit);
      if (frameFieldName !== null) {
        const fs = fn.frameSlots.find((f) => f.fieldName === frameFieldName);
        if (fs !== undefined) fs.gcShadowSlotIdx = ref.slotIdx;
      }
      return ref;
    }
    case "composite": {
      const cr = emitGcCompRootLinkWithId(ctx, ref.rootSlotId, name, addrExpr, ty, "JN_GC_HOST_STACK_LOCAL", siteLit);
      if (cr !== null && frameFieldName !== null) {
        const fs = fn.frameSlots.find((f) => f.fieldName === frameFieldName);
        if (fs !== undefined) {
          fs.gcCompRootAccessExpr = cr.accessExpr;
          fs.gcCompRootAliveFlagExpr = cr.aliveFlagExpr;
        }
      }
      return ref;
    }
    default:
      assertNeverShadow(ref, "RootSlotRef.kind");
  }
}

/** 在 MODE == 3 下为栈闭包环境绑定 FnShadowPlan.compositeRoots(stack_closure_env) */
export function bindClosureEnvGcRoot(
  ctx: C99CodegenCtx,
  closureExpr: ClosureExpr,
  envAccessExpr: string,
  envStructName: string,
  envTypeIdx: number,
  siteLit: string,
): C99CompRootBinding | null {
  if (ctx.buildCfgMacros.JENNY_RT_GC_MODE !== 3) return null;
  const fn = ctx.activeFn;
  const idx = fn?.gcShadowIndex ?? null;
  if (fn === null || idx === null) return null;
  const spec = idx.closureRootByNode.get(closureExpr);
  const rootSlotId = spec?.rootSlotId ?? null;
  const crSlot = ctx.allocCustomFrameSlot(`clcr_${envStructName}`, "jn_gc_comp_root_t", "__jn_gc_comp_cleanup", false);
  ctx.emitLine(
    `__jn_gc_comp_link(&(${crSlot.accessExpr}), (void*)&(${envAccessExpr}), (int32_t)${envTypeIdx}, JN_GC_HOST_STACK_CLOSURE_ENV, ${cStringLiteral(envStructName)}, ${siteLit});`,
  );
  ctx.emitLine(`${crSlot.aliveFlagExpr} = true;`);
  const binding: C99CompRootBinding = {
    rootSlotId,
    fieldName: crSlot.fieldName,
    accessExpr: crSlot.accessExpr,
    aliveFlagExpr: crSlot.aliveFlagExpr,
  };
  if (rootSlotId !== null) {
    fn.gcCompRootBySlotId.set(rootSlotId, binding);
    idx.consumedCompositeRootIds.add(rootSlotId);
  }
  const envField = envAccessExpr.replace(/^__fr\./, "");
  const envFs = fn.frameSlots.find((f) => f.fieldName === envField);
  if (envFs !== undefined) {
    envFs.gcCompRootAccessExpr = binding.accessExpr;
    envFs.gcCompRootAliveFlagExpr = binding.aliveFlagExpr;
  }
  fn.gcCompRootFieldNames.push(crSlot.fieldName);
  return binding;
}

/** 在 MODE == 3 下消费 FnShadowPlan.nullifyPoints，将指定 AST 节点上的死槽置 NULL / 复合根按 rootSlotId 精准摘链 */
export function emitGcNullifyPointsForNode(
  ctx: C99CodegenCtx,
  astNode: object,
  siteLit: string,
  reasonFilter?: NullifyReason,
): boolean {
  if (ctx.buildCfgMacros.JENNY_RT_GC_MODE !== 3) return false;
  const fn = ctx.activeFn;
  const idx = fn?.gcShadowIndex ?? null;
  if (fn === null || idx === null) return false;
  const pts = idx.nullifyByNode.get(astNode);
  if (pts === undefined || pts.length === 0) return false;
  let emitted = false;
  for (const pt of pts) {
    if (reasonFilter !== undefined && pt.reason !== reasonFilter) continue;
    idx.consumedNullifyPoints.add(pt);
    switch (pt.target.kind) {
      case "direct":
        if (idx.needsShadowFrame) {
          emitGcShadowSetSlot(ctx, pt.target.slotIdx, "NULL", siteLit);
          emitted = true;
        }
        break;
      case "composite":
        emitGcCompRootUnlinkBySlotId(ctx, pt.target.rootSlotId, siteLit);
        emitted = true;
        break;
      default:
        assertNeverShadow(pt.target, "RootSlotRef.kind");
    }
  }
  return emitted;
}

/** 在 MODE == 3 下消费 FnShadowPlan.nullifyPoints(overwrite)，按精确 slotIdx 写穿刷新影子槽 */
export function emitGcOverwriteRefreshForNode(
  ctx: C99CodegenCtx,
  astNode: object,
  newPtrExpr: string,
  siteLit: string,
): boolean {
  if (ctx.buildCfgMacros.JENNY_RT_GC_MODE !== 3) return false;
  const fn = ctx.activeFn;
  const idx = fn?.gcShadowIndex ?? null;
  if (fn === null || idx === null) return false;
  const pts = idx.nullifyByNode.get(astNode);
  if (pts === undefined || pts.length === 0) return false;
  let emitted = false;
  for (const pt of pts) {
    if (pt.reason !== "overwrite") continue;
    idx.consumedNullifyPoints.add(pt);
    if (pt.target.kind === "direct" && idx.needsShadowFrame) {
      emitGcShadowSetSlot(ctx, pt.target.slotIdx, newPtrExpr, siteLit);
      emitted = true;
    } else if (pt.target.kind === "composite") {
      // 复合根指向原局部帧槽地址本身，覆盖写入已原地更新其内容，仅记账
      emitted = true;
    }
  }
  return emitted;
}

/** 在 MODE == 3 下将复合根宿主地址链入双链表（按 rootSlotId 精确登记，并托管至 __fr 清理帧保证异常拆栈摘链） */
export function emitGcCompRootLinkWithId(
  ctx: C99CodegenCtx,
  rootSlotId: number | null,
  localName: string,
  hostAddrExpr: string,
  hostTy: TypeExpr,
  hostKind: "JN_GC_HOST_STACK_LOCAL" | "JN_GC_HOST_STACK_PARAM" | "JN_GC_HOST_STACK_TEMP" | "JN_GC_HOST_STACK_CLOSURE_ENV",
  siteLit: string,
  scopeDepthOverride?: number,
): C99CompRootBinding | null {
  if (ctx.buildCfgMacros.JENNY_RT_GC_MODE !== 3) return null;
  const fn = ctx.activeFn;
  if (fn === null || !typeMayContainStrongGc(ctx, hostTy)) return null;
  // 若直接就是裸强 gc 指针（走影子帧直接槽），不重复挂复合根
  const st = ctx.substType(hostTy);
  if (st.kind === "TypeRef" && st.ctor === "gc" && !st.params.includes("weak")) return null;
  if (st.kind === "TypeNullable" && st.inner.kind === "TypeRef" && st.inner.ctor === "gc" && !st.inner.params.includes("weak")) return null;

  const typeIdx = ensureGcTypeIdx(ctx, st);
  const slot = ctx.allocCustomFrameSlot(
    `cr_${localName}`,
    "jn_gc_comp_root_t",
    "__jn_gc_comp_cleanup",
    hostKind === "JN_GC_HOST_STACK_TEMP" && scopeDepthOverride === undefined,
    scopeDepthOverride,
  );
  ctx.emitLine(`__jn_gc_comp_link(&(${slot.accessExpr}), (void*)(${hostAddrExpr}), (int32_t)${typeIdx}, ${hostKind}, ${cStringLiteral(localName)}, ${siteLit});`);
  ctx.emitLine(`${slot.aliveFlagExpr} = true;`);
  const binding: C99CompRootBinding = {
    rootSlotId,
    fieldName: slot.fieldName,
    accessExpr: slot.accessExpr,
    aliveFlagExpr: slot.aliveFlagExpr,
  };
  if (rootSlotId !== null) {
    fn.gcCompRootBySlotId.set(rootSlotId, binding);
    fn.gcShadowIndex?.consumedCompositeRootIds.add(rootSlotId);
  }
  fn.gcCompRootFieldNames.push(slot.fieldName);
  return binding;
}

/** 在 MODE == 3 下按精确 rootSlotId 提前摘除复合根（如 own 移出 / drop / 模式消费） */
export function emitGcCompRootUnlinkBySlotId(ctx: C99CodegenCtx, rootSlotId: number, siteLit: string): void {
  if (ctx.buildCfgMacros.JENNY_RT_GC_MODE !== 3) return;
  const fn = ctx.activeFn;
  if (fn === null) return;
  const binding = fn.gcCompRootBySlotId.get(rootSlotId);
  if (binding === undefined) return;
  ctx.emitLine(
    `if (${binding.aliveFlagExpr}) { ${binding.aliveFlagExpr} = false; if (!(${binding.accessExpr}).unlinked) __jn_gc_comp_unlink(&(${binding.accessExpr}), ${siteLit}); }`,
  );
}

/** 在 MODE == 3 下按 LocalBindingInfo.gcRootRef 精准清零/摘链（用于无 nullifyPoints 语义的合法局部刷新） */
export function emitGcClearRootRef(ctx: C99CodegenCtx, ref: RootSlotRef | null | undefined, siteLit: string): void {
  if (ctx.buildCfgMacros.JENNY_RT_GC_MODE !== 3 || ref === null || ref === undefined) return;
  switch (ref.kind) {
    case "direct":
      emitGcShadowSetSlot(ctx, ref.slotIdx, "NULL", siteLit);
      return;
    case "composite":
      emitGcCompRootUnlinkBySlotId(ctx, ref.rootSlotId, siteLit);
      return;
    default:
      assertNeverShadow(ref, "RootSlotRef.kind");
  }
}

/** 在 MODE >= 1 下进入 KA/KB 守卫并挂入清理帧；MODE == 3 且命中 temp_ka_guard 时同步写入 KA 影子槽 */
export function emitGcGuardEnterSlot(
  ctx: C99CodegenCtx,
  gcObjExpr: string,
  mode: "JN_GC_GUARD_READ" | "JN_GC_GUARD_RESERVE" | "JN_GC_GUARD_WRITE",
  siteLit: string,
  isTemp = true,
  kaAstNode?: object,
): { readonly accessExpr: string; readonly aliveFlagExpr: string } | null {
  if (ctx.buildCfgMacros.JENNY_RT_GC_MODE < 1) return null;
  const slot = ctx.allocCustomFrameSlot("gcgrd", "jn_gc_guard_t", "__jn_gc_guard_cleanup", isTemp);
  ctx.emitLine(`${slot.accessExpr} = __jn_gc_guard_enter((void*)(${gcObjExpr}), ${mode}, ${siteLit});`);
  ctx.emitLine(`${slot.aliveFlagExpr} = true;`);
  if (ctx.buildCfgMacros.JENNY_RT_GC_MODE === 3 && kaAstNode !== undefined) {
    const fn = ctx.activeFn;
    const kaSlots = fn?.gcShadowIndex?.kaSlotsByNode.get(kaAstNode);
    if (fn !== null && kaSlots !== undefined && kaSlots.length > 0) {
      // 取首个未占用的 KA 槽（若同一节点有多条 KA 守卫）
      const chosen = kaSlots.find((ks) => !fn.gcShadowIndex!.consumedDirectSlotIndices.has(ks.slotIdx)) ?? kaSlots[0]!;
      emitGcShadowSetSlot(ctx, chosen.slotIdx, `(void*)(${gcObjExpr})`, siteLit);
      const fs = fn.frameSlots.find((f) => f.fieldName === slot.fieldName);
      if (fs !== undefined) fs.gcShadowSlotIdx = chosen.slotIdx;
    }
  }
  return { accessExpr: slot.accessExpr, aliveFlagExpr: slot.aliveFlagExpr };
}

/** 在 MODE >= 1 下将已进入的 Reserve 守卫升级为 Write（两阶段守卫第二阶段，设计卡 FC-6） */
export function emitGcGuardUpgradeSlot(
  ctx: C99CodegenCtx,
  guardAccessExpr: string,
  siteLit: string,
): void {
  if (ctx.buildCfgMacros.JENNY_RT_GC_MODE < 1) return;
  ctx.emitLine(`__jn_gc_guard_upgrade(&(${guardAccessExpr}), ${siteLit});`);
}

/** 在 MODE >= 1 下执行 KB 写检查点（若撞活跃读/写守卫立即报 RUNTIME_BORROW_VIOLATION） */
export function emitGcWriteCheck(ctx: C99CodegenCtx, gcObjExpr: string, siteLit: string): void {
  if (ctx.buildCfgMacros.JENNY_RT_GC_MODE < 1) return;
  ctx.emitLine(`__jn_gc_write_check((void*)(${gcObjExpr}), ${siteLit});`);
}

/** 判断类型是否为强 gc 引用（含可空 gc? T、gc dyn、gc fn） */
export function isStrongGcType(ctx: C99CodegenCtx, rawTy: TypeExpr): boolean {
  const ty = ctx.substType(rawTy);
  if (ty.kind === "TypeRef" && ty.ctor === "gc" && !ty.params.includes("weak")) return true;
  if (ty.kind === "TypeNullable") return isStrongGcType(ctx, ty.inner);
  return false;
}

/** 从强 gc 值（gc T / gc dyn / gc fn）提取原始 GC 载荷指针表达式 */
export function extractGcRawPtrExpr(ctx: C99CodegenCtx, valExpr: string, rawTy: TypeExpr): string {
  const ty = ctx.substType(rawTy);
  if (ty.kind === "TypeRef" && ty.ctor === "gc" && !ty.params.includes("weak")) {
    const inner = ctx.resolveType(ty.inner);
    if (inner.kind === "TypeDyn") return `(${valExpr}).data_ptr`;
    if (inner.kind === "TypeFn") return `(${valExpr}).gc_env`;
    return `(void*)(${valExpr})`;
  }
  if (ty.kind === "TypeNullable") {
    return extractGcRawPtrExpr(ctx, valExpr, ty.inner);
  }
  return `(void*)(${valExpr})`;
}
