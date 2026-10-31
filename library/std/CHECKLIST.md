# `library/std/` Stage 1 Minimal `std` Checklist

本清单遵循 `Plan Checklist -> .jni Blueprint -> .jn Implementation -> jenny check/run Verify` 四阶闭环纪律，定义 Stage 1 Minimal `std`（5 能力域 + 1 纯计算域）的正交表面。

> **历史归档**：v2.0 时期的旧版标准库已完整归档至 [`../archive/v2.0_std/`](../archive/v2.0_std/)。

## 模块状态总表

| 子模块 | 所属能力域 | 蓝图 (`.jni`) | 实现 (`.jn`) | `jenny check` | `jenny run` |
| :--- | :--- | :---: | :---: | :---: | :---: |
| `std` (根门面) | — | [`mod.jni`](./mod.jni) | [`mod.jn`](./mod.jn) | ✅ | ✅ |
| `std.io` | `IO` | [`io/mod.jni`](./io/mod.jni) | [`io/mod.jn`](./io/mod.jn) | ✅ | ✅ |
| `std.fs` | `FileSystem` | [`fs/mod.jni`](./fs/mod.jni) | [`fs/mod.jn`](./fs/mod.jn) | ✅ | ✅ |
| `std.net` | `Net` | [`net/mod.jni`](./net/mod.jni) | [`net/mod.jn`](./net/mod.jn) | ✅ | ✅ |
| `std.env` | `Env` | [`env/mod.jni`](./env/mod.jni) | [`env/mod.jn`](./env/mod.jn) | ✅ | ✅ |
| `std.process` | `Process` | [`process/mod.jni`](./process/mod.jni) | [`process/mod.jn`](./process/mod.jn) | ✅ | ✅ |
| `std.math` | $\emptyset$ (`Pure`) | [`math/mod.jni`](./math/mod.jni) | [`math/mod.jn`](./math/mod.jn) | ✅ | ✅ |
| `std.mem` | $\emptyset$ (`Pure`) | [`mem/mod.jni`](./mem/mod.jni) | [`mem/mod.jn`](./mem/mod.jn) | ✅ | ✅ |
