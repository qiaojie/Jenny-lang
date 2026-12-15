// ============================================================================
// resolve/module_paths —— 模块路径的单一解析入口（S2.1b-4 D48 结构修复；surface/02 §4、§7 第 2、4、7 条）
//
// 蓝图可用（模块已装载）时，模块限定路径、成员导入名、`import` 本身都在这里逐段解析到蓝图里的声明；
// 蓝图不可用的模块才是“外部成员”（surface/02 §7 第 7 条）。resolver 用它报名字问题（`E0347` / `E0350`），
// 把解析结果交给 decl_check（`DeclRef`），decl_check 不再自己解析一遍路径。
//
// 可见性（台账 D57）：`pub` 公开，`pkg` 仅同包，无修饰符是模块内私有（surface/02 §1、§4.3）。
//
// 模块身份（S2.1c T3b，设计 §2.3）：模块用包级模块键 `<pkg_id>::<mod_path>` 区分，不用裸模块路径；源码里写的导入路径由调用方包的
// 名字空间（PackageScope）解析：本包自有模块、本包 [dependencies] 声明的别名、内置 std。
//
// 解析结果只有四种：
//   unloaded  蓝图不可用——外部成员，不判
//   module    整条路径恰好是一个模块（不是值，也不是类型）
//   member    解析到模块里的一个声明（种类 + 声明），`rest` 是成员之后还没解析的段
//   missing   查不到，带一句说明（调用方报 E0347）
// ============================================================================

import { declKeyOf, decodeSpunModPrefix, moduleKeyOf, splitPkgModKey } from "../core/ast.ts";
import type { ImportDecl, ModuleFile, TopDecl } from "../core/ast.ts";

export type MemberKind = "fn" | "const" | "static" | "type" | "module";

/**
 * 模块间可见性单一判定（surface/02 §1、§1.1，P-26 / 台账 D61）：
 * - `pub`：全包可见；
 * - 同模块（`defModKey === useModKey`）：私有与 `pkg` 均可见；
 * - `pkg`：仅同包可见（严格比较非空 `pkg_id`；无清单单文件模式下 `pkg_id === ""` 不视为同包；生成期 `sharedPackage` 豁免）；
 * - 无修饰符（模块内私有）：跨模块不可见。
 */
export function canSeeInModule(
  vis: string | null | undefined,
  defModKey: string,
  useModKey: string,
  sharedPackage = false,
): boolean {
  if (vis === "pub") return true;
  if (defModKey === useModKey) return true;
  if (vis !== "pkg") return false;
  if (sharedPackage) return true;
  const dPkg = splitPkgModKey(defModKey).pkgId;
  const uPkg = splitPkgModKey(useModKey).pkgId;
  return dPkg !== "" && dPkg === uPkg;
}

export interface ModuleMember {
  readonly name: string;
  readonly kind: MemberKind;
  /** 声明所在模块的包级模块键（`<pkg_id>::<mod_path>`；`kind: "module"` 时是该子模块自己的键）。`pub import` 重导出后仍是定义处的键 */
  readonly modKey: string;
  /** 声明节点；子模块没有 */
  readonly decl: TopDecl | null;
}

/** 导入路径在某个包的名字空间里的解析结果（装载器的 `resolveImportInPkg` 转成 Core 文件后交给名字解析） */
export type ScopeResolution =
  | { readonly kind: "module"; readonly file: ModuleFile }
  | { readonly kind: "unloaded" }
  | { readonly kind: "missing"; readonly message: string; readonly undeclaredRoot?: true };

/**
 * 包作用域：`import` 路径只在调用方包的名字空间里解析（设计 §2.3）。没有包信息（单文件检查）时用 `flatScope`，
 * 按已知模块头的点分路径查，查不到的外部路径是蓝图不可用的外部成员
 */
export interface PackageScope {
  /** 生成用：所有输入算同一个包，`pkg` 可见性不拦（运行期不判可见性） */
  readonly sharedPackage?: boolean;
  readonly resolveImport: (callerPkgId: string, path: readonly string[]) => ScopeResolution;
}

/** 没有包图时的作用域：已知文件按 `module` 头的点分路径查（单文件、单元测试直接调用名字解析的场景） */
export function flatScope(files: readonly ModuleFile[]): PackageScope {
  const byPath = new Map<string, ModuleFile>();
  for (const f of files) {
    const mp = f.module !== null && f.module !== undefined ? f.module.path.join(".") : "";
    if (mp !== "" && !byPath.has(mp)) byPath.set(mp, f);
  }
  return {
    resolveImport: (_caller, path) => {
      const hit = byPath.get(path.join("."));
      if (hit !== undefined) return { kind: "module", file: hit };
      const root = path[0]!;
      for (const k of byPath.keys()) {
        if (k === root || k.startsWith(`${root}.`)) return { kind: "missing", message: `包 \`${root}\` 里没有模块 \`${path.slice(1).join(".") || root}\`` };
      }
      return { kind: "unloaded" };
    },
  };
}

export type PathResult =
  | { readonly kind: "unloaded" }
  | { readonly kind: "module"; readonly modKey: string | null }
  | { readonly kind: "member"; readonly member: ModuleMember; readonly rest: readonly string[] }
  | { readonly kind: "missing"; readonly message: string };

/** 交给 decl_check 的解析结果（挂在点分链最外层 FieldExpr 上） */
export interface DeclRef {
  readonly member: ModuleMember;
  readonly rest: readonly string[];
}

export class ModulePaths {
  /** 已知模块文件：包级模块键 → 文件（只收有 `module` 头的；没头的模块不能被导入）。同一个模块可有多个文件（同干配对的 `.jni` 蓝图与 `.jn` 实现分别装载，生成时就是这样），成员取各文件的并集 */
  private readonly byKey = new Map<string, ModuleFile[]>();
  private readonly imports: readonly ImportDecl[];
  /** 末段 → 模块导入的路径集（`import a.b` 以末段 `b` 为名） */
  private readonly aliases = new Map<string, Set<string>>();
  /** 成员导入引入的子模块（`import std.{io}`）：别名路径 → 文件（这类别名没有写在源码里的完整导入路径） */
  private readonly aliasFiles = new Map<string, ModuleFile>();
  private readonly memberCache = new Map<string, Map<string, ModuleMember>>();
  private readonly scope: PackageScope;
  /** 当前单元所在的包；没有包信息（单文件）时 null，此时所有模块算不同包 */
  private readonly currentPkg: string | null;
  private readonly currentModKey: string;

  constructor(file: ModuleFile, blueprints: readonly ModuleFile[], loaded: readonly ModuleFile[], scope?: PackageScope) {
    this.currentPkg = file.pkgId ?? null;
    this.currentModKey = moduleKeyOf(file);
    this.scope = scope ?? flatScope([...loaded, ...blueprints]);
    for (const f of [...loaded, ...blueprints]) this.register(f);
    // 也登记被检文件自身及同键蓝图/宿主（含无 module 头的单文件 `<main>`），供 `.spun` 绝对限定路径 `__jn_mod$<enc>` 解析回同模块成员
    const selfKey = moduleKeyOf(file);
    const selfFiles = this.byKey.get(selfKey) ?? [];
    for (const bp of blueprints) {
      if (moduleKeyOf(bp) === selfKey && !selfFiles.includes(bp)) selfFiles.push(bp);
    }
    if (!selfFiles.includes(file)) selfFiles.push(file);
    this.byKey.set(selfKey, selfFiles);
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
        if (r.kinds.get(n) !== "module" || r.modKey === null) continue;
        const m = this.members(r.modKey).get(n);
        const f = m !== undefined ? this.byKey.get(m.modKey)?.[0] : undefined;
        if (m !== undefined && f !== undefined) {
          const shown = splitPkgModKey(m.modKey).modPath;
          this.aliasFiles.set(shown, f);
          addAlias(n, shown);
        }
      }
    }
  }

  /** 登记一个已知模块文件（有 `module` 头的才可被导入）；返回它的包级模块键 */
  private register(f: ModuleFile): string {
    const key = moduleKeyOf(f);
    if (f.module !== null && f.module !== undefined) {
      const files = this.byKey.get(key) ?? [];
      if (!files.includes(f)) files.push(f);
      this.byKey.set(key, files);
    }
    return key;
  }

  /** 按调用方包 `callerPkg` 的名字空间解析一条写在源码里的导入路径 */
  private resolveIn(callerPkg: string, path: readonly string[]): ScopeResolution {
    const r = this.scope.resolveImport(callerPkg, path);
    if (r.kind === "module") this.register(r.file);
    return r;
  }

  /** 当前单元自己的导入路径（写在当前文件或它的配对蓝图里）→ 文件；蓝图不可用返回 null */
  private fileOfWritten(dotted: string): ModuleFile | null {
    const alias = this.aliasFiles.get(dotted);
    if (alias !== undefined) return alias;
    const r = this.resolveIn(this.currentPkg ?? "", dotted.split("."));
    return r.kind === "module" ? r.file : null;
  }

  /** 文件 `f` 里的声明 / 重导出对当前单元是否可见（surface/02 §1）：`pub` 都可见，`pkg` 仅同包，无修饰符（模块内私有）都不可见 */
  private canSee(vis: string | null | undefined, f: ModuleFile): boolean {
    if (vis === "pub") return true;
    if (vis !== "pkg") return false;
    if (this.scope.sharedPackage === true) return true;
    return this.currentPkg !== null && f.pkgId !== undefined && f.pkgId === this.currentPkg;
  }

  /** 根名下是否有蓝图可用的包（解析不是“蓝图不可用的外部模块”）：有清单的包里未声明的根名也算（那是 E0347，不是外部成员） */
  packageLoaded(root: string): boolean {
    const r = this.scope.resolveImport(this.currentPkg ?? "", [root]);
    // 未声明的根名（不是本包模块、依赖别名或 std）不是“有蓝图的包”：`import c` 的别名、局部名等走原来的外部 / 未导入路径；导入语句本身仍由 checkImport 报 E0347
    return r.kind === "module" || (r.kind === "missing" && r.undeclaredRoot !== true);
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
  members(modKey: string, seen: Set<string> = new Set(), all = false): ReadonlyMap<string, ModuleMember> {
    const cacheKey = all ? `*${modKey}` : modKey;
    const cached = this.memberCache.get(cacheKey);
    if (cached !== undefined) return cached;
    const out = new Map<string, ModuleMember>();
    const files = this.byKey.get(modKey);
    if (files === undefined || seen.has(modKey)) return out;
    seen.add(modKey);
    for (const file of files) for (const it of file.items) {
      const kind = declKind(it);
      if (kind !== null) {
        const d = it as { name: string; vis?: string | null };
        if ((all || this.canSee(d.vis, file)) && !out.has(d.name)) out.set(d.name, { name: d.name, kind, modKey, decl: it });
      } else if (it.kind === "ImportDecl" && it.isPub) {
        // 重导出的路径写在定义它的模块里，在那个模块所属包的名字空间里解析
        const r = this.resolveIn(file.pkgId ?? "", it.path);
        if (r.kind !== "module") continue;
        const tKey = moduleKeyOf(r.file);
        if (it.names === null) {
          const last = it.path[it.path.length - 1]!;
          if (!out.has(last)) out.set(last, { name: last, kind: "module", modKey: tKey, decl: null });
        } else {
          for (const n of it.names) {
            const m = this.members(tKey, seen, all).get(n);
            if (m !== undefined && !out.has(n)) out.set(n, m);
          }
        }
      }
    }
    seen.delete(modKey);
    this.memberCache.set(cacheKey, out);
    return out;
  }

  /** 从已解析的模块 `modKey` 出发，按 `segs[i..]` 逐段下钻到第一个非模块成员 */
  private descend(modKey: string, segs: readonly string[], i: number): PathResult {
    let cur = modKey;
    for (let k = i; k < segs.length; k++) {
      const name = segs[k]!;
      const m = this.members(cur).get(name);
      if (m === undefined) return { kind: "missing", message: `模块 \`${splitPkgModKey(cur).modPath}\` 没有可见成员 \`${name}\`` };
      if (m.kind === "module") { cur = m.modKey; continue; }
      return { kind: "member", member: m, rest: segs.slice(k + 1) };
    }
    return { kind: "module", modKey: cur };
  }

  /** 某个导入路径以 `parts` 为前缀（含相等） */
  private importExtends(parts: readonly string[]): boolean {
    return this.imports.some((d) => d.path.length >= parts.length && parts.every((x, i) => d.path[i] === x));
  }

  /**
   * `.spun` 绝对模块限定路径解析（P-30 F.6 #1：`__jn_mod$<enc>.<name>...`）：
   * 不依赖调用方 `import`，直接按包级模块键查表，并以模板定义模块 `viewerModKey` 的可见性视角校验成员可见性。
   */
  resolveSpunAbsolute(segs: readonly string[], viewerModKey: string | null): PathResult {
    const targetModKey = decodeSpunModPrefix(segs[0]!);
    if (targetModKey === null) return { kind: "missing", message: `非法的 .spun 绝对模块前缀 \`${segs[0]}\`` };
    if (!this.byKey.has(targetModKey)) {
      return { kind: "missing", message: `未装载的 .spun 目标模块 \`${targetModKey}\`` };
    }
    if (segs.length === 1) return { kind: "module", modKey: targetModKey };
    const effectiveViewer = viewerModKey ?? (this.currentPkg !== null ? `${this.currentPkg}::` : "");
    let cur = targetModKey;
    for (let k = 1; k < segs.length; k++) {
      const name = segs[k]!;
      const m = this.members(cur, new Set(), true).get(name);
      if (m === undefined) {
        return { kind: "missing", message: `模块 \`${splitPkgModKey(cur).modPath}\` 没有成员 \`${name}\`` };
      }
      const vis = m.decl !== null && "vis" in m.decl ? (m.decl as { vis?: string | null }).vis : "pub";
      const visibleToDef = canSeeInModule(vis, m.modKey, effectiveViewer, this.scope.sharedPackage === true);
      const visibleToCaller = canSeeInModule(vis, m.modKey, this.currentModKey, this.scope.sharedPackage === true);
      if (!visibleToDef && !visibleToCaller) {
        return { kind: "missing", message: `模块 \`${splitPkgModKey(cur).modPath}\` 的成员 \`${name}\` 对当前模板不可见` };
      }
      if (m.kind === "module") { cur = m.modKey; continue; }
      return { kind: "member", member: m, rest: segs.slice(k + 1) };
    }
    return { kind: "module", modKey: cur };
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
      const f = this.fileOfWritten([...aliasPaths][0]!);
      if (f === null) return { kind: "unloaded" }; // 蓝图不可用，或导入处已报
      return this.descend(this.register(f), segs, 1);
    }
    let cur = root;
    for (let i = 1; i < segs.length; i++) {
      const next = `${cur}.${segs[i]}`;
      if (!this.importExtends(next.split("."))) {
        return this.packageLoaded(root) ? { kind: "missing", message: `路径 \`${next}\` 没有导入` } : { kind: "unloaded" };
      }
      cur = next;
      if (this.imports.some((d) => d.path.join(".") === cur)) {
        const f = this.fileOfWritten(cur);
        if (i === segs.length - 1) return { kind: "module", modKey: f !== null ? this.register(f) : null }; // 整条路径就是导入的模块（蓝图可不可用都不是值）
        if (f === null) return { kind: "unloaded" };
        return this.descend(this.register(f), segs, i + 1);
      }
    }
    return { kind: "module", modKey: null };
  }

  /** 导入处的检查（蓝图可用时）：模块路径存在、成员导入的名字存在；返回每个问题的说明。成员导入同时给出解析出的种类 */
  checkImport(d: ImportDecl): { readonly problems: readonly string[]; readonly kinds: ReadonlyMap<string, MemberKind>; readonly modKey: string | null; readonly members: ReadonlyMap<string, ModuleMember> } {
    const problems: string[] = [];
    const kinds = new Map<string, MemberKind>();
    const found = new Map<string, ModuleMember>();
    const root = d.path[0]!;
    const res = this.resolveIn(this.currentPkg ?? "", d.path);
    if (res.kind === "unloaded") return { problems, kinds, modKey: null, members: found }; // 蓝图不可用：外部成员，不判
    let modKey: string | null = res.kind === "module" ? this.register(res.file) : null;
    if (modKey === null && d.path.length > 1) {
      // 路径可能经门面重导出（`import std.io` 之外的写法）：从根模块下钻
      const rootRes = this.resolveIn(this.currentPkg ?? "", [root]);
      const r = rootRes.kind === "module" ? this.descend(this.register(rootRes.file), d.path, 1) : null;
      if (r !== null && r.kind === "module") modKey = r.modKey;
    }
    if (modKey === null) {
      problems.push(res.kind === "missing" ? res.message : `包 \`${root}\` 里没有模块 \`${d.path.slice(1).join(".") || root}\``);
      return { problems, kinds, modKey: null, members: found };
    }
    const shown = splitPkgModKey(modKey).modPath;
    for (const n of d.names ?? []) {
      const m = this.members(modKey).get(n);
      if (m !== undefined) { kinds.set(n, m.kind); found.set(n, m); }
      // 存在但不可见（私有、跨包的 pkg）：归导入处的 E0504（checkModuleGraph），这里不再报 E0347（设计 §10 裁定 4）
      else if (!this.members(modKey, new Set(), true).has(n)) problems.push(`模块 \`${shown}\` 没有可见成员 \`${n}\``);
    }
    return { problems, kinds, modKey, members: found };
  }

  /** 成员的类型身份键（设计 §3.3）：声明所在模块的包级模块键 + 声明名；`pub import` 重导出的成员沿用源模块的 `ModuleMember`，所以键是源模块的 */
  keyOfMember(m: ModuleMember): string {
    return declKeyOf(m.modKey, m.name);
  }

  /**
   * 未装载（蓝图不可用）模块上的类型键（设计 §3.4）：首段若是某个整模块导入的末段，先换成那个导入的完整路径再接其余各段，
   * 所以 `import geo.shapes` 之后 `shapes.Point` 与 `geo.shapes.Point` 同键 `?geo.shapes.Point`。
   * 有包的单元在 `?` 后带上调用方包身份（`?<pkg_id>::…`），不同包各自声明的同名外部依赖互不串台
   */
  unloadedKey(segs: readonly string[]): string {
    const aliasPaths = this.aliases.get(segs[0]!);
    const dotted = aliasPaths !== undefined && aliasPaths.size === 1 ? [[...aliasPaths][0]!, ...segs.slice(1)].join(".") : segs.join(".");
    return this.unloadedScoped(dotted);
  }

  /** 导入成员 `import a.b.{N}` 的未装载键：`?` + 调用方包前缀 + `a.b.N` */
  unloadedMemberKey(path: readonly string[], name: string): string {
    return this.unloadedScoped([...path, name].join("."));
  }

  private unloadedScoped(dotted: string): string {
    return this.currentPkg !== null && this.currentPkg !== "" ? `?${this.currentPkg}::${dotted}` : `?${dotted}`;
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
