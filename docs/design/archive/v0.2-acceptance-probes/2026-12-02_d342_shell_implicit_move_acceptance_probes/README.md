# D342 控制流壳 / 可空短路隐式移交——独立验收留出探针

- **任务**：`T-20261202-d342-shell-implicit-move`；报告：[`2026-12-02_d342_shell_implicit_move_acceptance.md`](../2026-12-02_d342_shell_implicit_move_acceptance.md)
- **用法**：`bash run_probes.sh <待验树根> <基线树根> <探针...>`——对每个探针分别用两棵树的 `jenny check` 列出诊断码；文件里有 `fn entry` 的再跑 `run --fn entry`（基线侧加 `--unchecked`）。
- **目录**：
  - `local/`：维度 1（本作用域直接声明）与多层嵌套组合 `H01`～`H20`、`H36`～`H40`（`*b_*_run.jn` 是对应正例，单独成文件以便 `run`）；
  - `pkg/`：维度 2（成员导入 `import lib.a.{Res, mk}` + `type` 别名）与维度 3（模块限定 `lib.a.Res` / `lib.a.mk`）`H21`～`H25`；
  - `shadow/`：维度 4（同名异源成对同构）`H30`；
  - `pair/`：维度 5（同茎 `.jni` 蓝图 + `.jn` 实现，含 `impl` 方法只读 `self`）`H26`～`H29`；
  - `dropeff_a`～`dropeff_e/`：带 `IO` 效果用户 `drop` 的 `DropEff` 精度 `H31`～`H35`（根包 `allow_effects = []`）；
  - `baseline_gap/`：验收中发现的基线既有缺口（`D363`）。
- 每个探针文件首行注释写明期望；实测结果见报告“五维留出探针”一节。
