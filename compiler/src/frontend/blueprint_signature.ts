// ============================================================================
// frontend/blueprint_signature —— 配对的 .jni 声明与 .jn 实现的一致性检查（E0114 / E0115，台账 D178、D194～D199；surface/02 §1）
//
// 这是“配对声明与签名是否一致”的**唯一定义处**。调用点在名字解析与 `stampPackage` 之后的 `sema/check.ts`：
// 单文件 `check`、多模块包装载与内存差分单元（`corpus.ts`）都经它，不在别处各写一份。
//
// 检查内容（2026-11-18、2026-11-19 用户裁定）：
//   1. 函数 / 方法签名（E0114）：函数名；类型形参与常量形参（个数、顺序、约束）；接收者模态；
//      形参个数、顺序与每个形参的名字、模态、类型；返回类型；错误域 `! E`。
//      类型按**展开别名（含跨模块导入别名）后解析到的类型身份（`declKey`）**比较；类型形参与 impl 形参按位置归一。
//   2. 属性（D195，E0114）：`.jn` 可以省略，自动沿用 `.jni`；两侧都写须一致；`.jni` 未写而 `.jn` 新增报 E0114。
//   3. 可见性（D194，E0114）：`.jn` 可以省略，以 `.jni` 为准；两侧都写须一致。
//   4. 类型体（D196、D197，E0114）：`.jn` 可以重述 `.jni` 已声明的 `struct` / `enum` / `error`，但须完全一致（按类型身份口径）。
//   5. 未在蓝图声明的 `pub` 项（D198，E0115）：`.jn` 中的 `pub` 函数、方法、类型、常量、静态变量须已在 `.jni` 声明；私有项不报。
// ============================================================================

import { declKeyOf, moduleKeyOf, NON_CHILD_KEYS } from "../core/ast.ts";
import type {
  AssocTypeDecl,
  Attribute,
  EnumDecl,
  ErrorDecl,
  ErrorSpec,
  FieldDecl,
  FnDecl,
  ImplDecl,
  ModuleFile,
  Param,
  StructDecl,
  TopDecl,
  TraitDecl,
  TypeAliasDecl,
  TypeExpr,
  TypeName,
  TypeParam,
  VariantDecl,
} from "../core/ast.ts";
import { ATTRIBUTES } from "../attributes/registry.gen.ts";
import {
  aliasBoundTargetsOf,
  buildBoundAliasContextFromFiles,
  expandAssocTypeBounds,
  expandBoundList,
  expandTraitSupertraits,
  expandTypeParamConstraints,
  type BoundAliasContext,
  type ExpandedConstraints,
} from "../verify/bound_alias.ts";
import { printType } from "./ast_printer.ts";
import { E0114, E0115 } from "./forbid.ts";
import type { SourceSpan } from "./span.ts";

export interface SigMismatch {
  readonly code: typeof E0114 | typeof E0115;
  /** 落点：.jn 实现侧对应的声明 */
  readonly span: SourceSpan;
  readonly message: string;
  readonly fixRecipe: string;
}

export const FIX_E0114 = "让 .jn 的声明、签名、属性、可见性与类型体与 .jni 逐成分一致（属性与可见性可在 .jn 省略以沿用 .jni）；要改声明，两边一起改。";
export const FIX_E0115 = "在配对的 .jni 蓝图中声明这个 pub 项，或去掉 .jn 中的 pub 修饰使其成为模块内私有项。";

interface AliasIndex {
  readonly byKey: ReadonlyMap<string, TypeAliasDecl>;
  readonly byName: ReadonlyMap<string, TypeAliasDecl>;
  readonly boundCtx: BoundAliasContext;
  readonly allFiles: readonly ModuleFile[];
}

interface Env {
  /** 名字 → 规范化后的写法（impl 形参 / 方法类型形参 / 别名形参的位置归一或实参代入） */
  readonly bind: ReadonlyMap<string, string>;
  readonly aliases: AliasIndex;
}

function serAny(x: unknown, env: Env): string {
  if (x === null || x === undefined) return "";
  if (typeof x !== "object") return String(x);
  if (Array.isArray(x)) return x.map((y) => serAny(y, env)).join(",");
  const o = x as Record<string, unknown>;
  if (o.kind === "IdentExpr" && typeof o.name === "string") return env.bind.get(o.name) ?? o.name;
  return `{${Object.keys(o).filter((k) => !NON_CHILD_KEYS.has(k)).sort().map((k) => `${k}:${serAny(o[k], env)}`).join(",")}}`;
}

/** 类型的规范身份串：展开别名（含跨模块 `declKey` 别名）、形参按位置归一、按 `declKey` 区分同名异源类型 */
function ser(t: TypeExpr, env: Env, seen: ReadonlySet<string> = new Set()): string {
  switch (t.kind) {
    case "TypeName": {
      const single = t.path.length === 1;
      const args = t.segArgs[t.segArgs.length - 1] ?? [];
      if (single && args.length === 0) {
        const b = env.bind.get(t.path[0]!);
        if (b !== undefined) return b;
      }
      const idKey = t.declKey;
      const alias =
        (idKey !== undefined ? env.aliases.byKey.get(idKey) : undefined) ??
        (single && idKey === undefined ? env.aliases.byName.get(t.path[0]!) : undefined);
      const seenKey = idKey ?? (single ? t.path[0]! : t.path.join("."));
      if (alias !== undefined && !seen.has(seenKey) && alias.targets.length === 1 && alias.typeParams.length === args.length) {
        const bind = new Map<string, string>();
        alias.typeParams.forEach((tp, i) => bind.set(tp.name, ser(args[i]!, env, seen)));
        return ser(alias.targets[0]!, { bind, aliases: env.aliases }, new Set([...seen, seenKey]));
      }
      if (idKey !== undefined) {
        return args.length === 0 ? `@${idKey}` : `@${idKey}<${args.map((x) => ser(x, env, seen)).join(",")}>`;
      }
      return t.path.map((s, i) => {
        const a = t.segArgs[i] ?? [];
        return a.length === 0 ? s : `${s}<${a.map((x) => ser(x, env, seen)).join(",")}>`;
      }).join(".");
    }
    case "TypeNullable": return `${ser(t.inner, env, seen)}?`;
    case "TypeRef": return `${t.ctor}${t.params.length > 0 ? `(${t.params.join(",")})` : ""}${t.brand !== null ? `('${t.brand})` : ""} ${ser(t.inner, env, seen)}`;
    case "TypeBrand": return `'${t.name}`;
    case "TypeConstArg": return `#${serAny(t.expr, env)}`;
    case "TypeArray": {
      const lenId = t.lenExpr === undefined ? null : t.lenExpr.kind === "IdentExpr" ? t.lenExpr.name : null;
      const len = lenId !== null ? (env.bind.get(lenId) ?? lenId) : t.lenExpr !== undefined ? `#${serAny(t.lenExpr, env)}` : t.len;
      return `[${len}]${ser(t.elem, env, seen)}`;
    }
    case "TypeSlice": return `[]${ser(t.elem, env, seen)}`;
    case "TypeDyn": return `${t.mode !== null ? "mut " : ""}dyn ${ser(t.target, env, seen)}`;
    case "TypeTuple": return `(${t.items.map((x) => ser(x, env, seen)).join(",")})`;
    case "TypeFn": return `fn(${t.params.map((p, i) => `${t.paramModes[i] ?? ""} ${ser(p, env, seen)}`).join(",")})->${ser(t.ret.type, env, seen)}${errKey(t.ret.error, env)}`;
    case "TypeResult": return `${ser(t.ok, env, seen)}!${errKey(t.error, env)}`;
  }
}

/** 错误域的规范写法：无 / 任意（`! AnyError` 等同省略目标的 `!`）/ 单一 / 联合（无序） */
function errKey(e: ErrorSpec | null, env: Env): string {
  if (e === null) return "-";
  const one = (n: TypeName): string => ser(n, env);
  if (e.kind === "ErrorAny") return "any";
  if (e.kind === "ErrorSingle") return one(e.target) === "AnyError" ? "any" : one(e.target);
  return [...e.targets.map(one)].sort().join("|");
}

function printErr(e: ErrorSpec | null): string {
  if (e === null) return "无";
  if (e.kind === "ErrorAny") return "!";
  if (e.kind === "ErrorSingle") return `! ${printType(e.target)}`;
  return `! (${e.targets.map((t) => printType(t)).join(" | ")})`;
}

const printRet = (f: FnDecl): string => (f.ret === null ? "void" : printType(f.ret.type));
const paramMode = (p: Param): string => (p.mode === null ? "只读" : p.mode);

function buildAliases(bp: ModuleFile, im: ModuleFile, allModules: readonly ModuleFile[]): AliasIndex {
  const byKey = new Map<string, TypeAliasDecl>();
  const byName = new Map<string, TypeAliasDecl>();
  const allFiles = [...allModules, bp, im];
  for (const f of allFiles) {
    const mk = moduleKeyOf(f);
    for (const it of f.items) {
      if (it.kind === "TypeAliasDecl") {
        byKey.set(declKeyOf(mk, it.name), it);
      }
    }
  }
  for (const f of [bp, im]) {
    for (const it of f.items) {
      if (it.kind === "TypeAliasDecl") byName.set(it.name, it);
    }
  }
  const boundCtx = buildBoundAliasContextFromFiles(allFiles);
  return { byKey, byName, boundCtx, allFiles };
}

/** impl 实体的规范配对键：按解析后的类型身份 + 展开别名序列化，impl 形参按位置归一 */
function implKeyOf(d: ImplDecl, aliases: AliasIndex): string {
  const bind = new Map<string, string>();
  d.typeParams.forEach((tp, i) => bind.set(tp.name, `?${i}`));
  const env: Env = { bind, aliases };
  if (d.forType !== null) return `${ser(d.target, env)}|${ser(d.forType, env)}`;
  return `|${ser(d.target, env)}`;
}

interface FnEntry {
  readonly fn: FnDecl;
  /** impl 实体键（自由函数为 null）；impl 形参名按位置 */
  readonly implKey: string | null;
  readonly implTps: readonly TypeParam[];
  readonly implLabel: string | null;
}

function collectFns(file: ModuleFile, aliases: AliasIndex): Map<string, FnEntry> {
  const out = new Map<string, FnEntry>();
  for (const it of file.items as readonly TopDecl[]) {
    if (it.kind === "FnDecl") out.set(it.name, { fn: it, implKey: null, implTps: [], implLabel: null });
    else if (it.kind === "ImplDecl") {
      const key = implKeyOf(it, aliases);
      const label = printType(it.forType ?? it.target);
      for (const m of it.members) {
        if (m.kind === "FnDecl") out.set(`${key}.${m.name}`, { fn: m, implKey: key, implTps: it.typeParams, implLabel: label });
      }
    }
  }
  return out;
}

/** 两侧的类型形参各自按位置归一：impl 形参 `?i`、方法类型形参 `!j` */
function envOf(e: FnEntry, aliases: AliasIndex): Env {
  const bind = new Map<string, string>();
  e.implTps.forEach((tp, i) => bind.set(tp.name, `?${i}`));
  e.fn.typeParams.forEach((tp, j) => bind.set(tp.name, `!${j}`));
  return { bind, aliases };
}

function serExpandedConstraints(exp: ExpandedConstraints, env: Env, seen?: ReadonlySet<string>): string {
  const bounds = [...new Set(exp.traits.map((tr) => ser(tr.node, env, seen)))].sort().join("+");
  const unions = [...new Set((exp.rawUnionTypes ?? []).map((u) => ser(u, env, seen)))].sort().join("|");
  return `${bounds}${unions !== "" ? `:${unions}` : ""}`;
}

function tpKey(tp: TypeParam, env: Env): string {
  if (tp.isConst === true) return `const ${tp.constType ? ser(tp.constType, env) : ""}`;
  return serExpandedConstraints(expandTypeParamConstraints(tp, env.aliases.boundCtx), env);
}

function attrText(a: Attribute): string {
  if (!a.hasParens && a.args.length === 0) return `@${a.name}`;
  const args = a.args.map((x) => (x.key !== undefined ? `${x.key}=${x.text}` : x.text)).join(", ");
  return `@${a.name}(${args})`;
}

const DECL_ATTR_NAMES: ReadonlySet<string> = new Set(ATTRIBUTES.filter((a) => a.category === "声明").map((a) => a.name));

function attrMap(attrs: readonly Attribute[] | undefined): Map<string, string[]> {
  const m = new Map<string, string[]>();
  for (const a of attrs ?? []) {
    if (!DECL_ATTR_NAMES.has(a.name)) continue;
    const list = m.get(a.name) ?? [];
    list.push(attrText(a));
    m.set(a.name, list);
  }
  for (const list of m.values()) list.sort();
  return m;
}

/** 声明属性差异（D195、U1）：只比较类别为“声明”的属性（来源 next/09 生成物）；`.jn` 可以省略（自动沿用 `.jni`），写了须与 `.jni` 一致且不得新增；实现属性不参与比较 */
function attrDiffs(bpAttrs: readonly Attribute[] | undefined, imAttrs: readonly Attribute[] | undefined): string[] {
  const out: string[] = [];
  const imMap = attrMap(imAttrs);
  if (imMap.size === 0) return out;
  const bpMap = attrMap(bpAttrs);
  for (const [name, imVals] of imMap) {
    const bpVals = bpMap.get(name);
    if (bpVals === undefined) {
      out.push(`属性 \`${imVals.join(" ")}\`：.jni 未声明，.jn 不得新增`);
    } else if (bpVals.join("|") !== imVals.join("|")) {
      out.push(`属性 \`@${name}\`：.jni \`${bpVals.join(" ")}\`，.jn \`${imVals.join(" ")}\``);
    }
  }
  return out;
}

/** 一对同键函数的差异清单（空 = 一致） */
function fnDiffs(bp: FnEntry, im: FnEntry, aliases: AliasIndex): string[] {
  const out: string[] = [];
  const be = envOf(bp, aliases), ie = envOf(im, aliases);
  const bf = bp.fn, mf = im.fn;
  // 可见性（D194）：.jn 可以省略以沿用 .jni；两侧都写须一致
  if (bf.vis !== null && mf.vis !== null && bf.vis !== mf.vis) {
    out.push(`可见性：.jni \`${bf.vis}\`，.jn \`${mf.vis}\``);
  }
  // 属性（D195）：.jn 可以省略以沿用 .jni；写了须与 .jni 一致且不得新增
  out.push(...attrDiffs(bf.attrs, mf.attrs));
  // 类型形参与常量形参：个数、顺序、约束
  if (bf.typeParams.length !== mf.typeParams.length) {
    out.push(`类型形参 / 常量形参个数：.jni ${bf.typeParams.length} 个，.jn ${mf.typeParams.length} 个`);
  } else {
    bf.typeParams.forEach((tp, i) => {
      const a = tpKey(tp, be), b = tpKey(mf.typeParams[i]!, ie);
      if (a !== b) out.push(`第 ${i + 1} 个类型形参 \`${tp.name}\` 的约束：.jni \`${a === "" ? "无" : a}\`，.jn \`${b === "" ? "无" : b}\``);
    });
  }
  // 接收者与形参
  const bSelf = bf.params.find((p) => p.isSelf), mSelf = mf.params.find((p) => p.isSelf);
  if ((bSelf === undefined) !== (mSelf === undefined)) {
    out.push(`接收者：.jni ${bSelf === undefined ? "没有 self" : "有 self"}，.jn ${mSelf === undefined ? "没有 self" : "有 self"}`);
  } else if (bSelf !== undefined && mSelf !== undefined && bSelf.mode !== mSelf.mode) {
    out.push(`接收者模态：.jni \`${paramMode(bSelf)} self\`，.jn \`${paramMode(mSelf)} self\``);
  }
  const bp2 = bf.params.filter((p) => !p.isSelf), mp2 = mf.params.filter((p) => !p.isSelf);
  if (bp2.length !== mp2.length) {
    out.push(`形参个数：.jni ${bp2.length} 个，.jn ${mp2.length} 个`);
  } else {
    bp2.forEach((p, i) => {
      const q = mp2[i]!;
      if (p.name !== q.name) out.push(`第 ${i + 1} 个形参的名字：.jni \`${p.name}\`，.jn \`${q.name}\`（契约按名字引用形参）`);
      if (p.mode !== q.mode) out.push(`形参 \`${p.name}\` 的模态：.jni \`${paramMode(p)}\`，.jn \`${paramMode(q)}\``);
      const pt = p.type === null ? "" : ser(p.type, be), qt = q.type === null ? "" : ser(q.type, ie);
      if (pt !== qt) out.push(`形参 \`${p.name}\` 的类型：.jni \`${p.type === null ? "无" : printType(p.type)}\`，.jn \`${q.type === null ? "无" : printType(q.type)}\``);
    });
  }
  if ((bf.variadic === null) !== (mf.variadic === null)) {
    out.push(`可变参数：.jni ${bf.variadic === null ? "没有" : "有"}，.jn ${mf.variadic === null ? "没有" : "有"}`);
  } else if (bf.variadic !== null && mf.variadic !== null && ser(bf.variadic.type, be) !== ser(mf.variadic.type, ie)) {
    out.push(`可变参数的类型：.jni \`${printType(bf.variadic.type)}\`，.jn \`${printType(mf.variadic.type)}\``);
  }
  // 返回类型与错误域（省略返回类型等同 void）
  const VOID = "void";
  const bRet = bf.ret === null ? VOID : ser(bf.ret.type, be), mRet = mf.ret === null ? VOID : ser(mf.ret.type, ie);
  if (bRet !== mRet) out.push(`返回类型：.jni \`${printRet(bf)}\`，.jn \`${printRet(mf)}\``);
  const bErr = errKey(bf.ret?.error ?? null, be), mErr = errKey(mf.ret?.error ?? null, ie);
  if (bErr !== mErr) out.push(`错误域：.jni \`${printErr(bf.ret?.error ?? null)}\`，.jn \`${printErr(mf.ret?.error ?? null)}\``);
  return out;
}

type TypeBodyDecl = StructDecl | EnumDecl | ErrorDecl;

function fieldsOf(s: StructDecl): FieldDecl[] {
  return s.members.filter((m): m is FieldDecl => m.kind === "FieldDecl");
}

function variantDiffs(bv: VariantDecl, mv: VariantDecl, be: Env, ie: Env): string[] {
  const out: string[] = [];
  if (bv.name !== mv.name) {
    out.push(`变体名：.jni \`${bv.name}\`，.jn \`${mv.name}\``);
    return out;
  }
  const bTuple = bv.tuplePayload, mTuple = mv.tuplePayload;
  const bRec = bv.recordPayload, mRec = mv.recordPayload;
  if ((bTuple !== null) !== (mTuple !== null) || (bRec !== null) !== (mRec !== null)) {
    out.push(`变体 \`${bv.name}\` 的载荷形态不一致`);
    return out;
  }
  if (bTuple !== null && mTuple !== null) {
    if (bTuple.length !== mTuple.length) {
      out.push(`变体 \`${bv.name}\` 的载荷个数：.jni ${bTuple.length} 个，.jn ${mTuple.length} 个`);
    } else {
      bTuple.forEach((bt, i) => {
        if (ser(bt, be) !== ser(mTuple[i]!, ie)) {
          out.push(`变体 \`${bv.name}\` 第 ${i + 1} 个载荷类型：.jni \`${printType(bt)}\`，.jn \`${printType(mTuple[i]!)}\``);
        }
      });
    }
  }
  if (bRec !== null && mRec !== null) {
    if (bRec.length !== mRec.length) {
      out.push(`变体 \`${bv.name}\` 的字段个数：.jni ${bRec.length} 个，.jn ${mRec.length} 个`);
    } else {
      bRec.forEach((bf, i) => {
        const mf = mRec[i]!;
        if (bf.name !== mf.name) out.push(`变体 \`${bv.name}\` 第 ${i + 1} 个字段名：.jni \`${bf.name}\`，.jn \`${mf.name}\``);
        if (ser(bf.type, be) !== ser(mf.type, ie)) out.push(`变体 \`${bv.name}\` 字段 \`${bf.name}\` 的类型：.jni \`${printType(bf.type)}\`，.jn \`${printType(mf.type)}\``);
      });
    }
  }
  if (bv.message !== null && mv.message !== null && bv.message !== mv.message) {
    out.push(`变体 \`${bv.name}\` 的文案不一致`);
  }
  return out;
}

/** 重述类型体差异（D196、D197）：`.jn` 重述 `.jni` 的 struct / enum / error 须完全一致 */
function typeBodyDiffs(bp: TypeBodyDecl, im: TypeBodyDecl, aliases: AliasIndex): string[] {
  const out: string[] = [];
  if (bp.kind !== im.kind) {
    out.push(`声明种类：.jni \`${bp.kind}\`，.jn \`${im.kind}\``);
    return out;
  }
  if (bp.vis !== null && im.vis !== null && bp.vis !== im.vis) {
    out.push(`可见性：.jni \`${bp.vis}\`，.jn \`${im.vis}\``);
  }
  out.push(...attrDiffs(bp.attrs, im.attrs));
  const bTps = bp.kind === "ErrorDecl" ? [] : bp.typeParams;
  const mTps = im.kind === "ErrorDecl" ? [] : im.typeParams;
  const bBind = new Map<string, string>();
  const mBind = new Map<string, string>();
  bTps.forEach((tp, i) => bBind.set(tp.name, `!${i}`));
  mTps.forEach((tp, i) => mBind.set(tp.name, `!${i}`));
  const be: Env = { bind: bBind, aliases };
  const ie: Env = { bind: mBind, aliases };
  if (bTps.length !== mTps.length) {
    out.push(`类型形参个数：.jni ${bTps.length} 个，.jn ${mTps.length} 个`);
  } else {
    bTps.forEach((tp, i) => {
      const a = tpKey(tp, be), b = tpKey(mTps[i]!, ie);
      if (a !== b) out.push(`第 ${i + 1} 个类型形参 \`${tp.name}\` 的约束不一致`);
    });
  }
  if (bp.kind === "StructDecl" && im.kind === "StructDecl") {
    const bfs = fieldsOf(bp), mfs = fieldsOf(im);
    if (bfs.length !== mfs.length) {
      out.push(`字段个数：.jni ${bfs.length} 个，.jn ${mfs.length} 个`);
    } else {
      bfs.forEach((bf, i) => {
        const mf = mfs[i]!;
        if (bf.name !== mf.name) out.push(`第 ${i + 1} 个字段名：.jni \`${bf.name}\`，.jn \`${mf.name}\``);
        if (bf.vis !== null && mf.vis !== null && bf.vis !== mf.vis) out.push(`字段 \`${bf.name}\` 的可见性：.jni \`${bf.vis}\`，.jn \`${mf.vis}\``);
        if (ser(bf.type, be) !== ser(mf.type, ie)) out.push(`字段 \`${bf.name}\` 的类型：.jni \`${printType(bf.type)}\`，.jn \`${printType(mf.type)}\``);
      });
    }
  } else if ((bp.kind === "EnumDecl" && im.kind === "EnumDecl") || (bp.kind === "ErrorDecl" && im.kind === "ErrorDecl")) {
    const bvs = bp.variants, mvs = im.variants;
    if (bvs.length !== mvs.length) {
      out.push(`变体个数：.jni ${bvs.length} 个，.jn ${mvs.length} 个`);
    } else {
      bvs.forEach((bv, i) => out.push(...variantDiffs(bv, mvs[i]!, be, ie)));
    }
  }
  return out;
}

/** 重述 trait 差异（D211）：可见性、声明属性、类型形参与约束、关联类型、全部方法签名（复用 fnDiffs 口径） */
function traitDiffs(bp: TraitDecl, im: TraitDecl, aliases: AliasIndex): string[] {
  const out: string[] = [];
  if (bp.vis !== null && im.vis !== null && bp.vis !== im.vis) {
    out.push(`可见性：.jni \`${bp.vis}\`，.jn \`${im.vis}\``);
  }
  out.push(...attrDiffs(bp.attrs, im.attrs));
  const bBind = new Map<string, string>();
  const mBind = new Map<string, string>();
  bp.typeParams.forEach((tp, i) => bBind.set(tp.name, `?${i}`));
  im.typeParams.forEach((tp, i) => mBind.set(tp.name, `?${i}`));
  const be: Env = { bind: bBind, aliases };
  const ie: Env = { bind: mBind, aliases };
  if (bp.typeParams.length !== im.typeParams.length) {
    out.push(`类型形参个数：.jni ${bp.typeParams.length} 个，.jn ${im.typeParams.length} 个`);
  } else {
    bp.typeParams.forEach((tp, i) => {
      const a = tpKey(tp, be), b = tpKey(im.typeParams[i]!, ie);
      if (a !== b) out.push(`第 ${i + 1} 个类型形参 \`${tp.name}\` 的约束不一致`);
    });
  }
  {
    const bs = serExpandedConstraints(expandTraitSupertraits(bp, be.aliases.boundCtx), be);
    const ms = serExpandedConstraints(expandTraitSupertraits(im, ie.aliases.boundCtx), ie);
    if (bs !== ms) out.push(`超 trait 标记约束不一致`);
  }
  const bAssocs = bp.members.filter((m): m is AssocTypeDecl => m.kind === "AssocTypeDecl");
  const mAssocs = im.members.filter((m): m is AssocTypeDecl => m.kind === "AssocTypeDecl");
  if (bAssocs.length !== mAssocs.length) {
    out.push(`关联类型个数：.jni ${bAssocs.length} 个，.jn ${mAssocs.length} 个`);
  } else {
    const mByName = new Map(mAssocs.map((a) => [a.name, a]));
    for (const ba of bAssocs) {
      const ma = mByName.get(ba.name);
      if (ma === undefined) {
        out.push(`关联类型 \`${ba.name}\` 在 .jn 中缺失`);
        continue;
      }
      const bb = serExpandedConstraints(expandAssocTypeBounds(ba, be.aliases.boundCtx), be);
      const mb = serExpandedConstraints(expandAssocTypeBounds(ma, ie.aliases.boundCtx), ie);
      if (bb !== mb) out.push(`关联类型 \`${ba.name}\` 的约束不一致`);
    }
  }
  const bFns = bp.members.filter((m): m is FnDecl => m.kind === "FnDecl");
  const mFns = im.members.filter((m): m is FnDecl => m.kind === "FnDecl");
  const bByName = new Map(bFns.map((f) => [f.name, f]));
  const mByName = new Map(mFns.map((f) => [f.name, f]));
  for (const bf of bFns) {
    const mf = mByName.get(bf.name);
    if (mf === undefined) {
      out.push(`方法 \`${bf.name}\` 在 .jn 中缺失`);
      continue;
    }
    const ds = fnDiffs(
      { fn: bf, implKey: bp.name, implTps: bp.typeParams, implLabel: bp.name },
      { fn: mf, implKey: im.name, implTps: im.typeParams, implLabel: im.name },
      aliases,
    );
    if (ds.length > 0) out.push(`方法 \`${bf.name}\`：${ds.join("；")}`);
  }
  for (const mf of mFns) {
    if (!bByName.has(mf.name)) out.push(`.jn 多出未在 .jni 声明的方法 \`${mf.name}\``);
  }
  return out;
}

/** 重述类型别名差异（D211）：可见性、声明属性、类型形参与约束、目标类型（展开其余别名，不展开自身） */
function typeAliasDiffs(bp: TypeAliasDecl, im: TypeAliasDecl, aliases: AliasIndex, modKey: string): string[] {
  const out: string[] = [];
  if (bp.vis !== null && im.vis !== null && bp.vis !== im.vis) {
    out.push(`可见性：.jni \`${bp.vis}\`，.jn \`${im.vis}\``);
  }
  out.push(...attrDiffs(bp.attrs, im.attrs));
  const bBind = new Map<string, string>();
  const mBind = new Map<string, string>();
  bp.typeParams.forEach((tp, i) => bBind.set(tp.name, `!${i}`));
  im.typeParams.forEach((tp, i) => mBind.set(tp.name, `!${i}`));
  const be: Env = { bind: bBind, aliases };
  const ie: Env = { bind: mBind, aliases };
  const selfSeen = new Set<string>([declKeyOf(modKey, bp.name), bp.name]);
  if (bp.typeParams.length !== im.typeParams.length) {
    out.push(`类型形参个数：.jni ${bp.typeParams.length} 个，.jn ${im.typeParams.length} 个`);
  } else {
    bp.typeParams.forEach((tp, i) => {
      const a = tpKey(tp, be), b = tpKey(im.typeParams[i]!, ie);
      if (a !== b) out.push(`第 ${i + 1} 个类型形参 \`${tp.name}\` 的约束不一致`);
    });
  }
  const bpBT = aliasBoundTargetsOf(bp);
  const imBT = aliasBoundTargetsOf(im);
  const selfCtx = buildBoundAliasContextFromFiles(aliases.allFiles, selfSeen);
  const isBoundSide = (d: TypeAliasDecl, bt: readonly TypeName[]): boolean => {
    if (bt.length > 0) return true;
    if (d.targets.length === 1 && d.targets[0]!.kind === "TypeName") {
      const tn = d.targets[0]!;
      const k = tn.declKey ?? tn.path[tn.path.length - 1]!;
      return selfCtx.isTraitKey(k) || selfCtx.boundAliases.has(k) || selfCtx.isTraitKey(tn.path[tn.path.length - 1]!) || selfCtx.boundAliases.has(tn.path[tn.path.length - 1]!);
    }
    return false;
  };
  if (isBoundSide(bp, bpBT) || isBoundSide(im, imBT)) {
    const expSide = (d: TypeAliasDecl, bt: readonly TypeName[]): ExpandedConstraints => {
      if (bt.length > 0) return expandBoundList(bt, d.targets.length > 0 ? d.targets : null, selfCtx);
      if (d.targets.length === 1 && d.targets[0]!.kind === "TypeName") return expandBoundList([d.targets[0]!], null, selfCtx);
      return expandBoundList(null, d.targets, selfCtx);
    };
    const bk = serExpandedConstraints(expSide(bp, bpBT), be, selfSeen);
    const mk = serExpandedConstraints(expSide(im, imBT), ie, selfSeen);
    if (bk !== mk) out.push(`约束别名展开集合不一致`);
  } else if (bp.targets.length !== im.targets.length) {
    out.push(`目标类型个数：.jni ${bp.targets.length} 个，.jn ${im.targets.length} 个`);
  } else if (bp.targets.length === 1) {
    if (ser(bp.targets[0]!, be, selfSeen) !== ser(im.targets[0]!, ie, selfSeen)) {
      out.push(`目标类型：.jni \`${printType(bp.targets[0]!)}\`，.jn \`${printType(im.targets[0]!)}\``);
    }
  } else {
    const bt = bp.targets.map((t) => ser(t, be, selfSeen)).sort().join("|");
    const mt = im.targets.map((t) => ser(t, ie, selfSeen)).sort().join("|");
    if (bt !== mt) out.push(`目标类型集不一致`);
  }
  return out;
}

/**
 * 蓝图文件（.jni）与实现文件（.jn）的配对一致性检查（E0114 / E0115）。
 * 应在名字解析与 `stampPackage` 之后调用，使 `TypeName.declKey` 与跨模块别名已就绪。
 */
export function blueprintSignatureMismatches(
  bp: ModuleFile,
  im: ModuleFile,
  allModules: readonly ModuleFile[] = [],
): SigMismatch[] {
  const aliases = buildAliases(bp, im, allModules);
  const bpFns = collectFns(bp, aliases), imFns = collectFns(im, aliases);
  const out: SigMismatch[] = [];

  // 1. 同键函数 / 方法签名、声明属性、可见性（E0114）
  for (const [key, b] of bpFns) {
    if (b.fn.vis !== "pub" && b.fn.vis !== "pkg") continue;
    const m = imFns.get(key);
    if (m === undefined || m.fn.body === null) continue;
    const ds = fnDiffs(b, m, aliases);
    if (ds.length === 0) continue;
    const name = m.implLabel !== null ? `${m.implLabel}.${m.fn.name}` : m.fn.name;
    out.push({
      code: E0114,
      span: m.fn.span,
      message: `.jn 实现的 \`fn ${name}\` 与 .jni 声明不一致：${ds.join("；")}（surface/02 §1）`,
      fixRecipe: FIX_E0114,
    });
  }

  // 2. 重述类型体、trait 与类型别名（struct / enum / error / trait / type，D196、D197、D211，E0114）
  const bpTypeBodies = new Map<string, TypeBodyDecl>();
  const bpTraits = new Map<string, TraitDecl>();
  const bpAliases = new Map<string, TypeAliasDecl>();
  const bpTopNames = new Set<string>();
  for (const it of bp.items as readonly TopDecl[]) {
    if (it.kind === "StructDecl" || it.kind === "EnumDecl" || it.kind === "ErrorDecl") {
      bpTypeBodies.set(it.name, it);
      bpTopNames.add(it.name);
    } else if (it.kind === "TraitDecl") {
      bpTraits.set(it.name, it);
      bpTopNames.add(it.name);
    } else if (it.kind === "TypeAliasDecl") {
      bpAliases.set(it.name, it);
      bpTopNames.add(it.name);
    } else if (it.kind === "ConstDecl" || it.kind === "StaticDecl" || it.kind === "FnDecl") {
      bpTopNames.add(it.name);
    }
  }
  const modKey = moduleKeyOf(bp);
  for (const it of im.items as readonly TopDecl[]) {
    if (it.kind === "StructDecl" || it.kind === "EnumDecl" || it.kind === "ErrorDecl") {
      const b = bpTypeBodies.get(it.name);
      if (b !== undefined) {
        const ds = typeBodyDiffs(b, it, aliases);
        if (ds.length > 0) {
          out.push({
            code: E0114,
            span: it.span,
            message: `.jn 重述的类型 \`${it.name}\` 与 .jni 声明不一致：${ds.join("；")}（surface/02 §1）`,
            fixRecipe: FIX_E0114,
          });
        }
      }
    } else if (it.kind === "TraitDecl") {
      const b = bpTraits.get(it.name);
      if (b !== undefined) {
        const ds = traitDiffs(b, it, aliases);
        if (ds.length > 0) {
          out.push({
            code: E0114,
            span: it.span,
            message: `.jn 重述的 trait \`${it.name}\` 与 .jni 声明不一致：${ds.join("；")}（surface/02 §1）`,
            fixRecipe: FIX_E0114,
          });
        }
      }
    } else if (it.kind === "TypeAliasDecl") {
      const b = bpAliases.get(it.name);
      if (b !== undefined) {
        const ds = typeAliasDiffs(b, it, aliases, modKey);
        if (ds.length > 0) {
          out.push({
            code: E0114,
            span: it.span,
            message: `.jn 重述的类型别名 \`${it.name}\` 与 .jni 声明不一致：${ds.join("；")}（surface/02 §1）`,
            fixRecipe: FIX_E0114,
          });
        }
      }
    }
  }

  // 3. `.jn` 中未在 `.jni` 声明的 `pub` 项（D198，E0115）
  for (const it of im.items as readonly TopDecl[]) {
    if (it.kind === "FnDecl") {
      if (it.vis === "pub" && !bpFns.has(it.name)) {
        out.push({
          code: E0115,
          span: it.span,
          message: `.jn 声明了未在 .jni 蓝图出现的 \`pub fn ${it.name}\`（surface/02 §1）`,
          fixRecipe: FIX_E0115,
        });
      }
    } else if (it.kind === "ImplDecl") {
      const key = implKeyOf(it, aliases);
      const label = printType(it.forType ?? it.target);
      for (const m of it.members) {
        if (m.kind === "FnDecl" && m.vis === "pub" && !bpFns.has(`${key}.${m.name}`)) {
          out.push({
            code: E0115,
            span: m.span,
            message: `.jn 声明了未在 .jni 蓝图出现的 \`pub fn ${label}.${m.name}\`（surface/02 §1）`,
            fixRecipe: FIX_E0115,
          });
        }
      }
    } else if (
      (it.kind === "StructDecl" || it.kind === "EnumDecl" || it.kind === "ErrorDecl" || it.kind === "TraitDecl" || it.kind === "TypeAliasDecl" || it.kind === "ConstDecl" || it.kind === "StaticDecl") &&
      it.vis === "pub" &&
      !bpTopNames.has(it.name)
    ) {
      out.push({
        code: E0115,
        span: it.span,
        message: `.jn 声明了未在 .jni 蓝图出现的 \`pub ${it.name}\`（surface/02 §1）`,
        fixRecipe: FIX_E0115,
      });
    }
  }

  return out;
}
