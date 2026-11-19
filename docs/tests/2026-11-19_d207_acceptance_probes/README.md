# `D207` 验收留出探针

验收线 2026-11-19 写，实施前没有公开。结果表与说明见 [`../2026-11-19_d207_acceptance.md`](../2026-11-19_d207_acceptance.md) §4。

复现：在 `compiler/` 下运行 `node src/jenny.ts check <文件> --allow-vnext`；被接受的探针用 `node src/jenny.ts run <文件> --allow-vnext --fn good` 运行。
