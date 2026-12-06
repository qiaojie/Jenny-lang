// ============================================================================
// corpus_bundle —— 回归测试共享全语料检查束薄 CLI 入口
// 主体实现位于 tools/corpus_bundle_lib.ts（无条件直调，规避 F1 路径守卫）。
// ============================================================================

import { runCorpusBundleCli } from "./corpus_bundle_lib.ts";

process.exit(runCorpusBundleCli(process.argv.slice(2)));
