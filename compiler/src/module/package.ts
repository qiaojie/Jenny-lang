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

import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { extractSegments } from "../frontend/fence_extractor.ts";
import { lex } from "../frontend/lexer.ts";
import { parseTokens } from "../frontend/rd_parser.ts";
import type { Attribute, FnDecl, ImplDecl, ImportDecl, ModuleDecl, ModuleFile, TopDecl } from "../frontend/surface_ast.ts";
import { implEntityKey } from "../frontend/surface_ast.ts";
import { ATTRIBUTES } from "../attributes/registry.gen.ts";
import { makeSpan, type SourceSpan } from "../frontend/span.ts";
import { E0501, FIX_E0105, parseErrorCode } from "../frontend/forbid.ts";
import { coreOf } from "../core/lower.ts";
import { declKeyOf, keyOf, moduleKeyOf, pkgModKeyOf, stampModuleIdentity, STD_PKG_ID, type ImplDecl as CoreImplDecl, type ModuleFile as CoreModuleFile, type TypeAliasDecl as CoreTypeAliasDecl } from "../core/ast.ts";
import { buildBoundAliasContextFromFiles, canonImplBoundsSuffix } from "../sema/bound_alias.ts";
import { BUILTIN_TRAITS } from "../sema/builtins.ts";
import { resolveImplTargetType } from "../sema/type_subst.ts";
import type { SemaDiagnostic } from "../diagnostics/sema_diag.ts";
import {
  DEFAULT_PKG_BUILD_CONFIG,
  isValidGcPolicy,
  resolveTargetConfig,
  type GcPolicy,
  type PkgBuildConfig,
  type TargetConfig,
  type TargetConfigOverrides,
} from "../sema/target_config.ts";
import { checkSpinIfInBlueprint, pruneSpinModule } from "../sema/spin_prune.ts";

export const E0502 = "E0502_CIRCULAR_DEPENDENCY";
export const E0504 = "E0504_UNEXPORTED_MODULE";
export const E0505 = "E0505_UNDECLARED_FFI_IMPORT";
export const E0514 = "E0514_INVALID_PACKAGE_MANIFEST";
export const E0347 = "E0347_UNDECLARED_NAME";

const FIX_E0502 = "模块依赖成环：拆出公共底层模块，或将环上一侧改为运行时注入（trait/函数值）。";
const FIX_E0504 = "导入的模块或成员未对外导出：改为从包门面 pub import 的路径导入，在 [modules] 标 vis = \"pub\"，或将成员标 pub。";
const FIX_E0505 = "在包根 Tapestry.toml 的 [ffi] 表下登记 <alias> = { headers = [\"<header>\"], effects = [...] }，并在 [package] allow_effects 中授予 Unsafe 与对应能力标签。";
const FIX_E0347_IMPORT = "导入的根名只能是：本包自己的模块、本包 Tapestry.toml [dependencies] 声明的别名、内置的 std；传递依赖请在本包 [dependencies] 里声明。";
const FIX_E0514 = "修正 Tapestry.toml 清单：检查 [package] 字段、[modules] 的 path 是否存在且 vis 仅取 \"pub\" 或 \"pkg\"、[ffi] 条目格式与 headers/effects 合法性，以及 [build] 的 gc_policy（\"cyclic\" | \"rc_only\" | \"forbid\"）与 warn_gc_self_cycles（布尔值）。";

/** 包装载阶段保留的模块围栏/词法/解析期错误诊断（台账 D226；不含 W 开头警告） */
export interface ModuleParseDiag {
  readonly code: string;
  readonly message: string;
  readonly fixRecipe: string | null;
  readonly span: SourceSpan;
}

export interface PkgDiag {
  readonly code: string;
  readonly message: string;
  readonly fixRecipe: string;
  readonly span: SourceSpan;
}

/** 包实例标识：`""` 无清单单文件模式；`"std"` 工具链内置标准库）；`path:<规范化绝对路径>` 本地路径包（surface/02 §4.3）。只在本文件铸造（`mintPkgId`） */
export type PkgId = string;
export { STD_PKG_ID };

/** 包目录内装载的一个模块单元（同干 .jni 蓝图与 .jn 实现合并为一个模块节点） */
export interface LoadedModule {
  readonly path: string; // 主路径（若有 .jn 则为 .jn，否则为 .jni）
  readonly bpPath?: string | null; // 同干 .jni 路径
  readonly implPath?: string | null; // 同干 .jn 路径
  readonly bpFile?: ModuleFile | null; // .jni 蓝图 AST
  readonly bpTestFile?: ModuleFile | null; // .jni jenny_test 段 AST（仅用于 W0309 包级实例化统计与蓝图禁令校验，不并入对外声明域）
  readonly implFile?: ModuleFile | null; // .jn 实现 AST
  readonly pairClean?: boolean; // 配对两侧均无词法/解析错误时为 true（供名字解析后的配对一致性检查用）
  readonly parseDiags?: readonly ModuleParseDiag[]; // 本模块 .jni / .jn 的围栏/词法/解析期错误（台账 D226）
  readonly spinDiags?: readonly SemaDiagnostic[]; // 本模块 .jn 的 @spin if 裁剪期诊断（R19 §2）
  readonly module: string; // `module` 声明的点分路径；无声明时为空串
  readonly file: ModuleFile; // 合并后的模块 AST（供可见性、效果推导、孤儿规则统一遍历）
  readonly isBlueprint: boolean; // 是否仅有 .jni 蓝图而无 .jn 实现
  readonly pkgDir: string; // 所属包根目录（规范化绝对路径；包级表的索引键）
  readonly pkgId: PkgId; // 所属包的身份（孤儿规则、类型身份按它判）
  readonly pkgModKey: string; // 包级模块键 `<pkg_id>::<mod_path>`（next/01 §2.2）；无清单模式不带包前缀
  readonly vis?: "pub" | "pkg"; // 模块级可见性（根模块默认 "pub"，子模块默认 "pkg"）
}

export interface ImportEdge {
  readonly decl: ImportDecl;
  readonly target: LoadedModule | null; // 解析到的模块；null=未解析（std/c/外部）
  readonly stdTag: string | null; // import std.X 时的末段别名标签（net/fs/env/proc/io）
  readonly unresolved?: string; // 调用方包的名字空间里查不到这条导入（E0347 的说明）
}

export { DEFAULT_PKG_BUILD_CONFIG, isValidGcPolicy, type GcPolicy, type PkgBuildConfig };

export interface TomlFfiEntry {
  readonly alias: string;
  readonly headers: Set<string>;
  readonly effects: Set<string>;
  readonly span: SourceSpan;
}

/** `[dependencies]` 一项指向的包：已装载的路径包，或没有本地 `path` 的外部依赖（蓝图不可用，外部成员通道） */
export type DepTarget =
  | { readonly kind: "loaded"; readonly targetPkgId: PkgId }
  | { readonly kind: "unloaded"; readonly rawSpec: string }
  /** 声明了本地 `path` 但路径无效（清单已报 `E0514`）：导入它同样失败，但文案要说清是路径的问题 */
  | { readonly kind: "invalid"; readonly path: string };

/**
 * 一个包自己的名字空间（每个 `PkgId` 一份；设计 §2.3）：本包的模块、对外的子模块、只属于本包 `[dependencies]` 的局部别名。
 * 导入只经 `resolveImportInPkg` 在调用方包的目录里解析，包与包之间没有共享的扁平模块表
 */
export interface PkgCatalog {
  readonly pkgId: PkgId;
  readonly pkgDir: string;
  /** `[package].name` 原文（可带 scope，如 `@acme/json`）；清单省略时 null */
  readonly rawPkgName: string | null;
  /** 去掉 scope 的末段；清单省略名字时取目录基名 */
  readonly shortName: string;
  /** 包根门面（`mod` / `pkg` 干，或声明为 `<shortName>` 的模块） */
  rootModule: LoadedModule | null;
  /** 本包自有模块：同包内 `import` 用的路径 → 模块 */
  readonly ownByModPath: Map<string, LoadedModule>;
  /** 供外部按 `<别名>.<子路径>` 访问的子模块（键是去掉包前缀的相对路径） */
  readonly submodules: Map<string, LoadedModule>;
  /** 只含本包 `Tapestry.toml` `[dependencies]` 声明的别名 */
  readonly depAliases: Map<string, DepTarget>;
}

export interface LoadedPackage {
  readonly rootDir: string;
  readonly entry: LoadedModule | null;
  readonly modules: LoadedModule[]; // 全部已装载模块（含外部包）
  readonly catalogs: ReadonlyMap<PkgId, PkgCatalog>; // 每包一份名字空间
  readonly moduleByKey: ReadonlyMap<string, LoadedModule>; // 包级模块键 → 模块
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
  readonly buildByPkg?: ReadonlyMap<string, PkgBuildConfig>; // pkgDir → 本包 Tapestry.toml [build] 配置
  readonly targetConfig?: TargetConfig; // 本次构建的单源目标配置（R19 §3.2）
}

/** 模块所属包的目录（包级授权、清单、显示名等按目录索引的表的键） */
export function packageOf(m: LoadedModule): string {
  return m.pkgDir;
}

/**
 * 诊断里区分同名异源类型用的包标签（PkgId → 标签）：入口包自己 `[dependencies]` 里的局部别名优先（`acme_json`），
 * 否则取包的 `[package].name`（`@acme/json`），兜底取目录基名（设计 §2.5）
 */
export function pkgLabelsFor(pkg: LoadedPackage): ReadonlyMap<PkgId, string> {
  const out = new Map<PkgId, string>();
  const viewer = pkg.entry !== null ? pkg.catalogs.get(pkg.entry.pkgId) : undefined;
  for (const [id, cat] of pkg.catalogs) {
    let label = cat.rawPkgName ?? basename(cat.pkgDir);
    for (const [alias, t] of viewer?.depAliases ?? []) {
      if (t.kind === "loaded" && t.targetPkgId === id) {
        label = alias;
        break;
      }
    }
    out.set(id, label);
  }
  return out;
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
/** 标准库目录的真实路径（`mintPkgId` 认标准库用）；目录不存在（发行裁剪）时 null */
const STD_REAL: string | null = existsSync(STD_DIR) ? realpathSync.native(STD_DIR) : null;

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
  /** 写了 `path = "..."`：本地路径包。没写（`version` / `git` 等）是没有本地蓝图的外部依赖 */
  readonly hasPath: boolean;
  /** 清单里这一项的原文（外部依赖的 `rawSpec`） */
  readonly rawSpec: string;
  readonly allowEffects: Set<string>;
  readonly span: SourceSpan;
}

interface TomlModEntry {
  readonly key: string;
  readonly path: string | null;
  readonly vis: "pub" | "pkg";
  readonly span: SourceSpan;
}

interface TomlManifest {
  readonly hasPackageTable: boolean;
  readonly packageName: string | null;
  readonly packageAllow: Set<string> | null;
  readonly deps: TomlDepEntry[];
  readonly mods: TomlModEntry[];
  readonly ffi: Map<string, TomlFfiEntry>;
  readonly build: PkgBuildConfig;
  readonly diags: PkgDiag[];
}

const STUB_SPAN: SourceSpan = { file: "<manifest>", startLine: 1, startCol: 1, endLine: 1, endCol: 1 };
const ALLOWED_PKG_KEYS = new Set(["name", "version", "edition", "allow_effects"]);
const ALLOWED_SECTIONS = new Set(["package", "modules", "dependencies", "ffi", "build"]);
const ALLOWED_FFI_KEYS = new Set(["headers", "effects"]);
const ALLOWED_BUILD_KEYS = new Set(["gc_policy", "warn_gc_self_cycles"]);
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
  let seenBuildSection = false;
  const seenBuildKeys = new Set<string>();
  let buildGcPolicy: GcPolicy = "cyclic";
  let buildWarnGcSelfCycles = true;
  let buildHasExplicitGcPolicy = false;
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
          message: `${tomlFile}：未知清单表 [${section}]（仅支持 [package]、[modules]、[dependencies]、[ffi]、[build]）`,
          fixRecipe: FIX_E0514,
          span,
        });
      } else if (rootSec === "build") {
        if (section !== "build") {
          diags.push({
            code: E0514,
            message: `${tomlFile}：[build] 不支持子表 [${section}]`,
            fixRecipe: FIX_E0514,
            span,
          });
        } else if (seenBuildSection) {
          diags.push({
            code: E0514,
            message: `${tomlFile}：[build] 表重复定义`,
            fixRecipe: FIX_E0514,
            span,
          });
        } else {
          seenBuildSection = true;
        }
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
      // 清单表内重复键、两个键指向同一个物理文件：硬报，不让后者静默覆盖前者（surface/02 §4.2、防线 FC-4 ①）
      if (mods.some((x) => x.key === key)) {
        diags.push({ code: E0514, message: `${tomlFile}：[modules].${key} 重复定义`, fixRecipe: FIX_E0514, span });
        continue;
      }
      if (modPath !== null) {
        const stemOfNew = resolve(pkgDir, modPath).replace(/\.(jni|jn)$/, "");
        const clash = mods.find((x) => x.path !== null && resolve(pkgDir, x.path).replace(/\.(jni|jn)$/, "") === stemOfNew);
        if (clash !== undefined) {
          diags.push({ code: E0514, message: `${tomlFile}：[modules].${key} 与 [modules].${clash.key} 指向同一个模块文件（${modPath}）`, fixRecipe: FIX_E0514, span });
          continue;
        }
      }
      mods.push({ key, path: modPath, vis, span });
      continue;
    }
    if (section === "dependencies") {
      const kv = /^([A-Za-z0-9_]+)\s*=\s*(.+)$/.exec(line);
      if (kv === null) continue;
      const name = kv[1] ?? "";
      const val = (kv[2] ?? "").trim();
      if (val.startsWith("\"")) {
        // `ext = "1.0.0"`：版本号写法，没有本地路径——外部依赖（蓝图不可用）
        if (deps.some((x) => x.name === name)) {
          diags.push({ code: E0514, message: `${tomlFile}：[dependencies].${name} 重复定义`, fixRecipe: FIX_E0514, span });
        } else {
          deps.push({ name, path: ".", hasPath: false, rawSpec: val, allowEffects: new Set(), span });
        }
        continue;
      }
      if (!val.startsWith("{")) continue;
      const rawPath = getInline(val, "path");
      const path = (rawPath ?? "\".\"").replace(/^"|"$/g, "");
      const effRaw = getInline(val, "allow_effects");
      if (deps.some((x) => x.name === name)) {
        diags.push({ code: E0514, message: `${tomlFile}：[dependencies].${name} 重复定义`, fixRecipe: FIX_E0514, span });
        continue;
      }
      deps.push({ name, path, hasPath: rawPath !== null, rawSpec: val, allowEffects: effRaw === null ? new Set() : listOf(effRaw), span });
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
      continue;
    }
    if (section === "build") {
      const kv = /^([A-Za-z0-9_]+)\s*=\s*(.+)$/.exec(line);
      if (kv === null) {
        diags.push({
          code: E0514,
          message: `${tomlFile}：[build] 包含非法配置行 \`${line}\``,
          fixRecipe: FIX_E0514,
          span,
        });
        continue;
      }
      const key = kv[1] ?? "";
      const rawVal = (kv[2] ?? "").trim();
      if (!ALLOWED_BUILD_KEYS.has(key)) {
        diags.push({
          code: E0514,
          message: `${tomlFile}：[build] 含未知键 \`${key}\`（仅允许 gc_policy 与 warn_gc_self_cycles）`,
          fixRecipe: FIX_E0514,
          span,
        });
        continue;
      }
      if (seenBuildKeys.has(key)) {
        diags.push({
          code: E0514,
          message: `${tomlFile}：[build].${key} 重复定义`,
          fixRecipe: FIX_E0514,
          span,
        });
        continue;
      }
      seenBuildKeys.add(key);
      if (key === "gc_policy") {
        const strMatch = /^"([^"\\]*)"$/.exec(rawVal);
        if (strMatch === null) {
          diags.push({
            code: E0514,
            message: `${tomlFile}：[build].gc_policy 必须为字符串字面量（"cyclic" | "rc_only" | "forbid"），实得 \`${rawVal}\``,
            fixRecipe: FIX_E0514,
            span,
          });
          continue;
        }
        const policyStr = strMatch[1] ?? "";
        if (!isValidGcPolicy(policyStr)) {
          diags.push({
            code: E0514,
            message: `${tomlFile}：[build].gc_policy 取值 "${policyStr}" 非法（仅允许 "cyclic"、"rc_only" 或 "forbid"）`,
            fixRecipe: FIX_E0514,
            span,
          });
          continue;
        }
        buildGcPolicy = policyStr;
        buildHasExplicitGcPolicy = true;
      } else if (key === "warn_gc_self_cycles") {
        if (rawVal !== "true" && rawVal !== "false") {
          diags.push({
            code: E0514,
            message: `${tomlFile}：[build].warn_gc_self_cycles 必须为布尔字面量（true | false），实得 \`${rawVal}\``,
            fixRecipe: FIX_E0514,
            span,
          });
          continue;
        }
        buildWarnGcSelfCycles = rawVal === "true";
      }
    }
  }
  const build: PkgBuildConfig = {
    gcPolicy: buildGcPolicy,
    warnGcSelfCycles: buildWarnGcSelfCycles,
    hasExplicitGcPolicy: buildHasExplicitGcPolicy,
  };
  return { hasPackageTable, packageName, packageAllow, deps, mods, ffi, build, diags };
}

// ---------------------------------------------------------------------------
// 模块文件解析与同干 (.jni + .jn) 配对装载
// ---------------------------------------------------------------------------

/** 读一个物理文件的声明域，并保留围栏/词法/解析期错误（台账 D226）；`clean` 为 false 表示存在解析期错误（不含 W* 警告） */
function parseRawModuleFile(path: string): { readonly file: ModuleFile; readonly testFile: ModuleFile | null; readonly clean: boolean; readonly parseDiags: readonly ModuleParseDiag[] } | null {
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch {
    return null;
  }
  const isBp = path.endsWith(".jni");
  const { segments, diagnostics: fenceDiags } = extractSegments(text, path);
  const items: TopDecl[] = [];
  const testItems: TopDecl[] = [];
  let moduleDecl: ModuleDecl | null = null;
  const parseDiags: ModuleParseDiag[] = [];
  // 台账 D216 / D226：围栏错误（如 .jni 围栏未闭合）同样记入 parseDiags 并使 clean = false
  for (const fd of fenceDiags) {
    parseDiags.push({
      code: parseErrorCode(path),
      message: `[围栏] ${fd.message}`,
      fixRecipe: FIX_E0105,
      span: makeSpan(fd.file, fd.line, 1, fd.line, 1),
    });
  }
  for (const seg of segments) {
    if (isBp && seg.fenceKind === "jn") continue; // .jni 的实现段不进声明域
    const lx = lex("\n".repeat(Math.max(0, seg.lineOffset - 1)) + seg.code, path);
    const pr = parseTokens(lx.tokens, path);
    for (const d of lx.diagnostics) {
      parseDiags.push({
        code: d.code ?? parseErrorCode(path),
        message: `[词法] ${d.message}`,
        fixRecipe: d.fixRecipe ?? FIX_E0105,
        span: d.span,
      });
    }
    for (const d of pr.diagnostics) {
      // 与 backend/js/run.ts:90 及 next/00 §1.7 同口径：解析期警告（如 W0304）不阻断、不作解析错误透传
      if (d.code !== undefined && d.code.startsWith("W")) continue;
      parseDiags.push(
        d.code !== undefined
          ? { code: d.code, message: d.message, fixRecipe: d.fixRecipe ?? null, span: d.span }
          : { code: parseErrorCode(path), message: d.message, fixRecipe: FIX_E0105, span: d.span },
      );
    }
    // .jni 的 jenny_test 段仅采集解析错误与测试项（绝不并入对外声明域）
    if (seg.fenceKind === "jenny_test") {
      testItems.push(...pr.file.items);
      continue;
    }
    moduleDecl ??= pr.file.module;
    items.push(...pr.file.items);
  }
  return {
    file: {
      kind: "ModuleFile",
      module: moduleDecl,
      items,
      span: items[0]?.span ?? { file: path, startLine: 1, startCol: 1, endLine: 1, endCol: 1 },
    },
    testFile: testItems.length > 0
      ? {
          kind: "ModuleFile" as const,
          module: moduleDecl,
          items: testItems,
          span: testItems[0]!.span,
        }
      : null,
    clean: parseDiags.length === 0,
    parseDiags,
  };
}

const IMPL_ATTR_NAMES: ReadonlySet<string> = new Set(ATTRIBUTES.filter((a) => a.category === "实现").map((a) => a.name));

/** 合并函数 / 方法属性（U1）：保留 .jni 的声明属性，并并入 .jn 的实现属性（如 @safe） */
function mergeFnAttrs(bpAttrs: readonly Attribute[], imAttrs: readonly Attribute[]): readonly Attribute[] {
  const implOnly = imAttrs.filter((a) => IMPL_ATTR_NAMES.has(a.name));
  return implOnly.length === 0 ? bpAttrs : [...bpAttrs, ...implOnly];
}

/** 合并同干 .jni 蓝图与 .jn 实现（台账 D195～D197、U1、D340 #1）：统一以 .jni 为准，按规范化约束键精确配对合并，严禁同目标多固有 impl 交叉复制方法 */
function mergePairedAst(bpFile: ModuleFile | null, implFile: ModuleFile | null, primaryPath: string): ModuleFile {
  if (bpFile === null && implFile !== null) return implFile;
  if (implFile === null && bpFile !== null) return bpFile;
  const bp = bpFile!;
  const im = implFile!;
  const boundCtx = buildBoundAliasContextFromFiles([coreOf(bp), coreOf(im)]);
  const fullKeyOf = (d: ImplDecl): string => `${implEntityKey(d)}${canonImplBoundsSuffix(coreOf({ kind: "ModuleFile", module: null, items: [d], span: d.span }).items[0] as CoreImplDecl, boundCtx)}`;
  const imFnBodies = new Map<string, FnDecl>();
  const imImplsByBase = new Map<string, ImplDecl[]>();
  const imFullKey = new Map<ImplDecl, string>();
  for (const it of im.items) {
    if (it.kind === "FnDecl" && it.body !== null) imFnBodies.set(it.name, it);
    else if (it.kind === "ImplDecl") {
      const base = implEntityKey(it);
      const list = imImplsByBase.get(base) ?? [];
      list.push(it);
      imImplsByBase.set(base, list);
      imFullKey.set(it, fullKeyOf(it));
    }
  }
  const allBpMemByBase = new Map<string, Set<string>>();
  const bpFullKeys = new Set<string>();
  for (const it of bp.items) {
    if (it.kind !== "ImplDecl") continue;
    const base = implEntityKey(it);
    bpFullKeys.add(fullKeyOf(it));
    let set = allBpMemByBase.get(base);
    if (set === undefined) {
      set = new Set<string>();
      allBpMemByBase.set(base, set);
    }
    for (const m of it.members) {
      if (m.kind === "FnDecl") set.add(m.name);
    }
  }
  const bpFnNames = new Set<string>();
  const bpTypeNames = new Set<string>();
  const consumedImFns = new Map<ImplDecl, Set<string>>();
  const fullyConsumedImImpls = new Set<ImplDecl>();
  const markConsumed = (blk: ImplDecl, fnName: string): void => {
    let set = consumedImFns.get(blk);
    if (set === undefined) {
      set = new Set<string>();
      consumedImFns.set(blk, set);
    }
    set.add(fnName);
  };
  const items: TopDecl[] = [];
  for (const it of bp.items) {
    if (it.kind === "FnDecl") {
      bpFnNames.add(it.name);
      const imFn = imFnBodies.get(it.name);
      items.push(imFn !== undefined ? ({ ...it, attrs: mergeFnAttrs(it.attrs, imFn.attrs), body: imFn.body } as FnDecl) : it);
    } else if (it.kind === "StructDecl" || it.kind === "EnumDecl" || it.kind === "ErrorDecl" || it.kind === "TraitDecl" || it.kind === "TypeAliasDecl") {
      bpTypeNames.add(it.name);
      items.push(it);
    } else if (it.kind === "ImplDecl") {
      const base = implEntityKey(it);
      const fk = fullKeyOf(it);
      const allBpMems = allBpMemByBase.get(base) ?? new Set<string>();
      const allImForBase = imImplsByBase.get(base) ?? [];
      // 规则 A：优先精确匹配同规范化约束键的 .jn impl 块
      const exactBlocks = allImForBase.filter((blk) => imFullKey.get(blk) === fk);
      // 规则 B（跨模块未展开约束别名兜底）：仅在未按规则 A 匹配任何 .jni 块的同目标 .jn 块中，按本块声明的方法名合入函数体，绝不交叉复制其他 .jni 块方法
      const fallbackBlocks = allImForBase.filter((blk) => !bpFullKeys.has(imFullKey.get(blk) ?? ""));
      const exactMemByName = new Map<string, { blk: ImplDecl; fn: FnDecl }>();
      for (const blk of exactBlocks) {
        for (const m of blk.members) {
          if (m.kind === "FnDecl" && m.body !== null && !exactMemByName.has(m.name)) {
            exactMemByName.set(m.name, { blk, fn: m });
          }
        }
      }
      const fallbackMemByName = new Map<string, { blk: ImplDecl; fn: FnDecl }>();
      for (const blk of fallbackBlocks) {
        for (const m of blk.members) {
          if (m.kind === "FnDecl" && m.body !== null && !fallbackMemByName.has(m.name)) {
            fallbackMemByName.set(m.name, { blk, fn: m });
          }
        }
      }
      const members = it.members.map((m) => {
        if (m.kind !== "FnDecl") return m;
        const hit = exactMemByName.get(m.name) ?? fallbackMemByName.get(m.name);
        if (hit !== undefined) {
          markConsumed(hit.blk, m.name);
          return { ...m, attrs: mergeFnAttrs(m.attrs, hit.fn.attrs), body: hit.fn.body } as FnDecl;
        }
        return m;
      });
      // 仅从规则 A 精确匹配的同约束块合入模块私有辅助方法（不在该目标任一 .jni 块声明中），防止跨约束块污染或重复复制
      for (const blk of exactBlocks) {
        fullyConsumedImImpls.add(blk);
        const already = consumedImFns.get(blk);
        for (const m of blk.members) {
          if (m.kind === "FnDecl" && !allBpMems.has(m.name) && !(already?.has(m.name) ?? false)) {
            markConsumed(blk, m.name);
            members.push(m);
          }
        }
      }
      items.push({ ...it, members } as ImplDecl);
    } else {
      items.push(it);
    }
  }
  for (const it of im.items) {
    if (it.kind === "FnDecl" && bpFnNames.has(it.name)) continue;
    if ((it.kind === "StructDecl" || it.kind === "EnumDecl" || it.kind === "ErrorDecl" || it.kind === "TraitDecl" || it.kind === "TypeAliasDecl") && bpTypeNames.has(it.name)) continue;
    if (it.kind === "ImplDecl") {
      if (fullyConsumedImImpls.has(it)) continue;
      const consumed = consumedImFns.get(it);
      if (consumed === undefined || consumed.size === 0) {
        items.push(it);
      } else {
        const remaining = it.members.filter((m) => !(m.kind === "FnDecl" && consumed.has(m.name)));
        if (remaining.length > 0) items.push({ ...it, members: remaining } as ImplDecl);
      }
      continue;
    }
    items.push(it);
  }
  return {
    kind: "ModuleFile",
    module: im.module ?? bp.module,
    items,
    span: im.span ?? bp.span ?? { file: primaryPath, startLine: 1, startCol: 1, endLine: 1, endCol: 1 },
  };
}

/** 包实例标识的唯一铸造点（设计 §2.1）：标准库固定 `"std"`；其余本地路径包取规范化（真实路径、正斜杠、盘符小写）绝对路径 */
export function mintPkgId(dir: string): PkgId {
  let real = resolve(dir);
  try {
    real = realpathSync.native(dir);
  } catch {
    // 目录不存在时按字面路径
  }
  if (STD_REAL !== null && real === STD_REAL) return STD_PKG_ID;
  const norm = real.replace(/\\/g, "/").replace(/^([A-Za-z]):/, (_m, d: string) => `${d.toLowerCase()}:`);
  return `path:${norm}`;
}

/** 去掉 scope 的包名末段（`@acme/json` → `json`） */
function shortNameOf(raw: string): string {
  const i = raw.lastIndexOf("/");
  return i < 0 ? raw : raw.slice(i + 1);
}

/** 某个包装载过程里要带着走的上下文 */
interface PkgLoadCtx {
  readonly pkgId: PkgId;
  readonly pkgDir: string;
  /** 清单里的包名去 scope 后的末段，或目录基名 */
  readonly pkgName: string;
  readonly visMap: ReadonlyMap<string, "pub" | "pkg">;
  readonly diags: PkgDiag[];
  readonly target: TargetConfig;
}

function parsePairedModule(stemPath: string, ctx: PkgLoadCtx): LoadedModule | null {
  const { pkgDir, pkgName, visMap, pkgId, target } = ctx;
  const bpCandidate = `${stemPath}.jni`;
  const implCandidate = `${stemPath}.jn`;
  const bpPath = existsSync(bpCandidate) ? resolve(bpCandidate) : null;
  const implPath = existsSync(implCandidate) ? resolve(implCandidate) : null;
  if (bpPath === null && implPath === null) return null;
  const bpRaw = bpPath !== null ? parseRawModuleFile(bpPath) : null;
  const implRaw = implPath !== null ? parseRawModuleFile(implPath) : null;
  const bpFile = bpRaw?.file ?? null;
  const bpTestFile = bpRaw?.testFile ?? null;
  let implFile = implRaw?.file ?? null;
  if (bpFile === null && implFile === null) return null;
  // R19 §2.1 / §5：.jni 蓝图文件（含 jenny_test 段）禁止 @spin if / @spin for / @spin error / $k / const {}（报 E0105_JNI_PARSE_ERROR）
  const bpSpinErrors: ModuleParseDiag[] =
    bpFile !== null && bpRaw!.clean
      ? [...checkSpinIfInBlueprint(bpFile), ...(bpTestFile !== null ? checkSpinIfInBlueprint(bpTestFile) : [])].map((d) => ({
          code: d.code,
          message: `[${d.code}] ${d.message}`,
          fixRecipe: d.fixRecipe,
          span: d.span,
        }))
      : [];
  // R19 §2.2：.jn 实现文件在 mergePairedAst 与 scanEdges 之前完成第一类 @spin if 裁剪
  let spinDiags: readonly SemaDiagnostic[] = [];
  if (implFile !== null && implRaw!.clean) {
    const pruned = pruneSpinModule(implFile, target, bpFile !== null ? [bpFile] : undefined);
    implFile = pruned.file;
    spinDiags = pruned.diagnostics;
  }
  // 同干配对的两个文件都写了 `module` 头却不一致：硬报，不让 `.jn` 静默盖掉 `.jni`（P-13 §2.3、防线 FC-4 ③）
  if (bpFile?.module != null && implFile?.module != null && bpFile.module.path.join(".") !== implFile.module.path.join(".")) {
    ctx.diags.push({
      code: E0501,
      message: `配对的 \`${basename(bpPath!)}\` 与 \`${basename(implPath!)}\` 顶部 module 路径不一致（\`${bpFile.module.path.join(".")}\` ≠ \`${implFile.module.path.join(".")}\`）`,
      fixRecipe: FIX_E0501_PAIR,
      span: implFile.module.span,
    });
  }
  // 台账 D199：配对一致性检查（E0114 / E0115）迁至名字解析与 stampPackage 之后（sema/check.ts），这里只记录两侧是否解析干净
  const pairClean = bpFile !== null && implFile !== null && bpRaw!.clean && bpSpinErrors.length === 0 && implRaw!.clean;
  const parseDiags: readonly ModuleParseDiag[] = [...(bpRaw?.parseDiags ?? []), ...bpSpinErrors, ...(implRaw?.parseDiags ?? [])];
  const primaryPath = implPath ?? bpPath!;
  const merged = mergePairedAst(bpFile, implFile, primaryPath);
  const stem = basename(stemPath);
  const relStem = relative(pkgDir, stemPath).replace(/\\/g, "/");
  const modDeclPath = merged.module?.path.join(".") ?? "";
  const isRootFacade =
    resolve(dirname(stemPath)) === resolve(pkgDir) &&
    (stem === "mod" || stem === "pkg" || modDeclPath === pkgName);
  const moduleName = modDeclPath !== "" ? modDeclPath : (isRootFacade ? pkgName : relStem.replace(/\//g, "."));
  const strippedModDecl =
    modDeclPath.startsWith(`${pkgName}.`) ? modDeclPath.slice(pkgName.length + 1) : "";
  const relDirDotted =
    stem === "mod" || stem === "pkg"
      ? relative(pkgDir, dirname(stemPath)).replace(/\\/g, "/").replace(/\//g, ".")
      : "";
  const configuredVis =
    visMap.get(resolve(stemPath)) ??
    visMap.get(modDeclPath) ??
    (strippedModDecl !== "" ? visMap.get(strippedModDecl) : undefined) ??
    visMap.get(stem) ??
    visMap.get(relStem.replace(/\//g, ".")) ??
    (relDirDotted !== "" && relDirDotted !== "." ? visMap.get(relDirDotted) : undefined);
  const vis: "pub" | "pkg" = configuredVis ?? (isRootFacade ? "pub" : "pkg");
  const pkgModKey = pkgModKeyOf(pkgId, modDeclPath);
  // 模块身份写在每个物理文件对应的 Core 节点上（唯一入口 stampModuleIdentity）：配对的 .jni / .jn 与合并后的节点共享一个键
  for (const f of new Set<ModuleFile | null>([merged, bpFile, bpTestFile, implFile])) {
    if (f !== null) stampModuleIdentity(coreOf(f), pkgId, pkgModKey);
  }
  return {
    path: primaryPath,
    bpPath,
    implPath,
    bpFile,
    bpTestFile,
    implFile,
    pairClean,
    parseDiags,
    ...(spinDiags.length > 0 ? { spinDiags } : {}),
    module: moduleName,
    file: merged,
    isBlueprint: implFile === null,
    pkgDir: resolve(pkgDir),
    pkgId,
    pkgModKey,
    vis,
  };
}

const FIX_E0501_PAIR = "同干的 .jni 与 .jn 顶部的 module 路径必须相同：改成同一个路径，或删掉其中一个文件的 module 头。";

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

/** 子目录是否自成一个独立包根（P-13 §2.1：Tapestry.toml 为唯一包根标识；兼容含 pkg.jni 门面的依赖子目录），或是本包声明的依赖目录 */
function isSubPkgRoot(dir: string, depDirSet: ReadonlySet<string>): boolean {
  const abs = resolve(dir);
  return depDirSet.has(abs) || existsSync(join(abs, "Tapestry.toml")) || existsSync(join(abs, "pkg.jni"));
}

function treeIndex(root: string, ctx: PkgLoadCtx, depDirSet: ReadonlySet<string>): LoadedModule[] {
  const out: LoadedModule[] = [];
  for (const stem of dirStems(root)) {
    const m = parsePairedModule(stem, ctx);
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
    out.push(...treeIndex(sub, ctx, depDirSet));
  }
  return out;
}

// ---------------------------------------------------------------------------
// 导入解析（设计 §2.3）：调用方包的名字空间里唯一的一套规则，装载器构边、ModulePaths、skip_gate 共用
// ---------------------------------------------------------------------------

/** 导入解析需要的包目录集合（`LoadedPackage` 满足它） */
export interface ImportScope {
  readonly catalogs: ReadonlyMap<PkgId, PkgCatalog>;
}

export type ImportResolution =
  | { readonly kind: "module"; readonly mod: LoadedModule }
  | { readonly kind: "unloaded" }
  | { readonly kind: "missing"; readonly message: string; readonly undeclaredRoot?: true };

/**
 * 调用方包 `callerPkgId` 里 `import <path>` 的解析。三支互不重叠（装载时已保证标准库名、本包 `[dependencies]` 别名、本包模块首段两两互斥）：
 *   1. 首段 `std`：工具链内置的标准库包（R4），免声明；
 *   2. 首段是本包 `[dependencies]` 的局部别名：被调包的根模块或对外的子模块——被调包内部 `module` 头怎么写、它自己依赖了谁，调用方都看不见；
 *   3. 其余：只查本包自有模块。有清单的包里查不到一律 `missing`（防线 FC-1，不回退到别的包、不当作蓝图不可用放行）；
 *      无清单单文件模式里 2 段及以上是蓝图不可用的外部模块（surface/02 §7 第 7 条）。
 * 模块可见性（`pkg` / `pub`）不在这里判：命中的模块照常返回，导入处的 `E0504` 由 `checkModuleGraph` 报
 */
export function resolveImportInPkg(scope: ImportScope, callerPkgId: PkgId, path: readonly string[]): ImportResolution {
  const seg0 = path[0] ?? "";
  const rest = path.slice(1);
  const dotted = path.join(".");
  if (seg0 === "std") {
    const std = scope.catalogs.get(STD_PKG_ID);
    if (std === undefined) return { kind: "unloaded" };
    const hit = std.ownByModPath.get(dotted);
    return hit !== undefined ? { kind: "module", mod: hit } : { kind: "missing", message: `包 \`std\` 里没有模块 \`${rest.join(".") || "std"}\`` };
  }
  const caller = scope.catalogs.get(callerPkgId);
  if (caller === undefined) return { kind: "unloaded" };
  const dep = caller.depAliases.get(seg0);
  if (dep !== undefined) {
    if (dep.kind === "unloaded") return { kind: "unloaded" };
    if (dep.kind === "invalid") return { kind: "missing", message: `\`${seg0}\` 已在本包 Tapestry.toml 的 [dependencies] 里声明，但它的 path 无效（${dep.path}），无法装载` };
    const target = scope.catalogs.get(dep.targetPkgId);
    if (target === undefined) return { kind: "missing", message: `依赖 \`${seg0}\` 的包没有装载` };
    if (rest.length === 0) {
      return target.rootModule !== null ? { kind: "module", mod: target.rootModule } : { kind: "missing", message: `包 \`${seg0}\` 没有根模块` };
    }
    const sub = target.submodules.get(rest.join("."));
    return sub !== undefined ? { kind: "module", mod: sub } : { kind: "missing", message: `包 \`${seg0}\` 里没有模块 \`${rest.join(".")}\`` };
  }
  if (callerPkgId === "") return { kind: "unloaded" }; // 无清单单文件模式：1 段导入由 checkModuleGraph 报 E0504，2 段及以上是蓝图不可用的外部模块
  const own = caller.ownByModPath.get(dotted);
  if (own !== undefined) return { kind: "module", mod: own };
  for (const k of caller.ownByModPath.keys()) {
    if (k === seg0 || k.startsWith(`${seg0}.`)) return { kind: "missing", message: `包 \`${seg0}\` 里没有模块 \`${rest.join(".") || seg0}\`` };
  }
  return { kind: "missing", message: `\`${seg0}\` 不是本包的模块，也没有在本包 Tapestry.toml 的 [dependencies] 里声明（传递依赖不能直接导入）`, undeclaredRoot: true };
}

/**
 * 以入口文件为锚装载依赖闭包。
 *   - 向上搜索 Tapestry.toml 定位根包目录；
 *   - 若未找到 Tapestry.toml，进入无清单单文件模式（仅装载入口文件及同干伴生文件）。
 */
export function loadPackage(
  entryPath: string,
  targetPtrBytes: 4 | 8 = 8,
  targetOverrides?: TargetConfigOverrides,
): LoadedPackage {
  const absEntry = resolve(entryPath);
  const entryDir = resolve(dirname(absEntry));
  const foundRoot = findPkgRoot(entryDir);
  const isManifestLess = foundRoot === null;
  const rootDir = foundRoot ?? entryDir;
  let effectiveTarget: TargetConfig = resolveTargetConfig(targetPtrBytes, targetOverrides, undefined, isManifestLess);

  const grants = new Map<string, Set<string>>();
  const depGrants = new Map<string, Set<string>>();
  const pkgNames = new Map<string, string>();
  const ffiByPkg = new Map<string, Map<string, TomlFfiEntry>>();
  const depEdgeGrants = new Map<string, Map<string, Set<string>>>();
  const stdGrantsByPkg = new Map<string, Set<string>>();
  const buildByPkg = new Map<string, PkgBuildConfig>();
  const manifestDiags: PkgDiag[] = [];
  const catalogs = new Map<PkgId, PkgCatalog>();
  const modules: LoadedModule[] = [];
  const seenStem = new Set<string>();
  const cAliases = new Set<string>();
  const edges = new Map<LoadedModule, ImportEdge[]>();
  const queue: LoadedModule[] = [];
  const byStem = new Map<string, LoadedModule>();
  const headerSeen = new Map<string, LoadedModule>();
  let rootPkgName = basename(rootDir);
  grants.set(rootDir, new Set());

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

  /** 把模块登记进它所属包的名字空间（本包路径表、对外子模块表、根门面）并检查同包重复 `module` 路径 */
  const registerModule = (m0: LoadedModule | null, cat: PkgCatalog, ctx: PkgLoadCtx, extraKeys: readonly string[] = []): void => {
    if (m0 === null) return;
    const pkgName = ctx.pkgName;
    const stemKey = m0.path.replace(/\.(jni|jn)$/, "");
    const firstTime = !seenStem.has(stemKey);
    // 同一个物理文件对只有一个模块节点：[modules] 再次指到已登记的文件时沿用先登记的那个
    const m = byStem.get(stemKey) ?? m0;
    if (firstTime) {
      seenStem.add(stemKey);
      byStem.set(stemKey, m);
      modules.push(m);
      queue.push(m);
      // 同一个包里两个不同文件声明同一个非空 `module` 路径：硬报，不静默丢掉后者（防线 FC-4 ③）
      if (m.file.module != null && m.file.module.path.length > 0) {
        const hk = `${cat.pkgId}\u0000${m.file.module.path.join(".")}`;
        const prior = headerSeen.get(hk);
        if (prior !== undefined) {
          manifestDiags.push({
            code: E0501,
            message: `模块路径 \`${m.file.module.path.join(".")}\` 在包 \`${pkgName}\` 里重复声明（${basename(prior.path)} 与 ${basename(m.path)}）`,
            fixRecipe: "同一个包里每个 module 路径只能由一对 .jni/.jn 文件声明：改掉其中一个 module 头。",
            span: m.file.module.span,
          });
        } else {
          headerSeen.set(hk, m);
        }
      }
    }
    const setOwn = (k: string): void => {
      if (!cat.ownByModPath.has(k)) cat.ownByModPath.set(k, m);
    };
    const setSub = (k: string): void => {
      if (k !== "" && !cat.submodules.has(k)) cat.submodules.set(k, m);
    };
    const stripPkg = (k: string): string => (k === pkgName ? "" : k.startsWith(`${pkgName}.`) ? k.slice(pkgName.length + 1) : k);
    if (m.module !== "") {
      setOwn(m.module);
      if (stripPkg(m.module) === "") cat.rootModule ??= m;
      else setSub(stripPkg(m.module));
    }
    const stem = basename(stemKey);
    if (stem !== "mod" && stem !== "pkg") {
      setOwn(`${pkgName}.${stem}`);
      setOwn(stem);
      setSub(stem);
    } else if (resolve(dirname(stemKey)) === resolve(ctx.pkgDir)) {
      setOwn(pkgName);
      cat.rootModule ??= m;
    } else {
      setOwn(pkgName);
    }
    for (const k of extraKeys) {
      setOwn(k);
      if (!k.startsWith(`${pkgName}.`)) setOwn(`${pkgName}.${k}`);
      setSub(stripPkg(k));
    }
  };

  /** 装载一个包（含它的依赖，递归）；同一个包身份只装一次。返回它的 `PkgId` */
  const loadOne = (dir: string, isRoot: boolean): PkgId => {
    const absDir = resolve(dir);
    const pkgId = isRoot && isManifestLess ? "" : mintPkgId(absDir);
    if (catalogs.has(pkgId)) return pkgId;
    const dt = join(absDir, "Tapestry.toml");
    const man: TomlManifest | null = (isRoot && isManifestLess) || !existsSync(dt) ? null : parseToml(readFileSync(dt, "utf8"), dt, absDir);
    if (man !== null) {
      manifestDiags.push(...man.diags);
      ffiByPkg.set(absDir, man.ffi);
      grants.set(absDir, man.packageAllow ?? new Set());
      buildByPkg.set(absDir, man.build);
      if (isRoot) {
        effectiveTarget = resolveTargetConfig(targetPtrBytes, targetOverrides, man.build, isManifestLess);
      }
    } else {
      buildByPkg.set(absDir, DEFAULT_PKG_BUILD_CONFIG);
      if (!isRoot) grants.set(absDir, grants.get(absDir) ?? new Set());
      if (isRoot) {
        effectiveTarget = resolveTargetConfig(targetPtrBytes, targetOverrides, DEFAULT_PKG_BUILD_CONFIG, isManifestLess);
      }
    }
    const rawPkgName = man?.packageName !== null && man?.packageName !== undefined && man.packageName !== "" ? man.packageName : null;
    const pkgName = shortNameOf(rawPkgName ?? basename(absDir));
    if (isRoot && rawPkgName !== null) rootPkgName = rawPkgName;
    const displayName = isRoot ? rootPkgName : (rawPkgName ?? basename(absDir));
    pkgNames.set(absDir, displayName);
    const cat: PkgCatalog = {
      pkgId,
      pkgDir: absDir,
      rawPkgName,
      shortName: pkgName,
      rootModule: null,
      ownByModPath: new Map(),
      submodules: new Map(),
      depAliases: new Map(),
    };
    catalogs.set(pkgId, cat);
    const ctx: PkgLoadCtx = { pkgId, pkgDir: absDir, pkgName, visMap: buildVisMap(absDir, man), diags: manifestDiags, target: effectiveTarget };

    // [dependencies]：只属于本包的局部别名（设计 §2.3）。依赖目录先登记再递归，所以依赖环不会无限递归
    const depDirSet = new Set<string>();
    const edgeGrants = new Map<string, Set<string>>();
    if (man !== null) depEdgeGrants.set(absDir, edgeGrants);
    const pendingDeps: Array<[string, string]> = [];
    for (const e of man?.deps ?? []) {
      if (isRoot) depGrants.set(e.name, e.allowEffects);
      if (e.name === "std") {
        stdGrantsByPkg.set(absDir, e.allowEffects);
        // `std` 是工具链内置的保留名：不得绑到别的目录（防线 FC-4 ②）
        if (e.hasPath && (STD_REAL === null || mintPkgId(resolve(absDir, e.path)) !== STD_PKG_ID)) {
          manifestDiags.push({
            code: E0514,
            message: `${dt}：[dependencies].std 是工具链内置标准库的保留名，不得指向别的目录（${e.path}）`,
            fixRecipe: FIX_E0514,
            span: e.span,
          });
        }
        continue;
      }
      if (!e.hasPath) {
        cat.depAliases.set(e.name, { kind: "unloaded", rawSpec: e.rawSpec });
        continue;
      }
      const depDir = resolve(join(absDir, e.path));
      if (!existsSync(depDir)) {
        // 已声明本地路径的依赖不能退化成蓝图不可用：路径无效就是清单错误（防线 FC-2）
        manifestDiags.push({ code: E0514, message: `${dt}：[dependencies].${e.name} 的 path 不存在（${e.path}）`, fixRecipe: FIX_E0514, span: e.span });
        cat.depAliases.set(e.name, { kind: "invalid", path: e.path });
        continue;
      }
      if (depDir === absDir) continue;
      depDirSet.add(depDir);
      edgeGrants.set(depDir, e.allowEffects);
      pendingDeps.push([e.name, depDir]);
    }

    // 保留名与本包模块名互斥：模块先于别名登记，别名撞名在登记后核对
    const treeMods = isRoot && isManifestLess ? [] : treeIndex(absDir, ctx, depDirSet);
    if (isRoot) {
      const entryStem = absEntry.replace(/\.(jni|jn)$/, "");
      const entryMod = parsePairedModule(entryStem, ctx);
      registerModule(entryMod, cat, ctx);
      entryModule = entryMod;
    }
    for (const fm of treeMods) registerModule(fm, cat, ctx);
    for (const me of man?.mods ?? []) {
      if (me.path === null) continue;
      const st = resolve(absDir, me.path).replace(/\.(jni|jn)$/, "");
      const fm = parsePairedModule(st, ctx);
      const hdr = fm?.file.module?.path.join(".") ?? "";
      if (fm !== null && hdr !== "" && hdr !== me.key && hdr !== `${pkgName}.${me.key}` && hdr !== `${displayName}.${me.key}`) {
        // 文件顶部的 module 头与 [modules] 里的逻辑名不一致（P-13 §2.3、防线 FC-4 ③）
        manifestDiags.push({
          code: E0501,
          message: `${basename(fm.path)} 顶部的 module \`${hdr}\` 与 Tapestry.toml [modules].${me.key} 的逻辑名不一致（应为 \`${me.key}\` 或 \`${pkgName}.${me.key}\`）`,
          fixRecipe: "让文件顶部的 module 头与 [modules] 的键一致，或改 [modules] 的键。",
          span: fm.file.module?.span ?? me.span,
        });
      }
      registerModule(fm, cat, ctx, [me.key]);
    }

    // [dependencies] 别名与本包名字空间互斥（防线 FC-4 ②）
    for (const [alias] of pendingDeps) {
      const clashesOwn = alias === pkgName || [...cat.ownByModPath.keys()].some((k) => k === alias || k.startsWith(`${alias}.`));
      if (clashesOwn) {
        manifestDiags.push({
          code: E0514,
          message: `${dt}：[dependencies].${alias} 与本包 \`${pkgName}\` 自己的模块名冲突——依赖别名与本包模块的首段同名，导入时分不清`,
          fixRecipe: FIX_E0514,
          span: man!.deps.find((x) => x.name === alias)!.span,
        });
      }
    }
    for (const [alias, depDir] of pendingDeps) {
      cat.depAliases.set(alias, { kind: "loaded", targetPkgId: loadOne(depDir, false) });
    }
    return pkgId;
  };

  // 入口所在包（根包）：入口先装、先登记（`modules[0]` 是入口）
  let entryModule: LoadedModule | null = null;
  const rootPkgId = loadOne(rootDir, true);
  void rootPkgId;
  const entry = entryModule as LoadedModule | null;

  // 本包自有模块首段不得取保留名 `std`（非标准库包里写 `module std.*`，防线 FC-4 ②）
  for (const m of modules) {
    if (m.pkgId !== STD_PKG_ID && m.file.module != null && m.file.module.path[0] === "std") {
      manifestDiags.push({
        code: E0514,
        message: `${basename(m.path)}：module \`${m.module}\` 的首段 \`std\` 是工具链内置标准库的保留名，用户包不得使用`,
        fixRecipe: FIX_E0514,
        span: m.file.module.span,
      });
    }
  }

  // 标准库：任何包写了 `import std.X` 就按路径包挂载（内置、PkgId 固定 "std"、免在 [dependencies] 声明）
  const scope: ImportScope = { catalogs };
  const mountStd = (): void => {
    if (!catalogs.has(STD_PKG_ID) && STD_REAL !== null) loadOne(STD_DIR, false);
  };

  const moduleByKey = new Map<string, LoadedModule>();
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
      const isStd = imp.path[0] === "std";
      if (isStd) mountStd();
      const r = resolveImportInPkg(scope, m.pkgId, imp.path);
      es.push({
        decl: imp,
        target: r.kind === "module" ? r.mod : null,
        stdTag: isStd ? (imp.path[1] ?? imp.path[imp.path.length - 1] ?? null) : null,
        ...(r.kind === "missing" ? { unresolved: r.message } : {}),
      });
    }
    edges.set(m, es);
  };

  // 装载 std 之后新进来的模块也要扫边：队列边扫边长
  while (queue.length > 0) {
    const m = queue.shift()!;
    if (enqueued.has(m.path)) continue;
    enqueued.add(m.path);
    scanEdges(m);
  }
  for (const m of modules) if (!moduleByKey.has(m.pkgModKey)) moduleByKey.set(m.pkgModKey, m);

  return {
    rootDir,
    entry,
    modules,
    catalogs,
    moduleByKey,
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
    buildByPkg,
    targetConfig: effectiveTarget,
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
 * 类型名节点指到的声明所在的模块（S2.1b-4 D56，裁定 2）：按名字解析写在节点上的身份键 `<包级模块键>:<名>` 找（键里带 `pkg_id`，跨包同名模块不会串），不按末段名去包里碰运气——
 * 本地同名类型不再被判成另一个包的类型。内建名（没有键）与蓝图不可用的外部成员（`?` 键）没有属主模块
 */
function declOwner(pkg: LoadedPackage, t: KeyedType | undefined): LoadedModule | null {
  const base = typeBase(t);
  const key = base?.declKey;
  if (key === undefined || key.startsWith("?")) return null;
  const i = key.lastIndexOf(":");
  if (i < 0) return null;
  const mod = key.slice(0, i);
  const found = pkg.moduleByKey.get(mod);
  if (found !== undefined) return found;
  if (mod === "<main>") return pkg.entry;
  return null;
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
  // D396 / FC-16：先收集全包 TypeAliasDecl 映射，经唯一入口 resolveImplTargetType 展开后再判包属主
  const typeAliases = new Map<string, CoreTypeAliasDecl>();
  for (const m of pkg.modules) {
    const mk = m.pkgModKey || moduleKeyOf(m.file);
    for (const it0 of itemsOf(m)) {
      if (it0.kind !== "TypeAliasDecl") continue;
      const ta = it0 as unknown as CoreTypeAliasDecl;
      if (ta.targets.length === 1) {
        typeAliases.set(declKeyOf(mk, ta.name), ta);
        if (mk === "<main>" && !typeAliases.has(ta.name)) typeAliases.set(ta.name, ta);
      }
    }
  }
  for (const m of pkg.modules) {
    for (const it0 of itemsOf(m)) {
      if (it0.kind !== "ImplDecl") continue;
      const it = it0 as unknown as CoreImplDecl;
      if (it.members.length > 0 && it.members.every((mem) => mem.kind === "FnDecl" && mem.spunOrigin !== undefined)) continue;
      const resolvedHost = resolveImplTargetType(it, typeAliases, keyOf) as unknown as KeyedType;
      if (it.forType === null) {
        const typeMod = declOwner(pkg, resolvedHost);
        if (typeMod !== null && typeMod.pkgId !== m.pkgId) {
          diags.push({
            code: E0513,
            message: `impl ${it.target.path.join(".")}：孤儿固有 impl——类型属包 ${pkgDisplayName(pkg, typeMod.pkgDir)}，不得在包 ${pkgDisplayName(pkg, m.pkgDir)} 内编写固有 impl`,
            fixRecipe: FIX_E0513,
            span: it.span,
          });
        }
        continue;
      }
      const traitName = it.target.path.join(".");
      const typeName = typeBaseName(resolvedHost as unknown as { kind: string; path?: readonly string[]; inner?: unknown });
      const traitMod = declOwner(pkg, it.target as unknown as KeyedType);
      const typeMod = declOwner(pkg, resolvedHost);
      if (traitMod === null && typeMod === null) continue;
      const pImpl = m.pkgId;
      const pTrait = traitMod !== null ? traitMod.pkgId : null;
      const pType = typeMod !== null ? typeMod.pkgId : null;
      if (pImpl !== pTrait && pImpl !== pType) {
        diags.push({
          code: E0513,
          message: `impl ${traitName} for ${typeName}：孤儿 impl——impl 在包 ${pkgDisplayName(pkg, m.pkgDir)}，trait 属包 ${traitMod !== null ? pkgDisplayName(pkg, traitMod.pkgDir) : "?"}，type 属包 ${typeMod !== null ? pkgDisplayName(pkg, typeMod.pkgDir) : "?"}`,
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
      const subLast = e.decl.path[e.decl.path.length - 1];
      if (subLast !== undefined && !out.has(subLast)) out.set(subLast, "pub");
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
  targetModules: Set<LoadedModule>;
} {
  const targetModules = new Set<LoadedModule>();
  for (const m of pkg.modules) {
    if (m.pkgDir !== pkgDir) continue;
    const isPubMod = (m.vis ?? "pkg") === "pub";
    if (!isPubMod) continue;
    for (const e of pkg.edges.get(m) ?? []) {
      // 门面的 pub import 写的是门面所在包的路径，不是调用方的写法：按解析到的模块节点比，不比路径字符串
      if (e.decl.isPub && e.decl.names === null && e.target !== null) targetModules.add(e.target);
    }
  }
  return { targetModules };
}

/**
 * 入口文件导入闭包内依赖模块（不含入口自身）的围栏/词法/解析期错误诊断（台账 D226，单一查询入口）。
 * 覆盖：直接导入、成员导入、多级传递依赖、含环依赖、配对 .jni/.jn 与纯 .jni 依赖；
 * 若某被导入模块的 `module` 行自身损坏或围栏未闭合导致常规导入边未能解析（e.target === null），
 * 亦按包内相对路径反查该破损模块并纳入闭包，避免退化为假 E0347 级联；未被导入的无关兄弟模块绝不受影响。
 */
export function importedParseDiagnostics(pkg: LoadedPackage): readonly ModuleParseDiag[] {
  if (pkg.entry === null) return [];
  const visited = new Set<LoadedModule>([pkg.entry]);
  const queue: LoadedModule[] = [pkg.entry];
  const out: ModuleParseDiag[] = [];

  const matchBrokenImport = (src: LoadedModule, impPath: readonly string[]): LoadedModule | null => {
    if (impPath.length === 0) return null;
    const callerCat = pkg.catalogs.get(src.pkgId);
    if (callerCat === undefined) return null;
    const seg0 = impPath[0]!;
    const rest = impPath.slice(1);
    let targetPkgId: PkgId | null = null;
    const candidateRels: string[] = [];
    if (seg0 === "std") {
      targetPkgId = STD_PKG_ID;
      if (rest.length > 0) candidateRels.push(rest.join("/"), `${rest.join("/")}/mod`);
    } else {
      const dep = callerCat.depAliases.get(seg0);
      if (dep !== undefined) {
        if (dep.kind !== "loaded") return null;
        targetPkgId = dep.targetPkgId;
        if (rest.length === 0) candidateRels.push("mod", "pkg");
        else candidateRels.push(rest.join("/"), `${rest.join("/")}/mod`);
      } else if (src.pkgId !== "") {
        targetPkgId = src.pkgId;
        if (seg0 === callerCat.shortName && rest.length > 0) {
          candidateRels.push(rest.join("/"), `${rest.join("/")}/mod`);
        }
        candidateRels.push(impPath.join("/"), `${impPath.join("/")}/mod`);
      }
    }
    if (targetPkgId === null || candidateRels.length === 0) return null;
    const targetCat = pkg.catalogs.get(targetPkgId);
    if (targetCat === undefined) return null;
    for (const m of pkg.modules) {
      if (m === pkg.entry || m.pkgId !== targetPkgId || m.parseDiags === undefined || m.parseDiags.length === 0) continue;
      const relStem = relative(targetCat.pkgDir, m.path).replace(/\\/g, "/").replace(/\.(jni|jn)$/, "");
      if (candidateRels.includes(relStem)) return m;
    }
    return null;
  };

  while (queue.length > 0) {
    const cur = queue.shift()!;
    for (const e of pkg.edges.get(cur) ?? []) {
      const target = e.target ?? (e.unresolved !== undefined ? matchBrokenImport(cur, e.decl.path) : null);
      if (target === null || visited.has(target)) continue;
      visited.add(target);
      queue.push(target);
      if (target.parseDiags !== undefined && target.parseDiags.length > 0) out.push(...target.parseDiags);
    }
  }
  return out;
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

/** 跨包 Trait impl 可见性过滤器（surface/02 §4.3，Q1 = A，台账 D340 #2，设计卡 FC-4） */
export type ImplVisibilityFilter = (file: CoreModuleFile, impl: CoreImplDecl) => boolean;

/**
 * 构造目标模块 `targetMod` 的跨包 Trait impl 可见性过滤器（零平行状态表，纯图计算）：
 * - 仅作用于跨包 `Trait impl`（`file.pkgId !== targetMod.pkgId && impl.forType !== null`）；
 * - 同包模块之间维持传递可见，固有 `impl` 不受限；
 * - 跨包放行四条规则：① 直接导入或经无花括号 `pub import` 整模块导出；② Trait 经花括号 `pub import` 链重导出；
 *   ③ 非内建用户类型经花括号 `pub import` 链重导出的伴随 `impl`；④ 内建标准 Trait（Eq/Ord/Hash/Default/Clone）伴随非内建用户类型。
 */
export function buildVisibleImplFilter(pkg: LoadedPackage, targetMod: LoadedModule): ImplVisibilityFilter {
  const fullExportModKeys = new Set<string>([targetMod.pkgModKey]);
  const visibleTraitKeys = new Set<string>();
  /** surface/02 §4.3 规则 ③：经花括号 pub import 重导出的用户类型 → 允许声明伴随 impl 的模块集合（定义模块 + 重导出链经过模块） */
  const visibleTypeMods = new Map<string, Set<string>>();
  const targetPkgId = targetMod.pkgId ?? "";

  const addVisibleTypeMods = (typeKey: string, modKeys: readonly string[]): void => {
    let set = visibleTypeMods.get(typeKey);
    if (set === undefined) {
      set = new Set<string>();
      visibleTypeMods.set(typeKey, set);
    }
    for (const mk of modKeys) set.add(mk);
  };

  const recordExportedMember = (
    m: LoadedModule,
    name: string,
    chain: readonly string[],
    visiting: Set<string>,
  ): void => {
    const visitKey = `${m.pkgModKey}:${name}`;
    if (visiting.has(visitKey)) return;
    visiting.add(visitKey);
    const nextChain = [...chain, m.pkgModKey];
    const core = coreOf(m.file);
    for (const it of core.items) {
      if (it.kind === "TraitDecl" && it.name === name) {
        visibleTraitKeys.add(declKeyOf(m.pkgModKey, name));
      } else if (
        (it.kind === "StructDecl" || it.kind === "EnumDecl" || it.kind === "ErrorDecl" || it.kind === "TypeAliasDecl") &&
        it.name === name
      ) {
        addVisibleTypeMods(declKeyOf(m.pkgModKey, name), nextChain);
      }
    }
    for (const e of pkg.edges.get(m) ?? []) {
      if (!e.decl.isPub || e.target === null) continue;
      if (e.decl.names === null || e.decl.names.includes(name)) {
        recordExportedMember(e.target, name, nextChain, visiting);
      }
    }
    visiting.delete(visitKey);
  };

  const walkPubReexports = (m: LoadedModule, seenFull: Set<LoadedModule>): void => {
    for (const e of pkg.edges.get(m) ?? []) {
      if (!e.decl.isPub || e.target === null) continue;
      if (e.decl.names === null) {
        fullExportModKeys.add(e.target.pkgModKey);
        if (!seenFull.has(e.target)) {
          seenFull.add(e.target);
          walkPubReexports(e.target, seenFull);
        }
      } else {
        for (const n of e.decl.names) recordExportedMember(e.target, n, [m.pkgModKey], new Set());
      }
    }
  };

  for (const e of pkg.edges.get(targetMod) ?? []) {
    if (e.target === null) continue;
    fullExportModKeys.add(e.target.pkgModKey);
    if (e.decl.names === null) {
      walkPubReexports(e.target, new Set([e.target]));
    } else {
      for (const n of e.decl.names) recordExportedMember(e.target, n, [], new Set());
    }
  }

  return (file: CoreModuleFile, impl: CoreImplDecl): boolean => {
    // 固有 impl 不受限
    if (impl.forType === null) return true;
    // Q1 = A：仅作用于跨包（同包模块之间维持现行传递可见）
    if ((file.pkgId ?? "") === targetPkgId) return true;
    const fModKey = moduleKeyOf(file);
    // 规则 1：直接导入模块或经无花括号 pub import 整模块重导出
    if (fullExportModKeys.has(fModKey)) return true;
    // 规则 2：Trait 经门面花括号 pub import 重导出链对外可见
    const trKey = impl.target.declKey;
    if (trKey !== undefined && visibleTraitKeys.has(trKey)) return true;
    // 规则 3：非内建用户类型经门面花括号 pub import 重导出，且该 impl 声明在目标类型的定义或重导出模块中（surface/02 §4.3）
    if (impl.forType.kind === "TypeName" && impl.forType.declKey !== undefined) {
      const allowedMods = visibleTypeMods.get(impl.forType.declKey);
      if (allowedMods !== undefined && allowedMods.has(fModKey)) return true;
    }
    // 规则 4：内建标准 Trait（Eq/Ord/Hash/Default/Clone）伴随非内建用户类型不中断
    const trBare = impl.target.path[impl.target.path.length - 1] ?? "";
    if (
      (trKey === undefined || !trKey.includes(":")) &&
      BUILTIN_TRAITS.has(trBare) &&
      impl.forType.kind === "TypeName" &&
      impl.forType.declKey !== undefined &&
      impl.forType.declKey.includes(":")
    ) {
      return true;
    }
    return false;
  };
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

/** 单条已解析导入边的两级可见性判定（D458 根治：普通包与 std 边、有清单与无清单模式唯一入口） */
function checkImportEdgeVisibility(pkg: LoadedPackage, src: LoadedModule, e: ImportEdge, diags: PkgDiag[]): void {
  if (e.target === null) return;
  const imp = e.decl;
  const mp = imp.path.join(".");
  const target = e.target;
  const srcIsPubMod = (src.vis ?? "pkg") === "pub";
  const targetPkg = packageOf(target);
  const effMembers = effectiveMemberVis(pkg, target);

  if (src.pkgId !== "" && target.pkgId === src.pkgId) {
    // 同包（同一非空 pkg_id）：模块互见；但成员不得为模块私有，且 pub 模块不得 pub import 非 pub 成员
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
    return;
  }

  // 跨包（不同 pkg_id 或无清单单文件）：目标模块须 vis === "pub" 或被目标包门面整模块 pub import
  const exp = facadeExports(pkg, targetPkg);
  const targetName = pkgDisplayName(pkg, targetPkg);
  const targetModVis = target.vis ?? "pkg";
  const isModExported = targetModVis === "pub" || exp.targetModules.has(target);
  if (!isModExported) {
    diags.push({
      code: E0504,
      message: `import ${mp}：模块可见性为 pkg，未被包 ${targetName} 对外导出（未在 [modules] 标 vis = "pub" 且门面无 pub import ${mp}）`,
      fixRecipe: FIX_E0504,
      span: imp.span,
    });
    return;
  }
  for (const n of imp.names ?? []) {
    const v = effMembers.get(n);
    // 设计卡 FC-3：仅当成员确实存在且非 pub 时报 E0504；不存在（v === undefined）交由 resolver 报 E0347，绝不假叠报
    if (v !== undefined && v !== "pub") {
      diags.push({
        code: E0504,
        message: `import ${mp}.{${n}}：成员 ${n} 未对包外导出（${v === "pkg" ? "pkg 仅包内可见" : "模块私有"}）`,
        fixRecipe: FIX_E0504,
        span: imp.span,
      });
    }
  }
}

export function checkModuleGraph(pkg: LoadedPackage): PkgDiag[] {
  const diags: PkgDiag[] = [...pkg.manifestDiags];
  if (pkg.entry === null) return diags;

  // 无清单单文件模式：拒绝本地跨文件模块导入（P-13 §2.1）与任何未登记 FFI 导入（P-12 §3.2 E0505）；
  // 对 std 导入边执行同一两级可见性判定（D458，设计卡 FC-2）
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
      if (e.stdTag !== null) {
        if (e.target !== null) checkImportEdgeVisibility(pkg, pkg.entry, e, diags);
        continue;
      }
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

  // 防线 FC-1：有清单的包里，非入口模块（同包其他模块、依赖包）的导入在它自己所属包的名字空间里查不到——E0347。
  // 入口模块的导入由名字解析（ModulePaths）报；`std` 下尚未落地的 vNext 模块保持原行为，不报
  for (const [src, es] of pkg.edges) {
    if (src === pkg.entry) continue;
    for (const e of es) {
      if (e.unresolved === undefined || e.stdTag !== null) continue;
      diags.push({
        code: E0347,
        message: `import ${e.decl.path.join(".")}：${e.unresolved}`,
        fixRecipe: FIX_E0347_IMPORT,
        span: e.decl.span,
      });
    }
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

  // E0504：对可达模块（含入口模块、门面 pub import 链与 std 跨包边，设计卡 FC-3）做两级可见性判定
  const toCheck = [pkg.entry, ...reachableModules(pkg)];
  const checkedMods = new Set<LoadedModule>();
  for (const src of toCheck) {
    if (checkedMods.has(src)) continue;
    checkedMods.add(src);
    for (const e of pkg.edges.get(src) ?? []) {
      if (e.target === null) continue;
      checkImportEdgeVisibility(pkg, src, e, diags);
    }
  }
  return diags;
}
