// ============================================================================
// seed_range —— 编排器批次 fuzz 种子号段（纯计算叶模块，零依赖）
//
// 从 store.ts 挪出（T-20261127-orch-prompt-friction）：prompts.ts 要把号段数字直接写进实施提示词，
// 若直接 import store.ts 会把 preflight.ts / tickets.ts（含 git、文件系统与顶层 await 入口）带进提示词模块，
// 先例 T-20261126-orch-acceptance-self-commit 就是循环导入撞顶层 await 死锁。本模块不得 import 任何项目模块。
// store.ts 原样再导出，对外接口不变。
// ============================================================================

/** 编排器批次种子号段：起点 1e8（避开 docs/tests/fuzz_seeds.json 里的历史 / 手工种子），每段 1000 个，共 100 万段（最大约 1.1e9，< 2^31） */
export const BATCH_SEED_BASE = 100_000_000;
export const BATCH_SEED_BLOCK = 1000;
export const BATCH_SEED_SLOTS = 1_000_000;

/** 本批次的种子号段 [起, 止)：由 batch_id 的 FNV-1a 32 位哈希确定，同一批次恒定，与机器、分支无关 */
export function batchSeedRange(batchId: string): [number, number] {
  let h = 0x811c9dc5;
  for (const b of new TextEncoder().encode(batchId)) {
    h ^= b;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  const start = BATCH_SEED_BASE + (h % BATCH_SEED_SLOTS) * BATCH_SEED_BLOCK;
  return [start, start + BATCH_SEED_BLOCK];
}
