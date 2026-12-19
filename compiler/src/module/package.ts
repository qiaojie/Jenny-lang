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
import type { ImportDecl, ModuleDecl, ModuleFile, TopDecl } from "../frontend/surface_ast.ts";
import { makeSpan, type SourceSpan } from "../frontend/span.ts";
import { E0501, FIX_E0105, parseErrorCode } from "../frontend/forbid.ts";
import { checkBlueprintPairing } from "../frontend/blueprint_signature.ts";
import { coreOf } from "../core/lower.ts";
import { declKeyOf, keyOf, moduleKeyOf, pkgModKeyOf, stampModuleIdentity, STD_PKG_ID, type FnDecl as CoreFnDecl, type ImplDecl as CoreImplDecl, type ModuleFile as CoreModuleFile, type TypeAliasDecl as CoreTypeAliasDecl } from "../core/ast.ts";
import { BUILTIN_TRAITS } from "../sema/builtins.ts";
import { resolveImplTargetType } from "../sema/type_subst.ts";
import type { SemaDiagnostic } from "../diagnostics/sema_diag.ts";
import type { PackageScope } from "../resolve/module_paths.ts";
import { resolveModule } from "../resolve/resolver.ts";
import {
  DEFAULT_PKG_BUILD_CONFIG,
  isValidGcPolicy,
  resolveTargetConfig,
  type GcPolicy,
  type PkgBuildConfig,
  type TargetConfig,
  type TargetConfigOverrides,
} from "../sema/target_config.ts";
import type { ImplProviderTable } from "../sema/impl_providers.ts";
import { checkSpinIfInBlueprint, pruneSpinModule } from "../sema/spin_prune.ts";
import {
  buildGlobalDeclTable,
  makeBlueprintModuleDecl,
  resolveImportTargetModKey,
  type BlueprintModuleDecl,
  type GlobalDeclTable,
  type PkgGrantInfo,
  type TypedImportEdge,
} from "./global_decl_table.ts";
import {
  buildCanonicalModule,
  pairedBpForImpl,
  type CanonicalModule,
} from "./canonical_merge.ts";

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

/** 包目录内装载的一个模块单元（Phase 2c 经 CanonicalModule 唯一合并） */
export interface LoadedModule {
  readonly path: string; // 主路径（若有 .jn 则为 .jn，否则为 .jni）
  readonly bpPath?: string | null; // 同干 .jni 路径
  readonly implPath?: string | null; // 同干 .jn 路径
  readonly bpFile?: ModuleFile | null; // .jni 蓝图只读 Surface AST（过渡期保留供 R2b/R2c）
  readonly implFile?: ModuleFile | null; // .jn 实现只读 Surface AST（过渡期保留供 R2b/R2c）
  readonly canonical?: CanonicalModule; // Phase 2c 产出的唯一权威合并模块（R2a）
  readonly pairClean?: boolean; // 配对两侧均无阻断性词法/解析/@spin if 错误时为 true（W* 警告不阻断）
  readonly parseDiags?: readonly ModuleParseDiag[]; // 本模块 .jni / .jn 的围栏/词法/解析期阻断错误（台账 D226）
  readonly parseWarnings?: readonly ModuleParseDiag[]; // 本模块 .jni / .jn 的 W* 解析期警告（与阻断错误分离，根治 D515）
  readonly spinDiags?: readonly SemaDiagnostic[]; // 本模块 .jn 的 @spin if 裁剪期诊断（R19 §2）
  readonly module: string; // `module` 声明的点分路径；无声明时为空串
  readonly file: ModuleFile; // 合并后的权威模块 AST（经 registerCanonicalCore，coreOf(file) === canonical.core）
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
  readonly phase1Table?: GlobalDeclTable; // Phase 1（100% 纯 .jni）只读全局声明表快照（永不被 Phase 2 写回）
  readonly globalDeclTable?: GlobalDeclTable; // Phase 2b 屏障不动点后的只读全局声明表快照
  /** R2p：按目标字长（4/8 字节）独立缓存的只读提供者解析表（零模块级可变状态，过 E37） */
  readonly implProviderTables?: Partial<Record<4 | 8, ImplProviderTable>>;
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

function parseToml(
  text: string,
  tomlFile: string,
  pkgDir: string,
  pathExists: (p: string) => boolean = existsSync,
): TomlManifest {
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
        if (!pathExists(abs) && !pathExists(`${stem}.jni`) && !pathExists(`${stem}.jn`)) {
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
// 磁盘 / 内存统一数据源适配器（前端重构 R2a：消灭 corpus.ts / sema 平行自解析路径）
// ---------------------------------------------------------------------------

export interface ModuleSourceAdapter {
  readonly readText: (path: string) => string | null;
  readonly exists: (path: string) => boolean;
  readonly isDirectory: (path: string) => boolean;
  readonly listDir: (dir: string) => readonly string[];
  readonly realpath: (dir: string) => string;
  readonly findPkgRoot: (startDir: string) => string | null;
  /** 可选：解析时写入 `SourceSpan.file` 的显示路径（内存单测保留相对文件名） */
  readonly displayPath?: (path: string) => string;
  /** 可选：是否允许按 `import std.*` 从磁盘自动挂载工具链标准库（默认 true） */
  readonly allowStdMount?: boolean;
}

export interface MemorySourceFile {
  readonly name: string;
  readonly text: string;
}

export interface LoadMemoryPackageOptions {
  /** 虚拟根路径，默认 `/<memory>` */
  readonly rootDir?: string;
  /** 入口文件相对路径（如 `case.jn` 或 `case.jni`） */
  readonly entryName: string;
  /** 内存中的全部源码与可选 `Tapestry.toml` 文件 */
  readonly files: readonly MemorySourceFile[];
  readonly targetPtrBytes?: 4 | 8;
  readonly targetOverrides?: TargetConfigOverrides;
  /** 为 true 时在 `SourceSpan.file` 中保留 `files[].name` 原文（供内存单测对齐位置串） */
  readonly preserveFileNames?: boolean;
  /** 是否允许从磁盘挂载 `std`（默认 true；无清单内存探针可传 false 保持零外部挂载） */
  readonly allowStdMount?: boolean;
}

function createDiskAdapter(): ModuleSourceAdapter {
  return {
    readText: (path) => {
      try {
        return readFileSync(path, "utf8");
      } catch {
        return null;
      }
    },
    exists: (path) => existsSync(path),
    isDirectory: (path) => {
      try {
        return statSync(path).isDirectory();
      } catch {
        return false;
      }
    },
    listDir: (dir) => {
      try {
        return readdirSync(dir);
      } catch {
        return [];
      }
    },
    realpath: (dir) => {
      try {
        return realpathSync.native(dir);
      } catch {
        return resolve(dir);
      }
    },
    findPkgRoot,
  };
}

function createMemoryAdapter(
  rootDir: string,
  files: readonly MemorySourceFile[],
  preserveFileNames = false,
  allowStdMount = true,
): ModuleSourceAdapter {
  const absRoot = resolve(rootDir);
  const disk = createDiskAdapter();
  const fileMap = new Map<string, string>();
  const displayByAbs = new Map<string, string>();
  const dirSet = new Set<string>([absRoot]);
  const childrenByDir = new Map<string, Set<string>>();
  const addChild = (parent: string, name: string): void => {
    let set = childrenByDir.get(parent);
    if (set === undefined) {
      set = new Set<string>();
      childrenByDir.set(parent, set);
    }
    set.add(name);
  };
  for (const f of files) {
    const abs = resolve(absRoot, f.name);
    fileMap.set(abs, f.text);
    if (preserveFileNames) displayByAbs.set(abs, f.name);
    let cur = abs;
    while (true) {
      const parent = resolve(dirname(cur));
      const base = basename(cur);
      addChild(parent, base);
      dirSet.add(parent);
      if (parent === absRoot || parent === cur) break;
      cur = parent;
    }
  }
  const inStd = (p: string): boolean => {
    if (!allowStdMount || STD_REAL === null) return false;
    const ap = resolve(p);
    return ap === STD_DIR || ap.startsWith(`${STD_DIR}/`) || ap === STD_REAL || ap.startsWith(`${STD_REAL}/`);
  };
  return {
    readText: (path) => {
      const abs = resolve(path);
      if (fileMap.has(abs)) return fileMap.get(abs)!;
      if (inStd(abs)) return disk.readText(abs);
      return null;
    },
    exists: (path) => {
      const abs = resolve(path);
      if (fileMap.has(abs) || dirSet.has(abs)) return true;
      if (inStd(abs)) return disk.exists(abs);
      return false;
    },
    isDirectory: (path) => {
      const abs = resolve(path);
      if (dirSet.has(abs)) return true;
      if (inStd(abs)) return disk.isDirectory(abs);
      return false;
    },
    listDir: (dir) => {
      const abs = resolve(dir);
      const kids = childrenByDir.get(abs);
      if (kids !== undefined) return [...kids].sort();
      if (inStd(abs)) return disk.listDir(abs);
      return [];
    },
    realpath: (dir) => {
      const abs = resolve(dir);
      if (inStd(abs)) return disk.realpath(abs);
      return abs;
    },
    findPkgRoot: (startDir) => {
      let cur = resolve(startDir);
      for (let depth = 0; depth < 16; depth += 1) {
        if (fileMap.has(join(cur, "Tapestry.toml"))) return cur;
        if (cur === absRoot) break;
        const parent = resolve(dirname(cur));
        if (parent === cur) break;
        cur = parent;
      }
      return null;
    },
    ...(preserveFileNames ? { displayPath: (p: string) => displayByAbs.get(resolve(p)) ?? p } : {}),
    allowStdMount,
  };
}

// ---------------------------------------------------------------------------
// 单文件物理坐标解析（与 check_file.ts 同口径：W* 警告与阻断错误分离，根治 D515）
// ---------------------------------------------------------------------------

interface RawParsedModuleFile {
  readonly file: ModuleFile;
  readonly testSegs: readonly ModuleFile[];
  readonly clean: boolean;
  readonly parseDiags: readonly ModuleParseDiag[];
  readonly parseWarnings: readonly ModuleParseDiag[];
}

/** 读一个物理/内存文件的声明域与测试段，并分离阻断性错误与 W* 解析警告（台账 D226 / D515） */
function parseRawModuleFileWithAdapter(path: string, adapter: ModuleSourceAdapter): RawParsedModuleFile | null {
  const text = adapter.readText(path);
  if (text === null) return null;
  const spanFile = adapter.displayPath !== undefined ? adapter.displayPath(path) : path;
  const isBp = path.endsWith(".jni");
  const { segments, diagnostics: fenceDiags } = extractSegments(text, spanFile);
  const items: TopDecl[] = [];
  const testSegs: ModuleFile[] = [];
  let moduleDecl: ModuleDecl | null = null;
  const parseDiags: ModuleParseDiag[] = [];
  const parseWarnings: ModuleParseDiag[] = [];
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
    const lx = lex("\n".repeat(Math.max(0, seg.lineOffset - 1)) + seg.code, spanFile);
    const pr = parseTokens(lx.tokens, spanFile);
    for (const d of lx.diagnostics) {
      const diag: ModuleParseDiag = {
        code: d.code ?? parseErrorCode(path),
        message: `[词法] ${d.message}`,
        fixRecipe: d.fixRecipe ?? FIX_E0105,
        span: d.span,
      };
      if (diag.code.startsWith("W")) parseWarnings.push(diag);
      else parseDiags.push(diag);
    }
    for (const d of pr.diagnostics) {
      const diag: ModuleParseDiag =
        d.code !== undefined
          ? { code: d.code, message: d.message, fixRecipe: d.fixRecipe ?? null, span: d.span }
          : { code: parseErrorCode(path), message: d.message, fixRecipe: FIX_E0105, span: d.span };
      // 与 next/00 §1.7、D515 根治同口径：W* 解析期警告单独保留，绝不阻断 clean / @spin if / 配对检查
      if (diag.code.startsWith("W")) parseWarnings.push(diag);
      else parseDiags.push(diag);
    }
    // .jni 的 jenny_test 段独立保留在 testSegs（供 CanonicalModule.testSegs），绝不并入对外声明域
    if (seg.fenceKind === "jenny_test") {
      testSegs.push(pr.file);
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
      span: items[0]?.span ?? { file: spanFile, startLine: 1, startCol: 1, endLine: 1, endCol: 1 },
    },
    testSegs,
    clean: parseDiags.length === 0,
    parseDiags,
    parseWarnings,
  };
}

/** 包实例标识的唯一铸造点（设计 §2.1）：标准库固定 `"std"`；其余本地路径包取规范化（真实路径、正斜杠、盘符小写）绝对路径 */
export function mintPkgId(dir: string, adapter?: ModuleSourceAdapter): PkgId {
  let real = resolve(dir);
  if (adapter !== undefined) {
    real = adapter.realpath(dir);
  } else {
    try {
      real = realpathSync.native(dir);
    } catch {
      // 目录不存在时按字面路径
    }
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

const FIX_E0501_PAIR = "同干的 .jni 与 .jn 顶部的 module 路径必须相同：改成同一个路径，或删掉其中一个文件的 module 头。";

function dirStemsWithAdapter(dir: string, adapter: ModuleSourceAdapter): string[] {
  const stems = new Set<string>();
  const names = [...adapter.listDir(dir)].sort();
  for (const n of names) {
    if (!n.endsWith(".jn") && !n.endsWith(".jni")) continue;
    stems.add(resolve(join(dir, n.replace(/\.(jni|jn)$/, ""))));
  }
  return [...stems];
}

/** 子目录是否自成一个独立包根（P-13 §2.1：Tapestry.toml 为唯一包根标识；兼容含 pkg.jni 门面的依赖子目录），或是本包声明的依赖目录 */
function isSubPkgRootWithAdapter(dir: string, depDirSet: ReadonlySet<string>, adapter: ModuleSourceAdapter): boolean {
  const abs = resolve(dir);
  return depDirSet.has(abs) || adapter.exists(join(abs, "Tapestry.toml")) || adapter.exists(join(abs, "pkg.jni"));
}

function treeStemsWithAdapter(root: string, depDirSet: ReadonlySet<string>, adapter: ModuleSourceAdapter): string[] {
  const out: string[] = [...dirStemsWithAdapter(root, adapter)];
  const names = [...adapter.listDir(root)].sort();
  for (const n of names) {
    const sub = join(root, n);
    if (!adapter.isDirectory(sub) || isSubPkgRootWithAdapter(sub, depDirSet, adapter)) continue;
    out.push(...treeStemsWithAdapter(sub, depDirSet, adapter));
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

/** 内部可变装载节点（仅在 `loadPackageWithAdapter` 构造期内使用，对外暴露为只读 `LoadedModule`） */
interface MutableLoadedModule {
  path: string;
  bpPath: string | null;
  implPath: string | null;
  bpFile: ModuleFile | null;
  implFile: ModuleFile | null;
  canonical?: CanonicalModule;
  pairClean: boolean;
  parseDiags: readonly ModuleParseDiag[];
  parseWarnings: readonly ModuleParseDiag[];
  spinDiags?: readonly SemaDiagnostic[];
  module: string;
  file: ModuleFile;
  isBlueprint: boolean;
  readonly pkgDir: string;
  readonly pkgId: PkgId;
  pkgModKey: string;
  vis: "pub" | "pkg";
}

interface DiscoveredPkg {
  readonly pkgId: PkgId;
  readonly pkgDir: string;
  readonly pkgName: string;
  readonly displayName: string;
  readonly dt: string;
  readonly man: TomlManifest | null;
  readonly cat: PkgCatalog;
  readonly visMap: ReadonlyMap<string, "pub" | "pkg">;
  readonly pendingDeps: readonly (readonly [string, string])[];
}

interface StemRecord {
  readonly pkg: DiscoveredPkg;
  readonly extraPkgs: DiscoveredPkg[];
  readonly stemPath: string;
  readonly bpPath: string | null;
  readonly implPath: string | null;
  readonly extraKeys: string[];
  readonly modEntries: TomlModEntry[];
  readonly isEntry: boolean;
  bpRaw: RawParsedModuleFile | null;
  bpSpinErrors: ModuleParseDiag[];
  bpDecl: BlueprintModuleDecl | null;
  implRaw: RawParsedModuleFile | null;
  implFile: ModuleFile | null;
  implSpinDiags: readonly SemaDiagnostic[];
  mod: MutableLoadedModule | null;
}

function computeModuleMeta(
  stemPath: string,
  pkg: DiscoveredPkg,
  modDeclPath: string,
): { readonly moduleName: string; readonly vis: "pub" | "pkg"; readonly pkgModKey: string } {
  const stem = basename(stemPath);
  const relStem = relative(pkg.pkgDir, stemPath).replace(/\\/g, "/");
  const isRootFacade =
    resolve(dirname(stemPath)) === resolve(pkg.pkgDir) &&
    (stem === "mod" || stem === "pkg" || modDeclPath === pkg.pkgName);
  const moduleName = modDeclPath !== "" ? modDeclPath : (isRootFacade ? pkg.pkgName : relStem.replace(/\//g, "."));
  const strippedModDecl =
    modDeclPath.startsWith(`${pkg.pkgName}.`) ? modDeclPath.slice(pkg.pkgName.length + 1) : "";
  const relDirDotted =
    stem === "mod" || stem === "pkg"
      ? relative(pkg.pkgDir, dirname(stemPath)).replace(/\\/g, "/").replace(/\//g, ".")
      : "";
  const configuredVis =
    pkg.visMap.get(resolve(stemPath)) ??
    pkg.visMap.get(modDeclPath) ??
    (strippedModDecl !== "" ? pkg.visMap.get(strippedModDecl) : undefined) ??
    pkg.visMap.get(stem) ??
    pkg.visMap.get(relStem.replace(/\//g, ".")) ??
    (relDirDotted !== "" && relDirDotted !== "." ? pkg.visMap.get(relDirDotted) : undefined);
  const vis: "pub" | "pkg" = configuredVis ?? (isRootFacade ? "pub" : "pkg");
  const pkgModKey = pkgModKeyOf(pkg.pkgId, modDeclPath);
  return { moduleName, vis, pkgModKey };
}

/**
 * R2a 两阶段统一装载内核（磁盘 `loadPackage` 与内存 `loadPackageFromMemory` 共用）：
 *   - Phase 0：包发现、Tapestry.toml 解析与物理干名枚举（不读任何 `.jni` / `.jn`）；
 *   - Phase 1：100% 纯 `.jni` 解析、标准库 `.jni` 挂载与只读 `phase1Table` 构建（零 `.jn` 接触）；
 *   - Phase 2a：独立解析全部 `.jn`、分离 `W*` 警告（根治 D515）并执行第一类 `@spin if` 裁剪；
 *   - Phase 2b：全局依赖屏障至不动点（处理仅在 `.jn` 出现的 `import std.*`），必要时发布新只读 `globalDeclTable`；
 *   - Phase 2c：各模块名字解析、配对校验（`checkBlueprintPairing`）与唯一权威合并（`buildCanonicalModule`，关闭 D513）。
 */
function loadPackageWithAdapter(
  entryPath: string,
  adapter: ModuleSourceAdapter,
  targetPtrBytes: 4 | 8 = 8,
  targetOverrides?: TargetConfigOverrides,
): LoadedPackage {
  const absEntry = resolve(entryPath);
  const entryDir = resolve(dirname(absEntry));
  const foundRoot = adapter.findPkgRoot(entryDir);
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
  const discoveredPkgs: DiscoveredPkg[] = [];
  const stems: StemRecord[] = [];
  const stemByPath = new Map<string, StemRecord>();
  const modules: LoadedModule[] = [];
  const cAliases = new Set<string>();
  const edges = new Map<LoadedModule, ImportEdge[]>();
  const pkgGrants = new Map<PkgId, PkgGrantInfo>();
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

  const registerStem = (
    pkg: DiscoveredPkg,
    rawStemPath: string,
    isEntry: boolean,
    extraKey?: string,
    modEntry?: TomlModEntry,
  ): StemRecord | null => {
    const stemPath = resolve(rawStemPath);
    const existing = stemByPath.get(stemPath);
    if (existing !== undefined) {
      if (existing.pkg !== pkg && !existing.extraPkgs.includes(pkg)) existing.extraPkgs.push(pkg);
      if (extraKey !== undefined && !existing.extraKeys.includes(extraKey)) existing.extraKeys.push(extraKey);
      if (modEntry !== undefined) existing.modEntries.push(modEntry);
      return existing;
    }
    const bpCandidate = `${stemPath}.jni`;
    const implCandidate = `${stemPath}.jn`;
    const bpPath = adapter.exists(bpCandidate) ? resolve(bpCandidate) : null;
    const implPath = adapter.exists(implCandidate) ? resolve(implCandidate) : null;
    if (bpPath === null && implPath === null) return null;
    const rec: StemRecord = {
      pkg,
      extraPkgs: [],
      stemPath,
      bpPath,
      implPath,
      extraKeys: extraKey !== undefined ? [extraKey] : [],
      modEntries: modEntry !== undefined ? [modEntry] : [],
      isEntry,
      bpRaw: null,
      bpSpinErrors: [],
      bpDecl: null,
      implRaw: null,
      implFile: null,
      implSpinDiags: [],
      mod: null,
    };
    stemByPath.set(stemPath, rec);
    stems.push(rec);
    return rec;
  };

  const registerCatalogKeysInPkg = (rec: StemRecord, pkgInfo: DiscoveredPkg, m: LoadedModule): void => {
    const cat = pkgInfo.cat;
    const pkgName = pkgInfo.pkgName;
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
    const stem = basename(rec.stemPath);
    if (stem !== "mod" && stem !== "pkg") {
      setOwn(`${pkgName}.${stem}`);
      setOwn(stem);
      setSub(stem);
    } else if (resolve(dirname(rec.stemPath)) === resolve(pkgInfo.pkgDir)) {
      setOwn(pkgName);
      cat.rootModule ??= m;
    } else {
      setOwn(pkgName);
    }
    for (const k of rec.extraKeys) {
      setOwn(k);
      if (!k.startsWith(`${pkgName}.`)) setOwn(`${pkgName}.${k}`);
      setSub(stripPkg(k));
    }
  };

  const registerCatalogKeys = (rec: StemRecord, m: LoadedModule): void => {
    registerCatalogKeysInPkg(rec, rec.pkg, m);
    for (const extraPkg of rec.extraPkgs) registerCatalogKeysInPkg(rec, extraPkg, m);
  };

  // ---- Phase 0：包图发现与物理干名枚举（零 .jni / .jn 源码读取） ----
  const discoverPkg = (dir: string, isRoot: boolean): { readonly pkgId: PkgId; readonly newStems: StemRecord[] } => {
    const absDir = resolve(dir);
    const pkgId = isRoot && isManifestLess ? "" : mintPkgId(absDir, adapter);
    if (catalogs.has(pkgId)) return { pkgId, newStems: [] };
    const dt = join(absDir, "Tapestry.toml");
    const tomlText = isRoot && isManifestLess ? null : adapter.readText(dt);
    const man: TomlManifest | null = tomlText === null ? null : parseToml(tomlText, dt, absDir, adapter.exists);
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

    const depDirSet = new Set<string>();
    const edgeGrants = new Map<string, Set<string>>();
    if (man !== null) depEdgeGrants.set(absDir, edgeGrants);
    const pendingDeps: Array<[string, string]> = [];
    for (const e of man?.deps ?? []) {
      if (isRoot) depGrants.set(e.name, e.allowEffects);
      if (e.name === "std") {
        stdGrantsByPkg.set(absDir, e.allowEffects);
        if (e.hasPath && (STD_REAL === null || mintPkgId(resolve(absDir, e.path), adapter) !== STD_PKG_ID)) {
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
      if (!adapter.exists(depDir)) {
        manifestDiags.push({ code: E0514, message: `${dt}：[dependencies].${e.name} 的 path 不存在（${e.path}）`, fixRecipe: FIX_E0514, span: e.span });
        cat.depAliases.set(e.name, { kind: "invalid", path: e.path });
        continue;
      }
      if (depDir === absDir) continue;
      depDirSet.add(depDir);
      edgeGrants.set(depDir, e.allowEffects);
      pendingDeps.push([e.name, depDir]);
    }

    const pkgInfo: DiscoveredPkg = {
      pkgId,
      pkgDir: absDir,
      pkgName,
      displayName,
      dt,
      man,
      cat,
      visMap: buildVisMap(absDir, man),
      pendingDeps,
    };
    discoveredPkgs.push(pkgInfo);
    pkgGrants.set(pkgId, {
      pkgId,
      pkgDir: absDir,
      displayName,
      allowEffects: grants.get(absDir) ?? new Set(),
      depEdgeGrants: edgeGrants,
      stdGrant: stdGrantsByPkg.get(absDir) ?? null,
      ffi: ffiByPkg.get(absDir) ?? new Map(),
      build: buildByPkg.get(absDir) ?? DEFAULT_PKG_BUILD_CONFIG,
    });

    const beforeCount = stems.length;
    if (isRoot) {
      const entryStem = absEntry.replace(/\.(jni|jn)$/, "");
      registerStem(pkgInfo, entryStem, true);
    }
    if (!(isRoot && isManifestLess)) {
      for (const st of treeStemsWithAdapter(absDir, depDirSet, adapter)) {
        registerStem(pkgInfo, st, false);
      }
    }
    for (const me of man?.mods ?? []) {
      if (me.path === null) continue;
      const st = resolve(absDir, me.path).replace(/\.(jni|jn)$/, "");
      registerStem(pkgInfo, st, false, me.key, me);
    }
    for (const [alias, depDir] of pendingDeps) {
      const depRes = discoverPkg(depDir, false);
      cat.depAliases.set(alias, { kind: "loaded", targetPkgId: depRes.pkgId });
    }
    return { pkgId, newStems: stems.slice(beforeCount) };
  };

  discoverPkg(rootDir, true);
  const entryStemPath = resolve(absEntry.replace(/\.(jni|jn)$/, ""));
  const entryRec = stemByPath.get(entryStemPath) ?? null;

  // ---- Phase 1：100% 纯 .jni 解析与只读 phase1Table 构建（绝不读取任何 .jn） ----
  const scope: ImportScope = { catalogs };
  const parsePhase1Blueprints = (targets: readonly StemRecord[]): StemRecord[] => {
    const parsed: StemRecord[] = [];
    for (const rec of targets) {
      if (rec.bpPath === null || rec.bpRaw !== null) continue;
      const bpRaw = parseRawModuleFileWithAdapter(rec.bpPath, adapter);
      if (bpRaw === null) continue;
      rec.bpRaw = bpRaw;
      const bpSpinErrors: ModuleParseDiag[] = [];
      if (bpRaw.clean) {
        for (const f of [bpRaw.file, ...bpRaw.testSegs]) {
          for (const d of checkSpinIfInBlueprint(f)) {
            bpSpinErrors.push({
              code: d.code,
              message: `[${d.code}] ${d.message}`,
              fixRecipe: d.fixRecipe,
              span: d.span,
            });
          }
        }
      }
      rec.bpSpinErrors = bpSpinErrors;
      const modDeclPath = bpRaw.file.module?.path.join(".") ?? "";
      const meta = computeModuleMeta(rec.stemPath, rec.pkg, modDeclPath);
      const bpClean = bpRaw.clean && bpSpinErrors.length === 0;
      const bpParseDiags: readonly ModuleParseDiag[] = [...bpRaw.parseDiags, ...bpSpinErrors];
      rec.bpDecl = makeBlueprintModuleDecl({
        pkgModKey: meta.pkgModKey,
        pkgId: rec.pkg.pkgId,
        module: meta.moduleName,
        vis: meta.vis,
        bpPath: rec.bpPath,
        bpSurface: bpRaw.file,
        testSegs: bpRaw.testSegs,
        clean: bpClean,
        parseDiags: bpParseDiags,
        parseWarnings: bpRaw.parseWarnings,
      });
      const mod: MutableLoadedModule = {
        path: rec.implPath ?? rec.bpPath,
        bpPath: rec.bpPath,
        implPath: rec.implPath,
        bpFile: bpRaw.file,
        implFile: null,
        pairClean: false,
        parseDiags: bpParseDiags,
        parseWarnings: bpRaw.parseWarnings,
        module: meta.moduleName,
        file: rec.bpDecl.bpFile as unknown as ModuleFile,
        isBlueprint: rec.implPath === null,
        pkgDir: rec.pkg.pkgDir,
        pkgId: rec.pkg.pkgId,
        pkgModKey: meta.pkgModKey,
        vis: meta.vis,
      };
      rec.mod = mod;
      modules.push(mod);
      registerCatalogKeys(rec, mod);
      parsed.push(rec);
    }
    return parsed;
  };

  const allowStdMount = adapter.allowStdMount !== false;
  let phase1Queue: StemRecord[] = parsePhase1Blueprints(stems);
  const phase1Scanned = new Set<StemRecord>();
  while (phase1Queue.length > 0) {
    const rec = phase1Queue.shift()!;
    if (phase1Scanned.has(rec) || rec.bpDecl === null) continue;
    phase1Scanned.add(rec);
    for (const it of rec.bpDecl.bpSurface.items) {
      if (it.kind === "ImportDecl" && it.path[0] === "std") {
        if (allowStdMount && !catalogs.has(STD_PKG_ID) && STD_REAL !== null) {
          const stdRes = discoverPkg(STD_DIR, false);
          phase1Queue.push(...parsePhase1Blueprints(stdRes.newStems));
        }
      }
    }
  }

  const buildJniEdgesSnapshot = (bpList: readonly BlueprintModuleDecl[]): ReadonlyMap<string, readonly TypedImportEdge[]> => {
    const out = new Map<string, readonly TypedImportEdge[]>();
    for (const bp of bpList) {
      const es: TypedImportEdge[] = [];
      for (const it of bp.bpSurface.items) {
        if (it.kind !== "ImportDecl") continue;
        const isStd = it.path[0] === "std";
        const r = resolveImportInPkg(scope, bp.pkgId, it.path);
        es.push({
          decl: it,
          target: r.kind === "module" ? r.mod : null,
          stdTag: isStd ? (it.path[1] ?? it.path[it.path.length - 1] ?? null) : null,
          ...(r.kind === "missing" ? { unresolved: r.message } : {}),
          source: "jni",
        });
      }
      if (!out.has(bp.pkgModKey)) out.set(bp.pkgModKey, es);
    }
    return out;
  };

  const phase1Blueprints = stems.flatMap((r) => (r.bpDecl !== null ? [r.bpDecl] : []));
  const phase1Table: GlobalDeclTable = buildGlobalDeclTable(
    {
      scope,
      blueprints: phase1Blueprints,
      edges: buildJniEdgesSnapshot(phase1Blueprints),
      pkgGrants,
      resolveImport: resolveImportInPkg,
    },
    (mk) => stems.find((r) => r.mod?.pkgModKey === mk)?.pkg.pkgId,
  );

  // ---- Phase 2a：独立解析全部 .jn 实现文件与第一类 @spin if 裁剪 ----
  let needPhase2bRebuild = false;
  const parsePhase2aImpls = (targets: readonly StemRecord[]): StemRecord[] => {
    const parsed: StemRecord[] = [];
    for (const rec of targets) {
      if (rec.implPath === null || rec.implRaw !== null) continue;
      const implRaw = parseRawModuleFileWithAdapter(rec.implPath, adapter);
      if (implRaw === null) continue;
      rec.implRaw = implRaw;
      let implFile = implRaw.file;
      let spinDiags: readonly SemaDiagnostic[] = [];
      if (implRaw.clean) {
        const pruned = pruneSpinModule(
          implFile,
          effectiveTarget,
          rec.bpDecl !== null ? [rec.bpDecl.bpSurface] : undefined,
        );
        implFile = pruned.file;
        spinDiags = pruned.diagnostics;
      }
      rec.implFile = implFile;
      rec.implSpinDiags = spinDiags;

      // 同干配对的两个文件都写了 `module` 头却不一致：硬报 E0501（P-13 §2.3、防线 FC-4 ③）
      if (
        rec.bpDecl !== null &&
        rec.bpDecl.bpSurface.module != null &&
        implFile.module != null &&
        rec.bpDecl.bpSurface.module.path.join(".") !== implFile.module.path.join(".")
      ) {
        manifestDiags.push({
          code: E0501,
          message: `配对的 \`${basename(rec.bpPath!)}\` 与 \`${basename(rec.implPath)}\` 顶部 module 路径不一致（\`${rec.bpDecl.bpSurface.module.path.join(".")}\` ≠ \`${implFile.module.path.join(".")}\`）`,
          fixRecipe: FIX_E0501_PAIR,
          span: implFile.module.span,
        });
      }

      if (rec.bpDecl === null) {
        // 无配对 .jni 的 .jn 文件（如入口或 Q6 错误用例）：在此构造模块节点并入包目录
        const modDeclPath = implFile.module?.path.join(".") ?? "";
        const meta = computeModuleMeta(rec.stemPath, rec.pkg, modDeclPath);
        const mod: MutableLoadedModule = {
          path: rec.implPath,
          bpPath: null,
          implPath: rec.implPath,
          bpFile: null,
          implFile,
          pairClean: false,
          parseDiags: implRaw.parseDiags,
          parseWarnings: implRaw.parseWarnings,
          ...(spinDiags.length > 0 ? { spinDiags } : {}),
          module: meta.moduleName,
          file: implFile,
          isBlueprint: false,
          pkgDir: rec.pkg.pkgDir,
          pkgId: rec.pkg.pkgId,
          pkgModKey: meta.pkgModKey,
          vis: meta.vis,
        };
        rec.mod = mod;
        modules.push(mod);
        registerCatalogKeys(rec, mod);
        // 包目录新增了无 .jni 模块（如被其他 .jni 误导入报 E0501 的 .jn 模块），须在 Phase 2b 重建 globalDeclTable 避免 Phase 1b 伪报 missing E0347（绝不回写 phase1Table）
        needPhase2bRebuild = true;
      } else if (rec.bpDecl.bpSurface.module == null && implFile.module != null) {
        // 兼容边缘情形：.jni 省略了 module 头、.jn 写了 module 头——生成新 Phase 2b 蓝图快照，绝不回写 phase1Table
        const modDeclPath = implFile.module.path.join(".");
        const meta = computeModuleMeta(rec.stemPath, rec.pkg, modDeclPath);
        const upgradedBpSurface: ModuleFile = { ...rec.bpDecl.bpSurface, module: implFile.module };
        rec.bpDecl = makeBlueprintModuleDecl({
          pkgModKey: meta.pkgModKey,
          pkgId: rec.pkg.pkgId,
          module: meta.moduleName,
          vis: meta.vis,
          bpPath: rec.bpPath!,
          bpSurface: upgradedBpSurface,
          testSegs: rec.bpDecl.testSegs,
          clean: rec.bpDecl.clean,
          parseDiags: rec.bpDecl.parseDiags,
          parseWarnings: rec.bpDecl.parseWarnings,
        });
        if (rec.mod !== null) {
          rec.mod.module = meta.moduleName;
          rec.mod.vis = meta.vis;
          rec.mod.pkgModKey = meta.pkgModKey;
          registerCatalogKeys(rec, rec.mod);
        }
        needPhase2bRebuild = true;
      }
      parsed.push(rec);
    }
    return parsed;
  };

  let phase2aQueue: StemRecord[] = parsePhase2aImpls(stems);

  // ---- Phase 2b：全局依赖屏障至不动点（处理仅在 .jn 中出现的新依赖，如 import std.*） ----
  const phase2bScanned = new Set<StemRecord>();
  while (phase2aQueue.length > 0) {
    const rec = phase2aQueue.shift()!;
    if (phase2bScanned.has(rec)) continue;
    phase2bScanned.add(rec);
    const itemsToScan = [
      ...(rec.bpDecl?.bpSurface.items ?? []),
      ...(rec.implFile?.items ?? []),
    ];
    for (const it of itemsToScan) {
      if (it.kind === "ImportDecl" && it.path[0] === "std") {
        if (allowStdMount && !catalogs.has(STD_PKG_ID) && STD_REAL !== null) {
          const stdRes = discoverPkg(STD_DIR, false);
          parsePhase1Blueprints(stdRes.newStems);
          const newImpls = parsePhase2aImpls(stdRes.newStems);
          phase2aQueue.push(...stdRes.newStems, ...newImpls);
          needPhase2bRebuild = true;
        }
      }
    }
  }

  const allPhase2bBlueprints = stems.flatMap((r) => (r.bpDecl !== null ? [r.bpDecl] : []));
  const globalDeclTable: GlobalDeclTable = needPhase2bRebuild
    ? buildGlobalDeclTable(
        {
          scope,
          blueprints: allPhase2bBlueprints,
          edges: buildJniEdgesSnapshot(allPhase2bBlueprints),
          pkgGrants,
          resolveImport: resolveImportInPkg,
        },
        (mk) => stems.find((r) => r.mod?.pkgModKey === mk)?.pkg.pkgId,
      )
    : phase1Table;

  // 清单与 module 头一致性校验（E0501 / E0514；在所有模块完成发现与解析后统一核对）
  const headerSeen = new Map<string, LoadedModule>();
  for (const rec of stems) {
    const m = rec.mod;
    if (m === null) continue;
    const modDecl = rec.implFile?.module ?? rec.bpDecl?.bpSurface.module ?? null;
    if (modDecl != null && modDecl.path.length > 0) {
      const hk = `${rec.pkg.pkgId}\u0000${modDecl.path.join(".")}`;
      const prior = headerSeen.get(hk);
      if (prior !== undefined && prior !== m) {
        manifestDiags.push({
          code: E0501,
          message: `模块路径 \`${modDecl.path.join(".")}\` 在包 \`${rec.pkg.pkgName}\` 里重复声明（${basename(prior.path)} 与 ${basename(m.path)}）`,
          fixRecipe: "同一个包里每个 module 路径只能由一对 .jni/.jn 文件声明：改掉其中一个 module 头。",
          span: modDecl.span,
        });
      } else {
        headerSeen.set(hk, m);
      }
    }
    for (const me of rec.modEntries) {
      const hdr = modDecl?.path.join(".") ?? "";
      if (hdr !== "" && hdr !== me.key && hdr !== `${rec.pkg.pkgName}.${me.key}` && hdr !== `${rec.pkg.displayName}.${me.key}`) {
        manifestDiags.push({
          code: E0501,
          message: `${basename(m.path)} 顶部的 module \`${hdr}\` 与 Tapestry.toml [modules].${me.key} 的逻辑名不一致（应为 \`${me.key}\` 或 \`${rec.pkg.pkgName}.${me.key}\`）`,
          fixRecipe: "让文件顶部的 module 头与 [modules] 的键一致，或改 [modules] 的键。",
          span: modDecl?.span ?? me.span,
        });
      }
    }
    if (m.pkgId !== STD_PKG_ID && modDecl != null && modDecl.path[0] === "std") {
      manifestDiags.push({
        code: E0514,
        message: `${basename(m.path)}：module \`${m.module}\` 的首段 \`std\` 是工具链内置标准库的保留名，用户包不得使用`,
        fixRecipe: FIX_E0514,
        span: modDecl.span,
      });
    }
  }
  for (const dp of discoveredPkgs) {
    for (const [alias] of dp.pendingDeps) {
      const clashesOwn = alias === dp.pkgName || [...dp.cat.ownByModPath.keys()].some((k) => k === alias || k.startsWith(`${alias}.`));
      if (clashesOwn) {
        manifestDiags.push({
          code: E0514,
          message: `${dp.dt}：[dependencies].${alias} 与本包 \`${dp.pkgName}\` 自己的模块名冲突——依赖别名与本包模块的首段同名，导入时分不清`,
          fixRecipe: FIX_E0514,
          span: dp.man!.deps.find((x) => x.name === alias)!.span,
        });
      }
    }
  }

  // ---- Phase 2c：各模块名字解析、配对校验（E0114/E0115/E0317）与 CanonicalModule 唯一合并 ----
  const unpairedJnCores: CoreModuleFile[] = [];
  const unpairedByModKey = new Map<string, CoreModuleFile>();
  for (const rec of stems) {
    if (rec.bpDecl === null && rec.implFile !== null && rec.mod !== null) {
      const ic = coreOf(rec.implFile);
      stampModuleIdentity(ic, rec.pkg.pkgId, rec.mod.pkgModKey);
      unpairedJnCores.push(ic);
      if (!unpairedByModKey.has(rec.mod.pkgModKey)) unpairedByModKey.set(rec.mod.pkgModKey, ic);
    }
  }
  const allResolvedCores: readonly CoreModuleFile[] = [...globalDeclTable.aliases.allBpFiles, ...unpairedJnCores];
  const phase2cScope: PackageScope = {
    sharedPackage: false,
    resolveImport: (callerPkgId, path) => {
      const r = resolveImportInPkg(scope, callerPkgId, path);
      if (r.kind !== "module") return r;
      const bp = globalDeclTable.modules.get(r.mod.pkgModKey);
      if (bp !== undefined) {
        if (bp.bpFile.module == null) return { kind: "missing", message: `包 \`${path[0]}\` 里没有模块 \`${path.slice(1).join(".") || path[0]}\`` };
        return { kind: "module", file: bp.bpFile };
      }
      const unp = unpairedByModKey.get(r.mod.pkgModKey);
      if (unp === undefined || unp.module == null) {
        return { kind: "missing", message: `包 \`${path[0]}\` 里没有模块 \`${path.slice(1).join(".") || path[0]}\`` };
      }
      return { kind: "module", file: unp };
    },
  };

  for (const rec of stems) {
    const m = rec.mod;
    if (m === null) continue;
    const bpDecl = rec.bpDecl;
    const imCore = rec.implFile !== null ? coreOf(rec.implFile) : null;
    if (imCore !== null) {
      stampModuleIdentity(imCore, rec.pkg.pkgId, m.pkgModKey);
      const bpCore = bpDecl?.bpFile ?? null;
      const otherCores = allResolvedCores.filter((f) => f !== bpCore && f !== imCore);
      // stampBlueprints = false：保护 Phase 1 已定戳的纯 .jni 蓝图不被 .jn 冲突导入覆写（同时守护 phase1Table 不可变）
      resolveModule(imCore, bpCore !== null ? [pairedBpForImpl(bpCore, imCore)] : [], otherCores, phase2cScope, true, false);
    }

    const pairClean =
      bpDecl !== null &&
      imCore !== null &&
      bpDecl.clean &&
      rec.implRaw !== null &&
      rec.implRaw.clean;

    const resolveModKey = (path: readonly string[]): string | null =>
      resolveImportTargetModKey(scope, rec.pkg.pkgId, path, resolveImportInPkg);

    const bpResolveDiags = globalDeclTable.bpResolveDiags.get(m.pkgModKey);
    const bpErroredTypes = globalDeclTable.bpErroredTypes.get(m.pkgModKey);

    const pairing =
      pairClean && bpDecl !== null && imCore !== null
        ? checkBlueprintPairing(bpDecl.bpFile, imCore, allResolvedCores, {
            resolveImportModKey: resolveModKey,
            bpErroredTypes,
          })
        : { diagnostics: [], poisonedImFns: new Set<CoreFnDecl>(), poisonedImImpls: new Set<CoreImplDecl>() };

    const canonical = buildCanonicalModule({
      pkgId: rec.pkg.pkgId,
      pkgModKey: m.pkgModKey,
      module: m.module,
      vis: m.vis,
      bpDecl,
      implPath: rec.implPath,
      implCore: imCore,
      implClean: rec.implRaw?.clean ?? true,
      pairClean,
      pairDiagnostics: pairing.diagnostics,
      bpResolveDiagnostics: bpResolveDiags,
      bpErroredTypes,
      poisonedImFns: pairing.poisonedImFns,
      poisonedImImpls: pairing.poisonedImImpls,
      typeAliases: globalDeclTable.aliases.byKey,
      boundCtx: globalDeclTable.aliases.boundCtx,
      allBpFiles: globalDeclTable.aliases.allBpFiles,
      resolveImportModKey: resolveModKey,
    });

    const parseDiags: readonly ModuleParseDiag[] = [
      ...(bpDecl?.parseDiags ?? []),
      ...(rec.implRaw?.parseDiags ?? []),
    ];
    const parseWarnings: readonly ModuleParseDiag[] = [
      ...(bpDecl?.parseWarnings ?? []),
      ...(rec.implRaw?.parseWarnings ?? []),
    ];

    m.canonical = canonical;
    m.file = canonical.core as unknown as ModuleFile;
    m.bpFile = bpDecl?.bpSurface ?? null;
    m.implFile = rec.implFile;
    m.pairClean = pairClean;
    m.parseDiags = parseDiags;
    m.parseWarnings = parseWarnings;
    if (rec.implSpinDiags.length > 0) m.spinDiags = rec.implSpinDiags;
    m.isBlueprint = rec.implFile === null;
  }

  // 从权威 CanonicalModule.imports 构建最终导入边与 FFI 别名表（经 R09 归一与去重）
  const moduleByKey = new Map<string, LoadedModule>();
  for (const m of modules) {
    if (!moduleByKey.has(m.pkgModKey)) moduleByKey.set(m.pkgModKey, m);
    const es: ImportEdge[] = [];
    const importItems = m.canonical !== undefined
      ? m.canonical.imports.map((r) => r.decl)
      : m.file.items.filter((it) => it.kind === "ImportDecl" || it.kind === "ImportCDecl");
    for (const it of importItems) {
      if (it.kind === "ImportCDecl") {
        cAliases.add(it.alias);
        continue;
      }
      if (it.kind !== "ImportDecl") continue;
      const imp = it as unknown as ImportDecl;
      const isStd = imp.path[0] === "std";
      const r = resolveImportInPkg(scope, m.pkgId, imp.path);
      es.push({
        decl: imp,
        target: r.kind === "module" ? r.mod : null,
        stdTag: isStd ? (imp.path[1] ?? imp.path[imp.path.length - 1] ?? null) : null,
        ...(r.kind === "missing" ? { unresolved: r.message } : {}),
      });
    }
    edges.set(m, es);
  }

  const entry: LoadedModule | null = entryRec?.mod ?? null;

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
    phase1Table,
    globalDeclTable,
  };
}

/**
 * 以入口文件为锚装载依赖闭包（磁盘数据源适配器）。
 *   - 向上搜索 Tapestry.toml 定位根包目录；
 *   - 若未找到 Tapestry.toml，进入无清单单文件模式（仅装载入口文件及同干伴生文件）。
 */
export function loadPackage(
  entryPath: string,
  targetPtrBytes: 4 | 8 = 8,
  targetOverrides?: TargetConfigOverrides,
): LoadedPackage {
  return loadPackageWithAdapter(entryPath, createDiskAdapter(), targetPtrBytes, targetOverrides);
}

/**
 * 内存数据源装载入口（R2a：与 `loadPackage` 100% 共享同一两阶段装载管线与 `CanonicalModule` 合并，
 * 供 `backend/js/corpus.ts`、差分测试与架构单测使用，彻底消灭平行自解析路径）。
 */
export function loadPackageFromMemory(opts: LoadMemoryPackageOptions): LoadedPackage {
  const rootDir = resolve(opts.rootDir ?? "/<memory>");
  const adapter = createMemoryAdapter(
    rootDir,
    opts.files,
    opts.preserveFileNames ?? false,
    opts.allowStdMount ?? true,
  );
  const absEntry = resolve(rootDir, opts.entryName);
  return loadPackageWithAdapter(absEntry, adapter, opts.targetPtrBytes ?? 8, opts.targetOverrides);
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
const FIX_E0513 = "impl Trait for Type 须声明在 trait 所属包或 type 所属包内（R03 §1.1 包级孤儿规则），且不得经自定义 trait 为外部包类型或内建类型新增 2 参 @operator(\"==\")（R03 §1.2）——把 impl 移到目标类型所属包内或移除 2 参 == 算符。";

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
export function checkOrphanImpls(
  pkg: LoadedPackage,
  itemsOf: (m: LoadedModule) => readonly { readonly kind: string }[] = (m) => m.file.items,
  providerTable?: ImplProviderTable,
): PkgDiag[] {
  const diags: PkgDiag[] = [];
  const reportedImpls = new Set<CoreImplDecl>();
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
      const resolvedHost = resolveImplTargetType(it, typeAliases, keyOf) as unknown as KeyedType;
      if (it.forType === null) {
        const typeMod = declOwner(pkg, resolvedHost);
        if (typeMod !== null && typeMod.pkgId !== m.pkgId) {
          reportedImpls.add(it);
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
        reportedImpls.add(it);
        diags.push({
          code: E0513,
          message: `impl ${traitName} for ${typeName}：孤儿 impl——impl 在包 ${pkgDisplayName(pkg, m.pkgDir)}，trait 属包 ${traitMod !== null ? pkgDisplayName(pkg, traitMod.pkgDir) : "?"}，type 属包 ${typeMod !== null ? pkgDisplayName(pkg, typeMod.pkgDir) : "?"}`,
          fixRecipe: FIX_E0513,
          span: it.span,
        });
      }
    }
  }
  // P2（D528 = A）：禁止下游包经自定义 trait 为外部包类型或内建/原语类型新增 2 参 @operator("==")（按整包上报，不重报同一 impl）
  if (providerTable !== undefined) {
    for (const v of providerTable.runtime.p2Violations) {
      if (reportedImpls.has(v.impl)) continue;
      reportedImpls.add(v.impl);
      diags.push({
        code: E0513,
        message: `impl ${v.traitName} for ${v.targetDesc}：禁止经自定义 trait 为外部包或内建类型新增 2 参 \`@operator("==")\`（R03 §1.2）`,
        fixRecipe: FIX_E0513,
        span: v.span,
      });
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

  // E0501（Q6=6A，设计卡 FC-7）与 E0504：对可达模块（含入口模块、门面 pub import 链与 std 跨包边，设计卡 FC-3）先判目标具配对 .jni，再判两级可见性
  const toCheck = [pkg.entry, ...reachableModules(pkg)];
  const checkedMods = new Set<LoadedModule>();
  for (const src of toCheck) {
    if (checkedMods.has(src)) continue;
    checkedMods.add(src);
    for (const e of pkg.edges.get(src) ?? []) {
      if (e.target === null) continue;
      if (
        e.target.pkgId !== STD_PKG_ID &&
        e.target.bpPath == null &&
        e.target.bpFile == null
      ) {
        diags.push({
          code: E0501,
          message: `import ${e.decl.path.join(".")}：包模式下禁止导入缺少配对 .jni 蓝图的模块 \`${basename(e.target.path)}\`（R05 §1 Q6）`,
          fixRecipe: "为被导入模块新建配对的 .jni 蓝图文件并声明对外接口，或移除该导入。",
          span: e.decl.span,
        });
        continue;
      }
      checkImportEdgeVisibility(pkg, src, e, diags);
    }
  }
  return diags;
}
