# S3-Spin-3 验收留出探针（claude-acceptance，2026-12-13）

报告：[`../2026-12-13_s3_spin_3_const_fn_eval_g65_acceptance.md`](../2026-12-13_s3_spin_3_const_fn_eval_g65_acceptance.md)

一键复跑（仓库根）：`bash docs/tests/2026-12-13_s3_spin_3_const_fn_eval_g65_acceptance_probes/run_probes.sh`

- `pos/`：正例。凡定义了 `pub fn t()` 的探针都跑 `jrt` / C99 64 位 / C99 32 位，三端退出码都应为 0。`g01_exp1..4` 须配对应的 `--target=` 参数（见脚本）
- `neg/`：反例，期望码见报告 §2（`n17` 仅在 `--target-bits=32` 下报 `E0355`）
- `cross/`：多文件包（成员导入、模块限定、`.jni` / `.jn` 配对），从 `case.jn` 入口检查
- `defect/`：本单缺陷 A–D 与基线既有 `D475` 的复现。在待验提交 `1038bca6` 上的实测：`d1` / `d1b` 零诊断但 `jrt` 断言失败（编译期与运行期值不一致）；`d2` / `d3` / `d4` 误报 `E0355`；`l01` 误报 `E0344`（基线既有）。返工后的期望见报告 §7
