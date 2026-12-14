# `T-20261117-s2-2-exit-fixes` 验收探针（claude-acceptance，2026-11-17）

- `vrun.ts <编译器目录> <文件> fn… [--unchecked]`：先打印检查器结论，再在 `jrt` 上逐个跑零参函数，打印结果种类与返回值。结果见 `results_runs.txt`。
- `vcheck.ts <编译器目录> <目录>`：对目录里每个 `.jn` 给出检查器结论与诊断码（进程内，快）。
- `d148x/`：`own` 模式解出载荷的邻格。
  - `a.jn`：嵌套枚举、子模式失败、`own` 形参、返回载荷、`guard is`、循环（应通过）；`n3` 臂守卫（`D156`）；`n9` `Result`（`D155`）；`n10` `T?`（对照）。
  - `b.jn`：臂守卫 `g1`～`g4`；`Result` 的 `match` / 临时值 / `heap` 载荷 `r1`～`r3`，`r4` 不带 `own`（对照）。
  - `c.jn`：`g5` 守卫里 `own` 掉绑定，检查器接受（`D156` 检查器一侧）；`g6` `T?` 加守卫。
  - `e.jn`：`&&` 链里 `is` 的 `own` 绑定（`D158`）：`c2` 条件为假后再 `is … own`，检查器接受，`jrt` 得 `READ_MOVED`；`c1` 对照。
  - `d.jn`：`o.get() is ok(own g)` 与 `match o.get() { ok(own g) -> … }`（`D155`），`h3` 不带 `own`（对照）。
- `d149x/sem.jn`：`D149` 新放行写法的 `jrt` 语义——用户 `==` 在组合类型里被调用；弱柄按 C15 判等，失效后相等。
- `gen_sweep.mjs <输出目录>`：按 next/01 §1.2 第 2 条生成 378 格比较 / 约束扫表与 `EXPECT.json`；结果见 `results_sweep.txt`（起点、终态两列）。
- `unres/`：`D157` 的标量形态（`T: Nope` 的 `==` / `<`）。
- `mutation_results.txt`：撤回变异 11 刀。
- `fuzz_summary.txt`：两个新种子的逐句柄算子分布与差分摘要，`--legacy-ops` 逐字节对照。
