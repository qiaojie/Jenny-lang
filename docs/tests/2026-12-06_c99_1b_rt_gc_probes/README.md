# C99-1b 留出探针（`T-20261207-c99-1b-rt-gc`，claude-acceptance）

- `h_gc_holdout.c`：独立 C 对抗格 `H01`～`H07`、`H10`（自带类型表与夹具，不复用 `test_rt_gc.c`），`H08` 黄金流转义发射（`--emit-golden`）。
- `verify_golden.ts`：`H08` 校验——`golden_stream.ts` 严格解析 + `serializeGoldenStream` 逐字节比对 + `seq` 连续 + 零 `0x` 裸地址。
- `run_probes.sh`：驱动。每格单独进程、`ulimit -s 256`（256 KiB 小栈，20 万节点深链/大环若有 C 递归必然爆栈）；另跑 `ASan+UBSan` 档、`H08` 与 `H09`（对 `rt_gc.o` / `rt_golden.o` 用不带 `-g` 的 `nm` 查含 `static` 在内的全部符号）。

复现：

```bash
bash docs/tests/2026-12-06_c99_1b_rt_gc_probes/run_probes.sh "$PWD" clang
bash docs/tests/2026-12-06_c99_1b_rt_gc_probes/run_probes.sh "$PWD" gcc
```

验收对象 `32b5f8fb` 实测：两种编译器下各 21 格中 20 格 `PASS`，`H04b [m2]` 红（域退出第 5 步终结期 `new gc` 被 `sealed` 门控 `abort`）；`H08`、`H09` 通过。逐格结论见验收报告 [`2026-12-06_c99_1b_rt_gc_acceptance.md`](../2026-12-06_c99_1b_rt_gc_acceptance.md) §3。

返工复核（对象 `82f02185`）：两种编译器下各 21/21 格通过（`H04b` 转绿），`H08`、`H09` 通过；见 [`2026-12-06_c99_1b_rt_gc_acceptance_rework.md`](../2026-12-06_c99_1b_rt_gc_acceptance_rework.md) §4。
