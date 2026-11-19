# 配对属性分类与重述 trait / 类型别名 验收留出探针

验收线 2026-11-19 写，实施前没有公开。结果见 [`../2026-11-19_paired_attrs_acceptance.md`](../2026-11-19_paired_attrs_acceptance.md) §2。

复现：在 `compiler/` 下运行 `node src/jenny.ts check <目录>/case.jn --allow-vnext --ai-json`，统计时要把 `pairedDiagnostics` 一起算上。
