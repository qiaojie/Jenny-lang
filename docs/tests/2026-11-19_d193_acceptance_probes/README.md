# `D193` 验收留出探针

[验收报告](../2026-11-19_d193_acceptance.md) §2 的探针，单文件，入口函数都是 `good`。

```bash
cd compiler && node src/jenny.ts run ../docs/tests/2026-11-19_d193_acceptance_probes/<探针>.jn --allow-vnext --fn good
```

- `h01`～`h06`、`h09`～`h12`、`h11b`、`h13b`、`h14`：后端类型集候选（`D193`）。
- `h07`、`h07b`、`h07c`：具名常量当常量实参（`D214`）。
- `h08`、`h08b`、`h13`、`h13c`、`h13d`：约束位并集以数组或切片开头（`D213`）。
