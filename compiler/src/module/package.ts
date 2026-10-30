// ============================================================================
// module/package —— 包/模块图装载器（surface/02 §4；S1.4 M4）
//
// 包定义（2026-10-30 验收 M2 裁定）：一个 Tapestry.toml 所在目录树为一包；
// 子目录若含 pkg.jni / mod.jni 门面则另算独立包。装载以入口文件为锚：
//   - 入口目录（根包）的 *.jn / *.jni 全量入索引，按 `module` 声明的路径寻址；
//   - `import a.b.{x}` 先在同目录索引找 `a.b`，找不到且存在 `<dir>/a/` 包目录
//     （含门面）时转入该包装载；
//   - Tapestry.toml `[package] allow_effects = [...]` 为根包授予（F7 拍板写法，
//     非根包写该键报 E0514）；`[dependencies] name = { path, allow_effects }`
//     为依赖条目——其 allow_effects 约束该依赖包推导集与别名引入点；
//   - 授予缺省 = 空集（core/04 §5.2：残留能力须显式授予）。
// 产出：模块图（E0502 闭包内任意环）、外部门面导出集（E0504 可见性）、
//   授予表（E0204/E0506）、import c 别名集（Unsafe 标签）、孤儿规则（E0513）。
// ============================================================================

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { extractSegments } from "../frontend/fence_extractor.ts";
import { lex } from "../frontend/lexer.ts";
import { parseTokens } from "../frontend/rd_parser.ts";
import type { ImportDecl, ModuleDecl, ModuleFile, TopDecl } from "../frontend/surface_ast.ts";
import type { SourceSpan } from "../frontend/span.ts";

export const E0502 = "E0502_CIRCULAR_DEPENDENCY";
export const E0504 = "E0504_UNEXPORTED_MODULE";
export const E0514 = "E0514_PKG_TABLE_IN_NON_ROOT_MANIFEST";

const FIX_E0502 = "模块依赖成环：拆出公共底层模块，或将环上一侧改为运行时注入（trait/函数值）。";
const FIX_E0504 = "导入的模块或成员未对外导出：改为从包门面 pub import 的路径导入，或将成员标 pub。";
const FIX_E0514 = "非根包的 Tapestry.toml 不得写 [package] 表（F7：allow_effects 只在根包声明）；删除该表，依赖能力由 [dependencies] 条目授予。";

export interface PkgDiag {
  readonly code: string;
  readonly message: string;
  readonly fixRecipe: string;
  readonly span: SourceSpan;
}

/** 包目录内装载的一个模块文件（.jn 整文件；.jni 的全部蓝图段合并为一个声明域） */
export interface LoadedModule {
  readonly path: string; // 绝对路径
  readonly module: string; // `module` 声明的点分路径；无声明时为空串
  readonly file: ModuleFile; // 合并后的模块 AST（jn + jenny_decl 段项）
  readonly isBlueprint: boolean;
  readonly pkgDir: string; // 所属包根目录（包定义：Tapestry.toml 目录树 / 含门面的子目录）
}

export interface ImportEdge {
  readonly decl: ImportDecl;
  readonly target: LoadedModule | null; // 解析到的模块；null=未解析（std/c/外部）
  readonly stdTag: string | null; // import std.X 时的末段别名标签（net/fs/env/proc/io）
}

export interface LoadedPackage {
  readonly rootDir: string;
  readonly entry: LoadedModule | null;
  readonly modules: LoadedModule[]; // 全部已装载模块（含外部包）
  readonly byPath: Map<string, LoadedModule>; // module 声明路径 → 模块
  readonly edges: Map<LoadedModule, ImportEdge[]>; // 每模块的导入解析
  readonly cAliases: Set<string>; // import c 别名（→ Unsafe）
  readonly grants: Map<string, Set<string>>; // 包目录 → allow_effects 集（缺省=空集）
  readonly depGrants: Map<string, Set<string>>; // 依赖名 → allow_effects（std 等无目录条目）
  readonly rootPkgName: string; // 根包显示名（[package].name ?? 目录干名）
  readonly manifestDiags: PkgDiag[]; // 清单诊断（E0514 非根包写包表）
}

/** 模块所属包：包根目录（包定义——Tapestry.toml 目录树=一包） */
export function packageOf(m: LoadedModule): string {
  return m.pkgDir;
}

/** 包显示名：根包用 [package].name/目录干名；依赖包用目录干名 */
export function pkgDisplayName(pkg: LoadedPackage, pkgDir: string): string {
  return pkgDir === pkg.rootDir ? pkg.rootPkgName : basename(pkgDir);
}

// ---------------------------------------------------------------------------
// Tapestry.toml 极简解析（[package] 表 + [dependencies] 内联表）
// ---------------------------------------------------------------------------

interface TomlEntry {
  readonly name: string;
  readonly path: string;
  readonly allowEffects: Set<string>;
}

interface TomlManifest {
  readonly hasPackageTable: boolean;
  readonly packageName: string | null;
  readonly packageAllow: Set<string> | null; // 未写 allow_effects 键 → null
  readonly deps: TomlEntry[];
}

function parseToml(text: string): TomlManifest {
  const deps: TomlEntry[] = [];
  let section = "";
  let hasPackageTable = false;
  let packageName: string | null = null;
  let packageAllow: Set<string> | null = null;
  const listOf = (v: string): Set<string> =>
    new Set(v.replace(/^\[|\]$/g, "").split(",").map((s) => s.trim().replace(/^"|"$/g, "")).filter((s) => s !== ""));
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, "").trim();
    if (line === "") continue;
    const sec = /^\[([^\]]+)\]$/.exec(line);
    if (sec !== null) {
      section = sec[1]?.trim() ?? "";
      if (section === "package") hasPackageTable = true;
      continue;
    }
    if (section === "package") {
      const kv = /^([A-Za-z0-9_]+)\s*=\s*(.+)$/.exec(line);
      if (kv === null) continue;
      if (kv[1] === "name") packageName = (kv[2] ?? "").trim().replace(/^"|"$/g, "");
      else if (kv[1] === "allow_effects") packageAllow = listOf(kv[2] ?? "");
      continue;
    }
    if (section !== "dependencies") continue;
    const kv = /^([A-Za-z0-9_]+)\s*=\s*(.+)$/.exec(line);
    if (kv === null) continue;
    const name = kv[1] ?? "";
    const val = kv[2] ?? "";
    if (!val.startsWith("{")) continue;
    const get = (k: string): string | null => {
      const m = new RegExp(`${k}\\s*=\\s*(\\[[^\\]]*\\]|"[^"]*")`).exec(val);
      return m?.[1] ?? null;
    };
    const path = (get("path") ?? "\".\"").replace(/^"|"$/g, "");
    const effRaw = get("allow_effects");
    deps.push({ name, path, allowEffects: effRaw === null ? new Set() : listOf(effRaw) });
  }
  return { hasPackageTable, packageName, packageAllow, deps };
}

// ---------------------------------------------------------------------------
// 模块文件解析与装载
// ---------------------------------------------------------------------------

/** 文件 → 合并模块 AST：.jn 用全部 jn 段；.jni 用蓝图段（jenny_decl/jenny）。module 名取首个 ModuleDecl */
function parseModuleFile(path: string, pkgDir: string): LoadedModule | null {
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch {
    return null;
  }
  const isBp = path.endsWith(".jni");
  const { segments } = extractSegments(text, path);
  const items: TopDecl[] = [];
  let moduleDecl: ModuleDecl | null = null;
  for (const seg of segments) {
    if (seg.fenceKind === "jenny_test") continue;
    if (isBp && seg.fenceKind === "jn") continue; // .jni 的实现段不进声明域
    const lx = lex("\n".repeat(Math.max(0, seg.lineOffset - 1)) + seg.code, path);
    const pr = parseTokens(lx.tokens, path);
    moduleDecl ??= pr.file.module;
    items.push(...pr.file.items);
  }
  const module = moduleDecl?.path.join(".") ?? "";
  return { path, module, file: { kind: "ModuleFile", module: moduleDecl, items, span: items[0]?.span ?? { file: path, startLine: 1, startCol: 1, endLine: 1, endCol: 1 } }, isBlueprint: isBp, pkgDir };
}

function dirIndex(dir: string, pkgDir: string): LoadedModule[] {
  const out: LoadedModule[] = [];
  let names: string[] = [];
  try {
    names = readdirSync(dir);
  } catch {
    return out;
  }
  for (const n of names.sort()) {
    if (!n.endsWith(".jn") && !n.endsWith(".jni")) continue;
    const m = parseModuleFile(join(dir, n), pkgDir);
    if (m !== null) out.push(m);
  }
  return out;
}

/** 子目录是否自成一个包根（自带清单或门面——F7 包=清单目录树，这些子树不属父包） */
function isPkgRoot(dir: string): boolean {
  return existsSync(join(dir, "Tapestry.toml")) || existsSync(join(dir, "pkg.jni")) || existsSync(join(dir, "mod.jni"));
}

/** 包目录树索引：递归扫描包根下全部 .jn/.jni，跳过内嵌的独立包根（M2：Tapestry.toml 目录树=一包） */
function treeIndex(root: string, pkgDir: string): LoadedModule[] {
  const out = dirIndex(root, pkgDir);
  let names: string[] = [];
  try {
    names = readdirSync(root);
  } catch {
    return out;
  }
  for (const n of names.sort()) {
    const sub = join(root, n);
    try {
      if (!statSync(sub).isDirectory() || isPkgRoot(sub)) continue;
    } catch {
      continue;
    }
    out.push(...treeIndex(sub, pkgDir));
  }
  return out;
}

const STUB_SPAN: SourceSpan = { file: "<manifest>", startLine: 1, startCol: 1, endLine: 1, endCol: 1 };

/**
 * 以入口文件为锚装载依赖闭包。
 * rootDir = 入口文件所在目录（根包）；同目录模块全量入索引，imports 触发外部包目录装载。
 */
export function loadPackage(entryPath: string): LoadedPackage {
  const rootDir = resolve(dirname(entryPath));
  const tomlPath = join(rootDir, "Tapestry.toml");
  const grants = new Map<string, Set<string>>();
  const depGrants = new Map<string, Set<string>>();
  const manifestDiags: PkgDiag[] = [];
  let rootPkgName = basename(rootDir);
  grants.set(rootDir, new Set()); // 缺省=空集：无授予即无能力
  const depDirs = new Map<string, string>(); // 依赖名 → 包目录（无 path 的条目不入此表，如 std）

  if (existsSync(tomlPath)) {
    const man = parseToml(readFileSync(tomlPath, "utf8"));
    if (man.packageName !== null) rootPkgName = man.packageName;
    if (man.packageAllow !== null) grants.set(rootDir, man.packageAllow);
    for (const e of man.deps) {
      depGrants.set(e.name, e.allowEffects);
      const dir = resolve(join(rootDir, e.path));
      if (dir !== rootDir && existsSync(dir)) {
        depDirs.set(e.name, dir);
        grants.set(dir, e.allowEffects);
      }
    }
  }

  const modules: LoadedModule[] = [];
  const byPath = new Map<string, LoadedModule>();
  const seenFile = new Set<string>();
  const cAliases = new Set<string>();
  const edges = new Map<LoadedModule, ImportEdge[]>();
  const entry = parseModuleFile(entryPath, rootDir);
  const index = treeIndex(rootDir, rootDir);
  const add = (m: LoadedModule | null): void => {
    if (m === null || seenFile.has(m.path)) return;
    seenFile.add(m.path);
    modules.push(m);
    if (m.module !== "" && !byPath.has(m.module)) byPath.set(m.module, m);
  };
  const loadedPkgDirs = new Set<string>();
  const loadPkgDir = (dir: string): void => {
    if (loadedPkgDirs.has(dir)) return;
    loadedPkgDirs.add(dir);
    grants.set(dir, grants.get(dir) ?? new Set()); // 未授予条目 → 空集
    for (const fm of treeIndex(dir, dir)) {
      add(fm);
      queue.push(fm);
    }
    // F7：非根包写 [package] 表报错
    const dt = join(dir, "Tapestry.toml");
    if (existsSync(dt)) {
      const man = parseToml(readFileSync(dt, "utf8"));
      if (man.hasPackageTable) {
        manifestDiags.push({
          code: E0514,
          message: `${dir}/Tapestry.toml：非根包不得写 [package] 表（allow_effects 只在根包声明，依赖能力由根包 [dependencies] 条目授予）`,
          fixRecipe: FIX_E0514,
          span: { ...STUB_SPAN, file: dt },
        });
      }
    }
  };
  add(entry);
  for (const m of index) add(m);

  // BFS：模块的 import 解析；同目录索引命中 → 本地模块；否则尝试 <dir>/<pkg>/ 外部包目录
  const queue = [...modules];
  const enqueued = new Set<string>();
  const scanEdges = (m: LoadedModule): void => {
    const es: ImportEdge[] = [];
    for (const it of m.file.items) {
      if (it.kind === "ImportCDecl") {
        cAliases.add(it.alias);
        continue;
      }
      if (it.kind !== "ImportDecl") continue;
      const imp = it;
      if (imp.path[0] === "std") {
        es.push({ decl: imp, target: null, stdTag: imp.path[imp.path.length - 1] ?? null });
        continue;
      }
      const mp = imp.path.join(".");
      let target = byPath.get(mp) ?? null;
      if (target === null) {
        // 外部包目录：依赖条目路径或 <rootDir>/<firstSeg>/（含门面即独立包）
        const named = depDirs.get(imp.path[0] ?? "");
        const pkgDir = named ?? resolve(join(rootDir, imp.path[0] ?? ""));
        if (named !== undefined || existsSync(join(pkgDir, "pkg.jni")) || existsSync(join(pkgDir, "mod.jni"))) {
          loadPkgDir(pkgDir);
          target = byPath.get(mp) ?? null;
        }
      }
      es.push({ decl: imp, target, stdTag: null });
    }
    edges.set(m, es);
  };
  // 依赖条目声明的目录即使未被 import 命中也装载（授予判定需要其推导集）
  for (const dir of depDirs.values()) loadPkgDir(dir);
  while (queue.length > 0) {
    const m = queue.shift()!;
    if (enqueued.has(m.path)) continue;
    enqueued.add(m.path);
    scanEdges(m);
  }

  return { rootDir, entry, modules, byPath, edges, cAliases, grants, depGrants, rootPkgName, manifestDiags };
}

// ---------------------------------------------------------------------------
// 模块图诊断（E0502 / E0504）
// ---------------------------------------------------------------------------

/** 找出装载闭包内所有含环 SCC 的成员（Tarjan） */
function cyclicModules(pkg: LoadedPackage): Set<LoadedModule> {
  const nodes = [...pkg.edges.keys()];
  const idx = new Map<LoadedModule, number>();
  const low = new Map<LoadedModule, number>();
  const onStack = new Set<LoadedModule>();
  const stack: LoadedModule[] = [];
  const out = new Set<LoadedModule>();
  let counter = 0;
  const visit = (v: LoadedModule): void => {
    idx.set(v, counter);
    low.set(v, counter);
    counter += 1;
    stack.push(v);
    onStack.add(v);
    for (const e of pkg.edges.get(v) ?? []) {
      const w = e.target;
      if (w === null) continue;
      if (!idx.has(w)) {
        visit(w);
        low.set(v, Math.min(low.get(v)!, low.get(w)!));
      } else if (onStack.has(w)) {
        low.set(v, Math.min(low.get(v)!, idx.get(w)!));
      }
    }
    if (low.get(v) === idx.get(v)) {
      const scc: LoadedModule[] = [];
      let w: LoadedModule;
      do {
        w = stack.pop()!;
        onStack.delete(w);
        scc.push(w);
      } while (w !== v);
      if (scc.length > 1 || (scc[0] !== undefined && (pkg.edges.get(scc[0]) ?? []).some((e) => e.target === scc[0]))) {
        for (const x of scc) out.add(x);
      }
    }
  };
  for (const v of nodes) if (!idx.has(v)) visit(v);
  return out;
}

export const E0513 = "E0513_ORPHAN_IMPL";
const FIX_E0513 = "impl Trait for Type 须声明在 trait 所属包或 type 所属包内（next/01 §1.4 包级孤儿规则）——把 impl 移到任一方包内。";

/** 声明名 → 声明模块（trait/struct/enum/error） */
function declOwner(pkg: LoadedPackage, kind: "trait" | "type", name: string): LoadedModule | null {
  const kinds = kind === "trait" ? ["TraitDecl"] : ["StructDecl", "EnumDecl", "ErrorDecl"];
  for (const m of pkg.modules) {
    for (const it of m.file.items) {
      if (kinds.includes(it.kind) && "name" in it && it.name === name) return m;
    }
  }
  return null;
}

/** TypeExpr → 基名（TypeName 路径；ref/壳一层剥到内） */
function typeBaseName(t: { readonly kind: string; readonly path?: readonly string[]; readonly inner?: unknown }): string {
  if (t.kind === "TypeName" && t.path !== undefined) return t.path[t.path.length - 1] ?? "";
  const inner = t.inner;
  if (inner !== null && typeof inner === "object" && "kind" in (inner as object)) return typeBaseName(inner as { kind: string });
  return "";
}

/** next/01 §1.4 包级孤儿规则：impl T for U 须在 T 或 U 所属包内声明（S1-11；2026-10-30 裁定认可码位 E0513） */
export function checkOrphanImpls(pkg: LoadedPackage): PkgDiag[] {
  const diags: PkgDiag[] = [];
  for (const m of pkg.modules) {
    for (const it of m.file.items) {
      if (it.kind !== "ImplDecl" || it.forType === null) continue;
      const traitName = it.target.path.join(".");
      const typeName = typeBaseName(it.forType);
      const traitMod = declOwner(pkg, "trait", traitName.split(".").pop() ?? traitName);
      const typeMod = typeName !== "" ? declOwner(pkg, "type", typeName) : null;
      // 解析不出属主 → 保守跳过（名字解析错误由 resolver 管）
      if (traitMod === null && typeMod === null) continue;
      const pImpl = packageOf(m);
      const pTrait = traitMod !== null ? packageOf(traitMod) : null;
      const pType = typeMod !== null ? packageOf(typeMod) : null;
      if (pImpl !== pTrait && pImpl !== pType) {
        diags.push({
          code: E0513,
          message: `impl ${traitName} for ${typeName}：孤儿 impl——impl 在包 ${pkgDisplayName(pkg, pImpl)}，trait 属包 ${pTrait !== null ? pkgDisplayName(pkg, pTrait) : "?"}，type 属包 ${pType !== null ? pkgDisplayName(pkg, pType) : "?"}`,
          fixRecipe: FIX_E0513,
          span: it.span,
        });
      }
    }
  }
  return diags;
}

/** 模块顶层声明的名字 → 可见性（跨包只看 pub） */
function memberVis(m: LoadedModule): Map<string, "pub" | "pkg" | null> {
  const out = new Map<string, "pub" | "pkg" | null>();
  for (const it of m.file.items) {
    if ("name" in it && typeof it.name === "string" && "vis" in it) {
      out.set(it.name, (it.vis as "pub" | "pkg" | null) ?? null);
    }
  }
  return out;
}

/** 门面的 pub import 导出集：模块路径集 与 （模块路径,成员名） 对集 */
function facadeExports(pkg: LoadedPackage, pkgDir: string): { modules: Set<string>; members: Set<string> } {
  const facade = [...pkg.byPath.values()].find((m) => m.pkgDir === pkgDir && m.module === basename(pkgDir))
    ?? [...pkg.byPath.values()].find((m) => m.pkgDir === pkgDir && m.module.split(".").length === 1)
    ?? [...pkg.byPath.values()].find((m) => m.pkgDir === pkgDir && m.path.endsWith("pkg.jni"));
  const modules = new Set<string>();
  const members = new Set<string>();
  for (const e of pkg.edges.get(facade ?? ({} as LoadedModule)) ?? []) {
    if (!e.decl.isPub) continue;
    const mp = e.decl.path.join(".");
    modules.add(mp);
    for (const n of e.decl.names ?? []) members.add(`${mp}.${n}`);
  }
  return { modules, members };
}

/** 入口的 import 闭包可达模块集（供运行时装载与效果推导的"依赖闭包"口径） */
export function reachableModules(pkg: LoadedPackage): LoadedModule[] {
  if (pkg.entry === null) return [];
  const seen = new Set<LoadedModule>();
  const queue = [pkg.entry];
  while (queue.length > 0) {
    const m = queue.shift()!;
    for (const e of pkg.edges.get(m) ?? []) {
      if (e.target !== null && !seen.has(e.target)) {
        seen.add(e.target);
        queue.push(e.target);
      }
    }
  }
  return [...seen];
}

export function checkModuleGraph(pkg: LoadedPackage): PkgDiag[] {
  const diags: PkgDiag[] = [...pkg.manifestDiags];
  if (pkg.entry === null) return diags;
  const cyclic = cyclicModules(pkg);

  // E0502：装载闭包内任一含环 SCC 的环上导入边全部报（不须经入口）
  const seenCycle = new Set<string>();
  for (const [src, es] of pkg.edges) {
    if (!cyclic.has(src)) continue;
    for (const e of es) {
      if (e.target === null || !cyclic.has(e.target)) continue;
      const key = `${e.decl.span.file}:${e.decl.span.startLine}:${e.decl.span.startCol}`;
      if (seenCycle.has(key)) continue;
      seenCycle.add(key);
      diags.push({
        code: E0502,
        message: `import ${e.decl.path.join(".")}：模块依赖成环（${src.module || basename(src.path)} ↔ ${e.target.module || basename(e.target.path)}）`,
        fixRecipe: FIX_E0502,
        span: e.decl.span,
      });
    }
  }

  // E0504：只对入口模块的导入边做可见性判定（跨包 pub/门面导出）
  for (const e of pkg.edges.get(pkg.entry) ?? []) {
    const imp = e.decl;
    const mp = imp.path.join(".");
    if (e.target === null || e.stdTag !== null) continue;
    const targetPkg = packageOf(e.target);
    const entryMembers = memberVis(e.target);
    if (targetPkg === packageOf(pkg.entry)) {
      // 同包（同一 manifest 目录树）：成员须非私有（无标注为模块私有）
      for (const n of imp.names ?? []) {
        const v = entryMembers.get(n);
        if (v === null) {
          diags.push({ code: E0504, message: `import ${mp}.{${n}}：成员 ${n} 为模块私有（无可见性标注），不可导入`, fixRecipe: FIX_E0504, span: imp.span });
        }
      }
      continue;
    }
    // 外部包：目标模块须为门面本身，或被门面 pub import 覆盖
    const exp = facadeExports(pkg, targetPkg);
    const targetName = pkgDisplayName(pkg, targetPkg);
    const isFacade = e.target.module === targetName || e.target.path.endsWith("pkg.jni") || e.target.path.endsWith("mod.jni");
    if (!isFacade && !exp.modules.has(mp)) {
      diags.push({
        code: E0504,
        message: `import ${mp}：模块未被包 ${targetName} 的门面导出（pkg.jni 无 pub import ${mp}.…）`,
        fixRecipe: FIX_E0504,
        span: imp.span,
      });
      continue;
    }
    // 门面根模块的可导入名 = 声明的 pub 成员 ∪ pub import 重导出名
    const reexported = new Set([...exp.members].map((k) => k.split(".").pop()!));
    for (const n of imp.names ?? []) {
      const v = entryMembers.get(n);
      if (v !== "pub" && !(isFacade && reexported.has(n))) {
        diags.push({
          code: E0504,
          message: `import ${mp}.{${n}}：成员 ${n} 未对包外导出（${v === "pkg" ? "pkg 仅包内可见" : "模块私有"}）`,
          fixRecipe: FIX_E0504,
          span: imp.span,
        });
      }
    }
  }
  return diags;
}
