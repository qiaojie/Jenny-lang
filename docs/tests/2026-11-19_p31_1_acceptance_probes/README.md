# `P31-1` 最终验收留出探针

[验收报告](../2026-11-19_p31_1_acceptance.md) §2。单文件，`node src/jenny.ts run <探针>.jn --allow-vnext --fn good`（`u04` 只跑 `check`）。

- `a01_trait_alias_plus`：`type EH = Eq + Hash` 现在报 `E0105`（`D221` 现状）。
- `a02_trait_alias_single`：`type E = Eq` 在声明处不报错，用到约束里才报 `E0515`（`D220`）。
