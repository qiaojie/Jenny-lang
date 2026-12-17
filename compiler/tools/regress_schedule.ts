// ============================================================================
// regress_schedule —— regress.ts 并发调度与独占收尾纯逻辑模块
//
// 从 regress.ts 抽离为无副作用叶子模块，供 regress.ts 主程序与单测共用，
// 避免 regress.ts 需要入口路径比较守卫（F1：软链接绝对路径下静默跳过 main()）。
// ============================================================================

/** 重项优先调度表（LPT）：按实测耗时让最慢项尽早启动，消除 2 核并发尾部单核空转（含 E49 443s / E48 60s）；E38 永远单独串行收尾 */
const HEAVY_RANK: Readonly<Record<string, number>> = {
  BUNDLE: 0,
  E49: 1, E50: 2, E16: 3, E52: 4, E24: 5, E28: 6, E19: 7, E9: 8, E48: 9, E20: 10, E36: 11, E23: 12, E32: 13, E34: 14, E33: 15, E37: 16, E29: 17, E27: 18, E13: 19, E41: 20,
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
