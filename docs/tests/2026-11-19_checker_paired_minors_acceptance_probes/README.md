# 复合赋值 / 配对同名 / 配对解析错误 验收留出探针

[验收报告](../2026-11-19_checker_paired_minors_acceptance.md) §2。

- `p01`～`p04`：单文件，`node src/jenny.ts check <探针>.jn --allow-vnext`。
- `q01`～`q07`：配对目录，检查 `<目录>/case.jn`；同检用 `check <目录>/case.jni <目录>/case.jn`。`q04` 另可 `run --fn good`。
