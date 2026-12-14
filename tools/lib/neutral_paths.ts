// ============================================================================
// neutral_paths —— 回归与 impact_scan 中性路径判据及树内容缓存键（单一真值源）
//
// 供 tools/preflight.ts 与 tools/orchestrator/gates.ts 共用，零循环依赖。
// ============================================================================

import { createHash } from "node:crypto";
import { git } from "./git_exec.ts";

/**
 * 判断仓库相对路径 p 是否命中一条“影响测试的路径规则”：
 * - 以 `/` 结尾按目录前缀匹配（如 `"compiler/"`）；
 * - 不以 `/` 结尾按精确路径匹配（如 `"docs/design/specs/README.md"`）。
 */
export function matchesAffectingPath(p: string, pattern: string): boolean {
  return pattern.endsWith("/") ? p.startsWith(pattern) : p === pattern;
}

/**
 * 回归（regress 与 E16x 交叉校验）不读的路径。
 * - 若调用方传入 batch.json 配置的 affectingPaths（纯白名单覆写）：只要路径命中其中任一条即判非中性（影响测试），其余均为中性；
 * - 未传（缺省）时走仓库级失败关闭默认口径：
 *   除 `docs/` 与根目录 `MEMORY.md` 以外的所有路径一律影响测试；
 *   `docs/` 下仅 `docs/design/specs/`（排除 `docs/design/specs/proposal/*.md`，没有任何回归或 spec_audit 读提案草稿）、
 *   `docs/design/memory/`、`docs/design/archive/`、`docs/ledger/`、以及 `docs/tests/` 下的子目录/非顶层 `.md` 影响测试。
 */
export function isRegressNeutralPathWith(p: string, affectingPaths?: readonly string[]): boolean {
  if (affectingPaths !== undefined) {
    return !affectingPaths.some((pat) => matchesAffectingPath(p, pat));
  }
  if (p === "MEMORY.md") return true;
  if (!p.startsWith("docs/")) return false;
  if (p.startsWith("docs/design/specs/proposal/") && p.endsWith(".md")) return true;
  if (["docs/design/specs/", "docs/design/memory/", "docs/design/archive/", "docs/ledger/"].some((d) => p.startsWith(d))) return false;
  if (p.startsWith("docs/tests/")) return /^docs\/tests\/[^/]+\.md$/.test(p);
  return true;
}

/** 单参版（可安全直接传给 Array.every / Array.filter），按仓库级默认口径判断 */
export function isRegressNeutralPath(p: string): boolean {
  return isRegressNeutralPathWith(p);
}

/**
 * impact_scan 与 formal_check 中性路径：比 isRegressNeutralPathWith 更严，
 * 排除任何 .jn / .jni / .toml（即便放在中性目录或不在自定义白名单内，也会被 impact_scan 扫描，绝不忽略）。
 */
export function isImpactNeutralPathWith(p: string, affectingPaths?: readonly string[]): boolean {
  if (!isRegressNeutralPathWith(p, affectingPaths)) return false;
  if (p.endsWith(".jn") || p.endsWith(".jni") || p.endsWith(".toml")) return false;
  return true;
}

/** 单参版（可安全直接传给 Array.every / Array.filter），按仓库级默认口径判断 */
export function isImpactNeutralPath(p: string): boolean {
  return isImpactNeutralPathWith(p);
}

/**
 * 某追踪文件 p 是否位于 `impact_scan.ts` 固定排除目录（`docs/design/archive/` 或任意层级的 `perf_probes/`）。
 * 与 `compiler/tools/impact_scan.ts` 的 `listSources` 保持单一语义一致。
 */
export function isImpactScanExcludedPath(p: string): boolean {
  if (p.startsWith("docs/design/archive/")) return true;
  if (p === "perf_probes" || p.startsWith("perf_probes/") || p.includes("/perf_probes/")) return true;
  return false;
}

/**
 * 某追踪文件 p 是否可能影响 `impact_scan.ts` 对全仓 `.jn`/`.jni` 的静态诊断结果：
 * - `compiler/src/`（排除 `compiler/src/fv/`：`E43` 第 9 条锁死 `fv/` 与 `check_file.ts` 等非 `fv` 模块物理隔离，仅由 `jenny_cli.ts` 在 `verify` 子命令懒加载，不影响 `jenny check` 静态诊断）、
 *   `compiler/{package,tsconfig}.json`、`compiler/tools/impact_scan.ts`（检查器与扫描器自身）；
 * - `library/`（内建与标准库包）；
 * - 除 `docs/design/archive/` 与 `perf_probes/` 外的全仓任意 `.jn` / `.jni` / `.toml`（被扫语料与包清单）。
 * 其余文件（如 `compiler/src/fv/`、`runtime/c99/`、`compiler/tests/` 下 TS 脚本、`compiler/tools/regress.ts`、`docs/` 下 Markdown、`formal/` 等）
 * 不会改变 `check_file.ts` 的任何静态诊断输出，不纳入 `impactTreeKey`，避免无关改动打穿缓存。
 */
export function isImpactTreeInputPath(p: string): boolean {
  if (p.startsWith("compiler/src/") && !p.startsWith("compiler/src/fv/")) return true;
  if (p === "compiler/package.json" || p === "compiler/tsconfig.json" || p === "compiler/tools/impact_scan.ts") return true;
  if (p.startsWith("library/")) return true;
  if (p.endsWith(".jn") || p.endsWith(".jni") || p.endsWith(".toml")) {
    return !isImpactScanExcludedPath(p);
  }
  return false;
}

/**
 * 为 git 修订 rev 计算 impact_scan 缓存键：
 * 对 `git ls-tree -r -z <rev>` 中全部满足 `isImpactTreeInputPath` 的追踪文件 `<mode> <sha> <path>` 做 SHA-256，
 * 返回 `tree-<前 32 位 hex>`。
 * 这样仅增改文档、C99 运行时、TS 单测脚本或 `perf_probes/` 时键保持不变，
 * 而任何检查器源码、标准库或非排除 `.jn`/`.jni`/`.toml` 变动都会立刻换键（失败关闭）。
 * ls-tree 失败时退回 40 位提交号；连提交号都解不出时返回 null（禁用缓存）。
 */
export function impactTreeKey(root: string, rev: string): string | null {
  const resolved = git(root, ["rev-parse", "--verify", "--quiet", rev + "^{commit}"]);
  const sha = resolved.code === 0 ? resolved.out.trim() : "";
  if (!/^[0-9a-f]{40}$/.test(sha)) return null;
  const ls = git(root, ["ls-tree", "-r", "-z", sha]);
  if (ls.code !== 0) return sha;
  const hash = createHash("sha256");
  const entries = ls.out.split("\0").filter((x) => x !== "");
  const kept: string[] = [];
  for (const e of entries) {
    const tab = e.indexOf("\t");
    if (tab < 0) continue;
    const meta = e.slice(0, tab); // "<mode> <type> <sha>"
    const path = e.slice(tab + 1);
    if (!isImpactTreeInputPath(path)) continue;
    kept.push(meta + "\t" + path);
  }
  kept.sort();
  for (const line of kept) hash.update(line + "\n");
  return "tree-" + hash.digest("hex").slice(0, 32);
}
