# P06-1 验收留出探针（claude-acceptance，2026-12-14）

报告：[`../2026-12-14_p06_1_backtick_raw_multiline_string_acceptance.md`](../2026-12-14_p06_1_backtick_raw_multiline_string_acceptance.md)

一键复跑（仓库根）：`bash docs/tests/2026-12-14_p06_1_backtick_raw_multiline_string_acceptance_probes/run_probes.sh`

- `pos/`：正例 H01～H07，`check` 零诊断，`jrt` 与 C99 64 位 `--fn t` 退出码 0（C99 32 位需本机有 32 位 C 头文件）。`h03_crlf_cr.jn` 整个文件故意使用 CRLF 与独立 CR 换行，不要被编辑器改掉
- `neg/`：反例 N01～N09，期望码写在每个文件首行注释
- `cross/`：多文件包 X1～X6（成员导入、模块限定、`.jni` / `.jn` 配对、5 反引号 `jenny_test` 围栏、被导入模块里的 `E0119`），从 `case.jn` 入口检查
