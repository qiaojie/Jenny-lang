// ============================================================================
// 命名统一 N1 语料清单与全量导出（export_baseline / run_tests 共用）
// 清单 = seed_10 全部 .jn/.jni + 编译器测试语料 + 专用映射语料 +
// MVP / vNext 现行规范中的 jenny 围栏。路径一律相对仓库根，排序固定。
// ============================================================================

import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { exportFileTerms } from "../../src/frontend/term_export.ts";
import type { TermExport } from "../../src/frontend/type_terms.ts";

const here = dirname(fileURLToPath(import.meta.url));
export const repoRootDir = join(here, "..", "..", "..");
export const BASELINE_PATH = join(here, "baseline", "pre_naming_unification.json");
export const ACCEPTED_PATH = join(here, "accepted_diffs.json");

const ROOTS: readonly { readonly dir: string; readonly exts: readonly string[] }[] = [
  { dir: "benchmarks/seed_10", exts: [".jn", ".jni"] },
  { dir: "compiler/tests/lexer/corpus", exts: [".jn", ".jni"] },
  { dir: "compiler/tests/parser/corpus", exts: [".jn", ".jni"] },
  { dir: "compiler/tests/naming", exts: [".jn"] },
  { dir: "docs/design/specs/core", exts: [".md"] },
  { dir: "docs/design/specs/surface", exts: [".md"] },
  { dir: "docs/design/specs/next", exts: [".md"] },
];

function walk(abs: string, exts: readonly string[], out: string[]): void {
  for (const name of readdirSync(abs)) {
    const p = join(abs, name);
    if (statSync(p).isDirectory()) walk(p, exts, out);
    else if (exts.some((e) => name.endsWith(e))) out.push(relative(repoRootDir, p).split("\\").join("/"));
  }
}

export function corpusFiles(): string[] {
  const out: string[] = [];
  for (const r of ROOTS) walk(join(repoRootDir, r.dir), r.exts, out);
  return out.sort();
}

export function exportCorpus(): TermExport {
  return {
    files: corpusFiles().map((f) => exportFileTerms(readFileSync(join(repoRootDir, f), "utf8"), f)),
  };
}
