// ============================================================================
// resolve/module_paths —— 模块路径的单一解析入口（S2.1b-4 D48 结构修复；surface/02 §4、§7 第 2、4、7 条）
//
// 蓝图可用（模块已装载）时，模块限定路径、成员导入名、`import` 本身都在这里逐段解析到蓝图里的声明；
// 蓝图不可用的模块才是“外部成员”（surface/02 §7 第 7 条）。resolver 用它报名字问题（`E0347` / `E0350`），
// 把解析结果交给 decl_check（`ModuleRef`），decl_check 不再自己解析一遍路径。
//
// 解析结果只有四种：
//   unloaded  蓝图不可用——外部成员，不判
//   module    整条路径恰好是一个模块（不是值，也不是类型）
//   member    解析到模块里的一个声明（种类 + 声明），`rest` 是成员之后还没解析的段
//   missing   查不到，带一句说明（调用方报 E0347）
// ============================================================================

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

  constructor(file: ModuleFile, blueprints: readonly ModuleFile[], loaded: readonly ModuleFile[]) {
    for (const f of [...loaded, ...blueprints]) {
      const mp = f.module !== null && f.module !== undefined ? f.module.path.join(".") : "";
      if (mp !== "" && !this.byPath.has(mp)) this.byPath.set(mp, f);
    }
    const imps: ImportDecl[] = [];
    for (const f of [...blueprints, file]) for (const d of f.items) if (d.kind === "ImportDecl" && d.path.length > 0) imps.push(d);
    this.imports = imps;
    for (const d of imps) {
      if (d.names !== null) continue;
      const last = d.path[d.path.length - 1]!;
      const set = this.aliases.get(last) ?? new Set<string>();
      set.add(d.path.join("."));
      this.aliases.set(last, set);
    }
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

  /** 模块里可见的成员：pub / pkg 的声明，加 `pub import` 门面重导出（子模块、成员） */
  members(modPath: string, seen: Set<string> = new Set()): ReadonlyMap<string, ModuleMember> {
    const cached = this.memberCache.get(modPath);
    if (cached !== undefined) return cached;
    const out = new Map<string, ModuleMember>();
    const file = this.byPath.get(modPath);
    if (file === undefined || seen.has(modPath)) return out;
    seen.add(modPath);
    for (const it of file.items) {
      const kind = declKind(it);
      if (kind !== null) {
        const d = it as { name: string; vis?: string | null };
        if ((d.vis === "pub" || d.vis === "pkg") && !out.has(d.name)) out.set(d.name, { name: d.name, kind, modPath, decl: it });
      } else if (it.kind === "ImportDecl" && it.isPub) {
        const p = it.path.join(".");
        if (it.names === null) {
          const last = it.path[it.path.length - 1]!;
          if (this.byPath.has(p) && !out.has(last)) out.set(last, { name: last, kind: "module", modPath: p, decl: null });
        } else {
          for (const n of it.names) {
            const m = this.byPath.has(p) ? this.members(p, seen).get(n) : undefined;
            if (m !== undefined && !out.has(n)) out.set(n, m);
          }
        }
      }
    }
    seen.delete(modPath);
    this.memberCache.set(modPath, out);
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
  checkImport(d: ImportDecl): { readonly problems: readonly string[]; readonly kinds: ReadonlyMap<string, MemberKind> } {
    const problems: string[] = [];
    const kinds = new Map<string, MemberKind>();
    const root = d.path[0]!;
    if (!this.packageLoaded(root)) return { problems, kinds }; // 蓝图不可用：外部成员，不判
    const p = d.path.join(".");
    let modPath: string | null = this.byPath.has(p) ? p : null;
    if (modPath === null) {
      // 路径可能经门面重导出（`import std.io` 之外的写法）：从根模块下钻
      const r = this.byPath.has(root) && d.path.length > 1 ? this.descend(root, d.path, 1) : null;
      if (r !== null && r.kind === "module") modPath = r.modPath;
    }
    if (modPath === null) {
      problems.push(`包 \`${root}\` 里没有模块 \`${d.path.slice(1).join(".") || root}\``);
      return { problems, kinds };
    }
    for (const n of d.names ?? []) {
      const m = this.members(modPath).get(n);
      if (m === undefined) problems.push(`模块 \`${modPath}\` 没有可见成员 \`${n}\``);
      else kinds.set(n, m.kind);
    }
    return { problems, kinds };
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
