# S2.2-4 验收探针（claude-acceptance，2026-11-17）

- `d144_cases.py`：生成 `d144/` 下 56 格比较运算符邻格（每格一个文件，`EXPECT.txt` 为按 next/01 §1.2 推出的期望）。
- `d144b/`：`satisfiesTrait` 的既有缺口（`@operator("==")`、弱柄、`Vec` / `SlotBuf`）与 `run_vec_eq.jn`（`jrt` 运行对照）。
- `run_check.sh <编译器目录> <探针目录>`：逐格给出期望与 `check` 诊断码；结果见 `results_d144.txt`。
- `d148/`：`own` 模式解出枚举载荷的 `jrt` 对照；结果见 `results_d148.txt`。
- `mutate.py` / `run_cuts.sh`：`D144` 撤回变异（实施方三刀复现 + 验收线五刀）；结果见 `mutation_results.txt`。
- `fz_operator_codes.ts`：按算子统计 `fuzz --dump` 变异体的检查器诊断码；摘要见 `fuzz_summary.txt`。
- `impact_scan_summary.txt`：门禁与 `--allow-vnext` 两遍摘要。
