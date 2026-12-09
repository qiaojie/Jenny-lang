// ============================================================================
// verify/gc/gc_policy —— gc_policy 三档有效策略解析与 forbid（E0520）检查
//
// 规范依据：next/03 §13.1、§13.2；surface/02 §4.3 第 4 条；next/08 E0520；
// P-04 §3.1、§3.2、附录 C Q1 / Q2 / Q4-A / Q7。
// 零模块级可变状态（E37 安全）。
// ============================================================================

import { resolve } from "node:path";
import { NON_CHILD_KEYS, type Expr, type ModuleFile as CoreModuleFile, type TypeExpr } from "../../core/ast.ts";
import { coreOf } from "../../core/lower.ts";
import {
  isValidGcPolicy,
  reachableModules,
  type GcPolicy,
  type LoadedModule,
  type LoadedPackage,
  type PkgBuildConfig,
} from "../../module/package.ts";
import type { SemaDiagnostic } from "../../diagnostics/sema_diag.ts";
import { E0520, FIX } from "../decl_check/codes.ts";

export { isValidGcPolicy, type GcPolicy, type PkgBuildConfig };

/** CLI / 编程入口传入的 gc_policy 覆盖选项（无模块级状态，纯参数透传） */
export interface GcPolicyOptions {
  readonly gcPolicy?: GcPolicy;
  readonly allowGcSelfCycles?: boolean;
}

/** 经 CLI 覆盖与根包 `[build]` 合并后的本次构建有效策略 */
export interface ResolvedGcPolicy {
  readonly effectivePolicy: GcPolicy;
  readonly warnGcSelfCycles: boolean;
}

/**
 * 解析全目标统一有效策略（next/03 §13.2 第 1 条、surface/02 §4.3 第 4 条）：
 * - 有效策略优先级：CLI `--gc-policy` > 根包 `Tapestry.toml [build].gc_policy` > 缺省 `"cyclic"`；
 * - 级别 2 静默开关：CLI `--allow-gc-self-cycles` 强制 `false`，否则取根包 `[build].warn_gc_self_cycles`（缺省 `true`）；
 * - 无清单单文件模式缺省 `("cyclic", true)` 且同样接受 CLI 覆盖。
 */
export function resolveEffectiveGcPolicy(
  pkg: LoadedPackage | null,
  opts?: GcPolicyOptions,
): ResolvedGcPolicy {
  const rootBuild: PkgBuildConfig | undefined =
    pkg !== null && !pkg.isManifestLess ? pkg.buildByPkg?.get(pkg.rootDir) : undefined;
  const effectivePolicy: GcPolicy = opts?.gcPolicy ?? rootBuild?.gcPolicy ?? "cyclic";
  const warnGcSelfCycles: boolean =
    opts?.allowGcSelfCycles === true ? false : (rootBuild?.warnGcSelfCycles ?? true);
  return { effectivePolicy, warnGcSelfCycles };
}

/**
 * 收集某依赖模块用于源码检查的 Core AST（若存在配对 .jni/.jn 则分别返回，避免合并 AST 丢弃或重复 span）。
 */
function depSourceCores(dep: LoadedModule): CoreModuleFile[] {
  const out: CoreModuleFile[] = [];
  if (dep.bpFile !== null && dep.bpFile !== undefined) out.push(coreOf(dep.bpFile));
  if (dep.implFile !== null && dep.implFile !== undefined) out.push(coreOf(dep.implFile));
  if (out.length === 0) out.push(coreOf(dep.file));
  return out;
}

/** 扫描单份 Core AST 的全部源码位置，对任何 `gc` 类型头或 `new gc` 表达式报 `E0520`（严格跳过 `NON_CHILD_KEYS`）。 */
function scanModuleForGcForbid(
  mod: CoreModuleFile,
  reason: string,
  seen: Set<string>,
  out: SemaDiagnostic[],
): void {
  const visited = new Set<object>();

  const emit = (kindDesc: string, span: TypeExpr["span"]): void => {
    const key = `${resolve(span.file)}:${span.startLine}:${span.startCol}:${kindDesc}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({
      code: E0520,
      message: `${reason}禁止使用 ${kindDesc}（next/03 §13.1、§13.2）`,
      fixRecipe: FIX[E0520],
      span,
    });
  };

  const walk = (node: unknown): void => {
    if (node === null || node === undefined || typeof node !== "object") return;
    if (visited.has(node)) return;
    visited.add(node);
    if (Array.isArray(node)) {
      for (const item of node) walk(item);
      return;
    }
    const rec = node as Record<string, unknown>;
    const kind = typeof rec.kind === "string" ? rec.kind : "";
    if (kind === "TypeRef") {
      const tr = node as Extract<TypeExpr, { kind: "TypeRef" }>;
      if (tr.ctor === "gc") {
        const desc = tr.params.includes("weak")
          ? "`gc(weak)` 弱引用类型"
          : tr.inner.kind === "TypeDyn"
            ? "`gc dyn` 托管特征对象类型"
            : tr.inner.kind === "TypeFn"
              ? "`gc fn` 托管闭包类型"
              : "`gc` 托管引用类型";
        emit(desc, tr.span);
      }
    } else if (kind === "NewExpr") {
      const ne = node as Extract<Expr, { kind: "NewExpr" }>;
      if (ne.head.ctor === "gc") {
        const desc = ne.operand.kind === "ClosureExpr" ? "`new gc fn` 托管闭包表达式" : "`new gc` 托管分配表达式";
        emit(desc, ne.span);
      }
    }
    for (const [k, val] of Object.entries(rec)) {
      if (NON_CHILD_KEYS.has(k)) continue;
      walk(val);
    }
  };

  walk(mod.items);
}

/**
 * 执行 `gc_policy = "forbid"` 禁令检查（`E0520_GC_FORBIDDEN_BY_POLICY`）：
 * - 情形 A（根包有效策略为 `"forbid"`，P-04 Q7 全目标传染）：检查入口 `core`、配对蓝图 `coreBps` 及全部可达依赖模块 `reachableModules(pkg)`；
 * - 情形 B（根包有效策略非 `"forbid"`，但某可达依赖包自身在 `Tapestry.toml [build]` 声明 `gc_policy = "forbid"`，next/03 §13.2 第 1 条）：
 *   仍检查该依赖包可达模块自身源码，维持库作者“零 GC”承诺（不禁止 `cyclic` 根包以 `gc T` 实例化该依赖包的无 `gc` 通用泛型容器）。
 */
export function checkGcForbidPolicy(
  core: CoreModuleFile,
  coreBps: readonly CoreModuleFile[],
  pkg: LoadedPackage | null,
  policy: ResolvedGcPolicy,
): SemaDiagnostic[] {
  const out: SemaDiagnostic[] = [];
  const seen = new Set<string>();

  if (policy.effectivePolicy === "forbid") {
    const reason = "当前构建有效策略 `gc_policy = \"forbid\"` ";
    scanModuleForGcForbid(core, reason, seen, out);
    for (const bp of coreBps) {
      scanModuleForGcForbid(bp, reason, seen, out);
    }
    if (pkg !== null) {
      for (const dep of reachableModules(pkg)) {
        if (dep.parseDiags !== undefined && dep.parseDiags.length > 0) continue;
        const depReason = `根包有效策略 \`gc_policy = "forbid"\`（全目标传染至依赖模块 \`${dep.module || dep.path}\`）`;
        for (const f of depSourceCores(dep)) {
          scanModuleForGcForbid(f, depReason, seen, out);
        }
      }
    }
    return out;
  }

  // 情形 B：依赖包自身声明 `forbid`（即使根包为 `cyclic` / `rc_only`）
  if (pkg !== null && pkg.buildByPkg !== undefined) {
    for (const dep of reachableModules(pkg)) {
      if (dep.pkgDir === pkg.rootDir) continue;
      if (dep.parseDiags !== undefined && dep.parseDiags.length > 0) continue;
      const depBuild = pkg.buildByPkg.get(dep.pkgDir);
      if (depBuild?.gcPolicy !== "forbid") continue;
      const depPkgName = pkg.pkgNames?.get(dep.pkgDir) ?? dep.module;
      const depReason = `依赖包 \`${depPkgName}\` 自身声明 \`gc_policy = "forbid"\` `;
      for (const f of depSourceCores(dep)) {
        scanModuleForGcForbid(f, depReason, seen, out);
      }
    }
  }
  return out;
}
