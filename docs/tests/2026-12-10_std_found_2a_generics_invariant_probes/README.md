# `Std-Found-2a` 独立验收留出探针

- **权威说明**：[`../2026-12-10_std_found_2a_generics_invariant_acceptance.md`](../2026-12-10_std_found_2a_generics_invariant_acceptance.md) §4（探针表 H01～H16（含 H01b）、期望值与基线对照）
- **复跑**：在导出副本里运行 `bash run_probes.sh [<compiler 根目录>]`（默认本仓 `compiler/`，C99 需要本机 clang）。每行输出 `函数 | check=<错误数> | jrt=<结果>:<返回值> | c99=<退出码>:<输出>`
- **`dual.ts`**：进程内先跑 `check`（非零错误不执行），再用 `jrt` 取函数返回值，再生成 C99 编译运行取标准输出，三者同行对拍；`--bits=32` 只生成 C 代码不运行，`--release` 走 C99 发布档，`--no-c99` 只跑 `jrt`
- **`mut.py`**：验收线 5 刀撤回变异（MA1～MA5）的施加 / 还原脚本，只在 `/tmp` 副本里用
- **`x_d44*` 前缀**：基线既有、范围外问题的复现探针（台账 `D443`～`D446`），当前预期为失败或误报
- **`pkg5_d418_c99_private_method_regression`**：本单首轮返工第 1 条的复现探针，期望 `jrt` 与 C99 都返回 `-9496`（首轮 C99 误报 `CONTRACT_VIOLATION`，返工提交 `9d3027ca` 修复后复核轮实测两端一致，见 [复核报告](../2026-12-10_std_found_2a_generics_invariant_acceptance_rework.md)）
