// ============================================================================
// sema/impl_pat —— 中立层 impl 目标模式、匹配/合一与提供者基础类型（R2p 下沉自 verify/decl_check/impl_pat.ts）
//
// 仅依赖 core/ast.ts、sema/type_names.ts 与 sema/type_subst.ts，零 verify/ 依赖（E43 中立守卫）。
// ============================================================================

import {
  lastTypeArgs,
  NON_CHILD_KEYS,
  SYNTAX_MARK_KEYS,
  type CallInst,
  type Expr,
  type FnDecl,
  type ImplDecl,
  type TypeAliasDecl,
  type TypeExpr,
  type TypeName,
} from "../core/ast.ts";
import { nomName } from "./type_names.ts";
import {
  canonicalErrorSpecKey,
  expandAliasWithMap,
  fnParamModesEqual,
  formatFnErrorSuffix,
  formatFnParamKey,
  intLitValue,
  isAbstractAssocProj,
  isConcreteAssocProj,
  structuralTypeEqForMatch,
} from "./type_subst.ts";

/** 节点规范化串：忽略 span 与 NON_CHILD_KEYS / SYNTAX_MARK_KEYS 的对象树深序列化 */
export function astStructuralKey(x: unknown): string {
  if (x === null || x === undefined) return "null";
  if (typeof x !== "object") return JSON.stringify(x);
  if (Array.isArray(x)) return `[${x.map(astStructuralKey).join(",")}]`;
  const o = x as Record<string, unknown>;
  return `{${Object.keys(o)
    .filter((k) => !NON_CHILD_KEYS.has(k) && !SYNTAX_MARK_KEYS.has(k))
    .sort()
    .map((k) => `${k}:${astStructuralKey(o[k])}`)
    .join(",")}}`;
}

/** 类型名稳定头键（不依赖 activeNames：优先 declKey，否则取 declSegs/末段名） */
export function stableTypeHeadKey(t: TypeName): string {
  if (t.declKey !== undefined) return t.declKey;
  if (t.declSegs !== undefined && t.declSegs >= 1 && t.declSegs <= t.path.length) {
    return t.path[t.declSegs - 1]!;
  }
  return t.path[t.path.length - 1] ?? "";
}

// ============================================================================
// P-24 / R8：impl 实体层——完整目标模式 + 匹配/合一 + 提供者解析
// 方法/算符/drop/关联函数一律按 impl 实体分派；head 键仅作分桶粗筛。
// ============================================================================

export type ImplPatArg =
  | { readonly k: "p"; readonly name: string }
  | { readonly k: "c"; readonly s: string; readonly bind: boolean }
  | ImplPat;

export type ImplPat =
  | { readonly k: "p"; readonly name: string }
  | { readonly k: "t"; readonly name: string; readonly args: readonly ImplPatArg[] }
  | { readonly k: "arr"; readonly len: string; readonly bindLen: boolean; readonly elem: ImplPat }
  | { readonly k: "slice"; readonly mutable: boolean; readonly elem: ImplPat }
  | { readonly k: "tup"; readonly items: readonly ImplPat[] }
  | { readonly k: "nul"; readonly inner: ImplPat }
  | { readonly k: "ref"; readonly ctor: string; readonly params: readonly string[]; readonly inner: ImplPat }
  | {
      readonly k: "fn";
      readonly params: readonly ImplPat[];
      readonly paramModes: readonly ("mut" | "own" | null)[];
      readonly ret: ImplPat | null;
      readonly retError: string | null;
    }
  | {
      readonly k: "dyn";
      readonly mutable: boolean;
      readonly trait: string;
      readonly args: readonly ImplPatArg[];
    }
  | {
      readonly k: "res";
      readonly ok: ImplPat;
      readonly err: string;
    }
  | { readonly k: "oth"; readonly s: string };

export interface ImplEntity {
  readonly id: number;
  readonly decl: ImplDecl;
  readonly target: ImplPat;
  readonly head: string;
  readonly tps: readonly string[];
  readonly trait: string | null;
  /** trait impl 目标 TypeExpr（forType）；固有 impl 为裸 target 的 TypeName 形态 */
  readonly forType: TypeExpr;
  /** P-24 IT-2/IT-3：目标含未声明名/投影或 impl 形参未出现在目标 → malformed，不注册提供者 */
  readonly malformed: string | null;
  /** 声明该 impl 所在的模块键（用于合并同模块配对 .jni/.jn 重复登记的同一绑定） */
  readonly modKey?: string;
  /** 固有 impl 的规范化约束后缀（台账 D340 #1，设计卡 FC-3；trait impl 为空串） */
  readonly boundsSuffix: string;
  /** R2p：对应 ImplProviderTable 中的稳定 ImplKey */
  readonly implKey?: string;
}

export interface ImplProvider {
  readonly entity: ImplEntity;
  readonly fn: FnDecl;
  readonly viaDefault: boolean;
  /** Q3=A / R2p：固有方法覆盖 trait impl 时，provider.entity 保持为 trait impl（锁定匹配目标），实际被调固有实体记于此处 */
  readonly coveredByInherent?: { readonly entity: ImplEntity; readonly fn: FnDecl };
  /** R2p：经 ImplProviderTable 结算出的稳定提供者函数键 FnKey */
  readonly providerFn?: string;
}

/** 目标模式中的变量名集（`{k:"p"}` 与可绑常量位）——impl 形参是模式变量时缺绑定即未定；
    非变量名（`impl W<i32>` 派生的 `i32`）由运行期 tpPos 取节点实参回退 */
export function patVarsOf(p: ImplPat | ImplPatArg, acc: Set<string> = new Set()): Set<string> {
  if (p.k === "p") acc.add(p.name);
  else if (p.k === "c" && p.bind === true) acc.add(p.s);
  else if (p.k === "t") for (const a of p.args) patVarsOf(a, acc);
  else if (p.k === "arr") { patVarsOf(p.elem, acc); if (p.bindLen) acc.add(p.len); }
  else if (p.k === "slice") patVarsOf(p.elem, acc);
  else if (p.k === "tup") for (const a of p.items) patVarsOf(a, acc);
  else if (p.k === "nul" || p.k === "ref") patVarsOf(p.inner, acc);
  else if (p.k === "fn") { for (const a of p.params) patVarsOf(a, acc); if (p.ret !== null) patVarsOf(p.ret, acc); }
  else if (p.k === "dyn") for (const a of p.args) patVarsOf(a, acc);
  else if (p.k === "res") patVarsOf(p.ok, acc);
  return acc;
}

export const normHead = (n: string, ptrBytes: 4 | 8 = 8): string =>
  n === "isize" ? (ptrBytes === 4 ? "i32" : "i64") : n === "usize" ? (ptrBytes === 4 ? "u32" : "u64") : n;

/** 常量泛型实参规范键（D395 / 设计卡 FC-13）：先判 impl 常量形参遮蔽，再经统一 evalConstInt 归约具体常量表达式 */
export function constKeyOf(
  a: TypeExpr | undefined,
  tpNames: ReadonlySet<string>,
  evalConstInt?: (e: Expr) => number | null,
): { s: string; bind: boolean } {
  if (a === undefined) return { s: "?", bind: false };
  if (a.kind === "TypeConstArg") {
    const x = a.expr;
    if (x.kind === "IdentExpr" && tpNames.has(x.name)) return { s: x.name, bind: true };
    if (evalConstInt !== undefined) {
      const ev = evalConstInt(x);
      if (ev !== null) return { s: `#${ev}`, bind: false };
    }
    if (x.kind === "LiteralExpr") {
      const iv = intLitValue(x.value);
      return { s: `#${iv !== null ? iv.toString() : x.value}`, bind: false };
    }
    if (x.kind === "IdentExpr") return { s: x.name, bind: tpNames.has(x.name) };
    return { s: `expr:${astStructuralKey(x)}`, bind: false };
  }
  if (a.kind === "TypeName" && a.path.length === 1 && (a.segArgs[0]?.length ?? 0) === 0) {
    const n = a.path[0]!;
    if (tpNames.has(n)) return { s: n, bind: true };
    if (evalConstInt !== undefined) {
      const ev = evalConstInt({
        kind: "IdentExpr",
        name: n,
        ...(a.declKey !== undefined ? { declKey: a.declKey } : {}),
        span: a.span,
      });
      if (ev !== null) return { s: `#${ev}`, bind: false };
    }
    return { s: n, bind: false };
  }
  return { s: `ty:${astStructuralKey(a)}`, bind: false };
}

function arrayLenKeyOf(
  x: Extract<TypeExpr, { kind: "TypeArray" }>,
  evalConstInt?: (e: Expr) => number | null,
): string {
  if (x.lenExpr !== undefined) {
    if (evalConstInt !== undefined) {
      const ev = evalConstInt(x.lenExpr);
      if (ev !== null) return String(ev);
    }
    if (x.lenExpr.kind === "LiteralExpr") {
      const iv = intLitValue(x.lenExpr.value);
      if (iv !== null) return iv.toString();
    }
    return `expr:${astStructuralKey(x.lenExpr)}`;
  }
  const iv = intLitValue(x.len);
  return iv !== null ? iv.toString() : x.len;
}

/** impl 目标里可辨认的具体名（标量/声明头/别名）：非此即未声明名（P-24 IT-1(b) → E0516） */
export type KnownName = (n: string) => boolean;

export function patOfType(
  t: TypeExpr,
  tpNames: ReadonlySet<string>,
  aliases: ReadonlyMap<string, TypeAliasDecl>,
  known?: KnownName,
  implicitOut?: Set<string>,
  ptrBytes: 4 | 8 = 8,
  evalConstInt?: (e: Expr) => number | null,
  headKeyOf: (tn: TypeName) => string = nomName,
): ImplPat {
  const x = expandAliasWithMap(t, aliases) ?? t;
  const asVar = (n: string): boolean => {
    if (tpNames.has(n)) return true;
    if (known !== undefined && !known(n)) {
      implicitOut?.add(n);
      return true;
    }
    return false;
  };
  const patOfArgs = (args: readonly TypeExpr[]): readonly ImplPatArg[] =>
    args.map((a) => {
      if (a.kind !== "TypeConstArg") return patOfType(a, tpNames, aliases, known, implicitOut, ptrBytes, evalConstInt, headKeyOf);
      const ck = constKeyOf(a, tpNames, evalConstInt);
      // 常量位的未声明名同样是 IT-1(b) 违例（已声明形参走 bind，已知常量名不算）
      if (!ck.bind && known !== undefined && a.expr.kind === "IdentExpr" && !known(a.expr.name) && !ck.s.startsWith("#")) implicitOut?.add(a.expr.name);
      return { k: "c", ...ck };
    });
  switch (x.kind) {
    case "TypeName": {
      const n = headKeyOf(x);
      const args = lastTypeArgs(x);
      if (args.length === 0 && asVar(n)) return { k: "p", name: n };
      return {
        k: "t", name: normHead(n, ptrBytes),
        args: patOfArgs(args),
      };
    }
    case "TypeArray": {
      // 长度位只有标识符形才可绑定（`[N]u8` 的 N）；`[2]u8` 的数字字面量是常量长度，不是绑定名
      const lenIdent = x.lenExpr === undefined ? x.len : x.lenExpr.kind === "IdentExpr" ? x.lenExpr.name : null;
      const bindLen =
        lenIdent !== null &&
        (tpNames.has(lenIdent) ||
          (known !== undefined && /^[A-Za-z_]/.test(lenIdent) && !known(lenIdent) && (implicitOut?.add(lenIdent), true)));
      return {
        k: "arr",
        len: bindLen ? lenIdent : arrayLenKeyOf(x, evalConstInt),
        bindLen,
        elem: patOfType(x.elem, tpNames, aliases, known, implicitOut, ptrBytes, evalConstInt, headKeyOf),
      };
    }
    case "TypeSlice":
      return { k: "slice", mutable: Boolean(x.mutable), elem: patOfType(x.elem, tpNames, aliases, known, implicitOut, ptrBytes, evalConstInt, headKeyOf) };
    case "TypeTuple":
      return { k: "tup", items: x.items.map((i) => patOfType(i, tpNames, aliases, known, implicitOut, ptrBytes, evalConstInt, headKeyOf)) };
    case "TypeNullable":
      return { k: "nul", inner: patOfType(x.inner, tpNames, aliases, known, implicitOut, ptrBytes, evalConstInt, headKeyOf) };
    case "TypeRef":
      return { k: "ref", ctor: x.ctor, params: x.params, inner: patOfType(x.inner, tpNames, aliases, known, implicitOut, ptrBytes, evalConstInt, headKeyOf) };
    case "TypeFn":
      return {
        k: "fn",
        params: x.params.map((p) => patOfType(p, tpNames, aliases, known, implicitOut, ptrBytes, evalConstInt, headKeyOf)),
        paramModes: x.params.map((_, i) => x.paramModes[i] ?? null),
        ret: x.ret !== null ? patOfType(x.ret.type, tpNames, aliases, known, implicitOut, ptrBytes, evalConstInt, headKeyOf) : null,
        retError: x.ret !== null ? canonicalErrorSpecKey(x.ret.error, aliases) : null,
      };
    case "TypeDyn":
      return {
        k: "dyn",
        mutable: x.mode === "mut",
        trait: headKeyOf(x.target),
        args: patOfArgs(lastTypeArgs(x.target)),
      };
    case "TypeResult":
      return {
        k: "res",
        ok: patOfType(x.ok, tpNames, aliases, known, implicitOut, ptrBytes, evalConstInt, headKeyOf),
        err: canonicalErrorSpecKey(x.error, aliases) ?? "AnyError",
      };
    default:
      return { k: "oth", s: astStructuralKey(x) };
  }
}

export function patBucket(p: ImplPat): string {
  switch (p.k) {
    case "t": return p.name;
    case "slice": return p.mutable ? "mut []T" : "[]T";
    case "arr": return "[N]T";
    case "fn": return "fn";
    case "nul": case "ref": return patBucket(p.inner);
    default: return "*";
  }
}

export function serPat(p: ImplPat | ImplPatArg): string {
  switch (p.k) {
    case "p": return `?${p.name}`;
    case "c": return `#${p.s}`;
    case "t": return p.args.length === 0 ? p.name : `${p.name}<${p.args.map(serPat).join(",")}>`;
    case "arr": return `[${p.len}]${serPat(p.elem)}`;
    case "slice": return `${p.mutable ? "mut " : ""}[]${serPat(p.elem)}`;
    case "tup": return `(${p.items.map(serPat).join(",")})`;
    case "nul": return `${serPat(p.inner)}?`;
    case "ref": return `${p.ctor}${p.params.length > 0 ? `(${p.params.join(",")})` : ""} ${serPat(p.inner)}`;
    case "fn": {
      const ps = p.params.map((param, i) => formatFnParamKey(p.paramModes[i], serPat(param))).join(",");
      const retStr = p.ret !== null ? (p.ret.k === "fn" ? `(${serPat(p.ret)})` : serPat(p.ret)) : "void";
      return `fn(${ps})->${retStr}${formatFnErrorSuffix(p.retError)}`;
    }
    case "dyn": {
      const head = `${p.mutable ? "mut " : ""}dyn ${p.trait}`;
      return p.args.length === 0 ? head : `${head}<${p.args.map(serPat).join(",")}>`;
    }
    case "res":
      return `${serPat(p.ok)}${formatFnErrorSuffix(p.err)}`;
    case "oth": return `~${p.s}`;
  }
}

/** 目标模式匹配：pat 形参位绑定到 ty 的具体 TypeExpr；aliases 展开 ty 侧别名 */
export function matchPat(
  pat: ImplPat,
  ty: TypeExpr,
  env: Map<string, TypeExpr>,
  tpNames: ReadonlySet<string>,
  aliases: ReadonlyMap<string, TypeAliasDecl>,
  ptrBytes: 4 | 8 = 8,
  evalConstInt?: (e: Expr) => number | null,
  headKeyOf: (tn: TypeName) => string = nomName,
): boolean {
  const x = expandAliasWithMap(ty, aliases) ?? ty;
  if (pat.k === "p") {
    const prev = env.get(pat.name);
    if (prev !== undefined) return structuralTypeEqForMatch(prev, x, { targetPtrBytes: ptrBytes, typeAliases: aliases, evalConstInt });
    env.set(pat.name, x);
    return true;
  }
  const matchPatArgs = (pArgs: readonly ImplPatArg[], xs: readonly TypeExpr[]): boolean => {
    if (xs.length !== pArgs.length) return false;
    for (let i = 0; i < pArgs.length; i++) {
      const pa = pArgs[i]!, xa = xs[i]!;
      if (pa.k === "c") {
        if (pa.bind) {
          const prevC = env.get(pa.s);
          if (prevC !== undefined) {
            const pk = constKeyOf(prevC, new Set(), evalConstInt);
            const xk = constKeyOf(xa, new Set(), evalConstInt);
            if (pk.s !== xk.s) return false;
            continue;
          }
          env.set(pa.s, xa);
          continue;
        }
        const k = constKeyOf(xa, new Set(), evalConstInt);
        if (k.s !== pa.s || k.bind) return false;
        continue;
      }
      if (pa.k === "p") {
        const prev = env.get(pa.name);
        if (prev !== undefined) {
          if (!structuralTypeEqForMatch(prev, xa, { targetPtrBytes: ptrBytes, typeAliases: aliases, evalConstInt })) return false;
          continue;
        }
        env.set(pa.name, xa);
        continue;
      }
      if (!matchPat(pa, xa, env, tpNames, aliases, ptrBytes, evalConstInt, headKeyOf)) return false;
    }
    return true;
  };
  switch (pat.k) {
    case "t": {
      if (x.kind !== "TypeName" || isConcreteAssocProj(x) || isAbstractAssocProj(x)) return false;
      if (normHead(headKeyOf(x), ptrBytes) !== pat.name) return false;
      return matchPatArgs(pat.args, lastTypeArgs(x));
    }
    case "arr": {
      if (x.kind !== "TypeArray") return false;
      if (pat.bindLen) env.set(pat.len, xa_lenOf(x));
      else {
        const xl = arrayLenKeyOf(x, evalConstInt);
        if (xl !== pat.len) return false;
      }
      return matchPat(pat.elem, x.elem, env, tpNames, aliases, ptrBytes, evalConstInt, headKeyOf);
    }
    case "slice": return x.kind === "TypeSlice" && Boolean(x.mutable) === pat.mutable && matchPat(pat.elem, x.elem, env, tpNames, aliases, ptrBytes, evalConstInt, headKeyOf);
    case "tup": {
      if (x.kind !== "TypeTuple" || x.items.length !== pat.items.length) return false;
      return pat.items.every((it, i) => matchPat(it, x.items[i]!, env, tpNames, aliases, ptrBytes, evalConstInt, headKeyOf));
    }
    case "nul": return x.kind === "TypeNullable" && matchPat(pat.inner, x.inner, env, tpNames, aliases, ptrBytes, evalConstInt, headKeyOf);
    case "ref": return x.kind === "TypeRef" && x.ctor === pat.ctor && x.params.join(",") === pat.params.join(",") && matchPat(pat.inner, x.inner, env, tpNames, aliases, ptrBytes, evalConstInt, headKeyOf);
    case "fn": {
      if (x.kind !== "TypeFn" || x.params.length !== pat.params.length) return false;
      if (!fnParamModesEqual(pat.paramModes, x.paramModes, pat.params.length)) return false;
      const xErr = x.ret !== null ? canonicalErrorSpecKey(x.ret.error, aliases) : null;
      if (pat.retError !== xErr) return false;
      if (!pat.params.every((pp, i) => matchPat(pp, x.params[i]!, env, tpNames, aliases, ptrBytes, evalConstInt, headKeyOf))) return false;
      if (pat.ret !== null) return matchPat(pat.ret, x.ret.type, env, tpNames, aliases, ptrBytes, evalConstInt, headKeyOf);
      return true;
    }
    case "dyn": {
      if (x.kind !== "TypeDyn") return false;
      if ((x.mode === "mut") !== pat.mutable || headKeyOf(x.target) !== pat.trait) return false;
      return matchPatArgs(pat.args, lastTypeArgs(x.target));
    }
    case "res": {
      if (x.kind !== "TypeResult") return false;
      const xErr = canonicalErrorSpecKey(x.error, aliases) ?? "AnyError";
      return pat.err === xErr && matchPat(pat.ok, x.ok, env, tpNames, aliases, ptrBytes, evalConstInt, headKeyOf);
    }
    default:
      return astStructuralKey(x) === pat.s;
  }
}

export function xa_lenOf(x: Extract<TypeExpr, { kind: "TypeArray" }>): TypeExpr {
  return { kind: "TypeName", path: [x.len], segArgs: [[]], span: x.span } as TypeExpr;
}

/** 模式对模式合一（双侧变量位都可绑；用于 E0317 重叠判定） */
export function unifyPat(
  a: ImplPatArg,
  b: ImplPatArg,
  env: Map<string, ImplPatArg>,
): boolean {
  if (a.k === "p") { const p = env.get(`L${a.name}`); if (p !== undefined) return patEq(p, b); env.set(`L${a.name}`, b); return true; }
  if (b.k === "p") { const p = env.get(`R${b.name}`); if (p !== undefined) return patEq(a, p); env.set(`R${b.name}`, a); return true; }
  if (a.k === "c" || b.k === "c") {
    if (a.k === "c" && a.bind) { env.set(`LC${a.s}`, b); return true; }
    if (b.k === "c" && b.bind) { env.set(`RC${b.s}`, a); return true; }
    return a.k === "c" && b.k === "c" && a.s === b.s;
  }
  if (a.k !== b.k) return false;
  switch (a.k) {
    case "t": {
      const bb = b as { k: "t"; name: string; args: readonly ImplPatArg[] };
      return a.name === bb.name && a.args.length === bb.args.length && a.args.every((x, i) => unifyPat(x, bb.args[i]!, env));
    }
    case "arr": {
      const bb = b as { k: "arr"; len: string; bindLen: boolean; elem: ImplPat };
      const lenOk = a.bindLen || bb.bindLen || a.len === bb.len;
      return lenOk && unifyPat(a.elem, bb.elem, env);
    }
    case "slice": {
      const bb = b as { mutable: boolean; elem: ImplPat };
      return a.mutable === bb.mutable && unifyPat(a.elem, bb.elem, env);
    }
    case "tup": {
      const bb = b as { items: readonly ImplPat[] };
      return a.items.length === bb.items.length && a.items.every((x, i) => unifyPat(x, bb.items[i]!, env));
    }
    case "nul": return unifyPat(a.inner, (b as { inner: ImplPat }).inner, env);
    case "ref": {
      const bb = b as { ctor: string; params: readonly string[]; inner: ImplPat };
      return a.ctor === bb.ctor && a.params.join(",") === bb.params.join(",") && unifyPat(a.inner, bb.inner, env);
    }
    case "fn": {
      const bb = b as Extract<ImplPat, { k: "fn" }>;
      return a.params.length === bb.params.length &&
        fnParamModesEqual(a.paramModes, bb.paramModes, a.params.length) &&
        a.retError === bb.retError &&
        a.params.every((x, i) => unifyPat(x, bb.params[i]!, env)) &&
        (a.ret === null || bb.ret === null || unifyPat(a.ret, bb.ret, env));
    }
    case "dyn": {
      const bb = b as Extract<ImplPat, { k: "dyn" }>;
      return a.mutable === bb.mutable &&
        a.trait === bb.trait &&
        a.args.length === bb.args.length &&
        a.args.every((x, i) => unifyPat(x, bb.args[i]!, env));
    }
    case "res": {
      const bb = b as Extract<ImplPat, { k: "res" }>;
      return a.err === bb.err && unifyPat(a.ok, bb.ok, env);
    }
    default: return a.k === "oth" && b.k === "oth" && a.s === b.s;
  }
}

export function patEq(a: ImplPatArg, b: ImplPatArg): boolean {
  return serPat(a as ImplPat) === serPat(b as ImplPat);
}

export function implIdOf(e: ImplEntity): string {
  return `${e.trait ?? ""}|${serPat(e.target)}${e.boundsSuffix}`;
}

/** 接收者 TypeExpr 的分桶键（与 patBucket 同口径） */
export function recvBucketOf(
  t: TypeExpr,
  aliases: ReadonlyMap<string, TypeAliasDecl>,
  ptrBytes: 4 | 8 = 8,
  headKeyOf: (tn: TypeName) => string = nomName,
): string | null {
  const x = expandAliasWithMap(t, aliases) ?? t;
  switch (x.kind) {
    case "TypeName": return isConcreteAssocProj(x) || isAbstractAssocProj(x) ? null : normHead(headKeyOf(x), ptrBytes);
    case "TypeSlice": return x.mutable ? "mut []T" : "[]T";
    case "TypeArray": return "[N]T";
    case "TypeFn": return "fn";
    case "TypeNullable": return recvBucketOf(x.inner, aliases, ptrBytes, headKeyOf);
    case "TypeRef": return recvBucketOf(x.inner, aliases, ptrBytes, headKeyOf);
    default: return null;
  }
}

/** 用户算符调用的分类（用户算符调用统一判定设计卡 §3.3） */
export type OpResolution =
  | { readonly k: "user"; readonly fn: FnDecl; readonly params: readonly (TypeExpr | null)[]; readonly ret: TypeExpr | null; readonly inst?: CallInst }
  | { readonly k: "declBad" }
  | { readonly k: "missing"; readonly recv: TypeExpr; readonly why: "none" | "inst" | "bound" | "tp" }
  | { readonly k: "tpOk" }
  | { readonly k: "builtin"; readonly recv: TypeExpr }
  | { readonly k: "opaque" };

/** 提供者表的键：成员名，或 `(算符, 元数)`（用户算符调用统一判定设计卡 §3.2） */
export type ProvKey = { readonly kind: "member"; readonly name: string } | { readonly kind: "op"; readonly op: string; readonly arity: number };
