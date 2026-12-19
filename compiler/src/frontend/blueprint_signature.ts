// ============================================================================
// frontend/blueprint_signature —— 配对的 .jni 声明与 .jn 实现的一致性检查与包模式无 .jni 导出检查
// （E0114 / E0115 / E0317，R05 §1；台账 D178、D194～D199、D258、D263、D264、D497）
//
// 这是“配对声明与签名是否一致”及“未在蓝图声明导出项”的**唯一定义处**。调用点在名字解析与
// `stampPackage` 之后的 `sema/check.ts`：单文件 `check`、多模块包装载与内存差分单元都经它。
//
// 检查内容（R05 §1，含 2026-12-16 Q1–Q4/Q6 与决策 Q1=A 拍板）：
//   1. 函数 / 方法签名（E0114）：函数名；`const` / `iter` / `async` 修饰符；类型形参、常量形参与 `...T` 包形参
//      （个数、顺序、约束与**逐位名字**均须严格一致，改名报 E0114；`impl` 配对键仍按位置归一以精准落点）；
//      接收者模态；形参个数、顺序与每个形参的名字、模态、类型；可变参数 `...args: T` 的有无、名字与类型；
//      返回类型；错误域 `! E`。类型按**展开别名后解析到的类型身份（`declKey`）**比较，全部复合类型加括号消歧（D497）。
//   2. 函数契约（Q2=2B，E0114）：已在 `.jni` 声明的函数，`requires` / `ensures` 仅允许写在 `.jni`，`.jn` 重复或新增报 E0114。
//   3. 属性（D195，E0114）：`.jn` 可以省略声明属性沿用 `.jni`；两侧都写须一致；`.jni` 未写而 `.jn` 新增报 E0114。
//   4. 可见性（D194，E0114）：`.jn` 可以省略以沿用 `.jni`；两侧都写须一致。
//   5. 无体声明禁重述（Q4=4A、D264，E0317）：`.jn` 严禁重述 `.jni` 已声明的 `struct` / `enum` / `error` / `trait` / `type` / `const` / `static`（含 `impl` 关联常量），违者一律报 E0317。
//   6. 配对 `impl` 关联类型绑定与 `Self.Name` 展开（D258，E0114）：两侧都写了同一关联类型绑定时须解析到同一类型；方法签名里的 `Self` / `Self.Name` 按本 `impl` 目标与绑定展开后再比较，trait `impl` 中省略 `pub`/`pkg` 的方法同样参与比较。
//   7. 未在蓝图声明的导出项（D198、Q6、决策 Q1=A，E0115）：配对 `.jn` 中未在 `.jni` 声明的 `pub` / `pkg` 项或 `pub import` 报 E0115；包模式下无配对 `.jni` 的 `.jn` 中声明顶层 / `impl` 内 `pub` / `pkg` 项或 `pub import` 同报 E0115；私有项与无清单单文件模式豁免。
// ============================================================================

import { declKeyOf, errorSpecHasTypeName, moduleKeyOf, NON_CHILD_KEYS, typeExprHasTypeName } from "../core/ast.ts";
import { ownOperatorOf } from "../core/operator_attr.ts";
import type {
  AssocTypeBinding,
  Attribute,
  ErrorSpec,
  FnDecl,
  ImplDecl,
  ModuleFile,
  Param,
  TopDecl,
  TraitDecl,
  TypeAliasDecl,
  TypeExpr,
  TypeName,
  TypeParam,
} from "../core/ast.ts";
import { ATTRIBUTES } from "../attributes/registry.gen.ts";
import {
  buildBoundAliasContextFromFiles,
  expandTypeParamConstraints,
  typeParamHasMatchingType,
  type BoundAliasContext,
  type ExpandedConstraints,
} from "../sema/bound_alias.ts";
import {
  implDeclProvidesOpEq,
  resolveAssocFromTable,
  settleImplProvidersFromFiles,
  type ImplProviderTable,
} from "../sema/impl_providers.ts";
import { printType } from "./ast_printer.ts";
import { E0114, E0115 } from "./forbid.ts";
import { E0317 } from "../resolve/resolver.ts";
import type { SourceSpan } from "./span.ts";
import { isUnresolvedConcreteProj, substSelf } from "../verify/decl_check/type_utils.ts";
import { concreteAssocProjDeclSegs, resolveImplTargetType, substTypeParamsStatic } from "../sema/type_subst.ts";
import { keyOf } from "../core/ast.ts";

export interface SigMismatch {
  readonly code: typeof E0114 | typeof E0115 | typeof E0317;
  /** 落点：.jn 实现侧对应的声明 */
  readonly span: SourceSpan;
  readonly message: string;
  readonly fixRecipe: string;
}

export interface BlueprintPairingOptions {
  /** 解析导入路径为目标模块规范键（`pkgModKey`），供 `pub import` 按模块身份比对（R1-2 告知项 #1 / R09） */
  readonly resolveImportModKey?: (path: readonly string[]) => string | null;
  /** Phase 1b 纯 `.jni` 独立名字解析中已报错（如 E0347）的 `TypeName` 节点集合，避免对未解析类型叠报误导性 E0114（F1） */
  readonly bpErroredTypes?: ReadonlySet<TypeName>;
}

export interface BlueprintPairingResult {
  readonly diagnostics: readonly SigMismatch[];
  /** 命中 E0114 结构性签名/形参不匹配的 `.jn` 函数（供 `buildCanonicalModule` 毒化，设计卡 FC-6） */
  readonly poisonedImFns: ReadonlySet<FnDecl>;
  /** 命中 E0114 块头形参/约束不匹配的 `.jn` impl 块 */
  readonly poisonedImImpls: ReadonlySet<ImplDecl>;
}

export const FIX_E0114 = "让 .jn 的函数/impl 签名、模板形参名、可变参数名、修饰符、声明属性与可见性与 .jni 逐成分一致（声明属性与可见性可在 .jn 省略沿用 .jni；requires/ensures 契约仅写在 .jni）；要改声明，两边一起改。";
export const FIX_E0115 = "在配对的 .jni 蓝图中声明该 pub/pkg 项、pub import、对外可见类型的 fn drop、对外名义类型的 2 参 @operator(\"==\")（无论 trait 实参是否含私有类型）或对外 impl Trait（无 .jni 的包内脚本需新建同名 .jni），或将其改为模块内私有项。";
export const FIX_E0317_PAIRED = "删去 .jn 中重述的无体声明（struct / enum / error / trait / type / const / static / impl 关联常量与关联类型绑定），直接使用 .jni 蓝图里已声明的同名定义。";

export interface AliasIndex {
  readonly byKey: ReadonlyMap<string, TypeAliasDecl>;
  readonly byName: ReadonlyMap<string, TypeAliasDecl>;
  readonly boundCtx: BoundAliasContext;
  readonly allFiles: readonly ModuleFile[];
}

export interface ImPrivateDecls {
  readonly bpNonBodyDecls: ReadonlySet<string>;
  readonly imPrivateTypeKeys: ReadonlySet<string>;
  readonly imPrivateTypeNames: ReadonlySet<string>;
  readonly imPrivateTraitKeys: ReadonlySet<string>;
  readonly imPrivateTraitNames: ReadonlySet<string>;
  readonly imPrivTraitsWithOpEqKeys: ReadonlySet<string>;
  readonly imPrivTraitsWithOpEqNames: ReadonlySet<string>;
}

/** 判定方法是否带 2 参 `@operator("==")` 声明属性（复用 `core/operator_attr.ownOperatorOf` 单一真值源） */
export function hasOpEqAttr(m: FnDecl): boolean {
  return m.params.length === 2 && ownOperatorOf(m) === "==";
}

/** 收集配对模块 `.jn` 中的模块内私有名义类型、私有 Trait 及带 2 参 `@operator("==")` 的私有 Trait（Q8 与 `canonical_merge` 共用） */
export function collectImPrivateDecls(bp: ModuleFile, im: ModuleFile): ImPrivateDecls {
  const nonBodyKinds = new Set([
    "StructDecl",
    "EnumDecl",
    "ErrorDecl",
    "TraitDecl",
    "TypeAliasDecl",
    "ConstDecl",
    "StaticDecl",
  ]);
  const bpNonBodyDecls = new Set<string>();
  for (const it of bp.items as readonly TopDecl[]) {
    if (nonBodyKinds.has(it.kind)) {
      bpNonBodyDecls.add((it as { readonly name: string }).name);
    }
  }
  const imModKey = moduleKeyOf(im);
  const imPrivateTypeKeys = new Set<string>();
  const imPrivateTypeNames = new Set<string>();
  const imPrivateTraitKeys = new Set<string>();
  const imPrivateTraitNames = new Set<string>();
  const imPrivTraitsWithOpEqKeys = new Set<string>();
  const imPrivTraitsWithOpEqNames = new Set<string>();
  for (const it of im.items as readonly TopDecl[]) {
    if (
      (it.kind === "StructDecl" || it.kind === "EnumDecl" || it.kind === "ErrorDecl") &&
      it.vis === null &&
      !bpNonBodyDecls.has(it.name)
    ) {
      imPrivateTypeKeys.add(declKeyOf(imModKey, it.name));
      imPrivateTypeNames.add(it.name);
    } else if (it.kind === "TraitDecl" && it.vis === null && !bpNonBodyDecls.has(it.name)) {
      const tdk = declKeyOf(imModKey, it.name);
      imPrivateTraitKeys.add(tdk);
      imPrivateTraitNames.add(it.name);
      imPrivateTypeKeys.add(tdk);
      imPrivateTypeNames.add(it.name);
      if (it.members.some((m) => m.kind === "FnDecl" && hasOpEqAttr(m))) {
        imPrivTraitsWithOpEqKeys.add(tdk);
        imPrivTraitsWithOpEqNames.add(it.name);
      }
    }
  }
  return {
    bpNonBodyDecls,
    imPrivateTypeKeys,
    imPrivateTypeNames,
    imPrivateTraitKeys,
    imPrivateTraitNames,
    imPrivTraitsWithOpEqKeys,
    imPrivTraitsWithOpEqNames,
  };
}

interface SelfAssocEntry {
  readonly bound: TypeExpr;
  readonly env: Env;
}

interface Env {
  /** 名字 → 规范化后的写法（impl 形参 / 方法类型形参 / 别名形参的位置归一或实参代入） */
  readonly bind: ReadonlyMap<string, string>;
  readonly aliases: AliasIndex;
  /** 本侧（.jni）的提供者解析表，用于具体关联类型投影单源归一（R2p 替代自建 buildIndex） */
  readonly assocTable?: ImplProviderTable;
  /** 当前 impl 块的规范 Self 类型串（仅 impl 内有效；trait 声明内为 undefined，保留抽象 Self） */
  readonly selfType?: string;
  /** 当前 impl 块的宿主 AST（用于在具体投影宿主含 Self 时做 Self 替换） */
  readonly selfAst?: TypeExpr;
  /** 当前 impl 块的关联类型绑定表（仅用于按本 impl 绑定展开抽象 Self.Name，台账 D258/D266） */
  readonly selfAssoc?: ReadonlyMap<string, SelfAssocEntry>;
}

function resolveAssocChainViaTable(
  table: ImplProviderTable,
  host: TypeExpr,
  assocSegs: readonly string[],
  firstTraitKey?: string,
): TypeExpr | null {
  let cur: TypeExpr = host;
  for (let i = 0; i < assocSegs.length; i += 1) {
    const next = resolveAssocFromTable(table, cur, assocSegs[i]!, i === 0 ? firstTraitKey : undefined);
    if (next === null) return null;
    cur = next;
  }
  return cur;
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
        if (env.assocTable !== undefined && restArgsEmpty) {
          const boundHost = env.selfAst !== undefined ? (substSelf(hit.bound, env.selfAst) ?? hit.bound) : hit.bound;
          const chained = resolveAssocChainViaTable(env.assocTable, boundHost, restSegs);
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
      // R2p：全部具体关联类型投影统一经 ImplProviderTable.resolveAssocFromTable 归一；歧义或缺失时失败关闭保留字面尾段
      if (env.assocTable !== undefined && isUnresolvedConcreteProj(t)) {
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
            const resolved = resolveAssocChainViaTable(env.assocTable, hostExpr, assocSegs, t.projTrait);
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
          const base = ser(alias.targets[0]!, { bind: new Map(), aliases: env.aliases, assocTable: env.assocTable }, nextSeen);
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
    case "TypeNullable": return `(${ser(t.inner, env, seen)}?)`;
    case "TypeRef": return `(${t.ctor}${t.params.length > 0 ? `(${t.params.join(",")})` : ""} ${ser(t.inner, env, seen)})`;
    case "TypeConstArg": return `#${serAny(t.expr, env)}`;
    case "TypeArray": {
      const lenId = t.lenExpr === undefined ? null : t.lenExpr.kind === "IdentExpr" ? t.lenExpr.name : null;
      const len = lenId !== null ? (env.bind.get(lenId) ?? lenId) : t.lenExpr !== undefined ? `#${serAny(t.lenExpr, env)}` : t.len;
      return `([${len}]${ser(t.elem, env, seen)})`;
    }
    case "TypeSlice": return `(${t.mutable ? "mut " : ""}[]${ser(t.elem, env, seen)})`;
    case "TypeDyn": return `(${t.mode !== null ? "mut " : ""}dyn ${ser(t.target, env, seen)})`;
    case "TypeTuple": return `tuple(${t.items.map((x) => ser(x, env, seen)).join(",")})`;
    case "TypeFn": return `(fn(${t.params.map((p, i) => `${t.paramModes[i] ?? ""}:${ser(p, env, seen)}`).join(",")})->${ser(t.ret.type, env, seen)}!${errKey(t.ret.error, env, seen)})`;
    case "TypeResult": return `(${ser(t.ok, env, seen)}!${errKey(t.error, env, seen)})`;
  }
}

/** 错误域的规范写法：无 / 任意（`! AnyError` 等同省略目标的 `!`）/ 单一 / 联合（无序） */
function errKey(e: ErrorSpec | null, env: Env, seen: ReadonlySet<string> = new Set()): string {
  if (e === null) return "-";
  const one = (n: TypeName): string => ser(n, env, seen);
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
function implKeyOf(d: ImplDecl, aliases: AliasIndex, assocTable?: ImplProviderTable): string {
  const bind = new Map<string, string>();
  d.typeParams.forEach((tp, i) => bind.set(tp.name, `?${i}`));
  const env: Env = { bind, aliases, assocTable };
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

function implBlockInfoOf(it: ImplDecl, aliases: AliasIndex, assocTable?: ImplProviderTable): ImplBlockInfo {
  const key = implKeyOf(it, aliases, assocTable);
  const label = it.forType !== null ? `${printType(it.target)} for ${printType(it.forType)}` : printType(it.target);
  const bind = new Map<string, string>();
  it.typeParams.forEach((tp, i) => bind.set(tp.name, `?${i}`));
  const baseEnv: Env = { bind, aliases, assocTable };
  const selfAst: TypeExpr = it.forType ?? it.target;
  const selfType = ser(selfAst, baseEnv);
  const assocs = new Map<string, SelfAssocEntry>();
  const env: Env = { bind, aliases, assocTable, selfType, selfAst, selfAssoc: assocs };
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

function collectDecls(file: ModuleFile, aliases: AliasIndex, assocTable?: ImplProviderTable): {
  readonly fns: Map<string, FnEntry>;
  readonly impls: Map<string, ImplBlockInfo[]>;
} {
  const fns = new Map<string, FnEntry>();
  const impls = new Map<string, ImplBlockInfo[]>();
  for (const it of file.items as readonly TopDecl[]) {
    if (it.kind === "FnDecl") {
      fns.set(it.name, { fn: it, implKey: null, implTps: [], implLabel: null, isTraitImpl: false });
    } else if (it.kind === "ImplDecl") {
      const info = implBlockInfoOf(it, aliases, assocTable);
      const list = impls.get(info.key) ?? [];
      list.push(info);
      impls.set(info.key, list);
      const fnLabel = printType(it.forType ?? it.target);
      for (const m of it.members) {
        if (m.kind === "FnDecl") {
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
function envOf(e: FnEntry, aliases: AliasIndex, assocTable?: ImplProviderTable, fallbackAssoc?: ReadonlyMap<string, SelfAssocEntry>): Env {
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
  return { bind, aliases, assocTable, selfType: e.selfType, selfAst: e.selfAst, selfAssoc };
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

function tpHasErrored(tp: TypeParam, errored: ReadonlySet<TypeName> | undefined): boolean {
  if (errored === undefined || errored.size === 0) return false;
  return typeParamHasMatchingType(tp, (t) => typeExprHasTypeName(t, errored));
}

/** 配对 impl 块的类型形参 / 常量形参 / 包形参一致性差异（Q1=A 逐位同名、台账 D263、设计卡 FC-1） */
function implTypeParamDiffs(bpBlk: ImplBlockInfo, imBlk: ImplBlockInfo, bpErroredTypes?: ReadonlySet<TypeName>): string[] {
  const out: string[] = [];
  const bTps = bpBlk.decl.typeParams;
  const mTps = imBlk.decl.typeParams;
  if (bTps.length !== mTps.length) {
    out.push(`类型形参 / 常量形参个数：.jni ${bTps.length} 个，.jn ${mTps.length} 个`);
  } else {
    bTps.forEach((tp, i) => {
      const mp = mTps[i]!;
      if (tp.name !== mp.name) {
        out.push(`第 ${i + 1} 个类型形参 / 常量形参的名字：.jni \`${tp.name}\`，.jn \`${mp.name}\`（R05 §1 Q1=A 须严格同名）`);
      }
      if (!tpHasErrored(tp, bpErroredTypes)) {
        const a = tpKey(tp, bpBlk.env), b = tpKey(mp, imBlk.env);
        if (a !== b) out.push(`第 ${i + 1} 个类型形参 \`${tp.name}\` 的约束：.jni \`${a === "" ? "无" : a}\`，.jn \`${b === "" ? "无" : b}\``);
      }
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

/** 一对同键函数的差异清单（空 = 一致）；同时区分结构性签名不匹配（用于毒化，设计卡 FC-6）与纯可见性/属性/契约违例 */
function fnDiffs(
  bp: FnEntry,
  im: FnEntry,
  aliases: AliasIndex,
  bpTable?: ImplProviderTable,
  bpErroredTypes?: ReadonlySet<TypeName>,
): { readonly diffs: string[]; readonly structuralMismatch: boolean } {
  const out: string[] = [];
  let structuralMismatch = false;
  const be = envOf(bp, aliases, bpTable), ie = envOf(im, aliases, bpTable, bp.selfAssoc);
  const bf = bp.fn, mf = im.fn;
  // 可见性（D194）：.jn 可以省略以沿用 .jni；两侧都写须一致
  if (bf.vis !== null && mf.vis !== null && bf.vis !== mf.vis) {
    out.push(`可见性：.jni \`${bf.vis}\`，.jn \`${mf.vis}\``);
  }
  // const 修饰符一致性（R05 §2.1 / R19 §3.1；不得单侧省略）
  if ((bf.isConst === true) !== (mf.isConst === true)) {
    out.push(`const 修饰符：.jni \`${bf.isConst === true ? "const fn" : "fn"}\`，.jn \`${mf.isConst === true ? "const fn" : "fn"}\``);
    structuralMismatch = true;
  }
  // iter 修饰符一致性（R05 §1 / P-23b v1.2；不得单侧省略或错配）
  if ((bf.isIter === true) !== (mf.isIter === true)) {
    out.push(`iter 修饰符：.jni \`${bf.isIter === true ? "iter fn" : "fn"}\`，.jn \`${mf.isIter === true ? "iter fn" : "fn"}\``);
    structuralMismatch = true;
  }
  // async 修饰符一致性（R05 §1 Q3=A；不得单侧省略或错配）
  if ((bf.isAsync === true) !== (mf.isAsync === true)) {
    out.push(`async 修饰符：.jni \`${bf.isAsync === true ? "async fn" : "fn"}\`，.jn \`${mf.isAsync === true ? "async fn" : "fn"}\``);
    structuralMismatch = true;
  }
  // 属性（D195）：.jn 可以省略以沿用 .jni；写了须与 .jni 一致且不得新增
  out.push(...attrDiffs(bf.attrs, mf.attrs));
  // 函数契约（R05 §1 Q2=2B、设计卡 FC-2）：配对函数的 requires / ensures 仅允许写在 .jni，.jn 禁止重复写或新增
  if (mf.contracts.length > 0) {
    out.push(`函数契约：配对函数的 requires / ensures 仅允许写在 .jni，.jn 不得重复书写或新增（共 ${mf.contracts.length} 条）`);
  }
  // 类型形参、常量形参与包形参：个数、顺序、逐位名字与约束（R05 §1 Q1=A、设计卡 FC-1）
  if (bf.typeParams.length !== mf.typeParams.length) {
    out.push(`类型形参 / 常量形参个数：.jni ${bf.typeParams.length} 个，.jn ${mf.typeParams.length} 个`);
    structuralMismatch = true;
  } else {
    bf.typeParams.forEach((tp, i) => {
      const mp = mf.typeParams[i]!;
      if (tp.name !== mp.name) {
        out.push(`第 ${i + 1} 个类型形参 / 常量形参的名字：.jni \`${tp.name}\`，.jn \`${mp.name}\`（R05 §1 Q1=A 须严格同名）`);
        structuralMismatch = true;
      }
      if (!tpHasErrored(tp, bpErroredTypes)) {
        const a = tpKey(tp, be), b = tpKey(mp, ie);
        if (a !== b) {
          out.push(`第 ${i + 1} 个类型形参 \`${tp.name}\` 的约束：.jni \`${a === "" ? "无" : a}\`，.jn \`${b === "" ? "无" : b}\``);
          structuralMismatch = true;
        }
      }
    });
  }
  // 接收者与形参
  const bSelf = bf.params.find((p) => p.isSelf), mSelf = mf.params.find((p) => p.isSelf);
  if ((bSelf === undefined) !== (mSelf === undefined)) {
    out.push(`接收者：.jni ${bSelf === undefined ? "没有 self" : "有 self"}，.jn ${mSelf === undefined ? "没有 self" : "有 self"}`);
    structuralMismatch = true;
  } else if (bSelf !== undefined && mSelf !== undefined && bSelf.mode !== mSelf.mode) {
    out.push(`接收者模态：.jni \`${paramMode(bSelf)} self\`，.jn \`${paramMode(mSelf)} self\``);
    structuralMismatch = true;
  }
  const bp2 = bf.params.filter((p) => !p.isSelf), mp2 = mf.params.filter((p) => !p.isSelf);
  if (bp2.length !== mp2.length) {
    out.push(`形参个数：.jni ${bp2.length} 个，.jn ${mp2.length} 个`);
    structuralMismatch = true;
  } else {
    bp2.forEach((p, i) => {
      const q = mp2[i]!;
      if (p.name !== q.name) {
        out.push(`第 ${i + 1} 个形参的名字：.jni \`${p.name}\`，.jn \`${q.name}\`（契约按名字引用形参）`);
        structuralMismatch = true;
      }
      if (p.mode !== q.mode) {
        out.push(`形参 \`${p.name}\` 的模态：.jni \`${paramMode(p)}\`，.jn \`${paramMode(q)}\``);
        structuralMismatch = true;
      }
      if (!typeExprHasTypeName(p.type, bpErroredTypes)) {
        const pt = p.type === null ? "" : ser(p.type, be), qt = q.type === null ? "" : ser(q.type, ie);
        if (pt !== qt) {
          out.push(`形参 \`${p.name}\` 的类型：.jni \`${p.type === null ? "无" : printType(p.type)}\`，.jn \`${q.type === null ? "无" : printType(q.type)}\``);
          structuralMismatch = true;
        }
      }
    });
  }
  if ((bf.variadic === null) !== (mf.variadic === null)) {
    out.push(`可变参数：.jni ${bf.variadic === null ? "没有" : "有"}，.jn ${mf.variadic === null ? "没有" : "有"}`);
    structuralMismatch = true;
  } else if (bf.variadic !== null && mf.variadic !== null) {
    if (bf.variadic.name !== mf.variadic.name) {
      out.push(`可变参数的名字：.jni \`${bf.variadic.name}\`，.jn \`${mf.variadic.name}\`（R05 §1 Q3=A）`);
      structuralMismatch = true;
    }
    if (!typeExprHasTypeName(bf.variadic.type, bpErroredTypes) && ser(bf.variadic.type, be) !== ser(mf.variadic.type, ie)) {
      out.push(`可变参数的类型：.jni \`${printType(bf.variadic.type)}\`，.jn \`${printType(mf.variadic.type)}\``);
      structuralMismatch = true;
    }
  }
  // 返回类型与错误域（省略返回类型等同 void）
  const VOID = "void";
  if (!typeExprHasTypeName(bf.ret?.type, bpErroredTypes)) {
    const bRet = bf.ret === null ? VOID : ser(bf.ret.type, be), mRet = mf.ret === null ? VOID : ser(mf.ret.type, ie);
    if (bRet !== mRet) {
      out.push(`返回类型：.jni \`${printRet(bf)}\`，.jn \`${printRet(mf)}\``);
      structuralMismatch = true;
    }
  }
  if (!errorSpecHasTypeName(bf.ret?.error, bpErroredTypes)) {
    const bErr = errKey(bf.ret?.error ?? null, be), mErr = errKey(mf.ret?.error ?? null, ie);
    if (bErr !== mErr) {
      out.push(`错误域：.jni \`${printErr(bf.ret?.error ?? null)}\`，.jn \`${printErr(mf.ret?.error ?? null)}\``);
      structuralMismatch = true;
    }
  }
  return { diffs: out, structuralMismatch };
}

/** 递归检查类型表达式（先展开普通类型别名，私有别名本身不算私有类型）是否引用了 `.jn` 模块私有类型（决策 Q1=A 事项一豁免边界） */
export function typeMentionsPrivateDecl(
  t: TypeExpr,
  aliases: Pick<AliasIndex, "byKey" | "byName">,
  privKeys: ReadonlySet<string>,
  privNames: ReadonlySet<string>,
  seen: ReadonlySet<string> = new Set(),
): boolean {
  switch (t.kind) {
    case "TypeName": {
      const dk = t.declKey;
      const segs = dk !== undefined ? (t.declSegs ?? t.path.length) : t.path.length;
      const hostArgs = t.segArgs[segs - 1] ?? [];
      const alias =
        (dk !== undefined ? aliases.byKey.get(dk) : undefined) ??
        (t.path.length === 1 && dk === undefined ? aliases.byName.get(t.path[0]!) : undefined);
      const seenKey = dk ?? t.path.join(".");
      if (alias !== undefined && !seen.has(seenKey) && alias.targets.length === 1) {
        const nextSeen = new Set([...seen, seenKey]);
        if (alias.typeParams.length === 0) {
          return typeMentionsPrivateDecl(alias.targets[0]!, aliases, privKeys, privNames, nextSeen);
        }
        if (alias.typeParams.length === hostArgs.length) {
          const subTarget = substTypeParamsStatic(alias.targets[0]!, alias.typeParams, hostArgs);
          return typeMentionsPrivateDecl(subTarget, aliases, privKeys, privNames, nextSeen);
        }
      }
      if (dk !== undefined && privKeys.has(dk)) return true;
      if (dk === undefined && t.path.length === 1 && privNames.has(t.path[0]!)) return true;
      for (const args of t.segArgs) {
        for (const a of args) {
          if (typeMentionsPrivateDecl(a, aliases, privKeys, privNames, seen)) return true;
        }
      }
      return false;
    }
    case "TypeNullable":
    case "TypeRef":
      return typeMentionsPrivateDecl(t.inner, aliases, privKeys, privNames, seen);
    case "TypeArray":
    case "TypeSlice":
      return typeMentionsPrivateDecl(t.elem, aliases, privKeys, privNames, seen);
    case "TypeDyn":
      return typeMentionsPrivateDecl(t.target, aliases, privKeys, privNames, seen);
    case "TypeTuple":
      return t.items.some((x) => typeMentionsPrivateDecl(x, aliases, privKeys, privNames, seen));
    case "TypeFn":
      return (
        t.params.some((p) => typeMentionsPrivateDecl(p, aliases, privKeys, privNames, seen)) ||
        typeMentionsPrivateDecl(t.ret.type, aliases, privKeys, privNames, seen) ||
        (t.ret.error !== null &&
          ((t.ret.error.kind === "ErrorSingle" && typeMentionsPrivateDecl(t.ret.error.target, aliases, privKeys, privNames, seen)) ||
            (t.ret.error.kind === "ErrorUnion" && t.ret.error.targets.some((et) => typeMentionsPrivateDecl(et, aliases, privKeys, privNames, seen)))))
      );
    case "TypeResult":
      return (
        typeMentionsPrivateDecl(t.ok, aliases, privKeys, privNames, seen) ||
        (t.error.kind === "ErrorSingle" && typeMentionsPrivateDecl(t.error.target, aliases, privKeys, privNames, seen)) ||
        (t.error.kind === "ErrorUnion" && t.error.targets.some((et) => typeMentionsPrivateDecl(et, aliases, privKeys, privNames, seen)))
      );
    case "TypeConstArg":
      return false;
  }
}

/**
 * 蓝图文件（.jni）与实现文件（.jn）的配对一致性检查（E0114 / E0115 / E0317），
 * 同时返回结构性不匹配毒化集合供 `buildCanonicalModule` 消费（设计卡 FC-6 / FC-8 / FC-9）。
 */
export function checkBlueprintPairing(
  bp: ModuleFile,
  im: ModuleFile,
  allModules: readonly ModuleFile[] = [],
  opts: BlueprintPairingOptions = {},
): BlueprintPairingResult {
  const aliases = buildAliases(bp, im, allModules);
  const modKey = moduleKeyOf(bp);
  const otherModules = allModules.filter((f) => moduleKeyOf(f) !== modKey);
  const poisonedImFns = new Set<FnDecl>();
  const poisonedImImpls = new Set<ImplDecl>();
  // Q5=5A + R2p：配对 impl 关联类型绑定唯一以 .jni 为真值源，经中立 ImplProviderTable 归一（不再自建 buildIndex）
  const bpTable = settleImplProvidersFromFiles([bp, ...otherModules], { headKey: modKey });
  const bpCol = collectDecls(bp, aliases, bpTable), imCol = collectDecls(im, aliases, bpTable);
  const bpFns = bpCol.fns, imFns = imCol.fns;
  const out: SigMismatch[] = [];
  // P3（D531=A）：汇总当前模块与全部其他模块的 TraitDecl，供 implDeclProvidesOpEq 单源判定 2 参 ==
  const allTraitsByKey = new Map<string, TraitDecl>(bpTable.runtime.traitsByDeclKey);
  const allTraitsByShort = new Map<string, TraitDecl>();
  for (const f of [bp, im, ...otherModules]) {
    const fmk = moduleKeyOf(f);
    for (const d of f.items as readonly TopDecl[]) {
      if (d.kind !== "TraitDecl") continue;
      const dk = declKeyOf(fmk, d.name);
      if (!allTraitsByKey.has(dk)) allTraitsByKey.set(dk, d);
      if (!allTraitsByShort.has(d.name)) allTraitsByShort.set(d.name, d);
    }
  }

  // 1a. 配对 impl 实体的类型形参约束（E0114，台账 D263 / Q1=A）与关联类型绑定禁重述（E0317，Q5=5A / 决策 Q1=A 事项三）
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
        for (const d of implTypeParamDiffs(bpBlk, imBlk, opts.bpErroredTypes)) {
          if (!tpDs.includes(d)) tpDs.push(d);
        }
      }
      if (tpDs.length > 0) {
        poisonedImImpls.add(imBlk.decl);
        out.push({
          code: E0114,
          span: imBlk.decl.span,
          message: `.jn 的 \`impl ${imBlk.label}\` 类型形参约束与 .jni 声明不一致：${tpDs.join("；")}（R05 §1）`,
          fixRecipe: FIX_E0114,
        });
      }
      if (bpAssocs.size === 0) continue;
      // Q5=5A（设计卡 FC-8 / 决策 Q1=A 事项三）：.jn 重述 .jni 已声明的 AssocTypeBinding 一律报 E0317；.jn 单侧绑定不新增 E0115
      for (const m of imBlk.decl.members) {
        if (m.kind !== "AssocTypeBinding") continue;
        if (!bpAssocs.has(m.name)) continue;
        out.push({
          code: E0317,
          span: m.span,
          message: `.jn 不得重述 .jni 已在 \`impl ${imBlk.label}\` 声明的关联类型绑定 \`type ${m.name}\`（R05 §1 Q5=5A，合并自动沿用 .jni 绑定）`,
          fixRecipe: FIX_E0317_PAIRED,
        });
      }
    }
  }

  // 1. 同键函数 / 方法签名、声明属性、可见性（E0114；trait impl 方法与 .jni 固有 impl 无修饰符 fn drop 同参比较）
  for (const [key, b] of bpFns) {
    const isInherentDrop = b.implKey !== null && !b.isTraitImpl && b.fn.name === "drop";
    if (b.fn.vis !== "pub" && b.fn.vis !== "pkg" && !b.isTraitImpl && !isInherentDrop) continue;
    const m = imFns.get(key);
    if (m === undefined || m.fn.body === null) continue;
    const { diffs: ds, structuralMismatch } = fnDiffs(b, m, aliases, bpTable, opts.bpErroredTypes);
    if (ds.length === 0) continue;
    if (structuralMismatch) poisonedImFns.add(m.fn);
    const name = m.implLabel !== null ? `${m.implLabel}.${m.fn.name}` : m.fn.name;
    out.push({
      code: E0114,
      span: m.fn.span,
      message: `.jn 实现的 \`fn ${name}\` 与 .jni 声明不一致：${ds.join("；")}（R05 §1）`,
      fixRecipe: FIX_E0114,
    });
  }

  // 2. 无体声明禁重述（struct / enum / error / trait / type / const / static，R05 §1 Q4=4A、台账 D264，E0317）
  const NON_BODY_LABELS: Readonly<Record<string, string>> = {
    StructDecl: "struct",
    EnumDecl: "enum",
    ErrorDecl: "error",
    TraitDecl: "trait",
    TypeAliasDecl: "type",
    ConstDecl: "const",
    StaticDecl: "static",
  };
  const bpNonBodyDecls = new Set<string>();
  const bpTopNames = new Set<string>();
  const bpPubPkgTypeKeys = new Set<string>();
  const bpPubPkgTypeNames = new Set<string>();
  const bpImplConsts = new Map<string, Set<string>>();
  const bpPubImportWhole = new Set<string>();
  const bpPubImportMembers = new Map<string, Set<string>>();
  const pubImportKeyOf = (path: readonly string[]): string =>
    opts.resolveImportModKey?.(path) ?? path.join(".");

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
    if (it.kind === "ImportDecl") {
      if (it.isPub) {
        const mk = pubImportKeyOf(it.path);
        if (it.names === null) {
          bpPubImportWhole.add(mk);
        } else {
          const set = bpPubImportMembers.get(mk) ?? new Set<string>();
          for (const n of it.names) set.add(n);
          bpPubImportMembers.set(mk, set);
        }
      }
    } else if (it.kind in NON_BODY_LABELS) {
      const name = (it as { readonly name: string }).name;
      bpNonBodyDecls.add(name);
      bpTopNames.add(name);
      if (
        (it.kind === "StructDecl" || it.kind === "EnumDecl" || it.kind === "ErrorDecl") &&
        (it.vis === "pub" || it.vis === "pkg")
      ) {
        bpPubPkgTypeKeys.add(declKeyOf(modKey, name));
        bpPubPkgTypeNames.add(name);
      }
    } else if (it.kind === "FnDecl") {
      bpTopNames.add(it.name);
    }
  }

  // 收集 .jn 模块内私有名义类型与私有 Trait（用于 Q8 + 决策 Q1=A 事项一 + 决策 Q5=A 豁免判定；私有 TypeAliasDecl 本身不算私有类型，须按展开结果判断）
  const {
    imPrivateTypeKeys,
    imPrivateTypeNames,
    imPrivateTraitKeys,
    imPrivateTraitNames,
    imPrivTraitsWithOpEqKeys,
    imPrivTraitsWithOpEqNames,
  } = collectImPrivateDecls(bp, im);

  // 收集对外可见用户名义类型（struct/enum/error，不含内建基础类型与 .jn 私有类型），用于决策 Q5=A 的 @operator("==") 目标判定（核对补充 #2）
  const outwardNominalKeys = new Set<string>();
  const outwardNominalNames = new Set<string>();
  for (const f of [bp, ...otherModules]) {
    const fmk = moduleKeyOf(f);
    for (const d of f.items as readonly TopDecl[]) {
      if (
        (d.kind === "StructDecl" || d.kind === "EnumDecl" || d.kind === "ErrorDecl") &&
        (d.vis === "pub" || d.vis === "pkg") &&
        !(d.attrs?.some((a) => a.name === "builtin") ?? false)
      ) {
        outwardNominalKeys.add(declKeyOf(fmk, d.name));
        if (f === bp) outwardNominalNames.add(d.name);
      }
    }
  }
  const isOutwardNominalTarget = (it: ImplDecl): boolean => {
    const rawTarget = it.forType ?? it.target;
    if (typeMentionsPrivateDecl(rawTarget, aliases, imPrivateTypeKeys, imPrivateTypeNames)) return false;
    const resolved = resolveImplTargetType(it, aliases.byKey, keyOf);
    if (resolved.kind !== "TypeName") return false;
    const rdk = resolved.declKey;
    return (
      (rdk !== undefined && outwardNominalKeys.has(rdk)) ||
      (rdk === undefined && resolved.path.length === 1 && outwardNominalNames.has(resolved.path[0]!))
    );
  };

  for (const it of im.items as readonly TopDecl[]) {
    const kw = NON_BODY_LABELS[it.kind];
    if (kw !== undefined) {
      const name = (it as { readonly name: string }).name;
      if (bpNonBodyDecls.has(name)) {
        out.push({
          code: E0317,
          span: it.span,
          message: `.jn 不得重述 .jni 已声明的顶层 \`${kw} ${name}\`（R05 §1 Q4=4A / 台账 D264）`,
          fixRecipe: FIX_E0317_PAIRED,
        });
      }
    }
  }

  // 3. `.jn` 中未在 `.jni` 声明的 `pub` / `pkg` 项、`pub import`（按解析后模块身份比对）、Q8 析构钩子与对外 `impl Trait`（E0115）及 `impl` 关联常量重述（E0317）
  for (const it of im.items as readonly TopDecl[]) {
    if (it.kind === "ImportDecl") {
      if (!it.isPub) continue;
      const mp = it.path.join(".");
      const mk = pubImportKeyOf(it.path);
      if (it.names === null) {
        if (!bpPubImportWhole.has(mk)) {
          out.push({
            code: E0115,
            span: it.span,
            message: `.jn 声明了未在 .jni 蓝图出现的 \`pub import ${mp}\`（R05 §1）`,
            fixRecipe: FIX_E0115,
          });
        }
      } else {
        const allowed = bpPubImportMembers.get(mk);
        const extra = it.names.filter((n) => !allowed?.has(n));
        if (extra.length > 0) {
          out.push({
            code: E0115,
            span: it.span,
            message: `.jn 声明了未在 .jni 蓝图出现的 \`pub import ${mp}.{${extra.join(", ")}}\`（R05 §1）`,
            fixRecipe: FIX_E0115,
          });
        }
      }
    } else if (it.kind === "FnDecl") {
      if ((it.vis === "pub" || it.vis === "pkg") && !bpFns.has(it.name)) {
        out.push({
          code: E0115,
          span: it.span,
          message: `.jn 声明了未在 .jni 蓝图出现的 \`${it.vis} fn ${it.name}\`（R05 §1）`,
          fixRecipe: FIX_E0115,
        });
      }
    } else if (it.kind === "ImplDecl") {
      const key = implKeyOf(it, aliases, bpTable);
      const label = printType(it.forType ?? it.target);
      const bpConsts = bpImplConsts.get(key);

      // Q8 + 决策 Q1=A 事项一 + 决策 Q5=A + P3（D531=A）：
      // ① 对外 Trait 的 impl 仅写在 .jn 且目标类型与 Trait 实参均不含 .jn 私有类型时报 E0115；
      // ② 任何对对外可见名义类型（目标自身不含 .jn 私有类型）提供 2 参 @operator("==") 的未配对 trait impl
      //    （无论 trait 为公开/导入/内建/私有，亦无论 trait 实参是否含私有类型）一律报 E0115
      if (it.forType !== null && !bpCol.impls.has(key)) {
        const trDk = it.target.declKey;
        const trIsPrivate =
          (trDk !== undefined && imPrivateTraitKeys.has(trDk)) ||
          (trDk === undefined && it.target.path.length === 1 && imPrivateTraitNames.has(it.target.path[0]!));
        if (
          !trIsPrivate &&
          !typeMentionsPrivateDecl(it.target, aliases, imPrivateTypeKeys, imPrivateTypeNames) &&
          !typeMentionsPrivateDecl(it.forType, aliases, imPrivateTypeKeys, imPrivateTypeNames)
        ) {
          out.push({
            code: E0115,
            span: it.span,
            message: `.jn 声明了未在 .jni 蓝图出现的对外 trait 实现 \`impl ${printType(it.target)} for ${label}\`（R05 §1 Q8 / 决策 Q1=A）`,
            fixRecipe: FIX_E0115,
          });
        } else if (isOutwardNominalTarget(it) && implDeclProvidesOpEq(it, allTraitsByKey, allTraitsByShort)) {
          out.push({
            code: E0115,
            span: it.span,
            message: `.jn 通过 trait \`${printType(it.target)}\` 对对外可见类型 \`${label}\` 提供了未在 .jni 蓝图声明的 \`@operator("==")\`（R05 §1 Q8 / P3）`,
            fixRecipe: FIX_E0115,
          });
        }
      }

      // Q8 析构钩子与 @operator("==") 检查：固有 impl 展开别名后宿主为对外可见类型时，fn drop 与 2 参 @operator("==")（不论是否写 pub/pkg）须在 .jni 声明
      let isInherentOnBpPubPkgType = false;
      let isInherentOnOutwardNominal = false;
      if (it.forType === null) {
        const resolvedHost = resolveImplTargetType(it, aliases.byKey, keyOf);
        if (resolvedHost.kind === "TypeName") {
          const hdk = resolvedHost.declKey;
          isInherentOnBpPubPkgType =
            (hdk !== undefined && bpPubPkgTypeKeys.has(hdk)) ||
            (hdk === undefined && resolvedHost.path.length === 1 && bpPubPkgTypeNames.has(resolvedHost.path[0]!));
        }
        isInherentOnOutwardNominal = isOutwardNominalTarget(it);
      }

      for (const m of it.members) {
        if (m.kind === "FnDecl") {
          if (isInherentOnBpPubPkgType && m.name === "drop" && !bpFns.has(`${key}.drop`)) {
            out.push({
              code: E0115,
              span: m.span,
              message: `.jn 对蓝图对外可见类型 \`${label}\` 声明了未在 .jni 蓝图出现的析构钩子 \`fn drop\`（R05 §1 Q8）`,
              fixRecipe: FIX_E0115,
            });
          } else if (isInherentOnOutwardNominal && hasOpEqAttr(m) && !bpFns.has(`${key}.${m.name}`)) {
            // 决策 Q5=A（核对补充 #6）：仅对固有 impl 检查；配对 trait impl 覆写 trait 默认体方法已在 .jni 声明 impl 块，不报 E0115
            out.push({
              code: E0115,
              span: m.span,
              message: `.jn 对对外可见类型 \`${label}\` 声明了未在 .jni 蓝图出现的 \`@operator("==")\` 方法 \`fn ${m.name}\`（R05 §1 Q8 / 决策 Q5=A）`,
              fixRecipe: FIX_E0115,
            });
          } else if ((m.vis === "pub" || m.vis === "pkg") && !bpFns.has(`${key}.${m.name}`)) {
            out.push({
              code: E0115,
              span: m.span,
              message: `.jn 声明了未在 .jni 蓝图出现的 \`${m.vis} fn ${label}.${m.name}\`（R05 §1）`,
              fixRecipe: FIX_E0115,
            });
          }
        } else if (m.kind === "ConstDecl") {
          if (bpConsts?.has(m.name)) {
            out.push({
              code: E0317,
              span: m.span,
              message: `.jn 不得重述 .jni 已声明的 \`${label}\` 关联常量 \`const ${m.name}\`（R05 §1，台账 D264）`,
              fixRecipe: FIX_E0317_PAIRED,
            });
          } else if (m.vis === "pub" || m.vis === "pkg") {
            out.push({
              code: E0115,
              span: m.span,
              message: `.jn 声明了未在 .jni 蓝图出现的 \`${m.vis} const ${label}.${m.name}\`（R05 §1）`,
              fixRecipe: FIX_E0115,
            });
          }
        }
      }
    } else if (
      (it.kind === "StructDecl" || it.kind === "EnumDecl" || it.kind === "ErrorDecl" || it.kind === "TraitDecl" || it.kind === "TypeAliasDecl" || it.kind === "ConstDecl" || it.kind === "StaticDecl") &&
      (it.vis === "pub" || it.vis === "pkg") &&
      !bpTopNames.has(it.name)
    ) {
      out.push({
        code: E0115,
        span: it.span,
        message: `.jn 声明了未在 .jni 蓝图出现的 \`${it.vis} ${it.name}\`（R05 §1）`,
        fixRecipe: FIX_E0115,
      });
    }
  }

  return { diagnostics: out, poisonedImFns, poisonedImImpls };
}

/** 兼容入口：仅返回配对一致性诊断数组（复用唯一实现 `checkBlueprintPairing`） */
export function blueprintSignatureMismatches(
  bp: ModuleFile,
  im: ModuleFile,
  allModules: readonly ModuleFile[] = [],
  opts: BlueprintPairingOptions = {},
): SigMismatch[] {
  return [...checkBlueprintPairing(bp, im, allModules, opts).diagnostics];
}

/**
 * 包模式（存在 `Tapestry.toml`）下无配对 `.jni` 的 `.jn` 文件导出检查（R05 §1 Q6=6A+6A-2，设计卡 FC-6）：
 * 禁止声明任何顶层或 `impl` 内的 `pub` / `pkg` 项及 `pub import`（私有项及私有结构体字段豁免）。
 */
export function unpairedModulePubItemDiags(im: ModuleFile): SigMismatch[] {
  const out: SigMismatch[] = [];
  for (const it of im.items as readonly TopDecl[]) {
    if (it.kind === "ImportDecl") {
      if (it.isPub) {
        const mp = it.path.join(".");
        const suffix = it.names !== null ? `.{${it.names.join(", ")}}` : "";
        out.push({
          code: E0115,
          span: it.span,
          message: `包模式下无配对 .jni 蓝图的 .jn 文件禁止声明 \`pub import ${mp}${suffix}\`（R05 §1 Q6）`,
          fixRecipe: FIX_E0115,
        });
      }
    } else if (it.kind === "FnDecl") {
      if (it.vis === "pub" || it.vis === "pkg") {
        out.push({
          code: E0115,
          span: it.span,
          message: `包模式下无配对 .jni 蓝图的 .jn 文件禁止声明 \`${it.vis} fn ${it.name}\`（入口脚本请写私有 \`fn main()\`，对外模块须配对 \`.jni\`；R05 §1 Q6）`,
          fixRecipe: FIX_E0115,
        });
      }
    } else if (it.kind === "ImplDecl") {
      const label = printType(it.forType ?? it.target);
      for (const m of it.members) {
        if (m.kind === "FnDecl" && (m.vis === "pub" || m.vis === "pkg")) {
          out.push({
            code: E0115,
            span: m.span,
            message: `包模式下无配对 .jni 蓝图的 .jn 文件禁止声明 \`${m.vis} fn ${label}.${m.name}\`（R05 §1 Q6）`,
            fixRecipe: FIX_E0115,
          });
        } else if (m.kind === "ConstDecl" && (m.vis === "pub" || m.vis === "pkg")) {
          out.push({
            code: E0115,
            span: m.span,
            message: `包模式下无配对 .jni 蓝图的 .jn 文件禁止声明 \`${m.vis} const ${label}.${m.name}\`（R05 §1 Q6）`,
            fixRecipe: FIX_E0115,
          });
        }
      }
    } else if (
      (it.kind === "StructDecl" || it.kind === "EnumDecl" || it.kind === "ErrorDecl" || it.kind === "TraitDecl" || it.kind === "TypeAliasDecl" || it.kind === "ConstDecl" || it.kind === "StaticDecl") &&
      (it.vis === "pub" || it.vis === "pkg")
    ) {
      out.push({
        code: E0115,
        span: it.span,
        message: `包模式下无配对 .jni 蓝图的 .jn 文件禁止声明 \`${it.vis} ${it.name}\`（R05 §1 Q6）`,
        fixRecipe: FIX_E0115,
      });
    }
  }
  return out;
}
