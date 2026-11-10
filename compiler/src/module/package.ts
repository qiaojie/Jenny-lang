// ============================================================================
// module/package —— 包/模块图装载器（surface/02 §4；S1.4 M4 & S1.4b-2 T-3）
//
// 包与模块模型（P-13，surface/02 §4）：
//   1. Tapestry.toml 为唯一包根标识：从入口文件所在目录向上搜索 Tapestry.toml；
//      若至工作区根仍未找到，则进入“无清单单文件模式”（仅装载入口文件及其同干伴生文件，
//      本地跨文件 import 报 E0504）。
//   2. 包身份（pkg_id）：路径包以规范化绝对路径 path:<canonical_abs_dir> 充当唯一身份，
//      彻底杜绝不同目录包通过同名 [package].name 伪造同包身份越权访问 pkg 成员或绕过 E0513。
//   3. 模块级可见性：包根门面（mod.jni / pkg.jni 或 module <pkg>）默认 vis = "pub"，
//      其余子模块默认 vis = "pkg"；Tapestry.toml 的 [modules] 表可显式覆写 vis = "pub" | "pkg"。
//   4. 伴随可见性与 pub import 重导出：同干 .jni 与 .jn 配对合并；门面或 pub 模块通过
//      pub import 重导出符号时，结构体/枚举/错误的伴随 impl 块与变体自动对导入方可见。
//   5. 跨模块三平面契约（.jni + .jn + .jnsum）：存在 .jn 实现的依赖模块按拓扑逆序推导
//      FlowImpl 注入调用方；仅有 .jni 蓝图的外部模块回退 FlowContract 并触发契约注明。
// ============================================================================

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { extractSegments } from "../frontend/fence_extractor.ts";
import { lex } from "../frontend/lexer.ts";
import { parseTokens } from "../frontend/rd_parser.ts";
import type { FnDecl, ImplDecl, ImportDecl, ModuleDecl, ModuleFile, TopDecl } from "../frontend/surface_ast.ts";
import { implEntityKey } from "../frontend/surface_ast.ts";
import type { SourceSpan } from "../frontend/span.ts";

export const E0502 = "E0502_CIRCULAR_DEPENDENCY";
export const E0504 = "E0504_UNEXPORTED_MODULE";
export const E0505 = "E0505_UNDECLARED_FFI_IMPORT";
export const E0514 = "E0514_INVALID_PACKAGE_MANIFEST";

const FIX_E0502 = "模块依赖成环：拆出公共底层模块，或将环上一侧改为运行时注入（trait/函数值）。";
const FIX_E0504 = "导入的模块或成员未对外导出：改为从包门面 pub import 的路径导入，在 [modules] 标 vis = \"pub\"，或将成员标 pub。";
const FIX_E0505 = "在包根 Tapestry.toml 的 [ffi] 表下登记 <alias> = { headers = [\"<header>\"], effects = [...] }，并在 [package] allow_effects 中授予 Unsafe 与对应能力标签。";
const FIX_E0514 = "修正 Tapestry.toml 清单：检查 [package] 字段、[modules] 的 path 是否存在且 vis 仅取 \"pub\" 或 \"pkg\"、[ffi] 条目格式与 headers/effects 合法性。";

export interface PkgDiag {
  readonly code: string;
  readonly message: string;
  readonly fixRecipe: string;
  readonly span: SourceSpan;
}

/** 包目录内装载的一个模块单元（同干 .jni 蓝图与 .jn 实现合并为一个模块节点） */
export interface LoadedModule {
  readonly path: string; // 主路径（若有 .jn 则为 .jn，否则为 .jni）
  readonly bpPath?: string | null; // 同干 .jni 路径
  readonly implPath?: string | null; // 同干 .jn 路径
  readonly bpFile?: ModuleFile | null; // .jni 蓝图 AST
  readonly implFile?: ModuleFile | null; // .jn 实现 AST
  readonly module: string; // `module` 声明的点分路径；无声明时为空串
  readonly file: ModuleFile; // 合并后的模块 AST（供可见性、效果推导、孤儿规则统一遍历）
  readonly isBlueprint: boolean; // 是否仅有 .jni 蓝图而无 .jn 实现
  readonly pkgDir: string; // 所属包根目录（规范化绝对路径，充当路径包 pkg_id）
  readonly vis?: "pub" | "pkg"; // 模块级可见性（根模块默认 "pub"，子模块默认 "pkg"）
}

export interface ImportEdge {
  readonly decl: ImportDecl;
  readonly target: LoadedModule | null; // 解析到的模块；null=未解析（std/c/外部）
  readonly stdTag: string | null; // import std.X 时的末段别名标签（net/fs/env/proc/io）
}

export interface TomlFfiEntry {
  readonly alias: string;
  readonly headers: Set<string>;
  readonly effects: Set<string>;
  readonly span: SourceSpan;
}

export interface LoadedPackage {
  readonly rootDir: string;
  readonly entry: LoadedModule | null;
  readonly modules: LoadedModule[]; // 全部已装载模块（含外部包）
  readonly byPath: Map<string, LoadedModule>; // module 声明路径 → 模块
  readonly edges: Map<LoadedModule, ImportEdge[]>; // 每模块的导入解析
  readonly cAliases: Set<string>; // import c 别名（→ Unsafe）
  readonly grants: Map<string, Set<string>>; // 包目录 → 自身 [package] allow_effects 上界（缺省=空集）
  readonly depGrants: Map<string, Set<string>>; // 根包依赖名 → allow_effects（std 等无目录条目兼容索引）
  readonly rootPkgName: string; // 根包显示名（[package].name ?? 目录干名）
  readonly manifestDiags: PkgDiag[]; // 清单诊断（E0514）
  readonly isManifestLess?: boolean; // 是否为无清单单文件模式
  readonly pkgNames?: Map<string, string>; // pkgDir → 显示包名
  readonly ffiByPkg?: Map<string, Map<string, TomlFfiEntry>>; // pkgDir → (alias → [ffi] 条目)
  readonly depEdgeGrants?: Map<string, Map<string, Set<string>>>; // callerPkgDir → (calleePkgDir → [dependencies] allow_effects)
  readonly stdGrantsByPkg?: Map<string, Set<string>>; // pkgDir → [dependencies].std.allow_effects
}

/** 模块所属包的唯一身份（pkg_id：规范化包根绝对路径） */
export function packageOf(m: LoadedModule): string {
  return m.pkgDir;
}

/** 包显示名：若多包同名则附加目录干名以示区分 */
export function pkgDisplayName(pkg: LoadedPackage, pkgDir: string): string {
  const configured = pkg.pkgNames?.get(pkgDir) ?? (pkgDir === pkg.rootDir ? pkg.rootPkgName : basename(pkgDir));
  if (pkg.pkgNames !== undefined) {
    let dup = 0;
    for (const [, nm] of pkg.pkgNames) if (nm === configured) dup += 1;
    if (dup > 1) return `${configured}(${basename(pkgDir)})`;
  }
  return configured;
}

// ---------------------------------------------------------------------------
// 向上搜索 Tapestry.toml（surface/02 §4 P-13 §2.1）
// ---------------------------------------------------------------------------

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const TMP_ROOT = resolve(tmpdir());
/** S5b0-3：标准库源码目录——`import std.X` 按路径包从这里挂载 */
const STD_DIR = join(REPO_ROOT, "library", "std");

/** 从 startDir 向上搜索 Tapestry.toml，停在仓库根或系统临时目录根之前 */
function findPkgRoot(startDir: string): string | null {
  let cur = resolve(startDir);
  for (let depth = 0; depth < 16; depth += 1) {
    if (cur === REPO_ROOT || cur === TMP_ROOT) return null;
    if (existsSync(join(cur, "Tapestry.toml"))) return cur;
    const parent = resolve(dirname(cur));
    if (parent === cur) break;
    cur = parent;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Tapestry.toml 解析与校验（[package] + [modules] + [dependencies] + [ffi]）
// ---------------------------------------------------------------------------

interface TomlDepEntry {
  readonly name: string;
  readonly path: string;
  readonly allowEffects: Set<string>;
}

interface TomlModEntry {
  readonly key: string;
  readonly path: string | null;
  readonly vis: "pub" | "pkg";
}

interface TomlManifest {
  readonly hasPackageTable: boolean;
  readonly packageName: string | null;
  readonly packageAllow: Set<string> | null;
  readonly deps: TomlDepEntry[];
  readonly mods: TomlModEntry[];
  readonly ffi: Map<string, TomlFfiEntry>;
  readonly diags: PkgDiag[];
}

const STUB_SPAN: SourceSpan = { file: "<manifest>", startLine: 1, startCol: 1, endLine: 1, endCol: 1 };
const ALLOWED_PKG_KEYS = new Set(["name", "version", "edition", "allow_effects"]);
const ALLOWED_SECTIONS = new Set(["package", "modules", "dependencies", "ffi"]);
const ALLOWED_FFI_KEYS = new Set(["headers", "effects"]);
const VALID_FFI_EFFECTS = new Set(["Net", "FileSystem", "Env", "Process", "IO", "Unsafe", "Lock", "Alloc", "Panic"]);

function parseToml(text: string, tomlFile: string, pkgDir: string): TomlManifest {
  const deps: TomlDepEntry[] = [];
  const mods: TomlModEntry[] = [];
  const ffi = new Map<string, TomlFfiEntry>();
  const diags: PkgDiag[] = [];
  let section = "";
  let hasPackageTable = false;
  let packageName: string | null = null;
  let packageAllow: Set<string> | null = null;
  const listOf = (v: string): Set<string> =>
    new Set(v.replace(/^\[|\]$/g, "").split(",").map((s) => s.trim().replace(/^"|"$/g, "")).filter((s) => s !== ""));
  const getInline = (val: string, k: string): string | null => {
    const m = new RegExp(`\\b${k}\\s*=\\s*(\\[[^\\]]*\\]|"[^"]*")`).exec(val);
    return m?.[1] ?? null;
  };
  const lines = text.split(/\r?\n/);
  for (let idx = 0; idx < lines.length; idx += 1) {
    const lineNo = idx + 1;
    const span: SourceSpan = { file: tomlFile, startLine: lineNo, startCol: 1, endLine: lineNo, endCol: (lines[idx]?.length ?? 0) + 1 };
    const line = (lines[idx] ?? "").replace(/#.*$/, "").trim();
    if (line === "") continue;
    const sec = /^\[([^\]]+)\]$/.exec(line);
    if (sec !== null) {
      section = sec[1]?.trim() ?? "";
      const rootSec = section.split(".")[0] ?? "";
      if (!ALLOWED_SECTIONS.has(rootSec)) {
        diags.push({
          code: E0514,
          message: `${tomlFile}：未知清单表 [${section}]（仅支持 [package]、[modules]、[dependencies]、[ffi]）`,
          fixRecipe: FIX_E0514,
          span,
        });
      }
      if (section === "package") hasPackageTable = true;
      continue;
    }
    if (section === "package") {
      const kv = /^([A-Za-z0-9_]+)\s*=\s*(.+)$/.exec(line);
      if (kv === null) continue;
      const key = kv[1] ?? "";
      const rawVal = (kv[2] ?? "").trim();
      if (!ALLOWED_PKG_KEYS.has(key)) {
        diags.push({
          code: E0514,
          message: `${tomlFile}：[package] 含未知键 \`${key}\``,
          fixRecipe: FIX_E0514,
          span,
        });
        continue;
      }
      if (key === "name") {
        packageName = rawVal.replace(/^"|"$/g, "");
        if (packageName === "") {
          diags.push({
            code: E0514,
            message: `${tomlFile}：[package].name 不得为空字符串`,
            fixRecipe: FIX_E0514,
            span,
          });
        }
      } else if (key === "allow_effects") {
        packageAllow = listOf(rawVal);
      }
      continue;
    }
    if (section === "modules") {
      const kv = /^("[^"]+"|[A-Za-z0-9_.]+)\s*=\s*(.+)$/.exec(line);
      if (kv === null) continue;
      const key = (kv[1] ?? "").replace(/^"|"$/g, "");
      const val = (kv[2] ?? "").trim();
      let modPath: string | null = null;
      let vis: "pub" | "pkg" = "pkg";
      if (val.startsWith("\"") && val.endsWith("\"")) {
        modPath = val.replace(/^"|"$/g, "");
      } else if (val.startsWith("{")) {
        const pRaw = getInline(val, "path");
        if (pRaw !== null) modPath = pRaw.replace(/^"|"$/g, "");
        const vRaw = getInline(val, "vis");
        if (vRaw !== null) {
          const vStr = vRaw.replace(/^"|"$/g, "");
          if (vStr !== "pub" && vStr !== "pkg") {
            diags.push({
              code: E0514,
              message: `${tomlFile}：[modules].${key} 的 vis = "${vStr}" 非法（仅允许 "pub" 或 "pkg"）`,
              fixRecipe: FIX_E0514,
              span,
            });
          } else {
            vis = vStr;
          }
        }
      }
      if (modPath !== null) {
        const abs = resolve(pkgDir, modPath);
        const stem = abs.replace(/\.(jni|jn)$/, "");
        if (!existsSync(abs) && !existsSync(`${stem}.jni`) && !existsSync(`${stem}.jn`)) {
          diags.push({
            code: E0514,
            message: `${tomlFile}：[modules].${key} 指向的模块文件不存在（${modPath}）`,
            fixRecipe: FIX_E0514,
            span,
          });
        }
      }
      mods.push({ key, path: modPath, vis });
      continue;
    }
    if (section === "dependencies") {
      const kv = /^([A-Za-z0-9_]+)\s*=\s*(.+)$/.exec(line);
      if (kv === null) continue;
      const name = kv[1] ?? "";
      const val = (kv[2] ?? "").trim();
      if (!val.startsWith("{")) continue;
      const path = (getInline(val, "path") ?? "\".\"").replace(/^"|"$/g, "");
      const effRaw = getInline(val, "allow_effects");
      deps.push({ name, path, allowEffects: effRaw === null ? new Set() : listOf(effRaw) });
      continue;
    }
    if (section === "ffi") {
      const kv = /^("[^"]+"|[A-Za-z0-9_]+)\s*=\s*(.+)$/.exec(line);
      if (kv === null) continue;
      const alias = (kv[1] ?? "").replace(/^"|"$/g, "");
      const val = (kv[2] ?? "").trim();
      if (ffi.has(alias)) {
        diags.push({
          code: E0514,
          message: `${tomlFile}：[ffi].${alias} 重复定义`,
          fixRecipe: FIX_E0514,
          span,
        });
        continue;
      }
      if (!val.startsWith("{") || !val.endsWith("}")) {
        diags.push({
          code: E0514,
          message: `${tomlFile}：[ffi].${alias} 须为内联表 { headers = [...], effects = [...] }`,
          fixRecipe: FIX_E0514,
          span,
        });
        continue;
      }
      for (const km of val.matchAll(/\b([A-Za-z0-9_]+)\s*=/g)) {
        const ik = km[1] ?? "";
        if (!ALLOWED_FFI_KEYS.has(ik)) {
          diags.push({
            code: E0514,
            message: `${tomlFile}：[ffi].${alias} 含未知键 \`${ik}\`（仅允许 headers 与 effects）`,
            fixRecipe: FIX_E0514,
            span,
          });
        }
      }
      const headersRaw = getInline(val, "headers");
      const headers = headersRaw !== null && headersRaw.startsWith("[") ? listOf(headersRaw) : new Set<string>();
      if (headersRaw === null || !headersRaw.startsWith("[") || headers.size === 0) {
        diags.push({
          code: E0514,
          message: `${tomlFile}：[ffi].${alias}.headers 必须为非空字符串数组`,
          fixRecipe: FIX_E0514,
          span,
        });
      }
      const effectsRaw = getInline(val, "effects");
      const effects = effectsRaw !== null && effectsRaw.startsWith("[") ? listOf(effectsRaw) : new Set<string>();
      for (const eff of effects) {
        if (!VALID_FFI_EFFECTS.has(eff)) {
          diags.push({
            code: E0514,
            message: `${tomlFile}：[ffi].${alias}.effects 含未知能力或效果标签 \`${eff}\``,
            fixRecipe: FIX_E0514,
            span,
          });
        }
      }
      ffi.set(alias, { alias, headers, effects, span });
    }
  }
  return { hasPackageTable, packageName, packageAllow, deps, mods, ffi, diags };
}

// ---------------------------------------------------------------------------
// 模块文件解析与同干 (.jni + .jn) 配对装载
// ---------------------------------------------------------------------------

function parseRawModuleFile(path: string): ModuleFile | null {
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
  return {
    kind: "ModuleFile",
    module: moduleDecl,
    items,
    span: items[0]?.span ?? { file: path, startLine: 1, startCol: 1, endLine: 1, endCol: 1 },
  };
}

/** 合并同干 .jni 蓝图与 .jn 实现：保留 .jn 的函数体与 .jni 的可见性/契约声明 */
function mergePairedAst(bpFile: ModuleFile | null, implFile: ModuleFile | null, primaryPath: string): ModuleFile {
  if (bpFile === null && implFile !== null) return implFile;
  if (implFile === null && bpFile !== null) return bpFile;
  const bp = bpFile!;
  const im = implFile!;
  const bpFnVis = new Map<string, "pub" | "pkg" | null>();
  const bpImplVis = new Map<string, "pub" | "pkg" | null>();
  for (const it of bp.items) {
    if (it.kind === "FnDecl") bpFnVis.set(it.name, it.vis);
    else if (it.kind === "ImplDecl") {
      const owner = implEntityKey(it);
      for (const m of it.members) {
        if (m.kind === "FnDecl") bpImplVis.set(`${owner}.${m.name}`, m.vis);
      }
    }
  }
  const implFnNames = new Set<string>();
  const implTypeNames = new Set<string>();
  const implKeys = new Set<string>();
  for (const it of im.items) {
    if (it.kind === "FnDecl") implFnNames.add(it.name);
    else if (it.kind === "StructDecl" || it.kind === "EnumDecl" || it.kind === "ErrorDecl" || it.kind === "TraitDecl") {
      implTypeNames.add(it.name);
    } else if (it.kind === "ImplDecl") {
      implKeys.add(implEntityKey(it));
    }
  }
  const items: TopDecl[] = [];
  for (const it of bp.items) {
    if (it.kind === "FnDecl" && implFnNames.has(it.name)) continue;
    if ((it.kind === "StructDecl" || it.kind === "EnumDecl" || it.kind === "ErrorDecl" || it.kind === "TraitDecl") && implTypeNames.has(it.name)) continue;
    if (it.kind === "ImplDecl" && implKeys.has(implEntityKey(it))) continue;
    items.push(it);
  }
  for (const it of im.items) {
    if (it.kind === "FnDecl") {
      const v = it.vis ?? bpFnVis.get(it.name) ?? null;
      items.push(v !== it.vis ? ({ ...it, vis: v } as FnDecl) : it);
    } else if (it.kind === "ImplDecl") {
      const owner = implEntityKey(it);
      const members = it.members.map((m) => {
        if (m.kind !== "FnDecl") return m;
        const v = m.vis ?? bpImplVis.get(`${owner}.${m.name}`) ?? null;
        return v !== m.vis ? ({ ...m, vis: v } as FnDecl) : m;
      });
      items.push({ ...it, members } as ImplDecl);
    } else {
      items.push(it);
    }
  }
  return {
    kind: "ModuleFile",
    module: im.module ?? bp.module,
    items,
    span: im.span ?? bp.span ?? { file: primaryPath, startLine: 1, startCol: 1, endLine: 1, endCol: 1 },
  };
}

function parsePairedModule(
  stemPath: string,
  pkgDir: string,
  pkgName: string,
  visMap: ReadonlyMap<string, "pub" | "pkg">,
): LoadedModule | null {
  const bpCandidate = `${stemPath}.jni`;
  const implCandidate = `${stemPath}.jn`;
  const bpPath = existsSync(bpCandidate) ? resolve(bpCandidate) : null;
  const implPath = existsSync(implCandidate) ? resolve(implCandidate) : null;
  if (bpPath === null && implPath === null) return null;
  const bpFile = bpPath !== null ? parseRawModuleFile(bpPath) : null;
  const implFile = implPath !== null ? parseRawModuleFile(implPath) : null;
  if (bpFile === null && implFile === null) return null;
  const primaryPath = implPath ?? bpPath!;
  const merged = mergePairedAst(bpFile, implFile, primaryPath);
  const stem = basename(stemPath);
  const relStem = relative(pkgDir, stemPath).replace(/\\/g, "/");
  const modDeclPath = merged.module?.path.join(".") ?? "";
  const isRootFacade =
    resolve(dirname(stemPath)) === resolve(pkgDir) &&
    (stem === "mod" || stem === "pkg" || modDeclPath === pkgName);
  const moduleName = modDeclPath !== "" ? modDeclPath : (isRootFacade ? pkgName : relStem.replace(/\//g, "."));
  const configuredVis =
    visMap.get(resolve(stemPath)) ??
    visMap.get(modDeclPath) ??
    visMap.get(stem) ??
    visMap.get(relStem.replace(/\//g, "."));
  const vis: "pub" | "pkg" = configuredVis ?? (isRootFacade ? "pub" : "pkg");
  return {
    path: primaryPath,
    bpPath,
    implPath,
    bpFile,
    implFile,
    module: moduleName,
    file: merged,
    isBlueprint: implFile === null,
    pkgDir: resolve(pkgDir),
    vis,
  };
}

function dirStems(dir: string): string[] {
  const stems = new Set<string>();
  let names: string[] = [];
  try {
    names = readdirSync(dir);
  } catch {
    return [];
  }
  for (const n of names.sort()) {
    if (!n.endsWith(".jn") && !n.endsWith(".jni")) continue;
    stems.add(resolve(join(dir, n.replace(/\.(jni|jn)$/, ""))));
  }
  return [...stems];
}

/** 子目录是否自成一个独立包根（P-13 §2.1：Tapestry.toml 为唯一包根标识；兼容含 pkg.jni 门面的依赖子目录） */
function isSubPkgRoot(dir: string, depDirSet: ReadonlySet<string>): boolean {
  const abs = resolve(dir);
  return depDirSet.has(abs) || existsSync(join(abs, "Tapestry.toml")) || existsSync(join(abs, "pkg.jni"));
}

function treeIndex(
  root: string,
  pkgDir: string,
  pkgName: string,
  visMap: ReadonlyMap<string, "pub" | "pkg">,
  depDirSet: ReadonlySet<string>,
): LoadedModule[] {
  const out: LoadedModule[] = [];
  for (const stem of dirStems(root)) {
    const m = parsePairedModule(stem, pkgDir, pkgName, visMap);
    if (m !== null) out.push(m);
  }
  let names: string[] = [];
  try {
    names = readdirSync(root);
  } catch {
    return out;
  }
  for (const n of names.sort()) {
    const sub = join(root, n);
    try {
      if (!statSync(sub).isDirectory() || isSubPkgRoot(sub, depDirSet)) continue;
    } catch {
      continue;
    }
    out.push(...treeIndex(sub, pkgDir, pkgName, visMap, depDirSet));
  }
  return out;
}

/**
 * 以入口文件为锚装载依赖闭包。
 *   - 向上搜索 Tapestry.toml 定位根包目录；
 *   - 若未找到 Tapestry.toml，进入无清单单文件模式（仅装载入口文件及同干伴生文件）。
 */
export function loadPackage(entryPath: string): LoadedPackage {
  const absEntry = resolve(entryPath);
  const entryDir = resolve(dirname(absEntry));
  const foundRoot = findPkgRoot(entryDir);
  const isManifestLess = foundRoot === null;
  const rootDir = foundRoot ?? entryDir;

  const grants = new Map<string, Set<string>>();
  const depGrants = new Map<string, Set<string>>();
  const pkgNames = new Map<string, string>();
  const ffiByPkg = new Map<string, Map<string, TomlFfiEntry>>();
  const depEdgeGrants = new Map<string, Map<string, Set<string>>>();
  const stdGrantsByPkg = new Map<string, Set<string>>();
  const manifestDiags: PkgDiag[] = [];
  let rootPkgName = basename(rootDir);
  grants.set(rootDir, new Set());
  const depDirs = new Map<string, string>();
  const depDirSet = new Set<string>();

  const buildVisMap = (pkgDir: string, man: TomlManifest | null): Map<string, "pub" | "pkg"> => {
    const vm = new Map<string, "pub" | "pkg">();
    if (man === null) return vm;
    for (const m of man.mods) {
      vm.set(m.key, m.vis);
      if (m.path !== null) {
        const stem = resolve(pkgDir, m.path).replace(/\.(jni|jn)$/, "");
        vm.set(stem, m.vis);
      }
    }
    return vm;
  };

  let rootMan: TomlManifest | null = null;
  const rootToml = join(rootDir, "Tapestry.toml");
  if (!isManifestLess && existsSync(rootToml)) {
    rootMan = parseToml(readFileSync(rootToml, "utf8"), rootToml, rootDir);
    manifestDiags.push(...rootMan.diags);
    ffiByPkg.set(rootDir, rootMan.ffi);
    if (rootMan.packageName !== null && rootMan.packageName !== "") rootPkgName = rootMan.packageName;
    if (rootMan.packageAllow !== null) grants.set(rootDir, rootMan.packageAllow);
    const rootEdges = new Map<string, Set<string>>();
    depEdgeGrants.set(rootDir, rootEdges);
    for (const e of rootMan.deps) {
      depGrants.set(e.name, e.allowEffects);
      if (e.name === "std") {
        stdGrantsByPkg.set(rootDir, e.allowEffects);
        continue;
      }
      const dir = resolve(join(rootDir, e.path));
      if (dir !== rootDir && existsSync(dir)) {
        depDirs.set(e.name, dir);
        depDirSet.add(dir);
        rootEdges.set(dir, e.allowEffects);
      }
    }
  }
  pkgNames.set(rootDir, rootPkgName);

  const modules: LoadedModule[] = [];
  const byPath = new Map<string, LoadedModule>();
  const seenStem = new Set<string>();
  const cAliases = new Set<string>();
  const edges = new Map<LoadedModule, ImportEdge[]>();

  const registerModule = (m: LoadedModule | null, pkgName: string, extraKeys: readonly string[] = []): void => {
    if (m === null) return;
    const stemKey = m.path.replace(/\.(jni|jn)$/, "");
    if (!seenStem.has(stemKey)) {
      seenStem.add(stemKey);
      modules.push(m);
    }
    if (m.module !== "" && !byPath.has(m.module)) byPath.set(m.module, m);
    const stem = basename(stemKey);
    if (stem !== "mod" && stem !== "pkg") {
      if (!byPath.has(`${pkgName}.${stem}`)) byPath.set(`${pkgName}.${stem}`, m);
      if (m.pkgDir === rootDir && !byPath.has(stem)) byPath.set(stem, m);
    } else {
      if (!byPath.has(pkgName)) byPath.set(pkgName, m);
    }
    for (const k of extraKeys) {
      if (!byPath.has(k)) byPath.set(k, m);
      if (!k.startsWith(`${pkgName}.`) && !byPath.has(`${pkgName}.${k}`)) byPath.set(`${pkgName}.${k}`, m);
    }
  };

  const rootVisMap = buildVisMap(rootDir, rootMan);
  const entryStem = absEntry.replace(/\.(jni|jn)$/, "");
  const entry = parsePairedModule(entryStem, rootDir, rootPkgName, rootVisMap);
  registerModule(entry, rootPkgName);

  if (!isManifestLess) {
    for (const m of treeIndex(rootDir, rootDir, rootPkgName, rootVisMap, depDirSet)) {
      registerModule(m, rootPkgName);
    }
    for (const modEntry of rootMan?.mods ?? []) {
      if (modEntry.path !== null) {
        const st = resolve(rootDir, modEntry.path).replace(/\.(jni|jn)$/, "");
        const m = parsePairedModule(st, rootDir, rootPkgName, rootVisMap);
        registerModule(m, rootPkgName, [modEntry.key]);
      }
    }
  }

  const queue = [...modules];
  const loadedPkgDirs = new Set<string>([rootDir]);
  const loadPkgDir = (dir: string, depAlias?: string): void => {
    const absDir = resolve(dir);
    if (loadedPkgDirs.has(absDir)) return;
    loadedPkgDirs.add(absDir);
    const dt = join(absDir, "Tapestry.toml");
    let depMan: TomlManifest | null = null;
    let depPkgName = depAlias ?? basename(absDir);
    const subDepDirs: Array<[string, string]> = [];
    if (existsSync(dt)) {
      depMan = parseToml(readFileSync(dt, "utf8"), dt, absDir);
      manifestDiags.push(...depMan.diags);
      ffiByPkg.set(absDir, depMan.ffi);
      grants.set(absDir, depMan.packageAllow ?? new Set());
      if (depMan.packageName !== null && depMan.packageName !== "") depPkgName = depMan.packageName;
      const subEdges = new Map<string, Set<string>>();
      depEdgeGrants.set(absDir, subEdges);
      for (const e of depMan.deps) {
        if (e.name === "std") {
          stdGrantsByPkg.set(absDir, e.allowEffects);
          continue;
        }
        const subDir = resolve(join(absDir, e.path));
        if (subDir !== absDir && existsSync(subDir)) {
          depDirSet.add(subDir);
          if (!depDirs.has(e.name)) depDirs.set(e.name, subDir);
          subEdges.set(subDir, e.allowEffects);
          subDepDirs.push([e.name, subDir]);
        }
      }
    } else {
      grants.set(absDir, grants.get(absDir) ?? new Set());
    }
    pkgNames.set(absDir, depPkgName);
    const vm = buildVisMap(absDir, depMan);
    for (const fm of treeIndex(absDir, absDir, depPkgName, vm, depDirSet)) {
      registerModule(fm, depPkgName);
      if (depAlias !== undefined && depAlias !== depPkgName) {
        const suffix = fm.module.startsWith(`${depPkgName}.`) ? fm.module.slice(depPkgName.length + 1) : fm.module;
        if (fm.module === depPkgName) byPath.set(depAlias, fm);
        else if (suffix !== "") byPath.set(`${depAlias}.${suffix}`, fm);
      }
      queue.push(fm);
    }
    for (const modEntry of depMan?.mods ?? []) {
      if (modEntry.path !== null) {
        const st = resolve(absDir, modEntry.path).replace(/\.(jni|jn)$/, "");
        const fm = parsePairedModule(st, absDir, depPkgName, vm);
        registerModule(fm, depPkgName, [modEntry.key]);
        if (fm !== null) queue.push(fm);
      }
    }
    for (const [subAlias, subDir] of subDepDirs) loadPkgDir(subDir, subAlias);
  };

  if (!isManifestLess) {
    for (const [alias, dir] of depDirs) loadPkgDir(dir, alias);
  }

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
        const mp = imp.path.join(".");
        // S5b0-3（S5 设计 §3.3/§7）：std 按路径包挂载——任何包的 `import std.X` 都装载
        // library/std/*/mod.jni，使模块限定调用 `io.println(...)` 能解析到真实签名；
        // 未挂载前 target 恒为 null，全部落入外部不透明节点。
        // vnext 模块（std.fiber / std.sync …）磁盘上不存在 → target 保持 null。
        if (rootPkgName !== "std" && existsSync(STD_DIR)) loadPkgDir(STD_DIR, "std");
        const stdTarget = byPath.get(mp) ?? null;
        es.push({ decl: imp, target: stdTarget, stdTag: imp.path[1] ?? imp.path[imp.path.length - 1] ?? null });
        continue;
      }
      if (isManifestLess) {
        es.push({ decl: imp, target: null, stdTag: null });
        continue;
      }
      const mp = imp.path.join(".");
      let target = byPath.get(mp) ?? null;
      if (target === null) {
        const firstSeg = imp.path[0] ?? "";
        const named = depDirs.get(firstSeg);
        const pkgDir = named ?? resolve(join(rootDir, firstSeg));
        if (
          named !== undefined ||
          existsSync(join(pkgDir, "Tapestry.toml")) ||
          existsSync(join(pkgDir, "pkg.jni")) ||
          existsSync(join(pkgDir, "mod.jni"))
        ) {
          loadPkgDir(pkgDir, firstSeg);
          target = byPath.get(mp) ?? null;
        }
      }
      es.push({ decl: imp, target, stdTag: null });
    }
    edges.set(m, es);
  };

  while (queue.length > 0) {
    const m = queue.shift()!;
    if (enqueued.has(m.path)) continue;
    enqueued.add(m.path);
    scanEdges(m);
  }

  return {
    rootDir,
    entry,
    modules,
    byPath,
    edges,
    cAliases,
    grants,
    depGrants,
    rootPkgName,
    manifestDiags,
    isManifestLess,
    pkgNames,
    ffiByPkg,
    depEdgeGrants,
    stdGrantsByPkg,
  };
}

// ---------------------------------------------------------------------------
// 模块图诊断（E0502 / E0504 / E0513）
// ---------------------------------------------------------------------------

/** 找出装载闭包内所有含环 SCC 的成员（Tarjan） */
export function cyclicModules(pkg: LoadedPackage): Set<LoadedModule> {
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

/**
 * 类型名节点指到的声明所在的模块（S2.1b-4 D56，裁定 2）：按名字解析写在节点上的身份键 `<模块键>:<名>` 找，不按末段名去包里碰运气——
 * 本地同名类型不再被判成另一个包的类型。内建名（没有键）与蓝图不可用的外部成员（`?` 键）没有属主模块
 */
function declOwner(pkg: LoadedPackage, t: KeyedType | undefined): LoadedModule | null {
  const base = typeBase(t);
  const key = base?.declKey;
  if (key === undefined || key.startsWith("?")) return null;
  const i = key.lastIndexOf(":");
  if (i < 0) return null;
  const mod = key.slice(0, i);
  if (mod === "<main>") return pkg.entry;
  return pkg.byPath.get(mod) ?? null;
}

/** 孤儿规则读的类型节点：名字解析写过 `declKey` 的 Core 节点 */
interface KeyedType {
  readonly kind: string;
  readonly path?: readonly string[];
  readonly inner?: unknown;
  readonly declKey?: string;
}

/** 引用构造器包着的类型取内层的名字节点 */
function typeBase(t: KeyedType | undefined): KeyedType | undefined {
  if (t === undefined) return undefined;
  if (t.kind === "TypeName") return t;
  const inner = t.inner;
  if (inner !== null && typeof inner === "object" && "kind" in (inner as object)) return typeBase(inner as KeyedType);
  return undefined;
}

function typeBaseName(t: { readonly kind: string; readonly path?: readonly string[]; readonly inner?: unknown }): string {
  if (t.kind === "TypeName" && t.path !== undefined) return t.path[t.path.length - 1] ?? "";
  const inner = t.inner;
  if (inner !== null && typeof inner === "object" && "kind" in (inner as object)) return typeBaseName(inner as { kind: string });
  return "";
}

/**
 * next/01 §1.4 包级孤儿规则：按 pkg_id（packageOf）而非包名字符串比对属主。
 * `itemsOf` 给出模块的顶层声明——要读名字解析写过身份键的 Core 节点（`check.ts` 传 `coreOf`），默认读 Surface 节点（没有键，属主一律查不到）
 */
export function checkOrphanImpls(pkg: LoadedPackage, itemsOf: (m: LoadedModule) => readonly { readonly kind: string }[] = (m) => m.file.items): PkgDiag[] {
  const diags: PkgDiag[] = [];
  for (const m of pkg.modules) {
    for (const it0 of itemsOf(m)) {
      if (it0.kind !== "ImplDecl") continue;
      const it = it0 as unknown as { readonly target: KeyedType & { readonly path: readonly string[] }; readonly forType: (KeyedType & { readonly kind: string }) | null; readonly span: SourceSpan };
      if (it.forType === null) {
        const typeMod = declOwner(pkg, it.target);
        if (typeMod !== null && packageOf(typeMod) !== packageOf(m)) {
          diags.push({
            code: E0513,
            message: `impl ${it.target.path.join(".")}：孤儿固有 impl——类型属包 ${pkgDisplayName(pkg, packageOf(typeMod))}，不得在包 ${pkgDisplayName(pkg, packageOf(m))} 内编写固有 impl`,
            fixRecipe: FIX_E0513,
            span: it.span,
          });
        }
        continue;
      }
      const traitName = it.target.path.join(".");
      const typeName = typeBaseName(it.forType);
      const traitMod = declOwner(pkg, it.target);
      const typeMod = declOwner(pkg, it.forType);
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

/** 模块自有顶层声明的名字 → 可见性 */
function ownMemberVis(m: LoadedModule): Map<string, "pub" | "pkg" | null> {
  const out = new Map<string, "pub" | "pkg" | null>();
  for (const it of m.file.items) {
    if ("name" in it && typeof it.name === "string" && "vis" in it) {
      const cur = out.get(it.name);
      const next = (it.vis as "pub" | "pkg" | null) ?? null;
      if (cur === undefined || cur === null || next === "pub") out.set(it.name, next);
    }
  }
  return out;
}

/** 模块有效成员可见性（含 pub import 重导出链） */
function effectiveMemberVis(pkg: LoadedPackage, m: LoadedModule, visited: Set<LoadedModule> = new Set()): Map<string, "pub" | "pkg" | null> {
  const out = ownMemberVis(m);
  if (visited.has(m)) return out;
  visited.add(m);
  for (const e of pkg.edges.get(m) ?? []) {
    if (!e.decl.isPub || e.target === null) continue;
    const subVis = effectiveMemberVis(pkg, e.target, visited);
    if (e.decl.names === null) {
      for (const [k, v] of subVis) {
        if (v === "pub" && !out.has(k)) out.set(k, "pub");
      }
    } else {
      for (const n of e.decl.names) {
        const orig = subVis.get(n);
        if (orig === "pub") out.set(n, "pub");
        else if (orig !== undefined && !out.has(n)) out.set(n, orig);
      }
    }
  }
  return out;
}

/** 包内所有 pub 模块（含门面 mod.jni / pkg.jni）通过 pub import 重导出的模块与成员 */
function facadeExports(pkg: LoadedPackage, pkgDir: string): {
  modules: Set<string>;
  targetModules: Set<LoadedModule>;
  members: Set<string>;
} {
  const modules = new Set<string>();
  const targetModules = new Set<LoadedModule>();
  const members = new Set<string>();
  for (const m of pkg.modules) {
    if (m.pkgDir !== pkgDir) continue;
    const isPubMod = (m.vis ?? "pkg") === "pub";
    if (!isPubMod) continue;
    for (const e of pkg.edges.get(m) ?? []) {
      if (!e.decl.isPub) continue;
      const mp = e.decl.path.join(".");
      if (e.decl.names === null) {
        modules.add(mp);
        if (e.target !== null) targetModules.add(e.target);
      } else {
        for (const n of e.decl.names) members.add(`${mp}.${n}`);
      }
    }
  }
  return { modules, targetModules, members };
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

/**
 * 收集目标模块 m 的跨模块可见声明域（含 pub import 传递重导出的类型、伴随 impl 与变体），
 * 以及拓扑逆序的依赖模块列表（供 sema/check 推导跨模块 FlowImpl）。
 */
export function collectImportedModules(pkg: LoadedPackage, targetMod: LoadedModule): LoadedModule[] {
  const cyclic = cyclicModules(pkg);
  const visited = new Set<LoadedModule>([targetMod]);
  const postOrder: LoadedModule[] = [];
  const dfs = (cur: LoadedModule): void => {
    for (const e of pkg.edges.get(cur) ?? []) {
      const dep = e.target;
      if (dep === null || visited.has(dep) || cyclic.has(dep)) continue;
      visited.add(dep);
      dfs(dep);
      postOrder.push(dep);
    }
  };
  dfs(targetMod);
  return postOrder;
}

function localCandidateExists(dir: string, pathSegs: readonly string[]): boolean {
  const first = pathSegs[0] ?? "";
  if (first === "") return false;
  if (
    existsSync(join(dir, `${first}.jn`)) ||
    existsSync(join(dir, `${first}.jni`)) ||
    existsSync(join(dir, first))
  ) {
    return true;
  }
  const rel = join(dir, ...pathSegs);
  return existsSync(`${rel}.jn`) || existsSync(`${rel}.jni`) || existsSync(rel);
}

export function checkModuleGraph(pkg: LoadedPackage): PkgDiag[] {
  const diags: PkgDiag[] = [...pkg.manifestDiags];
  if (pkg.entry === null) return diags;

  // 无清单单文件模式：拒绝本地跨文件模块导入（P-13 §2.1）与任何未登记 FFI 导入（P-12 §3.2 E0505）
  if (pkg.isManifestLess) {
    for (const it of pkg.entry.file.items) {
      if (it.kind === "ImportCDecl") {
        diags.push({
          code: E0505,
          message: `import c ${it.target} as ${it.alias}：无清单单文件模式禁止未登记的 FFI 导入（未找到 Tapestry.toml 的 [ffi] 表）`,
          fixRecipe: FIX_E0505,
          span: it.span,
        });
      }
    }
    for (const e of pkg.edges.get(pkg.entry) ?? []) {
      if (e.stdTag !== null) continue;
      const imp = e.decl;
      if (imp.path.length === 1 || localCandidateExists(pkg.rootDir, imp.path)) {
        diags.push({
          code: E0504,
          message: `import ${imp.path.join(".")}：无清单单文件模式不支持跨文件模块导入（未找到 Tapestry.toml）`,
          fixRecipe: "在包根目录添加 Tapestry.toml 清单以启用多模块与跨包装载。",
          span: imp.span,
        });
      }
    }
    return diags;
  }

  // E0505 & E0514：校验包内 import c 与 Tapestry.toml [ffi] 表双向闭环（P-12 §3.2）
  const usedFfiByPkg = new Map<string, Set<string>>();
  for (const m of pkg.modules) {
    const pDir = packageOf(m);
    const ffiMap = pkg.ffiByPkg?.get(pDir);
    let used = usedFfiByPkg.get(pDir);
    if (used === undefined) {
      used = new Set<string>();
      usedFfiByPkg.set(pDir, used);
    }
    for (const it of m.file.items) {
      if (it.kind !== "ImportCDecl") continue;
      const header = it.target.replace(/^"|"$/g, "");
      const entry = ffiMap?.get(it.alias);
      if (entry === undefined) {
        diags.push({
          code: E0505,
          message: `import c "${header}" as ${it.alias}：FFI 别名 \`${it.alias}\` 未在包 ${pkgDisplayName(pkg, pDir)} 的 Tapestry.toml [ffi] 表中登记`,
          fixRecipe: FIX_E0505,
          span: it.span,
        });
      } else {
        used.add(it.alias);
        if (!entry.headers.has(header)) {
          diags.push({
            code: E0505,
            message: `import c "${header}" as ${it.alias}：头文件/库 "${header}" 未列入 Tapestry.toml [ffi].${it.alias}.headers（已登记：[${[...entry.headers].join(", ")}]）`,
            fixRecipe: FIX_E0505,
            span: it.span,
          });
        }
      }
    }
  }
  for (const [pDir, ffiMap] of pkg.ffiByPkg ?? []) {
    const used = usedFfiByPkg.get(pDir) ?? new Set<string>();
    for (const [alias, entry] of ffiMap) {
      if (!used.has(alias)) {
        diags.push({
          code: E0514,
          message: `${entry.span.file}：[ffi].${alias} 悬空——包 ${pkgDisplayName(pkg, pDir)} 内没有任何模块包含 \`import c ... as ${alias}\``,
          fixRecipe: FIX_E0514,
          span: entry.span,
        });
      }
    }
  }

  const cyclic = cyclicModules(pkg);

  // E0502：装载闭包内任一含环 SCC 的环上导入边全部报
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

  // E0504：对可达模块（含入口模块及门面 pub import 链）做两级可见性判定
  const toCheck = [pkg.entry, ...reachableModules(pkg)];
  const checkedMods = new Set<LoadedModule>();
  for (const src of toCheck) {
    if (checkedMods.has(src)) continue;
    checkedMods.add(src);
    const srcIsPubMod = (src.vis ?? "pkg") === "pub";
    for (const e of pkg.edges.get(src) ?? []) {
      const imp = e.decl;
      const mp = imp.path.join(".");
      if (e.target === null || e.stdTag !== null) continue;
      const target = e.target;
      const targetPkg = packageOf(target);
      const effMembers = effectiveMemberVis(pkg, target);

      if (targetPkg === packageOf(src)) {
        // 同包（同一 pkg_id）：模块互见；但成员不得为模块私有，且 pub 模块不得 pub import 非 pub 成员
        for (const n of imp.names ?? []) {
          const v = effMembers.get(n);
          if (v === null) {
            diags.push({
              code: E0504,
              message: `import ${mp}.{${n}}：成员 ${n} 为模块私有（无可见性标注），不可跨模块导入`,
              fixRecipe: FIX_E0504,
              span: imp.span,
            });
          } else if (imp.isPub && srcIsPubMod && v !== "pub") {
            diags.push({
              code: E0504,
              message: `pub import ${mp}.{${n}}：对外公开模块不得重导出非 pub 成员 ${n}（当前可见性为 ${v ?? "私有"}）`,
              fixRecipe: FIX_E0504,
              span: imp.span,
            });
          }
        }
        continue;
      }

      // 跨包（不同 pkg_id）：目标模块须 vis === "pub" 或被目标包门面整模块 pub import
      const exp = facadeExports(pkg, targetPkg);
      const targetName = pkgDisplayName(pkg, targetPkg);
      const targetModVis = target.vis ?? "pkg";
      const isModExported = targetModVis === "pub" || exp.modules.has(mp) || exp.targetModules.has(target);
      if (!isModExported) {
        diags.push({
          code: E0504,
          message: `import ${mp}：模块可见性为 pkg，未被包 ${targetName} 对外导出（未在 [modules] 标 vis = "pub" 且门面无 pub import ${mp}）`,
          fixRecipe: FIX_E0504,
          span: imp.span,
        });
        continue;
      }
      for (const n of imp.names ?? []) {
        const v = effMembers.get(n);
        if (v !== "pub") {
          diags.push({
            code: E0504,
            message: `import ${mp}.{${n}}：成员 ${n} 未对包外导出（${v === "pkg" ? "pkg 仅包内可见" : "模块私有"}）`,
            fixRecipe: FIX_E0504,
            span: imp.span,
          });
        }
      }
    }
  }
  return diags;
}
