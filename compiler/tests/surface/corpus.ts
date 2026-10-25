// ============================================================================
// 语言表面统一 S3 语料清单与全量导出（export_baseline / run_tests 共用）
// 清单 = seed_10 全部 .jn/.jni + 编译器测试语料（含 naming / surface 专用映射语料）+
// MVP / vNext 现行规范中的 jenny 围栏。路径一律相对仓库根，排序固定。
// ============================================================================

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { exportFileSurface, fnv1a32, parseFileSegments, type SurfaceExport } from "../../src/frontend/surface_terms.ts";

const here = dirname(fileURLToPath(import.meta.url));
export const repoRootDir = join(here, "..", "..", "..");
export const BASELINE_PATH = join(here, "baseline", "pre_surface_unification.json");
export const ACCEPTED_PATH = join(here, "accepted_diffs.json");
export const ABI_PATH = join(here, "abi_strings.json");

const ROOTS: readonly { readonly dir: string; readonly exts: readonly string[] }[] = [
  { dir: "benchmarks/seed_10", exts: [".jn", ".jni"] },
  { dir: "compiler/tests/lexer/corpus", exts: [".jn", ".jni"] },
  { dir: "compiler/tests/parser/corpus", exts: [".jn", ".jni"] },
  { dir: "compiler/tests/naming", exts: [".jn"] },
  { dir: "compiler/tests/surface", exts: [".jn"] },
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

/** 配对文件（.jn ↔ .jni，同目录同茎）的代码段 AST，供名字解析取模块声明 */
function pairedAsts(f: string) {
  const other = f.endsWith(".jn") ? `${f}i` : f.endsWith(".jni") ? f.slice(0, -1) : null;
  if (other === null || !existsSync(join(repoRootDir, other))) return [];
  return parseFileSegments(readFileSync(join(repoRootDir, other), "utf8"), other).map((x) => x.ast);
}

export function exportCorpus(): SurfaceExport {
  return {
    files: corpusFiles().map((f) => exportFileSurface(readFileSync(join(repoRootDir, f), "utf8"), f, pairedAsts(f))),
  };
}

export interface AbiTable {
  readonly note: string;
  readonly entries: readonly { file: string; old: string; oldCode: string; new: string; newCode: string }[];
}

/** 基线中的旧 ABI 串 → 迁移后的新串与码值（core/04 §1 第 2 条） */
export function abiTable(): AbiTable {
  const baseline = JSON.parse(readFileSync(BASELINE_PATH, "utf8")) as SurfaceExport;
  const entries = baseline.files.flatMap((f) =>
    f.abi.map((a) => {
      const key = a.key.split("::").join(".");
      return { file: f.file, old: a.key, oldCode: a.code, new: key, newCode: fnv1a32(key) };
    }),
  );
  return {
    note: "表面统一 S4：具名错误哈希输入串由 \"pkg::mod::E\" 改为 \"pkg.mod.E\"，码值一次性变化。由 tests/surface/export_abi.ts 生成，run_tests.ts 校验与当前导出一致。",
    entries,
  };
}
