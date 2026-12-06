# C-4 验收留出探针目录说明

本目录保留了手写语义探针（`m01_*.jn`～`m13_*.jn`）以及压测脚本（`gen_probes.mjs`、`decl_only.ts`、`run_probes.sh`）。

原由 `gen_probes.mjs` 自动生成的 `N=300` / `N=900` 深链压测探针（`d01`～`d17` 与 `p_pair*` / `p_pairbad*`，共 42 个文件）已移出静态 Git 追踪：其中 `d02_900`、`d03_900`、`d17_900` 触发开放结构债 [`D393`](../../ledger/compiler.md#d393)（`O(n³)` 耗时），单棵树扫描约需 25 分钟，会导致全仓 `impact_scan` 在 1800s 预检超时。

如需复现 `D393` 或重跑 C-4 深链压测，可在临时目录或本目录按需运行：

```bash
node gen_probes.mjs
# 测完后请清理生成的 d01~d17 / p_pair* 文件，不要静态提交到 docs/tests/
```
