// ============================================================================
// backend/c99/emit_const —— 编译期折叠常量值 ConstVal → C99 逐位无损发射（S3-Spin-3；R19 §3）
//
// 职责：
//   1. 将统一 ConstEval 引擎写回 AST 的 `ConstVal` 直接发射为 C99 表达式/局部复合值，
//      绝不重新求值编译期表达式；
//   2. 浮点经 `__jn_const_f32_bits` / `__jn_const_f64_bits`（`memcpy` 零严格别名 UB）
//      逐位构造，保证 -0.0、±Inf、次正规数与静默正 NaN 与 jrt 0 ULP 一致；
//   3. 覆盖全部可提升值域 `(TrivialCopy ∧ ¬IsView) ∨ literal`（含 32/64 位整型边界、
//      `T?`、`[N]T` / `arr_fill`、元组、纯值结构体与纯值枚举）。
// ============================================================================

import { lastTypeArgs, type FieldDecl, type TypeExpr } from "../../core/ast.ts";
import type { ConstVal } from "../../core/const_val.ts";
import type { SourceSpan } from "../../frontend/span.ts";
import { nomName } from "../../sema/type_names.ts";
import { type C99CodegenCtx, type EmittedVal } from "./context.ts";
import { makeVoidVal } from "./emit_common.ts";
import { emitNullableNullExpr, emitNullableWrapExpr } from "./emit_decl.ts";
import { C99CodegenError } from "./types.ts";

const I64_MIN = -9223372036854775808n;
const I32_MIN = -2147483648n;

function formatConstIntC(v: bigint, tyName: string, cTypeName: string, ptrBytes: 4 | 8): string {
  switch (tyName) {
    case "i64":
      return v === I64_MIN ? "INT64_MIN" : `((int64_t)${v}LL)`;
    case "u64":
      return `((uint64_t)${v}ULL)`;
    case "i32":
      return v === I32_MIN ? "INT32_MIN" : `((int32_t)${v})`;
    case "u32":
      return `((uint32_t)${v}u)`;
    case "i8":
    case "i16":
    case "u8":
    case "u16":
      return `((${cTypeName})${v})`;
    case "isize":
      if (ptrBytes === 4) {
        return v === I32_MIN ? "((jn_isize_t)INT32_MIN)" : `((jn_isize_t)${v})`;
      }
      return v === I64_MIN ? "((jn_isize_t)INT64_MIN)" : `((jn_isize_t)${v}LL)`;
    case "usize":
      return ptrBytes === 4 ? `((jn_usize_t)${v}u)` : `((jn_usize_t)${v}ULL)`;
    default:
      if (v === I64_MIN) return `((${cTypeName})INT64_MIN)`;
      return v < 0n ? `((${cTypeName})${v}LL)` : `((${cTypeName})${v}ULL)`;
  }
}

export function emitConstValC99(
  ctx: C99CodegenCtx,
  val: ConstVal,
  rawTy: TypeExpr,
  span: SourceSpan,
): EmittedVal {
  const ty = ctx.substType(rawTy);
  const desc = ctx.lowerLayout(ty);

  switch (val.kind) {
    case "int": {
      const tyName = ty.kind === "TypeName" && ty.path.length === 1 ? ty.path[0]! : (val.ty ?? "i64");
      const expr = formatConstIntC(val.v, tyName, desc.cTypeName, ctx.ptrBytes);
      return { expr, ty, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
    }

    case "float": {
      const isF32 = (ty.kind === "TypeName" && ty.path.length === 1 && ty.path[0] === "f32") || (val.ty === "f32" && desc.cTypeName === "float");
      if (isF32) {
        const hex = (val.bits & 0xffff_ffffn).toString(16);
        return {
          expr: `__jn_const_f32_bits(0x${hex}u)`,
          ty,
          tempAliveFlag: null,
          addrExpr: null,
          sourceLocalAliveFlag: null,
        };
      }
      const hex = (val.bits & 0xffff_ffff_ffff_ffffn).toString(16);
      return {
        expr: `__jn_const_f64_bits(0x${hex}ULL)`,
        ty,
        tempAliveFlag: null,
        addrExpr: null,
        sourceLocalAliveFlag: null,
      };
    }

    case "bool":
      return {
        expr: val.v ? "true" : "false",
        ty,
        tempAliveFlag: null,
        addrExpr: null,
        sourceLocalAliveFlag: null,
      };

    case "char": {
      const cp = val.v.codePointAt(0) ?? 0;
      return {
        expr: `((uint32_t)0x${cp.toString(16)}u)`,
        ty,
        tempAliveFlag: null,
        addrExpr: null,
        sourceLocalAliveFlag: null,
      };
    }

    case "str": {
      const litExpr = ctx.staticStringExpr(val.v);
      return { expr: litExpr, ty, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
    }

    case "void":
      return makeVoidVal();

    case "null":
      return {
        expr: emitNullableNullExpr(ctx, desc),
        ty,
        tempAliveFlag: null,
        addrExpr: null,
        sourceLocalAliveFlag: null,
      };

    case "some": {
      const innerTy = ty.kind === "TypeNullable" ? ctx.substType(ty.inner) : ty;
      const inner = emitConstValC99(ctx, val.inner, innerTy, span);
      return {
        expr: emitNullableWrapExpr(inner.expr, desc),
        ty,
        tempAliveFlag: null,
        addrExpr: null,
        sourceLocalAliveFlag: null,
      };
    }

    case "arr": {
      const elemTy = ty.kind === "TypeArray" ? ctx.substType(ty.elem) : ty;
      const tmp = ctx.nextTmp("__carr_");
      ctx.emitLine(`${desc.cTypeName} ${tmp}; memset(&${tmp}, 0, sizeof(${tmp}));`);
      if (!desc.isZst) {
        for (let i = 0; i < val.items.length; i++) {
          const ev = emitConstValC99(ctx, val.items[i]!, elemTy, span);
          ctx.emitLine(`${tmp}.items[${i}] = ${ev.expr};`);
        }
      }
      return { expr: tmp, ty, tempAliveFlag: null, addrExpr: `(&${tmp})`, sourceLocalAliveFlag: null };
    }

    case "arr_fill": {
      const elemTy = ty.kind === "TypeArray" ? ctx.substType(ty.elem) : ty;
      const tmp = ctx.nextTmp("__carr_");
      ctx.emitLine(`${desc.cTypeName} ${tmp}; memset(&${tmp}, 0, sizeof(${tmp}));`);
      if (!desc.isZst && val.len > 0) {
        const ev = emitConstValC99(ctx, val.elem, elemTy, span);
        const idxVar = ctx.nextTmp("__cfi_");
        ctx.emitLine(`for (size_t ${idxVar} = 0u; ${idxVar} < ${val.len}u; ${idxVar}++) { ${tmp}.items[${idxVar}] = ${ev.expr}; }`);
      }
      return { expr: tmp, ty, tempAliveFlag: null, addrExpr: `(&${tmp})`, sourceLocalAliveFlag: null };
    }

    case "tuple": {
      const tmp = ctx.nextTmp("__ctup_");
      ctx.emitLine(`${desc.cTypeName} ${tmp}; memset(&${tmp}, 0, sizeof(${tmp}));`);
      if (ty.kind === "TypeTuple" && desc.fields !== undefined) {
        for (let i = 0; i < val.items.length; i++) {
          const cf = desc.fields.find((f) => f.declIndex === i) ?? desc.fields[i];
          const itemTy = ty.items[i];
          if (cf !== undefined && !cf.omittedInC && itemTy !== undefined) {
            const ev = emitConstValC99(ctx, val.items[i]!, itemTy, span);
            ctx.emitLine(`${tmp}.${cf.cFieldName} = ${ev.expr};`);
          }
        }
      }
      return { expr: tmp, ty, tempAliveFlag: null, addrExpr: `(&${tmp})`, sourceLocalAliveFlag: null };
    }

    case "struct": {
      const tmp = ctx.nextTmp("__cst_");
      ctx.emitLine(`${desc.cTypeName} ${tmp}; memset(&${tmp}, 0, sizeof(${tmp}));`);
      if (ty.kind === "TypeName" && desc.fields !== undefined) {
        const stName = nomName(ty);
        const stDecl = ctx.structs.get(stName);
        const env = new Map<string, TypeExpr>();
        if (stDecl !== undefined) {
          const args = lastTypeArgs(ty);
          stDecl.typeParams.forEach((tp, i) => {
            if (args[i] !== undefined) env.set(tp.name, args[i]!);
          });
        }
        const fieldDecls = stDecl?.members.filter((m): m is FieldDecl => m.kind === "FieldDecl") ?? [];
        for (const cf of desc.fields) {
          if (cf.omittedInC) continue;
          const fv = val.fields[cf.name];
          if (fv === undefined) continue;
          const fd = fieldDecls.find((f) => f.name === cf.name);
          if (fd === undefined) continue;
          const fTy = stDecl !== undefined ? ctx.substType(fd.type, env, ty, stDecl.typeParams) : fd.type;
          const ev = emitConstValC99(ctx, fv, fTy, span);
          ctx.emitLine(`${tmp}.${cf.cFieldName} = ${ev.expr};`);
        }
      }
      return { expr: tmp, ty, tempAliveFlag: null, addrExpr: `(&${tmp})`, sourceLocalAliveFlag: null };
    }

    case "enum": {
      if (ty.kind === "TypeName" && nomName(ty) === "Ordering") {
        const tag = val.variant === "Less" ? 0 : val.variant === "Equal" ? 1 : 2;
        return { expr: `((uint8_t)${tag}u)`, ty, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
      }
      if (ty.kind !== "TypeName") {
        throw new C99CodegenError("CONST_VAL_ENUM_TYPE", "枚举常量目标类型无效", span);
      }
      const enName = nomName(ty);
      const enDecl = ctx.enums.get(enName);
      const vIdx = enDecl?.variants.findIndex((v) => v.name === val.variant) ?? -1;
      const vl = vIdx >= 0 ? desc.enumVariants?.[vIdx] : desc.enumVariants?.find((v) => v.name === val.variant);
      if (vl === undefined) {
        throw new C99CodegenError("CONST_VAL_ENUM_VARIANT", `找不到枚举常量变体 \`${enName}.${val.variant}\``, span);
      }
      if (!desc.enumHasNonZstPayload) {
        return {
          expr: `((${desc.cTypeName})${vl.tagValue}u)`,
          ty,
          tempAliveFlag: null,
          addrExpr: null,
          sourceLocalAliveFlag: null,
        };
      }
      const tmp = ctx.nextTmp("__cev_");
      ctx.emitLine(`${desc.cTypeName} ${tmp}; memset(&${tmp}, 0, sizeof(${tmp}));`);
      ctx.emitLine(`${tmp}.tag = ${vl.tagValue}u;`);
      const env = new Map<string, TypeExpr>();
      if (enDecl !== undefined) {
        const args = lastTypeArgs(ty);
        enDecl.typeParams.forEach((tp, i) => {
          if (args[i] !== undefined) env.set(tp.name, args[i]!);
        });
      }
      const vDecl = vIdx >= 0 ? enDecl?.variants[vIdx] : undefined;
      if (val.payloadKind === "tuple" && val.tupleItems !== undefined) {
        for (let i = 0; i < val.tupleItems.length; i++) {
          const cf = vl.fields.find((f) => f.declIndex === i) ?? vl.fields[i];
          const pTyRaw = vDecl?.tuplePayload?.[i];
          if (cf !== undefined && !cf.omittedInC && pTyRaw !== undefined) {
            const pTy = enDecl !== undefined ? ctx.substType(pTyRaw, env, ty, enDecl.typeParams) : pTyRaw;
            const ev = emitConstValC99(ctx, val.tupleItems[i]!, pTy, span);
            ctx.emitLine(`${tmp}.u.${vl.cVariantName}.${cf.cFieldName} = ${ev.expr};`);
          }
        }
      } else if (val.payloadKind === "record" && val.recordFields !== undefined) {
        for (const cf of vl.fields) {
          if (cf.omittedInC) continue;
          const fv = val.recordFields[cf.name];
          const rf = vDecl?.recordPayload?.find((r) => r.name === cf.name);
          if (fv !== undefined && rf !== undefined) {
            const fTy = enDecl !== undefined ? ctx.substType(rf.type, env, ty, enDecl.typeParams) : rf.type;
            const ev = emitConstValC99(ctx, fv, fTy, span);
            ctx.emitLine(`${tmp}.u.${vl.cVariantName}.${cf.cFieldName} = ${ev.expr};`);
          }
        }
      }
      return { expr: tmp, ty, tempAliveFlag: null, addrExpr: `(&${tmp})`, sourceLocalAliveFlag: null };
    }

    case "abstract":
      throw new C99CodegenError("CONST_VAL_ABSTRACT", "抽象编译期常量占位无法发射到 C99", span);
  }
}
