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

import { keyOf, lastTypeArgs, moduleKeyOf, NON_CHILD_KEYS, traitDeclKeyOfImpl } from "../core/ast.ts";
import { isDropHook } from "../core/drop_hook.ts";
import { skip } from "./skip_audit.ts";
import { BASE_BUILTIN_INDEX } from "../sema/builtin_index.ts";
import { PRELUDE_BUILTIN_NAMES } from "../sema/builtins.ts";
import type { DropStep, FnDropFacts } from "./ownership_checker.ts";
import type { BindSel } from "./borrow_cfg/ir.ts";
import { declKeyOfDecl } from "../sema/type_names.ts";
import { AUTO_MARKER_TRAITS, BUILTIN_TRAITS } from "../sema/builtins.ts";
import { classifyTypeAliases, collectUserTraitSupertraits, expandAssocTypeBounds, expandTypeParamConstraints, type BoundAliasContext } from "../sema/bound_alias.ts";
import { resolveImplTargetType } from "../sema/type_subst.ts";
import { entryForImplDecl, type ImplProviderTable } from "../sema/impl_providers.ts";
import { ensurePackageImplProviders, stampPackage } from "../resolve/stamp_package.ts";
import { coreOf } from "../core/lower.ts";
import { operatorOf, traitMemberOf } from "../core/operator_attr.ts";
import type {
  Block,
  CallInst,
  EnumDecl,
  ErrorDecl,
  Expr,
  FnDecl,
  ImplDecl,
  ModuleFile,
  Stmt,
  StructDecl,
  TopDecl,
  TraitDecl,
  TypeAliasDecl,
  TypeExpr,
  TypeName,
  TypeParam,
} from "../core/ast.ts";
import type { SourceSpan } from "../frontend/span.ts";
import { packageOf, pkgDisplayName, STD_PKG_ID, type LoadedModule, type LoadedPackage, type PkgDiag } from "../module/package.ts";
import {
  ANY_DROP_TYPE_NAME,
  decomposeDropEff,
  DROP_DEPTH_CAP,
  dropDeclArgMap,
  dropProjOf,
  dropTyKeyOf,
  isTrivialDropAssoc,
  isTrivialDropBound,
  newDropEffResult,
  substDropTy,
  unifyDropImplTarget,
  type DropEffEnv,
  type DropEffResult,
} from "../sema/drop_eff.ts";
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
        continue;
      }
      // 台账 D339（P-36 Q7 = a，设计卡 FC-2）：非 STD_TAGS 的 std.*（如 std.mem / std.math / std.collections / std.time）
      // 绝不得静默 continue 丢弃；继续落入下方 e.target 的 mod/member 分支按真实函数体精确传导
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
    /** D133 设计卡 §10.4：调用点的类型实参（`CallExpr.inst.call`，或泛型钩子按 impl 目标匹配所得），`dropCalls` 实例化只读它 */
    readonly tyMapping?: ReadonlyMap<string, TypeExpr>;
    readonly span: SourceSpan;
  }[];
  /** D133：参数化析构依赖——本函数析构的值的类型里含的类型形参或关联类型投影（`T` / `T.Item`），在调用点按实参实例化（与 boundCalls 同口径） */
  readonly dropCalls: { readonly tp: string; readonly span: SourceSpan }[];
  /** D133 设计卡 §10.3：经析构点到达的钩子节点 → 首个析构点（门禁落点与文案用） */
  readonly dropEdges: Map<FnNode, { readonly span: SourceSpan; readonly what: string; readonly via: Set<string> }>;
  /** FFI-1（P-02 §5.4）：块级 `mask [Unsafe]` 书写点（自身须受包级 allow_effects = ["Unsafe"] 授权，但不向上传染 Unsafe） */
  readonly maskUnsafeSites: SourceSpan[];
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
  readonly modKey: string;
  readonly instAt?: (s: SourceSpan) => CallInst | undefined;
  readonly aliases: Map<string, Alias>;
  readonly cAliases: Set<string>;
  readonly fns: Map<string, FnNode>; // 本模块顶层 fn
  readonly methods: Map<string, FnNode[]>; // 本模块方法名 → 节点
  readonly allMethods: Map<string, FnNode[]>; // 全装载闭包方法名 → 节点并集（接收者类型不可解时兜底）
  readonly methodsByType: Map<string, FnNode[]>; // `${TypeName}.${method}` → 具体类型方法节点
  readonly traitImplMethods: Map<string, FnNode[]>; // `${TraitName}.${method}` → 全装载闭包内该 Trait 的实现方法节点
  readonly traitDecls: Map<string, { readonly decl: TraitDecl; readonly module: LoadedModule; readonly defaults: Map<string, FnNode> }>;
  readonly structFields: Map<string, Map<string, TypeExpr>>; // StructName → (fieldName → TypeExpr)
  readonly structTypeParams: Map<string, readonly (string | null)[]>; // StructName → 形参槽（const 位为 null，保持位置对齐）
  readonly enumNames: Set<string>;
  readonly typeSets: Map<string, readonly string[]>;
  readonly typeAliases: Map<string, string>;
  readonly boundCtx: BoundAliasContext;
  readonly impls: { readonly decl: ImplDecl; readonly trait: string; readonly ownerType: string; readonly members: FnNode[] }[];
  readonly tls: Set<string>;
  readonly fnByName: Map<string, FnNode>; // 跨模块：member 别名解析
  readonly providerTable: ImplProviderTable;
  readonly fnNodeByKey: ReadonlyMap<string, FnNode>;
  readonly coveredInherentNodes: ReadonlySet<FnNode>;
  readonly modPkgByKey: ReadonlyMap<string, string>;
}

/** 方法的算符串：读法只有 `core/operator_attr.ts` 一处（台账 D192：impl 方法的算符属性随它实现的 trait 成员） */
function extractOperatorSymbol(decl: FnDecl, traitDecl: TraitDecl | null = null): string | null {
  return operatorOf(decl, traitMemberOf(traitDecl, decl));
}

/** 收集模块里的全部函数节点（顶层 fn + impl/trait 成员 + static 初始化伪节点） */
function collectNodes(pkg: LoadedPackage, sigma?: DropSigma | typeof NO_SIGMA): {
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
  const structTypeParams = new Map<string, readonly (string | null)[]>();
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
        structTypeParams.set(dk(it.name), it.typeParams.map((tp) => (tp.isConst ? null : tp.name)));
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
  const providerTable = ensurePackageImplProviders(pkg, pkg.targetConfig?.targetPtrBytes ?? 8);
  const fnNodeByDecl = new Map<FnDecl, FnNode>();
  const fnNodeByKey = new Map<string, FnNode>();
  const coveredInherentNodes = new Set<FnNode>();
  const modPkgByKey = new Map<string, string>();
  for (const m of pkg.modules) {
    modPkgByKey.set(moduleKeyOf(coreOf(m.file)), packageOf(m));
  }
  const boundCtx: BoundAliasContext = {
    typeSets: effClassified.typeSets,
    boundAliases: effClassified.boundAliases,
    valueAliases: effClassified.valueAliases,
    isTraitKey: isEffTraitKey,
    userTraitSupertraits: effUserSupers,
    keyOfTypeName: keyOf,
  };
  for (const m of pkg.modules) {
    const modKeyCur = moduleKeyOf(coreOf(m.file));
    const ctx: ModCtx = {
      modKey: modKeyCur,
      instAt: sigma !== undefined && sigma !== NO_SIGMA && sigma.entry?.module === m ? sigma.entry.instAt : undefined,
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
      providerTable,
      fnNodeByKey,
      coveredInherentNodes,
      modPkgByKey,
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
        dropCalls: [],
        dropEdges: new Map(),
        maskUnsafeSites: [],
      };
      if (stdIntrinsicCap !== undefined) {
        n.local.add(stdIntrinsicCap);
        n.sites.set(stdIntrinsicCap, decl.span);
      }
      nodes.push(n);
      fnNodeByDecl.set(decl, n);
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
        const resolvedTarget = resolveImplTargetType(it, effClassified.valueAliases, keyOf);
        const ownerType = lastSegOfType(resolvedTarget) ?? "";
        const implTps = it.typeParams.filter((tp) => !tp.isConst).map((tp) => tp.name);
        const implArgNames = implTargetArgNames(resolvedTarget);
        const members: FnNode[] = [];
        for (const mem of it.members) {
          if (mem.kind !== "FnDecl") continue;
          const n = mk(mem, ownerType || null, implTps, it.typeParams.filter((tp) => !tp.isConst), implArgNames, it);
          members.push(n);
          pushMap(ctx.methods, mem.name, n);
          const opSym = extractOperatorSymbol(mem, isTraitImpl ? (traitDeclByKey.get(trait) ?? null) : null);
          const implEntry = entryForImplDecl(providerTable, it, modKey2);
          const slotKind = isTraitImpl && mem.body === null ? implEntry?.slots.get(mem.name)?.kind : undefined;
          if (implEntry?.status !== "reported" && slotKind !== "inherent" && slotKind !== "default") {
            if (ownerType !== "") {
              pushMap(methodsByType, `${ownerType}.${mem.name}`, n);
              if (opSym !== null) pushMap(methodsByType, `${ownerType}.${opSym}`, n);
            }
            if (trait !== "") {
              pushMap(traitImplMethods, `${trait}.${mem.name}`, n);
              if (opSym !== null) pushMap(traitImplMethods, `${trait}.${opSym}`, n);
            }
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
  // R2p：从统一只读表 providerTable 建立 fnNodeByKey，并将已结算的 default / inherent 槽位织入 methodsByType 与 traitImplMethods
  for (const [fnKey, fnDecl] of providerTable.runtime.fnByKey) {
    const fnNode = fnNodeByDecl.get(fnDecl);
    if (fnNode !== undefined) fnNodeByKey.set(fnKey, fnNode);
  }
  for (const ctx of modCtx.values()) {
    for (const impl of ctx.impls) {
      if (impl.trait === "" || impl.ownerType === "") continue;
      const entry = entryForImplDecl(providerTable, impl.decl, ctx.modKey);
      if (entry === undefined || entry.status !== "ok") continue;
      for (const [mName, slot] of entry.slots) {
        if ((slot.kind !== "default" && slot.kind !== "inherent") || slot.providerFn === null) continue;
        const targetNode = fnNodeByKey.get(slot.providerFn);
        if (targetNode === undefined) continue;
        if (slot.kind === "inherent") coveredInherentNodes.add(targetNode);
        const key = `${impl.ownerType}.${mName}`;
        const existing = methodsByType.get(key);
        if (existing === undefined || !existing.includes(targetNode)) {
          pushMap(methodsByType, key, targetNode);
        }
        const tKey = `${impl.trait}.${mName}`;
        const tExisting = traitImplMethods.get(tKey);
        if (tExisting === undefined || !tExisting.includes(targetNode)) {
          pushMap(traitImplMethods, tKey, targetNode);
        }
        if (slot.op !== null) {
          const opKey = `${impl.ownerType}.${slot.op.symbol}`;
          const opExisting = methodsByType.get(opKey);
          if (opExisting === undefined || !opExisting.includes(targetNode)) {
            pushMap(methodsByType, opKey, targetNode);
          }
          const tOpKey = `${impl.trait}.${slot.op.symbol}`;
          const tOpExisting = traitImplMethods.get(tOpKey);
          if (tOpExisting === undefined || !tOpExisting.includes(targetNode)) {
            pushMap(traitImplMethods, tOpKey, targetNode);
          }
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
  return new Set(d.typeParams.map((tp) => tp.name));
}

/** 候选方法按检查器解析的 impl 身份与统一只读表收窄到精确提供者；无 `providerFn` 时按 trait 槽位与接收者实例收窄。 */
function selectImplNodes(
  cands: readonly FnNode[],
  recv: InferredType | null,
  all: ReadonlyMap<LoadedModule, ModCtx>,
  opts?: { readonly inst?: CallInst; readonly callerModKey?: string; readonly boundTraitKeys?: readonly string[] },
): readonly FnNode[] {
  if (cands.length === 0) return cands;
  const anyCtx = all.values().next().value;
  const providerTable = anyCtx?.providerTable;
  const fnNodeByKey = anyCtx?.fnNodeByKey;
  const inst = opts?.inst;
  // 1) 检查器写入的具体提供者键：O(1) 直查唯一真实实现体（彻底消除平行覆盖判定）
  if (inst?.providerFn !== undefined && fnNodeByKey !== undefined) {
    const exact = fnNodeByKey.get(inst.providerFn);
    if (exact !== undefined) return [exact];
  }
  let pool = cands;
  const callerModKey = opts?.callerModKey;
  if (inst !== undefined && inst.traitDeclKey !== undefined) {
    if (inst.traitDeclKey === null) {
      const inh = pool.filter((n) => n.implDecl !== null && n.implDecl.forType === null);
      if (inh.length > 0) {
        const byMod =
          inst.implModKey !== undefined && inst.implModKey !== ""
            ? inh.filter((n) => moduleKeyOf(coreOf(n.module.file)) === inst.implModKey)
            : [];
        pool = byMod.length > 0 ? byMod : inh;
      }
    } else if (providerTable !== undefined && fnNodeByKey !== undefined) {
      const tk = inst.traitDeclKey;
      const matchingEntries = [...providerTable.byImpl.values()].filter(
        (e) => e.status === "ok" && e.traitDeclKey === tk,
      );
      const byModEntries =
        inst.implModKey !== undefined && inst.implModKey !== ""
          ? matchingEntries.filter((e) => e.modKey === inst.implModKey)
          : [];
      const chosenEntries = byModEntries.length > 0 ? byModEntries : matchingEntries;
      const settledNodes = new Set<FnNode>();
      for (const e of chosenEntries) {
        for (const slot of e.slots.values()) {
          if (slot.providerFn === null) continue;
          const fnNode = fnNodeByKey.get(slot.providerFn);
          if (fnNode !== undefined) settledNodes.add(fnNode);
        }
      }
      const hits = pool.filter((n) => settledNodes.has(n));
      if (hits.length > 0) pool = hits;
    }
  } else if (opts?.boundTraitKeys !== undefined && opts.boundTraitKeys.length > 0 && providerTable !== undefined && fnNodeByKey !== undefined) {
    const tkSet = new Set(opts.boundTraitKeys);
    const settledNodes = new Set<FnNode>();
    for (const e of providerTable.byImpl.values()) {
      if (e.status !== "ok" || e.traitDeclKey === null || !tkSet.has(e.traitDeclKey)) continue;
      for (const slot of e.slots.values()) {
        if (slot.providerFn === null) continue;
        const fnNode = fnNodeByKey.get(slot.providerFn);
        if (fnNode !== undefined) settledNodes.add(fnNode);
      }
    }
    const hits = pool.filter((n) => settledNodes.has(n));
    if (hits.length > 0) pool = hits;
  } else if (callerModKey !== undefined && pool.length > 1) {
    const callerPkg = anyCtx?.modPkgByKey.get(callerModKey);
    const coveredInh = anyCtx?.coveredInherentNodes;
    const vis = pool.filter((n) => {
      if (n.implDecl === null || n.implDecl.forType !== null) return true;
      if (n.decl.vis === "pub") return true;
      if (coveredInh?.has(n) === true) return true;
      const nModKey = moduleKeyOf(coreOf(n.module.file));
      if (nModKey === callerModKey) return true;
      if (n.decl.vis === "pkg" && callerPkg !== undefined && n.package === callerPkg) return true;
      return false;
    });
    if (vis.length > 0) pool = vis;
  }
  if (recv === null || pool.length <= 1) return pool;
  const matched = pool.filter((n) => {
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
  return matched.length > 0 ? matched : pool;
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
        const opInst = e.inst?.opCall ?? ctx.instAt?.(e.span);
        const op = selectImplNodes(ctx.methodsByType.get(`${bt.typeName}.[]`) ?? [], bt, all, { inst: opInst, callerModKey: ctx.modKey })[0];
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
        const nonConstTps = tps.filter((x): x is string => x !== null);
        const raw = typeExprToInferred(ft, new Set([...typeParams, ...nonConstTps]));
        const map = new Map<string, InferredType>();
        tps.forEach((tp, i) => {
          const a = bt.args?.[i] ?? null;
          if (tp !== null && a !== null) map.set(tp, a);
        });
        return closedOver(substInferred(raw, map), typeParams);
      }
      return null;
    }
    case "InterpStringExpr":
      return {
        kind: "concrete",
        typeName: e.slots.length === 0 ? "literal" : (e.ty?.kind === "TypeName" && e.ty.path[0] === "str" ? "str" : "String"),
      };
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
          const callInst = e.inst?.call ?? ctx.instAt?.(e.span);
          const assoc = selectImplNodes(ctx.methodsByType.get(`${head}.${cal.name}`) ?? [], assocRecv, all, { inst: callInst, callerModKey: ctx.modKey })[0];
          if (assoc !== undefined) {
            const rt = callResult(assoc, null, e.args, ctx, all, pkg, env, typeParams);
            if (rt?.kind === "concrete" && rt.typeName === "Self") return { kind: "concrete", typeName: head };
            return rt;
          }
        }
        const recvTy = inferExprType(cal.target, ctx, all, pkg, env, typeParams);
        if (recvTy?.kind === "concrete") {
          const callInst = e.inst?.call ?? ctx.instAt?.(e.span);
          const m = selectImplNodes(ctx.methodsByType.get(`${recvTy.typeName}.${cal.name}`) ?? [], recvTy, all, { inst: callInst, callerModKey: ctx.modKey })[0];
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
  inst: CallInst | undefined = undefined,
): void {
  if (!needsInst(target)) return;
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
  const tyMapping = instTyMapping(target, inst);
  node.genericCalls.push(tyMapping !== null ? { target, tpMapping, tyMapping, span } : { target, tpMapping, span });
}

/**
 * D133 设计卡 §10.4：调用点类型实参 → 被调方类型形参的 `TypeExpr` 映射。`implArgs` 按 impl 头形参序、`dictArgs` 按函数自身形参序
 * （含常量形参位，只取类型形参）；长度对不上的一层不给（实例化时按 FC-5 保守展开）
 */
function instTyMapping(target: FnNode, inst: CallInst | undefined): Map<string, TypeExpr> | null {
  if (inst === undefined) return null;
  const m = new Map<string, TypeExpr>();
  const own = target.decl.typeParams;
  if (inst.dictArgs.length === own.length) own.forEach((tp, i) => { if (tp.isConst !== true) m.set(tp.name, inst.dictArgs[i]!); });
  const outer = target.implDecl?.typeParams ?? [];
  if (outer.length > 0 && inst.implArgs.length === outer.length) outer.forEach((tp, i) => { if (tp.isConst !== true) m.set(tp.name, inst.implArgs[i]!); });
  // 返工 B3：trait 默认方法的 `Self` = 接收者的名义类型（剥 heap / borrow 等外壳；外壳本身不是 impl 目标）
  if (isTraitDefault(target) && inst.recvTy !== null) {
    let r: TypeExpr = inst.recvTy;
    while (r.kind === "TypeRef" || r.kind === "TypeNullable") r = r.inner;
    if (r.kind === "TypeName") m.set("Self", r);
  }
  return m.size > 0 ? m : null;
}

/**
 * 用户算符调用点（二元、一元、`[]`、`[]=`、复合赋值）：与方法调用同一条登记——调用边 + 泛型调用边（台账 D133 返工 B2：
 * 算符体里的 `boundCalls` / `dropCalls` 按检查器记在 `inst.opCall` 上的 impl 实例化代入，入口模块由位置键补）
 */
function recordOpOrMethodOnRecv(
  node: FnNode,
  ctx: ModCtx,
  all: Map<LoadedModule, ModCtx>,
  recvTy: InferredType | null,
  methodOrOp: string,
  span: SourceSpan,
  op: { readonly args: readonly { readonly value: Expr }[]; readonly inst: CallInst | undefined; readonly pkg: LoadedPackage; readonly env: TypeEnv; readonly typeParams: ReadonlySet<string> },
): void {
  if (recvTy === null) return;
  if (recvTy.kind === "concrete") {
    const resolvedName = ctx.typeAliases.get(recvTy.typeName) ?? recvTy.typeName;
    const cands = ctx.methodsByType.get(`${resolvedName}.${methodOrOp}`) ?? [];
    const recvForMatch = resolvedName !== recvTy.typeName ? { ...recvTy, typeName: resolvedName } : recvTy;
    const effInst = op.inst ?? ctx.instAt?.(span);
    for (const target of selectImplNodes(cands, recvForMatch, all, { inst: effInst, callerModKey: ctx.modKey })) {
      addFullEdge(node, target, span);
      recordGenericCall(node, target, op.args, span, ctx, all, op.pkg, op.env, op.typeParams, recvForMatch, effInst);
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
    case "InterpStringExpr": {
      for (const slot of x.slots) {
        const slotTy = inferExprType(slot, ctx, all, pkg, env, typeParams);
        if (slotTy !== null) {
          if (slotTy.kind === "concrete") {
            const resolvedName = ctx.typeAliases.get(slotTy.typeName) ?? slotTy.typeName;
            const recvForMatch = resolvedName !== slotTy.typeName ? { ...slotTy, typeName: resolvedName } : slotTy;
            for (const target of selectImplNodes(ctx.methodsByType.get(`${resolvedName}.fmt_display`) ?? [], recvForMatch, all, { callerModKey: ctx.modKey })) {
              addFullEdge(node, target, slot.span);
              recordGenericCall(node, target, [], slot.span, ctx, all, pkg, env, typeParams, slotTy, undefined);
            }
          } else if (slotTy.kind === "dyn") {
            addDynCallEffects(slotTy.traitName, slot.span, ctx, pkg, site);
          } else if (slotTy.kind === "typeParam") {
            if (!node.boundCalls.some((b) => b.tpName === slotTy.tpName && b.method === "fmt_display")) {
              node.boundCalls.push({ tpName: slotTy.tpName, method: "fmt_display", span: slot.span });
            }
          }
        }
        scanExpr(node, ctx, all, pkg, slot, masked, env, typeParams);
      }
      return;
    }
    case "CallExpr": {
      const cal = x.callee;
      if (cal.kind === "IdentExpr") {
        const target = ctx.fnByName.get(cal.name);
        if (target !== undefined) {
          addFullEdge(node, target, x.span);
          recordGenericCall(node, target, x.args, x.span, ctx, all, pkg, env, typeParams, null, x.inst?.call);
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
        } else if (root !== null && ctx.aliases.has(root) && (ctx.aliases.get(root)!.kind === "std" || cal.target.kind === "IdentExpr")) {
          const a = ctx.aliases.get(root)!;
          if (a.kind === "std") {
            site(a.tag, x.span); // std 标签计入调用方包推导集（F7 验收 B2 口径：dep 事实并入调用方）
            if (!node.stdSites.has(a.tag)) node.stdSites.set(a.tag, x.span); // 另按 std dep 条目授予面核对
          } else if (a.kind === "mod") {
            const target = memberOf(pkg, all, a.module, cal.name, 0);
            if (target !== undefined) {
              addFullEdge(node, target, x.span);
              recordGenericCall(node, target, x.args, x.span, ctx, all, pkg, env, typeParams, null, x.inst?.call);
            }
          } else if (a.kind === "member") {
            // 成员导入类型关联函数调用：`import std.time.{Instant}; Instant.now()`（与 `time.Instant.now()` 成对同判）
            for (const t of modTypeAssocIn(pkg, all, a.module, a.name, cal.name, 0) ?? []) {
              addFullEdge(node, t, x.span);
              recordGenericCall(node, t, x.args, x.span, ctx, all, pkg, env, typeParams, null, x.inst?.call);
            }
          }
        } else if (modTypeAssoc(pkg, ctx, all, cal.target, cal.name) !== null) {
          // 模块限定的类型关联函数调用 `mod.Type.f(...)`：与 `Type.f(...)` 同一条登记（返工 B2）
          for (const t of modTypeAssoc(pkg, ctx, all, cal.target, cal.name)!) {
            addFullEdge(node, t, x.span);
            recordGenericCall(node, t, x.args, x.span, ctx, all, pkg, env, typeParams, null, x.inst?.call);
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
            const assocInst = x.inst?.call ?? ctx.instAt?.(x.span);
            for (const t of selectImplNodes(ctx.methodsByType.get(`${head}.${cal.name}`) ?? [], assocRecv, all, { inst: assocInst, callerModKey: ctx.modKey })) {
              addFullEdge(node, t, x.span);
              recordGenericCall(node, t, x.args, x.span, ctx, all, pkg, env, typeParams, null, assocInst);
            }
          }
        } else {
          // 实例方法调用：按接收者静态类型精确分派（M1 / 01/🟠-1 / 01/🟠-2）
          const recvTy = inferExprType(cal.target, ctx, all, pkg, env, typeParams);
          if (recvTy !== null) {
            if (recvTy.kind === "concrete") {
              const resolvedName = ctx.typeAliases.get(recvTy.typeName) ?? recvTy.typeName;
              const recvForMatch = resolvedName !== recvTy.typeName ? { ...recvTy, typeName: resolvedName } : recvTy;
              const callInst = x.inst?.call ?? ctx.instAt?.(x.span);
              for (const target of selectImplNodes(ctx.methodsByType.get(`${resolvedName}.${cal.name}`) ?? [], recvForMatch, all, { inst: callInst, callerModKey: ctx.modKey })) {
                addFullEdge(node, target, x.span);
                recordGenericCall(node, target, x.args, x.span, ctx, all, pkg, env, typeParams, recvTy, callInst);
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
            // 返工 B2：兜底同样走带 `inst` 的登记（检查器已定型时按实例化代入，否则按 FC-5 保守展开）
            for (const target of ctx.allMethods.get(cal.name) ?? []) {
              addFullEdge(node, target, x.span);
              recordGenericCall(node, target, x.args, x.span, ctx, all, pkg, env, typeParams, null, x.inst?.call);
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
        recordOpOrMethodOnRecv(node, ctx, all, ot, x.op, x.span, { args: [], inst: x.inst?.opCall, pkg, env, typeParams });
      }
      scanExpr(node, ctx, all, pkg, x.operand, masked, env, typeParams);
      return;
    }
    case "BinaryExpr": {
      const lt = inferExprType(x.left, ctx, all, pkg, env, typeParams);
      const opSym = x.op === "!=" ? "==" : x.op;
      recordOpOrMethodOnRecv(node, ctx, all, lt, opSym, x.span, { args: [{ value: x.right }], inst: x.inst?.opCall, pkg, env, typeParams });
      scanExpr(node, ctx, all, pkg, x.left, masked, env, typeParams);
      scanExpr(node, ctx, all, pkg, x.right, masked, env, typeParams);
      return;
    }
    case "IndexExpr": {
      const bt = inferExprType(x.target, ctx, all, pkg, env, typeParams);
      recordOpOrMethodOnRecv(node, ctx, all, bt, "[]", x.span, { args: [{ value: x.index }], inst: x.inst?.opCall, pkg, env, typeParams });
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
      } else if (root !== null && ctx.aliases.has(root) && (ctx.aliases.get(root)!.kind === "std" || x.target.kind === "IdentExpr")) {
        const a = ctx.aliases.get(root)!;
        if (a.kind === "std") {
          site(a.tag, x.span); // 值位 std 成员同样计入推导集 + stdSites 授予面
          if (!node.stdSites.has(a.tag)) node.stdSites.set(a.tag, x.span);
        } else if (a.kind === "mod") {
          const target = memberOf(pkg, all, a.module, x.name, 0);
          if (target !== undefined) {
            addFullEdge(node, target, x.span);
            // 返工 B2：模块限定的泛型函数作值与裸名作值（IdentExpr 分支）同构——实例化未知，按保守分支展开
            if (needsInst(target)) node.genericCalls.push({ target, tpMapping: new Map(), span: x.span });
          }
        } else if (a.kind === "member") {
          for (const target of modTypeAssocIn(pkg, all, a.module, a.name, x.name, 0) ?? []) {
            addFullEdge(node, target, x.span);
            if (needsInst(target)) node.genericCalls.push({ target, tpMapping: new Map(), span: x.span });
          }
        }
      } else if (modTypeAssoc(pkg, ctx, all, x.target, x.name) !== null) {
        // 模块限定的类型关联函数作值 `mod.Type.f`：与 `Type.f` 同构
        for (const target of modTypeAssoc(pkg, ctx, all, x.target, x.name)!) {
          addFullEdge(node, target, x.span);
          if (needsInst(target)) node.genericCalls.push({ target, tpMapping: new Map(), span: x.span });
        }
      } else if (x.target.kind === "IdentExpr" && !env.has(x.target.name)) {
        const hostRecv: InferredType = {
          kind: "concrete",
          typeName: x.target.name,
          args: [],
        };
        for (const target of selectImplNodes(ctx.methodsByType.get(`${x.target.name}.${x.name}`) ?? [], hostRecv, all, { callerModKey: ctx.modKey })) {
          addFullEdge(node, target, x.span);
          if (needsInst(target)) node.genericCalls.push({ target, tpMapping: new Map(), span: x.span });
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
        if (needsInst(target) && !env.has(x.name)) node.genericCalls.push({ target, tpMapping: new Map(), span: x.span });
      }
      if (x.declKey !== undefined && ctx.tls.has(x.declKey)) site("AccessDomainLocal", x.span);
      return;
    }
    case "NewExpr":
      if (x.head.ctor === "gc") site("AllocGC", x.span);
      else if (x.head.ctor === "handle") site("AllocHandle", x.span);
      break;
    case "SpinExpr": {
      // S3-Spin-2：泛型 `@spin if` 条件仅含类型形参谓词，跳过 cond 以免把类型形参名误配为同名函数；两臂均保守扫描
      if (x.form !== "if" && x.cond !== null) scanExpr(node, ctx, all, pkg, x.cond, masked, env, typeParams);
      if (x.forIter !== undefined) scanExpr(node, ctx, all, pkg, x.forIter, masked, env, typeParams);
      scanBlock(node, ctx, all, pkg, x.then, masked, new Map(env), typeParams);
      if (x.elseBranch !== null) {
        if (x.elseBranch.kind === "Block") scanBlock(node, ctx, all, pkg, x.elseBranch, masked, new Map(env), typeParams);
        else scanExpr(node, ctx, all, pkg, x.elseBranch, masked, env, typeParams);
      }
      return;
    }
    case "ConstBlockExpr":
      // S3-Spin-3：已折叠的编译期求值块在运行期为零效果常量（纯度由 decl_check checkConstPurity 拦截）
      return;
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

/**
 * `mod.Type.f` 的关联函数候选（返工 B2）：`target` 是“模块别名.类型名”时，在该模块的成员表里按类型名取；不是这个形状返回 null
 */
function modTypeAssoc(pkg: LoadedPackage, ctx: ModCtx, all: Map<LoadedModule, ModCtx>, target: Expr, name: string): readonly FnNode[] | null {
  if (target.kind !== "FieldExpr" || target.target.kind !== "IdentExpr") return null;
  const a = ctx.aliases.get(target.target.name);
  if (a === undefined || a.kind !== "mod") return null;
  return modTypeAssocIn(pkg, all, a.module, target.name, name, 0);
}

/** 在模块 `m` 里按类型名取关联函数；本模块没有就沿 `pub import` 重导出边找声明模块（与 memberOf 同口径，包门面 `mid.Type.f` 走这里） */
function modTypeAssocIn(pkg: LoadedPackage, all: Map<LoadedModule, ModCtx>, m: LoadedModule, typeName: string, name: string, depth: number): readonly FnNode[] | null {
  if (depth > 8) return null;
  const mctx = all.get(m);
  if (mctx !== undefined) {
    // 方法表按声明身份键（声明所在模块 + 类型名）登记：在 `m` 里声明的类型取 `m` 的声明键，别名再展开一层
    const dkey = declKeyOfDecl(moduleKeyOf(coreOf(m.file)), typeName);
    const head = mctx.typeAliases.get(dkey) ?? dkey;
    const cands = mctx.methodsByType.get(`${head}.${name}`);
    if (cands !== undefined && cands.length > 0) return selectImplNodes(cands, { kind: "concrete", typeName: head, args: [] }, all);
  }
  // 门面（蓝图）模块可能不在函数体上下文表里：照样沿重导出边找
  for (const e of pkg.edges.get(m) ?? []) {
    if (e.decl.isPub && e.target !== null && (e.decl.names ?? []).includes(typeName)) {
      const hit = modTypeAssocIn(pkg, all, e.target, typeName, name, depth + 1);
      if (hit !== null) return hit;
    }
  }
  return null;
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
        const seg = s.target.path[0]!;
        recordOpOrMethodOnRecv(node, ctx, all, baseTy, "[]=", s.span, { args: [{ value: seg.kind === "index" ? seg.index : s.value }, { value: s.value }], inst: s.inst?.opCall, pkg, env, typeParams });
      } else if (s.op !== "=" && s.target.path.length === 0) {
        recordOpOrMethodOnRecv(node, ctx, all, baseTy, s.op.slice(0, -1), s.span, { args: [{ value: s.value }], inst: s.inst?.opCall, pkg, env, typeParams });
      }
      for (const seg of s.target.path) {
        if (seg.kind === "index") scanExpr(node, ctx, all, pkg, seg.index, masked, env, typeParams);
      }
      scanExpr(node, ctx, all, pkg, s.value, masked, env, typeParams);
      return;
    }
    case "ForStmt": {
      scanExpr(node, ctx, all, pkg, s.iter, masked, env, typeParams);
      if (s.iterFn?.implicit === true && s.iterFn.methodName !== undefined) {
        const recvTy = typeExprToInferred(s.iter.ty ?? null, typeParams);
        recordOpOrMethodOnRecv(node, ctx, all, recvTy, s.iterFn.methodName, s.span, {
          args: [],
          inst: s.iterFn.callInst,
          pkg,
          env,
          typeParams,
        });
      }
      const fEnv = new Map(env);
      const itemTy = typeExprToInferred(s.itemType ?? s.itemTy ?? null, typeParams);
      if (s.item !== null && itemTy !== null) fEnv.set(s.item, itemTy);
      scanBlock(node, ctx, all, pkg, s.body, masked, fEnv, typeParams);
      return;
    }
    case "MaskStmt": {
      if (s.capabilities.includes("Unsafe")) node.maskUnsafeSites.push(s.span);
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
// DropEff（core/04 §5.4，台账 D133）：析构点事实 → 钩子边 / 参数化析构依赖
// σ（哪里析构了什么类型的值）只在所有权检查器算，由 check.ts 收齐传入；DropEff(T) 的类型分解只在这里做（按 declKey）。
// ---------------------------------------------------------------------------

/** σ：所有权检查器产出的析构点事实（按函数体对象身份）与模块状态（D133 设计卡 §10.2） */
export interface DropSigma {
  readonly facts: readonly FnDropFacts[];
  /** 缺事实时的归类：有解析期 / 声明期错误的模块记 reported，命中门禁的记 gated（FC-2 / FC-3） */
  readonly status: readonly { readonly module: LoadedModule; readonly status: "reported" | "gated" }[];
  /**
   * 入口模块（设计卡 §10.2 v2 修订）：被检文件按物理坐标另解析一份语法树，主遍事实的函数体与包内入口语法树不是同一对象，
   * 按函数体位置键对上（键由调用方归一路径后给出）；`covered` 为假的函数体在配对侧（同一次 check 的另一遍 checkModule）取事实，此遍不计也不记跳过
   */
  readonly entry?: {
    readonly module: LoadedModule;
    readonly byPos: ReadonlyMap<string, readonly FnDropFacts[]>;
    readonly posKey: (s: SourceSpan) => string;
    readonly covered: (s: SourceSpan) => boolean;
    /** 被检文件已定型语法树上调用点的实例化（按调用式位置键）；包内入口语法树未定型，泛型调用边的 `tyMapping` 由它补（§10.4 v2 修订） */
    readonly instAt: (s: SourceSpan) => CallInst | undefined;
  };
}

/** 不带 σ（只测其他推导事实的单测、`inferSingle`）：析构点不计，每个有函数体的节点记 capability 跳过（FC-1）；`check.ts` 路径永不传它 */
export const NO_SIGMA: unique symbol = Symbol("NO_SIGMA");

interface DropTables {
  /** 结构体 / 枚举 / 错误声明（按 declKey；含私有成员） */
  readonly decls: Map<string, StructDecl | EnumDecl | ErrorDecl>;
  readonly aliases: Map<string, TypeAliasDecl>;
  /** 固有 impl 上的钩子（`isDropHook` 唯一认定）：宿主 declKey → 钩子节点与 impl 目标模式 */
  readonly hooks: Map<string, { readonly node: FnNode; readonly target: TypeExpr; readonly tps: ReadonlySet<string> }[]>;
  readonly allHooks: FnNode[];
  /** impl 关联类型绑定：`C<args>.Item` 按 impl 目标匹配取绑定类型 */
  readonly assoc: { readonly target: TypeExpr; readonly tps: ReadonlySet<string>; readonly name: string; readonly bound: TypeExpr }[];
  /** trait 键 → 各 impl 目标（trait 默认体里的 `Self` 取它们的并） */
  readonly traitTargets: Map<string, { readonly target: TypeExpr; readonly tps: ReadonlySet<string> }[]>;
  readonly boundCtx: BoundAliasContext;
  readonly traitDecls: ModCtx["traitDecls"];
  /** 结构体 / 枚举 / 错误声明身份 → 声明它的包（门禁 1b：析构点按“提供该类型的直接依赖”取边，返工 B4） */
  readonly declPkg: Map<string, string>;
  /** 属于 std 的包身份（析构边进 std 时配额回退到 std 依赖条目） */
  readonly stdPkgs: Set<string>;
}

/** 一次 `dropEffOf` 的结果：直接复用 sema/drop_eff.ts 单一结构化类型（D343 收口） */
type DropEff = DropEffResult<FnNode>;

interface DropCx {
  readonly node: FnNode | null;
  readonly tps: ReadonlySet<string>;
  readonly tables: DropTables;
  readonly depth: number;
  readonly seen: readonly string[];
  /** 展开到当前位置为止经过的声明包（返工 B4） */
  readonly via: readonly string[];
}

const ANY_TYPE_NAME = ANY_DROP_TYPE_NAME;

function newDropEff(): DropEff {
  return newDropEffResult<FnNode>();
}

const tyKeyOf = dropTyKeyOf;
const projOf = dropProjOf;
const substTy = substDropTy;
const declArgMap = dropDeclArgMap;

function unifyImplTarget(p: TypeExpr, a: TypeExpr, tps: ReadonlySet<string>, callerTps: ReadonlySet<string>, out: Map<string, TypeExpr>): boolean {
  return unifyDropImplTarget(p, a, tps, callerTps, out, "declKey");
}

function buildDropEffEnv(tables: DropTables): DropEffEnv<FnNode> {
  return {
    getDecl: (k) => tables.decls.get(k),
    getAlias: (k) => tables.aliases.get(k),
    hasTrait: (k) => tables.traitDecls.has(k),
    getHooks: (k) =>
      (tables.hooks.get(k) ?? []).map((h) => ({
        hook: h.node,
        target: h.target,
        tps: h.tps,
        packageId: h.node.package,
      })),
    getDeclPkg: (k) => tables.declPkg.get(k),
    assocBindings: tables.assoc,
    boundCtx: tables.boundCtx,
    getTraitDecl: (tk) => tables.traitDecls.get(tk)?.decl,
    keyMode: "declKey",
  };
}

function buildDropTables(pkg: LoadedPackage, modCtx: Map<LoadedModule, ModCtx>): DropTables {
  const decls = new Map<string, StructDecl | EnumDecl | ErrorDecl>();
  const aliases = new Map<string, TypeAliasDecl>();
  const declPkg = new Map<string, string>();
  const stdPkgs = new Set<string>();
  for (const m of pkg.modules) {
    const mk = moduleKeyOf(coreOf(m.file));
    if (m.pkgId === STD_PKG_ID) stdPkgs.add(packageOf(m));
    for (const it of coreOf(m.file).items) {
      if (it.kind === "StructDecl" || it.kind === "EnumDecl" || it.kind === "ErrorDecl") { decls.set(declKeyOfDecl(mk, it.name), it); declPkg.set(declKeyOfDecl(mk, it.name), packageOf(m)); }
      if (it.kind === "TypeAliasDecl") aliases.set(declKeyOfDecl(mk, it.name), it);
    }
  }
  const hooks = new Map<string, { readonly node: FnNode; readonly target: TypeExpr; readonly tps: ReadonlySet<string> }[]>();
  const allHooks: FnNode[] = [];
  const assoc: DropTables["assoc"][number][] = [];
  const traitTargets = new Map<string, { readonly target: TypeExpr; readonly tps: ReadonlySet<string> }[]>();
  let boundCtx: BoundAliasContext | null = null;
  let traitDecls: ModCtx["traitDecls"] | null = null;
  for (const ctx of modCtx.values()) {
    boundCtx = ctx.boundCtx;
    traitDecls = ctx.traitDecls;
    for (const im of ctx.impls) {
      const tps = implTpNames(im.decl);
      const target = im.decl.forType ?? im.decl.target;
      for (const mem of im.decl.members) if (mem.kind === "AssocTypeBinding") assoc.push({ target, tps, name: mem.name, bound: mem.bound });
      if (im.trait !== "") {
        const arr = traitTargets.get(im.trait) ?? [];
        arr.push({ target, tps });
        traitTargets.set(im.trait, arr);
        continue;
      }
      for (const n of im.members) {
        if (!isDropHook(n.decl, "inherent")) continue;
        const k = keyOf(im.decl.target);
        const arr = hooks.get(k) ?? [];
        arr.push({ node: n, target: im.decl.target, tps });
        hooks.set(k, arr);
        allHooks.push(n);
      }
    }
  }
  return {
    decls, aliases, hooks, allHooks, assoc, traitTargets, declPkg, stdPkgs,
    boundCtx: boundCtx ?? { typeSets: new Map(), boundAliases: new Map(), valueAliases: new Map(), isTraitKey: () => false, userTraitSupertraits: new Map(), keyOfTypeName: keyOf },
    traitDecls: traitDecls ?? new Map(),
  };
}

/** 类型形参的约束含 `TrivialCopy`（含全标量类型集）：委托 sema/drop_eff.ts 单一入口 */
function trivialBound(tp: TypeParam | undefined, tables: DropTables): boolean {
  return isTrivialDropBound(tp, tables.boundCtx);
}

/** `T.Item` 的声明约束含 `TrivialCopy`：委托 sema/drop_eff.ts 单一入口 */
function trivialAssoc(tp: TypeParam | undefined, assoc: string, tables: DropTables): boolean {
  return isTrivialDropAssoc(tp, assoc, buildDropEffEnv(tables));
}

function deeper(cx: DropCx, seenKey?: string): DropCx {
  return { ...cx, depth: cx.depth + 1, ...(seenKey !== undefined ? { seen: [...cx.seen, seenKey] } : {}) };
}

/** `Self` 的类型：impl 体取 impl 目标；trait 默认体的 `Self` 是参数（见 isTraitDefault），不在这里取 */
function selfTypesOf(cx: DropCx): TypeExpr[] | null {
  const n = cx.node;
  if (n === null || n.implDecl === null) return null;
  return [n.implDecl.forType ?? n.implDecl.target];
}

/**
 * trait 默认方法节点（返工 B3）：体内 `Self`（及 `Self.Assoc`）的析构按参数化依赖记 `dropCalls`，不在 trait 声明包里展开成具体 impl 的钩子；
 * 到达它的每条调用边都要带 `Self` 的实例化（泛型调用边），`impl` 继承默认体时在 E0506 处代入 `Self = impl 目标`
 */
function isTraitDefault(n: FnNode): boolean {
  return n.implDecl === null && n.ownerType !== null; // trait 成员节点（impl 成员 implDecl 非空，顶层函数 ownerType 为空）
}

/**
 * 门禁 1b 析构边的配额（返工 B4 / W4）：持有方到提供包的 [dependencies] 边；提供包是 std 时回退到 std 依赖条目（与门禁 1a 同一取法），
 * 防止 std 类型析构穿透 std 配额。持有方没有到该包的直接依赖边时不核对（返回 undefined）
 */
export function dropEdgeGrant(
  depPkg: string,
  edgeMap: ReadonlyMap<string, ReadonlySet<string>> | undefined,
  stdGrant: ReadonlySet<string> | undefined,
  stdPkgs: ReadonlySet<string>,
): ReadonlySet<string> | undefined {
  return edgeMap?.get(depPkg) ?? (stdPkgs.has(depPkg) ? stdGrant : undefined);
}

/** 到达 trait 默认体的边补一条带 `Self` 实例化的泛型调用边（`self` 缺省时按 FC-5 保守展开）；返回是否新增 */
function linkTraitDefault(n: FnNode, target: FnNode, span: SourceSpan, self: TypeExpr | undefined): boolean {
  if (!isTraitDefault(target)) return false;
  const key = self === undefined ? "?" : tyKeyOf(self);
  if (n.genericCalls.some((g) => g.target === target && (g.tyMapping?.get("Self") === undefined ? "?" : tyKeyOf(g.tyMapping.get("Self")!)) === key)) return false;
  n.genericCalls.push(self === undefined ? { target, tpMapping: new Map(), span } : { target, tpMapping: new Map(), tyMapping: new Map([["Self", self]]), span });
  return true;
}

/** 调用这个节点要登记泛型调用边（类型实参或 `Self` 要代入） */
function needsInst(n: FnNode): boolean {
  return n.typeParams.length > 0 || isTraitDefault(n);
}

/** DropEff(t) 委托至 sema/drop_eff.ts 单一权威定义处（关闭 D343） */
function dropEffOf(t: TypeExpr, cx: DropCx, out: DropEff): void {
  decomposeDropEff(
    t,
    buildDropEffEnv(cx.tables),
    {
      tps: cx.tps,
      typeParamDecls: cx.node?.typeParamDecls,
      isTraitDefault: cx.node !== null && isTraitDefault(cx.node),
      selfTypes: selfTypesOf(cx),
      depth: cx.depth,
      seen: cx.seen,
      via: cx.via,
    },
    out,
  );
}

const UNIT_TYPE = (span: SourceSpan): TypeExpr => ({ kind: "TypeName", path: ["void"], segArgs: [[]], span });

/** 别名展开一层（选择路径前用） */
function unaliasTy(t: TypeExpr, tables: DropTables, depth = 0): TypeExpr {
  if (depth > 16 || t.kind !== "TypeName" || t.declKey === undefined) return t;
  const al = tables.aliases.get(t.declKey);
  if (al === undefined || al.targets.length !== 1) return t;
  return unaliasTy(substTy(al.targets[0]!, declArgMap(al.typeParams, lastTypeArgs(t))), tables, depth + 1);
}

/** 沿选择路径下钻一步：自动穿过引用壳（heap / gc / borrow / arena / handle）；走不通返回 null（调用方退回整个基类型，FC-15） */
function selectStep(t0: TypeExpr, s: DropStep, tables: DropTables): TypeExpr | null {
  if (s.kind === "whole") return t0;
  if (s.kind === "deref") return t0.kind === "TypeRef" ? t0.inner : t0;
  let t = unaliasTy(t0, tables);
  while (t.kind === "TypeRef") t = unaliasTy(t.inner, tables);
  if (s.kind === "index" || s.kind === "err") return UNIT_TYPE(t.span);
  if (s.kind === "elem") {
    if (t.kind === "TypeArray" || t.kind === "TypeSlice") return t.elem;
    if (t.kind === "TypeNullable") return t.inner;
    if (t.kind === "TypeName" && t.declKey === undefined) return lastTypeArgs(t)[0] ?? null;
    return null;
  }
  if (s.kind === "some") return t.kind === "TypeNullable" ? t.inner : null;
  if (s.kind === "ok") return t.kind === "TypeResult" ? t.ok : t.kind === "TypeName" && t.declKey === undefined ? (lastTypeArgs(t)[0] ?? null) : null;
  if (s.kind === "tupleIndex") return t.kind === "TypeTuple" ? (t.items[s.index] ?? null) : null;
  if (t.kind !== "TypeName") return null;
  if (t.declKey === undefined) {
    // 内建枚举的变体载荷（Result.Ok / Err）
    if (s.kind === "variantIndex" && keyOf(t) === "Result") return s.variant === "Ok" ? (lastTypeArgs(t)[0] ?? null) : UNIT_TYPE(t.span);
    return null;
  }
  const decl = tables.decls.get(t.declKey);
  if (decl === undefined || decl.kind === "ErrorDecl") return decl === undefined ? null : UNIT_TYPE(t.span);
  const sub = declArgMap(decl.typeParams, lastTypeArgs(t));
  if (decl.kind === "StructDecl") {
    if (s.kind !== "variantField") return null;
    const f = decl.members.find((m) => m.kind === "FieldDecl" && m.name === s.field);
    return f !== undefined && f.kind === "FieldDecl" ? substTy(f.type, sub) : null;
  }
  const v = decl.variants.find((x) => x.name === s.variant);
  if (v === undefined) return null;
  if (s.kind === "variantIndex") { const p = v.tuplePayload?.[s.index]; return p !== undefined ? substTy(p, sub) : null; }
  const rf = v.recordPayload?.find((f) => f.name === s.field);
  return rf !== undefined ? substTy(rf.type, sub) : null;
}

function selectPath(t: TypeExpr, path: readonly DropStep[], tables: DropTables): TypeExpr {
  let cur: TypeExpr = t;
  for (const s of path) {
    const next = selectStep(cur, s, tables);
    if (next === null) return t; // FC-15：路径在类型上走不通，退回整个基类型（多计）
    cur = next;
  }
  return cur;
}

/** 选择步是否命中这一分量（结构体字段按字段名，不看变体名写法） */
function selHits(sel: BindSel, child: BindSel): boolean {
  if (sel.kind !== child.kind) return false;
  if (sel.kind === "tupleIndex" && child.kind === "tupleIndex") return sel.index === child.index;
  if (sel.kind === "variantIndex" && child.kind === "variantIndex") return sel.variant === child.variant && sel.index === child.index;
  if (sel.kind === "variantField" && child.kind === "variantField") return sel.field === child.field && (child.variant === "" || sel.variant === child.variant || sel.variant === "");
  return true;
}

/**
 * 消费型模式宿主的“剩余”（D133 设计卡 §10.6）：宿主类型减去被 own 绑定拿走的部分。逐层分解宿主，
 * 没被拿走的分量整份计入，被拿走路径上的分量递归；分解不了的退回整个类型（多计）
 */
function residualEff(t0: TypeExpr, keeps: readonly (readonly BindSel[])[], cx: DropCx, out: DropEff): void {
  if (keeps.some((k) => k.length === 0 || k[0]!.kind === "whole")) return;
  if (cx.depth > DROP_DEPTH_CAP) { out.gaps.push("capability"); return; }
  let t = unaliasTy(t0, cx.tables);
  while (t.kind === "TypeRef" && (t.ctor === "heap" || (t.ctor === "handle" && t.params.includes("own")))) t = unaliasTy(t.inner, cx.tables);
  const children: { readonly sel: BindSel; readonly ty: TypeExpr }[] = [];
  if (t.kind === "TypeNullable") children.push({ sel: { kind: "some" }, ty: t.inner });
  else if (t.kind === "TypeResult") children.push({ sel: { kind: "ok" }, ty: t.ok });
  else if (t.kind === "TypeTuple") t.items.forEach((x, i) => children.push({ sel: { kind: "tupleIndex", index: i }, ty: x }));
  else if (t.kind === "TypeName" && t.declKey !== undefined && cx.tables.decls.get(t.declKey)?.kind !== "ErrorDecl" && cx.tables.decls.has(t.declKey)) {
    const decl = cx.tables.decls.get(t.declKey) as StructDecl | EnumDecl;
    const sub = declArgMap(decl.typeParams, lastTypeArgs(t));
    // 宿主自身的钩子：带钩子的类型不能解构移出（E0214），保守照计
    const via = viaDecl(cx, t.declKey).via;
    for (const h of cx.tables.hooks.get(t.declKey) ?? []) {
      const m = new Map<string, TypeExpr>();
      if (unifyImplTarget(h.target, t, h.tps, cx.tps, m)) out.hooks.push({ hook: h.node, tyMapping: m, via: new Set([...via, h.node.package]) });
    }
    if (decl.kind === "StructDecl") {
      for (const m of decl.members) if (m.kind === "FieldDecl") children.push({ sel: { kind: "variantField", variant: "", field: m.name }, ty: substTy(m.type, sub) });
    } else {
      for (const v of decl.variants) {
        (v.tuplePayload ?? []).forEach((p, i) => children.push({ sel: { kind: "variantIndex", variant: v.name, index: i }, ty: substTy(p, sub) }));
        for (const f of v.recordPayload ?? []) children.push({ sel: { kind: "variantField", variant: v.name, field: f.name }, ty: substTy(f.type, sub) });
      }
    }
  } else if (t.kind === "TypeName" && t.declKey === undefined && keyOf(t) === "Result") {
    children.push({ sel: { kind: "variantIndex", variant: "Ok", index: 0 }, ty: lastTypeArgs(t)[0] ?? UNIT_TYPE(t.span) });
  } else {
    dropEffOf(t0, cx, out);
    return;
  }
  for (const c of children) {
    const sub = keeps.filter((k) => selHits(k[0]!, c.sel)).map((k) => k.slice(1));
    if (sub.length === 0) dropEffOf(c.ty, deeper(cx), out);
    else residualEff(c.ty, sub, deeper(cx), out);
  }
}

function dropCxOf(node: FnNode | null, tables: DropTables): DropCx {
  return { node, tps: new Set(node?.typeParams ?? []), tables, depth: 0, seen: [], via: [] };
}

/** 展开进入声明 `key` 时把它的声明包记进路径（返工 B4） */
function viaDecl(cx: DropCx, key: string): DropCx {
  const p = cx.tables.declPkg.get(key);
  return p === undefined || cx.via.includes(p) ? cx : { ...cx, via: [...cx.via, p] };
}

function addDropEdge(node: FnNode, hook: FnNode, span: SourceSpan, what: string, via: ReadonlySet<string>): boolean {
  const before = node.full.length;
  addFullEdge(node, hook, span);
  if (hook !== node) {
    const prev = node.dropEdges.get(hook);
    if (prev === undefined) node.dropEdges.set(hook, { span, what, via: new Set(via) });
    else for (const p of via) prev.via.add(p);
  }
  return node.full.length > before;
}

/** 把一次 DropEff 结果并进节点：钩子 → 调用边（泛型钩子另登 genericCalls），形参 → dropCalls，缺口 → skip；返回是否有新增 */
function applyDropEff(node: FnNode, eff: DropEff, span: SourceSpan, what: string, tables: DropTables, gapClass: "reported" | "gated" | null): boolean {
  let grew = false;
  const hooks: DropEff["hooks"] = eff.any ? [...eff.hooks, ...tables.allHooks.map((hook) => ({ hook, tyMapping: new Map<string, TypeExpr>() }))] : eff.hooks;
  for (const h of hooks) {
    if (addDropEdge(node, h.hook, span, what, h.via ?? new Set([h.hook.package]))) grew = true;
    if (h.hook.typeParams.length === 0) continue;
    const mk = [...h.tyMapping].map(([k, v]) => k + "=" + tyKeyOf(v)).join(";");
    if (node.genericCalls.some((g) => g.target === h.hook && g.tyMapping !== undefined && [...g.tyMapping].map(([k, v]) => k + "=" + tyKeyOf(v)).join(";") === mk)) continue;
    const tps = new Set(node.typeParams);
    const tpMapping = new Map<string, InferredType>();
    for (const [k, v] of h.tyMapping) {
      const it = typeExprToInferred(v, tps);
      if (it !== null) tpMapping.set(k, it);
    }
    node.genericCalls.push({ target: h.hook, tpMapping, tyMapping: h.tyMapping, span });
    grew = true;
  }
  for (const p of eff.params) {
    if (node.dropCalls.some((d) => d.tp === p)) continue;
    node.dropCalls.push({ tp: p, span });
    grew = true;
  }
  for (const g of eff.gaps) skip("E0204-dropeff", g === "external" ? "external" : (gapClass ?? "capability"), `${span.file}:${span.startLine} [${what}]`);
  return grew;
}

/**
 * D498 / D499：入口模块中未被本遍 `[core, ...coreBps]` 覆盖的函数体（如配对单元检查 `.jni` 侧时的 `.jn` 实现体）：
 * 本遍未对其做定型与所有权检查，既无析构点事实也无 `instAt(gc.span)`，
 * 不得在本遍按缺失 `tyMapping` 触发 FC-5 伪保守展开；完整的 `E0204`/`E0506` 由覆盖 `.jn` 体的 `.jn` 遍负责，
 * 配对 `.jni` 各段（`jenny_decl` 与 `jenny_test`）的 `E0801` 由 `check_file.ts` 推迟至两侧查完后统一消费 `.jn` 遍完整效果集。
 */
function isUncoveredEntryNode(node: FnNode, sigma: DropSigma | typeof NO_SIGMA): boolean {
  return (
    sigma !== NO_SIGMA &&
    sigma.entry !== undefined &&
    node.module === sigma.entry.module &&
    node.decl.body !== null &&
    !sigma.entry.covered(node.decl.body.span)
  );
}

/** 节点的析构点事实并进图（scanNode 之后、实例化之前）；FC-1 / FC-2 / FC-3 */
function applyNodeDropFacts(node: FnNode, sigma: DropSigma | typeof NO_SIGMA, tables: DropTables): void {
  const body = node.decl.body;
  if (body === null) return;
  const site = `${node.decl.span.file}:${node.decl.span.startLine}`;
  if (sigma === NO_SIGMA) { skip("E0204-dropeff", "capability", `${site} [不带 σ]`); return; }
  const status = sigma.status.find((s) => s.module === node.module)?.status ?? null;
  const own = sigma.facts.filter((f) => f.body === body);
  const atEntry = own.length === 0 && sigma.entry !== undefined && sigma.entry.module === node.module;
  const entries = atEntry ? (sigma.entry!.byPos.get(sigma.entry!.posKey(body.span)) ?? []) : own;
  if (entries.length === 0) {
    if (atEntry && isUncoveredEntryNode(node, sigma)) return;
    if (status !== null) { skip("E0204-dropeff", status, `${site} [${gatedOwner(status)}模块未取到析构点事实]`); return; }
    throw new Error(`内部错误：函数 ${node.decl.name} 有函数体却没有析构点事实（D133 FC-2，${site}）`);
  }
  const cx = dropCxOf(node, tables);
  for (const e of entries) {
    for (const f of e.facts) {
      if (f.ty === null) { skip("E0204-dropeff", status ?? "capability", `${f.span.file}:${f.span.startLine} [${gatedOwner(status)}析构点类型缺失：${f.what}]`); continue; }
      const eff = newDropEff();
      const base = selectPath(f.ty, f.path, tables);
      if (f.keep !== undefined) residualEff(base, f.keep, cx, eff);
      else dropEffOf(base, cx, eff);
      applyDropEff(node, eff, f.span, f.what, tables, status);
    }
  }
}

/** 入口模块的泛型调用边：包内入口语法树未定型（`inst` 缺），按调用式位置取被检文件已定型语法树上的实例化补 `tyMapping` */
function backfillEntryInst(nodes: readonly FnNode[], entry: NonNullable<DropSigma["entry"]>): void {
  for (const n of nodes) {
    if (n.module !== entry.module) continue;
    n.genericCalls.forEach((gc, i) => {
      if (gc.tyMapping !== undefined) return;
      const m = instTyMapping(gc.target, entry.instAt(gc.span));
      if (m !== null) n.genericCalls[i] = { ...gc, tyMapping: m };
    });
  }
}

/** 门禁内跳过要写明由哪一片放开（skip_gate 归属切片口径）；模块命中的是未放开存储域 / 延迟域特性，与 bind-ann 同一兜底归属 */
function gatedOwner(status: "reported" | "gated" | null): string {
  return status === "gated" ? "S2.4–S4.1：模块命中特性门禁，随对应切片放开补事实；" : "";
}

/** dropCalls 在一条泛型调用边上的实例化（与 boundCalls 同一循环、同一收敛判据）；返回是否有新增 */
function instantiateDropCalls(n: FnNode, gc: FnNode["genericCalls"][number], tables: DropTables): boolean {
  let grew = false;
  for (const dc of gc.target.dropCalls) {
    const parts = dc.tp.split(".");
    const head = parts[0]!;
    const mapped = gc.tyMapping?.get(head);
    const eff = newDropEff();
    if (mapped === undefined) {
      // FC-5：映射未知——约束含 TrivialCopy 为空，否则按全部钩子保守展开（不允许为空）
      const tpDecl = gc.target.typeParamDecls.find((tp) => tp.name === head);
      if (parts.length === 1 ? trivialBound(tpDecl, tables) : trivialAssoc(tpDecl, parts[1]!, tables)) continue;
      eff.any = true;
    } else {
      dropEffOf(parts.length > 1 ? projOf(mapped, parts.slice(1)) : mapped, dropCxOf(n, tables), eff);
    }
    if (applyDropEff(n, eff, gc.span, "generic", tables, null)) grew = true;
  }
  return grew;
}

/** 钩子集合经各自 dropCalls 实例化后的能力标签并（@tls static 用；深度受限） */
function hookTags(eff: DropEff, sets: Map<FnNode, Set<string>>, tables: DropTables, depth = 0): Set<string> {
  const out = new Set<string>();
  const hooks = eff.any ? tables.allHooks.map((hook) => ({ hook, tyMapping: new Map<string, TypeExpr>() })) : eff.hooks;
  for (const h of hooks) {
    for (const t of sets.get(h.hook) ?? []) out.add(t);
    if (depth > 8) continue;
    for (const dc of h.hook.dropCalls) {
      const parts = dc.tp.split(".");
      const mapped = h.tyMapping.get(parts[0]!);
      const sub = newDropEff();
      if (mapped === undefined) sub.any = true;
      else dropEffOf(parts.length > 1 ? projOf(mapped, parts.slice(1)) : mapped, dropCxOf(null, tables), sub);
      for (const t of hookTags(sub, sets, tables, depth + 1)) out.add(t);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// 不动点传播与诊断
// ---------------------------------------------------------------------------

export interface EffectReport {
  readonly diags: PkgDiag[];
  readonly sets: Map<FnDecl, Set<string>>;
  readonly setCalls?: Map<FnDecl, readonly { readonly tpName: string; readonly method: string }[]>;
  /** D133：参数化析构依赖（类型形参 / 关联类型投影名），与 setCalls 并列，是规范所说进摘要的 `dropCalls` */
  readonly dropCalls: Map<FnDecl, readonly string[]>;
  /** D133：每个结构体 / 枚举声明身份的 DropEff 能力标签（钩子可达的才列出；类型形参部分不在其中，见 dropCalls） */
  readonly typeDropEff: Map<string, ReadonlySet<string>>;
}

export function inferEffects(pkg: LoadedPackage, sigma: DropSigma | typeof NO_SIGMA): EffectReport {
  stampPackage(pkg); // 表按类型身份建、按身份查（S2.1b-4 D56）：节点上要有 declKey，不依赖谁先跑了检查
  const { nodes, modCtx } = collectNodes(pkg, sigma);
  for (const n of nodes) scanNode(n, modCtx.get(n.module)!, modCtx, pkg);
  if (sigma !== NO_SIGMA && sigma.entry !== undefined) backfillEntryInst(nodes, sigma.entry);
  // D133：析构点事实（σ）按函数体身份并进图：钩子成调用边，类型形参成 dropCalls
  const dropTables = buildDropTables(pkg, modCtx);
  for (const n of nodes) applyNodeDropFacts(n, sigma, dropTables);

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
          if (defNode !== undefined) {
            addFullEdge(n, defNode, bc.span);
            // 返工 B3：默认体的 `Self` 在这里就是调用方的类型形参
            linkTraitDefault(n, defNode, bc.span, { kind: "TypeName", path: [bc.tpName], segArgs: [[]], span: bc.span });
          }
        }
      }
    }
  }
  let bcChanged = true;
  for (let iter = 0; iter < 16 && bcChanged; iter++) {
    bcChanged = false;
    for (const n of nodes) {
      const ctx = modCtx.get(n.module)!;
      const uncoveredEntry = isUncoveredEntryNode(n, sigma);
      // 实例化会给 n 追加泛型钩子边（genericCalls），按下标遍历让新边在本轮就参与
      for (let gi = 0; gi < n.genericCalls.length; gi++) {
        const gc = n.genericCalls[gi]!;
        // D133 设计卡 §10.4 / D498：dropCalls 只读 TypeExpr 映射实例化；未被本遍覆盖的入口体无 instByPos，留待覆盖侧处理
        if (!uncoveredEntry && instantiateDropCalls(n, gc, dropTables)) bcChanged = true;
        for (const bc of gc.target.boundCalls) {
          const mapped = gc.tpMapping.get(bc.tpName);
          if (mapped?.kind === "concrete") {
            // P-24 / R2p：boundCalls 代入后经统一只读表的 trait 槽位与实例匹配选 impl
            const targetModKey = modCtx.get(gc.target.module)?.modKey ?? ctx.modKey;
            const tpDecl = gc.target.typeParamDecls.find((tp) => tp.name === bc.tpName);
            const boundTraitKeys =
              tpDecl !== undefined ? expandTypeParamConstraints(tpDecl, ctx.boundCtx).traits.map((t) => t.key) : [];
            for (const im of selectImplNodes(ctx.methodsByType.get(`${mapped.typeName}.${bc.method}`) ?? [], mapped, modCtx, { callerModKey: targetModKey, boundTraitKeys })) {
              const prevLen = n.full.length;
              addFullEdge(n, im, gc.span);
              if (n.full.length > prevLen) bcChanged = true;
              // 返工 B3：选中的是继承的默认体——`Self` = 该类型形参的实参
              if (linkTraitDefault(n, im, gc.span, gc.tyMapping?.get(bc.tpName))) bcChanged = true;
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
                  if (linkTraitDefault(n, im, gc.span, undefined)) bcChanged = true; // Self 未知：FC-5 保守展开
                }
              }
            }
            for (const cand of candidatesOfTypeParam(tpDecl, ctx)) {
              for (const im of ctx.methodsByType.get(`${cand}.${bc.method}`) ?? []) {
                const prevLen = n.full.length;
                addFullEdge(n, im, gc.span);
                if (n.full.length > prevLen) bcChanged = true;
                if (linkTraitDefault(n, im, gc.span, undefined)) bcChanged = true;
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
        // 落点优先取本包内引入点；D133 设计卡 §10.3：本包没有直接引入点而经析构点到达带该能力的钩子时，落在本包的析构点；否则取全局引入点
        const local = fns.find((x) => x.sites.has(tag));
        const dropFrom = local === undefined ? fns.find((x) => [...x.dropEdges.keys()].some((h) => sets.get(h)?.has(tag) === true)) : undefined;
        const dropHook = dropFrom !== undefined ? [...dropFrom.dropEdges].find(([h]) => sets.get(h)?.has(tag) === true) : undefined;
        if (dropFrom !== undefined && dropHook !== undefined) {
          const [hook, info] = dropHook;
          diags.push({
            code: E0204,
            message: `包 ${pkgDisplayName(pkg, name)} 推导效果集含 ${tag}，超出 Tapestry.toml [package] allow_effects 授予 {${[...grant].join(", ")}}（经析构点引入：${dropWhatLabel(info.what)}，钩子 ${hookLabel(hook)}，由包 ${pkgDisplayName(pkg, hook.package)} 提供）`,
            fixRecipe: FIX_E0204,
            span: info.span,
          });
          seen.add(tag);
          continue;
        }
        const origin = local ?? nodes.find((x) => x.sites.has(tag));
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
    // FFI-1（P-02 §5.4）：书写块级 `mask [Unsafe]` 本身须在包级 [package] allow_effects 显式授予 Unsafe（E0204）；
    // 不把 Unsafe 加入函数推导集 sets，从而不向调用方传染。
    if (!grant.has("Unsafe") && !seen.has("Unsafe")) {
      const maskNode = fns.find((x) => x.maskUnsafeSites.length > 0);
      if (maskNode !== undefined) {
        diags.push({
          code: E0204,
          message: `包 ${pkgDisplayName(pkg, name)} 书写了 \`mask [Unsafe]\` 块，超出 Tapestry.toml [package] allow_effects 授予 {${[...grant].join(", ")}}（fn ${maskNode.decl.name} 引入）`,
          fixRecipe: FIX_E0204,
          span: maskNode.maskUnsafeSites[0]!,
        });
        seen.add("Unsafe");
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
    // D133 + D346（设计卡 FC-2）：普通调用边与析构边统一经 dropEdgeGrant 查询直接依赖与 std 依赖条目配额
    const stdGrant = pkg.stdGrantsByPkg?.get(n.package) ?? (n.package === pkg.rootDir ? pkg.depGrants.get("std") : undefined);
    if (edgeMap === undefined && stdGrant === undefined) continue;
    const report = (depPkg: string, edgeGrant: ReadonlySet<string>, target: FnNode, span: SourceSpan, drop: { readonly what: string } | undefined): void => {
      for (const tag of sets.get(target) ?? new Set<string>()) {
        if (!CAP_TAGS.has(tag) || edgeGrant.has(tag)) continue;
        const key = `${n.package}->${depPkg}:${tag}`;
        if (seenEdge.has(key)) continue;
        seenEdge.add(key);
        diags.push({
          code: E0204,
          message: drop !== undefined
            ? `析构点（${dropWhatLabel(drop.what)}）经${depPkg !== target.package ? `包 ${pkgDisplayName(pkg, depPkg)} 提供的类型、` : ""}钩子 ${hookLabel(target)} 引入能力 ${tag}，超出包 ${pkgDisplayName(pkg, n.package)} 的 [dependencies] 对 ${pkgDisplayName(pkg, depPkg)} 的授予 {${[...edgeGrant].join(", ")}}`
            : `跨包调用 ${pkgDisplayName(pkg, depPkg)}.${target.decl.name} 引入能力 ${tag}，超出包 ${pkgDisplayName(pkg, n.package)} 的 [dependencies] 对 ${pkgDisplayName(pkg, depPkg)} 的授予 {${[...edgeGrant].join(", ")}}`,
          fixRecipe: FIX_E0204,
          span,
        });
      }
    };
    // 普通跨包调用边：取持有方到被调函数所在包的边（std 目标回退 std 依赖条目配额，关 D346）
    for (const [target, callSpan] of n.crossCallSites) {
      if (n.dropEdges.has(target)) continue;
      const edgeGrant = dropEdgeGrant(target.package, edgeMap, stdGrant, dropTables.stdPkgs);
      if (edgeGrant !== undefined) report(target.package, edgeGrant, target, callSpan, undefined);
    }
    // 析构边（返工 B4，core/04 §5.4）：取持有方到“提供该类型的直接依赖”的边——从被析构的类型展开到钩子，路径上经过的每个声明包
    // 只要是持有方的直接依赖（std 回退到 std 依赖条目），都按该边的授予核对；私有成员的钩子也算
    for (const [hook, info] of n.dropEdges) {
      for (const depPkg of info.via) {
        if (depPkg === n.package) continue;
        const edgeGrant = dropEdgeGrant(depPkg, edgeMap, stdGrant, dropTables.stdPkgs);
        if (edgeGrant !== undefined) report(depPkg, edgeGrant, hook, info.span, info);
      }
    }
  }
  // D133 计入点 7：`@tls static` 在线程退出时析构，其 DropEff 的能力须在声明包的授予内（全局 static 永不析构，不计）
  for (const m of pkg.modules) {
    const grant = pkg.grants.get(packageOf(m)) ?? new Set<string>();
    for (const it of coreOf(m.file).items) {
      if (it.kind !== "StaticDecl" || !it.attrs.some((a) => a.name === "tls")) continue;
      const eff = newDropEff();
      dropEffOf(it.type, dropCxOf(null, dropTables), eff);
      for (const g of eff.gaps) skip("E0204-dropeff", g === "external" ? "external" : "capability", `${it.span.file}:${it.span.startLine} [@tls static]`);
      const excess = [...hookTags(eff, sets, dropTables)].filter((t) => CAP_TAGS.has(t) && !grant.has(t));
      if (excess.length > 0) {
        diags.push({
          code: E0204,
          message: `@tls static ${it.name} 在线程退出时析构，经钩子引入能力 {${excess.join(", ")}}，超出包 ${pkgDisplayName(pkg, packageOf(m))} 的 allow_effects 授予 {${[...grant].join(", ")}}`,
          fixRecipe: FIX_E0204,
          span: it.span,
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
  // 返工 B3：impl 未覆写、继承 trait 默认体的方法——默认体里 `Self` 的析构按 `Self = impl 目标` 代入，超出 trait 声明包授予报在该 impl 上
  // （默认体自身的其余效果已在 trait 声明包按门禁 2 核对，这里只核对随 `Self` 实例化新引入的部分）
  for (const ctx of modCtx.values()) {
    for (const impl of ctx.impls) {
      if (impl.trait === "" || impl.decl.forType === null) continue;
      const tInfo = dropTables.traitDecls.get(impl.trait);
      if (tInfo === undefined) continue;
      const tGrant = pkg.grants.get(packageOf(tInfo.module)) ?? new Set<string>();
      const selfTy = impl.decl.forType;
      const implTps = new Set(impl.decl.typeParams.map((tp) => tp.name));
      for (const [mName, defNode] of tInfo.defaults) {
        if (impl.members.some((im) => im.decl.name === mName)) continue;
        const tags = new Set<string>();
        for (const dc of defNode.dropCalls) {
          const parts = dc.tp.split(".");
          if (parts[0] !== "Self") continue;
          const eff = newDropEff();
          dropEffOf(parts.length > 1 ? projOf(selfTy, parts.slice(1)) : selfTy, { ...dropCxOf(null, dropTables), tps: implTps }, eff);
          for (const t of hookTags(eff, sets, dropTables)) tags.add(t);
        }
        const excess = [...tags].filter((t) => CAP_TAGS.has(t) && !tGrant.has(t));
        if (excess.length === 0) continue;
        diags.push({
          code: E0506,
          message: `impl ${impl.trait.slice(impl.trait.lastIndexOf(":") + 1)} 继承的默认方法 ${mName} 在本 impl 上析构 Self 引入 {${excess.join(", ")}}，超出 trait 声明包 ${pkgDisplayName(pkg, packageOf(tInfo.module))} 的允许效果集 {${[...tGrant].join(", ")}}`,
          fixRecipe: FIX_E0506,
          span: impl.decl.span,
        });
      }
    }
  }
  const out = new Map<FnDecl, Set<string>>();
  const outSetCalls = new Map<FnDecl, readonly { readonly tpName: string; readonly method: string }[]>();
  const outDropCalls = new Map<FnDecl, readonly string[]>();
  for (const [n, s] of sets) {
    out.set(n.decl, s);
    if (n.boundCalls.length > 0) {
      outSetCalls.set(
        n.decl,
        n.boundCalls.map((bc) => ({ tpName: bc.tpName, method: bc.method })),
      );
    }
    if (n.dropCalls.length > 0) outDropCalls.set(n.decl, n.dropCalls.map((d) => d.tp));
  }
  const typeDropEff = new Map<string, ReadonlySet<string>>();
  for (const [key, d] of dropTables.decls) {
    if (d.kind === "ErrorDecl") continue;
    const ownAll = d.typeParams;
    const eff = newDropEff();
    dropEffOf({ kind: "TypeName", path: [d.name], segArgs: [ownAll.map((tp): TypeExpr => ({ kind: "TypeName", path: [tp.name], segArgs: [[]], span: d.span }))], declKey: key, declSegs: 1, span: d.span }, { ...dropCxOf(null, dropTables), tps: new Set(ownAll.map((tp) => tp.name)) }, eff);
    if (eff.hooks.length === 0) continue;
    typeDropEff.set(key, new Set([...hookTags(eff, sets, dropTables)].filter((t) => CAP_TAGS.has(t))));
  }
  return { diags, sets: out, setCalls: outSetCalls, dropCalls: outDropCalls, typeDropEff };
}

function hookLabel(hook: FnNode): string {
  const owner = hook.implDecl !== null ? keyOf(hook.implDecl.target) : (hook.ownerType ?? "");
  return `${owner.slice(owner.lastIndexOf(":") + 1)}.${hook.decl.name}`;
}

function dropWhatLabel(what: string): string {
  const labels: Record<string, string> = {
    scope: "作用域出口", exit: "提前出口", temp: "语句级临时值", overwrite: "覆写旧值", drop: "drop 语句", drops: "容器方法 drops(T)",
    construct: "构造点", residual: "消费型模式的剩余部分", forOwn: "for own 剩余元素", generic: "泛型实例化",
  };
  return labels[what] ?? what;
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
  return inferEffects(pkg, NO_SIGMA);
}
