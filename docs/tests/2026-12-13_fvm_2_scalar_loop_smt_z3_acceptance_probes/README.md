# FVM-2 独立验收留出探针（2026-12-13，claude-acceptance）

运行：`bash run_probes.sh [仓库根]`（需 z3；期望表见 `expect.tsv`，`!verified` 表示只要不判证毕即可）。

- `p/` `q/` `r/` `t/`：本地对抗（空区间、BitVec 有符号/无符号、移位量、嵌套循环跳转、递归、32/64 位、常量）；
- `s/`：遮蔽，其中 `s03` / `s08` / `s10` 锁缺陷 A（`ensures` 形参名被返回点内层同名局部劫持）；
- `w/`：语句级 `@trusted` 写入集，其中 `w04` / `w06` 锁缺陷 B（`mut` 实参写入漏 havoc）；
- `u1/`：成员导入、模块限定、同名异源（带 `Tapestry.toml`）；
- `v/`：`v01` 可击杀撤回变异 MB（BitVec 无符号比较）；
- `rw/`：返工复核新增（缺陷 A/B 变体与不误伤正例，`rw08` 可杀撤回变异 RB3）；
- `jrt/`：`s03rt` / `s08rt` 为台账 `D474` 的 `jrt` 运行复现（`node compiler/src/jenny.ts run <file> --all`），不在 `expect.tsv` 中。

待验 `ab3bc9cc` 实测：通过 87，失败 5（即缺陷 A、B 的 5 条）。
复核轮待验 `eeba1fc6` 实测：通过 104，失败 0。
