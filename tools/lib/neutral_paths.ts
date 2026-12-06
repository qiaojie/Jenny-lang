// ============================================================================
// neutral_paths —— 回归与 impact_scan 中性路径判据及树内容缓存键（单一真值源）
//
// 供 tools/preflight.ts 与 tools/orchestrator/gates.ts 共用，零循环依赖。
// ============================================================================

import { createHash } from "node:crypto";
import { git } from "./git_exec.ts";

/**
 * 回归（regress 与 E16x 交叉校验）不读的路径。2026-11-30 逐项核对 regress.ts、spec_corpus.ts 与各项脚本的读入：
 * 会读的 docs/ 子树是 docs/design/specs/（规范语料、审计、清单）、docs/design/memory/（--catalog 读 draft/）、docs/ledger/（E42）、
 * docs/tests/ 下的 .cases / .py / .ts 与 *_probes/ 目录（E20、E28、E32、E33、E36）；其余 docs/ 与根目录 MEMORY.md 不进任何一项。
 * 新增回归项读入新的文档路径时须同步收紧本函数（regress 读入的变化即本表的变化）。
 */
export function isRegressNeutralPath(p: string): boolean {
  if (p === "MEMORY.md") return true;
  if (!p.startsWith("docs/")) return false;
  if (["docs/design/specs/", "docs/design/memory/", "docs/design/archive/", "docs/ledger/"].some((d) => p.startsWith(d))) return false;
  if (p.startsWith("docs/tests/")) return /^docs\/tests\/[^/]+\.md$/.test(p);
  return true;
}

/**
 * impact_scan 与 formal_check 中性路径：比 isRegressNeutralPath 更严，
 * 排除任何 .jn / .jni / .toml（即便放在 docs/log/ 下也会被 impact_scan 扫描，绝不忽略）。
 */
export function isImpactNeutralPath(p: string): boolean {
  if (!isRegressNeutralPath(p)) return false;
  if (p.endsWith(".jn") || p.endsWith(".jni") || p.endsWith(".toml")) return false;
  return true;
}

/**
 * 为 git 修订 rev 计算 impact_scan 缓存键：
 * 对 `git ls-tree -r -z <rev>` 中全部非 isImpactNeutralPath 追踪文件的 `<mode> <sha> <path>` 做 SHA-256，
 * 返回 `tree-<前 32 位 hex>`。
 * 这样仅增改 docs/log/*.md、docs/handoff/*.md、docs/orchestrator/batches/…/plan.md、MEMORY.md 时键保持不变，
 * 而任何源码、库、规范、台账、formal/ 或任意 .jn/.jni/.toml 变动都会立刻换键（失败关闭）。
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
    if (isImpactNeutralPath(path)) continue;
    kept.push(meta + "\t" + path);
  }
  kept.sort();
  for (const line of kept) hash.update(line + "\n");
  return "tree-" + hash.digest("hex").slice(0, 32);
}
