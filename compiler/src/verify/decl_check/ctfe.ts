// decl_check/ctfe.ts —— 自 verify/decl_check.ts 搬出（T-20261119-decl-check-split-impl；设计卡 docs/plan/archive/decl_check_split_design.md §3.2）。
import { type ConstDecl, type Expr, type TypeExpr, type TypeName, typeChildren } from "../../core/ast.ts";
import { type SourceSpan } from "../../frontend/span.ts";
import { BUILTIN_CONST_EXPR_MAP, BUILTIN_CONST_MAP } from "../../sema/builtins.ts";
import { displayName, identName, nomName, unameOfKey } from "../../sema/type_names.ts";
import { isViewType } from "../../sema/predicates.ts";
import { evalConstTypeQuery, evalLayout, evalTypeId, UnresolvedConstArgError } from "../../sema/type_id.ts";
import { E0344, E0342, E0343, E0346 } from "./codes.ts";
import { AUTO_MARKER_TRAITS } from "../../sema/builtins.ts";
import { aliasBoundTargetsOf } from "../../sema/bound_alias.ts";
import { intLitValue, isAbstractAssocProj, isConcreteAssocProj } from "../../sema/type_subst.ts";
import { SCALARS, INT_BYTES, INT_RANGES, intBytesOf, intRangesOf, scalarOf, FLOATS, ISIZE, typeHeadName, errorNamesOf } from "./type_utils.ts";
import { resolveAssocChain } from "./decl_index.ts";
import { expandTypeAlias, type ConstVal, diag, effect, errReportedAt, scalarOfResolved, hostNameOf, uOf, type DeclCheckCtx } from "./context.ts";

export const isValidConstType = (dc: DeclCheckCtx, t0: TypeExpr | null): boolean => {
  const t = expandTypeAlias(dc, t0);
  if (t === null) return false;
    if (t.kind === "TypeName" && t.path.length === 1 && (t.segArgs[0]?.length ?? 0) === 0) {
    const n = t.path[0]!;
    return SCALARS.has(n) || n === "str" || n === "literal";
    }
    if (t.kind === "TypeArray") return isValidConstType(dc, t.elem);
  if (t.kind === "TypeTuple") return t.items.every((it) => isValidConstType(dc, it));
  return false;
};

export const wrapConstInt = (v: bigint, ty: string, ptrBytes: 4 | 8 = 8): bigint => {
  const bits = BigInt((intBytesOf(ty, ptrBytes) ?? 8) * 8);
  const signed = ty.startsWith("i");
  return signed ? BigInt.asIntN(Number(bits), v) : BigInt.asUintN(Number(bits), v);
};

export const fitConstInt = (dc: DeclCheckCtx, 
  v: bigint,
  ty: string | null,
  span: SourceSpan,
  emitDiag: boolean,
): ConstVal | null => {
  const pb = dc.in.idx.typeQueryContext.targetPtrBytes ?? 8;
  const rng = ty !== null ? intRangesOf(ty, pb) : undefined;
  if (ty !== null && rng !== undefined) {
    const [lo, hi] = rng;
    if (v < lo || v > hi) {
      if (emitDiag) {
          diag(dc, E0344, `编译期常量求值整数溢出：\`${v}\` 超出 \`${ty}\` 表示范围 [${lo}, ${hi}]`, span);
      }
      return null;
    }
    }
  return { kind: "int", v, ty };
};

export const evalBuiltinConst = (host: string, name: string, ptrBytes: 4 | 8 = 8): ConstVal | null => {
  const cTy = BUILTIN_CONST_MAP[`${host}.${name}`];
  if (cTy === undefined) return null;
  const rng = intRangesOf(host, ptrBytes);
  if (rng !== undefined) {
    if (name === "MIN") return { kind: "int", v: rng[0], ty: host };
    if (name === "MAX") return { kind: "int", v: rng[1], ty: host };
    if (name === "BITS") return { kind: "int", v: BigInt((intBytesOf(host, ptrBytes) ?? 8) * 8), ty: "usize" };
  }
  if (host === "f32" || host === "f64") {
    if (name === "MIN") return { kind: "float", v: host === "f32" ? -3.4028234663852886e38 : -Number.MAX_VALUE, ty: host };
    if (name === "MAX") return { kind: "float", v: host === "f32" ? 3.4028234663852886e38 : Number.MAX_VALUE, ty: host };
    if (name === "MIN_POSITIVE") return { kind: "float", v: host === "f32" ? 1.1754943508222875e-38 : 2.2250738585072014e-308, ty: host };
    if (name === "EPSILON") return { kind: "float", v: host === "f32" ? 1.1920928955078125e-7 : Number.EPSILON, ty: host };
    if (name === "INFINITY") return { kind: "float", v: Infinity, ty: host };
    if (name === "NEG_INFINITY") return { kind: "float", v: -Infinity, ty: host };
    if (name === "NAN") return { kind: "float", v: NaN, ty: host };
    if (name === "BITS") return { kind: "int", v: host === "f32" ? 32n : 64n, ty: "usize" };
  }
  if (host === "char") {
    if (name === "MIN") return { kind: "char", v: "\u0000" };
    if (name === "MAX") return { kind: "char", v: "\u{10FFFF}" };
    if (name === "REPLACEMENT_CHAR") return { kind: "char", v: "\uFFFD" };
    if (name === "BITS") return { kind: "int", v: 32n, ty: "usize" };
  }
  void BUILTIN_CONST_EXPR_MAP;
  return null;
};

export function evalConstDeclByKey(dc: DeclCheckCtx, 
  key: string,
  visiting: Set<string>,
  emitDiag: boolean,
): ConstVal | null {
  if (dc.cache.constValCache.has(key)) return dc.cache.constValCache.get(key)!;
  const decl = dc.in.idx.constDecls.get(key);
  if (decl === undefined) return null;
  if (visiting.has(key)) {
    if (emitDiag && !dc.ledger.reportedConstCycles.has(key)) effect(() => {
        dc.ledger.reportedConstCycles.add(key);
      diag(dc, E0342, `编译期常量 \`const ${key}\` 的初始化依赖图存在循环引用`, decl.span);
    });
    return null;
  }
  const nextVisiting = new Set(visiting);
  nextVisiting.add(key);
  const val = evalConstVal(dc, decl.value, expandTypeAlias(dc, decl.type), nextVisiting, new Map(), emitDiag);
  dc.cache.constValCache.set(key, val);
  return val;
}

export function evalConstVal(dc: DeclCheckCtx, 
  e: Expr,
  expected: TypeExpr | null,
  visiting: Set<string>,
  constParams: ReadonlyMap<string, TypeExpr>,
  emitDiag: boolean,
): ConstVal | null {
  const expResolved = expandTypeAlias(dc, expected);
  const expScalar = scalarOf(expResolved);
  switch (e.kind) {
    case "LiteralExpr": {
        if (e.litKind === "int") {
        const v = intLitValue(e.value);
        if (v === null) return null;
        if (expScalar !== null && FLOATS.has(expScalar)) {
            return { kind: "float", v: Number(v), ty: expScalar };
        }
        const targetIntTy = expScalar !== null && expScalar in INT_RANGES ? expScalar : null;
        return fitConstInt(dc, v, targetIntTy, e.span, emitDiag);
      }
        if (e.litKind === "float") {
        const v = Number(e.value.replace(/_/g, ""));
        const targetFloatTy = expScalar !== null && FLOATS.has(expScalar) ? expScalar : null;
        return { kind: "float", v: targetFloatTy === "f32" ? Math.fround(v) : v, ty: targetFloatTy };
      }
      if (e.litKind === "bool") return { kind: "bool", v: e.value === "true" };
      if (e.litKind === "char") {
        try {
            return { kind: "char", v: JSON.parse(`"${e.value.slice(1, -1)}"`) as string };
        } catch {
            return { kind: "char", v: e.value.slice(1, -1) };
        }
      }
        if (e.litKind === "string") {
        try {
          return { kind: "str", v: JSON.parse(e.value) as string };
        } catch {
          return { kind: "str", v: e.value.slice(1, -1) };
        }
      }
      if (emitDiag) diag(dc, E0344, `字面量 \`${e.value}\` 不能作为编译期常量值`, e.span);
      return null;
    }
    case "IdentExpr": {
      const cpTy = constParams.get(e.name);
      if (cpTy !== undefined) {
        return { kind: "abstract", ty: scalarOfResolved(dc, cpTy) };
      }
      const key = identName(e);
      if (dc.in.idx.constDecls.has(key)) {
        const v = evalConstDeclByKey(dc, key, visiting, emitDiag);
        if (v !== null && v.kind === "int" && expScalar !== null && expScalar in INT_RANGES) {
          return fitConstInt(dc, v.v, expScalar, e.span, emitDiag);
        }
        return v;
      }
        if (emitDiag) {
          diag(dc, E0344, `标识符 \`${e.name}\` 不是编译期常量（const 表达式禁止引用运行期变量或函数）`, e.span);
        }
      return null;
    }
    case "FieldExpr": {
      if (e.declKey !== undefined) {
        const key = unameOfKey(e.declKey);
        if (dc.in.idx.constDecls.has(key)) {
          const v = evalConstDeclByKey(dc, key, visiting, emitDiag);
          if (v !== null && v.kind === "int" && expScalar !== null && expScalar in INT_RANGES) {
            return fitConstInt(dc, v.v, expScalar, e.span, emitDiag);
          }
          return v;
        }
      }
      const hostRaw = hostNameOf(dc, e.target);
      if (hostRaw !== null) {
        const hostAlias = dc.in.idx.typeAliases.get(hostRaw);
        const host = hostAlias !== undefined && hostAlias.typeParams.length === 0 && hostAlias.targets[0]?.kind === "TypeName"
          ? nomName(hostAlias.targets[0]!)
          : hostRaw;
        const bVal = evalBuiltinConst(host, e.name, dc.in.idx.typeQueryContext.targetPtrBytes ?? 8);
        if (bVal !== null) return bVal;
        const assocKey = `${host}.${e.name}`;
        if (dc.in.idx.constDecls.has(assocKey)) {
          return evalConstDeclByKey(dc, assocKey, visiting, emitDiag);
          }
        }
      if (emitDiag) {
        diag(dc, E0344, `属性访问 \`.${e.name}\` 不是编译期关联常量`, e.span);
      }
      return null;
    }
    case "TypeQueryExpr": {
      const tpNames = new Set(constParams.keys());
      if (e.op === "typeid") {
        if (isViewType(dc.in.predIx, e.targetType) === "yes") {
          return null;
        }
        try {
          const r = evalTypeId(e.targetType, dc.in.idx.typeQueryContext);
          const targetTy = expScalar !== null && expScalar in INT_RANGES ? expScalar : "u64";
          return fitConstInt(dc, r.id, targetTy, e.span, emitDiag);
        } catch (err) {
          if (!(err instanceof UnresolvedConstArgError)) throw err;
          if (emitDiag) diag(dc, E0344, `\`typeid<${showType(dc, e.targetType)}>()\` 含无法在编译期求值的常量泛型实参`, e.span);
          return null;
        }
      }
      const layout = evalLayout(e.targetType, dc.in.idx.typeQueryContext, tpNames);
      if (layout === null) return null;
      const val = BigInt(e.op === "sizeof" ? layout.size : layout.align);
      const targetTy = expScalar !== null && expScalar in INT_RANGES ? expScalar : "usize";
      return fitConstInt(dc, val, targetTy, e.span, emitDiag);
    }
    case "UnaryExpr": {
      const opnd = evalConstVal(dc, e.operand, expResolved, visiting, constParams, emitDiag);
      if (opnd === null) return null;
      if (opnd.kind === "abstract") return opnd;
      if (e.op === "-") {
        if (opnd.kind === "int") {
          const ty = opnd.ty ?? (expScalar !== null && expScalar in INT_RANGES ? expScalar : null);
          return fitConstInt(dc, -opnd.v, ty, e.span, emitDiag);
        }
        if (opnd.kind === "float") {
          return { kind: "float", v: -opnd.v, ty: opnd.ty ?? (expScalar !== null && FLOATS.has(expScalar) ? expScalar : null) };
        }
      }
      if (e.op === "~" && opnd.kind === "int") {
        const ty = opnd.ty ?? (expScalar !== null && expScalar in INT_RANGES ? expScalar : "i64");
        return { kind: "int", v: wrapConstInt(~opnd.v, ty, dc.in.idx.typeQueryContext.targetPtrBytes ?? 8), ty };
      }
      if (e.op === "!" && opnd.kind === "bool") {
        return { kind: "bool", v: !opnd.v };
      }
        if (emitDiag) diag(dc, E0344, `一元运算 \`${e.op}\` 不支持该编译期常量操作数`, e.span);
      return null;
      }
    case "BinaryExpr": {
      const isComparison = e.op === "==" || e.op === "!=" || e.op === "<" || e.op === "<=" || e.op === ">" || e.op === ">=";
      const subWant = isComparison ? null : expResolved;
      const lv = evalConstVal(dc, e.left, subWant, visiting, constParams, emitDiag);
      const rv = evalConstVal(dc, e.right, subWant, visiting, constParams, emitDiag);
      if (lv === null || rv === null) return null;
      if (lv.kind === "abstract" || rv.kind === "abstract") {
        return { kind: "abstract", ty: isComparison ? "bool" : (lv.kind === "abstract" ? lv.ty : rv.kind === "abstract" ? rv.ty : expScalar) };
      }
      if (lv.kind === "bool" && rv.kind === "bool") {
        if (e.op === "&&") return { kind: "bool", v: lv.v && rv.v };
        if (e.op === "||") return { kind: "bool", v: lv.v || rv.v };
        if (e.op === "&") return { kind: "bool", v: lv.v && rv.v };
        if (e.op === "|") return { kind: "bool", v: lv.v || rv.v };
        if (e.op === "^") return { kind: "bool", v: lv.v !== rv.v };
        if (e.op === "==") return { kind: "bool", v: lv.v === rv.v };
        if (e.op === "!=") return { kind: "bool", v: lv.v !== rv.v };
      }
      if (lv.kind === "int" && rv.kind === "int") {
        const ty = lv.ty ?? rv.ty ?? (expScalar !== null && expScalar in INT_RANGES ? expScalar : null);
          switch (e.op) {
          case "+":
            return fitConstInt(dc, lv.v + rv.v, ty, e.span, emitDiag);
          case "-":
            return fitConstInt(dc, lv.v - rv.v, ty, e.span, emitDiag);
          case "*":
            return fitConstInt(dc, lv.v * rv.v, ty, e.span, emitDiag);
          case "/":
            if (rv.v === 0n) {
              if (emitDiag) diag(dc, E0344, `编译期常量整数除零错误`, e.span);
              return null;
            }
            return fitConstInt(dc, lv.v / rv.v, ty, e.span, emitDiag);
          case "%": {
            if (rv.v === 0n) {
              if (emitDiag) diag(dc, E0344, `编译期常量整数取模除零错误`, e.span);
              return null;
            }
            const pb = dc.in.idx.typeQueryContext.targetPtrBytes ?? 8;
            if (ty !== null && ty in INT_RANGES) {
              const [lo] = intRangesOf(ty, pb)!;
              if (lo < 0n && lv.v === lo && rv.v === -1n) {
                if (emitDiag) diag(dc, E0344, `编译期常量求值整数溢出：\`${ty}.MIN % -1\``, e.span);
                return null;
              }
            }
            return fitConstInt(dc, lv.v % rv.v, ty, e.span, emitDiag);
          }
          case "&":
            return fitConstInt(dc, lv.v & rv.v, ty, e.span, emitDiag);
          case "|":
            return fitConstInt(dc, lv.v | rv.v, ty, e.span, emitDiag);
          case "^":
            return fitConstInt(dc, lv.v ^ rv.v, ty, e.span, emitDiag);
          case "<<": {
            const pb = dc.in.idx.typeQueryContext.targetPtrBytes ?? 8;
            const effTy = ty ?? "i64";
            const bw = BigInt((intBytesOf(effTy, pb) ?? 8) * 8);
            if (rv.v < 0n || rv.v >= bw) {
              if (emitDiag) diag(dc, E0344, `编译期常量移位位数 \`${rv.v}\` 超出 \`${effTy}\` 位宽范围 [0, ${bw})`, e.span);
              return null;
            }
            return { kind: "int", v: wrapConstInt(lv.v << rv.v, effTy, pb), ty };
          }
          case ">>": {
            const pb = dc.in.idx.typeQueryContext.targetPtrBytes ?? 8;
            const effTy = ty ?? "i64";
            const bw = BigInt((intBytesOf(effTy, pb) ?? 8) * 8);
            if (rv.v < 0n || rv.v >= bw) {
                if (emitDiag) diag(dc, E0344, `编译期常量移位位数 \`${rv.v}\` 超出 \`${effTy}\` 位宽范围 [0, ${bw})`, e.span);
              return null;
            }
            return { kind: "int", v: lv.v >> rv.v, ty };
            }
          case "==": return { kind: "bool", v: lv.v === rv.v };
          case "!=": return { kind: "bool", v: lv.v !== rv.v };
          case "<": return { kind: "bool", v: lv.v < rv.v };
          case "<=": return { kind: "bool", v: lv.v <= rv.v };
          case ">": return { kind: "bool", v: lv.v > rv.v };
          case ">=": return { kind: "bool", v: lv.v >= rv.v };
        }
      }
      if ((lv.kind === "float" || lv.kind === "int") && (rv.kind === "float" || rv.kind === "int")) {
        const x = lv.kind === "float" ? lv.v : Number(lv.v);
        const y = rv.kind === "float" ? rv.v : Number(rv.v);
        const fTy = (lv.kind === "float" ? lv.ty : null) ?? (rv.kind === "float" ? rv.ty : null) ?? (expScalar !== null && FLOATS.has(expScalar) ? expScalar : null);
        const norm = (n: number): number => (fTy === "f32" ? Math.fround(n) : n);
        switch (e.op) {
            case "+": return { kind: "float", v: norm(x + y), ty: fTy };
            case "-": return { kind: "float", v: norm(x - y), ty: fTy };
            case "*": return { kind: "float", v: norm(x * y), ty: fTy };
            case "/": return { kind: "float", v: norm(x / y), ty: fTy };
          case "%": return { kind: "float", v: norm(x % y), ty: fTy };
          case "==": return { kind: "bool", v: x === y };
          case "!=": return { kind: "bool", v: x !== y };
          case "<": return { kind: "bool", v: x < y };
          case "<=": return { kind: "bool", v: x <= y };
            case ">": return { kind: "bool", v: x > y };
            case ">=": return { kind: "bool", v: x >= y };
        }
        }
      if (lv.kind === "char" && rv.kind === "char") {
        if (e.op === "==") return { kind: "bool", v: lv.v === rv.v };
          if (e.op === "!=") return { kind: "bool", v: lv.v !== rv.v };
          if (e.op === "<") return { kind: "bool", v: lv.v < rv.v };
          if (e.op === "<=") return { kind: "bool", v: lv.v <= rv.v };
        if (e.op === ">") return { kind: "bool", v: lv.v > rv.v };
        if (e.op === ">=") return { kind: "bool", v: lv.v >= rv.v };
      }
      if (lv.kind === "str" && rv.kind === "str") {
        if (e.op === "==") return { kind: "bool", v: lv.v === rv.v };
        if (e.op === "!=") return { kind: "bool", v: lv.v !== rv.v };
      }
      if (emitDiag) diag(dc, E0344, `二元运算 \`${e.op}\` 不支持该编译期常量操作数`, e.span);
      return null;
    }
    case "CastExpr": {
      if (e.checked) {
        if (emitDiag) diag(dc, E0344, `\`.try_as<T>()\` 为可失败转换，不允许在编译期常量表达式中使用（请改用 \`.as<T>()\`）`, e.span);
          return null;
      }
      const toSc = scalarOfResolved(dc, e.toType);
      if (toSc === null || !SCALARS.has(toSc)) {
        if (emitDiag) diag(dc, E0344, `编译期常量转换 \`.as<T>()\` 仅支持标量目标类型`, e.span);
        return null;
      }
      const inner = evalConstVal(dc, e.target, null, visiting, constParams, emitDiag);
        if (inner === null) return null;
      if (inner.kind === "abstract") return { kind: "abstract", ty: toSc };
      if (toSc in INT_RANGES) {
        const pb = dc.in.idx.typeQueryContext.targetPtrBytes ?? 8;
        if (inner.kind === "int") return { kind: "int", v: wrapConstInt(inner.v, toSc, pb), ty: toSc };
        if (inner.kind === "char") return { kind: "int", v: wrapConstInt(BigInt(inner.v.codePointAt(0) ?? 0), toSc, pb), ty: toSc };
        if (inner.kind === "float") {
          const [lo, hi] = intRangesOf(toSc, pb)!;
          if (Number.isNaN(inner.v)) return { kind: "int", v: 0n, ty: toSc };
          if (inner.v === Infinity) return { kind: "int", v: hi, ty: toSc };
          if (inner.v === -Infinity) return { kind: "int", v: lo, ty: toSc };
          const z = BigInt(Math.trunc(inner.v));
          return { kind: "int", v: z < lo ? lo : z > hi ? hi : z, ty: toSc };
        }
      }
      if (FLOATS.has(toSc)) {
        const n = inner.kind === "int" ? Number(inner.v) : inner.kind === "float" ? inner.v : NaN;
        return { kind: "float", v: toSc === "f32" ? Math.fround(n) : n, ty: toSc };
      }
        if (toSc === "char" && inner.kind === "int") {
        const cp = Number(inner.v);
        const valid = (cp >= 0 && cp <= 0xd7ff) || (cp >= 0xe000 && cp <= 0x10ffff);
          return { kind: "char", v: valid ? String.fromCodePoint(cp) : "\uFFFD" };
      }
      if (emitDiag) diag(dc, E0344, `不支持的编译期常量类型转换`, e.span);
      return null;
    }
    case "ArrayLitExpr":
    case "TupleExpr": {
      const items: ConstVal[] = [];
      for (let i = 0; i < e.items.length; i++) {
        const elemWant = expResolved?.kind === "TypeArray"
          ? expResolved.elem
          : expResolved?.kind === "TypeTuple"
            ? (expResolved.items[i] ?? null)
            : null;
        const iv = evalConstVal(dc, e.items[i]!, elemWant, visiting, constParams, emitDiag);
          if (iv === null) return null;
        items.push(iv);
      }
      return { kind: "arr", items };
    }
    case "ConstructExpr": {
      if (e.head.kind === "ScalarHead" && e.init.kind === "PosInits" && e.init.items.length === 1) {
        const scType: TypeName = { kind: "TypeName", path: [e.head.name], segArgs: [[]], span: e.head.span };
        return evalConstVal(dc, e.init.items[0]!, scType, visiting, constParams, emitDiag);
        }
      if (e.head.kind === "ArrayHead") {
        const lenVal = evalConstVal(dc, e.head.len, ISIZE, visiting, constParams, emitDiag);
        if (lenVal === null) return null;
        if (e.init.kind === "FillInit") {
          const fv = evalConstVal(dc, e.init.value, e.head.elem, visiting, constParams, emitDiag);
          if (fv === null) return null;
          return { kind: "arr", items: [fv] };
        }
        if (e.init.kind === "PosInits") {
          const items: ConstVal[] = [];
          for (const it of e.init.items) {
            const iv = evalConstVal(dc, it, e.head.elem, visiting, constParams, emitDiag);
            if (iv === null) return null;
            items.push(iv);
          }
          return { kind: "arr", items };
          }
      }
      if (emitDiag) diag(dc, E0344, `构造表达式 \`${e.head.kind}\` 不能作为编译期常量表达式`, e.span);
      return null;
    }
    default:
      if (emitDiag) {
        diag(dc, E0344, `表达式不是合法的编译期常量表达式（禁止函数调用、动态控制流或堆分配）`, e.span);
      }
      return null;
  }
}

// --- P-17：顶层与成员 ConstDecl 编译期求值验证（E0342 / E0344） ---
export const verifyConstDecl = (dc: DeclCheckCtx, key: string, d: ConstDecl): void => {
  if (!isValidConstType(dc, d.type)) {
    diag(dc, 
        E0344,
        `\`const ${d.name}\` 的类型 \`${showType(dc, d.type)}\` 不在编译期常量允许的标量/字节切片/定长数组/元组集合内`,
      d.type.span,
    );
    return;
  }
  evalConstDeclByKey(dc, key, new Set(), true);
};

/** S2.1b-3 复验 B3：数组构造头的长度求值——可求值归一十进制原文，求不出返回 null */
export const evalArrayLenExpr = (dc: DeclCheckCtx, len: Expr): string | null => {
  const L = len;
    if (L.kind === "LiteralExpr" && L.litKind === "int") {
    const v = intLitValue(L.value);
    return v === null ? null : String(v);
  }
    if (L.kind === "TypeQueryExpr") {
    const qn = evalConstTypeQuery(L, dc.in.idx.typeQueryContext, new Set(dc.state.ctx.typeParams.keys()));
    return qn === null ? null : String(qn);
  }
  const cv = evalConstVal(dc, L, ISIZE, new Set(), dc.state.ctx.constParams, false);
  return cv !== null && cv.kind === "int" ? String(cv.v) : null;
};

/** 定长数组的长度求值：优先 `lenExpr` 走 CTFE（`[sizeof<T>()]`/`const N`），求不出按 `len` 原文取整，再不行返回 null */
export const lenValOf = (dc: DeclCheckCtx, t: Extract<TypeExpr, { kind: "TypeArray" }>): bigint | null => {
  if (t.lenExpr !== undefined && t.lenExpr !== null) {
    const s = evalArrayLenExpr(dc, t.lenExpr);
    if (s !== null) return intLitValue(s);
  }
  return intLitValue(t.len);
};

/**
 * S5b0：`Ty` 的规范化（S5 设计 §3.2），全部类型比较与 `e.ty` 写入共用这一个函数：
 * 用户 `type` 别名（全部路径段实参、`dyn` 目标实参、错误规格）、透明目标别名（`isize`/`usize`）展开；
 * 定长数组长度与常量实参能按编译期常量求值的，统一写成十进制（core/01 §1.4 第 2 条：`[0x3]T` 与 `[3]T` 相等）。
 * `Self` 由各定型点先 `substSelf` 代入（依赖宿主，不在这里）。纯函数，不报诊断。
 */
export function normalizeTy(dc: DeclCheckCtx, t: TypeExpr | null): TypeExpr | null {
  if (t === null) return null;
  const lens = (x: TypeExpr): TypeExpr => {
    switch (x.kind) {
      case "TypeName": {
        const segArgs = x.segArgs.map((sa) => sa.map(lens));
        const cur: TypeName = segArgs.every((sa, i) => sa.every((a, j) => a === x.segArgs[i]![j])) ? x : { ...x, segArgs };
        if (isConcreteAssocProj(cur)) {
          const base: TypeExpr = {
            ...cur,
            path: cur.path.slice(0, cur.declSegs!),
            segArgs: cur.segArgs.slice(0, cur.declSegs!),
            declSegs: cur.declSegs,
            projTrait: undefined,
          };
          const resolved = resolveAssocChain(dc.in.idx, base, cur.path.slice(cur.declSegs!), cur.projTrait);
          if (resolved !== null) return lens(expandTargetAlias(expandTypeAlias(dc, resolved) ?? resolved, dc.in.idx.typeQueryContext.targetPtrBytes ?? 8));
        } else if (cur.declKey === undefined && cur.path.length >= 2 && cur.path[0] === "Self" && dc.state.ctx.selfImpl != null) {
          const resolved = resolveAssocChain(dc.in.idx, dc.state.ctx.selfImpl, cur.path.slice(1), cur.projTrait ?? dc.state.ctx.selfTraitKey ?? undefined);
          if (resolved !== null) return lens(expandTargetAlias(expandTypeAlias(dc, resolved) ?? resolved, dc.in.idx.typeQueryContext.targetPtrBytes ?? 8));
        } else if (cur.declKey === undefined && cur.path.length >= 2 && cur.path[0] !== "Self" && !dc.state.ctx.typeParams.has(cur.path[0]!)) {
          const base: TypeExpr = {
            ...cur,
            path: cur.path.slice(0, 1),
            segArgs: cur.segArgs.slice(0, 1),
            projTrait: undefined,
          };
          const resolved = resolveAssocChain(dc.in.idx, base, cur.path.slice(1), cur.projTrait);
          if (resolved !== null) return lens(expandTargetAlias(expandTypeAlias(dc, resolved) ?? resolved, dc.in.idx.typeQueryContext.targetPtrBytes ?? 8));
        }
        return cur;
      }
      case "TypeArray": {
        const elem = lens(x.elem);
        // 长度未写定（`len` 为空、`lenExpr` 求不出）时保持未定，不能落成 `BigInt("") = 0`
        const ev = x.lenExpr !== undefined && x.lenExpr !== null ? evalArrayLenExpr(dc, x.lenExpr) : null;
        const v = ev !== null ? intLitValue(ev) : x.len !== "" ? intLitValue(x.len) : null;
        if (v !== null) {
          const { lenExpr: _drop, ...rest } = x;
          return { ...rest, len: String(v), elem };
        }
        return elem === x.elem ? x : { ...x, elem };
        }
      case "TypeConstArg": {
        const v = evalArrayLenExpr(dc, x.expr);
        if (v === null || (x.expr.kind === "LiteralExpr" && x.expr.value === v)) return x;
        return { ...x, expr: { kind: "LiteralExpr", litKind: "int", value: v, span: x.expr.span } as Expr };
      }
      case "TypeDyn": {
        const target = lens(x.target);
        return target === x.target || target.kind !== "TypeName" ? x : { ...x, target };
        }
      case "TypeNullable": case "TypeRef": {
        const inner = lens(x.inner);
        return inner === x.inner ? x : { ...x, inner };
        }
      case "TypeSlice": {
        const elem = lens(x.elem);
        return elem === x.elem ? x : { ...x, elem };
        }
      case "TypeTuple": return { ...x, items: x.items.map(lens) };
      case "TypeResult": return { ...x, ok: lens(x.ok) };
      case "TypeFn": return { ...x, params: x.params.map(lens), ret: { ...x.ret, type: lens(x.ret.type) } };
      default: return x;
    }
  };
  return lens(expandTargetAlias(expandTypeAlias(dc, t) ?? t, dc.in.idx.typeQueryContext.targetPtrBytes ?? 8));
}

/** 类型里含 OPAQUE 哨兵（`<opaque>`：自下而上推导没定下来的位置，如 `Vec.new()` 的元素类型） */
export function tyHasOpaque(t: TypeExpr | null | undefined): boolean {
  if (t === null || t === undefined) return false;
  switch (t.kind) {
    case "TypeName":
      return nomName(t) === "<opaque>" || t.segArgs.some((sa) => sa.some(tyHasOpaque));
    case "TypeNullable":
    case "TypeRef":
      return tyHasOpaque(t.inner);
    case "TypeSlice":
    case "TypeArray":
      return tyHasOpaque(t.elem);
    case "TypeTuple":
      return t.items.some(tyHasOpaque);
    case "TypeResult":
      return tyHasOpaque(t.ok);
    default:
      return false;
  }
}

/** 含占位的类型实参列表留空（`Vec<<opaque>>` → `Vec`），整体就是占位的返回 null；只用来判外形 */
export function stripOpaque(t: TypeExpr): TypeExpr | null {
  switch (t.kind) {
    case "TypeName":
      if (nomName(t) === "<opaque>") return null;
      return t.segArgs.some((sa) => sa.some(tyHasOpaque)) ? { ...t, segArgs: t.segArgs.map(() => []) } as TypeExpr : t;
    case "TypeNullable": { const i = stripOpaque(t.inner); return i === null ? null : { ...t, inner: i }; }
    case "TypeRef": { const i = stripOpaque(t.inner); return i === null ? null : { ...t, inner: i }; }
    case "TypeSlice": case "TypeArray": return tyHasOpaque(t.elem) ? null : t;
    case "TypeTuple": return t.items.some(tyHasOpaque) ? null : t;
    case "TypeResult": { const i = stripOpaque(t.ok); return i === null ? null : { ...t, ok: i }; }
    default: return t;
  }
}

/**
 * S5e（台账 D37，S5 设计 §4“期望类型下传到泛型构造的类型实参”）：叶子与期望类型兼容时，`act` 里 OPAQUE 的位置
 * 取期望类型的对应位置（`Vec.new()` 进 `Vec<i64>` 位定型为 `Vec<i64>`）。可空、`! E` 的外层由 coerce 表达，按内层对齐。
 */
export function fillOpaque(dc: DeclCheckCtx, act: TypeExpr, want0: TypeExpr): TypeExpr {
  const want = expandTypeAlias(dc, want0) ?? want0;
    if (act.kind === "TypeName" && nomName(act) === "<opaque>") return want;
    if (want.kind === "TypeNullable" && act.kind !== "TypeNullable") return fillOpaque(dc, act, want.inner);
    if (want.kind === "TypeResult" && act.kind !== "TypeResult") return fillOpaque(dc, act, want.ok);
  if (act.kind === "TypeName" && want.kind === "TypeName" && nomName(act) === nomName(want)) {
    const aa = act.segArgs[act.segArgs.length - 1] ?? [];
    const wa = want.segArgs[want.segArgs.length - 1] ?? [];
    if (aa.length !== wa.length || aa.length === 0) return act;
    return { ...act, segArgs: [...act.segArgs.slice(0, -1), aa.map((x, i) => fillOpaque(dc, x, wa[i]!))] };
    }
  if (act.kind === "TypeNullable" && want.kind === "TypeNullable") return { ...act, inner: fillOpaque(dc, act.inner, want.inner) };
  if (act.kind === "TypeRef" && want.kind === "TypeRef" && act.ctor === want.ctor) return { ...act, inner: fillOpaque(dc, act.inner, want.inner) };
  if (act.kind === "TypeSlice" && want.kind === "TypeSlice") return { ...act, elem: fillOpaque(dc, act.elem, want.elem) };
    if (act.kind === "TypeArray" && want.kind === "TypeArray") return { ...act, elem: fillOpaque(dc, act.elem, want.elem) };
    if (act.kind === "TypeTuple" && want.kind === "TypeTuple" && act.items.length === want.items.length) {
    return { ...act, items: act.items.map((x, i) => fillOpaque(dc, x, want.items[i]!)) };
  }
  return act;
}

/**
 * S5b1-12（覆盖不变式，S5 设计 §3.3）：`synth` 不定型的值节点在 `check` 里补写 `ty`——字面量按定向结果、
 * `null` 记 `null`（到达可空位的转换记在 `coerce` 的 NullLift）、`is` 测试记 `bool`、语句位的壳与 `void` 调用记 `void`。
 */
export const commitTy = (dc: DeclCheckCtx, e: Expr, t: TypeExpr | null): void => {
  if (t === null) return;
  effect(() => { (e as { ty?: TypeExpr }).ty = normalizeTy(dc, t) ?? t; });
};

/** 递归展开透明目标别名（R02 §1：64 位 `isize`→`i64`/`usize`→`u64`，32 位 `isize`→`i32`/`usize`→`u32`） */
export function expandTargetAlias(t: TypeExpr, ptrBytes: 4 | 8 = 8): TypeExpr {
  const iT = ptrBytes === 4 ? "i32" : "i64";
  const uT = ptrBytes === 4 ? "u32" : "u64";
  switch (t.kind) {
    case "TypeName": {
      const n = nomName(t);
      const target = n === "isize" ? iT : n === "usize" ? uT : null;
      const expandedArgs = t.segArgs.map((sa) => sa.map((a) => expandTargetAlias(a, ptrBytes)));
      if (target !== null && t.path.length === 1) {
        return { ...t, path: [target], segArgs: [[]] } as TypeExpr;
      }
      if (expandedArgs.every((sa, i) => sa.every((a, j) => a === t.segArgs[i]![j]))) return t;
      return { ...t, segArgs: expandedArgs };
    }
    case "TypeDyn": {
      const target = expandTargetAlias(t.target, ptrBytes);
      return target === t.target || target.kind !== "TypeName" ? t : { ...t, target };
    }
    case "TypeNullable": return { ...t, inner: expandTargetAlias(t.inner, ptrBytes) };
    case "TypeRef": return { ...t, inner: expandTargetAlias(t.inner, ptrBytes) };
    case "TypeArray": case "TypeSlice": return { ...t, elem: expandTargetAlias(t.elem, ptrBytes) };
    case "TypeTuple": return { ...t, items: t.items.map((x) => expandTargetAlias(x, ptrBytes)) };
    case "TypeResult": return { ...t, ok: expandTargetAlias(t.ok, ptrBytes) };
    case "TypeFn": return {
      ...t,
      params: t.params.map((x) => expandTargetAlias(x, ptrBytes)),
      ret: { ...t.ret, type: expandTargetAlias(t.ret.type, ptrBytes) },
    };
    default: return t;
  }
}

/** P-27 NS-7：元素可空且显示以后缀 `?` 结尾时加一层分组括号（`[](i64?)`），前缀形元素不加（`[]heap? Node`、`[][]? u8`），与 ast_printer 的 printElem 对偶 */
export function showElem(dc: DeclCheckCtx, e: TypeExpr): string {
  const s = showType(dc, e);
    return e.kind === "TypeNullable" && s.endsWith("?") ? `(${s})` : s;
}

export function showType(dc: DeclCheckCtx, t: TypeExpr | null): string {
  if (t === null) return "?";
  switch (t.kind) {
    case "TypeName": {
      const showArg = (a: TypeExpr): string => {
        if (a.kind === "TypeConstArg") {
          const v = evalArrayLenExpr(dc, a.expr);
          if (v !== null) return v.toString();
          return a.expr.kind === "IdentExpr" ? a.expr.name : "…";
        }
        return showType(dc, a);
      };
      if (isConcreteAssocProj(t)) {
        const hostArgs = t.segArgs[t.declSegs! - 1] ?? [];
        const hostStr = hostArgs.length === 0 ? displayName(nomName(t)) : `${displayName(nomName(t))}<${hostArgs.map(showArg).join(", ")}>`;
        return `${hostStr}.${t.path.slice(t.declSegs!).join(".")}`;
      }
      if (isAbstractAssocProj(t)) {
        return t.path
          .map((seg, i) => {
            const sa = t.segArgs[i] ?? [];
            return sa.length === 0 ? seg : `${seg}<${sa.map(showArg).join(", ")}>`;
          })
          .join(".");
      }
      // m1：诊断显示实例实参（`O<i64>` 而非 `O`）——常量实参按其标识符名显示，不可求值表达式显示原文本
      const args = t.segArgs[t.segArgs.length - 1] ?? [];
      if (args.length === 0) return displayName(nomName(t));
      return `${displayName(nomName(t))}<${args.map(showArg).join(", ")}>`;
    }
    case "TypeNullable": {
      // P-27 NS-7 / 附录 C #3、#4：可空按结合规则显示——`?` 紧跟构造器：`heap? P`、`[]? T`、`[N]? T`；函数类型与双重可空整体加括号
      const x = t.inner;
      if (x.kind === "TypeRef") {
        const ps = x.params.length > 0 ? `(${x.params.join(", ")})` : "";
        return `${x.ctor}${ps}? ${showType(dc, x.inner)}`;
      }
      if (x.kind === "TypeSlice") return `${x.mutable ? "mut " : ""}[]? ${showElem(dc, x.elem)}`;
      if (x.kind === "TypeArray") return `[${x.len === "" ? "_" : x.len}]? ${showElem(dc, x.elem)}`;
      if (x.kind === "TypeFn" || x.kind === "TypeNullable") return `(${showType(dc, x)})?`;
      return `${showType(dc, x)}?`;
    }
    case "TypeResult": {
      const en = errorNamesOf(t.error);
        return `${showType(dc, t.ok)} ! ${en === "any" ? "AnyError" : en.length === 1 ? displayName(en[0]!) : `(${en.map(displayName).join(" | ")})`}`;
      }
    case "TypeSlice": return `${t.mutable ? "mut " : ""}[]${showElem(dc, t.elem)}`;
      case "TypeArray": return `[${t.len === "" ? "_" : t.len}]${showElem(dc, t.elem)}`;
    case "TypeRef": {
      const ps = t.params.length > 0 ? `(${t.params.join(", ")})` : "";
      return `${t.ctor}${ps} ${showType(dc, t.inner)}`;
    }
      case "TypeTuple": return `(${t.items.map((t) => showType(dc, t)).join(", ")})`;
      case "TypeFn": return `fn(${t.params.map((t) => showType(dc, t)).join(", ")}) -> ${showType(dc, t.ret.type)}`;
    default: return typeHeadName(t);
  }
}

export function checkAliasCycles(dc: DeclCheckCtx): void {
  // --- P-17 + P-32：type 别名循环检测（E0342）与成员/形参合法性检查（E0343 / E0346） ---
  {
    const collectRefAliases = (t: TypeExpr, acc: Set<string>): void => {
      if (t.kind === "TypeName" && dc.in.idx.rawTypeAliases.has(nomName(t))) acc.add(nomName(t));
      for (const c of typeChildren(t)) collectRefAliases(c, acc);
    };
    const hasAliasCycle = (start: string, cur: string, visited: Set<string>): boolean => {
      const decl = dc.in.idx.rawTypeAliases.get(cur);
      if (decl === undefined) return false;
      const nexts = new Set<string>();
      for (const ut of decl.targets) collectRefAliases(ut, nexts);
      for (const bt of aliasBoundTargetsOf(decl)) collectRefAliases(bt, nexts);
      for (const nx of nexts) {
        if (nx === start) return true;
        if (!visited.has(nx)) {
          visited.add(nx);
          if (hasAliasCycle(start, nx, visited)) return true;
        }
      }
      return false;
    };
    for (const d of dc.in.file.items) {
      if (d.kind === "TypeAliasDecl") {
        const uk = uOf(dc, d.name);
        if (hasAliasCycle(uk, uk, new Set())) {
          diag(dc, E0342, `\`type ${d.name}\` 的别名展开图存在循环引用`, d.span);
        }
        const ba = dc.in.idx.boundAliases.get(uk);
        if (ba !== undefined) {
          if (d.typeParams.length > 0) {
            diag(dc, E0343, `约束别名 \`type ${d.name}\` 不允许带泛型形参`, d.span);
          }
          for (const bad of ba.invalidUnionBoundItems) {
            diag(dc, E0343, `类型并集 \`|\` 中禁止出现 trait 或约束别名 \`${showType(dc, bad)}\``, bad.span);
          }
          for (const bad of ba.invalidConcrete) {
            if (!errReportedAt(dc, bad.span)) {
              diag(
                dc,
                E0343,
                `\`${bad.path.join(".")}\` 不是 trait、类型集别名或约束别名，不能参与 \`+\` 约束组合；具体类型请改用 \`|\` 类型集别名`,
                bad.span,
              );
            }
          }
          for (const raw of ba.rawBoundItems) {
            const tr = dc.in.idx.traits.get(nomName(raw));
            if (tr !== undefined && tr.typeParams.length > 0) {
              const got = raw.segArgs[raw.path.length - 1]?.length ?? 0;
              if (got !== tr.typeParams.length) {
                diag(
                  dc,
                  E0346,
                  `泛型 trait \`${raw.path.join(".")}\` 需要 ${tr.typeParams.length} 个类型实参，实际传入 ${got} 个`,
                  raw.span,
                );
              }
            }
          }
        } else {
          if (d.targets.length > 1 && d.typeParams.length > 0) {
            diag(dc, E0343, `类型集别名 \`type ${d.name}\` 不允许带泛型形参`, d.span);
          }
          // P-32 规则 1：纯 `|` 类型集并集中禁止出现 trait 或约束别名
          if (d.targets.length > 1) {
            for (const ut of d.targets) {
              if (ut.kind === "TypeName") {
                const utk = nomName(ut);
                if (dc.in.idx.traits.has(utk) || AUTO_MARKER_TRAITS.has(utk) || dc.in.idx.boundAliases.has(utk)) {
                  diag(dc, E0343, `类型并集 \`|\` 中禁止出现 trait 或约束别名 \`${ut.path.join(".")}\``, ut.span);
                }
              }
            }
          }
        }
      }
    }
  }
}

export function initCtfe(dc: DeclCheckCtx): void {
  (dc.in.idx.typeQueryContext as { evalConstInt?: (expr: Expr) => number | null }).evalConstInt = (expr: Expr): number | null => {
    const v = evalConstVal(dc, expr, ISIZE, new Set(), new Map(), false);
    return v !== null && v.kind === "int" ? Number(v.v) : null;
  };
}

export function checkConstDecls(dc: DeclCheckCtx): void {
  for (const d of dc.in.file.items) {
    if (d.kind === "ConstDecl") {
      verifyConstDecl(dc, uOf(dc, d.name), d);
    } else if (d.kind === "StructDecl") {
      for (const m of d.members) {
        if (m.kind === "ConstDecl") verifyConstDecl(dc, `${uOf(dc, d.name)}.${m.name}`, m);
      }
    } else if (d.kind === "ImplDecl") {
      const ownerT = d.forType ?? ({ kind: "TypeName", path: d.target.path, segArgs: d.target.segArgs, declKey: d.target.declKey, declSegs: d.target.declSegs } as TypeExpr);
      const owner = ownerT.kind === "TypeName" ? nomName(ownerT) : nomName(d.target);
      for (const m of d.members) {
        if (m.kind === "ConstDecl") verifyConstDecl(dc, `${owner}.${m.name}`, m);
      }
    }
  }
}
