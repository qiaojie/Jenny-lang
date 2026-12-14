# 类型集与常量实参小单验收留出探针

[验收报告](../2026-11-19_typeset_const_acceptance.md) §2。单文件用 `node src/jenny.ts run <探针>.jn --allow-vnext --fn good`；`s11`、`s12` 是包目录，跑其中的 `case.jn`。

- `s14`～`s18`：`D214` 返工复核（报告 §6）。`s16`～`s18` 是 `D217` 的复现。
- `s19_layout_key_lenexpr`：`D217` 同类扫描的对照（长度写成具名常量的数组，当前通过）。
