# `R1-1` 验收留出探针

- 运行：`node docs/tests/2026-12-16_front_r1_1_probes/run_probes.mjs [<树根>]`。每个包从 `case.jn`、`case.jni` 两个入口各查一遍，`[empty]` 档把根包 `allow_effects` 改为空集，核对 `E0204` 是否仍报出。
- 期望值按 `R04 §5.4`、`R05 §2.2` 写，不按编译器现状写。`H06`、`H07` 对应基线既有缺陷 `D499`、`D500`，修好前显示“不符”。
- `H10`～`H15` 为第一次复核追加（`H15` 对应基线既有缺陷 `D501`），`H16`～`H20` 为第二次复核追加。当前只有 `H07`、`H15` 显示“不符”。
- 第二次复核报告：[`../2026-12-16_front_r1_1_pkg_jni_stubs_acceptance_rework2.md`](../2026-12-16_front_r1_1_pkg_jni_stubs_acceptance_rework2.md)。
- 复核报告：[`../2026-12-16_front_r1_1_pkg_jni_stubs_acceptance_rework.md`](../2026-12-16_front_r1_1_pkg_jni_stubs_acceptance_rework.md)。
- 首轮报告：[`../2026-12-16_front_r1_1_pkg_jni_stubs_acceptance.md`](../2026-12-16_front_r1_1_pkg_jni_stubs_acceptance.md)。
