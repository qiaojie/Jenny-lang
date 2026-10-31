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

import type {
  Block,
  Expr,
  FnDecl,
  ImplDecl,
  ModuleFile,
  Stmt,
  TopDecl,
  TypeExpr,
} from "../frontend/surface_ast.ts";
import type { SourceSpan } from "../frontend/span.ts";
import { packageOf, pkgDisplayName, type LoadedModule, type LoadedPackage, type PkgDiag } from "../module/package.ts";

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
  for (const it of m.file.items) if (it.kind === "ImportCDecl") out.add(it.alias);
  return out;
}

// ---------------------------------------------------------------------------
// 函数节点收集
// ---------------------------------------------------------------------------

interface FnNode {
  readonly decl: FnDecl;
  readonly module: LoadedModule;
  readonly package: string;
  readonly local: Set<string>; // 本函数自身引入的标签
  readonly sites: Map<string, SourceSpan>; // 标签 → 首个引入点
  readonly stdSites: Map<string, SourceSpan>; // std 别名引入的标签 → 引入点（dep 条目授予校验）
  readonly crossCallSites: Map<FnNode, SourceSpan>; // 跨包调用目标 → 调用点 span（跨包双重门禁 Gate 1）
  readonly full: FnNode[]; // 全量传播边（调用/fn 值/闭包）
  readonly domain: FnNode[]; // 域事实传播边（dyn 擦除）
}

function addSite(node: FnNode, tag: string, span: SourceSpan): void {
  node.local.add(tag);
  if (!node.sites.has(tag)) node.sites.set(tag, span);
}

function addFullEdge(node: FnNode, target: FnNode, span: SourceSpan): void {
  if (target === node) return;
  node.full.push(target);
  if (target.package !== node.package && !node.crossCallSites.has(target)) {
    node.crossCallSites.set(target, span);
  }
}

interface ModCtx {
  readonly aliases: Map<string, Alias>;
  readonly cAliases: Set<string>;
  readonly fns: Map<string, FnNode>; // 本模块顶层 fn
  readonly methods: Map<string, FnNode[]>; // 本模块方法名 → 节点
  readonly allMethods: Map<string, FnNode[]>; // 全装载闭包方法名 → 节点并集（跨模块/包保守近似）
  readonly impls: { readonly decl: ImplDecl; readonly trait: string; readonly members: FnNode[] }[];
  readonly tls: Set<string>;
  readonly fnByName: Map<string, FnNode>; // 跨模块：member 别名解析
}

/** 收集模块里的全部函数节点（顶层 fn + impl/trait 成员 + static 初始化伪节点） */
function collectNodes(pkg: LoadedPackage): {
  nodes: FnNode[];
  modCtx: Map<LoadedModule, ModCtx>;
} {
  const nodes: FnNode[] = [];
  const modCtx = new Map<LoadedModule, ModCtx>();
  const allMethods = new Map<string, FnNode[]>();
  const tlsNames = new Set<string>();
  for (const m of pkg.modules) {
    for (const it of m.file.items) {
      if (it.kind === "StaticDecl" && it.attrs.some((a) => a.name === "tls")) tlsNames.add(it.name);
    }
  }
  for (const m of pkg.modules) {
    const ctx: ModCtx = {
      aliases: aliasTable(pkg, m),
      cAliases: cAliasTable(pkg, m),
      fns: new Map(),
      methods: new Map(),
      allMethods,
      impls: [],
      tls: tlsNames,
      fnByName: new Map(),
    };
    const subMod = m.module.startsWith("std.") ? (m.module.split(".")[1] ?? "") : "";
    const stdIntrinsicCap = STD_TAGS.get(subMod);
    const mk = (decl: FnDecl): FnNode => {
      const n: FnNode = {
        decl,
        module: m,
        package: packageOf(m),
        local: new Set(),
        sites: new Map(),
        stdSites: new Map(),
        crossCallSites: new Map(),
        full: [],
        domain: [],
      };
      if (stdIntrinsicCap !== undefined) {
        n.local.add(stdIntrinsicCap);
        n.sites.set(stdIntrinsicCap, decl.span);
      }
      nodes.push(n);
      return n;
    };
    for (const it of m.file.items) {
      if (it.kind === "FnDecl") {
        const n = mk(it);
        ctx.fns.set(it.name, n);
        ctx.fnByName.set(it.name, n);
      } else if (it.kind === "ImplDecl" || it.kind === "TraitDecl") {
        const trait = it.kind === "ImplDecl" ? it.target.path.join(".") : it.name;
        const members: FnNode[] = [];
        for (const mem of it.members) {
          if (mem.kind !== "FnDecl") continue;
          const n = mk(mem);
          members.push(n);
          const arr = ctx.methods.get(mem.name) ?? [];
          arr.push(n);
          ctx.methods.set(mem.name, arr);
        }
        if (it.kind === "ImplDecl") ctx.impls.push({ decl: it, trait, members });
      }
    }
    modCtx.set(m, ctx);
  }
  // 全装载闭包方法并集（B3′：跨包方法调用按同名并集并入——接收者静态型不可解时保守全并）
  for (const ctx of modCtx.values()) {
    for (const [name, arr] of ctx.methods) {
      const acc = allMethods.get(name) ?? [];
      acc.push(...arr);
      allMethods.set(name, acc);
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
// 体扫描：局部事实 + 边
// ---------------------------------------------------------------------------

function scanExpr(node: FnNode, ctx: ModCtx, all: Map<LoadedModule, ModCtx>, pkg: LoadedPackage, x: Expr | null, masked: ReadonlySet<string>): void {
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
        if (target !== undefined) addFullEdge(node, target, x.span);
        const a = ctx.aliases.get(cal.name);
        if (a !== undefined && a.kind === "std") {
          site(a.tag, x.span);
          if (!node.stdSites.has(a.tag)) node.stdSites.set(a.tag, x.span);
        }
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
            if (target !== undefined) addFullEdge(node, target, x.span);
          }
        } else {
          // 方法调用：全装载闭包同名方法并集（保守近似——接收者类型解析不出时跨模块/包传播不丢边）
          for (const target of ctx.allMethods.get(cal.name) ?? []) addFullEdge(node, target, x.span);
        }
      }
      scanExpr(node, ctx, all, pkg, cal, masked);
      for (const a of x.args) scanExpr(node, ctx, all, pkg, a.value, masked);
      return;
    }
    case "FieldExpr": {
      // 值位置的限定名（M-K5-06）：import c 别名成员 → Unsafe + [ffi].effects；模块别名成员 → fn 值转换边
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
      } else if (root !== null) {
        // 接收者上的字段读取不是调用——方法值形态 obj.m 按同名并集并入
        for (const target of ctx.allMethods.get(x.name) ?? []) addFullEdge(node, target, x.span);
      }
      for (const v of Object.values(x)) {
        if (v !== null && typeof v === "object" && !Array.isArray(v) && "kind" in v) {
          const k = (v as { kind: string }).kind;
          if (k.endsWith("Expr")) scanExpr(node, ctx, all, pkg, v as Expr, masked);
        }
      }
      return;
    }
    case "IdentExpr": {
      // 函数值/成员值引用（M-K5-06：fn 值转换点并入被转换体推导集）
      const target = ctx.fnByName.get(x.name);
      if (target !== undefined) addFullEdge(node, target, x.span);
      if (ctx.tls.has(x.name)) site("AccessDomainLocal", x.span);
      return;
    }
    case "NewExpr":
      if (x.head.ctor === "gc") site("AllocGC", x.span);
      else if (x.head.ctor === "handle") site("AllocHandle", x.span);
      break;
    case "ClosureExpr":
      // 闭包构造点：体事实直接并入外函数（M-K5-06）
      if (x.body.kind === "Block") scanBlock(node, ctx, all, pkg, x.body, masked);
      else scanExpr(node, ctx, all, pkg, x.body, masked);
      return;
    default:
      break;
  }
  for (const v of Object.values(x)) {
    if (v !== null && typeof v === "object" && !Array.isArray(v) && "kind" in v) {
      const k = (v as { kind: string }).kind;
      if (k.endsWith("Expr")) scanExpr(node, ctx, all, pkg, v as Expr, masked);
      else if (k === "Block") scanBlock(node, ctx, all, pkg, v as Block, masked);
    } else if (Array.isArray(v)) {
      for (const it of v) {
        if (it !== null && typeof it === "object" && "kind" in it) {
          const k = (it as { kind: string }).kind;
          if (k === "CallArg") scanExpr(node, ctx, all, pkg, (it as { value: Expr }).value, masked);
          else if (k.endsWith("Expr")) scanExpr(node, ctx, all, pkg, it as Expr, masked);
        }
      }
    }
  }
}

function rootIdent(x: Expr): string | null {
  return x.kind === "IdentExpr" ? x.name : null;
}

function scanBlock(node: FnNode, ctx: ModCtx, all: Map<LoadedModule, ModCtx>, pkg: LoadedPackage, b: Block, masked: ReadonlySet<string>): void {
  for (const s of b.stmts) scanStmt(node, ctx, all, pkg, s, masked);
  if (b.tail !== null) scanExpr(node, ctx, all, pkg, b.tail, masked);
}

function dynTraitsOf(t: TypeExpr): string[] {
  if (t.kind === "TypeDyn") return [t.target.path.join(".")];
  return [];
}

function scanTypeAnn(node: FnNode, ctx: ModCtx, t: TypeExpr | null): void {
  if (t === null) return;
  for (const traitName of dynTraitsOf(t)) {
    for (const impl of ctx.impls) {
      if (impl.trait === traitName) for (const mem of impl.members) node.domain.push(mem);
    }
  }
}

function scanStmt(node: FnNode, ctx: ModCtx, all: Map<LoadedModule, ModCtx>, pkg: LoadedPackage, s: Stmt, masked: ReadonlySet<string>): void {
  switch (s.kind) {
    case "ValStmt":
    case "VarStmt":
      scanTypeAnn(node, ctx, s.typeAnn);
      scanExpr(node, ctx, all, pkg, s.value, masked);
      return;
    case "MaskStmt": {
      const nextMask = new Set(masked);
      for (const cap of s.capabilities) nextMask.add(cap);
      scanBlock(node, ctx, all, pkg, s.body, nextMask);
      return;
    }
    case "UncheckStmt":
    case "RcheckStmt":
      scanBlock(node, ctx, all, pkg, s.body, masked);
      return;
    default:
      for (const v of Object.values(s)) {
        if (v !== null && typeof v === "object" && !Array.isArray(v) && "kind" in v) {
          const k = (v as { kind: string }).kind;
          if (k.endsWith("Expr")) scanExpr(node, ctx, all, pkg, v as Expr, masked);
          else if (k === "Block") scanBlock(node, ctx, all, pkg, v as Block, masked);
        }
      }
  }
}

function scanNode(node: FnNode, ctx: ModCtx, all: Map<LoadedModule, ModCtx>, pkg: LoadedPackage): void {
  const d = node.decl;
  const masked = new Set<string>(d.mask ?? []);
  if (d.body !== null) scanBlock(node, ctx, all, pkg, d.body, masked);
}

// ---------------------------------------------------------------------------
// 不动点传播与诊断
// ---------------------------------------------------------------------------

export interface EffectReport {
  readonly diags: PkgDiag[];
  readonly sets: Map<FnDecl, Set<string>>;
}

export function inferEffects(pkg: LoadedPackage): EffectReport {
  const { nodes, modCtx } = collectNodes(pkg);
  for (const n of nodes) scanNode(n, modCtx.get(n.module)!, modCtx, pkg);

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
        m.file.items.some((it) => it.kind === "TraitDecl" && it.name === impl.trait),
      );
      if (traitMod === undefined) continue;
      const tGrant = pkg.grants.get(packageOf(traitMod)) ?? new Set<string>();
      const set = sets.get(n)!;
      const excess = [...set].filter((t) => CAP_TAGS.has(t) && !tGrant.has(t));
      if (excess.length > 0) {
        diags.push({
          code: E0506,
          message: `impl ${impl.trait} 成员 ${n.decl.name} 推导效果集含 {${excess.join(", ")}}，超出 trait 声明包 ${pkgDisplayName(pkg, packageOf(traitMod))} 的允许效果集 {${[...tGrant].join(", ")}}`,
          fixRecipe: FIX_E0506,
          span: n.decl.span,
        });
      }
    }
  }
  const out = new Map<FnDecl, Set<string>>();
  for (const [n, s] of sets) out.set(n.decl, s);
  return { diags, sets: out };
}

/** 供 jenny.ts run/drive 的便捷入口：单文件伪包 */
export function inferSingle(file: ModuleFile): EffectReport {
  const fake: LoadedModule = {
    path: file.items[0]?.span.file ?? "<mem>",
    module: file.items.find((i) => i.kind === "ModuleDecl")?.path.join(".") ?? "",
    file,
    isBlueprint: false,
    pkgDir: "",
  };
  const pkg: LoadedPackage = {
    rootDir: "",
    entry: fake,
    modules: [fake],
    byPath: new Map([[fake.module, fake]]),
    edges: new Map(),
    cAliases: new Set(file.items.filter((i) => i.kind === "ImportCDecl").map((i) => i.alias)),
    grants: new Map(),
    depGrants: new Map(),
    rootPkgName: "<single>",
    manifestDiags: [],
  };
  return inferEffects(pkg);
}
