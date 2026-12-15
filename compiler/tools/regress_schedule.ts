// ============================================================================
// regress_schedule —— regress.ts 并发调度与独占收尾纯逻辑模块
//
// 从 regress.ts 抽离为无副作用叶子模块，供 regress.ts 主程序与单测共用，
// 避免 regress.ts 需要入口路径比较守卫（F1：软链接绝对路径下静默跳过 main()）。
// ============================================================================

/** 重项优先调度表（LPT）：让最慢项尽早启动，减少 2 核并发尾部拖尾；E38 永远单独串行收尾（保留干净墙钟供性能对比参考） */
const HEAVY_RANK: Readonly<Record<string, number>> = {
  BUNDLE: 0,
  E52: 1, E50: 2, E9: 3, E20: 4, E36: 5, E23: 6, E28: 7, E16: 8, E32: 9, E19: 10, E34: 11, E24: 12, E33: 13, E27: 14, E29: 15, E13: 16, E41: 17,
};

/** 共享全语料检查束成员（Batch 2 方向 B）：同时选中 >= 2 项且未传 --no-bundle 时由 corpus_bundle.ts 单遍复用检查 */
export const BUNDLE_IDS: ReadonlySet<string> = new Set(["E23", "E31", "E32", "E33", "E34", "E36"]);

export const SERIAL_TAIL_IDS: ReadonlySet<string> = new Set(["E38"]);

/** 将选中项划分为并发池与独占收尾两阶段（供 CLI 主程序与单测共用唯一真值） */
export function scheduleRegressIds(
  ids: readonly string[],
  jobs: number,
): { readonly parallel: string[]; readonly serialTail: string[] } {
  const parallelIdx: number[] = [];
  const tail: string[] = [];
  for (let i = 0; i < ids.length; i += 1) {
    const id = ids[i]!;
    if (SERIAL_TAIL_IDS.has(id)) tail.push(id);
    else parallelIdx.push(i);
  }
  if (jobs > 1) {
    parallelIdx.sort((a, b) => (HEAVY_RANK[ids[a]!] ?? 999) - (HEAVY_RANK[ids[b]!] ?? 999) || a - b);
  }
  return { parallel: parallelIdx.map((i) => ids[i]!), serialTail: tail };
}
