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
//   5. 配对 `impl` 关联类型绑定与 `Self.Name` 展开（D258，E0114）：两侧都写了同一关联类型绑定时须解析到同一类型；方法签名里的 `Self` / `Self.Name` 按本 `impl` 目标与绑定展开后再比较，trait `impl` 中省略 `pub`/`pkg` 的方法同样参与比较。
//   6. 未在蓝图声明的 `pub` 项（D198，E0115）：`.jn` 中的 `pub` 函数、方法、类型、常量、静态变量须已在 `.jni` 声明；私有项不报。
// ============================================================================

import { declKeyOf, moduleKeyOf, NON_CHILD_KEYS } from "../core/ast.ts";
import type {
  AssocTypeBinding,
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
} from "../sema/bound_alias.ts";
import { printType } from "./ast_printer.ts";
import { E0114, E0115 } from "./forbid.ts";
import { E0317 } from "../resolve/resolver.ts";
import type { SourceSpan } from "./span.ts";
import { buildIndex, resolveAssocChain, type DeclIndex } from "../verify/decl_check/decl_index.ts";
import { isUnresolvedConcreteProj, substSelf } from "../verify/decl_check/type_utils.ts";
import {
  canonicalImplTargetKey,
  collectModuleAliases,
  concreteAssocProjDeclSegs,
  substTypeParamsStatic,
  type ModuleAliasView,
} from "../sema/type_subst.ts";
import { getActiveNames, setActiveNames } from "../sema/type_names.ts";

export interface SigMismatch {
  readonly code: typeof E0114 | typeof E0115 | typeof E0317;
  /** 落点：.jn 实现侧对应的声明 */
  readonly span: SourceSpan;
  readonly message: string;
  readonly fixRecipe: string;
}

export const FIX_E0114 = "让 .jn 的声明、签名、属性、可见性与类型体与 .jni 逐成分一致（属性与可见性可在 .jn 省略以沿用 .jni）；要改声明，两边一起改。";
export const FIX_E0115 = "在配对的 .jni 蓝图中声明这个 pub 项，或去掉 .jn 中的 pub 修饰使其成为模块内私有项。";
export const FIX_E0317_PAIRED = "删去 .jn 中重述的 const / static 声明，直接使用 .jni 蓝图里已声明的同名常量或静态变量。";

interface AliasIndex extends ModuleAliasView {
  readonly boundCtx: BoundAliasContext;
  readonly allFiles: readonly ModuleFile[];
}

interface SelfAssocEntry {
  readonly bound: TypeExpr;
  readonly env: Env;
}

interface Env {
  /** 名字 → 规范化后的写法（impl 形参 / 方法类型形参 / 别名形参的位置归一或实参代入） */
  readonly bind: ReadonlyMap<string, string>;
  readonly aliases: AliasIndex;
  /** 本侧（.jni 或 .jn）的声明索引，用于具体关联类型投影单源归一（台账 D265/D266） */
  readonly assocIdx?: DeclIndex;
  /** 当前 impl 块的规范 Self 类型串（仅 impl 内有效；trait 声明内为 undefined，保留抽象 Self） */
  readonly selfType?: string;
  /** 当前 impl 块的宿主 AST（用于在具体投影宿主含 Self 时做 Self 替换） */
  readonly selfAst?: TypeExpr;
  /** 当前 impl 块的关联类型绑定表（仅用于按本 impl 绑定展开抽象 Self.Name，台账 D258/D266） */
  readonly selfAssoc?: ReadonlyMap<string, SelfAssocEntry>;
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
      const firstArgs = t.segArgs[0] ?? [];
      const renderTailFrom = (start: number): string =>
        t.path.slice(start).map((s, i) => {
          const a = t.segArgs[start + i] ?? [];
          return a.length === 0 ? s : `${s}<${a.map((x) => ser(x, env, seen)).join(",")}>`;
        }).join(".");
      // 台账 D258/D266：仅用于抽象 `Self.Name`（含多段 `Self.Name.Sub`）按当前 impl 绑定展开，带 seen 环路保护；
      // 具体宿主投影（如 `S.Item`，即使 `S === Self`）不再走此处捷径，统一走下方 `resolveAssocChain`
      const expandSelfAssoc = (tailStart: number): string | null => {
        if (env.selfAssoc === undefined || tailStart >= t.path.length) return null;
        if ((t.segArgs[tailStart] ?? []).length !== 0) return null;
        const assocName = t.path[tailStart]!;
        const hit = env.selfAssoc.get(assocName);
        const cycleKey = `selfAssoc:${assocName}`;
        if (hit === undefined || seen.has(cycleKey)) return null;
        const nextSeen = new Set([...seen, cycleKey]);
        if (tailStart + 1 === t.path.length) {
          return ser(hit.bound, hit.env, nextSeen);
        }
        const restSegs = t.path.slice(tailStart + 1);
        const restArgsEmpty = t.segArgs.slice(tailStart + 1).every((a) => a.length === 0);
        if (env.assocIdx !== undefined && restArgsEmpty) {
          const boundHost = env.selfAst !== undefined ? (substSelf(hit.bound, env.selfAst) ?? hit.bound) : hit.bound;
          const chained = resolveAssocChain(env.assocIdx, boundHost, restSegs);
          if (chained !== null) return ser(chained, hit.env, nextSeen);
        }
        const headSer = ser(hit.bound, hit.env, nextSeen);
        return `${headSer}.${renderTailFrom(tailStart + 1)}`;
      };
      if (t.path[0] === "Self" && firstArgs.length === 0) {
        if (single) {
          if (env.selfType !== undefined) return env.selfType;
        } else {
          const expanded = expandSelfAssoc(1);
          if (expanded !== null) return expanded;
        }
      }
      if (t.declKey === undefined && single && firstArgs.length === 0) {
        const b = env.bind.get(t.path[0]!);
        if (b !== undefined) return b;
      }
      // 台账 D265/D266（设计卡 FC-3/FC-4）：全部具体关联类型投影（模块内、跨模块、泛型实参宿主、内建宿主）
      // 统一复用 decl_index.resolveAssocChain 归一；多 impl 歧义或缺失时返回 null，失败关闭保留字面尾段
      if (env.assocIdx !== undefined && isUnresolvedConcreteProj(t)) {
        const concSegs = concreteAssocProjDeclSegs(t);
        const pSegs = concSegs ?? 1;
        const tailArgsEmpty = t.segArgs.slice(pSegs).every((a) => a.length === 0);
        if (tailArgsEmpty) {
          const assocSegs = t.path.slice(pSegs);
          const rawHost: TypeName = {
            ...t,
            path: t.path.slice(0, pSegs),
            segArgs: t.segArgs.slice(0, pSegs),
            declKey: concSegs !== null ? t.declKey : undefined,
            declSegs: concSegs ?? undefined,
            projTrait: undefined,
          };
          const hostExpr: TypeExpr = env.selfAst !== undefined ? (substSelf(rawHost, env.selfAst) ?? rawHost) : rawHost;
          const concKey = `concProj:${t.declKey ?? t.path[0]}:${printType(rawHost)}:${assocSegs.join(".")}:${t.projTrait ?? ""}`;
          if (!seen.has(concKey)) {
            const resolved = resolveAssocChain(env.assocIdx, hostExpr, assocSegs, t.projTrait);
            if (resolved !== null) {
              return ser(resolved, env, new Set([...seen, concKey]));
            }
          }
        }
      }
      const idKey = t.declKey;
      // 具体关联类型投影在歧义或缺失时保留尾段不塌缩为宿主
      const segs = idKey !== undefined ? (t.declSegs ?? t.path.length) : t.path.length;
      const isConcreteProj = idKey !== undefined && segs < t.path.length;
      const hostArgs = t.segArgs[segs - 1] ?? [];
      const alias =
        (idKey !== undefined ? env.aliases.byKey.get(idKey) : undefined) ??
        (single && idKey === undefined ? env.aliases.byName.get(t.path[0]!) : undefined);
      const seenKey = idKey ?? (single ? t.path[0]! : t.path.join("."));
      const finishHost = (base: string): string => (!isConcreteProj ? base : `${base}.${renderTailFrom(segs)}`);
      if (alias !== undefined && !seen.has(seenKey) && alias.targets.length === 1 && alias.typeParams.length === hostArgs.length) {
        const nextSeen = new Set([...seen, seenKey]);
        if (alias.typeParams.length === 0) {
          const base = ser(alias.targets[0]!, { bind: new Map(), aliases: env.aliases, assocIdx: env.assocIdx }, nextSeen);
          return finishHost(base);
        }
        const subTarget = substTypeParamsStatic(alias.targets[0]!, alias.typeParams, hostArgs);
        const base = ser(subTarget, env, nextSeen);
        return finishHost(base);
      }
      if (idKey !== undefined) {
        const base = hostArgs.length === 0 ? `@${idKey}` : `@${idKey}<${hostArgs.map((x) => ser(x, env, seen)).join(",")}>`;
        return finishHost(base);
      }
      // 设计卡 FC-5：抽象形参关联类型投影（如 T.Item）首段按位置归一，避免形参改名误报 E0114
      return t.path.map((s, i) => {
        const a = t.segArgs[i] ?? [];
        const head = i === 0 && a.length === 0 ? (env.bind.get(s) ?? s) : s;
        return a.length === 0 ? head : `${head}<${a.map((x) => ser(x, env, seen)).join(",")}>`;
      }).join(".");
    }
    case "TypeNullable": return `${ser(t.inner, env, seen)}?`;
    case "TypeRef": return `${t.ctor}${t.params.length > 0 ? `(${t.params.join(",")})` : ""} ${ser(t.inner, env, seen)}`;
    case "TypeConstArg": return `#${serAny(t.expr, env)}`;
    case "TypeArray": {
      const lenId = t.lenExpr === undefined ? null : t.lenExpr.kind === "IdentExpr" ? t.lenExpr.name : null;
      const len = lenId !== null ? (env.bind.get(lenId) ?? lenId) : t.lenExpr !== undefined ? `#${serAny(t.lenExpr, env)}` : t.len;
      return `[${len}]${ser(t.elem, env, seen)}`;
    }
    case "TypeSlice": return `${t.mutable ? "mut " : ""}[]${ser(t.elem, env, seen)}`;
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
  const allFiles = [...allModules, bp, im];
  const view = collectModuleAliases([bp, im], allFiles);
  const boundCtx = buildBoundAliasContextFromFiles(allFiles);
  return { ...view, boundCtx, allFiles };
}

/** impl 实体的规范配对键：复用 sema/type_subst.ts 单一真值源 canonicalImplTargetKey（E0114 口径保持 isize/usize 字面与 D265/D266 投影） */
function implKeyOf(d: ImplDecl, aliases: AliasIndex, assocIdx?: DeclIndex): string {
  const assocResolver = assocIdx === undefined
    ? undefined
    : (t: TypeName): TypeExpr | null => {
        if (!isUnresolvedConcreteProj(t)) return null;
        const concSegs = concreteAssocProjDeclSegs(t);
        const pSegs = concSegs ?? 1;
        if (!t.segArgs.slice(pSegs).every((a) => a.length === 0)) return null;
        const rawHost: TypeName = {
          ...t,
          path: t.path.slice(0, pSegs),
          segArgs: t.segArgs.slice(0, pSegs),
          declKey: concSegs !== null ? t.declKey : undefined,
          declSegs: concSegs ?? undefined,
          projTrait: undefined,
        };
        return resolveAssocChain(assocIdx, rawHost, t.path.slice(pSegs), t.projTrait);
      };
  const r = canonicalImplTargetKey(d, {
    aliases,
    targetPtrBytes: undefined,
    assocResolver,
    customConstExprSerializer: (e, bind) => serAny(e, { bind, aliases, assocIdx }),
  });
  if (r.ok) return r.key;
  const bind = new Map<string, string>();
  d.typeParams.forEach((tp, i) => bind.set(tp.name, `?${i}`));
  const env: Env = { bind, aliases, assocIdx };
  if (d.forType !== null) return `${ser(d.target, env)}|${ser(d.forType, env)}`;
  return `|${ser(d.target, env)}`;
}

interface ImplBlockInfo {
  readonly decl: ImplDecl;
  readonly key: string;
  readonly label: string;
  readonly isTraitImpl: boolean;
  readonly selfType: string;
  readonly selfAst: TypeExpr;
  readonly env: Env;
  readonly assocs: ReadonlyMap<string, SelfAssocEntry>;
}

function implBlockInfoOf(it: ImplDecl, aliases: AliasIndex, assocIdx?: DeclIndex): ImplBlockInfo {
  const key = implKeyOf(it, aliases, assocIdx);
  const label = it.forType !== null ? `${printType(it.target)} for ${printType(it.forType)}` : printType(it.target);
  const bind = new Map<string, string>();
  it.typeParams.forEach((tp, i) => bind.set(tp.name, `?${i}`));
  const baseEnv: Env = { bind, aliases, assocIdx };
  const selfAst: TypeExpr = it.forType ?? it.target;
  const selfType = ser(selfAst, baseEnv);
  const assocs = new Map<string, SelfAssocEntry>();
  const env: Env = { bind, aliases, assocIdx, selfType, selfAst, selfAssoc: assocs };
  for (const m of it.members) {
    if (m.kind === "AssocTypeBinding" && !assocs.has(m.name)) {
      assocs.set(m.name, { bound: m.bound, env });
    }
  }
  return { decl: it, key, label, isTraitImpl: it.forType !== null, selfType, selfAst, env, assocs };
}

interface FnEntry {
  readonly fn: FnDecl;
  /** impl 实体键（自由函数为 null）；impl 形参名按位置 */
  readonly implKey: string | null;
  readonly implTps: readonly TypeParam[];
  readonly implLabel: string | null;
  readonly isTraitImpl: boolean;
  readonly selfType?: string;
  readonly selfAst?: TypeExpr;
  readonly selfAssoc?: ReadonlyMap<string, SelfAssocEntry>;
}

function collectDecls(file: ModuleFile, aliases: AliasIndex, assocIdx?: DeclIndex): {
  readonly fns: Map<string, FnEntry>;
  readonly impls: Map<string, ImplBlockInfo[]>;
} {
  const fns = new Map<string, FnEntry>();
  const impls = new Map<string, ImplBlockInfo[]>();
  for (const it of file.items as readonly TopDecl[]) {
    if (it.kind === "FnDecl") {
      if (it.spunOrigin !== undefined) continue;
      fns.set(it.name, { fn: it, implKey: null, implTps: [], implLabel: null, isTraitImpl: false });
    } else if (it.kind === "ImplDecl") {
      if (it.members.length > 0 && it.members.every((m) => m.kind === "FnDecl" && m.spunOrigin !== undefined)) continue;
      const info = implBlockInfoOf(it, aliases, assocIdx);
      const list = impls.get(info.key) ?? [];
      list.push(info);
      impls.set(info.key, list);
      const fnLabel = printType(it.forType ?? it.target);
      for (const m of it.members) {
        if (m.kind === "FnDecl") {
          if (m.spunOrigin !== undefined) continue;
          fns.set(`${info.key}.${m.name}`, {
            fn: m,
            implKey: info.key,
            implTps: it.typeParams,
            implLabel: fnLabel,
            isTraitImpl: info.isTraitImpl,
            selfType: info.selfType,
            selfAst: info.selfAst,
            selfAssoc: info.assocs,
          });
        }
      }
    }
  }
  return { fns, impls };
}

/** 两侧的类型形参各自按位置归一：impl 形参 `?i`、方法类型形参 `!j`；fallbackAssoc 仅在 .jn 省略某绑定（已由 E0511 报）时用于避免 Self.Name 叠报 E0114 */
function envOf(e: FnEntry, aliases: AliasIndex, assocIdx?: DeclIndex, fallbackAssoc?: ReadonlyMap<string, SelfAssocEntry>): Env {
  const bind = new Map<string, string>();
  e.implTps.forEach((tp, i) => bind.set(tp.name, `?${i}`));
  e.fn.typeParams.forEach((tp, j) => bind.set(tp.name, `!${j}`));
  let selfAssoc = e.selfAssoc;
  if (fallbackAssoc !== undefined && fallbackAssoc.size > 0) {
    const merged = new Map<string, SelfAssocEntry>(fallbackAssoc);
    if (e.selfAssoc !== undefined) {
      for (const [k, v] of e.selfAssoc) merged.set(k, v);
    }
    selfAssoc = merged;
  }
  return { bind, aliases, assocIdx, selfType: e.selfType, selfAst: e.selfAst, selfAssoc };
}

function serExpandedConstraints(exp: ExpandedConstraints, env: Env, seen?: ReadonlySet<string>): string {
  const bounds = [...new Set(exp.traits.map((tr) => ser(tr.node, env, seen)))].sort().join("+");
  const unions = [...new Set((exp.rawUnionTypes ?? []).map((u) => ser(u, env, seen)))].sort().join("|");
  return `${bounds}${unions !== "" ? `:${unions}` : ""}`;
}

function tpKey(tp: TypeParam, env: Env): string {
  if (tp.isPack === true) return "...";
  if (tp.isConst === true) return `const ${tp.constType ? ser(tp.constType, env) : ""}`;
  return serExpandedConstraints(expandTypeParamConstraints(tp, env.aliases.boundCtx), env);
}

/** 配对 impl 块的类型形参 / 常量形参一致性差异（台账 D263、设计卡 FC-1） */
function implTypeParamDiffs(bpBlk: ImplBlockInfo, imBlk: ImplBlockInfo): string[] {
  const out: string[] = [];
  const bTps = bpBlk.decl.typeParams;
  const mTps = imBlk.decl.typeParams;
  if (bTps.length !== mTps.length) {
    out.push(`类型形参 / 常量形参个数：.jni ${bTps.length} 个，.jn ${mTps.length} 个`);
  } else {
    bTps.forEach((tp, i) => {
      const a = tpKey(tp, bpBlk.env), b = tpKey(mTps[i]!, imBlk.env);
      if (a !== b) out.push(`第 ${i + 1} 个类型形参 \`${tp.name}\` 的约束：.jni \`${a === "" ? "无" : a}\`，.jn \`${b === "" ? "无" : b}\``);
    });
  }
  return out;
}

function attrText(a: Attribute): string {
  if (a.name === "verify" && a.args.length === 0) return '@verify("contracts")';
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
function fnDiffs(bp: FnEntry, im: FnEntry, aliases: AliasIndex, bpIdx?: DeclIndex, imIdx?: DeclIndex): string[] {
  const out: string[] = [];
  const be = envOf(bp, aliases, bpIdx), ie = envOf(im, aliases, imIdx, bp.selfAssoc);
  const bf = bp.fn, mf = im.fn;
  // 可见性（D194）：.jn 可以省略以沿用 .jni；两侧都写须一致
  if (bf.vis !== null && mf.vis !== null && bf.vis !== mf.vis) {
    out.push(`可见性：.jni \`${bf.vis}\`，.jn \`${mf.vis}\``);
  }
  // @spin 修饰符一致性（R05 §1 / R19 §5.1；不得单侧省略或错配）
  if ((bf.isSpin === true) !== (mf.isSpin === true)) {
    out.push(`@spin 修饰符：.jni \`${bf.isSpin === true ? "@spin fn" : "fn"}\`，.jn \`${mf.isSpin === true ? "@spin fn" : "fn"}\``);
  }
  // const 修饰符一致性（R05 §2.1 / R19 §3.1；不得单侧省略）
  if ((bf.isConst === true) !== (mf.isConst === true)) {
    out.push(`const 修饰符：.jni \`${bf.isConst === true ? "const fn" : "fn"}\`，.jn \`${mf.isConst === true ? "const fn" : "fn"}\``);
  }
  // iter 修饰符一致性（R05 §1 / P-23b v1.2；不得单侧省略或错配）
  if ((bf.isIter === true) !== (mf.isIter === true)) {
    out.push(`iter 修饰符：.jni \`${bf.isIter === true ? "iter fn" : "fn"}\`，.jn \`${mf.isIter === true ? "iter fn" : "fn"}\``);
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
function typeBodyDiffs(bp: TypeBodyDecl, im: TypeBodyDecl, aliases: AliasIndex, bpIdx?: DeclIndex, imIdx?: DeclIndex): string[] {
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
  const be: Env = { bind: bBind, aliases, assocIdx: bpIdx };
  const ie: Env = { bind: mBind, aliases, assocIdx: imIdx };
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
        // 2026-11-26 裁定 #1：.jn 可省略字段修饰符以沿用 .jni；若写出须与 .jni 一致，不可在 .jni 私有字段上单方面加 pub / pkg
        if (mf.vis !== null && bf.vis !== mf.vis) {
          out.push(`字段 \`${bf.name}\` 的可见性：.jni \`${bf.vis ?? "私有（无修饰符）"}\`，.jn \`${mf.vis}\``);
        }
        if (ser(bf.type, be) !== ser(mf.type, ie)) out.push(`字段 \`${bf.name}\` 的类型：.jni \`${printType(bf.type)}\`，.jn \`${printType(mf.type)}\``);
        // P-26 §4.5 12a：.jn 可省略字段默认值以沿用 .jni；不可在 .jni 无默认值时单方面新增，两侧都写须一致
        if (mf.default !== null) {
          if (bf.default === null) {
            out.push(`字段 \`${bf.name}\` 的默认值：.jni 无默认值，.jn 单方面新增了默认值`);
          } else if (serAny(bf.default, be) !== serAny(mf.default, ie)) {
            out.push(`字段 \`${bf.name}\` 的默认值与 .jni 不一致`);
          }
        }
      });
    }
    // surface/02 §1 契约免重复：.jn 可省略 invariant 以沿用 .jni；不可在 .jni 无 invariant 时单方面新增，两侧都写须一致
    const invsOf = (s: StructDecl) =>
      s.members.flatMap((m) => (m.kind === "InvariantClause" ? [m.expr] : m.kind === "InvariantBlock" ? [...m.exprs] : []));
    const bInvs = invsOf(bp), mInvs = invsOf(im);
    if (mInvs.length > 0) {
      if (bInvs.length === 0) {
        out.push(`invariant：.jni 未声明 invariant，.jn 单方面新增了 invariant`);
      } else if (bInvs.length !== mInvs.length || bInvs.some((e, i) => serAny(e, be) !== serAny(mInvs[i]!, ie))) {
        out.push(`invariant 表达式与 .jni 不一致`);
      }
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
function traitDiffs(bp: TraitDecl, im: TraitDecl, aliases: AliasIndex, bpIdx?: DeclIndex, imIdx?: DeclIndex): string[] {
  const out: string[] = [];
  if (bp.vis !== null && im.vis !== null && bp.vis !== im.vis) {
    out.push(`可见性：.jni \`${bp.vis}\`，.jn \`${im.vis}\``);
  }
  out.push(...attrDiffs(bp.attrs, im.attrs));
  const bBind = new Map<string, string>();
  const mBind = new Map<string, string>();
  bp.typeParams.forEach((tp, i) => bBind.set(tp.name, `?${i}`));
  im.typeParams.forEach((tp, i) => mBind.set(tp.name, `?${i}`));
  const be: Env = { bind: bBind, aliases, assocIdx: bpIdx };
  const ie: Env = { bind: mBind, aliases, assocIdx: imIdx };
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
      { fn: bf, implKey: bp.name, implTps: bp.typeParams, implLabel: bp.name, isTraitImpl: false },
      { fn: mf, implKey: im.name, implTps: im.typeParams, implLabel: im.name, isTraitImpl: false },
      aliases,
      bpIdx,
      imIdx,
    );
    if (ds.length > 0) out.push(`方法 \`${bf.name}\`：${ds.join("；")}`);
  }
  for (const mf of mFns) {
    if (!bByName.has(mf.name)) out.push(`.jn 多出未在 .jni 声明的方法 \`${mf.name}\``);
  }
  return out;
}

/** 重述类型别名差异（D211）：可见性、声明属性、类型形参与约束、目标类型（展开其余别名，不展开自身） */
function typeAliasDiffs(bp: TypeAliasDecl, im: TypeAliasDecl, aliases: AliasIndex, modKey: string, bpIdx?: DeclIndex, imIdx?: DeclIndex): string[] {
  const out: string[] = [];
  if (bp.vis !== null && im.vis !== null && bp.vis !== im.vis) {
    out.push(`可见性：.jni \`${bp.vis}\`，.jn \`${im.vis}\``);
  }
  out.push(...attrDiffs(bp.attrs, im.attrs));
  const bBind = new Map<string, string>();
  const mBind = new Map<string, string>();
  bp.typeParams.forEach((tp, i) => bBind.set(tp.name, `!${i}`));
  im.typeParams.forEach((tp, i) => mBind.set(tp.name, `!${i}`));
  const be: Env = { bind: bBind, aliases, assocIdx: bpIdx };
  const ie: Env = { bind: mBind, aliases, assocIdx: imIdx };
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

/** 构造 .jn 侧用于具体关联类型归一的模块视图：以 .jn 自身绑定为准，仅回退补齐 .jn 未重述的 .jni 声明、impl 与省略绑定（台账 D265/D266） */
function buildImAssocView(bp: ModuleFile, im: ModuleFile, aliases: AliasIndex): ModuleFile {
  const imTopNames = new Set<string>();
  const imImplKeys = new Set<string>();
  for (const it of im.items as readonly TopDecl[]) {
    if (it.kind === "ImplDecl") imImplKeys.add(implKeyOf(it, aliases));
    else if ("name" in it && typeof it.name === "string") imTopNames.add(it.name);
  }
  const bpAssocsByKey = new Map<string, AssocTypeBinding[]>();
  for (const it of bp.items as readonly TopDecl[]) {
    if (it.kind !== "ImplDecl") continue;
    const k = implKeyOf(it, aliases);
    const list = bpAssocsByKey.get(k) ?? [];
    for (const m of it.members) {
      if (m.kind === "AssocTypeBinding" && !list.some((x) => x.name === m.name)) list.push(m);
    }
    if (list.length > 0) bpAssocsByKey.set(k, list);
  }
  const items: TopDecl[] = [];
  for (const it of im.items as readonly TopDecl[]) {
    if (it.kind === "ImplDecl") {
      const k = implKeyOf(it, aliases);
      const bpAssocs = bpAssocsByKey.get(k);
      if (bpAssocs !== undefined) {
        const have = new Set(it.members.filter((m): m is AssocTypeBinding => m.kind === "AssocTypeBinding").map((m) => m.name));
        const missing = bpAssocs.filter((a) => !have.has(a.name));
        items.push(missing.length > 0 ? { ...it, members: [...it.members, ...missing] } : it);
      } else {
        items.push(it);
      }
    } else {
      items.push(it);
    }
  }
  for (const it of bp.items as readonly TopDecl[]) {
    if (it.kind === "ImplDecl") {
      if (!imImplKeys.has(implKeyOf(it, aliases))) items.push(it);
    } else if ("name" in it && typeof it.name === "string" && !imTopNames.has(it.name)) {
      items.push(it);
    }
  }
  return { ...im, items };
}

/**
 * 蓝图文件（.jni）与实现文件（.jn）的配对一致性检查（E0114 / E0115 / E0317）。
 * 应在名字解析与 `stampPackage` 之后调用，使 `TypeName.declKey` 与跨模块别名已就绪。
 */
export function blueprintSignatureMismatches(
  bp: ModuleFile,
  im: ModuleFile,
  allModules: readonly ModuleFile[] = [],
): SigMismatch[] {
  const aliases = buildAliases(bp, im, allModules);
  const modKey = moduleKeyOf(bp);
  const otherModules = allModules.filter((f) => moduleKeyOf(f) !== modKey);
  const savedNames = getActiveNames();
  try {
    const bpIdx = buildIndex([bp, ...otherModules], undefined, aliases.allFiles);
    const imIdx = buildIndex([buildImAssocView(bp, im, aliases), ...otherModules], undefined, aliases.allFiles);
    const bpCol = collectDecls(bp, aliases, bpIdx), imCol = collectDecls(im, aliases, imIdx);
    const bpFns = bpCol.fns, imFns = imCol.fns;
    const out: SigMismatch[] = [];

  // 1a. 配对 impl 实体的类型形参约束（台账 D263、设计卡 FC-1）与关联类型绑定一致性（台账 D258，surface/02 §1，E0114）
  for (const [key, imBlocks] of imCol.impls) {
    const bpBlocks = bpCol.impls.get(key);
    if (bpBlocks === undefined) continue;
    const bpAssocs = new Map<string, SelfAssocEntry>();
    for (const blk of bpBlocks) {
      for (const [name, entry] of blk.assocs) {
        if (!bpAssocs.has(name)) bpAssocs.set(name, entry);
      }
    }
    for (const imBlk of imBlocks) {
      // 台账 D263：trait impl 按 implKey 唯一配对；固有 impl 按共享方法名配对全部对应 .jni 块（跨多不同约束块时失败关闭）
      const imFnNames = new Set(imBlk.decl.members.filter((m): m is FnDecl => m.kind === "FnDecl").map((m) => m.name));
      let matchedBpBlocks: ImplBlockInfo[];
      if (imBlk.isTraitImpl) {
        matchedBpBlocks = [bpBlocks[0]!];
      } else {
        matchedBpBlocks = bpBlocks.filter((b) => b.decl.members.some((m) => m.kind === "FnDecl" && imFnNames.has(m.name)));
        if (matchedBpBlocks.length === 0 && imFnNames.size === 0 && bpBlocks.length === 1 && !bpBlocks[0]!.decl.members.some((m) => m.kind === "FnDecl")) {
          matchedBpBlocks = [bpBlocks[0]!];
        }
      }
      const tpDs: string[] = [];
      for (const bpBlk of matchedBpBlocks) {
        for (const d of implTypeParamDiffs(bpBlk, imBlk)) {
          if (!tpDs.includes(d)) tpDs.push(d);
        }
      }
      if (tpDs.length > 0) {
        out.push({
          code: E0114,
          span: imBlk.decl.span,
          message: `.jn 的 \`impl ${imBlk.label}\` 类型形参约束与 .jni 声明不一致：${tpDs.join("；")}（surface/02 §1）`,
          fixRecipe: FIX_E0114,
        });
      }
      if (bpAssocs.size === 0) continue;
      const ds: string[] = [];
      for (const m of imBlk.decl.members) {
        if (m.kind !== "AssocTypeBinding") continue;
        const bpEntry = bpAssocs.get(m.name);
        if (bpEntry === undefined) continue;
        const bt = ser(bpEntry.bound, bpEntry.env);
        const mt = ser(m.bound, imBlk.env);
        if (bt !== mt) {
          ds.push(`关联类型 \`${m.name}\`：.jni \`${printType(bpEntry.bound)}\`，.jn \`${printType(m.bound)}\``);
        }
      }
      if (ds.length > 0) {
        out.push({
          code: E0114,
          span: imBlk.decl.span,
          message: `.jn 的 \`impl ${imBlk.label}\` 关联类型绑定与 .jni 声明不一致：${ds.join("；")}（surface/02 §1）`,
          fixRecipe: FIX_E0114,
        });
      }
    }
  }

  // 1. 同键函数 / 方法签名、声明属性、可见性（E0114；设计卡 FC-2：trait impl 中省略 pub/pkg 的方法同样参与比较）
  for (const [key, b] of bpFns) {
    if (b.fn.vis !== "pub" && b.fn.vis !== "pkg" && !b.isTraitImpl) continue;
    const m = imFns.get(key);
    if (m === undefined || m.fn.body === null) continue;
    const ds = fnDiffs(b, m, aliases, bpIdx, imIdx);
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
  const bpTopConstStatic = new Set<string>();
  const bpImplConsts = new Map<string, Set<string>>();
  for (const [key, blks] of bpCol.impls) {
    const names = new Set<string>();
    for (const blk of blks) {
      for (const m of blk.decl.members) {
        if (m.kind === "ConstDecl") names.add(m.name);
      }
    }
    if (names.size > 0) bpImplConsts.set(key, names);
  }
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
    } else if (it.kind === "ConstDecl" || it.kind === "StaticDecl") {
      bpTopNames.add(it.name);
      bpTopConstStatic.add(it.name);
    } else if (it.kind === "FnDecl") {
      bpTopNames.add(it.name);
    }
  }
  for (const it of im.items as readonly TopDecl[]) {
    if (it.kind === "StructDecl" || it.kind === "EnumDecl" || it.kind === "ErrorDecl") {
      const b = bpTypeBodies.get(it.name);
      if (b !== undefined) {
        const ds = typeBodyDiffs(b, it, aliases, bpIdx, imIdx);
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
        const ds = traitDiffs(b, it, aliases, bpIdx, imIdx);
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
        const ds = typeAliasDiffs(b, it, aliases, modKey, bpIdx, imIdx);
        if (ds.length > 0) {
          out.push({
            code: E0114,
            span: it.span,
            message: `.jn 重述的类型别名 \`${it.name}\` 与 .jni 声明不一致：${ds.join("；")}（surface/02 §1）`,
            fixRecipe: FIX_E0114,
          });
        }
      }
    } else if ((it.kind === "ConstDecl" || it.kind === "StaticDecl") && bpTopConstStatic.has(it.name)) {
      // 台账 D264（2026-11-26 用户裁定、设计卡 FC-2）：配对 .jn 禁止重述 .jni 已声明的顶层 const / static，一律报 E0317
      const kw = it.kind === "ConstDecl" ? "const" : "static";
      out.push({
        code: E0317,
        span: it.span,
        message: `.jn 不得重述 .jni 已声明的顶层 \`${kw} ${it.name}\`（surface/02 §1，台账 D264）`,
        fixRecipe: FIX_E0317_PAIRED,
      });
    }
  }

  // 3. `.jn` 中未在 `.jni` 声明的 `pub` 项（D198，E0115）与 `impl` 关联常量重述（D264，E0317）
  for (const it of im.items as readonly TopDecl[]) {
    if (it.kind === "FnDecl") {
      if (it.spunOrigin !== undefined) continue;
      if (it.vis === "pub" && !bpFns.has(it.name)) {
        out.push({
          code: E0115,
          span: it.span,
          message: `.jn 声明了未在 .jni 蓝图出现的 \`pub ${it.isSpin ? "@spin " : ""}fn ${it.name}\`（surface/02 §1）`,
          fixRecipe: FIX_E0115,
        });
      }
    } else if (it.kind === "ImplDecl") {
      if (it.members.length > 0 && it.members.every((m) => m.kind === "FnDecl" && m.spunOrigin !== undefined)) continue;
      const key = implKeyOf(it, aliases, imIdx);
      const label = printType(it.forType ?? it.target);
      const bpConsts = bpImplConsts.get(key);
      for (const m of it.members) {
        if (m.kind === "FnDecl" && m.spunOrigin === undefined && m.vis === "pub" && !bpFns.has(`${key}.${m.name}`)) {
          out.push({
            code: E0115,
            span: m.span,
            message: `.jn 声明了未在 .jni 蓝图出现的 \`pub ${m.isSpin ? "@spin " : ""}fn ${label}.${m.name}\`（surface/02 §1）`,
            fixRecipe: FIX_E0115,
          });
        } else if (m.kind === "ConstDecl") {
          if (bpConsts?.has(m.name)) {
            out.push({
              code: E0317,
              span: m.span,
              message: `.jn 不得重述 .jni 已声明的 \`${label}\` 关联常量 \`const ${m.name}\`（surface/02 §1，台账 D264）`,
              fixRecipe: FIX_E0317_PAIRED,
            });
          } else if (m.vis === "pub") {
            out.push({
              code: E0115,
              span: m.span,
              message: `.jn 声明了未在 .jni 蓝图出现的 \`pub const ${label}.${m.name}\`（surface/02 §1）`,
              fixRecipe: FIX_E0115,
            });
          }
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
  } finally {
    setActiveNames(savedNames);
  }
}
