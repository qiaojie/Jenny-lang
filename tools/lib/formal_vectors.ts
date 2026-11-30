// ============================================================================
// formal_vectors —— Lean 派生向量导出清单单一真值源（零依赖叶子模块）
//
// 供 tools/formal_check.ts（X5 / sync / unknownVectors）与 tools/preflight.ts
// （classifyFormalPaths 第 9 项分组）共用，严禁在别处手抄第二份清单。
// 零 import、无顶层 await：保证 preflight.ts 无需运行期导入 formal_check.ts，
// 满足 V1.1 8g 顶层 await 守卫与 preflight 单测的 FORMAL_STUB 替身契约。
// ============================================================================

export interface LeanVectorExport {
  /** 相对 formal/vectors/ 的文件名 */
  readonly vector: string;
  /** 在 formal/ 目录下传给 lake 的参数 */
  readonly lakeArgs: readonly string[];
}

/** Lean 侧派生向量：formal/vectors/<vector> ← 在 formal/ 下执行 lake <lakeArgs> 的 stdout */
export const LEAN_VECTOR_EXPORTS: readonly LeanVectorExport[] = [
  { vector: "f1_predicates.json", lakeArgs: ["exe", "jenny_proto", "--dump-f1-vectors"] },
  { vector: "gc_cycle_audit_cases.json", lakeArgs: ["exe", "jenny_proto", "--dump-gc-cycle-cases"] },
];
