// ============================================================================
// resolve/module_paths —— 模块路径的单一解析入口（S2.1b-4 D48 结构修复；surface/02 §4、§7 第 2、4、7 条）
//
// 蓝图可用（模块已装载）时，模块限定路径、成员导入名、`import` 本身都在这里逐段解析到蓝图里的声明；
// 蓝图不可用的模块才是“外部成员”（surface/02 §7 第 7 条）。resolver 用它报名字问题（`E0347` / `E0350`），
// 把解析结果交给 decl_check（`ModuleRef`），decl_check 不再自己解析一遍路径。
//
// 可见性（台账 D57）：`pub` 公开，`pkg` 仅同包，无修饰符是模块内私有（surface/02 §1、§4.3）。
//
// 解析结果只有四种：
//   unloaded  蓝图不可用——外部成员，不判
//   module    整条路径恰好是一个模块（不是值，也不是类型）
//   member    解析到模块里的一个声明（种类 + 声明），`rest` 是成员之后还没解析的段
//   missing   查不到，带一句说明（调用方报 E0347）
// ============================================================================

import { declKeyOf } from "../core/ast.ts";
import type { ImportDecl, ModuleFile, TopDecl } from "../core/ast.ts";

export type MemberKind = "fn" | "const" | "static" | "type" | "module";

export interface ModuleMember {
  readonly name: string;
  readonly kind: MemberKind;
  /** 声明所在的模块路径（`kind: "module"` 时是该子模块自己的路径） */
  readonly modPath: string;
  /** 声明节点；子模块没有 */
  readonly decl: TopDecl | null;
}

/** 包信息（台账 D57）：当前单元所在的包，和已装载各模块文件所属的包（`LoadedModule.pkgDir`）。没有包信息（单文件）时所有模块算不同包 */
export interface PackageInfo {
  readonly current: string | null;
  readonly of: ReadonlyMap<ModuleFile, string>;
}

export type PathResult =
  | { readonly kind: "unloaded" }
  | { readonly kind: "module"; readonly modPath: string }
  | { readonly kind: "member"; readonly member: ModuleMember; readonly rest: readonly string[] }
  | { readonly kind: "missing"; readonly message: string };

/** 交给 decl_check 的解析结果（挂在点分链最外层 FieldExpr 上） */
export interface ModuleRef {
  readonly member: ModuleMember;
  readonly rest: readonly string[];
}

export class ModulePaths {
  private readonly byPath = new Map<string, ModuleFile>();
  private readonly imports: readonly ImportDecl[];
  /** 末段 → 模块导入的路径集（`import a.b` 以末段 `b` 为名） */
  private readonly aliases = new Map<string, Set<string>>();
  private readonly memberCache = new Map<string, Map<string, ModuleMember>>();
  private readonly pkgs: PackageInfo;

  constructor(file: ModuleFile, blueprints: readonly ModuleFile[], loaded: readonly ModuleFile[], pkgs: PackageInfo = { current: null, of: new Map() }) {
    this.pkgs = pkgs;
    for (const f of [...loaded, ...blueprints]) {
      const mp = f.module !== null && f.module !== undefined ? f.module.path.join(".") : "";
      if (mp !== "" && !this.byPath.has(mp)) this.byPath.set(mp, f);
    }
    const imps: ImportDecl[] = [];
    for (const f of [...blueprints, file]) for (const d of f.items) if (d.kind === "ImportDecl" && d.path.length > 0) imps.push(d);
    this.imports = imps;
    const addAlias = (name: string, modPath: string): void => {
      const set = this.aliases.get(name) ?? new Set<string>();
      set.add(modPath);
      this.aliases.set(name, set);
    };
    for (const d of imps) {
      if (d.names === null) {
        addAlias(d.path[d.path.length - 1]!, d.path.join("."));
        continue;
      }
      // 成员导入引入的子模块（`import std.{io}`）与 `import std.io` 同走别名表（台账 D48 余项）
      const r = this.checkImport(d);
      for (const n of d.names) {
        if (r.kinds.get(n) !== "module" || r.modPath === null) continue;
        const m = this.members(r.modPath).get(n);
        if (m !== undefined) addAlias(n, m.modPath);
      }
    }
  }

  /** 模块 `modPath` 里一个声明（可见性 `vis`）对当前单元是否可见（surface/02 §1）：`pub` 都可见，`pkg` 仅同包，无修饰符（模块内私有）都不可见 */
  private canSee(vis: string | null | undefined, modPath: string): boolean {
    if (vis === "pub") return true;
    if (vis !== "pkg") return false;
    const f = this.byPath.get(modPath);
    const p = f === undefined ? undefined : this.pkgs.of.get(f);
    return this.pkgs.current !== null && p !== undefined && p === this.pkgs.current;
  }

  /** 根名下是否有已装载的模块（蓝图可用的包） */
  packageLoaded(root: string): boolean {
    for (const k of this.byPath.keys()) if (k === root || k.startsWith(`${root}.`)) return true;
    return false;
  }

  /** 以 `name` 为首段的名字可能指向的模块路径集合：末段别名，加“它是某个多段导入路径的首段”（包根本身）。多于一个即有歧义（E0350） */
  interpretations(name: string): ReadonlySet<string> {
    const out = new Set<string>(this.aliases.get(name) ?? []);
    if (this.imports.some((d) => d.path.length > 1 && d.path[0] === name)) out.add(name);
    return out;
  }

  /**
   * 以 `segs[0]` 开头的引用有歧义（E0350）：名字有多于一个解释（台账 D43 的末段同名、D51 的首段与别的导入的末段同名），
   * 并且引用本身没有写到能区分为止——沿着某个导入路径往下写（`shapes.util.size`，`import shapes.util`）就是那个导入的完整路径，不算歧义
   */
  ambiguous(segs: readonly string[]): boolean {
    return this.interpretations(segs[0]!).size > 1 && !this.continuesImportPath(segs);
  }

  /** `segs` 的前两段是某个多段导入路径的前两段（以 `segs[0]` 为首段的导入的完整路径写法） */
  private continuesImportPath(segs: readonly string[]): boolean {
    return segs.length >= 2 && this.imports.some((d) => d.path.length > 1 && d.path[0] === segs[0] && d.path[1] === segs[1]);
  }

  /** 导入路径里的任一段（限定路径的首段）：它们都按模块名登记（台账 D47） */
  isImportRoot(name: string): boolean {
    return this.imports.some((d) => d.path[0] === name);
  }

  /**
   * 模块里对当前单元可见的成员：`pub` 的声明、同包的 `pkg` 声明（台账 D57），加 `pub import` 门面重导出（子模块、成员）。
   * `all` 为真时不按可见性过滤，只给导入处区分“不存在”与“存在但不可见”用（后者归 E0504，不报 E0347）
   */
  members(modPath: string, seen: Set<string> = new Set(), all = false): ReadonlyMap<string, ModuleMember> {
    const cacheKey = all ? `*${modPath}` : modPath;
    const cached = this.memberCache.get(cacheKey);
    if (cached !== undefined) return cached;
    const out = new Map<string, ModuleMember>();
    const file = this.byPath.get(modPath);
    if (file === undefined || seen.has(modPath)) return out;
    seen.add(modPath);
    for (const it of file.items) {
      const kind = declKind(it);
      if (kind !== null) {
        const d = it as { name: string; vis?: string | null };
        if ((all || this.canSee(d.vis, modPath)) && !out.has(d.name)) out.set(d.name, { name: d.name, kind, modPath, decl: it });
      } else if (it.kind === "ImportDecl" && it.isPub) {
        const p = it.path.join(".");
        if (it.names === null) {
          const last = it.path[it.path.length - 1]!;
          if (this.byPath.has(p) && !out.has(last)) out.set(last, { name: last, kind: "module", modPath: p, decl: null });
        } else {
          for (const n of it.names) {
            const m = this.byPath.has(p) ? this.members(p, seen, all).get(n) : undefined;
            if (m !== undefined && !out.has(n)) out.set(n, m);
          }
        }
      }
    }
    seen.delete(modPath);
    this.memberCache.set(cacheKey, out);
    return out;
  }

  /** 从已解析的模块 `modPath` 出发，按 `segs[i..]` 逐段下钻到第一个非模块成员 */
  private descend(modPath: string, segs: readonly string[], i: number): PathResult {
    let cur = modPath;
    for (let k = i; k < segs.length; k++) {
      const name = segs[k]!;
      const m = this.members(cur).get(name);
      if (m === undefined) return { kind: "missing", message: `模块 \`${cur}\` 没有可见成员 \`${name}\`` };
      if (m.kind === "module") { cur = m.modPath; continue; }
      return { kind: "member", member: m, rest: segs.slice(k + 1) };
    }
    return { kind: "module", modPath: cur };
  }

  /** 某个导入路径以 `parts` 为前缀（含相等） */
  private importExtends(parts: readonly string[]): boolean {
    return this.imports.some((d) => d.path.length >= parts.length && parts.every((x, i) => d.path[i] === x));
  }

  /**
   * 模块限定路径（首段是模块名）的解析：
   * - 首段是某个模块导入的末段（别名）：从那个模块下钻（门面模块经 `pub import` 重导出子模块与成员）；
   * - 否则首段是导入路径的首段（包根）：路径必须沿某个导入路径走（导入路径的完整限定，台账 D43），走完导入路径后从该模块下钻；
   *   没有导入的路径不能借门面绕过（只导入了 `std.io`，`std.fs.read` 不合法）。
   * 蓝图不可用（没有已装载的模块）一律 `unloaded`，是 surface/02 §7 第 7 条的外部成员。
   */
  resolve(segs: readonly string[]): PathResult {
    const root = segs[0]!;
    const aliasPaths = this.aliases.get(root);
    if (aliasPaths !== undefined && !(aliasPaths.size === 1 && this.interpretations(root).size > 1 && this.continuesImportPath(segs))) {
      if (aliasPaths.size !== 1) return { kind: "unloaded" }; // 歧义由调用方报 E0350
      const p = [...aliasPaths][0]!;
      if (!this.byPath.has(p)) return { kind: "unloaded" }; // 蓝图不可用，或导入处已报
      return this.descend(p, segs, 1);
    }
    let cur = root;
    for (let i = 1; i < segs.length; i++) {
      const next = `${cur}.${segs[i]}`;
      if (!this.importExtends(next.split("."))) {
        return this.packageLoaded(root) ? { kind: "missing", message: `路径 \`${next}\` 没有导入` } : { kind: "unloaded" };
      }
      cur = next;
      if (this.imports.some((d) => d.path.join(".") === cur)) {
        if (i === segs.length - 1) return { kind: "module", modPath: cur }; // 整条路径就是导入的模块（蓝图可不可用都不是值）
        if (!this.byPath.has(cur)) return { kind: "unloaded" };
        return this.descend(cur, segs, i + 1);
      }
    }
    return { kind: "module", modPath: cur };
  }

  /** 导入处的检查（蓝图可用时）：模块路径存在、成员导入的名字存在；返回每个问题的说明。成员导入同时给出解析出的种类 */
  checkImport(d: ImportDecl): { readonly problems: readonly string[]; readonly kinds: ReadonlyMap<string, MemberKind>; readonly modPath: string | null; readonly members: ReadonlyMap<string, ModuleMember> } {
    const problems: string[] = [];
    const kinds = new Map<string, MemberKind>();
    const found = new Map<string, ModuleMember>();
    const root = d.path[0]!;
    if (!this.packageLoaded(root)) return { problems, kinds, modPath: null, members: found }; // 蓝图不可用：外部成员，不判
    const p = d.path.join(".");
    let modPath: string | null = this.byPath.has(p) ? p : null;
    if (modPath === null) {
      // 路径可能经门面重导出（`import std.io` 之外的写法）：从根模块下钻
      const r = this.byPath.has(root) && d.path.length > 1 ? this.descend(root, d.path, 1) : null;
      if (r !== null && r.kind === "module") modPath = r.modPath;
    }
    if (modPath === null) {
      problems.push(`包 \`${root}\` 里没有模块 \`${d.path.slice(1).join(".") || root}\``);
      return { problems, kinds, modPath: null, members: found };
    }
    for (const n of d.names ?? []) {
      const m = this.members(modPath).get(n);
      if (m !== undefined) { kinds.set(n, m.kind); found.set(n, m); }
      // 存在但不可见（私有、跨包的 pkg）：归导入处的 E0504（checkModuleGraph），这里不再报 E0347（设计 §10 裁定 4）
      else if (!this.members(modPath, new Set(), true).has(n)) problems.push(`模块 \`${modPath}\` 没有可见成员 \`${n}\``);
    }
    return { problems, kinds, modPath, members: found };
  }

  /** 成员的类型身份键（设计 §3.3）：声明所在模块 + 声明名；`pub import` 重导出的成员沿用源模块的 `ModuleMember`，所以键是源模块的 */
  keyOfMember(m: ModuleMember): string {
    return declKeyOf(m.modPath, m.name);
  }

  /**
   * 未装载（蓝图不可用）模块上的类型键（设计 §3.4）：首段若是某个整模块导入的末段，先换成那个导入的完整路径再接其余各段，
   * 所以 `import geo.shapes` 之后 `shapes.Point` 与 `geo.shapes.Point` 同键 `?geo.shapes.Point`
   */
  unloadedKey(segs: readonly string[]): string {
    const aliasPaths = this.aliases.get(segs[0]!);
    if (aliasPaths !== undefined && aliasPaths.size === 1) return `?${[[...aliasPaths][0]!, ...segs.slice(1)].join(".")}`;
    return `?${segs.join(".")}`;
  }
}

function declKind(it: TopDecl): MemberKind | null {
  switch (it.kind) {
    case "FnDecl": return "fn";
    case "ConstDecl": return "const";
    case "StaticDecl": return "static";
    case "StructDecl": case "EnumDecl": case "ErrorDecl": case "TraitDecl": case "TypeAliasDecl": return "type";
    default: return null;
  }
}
