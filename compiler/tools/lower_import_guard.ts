// ============================================================================
// tools/lower_import_guard —— 降级层与运行时导入方向常驻守卫（regress E43；S2.6-1）
//
// 依据：docs/plan/archive/s2_6_lower_layer_design.md v3 §3.4、§6 FC-1、§7.3 M7；
//       docs/handoff/T-20261201-s2-6-1-neutral-layer.md §2.2。
//
// 职责：基于 TypeScript AST 解析（自动忽略注释与字符串字面量），扫描目标文件集中的：
//   - 静态 import ... from "..." / import type ... from "..." / import "..."
//   - 静态 export ... from "..." / export type ... from "..."
//   - 动态 import("...")（非字面量实参按失败关闭拦截）
//   - 类型级 import("...").T（ImportTypeNode）
//   按规范化后的 compiler 相对路径判定六类目录/文件的导入方向约束，区分值导入与纯类型导入
//   （仅 `import type` / `export type` / `ImportTypeNode` 视作纯类型导入，符合 verbatimModuleSyntax）。
//
// 规则矩阵（设计卡 §3.4；C99-0 增 7/8；FVM-1 增 9）：
//   1. src/backend/lower/**
//   2. runtime/{gc_rt,gc_audit,golden_stream,profiler}.ts
//   3. runtime/arena_rt.ts
//   4. runtime/jrt.ts
//   5. src/core/**
//   6. src/backend/js/**（含 gen.ts 精确到“文件 -> 目标”的两条显式白名单）
//   7. src/backend/c99/**（零白名单禁 verify/、backend/js/、sema/check.ts 与 runtime/）
//   8. 中立 sema 纯数据模块反向约束（const_eval / drop_eff / param_placement）
//   9. src/fv/** 边界与反向隔离（FVM-1 / MVP-Q5）：
//      - 9a：src/fv/** 仅允许导入 node:*、src/fv/**、src/core/**、src/sema/**、
//        src/check_file.ts、src/frontend/span.ts；严禁 verify/、backend/、runtime/、jenny*
//      - 9b：src/frontend/**、src/sema/**、src/verify/**、src/backend/**、runtime/**、
//        src/check_file.ts、src/jenny.ts 严禁以任何方式反向导入 src/fv/**
//      - 9c：src/jenny_cli.ts 对 src/fv/** 仅允许静态字符串字面量动态 import("./fv/index.ts")
//  10. R2p 覆盖谓词单一真值源防线（AST 标识符扫描，忽略注释与字符串）：
//      `inherentMethodCoversTraitImpl` 与 `inherentImplCoversTraitImpl` 严禁在
//      `src/sema/impl_providers.ts` 之外的任何 `src/**` 或 `runtime/**` 源码文件中作为标识符出现。
//
// 用法（在 compiler/ 下运行）：
//   node tools/lower_import_guard.ts [--self-test] [--root <compilerDir>]
// 退出码：0 全部通过；1 存在导入方向违规或自检失败。
// ============================================================================

import ts from "typescript";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const defaultCompilerRoot = resolve(here, "..");

export interface ImportWhitelistEntry {
  readonly file: string;
  readonly target: string;
  readonly reason: string;
}

/** `backend/js/**` 精确到“文件 -> 目标”的显式白名单（设计卡 §1.4 C、§3.4），绝不放行整个目录 */
export const BACKEND_JS_WHITELIST: readonly ImportWhitelistEntry[] = [
  {
    file: "src/backend/js/gen.ts",
    target: "src/verify/decl_check.ts",
    reason: "jenny run 未先跑检查器时就地写入 AST 注解 ty/coerce/inst（设计卡 §1.4 C，忽略全部诊断）",
  },
];

const LOWER_ALLOWED_SEMA_FILES: ReadonlySet<string> = new Set([
  "src/sema/builtins.ts",
  "src/sema/builtins.gen.ts",
  "src/sema/builtins_ast.gen.ts",
  "src/sema/builtin_index.ts",
  "src/sema/type_names.ts",
  "src/sema/bound_alias.ts",
  "src/sema/predicates.ts",
  "src/sema/type_subst.ts",
  "src/sema/type_id.ts",
  "src/sema/const_eval.ts",
  "src/sema/const_eval_builtins.ts",
  "src/sema/drop_eff.ts",
  "src/sema/param_placement.ts",
  "src/sema/impl_pat.ts",
  "src/sema/impl_providers.ts",
]);

/** 新增中立 sema 纯数据模块反向守卫（C99-0 核对项 3 / FC-15；Ref-1d FC-11；R2p：含 impl_pat / impl_providers） */
const NEUTRAL_SEMA_GUARDED_FILES: ReadonlySet<string> = new Set([
  "src/sema/const_eval.ts",
  "src/sema/const_eval_builtins.ts",
  "src/sema/drop_eff.ts",
  "src/sema/param_placement.ts",
  "src/sema/impl_pat.ts",
  "src/sema/impl_providers.ts",
]);

/** 规则 10（R2p）：仅允许在 `src/sema/impl_providers.ts` 内出现的内部覆盖判定谓词 */
const COVERAGE_PREDICATE_SINGLE_HOME = "src/sema/impl_providers.ts";
const FORBIDDEN_EXTERNAL_COVERAGE_IDENTS: ReadonlySet<string> = new Set([
  "inherentMethodCoversTraitImpl",
  "inherentImplCoversTraitImpl",
]);

const JRT_ALLOWED_SRC_FILES: ReadonlySet<string> = new Set([
  "src/core/ast.ts",
  "src/core/arena_access.ts",
  "src/core/builtin_precond_hosts.ts",
  "src/sema/builtins.gen.ts",
  "src/sema/builtin_index.ts",
]);

const RT_ISOLATED_FILES: ReadonlySet<string> = new Set([
  "runtime/gc_rt.ts",
  "runtime/gc_audit.ts",
  "runtime/golden_stream.ts",
  "runtime/profiler.ts",
]);

const BACKEND_JS_FORBIDDEN_VERIFY_RE = /^src\/verify\/(?:safe_attr|arena|ownership|ownership_checker|borrow_cfg|gc)(?:\/|\.ts$)/;

export interface ExtractedImport {
  readonly line: number;
  readonly specifier: string | null;
  readonly isTypeOnly: boolean;
  readonly kind: "import" | "export" | "dynamic_import" | "import_type";
}

export interface GuardViolation {
  readonly file: string;
  readonly line: number;
  readonly specifier: string;
  readonly rule: string;
}

export interface GuardResult {
  readonly scannedFiles: number;
  readonly whitelistHits: number;
  readonly violations: readonly GuardViolation[];
}

/** 基于 TS AST 提取全部静态 import/export、动态 import() 与类型级 import().T；注释与普通字符串天然跳过 */
export function extractImports(relFile: string, content: string): ExtractedImport[] {
  const sf = ts.createSourceFile(relFile, content, ts.ScriptTarget.ES2024, true, ts.ScriptKind.TS);
  const out: ExtractedImport[] = [];
  const lineOf = (node: ts.Node): number => sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;

  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const isTypeOnly = node.importClause !== undefined && node.importClause.isTypeOnly;
      out.push({
        line: lineOf(node),
        specifier: node.moduleSpecifier.text,
        isTypeOnly,
        kind: "import",
      });
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier !== undefined && ts.isStringLiteral(node.moduleSpecifier)) {
      out.push({
        line: lineOf(node),
        specifier: node.moduleSpecifier.text,
        isTypeOnly: node.isTypeOnly,
        kind: "export",
      });
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      const arg0 = node.arguments[0];
      if (arg0 !== undefined && (ts.isStringLiteral(arg0) || ts.isNoSubstitutionTemplateLiteral(arg0))) {
        out.push({
          line: lineOf(node),
          specifier: arg0.text,
          isTypeOnly: false,
          kind: "dynamic_import",
        });
      } else {
        out.push({
          line: lineOf(node),
          specifier: null,
          isTypeOnly: false,
          kind: "dynamic_import",
        });
      }
    } else if (ts.isImportTypeNode(node)) {
      if (ts.isLiteralTypeNode(node.argument) && ts.isStringLiteral(node.argument.literal)) {
        out.push({
          line: lineOf(node),
          specifier: node.argument.literal.text,
          isTypeOnly: true,
          kind: "import_type",
        });
      }
    }
    ts.forEachChild(node, visit);
  };

  visit(sf);
  return out;
}

export type ResolvedTarget =
  | { readonly kind: "node"; readonly target: string }
  | { readonly kind: "bare"; readonly target: string }
  | { readonly kind: "inside"; readonly target: string }
  | { readonly kind: "outside"; readonly target: string }
  | { readonly kind: "invalid_url"; readonly target: string; readonly reason: string };

/**
 * 将导入说明符锚定到 compilerRoot 并规范化为相对 POSIX 路径：
 * - `node:*` 保留为 node 内建模块；
 * - 相对路径按导入方文件的绝对位置解析；绝对路径直接使用；`file:` URL 先经 `fileURLToPath` 转绝对路径；
 * - 统一对 `compilerRoot` 取 `relative` 并转为 POSIX 分隔符；
 * - 越出 `compilerRoot` 的路径标为 `outside`，由调用方失败关闭拦截。
 */
export function resolveTarget(
  relFile: string,
  specifier: string,
  compilerRoot: string = defaultCompilerRoot,
): ResolvedTarget {
  const normFile = relFile.replace(/\\/g, "/");
  if (specifier.startsWith("node:")) return { kind: "node", target: specifier };

  const absRoot = resolve(compilerRoot);
  const toRelativeToRoot = (absTarget: string): ResolvedTarget => {
    const rel = relative(absRoot, absTarget).replace(/\\/g, "/");
    if (rel === "" || rel === ".." || rel.startsWith("../") || isAbsolute(rel)) {
      return { kind: "outside", target: rel || absTarget.replace(/\\/g, "/") };
    }
    return { kind: "inside", target: rel };
  };

  if (/^file:/i.test(specifier)) {
    try {
      const absTarget = resolve(fileURLToPath(specifier));
      return toRelativeToRoot(absTarget);
    } catch {
      return { kind: "invalid_url", target: specifier, reason: "非法 file: 导入 URL" };
    }
  }

  const cleanSpec = specifier.replace(/[?#].*$/, "");
  if (cleanSpec.startsWith(".")) {
    const absImporterDir = dirname(resolve(absRoot, normFile));
    const absTarget = resolve(absImporterDir, cleanSpec);
    return toRelativeToRoot(absTarget);
  }

  if (isAbsolute(cleanSpec) || cleanSpec.startsWith("/")) {
    const absTarget = resolve(cleanSpec);
    return toRelativeToRoot(absTarget);
  }

  return { kind: "bare", target: specifier };
}

/** 将导入说明符规范化为相对 compiler 根的 POSIX 路径（保留 node:* 与裸包名），彻底解析越根折回、绝对路径与 file:// URL */
export function normalizeTarget(
  relFile: string,
  specifier: string,
  compilerRoot: string = defaultCompilerRoot,
): string {
  return resolveTarget(relFile, specifier, compilerRoot).target;
}

function isFvReverseBannedFile(file: string): boolean {
  return (
    file.startsWith("src/frontend/") ||
    file.startsWith("src/sema/") ||
    file.startsWith("src/verify/") ||
    file.startsWith("src/backend/") ||
    file.startsWith("runtime/") ||
    file === "src/check_file.ts" ||
    file === "src/jenny.ts"
  );
}

function isManagedFile(file: string): boolean {
  return (
    file.startsWith("src/fv/") ||
    isFvReverseBannedFile(file) ||
    file === "src/jenny_cli.ts" ||
    file.startsWith("src/core/")
  );
}

type CheckVerdict = { readonly ok: true; readonly whitelisted?: boolean } | { readonly ok: false; readonly rule: string };

/** 按设计卡 §3.4 六类目标规则矩阵校验单条导入 */
export function checkSingleImport(
  relFile: string,
  imp: ExtractedImport,
  compilerRoot: string = defaultCompilerRoot,
): CheckVerdict {
  const file = relFile.replace(/\\/g, "/");
  if (!isManagedFile(file)) return { ok: true };
  if (imp.specifier === null) {
    return { ok: false, rule: "动态 import() 必须使用静态字符串字面量路径" };
  }
  const resolved = resolveTarget(file, imp.specifier, compilerRoot);
  if (resolved.kind === "invalid_url") {
    return { ok: false, rule: resolved.reason };
  }
  if (resolved.kind === "outside") {
    return { ok: false, rule: `受管文件禁止导入 compiler 根之外的路径（${resolved.target}）` };
  }
  const target = resolved.target;

  // 9a. compiler/src/fv/** 出向白名单（FVM-1 / MVP-Q5）
  if (file.startsWith("src/fv/")) {
    if (target.startsWith("src/verify/")) return { ok: false, rule: "fv/ 禁止导入 verify/（含 import type）" };
    if (target.startsWith("src/backend/")) return { ok: false, rule: "fv/ 禁止导入 backend/（含 import type）" };
    if (target.startsWith("runtime/")) return { ok: false, rule: "fv/ 禁止导入 runtime/（含 import type）" };
    if (target === "src/jenny.ts" || target === "src/jenny_cli.ts") {
      return { ok: false, rule: "fv/ 禁止导入 jenny.ts / jenny_cli.ts" };
    }
    const allowed =
      target.startsWith("node:") ||
      target.startsWith("src/fv/") ||
      target.startsWith("src/core/") ||
      target.startsWith("src/sema/") ||
      target === "src/check_file.ts" ||
      target === "src/frontend/span.ts";
    if (!allowed) {
      return { ok: false, rule: "fv/ 仅允许导入 node:*、src/fv/**、src/core/**、src/sema/**、src/check_file.ts 与 src/frontend/span.ts" };
    }
    return { ok: true };
  }

  // 9c. compiler/src/jenny_cli.ts 懒加载专规：仅允许静态字符串字面量动态 import("./fv/index.ts")
  if (file === "src/jenny_cli.ts") {
    if (target.startsWith("src/fv/")) {
      if (imp.kind === "dynamic_import" && target === "src/fv/index.ts") {
        return { ok: true };
      }
      return {
        ok: false,
        rule: 'jenny_cli.ts 对 src/fv/** 仅允许静态字符串字面量动态 import("./fv/index.ts")，禁止顶层静态导入或导入非入口模块',
      };
    }
    return { ok: true };
  }

  // 9b. 常规通道反向隔离禁令（禁止任何方式导入 src/fv/**）
  if (isFvReverseBannedFile(file) && target.startsWith("src/fv/")) {
    return { ok: false, rule: `${file} 禁止反向导入 src/fv/**（含 import type 与动态 import()）` };
  }

  // 1. compiler/src/backend/lower/**
  if (file.startsWith("src/backend/lower/")) {
    if (target.startsWith("src/verify/")) return { ok: false, rule: "backend/lower/ 禁止导入 verify/" };
    if (target === "src/sema/check.ts") return { ok: false, rule: "backend/lower/ 禁止导入 sema/check.ts" };
    if (target.startsWith("src/backend/js/")) return { ok: false, rule: "backend/lower/ 禁止导入 backend/js/" };
    if (target.startsWith("src/backend/c99/")) return { ok: false, rule: "backend/lower/ 禁止导入 backend/c99/" };
    if (target.startsWith("runtime/")) return { ok: false, rule: "backend/lower/ 禁止导入 runtime/" };
    const allowed =
      target.startsWith("src/core/") ||
      target === "src/frontend/span.ts" ||
      target === "src/frontend/ast_printer.ts" ||
      LOWER_ALLOWED_SEMA_FILES.has(target) ||
      target.startsWith("src/backend/lower/");
    if (!allowed) {
      return { ok: false, rule: "backend/lower/ 仅允许导入 core/、sema 纯数据层、frontend/{span,ast_printer}.ts 与 backend/lower/" };
    }
    return { ok: true };
  }

  // 2. compiler/runtime/{gc_rt,gc_audit,golden_stream}.ts
  if (RT_ISOLATED_FILES.has(file)) {
    if (target.startsWith("src/")) {
      return { ok: false, rule: `${file} 禁止导入 src/（含 import type）` };
    }
    if (target.startsWith("node:") && !imp.isTypeOnly) {
      return { ok: false, rule: `${file} 禁止值导入 node:*` };
    }
    const allowed = target.startsWith("runtime/") || (target.startsWith("node:") && imp.isTypeOnly);
    if (!allowed) {
      return { ok: false, rule: `${file} 仅允许 runtime/*.ts 互导` };
    }
    return { ok: true };
  }

  // 3. compiler/runtime/arena_rt.ts
  if (file === "runtime/arena_rt.ts") {
    if (target.startsWith("src/verify/")) return { ok: false, rule: "runtime/arena_rt.ts 禁止导入 src/verify/（含 import type）" };
    if (target.startsWith("src/backend/")) return { ok: false, rule: "runtime/arena_rt.ts 禁止导入 src/backend/（含 import type）" };
    if (target.startsWith("src/sema/")) return { ok: false, rule: "runtime/arena_rt.ts 禁止导入 src/sema/（含 import type）" };
    if (target.startsWith("src/core/")) {
      if (!imp.isTypeOnly) return { ok: false, rule: "runtime/arena_rt.ts 禁止值导入 src/core/（仅允许 import type）" };
      return { ok: true };
    }
    if (target.startsWith("src/")) {
      return { ok: false, rule: "runtime/arena_rt.ts 仅允许 runtime/*.ts 互导与 src/core/** 的 import type" };
    }
    if (!target.startsWith("runtime/")) {
      return { ok: false, rule: "runtime/arena_rt.ts 仅允许 runtime/*.ts 互导与 src/core/** 的 import type" };
    }
    return { ok: true };
  }

  // 4. compiler/runtime/jrt.ts
  if (file === "runtime/jrt.ts") {
    if (target.startsWith("src/verify/")) return { ok: false, rule: "runtime/jrt.ts 禁止导入 src/verify/（含 import type）" };
    if (target.startsWith("src/backend/")) return { ok: false, rule: "runtime/jrt.ts 禁止导入 src/backend/（含 import type）" };
    if (target === "src/sema/check.ts") return { ok: false, rule: "runtime/jrt.ts 禁止导入 src/sema/check.ts（含 import type）" };
    const allowed = target.startsWith("runtime/") || JRT_ALLOWED_SRC_FILES.has(target);
    if (!allowed) {
      return { ok: false, rule: "runtime/jrt.ts 仅允许导入 runtime/*.ts、src/core/{ast,arena_access,builtin_precond_hosts}.ts 与 src/sema/{builtins.gen,builtin_index}.ts" };
    }
    return { ok: true };
  }

  // 5. compiler/src/core/**
  if (file.startsWith("src/core/")) {
    if (target.startsWith("src/verify/")) return { ok: false, rule: "core/ 禁止导入 verify/" };
    if (target.startsWith("src/sema/")) return { ok: false, rule: "core/ 禁止导入 sema/" };
    if (target.startsWith("src/backend/")) return { ok: false, rule: "core/ 禁止导入 backend/" };
    if (target.startsWith("runtime/")) return { ok: false, rule: "core/ 禁止导入 runtime/" };
    const allowed =
      target.startsWith("src/core/") ||
      target === "src/frontend/span.ts" ||
      target === "src/frontend/surface_ast.ts";
    if (!allowed) {
      return { ok: false, rule: "core/ 仅允许导入 core/** 与 frontend/{span,surface_ast}.ts" };
    }
    return { ok: true };
  }

  // 6. compiler/src/backend/js/**
  if (file.startsWith("src/backend/js/")) {
    if (target.startsWith("src/verify/")) {
      const wl = BACKEND_JS_WHITELIST.find((e) => e.file === file && e.target === target);
      if (wl !== undefined) return { ok: true, whitelisted: true };
      if (BACKEND_JS_FORBIDDEN_VERIFY_RE.test(target)) {
        return { ok: false, rule: "backend/js/ 禁止导入检查器规则模块 verify/{safe_attr,arena,ownership,ownership_checker,borrow_cfg,gc}" };
      }
      return { ok: false, rule: "backend/js/ 禁止未白名单登记的 verify/ 导入" };
    }
    return { ok: true };
  }

  // 7. compiler/src/backend/c99/**（C99-0：零白名单禁 verify/、backend/js/、sema/check.ts 与 runtime/）
  if (file.startsWith("src/backend/c99/")) {
    if (target.startsWith("src/verify/")) return { ok: false, rule: "backend/c99/ 禁止导入 verify/（零白名单）" };
    if (target === "src/sema/check.ts") return { ok: false, rule: "backend/c99/ 禁止导入 sema/check.ts" };
    if (target.startsWith("src/backend/js/")) return { ok: false, rule: "backend/c99/ 禁止导入 backend/js/（零白名单）" };
    if (target.startsWith("runtime/")) return { ok: false, rule: "backend/c99/ 禁止导入 runtime/" };
    const allowed =
      target.startsWith("node:") ||
      target.startsWith("src/core/") ||
      target.startsWith("src/backend/lower/") ||
      target.startsWith("src/backend/c99/") ||
      LOWER_ALLOWED_SEMA_FILES.has(target) ||
      target === "src/frontend/span.ts" ||
      target === "src/frontend/ast_printer.ts";
    if (!allowed) {
      return { ok: false, rule: "backend/c99/ 仅允许导入 core/、backend/lower/、backend/c99/、sema 纯数据层、frontend/{span,ast_printer}.ts 与 node:*" };
    }
    return { ok: true };
  }

  // 8. 新增中立 sema 纯数据模块反向约束（C99-0 核对项 3 / FC-15；Ref-1d FC-11）
  if (NEUTRAL_SEMA_GUARDED_FILES.has(file)) {
    if ((file === "src/sema/const_eval.ts" || file === "src/sema/const_eval_builtins.ts") && target === "src/sema/type_id.ts") {
      return { ok: false, rule: `${file} 禁止导入 sema/type_id.ts（保持单向 DAG，防值循环）` };
    }
    if (target.startsWith("src/verify/")) return { ok: false, rule: `${file} 禁止导入 verify/` };
    if (target === "src/sema/check.ts") return { ok: false, rule: `${file} 禁止导入 sema/check.ts` };
    if (target.startsWith("src/backend/")) return { ok: false, rule: `${file} 禁止导入 backend/` };
    if (target.startsWith("runtime/")) return { ok: false, rule: `${file} 禁止导入 runtime/` };
    const allowed =
      target.startsWith("src/core/") ||
      LOWER_ALLOWED_SEMA_FILES.has(target) ||
      target === "src/frontend/span.ts" ||
      target === "src/frontend/ast_printer.ts";
    if (!allowed) {
      return { ok: false, rule: `${file} 仅允许导入 core/、LOWER_ALLOWED_SEMA_FILES 与 frontend/{span,ast_printer}.ts` };
    }
    return { ok: true };
  }

  return { ok: true };
}

/** 规则 10（R2p）：基于 TS AST 扫描非注释/非字符串标识符，拦截覆盖谓词在单源之外重生 */
export function extractForbiddenCoverageIdents(relFile: string, content: string): { readonly line: number; readonly ident: string }[] {
  const normFile = relFile.replace(/\\/g, "/");
  if (normFile === COVERAGE_PREDICATE_SINGLE_HOME) return [];
  if (!normFile.startsWith("src/") && !normFile.startsWith("runtime/")) return [];
  const sf = ts.createSourceFile(relFile, content, ts.ScriptTarget.ES2024, true, ts.ScriptKind.TS);
  const hits: { readonly line: number; readonly ident: string }[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isIdentifier(node) && FORBIDDEN_EXTERNAL_COVERAGE_IDENTS.has(node.text)) {
      const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
      hits.push({ line, ident: node.text });
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return hits;
}

/** 校验一组内存中的（相对路径 → 源码）映射 */
export function checkSources(
  sources: ReadonlyMap<string, string>,
  compilerRoot: string = defaultCompilerRoot,
): GuardResult {
  const violations: GuardViolation[] = [];
  let whitelistHits = 0;
  const files = [...sources.keys()].sort();
  for (const file of files) {
    const content = sources.get(file)!;
    for (const imp of extractImports(file, content)) {
      const verdict = checkSingleImport(file, imp, compilerRoot);
      if (!verdict.ok) {
        violations.push({
          file,
          line: imp.line,
          specifier: imp.specifier ?? "<non-literal>",
          rule: verdict.rule,
        });
      } else if (verdict.whitelisted) {
        whitelistHits++;
      }
    }
    for (const hit of extractForbiddenCoverageIdents(file, content)) {
      violations.push({
        file,
        line: hit.line,
        specifier: hit.ident,
        rule: `规则 10（R2p）：覆盖谓词 \`${hit.ident}\` 仅允许存在于 ${COVERAGE_PREDICATE_SINGLE_HOME}`,
      });
    }
  }
  return { scannedFiles: files.length, whitelistHits, violations };
}

function collectTsFiles(dir: string, acc: string[]): void {
  if (!existsSync(dir)) return;
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) collectTsFiles(p, acc);
    else if (name.endsWith(".ts")) acc.push(p);
  }
}

/** 收集磁盘上十类受管目标文件（含 src/** 与 runtime/**，确保规则 10 全覆盖） */
export function collectManagedFiles(compilerRoot: string): Map<string, string> {
  const paths: string[] = [];
  collectTsFiles(join(compilerRoot, "src"), paths);
  collectTsFiles(join(compilerRoot, "runtime"), paths);
  for (const rel of [
    ...NEUTRAL_SEMA_GUARDED_FILES,
    "src/check_file.ts",
    "src/jenny.ts",
    "src/jenny_cli.ts",
    "runtime/gc_rt.ts",
    "runtime/gc_audit.ts",
    "runtime/golden_stream.ts",
    "runtime/profiler.ts",
    "runtime/arena_rt.ts",
    "runtime/jrt.ts",
  ]) {
    const abs = join(compilerRoot, rel);
    if (existsSync(abs)) paths.push(abs);
  }
  const uniqueSorted = [...new Set(paths)].sort();
  const sources = new Map<string, string>();
  for (const abs of uniqueSorted) {
    const rel = relative(compilerRoot, abs).replace(/\\/g, "/");
    sources.set(rel, readFileSync(abs, "utf8"));
  }
  return sources;
}

// ---------------------------------------------------------------------------
// 内存自测（--self-test）：覆盖六类规则正反例、值/类型导入区分、目录穿越、
// 动态 import()、export ... from、import().T 与注释/字符串免疫
// ---------------------------------------------------------------------------

interface SelfTestCase {
  readonly name: string;
  readonly file: string;
  readonly code: string;
  readonly expectViolations: number;
  readonly expectRuleSubstr?: string;
}

const SELF_TEST_ROOT = resolve("/repo/compiler");

const SELF_TESTS: readonly SelfTestCase[] = [
  // ---- 规则 1：backend/lower/** ----
  {
    name: "R1 正例：backend/lower/ 禁止导入 verify/",
    file: "src/backend/lower/gc_roots.ts",
    code: `import { checkOwnership } from "../../verify/ownership_checker.ts";\n`,
    expectViolations: 1,
    expectRuleSubstr: "verify/",
  },
  {
    name: "R1 正例：backend/lower/ 禁止 import type 导入 verify/",
    file: "src/backend/lower/gc_typeinfo.ts",
    code: `import type { DeclCheckCtx } from "../../verify/decl_check/context.ts";\n`,
    expectViolations: 1,
    expectRuleSubstr: "verify/",
  },
  {
    name: "R1 正例：backend/lower/ 禁止导入 sema/check.ts / backend/js/ / backend/c99/ / runtime/",
    file: "src/backend/lower/index.ts",
    code: [
      `import { checkModule } from "../../sema/check.ts";`,
      `import { generateJs } from "../js/gen.ts";`,
      `import { emitC } from "../c99/emit.ts";`,
      `import { Runtime } from "../../../runtime/jrt.ts";`,
    ].join("\n"),
    expectViolations: 4,
  },
  {
    name: "R1 反例：backend/lower/ 合法导入 core/、sema 纯数据层、frontend/{span,ast_printer}、lower/",
    file: "src/backend/lower/index.ts",
    code: [
      `import type { ModuleFile } from "../../core/ast.ts";`,
      `import { isStrongGc } from "../../core/gc_type.ts";`,
      `import { mayContainStrongGcType } from "../../sema/predicates.ts";`,
      `import { expandAliasWithMap } from "../../sema/type_subst.ts";`,
      `import { nomName } from "../../sema/type_names.ts";`,
      `import { printType } from "../../frontend/ast_printer.ts";`,
      `import type { SourceSpan } from "../../frontend/span.ts";`,
      `import { lowerTypeInfo } from "./gc_typeinfo.ts";`,
    ].join("\n"),
    expectViolations: 0,
  },

  // ---- 规则 2：runtime/{gc_rt,gc_audit,golden_stream}.ts ----
  {
    name: "R2 正例：runtime/gc_rt.ts 禁止 import type 导入 src/core/ast.ts（M7b）",
    file: "runtime/gc_rt.ts",
    code: `import type { TypeExpr } from "../src/core/ast.ts";\n`,
    expectViolations: 1,
    expectRuleSubstr: "禁止导入 src/",
  },
  {
    name: "R2 正例：runtime/gc_audit.ts 禁止导入 src/backend/lower/",
    file: "runtime/gc_audit.ts",
    code: `import { lowerModuleGc } from "../src/backend/lower/index.ts";\n`,
    expectViolations: 1,
    expectRuleSubstr: "禁止导入 src/",
  },
  {
    name: "R2 正例：runtime/golden_stream.ts 禁止值导入 node:fs",
    file: "runtime/golden_stream.ts",
    code: `import { readFileSync } from "node:fs";\n`,
    expectViolations: 1,
    expectRuleSubstr: "node:*",
  },
  {
    name: "R2 反例：runtime/gc_audit.ts 合法互导 runtime/*.ts",
    file: "runtime/gc_audit.ts",
    code: `import { type GcObj } from "./gc_rt.ts";\nimport type { Runtime } from "./jrt.ts";\n`,
    expectViolations: 0,
  },
  {
    name: "R2 正例：runtime/profiler.ts 禁止导入 src/（切片 A1 FC-PROF-7）",
    file: "runtime/profiler.ts",
    code: `import type { TypeExpr } from "../src/core/ast.ts";\n`,
    expectViolations: 1,
    expectRuleSubstr: "禁止导入 src/",
  },

  // ---- 规则 3：runtime/arena_rt.ts ----
  {
    name: "R3 正例：runtime/arena_rt.ts 禁止值导入 src/core/（M7c）",
    file: "runtime/arena_rt.ts",
    code: `import { ArenaOpKind } from "../src/core/arena_access.ts";\n`,
    expectViolations: 1,
    expectRuleSubstr: "禁止值导入 src/core/",
  },
  {
    name: "R3 正例：runtime/arena_rt.ts 禁止花括号内 type（非 import type）导入 src/core/",
    file: "runtime/arena_rt.ts",
    code: `import { type ArenaOpKind } from "../src/core/arena_access.ts";\n`,
    expectViolations: 1,
    expectRuleSubstr: "禁止值导入 src/core/",
  },
  {
    name: "R3 正例：runtime/arena_rt.ts 禁止 import type 导入 src/verify/ / src/backend/ / src/sema/",
    file: "runtime/arena_rt.ts",
    code: [
      `import type { X } from "../src/verify/arena/arena_typing.ts";`,
      `import type { Y } from "../src/backend/js/arena_emit.ts";`,
      `import type { Z } from "../src/sema/type_names.ts";`,
    ].join("\n"),
    expectViolations: 3,
  },
  {
    name: "R3 反例：runtime/arena_rt.ts 放行 src/core/ 的 import type 与 runtime/ 互导",
    file: "runtime/arena_rt.ts",
    code: `import { Runtime } from "./jrt.ts";\nimport type { ArenaOpKind } from "../src/core/arena_access.ts";\n`,
    expectViolations: 0,
  },

  // ---- 规则 4：runtime/jrt.ts ----
  {
    name: "R4 正例：runtime/jrt.ts 禁止导入 src/verify/ / src/backend/ / src/sema/check.ts",
    file: "runtime/jrt.ts",
    code: [
      `import { checkOwnership } from "../src/verify/ownership_checker.ts";`,
      `import type { LoweredGcProgram } from "../src/backend/lower/index.ts";`,
      `import { checkModule } from "../src/sema/check.ts";`,
    ].join("\n"),
    expectViolations: 3,
  },
  {
    name: "R4 反例：runtime/jrt.ts 合法导入白名单 core/、sema/ 与 runtime/",
    file: "runtime/jrt.ts",
    code: [
      `import { BUILTIN_ERRORS_ALL } from "../src/sema/builtins.gen.ts";`,
      `import { lookupBuiltinMethod } from "../src/sema/builtin_index.ts";`,
      `import type { ArenaOpKind } from "../src/core/arena_access.ts";`,
      `import { parseTupleFieldIndex } from "../src/core/ast.ts";`,
      `import { BUILTIN_PRECOND_HOST } from "../src/core/builtin_precond_hosts.ts";`,
      `import { gcAlloc } from "./gc_rt.ts";`,
    ].join("\n"),
    expectViolations: 0,
  },

  // ---- 规则 5：src/core/** ----
  {
    name: "R5 正例：src/core/ 禁止导入 sema/ / verify/ / backend/ / runtime/（含 M7d）",
    file: "src/core/gc_type.ts",
    code: [
      `import { nomName } from "../sema/type_names.ts";`,
      `import type { FlowImpl } from "../verify/ownership_checker.ts";`,
      `import { generateJs } from "../backend/js/gen.ts";`,
      `import { Runtime } from "../../runtime/jrt.ts";`,
    ].join("\n"),
    expectViolations: 4,
  },
  {
    name: "R5 反例：src/core/ 合法导入 core/ 与 frontend/{span,surface_ast}.ts",
    file: "src/core/gc_type.ts",
    code: `import type { TypeExpr } from "./ast.ts";\nimport type { SourceSpan } from "../frontend/span.ts";\n`,
    expectViolations: 0,
  },

  // ---- 规则 6：src/backend/js/** ----
  {
    name: "R6 正例：backend/js/ 禁止导入 verify/gc/ 与未白名单登记的 verify/decl_check/bounds.ts",
    file: "src/backend/js/gen.ts",
    code: [
      `import { checkGcNewExpr } from "../../verify/gc/gc_typing.ts";`,
      `import { satisfiesTrait } from "../../verify/decl_check/bounds.ts";`,
    ].join("\n"),
    expectViolations: 2,
  },
  {
    name: "R6 正例：backend/js/ 禁止导入 verify/ownership/ 拆分后的子模块",
    file: "src/backend/js/gen.ts",
    code: `import { createOwnershipCtx } from "../../verify/ownership/context.ts";\n`,
    expectViolations: 1,
    expectRuleSubstr: "ownership",
  },
  {
    name: "R6 正例：白名单精确到文件，run.ts 不可借 gen.ts 白名单导入 verify/decl_check.ts",
    file: "src/backend/js/run.ts",
    code: `import { checkDeclRules } from "../../verify/decl_check.ts";\n`,
    expectViolations: 1,
    expectRuleSubstr: "白名单",
  },
  {
    name: "R6 反例：gen.ts 放行显式白名单与中立层（含 sema/impl_pat.ts）导入",
    file: "src/backend/js/gen.ts",
    code: [
      `import { checkDeclRules, typedCore } from "../../verify/decl_check.ts";`,
      `import { patOfType, serPat } from "../../sema/impl_pat.ts";`,
      `import { isStrongGc } from "../../core/gc_type.ts";`,
      `import { nomName } from "../../sema/type_names.ts";`,
      `import { lowerModuleGc } from "../lower/index.ts";`,
    ].join("\n"),
    expectViolations: 0,
  },
  {
    name: "R6 正例：gen.ts 已退役 verify/decl_check/impl_pat.ts 白名单",
    file: "src/backend/js/gen.ts",
    code: `import { patOfType } from "../../verify/decl_check/impl_pat.ts";\nexport const f = patOfType;\n`,
    expectViolations: 1,
    expectRuleSubstr: "未白名单登记的 verify/",
  },

  // ---- 规则 7：src/backend/c99/**（C99-0，零白名单禁 verify/ 与 backend/js/） ----
  {
    name: "R7 正例：backend/c99/ 禁止导入 verify/（含 import type）",
    file: "src/backend/c99/emit_expr.ts",
    code: [
      `import { checkOwnership } from "../../verify/ownership_checker.ts";`,
      `import type { DeclCheckCtx } from "../../verify/decl_check/context.ts";`,
    ].join("\n"),
    expectViolations: 2,
    expectRuleSubstr: "verify/",
  },
  {
    name: "R7 正例：backend/c99/ 禁止导入 backend/js/、sema/check.ts 与 runtime/",
    file: "src/backend/c99/driver.ts",
    code: [
      `import { generateJs } from "../js/gen.ts";`,
      `import { checkModule } from "../../sema/check.ts";`,
      `import { Runtime } from "../../../runtime/jrt.ts";`,
    ].join("\n"),
    expectViolations: 3,
  },
  {
    name: "R7 正例：backend/c99/ 禁止导入未白名单的 frontend/ 或 resolve/",
    file: "src/backend/c99/emit_decl.ts",
    code: [
      `import { parse } from "../../frontend/rd_parser.ts";`,
      `import { resolveModule } from "../../resolve/resolver.ts";`,
    ].join("\n"),
    expectViolations: 2,
  },
  {
    name: "R7 反例：backend/c99/ 合法导入 core/、lower/、sema 纯数据层、frontend/{span,ast_printer}、c99/ 内部与 node:*",
    file: "src/backend/c99/driver.ts",
    code: [
      `import { spawnSync } from "node:child_process";`,
      `import type { ModuleFile } from "../../core/ast.ts";`,
      `import { lowerModuleGc } from "../lower/index.ts";`,
      `import { decomposeDropEff } from "../../sema/drop_eff.ts";`,
      `import { classifyParamPlacement } from "../../sema/param_placement.ts";`,
      `import { printType } from "../../frontend/ast_printer.ts";`,
      `import type { SourceSpan } from "../../frontend/span.ts";`,
      `import { emitDecls } from "./emit_decl.ts";`,
    ].join("\n"),
    expectViolations: 0,
  },

  // ---- 规则 8：新增中立 sema 纯数据模块反向约束（C99-0，防间接导入 verify/） ----
  {
    name: "R8 正例：sema/drop_eff.ts 与 sema/param_placement.ts 禁止导入 verify/、backend/、runtime/ 与 sema/check.ts",
    file: "src/sema/drop_eff.ts",
    code: [
      `import { checkOwnership } from "../verify/ownership_checker.ts";`,
      `import { lowerModuleGc } from "../backend/lower/index.ts";`,
      `import { Runtime } from "../../runtime/jrt.ts";`,
      `import { checkModule } from "./check.ts";`,
    ].join("\n"),
    expectViolations: 4,
  },
  {
    name: "R8 正例：sema/param_placement.ts 禁止导入 verify/borrow_cfg/types.ts（含 import type）",
    file: "src/sema/param_placement.ts",
    code: `import type { Storage } from "../verify/borrow_cfg/types.ts";\n`,
    expectViolations: 1,
    expectRuleSubstr: "verify/",
  },
  {
    name: "R8 反例：sema/drop_eff.ts 与 sema/param_placement.ts 合法导入 core/、sema 白名单与 frontend/{span,ast_printer}",
    file: "src/sema/drop_eff.ts",
    code: [
      `import type { TypeExpr } from "../core/ast.ts";`,
      `import type { CoreType } from "../core/types.ts";`,
      `import { nomName } from "./type_names.ts";`,
      `import { expandTypeParamConstraints } from "./bound_alias.ts";`,
      `import type { SourceSpan } from "../frontend/span.ts";`,
    ].join("\n"),
    expectViolations: 0,
  },
  {
    name: "R8 正例（Ref-1d FC-11）：sema/const_eval.ts 禁止导入 verify/、backend/、runtime/、sema/check.ts 与 sema/type_id.ts",
    file: "src/sema/const_eval.ts",
    code: [
      `import { evalConstVal } from "../verify/decl_check/ctfe.ts";`,
      `import { lowerModuleGc } from "../backend/lower/index.ts";`,
      `import { Runtime } from "../../runtime/jrt.ts";`,
      `import { checkModule } from "./check.ts";`,
      `import { evalLayout } from "./type_id.ts";`,
    ].join("\n"),
    expectViolations: 5,
    expectRuleSubstr: "sema/type_id.ts",
  },
  {
    name: "R8 反例（Ref-1d FC-11）：sema/const_eval.ts 合法导入 core/、sema 白名单与 frontend/span.ts",
    file: "src/sema/const_eval.ts",
    code: [
      `import type { Expr } from "../core/ast.ts";`,
      `import type { SourceSpan } from "../frontend/span.ts";`,
      `import { BUILTIN_CONST_MAP } from "./builtins.ts";`,
      `import { unameOfKey } from "./type_names.ts";`,
      `import { intLitValue } from "./type_subst.ts";`,
    ].join("\n"),
    expectViolations: 0,
  },

  // ---- 绕过形态：目录穿越、动态 import()、export ... from、import().T、注释与字符串 ----
  {
    name: "绕过 1：目录穿越 ../core/../../verify/ 必须抓到",
    file: "src/backend/lower/sub/helper.ts",
    code: `import { x } from "../../core/../../verify/ownership_checker.ts";\n`,
    expectViolations: 1,
    expectRuleSubstr: "verify/",
  },
  {
    name: "绕过 2：动态 import()（静态字符串与非字面量）必须抓到",
    file: "src/backend/lower/gc_roots.ts",
    code: [
      `export async function bad1() { return await import("../../verify/decl_check.ts"); }`,
      `export async function bad2(p: string) { return await import(p); }`,
    ].join("\n"),
    expectViolations: 2,
  },
  {
    name: "绕过 3：runtime/arena_rt.ts 动态 import() 指向 src/core/ 视作值导入必抓",
    file: "runtime/arena_rt.ts",
    code: `export async function bad() { return await import("../src/core/arena_access.ts"); }\n`,
    expectViolations: 1,
    expectRuleSubstr: "禁止值导入 src/core/",
  },
  {
    name: "绕过 4：export ... from 与 export type ... from 必须抓到",
    file: "src/core/gc_type.ts",
    code: [
      `export { nomName } from "../sema/type_names.ts";`,
      `export type { PredIndex } from "../sema/predicates.ts";`,
    ].join("\n"),
    expectViolations: 2,
  },
  {
    name: "绕过 5：类型级 import().T（ImportTypeNode）必须抓到",
    file: "src/backend/lower/gc_roots.ts",
    code: `export type Leak = import("../../verify/decl_check/context.ts").DeclCheckCtx;\n`,
    expectViolations: 1,
    expectRuleSubstr: "verify/",
  },
  {
    name: "绕过 6（H04）：backend/js/ 越出 compiler 根再折回 ../../../../compiler/src/verify/ 必须抓到",
    file: "src/backend/js/gen.ts",
    code: `import { checkOwnership } from "../../../../compiler/src/verify/ownership_checker.ts";\n`,
    expectViolations: 1,
    expectRuleSubstr: "verify/",
  },
  {
    name: "绕过 7（H05）：backend/js/ 绝对路径 <compiler>/src/verify/ 必须抓到",
    file: "src/backend/js/gen.ts",
    code: `import { checkOwnership } from ${JSON.stringify(join(SELF_TEST_ROOT, "src", "verify", "ownership_checker.ts"))};\n`,
    expectViolations: 1,
    expectRuleSubstr: "verify/",
  },
  {
    name: "绕过 8（H06）：backend/js/ file:// URL 指向 src/verify/ 必须抓到",
    file: "src/backend/js/gen.ts",
    code: `import { checkOwnership } from ${JSON.stringify(pathToFileURL(join(SELF_TEST_ROOT, "src", "verify", "ownership_checker.ts")).href)};\n`,
    expectViolations: 1,
    expectRuleSubstr: "verify/",
  },
  {
    name: "绕过 9：受管文件越出 compiler 根（相对/绝对/file://）失败关闭必抓",
    file: "src/backend/js/gen.ts",
    code: [
      `import { a } from "../../../../tools/preflight.ts";`,
      `import { b } from "/outside/secret.ts";`,
      `import { c } from "file:///outside/secret.ts";`,
    ].join("\n"),
    expectViolations: 3,
    expectRuleSubstr: "compiler 根之外",
  },
  {
    name: "免疫：单行注释、块注释与字符串字面量里的 import 不算违规",
    file: "src/backend/lower/gc_roots.ts",
    code: [
      `// import { a } from "../../verify/ownership_checker.ts";`,
      `/*`,
      ` * import { b } from "../../verify/decl_check.ts";`,
      ` * export * from "../../../runtime/jrt.ts";`,
      ` */`,
      `export const doc = 'import { c } from "../../verify/gc/gc_typing.ts"';`,
      `export const dynDoc = "import('../../verify/foo.ts')";`,
      `import type { TypeExpr } from "../../core/ast.ts";`,
      `export type Ok = TypeExpr;`,
    ].join("\n"),
    expectViolations: 0,
  },

  // ---- 第 9 条规则（FVM-1 / MVP-Q5）：src/fv/** 边界与反向隔离 ----
  {
    name: "规则 9a 反例 1：fv/ 导入 verify/（含 import type）必拦",
    file: "src/fv/vcgen.ts",
    code: [
      `import { checkOwnership } from "../verify/ownership_checker.ts";`,
      `import type { DeclIndex } from "../verify/decl_check/decl_index.ts";`,
      `export const ok = checkOwnership;`,
      `export type D = DeclIndex;`,
    ].join("\n"),
    expectViolations: 2,
    expectRuleSubstr: "fv/ 禁止导入 verify/",
  },
  {
    name: "规则 9a 反例 2：fv/ 导入 backend/、runtime/、jenny.ts、jenny_cli.ts 必拦",
    file: "src/fv/driver.ts",
    code: [
      `import { lowerProgram } from "../backend/lower/index.ts";`,
      `import { run } from "../../runtime/jrt.ts";`,
      `import "../jenny.ts";`,
      `import { runJennyCli } from "../jenny_cli.ts";`,
      `export const x = [lowerProgram, run, runJennyCli];`,
    ].join("\n"),
    expectViolations: 4,
  },
  {
    name: "规则 9a 正例：fv/ 合法导入 core/、sema/、check_file.ts、frontend/span.ts、node:* 与 fv 内部",
    file: "src/fv/index.ts",
    code: [
      `import { readFileSync } from "node:fs";`,
      `import type { ModuleFile } from "../core/ast.ts";`,
      `import { checkSema } from "../sema/check.ts";`,
      `import { checkFile } from "../check_file.ts";`,
      `import type { SourceSpan } from "../frontend/span.ts";`,
      `import type { VerifyOptions } from "./types.ts";`,
      `export const ok = [readFileSync, checkSema, checkFile];`,
      `export type T = [ModuleFile, SourceSpan, VerifyOptions];`,
    ].join("\n"),
    expectViolations: 0,
  },
  {
    name: "规则 9b 反例 1：check_file.ts 与 jenny.ts 静态或动态导入 fv/ 必拦",
    file: "src/check_file.ts",
    code: [
      `import type { VerifyOptions } from "./fv/types.ts";`,
      `export async function bad() { return await import("./fv/index.ts"); }`,
      `export type T = VerifyOptions;`,
    ].join("\n"),
    expectViolations: 2,
    expectRuleSubstr: "禁止反向导入 src/fv/**",
  },
  {
    name: "规则 9b 反例 2：frontend/、sema/、verify/、backend/、runtime/ 反向导入 fv/ 必拦",
    file: "src/sema/check.ts",
    code: `import type { VerifyOptions } from "../fv/types.ts";\nexport type T = VerifyOptions;\n`,
    expectViolations: 1,
    expectRuleSubstr: "禁止反向导入 src/fv/**",
  },
  {
    name: "规则 9c 反例：jenny_cli.ts 顶层静态 import（含 import type）./fv/ 或导入非入口 ./fv/types.ts 必拦",
    file: "src/jenny_cli.ts",
    code: [
      `import { runVerifyCli } from "./fv/index.ts";`,
      `import type { VerifyOptions } from "./fv/types.ts";`,
      `export async function badDyn() { return await import("./fv/types.ts"); }`,
      `export const ok = runVerifyCli;`,
      `export type T = VerifyOptions;`,
    ].join("\n"),
    expectViolations: 3,
    expectRuleSubstr: '仅允许静态字符串字面量动态 import("./fv/index.ts")',
  },
  {
    name: "规则 9c 正例：jenny_cli.ts 静态字符串字面量动态 import(\"./fv/index.ts\") 放行",
    file: "src/jenny_cli.ts",
    code: [
      `import { frontendRun } from "./check_file.ts";`,
      `export async function runVerify(args: readonly string[]) {`,
      `  const { runVerifyCli } = await import("./fv/index.ts");`,
      `  return runVerifyCli(args);`,
      `}`,
      `export const ok = frontendRun;`,
    ].join("\n"),
    expectViolations: 0,
  },

  // ---- 第 10 条规则（R2p）：覆盖谓词单一真值源 ----
  {
    name: "规则 10 反例 1：在非 impl_providers.ts 文件中定义或调用 inherentMethodCoversTraitImpl 必拦",
    file: "src/backend/lower/mono.ts",
    code: `export function f() { return inherentMethodCoversTraitImpl("a", null, "b"); }\n`,
    expectViolations: 1,
    expectRuleSubstr: "规则 10（R2p）",
  },
  {
    name: "规则 10 反例 2：在 runtime/jrt.ts 中出现 inherentImplCoversTraitImpl 必拦",
    file: "runtime/jrt.ts",
    code: `export function g() { return inherentImplCoversTraitImpl(); }\n`,
    expectViolations: 1,
    expectRuleSubstr: "规则 10（R2p）",
  },
  {
    name: "规则 10 正例 1：src/sema/impl_providers.ts 内允许使用覆盖谓词",
    file: "src/sema/impl_providers.ts",
    code: `function inherentMethodCoversTraitImpl() { return true; }\nfunction inherentImplCoversTraitImpl() { return inherentMethodCoversTraitImpl(); }\nexport const ok = inherentImplCoversTraitImpl();\n`,
    expectViolations: 0,
  },
  {
    name: "规则 10 正例 2：注释与字符串中提及覆盖谓词名不误报",
    file: "src/verify/effect_inferencer.ts",
    code: `// 已迁移：原 inherentMethodCoversTraitImpl / inherentImplCoversTraitImpl 由 impl_providers.ts 私有\nexport const msg = "inherentMethodCoversTraitImpl";\n`,
    expectViolations: 0,
  },
];

export function runSelfTest(): { readonly ok: boolean; readonly total: number; readonly failures: readonly string[] } {
  const failures: string[] = [];
  for (const tc of SELF_TESTS) {
    const res = checkSources(new Map([[tc.file, tc.code]]), SELF_TEST_ROOT);
    if (res.violations.length !== tc.expectViolations) {
      failures.push(`${tc.name}：期望 ${tc.expectViolations} 处违规，实得 ${res.violations.length} 处（${res.violations.map((v) => `${v.specifier}:${v.rule}`).join("; ")}）`);
      continue;
    }
    if (tc.expectRuleSubstr !== undefined && !res.violations.some((v) => v.rule.includes(tc.expectRuleSubstr!))) {
      failures.push(`${tc.name}：规则文案未含“${tc.expectRuleSubstr}”，实得：${res.violations.map((v) => v.rule).join("; ")}`);
    }
  }
  return { ok: failures.length === 0, total: SELF_TESTS.length, failures };
}

function main(): void {
  const argv = process.argv.slice(2);
  let onlySelfTest = false;
  let root = defaultCompilerRoot;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "--self-test") onlySelfTest = true;
    else if (a === "--root") {
      const v = argv[++i];
      if (v === undefined) {
        console.error("lower_import_guard：--root 缺少路径参数");
        process.exit(2);
      }
      root = resolve(v);
    } else if (a.startsWith("--root=")) {
      root = resolve(a.slice("--root=".length));
    } else {
      console.error(`lower_import_guard：未知参数 ${a}`);
      process.exit(2);
    }
  }

  const st = runSelfTest();
  if (!st.ok) {
    console.error(`lower_import_guard：规则自检失败（${st.failures.length} / ${st.total}）：`);
    for (const f of st.failures) console.error(`  - ${f}`);
    process.exit(1);
  }
  if (onlySelfTest) {
    console.log(`lower_import_guard：规则自检全部通过（${st.total}/${st.total}）。`);
    process.exit(0);
  }

  const sources = collectManagedFiles(root);
  const res = checkSources(sources, root);
  if (res.violations.length > 0) {
    console.error(`lower_import_guard：发现 ${res.violations.length} 处违反架构导入方向的导入：`);
    for (const v of res.violations) {
      console.error(`  - ${v.file}:${v.line} -> ${v.specifier}（规则：${v.rule}）`);
    }
    process.exit(1);
  }
  console.log(
    `lower_import_guard：扫描 ${res.scannedFiles} 个文件，0 处导入方向违规（白名单 ${BACKEND_JS_WHITELIST.length} 项，命中 ${res.whitelistHits} 处）；规则自检通过（${st.total}/${st.total}）。`,
  );
}

const isDirect = process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirect) main();
