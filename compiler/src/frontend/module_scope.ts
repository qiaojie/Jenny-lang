// ============================================================================
// module_scope —— 段级可见蓝图声明域（surface/02 §3；jenny.ts 与 corpus.ts 共用）
//
// - `.jni` 文件：所有段以同文件蓝图段（jenny_decl / jenny）为可见域，不含该段自身；
// - `.jn` 文件：以调用方传入的配对蓝图段为域（配对完整性 pairOk 由调用方按
//   双侧文件是否含阻断性诊断判定——见 jenny.ts fileClean）。
// ============================================================================

import { isBlueprintFence } from "./fence_extractor.ts";
import type { ModuleFile } from "./surface_ast.ts";

export interface SegInput {
  readonly fenceKind: string;
  readonly ast: ModuleFile;
}

export function segBlueprints(
  file: string,
  segs: readonly SegInput[],
  own: ModuleFile,
  pairedBlueprints: readonly ModuleFile[],
): ModuleFile[] {
  if (file.endsWith(".jn")) return [...pairedBlueprints];
  if (!file.endsWith(".jni")) return [];
  return segs.filter((s) => isBlueprintFence(s.fenceKind) && s.ast !== own).map((s) => s.ast);
}
