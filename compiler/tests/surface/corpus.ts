// ============================================================================
// 语言表面统一 S3 语料清单与全量导出（export_baseline / run_tests 共用）
// 清单 = seed_10 全部 .jn/.jni + 编译器测试语料（含 naming / surface 专用映射语料）+
// MVP / vNext 现行规范中的 jenny 围栏。路径一律相对仓库根，排序固定。
// ============================================================================

import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { exportFileSurface, type SurfaceExport } from "../../src/frontend/surface_terms.ts";

const here = dirname(fileURLToPath(import.meta.url));
export const repoRootDir = join(here, "..", "..", "..");
export const BASELINE_PATH = join(here, "baseline", "pre_surface_unification.json");

const ROOTS: readonly { readonly dir: string; readonly exts: readonly string[] }[] = [
  { dir: "benchmarks/seed_10", exts: [".jn", ".jni"] },
  { dir: "compiler/tests/lexer/corpus", exts: [".jn", ".jni"] },
  { dir: "compiler/tests/parser/corpus", exts: [".jn", ".jni"] },
  { dir: "compiler/tests/naming", exts: [".jn"] },
  { dir: "compiler/tests/surface", exts: [".jn"] },
  { dir: "docs/design/mvp/specs", exts: [".md"] },
  { dir: "docs/design/next/specs", exts: [".md"] },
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

export function exportCorpus(): SurfaceExport {
  return {
    files: corpusFiles().map((f) => exportFileSurface(readFileSync(join(repoRootDir, f), "utf8"), f)),
  };
}
