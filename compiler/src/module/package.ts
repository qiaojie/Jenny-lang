// ============================================================================
// module/package —— 包/模块图装载器（surface/02 §4；S1.4 M4）
//
// 以入口文件为锚装载依赖闭包：
//   - 同目录 *.jn / *.jni 全量入索引，按 `module` 声明的路径寻址；
//   - `import a.b.{x}` 先在同目录索引找 `a.b`，找不到且存在 `<dir>/a/` 包目录
//     （含 pkg.jni / mod.jni 门面）时转入该包装载；
//   - Tapestry.toml `[dependencies] name = { path = "...", allow_effects = [...] }`
//     解析为包级效果授予表（F7：根包用 path="." 条目授予自身）。
// 产出：模块图（E0502 环检测）、外部门面导出集（E0504 可见性）、授予表
//   （effect_inferencer 的 E0204/E0506 判定）、import c 别名集（Unsafe 标签）。
// ============================================================================

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { extractSegments } from "../frontend/fence_extractor.ts";
import { lex } from "../frontend/lexer.ts";
import { parseTokens } from "../frontend/rd_parser.ts";
import type { ImportDecl, ModuleDecl, ModuleFile, TopDecl } from "../frontend/surface_ast.ts";
import type { SourceSpan } from "../frontend/span.ts";

export const E0502 = "E0502_CIRCULAR_DEPENDENCY";
export const E0504 = "E0504_UNEXPORTED_MODULE";

const FIX_E0502 = "模块依赖成环：拆出公共底层模块，或将环上一侧改为运行时注入（trait/函数值）。";
const FIX_E0504 = "导入的模块或成员未对外导出：改为从包门面 pub import 的路径导入，或将成员标 pub。";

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
  readonly grants: Map<string, Set<string>>; // 包名 → allow_effects 集（无条目=无约束）
}

/** 模块所属包：module 路径首段；无声明时用文件干名 */
export function packageOf(m: LoadedModule): string {
  if (m.module !== "") return m.module.split(".")[0] ?? m.module;
  return basename(m.path).replace(/\.(jn|jni)$/, "");
}

// ---------------------------------------------------------------------------
// Tapestry.toml 极简解析（[dependencies] 内联表）
// ---------------------------------------------------------------------------

interface TomlEntry {
  readonly name: string;
  readonly path: string;
  readonly allowEffects: Set<string>;
}

function parseToml(text: string): TomlEntry[] {
  const out: TomlEntry[] = [];
  let section = "";
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, "").trim();
    if (line === "") continue;
    const sec = /^\[([^\]]+)\]$/.exec(line);
    if (sec !== null) {
      section = sec[1]?.trim() ?? "";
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
    const allowEffects = new Set<string>(
      effRaw === null
        ? []
        : effRaw
            .replace(/^\[|\]$/g, "")
            .split(",")
            .map((s) => s.trim().replace(/^"|"$/g, ""))
            .filter((s) => s !== ""),
    );
    out.push({ name, path, allowEffects });
  }
  return out;
}

// ---------------------------------------------------------------------------
// 模块文件解析与装载
// ---------------------------------------------------------------------------

/** 文件 → 合并模块 AST：.jn 用全部 jn 段；.jni 用蓝图段（jenny_decl/jenny）。module 名取首个 ModuleDecl */
function parseModuleFile(path: string): LoadedModule | null {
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
  return { path, module, file: { kind: "ModuleFile", module: moduleDecl, items, span: items[0]?.span ?? { file: path, startLine: 1, startCol: 1, endLine: 1, endCol: 1 } }, isBlueprint: isBp };
}

function dirIndex(dir: string): LoadedModule[] {
  const out: LoadedModule[] = [];
  let names: string[] = [];
  try {
    names = readdirSync(dir);
  } catch {
    return out;
  }
  for (const n of names.sort()) {
    if (!n.endsWith(".jn") && !n.endsWith(".jni")) continue;
    const m = parseModuleFile(join(dir, n));
    if (m !== null) out.push(m);
  }
  return out;
}

/**
 * 以入口文件为锚装载依赖闭包。
 * rootDir = 入口文件所在目录；同目录全部模块文件入索引，imports 触发外部包目录装载。
 */
export function loadPackage(entryPath: string): LoadedPackage {
  const rootDir = dirname(entryPath);
  const tomlPath = join(rootDir, "Tapestry.toml");
  const grants = new Map<string, Set<string>>();
  if (existsSync(tomlPath)) {
    for (const e of parseToml(readFileSync(tomlPath, "utf8"))) grants.set(e.name, e.allowEffects);
  }

  const modules: LoadedModule[] = [];
  const byPath = new Map<string, LoadedModule>();
  const seenFile = new Set<string>();
  const cAliases = new Set<string>();
  const edges = new Map<LoadedModule, ImportEdge[]>();
  const entry = parseModuleFile(entryPath);
  const index = dirIndex(rootDir);
  const add = (m: LoadedModule | null): void => {
    if (m === null || seenFile.has(m.path)) return;
    seenFile.add(m.path);
    modules.push(m);
    if (m.module !== "" && !byPath.has(m.module)) byPath.set(m.module, m);
  };
  add(entry);
  for (const m of index) add(m);

  // BFS：模块的 import 解析；同目录索引命中 → 本地模块；否则尝试 <dir>/<pkg>/ 外部包目录
  const queue = [...modules];
  const enqueued = new Set<string>();
  while (queue.length > 0) {
    const m = queue.shift()!;
    if (enqueued.has(m.path)) continue;
    enqueued.add(m.path);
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
        // 外部包目录：<rootDir>/<firstSeg>/
        const pkgDir = join(rootDir, imp.path[0] ?? "");
        if (existsSync(join(pkgDir, "pkg.jni")) || existsSync(join(pkgDir, "mod.jni"))) {
          for (const fm of dirIndex(pkgDir)) {
            add(fm);
            queue.push(fm);
          }
          target = byPath.get(mp) ?? null;
        }
      }
      es.push({ decl: imp, target, stdTag: null });
    }
    edges.set(m, es);
  }

  return { rootDir, entry, modules, byPath, edges, cAliases, grants };
}

// ---------------------------------------------------------------------------
// 模块图诊断（E0502 / E0504）——只报告 file 内的 import 声明
// ---------------------------------------------------------------------------

/** 找出入口模块所处 SCC（Tarjan，只在意含环的 SCC） */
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

/** next/01 §1.4 包级孤儿规则：impl T for U 须在 T 或 U 所属包内声明（S1-11） */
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
          message: `impl ${traitName} for ${typeName}：孤儿 impl——impl 在包 ${pImpl}，trait 属包 ${pTrait ?? "?"}，type 属包 ${pType ?? "?"}`,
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
function facadeExports(pkg: LoadedPackage, pkgName: string): { modules: Set<string>; members: Set<string> } {
  const facade = pkg.byPath.get(pkgName);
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
  const diags: PkgDiag[] = [];
  if (pkg.entry === null) return diags;
  const entryPkg = packageOf(pkg.entry);
  const cyclic = cyclicModules(pkg);

  for (const e of pkg.edges.get(pkg.entry) ?? []) {
    const imp = e.decl;
    const mp = imp.path.join(".");
    // E0502：导入目标与入口同处一环
    if (e.target !== null && cyclic.has(pkg.entry) && cyclic.has(e.target)) {
      diags.push({
        code: E0502,
        message: `import ${mp}：模块依赖成环（${pkg.entry.module || basename(pkg.entry.path)} ↔ ${mp}）`,
        fixRecipe: FIX_E0502,
        span: imp.span,
      });
      continue;
    }
    if (e.target === null || e.stdTag !== null) continue;
    // E0504：跨包导入的可见性
    const targetPkg = packageOf(e.target);
    const entryMembers = memberVis(e.target);
    if (targetPkg === entryPkg) {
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
    const isFacade = e.target.module === targetPkg;
    if (!isFacade && !exp.modules.has(mp)) {
      diags.push({
        code: E0504,
        message: `import ${mp}：模块未被包 ${targetPkg} 的门面导出（pkg.jni 无 pub import ${mp}.…）`,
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
