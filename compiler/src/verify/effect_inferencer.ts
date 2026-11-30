// ============================================================================
// effect_inferencer —— core/04 §5.1/§5.2 效果推导（S1.4 M3 后半）
//
// 六能力标签（Net/FileSystem/Env/Process/IO/Unsafe）+ Lock 与三域局部事实
// （AllocGC/AllocHandle/AccessDomainLocal）的全函数图推导：
//   - 局部事实：import c 别名的外部调用 → Unsafe；import std.X 别名调用按名
//     映射（net→Net, fs→FileSystem, env→Env, proc→Process, io→IO）；
//     new gc → AllocGC，new handle → AllocHandle，@tls static 访问 → AccessDomainLocal。
//   - 传播：调用边最小不动点；M-K5-06 —— 函数值/闭包构造点把被转换体的推导集
//     并入外函数；dyn 擦除点并入 impl 成员的域局部事实（能力标签走声明上界）。
//   - mask [Caps] 内的引入不计入函数推导集。
//   - E0204：包推导集超出 Tapestry.toml allow_effects 授予；
//   - E0506：impl 成员推导集超出 trait 声明包（P_t）的授予上界。
// ============================================================================

import { keyOf, moduleKeyOf, NON_CHILD_KEYS } from "../core/ast.ts";
import { declKeyOfDecl } from "../sema/type_names.ts";
import { AUTO_MARKER_TRAITS, BUILTIN_TRAITS } from "../sema/builtins.ts";
import { classifyTypeAliases, collectUserTraitSupertraits, expandTypeParamConstraints, type BoundAliasContext } from "../sema/bound_alias.ts";
import { stampPackage } from "../resolve/stamp_package.ts";
import { coreOf } from "../core/lower.ts";
import { operatorOf, traitMemberOf } from "../core/operator_attr.ts";
import type {
  Block,
  Expr,
  FnDecl,
  ImplDecl,
  ModuleFile,
  Stmt,
  TopDecl,
  TraitDecl,
  TypeExpr,
  TypeName,
  TypeParam,
} from "../core/ast.ts";
import type { SourceSpan } from "../frontend/span.ts";
import { packageOf, pkgDisplayName, type LoadedModule, type LoadedPackage, type PkgDiag } from "../module/package.ts";
import { BUILTIN_TYPE_SET_ALIASES } from "../sema/builtins.gen.ts";

export const E0204 = "E0204_EFFECT_GRANT_VIOLATION";
export const E0506 = "E0506_IMPL_EFFECT_EXCEEDS_TRAIT";

const FIX_E0204 = "包推导效果集超出 Tapestry.toml 的 allow_effects：收窄代码效果或在授予表中追加对应能力。";
const FIX_E0506 = "impl 方法推导效果集超出 trait 声明包的允许效果集：把带能力副作用的实现移出 impl，或扩大 trait 包的 allow_effects。";

/** 能力标签全集（E0204/E0506 只比较能力标签；域局部事实不参与授予比较） */
export const CAP_TAGS = new Set(["Net", "FileSystem", "Env", "Process", "IO", "Unsafe", "Lock"]);
const DOMAIN_TAGS = new Set(["AllocGC", "AllocHandle", "AccessDomainLocal"]);
const STD_TAGS = new Map<string, string>([
  ["net", "Net"],
  ["fs", "FileSystem"],
  ["env", "Env"],
  ["proc", "Process"],
  ["process", "Process"],
  ["io", "IO"],
]);

// ---------------------------------------------------------------------------
// 每模块的导入别名表与成员表
// ---------------------------------------------------------------------------

type Alias =
  | { readonly kind: "c" }
  | { readonly kind: "std"; readonly tag: string }
  | { readonly kind: "mod"; readonly module: LoadedModule }
  | { readonly kind: "member"; readonly module: LoadedModule; readonly name: string };

function aliasTable(pkg: LoadedPackage, m: LoadedModule): Map<string, Alias> {
  const out = new Map<string, Alias>();
  for (const e of pkg.edges.get(m) ?? []) {
    const imp = e.decl;
    if (e.stdTag !== null) {
      const tag = STD_TAGS.get(e.stdTag);
      if (tag !== undefined) {
        if (imp.names === null) {
          out.set(e.stdTag, { kind: "std", tag });
        } else {
          for (const n of imp.names) out.set(n, { kind: "std", tag });
        }
      }
      continue;
    }
    if (e.target === null) continue;
    if (imp.names === null) {
      const alias = imp.path[imp.path.length - 1];
      if (alias !== undefined) out.set(alias, { kind: "mod", module: e.target });
    } else {
      for (const n of imp.names) out.set(n, { kind: "member", module: e.target, name: n });
    }
  }
  return out;
}

function cAliasTable(pkg: LoadedPackage, m: LoadedModule): Set<string> {
  const out = new Set<string>();
  for (const it of coreOf(m.file).items) if (it.kind === "ImportCDecl") out.add(it.alias);
  return out;
}

// ---------------------------------------------------------------------------
// 函数节点收集
// ---------------------------------------------------------------------------

interface BoundCall {
  readonly tpName: string;
  readonly method: string;
  readonly span: SourceSpan;
}

interface FnNode {
  readonly decl: FnDecl;
  readonly ownerType: string | null;
  /** 所属 impl 实体（P-24：同头多 impl 按目标模式区分；trait 声明体/默认体为 null） */
  readonly implDecl: ImplDecl | null;
  readonly typeParams: readonly string[];
  /** 全部类型形参声明（含 impl 头部，S1.6 B3）：bound 查询不能只看 decl.typeParams */
  readonly typeParamDecls: readonly TypeParam[];
  /** impl 目标类型实参对应的形参名（`impl<T> W<T>` → ["T"]）；接收者实参按此位置映射 */
  readonly implArgNames: readonly (string | null)[];
  readonly module: LoadedModule;
  readonly package: string;
  readonly local: Set<string>; // 本函数自身引入的标签
  readonly sites: Map<string, SourceSpan>; // 标签 → 首个引入点
  readonly stdSites: Map<string, SourceSpan>; // std 别名引入的标签 → 引入点（dep 条目授予校验）
  readonly crossCallSites: Map<FnNode, SourceSpan>; // 跨包调用目标 → 调用点 span（跨包双重门禁 Gate 1）
  readonly full: FnNode[]; // 全量传播边（调用/fn 值/闭包）
  readonly domain: FnNode[]; // 域事实传播边（dyn 擦除）
  readonly boundCalls: BoundCall[]; // 01/🟠-2：参数化泛型约束方法调用 (tpName, method)
  readonly genericCalls: {
    readonly target: FnNode;
    readonly tpMapping: ReadonlyMap<string, InferredType>;
    readonly span: SourceSpan;
  }[];
}

type InferredType =
  | { readonly kind: "concrete"; readonly typeName: string; readonly args?: readonly (InferredType | null)[] }
  | { readonly kind: "seq"; readonly elem: InferredType | null } // [N]T / []T（S1.6 M1：下标接收者）
  | { readonly kind: "dyn"; readonly traitName: string }
  | { readonly kind: "typeParam"; readonly tpName: string };

function lastSeg(path: readonly string[]): string {
  return path[path.length - 1] ?? "";
}

function lastSegOfType(t: TypeExpr | null): string | null {
  if (t === null) return null;
  if (t.kind === "TypeRef" || t.kind === "TypeNullable") return lastSegOfType(t.inner);
  if (t.kind === "TypeName") return keyOf(t);
  return null;
}

function addSite(node: FnNode, tag: string, span: SourceSpan): void {
  node.local.add(tag);
  if (!node.sites.has(tag)) node.sites.set(tag, span);
}

function addFullEdge(node: FnNode, target: FnNode, span: SourceSpan): void {
  if (target === node) return;
  if (!node.full.includes(target)) node.full.push(target);
  if (target.package !== node.package && !node.crossCallSites.has(target)) {
    node.crossCallSites.set(target, span);
  }
}

interface ModCtx {
  readonly aliases: Map<string, Alias>;
  readonly cAliases: Set<string>;
  readonly fns: Map<string, FnNode>; // 本模块顶层 fn
  readonly methods: Map<string, FnNode[]>; // 本模块方法名 → 节点
  readonly allMethods: Map<string, FnNode[]>; // 全装载闭包方法名 → 节点并集（接收者类型不可解时兜底）
  readonly methodsByType: Map<string, FnNode[]>; // `${TypeName}.${method}` → 具体类型方法节点
  readonly traitImplMethods: Map<string, FnNode[]>; // `${TraitName}.${method}` → 全装载闭包内该 Trait 的实现方法节点
  readonly traitDecls: Map<string, { readonly decl: TraitDecl; readonly module: LoadedModule; readonly defaults: Map<string, FnNode> }>;
  readonly structFields: Map<string, Map<string, TypeExpr>>; // StructName → (fieldName → TypeExpr)
  readonly structTypeParams: Map<string, readonly string[]>; // StructName → 类型形参名
  readonly enumNames: Set<string>;
  readonly typeSets: Map<string, readonly string[]>;
  readonly typeAliases: Map<string, string>;
  readonly boundCtx: BoundAliasContext;
  readonly impls: { readonly decl: ImplDecl; readonly trait: string; readonly ownerType: string; readonly members: FnNode[] }[];
  readonly tls: Set<string>;
  readonly fnByName: Map<string, FnNode>; // 跨模块：member 别名解析
}

/** 方法的算符串：读法只有 `core/operator_attr.ts` 一处（台账 D192：impl 方法的算符属性随它实现的 trait 成员） */
function extractOperatorSymbol(decl: FnDecl, traitDecl: TraitDecl | null = null): string | null {
  return operatorOf(decl, traitMemberOf(traitDecl, decl));
}

/** 收集模块里的全部函数节点（顶层 fn + impl/trait 成员 + static 初始化伪节点） */
function collectNodes(pkg: LoadedPackage): {
  nodes: FnNode[];
  modCtx: Map<LoadedModule, ModCtx>;
} {
  const nodes: FnNode[] = [];
  const modCtx = new Map<LoadedModule, ModCtx>();
  const allMethods = new Map<string, FnNode[]>();
  const methodsByType = new Map<string, FnNode[]>();
  const traitImplMethods = new Map<string, FnNode[]>();
  const traitDecls = new Map<string, { readonly decl: TraitDecl; readonly module: LoadedModule; readonly defaults: Map<string, FnNode> }>();
  const structFields = new Map<string, Map<string, TypeExpr>>();
  const structTypeParams = new Map<string, readonly string[]>();
  const enumNames = new Set<string>();
  const typeSets = new Map<string, readonly string[]>(Object.entries(BUILTIN_TYPE_SET_ALIASES));
  const typeAliases = new Map<string, string>();
  // `@tls` 静态变量按声明身份记（跨包同名静态变量互不相染）
  const tlsNames = new Set<string>();
  // 类型、trait、别名的表按声明身份（声明所在模块 + 声明名，S2.1b-4 D56）建、按类型名节点上的 `declKey` 查：
  // 两个模块各有同名 `struct` 时不再互相覆盖字段表、类型形参表（此前后者覆盖前者，接收者类型推错、候选 impl 漏掉、E0204 少报）
  for (const m of pkg.modules) {
    const modKey = moduleKeyOf(coreOf(m.file));
    const dk = (name: string): string => declKeyOfDecl(modKey, name);
    for (const it of coreOf(m.file).items) {
      if (it.kind === "StaticDecl" && it.attrs.some((a) => a.name === "tls")) tlsNames.add(dk(it.name));
      if (it.kind === "StructDecl") {
        structTypeParams.set(dk(it.name), it.typeParams.filter((tp) => !tp.isConst).map((tp) => tp.name));
        const fmap = structFields.get(dk(it.name)) ?? new Map<string, TypeExpr>();
        for (const mem of it.members) {
          if (mem.kind === "FieldDecl") fmap.set(mem.name, mem.type);
        }
        structFields.set(dk(it.name), fmap);
      }
      if (it.kind === "EnumDecl" || it.kind === "ErrorDecl") {
        enumNames.add(dk(it.name));
      }
      if (it.kind === "TypeAliasDecl") {
        if (it.targets.length > 1) {
          const cands: string[] = [];
          for (const ut of it.targets) {
            if (ut.kind === "TypeName") {
              const nm = keyOf(ut);
              const sub = typeSets.get(nm);
              if (sub !== undefined) cands.push(...sub);
              else cands.push(nm);
            }
          }
          typeSets.set(dk(it.name), [...new Set(cands)]);
        } else if (it.targets[0]?.kind === "TypeName") {
          const nm = keyOf(it.targets[0]);
          const sub = typeSets.get(nm);
          if (sub !== undefined) typeSets.set(dk(it.name), sub);
          else typeAliases.set(dk(it.name), nm);
        }
      }
    }
  }
  const pushMap = (map: Map<string, FnNode[]>, key: string, n: FnNode): void => {
    const arr = map.get(key) ?? [];
    if (!arr.includes(n)) arr.push(n);
    map.set(key, arr);
  };
  // 台账 D192：impl 方法的算符属性随 trait 声明——先按 trait 声明键收一遍，impl 可能出现在 trait 之前
  const traitDeclByKey = new Map<string, TraitDecl>();
  const rawAliasByKey = new Map<string, import("../core/ast.ts").TypeAliasDecl>();
  for (const m of pkg.modules) {
    const mk0 = moduleKeyOf(coreOf(m.file));
    for (const it of coreOf(m.file).items) {
      if (it.kind === "TraitDecl") traitDeclByKey.set(declKeyOfDecl(mk0, it.name), it);
      if (it.kind === "TypeAliasDecl") rawAliasByKey.set(declKeyOfDecl(mk0, it.name), it);
    }
  }
  const isEffTraitKey = (k: string): boolean => traitDeclByKey.has(k) || BUILTIN_TRAITS.has(k) || AUTO_MARKER_TRAITS.has(k);
  const effUserSupers = collectUserTraitSupertraits(traitDeclByKey);
  const effClassified = classifyTypeAliases({
    rawAliases: rawAliasByKey,
    isTraitKey: isEffTraitKey,
    userTraitSupertraits: effUserSupers,
    keyOfTypeName: keyOf,
  });
  const boundCtx: BoundAliasContext = {
    typeSets: effClassified.typeSets,
    boundAliases: effClassified.boundAliases,
    valueAliases: effClassified.valueAliases,
    isTraitKey: isEffTraitKey,
    userTraitSupertraits: effUserSupers,
    keyOfTypeName: keyOf,
  };
  for (const m of pkg.modules) {
    const ctx: ModCtx = {
      aliases: aliasTable(pkg, m),
      cAliases: cAliasTable(pkg, m),
      fns: new Map(),
      methods: new Map(),
      allMethods,
      methodsByType,
      traitImplMethods,
      traitDecls,
      structFields,
      structTypeParams,
      enumNames,
      typeSets,
      typeAliases,
      boundCtx,
      impls: [],
      tls: tlsNames,
      fnByName: new Map(),
    };
    const subMod = m.module.startsWith("std.") ? (m.module.split(".")[1] ?? "") : "";
    const stdIntrinsicCap = STD_TAGS.get(subMod);
    const mk = (
      decl: FnDecl,
      ownerType: string | null,
      extraTps: readonly string[],
      extraDecls: readonly TypeParam[] = [],
      implArgNames: readonly (string | null)[] = [],
      implDecl: ImplDecl | null = null,
    ): FnNode => {
      const n: FnNode = {
        decl,
        ownerType,
        implDecl,
        typeParams: [...extraTps, ...decl.typeParams.filter((tp) => !tp.isConst).map((tp) => tp.name)],
        typeParamDecls: [...extraDecls, ...decl.typeParams],
        implArgNames,
        module: m,
        package: packageOf(m),
        local: new Set(),
        sites: new Map(),
        stdSites: new Map(),
        crossCallSites: new Map(),
        full: [],
        domain: [],
        boundCalls: [],
        genericCalls: [],
      };
      if (stdIntrinsicCap !== undefined) {
        n.local.add(stdIntrinsicCap);
        n.sites.set(stdIntrinsicCap, decl.span);
      }
      nodes.push(n);
      return n;
    };
    const modKey2 = moduleKeyOf(coreOf(m.file));
    const dk2 = (name: string): string => declKeyOfDecl(modKey2, name);
    for (const it of coreOf(m.file).items) {
      if (it.kind === "FnDecl") {
        const n = mk(it, null, []);
        ctx.fns.set(it.name, n);
        ctx.fnByName.set(it.name, n);
      } else if (it.kind === "ImplDecl") {
        const isTraitImpl = it.forType !== null;
        const trait = isTraitImpl ? keyOf(it.target) : "";
        const ownerType = isTraitImpl ? (lastSegOfType(it.forType) ?? "") : keyOf(it.target);
        const implTps = it.typeParams.filter((tp) => !tp.isConst).map((tp) => tp.name);
        const implArgNames = implTargetArgNames(isTraitImpl ? it.forType : it.target);
        const members: FnNode[] = [];
        for (const mem of it.members) {
          if (mem.kind !== "FnDecl") continue;
          const n = mk(mem, ownerType || null, implTps, it.typeParams.filter((tp) => !tp.isConst), implArgNames, it);
          members.push(n);
          pushMap(ctx.methods, mem.name, n);
          const opSym = extractOperatorSymbol(mem, isTraitImpl ? (traitDeclByKey.get(trait) ?? null) : null);
          if (ownerType !== "") {
            pushMap(methodsByType, `${ownerType}.${mem.name}`, n);
            if (opSym !== null) pushMap(methodsByType, `${ownerType}.${opSym}`, n);
          }
          if (trait !== "") {
            pushMap(traitImplMethods, `${trait}.${mem.name}`, n);
            if (opSym !== null) pushMap(traitImplMethods, `${trait}.${opSym}`, n);
          }
        }
        ctx.impls.push({ decl: it, trait, ownerType, members });
      } else if (it.kind === "TraitDecl") {
        const traitTps = it.typeParams.filter((tp) => !tp.isConst).map((tp) => tp.name);
        const defaults = new Map<string, FnNode>();
        for (const mem of it.members) {
          if (mem.kind !== "FnDecl") continue;
          const n = mk(mem, dk2(it.name), traitTps, it.typeParams.filter((tp) => !tp.isConst));
          pushMap(ctx.methods, mem.name, n);
          const opSym = extractOperatorSymbol(mem);
          if (mem.body !== null) {
            defaults.set(mem.name, n);
            pushMap(traitImplMethods, `${dk2(it.name)}.${mem.name}`, n);
            if (opSym !== null) {
              defaults.set(opSym, n);
              pushMap(traitImplMethods, `${dk2(it.name)}.${opSym}`, n);
            }
          }
        }
        traitDecls.set(dk2(it.name), { decl: it, module: m, defaults });
      }
    }
    modCtx.set(m, ctx);
  }
  // 将 Trait 默认方法补齐到未覆写该方法的具体 impl 类型上
  for (const ctx of modCtx.values()) {
    for (const impl of ctx.impls) {
      if (impl.trait === "" || impl.ownerType === "") continue;
      const tInfo = traitDecls.get(impl.trait);
      if (tInfo === undefined) continue;
      for (const [mName, defNode] of tInfo.defaults) {
        const key = `${impl.ownerType}.${mName}`;
        if (!methodsByType.has(key)) {
          pushMap(methodsByType, key, defNode);
        }
      }
    }
  }
  // 全装载闭包方法并集（接收者静态型不可解时保守兜底）
  for (const ctx of modCtx.values()) {
    for (const [name, arr] of ctx.methods) {
      for (const n of arr) pushMap(allMethods, name, n);
    }
  }
  // 跨模块 member 索引——含门面 pub import 重导出链（import lib.{x} → lib 无 x → 沿门面 pub import …{x} 找）
  for (const n of nodes) {
    const ctx = modCtx.get(n.module)!;
    for (const [name, a] of ctx.aliases) {
      if (a.kind === "member") {
        const target = memberOf(pkg, modCtx, a.module, a.name, 0);
        if (target !== undefined) ctx.fnByName.set(name, target);
      }
    }
  }
  return { nodes, modCtx };
}

function typeNameOf(t: { readonly kind: string; readonly path?: readonly string[] }): string {
  return t.kind === "TypeName" && t.path !== undefined ? t.path.join(".") : "";
}

/** 成员解析：模块自有 fn → 门面 pub import 重导出链 */
function memberOf(
  pkg: LoadedPackage,
  modCtx: Map<LoadedModule, ModCtx>,
  m: LoadedModule,
  name: string,
  depth: number,
): FnNode | undefined {
  if (depth > 8) return undefined;
  const tctx = modCtx.get(m);
  const own = tctx?.fnByName.get(name) ?? tctx?.fns.get(name);
  if (own !== undefined) return own;
  for (const e of pkg.edges.get(m) ?? []) {
    if (e.decl.isPub && e.target !== null && (e.decl.names ?? []).includes(name)) {
      const hit = memberOf(pkg, modCtx, e.target, name, depth + 1);
      if (hit !== undefined) return hit;
    }
  }
  return undefined;
}

// ---------------------------------------------------------------------------
// 轻量局部类型环境（M1 / 01/🟠-1 / 01/🟠-2：消除字段读取误报，按接收者类型精确分派方法边）
// ---------------------------------------------------------------------------

type TypeEnv = Map<string, InferredType>;

function typeExprToInferred(t: TypeExpr | null, typeParams: ReadonlySet<string>): InferredType | null {
  if (t === null) return null;
  if (t.kind === "TypeRef" || t.kind === "TypeNullable") return typeExprToInferred(t.inner, typeParams);
  if (t.kind === "TypeDyn") return { kind: "dyn", traitName: keyOf(t.target) };
  if (t.kind === "TypeArray" || t.kind === "TypeSlice") return { kind: "seq", elem: typeExprToInferred(t.elem, typeParams) };
  if (t.kind === "TypeName") {
    const name = keyOf(t);
    if (typeParams.has(name)) return { kind: "typeParam", tpName: name };
    const segArgs = t.segArgs[t.segArgs.length - 1] ?? [];
    if (segArgs.length === 0) return { kind: "concrete", typeName: name };
    return { kind: "concrete", typeName: name, args: segArgs.map((a) => typeExprToInferred(a, typeParams)) };
  }
  return null;
}

/** impl 目标类型的实参形参名：`impl<T: A> W<T>` → ["T"]。 */
function implTargetArgNames(target: TypeExpr | null | undefined): readonly (string | null)[] {
  if (target?.kind !== "TypeName") return [];
  return (target.segArgs[target.segArgs.length - 1] ?? []).map((a) => lastSegOfType(a));
}

function substInferred(t: InferredType | null, map: ReadonlyMap<string, InferredType>): InferredType | null {
  if (t === null) return null;
  if (t.kind === "typeParam") return map.get(t.tpName) ?? t;
  if (t.kind === "seq") return { kind: "seq", elem: substInferred(t.elem, map) };
  if (t.kind === "concrete" && t.args !== undefined) {
    return { ...t, args: t.args.map((a) => substInferred(a, map)) };
  }
  return t;
}

/** 代换后仍含调用方不认识的类型形参：推不准，交给同名全集兜底（宁可保守，不漏传）。 */
function closedOver(t: InferredType | null, typeParams: ReadonlySet<string>): InferredType | null {
  if (t === null) return null;
  if (t.kind === "typeParam") return typeParams.has(t.tpName) ? t : null;
  return t;
}

// P-24 IT-2：同头多 impl 的目标模式匹配——推导侧只收敛、不扩大候选；
// 接收者不可解的位一律保守放行（效果边宁多勿缺）。

function inferKey(t: InferredType | null): string {
  if (t === null) return "?";
  switch (t.kind) {
    case "concrete": return t.args === undefined ? t.typeName : `${t.typeName}<${t.args.map(inferKey).join(",")}>`;
    case "seq": return `seq<${inferKey(t.elem)}>`;
    case "dyn": return `dyn ${t.traitName}`;
    case "typeParam": return `?${t.tpName}`;
  }
}

function matchTargetArg(
  pat: TypeExpr,
  arg: InferredType | null,
  tps: ReadonlySet<string>,
  bound: Map<string, string>,
): boolean {
  if (arg === null || arg.kind === "typeParam") return true;
  if (pat.kind === "TypeName" && pat.path.length === 1 && (pat.segArgs[0]?.length ?? 0) === 0 && tps.has(pat.path[0])) {
    const key = inferKey(arg);
    const prev = bound.get(pat.path[0]);
    if (prev === undefined) {
      bound.set(pat.path[0], key);
      return true;
    }
    return prev === key; // 非线性位：同一形参各处须相等
  }
  if (pat.kind === "TypeName") {
    if (arg.kind !== "concrete") return arg.kind === "seq" ? false : true;
    if (keyOf(pat) !== arg.typeName) return false;
    const pArgs = pat.segArgs[pat.segArgs.length - 1] ?? [];
    const rArgs = arg.args ?? [];
    if (rArgs.length === 0) return true;
    if (pArgs.length !== rArgs.length) return true;
    return pArgs.every((pa, i) => matchTargetArg(pa, rArgs[i] ?? null, tps, bound));
  }
  if (pat.kind === "TypeArray" || pat.kind === "TypeSlice") {
    if (arg.kind === "seq") return matchTargetArg(pat.elem, arg.elem, tps, bound);
    return true;
  }
  if (pat.kind === "TypeNullable" || pat.kind === "TypeRef") {
    return matchTargetArg(pat.inner, arg, tps, bound);
  }
  return true; // TypeConstArg/元组/fn/dyn 等：推不出即保守
}

function matchImplTarget(target: TypeExpr, tps: ReadonlySet<string>, recv: InferredType): boolean {
  const bound = new Map<string, string>();
  if (target.kind === "TypeName") {
    if (recv.kind !== "concrete") return recv.kind !== "seq";
    if (keyOf(target) !== recv.typeName) return false;
    const pArgs = target.segArgs[target.segArgs.length - 1] ?? [];
    const rArgs = recv.args ?? [];
    if (rArgs.length === 0 || pArgs.length !== rArgs.length) return true;
    return pArgs.every((pa, i) => matchTargetArg(pa, rArgs[i] ?? null, tps, bound));
  }
  if ((target.kind === "TypeArray" || target.kind === "TypeSlice") && recv.kind === "seq") {
    return matchTargetArg(target.elem, recv.elem, tps, bound);
  }
  return true;
}

function implTpNames(d: ImplDecl): Set<string> {
  return new Set(d.typeParams.filter((tp) => !tp.isConst).map((tp) => tp.name));
}

/** 候选方法按接收者实例收窄到匹配目标模式的 impl 实体；收窄为空则回退全候选（绝不丢边）。 */
function selectImplNodes(
  cands: readonly FnNode[],
  recv: InferredType | null,
  all: ReadonlyMap<LoadedModule, ModCtx>,
): readonly FnNode[] {
  if (recv === null || cands.length <= 1) return cands;
  const matched = cands.filter((n) => {
    const d = n.implDecl;
    if (d !== null) return matchImplTarget(d.forType ?? d.target, implTpNames(d), recv);
    if (n.ownerType === null) return true;
    // trait 声明体/默认体：存在任一 impl<...> ownerTrait for <匹配 recv> 才保留
    for (const c of all.values()) {
      for (const im of c.impls) {
        if (im.trait !== n.ownerType) continue;
        if (matchImplTarget(im.decl.forType ?? im.decl.target, implTpNames(im.decl), recv)) return true;
      }
    }
    return false;
  });
  return matched.length > 0 ? matched : cands;
}

/** 形参类型与实参推导类型结构匹配，收集类型形参映射（S1.6 B3）。 */
function unifyParam(
  pt: TypeExpr | null,
  arg: InferredType | null,
  tps: readonly string[],
  out: Map<string, InferredType>,
): void {
  if (pt === null || arg === null) return;
  if (pt.kind === "TypeRef" || pt.kind === "TypeNullable") {
    unifyParam(pt.inner, arg, tps, out);
    return;
  }
  if (pt.kind === "TypeArray" || pt.kind === "TypeSlice") {
    if (arg.kind === "seq") unifyParam(pt.elem, arg.elem, tps, out);
    else if (arg.kind === "concrete" && arg.args?.length === 1) unifyParam(pt.elem, arg.args[0] ?? null, tps, out);
    return;
  }
  if (pt.kind !== "TypeName") return;
  const name = keyOf(pt);
  if (tps.includes(name)) {
    if (!out.has(name)) out.set(name, arg);
    return;
  }
  if (arg.kind === "concrete" && arg.args !== undefined) {
    const pa = pt.segArgs[pt.segArgs.length - 1] ?? [];
    pa.forEach((x, i) => unifyParam(x, arg.args?.[i] ?? null, tps, out));
  }
}

/** 调用 target 时的类型形参映射：接收者实参 + 实参结构匹配。 */
function callMapping(
  target: FnNode,
  recv: InferredType | null,
  args: readonly { readonly value: Expr }[],
  ctx: ModCtx,
  all: Map<LoadedModule, ModCtx>,
  pkg: LoadedPackage,
  env: TypeEnv,
  typeParams: ReadonlySet<string>,
): Map<string, InferredType> {
  const m = new Map<string, InferredType>();
  if (recv?.kind === "concrete" && recv.args !== undefined) {
    target.implArgNames.forEach((tp, i) => {
      const a = recv.args?.[i] ?? null;
      if (tp !== null && a !== null && target.typeParams.includes(tp)) m.set(tp, a);
    });
  }
  const params = target.decl.params.filter((p) => !p.isSelf);
  for (let i = 0; i < params.length && i < args.length; i++) {
    unifyParam(params[i]?.type ?? null, inferExprType(args[i]!.value, ctx, all, pkg, env, typeParams), target.typeParams, m);
  }
  return m;
}

/** 调用结果类型：按 target 自身形参解释声明，再代入映射。 */
function callResult(
  target: FnNode,
  recv: InferredType | null,
  args: readonly { readonly value: Expr }[],
  ctx: ModCtx,
  all: Map<LoadedModule, ModCtx>,
  pkg: LoadedPackage,
  env: TypeEnv,
  typeParams: ReadonlySet<string>,
): InferredType | null {
  const raw = typeExprToInferred(target.decl.ret?.type ?? null, new Set(target.typeParams));
  if (raw === null) return null;
  if (target.typeParams.length === 0) return raw;
  return closedOver(substInferred(raw, callMapping(target, recv, args, ctx, all, pkg, env, typeParams)), typeParams);
}

function inferExprType(
  e: Expr | null,
  ctx: ModCtx,
  all: Map<LoadedModule, ModCtx>,
  pkg: LoadedPackage,
  env: TypeEnv,
  typeParams: ReadonlySet<string>,
): InferredType | null {
  if (e === null) return null;
  switch (e.kind) {
    case "IdentExpr":
      return env.get(e.name) ?? null;
    case "SelfExpr":
      return env.get("self") ?? null;
    case "OwnExpr":
    case "PropagateExpr":
    case "CatchExpr":
    case "OldExpr":
      return inferExprType(e.inner, ctx, all, pkg, env, typeParams);
    case "NewExpr":
      return inferExprType(e.operand, ctx, all, pkg, env, typeParams);
    case "ConstructExpr": {
      if (e.head.kind === "ScalarHead") return { kind: "concrete", typeName: e.head.name };
      if (e.head.kind === "RecordHead") {
        const ht = e.head.type;
        const p = ht.path;
        // 变体记录头 `E.V { … }`：宿主枚举是写过身份的类型（`declKey`），内建枚举没有身份、取倒数第二段
        const hostKey = p.length >= 2 ? (ht.declKey !== undefined && ht.declSegs !== undefined && ht.declSegs < p.length ? ht.declKey : p[p.length - 2]!) : null;
        if (hostKey !== null && ctx.enumNames.has(hostKey)) {
          return { kind: "concrete", typeName: hostKey };
        }
        return typeExprToInferred(ht, typeParams) ?? { kind: "concrete", typeName: keyOf(ht) };
      }
      return null;
    }
    case "IndexExpr": {
      // S1.6 M1：下标接收者按元素类型分派，不退回同名全集
      const bt = inferExprType(e.target, ctx, all, pkg, env, typeParams);
      if (bt?.kind === "seq") return bt.elem;
      if (bt?.kind === "concrete") {
        const op = selectImplNodes(ctx.methodsByType.get(`${bt.typeName}.[]`) ?? [], bt, all)[0];
        if (op !== undefined) return callResult(op, bt, [], ctx, all, pkg, env, typeParams);
        if (bt.args?.length === 1) return bt.args[0] ?? null;
      }
      return null;
    }
    case "FieldExpr": {
      if (e.target.kind === "IdentExpr" && !env.has(e.target.name) && ctx.enumNames.has(e.target.name)) {
        return { kind: "concrete", typeName: e.target.name };
      }
      const bt = inferExprType(e.target, ctx, all, pkg, env, typeParams);
      if (bt?.kind === "concrete") {
        const ft = ctx.structFields.get(bt.typeName)?.get(e.name) ?? null;
        // S1.6 B3：泛型字段按接收者实参代换；实参未知时不把 T 当成具名类型
        const tps = ctx.structTypeParams.get(bt.typeName) ?? [];
        const raw = typeExprToInferred(ft, new Set([...typeParams, ...tps]));
        const map = new Map<string, InferredType>();
        tps.forEach((tp, i) => {
          const a = bt.args?.[i] ?? null;
          if (a !== null) map.set(tp, a);
        });
        return closedOver(substInferred(raw, map), typeParams);
      }
      return null;
    }
    case "CallExpr": {
      const cal = e.callee;
      if (cal.kind === "IdentExpr") {
        const target = ctx.fnByName.get(cal.name);
        return target === undefined ? null : callResult(target, null, e.args, ctx, all, pkg, env, typeParams);
      }
      if (cal.kind === "FieldExpr") {
        if (cal.target.kind === "IdentExpr" && !env.has(cal.target.name)) {
          const head = cal.target.name;
          if (ctx.enumNames.has(head)) return { kind: "concrete", typeName: head };
          const a = ctx.aliases.get(head);
          if (a?.kind === "mod") {
            const target = memberOf(pkg, all, a.module, cal.name, 0);
            return target === undefined ? null : callResult(target, null, e.args, ctx, all, pkg, env, typeParams);
          }
          const assocRecv: InferredType = {
            kind: "concrete",
            typeName: head,
            args: [],
          };
          const assoc = selectImplNodes(ctx.methodsByType.get(`${head}.${cal.name}`) ?? [], assocRecv, all)[0];
          if (assoc !== undefined) {
            const rt = callResult(assoc, null, e.args, ctx, all, pkg, env, typeParams);
            if (rt?.kind === "concrete" && rt.typeName === "Self") return { kind: "concrete", typeName: head };
            return rt;
          }
        }
        const recvTy = inferExprType(cal.target, ctx, all, pkg, env, typeParams);
        if (recvTy?.kind === "concrete") {
          const m = selectImplNodes(ctx.methodsByType.get(`${recvTy.typeName}.${cal.name}`) ?? [], recvTy, all)[0];
          if (m !== undefined) {
            const rt = callResult(m, recvTy, e.args, ctx, all, pkg, env, typeParams);
            if (rt?.kind === "concrete" && rt.typeName === "Self") return recvTy;
            return rt;
          }
        }
      }
      return null;
    }
    default:
      return null;
  }
}

// ---------------------------------------------------------------------------
// 体扫描：局部事实 + 边
// ---------------------------------------------------------------------------

function recordGenericCall(
  node: FnNode,
  target: FnNode,
  args: readonly { readonly value: Expr }[],
  span: SourceSpan,
  ctx: ModCtx,
  all: Map<LoadedModule, ModCtx>,
  pkg: LoadedPackage,
  env: TypeEnv,
  typeParams: ReadonlySet<string>,
  recv: InferredType | null = null,
): void {
  if (target.typeParams.length === 0) return;
  const raw = callMapping(target, recv, args, ctx, all, pkg, env, typeParams);
  const tpMapping = new Map<string, InferredType>();
  for (const [tp, ty] of raw) {
    tpMapping.set(
      tp,
      ty.kind === "concrete" && ctx.typeAliases.has(ty.typeName)
        ? { kind: "concrete", typeName: ctx.typeAliases.get(ty.typeName)! }
        : ty,
    );
  }
  node.genericCalls.push({ target, tpMapping, span });
}

function recordOpOrMethodOnRecv(
  node: FnNode,
  ctx: ModCtx,
  all: ReadonlyMap<LoadedModule, ModCtx>,
  recvTy: InferredType | null,
  methodOrOp: string,
  span: SourceSpan,
): void {
  if (recvTy === null) return;
  if (recvTy.kind === "concrete") {
    const resolvedName = ctx.typeAliases.get(recvTy.typeName) ?? recvTy.typeName;
    const cands = ctx.methodsByType.get(`${resolvedName}.${methodOrOp}`) ?? [];
    const recvForMatch = resolvedName !== recvTy.typeName ? { ...recvTy, typeName: resolvedName } : recvTy;
    for (const target of selectImplNodes(cands, recvForMatch, all)) {
      addFullEdge(node, target, span);
    }
  } else if (recvTy.kind === "typeParam") {
    if (!node.boundCalls.some((b) => b.tpName === recvTy.tpName && b.method === methodOrOp)) {
      node.boundCalls.push({ tpName: recvTy.tpName, method: methodOrOp, span });
    }
  }
}

function candidatesOfTypeParam(tpDecl: TypeParam | undefined, ctx: ModCtx): string[] {
  if (tpDecl === undefined) return [];
  const exp = expandTypeParamConstraints(tpDecl, ctx.boundCtx);
  if (exp.rawUnionTypes === null) return [];
  const out: string[] = [];
  for (const t of exp.rawUnionTypes) {
    if (t.kind === "TypeName") {
      const nm = keyOf(t);
      out.push(ctx.typeAliases.get(nm) ?? nm);
    }
  }
  return [...new Set(out)];
}

function addDynCallEffects(
  traitName: string,
  span: SourceSpan,
  ctx: ModCtx,
  pkg: LoadedPackage,
  site: (tag: string, span: SourceSpan) => void,
): void {
  // 01/🟠-1（next/01 §1.4.3、core/04 §5.1；用户 2026-11-02 裁定）：虚调用恒取上限集——
  // Trait 定义包自身 [package] allow_effects。不看装载闭包内有哪些实现，结论不随构建入口变化。
  const tInfo = ctx.traitDecls.get(traitName);
  if (tInfo === undefined) return;
  const tGrant = pkg.grants.get(packageOf(tInfo.module)) ?? new Set<string>();
  for (const cap of tGrant) {
    if (CAP_TAGS.has(cap)) site(cap, span);
  }
}

function scanExpr(
  node: FnNode,
  ctx: ModCtx,
  all: Map<LoadedModule, ModCtx>,
  pkg: LoadedPackage,
  x: Expr | null,
  masked: ReadonlySet<string>,
  env: TypeEnv,
  typeParams: ReadonlySet<string>,
): void {
  if (x === null) return;
  const site = (tag: string, span: SourceSpan): void => {
    if (masked.has(tag)) return;
    addSite(node, tag, span);
  };
  const siteC = (alias: string, span: SourceSpan): void => {
    site("Unsafe", span);
    const entry = pkg.ffiByPkg?.get(node.package)?.get(alias);
    if (entry !== undefined) {
      for (const eff of entry.effects) {
        if (eff === "Unsafe") {
          site("Unsafe", span);
        } else if (eff === "Alloc") {
          addSite(node, "AllocHandle", span);
        } else {
          // P-12 §3.2：[ffi].<alias>.effects 声明的非 Unsafe 能力标签不受 mask [Unsafe] 消解
          addSite(node, eff, span);
        }
      }
    }
  };
  switch (x.kind) {
    case "CallExpr": {
      const cal = x.callee;
      if (cal.kind === "IdentExpr") {
        const target = ctx.fnByName.get(cal.name);
        if (target !== undefined) {
          addFullEdge(node, target, x.span);
          recordGenericCall(node, target, x.args, x.span, ctx, all, pkg, env, typeParams);
        }
        const a = ctx.aliases.get(cal.name);
        if (a !== undefined && a.kind === "std") {
          site(a.tag, x.span);
          if (!node.stdSites.has(a.tag)) node.stdSites.set(a.tag, x.span);
        }
        // 被调位置不是函数值转换：边与实例化映射已在上面记录，这里只补 @tls 访问事实
        if (cal.declKey !== undefined && ctx.tls.has(cal.declKey)) site("AccessDomainLocal", x.span);
      } else if (cal.kind === "FieldExpr") {
        const root = rootIdent(cal.target);
        if (root !== null && ctx.cAliases.has(root)) {
          siteC(root, x.span);
        } else if (root !== null && ctx.aliases.has(root)) {
          const a = ctx.aliases.get(root)!;
          if (a.kind === "std") {
            site(a.tag, x.span); // std 标签计入调用方包推导集（F7 验收 B2 口径：dep 事实并入调用方）
            if (!node.stdSites.has(a.tag)) node.stdSites.set(a.tag, x.span); // 另按 std dep 条目授予面核对
          } else if (a.kind === "mod") {
            const target = memberOf(pkg, all, a.module, cal.name, 0);
            if (target !== undefined) {
              addFullEdge(node, target, x.span);
              recordGenericCall(node, target, x.args, x.span, ctx, all, pkg, env, typeParams);
            }
          }
        } else if (cal.target.kind === "IdentExpr" && !env.has(cal.target.name)) {
          // 类型名关联函数调用：`T.f(...)` 或 `Concrete.f(...)`
          const head = ctx.typeAliases.get(cal.target.name) ?? cal.target.name;
          if (typeParams.has(head)) {
            if (!node.boundCalls.some((b) => b.tpName === head && b.method === cal.name)) {
              node.boundCalls.push({ tpName: head, method: cal.name, span: x.span });
            }
          } else {
            const assocRecv: InferredType = {
              kind: "concrete",
              typeName: head,
              args: [],
            };
            for (const t of selectImplNodes(ctx.methodsByType.get(`${head}.${cal.name}`) ?? [], assocRecv, all)) {
              addFullEdge(node, t, x.span);
              recordGenericCall(node, t, x.args, x.span, ctx, all, pkg, env, typeParams);
            }
          }
        } else {
          // 实例方法调用：按接收者静态类型精确分派（M1 / 01/🟠-1 / 01/🟠-2）
          const recvTy = inferExprType(cal.target, ctx, all, pkg, env, typeParams);
          if (recvTy !== null) {
            if (recvTy.kind === "concrete") {
              const resolvedName = ctx.typeAliases.get(recvTy.typeName) ?? recvTy.typeName;
              const recvForMatch = resolvedName !== recvTy.typeName ? { ...recvTy, typeName: resolvedName } : recvTy;
              for (const target of selectImplNodes(ctx.methodsByType.get(`${resolvedName}.${cal.name}`) ?? [], recvForMatch, all)) {
                addFullEdge(node, target, x.span);
                recordGenericCall(node, target, x.args, x.span, ctx, all, pkg, env, typeParams, recvTy);
              }
            } else if (recvTy.kind === "dyn") {
              addDynCallEffects(recvTy.traitName, x.span, ctx, pkg, site);
            } else if (recvTy.kind === "typeParam") {
              if (!node.boundCalls.some((b) => b.tpName === recvTy.tpName && b.method === cal.name)) {
                node.boundCalls.push({ tpName: recvTy.tpName, method: cal.name, span: x.span });
              }
            }
          } else {
            // 接收者静态类型不可解时兜底：同名方法全集（含其参数化依赖，映射未知时按保守分支展开）
            for (const target of ctx.allMethods.get(cal.name) ?? []) {
              addFullEdge(node, target, x.span);
              if (target.typeParams.length > 0) node.genericCalls.push({ target, tpMapping: new Map(), span: x.span });
            }
          }
        }
        scanExpr(node, ctx, all, pkg, cal.target, masked, env, typeParams);
      } else {
        scanExpr(node, ctx, all, pkg, cal, masked, env, typeParams);
      }
      for (const a of x.args) scanExpr(node, ctx, all, pkg, a.value, masked, env, typeParams);
      return;
    }
    case "UnaryExpr": {
      if (x.op === "-" || x.op === "~") {
        const ot = inferExprType(x.operand, ctx, all, pkg, env, typeParams);
        recordOpOrMethodOnRecv(node, ctx, all, ot, x.op, x.span);
      }
      scanExpr(node, ctx, all, pkg, x.operand, masked, env, typeParams);
      return;
    }
    case "BinaryExpr": {
      const lt = inferExprType(x.left, ctx, all, pkg, env, typeParams);
      const opSym = x.op === "!=" ? "==" : x.op;
      recordOpOrMethodOnRecv(node, ctx, all, lt, opSym, x.span);
      scanExpr(node, ctx, all, pkg, x.left, masked, env, typeParams);
      scanExpr(node, ctx, all, pkg, x.right, masked, env, typeParams);
      return;
    }
    case "IndexExpr": {
      const bt = inferExprType(x.target, ctx, all, pkg, env, typeParams);
      recordOpOrMethodOnRecv(node, ctx, all, bt, "[]", x.span);
      scanExpr(node, ctx, all, pkg, x.target, masked, env, typeParams);
      scanExpr(node, ctx, all, pkg, x.index, masked, env, typeParams);
      return;
    }
    case "FieldExpr": {
      // 值位置的限定名（M-K5-06）：import c 别名成员 → Unsafe + [ffi].effects；模块别名成员 / 类型关联函数 → fn 值转换边。
      // 实例字段读取（如 `c.name`）不再错误并入同名方法（修复 M1）。
      const root = rootIdent(x.target);
      if (root !== null && ctx.cAliases.has(root)) {
        siteC(root, x.span);
      } else if (root !== null && ctx.aliases.has(root)) {
        const a = ctx.aliases.get(root)!;
        if (a.kind === "std") {
          site(a.tag, x.span); // 值位 std 成员同样计入推导集 + stdSites 授予面
          if (!node.stdSites.has(a.tag)) node.stdSites.set(a.tag, x.span);
        } else if (a.kind === "mod") {
          const target = memberOf(pkg, all, a.module, x.name, 0);
          if (target !== undefined) addFullEdge(node, target, x.span);
        }
      } else if (x.target.kind === "IdentExpr" && !env.has(x.target.name)) {
        const hostRecv: InferredType = {
          kind: "concrete",
          typeName: x.target.name,
          args: [],
        };
        for (const target of selectImplNodes(ctx.methodsByType.get(`${x.target.name}.${x.name}`) ?? [], hostRecv, all)) {
          addFullEdge(node, target, x.span);
          if (target.typeParams.length > 0) node.genericCalls.push({ target, tpMapping: new Map(), span: x.span });
        }
      }
      scanExpr(node, ctx, all, pkg, x.target, masked, env, typeParams);
      return;
    }
    case "IdentExpr": {
      // 函数值/成员值引用（M-K5-06：fn 值转换点并入被转换体推导集）
      const target = ctx.fnByName.get(x.name);
      if (target !== undefined) {
        addFullEdge(node, target, x.span);
        // S1.6 B3：泛型函数作值时实例化未知，bound 调用按保守分支展开
        if (target.typeParams.length > 0 && !env.has(x.name)) node.genericCalls.push({ target, tpMapping: new Map(), span: x.span });
      }
      if (x.declKey !== undefined && ctx.tls.has(x.declKey)) site("AccessDomainLocal", x.span);
      return;
    }
    case "NewExpr":
      if (x.head.ctor === "gc") site("AllocGC", x.span);
      else if (x.head.ctor === "handle") site("AllocHandle", x.span);
      break;
    case "ClosureExpr": {
      // 闭包构造点：体事实直接并入外函数（M-K5-06）
      const cEnv = new Map(env);
      for (const p of x.params) {
        const pt = typeExprToInferred(p.type, typeParams);
        if (pt !== null) cEnv.set(p.name, pt);
      }
      if (x.body.kind === "Block") scanBlock(node, ctx, all, pkg, x.body, masked, cEnv, typeParams);
      else scanExpr(node, ctx, all, pkg, x.body, masked, cEnv, typeParams);
      return;
    }
    default:
      break;
  }
  for (const [key, v] of Object.entries(x)) {
    if (NON_CHILD_KEYS.has(key)) continue;
    if (v !== null && typeof v === "object" && !Array.isArray(v) && "kind" in v) {
      const k = (v as { kind: string }).kind;
      if (k.endsWith("Expr")) scanExpr(node, ctx, all, pkg, v as Expr, masked, env, typeParams);
      else if (k === "Block") scanBlock(node, ctx, all, pkg, v as Block, masked, new Map(env), typeParams);
    } else if (Array.isArray(v)) {
      for (const it of v) {
        if (it !== null && typeof it === "object" && "kind" in it) {
          const k = (it as { kind: string }).kind;
          if (k === "CallArg") scanExpr(node, ctx, all, pkg, (it as { value: Expr }).value, masked, env, typeParams);
          else if (k.endsWith("Expr")) scanExpr(node, ctx, all, pkg, it as Expr, masked, env, typeParams);
        }
      }
    }
  }
}

function rootIdent(x: Expr): string | null {
  return x.kind === "IdentExpr" ? x.name : null;
}

function scanBlock(
  node: FnNode,
  ctx: ModCtx,
  all: Map<LoadedModule, ModCtx>,
  pkg: LoadedPackage,
  b: Block,
  masked: ReadonlySet<string>,
  env: TypeEnv,
  typeParams: ReadonlySet<string>,
): void {
  const bEnv = new Map(env);
  for (const s of b.stmts) scanStmt(node, ctx, all, pkg, s, masked, bEnv, typeParams);
  if (b.tail !== null) scanExpr(node, ctx, all, pkg, b.tail, masked, bEnv, typeParams);
}

function dynTraitsOf(t: TypeExpr | null): string[] {
  if (t === null) return [];
  if (t.kind === "TypeRef" || t.kind === "TypeNullable") return dynTraitsOf(t.inner);
  if (t.kind === "TypeDyn") return [keyOf(t.target)];
  return [];
}

function scanTypeAnn(node: FnNode, all: Map<LoadedModule, ModCtx>, t: TypeExpr | null): void {
  if (t === null) return;
  for (const traitName of dynTraitsOf(t)) {
    for (const mctx of all.values()) {
      for (const impl of mctx.impls) {
        if (impl.trait === traitName) {
          for (const mem of impl.members) {
            if (!node.domain.includes(mem)) node.domain.push(mem);
          }
        }
      }
    }
  }
}

function scanStmt(
  node: FnNode,
  ctx: ModCtx,
  all: Map<LoadedModule, ModCtx>,
  pkg: LoadedPackage,
  s: Stmt,
  masked: ReadonlySet<string>,
  env: TypeEnv,
  typeParams: ReadonlySet<string>,
): void {
  switch (s.kind) {
    case "AnnotatedStmt":
      scanStmt(node, ctx, all, pkg, s.stmt, masked, env, typeParams);
      return;
    case "ValStmt":
    case "VarStmt": {
      scanTypeAnn(node, all, s.typeAnn);
      scanExpr(node, ctx, all, pkg, s.value, masked, env, typeParams);
      const name = s.kind === "ValStmt" ? (s.pattern.kind === "PatternBinding" ? s.pattern.name : null) : s.name;
      if (name !== null) {
        const ty = typeExprToInferred(s.typeAnn, typeParams) ?? inferExprType(s.value, ctx, all, pkg, env, typeParams);
        if (ty !== null) env.set(name, ty);
      }
      return;
    }
    case "AssignStmt": {
      const baseTy = env.get(s.target.base) ?? null;
      if (s.op === "=" && s.target.path.length === 1 && s.target.path[0]!.kind === "index") {
        recordOpOrMethodOnRecv(node, ctx, all, baseTy, "[]=", s.span);
      } else if (s.op !== "=" && s.target.path.length === 0) {
        recordOpOrMethodOnRecv(node, ctx, all, baseTy, s.op.slice(0, -1), s.span);
      }
      for (const seg of s.target.path) {
        if (seg.kind === "index") scanExpr(node, ctx, all, pkg, seg.index, masked, env, typeParams);
      }
      scanExpr(node, ctx, all, pkg, s.value, masked, env, typeParams);
      return;
    }
    case "ForStmt": {
      scanExpr(node, ctx, all, pkg, s.iter, masked, env, typeParams);
      const fEnv = new Map(env);
      const itemTy = typeExprToInferred(s.itemType, typeParams);
      if (s.item !== null && itemTy !== null) fEnv.set(s.item, itemTy);
      scanBlock(node, ctx, all, pkg, s.body, masked, fEnv, typeParams);
      return;
    }
    case "MaskStmt": {
      const nextMask = new Set(masked);
      for (const cap of s.capabilities) nextMask.add(cap);
      scanBlock(node, ctx, all, pkg, s.body, nextMask, env, typeParams);
      return;
    }
    case "UncheckStmt":
    case "RcheckStmt":
      scanBlock(node, ctx, all, pkg, s.body, masked, env, typeParams);
      return;
    default:
      for (const [key, v] of Object.entries(s)) {
        if (NON_CHILD_KEYS.has(key)) continue;
        if (v !== null && typeof v === "object" && !Array.isArray(v) && "kind" in v) {
          const k = (v as { kind: string }).kind;
          if (k.endsWith("Expr")) scanExpr(node, ctx, all, pkg, v as Expr, masked, env, typeParams);
          else if (k === "Block") scanBlock(node, ctx, all, pkg, v as Block, masked, env, typeParams);
        }
      }
  }
}

function scanNode(node: FnNode, ctx: ModCtx, all: Map<LoadedModule, ModCtx>, pkg: LoadedPackage): void {
  const d = node.decl;
  const masked = new Set<string>(d.mask ?? []);
  const typeParams = new Set<string>(node.typeParams);
  const env: TypeEnv = new Map();
  for (const p of d.params) {
    scanTypeAnn(node, all, p.type);
    if (p.isSelf && node.ownerType !== null) {
      env.set(
        "self",
        ctx.traitDecls.has(node.ownerType)
          ? { kind: "dyn", traitName: node.ownerType }
          : { kind: "concrete", typeName: node.ownerType },
      );
    } else if (p.type !== null) {
      const pt = typeExprToInferred(p.type, typeParams);
      if (pt !== null) env.set(p.name, pt);
    }
  }
  if (d.body !== null) scanBlock(node, ctx, all, pkg, d.body, masked, env, typeParams);
}

// ---------------------------------------------------------------------------
// 不动点传播与诊断
// ---------------------------------------------------------------------------

export interface EffectReport {
  readonly diags: PkgDiag[];
  readonly sets: Map<FnDecl, Set<string>>;
  readonly setCalls?: Map<FnDecl, readonly { readonly tpName: string; readonly method: string }[]>;
}

export function inferEffects(pkg: LoadedPackage): EffectReport {
  stampPackage(pkg); // 表按类型身份建、按身份查（S2.1b-4 D56）：节点上要有 declKey，不依赖谁先跑了检查
  const { nodes, modCtx } = collectNodes(pkg);
  for (const n of nodes) scanNode(n, modCtx.get(n.module)!, modCtx, pkg);

  // 01/🟠-2 & P-17 §2.4 规则 5：参数化 EffectSummary 泛型约束调用与类型集调用（boundCalls / setCalls）实例化
  for (const n of nodes) {
    if (n.boundCalls.length === 0) continue;
    const ctx = modCtx.get(n.module)!;
    for (const bc of n.boundCalls) {
      const tpDecl = n.typeParamDecls.find((tp) => tp.name === bc.tpName);
      if (tpDecl !== undefined) {
        const exp = expandTypeParamConstraints(tpDecl, ctx.boundCtx);
        for (const tr of exp.traits) {
          const defNode = ctx.traitDecls.get(tr.key)?.defaults.get(bc.method);
          if (defNode !== undefined) addFullEdge(n, defNode, bc.span);
        }
      }
    }
  }
  let bcChanged = true;
  for (let iter = 0; iter < 16 && bcChanged; iter++) {
    bcChanged = false;
    for (const n of nodes) {
      const ctx = modCtx.get(n.module)!;
      for (const gc of n.genericCalls) {
        for (const bc of gc.target.boundCalls) {
          const mapped = gc.tpMapping.get(bc.tpName);
          if (mapped?.kind === "concrete") {
            // P-24：boundCalls 代入后按实例匹配选 impl（IT-2）
            for (const im of selectImplNodes(ctx.methodsByType.get(`${mapped.typeName}.${bc.method}`) ?? [], mapped, modCtx)) {
              const prevLen = n.full.length;
              addFullEdge(n, im, gc.span);
              if (n.full.length > prevLen) bcChanged = true;
            }
          } else if (mapped?.kind === "typeParam") {
            if (!n.boundCalls.some((x) => x.tpName === mapped.tpName && x.method === bc.method)) {
              n.boundCalls.push({ tpName: mapped.tpName, method: bc.method, span: gc.span });
              bcChanged = true;
            }
          } else {
            // 映射未知（函数值、结构化形参推不出、dyn 实参）：按 bound 的全部已知实现与候选集保守展开
            const tpDecl = gc.target.typeParamDecls.find((tp) => tp.name === bc.tpName);
            if (tpDecl !== undefined) {
              const exp = expandTypeParamConstraints(tpDecl, ctx.boundCtx);
              for (const tr of exp.traits) {
                for (const im of ctx.traitImplMethods.get(`${tr.key}.${bc.method}`) ?? []) {
                  const prevLen = n.full.length;
                  addFullEdge(n, im, gc.span);
                  if (n.full.length > prevLen) bcChanged = true;
                }
              }
            }
            for (const cand of candidatesOfTypeParam(tpDecl, ctx)) {
              for (const im of ctx.methodsByType.get(`${cand}.${bc.method}`) ?? []) {
                const prevLen = n.full.length;
                addFullEdge(n, im, gc.span);
                if (n.full.length > prevLen) bcChanged = true;
              }
            }
          }
        }
      }
    }
  }

  // 最小不动点：fn.set = local ∪ ⋃full(set) ∪ ⋃domain(set ∩ DOMAIN_TAGS)
  const sets = new Map<FnNode, Set<string>>();
  for (const n of nodes) sets.set(n, new Set(n.local));
  let changed = true;
  for (let iter = 0; iter < 64 && changed; iter++) {
    changed = false;
    for (const n of nodes) {
      const s = sets.get(n)!;
      for (const t of n.full) for (const tag of sets.get(t)!) if (!s.has(tag)) { s.add(tag); changed = true; }
      for (const t of n.domain) for (const tag of sets.get(t)!) if (DOMAIN_TAGS.has(tag) && !s.has(tag)) { s.add(tag); changed = true; }
    }
  }

  const diags: PkgDiag[] = [];
  // Gate 2（包自身能力上界）：包推导集（能力标签部分）vs [package] allow_effects；报告落在本地引入点
  const pkgs = new Map<string, FnNode[]>();
  for (const n of nodes) {
    const arr = pkgs.get(n.package) ?? [];
    arr.push(n);
    pkgs.set(n.package, arr);
  }
  for (const [name, fns] of pkgs) {
    const grant = pkg.grants.get(name) ?? new Set<string>(); // 缺省=空集：无授予即无能力
    const seen = new Set<string>();
    for (const n of fns) {
      const set = sets.get(n)!;
      for (const tag of set) {
        if (!CAP_TAGS.has(tag) || grant.has(tag) || seen.has(tag)) continue;
        // 落点优先取本包内引入点，否则取全局引入点
        const origin = fns.find((x) => x.sites.has(tag)) ?? nodes.find((x) => x.sites.has(tag));
        const site = origin?.sites.get(tag) ?? n.decl.span;
        const via = origin !== undefined && origin !== n ? `（由 ${pkgDisplayName(pkg, origin.package)}/${origin.decl.name} 引入，经调用传入）` : `（fn ${origin?.decl.name ?? n.decl.name} 引入）`;
        diags.push({
          code: E0204,
          message: `包 ${pkgDisplayName(pkg, name)} 推导效果集含 ${tag}，超出 Tapestry.toml [package] allow_effects 授予 {${[...grant].join(", ")}}${via}`,
          fixRecipe: FIX_E0204,
          span: site,
        });
        seen.add(tag);
      }
    }
  }
  // Gate 1a（std 依赖边配额）：std 别名引入的标签须落在调用方包 [dependencies] std 条目的 allow_effects 内
  const seenStd = new Set<string>();
  for (const n of nodes) {
    const stdGrant = pkg.stdGrantsByPkg?.get(n.package) ?? (n.package === pkg.rootDir ? pkg.depGrants.get("std") : undefined);
    if (stdGrant === undefined) continue;
    for (const [tag, site2] of n.stdSites) {
      if (stdGrant.has(tag) || seenStd.has(`${n.package}:${tag}@${site2.file}:${site2.startLine}`)) continue;
      seenStd.add(`${n.package}:${tag}@${site2.file}:${site2.startLine}`);
      diags.push({
        code: E0204,
        message: `包 ${pkgDisplayName(pkg, n.package)} 的 std 调用引入能力 ${tag}，超出 [dependencies] std 条目的授予 {${[...stdGrant].join(", ")}}`,
        fixRecipe: FIX_E0204,
        span: site2,
      });
    }
  }
  // Gate 1b（跨包依赖边配额 P-12 §3.1）：跨包调用 P -> D 的目标函数能力集须落在 P.[dependencies].D.allow_effects 内
  const seenEdge = new Set<string>();
  for (const n of nodes) {
    const edgeMap = pkg.depEdgeGrants?.get(n.package);
    if (edgeMap === undefined) continue;
    for (const [target, callSpan] of n.crossCallSites) {
      const depPkg = target.package;
      const edgeGrant = edgeMap.get(depPkg);
      if (edgeGrant === undefined) continue;
      const tSet = sets.get(target) ?? new Set<string>();
      for (const tag of tSet) {
        if (!CAP_TAGS.has(tag) || edgeGrant.has(tag)) continue;
        const key = `${n.package}->${depPkg}:${tag}`;
        if (seenEdge.has(key)) continue;
        seenEdge.add(key);
        diags.push({
          code: E0204,
          message: `跨包调用 ${pkgDisplayName(pkg, depPkg)}.${target.decl.name} 引入能力 ${tag}，超出包 ${pkgDisplayName(pkg, n.package)} 的 [dependencies] 对 ${pkgDisplayName(pkg, depPkg)} 的授予 {${[...edgeGrant].join(", ")}}`,
          fixRecipe: FIX_E0204,
          span: callSpan,
        });
      }
    }
  }
  // E0506：impl 成员推导集 vs trait 声明包的授予上界
  for (const n of nodes) {
    const ctx = modCtx.get(n.module)!;
    for (const impl of ctx.impls) {
      if (!impl.members.includes(n)) continue;
      // trait 声明模块：按名在全装载模块中找
      const traitMod = pkg.modules.find((m) =>
        coreOf(m.file).items.some((it) => it.kind === "TraitDecl" && declKeyOfDecl(moduleKeyOf(coreOf(m.file)), it.name) === impl.trait),
      );
      if (traitMod === undefined) continue;
      const tGrant = pkg.grants.get(packageOf(traitMod)) ?? new Set<string>();
      const set = sets.get(n)!;
      const excess = [...set].filter((t) => CAP_TAGS.has(t) && !tGrant.has(t));
      if (excess.length > 0) {
        diags.push({
          code: E0506,
          message: `impl ${impl.trait.slice(impl.trait.lastIndexOf(":") + 1)} 成员 ${n.decl.name} 推导效果集含 {${excess.join(", ")}}，超出 trait 声明包 ${pkgDisplayName(pkg, packageOf(traitMod))} 的允许效果集 {${[...tGrant].join(", ")}}`,
          fixRecipe: FIX_E0506,
          span: n.decl.span,
        });
      }
    }
  }
  const out = new Map<FnDecl, Set<string>>();
  const outSetCalls = new Map<FnDecl, readonly { readonly tpName: string; readonly method: string }[]>();
  for (const [n, s] of sets) {
    out.set(n.decl, s);
    if (n.boundCalls.length > 0) {
      outSetCalls.set(
        n.decl,
        n.boundCalls.map((bc) => ({ tpName: bc.tpName, method: bc.method })),
      );
    }
  }
  return { diags, sets: out, setCalls: outSetCalls };
}

/** 供 jenny.ts run/drive 的便捷入口：单文件伪包 */
export function inferSingle(file: ModuleFile): EffectReport {
  const modPath = file.items.find((i) => i.kind === "ModuleDecl")?.path.join(".") ?? "";
  const fake: LoadedModule = {
    path: file.items[0]?.span.file ?? "<mem>",
    module: modPath,
    file,
    isBlueprint: false,
    pkgDir: "",
    pkgId: "",
    pkgModKey: modPath === "" ? "<main>" : modPath,
  };
  const pkg: LoadedPackage = {
    rootDir: "",
    entry: fake,
    modules: [fake],
    catalogs: new Map(),
    moduleByKey: new Map([[fake.pkgModKey, fake]]),
    edges: new Map(),
    cAliases: new Set(file.items.filter((i) => i.kind === "ImportCDecl").map((i) => i.alias)),
    grants: new Map(),
    depGrants: new Map(),
    rootPkgName: "<single>",
    manifestDiags: [],
  };
  return inferEffects(pkg);
}
