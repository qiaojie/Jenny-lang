# P-04 v4 独立复审复测（基线 develop = 766d4e3c）

在仓库根目录运行；`ex1`、`ex2` 是提案 §3.3.3 的两段示例，原样摘出。

| 探针 | 命令 | 结果 |
| :-- | :-- | :-- |
| P1 | `node compiler/src/jenny.ts check docs/tests/2026-11-23_p04_v4_review_probes/p1/mod.jn` | 1 [E0514_INVALID_PACKAGE_MANIFEST] docs/tests/2026-11-23_p04_v4_review_probes/p1/Tapestry.toml：未知清单表 [build]（仅支持 [package]、[modules]、[dependencies]、[ffi]） |
| P2 | `node compiler/src/jenny.ts check docs/tests/2026-11-23_p04_v4_review_probes/p2/mod.jn` | 1 [E0514_INVALID_PACKAGE_MANIFEST] docs/tests/2026-11-23_p04_v4_review_probes/p2/Tapestry.toml：[package] 含未知键 `gc_policy` |
| P4 | `node compiler/src/jenny.ts check docs/tests/2026-11-23_p04_v4_review_probes/p4.jn` | 1 [E0347_UNDECLARED_NAME] 名字 `gc` 未声明 |
| P6 | `node compiler/src/jenny.ts check docs/tests/2026-11-23_p04_v4_review_probes/p6.jn` | 1 [E0112_UNKNOWN_ATTRIBUTE] 属性 `@safe` 不能附着在此处（登记位置：FnDecl）。 |
| P8 | `node compiler/src/jenny.ts check docs/tests/2026-11-23_p04_v4_review_probes/p8.jn` | 1 [E0109_DEFERRED_FEATURE_NOT_IN_MVP] `gc` / `raw` / `arena` / `shared` 存储/引用构造器 deferred（随 next/02–04、06 卷回归）（产生式 RefCtor，特性 types） |
| P8b | `node compiler/src/jenny.ts parse --allow-vnext docs/tests/2026-11-23_p04_v4_review_probes/p8.jn` | 0 零诊断 |
| 示例 1 | `node compiler/src/jenny.ts parse --allow-vnext docs/tests/2026-11-23_p04_v4_review_probes/ex1.jn` | 0 零诊断 |
| 示例 2 | `node compiler/src/jenny.ts parse --allow-vnext docs/tests/2026-11-23_p04_v4_review_probes/ex2.jn` | 0 零诊断 |
