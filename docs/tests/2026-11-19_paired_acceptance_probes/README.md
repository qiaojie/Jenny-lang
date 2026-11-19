# 配对一致性单验收留出探针

验收线 2026-11-19 写，实施前没有公开。每个子目录是一组配对（`case.jni` + `case.jn`），部分带 `Tapestry.toml` 和 `a.jni`，做成多模块包。结果见 [`../2026-11-19_paired_acceptance.md`](../2026-11-19_paired_acceptance.md) §3。

复现：在 `compiler/` 下运行 `node src/jenny.ts check <目录>/case.jn --allow-vnext`；被接受的探针用 `node src/jenny.ts run <目录>/case.jn --allow-vnext --fn good` 运行。
